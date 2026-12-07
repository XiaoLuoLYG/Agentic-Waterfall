import {readFileSync,writeFileSync,renameSync,existsSync,openSync,readSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {runEpisode} from '../../../demos/agentic-feed/waterfall-core.mjs';
import {callModel} from '../shared/model-client.mjs';
import {buildFormalAdapter} from './formal-adapters.mjs';
import {prepareHistory} from './formal-history.mjs';
import {taskInstructions} from './task-instructions.mjs';

export function serial(fn,stopOnError=false){
  let tail=Promise.resolve(),failure;
  return (...args)=>{const result=tail.then(()=>{if(failure)throw Error(failure.message);return fn(...args);});tail=result.catch(error=>{if(stopOnError)failure=error;});return result;};
}
export function readInput(task){
  if(task.input_offset===undefined)return JSON.parse(readFileSync(task.input_path,'utf8'));
  const fd=openSync(task.input_path,'r'),buffer=Buffer.alloc(task.input_bytes);
  try{if(readSync(fd,buffer,0,buffer.length,task.input_offset)!==buffer.length)throw Error('input_slice_truncated');return JSON.parse(buffer.toString('utf8'));}finally{closeSync(fd);}
}
export function pythonJSON(python,script,request){
  return new Promise((resolvePromise,reject)=>{
    const child=spawn(python,[script],{stdio:['pipe','pipe','pipe']});let stdout='',stderr='';
    const timer=setTimeout(()=>{child.kill();reject(Error('acquire_adapter_timeout'));},30000);
    child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>stderr+=chunk);
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',code=>{clearTimeout(timer);if(code!==0)return reject(Error(`acquire_exit_${code}: ${stderr.slice(-2000)}`));try{resolvePromise(JSON.parse(stdout));}catch(error){reject(error);}});
    child.stdin.end(JSON.stringify(request));
  });
}

export function makeKuaiRecAcquirer(input,fetch){
  const seen=new Set(input.observation.environment.candidate_pool.map(item=>item.id)),acquired=new Set();
  return async (args,context)=>{
    for(const item of context.observation.environment.candidate_pool)seen.add(item.id);
    const remaining=Math.max(0,input.protocol.max_acquired_items-acquired.size);
    const result=await fetch({user_id:input.observation.user_id,arguments:args,exclude:[...seen],remaining_acquired_items:remaining});
    for(const item of result.items||[])if(!seen.has(item.id)){seen.add(item.id);acquired.add(item.id);}
    return result;
  };
}

const KR_FLAGS=['is_click','is_like','is_hate','is_follow','is_comment','is_forward','is_profile_enter'];

function compactKuaiRandRow(e){
  const pl=e.payload||{};
  const meta=pl.content_metadata||'';
  const tag=/(?:^|;\s*)tag=([^;]*)/.exec(meta)?.[1]?.trim()||'';
  const aid=/(?:^|;\s*)author_id=(\d+)/.exec(meta)?.[1]||'';
  const flags=KR_FLAGS.filter(k=>pl[k]===1).map(k=>k.slice(3));
  if(pl.is_rand===1)flags.push('rand');
  const row=[
    e.id,
    String(e.occurred_at||'').slice(0,16),
    Number(((pl.play_time_ms||0)/1000).toFixed(1)),
    Number(((pl.duration_ms||0)/1000).toFixed(1)),
    String(pl.caption_excerpt||'').trim(),
    tag,
    aid,
    flags.join(',')
  ];
  const cover=String(pl.cover_excerpt||'').trim();
  if(cover)row.push(cover);
  return row;
}

export function formatKuaiRandPrompt(messages){
  const user=messages?.at(-1);
  if(!user||user.role!=='user'||typeof user.content!=='string')return;
  const body=JSON.parse(user.content);
  const events=body?.observation?.behavior_events;
  const hasState=Array.isArray(body?.observation?.user_state?.records)&&body.observation.user_state.records.length>0;
  const hasLookup=(body?.observation?.environment?.tool_results||[]).some(r=>r?.kind==='lookup_history'&&r?.status==='success');
  if(Array.isArray(events)&&events.length){
    if(hasState&&!hasLookup){
      const recent=events.slice(-20).map(e=>[e?.payload?.long_view===1?1:0,...compactKuaiRandRow(e)]);
      body.observation.behavior_events={
        description:`Your user_state already summarizes the full ${events.length}-event history (use lookup_history if you need to recheck any earlier event). Below are the 20 most recent exposure events in chronological order. Columns: [long_view, id, occurred_at_utc, play_s, dur_s, caption, tags, author_id, active_flags, optional_cover].`,
        total_events:events.length,
        recent_20_events:recent
      };
    }else{
      const lv1=[],lv0=[];
      for(const e of events){
        if(e?.payload?.long_view===1)lv1.push(compactKuaiRandRow(e));
        else lv0.push(compactKuaiRandRow(e));
      }
      body.observation.behavior_events={
        description:`All ${events.length} visible exposure events split by long_view outcome, each in chronological order. Columns: [id, occurred_at_utc, play_s, dur_s, caption, tags, author_id, active_flags, optional_cover]. Unlisted binary flags are 0. Use id to cite an event.`,
        long_view_1_events:lv1,
        long_view_0_events:lv0
      };
    }
  }
  const pool=body?.observation?.environment?.candidate_pool;
  if(Array.isArray(pool)){
    body.observation.environment.candidate_pool=pool.map(({candidate_index,content_hash,...rest})=>({...(candidate_index!==undefined?{candidate_index}:{}),...rest}));
  }
  user.content=JSON.stringify(body);
}

async function main(){
  const [taskPath,output,priorPath]=process.argv.slice(2);
  if(!taskPath||!output)throw Error('task_path and output required');
  if(existsSync(output))throw Error('result_already_exists');
  const task=JSON.parse(readFileSync(taskPath,'utf8'));
  const prior=priorPath?JSON.parse(readFileSync(priorPath,'utf8')):null;
  let input,acquire,toolCalls=[];
  if(['agentrecbench','clawrec'].includes(task.dataset)){
    ({input,acquire,toolCalls}=await buildFormalAdapter(task,prior));
  }else{
    input=readInput(task);
    if(task.dataset==='kuairand'&&prior){
      if(prior.task.id!==task.previous||prior.task.dataset!=='kuairand'||prior.input.observation.user_id!==input.observation.user_id||Date.parse(prior.input.observation.observed_at)>Date.parse(input.observation.observed_at)||!Number.isInteger(prior.result.state_after?.version)||!Array.isArray(prior.result.state_after?.records))throw Error('invalid_previous_user_state');
      input.observation.user_state=structuredClone(prior.result.state_after);
    }
    if(task.dataset==='kuairec'){
      input.observation.environment.sources=[JSON.parse(readFileSync(resolve(task.root,'experiments/agentic-waterfall/kuairec/scripts/source.json'),'utf8'))];
      acquire=makeKuaiRecAcquirer(input,request=>pythonJSON(task.python,resolve(task.root,'experiments/agentic-waterfall/kuairec/scripts/acquire_cli.py'),request));
    }
  }
  // Match the demo decision allowance; this is a new protocol, not the old one-call MIND run.
  input.protocol={...input.protocol,delivery_scope:'offline_slate',max_model_calls:20,max_tool_calls:task.max_tool_calls??(task.dataset==='agentrecbench'?42:30),max_output_tokens:task.max_output_tokens??8192};
  const history=prepareHistory(input);input=history.input;
  const result=await runEpisode(input,{experiment:task.dataset,modelCall:serial((request,options)=>{if(task.dataset==='kuairand')formatKuaiRandPrompt(request.messages);return callModel({...request,stream:task.model_streaming===true},{...options,thinkingMode:task.thinking_mode});},true),lookupHistory:history.lookupHistory,...(task.adapter_instructions===false?{}:{taskInstructions:taskInstructions(task,input)}),...(task.system_prompt_path?{systemPrompt:readFileSync(task.system_prompt_path,'utf8')}:{}),...(acquire?{acquire:serial(acquire)}:{})});
  result.preparation_tool_calls=(input.run_meta.candidate_details?.preloaded_requests||0)+(input.run_meta.user_evidence?.preloaded_requests||0);
  result.total_tool_calls=result.tool_calls+result.preparation_tool_calls;
  const temporary=output+'.tmp';
  writeFileSync(temporary,JSON.stringify({task,input,result,tool_calls:toolCalls})+'\n',{flag:'wx'});renameSync(temporary,output);
  console.log(JSON.stringify({id:task.id,dataset:task.dataset,status:result.status,error:result.error,model_requests:result.model_request_count,duration_ms:result.duration_ms,peak_rss_bytes:process.resourceUsage().maxRSS*1024}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();

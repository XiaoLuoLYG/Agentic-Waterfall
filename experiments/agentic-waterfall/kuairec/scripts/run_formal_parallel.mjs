// Schedule KuaiRec tasks on the KuaiRand fixed-candidate path.
// Each task retrieves its own 100-item pool before the episode, then scores every candidate.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const scripts=dirname(fileURLToPath(import.meta.url));
const repo=resolve(scripts,'../../../..');
const formalTask=resolve(scripts,'../../unified/formal_task.mjs');
const python=resolve(scripts,'../.venv/bin/python');
const ownConfig=resolve(repo,'experiments/agentic-waterfall/agentrecbench/data/waterfall_config.local.json');
process.env.MODEL_CONFIG_FILE ??= existsSync(ownConfig)?ownConfig:resolve(repo,'experiments/agentic-waterfall/kuairand/data/waterfall_config.local.json');
process.env.WATERFALL_MODEL_TIMEOUT_MS ??= '300000';
delete process.env.WATERFALL_ACCOUNT_INDEX;
if(process.env.OPENAI_API_KEY)throw Error('unset OPENAI_API_KEY so every configured account is used');
if(!existsSync(python))throw Error(`missing kuairec python: ${python}`);

const {loadModelConfig}=await import('../../shared/model-client.mjs');
const {values}=parseArgs({options:{
  input:{type:'string',default:'/tmp/kuairec-test.jsonl'},
  output:{type:'string',default:'/tmp/kuairec-kuairand-method'},
  concurrency:{type:'string'},
  limit:{type:'string'},
  thinking:{type:'string'},
}});
if(values.thinking!==undefined&&!['enabled','disabled'].includes(values.thinking))throw Error('invalid_thinking_mode');
const accounts=loadModelConfig().accounts;
if(!Array.isArray(accounts)||accounts.length<2)throw Error('expected multiple accounts in the model config');
const concurrency=values.concurrency===undefined?accounts.reduce((sum,account)=>sum+account.providerParallelLimit,0):Number(values.concurrency);
if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>128)throw Error('invalid_concurrency');
const limit=values.limit===undefined?Infinity:Number(values.limit);
if(values.limit!==undefined&&(!Number.isSafeInteger(limit)||limit<1))throw Error('invalid_limit');

const raw=readFileSync(values.input);
const tasks=[];
let start=0;
while(start<raw.length&&tasks.length<limit){
  const end=raw.indexOf(10,start);
  const stop=end<0?raw.length:end;
  const line=raw.subarray(start,stop);
  if(line.length){
    const row=JSON.parse(line.toString('utf8'));
    const user=String(row.observation.user_id);
    tasks.push({
      id:`kuairec:${user}`,
      dataset:'kuairec',
      ranking:'candidate_scores',
      behavior_statistics:true,
      root:repo,
      python,
      input_path:values.input,
      input_offset:start,
      input_bytes:line.length,
      ...(values.thinking?{thinking_mode:values.thinking}:{}),
    });
  }
  if(end<0)break;
  start=end+1;
}
const tasksDir=resolve(values.output,'tasks');
const resultsDir=resolve(values.output,'results');
mkdirSync(tasksDir,{recursive:true});
mkdirSync(resultsDir,{recursive:true});
const pending=tasks.filter(task=>!existsSync(resolve(resultsDir,`${task.id.replaceAll(':','-')}.json`)));
console.log(JSON.stringify({
  accounts:accounts.length,
  limits:accounts.map(account=>account.providerParallelLimit),
  concurrency,
  selected:tasks.length,
  pending:pending.length,
  skipped:tasks.length-pending.length,
  thinking:values.thinking||'default',
}));

const children=new Set();
let stop=false;
function stopSpawning(){stop=true;}
process.on('SIGINT',stopSpawning);
process.on('SIGTERM',stopSpawning);

function runOne(task){
  const safe=task.id.replaceAll(':','-');
  const configPath=resolve(tasksDir,`${safe}.json`);
  const output=resolve(resultsDir,`${safe}.json`);
  writeFileSync(configPath,JSON.stringify(task));
  return new Promise(done=>{
    const child=spawn(process.execPath,[formalTask,configPath,output],{cwd:repo,env:process.env,stdio:['ignore','pipe','pipe']});
    children.add(child);
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=chunk);
    child.stderr.on('data',chunk=>stderr+=chunk);
    child.on('close',code=>{
      children.delete(child);
      const line=stdout.trim().split('\n').at(-1)||'';
      if(code===0&&existsSync(output)){
        console.log(line||JSON.stringify({id:task.id,status:'written'}));
        done(true);
        return;
      }
      console.error(JSON.stringify({id:task.id,status:'failed',exit_code:code,stderr:stderr.slice(-500)}));
      done(false);
    });
  });
}

let cursor=0,failed=0,finished=0;
async function worker(){
  while(!stop){
    const index=cursor++;
    if(index>=pending.length)return;
    const ok=await runOne(pending[index]);
    finished++;
    if(!ok)failed++;
  }
}
await Promise.all(Array.from({length:Math.min(concurrency,Math.max(pending.length,1))},()=>worker()));
if(stop)for(const child of children)child.kill('SIGTERM');
console.log(JSON.stringify({finished,failed,stopped:stop,pending:pending.length}));
if(failed||stop)process.exitCode=2;

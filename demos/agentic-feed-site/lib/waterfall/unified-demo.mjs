import {demoInput} from './unified-input.mjs';
import {searchDiscoveryPool} from './research-candidate-pool.mjs';
import {runEpisode} from './waterfall-core.mjs';
import {randomUUID} from 'node:crypto';
import {acquire,id,hash,check,rulePlan,ruleRank,seeds} from './core.mjs';
import {readModelResponse} from './model-response.mjs';
import {interleaveBySource} from '../../public/feed-layout.js';

export function demoModelCall(config,signal,{thinkingMode}={}){
 return async request=>{
  if(!config?.key)throw Error('还没有配置 API key');
  const attempt_id=randomUUID(),started_at=new Date().toISOString();
  const parameters={...config.requestParameters,...(thinkingMode==='enabled'&&config.requestParameters?.thinking?{enable_thinking:true,thinking:{type:'enabled'},extra_body:{...config.requestParameters.extra_body,thinking:{type:'enabled'}}}:{}),stream:true,stream_options:{include_usage:true}};
  const body={model:config.model,...parameters,...request};
  try{
   const timeout=AbortSignal.timeout(Math.max(config.timeoutMs||60000,600000));
   const signals=[signal,config.signal,timeout].filter(Boolean);
   const response=await fetch(config.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.key}`},body:JSON.stringify(body),signal:signals.length>1?AbortSignal.any(signals):timeout});
   if(!response.ok){
    const response_body=(await response.text()).split(config.key).join('[REDACTED]').replace(/Bearer\s+[^\s"']+/gi,'Bearer [REDACTED]');
    throw Object.assign(Error(`model_http_${response.status}`),{http_status:response.status,response_body});
   }
   const result=await readModelResponse(response),content=result.choices?.[0]?.message?.content,finish_reason=result.choices?.[0]?.finish_reason||null;
   if(typeof content!=='string')throw Error('model_missing_content');
   return {attempt_id,status:'success',requested_model:config.model,provider_response_model:result.model||null,content,...(typeof result.choices?.[0]?.message?.reasoning_content==='string'?{reasoning_content:result.choices[0].message.reasoning_content}:{}),...(result.stream_metadata?{stream_metadata:result.stream_metadata}:{}),usage:result.usage||null,finish_reason,request_settings:{...parameters,temperature:body.temperature,max_tokens:body.max_tokens},started_at,completed_at:new Date().toISOString()};
  }catch(error){
   error.receipt={attempt_id,status:'failed',error:error.message,requested_model:config.model,...(error.http_status?{http_status:error.http_status,response_body:error.response_body}:{}),...(error.partialResponse?{partial_response:error.partialResponse,stream_diagnostic:error.streamDiagnostic}:{}),request_settings:{...parameters,temperature:body.temperature,max_tokens:body.max_tokens},started_at,completed_at:new Date().toISOString()};throw error;
  }
 };
}

export const DISCOVERY_MIN_SLATE=15;
export const DISCOVERY_MAX_SLATE=25;
export const DISCOVERY_COMMAND_RESERVE=8;
const COMMAND_FILLERS=['可不可以','能不能','有没有','可以','给我','帮我','想看','想要','关于','推荐','推送','来点','看看','一些','一下','这个','那个','什么','怎么','相关','内容','请','吗','的','了','吧','呢','啊','呀','和','与','或'];
const LATIN_STOP=new Set(['of','to','and','the','for','in','on','or','is','it','be','at','by','my','me']);

export function discoveryCommandTerms(command,interests=[]){
 const interestSet=new Set((interests||[]).map(item=>String(item).normalize('NFKC').trim().toLowerCase()).filter(Boolean));
 const text=String(command??'').normalize('NFKC').trim().toLowerCase();
 if(!text)return [];
 const latin=[];
 for(const match of text.matchAll(/[a-z0-9]+(?:[ '\u2019-][a-z0-9]+)*/g)){
  const parts=match[0].split(/[^a-z0-9]+/).filter(part=>part.length>=2&&!LATIN_STOP.has(part));
  if(parts.length>=2)latin.push(parts.join(' '));
  else if(parts.length===1&&!interestSet.has(parts[0]))latin.push(parts[0]);
 }
 let han=text.replace(/[a-z0-9][a-z0-9 '\u2019-]*/g,' ');
 for(const word of [...COMMAND_FILLERS].sort((a,b)=>b.length-a.length))han=han.split(word).join(' ');
 const chinese=(han.match(/[\p{Script=Han}]{2,12}/gu)||[]).filter(chunk=>!interestSet.has(chunk));
 return [...new Set([...latin,...chinese])];
}

export function discoveryQuotas({interests=[],topK=DISCOVERY_MAX_SLATE,commandTerms=[],offset=0}={}){
 const tags=[...new Set((interests||[]).map(item=>String(item).trim()).filter(Boolean))];
 const command=commandTerms.length?Math.min(DISCOVERY_COMMAND_RESERVE,Math.max(0,topK)):0;
 const rest=Math.max(0,topK-command),quotas=tags.map(()=>0);
 if(!tags.length||!rest)return {command,tags,quotas};
 if(tags.length>rest){
  const start=((offset%tags.length)+tags.length)%tags.length;
  for(let index=0;index<rest;index++)quotas[(start+index)%tags.length]=1;
  return {command,tags,quotas};
 }
 const base=Math.floor(rest/tags.length),extra=rest%tags.length;
 for(let index=0;index<tags.length;index++)quotas[index]=base+(index<extra?1:0);
 return {command,tags,quotas};
}

export function discoverySlate({pool=[],commandIds=[],commandQuota=0,interests=[],topK=DISCOVERY_MAX_SLATE}={}){
 const rows=(pool||[]).filter(item=>item&&typeof item.id==='string');
 const byId=new Map(rows.map(item=>[item.id,item]));
 const ordered=ids=>interleaveBySource([...new Set(ids)].map(id=>byId.get(id)).filter(Boolean),item=>item.source_id||item.source||item.id).map(item=>item.id);
 const command=ordered(commandIds);
 const columns=(interests||[]).map(lane=>({quota:Math.max(0,lane?.quota||0),ids:ordered(lane?.ids||[])}));
 const used=new Set(),selected=[];
 const pull=(ids,count)=>{
  let got=0;
  for(const id of ids){
   if(got>=count||selected.length>=topK||used.has(id)||!byId.has(id))continue;
   used.add(id);selected.push(id);got++;
  }
  return got;
 };
 pull(command,commandQuota);
 let pending=true;
 while(selected.length<topK&&pending){
  pending=false;
  for(const column of columns){
   if(selected.length>=topK||(column.taken||0)>=column.quota)continue;
   if(pull(column.ids,1)){column.taken=(column.taken||0)+1;pending=true;}
  }
 }
 let added=true;
 while(selected.length<topK&&added){
  added=false;
  for(const ids of [...columns.map(column=>column.ids),command])if(selected.length<topK&&pull(ids,1))added=true;
 }
 if(selected.length)return selected.slice(0,topK);
 return ordered(rows.map(item=>item.id)).slice(0,topK);
}

export function mixSourceRuns(items){
 const list=Array.isArray(items)?items:[];
 return interleaveBySource(list,item=>typeof item?.source==='string'&&item.source?item.source:item?.id||'');
}

export function coverAllSources(decision,sources,toolBudget){
 if(!decision||!Array.isArray(decision.actions))return null;
 const acquires=decision.actions.filter(action=>action?.kind==='acquire'&&Array.isArray(action.arguments?.source_ids)&&action.arguments.source_ids.length);
 if(!acquires.length)return null;
 const covered=new Set(acquires.flatMap(action=>action.arguments.source_ids));
 let remaining=toolBudget-acquires.reduce((count,action)=>count+action.arguments.source_ids.length,0);
 const extra=[];
 for(const source of sources||[]){
  if(!source?.id||covered.has(source.id)||remaining<1)continue;
  const modes=Array.isArray(source.modes)?source.modes:[];
  const modalities=source.modalities||source.content_types;
  if(!modes.length||!Array.isArray(modalities)||!modalities.length)continue;
  const template=acquires[extra.length%acquires.length].arguments;
  const mode=modes.includes(template.mode)?template.mode:modes.includes('search')?'search':modes[0];
  const limit=Math.min(Number.isInteger(template.limit)&&template.limit>0?template.limit:8,8);
  extra.push({action_id:`cover:${source.id}`,kind:'acquire',arguments:{source_ids:[source.id],mode,query:typeof template.query==='string'?template.query:'',content_types:[...modalities],limit},evidence_refs:[],depends_on:[]});
  covered.add(source.id);remaining--;
 }
 return extra.length?{...decision,actions:[...decision.actions,...extra]}:decision;
}

// Keep a follow-up retrieval that asks for more sources than the remaining allowance.
// Dropping the whole decision makes the model repeat it until the call budget is gone.
export function fitAcquireBudget(decision,remaining){
 if(!decision||!Array.isArray(decision.actions)||!Number.isInteger(remaining)||remaining<0)return null;
 let left=remaining,dropped=false;const actions=[];
 for(const action of decision.actions){
  if(action?.kind==='lookup_history'){
   if(left<1){dropped=true;continue;}
   left-=1;actions.push(action);continue;
  }
  const sourceIds=action?.kind==='acquire'&&Array.isArray(action.arguments?.source_ids)?action.arguments.source_ids:null;
  if(!sourceIds){actions.push(action);continue;}
  if(!sourceIds.length||left<1){dropped=true;continue;}
  if(sourceIds.length>left){dropped=true;actions.push({...action,arguments:{...action.arguments,source_ids:sourceIds.slice(0,left)}});left=0;continue;}
  left-=sourceIds.length;actions.push(action);
 }
 return dropped?{...decision,actions}:null;
}

export function rankAvailableCandidates(observation){
 const pool=observation?.environment?.candidate_pool||[];
 const indices=pool.map(item=>item.candidate_index).filter(index=>Number.isInteger(index)&&index>=1);
 if(!indices.length||new Set(indices).size!==indices.length)return null;
 const pending=observation.environment?.pending_queue;
 return {decision_id:observation.decision_id,actions:[{action_id:`discovery:available:${pool.length}`,kind:'recommend',arguments:{ordered_candidate_indices:indices,delivery:Array.isArray(pending)&&pending.length?'replace_pending':'append'},evidence_refs:[],depends_on:[]}]};
}

export function reconcileDiscoveryDecision(decision,observation){
 if(!decision||!Array.isArray(decision.actions))return decision;
 const remaining=observation?.environment?.budget?.remaining_tool_calls;
 const fitted=Number.isInteger(remaining)?fitAcquireBudget(decision,remaining):null;
 const next=fitted||decision;
 const keeps=next.actions.some(action=>['recommend','idle','update_state','respond'].includes(action?.kind));
 if(remaining===0&&!keeps){const ranked=rankAvailableCandidates(observation);if(ranked)return ranked;}
 return next;
}

export async function runDemo(snapshot,{userId,sessionId,modelCall,decide,acquireSource,lookupHistory,onAction,topK=1000,protocol:protocolOverride,allowAcquire=true,mixSources=false,coverAllSources:coverSources=false,minSlate}={}){
 check(Number.isInteger(topK)&&topK>0&&topK<=1000,'topK must be an integer from 1 to 1000');
 const input=demoInput(snapshot,{userId,sessionId});
 let historyReads=0;
 if(lookupHistory){
  const seen=Object.fromEntries(['dialogue','behavior_events'].map(field=>[field,new Set(input.observation[field].map(row=>row.id))]));
  for(let offset=0;;){
   const page=await lookupHistory({query:'',offset,limit:100},{observation:input.observation});historyReads++;
   for(const field of ['dialogue','behavior_events'])for(const row of page[field]||[])if(!seen[field].has(row.id)){input.observation[field].push(structuredClone(row));seen[field].add(row.id);}
   if(page.next_offset==null)break;
   check(Number.isInteger(page.next_offset)&&page.next_offset>offset,'invalid_history_pagination');offset=page.next_offset;
  }
 }
 input.protocol={mode:'acquire',top_k:topK,max_model_calls:20,max_tool_calls:20,max_acquired_items:1000,max_output_tokens:32768,...protocolOverride,...(Number.isInteger(minSlate)&&minSlate>0?{min_slate:minSlate}:{})};
 if(coverSources)input.protocol.max_tool_calls=Math.max(input.protocol.max_tool_calls,(snapshot.available_sources||[]).length*4+8);
 const discoveryNote=' For this discovery feed, the runtime searches every available source in parallel on the first retrieval, reusing your queries for any source you did not name. After those results return, rank the candidates when the slate already has enough items. If it does not, search the interests that are still missing, and keep that request within remaining_tool_calls. When no tool calls remain, recommend every candidate already in the pool.';
 let coveredSources=false;
 const callModel=modelCall?async(request,meta)=>{
  const noted=coverSources?{...request,messages:(request.messages||[]).map((message,index)=>index===0&&message?.role==='system'?{...message,content:`${message.content}${discoveryNote}`}:message)}:request;
  const receipt=await modelCall(noted,meta);
  if(typeof receipt?.content!=='string')return receipt;
  let decision;try{decision=JSON.parse(receipt.content);}catch{return receipt;}
  const original=decision;
  if(coverSources&&!coveredSources){
   const expanded=coverAllSources(decision,snapshot.available_sources,input.protocol.max_tool_calls);
   if(expanded){coveredSources=true;decision=expanded;}
  }
  let observation=null;try{observation=JSON.parse(request.messages?.at?.(-1)?.content||'{}').observation||null;}catch{}
  const reconciled=reconcileDiscoveryDecision(decision,observation);
  return reconciled===original?receipt:{...receipt,content:JSON.stringify(reconciled)};
 }:modelCall;
 const original=new Map(input.observation.user_state.records.map(record=>[record.id,JSON.stringify(record)]));
 const items=new Map((snapshot.candidate_pool||[]).map(item=>[item.id,structuredClone(item)]));
 const acquire=async(args,context)=>{
  const found=[],seen=new Set();let remaining=args.source_ids.length;
  const results=await Promise.all(args.source_ids.map(async(source,index)=>{
   const result=await acquireSource(source,args,context);remaining--;
   // Reserve each source's share so network speed cannot exclude slower sources.
   const share=Math.floor(args.limit/args.source_ids.length)+(index<args.limit%args.source_ids.length?1:0);
   const fresh=(result.items||[]).filter(item=>!seen.has(item.id)).slice(0,share);
   fresh.forEach(item=>{seen.add(item.id);items.set(item.id,item);found.push(item);});
   if(remaining&&fresh.length)context.onItems(fresh.map(item=>({id:item.id,title:item.title,abstract:item.summary,source_id:item.source,content_type:item.modality,url:item.url,content_hash:item.content_hash,published_at:item.published_at})));
   return result;
  }));
  const successes=results.filter(result=>result.status!=='failed');
  if(!successes.length)throw Error('all_sources_failed');
  for(let i=0;found.length<args.limit&&i<Math.max(0,...results.map(result=>result.items?.length||0));i++)for(const result of results){
   const item=result.items?.[i];if(!item||seen.has(item.id)||found.length>=args.limit)continue;
   seen.add(item.id);items.set(item.id,item);found.push(item);
  }
  return {items:found.map(item=>({id:item.id,title:item.title,abstract:item.summary,source_id:item.source,content_type:item.modality,url:item.url,content_hash:item.content_hash,published_at:item.published_at})),evidence:results.map(({items,...rest})=>rest),actual_requests:args.source_ids.length};
 };
 const present=ids=>{const slate=ids.map(id=>items.get(id)).filter(Boolean);return mixSources?mixSourceRuns(slate):slate;};
 const runtime=await runEpisode(input,{modelCall:callModel,decide,...(allowAcquire?{acquire}:{}),lookupHistory,onAction:onAction?(receipt,progress)=>onAction(receipt,{...progress,items:[...items.values()],slate:present(receipt.result?.queued_item_ids||[])}):undefined});
 runtime.preparation_history_reads=historyReads;
 if(runtime.status==='failed')throw Object.assign(new Error(`本轮推荐未完成：${runtime.error}`),{status:502,runtime});
 const state=structuredClone(snapshot.state);
 if(runtime.state_after.version!==state.version){
  state.version=runtime.state_after.version;
  state.entries=runtime.state_after.records.flatMap(record=>{
   if(original.get(record.id)===JSON.stringify(record)){
    if(record.legacy)return [record.legacy];
    const old=state.entries.find(entry=>entry.canonical_record?.id===record.id);
    return old?[old]:[];
   }
   const legacy=record.legacy||{};
   return [{...legacy,type:'update_state',target:record.kind==='task'?'goal':'memory',value:String(record.value),scope:'profile',topic:String(record.key).slice(0,60),lifetime:'persistent',version:state.version,evidence_ids:record.evidence_refs||[],canonical_record:structuredClone(record)}];
  });
 }
 const keep=runtime.status==='idle'&&runtime.trace.some(step=>step.execution_results.some(entry=>entry.kind==='idle'&&entry.status==='success'&&entry.result?.mode==='keep'));
 const kept=snapshot.previous_slate_ids.map(id=>items.get(id)).filter(Boolean);
 return {runtime,state_after:state,slate:keep?kept:present(runtime.ordered_item_ids),content_items:[...items.values()]};
}

// The local sample supplies decisions and content. The shared runtime validates and executes both.
function sampleDecider(snapshot,items){
 const policy='joint-v1';
 const plan=rulePlan(snapshot,policy).actions;
 return (observation,{call_index})=>{
  const {decision_id,environment,user_state}=observation;
  const actions=[];
  const append=(kind,args,evidence_refs=[])=>actions.push({action_id:`sample:${call_index}:${actions.length}`,kind,arguments:args,evidence_refs,depends_on:[]});
  if(call_index===0){
   const edits=plan.filter(action=>action.type==='update_state').map(action=>({op:'upsert',record:{
    id:`sample:${action.target}:${action.topic}`,kind:action.target==='goal'?'task':'episode',key:action.topic,value:action.value,
    scope:action.scope,scope_id:null,status:action.value==='completed'?'completed':'active',basis:'explicit',evidence_refs:[snapshot.command_event_id||snapshot.id]
   }}));
   if(edits.length)append('update_state',{base_version:user_state.version,edits},edits[0].record.evidence_refs);
   for(const action of plan){
    if(action.type==='acquire')append('acquire',{source_ids:[action.source],mode:action.mode,query:action.query,content_types:[action.modality],limit:items.size});
    if(action.type==='respond')append('respond',{kind:'explain',text:action.text});
   }
   if(actions.some(action=>action.kind==='acquire'||action.kind==='update_state'))return {decision_id,actions};
  }
  if(environment.candidate_pool.length&&!(plan.length===1&&plan[0].type==='keep')){
   const candidates=environment.candidate_pool.map(item=>items.get(item.id)).filter(Boolean);
   const ranking=ruleRank(snapshot,policy,candidates,snapshot.state).actions[0].candidate_ids;
   append('recommend',{ordered_item_ids:ranking.slice(0,environment.recommendation_constraints.top_k),delivery:snapshot.pending_queue?'replace_pending':'append'});
  }else append('idle',{mode:'keep'});
  return {decision_id,actions};
 };
}

// Discovery-only rule controller. A command keeps a small block; every selected interest gets its own share.
export function discoveryRuleDecider(snapshot){
 const policy='joint-v1';
 const plan=rulePlan(snapshot,policy).actions;
 const planned=plan.find(action=>action.type==='acquire');
 const interests=[...new Set((snapshot.state?.interests||[]).map(item=>String(item).trim()).filter(Boolean))];
 const commandTerms=discoveryCommandTerms(snapshot.command,interests);
 return (observation,{call_index})=>{
  const {decision_id,environment}=observation,actions=[];
  const append=(kind,args,evidence_refs=[])=>actions.push({action_id:`rules:${call_index}:${actions.length}`,kind,arguments:args,evidence_refs,depends_on:[]});
  if(plan.length===1&&plan[0].type==='keep'){append('idle',{mode:'keep'});return {decision_id,actions};}
  const pool=environment.candidate_pool||[],topK=environment.recommendation_constraints.top_k||DISCOVERY_MAX_SLATE;
  const share=discoveryQuotas({interests,topK,commandTerms,offset:(snapshot.rendered_ids||[]).length});
  const acquired=query=>[...new Set((environment.tool_results||[]).flatMap(row=>row.kind==='acquire'&&row.status==='success'&&row.result?.request?.query===query?row.result.item_ids||[]:[]))];
  const presentCount=ids=>ids.filter(id=>pool.some(item=>item.id===id)).length;
  const recommend=()=>{
   const ordered=discoverySlate({pool,commandIds:commandTerms.flatMap(acquired),commandQuota:share.command,interests:share.tags.map((tag,index)=>({quota:share.quotas[index],ids:acquired(tag)})),topK});
   if(!ordered.length)throw Error('没有可用候选');
   append('recommend',{ordered_item_ids:ordered,delivery:snapshot.pending_queue?'replace_pending':'append'});
   return {decision_id,actions};
  };
  const sources=(environment.sources||[]).filter(source=>Array.isArray(source.modes)&&source.modes.length);
  const covered=(query,sourceId)=>(environment.tool_results||[]).some(row=>row.kind==='acquire'&&row.status==='success'&&row.result?.request?.query===query&&(row.result.request.source_ids||[]).includes(sourceId));
  const open=query=>sources.some(source=>!covered(query,source.id));
  const commandIds=commandTerms.flatMap(acquired);
  let query=commandTerms.length&&presentCount(commandIds)<share.command?commandTerms.find(open):null;
  if(!query){
   const index=share.tags.findIndex((tag,tagIndex)=>share.quotas[tagIndex]>0&&presentCount(acquired(tag))<share.quotas[tagIndex]&&open(tag));
   if(index>=0)query=share.tags[index];
  }
  if(!query&&!commandTerms.length&&!share.tags.length&&pool.length<topK){
   const fallback=planned?.query||'科学';
   if(open(fallback))query=fallback;
  }
  const remaining=environment.budget?.remaining_tool_calls;
  const room=Number.isInteger(remaining)?remaining:sources.length;
  if(!query||!sources.length||room<1){if(pool.length)return recommend();throw Error('没有可用候选');}
  const batch=sources.filter(source=>!covered(query,source.id)).slice(0,room);
  if(call_index===0){
   const edits=plan.filter(action=>action.type==='update_state').map(action=>({op:'upsert',record:{
    id:`rules:${action.target}:${action.topic}`,kind:action.target==='goal'?'task':'episode',key:action.topic,value:action.value,
    scope:action.scope,scope_id:null,status:action.value==='completed'?'completed':'active',basis:'explicit',evidence_refs:[snapshot.command_event_id||snapshot.id]
   }}));
   if(edits.length)append('update_state',{base_version:observation.user_state.version,edits},edits[0].record.evidence_refs);
   for(const action of plan)if(action.type==='respond')append('respond',{kind:'explain',text:action.text});
  }
  const want=commandTerms.includes(query)?share.command:share.quotas[share.tags.indexOf(query)]||topK;
  const have=commandTerms.includes(query)?presentCount(commandIds):presentCount(acquired(query));
  const limit=Math.min(50,Math.max(1,want-have));
  for(const source of batch){
   const mode=source.modes.includes(planned?.mode)?planned.mode:source.modes.includes('search')?'search':source.modes[0];
   const modality=(source.modalities||source.content_types||['text'])[0];
   append('acquire',{source_ids:[source.id],mode,query,content_types:[modality],limit});
  }
  return {decision_id,actions};
 };
}

function runtimeTrace(runtime){
 return runtime.model_calls.map((call,index)=>{const step=runtime.trace.find(item=>item.call_index===index);return {phase:'unified',at:call.completed_at||new Date().toISOString(),...call,actions:call.parsed_output?.actions||[],normalized_output:step?.decision||null,execution_results:step?.execution_results||[],dispatch_groups:step?.dispatch_groups||[],state_after:step?.state_after||null};});
}

export async function executeUnifiedPolicy(snapshot,config,sourceConfig,{userId,sessionId,lookupHistory,signal,onAction,onTrace=()=>{},nextPage=()=>1,frozen=null,sampleMode=false,discoveryMethod='simple',discoveryPool=null,mixSources=false,minSlate}={}){
 const started=Date.now();
 const sampleItems=sampleMode?seeds():null;
 const acquireSource=async(source,args)=>{
  if(frozen)return {source,status:'frozen',items:frozen.items.slice(0,args.limit)};
  if(discoveryPool){
   const items=searchDiscoveryPool(discoveryPool,{source,query:args.query||'',modality:args.content_types,excludedIds:snapshot.rendered_ids||[],limit:args.limit,match:'phrase'});
   return {source,status:items.length?'ok':'empty',items};
  }
  if(sampleItems){
   const rendered=new Set(snapshot.rendered_ids||[]);
   const items=sampleItems.filter(item=>!rendered.has(item.id)).slice(0,args.limit);
   return {source,items,status:items.length?'ok':'empty'};
  }
  const entry=snapshot.available_sources.find(item=>item.id===source);
  const modality=args.content_types?.find(type=>entry.modalities.includes(type))||entry.modalities[0];
  const action={source,mode:args.mode,query:args.query||'',modality};
  return acquire(action,sourceConfig,{excludedIds:snapshot.rendered_ids||[],limit:args.limit,...(source==='bilibili'?{page:nextPage(action)}:{})});
 };
 let result;
 const input=frozen?{...snapshot,candidate_pool:frozen.items}:snapshot;
 const rules=!sampleMode&&discoveryMethod!=='waterfall';
 const discoveryLanes=Math.max(1,(input.state?.interests||[]).length+discoveryCommandTerms(input.command,input.state?.interests||[]).length);
 const decisionSource=sampleMode?{decide:sampleDecider(input,new Map([...sampleItems,...input.candidate_pool].map(item=>[item.id,item]))),topK:3}:rules?{decide:discoveryRuleDecider(input),topK:DISCOVERY_MAX_SLATE,protocol:{max_tool_calls:Math.max(20,(snapshot.available_sources||[]).length*discoveryLanes+8)}}:{modelCall:demoModelCall(config,signal,{thinkingMode:'enabled'})};
 try{result=await runDemo(input,{userId,sessionId,...decisionSource,acquireSource,lookupHistory,onAction,mixSources:mixSources&&!rules,coverAllSources:Boolean(discoveryPool)&&!sampleMode&&!rules,...(sampleMode||!Number.isInteger(minSlate)?{}:{minSlate})});}
 catch(error){if(error.runtime){error.partial_trace=runtimeTrace(error.runtime);if(error.partial_trace.length)error.partial_trace.at(-1).error=error.message;error.partial_trace.push({phase:'failure',failed_phase:'unified',error:error.message,model_metadata:error.runtime.model_calls.at(-1)||null,at:new Date().toISOString()});for(const entry of error.partial_trace)await onTrace(entry);}throw error;}
 const trace=runtimeTrace(result.runtime);
 for(const entry of trace)await onTrace(entry);
 const response=result.runtime.trace.flatMap(step=>step.execution_results).find(entry=>entry.kind==='respond'&&entry.status==='success')?.result?.response?.text||'';
 return {policy_id:'joint-v1',policy_version:result.runtime.runtime_version,prompt_version:result.runtime.runtime_version,mode:sampleMode?'sample':rules?'rules':'llm',model:sampleMode||rules?null:config?.model||null,input_snapshot:snapshot,state_before_version:snapshot.state.version,state_after:result.state_after,content_snapshot:{id:id(),hash:hash(result.content_items),items:result.content_items},slate:result.slate,reason:'',response,trace,duration_ms:Date.now()-started,runtime_source_sha256:result.runtime.runtime_source_sha256};
}

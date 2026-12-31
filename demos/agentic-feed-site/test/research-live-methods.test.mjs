import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {acquireSource as sharedAcquire} from '../lib/waterfall/sources.mjs';
import {createResearchRunner} from '../scripts/research-live-methods.mjs';
import {selectResearchCandidates} from '../lib/waterfall/research-candidate-pool.mjs';
import {researchPublicInput} from '../lib/waterfall/research-input.mjs';

const here=dirname(fileURLToPath(import.meta.url));
let workspace=here;
while(!existsSync(resolve(workspace,'methods/agentic-waterfall/i2agent/adapter.py'))&&dirname(workspace)!==workspace)workspace=dirname(workspace);
const researchRoot=resolve(workspace,'methods/agentic-waterfall');
const capabilities=[{id:'zhihu',name:'知乎',configured:true,allowed:true,modes:['search'],modalities:['text']},{id:'steam',configured:true,allowed:true,modes:['explore'],modalities:['text']},{id:'disabled',configured:true,allowed:false,modes:['search'],modalities:['text']}];
const cards=Array.from({length:8},(_,i)=>({id:`live-${i}`,source:'zhihu',title:`Camera ${i}`,summary:'actual injected transport result',url:`https://www.zhihu.com/question/${i+1}`,origin:'live',modality:'text',content_hash:`hash-${i}`}));
const snapshot=()=>({id:'input',captured_at:'2026-10-31T00:00:00Z',command:'camera',state:{version:4,profile:'profile',interests:['camera'],entries:[{origin:'user_edit',target:'memory',value:'explicit-tripod'},{origin:'model',value:'PRIVATE_INFERENCE'}],memory:'PRIVATE_MEMORY'},candidate_pool:[{id:'PRIVATE_CANDIDATE'}],available_sources:capabilities,behavior:[{id:'a',type:'open',content_id:'history-a',title:'Camera A'},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B'},{id:'rating',type:'evaluation',text:'PRIVATE_RATING'}]});
const receipt=value=>({attempt_id:crypto.randomUUID(),status:'success',finish_reason:'stop',content:JSON.stringify(value),usage:{prompt_tokens:1,completion_tokens:1}});
async function setup(options={}){
 const path=resolve(here,'../scripts/research-live-methods.mjs');assert.ok(existsSync(path),'live runner must exist');
 const {createResearchRunner}=await import(path);const calls=[],python=[],archive=[];
 const modelCall=async request=>{
  calls.push(request);let input;try{input=JSON.parse(request.messages.at(-1).content);}catch{}
  if(input?.stage==='state')return receipt({user_state_md:'# User State\n## Current Needs\nPhotography',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
  if(input?.stage==='plan')return receipt({plan_md:'## Display Plan\nPhotography\n## Search Instructions\n### [search-1]\n- Platform: zhihu\n- Query: camera'});
  if(input?.stage==='curate')return receipt({sections:[{label:'Right now',topic:'Photography',cards:[4,0].map(i=>({title:cards[i].title,source:'知乎',href:cards[i].url,summary:cards[i].summary}))},{label:'Explore',topic:'Photography',cards:[0,3,1,2].map(i=>({title:cards[i].title,source:'知乎',href:cards[i].url,summary:cards[i].summary}))}]});
  if(input?.stage==='generic-agent')return receipt(input.input.search_results.length?{state:'own generic state',ordered_indices:[1,2,3,4,5]}:{state:'own generic state',queries:[{source:'zhihu',mode:'search',query:'camera'}]});
  const data=input;return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'get',kind:'acquire',arguments:{source_ids:['zhihu'],mode:'search',query:'camera',limit:8},evidence_refs:[],depends_on:[]},{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:cards.slice(0,5).map(x=>x.id),delivery:'replace_pending'},evidence_refs:[],depends_on:['get']}]});
 };
 const pythonCall=async(operation,payload)=>{python.push({operation,payload});if(operation==='packets')return {packets:'## Update Packet 1\nactual visible evidence'};if(operation==='i2agent')return {ordered_item_ids:payload.candidates.map(x=>x.id),model_calls:5,source_sha256:'author-pin'};if(operation==='fixed')return {ordered_item_ids:payload.catalog.map(x=>x.id),acquired_ids:payload.catalog.map(x=>x.id),retrieval:'BM25+BGE-M3 RRF(60)',reranker:'BAAI/bge-reranker-v2-m3'};throw Error('unexpected Python operation');};
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,sourceConfig:{},acquireSource:async(action,config,{limit})=>({source:action.source,status:'ok',items:cards.map(x=>({...x,id:action.source==='zhihu'?x.id:`${action.source}-${x.id}`,source:action.source})).slice(0,limit)}),modelCall,pythonCall,archive:entry=>archive.push(structuredClone(entry)),methodIds:['waterfall','clawrec','i2agent','generic-agent','fixed-retrieval'],...options});
 return {run,calls,python,archive,modelCall};
}

test('all five methods use independently retrieved live material and common raw input',async()=>{
 const {run,calls,python,archive}=await setup();const result=await run({snapshot:snapshot(),history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only'});
 assert.deepEqual(result.methods.map(x=>x.status),Array(5).fill('submitted'));
 assert.equal(result.environment.network_sources,true);assert.equal(result.environment.catalog_sha256,undefined);
 assert.deepEqual(result.environment.active_sources,['zhihu','steam']);
 assert.ok(result.methods.every(x=>x.slate.length===5&&x.slate.every(card=>card.origin==='live')));
 assert.equal(python.filter(x=>x.operation==='packets').length,1);
 assert.ok(python.find(x=>x.operation==='fixed').payload.query.includes('explicit-tripod'));
 assert.equal(python.find(x=>x.operation==='fixed').payload.index_path,undefined);
 assert.ok(!JSON.stringify(calls).includes('PRIVATE_'));
 assert.ok(archive.some(x=>x.event==='tool_start'&&x.method_id==='fixed-retrieval'));
 assert.ok(archive.some(x=>x.event==='tool_finish'&&x.method_id==='fixed-retrieval'));
 assert.ok(result.methods.every(x=>x.protocol.max_tool_calls===20));
});

test('failed real retrieval stays failed and cannot become a recommendation',async()=>{
 const {run}=await setup({acquireSource:async()=>({status:'failed',error:'provider_http_429',items:[]})});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 assert.ok(result.methods.every(x=>x.status==='failed'&&x.slate.length===0));
 assert.ok(result.methods.every(x=>x.trace.some(t=>t.phase==='source_call'&&t.status==='failed')));
});

test('i2Agent never fabricates missing positive history',async()=>{
 const {run,python}=await setup();const input=snapshot();input.behavior=[];
 const result=await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 assert.equal(result.methods.find(x=>x.method_id==='i2agent').status,'not_applicable');assert.ok(!python.some(x=>x.operation==='i2agent'));
});

test('archive failures stop execution before a model or source request',async()=>{
 const {run}=await setup({archive:()=>{throw Error('disk full');},modelCall:()=>{throw Error('must not call');},acquireSource:()=>{throw Error('must not call');}});
 await assert.rejects(run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'}),/research_archive_failed/);
});

test('generic Agent can autonomously retrieve repeatedly but cannot exceed common network ceiling',async()=>{
 const {run}=await setup({modelCall:async request=>{let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}if(data?.stage==='generic-agent')return receipt({queries:Array.from({length:21},()=>({source:'zhihu',mode:'search',query:'camera'}))});throw Error('other methods deliberately fail');}});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 const generic=result.methods.find(x=>x.method_id==='generic-agent');assert.equal(generic.status,'failed');assert.match(generic.error,/budget/);
});

test('each live request has the same bounded item ceiling even when an Agent requests more',async()=>{
 const requests=[];const {run}=await setup({acquireSource:async(action,config,options)=>{requests.push(options);return {status:'ok',items:cards.slice(0,options.limit).map(x=>({...x,source:action.source}))};},modelCall:async request=>{let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}if(data?.stage==='generic-agent')return receipt(data.input.search_results.length?{ordered_indices:[1]}:{queries:[{source:'zhihu',mode:'search',query:'camera',limit:999}]});throw Error('other methods deliberately fail');}});
 await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});assert.ok(requests.length);assert.ok(requests.every(x=>x.limit<=50));
});

test('ClawRec packets increment only its own already processed natural evidence',async()=>{
 const {run,python}=await setup();const input={snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'};
 await run(input);await run(input);await run({...input,userId:'different-user'});
 const packets=python.filter(x=>x.operation==='packets');assert.ok(packets[0].payload.records.length);assert.deepEqual(packets[1].payload.records,[]);assert.ok(packets[2].payload.records.length);
});

test('deterministic retrieval uses separate raw interests and latest expression without concatenating history',async()=>{
 const calls=[];const {run}=await setup({acquireSource:async(action,config,{limit})=>{calls.push(action);return {status:'ok',items:cards.map(x=>({...x,id:`${action.source}-${x.id}`,source:action.source})).slice(0,limit)};}});
 const input=snapshot();input.command='AI agents';input.state.interests=['machine learning','open source'];input.state.entries=[];input.available_sources=[capabilities[0]];
 const result=await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 const fixed=result.methods.find(x=>x.method_id==='fixed-retrieval');const queries=fixed.trace.filter(x=>x.phase==='source_call').map(x=>x.request.query);
 assert.deepEqual(queries,['AI agents','machine learning','open source']);assert.ok(queries.every(x=>!x.includes('Camera A')));assert.ok(queries.length<20);
});

test('repeated live queries advance pages only within their own method run and request combination',async()=>{
 const {run}=await setup({acquireSource:async(action,config,options)=>{const item={...cards[0],id:`${action.source}-${action.query.trim()}-${options.page}`,source:action.source,content_hash:`${action.source}-${action.query.trim()}-${options.page}`};await config.onCapture({source:action.source,request:{...action,...options},results:[item],status:'ok'});return {status:'ok',items:[item]};},modelCall:async request=>{
  const data=JSON.parse(request.messages.at(-1).content);if(data.stage!=='generic-agent')throw Error('only testing autonomous live queries');
  return receipt(data.input.search_results.length?{ordered_indices:[1]}:{queries:[{source:'zhihu',mode:'search',query:'camera'},{source:'zhihu',mode:'search',query:'camera'},{source:'zhihu',mode:'search',query:'another query'},{source:'zhihu',mode:'search',query:' camera '},{source:'steam',mode:'explore',query:''}]});
 }});
 const input={snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'};
 for(const request of [input,input,{...input,userId:'other-user'}]){
  const result=await run(request),generic=result.methods.find(x=>x.method_id==='generic-agent');assert.equal(generic.status,'submitted');assert.deepEqual(generic.trace.filter(x=>x.phase==='source_call').map(x=>x.request.page),[1,2,1,3,1]);assert.deepEqual(generic.trace.filter(x=>x.phase==='source_capture').map(x=>x.capture.request.page),[1,2,1,3,1]);
  assert.ok(result.methods.every(x=>!x.trace.some(t=>t.operation==='search')));for(const method of result.methods){const first=method.trace.find(x=>x.phase==='source_call');if(first)assert.equal(first.request.page,1);}
 }
});

test('ClawRec author packets preserve literal user comments as visible expression evidence',async()=>{
 const {run,python}=await setup();const input=snapshot();input.behavior.push({id:'comment',type:'feedback',value:'comment',content_id:'history-c',title:'Third camera',text:'Please show beginner tutorials'});
 await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 assert.ok(JSON.stringify(python.find(x=>x.operation==='packets').payload.records).includes('Please show beginner tutorials'));
});

test('shared source capture archives every normalized provider row before requested limit and chains existing observer',async t=>{
 const captures=[],events=[];t.mock.method(globalThis,'fetch',async()=>Response.json({hits:Array.from({length:60},(_,i)=>({objectID:String(i+1),title:`Synthetic AI item ${i+1}`,story_text:'Synthetic provider body',created_at:'2026-01-01T00:00:00Z'}))}));
 const source={id:'hackernews',configured:true,allowed:true,modes:['search'],modalities:['text']};
 const {run}=await setup({catalog:[source],sourceConfig:{onCapture:capture=>captures.push(capture)},acquireSource:sharedAcquire,modelCall:async()=>{throw Error('no paid model in this test');},archive:entry=>events.push(structuredClone(entry))});
 const input=snapshot();input.available_sources=[source];input.command='AI';input.state.interests=['AI'];input.state.entries=[];
 const result=await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'});const fixed=result.methods.find(x=>x.method_id==='fixed-retrieval');
 assert.equal(fixed.status,'submitted');assert.equal(fixed.content_snapshot.items.length,50);
 const capture=events.find(x=>x.event==='source_capture'&&x.method_id==='fixed-retrieval');assert.ok(capture,'full source capture must be archived');assert.equal(capture.capture.results.length,60);assert.equal(capture.capture.request.limit,50);assert.equal(capture.capture.request.query,'AI');assert.ok(captures.every(x=>x.results.length===60));assert.equal(captures.length,2);
 assert.equal(fixed.trace.find(x=>x.phase==='source_capture').capture.results.length,60);
});

test('source observer errors swallowed by transport still invalidate execution before further model calls',async()=>{
 const events=[];let requests=0;
 const {run}=await setup({acquireSource:async(action,config,{limit})=>{requests++;try{await config.onCapture({source:action.source,request:{...action,limit},results:cards,status:'ok'});}catch{}return {status:'ok',items:cards.slice(0,limit)};},archive:entry=>{events.push(entry);if(entry.event==='source_capture')throw Error('archive disk full');}});
 await assert.rejects(run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'}),/research_archive_failed/);assert.equal(requests,1);assert.ok(!events.some(x=>x.event==='method_complete'&&x.result?.status==='submitted'));
});

test('i2Agent accepts up to 200 candidates and records its full acquired pool',async()=>{
 const twentyFive=Array.from({length:25},(_,i)=>({...cards[0],id:`candidate-${i}`,content_hash:`candidate-${i}`}));
 const {run}=await setup({acquireSource:async()=>({status:'ok',items:twentyFive})});const input=snapshot();input.available_sources=[capabilities[0]];
 const result=await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'});const i2=result.methods.find(x=>x.method_id==='i2agent');
 assert.equal(i2.status,'submitted'); assert.equal(i2.adapter_protocol.candidate_cap,100);assert.equal(i2.adapter_protocol.acquired_pool_count,25);assert.equal(i2.adapter_protocol.selected_candidate_count,24);assert.equal(i2.acquired_ids.length,25);
 const task=i2.trace.find(x=>x.operation==='i2agent').payload;assert.equal(task.candidates.length,24);assert.ok(!task.candidates.some(x=>x.id===task.contrast.id));assert.equal(result.environment.method_protocols.i2agent.candidate_cap,100);
});

test('all five methods rank the same recalled pool without live retrieval',async()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const candidatePool={cards:frozen,byContentId:new Map(),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const calls=[];const python=[];
 const modelCall=async request=>{
  calls.push(request);const data=JSON.parse(request.messages.at(-1).content);
  if(data.stage==='state')return receipt({user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
  if(data.stage==='plan')return receipt({plan_md:'## Display Plan\nUse supplied candidates only'});
  if(data.stage==='curate')return receipt({sections:[{label:'Best',topic:'Shared',cards:data.input.candidates.slice(0,5).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))}]});
  if(data.stage==='generic-agent')return receipt({state:'shared state',ordered_indices:[1,2,3,4,5]});
  const ids=data.observation.environment.candidate_pool.slice(0,5).map(item=>item.id);
  return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:ids,delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
 };
 const pythonCall=async(operation,payload)=>{
  python.push({operation,payload});
  if(operation==='packets')return {packets:'## Update Packet 1'};
  if(operation==='i2agent')return {ordered_item_ids:payload.candidates.map(item=>item.id),model_calls:5,source_sha256:'author-pin'};
  if(operation==='fixed')return {ordered_item_ids:payload.catalog.map(item=>item.id),acquired_ids:payload.catalog.map(item=>item.id)};
  throw Error('unexpected operation');
 };
 let sourceCalls=0;
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall,pythonCall,acquireSource:async()=>{sourceCalls++;throw Error('live source forbidden');},methodIds:['waterfall','clawrec','i2agent','generic-agent','fixed-retrieval']});
 const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']}];
 const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[], 'u')});
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 assert.equal(selection.candidate_ids.length,10);
 assert.equal(sourceCalls,0);assert.equal(result.environment.network_sources,false);assert.deepEqual(result.environment.candidate_ids,selection.candidate_ids);
 assert.ok(result.methods.every(method=>method.status==='submitted'&&method.acquired_ids.length===10&&method.slate.length===5));
 assert.ok(result.methods.every(method=>method.acquired_ids.every((id,index)=>id===result.environment.candidate_ids[index])));
 assert.equal(python.find(call=>call.operation==='i2agent').payload.candidates.length,10);
 assert.equal(python.find(call=>call.operation==='i2agent').payload.contrast,undefined);
 assert.equal(python.find(call=>call.operation==='fixed').payload.catalog.length,10);
 assert.ok(!JSON.stringify(calls).includes('PRIVATE_'));
});

test('Waterfall and ClawRec may search the frozen pool when the shared sample is unsuitable',async()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const extra={id:'content:extra',content_id:'content:extra',content_version_id:'version:extra',content_hash:'extra',source_item_id:'extra',source:'zhihu',title:'摄影教程',summary:'镜头',url:'https://example.com/extra',origin:'frozen_pool',modality:'text'};
 const candidatePool={cards:frozen,byContentId:new Map([[extra.content_id,{card:extra,tags:[]}]]),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[{card:extra,title:new Set(['摄影','影教','教程']),summary:new Set(['镜头'])}],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 let sourceCalls=0;const calls=[];
 const modelCall=async request=>{
  calls.push(request);const data=JSON.parse(request.messages.at(-1).content);
  if(data.stage==='state')return receipt({user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
  if(data.stage==='plan')return receipt({plan_md:'## Display Plan\nNeed a closer match\n## Search Instructions\n### [search-1]\n- Platform: zhihu\n- Mode: search\n- Query: 摄影'});
  if(data.stage==='curate'){const hit=data.input.search_results[0].response.items[0];return receipt({sections:[{label:'Best',topic:'Shared',cards:[{title:hit.title,source:hit.source,href:hit.url,summary:hit.summary},...data.input.candidates.slice(0,4).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))]}]});}
  if(data.stage==='generic-agent')return receipt({state:'shared state',ordered_indices:[1,2,3,4,5]});
  const pool=data.observation.environment.candidate_pool,found=pool.find(item=>item.id==='content:extra');
  if(!found)return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'get',kind:'acquire',arguments:{source_ids:['zhihu'],mode:'search',query:'摄影',limit:8},evidence_refs:[],depends_on:[]}]});
  return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:[found.id,...pool.filter(item=>item.id!==found.id).slice(0,4).map(item=>item.id)],delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
 };
 const pythonCall=async(operation,payload)=>{
  if(operation==='packets')return {packets:'## Update Packet 1'};
  if(operation==='i2agent')return {ordered_item_ids:payload.candidates.map(item=>item.id),model_calls:5,source_sha256:'author-pin'};
  throw Error('unexpected operation');
 };
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall,pythonCall,acquireSource:async()=>{sourceCalls++;throw Error('live source forbidden');},methodIds:['waterfall','clawrec','i2agent','generic-agent']});
 const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']}];
 const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[], 'u')});
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 assert.equal(sourceCalls,0);assert.equal(result.environment.network_sources,false);assert.deepEqual(result.environment.pool_search_methods,['waterfall','clawrec']);
 for(const id of ['waterfall','clawrec']){const method=result.methods.find(item=>item.method_id===id);assert.equal(method.status,'submitted',method.error);assert.equal(method.acquired_ids.length,11);assert.equal(method.slate[0].id,'content:extra');assert.equal(method.protocol.max_tool_calls,id==='clawrec'?null:8);assert.equal(method.protocol.pool_search,'frozen_content_pool_when_shared_sample_is_insufficient');}
 for(const id of ['i2agent','generic-agent']){const method=result.methods.find(item=>item.method_id===id);assert.equal(method.status,'submitted',method.error);assert.equal(method.acquired_ids.length,10);assert.ok(method.acquired_ids.every(item=>item!=='content:extra'));assert.equal(method.protocol.max_tool_calls,0);}
 const waterfallNote=calls.filter(request=>request.messages?.[0]?.content?.includes('shared sample from the frozen content pool'));
 assert.ok(waterfallNote.length);assert.ok(waterfallNote.every(request=>!request.messages[0].content.includes('read the user\'s words before treating a task as exclusive')));
 assert.ok(calls.some(request=>JSON.parse(request.messages.at(-1).content).stage==='generic-agent'&&JSON.parse(request.messages.at(-1).content).input.output_contract.instructions.includes('Do not search')));
});

test('pool searches and delivered slates skip cards the user already viewed',async()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const extra=i=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:i,source_item_id:i,source:'zhihu',title:`摄影教程 ${i}`,summary:'镜头',url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'});
 const seenCard=extra('seen'),freshCard=extra('fresh');
 const candidatePool={cards:frozen,byContentId:new Map([[seenCard.content_id,{card:seenCard,tags:[]}],[freshCard.content_id,{card:freshCard,tags:[]}]]),byContentHash:new Map([['seen',{card:seenCard,tags:[]}]]),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[seenCard,freshCard].map(card=>({card,title:new Set(['摄影','影教','教程']),summary:new Set(['镜头'])})),lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const searches=[];
 const modelCall=async request=>{
  const data=JSON.parse(request.messages.at(-1).content);
  if(data.stage==='state')return receipt({user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
  if(data.stage==='plan')return receipt({plan_md:'## Display Plan\nNeed a closer match\n## Search Instructions\n### [search-1]\n- Platform: zhihu\n- Mode: search\n- Query: 摄影'});
  if(data.stage==='curate'){const items=data.input.search_results[0].response.items;searches.push(items.map(item=>item.id));return receipt({sections:[{label:'Best',topic:'Shared',cards:[...items,...data.input.candidates].slice(0,5).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))}]});}
  if(data.stage==='generic-agent')return receipt({state:'shared state',ordered_indices:[1,2,3,4,5]});
  const pool=data.observation.environment.candidate_pool,found=pool.filter(item=>item.title.startsWith('摄影教程'));
  if(!found.length)return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'get',kind:'acquire',arguments:{source_ids:['zhihu'],mode:'search',query:'摄影',limit:8},evidence_refs:[],depends_on:[]}]});
  searches.push(found.map(item=>item.id));
  return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:[...found,...pool.filter(item=>!found.includes(item))].slice(0,5).map(item=>item.id),delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
 };
 const pythonCall=async(operation,payload)=>{
  if(operation==='packets')return {packets:'## Update Packet 1'};
  if(operation==='i2agent')return {ordered_item_ids:payload.candidates.map(item=>item.id),model_calls:5,source_sha256:'author-pin'};
  throw Error('unexpected operation');
 };
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall,pythonCall,acquireSource:async()=>{throw Error('live source forbidden');},methodIds:['waterfall','clawrec','i2agent','generic-agent']});
 const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']},{id:'v',type:'exposure',phase:'end',content_id:'ref-viewed',content_hash:'seen',title:seenCard.title}];
 const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[],'u')});
 assert.ok(!selection.candidate_ids.includes('content:seen'));
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 assert.equal(searches.length,2);assert.ok(searches.every(ids=>ids.includes('content:fresh')&&!ids.includes('content:seen')));
 for(const id of ['waterfall','clawrec']){const method=result.methods.find(item=>item.method_id===id);assert.equal(method.status,'submitted',method.error);assert.ok(method.slate.some(card=>card.id==='content:fresh'));assert.ok(method.slate.every(card=>card.id!=='content:seen'));}
});

test('ClawRec runs a search plan longer than 16 instead of rejecting it',async()=>{
 const frozen=Array.from({length:30},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const candidatePool={cards:frozen,byContentId:new Map(),tagCards:new Map([['camera',frozen.slice(0,10)]]),tagFrequency:new Map([['camera',10]]),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const plan=count=>['## Display Plan','### [col]','- Theme-Title: Need','## Search Instructions',...Array.from({length:count},(_,index)=>`### [search-${String(index+1).padStart(3,'0')}]\n- Target-Column-Id: col\n- Platform: zhihu\n- Mode: search\n- Query: topic ${index+1}`)].join('\n');
 const once=async count=>{
  const modelCall=async request=>{
   const data=JSON.parse(request.messages.at(-1).content);
   if(data.stage==='state')return receipt({user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
   if(data.stage==='plan')return receipt({plan_md:plan(count)});
   if(data.stage==='curate')return receipt({sections:[{label:'Best',topic:'Shared',cards:data.input.candidates.slice(0,5).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))}]});
   const ids=data.observation.environment.candidate_pool.slice(0,5).map(item=>item.id);
   return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:ids,delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
  };
  const pythonCall=async operation=>{if(operation==='packets')return {packets:'## Update Packet 1'};throw Error('unexpected operation');};
  const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall,pythonCall,acquireSource:async()=>{throw Error('live source forbidden');},methodIds:['waterfall','clawrec']});
  const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']}];
  const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[],'u')});
  const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
  return result.methods.find(method=>method.method_id==='clawrec');
 };
 const accepted=await once(17);
 assert.equal(accepted.status,'submitted',accepted.error);assert.equal(accepted.resources.source_requests,17);assert.equal(accepted.slate.length,5);
});

test('i2Agent retries one truncated ranking with a larger answer budget',async()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const candidatePool={cards:frozen,byContentId:new Map(),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const calls=[];
 const modelCall=async request=>{
  calls.push(request);
  if(request.max_tokens===4096)return {attempt_id:crypto.randomUUID(),status:'success',finish_reason:'length',content:'',usage:{completion_tokens:4096}};
  if(request.max_tokens===8192)return receipt({ok:true});
  const data=JSON.parse(request.messages.at(-1).content);
  const ids=data.observation.environment.candidate_pool.slice(0,5).map(item=>item.id);
  return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:ids,delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
 };
 const pythonCall=async(operation,payload,model)=>{
  if(operation!=='i2agent')throw Error('unexpected operation');
  const value=await model({messages:[{role:'system',content:'rank'}],max_tokens:4096});
  assert.equal(value.ok,true);
  return {ordered_item_ids:payload.candidates.map(item=>item.id),model_calls:6,source_sha256:'author-pin'};
 };
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall,pythonCall,acquireSource:async()=>{throw Error('live source forbidden');},methodIds:['waterfall','i2agent']});
 const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']}];
 const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[], 'u')});
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 const method=result.methods.find(item=>item.method_id==='i2agent');
 assert.equal(method.status,'submitted',method.error);
 assert.equal(method.slate.length,5);
 const ranking=calls.filter(request=>request.max_tokens===4096||request.max_tokens===8192);
 assert.deepEqual(ranking.map(request=>request.max_tokens),[4096,8192]);
 assert.ok(ranking.every(request=>request.enable_thinking===false&&request.thinking.type==='disabled'&&request.extra_body.thinking.type==='disabled'));
 assert.match(ranking[1].messages[0].content,/exactly one string/);
});

test('MARS, RecAgent and TF-IDF use their experiment contracts on the shared pool',async()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const candidatePool={cards:frozen,byContentId:new Map(),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const modelCall=async request=>{
  const content=request.messages?.at(-1)?.content||'';
  if(content.startsWith('Derive a complete'))return receipt({preferences:[{id:'p1',category:'topic',statement:'cameras',strength:.5,evidence:1}]});
  if(content.startsWith('Synthesize preferences'))return receipt({profile:'cameras'});
  if(content.startsWith('Score each supplied')){const payload=JSON.parse(content.slice(content.indexOf('\nINPUT: ')+8));return receipt({scores:payload.candidates.map(item=>({id:item.id,score:1}))});}
  if(request.temperature===.1&&request.max_tokens===8192)return {attempt_id:'recagent',status:'success',finish_reason:'stop',content:'author-ranking',usage:{prompt_tokens:1,completion_tokens:1}};
  const data=JSON.parse(content),ids=data.observation.environment.candidate_pool.slice(0,5).map(item=>item.id);
  return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:ids,delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
 };
 let rankCalls=0;
 const pythonCall=async(operation,payload,model)=>{
  if(operation==='tfidf'){assert.equal(payload.corpus.length,220);assert.equal(payload.candidate_ids.length,10);assert.ok(payload.history.some(text=>text.includes('Camera A')));return {ordered_item_ids:[...payload.candidate_ids].reverse(),nonzero_candidates:1};}
  if(operation==='recagent'){assert.equal(payload.candidates.length,10);assert.equal(payload.history.filter(item=>item.title==='Camera A').length,1);assert.equal(await model({messages:[{role:'user',content:'rank'}],temperature:.1,max_tokens:8192}),'author-ranking');return {ordered_item_ids:payload.candidates.map(item=>item.id)};}
  throw Error(operation);
 };
 const wrappedModel=async request=>{assert.equal(request.enable_thinking,false);assert.equal(request.thinking.type,'disabled');assert.equal(request.extra_body.thinking.type,'disabled');if((request.messages?.at(-1)?.content||'').startsWith('Score each supplied'))rankCalls++;return modelCall(request);};
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall:wrappedModel,pythonCall,acquireSource:async()=>{throw Error('live source forbidden');},methodIds:['waterfall','mars','recagent','tfidf']});
 const input=snapshot();input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']}];
 const selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[], 'u')});
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 for(const id of ['mars','recagent','tfidf','waterfall'])assert.equal(result.methods.find(method=>method.method_id===id).status,'submitted',result.methods.find(method=>method.method_id===id).error);
 assert.equal(rankCalls,1);
 const ids=selection.candidate_ids;
 assert.equal(result.methods.find(method=>method.method_id==='tfidf').slate[0].id,ids.at(-1));
 assert.equal(result.methods.find(method=>method.method_id==='recagent').slate[0].id,ids[0]);
 assert.equal(result.methods.find(method=>method.method_id==='mars').slate.length,5);
});

test('default TF-IDF ranks by the experiment cosine and keeps ties in input order',()=>{
 const script=resolve(here,'../scripts/research-python.py');
 const input={operation:'tfidf',corpus:[{id:'camera',text:'camera lens'},{id:'soup',text:'cooking soup'},{id:'other',text:'camera bag'}],history:['lens'],candidate_ids:['soup','other','camera']};
 const result=spawnSync('python3',[script,researchRoot],{input:JSON.stringify(input)+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout.trim());
 assert.deepEqual(output.value.ordered_item_ids[0],'camera');
 const tied={operation:'tfidf',corpus:[{id:'a',text:'same words'},{id:'b',text:'same words'}],history:[],candidate_ids:['a','b']};
 const same=spawnSync('python3',[script,researchRoot],{input:JSON.stringify(tied)+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(same.status,0,same.stderr);assert.deepEqual(JSON.parse(same.stdout.trim()).value.ordered_item_ids,['a','b']);
});

test('a mismatched frozen preview stops before any method starts',async()=>{
 let models=0;const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 const candidatePool={cards:frozen,byContentId:new Map(),tagCards:new Map(),tagFrequency:new Map(),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,modelCall:async()=>{models++;throw Error('method should not start');},pythonCall:async()=>{throw Error('method should not start');},acquireSource:async()=>{throw Error('live source forbidden');},methodIds:['waterfall','generic-agent']});
 await assert.rejects(run({snapshot:snapshot(),history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:Array.from({length:200},(_,i)=>`missing:${i}`),candidate_set_sha256:'d'.repeat(64)}}),/frozen candidate preview/);
 assert.equal(models,0);
});

test('downloadable method traces retain exact own prior state and actual streaming core receipts',async()=>{
 const secondSource={id:'github',configured:true,allowed:true,modes:['search'],modalities:['text']},prior={state:{version:7,profile:'own prior profile',interests:[],memory:'own prior memory',context:'',entries:[]}};
 let calls=0;const {run}=await setup({catalog:[capabilities[0],secondSource],stateStore:{get:(user,method)=>method==='waterfall'?structuredClone(prior):null,set:()=>{}},acquireSource:async action=>{if(action.source==='github')await new Promise(resolve=>setTimeout(resolve,5));return {status:'ok',items:cards.map(x=>({...x,id:action.source==='zhihu'?x.id:`github-${x.id}`,source:action.source}))};},modelCall:async request=>{
  const data=JSON.parse(request.messages.at(-1).content);if(!data.observation)throw Error('only testing the shared core');calls++;
  return receipt({decision_id:data.observation.decision_id,actions:calls===1?[{action_id:'get',kind:'acquire',arguments:{source_ids:['zhihu','github'],mode:'search',query:'camera',limit:16},evidence_refs:[],depends_on:[]},{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:cards.slice(0,5).map(x=>x.id),delivery:'replace_pending'},evidence_refs:[],depends_on:['get']}]:[{action_id:`wait-${calls}`,kind:'idle',arguments:{mode:'wait',task_id:null},evidence_refs:[],depends_on:[]}]});
 }});
 const input=snapshot();input.available_sources=[capabilities[0],secondSource];const result=await run({snapshot:input,session:{session_id:'s'},userId:'u',data_origin:'test_only'}),waterfall=result.methods.find(x=>x.method_id==='waterfall');
 assert.deepEqual(waterfall.trace.find(x=>x.phase==='method_context')?.runtime.prior_state,prior);
 const actions=waterfall.trace.filter(x=>x.phase==='core_action').map(x=>x.runtime);assert.ok(actions.length,'raw callback receipts must survive in the downloadable result');
 const partial=actions.find(x=>x.receipt.parent_action_id==='get');assert.ok(partial,'actual partial receipt must be retained');assert.equal(partial.receipt.action_id,'get:partial:1');assert.deepEqual(partial.receipt.result.items.map(x=>x.id),cards.map(x=>x.id));assert.ok(partial.progress.pending_acquisitions>0);assert.ok(actions.some(x=>x.receipt.action_id==='get'));
 assert.ok(result.methods.every(x=>x.trace.some(t=>t.phase==='method_context')));
});

test('Python bridge runs the actual author packet builder without model or network calls',()=>{
 const record={record_id:'test-event',kind:'content_interest',session_id:'test-session',ts_start_ms:Date.parse('2026-10-31T00:00:00Z'),ts_end_ms:Date.parse('2026-10-31T00:00:00Z'),platform:'zhihu',page_type:'content',content_key:'test-content',title:'Synthetic camera evidence',canonical_url:'',context:{source_search_record_id:null,behavior_signal_types:['open']}};
 const result=spawnSync('python3',[resolve(here,'../scripts/research-python.py'),researchRoot],{input:JSON.stringify({operation:'packets',records:[record]})+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout.trim());assert.equal(output.type,'result');assert.match(output.value.packets,/Synthetic camera evidence/);assert.match(output.value.packets,/Update Packet/);
});

test('Python bridge preserves all five pinned author i2Agent stages and full candidate mapping',()=>{
 const values={recommend_content:'synthetic choice',profile:'synthetic profile',knowledge:'synthetic knowledge',dynamic_interest:'synthetic interest',dynamic_profile:'synthetic profile',rerank_list:[2,1],explanation:['synthetic transport only']};
 const input={operation:'i2agent',history:[{id:'h1',title:'first',description:'',review:''},{id:'h2',title:'second',description:'',review:''}],candidates:[{id:'c1',title:'one',description:''},{id:'c2',title:'two',description:''}],contrast:{id:'neutral',title:'neutral',description:''},instruction:'Synthetic test only'};
 const fields=[['recommend_content'],['profile'],['knowledge'],['dynamic_interest','dynamic_profile'],['rerank_list','explanation']];
 const result=spawnSync('python3',[resolve(here,'../scripts/research-python.py'),researchRoot],{input:[input,...fields.map(keys=>({type:'model_response',value:Object.fromEntries(keys.map(key=>[key,values[key]]))}))].map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(result.status,0,result.stderr||result.stdout);const outputs=result.stdout.trim().split('\n').map(x=>JSON.parse(x));assert.equal(outputs.filter(x=>x.type==='model_request').length,5);assert.deepEqual(outputs.at(-1).value.ordered_item_ids,['c2','c1']);assert.equal(outputs.at(-1).value.source_sha256,'a2b44548dffedcb2f32b382902626df67e23cc60dff42adb3d08a51e1a6210cb');
});


test('Waterfall receives all authorized natural history before the first model call',async()=>{
 const calls=[];const input=snapshot();input.command='';input.recent_commands=[];
 const history=Array.from({length:190},(_,i)=>({id:'older-'+i,kind:'exposure',phase:'end',track:'feed',title:'old-title-'+i+'x'.repeat(700),content_id:'old-'+i}));
 const {run,archive}=await setup({modelCall:async request=>{const d=JSON.parse(request.messages.at(-1).content);if(!d.observation)throw Error('unrelated method');calls.push(d.observation);if(calls.length===1)return receipt({decision_id:d.observation.decision_id,actions:[{action_id:'history',kind:'lookup_history',arguments:{query:'old-title-0',offset:0,limit:1},evidence_refs:[],depends_on:[]}]});throw Error('probe complete');}});
 await run({snapshot:input,history,session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 assert.ok(calls.length>=1,'large allowed history must not prevent the first model request');
 assert.equal(calls[0].behavior_events.length,192);
 assert.ok(calls[0].behavior_events.some(x=>x.id==='older-0'&&x.title.endsWith('x'.repeat(700))));
 assert.ok(archive.some(x=>x.event==='core_action'&&x.runtime.receipt.kind==='lookup_history'&&JSON.stringify(x.runtime.receipt).includes('older-0')));
});

test('ClawRec maps the author section and card order to exact acquired URLs',async()=>{
 const {run,calls}=await setup();const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 const claw=result.methods.find(x=>x.method_id==='clawrec');assert.equal(claw.status,'submitted');assert.deepEqual(claw.slate.map(x=>x.id),[4,0,3,1,2].map(i=>cards[i].id));assert.deepEqual(claw.adapter_normalizations,{duplicate_display_item_ids:[cards[0].id],policy:'first occurrence in author section/card order'});
 const input=JSON.parse(calls.find(x=>JSON.parse(x.messages.at(-1).content).stage==='curate').messages.at(-1).content).input;
 assert.equal(input.search_results[0].instruction_id,'search-1');assert.equal(input.search_results[0].response.status,'ok');
});

test('ClawRec cannot convert an unacquired display URL into a recommendation',async()=>{
 const base=await setup();const {run}=await setup({modelCall:async request=>JSON.parse(request.messages.at(-1).content).stage==='curate'?receipt({sections:[{cards:[{title:'invented',source:'知乎',href:'https://www.zhihu.com/question/unacquired',summary:'invented'}]}]}):base.modelCall(request)});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});const claw=result.methods.find(x=>x.method_id==='clawrec');assert.equal(claw.status,'failed');assert.equal(claw.slate.length,0);assert.match(claw.error,/unacquired.*URL/);
});

test('ClawRec omits a display card missing a required field and keeps the remaining author order',async()=>{
 const base=await setup();const card=i=>({title:cards[i].title,source:'知乎',href:cards[i].url,summary:cards[i].summary});
 const {run}=await setup({modelCall:async request=>JSON.parse(request.messages.at(-1).content).stage==='curate'?receipt({sections:[{cards:[card(4),{title:cards[0].title,source:'知乎',href:cards[0].url},card(3),card(1),card(2),card(5)]}]}):base.modelCall(request)});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});const claw=result.methods.find(x=>x.method_id==='clawrec');
 assert.equal(claw.status,'submitted');assert.deepEqual(claw.slate.map(x=>x.id),[4,3,1,2,5].map(i=>cards[i].id));
 assert.deepEqual(claw.adapter_normalizations,{dropped_display_cards:[{position:2,missing:['summary']}],policy:'omit cards missing title, source, href, or summary'});
});

test('ClawRec stays failed when fewer than five acquired cards remain after omitting incomplete cards',async()=>{
 const base=await setup();const card=i=>({title:cards[i].title,source:'知乎',href:cards[i].url,summary:cards[i].summary});
 const {run}=await setup({modelCall:async request=>JSON.parse(request.messages.at(-1).content).stage==='curate'?receipt({sections:[{cards:[card(4),{title:' ',source:'知乎',href:cards[0].url,summary:cards[0].summary},card(3),card(1),card(2)]}]}):base.modelCall(request)});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});const claw=result.methods.find(x=>x.method_id==='clawrec');
 assert.equal(claw.status,'failed');assert.equal(claw.slate.length,0);assert.match(claw.error,/fewer than 5 acquired cards/);
 assert.deepEqual(claw.adapter_normalizations,{dropped_display_cards:[{position:2,missing:['title']}],policy:'omit cards missing title, source, href, or summary'});
});

test('generic Agent can preserve its own structured JSON memory across retrieval and delivery',async()=>{
 const {run}=await setup({modelCall:async request=>{const d=JSON.parse(request.messages.at(-1).content);if(d.stage!=='generic-agent')throw Error('unrelated method');return receipt(d.input.search_results.length?{state:{interests:['camera'],seen:8},ordered_indices:[1,2,3,4,5]}:{state:{interests:['camera']},queries:[{source:'zhihu',mode:'search',query:'camera'}],ordered_indices:[]});}});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});const generic=result.methods.find(x=>x.method_id==='generic-agent');assert.equal(generic.status,'submitted');assert.equal(generic.slate.length,5);
});


test('generic Agent retains a falsy JSON memory value in the next group',async()=>{
 const memories=[];const {run}=await setup({modelCall:async request=>{const d=JSON.parse(request.messages.at(-1).content);if(d.stage!=='generic-agent')throw Error('unrelated method');if(!d.input.search_results.length){memories.push(d.input.own_state);return receipt({state:0,queries:[{source:'zhihu',mode:'search',query:'camera'}]});}return receipt({state:0,ordered_indices:[1,2,3,4,5]});}});
 const input={snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'};await run(input);await run(input);assert.deepEqual(memories,[null,0]);
});

test('online roster executes the four original methods without invoking fixed retrieval',async()=>{
 const originalOnline=['waterfall','clawrec','i2agent','generic-agent'];
 const {run,python}=await setup({methodIds:originalOnline});
 const result=await run({snapshot:snapshot(),userId:'four-qa',session:{session_id:'four-qa',record_kind:'synthetic'},data_origin:'test_only'});
 assert.deepEqual(result.methods.map(method=>method.method_id),originalOnline);
 assert.ok(result.methods.every(method=>method.status==='submitted'));
 assert.equal(python.some(call=>call.operation==='fixed'),false);
});

test('four live methods can await networking concurrently without changing result order',async()=>{
 const originalOnline=['waterfall','clawrec','i2agent','generic-agent'];
 const original=await setup(),started=new Set();let release;const gate=new Promise(resolve=>release=resolve);
 const {run}=await setup({methodIds:originalOnline,archive:entry=>{if(entry.event==='method_start')started.add(entry.method_id);},modelCall:async request=>{await gate;return original.modelCall(request);}});
 const pending=run({snapshot:snapshot(),userId:'parallel-qa',session:{session_id:'parallel-qa',record_kind:'synthetic'},data_origin:'test_only'});
 await new Promise(resolve=>setImmediate(resolve));
 try{assert.equal(started.size,4);}finally{release();}
 const result=await pending;assert.deepEqual(result.methods.map(method=>method.method_id),originalOnline);assert.equal(result.environment.method_scheduling,'parallel');
});

const sharedPool=()=>{
 const frozen=Array.from({length:220},(_,i)=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'zhihu',title:`Frozen card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,origin:'frozen_pool',modality:'text'}));
 return {cards:frozen,byContentId:new Map(),tagCards:new Map([['camera',frozen.slice(0,30)]]),tagFrequency:new Map([['camera',30]]),termFrequency:new Map(),search:[],lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:frozen.length,selected_sources:['zhihu']}};
};
const sharedInput=()=>{
 const input=snapshot();
 input.behavior=[{id:'a',type:'open',content_id:'history-a',title:'Camera A',tags:['camera']},{id:'b',type:'feedback',value:'like',content_id:'history-b',title:'Camera B',tags:['camera']}];
 return input;
};
const sharedRun=async(candidatePool,options)=>{
 const input=sharedInput(),selection=selectResearchCandidates(candidatePool,{user_id:'u',context_hash:'a'.repeat(64),public_input:researchPublicInput(input,[],'u')});
 const run=createResearchRunner({researchRoot,config:{model:'synthetic'},catalog:capabilities,candidatePool,acquireSource:async()=>{throw Error('live source forbidden');},...options});
 const result=await run({snapshot:input,history:[],session:{session_id:'s',record_kind:'synthetic'},userId:'u',data_origin:'test_only',context_hash:'a'.repeat(64),frozen_candidates:{candidate_ids:selection.candidate_ids,candidate_set_sha256:selection.candidate_set_sha256}});
 return {result,selection};
};

const waterfallReceipt=request=>{
 const data=JSON.parse(request.messages.at(-1).content),ids=(data.observation?.environment?.candidate_pool||cards).slice(0,5).map(item=>item.id);
 return receipt({decision_id:data.observation.decision_id,actions:[{action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:ids,delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]});
};

test('ClawRec retries an invalid canonical state and then submits',async()=>{
 let states=0;
 const {run}=await setup({methodIds:['waterfall','clawrec'],modelCall:async request=>{
  let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}
  if(data?.stage==='state'){states++;return receipt(states===1?{user_state_md:'',state_updates_md:'Update Packet 1',negative_signals_md:'None'}:{user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});}
  if(data?.stage==='plan')return receipt({plan_md:'## Display Plan\nPhotography\n## Search Instructions\n### [search-1]\n- Platform: zhihu\n- Query: camera'});
  if(data?.stage==='curate')return receipt({sections:[{cards:[0,1,2,3,4].map(i=>({title:cards[i].title,source:'知乎',href:cards[i].url,summary:cards[i].summary}))}]});
  return waterfallReceipt(request);
 }});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 const claw=result.methods.find(method=>method.method_id==='clawrec');
 assert.equal(claw.status,'submitted',claw.error);assert.equal(states,2);
 assert.ok(claw.trace.some(entry=>entry.phase==='state'&&entry.request.messages[0].content.includes('invalid ClawRec canonical state')));
});

test('generic Agent retries invalid recommendation indices and then submits',async()=>{
 let decisions=0;
 const {run}=await setup({methodIds:['waterfall','generic-agent'],modelCall:async request=>{
  let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}
  if(data?.stage!=='generic-agent')return waterfallReceipt(request);
  if(!data.input.search_results.length)return receipt({state:'own generic state',queries:[{source:'zhihu',mode:'search',query:'camera'}]});
  decisions++;
  return receipt(decisions===1?{state:'own generic state',ordered_indices:[1,1,2,3,4]}:{state:'own generic state',ordered_indices:[1,2,3,4,5]});
 }});
 const result=await run({snapshot:snapshot(),session:{session_id:'s'},userId:'u',data_origin:'test_only'});
 const generic=result.methods.find(method=>method.method_id==='generic-agent');
 assert.equal(generic.status,'submitted',generic.error);assert.equal(decisions,2);assert.equal(generic.slate.length,5);
});

test('MARS retries invalid scores and then submits a full ranking',async()=>{
 const candidatePool=sharedPool();let ranks=0;
 const {result}=await sharedRun(candidatePool,{methodIds:['waterfall','mars'],pythonCall:async()=>{throw Error('unexpected python');},modelCall:async request=>{
  const content=request.messages?.at(-1)?.content||'';
  if(content.startsWith('Derive a complete'))return receipt({preferences:[{id:'p1',category:'topic',statement:'cameras',strength:.5,evidence:1}]});
  if(content.startsWith('Synthesize preferences'))return receipt({profile:'cameras'});
  if(content.startsWith('Score each supplied')){
   ranks++;
   const payload=JSON.parse(content.slice(content.indexOf('\nINPUT: ')+8));
   return receipt(ranks===1?{scores:payload.candidates.slice(0,1).map(item=>({id:item.id,score:1}))}:{scores:payload.candidates.map(item=>({id:item.id,score:1}))});
  }
  return waterfallReceipt(request);
 }});
 const mars=result.methods.find(method=>method.method_id==='mars');
 assert.equal(mars.status,'submitted',mars.error);assert.equal(ranks,2);assert.equal(mars.slate.length,5);
 assert.ok(mars.trace.some(entry=>entry.phase==='mars_rank'&&entry.request.messages[0].content.includes('invalid scores')));
});

test('transient model HTTP failures retry while authentication failures stop immediately',async()=>{
 let waterfallCalls=0,authCalls=0;
 const candidatePool=sharedPool();
 const recovered=await sharedRun(candidatePool,{methodIds:['waterfall','clawrec'],pythonCall:async operation=>{if(operation==='packets')return {packets:'## Update Packet 1'};throw Error('unexpected python');},modelCall:async request=>{
  let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}
  if(data?.stage==='state')return receipt({user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'});
  if(data?.stage==='plan')return receipt({plan_md:'## Display Plan\nUse supplied candidates only'});
  if(data?.stage==='curate')return receipt({sections:[{cards:data.input.candidates.slice(0,5).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))}]});
  waterfallCalls++;
  if(waterfallCalls===1)throw Error('model_http_502');
  return waterfallReceipt(request);
 }});
 const waterfall=recovered.result.methods.find(method=>method.method_id==='waterfall');
 assert.equal(waterfall.status,'submitted',waterfall.error);assert.equal(waterfallCalls,2);
 assert.deepEqual(waterfall.trace.filter(entry=>entry.phase==='unified_model').map(entry=>entry.attempt),[1,2]);
 const denied=await sharedRun(candidatePool,{methodIds:['waterfall','clawrec'],pythonCall:async operation=>{if(operation==='packets')return {packets:'## Update Packet 1'};throw Error('unexpected python');},modelCall:async request=>{
  let data;try{data=JSON.parse(request.messages.at(-1).content);}catch{}
  if(data?.stage)return receipt(data.stage==='state'?{user_state_md:'# User State',state_updates_md:'Update Packet 1',negative_signals_md:'None'}:data.stage==='plan'?{plan_md:'## Display Plan\nUse supplied candidates only'}:{sections:[{cards:data.input.candidates.slice(0,5).map(item=>({title:item.title,source:item.source,href:item.url,summary:item.summary}))}]});
  authCalls++;throw Error('model_http_401');
 }});
 const failed=denied.result.methods.find(method=>method.method_id==='waterfall');
 assert.equal(failed.status,'failed');assert.match(failed.error,/model_http_401/);assert.equal(authCalls,1);
});

test('Python bridge retries an invalid i2Agent ranking and keeps a later valid permutation',()=>{
 const values={recommend_content:'synthetic choice',profile:'synthetic profile',knowledge:'synthetic knowledge',dynamic_interest:'synthetic interest',dynamic_profile:'synthetic profile',rerank_list:[2,1],explanation:['synthetic transport only']};
 const input={operation:'i2agent',history:[{id:'h1',title:'first',description:'',review:''},{id:'h2',title:'second',description:'',review:''}],candidates:[{id:'c1',title:'one',description:''},{id:'c2',title:'two',description:''}],contrast:{id:'neutral',title:'neutral',description:''},instruction:'Synthetic test only'};
 const fields=[['recommend_content'],['profile'],['knowledge'],['dynamic_interest','dynamic_profile']];
 const responses=[
  ...fields.map(keys=>({type:'model_response',value:Object.fromEntries(keys.map(key=>[key,values[key]]))})),
  {type:'model_response',value:{rerank_list:[1,1],explanation:['bad']}},
  {type:'model_response',value:{rerank_list:[2,1],explanation:['synthetic transport only']}}
 ];
 const result=spawnSync('python3',[resolve(here,'../scripts/research-python.py'),researchRoot],{input:[input,...responses].map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(result.status,0,result.stderr||result.stdout);
 const outputs=result.stdout.trim().split('\n').map(x=>JSON.parse(x));
 assert.equal(outputs.filter(x=>x.type==='model_request').length,6);
 assert.match(outputs.filter(x=>x.type==='model_request').at(-1).request.messages[0].content,/invalid ranking/);
 assert.deepEqual(outputs.at(-1).value.ordered_item_ids,['c2','c1']);
});

test('Python bridge retries an invalid RecAgent permutation and then maps the corrected ranking',()=>{
 const input={operation:'recagent',user_id:'u',decision_id:'research',history:[{id:'h1',title:'Camera A',abstract:''}],candidates:[{id:'c1',title:'one',abstract:''},{id:'c2',title:'two',abstract:''}]};
 const responses=[{type:'model_response',value:'[1]'},{type:'model_response',value:'[2, 1]'}];
 const result=spawnSync('python3',[resolve(here,'../scripts/research-python.py'),researchRoot],{input:[input,...responses].map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',TIKTOKEN_CACHE_DIR:resolve(researchRoot,'recagent/cache')}});
 assert.equal(result.status,0,result.stderr||result.stdout);
 const outputs=result.stdout.trim().split('\n').map(x=>JSON.parse(x));
 assert.equal(outputs.filter(x=>x.type==='model_request').length,2);
 assert.match(outputs.filter(x=>x.type==='model_request').at(-1).request.messages[0].content,/invalid RecAgent full candidate index permutation/);
 assert.deepEqual(outputs.at(-1).value.ordered_item_ids,['c2','c1']);
});

test('exhausted invalid rankings stay failed after the bounded retries',()=>{
 const values={recommend_content:'synthetic choice',profile:'synthetic profile',knowledge:'synthetic knowledge',dynamic_interest:'synthetic interest',dynamic_profile:'synthetic profile'};
 const input={operation:'i2agent',history:[{id:'h1',title:'first',description:'',review:''},{id:'h2',title:'second',description:'',review:''}],candidates:[{id:'c1',title:'one',description:''},{id:'c2',title:'two',description:''}],contrast:{id:'neutral',title:'neutral',description:''},instruction:'Synthetic test only'};
 const fields=[['recommend_content'],['profile'],['knowledge'],['dynamic_interest','dynamic_profile']];
 const responses=[
  ...fields.map(keys=>({type:'model_response',value:Object.fromEntries(keys.map(key=>[key,values[key]]))})),
  {type:'model_response',value:{rerank_list:[1,1],explanation:['bad']}},
  {type:'model_response',value:{rerank_list:[1,1],explanation:['bad']}},
  {type:'model_response',value:{rerank_list:[1,1],explanation:['bad']}}
 ];
 const result=spawnSync('python3',[resolve(here,'../scripts/research-python.py'),researchRoot],{input:[input,...responses].map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.notEqual(result.status,0);
 const outputs=result.stdout.trim().split('\n').map(x=>JSON.parse(x));
 assert.equal(outputs.filter(x=>x.type==='model_request').length,7);
 assert.match(outputs.at(-1).error,/invalid ranking/);
});

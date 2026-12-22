import {test} from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {executePolicy} from '../lib/waterfall/core.mjs';
import {plainSummary} from '../public/content-text.js';
import {buildEpisode} from '../lib/waterfall/research-episode.mjs';

test('steam and encoded HTML summaries show readable text without losing ordinary brackets',()=>{
  assert.equal(plainSummary('[p]\\[ GAMEPLAY ][/p][list][*]Fixed bugs[/list]','steam'),'[ GAMEPLAY ] Fixed bugs');
  assert.equal(plainSummary('&lt;p&gt;你好 &amp;amp; 欢迎&lt;/p&gt;','cnnews'),'你好 & 欢迎');
  assert.equal(plainSummary('Camera [RAW] format','zhihu'),'Camera [RAW] format');
  assert.equal(plainSummary('x < 3 and y > 2','zhihu'),'x < 3 and y > 2');
});

test('invalid ranked ids are corrected by a second model call and both calls are recorded',async t=>{
 let rankCalls=0;const model=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const request=JSON.parse(raw);const rank=request.messages[0].content.includes('Phase rank.');let output;
 if(!rank)output={actions:[{type:'acquire',source:'local',query:'science',mode:'search',modality:'text'}]};else {rankCalls++;const input=JSON.parse(request.messages[1].content);const good=input.tool_results.flatMap(x=>x.items)[0].id;output={actions:[{type:'recommend',candidate_ids:rankCalls===1?['invented-id',good]:[good],reason:'测试'}]};}
 res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(output)},finish_reason:'stop'}]}));});await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>{model.closeAllConnections();model.close();});
 const snapshot={id:'snapshot',command:'science',state:{version:1,profile:'',memory:'',context:'',entries:[],interests:[]},behavior:[],recent_commands:[],candidate_pool:[],previous_slate_ids:[],available_sources:[{id:'local',modes:['search'],modalities:['text']}],settings:{sources:[],contentTypes:['text']}};
 const result=await executePolicy(snapshot,'joint-v1',{endpoint:`http://127.0.0.1:${model.address().port}`,key:'fixture',model:'fixture',timeoutMs:5000});
 assert.equal(rankCalls,2);assert.equal(result.slate.length,1);assert(result.trace.some(x=>x.phase==='rank_retry'&&x.validation_error));assert(result.trace.some(x=>x.phase==='rank'&&x.raw_output));const episode=buildEpisode([{id:'run',kind:'run',track:'feed',result,session_id:'test'}],{session:{},exportedAt:new Date().toISOString()});const decisions=episode.decisions.filter(x=>x.phase==='rank');assert.equal(decisions.length,2);assert.equal(decisions[0].validation.valid,false);assert.equal(decisions[1].validation.valid,true);assert.notEqual(decisions[0].decision_id,decisions[1].decision_id);
});

test('hidden feed distributes new cards between both columns instead of filling the first',async()=>{
  const {chooseColumn}=await import('../public/feed-layout.js');
  const column=count=>({offsetHeight:0,getClientRects:()=>[],querySelector:()=>({}),querySelectorAll:()=>Array(count)});
  assert.equal(chooseColumn([column(4),column(1)],true),1);
  assert.equal(chooseColumn([column(1),column(4)],true),0);
});

test('sources are spaced through the whole slate and split across columns',async()=>{
 const {interleaveBySource,spreadAcrossColumns}=await import('../public/feed-layout.js');
 const item=(id,source)=>({id,source});
 const ranked=[...Array.from({length:10},(_,i)=>item('a'+i,'zhihu')),...Array.from({length:4},(_,i)=>item('b'+i,'bilibili')),item('c0','wikipedia')];
 const mixed=interleaveBySource(ranked);
 const run=sources=>{let last=null,n=0,max=0;for(const source of sources){if(source===last)n++;else{max=Math.max(max,n);last=source;n=1;}}return Math.max(max,n);};
 assert.equal(mixed.filter(entry=>entry.source==='zhihu').map(entry=>entry.id).join(','),Array.from({length:10},(_,i)=>'a'+i).join(','));
 assert.ok(run(mixed.map(entry=>entry.source))<=2);
 const columns=spreadAcrossColumns([0,1],mixed);
 assert.deepEqual(columns[0],mixed.filter((_,index)=>index%2===0));
 assert.deepEqual(columns[1],mixed.filter((_,index)=>index%2===1));
 assert.ok(Math.abs(columns[0].length-columns[1].length)<=1);
});

test('cards land on the shorter column one at a time and then alternate',async()=>{
 const {chooseColumn}=await import('../public/feed-layout.js');
 const states=[{height:400,n:2},{height:400,n:2}];
 const columns=states.map(state=>({get offsetHeight(){return state.height;},getClientRects:()=>[{}],querySelectorAll:()=>Array(state.n)}));
 const sides=[];
 for(let i=0;i<4;i++){const index=chooseColumn(columns);sides.push(index);states[index].height+=180;states[index].n++;}
 assert.deepEqual(sides,[0,1,0,1]);
 states[0].height=2000;states[1].height=200;
 const catchup=[];
 for(let i=0;i<3;i++){const index=chooseColumn(columns);catchup.push(index);states[index].height+=180;states[index].n++;}
 assert.deepEqual(catchup,[1,1,1]);
});

test('unread priority does not keep adding cards to an already much taller column',async()=>{
 const {chooseColumn}=await import('../public/feed-layout.js');
 const column=(height,unread)=>({offsetHeight:height,getClientRects:()=>[{}],querySelector:()=>unread?{}:null,querySelectorAll:()=>[]});
 assert.equal(chooseColumn([column(1800,true),column(120,false)],true),1);
 assert.equal(chooseColumn([column(120,false),column(1800,true)],true),0);
});

test('a repeated invalid model ranking fails without fabricating a recommendation',async t=>{
 let rankCalls=0;const model=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const data=JSON.parse(raw);const plan=data.messages[0].content.includes('Phase plan.');if(!plan)rankCalls++;const output=plan?{actions:[{type:'acquire',source:'local',query:'science',mode:'search',modality:'text'}]}:{actions:[{type:'recommend',candidate_ids:['never-fetched'],reason:'test'}]};res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(output)},finish_reason:'stop'}]}));});await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>{model.closeAllConnections();model.close();});
 const snapshot={id:'snapshot',command:'',state:{version:1,profile:'',memory:'',context:'',entries:[],interests:[]},behavior:[],recent_commands:[],candidate_pool:[],previous_slate_ids:[],available_sources:[{id:'local',modes:['search'],modalities:['text']}],settings:{sources:[],contentTypes:['text']}};
 await assert.rejects(()=>executePolicy(snapshot,'joint-v1',{endpoint:`http://127.0.0.1:${model.address().port}`,key:'fixture',model:'fixture',timeoutMs:5000}),e=>e.status===502&&e.partial_trace.some(row=>row.phase==='rank_retry'));assert.equal(rankCalls,2);
});

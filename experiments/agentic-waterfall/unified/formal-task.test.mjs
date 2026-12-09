import test from 'node:test';
import assert from 'node:assert/strict';
import {serial,readInput,makeKuaiRecAcquirer,formatKuaiRandPrompt} from './formal_task.mjs';
import {runEpisode} from '../../../demos/agentic-feed/waterfall-core.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('resource gate serializes requests without losing a failure',async()=>{
  let running=0,max=0;const order=[];
  const call=serial(async n=>{running++;max=Math.max(max,running);await new Promise(r=>setTimeout(r,5));order.push(n);running--;if(n===2)throw Error('failed');return n;});
  const results=await Promise.allSettled([call(1),call(2),call(3)]);
  assert.equal(max,1);assert.deepEqual(order,[1,2,3]);assert.equal(results[1].status,'rejected');assert.equal(results[2].value,3);
});
test('history packing keeps video long-view splits and puts news clicks in the positive list',()=>{
 const video={role:'user',content:JSON.stringify({observation:{behavior_events:[{id:'v0',payload:{long_view:0,play_time_ms:1000,duration_ms:2000,caption_excerpt:'short',content_metadata:'tag=food; author_id=7'}},{id:'v1',payload:{long_view:1,play_time_ms:3000,duration_ms:4000,caption_excerpt:'long'}}],environment:{candidate_pool:[{candidate_index:1,id:'kuairand:1',content_hash:'h'}]}}})};
 formatKuaiRandPrompt([video]);
 const videoBody=JSON.parse(video.content);
 assert.deepEqual(videoBody.observation.behavior_events.long_view_1_events.map(row=>row[0]),['v1']);
 assert.deepEqual(videoBody.observation.behavior_events.long_view_0_events.map(row=>row[0]),['v0']);
 assert.equal(videoBody.observation.environment.candidate_pool[0].content_hash,undefined);
 const news={role:'user',content:JSON.stringify({observation:{behavior_events:[{id:'mind:test:1:history:0',type:'click',item:{id:'N1',title:'City council',category:'news',subcategory:'politics',abstract:'A vote'}}],environment:{candidate_pool:[{candidate_index:1,id:'N9',title:'Markets'}]}}})};
 formatKuaiRandPrompt([news]);
 const newsBody=JSON.parse(news.content);
 assert.equal(newsBody.observation.behavior_events.long_view_1_events[0][4],'City council');
 assert.equal(newsBody.observation.behavior_events.long_view_1_events[0][5],'news/politics');
 assert.deepEqual(newsBody.observation.behavior_events.long_view_0_events,[]);
 const review={role:'user',content:JSON.stringify({observation:{behavior_events:[{id:'r1',type:'comment',occurred_at:'2020-01-02T03:04:00.000Z',payload:{review:{stars:5,text:'Loved the ending'},item:{title:'Bridge',category:'fiction',tags:['fiction','ya']}}}],environment:{candidate_pool:[{candidate_index:1,id:'B1',content_hash:'h',title:'Other'}]}}})};
 formatKuaiRandPrompt([review]);
 const reviewBody=JSON.parse(review.content);
 const row=reviewBody.observation.behavior_events.long_view_1_events[0];
 assert.equal(row[0],'r1');assert.equal(row[4],'Bridge');assert.equal(row[5],'fiction/ya');assert.equal(row[7],'stars5');assert.equal(row[8],'Loved the ending');
 assert.deepEqual(reviewBody.observation.behavior_events.long_view_0_events,[]);
 assert.match(reviewBody.observation.behavior_events.description,/visible reviews/);
 assert.equal(reviewBody.observation.environment.candidate_pool[0].content_hash,undefined);
 const kuai={role:'user',content:JSON.stringify({observation:{behavior_events:[{id:'e0',type:'play',occurred_at:'2020-07-01T00:00:00Z',payload:{watch_ratio:1.2,duration_ms:10000,item_text:'short view',item_category:'美食 / 教程'}},{id:'e1',type:'play',occurred_at:'2020-07-02T00:00:00Z',payload:{watch_ratio:3,duration_ms:8000,item_text:'long view',item_category:'音乐'}}],environment:{candidate_pool:[{candidate_index:1,id:'103',content_hash:'h',title:'dumpling'}]}}})};
 formatKuaiRandPrompt([kuai]);
 const kuaiBody=JSON.parse(kuai.content);
 const positive=kuaiBody.observation.behavior_events.long_view_1_events[0];
 assert.equal(positive[0],'e1');assert.equal(positive[2],24);assert.equal(positive[3],8);assert.equal(positive[4],'long view');assert.equal(positive[5],'音乐');
 assert.deepEqual(kuaiBody.observation.behavior_events.long_view_0_events.map(row=>row[0]),['e0']);
 assert.match(kuaiBody.observation.behavior_events.description,/watch_ratio>2/);
 assert.equal(kuaiBody.observation.environment.candidate_pool[0].content_hash,undefined);
});
test('large input streams are sliced by bytes including Unicode',()=>{
 const dir=mkdtempSync(join(tmpdir(),'wf-slice-'));
 try{const first=Buffer.from('{"title":"中文"}\n'),second=Buffer.from('{"title":"next"}\n'),path=join(dir,'input.jsonl');writeFileSync(path,Buffer.concat([first,second]));assert.deepEqual(readInput({input_path:path,input_offset:first.length,input_bytes:second.length}),{title:'next'});assert.throws(()=>readInput({input_path:path,input_offset:first.length,input_bytes:second.length+1}),/truncated/);}finally{rmSync(dir,{recursive:true});}
});
test('model transport failure prevents already queued requests from being sent',async()=>{
  let issued=0;const call=serial(async()=>{issued++;throw Object.assign(Error('model_timeout'),{receipt:{attempt_id:'only-actual-call'}});},true);
  const results=await Promise.allSettled([call(),call(),call()]);
  assert.equal(issued,1);assert.ok(results.every(x=>x.status==='rejected'&&x.reason.message==='model_timeout'));
  assert.equal(results.filter(x=>x.reason.receipt).length,1);
});
test('queued KuaiRec acquisitions use the remaining capacity at execution time',async()=>{
 const requests=[];let next=0;
 const input={observation:{user_id:'u',environment:{candidate_pool:[]}},protocol:{max_acquired_items:100}};
 const fetch=async request=>{requests.push(request);const n=Math.min(request.arguments.limit,request.remaining_acquired_items);return {items:Array.from({length:n},()=>({id:String(next++)})),actual_requests:1};};
 const run=serial(makeKuaiRecAcquirer(input,fetch));
 const stale={observation:{environment:{candidate_pool:[],budget:{remaining_acquired_items:100}}}};
 const out=await Promise.all([50,30,30,20].map(limit=>run({limit},stale)));
 assert.deepEqual(requests.map(x=>x.remaining_acquired_items),[100,50,20,0]);
 assert.deepEqual(out.map(x=>x.items.length),[50,30,20,0]);
 assert.equal(new Set(out.flatMap(x=>x.items.map(item=>item.id))).size,100);
 assert.equal(requests[3].exclude.length,100);
});
test('parallel queued searches preserve the acquisition cap and still submit',async()=>{
 let next=0;
 const input={observation:{decision_id:'d',user_id:'u',dialogue:[],behavior_events:[],user_state:{version:0,records:[]},environment:{candidate_pool:[],sources:[{id:'kuairec',modes:['search']}]}},protocol:{mode:'acquire',top_k:1,max_model_calls:1,max_tool_calls:10,max_acquired_items:100}};
 const fetch=async request=>({items:Array.from({length:Math.min(request.arguments.limit,request.remaining_acquired_items)},()=>({id:String(next++),source_id:'kuairec',text:'fixture'})),actual_requests:1});
 const acquire=serial(makeKuaiRecAcquirer(input,fetch));
 const actions=[50,30,30,20].map((limit,i)=>({action_id:'a'+i,kind:'acquire',arguments:{source_ids:['kuairec'],mode:'search',query:'q',limit},depends_on:[],evidence_refs:[]}));
 actions.push({action_id:'rank',kind:'recommend',arguments:{ordered_item_ids:['0'],delivery:'append'},depends_on:['a0','a1','a2','a3'],evidence_refs:[]});
 const result=await runEpisode(input,{acquire,decide:async()=>({decision_id:'d',actions})});
 assert.equal(result.status,'submitted');assert.equal(result.acquired_items,100);
 assert(result.trace.flatMap(step=>step.execution_results).every(receipt=>receipt.status==='success'));
});

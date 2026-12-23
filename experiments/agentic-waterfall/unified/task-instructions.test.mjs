import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {taskInstructions,behaviorStatistics} from './task-instructions.mjs';

test('KuaiRec search source and actual recommendation contract agree on partial slates',()=>{
 const source=JSON.parse(readFileSync(new URL('../kuairec/scripts/source.json',import.meta.url),'utf8'));
 assert.match(source.description,/recommend up to 10/);
 assert.doesNotMatch(source.description,/recommend exactly 10/);
});

test('dataset contracts preserve native output size and opaque identity semantics',()=>{
 for(const [dataset,count,full] of [['mind',2,true],['kuairec',10,false],['kuairand',101,true],['agentrecbench',20,true],['clawrec',5,false]]){
  const input={protocol:{top_k:count,require_full_ranking:full},observation:{behavior_events:[],environment:{candidate_pool:Array.from({length:count},(_,i)=>({id:String(i+1000)}))}}};
  const result=taskInstructions({dataset},input);assert.equal(result.recommendation.count,count);assert.equal(result.recommendation.order_field,'ordered_candidate_indices');assert.equal(result.recommendation.count_rule,full?'exact':'up_to');assert.equal(result.behavior_statistics,undefined);
 }
});
test('KuaiRand statistics distinguish explicit feedback from missing fields',()=>{
 const events=[{id:'a',payload:{is_like:1,is_hate:0,duration_ms:0,play_time_ms:0}},{id:'b',payload:{is_like:0}},{id:'c',payload:{}}];
 const result=behaviorStatistics('kuairand',events);
 assert.equal(result.signals.is_like.observed_count,2);assert.equal(result.signals.is_like.set_rate,.5);assert.equal(result.signals.is_hate.observed_count,1);assert.equal(result.signals.is_hate.set_count,0);assert.equal(result.duration_ms.min,0);assert.deepEqual(result.signals.is_like.sample_refs,['a']);
});
test('statistics count exposure, preserve duplicates and distinguish strict >2 from dislikes',()=>{
 const events=[0,2,3,5].map((watch_ratio,i)=>({id:'e'+i,item_id:'same',occurred_at:'2020-01-01T00:00:00Z',payload:{watch_ratio,item_category:'topic',duration_ms:1000+i}}));
 const before=structuredClone(events),result=behaviorStatistics('kuairec',events);
 assert.equal(result.all.observed_count,4);assert.equal(result.all.watch_ratio_gt_2_count,2);assert.equal(result.all.watch_ratio_gt_2_rate,.5);assert.equal(result.all.watch_ratio.median,2.5);assert.deepEqual(result.by_category[0].stronger_response_refs,['e2','e3']);assert.equal(result.by_month[0].month,'2020-01');assert.deepEqual(events,before);
 assert.throws(()=>behaviorStatistics('kuairec',[{payload:{watch_ratio:NaN}}]),/invalid_public_watch_ratio/);
});
test('statistics use only declared public events and do not invent ratings for missing reviews',()=>{
 const input={protocol:{top_k:20,require_full_ranking:false},hidden_target:'SECRET',observation:{behavior_events:[{payload:{review:{stars:5}}},{payload:{review:{}}}],environment:{candidate_pool:[]}}};
 const result=taskInstructions({dataset:'agentrecbench',behavior_statistics:true},input);
 assert.deepEqual(result.behavior_statistics.rating_counts,{'5':1});assert.equal(result.behavior_statistics.missing_rating_count,1);assert(!JSON.stringify(result).includes('SECRET'));
});
test('unified >50 fixed-candidate threshold activates candidate_scores regardless of dataset',async()=>{
 const {normalizeDecision,runEpisode}=await import('../../../demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs');
 const pool60=Array.from({length:60},(_,i)=>({id:'item:'+(i+1),title:'t'+i,content_hash:'abc'}));
 const pool20=pool60.slice(0,20);
 assert.equal(taskInstructions({dataset:'mind'},{protocol:{mode:'fixed_candidates',top_k:5,require_full_ranking:true},observation:{behavior_events:[],environment:{candidate_pool:pool60}}}).recommendation.order_field,'candidate_scores');
 assert.equal(taskInstructions({dataset:'mind'},{protocol:{mode:'fixed_candidates',top_k:5,require_full_ranking:true},observation:{behavior_events:[],environment:{candidate_pool:pool20}}}).recommendation.order_field,'ordered_candidate_indices');
 assert.equal(taskInstructions({dataset:'agentrecbench'},{protocol:{mode:'fixed_candidates',top_k:5,require_full_ranking:true},observation:{behavior_events:[],environment:{candidate_pool:pool20}}}).recommendation.order_field,'ordered_candidate_indices');
 assert.equal(taskInstructions({dataset:'kuairec'},{protocol:{mode:'acquire',top_k:10,require_full_ranking:false},observation:{behavior_events:[],environment:{candidate_pool:pool60}}}).recommendation.order_field,'ordered_candidate_indices');
 const norm=normalizeDecision({decision_id:'d',actions:[{action_id:'a',kind:'recommend',arguments:{delivery:'replace_pending',candidate_scores:[[1,20],[2,90]]},evidence_refs:[],depends_on:[]}]},[{id:'x:1',candidate_index:1},{id:'x:2',candidate_index:2}]);
 assert.deepEqual(norm.decision.actions[0].arguments.ordered_item_ids,['x:2','x:1']);
 // Verify preloaded user_state on Call 0 does NOT fold >60KB history before update_state runs in this episode
 const bigEvents=Array.from({length:120},(_,i)=>({id:'e'+i,type:'view',text:'x'.repeat(600)}));
 const preloaded={version:0,records:[{id:'meta0',kind:'fact',key:'public_user_metadata',value:'{}',scope:'user',scope_id:'u1',status:'active',basis:'observed',evidence_refs:['e0']}]};
 const captured=[];
 await runEpisode({protocol:{mode:'fixed_candidates',top_k:5,require_full_ranking:true,max_model_calls:2,max_output_tokens:8192},observation:{decision_id:'d1',user_id:'u1',dialogue:[],behavior_events:bigEvents,user_state:preloaded,environment:{candidate_pool:pool60}}},{
  experiment:'mind',
  modelCall:async req=>{
   captured.push(req);
   if(captured.length===1)return {status:'success',content:JSON.stringify({decision_id:'d1',actions:[{action_id:'s1',kind:'update_state',arguments:{base_version:0,edits:[{op:'upsert',record:{id:'p1',kind:'preference',key:'k',value:'v',scope:'user',scope_id:'u1',status:'active',basis:'observed',evidence_refs:['e0']}}]},evidence_refs:['e0'],depends_on:[]}]})};
   return {status:'success',content:JSON.stringify({decision_id:'d1',actions:[{action_id:'r1',kind:'recommend',arguments:{delivery:'replace_pending',candidate_scores:pool60.map((_,i)=>[i+1,100-i])},evidence_refs:['p1'],depends_on:[]}]})};
  }
 });
 assert.equal(captured[0].temperature,0.3);
 assert.equal(captured[0].max_tokens,8192);
 const u0=JSON.parse(captured[0].messages[1].content),u1=JSON.parse(captured[1].messages[1].content);
 assert.equal(Object.keys(u0.observation.environment.candidate_pool[0])[0],'candidate_index');
 assert.equal(u0.observation.environment.candidate_pool[0].content_hash,undefined);
 assert.equal(u0.context.output_requirements.recommendation_contract.step,'update_state_only');
 assert.equal(u1.context.output_requirements.recommendation_contract.order_field,'candidate_scores');
 assert.equal(u0.observation.behavior_events.length,120);
 assert.equal(u1.observation.behavior_events.recent_20_events.length,20);
});

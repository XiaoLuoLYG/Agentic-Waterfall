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
test('review events count as the positive signal without copying hidden fields',()=>{
 const input={protocol:{top_k:20,require_full_ranking:false},hidden_target:'SECRET',observation:{behavior_events:[{id:'r1',payload:{review:{stars:5}}},{id:'r2',payload:{review:{}}}],environment:{candidate_pool:[]}}};
 const result=taskInstructions({dataset:'agentrecbench',behavior_statistics:true},input);
 assert.equal(result.behavior_statistics.signals.long_view.set_count,2);assert.equal(result.recommendation.order_field,'ordered_candidate_indices');assert(!JSON.stringify(result).includes('SECRET'));
});
test('KuaiRand and MIND fixed-candidate contracts use candidate_scores',async()=>{
 const {normalizeDecision}=await import('../../../demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs');
 const kr=taskInstructions({dataset:'kuairand'},{protocol:{mode:'fixed_candidates',top_k:101,require_full_ranking:true},observation:{behavior_events:[],environment:{candidate_pool:Array.from({length:101},(_,i)=>({id:'kuairand:'+(i+1)}))}}});
 assert.equal(kr.recommendation.order_field,'candidate_scores');
 assert.match(kr.recommendation.ranking_strategy,/array of 101 compact/);
 assert.match(kr.recommendation.ranking_strategy,/likelihood of long_view=1/);
 assert.match(kr.recommendation.ranking_strategy,/1\.\.101 exactly once/);
 const mind=taskInstructions({dataset:'mind',behavior_statistics:true},{protocol:{mode:'fixed_candidates',top_k:2,require_full_ranking:true},observation:{behavior_events:[{id:'c1',type:'click',item:{title:'Hello',category:'sports'}}],environment:{candidate_pool:[{id:'N1'},{id:'N2'}]}}});
 assert.equal(mind.recommendation.order_field,'candidate_scores');
 assert.match(mind.recommendation.ranking_strategy,/array of 2 compact/);
 assert.match(mind.recommendation.ranking_strategy,/likelihood of click/);
 assert.equal(mind.behavior_statistics.signals.long_view.set_count,1);
 const ar=taskInstructions({dataset:'agentrecbench',domain:'amazon'},{protocol:{mode:'fixed_candidates',top_k:5,require_full_ranking:true},observation:{behavior_events:[{id:'r1',payload:{review:{stars:4}}}],environment:{candidate_pool:[{id:'a1'}]}}});
 assert.equal(ar.recommendation.order_field,'candidate_scores');
 assert.match(ar.recommendation.ranking_strategy,/array of 1 compact/);
 assert.match(ar.recommendation.ranking_strategy,/likelihood of review/);
 assert.equal(ar.behavior_statistics,undefined);
 const kuairec=taskInstructions({dataset:'kuairec'},{protocol:{mode:'fixed_candidates',top_k:3,require_full_ranking:true},observation:{behavior_events:[],environment:{candidate_pool:[{id:'1'},{id:'2'},{id:'3'}]}}});
 assert.equal(kuairec.recommendation.order_field,'candidate_scores');
 assert.match(kuairec.recommendation.ranking_strategy,/array of 3 compact/);
 assert.match(kuairec.recommendation.ranking_strategy,/likelihood of watch_ratio>2/);
 assert.match(kuairec.identity,/watch_ratio strictly greater than 2/);
 const norm=normalizeDecision({decision_id:'d',actions:[{action_id:'a',kind:'recommend',arguments:{delivery:'replace_pending',candidate_scores:[[1,20],[2,90]]},evidence_refs:[],depends_on:[]}]},[{id:'kuairand:1',candidate_index:1},{id:'kuairand:2',candidate_index:2}]);
 assert.deepEqual(norm.decision.actions[0].arguments.ordered_item_ids,['kuairand:2','kuairand:1']);
});

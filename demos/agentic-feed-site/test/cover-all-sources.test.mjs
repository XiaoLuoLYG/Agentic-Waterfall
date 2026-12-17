import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverAllSources,fitAcquireBudget,reconcileDiscoveryDecision} from '../lib/waterfall/unified-demo.mjs';

const sources=[
 {id:'bilibili',modes:['search'],modalities:['video']},
 {id:'youtube',modes:['search'],modalities:['video']},
 {id:'zhihu',modes:['search','explore'],modalities:['text']}
];
const decision=()=>({decision_id:'d',actions:[
 {action_id:'a1',kind:'acquire',arguments:{source_ids:['bilibili'],mode:'search',query:'宠物',content_types:['video'],limit:20},evidence_refs:[],depends_on:[]},
 {action_id:'a2',kind:'acquire',arguments:{source_ids:['bilibili'],mode:'search',query:'美食',content_types:['video'],limit:4},evidence_refs:[],depends_on:[]}
]});

test('the first retrieval adds every source the model left out',()=>{
 const expanded=coverAllSources(decision(),sources,20);
 assert.deepEqual(expanded.actions.map(action=>action.arguments.source_ids[0]),['bilibili','bilibili','youtube','zhihu']);
 assert.equal(expanded.actions[2].arguments.query,'宠物');
 assert.equal(expanded.actions[3].arguments.query,'美食');
 assert.deepEqual(expanded.actions[2].arguments.content_types,['video']);
 assert.deepEqual(expanded.actions[3].arguments.content_types,['text']);
 assert.equal(expanded.actions[2].arguments.limit,8);
 assert.equal(expanded.actions[3].arguments.limit,4);
});

test('a decision without retrieval is left for a later call',()=>{
 assert.equal(coverAllSources({decision_id:'d',actions:[{action_id:'keep',kind:'idle',arguments:{mode:'keep'},evidence_refs:[],depends_on:[]}]},sources,20),null);
});

test('sources stay within the remaining tool budget',()=>{
 const expanded=coverAllSources(decision(),sources,3);
 assert.deepEqual(expanded.actions.map(action=>action.arguments.source_ids[0]),['bilibili','bilibili','youtube']);
});

test('a follow-up that asks for every source keeps the requests that still fit',()=>{
 const wide={decision_id:'d',actions:sources.map(source=>({action_id:source.id,kind:'acquire',arguments:{source_ids:[source.id],mode:'search',query:'宠物',content_types:source.modalities,limit:8},evidence_refs:[],depends_on:[]}))};
 const fitted=fitAcquireBudget(wide,1);
 assert.deepEqual(fitted.actions.map(action=>action.action_id),['bilibili']);
 assert.equal(fitAcquireBudget(wide,3),null);
});

test('with no tool calls left, another all-source search becomes a ranking of the pool',()=>{
 const observation={decision_id:'d',environment:{budget:{remaining_tool_calls:0},pending_queue:[],candidate_pool:[{candidate_index:1,id:'a'},{candidate_index:2,id:'b'}]}};
 const decision={decision_id:'d',actions:[{action_id:'again',kind:'acquire',arguments:{source_ids:['bilibili'],mode:'search',query:'宠物',content_types:['video'],limit:8},evidence_refs:[],depends_on:[]}]};
 const ranked=reconcileDiscoveryDecision(decision,observation);
 assert.equal(ranked.actions[0].kind,'recommend');
 assert.deepEqual(ranked.actions[0].arguments.ordered_candidate_indices,[1,2]);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverAllSources} from '../lib/waterfall/unified-demo.mjs';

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

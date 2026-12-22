import test from 'node:test';
import assert from 'node:assert/strict';
import {runEpisode} from '../lib/waterfall/waterfall-core.mjs';

const cards=Array.from({length:5},(_,index)=>({id:`card-${index}`,title:`Card ${index}`,source_id:'public'}));
const action=(action_id,kind,args)=>({action_id,kind,arguments:args,depends_on:[],evidence_refs:[]});
const input=()=>({observation:{decision_id:'rank-five',trigger:'demo',dialogue:[{id:'once',role:'user',text:'可以给我推送一些权志龙有关的内容吗'}],behavior_events:[],user_state:{version:2,records:[{id:'stale',kind:'task',value:'用户连续三次请求推送权志龙相关内容',status:'active'}]},environment:{candidate_pool:cards,sources:[{id:'public',modes:['search']}]}},protocol:{mode:'acquire',top_k:5,min_slate:5,max_model_calls:2,max_tool_calls:0,max_acquired_items:20}});

test('an empty ending is sent back and the retried ranking is delivered',async()=>{
 const seen=[];
 const result=await runEpisode(input(),{decide:async(observation,context)=>{
  seen.push(context.previous_output_error?.error||null);
  if(seen.length===1)return {decision_id:observation.decision_id,actions:[action('stop','idle',{mode:'end_task',task_id:'stale'}),action('explain','respond',{kind:'explain',text:'这一轮先不推'})]};
  return {decision_id:observation.decision_id,actions:[action('rank','recommend',{ordered_item_ids:cards.map(card=>card.id),delivery:'replace_pending'})]};
 }});
 assert.deepEqual(seen,[null,'slate_required']);
 assert.equal(result.status,'submitted');
 assert.deepEqual(result.ordered_item_ids,cards.map(card=>card.id));
});

test('ending without a ranking stays unfinished when the model never delivers one',async()=>{
 const result=await runEpisode(input(),{decide:async observation=>({decision_id:observation.decision_id,actions:[action('stop','idle',{mode:'end_task',task_id:null})]})});
 assert.equal(result.status,'failed');
 assert.deepEqual(result.ordered_item_ids,[]);
 assert.equal(result.error,'model_call_budget_exhausted_without_submission');
});

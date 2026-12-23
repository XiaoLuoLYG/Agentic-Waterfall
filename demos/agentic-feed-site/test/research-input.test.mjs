import test from 'node:test';
import assert from 'node:assert/strict';
import {agentHistoryProfiles,researchPublicInput,visibleAgentHistories} from '../lib/waterfall/research-input.mjs';

test('confirmed common input retains natural evidence at its cutoff and excludes evaluator and other-user data',()=>{
 const snapshot={id:'cutoff',captured_at:'2026-10-31T01:00:00Z',command:'多看点足球',state:{profile:'Explicit profile',interests:['足球','摄影'],memory:'PRIVATE_INFERENCE',entries:[{origin:'model',value:'PRIVATE_ENTRY'},{origin:'user_edit',target:'memory',value:'explicit fact'}]},behavior:[{id:'like',type:'feedback',value:'like',title:'football',simulated:true}]};
 const history=[{id:'like',kind:'feedback',value:'like',title:'football',user_id:'owner',track:'feed'},{id:'wrong',kind:'feedback',value:'like',text:'OTHER_USER',user_id:'other',track:'feed'},{id:'evaluation',kind:'evaluation',text:'RATING_LABEL',track:'evaluation'},{id:'evaluation-open',kind:'open',text:'EVALUATION_OPEN',track:'evaluation'},{id:'future',kind:'command',text:'FUTURE',track:'feed',available_at:'2026-10-31T02:00:00Z'}];
 const result=researchPublicInput(snapshot,history,'owner'),serialized=JSON.stringify(result);
 assert.deepEqual(result.evidence.map(row=>row.id),['like','cutoff']);assert.deepEqual(result.provided_profile.interests,['足球','摄影']);
 for(const secret of ['PRIVATE_INFERENCE','PRIVATE_ENTRY','OTHER_USER','RATING_LABEL','EVALUATION_OPEN','FUTURE','simulated'])assert(!serialized.includes(secret),secret);
 assert.equal(result.provided_profile.entries[0].value,'explicit fact');assert.equal(snapshot.behavior[0].simulated,true);
});

test('each method receives its own cut of the shared history, including exposures the user did not open',()=>{
 const evidence=[
  {id:'seen',type:'exposure',content_id:'video-1',title:'只露过',visible_ms:2000},
  {id:'opened',type:'open',content_id:'video-2',title:'点开过'},
  {id:'liked',type:'feedback',value:'like',content_id:'video-2',title:'点开过'},
  {id:'disliked',type:'feedback',value:'dislike',content_id:'video-3',title:'不喜欢'},
  {id:'said',type:'command',text:'再看一点'}
 ];
 const input={provided_profile:{profile:'摄影',interests:['相机'],entries:[]},evidence};
 const profiles=agentHistoryProfiles(input,{behaviorIds:['seen','opened'],capturedAt:'2026-10-31T00:00:00Z'});
 assert.deepEqual(profiles.waterfall.initial_behavior.map(row=>row.id),['seen','opened']);
 assert.deepEqual(profiles.waterfall.initial_commands,[{id:'said',command:'再看一点',available_at:'2026-10-31T00:00:00Z'}]);
 assert.equal(profiles.waterfall.lookup_history,evidence);
 assert.deepEqual(profiles.clawrec.records.map(row=>row.record_id),['seen','opened','liked','disliked','said']);
 assert.deepEqual(profiles.i2agent.history.map(row=>row.id),['video-2']);
 assert.deepEqual(profiles.recagent.history.map(row=>row.id),['video-2']);
 assert.deepEqual(profiles.mars.events.map(row=>row.id),['seen','opened','liked','disliked']);
 assert.equal(profiles['fixed-retrieval'].receives_behavior_history,false);
 const visible=visibleAgentHistories(input,{behaviorIds:['seen'],methods:['waterfall','recagent','fixed-retrieval']});
 assert.deepEqual(Object.keys(visible),['waterfall','recagent','fixed-retrieval']);
 assert.deepEqual(visible.waterfall.profile.lookup_history,{uses_shared_evidence:true,count:5});
 assert.equal(visible.waterfall.profile.initial_behavior[0].id,'seen');
});

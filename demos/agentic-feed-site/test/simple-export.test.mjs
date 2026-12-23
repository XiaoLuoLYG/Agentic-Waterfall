import test from 'node:test';import assert from 'node:assert/strict';import {gunzipSync}from'node:zlib';
import {fixture,account}from'./research-api-fixture.mjs';
const methods=['waterfall','clawrec','i2agent','generic-agent'];
async function group(f,a,sid,mode,done=true){const prep=(await a.api('/api/research/prepare',{sessionId:sid,mode})).body.preparation;await a.api('/api/research/start',{sessionId:sid,mode,preparationId:prep.id});f.jobs.get(prep.id).status='succeeded';const{study}=(await a.api(`/api/research/current?sessionId=${sid}&mode=${mode}`)).body;if(done)for(const q of mode==='blind'?study.pairs:study.items){const common={sessionId:sid,studyId:study.id,questionId:q.id};await a.api('/api/research/present',{...common,itemId:(q.item||q.A[0]).id});assert.equal((await a.api('/api/research/answer',{...common,...(mode==='blind'?{choice:'tie'}:{status:'rated',rating:2})})).status,201);}return study;}
test('one export includes all owned sessions and finished evaluations without curation, preserving an unfinished blind',async()=>{
 const f=fixture({methods}),a=await account(f.env,'export-owner');await group(f,a,a.sid,'blind');const second=(await a.api('/api/session',{consent:true,recordKind:'human',interests:[],profile:'next session'})).body.session.session_id;await group(f,a,second,'rating');const unfinished=await group(f,a,second,'blind',false);const other=await account(f.env,'export-other');await group(f,other,other.sid,'rating');
 const response=await a.raw('/api/export');assert.equal(response.status,200);const data=JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));assert.equal(data.schema_version,'awf-dataset/1.0');assert.equal(data.tables.sessions.length,2);assert.equal(data.tables.studies.length,2);assert.equal(data.tables.ratings.length,20);assert.equal(data.tables.blind_choices.length,3);assert.equal(data.tables.studies.some(row=>row.study_id===unfinished.id),false);assert.equal(data.tables.participants.length,1);assert.equal(data.manifest.selection.unfinished_studies,1);assert.equal(data.tables.sessions.some(row=>row.session_id===other.sid),false);
 assert.equal((await a.api(`/api/research/current?sessionId=${second}&mode=blind`)).body.study.completed,0);
});
test('clearing the feed persists an empty screen without clearing profile, history or old runs',async()=>{
 const f=fixture(),a=await account(f.env,'clear-feed');assert.equal((await a.api('/api/settings',{settings:{sources:['local']}})).status,200);const result=await a.api('/api/run',{sessionId:a.sid,command:'摄影',trigger:'command'});assert.equal(result.status,200);const run=result.body.run,card=run.slate[0];assert.equal((await a.api('/api/interaction',{sessionId:a.sid,type:'feed_update',eventTime:new Date().toISOString(),referenceId:run.id,delivery:'append',addedIds:[card.id],removedIds:[],visibleIds:[],pendingIds:[card.id]})).status,201);const laid=(await a.api(`/api/export?sessionId=${a.sid}&format=json`)).body;assert.deepEqual(laid.final_snapshot.feed.pending_cards,[{referenceId:run.id,contentId:card.id,position:1}]);assert.deepEqual(laid.final_snapshot.feed.visible_cards,[]);const recorded=laid.source_records.find(row=>row.kind==='feed_update');assert.deepEqual(recorded.pending_ids,[card.id]);assert.equal(recorded.pending_cards,undefined);assert.equal(recorded.visible_cards,undefined);await a.api('/api/event',{sessionId:a.sid,track:'feed',type:'open',eventTime:new Date().toISOString(),referenceId:run.id,contentId:card.id,position:1});const before=(await a.api(`/api/session?id=${a.sid}`)).body;assert.equal(before.feed_cards.length,1);
 assert.equal((await a.api('/api/interaction',{sessionId:a.sid,type:'feed_reset',removedIds:[card.id],eventTime:new Date().toISOString()})).status,201);const after=(await a.api(`/api/session?id=${a.sid}`)).body;assert.deepEqual(after.state,before.state);assert.deepEqual(after.feed_cards,[]);assert.deepEqual(after.cleared_feed_ids,[card.id]);assert.equal(after.lastRun,null);const raw=(await a.api(`/api/export?sessionId=${a.sid}&format=json`)).body;assert.ok(raw.event_log.some(row=>row.type==='feed_reset'));assert.deepEqual(raw.final_snapshot.feed.visible_cards,[]);assert.ok(raw.source_records.some(row=>row.kind==='open'));assert.ok(raw.source_records.some(row=>row.kind==='run'));
});
test('full-length feed id lists fit the run and layout limits while card bodies and other posts do not',async()=>{
 const f=fixture(),a=await account(f.env,'layout-size');assert.equal((await a.api('/api/settings',{settings:{sources:['local']}})).status,200);const result=await a.api('/api/run',{sessionId:a.sid,command:'摄影',trigger:'command'});assert.equal(result.status,200);const run=result.body.run,card=run.slate[0];
 const longIds=Array.from({length:300},(_,i)=>`${String(i).padStart(3,'0')}${'x'.repeat(97)}`);
 const listed=await a.api('/api/run',{sessionId:a.sid,command:'摄影',trigger:'prefetch',discoveryMethod:'simple',renderedIds:longIds});
 assert.equal(listed.status,200);assert.ok(Buffer.byteLength(JSON.stringify({sessionId:a.sid,command:'摄影',trigger:'prefetch',discoveryMethod:'simple',renderedIds:longIds}))<=131072);
 const layout={sessionId:a.sid,type:'feed_update',eventTime:new Date().toISOString(),referenceId:run.id,delivery:'append',addedIds:[card.id],removedIds:longIds,visibleIds:longIds,pendingIds:longIds};
 assert.ok(Buffer.byteLength(JSON.stringify(layout))>32768);assert.ok(Buffer.byteLength(JSON.stringify(layout))<=131072);
 const rejected=await a.api('/api/interaction',layout);assert.equal(rejected.status,400);assert.equal(rejected.body.error,'信息流内容引用无效');
 assert.equal((await a.api('/api/interaction',{...layout,addedIds:[card.id],removedIds:[],visibleIds:[],pendingIds:[card.id]})).status,201);
 const cards=longIds.map(id=>({referenceId:run.id,contentId:id,position:1,title:card.title,summary:'x'.repeat(200)}));
 const heavy={...layout,visibleCards:cards,pendingCards:cards};assert.ok(Buffer.byteLength(JSON.stringify(heavy))>131072);
 assert.equal((await a.api('/api/interaction',heavy)).status,413);
 assert.equal((await a.api('/api/leave',{sessionId:a.sid,reason:'page_exit',padding:'x'.repeat(40000)})).status,413);
});
test('mixed human and synthetic sessions remain explicitly ineligible after account export',async()=>{
 const f=fixture({methods}),a=await account(f.env,'mixed-origin');await a.api('/api/session',{consent:true,recordKind:'synthetic',interests:[],profile:'test-only'});const response=await a.raw('/api/export');assert.equal(response.status,200);const data=JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));assert.equal(data.manifest.data_origin,'mixed');assert.equal(data.manifest.eligible_for_analysis,false);assert.equal(data.tables.participants[0].data_origin,'unknown');assert.deepEqual(new Set(data.tables.sessions.map(row=>row.data_origin)),new Set(['human','synthetic']));
});

test('account export retains a completed policy comparison and its original method mapping',async()=>{
 const f=fixture(),a=await account(f.env,'legacy-export');
 await a.api('/api/settings',{settings:{sources:['local']}});
 const compared=await a.api('/api/compare',{sessionId:a.sid,command:'摄影'});
 assert.equal(compared.status,200);
 const comparison=compared.body.comparison;
 assert.ok(comparison.id);
 assert.equal((await a.api('/api/evaluate',{sessionId:a.sid,comparisonId:comparison.id,choice:'A',eventTime:new Date().toISOString()})).status,201);
 const response=await a.raw('/api/export');assert.equal(response.status,200);
 const data=JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));
 assert.equal(data.tables.studies.length,1);
 assert.equal(data.tables.studies[0].protocol,'legacy-policy-comparison');
 assert.equal(data.tables.blind_choices.length,1);
 const raw=data.tables.studies[0].raw_record;
 assert.deepEqual(raw.comparison.mapping,raw.choice.mapping);
 assert.deepEqual(Object.keys(raw.comparison.results).sort(),['command-v1','joint-v1']);
 assert.equal(raw.choice.choice,'A');
});

test('account export counts a running calculation once before and after study creation',async()=>{
 const f=fixture({methods}),a=await account(f.env,'pending-export');
 const prep=(await a.api('/api/research/prepare',{sessionId:a.sid,mode:'blind'})).body.preparation;
 assert.equal((await a.api('/api/research/start',{sessionId:a.sid,mode:'blind',preparationId:prep.id})).status,202);
 async function checkPending(expected){const response=await a.raw('/api/export');assert.equal(response.status,200);assert.equal(response.headers.get('X-Unfinished-Studies'),String(expected));const data=JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())));assert.equal(data.manifest.selection.unfinished_studies,expected);}
 await checkPending(1);
 f.jobs.get(prep.id).status='succeeded';
 const {study}=(await a.api(`/api/research/current?sessionId=${a.sid}&mode=blind`)).body;
 await checkPending(1);
 await a.api('/api/research/stop',{sessionId:a.sid,studyId:study.id});
 await checkPending(0);
});

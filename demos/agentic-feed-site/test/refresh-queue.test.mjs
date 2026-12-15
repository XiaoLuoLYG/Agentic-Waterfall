import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RefreshQueue} from '../public/refresh-queue.js';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function settled(calls,count){for(let i=0;i<8&&calls.length<count;i++)await flush();}

test('feedback waits until the current decision finishes and keeps its cutoff',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve}),calls=[];
 const queue=new RefreshQueue(async task=>{calls.push(task);if(task.reason==='prefetch')await gate;});
 queue.fill();queue.sealFeedback('2026-12-14T01:00:00.000Z');queue.changed();
 assert.deepEqual(calls.map(task=>task.reason),['prefetch']);
 release();await flush();await flush();assert.deepEqual(calls.map(task=>task.reason),['prefetch']);
 queue.armFeedback('2026-12-14T01:00:00.000Z');await settled(calls,3);
 assert.equal(calls[1].reason,'feedback');assert.equal(calls[1].feedbackBefore,'2026-12-14T01:00:00.000Z');
 assert.equal(calls[2].reason,'feedback');assert.equal(calls[2].feedbackBefore,undefined);
 queue.stop();
});

test('a command waits until the current decision finishes',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve}),calls=[];
 const queue=new RefreshQueue(async task=>{calls.push(task);if(task.reason==='prefetch')await gate;});
 queue.fill();queue.sealFeedback('2026-12-14T01:00:00.000Z');queue.command('多看摄影','cmd-1');
 assert.deepEqual(calls.map(task=>task.reason),['prefetch']);
 release();await settled(calls,2);
 assert.equal(calls[1].reason,'command');assert.equal(calls[1].command,'多看摄影');assert.equal(calls[1].commandId,'cmd-1');
 assert.equal(calls.length,2);
 queue.stop();
});

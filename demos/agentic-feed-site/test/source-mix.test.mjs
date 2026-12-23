import test from 'node:test';
import assert from 'node:assert/strict';
import {mixSourceRuns} from '../lib/waterfall/unified-demo.mjs';

const item=(id,source)=>({id,source});

test('a discovery slate keeps each source in rank order and spreads sources across the whole slate',()=>{
 const ranked=[item('b1','bilibili'),item('b2','bilibili'),item('b3','bilibili'),item('b4','bilibili'),item('b5','bilibili'),item('z1','zhihu'),item('z2','zhihu'),item('n1','nasa-media')];
 const mixed=mixSourceRuns(ranked);
 assert.deepEqual(mixed.map(entry=>entry.id),['b1','z1','b2','n1','b3','z2','b4','b5']);
 assert.deepEqual(mixed.filter(entry=>entry.source==='bilibili').map(entry=>entry.id),['b1','b2','b3','b4','b5']);
 assert.deepEqual(mixSourceRuns(ranked.slice(0,5)).map(entry=>entry.id),['b1','b2','b3','b4','b5']);
});

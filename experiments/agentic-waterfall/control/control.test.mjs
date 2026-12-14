import test from 'node:test';
import assert from 'node:assert/strict';
import {rank,transition} from './replay.mjs';

const items=[4,2,1,-1,-3].map((score,id)=>({id:String(id),score}));
const order=(pool,action)=>rank(pool,action).map(x=>x.id);
test('equal catalog, opposed steering, balanced current list',()=>{
  assert.deepEqual(order(items,'positive'),['0','1','2']);
  assert.deepEqual(order(items,'negative'),['4','3','2']);
  assert.deepEqual(order(items,'both'),['0','4','1']);
  assert.deepEqual(order(items.toReversed(),'both'),order(items,'both'));
  assert.equal(new Set(rank(items,'both',5)).size,5);
  assert.throws(()=>rank(items,'unknown'));
  assert.throws(()=>rank(items.slice(0,2),'both'));
});
test('ties use opaque IDs, not file order',()=>{
  const pool=items.map(x=>({...x,score:1}));
  assert.deepEqual(order(pool,'positive'),order(pool.toReversed(),'positive'));
  assert.equal(new Set(order(pool,'both')).size,3);
});
test('undo after identical current lists requires the previous direction',()=>{
  for (const prior of ['positive','negative']) {
    const original={now:prior,previous:prior};
    const current=transition(original,'both');
    const keep=transition(current,'hold');
    const undo=transition(current,'restore');
    assert.equal(current.now,'both');
    assert.deepEqual(keep,current);
    assert.deepEqual(undo,original);
    assert.deepEqual(order(items,current.now),order(items,'both'));
    assert.equal(transition(current,'restore',false).now,'both');
  }
});

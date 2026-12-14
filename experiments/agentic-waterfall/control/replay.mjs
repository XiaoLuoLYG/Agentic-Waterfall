// Read predictions only. Each distinct fixed-pool order goes through the public
// Waterfall executor once. No user simulations or gold argument labels are read.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEpisode } from '../../../demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs';

export const active = ['positive','negative','both'];
export const methods = ['hash','prior','balanced','stateless','language','buttons'];

export function rank(items, intent, k = 3) {
  assert.ok(items.length >= k && k > 0);
  const sorted = items.toSorted((a,b) => b.score-a.score || a.id.localeCompare(b.id));
  switch (intent) {
    case 'hash': return items.toSorted((a,b)=>a.id.localeCompare(b.id)).slice(0,k);
    case 'positive': return sorted.slice(0,k);
    case 'negative': return sorted.reverse().slice(0,k);
    case 'both': {
      // Draw alternately from the two ends of the NLI order. A tie favors support.
      const supportFirst = Math.abs(sorted[0].score) >= Math.abs(sorted.at(-1).score);
      return Array.from({length:k}, (_,i) => (i%2===0)===supportFirst ? sorted.shift() : sorted.pop());
    }
    default: throw new Error('unknown ranking action');
  }
}

export function transition(state, action, memory = true) {
  if (action === 'hold') return {...state};
  if (action === 'restore') {
    // When the previous direction was not saved, keep the current direction.
    return memory ? {now:state.previous,previous:state.previous} : {...state};
  }
  assert.ok(active.includes(action));
  return {now:action,previous:memory ? state.now : action};
}

async function execute(items, action) {
  const decision_id = 'control';
  const observation = {
    decision_id,
    dialogue: [{id:'request',role:'user',text:action}],
    environment: {candidate_pool:items.map(x=>({id:x.id,retrieval_score:x.score}))}
  };
  const result = await runEpisode({
    observation,protocol:{mode:'fixed_candidates',top_k:3,max_model_calls:1,max_tool_calls:0}
  },{
    decide(view) {
      const pool=view.environment.candidate_pool.map(x=>({id:x.id,score:x.retrieval_score}));
      const ids=rank(pool,view.dialogue.at(-1).text).map(x=>x.id);
      return {decision_id,actions:[{action_id:'choose',kind:'recommend',
        arguments:{ordered_item_ids:ids,delivery:'append'}}]};
    }
  });
  assert.equal(result.status,'submitted', result.error);
  assert.deepEqual(result.ordered_item_ids, rank(items,action).map(x=>x.id));
  return result.ordered_item_ids;
}

function route(method, prior, parsed, requested) {
  if (method === 'hash') return ['hash','hash','hash'];
  if (method === 'prior') return [prior,prior,prior];
  if (method === 'balanced') return ['both','both','both'];
  const command = name => method==='buttons' ? name : parsed[name];
  const memory = method !== 'stateless';
  const before = {now:prior,previous:prior};
  const first = transition(before,command(requested),memory);
  return [first.now, ...['hold','restore'].map(key=>transition(first,command(key),memory).now)];
}

async function main(folder) {
  const dir=resolve(folder);
  const get=path=>JSON.parse(readFileSync(path,'utf8'));
  const commands=get(new URL('./requests.json',import.meta.url));
  const parsed=get(resolve(dir,'intents.json'));
  const routes=commands.map(row=>{
    const decisions=Object.fromEntries([...active,'hold','restore'].map(key=>[key,parsed[row[key]].prediction]));
    const actions=[];
    for (const prior of active.slice(0,2)) for (const request of active) {
      actions.push({prior,request,methods:Object.fromEntries(methods.map(m=>[m,route(m,prior,decisions,request)]))});
    }
    return {family:row.family, decisions, actions};
  });
  const orders=[];
  let executions=0;
  for (const row of get(resolve(dir,'features.json'))) {
    if (row.split!=='test') continue;
    const items=row.items.map(({key,logits})=>({id:key,score:logits[1]-logits[0]}));
    const out={id:row.claim, keys:items.map(x=>x.id), pools:{}, slates:{}};
    if (items.length>=3) {
      for (const branch of ['full','positive','negative']) {
        const pool=branch==='full' ? items : rank(items,branch,Math.min(5,items.length));
        out.pools[branch]=pool.map(x=>x.id);
        const slate={};
        for (const intent of [...active,'hash']) {
          slate[intent]=await execute(pool,intent);
          executions++;
        }
        out.slates[branch]=slate;
      }
    }
    orders.push(out);
  }
  const bytes=JSON.stringify({routes,orders,executions});
  const digest=createHash('sha256').update(bytes).digest('hex');
  writeFileSync(resolve(dir,'orders.json'),bytes);
  console.log({claims:orders.length,executions,sha256:digest});
}

if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  if (!process.argv[2]) throw Error('Usage: node replay.mjs CACHE_DIRECTORY');
  await main(process.argv[2]);
}

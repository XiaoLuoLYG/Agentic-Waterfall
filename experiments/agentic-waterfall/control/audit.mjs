// Check stored message bytes and branch membership before reporting derived counts.
// No prompts or answers are printed. A digest binds data, it does not attest authorship.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root=resolve(process.argv[2]);
const sha=data=>createHash('sha256').update(data).digest('hex');
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const forms=read(new URL('./requests.json',import.meta.url));
const routes=read(resolve(root,'orders.json')).routes;
const predictions=read(resolve(root,'intents.json'));
assert.equal(routes.length,forms.length);
for (const [j,form] of forms.entries()) {
  const {family,...queries}=form;
  assert.equal(routes[j].family,family);
  assert.deepEqual(routes[j].decisions,Object.fromEntries(
    Object.entries(queries).map(([k,q])=>[k,predictions[q].prediction])));
}
const seen=new Set();
const issues={};
const stages={pilot:240,snapshot:96,build:177,follow:236};
for (const name of (process.argv.length===3?Object.keys(stages):process.argv.slice(3))) {
  assert.ok(Object.hasOwn(stages,name));
  const folder=resolve(root,name==='pilot'?'.':name);
  const input=readFileSync(resolve(folder,'prompts.jsonl'));
  const output=readFileSync(resolve(folder,'responses.jsonl'));
  const parse=buf=>buf.toString().trimEnd().split('\n').map(s=>JSON.parse(s));
  const prompts=parse(input), responses=parse(output);
  const rows=read(resolve(folder,'branches.json'));
  issues[name]=rows.map(x=>x.claim);
  assert.equal(new Set(issues[name]).size,rows.length);
  const records=rows.flatMap(r=>r.arms);
  for (const list of [prompts,responses,records])assert.equal(list.length,stages[name]);
  let valid=0, exact=0;
  for (const [i,req] of prompts.entries()) {
    const key=sha(JSON.stringify(req.messages));
    assert.equal(key,req.sha);
    assert.ok(!seen.has(key));
    seen.add(key);
    const res=responses[i], record=records[i];
    assert.equal(key,res.sha);
    assert.equal(key,record.sha);
    if (!record.valid)continue;
    valid++;
    let decoded;
    try{decoded=JSON.parse(res.content)}catch{continue}
    const a=decoded?.actions;
    if (a?.length===1 && a[0]?.kind==='recommend' && a[0].arguments?.delivery==='append' &&
        JSON.stringify(a[0].arguments.ordered_candidate_indices)===JSON.stringify(record.ids)) exact++;
  }
  console.log(JSON.stringify({name,requests:prompts.length,valid,single_append:exact,
    input_sha256:sha(input),output_sha256:sha(output)}));
}
if (issues.pilot && issues.snapshot)assert.deepEqual(issues.pilot,issues.snapshot);
if (issues.build && issues.follow)assert.deepEqual(issues.build,issues.follow);
if (issues.pilot && issues.build)assert.equal(new Set([...issues.pilot,...issues.build]).size,83);

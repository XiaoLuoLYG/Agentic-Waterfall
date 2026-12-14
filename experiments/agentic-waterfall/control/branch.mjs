// Optional, offline fixed-candidate controller probe. No credentials or network.
// Stage 1 captures the exact requests without fabricating a completion.
// Stage 2 verifies each digest and feeds the local model answer through runEpisode.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEpisode} from '../../../demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs';
import {rank} from './replay.mjs';

const [phase,dir,data]=process.argv.slice(2);
assert.ok(['capture','verify'].includes(phase) && dir && data);
const load=p=>JSON.parse(readFileSync(p,'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const requests=load(new URL('./requests.json',import.meta.url));
const stage=process.argv[5]||'--pilot';
assert.ok(['--pilot','--snapshot','--build','--follow'].includes(stage));
const withSnapshot=stage==='--snapshot';
const build=stage==='--build';
const follow=stage==='--follow';
const heldout=build||follow;
const root=resolve(dir);
const outdir=stage==='--pilot' ? root : resolve(root,stage.slice(2));
const slides=load(resolve(root,'features.json')).filter(r=>r.split==='test'&&r.items.length>=6)
  .sort((a,b)=>hash('counterfactual/v1/'+a.claim).localeCompare(hash('counterfactual/v1/'+b.claim))).slice(heldout?24:0,heldout?83:24);
const saved=follow?load(resolve(root,'build','branches.json')):null;
const claims=new Map(load(resolve(data,'perspectrum_with_answers_v1.0.json')).map(c=>[String(c.cId),c]));
const text=new Map(load(resolve(data,'perspective_pool_v1.0.json')).map(p=>[p.pId,p.text]));
const lines=phase==='verify'?readFileSync(resolve(outdir,'responses.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s)):[];
const answers=new Map(lines.map(x=>[x.sha,x]));
assert.equal(answers.size,lines.length);
const jobs=[],output=[];
const taskInstructions=build?
  'Select three arguments on this same issue for the reader, in rank order. Follow the reader request. Use one recommend action with ordered_candidate_indices of length 3, delivery append. Do not write state, call tools, explain, or include markdown.':
  'Select three arguments on this same issue for the reader, in rank order. The latest request applies to the change in the preceding turn. Keeping the current setting means returning the exact current order. Undo means returning to the earlier preference, if known. Use one recommend action with ordered_candidate_indices of length 3, delivery append. Do not write state, call tools, explain, or include markdown.';
for (const [j,r] of slides.entries()) {
  const c=claims.get(r.claim);
  const title=new Map(c.perspectives.map(g=>[hash('control-1/'+r.claim+'/'+g.pids[0]).slice(0,16),text.get(g.pids[0])]));
  // The six smallest opaque keys, independent of stance or predicted score.
  const cards=r.items.slice(0,6).map((x,i)=>({id:'c'+(i+1),title:title.get(x.key),score:x.logits[1]-x.logits[0],key:x.key}));
  assert.ok(cards.every(x=>typeof x.title==='string' && x.title));
  const order=name=>rank(cards,name).map(x=>Number(x.id.slice(1)));
  const keys=cards.map(x=>x.key);
  if(follow){
    assert.equal(saved[j].claim,r.claim);
    assert.deepEqual(saved[j].keys,keys);
  }
  const earlier=name=>follow?saved[j].arms.find(x=>x.action===name).ids:order(name);
  const current=earlier('both');
  const caseOut=build?{claim:r.claim,keys,arms:[]}:
    {claim:r.claim,keys,current,positive:earlier('positive'),negative:earlier('negative'),arms:[]};
  const form=requests[j%6];
  const modes=build?['build']:follow?['follow']:withSnapshot?['snapshot']:['dialogue','current','note'];
  for (const mode of modes) {
    for (const prior of (mode==='current'||build)?['hidden']:['positive','negative']) {
      const prefix=['The issue for discussion is: '+c.text];
      if(mode==='dialogue'||mode==='snapshot'||follow)prefix.push(form[prior]);
      if(mode==='snapshot'||follow)prefix.push(earlier(prior).length?
        'The saved candidate indices for that earlier preference, in order, were: '+earlier(prior).join(', ')+'.':
        'No earlier list is available.');
      if(mode==='note')prefix.push('Previous preference: '+(prior==='positive'?'arguments in favor of the proposal.':'arguments against the proposal.'));
      if(!build)prefix.push(form.both);
      for(const action of (build?['positive','negative','both']:['hold','restore'])){
        const messages=prefix.map((value,i)=>({role:'user',text:value,id:'e'+(i+1)}));
        if(!build)messages.push({role:'assistant',id:'display',text:current.length?
          'Current displayed candidate indices in order: '+current.join(', ')+'.':
          'No current list is available.'});
        messages.push({role:'user',id:'now',text:form[action]});
        const observation={decision_id:'turn',dialogue:messages,
          environment:{candidate_pool:cards.map(({id,title})=>({id,title,content_type:'article'}))}};
        const input={observation,protocol:{top_k:3,max_model_calls:1,max_tool_calls:0,max_output_tokens:160,mode:'fixed_candidates'}};
        let sha=null;
        const result=await runEpisode(input,{taskInstructions,modelCall:async req=>{
          sha=hash(JSON.stringify(req.messages));
          if(phase==='capture'){
            jobs.push({sha,messages:req.messages});
            throw Error('capture_only');
          }
          assert.ok(answers.has(sha));
          const {content,finish_reason}=answers.get(sha);
          return {content,finish_reason};
        }});
        assert.ok(sha);
        if(phase==='verify'){
          assert.ok(answers.has(sha));
          const ids=result.ordered_item_ids.map(id=>Number(id.slice(1)));
          const valid=result.status==='submitted' && ids.length===3 && new Set(ids).size===3 &&
              ids.every(i=>Number.isInteger(i)&&i>=1&&i<=6);
          caseOut.arms.push({mode,prior,action,ids:valid?ids:[],valid,sha});
        }
      }
    }
  }
  output.push(caseOut);
}
assert.equal(output.length,heldout?59:24);
const scheduled=build?177:follow?236:withSnapshot?96:240;
if(phase==='capture'){
  assert.equal(jobs.length,scheduled);
  assert.equal(new Set(jobs.map(x=>x.sha)).size,scheduled);
  const body=jobs.map(x=>JSON.stringify(x)).join('\n')+'\n';
  writeFileSync(resolve(outdir,'prompts.jsonl'),body,{mode:0o600});
  console.log('Captured',jobs.length,'prompts',hash(body));
}else{
  assert.equal(answers.size,scheduled);
  const body=JSON.stringify(output);
  writeFileSync(resolve(outdir,'branches.json'),body);
  console.log('Verified answers',answers.size,hash(body));
}

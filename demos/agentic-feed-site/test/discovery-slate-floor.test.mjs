import test from 'node:test';
import assert from 'node:assert/strict';
import {ruleRank} from '../lib/waterfall/core.mjs';
import {searchDiscoveryPool} from '../lib/waterfall/research-candidate-pool.mjs';
import {DISCOVERY_COMMAND_RESERVE,DISCOVERY_MAX_SLATE,DISCOVERY_MIN_SLATE,discoveryCommandTerms,discoveryQuotas,discoveryRuleDecider,executeUnifiedPolicy,runDemo} from '../lib/waterfall/unified-demo.mjs';

const snapshot=pool=>({id:'discovery',captured_at:'2026-12-15T00:00:00.000Z',command:'',state:{version:1,profile:'喜欢旅行',memory:'',context:'',interests:['旅行'],entries:[]},behavior:[],recent_commands:[],candidate_pool:pool,previous_slate_ids:[],available_sources:[{id:'local',modes:['explore'],modalities:['text']}]});
const cards=count=>Array.from({length:count},(_,n)=>({id:'card-'+n,title:'卡片 '+n,summary:'摘要',source:'local',modality:'text',url:'https://example.test/'+n}));
const recommend=(observation,count)=>({content:JSON.stringify({decision_id:observation.decision_id,actions:[{action_id:'rank-'+count,kind:'recommend',arguments:{ordered_item_ids:observation.environment.candidate_pool.slice(0,count).map(item=>item.id),delivery:'replace_pending'},evidence_refs:[],depends_on:[]}]})});

test('the discovery floor rejects a shorter recommend and keeps the next slate of at least 15',async()=>{
 assert.equal(DISCOVERY_MIN_SLATE,15);
 let calls=0;
 const result=await runDemo(snapshot(cards(20)),{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,modelCall:async request=>{
  const body=JSON.parse(request.messages.at(-1).content),observation=body.observation;calls++;
  if(calls===1){
   assert.equal(observation.environment.recommendation_constraints.min_slate,15);
   assert.equal(observation.environment.recommendation_constraints.top_k,1000);
   assert.equal(body.context.output_requirements.recommendation_contract.min_count,15);
   assert.match(request.messages[0].content,/at least 15 items/);
  }else assert.equal(body.context.previous_output_error.error,'too_few_recommendations');
  return recommend(observation,calls===1?4:15);
 }});
 assert.equal(calls,2);
 assert.equal(result.slate.length,15);
});

test('a discovery slate may be longer than 15 and remains capped by top_k',async()=>{
 const result=await runDemo(snapshot(cards(20)),{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,modelCall:async request=>{
  const observation=JSON.parse(request.messages.at(-1).content).observation;
  assert.equal(observation.environment.recommendation_constraints.top_k,1000);
  return recommend(observation,20);
 }});
 assert.equal(result.slate.length,20);
});

test('sample mode still delivers three cards when the discovery floor is supplied',async()=>{
 const result=await executeUnifiedPolicy(snapshot([]),null,{},{userId:'u',sessionId:'s',sampleMode:true,discoveryMethod:'waterfall',minSlate:DISCOVERY_MIN_SLATE});
 assert.equal(result.mode,'sample');
 assert.equal(result.slate.length,3);
});

test('the rule ranker stays at six cards outside the discovery slate',()=>{
 const snap=snapshot(cards(10));
 assert.equal(ruleRank(snap,'joint-v1',cards(10),snap.state).actions[0].candidate_ids.length,6);
 assert.equal(ruleRank(snap,'joint-v1',cards(10),snap.state,1000).actions[0].candidate_ids.length,10);
});

test('simple discovery ranks with the rule planner and does not call a model',async()=>{
 const quiet=snapshot(cards(40));
 quiet.state={...quiet.state,interests:[]};
 const result=await executeUnifiedPolicy(quiet,{model:'unused',endpoint:'http://127.0.0.1:9',key:'unused'},{},{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE});
 assert.equal(result.mode,'rules');
 assert.equal(result.model,null);
 assert.equal(DISCOVERY_MAX_SLATE,25);
 assert.equal(result.slate.length,25);
 assert.ok(result.trace.every(step=>!step.requested_model));
});

test('a discovery command keeps a phrase and leaves the rest of the slate to every interest',async()=>{
 const interests=['科学','自然','天文','历史','阅读'];
 assert.deepEqual(discoveryCommandTerms('可以给我推一些big bang相关的内容吗权志龙',interests),['big bang','权志龙']);
 assert.equal(DISCOVERY_COMMAND_RESERVE,8);
 const quotas=discoveryQuotas({interests,topK:25,commandTerms:['big bang','权志龙']});
 assert.equal(quotas.command,8);
 assert.deepEqual(quotas.quotas,[4,4,3,3,3]);
 assert.deepEqual(discoveryQuotas({interests,topK:25,commandTerms:[]}).quotas,[5,5,5,5,5]);
 assert.equal(discoveryQuotas({interests:Array.from({length:30},(_,index)=>'标签'+index),topK:25,commandTerms:[],offset:25}).quotas.filter(Boolean).length,25);
 const base=snapshot([]);
 const snap={...base,command:'可以给我推一些big bang相关的内容吗权志龙',state:{...base.state,interests},available_sources:[{id:'local',modes:['search'],modalities:['text']}]};
 const seen=[];
 const result=await runDemo(snap,{userId:'u',sessionId:'s',topK:25,decide:discoveryRuleDecider(snap),acquireSource:async(source,args)=>{
  seen.push(args.query);
  return {status:'ok',items:Array.from({length:args.limit},(_,n)=>({id:`${args.query}#${n}`,title:args.query,summary:'',source,modality:'text',url:'https://example.test/'+encodeURIComponent(args.query)+'/'+n}))};
 }});
 assert.deepEqual(seen,['big bang','科学','自然','天文','历史','阅读']);
 assert.equal(result.slate.length,25);
 assert.equal(result.slate.slice(0,8).every(item=>item.id.startsWith('big bang#')),true);
 const counts={};
 for(const item of result.slate.slice(8))counts[item.id.split('#')[0]]=(counts[item.id.split('#')[0]]||0)+1;
 assert.deepEqual(counts,{科学:4,自然:4,天文:3,历史:3,阅读:3});
});

test('phrase search matches big bang as a phrase and does not treat 内容 as the request',()=>{
 const card=(id,title,summary)=>({id,content_id:id,source:'local',title,summary,modality:'text',url:'https://example.test/'+id});
 const cards=[card('bang','The Big Bang explained','cosmology'),card('science','科学实验','材料与科学实验的记录')];
 const pool={search:cards.map(item=>({card:item,title:new Set(),summary:new Set()})),byContentId:new Map(cards.map(item=>[item.content_id,{tags:[]}]))};
 assert.deepEqual(searchDiscoveryPool(pool,{source:'local',query:'big bang',match:'phrase',limit:5}).map(item=>item.id),['bang']);
 assert.deepEqual(searchDiscoveryPool(pool,{source:'local',query:'内容',match:'phrase',limit:5}).map(item=>item.id),[]);
 assert.deepEqual(searchDiscoveryPool(pool,{source:'local',query:'科学',match:'phrase',limit:5}).map(item=>item.id),['science']);
});

test('simple discovery acquires until it can rank at least 15 cards',async()=>{
 const snap=snapshot([]);
 let fetches=0;
 const result=await runDemo(snap,{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,topK:1000,decide:discoveryRuleDecider(snap),acquireSource:async()=>{fetches++;return {status:'ok',items:cards(18)};}});
 assert.equal(fetches,1);
 assert.equal(result.slate.length,18);
});

test('simple discovery ranks the cards it has when the next full sweep does not fit',async()=>{
 const base=snapshot([]);
 const sources=Array.from({length:4},(_,n)=>({id:'src-'+n,modes:['search'],modalities:['text']}));
 const snap={...base,available_sources:sources,state:{...base.state,interests:['咖啡','宠物']}};
 const seen=[];
 const result=await runDemo(snap,{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,topK:1000,protocol:{max_tool_calls:5},decide:discoveryRuleDecider(snap),acquireSource:async(source,args)=>{
  seen.push(`${args.query}:${source}`);
  return {status:'ok',items:String(args.query).includes('咖啡')&&source==='src-0'?cards(4):[]};
 }});
 assert.equal(result.slate.length,4);
 assert.equal(seen.length,5);
});

test('an over-budget follow-up ranks the candidates already found instead of exhausting the model budget',async()=>{
 const snap=snapshot([]);
 let calls=0;
 const result=await runDemo(snap,{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,topK:1000,protocol:{max_tool_calls:1},modelCall:async request=>{
  calls++;
  const observation=JSON.parse(request.messages.at(-1).content).observation;
  if(calls===1)return {content:JSON.stringify({decision_id:observation.decision_id,actions:[{action_id:'fetch',kind:'acquire',arguments:{source_ids:['local'],mode:'explore',query:'旅行',content_types:['text'],limit:8},evidence_refs:[],depends_on:[]}]})};
  assert.equal(observation.environment.budget.remaining_tool_calls,0);
  assert.equal(observation.environment.candidate_pool.length,8);
  return {content:JSON.stringify({decision_id:observation.decision_id,actions:Array.from({length:25},(_,index)=>({action_id:'again-'+index,kind:'acquire',arguments:{source_ids:['local'],mode:'explore',query:'宠物',content_types:['text'],limit:8},evidence_refs:[],depends_on:[]}))})};
 },acquireSource:async()=>({status:'ok',items:cards(8)})});
 assert.equal(calls,2);
 assert.equal(result.slate.length,8);
});

test('waterfall remains selectable as the model path',async()=>{
 let calls=0;
 const result=await runDemo(snapshot(cards(20)),{userId:'u',sessionId:'s',minSlate:DISCOVERY_MIN_SLATE,modelCall:async request=>{calls++;return recommend(JSON.parse(request.messages.at(-1).content).observation,16);}});
 assert.equal(calls,1);
 assert.equal(result.slate.length,16);
});

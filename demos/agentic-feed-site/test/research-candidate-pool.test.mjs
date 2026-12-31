import test from 'node:test';
import assert from 'node:assert/strict';
import {publicCandidateBasis,searchDiscoveryPool,selectResearchCandidates,viewedResearchIds} from '../lib/waterfall/research-candidate-pool.mjs';

const card=i=>({id:`content:${i}`,content_id:`content:${i}`,content_version_id:`version:${i}`,content_hash:String(i),source_item_id:String(i),source:'test',title:`Card ${i}`,summary:`Summary ${i}`,url:`https://example.com/${i}`,modality:'text',origin:'frozen_pool'});

function fixture(){
 const cards=Array.from({length:240},(_,i)=>card(i)),tagged=cards.slice(2,18),titleMatches=[...tagged,...cards.slice(18,30)];
 const byContentId=new Map([
  [cards[0].content_id,{card:cards[0],tags:['camera','http://schema.org/Thing','pointofinterest']}],
  [cards[1].content_id,{card:{...cards[1],title:'量子相机'},tags:[]}],
 ]);
 const byContentHash=new Map(cards.map(value=>[value.content_hash,byContentId.get(value.content_id)||{card:value,tags:[]}]));
 const byAlias=new Map(cards.slice(0,4).map(value=>['ref-'+value.content_id.slice(8,32),byContentId.get(value.content_id)||{card:value,tags:[]}]));
 const search=cards.map(value=>({card:value,title:new Set(),summary:new Set()}));
 for(const row of search.filter(row=>titleMatches.includes(row.card)))row.title=new Set(['量子','相机']);
 return {cards,byContentId,byContentHash,byAlias,tagCards:new Map([['camera',tagged],['http://schema.org/thing',cards.slice(30,45)],['pointofinterest',cards.slice(45,60)]]),
  tagFrequency:new Map([['camera',tagged.length],['http://schema.org/thing',15],['pointofinterest',600]]),
  termFrequency:new Map([['量子',12],['子相',12],['相机',12]]),search,
  lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:cards.length,selected_sources:['test']}};
}

test('positive tags and title fallback recall ten cards each and do not pad',()=>{
 const pool=fixture(),public_input={evidence:[
  {id:'seen-hash',type:'exposure',content_id:'ref-mismatched-2',content_hash:'2',event_time:'2026-01-01T00:00:00Z'},
  {id:'seen-alias',type:'exposure',content_id:'ref-3',event_time:'2026-01-01T00:00:01Z'},
  {id:'older',type:'open',content_id:'ref-mismatched-1',content_hash:'1',title:'量子相机',event_time:'2026-01-02T00:00:00Z'},
  {id:'newer',type:'feedback',value:'like',content_id:'ref-mismatched-0',content_hash:'0',title:'Camera',event_time:'2026-01-03T00:00:00Z'},
 ]};
 const input={user_id:'user',context_hash:'a'.repeat(64),public_input},first=selectResearchCandidates(pool,input),again=selectResearchCandidates(pool,input);
 assert.equal(first.cards.length,20);assert.equal(new Set(first.candidate_ids).size,20);assert(!first.candidate_ids.includes('content:2'));assert(!first.candidate_ids.includes('content:3'));
 assert(!first.candidate_ids.includes('content:0'));assert(!first.candidate_ids.includes('content:1'));
 assert.deepEqual(first.candidate_ids,again.candidate_ids);assert.equal(first.candidate_set_sha256,again.candidate_set_sha256);
 assert.equal(first.lineage.path,undefined);assert.equal(first.lineage.manifest_path,undefined);
 const tag=first.audit.groups.find(group=>group.kind==='tag'),title=first.audit.groups.find(group=>group.kind==='title');
 assert.equal(tag.key,'camera');assert.equal(tag.candidate_ids.length,10);assert.equal(title.candidate_ids.length,10);
 assert.equal(title.candidate_ids.some(id=>tag.candidate_ids.includes(id)),false);
 assert(!first.audit.groups.some(group=>['http://schema.org/thing','pointofinterest'].includes(group.key)));
 const liked=first.audit.positives.find(item=>item.action==='like'),opened=first.audit.positives.find(item=>item.action==='open');
 assert.equal(liked.title,'Card 0');assert.equal(liked.match,'content_hash');assert.deepEqual(liked.tags,['camera']);assert.deepEqual(liked.keywords,[]);assert.equal(liked.recalls[0].count,10);
 assert.equal(opened.title,'量子相机');assert.equal(opened.match,'content_hash');assert.deepEqual(opened.keywords,['量子','子相','相机']);assert.equal(opened.recalls[0].count,10);
 const basis=publicCandidateBasis(first);
 assert.equal(basis.tag_recall_total,10);assert.equal(basis.title_recall_total,10);assert.equal(basis.random_fill_count,0);assert.equal(basis.candidate_count,20);assert.equal(basis.candidate_ceiling,100);assert.equal(basis.candidate_set_sha256,first.candidate_set_sha256);
 assert.equal(JSON.stringify(basis).includes('"candidate_ids"'),false);
 const changed=selectResearchCandidates(pool,{...input,context_hash:'d'.repeat(64)});
 assert.notEqual(changed.candidate_set_sha256,first.candidate_set_sha256);
});

test('content identity falls through hash, id, and ref alias',()=>{
 const pool=fixture(),input={user_id:'user',context_hash:'e'.repeat(64)};
 const byHash=selectResearchCandidates(pool,{...input,public_input:{evidence:[{id:'hash',type:'feedback',value:'save',content_id:'missing',content_hash:'0',title:'ignored',event_time:'2026-03-01T00:00:00Z'}]}});
 const byId=selectResearchCandidates(pool,{...input,public_input:{evidence:[{id:'id',type:'open',content_id:'content:0',title:'ignored',event_time:'2026-03-01T00:00:00Z'}]}});
 const byRef=selectResearchCandidates(pool,{...input,public_input:{evidence:[{id:'ref',type:'open',content_id:'ref-0',title:'ignored',event_time:'2026-03-01T00:00:00Z'}]}});
 assert.equal(byHash.audit.positives[0].match,'content_hash');assert.equal(byId.audit.positives[0].match,'content_id');assert.equal(byRef.audit.positives[0].match,'ref-*');
 assert.ok([byHash,byId,byRef].every(result=>result.audit.positives[0].title==='Card 0'&&result.audit.positives[0].tags.includes('camera')));
});

test('tags carried by an unmatched live click sample the frozen pool before title fallback',()=>{
 const pool=fixture(),input={user_id:'user',context_hash:'f'.repeat(64),public_input:{evidence:[
  {id:'live',type:'feedback',value:'like',content_id:'live-bilibili',title:'量子相机',tags:['camera','http://schema.org/Thing'],event_time:'2026-04-01T00:00:00Z'},
 ]}};
 const matched=selectResearchCandidates(pool,input);
 assert.equal(matched.audit.positives[0].match,null);assert.deepEqual(matched.audit.positives[0].tags,['camera']);assert.equal(matched.audit.positives[0].keywords.length,0);
 assert.equal(matched.audit.groups.find(group=>group.kind==='tag').candidate_ids.length,10);
 const missing=selectResearchCandidates(pool,{...input,public_input:{evidence:[{id:'live',type:'open',content_id:'live-bilibili',title:'量子相机',tags:['没有这个标签'],event_time:'2026-04-01T00:00:00Z'}]}});
 assert.deepEqual(missing.audit.positives[0].keywords,['量子','子相','相机']);assert.equal(missing.audit.groups.find(group=>group.kind==='title').candidate_ids.length,10);
});

test('more than ten tags share the 100-card ceiling and every tag appears',()=>{
 const cards=Array.from({length:240},(_,i)=>card(i));
 const tags=Array.from({length:12},(_,index)=>`topic-${String(index).padStart(2,'0')}`);
 const tagCards=new Map(tags.map((tag,index)=>[tag,cards.slice(index*12,(index+1)*12)]));
 const pool={cards,byContentId:new Map(),byContentHash:new Map(),byAlias:new Map(),tagCards,tagFrequency:new Map(tags.map(tag=>[tag,12])),termFrequency:new Map(),search:cards.map(value=>({card:value,title:new Set(),summary:new Set()})),lineage:{corpus_sha256:'b'.repeat(64),manifest_sha256:'c'.repeat(64),cards_count:cards.length,selected_sources:['test']}};
 const selection=selectResearchCandidates(pool,{user_id:'user',context_hash:'a'.repeat(64),public_input:{evidence:[{id:'many',type:'open',title:'Many topics',tags,event_time:'2026-05-01T00:00:00Z'}]}});
 assert.equal(selection.cards.length,100);
 const counts=selection.audit.groups.map(group=>group.candidate_ids.length);
 assert.deepEqual(counts.slice(0,4),Array(4).fill(9));
 assert.deepEqual(counts.slice(4),Array(8).fill(8));
 assert.deepEqual(selection.audit.groups.map(group=>group.key),tags);
});

test('discovery search returns matching frozen cards without padding or seen cards',()=>{
 const pet={id:'content:pet',content_id:'content:pet',content_hash:'pet',source:'bilibili',title:'宠物展',summary:'狗狗',url:'https://example.com/pet',modality:'video',origin:'frozen_pool'};
 const song={id:'content:song',content_id:'content:song',content_hash:'song',source:'bilibili',title:'现场',summary:'歌曲',url:'https://example.com/song',modality:'video',origin:'frozen_pool'};
 const other={id:'content:wiki',content_id:'content:wiki',content_hash:'wiki',source:'wikipedia-zh',title:'宠物',summary:'动物',url:'https://example.com/wiki',modality:'text',origin:'frozen_pool'};
 const pool={search:[
  {card:pet,title:new Set(['宠物','物展']),summary:new Set(['狗狗'])},
  {card:song,title:new Set(['现场']),summary:new Set(['歌曲'])},
  {card:other,title:new Set(['宠物']),summary:new Set(['动物'])},
 ],byContentId:new Map([[pet.content_id,{card:pet,tags:['宠物','狗狗']}],[song.content_id,{card:song,tags:['音乐']}],[other.content_id,{card:other,tags:['宠物']}]])};
 const found=searchDiscoveryPool(pool,{source:'bilibili',query:'宠物',modality:['video'],limit:10});
 assert.equal(found.length,1);assert.equal(found[0].content_hash,'pet');assert.deepEqual(found[0].tags,['宠物','狗狗']);
 assert.deepEqual(searchDiscoveryPool(pool,{source:'bilibili',query:'宠物',excludedIds:['content:pet'],limit:10}),[]);
 assert.deepEqual(searchDiscoveryPool(pool,{source:'bilibili',query:'',limit:10}),[]);
});

test('viewed cards resolve to frozen-pool ids by hash, id, and ref alias',()=>{
 const pool=fixture();
 const ids=viewedResearchIds(pool,[
  {id:'v1',type:'exposure',content_id:'ref-mismatched-2',content_hash:'2'},
  {id:'v2',type:'open',content_id:'ref-3'},
  {id:'v3',type:'feedback',value:'like',content_id:'content:9'},
  {id:'v4',type:'command',text:'摄影'},
  {id:'v5',type:'return',content_id:'content:10'},
 ]);
 assert.ok(ids.includes('content:2')&&ids.includes('content:3')&&ids.includes('content:9'));
 assert.ok(!ids.includes('content:10'));
});

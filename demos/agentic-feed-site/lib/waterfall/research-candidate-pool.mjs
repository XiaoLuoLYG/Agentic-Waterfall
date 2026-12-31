import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {RESEARCH_CANDIDATE_CEILING} from './research-methods.mjs';

export {RESEARCH_CANDIDATE_CEILING};
export const RESEARCH_RECALL_QUOTA=10;
export const RESEARCH_SAMPLER_VERSION='positive-tags-fair-v2';
// Ten or fewer recall groups each keep ten cards. More groups share the ceiling evenly, newest first.
function recallQuotas(groupCount){
 if(groupCount<=RESEARCH_RECALL_QUOTA)return Array(groupCount).fill(RESEARCH_RECALL_QUOTA);
 const base=Math.floor(RESEARCH_CANDIDATE_CEILING/groupCount),extra=RESEARCH_CANDIDATE_CEILING%groupCount;
 return Array.from({length:groupCount},(_,index)=>index<extra?base+1:base);
}
const BROAD_FREQUENCY=500;
const positive=row=>row.type==='open'||row.type==='feedback'&&['like','save'].includes(row.value);
const viewed=row=>row.content_id&&(row.type==='open'||row.type==='exposure'||row.type==='feedback');
const sha=value=>createHash('sha256').update(Buffer.isBuffer(value)||typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const canonicalTag=value=>String(value??'').normalize('NFKC').trim().toLowerCase();
const canonicalHash=value=>String(value??'').trim().replace(/^version:/,'').toLowerCase();
const urlTag=value=>{try{const url=new URL(String(value));return ['http:','https:'].includes(url.protocol);}catch{return false;}};

function terms(value){
 const words=String(value??'').normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu)??[];
 return new Set(words.flatMap(word=>{
  if(!/\p{Script=Han}/u.test(word))return [word];
  const chars=Array.from(word);return chars.length===1?chars:chars.slice(0,-1).map((char,index)=>char+chars[index+1]);
 }));
}

function deterministic(cards,seed,scope){
 return cards.map(card=>({card,key:sha(`${seed}\0${scope}\0${card.id}`)}))
  .sort((a,b)=>a.key.localeCompare(b.key)||a.card.id.localeCompare(b.card.id)).map(row=>row.card);
}
function locate(pool,row){
 const hash=canonicalHash(row.content_hash);
 if(hash&&pool.byContentHash?.has(hash))return {record:pool.byContentHash.get(hash),match:'content_hash'};
 if(row.content_id&&pool.byContentId.has(row.content_id))return {record:pool.byContentId.get(row.content_id),match:'content_id'};
 if(row.content_id&&pool.byAlias?.has(row.content_id))return {record:pool.byAlias.get(row.content_id),match:'ref-*'};
 return {record:null,match:null};
}

function publicCard(row){
 const metadata=row.metadata||{},modality=metadata.modality;
 assert(typeof row.content_id==='string'&&row.content_id&&typeof row.content_version_id==='string'&&row.content_version_id,'frozen content identity missing');
 assert(typeof row.source==='string'&&row.source&&typeof row.source_item_id==='string'&&row.source_item_id,'frozen source identity missing');
 assert(typeof row.canonical_url==='string'&&/^https?:\/\//.test(row.canonical_url),'frozen public URL missing');
 assert(typeof row.title==='string'&&row.title.trim()&&typeof row.summary==='string','frozen card text missing');
 assert(['text','video'].includes(modality),'frozen card modality invalid');
 return {id:row.content_id,content_id:row.content_id,content_version_id:row.content_version_id,
  content_hash:row.content_version_id.replace(/^version:/,''),source_item_id:row.source_item_id,source:row.source,
  title:row.title,summary:row.summary,url:row.canonical_url,modality,origin:'frozen_pool',
  ...(metadata.duration===undefined?{}:{duration:metadata.duration}),
  ...(metadata.published_at===undefined?{}:{published_at:metadata.published_at})};
}

export function readResearchContentPool(path){
 assert(typeof path==='string'&&isAbsolute(path),'WATERFALL_RESEARCH_CONTENT_POOL must be an absolute archive path');
 path=realpathSync(path);
 const sidecar=path.replace(/\.jsonl\.gz$/,'.manifest.json'),manifestPath=sidecar!==path&&existsSync(sidecar)?sidecar:join(dirname(path),'manifest.json');
 const bytes=readFileSync(path),manifestBytes=readFileSync(manifestPath),manifest=JSON.parse(manifestBytes);
 assert.equal(manifest.cards_path,basename(path),'frozen pool archive path mismatch');
 assert.equal(manifest.cards_sha256,sha(bytes),'frozen pool archive hash mismatch');
 const rows=gunzipSync(bytes,{maxOutputLength:256*1024*1024}).toString('utf8').trimEnd().split('\n').map(JSON.parse);
 assert.equal(rows.length,manifest.cards_count,'frozen pool count mismatch');
 assert.equal(rows.length,60674,'unexpected research pool size');
 const cards=[],byContentId=new Map(),byContentHash=new Map(),byAlias=new Map(),tagCards=new Map(),tagFrequency=new Map(),termFrequency=new Map(),search=[];
 for(const row of rows){
  const card=publicCard(row);assert(!byContentId.has(card.content_id),'duplicate frozen content ID');
  const tags=[...new Set((Array.isArray(row.metadata?.tags)?row.metadata.tags:[]).map(canonicalTag).filter(Boolean))];
  const record={card,tags},contentHash=canonicalHash(card.content_hash),alias='ref-'+card.content_id.slice(8,32);
  assert(contentHash&&!byContentHash.has(contentHash),'duplicate frozen content hash');
  assert(!byAlias.has(alias),'duplicate frozen content alias');
  cards.push(card);byContentId.set(card.content_id,record);byContentHash.set(contentHash,record);byAlias.set(alias,record);
  for(const tag of tags){tagFrequency.set(tag,(tagFrequency.get(tag)||0)+1);if(!tagCards.has(tag))tagCards.set(tag,[]);tagCards.get(tag).push(card);}
  const title=terms(card.title),summary=terms(card.summary),all=new Set([...title,...summary]);
  for(const term of all)termFrequency.set(term,(termFrequency.get(term)||0)+1);
  search.push({card,title,summary});
 }
 for(const field of ['id','content_version_id','url'])assert.equal(new Set(cards.map(card=>card[field])).size,cards.length,`duplicate frozen ${field}`);
 const selectedSources=[...new Set(cards.map(card=>card.source))].sort();
 assert.deepEqual(selectedSources,[...(manifest.selected_sources||[])].sort(),'frozen source roster mismatch');
 const sources=selectedSources.map(id=>({id,name:id,configured:true,allowed:true,modes:['search','explore'],
  modalities:[...new Set(cards.filter(card=>card.source===id).map(card=>card.modality))].sort(),transport:'frozen_content_pool'}));
 const corpus_sha256=sha(bytes),manifest_sha256=sha(manifestBytes);
 return {
  cards,byContentId,byContentHash,byAlias,tagCards,tagFrequency,termFrequency,search,sources,
  lineage:{path,manifest_path:manifestPath,corpus_sha256,manifest_sha256,cards_count:cards.length,selected_sources:selectedSources},
 };
}

function phraseHit(text,needle){
 const hay=String(text??'').normalize('NFKC').toLowerCase();
 if(!/[\p{Script=Han}]/u.test(needle)&&/^[a-z0-9]+(?: [a-z0-9]+)*$/.test(needle)){
  const pattern=needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/ /g,'[^a-z0-9]+');
  return new RegExp(`(?:^|[^a-z0-9])${pattern}(?:[^a-z0-9]|$)`).test(hay);
 }
 return hay.includes(needle);
}

export function searchDiscoveryPool(pool,{source,query='',modality,excludedIds=[],limit=6,match='terms'}={}){
 const allowed=new Set(Array.isArray(modality)?modality.filter(Boolean):modality?[modality]:[]);
 const excluded=new Set((excludedIds||[]).filter(id=>typeof id==='string'&&id));
 const requested=Number.isInteger(limit)&&limit>0?Math.min(limit,50):6;
 const needle=String(query??'').normalize('NFKC').trim().toLowerCase();
 const phrase=match==='phrase';
 const queryTerms=phrase?[]:[...terms(query)];
 if((phrase?!needle:!queryTerms.length)||typeof source!=='string'||!source)return [];
 if(phrase)return pool.search
  .filter(({card})=>card.source===source&&(!allowed.size||allowed.has(card.modality))&&!excluded.has(card.id)&&!excluded.has(card.content_id))
  .map(row=>{
   const tags=pool.byContentId.get(row.card.content_id)?.tags||[];
   const score=(phraseHit(row.card.title,needle)?2:0)+(phraseHit(row.card.summary,needle)?1:0)+(tags.some(tag=>phraseHit(tag,needle))?2:0);
   return {row,tags,score};
  })
  .filter(item=>item.score>0)
  .sort((a,b)=>b.score-a.score||a.row.card.id.localeCompare(b.row.card.id))
  .slice(0,requested)
  .map(item=>({...item.row.card,...(item.tags.length?{tags:[...item.tags]}:{})}));
 return pool.search
  .filter(({card})=>card.source===source&&(!allowed.size||allowed.has(card.modality))&&!excluded.has(card.id)&&!excluded.has(card.content_id))
  .map(row=>{
   const tags=pool.byContentId.get(row.card.content_id)?.tags||[];
   const score=queryTerms.reduce((total,term)=>total+(row.title.has(term)?2:0)+(row.summary.has(term)?1:0)+(tags.some(tag=>tag===term||tag.includes(term))?2:0),0);
   return {row,tags,score};
  })
  .filter(item=>item.score>0)
  .sort((a,b)=>b.score-a.score||a.row.card.id.localeCompare(b.row.card.id))
  .slice(0,requested)
  .map(item=>({...item.row.card,...(item.tags.length?{tags:[...item.tags]}:{})}));
}

export function viewedResearchIds(pool,evidence=[]){
 const ids=new Set();
 for(const row of (Array.isArray(evidence)?evidence:[]).filter(viewed)){
  const record=pool?locate(pool,row).record:null;
  for(const id of [record?.card.content_id,record?.card.id,row.content_id])if(typeof id==='string'&&id)ids.add(id);
 }
 return [...ids];
}

export function selectResearchCandidates(pool,{user_id,context_hash,public_input}={}){
 assert(pool?.cards?.length&&typeof user_id==='string'&&user_id&&/^[a-f0-9]{64}$/i.test(context_hash),'invalid candidate selection input');
 const evidence=public_input?.evidence||[];
 const seen=new Set(viewedResearchIds(pool,evidence));
 const seed_sha256=sha([user_id,context_hash,pool.lineage.corpus_sha256,RESEARCH_SAMPLER_VERSION]);
 const selected=new Map(),groups=[],basisPositives=[];
 const listed=value=>Array.isArray(value)?value:typeof value==='string'&&value?[value]:[];
 const usableFrom=values=>[...new Set(listed(values).map(canonicalTag).filter(Boolean))].filter(tag=>!urlTag(tag)&&(pool.tagFrequency.get(tag)||0)<BROAD_FREQUENCY).sort();
 const positives=evidence.filter(positive).sort((a,b)=>String(b.event_time||b.available_at||'').localeCompare(String(a.event_time||a.available_at||''))||String(b.id||'').localeCompare(String(a.id||'')));
 const prepared=positives.map(event=>{
  const located=locate(pool,event),source=located.record;
  const fromCard=usableFrom(source?.tags),usable=fromCard.length?fromCard:usableFrom(event.tags);
  const keywords=[...terms(source?.card.title||event.title)].filter(term=>(pool.termFrequency.get(term)||0)<BROAD_FREQUENCY);
  return {event,located,source,usable,keywords};
 });
 const planned=[],owned=new Set();
 for(const row of prepared){
  const fresh=row.usable.filter(tag=>!owned.has(tag)&&(pool.tagCards.get(tag)||[]).some(card=>!seen.has(card.content_id)));
  if(fresh.length){for(const tag of fresh){owned.add(tag);planned.push({kind:'tag',key:tag,row});}continue;}
  if(row.usable.some(tag=>owned.has(tag))||!row.keywords.length)continue;
  const ranked=pool.search.some(({card,title,summary})=>!seen.has(card.content_id)&&row.keywords.some(term=>title.has(term)||summary.has(term)));
  if(ranked)planned.push({kind:'title',key:row.event.content_id||row.event.id||row.event.title,row});
 }
 const quotas=recallQuotas(planned.length);
 planned.forEach((group,index)=>{group.quota=quotas[index];});
 const recallOf=new Map();
 const take=(group,cards,extra={})=>{
  const accepted=[];
  for(const card of cards){if(selected.size>=RESEARCH_CANDIDATE_CEILING||seen.has(card.content_id)||selected.has(card.content_id))continue;selected.set(card.content_id,card);accepted.push(card.content_id);if(accepted.length>=group.quota)break;}
  if(accepted.length)groups.push({kind:group.kind,key:group.key,evidence_id:group.row.event.id||null,evidence_time:group.row.event.event_time||group.row.event.available_at||null,candidate_ids:accepted,...extra});
  return accepted.length;
 };
 for(const group of planned){
  const count=group.kind==='tag'
   ?take(group,deterministic(pool.tagCards.get(group.key)||[],seed_sha256,`tag:${group.key}`))
   :take(group,pool.search.map(({card,title,summary})=>({card,score:group.row.keywords.reduce((score,term)=>score+(title.has(term)?2:summary.has(term)?1:0),0)})).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.card.id.localeCompare(b.card.id)).map(row=>row.card),{keywords:group.row.keywords});
  recallOf.set(group,{kind:group.kind,key:group.kind==='tag'?group.key:undefined,keywords:group.kind==='title'?group.row.keywords:undefined,count});
 }
 for(const row of prepared){
  const recalls=[];
  for(const tag of row.usable){
   const group=planned.find(item=>item.kind==='tag'&&item.key===tag);
   if(!group)recalls.push({kind:'tag',key:tag,count:0});
   else if(group.row!==row)recalls.push({kind:'tag',key:tag,count:0,already_counted:true});
   else recalls.push({kind:'tag',key:tag,count:recallOf.get(group).count});
  }
  const title=planned.find(item=>item.kind==='title'&&item.row===row);
  if(title)recalls.push({kind:'title',keywords:row.keywords,count:recallOf.get(title).count});
  basisPositives.push({evidence_id:row.event.id||null,title:row.source?.card.title||row.event.title||'',action:row.event.type==='open'?'open':row.event.value,event_time:row.event.event_time||row.event.available_at||null,match:row.located.match,tags:row.usable,keywords:row.usable.length&&recalls.some(item=>item.kind==='tag'&&(item.count||item.already_counted))?[]:row.keywords,recalls});
 }
 const cards=[...selected.values()],candidate_set_sha256=sha(cards.map(card=>card.content_id));
 const {path:archive_path,manifest_path,...publicLineage}=pool.lineage;void archive_path;void manifest_path;
 return {cards,candidate_ids:cards.map(card=>card.id),candidate_set_sha256,seed_sha256,sampler_version:RESEARCH_SAMPLER_VERSION,
  audit:{positive_evidence_count:positives.length,seen_count:seen.size,broad_frequency:BROAD_FREQUENCY,groups,positives:basisPositives},
  lineage:{...publicLineage,candidate_set_sha256,seed_sha256,sampler_version:RESEARCH_SAMPLER_VERSION}};
}

export function publicCandidateBasis(selection){
 const groups=selection?.audit?.groups||[],total=kind=>groups.filter(group=>group.kind===kind).reduce((sum,group)=>sum+group.candidate_ids.length,0);
 const recall=item=>Object.fromEntries(Object.entries(item).filter(([key,value])=>key!=='already_counted'||value));
 return {positives:(selection?.audit?.positives||[]).map(item=>({evidence_id:item.evidence_id,title:item.title,action:item.action,event_time:item.event_time,match:item.match,tags:[...item.tags],keywords:[...item.keywords],recalls:item.recalls.map(recall)})),
  tag_recall_total:total('tag'),title_recall_total:total('title'),random_fill_count:total('random_fill'),candidate_count:selection?.candidate_ids?.length||0,candidate_ceiling:RESEARCH_CANDIDATE_CEILING,candidate_set_sha256:selection.candidate_set_sha256,sampler_version:selection.sampler_version};
}

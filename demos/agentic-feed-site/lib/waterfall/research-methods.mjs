export const RESEARCH_METHODS=Object.freeze(['waterfall','clawrec','i2agent','generic-agent','mars','recagent','tfidf','fixed-retrieval']);
export const RESEARCH_CANDIDATE_CEILING=100;
export function validResearchCandidateIds(ids){
 return Array.isArray(ids)&&ids.length<=RESEARCH_CANDIDATE_CEILING&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&id);
}
// shortcut: BGE is paused online until a host passes memory and latency checks.
export const ONLINE_METHODS=Object.freeze(RESEARCH_METHODS.filter(id=>id!=='fixed-retrieval'));
export const DISCOVERY_METHODS=Object.freeze(['simple',...ONLINE_METHODS]);
export function unseenResearchSlate(ordered,items,excluded=[],limit=5){
 const skip=new Set(excluded),seen=new Set(),slate=[],byId=items instanceof Map?items:new Map((items||[]).filter(item=>item&&typeof item.id==='string').map(item=>[item.id,item]));
 for(const id of Array.isArray(ordered)?ordered:[]){
  if(typeof id!=='string'||skip.has(id)||seen.has(id)||!byId.has(id))continue;
  seen.add(id);slate.push(byId.get(id));
  if(slate.length>=limit)break;
 }
 return slate;
}
export function validResearchMethods(ids){
 return Array.isArray(ids)&&ids.length>=2&&ids.length<=RESEARCH_METHODS.length&&new Set(ids).size===ids.length&&ids.includes('waterfall')&&ids.every(id=>RESEARCH_METHODS.includes(id));
}
export function sameResearchMethods(ids,expected){return validResearchMethods(ids)&&validResearchMethods(expected)&&ids.length===expected.length&&ids.every(id=>expected.includes(id));}

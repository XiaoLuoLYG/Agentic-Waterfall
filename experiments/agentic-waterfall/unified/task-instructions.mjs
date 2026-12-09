// Dataset semantics and descriptive public-history features stay outside the shared policy.
const identity={
 mind:'Content id is the original news identifier. Rank every supplied candidate exactly once.',
 kuairec:'Content id is the original video_id as a string. It is not the candidate_index. The task requests a top-10 selection from the acquired catalog candidates.',
 kuairand:'Content id has the kuairand:video_id form. Rank the complete supplied candidate set, including every candidate exactly once; do not return only the top 10 or top 20. '+
  'Predict the next previously unseen video on which this user will reach long_view=1. For a video of at most 18 seconds this means watching its full duration; for a longer video it means watching at least 18 seconds. Use the logged flag. A long view can be a short clip and does not imply an explicit like. is_click can mean valid playback in the single-column interface. A zero for like, follow or comment means the action was unrecorded.',
 agentrecbench:'Content id is the original domain item identifier, which may be numeric or alphanumeric. Predict the next item this user will review. Rank every supplied candidate exactly once, not just the best few.',
 clawrec:'Content id identifies a frozen source item. Select the requested next slate from actual returned items; preserve the ongoing user state across events.'
};

const quantiles=values=>{
 const a=values.filter(Number.isFinite).sort((x,y)=>x-y);
 if(!a.length)return null;
 return {count:a.length,min:a[0],q25:a[Math.floor((a.length-1)*.25)],median:a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2,q75:a[Math.floor((a.length-1)*.75)],max:a.at(-1)};
};

export function behaviorStatistics(dataset,events){
 if(dataset==='kuairec'){
  const groups=new Map(),months=new Map();
  const summary=rows=>({observed_count:rows.length,watch_ratio_gt_2_count:rows.filter(e=>e.payload.watch_ratio>2).length,watch_ratio_gt_2_rate:rows.length?rows.filter(e=>e.payload.watch_ratio>2).length/rows.length:null,watch_ratio:quantiles(rows.map(e=>e.payload.watch_ratio)),duration_ms:quantiles(rows.map(e=>e.payload.duration_ms)),stronger_response_refs:rows.filter(e=>e.payload.watch_ratio>2).map(e=>e.id),other_response_refs:rows.filter(e=>e.payload.watch_ratio<=2).map(e=>e.id)});
  for(const e of events){
   if(!Number.isFinite(e.payload?.watch_ratio))throw Error('invalid_public_watch_ratio');
   const category=e.payload.item_category||'(missing category)',month=e.occurred_at?.slice(0,7)||'(missing time)';
   if(!groups.has(category))groups.set(category,[]);groups.get(category).push(e);
   if(!months.has(month))months.set(month,[]);months.get(month).push(e);
  }
  return {basis:'All supplied visible personal events, including repeated observations. No other-user popularity or held-out interactions. The >2 threshold is the public task outcome definition, not an explicit like/dislike label.',interpretation:'Exposure count and response rate are distinct. Small samples and observational exposure do not establish causal preference. All raw events remain present.',all:summary(events),by_category:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([category,rows])=>({category,...summary(rows)})),by_month:[...months].sort(([a],[b])=>a.localeCompare(b)).map(([month,rows])=>({month,...summary(rows)}))};
 }
 if(dataset==='kuairand'||dataset==='mind'||dataset==='agentrecbench'){
  const rows=dataset==='mind'?events.map(e=>({...e,payload:{...(e.payload||{}),long_view:e?.type==='click'?1:0}})):dataset==='agentrecbench'?events.map(e=>({...e,payload:{...(e.payload||{}),long_view:e?.payload?.review?1:0}})):events;
  const signals={};
  for(const key of ['long_view','is_click','is_like','is_hate','is_follow','is_comment','is_forward']){
   const known=rows.filter(e=>[0,1,false,true].includes(e.payload?.[key])),yes=known.filter(e=>e.payload[key]===1||e.payload[key]===true);
   signals[key]={observed_count:known.length,set_count:yes.length,set_rate:known.length?yes.length/known.length:null,sample_refs:yes.slice(-3).map(e=>e.id)};
  }
  const basis=dataset==='mind'?'Clicked news are the positive signal and are counted in signals.long_view. Other exposure flags are absent on this dataset. Titles remain on the original events.':dataset==='agentrecbench'?'Visible personal reviews are the positive signal and are counted in signals.long_view. Star ratings stay on the review payload. Item titles remain on the original events.':'All supplied visible personal exposure events. Each binary flag keeps its source meaning; absence of a positive action is not an explicit dislike. All original captions and raw events remain present in behavior_events.';
  return {basis,observed_count:rows.length,signals,play_time_ms:quantiles(rows.map(e=>e.payload?.play_time_ms)),duration_ms:quantiles(rows.map(e=>e.payload?.duration_ms))};
 }
 return undefined;
}

function kuairandCreatorHistory(task,input){
 const p=input.protocol;
 if(p.mode!=='fixed_candidates'||!p.require_full_ranking||!['kuairand','mind','agentrecbench'].includes(task.dataset))return {};
 const events=input.observation.behavior_events,pool=input.observation.environment.candidate_pool;
 const creators=new Map();
 for(const e of events){
  const pl=e.payload;if(!pl)continue;
  const aid=/(?:^|;\s*)author_id=(\d+)(?:;|$)/.exec(pl.content_metadata||'')?.[1];
  if(!aid)continue;
  const c=creators.get(aid)||{seen:0,lv:0,hate:false,last:null};c.seen++;
  if(pl.is_hate===1)c.hate=true;
  if(pl.long_view===1){c.lv++;c.last=[e.id,pl.caption_excerpt||pl.cover_excerpt||''];}
  creators.set(aid,c);
 }
 const creatorRows=[];
 for(const [idx,c] of pool.entries()){
  const aid=c.metadata?.author_id??/(?:^|;\s*)author_id=(\d+)(?:;|$)/.exec(c.text||'')?.[1];
  const h=aid?creators.get(String(aid)):null;
  if(h?.lv&&!h.hate)creatorRows.push([idx+1,c.id,h.seen,h.lv,...h.last]);
 }
 return creatorRows.length?{creator_history:{columns:['candidate_index','candidate_id','creator_exposures','creator_long_views','last_long_view_ref','last_long_view_caption'],rows:creatorRows,interpretation:'Exact creator matches in this user’s visible history. Compare topic and format; a single long view of a different topic is weak evidence.'}}:{};
}

export function taskInstructions(task,input){
 if(!identity[task.dataset])throw Error('unsupported_task_instruction_dataset');
 const p=input.protocol;
 const rec={order_field:'ordered_candidate_indices',count:p.require_full_ranking?input.observation.environment.candidate_pool.length:p.top_k,count_rule:p.require_full_ranking?'exact':'up_to',coverage:p.require_full_ranking?'A complete permutation of all supplied candidates.':'Select up to the requested count of distinct candidates; shorter slates are valid.',mapping:'Read candidate_index from the CURRENT candidate_pool entry. Output that integer, not id, item_id, video_id, a numeric substring of an ID, or an array position from a previous observation. The runner maps indices back to original dataset IDs for evaluation.',delivery:'replace_pending replaces the pending slate; append adds to it. Select the delivery appropriate to the current queue and check its resulting count.',evidence:'Use exact visible record.id values or successful action_id values for evidence_refs. A source row number, item ID or review_id is not itself a registered evidence reference. Reference availability does not establish semantic support: observed records must state the cited event facts, while inferred preferences and long-term conclusions must use basis inferred. The runtime does not verify free-text claim truth.'};
 const fixedScores=p.mode==='fixed_candidates'&&p.require_full_ranking&&(task.dataset==='kuairand'||task.dataset==='mind'||task.dataset==='agentrecbench'||task.dataset==='kuairec');
 if(fixedScores){
  const n=input.observation.environment.candidate_pool.length;
  const target=task.dataset==='mind'?'click':task.dataset==='agentrecbench'?'review':task.dataset==='kuairec'?'watch_ratio>2':'long_view=1';
  rec.order_field='candidate_scores';
  rec.ranking_strategy=`First call update_state ONLY (with status="active", without recommend in the same call) to synthesize a thorough profile of the user’s primary and secondary ${target} content themes from long_view_1_events (dominant caption topics, styles, creators, recurring tags, and duration patterns—prioritizing repeated ${target} over mere exposure or is_like alone, and noting recent shifts). Then in the next call, use your user_state together with the recent events and creator_history to call recommend with delivery="replace_pending" and candidate_scores: an array of ${n} compact [candidate_index, score] integer pairs in sequential order [[1,s1],[2,s2],...,[${n},s${n}]] (no reason strings). Score each candidate 0-100 for likelihood of ${target} (80-100 strong specific topic/creator/style match, 40-79 moderate match, 0-39 weak/unrelated); use the full 0-100 range and spread scores apart to avoid ties. Include every integer 1..${n} exactly once (never video_id or author_id); the runtime deterministically sorts by descending score.`;
 }
 const ident=fixedScores&&task.dataset==='kuairec'?'Content id is the original video_id as a string. It is not the candidate_index. Predict which supplied videos this user will watch with watch_ratio strictly greater than 2. Rank every supplied candidate exactly once.':identity[task.dataset];
 return {dataset:task.dataset,...(task.domain?{domain:task.domain}:{}),identity:ident,recommendation:rec,...(task.behavior_statistics?{behavior_statistics:behaviorStatistics(task.dataset,input.observation.behavior_events)}:{}) ,...kuairandCreatorHistory(task,input)};
}

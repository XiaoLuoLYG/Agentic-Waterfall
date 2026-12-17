import {check,hash} from './core.mjs';

const fields=['id','value','text','content_id','content_hash','reference_id','exposure_id','position','session_id','title','topic','source','tags','visible_ms','event_time','available_at'];

// The confirmation page and every method consume this same natural-history projection.
export function researchPublicInput(snapshot,history=[],userId){
 const cutoff=Date.parse(snapshot.captured_at),events=new Map();check(Number.isFinite(cutoff),'输入截止时间无效');
 const add=row=>{
  const type=row.kind||row.type;
  if(row.track&&row.track!=='feed'||row.user_id&&row.user_id!==userId||!['command','feedback','open','return','exposure'].includes(type)||type==='exposure'&&row.phase&&row.phase!=='end'||type==='feedback'&&!['like','dislike','save','unsave','comment'].includes(row.value))return;
  if([row.available_at,row.event_time].filter(Boolean).some(time=>!Number.isFinite(Date.parse(time))||Date.parse(time)>cutoff))return;
  const event={type,...Object.fromEntries(fields.filter(key=>row[key]!==undefined).map(key=>[key,structuredClone(row[key])]))};events.set(event.id||hash(event),event);
 };
 for(const row of [...(snapshot.behavior||[]),...history])add(row);
 for(const row of snapshot.recent_commands||[])if(!events.has(row.id))add({...row,kind:'command',text:row.command});
 if(snapshot.command&&!events.has(snapshot.command_event_id||snapshot.id))add({id:snapshot.command_event_id||snapshot.id,kind:'command',text:snapshot.command,available_at:snapshot.captured_at});
 return {provided_profile:{profile:snapshot.state?.profile||'',interests:structuredClone(snapshot.state?.interests||[]),entries:(snapshot.state?.entries||[]).filter(row=>row.origin==='user_edit').map(row=>Object.fromEntries(['origin','target','topic','value','scope','lifetime'].filter(key=>row[key]!==undefined).map(key=>[key,structuredClone(row[key])])))} ,
  evidence:[...events.values()].sort((a,b)=>String(a.available_at||a.event_time||'').localeCompare(String(b.available_at||b.event_time||'')))};
}

const titled=row=>typeof row.title==='string'&&row.title.trim();

// The history each research method actually receives from the shared evidence. Waterfall's first prompt uses the snapshot window; lookup_history can page the rest.
export function agentHistoryProfiles(publicInput,{behaviorIds=[],sessionId='',capturedAt=''}={}){
 const evidence=Array.isArray(publicInput?.evidence)?publicInput.evidence:[];
 const provided_profile=publicInput?.provided_profile||{profile:'',interests:[],entries:[]};
 const windowIds=new Set(behaviorIds||[]);
 const chosen=new Map();
 for(const row of evidence)if(row.content_id&&titled(row)&&(row.type==='open'||row.type==='feedback'&&['like','save','comment'].includes(row.value)))chosen.set(row.content_id,{id:row.content_id,title:row.title,description:'',review:row.value==='comment'?row.text||'':''});
 return {
  waterfall:{provided_profile,initial_commands:evidence.filter(row=>row.type==='command').slice(-8).map(row=>({id:row.id,command:row.text,available_at:row.available_at||capturedAt})),initial_behavior:evidence.filter(row=>row.type!=='command'&&windowIds.has(row.id)),lookup_history:evidence},
  clawrec:{provided_profile,records:evidence.filter(row=>row.type==='command'||row.content_id&&titled(row)).map(row=>{
   const at=Date.parse(row.event_time||row.available_at||capturedAt),base={record_id:row.id||hash(row),session_id:row.session_id||sessionId,ts_start_ms:at,ts_end_ms:at,platform:row.source||'generic_web',title:row.title||row.text||''};
   return row.type==='command'?{...base,kind:'search_intent',engine:'user_expression',normalized_query:row.text,url:'',context:{previous_query:null}}:{...base,kind:'content_interest',page_type:'content',content_key:row.content_id,canonical_url:'',context:{source_search_record_id:null,behavior_signal_types:[row.type,...(row.value?[row.value]:[]),...(row.value==='comment'&&row.text?[`comment_text=${row.text}`]:[])],...(Number.isFinite(row.visible_ms)?{foreground_seconds:row.visible_ms/1000}:{})}};
  }),skips_events_already_in_own_state:true},
  'generic-agent':{provided_profile,evidence},
  i2agent:{provided_profile,history:[...chosen.values()].slice(-15),chosen_ids:[...chosen.keys()],instruction_evidence:evidence},
  mars:{events:evidence.filter(titled).map(row=>({id:row.id,type:row.type||'view',text:[row.title,row.summary||row.text||''].filter(Boolean).join('\n')}))},
  recagent:{history:evidence.filter(row=>titled(row)&&(row.type==='open'||row.type==='click')).map(row=>({id:row.content_id||row.id,title:row.title,abstract:row.summary||row.text||''}))},
  tfidf:{history:evidence.filter(titled).map(row=>`${row.title} ${row.summary||row.text||''}`.trim()).filter(Boolean)},
  'fixed-retrieval':{receives_behavior_history:false}
 };
}

const HISTORY_NOTES={
 waterfall:'首轮只放入窗口内的行为和最近 8 条指令。更早的记录在 lookup_history 里，模型可以继续翻。',
 clawrec:'有标题的内容或指令会写成记录。已经记入它自己状态的事件不会再送。',
 'generic-agent':'每次都收到画像和全部共同行为。',
 i2agent:'排序历史只要打开、点赞、收藏或评论，同一内容只留一次，最多 15 条。说明文字里另外附上全部共同行为。',
 mars:'只保留有标题的事件，类型仍保留。排序时自己的状态再只留最近 15 条。',
 recagent:'只保留打开过的、有标题的内容。',
 tfidf:'有标题的事件拼成文本，不区分有没有点开。',
 'fixed-retrieval':'不接收行为历史，只用当前查询。'
};

export function visibleAgentHistories(publicInput,options={}){
 const evidence=publicInput?.evidence||[],profiles=agentHistoryProfiles(publicInput,options);
 const ids=Array.isArray(options.methods)?options.methods.map(method=>typeof method==='string'?method:method?.id).filter(id=>profiles[id]):Object.keys(profiles);
 return Object.fromEntries(ids.map(id=>{
  const profile={...profiles[id]};
  for(const key of ['lookup_history','evidence','instruction_evidence'])if(profile[key]===evidence)profile[key]={uses_shared_evidence:true,count:evidence.length};
  return [id,{note:HISTORY_NOTES[id],profile}];
 }));
}

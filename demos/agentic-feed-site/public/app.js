import { createTraceView } from './trace-view.js';
import { ui, brands } from './icons.js';
import { formatProfile, parseProfile } from './profile-format.js';
import { RefreshQueue } from './refresh-queue.js';
import { plainSummary } from './content-text.js';
import { chooseColumn } from './feed-layout.js';
import { createResearchView, createResearchDataView } from './research-view.js';
import { createBrowserSourceWorker } from './browser-source.js';
import { commandDraft, feedChange } from './command-drafts.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = name => ui[name] || '';
const sourceIcon = id => { const brand=brands[id]; return brand ? `<span class="source-icon${['x','github','wikipedia'].includes(id)?' monochrome':''}" style="color:${brand.color}">${brand.svg}</span>` : `<span class="source-icon">${icon('news')}</span>`; };
function fillIcons(root=document) { root.querySelectorAll('[data-icon]').forEach(el => el.innerHTML=icon(el.dataset.icon)); }
let collection=null,collectionDirty=false,modelProfileRequest=0;
let profileDirty=false,advancedInterestsAtLoad=[],modelCallsRequest=0,modelCallsSignature='';
let user=null, session=null, state=null, run=null, config=null, view='feed', queue=null, observer=null, endObserver=null;
let blindComparison=null, blindBatch=null, blindAuto=false, blindPreparing=false, blindOutbound=null, restoredFeed=[], generation=0, working=false, agentRunning=false, agentIndex=0, prefetchAllowed=true, retryCount=0, adaptiveTimer=null, adaptivePending=false, noticeTimer=null, outbound=null;
let clearingFeed=false,clearedFeedIds=[];
let commandWrites=Promise.resolve(), lastScrollAt=0, feedRevision=0, feedScrollY=null, navigation=0;
let selectedInterests=new Set(), setupInterests=new Set(), extras=[], profileInterestsAtLoad=[];
const traceView=createTraceView();
const researchView=createResearchView({api,getSession:()=>session,getUser:()=>user,notice,onPreparing:value=>{blindPreparing=value;}});
const researchDataView=createResearchDataView({api,getSession:()=>session,notice});
const feedbackById=new Map(), savedById=new Map(), observations=new Map(), pendingWrites=new Set(), dwellEvidence=new Set();
const groups={ '科技与数码':['人工智能','电脑','手机','编程','数码产品','机器人','互联网','游戏开发'], '艺术与创作':['设计','摄影','视频剪辑','绘画','音乐','电影','写作','手工'], '科学与知识':['科学','天文','自然','历史','心理学','经济','哲学','语言学习'], '生活与休闲':['阅读','游戏','旅行','美食','咖啡','宠物','家居','时尚'], '运动与健康':['跑步','健身','徒步','骑行','足球','篮球','瑜伽','健康'], '工作与成长':['职场','创业','效率','教育','投资','产品','商业','个人成长'] };

async function api(path, body, options={}) {
  const response=await fetch(path, body===undefined ? undefined : { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), keepalive:['/api/event','/api/leave','/api/interaction'].includes(path), ...options });
  let data; try { data=await response.json(); } catch { throw new Error('服务暂时没有响应，请稍后重试。'); }
  if(!response.ok) throw Object.assign(new Error(String(data.error || '操作未完成，请重试。').replace(/model_http_401/g,'模型服务鉴权失败（HTTP 401），请检查网站配置的 API Key')),{status:response.status});
  return data;
}
const serveBrowserSources=createBrowserSourceWorker(api,()=>({sessionId:session?.session_id,userId:user?.id,active:!!user&&!!session&&(working||blindPreparing)}));
setInterval(serveBrowserSources,1200);
function interaction(type,extra={}) { return api('/api/interaction',{sessionId:session.session_id,type,eventTime:new Date().toISOString(),...extra}); }
function notice(message, error=false) { clearTimeout(noticeTimer); $('#noticeText').textContent=message; $('#notice').classList.toggle('error',error); $('#notice').hidden=!message; if(message&&!error) noticeTimer=setTimeout(()=>$('#notice').hidden=true,5000); }
$('#closeNotice').addEventListener('click',()=>notice(''));
function screen(id) { for(const name of ['auth','setup','app','boot']) $(`#${name}`).hidden=name!==id; refreshVisibility(); }
function sourceName(id) { return config?.sources?.find(x=>x.id===id)?.name || ({local:'演示内容',wikipedia:'维基百科',hackernews:'Hacker News'})[id] || id; }
function safeURL(raw, image=false) { try { const u=new URL(raw); return (image?u.protocol==='https:':['http:','https:'].includes(u.protocol))&&!u.username&&!u.password?u.href:''; } catch { return ''; } }
function settings() { return { interests:[], sources:[], contentTypes:['text','video'], ...user?.settings }; }
function renderAccount() { const name=user?.displayName||user?.username||''; $('#accountName').textContent=name; $('#avatar').textContent=[...name][0]||''; if(session){$('#exportData').href=`/api/export?sessionId=${encodeURIComponent(session.session_id)}&format=json`;$('#exportDataset').href=`/api/export?sessionId=${encodeURIComponent(session.session_id)}&format=dataset`;} }
async function loadDatasetStatus(retry=false){
 if(!user||!session)return;const owner=user.id,sid=session.session_id;
 try{const data=await api(`/api/dataset/${retry?'retry':'status'}?sessionId=${encodeURIComponent(sid)}`,retry?{}:undefined);if(user?.id!==owner||session?.session_id!==sid)return;
  const place=data.storage==='sqlite+files'?'本机服务器':'云端服务器',pending=data.captures.pending+data.captures.incomplete;
  $('#datasetStatus').textContent=config?.mode==='sample'?'样例浏览交互保存在本机，可下载为数据集。':`${place}自动保存 · ${data.captures.total} 次在线获取，${data.returned_items} 条返回内容。${data.archive_ready?'私有归档已就绪':pending?`${pending} 次归档待重试或未完成`:'私有归档尚未配置'}。参评系统评测会把本组输入发送到云端计算后端并保存运行归档；正式数据包由你选择保留后导出。`;
  $('#datasetRetry').hidden=!data.captures.pending;
 }catch(error){if(user?.id===owner&&session?.session_id===sid)$('#datasetStatus').textContent=`保存状态读取失败：${error.message}`;}
}
$('#datasetRefresh').addEventListener('click',()=>loadDatasetStatus());
$('#datasetRetry').addEventListener('click',async e=>{const button=e.currentTarget;button.disabled=true;try{await loadDatasetStatus(true);}finally{button.disabled=false;}});
function resetAccount() { notice('');modelProfileRequest++;$('#currentModelProfile').value='';profileDirty=false;advancedInterestsAtLoad=[];modelCallsRequest++;modelCallsSignature='';navigation++;feedScrollY=null;researchView.reset();researchDataView.reset();traceView.leave();generation++; queue?.stop(); queue=null; clearTimeout(adaptiveTimer); adaptivePending=false; agentRunning=false; agentIndex=0; outbound=null; observer?.disconnect(); endObserver?.disconnect(); observations.clear(); dwellEvidence.clear(); feedbackById.clear(); savedById.clear(); user=null;session=null;state=null;collection=null;collectionDirty=false;run=null;blindComparison=null;blindBatch=null;blindAuto=false;blindPreparing=false;blindOutbound=null;restoredFeed=[];clearedFeedIds=[];clearingFeed=false;profileInterestsAtLoad=[];working=false;view='feed';prefetchAllowed=true;retryCount=0;$('#loadStatus').hidden=true;$('#retryFeed').hidden=true; $('#feed').innerHTML=''; $('#agentLog').innerHTML=''; }
function newQueue() { queue?.stop(); queue=new RefreshQueue(task=>task.reason==='command'?runCommand(task):generateFeed(task.command,task.reason,task.commandId), error=>notice(error.message,true)); }
async function enterAccount(data) {
  await flushExposures(); resetAccount(); user=data.user; const info=data.sessionInfo;
  session=info?.session||null;state=info?.state||null;collection=info?.collection_profile||null;run=info?.lastRun||null;restoredFeed=info?.feed_cards||[];clearedFeedIds=info?.cleared_feed_ids||[];config=info?.config||config;
  for(const [k,v] of Object.entries(info?.feedback_by_content||{})) feedbackById.set(k,v);
  for(const [k,v] of Object.entries(info?.saved_by_content||{})) savedById.set(k,v);
  renderAccount();
  if(!session){ prepareSetup();screen('setup');return; }
  startObservers();newQueue();renderFeed();screen('app');await switchView('feed',false);interaction('enter').catch(error=>notice(error.message,true));
  if(user.type!=='agent'&&!restoredFeed.length&&!clearedFeedIds.length&&!run?.slate?.length) queue.fill();
}
$('#identityForm').addEventListener('submit',async e=>{ e.preventDefault();const button=e.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#identityError').hidden=true;
  try { await enterAccount(await api('/api/identity',{username:$('#username').value.trim(),type:$('#identityType').value})); }
  catch(error){$('#identityError').textContent=error.message;$('#identityError').hidden=false;} finally{button.disabled=false;}
});
async function logout(){ if(!user)return; navigation++;researchView.leave();researchDataView.leave();queue?.stop();agentRunning=false;generation++;await flushExposures();try{if(session)await api('/api/leave',{sessionId:session.session_id,reason:'logout'});await api('/api/logout',{});resetAccount();screen('auth');}catch(error){notice(error.message,true);} }
$('#switchAccount').addEventListener('click',logout);$('#setupLogout').addEventListener('click',logout);

function interestHTML(selected){ const known=new Set(Object.values(groups).flat());const other=[...new Set([...extras,...selected])].filter(x=>!known.has(x));const all=Object.entries(groups);if(other.length)all.push(['其他',other]);return all.map(([title,items])=>`<div class="interest-group"><strong>${esc(title)}</strong><div>${items.map(item=>`<label class="interest"><input type="checkbox" value="${esc(item)}"${selected.has(item)?' checked':''}>${esc(item)}</label>`).join('')}</div></div>`).join(''); }
function renderInterests(target,selected){ $(`#${target}`).innerHTML=interestHTML(selected); }
function addInterest(input,selected,target){const value=input.value.trim();if(!value)return;if(selected.size>=60&&!selected.has(value)){notice('最多选择 60 个兴趣。',true);return;}extras=[...new Set([...extras,value])];selected.add(value);if(target==='profileInterests')collectionDirty=true;input.value='';renderInterests(target,selected);}
for(const [target,kind] of [['setupInterests','setup'],['profileInterests','profile']]) $(`#${target}`).addEventListener('change',e=>{if(!e.target.matches('input'))return;const set=kind==='setup'?setupInterests:selectedInterests;if(e.target.checked&&set.size>=60){e.target.checked=false;notice('最多选择 60 个兴趣。',true);return;}e.target.checked?set.add(e.target.value):set.delete(e.target.value);});
$('#addInterest').addEventListener('click',()=>addInterest($('#customInterest'),setupInterests,'setupInterests'));
$('#addProfileInterest').addEventListener('click',()=>addInterest($('#newInterest'),selectedInterests,'profileInterests'));
for(const id of ['customInterest','newInterest']) $(`#${id}`).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$(`#${id==='customInterest'?'addInterest':'addProfileInterest'}`).click();}});
function prepareSetup(){ $('#recordStorage').textContent=config?.storage==='sqlite+files'?'保存在本机':'保存在云端';const agent=user.type==='agent';setupInterests=new Set(settings().interests);extras=[...(config?.interests||[]),...setupInterests];renderInterests('setupInterests',setupInterests);$('#humanSetup').hidden=false;$('#agentSetup').hidden=!agent;$('#generatedProfile').required=agent;$('#skipSetup').hidden=agent;$('#setupTitle').textContent=agent?'创建一个 Agent':'从喜欢的开始';$('#setupIntro').textContent=agent?'给它一个身份，再开始模拟浏览。':'选一些兴趣，或者写下你的想法。也可以先跳过。';$('#consent').checked=false;$('#setupError').hidden=true;$('#generatedProfile').value='';$('#initialProfile').value=''; }
$('#generateProfile').addEventListener('click',async e=>{const button=e.currentTarget;button.disabled=true;button.textContent='正在生成…';try{const data=await api('/api/generate-profile',{prompt:$('#profileRequest').value});$('#generatedProfile').value=data.profile;button.textContent='重新生成';}catch(error){$('#setupError').textContent=error.message;$('#setupError').hidden=false;button.textContent='重新生成';}finally{button.disabled=false;}});
let skipSetup=false;
$('#skipSetup').addEventListener('click',()=>{if(!$('#setupForm').reportValidity())return;skipSetup=true;$('#setupForm').requestSubmit();});
$('#setupForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button[type=submit]');button.disabled=true;$('#setupError').hidden=true;
  try { const skipping=skipSetup;skipSetup=false;const interestList=skipping?[]:[...setupInterests];const persona={public_profile:skipping?'':$('#initialProfile').value.trim(),hidden_profile:!skipping&&user.type==='agent'?$('#generatedProfile').value.trim():'',subset:'general'};if(user.type==='agent'&&!persona.hidden_profile)throw new Error('请先生成或填写隐藏画像。');const owner=user.id;const updated=await api('/api/settings',{settings:{interests:interestList}});if(user?.id!==owner)return;user=updated.user;const info=await api('/api/session',{consent:$('#consent').checked,recordKind:user.type==='agent'?'synthetic':'human',interests:interestList,collectionProfile:persona});if(user?.id!==owner)return;session=info.session;state=info.state;collection=info.collection_profile;run=info.lastRun;config=info.config||config;renderAccount();startObservers();newQueue();renderFeed();screen('app');await switchView('feed',false);interaction('enter').catch(error=>notice(error.message,true));if(user.type!=='agent')queue.fill(); }
  catch(error){$('#setupError').textContent=error.message;$('#setupError').hidden=false;} finally{button.disabled=false;}
});

async function switchView(next,scroll=true){
  if(!user||!session)return;const token=++navigation,sid=session.session_id,owner=user.id,previous=view,research=['rating','blind'].includes(next);if(previous==='feed'&&scroll)feedScrollY=window.scrollY;
  researchView.leave();researchDataView.leave();
  if(research){prefetchAllowed=false;queue?.cancelRetry();if(queue)queue.prefetch=false;clearTimeout(adaptiveTimer);adaptivePending=false;await commandWrites.catch(()=>{});if(agentRunning){agentRunning=false;$('#agentToggle').disabled=true;$('#agentToggle').textContent='正在暂停…';syncAgentToggle();}queue?.stop();}
  await flushExposures();if(token!==navigation||session?.session_id!==sid||user?.id!==owner)return;if(view==='trace'&&next!=='trace')traceView.leave();view=next;const panel=research?'research':next;for(const name of ['feed','profile','sources','trace','blind','research','data']) $(`#${name}View`).hidden=name!==panel;
  $$('[data-view]').forEach(button=>{const active=button.dataset.view===next;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  if(['blind','rating'].includes(previous)&&!research){blindAuto=false;if(queue?.stopped)newQueue();prefetchAllowed=true;}if(research)researchView.enter(next);if(next==='data')researchDataView.enter();if(next==='profile'){renderProfile();loadDatasetStatus();if(config?.mode!=='sample')loadModelCalls();}if(next==='sources')renderSources();if(next==='trace'){syncAgentToggle();traceView.enter(session.session_id,user.type);}if(next==='feed')window.scrollTo({top:feedScrollY??unreadTop(),behavior:'instant'});else if(scroll)window.scrollTo({top:0,behavior:'instant'});refreshVisibility();if(next==='feed'){if(adaptivePending){adaptivePending=false;queue?.changed();}else maybePrefetch();}
}
$$('[data-view]').forEach(button=>button.addEventListener('click',()=>switchView(button.dataset.view).catch(e=>notice(e.message,true))));
function unreadTop(){const cards=$$('#feed .feed-item[data-seen="false"]');return cards.length?Math.max(0,Math.min(...cards.map(card=>card.getBoundingClientRect().top+window.scrollY))-20):Math.max(0,document.documentElement.scrollHeight-window.innerHeight);}
$('#clearFeed').addEventListener('click',async()=>{
 if(clearingFeed||working||!user||user.type!=='human')return;const owner=user.id,sid=session.session_id;clearingFeed=true;$('#clearFeed').disabled=true;queue?.stop();clearTimeout(adaptiveTimer);adaptivePending=false;
 try{await commandWrites.catch(()=>{});await flushExposures();const removedIds=$$('#feed .feed-item').map(el=>el.dataset.content).slice(-300);await interaction('feed_reset',{removedIds});if(user?.id!==owner||session?.session_id!==sid)return;feedRevision++;clearedFeedIds=[...new Set([...clearedFeedIds,...removedIds])].slice(-300);restoredFeed=[];run=null;resetCommandResult();for(const el of observations.keys())observer?.unobserve(el);observations.clear();$('#feed').innerHTML='<div class="feed-column"></div><div class="feed-column"></div>';feedScrollY=0;window.scrollTo({top:0,behavior:'instant'});prefetchAllowed=true;retryCount=0;newQueue();if(config?.mode!=='sample')queue.fill();}catch(error){if(user?.id===owner){newQueue();notice(error.message,true);}}finally{clearingFeed=false;$('#clearFeed').disabled=working;}
});
$('#jumpUnread').addEventListener('click',()=>{window.scrollTo({top:unreadTop(),behavior:'instant'});feedScrollY=window.scrollY;maybePrefetch();});
for(const event of ['input','change'])$('#collectionProfileForm').addEventListener(event,()=>{collectionDirty=true;});
$('#collectionProfileForm').addEventListener('submit',async e=>{
 e.preventDefault();const button=e.currentTarget.querySelector('button[type="submit"]');button.disabled=true;const owner=user.id,sid=session.session_id;
 try{const result=await api('/api/collection-profile',{sessionId:sid,version:state.version,expectedProfileId:collection?.profile_id||null,public_profile:$('#publicProfileEditor').value,hidden_profile:user.type==='agent'?$('#hiddenProfileEditor').value:collection?.hidden_profile||'',subset:user.type==='agent'?collection?.subset||'general':'general',interests:[...selectedInterests],expectedInterests:profileInterestsAtLoad});
  if(user?.id!==owner||session?.session_id!==sid)return;collection=result.collection_profile;state=result.state;user=result.user;collectionDirty=false;renderProfile();notice('画像已保存。');scheduleAdaptive();
 }catch(error){notice(error.message,true);}finally{button.disabled=false;}
});
async function loadModelProfile(){
 if(!user||!session)return;const request=++modelProfileRequest,owner=user.id,sid=session.session_id,field=$('#currentModelProfile');
 field.value='正在读取…';
 try{const result=await api(`/api/state?sessionId=${encodeURIComponent(sid)}`);if(request===modelProfileRequest&&user?.id===owner&&session?.session_id===sid&&view==='profile')field.value=JSON.stringify(result.model_profile,null,2);}
 catch(error){if(request===modelProfileRequest&&user?.id===owner&&session?.session_id===sid&&view==='profile')field.value=`画像暂时无法读取：${error.message}`;}
}
async function loadModelCalls(){
  if(!session||!user)return;const serial=++modelCallsRequest,sid=session.session_id,owner=user.id;
  try{
    const {calls}=await api(`/api/model-calls?sessionId=${encodeURIComponent(sid)}`);if(serial!==modelCallsRequest||session?.session_id!==sid||user?.id!==owner||view!=='profile')return;
    const phases=[['unified','决策'],['plan','规划'],['rank','排序'],['simulation','模拟用户']].filter(([key])=>calls[key]);
    $('#modelCallsStatus').textContent=phases.length?'':'还没有模型调用记录。开始生成内容后会在这里显示。';
    const signature=JSON.stringify(calls);if(signature===modelCallsSignature)return;modelCallsSignature=signature;
    const previous=new Map([...document.querySelectorAll('#modelCalls details[data-phase]')].map(el=>[el.dataset.phase,{open:el.open,input:el.querySelector('details')?.open}]));
    $('#modelCalls').innerHTML=phases.map(([key,label])=>{const call=calls[key],old=previous.get(key),when=Number.isFinite(Date.parse(call.at))?new Date(call.at).toLocaleString('zh-CN',{hour12:false}):'时间未知',status=call.status==='failed'?' · 未完成':call.status==='pending'?' · 进行中':'';return `<details class="model-call" data-phase="${key}"${old?.open?' open':''}><summary><strong>${ui.down}<span>最近${label}</span></strong><span>${esc(when+status)}</span></summary><div class="model-call-body"><h3>系统提示词</h3><pre class="model-system" tabindex="0"></pre><details class="model-input"${old?.input?' open':''}><summary>本次实际输入</summary><pre tabindex="0"></pre></details></div></details>`;}).join('');
    for(const [key] of phases){const call=calls[key],root=document.querySelector(`#modelCalls [data-phase="${key}"]`);root.querySelector('.model-system').textContent=call.messages.find(m=>m.role==='system')?.content||'未记录';const content=call.messages.find(m=>m.role==='user')?.content||'未记录';let formatted=content;try{formatted=JSON.stringify(JSON.parse(content),null,2);}catch{}root.querySelector('.model-input pre').textContent=formatted;}
  }catch(error){if(serial===modelCallsRequest&&view==='profile')$('#modelCallsStatus').textContent=`提示词暂时无法读取：${error.message}`;}
}
$('#profileEditor').addEventListener('input',()=>{profileDirty=true;});
$('#profileForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;try{const draft=parseProfile($('#profileEditor').value),owner=user.id,sid=session.session_id;const result=await api('/api/state',{sessionId:sid,version:draft.version,state:draft,expectedInterests:advancedInterestsAtLoad});if(user?.id!==owner||session?.session_id!==sid)return;state=result.state;user=result.user;profileDirty=false;renderProfile();notice('画像已保存。');scheduleAdaptive();}catch(error){notice(error.message,true);}finally{button.disabled=false;}});
function renderProfile(){
 loadModelProfile();
 if(!profileDirty){advancedInterestsAtLoad=[...settings().interests];$('#profileEditor').value=formatProfile(state,advancedInterestsAtLoad);}
 const agent=user?.type==='agent';$('#agentProfileFields').hidden=!agent;$('#hiddenProfileEditor').required=agent;
 if(collectionDirty)return;
 $('#publicProfileEditor').value=state?.profile||'';$('#hiddenProfileEditor').value=agent?collection?.hidden_profile||'':'';
 profileInterestsAtLoad=[...settings().interests];selectedInterests=new Set(profileInterestsAtLoad);extras=[...(config?.interests||[]),...selectedInterests];renderInterests('profileInterests',selectedInterests);
 $('#profileInterestSummary').textContent=selectedInterests.size?`兴趣标签 · 已选 ${selectedInterests.size} 项`:'兴趣标签 · 可选';
}
function renderSources(){const selected=settings().sources;$('#sourceOptions').innerHTML=(config?.sources||[]).map(s=>{const disabled=!s.configured||s.allowed===false;const checked=!disabled&&(!selected.length||selected.includes(s.id));const status=disabled?'未配置':s.status==='failed'?'暂时不可用':s.status==='partial'?'部分可用':'';return `<label class="source-option${disabled?' unavailable':''}"><input type="checkbox" name="source" value="${esc(s.id)}"${checked?' checked':''}${disabled?' disabled':''}>${sourceIcon(s.id)}<span class="source-label">${esc(s.name)}</span><small>${esc(status)}</small></label>`;}).join('');}
$('#sourcesForm').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button[type=submit]');button.disabled=true;try{const available=$$('#sourceOptions input:not(:disabled)'), sources=available.filter(x=>x.checked).map(x=>x.value);if(!sources.length)throw new Error('请至少保留一个内容来源。');const result=await api('/api/settings',{settings:{sources:sources.length===available.length?[]:sources}});user=result.user;notice('来源已保存。');scheduleAdaptive();}catch(error){notice(error.message,true);}finally{button.disabled=false;}});

function eventBase(el){return {sessionId:el.dataset.session,track:'feed',referenceId:el.dataset.reference,contentId:el.dataset.content,position:Number(el.dataset.position)};}
function endExposure(el,o){if(o.timer){clearTimeout(o.timer);o.timer=null;}if(!o.active)return Promise.resolve();const current=o.active;o.active=null;const duration=Math.min(60000,Math.round(performance.now()-current.start));const promise=current.promise.then(()=>api('/api/event',{...eventBase(el),type:'exposure',exposureId:current.id,phase:'end',visibleMs:duration,...(current.interaction?{visibilityRule:'interaction'}:{}),eventTime:new Date().toISOString()})).then(()=>{if(duration>=3000&&!dwellEvidence.has(el.dataset.content)){dwellEvidence.add(el.dataset.content);if(dwellEvidence.size%3===0)scheduleAdaptive();}}).catch(error=>{if(user)notice(`阅读记录未保存：${error.message}`,true);});pendingWrites.add(promise);promise.finally(()=>pendingWrites.delete(promise));return promise;}
function updateExposure(el,o){const visible=user&&session&&view==='feed'&&!$('#app').hidden&&o.ratio>=.5&&document.visibilityState==='visible'&&document.hasFocus();if(!visible){endExposure(el,o);return;}if(o.active||o.timer)return;const start=performance.now(),eventTime=new Date().toISOString();o.timer=setTimeout(()=>{o.timer=null;if(!user||!session||view!=='feed'||o.ratio<.5||document.visibilityState!=='visible'||!document.hasFocus())return;const active={id:crypto.randomUUID(),start};active.promise=api('/api/event',{...eventBase(el),type:'exposure',exposureId:active.id,phase:'start',visibleMs:0,eventTime});active.promise.catch(error=>{if(user)notice(`阅读记录未保存：${error.message}`,true);});o.active=active;},1000);}
function interactionExposure(el){const o=observations.get(el);if(!o)return null;if(o.active)return o.active;if(o.timer){clearTimeout(o.timer);o.timer=null;}const active={id:crypto.randomUUID(),start:performance.now(),interaction:true};active.promise=api('/api/event',{...eventBase(el),type:'exposure',exposureId:active.id,phase:'start',visibleMs:0,visibilityRule:'interaction',eventTime:new Date().toISOString()});o.active=active;return active;}
function refreshVisibility(){for(const [el,o] of observations)updateExposure(el,o);}
function flushExposures(){return Promise.allSettled([...observations].map(([el,o])=>endExposure(el,o)).concat([...pendingWrites]));}
function startObservers(){observer?.disconnect();endObserver?.disconnect();observations.clear();observer=new IntersectionObserver(entries=>{for(const entry of entries){const o=observations.get(entry.target);if(!o)continue;o.ratio=entry.intersectionRatio;if(entry.isIntersecting&&document.visibilityState==='visible'&&document.hasFocus())entry.target.dataset.seen='true';updateExposure(entry.target,o);}},{threshold:[0,.5,1],rootMargin:window.matchMedia('(max-width:550px)').matches?'0px 0px -145px 0px':'0px 0px -90px 0px'});endObserver=new IntersectionObserver(entries=>{if(entries.some(x=>x.isIntersecting))maybePrefetch();},{rootMargin:'1500px'});endObserver.observe($('#feedEnd'));}
function observeCard(el){observations.set(el,{ratio:0,active:null,timer:null});observer?.observe(el);}
function scheduleAdaptive(){if(!queue||user?.type==='agent')return;queue.cancelRetry();prefetchAllowed=true;adaptivePending=true;clearTimeout(adaptiveTimer);adaptiveTimer=setTimeout(()=>{if(view==='feed'&&queue){adaptivePending=false;queue.changed();}},2500);}
function scheduleRetry(){if(config?.mode==='sample'||!queue||user?.type!=='human')return;const delay=Math.min(60000,8000*2**Math.min(retryCount++,3));queue.retry(delay,()=>view==='feed'&&document.visibilityState==='visible');}
function maybePrefetch(){if(config?.mode==='sample'||!queue||!user||user.type==='agent'||view!=='feed'||!run?.slate?.length||!prefetchAllowed||working)return;if($('#feedEnd').getBoundingClientRect().top<window.innerHeight+1500)queue.fill();}
function sourceLink(item){const url=safeURL(item.url);return url?`href="${esc(url)}" target="_blank" rel="noopener noreferrer"`:'aria-disabled="true"';}
function card(item,index,reference,seen=false){const link=sourceLink(item),image=safeURL(item.image_url,true),type=item.modality||'text', selected=feedbackById.get(item.id);return `<article class="feed-item ${image?'media-card':'text-card'}" data-session="${esc(session.session_id)}" data-reference="${esc(reference)}" data-content="${esc(item.id)}" data-position="${index+1}" data-seen="${seen}">${image?`<a class="media-link" ${link} aria-label="${esc(item.title)}"><img src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">${type==='video'?`<span class="play-mark">${icon('play')} 视频${item.duration?' · '+esc(item.duration):''}</span>`:''}</a>`:''}<div class="card-body"><div class="card-meta"><span class="card-source">${sourceIcon(item.source)}<span>${esc(sourceName(item.source))}</span></span></div><h2 class="card-title"><a ${link}>${esc(item.title)}</a></h2>${item.summary?`<p class="card-summary">${esc(plainSummary(item.summary,item.source))}</p>`:''}<div class="card-footer"><div class="card-actions"><button type="button" data-action="like" aria-label="喜欢" title="喜欢" aria-pressed="${selected==='like'}" class="${selected==='like'?'selected':''}">${icon('like')}</button><button type="button" data-action="dislike" aria-label="不感兴趣" title="不感兴趣" aria-pressed="${selected==='dislike'}" class="${selected==='dislike'?'selected':''}">${icon('dislike')}</button><button type="button" data-action="save" aria-label="收藏" title="收藏" aria-pressed="${Boolean(savedById.get(item.id))}" class="${savedById.get(item.id)?'selected':''}">${icon('save')}</button><button type="button" data-action="comment" aria-label="评论" title="评论">${icon('comment')}</button><a class="external-link" ${link} aria-label="打开原文" title="打开原文">${icon('external')}</a></div></div><form class="comment-form" hidden><textarea aria-label="评论内容" maxlength="1000" placeholder="说说你的想法" required></textarea><button type="submit">发送</button></form></div></article>`;}
function appendItems(slate,reference,prioritize=false,positions=null,seenFlags=null){if(!$('#feed .feed-column'))$('#feed').innerHTML='<div class="feed-column"></div><div class="feed-column"></div>';const existing=new Set($$('#feed .feed-item').map(x=>x.dataset.content));const fresh=slate.map((item,index)=>({item,index:positions?.[index]??index,seen:seenFlags?.[index]})).filter(x=>!existing.has(x.item.id));const columns=$$('#feed .feed-column');for(const {item,index,seen} of fresh){let target;if(prioritize){target=columns[chooseColumn(columns,true)];const anchor=target.querySelector('.feed-item[data-seen="false"]');if(anchor)anchor.insertAdjacentHTML('beforebegin',card(item,index,reference,seen));else target.insertAdjacentHTML('beforeend',card(item,index,reference,seen));}else{target=columns[chooseColumn(columns)];target.insertAdjacentHTML('beforeend',card(item,index,reference,seen));}}
  for(const el of $$('#feed .feed-item'))if(!observations.has(el))observeCard(el);return fresh.length;}
function renderFeed(){
  $('#command').value='';
  resetDraft();
  resetCommandResult();
  const agent=user?.type==='agent';$('#clearFeed').hidden=agent;$('#agentControls').hidden=!agent;$('#humanFeed').hidden=agent;$('#commandForm').hidden=agent;$('#agentToggle').textContent='开始浏览';$('#feed').innerHTML='<div class="feed-column"></div><div class="feed-column"></div>';if(!agent&&restoredFeed.length){for(const card of restoredFeed)appendItems([card.item],card.reference_id,false,[card.position-1],[card.seen]);}else if(!agent&&run?.slate?.length)appendItems(run.slate,run.id);}
function untouchedCard(el){const rect=el.getBoundingClientRect();return el.dataset.seen!=='true' && !(rect.bottom>0 && rect.top<window.innerHeight);}
function pendingCards(){return $$('#feed .feed-item').filter(untouchedCard).map(el=>({referenceId:el.dataset.reference,contentId:el.dataset.content,position:Number(el.dataset.position)})).slice(0,100);}
function replacePending(slate,reference){const current=$$('#feed .feed-item');const seen=new Set(current.filter(el=>!untouchedCard(el)).map(el=>el.dataset.content));if(!slate.some(item=>!seen.has(item.id)))return 0;for(const el of current.filter(untouchedCard)){const o=observations.get(el);if(o)endExposure(el,o);observer?.unobserve(el);observations.delete(el);el.remove();}return appendItems(slate,reference,true);}
function setWorking(value,label=''){working=value;$('#loadStatus').hidden=!value;if(label)$('#loadStatus').textContent=label;$('#feed').setAttribute('aria-busy',String(value));$('#clearFeed').disabled=value||clearingFeed;}
async function requestFeed(body,signal){for(let attempt=0;;attempt++){try{return await api('/api/run',body,{signal});}catch(error){if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error.status!==409||!error.message.includes('已有操作正在进行')||attempt>=8)throw error;await new Promise(resolve=>setTimeout(resolve,250));}}}
function deliverFeed(next,adjusting){
  const before=new Set($$('#feed .feed-item').map(el=>el.dataset.content));const count=adjusting?replacePending(next.slate,next.id):appendItems(next.slate,next.id);const cards=$$('#feed .feed-item'),after=new Set(cards.map(el=>el.dataset.content));
  const visible=cards.filter(el=>{const r=el.getBoundingClientRect();return r.height>0&&Math.max(0,Math.min(r.bottom,window.innerHeight)-Math.max(r.top,0))/r.height>=.5;});
  interaction('feed_update',{referenceId:next.id,delivery:adjusting?'replace_pending':'append',addedIds:[...after].filter(id=>!before.has(id)),removedIds:[...before].filter(id=>!after.has(id)),visibleIds:visible.map(el=>el.dataset.content).slice(-300),pendingIds:cards.filter(untouchedCard).map(el=>el.dataset.content).slice(0,300),visibleCards:visible.slice(-300).map(el=>({referenceId:el.dataset.reference,contentId:el.dataset.content,position:Number(el.dataset.position)})),pendingCards:cards.filter(untouchedCard).slice(0,300).map(el=>({referenceId:el.dataset.reference,contentId:el.dataset.content,position:Number(el.dataset.position)}))}).catch(error=>notice(`信息流记录未保存：${error.message}`,true));
  return count;
}
async function generateFeed(command='',reason='prefetch',commandId=null){
  if(!user||!session)return;if(user.type==='human'&&!$('#feed .feed-column'))$('#feed').innerHTML='<div class="feed-column"></div><div class="feed-column"></div>';const token=generation,revision=feedRevision,sid=session.session_id,owner=user.id;setWorking(true,command?'正在调整推荐…':'正在寻找新内容…');
  const adjusting=user.type!=='agent'&&(reason==='command'||reason==='feedback');let closed=false,polling=false,partialShown=false,lastPartial=null;const controller=new AbortController();
  const timer=user.type==='agent'?null:setInterval(async()=>{if(closed||polling)return;polling=true;try{const progress=await api(`/api/progress?sessionId=${encodeURIComponent(sid)}`);if(closed||token!==generation||revision!==feedRevision||user?.id!==owner||session?.session_id!==sid||queue?.commands.length||queue?.feedback||adaptivePending)return;const partial=progress.early_run;if(partial&&partial.id!==lastPartial){lastPartial=partial.id;partialShown=deliverFeed(partial,adjusting)>0||partialShown;}}catch{}finally{polling=false;}},400);
  try{const renderedIds=user.type==='agent'?[]:[...new Set([...(config?.mode==='sample'?[]:clearedFeedIds),...$$('#feed .feed-item').filter(el=>!adjusting||!untouchedCard(el)).map(el=>el.dataset.content)])].slice(-300);const result=await requestFeed({sessionId:sid,command,trigger:reason,...(commandId?{commandId}:{}),...(adjusting?{pending:pendingCards()}: {}),...(renderedIds.length?{renderedIds}: {})},controller.signal);closed=true;if(token!==generation||revision!==feedRevision||user?.id!==owner||session?.session_id!==sid)return;run=result.run;state=result.state;if(view==='profile'){renderProfile();if(config?.mode!=='sample')loadModelCalls();}if(user.type!=='agent'){const count=deliverFeed(run,adjusting);prefetchAllowed=count>0||partialShown;$('#retryFeed').hidden=config?.mode==='sample'||count>0||partialShown;if(count||partialShown){retryCount=0;queue?.cancelRetry();}else{scheduleRetry();if(command)notice(config?.mode==='sample'?'已经记下，本轮没有新的样例内容。':'已经记下，暂时没有新内容，将自动重试。');}}if(command&&run.response){notice(run.response);interaction('response',{text:run.response,referenceId:run.id}).catch(error=>notice(error.message,true));}}
  catch(error){if(token!==generation||revision!==feedRevision||error.name==='AbortError')return;if(error.message==='已收到新的反馈，正在更新推荐'){prefetchAllowed=true;return;}prefetchAllowed=false;$('#retryFeed').hidden=false;$('#retryFeed').textContent=error.message.includes('HTTP 401')?'配置修正后重试':'手动重试（将自动重试）';const hasContent=$$('#feed .feed-item').length>0;if(!hasContent)$('#feed').innerHTML=`<div class="empty"><h2>${error.message.includes('HTTP 401')?'推荐暂不可用':'暂时没有找到内容'}</h2><p>${esc(error.message)}${error.message.includes('HTTP 401')?'。':'，将自动重试。'}</p></div>`;if(user?.type==='human'&&!error.message.includes('HTTP 401'))scheduleRetry();if(reason!=='prefetch'||!hasContent||error.message.includes('模型接口'))notice(error.message,true);if(reason!=='prefetch')throw error;}
  finally{closed=true;if(timer)clearInterval(timer);if(token===generation&&revision===feedRevision){setWorking(false);if(reason!=='agent')setTimeout(maybePrefetch,100);}}
}
$('#retryFeed').addEventListener('click',()=>{queue?.cancelRetry();prefetchAllowed=true;$('#retryFeed').hidden=true;if(!$('#feed .feed-column'))$('#feed').innerHTML='<div class="feed-column"></div><div class="feed-column"></div>';queue?.fill();});
const commandInput = $('#command');
let originalDraft = null, latestCommandId = null, addedCards = new Set();
function resetDraft() {
  originalDraft = null;
  $('#undoDraft').hidden = true;
  $('#draftHint').textContent = '点选后可编辑，发送后才会请求调整。恢复不会回滚画像。';
  for (const button of $$('[data-draft]')) button.classList.remove('selected');
}
for (const button of $$('[data-draft]')) button.addEventListener('click', () => {
  const draft = commandDraft(button.dataset.draft, {
    sample: config.mode === 'sample', interests: settings().interests, snapshot: run?.input_snapshot
  });
  originalDraft ??= commandInput.value;
  commandInput.value = draft.text;
  $('#undoDraft').hidden = false;
  $('#draftHint').textContent = '尚未发送。' + draft.hint;
  for (const option of $$('[data-draft]')) option.classList.toggle('selected', option === button);
  commandInput.focus({ preventScroll: true });
  if (draft.topic) {
    const start = draft.text.indexOf(draft.topic);
    commandInput.setSelectionRange(start, start + draft.topic.length);
  }
});
$('#undoDraft').addEventListener('click', () => {
  commandInput.value = originalDraft;
  resetDraft();
  commandInput.focus({ preventScroll: true });
});
commandInput.addEventListener('input', () => {
  if (originalDraft !== null) resetDraft();
});

function resetCommandResult() {
  latestCommandId = null;
  addedCards.clear();
  $('#commandResult').hidden = true;
  $('#jumpAdded').hidden = true;
  $('#sentCommand').textContent = $('#feedChange').textContent = '';
}
const renderedCardIds = () => new Set($$('#feed .feed-item').map(el => el.dataset.content));
async function runCommand({ command, reason, commandId }) {
  const active = session, before = renderedCardIds();
  resetCommandResult();
  latestCommandId = commandId;
  $('#commandResult').hidden = false;
  $('#sentCommand').textContent = `已发送「${command}」`;
  $('#feedChange').textContent = '正在等待推荐结果…';
  try {
    await generateFeed(command, reason, commandId);
  } finally {
    if (session === active && latestCommandId === commandId) {
      if (commandId && run?.input_snapshot?.command_event_id === commandId) {
        const change = feedChange(before, renderedCardIds(), run.slate);
        addedCards = change.added;
        $('#jumpAdded').hidden = !addedCards.size;
        $('#feedChange').textContent = change.summary;
        if (view === 'feed' && $('#commandResult').getBoundingClientRect().bottom < 0 && !run.response) notice(change.summary);
      } else {
        $('#feedChange').textContent = '已记录指令，未确认本轮结果。';
      }
    }
  }
}
$('#jumpAdded').addEventListener('click', () => {
  const first = $$('#feed .feed-item').find(el => addedCards.has(el.dataset.content));
  if (!first) return notice('这批新增内容已不在信息流中，可查看浏览轨迹。');
  first.scrollIntoView({ block: 'center' });
  first.querySelector('.card-title a').focus({ preventScroll: true });
});
$('#commandForm').addEventListener('submit', e => {
  e.preventDefault();
  const value = commandInput.value.trim();
  if (!value || !queue || queue.stopped) return;
  commandInput.value = '';
  resetDraft();
  const active = session, sid = session.session_id, eventTime = new Date().toISOString();
  commandWrites = commandWrites.catch(() => {}).then(async () => {
    if (session !== active) return;
    const saved = await api('/api/interaction', { sessionId: sid, type: 'command', text: value, eventTime });
    if (session !== active) return;
    queue.cancelRetry();
    prefetchAllowed = true;
    feedRevision++;
    queue.command(value, saved.id);
  }).catch(error => {
    if (session !== active) return;
    if (!commandInput.value) commandInput.value = value;
    notice(`指令未保存：${error.message}`, true);
  });
});
async function feedback(el,value,text=''){const owner=user.id,o=observations.get(el);if(o)updateExposure(el,o);const exposure=interactionExposure(el);if(exposure)await exposure.promise;await api('/api/event',{...eventBase(el),type:'feedback',exposureId:exposure?.id||null,value,text,eventTime:new Date().toISOString()});if(user?.id!==owner)return false;feedRevision++;scheduleAdaptive();return true;}
$('#feed').addEventListener('error',e=>{if(e.target instanceof HTMLImageElement){const link=e.target.closest('.media-link');if(link){link.hidden=true;link.closest('.feed-item').classList.add('text-card');}}},true);
$('#feed').addEventListener('click',async e=>{const link=e.target.closest('.feed-item a[href]');if(link){const el=link.closest('.feed-item'),o=observations.get(el);if(o)updateExposure(el,o);const exposure=interactionExposure(el),base=eventBase(el),eventTime=new Date().toISOString();const opened=(exposure?.promise||Promise.resolve()).then(()=>api('/api/event',{...base,type:'open',exposureId:exposure?.id||null,eventTime}));outbound={...base,exposureId:exposure?.id||null,opened,left:false};opened.catch(error=>notice(error.message,true));return;}const button=e.target.closest('[data-action]');if(!button)return;const el=button.closest('.feed-item'),action=button.dataset.action;if(action==='comment'){const form=el.querySelector('.comment-form');form.hidden=!form.hidden;if(!form.hidden)form.querySelector('textarea[aria-label]').focus();return;}button.disabled=true;try{if(action==='save'){const next=!savedById.get(el.dataset.content);if(!await feedback(el,next?'save':'unsave'))return;savedById.set(el.dataset.content,next);button.classList.toggle('selected',next);button.setAttribute('aria-pressed',String(next));}else{if(!await feedback(el,action))return;feedbackById.set(el.dataset.content,action);el.querySelectorAll('[data-action=like],[data-action=dislike]').forEach(b=>{const selected=b===button;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});}}catch(error){notice(error.message,true);}finally{button.disabled=false;}});
$('#feed').addEventListener('submit',async e=>{const form=e.target.closest('.comment-form');if(!form)return;e.preventDefault();const text=form.querySelector('textarea[aria-label]').value.trim(),button=form.querySelector('button');if(!text)return;button.disabled=true;try{if(await feedback(form.closest('.feed-item'),'comment',text)){form.reset();form.hidden=true;notice('评论已保存。');}}catch(error){notice(error.message,true);}finally{button.disabled=false;}});
function markLeft(){if(outbound)outbound.left=true;if(blindOutbound)blindOutbound.left=true;refreshVisibility();}
function markReturned(){refreshVisibility();if(blindOutbound?.left&&user&&blindOutbound.event.sessionId===session?.session_id&&document.visibilityState==='visible'&&document.hasFocus()){const {opened,event}=blindOutbound;blindOutbound=null;opened.then(()=>api('/api/event',{...event,type:'return',eventTime:new Date().toISOString()})).catch(error=>notice(`盲选返回记录未保存：${error.message}`,true));}if(!outbound||!outbound.left||!user||outbound.sessionId!==session?.session_id||document.visibilityState!=='visible'||!document.hasFocus())return;const {opened,left,...event}=outbound;outbound=null;const eventTime=new Date().toISOString();opened.then(()=>api('/api/event',{...event,type:'return',eventTime})).catch(error=>notice(error.message,true));}
window.addEventListener('scroll',()=>{if(!user||!session||view!=='feed'||user.type==='agent'||Date.now()-lastScrollAt<1500)return;lastScrollAt=Date.now();interaction('scroll',{scrollY:Math.max(0,Math.round(window.scrollY))}).catch(error=>notice(error.message,true));},{passive:true});
window.addEventListener('blur',markLeft);window.addEventListener('focus',markReturned);document.addEventListener('visibilitychange',()=>document.visibilityState==='hidden'?markLeft():markReturned());window.addEventListener('pagehide',()=>{flushExposures();if(user&&session)api('/api/leave',{sessionId:session.session_id,reason:'page_exit'}).catch(()=>{});});
setInterval(()=>{if(user&&session){flushExposures();refreshVisibility();}},15000);

function blindCard(item,side,same=false){if(!item)return `<article class="blind-card unavailable"><span class="blind-card-label">内容 ${side}</span><p>这一侧暂时没有内容</p></article>`;const image=safeURL(item.image_url,true),link=sourceLink(item);return `<article class="blind-card"><span class="blind-card-label">${same?'共同推荐':`内容 ${side}`}</span>${image?`<a class="blind-image" ${link} data-blind-side="${side}" aria-label="打开${esc(item.title)}"><img src="${esc(image)}" alt="" referrerpolicy="no-referrer">${item.modality==='video'?`<span class="play-mark">${icon('play')} 视频</span>`:''}</a>`:''}<div class="blind-card-body"><h2><a ${link} data-blind-side="${side}">${esc(item.title)}</a></h2>${item.summary?`<p>${esc(plainSummary(item.summary,item.source))}</p>`:''}<span class="card-source">${sourceIcon(item.source)}<span>${esc(sourceName(item.source))}</span></span></div></article>`;}
async function showBlind(comparison){
  blindComparison=comparison;const sid=session.session_id,owner=user.id;$('#blindIntro').hidden=true;$('#blindDone').hidden=true;$('#blindLoading').hidden=false;$('#blindRound').hidden=true;
  await api('/api/blind/present',{sessionId:sid,comparisonId:comparison.id,eventTime:new Date().toISOString()});
  if(view!=='blind'||session?.session_id!==sid||user?.id!==owner||blindComparison?.id!==comparison.id)return;
  $('#blindCards').classList.toggle('same',comparison.same_content);$('#blindCards').innerHTML=blindCard(comparison.cards.A,'A',comparison.same_content)+(comparison.same_content?'':blindCard(comparison.cards.B,'B'));
  $('#blindRoundNote').textContent=comparison.unavailable?'有一侧暂时没有取得内容，这一题只能记录为无法判断。':comparison.same_content?'两种方法推荐了同一条内容。': '隐藏推荐方法，凭你的兴趣选择。';
  for(const button of $$('[data-blind-choice]')){const choice=button.dataset.blindChoice;button.hidden=comparison.unavailable?choice!=='insufficient':comparison.same_content?['A','B'].includes(choice):false;if(choice==='tie')button.textContent=comparison.same_content?'想看':'两条都想看';if(choice==='neither')button.textContent=comparison.same_content?'不想看':'两条都不想看';}
  if(comparison.batch_id)blindBatch={id:comparison.batch_id,total:comparison.total,completed:comparison.question-1};updateBlindProgress();
  $('#blindChoices').hidden=user.type==='agent';$('#blindAgentChoice').hidden=user.type!=='agent';$('#blindSimulate').textContent=comparison.unavailable?'记录无法判断':'让 Agent 选择';$('#blindLoading').hidden=true;$('#blindRound').hidden=false;
  if(user.type==='agent'&&blindAuto)setTimeout(()=>{if(view==='blind'&&blindAuto&&blindComparison?.id===comparison.id)$('#blindSimulate').click();},500);
}
function updateBlindProgress(){
  const current=blindComparison?.question || Math.min((blindBatch?.completed || 0)+1,blindBatch?.total || 5);
  $('#blindProgress').textContent=blindBatch?.completed>=blindBatch?.total?'本组已完成':blindBatch?`第 ${current} / ${blindBatch.total} 题`:'';
  $('#blindAutoToggle').hidden=user.type!=='agent'||(!blindBatch&&!blindPreparing)||!!blindBatch&&blindBatch.completed>=blindBatch.total;
  $('#blindAutoToggle').textContent=blindAuto?'暂停自动作答':'继续自动作答';
}
async function loadBlind(){
  blindAuto=false;blindComparison=null;blindBatch=null;$('#blindIntro').hidden=true;$('#blindRound').hidden=true;$('#blindDone').hidden=true;$('#blindLoading').hidden=false;const sid=session.session_id,owner=user.id;
  try{const data=await api(`/api/blind/current?sessionId=${encodeURIComponent(sid)}`);if(view!=='blind'||session?.session_id!==sid||user?.id!==owner)return;blindBatch=data.batch;updateBlindProgress();if(data.comparison)await showBlind(data.comparison);else{$('#blindLoading').hidden=true;$('#blindIntro').hidden=false;$('#blindIntroText').textContent=blindBatch&&blindBatch.completed<blindBatch.total?`本组已完成 ${blindBatch.completed} / ${blindBatch.total} 题，可以继续作答。`:'每组 5 题，根据此前的浏览经历准备推荐，隐藏推荐方法。选择会单独记录。';$('#blindStart').innerHTML=`${blindBatch&&blindBatch.completed<blindBatch.total?'继续盲选':'开始盲选'} ${icon('arrow')}`;}}
  catch(error){if(view==='blind'){blindComparison=null;$('#blindLoading').hidden=true;$('#blindIntro').hidden=false;notice(`盲选暂时无法打开：${error.message}`,true);}}
}
async function startBlind(){
  if(blindPreparing||!session||!user)return;if(blindBatch?.completed>=blindBatch?.total)blindBatch=null;blindPreparing=true;updateBlindProgress();const sid=session.session_id,owner=user.id;$('#blindIntro').hidden=true;$('#blindDone').hidden=true;$('#blindRound').hidden=true;$('#blindLoading').hidden=false;
  try{
    while((queue?.running||$('#agentToggle').disabled)&&session?.session_id===sid&&user?.id===owner)await new Promise(resolve=>setTimeout(resolve,250));
    if(session?.session_id!==sid||user?.id!==owner||view!=='blind')return;queue?.stop();
    if(!blindComparison){const renderedIds=$$('#feed .feed-item').filter(el=>el.dataset.seen==='true').map(el=>el.dataset.content).slice(-300);const data=await api('/api/blind/round',{sessionId:sid,renderedIds,pending:pendingCards()});if(session?.session_id!==sid||user?.id!==owner||view!=='blind')return;blindComparison=data.comparison;}
    await showBlind(blindComparison);
  }catch(error){blindAuto=false;updateBlindProgress();if(view==='blind'&&session?.session_id===sid){$('#blindLoading').hidden=true;$('#blindIntro').hidden=false;$('#blindStart').textContent=blindComparison?'重试显示':'重新尝试';notice(`盲选未完成：${error.message}`,true);}}
  finally{blindPreparing=false;updateBlindProgress();}
}
function blindChoiceText(choice,same=false){return ({A:'选择内容 A',B:'选择内容 B',tie:same?'想看共同推荐':'两条都想看',neither:same?'不想看共同推荐':'两条都不想看',insufficient:'无法判断'})[choice] || '已保存';}
function blindDone(choice){
  const comparison=blindComparison;const finished=comparison?.question>=comparison?.total;
  if(comparison?.batch_id)blindBatch={id:comparison.batch_id,total:comparison.total,completed:comparison.question};
  $('#blindRound').hidden=true;$('#blindDoneText').textContent=`${user.type==='agent'&&!(choice==='insufficient'&&comparison?.unavailable)?'Agent ':''}${blindChoiceText(choice,comparison?.same_content)}。`;
  $('#blindDone h2').textContent=finished?'本组盲选已完成':'已记录选择';$('#blindAgain').textContent=finished?'再做一组':'下一题';$('#blindDone').hidden=false;blindComparison=null;
  if(finished)blindAuto=false;updateBlindProgress();
  if(!finished&&(user.type!=='agent'||blindAuto))setTimeout(()=>{if(view==='blind'&&!blindComparison&&(user.type!=='agent'||blindAuto))startBlind();},600);
}
$('#blindStart').addEventListener('click',()=>{blindAuto=user.type==='agent';startBlind();});
$('#blindAgain').addEventListener('click',()=>{blindAuto=user.type==='agent';blindComparison=null;startBlind();});
$('#blindAutoToggle').addEventListener('click',()=>{blindAuto=!blindAuto;updateBlindProgress();if(blindAuto&&!blindPreparing){if(blindComparison)$('#blindSimulate').click();else startBlind();}});
$('#blindChoices').addEventListener('click',async e=>{const button=e.target.closest('[data-blind-choice]');if(!button||!blindComparison)return;const buttons=$$('#blindChoices button'),sid=session.session_id,owner=user.id,cid=blindComparison.id;buttons.forEach(item=>item.disabled=true);try{const result=await api('/api/evaluate',{sessionId:sid,comparisonId:cid,choice:button.dataset.blindChoice,eventTime:new Date().toISOString()});if(result.saved&&session?.session_id===sid&&user?.id===owner&&blindComparison?.id===cid)blindDone(button.dataset.blindChoice);}catch(error){if(session?.session_id===sid)notice(`选择未保存：${error.message}`,true);}finally{buttons.forEach(item=>item.disabled=false);}});
$('#blindAgentSkip').addEventListener('click',async e=>{if(!blindComparison||blindPreparing)return;const button=e.currentTarget,sid=session.session_id,owner=user.id,cid=blindComparison.id;blindPreparing=true;button.disabled=true;try{const result=await api('/api/evaluate',{sessionId:sid,comparisonId:cid,choice:'insufficient',eventTime:new Date().toISOString()});if(result.saved&&session?.session_id===sid&&user?.id===owner&&blindComparison?.id===cid){blindDone('insufficient');$('#blindDoneText').textContent='本题由操作者标记为无法判断。';}}catch(error){if(session?.session_id===sid)notice(`选择未保存：${error.message}`,true);}finally{blindPreparing=false;button.disabled=false;}});
$('#blindSimulate').addEventListener('click',async e=>{if(!blindComparison||blindPreparing)return;blindAuto=true;updateBlindProgress();const button=e.currentTarget,sid=session.session_id,owner=user.id,cid=blindComparison.id;blindPreparing=true;button.disabled=true;button.textContent='Agent 正在选择…';try{const result=await api('/api/blind/simulate',{sessionId:sid,comparisonId:cid});if(session?.session_id===sid&&user?.id===owner&&blindComparison?.id===cid)blindDone(result.choice);}catch(error){blindAuto=false;updateBlindProgress();if(session?.session_id===sid){notice(`模拟选择未完成：${error.message}`,true);button.textContent='重新尝试';}}finally{blindPreparing=false;button.disabled=false;}});
$('#blindCards').addEventListener('click',e=>{const link=e.target.closest('[data-blind-side][href]');if(!link||!blindComparison||!session)return;const side=link.dataset.blindSide,item=blindComparison.cards[side];const event={sessionId:session.session_id,track:'blind',referenceId:blindComparison.id,contentId:item.id,position:1,side};const opened=api('/api/event',{...event,type:'open',eventTime:new Date().toISOString()});blindOutbound={event,opened,left:false};opened.catch(error=>notice(`盲选打开记录未保存：${error.message}`,true));});

function syncAgentToggle(){const source=$('#agentToggle'),button=$('#traceAgentToggle');button.textContent=source.textContent;button.disabled=source.disabled;}
$('#traceAgentToggle').addEventListener('click',()=>$('#agentToggle').click());
$('#agentToggle').addEventListener('click',async e=>{const button=e.currentTarget;if(agentRunning){agentRunning=false;button.disabled=true;button.textContent='正在暂停…';syncAgentToggle();return;}agentRunning=true;button.textContent='暂停';syncAgentToggle();const owner=user.id,sid=session.session_id;const log=text=>{const p=document.createElement('p');p.textContent=text;$('#agentLog').prepend(p);};try{while(agentRunning&&user?.id===owner&&session?.session_id===sid){if(!run||agentIndex>=run.slate.length){const prior=run?.id;await generateFeed('','agent');agentIndex=0;if(!run?.slate.length||run.id===prior)throw new Error('未取得新的内容，已暂停。');}if(!agentRunning)break;const position=agentIndex+1;const result=await api('/api/agent-step',{sessionId:sid,referenceId:run.id,position});if(user?.id!==owner||session?.session_id!==sid)break;agentIndex=position;const names={like:'点赞',dislike:'点踩',save:'收藏',open:'打开'};log(`${result.title}：${result.actions.map(a=>names[a]).join('、')||'略过'}${result.comment?'，评论：'+result.comment:''}`);if(result.command&&agentRunning){const prior=run.id;log(`提出要求：${result.command}`);const saved=await interaction('command',{text:result.command});await generateFeed(result.command,'agent',saved.id);if(run?.id===prior)throw new Error('调整推荐未完成，已暂停。');agentIndex=0;}await new Promise(resolve=>setTimeout(resolve,500));}}catch(error){notice(error.message,true);}finally{agentRunning=false;button.disabled=false;button.textContent='开始浏览';syncAgentToggle();}});
async function boot(){fillIcons();screen('boot');$('#retryBoot').hidden=true;try{config=await api('/api/config');const sample=config.mode==='sample';for(const id of ['sampleModeEntry','sampleDisclosure','sampleModeNote'])$('#'+id).hidden=!sample;$('#modelDisclosure').hidden=sample;$('#modelDiagnostics').hidden=sample;$('#identityType option[value=agent]').disabled=sample;if(sample){$('#identityType').value='human';$('#clearFeed').textContent='清空信息流';$('#retryFeed').textContent='手动重试';}const data=await api('/api/me');if(data.user)await enterAccount(data);else screen('auth');}catch(error){$('#boot p').textContent=`暂时无法连接服务：${error.message}`;$('#retryBoot').hidden=false;}}
$('#retryBoot').addEventListener('click',boot);boot();

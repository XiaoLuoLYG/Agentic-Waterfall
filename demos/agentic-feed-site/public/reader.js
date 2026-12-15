// Public reading UI. No research session or study event is created here.
const shapes = {
  spark:'<path d="M10 2c1 6 3 8 8 9-5 1-7 3-8 9-1-6-3-8-8-9 5-1 7-3 8-9Z"/><path d="m19 14 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>',
  up:'<path d="M12 20V4m-7 7 7-7 7 7"/>',
  save:'<path d="M5 3.5A1.5 1.5 0 0 1 6.5 2h11A1.5 1.5 0 0 1 19 3.5V22l-7-5-7 5Z"/>',
  time:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2.5"/>',
  profile:'<circle cx="12" cy="12" r="10.5"/><circle cx="12" cy="9" r="3.3"/><path d="M5.2 19.8a7.3 6 0 0 1 13.6 0"/>',
  shuffle:'<path d="M3 11a9 9 0 0 1 15-6.3L21 8m0-5v5h-5M21 13a9 9 0 0 1-15 6.3L3 16m0 5v-5h5"/>',
  more:'<path stroke-width="3.6" d="M4 12h.1m7.9 0h.1m7.9 0h.1"/>',
  close:'<path d="m5 5 14 14m0-14L5 19"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  link:'<path d="M5 19 19 5M6 5h13v13"/>',
};

function icon(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shapes[name]+'</svg>';
}
function el(tag,css,text){
  const node=document.createElement(tag);
  if(css)node.className=css;
  if(text)node.textContent=text;
  return node;
}
function button(text,click,css=''){
  const node=el('button',css,text);
  node.type='button';
  node.addEventListener('click',click);
  return node;
}
const handoffKey='waterfall.to-workspace';
export function readDraft(){
  if(!new URLSearchParams(location.search).has('draft'))return '';
  try{
    const pending=JSON.parse(sessionStorage.getItem(handoffKey));
    sessionStorage.removeItem(handoffKey);
    if(pending?.until>Date.now()&&typeof pending.text==='string')return pending.text.slice(0,120);
  }catch{ /* Storage unavailable. The user can still type directly. */ }
  return '';
}

const storageKey='waterfall.reading.v1';
const colors=['#2845db','#ff6809','#9948c1','#05776b','#6651cb','#156e95'];
const sections=['推荐','最新','AI','科学','摄影','设计','艺术'];
const emptyState=()=>({saved:[],recent:[],hidden:[],more:[]});
function remember(array,value){
  return [value,...array.filter(item=>item.id!==value.id)].slice(0,100);
}
function loadReading(){
  try{
    const stored=JSON.parse(localStorage.getItem(storageKey));
    if(stored&&Object.keys(emptyState()).every(k=>Array.isArray(stored[k])&&stored[k].every(x=>x&&typeof x.id==='string')))return stored;
  }catch{ /* Private browsing can disable storage. */ }
  return emptyState();
}
function colorFor(item){
  if(item.id==='basketball')return colors[1];
  if(item.id==='wave')return colors[2];
  if(item.id==='webb')return colors[0];
  return colors[Array.from(item.source).reduce((n,c)=>n+c.charCodeAt(0),0)%colors.length];
}
const ids=items=>items.slice(0,100).map(row=>row.id);
const isSaved=(data,id)=>data.saved.some(item=>item.id===id);
const normalise=url=>{
  try{const u=new URL(url);if(u.protocol==='https:')return u.href;}catch{}
  return '';
};

export function createReader(root,api){
  const $=id=>root.querySelector('#wf-'+id);
  const input=$('form').querySelector('input'),posts=$('posts'),dialog=$('dialog');
  const data=loadReading();
  let view='feed',text='',topic='',cards=[],visible=9,epoch=0,controller,toast,mode,online=false;
  let previousIds=[],batch=0,started=false;
  for(const node of root.querySelectorAll('[data-wf-icon]'))node.innerHTML=icon(node.dataset.wfIcon);
  function message(label){
    clearTimeout(toast);$('toast').textContent=label;$('toast').hidden=false;
    toast=setTimeout(()=>$('toast').hidden=true,2200);
  }
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(data));return true;}
    catch{message('浏览器暂时无法保存，当前页面仍可使用');return false;}
  }
  function target(label,path,external=true){
    const a=el('a','wf-item',label);a.href=path;
    if(external){a.target='_blank';a.rel='noopener noreferrer';}
    a.insertAdjacentHTML('beforeend',icon(external?'link':'arrow'));
    return a;
  }
  function sheet(title,nodes){
    $('dialog-title').textContent=title;
    $('content').replaceChildren(...nodes);
    if(!dialog.open)dialog.showModal();
    $('content').scrollTop=0;
  }
  const action=(label,fn)=>button(label,()=>{dialog.close();fn();},'wf-item');
  function about(){
    sheet('关于 Waterfall',[
      el('p','','发现页从公开文章和作品中，根据你输入的词、收藏与最近阅读挑选内容。点开标题或图片即可阅读原文。'),
      el('p','','推荐在 Waterfall 服务上计算。偏好和阅读记录保存在本机浏览器，排序时提交相关内容编号。主动选择联网搜索时，搜索词会发送到维基百科和 Hacker News。'),
      el('p','','封面使用 NASA、Webb 和大都会艺术博物馆的图像，以及为 Waterfall 制作的 AI 插画。图像署名见卡片菜单。'),
      target('阅读论文','https://arxiv.org/abs/2611.34407'),
      target('数据集与排行榜','https://xiaoluolyg.github.io/agentic-waterfall-dataset/'),
      target('项目代码','https://github.com/XiaoLuoLYG/Agentic-Waterfall')
    ]);
  }
  function profile(){
    sheet('我的 Waterfall',[
      target('进入个人工作台','/?workspace',false),
      el('p','',mode==='llm'?'设置兴趣、使用已配置的推荐模型和内容来源，或参加研究。':'设置兴趣、体验个人信息流和决策轨迹。本机工作台使用样例内容。'),
      action('我的收藏',()=>personal('saved')),
      action('阅读足迹',()=>personal('recent')),
      action('管理阅读偏好',preferences),
      action('关于 Waterfall',about)
    ]);
  }
  function preferences(){
    const nodes=[el('p','','这里的设置保存在当前浏览器。')];
    if(data.more.length)nodes.push(action('清除主动添加的兴趣（'+data.more.length+'）',()=>{data.more=[];persist();go();}));
    if(data.hidden.length)nodes.push(action('恢复隐藏的内容（'+data.hidden.length+'）',()=>{data.hidden=[];persist();go();}));
    if(data.recent.length)nodes.push(button('清空阅读足迹',()=>{
      sheet('清空阅读足迹？',[el('p','','收藏会继续保留。'),action('确认清空',()=>{data.recent=[];persist();go();}),action('取消',preferences)]);
    },'wf-item'));
    if(nodes.length===1)nodes.push(el('p','','在文章菜单中选择「多看这类内容」，或隐藏不感兴趣的内容。'));
    sheet('阅读偏好',nodes);
  }
  function trackOpen(item){
    data.recent=remember(data.recent,item);persist();
  }
  function details(item){
    const read=target('打开原文',normalise(item.url));
    read.addEventListener('click',()=>{trackOpen(item);dialog.close();});
    const nodes=[el('p','',item.summary),read];
    if(!['联网','最新'].includes(item.topic)){
      nodes.push(action('多看「'+item.topic+'」',()=>{
        data.more=remember(data.more,{id:item.id});
        persist();go('',item.topic);
      }));
    }
    nodes.push(action('隐藏这条内容',()=>{
      data.hidden=remember(data.hidden,{id:item.id});
      data.more=data.more.filter(x=>x.id!==item.id);
      if(view==='feed'){cards=cards.filter(x=>x.id!==item.id);render();}
      if(persist())message('已隐藏，可在阅读偏好中恢复');
    }));
    nodes.push(el('p','wf-footnote',item.source+' · '+item.why));
    if(item.cover)nodes.push(el('p','wf-footnote','图像 · '+(item.credit||'Waterfall AI 插图')));
    sheet(item.title,nodes);
  }
  function saveState(btn,item){
    const active=isSaved(data,item.id);
    btn.setAttribute('aria-pressed',String(active));
    btn.setAttribute('aria-label',(active?'取消收藏':'收藏')+'「'+item.title+'」');
  }
  function tile(item){
    const card=el('article','wf-story');
    card.dataset.key=item.id;
    function open(){
      const link=el('a','wf-open');
      link.href=normalise(item.url);link.target='_blank';link.rel='noopener noreferrer';
      link.addEventListener('click',()=>trackOpen(item));
      return link;
    }
    if(/^[a-z-]+$/.test(item.cover||'')){
      const link=open(),image=el('img');
      link.classList.add('wf-picture');link.setAttribute('aria-label',item.title);
      link.tabIndex=-1;
      image.src='/reading/'+item.cover+'.webp';image.alt='';
      image.decoding='async';image.loading=posts.childElementCount<3?'eager':'lazy';
      image.addEventListener('error',()=>link.remove(),{once:true});
      link.append(image);card.append(link);
    }
    const when=item.published_at&&Date.parse(item.published_at);
    const stamp=when?' · '+new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(when):'';
    const meta=el('div','wf-meta'),source=el('span','wf-source',item.source+stamp);
    source.style.setProperty('--source',colorFor(item));
    const mark=button('',()=>{
      const active=isSaved(data,item.id);
      data.saved=active?data.saved.filter(x=>x.id!==item.id):remember(data.saved,item);
      saveState(mark,item);
      if(persist())message(active?'已取消收藏':'已收藏');
      if(view==='saved'&&active){cards=data.saved;render();}
    },'wf-mark');
    mark.innerHTML=icon('save');saveState(mark,item);
    const menu=button('',()=>details(item),'wf-menu');
    menu.innerHTML=icon('more');menu.setAttribute('aria-label','更多操作「'+item.title+'」');
    menu.setAttribute('aria-haspopup','dialog');
    meta.append(source,mark,menu);
    const head=el('h2','wf-headline'),title=open();
    title.textContent=item.title;head.append(title);
    card.append(meta,head,el('p','wf-description',item.summary));
    return card;
  }
  function nav(){
    for(const n of root.querySelectorAll('[data-wf-view]'))n.setAttribute('aria-pressed',String(view===n.dataset.wfView));
    for(const tab of $('topics').children){
      const on=view==='feed'&&!text&&tab.value===topic;
      tab.setAttribute('aria-pressed',String(on));
    }
    $('next').hidden=view!=='feed';
  }
  function context(statuses={}){
    const line=$('context');line.replaceChildren();
    line.hidden=!text&&view==='feed';
    if(line.hidden)return;
    const label=view==='feed'?'关于「'+text+'」':view==='saved'?'我的收藏':'阅读足迹';
    line.append(el('h1','',label),button('回到推荐',()=>go(),'wf-subtle'));
    if(text&&view==='feed'){
      line.append(button(mode==='llm'?'交给个人 Agent':'带到工作台',()=>{
        try{sessionStorage.setItem(handoffKey,JSON.stringify({text,until:Date.now()+300000}));}
        catch{message('浏览器暂时无法传递问题，请从个人空间进入工作台');return;}
        location.assign('/?workspace&draft');
      },'wf-online'));
      if(!online)line.append(button('联网搜一搜',()=>sheet('搜索公开来源',[
        el('p','','将「'+text+'」发给维基百科和 Hacker News 搜索。'),
        action('开始搜索',()=>go(text,'',true))]),'wf-online'));
      else {
        const failed=Object.values(statuses).filter(s=>s==='failed').length;
        const extra=cards.filter(c=>c.topic==='联网').length;
        line.append(el('span','wf-info',failed===2?'两个来源暂时无法连接':(extra?'联网找到 '+extra+' 条':'公开来源暂无结果')+(failed?' · 一个来源暂不可用':'')));
      }
    }
  }
  function render(statuses){
    if(statuses!==undefined)context(statuses);
    nav();
    posts.replaceChildren();
    for(const card of cards.slice(0,visible))if(normalise(card.url))posts.append(tile(card));
    $('status').textContent='已显示 '+posts.childElementCount+' 条';
    const end=$('end');end.replaceChildren();
    if(!cards.length){
      end.append(el('p','',view==='saved'?'点文章旁的书签，把想读的留在这里。':view==='recent'?'打开原文后，可以在这里找到它。':topic==='最新'?'暂时没有读到新内容，请稍后重试。':text?'选读库里暂时没有合适的内容。':'当前没有更多文章了。'));
      end.append(button('浏览推荐',()=>go(),'wf-subtle'));
    }else if(cards.length>visible)end.append(button('继续阅读',()=>{visible+=9;render();},'wf-more'));
  }
  function personal(next){
    if(view===next)return go();
    posts.classList.remove('wf-bulletin');
    epoch++;controller?.abort();
    view=next;input.value=text=topic='';online=false;visible=9;
    cards=data[next];posts.removeAttribute('aria-busy');
    render({});window.scrollTo(0,0);
  }
  async function go(nextText='',nextTopic='',connect=false,rotate=false){
    const serial=++epoch;
    controller?.abort();controller=new AbortController();
    view='feed';input.value=text=nextText.trim();topic=nextTopic;online=connect;
    posts.classList.toggle('wf-bulletin',topic==='最新'||connect);
    if(!rotate){previousIds=[];batch=0;}
    else {previousIds=ids(cards.slice(0,visible));batch++;}
    nav();$('context').hidden=true;visible=9;
    $('toast').hidden=true;
    posts.setAttribute('aria-busy','true');
    $('end').replaceChildren(el('p','',connect?'正在搜索公开来源…':'正在挑选内容…'));
    $('status').textContent='更新推荐中';
    window.scrollTo(0,0);
    try{
      const payload={text,topic,online,hidden:ids(data.hidden),read:ids(data.recent),saved:ids(data.saved),more:ids(data.more)};
      const r=await api('/api/reader',payload,{signal:controller.signal});
      if(serial!==epoch)return;
      cards=r.cards;
      if(rotate&&cards.length>1){
        const by=Math.min(9,Math.ceil(cards.length/2));
        const first=(batch*by)%cards.length;
        cards=[...cards.slice(first),...cards.slice(0,first)];
        if(cards[0].id===previousIds[0])cards.push(cards.shift());
      }
      render(r.sources);
    }catch(error){
      if(serial!==epoch)return;
      posts.replaceChildren();cards=[];
      $('end').replaceChildren(el('p','','暂时无法载入推荐'),button('重试',()=>go(text,topic,online),'wf-more'));
    }finally{if(serial===epoch)posts.removeAttribute('aria-busy');}
  }
  for(const label of sections){
    const value=label==='推荐'?'':label;
    const b=button(label,()=>go('',value));b.value=value;$('topics').append(b);
  }
  $('next').onclick=()=>go(text,topic,online,true);
  $('form').onsubmit=e=>{e.preventDefault();go(input.value);input.blur();};
  input.addEventListener('search',()=>{if(!input.value&&text)go();});
  for(const b of root.querySelectorAll('[data-wf-view]'))b.onclick=()=>personal(b.dataset.wfView);
  $('profile').onclick=profile;$('info').onclick=about;
  $('close').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  return {async start(current){
    mode=current;
    if(!started){started=true;await go();}
  }};
}

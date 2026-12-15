// Public reading sessions run the same executor as the personal workspace. The
// guest policy never opens an account, calls a paid model or writes an AWF row.
import {runDemo} from './unified-demo.mjs';
import {acquire, check, exact, hash, short} from './core.mjs';
import {edition, topics} from './reader-edition.mjs';
import {acquireSource as publicSources} from './sources.mjs';
import {plainSummary} from '../../public/content-text.js';

const prepared=edition.map(item=>({...item,modality:'text',content_hash:hash(item)}));
const known=new Map(prepared.map(item=>[item.id,item]));
const remote={wikipedia:'维基百科',hackernews:'Hacker News'};
const aliases={
  AI:['人工智能','大模型','机器学习','神经网络','智能体','ai','llm','agent'],
  科学:['科学','科普','自然','物理','天文','太空','昆虫'],
  摄影:['摄影','相机','镜头','照片','拍照','拍摄','拍好','拍人','拍球','篮球','快门','光圈','拍的','拍出'],
  设计:['设计','网页','交互','排版','字体','配色','ui','前端'],
  艺术:['艺术','博物馆','美术','油画','画作','版画','画家','梵高','浮世绘']
};

const lists=['hidden','read','saved','more'];
const newsSources={'chinanews.com.cn':'中国新闻网','ithome.com':'IT 之家','sspai.com':'少数派','ifanr.com':'爱范儿'};
let recentNews;
async function headlines(){
  if(recentNews?.expires>Date.now())return recentNews.result;
  const result=await publicSources({source:'cnnews',mode:'explore',modality:'text',query:'最新'},
    {providers:{},allowed:{},rssFeeds:[],composio:{}},{limit:48});
  if(result.status==='ok')recentNews={expires:Date.now()+600000,result};
  return result;
}

function newsCard(row){
  const url=new URL(row.url);
  const domain=Object.keys(newsSources).find(d=>url.hostname===d||url.hostname.endsWith('.'+d));
  if(!domain||!['https:','http:'].includes(url.protocol))return null;
  url.protocol='https:';
  const clean=plainSummary(row.summary).replace(/<[^>]*$/,'').replace(/^Matrix首页推荐Matrix[^。]*。/,'').trim();
  return {...row,url:url.href,source:newsSources[domain],topic:'最新',title:plainSummary(row.title),
    summary:clean.length>90?clean.slice(0,89)+'…':clean,why:'来自公开订阅源'};
}
function parse(input) {
  exact(input,['text','topic','online',...lists]);
  const text=short(input.text??'','想看的内容',120);
  const topic=short(input.topic??'','主题',20);
  check(!topic||topics.includes(topic)||topic==='最新'&&!text,'未知主题');
  check(input.online===undefined||typeof input.online==='boolean','联网选项无效');
  const data={text,topic,online:Boolean(input.online&&text)};
  for(const name of lists){
    const value=input[name]??[];
    check(Array.isArray(value)&&value.length<=100&&value.every(id=>typeof id==='string'&&id.length<=80),'无效的阅读记录');
    data[name]=new Set(value);
  }
  return data;
}

function matchTerms(item,words) {
  const title=item.title.toLowerCase(), summary=item.summary.toLowerCase();
  const tags=[item.source,...item.tags].map(s=>s.toLowerCase());
  let score=0, hit='';
  for(const word of words){
    const weight=tags.includes(word)?12:title.includes(word)?7:tags.some(t=>t.includes(word))?4:summary.includes(word)?1:0;
    if(weight>0){score+=weight;if(!hit||word.length>hit.length)hit=word;}
  }
  return {score,hit};
}

function select(request) {
  const q=request.text.toLowerCase();
  const words=new Set(q.match(/[a-z0-9]+/g)||[]);
  for(const token of q.match(/[\p{Script=Han}]+/gu)||[]){
    for(let n=2;n<=Math.min(token.length,6);n++){
      for(let i=0;i+n<=token.length;i++)words.add(token.slice(i,i+n));
    }
  }
  const wanted=topics.filter(t=>aliases[t].some(s=>q.includes(s)));
  const excluded=new Set(topics.filter(t=>aliases[t].some(s=>
    ['不要','不看','去掉','别推','排除','少看'].some(prefix=>q.includes(prefix+s)))));
  const affinity=new Map();
  for(const [name,points] of [['saved',4],['read',1],['more',10]]){
    for(const id of request[name]){
      const topic=known.get(id)?.topic;
      if(topic)affinity.set(topic,Math.min(16,(affinity.get(topic)||0)+points));
    }
  }
  const result=[];
  for(const [i,item] of prepared.entries()) {
    if(request.hidden.has(item.id))continue;
    if(request.topic&&request.topic!==item.topic||excluded.has(item.topic))continue;
    const {score,hit}=matchTerms(item,words);
    const relevant=wanted.includes(item.topic);
    const preference=affinity.get(item.topic)||0;
    if(q&&!score&&!relevant&&!excluded.size)continue;
    const why=hit?'匹配「'+hit+'」':relevant?'与这次想看的'+item.topic+'有关':
      request.topic?'来自你选的'+item.topic+'主题':preference?'根据你对'+item.topic+'的兴趣推荐':'编辑选读';
    result.push({...item,why,score:score+(relevant?5:0)+preference*.45-i*.12-
      (request.read.has(item.id)?9:0)-(request.saved.has(item.id)?3:0)});
  }
  return result.sort((a,b)=>b.score-a.score);
}

function arrange(candidates){
  const remaining=candidates.slice(),sorted=[];
  while(remaining.length){
    const recent=sorted.slice(-2);
    const idx=remaining.findIndex(item=>!recent.some(x=>x.source===item.source));
    sorted.push(remaining.splice(idx<0?0:idx,1)[0]);
  }
  return sorted;
}

function publicItem(item){
  const {id,title,source,summary,topic,url,cover,credit,why,published_at}=item;
  return {id,title,source,summary,topic,url,cover,credit,why,published_at};
}

export async function readFeed(input, fetchSource=acquire, news=headlines) {
  const request=parse(input);
  const local=select(request);
  const live=request.topic==='最新';
  const sources=live?['cnnews']:request.online?['edition',...Object.keys(remote)]:['edition'];
  const snapshot={
    id:'reader',captured_at:new Date().toISOString(),command:request.text,
    candidate_pool:[],previous_slate_ids:[],state:{version:0,entries:[],interests:request.topic?[request.topic]:[]},
    available_sources:sources.map(id=>({id,modalities:['text'],modes:['search','explore']}))
  };
  const acquired=new Map();
  const statuses={};
  const acquireSource=async (source,args)=>{
    let items=local;
    if(source==='cnnews'){
      const feed=await news();
      statuses[source]=feed.status;
      items=feed.items.filter(row=>!request.hidden.has(row.id)).map(newsCard).filter(Boolean)
        .sort((a,b)=>(Date.parse(b.published_at)||0)-(Date.parse(a.published_at)||0));
    }else if(source!=='edition'){
      const response=await fetchSource({source,query:args.query,mode:'search',modality:'text',limit:5});
      statuses[source]=response.status;
      items=(response.items||[]).filter(r=>!request.hidden.has(r.id))
        .map(row=>({...row,source:remote[source],topic:'联网',why:'搜索「'+request.text+'」'}));
    }
    for(const item of items)acquired.set(item.id,item);
    return {source,items,status:items.length?'ok':'empty'};
  };
  const decide=(obs,{call_index})=>{
    const action=(kind,args)=>({decision_id:obs.decision_id,actions:[{
      action_id:'reader:'+call_index,kind,arguments:args,depends_on:[],evidence_refs:[]}]});
    if(!call_index)return action('acquire',{source_ids:sources,content_types:['text'],
      mode:request.text?'search':'explore',query:request.text||null,limit:live?48:prepared.length*sources.length});
    const rows=obs.environment.candidate_pool.map(r=>acquired.get(r.id));
    if(!rows.length)return action('idle',{mode:'keep'});
    const online=rows.filter(r=>r.topic==='联网');
    const order=arrange([...online,...rows.filter(r=>r.topic!=='联网')]);
    return action('recommend',{ordered_item_ids:order.map(r=>r.id),delivery:'append'});
  };
  const result=await runDemo(snapshot,{userId:'visitor',sessionId:'stateless',decide,acquireSource,
    topK:live?48:prepared.length+10});
  return {cards:result.slate.map(publicItem),sources:statuses};
}

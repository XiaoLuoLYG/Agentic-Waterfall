const cache=new Map(),inflight=new Map();
let buvid;
const remoteSources=new Set(['bilibili','peertube','twitch']);
const httpsUrl=value=>{try{const url=new URL(value);if(url.username||url.password)return '';if(url.protocol==='http:')url.protocol='https:';return url.protocol==='https:'?url.href:'';}catch{return '';}};

export function derivedCover(item){
 const existing=httpsUrl(item?.image_url);if(existing)return existing;
 const page=httpsUrl(item?.url);if(!page)return '';
 const youtube=page.match(/[?&]v=([\w-]{11})(?:&|$)/)?.[1]||page.match(/youtu\.be\/([\w-]{11})(?:[/?#]|$)/)?.[1];
 if(item?.source==='youtube'&&youtube)return `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`;
 if(item?.source==='nasa-media'){const id=page.match(/images\.nasa\.gov\/details\/([^/?#]+)/)?.[1];if(id)return `https://images-assets.nasa.gov/video/${id}/${id}~thumb.jpg`;}
 return '';
}

function remembered(key){const hit=cache.get(key);if(!hit)return;if(hit.expires<=Date.now()){cache.delete(key);return;}return hit.value;}
function remember(key,value){cache.set(key,{value,expires:Date.now()+(value?86400000:120000)});return value;}

async function readJson(fetchImpl,url,options){
 const response=await fetchImpl(url,{...options,signal:AbortSignal.timeout(6000)});
 if(!response.ok)throw Error(`cover_${response.status}`);
 return response.json();
}

async function biliCookie(fetchImpl){
 if(!buvid)buvid=readJson(fetchImpl,'https://api.bilibili.com/x/frontend/finger/spi',{headers:{Accept:'application/json','User-Agent':'waterfall-cover'}}).then(body=>{
  const id=body?.data?.b_3,extra=body?.data?.b_4;
  if(typeof id!=='string'||typeof extra!=='string'||!id||!extra)throw Error('cover_bilibili_identity');
  return `buvid3=${id}; buvid4=${extra}`;
 }).catch(error=>{buvid=null;throw error;});
 return buvid;
}

async function remoteCover(item,fetchImpl){
 const page=httpsUrl(item.url);if(!page)return '';
 if(item.source==='bilibili'){
  const id=page.match(/bilibili\.com\/video\/(BV[A-Za-z0-9]{10})(?:[/?#]|$)/)?.[1];if(!id)return '';
  const cookie=await biliCookie(fetchImpl);
  const body=await readJson(fetchImpl,`https://api.bilibili.com/x/web-interface/view?bvid=${id}`,{headers:{Accept:'application/json',Referer:'https://www.bilibili.com/',Cookie:cookie,'User-Agent':'waterfall-cover'}});
  return httpsUrl(body?.data?.pic);
 }
 if(item.source==='peertube'){
  const match=page.match(/^(https:\/\/[^/]+)\/videos\/watch\/([0-9a-f-]{36})(?:[/?#]|$)/i);if(!match)return '';
  const body=await readJson(fetchImpl,`${match[1]}/api/v1/videos/${match[2]}`,{headers:{Accept:'application/json','User-Agent':'waterfall-cover'}});
  const path=body?.thumbnailPath;
  return typeof path==='string'?(path.startsWith('/')?httpsUrl(match[1]+path):httpsUrl(path)):'';
 }
 if(item.source==='twitch'){
  const slug=page.match(/^https:\/\/clips\.twitch\.tv\/([\w-]+)(?:[/?#]|$)/)?.[1];if(!slug)return '';
  const body=await readJson(fetchImpl,'https://gql.twitch.tv/gql',{method:'POST',headers:{'Client-ID':'kimne78kx3ncx6brgo4mv6wki5h1ko','Content-Type':'application/json','User-Agent':'waterfall-cover'},body:JSON.stringify({query:'query($slug:ID!){clip(slug:$slug){thumbnailURL}}',variables:{slug}})});
  return httpsUrl(body?.data?.clip?.thumbnailURL);
 }
 return '';
}

export async function attachCovers(items,fetchImpl=globalThis.fetch){
 const copies=(Array.isArray(items)?items:[]).map(item=>item&&typeof item==='object'?{...item}:item);
 const pending=[];
 for(const item of copies){
  if(!item||typeof item!=='object')continue;
  const derived=derivedCover(item);if(derived){item.image_url=derived;continue;}
  if(!remoteSources.has(item.source))continue;
  pending.push(item);
 }
 let index=0;
 const worker=async()=>{
  while(index<pending.length){
   const item=pending[index++];
   const key=`${item.source}\0${item.url}`;
   const cached=remembered(key);
   let task=cached!==undefined?null:inflight.get(key);
   if(cached===undefined&&!task){task=remoteCover(item,fetchImpl).then(value=>remember(key,value)).catch(()=>remember(key,''));inflight.set(key,task);task.finally(()=>inflight.delete(key));}
   const image=cached!==undefined?cached:await task;
   if(image)item.image_url=image;
  }
 };
 await Promise.all(Array.from({length:Math.min(8,pending.length)},worker));
 return copies;
}

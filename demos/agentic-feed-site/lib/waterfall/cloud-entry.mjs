import { createCloudHandler } from './server.mjs';
import {createRemoteResearchBackend} from './research-backend.mjs';

const httpHosts=new Set(['localhost','127.0.0.1','[::1]','113.46.219.251']);
export function modelConfig(raw, signal, modelOverride) {
  const model=modelOverride || raw?.recommendationModelName || raw?.modelName;
  const apiKey=raw?.apiKey || raw?.accounts?.find(account=>typeof account?.apiKey==='string'&&account.apiKey)?.apiKey;
  if (!raw || !apiKey || !raw.apiBase || !model) return null;
  const endpoint=new URL(raw.apiBase);
  if((endpoint.protocol!=='https:' && !(endpoint.protocol==='http:' && httpHosts.has(endpoint.hostname))) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)throw new Error('model endpoint invalid');
  endpoint.pathname=endpoint.pathname.replace(/\/+$/,'');if(!endpoint.pathname.endsWith('/chat/completions'))endpoint.pathname+='/chat/completions';
  return {key:apiKey,endpoint:endpoint.href,model,timeoutMs:60000,signal,...(raw.recommendationModelName?{requestParameters:{max_tokens:4096,temperature:.3,enable_thinking:false,thinking:{type:'disabled'},extra_body:{thinking:{type:'disabled'}}}}:{})};
}

export async function handleApi(request, env, {sampleMode=false}={}) {
  if(!env.DB)return Response.json({error:'云端数据库未配置'}, {status:503});
  let raw={},composio;try{raw=env.WATERFALL_CONFIG?JSON.parse(env.WATERFALL_CONFIG):{};composio=env.COMPOSIO_CONFIG?JSON.parse(env.COMPOSIO_CONFIG):raw.composio||{};}catch{return Response.json({error:'服务配置无效'}, {status:503});}
  const config=sampleMode?null:modelConfig({...raw,apiKey:env.WATERFALL_API_KEY||raw.apiKey},request.signal,env.OPENAI_MODEL), sourceConfig={providers:raw.providers||{},composio,allowed:raw.runtime?.waterfall?.sources||{},rssFeeds:raw.runtime?.waterfall?.rssFeeds||[],signal:request.signal,bilibiliRelay:!!env.BILIBILI_RELAY_TOKEN};
  const path=new URL(request.url),headers=Object.fromEntries(request.headers.entries());headers.host=path.host;
  const body=request.body?new Uint8Array(await request.arrayBuffer()):null;
  const nodeRequest={method:request.method,url:path.pathname+path.search,headers,socket:{remoteAddress:'cloud'},async *[Symbol.asyncIterator](){if(body)yield body;}};
  let status=200,content='',responseHeaders=new Headers();
  const nodeResponse={setHeader(key,value){responseHeaders.set(key,value);},writeHead(code,headers){status=code;for(const [key,value] of Object.entries(headers))responseHeaders.set(key,value);},end(value){content=value ?? '';}};
  let researchBackend=sampleMode?null:env.RESEARCH_BACKEND||null;
  if(!sampleMode&&!researchBackend&&env.RESEARCH_BACKEND_URL&&env.RESEARCH_BACKEND_TOKEN){try{researchBackend=createRemoteResearchBackend({url:env.RESEARCH_BACKEND_URL,token:env.RESEARCH_BACKEND_TOKEN});}catch{return Response.json({error:'研究计算服务配置无效'},{status:503});}}
  const {handler}=createCloudHandler({db:env.DB,config,sourceConfig,sampleMode,relayToken:sampleMode?null:env.BILIBILI_RELAY_TOKEN,researchBackend,researchArchive:env.RESEARCH_ARCHIVE||env.DATASET_ARCHIVE,researchStorage:env.RESEARCH_STORAGE||'d1+r2',datasetArchive:env.DATASET_ARCHIVE,datasetStorage:['localhost','127.0.0.1','[::1]'].includes(path.hostname)?'sqlite+files':'cloud-d1+r2',discoveryPool:env.DISCOVERY_POOL||null,modelConfigFile:sampleMode?null:env.MODEL_CONFIG_FILE||null,runtimeEnv:env});await handler(nodeRequest,nodeResponse);
  return new Response(content,{status,headers:responseHeaders});
}

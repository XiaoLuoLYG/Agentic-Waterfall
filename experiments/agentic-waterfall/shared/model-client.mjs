import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequestGate } from './request-gate.mjs';
import {readModelResponse} from './model-response.mjs';
export {readModelResponse};

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = resolve(ROOT, 'shared/model-ledger.json');
const LOCK = `${LEDGER}.lock`;
const CONFIG = resolve(ROOT, '../../HyperAgent/.worktrees/xuanji-device-latest-20261021/entry/src/main/resources/rawfile/hyperagent_config.local.json');
export const digest = data => createHash('sha256').update(typeof data === 'string' ? data : JSON.stringify(data)).digest('hex');
export function modelTimeoutMs() {
  const value=Number(process.env.WATERFALL_MODEL_TIMEOUT_MS || 60000);
  if(!Number.isSafeInteger(value)||value<1000||value>600000)throw new Error('invalid_model_timeout');
  return value;
}

function configPath() {
  if (process.env.MODEL_CONFIG_FILE || process.env.XUANJI_CONFIG_FILE) return process.env.MODEL_CONFIG_FILE || process.env.XUANJI_CONFIG_FILE;
  const local = resolve(ROOT, 'kuairand/data/waterfall_config.local.json');
  return existsSync(local) ? local : CONFIG;
}

function checkedEndpoint(base) {
  const endpoint = new URL(base);
  if (endpoint.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]','113.46.219.251'].includes(endpoint.hostname)) throw new Error('unsafe_model_endpoint');
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('invalid_model_config');
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
  if (!endpoint.pathname.endsWith('/chat/completions')) endpoint.pathname += '/chat/completions';
  return endpoint.href;
}

function accountFrom(raw, inherited={}) {
  const key = raw.apiKey || raw.key;
  const model = raw.recommendationModelName || raw.modelName || inherited.model;
  const endpoint = checkedEndpoint(raw.apiBase || inherited.apiBase);
  const providerParallelLimit = raw.providerParallelLimit ?? inherited.providerParallelLimit ?? 10;
  if (typeof key !== 'string' || !key || !model || !Number.isSafeInteger(providerParallelLimit) || providerParallelLimit < 1 || providerParallelLimit > 64) throw new Error('invalid_model_config');
  return {key, model, endpoint, providerParallelLimit, keyId: createHash('sha256').update(key).digest('hex'), parameters: (raw.recommendationModelName || inherited.recommendationModelName) ? {enable_thinking:false,thinking:{type:'disabled'},extra_body:{thinking:{type:'disabled'}}} : {}};
}

export function loadModelConfig() {
  const file = JSON.parse(readFileSync(configPath(), 'utf8'));
  if (Array.isArray(file.accounts) && !process.env.OPENAI_API_KEY) {
    if (!file.accounts.length) throw new Error('invalid_model_config');
    const inherited = {apiBase: process.env.OPENAI_BASE_URL || file.apiBase, model: process.env.OPENAI_MODEL || file.recommendationModelName || file.modelName, providerParallelLimit: file.providerParallelLimit, recommendationModelName: file.recommendationModelName};
    let accounts = file.accounts.map(entry => accountFrom(entry, inherited));
    if (new Set(accounts.map(account => account.keyId)).size !== accounts.length) throw new Error('invalid_model_config');
    if (process.env.WATERFALL_ACCOUNT_INDEX !== undefined && process.env.WATERFALL_ACCOUNT_INDEX !== '') {
      const index = Number(process.env.WATERFALL_ACCOUNT_INDEX);
      if (!Number.isSafeInteger(index) || index < 0 || index >= accounts.length) throw new Error('invalid_account_index');
      accounts = [accounts[index]];
    }
    return {...accounts[0], accounts, parameters: accounts[0].parameters};
  }
  const key = process.env.OPENAI_API_KEY || file.apiKey;
  const model = process.env.OPENAI_MODEL || file.recommendationModelName || file.modelName;
  if (!key || !model) throw new Error('invalid_model_config');
  return {key, model, endpoint: checkedEndpoint(process.env.OPENAI_BASE_URL || file.apiBase), parameters: file.recommendationModelName ? {enable_thinking:false,thinking:{type:'disabled'},extra_body:{thinking:{type:'disabled'}}} : {}};
}

async function withLedger(fn) {
  const deadline = Date.now() + 30000;
  while (true) {
    try { mkdirSync(LOCK); break; }
    catch (e) { if(e.code !== 'EEXIST') throw e; if(Date.now() > deadline) throw new Error('ledger_locked_manual_inspection_required'); await delay(50); }
  }
  try {
    let ledger;
    try { ledger = JSON.parse(readFileSync(LEDGER, 'utf8')); }
    catch (e) { if(e.code !== 'ENOENT') throw e; ledger={schema_version:1,limit:120,max_concurrent:2,attempts:[]}; }
    const result = fn(ledger);
    const temporary = `${LEDGER}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(ledger,null,2)+'\n'); renameSync(temporary,LEDGER);
    return result;
  } finally { rmdirSync(LOCK); }
}

function chooseAccount(ledger, accounts) {
  return accounts.map(account => {
    const inflight = ledger.attempts.filter(attempt => attempt.status === 'in_progress' && attempt.key_id === account.keyId).length;
    return {account, free: account.providerParallelLimit - inflight};
  }).find(item => item.free > 0)?.account || null;
}

function releaseDeadAccountReservations(ledger) {
  const completedAt = new Date().toISOString();
  for (const attempt of ledger.attempts) {
    if (attempt?.status !== 'in_progress' || !attempt.key_id) continue;
    let alive = false;
    try { process.kill(attempt.pid, 0); alive = true; }
    catch (error) { alive = error?.code === 'EPERM'; }
    if (alive) continue;
    attempt.status = 'failed';
    attempt.error = 'process_exited_before_completion';
    attempt.completed_at = completedAt;
  }
}

async function reserveAccount(experiment, request, accounts, latestStart) {
  if (!/^[a-z0-9-]+$/.test(experiment)) throw new Error('invalid_experiment');
  if (!Array.isArray(accounts) || !accounts.length) throw new Error('invalid_model_config');
  const slotDeadline = Math.max(latestStart, Date.now() + 900000);
  while (true) {
    const reservation = await withLedger(ledger => {
      if (Date.now() > slotDeadline) throw new Error('request_gate_call_deadline_exceeded');
      releaseDeadAccountReservations(ledger);
      const completed = ledger.attempts.filter(attempt => attempt?.status !== 'in_progress');
      if (completed.length > 1000) ledger.attempts = [...completed.slice(-1000), ...ledger.attempts.filter(attempt => attempt?.status === 'in_progress')];
      const account = chooseAccount(ledger, accounts);
      if (!account) return null;
      const attempt = {id: randomUUID(), experiment, model: account.model, request_sha256: digest(request), started_at: new Date().toISOString(), pid: process.pid, status: 'in_progress', key_id: account.keyId};
      ledger.attempts.push(attempt);
      return {attempt, account};
    });
    if (reservation) return reservation;
    await delay(250);
  }
}

async function reserve(experiment, request, model, latestStart) {
  if (!/^[a-z0-9-]+$/.test(experiment)) throw new Error('invalid_experiment');
  const start=Date.now();
  while (true) {
    const reservation=await withLedger(ledger => {
      if(Date.now()>latestStart)throw new Error('request_gate_call_deadline_exceeded');
      const controlPath=resolve(ROOT,experiment==='controller'?'shared/CONTROL.json':`${experiment}/CONTROL.json`);
      const control=JSON.parse(readFileSync(controlPath,'utf8'));
      if (control.model_calls_enabled === false) throw new Error('model_calls_not_enabled');
      if (!Number.isSafeInteger(ledger.limit) || ledger.limit < 1) throw new Error('invalid_global_request_limit');
      const maxConcurrent=ledger.max_concurrent===undefined?2:ledger.max_concurrent;
      if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 10) throw new Error('invalid_max_concurrent');
      if (ledger.attempts.length >= ledger.limit) throw new Error('global_request_budget_exhausted');
      if (ledger.attempts.filter(x=>x.experiment===experiment).length >= (control.model_request_limit || 0)) throw new Error('experiment_request_budget_exhausted');
      // A stale reservation is never silently recycled: its actual outcome must be audited.
      if (ledger.attempts.filter(x=>x.status==='in_progress').length >= maxConcurrent) return null;
      const attempt={id:randomUUID(),experiment,model,request_sha256:digest(request),started_at:new Date().toISOString(),pid:process.pid,status:'in_progress'};
      ledger.attempts.push(attempt); return attempt;
    });
    if (reservation) return reservation;
    if (Date.now()-start>65000) throw new Error('model_slots_busy');
    await delay(250);
  }
}

function rateLimitHeaders(response){
 return Object.fromEntries([...(response.headers?.entries?.()||[])].filter(([key,value])=>/^(x-)?ratelimit-(limit|remaining|reset)(-(requests|tokens))?$/.test(key)&&/^[0-9:.TZ+ -]+$/.test(value)).map(([key,value])=>[key,value.slice(0,100)]));
}


async function httpError(response,key) {
  let body;
  try { body=typeof response.text==='function'?await response.text():await response.json(); } catch {}
  if(typeof body==='string')try { body=JSON.parse(body); } catch { body={message:body}; }
  const error=body?.error??body;
  const clean=value=>typeof value==='string'?value.replaceAll(key,'[REDACTED]').replace(/Bearer\s+\S+/gi,'Bearer [REDACTED]').replace(/(\bapi[_ -]?key\s*[:=]\s*)\S+/gi,'$1[REDACTED]').slice(0,1000):null;
  const code=clean(error?.code),type=clean(error?.type),message=clean(typeof error==='string'?error:error?.message);
  const retry=response.headers?.get?.('retry-after');
  const seconds=retry&&/^\d+$/.test(retry)?Number(retry):retry?Math.max(0,Math.ceil((Date.parse(retry)-Date.now())/1000)):null;
  const quota=/insufficient[_ -]?quota|quota[_ -]?exceeded|budget[_ -]?exceeded|budget has been exceeded|credit|balance|billing|payment|预算|余额|额度不足/i.test([code,type,message].join(' '));
  return {status:response.status,code,type,message,rate_limit_headers:rateLimitHeaders(response),request_id:clean(response.headers?.get?.('x-request-id')),
    retry_after_seconds:Number.isFinite(seconds)?seconds:null,...(response.status===429?{retryable:!quota}:{})};
}

async function callOnce(request, {experiment}={}, config, deadline) {
  if (!Array.isArray(request?.messages) || request.messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')) throw new Error('invalid_messages');
  const timeoutMs=modelTimeoutMs();
  if (request.max_tokens!==undefined && (!Number.isSafeInteger(request.max_tokens)||request.max_tokens<1)) throw new Error('invalid_max_tokens');
  const body={model:config.model,messages:request.messages,temperature:request.temperature??0.3,...(request.max_tokens===undefined?{}:{max_tokens:request.max_tokens}),...config.parameters,...(request.response_format?{response_format:request.response_format}:{}),...(request.stream===true?{stream:true,stream_options:{include_usage:true}}:{})};
  const latestStart=deadline-timeoutMs-10000;
  const reserved=Array.isArray(config.accounts)?await reserveAccount(experiment,body,config.accounts,latestStart):{attempt:await reserve(experiment,body,config.model,latestStart),account:config};
  const {attempt,account}=reserved;
  const gate=createRequestGate(account);
  const started=Date.now(); let receipt,http,gateWaitMs,httpStartedAt=null;
  try {
    gateWaitMs=Math.max(0,(await gate.admit({deadline:latestStart}))-started);
    httpStartedAt=new Date().toISOString();
    const response=await fetch(account.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${account.key}`},body:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs)});
    if (!response.ok) { http=await httpError(response,account.key);if(response.status===429&&http.retryable)await gate.cooldown(http.retry_after_seconds??60);throw new Error(`model_http_${response.status}`); }
    const result=await readModelResponse(response);
    const content=result.choices?.[0]?.message?.content;
    if (typeof content!=='string') throw new Error('model_missing_content');
    receipt={attempt_id:attempt.id,...(account.keyId?{key_id:account.keyId}:{}),status:'success',requested_model:config.model,provider_response_model:result.model||null,content,...(typeof result.choices?.[0]?.message?.reasoning_content==='string'?{reasoning_content:result.choices[0].message.reasoning_content}:{}),...(result.stream_metadata?{stream_metadata:result.stream_metadata}:{}),usage:result.usage||null,finish_reason:result.choices?.[0]?.finish_reason||null,request_settings:{temperature:body.temperature,max_tokens:body.max_tokens,...config.parameters,...(body.stream?{stream:true}:{})},rate_limit_headers:rateLimitHeaders(response),request_gate_wait_ms:gateWaitMs,http_request_started_at:httpStartedAt,duration_ms:Date.now()-started};
    return receipt;
  } catch(e) {
    const code=/^model_http_\d+$/.test(e.message)||e.message==='model_missing_content'||e.message?.startsWith('request_gate_')?e.message:e.name==='TimeoutError'?'model_timeout':'model_transport_error';
    if(e.streamError)http=await httpError({status:200,json:async()=>({error:e.streamError})},account.key);
    receipt={attempt_id:attempt.id,...(account.keyId?{key_id:account.keyId}:{}),status:'failed',requested_model:config.model,error:code,...(http?{http_error:http}:{}),...(e.partialResponse?{partial_response:e.partialResponse,stream_diagnostic:e.streamDiagnostic}:{}),request_settings:{temperature:body.temperature,max_tokens:body.max_tokens,...config.parameters,...(body.stream?{stream:true}:{})},request_gate_wait_ms:gateWaitMs??Date.now()-started,http_request_started_at:httpStartedAt,duration_ms:Date.now()-started};
    const error=new Error(code); error.receipt=receipt; throw error;
  } finally {
    await withLedger(ledger=>{
      const entry=ledger.attempts.find(x=>x.id===attempt.id);
      Object.assign(entry,{status:receipt?.status||'failed',completed_at:new Date().toISOString(),duration_ms:Date.now()-started,usage:receipt?.usage||null,rate_limit_headers:receipt?.rate_limit_headers||http?.rate_limit_headers||{},provider_response_model:receipt?.provider_response_model||null,request_gate_wait_ms:receipt?.request_gate_wait_ms??null,http_request_started_at:receipt?.http_request_started_at??null,...(receipt?.error?{error:receipt.error}:{}),...(http?{http_error:http}:{})});
    });
  }
}

export async function callModel(request, options={}) {
  if (!Array.isArray(request?.messages) || request.messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')) throw new Error('invalid_messages');
  // Keep 200 seconds for shared queue/backoff plus HTTP and accounting; the default fits 300-second callers.
  const deadline=Date.now()+modelTimeoutMs()+210000,config=loadModelConfig(),frozen=structuredClone(request),failures=[];
  if(options.thinkingMode!==undefined){
    if(!['enabled','disabled'].includes(options.thinkingMode))throw Error('invalid_thinking_mode');
    config.parameters={...config.parameters,enable_thinking:options.thinkingMode==='enabled',thinking:{type:options.thinkingMode},extra_body:{thinking:{type:options.thinkingMode}}};
  }
  for(let index=0;index<3;index++) {
    try {
      const receipt=await callOnce(frozen,options,config,deadline);
      if(failures.length)receipt.service_attempts=failures;
      return receipt;
    } catch(error) {
      if(!error.receipt&&error.message==='request_gate_call_deadline_exceeded')error.receipt={status:'failed',error:error.message,requested_model:config.model,http_request_started_at:null};
      const receipt=error.receipt;
      const throttled=receipt?.error==='model_http_429'&&receipt.http_error?.retryable===true&&receipt.http_error.type==='throttling_error';
      if(!throttled||index===2) {
        if(receipt&&failures.length)receipt.service_attempts=failures;
        if(throttled||error.message==='request_gate_call_deadline_exceeded')receipt.service_retry_exhausted=true;
        throw error;
      }
      failures.push(structuredClone(receipt));
    }
  }
}

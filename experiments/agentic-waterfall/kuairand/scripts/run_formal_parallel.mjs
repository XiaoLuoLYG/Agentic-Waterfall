// Run PR 16 formal_task.mjs across KuaiRand cases.
// Ranking, prompts, and per-task call order stay in formal_task.mjs.
// This process only runs several of those tasks at once. Each task still does
// update_state, then recommend. In-flight model calls are spread over the
// configured accounts, capped by each account's providerParallelLimit.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const scripts=dirname(fileURLToPath(import.meta.url));
const repo=resolve(scripts,'../../../..');
const data=resolve(scripts,'../data');
const formalTask=resolve(scripts,'../../unified/formal_task.mjs');
process.env.MODEL_CONFIG_FILE ??= resolve(data,'waterfall_config.local.json');
process.env.WATERFALL_MODEL_TIMEOUT_MS ??= '300000';
delete process.env.WATERFALL_ACCOUNT_INDEX;
if(process.env.OPENAI_API_KEY)throw Error('unset OPENAI_API_KEY so every configured account is used');

const {loadModelConfig}=await import('../../shared/model-client.mjs');
const {values}=parseArgs({options:{
  assignment:{type:'string',default:resolve(data,'window512/assignment.json')},
  output:{type:'string',default:'/tmp/kuairand-pr16'},
  concurrency:{type:'string'},
  limit:{type:'string'},
  thinking:{type:'string'},
}});
if(values.thinking!==undefined&&!['enabled','disabled'].includes(values.thinking))throw Error('invalid_thinking_mode');
const accounts=loadModelConfig().accounts;
if(!Array.isArray(accounts)||accounts.length<2)throw Error('expected multiple accounts in the KuaiRand model config');
const concurrency=values.concurrency===undefined?accounts.reduce((sum,account)=>sum+account.providerParallelLimit,0):Number(values.concurrency);
if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>128)throw Error('invalid_concurrency');
const limit=values.limit===undefined?undefined:Number(values.limit);
if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<1))throw Error('invalid_limit');

const cases=JSON.parse(readFileSync(values.assignment,'utf8')).cases;
if(!Array.isArray(cases)||!cases.length)throw Error('assignment has no cases');
const selected=limit===undefined?cases:cases.slice(0,limit);
const tasksDir=resolve(values.output,'tasks');
const resultsDir=resolve(values.output,'results');
mkdirSync(tasksDir,{recursive:true});
mkdirSync(resultsDir,{recursive:true});

const pending=selected.filter(item=>{
  const output=resolve(resultsDir,`${item.task_id.replaceAll(':','-')}.json`);
  return !existsSync(output);
});
console.log(JSON.stringify({
  accounts:accounts.length,
  limits:accounts.map(account=>account.providerParallelLimit),
  concurrency,
  selected:selected.length,
  pending:pending.length,
  skipped:selected.length-pending.length,
}));

const children=new Set();
let stop=false;
function stopSpawning(){stop=true;}
process.on('SIGINT',stopSpawning);
process.on('SIGTERM',stopSpawning);

function runOne(item){
  const safe=item.task_id.replaceAll(':','-');
  const configPath=resolve(tasksDir,`${safe}.json`);
  const output=resolve(resultsDir,`${safe}.json`);
  writeFileSync(configPath,JSON.stringify({id:item.task_id,dataset:'kuairand',behavior_statistics:true,input_path:item.path,...(values.thinking?{thinking_mode:values.thinking}:{})}));
  return new Promise(resolvePromise=>{
    const child=spawn(process.execPath,[formalTask,configPath,output],{cwd:repo,env:process.env,stdio:['ignore','pipe','pipe']});
    children.add(child);
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=chunk);
    child.stderr.on('data',chunk=>stderr+=chunk);
    child.on('close',code=>{
      children.delete(child);
      const line=stdout.trim().split('\n').at(-1)||'';
      if(code===0&&existsSync(output)){
        console.log(line||JSON.stringify({id:item.task_id,status:'written'}));
        resolvePromise(true);
        return;
      }
      console.error(JSON.stringify({id:item.task_id,status:'failed',exit_code:code,stderr:stderr.slice(-500)}));
      resolvePromise(false);
    });
  });
}

let cursor=0,failed=0,finished=0;
async function worker(){
  while(!stop){
    const index=cursor++;
    if(index>=pending.length)return;
    const ok=await runOne(pending[index]);
    finished++;
    if(!ok)failed++;
  }
}
await Promise.all(Array.from({length:Math.min(concurrency,pending.length)},()=>worker()));
if(stop)for(const child of children)child.kill('SIGTERM');
console.log(JSON.stringify({finished,failed,stopped:stop,pending:pending.length}));
if(failed||stop)process.exitCode=2;

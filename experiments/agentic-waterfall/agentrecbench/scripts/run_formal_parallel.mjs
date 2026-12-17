// Schedule formal_task.mjs across AgentRecBench short-term tasks.
// Ranking uses the KuaiRand fixed-candidate path. The benchmark tool protocol is not used.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const scripts=dirname(fileURLToPath(import.meta.url));
const repo=resolve(scripts,'../../../..');
const formalTask=resolve(scripts,'../../unified/formal_task.mjs');
const ownConfig=resolve(repo,'experiments/agentic-waterfall/agentrecbench/data/waterfall_config.local.json');
process.env.MODEL_CONFIG_FILE ??= existsSync(ownConfig)?ownConfig:resolve(repo,'experiments/agentic-waterfall/kuairand/data/waterfall_config.local.json');
process.env.WATERFALL_MODEL_TIMEOUT_MS ??= '300000';
delete process.env.WATERFALL_ACCOUNT_INDEX;
if(process.env.OPENAI_API_KEY)throw Error('unset OPENAI_API_KEY so every configured account is used');

const {loadModelConfig}=await import('../../shared/model-client.mjs');
const {values}=parseArgs({options:{
  source:{type:'string',default:process.env.AGENTRECBENCH_SOURCE_DIR||''},
  output:{type:'string',default:'/tmp/agentrecbench-formal'},
  concurrency:{type:'string'},
  limit:{type:'string'},
  thinking:{type:'string'},
  domain:{type:'string'},
}});
if(!values.source)throw Error('missing --source or AGENTRECBENCH_SOURCE_DIR');
const source=resolve(values.source);
if(values.thinking!==undefined&&!['enabled','disabled'].includes(values.thinking))throw Error('invalid_thinking_mode');
const domains=values.domain?values.domain.split(','):['amazon','goodreads','yelp'];
if(domains.some(domain=>!['amazon','goodreads','yelp'].includes(domain)))throw Error('invalid_domain');
const accounts=loadModelConfig().accounts;
if(!Array.isArray(accounts)||accounts.length<2)throw Error('expected multiple accounts in the model config');
const concurrency=values.concurrency===undefined?accounts.reduce((sum,account)=>sum+account.providerParallelLimit,0):Number(values.concurrency);
if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>128)throw Error('invalid_concurrency');
const limit=values.limit===undefined?Infinity:Number(values.limit);
if(values.limit!==undefined&&(!Number.isSafeInteger(limit)||limit<1))throw Error('invalid_limit');

const tasks=[];
for(const domain of domains){
  const taskDir=resolve(source,'task/short_term',domain);
  const dataDir=resolve(source,'short',domain);
  const indexFile=resolve(dataDir,'index.sqlite');
  if(!existsSync(indexFile))throw Error(`missing index for ${domain}: ${indexFile}`);
  for(let id=0;id<100 && tasks.length<limit;id++){
    const taskFile=resolve(taskDir,'tasks',`task_${id}.json`);
    if(!existsSync(taskFile))throw Error(`missing ${taskFile}`);
    tasks.push({
      id:`agentrecbench:short_term:${domain}:${id}`,
      dataset:'agentrecbench',
      domain,
      root:repo,
      task_id:String(id),
      task_file:taskFile,
      task_dir:taskDir,
      data_dir:dataDir,
      index_file:indexFile,
      behavior_statistics:true,
      ...(values.thinking?{thinking_mode:values.thinking}:{}),
    });
  }
}
const tasksDir=resolve(values.output,'tasks');
const resultsDir=resolve(values.output,'results');
mkdirSync(tasksDir,{recursive:true});
mkdirSync(resultsDir,{recursive:true});
const pending=tasks.filter(task=>!existsSync(resolve(resultsDir,`${task.id.replaceAll(':','-')}.json`)));
console.log(JSON.stringify({
  accounts:accounts.length,
  limits:accounts.map(account=>account.providerParallelLimit),
  concurrency,
  selected:tasks.length,
  pending:pending.length,
  skipped:tasks.length-pending.length,
}));

const children=new Set();
let stop=false;
function stopSpawning(){stop=true;}
process.on('SIGINT',stopSpawning);
process.on('SIGTERM',stopSpawning);

function runOne(task){
  const safe=task.id.replaceAll(':','-');
  const configPath=resolve(tasksDir,`${safe}.json`);
  const output=resolve(resultsDir,`${safe}.json`);
  writeFileSync(configPath,JSON.stringify(task));
  return new Promise(done=>{
    const child=spawn(process.execPath,[formalTask,configPath,output],{cwd:repo,env:process.env,stdio:['ignore','pipe','pipe']});
    children.add(child);
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=chunk);
    child.stderr.on('data',chunk=>stderr+=chunk);
    child.on('close',code=>{
      children.delete(child);
      const line=stdout.trim().split('\n').at(-1)||'';
      if(code===0&&existsSync(output)){
        console.log(line||JSON.stringify({id:task.id,status:'written'}));
        done(true);
        return;
      }
      console.error(JSON.stringify({id:task.id,status:'failed',exit_code:code,stderr:stderr.slice(-500)}));
      done(false);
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
await Promise.all(Array.from({length:Math.min(concurrency,Math.max(pending.length,1))},()=>worker()));
if(stop)for(const child of children)child.kill('SIGTERM');
console.log(JSON.stringify({finished,failed,stopped:stop,pending:pending.length}));
if(failed||stop)process.exitCode=2;

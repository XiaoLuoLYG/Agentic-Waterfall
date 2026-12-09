// Schedule formal_task.mjs across the MIND-small task list.
// Ranking stays in formal_task.mjs. This process only runs tasks concurrently.
import {spawn} from 'node:child_process';
import {createReadStream, existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const scripts=dirname(fileURLToPath(import.meta.url));
const repo=resolve(scripts,'../../../..');
const formalTask=resolve(scripts,'../../unified/formal_task.mjs');
process.env.MODEL_CONFIG_FILE ??= resolve(repo,'experiments/agentic-waterfall/kuairand/data/waterfall_config.local.json');
process.env.WATERFALL_MODEL_TIMEOUT_MS ??= '300000';
delete process.env.WATERFALL_ACCOUNT_INDEX;
delete process.env.MIND_LIMIT;
if(process.env.OPENAI_API_KEY)throw Error('unset OPENAI_API_KEY so every configured account is used');

const {loadModelConfig}=await import('../../shared/model-client.mjs');
const {values}=parseArgs({options:{
  tasks:{type:'string',default:'/Users/zhangshining/Desktop/Agentic-Waterfall/1106/mind-waterfall-small/tasks.jsonl'},
  input:{type:'string',default:'/Users/zhangshining/Desktop/Agentic-Waterfall/1118/nrms/data/prepared/mind-small-dev-full.jsonl'},
  output:{type:'string',default:'/tmp/mind-small-pr16'},
  concurrency:{type:'string'},
  limit:{type:'string'},
  thinking:{type:'string'},
}});
if(values.thinking!==undefined&&!['enabled','disabled'].includes(values.thinking))throw Error('invalid_thinking_mode');
const accounts=loadModelConfig().accounts;
if(!Array.isArray(accounts)||accounts.length<2)throw Error('expected multiple accounts in the model config');
const concurrency=values.concurrency===undefined?accounts.reduce((sum,account)=>sum+account.providerParallelLimit,0):Number(values.concurrency);
if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>128)throw Error('invalid_concurrency');
const limit=values.limit===undefined?Infinity:Number(values.limit);
if(values.limit!==undefined&&(!Number.isSafeInteger(limit)||limit<1))throw Error('invalid_limit');

const tasks=[];
for await (const line of createInterface({input:createReadStream(values.tasks)})){
  if(!line.trim())continue;
  const task=JSON.parse(line);
  task.input_path=values.input;
  task.behavior_statistics=true;
  if(values.thinking)task.thinking_mode=values.thinking;
  tasks.push(task);
  if(tasks.length>=limit)break;
}
const tasksDir=resolve(values.output,'tasks');
const resultsDir=resolve(values.output,'results');
mkdirSync(tasksDir,{recursive:true});
mkdirSync(resultsDir,{recursive:true});
const pending=tasks.filter(task=>!existsSync(resolve(resultsDir,`${task.id}.json`)));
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
  const configPath=resolve(tasksDir,`${task.id}.json`);
  const output=resolve(resultsDir,`${task.id}.json`);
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
await Promise.all(Array.from({length:Math.min(concurrency,pending.length)},()=>worker()));
if(stop)for(const child of children)child.kill('SIGTERM');
console.log(JSON.stringify({finished,failed,stopped:stop,pending:pending.length}));
if(failed||stop)process.exitCode=2;

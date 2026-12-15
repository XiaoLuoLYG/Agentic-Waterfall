import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFeed} from '../lib/waterfall/reader.mjs';
import {edition} from '../lib/waterfall/reader-edition.mjs';
import {existsSync} from 'node:fs';

test('initial recommendations are readable original links with packaged artwork',async()=>{
  const shouldNotCall=()=>assert.fail('provider called');
  const {cards,sources}=await readFeed({},shouldNotCall,shouldNotCall);
  assert.deepEqual(sources,{});
  assert.equal(cards.length,edition.length);
  assert.equal(new Set(cards.map(row=>row.url)).size,cards.length);
  assert.equal(new Set(cards.map(row=>row.id)).size,cards.length);
  assert.deepEqual(cards.slice(0,3).map(x=>x.id),['webb','basketball','wave']);
  for(const item of cards){
    assert.ok(item.summary&&item.title&&item.source);
    assert.equal(new URL(item.url).protocol,'https:');
    if(item.cover)assert.ok(existsSync(new URL('../public/reading/'+item.cover+'.webp',import.meta.url)));
  }
});

test('filtering and free-text intent go through the shared action engine',async()=>{
  assert.equal((await readFeed({text:'相机买好了，想学拍篮球。'})).cards[0].id,'basketball');
  assert.ok((await readFeed({topic:'艺术'})).cards.every(x=>x.topic==='艺术'));
  assert.ok((await readFeed({text:'想了解生成式 AI'})).cards.some(x=>x.topic==='AI'));
  assert.deepEqual((await readFeed({text:'ff3ab3292xyz'})).cards,[]);
});

test('feedback changes the next selection and remains isolated across readers',async()=>{
  const response=await readFeed({hidden:['webb'],more:['wave'],saved:['basketball']});
  assert.equal(response.cards[0].topic,'艺术');
  assert.ok(!response.cards.some(row=>row.id==='webb'));
  assert.equal((await readFeed({})).cards[0].id,'webb');
});

test('online access is explicit and limited to the built-in sources',async()=>{
  const seen=[];
  const fetch=async args=>{
    seen.push(args.source);
    assert.equal(args.query,'webb');
    return args.source==='hackernews'?{status:'failed',items:[]}:
      {status:'ok',items:[{id:'one',title:'A telescope',url:'https://example.org/',summary:'Light'}]};
  };
  await readFeed({text:'webb'},fetch);
  assert.deepEqual(seen,[]);
  const result=await readFeed({text:'webb',online:true},fetch);
  assert.deepEqual(seen.sort(),['hackernews','wikipedia']);
  assert.equal(result.cards[0].source,'维基百科');
  assert.equal(result.sources.hackernews,'failed');
});

test('fresh reading uses allowed outlets and retains an honest empty state',async()=>{
  const rows=['https://sspai.com/post/1','https://unrelated.example','http://www.ithome.com/foo'];
  const {cards}=await readFeed({topic:'最新'},null,async()=>({status:'ok',items:rows.map((url,i)=>({
    id:'sample'+i,url,title:'entry '+i,summary:'&lt;p&gt;text&lt;/p&gt;',published_at:'2025-01-0'+(i+1)
  }))}));
  assert.deepEqual(cards.map(x=>x.source),['IT 之家','少数派']);
  assert.ok(cards.every(x=>x.summary==='text'));
  assert.ok(cards.every(x=>x.url.startsWith('https://')));
  const result=await readFeed({topic:'最新'},null,async()=>({status:'failed',items:[]}));
  assert.deepEqual(result.cards,[]);
  assert.equal(result.sources.cnnews,'failed');
});

test('no arbitrary source addresses or account identifiers in reader requests',async()=>{
  for(const input of [{online:1},{userId:'other'},{url:'https://example.org'},{text:'x'.repeat(121)},
      {read:[false]},{topic:'not-a-topic'},{hidden:Array(101).fill('test')}]){
    await assert.rejects(readFeed(input),{status:400});
  }
});

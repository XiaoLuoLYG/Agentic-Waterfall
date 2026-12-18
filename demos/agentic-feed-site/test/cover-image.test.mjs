import test from 'node:test';
import assert from 'node:assert/strict';
import {attachCovers,derivedCover} from '../lib/waterfall/cover-image.mjs';

const json=(body,status=200)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}}));

test('direct covers are derived without a request',()=>{
 assert.equal(derivedCover({source:'youtube',url:'https://www.youtube.com/watch?v=abcdefghijk'}), 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
 assert.equal(derivedCover({source:'nasa-media',url:'https://images.nasa.gov/details/ABC_1'}), 'https://images-assets.nasa.gov/video/ABC_1/ABC_1~thumb.jpg');
 assert.equal(derivedCover({source:'bilibili',image_url:'http://i0.hdslb.com/a.jpg',url:'https://www.bilibili.com/video/BV1xx411c7mD'}), 'https://i0.hdslb.com/a.jpg');
 assert.equal(derivedCover({source:'wikipedia-zh',url:'https://zh.wikipedia.org/wiki/Example'}), '');
});

test('remote covers are resolved once and text cards are left unchanged',async()=>{
 const calls=[];
 const fetchImpl=async(url,options)=>{
  calls.push(String(url));
  if(String(url).endsWith('/finger/spi'))return json({data:{b_3:'buvid-3',b_4:'buvid-4'}});
  if(String(url).includes('bvid=BV1xx411c7mD'))return json({data:{pic:'http://i1.hdslb.com/bfs/archive/cover.jpg'}});
  if(String(url).endsWith('/api/v1/videos/f1d83fbf-62c2-4f8f-a4c3-41c82dfb37c5'))return json({thumbnailPath:'/lazy-static/thumbnails/cover.jpg'});
  if(String(url)==='https://gql.twitch.tv/gql'){assert.equal(JSON.parse(options.body).variables.slug,'ClipSlug');return json({data:{clip:{thumbnailURL:'https://static-cdn.jtvnw.net/clip.jpg'}}});}
  return json({},404);
 };
 const items=await attachCovers([
  {source:'bilibili',modality:'video',url:'https://www.bilibili.com/video/BV1xx411c7mD',title:'视频'},
  {source:'peertube',modality:'video',url:'https://videos.example/videos/watch/f1d83fbf-62c2-4f8f-a4c3-41c82dfb37c5'},
  {source:'twitch',modality:'video',url:'https://clips.twitch.tv/ClipSlug'},
  {source:'wikipedia-zh',modality:'text',url:'https://zh.wikipedia.org/wiki/Example'},
 ],fetchImpl);
 assert.equal(items[0].image_url,'https://i1.hdslb.com/bfs/archive/cover.jpg');
 assert.equal(items[1].image_url,'https://videos.example/lazy-static/thumbnails/cover.jpg');
 assert.equal(items[2].image_url,'https://static-cdn.jtvnw.net/clip.jpg');
 assert.equal(items[3].image_url,undefined);
 const again=await attachCovers(items.map(({image_url,...item})=>item),()=>{throw Error('cached cover was requested again');});
 assert.deepEqual(again.map(item=>item.image_url),items.map(item=>item.image_url));
 assert.equal(calls.length,4);
});

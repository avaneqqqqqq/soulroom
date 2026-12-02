import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as yandex from './providers/yandex.mjs';
const originalFetch=globalThis.fetch;
test.afterEach(()=>globalThis.fetch=originalFetch);
test('Yandex loads 675 likes newest first even when metadata returns reverse order',async()=>{
 yandex.configure({token:'fixture-session'});let libraryReads=0;
 globalThis.fetch=async url=>{
  const u=new URL(url);let result;
  if(u.pathname==='/account/status')result={account:{uid:123}};
  else if(u.pathname.endsWith('/likes/tracks')){libraryReads++;result={library:{tracks:Array.from({length:675},(_,i)=>({id:String(i+1),albumId:1,timestamp:new Date(1700000000000+i*1000).toISOString()}))}}}
  else {assert.equal(u.pathname,'/tracks');result=u.searchParams.get('trackIds').split(',').reverse().map(id=>({id:id.split(':')[0],title:'Song',artists:[{name:'Artist'}],albums:[{id:1}],durationMs:180000,available:true}))}
  return Response.json({result});
 };
 let cursor='',items=[];do{const page=await yandex.likesPage(100,cursor);items.push(...page.items);cursor=page.nextCursor}while(cursor);
 assert.equal(items.length,675);assert.equal(new Set(items.map(t=>t.id)).size,675);
 assert.equal(String(items[0].sourceId),'675');assert.equal(String(items.at(-1).sourceId),'1');assert.equal(libraryReads,1);
});
test('failed metadata page rejects, so the cursor cannot silently skip 50 likes',async()=>{
 yandex.configure({token:'fixture-other-session'});
 globalThis.fetch=async url=>{const u=new URL(url);if(u.pathname==='/account/status')return Response.json({result:{account:{uid:124}}});if(u.pathname.endsWith('/likes/tracks'))return Response.json({result:{library:{tracks:[{id:'1',albumId:1}]}}});return new Response('',{status:401})};
 await assert.rejects(yandex.likesPage(100,''));
});
test('favorites append pages without resetting the first page; failed next page retains retry cursor',async()=>{
 const source=fs.readFileSync(new URL('../dist/favorites.js',import.meta.url),'utf8');
 const group={items:[],loading:false,loaded:false,cursor:null,done:false};let calls=0;
 const ctx={backend:true,page:'favorites',favoriteGroups:{yandex:group},renderFavorites(){},api:async()=>{calls++;if(calls===3)throw Error('temporary network failure');return {groups:[{source:'yandex',items:[{id:String(calls)}],nextCursor:String(calls*100)}]}}};
 vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('async function loadFavoriteSource'),source.indexOf('function renderFavorites()')),ctx);
 await ctx.loadFavoriteSource('yandex');await ctx.loadFavoriteSource('yandex',false,true);await ctx.loadFavoriteSource('yandex',false,true);
 assert.deepEqual(Array.from(group.items,t=>t.id),['1','2']);assert.equal(group.cursor,'200');assert.equal(group.done,false);assert.match(group.error,/network/);
});

test('radio continuation is scoped to the selected genre and reset on account change',async()=>{
 yandex.configure({token:'fixture-rotor-session'});const urls=[];
 globalThis.fetch=async url=>{urls.push(new URL(url));return Response.json({result:{batchId:'batch',sequence:[{track:{id:'42',title:'Song',artists:[{name:'Artist'}],albums:[],durationMs:180000,available:true}}]}})};
 await yandex.feedback({type:'skip',sourceId:'42',station:'genre:allrock',position:10});
 await yandex.wave(5,'genre:allrock',{rounds:1});assert.equal(urls.at(-1).searchParams.get('queue'),'42');
 await yandex.wave(5,'genre:pop',{rounds:1});assert.equal(urls.at(-1).searchParams.has('queue'),false);
 yandex.configure({token:'fixture-next-account'});await yandex.wave(5,'genre:allrock',{rounds:1});assert.equal(urls.at(-1).searchParams.has('queue'),false);
});

test('favorite libraries load every page in the background without any scroll event',async()=>{const source=fs.readFileSync(new URL('../dist/favorites.js',import.meta.url),'utf8'),g={items:[],loading:false,loaded:false,cursor:null,done:false,error:'',cached:false};let calls=0;const ctx={backend:true,page:'home',favoriteGroups:{soundcloud:g},renderFavorites(){},api:async url=>{calls++;const offset=Number(new URL('http://local/'+url).searchParams.get('cursor')||0);return {groups:[{source:'soundcloud',items:Array.from({length:Math.min(100,675-offset)},(_,i)=>({id:String(offset+i)})),total:675,nextCursor:offset+100<675?String(offset+100):null}]}}};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('async function loadFavoriteSource'),source.indexOf('const renderBeforeFavorites=')),ctx);await Promise.all([ctx.loadFavoriteLibrary('soundcloud'),ctx.loadFavoriteLibrary('soundcloud')]);assert.equal(calls,7);assert.equal(g.items.length,675);assert.equal(g.done,true);assert.equal(g.total,675);});

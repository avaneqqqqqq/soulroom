import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {EventEmitter} from 'node:events';
import * as yandex from './providers/yandex.mjs';
test('modern radio excludes received tracks and preserves a partial page',async()=>{
 const original=globalThis.fetch;let calls=0;
 yandex.configure({token:'fixture-modern-session'});
 globalThis.fetch=async(url,options)=>{
  calls++;const body=JSON.parse(options.body);if(calls===1)assert.deepEqual(body.seeds,['genre:pop']);else assert.deepEqual(body.queue,['1','2','3','4','5']);
  return Response.json({result:{radioSessionId:'fixture-session',batchId:'fixture-batch',sequence:Array.from({length:5},(_,i)=>({track:{id:String(i+1+(calls-1)*5),title:'Fixture',artists:[{name:'Artist'}],durationMs:180000,albums:[]}}))}});
 };
 try{
  const first=await yandex.wave(2,'genre:pop'),rest=await yandex.wave(20,'genre:pop');assert.equal(calls,1);assert.equal(first.items.length,2);assert.equal(rest.items.length,3);
  const next=await yandex.wave(20,'genre:pop');assert.equal(calls,2);assert.equal(next.items.length,5);assert.equal(next.items[0].radioSessionId,'fixture-session');
  assert.equal(new Set([...first.items,...rest.items,...next.items].map(t=>t.id)).size,10);
 }finally{globalThis.fetch=original}
});
test('incomplete media cannot be accepted as a complete cached file',async()=>{
 const source=fs.readFileSync(new URL('./index.mjs',import.meta.url),'utf8'),context={Buffer,Error,Promise};vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('function collectStream('),source.indexOf('function rememberBuffer(')),context);
 const stream=new EventEmitter();stream.headers={'content-length':'100'};const result=context.collectStream(stream);
 stream.emit('data',Buffer.alloc(40));stream.emit('end');await assert.rejects(result,/Incomplete audio/);
 const aborted=new EventEmitter();aborted.headers={};const transfer=context.collectStream(aborted);aborted.emit('aborted');await assert.rejects(transfer,/interrupted/);
});
test('a discarded upstream response cannot crash the server on a later socket error',async()=>{
 const source=fs.readFileSync(new URL('./index.mjs',import.meta.url),'utf8');const upstream=new EventEmitter();upstream.headers={};upstream.statusCode=200;
 const request=new EventEmitter();request.setTimeout=()=>{};request.destroy=()=>{};
 const transport={get(_url,_options,callback){queueMicrotask(()=>callback(upstream));return request}};
 const ctx={URL,http:transport,https:transport,setTimeout,clearTimeout,Error,Promise};vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function requestUpstream('),source.indexOf('async function openMedia(')),ctx);
 await ctx.requestUpstream('http://127.0.0.1/fixture',{},0,false);
 assert.doesNotThrow(()=>upstream.emit('error',Error('late disconnect')));
});

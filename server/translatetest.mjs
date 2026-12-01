import test from 'node:test';import assert from 'node:assert/strict';import {translateLines} from './translate.mjs';
test('translation retains line order, caches repeats and never sends more than 500 UTF-8 bytes',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async url=>{calls++;const u=new URL(url);assert.equal(u.origin,'https://api.mymemory.translated.net');assert.equal(u.pathname,'/get');assert.ok(Buffer.byteLength(u.searchParams.get('q'))<=500);return Response.json({responseStatus:200,responseData:{translatedText:'translated'}})};
 try{const result=await translateLines(['hello fixture','hello fixture','ю'.repeat(280)],'en');assert.equal(result.lines.length,3);assert.equal(result.lines[0],result.lines[1]);assert.equal(calls,3);await assert.rejects(translateLines(['x'],'bad'),{code:'BAD_REQUEST'})}finally{globalThis.fetch=original}
});

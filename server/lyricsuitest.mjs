/** Current soulroom lyrics UI: isolated responses, no accounts, audio or network. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/experience.js',import.meta.url),'utf8');
function harness(){
 const nodes=new Map(),requests=[];
 const ctx={URLSearchParams,Number,Array,String,backend:true,focusOpen:true,lyricsVersion:0,lyricsLines:[],current:{id:'test:a',source:'test',sourceId:'a',title:'A',artists:['Artist']},audio:{duration:180},artist:t=>t.artists.join(', '),voiceText:(_k,f)=>f,renderLyrics(){},$:s=>{if(!nodes.has(s))nodes.set(s,{textContent:'',dataset:{}});return nodes.get(s)},api:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject}))};
 vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('async function loadLyrics('),source.indexOf('function parseLocalLrc(')),ctx);
 return {ctx,nodes,requests};
}
test('a late response from a previous track cannot replace current lyrics',async()=>{
 const h=harness(),first=h.ctx.loadLyrics();h.ctx.current={...h.ctx.current,id:'test:b',sourceId:'b',title:'B'};const second=h.ctx.loadLyrics();
 h.requests[1].resolve({synced:[{time:4,text:'Current'}]});await second;
 h.requests[0].resolve({synced:[{time:1,text:'Stale'}]});await first;
 assert.equal(h.ctx.lyricsLines[0].text,'Current');
});
test('closing or clearing the player ignores a pending lyrics response',async()=>{
 const h=harness(),pending=h.ctx.loadLyrics();h.ctx.current=null;h.ctx.focusOpen=false;h.requests[0].resolve({plain:'Old text'});await pending;assert.equal(h.ctx.lyricsLines.length,0);
});
test('retry requests fresh lyrics and keeps plain text unsynchronized',async()=>{
 const h=harness(),first=h.ctx.loadLyrics();h.requests[0].reject(Error('network'));await first;assert.match(h.nodes.get('#lyricsStatus').textContent,/не загрузился/);
 const retry=h.ctx.loadLyrics(true);assert.match(h.requests[1].url,/fresh=1/);h.requests[1].resolve({plain:'Line one\nLine two'});await retry;assert.equal(h.ctx.lyricsLines.length,2);assert.equal(h.ctx.lyricsLines[0].time,null);
});
test('instrumental responses do not retain words from the previous track',async()=>{
 const h=harness();h.ctx.lyricsLines=[{time:1,text:'Previous'}];const p=h.ctx.loadLyrics();assert.equal(h.ctx.lyricsLines.length,0);h.requests[0].resolve({instrumental:true});await p;assert.equal(h.ctx.lyricsLines.length,0);assert.match(h.nodes.get('#lyricsStatus').textContent,/Инструментальный/);
});

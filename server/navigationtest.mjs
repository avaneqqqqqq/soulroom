import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const code=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
function fixture(){const queue=Array.from({length:8},(_,i)=>({id:String(i),playable:true}));const ctx={audio:{currentTime:42},queue,current:queue[0],shuffle:true,Math,window:{},playbackHistory:[queue[0]],historyPosition:0,historyNavigation:false,shuffleBag:[],shuffleSignature:'',play(t){if(!this.historyNavigation){this.playbackHistory=this.playbackHistory.slice(0,this.historyPosition+1);this.playbackHistory.push(t);this.historyPosition=this.playbackHistory.length-1}this.historyNavigation=false;this.current=t;return t}};ctx.play=ctx.play.bind(ctx);ctx.seekTrack=t=>ctx.audio.currentTime=t;vm.createContext(ctx);vm.runInContext(code.slice(code.indexOf('function step(dir){'),code.indexOf("$('#play').onclick",code.indexOf('function step(dir){'))),ctx);return ctx}
test('shuffle visits every other track before repeating and back retraces actual history',()=>{
 const c=fixture(),heard=[c.current.id];for(let i=0;i<7;i++){c.step(1);heard.push(c.current.id)}assert.equal(new Set(heard).size,8);
 c.step(-1);assert.equal(c.current.id,heard[6]);c.step(-1);assert.equal(c.current.id,heard[5]);c.step(1);assert.equal(c.current.id,heard[6]);
});
test('excluded and unavailable tracks are not selected automatically',()=>{
 const c=fixture();c.window.soulBlocked=t=>t.id==='3';c.queue[4].playable=false;
 for(let i=0;i<30;i++){c.step(1);assert.notEqual(c.current.id,'3');assert.notEqual(c.current.id,'4')}
});

test('back at the start of history restarts the current song instead of inventing a previous track',()=>{const c=fixture();c.step(-1);assert.equal(c.current.id,'0');assert.equal(c.audio.currentTime,0)});

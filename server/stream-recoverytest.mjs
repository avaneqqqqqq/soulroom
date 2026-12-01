import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const code=fs.readFileSync(new URL('../dist/stream-recovery.js',import.meta.url),'utf8');
function setup(source='yandex'){
 const audio=new EventTarget();Object.assign(audio,{src:'http://127.0.0.1:5288/api/stream/'+source+'/42?aac=1',paused:false,ended:false,currentTime:236,error:{code:source==='soundcloud'?3:2},loads:0,plays:0,
 load(){this.loads++;this.currentTime=0;this.paused=true;this.dispatchEvent(new Event('emptied'))},play(){this.plays++;this.paused=false;return Promise.resolve()}});
 const ctx={audio,current:{id:'fixture',source},URL,location:{href:'http://127.0.0.1:5288/',origin:'http://127.0.0.1:5288'},setTimeout:()=>1,clearTimeout(){},Date,sync(){}};vm.createContext(ctx);vm.runInContext(code,ctx);return audio;
}
test('a broken stream reopens at the same position, with a bounded retry count',()=>{
 const audio=setup();audio.dispatchEvent(new Event('error'));assert.equal(audio.loads,1);
 audio.dispatchEvent(new Event('loadedmetadata'));assert.equal(audio.currentTime,236);assert.equal(audio.plays,1);
 audio.dispatchEvent(new Event('error'));audio.dispatchEvent(new Event('loadedmetadata'));audio.dispatchEvent(new Event('error'));assert.equal(audio.loads,2);
});
test('SoundCloud decoding failure selects the MP3 conversion path',()=>{
 const audio=setup('soundcloud');audio.dispatchEvent(new Event('error'));assert.equal(new URL(audio.src).searchParams.get('aac'),'0');
});

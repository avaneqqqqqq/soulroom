import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
for(const signal of ['warming','refilling'])test(signal+': automatic wave polls retain their retry budget and preserve visible tracks',async()=>{
 const code=fs.readFileSync(new URL('../dist/wave.js',import.meta.url),'utf8');let scheduled=0;
 const ctx={URLSearchParams,AbortSignal,AbortController,backend:true,waveLoading:false,waveWarmRetries:11,waveGeneration:0,waveStation:'genre:allrock',waveSources:['yandex'],waveItems:[{id:'existing'}],waveBatches:new Map(),waveActive:false,page:'wave',renderWave(){},fetch:async()=>({ok:true,json:async()=>({items:[],[signal]:true})}),setTimeout(){scheduled++}};
 vm.createContext(ctx);vm.runInContext(code.slice(code.indexOf('async function loadWave('),code.indexOf('const loadWaveCore=')),ctx);
 await ctx.loadWave({fresh:true,append:true,retry:true});assert.equal(ctx.waveWarmRetries,12);assert.equal(scheduled,1);assert.equal(ctx.waveItems[0].id,'existing');
 await ctx.loadWave({fresh:true,append:true,retry:true});assert.equal(scheduled,1,'automatic polls stop after the budget; fresh flag must not reset it');
});

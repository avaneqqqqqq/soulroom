import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const filename = new URL('./wave.mjs', import.meta.url);
const code = fs.readFileSync(filename, 'utf8')
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/\bexport /g, '')
  .replaceAll('fileURLToPath(import.meta.url)', JSON.stringify(path.resolve('server/wave.mjs')));
const timers = new Set();
let diskReads = 0;
const context = {
  fs: { existsSync: () => false, mkdirSync() {}, writeFileSync() {} }, path, process,
  store: { log() {}, getHistory: () => [{ track: { id: 'history', artists: ['Artist'] } }], getFeedback: () => [] },
  libraryCache: { loadWave() { diskReads++; return { items: [{ id: 'old' }] }; } },
  setTimeout(fn, ms) { const t = setTimeout(() => { timers.delete(t); fn(); }, context.fastDeadline&&ms===7000?8:ms); timers.add(t); if(context.fastDeadline)t.unref=()=>t; return t; },
  clearTimeout(t) { clearTimeout(t); timers.delete(t); },
};
vm.runInNewContext(code + '\nthis.api = { bind, readyBatch, prepareWave, getWave, wasSeen };', context);
const { api } = context;
let searches = 0;
const tracks = Array.from({ length: 50 }, (_, i) => ({ id: `sc:${i}`, source: 'soundcloud', sourceId: String(i), title: `track ${i}`, artists: ['Artist'], duration: 193, playable: true }));
api.bind({ soundcloud: { status: async () => ({ connected: true }), search: async () => { searches++; return tracks; } } });
const station = 'test:station';
const key = `${station}|soundcloud`;
try {
  assert.equal(api.readyBatch(key, 2), null);
  assert.equal(diskReads, 0, 'a disk snapshot must never masquerade as a prepared fresh batch');
  const [one, same] = await Promise.all([api.prepareWave(2, station, ['soundcloud']), api.prepareWave(2, station, ['soundcloud'])]);
  assert.equal(searches, 1, 'concurrent preparation shares one provider request');
  assert.equal(one.items[0].id, same.items[0].id);
  assert.equal(api.wasSeen(station, one.items[0].id), false, 'background preparation must not consume unheard tracks');
  const first = api.readyBatch(key, 2);
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].duration, 193);
  assert.equal(first.items[0].artists[0], 'Artist');
  assert.equal(api.wasSeen(station, first.items[0].id), true);
  assert.equal(api.readyBatch(key, 2), null, 'a prepared batch is consumed exactly once');
  await api.prepareWave(2, station, ['soundcloud']);
  const next = api.readyBatch(key, 2);
  assert.ok(next.items.every((t) => !first.items.some((old) => old.id === t.id)), 'same search results must yield unseen tracks, not repeat the first page');

  api.bind({yandex:{wave:async()=>({items:tracks.slice(0,2),batchId:'fixture'})}});
  await api.prepareWave(2,'test:exhausted',['yandex']);
  api.readyBatch('test:exhausted|yandex',2);
  const exhausted=await api.prepareWave(2,'test:exhausted',['yandex']);
  assert.equal(exhausted.items.length,0);
  assert.equal(exhausted.refilling,true,'an all-duplicate batch is not the end of the recommendation stream');
  context.fastDeadline=true;
  let finishLate,calls=0;
  const late=new Promise(resolve=>finishLate=resolve);
  api.bind({yandex:{wave:()=>{calls++;return late}}});
  const lateStation='genre:late-fixture';
  const delayed=await api.prepareWave(5,lateStation,['yandex']);
  assert.equal(delayed.perSource[0].late,true);
  await api.prepareWave(5,lateStation,['yandex']);
  assert.equal(calls,1,'polling a late source must reuse its active request');
  finishLate({items:[{...tracks[0],id:'ym:late',source:'yandex'}],batchId:'late-batch'});
  await new Promise(resolve=>setImmediate(resolve));
  const delivered=api.readyBatch(lateStation+'|yandex',5);
  assert.equal(delivered.items.length,1,'late result remains available for the next request');
  assert.equal(delivered.batchId,'late-batch','late batches retain feedback identity');
  console.log('Wave lifecycle: normal, concurrent and delayed-source checks passed');
} finally {
  for (const timer of timers) clearTimeout(timer);
}

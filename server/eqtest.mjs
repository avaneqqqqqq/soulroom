import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../dist/equalizer.js', import.meta.url), 'utf8');

/* ------------------------------------------------------------------------- */
/* Настоящие коэффициенты биквадов (RBJ cookbook) + АЧХ.
   Фейковый AudioContext именно СЧИТАЕТ фильтры, а не имитирует «gain в дБ»,
   поэтому тест видит ту же АЧХ, что и настоящий Web Audio.                    */
/* ------------------------------------------------------------------------- */
const FS = 48000;
function biquadCoefficients(type, freq, Q, gainDb, sampleRate = FS) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.49)) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  if (type === 'peaking') {
    const alpha = sin / (2 * Math.max(0.0001, Q));
    const b0 = 1 + alpha * A;
    const b1 = -2 * cos;
    const b2 = 1 - alpha * A;
    const a0 = 1 + alpha / A;
    const a1 = -2 * cos;
    const a2 = 1 - alpha / A;
    return { b0, b1, b2, a0, a1, a2 };
  }
  if (type === 'lowshelf') {
    const alpha = (sin / 2) * Math.sqrt(2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    const b0 = A * (A + 1 - (A - 1) * cos + twoSqrtAAlpha);
    const b1 = 2 * A * (A - 1 - (A + 1) * cos);
    const b2 = A * (A + 1 - (A - 1) * cos - twoSqrtAAlpha);
    const a0 = A + 1 + (A - 1) * cos + twoSqrtAAlpha;
    const a1 = -2 * (A - 1 + (A + 1) * cos);
    const a2 = A + 1 + (A - 1) * cos - twoSqrtAAlpha;
    return { b0, b1, b2, a0, a1, a2 };
  }
  if (type === 'highshelf') {
    const alpha = (sin / 2) * Math.sqrt(2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    const b0 = A * (A + 1 + (A - 1) * cos + twoSqrtAAlpha);
    const b1 = -2 * A * (A - 1 + (A + 1) * cos);
    const b2 = A * (A + 1 + (A - 1) * cos - twoSqrtAAlpha);
    const a0 = A + 1 - (A - 1) * cos + twoSqrtAAlpha;
    const a1 = 2 * (A - 1 - (A + 1) * cos);
    const a2 = A + 1 - (A - 1) * cos - twoSqrtAAlpha;
    return { b0, b1, b2, a0, a1, a2 };
  }
  return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
}
function magnitude(type, freq, Q, gainDb, atHz) {
  const { b0, b1, b2, a0, a1, a2 } = biquadCoefficients(type, freq, Q, gainDb);
  const w = (2 * Math.PI * atHz) / FS;
  const cw = Math.cos(w), sw = Math.sin(w);
  const cw2 = Math.cos(2 * w), sw2 = Math.sin(2 * w);
  const nr = b0 + b1 * cw + b2 * cw2;
  const ni = -(b1 * sw + b2 * sw2);
  const dr = a0 + a1 * cw + a2 * cw2;
  const di = -(a1 * sw + a2 * sw2);
  return Math.hypot(nr, ni) / Math.hypot(dr, di);
}
const dB = (m) => 20 * Math.log10(Math.max(1e-12, m));

/* ------------------------------------------------------------------------- */
/* Фейковый DOM/AudioContext, достаточный, чтобы загрузить модуль целиком.     */
/* ------------------------------------------------------------------------- */
class Param {
  constructor(value = 0) { this.value = value; this.calls = []; }
  cancelScheduledValues() {}
  setTargetAtTime(v) { this.calls.push(v); this.value = v; }
}
class Node {
  constructor(kind = 'gain') {
    this.kind = kind;
    this.gain = new Param(kind === 'filter' ? 0 : 1);
    this.frequency = new Param(1000);
    this.Q = new Param(1);
    this.type = 'peaking';
    this.connections = [];
    this.disconnected = false;
  }
  connect(target, output, input) {
    if (!target) throw new Error('connect: no target');
    this.connections.push({ target, output, input });
    return target;
  }
  disconnect() { this.connections = []; this.disconnected = true; }
  getFrequencyResponse(freqs, mag, phase) {
    for (let i = 0; i < freqs.length; i += 1) {
      mag[i] = magnitude(this.type, this.frequency.value, this.Q.value, this.gain.value, freqs[i]);
      if (phase) phase[i] = 0;
    }
  }
  getFloatTimeDomainData(buffer) { buffer.fill(this.kind === 'analyser' ? this.sample : 0); }
  getFloatFrequencyData(buffer) { buffer.fill(-100); }
}
class Context {
  constructor() {
    this.sampleRate = FS;
    this.currentTime = 0;
    this.state = 'running';
    this.destination = new Node('destination');
    this.mediaSources = 0;
    this.analyserSample = 0;
    this.failOnCreateGain = false;
    this.failOnMediaSource = false;
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createMediaElementSource() {
    if (this.failOnMediaSource) throw new Error('InvalidStateError: element already connected');
    this.mediaSources += 1;
    return new Node('source');
  }
  createGain() { if (this.failOnCreateGain) throw new Error('boom'); return new Node('gain'); }
  createBiquadFilter() { return new Node('filter'); }
  createChannelSplitter() { return new Node('splitter'); }
  createChannelMerger() { return new Node('merger'); }
  createAnalyser() { const n = new Node('analyser'); n.fftSize = 1024; n.frequencyBinCount = 512; return n; }
  createConvolver() { return new Node('convolver'); }
  createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: (i) => data[i], length, numberOfChannels: channels }; }
  createDynamicsCompressor() {
    const n = new Node('compressor');
    for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[key] = new Param(0);
    return n;
  }
}
class FakeDialog {
  constructor() { this.open = false; this.modal = false; this.innerHTML = ''; this.showModalCalls = 0; this.className = ''; this.attributes = {}; this.listeners = {}; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  showModal() { this.showModalCalls += 1; if (this.open) throw new Error("InvalidStateError: The dialog is already open as a non-modal dialog, and therefore cannot be opened as a modal dialog."); this.open = true; this.modal = true; }
  show() { this.open = true; this.modal = false; }
  close() { this.open = false; this.modal = false; }
  matches(sel) { return sel === ':modal' ? this.modal : false; }
  focus() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 }; }
}
function makeContext(options = {}) {
  const ctx = new Context();
  Object.assign(ctx, options.context || {});
  const dialog = new FakeDialog();
  const toasts = [];
  const storage = new Map();
  const reductionNode = { textContent: '' };
  const listeners = [];
  const document = {
    body: { append() {}, prepend() {} },
    createElement(tag) {
      if (tag === 'dialog') return dialog;
      if (tag === 'details') return { className: '', innerHTML: '', before() {}, append() {} };
      return { className: '', innerHTML: '', dataset: {}, addEventListener() {}, append() {}, before() {}, setAttribute() {} };
    },
    querySelector(sel) {
      if (sel === '.player-right') return { prepend() {} };
      if (sel === '#eqReduction') return reductionNode;
      if (sel === '#eqCurve') return { innerHTML: '' };
      if (sel === '#eqMeter') return { value: -60 };
      if (sel === '#eqMeterValue') return { textContent: '' };
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(name, fn) { listeners.push({ name, fn }); },
  };
  const vmCtx = {
    window: { AudioContext: class extends Context { constructor() { return ctx; } }, webkitAudioContext: null },
    document,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    $: (sel) => document.querySelector(sel),
    esc: (value) => String(value ?? ''),
    toast: (message) => toasts.push(message),
    playerIcon: () => '<svg></svg>',
    page: 'home',
    focusOpen: false,
    focusPanel: { append() {} },
    render: function renderStub() {},
    location: { href: 'http://127.0.0.1:5298/', origin: 'http://127.0.0.1:5298' },
    URL,
    audio: {
      crossOrigin: null,
      playbackRate: 1,
      preservesPitch: true,
      paused: true,
      currentTime: 0,
      src: '',
      currentSrc: '',
      volume: 0.7,
      loadCalls: 0,
      playCalls: 0,
      addEventListener() {},
      pause() {},
      load() { this.loadCalls += 1; },
      play() { this.playCalls += 1; return Promise.resolve(); },
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
    Float32Array,
    Math,
    JSON,
    Number,
    Object,
    Array,
    String,
    Promise,
  };
  vm.createContext(vmCtx);
  vm.runInContext(source, vmCtx, { filename: 'equalizer.js' });
  const run = (code) => vm.runInContext(code, vmCtx);
  return { ctx, vmCtx, dialog, toasts, storage, reductionNode, run, listeners };
}

/** Комбинированная АЧХ всей цепочки: preamp × lowshelf × 10 полос × highshelf × depth. */
function chainResponse(api, atHz) {
  const g = api.run('eqGraph');
  if (!g) return { totalDb: 0, detail: [] };
  let total = g.pre.gain.value;
  const detail = [{ name: 'preamp', db: dB(total), linear: total }];
  for (const [name, node] of [['bass', g.bass], ...g.bands.map((n, i) => ['band' + i, n]), ['warm', g.warm], ['depth', g.depth]]) {
    const m = magnitude(node.type, node.frequency.value, node.Q.value, node.gain.value, atHz);
    total *= m;
    detail.push({ name, db: +dB(m).toFixed(3), linear: m });
  }
  return { totalDb: +dB(total).toFixed(3), detail };
}

test('cleanEq: labsoul-дефолты — Q 1.3, предусиление только явное, автоприглушение выключено', () => {
  const api = makeContext();
  const settings = api.run("cleanEq({bands:[Infinity,30,-30],preamp:99,q:20,width:500})");
  assert.equal(settings.bands[0], 0);
  assert.equal(settings.bands[1], 12);
  assert.equal(settings.bands[2], -12);
  assert.equal(settings.preamp, 6);
  assert.equal(settings.q, 2);
  assert.equal(settings.width, 150);
  assert.equal(api.run('cleanEq({}).q'), 1.3, 'Q по умолчанию как в labsoul (audio.js:159)');
  assert.equal(api.run('cleanEq({q:1.1}).q'), 1.3, 'старый дефолт 1.1 поднимается до labsoul 1.3');
  assert.equal(api.run('cleanEq({q:1.5}).q'), 1.5, 'явно выбранный Q сохраняется');
  assert.equal(api.run('cleanEq({}).safe'), false, 'safe больше не включается сам');
  for (const width of [0, 100, 150]) {
    const m = api.run(`stereoMatrix(${width})`);
    assert.equal(m[0] + m[1], 1);
  }
});

test('нейтральный EQ (все полосы 0, preamp 0) — единичная АЧХ: громкость не меняется', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true,bands:Array(10).fill(0),preamp:0,width:100});ensureEqGraph();applyEq()");
  const g = api.run('eqGraph');
  assert.equal(g.pre.gain.value, 1, 'preamp 0 дБ = усиление 1.0');
  for (const hz of [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]) {
    const response = chainResponse(api, hz);
    assert.ok(Math.abs(response.totalDb) < 0.05, `АЧХ на ${hz} Гц должна быть 0 дБ, получено ${response.totalDb}`);
  }
  assert.equal(api.run('eqGraph.mediaSources || eqGraph.ctx.mediaSources'), 1);
});

test('подъём 31 Гц на +12 дБ поднимает низ, а не приседает весь микс (регрессия «EQ приглушает»)', () => {
  const api = makeContext();
  // Ровно сценарий из репорта: включаем EQ, крутим первую полосу на +12.
  api.run("eqSettings=cleanEq({on:true,bands:Array(10).fill(0),preamp:0,width:100,safe:true});ensureEqGraph();applyEq()");
  api.run("eqSettings.bands[0]=12;applyEq()");
  const g = api.run('eqGraph');
  assert.equal(+g.pre.gain.value.toFixed(6), 1, 'preamp не должен авто-приседать (было 0.229 = −12.8 дБ)');
  const low = chainResponse(api, 31);
  const mid = chainResponse(api, 1000);
  const high = chainResponse(api, 16000);
  assert.ok(low.totalDb > 11 && low.totalDb < 13.5, `на 31 Гц ожидали ~+12 дБ, получено ${low.totalDb}`);
  assert.ok(Math.abs(mid.totalDb) < 0.6, `на 1 кГц полоса 31 Гц не должна ничего менять, получено ${mid.totalDb}`);
  assert.ok(Math.abs(high.totalDb) < 0.2, `на 16 кГц должно быть 0 дБ, получено ${high.totalDb}`);
  assert.equal(api.run('eqGraph.bands[0].gain.value'), 12, 'ползунок → gain узла 1:1');
});

test('предусиление — явный контрол: −6 дБ опускает всю АЧХ ровно на −6 дБ', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true,bands:Array(10).fill(0),preamp:-6});ensureEqGraph();applyEq()");
  for (const hz of [31, 1000, 16000]) {
    const response = chainResponse(api, hz);
    assert.ok(Math.abs(response.totalDb + 6) < 0.05, `на ${hz} Гц ожидали −6 дБ, получено ${response.totalDb}`);
  }
});

test('ограничитель пиков (safe) не меняет усиление и работает как лимитер', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true,safe:false,bands:[12,12,12,12,12,12,12,12,12,12]});ensureEqGraph();applyEq()");
  const g = api.run('eqGraph');
  assert.equal(+g.pre.gain.value.toFixed(6), 1, 'без ограничителя preamp остаётся 1');
  assert.equal(+g.dynamics.ratio.value.toFixed(2), 1, 'без ограничителя компрессор обойдён');
  api.run("eqSettings.safe=true;applyEq()");
  assert.equal(+g.pre.gain.value.toFixed(6), 1, 'ограничитель не трогает общий гейн');
  assert.equal(+g.dynamics.ratio.value.toFixed(2), 20, 'ограничитель включается как лимитер');
  assert.ok(+g.dynamics.threshold.value <= -3, 'порог ограничителя около −3 дБ');
  api.run("eqSettings.safe=false;eqSettings.normalize=true;applyEq()");
  assert.equal(+g.dynamics.ratio.value.toFixed(2), 3, 'нормализация громкости остаётся отдельной опцией');
});

test('A/B compare и выключение EQ возвращают ровно исходный сигнал', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true,bands:[12,8,4,0,0,0,0,0,0,0],preamp:3,safe:true});ensureEqGraph();applyEq()");
  const boosted = chainResponse(api, 31).totalDb;
  assert.ok(boosted > 12, 'сначала убеждаемся, что обработка влияет');
  api.run('eqCompare=true;applyEq()');
  const compare = chainResponse(api, 31);
  assert.ok(Math.abs(compare.totalDb) < 0.05, `A/B compare должен быть 0 дБ, получено ${compare.totalDb}`);
  assert.equal(api.run('eqSettings.bands[0]'), 12, 'кривая не теряется при сравнении');
  api.run('eqCompare=false;eqSettings.on=false;applyEq()');
  const off = chainResponse(api, 31);
  assert.ok(Math.abs(off.totalDb) < 0.05, `выключение EQ = 0 дБ, получено ${off.totalDb}`);
  assert.equal(api.run('eqGraph.pre.gain.value'), 1);
  assert.equal(api.run('eqGraph.bands.every(n=>n.gain.value===0)'), true);
  assert.deepEqual(Array.from(api.run('eqGraph.matrix.map(n=>n.gain.value)')), [1, 0, 0, 1]);
  assert.equal(api.run('audio.playbackRate'), 1);
});

test('один MediaElementSource: повторное включение не создаёт второй источник', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true});ensureEqGraph();ensureEqGraph();activateEqEdit();");
  assert.equal(api.run('eqGraph.ctx.mediaSources'), 1);
});

test('перед createMediaElementSource элемент переводится в CORS-режим (labsoul audio.js:632-635)', () => {
  const api = makeContext();
  api.run('eqSettings=cleanEq({on:true});');
  assert.equal(api.vmCtx.audio.crossOrigin, null);
  api.run('ensureEqGraph()');
  assert.equal(api.vmCtx.audio.crossOrigin, 'anonymous');
});

test('если Web Audio не смог создать граф — элемент играет напрямую, исключения нет', () => {
  const api = makeContext();
  api.ctx.failOnCreateGain = true;
  const ok = api.run("eqSettings=cleanEq({on:true});ensureEqGraph()");
  assert.equal(ok, false);
  assert.match(api.run('eqFailure'), /boom/);
  const source = api.vmCtx.audio;
  assert.equal(source.crossOrigin, 'anonymous');
  const conn = api.run("(()=>{try{return eqGraph}catch{return null}})()");
  assert.equal(conn, null);
  assert.ok(api.toasts.some((message) => /без эффектов/.test(message)));
});

test('«замутнённый» поток: цифровая тишина в графе при играющем элементе уводит звук напрямую (bypassGraph)', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true});ensureEqGraph();");
  const g = api.run('eqGraph');
  api.vmCtx.audio.src = 'http://127.0.0.1:5298/api/stream/yandex/42';
  api.vmCtx.audio.currentSrc = 'http://127.0.0.1:5298/api/stream/yandex/42';
  api.vmCtx.audio.paused = false;
  // тишина, но время трека идёт ~2 секунды
  for (let i = 0; i < 14; i += 1) { api.vmCtx.audio.currentTime = 5 + i * 0.16; api.run('eqWatchTick()'); }
  assert.equal(api.run('eqBypass'), true, 'сторож должен включить bypass');
  assert.equal(api.run('eqSettings.on'), false);
  assert.ok(g.source.connections.some((c) => c.target === g.ctx.destination), 'элемент обязан остаться слышимым: source → destination');
  assert.ok(api.toasts.some((message) => /без обработки/.test(message)));
});

test('замутнённый кросс-доменный поток сначала перезагружается в CORS-режиме, а не глушится', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true});ensureEqGraph();");
  api.vmCtx.audio.src = 'http://127.0.0.1:5399/tone.wav';
  api.vmCtx.audio.currentSrc = 'http://127.0.0.1:5399/tone.wav';
  api.vmCtx.audio.paused = false;
  api.vmCtx.audio.currentTime = 3;
  for (let i = 0; i < 14; i += 1) { api.vmCtx.audio.currentTime = 3 + i * 0.16; api.run('eqWatchTick()'); }
  assert.equal(api.run('eqBypass'), false, 'первая попытка — спасти обработку, а не отключать её');
  assert.equal(api.vmCtx.audio.crossOrigin, 'anonymous');
  assert.equal(api.vmCtx.audio.loadCalls >= 1, true, 'поток перезагружается в CORS-режиме');
  assert.equal(api.vmCtx.audio.src, 'http://127.0.0.1:5399/tone.wav');
  assert.ok(api.toasts.some((message) => /CORS/.test(message)));
  // если и после перезагрузки тишина — уводим звук напрямую
  for (let i = 0; i < 14; i += 1) { api.vmCtx.audio.currentTime = 8 + i * 0.16; api.run('eqWatchTick()'); }
  assert.equal(api.run('eqBypass'), true);
});

test('сторож не срабатывает, когда звук есть', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true});ensureEqGraph();");
  const g = api.run('eqGraph');
  g.analyser.sample = 0.2;
  api.vmCtx.audio.paused = false;
  for (let i = 0; i < 20; i += 1) { api.vmCtx.audio.currentTime = 1 + i * 0.16; api.run('eqWatchTick()'); }
  assert.equal(api.run('eqBypass'), false);
  assert.equal(api.run('eqSettings.on'), true);
});

test('панель открывается идемпотентно: повторный клик не бросает InvalidStateError', () => {
  const api = makeContext();
  api.run('openEqualizer()');
  assert.equal(api.dialog.open, true);
  assert.equal(api.dialog.modal, true);
  assert.equal(api.dialog.showModalCalls, 1);
  assert.doesNotThrow(() => api.run('openEqualizer()'));
  assert.equal(api.dialog.showModalCalls, 1, 'повторный вызов не должен вызывать showModal');
  assert.equal(api.dialog.open, true);
  assert.equal(api.dialog.modal, true);
  // Не только не падаем: диалог остаётся модальным и на месте.
  api.run('openEqualizer()');
  assert.equal(api.dialog.modal, true);
});

test('открытая немодальная панель чинится: закрываем и снова showModal', () => {
  const api = makeContext();
  api.dialog.open = true;
  api.dialog.modal = false;
  api.run('openEqualizer()');
  assert.equal(api.dialog.modal, true);
  assert.equal(api.dialog.showModalCalls, 1);
});

test('настройки сохраняются и читаются обратно; пресеты меняют рабочие полосы', () => {
  const api = makeContext();
  api.run("eqSettings=cleanEq({on:true,preset:'custom',bands:[4,2,0,0,0,0,0,0,0,0],preamp:2,q:1.3,safe:false,speed:1.1,preservePitch:false,width:120,reverb:10,depth:2,bass:3,warmth:1,normalize:true,mode:'studio'});ensureEqGraph();applyEq()");
  const stored = JSON.parse(api.storage.get('soulroom.eq'));
  assert.deepEqual(stored.bands, [4, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(stored.speed, 1.1);
  assert.equal(stored.safe, false);
  assert.equal(api.vmCtx.audio.playbackRate, 1.1);
  assert.equal(api.vmCtx.audio.preservesPitch, false);
  const reloaded = api.run(`cleanEq(${JSON.stringify(stored)})`);
  assert.deepEqual(JSON.parse(JSON.stringify(reloaded)), stored);
  // пресет применяется к реальным узлам
  api.run("eqSettings=cleanEq({...eqSettings,on:true,bands:eqPresets.bass.bands,preset:'bass'});applyEq()");
  assert.deepEqual(Array.from(api.run('eqGraph.bands.map(n=>n.gain.value)')), [5, 4, 3, 1, 0, 0, -1, -1, 0, 0]);
});

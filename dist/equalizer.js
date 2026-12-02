/*
 * soulroom «Audio Lab» — эквалайзер плеера.
 *
 * Механика сознательно повторяет labsoul (player/web/js/audio.js):
 *  - предусиление (preamp) — единственный параметр, который меняет общую
 *    громкость; эквалайзер сам её не уменьшает. В labsoul:
 *    `preampNode.gain.value = theme.eq.on ? dbToGain(theme.eq.preamp) : 1`;
 *  - 10 полос 31 Гц…16 кГц с Q = 1.3 по умолчанию, ползунок полосы
 *    на единицу = +1 дБ у своего BiquadFilterNode;
 *  - A/B compare полностью обходит обработку, не теряя кривую;
 *  - если Web Audio не смог отдать звук (кросс-доменный поток без CORS),
 *    играем напрямую без обработки — лучше без эквалайзера, чем без музыки
 *    (`bypassGraph` в labsoul);
 *  - элемент обязан загружать поток в CORS-режиме
 *    (`audio.crossOrigin='anonymous'`), иначе createMediaElementSource
 *    получает «замутнённый» поток и выдаёт тишину — та самая поломка
 *    «включил эквалайзер — пропал звук».
 */
const eqFrequencies=[31,62,125,250,500,1000,2000,4000,8000,16000];
const eqPresets={flat:{name:'Нейтрально',bands:[0,0,0,0,0,0,0,0,0,0]},warm:{name:'Тёплый звук',bands:[2,3,2,1,0,0,-1,-1,-2,-2]},voice:{name:'Голос',bands:[-3,-3,-2,-1,1,3,4,2,0,-2]},bass:{name:'Глубокий бас',bands:[5,4,3,1,0,0,-1,-1,0,0]},detail:{name:'Детали',bands:[-1,-1,0,0,0,1,2,3,3,2]},night:{name:'Ночной',bands:[-3,-2,0,1,2,2,1,0,-2,-3]}};
/** Q полос как в labsoul (audio.js:159): 1.3. */
const EQ_DEFAULT_Q=1.3;

function cleanEq(raw){
  const finite=(v,d,min,max)=>Number.isFinite(Number(v))?Math.max(min,Math.min(max,Number(v))):d;
  /*
   * Старый дефолт Q был 1.1, в labsoul — 1.3 (audio.js:159). Сохранённое
   * значение «старого дефолта» поднимаем до labsoul, чтобы уже
   * настроенные профили не звучали «не так»; любой другой выбор сохраняем.
   */
  const storedQ=Number(raw?.q);
  const q=storedQ===1.1?EQ_DEFAULT_Q:raw?.q;
  return {
    on:raw?.on===true,
    preset:Object.hasOwn(eqPresets,raw?.preset)?raw.preset:'custom',
    bands:eqFrequencies.map((_,i)=>finite(raw?.bands?.[i],0,-12,12)),
    preamp:finite(raw?.preamp,0,-12,6),
    q:finite(q,EQ_DEFAULT_Q,.5,2),
    bass:finite(raw?.bass,0,0,8),
    warmth:finite(raw?.warmth,0,0,4),
    width:finite(raw?.width,100,0,150),
    /*
     * «Ограничитель пиков» (раньше — safe preamp). По умолчанию ВЫКЛЮЧЕН:
     * в labsoul никакой автокомпенсации нет, а прежняя авто-компенсация
     * гасила весь микс на величину подъёма полос (замер: полоса +12 дБ →
     * preGain 0.229 = −12.8 дБ) — отсюда «эквалайзер приглушает звук».
     */
    safe:raw?.safe===true,
    speed:finite(raw?.speed,1,.5,1.5),
    preservePitch:raw?.preservePitch!==false,
    depth:finite(raw?.depth,0,-6,8),
    reverb:finite(raw?.reverb,0,0,60),
    normalize:raw?.normalize===true,
    mode:['studio','lofi','nightcore','slowed','vaporwave','custom'].includes(raw?.mode)?raw.mode:'studio',
  };
}

let eqSettings;try{eqSettings=cleanEq(JSON.parse(localStorage.getItem('soulroom.eq'))||{preset:'flat'})}catch{eqSettings=cleanEq({preset:'flat'})}
let eqGraph=null,eqCompare=false,eqFailure='',eqDrawTimer;
/** labsoul bypassGraph: граф не смог отдать звук — играем напрямую. */
let eqBypass=false;
/** Сторож «замутнённого» потока: тишина на выходе графа при играющем элементе. */
let eqSilentTicks=0,eqSilentAt=0,eqRecoveryTried=false;

function dbGain(db){return Math.pow(10,db/20)}
function stereoMatrix(width){const w=width/100;return [(1+w)/2,(1-w)/2]}
function makeEqImpulse(ctx){const length=Math.round(ctx.sampleRate*1.3),b=ctx.createBuffer(2,length,ctx.sampleRate);let seed=12345;for(let channel=0;channel<2;channel++){const d=b.getChannelData(channel);for(let i=0;i<length;i++){seed=(seed*16807)%2147483647;d[i]=(seed/1073741823.5-1)*Math.pow(1-i/length,3)*.3}}return b}

const soundModes={studio:{speed:1,preservePitch:true,bass:0,depth:0,warmth:0,reverb:0},lofi:{speed:.96,preservePitch:true,bass:2,depth:1,warmth:3,reverb:18},nightcore:{speed:1.25,preservePitch:false,bass:0,depth:0,warmth:0,reverb:0},slowed:{speed:.85,preservePitch:false,bass:3,depth:2,warmth:1,reverb:15},vaporwave:{speed:.8,preservePitch:false,bass:2,depth:2,warmth:3,reverb:28}};

function activateEqEdit(){eqSettings.on=true;eqCompare=false;ensureEqGraph();eqGraph?.ctx.resume().catch(()=>{});if($('#eqEnabled'))$('#eqEnabled').checked=true;const compare=$('#eqCompare');if(compare){compare.textContent='Сравнить с оригиналом';compare.setAttribute('aria-pressed','false');compare.classList.remove('selected')}}

/**
 * Граф Web Audio. Один MediaElementSource на элемент (createMediaElementSource
 * можно вызвать только раз), поэтому eqGraph кэшируется.
 * При ошибке элемент НЕ остаётся без выхода: если источник уже создан,
 * он подключается прямо к destination — музыка продолжается без эффектов.
 */
function ensureEqGraph(){
  if(eqGraph)return true;
  if(eqBypass)return false;
  if(eqFailure)return false;
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx){eqFailure='Web Audio недоступен';return false}
  let ctx=null,source=null;
  try{
    /*
     * labsoul: без crossOrigin поток считается кросс-доменным, и
     * createMediaElementSource отдаёт тишину. Ставим CORS-режим до создания
     * источника; приложение дополнительно ставит его перед каждой загрузкой
     * (app.js, play()), потому что атрибут действует только на следующую
     * загрузку ресурса.
     */
    try{if(audio.crossOrigin!=='anonymous')audio.crossOrigin='anonymous'}catch{}
    ctx=new Ctx();
    source=ctx.createMediaElementSource(audio);
    const pre=ctx.createGain(),bass=ctx.createBiquadFilter(),warm=ctx.createBiquadFilter(),input=ctx.createGain(),split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2),out=ctx.createGain();
    input.channelCount=2;
    input.channelCountMode='explicit';
    input.channelInterpretation='speakers';
    bass.type='lowshelf';
    bass.frequency.value=120;
    warm.type='highshelf';
    warm.frequency.value=6000;
    const bands=eqFrequencies.map(f=>{const n=ctx.createBiquadFilter();n.type='peaking';n.frequency.value=Math.min(f,ctx.sampleRate*.45);n.Q.value=eqSettings.q;n.gain.value=0;return n});
    source.connect(pre);
    pre.connect(bass);
    let tail=bass;
    for(const n of bands){tail.connect(n);tail=n}
    tail.connect(warm);
    const depth=ctx.createBiquadFilter();
    depth.type='peaking';
    depth.frequency.value=60;
    depth.Q.value=.9;
    warm.connect(depth);
    depth.connect(input);
    input.connect(split);
    const matrix=[ctx.createGain(),ctx.createGain(),ctx.createGain(),ctx.createGain()];
    split.connect(matrix[0],0);
    matrix[0].connect(merge,0,0);
    split.connect(matrix[1],1);
    matrix[1].connect(merge,0,0);
    split.connect(matrix[2],0);
    matrix[2].connect(merge,0,1);
    split.connect(matrix[3],1);
    matrix[3].connect(merge,0,1);
    const dynamics=ctx.createDynamicsCompressor(),dry=ctx.createGain(),reverb=ctx.createConvolver(),wet=ctx.createGain();
    reverb.buffer=makeEqImpulse(ctx);
    merge.connect(dynamics);
    dynamics.connect(dry);
    dry.connect(out);
    dynamics.connect(reverb);
    reverb.connect(wet);
    wet.connect(out);
    const analyser=ctx.createAnalyser();
    analyser.fftSize=1024;
    out.connect(analyser);
    analyser.connect(ctx.destination);
    eqGraph={ctx,source,pre,bass,warm,depth,bands,matrix,out,analyser,dynamics,dry,reverb,wet,headroom:0};
    applyEq();
    ctx.resume().catch(()=>{});
    return true;
  }catch(e){
    eqFailure=e.message||'Не удалось включить обработку звука';
    try{
      if(source){
        source.disconnect();
        source.connect(ctx.destination);
        ctx.resume().catch(()=>{});
      }
    }catch{}
    toast('Эквалайзер недоступен. Воспроизведение продолжается без эффектов.');
    return false;
  }
}

/**
 * labsoul bypassGraph: граф молчит, хотя элемент играет (замутнённый поток,
 * упавший контекст). Переключаем элемент напрямую в destination — музыка
 * продолжается, обработка отключается до перезагрузки страницы.
 */
function bypassEqGraph(reason){
  if(!eqGraph||eqBypass)return;
  if(eqSettings.on){eqSettings.on=false;try{localStorage.setItem('soulroom.eq',JSON.stringify(eqSettings))}catch{}}
  eqBypass=true;
  try{eqGraph.source.disconnect()}catch{}
  try{eqGraph.source.connect(eqGraph.ctx.destination)}catch{}
  try{eqGraph.ctx.resume().catch(()=>{})}catch{}
  try{toast(`Эквалайзер отключён: ${reason}. Музыка играет без обработки.`)}catch{}
  syncEqControls();
}

/**
 * Спасение замутнённого потока: замутнение относится к РЕСУРСУ, а не к
 * элементу — перезагрузка того же адреса в CORS-режиме снимает его, и граф
 * снова получает данные (замер: RMS 0 → 0.0904). Если сервер не отдаёт
 * Access-Control-Allow-Origin, загрузка не удастся: такой поток Web Audio
 * обрабатывать не может в принципе.
 */
function eqResourceIsForeign(){
  try{const url=audio.currentSrc||audio.src;const parsed=new URL(url,location.href);return parsed.origin!==location.origin}catch{return false}
}
function tryEqRecovery(){
  if(eqRecoveryTried)return false;
  eqRecoveryTried=true;
  const url=audio.currentSrc||audio.src;
  if(!url)return false;
  const position=audio.currentTime||0;
  try{
    audio.crossOrigin='anonymous';
    audio.src=url;
    audio.load();
    if(position>0){try{audio.currentTime=position}catch{}}
    audio.play().catch(()=>{});
    toast('Поток перезагружен в CORS-режиме — возвращаем звук и обработку.');
    return true;
  }catch{return false}
}

/**
 * Сторож: пока элемент играет и контекст работает, выход графа не должен быть
 * цифровой тишиной. Около 1.8 с нулевого пика — «замутнённый» поток или
 * сломанный граф. Сначала пытаемся спасти обработку перезагрузкой в CORS,
 * со второй попытки — уводим звук напрямую (обязан остаться слышимым).
 */
function eqWatchTick(){
  if(!eqGraph||eqBypass||!eqSettings.on||eqCompare||audio.paused)return;
  const g=eqGraph;
  if(g.ctx.state!=='running')return;
  let peak=0;
  try{
    const values=new Float32Array(g.analyser.fftSize);
    g.analyser.getFloatTimeDomainData(values);
    for(let i=0;i<values.length;i++){const v=values[i]<0?-values[i]:values[i];if(v>peak)peak=v}
  }catch{return}
  if(peak>1e-5){eqSilentTicks=0;eqSilentAt=0;return}
  if(!eqSilentAt){eqSilentAt=audio.currentTime||.001;eqSilentTicks=0;return}
  eqSilentTicks++;
  if(eqSilentTicks<12||(audio.currentTime||0)-eqSilentAt<1.2)return;
  eqSilentTicks=0;
  eqSilentAt=0;
  if(eqResourceIsForeign()&&tryEqRecovery())return;
  bypassEqGraph('поток не отдал данные Web Audio');
}

/**
 * Применение настроек. Сохраняем их всегда (переживают перезагрузку), а на
 * граф пишем только когда он есть и не в bypass.
 * Громкость здесь НЕ меняется: preamp — явный пользовательский контрол,
 * как preampNode в labsoul. Ограничитель пиков (safe) лишь страхует от
 * перегруза и не приседает весь микс.
 */
function applyEq(){
  localStorage.setItem('soulroom.eq',JSON.stringify(eqSettings));
  const on=eqSettings.on&&!eqCompare;
  try{audio.playbackRate=on?eqSettings.speed:1}catch{}
  try{audio.preservesPitch=on?eqSettings.preservePitch:true}catch{}
  const g=eqGraph;
  if(g&&!eqBypass){
    smooth(g.pre.gain,on?dbGain(eqSettings.preamp):1);
    g.bands.forEach((n,i)=>{smooth(n.gain,on?eqSettings.bands[i]:0);smooth(n.Q,eqSettings.q)});
    smooth(g.bass.gain,on?eqSettings.bass:0);
    smooth(g.warm.gain,on?-eqSettings.warmth*1.5:0);
    smooth(g.depth.gain,on?eqSettings.depth:0);
    smooth(g.wet.gain,on?eqSettings.reverb/100:0);
    smooth(g.dry.gain,1);
    const [a,b]=stereoMatrix(on?eqSettings.width:100);
    [a,b,b,a].forEach((v,i)=>smooth(g.matrix[i].gain,v));
    const limiter=on&&eqSettings.safe,normalize=on&&eqSettings.normalize;
    if(limiter){smooth(g.dynamics.threshold,-3);smooth(g.dynamics.knee,2);smooth(g.dynamics.ratio,20);smooth(g.dynamics.attack,.002);smooth(g.dynamics.release,.12)}
    else if(normalize){smooth(g.dynamics.threshold,-18);smooth(g.dynamics.knee,18);smooth(g.dynamics.ratio,3);smooth(g.dynamics.attack,.01);smooth(g.dynamics.release,.3)}
    else{smooth(g.dynamics.threshold,0);smooth(g.dynamics.knee,0);smooth(g.dynamics.ratio,1);smooth(g.dynamics.attack,.01);smooth(g.dynamics.release,.25)}
  }
  updateEqReduction();
  clearTimeout(eqDrawTimer);
  eqDrawTimer=setTimeout(drawEqCurve,160);
}

function smooth(param,value){const t=eqGraph.ctx.currentTime;param.cancelScheduledValues(t);param.setTargetAtTime(value,t,.025)}

function drawEqCurve(){const node=$('#eqCurve');if(!eqGraph||eqBypass){if(node)node.innerHTML='<path d="M0 100H800" stroke="var(--accent)" stroke-width="2"/>';updateEqReduction();return}const f=new Float32Array(160),m=new Float32Array(160),phase=new Float32Array(160),db=new Array(160).fill(0);const nyquist=Math.min(20000,eqGraph.ctx.sampleRate*.45);for(let i=0;i<160;i++)f[i]=nyquist*Math.pow(20/nyquist,1-i/159);for(const filter of [...eqGraph.bands,eqGraph.bass,eqGraph.warm,eqGraph.depth]){filter.getFrequencyResponse(f,m,phase);for(let i=0;i<160;i++)db[i]+=20*Math.log10(Math.max(.0001,m[i]))}eqGraph.headroom=Math.max(0,...db);updateEqReduction();if(!node)return;const points=db.map((v,i)=>`${i?'L':'M'}${(i*800/159).toFixed(1)} ${(100-Math.max(-18,Math.min(18,v))*4.5).toFixed(1)}`).join(' ');node.innerHTML=`<path d="M0 100H800M0 46H800M0 154H800" stroke="var(--line)" stroke-width="1"/><path d="${points} L800 200H0Z" fill="var(--accent)" opacity=".07"/><path d="${points}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`}

/** Подпись под ползунками: честно показывает, что делает ограничитель. */
function updateEqReduction(root){
  const scope=root||(typeof document!=='undefined'?document:null);
  if(!scope||!scope.querySelector)return;
  const node=scope.querySelector('#eqReduction');
  if(!node)return;
  if(!eqGraph||eqBypass){node.textContent='Обработка выключена: сигнал идёт напрямую.';return}
  const peak=eqGraph.headroom||0;
  const peakText=peak>.05?`пик кривой +${peak.toFixed(1)} дБ`:'пик кривой 0 дБ';
  if(!eqSettings.on){node.textContent=`Эквалайзер выключен · ${peakText}`;return}
  if(eqSettings.safe)node.textContent=`Ограничитель пиков включён · ${peakText}`;
  else node.textContent=`Ограничитель выключен · ${peakText}`;
}

function eqSettingText(key){
  const units={speed:'×',width:'%',reverb:'%',preamp:' дБ',bass:' дБ',depth:' дБ',warmth:'',q:''};
  return `${eqSettings[key]}${units[key]??''}`;
}

/**
 * Точечное обновление уже отрисованной панели вместо перерисовки innerHTML:
 * перерисовка теряла фокус ползунка, открытый блок «Тонкая настройка» и
 * прокрутку диалога.
 */
function syncEqControls(){
  const root=eqDialog.open?eqDialog:$('#view');
  if(!root||!root.querySelector)return;
  const en=root.querySelector('#eqEnabled');
  if(en)en.checked=eqSettings.on;
  const compare=root.querySelector('#eqCompare');
  if(compare){compare.textContent=eqCompare?'Вернуть обработку':'Сравнить с оригиналом';compare.setAttribute('aria-pressed',String(eqCompare));compare.classList.toggle('selected',eqCompare)}
  root.querySelectorAll('[data-eq-band]').forEach(el=>{const i=+el.dataset.eqBand;el.value=eqSettings.bands[i];const out=root.querySelector('#eqOut'+i);if(out)out.textContent=(eqSettings.bands[i]>0?'+':'')+eqSettings.bands[i]});
  root.querySelectorAll('[data-eq-setting]').forEach(el=>{const key=el.dataset.eqSetting;el.value=eqSettings[key];const out=root.querySelector('#eq-'+key);if(out)out.textContent=eqSettingText(key)});
  root.querySelectorAll('[data-eq-preset]').forEach(b=>b.classList.toggle('selected',eqSettings.preset===b.dataset.eqPreset));
  root.querySelectorAll('[data-sound-mode]').forEach(b=>b.classList.toggle('selected',eqSettings.mode===b.dataset.soundMode));
  const pitch=root.querySelector('#eqPreservePitch');
  if(pitch)pitch.checked=eqSettings.preservePitch;
  const normalize=root.querySelector('#eqNormalize');
  if(normalize)normalize.checked=eqSettings.normalize;
  const safe=root.querySelector('#eqSafe');
  if(safe)safe.checked=eqSettings.safe;
  updateEqReduction(root);
  drawEqCurve();
}

function eqScreen(){return `<section class="eq-intro settings-card"><div><span class="eyebrow">SOULROOM / AUDIO LAB</span><h2>Услышь больше.</h2><p>Десять полос, тёплые оттенки и точное стерео.<br>Громкость меняет только предусиление — как в студийном плеере.</p></div><label class="eq-power"><input id="eqEnabled" type="checkbox" ${eqSettings.on?'checked':''}>Эквалайзер включён</label></section><section class="eq-modes"><div class="eq-mode-picks">${[['studio','Студия'],['lofi','Lo-Fi'],['nightcore','Nightcore'],['slowed','Slowed'],['vaporwave','Vaporwave']].map(([id,name])=>`<button data-sound-mode="${id}" class="${eqSettings.mode===id?'selected':''}">${name}</button>`).join('')}</div><label class="eq-speed-control"><span>Скорость</span><output id="eq-speed">${eqSettings.speed.toFixed(2)}×</output><input type="range" data-eq-setting="speed" aria-label="Скорость воспроизведения" min=".5" max="1.5" step=".05" value="${eqSettings.speed}"></label><label class="eq-pitch-control"><input id="eqPreservePitch" type="checkbox" ${eqSettings.preservePitch?'checked':''}>Сохранять высоту тона</label></section><div class="eq-presets">${Object.entries(eqPresets).map(([id,p])=>`<button class="secondary ${eqSettings.preset===id?'selected':''}" data-eq-preset="${id}">${p.name}</button>`).join('')}</div><section class="settings-card eq-console"><div class="section-head"><h2>Частоты</h2><span>20 Гц — 20 кГц</span></div><svg id="eqCurve" class="eq-curve" viewBox="0 0 800 200" preserveAspectRatio="none" aria-label="АЧХ фильтров без предусиления"></svg><div class="eq-bands">${eqFrequencies.map((hz,i)=>`<label><output id="eqOut${i}">${eqSettings.bands[i]>0?'+':''}${eqSettings.bands[i]}</output><input type="range" data-eq-band="${i}" aria-label="Полоса ${hz} Гц" min="-12" max="12" step=".5" value="${eqSettings.bands[i]}"><span>${hz>=1000?hz/1000+'k':hz}</span></label>`).join('')}</div><div class="eq-level"><span>Выходной уровень</span><meter id="eqMeter" min="-60" max="0" value="-60" aria-label="Выходной уровень звука"></meter><output id="eqMeterValue">−∞ дБFS</output></div><div class="eq-comparison"><span>±12 дБ · плавное изменение</span><button class="secondary ${eqCompare?'selected':''}" id="eqCompare" aria-pressed="${eqCompare}">${eqCompare?'Вернуть обработку':'Сравнить с оригиналом'}</button></div></section><section class="settings-card eq-adjustments"><h3>Характер и уровень</h3>${[['preamp','Предусиление',-12,6,.5,' дБ'],['q','Ширина полос (Q)',.5,2,.1,''],['bass','Низкие частоты',0,8,.5,' дБ'],['depth','Глубина',-6,8,.5,' дБ'],['reverb','Реверберация',0,60,1,'%'],['warmth','Теплота',0,4,.5,''],['width','Ширина стерео',0,150,5,'%']].map(([k,name,min,max,step,unit])=>`<label><span>${name}</span><output id="eq-${k}">${eqSettings[k]}${unit}</output><input type="range" data-eq-setting="${k}" aria-label="${name}" min="${min}" max="${max}" step="${step}" value="${eqSettings[k]}"></label>`).join('')}<label class="eq-safe"><span>Ограничитель пиков (страховка от перегруза, громкость не уменьшает)</span><input type="checkbox" id="eqSafe" ${eqSettings.safe?'checked':''}></label><label class="eq-safe"><span>Сглаживать перепады громкости</span><input type="checkbox" id="eqNormalize" ${eqSettings.normalize?'checked':''}></label><p id="eqReduction">${eqGraph&&!eqBypass?(eqSettings.safe?'Ограничитель пиков включён':'Ограничитель выключен'):'Обработка выключена: сигнал идёт напрямую.'}</p><p>Предусиление — единственный контрол громкости: 0 дБ оставляет уровень исходным. Ширина 100% сохраняет исходное стерео, 0% — моно. Выключение возвращает исходный сигнал. АЧХ показывает фильтры до предусиления.</p><button class="secondary" id="eqReset">Сбросить звук</button>${eqFailure?`<p>${esc(eqFailure)}</p>`:''}${eqBypass?'<p>Обработка отключена автоматически: поток не отдал данные Web Audio. Музыка играет напрямую.</p>':''}</section>`}

const renderBeforeEq=render;render=function(){renderBeforeEq();if(page==='equalizer'){$('#crumb').textContent='ЗВУК';$('#view').innerHTML=eqScreen();drawEqCurve()}};
const eqDialog=document.createElement('dialog');eqDialog.className='eq-dialog';eqDialog.setAttribute('aria-label','Эквалайзер');document.body.append(eqDialog);

function refreshEqSurface(){if(eqDialog.open){eqDialog.innerHTML='<div class="eq-modal-top"><span class="eyebrow">SOULROOM / SOUND STUDIO</span><button id="closeEq" class="icon-button" aria-label="Закрыть эквалайзер"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div>'+eqScreen();const advanced=eqDialog.querySelector('.eq-adjustments'),details=document.createElement('details');details.className='eq-advanced';details.innerHTML='<summary>Тонкая настройка <span>Предусиление · тембр · стерео</span></summary>';if(advanced){advanced.before(details);details.append(advanced)}drawEqCurve();updateEqReduction(eqDialog)}else if(page==='equalizer')render()}

/**
 * Открыть панель. Повторный вызов не должен падать: `showModal()` на уже
 * открытом диалоге бросает InvalidStateError, а `document.body.append()` у
 * открытого модального диалога выдёргивает его из top layer — панель
 * «исчезала» внизу страницы. Поэтому открываем только из закрытого
 * состояния, а у открытого просто обновляем содержимое.
 */
function openEqualizer(){
  if(eqDialog.open){
    let isModal=false;
    try{isModal=eqDialog.matches(':modal')}catch{}
    if(isModal){refreshEqSurface();return}
    eqDialog.close();
  }
  try{if(focusOpen)focusPanel.append(eqDialog);else document.body.append(eqDialog)}catch{}
  try{eqDialog.showModal()}catch{try{eqDialog.show()}catch{}}
  refreshEqSurface();
  const close=eqDialog.querySelector('#closeEq');
  if(close)close.focus();
}

const eqDockButton=document.createElement('button');eqDockButton.dataset.openEq='';eqDockButton.id='eqDockButton';eqDockButton.title='Эквалайзер';eqDockButton.setAttribute('aria-label','Эквалайзер');eqDockButton.innerHTML=playerIcon('sliders');const eqDockHost=document.querySelector('.player-right');if(eqDockHost)eqDockHost.prepend(eqDockButton);

document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-open-eq]'))openEqualizer();if(e.target.closest&&e.target.closest('#closeEq'))eqDialog.close()});
eqDialog.addEventListener('click',e=>{if(e.target===eqDialog){const r=eqDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)eqDialog.close()}});
eqDialog.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation()});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('button');if(!b)return;if(b.dataset.eqPreset){eqSettings=cleanEq({...eqSettings,on:true,preset:b.dataset.eqPreset,bands:eqPresets[b.dataset.eqPreset].bands,preamp:0,bass:0,warmth:0,width:100});eqCompare=false;ensureEqGraph();applyEq();syncEqControls()}if(b.id==='eqCompare'){eqCompare=!eqCompare;applyEq();syncEqControls()}if(b.id==='eqReset'){eqSettings=cleanEq({preset:'flat',on:false});eqCompare=false;applyEq();syncEqControls()}},false);
document.addEventListener('input',e=>{const i=e.target.dataset.eqBand,k=e.target.dataset.eqSetting;if(i!==undefined){eqSettings.bands[+i]=+e.target.value;eqSettings.preset='custom';const out=$('#eqOut'+i);if(out)out.textContent=(+e.target.value>0?'+':'')+e.target.value}if(k){eqSettings=cleanEq({...eqSettings,[k]:+e.target.value});const out=$('#eq-'+k);if(out)out.textContent=eqSettingText(k)}if(i!==undefined||k){activateEqEdit();applyEq();document.querySelectorAll('[data-eq-preset]').forEach(n=>n.classList.toggle('selected',eqSettings.preset===n.dataset.eqPreset))}});
document.addEventListener('change',e=>{if(e.target.id==='eqEnabled'){eqSettings.on=e.target.checked;eqCompare=false;if(eqSettings.on)ensureEqGraph();applyEq();syncEqControls()}if(e.target.id==='eqSafe'){eqSettings.safe=e.target.checked;applyEq();syncEqControls()}});
document.addEventListener('click',e=>{if(eqSettings.on&&(e.target.closest&&e.target.closest('#play,#focusPlay,[data-track],[data-room],[data-mood],[data-focus-next]'))){ensureEqGraph();eqGraph?.ctx.resume().catch(()=>{})}},true);
audio.addEventListener('play',()=>{if(eqSettings.on)ensureEqGraph();eqGraph?.ctx.resume().catch(()=>{})});

setInterval(()=>{eqWatchTick();if((page!=='equalizer'&&!eqDialog.open)||!$('#eqMeter'))return;let db=-60;if(eqGraph&&!eqBypass&&eqGraph.ctx.state==='running'&&!audio.paused){const values=new Float32Array(eqGraph.analyser.fftSize);eqGraph.analyser.getFloatTimeDomainData(values);const rms=Math.sqrt(values.reduce((sum,x)=>sum+x*x,0)/values.length);db=Math.max(-60,Math.min(0,20*Math.log10(Math.max(.000001,rms))))}$('#eqMeter').value=db;$('#eqMeterValue').textContent=db<=-60?'−∞ дБFS':db.toFixed(1)+' дБFS'},150);

document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-sound-mode]');if(!b)return;const mode=b.dataset.soundMode;const curves={lofi:[2,3,2,0,-1,-3,-5,-7,-8,-9],nightcore:[-2,-1,0,1,2,3,4,5,5,4],slowed:[4,5,4,2,0,-1,-2,-3,-3,-2],vaporwave:[3,4,3,0,-2,-4,-5,-6,-6,-5]};
if(eqSettings.mode==='studio'&&mode!=='studio')localStorage.setItem('soulroom.studioEq',JSON.stringify(eqSettings));
if(mode==='studio'){
 let saved;try{saved=JSON.parse(localStorage.getItem('soulroom.studioEq'))}catch{}
 eqSettings=cleanEq({...eqSettings,...soundModes.studio,...saved,mode,on:true});
}else eqSettings=cleanEq({...eqSettings,...soundModes[mode],mode,on:true,bands:curves[mode],preset:'custom'});activateEqEdit();applyEq();syncEqControls()});
document.addEventListener('change',e=>{if(e.target.id==='eqPreservePitch'){eqSettings.preservePitch=e.target.checked;activateEqEdit();applyEq()}if(e.target.id==='eqNormalize'){eqSettings.normalize=e.target.checked;activateEqEdit();applyEq()}});

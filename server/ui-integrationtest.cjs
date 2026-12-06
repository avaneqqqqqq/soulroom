const fs=require('fs'),path=require('path'),assert=require('assert/strict');
/*
 * jsdom — devDependency (package.json), но в распакованной копии его может не
 * быть. Честно сообщаем SKIP вместо падения «Cannot find module 'jsdom'»:
 * тест UI без браузера не должен блокировать остальные проверки.
 */
let JSDOM,VirtualConsole;
try{({JSDOM,VirtualConsole}=require('jsdom'))}catch(error){
  console.log('SKIP: jsdom не установлен ('+(error&&error.code||error)+'). Установите npm.cmd install jsdom@31, чтобы прогнать UI-интеграцию без браузера.');
  process.exit(0);
}
const root=path.resolve(__dirname,'../dist');
const errors=[],requests=[],virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'http://127.0.0.1:5400/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole}),w=dom.window,d=w.document;
w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));w.AbortSignal=AbortSignal;w.AbortController=AbortController;w.scrollTo=()=>{};w.HTMLElement.prototype.scrollTo=function(o){this.scrollTop=o.top||0};w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};w.IntersectionObserver=class{observe(){}disconnect(){}};
Object.defineProperty(w.HTMLMediaElement.prototype,'paused',{get(){return this._paused!==false}});Object.defineProperty(w.HTMLMediaElement.prototype,'duration',{get(){return this._duration??180}});Object.defineProperty(w.HTMLMediaElement.prototype,'readyState',{get(){return this._readyState??4}});w.HTMLMediaElement.prototype.canPlayType=()=> 'probably';w.HTMLMediaElement.prototype.load=function(){};w.HTMLMediaElement.prototype.play=function(){this._paused=false;this.dispatchEvent(new w.Event('play'));this.dispatchEvent(new w.Event('playing'));return Promise.resolve()};w.HTMLMediaElement.prototype.pause=function(){this._paused=true;this.dispatchEvent(new w.Event('pause'))};
class Param{value=0;cancelScheduledValues(){}setTargetAtTime(v){this.value=v}}class AudioNode{gain=new Param();frequency=new Param();Q=new Param();connect(n){return n}disconnect(){}getFrequencyResponse(_f,m,p){m.fill(Math.pow(10,this.gain.value/20));p.fill(0)}getFloatTimeDomainData(v){v.fill(0)}}
class AudioContext{state='running';sampleRate=48000;currentTime=0;destination=new AudioNode();resume(){return Promise.resolve()}createGain(){return new AudioNode()}createMediaElementSource(){return new AudioNode()}createBiquadFilter(){return new AudioNode()}createChannelSplitter(){return new AudioNode()}createChannelMerger(){return new AudioNode()}createAnalyser(){const n=new AudioNode();n.fftSize=1024;return n}createConvolver(){return new AudioNode()}createBuffer(channels,length){const values=Array.from({length:channels},()=>new Float32Array(length));return {getChannelData:i=>values[i]}}createDynamicsCompressor(){const n=new AudioNode();for(const k of ['threshold','knee','ratio','attack','release'])n[k]=new Param();return n}}w.AudioContext=AudioContext;
let ytOptions;w.YT={Player:class{constructor(_id,options){ytOptions=options;queueMicrotask(()=>options.events.onReady())}mute(){}seekTo(){}pauseVideo(){}playVideo(){}getPlayerState(){return 2}getCurrentTime(){return 0}setPlaybackRate(){}destroy(){}}};
const noop=()=>()=>{};w.playerDesktop={isDesktop:true,onAuthProgress:noop,onAuthChanged:noop,onUpdateState:noop,updateStatus:async()=>({stage:'development'}),checkUpdate:async()=>({stage:'current'}),setFullscreen:async()=>true,recheckAuth:async()=>({ok:true})};
const items=Array.from({length:6},(_,i)=>({id:'sc:'+(100+i),source:'soundcloud',sourceId:String(100+i),title:'Песня '+(i+1),artists:['Артист'],duration:180,playable:true,cover:'https://i1.sndcdn.com/cover-'+i+'.jpg'}));
w.fetch=async(url,options={})=>{const u=new URL(url,w.location.href);requests.push({path:u.pathname,query:u.search,body:options.body});let data={};if(u.pathname==='/api/health')data={ok:true};else if(u.pathname==='/api/status')data={sources:{yandex:{connected:true},soundcloud:{connected:true,accountConnected:true},spotify:{connected:false}},configured:{}};else if(u.pathname==='/api/settings')data={settings:{wave:{sources:['yandex'],defaultSource:null}}};else if(u.pathname.startsWith('/api/artist-catalog/'))data={id:'artist',items:[{...items[0],source:u.pathname.split('/').pop()}]};else if(u.pathname==='/api/network')data={transportMode:'auto',relays:{}};else if(u.pathname==='/api/wave/stations')data={categories:[{type:'genre',label:'Жанры',stations:[{id:'genre:rock',name:'Рок'},{id:'genre:ambient',name:'Ambient'}]},{type:'mood',label:'Настроение',stations:[{id:'mood:calm',name:'Спокойное'},{id:'mood:sad',name:'Меланхоличное'}]},{type:'activity',label:'Занятие',stations:[{id:'activity:work',name:'Фокус'}]}]};else if(u.pathname==='/api/wave')data={items,engine:'local-taste',batchId:'test-batch'};else if(u.pathname.startsWith('/api/likes'))data={groups:[{source:u.searchParams.get('sources'),items}]};else if(u.pathname.startsWith('/api/lyrics/'))data={synced:[{time:1,text:'Первая строка'},{time:17,text:'Вторая строка'}]};else if(u.pathname==='/api/clips')data={items:[{id:'abcdefghijk',provider:'youtube',title:'Артист Песня official'}]};else if(u.pathname.startsWith('/api/playlists/')&&u.pathname!=='/api/playlists/yandex')data={items};else if(u.pathname==='/api/playlists/yandex')data={items:[{id:'yandex:1:2',title:'Из сервиса',trackCount:6}]};else if(u.pathname==='/api/stream/preload')data={warming:true};return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}})};
const tick=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};const click=s=>{const el=d.querySelector(s);assert.ok(el,'Missing '+s);el.click()};
(async()=>{try{
 for(const script of d.querySelectorAll('script[src]'))require('vm').runInContext(fs.readFileSync(path.join(root,script.getAttribute('src')),'utf8'),dom.getInternalVMContext(),{filename:script.getAttribute('src')});
 await tick();assert.equal(errors.length,0,errors.join('\n'));assert.equal(d.querySelectorAll('.rooms [data-room]').length,4);assert.match(d.querySelector('.rooms img').src,/api\/artwork/);assert.ok(d.querySelector('#chooseMood').textContent.trim().length);
 click('[data-page="connections"]');await tick();const select=d.querySelector('#discoveryMode');select.value='yandex';select.dispatchEvent(new w.Event('change',{bubbles:true}));await tick();click('[data-page="home"]');await tick();assert.ok(requests.some(r=>r.path==='/api/wave'&&new URLSearchParams(r.query).get('sources')==='yandex'));
 click('#chooseMood');assert.equal(d.querySelector('.mood-picker').open,true);click('[data-pick-mood="0"]');await tick();assert.equal(d.querySelectorAll('#waveTracks [data-track]').length,6);assert.equal(d.querySelector('#moreWave'),null);assert.ok(d.querySelector('#waveSentinel'));assert.equal(d.querySelector('audio').paused,true);
 assert.match(d.querySelector('.wave-hero .wave-backdrop').src,/api\/artwork/);click('#chooseStation');click('[data-station-tab="genre"]');click('[data-pick-station="genre:rock"]');await tick();assert.ok(requests.some(r=>r.path==='/api/wave'&&new URLSearchParams(r.query).get('station')==='genre:rock'),'genre must request its own station');assert.match(d.querySelector('.station-trigger').textContent,/Рок/);click('#waveTracks [data-artist-name]');await tick();assert.equal(d.querySelectorAll('[data-artist-filter]').length,4);click('[data-artist-filter=yandex]');assert.equal(d.querySelectorAll('#view .track-row').length,1);click('.brand-mark');await tick();assert.ok(d.querySelector('nav [data-page=home].active'));assert.ok(d.querySelector('#chooseMood'));click('nav [data-page=wave]');await tick();click('#waveTracks [data-open-track]');await tick();assert.equal(d.querySelector('#focusPlayer').classList.contains('hidden'),false);assert.equal(d.querySelector('#focusTitle').textContent,'Песня 1');require('vm').runInContext("current.source='soundcloud'",dom.getInternalVMContext());const media=d.querySelector('audio');media._duration=10;media.currentTime=5;media.dispatchEvent(new w.Event('durationchange'));assert.equal(d.querySelector('#duration').textContent,'3:00');assert.equal(d.querySelector('#focusDuration').textContent,'3:00');assert.ok(Number(d.querySelector('#seek').value)<30);const focusSeek=d.querySelector('#focusSeek');focusSeek.value='500';focusSeek.dispatchEvent(new w.Event('input',{bubbles:true}));assert.match(media.src,/seek=1/);media._duration=180;media.dispatchEvent(new w.Event('loadedmetadata'));assert.equal(media.currentTime,90);media._duration=180;media.currentTime=0;click('#focusPlayer [data-cover-mode-toggle]');assert.equal(d.body.dataset.coverMode,'true');click('#focusPlayer [data-cover-mode-toggle]');assert.equal(d.body.dataset.coverMode,'false');assert.match(d.querySelector('#focusCover').style.backgroundImage,/api\/artwork/);click('[data-lyric="1"]');assert.equal(d.querySelector('audio').currentTime,17);
 require('vm').runInContext("lyricsLines[1].words=[{start:17,end:17.5,text:'Первое'},{start:17.5,end:18,text:'Второе'}];renderLyrics();audio.currentTime=17.2;updateFocusTime()",dom.getInternalVMContext());assert.equal(d.querySelector('.current-word').textContent,'Первое');
 click('[data-focus-control="like"]');assert.equal(d.querySelector('[data-focus-control="like"]').getAttribute('aria-pressed'),'true');
 click('[data-focus-tab="clips"]');await tick();assert.equal(ytOptions.playerVars.controls,0);assert.match(d.querySelector('#clipsStatus').textContent,/следует/);
 click('#focusPlayer [data-open-eq]');assert.equal(d.querySelector('.eq-dialog').open,true);click('[data-sound-mode="nightcore"]');assert.equal(d.querySelector('audio').playbackRate,1.25);assert.equal(d.querySelector('audio').preservesPitch,false);const band=d.querySelector('[data-eq-band="0"]');band.value='8';band.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(d.querySelector('#eqEnabled').checked,true);click('#closeEq');click('#closeFocus');
 // ---- эквалайзер: labsoul-механика (без автоприглушения), идемпотентная панель, CORS ----
 const evalPage=code=>require('vm').runInContext(code,dom.getInternalVMContext());
 click('#eqDockButton');assert.equal(d.querySelector('.eq-dialog').open,true);
 click('#eqDockButton');assert.equal(d.querySelector('.eq-dialog').open,true,'повторный клик по кнопке не должен ломать панель');
 assert.equal(d.querySelectorAll('.eq-dialog').length,1);assert.equal(d.querySelectorAll('#eqDockButton').length,1);
 assert.equal(errors.length,0,errors.join('\n'));
 await w.play(items[1]);assert.equal(d.querySelector('audio').crossOrigin,'anonymous','поток обязан грузиться в CORS-режиме');
 assert.match(d.querySelector('audio').src,/\/api\/stream\/soundcloud\//);
 assert.equal(evalPage('eqSettings.safe'),false,'авто-приглушение должно быть выключено по умолчанию');
 const eqOn=d.querySelector('#eqEnabled');if(!eqOn.checked)eqOn.click();
 assert.equal(evalPage('eqSettings.on'),true);
 d.querySelector('#eqReset').click();
 assert.equal(evalPage('eqGraph.pre.gain.value'),1,'нейтральный эквалайзер не меняет громкость');
 const lowBand=d.querySelector('[data-eq-band="0"]');lowBand.value='12';lowBand.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(evalPage('eqGraph.bands[0].gain.value'),12,'ползунок полосы попадает в gain узла 1:1');
 assert.equal(evalPage('eqGraph.pre.gain.value'),1,'подъём полосы не приседает весь микс');
 assert.equal(evalPage('eqGraph.dynamics.ratio.value'),1,'ограничитель выключен по умолчанию');
 const safeBox=d.querySelector('#eqSafe');safeBox.click();assert.equal(evalPage('eqGraph.dynamics.ratio.value'),20,'ограничитель — лимитер, а не статичное приглушение');
 safeBox.click();
 click('#eqCompare');assert.equal(evalPage('JSON.stringify(eqGraph.bands.map(n=>n.gain.value))'),'[0,0,0,0,0,0,0,0,0,0]','A/B compare обходит обработку');
 click('#eqCompare');
 click('#closeEq');
 click('[data-page="favorites"]');await tick();click('[data-favorite-mode="playlists"]');click('#newPlaylist');d.querySelector('#playlistName').value='Тестовый плейлист';d.querySelector('#playlistNameForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));click('#addPlayingPlaylist');await tick();assert.equal(d.querySelectorAll('#playlistTracks [data-track]').length,1);click('#openPlaylistImport');click('[data-list-remote-playlists="yandex"]');await tick();click('[data-copy-remote-playlist="0"]');await tick();assert.equal(d.querySelectorAll('#playlistTracks [data-track]').length,6);
 click('[data-page="library"]');assert.equal(d.querySelectorAll('[data-track^="demo:"]').length,0);
 click('[data-page="search"]');await tick();
 const originalFetch=w.fetch;let finishSlow;
 w.fetch=async(url,opt)=>{
   const u=new URL(url,w.location.href);
   if(u.pathname!=='/api/search')return originalFetch(url,opt);
   const source=u.searchParams.get('sources');
   if(source==='soundcloud')await new Promise(resolve=>{finishSlow=resolve});
   return {ok:true,json:async()=>({groups:[{source,items:[{...items[0],id:source+':222',source}]}]})};
 };
 const searching=w.search('fixture','soundcloud,yandex');await tick();
 assert.ok(d.querySelector('#results [data-track="yandex:222"]'));
 await w.search('','yandex');finishSlow();await searching;
 assert.equal(d.querySelectorAll('#results [data-track]').length,0);
 w.fetch=originalFetch;
 click('[data-page="appearance"]');click('[data-preset="rose"]');
 const accent=d.querySelector('[data-appearance="accent"]');accent.value='#3388cc';accent.dispatchEvent(new w.Event('input',{bubbles:true}));
 click('#theme');click('#theme');assert.equal(d.body.dataset.palette,'rose');assert.equal(d.documentElement.style.getPropertyValue('--accent'),'#3388cc');
 click('[data-appearance="amoled"]');assert.equal(d.body.dataset.amoled,'true');
 click('[data-appearance="cyber"]');assert.equal(d.body.dataset.cyber,'true');
 click('[data-page="favorites"]');if(d.querySelector('[data-favorite-mode="tracks"]'))click('[data-favorite-mode="tracks"]');
 assert.ok(d.querySelector('[data-now-cover="playing"]'));click('#dismissTrack');assert.equal(d.querySelector('audio').paused,true);assert.ok(!d.querySelector('[data-now-cover="playing"]'));
 assert.equal(d.querySelector('#openExtras'),null);click('nav [data-page=appearance]');await tick();click('.player [data-mini-toggle]');assert.equal(d.body.dataset.mini,'true');click('#restoreFullPlayer');assert.equal(d.body.dataset.mini,'false');const lyricSize=d.querySelector('#view [data-extra="lyricsSize"]');lyricSize.value='42';lyricSize.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(d.documentElement.style.getPropertyValue('--lyric-size'),'42px');assert.equal(d.documentElement.style.getPropertyValue('--lyric-panel'),'0%');
 click('[data-page="favorites"]');click('[data-favorite-mode="playlists"]');click('#openPlaylistImport');const listText=d.querySelector('#trackListText');listText.value='Artist — Imported first\nArtist — Imported second';d.querySelector('#offlineImportForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.match(d.querySelector('#offlineImportPreview').textContent,/2 треков/);click('#commitOfflineImport');assert.equal(d.querySelectorAll('#playlistTracks [data-track]').length,2);
 click('[data-page="connections"]');await tick();
 assert.match(d.querySelector('.connection-guide').textContent,/127\.0\.0\.1\/spotify-callback/);
 assert.match(d.querySelector('.connection-guide').textContent,/PKCE/);
 const beforeTransferFetch=w.fetch;
 let failSecond=true;
 w.fetch=async(url,options)=>{const u=new URL(url,w.location.href);let data;
  if(u.pathname==='/api/playlists/spotify')data={items:[{id:'spotify:first',title:'First list',trackCount:2},{id:'spotify:second',title:'Second list',trackCount:2}]};
  else if(u.pathname==='/api/playlists/spotify/spotify%3Afirst')data={items};
  else if(u.pathname==='/api/playlists/spotify/spotify%3Asecond')data=failSecond?{error:'UPSTREAM',message:'Fixture temporary failure'}:{items};
  else return beforeTransferFetch(url,options);
  return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}})
 };
 const playlistsBefore=evalPage('ownPlaylists.length');
 click('[data-spotify-copy-playlists]');await tick();assert.equal(d.querySelectorAll('[data-spotify-playlist]').length,2);
 click('[data-run-spotify-transfer]');await tick();assert.equal(evalPage('ownPlaylists.length'),playlistsBefore+1);assert.equal(d.querySelector('[data-spotify-playlist="0"]').disabled,true);assert.match(d.querySelector('#spotifyTransferStatus').textContent,/Не удалось: 1/);
 failSecond=false;click('[data-run-spotify-transfer]');await tick();assert.equal(evalPage('ownPlaylists.length'),playlistsBefore+2);click('[data-close-spotify-transfer]');w.fetch=beforeTransferFetch;
 click('[data-spotify-copy-likes]');await tick();assert.match(d.querySelector('#spotifyTransferNotice').textContent,/перенесено треков/);
 click('[data-library-file]');const exported={playlists:[{name:'Export first',items:[{track:{trackName:'Song one',artistName:'Artist'}}]},{name:'Export second',items:[{track:{trackName:'Song two',artistName:'Artist'}}]}]};d.querySelector('#trackListText').value=JSON.stringify(exported);d.querySelector('#offlineImportForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(d.querySelector('#offlineImportDestination').value,'structure');click('#commitOfflineImport');assert.equal(d.querySelectorAll('#playlistTracks [data-track]').length,1);assert.equal(evalPage('ownPlaylists.at(-1).title'),'Export second');
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS: complete UI initialization, real-cover routing, source defaults, mood chooser, wave, large player, lyric seeking, heart, automatic clip, EQ speed/bands, EQ panel idempotence, CORS audio, no auto-ducking, limiter, A/B, playlists, Spotify selected transfers/retry without duplicates, likes copy and structured file import. No real audio or browser used.');
}finally{dom.window.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});

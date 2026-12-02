const favoriteSources=['yandex','soundcloud','spotify'];let favoriteFilter=localStorage.getItem('soulroom.favoriteFilter')||'all';if(!['all','soulroom',...favoriteSources].includes(favoriteFilter))favoriteFilter='all';
let favoriteVisibleCount=250;
const favoriteGroups=Object.fromEntries(favoriteSources.map(source=>[source,{items:[],loading:false,loaded:false,limit:100,cursor:null,done:false,error:'',cached:false,total:null}]));
function favoriteItems(){const byId=new Map(tracks.map(t=>[t.id,t]));const own=[...likes].reverse().map(id=>byId.get(id)||find(id)).filter(Boolean);const list=favoriteFilter==='soulroom'?own:favoriteFilter==='all'?[...own,...favoriteSources.flatMap(s=>favoriteGroups[s].items)]:favoriteGroups[favoriteFilter].items;return [...new Map(list.map(t=>[t.id,t])).values()]}
function favoritesScreen(){const items=favoriteItems(),selected=favoriteFilter==='all'?favoriteSources:favoriteFilter==='soulroom'?[]:[favoriteFilter];return heading('Любимое, отовсюду.',`${items.length} треков · ${favoriteFilter==='all'?'твои источники вместе':favoriteFilter==='soulroom'?'сохранено в soulroom':serviceNames[favoriteFilter]}`)+`<div class="favorite-toolbar"><div class="filters favorite-filters">${[['all','Всё'],['yandex','Яндекс.Музыка'],['soundcloud','SoundCloud'],['spotify','Spotify'],['soulroom','В soulroom']].map(([k,v])=>`<button data-favorite-filter="${k}" class="${favoriteFilter===k?'selected':''}">${v}</button>`).join('')}</div><button class="secondary" id="refreshFavorites" ${!backend||!selected.length?'disabled':''}>Обновить</button></div><div class="favorite-statuses">${selected.map(source=>{const g=favoriteGroups[source];return `<div class="favorite-status ${g.error?'warning':''}"><strong>${serviceNames[source]}</strong><span>${!backend?'Подключи источник в локальном приложении':g.loading?('Загружено '+g.items.length+(g.total?' из '+g.total:'')+' · продолжаем…'):g.error?esc(g.error):g.loaded?g.items.length+' треков':''}${g.cached?' · сохранённая копия':''}</span>${g.error||!backend?'<button data-page="connections">Подключить ↗</button>':''}</div>`}).join('')}</div><div id="favoriteTracks">${items.length?items.slice(0,favoriteVisibleCount).map(row).join(''):`<div class="empty"><h2>${selected.some(s=>favoriteGroups[s].loading)?'Собираем любимые песни…':'Здесь появится твоя музыка'}</h2><p>${favoriteFilter==='soulroom'?'Сохраняй треки сердцем в soulroom.':'Подключи аккаунты — плеер загрузит их избранное. Локальные сохранения доступны во вкладке «В soulroom».'}</p><button class="primary" data-page="connections">Открыть подключения</button></div>`}</div>${items.length>favoriteVisibleCount?'<div id="favoriteRowsTail" aria-hidden="true" style="height:1px"></div>':''}<p class="favorite-footnote">Новые лайки — в начале. Вся библиотека загружается автоматически, без прокрутки. Сердце в списке сохраняет трек в soulroom; избранное в сервисах не меняется.</p>`}
async function loadFavoriteSource(source,force=false,more=false){
 const g=favoriteGroups[source];if(!backend||g.loading||g.loaded&&!force&&!more||more&&g.done)return;
 const cursor=more?g.cursor:null;g.loading=true;g.error='';if(page==='favorites')renderFavorites();
 try{const d=await api('likes?sources='+source+'&limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
 const result=d.groups?.find(x=>x.source===source);if(!result)throw Error('Сервис не ответил. Повтори загрузку.');
 if(result.error&&!result.cached)throw Error(result.message||result.error);
 const incoming=Array.isArray(result.items)?result.items:[];
 g.items=[...new Map([...(more?g.items:[]),...incoming].map(t=>[t.id,t])).values()];
 g.total=Number(result.total)>0?Number(result.total):null;g.cached=!!result.cached;g.error=result.message||'';g.cursor=result.nextCursor||null;g.done=!g.cursor||g.cursor===cursor;g.loaded=true;
 }catch(e){g.error=e.message;g.loaded=true}finally{g.loading=false;if(page==='favorites')renderFavorites()}
}
function renderFavorites(){if(page==='favorites')$('#view').innerHTML=favoritesScreen()}
const favoriteLibraryTasks=new Map();
function loadFavoriteLibrary(source,force=false){
 const g=favoriteGroups[source];if(!backend||!g)return Promise.resolve();
 if(favoriteLibraryTasks.has(source)){if(force)g.refreshQueued=true;return favoriteLibraryTasks.get(source)}
 if(g.loaded&&!force&&(g.done||g.cached||g.error))return Promise.resolve();
 const task=(async()=>{
  const cursors=new Set();let more=!force&&g.loaded&&!!g.cursor&&!g.cached&&!g.done;
  do{
   const cursor=more?g.cursor:null;if(cursor&&cursors.has(cursor)){g.error='Сервис повторил страницу. Нажми «Обновить», чтобы повторить загрузку.';break}if(cursor)cursors.add(cursor);
   await loadFavoriteSource(source,force||!g.loaded,more);force=false;
   if(g.loading||g.error||g.cached||g.done||!g.cursor)break;
   more=true;
  }while(backend);
 })().finally(()=>{favoriteLibraryTasks.delete(source);if(page==='favorites')renderFavorites();if(g.refreshQueued){g.refreshQueued=false;loadFavoriteLibrary(source,true)}});
 favoriteLibraryTasks.set(source,task);return task;
}
const renderBeforeFavorites=render;render=function(){renderBeforeFavorites();if(page==='favorites'){renderFavorites();const requested=favoriteFilter==='all'?favoriteSources:favoriteFilter==='soulroom'?[]:[favoriteFilter];for(const source of requested)loadFavoriteLibrary(source)}};
const findBeforeFavorites=find;find=function(id){return findBeforeFavorites(id)||favoriteSources.flatMap(s=>favoriteGroups[s].items).find(t=>t.id===id)};
document.addEventListener('click',e=>{if(page!=='favorites')return;const track=e.target.closest('#favoriteTracks [data-track]');if(track&&!e.target.closest('[data-like],[data-track-actions],[data-open-track]')){e.stopImmediatePropagation();queue=favoriteItems();play(find(track.dataset.track))}},true);
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.favoriteFilter){favoriteFilter=b.dataset.favoriteFilter;favoriteVisibleCount=250;localStorage.setItem('soulroom.favoriteFilter',favoriteFilter);render()}if(b.id==='refreshFavorites'||b.id==='moreFavorites'){const requested=favoriteFilter==='all'?favoriteSources:favoriteFilter==='soulroom'?[]:[favoriteFilter];for(const source of requested)loadFavoriteLibrary(source,true)}});
document.addEventListener('backend-ready',()=>{for(const source of favoriteSources)loadFavoriteLibrary(source);if(page==='favorites')render()});
window.playerDesktop?.onAuthChanged?.(data=>{for(const source of favoriteSources.filter(s=>!data?.source||s===data.source))loadFavoriteLibrary(source,true)});
const connectionsBeforeSpotify=connectionsScreen;connectionsScreen=function(){let html=connectionsBeforeSpotify();const form='<p>Для личных лайков войди с правом чтения библиотеки. Client Secret не нужен.</p><form id="spotifyUserForm"><label for="spotifyUserClient">Client ID приложения Spotify</label><input id="spotifyUserClient" placeholder="Client ID (32 символа)" autocomplete="off" required '+(!backend?'disabled':'')+'><p>Добавь в настройках приложения Spotify адрес возврата: <code>'+esc(backend?location.origin+'/spotify-callback':'http://127.0.0.1:5288/spotify-callback')+'</code></p><button class="primary" '+(!backend?'disabled':'')+'>Войти и загрузить лайки</button></form><p id="spotifyUserNotice" role="status"></p>';html=html.replace('Каталог · поиск версии','Избранное · каталог').replace('Подключи каталог через Client ID и Client Secret. Для прослушивания полного трека найди его версию в Яндексе или SoundCloud.','Войди в аккаунт для загрузки лайков. Для прослушивания полного трека найди его версию в Яндексе или SoundCloud.').replace('<form id="spotifyForm">',form+'<details><summary>Подключить только каталог</summary><form id="spotifyForm">').replace('</form><p id="detail-spotify"','</form></details><p id="detail-spotify"');return html};
let spotifyLoginTimer;
document.addEventListener('submit',async e=>{if(e.target.id!=='spotifyUserForm')return;e.preventDefault();const clientId=$('#spotifyUserClient').value.trim(),notice=$('#spotifyUserNotice'),button=e.target.querySelector('button'),started=Date.now();if(!/^[a-zA-Z0-9]{32}$/.test(clientId))return toast('Client ID должен содержать 32 символа.');button.disabled=true;try{if(window.playerDesktop?.signInSpotify){const d=await window.playerDesktop.signInSpotify(clientId);if(!d.ok)throw Error(d.message||'Не удалось открыть Spotify.');notice.textContent='Заверши вход в открывшемся браузере. После него вернись в soulroom.'}else{const d=await api('spotify/login',{method:'POST',body:JSON.stringify({clientId})});notice.innerHTML=`<a class="primary" href="${esc(d.url)}" target="_blank" rel="noopener">Продолжить в Spotify ↗</a>`}clearInterval(spotifyLoginTimer);spotifyLoginTimer=setInterval(async()=>{if(Date.now()-started>600000){clearInterval(spotifyLoginTimer);return}try{const s=await api('spotify/user-status');if(s.connected&&s.authorizedAt>=started){clearInterval(spotifyLoginTimer);favoriteGroups.spotify.loaded=false;toast('Spotify подключён. Загружаем любимое.');if($('#spotifyUserNotice'))$('#spotifyUserNotice').textContent='Аккаунт Spotify подключён.';loadFavoriteSource('spotify',true);refreshConnections()}}catch{}},2500)}catch(err){notice.textContent=err.message}finally{button.disabled=false}});
window.playerDesktop?.onAuthChanged(data=>{if(favoriteGroups[data.source]){favoriteGroups[data.source].loaded=false;if(page==='favorites')loadFavoriteSource(data.source,true)}});

/* --- 0.2.6: «сейчас играет» с временем и перемоткой в «Избранном» --- */
function favoriteNowData(){
  const duration=playbackDuration();
  const position=Number(audio.currentTime)||0;
  return {position,duration};
}
function favoriteNowCover(){
  return current&&current.cover?`<img src="${esc(current.cover)}" alt="" loading="lazy">`:'<span class="favorite-now-note">&#9834;</span>';
}
function favoriteNowMarkup(){
  if(!current)return '<section class="favorite-now is-idle" aria-label="Сейчас играет"><div class="favorite-now-text"><span class="eyebrow">СЕЙЧАС ИГРАЕТ</span><strong>Ничего не играет</strong><small>Выбери трек — здесь появятся время и перемотка.</small></div></section>';
  const {position,duration}=favoriteNowData();
  return `<section class="favorite-now" aria-label="Сейчас играет">
<button class="favorite-now-art" id="favNowOpen" aria-label="Открыть большой плеер">${favoriteNowCover()}</button>
<div class="favorite-now-text"><span class="eyebrow">СЕЙЧАС ИГРАЕТ</span><button class="favorite-now-title" id="favNowOpenTitle">${esc(current.title)}</button><small>${esc(artist(current))}</small></div>
<div class="favorite-now-time"><span id="favNowClock">${fmt(position)} / ${fmt(duration)}</span><input id="favNowSeek" class="favorite-now-seek" type="range" min="0" max="1000" step="1" value="${duration?Math.round(Math.min(1,position/duration)*1000):0}" aria-label="Позиция трека"></div>
<button class="favorite-now-play" id="favNowPlay" aria-label="${audio.paused?'Воспроизвести':'Пауза'}">${playerIcon(audio.paused?'play':'pause')}</button>
<button class="favorite-now-open" id="favNowBig" aria-label="Открыть большой плеер">${playerIcon('expand')}</button>
</section>`;
}
let favoriteNowSeeking=false,favoriteNowTimer=0;
function paintFavoriteNow(){
  if(page!=='favorites')return;
  const host=$('#view');if(!host)return;
  let node=$('#favoriteNow');
  if(!node){node=document.createElement('div');node.id='favoriteNow';host.prepend(node)}
  node.innerHTML=favoriteNowMarkup();
  favoriteNowSeeking=false;
  updateFavoriteNow(true);
}
function updateFavoriteNow(force){
  if(page!=='favorites')return;
  const node=$('#favoriteNow');if(!node)return;
  const idle=node.querySelector('.favorite-now.is-idle');
  if(idle&&current){paintFavoriteNow();return}
  if(!idle&&!current){paintFavoriteNow();return}
  if(idle)return;
  const {position,duration}=favoriteNowData();
  const clock=$('#favNowClock');if(clock)clock.textContent=`${fmt(position)} / ${fmt(duration)}`;
  const seek=$('#favNowSeek');
  if(seek&&(force||!favoriteNowSeeking)){const ratio=duration?Math.min(1,position/duration):0;const next=String(Math.round(ratio*1000));if(seek.value!==next)seek.value=next}
  const play=$('#favNowPlay');
  if(play){const state=audio.paused?'paused':'playing';if(play.dataset.state!==state){play.dataset.state=state;play.innerHTML=playerIcon(audio.paused?'play':'pause');play.setAttribute('aria-label',audio.paused?'Воспроизвести':'Пауза')}}
  const title=$('#favNowOpenTitle');if(title&&title.textContent!==current.title)title.textContent=current.title;
  const art=node.querySelector('.favorite-now-art');
  if(art&&art.dataset.cover!==(current.cover||'')){art.dataset.cover=current.cover||'';art.innerHTML=favoriteNowCover()}
}
const renderFavoritesBeforeNow=renderFavorites;
renderFavorites=function(){renderFavoritesBeforeNow();paintFavoriteNow();observeFavoritesTail();if(typeof syncFavoriteCovers==='function')syncFavoriteCovers()};
for(const favoriteNowEvent of ['timeupdate','play','pause','durationchange','loadedmetadata','seeked','emptied','ended'])audio.addEventListener(favoriteNowEvent,()=>{if(page!=='favorites')return;clearTimeout(favoriteNowTimer);favoriteNowTimer=setTimeout(()=>updateFavoriteNow(),16)});
document.addEventListener('click',e=>{
  if(page!=='favorites'||!e.target.closest('#favoriteNow'))return;
  if(e.target.closest('#favNowPlay')){if(!current)return;if(audio.paused)audio.play().catch(()=>{});else audio.pause();return}
  if(e.target.closest('#favNowOpen,#favNowOpenTitle,#favNowBig')){if(typeof openFocus==='function'&&current)openFocus()}
},true);
document.addEventListener('input',e=>{if(e.target.id!=='favNowSeek')return;favoriteNowSeeking=true;const {duration}=favoriteNowData();const clock=$('#favNowClock');if(clock)clock.textContent=`${fmt((Number(e.target.value)/1000)*(duration||0))} / ${fmt(duration)}`});
document.addEventListener('change',e=>{if(e.target.id!=='favNowSeek')return;const {duration}=favoriteNowData();audio.currentTime=(Number(e.target.value)/1000)*(duration||0);favoriteNowSeeking=false;updateFavoriteNow(true)});
document.addEventListener('pointerup',()=>{if(favoriteNowSeeking){favoriteNowSeeking=false;setTimeout(()=>updateFavoriteNow(true),60)}});


let favoritesTailObserver;
function observeFavoritesTail(){
 favoritesTailObserver?.disconnect();const tail=document.querySelector('#favoriteRowsTail');
 if(page!=='favorites'||!tail||!('IntersectionObserver' in window))return;
 favoritesTailObserver=new IntersectionObserver(entries=>{if(page!=='favorites'||!entries.some(e=>e.isIntersecting))return;favoriteVisibleCount+=250;renderFavorites()},{rootMargin:'500px'});favoritesTailObserver.observe(tail);
}

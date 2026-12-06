const appearanceDefaults={sidebarWidth:232,artBackground:false,heroVisible:true,theme:'forest',accent:'#d9f299',radius:12,density:'comfortable',font:'Manrope',scale:100,artwork:true,motion:true,contrast:100};
const palettes={forest:['#151716','#111312','#1d201e','#eeeee7','#858b83','#ffffff12','#d9f299','#1b2313'],paper:['#eeeee5','#e5e7dc','#dfe3d7','#242d24','#63705c','#20302020','#a9c86c','#18240c'],midnight:['#101522','#0b101b','#1a2234','#e5eafa','#939fb8','#ffffff18','#b5c7ff','#15203d'],sepia:['#e8dfce','#ded3bd','#d5c8ae','#332c22','#776952','#332c2224','#b68b47','#201a10'],black:['#000000','#050505','#111111','#f2f2f2','#a0a0a0','#ffffff28','#d9f299','#15200c']};
Object.assign(palettes,{ocean:['#101e22','#0b171b','#182b30','#e4f1ee','#8ea9a9','#ffffff18','#96ddd1','#102421'],rose:['#21181d','#191216','#30222b','#f1e6eb','#b09aa7','#ffffff18','#edb5ca','#301321'],sand:['#27231b','#1d1a14','#352f23','#eee9db','#ada38d','#ffffff18','#dcc78e','#28200d']});
function sanitizeAppearance(x){const d={...appearanceDefaults};if(!x||typeof x!=='object')return d;if(Object.hasOwn(palettes,x.theme))d.theme=x.theme;if(/^#[0-9a-f]{6}$/i.test(x.accent))d.accent=x.accent;for(const [k,min,max]of [['radius',0,28],['scale',85,120],['contrast',80,120]])if(Number.isFinite(+x[k]))d[k]=Math.min(max,Math.max(min,+x[k]));if(['comfortable','compact'].includes(x.density))d.density=x.density;if(['Manrope','Segoe UI','Georgia'].includes(x.font))d.font=x.font;for(const k of ['artwork','motion'])if(typeof x[k]==='boolean')d[k]=x[k];for(const k of ['artBackground','heroVisible'])if(typeof x[k]==='boolean')d[k]=x[k];if(Number.isFinite(+x.sidebarWidth))d.sidebarWidth=Math.max(200,Math.min(290,+x.sidebarWidth));return d}
let srInitialRaw=null;let appearance;try{srInitialRaw=localStorage.getItem('soulroom.appearance');appearance=sanitizeAppearance(JSON.parse(srInitialRaw))}catch{appearance={...appearanceDefaults}}
let enabledSources;try{enabledSources=JSON.parse(localStorage.getItem('soulroom.sources'));if(!Array.isArray(enabledSources))throw Error();enabledSources=enabledSources.filter(x=>['yandex','soundcloud','spotify'].includes(x));if(!enabledSources.length)throw Error()}catch{enabledSources=['yandex','soundcloud','spotify']}
function applyAppearance(){document.body.dataset.artBackground=appearance.artBackground;document.body.dataset.heroVisible=appearance.heroVisible;document.documentElement.style.setProperty('--sidebar-width',appearance.sidebarWidth+'px');const p=palettes[appearance.theme];document.body.classList.remove('light');['bg','side','panel','text','muted','line','accent','ink'].forEach((k,i)=>document.documentElement.style.setProperty('--'+k,k==='accent'?appearance.accent:p[i]));document.documentElement.style.setProperty('--radius',appearance.radius+'px');document.documentElement.style.setProperty('--ui-font',`"${appearance.font}"`);document.documentElement.style.setProperty('--ui-scale',appearance.scale/100);document.body.dataset.density=appearance.density;document.body.dataset.artwork=appearance.artwork;document.body.dataset.motion=appearance.motion;document.body.dataset.palette=appearance.theme;document.documentElement.style.setProperty('--image-contrast',appearance.contrast/100);localStorage.setItem('soulroom.appearance',JSON.stringify(appearance))}
applyAppearance();
function appearanceScreen(){return heading('Как тебе нравится.','Твоё оформление сохраняется на этом устройстве.')+`<div class="appearance-preview"><span class="eyebrow">ТВОЙ ОБЛИК</span><h2>Пространство звучит по-твоему.</h2><p>Цвет, ритм, детали — всё под тебя.</p><button class="primary" data-room="0">▶ Послушать сессию</button></div><div class="settings-card"><h3>Атмосфера</h3><div class="theme-presets">${[['forest','Лес'],['paper','День'],['midnight','Полночь'],['sepia','Бумага'],['black','Чёрный'],['ocean','Океан'],['rose','Роза'],['sand','Песок']].map(([k,v])=>`<button data-preset="${k}" class="preset ${appearance.theme===k?'selected':''}" style="--swatch:${palettes[k][0]};--swatch-text:${palettes[k][3]}"><span>Aa</span>${v}</button>`).join('')}</div></div><div class="settings-card appearance-controls"><h3>Тонкая настройка</h3><label>Акцент <input type="color" data-appearance="accent" value="${appearance.accent}"></label><label>Скругление <output id="radiusValue">${appearance.radius} px</output><input type="range" data-appearance="radius" aria-label="Скругление" min="0" max="28" value="${appearance.radius}"></label><label>Размер текста <output id="scaleValue">${appearance.scale}%</output><input type="range" data-appearance="scale" aria-label="Размер текста" min="85" max="120" value="${appearance.scale}"></label><label>Контраст обложек <output id="contrastValue">${appearance.contrast}%</output><input type="range" data-appearance="contrast" aria-label="Контраст обложек" min="80" max="120" value="${appearance.contrast}"></label><label>Плотность <select data-appearance="density" aria-label="Плотность">${[['comfortable','Свободно'],['compact','Компактно']].map(([k,v])=>`<option value="${k}" ${appearance.density===k?'selected':''}>${v}</option>`).join('')}</select></label><label>Шрифт <select data-appearance="font" aria-label="Шрифт">${['Manrope','Segoe UI','Georgia'].map(k=>`<option ${appearance.font===k?'selected':''}>${k}</option>`).join('')}</select></label><label>Показывать обложки <input type="checkbox" data-appearance="artwork" ${appearance.artwork?'checked':''}></label><label>Ширина меню <output id="sidebarWidthValue">${appearance.sidebarWidth} px</output><input type="range" data-appearance="sidebarWidth" aria-label="Ширина меню" min="200" max="290" value="${appearance.sidebarWidth}"></label><label>Фон из обложки трека <input type="checkbox" data-appearance="artBackground" ${appearance.artBackground?'checked':''}></label><label>Показывать главный баннер <input type="checkbox" data-appearance="heroVisible" ${appearance.heroVisible?'checked':''}></label><label>Плавные переходы <input type="checkbox" data-appearance="motion" ${appearance.motion?'checked':''}></label></div><div class="settings-card"><h3>Сохранить свой облик</h3><p>Перенеси оформление на другое устройство или поделись своим набором настроек.</p><div class="settings-actions"><button class="primary" id="exportAppearance">Экспортировать</button><button class="secondary" id="importAppearance">Импортировать</button><button class="secondary" id="resetAppearance">Сбросить облик</button></div><input id="appearanceFile" type="file" accept="application/json,.json" hidden></div>`}
const serviceNames={yandex:'Яндекс.Музыка',soundcloud:'SoundCloud',spotify:'Spotify'};
let serviceState={},statusGeneration=0;
function connectionsScreen(){return heading('Три сервиса. Одна комната.','Подключи свои источники и выбери, где искать музыку.')+`<div class="service-summary">${Object.entries(serviceNames).map(([k,v])=>`<div><span class="service-letter ${k}">${v[0]}</span><strong>${v}</strong><span id="state-${k}" class="service-state">${backend?'Проверяем…':'Нужен локальный сервер'}</span></div>`).join('')}</div>${!backend?'<div class="settings-card"><h3>Подключения работают в приложении</h3><p>Открой локальную версию через start.cmd. Токены сохраняются только на этом компьютере. Веб-версия поддерживает свою музыку и оформление.</p></div>':''}<div class="settings-card"><h3>Источники общего поиска</h3><p>Результаты из выбранных каталогов собираются вместе. Недоступный сервис не мешает остальным.</p><div class="source-toggles">${Object.entries(serviceNames).map(([k,v])=>`<label><input type="checkbox" data-source-enabled="${k}" ${enabledSources.includes(k)?'checked':''}>${v}</label>`).join('')}</div></div><div class="settings-card"><div class="service-heading"><h3>Яндекс.Музыка</h3><span>Каталог · воспроизведение</span></div><p>Вставь личный OAuth-токен. Возможности прослушивания зависят от аккаунта и подписки сервиса.</p><form id="yandexForm"><label for="ymToken">OAuth-токен</label><input id="ymToken" type="password" autocomplete="off" placeholder="OAuth-токен" ${!backend?'disabled':''}><button class="primary" ${!backend?'disabled':''}>Подключить Яндекс</button></form><p id="detail-yandex" class="service-detail"></p></div><div class="settings-card"><div class="service-heading"><h3>SoundCloud</h3><span>Каталог · воспроизведение</span></div><p>Публичный каталог подключается автоматически. При необходимости укажи свой Client ID. Недоступные треки Go+ не воспроизводятся.</p><form id="soundcloudForm"><label for="scId">Client ID — необязательно</label><input id="scId" autocomplete="off" placeholder="Client ID SoundCloud" ${!backend?'disabled':''}><button class="primary" ${!backend?'disabled':''}>Подключить SoundCloud</button></form><p id="detail-soundcloud" class="service-detail"></p></div><div class="settings-card"><div class="service-heading"><h3>Spotify</h3><span>Каталог · поиск версии</span></div><p>Подключи каталог через Client ID и Client Secret. Для прослушивания полного трека найди его версию в Яндексе или SoundCloud.</p><form id="spotifyForm"><label for="spId">Client ID</label><input id="spId" autocomplete="off" placeholder="Client ID" ${!backend?'disabled':''}><label for="spSecret">Client Secret</label><input id="spSecret" type="password" autocomplete="off" placeholder="Client Secret" ${!backend?'disabled':''}><button class="primary" ${!backend?'disabled':''}>Подключить Spotify</button></form><p id="detail-spotify" class="service-detail"></p></div><div class="settings-actions"><button class="primary" id="refreshConnections" ${!backend?'disabled':''}>Проверить подключения</button><button class="secondary" data-page="search">Найти музыку ↗</button></div><p>Файлы с устройства доступны дополнительно — они остаются частью общей коллекции.</p>`}
async function refreshConnections(){if(!backend)return;const version=++statusGeneration;try{const d=await api('status');if(version!==statusGeneration)return;serviceState=d.sources||{};for(const k of Object.keys(serviceNames)){const s=serviceState[k]||{},node=$('#state-'+k),detail=$('#detail-'+k);if(node){node.textContent=s.connected?'Подключён':'Не подключён';node.classList.toggle('is-on',!!s.connected)}if(detail)detail.textContent=s.connected?(typeof s.user==='string'?s.user: s.user?.displayName||s.user?.name||'Соединение с сервисом установлено.'):(typeof s.error==='string'?'Источник недоступен: '+s.error:'Добавь данные подключения и проверь снова.')}}catch(e){if(page==='connections')for(const k of Object.keys(serviceNames)){const node=$('#state-'+k);if(node)node.textContent='Не удалось проверить'}toast(e.message)}}
const originalRender=render;render=function(){originalRender();if(page==='appearance'){$('#crumb').textContent='ОФОРМЛЕНИЕ';$('#view').innerHTML=appearanceScreen()}if(page==='connections'){$('#view').innerHTML=connectionsScreen();refreshConnections()}};
const appearanceNav=document.createElement('button');appearanceNav.dataset.page='appearance';appearanceNav.setAttribute('aria-label','Оформление');appearanceNav.innerHTML='◐ <span>Оформление</span>';document.querySelector('.sidebar nav').append(appearanceNav);
theme=function(){appearance.alternateTone=!appearance.alternateTone;applyAppearance();if(page==='appearance')render()};
document.addEventListener('input',e=>{const k=e.target.dataset.appearance;if(!k)return;appearance=sanitizeAppearance({...appearance,[k]:e.target.type==='checkbox'?e.target.checked:e.target.value});applyAppearance();const out=$('#'+k+'Value');if(out)out.textContent=appearance[k]+(['radius','sidebarWidth','panelBlur'].includes(k)?' px':'%')});
document.addEventListener('change',e=>{const source=e.target.dataset.sourceEnabled;if(!source)return;const next=[...document.querySelectorAll('[data-source-enabled]:checked')].map(x=>x.dataset.sourceEnabled);if(!next.length){e.target.checked=true;toast('Оставь хотя бы один источник поиска.');return}enabledSources=next;localStorage.setItem('soulroom.sources',JSON.stringify(next))});
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.preset){appearance.theme=b.dataset.preset;appearance.alternateTone=false;applyAppearance();render()}if(b.id==='refreshConnections')refreshConnections();if(b.id==='resetAppearance'){appearance={...appearanceDefaults};applyAppearance();render();toast('Начальное оформление восстановлено.')}if(b.id==='exportAppearance'){const url=URL.createObjectURL(new Blob([JSON.stringify({format:'soulroom-appearance',version:1,appearance},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='soulroom-appearance.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}if(b.id==='importAppearance')$('#appearanceFile').click()});
document.addEventListener('change',async e=>{if(e.target.id!=='appearanceFile')return;const f=e.target.files[0];if(!f)return;try{if(f.size>30000)throw Error();const parsed=JSON.parse(await f.text());if(parsed.format!=='soulroom-appearance'||!parsed.appearance||!Object.hasOwn(palettes,parsed.appearance.theme))throw Error();appearance=sanitizeAppearance(parsed.appearance);applyAppearance();render();toast('Оформление применено.')}catch{toast('Не удалось прочитать оформление. Выбери JSON-файл soulroom.')}});
document.addEventListener('submit',async e=>{if(e.target.id!=='soundcloudForm')return;e.preventDefault();if(!backend)return;const clientId=$('#scId').value.trim();if(clientId&&!/^[a-z0-9]{32}$/i.test(clientId))return toast('Client ID SoundCloud должен содержать 32 буквы или цифры.');const button=e.target.querySelector('button');button.disabled=true;try{await api('settings',{method:'PUT',body:JSON.stringify({soundcloud:{clientId}})});e.target.reset();toast('SoundCloud настроен.');await refreshConnections()}catch(err){toast(err.message)}finally{button.disabled=false}});
$('#theme').onclick=()=>theme();

// SoundCloud network controls use the same isolated transport as audio/HLS.
const oldConnectionsScreen=connectionsScreen;connectionsScreen=function(){return oldConnectionsScreen()+`<div class="settings-card"><h3>SoundCloud в недоступной сети</h3><p>Автоматически: прямое соединение, затем резервный сервер. После успешного переключения следующие запросы сразу используют рабочий маршрут. Резервный сервер получает только публичные запросы SoundCloud, без OAuth-токенов и cookie.</p><form id="scNetworkForm"><label for="scTransport">Способ подключения</label><select id="scTransport"><option value="auto">Автоматически</option><option value="direct">Прямое подключение / свой прокси</option><option value="relay">Резервные серверы</option></select><label for="scProxy">Свой HTTP(S)-прокси — необязательно</label><input id="scProxy" placeholder="http://127.0.0.1:8080" autocomplete="off"><label class="inline-check"><input id="scSystemProxy" type="checkbox">Использовать системный прокси Windows</label><p>Системные настройки Windows не меняются. Прокси применяется только к SoundCloud.</p><div class="settings-actions"><button class="primary" ${!backend?'disabled':''}>Сохранить маршрут</button><button type="button" class="secondary" id="testScNetwork" ${!backend?'disabled':''}>Проверить соединение</button></div></form><p id="scNetworkStatus" role="status">${backend?'Загружаем состояние…':'Доступно в локальном приложении.'}</p><p>Доступность API и доступность аудио — разные проверки. Если прямой доступ ограничен, используй собственный HTTP(S)-прокси только для SoundCloud или резервный маршрут для публичных записей. Резервные серверы не получают токены и не заменяют вход для закрытой библиотеки. В автоматическом режиме публичное аудио также может использовать уже включённый локальный прокси Windows. Ограничения конкретного трека и подписки не устраняются сменой маршрута.</p></div>`};
async function loadScNetwork(){if(!backend||page!=='connections')return;try{const n=await api('network');if(page!=='connections')return;$('#scTransport').value=n.transportMode||'auto';$('#scSystemProxy').checked=!!n.useSystemProxy;$('#scNetworkStatus').textContent=`Маршрут: ${n.relays?.working?'резервный сервер':n.active?'прокси':'прямое соединение'}. Резервных серверов: ${n.relays?.relays?.length||0}.`+(n.error?' '+n.error:'')}catch(e){if($('#scNetworkStatus'))$('#scNetworkStatus').textContent=e.message}}
const renderWithAppearance=render;render=function(){renderWithAppearance();if(page==='connections')loadScNetwork()};
document.addEventListener('submit',async e=>{if(e.target.id!=='scNetworkForm')return;e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;try{await api('network',{method:'PUT',body:JSON.stringify({proxy:$('#scProxy').value.trim(),useSystemProxy:$('#scSystemProxy').checked,autoProxy:false})});await api('settings',{method:'PUT',body:JSON.stringify({soundcloud:{transportMode:$('#scTransport').value}})});$('#scProxy').value='';await loadScNetwork();toast('Маршрут SoundCloud сохранён.')}catch(err){toast(err.message)}finally{btn.disabled=false}});
document.addEventListener('click',async e=>{if(e.target.closest('button')?.id!=='testScNetwork')return;const node=$('#scNetworkStatus');node.textContent='Проверяем прямой маршрут и настроенный прокси…';try{const n=await api('network/test',{method:'POST',body:'{}'});if(page!=='connections')return;node.textContent=`Напрямую: ${n.direct?.reachable?'API отвечает ('+n.direct.ms+' мс)':'нет соединения'}. Прокси: ${!n.viaProxy?'не настроен':n.viaProxy.reachable?'API отвечает ('+n.viaProxy.ms+' мс)':'нет соединения'}. Аудиопоток проверяется при воспроизведении.`}catch(err){if(page==='connections')node.textContent=err.message}});

/* ==========================================================================
 * soulroom: расширенная кастомизация оформления.
 *
 * Всё живёт в этом файле: значения в профиле (localStorage soulroom.appearance),
 * в экспорте/импорте JSON, живое применение через data-атрибуты на body и
 * CSS-переменные, а стили инжектятся отсюда же в <style>.
 * У каждой оси есть дефолт, а неизвестное значение из профиля или импорта
 * откатывается к дефолту (см. новый sanitizeAppearance ниже).
 *
 * Набор идей сверен с labsoul (theme.js): пресеты акцента, форма обложки,
 * подложка/стекло, полоса перемотки, плотность очереди, размер плеера,
 * уровень анимаций. Визуальный язык — soulroom, код свой.
 * ========================================================================== */

Object.assign(appearanceDefaults,{
  breathing:false,alternateTone:false,amoled:false,cyber:false,cyberStrength:45,
  artShape:'rounded',        // square | rounded | circle
  backdrop:'flat',           // flat | cover (обложка трека) | gradient
  backdropStrength:45,       // 0..100 — насколько заметна подложка
  panelOpacity:100,          // 40..100 % — прозрачность панелей
  panelBlur:0,               // 0..40 px — размытие под панелями
  progressStyle:'thin',      // thin | bold | dots
  queueDensity:'comfortable',// comfortable | compact
  playerScale:100,           // 85..130 % — размер нижнего плеера
  animationLevel:'full'      // off | calm | full
});

const srAppearanceChoices={
  density:['comfortable','compact'],
  font:['Manrope','Segoe UI','Georgia'],
  artShape:['square','rounded','circle'],
  backdrop:['flat','cover','gradient'],
  progressStyle:['thin','bold','dots'],
  queueDensity:['comfortable','compact'],
  animationLevel:['off','calm','full']
};
const srAppearanceRanges={cyberStrength:[10,90],radius:[0,28],scale:[85,120],contrast:[80,120],sidebarWidth:[200,290],backdropStrength:[0,100],panelOpacity:[40,100],panelBlur:[0,40],playerScale:[85,130]};

sanitizeAppearance=function(x){
  const d={...appearanceDefaults};
  if(!x||typeof x!=='object')return d;
  if(Object.hasOwn(palettes,x.theme))d.theme=x.theme;
  if(typeof x.accent==='string'&&/^#[0-9a-f]{6}$/i.test(x.accent))d.accent=x.accent.toLowerCase();
  for(const [k,[min,max]]of Object.entries(srAppearanceRanges))if(Number.isFinite(+x[k]))d[k]=Math.min(max,Math.max(min,+x[k]));
  for(const [k,list]of Object.entries(srAppearanceChoices))if(list.includes(x[k]))d[k]=x[k];
  for(const k of ['artwork','motion','artBackground','heroVisible','alternateTone','amoled','cyber','breathing'])if(typeof x[k]==='boolean')d[k]=x[k];
  // Совместимость: старые профили и старые файлы экспорта знали только
  // artBackground (фон из обложки) и motion (плавные переходы).
  if(!srAppearanceChoices.backdrop.includes(x.backdrop)&&typeof x.artBackground==='boolean')d.backdrop=x.artBackground?'cover':'flat';
  if(!srAppearanceChoices.animationLevel.includes(x.animationLevel)&&typeof x.motion==='boolean')d.animationLevel=x.motion?'full':'off';
  // Булевы флаги остаются согласованными: их читают experience.js и player-recovery.js.
  d.artBackground=d.backdrop==='cover';
  d.motion=d.animationLevel!=='off';
  return d;
};

/* Профиль прочитан в самом начале (srInitialRaw) до того, как старый
   applyAppearance выше перезаписал localStorage только известными ему ключами.
   Поэтому новые значения не теряются при перезапуске. */
let srStoredAppearance=null;
try{srStoredAppearance=srInitialRaw===null?null:JSON.parse(srInitialRaw)}catch{srStoredAppearance=null}
appearance=sanitizeAppearance(srStoredAppearance===null||typeof srStoredAppearance!=='object'?appearanceDefaults:srStoredAppearance);

applyAppearance=function(){
  const root=document.documentElement,body=document.body;
  const light=['paper','sepia'].includes(appearance.theme);
  const effective=appearance.alternateTone?(appearance.amoled||!light?'paper':'forest'):appearance.theme;
  const black=appearance.amoled&&!appearance.alternateTone;
  const p=black?palettes.black:palettes[effective];
  body.dataset.amoled=black;
  body.dataset.cyber=appearance.cyber;body.dataset.breathing=appearance.breathing;
  root.style.setProperty('--cyber-strength',appearance.cyberStrength/100);
  document.querySelector('#theme').setAttribute('aria-pressed',String(appearance.alternateTone));
  body.dataset.artBackground=appearance.artBackground;
  body.dataset.heroVisible=appearance.heroVisible;
  root.style.setProperty('--sidebar-width',appearance.sidebarWidth+'px');
  body.classList.remove('light');
  ['bg','side','panel','text','muted','line','accent','ink'].forEach((k,i)=>root.style.setProperty('--'+k,k==='accent'?appearance.accent:p[i]));
  root.style.setProperty('--radius',appearance.radius+'px');
  root.style.setProperty('--ui-font',`"${appearance.font}"`);
  root.style.setProperty('--ui-scale',appearance.scale/100);
  root.style.setProperty('--image-contrast',appearance.contrast/100);
  body.dataset.density=appearance.density;
  body.dataset.artwork=appearance.artwork;
  body.dataset.motion=appearance.animationLevel==='off'?'false':appearance.animationLevel;
  body.dataset.palette=black?'black':effective;
  /* Новые оси. Значения живут в data-атрибутах и CSS-переменных, поэтому
     меняются мгновенно, без перезагрузки и без перерисовки страницы. */
  body.dataset.artShape=appearance.artShape;
  body.dataset.backdrop=appearance.backdrop;
  body.dataset.progress=appearance.progressStyle;
  body.dataset.queueDensity=appearance.queueDensity;
  body.dataset.playerScale=String(appearance.playerScale);
  body.dataset.panelTune=(appearance.panelOpacity<100||appearance.panelBlur>0)?'true':'false';
  root.style.setProperty('--backdrop-strength',String(appearance.backdropStrength));
  root.style.setProperty('--panel-opacity',String(appearance.panelOpacity));
  root.style.setProperty('--panel-blur',String(appearance.panelBlur));
  root.style.setProperty('--player-scale',String(appearance.playerScale/100));
  localStorage.setItem('soulroom.appearance',JSON.stringify(appearance));
};

injectAppearanceStyles();
applyAppearance();

/* ---------------- пресеты акцента ---------------- */

const srAccentPresets=[['#d9f299','Лайм'],['#a9c86c','Шалфей'],['#96ddd1','Океан'],['#b5c7ff','Полночь'],['#edb5ca','Роза'],['#dcc78e','Песок'],['#b68b47','Карамель'],['#ff9f7a','Закат'],['#c9a7ff','Сирень'],['#f2f2f2','Моно']];

document.addEventListener('click',e=>{
  const dot=e.target.closest('[data-accent-preset]');
  if(!dot)return;
  appearance=sanitizeAppearance({...appearance,accent:dot.dataset.accentPreset});
  applyAppearance();
  if(page==='appearance')render();
});

/* ---------------- стили (инжектятся в <style>) ---------------- */

function injectAppearanceStyles(){
  if(document.getElementById('soulroomAppearanceStyles'))return;
  const style=document.createElement('style');
  style.id='soulroomAppearanceStyles';
  style.textContent=`
:root{--panel-opacity:100;--panel-blur:0;--backdrop-strength:45;--player-scale:1}
.appearance-controls>p{color:var(--muted);font-size:11px;line-height:1.6;margin:0 0 14px;max-width:52em}
.sr-accent-row{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 16px}
.sr-accent{width:32px;height:32px;border-radius:50%;padding:0;border:1px solid var(--line);background:var(--swatch);cursor:pointer;transition:transform .15s ease,box-shadow .15s ease}
.sr-accent:hover{transform:translateY(-2px)}
.sr-accent[aria-pressed=true]{box-shadow:0 0 0 2px var(--bg),0 0 0 3px var(--swatch),0 0 16px color-mix(in srgb,var(--swatch) 50%,transparent)}
body[data-backdrop=cover]::before,body[data-backdrop=gradient]::before{content:'';position:fixed;inset:0;pointer-events:none;z-index:-1}
body[data-backdrop=cover]::before{background:var(--current-art) center/cover no-repeat;filter:blur(70px);opacity:calc(var(--backdrop-strength,45)*.0027)}
body[data-backdrop=flat]::before{display:none}
body[data-backdrop=gradient]::before{opacity:calc(var(--backdrop-strength,45)*.006);background:radial-gradient(110% 85% at 12% 0%,color-mix(in srgb,var(--accent) 42%,transparent),transparent 62%),radial-gradient(95% 80% at 92% 100%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 60%),linear-gradient(168deg,color-mix(in srgb,var(--panel) 90%,transparent),color-mix(in srgb,var(--bg) 92%,transparent))}
body[data-panel-tune=true] .settings-card,body[data-panel-tune=true] .appearance-preview,body[data-panel-tune=true] .note,body[data-panel-tune=true] .empty{background:color-mix(in srgb,var(--panel) calc(var(--panel-opacity,100)*1%),transparent);backdrop-filter:blur(calc(var(--panel-blur,0)*1px));-webkit-backdrop-filter:blur(calc(var(--panel-blur,0)*1px))}
body[data-panel-tune=true] .player,body[data-panel-tune=true] .queue{background:color-mix(in srgb,var(--side) calc(var(--panel-opacity,100)*1%),transparent);backdrop-filter:blur(calc(var(--panel-blur,0)*1px));-webkit-backdrop-filter:blur(calc(var(--panel-blur,0)*1px))}
body[data-art-shape=square] .cover,body[data-art-shape=square] .art,body[data-art-shape=square] .art-button,body[data-art-shape=square] .mini-art,body[data-art-shape=square] .queue-song img,body[data-art-shape=square] .focus-cover{border-radius:0}
body[data-art-shape=circle] .cover,body[data-art-shape=circle] .art,body[data-art-shape=circle] .art-button,body[data-art-shape=circle] .mini-art,body[data-art-shape=circle] .queue-song img,body[data-art-shape=circle] .focus-cover{border-radius:50%}
body[data-art-shape=circle] .cover{aspect-ratio:1}
body[data-progress=bold] #seek,body[data-progress=bold] .focus-dock .timeline input[type=range]{height:8px;border-radius:8px}
body[data-progress=bold] #seek::-webkit-slider-thumb,body[data-progress=bold] .focus-dock .timeline input[type=range]::-webkit-slider-thumb{width:16px;height:16px}
body[data-progress=dots] #seek,body[data-progress=dots] .focus-dock .timeline input[type=range]{height:6px;border-radius:6px;background:transparent;background-image:radial-gradient(circle,color-mix(in srgb,var(--accent) 60%,var(--muted)) 1.5px,transparent 1.7px);background-size:8px 6px;background-repeat:repeat-x;background-position:center}
body[data-progress=dots] #seek::-webkit-slider-thumb,body[data-progress=dots] .focus-dock .timeline input[type=range]::-webkit-slider-thumb{width:11px;height:11px}
body[data-queue-density=compact] .queue{padding:16px;width:min(300px,100%)}
body[data-queue-density=compact] .queue .track-row{padding:4px 3px;gap:9px}
body[data-queue-density=compact] .queue .art{width:30px;height:30px}
body[data-queue-density=compact] .queue-entry{padding:4px 0}
body[data-queue-density=compact] .queue-song small{font-size:9px;margin-top:2px}
body[data-motion=calm] *,body[data-motion=calm] *::before,body[data-motion=calm] *::after{transition-duration:.14s!important;animation-duration:.14s!important}
@media(min-width:701px){
body[data-player-scale] .player{height:calc(91px*var(--player-scale,1))}
body[data-player-scale] .mini-art{width:calc(53px*var(--player-scale,1));height:calc(53px*var(--player-scale,1))}
body[data-player-scale] main{padding-bottom:calc(125px*var(--player-scale,1))}
body[data-player-scale] .queue{bottom:calc(115px*var(--player-scale,1))}
}
`;
  document.head.append(style);
}

/* ---------------- экран «Оформление» ---------------- */

const srLabels={
  artShape:[['square','Квадрат'],['rounded','Скругление'],['circle','Круг']],
  backdrop:[['flat','Плоский'],['cover','Обложка трека'],['gradient','Градиент']],
  progressStyle:[['thin','Тонкий'],['bold','Жирный'],['dots','Точки']],
  queueDensity:[['comfortable','Свободно'],['compact','Компактно']],
  animationLevel:[['off','Выключены'],['calm','Спокойные'],['full','Полные']],
  density:[['comfortable','Свободно'],['compact','Компактно']],
  font:[['Manrope','Manrope'],['Segoe UI','Segoe UI'],['Georgia','Georgia']]
};

function srRange(key,label,min,max,step,suffix){
  return `<label class="studio-slider">${label} <output id="${key}Value">${appearance[key]}${suffix||'%'}</output><input type="range" style="--fill:${100*(appearance[key]-min)/(max-min)}%" data-appearance="${key}" aria-label="${label}" min="${min}" max="${max}" step="${step||1}" value="${appearance[key]}"></label>`;
}
function srSelect(key,label){
  const options=srLabels[key]||[[String(appearance[key]),String(appearance[key])]];
  return `<label>${label} <select data-appearance="${key}" aria-label="${label}">${options.map(([value,title])=>`<option value="${value}"${appearance[key]===value?' selected':''}>${title}</option>`).join('')}</select></label>`;
}
function srCheck(key,label){
  return `<label>${label} <input type="checkbox" data-appearance="${key}"${appearance[key]?' checked':''}></label>`;
}
function srCard(title,hint,body){
  return `<div class="settings-card appearance-controls"><h3>${title}</h3>${hint?`<p>${hint}</p>`:''}${body}</div>`;
}

let studioTab='palette';const studioTabs={palette:'Палитра',surfaces:'Текст и панели',layout:'Плеер и интерфейс',profile:'Профиль'};
document.addEventListener('click',e=>{const tab=e.target.closest('[data-studio-tab]');if(tab){studioTab=tab.dataset.studioTab;render();document.querySelector('[data-studio-tab="'+studioTab+'"]').focus({preventScroll:true})}});
document.addEventListener('input',e=>{const n=e.target;if(n.matches('.studio-slider input'))n.style.setProperty('--fill',100*(n.value-n.min)/(n.max-n.min)+'%')});
appearanceScreen=function(){
  const themes=[['forest','Лес'],['paper','День'],['midnight','Полночь'],['sepia','Бумага'],['black','Чёрный'],['ocean','Океан'],['rose','Роза'],['sand','Песок']];
  const images={forest:'bg/hero-01.jpg',paper:'bg/hero-06.jpg',midnight:'bg/hero-04.jpg',sepia:'bg/hero-09.jpg',black:'bg/hero-03.jpg',ocean:'room-3.jpg',rose:'bg/hero-05.jpg',sand:'bg/hero-02.jpg'};
  const themeButtons=themes.map(([key,name])=>'<button class="scene-chip" data-preset="'+key+'" aria-pressed="'+(key===appearance.theme)+'" style="--scene:url('+images[key]+')"><span>'+name+'</span></button>').join('');
  const tabs=Object.entries(studioTabs).map(([key,name])=>'<button data-studio-tab="'+key+'" aria-pressed="'+(key===studioTab)+'">'+name+'</button>').join('');
  const chosen=themes.find(([key])=>key===appearance.theme)[1];
  const accentDots=srAccentPresets.map(([hex,name])=>`<button type="button" class="sr-accent" data-accent-preset="${hex}" title="${name}" aria-label="Акцент: ${name}" aria-pressed="${appearance.accent===hex}" style="--swatch:${hex}"></button>`).join('');
  const exportBar='<div class="settings-actions"><button class="primary" id="exportAppearance">Экспортировать</button><button class="secondary" id="importAppearance">Импортировать</button><button class="secondary" id="resetAppearance">Сбросить облик</button></div><input id="appearanceFile" type="file" accept="application/json,.json" hidden>';
  return '<section class="look-studio"><div class="look-cover" style="--scene:url('+images[appearance.theme]+')"><div><h1>Оформление</h1><p>Тема · '+chosen+'</p></div></div><nav class="look-tabs" aria-label="Разделы оформления">'+tabs+'</nav><div class="custom-grid" data-section="'+studioTab+'">'+
    srCard('Палитра','', '<div class="theme-presets">'+themeButtons+'</div>'+srCheck('amoled','AMOLED · чистый чёрный'))+
    srCard('Акцент и узор','', '<div class="sr-accent-row">'+accentDots+'</div><label>Свой оттенок <input type="color" data-appearance="accent" value="'+appearance.accent+'"></label>'+srCheck('cyber','cyber')+srRange('cyberStrength','Яркость узора',10,90,5,'%'))+
    srCard('Текст и обложки','',srSelect('font','Шрифт')+srRange('scale','Размер текста',85,120,1,'%')+srSelect('artShape','Форма обложек')+srRange('contrast','Контраст обложек',80,120,1,'%')+srCheck('artwork','Показывать обложки'))+
    srCard('Фон и панели','',srSelect('backdrop','Фон')+srRange('backdropStrength','Интенсивность фона',0,100,5,'%')+srRange('panelOpacity','Непрозрачность панелей',40,100,5,'%')+srRange('panelBlur','Размытие',0,40,1,' px')+srRange('radius','Скругление',0,28,1,' px'))+
    srCard('Плеер и списки','',srCheck('breathing','Оживить плеер?')+'<p class="alive-note">Свет следует за курсором, обложки отзываются на касание, а плеер мягко дышит во время музыки. Без резких движений.</p>'+srSelect('progressStyle','Полоса трека')+srRange('playerScale','Масштаб плеера',85,130,1,'%')+srSelect('density','Плотность списка')+srSelect('queueDensity','Плотность очереди'))+
    srCard('Интерфейс','',srRange('sidebarWidth','Ширина меню',200,290,1,' px')+srSelect('animationLevel','Движение')+srCheck('heroVisible','Главный баннер'))+
    srCard('Профиль оформления','',exportBar)+'</div></section>';
};

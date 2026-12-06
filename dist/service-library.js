// Connection help and explicit copies of a Spotify library into local soulroom data.
function spotifyConnectionHelp(){return `<section class="service-library">
 <div class="service-library-heading"><span class="eyebrow">ТВОЯ БИБЛИОТЕКА</span><h4>Забери музыку с собой.</h4><p>Перенеси лайки и плейлисты в soulroom. Копируются названия, исполнители и обложки; оригиналы в Spotify остаются на месте.</p></div>
 <div class="service-library-actions"><button class="secondary" data-spotify-copy-likes ${backend?'':'disabled'}>Перенести лайки</button><button class="secondary" data-spotify-copy-playlists ${backend?'':'disabled'}>Выбрать плейлисты</button><button class="secondary" data-library-file>Из файла · без входа</button></div><p id="spotifyTransferNotice" role="status"></p>
 <details class="connection-guide"><summary>Как подключить Spotify</summary><ol>
 <li>Открой <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer">Spotify Developer Dashboard ↗</a> и создай приложение с Web API. Для Development Mode Spotify требует Premium у владельца приложения и разрешённого пользователя в списке доступа; для новых приложений действует лимит в 5 пользователей.</li>
 <li>В настройках приложения добавь Redirect URI: <code>http://127.0.0.1/spotify-callback</code>. Spotify разрешает динамический порт для такого адреса. Используй именно 127.0.0.1; localhost не поддерживается.</li>
 <li>Скопируй Client ID в поле выше и нажми «Войти и загрузить лайки». Заверши вход в обычном браузере и разреши чтение библиотеки и плейлистов. Client Secret для этого способа не нужен.</li>
 <li>Вернись в soulroom. Во вкладке «Любимое → Spotify» появятся лайки. Кнопки выше сохраняют отдельную копию в soulroom; плейлисты можно выбрать перед переносом.</li></ol>
 <p>Если вход недоступен: используй CSV из Exportify/Soundiiz или JSON из выгрузки данных Spotify. Поддерживаются файлы YourLibrary и Playlist, а также список «Исполнитель — название». Файл читается на устройстве.</p>
 <p>Ошибка 403: проверь Premium владельца приложения, список пользователей и права чтения; начни вход заново. Ошибка redirect_uri: проверь адрес возврата. Ошибка 429: подожди перед повторной попыткой.</p>
 <p>Spotify подключается напрямую к своему API через PKCE. labsoul для входа не требуется. «Подключить только каталог» не даёт доступа к личным лайкам. Полное аудио Spotify здесь не предоставляется — доступную версию можно найти через меню трека в другом источнике.</p>
 <a href="https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide" target="_blank" rel="noopener noreferrer">Ограничения Spotify Developer ↗</a></details></section>`}

const connectionsBeforeLibraryHelp=connectionsScreen;
connectionsScreen=function(){return connectionsBeforeLibraryHelp().replace('<p id="detail-spotify"',spotifyConnectionHelp()+'<p id="detail-spotify"')};

const spotifyTransferDialog=document.createElement('dialog');
spotifyTransferDialog.className='quick-dialog spotify-transfer-dialog';
spotifyTransferDialog.setAttribute('aria-label','Перенос плейлистов Spotify');
document.body.append(spotifyTransferDialog);
let spotifyTransferBusy=false,spotifyTransferList=[],spotifyTransferred=new Set();
function spotifyTransferStatus(text){const node=spotifyTransferDialog.open?$('#spotifyTransferStatus'):$('#spotifyTransferNotice');if(node)node.textContent=text}
function showSpotifyTransfer(){
 spotifyTransferred=new Set();spotifyTransferList=[];
 spotifyTransferDialog.innerHTML=`<div class="quick-dialog-head"><span class="eyebrow">SPOTIFY → SOULROOM</span><button data-close-spotify-transfer aria-label="Закрыть">×</button></div><h2>Твои подборки.<br>В твоём пространстве.</h2><p>Выбери плейлисты. Для каждого сохранится отдельная копия.</p><p id="spotifyTransferStatus" role="status">Загружаем плейлисты…</p><div class="spotify-transfer-tools"><button class="secondary" data-select-spotify-all>Выбрать все</button><button class="secondary" data-select-spotify-none>Снять выбор</button></div><div id="spotifyTransferList"></div><div class="spotify-transfer-footer"><button class="primary" data-run-spotify-transfer disabled>Перенести выбранные</button><span>Аудиофайлы не скачиваются</span></div>`;
 spotifyTransferDialog.showModal();
}
async function loadSpotifyTransfer(){
 if(spotifyTransferBusy)return;
 showSpotifyTransfer();spotifyTransferBusy=true;
 try{const data=await api('playlists/spotify');if(data.error||data.reason)throw Error(data.message||'Сначала подключи личный аккаунт Spotify.');
 spotifyTransferList=data.items||[];
 $('#spotifyTransferList').innerHTML=spotifyTransferList.map((p,i)=>`<label class="spotify-transfer-row"><input type="checkbox" data-spotify-playlist="${i}" checked><span><strong>${esc(p.title)}</strong><small>${Number(p.trackCount)||0} треков</small></span><span data-spotify-result="${i}" role="status"></span></label>`).join('');
 spotifyTransferStatus(spotifyTransferList.length?'Найдено плейлистов: '+spotifyTransferList.length:'В аккаунте не найдено доступных плейлистов.');
 }catch(error){spotifyTransferStatus(error.message)}finally{spotifyTransferBusy=false;const b=spotifyTransferDialog.querySelector('[data-run-spotify-transfer]');if(b)b.disabled=!spotifyTransferList.length}
}
async function copySpotifyPlaylists(){
 if(spotifyTransferBusy)return;
 const selected=[...spotifyTransferDialog.querySelectorAll('[data-spotify-playlist]:checked')].map(n=>Number(n.dataset.spotifyPlaylist)).filter(i=>!spotifyTransferred.has(i));
 if(!selected.length){spotifyTransferStatus('Выбери плейлист для переноса.');return}
 spotifyTransferBusy=true;let copied=0,failed=0;
 const button=spotifyTransferDialog.querySelector('[data-run-spotify-transfer]');button.disabled=true;
 try{for(const i of selected){const p=spotifyTransferList[i],status=spotifyTransferDialog.querySelector(`[data-spotify-result="${i}"]`);spotifyTransferStatus(`Переносим ${copied+failed+1} из ${selected.length}: ${p.title}`);status.textContent='Загружаем…';
   try{const d=await api('playlists/spotify/'+encodeURIComponent(p.id));if(d.error||d.reason)throw Error(d.message||'Spotify не разрешил чтение плейлиста.');if(!d.items?.length)throw Error('Плейлист пуст или не содержит доступных музыкальных записей.');saveImportedPlaylists([{title:p.title,items:d.items}],'spotify');spotifyTransferred.add(i);const checkbox=spotifyTransferDialog.querySelector(`[data-spotify-playlist="${i}"]`);checkbox.checked=false;checkbox.disabled=true;status.textContent='Сохранено';copied++}
   catch(error){status.textContent=error.message;failed++}
 }spotifyTransferStatus(`Сохранено плейлистов: ${copied}.`+(failed?` Не удалось: ${failed}. Можно повторить только оставшиеся.`:' Они доступны в «Любимое → Плейлисты».'));
 }finally{spotifyTransferBusy=false;button.disabled=false}
}

document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-library-file')){playlistForm('import');$('#trackListSource').value='spotify';return}
 if(b.hasAttribute('data-close-spotify-transfer')){if(!spotifyTransferBusy)spotifyTransferDialog.close();return}
 if(b.hasAttribute('data-select-spotify-all')||b.hasAttribute('data-select-spotify-none')){if(!spotifyTransferBusy)for(const box of spotifyTransferDialog.querySelectorAll('[data-spotify-playlist]:not(:disabled)'))box.checked=b.hasAttribute('data-select-spotify-all');return}
 if(b.hasAttribute('data-spotify-copy-playlists')){await loadSpotifyTransfer();return}
 if(b.hasAttribute('data-run-spotify-transfer')){await copySpotifyPlaylists();return}
 if(!b.hasAttribute('data-spotify-copy-likes'))return;
 b.disabled=true;spotifyTransferStatus('Загружаем все страницы избранного Spotify…');
 try{await loadFavoriteLibrary('spotify',true);const g=favoriteGroups.spotify;if(g.error||g.cached||!g.done)throw Error(g.error||'Библиотека ещё не загружена полностью. Повтори попытку.');if(!g.items.length)throw Error('Spotify не вернул лайки. Проверь личное подключение.');const n=saveImportedFavorites(g.items);spotifyTransferStatus('В любимое soulroom перенесено треков: '+n);toast('Лайки Spotify сохранены в soulroom.')}
 catch(error){spotifyTransferStatus(error.message)}finally{b.disabled=false}
});
spotifyTransferDialog.addEventListener('cancel',e=>{if(spotifyTransferBusy)e.preventDefault()});

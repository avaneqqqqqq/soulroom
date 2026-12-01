const catalogSources=['yandex','soundcloud','spotify'];
let artistPage=null;
function artistItems(){
  if(!artistPage)return [];
  return catalogSources.filter(s=>artistPage.filter==='all'||artistPage.filter===s).flatMap(s=>Array.from(artistPage.groups[s].items.values()));
}
function drawArtist(){
  if(page!=='artist'||!artistPage)return;
  const a=artistPage;
  $('#crumb').textContent='ИСПОЛНИТЕЛЬ';
  const tabs=['all',...catalogSources].map(s=>'<button data-artist-filter="'+s+'" aria-pressed="'+(a.filter===s)+'" class="'+(a.filter===s?'selected':'')+'">'+(serviceNames[s]||'Все площадки')+'</button>').join('');
  const groups=catalogSources.filter(s=>a.filter==='all'||s===a.filter).map(s=>{
    const g=a.groups[s];
    return '<section><div class="section-head"><h2>'+esc(serviceNames[s])+'</h2></div>'+Array.from(g.items.values()).map(row).join('')+
      (g.loading?'<p role="status">Загружаем треки…</p>':g.error?'<p>'+esc(g.error)+'</p>':!g.items.size?'<p>Треки не найдены</p>':'')+
      (!g.loading&&(g.next||g.error)?'<button class="secondary" data-artist-more="'+s+'">'+(g.error?'Повторить':'Показать ещё')+'</button>':'')+'</section>';
  }).join('');
  $('#view').innerHTML='<button class="text-button" data-artist-back>← Назад</button><h1>'+esc(a.name)+'</h1><div class="filters">'+tabs+'</div>'+groups;
}
async function loadArtist(a,s){
  const group=a.groups[s];
  if(group.loading||group.done)return;
  group.loading=true;group.error='';drawArtist();
  try{
    const params=new URLSearchParams({name:a.name,id:group.id||'',cursor:group.next||''});
    const d=await api('artist-catalog/'+s+'?'+params);
    group.id=d.id||group.id;
    for(const t of d.items||[])group.items.set(t.id,t);
    group.done=!d.next||d.next===group.next;group.next=group.done?null:d.next;
  }catch(e){group.error=e.message}finally{group.loading=false;if(artistPage===a)drawArtist()}
}
const renderBeforeArtist=render;
render=function(){if(page==='artist'){drawArtist();return}renderBeforeArtist()};
const findBeforeArtist=find;
find=function(id){return artistPage&&catalogSources.map(s=>artistPage.groups[s].items.get(id)).find(Boolean)||findBeforeArtist(id)};
window.addEventListener('click',e=>{
  const b=e.target.closest('[data-artist-name],[data-artist-filter],[data-artist-more],[data-artist-back]');
  if(!b)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(b.hasAttribute('data-artist-back')){go(artistPage.back);return}
  if(b.dataset.artistName){
    const back=page==='artist'?artistPage.back:page;
    if(focusOpen)closeFocus();
    artistPage={name:b.dataset.artistName,back,filter:localStorage.getItem('soulroom.artistFilter')||'all',groups:{}};
    for(const s of catalogSources)artistPage.groups[s]={items:new Map(),id:s===b.dataset.artistSource?b.dataset.artistId:'',next:null};
    go('artist');
  }else if(b.dataset.artistMore){loadArtist(artistPage,b.dataset.artistMore);return}
  else{artistPage.filter=b.dataset.artistFilter;localStorage.setItem('soulroom.artistFilter',artistPage.filter);drawArtist()}
  for(const s of catalogSources)if((artistPage.filter==='all'||artistPage.filter===s)&&!artistPage.groups[s].items.size)loadArtist(artistPage,s);
},true);

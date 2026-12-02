(()=>{
 let timer=0,attempts=0,track=null,reloading=false;
 const cancel=()=>{clearTimeout(timer);timer=0};
 function recover(){
  cancel();if(typeof pendingSeek!=='undefined'&&pendingSeek)return;if(!current||current.source==='local'||audio.ended||reloading||attempts>=2)return;
  if(track!==current.id){track=current.id;attempts=0}
  const id=current.id,position=Number(audio.currentTime)||0,wasPlaying=!audio.paused;
  const url=new URL(audio.currentSrc||audio.src,location.href);if(url.origin!==location.origin||!url.pathname.startsWith('/api/stream/'))return;
  reloading=true;attempts++;url.searchParams.set('recover',Date.now());
  if(current.source==='soundcloud'&&(position>0||[3,4].includes(audio.error?.code))){url.searchParams.set('aac','0');url.searchParams.set('seek','1')}
  const ready=()=>{if(current?.id!==id)return;audio.currentTime=position;if(wasPlaying)audio.play().catch(()=>{});reloading=false};
  audio.addEventListener('loadedmetadata',ready,{once:true});
  audio.src=url.href;audio.load();
  setTimeout(()=>{audio.removeEventListener('loadedmetadata',ready);reloading=false},12000);
 }
 function schedule(){cancel();if(!audio.paused&&!audio.ended&&current)timer=setTimeout(recover,8000)}
 audio.addEventListener('waiting',schedule);audio.addEventListener('stalled',schedule);
 audio.addEventListener('error',()=>{if(current?.id!==track){track=current?.id;attempts=0}recover()});
 for(const event of ['playing','pause','ended','emptied'])audio.addEventListener(event,cancel);
 const oldSync=sync;sync=function(){oldSync();if(track!==current?.id){track=current?.id;attempts=0;cancel()}};
})();

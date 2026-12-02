// A seek is an intent, not the transient time reported while a stream reloads.
let pendingSeek=null;
const positionBeforeSeek=playbackPosition;
playbackPosition=function(){return pendingSeek?.id===current?.id?pendingSeek.target:positionBeforeSeek()};
function cancelPendingSeek(){if(!pendingSeek)return;const job=pendingSeek;pendingSeek=null;job.cleanup();job.resolve(false);refreshSeekIntentUI()}
function seekTrack(seconds){
 if(!current)return Promise.resolve(false);
 const total=playbackDuration(),target=Math.max(0,Math.min(Number(seconds)||0,total>0?Math.max(0,total-.05):Number(seconds)||0));
 if(pendingSeek?.id===current.id){pendingSeek.target=target;pendingSeek.apply();updatePlaybackTimeline();refreshSeekIntentUI();return pendingSeek.promise}
 let url;try{url=new URL(audio.currentSrc||audio.src,location.href)}catch{}
 const localStream=url?.origin===location.origin&&url.pathname.startsWith('/api/stream/');
 const soundcloud=current.source==='soundcloud'&&localStream&&target>0;
 const needsFile=soundcloud&&(url.searchParams.get('seek')!=='1'||!Number.isFinite(audio.duration)||audio.duration<target||audio.error);
 if(!needsFile){try{audio.currentTime=target;updatePlaybackTimeline();if(focusOpen)updateFocusTime();return Promise.resolve(true)}catch{toast('Позиция пока недоступна. Повтори перемотку через мгновение.');return Promise.resolve(false)}}
 let resolve;const promise=new Promise(r=>resolve=r),job={id:current.id,target,playing:!audio.paused,rate:audio.playbackRate,promise,resolve};
 pendingSeek=job;
 let timer=0,applying=false;
 const cleanup=()=>{clearTimeout(timer);for(const event of ['loadedmetadata','durationchange','canplay','progress','seeked'])audio.removeEventListener(event,apply);audio.removeEventListener('error',failed)};
 const finish=()=>{if(pendingSeek!==job||current?.id!==job.id)return;pendingSeek=null;cleanup();refreshSeekIntentUI();audio.playbackRate=job.rate;if(job.playing)audio.play().catch(()=>{});updatePlaybackTimeline();if(focusOpen)updateFocusTime();resolve(true)};
 const failed=()=>{if(pendingSeek!==job)return;pendingSeek=null;cleanup();refreshSeekIntentUI();audio.pause();toast('Не удалось подготовить перемотку. Повтори попытку — трек не запустится с начала.');updatePlaybackTimeline();resolve(false)};
 function apply(){
  if(pendingSeek!==job||current?.id!==job.id||applying)return;
  if(audio.readyState<1||!Number.isFinite(audio.duration)||audio.duration+.5<job.target)return;
  if(Math.abs(audio.currentTime-job.target)<.4&&!audio.seeking){finish();return}
  // Wait for seeked after setting the time. Repeated inputs only update the target.
  if(audio.seeking)return;
  applying=true;try{audio.currentTime=job.target}catch{}finally{applying=false}
  if(!audio.seeking&&Math.abs(audio.currentTime-job.target)<.4)finish();
 }
 job.cleanup=cleanup;job.apply=apply;
 audio.pause();refreshSeekIntentUI();
 for(const event of ['loadedmetadata','durationchange','canplay','progress','seeked'])audio.addEventListener(event,apply);
 audio.addEventListener('error',failed);
 timer=setTimeout(failed,45000);
 url.searchParams.set('seek','1');url.searchParams.set('aac','0');url.searchParams.set('seekAttempt',String(Date.now()));
 audio.src=url.href;audio.load();updatePlaybackTimeline();if(focusOpen)updateFocusTime();
 return promise;
}

const syncBeforePendingSeek=sync;sync=function(){if(pendingSeek&&pendingSeek.id!==current?.id)cancelPendingSeek();syncBeforePendingSeek()};

function refreshSeekIntentUI(){if(typeof document==='undefined')return;const active=pendingSeek?.id===current?.id;if(document.body)document.body.dataset.seeking=String(!!active);for(const node of document.querySelectorAll('#seek,#focusSeek,#favNowSeek'))node.setAttribute('aria-busy',String(!!active));if(active){for(const node of document.querySelectorAll('#play,#focusPlay,#favNowPlay'))if(typeof playerIcon==='function')node.innerHTML=playerIcon(pendingSeek.playing?'pause':'play');const label=document.querySelector('#focusPlaybackLabel');if(label)label.textContent='Готовим перемотку…'}}
if(typeof document!=='undefined')document.addEventListener('click',event=>{if(!pendingSeek||!event.target.closest?.('#play,#focusPlay,#favNowPlay'))return;event.preventDefault();event.stopImmediatePropagation();pendingSeek.playing=!pendingSeek.playing;refreshSeekIntentUI()},true);

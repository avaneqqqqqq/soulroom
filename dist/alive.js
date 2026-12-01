/* Interaction stays visual: no extra audio graph, playback or network requests. */
(()=>{
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')||{matches:true};
  const enabled=()=>appearance.breathing&&appearance.animationLevel!=='off'&&!reduced.matches&&!document.hidden;
  let hover=null,frame=0,point=null,lastTrack=null;
  const clearHover=()=>{if(hover){hover.classList.remove('alive-hover');hover=null}};
  document.addEventListener('pointermove',e=>{
    if(!enabled()||e.pointerType==='touch'){clearHover();return}
    const target=e.target.closest('.settings-card,.room,.wave-hero,.look-cover,.player,.track-row');
    if(hover!==target){clearHover();hover=target;hover?.classList.add('alive-hover')}
    if(!hover)return;point={x:e.clientX,y:e.clientY};
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!hover||!point)return;const r=hover.getBoundingClientRect();hover.style.setProperty('--touch-x',(point.x-r.left)+'px');hover.style.setProperty('--touch-y',(point.y-r.top)+'px')});
  },{passive:true});
  document.addEventListener('pointerleave',clearHover);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearHover()});
  document.addEventListener('change',e=>{if(e.target.dataset.appearance&&!enabled())clearHover()});
  document.addEventListener('click',e=>{
    if(!enabled())return;
    const button=e.target.closest('#like,#focusLike,[data-like]');
    if(button)button.animate([{transform:'scale(1)'},{transform:'scale(1.25)',filter:'drop-shadow(0 0 7px var(--accent))'},{transform:'scale(1)'}],{duration:340,easing:'ease-out'});
  });
  const previousSync=sync;
  sync=function(){previousSync();const id=current?.id||null;if(id!==lastTrack){lastTrack=id;if(enabled()&&id)for(const node of document.querySelectorAll('#miniArt,#nowTitle,#nowArtist'))node.animate([{opacity:.4,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:480,easing:'cubic-bezier(.2,.8,.2,1)'})}};
  const previousRender=render;
  render=function(){previousRender();if(enabled())document.querySelector('#view')?.animate([{opacity:.65,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:300,easing:'ease-out'})};
})();

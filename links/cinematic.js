'use strict';
(() => {
  const root=document.documentElement;
  const button=document.getElementById('cinematic-toggle');
  const slots=Array.from(document.querySelectorAll('video[data-cinematic-src]')).map(video=>({
    video, host:video.closest('[data-cinematic]'), source:video.dataset.cinematicSrc||'',
    visible:false, hovered:false, failed:false, frame:null
  })).filter(s=>s.host&&/^media\/[a-z0-9][a-z0-9-]{0,79}\.mp4$/.test(s.source));
  // No approved media means a completely static site, with no media requests.
  if(!button||!slots.length||typeof IntersectionObserver!=='function')return;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const fine=matchMedia('(hover: hover) and (pointer: fine)');
  const connection=navigator.connection;
  const pauseKey='avtoa1.links.mediaPaused';
  let userPaused=false;
  try{userPaused=localStorage.getItem(pauseKey)==='1';}catch(_){}
  let active=null,generation=0,hoverTimer=0,hoverIntent=null,suspended=false;
  function allowed(){
    return !suspended&&root.dataset.theme==='dark'&&!document.hidden&&!reduce.matches&&!userPaused&&
      !connection?.saveData&&!['slow-2g','2g'].includes(connection?.effectiveType);
  }
  function updateButton(){
    const hadFocus=document.activeElement===button;
    button.hidden=root.dataset.theme!=='dark'||reduce.matches||!!connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType)||slots.every(s=>s.failed);
    if(hadFocus&&button.hidden)document.querySelector('.signature-hero-cta')?.focus({preventScroll:true});
    const ru=root.lang==='ru';
    button.textContent=userPaused?(ru?'Включить видео':'Videoni yoqish'):(ru?'Остановить видео':'Videoni to‘xtatish');
    button.setAttribute('aria-pressed',String(userPaused));
  }
  function showArtwork(slot){
    if(slot.frame!==null){
      slot.video.cancelVideoFrameCallback(slot.frame);
      slot.frame=null;
    }
    slot.host.classList.remove('media-playing');
  }
  function showVideo(slot){
    if(active!==slot||!allowed()||!slot.visible||slot.failed)return;
    // The hidden 3D controls must never retain keyboard focus.
    if(slot.host.dataset.cinematic==='hero'&&slot.host.querySelector('.studio-controls')?.contains(document.activeElement)){
      button.focus({preventScroll:true});
    }
    slot.host.classList.add('media-playing');
  }
  function revealOnFrame(slot){
    const video=slot.video;
    if(active!==slot||slot.frame!==null||slot.host.classList.contains('media-playing'))return;
    if(video.paused||video.readyState<video.HAVE_CURRENT_DATA)return;
    if(typeof video.requestVideoFrameCallback!=='function'){
      showVideo(slot);
      return;
    }
    const frame=video.requestVideoFrameCallback(()=>{
      if(slot.frame!==frame)return;
      slot.frame=null;
      showVideo(slot);
    });
    slot.frame=frame;
  }
  function stop(){
    generation++;
    if(active){active.video.pause();showArtwork(active);active=null;}
  }
  function reconcile(){
    updateButton();
    const next=allowed()?(slots.find(s=>fine.matches&&s.hovered&&s.visible&&!s.failed)||
      slots.find(s=>s.host.dataset.cinematic==='hero'&&s.visible&&!s.failed)||null):null;
    if(next===active)return;
    stop();
    if(!next)return;
    const token=generation;
    active=next;
    const v=next.video;
    v.muted=true;v.defaultMuted=true;v.playsInline=true;
    if(!v.hasAttribute('src'))v.src=next.source;
    function reject(){
      if(token!==generation||active!==next)return;
      next.failed=true;
      stop();
      reconcile();
    }
    try{
      Promise.resolve(v.play()).then(()=>{
        if(active!==next)v.pause();
      },reject);
    }catch(_){reject();}
  }
  function refreshVisibility(){
    const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
    for(const slot of slots){
      const r=slot.host.getBoundingClientRect(),area=r.width*r.height;
      const overlap=Math.max(0,Math.min(r.right,width)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,height)-Math.max(r.top,0));
      slot.visible=area>0&&overlap/area>=.35;
    }
  }
  function clearHover(){
    clearTimeout(hoverTimer);hoverIntent=null;
    for(const slot of slots)slot.hovered=false;
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const slot=slots.find(s=>s.host===entry.target);
      if(slot){slot.visible=entry.isIntersecting&&entry.intersectionRatio>=.35;if(!slot.visible){slot.hovered=false;if(hoverIntent===slot)clearHover();}}
    }
    reconcile();
  },{threshold:[0,.35,.75]});
  for(const slot of slots){
    const v=slot.video;
    observer.observe(slot.host);
    // A waiting/stalled decoder must leave the original artwork visible.
    for(const name of ['waiting','stalled','emptied'])v.addEventListener(name,()=>{if(active===slot)showArtwork(slot);});
    v.addEventListener('playing',()=>revealOnFrame(slot));
    // A network stall may clear without another playing event if data stayed buffered.
    v.addEventListener('timeupdate',()=>revealOnFrame(slot));
    v.addEventListener('error',()=>{slot.failed=true;if(active===slot)stop();reconcile();});
    if(slot.host.dataset.cinematic!=='hover')continue;
    slot.host.addEventListener('pointerenter',event=>{
      if(event.pointerType!=='mouse'||!fine.matches||!allowed())return;
      clearHover();
      hoverIntent=slot;
      hoverTimer=setTimeout(()=>{
        if(hoverIntent!==slot||!allowed())return;
        slot.hovered=true;
        reconcile();
      },160);
    },{passive:true});
    slot.host.addEventListener('pointerleave',()=>{
      if(hoverIntent===slot)clearHover();
      slot.hovered=false;reconcile();
    },{passive:true});
  }
  button.addEventListener('click',()=>{
    userPaused=!userPaused;
    try{localStorage.setItem(pauseKey,userPaused?'1':'0');}catch(_){}
    if(userPaused)clearHover();
    else refreshVisibility();
    reconcile();
  });
  function policyChanged(){if(!allowed()||!fine.matches)clearHover();reconcile();}
  for(const mq of [reduce,fine]){
    if(mq.addEventListener)mq.addEventListener('change',policyChanged);
    else if(mq.addListener)mq.addListener(policyChanged);
  }
  connection?.addEventListener?.('change',policyChanged);
  document.addEventListener('visibilitychange',policyChanged);
  window.addEventListener('pagehide',()=>{suspended=true;clearHover();stop();});
  window.addEventListener('pageshow',()=>{suspended=false;refreshVisibility();policyChanged();});
  new MutationObserver(policyChanged).observe(root,{attributes:true,attributeFilter:['data-theme','lang']});
  updateButton();
})();

'use strict';
(() => {
  const root=document.documentElement;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const island=document.getElementById('quick-island');
  const toggle=document.getElementById('island-toggle');
  const panel=document.getElementById('island-panel');
  if(island&&toggle&&panel){
    let closeTimer=0;
    let revision=0;
    const search=document.getElementById('showcase-query');
    const touch=matchMedia('(hover: none) and (pointer: coarse)');
    const isOpen=()=>toggle.getAttribute('aria-expanded')==='true';
    const settled='translate3d(-50%,0,0) scale(1)';
    const collapsed='translate3d(-50%,7px,0) scale(.98)';
    function setOpen(open,focus=false){
      clearTimeout(closeTimer);
      const token=++revision;
      // Capture the actual visible state so rapid reversals don't jump.
      const previous=panel.hidden?{opacity:0,transform:collapsed}:(()=>{
        const style=getComputedStyle(panel);
        return {opacity:Number(style.opacity),transform:style.transform};
      })();
      panel.getAnimations?.().forEach(a=>a.cancel());
      toggle.setAttribute('aria-expanded',String(open));
      island.classList.toggle('is-open',open);
      if(!open&&(focus||panel.contains(document.activeElement)))toggle.focus({preventScroll:true});
      panel.inert=!open;
      if(open)panel.hidden=false;
      if(reduce.matches||typeof panel.animate!=='function'){
        panel.hidden=!open;
        return;
      }
      const animation=panel.animate([previous,{opacity:open?1:0,transform:open?settled:collapsed}],{
        duration:open?200:140,easing:'cubic-bezier(.2,.8,.2,1)',fill:open?'none':'forwards'
      });
      if(!open){
        const finish=()=>{
          if(token!==revision)return;
          clearTimeout(closeTimer);panel.hidden=true;
          animation.cancel();
        };
        animation.onfinish=finish;
        // Timer is only a fallback for suspended or older browser animations.
        closeTimer=setTimeout(finish,220);
      }
    }
    toggle.addEventListener('click',()=>setOpen(!isOpen()));
    island.addEventListener('click',event=>{
      if(event.target.closest('a')&&isOpen())setOpen(false);
    });
    document.addEventListener('click',event=>{if(isOpen()&&!island.contains(event.target))setOpen(false);});
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&isOpen()){event.preventDefault();setOpen(false,true);}
    });
    // The keyboard and the fixed bottom bar must never compete for space.
    // No visualViewport polling or scroll listeners; desktop stays unchanged.
    function syncEditing(){
      const editing=touch.matches&&document.activeElement===search;
      if(editing&&isOpen())setOpen(false);
      island.classList.toggle('is-editing',editing);
      island.inert=editing;
    }
    document.addEventListener('focusin',syncEditing);
    document.addEventListener('focusout',()=>queueMicrotask(syncEditing));
    if(touch.addEventListener)touch.addEventListener('change',syncEditing);
    else touch.addListener?.(syncEditing);
    window.addEventListener('pagehide',()=>{
      if(isOpen())setOpen(false);
      clearTimeout(closeTimer);revision++;
      panel.getAnimations?.().forEach(a=>a.cancel());
      panel.hidden=true;panel.inert=true;
      toggle.setAttribute('aria-expanded','false');
      island.classList.remove('is-open','is-editing');island.inert=false;
    });
    window.addEventListener('pageshow',syncEditing);
    const onReduce=()=>{
      if(!reduce.matches)return;
      clearTimeout(closeTimer);revision++;
      panel.getAnimations?.().forEach(a=>a.cancel());
      panel.hidden=!isOpen();
    };
    if(reduce.addEventListener)reduce.addEventListener('change',onReduce);
    else if(reduce.addListener)reduce.addListener(onReduce);
    island.hidden=false;
    root.classList.add('island-enabled');
  }

  // A visible, nonblocking brand introduction on each full navigation.
  // No storage flag, external asset wait, or artificial loading delay.
  const intro=document.getElementById('brand-intro');
  if(!intro||reduce.matches||document.hidden)return;
  let timer=0;
  let ended=false;
  const triggers=['pointerdown','keydown','wheel','touchstart','scroll'];
  function finish(){
    if(ended)return;
    ended=true;
    clearTimeout(timer);
    intro.hidden=true;
    intro.classList.remove('is-playing');
    triggers.forEach(type=>window.removeEventListener(type,finish));
    document.removeEventListener('visibilitychange',onVisibility);
    window.removeEventListener('pagehide',finish);
    if(reduce.removeEventListener)reduce.removeEventListener('change',onMotionChange);
    else reduce.removeListener?.(onMotionChange);
  }
  function onVisibility(){if(document.hidden)finish();}
  function onMotionChange(){if(reduce.matches)finish();}
  intro.hidden=false;
  intro.classList.add('is-playing');
  intro.addEventListener('animationend',event=>{if(event.target===intro)finish();});
  triggers.forEach(type=>window.addEventListener(type,finish,{passive:true,once:true}));
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('pagehide',finish,{once:true});
  if(reduce.addEventListener)reduce.addEventListener('change',onMotionChange);
  else reduce.addListener?.(onMotionChange);
  timer=setTimeout(finish,900);
})();

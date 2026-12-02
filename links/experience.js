'use strict';
(() => {
  const root=document.documentElement;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const island=document.getElementById('quick-island');
  const toggle=document.getElementById('island-toggle');
  const panel=document.getElementById('island-panel');
  if(island&&toggle&&panel){
    let closeTimer=0;
    function setOpen(open,focus=false){
      clearTimeout(closeTimer);
      toggle.setAttribute('aria-expanded',String(open));
      panel.inert=!open;
      if(open){
        panel.hidden=false;
        island.classList.add('is-open');
        if(!reduce.matches&&typeof panel.animate==='function'){
          panel.getAnimations().forEach(a=>a.cancel());
          panel.animate([{opacity:0,transform:'translate3d(-50%,8px,0) scale(.97)'},{opacity:1,transform:'translate3d(-50%,0,0) scale(1)'}],{duration:220,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      }else{
        island.classList.remove('is-open');
        panel.getAnimations?.().forEach(a=>a.cancel());
        if(focus)toggle.focus({preventScroll:true});
        if(reduce.matches||typeof panel.animate!=='function'){panel.hidden=true;return;}
        panel.animate([{opacity:1,transform:'translate3d(-50%,0,0) scale(1)'},{opacity:0,transform:'translate3d(-50%,6px,0) scale(.98)'}],{duration:150,easing:'ease-out',fill:'forwards'});
        closeTimer=setTimeout(()=>{panel.hidden=true;panel.getAnimations().forEach(a=>a.cancel());},155);
      }
    }
    toggle.addEventListener('click',()=>setOpen(toggle.getAttribute('aria-expanded')!=='true'));
    panel.addEventListener('click',event=>{if(event.target.closest('a'))setOpen(false);});
    document.addEventListener('click',event=>{if(toggle.getAttribute('aria-expanded')==='true'&&!island.contains(event.target))setOpen(false);});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&toggle.getAttribute('aria-expanded')==='true')setOpen(false,true);});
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
  }
  function onVisibility(){if(document.hidden)finish();}
  intro.hidden=false;
  intro.classList.add('is-playing');
  intro.addEventListener('animationend',event=>{if(event.target===intro)finish();});
  triggers.forEach(type=>window.addEventListener(type,finish,{passive:true,once:true}));
  document.addEventListener('visibilitychange',onVisibility);
  timer=setTimeout(finish,1250);
})();

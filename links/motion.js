'use strict';
(() => {
  const root = document.documentElement;
  const hero = document.querySelector('.hero');
  const scene = document.querySelector('.ambient-scene');
  const reveals = Array.from(document.querySelectorAll('.reveal'));
  const controls = Array.from(document.querySelectorAll('.shop-card,.contact-row,.map-button'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const depthControls = Array.from(document.querySelectorAll('.depth-control'));
  let observer = null;
  let frame = 0;
  let listening = false;
  let resizeObserver = null;
  let scrollRange = 1;
  let previousProgress = -1;
  const parts = scene ? ['rotor','piston','bearing'].map(name=>scene.querySelector('.'+name)) : [];
  const last = new WeakMap();

  const clamp = value => Math.max(0,Math.min(1,value));
  function smooth(a,b,p) {
    const t=clamp((p-a)/(b-a));
    return t*t*(3-2*t);
  }
  function measure(){
    scrollRange=Math.max(1,root.scrollHeight-window.innerHeight);
    previousProgress=-1;
    onScroll();
  }
  function setPart(el,opacity,x,y,turn,tilt,scale){
    if(!el)return;
    const alpha=opacity.toFixed(3);
    const transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0) rotateZ('+turn.toFixed(1)+'deg) rotateY('+tilt.toFixed(1)+'deg) scale('+scale.toFixed(3)+')';
    const old=last.get(el);
    if(!old||old.alpha!==alpha)el.style.opacity=alpha;
    if(opacity>.003&&(!old||old.transform!==transform))el.style.transform=transform;
    last.set(el,{alpha,transform:opacity>.003?transform:old?.transform});
  }
  function renderParallax() {
    frame = 0;
    if (reduce.matches || document.hidden || !scene) return;
    const progress=clamp(Math.max(0,window.scrollY||0)/scrollRange);
    if(Math.abs(progress-previousProgress)<.0004)return;
    previousProgress=progress;
    const rotorExit=smooth(.12,.43,progress);
    const pistonEnter=smooth(.10,.42,progress);
    const pistonExit=smooth(.54,.85,progress);
    const bearingEnter=smooth(.52,.86,progress);
    setPart(parts[0],.48*(1-rotorExit),90*rotorExit,-100*progress,-20+progress*95,8+progress*24,1+.12*rotorExit);
    setPart(parts[1],.55*pistonEnter*(1-pistonExit),-35*(1-pistonEnter)-75*pistonExit,42-95*progress,-16+progress*44,-16+progress*38,.88+.16*pistonEnter);
    setPart(parts[2],.49*bearingEnter,65*(1-bearingEnter),-66*bearingEnter,15-progress*75,24-progress*16,.89+.17*bearingEnter);
  }
  function onScroll() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(renderParallax);
  }
  function onVisibility() {
    root.classList.toggle('motion-paused', document.hidden);
    if (document.hidden && frame) { cancelAnimationFrame(frame); frame = 0; }
    if (!document.hidden && listening) onScroll();
  }
  function stopMotion() {
    if (observer) { observer.disconnect(); observer = null; }
    if(resizeObserver){resizeObserver.disconnect();resizeObserver=null;}
    if (listening) {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      listening = false;
    }
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    root.classList.remove('motion-on','motion-paused');
    previousProgress=-1;
    for(const part of parts){if(part){part.style.removeProperty('transform');part.style.removeProperty('opacity');last.delete(part);}}
    for (const item of reveals) item.classList.remove('motion-pending','motion-visible');
    for (const item of controls) item.classList.remove('in-view');
    for (const item of depthControls) resetDepth(item);
  }
  function startMotion() {
    stopMotion();
    if (reduce.matches || typeof IntersectionObserver !== 'function') return;
    try {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const el=entry.target;
          if (el === hero) continue;
          if (controls.includes(el)) el.classList.toggle('in-view',entry.isIntersecting);
          if (reveals.includes(el) && entry.isIntersecting) {
            el.classList.add('motion-visible');
            if (!controls.includes(el)) observer.unobserve(el);
          }
        }
      }, { threshold: 0.06 });
      const viewport=window.innerHeight;
      for (const item of reveals) {
        if (item.getBoundingClientRect().top > viewport+12) {
          item.classList.add('motion-pending');
          observer.observe(item);
        }
      }
      for (const item of controls) observer.observe(item);

      root.classList.add('motion-on');
      window.addEventListener('scroll',onScroll,{passive:true});
      window.addEventListener('resize',measure,{passive:true});
      if(typeof ResizeObserver==='function'){resizeObserver=new ResizeObserver(measure);resizeObserver.observe(document.body);}
      measure();
      listening=true;
      onVisibility();
    } catch (_) { stopMotion(); }
  }
  // Keep navigation native: pointer effects never cancel clicks or scrolling.
  function resetDepth(el) {
    el.classList.remove('is-tilting','is-pressed');
    for(const prop of ['--rx','--ry','--lx','--ly']) el.style.removeProperty(prop);
  }
  function moveDepth(el,event) {
    if(reduce.matches||event.pointerType!=='mouse'||el.classList.contains('is-pressed')) return;
    const rect=el.getBoundingClientRect();
    const x=Math.min(1,Math.max(0,(event.clientX-rect.left)/Math.max(1,rect.width)));
    const y=Math.min(1,Math.max(0,(event.clientY-rect.top)/Math.max(1,rect.height)));
    el.style.setProperty('--rx',((.5-y)*5).toFixed(2)+'deg');
    el.style.setProperty('--ry',((x-.5)*6).toFixed(2)+'deg');
    el.style.setProperty('--lx',(x*100).toFixed(1)+'%');
    el.style.setProperty('--ly',(y*100).toFixed(1)+'%');
    el.classList.add('is-tilting');
  }
  for(const el of depthControls){
    el.addEventListener('pointermove',event=>moveDepth(el,event),{passive:true});
    el.addEventListener('pointerdown',event=>{
      if(reduce.matches||!event.isPrimary||event.button!==0)return;
      el.classList.add('is-pressed');
    },{passive:true});
    for(const name of ['pointerleave','pointercancel','pointerup','lostpointercapture']){
      el.addEventListener(name,()=>resetDepth(el),{passive:true});
    }
  }
  window.addEventListener('blur',()=>depthControls.forEach(resetDepth));
  window.addEventListener('pointerup',()=>depthControls.forEach(el=>{if(el.classList.contains('is-pressed'))resetDepth(el);}),{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)depthControls.forEach(resetDepth);});
  if (typeof reduce.addEventListener === 'function') reduce.addEventListener('change',startMotion);
  else if (typeof reduce.addListener === 'function') reduce.addListener(startMotion);
  document.addEventListener('visibilitychange',onVisibility);
  startMotion();

  // Independent, local-only preferences. Storage failures must not break navigation.
  const themeKey='avtoa1.links.theme';
  const languageKey='avtoa1.links.language';
  const preferences=document.querySelector('.preferences');
  const themeButton=document.getElementById('theme-toggle');
  const languageButton=document.getElementById('lang-toggle');
  const metaTheme=document.querySelector('meta[name="theme-color"]');
  const localized=Array.from(document.querySelectorAll('[data-ru]'),el=>({el,uz:el.textContent,ru:el.dataset.ru}));
  const labels=Array.from(document.querySelectorAll('[data-ru-label]'),el=>({el,uz:el.getAttribute('aria-label'),ru:el.dataset.ruLabel}));
  function readPreference(key,fallback){
    try{return localStorage.getItem(key)||fallback;}catch(_){return fallback;}
  }
  function writePreference(key,value){
    try{localStorage.setItem(key,value);}catch(_){}
  }
  let language=readPreference(languageKey,'uz')==='ru'?'ru':'uz';
  let theme=readPreference(themeKey,'light')==='dark'?'dark':'light';
  let transitionTimer=0;
  function updateLabels(){
    const ru=language==='ru';
    if(themeButton){
      themeButton.setAttribute('aria-pressed',String(theme==='dark'));
      themeButton.setAttribute('aria-label',ru?'Чёрно-золотая тема':'Qora-oltin rejim');
      themeButton.title=ru?(theme==='dark'?'Светлая тема':'Тёмная тема'):(theme==='dark'?'Oq-ko‘k rejim':'Qora-oltin rejim');
    }
    if(languageButton){
      languageButton.textContent=ru?'UZ':'RU';
      languageButton.lang=ru?'uz':'ru';
      languageButton.setAttribute('aria-label',ru?'Переключить на узбекский':'Rus tiliga o‘tish');
    }
  }
  function applyLanguage(){
    root.lang=language;
    for(const item of localized)item.el.textContent=item[language];
    for(const item of labels)item.el.setAttribute('aria-label',item[language]);
    document.title=language==='ru'?'AVTO A1 — Автозапчасти':'AVTO A1 — Avtomobil ehtiyot qismlari';
    updateLabels();
    onScroll();
  }
  function applyTheme(animate){
    root.dataset.theme=theme;
    if(metaTheme)metaTheme.content=theme==='dark'?'#151513':'#f4f8fd';
    updateLabels();
    if(animate&&!reduce.matches){
      root.classList.add('theme-changing');
      clearTimeout(transitionTimer);
      transitionTimer=setTimeout(()=>root.classList.remove('theme-changing'),360);
    }
  }
  if(preferences&&themeButton&&languageButton){
    applyLanguage();
    applyTheme(false);
    themeButton.addEventListener('click',()=>{
      theme=theme==='dark'?'light':'dark';
      writePreference(themeKey,theme);
      applyTheme(true);
    });
    languageButton.addEventListener('click',()=>{
      language=language==='ru'?'uz':'ru';
      writePreference(languageKey,language);
      applyLanguage();
    });
    preferences.hidden=false;
  }
})();

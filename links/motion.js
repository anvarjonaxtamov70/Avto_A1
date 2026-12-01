'use strict';
(() => {
  const root = document.documentElement;
  const hero = document.querySelector('.hero');
  const art = document.querySelector('.hero-art');
  const scene = document.querySelector('.ambient-scene');
  const reveals = Array.from(document.querySelectorAll('.reveal'));
  const controls = Array.from(document.querySelectorAll('.shop-card,.contact-row,.map-button'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const depthControls = Array.from(document.querySelectorAll('.depth-control'));
  let observer = null;
  let frame = 0;
  let listening = false;
  let heroVisible = true;

  const sceneProperties = ['--scene-rotor','--scene-bearing','--scene-halo','--rotor-turn','--bearing-turn','--rotor-opacity','--rotor-x','--rotor-scale','--piston-opacity','--piston-x','--piston-y','--piston-turn','--piston-scale','--bearing-opacity','--bearing-x','--bearing-scale','--ribbon-x','--ribbon-y'];
  const clamp = value => Math.max(0,Math.min(1,value));
  function smooth(a,b,p) {
    const t=clamp((p-a)/(b-a));
    return t*t*(3-2*t);
  }

  function renderParallax() {
    frame = 0;
    if (reduce.matches || document.hidden) return;
    const y = Math.max(0,window.scrollY || 0);
    if (heroVisible && hero && art) {
      const offset = Math.min(44, Math.max(0, -hero.getBoundingClientRect().top * 0.12));
      art.style.setProperty('--hero-y', offset.toFixed(1) + 'px');
    }
    if (scene) {
      const progress = clamp(y / Math.max(1,document.documentElement.scrollHeight-window.innerHeight));
      // Crossfade three compositions with continuous, reversible scroll progress.
      const rotorExit=smooth(.12,.43,progress);
      const pistonEnter=smooth(.10,.42,progress);
      const pistonExit=smooth(.54,.85,progress);
      const bearingEnter=smooth(.52,.86,progress);
      const values={
        '--scene-rotor':(-100*progress).toFixed(1)+'px',
        '--scene-bearing':(-66*bearingEnter).toFixed(1)+'px',
        '--scene-halo':(-58*progress).toFixed(1)+'px',
        '--rotor-turn':(-20+progress*95).toFixed(1)+'deg',
        '--bearing-turn':(15-progress*75).toFixed(1)+'deg',
        '--rotor-opacity':(.48*(1-rotorExit)).toFixed(3),
        '--rotor-x':(90*rotorExit).toFixed(1)+'px',
        '--rotor-scale':(1+.12*rotorExit).toFixed(3),
        '--piston-opacity':(.55*pistonEnter*(1-pistonExit)).toFixed(3),
        '--piston-x':(-35*(1-pistonEnter)-75*pistonExit).toFixed(1)+'px',
        '--piston-y':(42-95*progress).toFixed(1)+'px',
        '--piston-turn':(-16+progress*44).toFixed(1)+'deg',
        '--piston-scale':(.88+.16*pistonEnter).toFixed(3),
        '--bearing-opacity':(.49*bearingEnter).toFixed(3),
        '--bearing-x':(65*(1-bearingEnter)).toFixed(1)+'px',
        '--bearing-scale':(.89+.17*bearingEnter).toFixed(3),
        '--ribbon-x':(100*progress).toFixed(1)+'px',
        '--ribbon-y':(-140*progress).toFixed(1)+'px'
      };
      for(const [name,value] of Object.entries(values)) scene.style.setProperty(name,value);
    }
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
    if (listening) {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      listening = false;
    }
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    root.classList.remove('motion-on','motion-paused');
    if (art) art.style.removeProperty('--hero-y');
    if (scene) for (const name of sceneProperties) scene.style.removeProperty(name);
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
          if (el === hero) { heroVisible = entry.isIntersecting; if (heroVisible) onScroll(); continue; }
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
      if (hero) {
        heroVisible=hero.getBoundingClientRect().bottom>0;
        observer.observe(hero);
      }
      root.classList.add('motion-on');
      window.addEventListener('scroll',onScroll,{passive:true});
      window.addEventListener('resize',onScroll,{passive:true});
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
    document.title=language==='ru'?'AVTO A1 — Запчасти для ГАЗели':'AVTO A1 — Gazel ehtiyot qismlari';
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

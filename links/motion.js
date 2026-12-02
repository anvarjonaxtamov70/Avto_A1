'use strict';
(() => {
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const depthControls = Array.from(document.querySelectorAll('.depth-control'));
  // Deliberately no scroll listeners, layout observers, background animations or
  // reveal-on-scroll. Decorative artwork belongs to the document flow.
  // Keep navigation native: pointer effects never cancel clicks or scrolling.
  function resetDepth(el) {
    el.classList.remove('is-tilting','is-pressed');
    for(const prop of ['--rx','--ry','--lx','--ly']) el.style.removeProperty(prop);
  }
  function moveDepth(el,event) {
    if(root.dataset.theme==='dark'||reduce.matches||event.pointerType!=='mouse'||el.classList.contains('is-pressed')) return;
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
  const onReducedMotion=()=>{if(reduce.matches)depthControls.forEach(resetDepth);};
  if(typeof reduce.addEventListener==='function')reduce.addEventListener('change',onReducedMotion);
  else if(typeof reduce.addListener==='function')reduce.addListener(onReducedMotion);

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
      themeButton.setAttribute('aria-label',ru?'Тёмная тема':'Qorong‘i rejim');
      themeButton.title=ru?(theme==='dark'?'Светлая тема':'Тёмная тема'):(theme==='dark'?'Oq-ko‘k rejim':'Qorong‘i rejim');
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
  }
  function applyTheme(animate){
    root.dataset.theme=theme;
    depthControls.forEach(resetDepth);
    if(metaTheme)metaTheme.content=theme==='dark'?'#0b0c0e':'#f4f8fd';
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

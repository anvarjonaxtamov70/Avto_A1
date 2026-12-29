'use strict';
(() => {
  const root=document.documentElement;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const controls=Array.from(document.querySelectorAll('.depth-control'));
  // Dark-only landing: native touch press state, no pointer-move layout work.
  function reset(el){el.classList.remove('is-pressed');}
  for(const el of controls){
    el.addEventListener('pointerdown',event=>{
      if(!reduce.matches&&event.isPrimary&&event.button===0)el.classList.add('is-pressed');
    },{passive:true});
    for(const name of ['pointerleave','pointercancel','pointerup','lostpointercapture'])el.addEventListener(name,()=>reset(el),{passive:true});
  }
  window.addEventListener('blur',()=>controls.forEach(reset));
  window.addEventListener('pagehide',()=>controls.forEach(reset));
  window.addEventListener('pointerup',()=>controls.forEach(reset),{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)controls.forEach(reset);});
  const onReduce=()=>{if(reduce.matches)controls.forEach(reset);};
  if(reduce.addEventListener)reduce.addEventListener('change',onReduce);
  else if(reduce.addListener)reduce.addListener(onReduce);
  // Locale remains an independent local preference. Legacy theme storage is ignored.
  const key='avtoa1.links.language';
  const preferences=document.querySelector('.preferences');
  const button=document.getElementById('lang-toggle');
  const localized=Array.from(document.querySelectorAll('[data-ru]'),el=>({el,uz:el.textContent,ru:el.dataset.ru}));
  const labels=Array.from(document.querySelectorAll('[data-ru-label]'),el=>({el,uz:el.getAttribute('aria-label'),ru:el.dataset.ruLabel}));
  const address=document.getElementById('store-address');
  const copyAddress=document.getElementById('copy-address');
  const copyStatus=document.getElementById('copy-address-status');
  let copyRequest=0;
  let language='uz';
  try{if(localStorage.getItem(key)==='ru')language='ru';}catch(_){}
  function apply(){
    ++copyRequest;
    if(copyStatus)copyStatus.textContent='';
    root.lang=language;
    for(const item of localized)item.el.textContent=item[language];
    for(const item of labels)item.el.setAttribute('aria-label',item[language]);
    document.title=language==='ru'?'AVTO A1 — Автозапчасти':'AVTO A1 — Avtomobil ehtiyot qismlari';
    button.textContent=language==='ru'?'UZ':'RU';
    button.lang=language==='ru'?'uz':'ru';
    button.setAttribute('aria-label',language==='ru'?'Переключить на узбекский':'Rus tiliga o‘tish');
  }
  if(address&&copyAddress&&copyStatus){
    copyAddress.hidden=false;
    copyAddress.addEventListener('click',async()=>{
      const request=++copyRequest;
      const text=Array.from(address.children,part=>part.textContent.trim()).join(', ');
      const ru=language==='ru';
      try{
        await navigator.clipboard.writeText(text);
        if(request===copyRequest)copyStatus.textContent=ru?'Адрес скопирован.':'Manzil nusxalandi.';
      }catch{
        if(request!==copyRequest)return;
        const range=document.createRange();
        range.selectNodeContents(address);
        const selection=window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        copyStatus.textContent=ru?'Скопируйте адрес вручную.':'Manzilni qo‘lda nusxalang.';
      }
    });
  }
  if(preferences&&button){
    apply();
    button.addEventListener('click',()=>{
      language=language==='ru'?'uz':'ru';
      try{localStorage.setItem(key,language);}catch(_){}
      apply();
    });
    preferences.hidden=false;
  }
})();

// Animate the existing element only. Navigation, focus and permissions stay with the app.
(function (w,d) {
  'use strict';
  if (!w.MutationObserver || !w.Element || !Element.prototype.animate || w.A1Motion) return;
  const root=d.documentElement, reduced=w.matchMedia('(prefers-reduced-motion: reduce)');
  const running=new WeakMap(), states=new WeakMap();
  const selector='.modal-standard,#productModal,#coSheet,#pmz,#login-screen,#vipc-up,#p2-unlock,#a1doc,#map-picker-overlay,#scanner-overlay,.a1-saved,#a1KeyDone';
  const lite=()=>root.classList.contains('lite') || root.dataset.perf==='low';
  function move(el,enter,dy,finish,stacked=false){
    const last=running.get(el);
    let start=enter?0:1;
    if(last){
      const p=last.anim.effect.getComputedTiming().progress;
      start=last.start+((last.enter?1:0)-last.start)*(p==null?0:p);
      last.anim.cancel();
      running.delete(el);
    }
    if(reduced.matches || d.hidden || Math.abs(start-Number(enter))<.001){finish?.();return}
    const simple=lite();
    // Hold the lower page opaque when moving directly between two full pages.
    const frame=p=>({opacity:stacked?1:p,transform:simple?'none':'translate3d(0,'+((1-p)*dy)+'px,0)'});
    let anim;
    try{
      anim=el.animate([frame(start),frame(Number(enter))],{
        duration:(simple?130:enter?255:185)*Math.max(.48,Math.abs(start-Number(enter))),
        easing:enter?'cubic-bezier(.2,.75,.25,1)':'cubic-bezier(.38,0,.7,1)',fill:'both'
      });
    }catch(_){finish?.();return}
    running.set(el,{anim,start,enter});
    const done=()=>{
      if(running.get(el)?.anim!==anim)return;
      running.delete(el);
      finish?.();
      anim.cancel();
    };
    anim.onfinish=anim.oncancel=done;
  }
  function visible(el){
    switch(el.id){
      case 'pmz':return el.classList.contains('open');
      case 'a1doc':return el.classList.contains('on');
      case 'p2-unlock':case 'vipc-up':return el.classList.contains('show');
      case 'login-screen':return !el.classList.contains('hidden') && !el.classList.contains('login-leaving');
      case 'a1KeyDone':return !el.hidden;
      case 'scanner-overlay':return true;
      default:return el.classList.contains('a1-saved') || /^(flex|block|grid)$/.test(el.style.display);
    }
  }
  // display:none stays in the inline state for callers. Retain pixels only for the exit.
  function sync(el,stacked=false){
    const state=states.get(el),open=visible(el);
    if(!el.isConnected || !state || state.open===open)return;
    if (el.id==='login-screen' && el.classList.contains('login-leaving') && !el.classList.contains('hidden')) {
      state.open=false;
      const last=running.get(el);
      if(last){running.delete(el);last.anim.cancel()}
      return;
    }
    state.open=open;
    if(open){
      el.removeAttribute('data-a1-out');
      state.display=el.id==='pmz'?'block':el.style.display||'flex';
    } else el.setAttribute('data-a1-out',state.display);
    move(el,open,stacked?0:el.id==='a1KeyDone'?9:el.id==='pmz'?0:18,()=>{
      el.removeAttribute('data-a1-out');
    },stacked);
  }
  const queue=new Set();
  function enqueue(el){
    if(!queue.size)queueMicrotask(flush);
    queue.add(el);
  }
  function flush(){
    const pending=[...queue].filter(el=>el.isConnected && states.get(el)?.open!==visible(el));
    queue.clear();
    const pages=pending.filter(el=>el.matches('.modal-standard,#productModal'));
    let under;
    if(pages.length===2 && visible(pages[0])!==visible(pages[1])){
      const [a,b]=pages;
      const delta=Number(getComputedStyle(a).zIndex)-Number(getComputedStyle(b).zIndex);
      under=delta?(delta<0?a:b):((a.compareDocumentPosition(b)&4)?a:b);
    }
    for(const el of pending)sync(el,el===under);
  }
  const changes=new MutationObserver(records=>{for(const r of records)enqueue(r.target)});
  function attach(el){
    if(states.has(el))return;
    states.set(el,{open:false});
    changes.observe(el,{attributes:true,attributeFilter:['style','class','hidden']});
    if(visible(el))enqueue(el);
  }
  root.classList.add('a1-motion');
  d.querySelectorAll(selector).forEach(attach);
  // Dynamic modals mount directly under body or inside one of the two modal hosts.
  const added=new MutationObserver(records=>{
    for(const r of records)for(const el of r.addedNodes){
      if(el.nodeType!==1)continue;
      if(el.matches(selector))attach(el);
      else if(el.childElementCount)el.querySelectorAll(selector).forEach(attach);
    }
  });
  added.observe(d.body,{childList:true});
  for(const id of ['p2-modals','layer2026-modals']){
    const host=d.getElementById(id);
    if(host)added.observe(host,{childList:true});
  }
  let boxBefore;
  function beforeSearch(){
    const box=d.querySelector('.search-input-container');
    boxBefore=box?.getBoundingClientRect().top;
  }
  function search(on){
    const box=d.querySelector('.search-input-container');
    if(box && boxBefore!=null && !reduced.matches){
      const dy=Math.max(-120,Math.min(120,boxBefore-box.getBoundingClientRect().top));
      boxBefore=null;
      boxMotion?.cancel();
      boxMotion=box.animate([{transform:'translateY('+dy+'px)'},{transform:'none'}],
        {duration:lite()?135:255,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
    const view=on?d.querySelector('body.a1s-empty #a1s-panel')||d.getElementById('search-results'):d.getElementById('content-area');
    if(view)move(view,true,on?12:-10);
    const header=d.querySelector('.a1s-head');
    if(on && header)move(header,true,10);
  }
  let boxMotion;
  w.A1Motion={beforeSearch,search,
    remove(el){
      if(!el || el.hasAttribute('data-a1-remove'))return;
      el.setAttribute('data-a1-remove','');
      el.inert=true;

      move(el,false,12,()=>el.remove());
    },
    section(el,back){
      if(el)move(el,true,back?-9:12);
    },
    product(el){
      const info=el.querySelector('.pm-info-section');
      if(info)move(info,true,8);
    }
  };
})(window,document);

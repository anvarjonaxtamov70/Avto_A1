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
    window.addEventListener('pagehide',()=>{
      if(isOpen())setOpen(false);
      clearTimeout(closeTimer);revision++;
      panel.getAnimations?.().forEach(a=>a.cancel());
      panel.hidden=true;panel.inert=true;
      toggle.setAttribute('aria-expanded','false');
      island.classList.remove('is-open');
    });
    const onReduce=()=>{
      if(!reduce.matches)return;
      clearTimeout(closeTimer);revision++;
      panel.getAnimations?.().forEach(a=>a.cancel());
      panel.hidden=!isOpen();
    };
    if(reduce.addEventListener)reduce.addEventListener('change',onReduce);
    else if(reduce.addListener)reduce.addListener(onReduce);
    // One thin viewport band identifies the current section without scroll polling.
    const links=[...island.querySelectorAll('a[href^="#"]')];
    const sections=[...document.querySelectorAll('main>[data-scene]')];
    let sectionObserver,trackingRevision=0;
    function mark(id){
      for(const link of links){
        if(link.getAttribute('href')==='#'+id)link.setAttribute('aria-current','location');
        else link.removeAttribute('aria-current');
      }
    }
    function track(){
      sectionObserver?.disconnect();
      const token=++trackingRevision;
      if(!('IntersectionObserver'in window)){mark('');return;}
      const height=document.documentElement.clientHeight;
      if(height<3){mark('');return;}
      const y=Math.min(height-2,Math.max(70,Math.round(height*.24)));
      // Resolve against current geometry, not the order of asynchronous entries.
      function update(){
        if(token!==trackingRevision)return;
        const hit=sections.find(section=>{const r=section.getBoundingClientRect();return r.top<=y+1&&r.bottom>y+1;});
        mark(hit?.id||'');
      }
      sectionObserver=new IntersectionObserver(update,{rootMargin:'-'+y+'px 0px -'+Math.max(0,height-y-2)+'px 0px'});
      sections.forEach(section=>sectionObserver.observe(section));
      update();
    }
    window.addEventListener('resize',track,{passive:true});
    window.addEventListener('pageshow',track);
    window.addEventListener('pagehide',()=>{trackingRevision++;sectionObserver?.disconnect();});
    island.hidden=false;
    root.classList.add('island-enabled');
    track();
  }

  // Scroll-film: one frame per scroll/resize, no scroll hijacking or idle loop.
  // Geometry is read first; only independent artwork/text layers receive writes.
  // SVG motion remains active even if the GPU is unavailable.
  const hero=document.querySelector('.hero');
  const art=hero?.querySelector('.hero-art'),copy=hero?.querySelector('.hero-copy');
  const cards=[...document.querySelectorAll('#shops .shop-card')].map(card=>({card,visual:card.querySelector('.shop-visual')})).filter(x=>x.visual);
  const headings=[...document.querySelectorAll('main>[data-scene]:not(.hero) h2')];
  const scenes=headings.map(h=>h.closest('[data-scene]'));
  const clamp=n=>Math.max(0,Math.min(1,n));
  const smooth=n=>n*n*(3-2*n);
  let filmFrame=0,filmSuspended=false;
  const values=new WeakMap();
  function set(el,props){
    if(!el)return;
    const old=values.get(el)||{};
    for(const [key,value] of Object.entries(props))if(old[key]!==value){el.style.setProperty(key,value);old[key]=value;}
    values.set(el,old);
  }
  function clearFilm(){
    if(filmFrame)cancelAnimationFrame(filmFrame);filmFrame=0;
    for(const el of [art,copy,...cards.map(c=>c.visual),...headings,...scenes]){
      if(!el)continue;
      for(const key of Object.keys(values.get(el)||{}))el.style.removeProperty(key);
      values.delete(el);
    }
  }
  function renderFilm(){
    filmFrame=0;if(filmSuspended||document.hidden||reduce.matches)return;
    const vh=Math.max(1,document.documentElement.clientHeight);
    const h=hero?.getBoundingClientRect();
    const cardRects=cards.map(x=>x.card.getBoundingClientRect());
    const headingRects=headings.map(x=>x.parentElement.getBoundingClientRect());
    if(h){
      const p=smooth(clamp(-h.top/Math.max(1,h.height*.62)));
      const burst=smooth(clamp(p/.75));
      set(art,{'--film-art-y':(-70*p).toFixed(1)+'px','--film-art-yaw':(52*p).toFixed(1)+'deg','--film-art-angle':(-22*p).toFixed(1)+'deg','--film-art-scale':(1+.08*p).toFixed(3),'--film-terminal-y':(-20*burst).toFixed(1)+'px','--film-insulator-y':(-7*burst).toFixed(1)+'px','--film-shell-y':(5*burst).toFixed(1)+'px','--film-tip-y':(21*burst).toFixed(1)+'px','--film-axis-opacity':(.7*burst).toFixed(3),'--film-ring-angle':(115*p).toFixed(1)+'deg','--film-ring-scale':(1+.24*p).toFixed(3),'--film-light-y':(46*p).toFixed(1)+'px','--film-light-scale':(1+.32*p).toFixed(3)});
      set(copy,{'--film-copy-y':(-18*p).toFixed(1)+'px','--film-sub-y':(-9*p).toFixed(1)+'px','--film-copy-opacity':(1-.28*p).toFixed(3)});
    }
    cards.forEach(({visual},i)=>{
      const r=cardRects[i],p=smooth(clamp((vh-r.top)/(vh+r.height)));
      set(visual,{'--film-shop-y':(58-116*p).toFixed(1)+'px','--film-shop-angle':((i%2?-1:1)*(24-48*p)).toFixed(1)+'deg','--film-shop-scale':(1.16-.20*p).toFixed(3)});
    });
    headings.forEach((el,i)=>{
      const p=smooth(clamp((vh-headingRects[i].top)/(vh*.42)));
      set(el,{'--film-heading-y':(28*(1-p)).toFixed(1)+'px','--film-heading-opacity':(.46+.54*p).toFixed(3)});
      set(scenes[i],{'--film-seam-opacity':(.25+.75*p).toFixed(3)});
    });
  }
  function requestFilm(){
    if(!filmFrame&&!filmSuspended&&!document.hidden&&!reduce.matches)filmFrame=requestAnimationFrame(renderFilm);
  }
  if(typeof requestAnimationFrame==='function'){
    window.addEventListener('scroll',requestFilm,{passive:true});
    window.addEventListener('resize',requestFilm,{passive:true});
    window.addEventListener('pagehide',()=>{filmSuspended=true;if(filmFrame)cancelAnimationFrame(filmFrame);filmFrame=0;});
    window.addEventListener('pageshow',()=>{filmSuspended=false;requestFilm();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden){if(filmFrame)cancelAnimationFrame(filmFrame);filmFrame=0;}else requestFilm();});
    const onFilmMotion=()=>reduce.matches?clearFilm():requestFilm();
    if(reduce.addEventListener)reduce.addEventListener('change',onFilmMotion);else reduce.addListener?.(onFilmMotion);
    requestFilm();
  }
  // A visible, nonblocking brand introduction on each full navigation.
  // No storage flag, external asset wait, or artificial loading delay.
  const intro=document.getElementById('brand-intro');
  if(!intro||reduce.matches||document.hidden)return;
  let timer=0;
  let ended=false;
  // Scroll restoration and viewport changes are not deliberate user input.
  const triggers=['pointerdown','keydown','wheel','touchstart'];
  function finish(){
    if(ended)return;
    ended=true;
    clearTimeout(timer);
    intro.hidden=true;
    root.classList.remove('film-opening');
    intro.classList.remove('is-playing');
    intro.removeEventListener('animationend',onAnimationEnd);
    intro.removeEventListener('animationcancel',onAnimationEnd);
    triggers.forEach(type=>window.removeEventListener(type,finish));
    document.removeEventListener('visibilitychange',onVisibility);
    window.removeEventListener('pagehide',finish);
    if(reduce.removeEventListener)reduce.removeEventListener('change',onMotionChange);
    else reduce.removeListener?.(onMotionChange);
  }
  function onAnimationEnd(event){if(event.target===intro)finish();}
  function onVisibility(){if(document.hidden)finish();}
  function onMotionChange(){if(reduce.matches)finish();}
  root.classList.add('film-opening');
  intro.hidden=false;
  intro.classList.add('is-playing');
  intro.addEventListener('animationend',onAnimationEnd);
  intro.addEventListener('animationcancel',onAnimationEnd);
  triggers.forEach(type=>window.addEventListener(type,finish,{passive:true,once:true}));
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('pagehide',finish,{once:true});
  if(reduce.addEventListener)reduce.addEventListener('change',onMotionChange);
  else reduce.addListener?.(onMotionChange);
  timer=setTimeout(finish,1300);
})();

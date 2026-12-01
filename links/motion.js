'use strict';
(() => {
  const root = document.documentElement;
  const hero = document.querySelector('.hero');
  const art = document.querySelector('.hero-art');
  const scene = document.querySelector('.ambient-scene');
  const reveals = Array.from(document.querySelectorAll('.reveal'));
  const controls = Array.from(document.querySelectorAll('.shop-card,.contact-row,.map-button'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let observer = null;
  let frame = 0;
  let listening = false;
  let heroVisible = true;

  function renderParallax() {
    frame = 0;
    if (reduce.matches || document.hidden) return;
    const y = Math.max(0,window.scrollY || 0);
    if (heroVisible && hero && art) {
      const offset = Math.min(44, Math.max(0, -hero.getBoundingClientRect().top * 0.12));
      art.style.setProperty('--hero-y', offset.toFixed(1) + 'px');
    }
    if (scene) {
      const progress = Math.min(1,y / Math.max(1,document.documentElement.scrollHeight-window.innerHeight));
      scene.style.setProperty('--scene-rotor', (progress * -88).toFixed(1) + 'px');
      scene.style.setProperty('--scene-bearing', (progress * 72).toFixed(1) + 'px');
      scene.style.setProperty('--scene-halo', (progress * -45).toFixed(1) + 'px');
      scene.style.setProperty('--rotor-turn', (-20 + progress * 54).toFixed(1) + 'deg');
      scene.style.setProperty('--bearing-turn', (15 - progress * 40).toFixed(1) + 'deg');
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
    if (scene) for (const name of ['--scene-rotor','--scene-bearing','--scene-halo','--rotor-turn','--bearing-turn']) scene.style.removeProperty(name);
    for (const item of reveals) item.classList.remove('motion-pending','motion-visible');
    for (const item of controls) item.classList.remove('in-view');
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
  if (typeof reduce.addEventListener === 'function') reduce.addEventListener('change',startMotion);
  else if (typeof reduce.addListener === 'function') reduce.addListener(startMotion);
  document.addEventListener('visibilitychange',onVisibility);
  startMotion();
})();

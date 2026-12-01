'use strict';
(() => {
  const hero = document.querySelector('.hero');
  const art = document.querySelector('.hero-art');
  const items = Array.from(document.querySelectorAll('.reveal'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let observer = null;
  let frame = 0;
  let listening = false;
  let heroVisible = true;

  function renderParallax() {
    frame = 0;
    if (reduce.matches || !heroVisible || !hero || !art) return;
    const rect = hero.getBoundingClientRect();
    const offset = Math.min(44, Math.max(0, -rect.top * 0.12));
    art.style.setProperty('--hero-y', offset.toFixed(1) + 'px');
  }

  function onScroll() {
    if (!frame && heroVisible) frame = requestAnimationFrame(renderParallax);
  }

  function stopMotion() {
    if (observer) { observer.disconnect(); observer = null; }
    if (listening) {
      window.removeEventListener('scroll', onScroll);
      listening = false;
    }
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (art) art.style.removeProperty('--hero-y');
    for (const item of items) item.classList.remove('motion-pending', 'motion-visible');
  }

  function startMotion() {
    stopMotion();
    if (reduce.matches || typeof IntersectionObserver !== 'function') return;
    try {
      const viewport = window.innerHeight;
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.target === hero) {
            heroVisible = entry.isIntersecting;
            if (heroVisible) onScroll();
          } else if (entry.isIntersecting) {
            entry.target.classList.add('motion-visible');
            observer.unobserve(entry.target);
          }
        }
      }, { rootMargin: '0px 0px 0px 0px', threshold: 0.06 });
      // Never hide content already visible, or content above a restored scroll position.
      for (const item of items) {
        if (item.getBoundingClientRect().top > viewport + 12) {
          item.classList.add('motion-pending');
          observer.observe(item);
        }
      }
      if (hero && art) {
        heroVisible = hero.getBoundingClientRect().bottom > 0;
        observer.observe(hero);
        window.addEventListener('scroll', onScroll, { passive: true });
        listening = true;
        onScroll();
      }
    } catch (_) {
      stopMotion(); // The page is always readable without animation.
    }
  }

  if (typeof reduce.addEventListener === 'function') reduce.addEventListener('change', startMotion);
  else if (typeof reduce.addListener === 'function') reduce.addListener(startMotion);
  startMotion();

  const copy = document.getElementById('copy-coordinates');
  const status = document.getElementById('copy-status');
  if (copy && status && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText('39.608561, 66.896171');
        status.textContent = 'Koordinatalar nusxalandi.';
      } catch (_) {
        status.textContent = 'Nusxalanmadi. Koordinatalarni belgilab, qo‘lda nusxalang.';
      }
    });
  }
})();

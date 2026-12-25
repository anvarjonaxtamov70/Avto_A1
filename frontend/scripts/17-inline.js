
  (function scrollPerf(){
    // Only pause decorative loops. No document-wide animation scan.
    var t = null, on = false;
    function start(){ if(!on){ document.body.classList.add('is-scrolling'); on = true; } }
    function end(){ document.body.classList.remove('is-scrolling'); on = false; }
    function onScroll(){
      start();
      if (t) clearTimeout(t);
      t = setTimeout(end, 180);
    }
    // 🔧 FIX (jank/20fps): skroll WINDOW'da emas, ".container" ICHIDA bo'ladi
    //   (html/body { overflow:hidden }). Avval listener faqat window'da edi —
    //   shu sabab body.is-scrolling HECH QACHON qo'shilmasdi va skroll paytida
    //   barcha cheksiz animatsiyalar ishlab turardi -> kadr "yeyilib" qotardi.
    //   Endi haqiqiy skrollerga ulaymiz (window zaxira sifatida qoladi).
    document.addEventListener('scroll', function (event) {
      if (event.target && event.target.id === 'main-slider') return;
      onScroll();
    }, { passive: true, capture: true });
    window.addEventListener('pagehide', function () { clearTimeout(t); if (on) end(); });
    if (typeof IntersectionObserver === 'function') {
      var tracked = new Set();
      var near = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target;
          if (!el.isConnected) { near.unobserve(el); tracked.delete(el); return; }
          el.classList.toggle('a1-live-fx', entry.isIntersecting);
        });
      }, {rootMargin:'90px 0px'});
      window._a1WatchEffects = function () {
        tracked.forEach(function (el) {
          if (!el.isConnected) { near.unobserve(el); tracked.delete(el); }
        });
        document.querySelectorAll('.luxury-card').forEach(function (el) {
          if (!tracked.has(el)) { tracked.add(el); near.observe(el); }
        });
      };
      window._a1WatchEffects();
    }
  })();

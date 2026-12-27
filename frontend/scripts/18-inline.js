
  // 🏠 4/9 — Banner slider nuqta indikatori (sinxron, ikkala mavzu)
  (function homeSliderDots(){
    function init(){
      var slider = document.getElementById('main-slider');
      if(!slider) return;
      if (slider.__disposeDots) slider.__disposeDots();
    var imgs = slider.children;
      if(!imgs.length) {
        var oldBar = document.getElementById('main-slider-dots');
        if (oldBar) oldBar.innerHTML = '';
        return;
      }

      var cont = (slider.closest && slider.closest('.slider-container')) || slider.parentNode;
      var bar = document.getElementById('main-slider-dots');
      if(!bar){
        bar = document.createElement('div');
        bar.id = 'main-slider-dots';
        bar.className = 'slider-dots-bar';
        cont.appendChild(bar);
      }
      bar.innerHTML = '';

      var dots = [];
      for(var i=0;i<imgs.length;i++){
        var d = document.createElement('button');
        d.type = 'button';
        d.setAttribute('aria-label', (i+1) + '-banner');
        d.className = 'slider-dot' + (i===0 ? ' active' : '');
        (function(idx){
          d.addEventListener('click', function(){
            var w = slider.clientWidth || 1;
          if (slider.__rotation) slider.__rotation.defer();
          var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          slider.scrollTo({ left: idx * w, behavior: reduce ? 'auto' : 'smooth' });
          });
        })(i);
        bar.appendChild(d);
        dots.push(d);
      }

      var lastIndex = -1;
      function update(){
        var w = slider.clientWidth || 1;
        var idx = Math.max(0, Math.min(dots.length - 1, Math.round(slider.scrollLeft / w)));
        if (idx === lastIndex) return;
        lastIndex = idx;
        for(var i=0;i<dots.length;i++){
          dots[i].classList.toggle('active', i === idx);
          dots[i].setAttribute('aria-current', i === idx ? 'true' : 'false');
        }
      }
      // ADDITIV: mavjud inline onscroll="updatePartnerBadge()" saqlanadi
      slider.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
      slider.__disposeDots = function () {
        slider.removeEventListener('scroll', update);
        window.removeEventListener('resize', update);
        slider.__disposeDots = null;
      };
      update();
    }

    window.refreshHomeSliderDots = init;
    if(document.readyState === 'loading'){
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
    // Rasm/maket joylashgach qayta sinxron (nuqtalar aniq chiqsin)
  })();

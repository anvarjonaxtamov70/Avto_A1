// One control for both existing and lazy-loaded editors in the iPhone Mini App.
(function (w, d) {
  'use strict';
  if (!/iPhone|iPod/.test(navigator.userAgent) || d.getElementById('a1KeyDone')) return;
  const vv = w.visualViewport;
  const button = d.createElement('button');
  button.id = 'a1KeyDone';
  button.type = 'button';
  button.hidden = true;
  button.innerHTML = '<svg aria-hidden="true" width="24" height="18" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M2 15V8l3-5h13l6 6 5 1 1 5h-4m-6 0H12m-6 0H2M3 9h20M14 3v6"/><circle cx="9" cy="15" r="3"/><circle cx="23" cy="15" r="3"/></svg><span></span><svg aria-hidden="true" width="13" height="9" viewBox="0 0 14 9"><path d="m2 2 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  d.body.append(button);
  const label = button.querySelector('span');
  let baseline = w.innerHeight, frame = 0;
  function editor() {
    const el = d.activeElement;
    if (!el || el.readOnly || el.disabled || el.inputMode === 'none') return null;
    return el.isContentEditable || el.matches('textarea') ||
      (el.matches('input') && /^(text|tel|search|number|password|email|url)$/.test(el.type)) ? el : null;
  }
  function render() {
    frame = 0;
    const field = editor();
    const height = vv ? vv.height : w.innerHeight;
    const width = vv ? vv.width : w.innerWidth;
    if (!field) baseline = w.innerHeight;
    // Ignore browser chrome and pinch zoom. WKWebView may resize both viewports.
    if (!field || d.hidden || (vv && vv.scale > 1.05) ||
        Math.max(baseline, w.innerHeight) - height < 100) {
      button.hidden = true;
      return;
    }
    const top = vv ? vv.offsetTop : 0;
    const left = vv ? vv.offsetLeft : 0;
    const rect = field.getBoundingClientRect();
    const x = left + width - 124;
    let y = top + height - 48;
    if (rect.right > x && rect.bottom > y && rect.top < y + 44) y = rect.top - 48;
    button.style.left = Math.round(Math.max(left, x)) + 'px';
    button.style.top = Math.round(Math.max(top, y)) + 'px';
    if (button.hidden) {
      const ru = d.documentElement.lang.startsWith('ru');
      button.setAttribute('aria-label', ru ? 'Скрыть клавиатуру' : 'Klaviaturani yopish');
      label.textContent = ru ? 'Готово' : 'Yopish';
      button.hidden = false;
    }
  }
  function schedule() {
    if (!frame) frame = w.requestAnimationFrame(render);
  }
  function close(event) {
    event.preventDefault();
    event.stopPropagation();
    button.hidden = true;
    editor()?.blur();
  }
  button.addEventListener('pointerdown', event => event.preventDefault());
  button.addEventListener('click', close);
  for (const name of ['focusin', 'focusout', 'visibilitychange', 'scroll']) d.addEventListener(name, schedule, true);
  w.addEventListener('resize', schedule);
  w.addEventListener('orientationchange', () => {
    baseline = 0;
    schedule();
  });
  vv?.addEventListener('resize', schedule);
  vv?.addEventListener('scroll', schedule);
  schedule();
})(window, document);

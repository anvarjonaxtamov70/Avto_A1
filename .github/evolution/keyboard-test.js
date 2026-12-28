// Simulate iOS visual viewport changes, keeping the layout viewport intact.
const viewport = new EventTarget();
Object.assign(viewport, {width: innerWidth, height: innerHeight, scale: 1, offsetTop: 0, offsetLeft: 0});
Object.defineProperty(window, 'visualViewport', {value: viewport});
const frames = [];
window.requestAnimationFrame = fn => frames.push(fn);
function resize(height) {
  viewport.height = height;
  viewport.dispatchEvent(new Event('resize'));
  while (frames.length) frames.shift()();
}
window.onload = () => {
  const button = document.querySelector('#a1KeyDone');
  function check(ok, reason) {
    if (!ok) throw Error(reason);
  }
  for (const kind of ['search','tel','password','number','textarea','editable']) {
    const field = document.createElement(kind === 'editable' ? 'div' : kind === 'textarea' ? kind : 'input');
    if (kind === 'editable') field.contentEditable = 'true';
    else if (kind !== 'textarea') field.type = kind;
    field.style.cssText = 'position:fixed;right:10px;top:330px;width:120px;height:32px';
    document.body.append(field);
    field.focus();
    field.value = '123';
    resize(innerHeight);
    check(button.hidden, 'hardware keyboard');
    resize(380);
    const box = button.getBoundingClientRect();
    check(!button.hidden && box.bottom <= 330 && box.height >= 44, kind);
    check(button.innerText.includes('Yopish'), 'caption');
    resize(innerHeight);
    check(button.hidden, 'system dismissal');
    resize(380);
    button.click();
    check(button.hidden && document.activeElement !== field && field.value === '123', 'dismiss');
    field.remove();
  }
  document.body.dataset.keyboard = 'pass';
};

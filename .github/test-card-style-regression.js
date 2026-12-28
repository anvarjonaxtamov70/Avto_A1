'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const match = html.match(/<script\b[^>]*\bid="card-style-switch"[^>]*>([\s\S]*?)<\/script>/);
assert.ok(match, 'Card style controller must exist');
function boot(cached) {
  const storage = new Map(cached === undefined ? [] : [['avto_card_style', cached]]);
  let callback, renders = 0, writes = [];
  const window = { renderProducts() { renders++; } };
  const db = { ref(key) {
    assert.equal(key, 'settings/ui/cardStyle');
    return { on(event, fn) { assert.equal(event, 'value'); callback = fn; },
      set(value) { writes.push(value); return Promise.resolve(); } };
  }};
  const context = { window, db, document: { getElementById() { return null; } },
    localStorage: { getItem(k) { return storage.get(k); }, setItem(k,v) { storage.set(k,v); } },
    setTimeout() {} };
  vm.runInNewContext(match[1], context);
  assert.equal(typeof callback, 'function');
  return { window, storage, writes, emit(v) { callback({val: () => v}); }, renders: () => renders };
}
(async () => {
  for (const style of ['market','appstore','classic']) {
    const app = boot(style);
    assert.equal(app.window.CardStyle.get(), style);
    for (const next of ['market','appstore','classic']) {
      const before = app.renders();
      const previous = app.window.CardStyle.get();
      app.emit(next);
      assert.equal(app.window.CardStyle.get(), next);
      assert.equal(app.renders(), before + Number(previous !== next));
    }
    app.emit('invalid');
    assert.equal(app.window.CardStyle.get(), 'classic');
    assert.equal(app.storage.get('avto_card_style'), 'classic');
    app.window.CardStyle.set('market');
    await Promise.resolve();
    assert.equal(app.window.CardStyle.get(), 'market');
    assert.deepEqual(app.writes, ['market']);
    app.window.CardStyle.set('invalid');
    assert.deepEqual(app.writes, ['market']);
  }
  assert.equal(boot('invalid').window.CardStyle.get(), 'market');
  assert.equal(boot().window.CardStyle.get(), 'market');
  assert.match(html, /_cardStyle\s*===\s*'appstore'/);
  assert.match(html, /_cardStyle\s*===\s*'market'/);
  assert.match(html, /classic:\s*\{/);
  console.log('Card style regression guards passed');
})().catch(err => { console.error(err); process.exitCode = 1; });

{
  const main = fs.readFileSync(path.join(__dirname,'../frontend/scripts/13-inline.js'),'utf8');
  for(const name of ['selectCarModel','toggleProductTypeFields','updateBrandModels','addSizeField','renderCartItems']){
    assert.equal(main.split('window.'+name+' = ').length-1,1,name);
  }
  const css = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi),m=>m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g,'');
  const names=Array.from(css.matchAll(/@keyframes\s+([\w-]+)/g),m=>m[1]);
  assert.equal(names.length,new Set(names).size,'Shared animation names must be unique');
  const source=main.match(/window\.updateCartBadge = \(\) => \{[\s\S]*?\n\};/)[0];
  const classes=new Set();
  let layouts=0,reduced=false;
  const badge={dataset:{},get offsetWidth(){layouts++;return 10},classList:{
    toggle(k,v){if(v)classes.add(k);else classes.delete(k)},
    add(k){classes.add(k)},remove(k){classes.delete(k)},contains(k){return classes.has(k)}
  }};
  const ctx={window:{matchMedia:()=>({matches:reduced})},cart:{a:1},document:{getElementById:()=>badge}};
  vm.runInNewContext(source,ctx);
  const update=ctx.window.updateCartBadge;
  update();for(let i=0;i<100;i++)update();
  assert.equal(layouts,1);assert.equal(badge.textContent,'1');
  ctx.cart.b=2;update();assert.equal(layouts,2);assert.equal(badge.textContent,'3');
  ctx.cart={};update();assert.equal(classes.size,0);
  reduced=true;ctx.cart.a=1;update();assert.equal(layouts,2);
  assert.ok(classes.has('show')&&!classes.has('pulse'));
  console.log('Unique keyframes, product handlers and cart badge updates passed');
}

if (process.env.GITHUB_ACTIONS === 'true') {
  // Isolated CSS fixture, no application scripts, remote assets or Firebase.
  const os=require('node:os'), {execFileSync}=require('node:child_process');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'a1-motion-'));
  try {
    const page=path.join(tmp,'motion.html');
    const styles=html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'')
      .match(/<style\b[^>]*>[\s\S]*?<\/style>/gi).join('\n');
    fs.writeFileSync(page,`<!doctype html><html data-theme="dark">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-motion'">
      ${styles}<body><div class="bottom-nav"><div class="nav-item"><div class="nav-badge show pulse">2</div></div></div>
      <div id="productModal" style="display:flex">Product</div>
      <div class="ao-anim" style="--ao-ease:ease;--i:1"><div class="ao-card">Order</div><div class="ao-day">Day</div></div>
      <script nonce="motion">
        const result=['.nav-badge','#productModal','.ao-card','.ao-day'].map(sel=>getComputedStyle(document.querySelector(sel)).animationName);
        document.body.dataset.motion=result.join(',');
      </script>`);
    for(const width of [375,430,1280]) for(const reduced of [false,true]){
      const args=['--headless','--disable-gpu','--disable-background-networking','--user-data-dir='+tmp+'/profile','--window-size='+width+',820','--dump-dom'];
      if(reduced)args.push('--force-prefers-reduced-motion');
      const output=execFileSync('google-chrome',[...args,'file://'+page],{timeout:20000,encoding:'utf8',maxBuffer:8000000,stdio:['ignore','pipe','pipe']});
      const actual=(output.match(/<body[^>]* data-motion="([^"]+)"/)||[])[1];
      console.log('Motion fixture',width,reduced,actual);
      if(reduced)assert.equal(actual,'none,none,none,none');
      else assert.equal(actual,'niBadge,slideUpModal,aoIn,aoIn');
    }
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
}

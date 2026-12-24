'use strict';
/* Sky Glass light-only regression & cascade specificity guard.
   No network or Firebase needed. Exits non-zero if CSS leaks to Dark mode
   or if specificity is weaker than index.html body <style> overrides. */
const fs = require('fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const cssPath = 'light-skyglass-preview/avtoa1-light-only.css';
const css = fs.readFileSync(cssPath, 'utf8');
const doc = fs.readFileSync('light-skyglass-preview/index.html', 'utf8');

// The archived design demo stays separate from the retail Mini App.
assert.match(html, /<html lang="uz" data-theme="dark">/);
assert.match(html, /name="color-scheme" content="dark"/);
assert.doesNotMatch(html.replace(/\/\*[\s\S]*?\*\//g, ''), /light-skyglass-preview|p2-theme-btn|p2-theme-ripple|toggleTheme|data-theme=["']light|r\.theme\b|patch\.theme\b/);
const privacy = fs.readFileSync('privacy.html', 'utf8');
assert.match(privacy, /data-theme="dark"/);
assert.doesNotMatch(privacy, /prefers-color-scheme:\s*light|URLSearchParams/);
const vm = require('node:vm');
const phase = fs.readFileSync('frontend/scripts/15-a1-phase2-js.js', 'utf8');
const state = {};
const colors = {};
const app = {};
for (const method of ['setHeaderColor','setBackgroundColor','setBottomBarColor']) app[method] = color => { colors[method] = color; };
const context = {P:state, LS_KEY:'avto_phase2', defaultState:()=>({}), localStorage:{getItem:()=>JSON.stringify({theme:'light',lang:'uz'})}, window:{Telegram:{WebApp:app}}, document:{documentElement:{setAttribute:(key,value)=>{colors[key]=value;}}}};
for (const name of ['loadLocal','applyTheme']) {
  const start = phase.indexOf('function '+name+'() {');
  assert.ok(start >= 0);
  vm.runInNewContext(phase.slice(start,phase.indexOf('\n    }',start)+6)+'\n'+name+'();',context);
}
assert.equal(state.state.theme,'dark');
assert.equal(state.state.lang,'uz');
assert.equal(colors['data-theme'],'dark');
for (const key of Object.keys(app)) assert.equal(colors[key],'#000000');
assert.match(html, /id="main-slider"/, 'Existing managed banner slider must remain');
assert.match(html, /id="home-products"/, 'Original product catalogue must remain');
assert.match(html, /class="bottom-nav"/, 'Original navigation must remain');
assert.match(css, /#2f8fd8/i, 'Approved primary blue missing');
assert.match(css, /#247bc1/i, 'Approved deep blue missing');
assert.match(css, /#5aaeea/i, 'Approved accent blue missing');
assert.match(css, /#eaf6ff/i, 'Approved pale surface blue missing');
assert.match(css, /backdrop-filter\s*:/, 'Glass blur missing');

const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
let cursor = 0, depth = 0, rules = 0;
for (let i = 0; i < clean.length; i++) {
  if (clean[i] === '{') {
    const selector = clean.slice(cursor, i).trim();
    const media = selector.startsWith('@media');
    if (!media) {
      for (const part of selector.split(',')) {
        const sub = part.trim();
        assert.ok(sub.startsWith('html[data-theme="light"][data-theme="light"]'),
          'Unscoped CSS sub-selector would affect Dark mode: ' + sub.slice(0, 100));
      }
    }
    rules++; depth++; cursor = i + 1;
  } else if (clean[i] === '}') {
    depth--;
    assert.ok(depth >= 0, 'Unexpected CSS closing brace');
    cursor = i + 1;
  }
}
assert.equal(depth, 0, 'CSS braces are unbalanced');
assert.ok(rules >= 25, 'Expected Light-only CSS rules are missing');
assert.doesNotMatch(css, /html\[data-theme=["']dark["']\]/, 'CSS must not modify Dark mode');

/* Cascade specificity guards against later <style> blocks in index.html */
for (const required of [
  '.header.hx h1',
  '.search-input-container input.search-box',
  '.cfs-chip.on',
  '.luxury-card.bm-card',
  '.luxury-card.ac-card',
  '.luxury-card.bm-card .btn-add-cart.bm-btn:not(.is-out)',
  '.luxury-card.ac-card .btn-add-cart.ac-add.ac-add.ac-add:not(.is-out):not(.a9-done)',
  '.bottom-nav .nav-item svg.ni-o',
  '.bottom-nav .nav-item.active svg.ni-f',
  '.bottom-nav .nav-indicator',
  '.lite body .bottom-nav.bottom-nav'
]) {
  assert.ok(clean.includes(required), 'Missing high-specificity override for: ' + required);
}

assert.equal((doc.match(/data-slide="/g) || []).length, 3, 'Demo must contain exactly three banner slides');
assert.match(doc, /sky-carousel-dots/, 'Banner pagination is missing');
assert.match(doc, /class="product-grid"/, 'Product grid demo is missing');
assert.match(doc, /class="bottom-nav glass"/, 'Bottom glass navigation demo is missing');

console.log('✅ Sky Glass: Light-only scope, cascade specificity overrides, 3 slides, product cards, glass nav checked (' + rules + ' CSS rules).');

'use strict';
// Guards the approved three-banner Light-only integration, without Firebase/network.
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(p,'utf8');
const html=read('index.html');
const css=read('light-skyglass-preview/approved-banner-live.css');
const img=read('light-skyglass-preview/approved-banner-images.css');
const js=read('light-skyglass-preview/approved-banner-live.js');
const n=(s,needle)=>s.split(needle).length-1;

assert.equal(n(html,'id="a1-sky-light-carousel"'),0,'No Light carousel in retail');
assert.equal(n(html,'id="a1-legacy-home-slider"'),1,'Original admin slider remains mounted');
assert.equal(n(html,'id="main-slider"'),1,'Original Firebase slider ID not changed');
assert.ok(html.includes('window.AvtoBanners = AvtoBanners'),'Admin banner service remains');
assert.ok(html.includes('function renderSlider()'),'Existing DB renderer remains');
assert.equal(n(html,'class="sky-slide"'),0,'No duplicate banner slides');
assert.ok(!html.includes('light-skyglass-preview/'),'No legacy theme requests');
// Keep verifying the archived artwork separately.
const parts=[...img.matchAll(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/g)];
assert.equal(parts.length,3,'Three embedded approved banner images');
for(const [i,m] of parts.entries()){
  const b=Buffer.from(m[1],'base64');
  assert.ok(b.length>10000,'Approved banner image #'+(i+1)+' unexpectedly small');
  assert.equal(b.toString('ascii',0,4),'RIFF','Not WebP RIFF');
  assert.equal(b.toString('ascii',8,12),'WEBP','Not WebP format');
}
assert.match(css,/#a1-legacy-home-slider\{display:none!important\}/,'Legacy slider Light override');
assert.ok(!css.includes('data-theme="dark"'),'Dark stylesheet must not be touched');
assert.ok(css.includes('#a1-sky-light-carousel{display:none}'),'New layer hidden by default');
assert.ok(!css.includes('.slider-container{display:none!important}'),'No global slider hiding');
assert.ok(js.includes('document.getElementById(\'a1-legacy-home-slider\')'),'Observe correct old slider');
assert.ok(js.includes('window.showCatalog')&&js.includes('window._homeToggle')&&js.includes("window.openModal('contactModal')"),'Buttons call existing actions');
assert.ok(js.includes("chip.classList.contains('on')"),'Promo action cannot accidentally deactivate active filter');
const executable=js.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
assert.ok(!/\bfirebase\b|\brtdb\b|\.ref\s*\(|\.set\s*\(|\.update\s*\(/i.test(executable),'Carousel code must not write to backend');
console.log('✅ Archived demo isolated from retail slider: PASS');

// Exercise the production slider with deterministic images and gestures.
{
 const vm=require('node:vm');
 const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
 const events=()=>{const map={};return {
   addEventListener(k,fn){(map[k]??=new Set()).add(fn)},
   removeEventListener(k,fn){map[k]?.delete(fn)},
   emit(k){map[k]?.forEach(f=>f())},count(k){return map[k]?.size||0}
 }};
 const el=()=>({...events(),attrs:{},style:{},children:[],classList:{toggle(){},contains(){return false}},querySelector(){return null},
   setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
   hasAttribute(k){return k in this.attrs},getAttribute(k){return this.attrs[k]??null},
   appendChild(node){this.children.push(node)},replaceChildren(...nodes){this.children=nodes},
   querySelectorAll(){return this.children},scrollTo({left,behavior}){this.lastBehavior=behavior;this.scrollLeft=left;this.emit('scroll')}
 });
 const win=events(),sl=el(),box=el(),bar=el(),photos=[],timers=new Map();
 let seq=0;
 function fire(ms){for(const [id,t] of [...timers])if(t.ms===ms&&timers.delete(id))t.cb()}
 const doc={...events(),readyState:'complete',hidden:false,createElement(tag){const im=el();if(tag==='img')photos.push(im);return im},
 getElementById:id=>({'main-slider':sl,'main-slider-dots':bar})[id]};
 const ctx={window:win,document:doc,$:doc.getElementById,displayUrl:u=>'cdn/'+u,
 setTimeout(cb,ms){timers.set(++seq,{cb,ms});return seq},clearTimeout:id=>timers.delete(id),
 activeModal:null,searchActive:false,DEFAULTS:[],S:{loaded:true,rows:[]},_sliderSig:null};
 const rows=(...ids)=>ids.map(img=>({img,alt:img}));
 const ready=im=>{im.complete=true;im.naturalWidth=1200;im.onload?.()};
 sl.parentNode=box;sl.clientWidth=360;sl.scrollLeft=0;box.style.display='none';
 const home=el();home.setAttribute('src','A');ready(home);sl.children=[home];
 const motion={...events(),matches:false};
 win.matchMedia=()=>motion;
 win.__a1Booted=true;
 vm.createContext(ctx);
 vm.runInContext(section('(function installHomeAutoplay','// Keep the initial partner'),ctx);
 vm.runInContext(read('frontend/scripts/18-inline.js'),ctx);
 vm.runInContext(section('function sigOf(list)','window.updatePartnerBadge = function ()'),ctx);
 ctx.S.rows=rows('A','B');ctx.renderSlider();
 assert.equal(sl.children[0],home);assert.equal(box.style.display,'none');
 ready(sl.children[1]);box.style.display='block';
 for(let i=0;i<5;i++)win.refreshHomeSliderDots();
 assert.equal(sl.count('scroll'),2);assert.equal(win.count('resize'),2);
 const activeDot=bar.children[bar.children.length-2];
 let writes=0;
 const setAttr=activeDot.setAttribute.bind(activeDot);
 activeDot.setAttribute=(k,v)=>{writes++;setAttr(k,v)};
 for(let i=0;i<60;i++){sl.scrollLeft=i;sl.emit('scroll')}
 assert.equal(writes,0,'No repeated ARIA writes within a slide');
 sl.scrollLeft=-220;sl.emit('scroll');
 assert.equal(activeDot.attrs['aria-current'],'true','Clamp iOS overscroll');
 sl.scrollLeft=0;win.emit('pagehide');sl.emit('scroll');fire(7000);
 assert.equal(sl.scrollLeft,0,'Hidden pages must not restart autoplay');
 win.emit('pageshow');
 const pending=()=>Array.from(timers.values()).filter(t=>t.ms===7000).length;
 assert.equal(pending(),1);
 motion.matches=true;motion.emit('change');assert.equal(pending(),0);
 motion.matches=false;motion.emit('change');assert.equal(pending(),1);
 doc.hidden=true;doc.emit('visibilitychange');assert.equal(pending(),0);
 doc.hidden=false;doc.emit('visibilitychange');assert.equal(pending(),1);
 sl.emit('pointerdown');fire(7000);assert.equal(sl.scrollLeft,0);
 win.emit('pointerup');fire(3500);assert.equal(sl.scrollLeft,0);fire(7000);assert.equal(sl.scrollLeft,360);
 fire(7000);assert.equal(sl.scrollLeft,0);
 assert.equal(sl.lastBehavior,'smooth','Autoplay must rewind smoothly from the last banner');
 fire(7000);assert.equal(sl.scrollLeft,360);
 sl.clientWidth=400;win.emit('resize');assert.equal(sl.scrollLeft,400);
 const second=sl.children[1];
 ctx.S.rows=rows('B','C');ctx.renderSlider();assert.equal(sl.children[0],second);assert.equal(sl.scrollLeft,0);
 ctx.S.rows=rows('old');ctx.renderSlider();const late=photos.at(-1),callback=late.onload;
 ctx.S.rows=rows('new');ctx.renderSlider();const fresh=photos.at(-1);
 assert.equal(sl.children[0],second,'preserve painted slide until replacement loads');
 ready(fresh);ready(late);callback();assert.equal(sl.children[0],fresh);
 ctx.S.rows=rows('disabled');ctx.S.rows[0].active=false;ctx.renderSlider();
 assert.equal(sl.children.length,0);assert.equal(pending(),0);assert.ok(box.hasAttribute('data-empty'));
 assert.match(html,/#a1-legacy-home-slider\s*\{[^}]*aspect-ratio:\s*1\.618/);
 assert.match(html,/#main-slider > img\s*\{[^}]*height:\s*100% !important/);
 console.log('Dark slider geometry, gestures, listener cleanup, ordering and stale images: PASS');
}
const retail=html.slice(html.indexOf('id="main-slider"'),html.indexOf('class="search-input-container"',html.indexOf('id="main-slider"')));
assert.equal(n(retail,'class="bm-slide '),4);
assert.equal(n(retail,'data-bm="catalog"'),2);
assert.equal(n(retail,'data-bm="contact"'),2);
assert.doesNotMatch(retail,/14\s*kun/i);
for(let i=1;i<=4;i++) assert.doesNotMatch(read('banners/banner'+i+'.svg'),/14\s*kun/i);

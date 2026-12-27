'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const cut=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let c={window:{},wishlist:[],icon:()=>'',escHtml:esc,_thumb:v=>v};
vm.createContext(c);vm.runInContext(cut('function cardHTML(p) {','function openProduct('),c);
for(const style of ['market','appstore','classic']){
  c.window.__cardStyle=style;
  const m=c.cardHTML({id:1,name:'<img onerror=x> · <b>bad</b>',img:'x" onerror="evil()',price:100,stock:1});
  assert.ok(m.includes('&lt;img'));assert.ok(m.includes('&lt;b&gt;'));assert.ok(!m.includes('onerror="evil()'));assert.ok(m.includes('data-pid="1"'));
  assert.equal(c.cardHTML({id:'1);evil();//',name:'x',price:1,stock:1}), '');
  const missing=c.cardHTML({id:2,name:'part',img:'',images:{0:'https://i.ibb.co/a.jpg',2:'https://i.ibb.co/b.jpg'},price:100,stock:1});
  assert.ok(missing.includes('src="https://i.ibb.co/a.jpg"'));
  assert.ok(missing.includes('data-img-alternatives="[&quot;https://i.ibb.co/b.jpg&quot;]"'));
}
let queue=[],append=0,hidden=false,loaderHidden=true;
const mm={classList:{contains:()=>false}},loader={classList:{add(){loaderHidden=true},remove(){loaderHidden=false}}};
const p={window:{__a1GridVer:1,requestAnimationFrame:f=>f()},document:{getElementById:id=>id==='main-menu'?mm:loader},displayDB:Array(40).fill({}),limitCount:12,_isLoadingMore:false,activeModal:null,searchActive:false,_isNearListBottom:()=>true,setTimeout:f=>queue.push(f),loadMoreProducts:()=>append++};
vm.createContext(p);vm.runInContext(cut('    function _maybeLoadMoreOnScroll()','    (function attachInfiniteScroll()'),p);
p._maybeLoadMoreOnScroll();p._maybeLoadMoreOnScroll();assert.equal(queue.length,1);assert.equal(p.limitCount,12);
p.window.__a1GridVer++;queue.shift()();assert.equal(append,0);assert.equal(loaderHidden,true);assert.equal(p._isLoadingMore,false);
p._maybeLoadMoreOnScroll();queue.shift()();assert.equal(append,1);assert.equal(p.limitCount,24);
p._maybeLoadMoreOnScroll();p.activeModal='cart';queue.shift()();assert.equal(append,1);assert.equal(p.limitCount,24);
const events={},wevents={};let started=0,stopped=0,checks=0;
const f={window:{addEventListener:(n,fn)=>wevents[n]=fn,applyFlashState:()=>{checks++;return false}},document:{hidden:false,readyState:'complete',querySelectorAll:()=>[],addEventListener:(n,fn)=>events[n]=fn},setInterval:()=>++started,clearInterval:()=>stopped++};
vm.createContext(f);vm.runInContext(cut('(function flashTicker(){','window.generateProductId'),f);
assert.equal(started,1);assert.equal(checks,1);wevents.pageshow();assert.equal(started,1);
f.document.hidden=true;events.visibilitychange();assert.equal(stopped,1);
f.document.hidden=false;events.visibilitychange();assert.equal(started,2);assert.equal(checks,2);
wevents.pagehide();assert.equal(stopped,2);
const cart={window:{productsDB:[{id:1,price:100},{id:2,price:200}]},cart:{'1||Universal':2,'2||92_dot_5':3}};
vm.createContext(cart);vm.runInContext(cut('    function lineOf(fullId, pdb, index)','    window.renderCartItems = function ()'),cart);
assert.equal(cart.grossTotal(),800);assert.equal(cart.cartLines()[1].opt,'92.5');
assert.match(html,/data-cart-id="[^"]*' \+ sid \+ '" onclick="chg\(this\.dataset\.cartId,-1\)"/);
assert.match(html,/observed\.delete\(img\); visible\.delete\(img\)/);
console.log('Catalog card XSS (3 styles), stale pagination, flash timer and indexed cart: OK');

// Animation lifecycle: old frames cannot overwrite new prices; detached cards are released.
{
 const callbacks=new Map(),canceled=[],watched=new Set(),timers=[];let seq=0, nodes=[];
 const el={isConnected:true,innerText:'100',textContent:'100'};
 const win={requestAnimationFrame:fn=>{callbacks.set(++seq,fn);return seq},cancelAnimationFrame:id=>{canceled.push(id);callbacks.delete(id)}};
 class IO{constructor(fn){this.fn=fn;IO.last=this} observe(e){watched.add(e)} unobserve(e){watched.delete(e)}}
 const card=()=>{const cls=new Set();return {isConnected:true,classList:{contains:x=>cls.has(x),add:x=>cls.add(x)}}};
 const ctx={window:win,document:{getElementById:()=>el,querySelectorAll:()=>nodes,documentElement:{classList:{contains:()=>false}}},IntersectionObserver:IO,setTimeout:fn=>timers.push(fn)};
 vm.createContext(ctx);vm.runInContext(cut('const priceAnimationFrames =','/* ====================================================================\n   🌊 KARTA PARALLAX'),ctx);
 win.animatePrice('price',200);const stale=callbacks.get(1);win.animatePrice('price',300);assert.deepEqual(canceled,[1]);stale(10);assert.equal(el.textContent,'100');
 callbacks.get(2)(0);callbacks.get(3)(800);assert.equal(el.textContent,"300 so'm");
 const first=card(),second=card();nodes=[first,second];ctx.initReveal();assert.equal(watched.size,2);first.isConnected=false;nodes=[second];ctx.initReveal();assert.equal(watched.size,1);IO.last.fn([{target:second,isIntersecting:true}],IO.last);assert.equal(watched.size,0);assert.ok(second.classList.contains('active'));
}
console.log('Motion lifecycle: latest price wins and detached reveal targets released');

// Classification should preserve group priority and avoid repeat predicates.
{
  let stockReads=0,promoReads=0;
  const products=Array.from({length:10000},(_,i)=>({id:i+1,get stock(){stockReads++;return i%5?1:0},get oldPrice(){promoReads++;return i%3?0:200},price:100}));
  // Bound the extraction by function names, not parameter lists or return expressions.
  const source=cut('    function _shuffle(', '    function toggleChip(');
  assert.ok(source.includes('function _sortDisplayDB('));
  const ctx={};vm.createContext(ctx);vm.runInContext(source,ctx);
  const sorted=ctx._sortDisplayDB(products);
  assert.equal(sorted.length,10000);assert.equal(new Set(sorted.map(p=>p.id)).size,10000);
  assert.equal(stockReads,10000);assert.ok(promoReads<=16000);
  const original=[1,2,3];const shuffled=ctx._shuffle(original);assert.notEqual(shuffled,original);assert.deepEqual(original,[1,2,3]);assert.deepEqual(Array.from(shuffled).sort(),original);
  const owned=[1,2,3];assert.equal(ctx._shuffle(owned,true),owned);
  assert.equal(ctx._sortDisplayDB([{id:1,product_type:'razmerli',sizes:[null,{stock:1}]}]).length,1);
  const rank=p=>p.stock<=0?2:p.oldPrice>p.price?0:1;
  for(let i=1;i<sorted.length;i++)assert.ok(rank(sorted[i-1])<=rank(sorted[i]));
}
// Similar results stop after six eligible matches rather than scanning the tail.
{
 const source=cut('    let sP = [];\n    for (const candidate of productsDB)','    if(sP.length > 0)');
 let reads=0;const productsDB=Array.from({length:10000},(_,i)=>({get id(){reads++;return i+1},category:'gazel',is_draft:i===1}));
 const ctx={productsDB,pC:'gazel',safeId:1,catalogRenderId:Number};vm.createContext(ctx);
 const result=vm.runInContext(source+';sP.map(p=>p.id)',ctx);
 assert.deepEqual(Array.from(result),[3,4,5,6,7,8]);assert.ok(reads<=14);
}
console.log('Catalog single-pass grouping and bounded similar products: OK');

{
 const ctx={window:{TG_PROXY:'https://worker.invalid',_brandPlaceholder:()=> 'placeholder'},URL};
 vm.createContext(ctx);vm.runInContext(cut('    function _thumb(url, w)','    window._imgFallback = _imgFallback;')+'\nwindow._imgFallback = _imgFallback;',ctx);
 const attrs=new Map([['data-full','https://i.ibb.co/a.jpg'],['data-img-alternatives',JSON.stringify(['https://i.ibb.co/b.jpg','https://i.ibb.co/c.jpg'])]]);
 const img={src:'https://images.weserv.nl/?url=broken',getAttribute:k=>attrs.get(k)||null,setAttribute:(k,v)=>attrs.set(k,v),onerror:()=>{}};
 for(const file of ['a.jpg','b.jpg','c.jpg']) {ctx.window._imgFallback(img);assert.equal(img.src,'https://worker.invalid/img?u='+encodeURIComponent('https://i.ibb.co/'+file));}
 ctx.window._imgFallback(img);assert.equal(img.src,'placeholder');assert.equal(img.onerror,null);
}
console.log('Product photo alternatives and bounded fallback: OK');

// A hanging fifth thumbnail must not wait for the browser's long network timeout.
// Simulate time and visibility, not wall-clock sleeps or live CDN traffic.
{
 const timers=new Map(),observed=new Set(),probes=[];let seq=0,now=0;
 function advance(ms){const until=now+ms;while(true){let next=[...timers].filter(([,v])=>v.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn()}now=until;}
 class IO{constructor(cb){this.cb=cb;IO.last=this}observe(img){observed.add(img)}unobserve(img){observed.delete(img)}}
 class Probe{constructor(){probes.push(this);this.naturalWidth=0;}removeAttribute(){this.src='';}}
 const events={};
 const on=(name,cb)=>events[name]=cb;
 const ctx={document:{hidden:false,addEventListener:on},window:{addEventListener:on,TG_PROXY:'https://worker.invalid'},URL,IntersectionObserver:IO,Image:Probe,setTimeout:(fn,ms)=>{timers.set(++seq,{fn,at:now+ms});return seq},clearTimeout:id=>timers.delete(id)};
 vm.createContext(ctx);vm.runInContext(cut('    function _thumb(url, w)','    // 🔐 FIREBASE AUTH'),ctx);
 function card(i){
   const listeners={};const full='https://i.ibb.co/photo'+i+'.jpg';
   return {src:'https://images.weserv.nl/?url=photo'+i,full,complete:false,naturalWidth:0,isConnected:true,loading:'lazy',getAttribute:k=>k==='data-full'?full:null,addEventListener:(k,fn)=>listeners[k]=fn,removeEventListener:(k,fn)=>{if(listeners[k]===fn)delete listeners[k]},emit:k=>listeners[k]?.()};
 }
 const cards=Array.from({length:8},(_,i)=>card(i+1));
 const root={querySelectorAll:()=>cards};
 ctx.window._a1WatchCardImages(root);ctx.window._a1WatchCardImages(root);
 assert.equal(observed.size,8);
 IO.last.cb(cards.slice(0,6).map(target=>({target,isIntersecting:true})));
 for(const i of [0,1,2,3,5]){cards[i].complete=true;cards[i].naturalWidth=120;cards[i].emit('load');}
 advance(1499);assert.equal(probes.length,0);
 advance(1);assert.equal(probes.length,1);assert.equal(cards[4].loading,'eager');assert.equal(cards[4].fetchPriority,'high');assert.equal(cards[6].loading,'lazy');
 assert.equal(cards[4].src,'https://images.weserv.nl/?url=photo5');
 const backup='https://worker.invalid/img?u='+encodeURIComponent(cards[4].full);
 assert.equal(probes[0].src,backup);
 probes[0].naturalWidth=120;probes[0].onload();
 assert.equal(cards[4].src,backup);assert.equal(timers.size,0);
 // Failed hedge preserves original; primary success cancels an outstanding hedge.
 IO.last.cb([{target:cards[6],isIntersecting:true},{target:cards[7],isIntersecting:true}]);advance(1500);
 assert.equal(probes.length,3);
 probes[1].onerror();assert.equal(cards[6].src,'https://images.weserv.nl/?url=photo7');
 cards[7].complete=true;cards[7].naturalWidth=120;cards[7].emit('load');
 assert.equal(probes[2].src,'');assert.equal(timers.size,0);
 ctx.window._a1WatchCardImages(root);assert.equal(observed.size,0,'failed hedge is not restarted on re-render scan');
 // Probe timeout and detached element cleanup leave no timers or observers.
 const later=Array.from({length:4},(_,i)=>card(i+9));
 ctx.window._a1WatchCardImages({querySelectorAll:()=>later});
 IO.last.cb(later.map(target=>({target,isIntersecting:true})));advance(1500);
 assert.equal(probes.length,6,'at most three simultaneous probes');
 advance(28000);assert.equal(probes.length,7,'queued fourth probe starts only after a slot is free');
 assert.equal(later[0].src,'https://images.weserv.nl/?url=photo9','timed-out hedge preserves original');
 later.forEach(img=>img.isConnected=false);
 ctx.window._a1WatchCardImages({querySelectorAll:()=>[]});
 assert.equal(timers.size,0);assert.equal(observed.size,0);
 const zoom=card(15), panel={querySelectorAll:()=>[zoom]};
 const show=()=>{ctx.window._a1WatchCardImages(panel);IO.last.cb([{target:zoom,isIntersecting:true}])};
 show();advance(1500);
 const probe=probes.at(-1),late=probe.onload;
 ctx.document.hidden=true;events.visibilitychange();assert.equal(probe.src,'');
 assert.equal(timers.size,0);advance(30000);assert.equal(probes.at(-1),probe);
 ctx.document.hidden=false;events.visibilitychange();events.pageshow();assert.equal(timers.size,1);
 advance(1500);assert.notEqual(probes.at(-1),probe);
 ctx.window._a1UnwatchImage(zoom);assert.equal(observed.size,0);assert.equal(timers.size,0);
 zoom.src='https://example.org/new-thumbnail.jpg';show();advance(1500);
 assert.equal(observed.size,1);late();assert.equal(observed.size,1);
 events.pagehide();assert.equal(timers.size,0);events.pageshow();advance(1500);
 assert.equal(probes.at(-1).src,'https://worker.invalid/img?u='+encodeURIComponent(zoom.full));
 ctx.window._a1UnwatchImage(zoom);assert.equal(timers.size,0);
}
console.log('Visible stalled fifth card, bounded hedged recovery and cleanup: OK');

// Scroll bursts should queue a single frame, even when both scroll roots report events.
{
 const frames=[],listeners={};let checks=0;
 const ctx={window:{addEventListener:(k,cb)=>listeners.win=cb, requestAnimationFrame:f=>frames.push(f)},
 document:{querySelector:()=>({addEventListener:(k,cb)=>listeners.sc=cb})},_isLoadingMore:false,
 activeModal:null,searchActive:false,limitCount:12,displayDB:Array(24),_maybeLoadMoreOnScroll:()=>checks++};
 vm.createContext(ctx);
 vm.runInContext(cut('(function attachInfiniteScroll()', 'function loadMoreProducts('),ctx);
 for(let i=0;i<120;i++){listeners.sc();listeners.win()}
 assert.equal(frames.length,1);frames.shift()();assert.equal(checks,1);
 ctx.limitCount=24;listeners.sc();assert.equal(frames.length,0);
 ctx.limitCount=12;ctx.activeModal='productModal';listeners.sc();assert.equal(frames.length,0);
}
{
 const classes=new Set(), watched=new Set(),events={},timers=new Set();
 let observer, nodes=[];
 const target=()=>{const c=new Set();return {isConnected:true,classList:{toggle:(k,b)=>b?c.add(k):c.delete(k),contains:k=>c.has(k)}}};
 class IO{constructor(cb){observer=cb}observe(el){watched.add(el)}unobserve(el){watched.delete(el)}}
 const listen=(k,cb)=>events[k]=cb;
 const ctx={window:{addEventListener:listen},document:{body:{classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}},addEventListener:listen,querySelectorAll:()=>nodes},
 IntersectionObserver:IO,setTimeout:f=>{timers.add(f);return f},clearTimeout:f=>timers.delete(f)};
 vm.createContext(ctx);vm.runInContext(cut('(function scrollPerf()', '</script>'),ctx);
 const card=target();nodes=[card];ctx.window._a1WatchEffects();ctx.window._a1WatchEffects();
 assert.equal(watched.size,1);observer([{target:card,isIntersecting:true}]);assert.ok(card.classList.contains('a1-live-fx'));
 observer([{target:card,isIntersecting:false}]);assert.ok(!card.classList.contains('a1-live-fx'));
 events.scroll({target:{id:'main-slider'}});assert.equal(timers.size,0);
 for(let i=0;i<60;i++)events.scroll({target:{}});
 assert.equal(timers.size,1);assert.ok(classes.has('is-scrolling'));events.pagehide();assert.equal(classes.size,0);assert.equal(timers.size,0);
 card.isConnected=false;nodes=[];ctx.window._a1WatchEffects();assert.equal(watched.size,0);
}
console.log('Scroll coalescing, offscreen motion and pagehide: OK');
assert.match(html,/@keyframes cardFadeIn\s*\{/,'comparison bar keeps its entry animation');
assert.doesNotMatch(html,/\.items-grid\s*>\s*\.luxury-card\s*\{\s*animation:\s*cardFadeIn/);

{
 const slider={scrollLeft:-220,clientWidth:300,querySelectorAll:()=>Array(3)};
 const counter={dataset:{},classList:{toggle(){}}};
 let writes=0;
 const dots=[0,1,2].map(()=>({classList:{contains(){return this.on},toggle(k,on){this.on=on;writes++}},
   getAttribute(){return this.current},setAttribute(k,v){this.current=v;writes++}}));
 const ctx={$:()=>slider,M:{querySelector:()=>counter,querySelectorAll:()=>dots},
   document:{getElementById:k=>k==='pm-slider-wrapper'?slider:{children:dots}}};
 vm.runInNewContext(cut('    function activeIdx() {','    function desc() {').split('\n    function ')[0]+
   '\n'+cut('    function updateSliderDots() {','window.searchProducts ='),ctx);
 ctx.activeIdx();assert.equal(counter.textContent,'1 / 3');
 const first=writes;
 for(let i=0;i<60;i++){slider.scrollLeft=i;ctx.activeIdx();ctx.updateSliderDots()}
 assert.equal(writes,first);
 slider.scrollLeft=920;ctx.updateSliderDots();ctx.activeIdx();
 assert.equal(counter.textContent,'3 / 3');assert.equal(dots[2].current,'true');
 slider.clientWidth=0;ctx.updateSliderDots();
 console.log('Gallery bounds and unchanged-frame DOM checks passed');
}

{
 const network={saveData:false,effectiveType:'4g'};
 const ctx={URL,window:{devicePixelRatio:3,navigator:{connection:network}}};
 vm.runInNewContext(cut('    function _thumb(url, w)','    window._thumb = _thumb;'),ctx);
 const thumb=(w)=>new URL(ctx._thumb('https://example.com/p.png',w)).searchParams;
 assert.equal(thumb(240).get('w'),'480');
 assert.equal(thumb(480).get('w'),'960');
 assert.equal(thumb(1e9).get('w'),'2400');
 assert.equal(thumb(-5).get('w'),'800');
 assert.equal(thumb(240).get('output'),'webp');
 network.saveData=true;assert.equal(thumb(240).get('w'),'173');assert.equal(thumb(240).get('q'),'72');
 network.saveData=false;network.effectiveType='slow-2g';assert.equal(thumb(480).get('w'),'346');
 assert.equal(ctx._thumb('blob:gallery',100),'blob:gallery');
}
{
 let nx={src:'a',type:'image'},low=false,paused=false,weak=false;
 const S={gen:1,open:true},PRE={img:Object.create(null)},D={},queue=new Map();
 const load=()=>{for(const [id,fn] of [...queue]){queue.delete(id);fn()}};
 const ctx={S,PRE,D,lowData:()=>low,tierLow:()=>weak,peekNext:()=>nx,wantPause:()=>paused,
   setTimeout(fn){queue.set(fn,fn);return fn},clearTimeout(fn){queue.delete(fn)},
   newVideo:()=>({load(){this.loaded=true}}),mediaUrl:it=>it.src,
   releaseEl(v){v.released=true},Image:class{removeAttribute(){this.src=''}}};
 const stories=html.slice(html.indexOf('<script id="a1-stories-26-js">'));
 vm.runInNewContext(stories.slice(stories.indexOf('function dropPreVideo'),stories.indexOf('function failed(card'))+
   stories.slice(stories.indexOf('function dropSpeculation()'),stories.indexOf('function next()',stories.indexOf('function dropSpeculation()'))),ctx);
 const request=()=>ctx.preloadAfter({type:'image'},1);
 request();assert.equal(queue.size,0);S.ready=true;S.afterReady();load();
 const img=PRE.img.a;assert.equal(img.fetchPriority,'low');
 nx={src:'v',type:'video'};request();assert.equal(img.src,'');load();
 const video=PRE.v;assert.ok(video.loaded);assert.equal(video.preload,'metadata');
 ctx.dropSpeculation();assert.ok(video.released);assert.equal(PRE.v,null);
 for(const key of ['closing','hidden','vWaiting']){S[key]=true;request();load();assert.equal(PRE.v,null);S[key]=false}
 request();D.hidden=true;load();assert.equal(PRE.v,null);D.hidden=false;
 request();S.gen++;load();assert.equal(PRE.v,null);S.gen--;
 request();low=true;load();assert.equal(PRE.v,null);low=false;
 paused=true;request();load();assert.equal(PRE.v,null);paused=false;
 weak=true;request();load();assert.equal(PRE.v,null);weak=false;
 request();ctx.dropSpeculation();assert.equal(queue.size,0);
 nx={src:'b',type:'image'};low=true;request();load();assert.deepEqual(Object.keys(PRE.img),[]);
 const fn=stories.match(/var fin = function \(\) \{ if \(slot !== old[^\n]+/)[0];
 const old={firstChild:{},classList:{remove(){}}},card={slots:[old,{}],on:1};let cleared=0;
 const finish=vm.runInNewContext(fn+';fin',{old,slot:card.slots[1],card,oldMedia:old.firstChild,clearSlot(){cleared++}});
 old.firstChild={};finish();assert.equal(cleared,0,'rapid swipe cannot clear a reused slot');
}
console.log('Adaptive thumbnail sizing, bounded story preloads and stale transition guards passed');

(async function verifyVideoQueue(){
 const S=html.slice(html.indexOf('<script id="a1-stories-26-js">'));
 const MGR={probing:{},fs:{}},calls=[];
 const ctx={MGR,amAdmin:()=>true,lowData:()=>false,D:{hidden:false},mediaUrl:x=>x.sid,
   AbortController,setTimeout,clearTimeout,trimMap:()=>({}),lsSet(){},schedule(){},paintManager(){},
   fetch:(url,opts)=>new Promise(resolve=>calls.push({url,resolve,opts}))};
 vm.runInNewContext(S.slice(S.indexOf('var probeQueue ='),S.indexOf('function uploadHeaders()')),ctx);
 const tick=()=>new Promise(r=>setImmediate(r));
 for(const sid of ['A','A','B','C','D','E'])ctx.probe({sid});
 await tick();assert.equal(calls.length,2);
 let reads=0;
 function reply(i,type,len){
   calls[i].resolve({ok:true,status:len>65536?200:206,headers:{get:k=>k==='content-length'?String(len):null},
      arrayBuffer(){reads++;return Uint8Array.from([0,0,0,8,...Buffer.from(type)]).buffer}});
 }
 reply(0,'mdat',8);reply(1,'moov',999999);
 await tick();assert.equal(reads,1);assert.equal(calls.length,4);
 assert.ok(calls[1].opts.signal.aborted);assert.equal(MGR.fs.A,'slow');assert.equal(MGR.fs.B,undefined);
 ctx.D.hidden=true;reply(2,'moov',8);reply(3,'free',8);await tick();
 assert.equal(calls.length,4);assert.equal(MGR.fs.C,'ok');assert.equal(MGR.fs.D,undefined);
 assert.equal(Object.keys(MGR.probing).length,0);
 console.log('Admin video header queue, oversized response and unknown MP4 checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});

'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const block=id=>{const m=html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));assert.ok(m,id);return m[1]};
const cut=(s,a,b)=>{let i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const tick=()=>new Promise(r=>setImmediate(r));
async function main(){
  let user='A',calls=0,resolve;
  const ctx={uid:()=>user,DB:()=>({ref:()=>({once:()=>{calls++;return new Promise(r=>{resolve=r})}})})};
  vm.createContext(ctx);vm.runInContext(cut(block('a1-reviews-v2-js'),'    var cache = Object.create(null)','    /* ---------------- yulduz tanlagich'),ctx);
  const a=ctx.fetchReviews('p'),b=ctx.fetchReviews('p',true);
  await tick();assert.equal(calls,1);
  user='B';const c=ctx.fetchReviews('p');
  resolve({val:()=>({A:{rating:5,text:'A'},B:{rating:4,text:'B'}})});
  assert.equal((await a).mine.text,'A');assert.equal((await b).mine.text,'A');assert.equal((await c).mine.text,'B');
  assert.equal((await ctx.fetchReviews('p')).mine.text,'B');assert.equal(calls,1);
  user='';assert.equal((await ctx.fetchReviews('p')).mine,null);
  ctx.invalidateReviews('p');const fresh=ctx.fetchReviews('p');await tick();assert.equal(calls,2);resolve({val:()=>({B:{rating:3}})});await fresh;

  let uid='A',applied=[],remembered=[],refs=[];
  const avatar={uid:()=>uid,realUser:()=>!!uid,cacheKey:()=>uid,localStorage:{getItem:()=>null},apply:v=>applied.push(v),remember:v=>remembered.push(v),window:{},DB:()=>({ref:path=>{const ref={path,offCount:0,on(evt,cb,err){this.cb=cb;this.err=err},off(){this.offCount++}};refs.push(ref);return ref}})};
  vm.createContext(avatar);vm.runInContext(cut(block('a1-ios26-avatar5-js'),"    var attached = '', avatarRef","    // ── Action sheet"),avatar);
  avatar.listen();avatar.listen();assert.equal(refs.length,1);
  uid='B';avatar.listen();assert.equal(refs[0].offCount,1);assert.equal(refs.length,2);
  refs[0].cb({val:()=> 'https://old'});assert.equal(remembered.length,0);
  refs[1].cb({val:()=> 'https://new'});assert.deepEqual(remembered,['https://new']);
  refs[0].err();assert.equal(refs[1].offCount,0);
  uid='';avatar.listen();assert.equal(refs[1].offCount,1);assert.equal(applied.at(-1),'');
  assert.match(block('a1-boot-gate'),/bootObserver\.disconnect\(\)/);
  assert.match(block('a1-ios26-admin6-js'),/ref !== query \|\| !admin\(\)/);
  assert.match(block('a1-reviews-v2-js'),/if \(S !== session \|\| uid\(\) !== owner\) return/);
  console.log('Review cache coalescing, account isolation and avatar listener lifecycle: OK');
}
main().catch(e=>{console.error(e);process.exitCode=1});

// The deployed cache must not revive stale, malformed or oversized catalogs.
{
 const src=fs.readFileSync('frontend/scripts/05-inline.js','utf8');
 assert.ok(html.includes(src.trim()),'deployed catalog cache matches source');
 let raw=null,serialized=0,now=100000000,storageWrites=0;
 const ctx={window:{},Date:{now:()=>now},localStorage:{getItem:()=>raw,setItem:(k,v)=>{raw=v;storageWrites++},removeItem:()=>{raw=null}}};
 vm.createContext(ctx);vm.runInContext(src,ctx);const cache=ctx.window._catalogCache;
 assert.ok(cache.write([{id:1,name:'A'}]));assert.equal(cache.read()[0].id,1);
 assert.equal(storageWrites,1);
 assert.ok(cache.write([{id:1,name:'A'}]));assert.equal(storageWrites,1);
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,2);
 assert.equal(cache.read()[0].name,'B');
 now+=3600000;
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,3);
 assert.equal(JSON.parse(raw).at,now);
 now=100000000;
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,4);
 assert.equal(JSON.parse(raw).at,now);
 assert.equal(cache.write([]),false);assert.equal(raw,null);
 raw=JSON.stringify({at:100000001,items:[{id:1}]});assert.equal(cache.read(),null);assert.equal(raw,null);
 raw='{broken';assert.equal(cache.read(),null);assert.equal(raw,null);
 raw=JSON.stringify({at:100000000,items:[null]});assert.equal(cache.read(),null);
 cache.write([{id:1}]);assert.equal(cache.write([{name:'x'.repeat(950000)},{toJSON(){serialized++;return {id:2}}}]),false);
 assert.equal(serialized,0);assert.equal(raw,null);
 assert.ok(cache.write([{id:2}]));ctx.localStorage.setItem=()=>{throw Error('quota')};assert.equal(cache.write([{id:3}]),false);assert.equal(raw,null);
 const fresh=cut(html,"    db.ref('products').once('value', (snap) => {","    // ⭐ MAHSULOT REYTINGLARINI");
 // Execute the actual read callback: a legacy comment mentions .set(),
 // so substring matching alone reports a false positive.
 let clears=0, writes=0, renders=0, childReads=0, callback;
 const catalog={window:{_catalogCache:{clear(){clears++},write(){writes++}}},
   db:{ref(path){assert.equal(path,'products');return {once(event,fn){assert.equal(event,'value');callback=fn},set(){throw Error('unexpected catalog write')},update(){throw Error('unexpected catalog update')}}}},
   document:{getElementById:()=>({style:{},classList:{remove(){}}})},
   productsDB:[{id:99}],displayDB:[],_sortDisplayDB:items=>items,
   renderProducts(){renders++},updateCartBadge(){},activeModal:null,loadProductRatings(){}};
 vm.createContext(catalog);vm.runInContext(fresh,catalog);
 callback({exists:()=>false});
 assert.equal(catalog.productsDB.length,0);assert.equal(catalog.window.productsDB.length,0);
 assert.equal(clears,1);assert.equal(writes,0);assert.equal(renders,1);
 callback({exists:()=>true,forEach(fn){fn({val(){childReads++;return {id:1}}})}});
 assert.equal(childReads,1);assert.equal(catalog.productsDB[0].id,1);assert.equal(writes,1);assert.equal(renders,2);
 const img={window:{devicePixelRatio:2},URL,encodeURIComponent};vm.createContext(img);vm.runInContext(cut(html,'    function _thumb(url, w) {','    window._thumb = _thumb;'),img);
 assert.equal(img._thumb('https://images.weserv.nl/?url=a',200),'https://images.weserv.nl/?url=a');
 assert.match(img._thumb('https://example.com/images.weserv.nl/a',200),/^https:\/\/images\.weserv\.nl\/\?url=/);
 assert.equal(img._thumb('http-invalid',200),'http-invalid');
 assert.equal(img._thumb('data:image/png;base64,abc',200),'data:image/png;base64,abc');
}

function bootScenario({offline=false,hidden=false}={}) {
  let now=10,poll,loaded,finished=0,disconnected=false,reloads=0;
  const nodes=[];
  function element(){
    const classes=new Set();
    const node={classes,classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
      appendChild(){},setAttribute(){},addEventListener(k,fn){this[k]=fn}};
    nodes.push(node);return node;
  }
  const root=element(),screen=element();
  const document={hidden,documentElement:root,querySelector:()=>null,getElementById:()=>screen,
    createElement:element,addEventListener(k,fn){if(k==='DOMContentLoaded')loaded=fn}};
  const window={requestAnimationFrame:fn=>fn()};
  const ctx={window,document,navigator:{onLine:!offline},Date:{now:()=>now},location:{reload(){reloads++}},
    MutationObserver:class {observe(){} disconnect(){disconnected=true}},
    setInterval(fn){poll=fn;return 1},clearInterval(){},setTimeout(fn){fn()}};
  vm.runInNewContext(block('a1-boot-gate'),ctx);
  loaded();window.__a1WhenReady(1000,()=>finished++);
  return {window,document,nodes,at(ms){now=10+ms;poll()},result(){return [finished,disconnected,reloads]}};
}
{
 const attempt=bootScenario();
 const read=cut(html,"    db.ref('products').once('value', (snap) => {","    // ⭐ MAHSULOT REYTINGLARINI");
 vm.runInNewContext(read,{window:attempt.window,db:{ref:()=>({once:()=>({catch(fn){fn()}})})}});
 attempt.window._catalogPaintedFromCache=true;
 attempt.at(200);
 const retry=attempt.nodes.find(n=>n.className==='wl-retry');
 assert.ok(retry.classes.has('on'));retry.click();
 attempt.at(9000);assert.deepEqual(attempt.result(),[0,false,1]);
 const slow=bootScenario({offline:true});
 slow.window._catalogPaintedFromCache=true;
 slow.at(7900);assert.equal(slow.window.__a1Booted,false);
 slow.at(8000);assert.deepEqual(slow.result(),[1,true,0]);
 const fresh=bootScenario({hidden:true});
 fresh.window._catalogFresh=true;fresh.at(1200);
 assert.equal(fresh.window.__a1Booted,false);
 fresh.document.hidden=false;fresh.at(1500);fresh.at(1600);
 assert.deepEqual(fresh.result(),[1,true,0]);
 const missing=bootScenario();missing.at(16000);
 assert.ok(missing.nodes.find(n=>n.className==='wl-retry').classes.has('on'));
 assert.equal(missing.window.__a1Booted,false);
}
{
 const welcome=cut(html,'function startCinematicWelcome()', '// Ilova yuklanishi bilan ishga tushiramiz');
 for (const [reduced,weak,hidden,hold,pulses] of [[true,false,false,0,0],[false,false,false,2900,2],[false,true,false,1000,1],[false,false,true,2900,0]]) {
   let haptics=0;
   const screen={style:{},classList:{add(){}}};
   const ctx={document:{hidden,documentElement:{classList:{contains:()=>weak}},getElementById:()=>screen},
     tg:{HapticFeedback:{impactOccurred(){haptics++},notificationOccurred(){haptics++}}},
     window:{matchMedia:()=>({matches:reduced}),__a1WhenReady(ms,cb){assert.equal(ms,hold);cb()}},setTimeout(fn){fn()}};
   vm.runInNewContext(welcome+';startCinematicWelcome()',ctx);
   assert.equal(haptics,pulses);assert.equal(screen.style.display,'none');
 }
}
console.log('Boot failure, cache timeout, visibility, retry, reduced motion and haptics passed');

async function testCartSessions(){
  const code=cut(html,'    // Cache quantities only.', '    function saveLocalWishlist');
  const init=cut(html,'    async function initUserData()', '    // (generateOrderCode');
  const disk=new Map([['avto_cart','{"foreign":1}']]);
  let remote=null,writes=0,fail=false,hold,blocked=false,watch,subs=0,offs=0;
  const ctx={cart:{},currentUser:'A',auth:'A',activeModal:null,updateCartBadge(){},
    firebase:{auth:()=>({currentUser:{uid:ctx.auth}})},isAdmin:()=>false,
    document:{getElementById:()=>null},tg:{initData:'demo'},isFromTelegram:false,
    isDataLoaded:true,showToast(){},_updateVipStatus(){},setTimeout:()=>1,clearTimeout(){},
    localStorage:{getItem(k){if(blocked) throw Error();return disk.get(k)},
      setItem(k,v){if(blocked) throw Error();disk.set(k,v)}},
    db:{ref:path=>({on(event,fn){subs++;watch=fn},off(event,fn){assert.equal(fn,watch);offs++},
      async transaction(change,cb,local){
        assert.equal(local,false);assert.equal(path,'users/'+ctx.auth+'/cart');
        if(fail) throw Error('denied');
        if(hold) await hold;
        const value=change(remote);
        if(value!==undefined){remote=value;writes++}
        return {committed:value!==undefined,snapshot:{val:()=>remote}};
      }})}};
  ctx.window=ctx;
  vm.runInNewContext(code+init,ctx);
  const emit=(v,fn=watch)=>fn({exists:()=>!!v,child:()=>({val:()=>v}),val:()=>({cart:v})});
  await ctx.initUserData();await ctx.initUserData();assert.equal(subs,1);
  assert.equal(ctx.cart.foreign,undefined);
  emit(null);
  ctx.cart.x=1;ctx.saveLocalCart();ctx.cart.x=2;ctx.saveLocalCart();
  emit(null);assert.equal(ctx.cart.x,2);await ctx._flushCart();assert.equal(writes,1);
  fail=true;ctx.cart.x=3;ctx.saveLocalCart();await ctx._flushCart();
  assert.equal(JSON.parse(disk.get('avto_cart:v2:A')).pending,true);
  const stale=watch;
  ctx.currentUser=ctx.auth='B';await ctx.initUserData();assert.equal(offs,1);
  emit({x:99},stale);assert.equal(ctx.cart.x,undefined);
  ctx.currentUser=ctx.auth='A';fail=false;await ctx.initUserData();assert.equal(ctx.cart.x,3);
  emit(remote);await tick();assert.equal(remote.x,3);
  let release;hold=new Promise(r=>release=r);
  ctx.cart.x=4;ctx.saveLocalCart();const flushing=ctx._flushCart();await tick();
  ctx.cart.x=5;ctx.saveLocalCart();release();await flushing;assert.equal(remote.x,5);
  ctx.cart.x=6;ctx.saveLocalCart();remote={x:10};await ctx._flushCart();
  assert.equal(remote.x,10);assert.equal(ctx.cart.x,10);
  ctx.cart={};ctx.saveLocalCart();await ctx._flushCart();assert.equal(remote,null);
  blocked=true;ctx.currentUser=ctx.auth='C';await ctx.initUserData();emit(null);
  ctx.cart.y=1;ctx.saveLocalCart();ctx.auth='D';await ctx._flushCart();assert.equal(remote,null);
  ctx.auth='C';await ctx._flushCart();assert.equal(remote.y,1);
  assert.equal(ctx._cartCopy([null,2])[1],2);
  console.log('Cart sessions, replay, conflicts, checkout, identity and storage passed');
}
testCartSessions().catch(e=>{console.error(e);process.exitCode=1});

async function testDeliveryAndDiagnostics(){
  let count=0, fail=true, draws=0, listener;
  const local={local:true}, remote={region:{district:[{name:'Branch'}]}};
  const ctx={navigator:{onLine:false},BTS_BRANCHES:local,addEventListener(type,cb){listener=cb},
    _coRender(){draws++},_dlvMethod:'bts',activeModal:'checkoutModal',hap(){},st:{bts:{}},
    db:{ref(path){assert.equal(path,'bts_branches');return {once:async()=>{
      count++; if(fail)throw Error('url?phone=private');return {val:()=>remote};
    }}}}};
  ctx.window=ctx;
  const js=cut(html,'    window._lastErrors = window._lastErrors || [];','    function maybeToast()')+
    cut(html,'var _a1BtsRead;', 'window._dlvMethod = null;')+
    cut(html,'    var pinnedBranches = null,', '    function selRow(')+
    cut(html,'    window._coBts = function','    /* ═══ 3)');
  vm.runInNewContext(js,ctx);
  assert.equal(count,0);
  ctx.prepareBranches();ctx.prepareBranches();await tick();
  assert.equal(count,1);assert.equal(ctx.BTS_BRANCHES,local);assert.equal(ctx._lastErrors[0].kind,'delivery');
  ctx.displayedBranches=local;
  ctx.prepareBranches();ctx._coBts('region','selected');fail=false;await tick();
  assert.equal(count,2);assert.equal(draws,1);assert.equal(ctx.BTS_BRANCHES,remote);
  assert.equal(ctx.btsData(),local);
  ctx._coBts('region','');assert.equal(ctx.btsData(),remote);
  await ctx._loadBtsBranches();assert.equal(count,2);
  for(let i=0;i<25;i++)listener({target:{tagName:'IMG',src:'private'}});
  ctx.record('error','private');ctx.record('private');
  assert.equal(ctx._lastErrors.length,10);
  assert.ok(ctx._lastErrors.every(x=>x.offline));
  assert.ok(!JSON.stringify(ctx._lastErrors).includes('private'));
  assert.equal(ctx._lastErrors[9].kind,'error');
  console.log('Deferred delivery reads, retry, pinned branch indexes and bounded private diagnostics passed');
}
testDeliveryAndDiagnostics().catch(e=>{console.error(e);process.exitCode=1});

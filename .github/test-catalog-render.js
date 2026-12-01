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

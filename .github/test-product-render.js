'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const cut=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const escHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const elements=new Map(), elem=id=>{if(!elements.has(id)) elements.set(id,{style:{},classList:{add(){},remove(){}},setAttribute(){},closest(){return null;}});return elements.get(id)};
const timers=[], cart={}, added=[];
let closed=0;
const productsDB=[
 {id:1,name:'<img onerror=evil()> · <b>car</b>',price:100,img:'x" onerror="evil()',category:'parts',stock:3,product_type:'razmerli',sizes:[{size:'<b>"size</b>',stock:'2);evil()'}]},
 {id:2,name:'ordinary <b>part</b>',price:200,img:'x" onerror="evil()',category:'parts',stock:2},
 {id:'3);evil()',name:'invalid id',price:100,category:'parts',stock:1},
 {id:4,name:'hidden draft',price:100,category:'parts',is_draft:true,stock:1}];
const c={productsDB,escHtml,document:{getElementById:id=>id==='pm-flash-cd'?elements.get(id)||null:elem(id),querySelector:()=>null,body:{style:{}}},window:{history:{pushState(){}},CAR_NAMES:{parts:'<b>"car</b>'}},_thumb:x=>x,cart,currentUser:1,ADMIN_ID:1,ADMIN_IDS:[1],activeModal:null,tg:{BackButton:{show(){}}},updateBtns(){},loadProductReviews(){},updateDynamicStock(){},openEditModal(){},closeModal(){closed++},addToCartWithOptions:x=>added.push(x),flyToCartAnimation(){},showToast(){},setTimeout:fn=>timers.push(fn),searchActive:true};
vm.createContext(c);
vm.runInContext(cut('    function catalogRenderId(value)','    function fastSaveStock'),c);
vm.runInContext(cut('let _productModalGeneration = 0;','    function backToCart()'),c);
vm.runInContext(cut('window.searchProducts = () => {','    document.addEventListener(\'DOMContentLoaded\''),c);
c.renderAdminInventory();
let m=elem('admin-inventory-list').innerHTML;
assert.ok(m.includes('&lt;img'));assert.ok(m.includes('&lt;b&gt;'));assert.ok(m.includes('value="0"'));assert.ok(!m.includes('3);evil()'));
c.openProduct(1);
assert.ok(elem('pm-slider-wrapper').innerHTML.includes('&quot;'));
assert.ok(elem('pm-stock').innerHTML.includes('selectSizeModel(this, 0)'));
assert.ok(elem('pm-stock').innerHTML.includes('&lt;b&gt;&quot;size'));
assert.ok(!elem('pm-similar-items').innerHTML.includes('hidden draft'));
assert.ok(!elem('pm-similar-items').innerHTML.includes('3);evil()'));
c.openProduct(2);
assert.ok(elem('pm-stock').innerHTML.includes('&lt;b&gt;&quot;car'));
elem('pm-buy-btn').onclick();
assert.equal(added.length,1);assert.equal(timers.length,1);
c.openProduct(1);timers.shift()();assert.equal(closed,0);
c.openProduct(2);elem('pm-buy-btn').onclick();timers.shift()();assert.equal(closed,1);
c.window._smartMatch=()=>productsDB;
elem('searchInput').value='part';
c.window.searchProducts();m=elem('search-results').innerHTML;
assert.ok(m.includes('&lt;img'));assert.ok(!m.includes('3);evil()'));assert.ok(!m.includes('hidden draft'));
c.window._smartMatch=()=>[];c.window._emptyState=o=>o.desc;
elem('searchInput').value='<img onerror=evil()>';c.window.searchProducts();
assert.ok(elem('search-results').innerHTML.includes('&lt;img'));
elem('searchInput').value='constructor';c.window.searchProducts();
// Large searches render at most 36 product rows initially. All 10k remain accessible.
const results=elem('search-results');
const many=Array.from({length:10000},(_,i)=>({id:i+100,name:'part '+i,price:i,img:'x'}));
const visible=many.filter((_,i)=>i%17!==0);
const expected=visible.map(p=>p.id).reverse();
c.window._smartMatch=()=>many;
many.forEach((p,i)=>{if(i%17===0)p.is_draft=true});
c.window._sfsApply=items=>items.slice().reverse();
let countArgs;
c.window._sfsSyncToolbar=(...args)=>{countArgs=args};
elem('searchInput').value='part';
c.window.searchProducts();
const ids=markup=>Array.from(markup.matchAll(/onclick="openProduct\((\d+)\)"/g),x=>Number(x[1]));
assert.deepEqual(ids(results.innerHTML),expected.slice(0,36));
assert.equal(countArgs[2],visible.length);
let appended=[];
const button={parentNode:results,insertAdjacentHTML(where,markup){assert.equal(where,'beforebegin');appended.push(...ids(markup))},remove(){this.parentNode=null}};
results.lastElementChild=button;
const oldMore=c.window._a1SearchMore;
oldMore(button);assert.deepEqual(appended,expected.slice(36,72));
elem('searchInput').value='different';oldMore(button);assert.equal(appended.length,36);
c.window.searchProducts();
oldMore(button);assert.equal(appended.length,36);
appended=[];
const newButton={...button,parentNode:results};
results.lastElementChild=newButton;
while(c.window._a1SearchMore)c.window._a1SearchMore(newButton);
assert.deepEqual(appended,expected.slice(36));
assert.equal(newButton.parentNode,null);
elem('searchInput').value='part';c.window.searchProducts();
const pending=c.window._a1SearchMore;
c.historyStack=['main-menu'];c.exitSearch();
assert.equal(c.window._a1SearchMore,null);
assert.equal(results.innerHTML,'');
pending(newButton);assert.deepEqual(appended,expected.slice(36));
console.log('Product detail, inventory, search pagination and stale close regression passed');

// Firebase can return sparse child collections as maps. Repainting the edited
// product must leave navigation history and the raw transaction baseline alone.
let pushes=0;
c.window.history.pushState=()=>pushes++;
const legacy={id:91,name:'Edited',price:200,stock:1,categories:{a:'parts'},
    images:{a:'https://i.ibb.co/test/first.jpg',c:'https://i.ibb.co/test/next.jpg'}};
productsDB.push(legacy);
c.openProduct(91,'refreshEdit');
assert.equal(pushes,0);
assert.equal(elem('pm-title').innerText,'Edited');
assert.match(elem('pm-slider-wrapper').innerHTML,/first\.jpg/);
assert.match(elem('pm-slider-wrapper').innerHTML,/next\.jpg/);
assert.equal(legacy.categories.a,'parts');
c.openProduct(91);
assert.equal(pushes,1);

{
 const q={value:''};
 const ctx={document:{getElementById:()=>q},BD:{filter:'all'},productsDB:[
  {id:1,code:3501,product_type:'razmerli',sizes:[{stock:'1'},{stock:'2'}],categories:['Chevrolet']},
  {id:2,stock:0},{id:3,stock:0,is_draft:true},{id:4,stock:4},{id:5,stock:1},
  {id:'invalid',stock:2},{id:6,stock:3},{id:7}
 ]};
 ctx.window=ctx;
 vm.runInNewContext([
  cut('function catalogRenderId(', 'function renderAdminInventory('),
  cut('window._invMatchesBrand =', 'window.invToggleSelect ='),
  cut('function inventoryDisplayStock(', 'window.invSelectAllVisible ='),
  cut('window._bdVisibleItems =','function bdSelectedIds()')
 ].join('\n'),ctx);
 const ids=filter=>{ctx.invFilter=filter;return Array.from(ctx._invVisibleItems(),p=>p.id)};
 assert.deepEqual(ids('low'),[1,5,6]);
 assert.deepEqual(ids('out'),[2]);
 assert.deepEqual(ids('chevy'),[1]);
 q.value='3501';
 assert.deepEqual(ids('all'),[1]);
 assert.deepEqual(Array.from(ctx._bdVisibleItems(),p=>p.id),[1]);
 vm.runInNewContext("let low='3501';"+cut('let matches = productsDB.filter(p => p && !p.is_draft && String(p.code','if (matches.length === 1)')+'window.found=matches;',ctx);
 assert.deepEqual(Array.from(ctx.found,p=>p.id),[1]);
 console.log('Inventory counts, variants, brand filters, numeric SKU and barcode lookup passed');
}

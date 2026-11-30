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
console.log('Product detail, inventory, search and stale close regression passed');

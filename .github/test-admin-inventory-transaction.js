'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const cut=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const copy=v=>JSON.parse(JSON.stringify(v));
let rows={'3':{id:1,name:'A',price:100,stock:8},'9':{id:2,name:'B',price:200,stock:5,product_type:'razmerli',sizes:[{size:'92',stock:2},{size:'92.5',stock:3}]}};
const productsDB=Object.values(rows).map(copy);
let reads=0, writes=0, beforeTx=null, rejectNetwork=false;
const db={ref(path){return {
 once:async()=>{assert.equal(path,'products');reads++;return {forEach(fn){for(const [key,v] of Object.entries(rows))fn({key,val:()=>copy(v)})}}},
 transaction:async(fn,unused,local)=>{assert.equal(local,false);const key=path.split('/')[1];if(beforeTx){const f=beforeTx;beforeTx=null;f()}if(rejectNetwork)throw Error('offline');const next=fn(rows[key]?copy(rows[key]):null);if(next===undefined)return {committed:false};rows[key]=copy(next);writes++;return {committed:true,snapshot:{val:()=>copy(next)}}}
 }}};
const inputs=new Map(), messages=[];
const c={window:{},db,productsDB,document:{getElementById:id=>inputs.get(id)},showToast:(m,t)=>messages.push({m,t})};
vm.createContext(c);
vm.runInContext(cut('let _productMutationLookup = null;','window.saveProductAt ='),c);
vm.runInContext(cut('    function _inventoryStockValue(value)','    window.history.replaceState'),c);
function input(id,value,expected,size){const el={value:String(value),dataset:{expectedStock:String(expected),size},disabled:false};inputs.set(id,el);return el}
(async()=>{
 const first=input('inv-input-1',10,8);
 assert.equal(await c.fastSaveStock(1),true);assert.equal(rows['3'].stock,10);assert.equal(productsDB[0].stock,10);assert.equal(first.dataset.expectedStock,'10');
 first.value='12';rows['3'].stock=9;assert.equal(await c.fastSaveStock(1),false);assert.equal(rows['3'].stock,9);
 first.value='-1';const n=writes;assert.equal(await c.fastSaveStock(1),false);assert.equal(writes,n);
 first.value='';assert.equal(await c.fastSaveStock(1),false);assert.equal(writes,n);
 first.value='1.5';assert.equal(await c.fastSaveStock(1),false);assert.equal(writes,n);
 const second=input('inv-input-2-0',4,2,'92');
 rows['9'].sizes.reverse();assert.equal(await c.window.fastSaveSizeStock(2,0),true);
 assert.equal(rows['9'].sizes[1].stock,4);assert.equal(rows['9'].sizes[0].stock,3);assert.equal(rows['9'].stock,7);
 second.value='5';rows['9'].sizes[1].stock=3;assert.equal(await c.window.fastSaveSizeStock(2,0),false);
 const r=reads;
 await Promise.all([c.window._mutateExistingProduct(1,p=>({...p,price:111})),c.window._mutateExistingProduct(2,p=>({...p,price:222}))]);
 assert.equal(reads,r+1);assert.equal(rows['3'].stock,9);assert.equal(rows['9'].sizes[0].stock,3);
 beforeTx=()=>{rows['8']=rows['3'];rows['3']={id:99,stock:44,price:5}};
 await assert.rejects(c.window._mutateExistingProduct(1,p=>({...p,price:333})));assert.equal(rows['3'].price,5);assert.equal(rows['8'].price,111);
 rows['10']=copy(rows['8']);await assert.rejects(c.window._mutateExistingProduct(1,p=>({...p,stock:1})));delete rows['10'];
 rejectNetwork=true;assert.equal(await c.window.fastSaveSizeStock(2,0),false);assert.equal(second.disabled,false);
 assert.ok(messages.some(m=>m.t==='warning'));
 const active=cut('window.renderAdminInventory = () => {','// ---------- 12) INIT');
 assert.ok(active.includes('escHtml(p.code)')&&active.includes('escHtml(s.size)')&&active.includes('data-expected-stock')&&active.includes('catalogRenderId(p.id)'));
 console.log('Inventory CAS, sparse keys, exact sizes, concurrent movement, duplicate IDs and coalesced reads OK');
})().catch(e=>{console.error(e);process.exitCode=1});

 // Admin back/reopen must never let an old close timer hide the current route.
 {
   let seq=0;
   const frames=new Map(),timers=new Map(),w={};
   w.requestAnimationFrame=fn=>{frames.set(++seq,fn);return seq};
   w.cancelAnimationFrame=id=>frames.delete(id);
   const ctx={window:w,document:{createElement:()=>({content:{},set innerHTML(v){this.content.html=v}})},
     setTimeout:fn=>{timers.set(++seq,fn);return seq},clearTimeout:id=>timers.delete(id),
     Motion:{reduced:()=>false,lite:()=>false}};
   vm.createContext(ctx);
   vm.runInContext(cut('function cancelClose(el) {','if (typeof window.openModal === \'function\' && !window._origOpenModal_mo)'),ctx);
   vm.runInContext(cut('window._a1AdminRows = function','window.renderAdminInventory = () => {'),ctx);
   const box={isConnected:true,replaceChildren(f){this.lastElementChild=f;this.rows=f.html},
     appendChild(f){this.lastElementChild=f;this.rows+=f.html}};
   const paint=(n,prefix)=>w._a1AdminRows(box,Array.from({length:n},(_,i)=>i),i=>'['+i+']',prefix);
   const modal={style:{},classList:{remove(){},add(){}},querySelectorAll:()=>[box]};
   for (const id of ['adminModal','adminCustomersModal','adminInventoryModal','adminDraftsModal','bulkDiscountModal','adminStatsModal','adminOrdersModal','adminStoriesModal','bannerAdminModal']) {
     modal.id=id;modal.style.display='flex';paint(1000,'old');
     assert.ok(frames.size===1 && !box.rows.includes('[999]'));
     w._modalHide(modal);
     assert.equal(modal.style.display,'none');assert.equal(timers.size,0);assert.equal(frames.size,0);
   }
   paint(1000,'old');const stale=[...frames.values()][0];paint(1,'filtered');stale();
   assert.equal(box.rows,'filtered[0]');
   paint(1000,'new');
   for(let n=0;n<100&&frames.size;n++)for(const [id,fn] of [...frames]){frames.delete(id);fn()}
   assert.equal(box.rows,'new'+Array.from({length:1000},(_,i)=>'['+i+']').join(''));
   modal.id='cartModal';w._modalHide(modal);assert.equal(timers.size,1);
   console.log('Admin rapid reopen, interrupted filtering and batched rows passed');
 }

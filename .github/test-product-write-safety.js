'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const cut=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)};
const copy=v=>JSON.parse(JSON.stringify(v));
let rows={'3':{id:7,stock:4,price:100,name:'A'},'8':{id:9,stock:2,price:200,name:'B'}};
let inputs=[],retry=false;
const c={window:{},productsDB:[],document:{querySelectorAll:()=>inputs},_inventoryStockValue:v=>String(v).trim()!==''&&Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):null,db:{ref(path){assert.equal(path,'products');return {transaction:async(fn,unused,local)=>{assert.equal(local,false);let next=fn(copy(rows));if(retry){rows['12']={id:15,name:'Concurrent',stock:1};next=fn(copy(rows));retry=false;}if(next===undefined)return {committed:false};rows=copy(next);return {committed:true,snapshot:{forEach(cb){Object.values(rows).forEach(v=>cb({val:()=>copy(v)}));}}};}};}}};
vm.createContext(c);vm.runInContext(cut('function _readProductSizeRows(selector)','window.saveProductAt ='),c);
const base={id:1,name:'A',stock:5,price:100,origin:'X',custom:{a:1,b:2}};
const cur={...base,stock:4,custom:{a:9,b:2}};
let out=c._mergeProductEdit(cur,base,{...base,name:'B'});
assert.equal(out.stock,4);assert.equal(out.name,'B');assert.equal(out.custom.a,9);
assert.equal(c._mergeProductEdit(cur,base,{...base,stock:8}),undefined);
assert.equal(c._mergeProductEdit({...base,price:120},base,{...base,price:130}),undefined);
assert.equal(c._mergeProductEdit({...base,id:2},base,{...base,name:'B'}),undefined);
const promo={...base,oldPrice:150,flashUntil:1000};out=c._mergeProductEdit(promo,promo,base);
assert.ok(!('oldPrice' in out)&&!('flashUntil' in out));
function row(name,stock){return {querySelector:s=>({value:s==='.size-name'?name:stock})}}
inputs=[row('92','3'),row('92.5','4')];assert.equal(c._readProductSizeRows('x').length,2);
for(const bad of [[row('92','-1')],[row('92','1.5')],[row('92','')],[row('92','1'),row('92','2')],[row('92','1000001')]]){inputs=bad;assert.equal(c._readProductSizeRows('x'),null);}
(async()=>{retry=true;assert.equal(await c.window._createProductAtomic({name:'C',stock:1,price:20}),16);assert.equal(rows['13'].id,16);assert.equal(rows['12'].id,15);assert.equal(rows['3'].stock,4);assert.equal(await c.window._createProductAtomic({name:'D',stock:0,price:30}),17);assert.equal(rows['14'].id,17);assert.equal(c.productsDB.length,5);
const flash=cut('window.applyFlashState = function(){','// 1 soniyalik ticker');assert.ok(flash.includes('_mutateExistingProduct')&&!flash.includes('saveProductAt('));console.log('Product edit conflict merge, size validation and atomic ID allocation OK');})().catch(e=>{console.error(e);process.exitCode=1});

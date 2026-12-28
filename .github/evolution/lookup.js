// Extend native catalog search. No extra catalog download, history or account storage.
(function(w){
'use strict';
const original=w._smartMatch;
if(typeof original!=='function')return;
const clean=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\s./_–—-]+/g,'');
const cache=new WeakMap();
function codes(p){
  const desc=typeof p.desc==='string'?p.desc:'';
  let hit=cache.get(p);
  if(!hit||hit.desc!==desc){
    const labels=[];
    for(const m of desc.slice(0,8000).matchAll(/^\s*(?:OEM|shtrix[- ]?kod|штрих[- ]?код|артикул)\s*:\s*([^\r\n]+)/gim)){
      for(const value of m[1].split(/[,;]/))labels.push(clean(value));
    }
    hit={desc,labels};cache.set(p,hit);
  }
  return hit.labels;
}
function has(value,q){
  if(value==null)return false;
  if(typeof value==='object')return Object.values(value).some(v=>typeof v!=='object'&&has(v,q));
  return clean(value)===q||(typeof value==='string'&&/[,;]/.test(value)&&value.split(/[,;]/).some(s=>clean(s)===q));
}
w._smartMatch=function(raw){
  const q=clean(raw);
  if(q.length>=3&&q.length<=64&&/\d/.test(q)&&Array.isArray(w.productsDB)){
    const hits=w.productsDB.filter(p=>p&&typeof p==='object'&&!p.is_draft&&p.hidden!==true&&p.active!==false&&
      (has(p.code,q)||has(p.article,q)||has(p.sku,q)||has(p.barcode,q)||has(p.barcodes,q)||has(p.oem,q)||codes(p).includes(q)));
    if(hits.length)return hits;
  }
  return original.call(this,raw).filter(p=>p&&p.hidden!==true&&p.active!==false);
};
})(window);

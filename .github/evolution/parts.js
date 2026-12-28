(function(w){
'use strict';
const list=x=>Array.isArray(x)?x:typeof x==='string'?[x]:Object.values(x||{});
const str=x=>['string','number'].includes(typeof x)?String(x).trim():'';
const norm=x=>str(x).normalize('NFKC').toLowerCase().replace(/[\s.\/_-]+/g,'');
const natural=x=>str(x)&&Number.isSafeInteger(+x)&&+x>=0?+x:null;
const id=p=>str(p.id);
function stock(p){
  if(p.product_type!=='razmerli')return natural(p.stock);
  const xs=list(p.sizes).map(v=>natural(v?.stock));
  return !xs.length||xs.includes(null)?null:xs.reduce((a,b)=>a+b,0);
}
function price(p){
  const xs=p.product_type==='razmerli'?list(p.sizes).map(v=>natural(v?.price)).filter(Boolean):[];
  return xs.length?Math.min(...xs):natural(p.price);
}
function prepare(products){
  const out=[],seen=new Set();
  for(const p of products||[]){
    if(!p||p.is_draft||p.hidden===true||p.active===false||!str(p.name)||!id(p)||!Number.isSafeInteger(+p.id)||seen.has(id(p)))continue;
    seen.add(id(p));
    out.push({p,key:id(p),amount:price(p),available:stock(p),name:str(p.nameRu||p.name)});
  }
  return out;
}
w.A8Parts={list,str,norm,natural,stock,price,prepare};
})(window);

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
function models(tree){
  return list(tree).flatMap(b=>list(b?.models).filter(m=>m&&m.slug&&m.name).map(m=>({
    slug:str(m.slug),name:str(m.carName||m.name),make:str(b.title||b.brand),brand:str(b.brand)
  })));
}
// Existing product descriptions can supply labeled, seller-entered fields without schema changes.
function enrich(p){
  const fields=new Map([['ishlab chiqaruvchi','manufacturer'],['производитель','manufacturer'],['oem','oem'],['shtrix-kod','barcode'],['turi','partType'],['kafolat','warranty'],['dvigatel','engine'],['modifikatsiya','modification'],['yoqilg‘i','fuel'],['yil','year']]);
  const extra={};
  for(const line of str(p.desc).slice(0,8000).split(/\r?\n/)){
    const sep=line.indexOf(':');if(sep<1)continue;
    const k=fields.get(line.slice(0,sep).trim().toLowerCase().replace(/['’ʻ]/g,'‘'));
    const value=line.slice(sep+1).trim().slice(0,160);
    if(!k||!value||p[k]!=null)continue;
    if(k==='year'){
      const years=/^(\d{4})(?:\s*[-–]\s*(\d{4}))?$/.exec(value);
      if(years&&+years[1]<=+(years[2]||years[1])&&!p.yearFrom&&!p.yearTo){extra.yearFrom=+years[1];extra.yearTo=+(years[2]||years[1])}
      else if(!p.yearFrom&&!p.yearTo)extra.uncertainYear=true;
    }else extra[k]=k==='oem'?value.split(/[,;]+/).map(str):value;
  }
  return Object.keys(extra).length?{...p,...extra}:p;
}
function prepare(products,tree){
  const cars=models(tree).sort((a,b)=>b.slug.length-a.slug.length);
  const out=[],seen=new Set();
  for(let p of products||[]){
    if(!p||p.is_draft||p.hidden===true||p.active===false||!str(p.name)||!id(p)||!Number.isSafeInteger(+p.id)||seen.has(id(p)))continue;
    seen.add(id(p));p=enrich(p);
    const cats=[...list(p.categories),p.category].map(str).filter(Boolean);
    const matched=new Set();
    for(const category of cats){
      const m=cars.find(m=>category===m.slug||category.startsWith(m.slug+'-'));
      if(m)matched.add(m.slug);
    }
    const explicit=list(p.fitments).filter(r=>r&&typeof r==='object'&&r.model);
    explicit.forEach(r=>matched.add(str(r.model)));
    const codes=[p.code,p.article,p.sku,...list(p.oem),...list(p.barcode),...list(p.barcodes)].map(norm).filter(Boolean);
    const amount=price(p),available=stock(p);
    const created=Number(p.createdAt||p.created_at||p.ts||p.id);
    out.push({p,key:id(p),amount,available,matched,explicit,codes,
      name:str(p.nameRu||p.name),words:norm([p.name,p.nameRu,p.manufacturer,p.aliases].map(str).join(' ')),
      promo:!!amount&&(+p.oldPrice>amount||+p.flashUntil>Date.now()),
      created:created>=1e12?created:created>=1e9?created*1000:0,
      popular:Number(p.soldCount||p.sold||p.salesCount||0)||0});
  }
  return out;
}
// Categories prove a model association only. Unspecified technical fields never count as confirmed.
function assess(x,v){
  if(!v?.model)return {state:'unknown',reason:'Avtomobilni tanlang.'};
  const rules=x.explicit.filter(r=>str(r.model)===v.model);
  if(!rules.length&&x.explicit.length&&x.p.fitmentsComplete===true)
    return {state:'no',reason:'Model sotuvchi bergan to‘liq ro‘yxatda yo‘q.'};
  if(!x.matched.has(v.model))return {state:'unknown',reason:'Bu model uchun katalogda ma’lumot yo‘q.'};
  if(!rules.length&&x.explicit.length)return {state:'unknown',reason:'Bu model uchun alohida moslik ma’lumoti yo‘q.'};
  const results=(rules.length?rules:[x.p]).map(r=>{
    const need=[],absent=[],wrong=[];
    const lo=natural(r.yearFrom??r.year),hi=natural(r.yearTo??r.year);
    const year=n=>n>=1900&&n<=9999;
    if(r.uncertainYear||(!lo&&!hi)||(str(r.yearFrom)&&!year(lo))||(str(r.yearTo)&&!year(hi))||
       (lo&&hi&&lo>hi)||(lo&&!year(lo))||(hi&&!year(hi)))absent.push('yil');
    else if(!year(natural(v.year)))need.push('yil');
    else if((lo&&+v.year<lo)||(hi&&+v.year>hi))wrong.push('yil');
    for(const [k,label] of [['engine','dvigatel'],['fuel','yoqilg‘i'],['modification','modifikatsiya']]){
      if(!norm(r[k])&&!norm(v[k])&&k!=='engine')continue;
      if(!norm(r[k]))absent.push(label);
      else if(!norm(v[k]))need.push(label);
      else if(norm(r[k])!==norm(v[k]))wrong.push(label);
    }
    if(wrong.length)return {state:'no',reason:'Katalog bilan farq bor — '+wrong.join(', ')+'.'};
    if(need.length||absent.length)return {state:'unknown',reason:[
      need.length?'Garajda to‘ldiring — '+need.join(', ')+'.':'',
      absent.length?'Katalogda aniqlanmagan — '+absent.join(', ')+'.':''
    ].filter(Boolean).join(' '),edit:!!need.length};
    return {state:'yes',reason:'Model, yil va dvigatel katalogga mos. Xariddan oldin OEM kodini solishtiring.'};
  });
  return results.find(a=>a.state==='yes')||results.find(a=>a.state==='unknown')||
    (results.length===1?results[0]:{state:'no',reason:'Katalogdagi variantlarning hech biri to‘liq mos kelmadi.'});
}
function fit(x,v){return assess(x,v).state}
function select(all,opt,match){
  const q=norm(opt.query),rank=new Map();
  if(q&&match)match(opt.query).forEach((p,i)=>rank.set(id(p),i));
  const keyOrder=new Map((opt.keys||[]).map((key,i)=>[key,i]));
  const score=x=>!q?0:x.codes.includes(q)?-3:x.codes.some(c=>c.startsWith(q))?-2:x.words.includes(q)?-1:rank.get(x.key);
  const filter=opt.tab,keys=opt.keys||[];
  let rows=all.filter(x=>{
    if(q&&score(x)==null)return false;
    if(opt.available&&!(x.available>0))return false;
    if(filter==='fit')return fit(x,opt.car)==='yes';
    if(filter==='model')return x.matched.has(opt.car?.model);
    if(filter==='promo')return x.promo;
    if(filter==='new')return x.created>0&&(x.created<=Date.now());
    if(filter==='recent'||filter==='saved'||filter==='compare')return keyOrder.has(x.key);
    return true;
  });
  const order=opt.sort;
  rows.sort((a,b)=>{
    if(order==='asc'||order==='desc'){
      if(!a.amount||!b.amount)return Number(!!b.amount)-Number(!!a.amount);
      return (a.amount-b.amount)*(order==='asc'?1:-1);
    }
    if(order==='az')return a.name.localeCompare(b.name,'ru');
    if(order==='stock')return (b.available??-1)-(a.available??-1);
    const diff=score(a)-score(b);
    if(diff)return diff;
    if(filter==='new')return b.created-a.created;
    if(filter==='popular')return b.popular-a.popular||(+w.productRatings?.[b.key]?.count||0)-(+w.productRatings?.[a.key]?.count||0);
    if(keys.length)return keyOrder.get(a.key)-keyOrder.get(b.key);
    return 0;
  });
  return rows;
}
w.A8Parts={list,str,norm,natural,stock,price,models,prepare,fit,assess,select};
})(window);

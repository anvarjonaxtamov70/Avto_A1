'use strict';
(function(root,factory){
  const core=factory();
  if(typeof module==='object'&&module.exports)module.exports=core;
})(typeof window==='object'?window:globalThis,function(){
  const ENDPOINT='https://avtoa1shop-default-rtdb.firebaseio.com/products.json?orderBy=%22%24key%22&limitToLast=60';
  const FALLBACK_ENDPOINT=ENDPOINT.replace('limitToLast=60','limitToFirst=60');
  const MAX_BYTES=2*1024*1024;
  const clean=(v,max=200)=>typeof v==='string'?v.trim().slice(0,max):'';
  const numeric=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())?Number(v):null;
  function rows(raw){return raw&&typeof raw==='object'?Object.values(raw):[];}
  function photo(v){
    if(typeof v!=='string'||v.length>2048)return '';
    try{
      const u=new URL(v);
      if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
      if(!['i.ibb.co','ibb.co','i.postimg.cc','postimg.cc','firebasestorage.googleapis.com','storage.googleapis.com'].includes(u.hostname))return '';
      return u.href;
    }catch(_){return '';}
  }
  // Match the real Mini App model slug contract. Only explicitly assigned
  // categories from visible products are displayed, never invented stock.
  const MODELS=Object.freeze({
    'gazel-biznes':'Gazel Biznes','gazel-next':'Gazel Next','gazel-eski':'Gazel Eski',
    'volga-2401':'Volga 2401','volga-2410':'Volga 2410','volga-3110':'Volga 3110','volga-31105':'Volga 31105','volga-31029':'Volga 31029','sobol':'Sobol',
    'chevy-damas':'Chevrolet Damas','chevy-cobalt':'Chevrolet Cobalt','chevy-gentra':'Chevrolet Gentra','chevy-lacetti':'Chevrolet Lacetti',
    'chevy-malibu1':'Chevrolet Malibu 1','chevy-malibu2':'Chevrolet Malibu 2','chevy-tracker2':'Chevrolet Tracker 2','chevy-nexia3':'Chevrolet Nexia 3',
    'chevy-spark':'Chevrolet Spark','chevy-onix':'Chevrolet Onix','chevy-captiva1':'Chevrolet Captiva 1','chevy-captiva2':'Chevrolet Captiva 2','chevy-captiva3':'Chevrolet Captiva 3','chevy-captiva4':'Chevrolet Captiva 4',
    'chevy-labo':'Chevrolet Labo','chevy-matiz':'Chevrolet Matiz','chevy-epica':'Chevrolet Epica',
    'daewoo-nexia1':'Daewoo Nexia 1','daewoo-nexia2':'Daewoo Nexia 2','daewoo-matiz':'Daewoo Matiz','daewoo-tico':'Daewoo Tico',
    'uaz-patriot':'UAZ Patriot','uaz-hunter':'UAZ Hunter'
  });
  function categories(p){
    return [...new Set([p.category,...rows(p.categories)].filter(x=>typeof x==='string'&&Object.prototype.hasOwnProperty.call(MODELS,x)))];
  }
  function groups(items){
    const counts=new Map();
    for(const p of items)for(const slug of p.categories||[])counts.set(slug,(counts.get(slug)||0)+1);
    return [...counts].map(([slug,count])=>({slug,count,name:MODELS[slug]})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
  }
  function stock(p){
    if(p.product_type==='razmerli'){
      const sizes=rows(p.sizes);
      if(!sizes.length)return null;
      const values=sizes.map(s=>numeric(s?.stock));
      if(values.some(n=>n===null||n<0))return null;
      return values.some(n=>n>0);
    }
    const n=numeric(p.stock);
    return n===null||n<0?null:n>0;
  }
  function summarize(raw){
    const report={rows:0,draft:0,invalidId:0,missingName:0,duplicateId:0,eligible:0};
    const seen=new Set();
    for(const p of rows(raw)){
      if(!p||typeof p!=='object'||Array.isArray(p))continue;
      report.rows++;
      if(p.is_draft){report.draft++;continue;}
      const id=numeric(p.id);
      if(!Number.isSafeInteger(id)||id<=0){report.invalidId++;continue;}
      if(!clean(p.name)){report.missingName++;continue;}
      if(seen.has(id)){report.duplicateId++;continue;}
      seen.add(id);report.eligible++;
    }
    return report;
  }
  // A full recent window can consist exclusively of drafts. Probe the oldest
  // bounded window only when the recent one has no eligible items. Never expose
  // drafts, widen the read to the whole DB, or present it as a complete catalog.
  async function loadSelection(fetcher,signal){
    const read=async url=>boundedJSON(await fetcher(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-cache'}));
    const raw=await read(ENDPOINT);
    if(raw!==null&&typeof raw!=='object')throw Error('invalid catalog shape');
    const current=project(raw);
    if(current.length||summarize(raw).rows<60)return current;
    const older=await read(FALLBACK_ENDPOINT);
    if(older!==null&&typeof older!=='object')throw Error('invalid catalog shape');
    return project(older);
  }
  function project(raw,now=Date.now()){
    const out=[],seen=new Set();
    for(const p of rows(raw).reverse()){
      if(!p||typeof p!=='object'||Array.isArray(p)||p.is_draft)continue;
      const id=numeric(p.id),name=clean(p.name);
      if(!Number.isSafeInteger(id)||id<=0||seen.has(id)||!name)continue;
      seen.add(id);
      const price=numeric(p.price),old=numeric(p.oldPrice),flash=numeric(p.flashUntil);
      const expired=flash!==null&&flash>0&&flash<=now;
      const validPrice=price!==null&&price>0&&price<=500000000;
      const images=[...new Set([p.img,...rows(p.images).slice(0,5),p.image].map(photo).filter(Boolean))].slice(0,3);
      const image=images[0]||'';
      out.push({id,name,categories:categories(p),code:clean(p.code,80),image,images,available:stock(p),price:validPrice&&!expired?price:null,new:p.badge==='new',hot:p.badge==='hot',promo:validPrice&&!expired&&old!==null&&old>price});
      if(out.length>=60)break;
    }
    return out;
  }
  function select(items,filter,category='all',inStock=false){
    return items.filter(p=>(!inStock||p.available===true)&&(category==='all'||p.categories?.includes(category))&&(filter==='all'||p[filter]===true));
  }
  async function boundedJSON(response){
    if(!response.ok)throw Error('catalog unavailable');
    if(Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('catalog too large');
    if(!response.body?.getReader)throw Error('stream unavailable');
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let text='',bytes=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.byteLength;
        if(bytes>MAX_BYTES){await reader.cancel();throw Error('catalog too large');}
        text+=decoder.decode(value,{stream:true});
      }
      text+=decoder.decode();
      return JSON.parse(text);
    }finally{reader.releaseLock();}
  }
  return {project,select,groups,categories,photo,boundedJSON,summarize,loadSelection,ENDPOINT,FALLBACK_ENDPOINT};
});

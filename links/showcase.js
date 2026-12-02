'use strict';
(function(root,factory){
  const core=factory();
  if(typeof module==='object'&&module.exports)module.exports=core;
  else if(root.document)core.mount(root);
})(typeof window==='object'?window:globalThis,function(){
  const ENDPOINT='https://avtoa1shop-default-rtdb.firebaseio.com/products.json?orderBy=%22%24key%22&limitToLast=60';
  const MAX_BYTES=2*1024*1024;
  const BOT='https://t.me/AvtoA1_bot';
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
      const image=[p.img,...rows(p.images).slice(0,5),p.image].map(photo).find(Boolean)||'';
      out.push({id,name,code:clean(p.code,80),image,available:stock(p),price:validPrice&&!expired?price:null,new:p.badge==='new',hot:p.badge==='hot',promo:validPrice&&!expired&&old!==null&&old>price});
      if(out.length>=60)break;
    }
    return out;
  }
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[’‘ʻʼ\`']/g,'').replace(/\s+/g,' ').trim();
  function select(items,filter,query){
    const words=normalize(query).split(' ').filter(Boolean);
    return items.filter(p=>(filter==='all'||p[filter]===true)&&words.every(w=>normalize(p.name+' '+p.code).includes(w)));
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
  function mount(w){
    const d=w.document,section=d.getElementById('showcase'),grid=d.getElementById('showcase-grid'),status=d.getElementById('showcase-status'),controls=d.getElementById('showcase-controls'),query=d.getElementById('showcase-query'),more=d.getElementById('showcase-more');
    if(!section||!grid||!status||!controls||!query||!more)return;
    const tabs=[...controls.querySelectorAll('[data-filter]')];
    const dict={
      uz:{idle:'Katalogni ko‘rish uchun do‘konni oching.',loading:'Mahsulotlar yuklanmoqda…',error:'Hozir vitrina yuklanmadi. To‘liq katalogni Telegramda oching.',empty:'Ushbu tanlovda mahsulot topilmadi.',found:n=>n+' ta mahsulot tanlovda',available:'Mavjud',missing:'Tugagan',unknown:'Mavjudligini aniqlang',price:'Narxini do‘konda aniqlang',money:' so‘m',open:'Do‘konni ochish',search:'Nomi yoki artikuli',image:'Rasm mavjud emas'},
      ru:{idle:'Откройте магазин для просмотра каталога.',loading:'Загрузка товаров…',error:'Витрина сейчас недоступна. Откройте полный каталог в Telegram.',empty:'В этой подборке ничего не найдено.',found:n=>'Товаров в подборке: '+n,available:'В наличии',missing:'Нет в наличии',unknown:'Уточните наличие',price:'Уточните цену в магазине',money:' сум',open:'Открыть магазин',search:'Название или артикул',image:'Нет фото'}
    };
    let items=[],phase='idle',filter='all',limit=6,started=false;
    const locale=()=>d.documentElement.lang==='ru'?'ru':'uz';
    function node(tag,cls,text){const el=d.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
    function card(p,t){
      const a=node('a','showcase-card');a.href=BOT;
      const media=node('div','showcase-media');
      const fallback=node('span','showcase-image-fallback',t.image);media.append(fallback);
      if(p.image){
        const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
        img.addEventListener('load',()=>{fallback.hidden=true;},{once:true});
        img.addEventListener('error',()=>img.remove(),{once:true});img.src=p.image;media.append(img);
      }
      const body=node('div','showcase-info');body.append(node('h3','',p.name));
      if(p.code)body.append(node('small','showcase-code',p.code));
      body.append(node('span','showcase-stock',p.available===true?t.available:p.available===false?t.missing:t.unknown));
      const price=p.price===null?t.price:new Intl.NumberFormat(locale()==='ru'?'ru-RU':'uz-UZ',{maximumFractionDigits:2}).format(p.price)+t.money;
      body.append(node('strong','showcase-price',price),node('span','showcase-cta',t.open+' →'));
      a.append(media,body);return a;
    }
    function render(){
      const t=dict[locale()];query.placeholder=t.search;
      tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
      if(phase!=='ready'){
        status.textContent=t[phase];
        controls.hidden=true;more.hidden=true;grid.replaceChildren();return;
      }
      controls.hidden=false;
      const found=select(items,filter,query.value);
      status.textContent=found.length?t.found(found.length):t.empty;
      const fragment=d.createDocumentFragment();
      found.slice(0,limit).forEach(p=>fragment.append(card(p,t)));
      grid.replaceChildren(fragment);more.hidden=found.length<=limit;
    }
    async function load(){
      if(started)return;started=true;phase='loading';render();
      const controller=new AbortController();
      const timeout=w.setTimeout(()=>controller.abort(),6500);
      try{
        const response=await w.fetch(ENDPOINT,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-cache'});
        items=project(await boundedJSON(response));phase='ready';
      }catch(_){phase='error';}
      finally{w.clearTimeout(timeout);render();}
    }
    tabs.forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;limit=6;render();}));
    let inputTimer;
    query.addEventListener('input',()=>{w.clearTimeout(inputTimer);inputTimer=w.setTimeout(()=>{limit=6;render();},100);});
    more.addEventListener('click',()=>{limit+=6;render();});
    new MutationObserver(render).observe(d.documentElement,{attributes:true,attributeFilter:['lang']});
    if('IntersectionObserver'in w){
      const observer=new w.IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();load();}},{rootMargin:'240px'});
      observer.observe(section);
    }else load();
  }
  return {project,select,photo,boundedJSON,mount,ENDPOINT};
});

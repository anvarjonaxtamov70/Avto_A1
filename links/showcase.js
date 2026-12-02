'use strict';
(function(root,factory){
  const core=factory();
  if(typeof module==='object'&&module.exports)module.exports=core;
  else if(root.document)core.mount(root);
})(typeof window==='object'?window:globalThis,function(){
  const ENDPOINT='https://avtoa1shop-default-rtdb.firebaseio.com/products.json?orderBy=%22%24key%22&limitToLast=60';
  const FALLBACK_ENDPOINT=ENDPOINT.replace('limitToLast=60','limitToFirst=60');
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
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[’‘ʻʼ\`']/g,'').replace(/\s+/g,' ').trim();
  function select(items,filter,query,category='all',inStock=false){
    const words=normalize(query).split(' ').filter(Boolean);
    return items.filter(p=>{
      if((inStock&&p.available!==true)||(category!=='all'&&!p.categories?.includes(category))||(filter!=='all'&&p[filter]!==true))return false;
      if(!words.length)return true;
      const haystack=normalize(p.name+' '+p.code+' '+(p.categories||[]).map(x=>MODELS[x]||'').join(' '));
      return words.every(w=>haystack.includes(w));
    });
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
    const d=w.document,section=d.getElementById('showcase'),grid=d.getElementById('showcase-grid'),status=d.getElementById('showcase-status'),controls=d.getElementById('showcase-controls'),query=d.getElementById('showcase-query'),more=d.getElementById('showcase-more'),models=d.getElementById('showcase-models'),retry=d.getElementById('showcase-retry');
    if(!section||!grid||!status||!controls||!query||!more||!models||!retry)return;
    const dialog=d.getElementById('showcase-detail'),detailBody=d.getElementById('showcase-detail-body'),detailClose=d.getElementById('showcase-detail-close');
    let detailItem=null,detailTrigger=null;
    const tabs=[...controls.querySelectorAll('[data-filter]')];
    const dict={
      uz:{idle:'Katalogni ko‘rish uchun do‘konni oching.',loading:'Mahsulotlar yuklanmoqda…',error:'Hozir vitrina yuklanmadi. To‘liq katalogni Telegramda oching.',empty:'Ushbu tanlovda mahsulot topilmadi.',unavailable:'Vitrina hozir bo‘sh. To‘liq katalogni Telegramda ko‘ring.',allModels:'Barcha modellar',hint:n=>'Boshqa filtrlarda '+n+' ta mos mahsulot bor.',retry:'Qayta yuklash',found:n=>n+' ta mahsulot tanlovda',available:'Mavjud',missing:'Tugagan',unknown:'Mavjudligini aniqlang',price:'Narxini do‘konda aniqlang',money:' so‘m',open:'Batafsil',models:'Avtomobil modellari',article:'Artikul',search:'Nomi, modeli yoki artikuli',image:'Rasm mavjud emas'},
      ru:{idle:'Откройте магазин для просмотра каталога.',loading:'Загрузка товаров…',error:'Витрина сейчас недоступна. Откройте полный каталог в Telegram.',empty:'В этой подборке ничего не найдено.',unavailable:'Витрина пока пуста. Полный каталог в Telegram.',allModels:'Все модели',hint:n=>'В других фильтрах найдено: '+n+'.',retry:'Повторить загрузку',found:n=>'Товаров в подборке: '+n,available:'В наличии',missing:'Нет в наличии',unknown:'Уточните наличие',price:'Уточните цену в магазине',money:' сум',open:'Подробнее',models:'Модели автомобилей',article:'Артикул',search:'Название, модель или артикул',image:'Нет фото'}
    };
    const stockOnly=d.getElementById('showcase-instock'),hint=d.getElementById('showcase-hint'),clear=d.getElementById('showcase-clear');
    let items=[],phase='idle',filter='all',category='all',limit=6,started=false,inStock=false;
    const locale=()=>d.documentElement.lang==='ru'?'ru':'uz';
    let modelItems=null,modelLocale='',cardLocale='';
    const visibleCards=new Map();
    // Keep existing visible nodes in place; appending or narrowing a selection
    // must not restart their images, animations, or focus.
    function renderCards(found,t){
      const next=found.slice(0,limit),ids=new Set(next.map(p=>p.id));
      if(cardLocale!==locale()){
        visibleCards.clear();grid.replaceChildren();cardLocale=locale();
      }
      for(const [id,el] of visibleCards){
        if(!ids.has(id)){el.remove();visibleCards.delete(id);}
      }
      let cursor=grid.firstElementChild;
      for(const p of next){
        let el=visibleCards.get(p.id);
        if(!el){el=card(p,t);visibleCards.set(p.id,el);}
        if(el!==cursor)grid.insertBefore(el,cursor);
        cursor=el.nextElementSibling;
      }
    }
    function clearCards(){visibleCards.clear();grid.replaceChildren();}

    function node(tag,cls,text){const el=d.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
    function stockText(p,t){return p.available===true?t.available:p.available===false?t.missing:t.unknown;}
    const moneyFormat={};
    function priceText(p,t){
      if(p.price===null)return t.price;
      const lang=locale();
      moneyFormat[lang]??=new Intl.NumberFormat(lang==='ru'?'ru-RU':'uz-UZ',{maximumFractionDigits:2});
      return moneyFormat[lang].format(p.price)+t.money;
    }
    function mediaFor(p,t,detail=false){
      const media=node('div',detail?'detail-media':'showcase-media');
      const fallback=node('span','showcase-image-fallback',t.image);media.append(fallback);
      if(p.image){
        const img=node('img');img.alt='';img.loading=detail?'eager':'lazy';img.decoding='async';img.referrerPolicy='no-referrer';
        media.classList.add('image-pending');fallback.hidden=true;
        const candidates=p.images?.length?p.images:[p.image];
        let index=0;
        const loaded=()=>{
          media.classList.remove('image-pending');fallback.hidden=true;
          img.removeEventListener('error',failed);
        };
        const failed=()=>{
          if(!media.isConnected)return;
          if(++index<candidates.length){img.src=candidates[index];return;}
          media.classList.remove('image-pending');fallback.hidden=false;
          img.removeEventListener('load',loaded);img.remove();
        };
        img.addEventListener('load',loaded,{once:true});
        img.addEventListener('error',failed);
        media.append(img);img.src=candidates[index];
      }
      return media;
    }
    function renderDetail(){
      if(!detailItem||!detailBody)return;
      const p=detailItem,t=dict[locale()],title=node('h3','',p.name);title.id='showcase-detail-title';
      const info=node('div','detail-info');
      info.append(title);
      if(p.code)info.append(node('p','detail-code',t.article+': '+p.code));
      info.append(node('strong','detail-price',priceText(p,t)),node('p','detail-stock',stockText(p,t)));
      if(p.categories.length)info.append(node('p','detail-models',t.models+': '+p.categories.map(x=>MODELS[x]).join(', ')));
      detailBody.replaceChildren(mediaFor(p,t,true),info);
    }
    function card(p,t){
      const a=node('a','showcase-card');a.href=BOT;
      const body=node('div','showcase-info');body.append(node('h3','',p.name));
      if(p.code)body.append(node('small','showcase-code',p.code));
      body.append(node('span','showcase-stock',stockText(p,t)));
      body.append(node('strong','showcase-price',priceText(p,t)),node('span','showcase-cta',t.open+' →'));
      a.append(mediaFor(p,t),body);
      if(dialog&&detailBody&&detailClose&&typeof dialog.showModal==='function'){
        a.setAttribute('aria-haspopup','dialog');
        a.addEventListener('click',event=>{
          if(event.button!==0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||dialog.open)return;
          detailItem=p;detailTrigger=a;renderDetail();
          try{dialog.showModal();event.preventDefault();}catch(_){detailItem=null;detailTrigger=null;}
        });
      }
      return a;
    }
    if(dialog&&detailClose){
      detailClose.addEventListener('click',()=>dialog.close());
      dialog.addEventListener('close',()=>{
        if(detailTrigger?.isConnected)detailTrigger.focus({preventScroll:true});
        else query.focus({preventScroll:true});
        detailItem=null;detailTrigger=null;detailBody?.replaceChildren();
      });
    }
    function renderModels(t){
      if(modelItems===items&&modelLocale===locale()){
        for(const b of models.children)b.setAttribute('aria-pressed',String(b.dataset.model===category));
        return;
      }
      modelItems=items;modelLocale=locale();
      const options=groups(items);
      if(category!=='all'&&!options.some(x=>x.slug===category))category='all';
      models.hidden=options.length===0;
      const list=[{slug:'all',name:t.allModels},...options];
      models.replaceChildren(...list.map(x=>{const b=node('button','showcase-model',x.name);b.type='button';b.dataset.model=x.slug;b.setAttribute('aria-pressed',String(x.slug===category));return b;}));
    }
    function render(){
      const t=dict[locale()];query.placeholder=t.search;
      if(stockOnly)stockOnly.setAttribute('aria-pressed',String(inStock));
      if(hint){hint.hidden=true;hint.textContent='';}
      if(clear)clear.hidden=true;
      retry.textContent=t.retry;retry.hidden=phase!=='error'&&!(phase==='ready'&&items.length===0);
      tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
      if(phase!=='ready'){
        status.textContent=t[phase];
        controls.hidden=true;more.hidden=true;clearCards();return;
      }
      controls.hidden=items.length===0;
      if(!items.length){status.textContent=t.unavailable;clearCards();more.hidden=true;return;}
      renderModels(t);
      const found=select(items,filter,query.value,category,inStock);
      const filtered=filter!=='all'||category!=='all'||inStock;
      if(!found.length&&filtered){
        const broader=select(items,'all',query.value);
        if(hint&&broader.length){hint.hidden=false;hint.textContent=t.hint(broader.length);}
        if(clear)clear.hidden=false;
      }
      status.textContent=found.length?t.found(found.length):t.empty;
      renderCards(found,t);more.hidden=found.length<=limit;
    }
    async function load(){
      if(started)return;started=true;phase='loading';render();
      const controller=new AbortController();
      const timeout=w.setTimeout(()=>controller.abort(),6500);
      try{
        items=await loadSelection(w.fetch.bind(w),controller.signal);phase='ready';
      }catch(_){phase='error';}
      finally{w.clearTimeout(timeout);render();}
    }
    let inputTimer=0,composing=false;
    const flushInput=()=>{if(inputTimer){w.clearTimeout(inputTimer);inputTimer=0;limit=6;}};
    models.addEventListener('click',event=>{const b=event.target.closest('button[data-model]');if(!b||!models.contains(b))return;flushInput();category=b.dataset.model;limit=6;render();const next=[...models.children].find(x=>x.dataset.model===category);next?.focus({preventScroll:true});});
    retry.addEventListener('click',()=>{if(phase==='loading')return;flushInput();started=false;filter='all';category='all';inStock=false;limit=6;query.value='';load();});
    stockOnly?.addEventListener('click',()=>{flushInput();inStock=!inStock;limit=6;render();});
    clear?.addEventListener('click',()=>{flushInput();filter='all';category='all';inStock=false;limit=6;render();query.focus({preventScroll:true});});
    tabs.forEach(b=>b.addEventListener('click',()=>{flushInput();filter=b.dataset.filter;limit=6;render();}));
    function scheduleSearch(){
      w.clearTimeout(inputTimer);
      inputTimer=w.setTimeout(()=>{inputTimer=0;limit=6;render();},100);
    }
    query.addEventListener('compositionstart',()=>{composing=true;flushInput();});
    query.addEventListener('compositionend',()=>{composing=false;scheduleSearch();});
    query.addEventListener('input',event=>{if(!composing&&!event.isComposing)scheduleSearch();});
    more.addEventListener('click',()=>{flushInput();const previous=limit,focused=d.activeElement===more;limit+=6;render();if(focused&&more.hidden)grid.children[previous]?.focus({preventScroll:true});});
    new MutationObserver(()=>{flushInput();render();if(dialog?.open){detailTrigger=visibleCards.get(detailItem?.id)||detailTrigger;renderDetail();}}).observe(d.documentElement,{attributes:true,attributeFilter:['lang']});
    if('IntersectionObserver'in w){
      const observer=new w.IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();load();}},{rootMargin:'240px'});
      observer.observe(section);
    }else load();
  }
  return {project,select,groups,categories,photo,boundedJSON,summarize,loadSelection,mount,ENDPOINT,FALLBACK_ENDPOINT};
});

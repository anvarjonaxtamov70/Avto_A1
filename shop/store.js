'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const endpoint = 'https://avtoa1shop-default-rtdb.firebaseio.com/products.json';
  const text = {
    uz:{location:'Samarqand • Yangi zapchast bozori, 19-sektor, 2-do‘kon',top:'Avto ehtiyot qismlari katalogi',catalog:'Katalog',contact:'Aloqa',account:'Shaxsiy kabinet',cart:'Savat',hero:'Mashina uchun kerakli har bir detal.',heroSub:'Gazel va boshqa avtomobillar uchun ehtiyot qismlar. Kerakli mahsulotni katalogdan toping.',browse:'Katalogni ochish →',telegram:'Telegram bot',s1:'Keng assortiment',s1sub:'Gazel va boshqa modellar',s2:'Yagona katalog',s2sub:'Do‘kon bazasidan narxlar',s3:'Samarqanddagi do‘kon',s3sub:'19-sektor, 2-do‘kon',collection:'MAHSULOTLAR',catalogSub:'Nomi yoki artikuli orqali qidiring.',search:'Mahsulot nomi yoki artikul',sortDefault:'Standart tartib',sortAsc:'Narx: arzon → qimmat',sortDesc:'Narx: qimmat → arzon',stockAll:'Barcha mahsulotlar',stockYes:'Faqat mavjud',loading:'Katalog yuklanmoqda…',retry:'Qayta urinish',more:'Yana ko‘rsatish',help:'Kerakli detalni topolmadingizmi?',helpSub:'Do‘konimiz bilan bog‘laning yoki mavjud savdo ilovasidan foydalaning.',address:'Do‘kon manzili',shop:'Asosiy savdo ilovasi ↗',privacy:'Maxfiylik siyosati',product:'Mahsulot',cartNote:'Bu qurilmadagi xarid ro‘yxati. Buyurtma va to‘lov asosiy savdo ilovasida amalga oshiriladi; ro‘yxat avtomatik uzatilmaydi.',copy:'Ro‘yxatni nusxalash',all:'Barchasi',other:'Boshqa',empty:'Mahsulot topilmadi.',error:'Katalogni yuklab bo‘lmadi. Internetni tekshirib qayta urining.',image:'Rasm mavjud emas',code:'Artikul',available:'Mavjud',out:'Tugagan',unknown:'Qoldiqni aniqlashtiring',add:'Savatga +',options:'Variantni tanlash ↗',emptyCart:'Savat bo‘sh.',total:'Taxminiy jami',added:'Savatga qo‘shildi',limit:'Mavjud qoldiqdan oshirib bo‘lmaydi.',copied:'Ro‘yxat nusxalandi.',copyFail:'Nusxalash imkoni bo‘lmadi.',currency:'so‘m',count:'ta mahsulot',unavailable:'Narxni aniqlashtiring',remove:'Kamaytirish',increase:'Ko‘paytirish'},
    ru:{location:'Самарканд • Новый рынок запчастей, сектор 19, магазин 2',top:'Каталог автозапчастей',catalog:'Каталог',contact:'Контакты',account:'Личный кабинет',cart:'Корзина',hero:'Каждая деталь для вашего автомобиля.',heroSub:'Запчасти для Газели и других автомобилей. Найдите нужную деталь в каталоге.',browse:'Открыть каталог →',telegram:'Telegram-бот',s1:'Широкий ассортимент',s1sub:'Газель и другие модели',s2:'Единый каталог',s2sub:'Цены из базы магазина',s3:'Магазин в Самарканде',s3sub:'Сектор 19, магазин 2',collection:'ТОВАРЫ',catalogSub:'Поиск по названию или артикулу.',search:'Название или артикул',sortDefault:'По умолчанию',sortAsc:'Цена: по возрастанию',sortDesc:'Цена: по убыванию',stockAll:'Все товары',stockYes:'Только в наличии',loading:'Загрузка каталога…',retry:'Повторить',more:'Показать ещё',help:'Не нашли нужную деталь?',helpSub:'Свяжитесь с магазином или откройте основное приложение.',address:'Адрес магазина',shop:'Основное приложение ↗',privacy:'Политика конфиденциальности',product:'Товар',cartNote:'Это список покупок на данном устройстве. Заказ и оплата оформляются в основном приложении; список не переносится автоматически.',copy:'Копировать список',all:'Все',other:'Другие',empty:'Товары не найдены.',error:'Не удалось загрузить каталог. Проверьте интернет и повторите.',image:'Нет изображения',code:'Артикул',available:'В наличии',out:'Нет в наличии',unknown:'Уточните наличие',add:'В корзину +',options:'Выбрать вариант ↗',emptyCart:'Корзина пуста.',total:'Примерная сумма',added:'Добавлено в корзину',limit:'Нельзя превысить остаток.',copied:'Список скопирован.',copyFail:'Не удалось скопировать.',currency:'сум',count:'товаров',unavailable:'Уточните цену',remove:'Уменьшить',increase:'Увеличить'}
  };
  function getStorage(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } }
  function saveStorage(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
  let lang = getStorage('a1_public_lang_v1','uz') === 'ru' ? 'ru' : 'uz';
  const t = key => text[lang][key] || key;
  const brands = ['all','GAZ','Chevrolet','Daewoo','UAZ','other'];
  let brand = 'all', products = [], phase = 'loading', limit = 24, detailId = null, toastTimer;
  const cart = new Map();
  const saved = getStorage('a1_public_list_v1', []);
  if (Array.isArray(saved)) for (const row of saved.slice(0,1000)) {
    if (Array.isArray(row) && Number.isSafeInteger(row[0]) && Number.isInteger(row[1]) && row[1] > 0 && row[1] <= 9999) cart.set(row[0], row[1]);
  }
  const node = (tag, cls, value) => {const n=document.createElement(tag); if(cls)n.className=cls; if(value!==undefined)n.textContent=value;return n;};
  const button = (label,cls,handler) => {const b=node('button',cls,label);b.type='button';b.addEventListener('click',handler);return b;};
  const link = (label,cls,href) => {const a=node('a',cls,label);a.href=href;return a;};
  const string = v => typeof v === 'string' ? v.trim().slice(0,2000) : '';
  const number = v => ((typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) && Number(v)>=0) ? Number(v) : null;
  const values = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
  const fold = v => String(v).normalize('NFKC').toLowerCase().replace(/[’‘ʻʼ]/g,"'");
  const money = v => v === null ? t('unavailable') : new Intl.NumberFormat(lang==='ru'?'ru-RU':'uz-UZ',{maximumFractionDigits:0}).format(v)+' '+t('currency');
  function imageUrl(value) {
    if(typeof value!=='string' || value.length>4096)return null;
    try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password ? u.href:null;} catch (_) {return null;}
  }
  function normalize(raw) {
    if (!raw || typeof raw!=='object' || raw.is_draft || raw.id===undefined || raw.id===null || String(raw.id).trim()==='') return null;
    const id=Number(raw.id), name=string(raw.name);
    if(!Number.isSafeInteger(id)||!name)return null;
    const cats=values(raw.categories).map(string).filter(Boolean);
    if(string(raw.category))cats.push(string(raw.category));
    const model=string(raw.model), marque=string(raw.brand);
    const hints=fold([marque,model,...cats].join(' '));
    const matches=[];
    if(/gaz|газ|volga|волга|sobol|соболь/.test(hints))matches.push('GAZ');
    if(/chev|шевроле/.test(hints))matches.push('Chevrolet');
    if(/daewoo|дэу|деу/.test(hints))matches.push('Daewoo');
    if(/uaz|уаз/.test(hints))matches.push('UAZ');
    const variant=raw.product_type==='razmerli';
    const sizes=values(raw.sizes);
    const stock=variant ? (sizes.length?sizes.reduce((sum,s)=>sum+(number(s&&s.stock)??0),0):null) : number(raw.stock);
    let price=number(raw.price);
    const old=number(raw.oldPrice), expiry=number(raw.flashUntil);
    if(expiry!==null&&expiry>0&&expiry<=Date.now()&&old!==null&&price!==null&&old>price)price=old;
    return {id,name,price,stock,variant,code:string(raw.code),desc:string(raw.desc),model,marque,brands:matches.length?matches:['other'],search:fold([name,raw.code,marque,model,...cats].join(' ')),images:[...new Set([raw.img,...values(raw.images)].map(imageUrl).filter(Boolean))].slice(0,4)};
  }
  function canAdd(p) {return !p.variant && p.stock!==null && p.stock>=1 && p.price!==null;}
  function picture(p,cls,lazy=false) {
    const box=node('div',cls);
    const placeholder=node('div','fallback','◇ '+t('image'));box.append(placeholder);
    if(!p.images.length)return box;
    const img=node('img');img.alt=p.name;img.loading=lazy?'lazy':'eager';img.decoding='async';img.referrerPolicy='no-referrer';
    let attempt=0;
    function next(){if(attempt>=p.images.length){img.remove();return;}img.src=p.images[attempt++];}
    img.addEventListener('error',next);
    box.append(img);next();return box;
  }
  function availability(p) { return p.stock===null?t('unknown'):p.stock>0?t('available'):t('out'); }
  function action(p) {
    if(p.variant)return link(t('options'),'btn secondary','../');
    const b=button(t('add'),'btn',()=>add(p.id));b.disabled=!canAdd(p);return b;
  }
  function card(p) {
    const el=node('article','product');
    const photo=button('','picture',()=>openDetail(p.id));photo.setAttribute('aria-label',p.name);
    const pic=picture(p,'',true);while(pic.firstChild)photo.append(pic.firstChild);
    const body=node('div','product-body');
    body.append(node('div','meta',[p.marque,p.model,p.code].filter(Boolean).join(' · ')),button(p.name,'product-title',()=>openDetail(p.id)),node('span','availability'+(p.stock===null||p.stock<=0?' out':''),availability(p)),node('div','price',money(p.price)),action(p));
    el.append(photo,body);return el;
  }
  function renderChips(){
    $('chips').replaceChildren(...brands.map(b=>{
      const el=button(b==='all'?t('all'):b==='other'?t('other'):b,'chip',()=>{brand=b;limit=24;renderChips();render();});
      el.setAttribute('aria-pressed',String(brand===b));return el;
    }));
  }
  function filtered(){
    const query=fold($('search').value.trim()).split(/\s+/).filter(Boolean);
    let list=products.filter(p=>(brand==='all'||p.brands.includes(brand))&&($('stock').value!=='yes'||p.stock>0)&&query.every(q=>p.search.includes(q)));
    if($('sort').value!=='default'){
      const direction=$('sort').value==='asc'?1:-1;
      list=list.slice().sort((a,b)=>a.price===null?(b.price===null?0:1):b.price===null?-1:direction*(a.price-b.price));
    }return list;
  }
  function render(){
    const list=filtered(), ready=phase==='ready';
    $('status').hidden=ready&&list.length>0;
    $('status').textContent=t(phase==='error'?'error':phase==='loading'?'loading':'empty');
    $('retry').hidden=phase!=='error';
    $('result-count').textContent=ready?list.length+' '+t('count'):'';
    $('more').hidden=!ready||list.length<=limit;
    $('grid').replaceChildren(...(ready?list.slice(0,limit).map(card):[]));
  }
  function openDetail(id){
    const p=products.find(v=>v.id===id);if(!p)return;
    detailId=id;
    const image=picture(p,'detail-image');
    image.style.position='relative';image.style.minHeight='180px';
    const img=image.querySelector('img');if(img){img.style.maxHeight='270px';img.style.width='100%';img.style.objectFit='contain';}
    $('detail-body').replaceChildren(image,node('h3','',p.name),node('div','meta',[p.marque,p.model,p.code?t('code')+': '+p.code:''].filter(Boolean).join(' · ')),node('p','availability',availability(p)),node('p','price',money(p.price)),node('p','',p.desc),action(p));
    if(!$('detail').open)$('detail').showModal();
  }
  function notify(key){clearTimeout(toastTimer);$('toast').textContent=t(key);$('toast').hidden=false;toastTimer=setTimeout(()=>{$('toast').hidden=true;},2200);}
  function persist(){saveStorage('a1_public_list_v1',[...cart]);$('count').textContent=[...cart.values()].reduce((a,b)=>a+b,0);}
  function add(id){
    const p=products.find(v=>v.id===id);if(!p||!canAdd(p))return;
    const next=(cart.get(id)||0)+1;if(next>Math.min(9999,Math.floor(p.stock))){notify('limit');return;}
    cart.set(id,next);persist();notify('added');if($('cart').open)renderCart();
  }
  function cartLines(){return [...cart].map(([id,qty])=>({p:products.find(x=>x.id===id),id,qty}));}
  function renderCart(){
    const lines=cartLines();let total=0, incomplete=false;
    const rows=lines.map(({p,id,qty})=>{
      const row=node('div','cart-row'), desc=node('div'), q=node('div','qty');
      if(p&&p.price!==null&&p.stock!==null&&qty<=p.stock&&!p.variant)total+=p.price*qty;else incomplete=true;
      desc.append(node('strong','',p?p.name:'#'+id),node('p','',p?money(p.price):t('unknown')));
      const minus=button('−','',()=>{if(qty<=1)cart.delete(id);else cart.set(id,qty-1);persist();renderCart();});minus.setAttribute('aria-label',t('remove'));
      const plus=button('+','',()=>add(id));plus.setAttribute('aria-label',t('increase'));plus.disabled=!p||!canAdd(p)||qty>=Math.min(9999,Math.floor(p.stock));
      q.append(minus,node('span','',qty),plus);row.append(desc,q);return row;
    });
    $('cart-body').replaceChildren(...(rows.length?rows:[node('p','note',t('emptyCart'))]));
    $('total').textContent=t('total')+': '+money(incomplete?null:total);
    $('copy').disabled=!lines.length||phase!=='ready';
  }
  async function copyList(){
    const lines=cartLines();const output=['AVTO A1',...lines.map(({p,id,qty})=>(p?p.name:'#'+id)+(p&&p.code?' ('+p.code+')':'')+' × '+qty)].join('\n');
    try {await navigator.clipboard.writeText(output);notify('copied');}
    catch(_){notify('copyFail');}
  }
  function applyLanguage(){
    document.documentElement.lang=lang;
    document.querySelectorAll('[data-i]').forEach(el=>{el.textContent=t(el.dataset.i);});
    $('search').placeholder=t('search');$('search').setAttribute('aria-label',t('search'));
    $('sort').setAttribute('aria-label',t('sortDefault'));$('stock').setAttribute('aria-label',t('stockAll'));
    $('lang').textContent=lang==='uz'?'RU':'UZ';renderChips();render();
    if($('cart').open)renderCart();if($('detail').open&&detailId!==null)openDetail(detailId);
  }
  async function load(){
    phase='loading';render();
    const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);
    try{
      const response=await fetch(endpoint,{signal:ctl.signal,cache:'no-store',credentials:'omit'});
      if(!response.ok)throw new Error('HTTP '+response.status);
      const raw=await response.json();if(raw!==null&&typeof raw!=='object')throw new Error('Invalid catalog');
      const unique=new Map();
      for(const entry of values(raw)){const p=normalize(entry);if(p&&!unique.has(p.id))unique.set(p.id,p);}
      products=[...unique.values()].reverse();phase='ready';
    }catch(_){products=[];phase='error';}
    finally{clearTimeout(timer);render();if($('cart').open)renderCart();}
  }
  $('lang').addEventListener('click',()=>{lang=lang==='uz'?'ru':'uz';saveStorage('a1_public_lang_v1',lang);applyLanguage();});
  for(const [id,event] of [['search','input'],['sort','change'],['stock','change']])$(id).addEventListener(event,()=>{limit=24;render();});
  $('more').addEventListener('click',()=>{limit+=24;render();});
  $('retry').addEventListener('click',load);
  $('cart-open').addEventListener('click',()=>{renderCart();$('cart').showModal();});
  $('copy').addEventListener('click',copyList);
  persist();applyLanguage();load();
})();

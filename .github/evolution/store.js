(function(w){
'use strict';
const {str,list,models,prepare,fit,assess,select}=w.A8Parts;
const {esc,number,sum,button:B,title,options,row,notice,motion,pager}=w.A8.ui;
const tabs=[['all','Barchasi'],['model','Model'],['fit','Mos qismlar'],['popular','Ommabop'],['promo','Aksiya'],['new','Yangilar'],['recent','Ko‘rilgan'],['saved','Saqlangan']];
const labels={unknown:'Aniqlashtiring',yes:'Katalogga mos',no:'Farq bor'};
const imageUrls=p=>[...new Set([...list(p.images),p.img].filter(v=>typeof v==='string'&&/^https:\/\/[^/\s]+\/\S+$/i.test(v)))].slice(0,16);
const code=x=>str(x.p.code||x.p.article||x.p.sku);
const money=x=>x.amount?sum(x.amount)+(x.p.product_type==='razmerli'?' dan':''):'Narxni so‘rang';
const avail=x=>x.available===null?'Qoldiqni so‘rang':x.available?'Sotuvda bor':'Tugagan';
const nativeRating=x=>w.productRatings?.[x.key];
const rating=x=>{const r=nativeRating(x);return r&&Number(r.avg)>0?'★ '+number(+r.avg)+' · '+number(+r.count||0)+' ta sharh':'Sharhlarni ochish'};
function gallery(x,large){
  const url=imageUrls(x.p)[0];
  let src=url;
  try{if(url&&w._thumb)src=w._thumb(url,large?640:280)}catch{}
  return '<span class="a8-photo">'+(url?'<img loading="lazy" data-original="'+esc(url)+'" decoding="async" src="'+esc(src)+'" alt="'+esc(x.name)+'">':'<span>AVTO A1</span>')+'</span>';
}
function store(root,tab='all',key,current){
  const owner=w.A8.uid(),db=w.A8.read(),tree=w.CATALOG_TREE||[],cars=models(tree);
  let all=[],lookup,car=db.cars[0],query='',sort='',available=false,screen='list',selected,scroll=0,delay,restore=null;
  const $=s=>root.querySelector(s);
  const persist=()=>{if(!w.A8.save(db,owner))notice(root,'Tanlov faqat shu ochiq oynada saqlanadi.',true)};
  const wishList=()=>typeof wishlist!=='undefined'&&Array.isArray(wishlist)?wishlist:Array.isArray(w.wishlist)?w.wishlist:[];
  const saved=()=>wishList().map(String);
  const carName=slug=>cars.find(x=>x.slug===slug)?.name||slug;
  const vehicle=c=>[carName(c.model),c.year,c.engine,c.modification,c.fuel].filter(Boolean).join(' · ');
  const badge=x=>'<span class="a8-fit '+fit(x,car)+'">'+esc(car?labels[fit(x,car)]:'Avtomobil tanlang')+'</span>';
  const refresh=()=>{
    const source=w.productsDB||[];
    all=prepare(source,tree);
    lookup=new Map(all.map(x=>[x.key,x]));
  };
  refresh();
  const remember=()=>{
    const value=query.trim().slice(0,70);
    if(!value||!owner||/\d{9,}/.test(value))return;
    db.queries=[value,...db.queries.filter(q=>q!==value)].slice(0,6);persist();
  };
  const shell=(heading,html,back=false)=>{
    clearTimeout(delay);
    root.innerHTML=title(heading,back)+'<div class="a8-body">'+html+'</div>';
    $('.a8-body').scrollTop=0;
    root.querySelector('[data-do="'+(back?'back':'exit')+'"]')?.focus({preventScroll:true});
  };
  let removed=null,fromPart=null;
  function vehiclePanel(){
    if(!car)return '<section class="a8-garage"><small>MENING GARAJIM</small><h2>Qaysi mashina uchun?</h2><p>Modelni tanlang. Yil va dvigatel bo‘yicha moslikni tekshiring.</p>'+B('car','＋ Avtomobil tanlash','','primary')+'</section>';
    let total=0,yes=0;
    for(const x of all)if(x.matched.has(car.model)){total++;if(fit(x,car)==='yes')yes++}
    return '<section class="a8-garage"><small>FAOL AVTOMOBIL</small><h2>'+esc(carName(car.model))+'</h2><p>'+
      esc([car.year||'Yil kiritilmagan',car.engine||'Dvigatel kiritilmagan',car.modification,car.fuel].filter(Boolean).join(' · '))+
      '</p><div class="a8-actions">'+B('car','Avtomobillar · '+db.cars.length)+B('editCar','Tahrirlash',0)+'</div>'+
      '<div class="a8-totals">'+esc(total)+' ta model bo‘yicha · '+esc(yes)+' ta katalogga mos</div></section>';
  }
  function carForm(index=-1){
    screen='car';
    const editing=db.cars[index];
    const makes=[...new Map(cars.map(m=>[m.brand,m.make]))];
    const garage='<p class="a8-caption">GARAJ · '+db.cars.length+'/8</p>'+
      (removed?'<div class="a8-actions" role="status">Avtomobil o‘chirildi.'+B('undoCar','Tiklash')+'</div>':'')+
      db.cars.map((c,i)=>'<div class="a8-saved">'+B('choose',(i?'':'✓ ')+vehicle(c),i,'',i===0)+'<div class="a8-actions">'+B('editCar','Tahrirlash',i)+B('removeCar','O‘chirish',i)+'</div></div>').join('');
    if(!editing&&db.cars.length>=8){shell('Avtomobillarim',garage+'<p>Garaj to‘ldi. Yangi mashina uchun joy bo‘shating.</p>',true);return}
    shell(editing?'Tahrirlash':'Avtomobillarim',(editing?'':garage)+
      '<form id="a8Car"><h2>'+(editing?'Avtomobil ma’lumotlari':'Avtomobil qo‘shish')+'</h2>'+
      '<label>Marka<select required name="brand">'+options([['','Markani tanlang'],...makes])+'</select></label>'+
      '<label>Model<select required name="model"><option value="">Modelni tanlang</option></select></label>'+
      '<label>Yil<input name="year" type="number" inputmode="numeric" min="1900" max="'+(new Date().getFullYear()+1)+'" placeholder="Masalan, 2022"></label>'+
      '<label>Dvigatel<input name="engine" maxlength="40" placeholder="Masalan, ZMZ 405"></label>'+
      '<label>Modifikatsiya<input name="modification" maxlength="48" placeholder="Kuzov yoki model indeksi"></label>'+
      '<label>Yoqilg‘i<select name="fuel">'+options([['','Belgilanmagan'],...['Benzin','Dizel','Metan','Propan','Elektr','Gibrid'].map(v=>[v,v])])+'</select></label>'+
      '<p>Marka va model majburiy. Qo‘shimcha belgilar katalogda yetishmasa, moslikni sotuvchidan aniqlashtiring.</p>'+
      '<button class="primary">Garajga saqlash</button></form>',true);
    const form=$('form');
    form.elements.brand.onchange=()=>{form.elements.model.innerHTML=options([['','Modelni tanlang'],...cars.filter(m=>m.brand===form.elements.brand.value).map(m=>[m.slug,m.name])])};
    if(editing){
      form.elements.brand.value=editing.brand;form.elements.brand.onchange();
      for(const k of ['model','year','engine','modification','fuel'])form.elements[k].value=editing[k]??'';
    }
    form.onsubmit=e=>{
      e.preventDefault();if(!current())return;
      const v=Object.fromEntries(new FormData(form));
      if(!cars.some(x=>x.slug===v.model&&x.brand===v.brand))return;
      for(const k of Object.keys(v))v[k]=v[k].trim().replace(/\s+/g,' ');
      const fingerprint=c=>['brand','model','year','engine','modification','fuel'].map(k=>str(c[k]).toLowerCase().replace(/\s+/g,'')).join('|');
      if(db.cars.some((c,i)=>i!==index&&fingerprint(c)===fingerprint(v)))return notice(root,'Bu avtomobil garajda bor.',true);
      if(!editing&&db.cars.length>=8)return notice(root,'Avval bitta avtomobilni o‘chiring.',true);
      if(editing)db.cars[index]=v;else db.cars.unshift(v);
      removed=null;car=db.cars[0];
      if(fromPart){const x=fromPart;fromPart=null;persist();return detail(x)}
      tab='model';scroll=0;
      if(index>0)carForm();else home();
      persist();
    };
  }
  function card(x){
    return '<article class="a8-card"><button type="button" data-do="detail" data-key="'+esc(x.key)+'">'+gallery(x,false)+
      '<strong lang="ru">'+esc(x.name)+'</strong><small>'+esc(code(x)||avail(x))+'</small><b>'+esc(money(x))+'</b></button>'+
      (car?badge(x):'')+'<div class="a8-actions">'+B('compare',db.compare.includes(x.key)?'✓ Tanlandi':'Solishtir',x.key,'',db.compare.includes(x.key))+
      '<button type="button" data-do="wish" data-key="'+esc(x.key)+'" aria-label="Saqlash" aria-pressed="'+saved().includes(x.key)+'">♡</button></div></article>';
  }
  function renderList(initial=24){
    if(screen!=='list')return;
    const keys=tab==='recent'?db.recent:tab==='saved'?saved():[];
    const rows=select(all,{tab,car,query,sort,available,keys},w._smartMatch);
    const note=tab==='fit'?'Faqat katalogdagi belgilar mos tushgan detallar. Xariddan oldin OEM kodini tekshiring.':
      tab==='model'?'Model bo‘yicha tanlandi. Texnik belgilarni tekshiring.':
      tab==='popular'?'Sotuv soni, so‘ng sharhlar soni va do‘kon tartibi bo‘yicha.':
      tab==='new'?'Kiritilgan vaqti ma’lum detallar.':'';
    $('[data-count]').textContent=rows.length+' ta detal';
    $('[data-hint]').textContent=note;
    const area=$('[data-list]');area.replaceChildren();
    if(!rows.length){
      area.innerHTML='<div class="a8-state"><h3>'+(all.length?'Detal topilmadi':'Katalog hali bo‘sh')+'</h3>'+
        '<p>'+(tab==='fit'?'Moslik tasdiqlanmagan bo‘lishi mumkin. Model bo‘yicha ham ko‘ring.':'Boshqa nom, artikul yoki filtrni sinang.')+'</p>'+
        B('reset','Filtrlarni tozalash')+B('ask','Sotuvchidan so‘rash')+'</div>';
    }else pager(root,rows,card,initial);
  }
  function home(back=false){
    screen='list';
    shell('Garaj', vehiclePanel()+'<div class="a8-actions">'+B('compared','Taqqoslash · '+db.compare.length)+'</div>'+
      '<form class="a8-query"><input name="q" type="search" aria-label="Detal izlash" placeholder="Nom, OEM, artikul, shtrix-kod" value="'+esc(query)+'" autocomplete="off" maxlength="80"><button aria-label="Izlash">→</button></form>'+
      (db.queries.length?'<div class="a8-rail">'+db.queries.map((q,i)=>B('query',q,i)).join('')+B('clearQuery','Tarixni tozalash')+'</div>':'')+
      '<div class="a8-rail" aria-label="Katalog filtrlari">'+tabs.map(([k,v])=>B('tab',v,k,'',tab===k)).join('')+'</div>'+
      '<div class="a8-actions"><select aria-label="Saralash" name="sort">'+options([['','Tavsiya'],['asc','Arzonidan'],['desc','Qimmatidan'],['az','A–Z'],['stock','Qoldiq bo‘yicha']],sort)+'</select>'+B('available','Sotuvda bor','','',available)+'</div>'+
      '<div class="a8-row"><strong data-count role="status"></strong>'+B('refresh','Yangilash')+'</div><p data-hint></p><div data-list class="a8-grid"></div>'+
      '<div class="a8-actions">'+B('trust','Yetkazish va kafolat')+B('contact','Manzil va aloqa')+'</div>'+
      '<div class="a8-actions">'+B('notifs','Xabarlar')+B('cart','Savatga o‘tish','','primary')+'</div>');
    const input=$('[name=q]');
    input.oninput=()=>{clearTimeout(delay);query=input.value;delay=setTimeout(renderList,130)};
    $('form').onsubmit=e=>{e.preventDefault();query=input.value;remember();home();};
    $('[name=sort]').onchange=e=>{sort=e.target.value;renderList()};
    renderList(back&&restore?restore.count:24);
    if(back&&restore){
      const btn=Array.from(root.querySelectorAll('[data-do=detail]')).find(el=>el.dataset.key===restore.key);
      btn?.focus({preventScroll:true});
    }
    restore=null;
    const active=$('[data-do=tab][aria-pressed=true]');
    if(active)active.parentElement.scrollLeft=active.offsetLeft-active.parentElement.offsetLeft-14;
    $('.a8-body').scrollTop=back?scroll:0;
  }
  function facts(x){
    const p=x.p,technical=p.specs||p.specifications;
    const oem=list(p.oem).map(str).filter(Boolean).join(', ');
    const entries=technical&&typeof technical==='object'?Object.entries(technical).filter(([_,v])=>str(v)).slice(0,20):[];
    return row('Ishlab chiqaruvchi',str(p.manufacturer||p.maker||p.factory))+
      row('Artikul',code(x))+row('OEM',oem)+row('Turi',str(p.partType||p.originality)||(p.isOriginal===true?'Original':p.isOriginal===false?'Analog':''))+
      row('Model',[...x.matched].map(carName).join(', '))+row('Kelib chiqishi',str(p.origin))+
      ['engine','modification','fuel','yearFrom','yearTo'].filter(k=>str(p[k])).map(k=>row(({engine:'Dvigatel',modification:'Modifikatsiya',fuel:'Yoqilg‘i',yearFrom:'Yildan',yearTo:'Yilgacha'})[k],p[k])).join('')+row('Birlik',str(p.unit)||'Dona')+row('Mavjudlik',avail(x))+row('Kafolat',str(p.warranty||p.guarantee))+
      entries.map(([k,v])=>row(k,str(v))).join('');
  }
  function detail(x){
    if(!x){home();notice(root,'Detal katalogda qolmagan.',true);return}
    screen='detail';selected=x;
    db.recent=[x.key,...db.recent.filter(v=>v!==x.key)].slice(0,20);
    if(owner)persist();
    const p=x.p,urls=imageUrls(p);
    const variants=p.product_type==='razmerli'||x.matched.size>1;
    const check=assess(x,car);
    const quick=!variants&&x.available>0&&x.amount>0&&(!car||check.state==='yes');
    const desc=str(p.descUz||p.desc);
    shell('Detal','<div class="a8-detail">'+(urls.length?'<button type="button" data-do="zoom" aria-label="Rasmni kengaytirish">'+gallery(x,true)+'<small>1 / '+urls.length+' · Kattalashtirish</small></button>':'')+
      '<h2 lang="ru">'+esc(x.name)+'</h2><div class="a8-actions"><strong class="a8-price">'+esc(money(x))+'</strong>'+badge(x)+'</div>'+
      (car?'<aside class="a8-reason"><strong>'+esc(vehicle(car))+'</strong><p>'+esc(check.reason)+'</p>'+(check.edit?B('editCar','Ma’lumotni to‘ldirish',0):'')+'</aside>':'')+
      '<p lang="uz">'+esc(desc&&desc!=='Tavsif kiritilmagan'?desc:'Tavsif kiritilmagan. Sotuvchidan batafsil ma’lumot oling.')+'</p>'+
      '<div class="a8-actions">'+B('reviews',rating(x))+B('share','Telegramda ulashish')+'</div>'+
      '<h3>Xususiyatlar</h3>'+facts(x)+
      '<div class="a8-actions">'+B('compare',db.compare.includes(x.key)?'Tanlandi ✓':'Taqqoslash',x.key,'',db.compare.includes(x.key))+B('compared','Solishtirish · '+db.compare.length)+'</div>'+
      '<div class="a8-actions">'+B('trust','Kafolat shartlari')+B('ask','Mosligini so‘rash')+'</div>'+
      '<div class="a8-dock">'+(quick?B('add','＋ Savatga',x.key,'primary'):'')+B('native',variants?'Variantni tanlash':'Mahsulot kartasi','',quick?'':'primary')+B('cart','Savat')+'</div></div>',true);
    motion($('.a8-detail'),[{transform:'translateY(14px)',opacity:.5},{transform:'none',opacity:1}]);
  }
  function comparison(){
    const chosen=db.compare.map(k=>lookup.get(k)).filter(Boolean);
    screen='compare';
    shell('Taqqoslash',chosen.length?'<div class="a8-compare">'+chosen.map(x=>'<article class="a8-card">'+B('detail',x.name,x.key)+badge(x)+row('Narx',money(x))+facts(x)+B('compare','Olib tashlash',x.key)+'</article>').join('')+'</div>':'<p class="a8-state">Kartalardagi «Solishtir» orqali 3 tagacha detal tanlang.</p>',true);
  }
  function add(x,el){
    const p=w.productsDB?.find(p=>p&&String(p.id)===x?.key);
    const live=prepare([p],tree)[0];
    if(!live||live.p.product_type==='razmerli'||live.matched.size>1||live.available<=0||!live.amount||live.amount!==x.amount||(car&&fit(live,car)!=='yes')){
      refresh();detail(lookup.get(x.key));notice(root,'Narx, qoldiq yoki moslikni qayta tekshiring.',true);return;
    }
    if(!owner||!current())return notice(root,'Avval hisobga kiring.',true);
    const model=live.matched.size?carName([...live.matched][0]):'Universal';
    const cartKey=x.key+'||'+model;
    if(!w.addToCartWithOptions(cartKey))return;
    motion($('.a8-dock [data-do=cart]'),[{transform:'scale(.94)'},{transform:'translateY(-4px) scale(1.05)'},{transform:'none'}],390);
    motion(el,[{transform:'scale(.93)'},{transform:'scale(1)'}]);
    el.textContent='✓ Qo‘shildi';el.disabled=true;
    setTimeout(()=>{el.textContent='＋ Savatga';el.disabled=false},550);
  }
  function action(b){
    if(!current())return;
    const a=b.dataset.do,k=b.dataset.key,x=lookup.get(k);
    switch(a){
      case 'back':if(fromPart){const x=fromPart;fromPart=null;return detail(x)}home(true);motion($('[data-list]'),[{opacity:.55},{opacity:1}]);return;
      case 'car':return carForm();
      case 'editCar':fromPart=screen==='detail'?selected:null;if(db.cars[+k])carForm(+k);return;
      case 'removeCar':
        if(!db.cars[+k])return;
        removed={at:+k,value:db.cars.splice(+k,1)[0]};car=db.cars[0];
        if(!car&&['fit','model'].includes(tab))tab='all';
        carForm();persist();return;
      case 'undoCar':
        if(!removed||db.cars.length>=8)return;
        db.cars.splice(removed.at,0,removed.value);removed=null;car=db.cars[0];carForm();persist();return;
      case 'choose':removed=null;db.cars.unshift(...db.cars.splice(+k,1));car=db.cars[0];tab='model';scroll=0;home();persist();return;
      case 'refresh':{
        const previous=lookup;refresh();renderList();
        for(const btn of root.querySelectorAll('[data-do=detail]')){
          const id=btn.dataset.key;
          if(previous.has(id)&&previous.get(id).amount!==lookup.get(id)?.amount)
            motion(btn.querySelector('b'),[{transform:'translateY(6px)',opacity:.3},{transform:'none',opacity:1}],350);
        }
        return;
      }
      case 'clearQuery':db.queries=[];home();persist();return;
      case 'query':query=db.queries[+k];home();return;
      case 'reset':query='';tab='all';available=false;sort='';refresh();home();return;
      case 'tab':
        if(!car&&['fit','model'].includes(k))return carForm();
        {
          const old=$('[data-do=tab][aria-pressed=true]')?.getBoundingClientRect().left;
          tab=k;scroll=0;sort='';home();
          const active=$('[data-do=tab][aria-pressed=true]');
          motion(active,[{transform:'scale(.92)'},{transform:'none'}]);
          const indicator=document.createElement('span');indicator.className='a8-indicator';active.appendChild(indicator);
          const dx=(old??0)-active.getBoundingClientRect().left;
          motion(indicator,[{transform:'translateX('+dx+'px)'},{transform:'translateX(0)'}],300);
          return;
        }
      case 'available':available=!available;b.setAttribute('aria-pressed',available);renderList();return;
      case 'detail':if(screen==='list'){scroll=$('.a8-body').scrollTop;restore={key:k,count:root.querySelectorAll('[data-do=detail]').length};remember()}return detail(x);
      case 'compared':return comparison();
      case 'compare':{
        if(!x)return;
        if(db.compare.includes(k))db.compare=db.compare.filter(v=>v!==k);
        else{
          if(db.compare.length>=3)return notice(root,'3 ta detal tanlangan. Avval bittasini olib tashlang.',true);
          db.compare.push(k);
        }
        if(screen==='compare')comparison();
        else{
          const yes=db.compare.includes(k);
          b.setAttribute('aria-pressed',yes);b.textContent=yes?'✓ Tanlandi':'Solishtir';
          $('[data-do=compared]').textContent='Taqqoslash · '+db.compare.length;
        }
        persist();return;
      }
      case 'wish':
        if(!x||!owner)return notice(root,'Avval hisobga kiring.',true);
        w.toggleWishlist(null,wishList().find(v=>String(v)===k)??x.p.id);
        b.setAttribute('aria-pressed',saved().includes(k));
        motion(b,[{transform:'scale(.8)'},{transform:'scale(1.13)'},{transform:'none'}]);
        if(tab==='saved')renderList();return;
      case 'add':return add(x,b);
      case 'zoom':w.openZoom(imageUrls(selected.p),0);return;
      case 'native':case 'reviews':
        if(!w.productsDB?.some(p=>p&&!p.is_draft&&String(p.id)===selected.key))return notice(root,'Detal endi mavjud emas.',true);
        if(w._modalStack?.[w._modalStack.length-1]==='productModal'&&String(document.getElementById('pm-buy-btn')?.dataset.id)===selected.key){
          w.closeModal();
        }else{
          w.openProduct(selected.p.id);
          if(typeof activeModal!=='undefined'&&activeModal==='productModal'){
            (w._modalStack=w._modalStack||[]).push('a8Panel');
            root.parentNode.style.display='none';
          }
        }
        if(a==='reviews')setTimeout(()=>document.getElementById('pm-review-section')?.scrollIntoView({block:'start'}),260);return;
      case 'share':{
        const href=new URL('https://anvarjonaxtamov70.github.io/Avto_A1/');
        href.searchParams.set('a1part',selected.key);
        const url='https://t.me/share/url?url='+encodeURIComponent(href.href)+'&text='+encodeURIComponent(selected.name+' · Avto A1');
        if(w.Telegram?.WebApp?.openTelegramLink)w.Telegram.WebApp.openTelegramLink(url);
        else w.open(url,'_blank','noopener');return;
      }
      case 'cart':w.openModal('cartModal');return;
      case 'notifs':w.Phase2?.openNotifs();return;
      case 'contact':case 'trust':w.openModal(a==='trust'?'trustModal':'contactModal');return;
      case 'ask':w.ShopInfo?.openTg('Assalomu alaykum! '+(screen==='detail'?selected.name+' '+code(selected):query)+' '+(car?vehicle(car):'')+' uchun mos detalni aniqlashtirmoqchiman.');return;
    }
  }
  root.onkeydown=e=>{
    if(e.key==='Escape'){e.preventDefault();if(screen==='list')w.closeModal();else home(true)}
  };
  root.onclick=e=>{
    const btn=e.target.closest('button[data-do]');if(!btn)return;
    if(btn.dataset.do==='exit'){w.closeModal();return}
    try{action(btn)}catch{notice(root,'Amal bajarilmadi. Qayta urinib ko‘ring.',true)}
  };
  root.addEventListener('error',e=>{
    if(e.target.tagName==='IMG'){
      const img=e.target,original=img.dataset.original;
      if(original&&original!==img.getAttribute('src')){delete img.dataset.original;img.src=original;return}
      img.replaceWith(document.createTextNode('Rasm ochilmadi'));
    }
  },true);
  if(tab==='detail'){tab='all';detail(lookup.get(key))}
  else if(!car&&['model','fit'].includes(tab))carForm();
  else home();
}
w.A8.store=store;
})(window);

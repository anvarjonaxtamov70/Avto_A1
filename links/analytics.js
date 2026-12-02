'use strict';
(() => {
  const id=document.querySelector('meta[name="avtoa1-analytics-id"]')?.content.trim();
  // Deliberately disabled until an owner supplies their real GA4 measurement ID.
  if(!/^G-[A-Z0-9]{6,20}$/.test(id||''))return;
  const panel=document.getElementById('analytics-preferences');
  const notice=document.getElementById('analytics-notice');
  const button=document.getElementById('analytics-toggle');
  if(!panel||!notice||!button)return;
  const key='avtoa1.links.analytics-consent';
  let enabled=false;
  let initialized=false;
  try{enabled=localStorage.getItem(key)==='yes';}catch(_){}
  const disabledKey='ga-disable-'+id;
  window[disabledKey]=!enabled;
  const labels={
    uz:{notice:'Sayt tashriflari va havola bosishlarini Google Analytics orqali hisoblashga ruxsat berishingiz mumkin. Tanlov ixtiyoriy.',on:'Statistikani o‘chirish',off:'Statistikaga ruxsat berish'},
    ru:{notice:'Вы можете разрешить Google Analytics измерять посещения и переходы по ссылкам. Это необязательно.',on:'Отключить статистику',off:'Разрешить статистику'}
  };
  function update(){
    const copy=labels[document.documentElement.lang]||labels.uz;
    notice.textContent=copy.notice;
    button.textContent=enabled?copy.on:copy.off;
    button.setAttribute('aria-pressed',String(enabled));
  }
  const canonical=document.querySelector('link[rel="canonical"]')?.href||location.origin+location.pathname;
  const destinations=new Map([
    ['https://t.me/AvtoA1_bot','retail_bot'],
    ['https://t.me/AvtoA1_optum_bot','wholesale_bot'],
    ['tel:+998882893030','phone'],
    ['https://t.me/anvaraxtamov2004','telegram_contact'],
    ['https://www.instagram.com/avto_a1.uz/','instagram'],
    ['https://maps.app.goo.gl/z64T78S5SNaTe4dQ7?g_st=ic','google_maps'],
    ['https://yandex.ru/maps?whatshere%5Bzoom%5D=17&whatshere%5Bpoint%5D=66.896171,39.608561&si=7kbyreaarzbzkfn6rfnajphkbw','yandex_maps']
  ]);
  function send(name,params={}){
    if(!enabled||!initialized||typeof window.gtag!=='function')return;
    window.gtag('event',name,{send_to:id,page_location:canonical,...params});
  }
  function initialize(){
    if(!enabled)return;
    window[disabledKey]=false;
    if(!initialized){
      window.dataLayer=window.dataLayer||[];
      window.gtag=function(){window.dataLayer.push(arguments);};
      window.gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});
      window.gtag('js',new Date());
      window.gtag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:canonical,page_referrer:'',cookie_prefix:'avtoa1_links',cookie_path:new URL(canonical).pathname});
      initialized=true;
      const script=document.createElement('script');
      script.async=true;
      script.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);
      document.head.append(script);
    }else{
      window.gtag('consent','update',{analytics_storage:'granted'});
    }
    send('page_view',{page_title:'AVTO A1',page_referrer:''});
  }
  button.addEventListener('click',()=>{
    enabled=!enabled;
    try{localStorage.setItem(key,enabled?'yes':'no');}catch(_){}
    if(enabled)initialize();
    else{
      window[disabledKey]=true;
      if(initialized)window.gtag('consent','update',{analytics_storage:'denied'});
    }
    update();
  });
  document.addEventListener('click',event=>{
    const link=event.target instanceof Element?event.target.closest('a[href]'):null;
    const destination=link&&destinations.get(link.getAttribute('href'));
    if(destination)send('avtoa1_outbound',{destination});
  },{passive:true});
  new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  update();
  panel.hidden=false;
  if(enabled)initialize();
})();

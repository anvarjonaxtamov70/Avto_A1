(async()=>{
'use strict';
const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
const panel=()=>$('#a8Panel');
const status=document.body.dataset;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(x,label)=>{if(!x)throw Error(label)};
const click=s=>{ok($(s),s);$(s).click()};
const go=(a,k)=>click('#a8Panel [data-do="'+a+'"]'+(k===undefined?'':'[data-key="'+k+'"]'));
const field=(name,v)=>{const el=$('#a8Panel [name="'+name+'"]');ok(el,name);el.value=v;el.dispatchEvent(new Event('change'))};
const until=async(selector)=>{for(let i=0;i<70&&!$(selector);i++)await wait(35);ok($(selector),selector)};
const layout=label=>{
  const el=$('#a8Panel .a8-body');ok(el&&el.clientWidth>0,label+' hidden');
  ok(el.scrollWidth<=el.clientWidth+1,label+' overflow '+el.scrollWidth+'/'+el.clientWidth);
};
try{
  ok(!window.A8.store&&!window.A8.report,'lazy');
  ok($('#stories-list').tabIndex===0,'stories');
  ok(!$('#pm-title + .a8-entry')&&!A8.read&&!A8.save,'no vehicle controls or history');
  ok(!document.body.textContent.includes('A1 Garaj'),'no garage');
  A8.load('store');A8.load('report');ok(!panel(),'no store or nonadmin report');
  const link=$('#main-menu .a8-entry button');
  ok(link&&all('#main-menu button').length===1,'only shared product');
  window.openProduct=id=>window.opened=id;
  productsDB[0].hidden=true;link.click();ok(!window.opened,'hidden link');delete productsDB[0].hidden;
  link.click();ok(window.opened===1,'native detail');
  ok(_smartMatch('456-22')[0].id===1&&_smartMatch('radiatr')[0].id===1,'native search');
  ok(addToCartWithOptions('1||Gazel Next')&&cart['1||Gazel Next']===1,'native cart');
  ok(!window.A8.report&&!$('script[src*="garage."]'),'no extra downloads');
  window.currentUser='test';window.priv=true;
  click('#adminModal .a8-entry button');await until('select[name=report]');layout('report');
  ok($('.a8-hero h2').textContent==='100','revenue');
  ok(all('.a8-bars i').length===30,'chart');
  go('filter','buy');ok(all('.a8-line').length>0,'buy');
  field('report','duplicates');ok(all('.a8-line').length===2,'duplicate');
  field('report','out');ok(all('.a8-line').length===2,'stock');
  window.priv=false;go('reload');ok(window.fetches===1,'admin loss');
  window.priv=true;window.fail=true;go('reload');await until('.a8-error');
  window.fail=false;go('reload');await until('select[name=report]');
  status.a8Test='pass';
}catch(e){status.a8Test='failed '+String(e.message).slice(0,80)}
})();

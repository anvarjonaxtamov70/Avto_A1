const routes = `productModal pmz compareModal a1RateModal cartModal
trustModal checkoutModal coSheet coPayModal orderDetailModal
profileEditModal addressesModal addAddressModal map-picker-overlay addr-name-overlay
myCarModal contactModal pfxTierModal p2NotifModal p2CashbackModal
p2WarrantyModal p2AchievementsModal p2AnalyticsModal aiChatModal a1sv
a5-ov a5-vw a5-cr a1doc a1acct
adminModal a8Panel addProductModal editModal scanner-overlay
aiBulkModal adminInventoryModal bulkDiscountModal adminDraftsModal adminOrdersModal
adminOrderSheetModal adminOrderPickModal adminChatModal adminStatsModal adminCustomersModal
customerDetailModal broadcastModal adminStoriesModal storyComposerModal a1sv-ins
bannerAdminModal bannerComposerModal brandManagerModal brandEditModal cardStyleModal
shopInfoModal login-screen p2-unlock vipc-up rv-nudge
a1-saved`.split(/\s+/);
// Isolated Chrome motion fixtures. No Firebase, external media or user data.
const body=document.body;
const make=(id,cls='')=>{
  const el=document.createElement('div');el.id=id;el.className=cls;return el;
};
const visible=el=>getComputedStyle(el).display!=='none';
const ok=(b,msg)=>{if(!b)throw Error(msg)};
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const flush=async()=>{await Promise.resolve();await Promise.resolve()};
function sample(el,enter){
  const a=el.getAnimations().find(x=>x instanceof Animation && !x.animationName && !x.transitionProperty);
  if(reduced()){ok(!a,'unexpected animation');return}
  ok(a,'no animation');
  a.pause();
  const points=[0,.5,1].map(p=>{
    a.currentTime=a.effect.getTiming().duration*p;
    return Number(getComputedStyle(el).opacity);
  });
  const [x,y,z]=points;
  ok(enter?x<y&&y<z:x>y&&y>z,'opacity '+points.join('/'));
  if(a.onfinish)a.onfinish();
  else a.cancel();
}
async function surface(id){
  const modal=id.endsWith('Modal')||id==='a8Panel';
  const el=make(id,modal && id!=='productModal'?'modal-standard':'');
  const toggle=({'pmz':'open','a1doc':'on','p2-unlock':'show','vipc-up':'show'})[id];
  const remove=id==='scanner-overlay'||id==='a1-saved';
  if(id==='a1-saved'){el.id='';el.className=id}
  if(id==='a1KeyDone')el.hidden=true;
  if(id==='login-screen')el.className='login-overlay hidden';
  function set(on){
    if(remove){if(!on)A1Motion.remove(el);return}
    if(toggle)el.classList.toggle(toggle,on);
    else if(id==='a1KeyDone')el.hidden=!on;
    else if(id==='login-screen')el.classList.toggle('hidden',!on);
    else el.style.display=on?'flex':'none';
  }
  body.append(el);
  set(true);await flush();
  ok(visible(el),'hidden on open');sample(el,true);
  set(false);await flush();
  if(!reduced()){
    ok(visible(el),'early removal');
    ok(getComputedStyle(el).pointerEvents==='none','intercepts tap');
  }
  sample(el,false);
  ok(!el.isConnected||!visible(el),'still open');
  if(!remove){
    set(true);await flush();sample(el,true);
    set(false);await flush();
    const exit=el.getAnimations().find(a=>a.onfinish);
    if(exit)exit.currentTime=90;
    set(true);await flush();
    if(exit)exit.onfinish();
    ok(visible(el)&&!el.hasAttribute('data-a1-out'),'stale exit');
  }
  el.remove();
}
function sheet(id){
  const avatar=id.startsWith('a5');
  const el=make(avatar?'':id,avatar?id:'');
  const account=id==='a1acct',addr=id==='addr-name-overlay';
  const child=account?make('','aa-sheet'):addr?make('addr-name-sheet'):null;
  if(child)el.append(child);
  if(account)el.classList.add('on');
  if(addr)el.style.display='flex';
  body.append(el);
  const prop=account?'in':avatar?'on':'show';
  const target=child||el;
  const value=()=>child?getComputedStyle(target).transform:getComputedStyle(target).opacity;
  const initial=value();
  for(const on of [true,false]){
    el.classList.toggle(prop,on);
    value();
    const anim=target.getAnimations().filter(a=>a.transitionProperty);
    if(!reduced())ok(anim.length>0,'transition missing '+on);
    for(const a of anim)a.finish();
    ok((value()!==initial)===on,'bad endpoint '+on);
  }
  el.remove();
}
function stories(id){
  const el=make(id,'on'),card=make('','a1sv-card');
  body.append(el);
  if(id==='a1sv'){
    S.bg=make('','a1sv-bg');S.foot=make('','a1sv-foot');
    el.append(S.bg,S.foot,card);S.open=true;S.card=card;
    openAnim('test');
    sample(card,true);
    hideNow();
    sample(card,false);
    ok(!S.open,'story exit');
  }else{
    INS.el=el;INS.dim=make('','in-dim');INS.sheet=make('','in-sheet');
    INS.sheet.innerHTML='<div class="in-th"></div><div class="in-tt"><span></span></div>';
    el.append(INS.dim,INS.sheet);
    openInsights({cat:'test'},'v',false);
    for(const on of [true,false]){
      if(!on)insHideNow();
      if(reduced())continue;
      const a=INS.sheet.getAnimations().at(-1);
      ok(a&&a.effect.getKeyframes()[0].transform!==a.effect.getKeyframes().at(-1).transform,'insights');
      a.finish();if(a.onfinish)a.onfinish();
    }
    ok(!el.classList.contains('on'),'insights exit');
  }
  el.remove();
}
async function navigation(){
  const low=make('adminModal','modal-standard'),high=make('adminOrdersModal','modal-standard');
  low.style.display='flex';
  body.append(low);await flush();sample(low,true);
  high.style.display='flex';low.style.display='none';body.append(high);
  await flush();
  if(!reduced()){
    ok(getComputedStyle(low).opacity==='1'&&visible(low),'storefront exposed');
    ok(getComputedStyle(high).opacity==='0','top entry');
    for(const a of low.getAnimations())if(a.onfinish)a.onfinish();
  }
  sample(high,true);
  ok(!visible(low),'lower not released');
  high.style.display='none';low.style.display='flex';await flush();
  ok(getComputedStyle(low).opacity==='1','backdrop on return');
  sample(high,false);low.remove();high.remove();
  const area=make('content-area');body.append(area);
  for(const id of sectionIds){
    const el=make(id,'animate-slide-up');area.append(el);
    for(const back of [false,true]){A1Motion.section(el,back);sample(el,true)}
    el.remove();
  }
  area.remove();
  const card=make('productModal'),info=make('','pm-info-section');
  card.append(info);body.append(card);card.style.display='flex';await flush();sample(card,true);
  A1Motion.product(card);sample(info,true);card.remove();
  body.dataset.sections=String(sectionIds.length);
}
async function run(){
  ok(routes.length===61&&new Set(routes).size===61,'inventory');
  const results=[];
  for(const id of routes.concat(['a1KeyDone','search'])){
    try{
      if(id==='search'){
        const box=make('','search-input-container'),panel=make('a1s-panel'),home=make('content-area');
        body.append(box,panel,home);
        for(const on of [true,false]){
          A1Motion.beforeSearch();body.classList.toggle('a1s-empty',on);body.classList.toggle('a1-srch',on);
          A1Motion.search(on);sample(on?panel:home,true);
        }
      }else if(['a1sv','a1sv-ins'].includes(id))stories(id);
      else if(['a5-ov','a5-cr','a5-vw','rv-nudge','a1acct','addr-name-overlay'].includes(id))sheet(id);
      else await surface(id);
      results.push(id);
    }catch(e){body.dataset.fault=(body.dataset.fault||'')+id+' '+e.message+'; '}
  }
  body.dataset.motion=String(results.length);
  await navigation();
}
window.onload=()=>run().catch(e=>body.dataset.fault=e.message);

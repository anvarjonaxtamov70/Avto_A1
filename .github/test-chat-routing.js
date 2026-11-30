'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a);
  assert.ok(a>=0&&b>a);return html.slice(a,b);
}
const csrc=extract('    window.sendOrderMessage = async () => {','// =====================================\n    // ADMIN: MIJOZ');
const asrc=extract('    window.sendAdminMessage = async () => {','    function openAdminStats()');
const cancel=extract('window._renderOrderCancel = function (o) {','window.cancelMyOrder = async');
const rows=extract('window._odItemsHTML = function (o) {','// ==========================================\n// 📦 2.');
function deferred(){let resolve,reject;const p=new Promise((a,b)=>{resolve=a;reject=b});return {p,resolve,reject};}
async function main(){
  const events=[],toasts=[],inputs={'od-chat-input':{value:'first'},'admin-chat-input':{value:'reply'},'od-cancel-box':{innerHTML:''}};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  let write=deferred();
  const ctx={currentOpenOrderId:'o1',currentAdminChatUid:'777000111',currentAdminChatOrderId:'o1',document:{getElementById:id=>inputs[id]},db:{ref:p=>({push:v=>{events.push({p,v});return write.p},set:async v=>events.push({p,v})})},showToast:m=>toasts.push(m),escHtml:esc,escTg:esc,tgProxySend:async v=>events.push({tg:v}),console};
  ctx.window=ctx;ctx.currentUser='customer';ctx.allFetchedOrders=[{uI:'777000111',id:'o1',code:'CODE'}];
  vm.createContext(ctx);vm.runInContext(csrc,ctx);vm.runInContext(asrc,ctx);vm.runInContext(cancel,ctx);vm.runInContext(rows,ctx);
  const p=ctx.sendOrderMessage();await ctx.sendOrderMessage();assert.equal(events.length,1);
  write.reject(Error('offline'));await p;assert.equal(inputs['od-chat-input'].value,'first');assert.equal(toasts.length,1);
  write=deferred();const p2=ctx.sendOrderMessage();inputs['od-chat-input'].value='new draft';write.resolve();await p2;assert.equal(inputs['od-chat-input'].value,'new draft');
  const auth=deferred();ctx._ensureAuth=()=>auth.p;
  const p3=ctx.sendOrderMessage();ctx.currentOpenOrderId='o2';auth.resolve();await p3;assert.equal(events.length,2);
  delete ctx._ensureAuth;write=deferred();const p4=ctx.sendAdminMessage();
  ctx.currentAdminChatUid='777000222';ctx.currentAdminChatOrderId='o2';inputs['admin-chat-input'].value='next draft';write.resolve();await p4;
  assert.equal(events[2].p,'order_chats/777000111/o1');assert.match(events[3].p,/users\/777000111\/phase2\/notifications\/oc_o1_/);assert.equal(events[4].tg.chat_id,'777000111');assert.equal(inputs['admin-chat-input'].value,'next draft');
  const evil="x');alert(1);//";
  ctx._renderOrderCancel({id:evil,status:'kutilmoqda'});
  assert.match(inputs['od-cancel-box'].innerHTML,/onclick="cancelMyOrder\(this\.dataset\.orderId\)"/);
  assert.ok(!inputs['od-cancel-box'].innerHTML.includes( evil ));
  const markup=ctx._odItemsHTML({itemDetails:[{id:'p',name:'Part',qty:'<img src=x onerror=alert(1)>',lineTotal:1}]});
  assert.ok(markup.includes('&lt;img'));assert.ok(!markup.includes('<img src=x'));
  console.log('Chat routing, draft preservation, duplicate send and order XSS regression: OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

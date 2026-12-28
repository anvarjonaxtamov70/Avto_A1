'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {makeSplit,ids}=require('./admin-split.js');
const html=fs.readFileSync('index.html','utf8');
const real=makeSplit(),mock=makeSplit();
for(const [,attrs,body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(real.take(attrs,body))mock.take(attrs,'window.calls.push('+JSON.stringify(attrs)+');');
}
const actual=real.finish(),out=mock.finish();
new vm.Script(actual.code);
assert.equal(makeSplit().take(' id="banner-admin-2026-js"','x'),false);
assert.equal(makeSplit().take(' id="admin-ios-2026b-js"','x'),false);
assert.throws(()=>makeSplit().finish(),/Missing/);
assert.throws(()=>{const a=makeSplit();for(let i=0;i<2;i++)a.take(' id="'+ids[0]+'"','x')},/Duplicate/);
const tick=()=>new Promise(r=>setImmediate(r));
async function run(){
  let requests=[],events={},opens=0,warnings=0,authChange,admin=false;
  const auth={currentUser:{uid:'buyer'},onAuthStateChanged(fn){authChange=fn;}};
  const ctx={calls:[],currentUser:'buyer',firebase:{auth:()=>auth},isAdmin:()=>admin,
    addEventListener(k,f){events[k]=f},openModal(id){assert.equal(id,'adminModal');opens++},
    showToast(){warnings++},document:{currentScript:{getAttribute(){return out.name}},
    addEventListener(k,f){events[k]=f},createElement(){return {remove(){}}},
    head:{appendChild(s){requests.push(s)}}}};
  ctx.window=ctx;
  vm.runInNewContext(out.loader.slice(out.loader.indexOf('>')+1,-9),ctx);
  const click=(nav=true)=>events.click({target:{closest:()=>nav},preventDefault(){},stopImmediatePropagation(){}});
  const deliver=()=>{vm.runInNewContext(out.code,ctx);requests.at(-1).onload()};
  await tick();events.pageshow();events.online();assert.equal(requests.length,0);
  vm.runInNewContext(actual.code,ctx);assert.equal(ctx.calls.length,0);assert.equal(ctx.__a1AdminBits,undefined);
  admin=true;ctx.currentUser='admin';authChange();assert.equal(requests.length,0);
  auth.currentUser={uid:'admin'};authChange();click();click();assert.equal(requests.length,1);
  requests[0].onerror();await tick();assert.equal(warnings,1);assert.equal(opens,0);
  click();assert.equal(requests.length,2);admin=false;authChange();deliver();await tick();
  assert.equal(ctx.calls.length,0);assert.equal(opens,0);
  admin=true;authChange();click();click(false);deliver();await tick();
  assert.equal(opens,0);assert.equal(ctx.calls.length,4);events.online();assert.equal(requests.length,3);
  vm.runInNewContext(out.code,ctx);assert.equal(ctx.calls.length,4);
  ctx.__a1AdminBits=0;ctx.__a1AdminModules=0;ctx.calls=[];requests=[];
  vm.runInNewContext(out.loader.slice(out.loader.indexOf('>')+1,-9),ctx);
  click();authChange();click();await tick();assert.equal(requests.length,1);deliver();await tick();
  assert.equal(opens,1);assert.equal(ctx.calls.length,4);
  console.log('Admin split: buyer, UID mismatch, retry, late logout, cancelled navigation, duplicate clicks and registration passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});

if(process.env.GITHUB_ACTIONS==='true'){
  // Exercise actual module registration, never load the shop or use production credentials.
  const path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'a1-admin-'));
  try{
    fs.mkdirSync(path.join(dir,'assets/js'),{recursive:true});
    fs.writeFileSync(path.join(dir,actual.name),actual.code);
    for(const isAdmin of [false,true]){
      const page=path.join(dir,'index.html');
      fs.writeFileSync(page,`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline' file:; style-src 'unsafe-inline'">
      <body><div id="nav-admin"></div><script>
      window.currentUser='test';window.isAdmin=()=>${isAdmin};
      const user={uid:'test'};
      window.firebase={auth:()=>({currentUser:user,onAuthStateChanged(fn){fn(user)}})};
      window._aoFilterBar=()=>'';window.filterAdminOrders=()=>{};
      window.addEventListener('error',()=>document.body.dataset.error='yes',true);
      window._a1Fault=()=>document.body.dataset.error='yes';
      </script>${actual.loader}<script>
      setTimeout(()=>{
        const loaded=[window._a1BulkThumbs,window.__a6show,window._aoFilterBar.__a8,window.A1Reset&&window.A1Reset.open].filter(Boolean).length;
        const scripts=document.querySelectorAll('script[src]').length;
        document.body.dataset.result=[loaded,scripts].join(',');
      },1800);
      </script>`);
      const dom=execFileSync('google-chrome',['--headless','--disable-gpu','--disable-background-networking','--user-data-dir='+dir+'/profile','--virtual-time-budget=2500','--dump-dom','file://'+page],{timeout:20000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
      const attrs=dom.match(/<body[^>]*>/)[0];
      console.log('Admin module fixture',isAdmin,attrs);
      assert.ok(!attrs.includes('data-error'),attrs);
      assert.ok(attrs.includes('data-result="'+(isAdmin?'4,1':'0,0')+'"'),attrs);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

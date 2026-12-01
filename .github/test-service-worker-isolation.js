'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const scope = 'https://example.github.io/Avto_A1/';
const names = ['a1-v0-shell','a1-v1-shell','a1-v1-assets','a1-v1-build','a1-v10-build','other-app','a1-v1-other','a1-v1-shell-copy'];
const events = {};
const deleted = [];
let claims = 0;
const caches = {keys:async()=>names.slice(),delete:async n=>{deleted.push(n);return true;},open:async()=>({match:async()=>undefined,put:async()=>{},keys:async()=>[]})};
const fetch = async()=>({ok:true,clone(){return this;}});
vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{
  self:{registration:{scope},location:{origin:new URL(scope).origin},clients:{claim:async()=>{claims++;}},addEventListener:(k,f)=>events[k]=f},
  URL,Response,caches,fetch
});
async function event(name,data={}){
  const promises=[];
  events[name]({...data,waitUntil:p=>promises.push(p)});
  await Promise.all(promises);
}
// Execute the actual worker with realistic failure injection and lifetime tracking.
async function cacheResilience(){
  const source=fs.readFileSync('sw.js','utf8');
  const nav=scope;
  const script=scope+'assets/js/01-main.abcdef0123.js';
  const cdn='https://www.gstatic.com/firebasejs/10.0.0/firebase-app-compat.js';
  const live=new Response('live');
  const cached=new Response('cached');
  const fail=async()=>{throw new Error('storage denied');};
  function worker(storage,network){
    const handlers={};
    let claimed=0;
    vm.runInNewContext(source,{
      self:{registration:{scope},location:{origin:new URL(scope).origin},clients:{claim:async()=>{claimed++;}},addEventListener:(k,v)=>handlers[k]=v},
      URL,Response,caches:storage,fetch:network
    });
    return {
      request(url,mode='cors'){
        let response;
        const tasks=[];
        handlers.fetch({request:{url,mode,method:'GET'},respondWith:p=>{response=p;},waitUntil:p=>tasks.push(p)});
        assert.ok(response);
        assert.equal(tasks.length,1,'lifetime must be registered synchronously');
        return {response,done:Promise.all(tasks)};
      },
      async activate(){
        const tasks=[];
        handlers.activate({waitUntil:p=>tasks.push(p)});
        await Promise.all(tasks);
        assert.equal(claimed,1);
      }
    };
  }
  for(const storage of [
    {open:fail,keys:fail},
    {open:async()=>({match:fail,put:fail}),keys:fail},
    {open:async()=>({match:async()=>undefined,put:fail}),keys:async()=>[]}
  ]){
    let networkCalls=0;
    const w=worker(storage,async()=>{networkCalls++;return live;});
    for(const [url,mode] of [[nav,'navigate'],[script,'cors'],[cdn,'cors']]){
      const r=w.request(url,mode);
      assert.equal(await r.response,live);
      await r.done;
    }
    assert.equal(networkCalls,3);
    await w.activate();
  }
  const offline=worker({open:fail},fail);
  const fallback=offline.request(nav,'navigate');
  assert.match(await (await fallback.response).text(),/Internet yo'q/);
  await fallback.done;
  const offlineAsset=offline.request(cdn);
  assert.equal((await offlineAsset.response).status,504);
  await offlineAsset.done;
  const saved=worker({open:async()=>({match:async()=>cached})},fail);
  const savedNav=saved.request(nav,'navigate');
  assert.equal(await savedNav.response,cached);
  await savedNav.done;
  // Cached CDN response must not wait for a slow network or cache write.
  let releaseNetwork,releaseWrite,startedWrite;
  const networkGate=new Promise(resolve=>{releaseNetwork=resolve;});
  const writeGate=new Promise(resolve=>{releaseWrite=resolve;});
  const writeStarted=new Promise(resolve=>{startedWrite=resolve;});
  const w=worker({open:async()=>({match:async()=>cached,put:async()=>{startedWrite();await writeGate;}})},()=>networkGate);
  const r=w.request(cdn);
  assert.equal(await r.response,cached);
  let completed=false;
  r.done.then(()=>{completed=true;});
  await Promise.resolve();
  assert.equal(completed,false);
  releaseNetwork(live);
  await writeStarted;
  assert.equal(completed,false);
  releaseWrite();
  await r.done;
  assert.equal(completed,true);
  // Network-first HTML must not wait for a pending cache write either.
  let releaseHTML;
  const htmlGate=new Promise(resolve=>{releaseHTML=resolve;});
  const html=worker({open:async()=>({put:()=>htmlGate})},async()=>live);
  const h=html.request(nav,'navigate');
  assert.equal(await h.response,live);
  let htmlDone=false;
  h.done.then(()=>{htmlDone=true;});
  await Promise.resolve();
  assert.equal(htmlDone,false);
  releaseHTML();
  await h.done;
  assert.equal(htmlDone,true);
  // A 5xx navigation can use the last good shell, but 4xx must remain visible.
  for(const status of [500,502,503,599,403,404]){
    const original=new Response('server error',{status});
    let puts=0;
    const w=worker({open:async()=>({match:async()=>cached,put:async()=>{puts++;}})},async()=>original);
    const r=w.request(nav,'navigate');
    assert.equal(await r.response,status>=500?cached:original);
    await r.done;
    assert.equal(puts,0);
    const empty=worker({open:async()=>({match:async()=>undefined})},async()=>original);
    const e=empty.request(nav,'navigate');
    assert.equal(await e.response,original);
    await e.done;
  }
  // Simulate a sequence of deployed script hashes plus query aliases.
  const file=(hash)=>scope+'assets/js/01-main.'+hash+'.js';
  const v1=file('1111111111'),v2=file('2222222222'),v3=file('3333333333'),v4=file('4444444444');
  const unrelated=[
    scope+'assets/js/01-main.extra.aaaaaaaaaa.js',
    scope+'assets/js/02-main.aaaaaaaaaa.js',
    'https://example.invalid/Avto_A1/assets/js/01-main.aaaaaaaaaa.js'
  ];
  const entries=new Map([...unrelated,v1,v2,v2+'?legacy=1',v3].map(url=>[url,cached]));
  const buildCache={
    async match(req,options={}){
      const wanted=new URL(req.url);
      if(!options.ignoreSearch)return entries.get(req.url);
      return [...entries].find(([key])=>{
        const candidate=new URL(key);
        return candidate.origin===wanted.origin&&candidate.pathname===wanted.pathname;
      })?.[1];
    },
    async put(req,res){entries.set(req.url,res);},
    async keys(){return [...entries.keys()].map(url=>({url}));},
    async delete(req){return entries.delete(req.url);}
  };
  let buildFetches=0;
  const builds=worker({open:async()=>buildCache},async()=>{buildFetches++;return live;});
  const fresh=builds.request(v4);
  assert.equal(await fresh.response,live);
  await fresh.done;
  assert.deepEqual([...entries.keys()],[...unrelated,v2+'?legacy=1',v3,v4]);
  for(const version of [v2,v3,v4]){
    const r=builds.request(version);
    assert.ok(await r.response);
    await r.done;
  }
  assert.equal(buildFetches,1,'recent old build hashes must still be usable offline');
  console.log('Service Worker HTTP fallback and bounded build retention passed');
  console.log('Service Worker storage failure fallback and background lifetime passed');
}

async function run(){
  await cacheResilience();
  await event('activate');
  assert.deepEqual(deleted.sort(),['a1-v0-shell','a1-v10-build']);assert.equal(claims,1);
  deleted.length=0;
  await event('message',{data:{type:'PURGE'}});
  assert.deepEqual(deleted.sort(),names.slice(0,5).sort());
  async function intercept(url,mode='cors',method='GET'){
    let p;
    const pending=[];
    events.fetch({request:{url,mode,method,headers:{get:()=> 'text/html'}},respondWith:v=>{p=v;},waitUntil:v=>pending.push(v)});
    if(p) await p;
    await Promise.all(pending);
    return !!p;
  }
  assert.equal(await intercept(scope,'navigate'),true);
  assert.equal(await intercept(scope+'assets/js/01-main.abcdef0123.js'),true);
  assert.equal(await intercept('https://example.github.io/Other/','navigate'),false);
  assert.equal(await intercept('https://example.github.io/Other/assets/js/01-main.abcdef0123.js'),false);
  assert.equal(await intercept('https://example.invalid/data','cors'),false);
  assert.equal(await intercept(scope+'api','cors','POST'),false);
  const html=fs.readFileSync('index.html','utf8');
  const start=html.indexOf('(function registerSW() {');
  const end=html.indexOf('})();',start);
  assert.ok(start>=0&&end>start);
  const unregistered=[], purged=[];
  const rs=[scope,'https://example.github.io/','https://example.github.io/Other/'].map(s=>({scope:s,unregister:async()=>{unregistered.push(s);}}));
  const pageCaches={keys:async()=>names.slice(),delete:async n=>{purged.push(n);}};
  vm.runInNewContext(html.slice(start,end+5),{URL,location:{protocol:'https:',href:scope},document:{baseURI:scope},window:{caches:pageCaches},caches:pageCaches,localStorage:{getItem:()=> '1'},navigator:{serviceWorker:{getRegistrations:async()=>rs}}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(unregistered,[scope]);assert.deepEqual(purged.sort(),names.slice(0,5).sort());
  console.log('Service Worker activation, purge, navigation and registration isolation passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});

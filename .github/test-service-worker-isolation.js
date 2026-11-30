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
async function run(){
  await event('activate');
  assert.deepEqual(deleted.sort(),['a1-v0-shell','a1-v10-build']);assert.equal(claims,1);
  deleted.length=0;
  await event('message',{data:{type:'PURGE'}});
  assert.deepEqual(deleted.sort(),names.slice(0,5).sort());
  async function intercept(url,mode='cors',method='GET'){
    let p;
    events.fetch({request:{url,mode,method,headers:{get:()=> 'text/html'}},respondWith:v=>{p=v;}});
    if(p) await p;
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

'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const slice=(a,b)=>{let i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j);};
function deferred(){let resolve,reject;const p=new Promise((a,b)=>{resolve=a;reject=b});return {p,resolve,reject};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function main(){
  let reply=deferred(),uid='old',saved=0,notified=0,success=0,warnings=0,calls=0,added=[],ids=[];
  const it={sid:'s1'},input={value:'hello',blur(){}},S={item:it,input,form:{classList:{remove(){}}},mine:{}};
  let now=10000;
  const c={W:{_workerPost:(path,body)=>{calls++;ids.push(body.requestId);return reply.p}},Date:{now:()=>now},S,REACT:{},authUid:()=>uid,syncPrivateStoryCache:()=>uid,storePrivateStory(){},esc:String,capOf:()=>'',whoAmI:()=>({}),persistReply:async()=>{saved++},notifyAdmins:()=>{notified++},addMine:(s,r)=>added.push(r),renderMine(){},anim(){},hap(){},toast:(m,t)=>t==='success'?success++:warnings++,burst(){},paintLike(){},lsSet(){},trimMap:x=>x,lastSend:0};
  vm.createContext(c);vm.runInContext(slice('    var pendingStoryRequests = new Map();','    /* ═══════════════ 6)'),c);
  let p=c.sendReply('hello');await c.sendReply('hello');assert.equal(calls,1);
  reply.reject(Error('lost response'));await p;assert.equal(saved,0);assert.equal(added.length,0);assert.equal(input.value,'hello');assert.equal(success,0);
  now+=5000;reply=deferred();p=c.sendReply('hello');input.value='new draft';reply.resolve({resp:{status:200},data:{ok:true}});await p;assert.equal(input.value,'new draft');assert.equal(added.length,1);assert.equal(success,1);assert.equal(ids[0],ids[1]);assert.match(ids[0],/^[A-Za-z0-9_-]{16,80}$/);
  now+=5000;reply=deferred();p=c.sendReply('new draft');reply.resolve({resp:{status:503},data:{}});await p;assert.equal(saved,0);assert.equal(added.length,1);
  reply=deferred();p=c.sendReaction('❤️');reply.resolve({resp:{status:429},data:{}});await p;assert.equal(c.REACT.s1,undefined);
  reply=deferred();p=c.sendReaction('❤️');reply.resolve({resp:{status:200},data:{ok:true}});await p;assert.equal(c.REACT.s1,'❤️');
  delete c.W._workerPost;assert.equal(await c.sendStoryReply(it,{x:'legacy'},false,'legacy'),true);assert.equal(saved,1);assert.equal(notified,1);

  // Real cache helpers: old unowned messages never render for a new account.
  const storage={'a1sv_mine_v1':{s1:[{x:'private legacy'}]},'a1sv_mine_v2:A':{s1:[{x:'A private'}]}};
  let owner='A';
  const cache={authUid:()=>owner,lsGet:k=>JSON.parse(JSON.stringify(storage[k]||{})),lsSet:(k,v)=>{storage[k]=JSON.parse(JSON.stringify(v))},trimMap:x=>x};
  vm.createContext(cache);vm.runInContext(slice('    var MINE = {}, REACT = {}','    function renderMine(it)'),cache);
  cache.syncPrivateStoryCache();assert.equal(cache.MINE.s1[0].x,'A private');
  owner='B';cache.syncPrivateStoryCache();assert.equal(cache.MINE.s1,undefined);
  cache.addMine('s1',{rid:'r1',x:'B private',t:1,s:0});
  cache.addMine('s1',{rid:'r1',x:'B private',t:2,s:0});assert.equal(cache.MINE.s1.length,1);
  owner='';cache.syncPrivateStoryCache();assert.equal(cache.MINE.s1,undefined);
  owner='A';cache.syncPrivateStoryCache();assert.equal(cache.MINE.s1[0].x,'A private');
  owner='B';cache.syncPrivateStoryCache();assert.equal(cache.MINE.s1[0].x,'B private');

  let post=deferred(),current={uid:'legacy',getIdToken:async()=> 'token'},signs=0,reloads=0,requests=0;
  const A={get currentUser(){return current},async signInWithCustomToken(){signs++;current={uid:'777000111'}}};
  const a={auth:()=>A,isTgUid:x=>/^\d+$/.test(x),post:()=>{requests++;return post.p},localStorage:{getItem:()=>null,setItem(){}},sessionStorage:{setItem(){}},location:{reload(){reloads++}}};
  vm.createContext(a);vm.runInContext(slice('    var sessP = null, sessUid','    window.a1SessionCheck'),a);
  const u=current;let p1=a.sessionCheck(u,true),p2=a.sessionCheck(u,true);assert.equal(p1,p2);await tick();assert.equal(requests,1);
  post.resolve({status:503,data:{}});assert.equal(await p1,false);
  post=deferred();p1=a.sessionCheck(u);await tick();assert.equal(requests,2);
  current={uid:'other',getIdToken:async()=> 'other'};post.resolve({status:200,data:{redirect:{uid:'777000111',token:'x'}}});assert.equal(await p1,false);assert.equal(signs,0);assert.equal(reloads,0);
  post=deferred();p1=a.sessionCheck(current);await tick();post.resolve({status:200,data:{redirect:{uid:'777000111',token:'x'}}});assert.equal(await p1,true);assert.equal(signs,1);assert.equal(reloads,1);

  let writes=0,write=deferred();const v={window:{currentUser:'u'},DB:()=>({ref:()=>({update:()=>{writes++;return write.p}})}),VIP:{sinceMs:0},console};
  vm.createContext(v);vm.runInContext(slice('    function persist(s) {','    /** Daraja'),v);
  const state={tier:{id:'vip',name:'VIP'},tierIdx:2,isVip:true,spent:100, count:1};
  v.persist(state);v.persist(state);assert.equal(writes,1);write.reject(Error('offline'));await tick();await tick();
  write=deferred();v.persist(state);assert.equal(writes,2);write.resolve();await tick();v.persist(state);assert.equal(writes,2);
  console.log('Stories confirmed delivery, session isolation/retry and VIP retry regression: OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

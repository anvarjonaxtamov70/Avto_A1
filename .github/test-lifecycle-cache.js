'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const block=id=>{const m=html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));assert.ok(m,id);return m[1]};
const cut=(s,a,b)=>{let i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const tick=()=>new Promise(r=>setImmediate(r));
async function main(){
  let user='A',calls=0,resolve;
  const ctx={uid:()=>user,DB:()=>({ref:()=>({once:()=>{calls++;return new Promise(r=>{resolve=r})}})})};
  vm.createContext(ctx);vm.runInContext(cut(block('a1-reviews-v2-js'),'    var cache = Object.create(null)','    /* ---------------- yulduz tanlagich'),ctx);
  const a=ctx.fetchReviews('p'),b=ctx.fetchReviews('p',true);
  await tick();assert.equal(calls,1);
  user='B';const c=ctx.fetchReviews('p');
  resolve({val:()=>({A:{rating:5,text:'A'},B:{rating:4,text:'B'}})});
  assert.equal((await a).mine.text,'A');assert.equal((await b).mine.text,'A');assert.equal((await c).mine.text,'B');
  assert.equal((await ctx.fetchReviews('p')).mine.text,'B');assert.equal(calls,1);
  user='';assert.equal((await ctx.fetchReviews('p')).mine,null);
  ctx.invalidateReviews('p');const fresh=ctx.fetchReviews('p');await tick();assert.equal(calls,2);resolve({val:()=>({B:{rating:3}})});await fresh;

  let uid='A',applied=[],remembered=[],refs=[];
  const avatar={uid:()=>uid,realUser:()=>!!uid,cacheKey:()=>uid,localStorage:{getItem:()=>null},apply:v=>applied.push(v),remember:v=>remembered.push(v),window:{},DB:()=>({ref:path=>{const ref={path,offCount:0,on(evt,cb,err){this.cb=cb;this.err=err},off(){this.offCount++}};refs.push(ref);return ref}})};
  vm.createContext(avatar);vm.runInContext(cut(block('a1-ios26-avatar5-js'),"    var attached = '', avatarRef","    // ── Action sheet"),avatar);
  avatar.listen();avatar.listen();assert.equal(refs.length,1);
  uid='B';avatar.listen();assert.equal(refs[0].offCount,1);assert.equal(refs.length,2);
  refs[0].cb({val:()=> 'https://old'});assert.equal(remembered.length,0);
  refs[1].cb({val:()=> 'https://new'});assert.deepEqual(remembered,['https://new']);
  refs[0].err();assert.equal(refs[1].offCount,0);
  uid='';avatar.listen();assert.equal(refs[1].offCount,1);assert.equal(applied.at(-1),'');
  assert.match(block('a1-boot-gate'),/bootObserver\.disconnect\(\)/);
  assert.match(block('a1-ios26-admin6-js'),/ref !== query \|\| !admin\(\)/);
  assert.match(block('a1-reviews-v2-js'),/if \(S !== session \|\| uid\(\) !== owner\) return/);
  console.log('Review cache coalescing, account isolation and avatar listener lifecycle: OK');
}
main().catch(e=>{console.error(e);process.exitCode=1});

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

// The deployed cache must not revive stale, malformed or oversized catalogs.
{
 const src=fs.readFileSync('frontend/scripts/05-inline.js','utf8');
 assert.ok(html.includes(src.trim()),'deployed catalog cache matches source');
 let raw=null,serialized=0,now=100000000,storageWrites=0;
 const ctx={window:{},Date:{now:()=>now},localStorage:{getItem:()=>raw,setItem:(k,v)=>{raw=v;storageWrites++},removeItem:()=>{raw=null}}};
 vm.createContext(ctx);vm.runInContext(src,ctx);const cache=ctx.window._catalogCache;
 assert.ok(cache.write([{id:1,name:'A'}]));assert.equal(cache.read()[0].id,1);
 assert.equal(storageWrites,1);
 assert.ok(cache.write([{id:1,name:'A'}]));assert.equal(storageWrites,1);
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,2);
 assert.equal(cache.read()[0].name,'B');
 now+=3600000;
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,3);
 assert.equal(JSON.parse(raw).at,now);
 now=100000000;
 assert.ok(cache.write([{id:1,name:'B'}]));assert.equal(storageWrites,4);
 assert.equal(JSON.parse(raw).at,now);
 assert.equal(cache.write([]),false);assert.equal(raw,null);
 raw=JSON.stringify({at:100000001,items:[{id:1}]});assert.equal(cache.read(),null);assert.equal(raw,null);
 raw='{broken';assert.equal(cache.read(),null);assert.equal(raw,null);
 raw=JSON.stringify({at:100000000,items:[null]});assert.equal(cache.read(),null);
 cache.write([{id:1}]);assert.equal(cache.write([{name:'x'.repeat(950000)},{toJSON(){serialized++;return {id:2}}}]),false);
 assert.equal(serialized,0);assert.equal(raw,null);
 assert.ok(cache.write([{id:2}]));ctx.localStorage.setItem=()=>{throw Error('quota')};assert.equal(cache.write([{id:3}]),false);assert.equal(raw,null);
 const fresh=cut(html,"    db.ref('products').once('value', (snap) => {","    // ⭐ MAHSULOT REYTINGLARINI");
 // Execute the actual read callback: a legacy comment mentions .set(),
 // so substring matching alone reports a false positive.
 let clears=0, writes=0, renders=0, childReads=0, callback;
 const catalog={window:{_catalogCache:{clear(){clears++},write(){writes++}}},
   db:{ref(path){assert.equal(path,'products');return {once(event,fn){assert.equal(event,'value');callback=fn},set(){throw Error('unexpected catalog write')},update(){throw Error('unexpected catalog update')}}}},
   document:{getElementById:()=>({style:{},classList:{remove(){}}})},
   productsDB:[{id:99}],displayDB:[],_sortDisplayDB:items=>items,
   renderProducts(){renders++},updateCartBadge(){},activeModal:null,loadProductRatings(){}};
 vm.createContext(catalog);vm.runInContext(fresh,catalog);
 callback({exists:()=>false});
 assert.equal(catalog.productsDB.length,0);assert.equal(catalog.window.productsDB.length,0);
 assert.equal(clears,1);assert.equal(writes,0);assert.equal(renders,1);
 callback({exists:()=>true,forEach(fn){fn({val(){childReads++;return {id:1}}})}});
 assert.equal(childReads,1);assert.equal(catalog.productsDB[0].id,1);assert.equal(writes,1);assert.equal(renders,2);
 const img={window:{devicePixelRatio:2},URL,encodeURIComponent};vm.createContext(img);vm.runInContext(cut(html,'    function _thumb(url, w) {','    window._thumb = _thumb;'),img);
 assert.equal(img._thumb('https://images.weserv.nl/?url=a',200),'https://images.weserv.nl/?url=a');
 assert.match(img._thumb('https://example.com/images.weserv.nl/a',200),/^https:\/\/images\.weserv\.nl\/\?url=/);
 assert.equal(img._thumb('http-invalid',200),'http-invalid');
 assert.equal(img._thumb('data:image/png;base64,abc',200),'data:image/png;base64,abc');
}

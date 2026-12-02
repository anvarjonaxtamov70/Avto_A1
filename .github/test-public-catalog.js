'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../cloudflare-worker.js'),'utf8');
const worker=new Function(source.replace('export default {','const __worker = {')+'\nreturn __worker;')();
const enabled={PUBLIC_CATALOG_ENABLED:'1'};
let calls=[],payload={},mode='ok';
const original=global.fetch;
global.fetch=async(url,opts)=>{
  calls.push({url,opts});
  if(mode==='draft-window')return new Response(JSON.stringify(new URL(url).searchParams.has('limitToLast')?Array.from({length:60},(_,i)=>({id:i+1,name:'Draft',is_draft:true})):[{id:100,name:'Visible',price:1000,stock:1}]));
  if(mode==='network')throw Error('internal upstream details');
  if(mode==='huge')return new Response('{}',{headers:{'Content-Length':String(3*1024*1024)}});
  if(mode==='stream')return new Response(' '.repeat(2*1024*1024+1));
  if(mode==='bad')return new Response('{bad');
  if(mode==='denied')return new Response('private upstream details',{status:403});
  return new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}});
};
const request=(suffix='',method='GET',env=enabled)=>worker.fetch(new Request('https://worker.example/public-catalog'+suffix,{method}),env,{});
(async()=>{
  try{
    assert.equal((await request('', 'GET',{})).status,503);
    assert.equal((await request('','POST')).status,405);
    assert.equal((await request('?path=users')).status,400);
    assert.equal(calls.length,0);
    payload={a:{id:1,name:'Part',code:'A1',category:'gazel-next',categories:['gazel-next','chevy-cobalt','bad slug'],stock:5,price:1000,oldPrice:2000,img:'https://i.ibb.co/a.png',cost:700,adminNote:'PRIVATE',customer:{phone:'PRIVATE'}},
      b:{id:2,name:'DRAFT',is_draft:true,price:1},
      c:{id:3,name:'Expired',price:100,flashUntil:1,stock:0,img:'javascript:alert(1)'},
      d:{id:4,name:'Sized',product_type:'razmerli',sizes:[{stock:0},{stock:1}],price:99}};
    const response=await request();
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'public, max-age=15');
    const result=await response.json();
    assert.equal(result.version,1);assert.equal(result.scope,'selection');
    assert.equal(result.items.length,3);
    const a=result.items.find(x=>x.id===1);
    assert.deepEqual(Object.keys(a).sort(),['available','categories','code','hot','id','image','name','new','price','promo'].sort());
    assert.deepEqual(a.categories,['gazel-next','chevy-cobalt']);assert.equal(a.available,true);assert.equal(a.promo,true);
    assert.ok(!JSON.stringify(result).includes('PRIVATE'));assert.ok(!JSON.stringify(result).includes('DRAFT'));
    const expired=result.items.find(x=>x.id===3);assert.equal(expired.price,null);assert.equal(expired.available,false);assert.equal(expired.image,'');
    assert.equal(result.items.find(x=>x.id===4).available,true);
    const u=new URL(calls[0].url);assert.equal(u.pathname,'/products.json');assert.equal(u.searchParams.get('orderBy'),'"$key"');assert.equal(u.searchParams.get('limitToLast'),'60');
    assert.equal(calls[0].opts.method,'GET');assert.equal(calls[0].opts.headers,undefined);assert.equal(calls[0].opts.redirect,'error');
    payload=Array.from({length:100},(_,i)=>({id:i+1,name:'Part '+i}));
    assert.equal((await (await request()).json()).items.length,60);
    mode='draft-window';
    const start=calls.length;
    const fallback=await (await request()).json();
    assert.deepEqual(fallback.items.map(p=>p.id),[100]);
    assert.equal(calls.length-start,2);
    assert.equal(new URL(calls[start+1].url).searchParams.get('limitToFirst'),'60');
    assert.equal(calls[start].opts.signal,calls[start+1].opts.signal);
    mode='ok';
    payload=null;assert.deepEqual((await (await request()).json()).items,[]);
    payload='unexpected';assert.equal((await request()).status,502);
    for(const kind of ['network','huge','stream','bad','denied']){
      mode=kind;const r=await request();assert.equal(r.status,502);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{ok:false,error:'catalog_unavailable'});
    }
    mode='ok';const count=calls.length;
    assert.equal((await request('','GET',{...enabled,FIREBASE_DB_URL:'https://evil.example'})).status,502);
    assert.equal(calls.length,count);
    console.log('PASS public catalog: opt-in, bounded anonymous GET, exact projection, drafts, price/stock, upstream failures');
  }finally{global.fetch=original;}
})().catch(e=>{console.error(e);process.exitCode=1;});

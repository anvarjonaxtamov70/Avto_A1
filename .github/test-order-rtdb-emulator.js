'use strict';
// Real Firebase RTDB emulator REST transactions through the shipped Worker.
// All external traffic is denied; OAuth/Telegram credentials are fixtures only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const crypto = require('node:crypto');
const nativeFetch = globalThis.fetch;
const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
if (!host || !/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) {
  throw Error('Local Firebase emulator required; refusing external database');
}
const NS = 'demo-avto-a1-default-rtdb';
const DB = 'https://isolated-worker-rtdb.invalid';
const TOKEN = '123:EMULATOR_ORDER_FIXTURE';
const CUSTOMER = '777000111', OTHER = '777000222', ADMINS = ['5105291033','483425630'];
function target(p) {
  const u = new URL('http://' + host + '/' + p.replace(/^\/+/, '') + '.json');
  u.searchParams.set('ns', NS);
  return u;
}
async function read(p) {
  const r = await nativeFetch(target(p), {headers:{Authorization:'Bearer owner'}, redirect:'error'});
  assert.ok(r.ok, 'emulator read: ' + r.status);
  return r.json();
}
async function write(p, value) {
  const r = await nativeFetch(target(p), {method:'PUT',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(value),redirect:'error'});
  assert.ok(r.ok, 'emulator write: ' + r.status);
}
let lost = false, losePath = '', pauseRead = null;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') {
    return Response.json({access_token:'owner',expires_in:3600});
  }
  if (url.origin === DB) {
    const local = new URL('http://' + host + url.pathname + url.search);
    local.searchParams.set('ns',NS);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('Authorization'),'Bearer owner');
    if (pauseRead && init.method === 'GET' && url.pathname === pauseRead.path && headers.get('X-Firebase-ETag') === 'true') {
      const gate = pauseRead;
      pauseRead = null;
      gate.entered();
      await gate.resume;
    }
    const response = await nativeFetch(local,{...init,headers,redirect:'error'});
    // Diagnostics contain synthetic paths and HTTP metadata only, never auth tokens.
    if (!response.ok && response.status !== 412) {
      console.error('Emulator REST failure',init.method,url.pathname,response.status,(await response.clone().text()).slice(0,250));
    }
    if (headers.get('X-Firebase-ETag') === 'true' && !response.headers.get('ETag')) {
      console.error('Emulator REST ETag missing',init.method,url.pathname,response.status);
    }
    if (!lost && losePath && init.method === 'PUT' && url.pathname === losePath && response.ok) {
      lost = true;
      await response.arrayBuffer();
      throw Error('synthetic lost acknowledgement after actual emulator write');
    }
    return response;
  }
  throw Error('External fetch blocked in emulator test: ' + url.origin);
};
function initData(uid) {
  const params = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),query_id:'fixture_'+uid,user:JSON.stringify({id:Number(uid),first_name:'Fixture'})});
  const message = Array.from(params, ([k,v])=>k+'='+v).sort().join('\n');
  const secret = crypto.createHmac('sha256','WebAppData').update(TOKEN).digest();
  params.set('hash',crypto.createHmac('sha256',secret).update(message).digest('hex'));
  return params.toString();
}
function fixture() {
  return {products:[
    {id:1,name:'Porshen',price:100000,stock:5},
    {id:2,name:'Klapan',price:50000,stock:10,product_type:'razmerli',sizes:[{size:'92.5',stock:4},{size:'93',stock:2}]}
  ],users:{
    [CUSTOMER]:{profile:{name:'Fixture',lang:'uz'},phase2:{cashbackTotal:30000,cashback:30000}},
    [OTHER]:{profile:{name:'Other fixture',lang:'uz'}}
  }};
}
async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'avto-emulator-'));
  try {
    const modulePath = path.join(tmp,'worker.mjs');
    fs.copyFileSync(path.join(__dirname,'..','cloudflare-worker.js'),modulePath);
    const worker = (await import(pathToFileURL(modulePath).href)).default;
    const {privateKey} = crypto.generateKeyPairSync('rsa',{modulusLength:2048});
    const env = {BOT_TOKEN:TOKEN,FIREBASE_CLIENT_EMAIL:'fixture@example.invalid',FIREBASE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}),FIREBASE_DB_URL:DB,ADMIN_IDS:ADMINS.join(',')};
    async function call(route, body) {
      const res = await worker.fetch(new Request('https://worker.invalid'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env,undefined);
      return {status:res.status,data:await res.json()};
    }
    const request = (uid,attemptId,items,cashbackRequested=0)=>({initData:initData(uid),attemptId,items,customer:{name:'Fixture'},delivery:{method:'courier'},payment:{method:'cash'},cashbackRequested,notifyMode:'split'});
    const buy = body=>call('/order-commit',body);
    const status = (actor,id,s)=>call('/order-status',{initData:initData(actor),uid:CUSTOMER,orderId:id,status:s,notifyMode:'split'});
    const items = [{id:'1',size:'',qty:2},{id:'2',size:'92.5',qty:1}];
    await write('',fixture());
    const body = request(CUSTOMER,'actual_emulator_duplicate',items,10000);
    const race = await Promise.all([buy(body),buy(body)]);
    assert.ok(race.some(r=>r.status===201),'one request creates order: '+JSON.stringify(race.map(r=>({status:r.status,data:r.data}))));
    assert.ok(race.every(r=>[200,201,503].includes(r.status)));
    const replay=await buy(body);
    assert.equal(replay.status,200);
    const order=replay.data.order, key=CUSTOMER+'_'+order.id;
    assert.equal(order.total,250000);
    assert.equal(order.payable,240000);
    assert.equal(await read('products/0/stock'),3);
    assert.equal(await read('products/1/sizes/0/stock'),3);
    assert.equal(await read('products/1/stock'),9);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/spent'),10000);
    assert.equal(Object.keys(await read('orders')).length,1);
    for (const s of ['qabul','yolda','yetkazildi']) assert.equal((await status(ADMINS[0],order.id,s)).status,200,s);
    const cancellations=await Promise.all(ADMINS.map(a=>status(a,order.id,'bekor_qilingan')));
    assert.ok(cancellations.some(r=>r.status===200));
    assert.ok(cancellations.every(r=>[200,409,503].includes(r.status)));
    assert.equal((await status(ADMINS[1],order.id,'bekor_qilingan')).status,200);
    assert.equal(await read('products/0/stock'),5);
    assert.equal(await read('products/1/stock'),10);
    assert.equal(await read('products/1/sizes/0/stock'),4);
    assert.equal(await read('products/1/sizes/1/stock'),2);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/refunded'),10000);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/reversed'),Math.round(order.payable*order.cbRate));
    assert.equal(await read('orders/'+key+'/status'),'bekor_qilingan');
    assert.equal(await read('order_state/'+key+'/current'),'bekor_qilingan');
    assert.equal(await read('users/'+CUSTOMER+'/orders/'+order.id+'/status'),'bekor_qilingan');
    console.log('Actual emulator: concurrent duplicate commit and cancellation passed');

    await write('',fixture());
    const stockRace=await Promise.all([CUSTOMER,OTHER].map((uid,i)=>buy(request(uid,'actual_stock_race_'+i,[{id:'1',size:'',qty:4}]))));
    assert.equal(stockRace.filter(r=>r.status===201).length,1);
    assert.equal(stockRace.filter(r=>r.status===409).length,1);
    assert.equal(await read('products/0/stock'),1);
    assert.equal(Object.keys(await read('orders')).length,1);
    console.log('Actual emulator: competing stock reservations passed');

    await write('',fixture());
    const recoverBody=request(CUSTOMER,'actual_lost_ack',items,10000);
    losePath='/products/0.json';
    const first=await buy(recoverBody);
    assert.ok(lost,'acknowledgement fault reached actual conditional write');
    assert.equal(first.status,503);
    losePath='';
    await write('order_attempts/'+CUSTOMER+'/actual_lost_ack/leaseUntil',0);
    const recovered=await buy(recoverBody);
    assert.ok([200,201].includes(recovered.status));
    assert.equal((await buy(recoverBody)).status,200);
    assert.equal(await read('products/0/stock'),3);
    assert.equal(await read('products/1/sizes/0/stock'),3);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/spent'),10000);
    assert.equal(Object.keys(await read('orders')).length,1);
    console.log('Actual emulator: lost acknowledgement and expired lease recovery passed');

    // Stop the original owner before an ETag read, advance the Worker clock,
    // let another owner finish and remove markers, then resume the old read.
    // No wall-clock sleeps or production traffic.
    async function withPausedRead(start, takeover) {
      let entered, resume;
      const hit = new Promise(r=>{entered=r;});
      const gate = new Promise(r=>{resume=r;});
      pauseRead={path:'/products/0.json',entered,resume:gate};
      const realNow=Date.now;
      const original=start();
      let timer;
      try {
        await Promise.race([hit, original.then(r=>{throw Error('Original finished before gate: '+r.status);}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Pause gate not reached')),5000);})]);
        Date.now=()=>realNow()+46000;
        await takeover();
        resume();
        const result=await original;
        assert.ok([200,409,503].includes(result.status),'stale owner response '+result.status);
      } finally {
        clearTimeout(timer);
        pauseRead=null;
        resume();
        await original.catch(()=>{});
        Date.now=realNow;
      }
    }

    await write('',fixture());
    const staleBody=request(CUSTOMER,'stale_owner_commit',items,10000);
    await withPausedRead(()=>buy(staleBody),async()=>{
      const winner=await buy(staleBody);
      assert.equal(winner.status,201);
      // Simulate the normal notification cleanup of reservation markers.
      await write('products/0/_orderReservations',null);
      await write('products/1/_orderReservations',null);
    });
    assert.equal(await read('products/0/stock'),3,'stale reservation cannot decrement again');
    assert.equal(await read('products/1/stock'),9);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/spent'),10000);
    assert.equal(Object.keys(await read('orders')).length,1);
    assert.equal((await buy(staleBody)).status,200);
    console.log('Actual emulator: resumed stale reservation owner blocked after cleanup');

    await write('',fixture());
    const staleCancelOrder=await buy(request(CUSTOMER,'stale_owner_cancel',items,10000));
    assert.equal(staleCancelOrder.status,201);
    const staleOrder=staleCancelOrder.data.order;
    for(const state of ['qabul','yolda','yetkazildi']) assert.equal((await status(ADMINS[0],staleOrder.id,state)).status,200);
    await withPausedRead(()=>status(ADMINS[0],staleOrder.id,'bekor_qilingan'),async()=>{
      assert.equal((await status(ADMINS[1],staleOrder.id,'bekor_qilingan')).status,200);
      // Duplicate status invokes the actual completed-transition cleanup.
      assert.equal((await status(ADMINS[1],staleOrder.id,'bekor_qilingan')).status,200);
      assert.equal(await read('products/0/_orderOperations'),null);
    });
    assert.equal(await read('products/0/stock'),5,'stale cancellation cannot restock again');
    assert.equal(await read('products/1/stock'),10);
    assert.equal(await read('products/1/sizes/0/stock'),4);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/refunded'),10000);
    assert.equal(await read('loyalty_accounts/'+CUSTOMER+'/reversed'),Math.round(staleOrder.payable*staleOrder.cbRate));
    assert.equal(await read('order_state/'+CUSTOMER+'_'+staleOrder.id+'/current'),'bekor_qilingan');
    console.log('Actual emulator: resumed stale cancellation owner blocked after cleanup');

    // Restore only into this disposable local emulator, never production.
    const snapshot=await read('');
    const {gzipSync,gunzipSync}=require('node:zlib');
    const archived=gzipSync(JSON.stringify(snapshot));
    await write('',null);
    assert.equal(await read(''),null);
    await write('',JSON.parse(gunzipSync(archived).toString('utf8')));
    assert.deepEqual(await read(''),snapshot);
    console.log('Actual emulator: synthetic export/restore round-trip passed');
  } finally {
    try { await write('',null); } finally {
      globalThis.fetch=nativeFetch;
      fs.rmSync(tmp,{recursive:true,force:true});
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

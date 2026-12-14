'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHmac,generateKeyPairSync,sign}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'cloudflare-worker.js'),'utf8');
const modulePath=path.join(__dirname,'staging/imgbb-auth-worker.mjs');
const stage=fs.readFileSync(modulePath,'utf8');
const names=["httpError","requireSafeUid","constantTimeEqual","hmacSha256","toHex","verifyTelegramInitData","decodeJwtPart","base64UrlToBytes","parseMaxAge","getFirebasePublicKeys","verifyFirebaseIdToken","getAdminIds","imgbbUploadReply","readBoundedUpload","validImgbbImageHeader","encodeImgbbBase64","handleImgbbUpload"];
const constNames=["TELEGRAM_INIT_MAX_AGE","CLOCK_SKEW_SECONDS","JWKS_REFRESH_COOLDOWN_MS","JWKS_NEGATIVE_TTL_MS","IMG_PROXY_HOSTS","IMGBB_UPLOAD_MAX"];
function extract(src,name){
  const m=src.match(new RegExp('^(?:async )?function '+name+'\\(','m'));
  assert.ok(m,name);
  const e=src.indexOf('\n}',m.index);
  assert.ok(e>=0,name);
  return src.slice(m.index,e+2);
}
for(const name of names)assert.equal(extract(stage,name),extract(source,name),name+' drift');
for(const name of constNames){
  const pattern=new RegExp('^const '+name+' = .*;$','m');
  assert.equal(stage.match(pattern)?.[0],source.match(pattern)?.[0],name+' drift');
}
for(const [name,end] of [['firebaseCertCache','\n};'],['IMGBB_UPLOAD_TYPES','\n]);']]){
  function block(s){const i=s.indexOf('const '+name+' = ');assert.ok(i>=0);const e=s.indexOf(end,i);assert.ok(e>=0);return s.slice(i,e+end.length);}
  assert.equal(block(stage),block(source),name+' drift');
}
const base='https://avtoa1-imgbb-staging.anvaraxtamov70.workers.dev';
const project='avtoa1-auth-staging-fixture';
const gate='a'.repeat(64);
const bot=['synthetic','bot','fixture'].join('-');
const env={STAGING_TEST_TOKEN:gate,ADMIN_IDS:'101,admin-fixture',BOT_TOKEN:bot,FIREBASE_PROJECT_ID:project,IMGBB_API_KEY:'synthetic-provider-fixture',IMGBB_UPLOAD_ENABLED:'true'};
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256'};
let uploads=0,jwks=0;
globalThis.fetch=async (url,opts)=>{
  assert.equal(opts.redirect,'manual');
  if(url==='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'){
    jwks++;return Response.json({keys:[jwk]});
  }
  assert.equal(url,'https://api.imgbb.com/1/upload?expiration=600');
  assert.equal(opts.body.get('key'),env.IMGBB_API_KEY);
  assert.equal(opts.body.get('image'),png.toString('base64'));
  uploads++;
  return Response.json({success:true,data:{url:'https://i.ibb.co/fixture/test.png'}});
};
function telegram(id,age=0){
  const entries={auth_date:String(Math.floor(Date.now()/1000)-age),user:JSON.stringify({id})};
  const pairs=Object.keys(entries).sort().map(k=>k+'='+entries[k]).join('\n');
  const secret=createHmac('sha256','WebAppData').update(bot).digest();
  return new URLSearchParams({...entries,hash:createHmac('sha256',secret).update(pairs).digest('hex')}).toString();
}
function firebase(sub,aud=project,expired=false){
  const now=Math.floor(Date.now()/1000);
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const msg=enc({alg:'RS256',kid:'fixture'})+'.'+enc({sub,aud,iss:'https://securetoken.google.com/'+aud,iat:now-1000,exp:expired?now-600:now+600});
  return msg+'.'+sign('RSA-SHA256',Buffer.from(msg),privateKey).toString('base64url');
}
(async()=>{
  const worker=(await import(pathToFileURL(modulePath))).default;
  const auth={'X-Staging-Test-Token':gate};
  const tg={'X-Init-Data':telegram(101)};
  const fb={Authorization:'Bearer '+firebase('admin-fixture')};
  async function check(status,headers={},e=env,delta=0,url=base+'/imgbb-upload'){
    const before=uploads;
    const response=await worker.fetch(new Request(url,{method:'POST',headers:{'Content-Type':'image/png',...headers},body:png}),e);
    assert.equal(response.status,status);
    assert.equal(uploads-before,delta);
    const text=await response.text();
    assert.ok(!text.includes(gate)&&!text.includes(env.IMGBB_API_KEY));
  }
  await check(401,tg);
  await check(401,{...tg,'X-Staging-Test-Token':'b'.repeat(64)});
  await check(404,{...auth,...tg},env,0,'https://example.com/imgbb-upload');
  await check(404,{...auth,...tg},env,0,base+'/other');
  await check(503,{...auth,...tg},{...env,ADMIN_IDS:''});
  await check(503,{...auth,...tg},{...env,BOT_TOKEN:''});
  await check(503,{...auth,...fb},{...env,FIREBASE_PROJECT_ID:'production-fixture'});
  await check(401,auth);
  await check(401,{...auth,...tg,...fb});
  await check(401,{...auth,'X-Init-Data':telegram(101,4000)});
  await check(401,{...auth,'X-Init-Data':telegram(101).replace(/hash=./,'hash=z')});
  await check(403,{...auth,'X-Init-Data':telegram(102)});
  await check(503,{...auth,...tg},{...env,IMGBB_UPLOAD_ENABLED:'false'});
  await check(200,{...auth,...tg},env,1);
  await check(401,{...auth,Authorization:'Bearer '+firebase('admin-fixture','wrong-project')});
  await check(401,{...auth,Authorization:'Bearer '+firebase('admin-fixture',project,true)});
  await check(403,{...auth,Authorization:'Bearer '+firebase('customer-fixture')});
  await check(503,{...auth,...fb},{...env,IMGBB_UPLOAD_ENABLED:'false'});
  await check(200,{...auth,...fb},env,1);
  assert.equal(uploads,2);
  assert.equal(jwks,1);
  console.log('PASS isolated staging: exact function parity; 19 synthetic signed auth and gate cases; mock upstream only');
})().catch(e=>{console.error(e);process.exitCode=1;});

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const source = fs.readFileSync(path.join(root,'worker/source/05-upload.js.part'),'utf8');
const router = fs.readFileSync(path.join(root,'worker/source/06-router.js.part'),'utf8');
assert.ok(router.includes('if (path === "/imgbb-upload") return handleImgbbUpload(request, env);'));
const fakeKey = ['local','upload','fixture'].join('-');
const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
let upstreamCalls=0, behavior='ok';
const context=vm.createContext({
  Response, Request, Blob, FormData, URL, Uint8Array, AbortSignal,
  cors:{'Access-Control-Allow-Origin':'*'},
  IMG_PROXY_HOSTS:['i.ibb.co','image.ibb.co'],
  httpError:(status,message)=>Object.assign(new Error(message),{status}),
  requireSafeUid:(v)=>String(v),
  verifyTelegramInitData:async value=>({ok:value==='admin'||value==='customer',user:{id:value}}),
  verifyFirebaseIdToken:async value=>{
    if(value==='a'.repeat(24))return {sub:'admin'};
    throw Object.assign(new Error('synthetic auth failure'),{status:401});
  },
  getAdminIds:()=>['admin'],
  fetch:async(url,opts)=>{
    upstreamCalls++;
    assert.equal(url,'https://api.imgbb.com/1/upload');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.method,'POST');
    assert.equal(opts.body.get('key'),fakeKey);
    assert.equal(opts.body.get('image').type,'image/png');
    assert.equal(opts.body.get('image').size,png.length);
    if(behavior==='error')return new Response(fakeKey,{status:400});
    if(behavior==='bad-url')return Response.json({success:true,data:{url:'https://untrusted.example/image.png'}});
    if(behavior==='bad-json')return new Response('invalid JSON');
    return Response.json({success:true,data:{url:'https://i.ibb.co/example/image.png',delete_url:fakeKey}});
  },
});
vm.runInContext(source+'\nthis.handle=handleImgbbUpload;',context);
const enabled={IMGBB_UPLOAD_ENABLED:'true',IMGBB_API_KEY:fakeKey};
function request(headers={},body=png){
  return new Request('https://worker.example/imgbb-upload',{method:'POST',headers:{'Content-Type':'image/png',...headers},body,duplex:'half'});
}
async function check(req,env,status,expectedCalls){
  const before=upstreamCalls;
  const response=await context.handle(req,env);
  const body=await response.text();
  assert.equal(response.status,status);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(upstreamCalls-before,expectedCalls);
  assert.ok(!body.includes(fakeKey));
  return JSON.parse(body);
}
(async()=>{
  await check(request(),enabled,401,0);
  await check(request({'X-Init-Data':'admin',Authorization:'Bearer '+'a'.repeat(24)}),enabled,401,0);
  await check(request({'X-Init-Data':'invalid'}),enabled,401,0);
  await check(request({'X-Init-Data':'customer'}),enabled,403,0);
  await check(request({'X-Init-Data':'admin'}),{},503,0);
  await check(request({'X-Init-Data':'admin'}),{IMGBB_UPLOAD_ENABLED:'true'},503,0);
  await check(request({'X-Init-Data':'admin','Content-Type':'image/svg+xml'}),enabled,415,0);
  await check(request({'X-Init-Data':'admin','Content-Length':String(9*1024*1024)}),enabled,413,0);
  await check(request({'X-Init-Data':'admin','Content-Length':'1'}),enabled,400,0);
  await check(request({'X-Init-Data':'admin'},new Uint8Array([1,2,3])),enabled,415,0);
  await check(request({'X-Init-Data':'admin'},new Uint8Array(8*1024*1024+1)),enabled,413,0);
  assert.deepEqual(await check(request({'X-Init-Data':'admin'}),enabled,200,1),{ok:true,url:'https://i.ibb.co/example/image.png'});
  await check(request({Authorization:'Bearer '+'a'.repeat(24)}),enabled,200,1);
  await check(request({Authorization:'Bearer '+'b'.repeat(24)}),enabled,401,0);
  for(behavior of ['error','bad-url','bad-json'])await check(request({'X-Init-Data':'admin'}),enabled,502,1);
  console.log('PASS ImgBB upload: 17 synthetic handler cases; no real network');
})().catch(err=>{console.error(err);process.exitCode=1;});

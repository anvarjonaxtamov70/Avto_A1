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
let upstreamCalls=0, behavior='ok', expectedImage=png;
const context=vm.createContext({
  Response, Request, Blob, FormData, URL, Uint8Array, AbortSignal, btoa,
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
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.method,'POST');
    assert.equal(opts.body.get('key'),fakeKey);
    assert.equal(typeof opts.body.get('image'),'string');
    assert.equal(opts.body.get('image'),Buffer.from(expectedImage).toString('base64'));
    if (typeof behavior === 'number') return new Response(fakeKey,{status:behavior,headers:{Location:'https://untrusted.example/'}});
    if(behavior==='error')return new Response(fakeKey,{status:400});
    if(behavior==='bad-url')return Response.json({success:true,data:{url:'https://untrusted.example/image.png'}});
    if(behavior==='bad-json')return new Response('invalid JSON');
    return Response.json({success:true,data:{url:'https://i.ibb.co/example/image.png',delete_url:fakeKey}});
  },
});
vm.runInContext(source+'\nthis.handle=handleImgbbUpload;this.encode=encodeImgbbBase64;',context);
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
  behavior='ok';
  await check(request({'X-Init-Data':'admin'}),{...enabled,IMGBB_API_KEY:fakeKey+' '},503,0);
  for(behavior of [301,302,303,307,308])await check(request({'X-Init-Data':'admin'}),enabled,502,1);
  behavior='ok';
  // Boundary checks prove no intermediate padding or truncation at chunk edges.
  for(const size of [0,1,2,3,24575,24576,24577,8388608]){
    const bytes=Buffer.alloc(size);
    for(let i=0;i<size;i++)bytes[i]=i%251;
    assert.equal(await context.encode(new Blob([bytes])),bytes.toString('base64'));
  }
  for(const [mime,bytes] of [
    ['image/jpeg',new Uint8Array([255,216,255,0])],
    ['image/gif',new Uint8Array([71,73,70,56,57,97])],
    ['image/webp',new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80])],
  ]){
    expectedImage=bytes;
    await check(request({'X-Init-Data':'admin','Content-Type':mime},bytes),enabled,200,1);
  }
  expectedImage=new Uint8Array(8*1024*1024);
  expectedImage.set(png);
  await check(request({'X-Init-Data':'admin'},expectedImage),enabled,200,1);
  console.log('PASS ImgBB upload: 27 synthetic handler cases and 8 encoding boundaries; no real network');
})().catch(err=>{console.error(err);process.exitCode=1;});

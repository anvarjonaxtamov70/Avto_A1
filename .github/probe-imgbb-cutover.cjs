'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {createHmac}=require('node:crypto');
const base='9567ddb7d122d40fcb6b56f6df110af737d1cbd6';
const read=p=>fs.readFileSync(p,'utf8');
const old=p=>execFileSync('git',['show',base+':'+p],{encoding:'utf8',maxBuffer:16*1024*1024});
const upload='worker/source/05-upload.js.part',router='worker/source/06-router.js.part';
const line='    if (path === "/imgbb-upload") return handleImgbbUpload(request, env);\n\n';
assert.ok(read(upload).startsWith(old(upload)));
assert.equal(read(router).replace(line,''),old(router));
assert.equal(read('cloudflare-worker.js'),old('cloudflare-worker.js').replace(old(upload),()=>read(upload)).replace(old(router),()=>read(router)));
const expected=['.github/probe-imgbb-cutover.cjs','.github/workflows/probe-imgbb-cutover.yml','cloudflare-worker.js',upload,router].sort();
assert.deepEqual(execFileSync('git',['diff','--name-only',base,'HEAD'],{encoding:'utf8'}).trim().split('\n').sort(),expected);
const host='https://worker.example';
const bot='fixture-only';
const env={BOT_TOKEN:bot,ADMIN_IDS:'101',IMGBB_API_KEY:'mock-only',IMGBB_UPLOAD_ENABLED:'true'};
const bytes=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
function auth(id){
  const data={auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id})};
  const pairs=Object.keys(data).sort().map(k=>k+'='+data[k]).join('\n');
  return new URLSearchParams({...data,hash:createHmac('sha256',createHmac('sha256','WebAppData').update(bot).digest()).update(pairs).digest('hex')}).toString();
}
let calls=0;
globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://api.imgbb.com/1/upload');
  assert.equal(opts.redirect,'manual');
  assert.equal(opts.body.get('key'),env.IMGBB_API_KEY);
  assert.equal(opts.body.get('image'),bytes.toString('base64'));
  calls++;
  return Response.json({success:true,data:{url:'https://i.ibb.co/fixture/test.png'}});
};
(async()=>{
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(read('cloudflare-worker.js')).toString('base64'))).default;
  async function check(method,status,headers={},e=env,delta=0,path='/imgbb-upload'){
    const before=calls;
    const request=new Request(host+path,{method,headers:{'Content-Type':'image/png',...headers},...(method==='POST'?{body:bytes}:{})});
    const response=await worker.fetch(request,e,{waitUntil(){}});
    assert.equal(response.status,status);
    assert.equal(calls-before,delta);
    assert.ok(!(await response.text()).includes(env.IMGBB_API_KEY));
  }
  await check('GET',405);
  await check('OPTIONS',200);
  await check('POST',401);
  await check('POST',401,{'X-Init-Data':'bad'});
  await check('POST',403,{'X-Init-Data':auth(102)});
  await check('POST',503,{'X-Init-Data':auth(101)},{...env,IMGBB_UPLOAD_ENABLED:'false'});
  await check('POST',200,{'X-Init-Data':auth(101)},env,1);
  await check('GET',405,{},env,0,'/unrelated-fixture');
  assert.equal(calls,1);
  console.log('PASS route-only candidate: exact main preservation and 8 full-router cases; mock upstream only');
})().catch(e=>{console.error(e);process.exitCode=1;});

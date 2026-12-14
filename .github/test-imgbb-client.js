'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const admin=read('frontend/scripts/main/30-admin-product-enhancements.js.part');
const stories=read('frontend/scripts/66-a1-stories-26-js.js');
const boot=read('frontend/scripts/main/01-bootstrap.js.part');
const main=read('frontend/scripts/13-inline.js');
const html=read('index.html');
const direct=/IMGBB_API_KEY|https:\/\/api\.imgbb\.com\/1\/upload/;
for(const [name,src] of Object.entries({admin,stories,boot,main,html})) assert.ok(!direct.test(src),name+' has direct provider access');
const start=admin.indexOf('async function uploadFileWithProgress(');
const end=admin.indexOf('\nwindow.handleMultiImgUpload',start);
assert.ok(start>=0 && end>start);
let calls=[], outcome={status:200,body:{ok:true,url:'https://i.ibb.co/test/image.png'}};
let headers={'X-Init-Data':'synthetic-admin-init'};
class XHR {
  constructor(){this.headers={};this.upload={};calls.push(this);}
  open(method,url){this.method=method;this.url=url;}
  setRequestHeader(key,value){this.headers[key]=value;}
  send(file){
    this.sent=file;
    this.upload.onprogress({lengthComputable:true,total:20,loaded:20});
    if(outcome.event) return this[outcome.event]();
    this.status=outcome.status;this.responseText=JSON.stringify(outcome.body);this.onload();
  }
}
const win={_a1UploadHeaders:async()=>headers};
const ctx=vm.createContext({window:win,TG_PROXY:'https://worker.example',XMLHttpRequest:XHR,URL,Date});
vm.runInContext(admin.slice(start,end)+'\nthis.upload=uploadFileWithProgress;',ctx);
const file={size:20,type:'image/png'};
async function fails(promise,pattern){await assert.rejects(promise,pattern);}
(async()=>{
  const progress=[];
  assert.equal(await ctx.upload(file,p=>progress.push(p)),outcome.body.url);
  assert.equal(calls[0].method,'POST');
  assert.equal(calls[0].url,'https://worker.example/imgbb-upload');
  assert.equal(calls[0].headers['X-Init-Data'],'synthetic-admin-init');
  assert.equal(calls[0].headers['Content-Type'],'image/png');
  assert.equal(calls[0].headers.Authorization,undefined);
  assert.equal(calls[0].sent,file);
  assert.equal(calls[0].timeout,45000);
  assert.equal(progress.at(-1),100);
  assert.ok(progress.slice(0,-1).every(p=>p<100));
  headers={Authorization:'Bearer synthetic-session'};
  await ctx.upload(file);
  assert.equal(calls.at(-1).headers.Authorization,headers.Authorization);
  assert.equal(calls.at(-1).headers['X-Init-Data'],undefined);
  headers=null;
  let before=calls.length;
  await fails(ctx.upload(file),/Admin/);
  assert.equal(calls.length,before);
  headers={Authorization:'Bearer synthetic-session','X-Init-Data':'synthetic-admin-init'};
  await fails(ctx.upload(file),/Admin/);
  assert.equal(calls.length,before);
  headers={Authorization:'Bearer synthetic-session'};
  for(const invalid of [null,{size:0,type:'image/png'},{size:8388609,type:'image/png'},{size:20,type:'image/svg+xml'}])
    await fails(ctx.upload(invalid),/Fayl|Rasm|JPEG/);
  assert.equal(calls.length,before);
  for(const status of [401,403,503,502]){
    outcome={status,body:{error:'upstream-private-detail'}};
    await fails(ctx.upload(file),/Admin|Rasm/);
  }
  for(const url of ['http://i.ibb.co/test.png','https://bad.example/test.png','https://i.ibb.co/test.png?secret=value']){
    outcome={status:200,body:{ok:true,url}};
    await fails(ctx.upload(file),/Rasm yuklanmadi/);
  }
  for(const event of ['onerror','ontimeout','onabort']){
    outcome={event};await fails(ctx.upload(file),/Tarmoq|Rasm/);
  }
  // Story wrapper compresses and calls the same authenticated transport once, without fallback.
  const wrapStart=stories.indexOf('    (function patchUpload() {');
  const wrapEnd=stories.indexOf('    /* ═══════════════ 9)',wrapStart);
  assert.ok(wrapStart>=0&&wrapEnd>wrapStart);
  let count=0;
  const compressed={size:10,type:'image/png'};
  const W={uploadFileWithProgress:async(f)=>{count++;assert.equal(f,compressed);throw Error('synthetic rejection');}};
  vm.runInNewContext(stories.slice(wrapStart,wrapEnd),{W,shrinkImage:async()=>compressed});
  await fails(W.uploadFileWithProgress(file),/synthetic rejection/);
  assert.equal(count,1);
  console.log('PASS ImgBB client cutover: auth, validation, progress, error handling and no direct fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});

'use strict';
const assert=require('node:assert/strict');
const base='https://avtoa1bot.anvaraxtamov70.workers.dev';
async function get(path){
  const res=await fetch(base+path,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(12000),headers:{'Cache-Control':'no-cache'}});
  const reader=res.body?.getReader();let size=0;const chunks=[];
  if(reader)try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error('Response exceeded diagnostic bound');chunks.push(Buffer.from(value));}}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
  return {status:res.status,text:Buffer.concat(chunks).toString('utf8')};
}
(async()=>{
  // The existing /img probe omits its required URL, so no upstream image request.
  // /public-catalog with any query is rejected before the Firebase read.
  // No POST, authentication, uploads, provider credentials, or database mutations.
  const root=await get('/');
  const img=await get('/img');
  const catalog=await get('/public-catalog?cutover_probe=1');
  const upload=await get('/imgbb-upload');
  const catalogGuard=catalog.status===400&&(()=>{try{return JSON.parse(catalog.text).error==='query'}catch{return false}})();
  const imageGuard=img.status===400&&img.text.includes("u noto'g'ri");
  console.log(JSON.stringify({root_status:root.status,image_proxy_guard:imageGuard,image_proxy_status:img.status,catalog_query_guard:catalogGuard,catalog_status:catalog.status,upload_get_status:upload.status,exact_version_verified:false}));
  assert.equal(root.status,405);
  assert.equal(imageGuard,true);
  assert.equal(catalogGuard,true);
  assert.equal(upload.status,405);
  console.log('PASS public read-only route guards; does not establish deployed source hash or upload readiness');
})().catch(()=>{console.error('Read-only production route probe failed; no response content logged');process.exitCode=1});

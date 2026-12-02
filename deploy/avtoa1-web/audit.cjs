'use strict';
const assert=require('node:assert/strict');
const OFFICIAL='https://avtoa1.uz';
const FALLBACK='https://avtoa1-web.anvarjon197.workers.dev';
function inspect(response,body,kind){
  assert.equal(response.status,200,kind+' HTTP status');
  const type=response.headers.get('content-type')||'';
  const robot=response.headers.get('x-robots-tag')||'';
  if(kind==='home'||kind==='fallback'){
    assert.match(type,/^text\/html\b/i);
    assert.ok(body.includes('<link rel="canonical" href="https://avtoa1.uz/">'),'Canonical URL');
    assert.ok(body.includes('id="showcase"')&&body.includes('https://t.me/AvtoA1_bot'),'Landing markers');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.equal(response.headers.get('x-frame-options'),'DENY');
    assert.match(response.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
    assert.match(response.headers.get('permissions-policy')||'',/camera=\(\)/);
    assert.equal(response.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
    if(kind==='fallback')assert.match(robot,/\bnoindex\b/i);
    else assert.doesNotMatch(robot,/\bnoindex\b/i);
  }else if(kind==='robots'){
    assert.match(type,/^text\/plain\b/i);
    assert.match(body,/^Sitemap: https:\/\/avtoa1\.uz\/sitemap\.xml\s*$/m);
    assert.doesNotMatch(body,/^Disallow:\s*\/\s*$/mi);
  }else if(kind==='sitemap'){
    assert.match(type,/^(application|text)\/xml\b/i);
    assert.match(body,/<loc>https:\/\/avtoa1\.uz\/<\/loc>/);
    assert.doesNotMatch(robot,/\bnoindex\b/i);
  }else if(kind==='script'){
    assert.match(type,/^(application|text)\/(javascript|ecmascript)\b/i);
    assert.ok(body.includes('loadSelection'),'Catalog script marker');
  }else if(kind==='style'){
    assert.match(type,/^text\/css\b/i);
    assert.ok(body.includes('.showcase-detail'),'Landing stylesheet marker');
  }else throw Error('Unknown kind');
}
async function get(url,kind){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
  inspect(res,await res.text(),kind);
  console.log('PASS '+kind+' '+url);
}
async function main(){
  await Promise.all([[OFFICIAL+'/','home'],[OFFICIAL+'/robots.txt','robots'],[OFFICIAL+'/sitemap.xml','sitemap'],[OFFICIAL+'/showcase.js','script'],[OFFICIAL+'/signature.css','style'],[FALLBACK+'/','fallback']].map(([url,kind])=>get(url,kind)));
  for(const path of ['/.env','/backend/index.js','/_headers']){
    const res=await fetch(OFFICIAL+path,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    await res.body?.cancel();
    assert.equal(res.status,404,'Private path must not be served: '+path);
    console.log('PASS isolated path '+path);
  }
}
module.exports={inspect};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});

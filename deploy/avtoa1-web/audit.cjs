'use strict';
const assert=require('node:assert/strict');
const OFFICIAL='https://avtoa1.uz';
const FALLBACK='https://avtoa1-web.anvarjon197.workers.dev';
// Check effective Googlebot rules for the ASCII public paths we serve.
function googlebotAllowed(body,path){
  const groups=[];
  let group=null;
  for(const raw of body.split(/\r?\n/)){
    const line=raw.split('#',1)[0].trim();
    const colon=line.indexOf(':');
    if(colon<0)continue;
    const key=line.slice(0,colon).trim().toLowerCase(),value=line.slice(colon+1).trim();
    if(key==='user-agent'){
      if(!value)continue;
      if(!group||group.hasRules){group={agents:[],rules:[],hasRules:false};groups.push(group);}
      group.agents.push(value.toLowerCase().replace(/(?:\/.*|\*+)$/,'')||'*');
    }else if(group&&(key==='allow'||key==='disallow')){
      group.hasRules=true;
      if(value.startsWith('/'))group.rules.push({allow:key==='allow',pattern:value});
    }
  }
  const specific=groups.filter(g=>g.agents.includes('googlebot'));
  const selected=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
  let best=-1,allowed=true;
  for(const {allow,pattern} of selected.flatMap(g=>g.rules)){
    const normalized=pattern.replace(/\*+$/,'');
    const anchored=normalized.endsWith('$');
    const literal=anchored?normalized.slice(0,-1):normalized;
    const regex='^'+literal.split('*').map(s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('.*')+(anchored?'$':'');
    if(!new RegExp(regex).test(path))continue;
    if(normalized.length>best){best=normalized.length;allowed=allow;}
    else if(normalized.length===best&&allow)allowed=true;
  }
  return allowed;
}
const publicPaths=['/','/sitemap.xml','/style.css','/signature.css','/motion.js','/experience.js','/cinematic.js','/analytics.js','/studio.js'];
const expectedPolicy="default-src 'none'; script-src 'self' https://www.googletagmanager.com; style-src 'self'; img-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com; media-src 'self'; font-src 'self'; frame-src 'none'; worker-src 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
function policyDirectives(value){
  const entries=value.split(';').map(part=>part.trim().split(/\s+/)).filter(parts=>parts[0]);
  const result={};
  for(const [name,...sources] of entries){
    assert.ok(!Object.prototype.hasOwnProperty.call(result,name),'Duplicate CSP directive: '+name);
    result[name]=sources.sort();
  }
  return result;
}
function verifyPolicy(value){
  assert.deepEqual(policyDirectives(value),policyDirectives(expectedPolicy),'Public content security policy mismatch');
}
function inspect(response,body,kind){
  assert.equal(response.status,200,kind+' HTTP status');
  const type=response.headers.get('content-type')||'';
  const robot=response.headers.get('x-robots-tag')||'';
  if(kind==='home'||kind==='fallback'){
    assert.match(type,/^text\/html\b/i);
    assert.ok(body.includes('<link rel="canonical" href="https://avtoa1.uz/">'),'Canonical URL');
    assert.ok(body.includes('id="shops"')&&body.includes('https://t.me/AvtoA1_bot')&&body.includes('https://t.me/AvtoA1_optum_bot'),'Landing markers');
    assert.doesNotMatch(body,/id="showcase"|href="#showcase"|showcase\.js/,'Removed public catalog');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.equal(response.headers.get('x-frame-options'),'DENY');
    verifyPolicy(response.headers.get('content-security-policy')||'');
    assert.match(response.headers.get('permissions-policy')||'',/camera=\(\)/);
    assert.equal(response.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
    if(kind==='fallback')assert.match(robot,/\bnoindex\b/i);
    else assert.doesNotMatch(robot,/\bnoindex\b/i);
  }else if(kind==='robots'){
    assert.match(type,/^text\/plain\b/i);
    assert.match(body,/^Sitemap: https:\/\/avtoa1\.uz\/sitemap\.xml\s*$/m);
    for(const path of publicPaths)assert.ok(googlebotAllowed(body,path),'robots.txt blocks Googlebot: '+path);
  }else if(kind==='sitemap'){
    assert.match(type,/^(application|text)\/xml\b/i);
    assert.match(body,/<loc>https:\/\/avtoa1\.uz\/<\/loc>/);
    assert.doesNotMatch(robot,/\bnoindex\b/i);
  }else if(kind==='studio'){
    assert.match(type,/^(application|text)\/(javascript|ecmascript)\b/i);
    assert.ok(body.includes('scrollPose')&&body.includes('studio-ready'),'3D renderer markers');
  }else if(kind==='style'){
    assert.match(type,/^text\/css\b/i);
    assert.ok(body.includes('.studio-controls'),'Landing stylesheet marker');
  }else throw Error('Unknown kind');
}
async function get(url,kind){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
  const body=await res.text();
  inspect(res,body,kind);
  if(kind==='home'||kind==='fallback')console.log('LIVE asset versions '+url+' '+assetVersions(body)+' '+cacheEvidence(res));
  console.log('PASS '+kind+' '+url);
}

// Strict release verification is opt-in: marker checks alone cannot detect stale assets.
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function assetVersions(html){
  return [...html.matchAll(/(?:src|href)="\.\/([a-z-]+\.(?:js|css))\?v=(\d+)"/g)].map(m=>m[1]+'@'+m[2]).join(', ')||'(no version tags)';
}
function cacheEvidence(res){
  return ['cf-cache-status','age','etag','cache-control'].map(name=>name+'='+String(res.headers.get(name)||'-').slice(0,160)).join(' ');
}
function releaseAssets(html){
  const expected=['style.css','signature.css','motion.js','analytics.js','experience.js','cinematic.js','studio.js'];
  const found=[...html.matchAll(/(?:src|href)="\.\/([a-z-]+\.(?:js|css))([^"]*)"/g)].map(m=>{
    assert.match(m[2],/^\?v=\d+$/,'Invalid versioned release asset: '+m[1]);
    return {file:m[1],url:'/'+m[1]+m[2]};
  });
  assert.deepEqual(found.map(x=>x.file).sort(),expected.sort(),'Missing, duplicate or unversioned release asset');
  return [{file:'index.html',url:'/'},...found];
}
function verifyBytes(expected,actual,label){
  assert.equal(digest(actual),digest(expected),'Release mismatch: '+label);
}
function releasePlan(html,source){
  const assets=releaseAssets(html).map(asset=>({...asset,bytes:fs.readFileSync(path.join(source,asset.file))}));
  const {selectMedia}=require('./media.cjs');
  for(const {ref,bytes} of selectMedia(html,source))assets.push({file:ref,url:'/'+ref,bytes,media:true});
  return assets;
}
// A matching hash is insufficient if a proxy serves the wrong content type.
// Bound the decoded stream to the local asset length; compressed wire length
// is deliberately not used as an equality check.
async function verifyAsset(res,asset,url){
  assert.equal(res.status,200,url+' HTTP status');
  const mime=asset.media?/^video\/mp4\b/i:asset.file.endsWith('.css')?/^text\/css\b/i:asset.file.endsWith('.js')?/^(application|text)\/(javascript|ecmascript)\b/i:asset.file.endsWith('.png')?/^image\/png\b/i:/^text\/html\b/i;
  try{
    assert.match(res.headers.get('content-type')||'',mime,url+' content type');
    assert.ok(res.body,url+' missing body');
    const reader=res.body.getReader(),hash=createHash('sha256');
    let bytes=0,done=false;
    try{
      while(true){
        const chunk=await reader.read();
        if(chunk.done){done=true;break;}
        bytes+=chunk.value.byteLength;
        assert.ok(bytes<=asset.bytes.length,url+' exceeds release byte length');
        hash.update(chunk.value);
      }
      assert.equal(bytes,asset.bytes.length,url+' release byte length');
      assert.equal(hash.digest('hex'),digest(asset.bytes),'Release mismatch: '+url);
    }finally{
      if(!done)await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
  }finally{
    if(res.body&&!res.body.locked&&!res.bodyUsed)await res.body.cancel().catch(()=>{});
  }
}
async function runChecks(tasks,check){
  const failures=[];
  for(let i=0;i<tasks.length;i+=4){
    const batch=await Promise.allSettled(tasks.slice(i,i+4).map(check));
    for(const result of batch)if(result.status==='rejected')failures.push(String(result.reason?.message||result.reason));
  }
  assert.equal(failures.length,0,'Release checks failed:\n'+failures.join('\n'));
}
async function verifyRelease(){
  const source=path.resolve(__dirname,'../../links');
  const html=fs.readFileSync(path.join(source,'index.html'),'utf8');
  const assets=releasePlan(html,source);
  for(const file of ['icon-192.png','icon-512.png']){
    assets.push({file,url:'/icons/'+file,bytes:fs.readFileSync(path.join(source,'../icons',file))});
  }
  const tasks=[OFFICIAL,FALLBACK].flatMap(origin=>assets.map(asset=>({origin,asset})));
  await runChecks(tasks,async({origin,asset})=>{
    const url=origin+asset.url;
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
    try{await verifyAsset(res,asset,url);}catch(error){
      throw Error(error.message+'; expected_bytes='+asset.bytes.length+'; expected_sha256='+digest(asset.bytes)+'; '+cacheEvidence(res));
    }
    console.log('PASS release bytes and MIME '+url);
  });
}
async function main(){
  const publicChecks=[[OFFICIAL+'/','home'],[OFFICIAL+'/robots.txt','robots'],[OFFICIAL+'/sitemap.xml','sitemap'],[OFFICIAL+'/studio.js','studio'],[OFFICIAL+'/signature.css','style'],[FALLBACK+'/','fallback']];
  await runChecks(publicChecks,async([url,kind])=>get(url,kind));
  const privatePaths=['/.env','/backend/index.js','/_headers','/media.cjs','/media/unapproved.mp4','/showcase.js'];
  await runChecks([OFFICIAL,FALLBACK].flatMap(origin=>privatePaths.map(path=>origin+path)),async url=>{
    const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    await res.body?.cancel();
    assert.equal(res.status,404,'Private path must not be served: '+url);
    console.log('PASS isolated path '+url);
  });
}

module.exports={inspect,googlebotAllowed,releaseAssets,verifyBytes,releasePlan,verifyAsset,runChecks,assetVersions,cacheEvidence};
if(require.main===module)main().then(()=>process.argv.includes('--verify-release')?verifyRelease():undefined).catch(e=>{console.error(e.message);process.exitCode=1;});

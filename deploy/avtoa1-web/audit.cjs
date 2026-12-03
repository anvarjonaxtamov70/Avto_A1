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
const publicPaths=['/','/sitemap.xml','/style.css','/signature.css','/motion.js','/experience.js','/showcase.js','/cinematic.js','/analytics.js','/studio.js'];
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
    for(const path of publicPaths)assert.ok(googlebotAllowed(body,path),'robots.txt blocks Googlebot: '+path);
  }else if(kind==='sitemap'){
    assert.match(type,/^(application|text)\/xml\b/i);
    assert.match(body,/<loc>https:\/\/avtoa1\.uz\/<\/loc>/);
    assert.doesNotMatch(robot,/\bnoindex\b/i);
  }else if(kind==='script'){
    assert.match(type,/^(application|text)\/(javascript|ecmascript)\b/i);
    assert.ok(body.includes('loadSelection'),'Catalog script marker');
  }else if(kind==='studio'){
    assert.match(type,/^(application|text)\/(javascript|ecmascript)\b/i);
    assert.ok(body.includes('scrollPose')&&body.includes('studio-ready'),'3D renderer markers');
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

// Strict release verification is opt-in: marker checks alone cannot detect stale assets.
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function releaseAssets(html){
  const expected=['style.css','signature.css','motion.js','analytics.js','experience.js','showcase.js','cinematic.js','studio.js'];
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
async function verifyRelease(){
  const source=path.resolve(__dirname,'../../links');
  const html=fs.readFileSync(path.join(source,'index.html'),'utf8');
  const assets=releasePlan(html,source);
  const tasks=[OFFICIAL,FALLBACK].flatMap(origin=>assets.map(asset=>({origin,asset})));
  // Bounded parallel requests keep the manual audit within its time budget.
  for(let i=0;i<tasks.length;i+=4){
    await Promise.all(tasks.slice(i,i+4).map(async({origin,asset})=>{
      const url=origin+asset.url;
      const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Cache-Control':'no-cache'}});
      assert.equal(res.status,200,url+' HTTP status');
      if(asset.media)assert.match(res.headers.get('content-type')||'',/^video\/mp4\b/i,url+' content type');
      const actual=Buffer.from(await res.arrayBuffer());
      verifyBytes(asset.bytes,actual,url);
      console.log('PASS release bytes '+url);
    }));
  }
}

async function main(){
  await Promise.all([[OFFICIAL+'/','home'],[OFFICIAL+'/robots.txt','robots'],[OFFICIAL+'/sitemap.xml','sitemap'],[OFFICIAL+'/showcase.js','script'],[OFFICIAL+'/studio.js','studio'],[OFFICIAL+'/signature.css','style'],[FALLBACK+'/','fallback']].map(([url,kind])=>get(url,kind)));
  for(const path of ['/.env','/backend/index.js','/_headers','/media.cjs','/media/unapproved.mp4']){
    const res=await fetch(OFFICIAL+path,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    await res.body?.cancel();
    assert.equal(res.status,404,'Private path must not be served: '+path);
    console.log('PASS isolated path '+path);
  }
}
module.exports={inspect,googlebotAllowed,releaseAssets,verifyBytes,releasePlan};
if(require.main===module)main().then(()=>process.argv.includes('--verify-release')?verifyRelease():undefined).catch(e=>{console.error(e.message);process.exitCode=1;});

'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {inspect,googlebotAllowed}=require('./audit.cjs');
const dist=path.join(__dirname,'dist');
const headers=fs.readFileSync(path.join(dist,'_headers'),'utf8');
const blocks=headers.trim().split(/\n\s*\n/);
assert.equal(blocks.length,2);
const [common,preview]=blocks.map(block=>block.split('\n'));
assert.equal(common.shift(),'/*');
assert.equal(preview.shift(),'https://:version.:subdomain.workers.dev/*');
const parse=lines=>Object.fromEntries(lines.map(l=>{const i=l.indexOf(':');return [l.slice(0,i).trim().toLowerCase(),l.slice(i+1).trim()];}));
const general=parse(common),alternate=parse(preview);
assert.equal(general['x-robots-tag'],undefined);
assert.deepEqual(alternate,{'x-robots-tag':'noindex'});
const response=(type,values={},status=200)=>({status,headers:new Headers({'Content-Type':type,...values})});
const html=fs.readFileSync(path.join(dist,'index.html'),'utf8');
inspect(response('text/html',general),html,'home');
for(const bad of [
  general['content-security-policy'].replace("script-src 'self'","script-src 'self' 'unsafe-inline'"),
  general['content-security-policy'].replace("default-src 'none'","default-src *"),
  general['content-security-policy']+"; script-src *",
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
]){
  assert.throws(()=>inspect(response('text/html',{...general,'content-security-policy':bad}),html,'home'),/CSP directive|content security policy mismatch/);
}
assert.throws(()=>inspect(response('text/html',general),html+'<section id="showcase"></section>','home'),/Removed public catalog/);
inspect(response('text/html',{...general,...alternate}),html,'fallback');
assert.throws(()=>inspect(response('text/html',{...general,...alternate}),html,'home'));
assert.throws(()=>inspect(response('text/html',general),html,'fallback'));
assert.throws(()=>inspect(response('text/html',{}),html,'home'));
assert.throws(()=>inspect(response('text/html',general,503),html,'home'));
for(const [file,type,kind] of [['robots.txt','text/plain','robots'],['sitemap.xml','application/xml','sitemap'],['signature.css','text/css','style'],['studio.js','application/javascript','studio']]){
  inspect(response(type),fs.readFileSync(path.join(dist,file),'utf8'),kind);
}
assert.throws(()=>inspect(response('text/html'),'<html>not XML</html>','sitemap'));
assert.throws(()=>inspect(response('application/xml'),'<loc>https://wrong.example/</loc>','sitemap'));
// Reproduce Cloudflare-managed robots groups and real search blocks.
const robotCases=[
  [
    "User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\nUser-agent: GoogleOther\nDisallow: /\nUser-agent: *\nAllow: /",
    "/",
    true
  ],
  [
    "User-agent: *\nDisallow: /",
    "/",
    false
  ],
  [
    "User-agent: *\nAllow: /\nUser-agent: Googlebot\nDisallow: /",
    "/",
    false
  ],
  [
    "User-agent: *\nDisallow: /\nUser-agent: Googlebot\nAllow: /",
    "/",
    true
  ],
  [
    "User-agent: Googlebot\nUser-agent: OtherBot\nDisallow: /",
    "/",
    false
  ],
  [
    "User-agent: Googlebot\nDisallow: / # comment\nUser-agent: Googlebot\nAllow: /$",
    "/",
    true
  ],
  [
    "User-agent: Googlebot\nDisallow: /$\nAllow: /",
    "/",
    false
  ],
  [
    "User-agent: *\nDisallow: /*.js$",
    "/studio.js",
    false
  ],
  [
    "User-agent: *\nDisallow: /private",
    "/",
    true
  ],
  [
    "User-agent: *\nDisallow:",
    "/",
    true
  ],
  [
    "USER-AGENT: Googlebot*\r\nDisallow: /",
    "/",
    false
  ],
  [
    "User-agent: *\nDisallow: /\nAllow: /",
    "/",
    true
  ],
  [
    "User-agent: Googlebot/1.2\nDisallow: /",
    "/",
    false
  ],
  [
    "User-agent: *\nDisallow: /*",
    "/",
    false
  ],
  [
    "User-agent: *\nDisallow: /style.css",
    "/style.css",
    false
  ]
];
for(const [body,path,expected] of robotCases)assert.equal(googlebotAllowed(body,path),expected,body);
const sitemapLine='\nSitemap: https://avtoa1.uz/sitemap.xml\n';
inspect(response('text/plain'),robotCases[0][0]+sitemapLine,'robots');
assert.throws(()=>inspect(response('text/plain'),robotCases[1][0]+sitemapLine,'robots'),/blocks Googlebot/);
assert.throws(()=>inspect(response('text/plain'),robotCases[7][0]+sitemapLine,'robots'),/blocks Googlebot/);
console.log('PASS release configuration and audit contract (fixtures, not live network)');

const {inspectMP4,selectMedia,copyMedia}=require('./media.cjs');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'avtoa1-media-'));
try{
  const src=path.join(tmp,'src'),dest=path.join(tmp,'dest');
  fs.mkdirSync(path.join(src,'media'),{recursive:true});
  fs.mkdirSync(dest);
  const box=(type,size)=>{const b=Buffer.alloc(size);b.writeUInt32BE(size);b.write(type,4,'ascii');return b;};
  // Structural test only, intentionally not a decodable video.
  const valid=Buffer.concat([box('ftyp',16),box('moov',12),box('mdat',16)]);
  const slots=(...refs)=>refs.map(ref=>'<video data-cinematic-src="'+ref+'"></video>').join('');
  assert.deepEqual(selectMedia(slots('','',''),src),[]);
  copyMedia([],dest);assert.equal(fs.existsSync(path.join(dest,'media')),false);
  fs.writeFileSync(path.join(src,'media/hero.mp4'),valid);
  fs.writeFileSync(path.join(src,'media/unapproved.mp4'),valid);
  fs.writeFileSync(path.join(src,'media/secret.txt'),'private test fixture');
  const approved=selectMedia(slots('media/hero.mp4','',''),src);
  copyMedia(approved,dest);
  assert.deepEqual(fs.readdirSync(path.join(dest,'media')),['hero.mp4']);
  assert.deepEqual(fs.readFileSync(path.join(dest,'media/hero.mp4')),valid);
  assert.throws(()=>selectMedia(slots('../hero.mp4','',''),src),/Unapproved/);
  assert.throws(()=>selectMedia(slots('media/retail.mp4','',''),src),/Unapproved/);
  assert.throws(()=>selectMedia(slots('','media/retail.mp4',''),src),/ENOENT/);
  assert.throws(()=>selectMedia(slots('',''),src),/three/);
  assert.throws(()=>inspectMP4(Buffer.concat([box('ftyp',16),box('mdat',16),box('moov',12)])),/Fast-start/);
  assert.throws(()=>inspectMP4(Buffer.from('not MP4')),/Truncated|Invalid/);
  fs.writeFileSync(path.join(src,'media/retail.mp4'),Buffer.alloc(1000001));
  assert.throws(()=>selectMedia(slots('','media/retail.mp4',''),src),/over budget/);
  fs.symlinkSync(path.join(src,'media/hero.mp4'),path.join(src,'media/wholesale.mp4'));
  assert.throws(()=>selectMedia(slots('','','media/wholesale.mp4'),src),/unsafe/);
  fs.renameSync(path.join(src,'media'),path.join(src,'other'));
  fs.symlinkSync(path.join(src,'other'),path.join(src,'media'),'dir');
  assert.throws(()=>selectMedia(slots('media/hero.mp4','',''),src),/symlink/);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log('PASS approved media allowlist, size, MP4 structure and symlink isolation (fixtures, not video decode)');

const {releaseAssets,verifyBytes,releasePlan}=require('./audit.cjs');
const assets=releaseAssets(html);
assert.equal(assets.length,8);
assert.ok(assets.some(a=>a.url.startsWith('/studio.js?v=')));
assert.throws(()=>releaseAssets(html.replace(/studio\.js\?v=\d+/,'studio.js')),/release asset/);
assert.throws(()=>releaseAssets(html+'<script src="./studio.js?v=99"></script>'),/release asset/);
verifyBytes(Buffer.from('same'),Buffer.from('same'),'same fixture');
assert.throws(()=>verifyBytes(Buffer.from('new'),Buffer.from('old'),'stale fixture'),/Release mismatch: stale fixture/);
console.log('PASS strict release asset version and SHA-256 mismatch fixtures');

assert.throws(()=>releaseAssets(html+'<script src="./studio.js"></script>'),/Invalid versioned release asset/);
assert.throws(()=>releaseAssets(html.replace(/studio\.js\?v=\d+/,'studio.js?v=6&extra=1')),/Invalid versioned release asset/);
const releaseTmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'avtoa1-release-'));
try{
  for(const asset of assets)fs.copyFileSync(path.join(dist,asset.file),path.join(releaseTmp,asset.file));
  const emptyHtml=html.replace(/data-cinematic-src="[^"]*"/g,'data-cinematic-src=""');
  const plan=releasePlan(emptyHtml,releaseTmp);
  assert.equal(plan.length,8);
  assert.ok(plan.every(asset=>Buffer.isBuffer(asset.bytes)&&!asset.media));
  const box=(type,size)=>{const b=Buffer.alloc(size);b.writeUInt32BE(size);b.write(type,4,'ascii');return b;};
  const bytes=Buffer.concat([box('ftyp',16),box('moov',12),box('mdat',16)]);
  fs.mkdirSync(path.join(releaseTmp,'media'));
  fs.writeFileSync(path.join(releaseTmp,'media/hero.mp4'),bytes);
  fs.writeFileSync(path.join(releaseTmp,'media/unapproved.mp4'),bytes);
  const activeHtml=emptyHtml.replace('data-cinematic-src=""','data-cinematic-src="media/hero.mp4"');
  const active=releasePlan(activeHtml,releaseTmp);
  assert.equal(active.length,9);
  assert.deepEqual(active.filter(a=>a.media).map(a=>a.url),['/media/hero.mp4']);
  assert.deepEqual(active[8].bytes,bytes);
  fs.unlinkSync(path.join(releaseTmp,'media/hero.mp4'));
  assert.throws(()=>releasePlan(activeHtml,releaseTmp),/ENOENT/);
}finally{fs.rmSync(releaseTmp,{recursive:true,force:true});}
console.log('PASS strict release plan with approved media and no unapproved files');

const {verifyAsset,runChecks}=require('./audit.cjs');
(async()=>{
  const bytes=Buffer.from('abcd'),asset={file:'studio.js',bytes};
  const res=(body,type='application/javascript',status=200)=>new Response(body,{status,headers:{'Content-Type':type}});
  await verifyAsset(res(bytes),asset,'valid JS');
  await assert.rejects(()=>verifyAsset(res(bytes,'text/html'),asset,'wrong MIME'),/content type/);
  await assert.rejects(()=>verifyAsset(res('abcde'),asset,'oversize'),/exceeds release byte length/);
  await assert.rejects(()=>verifyAsset(res('abc'),asset,'short'),/release byte length/);
  await assert.rejects(()=>verifyAsset(res('abce'),asset,'stale'),/Release mismatch/);
  await verifyAsset(res(bytes,'image/png'),{file:'icon-192.png',bytes},'icon');
  await assert.rejects(()=>verifyAsset(res(bytes,'text/plain'),{file:'icon-512.png',bytes},'icon'),/content type/);
  await verifyAsset(res(bytes,'video/mp4'),{file:'media/hero.mp4',bytes,media:true},'video');
  let active=0,peak=0,visited=[];
  await assert.rejects(()=>runChecks([1,2,3,4,5,6],async n=>{
    active++;peak=Math.max(peak,active);visited.push(n);
    await Promise.resolve();active--;
    if(n===2||n===5)throw Error('failed-'+n);
  }),e=>e.message.includes('failed-2')&&e.message.includes('failed-5'));
  assert.equal(peak,4);assert.equal(visited.length,6);
  console.log('PASS bounded streamed release, MIME, icons and aggregated checks');
})().catch(error=>{console.error(error);process.exitCode=1;});

const {assetVersions,cacheEvidence}=require('./audit.cjs');
assert.equal(assetVersions('<script src="./studio.js?v=11"></script><link href="./signature.css?v=37">'),'studio.js@11, signature.css@37');
assert.equal(assetVersions('<p>No public tags</p>'),'(no version tags)');
assert.match(cacheEvidence(new Response('',{headers:{'cf-cache-status':'HIT','age':'123'}})),/cf-cache-status=HIT age=123/);
console.log('PASS live version and cache diagnostics');

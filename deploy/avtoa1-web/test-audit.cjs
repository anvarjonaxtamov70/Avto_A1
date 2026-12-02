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
inspect(response('text/html',{...general,...alternate}),html,'fallback');
assert.throws(()=>inspect(response('text/html',{...general,...alternate}),html,'home'));
assert.throws(()=>inspect(response('text/html',general),html,'fallback'));
assert.throws(()=>inspect(response('text/html',{}),html,'home'));
assert.throws(()=>inspect(response('text/html',general,503),html,'home'));
for(const [file,type,kind] of [['robots.txt','text/plain','robots'],['sitemap.xml','application/xml','sitemap'],['showcase.js','application/javascript','script'],['signature.css','text/css','style']]){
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
    "/showcase.js",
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

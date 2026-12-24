'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const dest=path.join(__dirname,'dist');
const images=['gazel.webp','parts.webp','bearing.webp','disc.webp','piston.webp'];
const publicFiles=['index.html','gold.css','gold.js','gallery.js',...images,'sitemap.xml'];
const icons=['icon-192.png','icon-512.png'];
const configurationFiles=['_headers'];
const {gzipSync}=require('node:zlib');
const source=path.join(root,'black-gold');
for(const file of images){
 const image=fs.readFileSync(path.join(source,file));
 assert.ok(image.length<300000 && image.toString('ascii',8,12)==='WEBP',file);
}
// Dedicated output only. Never copy the repository root or server source.
fs.rmSync(dest,{recursive:true,force:true});
fs.mkdirSync(path.join(dest,'icons'),{recursive:true});
for(const name of publicFiles)fs.copyFileSync(path.join(name==='sitemap.xml'?path.join(root,'links'):source,name),path.join(dest,name));
for(const name of configurationFiles)fs.copyFileSync(path.join(__dirname,name),path.join(dest,name));
for(const name of icons)fs.copyFileSync(path.join(root,'icons',name),path.join(dest,'icons',name));
fs.writeFileSync(path.join(dest,'robots.txt'),'User-agent: *\nAllow: /\nSitemap: https://avtoa1.uz/sitemap.xml\n');

const html=fs.readFileSync(path.join(dest,'index.html'),'utf8');
assert.doesNotMatch(html,/id="showcase"|href="#showcase"|showcase\.js/,'No public catalog');
assert.ok(html.includes('data-theme="dark"')&&html.includes('https://t.me/AvtoA1_bot')&&html.includes('https://t.me/AvtoA1_optum_bot'));
for(const match of html.matchAll(/(?:src|href)="\.\/([^"?#]+)(?:[?#][^"]*)?"/g))assert.ok(fs.existsSync(path.join(dest,match[1])),'Missing asset: '+match[1]);
assert.ok(html.includes('<link rel="canonical" href="https://avtoa1.uz/">'));
assert.ok(html.includes('https://avtoa1.uz/icons/icon-512.png'));
assert.ok(fs.readFileSync(path.join(dest,'sitemap.xml'),'utf8').includes('<loc>https://avtoa1.uz/</loc>'));
assert.deepEqual(fs.readdirSync(dest).sort(),[...publicFiles,...configurationFiles,'icons','robots.txt'].sort());
// Explicit budgets for initial HTML/CSS/JS, not remote catalog images or actual network timings.
const core=publicFiles.filter(name=>/\.(html|css|js)$/.test(name));
const sizes=core.map(name=>{const data=fs.readFileSync(path.join(dest,name));return {name,raw:data.length,gzip:gzipSync(data).length};});
const raw=sizes.reduce((n,x)=>n+x.raw,0),gzip=sizes.reduce((n,x)=>n+x.gzip,0);
assert.ok(raw<=150*1024,'Initial HTML/CSS/JS exceeds 150 KiB: '+raw);
assert.ok(gzip<=48*1024,'Estimated gzip size exceeds 48 KiB: '+gzip);
console.log('Initial assets: '+raw+' raw bytes, '+gzip+' estimated gzip bytes');
assert.doesNotMatch(html,/noindex| style="/);
assert.match(html,/AvtoA1_optum_bot[^\n]+Optum/);
assert.deepEqual([...html.matchAll(/src="([a-z]+[.]webp)"/g)].map(m=>m[1]).sort(),images.sort());
console.log('Public landing only: '+(publicFiles.length+icons.length+1)+' files plus Cloudflare header configuration. No backend, admin, credentials or root Mini App.');

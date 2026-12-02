'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const dest=path.join(__dirname,'dist');
const publicFiles=['index.html','style.css','signature.css','motion.js','analytics.js','experience.js','showcase.js','cinematic.js','sitemap.xml'];
const icons=['icon-192.png','icon-512.png'];
// Dedicated output only. Never copy the repository root or server source.
fs.rmSync(dest,{recursive:true,force:true});
fs.mkdirSync(path.join(dest,'icons'),{recursive:true});
for(const name of publicFiles)fs.copyFileSync(path.join(root,'links',name),path.join(dest,name));
for(const name of icons)fs.copyFileSync(path.join(root,'icons',name),path.join(dest,'icons',name));
const html=fs.readFileSync(path.join(dest,'index.html'),'utf8');
assert.ok(html.includes('data-theme="dark"')&&html.includes('https://t.me/AvtoA1_bot')&&html.includes('https://t.me/AvtoA1_optum_bot'));
for(const match of html.matchAll(/(?:src|href)="\.\/([^"?#]+)(?:[?#][^"]*)?"/g))assert.ok(fs.existsSync(path.join(dest,match[1])),'Missing asset: '+match[1]);
assert.deepEqual(fs.readdirSync(dest).sort(),[...publicFiles,'icons'].sort());
console.log('Public landing only: '+(publicFiles.length+icons.length)+' files. No backend, admin, credentials or root Mini App.');

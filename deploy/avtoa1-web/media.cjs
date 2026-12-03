'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const names=['hero','retail','wholesale'];
const limits=[1500000,1000000,1000000];
// Check top-level MP4 boxes and fast-start layout, not codec or visual quality.
function inspectMP4(data){
  const boxes=[];let offset=0;
  while(offset<data.length){
    assert.ok(data.length-offset>=8,'Truncated MP4 box');
    const size=data.readUInt32BE(offset),type=data.toString('ascii',offset+4,offset+8);
    assert.ok(size>=8&&size<=data.length-offset,'Invalid or unsupported MP4 box size');
    assert.match(type,/^[\x20-\x7e]{4}$/,'Invalid MP4 box type');
    boxes.push({type,size});offset+=size;
  }
  assert.ok(boxes[0]?.type==='ftyp'&&boxes[0].size>=16,'MP4 file type required');
  const moov=boxes.findIndex(b=>b.type==='moov'&&b.size>8),mdat=boxes.findIndex(b=>b.type==='mdat'&&b.size>8);
  assert.ok(moov>0&&mdat>moov,'Fast-start MP4 required (moov before mdat)');
  return boxes;
}
function selectMedia(html,source){
  const refs=[...html.matchAll(/\bdata-cinematic-src="([^"]*)"/g)].map(m=>m[1]);
  assert.equal(refs.length,names.length,'Expected three approved cinematic slots');
  const selected=[];
  for(let i=0;i<refs.length;i++){
    const ref=refs[i];if(!ref)continue;
    assert.equal(ref,'media/'+names[i]+'.mp4','Unapproved cinematic path or slot');
    const dir=path.join(source,'media'),file=path.join(source,ref);
    assert.ok(fs.lstatSync(dir).isDirectory(),'Media directory must not be a symlink');
    const stat=fs.lstatSync(file);
    assert.ok(stat.isFile()&&stat.size>0&&stat.size<=limits[i],'Media file missing, unsafe or over budget: '+ref);
    const bytes=fs.readFileSync(file);
    assert.ok(bytes.length<=limits[i],'Media exceeds size budget');
    inspectMP4(bytes);
    selected.push({ref,bytes});
  }
  return selected;
}
function copyMedia(selected,dest){
  if(!selected.length)return;
  fs.mkdirSync(path.join(dest,'media'),{recursive:true});
  for(const {ref,bytes} of selected)fs.writeFileSync(path.join(dest,ref),bytes);
  assert.deepEqual(fs.readdirSync(path.join(dest,'media')).sort(),selected.map(x=>path.basename(x.ref)).sort());
}
module.exports={inspectMP4,selectMedia,copyMedia};

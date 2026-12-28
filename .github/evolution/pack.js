'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const source=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
module.exports=function pack(site){
  function write(name,files){
    const src=files.map(source).join('\n;\n');
    const dir=path.join(site,'assets/js');
    fs.mkdirSync(dir,{recursive:true});
    const target='assets/js/'+name+'.'+crypto.createHash('sha256').update(src).digest('hex').slice(0,10)+'.js';
    fs.writeFileSync(path.join(site,target),src);
    return target;
  }
  const store=write('garage',['parts.js','shared.js','store.js']);
  const report=write('stockdesk',['parts.js','shared.js','report.js','desk.js']);
  const boot=write('entry',['boot.js']);
  const css=source('ui.css');
  if(/<\/style/i.test(css))throw Error('Invalid CSS');
  return '<style id="a8-style">'+css+'</style><script data-store="'+store+'" data-report="'+report+'" src="'+boot+'"></script>';
};

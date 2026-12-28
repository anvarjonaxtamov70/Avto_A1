'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
module.exports=function check({temp,styles,read}){
  const source=read('../../frontend/scripts/66-a1-stories-26-js.js');
  function fn(name){
    const i=source.indexOf('    function '+name+'(');
    assert.ok(i>=0,name);
    if(name==='anim')return source.slice(i,source.indexOf('\n',i));
    return source.slice(i,source.indexOf('\n    }',i)+6);
  }
  const story=['anim','openAnim','hideNow','insHideNow','openInsights'].map(fn).join('\n');
  const catalog=read('../../index.html').split('var CATALOG_TREE = [')[1].split('];')[0];
  const sections=['main-menu','katalog-menu','profile-section','wishlist-section','my-orders-section','aksessuar-parts',
    ...Array.from(catalog.matchAll(/modelsSection: '([^']+)'/g),m=>m[1]),
    ...Array.from(catalog.matchAll(/slug: '([^']+)'/g),m=>m[1]+'-parts')];
  assert.ok(sections.length>=6&&new Set(sections).size===sections.length);
  const mocks=`
    const sectionIds=${JSON.stringify(sections)};
    const S={},INS={},STATS={},DATA={},W={history:{pushState(){}}},noop=()=>{};
    const tierLow=()=>false,tierHigh=()=>true,cardEl=()=>S.card,cleanup=()=>{S.open=S.closing=false};
    const insBuild=noop,catName=noop,loadStats=noop,hap=noop,insRender=noop,
          teardownCurrent=noop,stopProgress=noop,clearTimers=noop;
  `;
  const script=[read('motion.js'),mocks,story,read('motion-test.js')].join('\n;\n');
  new (require('node:vm').Script)(script);
  const page=path.join(temp,'motion.html');
  fs.writeFileSync(page,'<!doctype html><html data-theme="dark"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">'+styles+'<style>'+read('ui.css')+'</style><body><script>'+script+'</script></body></html>');
  if(process.env.GITHUB_ACTIONS!=='true')return;
  for(const width of [430,320,1280]){
    const args=['--headless','--disable-gpu','--disable-background-networking','--user-data-dir='+temp+'/motion'+width,'--virtual-time-budget=4000','--window-size='+width+',860','--dump-dom','file://'+page];
    if(width===320)args.unshift('--force-prefers-reduced-motion');
    const dom=execFileSync('google-chrome',args,{encoding:'utf8',maxBuffer:8e6,timeout:30000,stdio:['ignore','pipe','pipe']});
    const attr=dom.match(/<body[^>]*>/)[0];
    console.log('Motion fixtures',width,attr);
    assert.ok(attr.includes('data-motion="63"')&&attr.includes('data-sections="'+sections.length+'"')&&!attr.includes('data-fault'),attr);
  }
};

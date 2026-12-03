'use strict';
const assert = require('node:assert/strict');
const { readFileSync,existsSync } = require('node:fs');
const {execFileSync}=require('node:child_process');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { chromium, webkit } = require('playwright');

const showcaseCore=require('../links/showcase.js');
const studioCore=require('../links/studio.js');
assert.equal(studioCore.scrollPose(12,600),0);
assert.equal(studioCore.scrollPose(0,600),0);
assert.equal(studioCore.scrollPose(-420,600),.78);
assert.equal(studioCore.scrollPose(-10000,600),.78);
assert.ok(studioCore.scrollPose(-210,600)>.38&&studioCore.scrollPose(-210,600)<.40);
const geometry=studioCore.mesh();
assert.ok(geometry instanceof Float32Array&&geometry.length>10000&&geometry.length<500000);
assert.equal(geometry.length%21,0);
assert.ok(geometry.every(Number.isFinite));
assert.deepEqual([...new Set(Array.from(geometry).filter((_,i)=>i%7===6).map(m=>Math.floor(m/3)))].sort(),[0,1,2,3]);
for(let i=0;i<geometry.length;i+=7)assert.ok(Math.abs(Math.hypot(...geometry.slice(i+3,i+6))-1)<.0001,'Unit mesh normal');
const fixture=[
 {id:1,name:'Test filtr',category:'gazel-next',categories:['gazel-next','chevy-cobalt','unknown'],code:'A-123',stock:4,price:120000,badge:'new',img:'https://i.ibb.co/test/photo.jpg',images:['https://i.ibb.co/test/photo.jpg','javascript:alert(1)','https://i.ibb.co/test/backup.png']},
 {id:2,name:'Test disk',category:'gazel-next',stock:0,price:80000,badge:'hot',oldPrice:100000},
 {id:3,name:'SECRET DRAFT',category:'sobol',is_draft:true,price:1,stock:9},
 {id:4,name:'Test bearing',price:10000,stock:1,flashUntil:1},
 {id:5,name:'Test sizes',product_type:'razmerli',sizes:{a:{stock:0},b:{stock:2}},price:15000},
 {id:6,name:'Test unknown',img:'javascript:alert(1)'},
 ...Array.from({length:5},(_,i)=>({id:20+i,name:'Test part '+i,price:5000,stock:1}))
];
const projection=showcaseCore.project(fixture,100);
assert.equal(projection.length,10);
assert.ok(!projection.some(p=>p.id===3));
assert.equal(projection.find(p=>p.id===4).price,null);
assert.equal(projection.find(p=>p.id===5).available,true);
assert.equal(projection.find(p=>p.id===6).image,'');
assert.deepEqual(projection.find(p=>p.id===1).images,['https://i.ibb.co/test/photo.jpg','https://i.ibb.co/test/backup.png']);
assert.equal(projection.find(p=>p.id===6).available,null);
assert.equal(showcaseCore.select(projection,'new').length,1);
assert.equal(showcaseCore.select(projection,'promo').length,1);
assert.equal(showcaseCore.photo('https://evil.example/test.jpg'),'');
assert.deepEqual(showcaseCore.groups(projection).map(g=>[g.slug,g.count]),[['gazel-next',2],['chevy-cobalt',1]]);
assert.equal(showcaseCore.select(projection,'all','chevy-cobalt').length,1);
assert.equal(showcaseCore.select(projection,'hot','chevy-cobalt').length,0);
assert.equal(showcaseCore.groups(showcaseCore.project(null)).length,0);
assert.deepEqual(showcaseCore.summarize([{id:1,name:'A'},{id:1,name:'B'},{id:2,is_draft:true},{id:'invalid',name:'C'},{id:3}]),{rows:5,draft:1,invalidId:1,missingName:1,duplicateId:1,eligible:1});
async function mockCatalog(context,fail=false){
 await context.route('https://avtoa1shop-default-rtdb.firebaseio.com/products.json**',route=>{
   assert.equal(route.request().url(),showcaseCore.ENDPOINT);
   return route.fulfill({status:fail?503:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(fail?{}:fixture)});
 });
 await context.route('https://i.ibb.co/**',route=>route.request().url().endsWith('/backup.png')?route.fulfill({path:join(root,'icons/icon-192.png'),contentType:'image/png'}):route.abort());
}

const root = join(__dirname, '..');
const dist=join(root,'deploy/avtoa1-web/dist');
if(!existsSync(join(dist,'index.html')))execFileSync(process.execPath,[join(root,'deploy/avtoa1-web/build.cjs')],{stdio:'inherit'});
const assets = {
  '/links/': ['links/index.html','text/html; charset=utf-8'],
  '/links/studio.js': ['links/studio.js','text/javascript; charset=utf-8'],
  '/links/cinematic.js': ['links/cinematic.js','text/javascript; charset=utf-8'],
  '/links/signature.css': ['links/signature.css','text/css; charset=utf-8'],
  '/links/style.css': ['links/style.css','text/css; charset=utf-8'],
  '/links/showcase.js': ['links/showcase.js','text/javascript; charset=utf-8'],
  '/links/experience.js': ['links/experience.js','text/javascript; charset=utf-8'],
  '/links/analytics.js': ['links/analytics.js','text/javascript; charset=utf-8'],
  '/links/motion.js': ['links/motion.js','text/javascript; charset=utf-8'],
  '/icons/icon-192.png': ['icons/icon-192.png','image/png']
};
for(const [url,[file,mime]] of Object.entries({...assets})){
  if(url.startsWith('/links/'))assets[url.slice('/links'.length)]=['deploy/avtoa1-web/dist/'+file.slice('links/'.length),mime];
}
assets['/robots.txt']=['deploy/avtoa1-web/dist/robots.txt','text/plain; charset=utf-8'];
assets['/sitemap.xml']=['deploy/avtoa1-web/dist/sitemap.xml','application/xml; charset=utf-8'];
assets['/icons/icon-512.png']=['deploy/avtoa1-web/dist/icons/icon-512.png','image/png'];
const server = createServer((req,res) => {
  const file = assets[req.url.split('?')[0]];
  if (!file) { res.writeHead(404); res.end(); return; }
  res.writeHead(200,{'Content-Type':file[1]});
  res.end(readFileSync(join(root,file[0])));
});
const links = [
  'https://t.me/AvtoA1_bot',
  'https://t.me/AvtoA1_optum_bot',
  'tel:+998882893030',
  'https://t.me/anvaraxtamov2004',
  'https://www.instagram.com/avto_a1.uz/',
  'https://yandex.ru/maps?whatshere%5Bzoom%5D=17&whatshere%5Bpoint%5D=66.896171,39.608561&si=7kbyreaarzbzkfn6rfnajphkbw',
  'https://maps.app.goo.gl/z64T78S5SNaTe4dQ7?g_st=ic'
];
async function verify(browser, base, width, height, reducedMotion, javaScriptEnabled) {
  const context = await browser.newContext({viewport:{width,height},reducedMotion,javaScriptEnabled});
  try {
    await mockCatalog(context);
    const page = await context.newPage();
    const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    await page.goto(base+'/links/');
    for (const href of links) assert.ok(await page.locator('a').evaluateAll((els, url)=>els.some(el=>el.getAttribute('href')===url),href),href);
    assert.equal(await page.locator('h1').count(),1);
    assert.equal(await page.locator('#quick-island').isVisible(),javaScriptEnabled);
    assert.ok(!/gazel|газел/i.test(await page.locator('h1').textContent()));
    assert.equal(await page.locator('.ambient-3d').count(),0,'No per-frame canvas');
    assert.equal(await page.locator('#brand-intro').count(),1);
    if(!javaScriptEnabled||reducedMotion==='reduce')assert.equal(await page.locator('#brand-intro').isVisible(),false);
    assert.equal(await page.locator('.island-bar').evaluate(el=>getComputedStyle(el).backdropFilter||getComputedStyle(el).webkitBackdropFilter),'none');
    assert.equal(await page.locator('#analytics-preferences').isVisible(),false);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://avtoa1.uz/');
    const business=JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
    assert.equal(business['@type'],'AutoPartsStore');
    assert.equal(business.telephone,'+998882893030');
    assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'),'https://avtoa1.uz/icons/icon-512.png');
    assert.equal(await page.locator('.preferences').isVisible(),javaScriptEnabled);
    assert.equal(await page.locator('html').getAttribute('lang'),'uz');
    assert.ok(await page.locator('h1').isVisible());
    assert.ok(await page.locator('.shop-card').count()===2);
    const buttons=await page.locator('.shop-card').evaluateAll(els=>els.map(el=>{
      const r=el.getBoundingClientRect();
      return {height:r.height,width:r.width,top:r.top,bottom:r.bottom};
    }));
    assert.equal(buttons.length,2);
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('#theme-toggle').count(),0);
    const action=await page.locator('.signature-hero-cta').boundingBox();
    assert.ok(action&&action.height>=44&&action.y>=0&&action.y+action.height<=height,'Hero CTA first screen');
    const art=await page.locator('.hero-art').boundingBox(),copy=await page.locator('.hero-copy').boundingBox();
    assert.ok(art&&copy&&art.width>140&&art.height>=190);
    if(width<=720)assert.ok(art.y+art.height<=copy.y+1,'Portrait art above copy');
    else assert.ok(copy.x+copy.width<=art.x+1,'Landscape text and art separate');
    assert.equal(await page.locator('input[type="search"]').count(),0);
    for (const b of buttons) {
      assert.ok(b.height>=280 && b.width>=200,'Primary CTA too small at '+width);
      assert.ok(b.top>=0,'Primary CTA reachable in document at '+width);
    }
    if(width<=720) assert.ok(buttons[1].top>=buttons[0].bottom,'Mobile cards must be stacked');
    assert.equal(await page.locator('.shop-button').count(),0);
    assert.deepEqual(await page.locator('.shop-visual use').evaluateAll(els=>els.map(el=>el.getAttribute('href'))),['#part-rotor','#part-bearing']);
    for(const el of await page.locator('.shop-action').all()){const r=await el.boundingBox();assert.ok(r&&r.height>=44,'Compact action remains touch readable');}
    assert.ok((await page.locator('h1').textContent()).includes('Avto ehtiyot'));
    for (const el of await page.locator('.contact-row,.map-button').all()) {
      const r=await el.boundingBox();
      assert.ok(r && r.height>=44,'Secondary touch target too small');
    }
    assert.equal(await page.locator('.coordinate-row,#copy-coordinates,#copy-status').count(),0);
    assert.ok(!(await page.locator('body').innerText()).includes('39.608561'));
    assert.equal(await page.locator('.contact-icon .app-glyph').count(),3);
    assert.equal(await page.locator('.map-mark .app-glyph').count(),2);
    assert.equal(await page.locator('.ambient-scene,.ambient-part,.hero-rotor').count(),0);
    assert.equal(await page.locator('.section-scene').count(),3);
    assert.equal(await page.locator('.hero-spark use').getAttribute('href'),'#part-spark-plug');
    assert.deepEqual(await page.locator('.section-part use').evaluateAll(els=>els.map(el=>el.getAttribute('href'))),['#part-rotor','#part-piston','#part-bearing']);
    assert.ok(await page.locator('.section-scene').evaluateAll(els=>els.every(el=>getComputedStyle(el).position==='absolute'&&getComputedStyle(el).pointerEvents==='none')));
    assert.ok(await page.locator('.section-part,.hero-spark').evaluateAll(els=>els.every(el=>getComputedStyle(el).animationName==='none'&&getComputedStyle(el).filter==='none')));

    for(const base of await page.locator('.depth-base').all()) assert.equal(await base.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','No solid button pedestal');
    assert.equal(await page.locator('.depth-control > .depth-face').count(),5);
    assert.equal(await page.locator('.depth-control > .depth-base').count(),5);
    assert.equal(await page.locator('.app-crown').count(),5);
    assert.ok(await page.locator('.app-crown').evaluateAll(els=>els.every(el=>{
      const s=getComputedStyle(el);return s.boxShadow==='none'&&s.transform==='none'&&s.animationName==='none';
    })),'Flat contact icons without continuous motion');
    const contacts=await page.locator('.contact-row').evaluateAll(els=>els.map(el=>{
      const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};
    }));
    if(width>=1024){
      assert.ok(contacts.every(r=>Math.abs(r.top-contacts[0].top)<1),'Desktop contact grid');
      assert.ok(contacts[1].left>=contacts[0].right&&contacts[2].left>=contacts[1].right,'Contact cards do not overlap');
    }else assert.ok(contacts[1].top>=contacts[0].bottom&&contacts[2].top>=contacts[1].bottom,'Stacked contact cards');
    assert.ok(await page.locator('.contact-text,.address>div,.map-button .depth-face').evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)),'Secondary text fits available width');
    const symbolRefs=await page.locator('svg use').evaluateAll(els=>els.every(el=>!!document.querySelector(el.getAttribute('href'))));
    assert.ok(symbolRefs,'All vector icons must resolve locally');
    if(javaScriptEnabled && reducedMotion==='no-preference'){
      assert.equal(await page.locator('.contact-row .depth-face').first().evaluate(el=>getComputedStyle(el).animationName),'none');
      const face=page.locator('.contact-row .depth-face').first();
      const hit=page.locator('.contact-row').first();
      assert.ok(await face.isVisible());
      // Synthetic primary touch tests the visual press state without following a live external URL.
      await hit.dispatchEvent('pointerdown',{pointerId:7,pointerType:'touch',isPrimary:true,button:0,bubbles:true});
      assert.ok(await hit.evaluate(el=>el.classList.contains('is-pressed')));
      await page.waitForFunction(()=>{const m=new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.contact-row .depth-face')).transform);return m.a<1;});
      await hit.dispatchEvent('pointercancel',{pointerId:7,pointerType:'touch',isPrimary:true,bubbles:true});
      assert.ok(!(await hit.evaluate(el=>el.classList.contains('is-pressed'))));
      await hit.dispatchEvent('pointermove',{pointerId:1,pointerType:'mouse',isPrimary:true,clientX:20,clientY:20,bubbles:true});
      assert.ok(await hit.evaluate(el=>!el.classList.contains('is-tilting')&&el.style.getPropertyValue('--ry')===''));
      await hit.dispatchEvent('pointerleave',{pointerId:1,pointerType:'mouse',isPrimary:true});
      assert.ok(!(await hit.evaluate(el=>el.classList.contains('is-tilting'))));
      // Static section backgrounds must move with their own section, never mutate
      // opacity or transforms during slow scroll, rapid fling or reversal.
      const snap=()=>page.locator('.section-part,.hero-spark').evaluateAll(els=>els.map(el=>({style:el.getAttribute('style'),opacity:getComputedStyle(el).opacity,transform:getComputedStyle(el).transform})));
      const before=await snap();
      const top=await page.locator('#shops').evaluate(el=>el.getBoundingClientRect().top);
      await page.evaluate(()=>window.scrollTo({top:30,behavior:'instant'}));
      const nextTop=await page.locator('#shops').evaluate(el=>el.getBoundingClientRect().top);
      assert.ok(Math.abs(top-nextTop-30)<2,'Background follows document scroll');
      for(const progress of [.02,.08,.03,.5,1,.75,0]){
        await page.evaluate(p=>window.scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*p,behavior:'instant'}),progress);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.deepEqual(await snap(),before,'No scroll-dependent visual mutation');
      }
      assert.equal(await page.locator('.location-card').evaluate(el=>getComputedStyle(el).opacity),'1');
    } else {
      assert.equal(await page.locator('.contact-row .depth-face').first().evaluate(el=>getComputedStyle(el).animationName),'none');
      assert.equal(await page.locator('html').evaluate(el=>el.classList.contains('motion-on')),false);
      assert.equal(await page.locator('.section-part').first().evaluate(el=>el.style.opacity),'');
    }
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
    assert.equal(overflow,false,'horizontal overflow at '+width);
    if(javaScriptEnabled && reducedMotion==='no-preference'){
      await page.locator('#location').scrollIntoViewIfNeeded();
      await page.locator('.location-card').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.location-card')).opacity)>.99);
    } else {
      assert.equal(await page.locator('.location-card').evaluate(el=>getComputedStyle(el).opacity),'1');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS '+width+'x'+height+' motion='+reducedMotion+' JS='+javaScriptEnabled);
  } finally { await context.close(); }
}
async function verifyPreferences(browser,base,width,height,reducedMotion){
  const context=await browser.newContext({viewport:{width,height},reducedMotion});
  try{
    await mockCatalog(context);
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/links/');
    const language=page.locator('#lang-toggle');
    await language.waitFor({state:'visible'});
    assert.equal(await page.locator('#theme-toggle').count(),0);
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'),'#0b0c0e');
    await page.evaluate(()=>localStorage.setItem('avtoa1.links.theme','light'));
    assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).colorScheme),'dark');
    assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(11, 12, 14)');
    assert.equal(await page.locator('.section-scene').first().isVisible(),false);
    assert.equal(await page.locator('.hero .eyebrow').isVisible(),false);
    assert.equal(await page.locator('.shop-action').first().evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
    assert.equal(await page.locator('.contact-row .depth-face').first().evaluate(el=>getComputedStyle(el).boxShadow),'none');
    await language.click();
    assert.equal(await page.locator('html').getAttribute('lang'),'ru');
    assert.equal(await language.textContent(),'UZ');
    assert.equal(await page.locator('#shop-title').textContent(),'Интернет-магазины');
    await page.locator('#island-toggle').click();
    assert.equal(await page.locator('#island-toggle').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#island-panel a').count(),5);
    assert.ok(await page.locator('#island-panel').isVisible());
    await page.keyboard.press('Escape');
    await page.locator('#island-panel').waitFor({state:'hidden'});
    assert.equal(await page.locator('#island-toggle').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#location-title').textContent(),'Адрес магазина');
    assert.ok(await page.locator('.contact-text,.address>div,.map-button .depth-face').evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)),'Russian contact and address text fits');
    assert.ok(await page.locator('[data-ru]').evaluateAll(els=>els.every(el=>el.textContent===el.dataset.ru)));
    assert.equal(await page.locator('.island-call').getAttribute('aria-label'),'Позвонить');
    for(const href of links) assert.ok(await page.locator('a').evaluateAll((els,url)=>els.some(el=>el.getAttribute('href')===url),href));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    // The larger dark hero intentionally changes the previous compact V12 layout.
    // Keep one primary action on the first screen and verify both shops are reachable.
    const primary=page.locator('.signature-hero-cta');
    const heroAction=await primary.boundingBox();
    assert.ok(heroAction&&heroAction.width>=140&&heroAction.height>=44&&heroAction.y>=0&&heroAction.y+heroAction.height<=height,'Russian hero CTA fits first screen');
    assert.equal(await primary.getAttribute('href'),'#shops');
    for(const b of await page.locator('.shop-card').all()){
      await b.scrollIntoViewIfNeeded();
      const r=await b.boundingBox();
      assert.ok(r&&r.width>=200&&r.height>=280,'Russian shop card stays reachable');
    }
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.reload();
    await language.waitFor({state:'visible'});
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark','Ignore legacy light setting on reload');
    assert.equal(await page.locator('html').getAttribute('lang'),'ru');
    await language.click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('html').getAttribute('lang'),'uz');
    assert.equal(await page.locator('#shop-title').textContent(),'Onlayn do‘konlar');
    assert.deepEqual(errors,[]);
    console.log('PASS preferences '+width+'x'+height+' '+reducedMotion);
  }finally{await context.close();}
}
async function verifyAnalytics(browser,base){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try{
    await mockCatalog(context);
    const page=await context.newPage();
    let loads=0;
    await page.route(base+'/links/',async route=>{
      const html=readFileSync(join(root,'links/index.html'),'utf8').replace('name="avtoa1-analytics-id" content=""','name="avtoa1-analytics-id" content="G-TEST123456"');
      await route.fulfill({contentType:'text/html',body:html});
    });
    await page.route('https://www.googletagmanager.com/**',route=>{loads++;return route.fulfill({contentType:'text/javascript',body:''});});
    await page.goto(base+'/links/');
    const toggle=page.locator('#analytics-toggle');
    await toggle.waitFor({state:'visible'});
    assert.equal(loads,0);
    assert.equal(await page.evaluate(()=>typeof window.gtag),'undefined');
    await toggle.click();
    await page.waitForFunction(()=>window.dataLayer?.some(a=>a[0]==='event'&&a[1]==='page_view'));
    const click=async selector=>page.locator(selector).first().evaluate(el=>{
      el.addEventListener('click',e=>e.preventDefault(),{once:true});
      el.click();
    });
    await click('.shop-card.retail');
    await click('.shop-card.wholesale');
    assert.deepEqual(await page.evaluate(()=>window.dataLayer.filter(a=>a[1]==='avtoa1_outbound').map(a=>a[2].destination)),['retail_bot','wholesale_bot']);
    await toggle.click();
    await click('.shop-card.retail');
    assert.equal(await page.evaluate(()=>window.dataLayer.filter(a=>a[1]==='avtoa1_outbound').length),2);
    assert.equal(await page.evaluate(()=>window['ga-disable-G-TEST123456']),true);
    await page.reload();
    await toggle.waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>typeof window.gtag),'undefined');
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    console.log('PASS analytics consent and outbound event contract');
  }finally{await context.close();}
}
async function verifyShowcase(browser,base,fail=false){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  try{
    await mockCatalog(context,fail);
    const page=await context.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/links/');
    await page.locator('#showcase').scrollIntoViewIfNeeded();
    if(fail){
      await page.waitForFunction(()=>document.getElementById('showcase-status').textContent.includes('yuklanmadi'));
      assert.equal(await page.locator('.showcase-card').count(),0);
    }else{
      await page.locator('.showcase-card').first().waitFor({state:'visible'});
      assert.equal(await page.locator('.showcase-card').count(),6);
      await page.locator('[data-model="chevy-cobalt"]').click();
      assert.equal(await page.locator('.showcase-card').count(),1);
      assert.equal(await page.locator('[data-model="chevy-cobalt"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('[data-model="sobol"],[data-model="unknown"]').count(),0);
      await page.locator('[data-model="all"]').click();
      assert.equal(await page.locator('.showcase-card').count(),6);
      const retained=await page.locator('.showcase-card').first().elementHandle();
      const retainedModel=await page.locator('[data-model="all"]').elementHandle();
      await page.locator('#showcase-more').click();
      assert.equal(await page.locator('.showcase-card').count(),10);
      assert.equal(await retained.evaluate(el=>el===document.querySelector('.showcase-card')),true,'Load more preserves existing product and image node');
      assert.equal(await retainedModel.evaluate(el=>el===document.querySelector('[data-model="all"]')),true,'Load more preserves model controls');
      await retained.dispose();await retainedModel.dispose();
      assert.equal(await page.getByText('SECRET DRAFT').count(),0);
      await page.locator('[data-filter="new"]').click();
      assert.equal(await page.locator('.showcase-card').count(),1);
      assert.equal(await page.locator('.showcase-card').first().getAttribute('href'),'https://t.me/AvtoA1_bot');
      await page.locator('[data-filter="all"]').click();
      assert.equal(await page.locator('#showcase-query,.showcase-search,input[type="search"],[role="searchbox"]').count(),0);
      await page.locator('[data-filter="hot"]').click();
      assert.equal(await page.locator('.showcase-card').count(),1);
      assert.equal(await page.locator('.showcase-card h3').textContent(),'Test disk');
      await page.locator('#showcase-instock').click();
      assert.equal(await page.locator('.showcase-card').count(),0);
      assert.equal(await page.locator('#showcase-hint').isVisible(),true);
      assert.equal(await page.locator('#showcase-clear').isVisible(),true);
      assert.ok((await page.locator('#showcase-status').textContent()).includes('topilmadi'));
      await page.locator('#showcase-clear').click();
      assert.equal(await page.locator('.showcase-card').count(),6);
      assert.equal(await page.locator('#showcase-instock').getAttribute('aria-pressed'),'false');
      await page.locator('[data-filter="new"]').click();
      assert.equal(await page.locator('.showcase-card h3').textContent(),'Test filtr');
      const product=page.locator('.showcase-card').first(),dialog=page.locator('#showcase-detail');
      await product.scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>{const img=document.querySelector('.showcase-card img');return img?.src.endsWith('/backup.png')&&img.complete&&img.naturalWidth>0&&!img.parentElement.classList.contains('image-pending');});
      assert.equal(await product.locator('.showcase-image-fallback').isVisible(),false);
      await product.click();
      await dialog.waitFor({state:'visible'});
      assert.equal(await dialog.locator('#showcase-detail-title').textContent(),'Test filtr');
      assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).overflowY),'hidden');
      assert.ok((await dialog.locator('.detail-code').textContent()).includes('A-123'));
      assert.ok((await dialog.locator('.detail-models').textContent()).includes('Gazel Next'));
      assert.equal(await dialog.locator('.detail-open').getAttribute('href'),'https://t.me/AvtoA1_bot');
      assert.equal(await page.locator('#showcase-detail-close').evaluate(el=>el===document.activeElement),true);
      await page.waitForFunction(()=>{const img=document.querySelector('.detail-media img');return img?.src.endsWith('/backup.png')&&img.complete&&img.naturalWidth>0;});
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.activeElement?.classList.contains('showcase-card'));
      assert.notEqual(await page.locator('html').evaluate(el=>getComputedStyle(el).overflowY),'hidden');
      await product.click();
      await dialog.waitFor({state:'visible'});
      await page.locator('#showcase-detail-close').click();
      await dialog.waitFor({state:'hidden'});
      const previousResult=await page.locator('.showcase-card').elementHandle();
      await page.locator('[data-filter="new"]').click();
      assert.equal(await previousResult.evaluate(el=>el===document.querySelector('.showcase-card')),true,'Unchanged selection keeps the same card');
      await previousResult.dispose();
      await page.locator('[data-filter="all"]').click();
      await page.locator('#showcase-more').click();
      assert.equal(await page.locator('.showcase-card').count(),10);
      await page.locator('#lang-toggle').click();
      assert.equal(await page.locator('#showcase-query,.showcase-search,input[type="search"],[role="searchbox"]').count(),0);
      assert.equal(await page.locator('.showcase-card').count(),10);
      assert.equal(await page.locator('[data-filter="all"]').textContent(),'Все');
    }
    assert.ok(await page.locator('.showcase-all').isVisible());
    assert.deepEqual(errors,[]);
    console.log('PASS showcase '+(fail?'network failure':'live catalog fixture'));
  }finally{await context.close();}
}
async function verifyFluid(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 try{
  await mockCatalog(context);
  await context.addInitScript(()=>{
    window.__introObserved=false;
    const watch=new MutationObserver(()=>{const e=document.getElementById('brand-intro');if(e&&!e.hidden&&e.classList.contains('is-playing'))window.__introObserved=true;});
    watch.observe(document,{subtree:true,attributes:true,childList:true});
  });
  const page=await context.newPage();
  await page.goto(base+'/links/');
  await page.waitForFunction(()=>window.__introObserved);
  assert.ok(await page.locator('#brand-intro').evaluate(el=>parseFloat(getComputedStyle(el).animationDuration)<=.8),'Intro duration budget');
  await page.locator('#brand-intro').waitFor({state:'hidden'});
  await page.reload();
  await page.waitForFunction(()=>window.__introObserved);
  const toggle=page.locator('#island-toggle');
  await toggle.click();
  await page.locator('#island-panel').waitFor({state:'visible'});
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await page.waitForTimeout(200);
  assert.ok(await page.locator('#island-panel').isVisible());
  await page.keyboard.press('Escape');
  await page.locator('#island-panel').waitFor({state:'hidden'});
  await page.locator('#brand-intro').waitFor({state:'hidden'});
  assert.ok(await page.locator('canvas').count()<=1,'At most one studio renderer');
  const before=await page.locator('#shops .section-part').evaluate(el=>el.style.transform);
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#shops .section-part').evaluate(el=>el.style.transform),before,'No idle background mutation');
  console.log('PASS fluid intro repeat, island rapid reversal, idle background');
 }finally{await context.close();}
}
async function verifyCinematic(browser,base){
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
 try{
  await mockCatalog(context);
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/links/');
  assert.equal(await page.locator('video').count(),3);
  assert.equal(await page.locator('video[src]').count(),0);
  assert.equal(await page.locator('#cinematic-toggle').isVisible(),false);
  // Simulate media lifecycle without claiming a real video codec/decoder test.
  // Production assets remain empty until approved original footage exists.
  await page.route(base+'/links/',route=>{
   const html=readFileSync(join(root,'links/index.html'),'utf8');
   let i=0;const names=['hero','retail','wholesale'];
   return route.fulfill({contentType:'text/html',body:html.replace(/data-cinematic-src=""/g,()=> 'data-cinematic-src="media/'+names[i++]+'.mp4"')});
  });
  await context.addInitScript(()=>{
   window.__media={running:new Set(),max:0,requests:[],reject:false};
   Object.defineProperty(HTMLMediaElement.prototype,'src',{configurable:true,get(){return this.dataset.testSource||'';},set(v){this.dataset.testSource=v;window.__media.requests.push(v);}});
   HTMLMediaElement.prototype.play=function(){
    if(window.__media.reject)return Promise.reject(new Error('autoplay refused'));
    window.__media.running.add(this);window.__media.max=Math.max(window.__media.max,window.__media.running.size);return Promise.resolve();
   };
   HTMLMediaElement.prototype.pause=function(){window.__media.running.delete(this);};
  });
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('.hero').classList.contains('media-playing'));
  assert.equal(await page.evaluate(()=>window.__media.running.size),1);
  const card=page.locator('.shop-card.retail');
  await card.hover();
  await page.waitForFunction(()=>document.querySelector('.shop-card.retail').classList.contains('media-playing'));
  assert.equal(await page.locator('.hero').evaluate(el=>el.classList.contains('media-playing')),false);
  assert.equal(await page.evaluate(()=>window.__media.max),1);
  await page.locator('.header').hover();
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>document.querySelector('.hero').classList.contains('media-playing'));
  await page.locator('#cinematic-toggle').click();
  assert.equal(await page.evaluate(()=>window.__media.running.size),0);
  assert.equal(await page.locator('#cinematic-toggle').getAttribute('aria-pressed'),'true');
  await page.reload();
  await page.locator('#cinematic-toggle').waitFor({state:'visible'});
  // Restored scroll can differ after reload on WebKit.
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.waitForFunction(()=>{const r=document.querySelector('.hero').getBoundingClientRect();return Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(0,r.top))/r.height>=.35;});
  assert.equal(await page.locator('#cinematic-toggle').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>window.__media.requests.length),0);
  await page.locator('#cinematic-toggle').click();
  assert.equal(await page.locator('#cinematic-toggle').getAttribute('aria-pressed'),'false');
  await page.waitForFunction(()=>document.querySelector('.hero').classList.contains('media-playing'));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>window.__media.running.size===0);
  assert.equal(await page.locator('#cinematic-toggle').isVisible(),false);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.querySelector('.hero').classList.contains('media-playing'));
  await page.locator('#cinematic-toggle').click();
  await page.evaluate(()=>window.__media.reject=true);
  await page.locator('#cinematic-toggle').click();
  await page.waitForFunction(()=>!document.querySelector('.hero').classList.contains('media-playing')&&window.__media.running.size===0);
  assert.equal(await page.evaluate(()=>window.__media.max),1);
  assert.deepEqual(errors,[]);
  console.log('PASS cinematic mocked lifecycle, no-source fallback, one-owner, pause, reduced motion, rejected playback');
 }finally{await context.close();}
}
async function verifyScenes(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 try{
  await mockCatalog(context);
  const page=await context.newPage();
  await context.addInitScript(()=>localStorage.setItem('avtoa1.links.theme','light'));
  await page.goto(base+'/links/');
  await page.locator('.signature-hero-cta').waitFor({state:'visible'});
  const scenes=page.locator('main>[data-scene]');
  assert.equal(await scenes.count(),5);
  const snap=()=>scenes.evaluateAll(els=>els.map(el=>{
    const s=getComputedStyle(el),r=el.getBoundingClientRect();
    return {key:el.dataset.scene,bg:s.backgroundColor,image:s.backgroundImage,position:s.position,width:r.width,left:r.left,style:el.getAttribute('style')};
  }));
  const before=await snap();
  assert.deepEqual(before.map(s=>s.key),['hero','shops','catalog','contact','visit']);
  assert.deepEqual(before.slice(1).map(s=>s.bg),['rgb(24, 27, 31)','rgb(16, 18, 20)','rgb(29, 32, 36)','rgb(11, 12, 14)']);
  assert.ok(before.every(s=>s.position==='relative'&&Math.abs(s.width-390)<1&&Math.abs(s.left)<1),'Full-bleed scene boundaries');
  assert.equal(await page.locator('#shops h2').evaluate(el=>getComputedStyle(el).color),'rgb(245, 245, 245)');
  for(const progress of [.01,.06,.3,.68,1,.3,0]){
    await page.evaluate(p=>window.scrollTo({top:(document.documentElement.scrollHeight-innerHeight)*p,behavior:'instant'}),progress);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.deepEqual(await snap(),before,'Scene appearance does not mutate on scroll');
  }
  await page.locator('.signature-hero-cta').click();
  await page.waitForFunction(()=>location.hash==='#shops');
  assert.equal(await page.locator('.shop-card.retail').getAttribute('href'),'https://t.me/AvtoA1_bot');
  assert.equal(await page.locator('#theme-toggle').count(),0);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  console.log('PASS Signature scene sequence, native scroll, primary navigation and dark-only mode');
 }finally{await context.close();}
}
async function verifyShopCards(browser,base){
 const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'no-preference'});
 try{
  await mockCatalog(context);
  const page=await context.newPage();
  await page.goto(base+'/links/');
  const card=page.locator('.shop-card.retail');
  await page.locator('#brand-intro').waitFor({state:'hidden'});
  // Move the real pointer without Playwright locator.hover() auto-scrolling.
  // Center the entire card first, then measure after the scroll has settled.
  await page.mouse.move(5,5);
  await card.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const before=await card.boundingBox();
  const otherBefore=await page.locator('.shop-card.wholesale').boundingBox();
  assert.ok(before&&before.y>=0&&before.y+before.height<=1000,'Card fully visible before hover');
  const scrollBefore=await page.evaluate(()=>({x:scrollX,y:scrollY}));
  const artwork=card.locator('.shop-visual svg');
  const initial=await artwork.evaluate(el=>getComputedStyle(el).transform);
  await page.mouse.move(before.x+before.width/2,before.y+before.height/2);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.retail .shop-action')).backgroundColor==='rgb(255, 255, 255)');
  await page.waitForFunction(initial=>getComputedStyle(document.querySelector('.retail .shop-visual svg')).transform!==initial,initial);
  assert.deepEqual(await page.evaluate(()=>({x:scrollX,y:scrollY})),scrollBefore,'Hover does not move document scroll');
  assert.deepEqual(await card.boundingBox(),before,'Hover preserves card geometry');
  assert.deepEqual(await page.locator('.shop-card.wholesale').boundingBox(),otherBefore,'Hover preserves neighbouring geometry');
  const action=await card.locator('.shop-action').boundingBox();
  assert.ok(action&&action.width>before.width*.75,'Single spacious shop action');
  await page.setViewportSize({width:390,height:844});
  const mobile=await page.locator('.shop-card.retail').boundingBox(),mobileOther=await page.locator('.shop-card.wholesale').boundingBox();
  assert.ok(mobile&&mobileOther&&mobileOther.y>=mobile.y+mobile.height,'Portrait shops stack');
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.header').hover();
  await page.keyboard.press('Tab');
  await card.focus();
  assert.ok(await card.evaluate(el=>el===document.activeElement));
  assert.equal(await card.locator('button,a,input').count(),0,'No nested interactive target');
  assert.equal(await card.getAttribute('href'),'https://t.me/AvtoA1_bot');
  assert.equal(await page.locator('.shop-card.wholesale').getAttribute('href'),'https://t.me/AvtoA1_optum_bot');
  assert.equal(await page.locator('video[src]').count(),0,'No invented media assets');
  await page.emulateMedia({reducedMotion:'reduce'});
  await card.hover();
  assert.equal(await artwork.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  console.log('PASS cinematic shop card hover, geometry, keyboard and no-source fallback');
 }finally{await context.close();}
}
async function verifyEmptyCatalog(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 try{
  let calls=0;
  await context.route('https://avtoa1shop-default-rtdb.firebaseio.com/products.json**',route=>{
   calls++;return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(calls===1?null:fixture)});
  });
  await context.route('https://i.ibb.co/**',route=>route.abort());
  const page=await context.newPage();
  await page.goto(base+'/links/');
  await page.locator('#showcase').scrollIntoViewIfNeeded();
  await page.locator('#showcase-retry').waitFor({state:'visible'});
  assert.equal(await page.locator('#showcase-controls').isVisible(),false);
  assert.equal(await page.locator('.showcase-card').count(),0);
  assert.equal(await page.locator('.showcase-all').isVisible(),true);
  assert.ok((await page.locator('#showcase-status').textContent()).includes('bo‘sh'));
  await page.locator('#showcase-retry').click();
  await page.locator('.showcase-card').first().waitFor({state:'visible'});
  assert.equal(calls,2);
  assert.equal(await page.locator('#showcase-controls').isVisible(),true);
  assert.equal(await page.locator('#showcase-retry').isVisible(),false);
  assert.equal(await page.locator('[data-model="gazel-next"]').count(),1);
  console.log('PASS empty source, retry recovery and real catalog model filtering');
 }finally{await context.close();}
}
async function verifyCompactNavigation(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
 try{
  await mockCatalog(context);
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/links/');
  const toggle=page.locator('#island-toggle'),panel=page.locator('#island-panel');
  assert.equal(await page.locator('.nav-contact').count(),0);
  assert.equal(await page.locator('.island-mark').count(),0);
  assert.equal(await page.locator('.island-catalog').getAttribute('href'),'#showcase');
  assert.equal(await page.locator('.island-call').getAttribute('href'),'tel:+998882893030');
  const bar=await page.locator('.island-bar').boundingBox();
  assert.ok(bar&&bar.width<=220&&bar.height<=54,'Compact island footprint');
  for(const el of await page.locator('.island-bar a,.island-bar button').all()){
    const r=await el.boundingBox();assert.ok(r&&r.width>=44&&r.height>=44,'Touch target');
  }
  await toggle.focus();await page.keyboard.press('Enter');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.equal(await panel.evaluate(el=>el.inert),false);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.island-call').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Tab');
  assert.equal(await panel.locator('a').first().evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  assert.equal(await panel.isVisible(),false);
  assert.equal(await panel.evaluate(el=>el.inert),true);
  assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  await toggle.click();
  await page.locator('.nav .wordmark').click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await page.locator('.island-catalog').click();
  await page.waitForFunction(()=>location.hash==='#showcase');
  await page.locator('.showcase-card').first().waitFor({state:'visible'});
  const island=page.locator('#quick-island');
  const geometry=await page.evaluate(()=>({section:document.getElementById('showcase').getBoundingClientRect().top,header:document.querySelector('.header').getBoundingClientRect().bottom}));
  assert.ok(geometry.section>=geometry.header-2&&geometry.section<=geometry.header+24,'Catalog anchor fits sticky header without double offset');
  assert.equal(await page.locator('#showcase-query,.showcase-search,input[type="search"]').count(),0);
  assert.equal(await island.isVisible(),true);
  assert.equal(await island.evaluate(el=>el.inert),false);
  await page.waitForFunction(()=>document.querySelector('.island-catalog').getAttribute('aria-current')==='location');
  await toggle.click();
  assert.equal(await panel.locator('a[href="#showcase"]').getAttribute('aria-current'),'location');
  await panel.locator('a[href="#contact"]').click();
  await page.waitForFunction(()=>document.querySelector('#island-panel a[href="#contact"]').getAttribute('aria-current')==='location');
  assert.equal(await page.locator('.island-catalog').getAttribute('aria-current'),null);
  await page.setViewportSize({width:844,height:390});
  await toggle.click();
  const rect=await panel.boundingBox();
  assert.ok(rect&&rect.y>=0&&rect.y+rect.height<=390,'Landscape panel inside viewport');
  await page.keyboard.press('Escape');
  assert.equal(await panel.isVisible(),false);
  await page.locator('#lang-toggle').click();
  assert.equal(await toggle.getAttribute('aria-label'),'Меню');
  assert.equal(await page.locator('.island-catalog').getAttribute('aria-label'),'Каталог');
  assert.deepEqual(errors,[]);
  console.log('PASS compact navigation, touch targets, keyboard focus, outside close and landscape');
 }finally{await context.close();}
}
async function verifyDraftWindowRecovery(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 try{
  const seen=[];
  await context.route('https://avtoa1shop-default-rtdb.firebaseio.com/products.json**',route=>{
    const url=route.request().url();seen.push(url);
    const drafts=Array.from({length:60},(_,i)=>({id:i+1000,name:'PRIVATE DRAFT',is_draft:true}));
    assert.ok([showcaseCore.ENDPOINT,showcaseCore.FALLBACK_ENDPOINT].includes(url));
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(url===showcaseCore.ENDPOINT?drafts:fixture)});
  });
  await context.route('https://i.ibb.co/**',route=>route.abort());
  const page=await context.newPage();
  await page.goto(base+'/links/');
  await page.locator('#showcase').scrollIntoViewIfNeeded();
  await page.locator('.showcase-card').first().waitFor({state:'visible'});
  assert.deepEqual(seen,[showcaseCore.ENDPOINT,showcaseCore.FALLBACK_ENDPOINT]);
  assert.equal(await page.locator('.showcase-card').count(),6);
  assert.equal(await page.getByText('PRIVATE DRAFT').count(),0);
  assert.equal(await page.getByText('SECRET DRAFT').count(),0);
  assert.equal(await page.locator('#showcase-retry').isVisible(),false);
  console.log('PASS recover from full draft-only recent window with bounded older selection');
 }finally{await context.close();}
}
async function verifyStudio(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
 try{
  await mockCatalog(context);
  // A blocked GPU must still present the fallback, CTA and navigation.
  await context.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return kind==='webgl'?null:original.call(this,kind,...args);};});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/');await page.locator('.signature-hero-cta').waitFor({state:'visible'});
  assert.equal(await page.locator('.studio-canvas').count(),0);
  assert.equal(await page.locator('#studio-turn').isVisible(),false);
  assert.equal(await page.locator('#studio-split').isVisible(),false);
  assert.equal(await page.locator('.hero-spark').evaluate(el=>Number(getComputedStyle(el).opacity)>.8),true);
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
 const real=await browser.newContext({viewport:{width:1024,height:768},hasTouch:true});
 try{
  await mockCatalog(real);
  // Software rendering is permitted only for this test; production keeps its GPU guard.
  await real.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    window.__studioContext=false;window.__studioDraws=0;
    HTMLCanvasElement.prototype.getContext=function(kind,options,...args){
      const result=original.call(this,kind,kind==='webgl'?{...options,failIfMajorPerformanceCaveat:false}:options,...args);
      if(kind==='webgl'&&result){window.__studioContext=true;window.__studioGL=result;}
      return result;
    };
    if(typeof WebGLRenderingContext!=='undefined'){
      const draw=WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays=function(...args){window.__studioDraws++;return draw.apply(this,args);};
    }
  });
  const page=await real.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/');await page.locator('.signature-hero-cta').waitFor({state:'visible'});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  if(await page.evaluate(()=>window.__studioContext)){
    assert.equal(await page.locator('.studio-canvas').count(),1,'Available WebGL must render, not silently fall back');
    await page.locator('#studio-turn').waitFor({state:'visible'});
    assert.ok(await page.locator('.studio-canvas').evaluate(el=>el.width>0&&el.height>0&&Math.max(el.width,el.height)<=1000));
    const pixels=()=>page.evaluate(()=>{
      const gl=window.__studioGL,w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      let count=0,hash=0,minX=w,minY=h,maxX=0,maxY=0,low=255,high=0;
      for(let i=0;i<data.length;i+=4)if(data[i+3]>80){count++;const lum=(data[i]+data[i+1]+data[i+2])/3;low=Math.min(low,lum);high=Math.max(high,lum);const x=(i/4)%w,y=Math.floor(i/4/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);hash=(Math.imul(hash,31)+data[i]+data[i+1]*3+x+y)>>>0;}
      return {count,hash,minX,minY,maxX,maxY,w,h,low,high,error:gl.getError()};
    });
    const checkPixels=p=>{assert.equal(p.error,0);assert.ok(p.count>500,'Actual visible 3D pixels');assert.ok(p.high-p.low>35,'Material highlights and shadows remain distinct');assert.ok(p.minX>0&&p.minY>0&&p.maxX<p.w-1&&p.maxY<p.h-1,'Model fits canvas');};
    const initial=await pixels();checkPixels(initial);
    const before=await page.evaluate(()=>window.__studioDraws);
    await page.locator('#studio-turn').click();
    await page.waitForFunction(n=>window.__studioDraws>n,before);
    await page.waitForTimeout(400);
    const settled=await page.evaluate(()=>window.__studioDraws);
    await page.waitForTimeout(180);
    assert.equal(await page.evaluate(()=>window.__studioDraws),settled,'No continuous render loop');
    const assembled=await pixels();checkPixels(assembled);
    const split=page.locator('#studio-split');
    await split.click();assert.equal(await split.getAttribute('aria-pressed'),'true');
    await page.waitForTimeout(550);
    const separated=await pixels();checkPixels(separated);assert.notEqual(separated.hash,assembled.hash,'Separation changes actual rendered pixels');
    const end=await page.evaluate(()=>window.__studioDraws);
    await page.waitForTimeout(180);assert.equal(await page.evaluate(()=>window.__studioDraws),end,'Finite separation animation settles');
    await page.emulateMedia({reducedMotion:'reduce'});
    await split.click();assert.equal(await split.getAttribute('aria-pressed'),'false');
    await page.waitForFunction(n=>window.__studioDraws>n,end);
    const returned=await pixels();checkPixels(returned);assert.equal(returned.hash,assembled.hash,'Reassembled identical geometry');
    // Keep the same manual pose and prove scroll is a reversible, bounded input.
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForTimeout(100);
    const home=await pixels();checkPixels(home);
    const draws=await page.evaluate(()=>window.__studioDraws);
    await page.evaluate(()=>window.scrollTo({top:180,behavior:'instant'}));
    await page.waitForFunction(n=>window.__studioDraws>n,draws);
    const scrolled=await pixels();checkPixels(scrolled);
    assert.notEqual(scrolled.hash,home.hash,'Native scroll changes the model camera');
    const idle=await page.evaluate(()=>window.__studioDraws);
    await page.waitForTimeout(180);
    assert.equal(await page.evaluate(()=>window.__studioDraws),idle,'No idle scroll render loop');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(n=>window.__studioDraws>n,idle);
    assert.equal((await pixels()).hash,home.hash,'Reduced motion removes scroll rotation');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForTimeout(100);
    assert.equal((await pixels()).hash,home.hash,'Manual pose preserved');
    await page.evaluate(()=>window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await page.waitForTimeout(150);
    const offscreen=await page.evaluate(()=>window.__studioDraws);
    await page.evaluate(()=>window.scrollBy({top:-50,behavior:'instant'}));
    await page.waitForTimeout(180);
    assert.equal(await page.evaluate(()=>window.__studioDraws),offscreen,'Offscreen scrolling does not render');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.waitForTimeout(180);
    const fs=require('node:fs');const dir=join(root,'test-visuals');fs.mkdirSync(dir,{recursive:true});
    const tag=process.env.AVTOA1_BROWSER||'browser';
    await page.screenshot({path:join(dir,tag+'-desktop.png'),animations:'disabled'});
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.querySelector('.studio-canvas')?.width<=Math.ceil(innerWidth*1.6));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    checkPixels(await pixels());
    await page.screenshot({path:join(dir,tag+'-mobile.png'),animations:'disabled'});
    assert.equal(await page.locator('.studio-canvas').count(),1);
    const canvas=page.locator('.studio-canvas'),bounds=await canvas.boundingBox();
    assert.equal(await canvas.evaluate(el=>getComputedStyle(el).touchAction),'pan-y');
    assert.ok(bounds&&bounds.width>140&&bounds.height>150);
    const touch=(dx,dy)=>canvas.evaluate((el,[dx,dy])=>{
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      for(const [type,offset] of [['pointerdown',0],['pointermove',1],['pointerup',1]]){
        el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:42,pointerType:'touch',isPrimary:true,button:0,buttons:type==='pointerup'?0:1,clientX:x+dx*offset,clientY:y+dy*offset}));
      }
    },[dx,dy]);
    const prior=await pixels();
    await touch(0,45);
    await page.waitForTimeout(100);
    assert.equal((await pixels()).hash,prior.hash,'Vertical gesture does not rotate model');
    const touchDraws=await page.evaluate(()=>window.__studioDraws);
    await touch(70,3);
    await page.waitForFunction(n=>window.__studioDraws>n,touchDraws);
    const rotated=await pixels();checkPixels(rotated);
    assert.notEqual(rotated.hash,prior.hash,'Horizontal touch changes actual pose');
    await page.emulateMedia({reducedMotion:'reduce'});
    const turn=page.locator('#studio-turn');
    await turn.focus();
    const loss=await page.evaluate(()=>{const ext=window.__studioGL.getExtension('WEBGL_lose_context');if(!ext)return false;ext.loseContext();return true;});
    if(loss){
      await canvas.waitFor({state:'detached'});
      assert.equal(await turn.isVisible(),false);
      assert.equal(await page.locator('.hero-spark').evaluate(el=>Number(getComputedStyle(el).opacity)>.8),true);
      assert.equal(await page.locator('.signature-hero-cta').evaluate(el=>document.activeElement===el),true);
    }
    console.log('PASS studio WebGL: pixel bounds, finite turn, split/reassemble, native scroll, touch direction, fallback and responsive screenshots');
  }else console.log('Studio WebGL unavailable on runner; static fallback verified');
  assert.deepEqual(errors,[]);
 }finally{await real.close();}
}
async function verifyDeployedRoot(browser,base){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 try{
  await mockCatalog(context);
  const page=await context.newPage(),errors=[],failed=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.url().startsWith(base)&&r.status()>=400)failed.push(r.url());});
  const response=await page.goto(base+'/');
  assert.equal(response.status(),200);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  assert.equal(await page.locator('.shop-card').count(),2);
  await page.locator('#lang-toggle').click();
  assert.equal(await page.locator('html').getAttribute('lang'),'ru');
  await page.locator('.island-catalog').click();
  await page.locator('.showcase-card').first().waitFor({state:'visible'});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://avtoa1.uz/');
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'),'https://avtoa1.uz/');
  const business=JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  assert.equal(business.url,'https://avtoa1.uz/');
  assert.equal(business.image,'https://avtoa1.uz/icons/icon-512.png');
  const robots=await context.request.get(base+'/robots.txt');
  assert.equal(robots.status(),200);
  assert.ok((await robots.text()).includes('Sitemap: https://avtoa1.uz/sitemap.xml'));
  const sitemap=await context.request.get(base+'/sitemap.xml');
  assert.equal(sitemap.status(),200);
  assert.ok((await sitemap.text()).includes('<loc>https://avtoa1.uz/</loc>'));
  assert.equal((await context.request.get(base+'/icons/icon-512.png')).status(),200);
  assert.equal((await context.request.get(base+'/worker.js')).status(),404);
  assert.equal((await context.request.get(base+'/media.cjs')).status(),404);
  assert.equal((await context.request.get(base+'/media/unapproved.mp4')).status(),404);
  console.log('PASS built Cloudflare root assets, locale and catalog');
 }finally{await context.close();}
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try {
    const selected=process.env.AVTOA1_BROWSER;
    if(selected&&!['chromium','webkit'].includes(selected))throw new Error('Unknown browser: '+selected);
    const engines=selected?[selected==='chromium'?chromium:webkit]:[chromium,webkit];
    for(const engine of engines){
      const browser=await engine.launch(engine===chromium?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
      try{
        for(const [w,h] of [[320,700],[390,844],[430,932],[768,1024],[1024,768],[1440,900]]) await verify(browser,base,w,h,'no-preference',true);
        await verify(browser,base,390,844,'reduce',true);
        await verify(browser,base,390,844,'no-preference',false);
        for(const [w,h] of [[320,700],[390,844],[430,932],[1024,768],[1440,900]]) await verifyPreferences(browser,base,w,h,'no-preference');
        await verifyPreferences(browser,base,390,844,'reduce');
        await verifyAnalytics(browser,base);
        await verifyShowcase(browser,base);
        await verifyShowcase(browser,base,true);
        await verifyEmptyCatalog(browser,base);
        await verifyDraftWindowRecovery(browser,base);
        await verifyFluid(browser,base);
        await verifyCinematic(browser,base);
        await verifyScenes(browser,base);
        await verifyShopCards(browser,base);
        await verifyCompactNavigation(browser,base);
        await verifyStudio(browser,base);
        await verifyDeployedRoot(browser,base);
      }finally{await browser.close();}
    }
  }finally{server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

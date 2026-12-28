'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm'),os=require('node:os'),{execFileSync}=require('node:child_process');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
const html=read('../../index.html');
const js=id=>html.split('<script id="'+id+'">')[1].split('</script>')[0];
const ctx={A8:{},productsDB:[],console};
ctx.window=ctx;
vm.runInNewContext(js('smart-search-2026-js')+'\n'+read('parts.js')+'\n'+read('report.js'),ctx);
const {prepare,fit,select}=ctx.A8Parts;
const {analyse,subset,day}=ctx.A8Report;
const tree=[{brand:'gaz',title:'GAZ',models:[{slug:'gazel-next',name:'Gazel Next'},{slug:'gazel-eski',name:'Gazel Eski'}]},
 {brand:'chevrolet',title:'Chevrolet',models:[{slug:'chevy-cobalt',name:'Cobalt'}]}];
const car={brand:'gaz',model:'gazel-next',year:2021,engine:'ZMZ 405',modification:'A',fuel:'Benzin'};
const now=Date.UTC(2026,11,28,12);
const products=[
  {id:1,name:'Радиатор',category:'gazel-next-motor',desc:'Sovitish tizimi uchun.\nIshlab chiqaruvchi: Sinov\nTuri: Analog\nKafolat: Sinov muddati\nOEM: 456/22, 223-A\nYil: 2020-2022\nDvigatel: ZMZ 405\nModifikatsiya: A\nYoqilg‘i: Benzin\nShtrix-kod: 0011234567891',price:110,stock:2,oldPrice:150,code:'R-01',sold:9,createdAt:Math.min(now,Date.now())-86400000,images:['https://example.invalid/p.jpg','https://example.invalid/b.jpg']},
  {id:2,name:'Moybor Filtr',aliases:'oil maslo',category:'gazel-next-filter',price:70,stock:0,code:'R 01'},
  {id:3,name:'Amortizator',price:120,product_type:'razmerli',sizes:[{stock:4,price:95},{stock:2,price:80}],categories:['chevy-cobalt-parts'],code:'B9'},
  {id:4,name:'Поршень',price:50,category:'gazel-eski',stock:7},
  {id:5,name:'<img src=x onerror=alert(1)>',stock:null,price:12},
  {id:6,name:'Draft',is_draft:true,stock:22,price:20},
  {id:7,name:'Yangi',price:300,stock:0,createdAt:Math.min(now,Date.now())}
];
ctx.productsDB=products;
const all=prepare(products,tree);
const q=(opts)=>Array.from(select(all,opts,ctx._smartMatch),x=>+x.key);
assert.equal(all.length,6);
assert.equal(fit(all[0],car),'yes');
const partial={model:car.model};
assert.equal(fit(all[1],partial),'unknown');
assert.equal(fit(all[1],{...partial,year:2020}),'unknown');
assert.ok(ctx.A8Parts.assess(all[0],partial).edit);
const rule={model:car.model,engine:'ZMZ 405',year:2021};
const fixture=(fitments,fitmentsComplete=false)=>prepare([{id:1,name:'test',category:car.model,fitments,fitmentsComplete}],tree)[0];
const basic={...rule};
for(const bad of [{year:0},{year:'?'},{yearFrom:2022,yearTo:2020},{engine:''},{yearFrom:'x'}])
  assert.equal(fit(fixture([{...rule,...bad}]),basic),'unknown');
assert.equal(fit(fixture([{...rule,model:'other'}],true),basic),'no');
assert.equal(fit(fixture([{...rule,model:'other'}]),basic),'unknown');
assert.equal(fit(fixture([{...rule,year:2022},rule]),basic),'yes');
assert.equal(fit(fixture([{...rule,year:2022},{...rule,engine:''}]),basic),'unknown');
for(const [k,v] of Object.entries({engine:'E',year:2023,fuel:'Dizel',modification:'B'}))assert.equal(fit(all[0],{...car,[k]:v}),'no',k);
assert.equal(fit(all[1],car),'unknown');
assert.equal(fit(all[2],car),'unknown');
assert.equal(fit(all[0],{model:car.model}),'unknown');
assert.equal(fit(prepare([{id:1,name:'x',fitments:[{model:'gazel-next',yearFrom:2015,yearTo:2024,engine:'ZMZ 405',modification:'A',fuel:'Benzin'}]}],tree)[0],car),'yes');
assert.deepEqual(q({tab:'fit',car}),[1]);
assert.deepEqual(q({tab:'model',car}),[1,2]);
assert.deepEqual(q({tab:'promo'}),[1]);
assert.equal(q({tab:'popular'})[0],1);
assert.deepEqual(q({tab:'new'}),[7,1]);
assert.deepEqual(q({tab:'recent',keys:['4','2']}),[4,2]);
assert.deepEqual(q({tab:'saved',keys:['2']}),[2]);
assert.deepEqual(q({available:true,sort:'asc'}),[4,3,1]);
assert.equal(q({sort:'desc'})[0],7);
for(const [query,expected] of [['radiator',1],['радиатор',1],['radiatr',1],['maslo',2],['456-22',1],['0011234567891',1],['223A',1],['Поршень',4]])assert.equal(q({query})[0],expected,query);
assert.equal(all[0].p.manufacturer,'Sinov');assert.equal(all[0].p.partType,'Analog');assert.equal(all[0].p.warranty,'Sinov muddati');
assert.equal(all[2].available,6);assert.equal(all[2].amount,80);assert.equal(all[4].available,null);
const delivered=(date,items,total)=>({status:'yetkazildi',date,items,total});
const users={a:{orders:[delivered('28.12.2026',{'1||Next':8,'1||Eski':1,3:1},100),delivered('22/12/2026',{2:1},50),delivered('2026-12-21',{2:1},100),delivered('01.10.2026',{4:2},140),{status:'kutilmoqda',total:400,items:{4:20},date:'28.12.2026'},{status:'bekor_qilingan',total:9999,date:'28.12.2026',items:{1:500}}]},b:{orders:{x:delivered('01.01.2026',{7:2},800),bad:delivered('31.02.2026',{1:999},999)}}};
const report=analyse(all,users,now);
const ids=k=>Array.from(subset(report.rows,k),r=>+r.key);
assert.equal(day('2026-12-28'),day('28.12.2026'));assert.equal(day('29.02.2025'),null);
assert.equal(day(Date.UTC(2026,11,27,19)),day('28.12.2026'));
assert.equal(report.today,100);assert.equal(report.week,150);assert.equal(report.previous,100);assert.equal(report.growth,50);
assert.equal(report.month,250);assert.equal(report.units,12);assert.equal(report.totals.pending,1);assert.equal(report.totals.badDate,1);
assert.deepEqual(ids('low'),[1]);assert.deepEqual(ids('out').sort(),[2,7]);assert.deepEqual(ids('duplicates'),[1,2]);
assert.deepEqual(ids('missing').sort(),[4,5,7]);assert.deepEqual(ids('fast'),[1,2,3]);
assert.deepEqual(ids('buy'),[1,2]);assert.equal(report.rows[0].buy,7);
assert.equal(report.rows[0].rate,.3);assert.equal(report.rows[0].idle,0);assert.equal(report.rows[1].idle,6);
assert.ok(Math.abs(report.rows[0].cover-6.66667)<.001);assert.equal(report.rows.find(x=>x.key==='4').cover,null);
assert.deepEqual(ids('s30').sort(),[4,7]);assert.deepEqual(ids('s60').sort(),[4,7]);assert.deepEqual(ids('s90'),[7]);
assert.deepEqual(ids('never'),[5]);assert.deepEqual(ids('A'),[1,2]);assert.deepEqual(ids('B'),[3]);
assert.equal(analyse(all,{},now).growth,null);
const huge=Array.from({length:10021},(_,i)=>({id:i+1,name:'Detal '+i,price:i,stock:i%10,category:'gazel-next-motor',code:'ITEM-'+i}));
const many=prepare(huge,tree);
assert.equal(many.length,10021);assert.equal(select(many,{query:'ITEM-10020'})[0].key,'10021');
assert.equal(analyse(many,{},now).rows.length,10021);
console.log('Garage filters, model fit, 10021 products and delivered-only inventory arithmetic passed');

const pack=require('./pack.js'),monitor=require('../production-monitor.js');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'a8-check-'));
try{
  const entry=pack(temp);
  const paths=monitor.pageAssets(entry);assert.equal(paths.length,3);
  for(const p of paths){
    const body=fs.readFileSync(path.join(temp,p),'utf8');
    new vm.Script(body);assert.equal(monitor.assetStatus(p,200,body),null);
  }
  const snippet=(from,to)=>{
    const i=html.indexOf(from),j=html.indexOf(to,i);assert.ok(i>=0&&j>i,from);
    return html.slice(i,j);
  };
  const cartSrc=snippet('function catalogRenderStock(value)','\n    }')+'\n    }\n'+
    snippet('function _cartParts(key)','function applyPaymentMethodVisibility()')+
    snippet('window.addToCartWithOptions = (finalId) => {','\n};')+'\n};';
  const mocks={cart:{},productsDB:products,Haptics:{success(){}},updateCartBadge(){},saveLocalCart(){},showToast(){},renderCartItems(){}};
  mocks.window=mocks;vm.runInNewContext(cartSrc,mocks);
  assert.ok(mocks.addToCartWithOptions('1||Gazel Next'));assert.ok(mocks.chg('1||Gazel Next',1));
  assert.equal(mocks.addToCartWithOptions('1||Other'),false);
  assert.equal(mocks.chg('1||Gazel Next',1),false);assert.equal(mocks.cart['1||Gazel Next'],2);
  assert.equal(mocks.chg('1||Gazel Next',-1),true);assert.equal(mocks.cart['1||Gazel Next'],1);
  if(process.env.GITHUB_ACTIONS==='true'){
    const styles=Array.from(html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
    const page=path.join(temp,'index.html');
    const fixture='<!doctype html><html data-theme="dark"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' file:; style-src \'unsafe-inline\'; img-src data:;">'+styles+
      '<body><div id="main-menu"></div><div id="stories-list"></div><div id="adminModal"><div id="auth-detail"></div></div><div id="pm-title"></div><button id="pm-buy-btn"></button><script>'+
      'var CATALOG_TREE='+JSON.stringify(tree)+',productsDB='+JSON.stringify(products)+',data='+JSON.stringify(users)+
      ',priv=false,wishlist=[],currentUser="test",cart={},fetches=0,productRatings={1:{avg:4.5,count:2}};'+
      'const firebaseStub={currentUser:{uid:"test"},onAuthStateChanged(fn){fn()}};window.firebase={auth:()=>firebaseStub};window.isAdmin=()=>priv;'+
      'window.openModal=id=>{window.targetModal=id;if(id==="a8Panel")document.getElementById(id).style.display="flex"};window.closeModal=()=>{};'+
      'window.Phase2={openNotifs(){window.notified=true}};window.toggleWishlist=(e,id)=>wishlist.push(id);window.Telegram={WebApp:{openTelegramLink(s){window.link=s}}};window.openZoom=a=>window.zoomed=a.length;'+
      'window._getUsersSnap=async()=>{fetches++;if(window.fail)throw Error();return {val:()=>data}};Date.now=()=>'+now+';'+
      'var Haptics={success(){}},updateCartBadge=()=>{},saveLocalCart=()=>{},showToast=()=>{};\n'+cartSrc+'\n'+js('smart-search-2026-js')+
      '</script>'+entry+'<script>'+read('browser.js')+'</script></body></html>';
    fs.writeFileSync(page,fixture);
    for(const width of [320,430,1280]){
      const args=['--headless','--disable-gpu','--disable-background-networking','--user-data-dir='+temp+'/chrome'+width,'--virtual-time-budget=9000','--window-size='+width+',820','--dump-dom','file://'+page+'?a1part=1'];
      if(width===320)args.unshift('--force-prefers-reduced-motion');
      const dom=execFileSync('google-chrome',args,{timeout:30000,encoding:'utf8',maxBuffer:8e6,stdio:['ignore','pipe','pipe']});
      const attrs=dom.match(/<body[^>]*>/)[0];
      console.log('A8 Chrome',width,attrs);
      assert.ok(attrs.includes('data-a8-test="pass"'),attrs);
    }
  }
}finally{fs.rmSync(temp,{recursive:true,force:true})}

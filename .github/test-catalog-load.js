'use strict';
// Synthetic baseline for the actual deployed JavaScript, not browser/production latency.
// Timing and heap are reported, not used as flaky machine-dependent pass thresholds.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const html = fs.readFileSync('index.html', 'utf8');
function cut(a,b) {
  const i=html.indexOf(a), j=html.indexOf(b,i);
  assert.ok(i>=0&&j>i,a);return html.slice(i,j);
}
const search = /^<script id="smart-search-2026-js">\s*$/m.exec(html);
assert.ok(search);
const searchStart=search.index+search[0].length;
const searchEnd=html.indexOf('</script>',searchStart);
assert.ok(searchEnd>searchStart);
const sortSrc=cut('    function _shuffle(', '    function toggleChip(');
const cardSrc=cut('function cardHTML(p) {','function openProduct(');
const filterSrc=cut('(function searchFilterSort(){','// — Toolbar')+'})();';
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function fixture(n){
  return Array.from({length:n},(_,i)=>({
    id:i+1, name:i<3?'Porshen Gazel':'Podshipnik detal '+(i+1),
    code:'A1-'+(i+1),desc:'Original ehtiyot qism',category:'gazel-biznes',
    categories:['gazel-biznes'],brand:'Umumiy',model:'Gazel',price:10000+i*100,
    oldPrice:i%7===0?20000+i*100:0,stock:i<3?5:i%5,
    product_type:i%4===3?'razmerli':'oddiy',
    sizes:i%4===3?[{size:'92',price:10000+i*100,stock:i%5},{size:'93',price:11000+i*100,stock:0}]:[],
    is_draft:i>2&&i%17===0,img:'https://example.invalid/part.webp'
  }));
}
function makeContext(products){
  const w={productsDB:products};
  const c=vm.createContext({window:w,wishlist:[],icon:()=>'',escHtml:escape,_thumb:v=>v});
  vm.runInContext(html.slice(searchStart,searchEnd),c);
  vm.runInContext(sortSrc,c);
  vm.runInContext(cardSrc,c);
  vm.runInContext(filterSrc,c);
  return c;
}
function timed(fn){
  const t=performance.now();const value=fn();return {value,ms:performance.now()-t};
}
function metrics(values){
  const s=values.slice().sort((a,b)=>a-b);
  return {median_ms:+s[Math.floor(s.length/2)].toFixed(2),max_ms:+s.at(-1).toFixed(2)};
}
function heap(){if(global.gc)global.gc();return process.memoryUsage().heapUsed;}
function run(n){
  const before=heap(), products=fixture(n), c=makeContext(products), w=c.window;
  const visible=products.filter(p=>!p.is_draft);
  const cold=timed(()=>w._smartMatch('porshen'));
  assert.deepEqual(Array.from(cold.value,p=>p.id).sort((a,b)=>a-b),[1,2,3]);
  const exact=[], fuzzy=[], miss=[], group=[], filter=[], cards=[];
  for(let rep=0;rep<5;rep++){
    let a=timed(()=>w._smartMatch('porshen'));exact.push(a.ms);
    assert.equal(a.value.length,3);
    a=timed(()=>w._smartMatch('porshun'));fuzzy.push(a.ms);
    assert.ok(a.value.some(p=>p.id===1));
    a=timed(()=>w._smartMatch('zzzzzzzzzzzzzz'));miss.push(a.ms);
    assert.equal(a.value.length,0);
    a=timed(()=>c._sortDisplayDB(visible));group.push(a.ms);
    assert.equal(a.value.length,visible.length);
    assert.equal(new Set(a.value.map(p=>p.id)).size,visible.length);
    assert.ok(a.value.every(p=>!p.is_draft));
    w._sfsState={sort:'price-asc',instock:false,discount:false};
    a=timed(()=>w._sfsApply(visible));filter.push(a.ms);
    assert.equal(a.value.length,visible.length);
    for(let i=1;i<a.value.length;i++)assert.ok(a.value[i-1].price<=a.value[i].price);
    a=timed(()=>{
      for(const style of ['market','appstore','classic']){
        w.__cardStyle=style;
        for(const p of visible.slice(0,12)){
          const markup=c.cardHTML(p);
          assert.ok(markup.includes('data-pid="'+p.id+'"'));
        }
      }
    });cards.push(a.ms);
  }
  const retained=heap()-before;
  console.log(JSON.stringify({products:n,published:visible.length,
    cold_search_ms:+cold.ms.toFixed(2),exact:metrics(exact),synonym:metrics(fuzzy),
    no_match_fuzzy:metrics(miss),classification:metrics(group),price_sort:metrics(filter),
    render_36_card_strings:metrics(cards),heap_delta_mib:+(retained/1048576).toFixed(2)}));
}
for(const n of [1000,5000,10000])run(n);
console.log('Catalog load baseline: all sizes, exact/synonym/miss, sorting and all three card styles passed.');

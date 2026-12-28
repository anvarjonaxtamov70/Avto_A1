(function(w,d){
'use strict';
if(w.A8)return;
const base=d.currentScript.dataset, by=id=>d.getElementById(id);
function uid(){
  try{const u=w.firebase.auth().currentUser;
    return u?.uid&&String(u.uid)===String(w.currentUser)?String(u.uid):'';
  }catch{return ''}
}
function admin(){return !!(uid()&&w.isAdmin?.())}
const paths={store:base.store,report:base.report},jobs={};
function fetchPage(k){
  if(!jobs[k])jobs[k]=new Promise((ok,fail)=>{
    const tag=d.createElement('script');tag.src=paths[k];
    tag.onload=()=>w.A8[k]?ok():fail(Error('init'));
    tag.onerror=()=>{tag.remove();fail(Error('network'))};
    d.head.appendChild(tag);
  }).catch(err=>{delete jobs[k];throw err});
  return jobs[k];
}
function read(){
  const owner=uid(),empty={cars:[],recent:[],queries:[],compare:[]};
  if(!owner)return empty;
  try{
    const raw=JSON.parse(localStorage.getItem('a8/'+owner)||'{}');
    for(const key of Object.keys(empty))if(Array.isArray(raw[key]))
      empty[key]=raw[key].filter(v=>key==='cars'?typeof v?.model==='string':typeof v==='string').slice(0,30);
  }catch{}
  return empty;
}
function save(data,owner){
  if(!owner||uid()!==owner)return false;
  try{localStorage.setItem('a8/'+owner,JSON.stringify(data));return true}catch{return false}
}
const text={store:'A1 Garaj',report:'Savdo va ombor'};
let host,serial=0;
function load(k,tab,key){
  if(k==='report'&&!admin())return;
  const owner=uid(),token=++serial;
  if(k==='store'&&tab==='detail'&&host?.style.display==='none'&&w._modalStack){
    const prev=w._modalStack.lastIndexOf('a8Panel');
    if(prev!==-1)w._modalStack.splice(prev,1);
  }
  if(!host){
    host=d.createElement('section');host.id='a8Panel';host.className='modal-standard';host.role='dialog';
    host.setAttribute('aria-modal','true');host.setAttribute('aria-label','Avto A1');host.style.display='none';d.body.appendChild(host);
  }
  const content=d.createElement('div');content.className='a8-root';
  host.replaceChildren(content);
  content.innerHTML='<div class="a8-top"><strong>'+text[k]+'</strong><button type="button" aria-label="Yopish">×</button></div><p class="a8-state" role="status">Yuklanmoqda…</p>';
  content.querySelector('button').onclick=()=>w.closeModal();
  w._modalCancelClose?.(host);
  w.openModal(host.id);
  const current=()=>serial===token&&owner===uid()&&host.contains(content)&&(k!=='report'||admin());
  fetchPage(k).then(()=>{
    if(!current()||host.style.display==='none')return;
    w.A8[k](content,tab,key,current);
  }).catch(()=>{
    if(!current())return;
    const p=content.querySelector('.a8-state')||content.appendChild(d.createElement('p'));
    p.className='a8-state a8-error';p.textContent='Bo‘lim ochilmadi. ';
    const retry=d.createElement('button');retry.textContent='Qayta urinish';retry.onclick=()=>load(k,tab,key);p.appendChild(retry);
  });
}
w.A8={uid,admin,read,save,load};
function mount(el,where,title,action,other){
  if(!el)return;
  const bar=d.createElement('div');bar.className='a8-entry';
  bar.innerHTML='<button type="button"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V9l9-6 9 6v12M6 21v-9h12v9M6 15h12M6 18h12"/></svg><strong>'+title+'</strong><span aria-hidden="true">›</span></button>';
  bar.firstChild.onclick=action;
  if(other)other(bar);
  if(where==='first')el.prepend(bar);else el.after(bar);
}
mount(by('main-menu'),'first','A1 Garaj',()=>load('store','all'),bar=>{
  for(const [title,tab] of [['Mos qismlar','fit'],['Ko‘rilgan','recent']]){
    const btn=d.createElement('button');btn.type='button';btn.textContent=title;
    btn.onclick=()=>load('store',tab);bar.appendChild(btn);
  }
});
mount(by('auth-detail'),'after','Savdo va ombor',()=>load('report'));
const buy=by('pm-buy-btn');
if(buy){
  mount(by('pm-title'),'after','Moslik va taqqoslash',()=>load('store','detail',buy.dataset.id));
  new MutationObserver(()=>{
    const owner=uid(),key=buy.dataset.id;
    if(!owner||!key)return;
    const data=read();data.recent=[key,...data.recent.filter(v=>v!==key)].slice(0,20);save(data,owner);
  }).observe(buy,{attributes:true,attributeFilter:['data-id']});
}
const stories=by('stories-list');
if(stories){
  stories.setAttribute('role','region');stories.setAttribute('aria-label','Stories');stories.tabIndex=0;
  stories.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();stories.scrollBy({left:(e.key==='ArrowLeft'?-1:1)*Math.max(90,stories.clientWidth*.65),behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
  });
}
try{let before=uid();w.firebase.auth().onAuthStateChanged(()=>{
  if(host&&before!==uid()){serial++;host.replaceChildren();if(typeof activeModal!=='undefined'&&activeModal===host.id)w.closeModal()}
  before=uid();
})}catch{}
for(const id of ['add-desc','edit-desc']){
  const field=by(id);if(!field)continue;
  const help=d.createElement('details');help.className='a8-help';
  help.innerHTML='<summary>Garaj uchun xususiyatlar</summary><p>Tavsifga faqat tekshirilgan ma’lumotni yozing. Har belgini alohida qatordan boshlang. Yil uchun 4 raqam yoki oraliq kiriting. OEM kodlarini vergul bilan ajrating.</p>';
  for(const k of ['Ishlab chiqaruvchi','OEM','Shtrix-kod','Turi','Kafolat','Dvigatel','Modifikatsiya','Yoqilg‘i','Yil']){
    const btn=d.createElement('button');btn.type='button';btn.textContent=k;btn.onclick=()=>{
      if(!admin())return;
      const lines=field.value.split('\n');
      const idx=lines.findIndex(line=>line.trim().toLowerCase().startsWith(k.toLowerCase()+':'));
      if(idx<0)field.value+=(field.value&&!field.value.endsWith('\n')?'\n':'')+k+': ';
      const pos=idx<0?field.value.length:lines.slice(0,idx+1).join('\n').length;
      field.focus();field.setSelectionRange(pos,pos);field.dispatchEvent(new Event('input',{bubbles:true}));
    };help.appendChild(btn);
  }
  field.parentNode.appendChild(help);
}
const shared=new URLSearchParams(location.search).get('a1part');
if(shared&&/^\d{1,16}$/.test(shared)){
  const btn=d.createElement('button');btn.type='button';btn.textContent='Ulashilgan detalni ochish';
  btn.onclick=()=>load('store','detail',shared);by('main-menu')?.querySelector('.a8-entry')?.prepend(btn);
}
})(window,document);

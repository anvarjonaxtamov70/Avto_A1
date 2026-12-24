const toggle=document.getElementById('lang'),root=document.documentElement;
const strings=Array.from(document.querySelectorAll('[data-ru]'),el=>[el,el.textContent]);
function language(ru){
 root.lang=ru?'ru':'uz';
 toggle.textContent=ru?'UZ':'RU';
 toggle.setAttribute('aria-label',ru?'O‘zbek tili':'Русский язык');
 document.title=ru?'AVTO A1 — Запчасти для Газели':'AVTO A1 — Gazel ehtiyot qismlari';
 for(const [el,uz] of strings)el.textContent=ru?el.dataset.ru:uz;
}
try{language(localStorage.getItem('avtoa1.links.language')==='ru')}catch{}
toggle.onclick=()=>{
 language(root.lang==='uz');
 try{localStorage.setItem('avtoa1.links.language',root.lang)}catch{}
};
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const truck=document.querySelector('.scene'), parts=document.querySelector('.parts');
const shots=[truck,parts], active=new Set();
let frame=0;
function animate(el,frames,options){
 if(!reduce.matches)el.animate?.(frames,options);
}
function reveal(el){
 if(el.classList.contains('lit')||reduce.matches)return;
 el.classList.add('lit');
 if(el.matches('.reveal')){
  const items=el.matches('.visit')?el.querySelectorAll('.tag,h2,p,.action'):el.children;
  [...items].forEach((item,i)=>animate(item,[{opacity:.2,translate:'0 20px'},{opacity:1,translate:'0 0'}],{duration:700,delay:i*72,fill:'backwards',easing:'cubic-bezier(.19,1,.22,1)'}));
 }
}
function render(){
 frame=0;
 if(reduce.matches||document.hidden)return;
 const height=window.innerHeight;
 const bounds=shots.map(el=>active.has(el)?el.getBoundingClientRect():null);
 bounds.forEach((rect,i)=>{
  if(!rect)return;
  const p=Math.max(0,Math.min(1,i?(height-rect.top)/(height+rect.height):1-rect.bottom/(height*.62)));
  const t=p*p*(3-2*p);
  const shot=shots[i].firstElementChild;
  shot.style.scale=String(i?1+.085*(1-t):1+.045*t);
  shot.style.translate='0 '+(i?(t-.5)*4:1.1*t)+'%';
 });
}
function schedule(){
 if(!frame&&active.size&&!reduce.matches&&!document.hidden)frame=requestAnimationFrame(render);
}
if('IntersectionObserver' in window){
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting,intersectionRatio} of entries){
   if(!isIntersecting){active.delete(target);continue}
   if(shots.includes(target)){
    active.add(target);
    if(target===parts&&intersectionRatio<.42)continue;
    const img=target.querySelector('img');
    if(img.complete)reveal(target);
    else img.addEventListener('load',()=>{if(active.has(target))reveal(target)},{once:true});
   }else reveal(target);
  }
  schedule();
 },{threshold:[0,.42]});
 [...shots,...document.querySelectorAll('.reveal')].forEach(el=>observer.observe(el));
 for(const type of ['scroll','pageshow','resize'])addEventListener(type,schedule,{passive:true});
 document.addEventListener('visibilitychange',schedule);
}
reduce.addEventListener?.('change',()=>{
 if(reduce.matches){
  document.getAnimations?.().forEach(animation=>animation.cancel());
  shots.forEach(el=>{el.firstElementChild.style.removeProperty('scale');el.firstElementChild.style.removeProperty('translate')});
 }else schedule();
});
toggle.addEventListener('click',()=>animate(document.querySelector('h1'),[{opacity:.3,translate:'0 6px'},{opacity:1,translate:'0 0'}],{duration:320}));
for(const button of document.querySelectorAll('.action')){
 function light(e){
  if(reduce.matches)return;
  const r=button.getBoundingClientRect();
  button.style.setProperty('--x',e.clientX-r.left+'px');
  button.style.setProperty('--y',e.clientY-r.top+'px');
 }
 button.addEventListener('pointerdown',light,{passive:true});
 button.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')light(e)},{passive:true});
}
// Keep the vehicle and parts in the same light as the viewer scrolls.
let previousY=scrollY,previousTime=performance.now(),idle;
const ray=document.querySelector('.rays');
function lightScroll(){
 if(reduce.matches||!active.size||navigator.connection?.saveData)return;
 const now=performance.now(),velocity=(scrollY-previousY)/Math.max(16,now-previousTime);
 previousTime=now;previousY=scrollY;
 const strength=Math.min(Math.abs(velocity)*.17,.36);
 ray.style.opacity=String(strength);
 ray.style.rotate=Math.max(-8,Math.min(8,velocity*4))+'deg';
 clearTimeout(idle);
 idle=setTimeout(()=>{ray.style.opacity='0'},130);
}
addEventListener('scroll',lightScroll,{passive:true});

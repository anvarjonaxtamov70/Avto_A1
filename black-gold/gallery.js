const $=s=>document.querySelector(s),buttons=[...document.querySelectorAll('.tabs button')],ru=()=>document.documentElement.lang==='ru',t=(a,b)=>ru()?b:a;
const names=[['Porshen','Поршень'],['Tormoz diski','Тормозной диск'],['Podshipnik','Подшипник']];
const stage=$('.stage'),frames=[...stage.querySelectorAll('.frame')],play=$('#play'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
let id=1,timer=0,playing=false,remaining=0,request=0,start;
function labels(){
 const name=t(...names[id-1]);
 $('#modelname').textContent=name;
 const item=name.toLowerCase();
 const message=t('Assalomu alaykum! Gazel uchun '+item+' bormi? Narxi qancha?', 'Здравствуйте! Есть ли в наличии '+item+' для Газели? Сколько стоит?');
 $('#ask').href='https://t.me/anvaraxtamov2004?text='+encodeURIComponent(message);
 play.setAttribute('aria-label',playing?t('Namoyishni to‘xtatish','Остановить показ'):t('Namoyishni boshlash','Запустить показ'));
 play.querySelector('path').setAttribute('d',playing?'M6 4h4v16H6zM14 4h4v16h-4z':'M7 4v16l13-8z');
}
function pause(){
 clearTimeout(timer);playing=false;request++;stage.classList.add('paused');labels();
}
async function show(next,auto=false){
 if(!auto)pause();
 const turn=++request;
 const index=(next-1+3)%3,img=frames[index].querySelector('img');
 img.loading='eager';
 try{await img.decode()}catch{if(!img.naturalWidth){pause();return}}
 if(turn!==request)return;
 id=index+1;
 stage.classList.remove('paused');
 frames.forEach((el,i)=>{
  el.classList.toggle('selected',i===index);
  buttons[i].setAttribute('aria-pressed',String(i===index));
 });
 labels();
 if(playing)timer=setTimeout(()=>{if(--remaining>0)show(id+1,true);else pause()},4200);
}
play.onclick=()=>{
 if(playing){pause();return}
 playing=true;remaining=3;labels();show(id+1,true);
};
buttons.forEach((btn,i)=>btn.onclick=()=>show(i+1));
stage.onpointerdown=e=>{
 if(!e.isPrimary||e.target.closest('button'))return;
 start=[e.clientX,e.clientY];stage.setPointerCapture(e.pointerId);
};
stage.onpointerup=e=>{
 if(!start)return;
 const dx=e.clientX-start[0],dy=e.clientY-start[1];start=null;
 if(Math.abs(dx)>36&&Math.abs(dx)>Math.abs(dy))show(id+(dx<0?1:-1));
};
stage.onpointercancel=()=>start=null;
if('IntersectionObserver'in window)new IntersectionObserver(([entry])=>{
 if(entry.isIntersecting)stage.classList.add('ready');
 else if(playing)pause();
},{threshold:.36}).observe(stage);
else stage.classList.add('ready');
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)pause()});
reduced.addEventListener?.('change',()=>{if(reduced.matches)pause()});
$('#ask').addEventListener('click',pause);
$('#lang').addEventListener('click',labels);
labels();

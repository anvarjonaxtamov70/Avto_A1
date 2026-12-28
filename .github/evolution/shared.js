(function(w){
'use strict';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2}).replace(/\u00a0/g,' ');
const sum=n=>n==null?'Aniqlanmagan':number(n)+' so‘m';
function button(action,title,key='',cls='',active=null){
  return '<button type="button" class="'+cls+'" data-do="'+action+'" data-key="'+esc(key)+'"'+(active===null?'':' aria-pressed="'+active+'"')+'>'+esc(title)+'</button>';
}
const title=(s,back=false)=>'<div class="a8-top">'+(back?button('back','‹ Orqaga'):'<b>AVTO <i>A1</i></b>')+'<strong>'+esc(s)+'</strong><button type="button" aria-label="Yopish" data-do="exit">×</button></div>';
const options=(pairs,value)=>pairs.map(([k,label])=>'<option value="'+esc(k)+'"'+(k===value?' selected':'')+'>'+esc(label)+'</option>').join('');
const row=(k,v)=>'<div class="a8-row"><span>'+esc(k)+'</span><strong>'+esc(v||'Aniqlashtiring')+'</strong></div>';
function notice(root,s,bad=false){
  const old=root.querySelector('.a8-notice');old?.remove();
  const el=document.createElement('div');el.className='a8-notice'+(bad?' a8-error':'');el.setAttribute('role',bad?'alert':'status');
  el.textContent=s;root.appendChild(el);setTimeout(()=>el.remove(),3000);
}
function motion(el,frames,time=240){
  if(!el?.animate||matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('lite'))return;
  el.animate(frames,{duration:time,easing:'cubic-bezier(.22,.75,.2,1)'});
}
function pager(root,items,render,initial=24){
  const host=root.querySelector('[data-list]');
  if(!items.length){host.innerHTML='<p role="status" class="a8-state">Natija yo‘q. Filtrni o‘zgartiring.</p>';return}
  const end=document.createElement('button');end.type='button';end.className='a8-more';end.textContent='Yana ko‘rsatish';
  let start=0;
  end.onclick=()=>{
    end.remove();
    host.insertAdjacentHTML('beforeend',items.slice(start,start+(start?24:initial)).map(render).join(''));
    start+=start?24:initial;
    if(start<items.length)host.appendChild(end);
  };
  end.onclick();
}
w.A8.ui={esc,number,sum,button,title,options,row,notice,motion,pager};
})(window);

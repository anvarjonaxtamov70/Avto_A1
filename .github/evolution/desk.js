(function(w){
'use strict';
const {analyse,subset}=w.A8Report;
const {esc,number,sum,button:B,title,options,row,notice,motion,pager}=w.A8.ui;
const {prepare,norm}=w.A8Parts;
const filters=[['all','Barcha detallar'],['low','Kam · 1–3'],['out','Tugagan'],['unknown','Qoldiq noma’lum'],['buy','Xarid ro‘yxati'],['fast','Tez sotilganlar'],['missing','Artikulsiz'],['duplicates','Takroriy artikul'],['s30','30+ kun'],['s60','60+ kun'],['s90','90+ kun'],['never','Sotuv topilmadi'],['A','ABC · A'],['B','ABC · B'],['C','ABC · C']];
function report(root,tab,key,current){
  let data,filter='all',query='',rev=0;
  const $=s=>root.querySelector(s);
  const valid=()=>current()&&w.A8.admin();
  function table(){
    if(!valid())return;
    const q=norm(query);
    const rows=subset(data.rows,filter).filter(r=>!q||r.words.includes(q)||r.codes.some(k=>k.includes(q)));
    if(filter==='buy')rows.sort((a,b)=>b.buy-a.buy);
    $('[data-count]').textContent=rows.length+' ta pozitsiya';
    $('[data-list]').replaceChildren();
    pager(root,rows,r=>{
      const last=r.last===null?'Ma’lumot yo‘q':new Date(r.last*86400000).toISOString().slice(0,10);
      return '<details class="a8-line"><summary><span>'+esc(r.name)+'<small>'+esc(r.p.code||r.p.article||'Artikulsiz')+' · '+(r.dup?'Takror · ':'')+'ABC '+r.abc+'</small></span><strong>'+
        (filter==='buy'?'+'+number(r.buy):'Qoldiq '+(r.available??'—'))+'<small>'+number(r.units)+' sotilgan</small></strong></summary>'+
        row('Sotuv narxi',r.amount?sum(r.amount)+(r.p.product_type==='razmerli'?' dan':''):'Aniqlashtiring')+
        row('Joriy qoldiq',r.available===null?'Noma’lum':number(r.available))+
        row('30 kunlik sur’at',number(r.rate)+' / kun')+row('Oxirgi sotilgan sana',last)+
        row('Sotuvsiz kun',r.idle===null?'—':number(r.idle))+
        row('Qoldiq yetadi',r.cover===null?'—':number(r.cover)+' kun')+
        row('30 kunga xarid taklifi',r.buy===null?'—':number(r.buy))+'</details>';
    });
  }
  function draw(){
    const {today,week,previous,month,growth,totals,rows,series}=data;
    const card=(label,value)=>'<div class="a8-metric"><small>'+label+'</small><strong>'+esc(value)+'</strong></div>';
    const max=Math.max(1,...series);
    root.innerHTML=title('Savdo va ombor')+'<div class="a8-body"><div class="a8-row"><span>Samarqand · oxirgi 30 kun</span>'+B('reload','Yangilash')+'</div>'+
      '<section class="a8-hero"><small>Bugungi savdo · so‘m</small><h2>'+number(today)+'</h2><div class="a8-bars" aria-hidden="true">'+
      series.slice().reverse().map(v=>'<i style="height:'+Math.max(3,100*v/max)+'%"></i>').join('')+'</div>'+
      '<details><summary>Kunlik savdo</summary>'+series.map((n,i)=>row(i?i+' kun oldin':'Bugun',sum(n))).join('')+'</details></section>'+
      '<div class="a8-grid">'+card('So‘nggi 7 kun',sum(week))+card('Oldingi 7 kun',sum(previous))+card('Haftalik o‘sish',growth===null?'Baza yo‘q':number(growth)+'%')+
      card('30 kunlik savdo',sum(month))+card('Yetkazilgan · 30 kun',number(totals.count))+card('Kutilmoqda · jami',number(totals.pending))+'</div>'+
      '<div class="a8-actions">'+['low','out','buy'].map((k,i)=>B('filter',['Kam','Tugagan','Xarid'][i]+' · '+subset(rows,k).length,k)).join('')+'</div>'+
      '<details class="a8-note"><summary>Hisoblash tartibi va sifat</summary><p>Faqat yetkazilgan buyurtmalar. Sana buyurtma yozuvidan olinadi. Bugun ham hisobga kiradi. 7 kunlik tushum oldingi 7 kun bilan taqqoslanadi.</p>'+
      '<p>ABC 30 kunlik sotilgan miqdor ulushi bo‘yicha. A — dastlabki 80%, B — keyingi 15%, C — qolgan qism. Chegarani kesib o‘tgan detal avvalgi guruhga kiradi. Sotilmaganlar alohida.</p>'+
      '<p>Kunlik sur’at 30 kunlik miqdorning 1/30 qismi. Xarid taklifi 30 kunlik miqdordan joriy qoldiqni ayirish orqali hisoblanadi. Yo‘ldagi tovar hisobga olinmaydi. Buyurtma avtomatik yuborilmaydi.</p>'+
      row('Hisobga olinmagan sana',number(totals.badDate))+row('Summa xatolari · 30 kun',number(totals.badTotal))+row('Mos kelmagan satrlar · jami',number(totals.unmatched))+'</details>'+
      '<h2>Ombor</h2><label>Hisobot<select name="report">'+options(filters,filter)+'</select></label>'+
      '<input type="search" placeholder="Nom yoki artikul" aria-label="Omborda izlash" maxlength="80" value="'+esc(query)+'"><p data-count role="status"></p><div data-list></div></div>';
    $('select').onchange=e=>{filter=e.target.value;table()};
    $('input').oninput=e=>{query=e.target.value;table()};
    table();
  }
  async function load(){
    if(!valid())return;
    const job=++rev;
    root.innerHTML=title('Savdo va ombor')+'<p class="a8-state" role="status">Hisoblanmoqda…</p>';
    try{
      const snapshot=await w._getUsersSnap();
      if(job!==rev||!valid())return;
      data=analyse(prepare(w.productsDB,w.CATALOG_TREE),snapshot.val()||{});
      draw();
    }catch{
      if(job===rev&&valid())root.innerHTML=title('Savdo va ombor')+'<p class="a8-state a8-error" role="alert">Hisobot yuklanmadi.</p>'+B('reload','Qayta urinish');
    }
  }
  root.onclick=e=>{
    const b=e.target.closest('[data-do]');if(!b)return;
    if(b.dataset.do==='exit'){rev++;w.closeModal();return}
    if(!valid())return;
    if(b.dataset.do==='reload')load();
    if(b.dataset.do==='filter'){
      filter=b.dataset.key;$('select').value=filter;query='';$('input').value='';table();$('select').scrollIntoView({block:'center'});
    }
  };
  load();
}
w.A8.report=report;
})(window);

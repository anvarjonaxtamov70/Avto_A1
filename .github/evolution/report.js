(function(w){
'use strict';
const {list,norm,natural,str}=w.A8Parts;
const DAY=86400000;
function day(value){
  if(typeof value==='number')return Math.floor((value+18000000)/DAY);
  const m=str(value).match(/^(\d{1,4})[.\/-](\d{1,2})[.\/-](\d{1,4})(?:\s|$|T)/);
  if(!m)return null;
  const y=+(m[1].length===4?m[1]:m[3]),month=+m[2],d=+(m[1].length===4?m[3]:m[1]);
  const ms=Date.UTC(y,month-1,d),date=new Date(ms);
  return y>=2000&&date.getUTCMonth()===month-1&&date.getUTCDate()===d?ms/DAY:null;
}
function analyse(all,users,now=Date.now()){
  const today=day(now),series=Array(30).fill(0),map=new Map(),codes=new Map();
  const totals={pending:0,badDate:0,badTotal:0,unmatched:0,count:0};
  for(const x of all){
    const code=norm(x.p.code||x.p.article);
    const r={...x,code,units:0,last:null};
    map.set(x.key,r);
    if(code)codes.set(code,(codes.get(code)||0)+1);
  }
  for(const user of list(users)){
    for(const o of list(user?.orders)){
      if(!o)continue;
      if(o.status==='kutilmoqda'){totals.pending++;continue}
      if(o.status!=='yetkazildi')continue;
      const at=day(o.date);
      if(at===null||at>today){totals.badDate++;continue}
      const age=today-at;
      if(age<30){
        const amount=natural(o.total);
        if(amount===null)totals.badTotal++;
        else series[age]+=amount;
        totals.count++;
      }
      for(const [key,qty] of Object.entries(o.items||{})){
        const r=map.get(key.split('||')[0]);
        if(!r||!natural(qty)){totals.unmatched++;continue}
        if(age<30)r.units+=+qty;
        r.last=r.last===null?at:Math.max(at,r.last);
      }
    }
  }
  const rows=[...map.values()].sort((a,b)=>b.units-a.units||a.name.localeCompare(b.name,'ru'));
  const units=rows.reduce((sum,r)=>sum+r.units,0);
  let cumulative=0;
  for(const r of rows){
    r.dup=codes.get(r.code)>1;
    r.abc=!r.units?'—':cumulative/units<.8?'A':cumulative/units<.95?'B':'C';
    cumulative+=r.units;
    r.rate=r.units/30;
    r.cover=r.rate&&r.available!==null?r.available/r.rate:null;
    r.buy=r.available===null?null:Math.max(0,r.units-r.available);
    r.idle=r.last===null?null:today-r.last;
  }
  const sum=(a,b)=>series.slice(a,b).reduce((s,n)=>s+n,0);
  const week=sum(0,7),previous=sum(7,14);
  return {rows,series,totals,units,today:series[0],week,previous,growth:previous?100*(week-previous)/previous:null,month:sum(0,30)};
}
function subset(rows,k){
  return rows.filter(r=>({
    low:r.available>0&&r.available<=3,out:r.available===0,unknown:r.available===null,
    missing:!r.code,duplicates:r.dup,fast:r.units>0,buy:r.buy>0,
    s30:r.idle>=30,s60:r.idle>=60,s90:r.idle>=90,never:r.idle===null,
    A:r.abc==='A',B:r.abc==='B',C:r.abc==='C',all:true
  })[k]);
}
w.A8Report={day,analyse,subset};
})(window);

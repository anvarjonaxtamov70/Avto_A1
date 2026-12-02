'use strict';
(() => {
  const root=document.documentElement;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const island=document.getElementById('quick-island');
  const toggle=document.getElementById('island-toggle');
  const panel=document.getElementById('island-panel');
  if(island&&toggle&&panel){
    function setOpen(open,focus=false){
      island.classList.toggle('is-open',open);
      panel.hidden=!open;
      toggle.setAttribute('aria-expanded',String(open));
      if(focus)toggle.focus();
    }
    toggle.addEventListener('click',()=>setOpen(panel.hidden));
    panel.addEventListener('click',event=>{if(event.target.closest('a'))setOpen(false);});
    document.addEventListener('click',event=>{if(!panel.hidden&&!island.contains(event.target))setOpen(false);});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!panel.hidden)setOpen(false,true);});
    island.hidden=false;
    root.classList.add('island-enabled');
  }
  if(!reduce.matches){
    let first=true;
    try{first=sessionStorage.getItem('avtoa1.links.intro')!=='seen';sessionStorage.setItem('avtoa1.links.intro','seen');}catch(_){}
    if(first){
      root.classList.add('brand-arrival');
      setTimeout(()=>root.classList.remove('brand-arrival'),750);
    }
  }

  // Small, genuine 3D meshes projected with a perspective camera.
  // No remote models, WebGL requirement, device permissions, or continuous idle loop.
  const scene=document.querySelector('.ambient-scene');
  const canvas=document.querySelector('.ambient-3d');
  if(!scene||!canvas)return;
  let ctx;
  try{ctx=canvas.getContext('2d',{alpha:true});}catch(_){return;}
  if(!ctx)return;
  const TAU=2*Math.PI;
  const faces=[];
  function polygon(v,material){faces.push({v,material});}
  function ring(outer,inner,thickness,z=0,x=0,y=0,material=0,n=32){
    for(let i=0;i<n;i++){
      const a=i*TAU/n,b=(i+1)*TAU/n;
      const p=(r,t,h)=>[x+r*Math.cos(t),y+r*Math.sin(t),z+h];
      const hi=thickness/2,lo=-hi;
      const A=p(outer,a,hi),B=p(outer,b,hi),C=p(inner,b,hi),D=p(inner,a,hi);
      const E=p(outer,a,lo),F=p(outer,b,lo),G=p(inner,b,lo),H=p(inner,a,lo);
      polygon([A,B,C,D],material);polygon([H,G,F,E],material);
      polygon([B,A,E,F],material+1);
      if(inner>0)polygon([D,C,G,H],material+1);
    }
  }
  function sphere(radius,x,y,z,material=0){
    const p=(lat,lon)=>[x+radius*Math.cos(lat)*Math.cos(lon),y+radius*Math.cos(lat)*Math.sin(lon),z+radius*Math.sin(lat)];
    for(let i=0;i<5;i++)for(let j=0;j<10;j++){
      const a=-Math.PI/2+i*Math.PI/5,b=a+Math.PI/5,l=j*TAU/10,m=l+TAU/10;
      polygon([p(a,l),p(a,m),p(b,m),p(b,l)],material);
    }
  }
  function take(){return faces.splice(0);}
  function rod(x1,y1,x2,y2,width,z,thickness){
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1,nx=-dy/len*width/2,ny=dx/len*width/2;
    const A=[x1+nx,y1+ny,z+thickness/2],B=[x2+nx,y2+ny,z+thickness/2],C=[x2-nx,y2-ny,z+thickness/2],D=[x1-nx,y1-ny,z+thickness/2];
    const low=p=>[p[0],p[1],p[2]-thickness];
    polygon([A,B,C,D],0);polygon([low(D),low(C),low(B),low(A)],0);
    for(const [a,b] of [[A,B],[B,C],[C,D],[D,A]])polygon([a,b,low(b),low(a)],1);
  }
  ring(105,65,12);ring(59,22,25,5);ring(65,59,8,2);
  for(let i=0;i<5;i++){const a=i*TAU/5;ring(7,3,4,19,40*Math.cos(a),40*Math.sin(a),2,10);}
  const rotor=take();
  ring(105,84,24);ring(62,42,28);
  for(let i=0;i<9;i++){const a=i*TAU/9;sphere(13,73*Math.cos(a),73*Math.sin(a),0,0);}
  const bearing=take();
  // Piston uses a lathed body oriented on its longitudinal axis.
  function pistonRing(outer,inner,depth,z,material=0){
    ring(outer,inner,depth,z,0,0,material,24);
    for(const face of faces)if(!face.oriented){face.v=face.v.map(([x,y,z])=>[x,z-45,-y]);face.oriented=true;}
  }
  pistonRing(53,0,22,-45);pistonRing(53,0,46,-11);pistonRing(55,0,6,-36,2);pistonRing(55,0,6,-22,2);pistonRing(55,0,6,-8,2);pistonRing(50,28,11,17);
  rod(0,-25,0,64,21,0,16);ring(25,13,16,0,0,76,0,24);
  const piston=take();
  function transform(p,ax,ay,az){
    let [x,y,z]=p;
    let c=Math.cos(ax),s=Math.sin(ax);[y,z]=[y*c-z*s,y*s+z*c];
    c=Math.cos(ay);s=Math.sin(ay);[x,z]=[x*c+z*s,-x*s+z*c];
    c=Math.cos(az);s=Math.sin(az);[x,y]=[x*c-y*s,x*s+y*c];
    return [x,y,z];
  }
  const clamp=v=>Math.max(0,Math.min(1,v));
  const smooth=(a,b,p)=>{const t=clamp((p-a)/(b-a));return t*t*(3-2*t);};
  let width=0,height=0,dpr=1,frame=0;
  function resize(){
    const w=scene.clientWidth,h=scene.clientHeight;
    if(!w||!h)return false;
    const ratio=Math.min(1.5,devicePixelRatio||1,Math.sqrt(1800000/(w*h)));
    if(w!==width||h!==height||ratio!==dpr){
      width=w;height=h;dpr=ratio;
      canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));
    }
    return true;
  }
  function drawMesh(mesh,cx,cy,scale,angles,alpha,dark){
    if(alpha<.005)return;
    const transformed=mesh.map(face=>{
      const v=face.v.map(p=>transform(p,...angles));
      const [a,b,c]=v;
      const u=b.map((n,i)=>n-a[i]),w=c.map((n,i)=>n-a[i]);
      const normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];
      const length=Math.hypot(...normal)||1;
      const light=Math.abs((normal[0]*-.42+normal[1]*-.48+normal[2]*.77)/length);
      const shade=.44+.56*light;
      return {v,z:v.reduce((sum,p)=>sum+p[2],0)/v.length,shade,material:face.material};
    }).sort((a,b)=>a.z-b.z);
    ctx.save();
    ctx.globalAlpha=alpha;
    const base=dark?[206,165,95]:[171,202,229];
    for(const face of transformed){
      const shade=face.shade*(face.material%2===1?.77:1)*(face.material>=2?.83:1);
      const color=base.map(n=>Math.round(n*shade+30));
      ctx.fillStyle='rgb('+color.join(',')+')';
      ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.55;
      ctx.beginPath();
      face.v.forEach(([x,y,z],i)=>{
        const k=scale*500/(500-z);
        const px=cx+x*k,py=cy+y*k;
        if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
      });
      ctx.closePath();ctx.fill();ctx.stroke();
    }
    ctx.restore();
  }
  function render(){
    frame=0;
    if(document.hidden||reduce.matches){scene.classList.remove('mesh-ready');return;}
    try{
      if(!resize())return;
      const p=clamp(Math.max(0,scrollY)/Math.max(1,root.scrollHeight-innerHeight));
      const a=smooth(.12,.43,p),b=smooth(.10,.42,p),c=smooth(.54,.85,p),d=smooth(.52,.86,p);
      const dark=root.dataset.theme==='dark';
      const scale=Math.min(width*.0032,2.4);
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
      drawMesh(rotor,width*.84+a*80,height*.30-p*60,scale,[.30+p*.65,.32+p*.7,-.3+p*1.8],.48*(1-a),dark);
      drawMesh(piston,width*.14-(1-b)*38-c*60,height*.48-p*45,scale,[.18+p*.4,-.55+p*1.8,-.30+p*.4],.58*b*(1-c),dark);
      drawMesh(bearing,width*.83+(1-d)*60,height*.75-d*40,scale,[.48-p*.22,.65-p*.6,.3-p*1.5],.53*d,dark);
      scene.classList.add('mesh-ready');
    }catch(_){scene.classList.remove('mesh-ready');}
  }
  function schedule(){
    if(reduce.matches||document.hidden){scene.classList.remove('mesh-ready');if(frame)cancelAnimationFrame(frame);frame=0;return;}
    if(!frame)frame=requestAnimationFrame(render);
  }
  addEventListener('scroll',schedule,{passive:true});
  addEventListener('resize',schedule,{passive:true});
  document.addEventListener('visibilitychange',schedule);
  new MutationObserver(schedule).observe(root,{attributes:true,attributeFilter:['data-theme','lang']});
  if(reduce.addEventListener)reduce.addEventListener('change',schedule);else if(reduce.addListener)reduce.addListener(schedule);
  schedule();
})();

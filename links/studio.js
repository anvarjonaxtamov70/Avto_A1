'use strict';
(function(root,factory){
  const core=factory();
  if(typeof module==='object'&&module.exports)module.exports=core;
  else if(root.document){
    // Avoid synchronous shader/mesh initialization competing with the first
    // visible brand frame. Static artwork and navigation stay available.
    const intro=root.document.getElementById('brand-intro');
    const start=()=>root.requestAnimationFrame(()=>core.mount(root));
    if(!root.requestAnimationFrame)core.mount(root);
    else if(intro&&!intro.hidden&&root.MutationObserver){
      const observer=new root.MutationObserver(()=>{
        if(intro.hidden){observer.disconnect();start();}
      });
      observer.observe(intro,{attributes:true,attributeFilter:['hidden']});
    }else start();
  }
})(typeof window==='object'?window:globalThis,function(){
  // Original illustrative spark plug geometry, not a specific stocked SKU.
  // Interleaved position, normal and material. No CDN, texture or frame loop.
  function mesh(){
    const out=[],tau=2*Math.PI;
    let group=0;
    const add=(p,n,m)=>out.push(...p,...n,m+3*group);
    const norm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l);};
    function lathe(profile,segments,material,flat=false){
      for(let j=0;j<profile.length-1;j++){
        const [r,y]=profile[j],[r2,y2]=profile[j+1];
        const dr=r2-r,dy=y2-y;
        for(let i=0;i<segments;i++){
          const a=tau*i/segments,b=tau*(i+1)/segments;
          const p=(rad,h,t)=>[rad*Math.cos(t),h,rad*Math.sin(t)];
          const n=t=>norm([dy*Math.cos(t),-dr,dy*Math.sin(t)]);
          const na=n(flat?(a+b)/2:a),nb=n(flat?(a+b)/2:b);
          const A=p(r,y,a),B=p(r,y,b),C=p(r2,y2,b),D=p(r2,y2,a);
          add(A,na,material);add(D,na,material);add(C,nb,material);
          add(A,na,material);add(C,nb,material);add(B,nb,material);
        }
      }
    }
    const steel=0,ceramic=1,dark=2;
    lathe([[0,-1.36],[.17,-1.36],[.20,-1.32],[.20,-.62],[.24,-.58],[.24,-.53],[0,-.53]],64,steel);
    // Helical triangular thread with distinct root, crest and flank geometry.
    const turns=10,steps=turns*48;
    for(let i=0;i<steps;i++){
      const point=(k,rad,off)=>{const a=tau*k/48;return [rad*Math.cos(a),-1.30+.64*k/steps+off,rad*Math.sin(a)];};
      for(const [r1,o1,r2,o2] of [[.197,-.032,.236,0],[.236,0,.197,.032]]){
        const A=point(i,r1,o1),B=point(i+1,r1,o1),C=point(i+1,r2,o2),D=point(i,r2,o2);
        const a=i*tau/48,b=(i+1)*tau/48,dy=o2-o1,dr=r2-r1;
        const n=t=>norm([dy*Math.cos(t),-dr,dy*Math.sin(t)]);
        const na=n(a),nb=n(b);
        add(A,na,steel);add(D,na,steel);add(C,nb,steel);add(A,na,steel);add(C,nb,steel);add(B,nb,steel);
      }
    }
    lathe([[0,-.62],[.29,-.62],[.31,-.59],[.31,-.52],[.29,-.48],[0,-.48]],64,dark);
    lathe([[0,-.5],[.27,-.5],[.32,-.43],[.32,-.19],[.27,-.12],[0,-.12]],6,steel,true);
    lathe([[0,-.13],[.245,-.13],[.25,-.08],[.25,.07],[.22,.10],[0,.10]],64,steel);
    const ribs=[[0,.075],[.17,.075],[.205,.14],[.19,.28]];
    for(let i=0;i<5;i++){
      const y=.30+i*.155;
      ribs.push([.178,y],[.214,y+.036],[.214,y+.065],[.179,y+.11]);
    }
    ribs.push([.173,1.13],[.145,1.24],[.10,1.27],[0,1.27]);
    group=1;lathe(ribs,64,ceramic);
    group=2;lathe([[0,1.23],[.102,1.23],[.112,1.27],[.112,1.43],[.085,1.47],[0,1.47]],48,steel);
    group=3;lathe([[0,-1.51],[.055,-1.51],[.07,-1.47],[.07,-1.33],[0,-1.33]],32,ceramic);
    lathe([[0,-1.56],[.027,-1.56],[.027,-1.47],[0,-1.47]],24,steel);
    group=0;
    // Bent ground electrode: a solid rectangular strap with real face normals.
    function box(x,y,z,dx,dy,dz){
      const p=(a,b,c)=>[x+a*dx/2,y+b*dy/2,z+c*dz/2];
      for(const [n,vs] of [
        [[1,0,0],[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]]],
        [[-1,0,0],[[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]]],
        [[0,1,0],[[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]]],
        [[0,-1,0],[[-1,-1,1],[-1,-1,-1],[1,-1,-1],[1,-1,1]]],
        [[0,0,1],[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]],
        [[0,0,-1],[[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]]
      ])for(const i of [0,1,2,0,2,3])add(p(...vs[i]),n,steel);
    }
    box(.155,-1.47,0,.08,.27,.095);
    box(.081,-1.625,0,.23,.08,.095);
    return new Float32Array(out);
  }
  const vertex='precision mediump float;attribute vec3 p;attribute vec3 n;attribute float m;uniform float angle;uniform float explode;uniform vec2 scale;varying vec3 v;varying float mat;varying vec3 pos;vec3 rotate(vec3 a){float c=cos(angle),s=sin(angle);a=vec3(c*a.x+s*a.z,a.y,-s*a.x+c*a.z);float t=.23;a=vec3(a.x,cos(t)*a.y-sin(t)*a.z,sin(t)*a.y+cos(t)*a.z);float k=-.62;return vec3(cos(k)*a.x-sin(k)*a.y,sin(k)*a.x+cos(k)*a.y,a.z);}void main(){float g=floor(m/3.);float offset=g<.5?0.:g<1.5?.62:g<2.5?1.16:-.46;vec3 q=rotate(p+vec3(0.,(offset-.35)*explode,0.));v=rotate(n);pos=q;mat=mod(m,3.);gl_Position=vec4(q.xy*scale,-q.z*.22,1.); }';
  const fragment='precision mediump float;varying vec3 v;varying float mat;varying vec3 pos;void main(){vec3 n=normalize(v);vec3 r=reflect(vec3(0.,0.,-1.),n);float d=max(dot(n,normalize(vec3(-.7,.8,1.))),0.);float fill=max(dot(n,normalize(vec3(.8,-.25,.7))),0.);float a=(r.x+.42)*4.5;float b=(r.x-.66)*8.;float strip=exp(-a*a)*.7+exp(-b*b)*.5;float k=max(dot(r,normalize(vec3(-.65,.55,1.))),0.);float rim=1.-clamp(n.z,0.,1.);rim*=rim;vec3 steel=vec3(.07,.08,.09)+vec3(.25,.27,.29)*d+vec3(.12,.14,.16)*fill+vec3(.83,.82,.78)*(strip+.55*pow(k,24.))+vec3(.19,.20,.21)*rim;vec3 china=vec3(.27,.29,.30)+vec3(.60,.59,.55)*d+vec3(.16)*fill+vec3(.17)*pow(k,10.);vec3 dark=vec3(.04,.045,.05)+vec3(.19)*d+vec3(.18)*strip;vec3 col=mat<.5?steel:mat<1.5?china:dark;col=pow(col/(col+vec3(.42)),vec3(.82));gl_FragColor=vec4(clamp(col,0.,1.),1.);}';
  function renderer(gl){
    const shaders=[];
    function compile(kind,src){
      const sh=gl.createShader(kind);if(!sh)throw Error('shader');
      shaders.push(sh);gl.shaderSource(sh,src);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error('shader compile');
      return sh;
    }
    const program=gl.createProgram();if(!program)throw Error('program');
    let buffer=null;
    try{
      gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));
      gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('program link');
      const data=mesh();buffer=gl.createBuffer();if(!buffer)throw Error('buffer');
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      gl.useProgram(program);
      for(const [name,size,offset] of [['p',3,0],['n',3,12],['m',1,24]]){
        const loc=gl.getAttribLocation(program,name);if(loc<0)throw Error('attribute');
        gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,28,offset);
      }
      const angle=gl.getUniformLocation(program,'angle'),scale=gl.getUniformLocation(program,'scale'),explode=gl.getUniformLocation(program,'explode');
      gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
      return {draw(w,h,yaw,separation){
        gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        const k=Math.min(w/(2.28+separation),h/(3.28+1.62*separation))*2;
        gl.uniform1f(explode,separation);
        gl.uniform2f(scale,k/w,k/h);gl.uniform1f(angle,yaw);
        gl.drawArrays(gl.TRIANGLES,0,data.length/7);
      },dispose(){gl.deleteBuffer(buffer);gl.deleteProgram(program);}};
    }catch(error){if(buffer)gl.deleteBuffer(buffer);gl.deleteProgram(program);throw error;}
    finally{for(const sh of shaders)gl.deleteShader(sh);}
  }
  // A small, bounded camera move; no scroll pinning or automatic rotation.
  function scrollPose(top,height){
    const p=Math.max(0,Math.min(1,-top/Math.max(1,height*.70)));
    return .78*p*p*(3-2*p);
  }
  function mount(w){
    const d=w.document,host=d.querySelector('.hero-art'),turn=d.getElementById('studio-turn'),split=d.getElementById('studio-split'),controls=d.querySelector('.studio-controls');
    if(!host||!turn||!split||!controls||!w.requestAnimationFrame)return;
    const hero=host.closest('.hero');if(!hero)return;
    const reduce=w.matchMedia('(prefers-reduced-motion: reduce)');
    host.dataset.studioState='pending';
    const canvas=d.createElement('canvas');canvas.className='studio-canvas';canvas.setAttribute('aria-hidden','true');
    let gl,view,frame=0,yaw=.65,drag=null,visible=true,observer=null,resize=null,mediaObserver=null;
    let separation=0,target=0,tween=null,last=null,turning=null,suspended=false;
    const connection=w.navigator.connection;
    function cancelFrame(){if(frame)w.cancelAnimationFrame(frame);frame=0;}
    function settlePose(){drag=null;if(tween){separation=target;tween=null;}if(turning){yaw=turning.to%(2*Math.PI);turning=null;}}
    function onHide(){suspended=true;cancelFrame();settlePose();}
    function onShow(){suspended=false;last=null;request();}
    function onVisibility(){if(d.hidden){cancelFrame();settlePose();}else{last=null;request();}}
    function onMedia(){if(host.closest('.media-playing')){cancelFrame();settlePose();}else request();}
    function onConnection(){if(connection?.saveData)fallback();}
    function toggleAssembly(){
      target=target?0:1;
      split.setAttribute('aria-pressed',String(!!target));
      if(!view){
        host.classList.toggle('manual-split',!!target);
        return;
      }
      if(reduce.matches){separation=target;tween=null;}
      else tween={from:separation,start:w.performance.now()};
      request();
    }
    split.addEventListener('click',toggleAssembly);
    function fallback(){
      cancelFrame();
      observer?.disconnect();resize?.disconnect();mediaObserver?.disconnect();
      w.removeEventListener('resize',request);w.removeEventListener('scroll',onScroll);d.removeEventListener('visibilitychange',onVisibility);
      w.removeEventListener('pagehide',onHide);w.removeEventListener('pageshow',onShow);
      connection?.removeEventListener?.('change',onConnection);
      if(reduce.removeEventListener)reduce.removeEventListener('change',settleMotion);else reduce.removeListener?.(settleMotion);
      if(view&&!gl.isContextLost())view.dispose();view=null;
      if(d.activeElement===turn)split.focus({preventScroll:true});
      host.classList.remove('studio-ready');canvas.remove();turn.hidden=true;controls.hidden=false;tween=turning=drag=null;
      host.classList.toggle('manual-split',!!target);
      host.dataset.studioState='fallback';
    }
    function draw(now){
      frame=0;if(!view||suspended||!visible||d.hidden||host.closest('.media-playing'))return;
      const r=host.getBoundingClientRect();if(!r.width||!r.height||r.bottom<=0||r.top>=w.innerHeight)return;
      const ratio=Math.min(w.devicePixelRatio||1,1.6,1000/Math.max(r.width,r.height));
      const width=Math.max(1,Math.round(r.width*ratio)),height=Math.max(1,Math.round(r.height*ratio));
      if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
      if(tween){const t=reduce.matches?1:Math.min(1,Math.max(0,(now-tween.start)/420));separation=tween.from+(target-tween.from)*(1-Math.pow(1-t,3));if(t===1)tween=null;}
      if(turning){const t=reduce.matches?1:Math.min(1,Math.max(0,(now-turning.start)/280));yaw=turning.from+(turning.to-turning.from)*(1-Math.pow(1-t,3));if(t===1){yaw%=2*Math.PI;turning=null;}}
      const scene=hero.getBoundingClientRect(),pose=reduce.matches?0:scrollPose(scene.top,scene.height);
      // Scroll separates the assembly without overriding manual separation.
      const cinematic=reduce.matches?0:Math.min(.65,pose/.78*.65);
      const next=[width,height,yaw+pose,Math.max(separation,cinematic)];
      if(last&&next.every((value,i)=>value===last[i])){if(tween||turning)request();return;}
      try{view.draw(...next);last=next;if(gl.isContextLost())throw Error('lost');host.classList.add('studio-ready');controls.hidden=false;if(host.dataset.studioState!=='ready')host.dataset.studioState='ready';if(tween||turning)request();}
      catch(_){fallback();}
    }
    function request(){if(view&&!frame&&!suspended&&visible&&!d.hidden&&!host.closest('.media-playing'))frame=w.requestAnimationFrame(draw);}
    function onScroll(){if(!reduce.matches)request();}
    function settleMotion(){if(reduce.matches){if(tween){separation=target;tween=null;}if(turning){yaw=turning.to%(2*Math.PI);turning=null;}}request();}
    if(connection?.saveData){fallback();return;}
    try{
      const options={alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power',failIfMajorPerformanceCaveat:true};
      gl=canvas.getContext('webgl',options);
      // Some mobile drivers reject the strict performance hint. Retry once
      // with the cheaper non-MSAA configuration; SVG scroll-film stays available.
      if(!gl)gl=canvas.getContext('webgl',{...options,antialias:false,failIfMajorPerformanceCaveat:false});
      if(!gl){fallback();return;}
      view=renderer(gl);host.append(canvas);
    }catch(_){fallback();return;}
    canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();fallback();},{once:true});
    canvas.addEventListener('pointerdown',event=>{if(event.isPrimary&&event.button===0)drag={id:event.pointerId,x:event.clientX,y:event.clientY,active:false};});
    canvas.addEventListener('pointermove',event=>{
      if(!drag||drag.id!==event.pointerId)return;
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      if(!drag.active){
        if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>8){drag=null;return;}
        if(Math.abs(dx)<8)return;drag.active=true;turning=null;
        try{canvas.setPointerCapture(event.pointerId);}catch(_){}
      }
      yaw=(yaw+dx*.012)%(2*Math.PI);drag.x=event.clientX;drag.y=event.clientY;request();
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture','pointerleave'])canvas.addEventListener(name,event=>{if(drag?.id===event.pointerId)drag=null;});
    turn.addEventListener('click',()=>{const to=(turning?.to??yaw)+Math.PI/4;if(reduce.matches){yaw=to%(2*Math.PI);turning=null;}else turning={from:yaw,to,start:w.performance.now()};request();});
    if(reduce.addEventListener)reduce.addEventListener('change',settleMotion);else reduce.addListener?.(settleMotion);
    if('ResizeObserver'in w){resize=new w.ResizeObserver(request);resize.observe(host);}
    else w.addEventListener('resize',request,{passive:true});
    if('IntersectionObserver'in w){observer=new w.IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);if(visible)request();else{cancelFrame();settlePose();}});observer.observe(host);}
    mediaObserver=new w.MutationObserver(onMedia);mediaObserver.observe(hero,{attributes:true,attributeFilter:['class']});
    w.addEventListener('scroll',onScroll,{passive:true});
    d.addEventListener('visibilitychange',onVisibility);
    w.addEventListener('pagehide',onHide);
    w.addEventListener('pageshow',onShow);
    connection?.addEventListener?.('change',onConnection);
    request();
  }
  return {mesh,mount,scrollPose};
});

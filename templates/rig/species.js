/* Reflex Rig: the demo creatures.
   Each species describes its skeleton as limb chains of 10 joints, builds a surface particle cloud (points with
   normals, skin weights, colour regions, gradient and mottle values) and supplies poses and keyframed animations.
   Used by /rig.html, and by tools/bake-mantis.js which bakes the flying mantis for /mantis.js.
   Needs THREE (r132). Shapes are seeded, so every load builds the same creature. */
(function(root){
'use strict';
const THREE=root.THREE;
const NJ=10;
const REG={BODY:0,LIMB:1,ACCENT:2,EYE:3,PUPIL:4,WING:5,SPECK:6};
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const Y=V(0,1,0);
const TAU=Math.PI*2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const lerp=(a,b,t)=>a+(b-a)*t;

function rng(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function hash3(x,y,z){const h=Math.sin(x*127.1+y*311.7+z*74.7)*43758.5453;return h-Math.floor(h);}
function vnoise(x,y,z){
  const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fx=x-ix,fy=y-iy,fz=z-iz;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),w=fz*fz*(3-2*fz);let r=0;
  for(let k=0;k<8;k++){const dx=k&1,dy=k>>1&1,dz=k>>2&1;r+=hash3(ix+dx,iy+dy,iz+dz)*(dx?u:1-u)*(dy?v:1-v)*(dz?w:1-w);}
  return r;
}
function fbm(x,y,z){return vnoise(x,y,z)*.55+vnoise(x*2.13,y*2.13,z*2.13)*.3+vnoise(x*4.37,y*4.37,z*4.37)*.15;}

/* expand [[count,dir,len],...] (counts add up to 9) into 10 unit directions and 9 segment lengths */
function segs(list){
  const dirs=[],lens=[];
  list.forEach(([n,d,l])=>{for(let i=0;i<n;i++){dirs.push(V(d[0],d[1],d[2]).normalize());lens.push(l);}});
  dirs.push(dirs[dirs.length-1].clone());
  return {dirs,lens};
}
function interpArr(a,s){const x=clamp(s,0,1)*(a.length-1),i=Math.min(a.length-2,Math.floor(x)),f=x-i;return a[i]+(a[i+1]-a[i])*f;}

/* ------------------------------------------------------------------ skeleton */
/* Bone order: core bones (root, body, mantle, head), then chain t joint j at 4+t*NJ+j, then extra bones.
   At rest every core and extra bone has an identity world rotation, so local offsets are world differences.
   Chain frames are parallel-transported along the limb; this is exactly the frame the IK solver produces, so a
   chain at rest and a chain solved back to the rest pose look the same. */
function buildSkeleton(sp){
  const bones=[],corePos=sp.core.map(c=>V(...c.pos));
  const add=n=>{const b=new THREE.Bone();b.name=n;bones.push(b);return b;};
  sp.core.forEach(c=>add(c.name));
  sp.core.forEach((c,i)=>{
    if(c.parent<0)bones[i].position.copy(corePos[i]);
    else{bones[c.parent].add(bones[i]);bones[i].position.copy(corePos[i]).sub(corePos[c.parent]);}
  });
  const chains=[];
  sp.chains.forEach((ch,t)=>{
    const base=4+t*NJ,{dirs,lens}=ch,pos=V(...ch.pos);
    const qW=[];let q=new THREE.Quaternion().setFromUnitVectors(Y,dirs[0]);qW.push(q.clone());
    for(let j=1;j<NJ;j++){q=new THREE.Quaternion().setFromUnitVectors(dirs[j-1],dirs[j]).multiply(q);qW.push(q.clone());}
    const P=[pos.clone()];for(let j=1;j<NJ;j++)P.push(P[j-1].clone().addScaledVector(dirs[j-1],lens[j-1]));
    const restQ=[];
    for(let j=0;j<NJ;j++){
      const b=add(ch.name.replace(/\s+/g,'_').toLowerCase()+'_'+j);
      if(j===0){bones[ch.parent].add(b);b.position.copy(pos).sub(corePos[ch.parent]);b.quaternion.copy(qW[0]);}
      else{bones[base+j-1].add(b);b.position.set(0,lens[j-1],0);b.quaternion.copy(qW[j-1].clone().invert().multiply(qW[j]));}
      restQ.push(b.quaternion.clone());
    }
    // bending frame: oral side (where suckers, spines and folds face) and the bend axis, constant in joint-local space
    const hint=V(...(ch.oral||[0,-1,0])).normalize(),d0=dirs[0];
    let oralW0=hint.clone().addScaledVector(d0,-hint.dot(d0));
    if(oralW0.lengthSq()<1e-6)oralW0=V(0,0,1).addScaledVector(d0,-d0.z);
    oralW0.normalize();
    const inv0=qW[0].clone().invert();
    const oralL=oralW0.clone().applyQuaternion(inv0).normalize();
    const axisL=new THREE.Vector3().crossVectors(oralL,Y).normalize(); // + rotation turns the limb away from its oral side
    const cum=[0];for(let j=0;j<NJ-1;j++)cum.push(cum[j]+lens[j]);
    chains.push({def:ch,dirs,lens,P,qW,restQ,oralL,axisL,cum,len:cum[NJ-1],
      oralW:qW.map(qq=>oralL.clone().applyQuaternion(qq)),axisW:qW.map(qq=>axisL.clone().applyQuaternion(qq))});
  });
  const extraIdx={};
  (sp.extra||[]).forEach(e=>{const b=add(e.name);extraIdx[e.name]=bones.length-1;bones[e.parent].add(b);b.position.set(...e.pos).sub(corePos[e.parent]);});
  return {bones,chains,corePos,extraIdx,restCore:bones.map(b=>({p:b.position.clone(),q:b.quaternion.clone()}))};
}

/* ------------------------------------------------------------------ particles */
function makeCloud(N){
  return {N,n:0,X:new Float32Array(N),Y:new Float32Array(N),Z:new Float32Array(N),NX:new Float32Array(N),NY:new Float32Array(N),NZ:new Float32Array(N),
    BI:new Uint16Array(N*4),BW:new Float32Array(N*4),REG:new Uint8Array(N),GRAD:new Float32Array(N),MOT:new Float32Array(N),SIZE:new Float32Array(N),SEED:new Float32Array(N)};
}
function buildParticles(sp,sk,N,seed){
  const cl=makeCloud(N),rand=rng(seed||7);
  const mf=sp.mottleFreq||2.2;
  function emit(p,n,bw,region,grad,size){
    if(cl.n>=N)return;const i=cl.n++;
    cl.X[i]=p.x;cl.Y[i]=p.y;cl.Z[i]=p.z;
    const l=Math.hypot(n.x,n.y,n.z)||1;cl.NX[i]=n.x/l;cl.NY[i]=n.y/l;cl.NZ[i]=n.z/l;
    let s=0;for(let k=0;k<bw.length&&k<4;k++)s+=bw[k][1];s=s||1;
    for(let k=0;k<4;k++){const e=bw[k];cl.BI[i*4+k]=e?e[0]:0;cl.BW[i*4+k]=e?e[1]/s:0;}
    cl.REG[i]=region;cl.GRAD[i]=clamp(grad,0,1);cl.SIZE[i]=size||1;cl.SEED[i]=rand();
    cl.MOT[i]=fbm(p.x*mf+11.3,p.y*mf+3.1,p.z*mf+7.7);
  }
  const cb=(t,j)=>4+t*NJ+j;
  /* centre, frame and skin weights at fraction s along chain t (rest pose) */
  function at(t,s){
    const c=sk.chains[t],d=clamp(s,0,1)*c.len;let j=0;while(j<NJ-2&&c.cum[j+1]<=d)j++;
    const a=clamp((d-c.cum[j])/c.lens[j],0,1);
    const p=c.P[j].clone().lerp(c.P[j+1],a);
    const B=k=>k<0?c.def.parent:cb(t,Math.min(k,NJ-1));
    const w=a<.5?[[B(j-1),.5-a],[B(j),.5+a]]:[[B(j),1.5-a],[B(j+1),a-.5]];
    return {p,along:c.dirs[j],axis:c.axisW[j],oral:c.oralW[j],w,j,a};
  }
  /* point on the tube surface at fraction s, angle th (th=+pi/2 is the oral side) */
  function tubePt(t,s,th,opt){
    const f=at(t,s),r=opt.r(s)*(opt.ring?opt.ring(s,th):1),fl=opt.flat||1;
    const c=Math.cos(th),si=Math.sin(th);
    const p=f.p.clone().addScaledVector(f.axis,c*r).addScaledVector(f.oral,si*r*fl);
    const n=f.axis.clone().multiplyScalar(c).addScaledVector(f.oral,si/fl).normalize();
    return {p,n,f,r};
  }
  const api={rand,REG,cb,at,tubePt,sk,emit,V,
    /* sample n points on the surface of chain t's tube */
    tube(t,n,opt){
      const s0=opt.s0||0,s1=opt.s1==null?1:opt.s1;let rmax=0;
      for(let k=0;k<=40;k++)rmax=Math.max(rmax,opt.r(lerp(s0,s1,k/40)));
      for(let i=0;i<n;){
        const s=lerp(s0,s1,rand());if(rand()*rmax>opt.r(s))continue;
        const th=rand()*TAU,q=tubePt(t,s,th,opt);
        const g=opt.grad?opt.grad(s,th):s;
        emit(q.p,q.n,q.f.w,opt.region==null?REG.LIMB:(typeof opt.region==='function'?opt.region(s,th):opt.region),g,opt.size||1);i++;
      }
    },
    /* sample n points on an ellipsoid; axes default to world x,y,z */
    ellipsoid(n,o){
      const c=V(...o.c),ax=o.ax||[V(1,0,0),V(0,1,0),V(0,0,1)],r=o.r;
      for(let i=0;i<n;){
        let ux,uy,uz,l;do{ux=rand()*2-1;uy=rand()*2-1;uz=rand()*2-1;l=ux*ux+uy*uy+uz*uz;}while(l>1||l<1e-4);
        l=Math.sqrt(l);ux/=l;uy/=l;uz/=l;
        if(o.keep&&!o.keep(ux,uy,uz))continue;
        let p=c.clone().addScaledVector(ax[0],ux*r[0]).addScaledVector(ax[1],uy*r[1]).addScaledVector(ax[2],uz*r[2]);
        const nn=V(0,0,0).addScaledVector(ax[0],ux/r[0]).addScaledVector(ax[1],uy/r[1]).addScaledVector(ax[2],uz/r[2]).normalize();
        let reg=o.region==null?REG.BODY:o.region;
        if(o.disp){const d=o.disp(p,nn,ux,uy,uz);if(typeof d==='number')p.addScaledVector(nn,d);else{p.addScaledVector(nn,d.d||0);if(d.region!=null)reg=d.region;if(d.p)p=d.p;}}
        if(o.region&&typeof o.region==='function')reg=o.region(ux,uy,uz,p);
        emit(p,nn,o.bones(p,ux,uy,uz),reg,o.grad?o.grad(p,ux,uy,uz):(o.g||0),o.size||1);i++;
      }
    }
  };
  const parts=sp.build(api);
  const tot=parts.reduce((a,p)=>a+p.w,0);
  let left=N;
  parts.forEach((p,k)=>{const n=k===parts.length-1?left:Math.round(N*p.w/tot);p.n=Math.max(0,Math.min(left,n));left-=p.n;});
  parts.forEach(p=>{if(p.n)p.fn(p.n);});
  while(cl.n<N){const i=cl.n,j=Math.floor(rand()*i);for(const k of ['X','Y','Z','NX','NY','NZ','REG','GRAD','MOT','SIZE','SEED'])cl[k][i]=cl[k][j];for(let k=0;k<4;k++){cl.BI[i*4+k]=cl.BI[j*4+k];cl.BW[i*4+k]=cl.BW[j*4+k];}cl.n++;}
  return cl;
}

/* colours: region + gradient + mottle -> rgb */
function hex(h){h=(h||'#888888').replace('#','');return[parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255];}
function colorize(cl,pal,out,opt){
  opt=opt||{};const base=hex(pal.base),tip=hex(pal.tip),tip2=pal.tip2?hex(pal.tip2):null,spot=hex(pal.spot),acc=hex(pal.accent),eye=hex(pal.eye);
  const gradAmt=opt.grad==null?1:opt.grad,dens=opt.mottle==null?.5:opt.mottle;
  const thr=1-dens*.55;
  for(let i=0;i<cl.N;i++){
    const g=clamp(cl.GRAD[i]*gradAmt,0,1),reg=cl.REG[i],jit=.94+cl.SEED[i]*.12;
    let r,gg,b;
    if(tip2&&g>.62){const k=(g-.62)/.38;r=lerp(tip[0],tip2[0],k);gg=lerp(tip[1],tip2[1],k);b=lerp(tip[2],tip2[2],k);}
    else{const k=tip2?g/.62:g;r=lerp(base[0],tip[0],k);gg=lerp(base[1],tip[1],k);b=lerp(base[2],tip[2],k);}
    const m=smooth(thr-.04,thr+.05,cl.MOT[i])*(reg===REG.BODY||reg===REG.LIMB||reg===REG.WING?1:0);
    r=lerp(r,spot[0],m*.85);gg=lerp(gg,spot[1],m*.85);b=lerp(b,spot[2],m*.85);
    if(reg===REG.ACCENT||reg===REG.SPECK){const k=reg===REG.SPECK?.8:1;r=lerp(r,acc[0],k);gg=lerp(gg,acc[1],k);b=lerp(b,acc[2],k);}
    else if(reg===REG.EYE){r=eye[0];gg=eye[1];b=eye[2];}
    else if(reg===REG.PUPIL){r=eye[0]*.08+.02;gg=eye[1]*.06+.01;b=eye[2]*.1+.03;}
    else if(reg===REG.WING){r=lerp(r,acc[0],.25);gg=lerp(gg,acc[1],.25);b=lerp(b,acc[2],.25);}
    out[i*3]=r*jit;out[i*3+1]=gg*jit;out[i*3+2]=b*jit;
  }
  return out;
}

/* ================================================================== OCTOPUS */
/* Common octopus, after Justin's reference photo: a wrinkled mantle sac that slopes back behind the head, eyes on
   raised bumps with a gold iris and a horizontal slit pupil, long arms tapering to fine coiled tips, two rows of
   cream suckers on the underside of each arm, and a web between the arm bases. */
const ARM_A=t=>((t+.5)/8)*TAU;
const OCT_R=rng(41);
const OCT_ARMS=Array.from({length:8},()=>({coil:.6+OCT_R()*.65,sweep:(OCT_R()-.5)*.9,len:3.5+OCT_R()*.85,lift:(OCT_R()-.5)*.15}));
function armDirs(t,o){
  o=Object.assign({droop:1,coil:OCT_ARMS[t].coil,sweep:OCT_ARMS[t].sweep,lift:OCT_ARMS[t].lift,yaw:0,curl:0},o||{});
  const a=ARM_A(t)+o.yaw,h=V(Math.sin(a),0,Math.cos(a)),l=V(Math.cos(a),0,-Math.sin(a)),dirs=[];
  for(let j=0;j<9;j++){
    const s=j/8;
    const phi=-.55*o.droop+.5*s*o.droop+o.coil*Math.pow(Math.max(0,s-.45)/.55,1.6)*2.6+o.lift*s+o.curl*s*s*2.2;
    const psi=o.sweep*s;
    const hh=h.clone().multiplyScalar(Math.cos(psi)).addScaledVector(l,Math.sin(psi));
    dirs.push(hh.multiplyScalar(Math.cos(phi)).addScaledVector(Y,Math.sin(phi)).normalize());
  }
  dirs.push(dirs[8].clone());return dirs;
}
const ARM_W=[.15,.14,.13,.12,.11,.1,.09,.085,.075];
const armR=s=>.23*Math.pow(1-s,1.15)+.014;
const OCTOPUS={
  key:'octopus',label:'Octopus',limb:'Arm',seed:11,mottleFreq:2.6,
  core:[{name:'root',parent:-1,pos:[0,0,0]},{name:'body',parent:0,pos:[0,1.0,.12]},{name:'mantle',parent:1,pos:[0,1.5,-.22]},{name:'head',parent:1,pos:[0,1.22,.28]}],
  extra:[{name:'eye_l',parent:3,pos:[.5,1.5,.42]},{name:'eye_r',parent:3,pos:[-.5,1.5,.42]}],
  chains:Array.from({length:8},(_,t)=>{
    const a=ARM_A(t),names=['Front left','Left 2','Left 3','Back left','Back right','Right 3','Right 2','Front right'];
    return {name:'Arm '+(t+1)+' ('+names[t].toLowerCase()+')',short:'A'+(t+1),parent:0,pos:[Math.sin(a)*.42,.78,.22+Math.cos(a)*.42],
      dirs:armDirs(t),lens:ARM_W.map(w=>w*OCT_ARMS[t].len),oral:[0,-1,0],wave:.13};
  }),
  armDirs,
  cam:{pos:[0,5.2,10.8],target:[0,.9,0]},
  expr:{eye:['Eye open',.85],ex:['Look left/right',0],ey:['Look up/down',0],inf:['Mantle breath',.5],cp:['Chromatophore',0]},
  palettes:{
    'Common octopus':{base:'#c4532c',tip:'#f0a273',spot:'#6e2412',accent:'#f6e1cb',eye:'#e2aa22',glow:'#5a1d0c'},
    'Deep blue':{base:'#1f6fe0',tip:'#5fb4ff',spot:'#0b2d74',accent:'#bfe4ff',eye:'#ffcc33',glow:'#0a3a80'},
    'Ghost':{base:'#e8eef6',tip:'#ffffff',spot:'#a9b6c8',accent:'#ffffff',eye:'#9fd8ff',glow:'#6aa0ff'},
    'Orchid':{base:'#f7d9ea',tip:'#ff86c4',spot:'#e68fbf',accent:'#fff4fa',eye:'#ff5fae',glow:'#ff5fae'}
  },
  palette:'Common octopus',
  build(A){
    const {REG,rand,cb,V}=A,parts=[];
    const HEAD=3,BODY=1,MANT=2;
    // arms
    for(let t=0;t<8;t++){
      const L=OCT_ARMS[t].len;
      parts.push({w:L*.42,fn:n=>A.tube(t,n,{r:armR,flat:.85,grad:(s,th)=>.08+.85*s+(Math.sin(th)>.35?.25:0)})});
      // suckers: two staggered rows of domes on the oral side
      const sk=[];let s=.045,row=0;
      while(s<.975){const rs=armR(s)*.4;sk.push({s,th:Math.PI/2+(row?.5:-.5),rs});s+=(rs*1.85)/L;row^=1;}
      const area=sk.reduce((a,k)=>a+k.rs*k.rs,0);
      parts.push({w:L*.2,fn:n=>{
        for(let i=0;i<n;i++){
          let x=rand()*area,k=0;while(k<sk.length-1&&(x-=sk[k].rs*sk[k].rs)>0)k++;
          const S=sk[k],q=A.tubePt(t,S.s,S.th,{r:armR,flat:.85}),n0=q.n;
          let ux,uy,uz,l;do{ux=rand()*2-1;uy=rand()*2-1;uz=rand()*2-1;l=ux*ux+uy*uy+uz*uz;}while(l>1||l<1e-4);
          const u=V(ux,uy,uz).normalize();if(u.dot(n0)<0)u.addScaledVector(n0,-2*u.dot(n0));
          const p=q.p.clone().addScaledVector(n0,S.rs*.2).addScaledVector(u,S.rs);
          const pit=u.dot(n0)>.86;
          A.emit(p,u,q.f.w,REG.ACCENT,pit?.6:.1,pit?.8:1);
        }
      }});
    }
    // web between neighbouring arm bases, scalloped at the edge, sagging a little
    parts.push({w:2.4,fn:n=>{
      for(let i=0;i<n;i++){
        const t=Math.floor(rand()*8),t2=(t+1)%8,u=rand(),sw=.24*(1-.5*Math.sin(Math.PI*u)),s=rand()*sw;
        const fa=A.at(t,s),fb=A.at(t2,s);
        const p=fa.p.clone().lerp(fb.p,u);p.y-=.1*Math.sin(Math.PI*u)*(s/.24)+.03;
        const w=fa.w.map(e=>[e[0],e[1]*(1-u)]).concat(fb.w.map(e=>[e[0],e[1]*u]));
        w.sort((a,b)=>b[1]-a[1]);
        const nn=V(0,1,0).addScaledVector(fa.p.clone().lerp(fb.p,u).setY(0).normalize(),-.2);
        A.emit(p,rand()<.5?nn:nn.clone().negate(),w.slice(0,4),REG.BODY,.2+s,1);
      }
    }});
    // head
    parts.push({w:3.2,fn:n=>A.ellipsoid(n,{c:[0,1.2,.3],r:[.62,.56,.6],bones:p=>[[HEAD,.7],[BODY,.3]],g:.06,
      disp:p=>(fbm(p.x*4,p.y*4,p.z*4)-.5)*.05})});
    // eye bumps, irises with horizontal slit pupils (on the eye bones so they can blink and look)
    [1,-1].forEach((sx,k)=>{
      const bc=V(sx*.5,1.5,.42),out=V(sx*.82,.38,.42).normalize(),eyeB=A.sk.extraIdx[k?'eye_r':'eye_l'];
      parts.push({w:.7,fn:n=>A.ellipsoid(n,{c:[bc.x,bc.y,bc.z],r:[.27,.25,.27],bones:()=>[[HEAD,1]],g:.03,
        keep:(x,y,z)=>x*sx*.82+y*.38+z*.42>-.25,disp:p=>(fbm(p.x*6,p.y*6,p.z*6)-.5)*.03})});
      parts.push({w:.45,fn:n=>{
        const up=V(0,1,0).addScaledVector(out,-out.y).normalize(),side=new THREE.Vector3().crossVectors(up,out).normalize();
        for(let i=0;i<n;i++){
          const a=rand()*TAU,r=Math.sqrt(rand())*.17,x=Math.cos(a)*r,y=Math.sin(a)*r;
          const dome=.04*(1-(r/.17)*(r/.17));
          const p=bc.clone().addScaledVector(out,.25+dome).addScaledVector(side,x).addScaledVector(up,y);
          const slit=Math.abs(y)<.036&&Math.abs(x)<.125,ring=r>.15;
          A.emit(p,out.clone().addScaledVector(side,x*1.5).addScaledVector(up,y*1.5),[[eyeB,1]],slit?REG.PUPIL:ring?REG.BODY:REG.EYE,ring?.1:0,slit?1.1:1);
        }
      }});
    });
    // mantle: a sac sloping back behind the head, wrinkled, with pale papillae
    const D=V(0,.62,-.78).normalize(),M=V(0,1.5,-.22),C=M.clone().addScaledVector(D,1.0);
    const ex=V(1,0,0),ez=new THREE.Vector3().crossVectors(ex,D).normalize();
    parts.push({w:6.2,fn:n=>A.ellipsoid(n,{c:[C.x,C.y,C.z],ax:[ex,D,ez],r:[.9,1.22,.84],
      bones:p=>{const a=p.clone().sub(M).dot(D),w=smooth(-.1,.55,a);return [[MANT,w],[BODY,1-w]];},
      grad:p=>.1+.22*clamp(p.clone().sub(M).dot(D)/2.2,0,1),
      disp:p=>{const wr=(fbm(p.x*2.4,p.y*2.4,p.z*2.4)-.5)*.11,v=vnoise(p.x*9.3,p.y*9.3,p.z*9.3);
        return v>.8?{d:wr+.05*(v-.8)/.2,region:REG.SPECK}:wr;}})});
    // pale specks over the head as well
    parts.push({w:.6,fn:n=>A.ellipsoid(n,{c:[0,1.24,.3],r:[.63,.57,.61],bones:()=>[[HEAD,.7],[BODY,.3]],region:REG.SPECK,size:.8,
      keep:(x,y,z)=>vnoise(x*5+3,y*5,z*5)>.62&&y>-.2})});
    // siphon on the left side
    parts.push({w:.25,fn:n=>{const b=V(.47,1.02,-.02),d=V(.5,-.25,-.62).normalize(),e1=new THREE.Vector3().crossVectors(d,Y).normalize(),e2=new THREE.Vector3().crossVectors(e1,d);
      for(let i=0;i<n;i++){const s=rand(),a=rand()*TAU,r=.1-.03*s,c=b.clone().addScaledVector(d,s*.36);
        const nn=e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2,Math.sin(a));A.emit(c.addScaledVector(nn,r),nn,[[BODY,1]],REG.BODY,.15,1);}}});
    return parts;
  },
  setExpr(R,k,v){
    const b=R.bones;
    if(k==='eye'){[0,1].forEach(i=>{const e=b[R.extra[i?'eye_r':'eye_l']];e.scale.set(1,.12+.88*v,1);});}
    else if(k==='look'){const [x,y]=v;[0,1].forEach(i=>{const e=b[R.extra[i?'eye_r':'eye_l']];e.quaternion.setFromEuler(new THREE.Euler(-y*.35,x*.45,0));});}
    else if(k==='inf'){b[2].scale.set(.82+v*.36,.86+v*.28,.82+v*.36);}
  },
  poses:[
    {label:'Rest',fn:R=>R.restAll()},
    {label:'Spread',fn:R=>{for(let t=0;t<8;t++)R.chainDirs(t,armDirs(t,{coil:.15,droop:.6,sweep:0}));}},
    {label:'Curl',fn:R=>{for(let t=0;t<8;t++)R.chainDirs(t,armDirs(t,{coil:1.25,curl:.35}));}},
    {label:'Reach',fn:R=>{for(let t=0;t<8;t++){const f=t===0||t===7;R.chainDirs(t,armDirs(t,f?{droop:-.4,coil:.2,lift:.9}:{}));}}},
    {label:'Jet',fn:R=>{for(let t=0;t<8;t++)R.chainDirs(t,armDirs(t,{droop:2.2,coil:0,sweep:0,lift:-.6}));R.expr('inf',.15);}}
  ],
  anims:[
    {id:'oct-wave',label:'Arm wave and breathe',frames:180,step:3,pose(R,u){
      for(let t=0;t<8;t++){const ph=u*TAU*2+t*.8;R.chainDirs(t,armDirs(t,{coil:OCT_ARMS[t].coil*(.75+.35*Math.sin(ph)),sweep:OCT_ARMS[t].sweep+.25*Math.sin(ph*.5+t),lift:.12*Math.cos(ph)}));}
      R.expr('inf',.5+.18*Math.sin(u*TAU*3));R.expr('eye',u>.62&&u<.68?.15:.9);R.expr('look',[.5*Math.sin(u*TAU),.2*Math.sin(u*TAU*2)]);
      R.root(0,.08*Math.sin(u*TAU*2),0);}},
    {id:'oct-crawl',label:'Crawl forward',frames:180,step:3,pose(R,u){
      for(let t=0;t<8;t++){const ph=u*TAU*3+(t%2)*Math.PI,f=t<2||t>5;
        R.chainDirs(t,armDirs(t,{droop:1+.35*Math.sin(ph),coil:OCT_ARMS[t].coil*(.6+.3*Math.cos(ph)),yaw:(f?-.18:.18)*Math.sin(ph)*(t<4?1:-1)}));}
      R.expr('inf',.5+.1*Math.sin(u*TAU*6));R.root(0,.06*Math.abs(Math.sin(u*TAU*3)),-1.2+u*2.4);}},
    {id:'oct-jet',label:'Jet away',frames:150,step:2,pose(R,u){
      const p=(u*3)%1,th=p<.35?p/.35:1-(p-.35)/.65;
      for(let t=0;t<8;t++)R.chainDirs(t,armDirs(t,{droop:1+1.5*th,coil:OCT_ARMS[t].coil*(1-th),sweep:OCT_ARMS[t].sweep*(1-th),lift:-.4*th}));
      R.expr('inf',.85-.7*th);R.expr('eye',.7);R.root(0,.5*Math.sin(u*Math.PI)+.15*th,-1.6*u+.8);}}
  ]
};

/* ================================================================== MANTIS */
/* Orchid mantis by default, built from the praying mantis references: a long raised prothorax with a shield at the
   front, a triangular head with big compound eyes (pointed on top, with a dark pseudopupil), raptorial forelegs
   folded like praying hands with spines along the femur, four walking legs with orchid petal lobes on the femurs,
   a broad segmented abdomen under folded wings, and long antennae. Head toward +z, standing on the floor. */
const PRO_O=[0,1.33,.5],PRO_D=V(0,.8,.6),PRO_L=1.5,HEADC=V(0,2.65,1.5);
function raptorDirs(s,o){
  o=Object.assign({reach:0,fold:1,raise:0,spread:0},o||{});
  const cx=V(s*.12,-.85,.5).lerp(V(s*.1,-.25,1),o.reach).add(V(s*o.spread*.6,o.raise*.4,0));
  const fm=V(s*.05,.8,.45).lerp(V(s*.03,.12,1),o.reach).add(V(s*o.spread*.9,o.raise*.5,-o.raise*.2));
  const fdir=fm.clone().normalize();
  const tFold=V(s*.03,-.9,-.2),tOpen=fdir.clone().add(V(0,-.15,0));
  const tb=tFold.lerp(tOpen,1-o.fold);
  return segs([[3,cx.toArray(),.15],[4,fm.toArray(),.19],[2,tb.toArray(),.22]]).dirs;
}
function legDirs(s,hind,o){
  o=Object.assign({lift:0,swing:0,tuck:0,spread:0},o||{});
  const z=hind?-1:1,sw=o.swing;
  let cx=V(s*.7,-.6,.3*z),fm=V(s*(.75+o.spread),.35+o.lift*.5,(hind?-.55:.45)+sw),tb=V(s*.35,-.92+o.lift*.6,(hind?-.35:.25)+sw*.6),ts=V(s*.3,-.5+o.lift*.3,(hind?-.45:.35)+sw*.3);
  if(o.tuck){const k=o.tuck;fm.lerp(V(s*.3,-.15,-1.1),k);tb.lerp(V(s*.1,.25,-1),k);ts.lerp(V(0,.1,-1),k);cx.lerp(V(s*.4,-.6,-.5),k);}
  return segs([[1,cx.toArray(),.1],[4,fm.toArray(),hind?.27:.24],[3,tb.toArray(),hind?.34:.33],[1,ts.toArray(),hind?.3:.28]]).dirs;
}
function antDirs(s,o){
  o=Object.assign({wave:0,back:0},o||{});const d=[];
  for(let j=0;j<9;j++)d.push(V(s*(.25+.03*j+o.wave*.08*Math.sin(j*.7)),.9-.06*j-o.back*.06*j,.45+.02*j-o.back*.12*j).normalize());
  d.push(d[8].clone());return d;
}
function abdDirs(o){
  o=Object.assign({lift:0,curl:0},o||{});const d=[];
  for(let j=0;j<9;j++)d.push(V(0,-.22+.05*j+o.lift*.25+o.curl*j*.12,-1).normalize());
  d.push(d[8].clone());return d;
}
const LEG_R=[.045,.045,.042,.04,.038,.032,.026,.024,.02,.014];
const RAP_R=[.05,.05,.05,.046,.056,.062,.058,.046,.034,.022];
const ANT_R=[.022,.02,.018,.017,.016,.015,.014,.013,.012,.011];
const ABD_R=[.18,.25,.3,.33,.34,.32,.28,.22,.14,.06];
const MANTIS={
  key:'mantis',label:'Orchid mantis',limb:'Limb',seed:23,mottleFreq:3.1,exprBones:['eye','inf'],
  core:[{name:'root',parent:-1,pos:[0,0,0]},{name:'thorax',parent:0,pos:[0,1.25,0]},{name:'prothorax',parent:1,pos:PRO_O},{name:'head',parent:2,pos:[0,2.53,1.4]}],
  extra:[{name:'wing_fl',parent:1,pos:[.07,1.46,.38]},{name:'wing_fr',parent:1,pos:[-.07,1.46,.38]},{name:'wing_hl',parent:1,pos:[.06,1.43,.26]},{name:'wing_hr',parent:1,pos:[-.06,1.43,.26]}],
  chains:[
    {name:'Foreleg left',short:'FL',parent:2,pos:[.085,2.27,1.27],dirs:raptorDirs(1),lens:[.15,.15,.15,.19,.19,.19,.19,.22,.22],oral:[0,-.4,1],wave:0,kind:'raptor',side:1},
    {name:'Foreleg right',short:'FR',parent:2,pos:[-.085,2.27,1.27],dirs:raptorDirs(-1),lens:[.15,.15,.15,.19,.19,.19,.19,.22,.22],oral:[0,-.4,1],wave:0,kind:'raptor',side:-1},
    {name:'Mid leg left',short:'ML',parent:1,pos:[.1,1.2,.42],dirs:legDirs(1,0),lens:[.1,.24,.24,.24,.24,.33,.33,.33,.28],oral:[0,-1,0],wave:0,kind:'leg',side:1},
    {name:'Mid leg right',short:'MR',parent:1,pos:[-.1,1.2,.42],dirs:legDirs(-1,0),lens:[.1,.24,.24,.24,.24,.33,.33,.33,.28],oral:[0,-1,0],wave:0,kind:'leg',side:-1},
    {name:'Hind leg left',short:'HL',parent:1,pos:[.1,1.18,.08],dirs:legDirs(1,1),lens:[.1,.27,.27,.27,.27,.34,.34,.34,.3],oral:[0,-1,0],wave:0,kind:'leg',side:1,hind:1},
    {name:'Hind leg right',short:'HR',parent:1,pos:[-.1,1.18,.08],dirs:legDirs(-1,1),lens:[.1,.27,.27,.27,.27,.34,.34,.34,.3],oral:[0,-1,0],wave:0,kind:'leg',side:-1,hind:1},
    {name:'Antenna left',short:'AL',parent:3,pos:[.06,2.81,1.6],dirs:antDirs(1),lens:Array(9).fill(.2),oral:[0,0,-1],wave:.12,kind:'antenna',side:1},
    {name:'Antenna right',short:'AR',parent:3,pos:[-.06,2.81,1.6],dirs:antDirs(-1),lens:Array(9).fill(.2),oral:[0,0,-1],wave:.12,kind:'antenna',side:-1},
    {name:'Abdomen',short:'AB',parent:1,pos:[0,1.27,-.12],dirs:abdDirs(),lens:Array(9).fill(.24),oral:[0,-1,0],wave:.025,kind:'abdomen'}
  ],
  raptorDirs,legDirs,antDirs,abdDirs,
  cam:{pos:[6.4,3.4,6.2],target:[0,1.55,.2]},
  expr:{eye:['Body lift',.8],ex:['Head turn',0],ey:['Head tilt',0],inf:['Wings',0],cp:['Glow pulse',0]},
  palettes:{
    'Orchid pink':{base:'#fff6fb',tip:'#ff5cb4',tip2:'#b65cff',spot:'#ffc6e6',accent:'#ff2e93',eye:'#ff8cc8',glow:'#ff4fae'},
    'Blue orchid':{base:'#f2f7ff',tip:'#4f8dff',tip2:'#8a5cff',spot:'#9cc2ff',accent:'#2f6bff',eye:'#9fd0ff',glow:'#4f8dff'},
    'Garden green':{base:'#8fd13a',tip:'#c9ef5a',tip2:'#f2e45a',spot:'#5f9a26',accent:'#e9ff8a',eye:'#c8e86a',glow:'#5f9a2a'},
    'Spiny flower':{base:'#fbf6ef',tip:'#6fd8c8',tip2:'#ff6f9f',spot:'#e4a0b8',accent:'#e9417d',eye:'#7fe2d6',glow:'#e9618d'},
    'Dead leaf':{base:'#a8673a',tip:'#d39b5f',spot:'#5b3218',accent:'#e6c08a',eye:'#c99a5a',glow:'#6a3a18'}
  },
  palette:'Orchid pink',
  build(A){
    const {REG,rand,V}=A,parts=[],BODY=1,PRO=2,HEAD=3,X=A.sk.extraIdx;
    const rT=a=>s=>interpArr(a,s);
    // thorax
    parts.push({w:1.2,fn:n=>A.ellipsoid(n,{c:[0,1.29,.18],r:[.15,.16,.42],bones:()=>[[BODY,1]],g:.05})});
    // prothorax with the shield (supracoxal widening) near the front
    parts.push({w:2.0,fn:n=>{
      const o=V(...PRO_O),ex=V(1,0,0),ey=new THREE.Vector3().crossVectors(PRO_D,ex).normalize().negate();
      for(let i=0;i<n;){
        const s=rand(),rx=.1-.05*Math.sin(Math.PI*clamp(s/.75,0,1))+.06*smooth(.6,.82,s)*(1-smooth(.86,1,s)),ry=rx*.72;
        if(rand()*.16>rx)continue;
        const a=rand()*TAU,c=o.clone().addScaledVector(PRO_D,s*PRO_L);
        const p=c.addScaledVector(ex,Math.cos(a)*rx).addScaledVector(ey,Math.sin(a)*ry);
        const nn=ex.clone().multiplyScalar(Math.cos(a)/rx).addScaledVector(ey,Math.sin(a)/ry).normalize();
        const wb=1-smooth(.02,.16,s);A.emit(p,nn,[[PRO,1-wb],[BODY,wb]],REG.BODY,.12+.1*s,1);i++;
      }
    }});
    // head: face, conical compound eyes with pseudopupils, vertex, mouthparts
    const hc=HEADC;
    parts.push({w:.9,fn:n=>A.ellipsoid(n,{c:[hc.x,hc.y-.02,hc.z+.06],r:[.2,.2,.11],bones:()=>[[HEAD,1]],g:.04})});
    parts.push({w:.25,fn:n=>A.ellipsoid(n,{c:[hc.x,hc.y+.15,hc.z],r:[.12,.06,.07],bones:()=>[[HEAD,1]],g:.08})});
    parts.push({w:.25,fn:n=>A.ellipsoid(n,{c:[hc.x,hc.y-.2,hc.z+.08],r:[.07,.09,.06],bones:()=>[[HEAD,1]],g:.3})});
    [1,-1].forEach(sx=>{
      const look=V(sx*.45,.05,.9).normalize();
      parts.push({w:.9,fn:n=>A.ellipsoid(n,{c:[hc.x+sx*.25,hc.y+.1,hc.z+.02],r:[.14,.16,.14],bones:()=>[[HEAD,1]],region:REG.EYE,
        disp:(p,nn,ux,uy,uz)=>{const d=uy>0?.07*uy*uy*uy:0;const pu=ux*look.x+uy*look.y+uz*look.z>.94;return {d,region:pu?REG.PUPIL:REG.EYE};}})});
    });
    // forelegs, with spines on the inner edge of the femur and tibia
    [0,1].forEach(t=>{
      parts.push({w:1.0,fn:n=>A.tube(t,n,{r:rT(RAP_R),flat:1.45,grad:s=>.15+.6*s})});
      parts.push({w:.1,fn:n=>{
        const sp=[];for(let k=0;k<11;k++)sp.push({s:.36+k*.042,l:.03+.02*(k%2)});for(let k=0;k<6;k++)sp.push({s:.8+k*.03,l:.02});
        for(let i=0;i<n;i++){const S=sp[Math.floor(rand()*sp.length)],q=A.tubePt(t,S.s,Math.PI/2,{r:rT(RAP_R),flat:1.45});
          const d=q.n.clone().addScaledVector(q.f.along,-.45).normalize(),h=rand();
          A.emit(q.p.clone().addScaledVector(d,h*S.l),d,q.f.w,h>.5?REG.ACCENT:REG.LIMB,.7,.55);}
      }});
    });
    // walking legs, with petal lobes on the femurs
    [2,3,4,5].forEach(t=>{
      const hind=t>3;
      parts.push({w:1.05,fn:n=>A.tube(t,n,{r:rT(LEG_R),grad:s=>.2+.8*s})});
      parts.push({w:hind?.75:.6,fn:n=>{
        const W=hind?.21:.18,s0=.1,s1=.45;
        for(let i=0;i<n;i++){
          const a=rand(),v=Math.sqrt(rand()),s=lerp(s0,s1,a),f=A.at(t,s);
          let side=f.axis.clone();if(side.z>0)side.negate();
          const w=W*Math.pow(Math.sin(Math.PI*a),.7)*(1+.22*Math.sin(TAU*a));
          const r=interpArr(LEG_R,s);
          const p=f.p.clone().addScaledVector(side,r+v*w).addScaledVector(f.oral,-.01-.03*v*v);
          let nn=new THREE.Vector3().crossVectors(f.along,side).normalize();if(nn.y<0)nn.negate();if(rand()<.45)nn.negate();
          A.emit(p,nn,f.w,v>.86?REG.ACCENT:REG.LIMB,.35+.45*v,1);
        }
      }});
    });
    // antennae
    [6,7].forEach(t=>parts.push({w:.5,fn:n=>A.tube(t,n,{r:rT(ANT_R),grad:s=>.3+.72*s,size:.85})}));
    // abdomen, broad and segmented
    parts.push({w:3.2,fn:n=>A.tube(8,n,{r:rT(ABD_R),flat:.55,ring:s=>1+.06*Math.cos(TAU*s*9),grad:s=>.12+.86*s*s,
      region:(s,th)=>Math.sin(th)<-.2&&Math.cos(TAU*s*9)>.82?REG.ACCENT:REG.BODY})});
    // wings, folded over the abdomen: leathery forewings with veins, broad hindwings below them
    // wings folded over the abdomen like leaves or petals: a midrib, side veins running out to the edge
    const wing=(name,s,hinge,F,L,W,dy,mid,w)=>parts.push({w,fn:n=>{
      const b=X[name],H=V(...hinge),f=V(...F).normalize();
      let lt=new THREE.Vector3().crossVectors(f,Y).normalize();if(lt.x*s<0)lt.negate();
      const up=new THREE.Vector3().crossVectors(lt,f).normalize();const upN=up.y<0?up.negate():up;
      for(let i=0;i<n;i++){
        const u=rand(),v=lerp(-.22,1,rand());
        const wu=W*Math.pow(Math.sin(Math.PI*clamp(u*.96+.04,0,1)),.6)*(1-.15*u);
        const cup=-.12*Math.pow(v-mid,2)*wu/W;
        const p=H.clone().addScaledVector(f,u*L).addScaledVector(lt,v*wu).addScaledVector(upN,cup+dy);
        const side=((u*7.5-Math.abs(v-mid)*2.2)%1+1)%1;
        const vein=Math.abs(v-mid)<.028||(side<.07&&u>.08&&u<.93)||v>.955||v<-.19;
        A.emit(p,rand()<.6?upN:upN.clone().negate(),[[b,1]],vein?REG.ACCENT:REG.WING,.22+.78*u,vein?.75:1);
      }
    }});
    [1,-1].forEach(s=>{
      wing(s>0?'wing_hl':'wing_hr',s,[s*.06,1.43,.26],[s*.12,-.07,-1],1.75,.56,-.035,.4,1.4);
      wing(s>0?'wing_fl':'wing_fr',s,[s*.07,1.47,.38],[s*.09,-.06,-1],1.95,.5,.015,.38,2.3);
    });
    return parts;
  },
  setExpr(R,k,v){
    const b=R.bones;
    if(k==='eye'){b[2].quaternion.setFromAxisAngle(V(1,0,0),(.8-v)*.9);}
    else if(k==='look'){const [x,y,roll]=v;b[3].quaternion.setFromEuler(new THREE.Euler(-y*.5,x*.95,(roll||0)*.5,'YXZ'));}
    else if(k==='inf'){R.wingsRaw(v,0);}
  },
  wings(R,open,lift,flap){
    const b=R.bones,X=R.extra;flap=flap||0;
    [['wing_fl',1,1.45,.25],['wing_fr',-1,1.45,.25],['wing_hl',1,1.62,.15],['wing_hr',-1,1.62,.15]].forEach(([n,s,yaw,l],k)=>{
      const fl=flap*(k>1?1:.8),ly=lift+open*l+fl;
      const q=new THREE.Quaternion().setFromAxisAngle(V(0,0,1),s*ly).multiply(new THREE.Quaternion().setFromAxisAngle(V(0,1,0),-s*yaw*open));
      b[X[n]].quaternion.copy(q);
    });
  },
  poses:[
    {label:'Rest',fn:R=>R.restAll()},
    {label:'Strike',fn:R=>{R.chainDirs(0,raptorDirs(1,{reach:1,fold:0}));R.chainDirs(1,raptorDirs(-1,{reach:1,fold:0}));}},
    {label:'Threat',fn:R=>{R.expr('eye',1);R.wingsRaw(.75,1.1);R.chainDirs(0,raptorDirs(1,{raise:1,spread:.8,fold:.4}));R.chainDirs(1,raptorDirs(-1,{raise:1,spread:.8,fold:.4}));R.chainDirs(8,abdDirs({lift:.6,curl:.3}));}},
    {label:'Groom',fn:R=>{R.chainDirs(0,raptorDirs(1,{raise:.9,spread:-.25,fold:.85}));R.expr('look',[.25,.35,.5]);}},
    {label:'Fly',fn:R=>{R.expr('inf',1);[2,3,4,5].forEach(t=>R.chainDirs(t,legDirs(t%2?-1:1,t>3,{tuck:.8})));R.chainDirs(0,raptorDirs(1,{fold:1,raise:-.3}));R.chainDirs(1,raptorDirs(-1,{fold:1,raise:-.3}));}}
  ],
  anims:[
    {id:'man-peer',label:'Peer and sway',frames:240,step:3,pose(R,u){
      // the side to side rocking and the big head turns and tilts from the reference video
      const sw=Math.sin(u*TAU*2);
      R.root(.12*sw,0,0);
      const keys=[[0,0,0,0],[.12,.75,.1,.35],[.3,.75,-.2,-.25],[.45,-.15,.35,.45],[.6,-.7,0,-.3],[.78,-.7,.2,.2],[.9,0,0,0],[1,0,0,0]];
      let k=0;while(k<keys.length-2&&keys[k+1][0]<=u)k++;const a=keys[k],b=keys[k+1],t=smooth(0,1,(u-a[0])/(b[0]-a[0]));
      R.expr('look',[lerp(a[1],b[1],t),lerp(a[2],b[2],t),lerp(a[3],b[3],t)+.2*sw]);
      R.expr('eye',.8+.08*Math.sin(u*TAU*2+1));
      R.chainDirs(6,antDirs(1,{wave:Math.sin(u*TAU*6)}));R.chainDirs(7,antDirs(-1,{wave:Math.sin(u*TAU*6+1.3)}));
      R.chainDirs(8,abdDirs({lift:.06*Math.sin(u*TAU*4)}));}},
    {id:'man-walk',label:'Rocking walk',frames:240,step:2,pose(R,u){
      const ph=u*TAU*4,rock=Math.sin(ph*.5);
      R.root(.1*rock,.03*Math.abs(Math.sin(ph)),-1.4+u*2.8);
      [[2,0],[5,0],[3,Math.PI],[4,Math.PI]].forEach(([t,o])=>{const p=ph+o,sw=Math.sin(p),lift=Math.max(0,Math.cos(p));R.chainDirs(t,legDirs(t%2?-1:1,t>3,{swing:sw*.35,lift:lift*.55}));});
      R.expr('eye',.85+.05*rock);R.expr('look',[.25*Math.sin(u*TAU),0,.15*rock]);
      R.chainDirs(6,antDirs(1,{wave:Math.sin(ph)}));R.chainDirs(7,antDirs(-1,{wave:Math.cos(ph)}));}},
    {id:'man-threat',label:'Threat display',frames:180,step:2,pose(R,u){
      const up=smooth(.08,.25,u)*(1-smooth(.78,.95,u)),pulse=up*.08*Math.sin(u*TAU*5);
      R.expr('eye',.8+.2*up);R.wingsRaw(.75*up,1.1*up+pulse);
      R.chainDirs(0,raptorDirs(1,{raise:up,spread:.8*up,fold:1-.6*up}));R.chainDirs(1,raptorDirs(-1,{raise:up,spread:.8*up,fold:1-.6*up}));
      R.chainDirs(8,abdDirs({lift:.6*up,curl:.3*up}));R.expr('look',[0,-.1*up,0]);R.root(0,.08*up,0);}},
    {id:'man-strike',label:'Strike',frames:120,step:1,pose(R,u){
      // cocks, fires out in a few frames, snaps back clutching
      const c=smooth(.1,.4,u)*(1-smooth(.44,.47,u)),hit=smooth(.44,.47,u)*(1-smooth(.5,.62,u));
      const o={reach:hit,fold:1-hit,raise:.25*c-.1*hit};
      R.chainDirs(0,raptorDirs(1,o));R.chainDirs(1,raptorDirs(-1,o));
      R.expr('eye',.8+.15*c-.25*hit);R.expr('look',[0,.25*c+.1*hit,0]);R.root(0,0,.25*hit);
      R.chainDirs(6,antDirs(1,{back:hit}));R.chainDirs(7,antDirs(-1,{back:hit}));}},
    {id:'man-groom',label:'Groom the eyes',frames:180,step:2,pose(R,u){
      const w=Math.sin(u*TAU*3),lift=smooth(.05,.2,u)*(1-smooth(.85,.98,u));
      R.chainDirs(0,raptorDirs(1,{raise:.9*lift+.15*w*lift,spread:-.25*lift,fold:1-.15*lift}));
      R.expr('look',[.3*lift,.3*lift+.1*w*lift,.5*lift]);R.expr('eye',.85);}},
    {id:'man-fly',label:'Take off and fly',frames:120,step:1,pose(R,u){
      const open=smooth(.1,.25,u),beat=Math.sin(u*TAU*14)*open;
      R.wingsRaw(open,.1*open,.55*beat);
      [2,3,4,5].forEach(t=>R.chainDirs(t,legDirs(t%2?-1:1,t>3,{tuck:smooth(.2,.4,u)*.8})));
      R.root(0,1.6*smooth(.18,1,u)+.05*beat,.8*u);R.expr('eye',.9);}}
  ]
};

root.RigSpecies={NJ,REG,list:{mantis:MANTIS,octopus:OCTOPUS},buildSkeleton,buildParticles,colorize,hex,fbm,smooth,clamp};
})(typeof window!=='undefined'?window:globalThis);

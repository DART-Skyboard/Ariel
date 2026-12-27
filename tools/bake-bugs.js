/* Bakes the mantis's prey for the flying mantis (templates/mantis.js): a little green grasshopper and a five-horned
   rhinoceros beetle, written to templates/rig/grasshopper.bin and templates/rig/beetle.bin.
   Run:  node tools/bake-bugs.js [points per bug, default 3600]      (no packages needed)
   Same layout as rig/mantis.bin (see tools/bake-mantis.js), so the same shader poses them:
     header: 16 pivots x vec4 float32 (256 bytes); points: N x 16 bytes
       int16 x,y,z (/6000), int8 nx,ny,nz, uint8 part, region, grad, mottle, k (fraction along a limb), seed, size
   Model space: feet on y=0, head toward +z, in the mantis's units; each bug is about a third of the mantis's length.
   Parts: 0 thorax, 1 head (+ head horn), 2/3 antennae, 4/5 fore wings (tegmina / elytra), 6/7 hind wings,
          8/9 front legs, 10/11 mid legs, 12/13 hind legs, 14 abdomen.
   Regions: 0 body, 1 limb, 2 accent, 3 eye, 4 pupil, 5 membrane wing (translucent), 6 speck. */
const fs=require('fs'),path=require('path');
const NPTS=+(process.argv[2]||3600);
const TAU=Math.PI*2;
const REG={BODY:0,LIMB:1,ACCENT:2,EYE:3,PUPIL:4,WING:5,SPECK:6};
function rng(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function hash3(x,y,z){const h=Math.sin(x*127.1+y*311.7+z*74.7)*43758.5453;return h-Math.floor(h);}
function vnoise(x,y,z){
  const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fx=x-ix,fy=y-iy,fz=z-iz;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),w=fz*fz*(3-2*fz);let r=0;
  for(let k=0;k<8;k++){const dx=k&1,dy=k>>1&1,dz=k>>2&1;r+=hash3(ix+dx,iy+dy,iz+dz)*(dx?u:1-u)*(dy?v:1-v)*(dz?w:1-w);}
  return r;
}
function fbm(x,y,z){return vnoise(x,y,z)*.55+vnoise(x*2.13,y*2.13,z*2.13)*.3+vnoise(x*4.37,y*4.37,z*4.37)*.15;}
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>Math.hypot(a[0],a[1],a[2]),norm=a=>{const l=len(a)||1;return[a[0]/l,a[1]/l,a[2]/l];};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*t,smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};

function Builder(seed,mf){
  const rand=rng(seed),pts=[],jobs=[];
  const B={rand,pts,
    emit(p,n,part,reg,grad,k,size){pts.push({p,n:norm(n),part,reg,grad:clamp(grad,0,1),k:clamp(k||0,0,1),size:size||1,seed:rand(),mot:fbm(p[0]*mf+11.3,p[1]*mf+3.1,p[2]*mf+7.7)});},
    job(w,fn){jobs.push({w,fn});},
    run(N){const tot=jobs.reduce((a,j)=>a+j.w,0);jobs.forEach(j=>j.fn(Math.max(1,Math.round(N*j.w/tot))));return pts;},
    /* ellipsoid surface: o={c,r,part,reg,grad,keep,regf,size,disp} */
    ell(n,o){
      for(let i=0;i<n;){
        let ux,uy,uz,l;do{ux=rand()*2-1;uy=rand()*2-1;uz=rand()*2-1;l=ux*ux+uy*uy+uz*uz;}while(l>1||l<1e-4);
        l=Math.sqrt(l);ux/=l;uy/=l;uz/=l;
        if(o.keep&&!o.keep(ux,uy,uz))continue;
        let p=[o.c[0]+ux*o.r[0],o.c[1]+uy*o.r[1],o.c[2]+uz*o.r[2]];
        const nn=norm([ux/o.r[0],uy/o.r[1],uz/o.r[2]]);
        if(o.disp)p=add(p,mul(nn,o.disp(ux,uy,uz,p)));
        const reg=o.regf?o.regf(ux,uy,uz,p):(o.reg||0);
        B.emit(p,nn,o.part,reg,typeof o.grad==='function'?o.grad(ux,uy,uz,p):(o.grad||0),o.k||0,typeof o.size==='function'?o.size(ux,uy,uz):(o.size||1));i++;
      }
    },
    /* tube along a polyline: o={poly,r(s),part,reg|regf(s,th),grad(s,th),size,flat} ; k = s */
    tube(n,o){
      const P=o.poly,cum=[0];for(let i=1;i<P.length;i++)cum.push(cum[i-1]+len(sub(P[i],P[i-1])));const L=cum[cum.length-1];
      let rmax=0;for(let k=0;k<=40;k++)rmax=Math.max(rmax,o.r(k/40));
      for(let i=0;i<n;){
        const s=rand();if(rand()*rmax>o.r(s))continue;
        const d=s*L;let j=0;while(j<P.length-2&&cum[j+1]<d)j++;
        const a=clamp((d-cum[j])/(cum[j+1]-cum[j]),0,1),c=add(P[j],mul(sub(P[j+1],P[j]),a));
        // smooth tangent: blend neighbouring segment directions near the joints
        let T=norm(sub(P[j+1],P[j]));
        if(a>.7&&j<P.length-2)T=norm(add(mul(T,1-(a-.7)/.6),mul(norm(sub(P[j+2],P[j+1])),(a-.7)/.6)));
        if(a<.3&&j>0)T=norm(add(mul(T,.5+a/.6),mul(norm(sub(P[j],P[j-1])),.5-a/.6)));
        const up=Math.abs(T[1])>.9?[1,0,0]:[0,1,0];
        const A=norm(cross(T,up)),Bv=norm(cross(A,T));
        const th=rand()*TAU,r=o.r(s),fl=o.flat||1;
        const dir=add(mul(A,Math.cos(th)),mul(Bv,Math.sin(th)*fl));
        const p=add(c,mul(dir,r));const nn=add(mul(A,Math.cos(th)),mul(Bv,Math.sin(th)/fl));
        B.emit(p,nn,o.part,o.regf?o.regf(s,th):(o.reg==null?REG.LIMB:o.reg),o.grad?o.grad(s,th):s,s,o.size||1);i++;
      }
    },
    /* a flat leaf / wing: hinge H, along F, across A (made perpendicular to F); width w(u) */
    strip(n,o){
      const F=norm(o.F);let A=norm(o.A);A=norm(sub(A,mul(F,dot(A,F))));let N=norm(cross(F,A));if(N[1]<0)N=mul(N,-1);
      for(let i=0;i<n;i++){
        const u=rand(),v=lerp(o.v0==null?-.15:o.v0,1,rand()),w=o.w(u);
        const cup=(o.cup||0)*(v*v)*w;
        const p=add(add(add(o.H,mul(F,u*o.L)),mul(A,v*w)),mul(N,-cup));
        B.emit(p,rand()<.6?N:mul(N,-1),o.part,o.regf?o.regf(u,v):o.reg,o.grad?o.grad(u,v):u,0,o.size?o.size(u,v):1);
      }
    }
  };
  return B;
}

function write(name,pts,piv){
  const buf=Buffer.alloc(256+pts.length*16),pv=new Float32Array(64);
  piv.forEach((p,i)=>{if(p){pv[i*4]=p[0];pv[i*4+1]=p[1];pv[i*4+2]=p[2];}});
  Buffer.from(pv.buffer).copy(buf,0);
  const q=v=>Math.max(-32767,Math.min(32767,Math.round(v*6000)));
  let mn=[9,9,9],mx=[-9,-9,-9];
  pts.forEach((t,i)=>{const o=256+i*16;
    for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],t.p[k]);mx[k]=Math.max(mx[k],t.p[k]);}
    buf.writeInt16LE(q(t.p[0]),o);buf.writeInt16LE(q(t.p[1]),o+2);buf.writeInt16LE(q(t.p[2]),o+4);
    buf.writeInt8(Math.round(t.n[0]*127),o+6);buf.writeInt8(Math.round(t.n[1]*127),o+7);buf.writeInt8(Math.round(t.n[2]*127),o+8);
    buf.writeUInt8(t.part,o+9);buf.writeUInt8(t.reg,o+10);buf.writeUInt8(Math.round(t.grad*255),o+11);
    buf.writeUInt8(Math.round(clamp(t.mot,0,1)*255),o+12);buf.writeUInt8(Math.round(t.k*255),o+13);
    buf.writeUInt8(Math.round(t.seed*255),o+14);buf.writeUInt8(Math.round(Math.min(2.5,t.size)*100),o+15);});
  const out=path.join(__dirname,'..','templates','rig',name+'.bin');fs.writeFileSync(out,buf);
  console.log('wrote',out,buf.length,'bytes,',pts.length,'points; bounds',mn.map(v=>v.toFixed(2)).join(','),'..',mx.map(v=>v.toFixed(2)).join(','));
}

/* ================================================================ GRASSHOPPER */
/* A bright green meadow grasshopper: a blunt slanted head with big striped eyes, a saddle pronotum with a pale side
   stripe, long tegmina past the tip of the abdomen, translucent hind wings folded under them, slim front and mid
   legs and the big jumping hind legs with herringbone femurs and spiny tibiae. */
function grasshopper(N){
  const G=Builder(97,7.5),piv=[];
  piv[0]=[0,.3,.15];piv[1]=[0,.36,.36];piv[14]=[0,.29,.08];
  // head and face
  G.job(1.1,n=>G.ell(n,{c:[0,.37,.42],r:[.082,.112,.088],part:1,grad:(x,y)=>.25+.2*(1-y),regf:(x,y,z)=>y>.35&&y<.5&&Math.abs(x)>.5?REG.ACCENT:REG.BODY}));
  G.job(.45,n=>G.ell(n,{c:[0,.27,.47],r:[.062,.07,.055],part:1,grad:.5}));
  [1,-1].forEach(s=>G.job(.45,n=>G.ell(n,{c:[s*.066,.43,.45],r:[.034,.048,.04],part:1,
    regf:(x,y,z)=>{const o=x*s*.8+z*.55;return o>.8&&Math.abs(y)<.25?REG.PUPIL:REG.EYE;}})));
  // pronotum (saddle) and thorax
  G.job(1.5,n=>G.ell(n,{c:[0,.355,.245],r:[.1,.1,.13],part:0,grad:(x,y)=>.3+.25*(1-y),
    regf:(x,y)=>y>.05&&y<.22&&Math.abs(x)>.7?REG.ACCENT:REG.BODY}));
  G.job(.9,n=>G.ell(n,{c:[0,.25,.13],r:[.08,.08,.13],part:0,grad:.6}));
  // abdomen, segmented, paler underneath
  G.job(2.0,n=>G.tube(n,{poly:[[0,.29,.1],[0,.28,-.12],[0,.25,-.36],[0,.2,-.58]],part:14,
    r:s=>(.082-.045*s*s)*(1+.07*Math.cos(TAU*s*8)),flat:1.05,grad:(s,th)=>Math.sin(th)<-.3?.85:.3+.3*s,
    regf:(s,th)=>Math.sin(th)>.2&&Math.cos(TAU*s*8)>.85?REG.ACCENT:REG.BODY}));
  // tegmina: long narrow leathery fore wings draped over the sides of the abdomen
  [1,-1].forEach((s,i)=>{piv[4+i]=[s*.035,.43,.17];
    G.job(1.7,n=>G.strip(n,{H:[s*.035,.43,.17],F:[s*.03,-.15,-1],A:[s*.45,-.9,0],L:.92,w:u=>.085*Math.pow(Math.sin(Math.PI*clamp(u*.92+.08,0,1)),.5),
      part:4+i,v0:-.1,cup:.3,regf:(u,v)=>{const vein=Math.abs(v-.35)<.05||(((u*9-v*1.5)%1+1)%1<.08&&u>.1)||v>.93;return vein?REG.ACCENT:REG.BODY;},grad:(u,v)=>.35+.6*u}));
  });
  // hind wings, folded under the tegmina (translucent)
  [1,-1].forEach((s,i)=>{piv[6+i]=[s*.03,.41,.13];
    G.job(.9,n=>G.strip(n,{H:[s*.03,.41,.13],F:[s*.02,-.14,-1],A:[s*.95,-.12,0],L:.84,w:u=>.14*Math.pow(Math.sin(Math.PI*clamp(u*.9+.1,0,1)),.6),
      part:6+i,v0:0,regf:(u,v)=>(((v*7)%1)<.1)?REG.ACCENT:REG.WING,grad:(u,v)=>.2+.8*u,size:()=>.85}));
  });
  // legs (fraction along the leg = k, so leg poses bend the far end more)
  const legs=[
    [[.05,.23,.3],[.1,.17,.37],[.115,.05,.4],[.125,0,.47]],
    [[.06,.22,.17],[.13,.17,.2],[.155,.05,.15],[.17,0,.1]],
  ];
  legs.forEach((P,li)=>[1,-1].forEach((s,i)=>{const poly=P.map(p=>[s*p[0],p[1],p[2]]);piv[8+li*2+i]=poly[0];
    G.job(.5,n=>G.tube(n,{poly,part:8+li*2+i,r:t=>.019-.009*t,grad:t=>.35+.5*t,
      regf:t=>t>.93?REG.ACCENT:REG.LIMB}));}));
  // jumping legs: big femur up and back to the knee, thin spiny tibia down and forward, tarsus on the ground
  [1,-1].forEach((s,i)=>{
    const poly=[[s*.07,.25,.06],[s*.11,.36,-.12],[s*.125,.45,-.34],[s*.14,.24,-.22],[s*.15,.04,-.08],[s*.155,0,.0]];piv[12+i]=poly[0];
    const femur=t=>t<.47;
    G.job(2.1,n=>G.tube(n,{poly,part:12+i,r:t=>femur(t)?.058*(1-.65*Math.pow(t/.47,1.3))+.012:.0125-.004*(t-.47)/.53,flat:1.25,
      grad:t=>femur(t)?.3+.4*t:.75,regf:(t,th)=>{
        if(femur(t)){const hb=((t*30+Math.abs(Math.sin(th))*1.6)%1+1)%1;return hb<.24&&Math.cos(th)*s>-.35?REG.ACCENT:REG.LIMB;}
        return REG.SPECK;}}));
    // tibial spines
    G.job(.18,n=>{for(let k=0;k<n;k++){const u=G.rand(),t=.5+.4*u,a=[s*.14,.24,-.22],b=[s*.15,.04,-.08],c=add(a,mul(sub(b,a),(t-.5)/.4*.95));
      const h=G.rand()*.03;G.emit(add(c,[s*.004,-h*.35,-h]),[s*.3,-.2,-1],12+i,REG.ACCENT,.9,t,.6);}});
  });
  // antennae, a bit shorter than the body
  [1,-1].forEach((s,i)=>{const poly=[[s*.03,.46,.49],[s*.06,.54,.6],[s*.1,.6,.74],[s*.15,.63,.88]];piv[2+i]=poly[0];
    G.job(.32,n=>G.tube(n,{poly,part:2+i,r:t=>.0085-.003*t,grad:t=>.3+.7*t,size:.75}));});
  piv[15]=[0,.26,.5];
  write('grasshopper',G.run(N),piv);
}

/* ================================================================ RHINOCEROS BEETLE */
/* Five-horned rhinoceros beetle (Eupatorus gracilicornis): a glossy black-brown head and pronotum, a long head horn
   curving up and back, two long and two short horns on the pronotum, orange-tan elytra (which lift when it flies),
   amber membranous hind wings folded beneath them, and stout toothed legs. */
function beetle(N){
  const G=Builder(53,9),piv=[];
  piv[0]=[0,.3,.15];piv[1]=[0,.24,.31];piv[14]=[0,.24,.04];
  // pronotum, broad and domed, with horns
  G.job(2.1,n=>G.ell(n,{c:[0,.31,.17],r:[.2,.15,.15],part:0,grad:(x,y)=>.15+.25*y,keep:(x,y,z)=>!(z<-.6&&y>.2),
    regf:(x,y,z)=>{const v=vnoise(x*9+4,y*9,z*9);return v>.83?REG.SPECK:REG.BODY;}}));
  const horn=(poly,part,r0,n)=>G.job(n,m=>G.tube(m,{poly,part,r:t=>r0*(1-.78*t)+.004,grad:t=>.15+.85*t,reg:REG.BODY,size:.9}));
  [1,-1].forEach(s=>{
    horn([[s*.13,.4,.2],[s*.17,.5,.3],[s*.195,.59,.42],[s*.19,.64,.53]],0,.032,.42);
    horn([[s*.045,.44,.21],[s*.052,.51,.28],[s*.055,.55,.34]],0,.022,.14);
  });
  // head and the big head horn (on the head, so it nods with it)
  G.job(.7,n=>G.ell(n,{c:[0,.23,.34],r:[.09,.07,.08],part:1,grad:.15}));
  horn([[0,.25,.38],[0,.31,.49],[0,.42,.59],[0,.57,.64],[0,.71,.62],[0,.8,.55]],1,.042,.75);
  [1,-1].forEach(s=>G.job(.12,n=>G.ell(n,{c:[s*.075,.24,.37],r:[.026,.03,.028],part:1,reg:REG.EYE})));
  // short antennae with a fanned club
  [1,-1].forEach((s,i)=>{const poly=[[s*.07,.21,.41],[s*.1,.2,.46],[s*.13,.21,.49]];piv[2+i]=poly[0];
    G.job(.1,n=>G.tube(n,{poly,part:2+i,r:t=>.006+.016*smooth(.6,1,t),grad:t=>.4+.6*t,size:.8}));});
  // abdomen underneath
  G.job(1.4,n=>G.ell(n,{c:[0,.2,-.2],r:[.18,.1,.3],part:14,keep:(x,y)=>y<.35,grad:.35,
    regf:(x,y,z)=>Math.cos(z*20)>.8?REG.ACCENT:REG.BODY}));
  // elytra: two shells, domed over the back and down the sides, rounded behind
  [1,-1].forEach((s,i)=>{const H=[s*.01,.43,.05];piv[4+i]=H;
    G.job(3.4,n=>{for(let k=0;k<n;k++){
      const u=G.rand(),v=G.rand(),z=.06-u*.6,W=.2*(1-.5*Math.pow(u,2.4))*Math.pow(Math.min(1,(u+.03)/.1),.3),Hh=.27*(1-.45*Math.pow(u,2.2));
      const phi=v*1.72,p=[s*(.006+W*Math.sin(phi)),.165+Hh*Math.cos(phi),z-.03*Math.sin(phi)*u];
      const nn=norm([s*Math.sin(phi)/Math.max(.05,W),Math.cos(phi)/Hh,-.4*Math.pow(u,3)]);
      const edge=v>.95||(v<.03);
      G.emit(p,nn,4+i,edge?REG.ACCENT:REG.BODY,.15+.75*u,0,1);}});
  });
  // amber hind wings, folded under the elytra; they swing out to fly
  [1,-1].forEach((s,i)=>{piv[6+i]=[s*.03,.37,.02];
    G.job(1.2,n=>G.strip(n,{H:[s*.03,.37,.02],F:[s*.05,-.05,-1],A:[s,.05,0],L:.64,w:u=>.19*Math.pow(Math.sin(Math.PI*clamp(u*.88+.12,0,1)),.55),
      part:6+i,v0:0,cup:.15,regf:(u,v)=>(Math.abs(v-.28)<.04||((u*6+v*2)%1)<.07||v>.95)?REG.ACCENT:REG.WING,grad:u=>.2+.8*u,size:()=>.9}));
  });
  // legs: stout, toothed tibiae
  const legs=[
    [[.11,.19,.25],[.2,.18,.33],[.25,.06,.43],[.29,0,.5]],
    [[.13,.17,.05],[.25,.16,.05],[.3,.04,-.02],[.34,0,-.09]],
    [[.13,.16,-.09],[.24,.15,-.18],[.29,.04,-.3],[.32,0,-.39]],
  ];
  legs.forEach((P,li)=>[1,-1].forEach((s,i)=>{const poly=P.map(p=>[s*p[0],p[1],p[2]]);piv[8+li*2+i]=poly[0];
    G.job(.75,n=>G.tube(n,{poly,part:8+li*2+i,r:t=>.026-.013*t,flat:1.3,grad:t=>.2+.7*t,
      regf:(t,th)=>t>.4&&t<.8&&Math.sin(th*3+t*40)>.92?REG.ACCENT:t>.85?REG.SPECK:REG.LIMB}));}));
  piv[15]=[0,.2,.4];
  write('beetle',G.run(N),piv);
}

grasshopper(NPTS);
beetle(NPTS);

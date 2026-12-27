/* Bakes the orchid mantis from templates/rig/species.js into templates/rig/mantis.bin for the flying mantis
   (templates/mantis.js).  Run:  node tools/bake-mantis.js   (needs the three@0.132 package)
   Layout (little endian):
     header: 16 pivots x vec4 float32 (256 bytes), one per body part, in the baked model space
     points: N x 16 bytes: int16 x,y,z (units / 6000), int8 nx,ny,nz, uint8 part, uint8 region, uint8 grad,
             uint8 mottle, uint8 k (fraction along the limb), uint8 seed, uint8 size  (16 bytes, no padding)
   Model space: feet centred on the origin, floor at y=0, head toward +z.
   Parts: 0 body, 1 head, 2/3 antenna L/R, 4..7 wings FL FR HL HR, 8/9 forelegs, 10/11 mid legs, 12/13 hind legs, 14 abdomen,
          15 mouthparts (the mouth and a pair of mandibles added here; they open and close when it chews) */
global.THREE=require('three');
require('../templates/rig/species.js');
const S=globalThis.RigSpecies,fs=require('fs'),path=require('path');
const N=+(process.argv[2]||14000);
const sp=S.list.mantis,sk=S.buildSkeleton(sp),cl=S.buildParticles(sp,sk,N,sp.seed);
const NJ=S.NJ,X=sk.extraIdx;
const chainPart=[8,9,10,11,12,13,2,3,14];
function partOf(b){
  if(b===3)return 1;if(b<4)return 0;
  if(b===X.wing_fl)return 4;if(b===X.wing_fr)return 5;if(b===X.wing_hl)return 6;if(b===X.wing_hr)return 7;
  return chainPart[Math.floor((b-4)/NJ)];
}
let minY=1e9;for(let i=0;i<N;i++)minY=Math.min(minY,cl.Y[i]);
const feet=[2,3,4,5].map(t=>sk.chains[t].P[NJ-1]);const cz=feet.reduce((a,p)=>a+p.z,0)/4;
const O=[0,minY,cz];
const piv=new Float32Array(64);
const setP=(k,v)=>{piv[k*4]=v.x-O[0];piv[k*4+1]=v.y-O[1];piv[k*4+2]=v.z-O[2];};
setP(0,sk.corePos[1]);setP(1,sk.corePos[3]);setP(2,sk.chains[6].P[0]);setP(3,sk.chains[7].P[0]);
['wing_fl','wing_fr','wing_hl','wing_hr'].forEach((n,i)=>{const e=sp.extra.find(x=>x.name===n);setP(4+i,new THREE.Vector3(...e.pos));});
[0,1,2,3,4,5].forEach(t=>setP(8+t,sk.chains[t].P[0]));setP(14,sk.chains[8].P[0]);
// mouthparts: the points of the lower face, plus two small hooked mandibles (pivot 15 is the middle of the mouth)
const MC=[0,2.43,1.6];setP(15,new THREE.Vector3(...MC));
const MAND=[];{let a=91;const r=()=>(a=(a*16807)%2147483647)/2147483647;
  [1,-1].forEach(s=>{for(let i=0;i<110;i++){const u=r(),th=r()*Math.PI*2,rr=.016*(1-.6*u);
    const c=[s*(.045-.04*u*u),2.4-.05*u,1.62+.06*u-.03*u*u];
    MAND.push({p:[c[0]+Math.cos(th)*rr,c[1]+Math.sin(th)*rr,c[2]],n:[Math.cos(th)*s,Math.sin(th),.3],g:.55+.4*u,seed:r()});}});}
const NT=N+MAND.length;
const buf=Buffer.alloc(256+NT*16);Buffer.from(piv.buffer).copy(buf,0);
const q=v=>Math.max(-32767,Math.min(32767,Math.round(v*6000)));
// points go out in a seeded shuffled order, so when a slow device draws only the first part of the buffer it thins
// the whole mantis evenly instead of dropping the wings
const ORD=[...Array(NT).keys()];{let a=7;const r=()=>(a=(a*48271)%2147483647)/2147483647;for(let i=NT-1;i>0;i--){const j=Math.floor(r()*(i+1));[ORD[i],ORD[j]]=[ORD[j],ORD[i]];}}
for(let i=0;i<N;i++){
  let bb=0,bw=-1;for(let k=0;k<4;k++)if(cl.BW[i*4+k]>bw){bw=cl.BW[i*4+k];bb=cl.BI[i*4+k];}
  let part=partOf(bb);
  if(part===1){const dx=cl.X[i]/.08,dy=(cl.Y[i]-2.45)/.1,dz=(cl.Z[i]-1.58)/.07;if(dx*dx+dy*dy+dz*dz<1.25)part=15;}
  let kk=0;if(bb>=4&&bb<4+9*NJ){const t=Math.floor((bb-4)/NJ);let s=0,ws=0;for(let k=0;k<4;k++){const b=cl.BI[i*4+k],w=cl.BW[i*4+k];if(b>=4+t*NJ&&b<4+(t+1)*NJ){s+=w*((b-4-t*NJ)/(NJ-1));ws+=w;}}kk=ws?s/ws:0;}
  const o=256+ORD[i]*16;
  buf.writeInt16LE(q(cl.X[i]-O[0]),o);buf.writeInt16LE(q(cl.Y[i]-O[1]),o+2);buf.writeInt16LE(q(cl.Z[i]-O[2]),o+4);
  buf.writeInt8(Math.round(cl.NX[i]*127),o+6);buf.writeInt8(Math.round(cl.NY[i]*127),o+7);buf.writeInt8(Math.round(cl.NZ[i]*127),o+8);
  buf.writeUInt8(part,o+9);buf.writeUInt8(cl.REG[i],o+10);buf.writeUInt8(Math.round(cl.GRAD[i]*255),o+11);
  buf.writeUInt8(Math.round(Math.max(0,Math.min(1,cl.MOT[i]))*255),o+12);buf.writeUInt8(Math.round(kk*255),o+13);
  buf.writeUInt8(Math.round(cl.SEED[i]*255),o+14);buf.writeUInt8(Math.round(Math.min(2.5,cl.SIZE[i])*100),o+15);
}
MAND.forEach((m,j)=>{const o=256+ORD[N+j]*16;
  buf.writeInt16LE(q(m.p[0]-O[0]),o);buf.writeInt16LE(q(m.p[1]-O[1]),o+2);buf.writeInt16LE(q(m.p[2]-O[2]),o+4);
  const l=Math.hypot(...m.n);m.n.forEach((v,k)=>buf.writeInt8(Math.round(v/l*127),o+6+k));
  buf.writeUInt8(15,o+9);buf.writeUInt8(2,o+10);buf.writeUInt8(Math.round(m.g*255),o+11);buf.writeUInt8(128,o+12);buf.writeUInt8(255,o+13);
  buf.writeUInt8(Math.round(m.seed*255),o+14);buf.writeUInt8(70,o+15);});
const out=path.join(__dirname,'..','templates','rig','mantis.bin');fs.writeFileSync(out,buf);
console.log('wrote',out,buf.length,'bytes,',NT,'points; origin',O.map(v=>v.toFixed(3)).join(','));

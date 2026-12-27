/* The Radical Deepscale mantis, for any page.
     <script src="https://radicaldeepscale.com/mantis.js" defer></script>
   A volumetric particle mantis in deep blues and greens that perches on the top edges of things on the page, peers
   about, follows your pointer with its head, then hops to a nearby element or flies to a farther one. While it is
   perched, tap or hover it for a visit card: Mantis Nav or Reflex Rig. It never blocks the page: it only takes taps
   while perched, and the card closes when you tap elsewhere.
   Prey: little green grasshoppers and five-horned rhinoceros beetles (at most three at a time, each one coloured a
   little differently) fly or hop in, perch on the page and leave again. Now and then, when it is hungry, the mantis
   stalks one, strikes, holds it in its forelegs and eats it, and the bug crumbles into a puff of dust. Sometimes it
   misses, sometimes it lets one go.
   Optional attributes on the script tag:
     data-wait="#selector"   stay away while that element is showing (a consent dialog, say)
     data-colors="meadow"    meadow (default: blues and greens), orchid, blue or green
     data-prey="off"         no bugs
   URL flags: ?mantisdebug (readout), ?mantishunt (bugs come at once and the mantis hunts quickly, never misses).
   Models: templates/rig/mantis.bin (tools/bake-mantis.js), rig/grasshopper.bin and rig/beetle.bin (tools/bake-bugs.js). */
(function(){
'use strict';
if(window.__rdMantis)return;window.__rdMantis=true;
var me=document.currentScript,SRC=new URL(me&&me.src||'https://radicaldeepscale.com/mantis.js',location.href);
var SITE=/radicaldeepscale\.com$/.test(location.hostname)?'':'https://radicaldeepscale.com';
var WAIT=me&&me.dataset.wait,PAL=(me&&me.dataset.colors)||'meadow',PREY=!(me&&me.dataset.prey==='off');
if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
var Q=location.search+location.hash,DBG=/mantisdebug/.test(Q),HUNT=/mantishunt/.test(Q),SURE=HUNT&&!/mantishunt=2/.test(Q),BIG=/mantisbig/.test(Q)?3:1,dbg=null;
try{if(sessionStorage.getItem('rdMantisHidden')==='1'&&!DBG&&!HUNT)return;}catch(e){}
var small=innerWidth<=820;
var R=Math.random;

/* ---------- visit card ---------- */
var css=`
#rd-mantis{position:fixed;left:0;top:0;width:0;height:0;z-index:91;pointer-events:none}
#rd-mantis .f{position:absolute;left:0;top:0;will-change:transform}
#rd-mantis canvas{position:fixed;left:0;top:0;display:block;pointer-events:none}
#rd-mantis .hit{position:absolute;border-radius:40%;pointer-events:none;cursor:pointer;background:none;border:0;padding:0;margin:0;min-width:0;box-shadow:none}
#rd-mantis .hit.on{pointer-events:auto}
#rd-mantis .hit:focus-visible{outline:3px solid #6fd8ff;outline-offset:2px}
#rd-mantis .card{position:absolute;width:212px;box-sizing:border-box;padding:12px 12px 10px;border-radius:16px;border:1px solid rgba(150,225,255,.38);
  background:linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.03) 60%),rgba(8,16,34,.82);-webkit-backdrop-filter:blur(14px) saturate(1.3);backdrop-filter:blur(14px) saturate(1.3);
  box-shadow:0 14px 40px rgba(0,0,0,.45);color:#fff;font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;text-align:left;
  opacity:0;visibility:hidden;transform:translateY(6px) scale(.97);transition:opacity .2s,transform .2s,visibility 0s .2s;pointer-events:none}
#rd-mantis .card.on{opacity:1;visibility:visible;transform:none;transition:opacity .2s,transform .2s;pointer-events:auto}
#rd-mantis .card p{padding:0;text-transform:none;margin:0 26px 9px 2px;color:rgba(255,255,255,.82);font-size:13px}
#rd-mantis .card a{display:flex;flex-direction:column;gap:1px;margin:6px 0 0;box-shadow:none;text-transform:none;padding:9px 11px;border-radius:11px;text-decoration:none;color:#fff;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12)}
#rd-mantis .card a b{font-weight:650;font-size:14px}
#rd-mantis .card a span{font-size:12px;color:rgba(255,255,255,.66)}
#rd-mantis .card a.nav{background:linear-gradient(135deg,rgba(90,160,255,.32),rgba(90,160,255,.08))}
#rd-mantis .card a.rig{background:linear-gradient(135deg,rgba(80,230,150,.3),rgba(80,230,150,.08))}
#rd-mantis .card a:hover{border-color:rgba(255,255,255,.4)}
#rd-mantis .card a:focus-visible,#rd-mantis .card button:focus-visible{outline:2px solid #fff;outline-offset:2px}
#rd-mantis .card button{position:absolute;right:6px;top:5px;width:30px;height:30px;min-width:0;margin:0;border:0;border-radius:50%;background:none;box-shadow:none;color:rgba(255,255,255,.75);font:400 20px/1 system-ui,sans-serif;text-transform:none;cursor:pointer;padding:0}
#rd-mantis .card button:hover{color:#fff;background:rgba(255,255,255,.1)}
#rd-mantis .card .hide{display:block;margin:8px 2px 0;font-size:12px;color:rgba(255,255,255,.55);cursor:pointer;text-decoration:underline}
#rd-mantis-dbg{position:fixed;left:6px;bottom:6px;z-index:2147483647;max-width:94vw;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.78);color:#9f9;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;pointer-events:none}`;
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

/* ---------- drawing ---------- */
/* One full-window canvas and one WebGL context for the mantis and all its prey. Each creature is drawn in its own
   S x S viewport placed at its feet, so every model uses the same projection. */
var VS=`#version 300 es
precision highp float;
layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aI;layout(location=3) in vec4 aJ;layout(location=4) in vec3 aC;
uniform vec3 uPiv[16];uniform mat3 uHead;uniform mat3 uWing[4];uniform float uLeg[6];uniform float uAbd;uniform vec2 uAnt;
uniform mat3 uR;uniform float uS,uPx,uT,uFast,uChew,uDust,uEat,uWingA,uOnly,uIri,uGloss;uniform vec3 uTint,uPat,uBack,uIr1,uIr2;
out vec3 vC;out float vA;
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}
vec3 hue(vec3 c,float h){vec3 k=vec3(.57735);float ch=cos(h);return c*ch+cross(k,c)*sin(h)+k*dot(k,c)*(1.-ch);}
void main(){
  int part=int(aI.x+.5),reg=int(aI.y+.5);float k=aJ.x;vec3 p0=aP/6000.,p=p0,n=aN;
  if((uOnly>-.5&&abs(float(part)-uOnly)>.5)||p0.z>uEat){gl_Position=vec4(0.,0.,-2.,1.);gl_PointSize=0.;vC=vec3(0.);vA=0.;return;}
  if(part>=4&&part<=7){mat3 m=uWing[part-4];vec3 o=uPiv[part];p=m*(p-o)+o;n=m*n;}
  else if(part>=8&&part<=13){mat3 m=rx(uLeg[part-8]*(.55+.45*k));vec3 o=uPiv[part];p=m*(p-o)+o;n=m*n;}
  else if(part==14){mat3 m=rx(-uAbd*k);vec3 o=uPiv[14];p=m*(p-o)+o;n=m*n;}
  else if(part==15){vec3 o=uPiv[15];mat3 m=ry((p.x>o.x?1.:-1.)*uChew*.7);p=m*(p-o)+o;p.y-=uChew*.02;n=m*n;}
  if(part==2||part==3){p.x+=uAnt.x*k*k*(part==2?1.:-1.);p.y+=uAnt.y*k*k;}
  if(part>=1&&part<=3||part==15){vec3 o=uPiv[1];p=uHead*(p-o)+o;n=uHead*n;}
  p=uR*(p*uS);n=normalize(uR*n);
  vec3 col=aC;
  if(uTint.x!=0.||uTint.y!=1.){col=hue(col,uTint.x);col=max(vec3(0.),mix(vec3(dot(col,vec3(.3,.59,.11))),col,uTint.y));}
  col*=uTint.z;
  if(uPat.x>0.&&reg<3){float sp=smoothstep(.7,.8,fract(aI.w/255.*uPat.y+uPat.z));col=mix(col,col*.3,sp*uPat.x);}
  vec3 L=normalize(vec3(-.45,.62,.64));
  float nl=dot(n,L),wrap=max(0.,(nl+.5)/1.5),rim=pow(1.-abs(n.z),2.2);
  float tw=1.+.25*sin(uT*(1.6+2.5*aJ.y)+aJ.y*60.);
  vec3 c=col*(.32+.92*wrap)+col*rim*.45+vec3(pow(max(0.,dot(n,normalize(L+vec3(0.,0.,1.)))),24.)*.35*uGloss)+uBack*max(0.,-nl)*.12;
  c+=uIri*rim*mix(uIr1,uIr2,.5+.5*sin(n.x*3.+n.y*2.+uT*.4));
  c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.12);
  float wing=(part>=4&&part<=7)?1.:0.;
  vC=c*tw;vA=mix(.2,1.,smoothstep(-.35,.15,n.z))*(1.-.4*wing*uFast);
  if(reg==5)vA*=uWingA;
  float ps=1.;
  if(uDust>0.){
    float sd=aJ.y;vec3 rnd=vec3(fract(sd*91.7+p0.x*13.)-.5,fract(sd*37.3+p0.y*7.)-.5,fract(sd*13.1+p0.z*11.)-.5);
    vec3 d=normalize(n*.5+rnd*1.8+vec3(0.,.3,0.));float e=uDust*(.35+.9*fract(sd*7.7+p0.z*3.));
    p+=d*e*.9*uS+vec3(0.,uDust*uDust*.35,0.)*uS;
    vA*=pow(1.-uDust,1.6)*(1.+.6*step(.85,fract(sd*17.3)));vC=mix(vC,vec3(.95,.9,.78),uDust*.55);ps=1.-.45*uDust;
  }
  float w=6.5-p.z;gl_Position=vec4(p.x*2.6,p.y*2.6-.55*w,0.,w);
  gl_PointSize=min(uPx*aJ.z*2.5*(.8+.4*aJ.y)*10.5/w*ps,uPx*11.);
}`;
var FS=`#version 300 es
precision mediump float;in vec3 vC;in float vA;out vec4 o;
void main(){float a=vA*smoothstep(.5,.18,length(gl_PointCoord-.5));o=vec4(vC*a,a*.92);}`;
var S=small?200:280,DPR=1,W=0,H=0;
var root=document.createElement('div');root.id='rd-mantis';root.style.display='none';
root.innerHTML='<canvas aria-hidden="true"></canvas><div class="f"><button class="hit" type="button" aria-label="The mantis: visit Mantis Nav or Reflex Rig"></button>'+
  '<div class="card" role="dialog" aria-label="Visit"><button type="button" aria-label="Close">&times;</button><p>Where to?</p>'+
  '<a class="nav" href="'+SITE+'/mn.html"><b>Mantis Nav</b><span>The navigation tool</span></a>'+
  '<a class="rig" href="'+SITE+'/rig.html"><b>Reflex Rig</b><span>Pose and animate this mantis</span></a><span class="hide" role="button" tabindex="0">Hide the mantis</span></div></div>';
var cv=root.children[0],fr=root.children[1],hit=fr.children[0],card=fr.children[1];
function resize(){
  var w=innerWidth,h=innerHeight;if(w===W&&h===H)return;W=w;H=h;
  DPR=Math.min(devicePixelRatio||1,small?2:1.75);if(W*H*DPR*DPR>4.2e6)DPR=Math.sqrt(4.2e6/(W*H));
  cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);cv.style.width=W+'px';cv.style.height=H+'px';
}
resize();
var gl=cv.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false});if(!gl)return;
var pr=gl.createProgram();
try{[[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]].forEach(function(x){var o=gl.createShader(x[0]);gl.shaderSource(o,x[1]);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw gl.getShaderInfoLog(o);gl.attachShader(pr,o)});gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw gl.getProgramInfoLog(pr);}catch(e){console.warn('mantis',e);return}
gl.useProgram(pr);var U={};['uPiv','uHead','uWing','uLeg','uAbd','uAnt','uR','uS','uPx','uT','uFast','uChew','uDust','uEat','uWingA','uOnly','uIri','uGloss','uTint','uPat','uBack','uIr1','uIr2'].forEach(function(k){U[k]=gl.getUniformLocation(pr,k)});
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
var dead=false,N=0;
cv.addEventListener('webglcontextlost',function(e){e.preventDefault();console.warn('mantis: graphics context lost');root.style.display='none'});
cv.addEventListener('webglcontextrestored',function(){console.warn('mantis: graphics context restored, reload to see it again')});

/* ---------- colours ---------- */
function hx(h){return[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255]}
var HC={};function c3(h){return HC[h]||(HC[h]=hx(h))}
function mix(a,b,t){return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]}
function g2(a,b,t){return mix(c3(a),c3(b),t)}
function g3(a,b,c,t){return t<.5?mix(c3(a),c3(b),t*2):mix(c3(b),c3(c),t*2-1)}
function spot(t,m,thr){var u=Math.max(0,Math.min(1,(m-thr+.04)/.09));return u*u*(3-2*u)}
/* the old one-colour palettes (base, tip, spot, accent, eye, far tip), kept for data-colors */
var PALS={orchid:['#fff6fb','#ff5cb4','#ffc6e6','#ff2e93','#ff8cc8','#b65cff'],blue:['#f2f7ff','#4f8dff','#9cc2ff','#2f6bff','#9fd0ff','#8a5cff'],green:['#8fd13a','#c9ef5a','#5f9a26','#e9ff8a','#c8e86a','#f2e45a']};
function oldScheme(pal){var p=pal.map(hx),thr=1-.45*.55;return function(part,reg,g,m){var c=[0,0,0],k;
  for(k=0;k<3;k++)c[k]=g>.62?p[1][k]+(p[5][k]-p[1][k])*(g-.62)/.38:p[0][k]+(p[1][k]-p[0][k])*g/.62;
  var t=spot(0,m,thr)*(reg<2||reg===5?1:0);c=mix(c,p[2],t*.85);
  if(reg===2||reg===6)c=p[3].slice();else if(reg===3)c=p[4].slice();else if(reg===4)c=[p[4][0]*.08+.02,p[4][1]*.06+.01,p[4][2]*.1+.03];
  else if(reg===5)c=mix(c,p[3],.25);return c}}
/* the meadow mantis: deep navy and electric blue body, blue-to-emerald-to-lime wings, emerald and lime legs, lime eyes */
function meadow(part,reg,g,m){
  var c,s=spot(0,m,.76);
  if(reg===3)return c3('#a8ff5a');if(reg===4)return c3('#06123a');
  if(part>=4&&part<=7){
    c=part<6?g3('#1f5cf0','#0fbf84','#b4ff4a',g):g3('#0d2c96','#2f86ff','#3cf0cc',g);
    c=mix(c,c3('#8ef0ff'),s*.45);if(reg===2)c=mix(c,c3('#d4fff0'),.7);
  }else if(part===8||part===9){c=g3('#1f53e0','#1fb4e8','#46f5a0',g);if(reg===2)c=c3('#eaffa0');c=mix(c,c3('#9ff0ff'),s*.5);}
  else if(part>=10&&part<=13){c=g3('#0c9a5c','#2edb6a','#c2ff3c',g);if(reg===2)c=g2('#3cf0e0','#e6ff8a',g);c=mix(c,c3('#1840c8'),s*.55);}
  else if(part===2||part===3)c=g2('#3a7cff','#b4f6ff',g);
  else if(part===14){c=g3('#122c88','#2a60ee','#35c8ff',g);if(reg===2)c=c3('#4cf5c8');c=mix(c,c3('#6fe6a0'),s*.5);}
  else if(part===15)c=reg===2?c3('#c6ff5a'):c3('#3fa6ff');
  else{c=g3('#1a46c8','#3182ff','#62d4ff',Math.min(1,g*2.2));c=mix(c,c3('#7cf0c0'),s*.6);}
  return c;
}
function grasshopperCol(part,reg,g,m){
  var s=spot(0,m,.74),c;
  if(reg===3)return c3('#d8d24a');if(reg===4)return c3('#3a4a12');
  if(part===6||part===7)return reg===2?c3('#7fd65a'):g2('#d4ffb0','#a6f5d6',g);
  if(part===4||part===5){c=g2('#36b833','#a2ea4c',g);if(reg===2)c=c3('#d2fa80');return mix(c,c3('#1f8a2a'),s*.5);}
  if(part>=8&&part<=13){if(reg===6)return c3('#a6e23e');if(part>=12){if(reg===2)return c3(g>.5?'#ff5a4a':'#2c9a2a');return g2('#9cec4e','#e0fa70',g);}if(reg===2)return c3('#c8f060');c=g2('#38bd2e','#a8ee46',g);return mix(c,c3('#1c7f26'),s*.5);}
  if(part===2||part===3)return g2('#4cc23a','#e2ff9e',g);
  if(reg===2)return c3('#f0ff96');
  c=g2('#22a02c','#7ede3a',g);return mix(c,c3('#167028'),s*.55);
}
function beetleCol(part,reg,g,m){
  var s=spot(0,m,.72),c;
  if(reg===3)return c3('#1a0e08');
  if(part===4||part===5){if(reg===2)return c3('#4a2812');c=g2('#c4641c','#e89a42',g);return mix(c,c3('#8a4614'),s*.6);}
  if(part===6||part===7)return reg===2?c3('#c0601e'):g2('#ffd060','#ff9a2a',g);
  if(part>=8&&part<=13){if(reg===2)return c3('#a0643a');if(reg===6)return c3('#b0542a');return g2('#3e2414','#6e3e20',g);}
  if(part===2||part===3)return g2('#3a2416','#a06a38',g);
  if(part===14)return reg===2?c3('#6a4224'):c3('#3a2416');
  if(reg===6)return c3('#8a5634');
  return g3('#3a2014','#5a3018','#8a4a26',g);
}
function colours(dv,n,fn){
  var out=new Uint8Array(n*3);
  for(var i=0;i<n;i++){var o=256+i*16,c=fn(dv.getUint8(o+9),dv.getUint8(o+10),dv.getUint8(o+11)/255,dv.getUint8(o+12)/255),jit=.94+dv.getUint8(o+14)/255*.12;
    for(var k=0;k<3;k++)out[i*3+k]=Math.min(255,c[k]*jit*255);}
  return out;
}

/* ---------- matrices ---------- */
function mat(yaw,pitch,roll,body){ // R = Rz(roll) * Rx(pitch) * Ry(yaw) [* Rx(body)], column major
  var cy=Math.cos(yaw),sy=Math.sin(yaw),cx=Math.cos(pitch),sx=Math.sin(pitch),cz=Math.cos(roll),sz=Math.sin(roll);
  var a=[cy,0,-sy, 0,1,0, sy,0,cy];
  var b=[1,0,0, 0,cx,sx, 0,-sx,cx];
  var c=[cz,sz,0, -sz,cz,0, 0,0,1];
  var m=mul(c,mul(b,a));
  if(body){var cb=Math.cos(body),sb=Math.sin(body);m=mul(m,[1,0,0, 0,cb,sb, 0,-sb,cb]);}
  return m;
}
function mul(a,b){var r=new Array(9);for(var c=0;c<3;c++)for(var rr=0;rr<3;rr++)r[c*3+rr]=a[rr]*b[c*3]+a[3+rr]*b[c*3+1]+a[6+rr]*b[c*3+2];return r}
function app(m,v){return[m[0]*v[0]+m[3]*v[1]+m[6]*v[2],m[1]*v[0]+m[4]*v[1]+m[7]*v[2],m[2]*v[0]+m[5]*v[1]+m[8]*v[2]]}
function wingM(s,yaw,lift){ // Rz(s*lift) * Ry(-s*yaw)
  var y=-s*yaw,z=s*lift,cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z);
  return mul([cz,sz,0,-sz,cz,0,0,0,1],[cy,0,-sy,0,1,0,sy,0,cy]);
}
var I3=[1,0,0,0,1,0,0,0,1];
/* screen offset (px) from a creature's feet of model point v, drawn with rotation Rm and scale s (as the shader does) */
function proj(Rm,s,v){var p=app(Rm,v);p=[p[0]*s,p[1]*s,p[2]*s];var w=6.5-p[2];return[p[0]*2.6/w*S/2,-((p[1]*2.6-.55*w)/w+.55)*S/2]}
function rxAbout(v,o,a){var c=Math.cos(a),s=Math.sin(a),y=v[1]-o[1],z=v[2]-o[2];return[v[0],o[1]+c*y-s*z,o[2]+s*y+c*z]}
function ease(u){return u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2}
function sm(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}

/* ---------- perches ---------- */
var PICK='img,button,.hp-app-card,[class*="card"],[class*="panel"],[class*="tile"],[class*="btn"],[class*="button"],a[class],figure,video,canvas,input,select,textarea,h1,h2';
function visibleTop(el){
  var r=el.getBoundingClientRect();
  if(r.width<34||r.height<16||r.width>innerWidth*.98&&r.height>innerHeight*.7)return null;
  if(r.top<70||r.top>innerHeight-30||r.left>innerWidth-40||r.right<40)return null;
  var cs=getComputedStyle(el);if(cs.visibility==='hidden'||+cs.opacity<.2)return null;
  var pad=Math.min(30,r.width*.3),mx=Math.max(r.left+pad,30),Mx=Math.min(r.right-pad,innerWidth-30);if(Mx-mx<4)return null;
  var px=mx+Math.random()*(Mx-mx),st=document.elementsFromPoint(px,r.top+3),ok=false;
  for(var i=0;i<st.length&&i<12;i++){var e=st[i];if(root.contains(e))continue;if(e===el||el.contains(e)){ok=true;break}}
  if(!ok&&st.length&&getComputedStyle(el).pointerEvents!=='none'&&!st.some(function(e){return e.contains(el)}))return null;
  return {el:el,x:px,y:r.top,ox:px-r.left};
}
function okBox(el){
  if(!el||el===document.body||el===document.documentElement||root.contains(el))return false;
  var r=el.getBoundingClientRect();
  return r.width>=Math.max(34,innerWidth*.05)&&r.width<=innerWidth*.96&&r.height>=16&&r.height<innerHeight*.85&&r.top>=70&&r.top<=innerHeight-40&&r.right>20&&r.left<innerWidth-20;
}
// Candidates come from what is actually under random points on screen (any element with a visible top edge),
// plus the usual suspects (cards, buttons, images), so it finds perches on any page.
// ox,oy: where the creature is now; cur: the element it is on; self: the bug choosing (null for the mantis).
function choose(far,ox,oy,cur,self){
  if(ox==null){ox=x;oy=y;cur=perch&&perch.el;self=null}
  var cands=[],seen=new Set(),i,el;
  for(i=0;i<24;i++){
    var stk=document.elementsFromPoint(20+Math.random()*(innerWidth-40),80+Math.random()*(innerHeight-120));
    for(var q=0;q<stk.length&&q<10;q++){el=stk[q];for(var k=0;el&&k<4;k++,el=el.parentElement){if(okBox(el)&&!seen.has(el)){seen.add(el);cands.push(el);break}}}
  }
  var any=document.body.getElementsByTagName('*');
  for(i=0;i<160&&any.length;i++){el=any[Math.floor(Math.random()*any.length)];if(!seen.has(el)&&okBox(el)){seen.add(el);cands.push(el)}}
  var all=document.querySelectorAll(PICK);
  for(i=0;i<40&&all.length;i++){el=all[Math.floor(Math.random()*all.length)];if(!seen.has(el)&&okBox(el)){seen.add(el);cands.push(el)}}
  // where the others are (or are heading), so creatures do not pile up on one spot
  var others=[];if(self){if(mode!=='wait')others.push(to&&mode!=='perch'?[to.x,to.y]:[x,y])}
  bugs.forEach(function(b){if(b!==self&&!b.gone)others.push(b.to&&b.mode!=='perch'?[b.to.x,b.to.y]:[b.x,b.y])});
  var best=null,bs=-1e9;
  for(i=0;i<cands.length;i++){
    el=cands[i];if(el===cur)continue;
    var c=visibleTop(el);if(!c)continue;
    var d=Math.hypot(c.x-ox,c.y-oy),s=Math.random()*.6-Math.abs(d-(far?520:230))/400-(/^H\d$/.test(el.tagName)?.6:0);
    if(d<70)s-=3;
    for(var j=0;j<others.length;j++)if(Math.abs(others[j][0]-c.x)<(self?75:110)&&Math.abs(others[j][1]-c.y)<60)s-=2.5;
    if(s>bs){bs=s;best=c}
  }
  return best;
}
function trackTop(p){ // follow a perch as the page scrolls; false when it is gone or off screen
  if(!p||!p.el||!p.el.isConnected)return null;
  var r=p.el.getBoundingClientRect();if(r.top<60||r.top>innerHeight-20||r.width<20)return null;
  return [r.left+p.ox,r.top];
}

/* ---------- the mantis ---------- */
// x,y: the feet, in screen pixels. Perched on the top edge of an element, it rides along when the page scrolls.
var x=-200,y=innerHeight*.4,face=1,yaw=1.1,tyaw=1.1,sc=.62,t=0,mode='wait',modeT=0,wait=2;
var perch=null,pox=0,from=null,to=null,dur=1,hopH=0,open=0,flapP=0,lift=0,legT=0,abd=0,sway=0,lunge=0;
var misses=0,hy=0,hp=0,hr=0,thy=0,thp=0,thr=0,headT=1,ptr=null,cardOn=false,cardT=0,over=false,awake=false;
var fa=0,lean=0,chew=0,lx=0; // foreleg swing, forward lean, mandibles, lunge shift (px)
var tries=0,hunger=0,hungerAt=HUNT?2.5:12+R()*18,prey=null,stalkT=0,eatDur=5,hunts=0,missed=0,freed=0,hold=null;
function go(target){
  if(!target){if(mode==='perch'&&perch&&perch.el&&perch.el.isConnected){wait=1.5;return}mode='fly';from={x:x,y:y};to={x:Math.random()<.5?-160:innerWidth+160,y:120+Math.random()*(innerHeight*.4)};dur=1.6;perch=null;modeT=0;showHit(false);return}
  var d=Math.hypot(target.x-x,target.y-y);
  from={x:x,y:y};to=target;perch=null;modeT=0;showHit(false);showCard(false);
  face=target.x>=x?1:-1;tyaw=face*(Math.PI/2-.42);
  if(d<300&&awake&&mode==='perch'){mode='crouch';dur=Math.max(.42,Math.min(.75,d/520));hopH=Math.max(36,Math.min(130,d*.45+Math.max(0,y-target.y)*.6));}
  else{mode='takeoff';dur=Math.max(.9,Math.min(2.6,d/560));hopH=Math.min(160,40+d*.12);}
}
function land(){
  mode='perch';perch=to;pox=to.ox;wait=4+Math.random()*6;modeT=0;sc=1;
  if(prey){face=prey.x>=x?1:-1;tyaw=face*(Math.PI/2-.42);wait=99;stalkT=0;}
  else if(Math.random()<.35)tyaw=face*.55; // sometimes turn three-quarters toward you
}
function blocked(){if(!WAIT)return false;var e=document.querySelector(WAIT);return !!e&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'}
function showHit(on){hit.classList.toggle('on',on);if(!on&&!over&&!cardOn)hideCardSoon()}
function showCard(on){
  cardOn=on;card.classList.toggle('on',on);
  if(on){
    // beside the mantis when there's room, otherwise below its feet or above its head, never over it
    var w=212,h=card.offsetHeight||190,left=face>0?S*.36:-S*.36-w,top=-S*.6;
    if(x+left<8||x+left+w>innerWidth-8){
      left=Math.max(8-x,Math.min(innerWidth-8-w-x,-w/2));
      top=y+16+h<innerHeight-8?16:-S*.78-h;
    }else if(y+top<8)top=8-y;
    card.style.left=left+'px';card.style.top=top+'px';cardT=7;}
}
function hideCardSoon(){cardT=Math.min(cardT,.6)}

/* hunting geometry, from the model: where the forelegs' grasping hands are and where the mouth is */
var MG=null;
function mantisR(){return mat(yaw,.3,sway,lean)}
function handPt(ang){ // middle of the two raptorial hands with the forelegs swung by ang
  var a=rxAbout(MG.h8,MG.p8,ang*(.55+.45*MG.k8)),b=rxAbout(MG.h9,MG.p9,ang*(.55+.45*MG.k9));
  return[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
}
function mouthPt(){var h=mat(hy,-hp,hr),o=MG.head,m=MG.mouth;var v=app(h,[m[0]-o[0],m[1]-o[1],m[2]-o[2]]);return[v[0]+o[0],v[1]+o[1],v[2]+o[2]]}
function reachPx(f){ // screen offset of the striking hands, for a mantis facing f
  var Rm=mat(f*(Math.PI/2-.42),.3,0,.35);return proj(Rm,.78,handPt(-1.25));
}
function preyOk(b){return b&&!b.gone&&b.mode==='perch'&&b.perch}
function startHunt(){
  var c=bugs.filter(function(b){return preyOk(b)&&!b.hunted&&b.x>40&&b.x<innerWidth-40});if(!c.length)return false;
  var b=c[Math.floor(R()*c.length)],f=b.x>=x?1:-1,rx=reachPx(1)[0];
  // room for the whole mantis on screen: its abdomen trails about .38 S behind its feet, its head is about .2 S ahead
  var fits=function(f){var tx=b.x-f*rx;return Math.min(tx-f*S*.38,tx+f*S*.2)>=4&&Math.max(tx-f*S*.38,tx+f*S*.2)<=innerWidth-4};
  if(!fits(f)){f=-f;if(!fits(f)){note('no room beside the '+b.type);return false;}}
  var tx=b.x-f*rx;
  var r=b.perch.el.getBoundingClientRect();
  prey=b;b.hunted=true;stalkT=0;note('stalking a '+b.type);
  var target={el:b.perch.el,x:tx,y:r.top,ox:tx-r.left};
  showHit(false);showCard(false);
  if(Math.hypot(tx-x,r.top-y)<8&&face===f){wait=99;return true}
  go(target);return true;
}
function endHunt(){if(prey){prey.hunted=false;}prey=null;hold=null;wait=3+R()*4;}

function step(dt){
  t+=dt;modeT+=dt;
  var flapAmp=0,tuck=0,crouch=0,lu=0;
  if(mode==='wait'){if(!blocked()&&(wait-=dt)<0){x=-120;y=innerHeight*.3;awake=true;var c0=choose(true);if(c0)go(c0);else{x=-200;wait=1.5;if(++misses===3)console.warn('mantis: no place to land on this screen yet');}}}
  else if(mode==='perch'||mode==='strike'||mode==='eat'){
    var tp=trackTop(perch);
    if(tp){x=tp[0];y=tp[1];}
    else{abortHunt();perch=null;mode='perch';go(choose(false));return frameOut(0,0,0);}
  }
  if(mode==='perch'){
    hunger+=dt;
    if(prey){
      // stalking: we have landed beside it; strike when it is in reach
      stalkT+=dt;var rp=reachPx(face);
      if(!preyOk(prey)||stalkT>7){note('stalk ended: '+(preyOk(prey)?'timeout':'prey gone'));endHunt();}
      else if(Math.abs(yaw-tyaw)<.12&&Math.abs(x+rp[0]-prey.x)<38&&Math.abs(y-prey.y)<14){mode='strike';modeT=0;showHit(false);showCard(false);}
      else if(stalkT>1.2&&(Math.abs(x+rp[0]-prey.x)>=38||Math.abs(y-prey.y)>=14)){note('not in reach: dx '+Math.round(x+rp[0]-prey.x)+' dy '+Math.round(y-prey.y)+' yaw '+(yaw-tyaw).toFixed(2));prey.hunted=false;prey=null;if(++tries>2||!startHunt()){endHunt();hungerAt=hunger+5;}}
    }
    else if(PREY&&hunger>hungerAt&&!cardOn&&!over&&modeT>1.2&&R()<dt*(HUNT?4:.6)){tries=0;startHunt();}
    if(!prey&&!over&&!cardOn&&(wait-=dt)<0)go(choose(Math.random()<.35));
    // peering: rock side to side, head swivels; follows the pointer when it is near
    sway=Math.sin(t*2.1)*.05*(Math.sin(t*.37)>.2?1:.25);
    if(prey&&preyOk(prey)){var dxp=(prey.x-x)*face;thy=0;thp=Math.max(-.2,Math.min(.5,(prey.y-(y-S*.4))/260));thr=0;}
    else if(ptr&&Math.hypot(ptr.x-x,ptr.y-(y-S*.45))<520){var dx=(ptr.x-x)*face,dy=ptr.y-(y-S*.5);thy=Math.max(-1,Math.min(1,-dx/260))*face;thp=Math.max(-.5,Math.min(.5,dy/300));thr=thy*.25;}
    else if((headT-=dt)<0){headT=.6+Math.random()*1.8;var k=Math.random();thy=k<.4?0:(Math.random()-.5)*1.6;thp=(Math.random()-.4)*.5;thr=(Math.random()-.5)*.8;}
    if(lunge>0)lunge-=dt;else if(Math.random()<dt*.04&&!cardOn&&!prey)lunge=.6;
    if(!cardOn&&!over&&modeT>.4&&!prey)showHit(true);
    fa*=Math.exp(-dt*5);lean*=Math.exp(-dt*5);lx*=Math.exp(-dt*6);chew*=Math.exp(-dt*8);
  }
  else if(mode==='strike'){
    // cock back, fire the forelegs out, clamp
    var u=modeT;sway*=.8;thy=0;thr=0;
    if(u<.35){var c1=sm(0,.35,u);fa=-.3*c1;lean=-.08*c1;lx=-4*c1;thp=.3;}
    else if(u<.47){var c2=sm(.35,.47,u);fa=-.3-.95*c2;lean=-.08+.43*c2;lx=-4+16*c2;}
    else{
      if(!hold&&prey){
        if(!preyOk(prey)){endHunt();mode='perch';modeT=0;return frameOut(0,0,0);}
        if(!SURE&&R()<.22){note('missed the '+prey.type);prey.flee();missed++;endHunt();hungerAt=hunger+6+R()*10;mode='perch';modeT=0;return frameOut(0,0,0);}
        hold={b:prey,t:0,sx:prey.x,sy:prey.y};prey.grab();
      }
      var c3_=sm(.47,.66,u);fa=-1.25+.85*c3_;lean=.35-.3*c3_;lx=12-10*c3_;
      if(u>.66){mode='eat';modeT=0;eatDur=HUNT?3.2:4.5+R()*3;}
    }
  }
  else if(mode==='eat'){
    var e=modeT;thy=0;thr=.05*Math.sin(t*3);sway*=.9;
    fa=-.4+.05*Math.sin(t*9);lean=.05;lx=2;
    chew=.5+.5*Math.sin(t*15);thp=.28+.06*Math.sin(t*7.5);
    var b=hold&&hold.b;
    if(!b||b.gone){endHunt();mode='perch';modeT=0;}
    else{
      b.str=Math.max(0,1-e/(eatDur*.75));
      b.eat=b.M.zmax-(b.M.zmax-b.M.zeat)*Math.min(1,e/eatDur);
      if(!SURE&&b.mode==='held'&&e>1.1&&e<1.1+dt&&R()<.14){note('let the '+b.type+' go');b.flee();freed++;endHunt();mode='perch';modeT=0;hungerAt=hunger+8+R()*12;}
      else if(e>eatDur&&b.mode==='held'){b.mode='limp';b.modeT=0;}
      else if(b.mode==='dust'&&b.modeT>.15){hunts++;hunger=0;hungerAt=HUNT?4:18+R()*25;hold.b=null;endHunt();mode='perch';modeT=0;wait=2.5+R()*3;}
    }
  }
  else if(mode==='crouch'){crouch=Math.sin(Math.min(1,modeT/.16)*Math.PI*.5);if(modeT>.16){mode='hop';modeT=0;}}
  else if(mode==='hop'){
    var uh=Math.min(1,modeT/dur),eh=ease(uh);
    x=from.x+(to.x-from.x)*eh;y=from.y+(to.y-from.y)*uh-hopH*4*uh*(1-uh);
    tuck=.6*Math.sin(uh*Math.PI);flapAmp=Math.sin(Math.min(1,uh*1.6)*Math.PI);open=Math.max(open,.7*flapAmp);
    if(to.el&&to.el.isConnected){var rr=to.el.getBoundingClientRect();to.x=rr.left+to.ox;to.y=rr.top;}
    if(uh>=1)land();
  }
  else if(mode==='takeoff'){open=Math.min(1,open+dt*5);if(modeT>.22){mode='fly';modeT=0;}}
  else if(mode==='fly'){
    var v=Math.min(1,modeT/dur),ee=ease(v);
    if(to.el&&to.el.isConnected){var r3=to.el.getBoundingClientRect();to.x=r3.left+to.ox;to.y=r3.top;}
    x=from.x+(to.x-from.x)*ee;y=from.y+(to.y-from.y)*ee-hopH*Math.sin(v*Math.PI)+Math.sin(t*9)*3;
    tuck=1;flapAmp=1;
    if(v>=1){if(!to.el){mode='wait';wait=2+Math.random()*3;x=-300;if(prey)endHunt();return frameOut(0,0,0)}land();}
  }
  if(mode!=='perch'&&mode!=='strike'&&mode!=='eat'){fa*=Math.exp(-dt*6);lean*=Math.exp(-dt*6);lx*=Math.exp(-dt*6);chew=0;}
  if(mode!=='takeoff'&&mode!=='fly'&&mode!=='hop')open=Math.max(0,open-dt*3);
  var fast=mode==='fly'||mode==='takeoff';
  flapP+=dt*(fast?44:mode==='hop'?34:20);
  lift+=((fast?.15:0)-lift)*Math.min(1,dt*8);
  legT+=((tuck)-legT)*Math.min(1,dt*(tuck>legT?9:6));
  if(mode!=='perch'&&mode!=='strike'&&mode!=='eat'){thy=0;thp=fast?-.15:0;thr=0;sway*=.9;}
  var hk=mode==='strike'?14:7;
  hy+=(thy-hy)*Math.min(1,dt*hk);hp+=(thp-hp)*Math.min(1,dt*hk);hr+=(thr-hr)*Math.min(1,dt*hk);
  yaw+=(tyaw-yaw)*Math.min(1,dt*5);
  sc+=((fast?.85:1)-sc)*Math.min(1,dt*3);
  abd=fast?.12:mode==='eat'?.06+.04*Math.sin(t*2):.04*Math.sin(t*1.3);
  if(cardT>0&&(cardT-=dt)<=0&&!over)showCard(false);
  return frameOut(flapAmp,crouch,fast);
}
function frameOut(f,c,fast){return {flap:f,crouch:c,fast:fast}}
function abortHunt(){if(hold&&hold.b&&hold.b.mode==='held')hold.b.flee();if(prey)endHunt();hold=null;}

/* ---------- the prey ---------- */
var models={},bugs=[],spawnT=HUNT?.8:5+R()*7,maxSeen=0,spawned=0;
function Bug(type){
  var b=this;b.type=type;b.M=models[type];b.gh=type==='grasshopper';
  b.side=R()<.5?-1:1;b.x=b.side<0?-50:innerWidth+50;b.y=100+R()*Math.max(80,innerHeight*.45);
  b.face=-b.side;b.yaw=b.face*1.25;b.tyaw=b.yaw;b.t=R()*10;b.modeT=0;b.age=0;
  b.life=(HUNT?80:22)+R()*35;
  // every one a little different: hue, saturation, brightness, a pattern of spots, size
  b.tint=b.gh?[(R()-.5)*.55,.85+R()*.4,.88+R()*.3]:[(R()-.5)*.42,.85+R()*.35,.85+R()*.3];
  b.pat=R()<.45?[.35+R()*.4,2+R()*5,R()]:[0,0,0];
  b.sc=(.86+R()*.16)*BIG;
  b.open=0;b.flapP=R()*9;b.kick=0;b.legT=0;b.str=0;b.dust=0;b.eat=99;b.hunted=false;b.gone=false;b.perch=null;b.to=null;b.roll=0;
  b.twT=R()*2;b.tw=[0,0,0,0,0,0];b.ant=R()*9;
  var c=choose(true,b.x,b.y,null,b);if(!c){b.gone=true;return}
  b.flyTo(c,false);
}
Bug.prototype.flyTo=function(c,leaving){
  var b=this,d=Math.hypot(c.x-b.x,c.y-b.y);
  b.from={x:b.x,y:b.y};b.to=c;b.perch=null;b.modeT=0;b.leaving=leaving;
  b.face=c.x>=b.x?1:-1;b.tyaw=b.face*(Math.PI/2-.3);
  if(b.gh&&!leaving&&d<340&&b.mode==='perch'){b.mode='crouch';b.dur=Math.max(.4,Math.min(.7,d/500));b.hopH=Math.max(30,Math.min(150,d*.5+Math.max(0,b.y-c.y)*.6,Math.min(b.y,c.y)-24));}
  else{b.mode='fly';b.dur=Math.max(.8,Math.min(3.4,d/(b.gh?430:300)))*(leaving==='flee'?.6:1);b.hopH=Math.max(0,Math.min(130,30+d*.14,Math.min(b.y,c.y)-20));}
};
Bug.prototype.leave=function(flee){var b=this;b.hunted=false;b.flyTo({x:b.x<innerWidth/2?-70:innerWidth+70,y:Math.max(-60,b.y-60-R()*140)},flee?'flee':true);};
Bug.prototype.flee=function(){this.str=0;this.eat=99;this.leave(true);};
Bug.prototype.grab=function(){this.mode='held';this.modeT=0;this.perch=null;this.str=1;};
Bug.prototype.step=function(dt){
  var b=this;b.t+=dt;b.modeT+=dt;b.age+=dt;
  var fast=false,flap=0;
  if(b.mode==='fly'){
    var v=Math.min(1,b.modeT/b.dur),e=ease(v);
    if(b.to.el){var tp=trackTop(b.to);if(tp){b.to.x=tp[0];b.to.y=tp[1];}else{b.leave();return}}
    b.x=b.from.x+(b.to.x-b.from.x)*e;b.y=b.from.y+(b.to.y-b.from.y)*e-b.hopH*Math.sin(v*Math.PI)+Math.sin(b.t*(b.gh?11:7))*(b.gh?2.5:4);
    b.open=Math.min(1,b.open+dt*6);fast=true;flap=1;
    if(v>=1){if(b.leaving){b.gone=true;return}b.land();}
  }
  else if(b.mode==='crouch'){b.kick=.3*sm(0,.12,b.modeT);if(b.modeT>.12){b.mode='hop';b.modeT=0;}}
  else if(b.mode==='hop'){
    var u=Math.min(1,b.modeT/b.dur);
    if(b.to.el){var tq=trackTop(b.to);if(tq){b.to.x=tq[0];b.to.y=tq[1];}}
    b.x=b.from.x+(b.to.x-b.from.x)*u;b.y=b.from.y+(b.to.y-b.from.y)*u-b.hopH*4*u*(1-u);
    b.kick=-.75*(1-sm(.05,.5,u))+(u>.85?.2:0);b.open=Math.max(b.open,.6*Math.sin(Math.min(1,u*1.5)*Math.PI));flap=b.open;
    if(u>=1)b.land();
  }
  else if(b.mode==='perch'){
    var tr=trackTop(b.perch);
    if(!tr){b.perch=null;if(b.hunted&&prey===b)endHunt();var c=choose(false,b.x,b.y,null,b);if(c)b.flyTo(c,false);else b.leave();return}
    b.x=tr[0];b.y=tr[1];
    if(!b.hunted&&(b.wait-=dt)<0){
      if(b.age>b.life)b.leave();
      else if(R()<.55){var c2=choose(R()<.3,b.x,b.y,b.perch.el,b);if(c2)b.flyTo(c2,false);else b.wait=2;}
      else{b.wait=2+R()*4;b.tyaw=-b.tyaw;b.face=-b.face;}
    }
    // idle: a leg twitch now and then, antennae feeling about, grasshoppers pump their abdomen
    if((b.twT-=dt)<0){b.twT=.4+R()*2.2;var i=Math.floor(R()*6);b.tw[i]=(R()-.5)*.6;}
    for(var j=0;j<6;j++)b.tw[j]*=Math.exp(-dt*3);
    b.kick*=Math.exp(-dt*8);
  }
  else if(b.mode==='held'){b.kick=0;}
  else if(b.mode==='limp'){b.str=0;if(b.modeT>.6){b.mode='dust';b.modeT=0;}}
  else if(b.mode==='dust'){b.dust=Math.min(1,b.modeT/1.35);if(b.dust>=1){b.gone=true;return}}
  if(b.mode!=='fly'&&b.mode!=='hop')b.open=Math.max(0,b.open-dt*(b.gh?4:2.5));
  b.fast=fast;b.flap=flap;
  b.flapP+=dt*(fast?(b.gh?40:52):20);
  b.legT+=((fast?1:0)-b.legT)*Math.min(1,dt*6);
  b.yaw+=(b.tyaw-b.yaw)*Math.min(1,dt*6);
};
Bug.prototype.land=function(){var b=this;b.mode='perch';b.perch=b.to;b.modeT=0;b.wait=(b.gh?3:5)+R()*7;b.kick=0;b.tyaw=b.face*(Math.PI/2-.35);};
Bug.prototype.uniforms=function(){
  var b=this,o=b.open,beat=Math.sin(b.flapP),ws,legs,str=b.str,tt=b.t;
  if(b.gh)ws=[[1,.35*o,.75*o+.12*beat*o],[-1,.35*o,.75*o+.12*beat*o],[1,.8*o,.55*o+.75*beat*o],[-1,.8*o,.55*o+.75*beat*o]];
  else ws=[[1,.32*o,1.05*o+.04*beat*o],[-1,.32*o,1.05*o+.04*beat*o],[1,.85*o,.4*o+.85*beat*o],[-1,.85*o,.4*o+.85*beat*o]];
  var wm=[];ws.forEach(function(w){wm=wm.concat(wingM(w[0],w[1],w[2]))});
  legs=new Float32Array(6);
  for(var i=0;i<6;i++){
    var l=b.tw[i]+b.legT*(b.gh?.5:.65);
    if(i>=4&&b.gh)l+=b.kick;
    if(b.mode==='held')l=.25+.75*str*Math.sin(tt*(19+i*2.3)+i*1.9);
    if(b.mode==='limp'||b.mode==='dust')l=.55+(i%2)*.1;
    legs[i]=l;
  }
  var ant=b.mode==='held'?[.12*str*Math.sin(tt*17),.1*str*Math.cos(tt*13)]:[Math.sin(tt*2.3+b.ant)*.05,Math.cos(tt*1.7)*.03-(b.fast?.06:0)];
  var abdv=b.gh?(b.mode==='held'?.25*str*Math.sin(tt*11):.05*Math.sin(tt*3.1)):(b.mode==='held'?.12*str*Math.sin(tt*9):0);
  if(b.mode==='held'&&!b.gh){var fl=Math.max(0,Math.sin(tt*5))*str;wm=[];[[1,.2*fl,.7*fl],[-1,.2*fl,.7*fl],[1,.9*fl,.5*fl*Math.sin(tt*40)],[-1,.9*fl,.5*fl*Math.sin(tt*40)]].forEach(function(w){wm=wm.concat(wingM(w[0],w[1],w[2]))});}
  var wa=b.gh?.22+.45*o:.85*o;if(b.mode==='held'&&!b.gh)wa=.5*str*Math.max(0,Math.sin(tt*5));
  return {wings:wm,legs:legs,ant:ant,abd:abdv,fast:b.fast,wingA:wa,eat:b.eat,dust:b.dust,tint:b.tint,pat:b.pat};
};

/* ---------- draw ---------- */
function drawAt(m,o,fx,fy){
  var VSz=Math.round(S*DPR);gl.viewport(Math.round((fx-S/2)*DPR),Math.round(cv.height-(fy-S*.775)*DPR-VSz),VSz,VSz);
  gl.bindVertexArray(m.vao);
  gl.uniform3fv(U.uPiv,m.pv);gl.uniformMatrix3fv(U.uR,false,o.R);gl.uniformMatrix3fv(U.uHead,false,o.head||I3);
  gl.uniformMatrix3fv(U.uWing,false,new Float32Array(o.wings));gl.uniform1fv(U.uLeg,o.legs);
  gl.uniform1f(U.uAbd,o.abd||0);gl.uniform2f(U.uAnt,o.ant[0],o.ant[1]);
  gl.uniform1f(U.uS,o.s);gl.uniform1f(U.uPx,o.px);gl.uniform1f(U.uT,t);gl.uniform1f(U.uFast,o.fast?1:0);
  gl.uniform1f(U.uChew,o.chew||0);gl.uniform1f(U.uDust,o.dust||0);gl.uniform1f(U.uEat,o.eat==null?99:o.eat);
  gl.uniform1f(U.uWingA,o.wingA==null?1:o.wingA);gl.uniform1f(U.uOnly,o.only==null?-1:o.only);
  gl.uniform1f(U.uIri,m.iri);gl.uniform3fv(U.uIr1,m.ir1||[.05,.85,.55]);gl.uniform3fv(U.uIr2,m.ir2||[.25,.55,1]);gl.uniform1f(U.uGloss,m.gloss);gl.uniform3fv(U.uBack,m.back);
  gl.uniform3fv(U.uTint,o.tint||[0,1,1]);gl.uniform3fv(U.uPat,o.pat||[0,0,0]);
  gl.drawArrays(gl.POINTS,0,o.n||m.n);
}
function bugPx(m){return DPR*S/250*(small?1.25:1.1)*m.psz*BIG}
function heldPlace(b,mo){
  // the bug's front end at the mantis's mouth, its body hanging out between the forelegs, head toward the mantis
  var bR=mat(-face*(Math.PI/2-.2),.3,.22*b.str*Math.sin(b.t*14)+(b.mode==='limp'||b.mode==='dust'?.25:0),-.75+.12*b.str*Math.sin(b.t*9)),bs=.78*b.sc;
  var fz=Math.min(b.M.zfront,b.eat),a=proj(bR,bs,[0,b.M.cy,fz]);
  var mx_=x+lx*face+mo[0]+face*3,my_=y+mo[1]+4;
  return {R:bR,s:bs,x:mx_-a[0],y:my_-a[1]};
}
var mState=null;
function drawMantis(s,only){
  var o=mState;
  if(!o||!only){
    var Rm=mantisR(),beat=Math.sin(flapP),ws=[];
    [[1,1.45,.25,.8],[-1,1.45,.25,.8],[1,1.62,.15,1],[-1,1.62,.15,1]].forEach(function(w){
      var ly=lift+open*w[2]+beat*.75*w[3]*(s.fast?1:s.flap);ws=ws.concat(wingM(w[0],w[1]*open,ly));});
    var lg=legT*1.05,lu=lunge>0?Math.sin(Math.min(1,(.6-lunge)/.15)*Math.PI*.5)*(lunge<.25?lunge/.25:1):0,f=-1.1*lu+lg*.3+fa;
    o=mState={R:Rm,head:mat(hy,-hp,hr),wings:ws,s:.78*sc,px:DPR*S/250*(small?1.25:1.1)*Math.sqrt(16000/N),fast:s.fast,n:N,
      legs:new Float32Array([f,f,lg-s.crouch*.15,lg-s.crouch*.15,lg*.9+s.crouch*.12,lg*.9+s.crouch*.12]),abd:abd,
      ant:[Math.sin(t*3.1)*.12+(s.fast?-.05:0),Math.cos(t*2.3)*.06-(s.fast?.25:0)],chew:chew,fx:x+lx*face,fy:y+s.crouch*6};
  }
  o.only=only==null?-1:only;
  drawAt(models.mantis,o,o.fx,o.fy);o.only=-1;
}

var last=0,run=0,cnt=0,acc=0,slow=0,glErr=0;
function frame(now){
  run=0;if(dead||document.hidden)return;
  var raw=now-last,dt=Math.min(.05,raw/1000||.016);last=now;
  if((cnt&15)===0&&blocked()){if(mode!=='wait'){abortHunt();mode='wait';wait=1;perch=null;}bugs.length=0;}
  var s=step(dt);cnt++;
  if(PREY&&awake&&!blocked()){
    if((spawnT-=dt)<0){spawnT=HUNT?2.2:6+R()*14;
      var kinds=['grasshopper','beetle'].filter(function(k){return models[k]});
      if(bugs.length<3&&kinds.length){var b=new Bug(kinds[Math.floor(R()*kinds.length)]);if(!b.gone){bugs.push(b);spawned++;}}}
  }
  for(var i=0;i<bugs.length;i++)bugs[i].step(dt);
  bugs=bugs.filter(function(b){if(b.gone&&prey===b)endHunt();return !b.gone});
  if(bugs.length>maxSeen)maxSeen=bugs.length;
  var showM=mode!=='wait';
  if(!showM&&!bugs.length){root.style.display='none';kick();return}
  root.style.display='';resize();
  fr.style.transform='translate('+x.toFixed(1)+'px,'+(y+s.crouch*6).toFixed(1)+'px)';
  gl.viewport(0,0,cv.width,cv.height);gl.clear(gl.COLOR_BUFFER_BIT);
  mState=null;
  var held=null;
  bugs.forEach(function(b){
    var m=b.M,u=b.uniforms();
    if(hold&&hold.b===b&&showM){held=[b,u];return}
    var after=b.hR&&(b.mode==='dust'||b.mode==='limp');u.R=after?b.hR:mat(b.yaw,.3,b.roll);u.s=after?b.hS:.78*b.sc;u.px=bugPx(m);
    drawAt(m,u,b.x,b.y);
  });
  if(showM){
    drawMantis(s);
    if(held){
      var b=held[0],u=held[1],mo=proj(mState.R,mState.s,mouthPt()),pl=heldPlace(b,mo);
      // snatched: whisked from its perch into the forelegs
      var k=hold.t<.14?sm(0,.14,hold.t):1;hold.t+=dt;
      if(b.mode==='dust'&&hold.dx==null){hold.dx=pl.x;hold.dy=pl.y;}
      var px_=hold.dx!=null?hold.dx:hold.sx+(pl.x-hold.sx)*k,py_=hold.dy!=null?hold.dy:hold.sy+(pl.y-hold.sy)*k;
      b.x=px_;b.y=py_;
      u.R=k<1?mat(b.yaw,.3,0):pl.R;u.s=pl.s;u.px=bugPx(b.M);b.hR=u.R;b.hS=u.s;
      drawAt(b.M,u,px_,py_);
      drawMantis(s,face>0?9:8); // the near foreleg over it: an arm lock
    }
  }
  if(DBG&&(cnt%30)===1){
    glErr=gl.getError();var px=new Uint8Array(4),hitc=0,mx=0;
    for(var gy=0;gy<20;gy++)for(var gx=0;gx<20;gx++){var sx=Math.floor((x-S/2+S*(gx+.5)/20)*DPR),sy=Math.floor(cv.height-(y-S*.775+S*(gy+.5)/20)*DPR);
      if(sx<0||sy<0||sx>=cv.width||sy>=cv.height)continue;gl.readPixels(sx,sy,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);if(px[3]>8)hitc++;if(px[3]>mx)mx=px[3];}
    dbgDraw='glErr '+glErr+'  lit '+hitc+'/400  maxA '+mx+'  canvas '+cv.width+'x'+cv.height+' dpr '+DPR.toFixed(2);
  }
  if(raw<200){acc+=raw;if(++slow>=60){if(acc/slow>28&&N>6000)N=Math.max(6000,N*.75|0);acc=slow=0;}}
  kick();
}
function kick(){if(!run&&!dead)run=requestAnimationFrame(frame)}
var dbgLog=[],dbgDraw='';function note(m){if(!DBG)return;dbgLog.push(Math.round(t)+'s '+m);if(dbgLog.length>6)dbgLog.shift();}
function bugList(){return bugs.map(function(b){return b.type[0]+':'+b.mode+(b.hunted?'*':'')}).join(' ')}
if(DBG){dbg=document.createElement('div');dbg.id='rd-mantis-dbg';dbg.textContent='mantis: starting';(document.body||document.documentElement).appendChild(dbg);
  ['warn','error'].forEach(function(k){var o=console[k];console[k]=function(){var a=[].map.call(arguments,String).join(' ');if(/mantis/i.test(a))note(a);o.apply(console,arguments)}});
  setInterval(function(){var w=WAIT?document.querySelector(WAIT):null;dbg.textContent='mantis '+(dead?'DEAD ':'')+mode+'  at '+Math.round(x)+','+Math.round(y)+'  pts '+N+'  shown '+(root.isConnected&&root.style.display!=='none')+
    '\nwait-for '+(WAIT||'-')+': '+(w?getComputedStyle(w).display:'n/a')+'  blocked '+blocked()+'  perch '+(perch?perch.el.tagName.toLowerCase()+'.'+String(perch.el.className).split(' ')[0]:'none')+
    '\nbugs '+bugs.length+' ['+bugList()+']  max '+maxSeen+'  hunger '+hunger.toFixed(0)+'/'+hungerAt.toFixed(0)+'  eaten '+hunts+'  missed '+missed+'  freed '+freed+
    '\nview '+innerWidth+'x'+innerHeight+'  dpr '+(devicePixelRatio||1)+'  gl '+(gl&&!gl.isContextLost()?'ok':'LOST')+'\n'+dbgDraw+'\n'+(gl.getParameter(gl.VERSION)||'')+(dbgLog.length?'\n'+dbgLog.join('\n'):'')},500);}
window.__rdMantisState=function(){return {mode:mode,x:Math.round(x),y:Math.round(y),points:N,perch:perch?perch.el.tagName.toLowerCase()+(perch.el.className&&typeof perch.el.className==='string'?'.'+perch.el.className.split(' ')[0]:''):'none',
  bugs:bugs.map(function(b){return {type:b.type,mode:b.mode,x:Math.round(b.x),y:Math.round(b.y),hunted:b.hunted}}),maxBugs:maxSeen,spawned:spawned,eaten:hunts,missed:missed,freed:freed,hunger:+hunger.toFixed(1),hunting:prey?prey.type:null,glErr:glErr,log:dbgLog.slice()}};
if(DBG||HUNT)window.__rdMantisDev={bugs:function(){return bugs},models:models,Bug:Bug,state:function(){return {x:x,y:y,mode:mode}}};
function place(){var b=S*.36;hit.style.cssText='left:'+(-b*.7)+'px;top:'+(-S*.6)+'px;width:'+(b*1.4)+'px;height:'+(S*.6)+'px'}
place();

document.addEventListener('visibilitychange',function(){last=performance.now();kick()});
addEventListener('pointermove',function(e){if(e.pointerType==='mouse')ptr={x:e.clientX,y:e.clientY}},{passive:true});
addEventListener('pointerdown',function(e){if(e.pointerType!=='mouse')ptr={x:e.clientX,y:e.clientY};if(cardOn&&!root.contains(e.target))showCard(false)},{passive:true});
hit.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse'){over=true;showCard(true)}});
[hit,card].forEach(function(el){el.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse'){over=false;cardT=1.2}});el.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse')over=true})});
hit.addEventListener('click',function(){showCard(!cardOn);if(cardOn){var a=card.querySelector('a');a&&a.focus({preventScroll:true})}});
card.querySelector('button').addEventListener('click',function(){showCard(false);over=false;wait=Math.max(wait,2)});
var hideEl=card.querySelector('.hide');function hideAll(){dead=true;root.remove();try{sessionStorage.setItem('rdMantisHidden','1')}catch(e){}}
hideEl.addEventListener('click',hideAll);hideEl.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' ')hideAll()});
addEventListener('keydown',function(e){if(e.key==='Escape'&&cardOn){showCard(false);hit.focus({preventScroll:true})}});

/* ---------- models ---------- */
function upload(b,fn){
  var dv=new DataView(b),n=(b.byteLength-256)/16|0,piv=new Float32Array(b,0,64),pv=new Float32Array(48);
  for(var i=0;i<16;i++){pv[i*3]=piv[i*4];pv[i*3+1]=piv[i*4+1];pv[i*3+2]=piv[i*4+2];}
  var vao=gl.createVertexArray();gl.bindVertexArray(vao);
  var vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(b,256,n*16),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.SHORT,false,16,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.BYTE,true,16,6);
  gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.UNSIGNED_BYTE,false,16,9);
  gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,3,gl.UNSIGNED_BYTE,true,16,13);
  var cb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.bufferData(gl.ARRAY_BUFFER,colours(dv,n,fn),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(4);gl.vertexAttribPointer(4,3,gl.UNSIGNED_BYTE,true,0,0);
  gl.bindVertexArray(null);
  return {vao:vao,n:n,pv:pv,dv:dv};
}
function avg(dv,n,test){var s=[0,0,0,0],c=0;for(var i=0;i<n;i++){var o=256+i*16,p=dv.getUint8(o+9),k=dv.getUint8(o+13)/255;if(!test(p,k))continue;
  s[0]+=dv.getInt16(o,true)/6000;s[1]+=dv.getInt16(o+2,true)/6000;s[2]+=dv.getInt16(o+4,true)/6000;s[3]+=k;c++;}return c?s.map(function(v){return v/c}):[0,0,0,0]}
function load(name,v){return fetch(new URL('rig/'+name+'.bin?v='+v,SRC).href).then(function(r){if(!r.ok)throw name;return r.arrayBuffer()})}
var mFn=PAL==='meadow'||!PALS[PAL]?meadow:oldScheme(PALS[PAL]);
load('mantis',3).then(function(b){
  var m=upload(b,mFn);m.iri=mFn===meadow?.35:0;m.gloss=1;m.back=mFn===meadow?[.3,.85,1]:[1,.45,.8];models.mantis=m;N=m.n;
  var pv=m.pv,P=function(i){return[pv[i*3],pv[i*3+1],pv[i*3+2]]};
  var h8=avg(m.dv,m.n,function(p,k){return p===8&&k>.55&&k<.9}),h9=avg(m.dv,m.n,function(p,k){return p===9&&k>.55&&k<.9});
  MG={p8:P(8),p9:P(9),h8:h8.slice(0,3),h9:h9.slice(0,3),k8:h8[3],k9:h9[3],head:P(1),mouth:P(15)[1]?P(15):[0,2.04,1.49]};
  document.body.appendChild(root);wait=small?3:2.2;kick();
  if(PREY)[['grasshopper',grasshopperCol,{iri:.22,ir1:[.55,1,.25],ir2:[.95,1,.55],gloss:.9,back:[.7,1,.4],psz:.7}],['beetle',beetleCol,{iri:.55,ir1:[1,.55,.25],ir2:[.75,.8,.95],gloss:1.5,back:[1,.6,.25],psz:.7}]].forEach(function(d){
    load(d[0],1).then(function(bb){var mm=upload(bb,d[1]);Object.assign(mm,d[2]);
      var zf=-9,zx=-9,cyy=avg(mm.dv,mm.n,function(p){return p===0})[1];
      for(var i=0;i<mm.n;i++){var o=256+i*16,p=mm.dv.getUint8(o+9),z=mm.dv.getInt16(o+4,true)/6000;if(p!==2&&p!==3){zx=Math.max(zx,z);if(p!==1||d[0]!=='beetle'||mm.dv.getInt16(o+2,true)/6000<.3)zf=Math.max(zf,z);}}
      mm.zmax=zx+.01;mm.zfront=zf;mm.zeat=zf-.42;mm.cy=cyy;models[d[0]]=mm;
    }).catch(function(e){console.warn('mantis: prey model did not load '+e)});
  });
}).catch(function(e){console.warn('mantis: model did not load '+e)});
})();

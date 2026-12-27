/* The Radical Deepscale mantis, for any page.
     <script src="https://radicaldeepscale.com/mantis.js" defer></script>
   A volumetric particle orchid mantis that perches on the top edges of things on the page, peers about, follows
   your pointer with its head, then hops to a nearby element or flies to a farther one. While it is perched, tap
   or hover it for a visit card: Mantis Nav or Reflex Rig. It never blocks the page: it only takes taps while
   perched, and the card closes when you tap elsewhere.
   Optional attributes on the script tag:
     data-wait="#selector"   stay away while that element is showing (a consent dialog, say)
     data-colors="orchid"    orchid (default), blue or green
   Model: templates/rig/mantis.bin, baked from the Reflex Rig mantis by tools/bake-mantis.js. */
(function(){
'use strict';
if(window.__rdMantis)return;window.__rdMantis=true;
var me=document.currentScript,SRC=new URL(me&&me.src||'https://radicaldeepscale.com/mantis.js',location.href);
var ORIGIN=SRC.origin.indexOf('radicaldeepscale.com')>=0||SRC.origin===location.origin?SRC.origin:'https://radicaldeepscale.com';
var SITE=/radicaldeepscale\.com$/.test(location.hostname)?'':'https://radicaldeepscale.com';
var WAIT=me&&me.dataset.wait,PAL=(me&&me.dataset.colors)||'orchid';
if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
var DBG=/mantisdebug/.test(location.search+location.hash),dbg=null;
try{if(sessionStorage.getItem('rdMantisHidden')==='1'&&!DBG)return;}catch(e){}
var small=innerWidth<=820;

/* ---------- visit card ---------- */
var css=`
#rd-mantis{position:fixed;left:0;top:0;width:0;height:0;z-index:91;pointer-events:none}
#rd-mantis .f{position:absolute;left:0;top:0;will-change:transform}
#rd-mantis canvas{position:absolute;display:block;pointer-events:none}
#rd-mantis .hit{position:absolute;border-radius:40%;pointer-events:none;cursor:pointer;background:none;border:0;padding:0;margin:0;min-width:0;box-shadow:none}
#rd-mantis .hit.on{pointer-events:auto}
#rd-mantis .hit:focus-visible{outline:3px solid #ff8fd0;outline-offset:2px}
#rd-mantis .card{position:absolute;width:212px;box-sizing:border-box;padding:12px 12px 10px;border-radius:16px;border:1px solid rgba(255,200,230,.38);
  background:linear-gradient(160deg,rgba(255,255,255,.14),rgba(255,255,255,.03) 60%),rgba(16,12,32,.8);-webkit-backdrop-filter:blur(14px) saturate(1.3);backdrop-filter:blur(14px) saturate(1.3);
  box-shadow:0 14px 40px rgba(0,0,0,.45);color:#fff;font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;text-align:left;
  opacity:0;visibility:hidden;transform:translateY(6px) scale(.97);transition:opacity .2s,transform .2s,visibility 0s .2s;pointer-events:none}
#rd-mantis .card.on{opacity:1;visibility:visible;transform:none;transition:opacity .2s,transform .2s;pointer-events:auto}
#rd-mantis .card p{padding:0;text-transform:none;margin:0 26px 9px 2px;color:rgba(255,255,255,.82);font-size:13px}
#rd-mantis .card a{display:flex;flex-direction:column;gap:1px;margin:6px 0 0;box-shadow:none;text-transform:none;padding:9px 11px;border-radius:11px;text-decoration:none;color:#fff;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12)}
#rd-mantis .card a b{font-weight:650;font-size:14px}
#rd-mantis .card a span{font-size:12px;color:rgba(255,255,255,.66)}
#rd-mantis .card a.nav{background:linear-gradient(135deg,rgba(143,196,255,.28),rgba(143,196,255,.08))}
#rd-mantis .card a.rig{background:linear-gradient(135deg,rgba(255,143,208,.32),rgba(255,143,208,.08))}
#rd-mantis .card a:hover{border-color:rgba(255,255,255,.4)}
#rd-mantis .card a:focus-visible,#rd-mantis .card button:focus-visible{outline:2px solid #fff;outline-offset:2px}
#rd-mantis .card button{position:absolute;right:6px;top:5px;width:30px;height:30px;min-width:0;margin:0;border:0;border-radius:50%;background:none;box-shadow:none;color:rgba(255,255,255,.75);font:400 20px/1 system-ui,sans-serif;text-transform:none;cursor:pointer;padding:0}
#rd-mantis .card button:hover{color:#fff;background:rgba(255,255,255,.1)}
#rd-mantis .card .hide{display:block;margin:8px 2px 0;font-size:12px;color:rgba(255,255,255,.55);cursor:pointer;text-decoration:underline}
#rd-mantis-dbg{position:fixed;left:6px;bottom:6px;z-index:2147483647;max-width:94vw;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.78);color:#9f9;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;pointer-events:none}`;
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

/* ---------- drawing ---------- */
var VS=`#version 300 es
precision highp float;
layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aI;layout(location=3) in vec4 aJ;layout(location=4) in vec3 aC;
uniform vec3 uPiv[16];uniform mat3 uHead;uniform mat3 uWing[4];uniform float uLeg[6];uniform float uAbd;uniform vec2 uAnt;
uniform mat3 uR;uniform float uS,uPx,uT,uFast;
out vec3 vC;out float vA;
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
void main(){
  int part=int(aI.x+.5);float k=aJ.x;vec3 p=aP/6000.,n=aN;
  if(part>=4&&part<=7){mat3 m=uWing[part-4];vec3 o=uPiv[part];p=m*(p-o)+o;n=m*n;}
  else if(part>=8&&part<=13){mat3 m=rx(uLeg[part-8]*(.55+.45*k));vec3 o=uPiv[part];p=m*(p-o)+o;n=m*n;}
  else if(part==14){mat3 m=rx(-uAbd*k);vec3 o=uPiv[14];p=m*(p-o)+o;n=m*n;}
  if(part==2||part==3){p.x+=uAnt.x*k*k*(part==2?1.:-1.);p.y+=uAnt.y*k*k;}
  if(part>=1&&part<=3){vec3 o=uPiv[1];p=uHead*(p-o)+o;n=uHead*n;}
  p=uR*(p*uS);n=normalize(uR*n);
  vec3 L=normalize(vec3(-.45,.62,.64));
  float nl=dot(n,L),wrap=max(0.,(nl+.5)/1.5),rim=pow(1.-abs(n.z),2.2);
  float tw=1.+.25*sin(uT*(1.6+2.5*aJ.y)+aJ.y*60.);
  vec3 c=aC*(.32+.92*wrap)+aC*rim*.45+vec3(pow(max(0.,dot(n,normalize(L+vec3(0.,0.,1.)))),24.)*.35)+vec3(1.,.45,.8)*max(0.,-nl)*.1;
  c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.12);
  float wing=(part>=4&&part<=7)?1.:0.;
  vC=c*tw;vA=mix(.2,1.,smoothstep(-.35,.15,n.z))*(1.-.4*wing*uFast);
  float w=6.5-p.z;gl_Position=vec4(p.x*2.6,p.y*2.6-.55*w,0.,w);
  gl_PointSize=min(uPx*aJ.z*2.5*(.8+.4*aJ.y)*10.5/w,uPx*11.);
}`;
var FS=`#version 300 es
precision mediump float;in vec3 vC;in float vA;out vec4 o;
void main(){float a=vA*smoothstep(.5,.18,length(gl_PointCoord-.5));o=vec4(vC*a,a*.92);}`;
var S=small?200:280,dpr=Math.min(devicePixelRatio||1,small?2:1.75);
var root=document.createElement('div');root.id='rd-mantis';root.style.display='none';
root.innerHTML='<div class="f"><canvas aria-hidden="true"></canvas><button class="hit" type="button" aria-label="The mantis: visit Mantis Nav or Reflex Rig"></button>'+
  '<div class="card" role="dialog" aria-label="Visit"><button type="button" aria-label="Close">&times;</button><p>Where to?</p>'+
  '<a class="nav" href="'+SITE+'/mn.html"><b>Mantis Nav</b><span>The navigation tool</span></a>'+
  '<a class="rig" href="'+SITE+'/rig.html"><b>Reflex Rig</b><span>Pose and animate this mantis</span></a><span class="hide" role="button" tabindex="0">Hide the mantis</span></div></div>';
var fr=root.firstChild,cv=fr.children[0],hit=fr.children[1],card=fr.children[2];
cv.width=cv.height=Math.round(S*dpr);cv.style.cssText='width:'+S+'px;height:'+S+'px;left:'+(-S/2)+'px;top:'+(-S*.775)+'px';
var gl=cv.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false});if(!gl)return;
var pr=gl.createProgram();
try{[[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]].forEach(function(x){var o=gl.createShader(x[0]);gl.shaderSource(o,x[1]);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw gl.getShaderInfoLog(o);gl.attachShader(pr,o)});gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw gl.getProgramInfoLog(pr);}catch(e){console.warn('mantis',e);return}
gl.useProgram(pr);var U={};['uPiv','uHead','uWing','uLeg','uAbd','uAnt','uR','uS','uPx','uT','uFast'].forEach(function(k){U[k]=gl.getUniformLocation(pr,k)});
gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.viewport(0,0,cv.width,cv.height);
var dead=false,N=0;
cv.addEventListener('webglcontextlost',function(e){e.preventDefault();console.warn('mantis: graphics context lost');root.style.display='none'});
cv.addEventListener('webglcontextrestored',function(){console.warn('mantis: graphics context restored, reload to see it again')});

/* palette -> per-point colour (same rules as the rig app) */
/* base, tip, spot, accent, eye, far tip */
var PALS={orchid:['#fff6fb','#ff5cb4','#ffc6e6','#ff2e93','#ff8cc8','#b65cff'],blue:['#f2f7ff','#4f8dff','#9cc2ff','#2f6bff','#9fd0ff','#8a5cff'],green:['#8fd13a','#c9ef5a','#5f9a26','#e9ff8a','#c8e86a','#f2e45a']};
function hx(h){return[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255]}
function colours(dv,n){
  var p=(PALS[PAL]||PALS.orchid).map(hx),out=new Uint8Array(n*3),thr=1-.45*.55;
  for(var i=0;i<n;i++){var o=256+i*16,reg=dv.getUint8(o+10),g=dv.getUint8(o+11)/255,m=dv.getUint8(o+12)/255,jit=.94+dv.getUint8(o+14)/255*.12,c=[0,0,0];
    for(var k=0;k<3;k++)c[k]=g>.62?p[1][k]+(p[5][k]-p[1][k])*(g-.62)/.38:p[0][k]+(p[1][k]-p[0][k])*g/.62;
    var t=Math.max(0,Math.min(1,(m-thr+.04)/.09));t=t*t*(3-2*t)*(reg<2||reg===5?1:0);
    for(k=0;k<3;k++)c[k]+=(p[2][k]-c[k])*t*.85;
    if(reg===2||reg===6)c=p[3].slice();else if(reg===3)c=p[4].slice();else if(reg===4)c=[p[4][0]*.08+.02,p[4][1]*.06+.01,p[4][2]*.1+.03];
    else if(reg===5)for(k=0;k<3;k++)c[k]+=(p[3][k]-c[k])*.25;
    for(k=0;k<3;k++)out[i*3+k]=Math.min(255,c[k]*jit*255);}
  return out;
}

/* ---------- matrices ---------- */
function mat(yaw,pitch,roll){ // R = Rz(roll) * Rx(pitch) * Ry(yaw), column major
  var cy=Math.cos(yaw),sy=Math.sin(yaw),cx=Math.cos(pitch),sx=Math.sin(pitch),cz=Math.cos(roll),sz=Math.sin(roll);
  var a=[cy,0,-sy, 0,1,0, sy,0,cy];
  var b=[1,0,0, 0,cx,sx, 0,-sx,cx];
  var c=[cz,sz,0, -sz,cz,0, 0,0,1];
  return mul(c,mul(b,a));
}
function mul(a,b){var r=new Array(9);for(var c=0;c<3;c++)for(var rr=0;rr<3;rr++)r[c*3+rr]=a[rr]*b[c*3]+a[3+rr]*b[c*3+1]+a[6+rr]*b[c*3+2];return r}
function wingM(s,yaw,lift){ // Rz(s*lift) * Ry(-s*yaw)
  var y=-s*yaw,z=s*lift,cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z);
  return mul([cz,sz,0,-sz,cz,0,0,0,1],[cy,0,-sy,0,1,0,sy,0,cy]);
}

/* ---------- behaviour ---------- */
// x,y: the feet, in screen pixels. Perched on the top edge of an element, it rides along when the page scrolls.
var x=-200,y=innerHeight*.4,face=1,yaw=1.1,tyaw=1.1,sc=.62,t=0,mode='wait',modeT=0,wait=2;
var perch=null,pox=0,from=null,to=null,dur=1,hopH=0,open=0,flapP=0,lift=0,legT=0,abd=0,sway=0,lunge=0;
var misses=0,hy=0,hp=0,hr=0,thy=0,thp=0,thr=0,headT=1,ptr=null,cardOn=false,cardT=0,over=false,awake=false;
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
function choose(far){
  var cands=[],seen=new Set(),i,el;
  for(i=0;i<24;i++){
    var stk=document.elementsFromPoint(20+Math.random()*(innerWidth-40),80+Math.random()*(innerHeight-120));
    for(var q=0;q<stk.length&&q<10;q++){el=stk[q];for(var k=0;el&&k<4;k++,el=el.parentElement){if(okBox(el)&&!seen.has(el)){seen.add(el);cands.push(el);break}}}
  }
  var any=document.body.getElementsByTagName('*');
  for(i=0;i<160&&any.length;i++){el=any[Math.floor(Math.random()*any.length)];if(!seen.has(el)&&okBox(el)){seen.add(el);cands.push(el)}}
  var all=document.querySelectorAll(PICK);
  for(i=0;i<40&&all.length;i++){el=all[Math.floor(Math.random()*all.length)];if(!seen.has(el)&&okBox(el)){seen.add(el);cands.push(el)}}
  var best=null,bs=-1e9;
  for(i=0;i<cands.length;i++){
    el=cands[i];if(perch&&el===perch.el)continue;
    var c=visibleTop(el);if(!c)continue;
    var d=Math.hypot(c.x-x,c.y-y),s=Math.random()*.6-Math.abs(d-(far?520:230))/400-(/^H\d$/.test(el.tagName)?.6:0);
    if(d<70)s-=3;
    if(s>bs){bs=s;best=c}
  }
  return best;
}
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
  if(Math.random()<.35)tyaw=face*.55; // sometimes turn three-quarters toward you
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
function ease(u){return u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2}

function step(dt){
  t+=dt;modeT+=dt;
  var flapAmp=0,tuck=0,crouch=0;
  if(mode==='wait'){if(!blocked()&&(wait-=dt)<0){x=-120;y=innerHeight*.3;awake=true;var c0=choose(true);if(c0)go(c0);else{x=-200;wait=1.5;if(++misses===3)console.warn('mantis: no place to land on this screen yet');}}}
  else if(mode==='perch'){
    if(perch.el&&perch.el.isConnected){var r=perch.el.getBoundingClientRect();x=r.left+pox;y=r.top;
      if(r.top<60||r.top>innerHeight-20||r.width<20){perch=null;go(choose(false));}}
    else{perch=null;go(choose(false));}
    if(!over&&!cardOn&&(wait-=dt)<0)go(choose(Math.random()<.35));
    // peering: rock side to side, head swivels; follows the pointer when it is near
    sway=Math.sin(t*2.1)*.05*(Math.sin(t*.37)>.2?1:.25);
    if(ptr&&Math.hypot(ptr.x-x,ptr.y-(y-S*.45))<520){var dx=(ptr.x-x)*face,dy=ptr.y-(y-S*.5);thy=Math.max(-1,Math.min(1,-dx/260))*face;thp=Math.max(-.5,Math.min(.5,dy/300));thr=thy*.25;}
    else if((headT-=dt)<0){headT=.6+Math.random()*1.8;var k=Math.random();thy=k<.4?0:(Math.random()-.5)*1.6;thp=(Math.random()-.4)*.5;thr=(Math.random()-.5)*.8;}
    if(lunge>0)lunge-=dt;else if(Math.random()<dt*.04&&!cardOn)lunge=.6;
    if(!cardOn&&!over&&modeT>.4)showHit(true);
  }
  else if(mode==='crouch'){crouch=Math.sin(Math.min(1,modeT/.16)*Math.PI*.5);if(modeT>.16){mode='hop';modeT=0;}}
  else if(mode==='hop'){
    var u=Math.min(1,modeT/dur),e=ease(u);
    x=from.x+(to.x-from.x)*e;y=from.y+(to.y-from.y)*u-hopH*4*u*(1-u);
    tuck=.6*Math.sin(u*Math.PI);flapAmp=Math.sin(Math.min(1,u*1.6)*Math.PI);open=Math.max(open,.7*flapAmp);
    if(to.el&&to.el.isConnected){var rr=to.el.getBoundingClientRect();to.x=rr.left+to.ox;to.y=rr.top;}
    if(u>=1)land();
  }
  else if(mode==='takeoff'){open=Math.min(1,open+dt*5);if(modeT>.22){mode='fly';modeT=0;}}
  else if(mode==='fly'){
    var v=Math.min(1,modeT/dur),ee=ease(v);
    if(to.el&&to.el.isConnected){var r3=to.el.getBoundingClientRect();to.x=r3.left+to.ox;to.y=r3.top;}
    x=from.x+(to.x-from.x)*ee;y=from.y+(to.y-from.y)*ee-hopH*Math.sin(v*Math.PI)+Math.sin(t*9)*3;
    tuck=1;flapAmp=1;
    if(v>=1){if(!to.el){mode='wait';wait=2+Math.random()*3;x=-300;return}land();}
  }
  if(mode!=='takeoff'&&mode!=='fly'&&mode!=='hop')open=Math.max(0,open-dt*3);
  var fast=mode==='fly'||mode==='takeoff';
  flapP+=dt*(fast?44:mode==='hop'?34:20);
  lift+=((fast?.15:0)-lift)*Math.min(1,dt*8);
  legT+=((tuck)-legT)*Math.min(1,dt*(tuck>legT?9:6));
  if(mode!=='perch'){thy=0;thp=fast?-.15:0;thr=0;sway*=.9;}
  hy+=(thy-hy)*Math.min(1,dt*7);hp+=(thp-hp)*Math.min(1,dt*7);hr+=(thr-hr)*Math.min(1,dt*7);
  yaw+=(tyaw-yaw)*Math.min(1,dt*5);
  sc+=((fast?.85:1)-sc)*Math.min(1,dt*3);
  abd=fast?.12:.04*Math.sin(t*1.3);
  if(cardT>0&&(cardT-=dt)<=0&&!over)showCard(false);
  return {flap:flapAmp,crouch:crouch,fast:fast};
}

var last=0,run=0,cnt=0,piv=null,acc=0,slow=0;
function frame(now){
  run=0;if(dead||document.hidden)return;
  var raw=now-last,dt=Math.min(.05,raw/1000||.016);last=now;
  if(mode!=='wait'&&(cnt&15)===0&&blocked()){root.style.display='none';mode='wait';wait=1;perch=null;}
  var s=step(dt);cnt++;
  if(mode==='wait'){root.style.display='none';kick();return}
  root.style.display='';
  fr.style.transform='translate('+x.toFixed(1)+'px,'+(y+s.crouch*6).toFixed(1)+'px)';
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform1f(U.uT,t);gl.uniform1f(U.uPx,dpr*S/250*(small?1.25:1.1)*Math.sqrt(16000/N));gl.uniform1f(U.uS,.78*sc);gl.uniform1f(U.uFast,s.fast?1:0);
  gl.uniformMatrix3fv(U.uR,false,mat(yaw,.3,sway));
  gl.uniformMatrix3fv(U.uHead,false,mat(hy,-hp,hr));
  var beat=Math.sin(flapP),o=open,ws=[];
  [[1,1.45,.25,.8],[-1,1.45,.25,.8],[1,1.62,.15,1],[-1,1.62,.15,1]].forEach(function(w,i){
    var ly=lift+o*w[2]+beat*.75*w[3]*(s.fast?1:s.flap);ws=ws.concat(wingM(w[0],w[1]*o,ly));});
  gl.uniformMatrix3fv(U.uWing,false,new Float32Array(ws));
  var lg=legT*1.05,lu=lunge>0?Math.sin(Math.min(1,(.6-lunge)/.15)*Math.PI*.5)*(lunge<.25?lunge/.25:1):0;
  gl.uniform1fv(U.uLeg,new Float32Array([-1.1*lu+lg*.3,-1.1*lu+lg*.3,lg-s.crouch*.15,lg-s.crouch*.15,lg*.9+s.crouch*.12,lg*.9+s.crouch*.12]));
  gl.uniform1f(U.uAbd,abd);gl.uniform2f(U.uAnt,Math.sin(t*3.1)*.12+(s.fast?-.05:0),Math.cos(t*2.3)*.06-(s.fast?.25:0));
  gl.drawArrays(gl.POINTS,0,N);
  if(DBG&&(cnt%30)===1){var e=gl.getError(),px=new Uint8Array(4),hitc=0,mx=0;for(var gy=0;gy<20;gy++)for(var gx=0;gx<20;gx++){gl.readPixels(Math.floor(cv.width*(gx+.5)/20),Math.floor(cv.height*(gy+.5)/20),1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);if(px[3]>8)hitc++;if(px[3]>mx)mx=px[3];}dbgDraw='glErr '+e+'  lit '+hitc+'/400  maxA '+mx+'  canvas '+cv.width+'x'+cv.height+' css '+cv.style.width;}
  if(raw<200){acc+=raw;if(++slow>=60){if(acc/slow>28&&N>6000)N=Math.max(6000,N*.75|0);acc=slow=0;}}
  kick();
}
function kick(){if(!run&&!dead)run=requestAnimationFrame(frame)}
var dbgLog=[],dbgDraw='';function note(m){if(!DBG)return;dbgLog.push(m);if(dbgLog.length>4)dbgLog.shift();}
if(DBG){dbg=document.createElement('div');dbg.id='rd-mantis-dbg';dbg.textContent='mantis: starting';(document.body||document.documentElement).appendChild(dbg);
  ['warn','error'].forEach(function(k){var o=console[k];console[k]=function(){var a=[].map.call(arguments,String).join(' ');if(/mantis/i.test(a))note(a);o.apply(console,arguments)}});
  setInterval(function(){var w=WAIT?document.querySelector(WAIT):null;dbg.textContent='mantis '+(dead?'DEAD ':'')+mode+'  at '+Math.round(x)+','+Math.round(y)+'  pts '+N+'  shown '+(root.isConnected&&root.style.display!=='none')+
    '\nwait-for '+(WAIT||'-')+': '+(w?getComputedStyle(w).display:'n/a')+'  blocked '+blocked()+'  perch '+(perch?perch.el.tagName.toLowerCase()+'.'+String(perch.el.className).split(' ')[0]:'none')+
    '\nview '+innerWidth+'x'+innerHeight+'  dpr '+(devicePixelRatio||1)+'  gl '+(gl&&!gl.isContextLost()?'ok':'LOST')+'\n'+dbgDraw+'\n'+(gl.getParameter(gl.VERSION)||'')+(dbgLog.length?'\n'+dbgLog.join('\n'):'')},500);}
window.__rdMantisState=function(){return {mode:mode,x:Math.round(x),y:Math.round(y),points:N,perch:perch?perch.el.tagName.toLowerCase()+(perch.el.className&&typeof perch.el.className==='string'?'.'+perch.el.className.split(' ')[0]:''):'none'}};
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

fetch(new URL('rig/mantis.bin?v=2',SRC).href).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer()}).then(function(b){
  var dv=new DataView(b),n=(b.byteLength-256)/16|0;
  piv=new Float32Array(b,0,64);var pv=new Float32Array(48);for(var i=0;i<16;i++){pv[i*3]=piv[i*4];pv[i*3+1]=piv[i*4+1];pv[i*3+2]=piv[i*4+2];}
  gl.uniform3fv(U.uPiv,pv);
  var vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(b,256,n*16),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.SHORT,false,16,0);
  gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.BYTE,true,16,6);
  gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.UNSIGNED_BYTE,false,16,9);
  gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,3,gl.UNSIGNED_BYTE,true,16,13);
  var cb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.bufferData(gl.ARRAY_BUFFER,colours(dv,n),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(4);gl.vertexAttribPointer(4,3,gl.UNSIGNED_BYTE,true,0,0);
  N=n;document.body.appendChild(root);wait=small?3:2.2;kick();
}).catch(function(e){console.warn('mantis: model did not load '+e)});
})();

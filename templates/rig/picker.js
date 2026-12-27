/* Reflex Rig colour picker
   Replaces every <input type=color> with an in-page picker panel:
   hue wheel, hue ring + SV square, SV square + hue bar, HSV/RGB sliders,
   and a palette mode (colour temperature, saved swatches). The original
   inputs stay in the page (hidden) and keep their ids, values and
   oninput handlers, so the rest of the app needs no changes. */
(function(){
'use strict';
var LS_RECENT='rr.picker.recent', LS_SAVED='rr.picker.saved', LS_MODE='rr.picker.mode';
var MODES=['wheel','ring','square','sliders','palette'];
var DEFAULT_SAVED=['#06163f','#0f3d9c','#2f7bff','#8fd0ff','#04301f','#0f7a43','#3fd16a','#b8ff7a','#ff8fd0','#ffd6ee','#fff3f9','#0a0a14'];
var VALUE=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');

function lsGet(k,d){try{var v=localStorage.getItem(k);if(!v)return d;var p=JSON.parse(v);return p==null?d:p;}catch(e){return d;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}

/* ---------- colour maths (h 0..360, s/v/r/g/b 0..1) ---------- */
function clamp(x,a,b){return x<a?a:x>b?b:x;}
function hsv2rgb(h,s,v){
  h=((h%360)+360)%360/60; var i=Math.floor(h), f=h-i, p=v*(1-s), q=v*(1-s*f), t=v*(1-s*(1-f));
  switch(i){case 0:return[v,t,p];case 1:return[q,v,p];case 2:return[p,v,t];case 3:return[p,q,v];case 4:return[t,p,v];default:return[v,p,q];}
}
function rgb2hsv(r,g,b){
  var mx=Math.max(r,g,b), mn=Math.min(r,g,b), d=mx-mn, h=0;
  if(d>1e-6){ if(mx===r)h=((g-b)/d)%6; else if(mx===g)h=(b-r)/d+2; else h=(r-g)/d+4; h*=60; if(h<0)h+=360; }
  return [h, mx>0?d/mx:0, mx];
}
function parseHex(str){
  if(typeof str!=='string')return null;
  var m=str.trim().replace(/^#/,'');
  if(/^[0-9a-f]{3}$/i.test(m)) m=m[0]+m[0]+m[1]+m[1]+m[2]+m[2];
  if(!/^[0-9a-f]{6}$/i.test(m)) return null;
  return [parseInt(m.slice(0,2),16)/255, parseInt(m.slice(2,4),16)/255, parseInt(m.slice(4,6),16)/255];
}
function toHex(rgb){return '#'+rgb.map(function(c){var x=Math.round(clamp(c,0,1)*255).toString(16);return x.length<2?'0'+x:x;}).join('');}
function css(rgb){return 'rgb('+rgb.map(function(c){return Math.round(clamp(c,0,1)*255);}).join(',')+')';}
function kelvin2rgb(K){ /* blackbody approximation, 1000..40000 K */
  var t=K/100, r,g,b;
  if(t<=66){ r=255; g=99.4708025861*Math.log(t)-161.1195681661; b=t<=19?0:138.5177312231*Math.log(t-10)-305.0447927307; }
  else { r=329.698727446*Math.pow(t-60,-0.1332047592); g=288.1221695283*Math.pow(t-60,-0.0755148492); b=255; }
  return [clamp(r,0,255)/255, clamp(g,0,255)/255, clamp(b,0,255)/255];
}
function luma(rgb){return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];}

/* ---------- styles ---------- */
var CSS=`
.rrp-sw{width:34px;height:22px;flex:0 0 auto;border-radius:6px;border:1px solid var(--border-accent,rgba(255,143,208,.35));cursor:pointer;padding:0;position:relative;box-shadow:inset 0 0 0 2px rgba(6,10,22,.85);transition:transform .12s,box-shadow .12s}
.rrp-sw:hover{box-shadow:inset 0 0 0 2px rgba(6,10,22,.85),0 0 10px rgba(255,143,208,.35)}
.rrp-sw.open{box-shadow:inset 0 0 0 2px rgba(6,10,22,.85),0 0 0 2px var(--accent,#ff8fd0);transform:scale(1.06)}
.rrp-sw::after{content:'';position:absolute;inset:-9px -6px}
#rrp{position:fixed;z-index:9000;width:316px;box-sizing:border-box;padding:10px 10px 11px;border-radius:14px;background:rgba(7,9,22,.97);border:1px solid rgba(255,143,208,.3);box-shadow:0 14px 44px rgba(0,0,0,.8),0 0 0 1px rgba(143,196,255,.06),0 0 30px rgba(255,143,208,.08);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);font-family:var(--font-ui,system-ui,sans-serif);color:var(--text,#dde4f0);touch-action:none;user-select:none;-webkit-user-select:none;overscroll-behavior:contain;opacity:0;transform:translateY(6px) scale(.98);transition:opacity .16s ease,transform .16s ease;pointer-events:none}
#rrp.show{opacity:1;transform:none;pointer-events:auto}
#rrp.sheet{left:0!important;right:0;bottom:0;top:auto!important;width:100%;border-radius:16px 16px 0 0;padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))}
#rrp.sheet .rrp-inner{max-width:340px;margin:0 auto}
#rrp *{box-sizing:border-box}
.rrp-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.rrp-title{flex:1;font-family:var(--font-hud,monospace);font-size:10px;font-weight:700;letter-spacing:.14em;color:var(--accent,#ff8fd0);text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rrp-ib{width:34px;height:34px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;border-radius:9px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);color:#c9cfe2;cursor:pointer;padding:0;transition:background .12s,border-color .12s,color .12s}
.rrp-ib:hover{background:rgba(255,255,255,.09);color:#fff}
.rrp-ib svg{width:18px;height:18px;display:block}
.rrp-prev{display:flex;height:44px;border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,.12);margin-bottom:10px;background:repeating-conic-gradient(#222 0 25%,#333 0 50%) 0 0/12px 12px}
.rrp-old{width:46px;flex:0 0 auto;border:0;padding:0;cursor:pointer;position:relative}
.rrp-old::after{content:'';position:absolute;right:0;top:8px;bottom:8px;width:1px;background:rgba(0,0,0,.35)}
.rrp-new{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;position:relative}
.rrp-hex{width:112px;height:30px;border-radius:7px;border:1px solid rgba(255,255,255,.18);background:rgba(4,6,14,.45);color:#fff;font-family:var(--font-hud,monospace);font-size:12px;letter-spacing:.08em;text-align:center;outline:none;padding:0 6px;text-transform:uppercase;touch-action:manipulation;user-select:text;-webkit-user-select:text}
.rrp-new.lt .rrp-hex{background:rgba(255,255,255,.4);color:#111;border-color:rgba(0,0,0,.2)}
.rrp-hex:focus{border-color:var(--accent,#ff8fd0);box-shadow:0 0 0 2px rgba(255,143,208,.25)}
.rrp-hex.bad{border-color:#ff5a5a}
.rrp-body{display:flex;gap:8px;align-items:flex-start}
.rrp-main{width:240px;flex:0 0 240px;position:relative}
.rrp-modes{display:flex;flex-direction:column;gap:6px;flex:0 0 auto}
.rrp-mb{width:42px;height:42px;border-radius:10px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.035);color:#8e97b3;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;transition:background .12s,border-color .12s,color .12s}
.rrp-mb svg{width:22px;height:22px;display:block}
.rrp-mb:hover{color:#dde4f0;background:rgba(255,255,255,.08)}
.rrp-mb.on{color:var(--accent,#ff8fd0);border-color:rgba(255,143,208,.45);background:rgba(255,143,208,.13);box-shadow:0 0 12px rgba(255,143,208,.18)}
.rrp-view{display:none}
.rrp-view.on{display:block}
.rrp-pad{position:relative;touch-action:none;cursor:crosshair}
.rrp-pad canvas{display:block;width:100%;height:100%}
.rrp-dot{position:absolute;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.5),inset 0 0 0 1px rgba(0,0,0,.35);pointer-events:none;left:0;top:0}
.rrp-dot.sm{width:18px;height:18px;margin:-9px 0 0 -9px}
.rrp-track{position:relative;height:28px;border-radius:14px;touch-action:none;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
.rrp-track.v{width:30px;height:auto;border-radius:15px}
.rrp-track .rrp-knob{position:absolute;top:50%;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.5);pointer-events:none;left:0}
.rrp-track.v .rrp-knob{left:50%;margin:-12px 0 0 -12px;top:0}
.rrp-lbl{font-family:var(--font-hud,monospace);font-size:9px;letter-spacing:.12em;color:#6a7590;margin:8px 2px 5px;display:flex;align-items:center;justify-content:space-between}
.rrp-lbl b{color:#c9cfe2;font-weight:600}
.rrp-srow{display:flex;align-items:center;gap:7px;margin-bottom:7px}
.rrp-srow span{width:12px;font-family:var(--font-hud,monospace);font-size:10px;font-weight:700;color:#8e97b3;text-align:center}
.rrp-srow .rrp-track{flex:1;height:26px}
.rrp-num{width:46px;height:28px;border-radius:7px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.06);color:#dde4f0;font-family:var(--font-hud,monospace);font-size:11px;text-align:center;outline:none;padding:0;touch-action:manipulation;-moz-appearance:textfield;user-select:text;-webkit-user-select:text}
.rrp-num::-webkit-inner-spin-button,.rrp-num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.rrp-num:focus{border-color:var(--accent,#ff8fd0)}
.rrp-sep{height:1px;background:rgba(255,255,255,.07);margin:3px 0 10px}
.rrp-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.rrp-c{aspect-ratio:1;border-radius:9px;border:1px solid rgba(255,255,255,.14);cursor:pointer;padding:0;position:relative;min-height:32px}
.rrp-c.cur{box-shadow:0 0 0 2px var(--accent,#ff8fd0)}
.rrp-c.add{background:rgba(255,255,255,.04);border:1px dashed rgba(255,255,255,.28);color:#c9cfe2;font-size:20px;line-height:1;display:flex;align-items:center;justify-content:center}
.rrp-del .rrp-c:not(.add)::after{content:'\\00d7';position:absolute;top:-6px;right:-6px;width:18px;height:18px;border-radius:50%;background:#ff4d7a;color:#fff;font:700 13px/18px system-ui;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.6)}
.rrp-del .rrp-c:not(.add){animation:rrp-wig .32s ease-in-out infinite alternate}
@keyframes rrp-wig{from{transform:rotate(-2deg)}to{transform:rotate(2deg)}}
.rrp-tbtn{border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#8e97b3;border-radius:6px;font:600 9px var(--font-hud,monospace);letter-spacing:.1em;padding:4px 8px;cursor:pointer}
.rrp-tbtn.on{color:#ff4d7a;border-color:rgba(255,77,122,.5)}
.rrp-recent{display:flex;gap:6px;margin-top:10px;padding-top:9px;border-top:1px solid rgba(255,255,255,.07);align-items:center;min-height:39px}
.rrp-recent .rrp-rl{font-family:var(--font-hud,monospace);font-size:8px;letter-spacing:.12em;color:#59637d;writing-mode:vertical-rl;transform:rotate(180deg)}
.rrp-recent .rrp-c{width:28px;height:28px;min-height:0;border-radius:50%;flex:0 0 auto;aspect-ratio:auto}
.rrp-recent .rrp-none{font-size:11px;color:#59637d}
`;

/* ---------- icons (own drawings) ---------- */
var IC={
  wheel:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v8.5l7.4 4.2M12 12l-7.4 4.2" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>',
  ring:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="6.2" stroke-opacity=".55"/><rect x="9.3" y="9.3" width="5.4" height="5.4" rx=".6"/></svg>',
  square:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3.5" y="4" width="12" height="16" rx="1.6"/><rect x="18" y="4" width="3" height="16" rx="1.5"/><circle cx="12" cy="8.5" r="1.7"/></svg>',
  sliders:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 6.5h16M4 12h16M4 17.5h16" stroke-opacity=".5"/><circle cx="9" cy="6.5" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="7" cy="17.5" r="2" fill="currentColor"/></svg>',
  palette:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8" fill="currentColor" fill-opacity=".35"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8" fill="currentColor" fill-opacity=".35"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>',
  close:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  drop:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5l4 4M17 3.8a2.1 2.1 0 013 3l-2.2 2.2-3-3zM15.6 8.4L7 17l-3 1 1-3 8.6-8.6"/></svg>'
};
var MODE_TITLE={wheel:'Hue wheel',ring:'Hue ring',square:'Square + hue bar',sliders:'HSV / RGB sliders',palette:'Temperature and saved swatches'};

/* ---------- state ---------- */
var H=0,S=0,V=1, target=null, origHex='#000000', mode=lsGet(LS_MODE,'wheel');
if(MODES.indexOf(mode)<0) mode='wheel';
var recent=lsGet(LS_RECENT,[]), saved=lsGet(LS_SAVED,null);
if(!Array.isArray(recent)) recent=[];
if(!Array.isArray(saved)) saved=DEFAULT_SAVED.slice();
var panel, el={}, raf=0, emitPending=false, dpr=1, discV=-1, delMode=false, kelvin=6500;

function rgbNow(){return hsv2rgb(H,S,V);}
function hexNow(){return toHex(rgbNow());}

function h(tag,cls,html){var e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;}

/* generic pointer drag: fn(x,y,rect,first) */
function drag(node,fn,end){
  node.addEventListener('pointerdown',function(e){
    if(e.button>0)return;
    e.preventDefault(); e.stopPropagation();
    try{node.setPointerCapture(e.pointerId);}catch(_){}
    var r=node.getBoundingClientRect();
    fn(e.clientX-r.left,e.clientY-r.top,r,true);
    function mv(ev){ if(ev.pointerId!==e.pointerId)return; ev.preventDefault(); var rr=node.getBoundingClientRect(); fn(ev.clientX-rr.left,ev.clientY-rr.top,rr,false); }
    function up(ev){ if(ev.pointerId!==e.pointerId)return; node.removeEventListener('pointermove',mv); node.removeEventListener('pointerup',up); node.removeEventListener('pointercancel',up); if(end)end(); }
    node.addEventListener('pointermove',mv); node.addEventListener('pointerup',up); node.addEventListener('pointercancel',up);
  });
}
function canvasFor(wrap,w,hh){
  var c=document.createElement('canvas'); c.width=Math.round(w*dpr); c.height=Math.round(hh*dpr);
  wrap.style.width=w+'px'; wrap.style.height=hh+'px'; wrap.appendChild(c); return c;
}
/* slider track: get() -> 0..1, set(t) */
function track(vertical,get,set){
  var t=h('div','rrp-track'+(vertical?' v':'')), k=h('div','rrp-knob'); t.appendChild(k);
  drag(t,function(x,y,r){
    var u=vertical?1-y/r.height:x/r.width; set(clamp(u,0,1)); changed();
  });
  t._pos=function(){var u=clamp(get(),0,1); if(vertical)k.style.top=((1-u)*100)+'%'; else k.style.left=(u*100)+'%';};
  t._knob=k; return t;
}

/* ---------- build panel ---------- */
var D=240; /* main pad size */
function build(){
  dpr=Math.min(window.devicePixelRatio||1,2);
  addCSS();
  panel=h('div'); panel.id='rrp'; panel.setAttribute('role','dialog'); panel.setAttribute('aria-label','Colour picker');
  var inner=h('div','rrp-inner'); panel.appendChild(inner);

  var head=h('div','rrp-head'); el.title=h('div','rrp-title','Colour');
  el.drop=h('button','rrp-ib',IC.drop); el.drop.title='Pick a colour from the screen'; el.drop.setAttribute('aria-label','Eyedropper');
  if(!('EyeDropper' in window)) el.drop.style.display='none';
  el.x=h('button','rrp-ib',IC.close); el.x.title='Close'; el.x.setAttribute('aria-label','Close colour picker');
  head.appendChild(el.title); head.appendChild(el.drop); head.appendChild(el.x); inner.appendChild(head);

  var prev=h('div','rrp-prev'); el.old=h('button','rrp-old'); el.old.title='Original colour (tap to revert)'; el.old.setAttribute('aria-label','Revert to original colour');
  el.newc=h('div','rrp-new'); el.hex=h('input','rrp-hex'); el.hex.type='text'; el.hex.maxLength=7; el.hex.spellcheck=false; el.hex.autocomplete='off'; el.hex.setAttribute('aria-label','Hex colour');
  el.newc.appendChild(el.hex); prev.appendChild(el.old); prev.appendChild(el.newc); inner.appendChild(prev);

  var body=h('div','rrp-body'), main=h('div','rrp-main'), modes=h('div','rrp-modes');
  body.appendChild(main); body.appendChild(modes); inner.appendChild(body);
  el.views={}; el.mb={};
  MODES.forEach(function(m){
    var v=h('div','rrp-view'); v.dataset.m=m; main.appendChild(v); el.views[m]=v;
    var b=h('button','rrp-mb',IC[m]); b.title=MODE_TITLE[m]; b.setAttribute('aria-label',MODE_TITLE[m]);
    b.addEventListener('click',function(){setMode(m);}); modes.appendChild(b); el.mb[m]=b;
  });

  /* 1. wheel: disc (hue angle, saturation radius) + value slider */
  var wp=h('div','rrp-pad'); el.disc=canvasFor(wp,D,D); el.discDot=h('div','rrp-dot'); wp.appendChild(el.discDot);
  drag(wp,function(x,y){var dx=x-D/2,dy=y-D/2,r=Math.hypot(dx,dy); H=(Math.atan2(dy,dx)*180/Math.PI+360)%360; S=clamp(r/(D/2-2),0,1); changed();});
  el.views.wheel.appendChild(wp);
  el.views.wheel.appendChild(h('div','rrp-lbl','<span>VALUE</span>'));
  el.wV=track(false,function(){return V;},function(t){V=t;}); el.views.wheel.appendChild(el.wV);

  /* 2. ring: hue ring with saturation/value square inside */
  var rp=h('div','rrp-pad'); el.ring=canvasFor(rp,D,D); el.ringDot=h('div','rrp-dot sm'); el.ringSq=h('div','rrp-dot'); rp.appendChild(el.ringDot); rp.appendChild(el.ringSq);
  var RW=22, Ri=D/2-RW-2, side=Math.floor((Ri-6)*Math.SQRT2), sq0=(D-side)/2; el.ringGeo={RW:RW,Ri:Ri,side:side,sq0:sq0};
  var ringPart=0;
  drag(rp,function(x,y,r,first){
    var dx=x-D/2,dy=y-D/2;
    if(first) ringPart=Math.hypot(dx,dy)>Ri-2?1:2;
    if(ringPart===1){H=(Math.atan2(dy,dx)*180/Math.PI+360)%360;}
    else{S=clamp((x-sq0)/side,0,1); V=clamp(1-(y-sq0)/side,0,1);}
    changed();
  });
  el.views.ring.appendChild(rp);

  /* 3. square: SV square + vertical hue bar */
  var SQW=D-38, row=h('div'); row.style.cssText='display:flex;gap:8px';
  var sp=h('div','rrp-pad'); el.sq=canvasFor(sp,SQW,D); el.sqDot=h('div','rrp-dot'); sp.appendChild(el.sqDot);
  drag(sp,function(x,y,r){S=clamp(x/r.width,0,1); V=clamp(1-y/r.height,0,1); changed();});
  el.hueBar=track(true,function(){return 1-H/360;},function(t){H=(1-t)*359.999;}); el.hueBar.style.height=D+'px';
  el.hueBar.style.background='linear-gradient(to bottom,#f00,#f0f 16.7%,#00f 33.3%,#0ff 50%,#0f0 66.7%,#ff0 83.3%,#f00)';
  row.appendChild(sp); row.appendChild(el.hueBar); el.views.square.appendChild(row);
  el.sqW=SQW;

  /* 4. sliders: HSV and RGB */
  el.sl={};
  var defs=[['H',function(){return H/360;},function(t){H=t*359.999;},360],
            ['S',function(){return S;},function(t){S=t;},100],
            ['V',function(){return V;},function(t){V=t;},100],
            null,
            ['R',function(){return rgbNow()[0];},function(t){setRGBch(0,t);},255],
            ['G',function(){return rgbNow()[1];},function(t){setRGBch(1,t);},255],
            ['B',function(){return rgbNow()[2];},function(t){setRGBch(2,t);},255]];
  defs.forEach(function(d){
    if(!d){el.views.sliders.appendChild(h('div','rrp-sep'));return;}
    var r=h('div','rrp-srow'), lab=h('span',null,d[0]), t=track(false,d[1],d[2]), n=h('input','rrp-num');
    n.type='number'; n.inputMode='numeric'; n.min=0; n.max=d[3]; n.step=1; n.setAttribute('aria-label',d[0]);
    n.addEventListener('input',function(){var x=parseFloat(n.value); if(isNaN(x))return; d[2](clamp(x/d[3],0,1)); changed(n);});
    n.addEventListener('blur',function(){refresh();});
    r.appendChild(lab); r.appendChild(t); r.appendChild(n); el.views.sliders.appendChild(r);
    el.sl[d[0]]={t:t,n:n,max:d[3],get:d[1]};
  });

  /* 5. palette: colour temperature + saved swatches */
  var pv=el.views.palette;
  el.kLbl=h('div','rrp-lbl','<span>TEMPERATURE</span><b>6500 K</b>'); pv.appendChild(el.kLbl);
  var KMIN=1500,KMAX=12000;
  el.kT=track(false,function(){return (kelvin-KMIN)/(KMAX-KMIN);},function(t){
    kelvin=Math.round((KMIN+t*(KMAX-KMIN))/50)*50; var c=kelvin2rgb(kelvin), hv=rgb2hsv(c[0],c[1],c[2]);
    H=hv[0]; S=hv[1]; if(V<0.05)V=1;
    el.kLbl.querySelector('b').textContent=kelvin+' K';
  });
  var kg=[];for(var k=0;k<=10;k++){kg.push(toHex(kelvin2rgb(KMIN+k*(KMAX-KMIN)/10)));}
  el.kT.style.background='linear-gradient(to right,'+kg.join(',')+')';
  pv.appendChild(el.kT);
  var sh=h('div','rrp-lbl','<span>SAVED</span>'); el.delBtn=h('button','rrp-tbtn','EDIT'); sh.appendChild(el.delBtn); pv.appendChild(sh);
  el.delBtn.addEventListener('click',function(){delMode=!delMode; el.delBtn.classList.toggle('on',delMode); el.delBtn.textContent=delMode?'DONE':'EDIT'; renderSaved();});
  el.grid=h('div','rrp-grid'); pv.appendChild(el.grid);

  el.recent=h('div','rrp-recent'); inner.appendChild(el.recent);

  /* wiring */
  el.x.addEventListener('click',close);
  el.old.addEventListener('click',function(){var c=parseHex(origHex); if(c){setFromRGB(c); changed();}});
  el.hex.addEventListener('input',function(){
    var c=parseHex(el.hex.value); el.hex.classList.toggle('bad',!c && el.hex.value.replace('#','').length>0);
    if(c && /^#?[0-9a-f]{6}$/i.test(el.hex.value.trim())){setFromRGB(c); changed(el.hex);}
  });
  el.hex.addEventListener('keydown',function(e){if(e.key==='Enter'){var c=parseHex(el.hex.value); if(c){setFromRGB(c); changed();} el.hex.blur();}});
  el.hex.addEventListener('blur',function(){var c=parseHex(el.hex.value); if(c){setFromRGB(c); changed();} else refresh(); el.hex.classList.remove('bad');});
  el.drop.addEventListener('click',function(){
    if(!('EyeDropper' in window))return;
    try{ new window.EyeDropper().open().then(function(r){var c=parseHex(r&&r.sRGBHex); if(c){setFromRGB(c); changed();}}).catch(function(){}); }catch(e){}
  });
  panel.addEventListener('wheel',function(e){e.stopPropagation();},{passive:true});
  document.body.appendChild(panel);

  drawRing();
  document.addEventListener('pointerdown',function(e){
    if(!target||!panel.classList.contains('show'))return;
    if(panel.contains(e.target)||(e.target.closest&&e.target.closest('.rrp-sw')))return;
    close();
  },true);
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&target)close();});
  window.addEventListener('resize',function(){if(target)place();});
}

function setRGBch(i,t){var c=rgbNow(); c[i]=t; var hv=rgb2hsv(c[0],c[1],c[2]); if(hv[2]>0&&hv[1]>0)H=hv[0]; S=hv[1]; V=hv[2];}
function setFromRGB(c){var hv=rgb2hsv(c[0],c[1],c[2]); if(hv[1]>0.0001&&hv[2]>0.0001)H=hv[0]; S=hv[1]; V=hv[2];}

/* ---------- drawing ---------- */
function drawDisc(){
  if(discV===V)return; discV=V;
  var c=el.disc, w=c.width, ctx=c.getContext('2d'), img=ctx.createImageData(w,w), d=img.data, R=w/2-2*dpr, cx=w/2;
  for(var y=0;y<w;y++)for(var x=0;x<w;x++){
    var dx=x+.5-cx, dy=y+.5-cx, r=Math.sqrt(dx*dx+dy*dy), i=(y*w+x)*4;
    if(r>R+1)continue;
    var hh=Math.atan2(dy,dx)*180/Math.PI, rgb=hsv2rgb(hh,Math.min(r/R,1),V);
    d[i]=rgb[0]*255; d[i+1]=rgb[1]*255; d[i+2]=rgb[2]*255; d[i+3]=255*clamp(R+1-r,0,1);
  }
  ctx.putImageData(img,0,0);
  ctx.beginPath(); ctx.arc(cx,cx,R,0,Math.PI*2); ctx.lineWidth=1*dpr; ctx.strokeStyle='rgba(255,255,255,.16)'; ctx.stroke();
}
function drawRing(){
  var c=el.ring, w=c.width, ctx=c.getContext('2d'), img=ctx.createImageData(w,w), d=img.data, g=el.ringGeo;
  var Ro=(D/2-2)*dpr, Ri=g.Ri*dpr, cx=w/2;
  for(var y=0;y<w;y++)for(var x=0;x<w;x++){
    var dx=x+.5-cx, dy=y+.5-cx, r=Math.sqrt(dx*dx+dy*dy), i=(y*w+x)*4;
    if(r>Ro+1||r<Ri-1)continue;
    var rgb=hsv2rgb(Math.atan2(dy,dx)*180/Math.PI,1,1);
    d[i]=rgb[0]*255; d[i+1]=rgb[1]*255; d[i+2]=rgb[2]*255; d[i+3]=255*Math.min(clamp(Ro+1-r,0,1),clamp(r-Ri+1,0,1));
  }
  ctx.putImageData(img,0,0);
  el.ringImg=ctx.getImageData(0,0,w,w);
}
function svFill(ctx,x0,y0,w,hh,hue){
  var base=hsv2rgb(hue,1,1); ctx.fillStyle=css(base); ctx.fillRect(x0,y0,w,hh);
  var g1=ctx.createLinearGradient(x0,0,x0+w,0); g1.addColorStop(0,'#fff'); g1.addColorStop(1,'rgba(255,255,255,0)'); ctx.fillStyle=g1; ctx.fillRect(x0,y0,w,hh);
  var g2=ctx.createLinearGradient(0,y0,0,y0+hh); g2.addColorStop(0,'rgba(0,0,0,0)'); g2.addColorStop(1,'#000'); ctx.fillStyle=g2; ctx.fillRect(x0,y0,w,hh);
}
function roundRect(ctx,x,y,w,hh,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+hh,r);ctx.arcTo(x+w,y+hh,x,y+hh,r);ctx.arcTo(x,y+hh,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
function drawRingSq(){
  var c=el.ring, ctx=c.getContext('2d'), g=el.ringGeo;
  ctx.putImageData(el.ringImg,0,0);
  ctx.save(); roundRect(ctx,g.sq0*dpr,g.sq0*dpr,g.side*dpr,g.side*dpr,6*dpr); ctx.clip();
  svFill(ctx,g.sq0*dpr,g.sq0*dpr,g.side*dpr,g.side*dpr,H); ctx.restore();
}
function drawSq(){
  var c=el.sq, ctx=c.getContext('2d'); ctx.clearRect(0,0,c.width,c.height);
  ctx.save(); roundRect(ctx,0,0,c.width,c.height,10*dpr); ctx.clip(); svFill(ctx,0,0,c.width,c.height,H); ctx.restore();
}

function grad(stops){return 'linear-gradient(to right,'+stops.join(',')+')';}
function refresh(skip){
  var rgb=rgbNow(), hex=toHex(rgb), col=css(rgb);
  el.newc.style.background=col; el.newc.classList.toggle('lt',luma(rgb)>0.62);
  if(skip!==el.hex){el.hex.value=hex.toUpperCase(); el.hex.classList.remove('bad');}
  el.old.style.background=origHex;
  var rad, a=H*Math.PI/180;
  if(mode==='wheel'){
    drawDisc(); rad=S*(D/2-2);
    el.discDot.style.left=(D/2+Math.cos(a)*rad)+'px'; el.discDot.style.top=(D/2+Math.sin(a)*rad)+'px'; el.discDot.style.background=col;
    el.wV.style.background=grad([ '#000', css(hsv2rgb(H,S,1)) ]); el.wV._pos(); el.wV._knob.style.background=col;
  } else if(mode==='ring'){
    drawRingSq(); var g=el.ringGeo, rm=(D/2-2+g.Ri)/2;
    el.ringDot.style.left=(D/2+Math.cos(a)*rm)+'px'; el.ringDot.style.top=(D/2+Math.sin(a)*rm)+'px'; el.ringDot.style.background=css(hsv2rgb(H,1,1));
    el.ringSq.style.left=(g.sq0+S*g.side)+'px'; el.ringSq.style.top=(g.sq0+(1-V)*g.side)+'px'; el.ringSq.style.background=col;
  } else if(mode==='square'){
    drawSq(); el.sqDot.style.left=(S*el.sqW)+'px'; el.sqDot.style.top=((1-V)*D)+'px'; el.sqDot.style.background=col;
    el.hueBar._pos(); el.hueBar._knob.style.background=css(hsv2rgb(H,1,1));
  } else if(mode==='sliders'){
    var hs=[];for(var i=0;i<=6;i++)hs.push(css(hsv2rgb(i*60,Math.max(S,.15),Math.max(V,.25))));
    el.sl.H.t.style.background=grad(hs);
    el.sl.S.t.style.background=grad([css(hsv2rgb(H,0,V)),css(hsv2rgb(H,1,V))]);
    el.sl.V.t.style.background=grad(['#000',css(hsv2rgb(H,S,1))]);
    el.sl.R.t.style.background=grad([css([0,rgb[1],rgb[2]]),css([1,rgb[1],rgb[2]])]);
    el.sl.G.t.style.background=grad([css([rgb[0],0,rgb[2]]),css([rgb[0],1,rgb[2]])]);
    el.sl.B.t.style.background=grad([css([rgb[0],rgb[1],0]),css([rgb[0],rgb[1],1])]);
    Object.keys(el.sl).forEach(function(k){var s=el.sl[k]; s.t._pos(); s.t._knob.style.background=col; if(skip!==s.n)s.n.value=Math.round(s.get()*s.max);});
  } else if(mode==='palette'){
    el.kT._pos(); el.kT._knob.style.background=toHex(kelvin2rgb(kelvin));
    var cur=hex; el.grid.querySelectorAll('.rrp-c[data-c]').forEach(function(b){b.classList.toggle('cur',b.dataset.c===cur);});
  }
  el.recent.querySelectorAll('.rrp-c').forEach(function(b){b.classList.toggle('cur',b.dataset.c===hex);});
}
function renderSaved(){
  el.grid.innerHTML=''; el.grid.classList.toggle('rrp-del',delMode);
  saved.forEach(function(c,i){
    var b=h('button','rrp-c'); b.style.background=c; b.dataset.c=c; b.title=c.toUpperCase(); b.setAttribute('aria-label','Saved colour '+c);
    b.addEventListener('click',function(){
      if(delMode){saved.splice(i,1); lsSet(LS_SAVED,saved); renderSaved(); return;}
      var rgb=parseHex(c); if(rgb){setFromRGB(rgb); changed();}
    });
    el.grid.appendChild(b);
  });
  if(!delMode){
    var a=h('button','rrp-c add','+'); a.title='Save the current colour'; a.setAttribute('aria-label','Save the current colour');
    a.addEventListener('click',function(){var c=hexNow(); saved=saved.filter(function(x){return x!==c;}); saved.push(c); if(saved.length>35)saved.shift(); lsSet(LS_SAVED,saved); renderSaved(); refresh();});
    el.grid.appendChild(a);
  }
}
function renderRecent(){
  el.recent.innerHTML=''; var l=h('span','rrp-rl','RECENT'); el.recent.appendChild(l);
  if(!recent.length){el.recent.appendChild(h('span','rrp-none','Colours you pick will appear here'));return;}
  recent.slice(0,8).forEach(function(c){
    var b=h('button','rrp-c'); b.style.background=c; b.dataset.c=c; b.title=c.toUpperCase(); b.setAttribute('aria-label','Recent colour '+c);
    b.addEventListener('click',function(){var rgb=parseHex(c); if(rgb){setFromRGB(rgb); changed();}});
    el.recent.appendChild(b);
  });
}

/* ---------- apply to the hidden input (throttled to one per frame) ---------- */
function changed(skip){
  refresh(skip);
  if(!target)return;
  var hx=hexNow();
  VALUE.set.call(target,hx); syncSwatch(target);
  if(!emitPending){emitPending=true; raf=requestAnimationFrame(function(){emitPending=false; if(target)target.dispatchEvent(new Event('input',{bubbles:true}));});}
}

function setMode(m){
  mode=m; lsSet(LS_MODE,m);
  MODES.forEach(function(k){el.views[k].classList.toggle('on',k===m); el.mb[k].classList.toggle('on',k===m); el.mb[k].setAttribute('aria-pressed',k===m);});
  if(m==='palette')renderSaved();
  refresh(); if(target)place();
}

function labelFor(inp){
  var row=inp.closest('.cr'), lab=row&&row.querySelector('label');
  return (lab&&lab.textContent.trim())||inp.getAttribute('aria-label')||inp.id||'Colour';
}
function place(){
  var sw=target&&target._rrpSw; if(!sw)return;
  var vw=window.innerWidth, vh=window.innerHeight;
  if(vw<600){panel.classList.add('sheet'); panel.style.left=''; panel.style.top=''; return;}
  panel.classList.remove('sheet');
  var r=sw.getBoundingClientRect(), pw=panel.offsetWidth, ph=panel.offsetHeight;
  var sb=document.getElementById('sidebar'), sr=sb&&sb.getBoundingClientRect();
  var left=(sr&&sr.right>0&&r.left<sr.right?sr.right:r.right)+12;
  if(left+pw>vw-8) left=Math.max(8,r.left-pw-12);
  if(left+pw>vw-8) left=Math.max(8,vw-pw-8);
  var top=clamp(r.top+r.height/2-ph*0.35,8,Math.max(8,vh-ph-8));
  panel.style.left=left+'px'; panel.style.top=top+'px';
}
function open(inp){
  if(target===inp){close();return;}
  if(target)close(true);
  if(!panel)build();
  target=inp; origHex=(VALUE.get.call(inp)||'#000000').toLowerCase();
  var c=parseHex(origHex)||[0,0,0]; setFromRGB(c); discV=-1;
  el.title.textContent=labelFor(inp);
  delMode=false; el.delBtn.classList.remove('on'); el.delBtn.textContent='EDIT';
  renderRecent(); setMode(mode);
  document.querySelectorAll('.rrp-sw.open').forEach(function(s){s.classList.remove('open');});
  inp._rrpSw.classList.add('open');
  panel.classList.add('show'); place();
}
function close(silent){
  if(!target)return;
  var inp=target, hx=VALUE.get.call(inp).toLowerCase();
  if(emitPending){cancelAnimationFrame(raf); emitPending=false; inp.dispatchEvent(new Event('input',{bubbles:true}));}
  if(hx!==origHex){
    inp.dispatchEvent(new Event('change',{bubbles:true}));
    recent=[hx].concat(recent.filter(function(x){return x!==hx;})).slice(0,12); lsSet(LS_RECENT,recent);
  }
  if(inp._rrpSw)inp._rrpSw.classList.remove('open');
  target=null; panel.classList.remove('show');
  if(document.activeElement&&panel.contains(document.activeElement))document.activeElement.blur();
}

/* ---------- swatches replace the native inputs ---------- */
function syncSwatch(inp){ if(inp._rrpSw) inp._rrpSw.style.background=VALUE.get.call(inp); }
function attach(inp){
  if(inp._rrpSw)return;
  var sw=document.createElement('button'); sw.type='button'; sw.className='rrp-sw';
  sw.setAttribute('aria-label',labelFor(inp)+' colour'); sw.title=labelFor(inp);
  inp._rrpSw=sw; inp.style.display='none'; inp.tabIndex=-1;
  inp.parentNode.insertBefore(sw,inp.nextSibling);
  /* keep the swatch (and an open picker) in step when the app sets .value itself, e.g. colour presets */
  Object.defineProperty(inp,'value',{configurable:true,
    get:function(){return VALUE.get.call(this);},
    set:function(v){VALUE.set.call(this,v); syncSwatch(this); if(target===this&&panel){var c=parseHex(VALUE.get.call(this)); if(c){setFromRGB(c); refresh();}}}});
  sw.addEventListener('click',function(e){e.preventDefault(); open(inp);});
  syncSwatch(inp);
}
/* The styles go in at load: the swatches need them before the picker first opens
   (without them iOS draws each swatch as an empty dot until then). */
function addCSS(){
  if(document.getElementById('rrp-css'))return;
  var st=document.createElement('style'); st.id='rrp-css'; st.textContent=CSS; document.head.appendChild(st);
}
function init(){
  addCSS();
  document.querySelectorAll('input[type=color]').forEach(attach);
  new MutationObserver(function(){document.querySelectorAll('input[type=color]').forEach(attach);})
    .observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init); else init();
window.RRPicker={open:function(id){var i=document.getElementById(id); if(i){if(!i._rrpSw)attach(i); open(i);}},close:close,
  _state:function(){return {h:H,s:S,v:V,hex:hexNow(),mode:mode,target:target&&target.id};}};
})();

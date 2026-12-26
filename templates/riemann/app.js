/* Zeta Arc Edge: 3D views, readouts and the Solve drawer.
   Views: Strip (|zeta| over the critical strip, zeros on Re s = 1/2), Staircase (zero waves rebuilding the primes),
   Arc Edge (each zero as a turning arrow, measured in eighth-turns with Justin Craig Venable's Arc Edge measure),
   Off the line (what one zero off the line would do). */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const M = window.ZetaMath, AE = M.ArcEdge, BEACON = window.ZetaBeacon || { track() {} };
const $ = (s, r = document) => r.querySelector(s);
const fmt = (v, d = 2) => (v == null || !isFinite(v)) ? "–" : Math.abs(v) >= 1e6 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const int = v => Math.round(v).toLocaleString("en-US");
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

let ZEROS = [];
const zerosReady = fetch("zeros.json").then(r => r.json()).then(z => { ZEROS = z; }).catch(() => { ZEROS = M.findZeros(1, 400); });

/* ---------------- renderer, camera ---------------- */
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setClearColor(0x05080f, 1);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x05080f, 0.022);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxDistance = 70; controls.minDistance = 3;

/* ---------------- particles ---------------- */
const VS = `attribute vec3 color; attribute float size; uniform float uTime, uPx; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); float tw = .82 + .18*sin(uTime*2.1 + position.x*3.7 + position.z*2.3);
 vC = color; vA = tw; gl_PointSize = size * uPx * (60. / max(.5, -mv.z)); gl_Position = projectionMatrix * mv; }`;
const FS = `varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord - .5; float d = length(p); if (d > .5) discard;
 float a = smoothstep(.5, .0, d); a = a*a*.85 + smoothstep(.16,.0,d)*.6; gl_FragColor = vec4(vC * vA, a); }`;
const uniforms = { uTime: { value: 0 }, uPx: { value: 1 } };
function cloud(max, parent) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), size = new Float32Array(max);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("size", new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; parent.add(pts);
  let n = 0;
  return {
    pts, get n() { return n; },
    reset() { n = 0; },
    add(x, y, z, r, gg, b, s) { if (n >= max) return; const i = n * 3; pos[i] = x; pos[i + 1] = y; pos[i + 2] = z; col[i] = r; col[i + 1] = gg; col[i + 2] = b; size[n] = s; n++; },
    commit() { g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.size.needsUpdate = true; }
  };
}
const C = { gold: [0.96, 0.76, 0.32], cyan: [0.4, 0.89, 1], coral: [1, 0.43, 0.36], white: [0.86, 0.92, 1], dim: [0.25, 0.38, 0.55], prime: [1, 0.89, 0.48] };
function hue(h, s, l) { const c = new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l); return [c.r, c.g, c.b]; }

/* ---------------- floating tags (HTML anchored to 3D points) ---------------- */
const tagLayer = $("#tags"); const tagPool = []; let tagsUsed = 0;
const v3 = new THREE.Vector3();
function tag(x, y, z, text, cls) {
  let el = tagPool[tagsUsed]; if (!el) { el = document.createElement("div"); tagLayer.appendChild(el); tagPool.push(el); }
  el.className = "tag" + (cls ? " " + cls : ""); if (el.textContent !== text) el.textContent = text;
  el._p = [x, y, z]; el.style.display = ""; tagsUsed++;
}
function placeTags(group) {
  for (let i = 0; i < tagsUsed; i++) {
    const el = tagPool[i]; v3.set(el._p[0], el._p[1], el._p[2]); group.localToWorld(v3); v3.project(camera);
    if (v3.z > 1 || v3.z < -1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.visibility = "hidden"; continue; }
    el.style.visibility = ""; el.style.transform = `translate(${(v3.x * 0.5 + 0.5) * innerWidth}px, ${(-v3.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, ${el.classList.contains("p") ? "30%" : "-140%"})`;
  }
  for (let i = tagsUsed; i < tagPool.length; i++) tagPool[i].style.display = "none";
}

/* ---------------- UI plumbing ---------------- */
const sliderBox = $("#sliders");
function sliders(defs) {
  sliderBox.innerHTML = "";
  return defs.map(d => {
    const l = document.createElement("label"); const id = "s_" + d.key;
    l.innerHTML = `<span>${d.label}</span><b id="${id}v"></b><input id="${id}" type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${d.value}" aria-label="${d.label}">`;
    sliderBox.appendChild(l); const inp = l.querySelector("input"), out = l.querySelector("b");
    const show = () => { out.textContent = d.show ? d.show(+inp.value) : inp.value; };
    inp.addEventListener("input", () => { show(); d.on(+inp.value, true); settle(); }); show();
    return inp;
  });
}
function readout(title, lead, rows) {
  $("#readTitle").textContent = title; $("#readLead").textContent = lead;
  $("#readList").innerHTML = rows.map(r => `<dt>${r[0]}</dt><dd class="${r[2] || ""}">${r[1]}</dd>`).join("");
}
let settleT = 0; function settle() { clearTimeout(settleT); settleT = setTimeout(() => BEACON.track(mode, VIEW[mode].stats ? VIEW[mode].stats() : {}), 1500); }

/* =================================================================== STRIP */
const strip = (() => {
  const G = new THREE.Group(); scene.add(G);
  const field = cloud(70000, G), beads = cloud(3000, G), lines = cloud(6000, G);
  const NS = 73, NT = 361, SPAN = 40, SX = 6, SZ = 0.5;
  /* columns crowd toward Re s = 1/2 so the trenches the zeros cut stay visible */
  const sig = i => { const u = 2 * i / (NS - 1) - 1; return 0.5 + Math.sign(u) * Math.pow(Math.abs(u), 1.7); };
  let t0 = 0, hScale = 1, busy = 0, inView = [];
  function compute() {
    const my = ++busy, tMax = t0 + SPAN, n = Math.min(300, Math.ceil(40 + 1.35 * tMax));
    // Borwein weights for eta, shared by every point of the grid
    const d = new Float64Array(n + 1); let t = 1, acc = 0;
    for (let i = 0; i <= n; i++) { if (i > 0) t *= 4 * (n + i - 1) * (n - i + 1) / ((2 * i - 1) * (2 * i)); acc += t; d[i] = acc; }
    const dn = d[n], w = new Float64Array(n), lk = new Float64Array(n);
    for (let k = 0; k < n; k++) { w[k] = (k % 2 ? -1 : 1) * (d[k] - dn); lk[k] = Math.log(k + 1); }
    const ex = new Float64Array(NS * n); for (let i = 0; i < NS; i++) for (let k = 0; k < n; k++) ex[i * n + k] = w[k] * Math.exp(-sig(i) * lk[k]);
    const cs = new Float64Array(n), sn = new Float64Array(n);
    field.reset(); let row = 0;
    const step = () => {
      if (my !== busy) return;
      const end = Math.min(NT, row + 60);
      for (; row < end; row++) {
        const tt = t0 + SPAN * row / (NT - 1);
        for (let k = 0; k < n; k++) { cs[k] = Math.cos(tt * lk[k]); sn[k] = -Math.sin(tt * lk[k]); }
        for (let i = 0; i < NS; i++) {
          let re = 0, im = 0; const o = i * n;
          for (let k = 0; k < n; k++) { const e = ex[o + k]; re += e * cs[k]; im += e * sn[k]; }
          re = -re / dn; im = -im / dn;
          const s0 = sig(i), m2 = Math.exp((1 - s0) * Math.LN2), a2 = -tt * Math.LN2, qr = 1 - m2 * Math.cos(a2), qi = -m2 * Math.sin(a2), qd = qr * qr + qi * qi;
          const zr = (re * qr + im * qi) / qd, zi = (im * qr - re * qi) / qd, mag = Math.hypot(zr, zi);
          const h = Math.max(-3.4, Math.min(2.6, Math.log(mag + 1e-12)));
          const ph = Math.atan2(zi, zr) / (2 * Math.PI), onLine = Math.abs(s0 - 0.5) < 1e-9, edge = Math.abs(s0) < 1e-9 || Math.abs(s0 - 1) < 1e-9;
          const L = 0.28 + 0.3 * (h + 3.4) / 6;
          const low = Math.max(0, -h - 1.2) / 2.2, c = hue(0.55 + ph * 0.5, 0.7, L + low * 0.25);
          field.add((s0 - 0.5) * SX, h * hScale * 1.15, -(tt - t0) * SZ, c[0], c[1], c[2], onLine ? 1.7 : edge ? 1.4 : 1.15);
        }
      }
      field.commit();
      if (row < NT) setTimeout(step, 0);
    };
    step();
    // zeros, critical line, strip edges
    beads.reset(); lines.reset(); inView = [];
    const fy = -3.4 * hScale * 1.15 - 0.05;
    for (const g of ZEROS) if (g >= t0 && g <= tMax) {
      inView.push(g); const z = -(g - t0) * SZ; beads.add(0, fy, z, ...C.cyan, 5.5); beads.add(0, fy, z, 1, 1, 1, 1.8);
      for (let j = 0; j < 40; j++) beads.add(0, fy + j * 0.12, z, ...C.cyan, 1.6 * (1 - j / 44)); // a beam rising out of the trench
    }
    beads.commit();
    for (let j = 0; j <= 600; j++) { const z = -SPAN * SZ * j / 600; lines.add(0, -3.95, z, ...C.gold, 1.1); lines.add(-0.5 * SX, -3.95, z, ...C.dim, 0.8); lines.add(0.5 * SX, -3.95, z, ...C.dim, 0.8); }
    for (let i = 0; i <= 120; i++) { const x = -SX * 1.0 + 2 * SX * i / 120; lines.add(x, -3.95, 0, ...C.dim, 0.7); }
    lines.commit();
  }
  return {
    G, cam: { p: [11, 5.5, 7], t: [0, -1.6, -10] },
    enter() {
      sliders([
        { key: "t0", label: "Height on the line, t", min: 0, max: 140, step: 1, value: t0, show: v => v + " to " + (v + SPAN), on: v => { t0 = v; compute(); this.read(); } },
        { key: "h", label: "Height scale", min: 0.4, max: 1.6, step: 0.05, value: hScale, show: v => v.toFixed(2) + "×", on: v => { hScale = v; compute(); } }
      ]);
      compute(); this.read();
    },
    read() {
      const near = inView[0];
      readout("Critical strip", "Height is ln|ζ(s)| across 0 ≤ Re s ≤ 1, colour is its phase. Every place the surface drops to the floor is a zero, and every one sits on the gold line Re s = ½.", [
        ["Window", "t = " + t0 + " to " + (t0 + SPAN)],
        ["Zeros in view", String(inView.length), "cy"],
        ["Off the line", "0", "hi"],
        ["First here", near ? "½ + " + near.toFixed(6) + "i" : "–", "cy"],
        ["Expected count to t", fmt(M.Nsmooth(t0 + SPAN), 1)],
        ["Zeros ever checked", "> 10 trillion, all on ½"]
      ]);
    },
    tags() {
      const fy = -3.4 * hScale * 1.15 - 0.05;
      inView.slice(0, 10).forEach((g, i) => tag(0, fy, -(g - t0) * SZ, (i === 0 ? "ζ = 0 at ½ + " : "") + g.toFixed(4) + "i"));
      const zf = -SPAN * SZ - 0.6; tag(0, -3.95, zf, "Re s = ½", "g"); tag(-0.5 * SX, -3.95, zf, "Re s = 0"); tag(0.5 * SX, -3.95, zf, "Re s = 1");
    },
    stats: () => ({ t0, t1: t0 + SPAN, found: inView.length })
  };
})();

/* =================================================================== STAIRCASE (+ Off the line uses the same plot) */
function staircaseView(off) {
  const G = new THREE.Group(); scene.add(G);
  const exact = cloud(30000, G), approx = cloud(30000, G), waves = cloud(60000, G), axis = cloud(4000, G);
  let N = off ? 20 : 20, X = off ? 400 : 60, beta = 0.5, shown = 0;
  const W = 18, H = 8, waveCount = 16;
  const sx = x => -W / 2 + W * (x - 1) / (X - 1);
  let err = 0, errExact = 0, envB = 0, envH = 0, primesShown = [];
  function build() {
    M.sieve(Math.max(1000, Math.ceil(X) + 1));
    exact.reset(); approx.reset(); waves.reset(); axis.reset();
    const S = 900, betaOf = k => (off && k === 0 ? beta : 0.5);
    let yMax = 1; const vals = [];
    for (let i = 0; i <= S; i++) {
      const x = 1.0001 + (X - 1.0001) * i / S, ex = M.psiExact(x), ap = M.psiFromZeros(x, ZEROS, N, betaOf);
      vals.push([x, ex, ap]);
    }
    if (off) { // plot the oscillating part: psi - x
      vals.forEach(v => { v[1] -= v[0]; v[2] -= v[0]; yMax = Math.max(yMax, Math.abs(v[1]), Math.abs(v[2]), 2.2 * Math.pow(v[0], beta) / Math.hypot(beta, ZEROS[0])); });
    } else vals.forEach(v => yMax = Math.max(yMax, v[1], v[2]));
    const sy = y => off ? (y / yMax) * H * 0.5 : -H / 2 + H * y / yMax;
    let se = 0; err = 0; errExact = 0;
    vals.forEach(([x, ex, ap], i) => {
      exact.add(sx(x), sy(ex), 0, ...C.white, 1.25);
      approx.add(sx(x), sy(ap), 0.02, ...C.gold, 1.6);
      if (i % 2 === 0) approx.add(sx(x), sy(ap), 0.02, 1, 0.95, 0.7, 0.7);
      se += Math.abs(ex - ap);
    });
    err = se / vals.length;
    if (off) { // envelopes: x^(1/2) (what RH allows) and x^beta (one zero off the line)
      for (let i = 0; i <= 500; i++) {
        const x = 1 + (X - 1) * i / 500, a = 2 * Math.sqrt(x) / Math.hypot(0.5, ZEROS[0]), b = 2 * Math.pow(x, beta) / Math.hypot(beta, ZEROS[0]);
        axis.add(sx(x), sy(a), -0.3, ...C.cyan, 0.9); axis.add(sx(x), sy(-a), -0.3, ...C.cyan, 0.9);
        if (beta > 0.501) { axis.add(sx(x), sy(b), -0.3, ...C.coral, 1.1); axis.add(sx(x), sy(-b), -0.3, ...C.coral, 1.1); }
      }
      envH = 2 * Math.sqrt(X) / Math.hypot(0.5, ZEROS[0]); envB = 2 * Math.pow(X, beta) / Math.hypot(beta, ZEROS[0]);
    }
    // the zero waves, each on its own layer behind the sum, like strings
    const nw = Math.min(N, waveCount);
    for (let k = 0; k < nw; k++) {
      const z = -1.1 * (k + 1), b = betaOf(k), fade = 1 - k / (waveCount + 4), amp = off ? H * 0.32 / Math.pow(X, b) * Math.hypot(b, ZEROS[k]) / 2 : 0.9;
      const col = off && k === 0 && beta > 0.501 ? C.coral : C.coral.map(c => c * (0.55 + 0.45 * fade));
      for (let i = 0; i <= 700; i++) {
        const x = 1.0001 + (X - 1.0001) * i / 700, wv = M.zeroWave(x, ZEROS[k], b);
        const y = off ? wv * amp : wv / (2 * Math.sqrt(x) / Math.hypot(0.5, ZEROS[k])) * amp;
        waves.add(sx(x), y + (off ? 0 : -H / 2 - 1.4 - 0.0), z, ...col, 1.05);
      }
      waves.add(-W / 2 - 0.4, off ? 0 : -H / 2 - 1.4, z, ...C.coral, 4.2);
    }
    // axis and primes
    for (let i = 0; i <= 400; i++) axis.add(-W / 2 + W * i / 400, off ? 0 : -H / 2, 0, ...C.dim, 0.8);
    primesShown = M.primes().filter(p => p <= X);
    primesShown.forEach(p => axis.add(sx(p), off ? 0 : -H / 2, 0.05, ...C.prime, primesShown.length > 120 ? 1.4 : 2.6));
    exact.commit(); approx.commit(); waves.commit(); axis.commit();
    shown = nw;
  }
  return {
    G, cam: off ? { p: [3, 2.5, 15], t: [0, 0, -3] } : { p: [-6, 3, 14], t: [0, -1.5, -4] },
    enter() {
      const defs = [
        { key: "N", label: off ? "Zeros used" : "Zeros used, N", min: 0, max: 500, step: 1, value: N, on: v => { N = v; build(); this.read(); } },
        { key: "X", label: "Range of x", min: off ? 100 : 20, max: off ? 5000 : 400, step: 1, value: X, show: v => "up to " + v, on: v => { X = v; build(); this.read(); } }
      ];
      if (off) defs.unshift({ key: "b", label: "Real part of the first zero", min: 0.5, max: 0.95, step: 0.01, value: beta, show: v => v.toFixed(2) + (v === 0.5 ? " (on the line)" : ""), on: v => { beta = v; build(); this.read(); } });
      sliders(defs); build(); this.read();
    },
    read() {
      if (!off) readout("Zeros rebuild the primes", "White is the prime staircase ψ(x), which climbs by ln p at every prime power. Gold is the smooth line x plus one wave for each zero. More zeros, sharper steps, landing on the primes.", [
        ["Zeros used", String(N), "hi"], ["Waves drawn", String(shown)], ["Range", "x ≤ " + X], ["Primes in range", String(primesShown.length), "hi"],
        ["Mean gap, gold to white", fmt(err, 3), "cy"], ["With no zeros", "just the line y = x"]
      ]);
      else readout("Off the line", "This plots the wiggle ψ(x) − x. Each zero's wave grows like x to its real part. On the line that's √x (cyan). Push the first zero off the line and its wave (coral) outgrows every other one.", [
        ["First zero", fmt(beta, 2) + " + " + ZEROS[0].toFixed(4) + "i", beta > 0.5 ? "co" : "cy"],
        ["Its twin (mirror)", fmt(1 - beta, 2) + " + " + ZEROS[0].toFixed(4) + "i"],
        ["First wave at x = " + X, "±" + fmt(envB, 1), beta > 0.5 ? "co" : "cy"], ["Same wave on the line", "±" + fmt(envH, 1), "cy"],
        ["Ratio", fmt(envB / envH, 2) + "×", beta > 0.5 ? "co" : ""],
        ["RH says", "every zero has real part ½"]
      ]);
    },
    tags() {
      const yb = off ? 0 : -H / 2;
      if (!off) primesShown.slice(0, primesShown.length > 40 ? 12 : 25).forEach(p => tag(sx(p), yb, 0.05, String(p), "p"));
      for (let k = 0; k < Math.min(shown, 6); k++) tag(-W / 2 - 0.4, off ? 0 : -H / 2 - 1.4, -1.1 * (k + 1), (off && k === 0 ? fmt(beta, 2) : "½") + " + " + ZEROS[k].toFixed(2) + "i", "c");
      tag(W / 2, off ? H * 0.5 : H / 2, 0, off ? "ψ(x) − x" : "ψ(x)", "g");
    },
    stats: () => ({ zeros: N, x: X, beta: off ? beta : undefined })
  };
}
const stairs = staircaseView(false), offline = staircaseView(true);

/* =================================================================== ARC EDGE */
const arc = (() => {
  const G = new THREE.Group(); scene.add(G);
  const rings = cloud(40000, G), arrows = cloud(6000, G), hot = cloud(8000, G);
  const K = 8, GAP = 1.6; let X = 2, Xmax = 100, sel = 0, auto = !REDUCED, info = {};
  const R0 = 3.4, rad = k => R0 * Math.hypot(0.5, ZEROS[0]) / Math.hypot(0.5, ZEROS[k]) * 0.55 + 0.9;
  function staticRings() {
    rings.reset();
    for (let k = 0; k < K; k++) {
      const r = rad(k), z = -GAP * k;
      for (let i = 0; i < 360; i++) { const a = i / 360 * Math.PI * 2, eighth = i % 45 === 0; rings.add(r * Math.cos(a), r * Math.sin(a), z, ...(eighth ? C.gold : k === sel ? C.cyan : C.dim), eighth ? 2.4 : k === sel ? 1.2 : 0.8); }
      rings.add(0, 0, z, ...C.white, 2.4);
    }
    rings.commit();
  }
  function frame() {
    arrows.reset(); hot.reset();
    const u = Math.log(X);
    for (let k = 0; k < K; k++) {
      const g = ZEROS[k], r = rad(k), z = -GAP * k, ang = g * u - Math.atan2(g, 0.5), col = k === sel ? C.gold : C.coral;
      for (let i = 0; i <= 40; i++) arrows.add(r * i / 40 * Math.cos(ang), r * i / 40 * Math.sin(ang), z, ...col, k === sel ? 1.8 : 1.3);
      arrows.add(r * Math.cos(ang), r * Math.sin(ang), z, ...col, 4.5);
      // the last eighth-turn swept, lit up: Arc Edge measures every arc against a circle's exact 1/8
      for (let i = 0; i <= 45; i++) { const a = ang - (Math.PI / 4) * i / 45; hot.add(r * Math.cos(a), r * Math.sin(a), z, ...(k === sel ? C.gold : C.coral), (k === sel ? 2.2 : 1.4) * (1 - i / 60)); }
    }
    arrows.commit(); hot.commit();
    // Arc Edge measure of the selected zero across the prime gap around x
    const P = M.primes(); M.sieve(Math.ceil(Xmax) + 200);
    let p = 2, q = 3; for (let i = 0; i < P.length - 1; i++) if (P[i] <= X && P[i + 1] > X) { p = P[i]; q = P[i + 1]; break; }
    const g = ZEROS[sel], turn = g * Math.log(q / p), eighths = turn / (Math.PI / 4), rr = Math.sqrt((p + q) / 2) / Math.hypot(0.5, g);
    const L = rr * turn, ae = AE.eighthCircle(L), dPi = 8 * L / Math.PI, b = AE.builder(Math.max(1, Math.round(eighths)));
    info = { p, q, turn, eighths, L, ae, dPi, b, g };
  }
  return {
    G, cam: { p: [7, 4.5, 9], t: [0, 0, -5.5] },
    enter() {
      M.sieve(6000); staticRings();
      sliders([
        { key: "x", label: "x (each arrow turns with ln x)", min: 2, max: 100, step: 0.01, value: X, show: v => v.toFixed(2), on: v => { X = v; auto = false; frame(); } },
        { key: "z", label: "Zero to measure", min: 1, max: K, step: 1, value: sel + 1, show: v => "#" + v + "  ½ + " + ZEROS[v - 1].toFixed(3) + "i", on: v => { sel = v - 1; staticRings(); frame(); } }
      ]);
      frame();
    },
    tick(dt) {
      if (!auto) return;
      X += dt * X * 0.09; if (X > Xmax) X = 2; frame();
      const s = $("#s_x"); if (s) { s.value = X; $("#s_xv").textContent = X.toFixed(2); }
    },
    read() {
      const i = info; if (!i.g) return;
      readout("Arc Edge measure", "In u = ln x every zero is an arrow turning at speed γ, the height of the zero. Gold ticks are each ring's exact eighths. Between two primes the chosen arrow sweeps an arc; Arc Edge matches it to the circle whose 1/8 is that exact length.", [
        ["Zero", "½ + " + i.g.toFixed(4) + "i", "cy"], ["Prime gap", i.p + " → " + i.q, "hi"],
        ["Turn across the gap", fmt(i.turn, 4) + " rad"], ["Eighth-turns", fmt(i.eighths, 3), "hi"],
        ["Arc length on ring", fmt(i.L, 4)],
        ["Arc Edge circle (C = 3d)", "d = " + fmt(i.ae.d, 4), "hi"], ["Same arc with π", "d = " + fmt(i.dPi, 4)],
        ["Builder x, y, z", i.b.x + ", " + fmt(i.b.y, 3) + ", " + fmt(i.b.z, 3)]
      ]);
    },
    tags() { for (let k = 0; k < K; k++) tag(rad(k), 0, -GAP * k, (k === sel ? "▶ " : "") + "γ" + (k + 1) + " = " + ZEROS[k].toFixed(2), k === sel ? "g" : "c"); tag(0, rad(0) + 0.5, 0, "x = " + X.toFixed(2)); },
    stats: () => ({ x: Math.round(X * 100) / 100, zeros: sel + 1 })
  };
})();

const VIEW = { strip, stairs, arc, off: offline };
let mode = "strip";
const camFrom = { p: new THREE.Vector3(), t: new THREE.Vector3() }, camTo = { p: new THREE.Vector3(), t: new THREE.Vector3() }; let camT = 1;
function go(m, quiet) {
  mode = m; Object.keys(VIEW).forEach(k => { VIEW[k].G.visible = k === m; });
  document.querySelectorAll("#modes [data-m]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.m === m)));
  const v = VIEW[m], narrow = innerWidth / innerHeight < 0.9;
  camFrom.p.copy(camera.position); camFrom.t.copy(controls.target);
  camTo.p.fromArray(v.cam.p).sub(new THREE.Vector3().fromArray(v.cam.t)).multiplyScalar(narrow ? 1.75 : 1).add(new THREE.Vector3().fromArray(v.cam.t)); camTo.t.fromArray(v.cam.t); camT = quiet ? 1 : 0;
  if (quiet) { camera.position.copy(camTo.p); controls.target.copy(camTo.t); }
  v.enter(); if (v.read) v.read();
  if (!quiet) BEACON.track(m, {});
  try { history.replaceState(null, "", "#" + m); } catch (e) {}
}
document.querySelectorAll("#modes [data-m]").forEach(b => b.addEventListener("click", () => go(b.dataset.m)));

/* =================================================================== SOLVE */
const solve = $("#solve"), solveBtn = $("#solveBtn");
function openSolve(on) { solve.hidden = !on; solveBtn.setAttribute("aria-expanded", String(on)); }
solveBtn.addEventListener("click", () => openSolve(solve.hidden)); $("#solveClose").addEventListener("click", () => openSolve(false));
solve.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
  solve.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-selected", String(x === b)));
  solve.querySelectorAll("form").forEach(f => { f.hidden = f.dataset.s !== b.dataset.s; });
}));
const rows = r => "<table>" + r.map(x => `<tr><td>${x[0]}</td><td class="${x[2] || ""}">${x[1]}</td></tr>`).join("") + "</table>";
const SOLVERS = {
  count(f) {
    const x = Math.min(2e7, Math.max(2, Math.floor(+f.x.value))), t = performance.now(), pi = M.piExact(x), li = M.Li(x), r = M.R(x), lx = x / Math.log(x);
    const bound = Math.sqrt(x) * Math.log(x) / (8 * Math.PI), gap = Math.abs(pi - li);
    return { stats: { x, ms: Math.round(performance.now() - t) }, html: rows([
      ["π(x), counted exactly", int(pi), "ok"], ["Gauss, x / ln x", fmt(lx, 1)], ["Li(x)", fmt(li, 1)], ["Riemann R(x)", fmt(r, 1)],
      ["|π(x) − Li(x)|", fmt(gap, 1)],
      ["Bound if RH is true", x >= 2657 ? fmt(bound, 1) : "applies from x ≥ 2657"],
      ["Inside the bound?", x >= 2657 ? (gap < bound ? "yes" : "no") : "–", x >= 2657 ? (gap < bound ? "ok" : "warn") : ""]
    ]) + `<p class="note">The bound √x·ln x / 8π (Schoenfeld, 1976) holds for every x ≥ 2657 exactly when RH is true.</p>` };
  },
  nth(f) {
    const n = Math.min(1200000, Math.max(1, Math.floor(+f.n.value))), p = M.nthPrime(n), est = n * (Math.log(n) + Math.log(Math.log(Math.max(n, 3))) - 1);
    return { stats: { n }, html: rows([["Prime number " + int(n), int(p), "ok"], ["Estimate n(ln n + ln ln n − 1)", n > 5 ? int(est) : "–"], ["Off by", n > 5 ? fmt(100 * (est - p) / p, 2) + "%" : "–"], ["Check", M.isPrime(p) ? "prime" : "not prime", "ok"]]) };
  },
  zeros(f) {
    let a = Math.max(0, +f.a.value), b = Math.max(a + 0.5, +f.b.value); if (b - a > 2000) b = a + 2000;
    const t = performance.now(), z = M.findZeros(Math.max(a, 1), b), expect = M.Nsmooth(b) - (a > 1 ? M.Nsmooth(a) : 0);
    return { stats: { t0: Math.round(a), t1: Math.round(b), found: z.length, ms: Math.round(performance.now() - t) }, html: rows([
      ["Zeros found on Re s = ½", int(z.length), "ok"], ["Expected in the strip (smooth count)", fmt(expect, 1)],
      ["Difference", fmt(Math.abs(z.length - expect) < 0.05 ? 0 : z.length - expect, 1), Math.abs(z.length - expect) < 2.5 ? "ok" : "warn"]
    ]) + `<div class="zl">${z.slice(0, 400).map(v => v.toFixed(4)).join(" ")}${z.length > 400 ? " …" : ""}</div><p class="note">Found by sign changes of the Riemann–Siegel Z(t), which is real on the line. A difference within a couple of zeros is the normal wobble S(t) of the count.${b - a >= 2000 ? " Searches are capped at a span of 2000." : ""}</p>` };
  },
  arcedge(f) {
    const d = Math.max(0, +f.d.value), L = Math.max(0, +f.L.value), turns = Math.max(1, Math.round(+f.turns.value));
    const s3 = AE.section3(L || 1, turns);
    return { stats: { d, L, turns }, html: rows([
      ["Circumference √((3d)²)", fmt(AE.circumference(d), 6), "ok"], ["Area (√((3d)²))²", fmt(AE.area(d), 6)], ["Sphere volume", fmt(AE.sphereVolume(d), 6)], ["Sphere surface", fmt(AE.sphereSurface(d), 6)],
      ["Same d with π: πd", fmt(Math.PI * d, 6)],
      ["Arc L in " + turns + " curve" + (turns > 1 ? "s" : "") + ": an", String(s3.an)],
      ["xc, last circle too small", s3.xc ? "d = " + fmt(s3.xc.d, 4) : "–"], ["ycn, first circle too large", s3.ycn ? "d = " + fmt(s3.ycn.d, 4) : "–"],
      ["yn, circles tried", String(s3.yn)], ["m, exact 1/8 match", "d = " + fmt(s3.m.d, 6), "ok"],
      ["Builder x, y, z", s3.builder.x + ", " + fmt(s3.builder.y, 4) + ", " + fmt(s3.builder.z, 4)]
    ]) + `<p class="note">Arc Edge &amp; Circumference by Justin Craig Venable. Its circumference √((3d)²) equals 3d, so it reads ${fmt((1 - 3 / Math.PI) * 100, 2)}% under πd for the same d.</p>` };
  }
};
solve.querySelectorAll("form").forEach(f => f.addEventListener("submit", e => {
  e.preventDefault(); const s = f.dataset.s, out = f.querySelector("output");
  out.textContent = "Working…";
  setTimeout(() => { try { const r = SOLVERS[s](f); out.innerHTML = r.html; BEACON.track(s, r.stats); } catch (err) { out.textContent = "That didn't work: " + err.message; } }, 20);
}));

/* =================================================================== loop */
function size() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h;
  /* on a tall phone the panels take the bottom half, so the picture's centre moves up into the free space */
  if (w / h < 0.9) camera.setViewOffset(w, h, 0, h * 0.2, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  uniforms.uPx.value = renderer.getPixelRatio() * Math.min(1.2, Math.max(0.7, h / 900));
}
addEventListener("resize", size); size();
const clock = new THREE.Clock(); let readT = 0;
function loop() {
  const dt = Math.min(0.05, clock.getDelta()); uniforms.uTime.value += REDUCED ? 0 : dt;
  if (camT < 1) { camT = Math.min(1, camT + dt / 1.2); const e = camT * camT * (3 - 2 * camT); camera.position.lerpVectors(camFrom.p, camTo.p, e); controls.target.lerpVectors(camFrom.t, camTo.t, e); }
  const v = VIEW[mode]; if (v.tick) v.tick(dt);
  if ((readT += dt) > 0.25 && v.read && mode === "arc") { readT = 0; v.read(); }
  controls.update(); renderer.render(scene, camera);
  tagsUsed = 0; v.tags(); placeTags(v.G);
  requestAnimationFrame(loop);
}
zerosReady.then(() => { const h = location.hash.slice(1); go(VIEW[h] ? h : "strip", true); BEACON.track(mode, {}); loop(); });
window.__zeta = { go, get mode() { return mode; }, VIEW, scene };

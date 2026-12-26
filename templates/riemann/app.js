/* Zeta Arc Edge: animated 3D views, custom inputs, the Arc Edge vs π overlay and the Solve drawer.
   Views: Strip (|zeta| over the critical strip; a probe walks up a line of your choice and traces zeta's path),
   Staircase (zero waves build up and rebuild the primes; a cursor shows each wave's share),
   Arc Edge (each zero as a turning arrow, measured in eighths with Justin Craig Venable's Arc Edge measure),
   Off the line (move any zero off the line and watch its wave take over).
   "Measure circles with" swaps the circle constant used in every prediction: π, Arc Edge (C = 3d, so 3), or your own. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const M = window.ZetaMath, AE = M.ArcEdge, BEACON = window.ZetaBeacon || { track() {} };
const $ = (s, r = document) => r.querySelector(s);
const fmt = (v, d = 2) => (v == null || !isFinite(v)) ? "–" : Math.abs(v) >= 1e6 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const int = v => Math.round(v).toLocaleString("en-US");
const pct = (a, b) => (!isFinite(a) || !isFinite(b) || b === 0) ? "–" : ((a - b) / Math.abs(b) * 100 >= 0 ? "+" : "") + fmt((a - b) / Math.abs(b) * 100, 2) + "%";
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PI = Math.PI, AEK = 3; // Arc Edge circumference sqrt((3d)^2) = 3d: its circle constant is 3

/* global settings */
const G = { K: PI, Kmode: "pi", speed: 1, playing: !REDUCED };
const Kname = () => G.Kmode === "pi" ? "π" : G.Kmode === "ae" ? "Arc Edge" : "custom " + fmt(G.K, 3);
/* smooth count of zeros below T with circle constant K (Riemann–von Mangoldt, π replaced by K) */
const Nsm = (T, K) => T <= 2 * K ? 0 : T / (2 * K) * Math.log(T / (2 * K)) - T / (2 * K) + 7 / 8;

let ZEROS = [];
const zerosReady = fetch("zeros.json").then(r => r.json()).then(z => { ZEROS = z; }).catch(() => { ZEROS = M.findZeros(1, 400); });

/* ---------------- renderer, camera ---------------- */
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setClearColor(0x05080f, 1);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x05080f, 0.02);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxDistance = 70; controls.minDistance = 3;

/* ---------------- particles ---------------- */
const VS = `attribute vec3 color; attribute float size; uniform float uTime, uPx; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); float tw = .82 + .18*sin(uTime*2.1 + position.x*3.7 + position.z*2.3);
 vC = color; vA = tw; gl_PointSize = min(size * uPx * (60. / max(.5, -mv.z)), 22. * uPx); gl_Position = projectionMatrix * mv; }`;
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
    add(x, y, z, r, gg, b, s) { if (n >= max || !isFinite(x + y + z)) return; const i = n * 3; pos[i] = x; pos[i + 1] = y; pos[i + 2] = z; col[i] = r; col[i + 1] = gg; col[i + 2] = b; size[n] = s; n++; },
    line(a, b, steps, c, s) { for (let i = 0; i <= steps; i++) { const t = i / steps; this.add(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, c[0], c[1], c[2], s); } },
    commit() { g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.size.needsUpdate = true; }
  };
}
const C = { gold: [0.96, 0.76, 0.32], cyan: [0.4, 0.89, 1], coral: [1, 0.43, 0.36], white: [0.86, 0.92, 1], dim: [0.25, 0.38, 0.55], prime: [1, 0.89, 0.48], green: [0.45, 1, 0.6] };
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
function hue(h, s, l) { const c = new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l); return [c.r, c.g, c.b]; }

/* ---------------- floating tags (HTML anchored to 3D points; overlapping ones are hidden) ---------------- */
const tagLayer = $("#tags"); const tagPool = []; let tagsUsed = 0;
const v3 = new THREE.Vector3();
function tag(x, y, z, text, cls) {
  let el = tagPool[tagsUsed]; if (!el) { el = document.createElement("div"); tagLayer.appendChild(el); tagPool.push(el); }
  const k = "tag" + (cls ? " " + cls : ""); if (el.className !== k) { el.className = k; el._w = 0; }
  if (el.textContent !== text) { el.textContent = text; el._w = 0; }
  el._p = [x, y, z]; el.style.display = ""; tagsUsed++;
}
function placeTags(group) {
  const placed = [];
  for (let i = 0; i < tagsUsed; i++) {
    const el = tagPool[i]; v3.set(el._p[0], el._p[1], el._p[2]); group.localToWorld(v3); v3.project(camera);
    if (v3.z > 1 || v3.z < -1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.visibility = "hidden"; continue; }
    if (!el._w) { el._w = el.offsetWidth || 60; el._h = el.offsetHeight || 18; }
    const below = el.classList.contains("p"), x = (v3.x * 0.5 + 0.5) * innerWidth, y = (-v3.y * 0.5 + 0.5) * innerHeight;
    const r = [x - el._w / 2 - 2, below ? y + el._h * 0.3 : y - el._h * 1.4 - 2, el._w + 4, el._h + 4];
    if (placed.some(q => r[0] < q[0] + q[2] && q[0] < r[0] + r[2] && r[1] < q[1] + q[3] && q[1] < r[1] + r[3])) { el.style.visibility = "hidden"; continue; }
    placed.push(r);
    el.style.visibility = ""; el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${below ? "30%" : "-140%"})`;
  }
  for (let i = tagsUsed; i < tagPool.length; i++) tagPool[i].style.display = "none";
}

/* ---------------- parameters: quick sliders in the bar + every field in the Inputs panel ---------------- */
const sliderBox = $("#sliders"), viewFields = $("#viewFields");
let DEFS = [];
function params(defs) {
  DEFS = defs; sliderBox.innerHTML = ""; viewFields.innerHTML = "";
  defs.forEach(d => {
    d.set = (v, quiet) => {
      v = Math.min(d.max, Math.max(d.min, +v)); if (!isFinite(v)) return; if (d.int) v = Math.round(v);
      d.value = v; if (d.range) d.range.value = v; if (d.num && document.activeElement !== d.num) d.num.value = +v.toFixed(6);
      if (d.out) d.out.textContent = d.show ? d.show(v) : String(v);
      if (!quiet) { d.on(v); settle(); }
    };
    if (d.quick) {
      const l = document.createElement("label");
      l.innerHTML = `<span>${d.label}</span><b></b><input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${d.value}" aria-label="${d.label}">`;
      sliderBox.appendChild(l); d.range = l.querySelector("input"); d.out = l.querySelector("b");
      d.range.addEventListener("input", () => d.set(d.range.value));
    }
    const f = document.createElement("label");
    f.innerHTML = `<span>${d.label}${d.hint ? `<small>${d.hint}</small>` : ""}</span><input type="number" min="${d.min}" max="${d.max}" step="${d.step}" value="${d.value}">`;
    viewFields.appendChild(f); d.num = f.querySelector("input");
    d.num.addEventListener("change", () => d.set(d.num.value));
    d.set(d.value, true);
  });
}
function param(key) { return DEFS.find(d => d.key === key); }
function readout(title, lead, rows) {
  $("#readTitle").textContent = title; $("#readLead").textContent = lead;
  $("#readList").innerHTML = rows.map(r => `<dt>${r[0]}</dt><dd class="${r[2] || ""}">${r[1]}</dd>`).join("");
}
/* the Arc Edge vs π overlay: rows of [what, with π, with Arc Edge, difference] */
function overlay(title, rows, note) {
  $("#aeTitle").textContent = title;
  $("#aeBody").innerHTML = `<tr><th></th><th>π</th><th>Arc Edge</th><th>Δ</th></tr>` + rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td class="g">${r[2]}</td><td>${r[3] == null ? "" : r[3]}</td></tr>`).join("");
  $("#aeNote").textContent = note || "";
}
let settleT = 0; function settle() { clearTimeout(settleT); settleT = setTimeout(() => BEACON.track(mode, VIEW[mode].stats ? VIEW[mode].stats() : {}), 1500); }

/* =================================================================== STRIP */
const strip = (() => {
  const G3 = new THREE.Group(); scene.add(G3);
  const field = cloud(70000, G3), beads = cloud(4000, G3), lines = cloud(8000, G3), probe = cloud(5000, G3);
  const NS = 73, NT = 361, SPAN = 40, SX = 6, SZ = 0.5;
  const sig = i => { const u = 2 * i / (NS - 1) - 1; return 0.5 + Math.sign(u) * Math.pow(Math.abs(u), 1.7); };
  let t0 = 0, hScale = 1, sigma = 0.5, pt = 0, busy = 0, inView = [], trail = [], cur = null, hit = 0, miss = Infinity;
  const fy = () => -3.4 * hScale * 1.15 - 0.05;
  function compute() {
    const my = ++busy, tMax = t0 + SPAN, n = Math.min(300, Math.ceil(40 + 1.35 * tMax));
    const d = new Float64Array(n + 1); let t = 1, acc = 0;
    for (let i = 0; i <= n; i++) { if (i > 0) t *= 4 * (n + i - 1) * (n - i + 1) / ((2 * i - 1) * (2 * i)); acc += t; d[i] = acc; }
    const dn = d[n], w = new Float64Array(n), lk = new Float64Array(n);
    for (let k = 0; k < n; k++) { w[k] = (k % 2 ? -1 : 1) * (d[k] - dn); lk[k] = Math.log(k + 1); }
    const ex = new Float64Array(NS * n); for (let i = 0; i < NS; i++) for (let k = 0; k < n; k++) ex[i * n + k] = w[k] * Math.exp(-sig(i) * lk[k]);
    const cs = new Float64Array(n), sn = new Float64Array(n);
    let row = 0; const pend = [];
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
          const ph = Math.atan2(zi, zr) / (2 * PI), onLine = Math.abs(s0 - 0.5) < 1e-9, edge = Math.abs(s0) < 1e-9 || Math.abs(s0 - 1) < 1e-9;
          const L = 0.28 + 0.3 * (h + 3.4) / 6, low = Math.max(0, -h - 1.2) / 2.2, c = hue(0.55 + ph * 0.5, 0.7, L + low * 0.25);
          pend.push([(s0 - 0.5) * SX, h * hScale * 1.15, -(tt - t0) * SZ, c[0], c[1], c[2], onLine ? 1.7 : edge ? 1.4 : 1.15]);
        }
      }
      if (row < NT) { setTimeout(step, 0); return; }
      field.reset(); pend.forEach(p => field.add(...p)); field.commit(); // swap the new window in whole, so it never flickers
    };
    step();
    statics();
  }
  /* zeros, critical line, strip edges, and where the smooth count (with the chosen circle constant) expects zeros */
  function statics() {
    const tMax = t0 + SPAN, f = fy(); beads.reset(); lines.reset(); inView = [];
    for (const g of ZEROS) if (g >= t0 && g <= tMax) {
      inView.push(g); const z = -(g - t0) * SZ; beads.add(0, f, z, ...C.cyan, 5.5); beads.add(0, f, z, 1, 1, 1, 1.8);
      for (let j = 0; j < 40; j++) beads.add(0, f + j * 0.12, z, ...C.cyan, 1.6 * (1 - j / 44));
    }
    beads.commit();
    for (let j = 0; j <= 600; j++) { const z = -SPAN * SZ * j / 600; lines.add(0, -3.95, z, ...C.gold, 1.1); lines.add(-0.5 * SX, -3.95, z, ...C.dim, 0.8); lines.add(0.5 * SX, -3.95, z, ...C.dim, 0.8); }
    for (let i = 0; i <= 120; i++) lines.add(-SX + 2 * SX * i / 120, -3.95, 0, ...C.dim, 0.7);
    // predicted zero heights: where Nsm(t, K) = n - 1/2. With π they land beside the real zeros; with another constant they drift.
    const K = G.K, col = G.Kmode === "pi" ? C.gold : C.green;
    for (let nn = 1; nn < 400; nn++) {
      let a = 2 * K + 1e-6, b = 2000; if (Nsm(b, K) < nn - 0.5) break;
      for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (Nsm(m, K) < nn - 0.5) a = m; else b = m; }
      const t = (a + b) / 2; if (t > tMax) break; if (t < t0) continue;
      lines.line([0.25, -3.95, -(t - t0) * SZ], [0.9, -3.95, -(t - t0) * SZ], 12, col, 1.6);
    }
    lines.commit();
  }
  function sample() { // zeta at the probe, plus the trail of its path
    const t = t0 + pt, z = M.zeta([sigma, t]); cur = { t, re: z[0], im: z[1], mag: Math.hypot(z[0], z[1]) };
    trail.push([z[0], z[1]]); if (trail.length > 700) trail.shift();
    if (cur.mag < miss) miss = cur.mag;
    if (cur.mag < 0.06 && performance.now() - hit > 600) hit = performance.now();
  }
  function drawProbe() {
    probe.reset(); if (!cur) { probe.commit(); return; }
    const x = (sigma - 0.5) * SX, z = -pt * SZ, h = Math.max(-3.4, Math.min(2.6, Math.log(cur.mag + 1e-12))) * hScale * 1.15, flash = Math.max(0, 1 - (performance.now() - hit) / 900);
    probe.line([x, -3.95, z], [x, h, z], 40, mul(C.gold, 0.8), 1.3);
    probe.add(x, h, z, ...C.gold, 7 + flash * 10); probe.add(x, h, z, 1, 1, 1, 2.4);
    for (let i = 0; i <= 80; i++) probe.add(-0.5 * SX + SX * i / 80, -3.93, z, ...mul(C.gold, 0.5), 0.9);
    // zeta's path, drawn on a panel beside the strip that rides along with the probe
    const px = SX * 0.5 + 4, R = 3.2, sc = 0.55, map = (re, im) => { const r = Math.hypot(re, im), k = r ? R * Math.tanh(r * sc / R) / r : 0; return [px + re * k, im * k]; };
    for (let i = 0; i <= 120; i++) { const a = i / 120 * 2 * PI; probe.add(px + R * Math.cos(a), R * Math.sin(a), z, ...C.dim, 0.7); const u = map(Math.cos(a), Math.sin(a)); probe.add(u[0], u[1], z, ...mul(C.cyan, 0.45), 0.8); }
    probe.line([px - R, 0, z], [px + R, 0, z], 40, C.dim, 0.7); probe.line([px, -R, z], [px, R, z], 40, C.dim, 0.7);
    probe.add(px, 0, z, ...C.gold, 4 + flash * 14);
    trail.forEach((p, i) => { const u = map(p[0], p[1]), a = i / trail.length; probe.add(u[0], u[1], z, ...mul(sigma === 0.5 ? C.cyan : C.coral, 0.25 + 0.75 * a), 0.6 + 1.6 * a); });
    const u = map(cur.re, cur.im); probe.line([px, 0, z], [u[0], u[1], z], 24, C.gold, 1.1); probe.add(u[0], u[1], z, 1, 1, 1, 4);
    probe.commit();
  }
  return {
    G: G3, cam: { p: [12, 5.5, 8], t: [1.5, -1.4, -8] },
    enter() {
      params([
        { key: "t0", label: "Height on the line, t", min: 0, max: 180, step: 1, value: t0, int: 1, quick: 1, show: v => v + " to " + (v + SPAN), on: v => { t0 = v; pt = 0; trail = []; miss = Infinity; compute(); } },
        { key: "sigma", label: "Probe line, Re s", min: 0, max: 1, step: 0.01, value: sigma, quick: 1, hint: "½ is the critical line", show: v => v.toFixed(2) + (v === 0.5 ? " (the line)" : ""), on: v => { sigma = v; trail = []; miss = Infinity; } },
        { key: "h", label: "Height scale", min: 0.4, max: 1.6, step: 0.05, value: hScale, show: v => v.toFixed(2) + "×", on: v => { hScale = v; compute(); } }
      ]);
      compute(); sample();
    },
    onK() { statics(); },
    tick(dt) {
      if (G.playing) {
        const steps = Math.max(1, Math.round(dt * 60)); // small even steps in t so the path never skips past a zero
        for (let i = 0; i < steps; i++) { pt += dt * G.speed * 1.5 / steps; sample(); }
        if (pt > SPAN) { t0 = t0 + 20 > 180 ? 0 : t0 + 20; pt = t0 === 0 ? 0 : SPAN - 20; const s = param("t0"); if (s) s.set(t0, true); compute(); }
      }
      drawProbe();
    },
    read() {
      const near = inView.find(g => g >= t0 + pt) ?? inView[inView.length - 1];
      readout("Critical strip", "Height is ln|ζ(s)| across 0 ≤ Re s ≤ 1, colour is its phase. The gold probe walks up the line you choose; the panel beside it traces ζ's path. On Re s = ½ that path runs straight through 0 at every zero. Move the probe off ½ and it never does.", [
        ["Probe", cur ? fmt(sigma, 2) + " + " + fmt(cur.t, 3) + "i" : "–", "hi"],
        ["|ζ| at the probe", cur ? fmt(cur.mag, 4) : "–", "cy"],
        ["Closest to 0 so far", isFinite(miss) ? fmt(miss, 4) : "–", sigma === 0.5 ? "cy" : "co"],
        ["Zeros in view", String(inView.length), "cy"],
        ["Next zero", near ? "½ + " + near.toFixed(6) + "i" : "–", "cy"],
        ["Zeros ever checked", "> 10 trillion, all on ½"]
      ]);
      const T = Math.max(t0 + pt, 15), act = ZEROS.filter(g => g <= T).length, np = Nsm(T, PI), na = Nsm(T, AEK), sp = 2 * PI / Math.log(T / (2 * PI)), sa = 2 * AEK / Math.log(T / (2 * AEK));
      overlay("Arc Edge vs π · zeros up to t = " + fmt(T, 1), [
        ["Actual zeros", int(act), int(act), ""],
        ["Smooth count", fmt(np, 1), fmt(na, 1), pct(na, np)],
        ["Off from actual", fmt(np - act, 1), fmt(na - act, 1), ""],
        ["Mean zero spacing", fmt(sp, 3), fmt(sa, 3), pct(sa, sp)]
      ], "Ticks beside the gold line mark where the count predicts zeros using " + Kname() + ". With π they sit beside the real zeros; with Arc Edge's 3 they drift ahead.");
    },
    tags() {
      const f = fy();
      inView.slice(0, 12).forEach((g, i) => tag(0, f, -(g - t0) * SZ, (i === 0 ? "ζ = 0 at ½ + " : "") + g.toFixed(4) + "i"));
      const zf = -SPAN * SZ - 0.6; tag(0, -3.95, zf, "Re s = ½", "g"); tag(-0.5 * SX, -3.95, zf, "Re s = 0"); tag(0.5 * SX, -3.95, zf, "Re s = 1");
      if (cur) { tag(SX * 0.5 + 4, 3.5, -pt * SZ, "ζ(" + fmt(sigma, 2) + " + " + fmt(cur.t, 2) + "i)", "g"); if (performance.now() - hit < 1200) tag(SX * 0.5 + 4, 0, -pt * SZ, "ζ = 0", "g"); }
    },
    stats: () => ({ t0, t1: t0 + SPAN, found: inView.length, beta: sigma })
  };
})();

/* =================================================================== STAIRCASE and OFF THE LINE (same plot, two set-ups) */
function staircaseView(off) {
  const G3 = new THREE.Group(); scene.add(G3);
  const exact = cloud(30000, G3), approx = cloud(30000, G3), waves = cloud(60000, G3), axis = cloud(6000, G3), cur = cloud(2000, G3);
  let N = 20, shownN = 0, X = off ? 400 : 60, beta = 0.5, moved = 1, detune = 0, cx = 1, cache = null;
  const W = 18, H = 8, waveCount = 16, S = 900;
  const sx = x => -W / 2 + W * (x - 1) / (X - 1);
  let err = 0, errPi = 0, errAe = 0, envB = 0, envH = 0, primesShown = [], yMax = 1, nShown = 0;
  const gam = k => ZEROS[k] * (1 + detune / 100);
  const betaOf = k => (off && k === moved - 1 ? beta : 0.5);
  function psiK(x, n, K) {
    let s = x - Math.log(2 * K) - 0.5 * Math.log(1 - 1 / (x * x));
    for (let k = 0; k < n && k < ZEROS.length; k++) s += M.zeroWave(x, gam(k), betaOf(k));
    return s;
  }
  const sy = y => off ? (y / yMax) * H * 0.5 : -H / 2 + H * y / yMax;
  function waveY(k, x) {
    const b = betaOf(k), wv = M.zeroWave(x, gam(k), b);
    return off ? wv / yMax * H * 0.5 : wv / (2 * Math.sqrt(x) / Math.hypot(0.5, gam(k))) * 0.9 - H / 2 - 1.4;
  }
  function build() {
    const n = Math.floor(shownN); nShown = n;
    M.sieve(Math.max(1000, Math.ceil(X) + 1));
    if (!cache || cache.X !== X) { cache = { X, v: [] }; for (let i = 0; i <= S; i++) { const x = 1.0001 + (X - 1.0001) * i / S; cache.v.push([x, M.psiExact(x)]); } }
    exact.reset(); approx.reset(); waves.reset(); axis.reset();
    const vals = cache.v.map(([x, ex]) => [x, ex, psiK(x, n, G.K)]);
    yMax = 1;
    if (off) { vals.forEach(v => { v[1] -= v[0]; v[2] -= v[0]; yMax = Math.max(yMax, Math.abs(v[1]), Math.abs(v[2]), 2.2 * Math.pow(v[0], beta) / Math.hypot(beta, gam(moved - 1))); }); }
    else vals.forEach(v => yMax = Math.max(yMax, v[1], v[2]));
    // the formula with π and with Arc Edge differ only in the constant ln(2·circle)
    const toPi = Math.log(2 * G.K) - Math.log(2 * PI), toAe = Math.log(2 * G.K) - Math.log(2 * AEK);
    let se = 0, sp = 0, sa = 0;
    vals.forEach(([x, ex, ap], i) => {
      exact.add(sx(x), sy(ex), 0, ...C.white, 1.25);
      approx.add(sx(x), sy(ap), 0.02, ...C.gold, 1.6);
      if (i % 2 === 0) approx.add(sx(x), sy(ap), 0.02, 1, 0.95, 0.7, 0.7);
      se += Math.abs(ex - ap); sp += Math.abs(ex - (ap + toPi)); sa += Math.abs(ex - (ap + toAe));
    });
    err = se / vals.length; errPi = sp / vals.length; errAe = sa / vals.length;
    if (off) {
      const g0 = gam(moved - 1);
      for (let i = 0; i <= 500; i++) {
        const x = 1 + (X - 1) * i / 500, a = 2 * Math.sqrt(x) / Math.hypot(0.5, g0), b = 2 * Math.pow(x, beta) / Math.hypot(beta, g0);
        axis.add(sx(x), sy(a), -0.3, ...C.cyan, 0.9); axis.add(sx(x), sy(-a), -0.3, ...C.cyan, 0.9);
        if (beta > 0.501) { axis.add(sx(x), sy(b), -0.3, ...C.coral, 1.1); axis.add(sx(x), sy(-b), -0.3, ...C.coral, 1.1); }
      }
      envH = 2 * Math.sqrt(X) / Math.hypot(0.5, g0); envB = 2 * Math.pow(X, beta) / Math.hypot(beta, g0);
    }
    const nw = Math.min(n, waveCount);
    for (let k = 0; k < nw; k++) {
      const z = -1.1 * (k + 1), fade = 1 - k / (waveCount + 4);
      const col = off && k === moved - 1 && beta > 0.501 ? C.coral : mul(C.coral, 0.55 + 0.45 * fade);
      for (let i = 0; i <= 700; i++) { const x = 1.0001 + (X - 1.0001) * i / 700; waves.add(sx(x), waveY(k, x), z, ...col, 1.05); }
      waves.add(-W / 2 - 0.4, off ? 0 : -H / 2 - 1.4, z, ...C.coral, 4.2);
    }
    for (let i = 0; i <= 400; i++) axis.add(-W / 2 + W * i / 400, off ? 0 : -H / 2, 0, ...C.dim, 0.8);
    primesShown = M.primes().filter(p => p <= X);
    primesShown.forEach(p => axis.add(sx(p), off ? 0 : -H / 2, 0.05, ...C.prime, primesShown.length > 120 ? 1.4 : 2.6));
    exact.commit(); approx.commit(); waves.commit(); axis.commit();
  }
  function drawCursor() {
    cur.reset();
    const x = cx, X0 = sx(x), n = nShown, exF = M.psiExact(x), apF = psiK(x, n, G.K), ex = exF - (off ? x : 0), ap = apF - (off ? x : 0);
    cur.line([X0, off ? -H * 0.55 : -H / 2 - 2.6, 0.1], [X0, off ? H * 0.55 : H / 2 + 0.6, 0.1], 70, mul(C.cyan, 0.55), 0.8);
    cur.add(X0, sy(ex), 0.1, ...C.white, 5); cur.add(X0, sy(ap), 0.12, ...C.gold, 6);
    const nw = Math.min(n, waveCount);
    for (let k = 0; k < nw; k++) {
      const z = -1.1 * (k + 1), y = waveY(k, x), y0 = off ? 0 : -H / 2 - 1.4;
      cur.line([X0, y0, z], [X0, y, z], 10, mul(C.coral, 0.7), 1); cur.add(X0, y, z, ...(off && k === moved - 1 && beta > 0.501 ? C.coral : C.gold), 3.6);
    }
    cur.commit();
    return { ex: exF, ap: apF };
  }
  let lastAt = null;
  return {
    G: G3, cam: off ? { p: [3, 2.5, 15], t: [0, 0, -3] } : { p: [-6, 3, 14], t: [0, -1.5, -4] },
    enter() {
      const defs = [];
      if (off) {
        defs.push({ key: "b", label: "Real part of the moved zero", min: 0.5, max: 0.95, step: 0.01, value: beta, quick: 1, show: v => v.toFixed(2) + (v === 0.5 ? " (on the line)" : ""), on: v => { beta = v; build(); } });
        defs.push({ key: "k", label: "Which zero to move", min: 1, max: 20, step: 1, value: moved, int: 1, show: v => "#" + v + "  " + fmt(ZEROS[v - 1], 3), on: v => { moved = v; build(); } });
      }
      defs.push({ key: "N", label: off ? "Zeros used" : "Zeros used, N", min: 0, max: 500, step: 1, value: N, int: 1, quick: 1, hint: "play builds up to this", show: v => String(v), on: v => { N = v; shownN = G.playing ? Math.min(shownN, v) : v; build(); } });
      defs.push({ key: "X", label: "Range of x", min: off ? 100 : 20, max: off ? 5000 : 400, step: 1, value: X, int: 1, quick: !off, show: v => "up to " + v, on: v => { X = v; cx = Math.min(cx, X); build(); } });
      defs.push({ key: "detune", label: "Shift every zero height by", min: -5, max: 5, step: 0.1, value: detune, hint: "% (0 keeps the true zeros)", show: v => fmt(v, 1) + "%", on: v => { detune = v; build(); } });
      params(defs);
      shownN = G.playing ? 0 : N; cx = 1.0001; build();
    },
    onK() { build(); },
    tick(dt) {
      if (G.playing) {
        if (shownN < N) { const before = Math.floor(shownN); shownN = Math.min(N, shownN + dt * G.speed * Math.max(3, shownN * 0.8)); if (Math.floor(shownN) !== before) build(); }
        cx += dt * G.speed * (X - 1) / 9; if (cx > X) cx = 1.0001;
      }
      lastAt = drawCursor();
    },
    read() {
      const at = lastAt || { ex: 0, ap: 0 }, d = Math.log(2 * PI) - Math.log(2 * AEK), toPi = Math.log(2 * G.K) - Math.log(2 * PI), toAe = Math.log(2 * G.K) - Math.log(2 * AEK);
      if (!off) readout("Zeros rebuild the primes", "White is the prime staircase ψ(x), climbing by ln p at every prime power. Gold is the line x plus one wave per zero. Press play and the zeros join one by one; the cursor shows each wave's share at x.", [
        ["Zeros joined", nShown + " of " + N, "hi"], ["Cursor x", fmt(cx, 2)], ["ψ(x) at cursor", fmt(at.ex, 3)], ["Zero formula there", fmt(at.ap, 3), "hi"],
        ["Mean gap, gold to white", fmt(err, 3), "cy"], ["Primes in range", String(primesShown.length), "hi"]
      ]);
      else readout("Off the line", "This is the wiggle ψ(x) − x. Each zero's wave grows like x to its real part: √x on the line (cyan). Move one zero off the line and its wave (coral) outgrows every other one.", [
        ["Moved zero", fmt(beta, 2) + " + " + fmt(gam(moved - 1), 4) + "i", beta > 0.5 ? "co" : "cy"],
        ["Its mirror twin", fmt(1 - beta, 2) + " + " + fmt(gam(moved - 1), 4) + "i"],
        ["That wave at x = " + X, "±" + fmt(envB, 2), beta > 0.5 ? "co" : "cy"], ["Same wave on the line", "±" + fmt(envH, 2), "cy"],
        ["Ratio", fmt(envB / envH, 2) + "×", beta > 0.5 ? "co" : ""], ["Zeros joined", nShown + " of " + N]
      ]);
      if (!off) overlay("Arc Edge vs π · the zero formula", [
        ["Constant ln(2·circle)", fmt(Math.log(2 * PI), 4), fmt(Math.log(2 * AEK), 4), pct(Math.log(2 * AEK), Math.log(2 * PI))],
        ["Formula at cursor", fmt(at.ap + toPi, 3), fmt(at.ap + toAe, 3), "+" + fmt(d, 3)],
        ["Mean gap to ψ(x)", fmt(errPi, 3), fmt(errAe, 3), pct(errAe, errPi)]
      ], "π enters this formula once, as ln(2π). Swapping in Arc Edge's 3 lifts the whole gold curve by " + fmt(d, 3) + ". Gold is drawn with " + Kname() + ".");
      else {
        const pi = M.piExact(X), li = M.Li(X), gap = Math.abs(pi - li), bp = Math.sqrt(X) * Math.log(X) / (8 * PI), ba = Math.sqrt(X) * Math.log(X) / (8 * AEK), ok = X >= 2657;
        overlay("Arc Edge vs π · the RH bound at x = " + X, [
          ["|π(x) − Li(x)|", fmt(gap, 1), fmt(gap, 1), ""],
          ["Bound √x ln x / (8·circle)", ok ? fmt(bp, 1) : "from 2657", ok ? fmt(ba, 1) : "from 2657", ok ? pct(ba, bp) : ""],
          ["Inside the bound?", ok ? (gap < bp ? "yes" : "no") : "–", ok ? (gap < ba ? "yes" : "no") : "–", ""]
        ], "If RH is true, the prime count never strays from Li(x) by more than this bound (Schoenfeld). With Arc Edge's 3 the bound is 4.7% looser." + (ok ? "" : " Set the range to 2657 or more to test it."));
      }
    },
    tags() {
      const yb = off ? 0 : -H / 2;
      if (!off) primesShown.slice(0, primesShown.length > 40 ? 14 : 25).forEach(p => tag(sx(p), yb, 0.05, String(p), "p"));
      for (let k = 0; k < Math.min(nShown, 6); k++) tag(-W / 2 - 0.4, off ? 0 : -H / 2 - 1.4, -1.1 * (k + 1), (off && k === moved - 1 ? fmt(beta, 2) : "½") + " + " + fmt(gam(k), 2) + "i", "c");
      tag(W / 2, off ? H * 0.5 : H / 2, 0, off ? "ψ(x) − x" : "ψ(x)", "g");
      tag(sx(cx), off ? H * 0.55 : H / 2 + 0.6, 0.1, "x = " + fmt(cx, 1));
    },
    stats: () => ({ zeros: N, x: X, beta: off ? beta : undefined })
  };
}
const stairs = staircaseView(false), offline = staircaseView(true);

/* =================================================================== ARC EDGE
   Right: every zero as a turning ring. Left: a finite arc and the Arc Edge circles that solve its curves, plus a
   stack of circles traced the Arc Edge way (circumference 3d) that break off just short of closing.
   The finite arc follows the Arc Edge add-on: point(t) = (t·X, t·Y + deviation·sin(3·c·t), t·Z), c curves; or, by
   default, it is the chosen zero's arrow tip sweeping across consecutive prime gaps (one curve per gap). */
const arc = (() => {
  const G3 = new THREE.Group(); scene.add(G3);
  const RX = 5.5, FX = -7.5; // ring stack on the right, finite arc on the left (tags add these offsets)
  const RG = new THREE.Group(); RG.position.x = RX; G3.add(RG);
  const FG = new THREE.Group(); FG.position.x = FX; G3.add(FG);
  const rings = cloud(50000, RG), arrows = cloud(8000, RG), hot = cloud(10000, RG);
  const fArc = cloud(24000, FG), fCirc = cloud(60000, FG), fIter = cloud(40000, FG), fCur = cloud(4000, FG);
  let K = 8, GAP = 1.6, X = 2, Xmax = 100, sel = 0, info = {}, prog = 1.3;
  const FA = { src: 0, curves: 3, dev: 1.2, ex: 6, ey: 0, ez: 2, res: 240, iters: 4, aspect: 1, d0: 1.6 };
  let fa = null, faKey = "";
  const R0 = 3.4, rad = k => R0 * Math.hypot(0.5, ZEROS[0]) / Math.hypot(0.5, ZEROS[k]) * 0.55 + 0.9;
  const V = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], k: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    len: a => Math.hypot(a[0], a[1], a[2]), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], n: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };

  function staticRings() {
    rings.reset();
    const step = G.K / 4; // one eighth with the chosen circle constant: π/4 rad, or 0.75 rad for Arc Edge
    for (let k = 0; k < K; k++) {
      const r = rad(k), z = -GAP * k;
      for (let i = 0; i < 360; i++) { const a = i / 360 * 2 * PI; rings.add(r * Math.cos(a), r * Math.sin(a), z, ...(k === sel ? C.cyan : C.dim), k === sel ? 1.2 : 0.8); }
      for (let e = 0; e <= 8; e++) { const a = e * step; for (let j = 0; j < 6; j++) rings.add((r - 0.12 + j * 0.05) * Math.cos(a), (r - 0.12 + j * 0.05) * Math.sin(a), z, ...C.gold, 2); }
      if (Math.abs(8 * step - 2 * PI) > 1e-3) for (let i = 0; i <= 40; i++) { const a = 8 * step + (2 * PI - 8 * step) * i / 40; rings.add(r * Math.cos(a), r * Math.sin(a), z, ...C.coral, k === sel ? 2.4 : 1.6); }
      rings.add(0, 0, z, ...C.white, 2.4);
    }
    rings.commit();
  }

  /* ---------- the finite arc ---------- */
  function arcPoints() {
    const pts = [], bounds = [0];
    if (FA.src === 0) { // the zero's arrow tip across prime gaps
      M.sieve(Math.ceil(Math.max(Xmax, X)) + 400); const P = M.primes();
      let i0 = 0; while (i0 < P.length - 1 && P[i0 + 1] <= X) i0++;
      const g = ZEROS[sel], ps = P.slice(i0, i0 + FA.curves + 1), u0 = Math.log(ps[0]), u1 = Math.log(ps[ps.length - 1]);
      const per = Math.max(8, Math.round(FA.res / FA.curves));
      for (let j = 0; j < ps.length - 1; j++) {
        for (let i = j ? 1 : 0; i <= per; i++) {
          const u = Math.log(ps[j]) + (Math.log(ps[j + 1]) - Math.log(ps[j])) * i / per, a = g * u - Math.atan2(g, 0.5);
          pts.push([2.4 * Math.cos(a), 2.4 * Math.sin(a), -((u - u0) / (u1 - u0 || 1)) * 7 + 3.5]);
        }
        bounds.push(pts.length - 1);
      }
      return { pts, bounds, primes: ps };
    }
    const c = FA.curves, n = FA.res; // the add-on's arc, with c doc-curves of sin(3·c·t)
    for (let i = 0; i <= n; i++) { const t = i / n; pts.push([t * FA.ex, t * FA.ey + FA.dev * Math.sin(3 * c * t), t * FA.ez]); }
    for (let j = 1; j <= c; j++) bounds.push(Math.round(n * j / c));
    const mid = V.k(V.add(pts[0], pts[n]), 0.5), span = Math.max(1e-6, ...[0, 1, 2].map(a => Math.max(...pts.map(p => p[a])) - Math.min(...pts.map(p => p[a]))));
    const s = 7 / span; for (let i = 0; i <= n; i++) pts[i] = V.k(V.sub(pts[i], mid), s);
    return { pts, bounds, scale: s };
  }
  function measure(a) {
    const P = a.pts, segs = [];
    for (let j = 0; j < a.bounds.length - 1; j++) {
      const i0 = a.bounds[j], i1 = a.bounds[j + 1]; let L = 0, turn = 0;
      for (let i = i0; i < i1; i++) L += V.len(V.sub(P[i + 1], P[i]));
      for (let i = i0 + 1; i < i1; i++) { const t1 = V.n(V.sub(P[i], P[i - 1])), t2 = V.n(V.sub(P[i + 1], P[i])); turn += Math.acos(Math.max(-1, Math.min(1, V.dot(t1, t2)))); }
      const m = Math.round((i0 + i1) / 2), T = V.n(V.sub(P[Math.min(m + 1, i1)], P[Math.max(m - 1, i0)]));
      let Nv = V.sub(V.n(V.sub(P[Math.min(m + 2, P.length - 1)], P[m])), V.n(V.sub(P[m], P[Math.max(m - 2, 0)])));
      if (V.len(Nv) < 1e-6) Nv = V.cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      Nv = V.n(V.sub(Nv, V.k(T, V.dot(Nv, T))));
      // Section 3: a curve is made of symmetrical eighth-sections. Count them (each bends 1/8 of a turn), then the
      // matching circle is the one whose exact 1/8 (Arc Edge: 3d/8) equals one section's length.
      const nE = Math.max(1, turn / (PI / 4)), sec = L / nE, s3 = AE.section3(sec, 1, sec / 48);
      segs.push({ i0, i1, m, L, turn, nE, sec, T, N: Nv, rAe: 4 * sec / 3, rOsc: turn > 1e-4 ? L / turn : Infinity, s3 });
    }
    const total = segs.reduce((s, q) => s + q.L, 0), gap = V.len(V.sub(P[P.length - 1], P[0]));
    return { segs, total, gap };
  }
  function buildFA() {
    const a = arcPoints(); fa = Object.assign(a, measure(a));
    faKey = [FA.src, FA.curves, FA.dev, FA.ex, FA.ey, FA.ez, FA.res, FA.iters, FA.aspect, FA.d0, sel, FA.src === 0 ? primeBelow(X) : 0].join();
  }
  function primeBelow(x) { M.sieve(Math.ceil(x) + 400); const P = M.primes(); let i = 0; while (i < P.length - 1 && P[i + 1] <= x) i++; return P[i]; }
  function drawFA() {
    if (!fa) return;
    const P = fa.pts, n = P.length - 1, upto = Math.min(n, Math.floor(n * Math.min(1, prog)));
    fArc.reset(); fCirc.reset(); fCur.reset();
    for (let i = 0; i <= upto; i++) { const seg = fa.segs.findIndex(q => i <= q.i1), col = seg % 2 ? C.white : mul(C.white, 0.75); fArc.add(...P[i], ...col, 1.6); }
    for (let i = upto + 1; i <= n; i += 2) fArc.add(...P[i], ...C.dim, 0.7);
    fa.bounds.forEach(b => { if (b <= upto) fArc.add(...P[b], ...C.prime, 4.2); });
    fArc.add(...P[upto], 1, 1, 1, 5);
    // ends: a finite arc never meets itself
    if (prog >= 1) { fCur.line(P[0], P[n], 50, mul(C.coral, 0.7), 0.9); fCur.add(...P[0], ...C.coral, 4); fCur.add(...P[n], ...C.coral, 4); }
    fa.segs.forEach((q, j) => {
      if (q.i1 > upto + 1) return;
      const T = q.T, Nv = q.N, pm = P[q.m];
      // the Arc Edge circle whose exact 1/8 (arc = 0.75 r) has this curve's length, tangent at the curve's middle
      const ctr = V.add(pm, V.k(Nv, q.rAe));
      const ring = (c0, r, steps, col, size, a0, a1) => { for (let i = 0; i <= steps; i++) { const a = a0 + (a1 - a0) * i / steps, d = V.add(V.k(Nv, -Math.cos(a)), V.k(T, Math.sin(a))); fCirc.add(...V.add(c0, V.k(d, r)), ...col, size); } };
      ring(ctr, q.rAe, 220, mul(C.gold, 0.5), 0.9, 0, 2 * PI);
      ring(ctr, q.rAe, 40, C.gold, 2.4, -0.375, 0.375); // its eighth (arc 0.75 r), laid along the curve
      for (let e = 1; e < q.nE; e++) { const ii = Math.round(q.i0 + (q.i1 - q.i0) * e / q.nE); fCirc.add(...P[ii], ...C.gold, 3); } // eighth-section marks
      if (isFinite(q.rOsc) && q.rOsc < 40) ring(V.add(pm, V.k(Nv, q.rOsc)), q.rOsc, 160, mul(C.cyan, 0.55), 0.8, 0, 2 * PI); // the curve's true bend
      fCirc.add(...ctr, ...C.gold, 2.2);
    });
    // the iteration stack traces on with the same clock
    fIter.reset();
    const cy = 5.6, cz = -9, t = Math.min(1, prog);
    let xa = -RX * 0 - FX - 0.5 - (FA.iters - 1) * (FA.d0 * 1.5 + 0.5) / 2;
    for (let k = 0; k < FA.iters; k++) {
      const r = FA.d0 / 2 * (1 + 0.35 * k), dv = FA.iters > 1 ? 0.06 * Math.min(2, Math.abs(FA.dev)) * k / (FA.iters - 1) : 0, x0 = xa + k * (FA.d0 * 1.5 + 0.5) + 0.35 * FA.d0 * k * k / 2;
      const at = (th) => { const rr = r * (1 + dv * Math.sin(3 * th)); return [x0 + rr * Math.cos(th), cy + rr * Math.sin(th) * FA.aspect, cz]; };
      for (let i = 0; i <= 160; i++) { const th = i / 160 * 2 * PI; fIter.add(x0 + r * Math.cos(th), cy + r * Math.sin(th) * FA.aspect, cz, ...mul(C.cyan, 0.75), 1.1); } // the perfect circle, closed
      const end = 6 * t; // Arc Edge length 3d = 6r turns 6 rad, not 2π
      for (let i = 0; i <= 160; i++) { const th = end * i / 160; fIter.add(...at(th), ...C.gold, 1.4); }
      if (prog >= 1) { for (let i = 0; i <= 20; i++) { const th = 6 + (2 * PI - 6) * i / 20; fIter.add(...at(th), ...C.coral, 2); } fIter.add(...at(0), 1, 1, 1, 3.5); fIter.add(...at(6), ...C.coral, 3.5); }
    }
    fArc.commit(); fCirc.commit(); fCur.commit(); fIter.commit();
  }

  function frame() {
    arrows.reset(); hot.reset();
    const u = Math.log(X);
    for (let k = 0; k < K; k++) {
      const g = ZEROS[k], r = rad(k), z = -GAP * k, ang = g * u - Math.atan2(g, 0.5), col = k === sel ? C.gold : C.coral;
      for (let i = 0; i <= 40; i++) arrows.add(r * i / 40 * Math.cos(ang), r * i / 40 * Math.sin(ang), z, ...col, k === sel ? 1.8 : 1.3);
      arrows.add(r * Math.cos(ang), r * Math.sin(ang), z, ...col, 4.5);
      for (let i = 0; i <= 45; i++) { const a = ang - (G.K / 4) * i / 45; hot.add(r * Math.cos(a), r * Math.sin(a), z, ...(k === sel ? C.gold : C.coral), (k === sel ? 2.2 : 1.4) * (1 - i / 60)); }
    }
    arrows.commit(); hot.commit();
    M.sieve(Math.ceil(Xmax) + 400); const P = M.primes();
    let p = 2, q = 3; for (let i = 0; i < P.length - 1; i++) if (P[i] <= X && P[i + 1] > X) { p = P[i]; q = P[i + 1]; break; }
    const g = ZEROS[sel], turn = g * Math.log(q / p), rr = Math.sqrt((p + q) / 2) / Math.hypot(0.5, g), L = rr * turn;
    const ePi = turn / (PI / 4), eAe = turn / (AEK / 4), eK = turn / (G.K / 4);
    info = { p, q, turn, ePi, eAe, eK, L, ae: AE.eighthCircle(L), dPi: 8 * L / PI, b: AE.builder(Math.max(1, Math.round(eK))), g };
    const key = [FA.src, FA.curves, FA.dev, FA.ex, FA.ey, FA.ez, FA.res, FA.iters, FA.aspect, FA.d0, sel, FA.src === 0 ? p : 0].join();
    if (key !== faKey) { buildFA(); if (FA.src === 0 && G.playing) prog = 0; }
  }
  return {
    G: G3, cam: { p: [-1, 6.5, 19], t: [-1, 0.6, -3] },
    enter() {
      M.sieve(6000); staticRings(); faKey = "";
      const re = () => { faKey = ""; prog = G.playing ? 0 : 1.3; frame(); };
      params([
        { key: "x", label: "x (each arrow turns with ln x)", min: 2, max: Xmax, step: 0.01, value: X, quick: 1, show: v => v.toFixed(2), on: v => { X = v; frame(); } },
        { key: "z", label: "Zero to measure", min: 1, max: 12, step: 1, value: sel + 1, int: 1, quick: 1, show: v => "#" + v + "  ½ + " + ZEROS[v - 1].toFixed(3) + "i", on: v => { sel = v - 1; if (sel >= K) { K = sel + 1; const r = param("rings"); if (r) r.set(K, true); } staticRings(); re(); } },
        { key: "curves", label: "Curves in the finite arc", min: 1, max: 8, step: 1, value: FA.curves, int: 1, quick: 1, show: v => String(v), on: v => { FA.curves = v; re(); } },
        { key: "src", label: "Finite arc from", min: 0, max: 1, step: 1, value: FA.src, int: 1, hint: "0 = the zero's sweep over prime gaps, 1 = your own arc below", show: v => v ? "your arc" : "the zero", on: v => { FA.src = v; re(); } },
        { key: "dev", label: "Arc deviation", min: -4, max: 4, step: 0.05, value: FA.dev, hint: "your arc: y += deviation·sin(3·c·t)", show: v => fmt(v, 2), on: v => { FA.dev = v; re(); } },
        { key: "ex", label: "Arc end X", min: -20, max: 20, step: 0.1, value: FA.ex, show: v => fmt(v, 1), on: v => { FA.ex = v; re(); } },
        { key: "ey", label: "Arc end Y", min: -20, max: 20, step: 0.1, value: FA.ey, show: v => fmt(v, 1), on: v => { FA.ey = v; re(); } },
        { key: "ez", label: "Arc end Z", min: -20, max: 20, step: 0.1, value: FA.ez, show: v => fmt(v, 1), on: v => { FA.ez = v; re(); } },
        { key: "res", label: "Arc resolution", min: 16, max: 600, step: 1, value: FA.res, int: 1, show: v => String(v), on: v => { FA.res = v; re(); } },
        { key: "iters", label: "Circle iterations", min: 1, max: 6, step: 1, value: FA.iters, int: 1, hint: "circles traced at C = 3d", show: v => String(v), on: v => { FA.iters = v; re(); } },
        { key: "d0", label: "First circle diameter", min: 0.4, max: 3, step: 0.05, value: FA.d0, show: v => fmt(v, 2), on: v => { FA.d0 = v; re(); } },
        { key: "aspect", label: "Ellipse ratio", min: 0.3, max: 1, step: 0.01, value: FA.aspect, hint: "1 = circle", show: v => fmt(v, 2), on: v => { FA.aspect = v; re(); } },
        { key: "rings", label: "Zeros shown as rings", min: 2, max: 12, step: 1, value: K, int: 1, show: v => String(v), on: v => { K = v; if (sel >= K) { sel = K - 1; const s = param("z"); if (s) s.set(K, true); } staticRings(); frame(); } },
        { key: "xmax", label: "Sweep up to x", min: 10, max: 2000, step: 1, value: Xmax, int: 1, show: v => String(v), on: v => { Xmax = v; const s = param("x"); if (s) { s.max = v; if (s.range) s.range.max = v; s.num.max = v; if (X > v) s.set(v); } } }
      ]);
      prog = G.playing ? 0 : 1.3; frame(); drawFA();
    },
    onK() { staticRings(); frame(); },
    tick(dt) {
      if (G.playing) {
        prog += dt * G.speed / 4; if (prog > 1.6) prog = 0;
        X += dt * G.speed * X * (prog < 1.3 ? 0.012 : 0.09); if (X > Xmax) X = 2; frame();
        const s = param("x"); if (s) s.set(X, true);
      }
      drawFA();
    },
    read() {
      const i = info; if (!i.g || !fa) return;
      const segs = fa.segs, dlist = segs.slice(0, 4).map(q => fmt(2 * q.rAe, 2)).join(", ") + (segs.length > 4 ? " …" : "");
      readout("Arc Edge measure", "Right: every zero is an arrow turning at speed γ; between two primes it sweeps an arc. Left: a finite arc, by default that same arrow's path over " + FA.curves + " prime gaps, one curve per gap. Arc Edge splits each curve into eighth-sections and solves it with the circle whose exact 1/8 is one section (gold); cyan is the curve's true bend. Above, circles traced at C = 3d stop short of closing.", [
        ["Zero", "½ + " + i.g.toFixed(4) + "i", "cy"], ["Prime gap at x", i.p + " → " + i.q, "hi"],
        ["Eighth-turns (" + Kname() + ")", fmt(i.eK, 3), "hi"],
        ["Finite arc", FA.src ? "your arc" : "primes " + fa.primes[0] + " to " + fa.primes[fa.primes.length - 1]],
        ["Curves, an", String(segs.length), "hi"], ["Eighth-sections", fmt(segs.reduce((a, q) => a + q.nE, 0), 1)], ["Arc length", fmt(fa.total, 3)],
        ["Arc Edge circles, d", dlist, "hi"], ["Ends meet?", "no, " + fmt(fa.gap, 2) + " apart", "co"]
      ]);
      const turnSum = segs.reduce((s, q) => s + q.turn, 0), dPi = segs.reduce((s, q) => s + 8 * q.sec / PI, 0) / segs.length, dAe = segs.reduce((s, q) => s + 8 * q.sec / 3, 0) / segs.length, dTrue = segs.filter(q => isFinite(q.rOsc)).reduce((s, q, _, A) => s + 2 * q.rOsc / A.length, 0);
      overlay("Arc Edge vs π · finite arc and gap " + i.p + " → " + i.q, [
        ["Zero's turn, in eighths", fmt(i.ePi, 3), fmt(i.eAe, 3), pct(i.eAe, i.ePi)],
        ["Arc's total bend, in eighths", fmt(turnSum / (PI / 4), 2), fmt(turnSum / 0.75, 2), pct(turnSum / 0.75, turnSum / (PI / 4))],
        ["Circle per eighth, mean d", fmt(dPi, 3), fmt(dAe, 3), pct(dAe, dPi)],
        ["True bend, mean d", fmt(dTrue, 3), fmt(dTrue, 3), ""],
        ["One full circumference turns", "2π = 6.283", "6.000", "−0.283 rad"]
      ], "A circle traced at the Arc Edge length 3d turns 6 rad, 0.283 short of closing: just past the last perfect circle, so it's finite. Each curve splits into eighth-sections; its gold circle has one section as its exact 1/8. With π that circle matches the true bend (cyan); Arc Edge's is π/3 larger.");
    },
    tags() {
      for (let k = 0; k < K; k++) tag(RX + rad(k), 0, -GAP * k, (k === sel ? "▶ " : "") + "γ" + (k + 1) + " = " + ZEROS[k].toFixed(2), k === sel ? "g" : "c");
      tag(RX, rad(0) + 0.5, 0, "x = " + X.toFixed(2));
      if (!fa) return;
      const P = fa.pts;
      if (fa.primes) fa.bounds.forEach((b, j) => tag(FX + P[b][0], P[b][1], P[b][2], String(fa.primes[j]), "p"));
      fa.segs.forEach((q, j) => { if (prog * (P.length - 1) >= q.i1) { const c = V.add(P[q.m], V.k(q.N, q.rAe)); tag(FX + c[0], c[1], c[2], "d = " + fmt(2 * q.rAe, 2), "g"); } });
      if (prog >= 1) tag(-0.5, 5.6 + FA.d0 * 1.2 * FA.aspect, -9, "traced at C = 3d: each stops 0.283 rad short of closing", "c");
    },
    stats: () => ({ x: Math.round(X * 100) / 100, zeros: sel + 1, turns: FA.curves, L: fa ? Math.round(fa.total * 1000) / 1000 : undefined, d: FA.d0 })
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
  camTo.t.fromArray(v.cam.t); camTo.p.fromArray(v.cam.p).sub(camTo.t).multiplyScalar(narrow ? 1.75 : 1).add(camTo.t); camT = quiet ? 1 : 0;
  if (quiet) { camera.position.copy(camTo.p); controls.target.copy(camTo.t); }
  $("#viewName").textContent = { strip: "Strip", stairs: "Staircase", arc: "Arc Edge", off: "Off the line" }[m];
  v.enter(); v.read();
  if (!quiet) BEACON.track(m, {});
  try { history.replaceState(null, "", "#" + m); } catch (e) {}
}
document.querySelectorAll("#modes [data-m]").forEach(b => b.addEventListener("click", () => go(b.dataset.m)));

/* =================================================================== play, speed, Inputs, circle measure */
const playBtn = $("#play");
function setPlay(on) { G.playing = on; playBtn.setAttribute("aria-pressed", String(on)); playBtn.textContent = on ? "❚❚ Pause" : "▶ Play"; }
playBtn.addEventListener("click", () => setPlay(!G.playing)); setPlay(G.playing);
const speed = $("#speed");
speed.addEventListener("input", () => { G.speed = +speed.value; $("#speedV").textContent = G.speed.toFixed(1) + "×"; }); speed.dispatchEvent(new Event("input"));
const kSel = $("#kmode"), kNum = $("#kval");
function setK() {
  G.Kmode = kSel.value; kNum.disabled = G.Kmode !== "custom";
  G.K = G.Kmode === "pi" ? PI : G.Kmode === "ae" ? AEK : Math.min(4, Math.max(2.5, +kNum.value || PI));
  if (G.Kmode !== "custom") kNum.value = +G.K.toFixed(6);
  $("#kBadge").textContent = "Circles: " + Kname();
  VIEW[mode].onK(); VIEW[mode].read();
}
kSel.addEventListener("change", setK); kNum.addEventListener("change", setK);
$("#reset").addEventListener("click", () => { kSel.value = "pi"; speed.value = 1; speed.dispatchEvent(new Event("input")); location.reload(); });

const panels = { solve: $("#solve"), inputs: $("#inputs") }, btns = { solve: $("#solveBtn"), inputs: $("#inputsBtn") };
function openPanel(which) {
  Object.keys(panels).forEach(k => { const on = k === which && panels[k].hidden; panels[k].hidden = !on; btns[k].setAttribute("aria-expanded", String(on)); });
}
btns.solve.addEventListener("click", () => openPanel("solve")); btns.inputs.addEventListener("click", () => openPanel("inputs"));
$("#kBadge").addEventListener("click", () => { if (panels.inputs.hidden) openPanel("inputs"); });
document.querySelectorAll(".panelClose").forEach(b => b.addEventListener("click", () => openPanel(null)));
$("#aeToggle").addEventListener("click", () => { const closed = $("#ae").classList.toggle("closed"); $("#aeToggle").setAttribute("aria-expanded", String(!closed)); });
if (innerWidth / innerHeight < 0.9) { $("#ae").classList.add("closed"); $("#aeToggle").setAttribute("aria-expanded", "false"); }

/* =================================================================== SOLVE */
const solve = panels.solve;
solve.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
  solve.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-selected", String(x === b)));
  solve.querySelectorAll("form").forEach(f => { f.hidden = f.dataset.s !== b.dataset.s; });
}));
const rows = r => "<table>" + r.map(x => `<tr><td>${x[0]}</td><td class="${x[2] || ""}">${x[1]}</td></tr>`).join("") + "</table>";
const SOLVERS = {
  count(f) {
    const x = Math.min(2e7, Math.max(2, Math.floor(+f.x.value))), t = performance.now(), pi = M.piExact(x), li = M.Li(x), r = M.R(x), lx = x / Math.log(x);
    const bound = Math.sqrt(x) * Math.log(x) / (8 * PI), boundAe = Math.sqrt(x) * Math.log(x) / (8 * AEK), gap = Math.abs(pi - li);
    return { stats: { x, ms: Math.round(performance.now() - t) }, html: rows([
      ["π(x), counted exactly", int(pi), "ok"], ["Gauss, x / ln x", fmt(lx, 1)], ["Li(x)", fmt(li, 1)], ["Riemann R(x)", fmt(r, 1)],
      ["|π(x) − Li(x)|", fmt(gap, 1)],
      ["Bound if RH is true", x >= 2657 ? fmt(bound, 1) : "applies from x ≥ 2657"],
      ["Same bound with Arc Edge's 3", x >= 2657 ? fmt(boundAe, 1) : "–"],
      ["Inside the bound?", x >= 2657 ? (gap < bound ? "yes" : "no") : "–", x >= 2657 ? (gap < bound ? "ok" : "warn") : ""]
    ]) + `<p class="note">The bound √x·ln x / 8π (Schoenfeld, 1976) holds for every x ≥ 2657 exactly when RH is true.</p>` };
  },
  nth(f) {
    const n = Math.min(1200000, Math.max(1, Math.floor(+f.n.value))), p = M.nthPrime(n), est = n * (Math.log(n) + Math.log(Math.log(Math.max(n, 3))) - 1);
    return { stats: { n }, html: rows([["Prime number " + int(n), int(p), "ok"], ["Estimate n(ln n + ln ln n − 1)", n > 5 ? int(est) : "–"], ["Off by", n > 5 ? fmt(100 * (est - p) / p, 2) + "%" : "–"], ["Check", M.isPrime(p) ? "prime" : "not prime", "ok"]]) };
  },
  zeros(f) {
    let a = Math.max(0, +f.a.value), b = Math.max(a + 0.5, +f.b.value); if (b - a > 2000) b = a + 2000;
    const t = performance.now(), z = M.findZeros(Math.max(a, 1), b), expect = Nsm(b, PI) - Nsm(a, PI), expAe = Nsm(b, AEK) - Nsm(a, AEK);
    return { stats: { t0: Math.round(a), t1: Math.round(b), found: z.length, ms: Math.round(performance.now() - t) }, html: rows([
      ["Zeros found on Re s = ½", int(z.length), "ok"], ["Expected (smooth count, π)", fmt(expect, 1)], ["Expected with Arc Edge's 3", fmt(expAe, 1)],
      ["Difference (π)", fmt(Math.abs(z.length - expect) < 0.05 ? 0 : z.length - expect, 1), Math.abs(z.length - expect) < 2.5 ? "ok" : "warn"]
    ]) + `<div class="zl">${z.slice(0, 400).map(v => v.toFixed(4)).join(" ")}${z.length > 400 ? " …" : ""}</div><p class="note">Found by sign changes of the Riemann–Siegel Z(t), which is real on the line. A difference within a couple of zeros is the normal wobble of the count.${b - a >= 2000 ? " Searches are capped at a span of 2000." : ""}</p>` };
  },
  arcedge(f) {
    const d = Math.max(0, +f.d.value), L = Math.max(0, +f.L.value), turns = Math.max(1, Math.round(+f.turns.value));
    const s3 = AE.section3(L || 1, turns);
    return { stats: { d, L, turns }, html: rows([
      ["Circumference √((3d)²)", fmt(AE.circumference(d), 6), "ok"], ["Area (√((3d)²))²", fmt(AE.area(d), 6)], ["Sphere volume", fmt(AE.sphereVolume(d), 6)], ["Sphere surface", fmt(AE.sphereSurface(d), 6)],
      ["Same d with π: πd", fmt(PI * d, 6)],
      ["Arc L in " + turns + " curve" + (turns > 1 ? "s" : "") + ": an", String(s3.an)],
      ["xc, last circle too small", s3.xc ? "d = " + fmt(s3.xc.d, 4) : "–"], ["ycn, first circle too large", s3.ycn ? "d = " + fmt(s3.ycn.d, 4) : "–"],
      ["yn, circles tried", String(s3.yn)], ["m, exact 1/8 match", "d = " + fmt(s3.m.d, 6), "ok"],
      ["Builder x, y, z", s3.builder.x + ", " + fmt(s3.builder.y, 4) + ", " + fmt(s3.builder.z, 4)]
    ]) + `<p class="note">Arc Edge &amp; Circumference by Justin Craig Venable. Its circumference √((3d)²) equals 3d, so it reads ${fmt((1 - 3 / PI) * 100, 2)}% under πd for the same d.</p>` };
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
  if (w / h < 0.9) camera.setViewOffset(w, h, 0, h * 0.16, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  uniforms.uPx.value = renderer.getPixelRatio() * Math.min(1.2, Math.max(0.7, h / 900));
}
addEventListener("resize", size); size();
const clock = new THREE.Clock(); let readT = 0;
function loop() {
  const dt = Math.min(0.05, clock.getDelta()); uniforms.uTime.value += REDUCED ? 0 : dt;
  if (camT < 1) { camT = Math.min(1, camT + dt / 1.2); const e = camT * camT * (3 - 2 * camT); camera.position.lerpVectors(camFrom.p, camTo.p, e); controls.target.lerpVectors(camFrom.t, camTo.t, e); }
  const v = VIEW[mode]; v.tick(dt);
  if ((readT += dt) > 0.25) { readT = 0; v.read(); }
  controls.update(); renderer.render(scene, camera);
  tagsUsed = 0; v.tags(); placeTags(v.G);
  requestAnimationFrame(loop);
}
zerosReady.then(() => { const h = location.hash.slice(1); go(VIEW[h] ? h : "strip", true); BEACON.track(mode, {}); loop(); });
window.__zeta = { go, get mode() { return mode; }, VIEW, scene, G, setPlay, step(dt) { VIEW[mode].tick(dt); VIEW[mode].read(); } };

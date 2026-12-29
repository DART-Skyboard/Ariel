// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-tail.js) for Tessera Rig Viewer.
// The tail: 11 bones as a chain of damped direction springs in world space. A pose curve gives it muscle, every segment also follows the one before it
// (so motion travels outward as a wave), root acceleration and gravity give it weight. Capsules round body and hind legs keep it off her; contact planes from the drawn surfaces (anim-touch.js) keep it on top of bark, rock and ground.
import { BONES, BONE_INDEX, TIPS } from './skeleton.js';
import { V3, Q4, cl } from './anim-ik.js';
const N = 11, base = BONE_INDEX.tail1, H = 1 / 120;
export function createTail() {
  const rest = []; for (let i = 0; i < N; i++) { const b = BONES[base + i]; rest.push(V3(b[2], b[3], b[4])); } rest.push(V3(...TIPS.tail));
  const len = [], d0 = [], R = []; for (let i = 0; i < N; i++) { const e = rest[i + 1].clone().sub(rest[i]); len.push(e.length()); d0.push(e.normalize()); } for (let i = 0; i <= N; i++) R.push(0.034 - 0.0016 * i);
  const x = [], d = [], dv = [], out = [], caps = []; for (let i = 0; i <= N; i++) x.push(V3()); for (let i = 0; i < N; i++) { d.push(V3()); dv.push(V3()); out.push(Q4()); } for (let i = 0; i < 7; i++) caps.push({ a: V3(), b: V3(), r: 0, on: false });
  const v = V3(), u = V3(), w = V3(), pose = V3(), pp = V3(), q = Q4(), qi = Q4(), Qb = Q4(), prevBase = V3(), base0 = V3(), vel = V3(), nv = V3(), acc = V3(), qPrev = Q4(), pitch = new Float64Array(N), yaw = new Float64Array(N); let init = false;
  function sub(h, g, om, z) {
    x[0].copy(base0);
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1), c = Math.cos(pitch[i]); pose.set(Math.sin(yaw[i]) * c, -Math.sin(pitch[i]), -Math.cos(yaw[i]) * c).applyQuaternion(Qb); v.copy(pose);
      if (i) { u.copy(d[i - 1]).sub(pp).add(pose).normalize(); v.lerp(u, 0.35 + 0.3 * f).normalize(); } pp.copy(pose);
      const o = i ? om * (1.5 - 0.75 * f) : om * 3.2, k = o * o; v.sub(d[i]).multiplyScalar(k).addScaledVector(dv[i], -2 * z * o); v.y -= g * (0.4 + f); v.addScaledVector(acc, -(0.12 + 0.6 * f));
      dv[i].addScaledVector(v, h); const l2 = dv[i].length(); if (l2 > 14) dv[i].multiplyScalar(14 / l2); d[i].addScaledVector(dv[i], h).normalize(); dv[i].addScaledVector(d[i], -dv[i].dot(d[i]));
      const p = x[i + 1].copy(x[i]).addScaledVector(d[i], len[i]); let hit = false; const r = R[i + 1];
      if (i > 0) for (const c2 of caps) { if (!c2.on) continue; u.subVectors(c2.b, c2.a); w.subVectors(p, c2.a); const t = cl(w.dot(u) / (u.lengthSq() + 1e-9), 0, 1); w.addScaledVector(u, -t); const l = w.length(), m = c2.r + r; if (l < m && l > 1e-5) { p.addScaledVector(w, (m - l) / l * (i < 2 ? 0.3 : 1)); hit = true; } }
      // fine contact (anim-touch.js): the drawn surface under the middle and the end of this bone. Twice, because turning the bone to free one can press the other
      if (T.pn) for (let it = 0; it < 2; it++) { let moved = false; for (let j = 2 * i; j < 2 * i + 2; j++) { const end = j & 1; for (let k = 0, o = j * T.pk * 5; k < T.pn[j]; k++, o += 5) { const nx = T.pl[o], ny = T.pl[o + 1], nz = T.pl[o + 2], a = end ? p.x : (p.x + x[i].x) / 2, b = end ? p.y : (p.y + x[i].y) / 2, c = end ? p.z : (p.z + x[i].z) / 2, e = T.pl[o + 3] + T.pr[j] - nx * a - ny * b - nz * c; if (e <= 0) continue; const m = Math.min(end ? e : 2 * e, len[i]); p.x += nx * m; p.y += ny * m; p.z += nz * m; moved = true; } } if (!moved) break; hit = true; u.subVectors(p, x[i]); p.copy(x[i]).addScaledVector(u, len[i] / (u.length() || 1)); }
      if (hit) { u.subVectors(p, x[i]).normalize(); w.subVectors(u, d[i]); const l = w.length(); if (l > 1e-6) { w.multiplyScalar(1 / l); const into = dv[i].dot(w); if (into < 0) dv[i].addScaledVector(w, -into); } d[i].copy(u); dv[i].multiplyScalar(Math.exp(-6 * h)); p.copy(x[i]).addScaledVector(u, len[i]); }
    }
  }
  const T = { rest, x, R, len, pitch, yaw, caps, /* contact planes, filled by anim-touch.js */ pn: null, pl: null, pr: null, pk: 3, out, reset() { init = false; },
    /** basePos/baseQ: world position of the tail root and world frame of the pose curve. g = droop, om = muscle frequency (rad/s), z = damping ratio. out[i] = orientation relative to baseQ. */
    update(dt, basePos, baseQ, g, om, z) {
      if (!init || prevBase.distanceToSquared(basePos) > 9) { init = true; for (let i = 0; i < N; i++) { d[i].copy(d0[i]).applyQuaternion(baseQ); dv[i].set(0, 0, 0); } prevBase.copy(basePos); qPrev.copy(baseQ); vel.set(0, 0, 0); acc.set(0, 0, 0); }
      if (dt > 1e-5) {
        nv.subVectors(basePos, prevBase).multiplyScalar(1 / dt); v.subVectors(nv, vel).multiplyScalar(1 / dt); vel.copy(nv); const l = v.length(); if (l > 60) v.multiplyScalar(60 / l); acc.lerp(v, 1 - Math.exp(-12 * dt));
        const n = cl(Math.ceil(dt / H - 0.01), 1, 6), h = Math.min(dt / n, 0.012); for (let k = 1; k <= n; k++) { base0.lerpVectors(prevBase, basePos, k / n); Qb.copy(qPrev).slerp(baseQ, k / n); sub(h, g, om, z); }
      }
      prevBase.copy(basePos); qPrev.copy(baseQ); qi.copy(baseQ).conjugate(); for (let i = 0; i < N; i++) { v.copy(d[i]).applyQuaternion(qi); out[i].copy(q.setFromUnitVectors(d0[i], v)); }
    } };
  return T;
}

// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-ik.js) for Tessera Rig Viewer.
// Math + analytic leg IK for the panther. Everything works in GROUP space (group = the object the controller moves).
// Convention: a segment "hangs" along d (rest ~ -Y), the bending plane has normal n (rest ~ +X). Angles inside a plane are
// measured from the down direction, positive = the lower end is further FORWARD.
import * as THREE from 'three';
import { BONES, BONE_INDEX } from './skeleton.js';
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q4 = () => new THREE.Quaternion();
export const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), cl = (x, a, b) => (x < a ? a : x > b ? b : x), mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const ease = (k, dt) => 1 - Math.exp(-k * dt);
export const frac = (x) => x - Math.floor(x);
export const wrap1 = (x) => { x = frac(x); return x > 0.5 ? x - 1 : x; }; // phase error -0.5..0.5
export const restPos = (n) => { const b = BONES[BONE_INDEX[n]]; return V3(b[2], b[3], b[4]); };

/** yaw (about Y), pitch (about X, + = nose down), roll (about Z, + = left side up) -> quaternion, applied roll, pitch, yaw. No allocation. */
export function qYPR(o, y, p, r) { const a = Math.cos(y / 2), b = Math.sin(y / 2), c = Math.cos(p / 2), d = Math.sin(p / 2), e = Math.cos(r / 2), f = Math.sin(r / 2); return o.set(a * d * e + b * c * f, b * c * e - a * d * f, a * c * f - b * d * e, a * c * e + b * d * f); }
export const qX = (o, a) => o.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
/** Quaternion from orthonormal axes X, Y, Z given as components. */
function qAxes(o, a, b, c, d, e, f, g, h, i) { // columns X=(a,b,c) Y=(d,e,f) Z=(g,h,i)
  const t = a + e + i; let s; if (t > 0) { s = 0.5 / Math.sqrt(t + 1); return o.set((f - h) * s, (g - c) * s, (b - d) * s, 0.25 / s); }
  if (a > e && a > i) { s = 2 * Math.sqrt(1 + a - e - i); return o.set(0.25 * s, (d + b) / s, (g + c) / s, (f - h) / s); }
  if (e > i) { s = 2 * Math.sqrt(1 + e - a - i); return o.set((d + b) / s, 0.25 * s, (h + f) / s, (g - c) / s); }
  s = 2 * Math.sqrt(1 + i - a - e); return o.set((g + c) / s, (h + f) / s, 0.25 * s, (b - d) / s);
}
/** Orientation of a hanging segment: d = unit direction down the bone, n = unit hinge axis, perpendicular. */
export const qHang = (o, d, n) => qAxes(o, n.x, n.y, n.z, -d.x, -d.y, -d.z, d.y * n.z - d.z * n.y, d.z * n.x - d.x * n.z, d.x * n.y - d.y * n.x);

const X = V3(1, 0, 0), t1 = V3(), t2 = V3(), t3 = V3(), vh = V3(), xp = V3(), p = V3(), n = V3(), pp = V3(), d1 = V3(), d2 = V3(), d3 = V3(), fw = V3(), up = V3(), nn = V3(), q1 = Q4(), q2 = Q4();
/** Fills vh (unit from->to), pp (in-plane forward), n (plane normal) for a limb, with the plane swivelled by sw about the limb line. Returns the distance. */
function plane(from, to, xref, sw) {
  vh.subVectors(to, from); const d = vh.length() || 1e-6; vh.multiplyScalar(1 / d); const k = xref.dot(vh); xp.copy(xref).addScaledVector(vh, -k).normalize();
  p.crossVectors(vh, xp); const c = Math.cos(sw), s = Math.sin(sw); pp.copy(p).multiplyScalar(c).addScaledVector(xp, s); n.copy(xp).multiplyScalar(c).addScaledVector(p, -s); return d;
}
const dirAt = (o, a) => o.copy(vh).multiplyScalar(Math.cos(a)).addScaledVector(pp, Math.sin(a));
const acos = (x) => Math.acos(cl(x, -1, 1));
/** Rest swivel of the middle joint about the line from->to. sign +1: joint points forward (stifle), -1: backward (elbow). */
function restSwivel(a, m, b, sign) { plane(a, b, X, 0); t1.subVectors(m, a); t1.addScaledVector(vh, -t1.dot(vh)); return Math.atan2(sign * t1.dot(xp), sign * t1.dot(p)); }
const invHang = (dir, nrm) => { const d = dir.clone().normalize(), m = nrm.clone(); m.addScaledVector(d, -m.dot(d)).normalize(); return qHang(Q4(), d, m).conjugate(); };

/** Max stretch of leg bones when a planted paw is slightly out of reach: invisible, and it removes the last pops. */
const STRETCH = 1.045, SOFT = 0.985;

/** Static data for one leg. side 'L'|'R'. */
export function makeLeg(fore, side) {
  const N = fore ? ['scapula', 'humerus', 'radius', 'carpus', 'handToe'] : ['femur', 'tibia', 'tarsus', 'footToe'], P = N.map((b) => restPos(b + side)), pre = fore ? 'f' : 'h', toe = V3();
  for (let i = 1; i < 5; i++) toe.addScaledVector(restPos(pre + i + 'a' + side), 0.25);
  const g = { fore, side: side === 'L' ? 1 : -1, name: side + (fore ? 'F' : 'H'), idx: N.map((b) => BONE_INDEX[b + side]), rest: P, toe, padY: toe.y,
    toes: [1, 2, 3, 4].map((i) => ['a', 'b', 'c'].map((c) => BONE_INDEX[pre + i + c + side])), dew: fore ? [BONE_INDEX['dewa' + side], BONE_INDEX['dewb' + side]] : null,
    off: P.map((v, i) => (i ? v.clone().sub(P[i - 1]) : v.clone())), len: P.map((v, i) => (i ? v.distanceTo(P[i - 1]) : 0)), pawOff: P[P.length - 1].clone().sub(toe), inv: [], reach: 0, mt: 0, stretch: 1 };
  const e = fore ? 1 : 0, last = P.length - 1; g.sw0 = restSwivel(P[e], P[e + 1], P[fore ? 3 : last], fore ? -1 : 1);
  plane(P[e], P[fore ? 3 : last], X, g.sw0); const nr = n.clone(); if (fore) g.inv.push(null); for (let i = e; i < last; i++) g.inv.push(invHang(g.off[i + 1], nr));
  // rest angles: hind = offset between femur and metatarsus (they move as a pantograph); both = metapodial lean in the paw frame
  const ang = (v) => Math.atan2(v.z, -v.y); g.mt0 = ang(g.off[last]); g.delta0 = ang(g.off[1]) - g.mt0; g.scapV = fore ? g.off[1].clone() : null;
  if (fore) { fw.crossVectors(nr, up.set(0, 1, 0)).normalize(); nn.crossVectors(up, fw); g.inv[3] = invHang(g.off[4], nn); }
  return g;
}

/** Hind leg. H hip joint, xref pelvis +X, A toe-base target, Qf flat paw orientation, rho heel raise, o: {swivel, delta, mtAbs, mtW}.
 *  Writes group-space orientations into out[0..3] (femur, tibia, tarsus, footToe). Femur and metatarsus stay near parallel: that is how a cat's leg folds. */
export function solveHind(g, H, xref, A, Qf, rho, o, out) {
  const L1 = g.len[1], L2 = g.len[2], L3 = g.len[3], M = t2; q1.copy(Qf).multiply(qX(q2, rho)); M.copy(g.pawOff).applyQuaternion(q1).add(A); out[3].copy(q1);
  let d = plane(H, M, xref, g.sw0 + o.swivel); const D = o.delta, cD = Math.cos(D), La = Math.sqrt(L1 * L1 + L3 * L3 + 2 * L1 * L3 * cD), eps = Math.atan2(L3 * Math.sin(D), L1 + L3 * cD), max = La + L2;
  g.reach = d / max; let k = 1; if (d > max * SOFT) k = Math.min(STRETCH, d / (max * SOFT)); d = Math.min(d / k, max * SOFT); d = Math.max(d, 0.2);
  const af = acos((La * La + d * d - L2 * L2) / (2 * La * d)) + eps; let am = af - D; dirAt(d3, am);
  up.set(0, 1, 0).applyQuaternion(Qf); fw.crossVectors(n, up).normalize(); g.mt = Math.atan2(d3.dot(fw), -d3.dot(up));
  if (o.mtW > 0) { const m = mix(g.mt, o.mtAbs, o.mtW); d3.copy(up).multiplyScalar(-Math.cos(m)).addScaledVector(fw, Math.sin(m)); g.mt = m; }
  dirAt(d1, af);
  if (o.mtW > 0) { t3.copy(M).addScaledVector(d3, -L3 * k); let e = plane(H, t3, xref, g.sw0 + o.swivel) / k; e = cl(e, Math.abs(L1 - L2) + 0.004, (L1 + L2) * 0.995); dirAt(d1, acos((L1 * L1 + e * e - L2 * L2) / (2 * L1 * e))); t1.copy(H).addScaledVector(d1, L1 * k); d2.subVectors(t3, t1).normalize(); }
  else { t1.copy(H).addScaledVector(d1, L1 * k); t3.copy(vh).multiplyScalar(d * k).add(H).addScaledVector(d3, -L3 * k); d2.subVectors(t3, t1).normalize(); }
  g.stretch = k; g.knee = acos(-d1.dot(d2)); g.hock = acos(-d2.dot(d3));
  perp(nn, n, d1); qHang(out[0], d1, nn).multiply(g.inv[0]); perp(nn, n, d2); qHang(out[1], d2, nn).multiply(g.inv[1]); perp(nn, n, d3); qHang(out[2], d3, nn).multiply(g.inv[2]);
}
const perp = (o, a, d) => o.copy(a).addScaledVector(d, -a.dot(d)).normalize();

/** Fore leg below the scapula. S shoulder joint, mu metacarpal lean in the paw frame. out[0..3] = humerus, radius, carpus, handToe. */
export function solveFore(g, S, xref, A, Qf, rho, mu, swivel, out, guard = 0, limit = false) {
  const L1 = g.len[2], L2 = g.len[3], L3 = g.len[4], M = t2, W = t3; q1.copy(Qf).multiply(qX(q2, rho)); M.copy(g.pawOff).applyQuaternion(q1).add(A); out[3].copy(q1);
  up.set(0, 1, 0).applyQuaternion(Qf); plane(S, M, xref, g.sw0 + swivel); fw.crossVectors(n, up).normalize(); d3.copy(up).multiplyScalar(-Math.cos(mu)).addScaledVector(fw, Math.sin(mu));
  let k = 1; W.copy(M).addScaledVector(d3, -L3); if (guard > 0) { const c = W.distanceTo(S); if (c < 0.23) W.addScaledVector(up, -guard * (0.23 - c)); } // a folded leg never brings the wrist up to the shoulder: the elbow would flip
  let d = plane(S, W, xref, g.sw0 + swivel); const max = L1 + L2; g.reach = d / max;
  if (d > max * 0.94) { const over = sat((d / max - 0.94) * 5) * (1 - 0.7 * guard); t1.subVectors(M, S); mu = mix(mu, Math.atan2(t1.dot(fw), -t1.dot(up)), over); d3.copy(up).multiplyScalar(-Math.cos(mu)).addScaledVector(fw, Math.sin(mu)); W.copy(M).addScaledVector(d3, -L3); d = plane(S, W, xref, g.sw0 + swivel); } // long reach: the wrist opens in line with the limb
  if (d > max * SOFT) k = Math.min(STRETCH, d / (max * SOFT));
  if (k > 1) { W.copy(M).addScaledVector(d3, -L3 * k); d = plane(S, W, xref, g.sw0 + swivel); }
  d = cl(d / k, 0.128, max * SOFT); dirAt(d1, -acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))); t1.copy(S).addScaledVector(d1, L1 * k); W.copy(S).addScaledVector(vh, d * k); d2.subVectors(W, t1).normalize();
  if (limit) { // wrist limit in the swing: the hand folds back at most ~115 deg, and never through the forearm
    const a2 = Math.atan2(d2.dot(fw), -d2.dot(up)); let dev = mu - a2; dev -= Math.round(dev / 6.28318) * 6.28318; if (dev > 1.6) dev -= 6.28318; const m2 = a2 + cl(dev, -2, 0.9), e = (m2 - mu) * guard;
    if (Math.abs(e) > 1e-4) { mu += e; d3.copy(up).multiplyScalar(-Math.cos(mu)).addScaledVector(fw, Math.sin(mu)); out[3].copy(Qf).multiply(qX(q2, rho - e)); } }
  g.stretch = k; g.mt = mu; g.elbow = acos(-d1.dot(d2)); g.wrist = acos(-d2.dot(d3));
  perp(nn, n, d1); qHang(out[0], d1, nn).multiply(g.inv[1]); perp(nn, n, d2); qHang(out[1], d2, nn).multiply(g.inv[2]); perp(nn, n, d3); qHang(out[2], d3, nn).multiply(g.inv[3]);
}

// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-touch.js + src/core/touch.js:put) for Tessera Rig Viewer.
// What the panther's body touches, asked once a frame of the fine contact surfaces (core/touch.js): planes for the tail, a lift for the belly, holds for the paws.
// Everything here has a rough fallback, so she still behaves while a surface is being indexed or when nobody registered a mesh.
import { BONES, BONE_INDEX, TIPS } from './skeleton.js';
import { V3, Q4, cl, ease } from './anim-ik.js';
// Inlined from dartsolarpunk/coral (src/core/touch.js)
function put(out, o, n, K, x, y, z, D, gap) {
  let k = 0; while (k < n && out[o + k * 5 + 4] <= gap) { const q = o + k * 5; if (out[q] * x + out[q + 1] * y + out[q + 2] * z > 0.995) return n; k++; } if (k >= K) return n;
  for (let j = Math.min(n, K - 1); j > k; j--) for (let e = 0; e < 5; e++) out[o + j * 5 + e] = out[o + (j - 1) * 5 + e]; const q = o + k * 5; out[q] = x; out[q + 1] = y; out[q + 2] = z; out[q + 3] = D; out[q + 4] = gap; return Math.min(K, n + 1);
}

const N = 11, NP = 2 * N, K = 3; // tail probes: middle and end of every bone, up to 3 planes each
/** Radius of the drawn tail at every probe, read from her own (dense) skin, so a new model brings its own thickness. */
function thickness(group) {
  const R = Float64Array.from({ length: NP }, (_, j) => 0.055 - 0.0016 * j), b0 = BONE_INDEX.tail1, joint = (k) => (k < N ? BONES[b0 + k].slice(2) : TIPS.tail); let best = null;
  group.traverse((o) => { if (o.isSkinnedMesh && (!best || o.geometry.attributes.position.count > best.count) && !/shadow|whisk|parts|eyes/.test(o.name)) { best = o.geometry.attributes.position; best.g = o.geometry; } }); if (!best) return R;
  const P = best, si = best.g.attributes.skinIndex, sw = best.g.attributes.skinWeight, M = new Float64Array(NP); if (!si || !sw) return R;
  for (let i = 0; i < P.count; i++) { let k = -1, w = 0; for (let j = 0; j < 4; j++) { const q = sw.getComponent(i, j); if (q > w) { w = q; k = si.getComponent(i, j); } } k -= b0; if (k < 0 || k >= N) continue;
    const a = joint(k), b = joint(k + 1), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = P.getX(i) - a[0], py = P.getY(i) - a[1], pz = P.getZ(i) - a[2], t = cl((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1), r = Math.hypot(px - dx * t, py - dy * t, pz - dz * t); for (let j = 0; j < NP; j++) if (Math.abs(k + t - (j + 1) / 2) < 0.3) M[j] = Math.max(M[j], r); }
  for (let j = 0; j < NP; j++) if (M[j] > 0.005) R[j] = Math.min(M[j], 0.075); return R;
}

export function createContact(ctx, { group, tail, legs }) {
  const ph = ctx.physics, T = () => ctx.touch, v = V3(), n = V3(), up = V3(), c = V3(), q = Q4(), p = V3(), shift = V3(), last = V3(), R = tail.pr = thickness(group), pl = tail.pl = new Float64Array(NP * K * 5), cnt = tail.pn = new Uint8Array(NP); tail.pk = K;
  const near = []; const OK = { tree: 'tree', trunk: 'tree', log: 'tree', perch: 'tree', rock: 'rock' }, belly = { out: 0, pitch: 0, on: 0 }; let lastDt = 0.016;
  const groundY = (x, z) => (ctx.terrainMaps?.heightAt ? ctx.terrainMaps.heightAt(x, z) : ph.groundY ? ph.groundY(x, z) : ctx.layout?.height?.(x, z) ?? 0);
  const held = [0, 0, 0, 0, 0];
  /** Feel for the wood from a little above where it was last, so a branch overhead is not taken for the trunk; from far out when that finds nothing. */
  const reach = (at, u, was) => T().feel(at, u, was + 0.45, 0.3, n) ?? T().feel(at, u, 1.35, 0.3, n);
  return { belly, stats: { planes: 0 },
    begin(dt) { lastDt = dt; group.matrixWorld.decompose(p, q, v); up.set(0, 1, 0).applyQuaternion(q); c.set(0, 0.25, -0.35).applyMatrix4(group.matrixWorld); T()?.update(c, 1.6); },
    /** Planes the tail has to stay in front of, one set per probe. base = where its root is now. */
    tail(base, swim) {
      const x = tail.x; shift.subVectors(base, last); if (shift.lengthSq() > 1) shift.set(0, 0, 0); const slack = Math.min(0.12, 0.035 + shift.length()); const give = 0.05 + shift.length(); last.copy(base); let sum = 0;
      near.length = 0; c.copy(x[6]).add(shift); for (const s of ph.near?.(c.x, c.z) || NONE) if (s.enabled && near.length < 12 && ph.sdf(s, c) < 1.1) { s._deep = OK[s.tag] && !s.rough && T()?.covers(OK[s.tag]) ? -0.2 : 1; near.push(s); }
      const wet = swim ? 1e4 : 0;
      for (let j = 0; j < NP; j++) {
        const i = j >> 1; if (j & 1) p.copy(x[i + 1]); else p.addVectors(x[i], x[i + 1]).multiplyScalar(0.5); p.add(shift); const r = R[j], o = j * K * 5; let m = T() ? T().contacts(p, r, slack, pl, o, K) : 0;
        for (const s of near) { const e = ph.sdf(s, p); if (e - r > slack || (s._deep < 0 && (m || e > s._deep))) continue; ph.sdfNormal(s, p, n); m = put(pl, o, m, K, n.x, n.y, n.z, n.dot(p) - e, e - r); } // things without a drawn mesh here, or a tail that woke up deep inside one
        const g = groundY(p.x, p.z) - wet; if (p.y - g < 0.5) { const e = 0.2, a = (groundY(p.x + e, p.z) - groundY(p.x - e, p.z)) / (2 * e), b = (groundY(p.x, p.z + e) - groundY(p.x, p.z - e)) / (2 * e), l = 1 / Math.sqrt(1 + a * a + b * b), D = (g - a * p.x - b * p.z) * l, gap = (p.y - a * p.x - b * p.z) * l - D - r; if (gap < slack) m = put(pl, o, m, K, -a * l, l, -b * l, D, gap); }
        for (let k = 0, e = o; k < m; k++, e += 5) if (pl[e + 4] < -give) pl[e + 3] += pl[e + 4] + give; // found deep inside something: come out over a few frames, never in one jump
        cnt[j] = m; sum += m;
      }
      this.stats.planes = sum;
    },
    /** Trunk climbing: the controller holds her on a round pipe; this is how far the real wood (buttress, flare, ridge) stands out under chest, belly and hips, and how it leans. */
    fit(on, dt, rush) {
      let out = 0, pitch = 0; if (on && T()?.covers('tree')) { const f = (i, x, z) => { v.set(x, 0, z).applyMatrix4(group.matrixWorld); return (held[i] = cl(reach(v, up, belly.on ? held[i] : 0.9) ?? 0, -0.15, 1.3)); }; const a = f(0, 0, 0.4), b = f(1, 0, -0.44), m = Math.max(f(2, 0, -0.02), f(3, 0.09, -0.2), f(4, -0.09, -0.2)); pitch = Math.atan2(b - a, 0.84); out = (a + b) / 2 + 0.02 * pitch; out = Math.max(out, m - 0.03); }
      const k = belly.on ? ease(out > belly.out ? (rush ? 60 : 26) : 10, dt) : 1; /* out of the wood at once, back down gently */ belly.on = on ? 1 : 0; belly.out += (out - belly.out) * k; belly.pitch += (cl(pitch, -0.6, 0.6) - belly.pitch) * k; return belly;
    },
    /** The bark under a paw. o = point on the pipe, e = straight out of it (both in group space), was = the answer last time. Returns metres the wood stands out along e; nOut = its normal, group space. */
    bark(o, e, nOut, was) { if (!T()?.covers('tree')) return null; v.copy(o).applyMatrix4(group.matrixWorld); p.copy(e).applyQuaternion(q); const h = reach(v, p, Math.max(was, belly.out)); if (h === null) return null; nOut.copy(n).applyQuaternion(qi.copy(q).conjugate()); return cl(h, -0.16, 1.3); },
    /** Same for rock: fine mesh where there is one, else the rough field (surf.probe). */
    rock(w, u, nn, surf) { const h0 = surf.probe(w, u, nn); if (!T()?.covers('rock')) return h0; const h = T().feel(w, u, 0.4, 0.45, n); if (h === null || h < h0 - 0.22) return h0; nn.copy(n); return h; },
  };
}
const qi = Q4(), NONE = [];

// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-climb.js) for Tessera Rig Viewer.
// Rock climbing for the panther: paws that find the real rock, and a stronger grip than on bark.
// Steep slopes: low, long, quick reaches in diagonal pairs. Walls: one paw at a time, wide forelegs, claws set, the body heaving up between holds.
// The animator owns the bones; this file fills the leg targets and the body pose channels for mode 'climb' while state.rock is true.
import { V3, Q4, sat, cl, mix, sstep, ease, frac, wrap1, qYPR } from './anim-ik.js';

const PAIRS = [0.5, 0, 0.06, 0.56], SINGLE = [0.5, 0, 0.25, 0.75], Y = V3(0, 1, 0); // when each paw lets go: LF, RF, LH, RH

export function createRockGrip({ legs, group, Gi, vel, beginSwing, touch, arc, feelRock }) {
  const v = V3(), up = V3(), n = V3(), t = V3(), q1 = Q4(), q2 = Q4(), gq = Q4(), gi = Q4(); let ph = 0, steep = 0;
  const hold = legs.map(() => ({ x: 0, z: 0, y: 0, n: V3(0, 1, 0), at: -1, x0: 0, z0: 0, y0: 0 }));
  /** Feel for the rock under (x,z) of the body's plane: height along the body's up and the local slope, both in group space. */
  function feel(h, x, z, surf) { v.set(x, 0, z).applyMatrix4(group.matrixWorld); h.y = cl(feelRock ? feelRock(v, up, n, surf) : surf.probe(v, up, n), -0.3, 0.34); h.n.copy(n).applyQuaternion(gi); if (h.n.y < 0.35) h.n.lerp(Y, 0.5).normalize(); h.x = x; h.z = z; }
  const lay = (l, nn, out) => out.setFromUnitVectors(Y, nn).multiply(qYPR(q2, (l.fore ? -0.34 : 0.2) * l.side, l.fore ? -0.1 : 0, 0));
  return {
    get phase() { return ph; },
    legs(dt, st) {
      group.matrixWorld.decompose(t, gq, n); gi.copy(gq).conjugate(); up.set(0, 1, 0).applyQuaternion(gq); steep += (sat(st.steep) - steep) * ease(5, dt); const grip = sat(st.grip);
      const lost = Math.hypot(vel.x - (st.climbSide || 0), vel.z - (st.climbV || 0)) > 1.3, cv = cl(lost ? vel.z : st.climbV || 0, -4.5, 4.5), cs = cl(lost ? vel.x : st.climbSide || 0, -2.5, 2.5), sp = Math.hypot(cv, cs), go = sp > 0.05;
      const f = Math.max(0.8, sp * mix(0.86, 1.1, steep)), D = mix(0.6, 0.74, steep), half = Math.min(D / (2 * f), 0.24 / Math.max(sp, 0.2)); if (go) ph = frac(ph + f * dt);
      const wideF = mix(0.17, 0.27, Math.max(steep, grip)), wideH = mix(0.15, 0.23, Math.max(steep, grip));
      for (const l of legs) {
        const h = hold[l.i], nx = l.side * (l.fore ? wideF : wideH), nz = l.fore ? mix(0.46, 0.5, steep) : mix(-0.4, -0.42, steep), off = mix(PAIRS[l.i], SINGLE[l.i], steep); l.nx = nx; l.nz = nz; l.age += dt;
        if (go) l.p += f * dt * (1 + cl(4 * wrap1(frac(ph - off) - l.p), -0.5, 0.9));
        if (l.stance) {
          l.L.copy(l.W).applyMatrix4(Gi); q1.setFromUnitVectors(Y, l.N); l.Lq.copy(gi).multiply(q1).multiply(q2.copy(l.Lo2 ||= Q4())); const dx = l.L.x - nx, dz = l.L.z - nz;
          if ((go && l.p >= D && l.p < 0.94) || ((Math.abs(dz) > 0.36 || Math.abs(dx) > 0.26 || Math.abs(l.L.y - l.g.padY) > 0.36) && l.age > 0.06)) { h.x0 = l.L.x; h.y0 = l.L.y; h.z0 = l.L.z; h.at = -1; beginSwing(l, go ? 0 : 5); l.lift = mix(0.09, 0.13, steep); } else if (l.p >= 1) l.p -= 1;
        }
        if (!l.stance) {
          const rem = Math.max((1 - l.p) / f, 1e-3); if (l.age === 0) { h.x0 = l.L.x; h.y0 = l.L.y; h.z0 = l.L.z; h.at = -1; }
          l.s += go && !(l.rate > 0) ? dt * (1 - l.s) / Math.max(dt, rem) : dt * Math.max(l.rate, 4); const s = sat(l.s), e = sstep(0, 0.92, s), tx = nx + cs * half, tz = nz + cv * half;
          if (h.at < 0 || s - h.at > 0.24 || s >= 1) { feel(h, tx, tz, st.surf); h.at = s; }
          const ty = h.y + l.g.padY * 0.75, over = Math.max(0, h.y - 0) * 0.35; l.L.set(mix(h.x0, tx, e), mix(h.y0, ty, e) + arc(s) * (l.lift + over), mix(h.z0, tz, e)); lay(l, h.n, q1); l.Lq.slerp(q1, Math.max(e, 0.12)); l.foldT = 0.6 * sstep(0, 0.2, s) * (1 - sstep(0.5, 0.88, s));
          if (s >= 1) { l.L.set(tx, ty, tz); l.W.copy(l.L).applyMatrix4(group.matrixWorld); l.N.copy(h.n).applyQuaternion(gq); lay(l, h.n, l.Lq); (l.Lo2 ||= Q4()).copy(q1.setFromUnitVectors(Y, l.N)).conjugate().multiply(gq).multiply(l.Lq); touch(l, !go); }
        } else l.foldT = 0;
        l.gyL = l.L.y - l.g.padY; l.lifted = false;
      }
    },
    /** Body pose into channel array o. C = channel numbers from the animator. */
    pose(o, st, C) {
      o.fill(0); const cv = st.climbV || 0, go = sat(Math.abs(cv) / 0.5), S = steep, g = sat(st.grip), pull = legs[0].L.z - legs[1].L.z, hind = legs[2].L.z - legs[3].L.z, beat = Math.sin(Math.PI * 4 * ph), down = cv < -0.05 ? 1 : 0; back += (down - back) * 0.08;
      o[C.AY] = mix(-0.3, -0.325, S) - 0.05 * g; o[C.AZ] = (0.035 * S * beat) * go - 0.05 * g; o[C.AX] = -pull * 0.07 * S;
      o[C.FLEX] = mix(0.06, 0.12, S) + mix(0.2 * Math.cos(Math.PI * 2 * ph), 0.13 * beat, S) * go + 0.22 * g; o[C.PITCH] = mix(-0.03, -0.08, S); o[C.BEND] = cl((st.climbSide || 0) * 0.26 + pull * 0.26 * S, -0.42, 0.42); o[C.TWIST] = pull * 0.16 - hind * 0.08; o[C.YAW] = -pull * 0.08 * S; o[C.ROLL] = pull * 0.06 * S;
      o[C.UP] = mix(0.12, 0.24, S) + 0.12 * back - 0.1 * g; o[C.HP] = mix(-0.12, -0.2, S) + 0.12 * back; o[C.HY] = 0.95 * back + cl((st.climbSide || 0) * 0.22, -0.4, 0.4); o[C.HR] = 0.22 * back;
      o[C.EARS] = 0.3 + 0.35 * Math.max(S * go, g); o[C.BROW] = 0.35 * S * go + 0.5 * g; o[C.LIP] = 0.25 * g; o[C.JAW] = 0.05 * go * S; o[C.TLIFT] = mix(0.5, 0.3, S); o[C.TSIDE] = -cl((st.climbSide || 0) * 0.5 - pull * 0.8, -0.7, 0.7);
    },
  };
}
let back = 0;

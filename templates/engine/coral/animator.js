// Ported from https://github.com/dartsolarpunk/coral (src/panther/animator.js) for Tessera Rig Viewer.
// Enhanced with in-place treadmillSpeed / forceIdle drivers so gaits and idle poses cycle cleanly on the studio stage.
// Procedural animation for the panther: gaits with planted feet, analytic leg IK, spine, head, face, tail, jump, climb, swim, idle life.
// createAnimator(ctx, {bones, group, skeleton}) -> {update(dt, state), roar(), shake(), setLook(worldPos|null), footPos, info}
// The controller owns group.position/quaternion; this file only writes bones. All pose maths is in GROUP space (origin on the ground, +Z nose, +X left).
import { BONES, BONE_INDEX, TIPS } from './skeleton.js';
import { V3, Q4, sat, cl, mix, sstep, ease, frac, wrap1, qYPR, qX, makeLeg, solveHind, solveFore, restPos } from './anim-ik.js';
import { createTail } from './anim-tail.js';
import { gaitAt, OFFSETS, CENTER, TRACK } from './anim-gait.js';
import { createRockGrip } from './anim-climb.js';
import { createContact } from './anim-touch.js';
import { diveFreq, diveLeg, divePose, DIVE_OFF } from './anim-dive.js';

// body pose channels. ax,ay,az = mid-spine offset; pitch + = nose down; flex + = back rounded (gathered); bend + = chest toward the left;
// up = neck elevation above horizontal; hp = head pitch (+ down)
const [AX, AY, AZ, PITCH, YAW, ROLL, FLEX, BEND, TWIST, PELV, UP, HP, HY, HR, JAW, EARS, BROW, LIP, TONGUE, TLIFT, TSIDE, TCURL, NF] = Array.from({ length: 23 }, (_, i) => i);
const I = BONE_INDEX, SP = ['hips', 'spine1', 'spine2', 'spine3', 'spine4', 'chest'].map((n) => I[n]), ST = [0, 0.24, 0.5, 0.74, 0.9, 1];
const NECK_UP0 = Math.atan2(0.052, 0.3), MODES = { ground: 0, air: 1, climb: 2, swim: 3 }, PI2 = Math.PI * 2, X0 = V3(1, 0, 0), Y0 = V3(0, 1, 0);
const RET = { rot: 0, z: 0.02, y: -0.01 };
const TWALK = [0.5, 0.8, 0.98, 1.02, 0.94, 0.76, 0.52, 0.24, -0.05, -0.32, -0.52], TRUN = [-0.12, -0.06, 0.02, 0.08, 0.13, 0.14, 0.1, 0.02, -0.08, -0.16, -0.22];

export function createAnimator(ctx, { bones, group }) {
  const bone = BONES.map((b) => bones[b[0]]), Q = BONES.map(Q4), P = BONES.map((b) => V3(b[2], b[3], b[4])), OFF = BONES.map((b) => { const q = b[1] ? BONES[I[b[1]]] : [0, 0, 0, 0, 0]; return V3(b[2] - q[2], b[3] - q[3], b[4] - q[4]); }), PAR = BONES.map((b) => (b[1] ? I[b[1]] : -1));
  const q1 = Q4(), q2 = Q4(), q3 = Q4(), Gq = Q4(), Gqi = Q4(), Qbody = Q4(), Qpel = Q4(), Qch = Q4(), Qhead = Q4(), Qneck = Q4(), Qw = Q4();
  const v1 = V3(), v2 = V3(), v3 = V3(), xH = V3(), xF = V3(), S = V3(), Gi = group.matrixWorld.clone();
  const hit = { y: 0, n: V3(0, 1, 0), s: null }, ground = (x, z, py) => { ctx.physics.groundAt(x, z, py, 0.42, hit); if (hit.y < py - 0.42 || hit.y > py + 0.6) { hit.y = cl(hit.y, py - 0.18, py + 0.6); hit.n.set(0, 1, 0); } return hit; }; // py = height of the body plane there; a paw over an edge just hangs
  const B = new Float64Array(NF), C = new Float64Array(NF), gait = {}, gaitC = { freq: 1, duty: 0.6, lift: 0.05, h: 0 };
  const outs = [Q4(), Q4(), Q4(), Q4()], hindO = { swivel: 0, delta: 0, mtAbs: 0, mtW: 0 };
  const footPos = [V3(), V3(), V3(), V3()];
  // legs: 0 LF, 1 RF, 2 LH, 3 RH
  const legs = [makeLeg(true, 'L'), makeLeg(true, 'R'), makeLeg(false, 'L'), makeLeg(false, 'R')].map((g, i) => ({ g, i, fore: g.fore, side: g.side, p: 0, stance: true, s: 1, rate: 0, W: V3(), N: V3(0, 1, 0), yaw: 0, L: g.toe.clone(), Lq: Q4(), Lo: Q4(), a: V3(), aq: Q4(), t0x: 0, t0z: 0, gy0: 0, gy1: 0, gyL: 0, n1: V3(0, 1, 0), nx: g.toe.x, nz: g.toe.z, lift: 0.05, load: 0.5, fold: 0, foldT: 0, rho: 0, mu: 0.3, th: 0, age: 0, off: 0, offT: 0, tilt: Q4(), tiltT: Q4(), ev: { pos: footPos[i], surface: 'grass', strength: 0, foot: i }, short: 0 }));
  const hipOff = legs.map((l) => OFF[l.g.idx[0]]), tail = createTail(), rnd = ctx.rng ? ctx.rng(977) : Math.random, contact = createContact(ctx, { group, tail, legs });
  const w = [1, 0, 0, 0]; let mode = 'ground', T = 0, phi = 0, gaitI = 0, wT = 0, wG = 0, moving = false, still = 0, first = true, airT = 0, sq = 0, sqV = 0, lastVy = 0, drop = 0, dropT = 0, lookY = 0, lookP = 0, headLP = 0.68, exert = 0, breath = 0, slowT = 0, terrP = 0, terrR = 0, terrY = 0, wPitch = 0, wRoll = 0, accZ = 0, turnS = 0, climbPh = 0, pushOff = 0;
  const gp = V3(), pp = V3(), vel = V3(), nv = V3(); let gyaw = 0, pyaw = 0, om = 0, prevY = 0;
  // face + idle state
  const face = { blink: 1, nextBlink: 2, sx: 0, sy: 0, nextSac: 1, earL: 0, earR: 0, twL: 0, twR: 0, nextTw: 2, sndX: 0, sndZ: 0, sndT: 0, lx: 0, ly: 0, nextLook: 2, licks: 0 };
  const idle = { stretch: 0, sit: 0, lie: 0, groom: 0 }; const iw = { stretch: 0, sit: 0, lie: 0, groom: 0 };
  let roarT = -1, shakeT = -1, lookAt = null, flick = 0, flickSide = 1, nextFlick = 3;
  const info = { gait: 'stand', phase: 0, freq: 0, duty: 0, exertion: 0, breath: 0, speed: 0, legs, pose: B, tail, stretchMax: 0, roaring: false, headPos: V3(), mouthPos: V3(), weights: w, idle: iw };
  for (const e of ['splash', 'impact', 'lightning', 'shard', 'land', 'treeShake']) ctx.events?.on?.(e, (d) => { const p = d && (d.pos || d.tree); if (!p || e === 'land') return; face.sndX = p.x; face.sndZ = p.z; face.sndT = 1.6; });

  // ---------- helpers ----------
  const setW = (i, q) => { const p = PAR[i]; Q[i].copy(q); q3.copy(Q[p]).conjugate().multiply(q); bone[i].quaternion.copy(q3); P[i].copy(bone[i].position).applyQuaternion(Q[p]).add(P[p]); };
  const setL = (i, q) => { bone[i].quaternion.copy(q); };
  const surfClimb = (x, z, R, lift, out, qo, l) => { // point on the bark: x is arc length around the trunk; l.off, l.tilt = how the real wood differs from the pipe there
    const a = cl(x / R, -1.5, 1.5), r = R + lift + l.off; out.set(Math.sin(a) * r, Math.cos(a) * r - R, z); qYPR(q1, 0, 0, -a); qo.copy(l.tilt).multiply(q1).multiply(qYPR(q2, (l.fore ? -0.28 : 0.12) * l.side, 0, 0)); };
  const feelBark = (l, x, z, R) => { const a = cl(x / R, -1.5, 1.5); v3.set(Math.sin(a), Math.cos(a), 0); v2.set(v3.x * R, v3.y * R - R, z); const h = contact.bark(v2, v3, nB, l.offT); l.offT = h ?? 0; if (h === null) l.tiltT.identity(); else { if (nB.dot(v3) < 0.55) nB.lerp(v3, 0.5).normalize(); l.tiltT.setFromUnitVectors(v3, nB); } }, nB = V3();
  function lockGround(l, x, z, yHint) { ground(x, z, yHint); l.N.copy(hit.n); l.W.set(x, hit.y, z).addScaledVector(l.N, l.g.padY); l.gyW = hit.y; return hit.s; }
  function flatQ(out, N, yaw) { q1.setFromUnitVectors(Y0, N); return out.copy(Gqi).multiply(q1).multiply(qYPR(q2, yaw, 0, 0)); }
  function beginSwing(l, rate) { l.stance = false; l.s = 0; l.rate = rate; l.pLift = l.p; l.a.copy(l.L); l.aq.copy(l.Lq); l.gy0 = l.gyW ?? gp.y; l.age = 0; v1.copy(l.L).applyMatrix4(group.matrixWorld); l.h0 = cl(v1.y - l.gy0 - l.g.padY * l.N.y, 0, 0.6); }
  function touch(l, soft) { l.stance = true; l.s = 1; l.rate = 0; l.age = 0; if (l.p > 0.5) l.p = 0; if (!first && !soft) { const e = l.ev, sp = Math.hypot(vel.x, vel.z); footPos[l.i].copy(l.W); e.strength = cl(0.18 + sp * 0.085 + (l.fore ? 0.04 : 0), 0.1, 1); e.surface = mode === 'climb' ? (onRock ? 'rock' : 'bark') : hit.s ? (hit.s.tag === 'rock' ? 'rock' : hit.s.tag === 'tree' ? 'bark' : hit.s.tag || 'rock') : ctx.layout?.surface ? ctx.layout.surface(l.W.x, l.W.z) : 'grass'; ctx.events?.emit('footstep', e); } }
  const hermite = (s, a, b, ta, tb) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };
  const arc = (s) => 3.05 * Math.pow(s, 0.85) * Math.pow(1 - s, 1.35);

  // ---------- legs on the ground ----------
  function legsGround(dt, st) {
    const sp = Math.hypot(vel.x, vel.z), veff = Math.max(sp, Math.abs(om) * 0.42), f = gait.freq, pose = Math.max(iw.sit, iw.lie, iw.stretch);
    if (veff > 0.12) { still = 0; if (!moving) startWalk(); } else { still += dt; if (still > 0.1 && moving) { moving = false; for (const l of legs) if (!l.stance) l.rate = Math.max(4, l.rate); } }
    const off = wG > 0.5 ? OFFSETS.gallop : wT > 0.5 ? OFFSETS.trot : OFFSETS.walk; if (moving) phi = frac(phi + f * dt);
    let air = 0; for (const l of legs) if (!l.stance) air++;
    let worst = null, worstE = 0;
    for (const l of legs) {
      const j = l.fore ? 0 : 1, amp = sat(veff / 0.7), D = (l.D = gait.duty * (l.fore ? 1 - 0.16 * wG : 1)), half = D / (2 * f);
      let nx = mix(TRACK.stand[j], mix(mix(TRACK.walk[j], TRACK.trot[j], wT), TRACK.gallop[j], wG), amp) , nz = mix(l.g.toe.z - (l.fore ? 0.01 : -0.01), mix(mix(CENTER.walk[j], CENTER.trot[j], wT), CENTER.gallop[j], wG), amp);
      if (pose > 0) { if (l.fore) { nz = mix(nz, 0.66, iw.stretch); nz = mix(nz, 0.3, iw.sit); nz = mix(nz, 0.68 - 0.04 * l.side, iw.lie); nx = mix(nx, 0.085, iw.sit); } else { nz = mix(nz, -0.1, iw.sit); nz = mix(nz, -0.32 + 0.03 * l.side, iw.lie); nx = mix(nx, 0.15, iw.sit); nx = mix(nx, 0.19, iw.lie); } }
      nx *= l.side; nx += cl(turnS / Math.max(0.8, sp) * nz * nz * 0.5, -0.09, 0.09) * amp; // paws sit on the arc of the turn, like the bent spine above them
      const rx = vel.x + om * nz, rz = vel.z - om * nx, reachF = Math.max(half, 0); l.nx = nx; l.nz = nz; l.age += dt;
      if (l.lifted) continue; // paw is busy (grooming)
      if (moving) { const err = wrap1(frac(phi - off[l.i]) - l.p); l.p += f * dt * (1 + cl(4 * err, -0.5, 0.9)); }
      if (l.stance) {
        if (moving) { l.L.copy(l.W).applyMatrix4(Gi); const dx = l.L.x - nx, dz = l.L.z - nz, far = dx * dx + dz * dz > 0.235 || (l.g.reach > 1.022 && l.p > D * 0.5) || (wG > 0.15 && l.g.reach > 0.995 && dz * rz < 0 && l.p > 0.06); const past = rz > 0.5 && dz < -rz * (half * 1.03 - dt * 0.5) && l.p > 0.06; if (((l.p >= D || past) && l.p < 0.93) || (far && l.age > 0.05) || (l.g.reach > 1.09 && l.age > 0.02 && l.p < 0.93)) { beginSwing(l, 0); l.lift = gait.lift * (l.fore ? 1 : 0.86); if (l.p > 0.9) l.p = 0.9; } else if (l.p >= 1) l.p -= 1; }
        else { l.L.copy(l.W).applyMatrix4(Gi); const dx = l.L.x - nx, dz = l.L.z - nz, dy = Math.abs(yawErr(l)), e = Math.hypot(dx, dz) + dy * 0.12; if (e > 0.42 || l.g.reach > 1.1) { beginSwing(l, 7); l.lift = 0.05; } else if (e > worstE) { worstE = e; worst = l; } }
      }
      if (!l.stance) {
        const rem = Math.max((1 - l.p) / f, 1e-3); l.s += moving && !(l.rate > 0 && l.rate * rem > 1) ? dt * (1 - l.s) / Math.max(dt, rem) : dt * Math.max(l.rate, 3);
        const s = sat(l.s), lx = nx + cl(rx * reachF, -0.42, 0.42), lz = nz + cl(rz * reachF, -0.42, 0.42) - l.short, Tsw = (1 - D) / f, c0 = moving ? 1 : 0;
        const tx0 = -cl(rx * Tsw, -0.3, 0.3) * c0, tz0 = -cl(rz * Tsw, -0.45 - (l.fore ? 0.5 : 0.9) * wG, 0.45 + (l.fore ? 0.5 : 0.9) * wG) * c0, tx1 = -cl(rx * Tsw, -0.3, 0.3) * c0, tz1 = -cl(rz * Tsw, -0.55 - (l.fore ? 1.5 : 0.5) * wG, 0.55 + (l.fore ? 1.5 : 0.5) * wG) * c0;
        v1.set(hermite(s, l.a.x, lx, tx0, tx1), 0, hermite(s, l.a.z, lz, tz0, tz1)); v1.y = -0; v1.applyMatrix4(group.matrixWorld);
        // ground ahead: look at the landing spot now and then, at the paw itself in between
        if (l.age === 0 || (ctx.time.frame + l.i) % 4 === 0 || l.n1f === undefined) { v2.set(lx, 0, lz).applyMatrix4(group.matrixWorld); v2.addScaledVector(nv, (1 - s) * rem * (moving ? 1 : 0)); ground(v2.x, v2.z, v2.y); l.gy1 = hit.y; l.n1.copy(hit.n); l.n1f = 1; }
        if ((ctx.time.frame + l.i) % 4 === 2) { ground(v1.x, v1.z, v1.y); l.gyc = hit.y; }
        const h = arc(s) * l.lift + (l.h0 > 0.004 ? l.h0 * (1 - sstep(0, 0.85, s)) : 0) + l.fold * 0.05 * (l.fore ? 0.3 + 0.2 * wG : 0.3 + 0.7 * wG), line = mix(l.gy0, l.gy1, sstep(0.1, 0.9, s)); let y = line + h; if (l.gyc !== undefined && s < 0.95) y = Math.max(y, l.gyc + h * 0.35);
        if (s >= 1) { hit.s = null; lockGround(l, v1.x, v1.z, v1.y); l.yaw = gyaw + toeOut(l); l.L.copy(l.W).applyMatrix4(Gi); touch(l, sp < 0.1 && !moving); l.gyc = undefined; }
        else { const k = sstep(0, 0.7, s); v2.copy(l.N).lerp(l.n1, k).normalize(); l.L.set(v1.x, y, v1.z).addScaledVector(v2, l.g.padY).applyMatrix4(Gi); l.L.y = cl(l.L.y, -0.4, 0.4); flatQ(q3, v2, l.yaw + wrapA(gyaw + toeOut(l) - l.yaw) * k); l.Lq.copy(q3); l.foldT = sstep(0, mix(0.26, 0.4, wG), s) * (1 - sstep(mix(0.58, 0.5, wG), 0.96, s)) * cl(l.lift / 0.07, 0.35, 1); l.gyLineW = line; }
      }
      if (l.stance) { flatQ(l.Lq, l.N, l.yaw); l.foldT = 0; }
    }
    // self-tuning: if a paw touched down at the very end of its reach, land the next one a little shorter
    for (const l of legs) if (l.stance && moving) { if (l.age < 0.05 && l.g.reach > 1.012) l.short = Math.min(0.08, l.short + (l.g.reach - 1.012) * dt * 14); } else if (!moving) l.short = 0;
    // small correction steps when standing: one paw at a time, diagonal partner may follow
    if (!moving && worst && air < (worstE > 0.22 ? 2 : 1)) { const lim = pose > 0.05 ? 0.05 : 0.115; if (worstE > lim) { const other = legs[worst.i ^ 1]; if (other.stance) { beginSwing(worst, pose > 0.05 ? 3.2 : 4.2); worst.lift = pose > 0.05 ? 0.035 : 0.05; } } }
  }
  const toeOut = (l) => l.side * (l.fore ? 0.06 : 0.1) * (1 + 1.6 * iw.sit + iw.lie), wrapA = (a) => { a = (a + Math.PI) % PI2; return (a < 0 ? a + PI2 : a) - Math.PI; }, yawErr = (l) => { const e = wrapA(gyaw + toeOut(l) - l.yaw); return Math.abs(e) > 0.3 ? e : 0; };
  function startWalk() { moving = true; const D = gait.duty, off = wG > 0.5 ? OFFSETS.gallop : wT > 0.5 ? OFFSETS.trot : OFFSETS.walk; const h = legs[2].L.z <= legs[3].L.z ? 2 : 3; phi = frac(off[h] + D * 0.97); for (const l of legs) if (l.stance) { l.p = frac(phi - off[l.i]); if (l.p > D) l.p = 0.02; } }

  // ---------- legs on bark (rock: anim-climb.js) ----------
  let onRock = false; const CH = { AX, AY, AZ, PITCH, YAW, ROLL, FLEX, BEND, TWIST, UP, HP, HY, HR, JAW, EARS, BROW, LIP, TLIFT, TSIDE }, rockGrip = createRockGrip({ legs, group, Gi, vel, beginSwing, touch, arc, feelRock: contact.rock });
  function legsClimb(dt, st) {
    onRock = !!st.rock && !!st.surf; if (onRock) return rockGrip.legs(dt, st);
    const R = Math.max(0.12, st.trunkR || 0.4), fast = Math.hypot(vel.x, vel.z) > 3.6 || Math.hypot(vel.x - (st.climbSide || 0), vel.z - (st.climbV || 0)) > 1.2, cv = cl(fast ? vel.z : st.climbV || 0, -4, 4), cs = cl(fast ? vel.x : st.climbSide || 0, -2, 2), sp = Math.hypot(cv, cs), rush = fast || w[2] < 0.97 /* swinging onto the trunk: every paw looks where it is every frame */, /* fast: the controller is gliding between poses, believe the real motion */ f = Math.max(0.75, sp * 1.15), D = 0.66, half = D / (2 * f), go = sp > 0.04; if (go) climbPh = frac(climbPh + f * dt * (cv < -0.02 ? 1 : 1)); const off = CLOFF;
    for (const l of legs) {
      const nx = l.side * (l.fore ? Math.min(0.27, R * 1.2) : Math.min(0.2, R * 0.85)), nz = l.fore ? 0.47 : -0.44; l.nx = nx; l.nz = nz; l.age += dt; { const k = rush ? 0.7 : ease(l.stance ? 16 : 22, dt); l.off += (l.offT - l.off) * k; l.tilt.slerp(l.tiltT, k); }
      if (go) { const err = wrap1(frac(climbPh - off[l.i]) - l.p); l.p += f * dt * (1 + cl(4 * err, -0.5, 0.9)); }
      if (l.stance) { l.L.copy(l.W).applyMatrix4(Gi); const a = Math.atan2(l.L.x, l.L.y + R), x = a * R, z = l.L.z; if (rush || (ctx.time.frame + l.i) % 4 === 0) feelBark(l, x, z, R); surfClimb(x, z, R, l.g.padY * 0.7, l.L, l.Lq, l);
        if (!go) l.W.copy(l.L).applyMatrix4(group.matrixWorld); // hang on: ride the swaying trunk
        if ((go && l.p >= D && l.p < 0.94) || (Math.abs(z - nz) > 0.42 || Math.abs(x - nx) > 0.3) && l.age > 0.05) { l.L0x = x; beginSwing(l, go ? 0 : 5); l.lift = 0.1; } else if (l.p >= 1) l.p -= 1; }
      if (!l.stance) { const rem = Math.max((1 - l.p) / f, 1e-3); l.s += go && !(l.rate > 0) ? dt * (1 - l.s) / Math.max(dt, rem) : dt * Math.max(l.rate, 4); const s = sat(l.s), e = sstep(0, 1, s);
        const x = mix(l.L0x ?? l.a.x, nx + cs * half, e), z = mix(l.a.z, nz + cv * half, e); if (rush || l.age < dt * 1.5 || (ctx.time.frame + l.i) % 2 === 0 || s >= 1) feelBark(l, x, z, R); if (s >= 1) { l.off = l.offT; l.tilt.copy(l.tiltT); } surfClimb(x, z, R, l.g.padY * 0.7 + arc(s) * l.lift, v1, q3, l); if (l.rate > 0) { l.L.lerp(v1, ease(22, dt) + s * s * (1 - ease(22, dt))); l.Lq.slerp(q3, Math.max(s, 0.2)); } else { l.L.copy(v1); l.Lq.copy(q3); } l.foldT = 0.55 * sstep(0, 0.2, s) * (1 - sstep(0.55, 0.9, s));
        if (s >= 1) { surfClimb(x, z, R, l.g.padY * 0.7, l.L, l.Lq, l); l.W.copy(l.L).applyMatrix4(group.matrixWorld); touch(l, !go); } }
      else l.foldT = 0;
      l.gyL = l.L.y - l.g.padY; l.lifted = false;
    }
  }
  const CLOFF = [0.5, 0, 0.08, 0.58];

  // ---------- free legs: air and water ----------
  let airGy = -1e4; // ground below the reaching paws: legs fold instead of sinking in
  const clear = (l) => { v2.copy(l.L).applyMatrix4(group.matrixWorld); const e = airGy + l.g.padY - v2.y; if (e > 0) { v2.set(0, Math.min(e, 0.5), 0).applyQuaternion(Gqi); l.L.add(v2); } };
  const free = (l, x, y, z, pitch, fold, k) => { l.stance = false; v1.set(x * l.side, y, z); l.L.lerp(v1, k); qX(q1, pitch); l.Lq.slerp(q1, k); l.foldT = fold; l.gyL = 0; l.p = 0.8; l.s = 0; l.rate = 0; };
  function legsAir(dt, st) {
    airT += dt; const vy = st.vy || 0, up = sstep(1.2, 4.2, vy), down = sstep(0.3, -3.2, vy), tuck = 1 - Math.max(up, down), k = ease(13, dt), run = sat(Math.hypot(vel.x, vel.z) / 7);
    if (vy < 0) { v2.set(0, 0, 0.45).applyMatrix4(group.matrixWorld); ctx.physics.groundAt(v2.x, v2.z, gp.y, 0.3, hit); airGy = hit.y; } else airGy = -1e4;
    for (const l of legs) { l.lifted = false;
      if (!l.fore && pushOff > 0) { // hind paws stay planted until the leg is fully extended: that is the launch
        l.L.copy(l.W).applyMatrix4(Gi); flatQ(l.Lq, l.N, l.yaw); if (l.g.reach > 1.0 || airT > 0.16) { pushOff = 0; } else { l.foldT = 0; continue; } }
      const o = l.side * (l.fore ? 0.045 : -0.05); // never both paws in step: that reads as a toy
      if (l.fore) free(l, 0.08, up * (0.36 + o) + tuck * (0.17 + o) + down * (0.05 + o * 0.6), up * (0.66 + o) + tuck * (0.4 + o * 1.6) + down * (0.5 + 0.12 * run + o), up * 0.5 + tuck * 0.7 - down * 0.1, up * 0.45 + tuck * 0.6 + down * 0.08, k);
      else free(l, 0.095, up * (0.08 + o) + tuck * (0.34 + o) + down * (0.17 + o * 0.6), up * (-0.95 + o) + tuck * (-0.36 - 0.2 * run + o * 1.8) + down * (-0.3 + o * 1.4), up * 1.1 + tuck * 0.8 + down * 0.1, up * 0.2 + tuck * 0.7 + down * 0.2, k);
      clear(l); }
  }
  const DL = {}, DI = { AY, AZ, PITCH, YAW, ROLL, FLEX, BEND, TWIST, UP, HP, HY, HR, JAW, EARS, TLIFT, TSIDE }; // under water: anim-dive.js
  function legsSwim(dt, st) {
    const dk = st.dive || 0, sp = dk > 0.5 ? vel.length() : Math.hypot(vel.x, vel.z), f = mix(1.05 + 0.4 * Math.min(sp, 2.2), diveFreq(sp), dk); phi = frac(phi + f * dt); const k = ease(dk > 0 ? 13 : 20, dt);
    for (const l of legs) { l.lifted = false; if (dk > 0.5) { const d = diveLeg(DL, l.fore, frac(phi - DIVE_OFF[l.i]), sp); free(l, d.x, d.y, d.z, d.pitch, d.fold, k); continue; } const a = (phi - OFFSETS.trot[l.i]) * PI2, c = Math.cos(a), s = Math.sin(a), rec = sat(0.5 + 0.5 * s); // s>0 = recovery (forward), s<0 = power stroke
      if (l.fore) free(l, 0.1, 0.19 + 0.12 * rec, 0.44 - 0.2 * c, 0.5 - 0.35 * c, 0.15 + 0.75 * rec, k); else free(l, 0.11, 0.16 + 0.1 * rec, -0.52 - 0.19 * c, 0.6 - 0.35 * c, 0.1 + 0.6 * rec, k); }
  }

  // ---------- body poses ----------
  const phaseBob = (mid, k) => Math.cos(PI2 * k * (phi - mid));
  function poseGround(o, st) {
    const sp = Math.hypot(vel.x, vel.z), a = sat(Math.max(sp, Math.abs(om) * 0.4) / 0.9), W = (1 - wT) * (1 - wG) * a, Tr = wT * (1 - wG) * a, G = wG * a, cr = sat(st.crouch || 0), D = gait.duty, run = sat((sp - 4) / 6);
    const zh = legs[2].L.z - legs[3].L.z, zf = legs[0].L.z - legs[1].L.z, lh = legs[2].load - legs[3].load, lf = legs[0].load - legs[1].load;
    const gm = 0.89, fl = Math.cos(PI2 * (phi - gm)); // gathered at gm, extended half a cycle later
    o[AX] = (lh * 0.012 + lf * 0.008) * W; o[AY] = gait.h * a + 0.007 * W * phaseBob(D / 2, 2) + 0.016 * Tr * -phaseBob(D / 2, 2) + G * (0.026 + 0.012 * run) * phaseBob(gm, 2) - 0.13 * cr; o[AZ] = G * 0.03 * fl;
    o[PITCH] = G * (0.075 + 0.03 * run) * phaseBob(0.63, 1) + cl(-accZ * 0.006, -0.09, 0.1) + 0.012 * W * phaseBob(0.1, 2) + 0.05 * cr; o[YAW] = 0;
    o[ROLL] = -Math.atan(sp * om / 9.81) * 0.42 * sat(sp / 2);
    const amp = 0.62 + 0.26 * run; o[FLEX] = G * (amp * fl - 0.08 + 0.1 * Math.cos(2 * PI2 * (phi - gm))) + 0.05 * W + 0.1 * cr + cl(-accZ * 0.012, -0.05, 0.12);
    o[BEND] = cl(om * 0.24, -0.62, 0.62) * (1 - 0.35 * G) + 0.02 * Tr; o[TWIST] = (lf * -0.03 - lh * 0.045) * W; o[PELV] = 0;
    o[UP] = mix(0.5, mix(mix(0.02, 0.36, wT), 0.2, wG), a) - 0.4 * cr; o[HP] = mix(0.06, mix(mix(0.1, 0.08, wT), 0.06, wG), a) ; o[HY] = cl(om * 0.16, -0.5, 0.5); o[HR] = cl(-om * 0.05, -0.2, 0.2);
    o[JAW] = 0; o[EARS] = 0.25 * G + 0.15 * cr; o[BROW] = 0.3 * cr; o[LIP] = 0; o[TONGUE] = 0;
    o[TLIFT] = Tr * 0.45 + G * 1; o[TSIDE] = cl(-om * 0.3, -0.8, 0.8) * a; o[TCURL] = 0;
    if (iw.stretch > 0) blend(o, iw.stretch, POSES.stretch); if (iw.sit > 0) blend(o, iw.sit, POSES.sit); if (iw.lie > 0) blend(o, iw.lie, POSES.lie); if (st.sleep > 0 && iw.lie > 0) { const k = st.sleep * iw.lie; o[UP] = mix(o[UP], -0.32, k); o[HP] = mix(o[HP], 0.3, k); o[EARS] = mix(o[EARS], 0.3, k); } /* asleep: chin down on her paws */
    pelYaw = -zh * mix(0.17, 0.05, G) * a; pelRoll = lh * 0.055 * (W + 0.35 * Tr); chYaw = -zf * mix(0.1, 0.03, G) * a; chRoll = lf * 0.03 * W;
  }
  let pelYaw = 0, pelRoll = 0, chYaw = 0, chRoll = 0;
  const blend = (o, k, p) => { for (let i = 0; i < NF; i++) if (p[i] !== undefined) o[i] = mix(o[i], p[i], k); };
  const mk = (o) => { const a = new Array(NF); for (const k in o) a[k] = o[k]; return a; };
  const POSES = {
    stretch: mk({ [AX]: 0, [AY]: -0.2, [AZ]: -0.1, [PITCH]: 0.44, [FLEX]: -0.5, [BEND]: 0, [UP]: 0.62, [HP]: -0.12, [JAW]: 0.0, [EARS]: 0.35, [TLIFT]: 0.9 }),
    sit: mk({ [AX]: 0, [AY]: -0.2, [AZ]: -0.03, [PITCH]: -0.74, [ROLL]: 0, [FLEX]: 0.66, [BEND]: 0, [TWIST]: 0, [UP]: 1.02, [HP]: 0.02, [EARS]: 0, [TLIFT]: 0, [TSIDE]: 0.7, [TCURL]: 1 }),
    lie: mk({ [AX]: 0, [AY]: -0.445, [AZ]: 0, [PITCH]: -0.04, [ROLL]: 0.03, [FLEX]: 0.06, [BEND]: 0.12, [TWIST]: 0, [UP]: 0.92, [HP]: 0.03, [TLIFT]: 0.1, [TSIDE]: 0.45, [TCURL]: 1 }) };
  function poseAir(o, st) { const vy = lastVy, /* held after touchdown so the pose melts instead of snapping */ up = sstep(1.2, 4.2, vy), down = sstep(0.3, -3.2, vy), tk = 1 - Math.max(up, down); o.fill(0); o[AY] = -0.02 * up + 0.05 * tk - 0.03 * down; o[PITCH] = -0.36 * up + 0.02 * tk + 0.3 * down; o[FLEX] = -0.36 * up + 0.42 * tk - 0.08 * down; o[AZ] = 0.05 * up; o[UP] = 0.12 * up + 0.3 * tk + 0.46 * down; o[HP] = 0.02 + 0.02 * down; o[EARS] = 0.4; o[BEND] = cl(om * 0.12, -0.3, 0.3); o[TLIFT] = 1 + 0.5 * down - 0.3 * up; }
  function poseClimb(o, st) { if (onRock) return rockGrip.pose(o, st, CH); o.fill(0); const cv = st.climbV || 0, go = sat(Math.abs(cv) / 0.5), R = Math.max(0.12, st.trunkR || 0.4), pull = legs[0].L.z - legs[1].L.z, ph = Math.cos(PI2 * 2 * (climbPh - 0.12)); o[AY] = -0.345 - 0.03 * sat((0.5 - R) * 2) ; o[AZ] = 0.02 * ph * go; o[FLEX] = 0.12 + 0.1 * ph * go; o[PITCH] = -0.09; o[BEND] = cl((st.climbSide || 0) * 0.3 + pull * 0.16, -0.35, 0.35); o[ROLL] = 0; o[AX] = -pull * 0.05; o[TWIST] = pull * 0.12; o[YAW] = -pull * 0.06; const back = cv < -0.05 ? 1 : 0; dscn += (back - dscn) * 0.08; o[UP] = 0.3 + 0.15 * dscn; o[HP] = -0.2 + 0.1 * dscn; o[HY] = 0.95 * dscn; o[HR] = 0.25 * dscn; o[EARS] = 0.25; o[JAW] = 0.03 * go; o[TLIFT] = 0.35; }
  const belly = contact.belly; let dscn = 0;
  let wlS = 0.6;
  function poseSwim(o, st) { o.fill(0); const wl = ctx.physics.waterAt ? ctx.physics.waterAt(gp.x, gp.z) : ctx.layout?.waterLevel?.(gp.x, gp.z), wt = Number.isFinite(wl) ? cl(wl - gp.y, 0.25, 0.95) : 0.6; wlS += (wt - wlS) * 0.2; const s = Math.sin(PI2 * phi), sp = Math.hypot(vel.x, vel.z); o[AY] = wlS - 0.665 - 0.12 + 0.008 * Math.sin(PI2 * 2 * phi); o[PITCH] = -0.17; o[FLEX] = -0.06; o[ROLL] = 0.05 * s; o[YAW] = 0.03 * s; o[BEND] = cl(om * 0.26, -0.6, 0.6) - 0.05 * s; o[UP] = 0.62; o[HP] = -0.08; o[EARS] = 0.35; o[HY] = cl(om * 0.15, -0.4, 0.4); o[TLIFT] = 1.15; o[TSIDE] = -0.25 * s; o[JAW] = 0.05 + 0.03 * sat(sp); if (st.dive > 0) divePose(o, DI, st.dive, phi, vel.length(), om, T); }

  // ---------- frame ----------
  function update(dt, st) {
    dt = cl(dt, 0, 0.06); T += dt; const M = st.mode && MODES[st.mode] !== undefined ? st.mode : 'ground';
    group.updateWorldMatrix(true, false); Gi.copy(group.matrixWorld).invert(); group.matrixWorld.decompose(gp, Gq, v1); Gqi.copy(Gq).conjugate(); contact.begin(dt);
    v1.set(0, 0, 1).applyQuaternion(Gq); const tiltF = v1.y; gyaw = Math.hypot(v1.x, v1.z) > 0.2 ? Math.atan2(v1.x, v1.z) : gyaw;
    if (first || pp.distanceToSquared(gp) > 9) { pp.copy(gp); pyaw = gyaw; vel.set(0, 0, 0); nv.set(0, 0, 0); for (const l of legs) { v1.copy(l.g.toe).setY(0).applyMatrix4(group.matrixWorld); l.yaw = gyaw + toeOut(l); lockGround(l, v1.x, v1.z, v1.y); l.stance = true; l.lifted = false; l.L.copy(l.W).applyMatrix4(Gi); } tail.reset(); }
    if (dt > 0) { const k = ease(20, dt); if (typeof st.treadmillSpeed === 'number') { v1.set(0, 0, st.treadmillSpeed).applyQuaternion(Gq); for (const l of legs) { if (l.stance) l.W.addScaledVector(v1, -dt); } } else { v1.subVectors(gp, pp).multiplyScalar(1 / dt); } if (M === 'climb' && st.treadmillClimb && st.climbV) { v2.set(0, 0, st.climbV).applyQuaternion(Gq); for (const l of legs) { if (l.stance) l.W.addScaledVector(v2, -dt); } } const oz = vel.z; nv.lerp(v1, k); vel.copy(nv).applyQuaternion(Gqi); accZ += ((vel.z - oz) / dt - accZ) * ease(8, dt); om += (cl(wrapA(gyaw - pyaw) / dt, -8, 8) - om) * k; if (M === 'climb') om = 0; prevY = pp.y; pp.copy(gp); pyaw = gyaw; turnS += (cl(om, -2.5, 2.5) - turnS) * ease(6, dt); }
    const sp = Math.hypot(vel.x, vel.z), veff = Math.max(sp, Math.abs(om) * 0.42);
    // gait choice with hysteresis, then smooth weights
    if (gaitI === 0 && veff > 2.15) gaitI = 1; else if (gaitI === 1) { if (veff > 4.2) gaitI = 2; else if (veff < 1.85) gaitI = 0; } else if (gaitI === 2 && veff < 3.6) gaitI = 1;
    wT += ((gaitI === 1 ? 1 : 0) - wT) * ease(7, dt); wG += ((gaitI === 2 ? 1 : 0) - wG) * ease(7, dt); gaitAt(veff, gait);
    exert += ((sp > 5.5 ? 1 : M === 'climb' && Math.abs(st.climbV) > 0.1 ? 0.8 : st.dive > 0.3 ? 0.3 : M === 'swim' ? 0.6 : sp > 2.5 ? 0.35 : 0) - exert) * dt * (sp > 5.5 ? 0.16 : 0.07); breath = frac(breath + dt * (0.3 + 2.4 * exert)); const br = Math.sin(PI2 * breath);

    if (M !== mode) switchMode(M, st);
    if (M === 'ground') idleLife(dt, st, sp); else for (const k in idle) idle[k] = Math.max(0, idle[k] - dt * 6);
    for (const k in idle) iw[k] = sstep(0, 1, idle[k]);
    if (M === 'ground') legsGround(dt, st); else if (M === 'air') legsAir(dt, st); else if (M === 'climb') legsClimb(dt, st); else legsSwim(dt, st);
    first = false; lastVy = M === 'air' ? st.vy || 0 : lastVy;
    // mode weights
    const mi = MODES[M], kw = ease(M === 'air' ? 16 : 10, dt); for (let i = 0; i < 4; i++) w[i] += ((i === mi ? 1 : 0) - w[i]) * kw;
    B.fill(0); pelYaw *= w[0]; if (w[0] > 0.002) { poseGround(C, st); for (let i = 0; i < NF; i++) B[i] += C[i] * w[0]; } else pelYaw = pelRoll = chYaw = chRoll = 0;
    if (w[1] > 0.002) { poseAir(C, st); for (let i = 0; i < NF; i++) B[i] += C[i] * w[1]; } contact.fit(M === 'climb' && !st.rock, dt, w[2] < 0.97); if (w[2] > 0.002) { poseClimb(C, st); for (let i = 0; i < NF; i++) B[i] += C[i] * w[2]; if (!onRock) { const k = sat(w[2] * 2); B[AY] += belly.out * k; B[PITCH] += belly.pitch * k; } } if (w[3] > 0.002) { poseSwim(C, st); for (let i = 0; i < NF; i++) B[i] += C[i] * w[3]; }

    // load + landing spring + terrain fit
    for (const l of legs) { const u = l.p / (l.D || gait.duty), t = M === 'ground' || M === 'climb' ? (l.stance ? (moving || M === 'climb' ? 0.25 + 0.75 * Math.sin(Math.PI * cl(u, 0, 1)) : 0.6) : 0) : 0; l.load += (t - l.load) * ease(16, dt); l.fold += (l.foldT - l.fold) * ease(l.stance ? 26 : 45, dt); }
    sqV += (-196 * sq - 27 * sqV) * dt; sq = cl(sq + sqV * dt, -0.2, 0.15); const land = Math.max(sat(st.landing || 0) * 0.45, sat(-sq * 5)) * w[0];
    // terrain fit: body follows the ground line under the paws. World slope is smoothed, the controller's own tilt of the group is taken out exactly
    v1.copy(Y0).applyQuaternion(Gqi); const gRoll = Math.atan2(-v1.x, v1.y), gPitch = Math.asin(cl(tiltF, -1, 1)); // + = left side of the ground up / nose up
    if (M === 'ground') {
      let zf = 0, yf = 0, zh = 0, yh = 0, nr = 0; const rx = Math.cos(gyaw), rz = -Math.sin(gyaw); for (const l of legs) { const y = l.stance ? l.gyW : l.gyLineW ?? gp.y; if (l.fore) { zf += l.L.z / 2; yf += y / 2; } else { zh += l.L.z / 2; yh += y / 2; } nr -= (l.N.x * rx + l.N.z * rz) / Math.max(0.3, l.N.y) / 4; }
      const dz = Math.max(0.45, zf - zh), k = ease(9, dt); wPitch += (cl(Math.atan2(yf - yh, dz), -0.8, 0.8) - wPitch) * k; wRoll += (cl(Math.atan(nr), -0.4, 0.4) * 0.6 - wRoll) * ease(6, dt); terrY += (cl(mix(yh, yf, sat((-0.04 - zh) / dz)) - gp.y, -0.35, 0.35) - terrY) * ease(12, dt);
    } else { const k = ease(8, dt); wPitch += (0 - wPitch) * k; wRoll -= wRoll * k; terrY -= terrY * k; }
    terrP = gPitch - wPitch; terrR = gRoll + wRoll;
    let over = 0; if (M === 'ground') for (const l of legs) if (l.stance) over = Math.max(over, l.g.reach - 0.98); dropT = cl(dropT + (over > 0 ? over * 5 * dt : -0.5 * dropT * dt), 0, 0.14); drop += (dropT - drop) * ease(9, dt); // slow: settles on the height where the legs just reach, never jolts
    overlays(dt, st, sp, br);

    // ---- torso ----
    const wg = w[0], shk = shakeT >= 0 ? sstep(0, 0.15, shakeT) * (1 - sstep(0.75, 1.15, shakeT)) : 0, sh = (lag, a) => shk * a * Math.sin(PI2 * 5.2 * shakeT - lag);
    const wa = w[0] + w[1] + w[3] * (1 - (st.dive || 0)); /* a diving body turns with the group */ qYPR(Qbody, B[YAW], B[PITCH] + terrP * wa + land * 0.14, B[ROLL] + terrR * wa);
    const tw = B[TWIST] / 2, bd = B[BEND], fx = B[FLEX];
    qYPR(q1, -bd * 0.45 + pelYaw, -fx * 0.5 + B[PELV], pelRoll - tw + sh(1.5, 0.26)); Qpel.copy(Qbody).multiply(q1); qYPR(q1, bd * 0.55 + chYaw + lookY * 0.1 * (1 - w[2]), fx * 0.5, chRoll + tw + sh(0.8, 0.3)); Qch.copy(Qbody).multiply(q1);
    v1.set(0, 0, 0); for (let i = 0; i < 6; i++) { const b = SP[i]; Q[b].copy(Qpel).slerp(Qch, ST[i]); if (i) { v2.copy(OFF[b]).applyQuaternion(Q[SP[i - 1]]); P[b].copy(P[SP[i - 1]]).add(v2); } else P[b].set(0, 0, 0); }
    v2.set(B[AX], 0.665 + B[AY] + (terrY - drop - 0.05 * land) * wg + sq * (1 - w[2]), -0.04 + B[AZ]).sub(P[SP[3]]); for (let i = 0; i < 6; i++) P[SP[i]].add(v2);
    bone[SP[0]].position.copy(P[SP[0]]); bone[SP[0]].quaternion.copy(Q[SP[0]]); for (let i = 1; i < 6; i++) { q3.copy(Q[SP[i - 1]]).conjugate().multiply(Q[SP[i]]); bone[SP[i]].quaternion.copy(q3); }

    legsSolve(dt, st, br); headSolve(dt, st, tiltF, sh); tailSolve(dt, st, sp, sh); faceSolve(dt, st, br, sh);
    info.gait = M !== 'ground' ? M : !moving ? (iw.lie > 0.5 ? 'lie' : iw.sit > 0.5 ? 'sit' : 'stand') : wG > 0.5 ? 'gallop' : wT > 0.5 ? 'trot' : 'walk'; info.phase = phi; info.freq = gait.freq; info.duty = gait.duty; info.exertion = exert; info.breath = br; info.speed = sp; info.drop = drop; info.roaring = roarT >= 0;
  }

  function switchMode(M, st) {
    if (M === 'air') { airT = 0; if ((st.vy || 0) > 2) sqV = Math.min(sqV, -(st.vy || 0) * 0.34); pushOff = mode === 'ground' && (st.vy || 0) > 1 ? 1 : 0; for (const l of legs) if (!l.stance && !l.fore) pushOff = pushOff && l.s > 0.5 ? 1 : pushOff; if (pushOff) for (const l of legs) if (!l.fore && !l.stance) { v1.copy(l.L).applyMatrix4(group.matrixWorld); v2.set(l.L.x, 0, l.L.z).applyMatrix4(group.matrixWorld); lockGround(l, v1.x, v1.z, v2.y); l.yaw = gyaw; } }
    if (M === 'ground') {
      const fall = mode === 'air' ? cl(-(lastVy || 0), 0, 9) : 0; sq = mode === 'air' ? cl(prevY - gp.y, 0, 0.15) : sq; /* the body keeps its world height at touchdown and then sinks into the legs */ sqV = -Math.min(fall, 7) * 0.7; phi = wG > 0.5 ? 0.6 : wT > 0.5 ? 0.6 : 0.8; const off = wG > 0.5 ? OFFSETS.gallop : wT > 0.5 ? OFFSETS.trot : OFFSETS.walk, D = gait.duty; moving = Math.hypot(vel.x, vel.z) > 0.3;
      for (const l of legs) { l.gyW = gp.y; l.N.copy(Y0); l.yaw = gyaw; l.p = frac(phi - off[l.i]); l.gyc = undefined; if (mode === 'air' && l.fore) { v1.copy(l.L).applyMatrix4(group.matrixWorld); v2.set(l.L.x, 0, l.L.z).applyMatrix4(group.matrixWorld); lockGround(l, v1.x, v1.z, v2.y); l.stance = true; l.age = 0; if (l.p > D * 0.7) l.p = 0.04; l.L.copy(l.W).applyMatrix4(Gi); touch(l, false); } else { l.a.copy(l.L); beginSwing(l, mode === 'air' ? 1 / (0.09 + 0.03 * (l.i - 2)) : 6 - l.i * 0.7); l.p = Math.max(l.p, D); l.lift = 0.03; } }
    }
    if (M === 'climb') for (const l of legs) { l.L0x = l.L.x; beginSwing(l, 7 - l.i * 1.1); l.p = frac(climbPh - CLOFF[l.i]); if (l.p > 0.6) l.p = 0; l.lift = 0.05; }
    mode = M;
  }

  // ---------- leg IK ----------
  function legsSolve(dt, st, br) {
    xH.set(1, 0, 0).applyQuaternion(Qpel); xF.set(1, 0, 0).applyQuaternion(Qch); const cw = w[2], aw = Math.max(w[1], w[3]), hipsQ = Q[SP[0]], chQ = Q[SP[5]]; info.stretchMax = 0;
    for (const l of legs) { l.Lo.slerp(l.Lq, ease(l.stance ? 34 : 45, dt)); /* the paw pivots on the locked toe base, so easing its angle cannot make it slide */ const g = l.g, id = g.idx, c = l.fold, f = Math.max(wG, w[1]);
      if (!l.fore) {
        P[id[0]].copy(OFF[id[0]]).applyQuaternion(hipsQ).add(P[SP[0]]); const late = l.stance ? sstep(0.45, 1, l.p / (l.D || gait.duty)) * wgMove() : 0;
        hindO.swivel = l.side * (0.5 * cw + 0.95 * iw.lie + 0.3 * iw.sit + 0.05 * aw); hindO.delta = (g.delta0 + 0.26 * late - 0.1 * c) * (1 - 0.9 * sat((g.reach - 0.95) * 8)); hindO.mtAbs = 1.47; hindO.mtW = Math.max(iw.sit, iw.lie) * (l.stance ? 1 : 0.8);
        v1.copy(l.L); solveHind(g, P[id[0]], xH, v1, l.Lo, l.rho, hindO, outs);
        const rs = Math.max(0, (g.mt0 - 0.05 - g.mt) * 0.8), rw = (g.mt0 - g.mt) + (0.55 + 0.25 * f) * c; l.rho = mix(rs, rw, c); l.rho = cl(l.rho, -0.4, 1.7);
        for (let k = 0; k < 4; k++) { const b = bone[id[k]]; b.position.copy(OFF[id[k]]); if (k) b.position.multiplyScalar(g.stretch); setW(id[k], outs[k]); }
      } else {
        // scapula: rotates with the leg, slides up under load (the famous shoulder blades of a stalking cat)
        const top = id[0]; v1.copy(OFF[top]).applyQuaternion(chQ).add(P[SP[5]]); v2.subVectors(l.L, v1); q1.copy(chQ).conjugate(); v2.applyQuaternion(q1); const al = Math.atan2(v2.z, Math.max(0.4, -v2.y)), kS = mix(mix(0.62, 0.5, wG), 0.4, cw); const th = cl(-kS * (al - 0.1), -0.62, 0.6) + 0.1 * iw.lie; l.th += (th - l.th) * ease(60, dt);
        const slide = (l.load - 0.42) * mix(0.052, 0.03, wG) * (1 - cw) + 0.02 * Math.max(sat(st.crouch || 0), iw.lie * 0.8) + 0.002 * br; qX(q1, l.th); v3.copy(g.scapV).multiplyScalar(0.36); v2.copy(v3); v3.applyQuaternion(q1); v2.sub(v3); v2.y += slide; v2.x += l.side * (0.002 * br - slide * 0.12);
        bone[top].position.copy(OFF[top]).add(v2); q2.copy(chQ).multiply(qYPR(q3, 0, l.th, l.side * 0.22 * cw)); setW(top, q2);
        S.copy(OFF[id[1]]).applyQuaternion(Q[top]).add(P[top]); v1.subVectors(l.L, S); q1.copy(l.Lo).conjugate(); v2.copy(v1).applyQuaternion(q1); const aF = Math.atan2(v2.z, Math.max(0.3, -v2.y)) + 0.097;
        let mu = g.mt0 + cl(0.72 * aF, -0.75, 0.8) + 0.28 * l.load * wG - 0.02; mu -= c * (0.95 + 0.75 * f + 0.3 * wT) * (1 - 0.35 * cw); mu = Math.max(mu, -1.35); mu = mix(mu, 1.28, iw.lie * (l.lifted ? 0 : 1)); mu = mix(mu, -0.5, l.lifted ? iw.groom : 0);
        const rs = Math.max(0, (g.mt0 - 0.06 - mu) * 0.72), rw = (g.mt0 - mu) + 0.4 * c; l.rho = cl(mix(rs, rw, Math.max(c, l.lifted ? iw.groom : 0)), -0.6, 2.3);
        solveFore(g, S, xF, l.L, l.Lo, l.rho, mu, -l.side * (0.75 * cw + 0.12 * iw.lie + 0.1 * w[3]), outs, l.guard = (l.guard || 0) + ((l.stance ? 0 : 1 - Math.max(iw.lie, iw.groom)) - (l.guard || 0)) * ease(25, dt), !l.stance && cw < 0.3); for (let k = 0; k < 4; k++) { const b = bone[id[k + 1]]; b.position.copy(OFF[id[k + 1]]); if (k) b.position.multiplyScalar(g.stretch); setW(id[k + 1], outs[k]); }
      }
      if (l.stance) info.stretchMax = Math.max(info.stretchMax, g.reach);
      // toes: flat and slightly splayed under load, curled in the swing; claws only come out on bark (and in a swipe of roar)
      const flat = l.stance || c < 0.5 ? 1 - c : 1 - c, curl = c * 0.75, spl = (0.5 * l.load + 0.5 * cw) * 0.16, claw = cw * (l.stance ? 1 : 0.75), pk = -l.rho * flat;
      for (let k = 0; k < 4; k++) { const t = g.toes[k], m = (k - 1.5) * l.side * spl; qYPR(q1, m, pk + curl * 0.35 - 0.12 * claw - 0.1 * aw, 0); setL(t[0], q1); setL(t[1], qX(q1, curl * 0.9 + 0.22 * claw)); setL(t[2], qX(q1, 0.3 * curl + 0.6 * claw - RET.rot * (1 - claw))); const cb = bone[t[2]]; cb.position.copy(OFF[t[2]]); cb.position.z -= RET.z * (1 - claw); cb.position.y += RET.y * (1 - claw); } // sheathed claws slide back into the toe
      if (g.dew) { setL(g.dew[0], qX(q1, 0.3 * c + 0.3 * claw)); setL(g.dew[1], qX(q1, 0.5 * claw)); }
      if (l.stance) footPos[l.i].copy(l.W); else footPos[l.i].copy(l.L).applyMatrix4(group.matrixWorld);
    }
  }
  const wgMove = () => (moving ? 1 : 0) * w[0];

  // ---------- head ----------
  function headSolve(dt, st, tiltF, sh) {
    let ty = 0, tp = 0; if (lookAt) { v1.copy(lookAt).applyMatrix4(Gi).sub(P[I.neck2]); ty = Math.atan2(v1.x, v1.z); tp = Math.atan2(v1.y, Math.hypot(v1.x, v1.z)); } else { ty = st.lookYaw || 0; tp = st.lookPitch || 0; ty = wrapA(ty); if (Math.abs(ty) > 2.3) ty = 0; ty += face.lx; tp += face.ly; }
    const g = iw.groom, k = ease(6.5, dt); ty *= 1 - g; tp *= 1 - g; lookY += (cl(ty, -1.45, 1.45) - lookY) * k; lookP += (cl(tp, -0.6, 0.75) - lookP) * k;
    const n1 = I.neck1, n2 = I.neck2, n3 = I.neck3, hd = I.head, chQ = Q[SP[5]]; P[n1].copy(OFF[n1]).applyQuaternion(chQ).add(P[SP[5]]);
    // keep the skull level and steady: low-pass the height of the neck root, aim the neck so the head holds that line
    headLP += (P[n1].y - headLP) * ease(moving ? 3 : 9, dt); const hr = 0.07 + 0.08 * wG; headLP = cl(headLP, P[n1].y - hr, P[n1].y + hr); const el = cl(B[UP] + lookP * 0.35 + cl((headLP - P[n1].y) / 0.3, -0.5, 0.5) * (1 - w[2]), -0.7, 1.35), yaw = cl(B[HY] + lookY * 0.55 + B[BEND] * 0.35, -1.1, 1.1), lev = 0.75 * Math.asin(cl(tiltF, -1, 1)) * w[0];
    qYPR(Qneck, yaw, -(el - NECK_UP0) + lev * 0.6, B[HR] * 0.4 + sh(0.4, 0.5)); qYPR(Qhead, cl(B[HY] * 1.35 + lookY * 0.92 + B[BEND] * 0.4, -1.5, 1.5), B[HP] - lookP * 0.8 + lev, B[HR] - lookY * 0.06 + sh(0, 0.85)); if (w[2] > 0) { q1.copy(Qneck); }
    q1.copy(chQ).slerp(Qneck, 0.62); setW(n1, q1); q1.copy(chQ).slerp(Qneck, 1.0); q1.slerp(Qhead, 0.08); setW(n2, q1); q1.copy(Qneck).slerp(Qhead, 0.45); setW(n3, q1); setW(hd, Qhead);
    v1.set(0, -0.06, 0.25).applyQuaternion(Qhead).add(P[hd]); mouth.copy(v1); info.mouthPos.copy(v1).applyMatrix4(group.matrixWorld); info.headPos.copy(P[hd]).applyMatrix4(group.matrixWorld);
  }
  const mouth = V3(0, 0.66, 0.93);

  // ---------- tail ----------
  function tailSolve(dt, st, sp, sh) {
    const hips = SP[0], t0 = I.tail1; v1.copy(OFF[t0]).applyQuaternion(Q[hips]).add(P[hips]); const lift = B[TLIFT], a = sat(sp / 1.2), cur = B[TCURL], lz = 1 - a;
    nextFlick -= dt; if (nextFlick < 0) { nextFlick = 1.4 + rnd() * 4; flick = 1; flickSide = rnd() < 0.5 ? -1 : 1; } flick = Math.max(0, flick - dt * 1.9); const fk = Math.sin(flick * Math.PI) * flickSide;
    const phw = PI2 * (moving ? phi : T * 0.16); for (let i = 0; i < 11; i++) { const f = i / 10; let p = mix(TWALK[i], TRUN[i], cl(lift, 0, 1)); if (lift > 1) p -= (lift - 1) * 0.5 * (1 - f); p -= 0.05 * Math.sin(T * 0.7 - i * 0.5) * lz * f; p += wG * w[0] * (0.05 + 0.2 * f) * Math.sin(PI2 * phi + 0.6 - i * 0.38); if (cur > 0) p = mix(p, i < 2 ? 0.9 - i * 0.25 : 0.32, cur);
      let y = B[TSIDE] * (0.45 + 0.75 * f) + (0.1 + 0.3 * f) * Math.sin(phw - i * 0.42) * mix(1, 0.55, a) * (1 - 0.6 * wG) + fk * f * f * 1.1 * (1 - 0.7 * a) + sh(2.2 + i * 0.35, 0.5) ; if (cur > 0) y += cur * (i * 0.21) * Math.sign(B[TSIDE] || 1); tail.pitch[i] = p; tail.yaw[i] = y; }
    // pose curve hangs from a frame that is pelvis yaw but mostly level pitch, so spine flexion does not whip the tail root
    const cw = w[2]; Qw.copy(Gq); if (cw < 0.5) { q1.copy(Q[hips]); v2.set(0, 0, 1).applyQuaternion(q1); qYPR(q2, Math.atan2(v2.x, v2.z), -Math.asin(cl(v2.y, -1, 1)) * 0.45, 0); Qw.multiply(q2); }
    const cp = tail.caps, seg = (i, a, b, r) => { const c = cp[i]; c.a.copy(a).applyMatrix4(group.matrixWorld); c.b.copy(b).applyMatrix4(group.matrixWorld); c.r = r; c.on = true; };
    for (let s = 0; s < 2; s++) { const id = legs[2 + s].g.idx; seg(s * 3, P[id[0]], P[id[1]], 0.075); seg(s * 3 + 1, P[id[1]], P[id[2]], 0.046); seg(s * 3 + 2, P[id[2]], P[id[3]], 0.032); } seg(6, P[SP[0]], P[SP[2]], 0.12);
    v2.copy(v1).applyMatrix4(group.matrixWorld); contact.tail(v2, mode === 'swim');
    // pelvis world orientation carries the first joint, pose curve uses Qw
    tail.update(dt, v2, Qw, mix(2.5, 0.3, w[3]), mix(mix(9, 12, wG), 6, w[3]), 0.68);
    for (let i = 0; i < 11; i++) { q1.copy(Gqi).multiply(Qw).multiply(tail.out[i]); setW(t0 + i, q1); }
  }

  // ---------- face ----------
  const eyeS = ['L', 'R'], BO = {}; for (const s of eyeS) for (const n of ['eye', 'lidUp', 'lidLo', 'brow', 'lip', 'ear', 'earTip']) BO[n + s] = I[n + s];
  function faceSolve(dt, st, br, sh) {
    const F = face; F.nextBlink -= dt; if (F.nextBlink < 0) { F.blink = 0; F.nextBlink = rnd() < 0.18 ? 0.25 : 2 + rnd() * 4.5; } F.blink = Math.min(1, F.blink + dt * (iw.lie > 0.6 || iw.sit > 0.6 ? 2.2 : 6)); const bl = F.blink < 1 ? Math.sin(Math.PI * F.blink) : 0;
    F.nextSac -= dt; if (F.nextSac < 0) { F.nextSac = 0.35 + rnd() * 1.8; F.tx = (rnd() - 0.5) * 0.34; F.ty = (rnd() - 0.5) * 0.14; } F.sx += ((F.tx || 0) - F.sx) * ease(55, dt); F.sy += ((F.ty || 0) - F.sy) * ease(55, dt);
    const droop = Math.max(0.3 * iw.lie * (0.6 + 0.4 * Math.sin(T * 0.3)), (st.sleep || 0) * iw.lie) + 0.45 * iw.groom, squint = sat(Math.max(bl, droop, B[BROW] * 0.35)), eyeYaw = cl((lookAt ? 0 : (st.lookYaw || 0) * 0.12) + F.sx, -0.4, 0.4), ep = cl(-F.sy, -0.25, 0.25);
    for (const s of eyeS) { const k = s === 'L' ? 1 : -1; setL(BO['eye' + s], qYPR(q1, eyeYaw, ep, 0)); setL(BO['lidUp' + s], qX(q1, 0.72 * squint + ep * 0.5)); setL(BO['lidLo' + s], qX(q1, -0.36 * squint));
      const b = bone[BO['brow' + s]]; b.position.copy(OFF[BO['brow' + s]]); b.position.y += -0.007 * B[BROW]; b.position.x -= k * 0.004 * B[BROW]; const lp = bone[BO['lip' + s]]; lp.position.copy(OFF[BO['lip' + s]]); lp.position.y += 0.014 * B[LIP]; lp.position.z -= 0.006 * B[LIP]; setL(BO['lip' + s], qX(q1, -0.3 * B[LIP]));
      // ears: swivel to sounds, twitch, fold back
      let e = 0.12 * Math.sin(T * 0.5 + k) + cl(-lookY * 0.25 * k, -0.25, 0.25); if (F.sndT > 0) { v1.set(F.sndX, gp.y, F.sndZ).applyMatrix4(Gi); const a = Math.atan2(v1.x, v1.z) - lookY; e = cl(k * wrapA(a), -0.5, 1.9) * (0.75) * sat(F.sndT * 2); }
      const E = 'ear' + s; F[E] += (e - F[E]) * ease(14, dt); const tw = F['tw' + s] = Math.max(0, F['tw' + s] - dt * 5.5), twk = Math.sin(tw * PI2) * tw, back = B[EARS]; setL(BO[E], qYPR(q1, k * (F[E] + 0.9 * back), -0.75 * back - 0.05 * twk, -k * (0.55 * back + 0.35 * twk) + sh(-0.6, 0.55))); setL(BO['earTip' + s], qYPR(q1, 0, -0.25 * back, -k * (0.35 * twk + 0.15 * back) + sh(-1.4, 0.7))); }
    F.sndT = Math.max(0, F.sndT - dt); F.nextTw -= dt; if (F.nextTw < 0) { F.nextTw = 1 + rnd() * 5; if (rnd() < 0.5) F.twL = 1; else F.twR = 1; }
    const pant = sstep(0.42, 0.85, exert) * (mode === 'ground' && roarT < 0 ? 1 : 0), jaw = B[JAW] + pant * (0.24 + 0.05 * br) + 0.012 * sat(br), to = Math.max(B[TONGUE], pant * 0.8);
    setL(I.jaw, qX(q1, cl(jaw - 0.04, -0.045, 0.95) /* the mesh rests with parted lips; -0.04 closes them */)); const t1b = bone[I.tongue1]; t1b.position.copy(OFF[I.tongue1]); t1b.position.z += 0.035 * to; t1b.position.y += 0.006 * to; setL(I.tongue1, qX(q1, 0.18 * to - 0.35 * B[TONGUE] * (iw.groom > 0.3 ? 1 : 0) - 0.12 * (roarT >= 0 ? 1 : 0))); setL(I.tongue2, qX(q1, 0.5 * to * (iw.groom > 0.3 ? -0.8 : 1) + 0.1 * br * pant));
  }

  // ---------- one-shots on top ----------
  function overlays(dt, st, sp, br) {
    B[AY] += 0.0028 * br * (1 + exert) * w[0]; B[PITCH] += 0.004 * br * (0.5 + exert);
    if (!moving && mode === 'ground') { const q = (1 - iw.sit) * (1 - iw.lie); B[AX] += 0.014 * Math.sin(T * 0.42) * q; B[ROLL] += 0.012 * Math.sin(T * 0.42) * q; pelRoll += 0.028 * Math.sin(T * 0.42) * q * w[0]; }
    if (roarT >= 0) { roarT += dt; const t = roarT, k = sat(1 - sp * 0.12) * w[0], a = sstep(0, 0.28, t) * (1 - sstep(0.3, 0.52, t)), h = sstep(0.3, 0.5, t) * (1 - sstep(1.25, 1.8, t)), tr = Math.sin(T * 61) * 0.6 + Math.sin(T * 47) * 0.4; if (t > 1.85) roarT = -1;
      const lo = 1 - 0.9 * iw.lie; B[AZ] += (-0.06 * a + 0.03 * h) * k * lo; B[AY] += (-0.035 * a - 0.01 * h) * k * lo; B[PITCH] += (0.05 * a - 0.1 * h) * k * lo; B[FLEX] += (0.2 * a - 0.16 * h) * k * lo; B[UP] = mix(B[UP] + 0.3 * a * k, Math.max(0.4, B[UP] * 0.8), h); B[HP] += 0.34 * a - 0.3 * h + 0.012 * tr * h; B[HR] += 0.014 * tr * h; B[JAW] = Math.max(B[JAW], 0.14 * a + (0.9 + 0.02 * tr) * h); B[LIP] = Math.max(0.5 * a, h); B[BROW] = Math.max(B[BROW], a * 0.7, h); B[EARS] = Math.max(B[EARS], 0.5 * a, 0.95 * h); B[TONGUE] = 0.35 * h; B[TLIFT] += 0.5 * h; B[HY] *= 1 - 0.6 * h; }
    if (shakeT >= 0) { shakeT += dt; const s = sstep(0, 0.15, shakeT) * (1 - sstep(0.75, 1.15, shakeT)); B[UP] -= 0.25 * s; B[AY] -= 0.03 * s; B[EARS] = Math.max(B[EARS], 0.3 * s); if (shakeT > 1.2) shakeT = -1; }
    if (iw.groom > 0) { const g = iw.groom, l = Math.sin(PI2 * 1.7 * T); B[HP] += (0.62 + 0.13 * l) * g; B[UP] += -0.42 * g; B[HY] += -0.22 * g; B[HR] += -0.28 * g; B[JAW] = Math.max(B[JAW], g * (0.16 + 0.07 * l)); B[TONGUE] = Math.max(B[TONGUE], g * (0.65 + 0.35 * l)); }
  }

  // ---------- idle life ----------
  function idleLife(dt, st, sp) {
    const it = st.idleTime ?? 0, busy = sp > 0.08 || Math.abs(om) > 0.25 || it < 0.12 || (st.crouch || 0) > 0.05 || (st.landing || 0) > 0.05 || roarT >= 0 && iw.lie < 0.5 || shakeT >= 0;
    const seq = it % 95; const fi = st.forceIdle || null; const lie = fi ? (fi === 'lie' || fi === 'sleep') : (!busy && it > 27); const sit = fi ? (fi === 'sit' || fi === 'groom') : (!busy && it > 12 && !lie); const str = fi ? (fi === 'stretch') : (!busy && it > 6.2 && it < 9.2); const gr = fi ? (fi === 'groom') : (!busy && ((sit && it > 17 && it < 23.5) || (lie && seq > 40 && seq < 48)));
    const go = (k, on, up) => { idle[k] = cl(idle[k] + (on ? dt / up : -dt / (busy ? 0.17 : up * 0.8)), 0, 1); }; go('stretch', str, 1.0); go('sit', sit, 1.25); go('lie', lie, 1.5); go('groom', gr, 0.7);
    // right forepaw to the mouth
    const l = legs[1]; if (idle.groom > 0.02 && (gr || l.lifted)) { if (!l.lifted) { l.lifted = true; l.stance = false; l.p = 0; } const li = Math.sin(PI2 * 1.7 * T); v1.set(mouth.x - 0.012, mouth.y - 0.035 + 0.012 * li, mouth.z + 0.015); v2.set(l.nx, l.g.padY, l.nz); const e = iw.groom; v2.lerp(v1, e); v2.z += 0.07 * Math.sin(Math.PI * e); l.L.lerp(v2, ease(18, dt)); l.Lq.slerp(qYPR(q1, 0.35 * e, -0.25 * e, 0.5 * e), ease(18, dt)); l.foldT = 0.0; if (!gr && idle.groom < 0.05) { l.lifted = false; l.gyW = gp.y; beginSwing(l, 8); l.lift = 0.01; } }
    else if (l.lifted) { l.lifted = false; l.gyW = gp.y; beginSwing(l, 8); l.lift = 0.01; }
    // looking around when nobody steers the camera
    face.nextLook -= dt; if (busy) { face.txl = 0; face.tyl = 0; if (face.nextLook < 0.8) face.nextLook = 0.8; } else if (face.nextLook < 0) { face.nextLook = 1.4 + rnd() * 3.4; const c = rnd() < 0.3; face.txl = c ? 0 : (rnd() - 0.5) * 1.7; face.tyl = c ? 0 : (rnd() - 0.45) * 0.35; } const k = ease(busy ? 8 : 5, dt); face.lx += ((face.txl || 0) - face.lx) * k; face.ly += ((face.tyl || 0) - face.ly) * k;
  }

  return { update, roar() { if (roarT < 0) roarT = 0; }, shake() { if (shakeT < 0) shakeT = 0; }, reset() { first = true; roarT = -1; shakeT = -1; T = 0; phi = 0; for (const k in idle) idle[k] = 0; }, setLook(p) { lookAt = p || null; }, footPos, info };
}

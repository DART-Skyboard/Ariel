/*!
 * npc-ai / steering.js — steering behaviours on the ground plane (XZ).
 * Pure ES module, zero dependencies.
 *
 * Attribution: Craig W. Reynolds, "Steering Behaviors For Autonomous Characters" (GDC 1999):
 * seek, arrive, wander, separation, obstacle avoidance, containment. All outputs are desired
 * velocity vectors (x, z); the caller blends them with weights (Reynolds' weighted truncated sum).
 *
 * Heading convention: heading h faces (sin h, cos h) on XZ, so h = atan2(dx, dz).
 * atan2 is used only for heading; no circumference math is needed here.
 */

import { len, norm } from './collision.js';

/** seek: full-speed velocity toward target. */
export function seek(a, tx, tz, maxSpeed) {
  const [nx, nz] = norm(tx - a.x, tz - a.z);
  return { x: nx * maxSpeed, z: nz * maxSpeed };
}

/** arrive: seek, but ramp speed down inside slowRadius, stopping within stopRadius. */
export function arrive(a, tx, tz, maxSpeed, slowRadius = 1.2, stopRadius = 0.08) {
  const dx = tx - a.x, dz = tz - a.z, d = len(dx, dz);
  if (d <= stopRadius) return { x: 0, z: 0, dist: d };
  const s = d < slowRadius ? maxSpeed * (d / slowRadius) : maxSpeed;
  return { x: (dx / d) * s, z: (dz / d) * s, dist: d };
}

/**
 * wander (Reynolds): a target on a circle projected in front of the agent, jittered each step.
 * w is the agent's persistent wander state { angle, seed }.
 */
export function wander(a, w, dt, maxSpeed, circleDist = 1.6, circleRadius = 0.9, jitter = 1.8) {
  w.angle += (rand01(w) - 0.5) * jitter * dt * 4;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const cx = a.x + fx * circleDist, cz = a.z + fz * circleDist;
  const tx = cx + Math.sin(w.angle) * circleRadius, tz = cz + Math.cos(w.angle) * circleRadius;
  return seek(a, tx, tz, maxSpeed);
}

/** separation: steer away from neighbours closer than radius, weighted by proximity. */
export function separation(a, others, radius) {
  let sx = 0, sz = 0;
  for (const o of others) {
    if (o === a) continue;
    const dx = a.x - o.x, dz = a.z - o.z, d = len(dx, dz);
    if (d > 1e-6 && d < radius) { const k = (radius - d) / radius; sx += (dx / d) * k; sz += (dz / d) * k; }
  }
  return { x: sx, z: sz };
}

/** obstacle avoidance (simplified Reynolds): lateral push away from static circles ahead. */
export function avoidObstacles(a, obstacles, look, vx, vz) {
  let ox = 0, oz = 0;
  const sp = len(vx, vz);
  const [fx, fz] = sp > 1e-4 ? [vx / sp, vz / sp] : [Math.sin(a.heading), Math.cos(a.heading)];
  for (const o of obstacles) {
    const dx = o.x - a.x, dz = o.z - a.z;
    const ahead = dx * fx + dz * fz;
    if (ahead <= 0 || ahead > look + o.radius) continue;
    const latX = dx - fx * ahead, latZ = dz - fz * ahead;
    const lat = len(latX, latZ);
    const clear = o.radius + a.radius + 0.35;
    if (lat < clear) {
      const k = (clear - lat) / clear * (1 - ahead / (look + o.radius));
      const [lx, lz] = lat > 1e-4 ? [-latX / lat, -latZ / lat] : [fz, -fx];
      ox += lx * k; oz += lz * k;
    }
  }
  return { x: ox, z: oz };
}

/** containment: soft inward steering when near the rectangular arena edge. */
export function containArena(a, arena, margin = 0.9) {
  let sx = 0, sz = 0;
  const m = a.radius + margin;
  if (a.x < arena.minX + m) sx += (arena.minX + m - a.x) / margin;
  if (a.x > arena.maxX - m) sx -= (a.x - (arena.maxX - m)) / margin;
  if (a.z < arena.minZ + m) sz += (arena.minZ + m - a.z) / margin;
  if (a.z > arena.maxZ - m) sz -= (a.z - (arena.maxZ - m)) / margin;
  return { x: sx, z: sz };
}

/** Small deterministic PRNG (mulberry32) so scenarios replay identically for a given seed. */
export function rand01(w) {
  w.seed = (w.seed + 0x6D2B79F5) | 0;
  let t = w.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Shortest signed heading difference, in (-half turn, half turn]. */
export function headingDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Turn heading toward target at limited angular speed (rad/s). */
export function turnToward(h, target, maxRate, dt) {
  const d = headingDelta(h, target);
  const step = maxRate * dt;
  return Math.abs(d) <= step ? target : h + Math.sign(d) * step;
}

/** Limit the change of a velocity vector (acceleration limit) for smooth starts/stops. */
export function limitAccel(vx, vz, tx, tz, maxAccel, dt) {
  const dx = tx - vx, dz = tz - vz, d = len(dx, dz), m = maxAccel * dt;
  if (d <= m) return { x: tx, z: tz };
  return { x: vx + (dx / d) * m, z: vz + (dz / d) * m };
}

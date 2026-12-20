/*!
 * npc-ai / collision.js — collision bodies, reciprocal avoidance and hard contact resolution.
 * Pure ES module, zero dependencies (no Three.js), so it runs in the browser and in Node tests.
 *
 * Open techniques used (attribution):
 *  - Collision body: upright capsule (Y-axis segment + radius). On flat ground two upright capsules
 *    overlap exactly when their ground circles overlap, so the XZ test is a circle-circle test
 *    (standard real-time collision detection, Ericson, "Real-Time Collision Detection", 2005, ch. 4).
 *  - Reciprocal collision avoidance: inspired by van den Berg, Guy, Lin & Manocha,
 *    "Reciprocal Velocity Obstacles for Real-Time Multi-Agent Navigation" (ICRA 2008) and
 *    "Reciprocal n-body Collision Avoidance" (ORCA, ISRR 2011). Each agent assumes the other takes
 *    half of the avoidance, predicts the closest approach inside a time horizon, and adds a
 *    lateral (passing-side) velocity correction. A priority rule makes one agent yield more,
 *    which produces the visible "sidestep / yield" behaviour of open-world crowd NPCs.
 *  - Hard contact: positional projection (Mueller et al., "Position Based Dynamics", VRIPHYS 2006):
 *    overlapping pairs are pushed apart along the contact normal, half the penetration each,
 *    iterated, so bodies never stay interpenetrating.
 */

export const CAPSULE_RADIUS = 0.34;   // metres
export const CAPSULE_HEIGHT = 1.72;   // metres

export const len = (x, z) => Math.sqrt(x * x + z * z);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function norm(x, z) { const l = len(x, z); return l > 1e-9 ? [x / l, z / l] : [0, 0]; }

/** Upright collision capsule on the ground plane. */
export function makeCapsule(x, z, radius = CAPSULE_RADIUS, height = CAPSULE_HEIGHT) {
  return { x, z, radius, height };
}

/** Ground-plane overlap depth of two upright capsules (0 when separate). */
export function capsuleOverlap(a, b) {
  const d = len(b.x - a.x, b.z - a.z);
  return Math.max(0, a.radius + b.radius - d);
}

/**
 * Time to collision of two moving circles within "horizon".
 * Returns { ttc, dist }; ttc is Infinity if they are not on a collision course.
 */
export function timeToCollision(ax, az, avx, avz, bx, bz, bvx, bvz, rr, horizon) {
  const px = bx - ax, pz = bz - az;
  const vx = bvx - avx, vz = bvz - avz;
  const dist = len(px, pz);
  if (dist < rr) return { ttc: 0, dist };
  const vv = vx * vx + vz * vz;
  if (vv < 1e-9) return { ttc: Infinity, dist };
  const tClose = -(px * vx + pz * vz) / vv;        // closest approach time
  if (tClose <= 0) return { ttc: Infinity, dist };  // separating
  const cx = px + vx * tClose, cz = pz + vz * tClose;
  const dc = len(cx, cz);
  if (dc >= rr) return { ttc: Infinity, dist };
  const back = Math.sqrt(Math.max(0, rr * rr - dc * dc) / vv);
  const ttc = Math.max(0, tClose - back);
  return { ttc: ttc <= horizon ? ttc : Infinity, dist };
}

/**
 * RVO-inspired reciprocal avoidance correction for agent a against neighbour b.
 * Returns { x, z, urgency, side }: a velocity delta to add to a's preferred velocity.
 *  - responsibility: 0.5 = reciprocal (both share), up to 1.0 = a yields fully (lower priority).
 *  - side: +1/-1 passing side; head-on encounters pass on the right.
 */
export function reciprocalAvoid(a, b, prefX, prefZ, opts = {}) {
  const horizon = opts.horizon ?? 2.2;
  const margin = opts.margin ?? 0.22;
  const rr = a.radius + b.radius + margin;
  const { ttc, dist } = timeToCollision(a.x, a.z, prefX, prefZ, b.x, b.z, b.vx, b.vz, rr, horizon);
  const personal = (a.personal ?? 1.05);
  const closeProx = dist < personal + b.radius;
  if (ttc === Infinity && !closeProx) return { x: 0, z: 0, urgency: 0, side: 0 };

  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);   // forward
  const rx = fz, rz = -fx;                                     // right-hand side of forward
  const px = b.x - a.x, pz = b.z - a.z;
  const lat = px * rx + pz * rz;
  // if b is on my right, steer left (side -1) and vice versa; head-on -> both step right
  let side = Math.abs(lat) < 0.08 ? 1 : (lat > 0 ? -1 : 1);
  if (opts.side) side = opts.side;

  const urgency = ttc === Infinity ? clamp((personal + b.radius - dist) / personal, 0, 1) * 0.6
                                   : clamp(1 - ttc / horizon, 0, 1);
  const resp = opts.responsibility ?? 0.5;
  const speed = Math.max(len(prefX, prefZ), 0.6);
  const strength = urgency * resp * speed * (opts.gain ?? 1.6);
  const brake = dist < rr + 0.25 ? urgency * resp * 0.5 : 0;
  return { x: rx * side * strength - fx * brake * speed, z: rz * side * strength - fz * brake * speed, urgency, side };
}

/**
 * Hard capsule-capsule penetration resolution (positional projection).
 * agents: [{x, z, radius, fixed?}], resolved over "iterations".
 */
export function resolveOverlaps(agents, iterations = 4, skin = 0.002) {
  let worst = 0;
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < agents.length; i++) {
      for (let j = i + 1; j < agents.length; j++) {
        const a = agents[i], b = agents[j];
        let dx = b.x - a.x, dz = b.z - a.z;
        let d = len(dx, dz);
        const minD = a.radius + b.radius + skin;
        if (d >= minD) continue;
        moved = true;
        if (d < 1e-6) { dx = 1; dz = 0; d = 1e-6; }       // coincident: pick an axis
        const nx = dx / d, nz = dz / d;
        const pen = minD - d;
        worst = Math.max(worst, pen - skin);
        const wa = a.fixed ? 0 : (b.fixed ? 1 : 0.5);
        const wb = b.fixed ? 0 : (a.fixed ? 1 : 0.5);
        a.x -= nx * pen * wa; a.z -= nz * pen * wa;
        b.x += nx * pen * wb; b.z += nz * pen * wb;
      }
    }
    if (!moved) break;
  }
  return worst;
}

/** Push agents out of static circular obstacles [{x, z, radius}]. */
export function resolveObstacles(agents, obstacles, skin = 0.002) {
  for (const a of agents) {
    for (const o of obstacles) {
      const dx = a.x - o.x, dz = a.z - o.z;
      const d = len(dx, dz), minD = a.radius + o.radius + skin;
      if (d < minD) {
        const [nx, nz] = d > 1e-6 ? [dx / d, dz / d] : [1, 0];
        a.x = o.x + nx * minD; a.z = o.z + nz * minD;
      }
    }
  }
}

/** Clamp an agent inside a rectangular arena (hard bound). */
export function clampToArena(a, arena) {
  const m = a.radius + 0.02;
  a.x = clamp(a.x, arena.minX + m, arena.maxX - m);
  a.z = clamp(a.z, arena.minZ + m, arena.maxZ - m);
}

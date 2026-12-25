/*!
 * npc-ai / index.js — Interactive AI NPC sandbox core (shared, reusable, zero dependencies).
 *
 * Built for the Ariel Rig Viewer sandbox and designed to drop straight into Journey of the
 * Skyboard later: it knows nothing about Three.js or the DOM. The host gives it agents with a
 * position (x, z) and a heading, calls stepWorld(world, dt) every frame, and reads back each
 * agent's position, heading, speed, state and animation intent (locomotion + gesture + look-at).
 *
 * Architecture (open techniques, with attribution):
 *  - Steering behaviours: Craig W. Reynolds, "Steering Behaviors For Autonomous Characters"
 *    (GDC 1999) — seek, arrive, wander, separation, obstacle avoidance, containment.  (steering.js)
 *  - Reciprocal velocity avoidance inspired by van den Berg, Guy, Lin & Manocha, RVO (ICRA 2008)
 *    and ORCA (ISRR 2011); capsule bodies + positional projection for hard contact.  (collision.js)
 *  - Decision making: Utility AI (scored considerations, Dave Mark, "Behavioral Mathematics for
 *    Game AI") on top of a Hierarchical Finite State Machine (Damian Isla, "Handling Complexity in
 *    the Halo 2 AI", GDC 2005), with hysteresis (minimum state time + cooldowns) so NPCs do not
 *    flicker between states — the common open-world NPC pattern seen in titles like GTA,
 *    Assassin's Creed and Exodus: a state layer (idle / wander / approach / converse / yield /
 *    follow / react) driven by perception (sight cone + ranges) and needs (social, personal space).
 *
 * Math note: heading uses atan2 of direction vectors; vision uses a dot-product threshold
 * (cos of the half-angle). No circumference math is used anywhere in this module.
 */

import {
  CAPSULE_RADIUS, CAPSULE_HEIGHT, len, clamp,
  reciprocalAvoid, resolveOverlaps, resolveObstacles, clampToArena,
} from './collision.js';
import {
  arrive, separation, avoidObstacles, containArena, rand01, turnToward, limitAccel,
} from './steering.js';

export { CAPSULE_RADIUS, CAPSULE_HEIGHT };
export * as collision from './collision.js';
export * as steering from './steering.js';

export const SCENARIOS = {
  free:    { id: 'free',    label: 'Free Roam & Social' },
  follow:  { id: 'follow',  label: 'Follow Leader' },
  crossing:{ id: 'crossing',label: 'Busy Crossing (Avoidance Test)' },
  converse:{ id: 'converse',label: 'Converse' },
};

export const STATES = ['IDLE', 'OBSERVE', 'WANDER', 'PATROL', 'APPROACH', 'GREET', 'CONVERSE',
  'YIELD', 'SIDESTEP', 'FOLLOW', 'GOTO', 'REACT', 'PERSONAL_SPACE'];

const HALF_TURN = Math.atan2(0, -1);          // 180 degrees in radians, derived from atan2
const QUARTER_TURN = HALF_TURN / 2;
const VISION_HALF_COS = 0.5;                 // cos(60 deg): 120 deg full vision cone
const SOCIAL_DIST = 1.6;                     // stand-off distance for conversation (m)
const TURN_RATE = 3.2;                       // rad/s body turn
const ACCEL = 3.2;                           // m/s^2
const CALM = ['IDLE', 'OBSERVE', 'WANDER', 'PATROL'];

export function createWorld(opts = {}) {
  const half = opts.half ?? 4.6;
  return {
    time: 0, tick: 0, scenario: 'free',
    arena: opts.arena || { minX: -half, maxX: half, minZ: -half, maxZ: half },
    obstacles: opts.obstacles ? opts.obstacles.map(o => ({ ...o })) : [],
    agents: [],
    leaderId: opts.leaderId || null,
    seed: (opts.seed ?? 1337) | 0,
    events: [],
    interest: null,
    stats: { minSeparation: Infinity, overlaps: 0 },
  };
}

export function addAgent(world, def = {}) {
  const n = world.agents.length;
  const a = {
    id: def.id || ('npc' + n),
    name: def.name || def.id || 'NPC',
    x: def.x ?? 0, z: def.z ?? 0,
    heading: def.heading ?? 0,
    vx: 0, vz: 0,
    radius: def.radius ?? CAPSULE_RADIUS,
    height: def.height ?? CAPSULE_HEIGHT,
    personal: def.personal ?? 1.05,
    social: def.social ?? 2.4,
    visionRange: def.visionRange ?? 7,
    visionCos: VISION_HALF_COS,
    walkSpeed: def.walkSpeed ?? 1.15,
    runSpeed: def.runSpeed ?? 2.3,
    priority: def.priority ?? n,
    state: 'IDLE', stateT: 0, prevState: null,
    partner: null, role: null,
    goal: null, lane: null,
    wander: { angle: 0, seed: (world.seed + n * 7919) | 0 },
    idleUntil: 0.8 + n * 0.4,
    socialCooldown: 0,
    reactT: 0, reactFrom: null,
    interest: null,
    lookAt: null, gesture: null, loco: 'idle', speed: 0,
    pref: { x: 0, z: 0 }, steer: { x: 0, z: 0 }, avoid: { x: 0, z: 0 },
    seen: [], label: '', history: ['IDLE'], legs: 0,
  };
  world.agents.push(a);
  return a;
}

export function getAgent(world, id) { return world.agents.find(a => a.id === id) || null; }
const dist = (a, b) => len(b.x - a.x, b.z - a.z);

function setState(a, s, world) {
  if (a.state === s) return;
  a.prevState = a.state; a.state = s; a.stateT = 0;
  if (a.history[a.history.length - 1] !== s) a.history.push(s);
  if (world) world.events.push({ t: world.time, id: a.id, state: s });
}

/** Perception: is b inside a's vision cone (120 deg) and range (7 m)? Nearby NPCs are sensed anyway. */
export function canSee(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = len(dx, dz);
  if (d > a.visionRange) return false;
  if (d < 1e-6) return true;
  if (d < a.social * 0.8) return true;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  return (dx * fx + dz * fz) / d >= a.visionCos;
}

function randomPoint(world, w, pad = 0.9) {
  const A = world.arena;
  return {
    x: A.minX + pad + rand01(w) * (A.maxX - A.minX - 2 * pad),
    z: A.minZ + pad + rand01(w) * (A.maxZ - A.minZ - 2 * pad),
  };
}
function pickWanderGoal(world, a) {
  for (let k = 0; k < 6; k++) {
    const p = randomPoint(world, a.wander);
    if (len(p.x - a.x, p.z - a.z) > 1.8) return p;
  }
  return randomPoint(world, a.wander);
}
function resumeCalm(world, a) {
  const leader = world.leaderId ? getAgent(world, world.leaderId) : null;
  if (world.scenario === 'follow' && leader && leader !== a) setState(a, 'FOLLOW', world);
  else if (world.scenario === 'follow' || world.scenario === 'crossing') setState(a, 'PATROL', world);
  else { setState(a, 'WANDER', world); a.goal = pickWanderGoal(world, a); }
}

/* ---------------- scenarios ---------------- */

export function setScenario(world, id, opts = {}) {
  if (!SCENARIOS[id]) id = 'free';
  world.scenario = id; world.time = 0; world.interest = null;
  const ag = world.agents;
  const leader = (opts.leaderId && getAgent(world, opts.leaderId)) || ag[0] || null;
  world.leaderId = leader ? leader.id : null;
  ag.forEach((a, i) => {
    a.vx = 0; a.vz = 0; a.partner = null; a.role = null; a.goal = null; a.lane = null;
    a.interest = null; a.gesture = null; a.socialCooldown = 0; a.reactT = 0;
    a.state = 'IDLE'; a.stateT = 0; a.history = ['IDLE']; a.legs = 0; a.priority = i;
  });
  if (id === 'free' || id === 'converse') {
    ag.forEach((a, i) => {
      if (ag.length > 1) { const s = (i - (ag.length - 1) / 2) * (id === 'converse' ? 4.2 : 3.0); a.x = s; a.z = (i % 2 ? 0.8 : -0.8); }
      else { a.x = 0; a.z = 0; }
      a.heading = a.x > 0 ? -QUARTER_TURN : QUARTER_TURN;
      a.idleUntil = 0.6 + i * 0.5;
    });
    if (id === 'converse' && ag.length > 1) startConversation(world, ag[0], ag[1]);
  } else if (id === 'follow') {
    ag.forEach((a, i) => {
      if (a === leader) { a.x = 0; a.z = -1.2; a.heading = 0; setState(a, 'PATROL'); a.goal = pickWanderGoal(world, a); }
      else { a.x = -0.9 * i; a.z = -2.6 - 0.6 * i; a.heading = 0; setState(a, 'FOLLOW'); }
    });
  } else if (id === 'crossing') {
    const A = world.arena, edge = Math.min(A.maxX, A.maxZ) - 0.8;
    ag.forEach((a, i) => {
      const lane = i % 4;
      if (lane === 0) { a.x = -edge; a.z = 0; a.lane = { x: edge, z: 0 }; a.heading = QUARTER_TURN; }
      else if (lane === 1) { a.x = edge; a.z = 0; a.lane = { x: -edge, z: 0 }; a.heading = -QUARTER_TURN; }
      else if (lane === 2) { a.x = 0; a.z = -edge; a.lane = { x: 0, z: edge }; a.heading = 0; }
      else { a.x = 0; a.z = edge; a.lane = { x: 0, z: -edge }; a.heading = HALF_TURN; }
      a.priority = i % 2;           // odd agents yield to even ones
      setState(a, 'PATROL');
    });
  }
  resolveAll(world);
  return world;
}

function startConversation(world, a, b) {
  a.partner = b.id; b.partner = a.id;
  a.role = 'initiator'; b.role = 'responder';
  a.interest = null; b.interest = null;
  setState(a, 'APPROACH', world); setState(b, 'APPROACH', world);
}

function endConversation(world, a, b, cooldown = 7) {
  for (const n of [a, b]) {
    if (!n) continue;
    n.partner = null; n.role = null; n.gesture = null; n.socialCooldown = cooldown;
    resumeCalm(world, n);
  }
}

/* ---------------- user interactions ---------------- */

/** Floor click: send the NPC to a point (interest point). */
export function sendTo(world, id, x, z) {
  const a = getAgent(world, id); if (!a) return null;
  const A = world.arena, m = a.radius + 0.05;
  x = clamp(x, A.minX + m, A.maxX - m); z = clamp(z, A.minZ + m, A.maxZ - m);
  if (a.partner) endConversation(world, a, getAgent(world, a.partner), 4);
  a.interest = { x, z };
  world.interest = { x, z, t: world.time, id };
  setState(a, 'GOTO', world);
  return a;
}

/** Poke / tap a character: startle, step back and turn to face the trigger. */
export function poke(world, id, from = null) {
  const a = getAgent(world, id); if (!a) return null;
  if (a.partner) endConversation(world, a, getAgent(world, a.partner), 5);
  a.reactFrom = from || { x: a.x + Math.sin(a.heading) * 1.5, z: a.z + Math.cos(a.heading) * 1.5 };
  a.reactT = 0; a.interest = null;
  setState(a, 'REACT', world);
  return a;
}

/** Trigger Interaction button: force a fresh greet/converse for the closest pair. */
export function triggerInteraction(world) {
  const ag = world.agents;
  if (ag.length < 2) { if (ag[0]) { ag[0].goal = pickWanderGoal(world, ag[0]); setState(ag[0], 'WANDER', world); } return 'wander'; }
  let best = null, bd = Infinity;
  for (let i = 0; i < ag.length; i++) for (let j = i + 1; j < ag.length; j++) {
    const d = dist(ag[i], ag[j]); if (d < bd) { bd = d; best = [ag[i], ag[j]]; }
  }
  const [a, b] = best;
  for (const n of ag) { n.interest = null; n.socialCooldown = 0; }
  if (a.partner && a.partner !== b.id) endConversation(world, a, getAgent(world, a.partner), 3);
  if (b.partner && b.partner !== a.id) endConversation(world, b, getAgent(world, b.partner), 3);
  a.partner = null; b.partner = null;
  startConversation(world, a, b);
  return 'converse';
}

/* ---------------- decisions (Utility AI + HFSM) ---------------- */

function socialUtility(a, b) {
  const d = dist(a, b);
  if (a.socialCooldown > 0 || b.socialCooldown > 0) return 0;
  if (b.interest || b.state === 'REACT' || b.state === 'GOTO') return 0;
  const closeness = clamp(1 - d / (a.visionRange + 1), 0, 1);
  const seen = (canSee(a, b) || canSee(b, a)) ? 1 : 0;
  return seen * (0.35 + 0.65 * closeness);
}

function decide(world, a, dt) {
  const others = world.agents.filter(o => o !== a);
  a.seen = others.filter(o => canSee(a, o)).map(o => o.id);
  const partner = a.partner ? getAgent(world, a.partner) : null;
  const leader = world.leaderId ? getAgent(world, world.leaderId) : null;
  if (partner && partner.partner !== a.id) { a.partner = null; a.role = null; resumeCalm(world, a); }

  if (a.state === 'REACT') { a.reactT += dt; if (a.reactT > 2.2) { a.idleUntil = 1.0; setState(a, 'IDLE', world); } return; }
  if (a.state === 'PERSONAL_SPACE') { a.reactT += dt; }

  // personal space: someone pushed inside the personal radius while not conversing
  if (!partner && !['GOTO', 'REACT', 'PERSONAL_SPACE'].includes(a.state) && world.scenario !== 'crossing') {
    const intruder = others.find(o => dist(a, o) < a.personal * 0.78 && o.partner !== a.id && !['GREET', 'CONVERSE', 'APPROACH'].includes(o.state));
    if (intruder && a.stateT > 0.3) {
      a.reactFrom = { x: intruder.x, z: intruder.z }; a.reactT = 0;
      setState(a, 'PERSONAL_SPACE', world); return;
    }
  }

  // yielding on a predicted crossing conflict
  if (!partner && !['GOTO', 'REACT', 'PERSONAL_SPACE'].includes(a.state)) {
    let threat = null, tu = 0;
    for (const o of others) {
      if (o.partner && o.state !== 'APPROACH') continue;
      const r = reciprocalAvoid(a, o, a.vx, a.vz, { horizon: 1.8, margin: 0.3 });
      if (r.urgency > 0.25 && r.urgency > tu) { tu = r.urgency; threat = o; }
    }
    const moving = len(a.vx, a.vz) > 0.25;
    const yielding = a.state === 'YIELD' || a.state === 'SIDESTEP';
    if (threat && moving && !yielding) {
      const yields = a.priority > threat.priority || (a.priority === threat.priority && a.id > threat.id);
      a.yieldFrom = yielding ? a.prevState : a.state;
      setState(a, yields ? 'SIDESTEP' : 'YIELD', world);
    } else if (yielding && !threat && a.stateT > 0.6) {
      const back = a.yieldFrom && !['YIELD', 'SIDESTEP'].includes(a.yieldFrom) ? a.yieldFrom : null;
      if (back) setState(a, back, world); else resumeCalm(world, a);
    }
  }

  switch (a.state) {
    case 'IDLE':
      if (a.stateT > a.idleUntil) resumeCalm(world, a);
      else if (others.some(o => a.seen.includes(o.id)) && a.stateT > 0.4) setState(a, 'OBSERVE', world);
      break;
    case 'OBSERVE':
      if (a.stateT > a.idleUntil + 0.8) resumeCalm(world, a);
      break;
    case 'WANDER':
      if (!a.goal) a.goal = pickWanderGoal(world, a);
      if (len(a.goal.x - a.x, a.goal.z - a.z) < 0.35) { a.idleUntil = 1.2 + rand01(a.wander) * 2.2; setState(a, 'IDLE', world); a.goal = null; }
      break;
    case 'PATROL':
      if (world.scenario === 'crossing' && a.lane) {
        if (len(a.lane.x - a.x, a.lane.z - a.z) < 0.5) { a.lane = { x: -a.lane.x, z: -a.lane.z }; a.legs++; }
      } else if (leader === a) {
        if (!a.goal) a.goal = pickWanderGoal(world, a);
        if (len(a.goal.x - a.x, a.goal.z - a.z) < 0.5) {
          if (rand01(a.wander) < 0.35) { a.idleUntil = 1.0 + rand01(a.wander) * 1.5; setState(a, 'IDLE', world); }
          a.goal = pickWanderGoal(world, a);
        }
      } else resumeCalm(world, a);
      break;
    case 'GOTO':
      if (!a.interest) { setState(a, 'IDLE', world); break; }
      if (len(a.interest.x - a.x, a.interest.z - a.z) < 0.25) { a.interest = null; a.idleUntil = 2.0; setState(a, 'IDLE', world); }
      break;
    case 'PERSONAL_SPACE':
      if (a.stateT > 1.6) { a.idleUntil = 1.0; setState(a, 'IDLE', world); }
      break;
    case 'APPROACH':
      if (!partner) { resumeCalm(world, a); break; }
      if (dist(a, partner) <= SOCIAL_DIST + 0.15 || a.stateT > 14) {
        setState(a, 'GREET', world);
        if (partner.state === 'APPROACH') setState(partner, 'GREET', world);
      }
      break;
    case 'GREET':
      if (!partner) { resumeCalm(world, a); break; }
      if (a.stateT > 2.2) { setState(a, 'CONVERSE', world); if (partner.state === 'GREET') setState(partner, 'CONVERSE', world); }
      break;
    case 'CONVERSE':
      if (!partner) { resumeCalm(world, a); break; }
      if (a.stateT > (world.scenario === 'converse' ? 9 : 6.5) && a.role === 'initiator') endConversation(world, a, partner, world.scenario === 'converse' ? 3 : 8);
      break;
    default: break;
  }

  // social initiation (Utility AI), not during crossing tests
  if (!a.partner && CALM.includes(a.state) && world.scenario !== 'crossing' && others.length) {
    for (const o of others) {
      if (o.partner || !CALM.includes(o.state)) continue;
      if (world.scenario === 'follow' && a !== leader && o !== leader) continue;   // followers stay with the leader
      const u = socialUtility(a, o);
      const threshold = world.scenario === 'converse' ? 0.2 : 0.45;
      if (u > threshold && a.priority <= o.priority) { startConversation(world, a, o); break; }
    }
  }
}

function preferredVelocity(world, a) {
  const others = world.agents.filter(o => o !== a);
  const partner = a.partner ? getAgent(world, a.partner) : null;
  const leader = world.leaderId ? getAgent(world, world.leaderId) : null;
  let v = { x: 0, z: 0 };
  let faceTo = null;

  switch (a.state) {
    case 'IDLE': case 'OBSERVE': {
      const seen = others.find(o => a.seen.includes(o.id));
      if (seen) faceTo = seen;
      break;
    }
    case 'WANDER':
      if (a.goal) v = arrive(a, a.goal.x, a.goal.z, a.walkSpeed, 1.0, 0.1);
      break;
    case 'PATROL': {
      const t = world.scenario === 'crossing' ? a.lane : a.goal;
      if (t) v = arrive(a, t.x, t.z, world.scenario === 'crossing' ? a.walkSpeed * 1.25 : a.walkSpeed, 0.9, 0.1);
      break;
    }
    case 'GOTO':
      if (a.interest) v = arrive(a, a.interest.x, a.interest.z, a.walkSpeed * 1.2, 1.1, 0.08);
      break;
    case 'APPROACH':
      if (partner) {
        const d = dist(a, partner);
        const mx = (a.x + partner.x) / 2, mz = (a.z + partner.z) / 2;
        const dx = a.x - mx, dz = a.z - mz, dl = len(dx, dz) || 1;
        const tx = mx + (dx / dl) * SOCIAL_DIST / 2, tz = mz + (dz / dl) * SOCIAL_DIST / 2;
        v = d > SOCIAL_DIST ? arrive(a, tx, tz, a.walkSpeed, 1.2, 0.05) : { x: 0, z: 0 };
        faceTo = partner;
      }
      break;
    case 'GREET': case 'CONVERSE':
      if (partner) {
        faceTo = partner;
        const d = dist(a, partner);
        if (d < SOCIAL_DIST - 0.35) { const s = separation(a, [partner], SOCIAL_DIST); v = { x: s.x * 0.8, z: s.z * 0.8 }; }
        else if (d > SOCIAL_DIST + 0.5) v = arrive(a, partner.x, partner.z, a.walkSpeed * 0.6, 1, SOCIAL_DIST);
      }
      break;
    case 'FOLLOW':
      if (leader && leader !== a) {
        const idx = world.agents.filter(o => o !== leader).indexOf(a);
        const side = (idx % 2 === 0 ? -1 : 1) * 0.35 * Math.ceil((idx + 1) / 2);
        const fx = Math.sin(leader.heading), fz = Math.cos(leader.heading);
        const tx = leader.x - fx * 1.7 + fz * side, tz = leader.z - fz * 1.7 - fx * side;
        const d = len(tx - a.x, tz - a.z);
        const sp = d > 3.5 ? a.runSpeed : a.walkSpeed * 1.2;
        v = d > 0.35 ? arrive(a, tx, tz, sp, 1.2, 0.2) : { x: 0, z: 0 };
        if (d <= 0.6) faceTo = leader;
      }
      break;
    case 'REACT': case 'PERSONAL_SPACE': {
      const f = a.reactFrom || { x: a.x, z: a.z + 1 };
      faceTo = f;
      const back = a.state === 'REACT' ? a.reactT < 0.9 : (a.reactT < 1.0 || dist(a, f) < a.personal);
      if (back) { const dx = a.x - f.x, dz = a.z - f.z, dl = len(dx, dz) || 1; v = { x: (dx / dl) * 0.72, z: (dz / dl) * 0.72 }; }
      break;
    }
    case 'YIELD': case 'SIDESTEP': {
      const t = a.interest || (world.scenario === 'crossing' ? a.lane : (a.state && a.goal));
      if (t) v = arrive(a, t.x, t.z, a.walkSpeed * (a.state === 'SIDESTEP' ? 0.7 : 0.9), 0.9, 0.1);
      break;
    }
    default: break;
  }

  const sep = separation(a, others, a.personal + 0.1);
  v = { x: v.x + sep.x * 0.9, z: v.z + sep.z * 0.9 };
  if (world.obstacles.length) {
    const ob = avoidObstacles(a, world.obstacles, 2.2, v.x, v.z);
    v = { x: v.x + ob.x * 1.6, z: v.z + ob.z * 1.6 };
  }
  const c = containArena(a, world.arena, 0.8);
  v = { x: v.x + c.x * 1.4, z: v.z + c.z * 1.4 };
  const sp = len(v.x, v.z);
  if (sp > a.runSpeed) v = { x: v.x / sp * a.runSpeed, z: v.z / sp * a.runSpeed };
  return { v, faceTo };
}

function resolveAll(world) {
  const list = world.agents;
  for (let k = 0; k < 3; k++) {
    resolveOverlaps(list, 4);
    if (world.obstacles.length) resolveObstacles(list, world.obstacles);
    list.forEach(a => clampToArena(a, world.arena));
  }
  resolveOverlaps(list, 6);
  list.forEach(a => clampToArena(a, world.arena));
}

/** Advance the world by dt seconds. */
export function stepWorld(world, dt) {
  dt = clamp(dt, 0, 0.1);
  world.time += dt; world.tick++;
  const ag = world.agents;

  for (const a of ag) { a.stateT += dt; if (a.socialCooldown > 0) a.socialCooldown -= dt; decide(world, a, dt); }

  const prefs = new Map();
  for (const a of ag) prefs.set(a, preferredVelocity(world, a));

  for (const a of ag) {
    const { v, faceTo } = prefs.get(a);
    a.pref = { x: v.x, z: v.z };
    let ax = 0, az = 0;
    for (const o of ag) {
      if (o === a) continue;
      if (a.partner === o.id && ['GREET', 'CONVERSE', 'APPROACH'].includes(a.state)) continue;
      let resp = 0.5;
      if (a.state === 'SIDESTEP') resp = 0.9; else if (a.state === 'YIELD') resp = 0.65;
      else if (o.state === 'SIDESTEP') resp = 0.2;
      else if (a.priority > o.priority) resp = 0.7; else if (a.priority < o.priority) resp = 0.3;
      if (world.scenario === 'follow' && o.id === world.leaderId && a.state === 'FOLLOW') resp = 0.85;
      const r = reciprocalAvoid(a, o, v.x, v.z, { responsibility: resp, horizon: 2.2 });
      ax += r.x; az += r.z;
    }
    a.avoid = { x: ax, z: az };
    let sx = v.x + ax, sz = v.z + az;
    const sp = len(sx, sz);
    if (sp > a.runSpeed) { sx = sx / sp * a.runSpeed; sz = sz / sp * a.runSpeed; }
    a.steer = { x: sx, z: sz };
    const nv = limitAccel(a.vx, a.vz, sx, sz, ACCEL, dt);
    a.vx = nv.x; a.vz = nv.z;
    a.x += a.vx * dt; a.z += a.vz * dt;
    a._faceTo = faceTo;
  }

  resolveAll(world);

  for (const a of ag) {
    const sp = len(a.vx, a.vz);
    a.speed = sp;
    let target = null;
    if (sp > 0.18) target = Math.atan2(a.vx, a.vz);
    else if (a._faceTo) target = Math.atan2(a._faceTo.x - a.x, a._faceTo.z - a.z);
    if (target !== null) a.heading = turnToward(a.heading, target, TURN_RATE, dt);
    a.heading = Math.atan2(Math.sin(a.heading), Math.cos(a.heading));   // keep heading wrapped
    a.loco = sp > 1.75 ? 'run' : sp > 0.16 ? 'walk' : 'idle';

    const partner = a.partner ? getAgent(world, a.partner) : null;
    a.gesture = null; a.lookAt = null;
    if (a.state === 'GREET' && partner) { a.gesture = a.role === 'initiator' ? 'wave' : 'listen'; a.lookAt = { x: partner.x, z: partner.z }; }
    else if (a.state === 'CONVERSE' && partner) {
      const turn = Math.floor((a.stateT + (a.role === 'initiator' ? 0 : 2.2)) / 2.2) % 2;
      a.gesture = turn === 0 ? 'talk' : 'listen';
      a.lookAt = { x: partner.x, z: partner.z };
    } else if (a.state === 'REACT') { a.gesture = a.reactT < 0.8 ? 'startle' : null; if (a.reactFrom) a.lookAt = a.reactFrom; }
    else if (a.state === 'PERSONAL_SPACE') { if (a.reactFrom) a.lookAt = a.reactFrom; }
    else if (a.state === 'APPROACH' && partner) a.lookAt = { x: partner.x, z: partner.z };
    else {
      const seen = ag.find(o => o !== a && a.seen.includes(o.id));
      if (seen && sp < 0.3) a.lookAt = { x: seen.x, z: seen.z };
      else if (a.state === 'FOLLOW') { const l = getAgent(world, world.leaderId); if (l && l !== a) a.lookAt = { x: l.x, z: l.z }; }
    }
    a.label = describe(world, a);
  }

  for (let i = 0; i < ag.length; i++) for (let j = i + 1; j < ag.length; j++) {
    const d = dist(ag[i], ag[j]);
    if (d < world.stats.minSeparation) world.stats.minSeparation = d;
    if (d < ag[i].radius + ag[j].radius - 1e-4) world.stats.overlaps++;
  }
  if (world.events.length > 300) world.events.splice(0, world.events.length - 300);
  return world;
}

function describe(world, a) {
  const p = a.partner ? getAgent(world, a.partner) : null;
  const n = a.name, pn = p ? p.name : '';
  switch (a.state) {
    case 'GREET': return p ? (a.role === 'initiator' ? n + ' \u2192 Greeting ' + pn : n + ' \u2192 Waving back to ' + pn) : n + ' \u2192 Greeting';
    case 'CONVERSE': return p ? n + ' \u2192 ' + (a.gesture === 'talk' ? 'Talking with ' : 'Listening to ') + pn : n + ' \u2192 Talking';
    case 'APPROACH': return p ? n + ' \u2192 Approaching ' + pn : n + ' \u2192 Approaching';
    case 'SIDESTEP': return n + ' \u2192 Sidestepping';
    case 'YIELD': return n + ' \u2192 Yielding';
    case 'FOLLOW': { const l = getAgent(world, world.leaderId); return n + ' \u2192 Following ' + (l ? l.name : 'leader'); }
    case 'GOTO': return n + ' \u2192 Going to waypoint';
    case 'REACT': return n + ' \u2192 Startled';
    case 'PERSONAL_SPACE': return n + ' \u2192 Keeping personal space';
    case 'OBSERVE': return n + ' \u2192 Observing';
    case 'WANDER': return n + ' \u2192 Wandering';
    case 'PATROL': return n + ' \u2192 ' + (world.scenario === 'follow' ? 'Leading' : 'Patrolling');
    default: return n + ' \u2192 Idle';
  }
}

/** Compact snapshot for UI readouts / tests. */
export function snapshot(world) {
  const ag = world.agents;
  let sep = null;
  if (ag.length > 1) { sep = Infinity; for (let i = 0; i < ag.length; i++) for (let j = i + 1; j < ag.length; j++) sep = Math.min(sep, dist(ag[i], ag[j])); }
  return {
    time: world.time, scenario: world.scenario, separation: sep,
    agents: ag.map(a => ({ id: a.id, name: a.name, x: a.x, z: a.z, heading: a.heading, speed: a.speed,
      state: a.state, loco: a.loco, gesture: a.gesture, label: a.label, partner: a.partner })),
  };
}

/** Map AI intent to clip names, filtered by what a GLB actually contains. */
export function mapClips(availableNames, preferred = {}) {
  const have = new Set(availableNames || []);
  const pick = (list) => list.find(n => n && have.has(n)) || null;
  return {
    idle: pick([preferred.idle, 'Idle_Breathe_Blink', 'Emma_Idle', 'Idle']),
    walk: pick([preferred.walk, 'Walking', 'Walking_Woman']),
    run:  pick([preferred.run, 'Running', 'Run_03']),
    talk: pick([preferred.talk, 'Acting_Talk']),
    listen: pick([preferred.listen, 'Acting_Thinking', 'Idle_Breathe_Blink']),
    wave: pick([preferred.wave, 'Acting_Wave_Happy']),
    startle: pick([preferred.startle, 'Acting_Surprised']),
    turnL: pick(['Emma_Turn_L']), turnR: pick(['Emma_Turn_R']),
  };
}

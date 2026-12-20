// Node unit test for templates/engine/npc-ai (Ariel Rig Viewer AI NPC sandbox).
// Run: node tests/npc-ai-unit.mjs
import * as NPC from '../templates/engine/npc-ai/index.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('FAIL', m); } };
const DT = 1 / 30;

function run(scenario, ticks, opts = {}) {
  const w = NPC.createWorld({ half: 4.6, seed: opts.seed ?? 7 });
  NPC.addAgent(w, { id: 'ariel', name: 'Ariel' });
  NPC.addAgent(w, { id: 'emma', name: 'Emma' });
  if (opts.three) NPC.addAgent(w, { id: 'extra', name: 'Extra' });
  NPC.setScenario(w, scenario, { leaderId: 'ariel' });
  const states = {}; w.agents.forEach(a => states[a.id] = new Set([a.state]));
  let minSep = Infinity, bad = 0, outOfBounds = 0;
  for (let t = 0; t < ticks; t++) {
    if (opts.hook) opts.hook(w, t);
    NPC.stepWorld(w, DT);
    for (const a of w.agents) {
      states[a.id].add(a.state);
      if (![a.x, a.z, a.heading, a.vx, a.vz, a.speed].every(Number.isFinite)) bad++;
      const A = w.arena;
      if (a.x < A.minX || a.x > A.maxX || a.z < A.minZ || a.z > A.maxZ) outOfBounds++;
    }
    for (let i = 0; i < w.agents.length; i++) for (let j = i + 1; j < w.agents.length; j++) {
      const a = w.agents[i], b = w.agents[j];
      minSep = Math.min(minSep, Math.hypot(b.x - a.x, b.z - a.z));
    }
  }
  return { w, states, minSep, bad, outOfBounds };
}

const R = 2 * NPC.CAPSULE_RADIUS;
for (const sc of ['free', 'crossing', 'follow', 'converse']) {
  const r = run(sc, 1500);
  const all = new Set([...Object.values(r.states)].flatMap(s => [...s]));
  console.log(sc.padEnd(9), 'minSep', r.minSep.toFixed(3), 'states', [...all].join(','));
  for (const [id, s] of Object.entries(r.states)) console.log('   ', id, [...s].join(','));
  ok(r.bad === 0, sc + ': NaN/Infinity');
  ok(r.outOfBounds === 0, sc + ': out of bounds ' + r.outOfBounds);
  ok(r.minSep >= R - 1e-4, sc + ': overlap, min sep ' + r.minSep.toFixed(3) + ' < ' + R);
  ok(all.size >= 3, sc + ': fewer than 3 states');
  if (sc === 'free' || sc === 'converse') ok(all.has('GREET') || all.has('CONVERSE'), sc + ': no social interaction');
  if (sc === 'crossing') ok(all.has('YIELD') || all.has('SIDESTEP'), 'crossing: no yield/sidestep');
  if (sc === 'follow') ok(r.states.emma.has('FOLLOW'), 'follow: emma never followed');
}
// 3 NPCs + floor waypoint + poke
{
  const r = run('free', 1200, { three: true, hook: (w, t) => { if (t === 300) NPC.sendTo(w, 'emma', 3, -3); if (t === 600) NPC.poke(w, 'ariel'); if (t === 800) NPC.triggerInteraction(w); } });
  const all = new Set([...Object.values(r.states)].flatMap(s => [...s]));
  console.log('3 NPCs   ', 'minSep', r.minSep.toFixed(3), 'states', [...all].join(','));
  ok(r.bad === 0 && r.outOfBounds === 0, '3npc finite/bounds');
  ok(r.minSep >= R - 1e-4, '3npc overlap ' + r.minSep);
  ok(r.states.emma.has('GOTO'), 'goto waypoint');
  ok(r.states.ariel.has('REACT'), 'poke react');
}
// clip mapping
{
  const m = NPC.mapClips(['Walking', 'Running', 'Idle_Breathe_Blink', 'Acting_Talk', 'Acting_Wave_Happy', 'Emma_Turn_L']);
  ok(m.idle === 'Idle_Breathe_Blink' && m.walk === 'Walking' && m.run === 'Running' && m.talk === 'Acting_Talk' && m.wave === 'Acting_Wave_Happy', 'clip mapping');
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

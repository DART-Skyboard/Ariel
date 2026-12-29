// Coral Rig Adapter for Tessera Rig Viewer — powered by https://github.com/dartsolarpunk/coral
// Exposes Coral's 109-bone procedural rig, 14 animation cycles, skeleton helper, and viewer mixer facade.
import * as THREE from 'three';
import { createPantherModel } from './model.js';
import { createAnimator } from './animator.js';
import { BONES, SHOULDER_HEIGHT } from './skeleton.js';

export const CORAL_CYCLES = [
  { id: 'idle',    label: 'Idle',        duration: 6.0, desc: 'Alert standing idle with breathing, blinking, look-around and tail sway' },
  { id: 'walk',    label: 'Walk',        duration: 4.0, desc: '4-beat lateral feline walk (1.25 m/s) with planted-foot IK' },
  { id: 'trot',    label: 'Trot',        duration: 3.0, desc: 'Diagonal panther trot (3.1 m/s) with rhythmic spine sway' },
  { id: 'gallop',  label: 'Gallop',      duration: 2.5, desc: 'Rotary gallop (6.6 m/s) with full spine gather and extension' },
  { id: 'prowl',   label: 'Prowl',       duration: 4.0, desc: 'Low stalk crouch prowl (0.95 m/s) with flattened ears' },
  { id: 'roar',    label: 'Roar',        duration: 2.4, desc: 'Feline roar with wide jaw, tongue, lip curl, brow furrow and head lift' },
  { id: 'jump',    label: 'Jump / Leap', duration: 1.8, desc: 'Airborne leap cycle: launch, tucked apex, and landing reach' },
  { id: 'stretch', label: 'Stretch',     duration: 4.0, desc: 'Play-bow feline stretch with extended forepaws and arched back' },
  { id: 'sit',     label: 'Sit',         duration: 5.0, desc: 'Seated upright pose with tail curled beside haunches' },
  { id: 'groom',   label: 'Groom',       duration: 5.0, desc: 'Seated grooming with right forepaw lifted to mouth' },
  { id: 'lie',     label: 'Lie Down',    duration: 5.0, desc: 'Reclined lounge pose with tail curled on the floor' },
  { id: 'climb',   label: 'Climb',       duration: 3.0, desc: 'Tree-trunk climbing grip and alternating pull cycle' },
  { id: 'swim',    label: 'Swim',        duration: 3.0, desc: 'Surface swimming stroke with undulating spine and rudder tail' },
  { id: 'shake',   label: 'Shake',       duration: 2.0, desc: 'Full-body coat shake' },
];

export async function loadCoralRig({ renderer, cam, assetBase } = {}) {
  const model = await createPantherModel({ renderer, assetBase });
  const { group, bones, skeleton } = model;

  // Minimal studio-floor context for dartsolarpunk/coral's createAnimator
  const ctx = {
    time: { frame: 0, t: 0 },
    physics: {
      groundAt(x, z, py, range, out) {
        out.y = 0;
        out.n.set(0, 1, 0);
        out.s = null;
        return out;
      },
      groundY() { return 0; },
      waterAt() { return 0.62; },
      near() { return []; },
    },
    layout: {
      height() { return 0; },
      waterLevel() { return 0.62; },
      surface() { return 'studio'; },
    },
    events: { on() {}, emit() {} },
  };

  const animator = createAnimator(ctx, { bones, group, skeleton });

  // Wrap model.group in a root Group so we can apply climb tilt or jump elevation cleanly
  const root = new THREE.Group();
  root.name = 'coral-root';
  root.add(group);

  let cycleId = 'idle';
  let cycleTime = 0;
  let lastTriggerAt = -10;
  let timeScale = 1;

  function buildState(id, t) {
    const base = {
      mode: 'ground',
      idleTime: 0.5,
      crouch: 0,
      vy: 0,
      landing: 0,
      climbV: 0,
      climbSide: 0,
      trunkR: 0.42,
      rock: false,
      dive: 0,
      sleep: 0,
      treadmillSpeed: 0,
      treadmillClimb: false,
      forceIdle: null,
    };
    switch (id) {
      case 'idle':
        base.idleTime = 1.5;
        break;
      case 'walk':
        base.treadmillSpeed = 1.25;
        base.idleTime = 0;
        break;
      case 'trot':
        base.treadmillSpeed = 3.1;
        base.idleTime = 0;
        break;
      case 'gallop':
        base.treadmillSpeed = 6.6;
        base.idleTime = 0;
        break;
      case 'prowl':
        base.treadmillSpeed = 0.95;
        base.crouch = 1;
        base.idleTime = 0;
        break;
      case 'roar':
        base.idleTime = 0.5;
        break;
      case 'jump': {
        base.mode = 'air';
        const period = 1.8;
        const u = (t % period) / period; // 0..1
        // Smooth launch -> apex -> descend velocity
        base.vy = (1 - 2 * u) * 5.2;
        base.idleTime = 0;
        break;
      }
      case 'stretch':
        base.forceIdle = 'stretch';
        base.idleTime = 7.5;
        break;
      case 'sit':
        base.forceIdle = 'sit';
        base.idleTime = 14.0;
        break;
      case 'groom':
        base.forceIdle = 'groom';
        base.idleTime = 19.0;
        break;
      case 'lie':
        base.forceIdle = 'lie';
        base.idleTime = 30.0;
        break;
      case 'climb':
        base.mode = 'climb';
        base.climbV = 1.5;
        base.treadmillClimb = true;
        base.trunkR = 0.42;
        base.idleTime = 0;
        break;
      case 'swim':
        base.mode = 'swim';
        base.treadmillSpeed = 1.6;
        base.idleTime = 0;
        break;
      case 'shake':
        base.idleTime = 0.5;
        break;
      default:
        base.idleTime = 1.5;
    }
    return base;
  }

  function stepOnce(dt) {
    ctx.time.frame++;
    ctx.time.t += dt;
    cycleTime += dt;

    // Trigger periodic one-shots for Roar and Shake cycles
    if (cycleId === 'roar' && (cycleTime - lastTriggerAt >= 2.2 || lastTriggerAt < 0)) {
      lastTriggerAt = cycleTime;
      animator.roar();
    } else if (cycleId === 'shake' && (cycleTime - lastTriggerAt >= 1.8 || lastTriggerAt < 0)) {
      lastTriggerAt = cycleTime;
      animator.shake();
    }

    // Visual stage elevation/pitch for Jump, Climb, Swim
    if (cycleId === 'jump') {
      const u = (cycleTime % 1.8) / 1.8;
      group.position.y = 0.08 + 0.58 * 4 * u * (1 - u);
      group.rotation.x = 0;
    } else if (cycleId === 'climb') {
      group.position.y = 0.42;
      group.rotation.x = -0.95; // pitched up on a vertical trunk
    } else if (cycleId === 'swim') {
      group.position.y = 0.24;
      group.rotation.x = 0;
    } else {
      group.position.y += (0 - group.position.y) * Math.min(1, dt * 12);
      group.rotation.x += (0 - group.rotation.x) * Math.min(1, dt * 12);
    }

    const st = buildState(cycleId, cycleTime);
    animator.update(dt, st);
  }

  function setCycle(id) {
    const found = CORAL_CYCLES.find(c => c.id === id);
    cycleId = found ? found.id : 'idle';
    cycleTime = 0;
    lastTriggerAt = -10;
    // Immediately kick off roar/shake on selection
    if (cycleId === 'roar') { lastTriggerAt = 0; animator.roar(); }
    if (cycleId === 'shake') { lastTriggerAt = 0; animator.shake(); }
    // Warm up a couple of short steps so pose responds immediately on click
    stepOnce(1 / 60);
  }

  // Prime rest pose cleanly
  stepOnce(1 / 60);
  stepOnce(1 / 60);

  const curCycleObj = () => CORAL_CYCLES.find(c => c.id === cycleId) || CORAL_CYCLES[0];

  // Mixer-compatible facade for Tessera Rig Viewer's tick / play / pause / scrub / restart
  const mixer = {
    get timeScale() { return timeScale; },
    set timeScale(v) { timeScale = +v; },
    stopAllAction() {},
    update(dt) {
      const scaled = dt * timeScale;
      if (scaled <= 0) return;
      // Sub-step if dt is large to keep IK & spring tail rock-solid
      let rem = Math.min(scaled, 0.12);
      while (rem > 0.0001) {
        const h = Math.min(rem, 1 / 45);
        stepOnce(h);
        rem -= h;
      }
    },
    setTime(targetT) {
      // Deterministic fast-forward from reset so scrubber works cleanly
      animator.reset();
      cycleTime = 0;
      lastTriggerAt = -10;
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      const steps = Math.min(180, Math.max(1, Math.round(targetT * 30)));
      const h = steps > 0 ? targetT / steps : 1 / 60;
      for (let i = 0; i < steps; i++) stepOnce(h);
    },
    resetCycle() {
      animator.reset();
      cycleTime = 0;
      lastTriggerAt = -10;
      if (cycleId === 'roar') { lastTriggerAt = 0; animator.roar(); }
      if (cycleId === 'shake') { lastTriggerAt = 0; animator.shake(); }
      stepOnce(1 / 60);
    },
  };

  function dispose() {
    for (const tex of model.textures) {
      try { tex.dispose(); } catch (_) {}
    }
    for (const k of Object.keys(model.geometries)) {
      const g = model.geometries[k];
      if (g && g.dispose) try { g.dispose(); } catch (_) {}
    }
  }

  return {
    root,
    group,
    model,
    bones,
    skeleton,
    boneCount: BONES.length,
    shoulderHeight: SHOULDER_HEIGHT,
    animator,
    mixer,
    cycles: CORAL_CYCLES,
    setCycle,
    get cycleId() { return cycleId; },
    get cycleTime() { return cycleTime % curCycleObj().duration; },
    get cycleDuration() { return curCycleObj().duration; },
    dispose,
  };
}

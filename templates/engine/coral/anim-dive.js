// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-dive.js) for Tessera Rig Viewer.
// Swimming under water: a stretched, gliding cat. Long alternating pulls with the forelegs, pushes from the hind legs, the spine and tail
// carry a slow wave. Used by animator.js while state.dive > 0. Group space as everywhere: origin between the paws, +Z nose, +X left.
import { sat, cl, mix, sstep } from './anim-ik.js';
const PI2 = Math.PI * 2;
/** Strokes per second. */
export const diveFreq = (sp) => 0.5 + 0.2 * Math.min(sp, 5);
/** Where a paw is in its stroke. t = phase 0..1 (0 = start of the pull). Fills o {x, y, z, pitch, fold}. */
export function diveLeg(o, fore, t, sp, tilt) {
  const go = sat(sp / 1.4), pull = 0.56, p = t < pull ? t / pull : 0, q = t >= pull ? (t - pull) / (1 - pull) : 0;
  if (fore) { // reach far ahead, sweep down and back beside the ribs, fold and slide forward again
    const a = mix(0.06, 1, sstep(0, 1, p)), arc = Math.sin(Math.PI * p);
    if (t < pull) { o.z = mix(0.94, 0.1, a); o.y = mix(0.56, 0.33, a) - 0.31 * arc; o.pitch = mix(-0.25, 0.95, a); o.fold = 0.08 + 0.2 * a; o.x = 0.1 + 0.05 * arc; }
    else { const e = sstep(0, 1, q); o.z = mix(0.1, 0.94, e); o.y = mix(0.33, 0.56, e) + 0.03 * Math.sin(Math.PI * q); o.pitch = mix(0.95, -0.25, e); o.fold = 0.28 + 0.6 * Math.sin(Math.PI * Math.min(1, q * 1.15)); o.x = 0.1; }
    o.z = mix(0.42 + 0.1 * Math.cos(PI2 * t), o.z, go); o.y = mix(0.2 + 0.05 * Math.sin(PI2 * t), o.y, go); o.pitch = mix(0.5, o.pitch, go); o.fold = mix(0.35, o.fold, go);
  } else { // kick: knees tucked, then straight out behind
    const e = t < pull ? sstep(0, 1, p) : 1 - sstep(0, 1, q); o.z = mix(-0.3, -1.0, e); o.y = mix(0.2, 0.42, e) - (t < pull ? 0.1 * Math.sin(Math.PI * p) : -0.03 * Math.sin(Math.PI * q)); o.pitch = mix(0.35, 1.25, e); o.fold = t < pull ? 0.5 * (1 - p) : 0.65 * Math.sin(Math.PI * q); o.x = 0.1 + 0.02 * (1 - e);
    o.z = mix(-0.5 - 0.09 * Math.cos(PI2 * t), o.z, go); o.y = mix(0.14 + 0.05 * Math.sin(PI2 * t), o.y, go); o.pitch = mix(0.65, o.pitch, go); o.fold = mix(0.25, o.fold, go);
  }
  return o;
}
/** Phase shift per leg [LF, RF, LH, RH]. */
export const DIVE_OFF = [0, 0.5, 0.62, 0.16];
/** Body channels; I = channel indices of animator.js, k = weight 0..1. */
export function divePose(o, I, k, phi, sp, om, T) {
  const s = Math.sin(PI2 * phi), s2 = Math.sin(PI2 * 2 * phi + 0.6), go = sat(sp / 1.4), m = (i, v) => { o[i] = mix(o[i], v, k); };
  m(I.AY, -0.03 + 0.012 * s2 * go + (1 - go) * 0.012 * Math.sin(T * 1.1)); m(I.AZ, 0.02 * s2 * go); m(I.PITCH, -0.03 + 0.035 * s2 * go - 0.1 * (1 - go)); m(I.ROLL, 0.09 * s * go); m(I.YAW, 0.04 * s * go);
  m(I.FLEX, -0.1 + (0.1 + 0.05 * sat((sp - 2.5) / 2)) * s2 * go); m(I.BEND, cl(om * 0.24, -0.55, 0.55) - 0.08 * s * go); m(I.TWIST, 0.06 * s * go);
  m(I.UP, mix(0.42, 0.13, go)); m(I.HP, mix(0, -0.04, go)); m(I.HY, cl(om * 0.14, -0.35, 0.35) + 0.05 * s * go); m(I.HR, -0.05 * s * go); m(I.JAW, 0.02); m(I.EARS, 0.55); m(I.TLIFT, 1); m(I.TSIDE, -0.42 * s * (0.35 + 0.65 * go));
}

// Ported from https://github.com/dartsolarpunk/coral (src/panther/anim-gait.js) for Tessera Rig Viewer.
// Gait numbers. Stride frequency, duty factor and footfall order follow published felid data scaled to an 0.8 m shoulder:
// walk = lateral sequence, trot = diagonal pairs, gallop = rotary with a gathered and an extended suspension.
import { mix, sat } from './anim-ik.js';
//               speed  freq  duty   lift  body height
const K = [[0.0, 0.50, 0.74, 0.045, -0.008], [0.4, 0.60, 0.72, 0.05, -0.012], [0.8, 0.86, 0.67, 0.058, -0.018], [1.4, 1.20, 0.625, 0.07, -0.024], [2.2, 1.62, 0.54, 0.09, -0.026], [3.0, 1.98, 0.455, 0.12, -0.02], [4.2, 2.26, 0.37, 0.16, -0.024], [5.5, 2.42, 0.32, 0.2, -0.03], [7.5, 2.68, 0.262, 0.24, -0.038], [10, 3.05, 0.212, 0.27, -0.048], [13, 3.5, 0.18, 0.29, -0.055]];
/** Fills o {freq, duty, lift, h}. */
export function gaitAt(v, o) { let i = 0; while (i < K.length - 2 && v > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], t = sat((v - a[0]) / (b[0] - a[0])); o.freq = mix(a[1], b[1], t); o.duty = mix(a[2], b[2], t); o.lift = mix(a[3], b[3], t); o.h = mix(a[4], b[4], t); return o; }
/** Touchdown phase per leg [LF, RF, LH, RH] (0 = left hind lands). */
export const OFFSETS = { walk: [0.235, 0.735, 0, 0.5], trot: [0.5, 1.0, 0, 0.5], gallop: [0.57, 0.45, 0, 0.11] };
/** Where the middle of stance sits, z in body space, [fore, hind]. */
export const CENTER = { walk: [0.325, -0.45], trot: [0.345, -0.465], gallop: [0.35, -0.46] };
/** Half track width [fore, hind]: a walking cat almost puts its paws on one line. */
export const TRACK = { stand: [0.105, 0.108], walk: [0.058, 0.066], trot: [0.056, 0.066], gallop: [0.066, 0.084] };

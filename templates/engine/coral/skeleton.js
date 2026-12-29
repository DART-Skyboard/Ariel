// Ported from https://github.com/dartsolarpunk/coral (src/panther/skeleton.js) for Tessera Rig Viewer.
// The panther's skeleton, head to toe. Rest pose = relaxed square stand. Metres. +Y up, +Z = nose, +X = the panther's LEFT.
// Every bone has IDENTITY rotation at rest, so local axes = body axes everywhere: rotate about X to pitch, Y to yaw, Z to roll.
// +X rotation takes +Y toward +Z: on the head it means nose DOWN; on a hanging limb (-Y) it swings the limb BACK (-Z).
import * as THREE from 'three';
const S = []; const b = (n, p, x, y, z) => S.push([n, p, x, y, z]);
b('root', null, 0, 0, 0); b('hips', 'root', 0, 0.645, -0.4);
b('spine1', 'hips', 0, 0.668, -0.3); b('spine2', 'spine1', 0, 0.672, -0.17); b('spine3', 'spine2', 0, 0.665, -0.04); b('spine4', 'spine3', 0, 0.66, 0.09); b('chest', 'spine4', 0, 0.655, 0.22);
b('neck1', 'chest', 0, 0.668, 0.38); b('neck2', 'neck1', 0, 0.686, 0.48); b('neck3', 'neck2', 0, 0.703, 0.58); b('head', 'neck3', 0, 0.72, 0.68);
b('jaw', 'head', 0, 0.672, 0.735); b('tongue1', 'jaw', 0, 0.655, 0.8); b('tongue2', 'tongue1', 0, 0.65, 0.86);
for (const [s, k] of [['L', 1], ['R', -1]]) {
  b('eye' + s, 'head', 0.05 * k, 0.738, 0.842); b('lidUp' + s, 'head', 0.05 * k, 0.738, 0.842); b('lidLo' + s, 'head', 0.05 * k, 0.738, 0.842); b('brow' + s, 'head', 0.045 * k, 0.765, 0.84); b('lip' + s, 'head', 0.04 * k, 0.685, 0.92);
  b('ear' + s, 'head', 0.062 * k, 0.79, 0.705); b('earTip' + s, 'ear' + s, 0.078 * k, 0.83, 0.7);
  // fore limb
  b('scapula' + s, 'chest', 0.07 * k, 0.735, 0.29); b('humerus' + s, 'scapula' + s, 0.112 * k, 0.56, 0.41); b('radius' + s, 'humerus' + s, 0.118 * k, 0.415, 0.285); b('carpus' + s, 'radius' + s, 0.11 * k, 0.145, 0.315); b('handToe' + s, 'carpus' + s, 0.11 * k, 0.05, 0.345);
  [-0.034, -0.012, 0.012, 0.034].forEach((d, i) => { const n = 'f' + (i + 1), a = Math.abs(d) > 0.02 ? -0.01 : 0; b(n + 'a' + s, 'handToe' + s, (0.11 + d) * k, 0.047, 0.365 + a); b(n + 'b' + s, n + 'a' + s, (0.11 + d * 1.15) * k, 0.046, 0.395 + a); b(n + 'c' + s, n + 'b' + s, (0.11 + d * 1.22) * k, 0.032, 0.42 + a); });
  b('dewa' + s, 'carpus' + s, 0.082 * k, 0.11, 0.335); b('dewb' + s, 'dewa' + s, 0.078 * k, 0.095, 0.352);
  // hind limb
  b('femur' + s, 'hips', 0.092 * k, 0.61, -0.42); b('tibia' + s, 'femur' + s, 0.125 * k, 0.415, -0.3); b('tarsus' + s, 'tibia' + s, 0.108 * k, 0.225, -0.55); b('footToe' + s, 'tarsus' + s, 0.106 * k, 0.05, -0.5);
  [-0.032, -0.011, 0.011, 0.032].forEach((d, i) => { const n = 'h' + (i + 1), a = Math.abs(d) > 0.02 ? -0.01 : 0; b(n + 'a' + s, 'footToe' + s, (0.106 + d) * k, 0.045, -0.48 + a); b(n + 'b' + s, n + 'a' + s, (0.106 + d * 1.15) * k, 0.044, -0.452 + a); b(n + 'c' + s, n + 'b' + s, (0.106 + d * 1.22) * k, 0.031, -0.428 + a); });
}
{ let p = 'hips'; const Y = [0.675, 0.668, 0.65, 0.622, 0.588, 0.55, 0.512, 0.478, 0.45, 0.432, 0.425], Z = [-0.53, -0.61, -0.69, -0.767, -0.842, -0.914, -0.987, -1.06, -1.136, -1.214, -1.293]; for (let i = 0; i < 11; i++) { b('tail' + (i + 1), p, 0, Y[i], Z[i]); p = 'tail' + (i + 1); } }
/** [name, parent, x, y, z] in model space at rest. Parents always come first. Index = skin index. */
export const BONES = S; export const BONE_INDEX = Object.fromEntries(S.map((q, i) => [q[0], i]));
/** End points for the last bones: claw tips, tail tip, nose, jaw tip. */
export const TIPS = { clawF: [0, 0.014, 0.024], clawH: [0, 0.014, 0.022], tail: [0, 0.428, -1.37], nose: [0, 0.7, 0.985], jaw: [0, 0.628, 0.935] };
export const SHOULDER_HEIGHT = 0.8;
export function buildSkeleton() { const bones = {}, list = []; for (const [n, p, x, y, z] of S) { const B = new THREE.Bone(); B.name = n; const q = p ? S[BONE_INDEX[p]] : [0, 0, 0, 0, 0]; B.position.set(x - q[2], y - q[3], z - q[4]); bones[n] = B; list.push(B); if (p) bones[p].add(B); } bones.root.updateMatrixWorld(true); return { bones, list, skeleton: new THREE.Skeleton(list) }; }

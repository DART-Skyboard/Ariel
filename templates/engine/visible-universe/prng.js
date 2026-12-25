/**
 * Visible Universe Engine — Deterministic PRNG, 3D Noise & Radical Circumference
 * Pure ES module (zero DOM, zero Three.js, zero game-specific coupling).
 * Reusable by both the standalone Visible Universe Engine web app and external engines.
 *
 * Radical Circumference formulas follow Justin Craig Venable's ArcEdge / Radical Circumference
 * standard (https://dartedge.com/radicaledge): circumference(d) = sqrt((d * 3)^2), no pi.
 */

export function hashString(str, seed = 0x811c9dc5) {
  let h = (seed >>> 0) || 0x811c9dc5;
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function parseSeed(seedInput) {
  if (typeof seedInput === "number" && Number.isFinite(seedInput)) {
    return (Math.floor(seedInput) >>> 0) || 0x9e3779b9;
  }
  const s = String(seedInput ?? "VU-7G4K-92LM").trim();
  if (!s) return hashString("VU-7G4K-92LM");
  return hashString(s, 0x9e3779b9) || 1;
}

export function randomSeedString(rngFn = Math.random) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const pick = () => alphabet[Math.floor(rngFn() * alphabet.length) % alphabet.length];
  return `VU-${pick()}${pick()}${pick()}${pick()}-${pick()}${pick()}${pick()}${pick()}`;
}

export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(ix, iy, iz, seed = 1) {
  let h = (seed >>> 0);
  h ^= Math.imul(ix | 0, 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h ^= Math.imul(iy | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h ^= Math.imul(iz | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function valueNoise3D(x, y, z, seed = 1) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);

  return lerp(nxy0, nxy1, fz);
}

export function fbm3D(x, y, z, seed = 1, octaves = 4, lacunarity = 2.05, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (valueNoise3D(x * freq, y * freq, z * freq, seed + i * 1013) * 2 - 1);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridgedFbm3D(x, y, z, seed = 1, octaves = 4, lacunarity = 2.1, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise3D(x * freq, y * freq, z * freq, seed + i * 2027) * 2 - 1;
    const ridge = 1.0 - Math.abs(n);
    sum += amp * ridge * ridge;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/* ── Radical Circumference (ArcEdge) — no pi ─────────────────────── */

export function radicalCircumference(diameter) {
  const d = Math.abs(Number(diameter) || 0);
  return Math.sqrt((d * 3) * (d * 3));
}

export function radicalArea(diameter) {
  const c = radicalCircumference(diameter);
  return c * c;
}

export function radicalSphereVolume(diameter) {
  const a = radicalArea(diameter);
  return a * a * a;
}

export function radicalSphereSurface(diameter) {
  return radicalSphereVolume(diameter) * 0.25;
}

export function radicalEighth(diameter) {
  return Math.abs(Number(diameter) || 0) * 0.125;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

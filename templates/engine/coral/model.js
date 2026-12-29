// Ported & adapted from https://github.com/dartsolarpunk/coral (src/panther/model.js) for Tessera Rig Viewer.
// Loads baked skinned meshes (assets/panther.bin) + UV-mapped coat (assets/panther-color.webp) with
// WebGPU + WebGL2 dual-compatible PBR materials (no WebGL-only GLSL dependency required for WebGPURenderer).
import * as THREE from 'three';
import { buildSkeleton, BONES } from './skeleton.js';

function parsePantherBin(buf) {
  if (ArrayBuffer.isView(buf)) buf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x544e4150) throw new Error('panther.bin: bad header');
  const jl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)));
  const base = 8 + jl;
  const out = { eye: head.eye };
  if (head.bones.length !== BONES.length || head.bones.some((n, i) => n !== BONES[i][0])) {
    console.warn('panther.bin bone table mismatch');
  }
  for (const m of head.meshes) {
    const g = new THREE.BufferGeometry();
    const n = m.nv;
    const q = new Uint16Array(buf, base + m.pos, n * 3);
    const P = new Float32Array(n * 3);
    const o = new Int16Array(buf, base + m.nor, n * 2);
    const N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) P[i * 3 + k] = m.lo[k] + (q[i * 3 + k] / 65535) * (m.hi[k] - m.lo[k]);
      let x = o[i * 2] / 32767, y = o[i * 2 + 1] / 32767;
      const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
      x += x >= 0 ? -t : t;
      y += y >= 0 ? -t : t;
      const l = 1 / Math.hypot(x, y, z);
      N[i * 3] = x * l; N[i * 3 + 1] = y * l; N[i * 3 + 2] = z * l;
    }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));

    // WebGPU-native skinIndex (Uint8x4) and skinWeight (Float32x4)
    const siRaw = new Uint8Array(buf, base + m.si, n * 4);
    const siCopy = new Uint8Array(siRaw);
    const swRaw = new Uint8Array(buf, base + m.sw, n * 4);
    const swF32 = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) swF32[i] = swRaw[i] / 255;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(siCopy, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(swF32, 4));

    if (m.uv !== undefined) {
      const uvRaw = new Uint16Array(buf, base + m.uv, n * 2);
      const uvF32 = new Float32Array(n * 2);
      for (let i = 0; i < n * 2; i++) uvF32[i] = uvRaw[i] / 65535;
      g.setAttribute('uv', new THREE.BufferAttribute(uvF32, 2));
    }

    // Bake AO into vertex colors for coat meshes (works identically on WebGPU & WebGL2)
    if (m.col !== undefined) {
      const c = new Uint8Array(buf, base + m.col, n * 3);
      const C = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) C[i] = Math.pow(c[i] / 255, 2.2);
      g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    } else if (m.ao !== undefined) {
      const aoRaw = new Uint8Array(buf, base + m.ao, n);
      const C = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = 0.72 + 0.28 * (aoRaw[i] / 255);
        C[i * 3] = a; C[i * 3 + 1] = a; C[i * 3 + 2] = a;
      }
      g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    }

    const idxCopy = new Uint16Array(new Uint16Array(buf, base + m.idx, m.ni));
    g.setIndex(new THREE.BufferAttribute(idxCopy, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.45, -0.15), 1.9);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.8, -1.8), new THREE.Vector3(1.2, 1.7, 1.6));
    out[m.name] = g;
  }
  return out;
}

async function loadCoatTexture(buf, renderer) {
  const bmp = await createImageBitmap(new Blob([buf], { type: 'image/webp' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  const maxAniso = renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy
    ? renderer.capabilities.getMaxAnisotropy() : 4;
  t.anisotropy = Math.min(8, maxAniso);
  t.needsUpdate = true;
  return t;
}

/** Deterministic PRNG matching dartsolarpunk/coral seed style */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiling short-fur normal map (hair flow along +u), ported from dartsolarpunk/coral. */
function furNormal(rand, S = 256) {
  const h = new Float32Array(S * S);
  for (let i = 0; i < 7600; i++) {
    const x0 = rand() * S, y0 = rand() * S, L = 22 + rand() * 34;
    const a = (rand() - 0.5) * 0.22, c = (rand() - 0.5) * 0.012, v = 0.35 + rand() * 0.65;
    for (let s = 0; s < L; s++) {
      const x = (x0 + s) & (S - 1), yy = y0 + a * s + c * s * s;
      const y = Math.floor(yy), f = yy - y;
      const u = (s + 1) / (L + 1);
      // Smooth bell taper 4*u*(1-u) without requiring pi
      const e = v * Math.pow(4 * u * (1 - u), 0.7);
      const p = ((y & (S - 1)) * S + x);
      const q = (((y + 1) & (S - 1)) * S + x);
      h[p] = Math.max(h[p], e * (1 - f));
      h[q] = Math.max(h[q], e * f);
    }
  }
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const g = (X, Y) => h[((Y & (S - 1)) * S) + (X & (S - 1))];
      const dx = (g(x - 1, y) - g(x + 1, y)) * 0.9;
      const dy = (g(x, y - 1) - g(x, y + 1)) * 0.9;
      const l = 1 / Math.hypot(dx, dy, 1);
      const o = (y * S + x) * 4;
      d[o] = (dx * l * 0.5 + 0.5) * 255;
      d[o + 1] = (dy * l * 0.5 + 0.5) * 255;
      d[o + 2] = (l * 0.5 + 0.5) * 255;
      d[o + 3] = h[y * S + x] * 255;
    }
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Procedural feline golden-amber iris + vertical slit pupil texture matching dartsolarpunk/coral's eye shader. */
function makeIrisTexture(S = 256) {
  const d = new Uint8Array(S * S * 4);
  const hash = (x, y) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };
  const noise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
    return (a + (b - a) * ux) * (1 - uy) + (c + (e - c) * ux) * uy;
  };
  const sstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const uPupil = 0.28;
  const iris1 = [1.0, 0.56, 0.05];
  const iris2 = [0.72, 0.86, 0.10];

  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const v = (py + 0.5) / S;
      const ex = (u * 2 - 1) * 2.62;
      const ey = (v * 2 - 1) * 2.62;
      const r = Math.hypot(ex, ey);
      const a = Math.atan2(ey, ex);
      const pex = ex / mix(0.42, 1.05, uPupil);
      const pr = Math.hypot(pex, ey) / mix(0.42, 0.74, uPupil);
      const pup = sstep(0.92, 1.04, pr);
      let fib = noise(a * 14, r * 3) * 0.55 + noise(a * 37, r * 5 + 9) * 0.45;
      fib = 0.55 + 0.75 * fib;
      const rt = sstep(0.25, 1.0, r);
      const m = sstep(0.30, 0.72, r + 0.12 * fib);
      const shade = fib * mix(1.25, 0.55, rt * rt) * (0.65 + 0.6 * sstep(-0.8, 0.7, -ey));
      const limb = sstep(0.84, 1.0, r);
      const scl = sstep(1.02, 1.16, r);
      const o = (py * S + px) * 4;
      for (let k = 0; k < 3; k++) {
        let col = mix(iris2[k], iris1[k], m) * shade;
        col = mix(0.004, col, pup);
        col = mix(col, k === 2 ? 0.010 : 0.006, limb);
        col = mix(col, k === 0 ? 0.10 : k === 1 ? 0.09 : 0.085, scl);
        d[o + k] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, col), 1 / 2.2) * 255)));
      }
      d[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(d, S, S);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function createPantherModel({ renderer, assetBase } = {}) {
  const base = assetBase || new URL('./assets/', import.meta.url).href;
  const fetchArr = async (name) => {
    const r = await fetch(base + name, { cache: 'no-cache' });
    if (!r.ok) throw new Error('Coral asset ' + name + ' HTTP ' + r.status);
    return r.arrayBuffer();
  };
  const [bin, webp] = await Promise.all([fetchArr('panther.bin'), fetchArr('panther-color.webp')]);
  const G = parsePantherBin(bin);
  const map = await loadCoatTexture(webp, renderer);
  const { bones, list, skeleton } = buildSkeleton();
  const fur = furNormal(mulberry32(77));
  fur.repeat.set(22, 22);
  const irisTex = makeIrisTexture(256);

  // Coat material: pure MeshPhysicalMaterial (WebGPU + WebGL2 compatible)
  const material = new THREE.MeshPhysicalMaterial({
    side: THREE.DoubleSide,
    map,
    vertexColors: true,
    normalMap: fur,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.58,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0.10, 0.46, 0.90),
    clearcoat: 0.16,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.95,
  });

  // Teeth, claws, tongue, eyelids
  const hard = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
    side: THREE.DoubleSide,
  });

  // Eyes: high-res feline amber iris + slit pupil + glossy cornea clearcoat
  const eye = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: irisTex,
    emissiveIntensity: 0.16,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.3,
  });

  // Whiskers
  const wmat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
    emissive: new THREE.Color(0x9fd8ff),
    emissiveIntensity: 0.12,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });

  const group = new THREE.Group();
  group.name = 'coral-panther';
  group.add(bones.root);

  const meshes = {};
  const mk = (name, geo, mat, castShadow, receiveShadow) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = 'panther-' + name;
    m.bind(skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    group.add(m);
    meshes[name] = m;
    return m;
  };

  mk('body', G.lod0, material, true, true);
  mk('parts', G.parts, hard, true, true);
  mk('eyes', G.eyes, eye, false, false);
  mk('whiskers', G.whiskers, wmat, false, false);

  let lod = 0;
  const LODS = [G.lod0, G.lod1, G.lod2];
  const setLOD = (i) => {
    i = Math.max(0, Math.min(2, i | 0));
    if (i === lod) return;
    lod = i;
    meshes.body.geometry = LODS[i];
    meshes.whiskers.visible = i === 0;
    meshes.parts.visible = i < 2;
  };

  return {
    group,
    bones,
    boneList: list,
    skeleton,
    meshes,
    material,
    eyeMaterial: eye,
    textures: [map, fur, irisTex],
    geometries: G,
    setLOD,
    get lod() { return lod; },
    LID_CLOSE: { up: 0.72, lo: -0.36 },
  };
}

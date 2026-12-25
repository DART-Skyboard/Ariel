/**
 * Visible Universe Engine — 360° Spherical Planet Cube-Sphere Quadtree LOD Engine
 * Pure ES module (zero DOM, zero Three.js, zero game-specific coupling).
 *
 * Open Terrain & Spherical LOD References:
 *  - Analytical Cube-to-Sphere Mapping (uniform cell area, zero pole pinching):
 *      Philip Nowell (2015), "Mapping a Cube to a Sphere" (mathproofs.blogspot.com).
 *  - Camera-Centered Quadtree Terrain LOD & Crack-Free Edge Skirts:
 *      Thatcher Ulrich (2002), "Rendering Massive Terrains using Chunked Level of Detail", SIGGRAPH.
 *      Filip Strugar (2009), "CDLOD: Continuous Distance-Dependent Level of Detail for Rendering Heightmaps".
 *  - Circumference metrics use Justin Craig Venable's Radical Circumference (ArcEdge, no pi).
 */

import { clamp, radicalCircumference } from "./prng.js";

/* ── 6 Cube Face Basis Vectors (right, up, forward) ───────────────── */
export const CUBE_FACES = Object.freeze([
  { id: 0, name: "+X", right: [ 0,  0, -1], up: [0, 1,  0], normal: [ 1,  0,  0] },
  { id: 1, name: "-X", right: [ 0,  0,  1], up: [0, 1,  0], normal: [-1,  0,  0] },
  { id: 2, name: "+Y", right: [ 1,  0,  0], up: [0, 0, -1], normal: [ 0,  1,  0] },
  { id: 3, name: "-Y", right: [ 1,  0,  0], up: [0, 0,  1], normal: [ 0, -1,  0] },
  { id: 4, name: "+Z", right: [ 1,  0,  0], up: [0, 1,  0], normal: [ 0,  0,  1] },
  { id: 5, name: "-Z", right: [-1,  0,  0], up: [0, 1,  0], normal: [ 0,  0, -1] }
]);

/**
 * Maps a cube face coordinate (u, v) in [-1, 1] x [-1, 1] onto the unit sphere
 * using Nowell's analytical spherified-cube projection (zero pole/seam artifacts).
 */
export function cubeFaceToUnitSphere(faceIdx, u, v) {
  const f = CUBE_FACES[faceIdx] || CUBE_FACES[0];
  const cx = f.normal[0] + f.right[0] * u + f.up[0] * v;
  const cy = f.normal[1] + f.right[1] * u + f.up[1] * v;
  const cz = f.normal[2] + f.right[2] * u + f.up[2] * v;

  const x2 = cx * cx;
  const y2 = cy * cy;
  const z2 = cz * cz;
  const sx = cx * Math.sqrt(Math.max(0, 1.0 - y2 * 0.5 - z2 * 0.5 + (y2 * z2) / 3.0));
  const sy = cy * Math.sqrt(Math.max(0, 1.0 - z2 * 0.5 - x2 * 0.5 + (z2 * x2) / 3.0));
  const sz = cz * Math.sqrt(Math.max(0, 1.0 - x2 * 0.5 - y2 * 0.5 + (x2 * y2) / 3.0));
  const len = Math.hypot(sx, sy, sz) || 1.0;
  return [sx / len, sy / len, sz / len];
}

/**
 * Computes playable spherical radius in meters for a planet or moon so 6'1" (1.854 m)
 * walking has an authentic curved horizon and seamless ascent into space.
 */
export function computePlayableSphereRadiusM(radiusKm, isMoon = false) {
  const rKm = Math.max(120, Number(radiusKm) || (isMoon ? 900 : 6371));
  if (isMoon) return Math.round(clamp(rKm * 0.24, 240, 560));
  return Math.round(clamp(rKm * 0.24, 920, 2400));
}

/**
 * Computes exact spherical surface radius in meters along a unit normal direction
 * using the world's 3D unit-sphere terrainHeight(nx, ny, nz, spacing).
 */
export function samplePlanetSurfaceRadius(world, unitDir, planetRadiusM, spacing = 0.015) {
  const len = Math.hypot(unitDir[0], unitDir[1], unitDir[2]) || 1.0;
  const nx = unitDir[0] / len;
  const ny = unitDir[1] / len;
  const nz = unitDir[2] / len;
  const hNorm = typeof world?.terrainHeight === "function"
    ? world.terrainHeight(nx, ny, nz, spacing)
    : 0.0;
  // Relief amplitude scales cleanly (~3.6% of sphere radius, clamped to crisp playable mountains)
  const reliefScale = planetRadiusM * 0.42;
  const rawR = planetRadiusM + hNorm * reliefScale;
  const seaR = world?.water?.hasOcean
    ? planetRadiusM + (Number(world.water.seaLevelNorm) || 0) * reliefScale
    : -1;
  return {
    terrainRadiusM: rawR,
    seaRadiusM: seaR,
    surfaceRadiusM: Math.max(rawR, seaR),
    heightNorm: hNorm,
    reliefScale
  };
}

function hexToRgb01(hex) {
  const h = String(hex || "#808080").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function shadeTerrainColor(rgb, slope, hNorm, world, micro) {
  // Slope + altitude contrast: steep faces expose darker rock/cliff strata, ridges catch light,
  // valley floors collect slightly darker soil; high-frequency grain breaks up flat color bands.
  const cliff = [rgb[0] * 0.42 + 0.04, rgb[1] * 0.40 + 0.04, rgb[2] * 0.38 + 0.04];
  const steep = clamp((slope - 0.02) / 0.22, 0, 1);
  const steepS = steep * steep * (3 - 2 * steep);
  let r = rgb[0] + (cliff[0] - rgb[0]) * steepS;
  let g = rgb[1] + (cliff[1] - rgb[1]) * steepS;
  let b = rgb[2] + (cliff[2] - rgb[2]) * steepS;
  const alt = clamp((hNorm + 0.01) / 0.06, 0, 1);
  const ridgeLight = 1.0 + (alt - 0.45) * 0.52 * (1 - steepS * 0.6);
  const grain = 1.0 + micro * 0.24;
  const k = ridgeLight * grain;
  return [clamp(r * k, 0, 1), clamp(g * k, 0, 1), clamp(b * k, 0, 1)];
}

function biomeColorForHeight(world, hNorm, ny) {
  const pal = world?.palette || {};
  const seaLevel = world?.water?.hasOcean ? (Number(world.water.seaLevelNorm) || 0) : -1.0;
  if (world?.water?.hasOcean && hNorm < seaLevel - 0.008) return hexToRgb01(pal.deepSea || "#0a2a4a");
  if (world?.water?.hasOcean && hNorm < seaLevel + 0.003) return hexToRgb01(pal.shallowSea || "#167a8a");
  if (world?.water?.hasOcean && hNorm < seaLevel + 0.011) return hexToRgb01(pal.sand || "#c7b28a");
  if (Math.abs(ny) > 0.84 && world?.worldStyle !== "volcanic") return hexToRgb01(pal.peak || "#dce4ea");
  if (hNorm < 0.024) return hexToRgb01(pal.lowland || "#2d6a42");
  if (hNorm < 0.050) return hexToRgb01(pal.highland || "#4e5d44");
  return hexToRgb01(pal.peak || "#dce4ea");
}

/* ── Camera-Centered Quadtree LOD Evaluation ──────────────────────── */

/**
 * Evaluates the 6 cube-sphere quadtrees around `cameraLocalPos` (camera position
 * relative to the planet center in meters) and returns the active leaf patch descriptors.
 * Highest subdivision depth concentrates directly under/around the camera and steps
 * smoothly down toward the horizon and far side of the globe.
 */
export function selectSphereQuadtreeLeaves(world, planetRadiusM, cameraLocalPos, options = {}) {
  const maxLevel = clamp(Math.floor(options.maxLevel ?? 6), 1, 8);
  const minLevel = clamp(Math.floor(options.minLevel ?? 1), 0, maxLevel);
  const splitFactor = clamp(Number(options.splitFactor) || 2.15, 1.2, 4.0);
  const maxLeaves = Math.max(24, Math.floor(options.maxLeaves ?? 120));

  const cx = Number(cameraLocalPos?.[0]) || 0;
  const cy = Number(cameraLocalPos?.[1]) || planetRadiusM;
  const cz = Number(cameraLocalPos?.[2]) || 0;

  const leaves = [];

  function visit(face, level, ix, iy) {
    const span = 2.0 / (1 << level);
    const uMin = -1.0 + ix * span;
    const vMin = -1.0 + iy * span;
    const uMid = uMin + span * 0.5;
    const vMid = vMin + span * 0.5;

    const unitMid = cubeFaceToUnitSphere(face, uMid, vMid);
    const sample = samplePlanetSurfaceRadius(world, unitMid, planetRadiusM, 0.08 / (1 << Math.min(level, 4)));
    const rMid = sample.terrainRadiusM;
    const px = unitMid[0] * rMid;
    const py = unitMid[1] * rMid;
    const pz = unitMid[2] * rMid;

    const dist = Math.hypot(cx - px, cy - py, cz - pz);
    // Approximate arc width of this patch on the sphere using Radical Circumference (no pi)
    const faceCircumference = radicalCircumference(planetRadiusM * 2) * 0.25;
    const patchArcSize = faceCircumference / (1 << level);

    const shouldSplit = level < maxLevel && leaves.length < maxLeaves && (
      level < minLevel || dist < patchArcSize * splitFactor
    );

    if (shouldSplit) {
      const nextL = level + 1;
      const bx = ix * 2;
      const by = iy * 2;
      visit(face, nextL, bx,     by);
      visit(face, nextL, bx + 1, by);
      visit(face, nextL, bx,     by + 1);
      visit(face, nextL, bx + 1, by + 1);
    } else {
      leaves.push({
        key: `${face}:${level}:${ix}:${iy}`,
        face,
        level,
        ix,
        iy,
        uMin,
        vMin,
        span,
        patchArcSize,
        distanceM: dist,
        centerUnit: unitMid,
        centerOffset: [px, py, pz]
      });
    }
  }

  for (let face = 0; face < 6; face++) {
    visit(face, 0, 0, 0);
  }

  return leaves;
}

/* ── Crack-Free Quadtree Patch Geometry Builder (with Edge Skirts) ── */

/**
 * Builds a camera-precision-safe local vertex buffer (positions relative to patch.centerOffset)
 * with 4 radial inward edge skirts to completely eliminate T-junction cracks between LOD levels.
 */
export function buildSpherePatchMeshData(world, planetRadiusM, patch, gridRes = 12) {
  const N = clamp(Math.floor(gridRes) || 12, 4, 32);
  const stride = N + 1;
  const surfaceVertCount = stride * stride;
  // 4 skirt strips along the 4 borders (each has `stride` skirt vertices)
  const skirtVertCount = stride * 4;
  const totalVerts = surfaceVertCount + skirtVertCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  const [ox, oy, oz] = patch.centerOffset;
  const spacing = clamp(0.16 / (1 << Math.min(patch.level, 6)), 0.004, 0.16);
  const skirtDropM = clamp(patch.patchArcSize * 0.09, 1.4, planetRadiusM * 0.045);
  const reliefScale = planetRadiusM * 0.42;
  const hNorms = new Float32Array(surfaceVertCount);
  const units = new Float32Array(surfaceVertCount * 3);
  // Finite-difference step (~0.9 vertex spacing) on the actual displaced surface
  const stepM = Math.max(0.35, (patch.patchArcSize / N) * 0.9);
  const eps = stepM / Math.max(1, planetRadiusM);

  // 1. Populate surface grid vertices (local to patch.centerOffset for jitter-free Float32 precision)
  for (let j = 0; j <= N; j++) {
    const v = patch.vMin + (j / N) * patch.span;
    for (let i = 0; i <= N; i++) {
      const u = patch.uMin + (i / N) * patch.span;
      const unit = cubeFaceToUnitSphere(patch.face, u, v);
      const s = samplePlanetSurfaceRadius(world, unit, planetRadiusM, spacing);
      const r = s.terrainRadiusM;
      const idx = (j * stride + i) * 3;
      positions[idx]     = unit[0] * r - ox;
      positions[idx + 1] = unit[1] * r - oy;
      positions[idx + 2] = unit[2] * r - oz;
      normals[idx]     = unit[0];
      normals[idx + 1] = unit[1];
      normals[idx + 2] = unit[2];
      const vi = j * stride + i;
      hNorms[vi] = s.heightNorm;
      units[vi * 3] = unit[0]; units[vi * 3 + 1] = unit[1]; units[vi * 3 + 2] = unit[2];
      const rgb = biomeColorForHeight(world, s.heightNorm, unit[1]);
      colors[idx]     = rgb[0];
      colors[idx + 1] = rgb[1];
      colors[idx + 2] = rgb[2];
    }
  }

  // 2. Populate 4 inward radial skirt borders (top j=0, bottom j=N, left i=0, right i=N)
  let sv = surfaceVertCount;
  function pushSkirtFrom(surfIdx) {
    const si = surfIdx * 3;
    const di = sv * 3;
    const nx = normals[si], ny = normals[si + 1], nz = normals[si + 2];
    positions[di]     = positions[si]     - nx * skirtDropM;
    positions[di + 1] = positions[si + 1] - ny * skirtDropM;
    positions[di + 2] = positions[si + 2] - nz * skirtDropM;
    normals[di]     = nx;
    normals[di + 1] = ny;
    normals[di + 2] = nz;
    colors[di]     = colors[si]     * 0.88;
    colors[di + 1] = colors[si + 1] * 0.88;
    colors[di + 2] = colors[si + 2] * 0.88;
    return sv++;
  }

  const topSkirt = new Array(stride);
  const botSkirt = new Array(stride);
  const leftSkirt = new Array(stride);
  const rightSkirt = new Array(stride);
  for (let i = 0; i <= N; i++) topSkirt[i] = pushSkirtFrom(i);
  for (let i = 0; i <= N; i++) botSkirt[i] = pushSkirtFrom(N * stride + i);
  for (let j = 0; j <= N; j++) leftSkirt[j] = pushSkirtFrom(j * stride);
  for (let j = 0; j <= N; j++) rightSkirt[j] = pushSkirtFrom(j * stride + N);

  // 3. Build surface + skirt triangle indices (outward CCW winding)
  const surfaceTris = N * N * 2;
  const skirtTris = N * 4 * 2;
  const indices = new Uint16Array((surfaceTris + skirtTris) * 3);
  let p = 0;

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = (j + 1) * stride + i;
      const d = c + 1;
      indices[p++] = a; indices[p++] = b; indices[p++] = c;
      indices[p++] = b; indices[p++] = d; indices[p++] = c;
    }
  }

  // Top edge skirt (j=0)
  for (let i = 0; i < N; i++) {
    const a = i, b = i + 1, sa = topSkirt[i], sb = topSkirt[i + 1];
    indices[p++] = a; indices[p++] = sa; indices[p++] = b;
    indices[p++] = b; indices[p++] = sa; indices[p++] = sb;
  }
  // Bottom edge skirt (j=N)
  for (let i = 0; i < N; i++) {
    const a = N * stride + i, b = a + 1, sa = botSkirt[i], sb = botSkirt[i + 1];
    indices[p++] = a; indices[p++] = b; indices[p++] = sa;
    indices[p++] = b; indices[p++] = sb; indices[p++] = sa;
  }
  // Left edge skirt (i=0)
  for (let j = 0; j < N; j++) {
    const a = j * stride, b = (j + 1) * stride, sa = leftSkirt[j], sb = leftSkirt[j + 1];
    indices[p++] = a; indices[p++] = b; indices[p++] = sa;
    indices[p++] = b; indices[p++] = sb; indices[p++] = sa;
  }
  // Right edge skirt (i=N)
  for (let j = 0; j < N; j++) {
    const a = j * stride + N, b = (j + 1) * stride + N, sa = rightSkirt[j], sb = rightSkirt[j + 1];
    indices[p++] = a; indices[p++] = sa; indices[p++] = b;
    indices[p++] = b; indices[p++] = sa; indices[p++] = sb;
  }

  // 4a. Sharp surface normals from central finite differences of the actual displaced surface
  //     (captures micro-relief that the patch triangulation may undersample, seam-consistent across patches).
  const fdN = new Float32Array(surfaceVertCount * 3);
  for (let v = 0; v < surfaceVertCount; v++) {
    const ux = units[v * 3], uy = units[v * 3 + 1], uz = units[v * 3 + 2];
    // Build tangent basis
    let ax = 0, ay = 1, az = 0;
    if (Math.abs(uy) > 0.9) { ax = 1; ay = 0; }
    let t1x = ay * uz - az * uy, t1y = az * ux - ax * uz, t1z = ax * uy - ay * ux;
    let l1 = Math.hypot(t1x, t1y, t1z) || 1; t1x /= l1; t1y /= l1; t1z /= l1;
    const t2x = uy * t1z - uz * t1y, t2y = uz * t1x - ux * t1z, t2z = ux * t1y - uy * t1x;
    const rAt = (dx, dy, dz) => {
      const px = ux + dx, py = uy + dy, pz = uz + dz;
      const pl = Math.hypot(px, py, pz) || 1;
      const d = [px / pl, py / pl, pz / pl];
      const rr = samplePlanetSurfaceRadius(world, d, planetRadiusM, spacing).terrainRadiusM;
      return [d[0] * rr, d[1] * rr, d[2] * rr];
    };
    const pa = rAt(t1x * eps, t1y * eps, t1z * eps);
    const pb = rAt(-t1x * eps, -t1y * eps, -t1z * eps);
    const pc = rAt(t2x * eps, t2y * eps, t2z * eps);
    const pd = rAt(-t2x * eps, -t2y * eps, -t2z * eps);
    const e1x = pa[0] - pb[0], e1y = pa[1] - pb[1], e1z = pa[2] - pb[2];
    const e2x = pc[0] - pd[0], e2y = pc[1] - pd[1], e2z = pc[2] - pd[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    if (nx * ux + ny * uy + nz * uz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const nl = Math.hypot(nx, ny, nz) || 1;
    fdN[v * 3] = nx / nl; fdN[v * 3 + 1] = ny / nl; fdN[v * 3 + 2] = nz / nl;
  }

  // 4. Compute smooth analytical terrain normals across surface vertices
  const accN = new Float32Array(totalVerts * 3);
  for (let t = 0; t < surfaceTris * 3; t += 3) {
    const ia = indices[t] * 3, ib = indices[t + 1] * 3, ic = indices[t + 2] * 3;
    const e1x = positions[ib] - positions[ia], e1y = positions[ib + 1] - positions[ia + 1], e1z = positions[ib + 2] - positions[ia + 2];
    const e2x = positions[ic] - positions[ia], e2y = positions[ic + 1] - positions[ia + 1], e2z = positions[ic + 2] - positions[ia + 2];
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    accN[ia] += fnx; accN[ia + 1] += fny; accN[ia + 2] += fnz;
    accN[ib] += fnx; accN[ib + 1] += fny; accN[ib + 2] += fnz;
    accN[ic] += fnx; accN[ic + 1] += fny; accN[ic + 2] += fnz;
  }
  for (let v = 0; v < surfaceVertCount; v++) {
    const k = v * 3;
    const l = Math.hypot(accN[k], accN[k + 1], accN[k + 2]);
    let gx = fdN[k], gy = fdN[k + 1], gz = fdN[k + 2];
    if (l > 1e-8) {
      // Blend geometric patch normal with finite-difference normal (favor FD for crisp micro-relief)
      gx = gx * 0.72 + (accN[k] / l) * 0.28;
      gy = gy * 0.72 + (accN[k + 1] / l) * 0.28;
      gz = gz * 0.72 + (accN[k + 2] / l) * 0.28;
    }
    const gl = Math.hypot(gx, gy, gz) || 1;
    normals[k] = gx / gl; normals[k + 1] = gy / gl; normals[k + 2] = gz / gl;
    // Slope + altitude + grain vertex color contrast
    const ux = units[v * 3], uy = units[v * 3 + 1], uz = units[v * 3 + 2];
    const ndotu = clamp(normals[k] * ux + normals[k + 1] * uy + normals[k + 2] * uz, -1, 1);
    const slope = 1 - ndotu;
    const micro = Math.sin((ux * 731.7 + uy * 419.3 + uz * 557.1) * 1.0) * Math.sin(ux * 1291.1 - uz * 877.9 + uy * 353.3);
    const shaded = shadeTerrainColor([colors[k], colors[k + 1], colors[k + 2]], slope, hNorms[v], world, micro);
    colors[k] = shaded[0]; colors[k + 1] = shaded[1]; colors[k + 2] = shaded[2];
  }
  // Skirts inherit shaded border colors (slightly darker)
  let sv2 = surfaceVertCount;
  const reskirt = (surfIdx) => {
    const si = surfIdx * 3, di = sv2 * 3;
    colors[di] = colors[si] * 0.86; colors[di + 1] = colors[si + 1] * 0.86; colors[di + 2] = colors[si + 2] * 0.86;
    sv2++;
  };
  for (let i = 0; i <= N; i++) reskirt(i);
  for (let i = 0; i <= N; i++) reskirt(N * stride + i);
  for (let j = 0; j <= N; j++) reskirt(j * stride);
  for (let j = 0; j <= N; j++) reskirt(j * stride + N);

  return {
    key: patch.key,
    level: patch.level,
    centerOffset: patch.centerOffset,
    patchArcSize: patch.patchArcSize,
    positions,
    normals,
    colors,
    indices,
    vertexCount: totalVerts,
    triangleCount: surfaceTris + skirtTris
  };
}

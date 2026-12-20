/**
 * Visible Universe Engine — Standalone Web App Controller
 * Continuous 5-tier WebGL 3D viewport + Inspector + Playable Test Mode + Clean Export.
 * Imports pure shared core from ./engine/visible-universe/index.js (standalone, zero game-specific coupling).
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  SCALE_TIERS,
  createGlobalConfig,
  applyQualityPreset,
  setLodBias,
  setCellResolution,
  computeAutoLOD,
  computeAutoTessellation,
  randomSeedString,
  NameRegistry,
  generateUniverseOverview,
  generateQuadrant,
  generateGalaxy,
  generateStarSystem,
  generateWorldDetail,
  buildUniverseManifest,
  exportOpenUSD,
  buildProceduralPlanetMeshData,
  exportGLB,
  generateEngineImporters
} from "./engine/visible-universe/index.js";

/* ── Application State ────────────────────────────────────────────── */

const STORAGE_KEY = "vue_standalone_project_v1";

const state = {
  config: createGlobalConfig(),
  names: new NameRegistry(),
  activeRailTab: "explorer",
  activeTier: "overview", // overview | quadrant | galaxy | star-system | world
  overview: null,
  quadrant: null,
  galaxy: null,
  starSystem: null,
  world: null,
  selectedCell: null,
  selectedGalaxy: null,
  selectedStarSystem: null,
  selectedWorld: null,
  showGrid: true,
  showWireframe: false,
  showDust: true,
  autoRotate: false,
  simPaused: false,
  playMode: false,
  playSpeed: 1.5,
  liveLod: { level: 3, label: "3 (Medium)", detailFactor: 0.6, segments: 48 },
  activeTool: "focus"
};

/* ── DOM References ───────────────────────────────────────────────── */

const $ = (id) => document.getElementById(id);
const canvas = $("gl-canvas");
const inspectorEl = $("inspector");
const hoverTip = $("hover-tip");
const breadcrumbsEl = $("breadcrumbs");
const gizmoCanvas = $("axis-gizmo");
const gizmoCtx = gizmoCanvas.getContext("2d");

function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ── Three.js Continuous Scene Setup ──────────────────────────────── */

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070e);

const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 800);
camera.position.set(17, 13, 21);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.minDistance = 2.2;
controls.maxDistance = 85;
controls.target.set(0, 0, 0);

// Global Lighting
const ambLight = new THREE.AmbientLight(0x3a4f70, 0.55);
const hemiLight = new THREE.HemisphereLight(0x7cc4ff, 0x101828, 0.65);
const dirLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
dirLight.position.set(22, 18, 20);
scene.add(ambLight, hemiLight, dirLight);

// Persistent Deep Background Starfield
function createStarfield() {
  const count = 2200;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 120 + Math.random() * 240;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const tint = Math.random();
    col[i * 3] = tint > 0.7 ? 1.0 : 0.75;
    col[i * 3 + 1] = tint > 0.4 ? 0.85 : 0.78;
    col[i * 3 + 2] = tint < 0.7 ? 1.0 : 0.72;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.75, vertexColors: true, transparent: true, opacity: 0.65, depthWrite: false });
  return new THREE.Points(geo, mat);
}
scene.add(createStarfield());

// Procedural Soft Glow & Spiral Sprite Textures
function makeGlowTexture(innerHex, outerHex, spiral = false) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.28, outerHex);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  if (spiral) {
    ctx.save();
    ctx.translate(64, 64);
    ctx.strokeStyle = outerHex;
    ctx.lineWidth = 2.2;
    ctx.globalAlpha = 0.65;
    for (let arm = 0; arm < 2; arm++) {
      ctx.beginPath();
      for (let t = 0; t < 26; t++) {
        const a = arm * Math.PI + t * 0.24;
        const r = t * 1.9;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r * 0.62;
        if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TEX_BLUE = makeGlowTexture("#ffffff", "rgba(56,189,248,0.85)", true);
const TEX_VIOLET = makeGlowTexture("#ffffff", "rgba(168,85,247,0.85)", true);
const TEX_GOLD = makeGlowTexture("#ffffff", "rgba(251,191,36,0.88)", true);
const TEX_STAR = makeGlowTexture("#ffffff", "rgba(255,230,170,0.78)", false);
const TEX_DUST = makeGlowTexture("rgba(125,211,252,0.28)", "rgba(99,102,241,0.12)", false);

// Active Tier Scene Group + Isolated Test Mode Group
let tierGroup = new THREE.Group();
scene.add(tierGroup);
let pickables = [];
let animatedRefs = [];
let gridLinesRef = null;
let dustGroupRef = null;
let highlightMeshRef = null;
let worldPlanetMesh = null;
let worldLastSegments = 0;

// Test Mode Group (completely excluded from exports and disposed on exit)
let testModeGroup = null;
const keysPressed = new Set();

// Smooth Camera Fly-In Animation Target
let camAnim = null;
function flyCameraTo(pos, target, durationMs = 680) {
  camAnim = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...target),
    startTime: performance.now(),
    duration: durationMs
  };
}

function disposeGroup(grp) {
  grp.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
  while (grp.children.length) grp.remove(grp.children[0]);
}

/* ── Helper: Dashed Volumetric 3D Cubic Grid (LineSegments) ── */

function buildVolumetricGrid(size = 18, divisions = 4, color = 0x4b6384, opacity = 0.42) {
  const half = size * 0.5;
  const step = size / divisions;
  const verts = [];

  for (let i = 0; i <= divisions; i++) {
    const a = -half + i * step;
    for (let j = 0; j <= divisions; j++) {
      const b = -half + j * step;
      // Only outer faces + key interior lines to keep the volumetric cube crisp like the mockup
      const onOuter = i === 0 || i === divisions || j === 0 || j === divisions || (i === divisions / 2 && j === divisions / 2);
      if (!onOuter) continue;
      verts.push(-half, a, b, half, a, b);
      verts.push(a, -half, b, a, half, b);
      verts.push(a, b, -half, a, b, half);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineDashedMaterial({
    color,
    dashSize: 0.35,
    gapSize: 0.25,
    transparent: true,
    opacity
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.computeLineDistances();
  return lines;
}

function buildGlowingCellCube(cellSize, color = 0x38bdf8) {
  const group = new THREE.Group();
  const boxGeo = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
  const faceMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  group.add(new THREE.Mesh(boxGeo, faceMat));

  const edgeGeo = new THREE.EdgesGeometry(boxGeo);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.95 });
  group.add(new THREE.LineSegments(edgeGeo, edgeMat));
  return group;
}

function buildOrbitRing(radius, tilt = 0, color = 0x3b82f6, segments = 96) {
  const verts = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    verts.push(
      Math.cos(a0) * radius, Math.sin(a0) * radius * tilt, Math.sin(a0) * radius,
      Math.cos(a1) * radius, Math.sin(a1) * radius * tilt, Math.sin(a1) * radius
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28 });
  return new THREE.LineSegments(geo, mat);
}

/* ── 5-Tier Continuous Scene Builders ─────────────────────────────── */

function rebuildActiveScene(animateCam = true) {
  disposeGroup(tierGroup);
  pickables = [];
  animatedRefs = [];
  gridLinesRef = null;
  dustGroupRef = null;
  highlightMeshRef = null;
  worldPlanetMesh = null;
  worldLastSegments = 0;

  if (state.activeTier === "overview") buildOverviewScene(animateCam);
  else if (state.activeTier === "quadrant") buildQuadrantScene(animateCam);
  else if (state.activeTier === "galaxy") buildGalaxyScene(animateCam);
  else if (state.activeTier === "star-system") buildStarSystemScene(animateCam);
  else if (state.activeTier === "world") buildWorldScene(animateCam);

  updateViewportHud();
  renderInspector();
}

function buildOverviewScene(animateCam) {
  const ov = state.overview;
  const CUBE = 20;
  const HALF = CUBE * 0.5;
  const cellSpan = CUBE / ov.macroGridDivisions;

  // Volumetric Dashed Cubic Grid
  gridLinesRef = buildVolumetricGrid(CUBE, 4, 0x526b8c, 0.45);
  gridLinesRef.visible = state.showGrid;
  tierGroup.add(gridLinesRef);

  // Cosmic Web Filaments
  if (ov.filaments.length > 0) {
    const fVerts = [];
    const fCols = [];
    for (const f of ov.filaments) {
      fVerts.push(f.from[0] * HALF, f.from[1] * HALF, f.from[2] * HALF);
      fVerts.push(f.to[0] * HALF, f.to[1] * HALF, f.to[2] * HALF);
      const c = new THREE.Color().setHSL(0.64 + f.strength * 0.12, 0.72, 0.58);
      fCols.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute("position", new THREE.Float32BufferAttribute(fVerts, 3));
    fGeo.setAttribute("color", new THREE.Float32BufferAttribute(fCols, 3));
    const fMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending });
    tierGroup.add(new THREE.LineSegments(fGeo, fMat));
  }

  // Galaxy Cluster Sprites + Dense Star Cloud
  const cloudPos = [];
  const cloudCol = [];
  const spriteGroup = new THREE.Group();
  for (const cl of ov.clusters) {
    const tex = cl.hue === "blue" ? TEX_BLUE : cl.hue === "violet" ? TEX_VIOLET : TEX_GOLD;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.92 });
    const sp = new THREE.Sprite(mat);
    const sx = cl.pos[0] * HALF;
    const sy = cl.pos[1] * HALF;
    const sz = cl.pos[2] * HALF;
    sp.position.set(sx, sy, sz);
    const scale = 1.45 + cl.density * 2.2;
    sp.scale.set(scale, scale, 1);
    const cellObj = ov.cells.find((c) => c.id === cl.cellId);
    sp.userData = { pickType: "cell", entity: cellObj };
    spriteGroup.add(sp);
    pickables.push(sp);

    // Local halo stars around each cluster
    const cColor = new THREE.Color(cl.hue === "blue" ? 0x7dd3fc : cl.hue === "violet" ? 0xc084fc : 0xfcd34d);
    for (let k = 0; k < 14; k++) {
      cloudPos.push(
        sx + (Math.random() - 0.5) * 2.4,
        sy + (Math.random() - 0.5) * 2.4,
        sz + (Math.random() - 0.5) * 2.4
      );
      cloudCol.push(cColor.r, cColor.g, cColor.b);
    }
  }
  tierGroup.add(spriteGroup);

  if (cloudPos.length > 0) {
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute("position", new THREE.Float32BufferAttribute(cloudPos, 3));
    cGeo.setAttribute("color", new THREE.Float32BufferAttribute(cloudCol, 3));
    const cMat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });
    tierGroup.add(new THREE.Points(cGeo, cMat));
  }

  // Interstellar Dust Clouds
  dustGroupRef = new THREE.Group();
  dustGroupRef.visible = state.showDust && state.config.atmosphere.dustClouds;
  for (const d of ov.dustClouds) {
    const dm = new THREE.SpriteMaterial({ map: TEX_DUST, color: d.color, transparent: true, opacity: d.opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(dm);
    sp.position.set(d.pos[0] * HALF, d.pos[1] * HALF, d.pos[2] * HALF);
    const sc = d.radius * CUBE * 0.9;
    sp.scale.set(sc, sc, 1);
    dustGroupRef.add(sp);
  }
  tierGroup.add(dustGroupRef);

  // Highlighted Selected Volumetric Cell Cube (glowing cyan like mockup)
  const sel = state.selectedCell || ov.cells[0];
  highlightMeshRef = buildGlowingCellCube(cellSpan * 1.45, 0x38bdf8);
  highlightMeshRef.position.set(sel.pos[0] * HALF, sel.pos[1] * HALF, sel.pos[2] * HALF);
  tierGroup.add(highlightMeshRef);

  if (animateCam) flyCameraTo([17.5, 12.5, 21.5], [0, 0, 0]);
}

function buildQuadrantScene(animateCam) {
  const q = state.quadrant;
  const CUBE = 18;
  const HALF = CUBE * 0.5;

  gridLinesRef = buildVolumetricGrid(CUBE, 3, 0x38bdf8, 0.36);
  gridLinesRef.visible = state.showGrid;
  tierGroup.add(gridLinesRef);

  for (const g of q.galaxies) {
    const gGroup = new THREE.Group();
    gGroup.position.set(g.pos[0] * HALF, g.pos[1] * HALF, g.pos[2] * HALF);
    gGroup.rotation.set(g.tilt[0], g.tilt[1], g.tilt[2]);

    const tex = g.armColor === "#5ea8ff" ? TEX_BLUE : g.armColor === "#9b72ff" ? TEX_VIOLET : TEX_GOLD;
    const spMat = new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(spMat);
    const sc = 1.6 + g.radiusNorm * 14;
    sp.scale.set(sc, sc * 0.72, 1);
    sp.userData = { pickType: "galaxy", entity: g };
    gGroup.add(sp);
    pickables.push(sp);

    // Subtle selection ring if selected
    if (state.selectedGalaxy && state.selectedGalaxy.id === g.id) {
      const ring = buildGlowingCellCube(sc * 0.9, 0x38bdf8);
      gGroup.add(ring);
    }

    tierGroup.add(gGroup);
  }

  if (animateCam) flyCameraTo([14.5, 10.5, 16.5], [0, 0, 0]);
}

function buildGalaxyScene(animateCam) {
  const gal = state.galaxy;
  const CUBE = 18;
  const HALF = CUBE * 0.5;

  gridLinesRef = buildVolumetricGrid(CUBE, 2, 0x60a5fa, 0.28);
  gridLinesRef.visible = state.showGrid;
  tierGroup.add(gridLinesRef);

  // Volumetric Galaxy Disk Particles
  const pCount = Math.round(2800 * (state.config.lod.biasFactor || 1));
  const pos = new Float32Array(pCount * 3);
  const col = new Float32Array(pCount * 3);
  const cCore = new THREE.Color(gal.coreColor);
  const cArm = new THREE.Color(gal.armColor);
  const arms = Math.max(2, gal.arms || 4);

  for (let i = 0; i < pCount; i++) {
    const r = Math.pow(Math.random(), 0.75) * (HALF * 0.92);
    const arm = i % arms;
    const angle = (arm / arms) * Math.PI * 2 + r * 0.62 + (Math.random() - 0.5) * (0.45 + 0.65 / (r + 0.8));
    const y = (Math.random() - 0.5) * (1.4 * Math.exp(-r * 0.22));
    pos[i * 3] = Math.cos(angle) * r;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = Math.sin(angle) * r;
    const t = Math.min(1, r / (HALF * 0.85));
    const c = cCore.clone().lerp(cArm, t);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const pMat = new THREE.PointsMaterial({ size: 0.14, vertexColors: true, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false });
  const disk = new THREE.Points(pGeo, pMat);
  tierGroup.add(disk);
  animatedRefs.push({ obj: disk, type: "spinY", speed: 0.03 });

  // Interstellar Nebulae / Dust Clouds
  dustGroupRef = new THREE.Group();
  dustGroupRef.visible = state.showDust && state.config.atmosphere.interstellarNebulae;
  for (const n of gal.nebulae) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_DUST, color: n.color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.position.set(n.pos[0] * HALF, n.pos[1] * HALF, n.pos[2] * HALF);
    const sc = n.radius * CUBE * 0.7;
    sp.scale.set(sc, sc, 1);
    dustGroupRef.add(sp);
  }
  tierGroup.add(dustGroupRef);

  // Selectable Visible Star Systems
  for (const s of gal.starSystems) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_STAR, color: s.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.position.set(s.pos[0] * HALF, s.pos[1] * HALF, s.pos[2] * HALF);
    const sc = 0.62 + (s.radiusSolar > 2 ? 0.35 : 0.12);
    sp.scale.set(sc, sc, 1);
    sp.userData = { pickType: "star-system", entity: s };
    tierGroup.add(sp);
    pickables.push(sp);
  }

  if (animateCam) flyCameraTo([11.5, 9.2, 13.5], [0, 0, 0]);
}

function buildStarSystemScene(animateCam) {
  const sys = state.starSystem;

  // Central Star + Corona
  const starRadius = Math.min(2.2, 0.95 + sys.star.radiusSolar * 0.18);
  const starGeo = new THREE.SphereGeometry(starRadius, 36, 24);
  const starMat = new THREE.MeshBasicMaterial({ color: sys.star.color });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  tierGroup.add(starMesh);

  const corona = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX_STAR, color: sys.star.coronaColor, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  corona.scale.set(starRadius * 5.2, starRadius * 5.2, 1);
  tierGroup.add(corona);

  const starLight = new THREE.PointLight(sys.star.color, 3.2, 120, 0.6);
  tierGroup.add(starLight);

  // Orbiting Planets + Moons
  const styleColors = { lush: 0x3b9e6c, mesa: 0xc87444, ice: 0x9cd8f5, crater: 0x868c96, volcanic: 0xd94e28 };
  for (const p of sys.planets) {
    const orbitR = 2.6 + p.orbitAU * 2.2;
    tierGroup.add(buildOrbitRing(orbitR, p.orbitTilt, 0x38bdf8, 96));

    const pivot = new THREE.Group();
    const pRadius = Math.max(0.28, Math.min(0.85, p.radiusKm / 11500));
    const pMesh = new THREE.Mesh(
      new THREE.SphereGeometry(pRadius, 24, 16),
      new THREE.MeshStandardMaterial({
        color: styleColors[p.worldStyle] || 0x60a5fa,
        roughness: 0.72,
        metalness: 0.08,
        wireframe: state.showWireframe
      })
    );
    pMesh.position.set(Math.cos(p.orbitPhase) * orbitR, Math.sin(p.orbitPhase) * orbitR * p.orbitTilt, Math.sin(p.orbitPhase) * orbitR);
    pMesh.userData = { pickType: "world", entity: p };
    pivot.add(pMesh);
    pickables.push(pMesh);

    if (p.hasRings) {
      const rGeo = new THREE.RingGeometry(pRadius * 1.35, pRadius * 2.15, 48);
      const rMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, side: THREE.DoubleSide, transparent: true, opacity: 0.42 });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.rotation.x = Math.PI * 0.44;
      pMesh.add(ring);
    }

    tierGroup.add(pivot);
    animatedRefs.push({
      type: "orbit",
      mesh: pMesh,
      orbitR,
      tilt: p.orbitTilt,
      phase: p.orbitPhase,
      speed: p.orbitSpeed * 0.35
    });
  }

  // Asteroid Belts
  for (const belt of sys.asteroidBelts) {
    const pos = new Float32Array(belt.count * 3);
    const inR = 2.6 + belt.innerAU * 2.2;
    const outR = 2.6 + belt.outerAU * 2.2;
    for (let i = 0; i < belt.count; i++) {
      const a = (i / belt.count) * Math.PI * 2 + Math.random() * 0.2;
      const r = inR + Math.random() * (outR - inR);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 0.45;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const bPts = new THREE.Points(bGeo, new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.14 }));
    tierGroup.add(bPts);
    animatedRefs.push({ obj: bPts, type: "spinY", speed: 0.04 });
  }

  // Comets
  for (const c of sys.comets) {
    const r = 2.6 + ((c.perihelionAU + c.aphelionAU) * 0.35) * 2.2;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_BLUE, color: 0xbae6fd, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.position.set(Math.cos(c.phase) * r, c.inclination * 2.5, Math.sin(c.phase) * r);
    sp.scale.set(0.9, 0.9, 1);
    tierGroup.add(sp);
  }

  if (animateCam) flyCameraTo([0, 12.5, 22], [0, 0, 0]);
}

function buildWorldPlanetMesh(segments) {
  const data = buildProceduralPlanetMeshData(state.world, segments);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(data.colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(data.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeVertexNormals();
  return geo;
}

function buildWorldScene(animateCam) {
  const w = state.world;
  const PLANET_SCALE = 4.5;
  const lodRes = computeAutoLOD(camera.position.length(), PLANET_SCALE, state.config);
  const tess = computeAutoTessellation(lodRes, PLANET_SCALE, state.config);
  worldLastSegments = tess.segments;

  const pGeo = buildWorldPlanetMesh(tess.segments);
  const pMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: w.worldStyle === "ice" ? 0.42 : 0.82,
    metalness: 0.06,
    wireframe: state.showWireframe
  });
  worldPlanetMesh = new THREE.Mesh(pGeo, pMat);
  worldPlanetMesh.scale.setScalar(PLANET_SCALE);
  tierGroup.add(worldPlanetMesh);
  animatedRefs.push({ obj: worldPlanetMesh, type: "spinY", speed: 0.045 });

  // Strict Sea-Level Translucent Water Shell (if hasOcean)
  if (w.water.hasOcean) {
    const seaR = PLANET_SCALE * (1.0 + w.water.seaLevelNorm + 0.002);
    const seaMesh = new THREE.Mesh(
      new THREE.SphereGeometry(seaR, 48, 32),
      new THREE.MeshPhysicalMaterial({
        color: w.water.shallowColor,
        roughness: 0.16,
        metalness: 0.08,
        transparent: true,
        opacity: 0.56,
        clearcoat: 0.8
      })
    );
    tierGroup.add(seaMesh);
  }

  // Volumetric Atmosphere Halo + Cloud Deck
  if (w.atmosphere.enabled) {
    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PLANET_SCALE * 1.13, 40, 28),
      new THREE.MeshBasicMaterial({
        color: w.atmosphere.rayleighColor,
        transparent: true,
        opacity: 0.16,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    tierGroup.add(atmoMesh);

    if (state.config.atmosphere.volumetricClouds && w.atmosphere.cloudCoverage > 0.05) {
      const cloudMesh = new THREE.Mesh(
        new THREE.SphereGeometry(PLANET_SCALE * 1.075, 36, 24),
        new THREE.MeshStandardMaterial({
          color: w.atmosphere.cloudColor,
          transparent: true,
          opacity: Math.min(0.32, w.atmosphere.cloudCoverage * 0.42),
          roughness: 0.95,
          depthWrite: false
        })
      );
      tierGroup.add(cloudMesh);
      animatedRefs.push({ obj: cloudMesh, type: "spinY", speed: 0.075 });
    }
  }

  if (animateCam) flyCameraTo([8.2, 4.2, 9.8], [0, 0, 0]);
}

/* ── Scale Transitions & Quick Travel ─────────────────────────────── */

function regenerateUniverse() {
  state.overview = generateUniverseOverview(state.config, state.names);
  const defCell = state.overview.cells.find((c) => c.id === state.overview.defaultCellId) || state.overview.cells[0];
  state.selectedCell = defCell;
  state.quadrant = generateQuadrant(defCell, state.config, state.names);
  state.selectedGalaxy = state.quadrant.galaxies[0];
  state.galaxy = generateGalaxy(state.selectedGalaxy, state.config, state.names);
  state.selectedStarSystem = state.galaxy.starSystems[0];
  state.starSystem = generateStarSystem(state.selectedStarSystem, state.config, state.names);
  state.selectedWorld = state.starSystem.planets[0];
  state.world = generateWorldDetail(state.selectedWorld, state.config, state.names);
  $("stat-seed").textContent = state.config.universe.seed.slice(0, 8);
  rebuildActiveScene(true);
}

function transitionToTier(tierId) {
  if (tierId === "quadrant" && state.selectedCell) {
    state.quadrant = generateQuadrant(state.selectedCell, state.config, state.names);
    if (!state.selectedGalaxy || state.selectedGalaxy.cellId !== state.selectedCell.id) {
      state.selectedGalaxy = state.quadrant.galaxies[0];
    }
  } else if (tierId === "galaxy" && state.selectedGalaxy) {
    state.galaxy = generateGalaxy(state.selectedGalaxy, state.config, state.names);
    if (!state.selectedStarSystem || state.selectedStarSystem.galaxyId !== state.selectedGalaxy.id) {
      state.selectedStarSystem = state.galaxy.starSystems[0];
    }
  } else if (tierId === "star-system" && state.selectedStarSystem) {
    state.starSystem = generateStarSystem(state.selectedStarSystem, state.config, state.names);
    if (!state.selectedWorld || state.selectedWorld.starSystemId !== state.selectedStarSystem.id) {
      state.selectedWorld = state.starSystem.planets[0];
    }
  } else if (tierId === "world" && state.selectedWorld) {
    state.world = generateWorldDetail(state.selectedWorld, state.config, state.names);
  }
  state.activeTier = tierId;
  rebuildActiveScene(true);
}

function stepUpTier() {
  const order = ["overview", "quadrant", "galaxy", "star-system", "world"];
  const idx = order.indexOf(state.activeTier);
  if (idx > 0) transitionToTier(order[idx - 1]);
}

function quickTravelSelected() {
  if (state.activeTier === "overview") transitionToTier("quadrant");
  else if (state.activeTier === "quadrant") transitionToTier("galaxy");
  else if (state.activeTier === "galaxy") transitionToTier("star-system");
  else if (state.activeTier === "star-system") transitionToTier("world");
  else showToast("Already at planetary surface LOD");
}

/* ── Playable Build / Test Mode (Excluded from Export) ────────────── */

function togglePlayMode(forceState = null) {
  const next = forceState !== null ? Boolean(forceState) : !state.playMode;
  state.playMode = next;
  $("btn-play").classList.toggle("play-active", next);
  $("btn-play").textContent = next ? "PLAYING (TEST)" : "PLAY MODE";
  $("play-hud").classList.toggle("visible", next);

  if (testModeGroup) {
    disposeGroup(testModeGroup);
    scene.remove(testModeGroup);
    testModeGroup = null;
  }

  if (next) {
    testModeGroup = new THREE.Group();
    testModeGroup.name = "__VUE_TEST_MODE_PROP__";
    // Sleek lightweight test spacecraft prop
    const hull = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.9, 6),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.3 })
    );
    hull.rotation.x = Math.PI * 0.5;
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.05, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e, metalness: 0.5, roughness: 0.35 })
    );
    wing.position.z = -0.1;
    const thruster = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x4ade80 })
    );
    thruster.position.z = -0.48;
    testModeGroup.add(hull, wing, thruster);
    testModeGroup.position.copy(camera.position).add(new THREE.Vector3(0, -0.8, -3.5));
    scene.add(testModeGroup);
    showToast("Playable Test Mode active — test craft is excluded from all exports");
  } else {
    showToast("Exited Playable Test Mode — test props disposed");
  }
}

/* ── HUD & Breadcrumbs ────────────────────────────────────────────── */

function updateViewportHud() {
  const tierMeta = SCALE_TIERS.find((t) => t.id === state.activeTier) || SCALE_TIERS[0];
  $("hud-kicker").textContent = `VIEW: ${tierMeta.label}`;
  $("scale-label").textContent = tierMeta.unitLabel;

  if (state.activeTier === "overview") {
    $("hud-title").textContent = "Galaxy Cluster (All)";
    $("hud-sub").textContent = "Volumetric Universe";
  } else if (state.activeTier === "quadrant") {
    $("hud-title").textContent = `Quadrant ${state.quadrant.quadrantCode}`;
    $("hud-sub").textContent = `${state.quadrant.displayCode} · ${state.quadrant.galaxies.length} Galaxies`;
  } else if (state.activeTier === "galaxy") {
    $("hud-title").textContent = state.galaxy.name;
    $("hud-sub").textContent = `${state.galaxy.type.toUpperCase()} · ${state.galaxy.diameterKly} kly · ${state.galaxy.starSystems.length} Star Systems`;
  } else if (state.activeTier === "star-system") {
    $("hud-title").textContent = `${state.starSystem.name} System`;
    $("hud-sub").textContent = `Class ${state.starSystem.star.spectralClass} (${state.starSystem.star.temperatureK} K) · ${state.starSystem.planets.length} Worlds`;
  } else {
    $("hud-title").textContent = state.world.name;
    $("hud-sub").textContent = `${state.world.worldStyle.toUpperCase()} · g=${state.world.gravityMs2} m/s² · ${state.world.atmosphere.pressureAtm} atm`;
  }

  // Breadcrumbs
  const crumbs = [{ tier: "overview", label: "Universe" }];
  if (state.activeTier !== "overview" && state.selectedCell) {
    crumbs.push({ tier: "quadrant", label: state.selectedCell.quadrantCode });
  }
  if (["galaxy", "star-system", "world"].includes(state.activeTier) && state.selectedGalaxy) {
    crumbs.push({ tier: "galaxy", label: state.selectedGalaxy.name });
  }
  if (["star-system", "world"].includes(state.activeTier) && state.selectedStarSystem) {
    crumbs.push({ tier: "star-system", label: state.selectedStarSystem.name });
  }
  if (state.activeTier === "world" && state.selectedWorld) {
    crumbs.push({ tier: "world", label: state.selectedWorld.name });
  }

  breadcrumbsEl.innerHTML = crumbs.map((c, idx) => {
    const isLast = idx === crumbs.length - 1;
    const sep = idx > 0 ? '<span class="crumb-sep">›</span>' : "";
    return `${sep}<button class="crumb-btn ${isLast ? "current" : ""}" data-crumb="${c.tier}">${escapeHtml(c.label)}</button>`;
  }).join("");

  breadcrumbsEl.querySelectorAll("[data-crumb]").forEach((btn) => {
    btn.addEventListener("click", () => transitionToTier(btn.dataset.crumb));
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

/* ── Dynamic Side Inspector Rendering (All 8 Rail Tabs) ───────────── */

function currentSelectionInfo() {
  if (state.activeTier === "overview" && state.selectedCell) {
    const c = state.selectedCell;
    return { id: c.id, title: c.displayCode, name: c.name, k1: "Depth", v1: `${c.depthMly} Mly`, k2: "Objects", v2: c.objectCount.toLocaleString(), nextLabel: "FLY INTO QUADRANT" };
  }
  if (state.activeTier === "quadrant" && state.selectedGalaxy) {
    const g = state.selectedGalaxy;
    return { id: g.id, title: g.name, name: g.name, k1: "Type", v1: g.type, k2: "Diameter", v2: `${g.diameterKly} kly`, nextLabel: "ISOLATE GALAXY" };
  }
  if (state.activeTier === "galaxy" && state.selectedStarSystem) {
    const s = state.selectedStarSystem;
    return { id: s.id, title: s.name, name: s.name, k1: "Spectral", v1: `Class ${s.spectralClass} (${s.temperatureK} K)`, k2: "Planets", v2: String(s.planetCount), nextLabel: "ENTER STAR SYSTEM" };
  }
  if (state.activeTier === "star-system" && state.selectedWorld) {
    const p = state.selectedWorld;
    return { id: p.id, title: p.name, name: p.name, k1: "Style", v1: p.worldStyle, k2: "Orbit", v2: `${p.orbitAU} AU`, nextLabel: "APPROACH WORLD LOD" };
  }
  if (state.world) {
    const w = state.world;
    return { id: w.id, title: w.name, name: w.name, k1: "Gravity", v1: `${w.gravityMs2} m/s²`, k2: "Circumf.", v2: `${w.circumferenceKm.toLocaleString()} km`, nextLabel: null };
  }
  return { id: "", title: "None", name: "", k1: "Depth", v1: "-", k2: "Objects", v2: "-", nextLabel: null };
}

function renderInspector() {
  const tab = state.activeRailTab;
  const cfg = state.config;

  if (tab === "explorer") {
    const sel = currentSelectionInfo();
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>GALAXY EXPLORER</span><span>⌃</span></div>
      <div class="insp-section">
        <button class="scale-card ${state.activeTier === "overview" ? "active" : ""}" data-tier="overview">
          <svg viewBox="0 0 24 24"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>
          <div>
            <div class="scale-card-title">OVERVIEW</div>
            <div class="scale-card-sub">Galaxy Cluster (All)<br>Volumetric Universe View</div>
          </div>
        </button>
        <button class="scale-card ${state.activeTier === "quadrant" ? "active" : ""}" data-tier="quadrant">
          <svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18M7 7l5-4 5 4M7 17l5 4 5-4"/></svg>
          <div>
            <div class="scale-card-title">QUADRANT</div>
            <div class="scale-card-sub">${escapeHtml(state.selectedCell?.quadrantCode || "Q2-17")}<br>Galaxy Cluster Region</div>
          </div>
        </button>
        <button class="scale-card ${["galaxy","star-system","world"].includes(state.activeTier) ? "active" : ""}" data-tier="galaxy">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-28 12 12)"/></svg>
          <div>
            <div class="scale-card-title">GALAXY</div>
            <div class="scale-card-sub">Isolate Galaxy<br>Solar System &amp; World View</div>
          </div>
        </button>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title">LEVEL OF DETAIL (GLOBAL)</div>
        <div class="field-row">
          <span class="field-label">LOD Bias</span>
          <select class="field-select" id="inp-lod-bias">
            <option value="performance" ${cfg.lod.bias === "performance" ? "selected" : ""}>Performance</option>
            <option value="balanced" ${cfg.lod.bias === "balanced" ? "selected" : ""}>Balanced</option>
            <option value="quality" ${cfg.lod.bias === "quality" ? "selected" : ""}>Quality</option>
            <option value="ultra" ${cfg.lod.bias === "ultra" ? "selected" : ""}>Ultra</option>
          </select>
        </div>
        <div class="field-row">
          <span class="field-label">Max Detail Distance</span>
          <input class="field-input" id="inp-max-dist" value="${cfg.lod.maxDetailDistanceLy} ly">
        </div>
        <div class="field-row">
          <span class="field-label">Min Detail Distance</span>
          <input class="field-input" id="inp-min-dist" value="${cfg.lod.minDetailDistanceLy} ly">
        </div>
        <div class="field-label" style="margin-top:2px">Quality Presets</div>
        <div class="preset-bar">
          ${["LOW","MEDIUM","HIGH","ULTRA"].map((p) => `<button class="preset-btn ${cfg.lod.qualityPreset === p ? "active" : ""}" data-preset="${p}">${p}</button>`).join("")}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title">VOLUMETRIC UNIVERSE</div>
        <div class="field-row">
          <span class="field-label">Universe Size</span>
          <select class="field-select" id="inp-univ-size">
            ${[0.5, 1.0, 2.0, 10.0, 93.0].map((v) => `<option value="${v}" ${cfg.universe.sizeGly === v ? "selected" : ""}>${v.toFixed(1)} Gly³</option>`).join("")}
          </select>
        </div>
        <div class="field-row">
          <span class="field-label">Cell Resolution</span>
          <select class="field-select" id="inp-cell-res">
            ${[64, 128, 256].map((r) => `<option value="${r}" ${cfg.universe.cellResolution === r ? "selected" : ""}>${r}³</option>`).join("")}
          </select>
        </div>
        <div class="field-row">
          <span class="field-label">Total Cells</span>
          <input class="field-input" readonly value="${cfg.universe.totalCells.toLocaleString()}">
        </div>
        <div class="field-row">
          <span class="field-label">Generation Seed</span>
          <div class="seed-wrap">
            <input class="field-input" id="inp-seed" value="${escapeHtml(cfg.universe.seed)}">
            <button class="icon-sm-btn" id="btn-rand-seed" title="Randomize Seed">↻</button>
          </div>
        </div>
        <button class="full-btn" id="btn-regen">REGENERATE UNIVERSE</button>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title">SELECTION INFO</div>
        <div class="info-box">
          <div class="info-box-head">Selected Target</div>
          <div class="info-box-id">${escapeHtml(sel.title)}</div>
          <div class="info-kv"><span>${sel.k1}:</span><b>${escapeHtml(sel.v1)}</b></div>
          <div class="info-kv"><span>${sel.k2}:</span><b>${escapeHtml(sel.v2)}</b></div>
          <div class="info-kv"><span>LOD Level:</span><b id="info-lod-val">${escapeHtml(state.liveLod.label)}</b></div>
          <div class="info-kv"><span>Status:</span><b class="info-status-ok">GENERATED</b></div>
        </div>
        <div class="field-label" style="margin-top:2px">Custom Name Override</div>
        <input class="field-input wide" id="inp-custom-name" value="${escapeHtml(sel.name)}" placeholder="Override procedural name...">
        ${sel.nextLabel ? `<button class="full-btn accent" id="btn-quick-travel">⚡ ${sel.nextLabel}</button>` : ""}
      </div>
    `;

    inspectorEl.querySelectorAll("[data-tier]").forEach((b) => b.addEventListener("click", () => transitionToTier(b.dataset.tier)));
    $("inp-lod-bias").addEventListener("change", (e) => { setLodBias(cfg, e.target.value); rebuildActiveScene(false); });
    $("inp-max-dist").addEventListener("change", (e) => { cfg.lod.maxDetailDistanceLy = parseInt(e.target.value, 10) || 1000000; });
    $("inp-min-dist").addEventListener("change", (e) => { cfg.lod.minDetailDistanceLy = parseInt(e.target.value, 10) || 1000; });
    inspectorEl.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
      applyQualityPreset(cfg, b.dataset.preset);
      rebuildActiveScene(false);
      showToast(`Quality preset set to ${b.dataset.preset}`);
    }));
    $("inp-univ-size").addEventListener("change", (e) => { cfg.universe.sizeGly = parseFloat(e.target.value) || 1.0; regenerateUniverse(); });
    $("inp-cell-res").addEventListener("change", (e) => { setCellResolution(cfg, parseInt(e.target.value, 10)); regenerateUniverse(); });
    $("inp-seed").addEventListener("change", (e) => { cfg.universe.seed = e.target.value.trim() || "VU-7G4K-92LM"; regenerateUniverse(); });
    $("btn-rand-seed").addEventListener("click", () => { cfg.universe.seed = randomSeedString(); regenerateUniverse(); });
    $("btn-regen").addEventListener("click", () => { regenerateUniverse(); showToast(`Regenerated universe (${cfg.universe.seed})`); });
    $("inp-custom-name").addEventListener("change", (e) => {
      if (!sel.id) return;
      state.names.set(sel.id, e.target.value);
      applyCustomNameToActiveEntity(sel.id, e.target.value);
      updateViewportHud();
      showToast("Saved custom name override");
    });
    const qt = $("btn-quick-travel");
    if (qt) qt.addEventListener("click", quickTravelSelected);
    return;
  }

  if (tab === "systems") {
    const stars = state.galaxy?.starSystems || [];
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>SOLAR SYSTEMS</span><span>${stars.length}</span></div>
      <div class="insp-section">
        <div class="insp-sec-title">VISIBLE STARS IN ${escapeHtml(state.galaxy?.name || "GALAXY")}</div>
        ${stars.slice(0, 28).map((s) => `
          <div class="list-item ${state.selectedStarSystem?.id === s.id ? "active" : ""}" data-star="${s.id}">
            <span class="list-dot" style="background:${s.color}"></span>
            <div class="list-main">
              <div class="list-name">${escapeHtml(s.name)}</div>
              <div class="list-meta">Class ${s.spectralClass} · ${s.temperatureK} K · ${s.planetCount} worlds</div>
            </div>
          </div>
        `).join("")}
      </div>
    `;
    inspectorEl.querySelectorAll("[data-star]").forEach((el) => {
      el.addEventListener("click", () => {
        const s = stars.find((x) => x.id === el.dataset.star);
        if (!s) return;
        state.selectedStarSystem = s;
        transitionToTier("star-system");
      });
    });
    return;
  }

  if (tab === "objects") {
    const planets = state.starSystem?.planets || [];
    const belts = state.starSystem?.asteroidBelts || [];
    const comets = state.starSystem?.comets || [];
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>SYSTEM OBJECTS</span><span>${planets.length + belts.length + comets.length}</span></div>
      <div class="insp-section">
        <div class="insp-sec-title">PLANETS (${planets.length})</div>
        ${planets.map((p) => `
          <div class="list-item ${state.selectedWorld?.id === p.id ? "active" : ""}" data-planet="${p.id}">
            <span class="list-dot" style="background:${p.hasOcean ? "#38bdf8" : "#f59e0b"}"></span>
            <div class="list-main">
              <div class="list-name">${escapeHtml(p.name)}</div>
              <div class="list-meta">${p.worldStyle} · ${p.orbitAU} AU · ${p.gravityMs2} m/s²</div>
            </div>
          </div>
        `).join("")}
      </div>
      <div class="insp-section">
        <div class="insp-sec-title">ASTEROID BELTS &amp; COMETS</div>
        ${belts.map((b) => `<div class="info-kv"><span>${escapeHtml(b.name)}</span><b>${b.innerAU}-${b.outerAU} AU</b></div>`).join("")}
        ${comets.map((c) => `<div class="info-kv"><span>${escapeHtml(c.name)}</span><b>${c.perihelionAU}-${c.aphelionAU} AU</b></div>`).join("")}
      </div>
    `;
    inspectorEl.querySelectorAll("[data-planet]").forEach((el) => {
      el.addEventListener("click", () => {
        const p = planets.find((x) => x.id === el.dataset.planet);
        if (!p) return;
        state.selectedWorld = p;
        transitionToTier("world");
      });
    });
    return;
  }

  if (tab === "procedural") {
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>PROCEDURAL PLUGINS</span><span>${cfg.plugins.length}</span></div>
      <div class="insp-section">
        <div class="insp-sec-title">INSTALLED GENERATOR MODULES</div>
        ${cfg.plugins.map((p) => `
          <label class="toggle-row" title="${escapeHtml(p.description)}">
            <span>${escapeHtml(p.name)}</span>
            <input type="checkbox" data-plugin="${p.id}" ${p.enabled ? "checked" : ""}>
          </label>
        `).join("")}
      </div>
      <div class="insp-section">
        <div class="insp-sec-title">COSMIC WEB DENSITY</div>
        <div class="slider-group">
          <div class="info-kv"><span>Cluster Threshold</span><b>${cfg.universe.clusterThreshold.toFixed(2)}</b></div>
          <input type="range" id="sl-cluster" min="0.45" max="0.82" step="0.02" value="${cfg.universe.clusterThreshold}">
        </div>
        <button class="full-btn accent" id="btn-apply-proc">APPLY &amp; REGENERATE</button>
      </div>
    `;
    inspectorEl.querySelectorAll("[data-plugin]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const pl = cfg.plugins.find((x) => x.id === cb.dataset.plugin);
        if (pl) pl.enabled = cb.checked;
      });
    });
    $("sl-cluster").addEventListener("input", (e) => { cfg.universe.clusterThreshold = parseFloat(e.target.value); });
    $("btn-apply-proc").addEventListener("click", () => { regenerateUniverse(); showToast("Applied procedural plugin changes"); });
    return;
  }

  if (tab === "lod") {
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>AUTO-LOD &amp; TESSELLATION</span></div>
      <div class="insp-section">
        <label class="toggle-row"><span>Automatic LOD</span><input type="checkbox" id="cb-autolod" ${cfg.lod.autoLod ? "checked" : ""}></label>
        <label class="toggle-row"><span>Automatic Tessellation</span><input type="checkbox" id="cb-autotess" ${cfg.lod.autoTessellation ? "checked" : ""}></label>
        <label class="toggle-row"><span>LOD Wireframe Overlay</span><input type="checkbox" id="cb-wire" ${state.showWireframe ? "checked" : ""}></label>
      </div>
      <div class="insp-section">
        <div class="insp-sec-title">LIVE TELEMETRY</div>
        <div class="info-box">
          <div class="info-kv"><span>Active LOD Tier:</span><b>${escapeHtml(state.liveLod.label)}</b></div>
          <div class="info-kv"><span>Tessellation Segs:</span><b>${state.liveLod.segments}</b></div>
          <div class="info-kv"><span>GI Bounces:</span><b>${cfg.lighting.giBounces}</b></div>
          <div class="info-kv"><span>Shadow Cascades:</span><b>${cfg.lighting.shadowCascades}</b></div>
          <div class="info-kv"><span>Shadow Map:</span><b>${cfg.lighting.shadowMapSize}px</b></div>
          <div class="info-kv"><span>Reflections:</span><b>${cfg.lighting.reflectionQuality.toUpperCase()}</b></div>
        </div>
      </div>
    `;
    $("cb-autolod").addEventListener("change", (e) => { cfg.lod.autoLod = e.target.checked; });
    $("cb-autotess").addEventListener("change", (e) => { cfg.lod.autoTessellation = e.target.checked; });
    $("cb-wire").addEventListener("change", (e) => {
      state.showWireframe = e.target.checked;
      $("btn-toggle-wire").classList.toggle("active", state.showWireframe);
      rebuildActiveScene(false);
    });
    return;
  }

  if (tab === "simulation") {
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>PHYSICS &amp; SIMULATION</span></div>
      <div class="insp-section">
        <div class="slider-group">
          <div class="info-kv"><span>Gravity Scale</span><b>${cfg.physics.gravityScale.toFixed(2)}×</b></div>
          <input type="range" id="sl-grav" min="0.2" max="2.5" step="0.05" value="${cfg.physics.gravityScale}">
        </div>
        <div class="slider-group">
          <div class="info-kv"><span>Atmo Pressure Scale</span><b>${cfg.physics.atmosphericPressureScale.toFixed(2)}×</b></div>
          <input type="range" id="sl-pres" min="0.0" max="2.5" step="0.05" value="${cfg.physics.atmosphericPressureScale}">
        </div>
        <div class="slider-group">
          <div class="info-kv"><span>Gas / Wind Velocity</span><b>${cfg.physics.gasVelocityScale.toFixed(2)}×</b></div>
          <input type="range" id="sl-wind" min="0.1" max="3.0" step="0.1" value="${cfg.physics.gasVelocityScale}">
        </div>
        <div class="slider-group">
          <div class="info-kv"><span>Orbital Time Scale</span><b>${cfg.physics.orbitalTimeScale.toFixed(1)}×</b></div>
          <input type="range" id="sl-time" min="0.0" max="5.0" step="0.2" value="${cfg.physics.orbitalTimeScale}">
        </div>
        <label class="toggle-row"><span>Volumetric Clouds</span><input type="checkbox" id="cb-clouds" ${cfg.atmosphere.volumetricClouds ? "checked" : ""}></label>
        <label class="toggle-row"><span>Interstellar Dust</span><input type="checkbox" id="cb-dust" ${cfg.atmosphere.dustClouds ? "checked" : ""}></label>
        <button class="full-btn" id="btn-pause-sim">${state.simPaused ? "▶ RESUME ORBITS" : "⏸ PAUSE ORBITS"}</button>
      </div>
    `;
    $("sl-grav").addEventListener("input", (e) => { cfg.physics.gravityScale = parseFloat(e.target.value); });
    $("sl-pres").addEventListener("input", (e) => { cfg.physics.atmosphericPressureScale = parseFloat(e.target.value); });
    $("sl-wind").addEventListener("input", (e) => { cfg.physics.gasVelocityScale = parseFloat(e.target.value); });
    $("sl-time").addEventListener("input", (e) => { cfg.physics.orbitalTimeScale = parseFloat(e.target.value); });
    $("cb-clouds").addEventListener("change", (e) => { cfg.atmosphere.volumetricClouds = e.target.checked; rebuildActiveScene(false); });
    $("cb-dust").addEventListener("change", (e) => { cfg.atmosphere.dustClouds = e.target.checked; state.showDust = e.target.checked; rebuildActiveScene(false); });
    $("btn-pause-sim").addEventListener("click", () => { state.simPaused = !state.simPaused; renderInspector(); });
    return;
  }

  if (tab === "tools") {
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>BUILD &amp; EXPORT TOOLS</span></div>
      <div class="insp-section">
        <div class="insp-sec-title">PLAYABLE VERIFICATION</div>
        <button class="full-btn accent" id="tool-play">${state.playMode ? "EXIT PLAYABLE TEST MODE" : "▶ LAUNCH PLAYABLE TEST MODE"}</button>
      </div>
      <div class="insp-section">
        <div class="insp-sec-title">CLEAN PORTABLE EXPORTS</div>
        <button class="full-btn" id="tool-exp-json">Export Manifest (.vue.json)</button>
        <button class="full-btn" id="tool-exp-usda">Export OpenUSD (.usda)</button>
        <button class="full-btn" id="tool-exp-glb">Export World Mesh (.glb)</button>
        <button class="full-btn accent" id="tool-exp-zip">Download Full Engine Bundle (.zip)</button>
      </div>
    `;
    $("tool-play").addEventListener("click", () => { togglePlayMode(); renderInspector(); });
    $("tool-exp-json").addEventListener("click", downloadManifest);
    $("tool-exp-usda").addEventListener("click", downloadOpenUSD);
    $("tool-exp-glb").addEventListener("click", downloadGLB);
    $("tool-exp-zip").addEventListener("click", downloadFullZip);
    return;
  }

  // Preferences
  inspectorEl.innerHTML = `
    <div class="insp-header"><span>PREFERENCES</span></div>
    <div class="insp-section">
      <label class="toggle-row"><span>Show Volumetric Grid</span><input type="checkbox" id="pref-grid" ${state.showGrid ? "checked" : ""}></label>
      <label class="toggle-row"><span>Auto-Rotate Viewport</span><input type="checkbox" id="pref-rot" ${state.autoRotate ? "checked" : ""}></label>
      <button class="full-btn" id="pref-reset">RESET ENGINE DEFAULTS</button>
    </div>
  `;
  $("pref-grid").addEventListener("change", (e) => {
    state.showGrid = e.target.checked;
    if (gridLinesRef) gridLinesRef.visible = state.showGrid;
  });
  $("pref-rot").addEventListener("change", (e) => { state.autoRotate = e.target.checked; });
  $("pref-reset").addEventListener("click", () => {
    state.config = createGlobalConfig();
    state.names.clearAll();
    state.activeTier = "overview";
    regenerateUniverse();
    showToast("Engine defaults restored");
  });
}

function applyCustomNameToActiveEntity(id, newName) {
  const trimmed = String(newName || "").trim();
  const update = (obj) => { if (obj && obj.id === id) obj.name = trimmed || obj.proceduralName || id; };
  update(state.selectedCell);
  update(state.selectedGalaxy);
  update(state.galaxy);
  update(state.selectedStarSystem);
  update(state.starSystem);
  update(state.selectedWorld);
  update(state.world);
}

/* ── Export & Save / Load Handlers ────────────────────────────────── */

function getExportSnapshot() {
  return {
    config: state.config,
    customNames: state.names.serialize(),
    activeTier: state.activeTier,
    selectedCell: state.selectedCell,
    selectedGalaxy: state.selectedGalaxy,
    selectedStarSystem: state.selectedStarSystem,
    selectedWorld: state.selectedWorld,
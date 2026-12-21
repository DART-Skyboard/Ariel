/**
 * Visible Universe Engine — Standalone Web App Controller
 * Continuous 6-tier WebGL 3D viewport (Overview -> Quadrant -> Galaxy -> Star System -> World -> Surface)
 * with 6'1" (1.854 m) First-Person Ground Mode, Seamless Free-Fly, Touch + Gamepad Controls, and Clean Export.
 * Imports pure shared core from ./engine/visible-universe/index.js (standalone, zero game-specific coupling).
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  FIRST_PERSON_EYE_HEIGHT_M,
  FIRST_PERSON_EYE_HEIGHT_LABEL,
  SCALE_TIERS,
  createGlobalConfig,
  applyQualityPreset,
  setLodBias,
  setCellResolution,
  computeAutoLOD,
  computeAutoTessellation,
  computeAltitudeLOD,
  randomSeedString,
  NameRegistry,
  generateUniverseOverview,
  generateQuadrant,
  generateGalaxy,
  generateStarSystem,
  generateWorldDetail,
  computeStarSystemEphemeris,
  computePlanetSurfaceSky,
  computeTimeForDayPhase,
  buildUniverseManifest,
  exportOpenUSD,
  buildProceduralPlanetMeshData,
  exportGLB,
  generateEngineImporters,
  getAuthoring,
  serializeAuthoring,
  reseedEntity,
  addGalaxyCluster,
  addGalaxy,
  addStarSystem,
  addPlanet,
  addMoon,
  makeHabitable,
  setWorldStyleOverride,
  isHabitable,
  createAuthoringState,
  AUTHORING_WORLD_STYLES,
  getUniverseGridDims,
  setUniverseGridDimensions,
  setUniverseSizeGly,
  findCellAtGrid,
  isCellEmptyRegion,
  cellCoordKey,
  stepSelectorCell,
  subCellCenterNorm,
  subCellIndexFromNorm,
  QUADRANT_SUBGRID_DIVISIONS,
  GRID_DIM_MIN,
  GRID_DIM_MAX
} from "./engine/visible-universe/index.js";
import { createPlanetSurfaceSkySystem } from "./visible-universe-sky.js";
import { createContinuousStarSystemSpace } from "./visible-universe-space.js";

/* ── Application State ────────────────────────────────────────────── */

const STORAGE_KEY = "vue_standalone_project_v1";

const state = {
  config: createGlobalConfig(),
  names: new NameRegistry(),
  activeRailTab: "explorer",
  activeTier: "overview", // overview | quadrant | galaxy | star-system | world | surface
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
  authorBodyId: null, // Planet or moon targeted by the tier authoring controls
  quadrantSelector: null, // { x, y, z } sub-cell of the cyan selector in Quadrant view
  quadrantSelectorGalaxyId: null, // galaxy the quadrant selector is synced to
  quadrantSelectorEmpty: false, // true when the quadrant selector sits on an empty sub-cell
  simTime: 0, // Shared continuous simulation clock (seconds)
  simTimeRate: 1, // 1x Real-Time by default (0=Pause, 1, 60, 600, 3600)
  simTimeInitializedWorldId: null,
  surfaceSkyState: null,
  mapPostEffects: false, // Map tiers always use zero post-processing
  playMode: false,
  navMode: "orbit", // orbit | first-person | free-fly
  playSpeed: 1.5,
  fpYaw: 0,
  fpPitch: -0.06,
  fpVelY: 0,
  fpOnGround: true,
  altitudeM: 0,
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
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove("show"), 2600);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

/* ── Three.js Continuous Scene Setup ──────────────────────────────── */

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070e);

const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 1200);
camera.position.set(17, 13, 21);

// Map tiers explicitly run with zero post-processing passes (direct crisp WebGL render)
const MAP_TIERS = new Set(["overview", "quadrant", "galaxy", "star-system"]);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = false;
controls.minDistance = 1.2;
controls.maxDistance = 95;
controls.target.set(0, 0, 0);

// Global Lighting (dirLight = primary star, dirLight2 = companion star / moonlight)
const ambLight = new THREE.AmbientLight(0x3a4f70, 0.55);
const hemiLight = new THREE.HemisphereLight(0x7cc4ff, 0x101828, 0.72);
const dirLight = new THREE.DirectionalLight(0xfff5e4, 2.25);
dirLight.position.set(24, 22, 20);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
const dirLight2 = new THREE.DirectionalLight(0xb8d4ff, 0.0);
dirLight2.position.set(-20, 14, -18);
scene.add(ambLight, hemiLight, dirLight, dirLight2);

// Persistent Deep Background Starfield
function createStarfield() {
  const count = 2200;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 140 + Math.random() * 260;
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
  const mat = new THREE.PointsMaterial({ size: 0.78, vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false });
  return new THREE.Points(geo, mat);
}
const bgStars = createStarfield();
scene.add(bgStars);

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

// Active Tier Scene Group + Isolated Test/Free-Fly Rig
let tierGroup = new THREE.Group();
scene.add(tierGroup);
let pickables = [];
let animatedRefs = [];
let gridLinesRef = null;
let dustGroupRef = null;
let highlightMeshRef = null;
let worldPlanetMesh = null;
let worldLastSegments = 0;
let surfaceTerrainSampler = null;
let surfaceSkySystem = null;
let continuousSpace = null;
let starSystemDynamicRefs = null;
let worldDynamicRefs = null;
let testModeGroup = null;

const keysPressed = new Set();
let fpDragging = false;
let fpLastX = 0;
let fpLastY = 0;

// Smooth Camera Fly-In Animation Target
let camAnim = null;
function flyCameraTo(pos, target, durationMs = 650) {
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

/* ── Helper: Dashed Volumetric 3D Cubic Grid (LineSegments) ───────── */

function buildVolumetricGrid(size = 18, divisions = 4, color = 0x4b6384, opacity = 0.42, opts = null) {
  const half = size * 0.5;
  const step = size / divisions;
  if (opts && opts.dims) return buildUniverseCellGrid(opts.size || [size, size, size], opts.dims, color, opacity, opts.sparse);
  const verts = [];

  for (let i = 0; i <= divisions; i++) {
    const a = -half + i * step;
    for (let j = 0; j <= divisions; j++) {
      const b = -half + j * step;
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

/**
 * Dashed 3D grid matching an exact X × Y × Z cell layout (supports non-cubic rectangular grids).
 * Draws every grid line across the six outer faces; sparse mode also draws the mid cross-planes.
 */
function buildUniverseCellGrid(size, dims, color = 0x4b6384, opacity = 0.42, sparse = false) {
  const [sx, sy, sz] = size;
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const nx = Math.max(1, dims.x), ny = Math.max(1, dims.y), nz = Math.max(1, dims.z);
  const verts = [];
  const xs = Array.from({ length: nx + 1 }, (_, i) => -hx + (i * sx) / nx);
  const ys = Array.from({ length: ny + 1 }, (_, i) => -hy + (i * sy) / ny);
  const zs = Array.from({ length: nz + 1 }, (_, i) => -hz + (i * sz) / nz);
  const isEdge = (i, n) => i === 0 || i === n;
  const isMid = (i, n) => sparse && i * 2 === n;
  // Lines parallel to X: on faces z = ±hz (vary y) and y = ±hy (vary z)
  for (let j = 0; j <= ny; j++) for (const z of [-hz, hz]) verts.push(-hx, ys[j], z, hx, ys[j], z);
  for (let k = 0; k <= nz; k++) for (const y of [-hy, hy]) verts.push(-hx, y, zs[k], hx, y, zs[k]);
  // Lines parallel to Y
  for (let i = 0; i <= nx; i++) for (const z of [-hz, hz]) verts.push(xs[i], -hy, z, xs[i], hy, z);
  for (let k = 0; k <= nz; k++) for (const x of [-hx, hx]) verts.push(x, -hy, zs[k], x, hy, zs[k]);
  // Lines parallel to Z
  for (let i = 0; i <= nx; i++) for (const y of [-hy, hy]) verts.push(xs[i], y, -hz, xs[i], y, hz);
  for (let j = 0; j <= ny; j++) for (const x of [-hx, hx]) verts.push(x, ys[j], -hz, x, ys[j], hz);
  void isEdge; void isMid;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineDashedMaterial({ color, dashSize: Math.max(0.18, Math.min(sx, sy, sz) / Math.max(nx, ny, nz) * 0.16), gapSize: Math.max(0.12, Math.min(sx, sy, sz) / Math.max(nx, ny, nz) * 0.11), transparent: true, opacity });
  const lines = new THREE.LineSegments(geo, mat);
  lines.computeLineDistances();
  lines.userData.gridDims = { x: nx, y: ny, z: nz };
  lines.userData.gridSize = [sx, sy, sz];
  return lines;
}

/** Axis-aligned glowing selector box; optionally rectangular (one grid cell). */
function buildGlowingSelectorBox(size, color = 0x38bdf8) {
  const [bx, by, bz] = Array.isArray(size) ? size : [size, size, size];
  const group = new THREE.Group();
  const boxGeo = new THREE.BoxGeometry(bx, by, bz);
  group.add(new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide })));
  group.add(new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.95 })));
  group.rotation.set(0, 0, 0);
  group.quaternion.identity();
  group.userData.isSelector = true;
  return group;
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

function hexToRgb01(hex) {
  const h = String(hex || "#808080").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0x808080;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/* ── 6-Tier Continuous Scene Builders ─────────────────────────────── */

function applyDefaultSpaceLighting() {
  ambLight.color.setHex(0x3a4f70);
  ambLight.intensity = 0.55;
  hemiLight.color.setHex(0x7cc4ff);
  hemiLight.groundColor.setHex(0x101828);
  hemiLight.intensity = 0.72;
  dirLight.color.setHex(0xfff5e4);
  dirLight.intensity = 2.25;
  dirLight.position.set(24, 22, 20);
  dirLight2.intensity = 0.0;
}

function rebuildActiveScene(animateCam = true) {
  if (continuousSpace) {
    continuousSpace.dispose();
    continuousSpace = null;
  }
  if (surfaceSkySystem) {
    surfaceSkySystem.dispose();
    surfaceSkySystem = null;
  }
  camera.up.set(0, 1, 0);
  camera.near = 0.05;
  camera.far = 1200;
  camera.updateProjectionMatrix();
  disposeGroup(tierGroup);
  pickables = [];
  animatedRefs = [];
  gridLinesRef = null;
  dustGroupRef = null;
  highlightMeshRef = null;
  worldPlanetMesh = null;
  worldLastSegments = 0;
  surfaceTerrainSampler = null;
  starSystemDynamicRefs = null;
  worldDynamicRefs = null;
  scene.fog = null;
  scene.background = new THREE.Color(0x04070e);
  bgStars.visible = true;
  applyDefaultSpaceLighting();

  // Map levels explicitly use zero post-effects / no tone-mapping post curve
  const isMapTier = MAP_TIERS.has(state.activeTier);
  state.mapPostEffects = false;
  renderer.toneMapping = isMapTier ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = isMapTier ? 1.0 : 1.08;

  if (state.activeTier === "overview") buildOverviewScene(animateCam);
  else if (state.activeTier === "quadrant") buildQuadrantScene(animateCam);
  else if (state.activeTier === "galaxy") buildGalaxyScene(animateCam);
  else if (state.activeTier === "star-system") buildStarSystemScene(animateCam);
  else if (state.activeTier === "world") buildWorldScene(animateCam);
  else if (state.activeTier === "surface") buildSurfaceTerrainScene(animateCam);

  const skyHud = $("sky-hud");
  if (skyHud) skyHud.classList.toggle("visible", state.activeTier === "surface" || state.activeTier === "world");
  syncSurfaceHudDock();

  updateViewportHud();
  renderInspector();
}

/* ── Cubic Grid Selector (Overview cells & Quadrant sub-cells) ─────── */

const OVERVIEW_CELL_UNITS = 2.5; // world units per overview grid cell (8 cells = 20 units, as before)
const QUADRANT_CUBE_UNITS = 18;

function overviewGridDims() {
  return getUniverseGridDims(state.config);
}

function overviewGridSize() {
  const d = overviewGridDims();
  return [d.x * OVERVIEW_CELL_UNITS, d.y * OVERVIEW_CELL_UNITS, d.z * OVERVIEW_CELL_UNITS];
}

function quadrantSubDims() {
  const n = QUADRANT_SUBGRID_DIVISIONS;
  return { x: n, y: n, z: n };
}

/** World-space center of overview cell (x, y, z). */
function overviewCellCenter(g) {
  const d = overviewGridDims();
  return [
    (g.x + 0.5 - d.x * 0.5) * OVERVIEW_CELL_UNITS,
    (g.y + 0.5 - d.y * 0.5) * OVERVIEW_CELL_UNITS,
    (g.z + 0.5 - d.z * 0.5) * OVERVIEW_CELL_UNITS
  ];
}

/** Converts normalized [-1, 1] overview coordinates to world units for the current rectangular grid. */
function overviewNormToWorld(pos) {
  const s = overviewGridSize();
  return [pos[0] * s[0] * 0.5, pos[1] * s[1] * 0.5, pos[2] * s[2] * 0.5];
}

function quadrantSubCellCenterWorld(sc) {
  const d = quadrantSubDims();
  const h = QUADRANT_CUBE_UNITS * 0.5;
  return [
    subCellCenterNorm(sc.x, d.x) * h,
    subCellCenterNorm(sc.y, d.y) * h,
    subCellCenterNorm(sc.z, d.z) * h
  ];
}

function galaxySubCell(g) {
  const d = quadrantSubDims();
  if (Array.isArray(g?.subCell) && g.subCell.length === 3) return { x: g.subCell[0], y: g.subCell[1], z: g.subCell[2] };
  return {
    x: subCellIndexFromNorm(g.pos[0], d.x),
    y: subCellIndexFromNorm(g.pos[1], d.y),
    z: subCellIndexFromNorm(g.pos[2], d.z)
  };
}

function galaxiesInSubCell(sc) {
  return (state.quadrant?.galaxies || []).filter((g) => {
    const c = galaxySubCell(g);
    return c.x === sc.x && c.y === sc.y && c.z === sc.z;
  });
}

/** Keeps the quadrant sub-cell selector in sync with the selected galaxy (unless parked on an empty sub-cell). */
function syncQuadrantSelector() {
  const d = quadrantSubDims();
  const g = state.selectedGalaxy;
  if (!state.quadrantSelector) {
    state.quadrantSelector = g ? galaxySubCell(g) : { x: 1, y: 1, z: 1 };
    state.quadrantSelectorGalaxyId = g ? g.id : null;
  } else if (g && g.id !== state.quadrantSelectorGalaxyId && !state.quadrantSelectorEmpty) {
    state.quadrantSelector = galaxySubCell(g);
    state.quadrantSelectorGalaxyId = g.id;
  } else if (g && g.id !== state.quadrantSelectorGalaxyId && state.quadrantSelectorEmpty) {
    // Selection changed elsewhere (e.g. a newly added galaxy): follow it.
    state.quadrantSelector = galaxySubCell(g);
    state.quadrantSelectorGalaxyId = g.id;
    state.quadrantSelectorEmpty = false;
  }
  state.quadrantSelector = stepSelectorCell(state.quadrantSelector, { x: 0, y: 0, z: 0 }, d);
  return state.quadrantSelector;
}

function currentSelectorCell() {
  if (state.activeTier === "quadrant") return syncQuadrantSelector();
  const c = state.selectedCell;
  return c ? { x: c.grid.x, y: c.grid.y, z: c.grid.z } : { x: 0, y: 0, z: 0 };
}

function currentSelectorDims() {
  return state.activeTier === "quadrant" ? quadrantSubDims() : overviewGridDims();
}

function selectorCellOccupied() {
  if (state.activeTier === "quadrant") return galaxiesInSubCell(syncQuadrantSelector()).length > 0;
  return state.selectedCell ? !isCellEmptyRegion(state.overview, state.selectedCell) : false;
}

/** Forces the selector strictly axis-aligned with the cubic grid frame. */
function alignSelector() {
  if (!highlightMeshRef) return;
  highlightMeshRef.rotation.set(0, 0, 0);
  highlightMeshRef.quaternion.identity();
  highlightMeshRef.updateMatrix();
}

function placeSelectorAtCell(cell) {
  if (!highlightMeshRef) return;
  const p = state.activeTier === "quadrant" ? quadrantSubCellCenterWorld(cell) : overviewCellCenter(cell);
  highlightMeshRef.position.set(p[0], p[1], p[2]);
  alignSelector();
}

/** Moves the Overview/Quadrant selector to integer cell coordinates (clamped to grid bounds). */
function setSelectorCell(target, opts = {}) {
  const tier = state.activeTier;
  if (tier !== "overview" && tier !== "quadrant") return null;
  const dims = currentSelectorDims();
  const cell = stepSelectorCell(target, { x: 0, y: 0, z: 0 }, dims);
  if (tier === "overview") {
    const c = findCellAtGrid(state.overview, cell.x, cell.y, cell.z);
    if (c) state.selectedCell = c;
  } else {
    state.quadrantSelector = cell;
    const inside = galaxiesInSubCell(cell);
    if (inside.length > 0) {
      // Prefer a galaxy already selected if it lives here, else the one nearest the sub-cell center
      const keep = inside.find((g) => state.selectedGalaxy && g.id === state.selectedGalaxy.id);
      const ctr = [subCellCenterNorm(cell.x, dims.x), subCellCenterNorm(cell.y, dims.y), subCellCenterNorm(cell.z, dims.z)];
      const nearest = inside.slice().sort((a, b) => Math.hypot(a.pos[0] - ctr[0], a.pos[1] - ctr[1], a.pos[2] - ctr[2]) - Math.hypot(b.pos[0] - ctr[0], b.pos[1] - ctr[1], b.pos[2] - ctr[2]))[0];
      state.selectedGalaxy = keep || nearest;
      state.quadrantSelectorGalaxyId = state.selectedGalaxy.id;
      state.quadrantSelectorEmpty = false;
    } else {
      state.quadrantSelectorEmpty = true;
      state.quadrantSelectorGalaxyId = state.selectedGalaxy ? state.selectedGalaxy.id : null;
    }
  }
  placeSelectorAtCell(cell);
  if (opts.render !== false) {
    updateViewportHud();
    renderInspector();
  }
  return cell;
}

function nudgeSelector(dx, dy, dz) {
  const cur = currentSelectorCell();
  return setSelectorCell(stepSelectorCell(cur, { x: dx, y: dy, z: dz }, currentSelectorDims()));
}

function buildOverviewScene(animateCam) {
  const ov = state.overview;
  const dims = overviewGridDims();
  const size = overviewGridSize();

  gridLinesRef = buildUniverseCellGrid(size, dims, 0x526b8c, 0.4);
  gridLinesRef.visible = state.showGrid;
  tierGroup.add(gridLinesRef);

  if (ov.filaments.length > 0) {
    const fVerts = [];
    const fCols = [];
    for (const f of ov.filaments) {
      fVerts.push(...overviewNormToWorld(f.from));
      fVerts.push(...overviewNormToWorld(f.to));
      const c = new THREE.Color().setHSL(0.64 + f.strength * 0.12, 0.72, 0.58);
      fCols.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute("position", new THREE.Float32BufferAttribute(fVerts, 3));
    fGeo.setAttribute("color", new THREE.Float32BufferAttribute(fCols, 3));
    const fMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending });
    tierGroup.add(new THREE.LineSegments(fGeo, fMat));
  }

  const cloudPos = [];
  const cloudCol = [];
  const spriteGroup = new THREE.Group();
  for (const cl of ov.clusters) {
    const tex = cl.hue === "blue" ? TEX_BLUE : cl.hue === "violet" ? TEX_VIOLET : TEX_GOLD;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.92 });
    const sp = new THREE.Sprite(mat);
    const [sx, sy, sz] = overviewNormToWorld(cl.pos);
    sp.position.set(sx, sy, sz);
    const scale = 1.45 + cl.density * 2.2;
    sp.scale.set(scale, scale, 1);
    const cellObj = ov.cells.find((c) => c.id === cl.cellId);
    sp.userData = { pickType: "cell", entity: cellObj };
    spriteGroup.add(sp);
    pickables.push(sp);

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

  dustGroupRef = new THREE.Group();
  dustGroupRef.visible = state.showDust && state.config.atmosphere.dustClouds;
  for (const d of ov.dustClouds) {
    const dm = new THREE.SpriteMaterial({ map: TEX_DUST, color: d.color, transparent: true, opacity: d.opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(dm);
    sp.position.set(...overviewNormToWorld(d.pos));
    const sc = d.radius * Math.max(...size) * 0.9;
    sp.scale.set(sc, sc, 1);
    dustGroupRef.add(sp);
  }
  tierGroup.add(dustGroupRef);

  const sel = state.selectedCell || ov.cells[0];
  // Selector is exactly one grid cell and always axis-aligned with the cubic grid (scene root child)
  highlightMeshRef = buildGlowingSelectorBox([OVERVIEW_CELL_UNITS * 0.98, OVERVIEW_CELL_UNITS * 0.98, OVERVIEW_CELL_UNITS * 0.98], 0x38bdf8);
  tierGroup.add(highlightMeshRef);
  placeSelectorAtCell(sel.grid);

  if (animateCam && state.navMode === "orbit") {
    const k = Math.max(...size) / 20;
    flyCameraTo([17.5 * k, 12.5 * k, 21.5 * k], [0, 0, 0]);
  }
}

function buildQuadrantScene(animateCam) {
  const q = state.quadrant;
  const CUBE = QUADRANT_CUBE_UNITS;
  const HALF = CUBE * 0.5;
  const sub = quadrantSubDims();

  gridLinesRef = buildUniverseCellGrid([CUBE, CUBE, CUBE], sub, 0x38bdf8, 0.36);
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
    tierGroup.add(gGroup);
  }

  // Axis-aligned selector: one quadrant sub-cell, parented to the scene root (never to a tilted galaxy disc)
  const cellUnits = CUBE / sub.x;
  highlightMeshRef = buildGlowingSelectorBox([CUBE / sub.x * 0.98, CUBE / sub.y * 0.98, CUBE / sub.z * 0.98], 0x38bdf8);
  void cellUnits;
  tierGroup.add(highlightMeshRef);
  const selCell = syncQuadrantSelector();
  if (!state.quadrantSelectorEmpty && state.selectedGalaxy && !galaxiesInSubCell(selCell).some((g) => g.id === state.selectedGalaxy.id)) {
    state.quadrantSelector = galaxySubCell(state.selectedGalaxy);
    state.quadrantSelectorGalaxyId = state.selectedGalaxy.id;
  }
  placeSelectorAtCell(state.quadrantSelector);

  if (animateCam && state.navMode === "orbit") flyCameraTo([14.5, 10.5, 16.5], [0, 0, 0]);
}

function buildGalaxyScene(animateCam) {
  const gal = state.galaxy;
  const CUBE = 18;
  const HALF = CUBE * 0.5;

  gridLinesRef = buildVolumetricGrid(CUBE, 2, 0x60a5fa, 0.28);
  gridLinesRef.visible = state.showGrid;
  tierGroup.add(gridLinesRef);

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

  if (animateCam && state.navMode === "orbit") flyCameraTo([11.5, 9.2, 13.5], [0, 0, 0]);
}

function buildStarSystemScene(animateCam) {
  const sys = state.starSystem;
  const rawStars = Array.isArray(sys.stars) && sys.stars.length > 0 ? sys.stars : [sys.star];
  const eph = computeStarSystemEphemeris(sys, state.simTime);

  const starEntries = [];
  rawStars.forEach((st, idx) => {
    const starRadius = Math.min(2.1, (idx === 0 ? 0.92 : 0.56) + (st.radiusSolar || 1.0) * (idx === 0 ? 0.16 : 0.12));
    const sGroup = new THREE.Group();
    const starMesh = new THREE.Mesh(
      new THREE.SphereGeometry(starRadius, 32, 20),
      new THREE.MeshBasicMaterial({ color: st.color })
    );
    sGroup.add(starMesh);

    const corona = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_STAR, color: st.coronaColor, transparent: true, opacity: idx === 0 ? 0.88 : 0.72, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    corona.scale.set(starRadius * 4.8, starRadius * 4.8, 1);
    sGroup.add(corona);
    if (idx === 0) sGroup.add(new THREE.PointLight(st.color, 3.2, 120, 0.6));
    tierGroup.add(sGroup);
    starEntries.push({ group: sGroup, index: idx });
  });

  const styleColors = { lush: 0x3b9e6c, mesa: 0xc87444, ice: 0x9cd8f5, crater: 0x868c96, volcanic: 0xd94e28 };
  const planetEntries = [];
  for (let pi = 0; pi < sys.planets.length; pi++) {
    const p = sys.planets[pi];
    const orbitR = 2.8 + p.orbitAU * 2.2;
    tierGroup.add(buildOrbitRing(orbitR, p.orbitTilt, 0x38bdf8, 96));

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
    pMesh.rotation.z = p.axialTilt || 0;
    pMesh.userData = { pickType: "world", entity: p };
    tierGroup.add(pMesh);
    pickables.push(pMesh);

    if (p.hasRings) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(pRadius * 1.35, pRadius * 2.15, 48),
        new THREE.MeshBasicMaterial({ color: 0xcbd5e1, side: THREE.DoubleSide, transparent: true, opacity: 0.42 })
      );
      ring.rotation.x = Math.PI * 0.44;
      pMesh.add(ring);
    }

    const moonMeshes = (p.moons || []).map((m, mi) => {
      const mR = Math.max(0.06, Math.min(0.18, (m.radiusKm || 700) / 9500));
      const mMesh = new THREE.Mesh(
        new THREE.SphereGeometry(mR, 12, 10),
        new THREE.MeshStandardMaterial({ color: m.color || "#d4d8e0", roughness: 0.9 })
      );
      pMesh.add(mMesh);
      return { mesh: mMesh, orbitR: pRadius * (1.75 + mi * 0.55) };
    });

    planetEntries.push({ planet: p, mesh: pMesh, orbitR, moonMeshes });
  }

  starSystemDynamicRefs = { starEntries, planetEntries };
  updateStarSystemPositions(eph);

  for (const belt of sys.asteroidBelts) {
    const pos = new Float32Array(belt.count * 3);
    const inR = 2.8 + belt.innerAU * 2.2;
    const outR = 2.8 + belt.outerAU * 2.2;
    for (let i = 0; i < belt.count; i++) {
      const a = (i / belt.count) * 6.2831853 + Math.random() * 0.2;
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

  for (const c of sys.comets) {
    const r = 2.8 + ((c.perihelionAU + c.aphelionAU) * 0.35) * 2.2;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX_BLUE, color: 0xbae6fd, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.position.set(Math.cos(c.phase) * r, c.inclination * 2.5, Math.sin(c.phase) * r);
    sp.scale.set(0.9, 0.9, 1);
    tierGroup.add(sp);
  }

  if (animateCam && state.navMode === "orbit") flyCameraTo([0, 12.5, 22], [0, 0, 0]);
}

function updateStarSystemPositions(eph) {
  if (!starSystemDynamicRefs || !eph) return;
  for (const se of starSystemDynamicRefs.starEntries) {
    const st = eph.stars[se.index];
    if (st) se.group.position.set(st.posAU[0] * 7.5, st.posAU[1] * 7.5, st.posAU[2] * 7.5);
  }
  for (let i = 0; i < starSystemDynamicRefs.planetEntries.length; i++) {
    const pe = starSystemDynamicRefs.planetEntries[i];
    const ep = eph.planets[i];
    if (!ep) continue;
    const ph = ep.currentOrbitPhase;
    const tilt = pe.planet.orbitTilt || 0;
    pe.mesh.position.set(
      Math.cos(ph) * pe.orbitR,
      Math.sin(ph) * pe.orbitR * tilt,
      Math.sin(ph) * pe.orbitR
    );
    for (let mi = 0; mi < pe.moonMeshes.length; mi++) {
      const mm = pe.moonMeshes[mi];
      const em = ep.moons[mi];
      if (!em) continue;
      mm.mesh.position.set(
        Math.cos(em.currentPhase) * mm.orbitR,
        Math.sin(em.currentPhase) * mm.orbitR * (em.inclinationRad || 0),
        Math.sin(em.currentPhase) * mm.orbitR
      );
    }
  }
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
  worldPlanetMesh.userData = { pickType: "surface", entity: w };
  tierGroup.add(worldPlanetMesh);
  pickables.push(worldPlanetMesh);
  animatedRefs.push({ obj: worldPlanetMesh, type: "spinY", speed: 0.035 });

  if (w.water.hasOcean) {
    const seaR = PLANET_SCALE * (1.0 + w.water.seaLevelNorm + 0.002);
    tierGroup.add(new THREE.Mesh(
      new THREE.SphereGeometry(seaR, 48, 32),
      new THREE.MeshPhysicalMaterial({
        color: w.water.shallowColor,
        roughness: 0.16,
        metalness: 0.08,
        transparent: true,
        opacity: 0.56,
        clearcoat: 0.8
      })
    ));
  }

  if (w.atmosphere.enabled) {
    tierGroup.add(new THREE.Mesh(
      new THREE.SphereGeometry(PLANET_SCALE * 1.13, 40, 28),
      new THREE.MeshBasicMaterial({
        color: w.atmosphere.rayleighColor,
        transparent: true,
        opacity: 0.16,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    ));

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
      animatedRefs.push({ obj: cloudMesh, type: "spinY", speed: 0.065 });
    }
  }

  // Apply procedural axial tilt to planet and add its procedurally generated moons
  worldPlanetMesh.rotation.z = w.axialTilt || 0;
  const worldMoons = (state.selectedWorld?.moons || w.moons || []).map((m, mi) => {
    const mR = Math.max(0.28, Math.min(0.82, ((m.radiusKm || 850) / (w.radiusKm || 6371)) * PLANET_SCALE * 1.4));
    const orbitR = PLANET_SCALE * (1.85 + mi * 0.92);
    const mMesh = new THREE.Mesh(
      new THREE.SphereGeometry(mR, 20, 14),
      new THREE.MeshStandardMaterial({ color: m.color || "#d8dce4", roughness: 0.92, metalness: 0.04 })
    );
    tierGroup.add(mMesh);
    return { mesh: mMesh, orbitR, inclination: m.inclinationRad || 0 };
  });
  worldDynamicRefs = { moons: worldMoons };

  if (animateCam && state.navMode === "orbit") flyCameraTo([8.2, 4.2, 9.8], [0, 0, 0]);
}

/* ── Tier 6: Full 360° Spherical Planet Quadtree LOD & Continuous Star System Space ── */

function populateSkyTargetSelect() {
  const sel = $("sky-target-select");
  if (!sel || !continuousSpace) return;
  const activeId = continuousSpace.activeBody?.id;
  sel.innerHTML = continuousSpace.bodies.map((b) => {
    const tag = b.type === "moon" ? "☾ " : "● ";
    return `<option value="${escapeHtml(b.id)}" ${b.id === activeId ? "selected" : ""}>${tag}${escapeHtml(b.name)}</option>`;
  }).join("");
}

function buildSurfaceTerrainScene(animateCam) {
  const w = state.world;
  scene.background = new THREE.Color(0x010206);
  bgStars.visible = false; // Replaced by rotating 360° procedural celestial sphere & local galaxy band

  if (state.simTimeInitializedWorldId !== w.id) {
    state.simTime = computeTimeForDayPhase(state.starSystem, state.selectedWorld, w, state.simTime, "day");
    state.simTimeInitializedWorldId = w.id;
  }

  continuousSpace = createContinuousStarSystemSpace({
    starSystem: state.starSystem,
    initialPlanet: state.selectedWorld,
    config: state.config,
    names: state.names,
    galaxy: state.selectedGalaxy,
    wireframe: state.showWireframe
  });
  continuousSpace.setOnActiveBodyChange((body) => {
    state.world = body.world;
    if (body.type === "planet") state.selectedWorld = body.planetRef;
    updateViewportHud();
    populateSkyTargetSelect();
    showToast(`Entered ${body.name} (${body.type === "moon" ? "Moon" : "Planet"}) gravity well`);
  });
  tierGroup.add(continuousSpace.group);
  surfaceSkySystem = continuousSpace.skySystem;

  if (animateCam) {
    continuousSpace.placePlayerOnSurface(state.selectedWorld?.id || w.id, state.simTime, [0, 1, 0]);
    continuousSpace.updateQuadtreeMeshes(true);
    state.fpYaw = continuousSpace.fpYaw;
    state.fpPitch = continuousSpace.fpPitch;
    state.altitudeM = continuousSpace.altitudeM;
  }

  populateSkyTargetSelect();
  updateSurfaceSkyAndLighting(0);
}

function updateFirstPersonLookTarget() {
  const dir = new THREE.Vector3(
    -Math.sin(state.fpYaw) * Math.cos(state.fpPitch),
    Math.sin(state.fpPitch),
    -Math.cos(state.fpYaw) * Math.cos(state.fpPitch)
  );
  controls.target.copy(camera.position).add(dir);
  camera.lookAt(controls.target);
}

function updateSkyHudDisplay(sky) {
  if (!sky) return;
  const timeEl = $("sky-time-val");
  const seasonEl = $("sky-season-val");
  const bodiesEl = $("sky-bodies-val");
  if (timeEl) timeEl.textContent = `${sky.localTimeLabel} · ${sky.dayPhase.toUpperCase()}`;
  if (seasonEl) seasonEl.textContent = `${sky.season} (${sky.axialTiltDeg.toFixed(1)}°)`;
  if (bodiesEl) bodiesEl.textContent = `${sky.visibleHostStars}/${sky.hostStars.length}★ · ${sky.visibleMoons}/${sky.moons.length}☾ · ${sky.visibleSiblingPlanets}●`;
}

function updateSurfaceSkyAndLighting(elapsedSec = 0) {
  if (!state.starSystem || !state.world) return;

  if (state.activeTier === "surface" && continuousSpace) {
    const frame = continuousSpace.syncSceneToCamera(camera, state.simTime, elapsedSec);
    const sky = frame.sky;
    const atmoAlt = frame.atmoAltitudeFactor;
    state.surfaceSkyState = sky;
    state.altitudeM = frame.altitudeM;
    surfaceSkySystem = continuousSpace.skySystem;

    const pStar = sky.primaryStar;
    const sunElev = pStar.elevationSin;
    const dayFactor = Math.max(0, Math.min(1, (sunElev + 0.14) / 0.42));
    const twilightFactor = Math.max(0, Math.min(1, (sunElev + 0.18) / 0.22)) * (1 - Math.max(0, Math.min(1, (sunElev - 0.04) / 0.28)));

    // Primary Host Star Directional Light
    dirLight.position.set(pStar.dir[0] * 140, Math.max(6, pStar.dir[1] * 140), pStar.dir[2] * 140);
    const sunCol = new THREE.Color(pStar.color || "#fff1c8");
    const sunsetCol = new THREE.Color(0xff7e38);
    dirLight.color.copy(sunCol).lerp(sunsetCol, twilightFactor * 0.72);
    dirLight.intensity = dayFactor * 2.55 + twilightFactor * 0.65;

    // Secondary Host Star (binary/trinary) OR Brightest Moon at night
    if (sky.hostStars.length > 1 && sky.hostStars[1].elevationSin > -0.05) {
      const s2 = sky.hostStars[1];
      const f2 = Math.max(0, Math.min(1, (s2.elevationSin + 0.08) / 0.35));
      dirLight2.position.set(s2.dir[0] * 120, Math.max(6, s2.dir[1] * 120), s2.dir[2] * 120);
      dirLight2.color.set(s2.color || "#ffd099");
      dirLight2.intensity = f2 * s2.intensity * 1.35;
    } else {
      // Subtle cool moonlight fill from brightest visible moon when sun is down
      const bestMoon = sky.moons.reduce((best, m) => (m.aboveHorizon && (!best || m.phaseFraction > best.phaseFraction) ? m : best), null);
      if (bestMoon && dayFactor < 0.35) {
        dirLight2.position.set(bestMoon.dir[0] * 100, Math.max(8, bestMoon.dir[1] * 100), bestMoon.dir[2] * 100);
        dirLight2.color.set(bestMoon.color || "#c8dcff");
        dirLight2.intensity = (1 - dayFactor) * (0.14 + bestMoon.phaseFraction * 0.32);
      } else {
        dirLight2.intensity = 0.0;
      }
    }

    // Hemisphere & Ambient bounce adapt cleanly across Day -> Twilight -> Night
    const atmoCol = new THREE.Color(state.world.atmosphere.rayleighColor || "#54a8ff");
    const nightSkyCol = new THREE.Color(0x0b1428);
    hemiLight.color.copy(nightSkyCol).lerp(atmoCol, dayFactor * 0.85).lerp(sunsetCol, twilightFactor * 0.45);
    hemiLight.groundColor.setHex(dayFactor > 0.2 ? 0x1e2430 : 0x070a12);
    // Lower ambient/hemisphere fill on the surface keeps crisp directional sunlight contrast on terrain relief
    hemiLight.intensity = 0.14 + dayFactor * 0.40 + twilightFactor * 0.18;
    ambLight.color.copy(hemiLight.color);
    ambLight.intensity = 0.07 + dayFactor * 0.13;
    dirLight.intensity = dayFactor * 3.05 + twilightFactor * 0.75;

    // Gentle aerial-perspective terrain fog (clears out at night and on airless worlds!)
    if (sky.atmoParams.enabled && sky.atmoParams.densityFactor > 0.08 && atmoAlt > 0.05) {
      const fogCol = new THREE.Color(0x040710).lerp(atmoCol.clone().multiplyScalar(0.55), dayFactor).lerp(new THREE.Color(0x4a2414), twilightFactor * 0.7);
      const fogDensity = (0.00035 + (dayFactor * 0.0016 + twilightFactor * 0.0015) * Math.min(1.6, sky.atmoParams.densityFactor)) * atmoAlt;
      if (!scene.fog) scene.fog = new THREE.FogExp2(fogCol.getHex(), fogDensity);
      else {
        scene.fog.color.copy(fogCol);
        scene.fog.density = fogDensity;
      }
    } else {
      scene.fog = null;
    }
  } else if (state.activeTier === "world") {
    const sky = computePlanetSurfaceSky(state.starSystem, state.selectedWorld, state.world, state.simTime);
    state.surfaceSkyState = sky;
    // Orient World-tier sunlight & moons from shared ephemeris
    const pStar = sky.primaryStar;
    dirLight.position.set(pStar.inertialDir[0] * 36, pStar.inertialDir[1] * 36, pStar.inertialDir[2] * 36);
    dirLight.color.set(pStar.color || "#fff5e4");
    dirLight.intensity = 2.35;
    if (worldDynamicRefs && worldDynamicRefs.moons.length > 0) {
      const eph = computeStarSystemEphemeris(state.starSystem, state.simTime);
      const ep = eph.planets.find((p) => p.id === (state.selectedWorld?.id || state.world?.id));
      if (ep) {
        for (let i = 0; i < worldDynamicRefs.moons.length; i++) {
          const wm = worldDynamicRefs.moons[i];
          const em = ep.moons[i];
          if (!em) continue;
          wm.mesh.position.set(
            Math.cos(em.currentPhase) * wm.orbitR,
            Math.sin(em.currentPhase) * wm.orbitR * wm.inclination,
            Math.sin(em.currentPhase) * wm.orbitR
          );
        }
      }
    }
  }
}

/* ── Scale Transitions, First-Person 6'1", & Seamless Free-Fly ────── */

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
    if (state.quadrant && state.quadrant.cellId !== state.selectedCell.id) {
      state.quadrantSelector = null;
      state.quadrantSelectorEmpty = false;
    }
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
  } else if ((tierId === "world" || tierId === "surface") && state.selectedWorld) {
    state.world = generateWorldDetail(state.selectedWorld, state.config, state.names);
  }
  state.activeTier = tierId;
  rebuildActiveScene(true);
}

function stepUpTier() {
  const order = ["overview", "quadrant", "galaxy", "star-system", "world", "surface"];
  const idx = order.indexOf(state.activeTier);
  if (idx > 0) {
    if (state.activeTier === "surface" && state.navMode === "first-person") setNavMode("orbit");
    transitionToTier(order[idx - 1]);
  }
}

function quickTravelSelected() {
  if (state.activeTier === "overview") transitionToTier("quadrant");
  else if (state.activeTier === "quadrant") transitionToTier("galaxy");
  else if (state.activeTier === "galaxy") transitionToTier("star-system");
  else if (state.activeTier === "star-system") transitionToTier("world");
  else if (state.activeTier === "world") enterFirstPersonSurface();
  else showToast("Already standing on planetary terrain (6'1\" eye height)");
}

/* ── Unified Surface / Flight HUD Dock ────────────────────────────── */

function syncSurfaceHudDock() {
  const dock = $("surface-hud-dock");
  if (!dock) return;
  const skyVisible = state.activeTier === "surface" || state.activeTier === "world";
  dock.classList.toggle("visible", state.playMode || skyVisible);
  const bar = $("hud-action-bar");
  if (bar) bar.hidden = !state.playMode;
  const toggle = $("btn-hud-dock-toggle");
  if (toggle) {
    const collapsed = dock.classList.contains("collapsed");
    toggle.textContent = collapsed ? "SKY & TARGETS ▸" : "SKY & TARGETS ▾";
    toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
  }
  const bb = $("bottom-bar");
  if (bb) bb.style.display = (state.playMode || skyVisible) ? "none" : "";
}

function syncVisualViewportGap() {
  const vv = window.visualViewport;
  let gap = 0;
  if (vv) gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty("--vv-gap", gap.toFixed(1) + "px");
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", syncVisualViewportGap);
  window.visualViewport.addEventListener("scroll", syncVisualViewportGap);
}
window.addEventListener("resize", syncVisualViewportGap);
syncVisualViewportGap();

function setNavMode(mode) {
  state.navMode = mode;
  state.playMode = mode !== "orbit";
  controls.enabled = mode === "orbit";

  $("btn-play").classList.toggle("play-active", mode === "free-fly");
  $("btn-play").textContent = mode === "free-fly" ? "FREE-FLY ON" : "FREE-FLY";
  $("btn-walk-fp").classList.toggle("play-active", mode === "first-person");
  $("play-hud").classList.toggle("visible", state.playMode);
  $("touch-pad").classList.toggle("visible", state.playMode);
  syncSurfaceHudDock();

  if (testModeGroup) {
    disposeGroup(testModeGroup);
    scene.remove(testModeGroup);
    testModeGroup = null;
  }

  if (mode === "first-person") {
    $("play-mode-badge").textContent = `● FIRST-PERSON GROUND — ${FIRST_PERSON_EYE_HEIGHT_LABEL}`;
    $("btn-toggle-fp-fly").textContent = "LIFT OFF (FREE-FLY)";
    showToast(`First-Person Surface Mode active (${FIRST_PERSON_EYE_HEIGHT_LABEL} eye height)`);
  } else if (mode === "free-fly") {
    $("play-mode-badge").textContent = "● SEAMLESS FREE-FLY (SURFACE -> SPACE -> GALAXIES)";
    $("btn-toggle-fp-fly").textContent = "LAND (6'1\" WALK)";
    // Lightweight visual craft indicator (100% excluded from exports)
    testModeGroup = new THREE.Group();
    testModeGroup.name = "__VUE_TEST_MODE_PROP__";
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.22, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    testModeGroup.add(ring);
    scene.add(testModeGroup);
    showToast("Seamless Free-Fly active — fly freely from terrain through space & galaxies");
  } else {
    showToast("Returned to Orbit Camera");
  }
}

function enterFirstPersonSurface() {
  if (state.activeTier !== "surface") {
    state.world = generateWorldDetail(state.selectedWorld || state.world, state.config, state.names);
    state.activeTier = "surface";
    rebuildActiveScene(true);
  }
  setNavMode("first-person");
}

/* ── HUD & Breadcrumbs ────────────────────────────────────────────── */

function fmtGly(v) {
  return `${Number(v.toFixed(2))} Gly`;
}

/** Scale bar label reflecting the physical universe cube scale. */
function tierScaleLabel(tierMeta) {
  const sizeGly = Number(state.config?.universe?.sizeGly) || 1.0;
  const d = getUniverseGridDims(state.config);
  if (state.activeTier === "overview") return fmtGly(sizeGly);
  if (state.activeTier === "quadrant") {
    const mly = (sizeGly * 1000) / d.x;
    return mly >= 1000 ? fmtGly(mly / 1000) : `${Number(mly.toFixed(1))} Mly`;
  }
  return tierMeta.unitLabel;
}

function updateViewportHud() {
  const tierMeta = SCALE_TIERS.find((t) => t.id === state.activeTier) || SCALE_TIERS[0];
  $("hud-kicker").textContent = `VIEW: ${tierMeta.label}`;
  $("scale-label").textContent = tierScaleLabel(tierMeta);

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
  } else if (state.activeTier === "world") {
    $("hud-title").textContent = state.world.name;
    $("hud-sub").textContent = `${state.world.worldStyle.toUpperCase()} · g=${state.world.gravityMs2} m/s² · ${state.world.atmosphere.pressureAtm} atm`;
  } else {
    $("hud-title").textContent = `${state.world.name} — Terrain Surface`;
    $("hud-sub").textContent = `Eye Height: ${FIRST_PERSON_EYE_HEIGHT_LABEL} · ${state.world.worldStyle.toUpperCase()} · ${state.world.atmosphere.composition}`;
  }

  const crumbs = [{ tier: "overview", label: "Universe" }];
  if (state.activeTier !== "overview" && state.selectedCell) crumbs.push({ tier: "quadrant", label: state.selectedCell.quadrantCode });
  if (["galaxy", "star-system", "world", "surface"].includes(state.activeTier) && state.selectedGalaxy) crumbs.push({ tier: "galaxy", label: state.selectedGalaxy.name });
  if (["star-system", "world", "surface"].includes(state.activeTier) && state.selectedStarSystem) crumbs.push({ tier: "star-system", label: state.selectedStarSystem.name });
  if (["world", "surface"].includes(state.activeTier) && state.selectedWorld) crumbs.push({ tier: "world", label: state.selectedWorld.name });
  if (state.activeTier === "surface") crumbs.push({ tier: "surface", label: "Terrain (6'1\")" });

  breadcrumbsEl.innerHTML = crumbs.map((c, idx) => {
    const isLast = idx === crumbs.length - 1;
    const sep = idx > 0 ? '<span class="crumb-sep">›</span>' : "";
    return `${sep}<button class="crumb-btn ${isLast ? "current" : ""}" data-crumb="${c.tier}">${escapeHtml(c.label)}</button>`;
  }).join("");

  breadcrumbsEl.querySelectorAll("[data-crumb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.crumb === "surface") enterFirstPersonSurface();
      else {
        if (state.navMode === "first-person") setNavMode("orbit");
        transitionToTier(btn.dataset.crumb);
      }
    });
  });
}


/* ── Per-Tier Procedural Authoring (add / reseed / make habitable) ──── */

function findBodyRef(bodyId) {
  if (!bodyId || !state.starSystem) return null;
  for (const p of state.starSystem.planets || []) {
    if (p.id === bodyId) return { ref: p, type: "planet", planet: p };
    for (const m of p.moons || []) if (m.id === bodyId) return { ref: m, type: "moon", planet: p };
  }
  return null;
}

function currentAuthorBodyId() {
  if (state.activeTier === "surface" && continuousSpace?.activeBody?.id) return continuousSpace.activeBody.id;
  if (state.authorBodyId && findBodyRef(state.authorBodyId)) return state.authorBodyId;
  return state.selectedWorld?.id || null;
}

/** Regenerates every tier from the persistent authoring layer while keeping the current selection. */
function refreshAuthoredUniverse(opts = {}) {
  const cfg = state.config;
  getAuthoring(cfg);
  const cellId = state.selectedCell?.id;
  const galId = state.selectedGalaxy?.id;
  const sysId = state.selectedStarSystem?.id;
  const worldId = state.selectedWorld?.id;
  const activeBodyId = state.activeTier === "surface" ? continuousSpace?.activeBody?.id : null;
  state.overview = generateUniverseOverview(cfg, state.names);
  const prevGrid = state.selectedCell?.grid;
  state.selectedCell = state.overview.cells.find((c) => c.id === cellId)
    || (prevGrid && findCellAtGrid(state.overview, prevGrid.x, prevGrid.y, prevGrid.z))
    || state.overview.cells[0];
  state.quadrant = generateQuadrant(state.selectedCell, cfg, state.names);
  state.selectedGalaxy = state.quadrant.galaxies.find((g) => g.id === galId) || state.quadrant.galaxies[0];
  state.galaxy = generateGalaxy(state.selectedGalaxy, cfg, state.names);
  state.selectedStarSystem = state.galaxy.starSystems.find((x) => x.id === sysId) || state.galaxy.starSystems[0];
  state.starSystem = generateStarSystem(state.selectedStarSystem, cfg, state.names);
  const prevSel = findBodyRef(worldId);
  state.selectedWorld = prevSel ? (prevSel.type === "planet" ? prevSel.ref : prevSel.planet) : state.starSystem.planets[0];
  if (prevSel && prevSel.type === "moon") state.selectedMoon = prevSel.ref;
  else state.selectedMoon = null;
  const authorFound = state.authorBodyId ? findBodyRef(state.authorBodyId) : null;
  let detailRef = prevSel && prevSel.type === "moon" ? moonDetailRef(prevSel.ref) : state.selectedWorld;
  if (authorFound && authorFound.type === "moon" && state.activeTier !== "surface") {
    detailRef = moonDetailRef(authorFound.ref);
    state.selectedMoon = authorFound.ref;
  }
  state.world = generateWorldDetail(detailRef, cfg, state.names);
  if (state.authorBodyId && !findBodyRef(state.authorBodyId)) state.authorBodyId = null;
  rebuildActiveScene(Boolean(opts.animateCam));
  if (activeBodyId && state.activeTier === "surface" && continuousSpace && continuousSpace.bodies.some((b) => b.id === activeBodyId)) {
    continuousSpace.placePlayerOnSurface(activeBodyId, state.simTime, [0, 1, 0]);
    continuousSpace.updateQuadtreeMeshes(true);
    state.fpYaw = continuousSpace.fpYaw;
    state.fpPitch = continuousSpace.fpPitch;
    populateSkyTargetSelect();
  }
}

function moonDetailRef(m) {
  return {
    ...m,
    isMoon: true,
    moons: []
  };
}

function selectAuthorBody(bodyId) {
  const found = findBodyRef(bodyId);
  if (!found) return;
  state.authorBodyId = bodyId;
  if (state.activeTier === "surface" && continuousSpace) {
    continuousSpace.placePlayerOnSurface(bodyId, state.simTime, [0, 1, 0]);
    continuousSpace.updateQuadtreeMeshes(true);
    state.fpYaw = continuousSpace.fpYaw;
    state.fpPitch = continuousSpace.fpPitch;
    state.world = continuousSpace.activeBody.world;
    populateSkyTargetSelect();
    updateViewportHud();
    renderInspector();
    return;
  }
  if (found.type === "planet") {
    state.selectedWorld = found.ref;
    state.selectedMoon = null;
  } else {
    state.selectedWorld = found.planet;
    state.selectedMoon = found.ref;
  }
  state.world = generateWorldDetail(found.type === "moon" ? moonDetailRef(found.ref) : found.ref, state.config, state.names);
  if (state.activeTier === "world") rebuildActiveScene(false);
  else { updateViewportHud(); renderInspector(); }
}

function selectorControlsHtml() {
  const tier = state.activeTier;
  if (tier !== "overview" && tier !== "quadrant") return "";
  const cell = currentSelectorCell();
  const dims = currentSelectorDims();
  const occ = selectorCellOccupied();
  const axis = (ax) => `<div class="sel-axis">
      <button class="sel-step" data-sel-step="${ax}:-1" title="Move selector −${ax.toUpperCase()}">−${ax.toUpperCase()}</button>
      <span class="sel-axis-val">${ax.toUpperCase()} ${cell[ax]}<small>/${dims[ax] - 1}</small></span>
      <button class="sel-step" data-sel-step="${ax}:1" title="Move selector +${ax.toUpperCase()}">+${ax.toUpperCase()}</button>
    </div>`;
  const what = tier === "overview" ? "cluster" : "galaxy";
  return `<div class="sel-panel" id="selector-panel">
    <div class="sel-head"><span>SELECTOR · CELL (${cell.x}, ${cell.y}, ${cell.z})</span><span class="sel-state ${occ ? "occ" : "empty"}">${occ ? "Occupied" : "Empty"}</span></div>
    <div class="sel-axes">${axis("x")}${axis("y")}${axis("z")}</div>
    <div class="auth-note">${occ ? `Occupied region — contains ${tier === "overview" ? "a galaxy cluster" : "galaxies"}.` : `Empty region — ready to add a ${what}.`} Grid ${dims.x}×${dims.y}×${dims.z}. Tap an empty spot in the 3D view, use the steppers, or arrow keys / [ ] for Y.</div>
  </div>`;
}

function authoringPanelHtml() {
  const tier = state.activeTier;
  const cfg = state.config;
  const a = getAuthoring(cfg);
  const btn = (id, label, cls = "", title = "") => `<button class="auth-btn ${cls}" id="${id}" title="${escapeHtml(title)}">${label}</button>`;
  let title = "";
  let body = "";
  if (tier === "overview") {
    const c = state.selectedCell;
    title = `OVERVIEW · CELL ${escapeHtml(c?.displayCode || "")}`;
    body = `<div class="auth-grid">
      ${btn("auth-add-cluster", "+ ADD GALAXY CLUSTER", "add", "Add a new procedural galaxy cluster inside the selected cubic cell")}
      ${btn("auth-reseed-quadrant", "⟳ RESEED QUADRANT", "", "Fresh seed variation for the selected cubic cell / quadrant only")}
    </div>
    <div class="auth-note">Selected cell: <b>${escapeHtml(c?.name || "")}</b> · ${escapeHtml(c?.regionType || "")}${c?.addedClusterCount ? ` · +${c.addedClusterCount} added cluster(s)` : ""}${c?.reseeded ? " · reseeded" : ""}. Other cells stay untouched.</div>
    ${selectorControlsHtml()}`;
  } else if (tier === "quadrant") {
    const g = state.selectedGalaxy;
    title = `QUADRANT ${escapeHtml(state.quadrant?.quadrantCode || "")} · ${state.quadrant?.galaxies.length || 0} GALAXIES`;
    body = `<div class="auth-grid">
      ${btn("auth-add-galaxy", "+ ADD GALAXY", "add", "Procedurally generate and add a new galaxy into this quadrant")}
      ${btn("auth-reseed-galaxy", "⟳ RESEED GALAXY", "", "New seed iteration for the selected galaxy only (shape, arms, star systems, planets)")}
    </div>
    <div class="auth-note">${state.quadrantSelectorEmpty ? `Selector on empty sub-cell — <b>+ ADD GALAXY</b> places a new galaxy at its center.` : `Selected galaxy: <b>${escapeHtml(g?.name || "")}</b> · ${escapeHtml(g?.type || "")} · ${g?.arms || 0} arms${g?.added ? " · added" : ""}`}</div>
    ${selectorControlsHtml()}`;
  } else if (tier === "galaxy") {
    const s = state.selectedStarSystem;
    title = `GALAXY · ${escapeHtml(state.galaxy?.name || "")}`;
    body = `<div class="auth-grid">
      ${btn("auth-add-system", "+ ADD STAR SYSTEM", "add", "Add a new procedural star system inside this galaxy")}
      ${btn("auth-reseed-system", "⟳ RESEED STAR SYSTEM", "", "New seed variation for the selected star system only")}
    </div>
    <div class="auth-note">Selected star system: <b>${escapeHtml(s?.name || "")}</b> · ${s?.planetCount ?? 0} worlds${s?.added ? " · added" : ""}</div>`;
  } else {
    const sys = state.starSystem;
    const bodyId = currentAuthorBodyId();
    const found = findBodyRef(bodyId);
    const hab = bodyId ? isHabitable(cfg, bodyId) : false;
    const styleNow = found ? (found.type === "moon" ? (state.world?.id === bodyId ? state.world.worldStyle : found.ref.worldStyle) : found.ref.worldStyle) : "";
    const rows = [];
    for (const p of sys?.planets || []) {
      rows.push(`<div class="auth-body ${bodyId === p.id ? "active" : ""}" data-author-body="${escapeHtml(p.id)}"><span>●</span><span>${escapeHtml(p.name)}</span><span style="color:#94a3b8">${escapeHtml(p.worldStyle || "")}</span>${isHabitable(cfg, p.id) ? `<span class="auth-tag">HABITABLE</span>` : ""}</div>`);
      for (const m of p.moons || []) {
        rows.push(`<div class="auth-body moon ${bodyId === m.id ? "active" : ""}" data-author-body="${escapeHtml(m.id)}"><span>☾</span><span>${escapeHtml(m.name)}</span><span style="color:#94a3b8">${escapeHtml(m.worldStyle || "")}</span>${isHabitable(cfg, m.id) ? `<span class="auth-tag">HABITABLE</span>` : ""}</div>`);
      }
    }
    title = `${tier === "star-system" ? "STAR SYSTEM" : tier === "world" ? "WORLD" : "SURFACE"} · ${escapeHtml(sys?.name || "")}`;
    body = `<div class="auth-grid">
      ${btn("auth-reseed-system", "⟳ RESEED STAR SYSTEM", "", "New stars, planets & orbits for this system only")}
      ${btn("auth-add-planet", "+ ADD PLANET", "add", "Add a new procedural planet to this star system")}
    </div>
    <div class="auth-note" style="margin-top:4px">Select a planet or moon to author it:</div>
    <div class="auth-body-list">${rows.join("")}</div>
    <div class="auth-note">Target body: <b>${escapeHtml(found?.ref.name || bodyId || "none")}</b>${found ? ` (${found.type})` : ""}</div>
    <div class="auth-grid">
      ${btn("auth-reseed-body", "⟳ RESEED BODY", "", "Regenerate this planet or moon terrain / seed variation")}
      ${btn("auth-add-moon", "+ ADD MOON", "add", "Add a new procedural moon orbiting the selected planet")}
      ${btn("auth-add-hab-moon", "+ ADD HABITABLE MOON", "add hab", "Add a new moon and make it habitable immediately")}
      ${btn("auth-make-habitable", hab ? "✓ HABITABLE (REVERT)" : "🌱 MAKE HABITABLE", "hab" + (hab ? " on" : ""), "Lush habitable world: breathable N₂/O₂ atmosphere ~1 atm, liquid ocean, vegetation")}
    </div>
    <div class="field-row"><span class="field-label">Biome</span>
      <select class="field-select" id="auth-biome-select">
        ${[["lush", "Lush (Habitable)"], ["mesa", "Mesa"], ["volcanic", "Volcanic"], ["ice", "Ice"], ["crater", "Crater"]].map(([v, l]) => `<option value="${v}" ${styleNow === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></div>`;
  }
  const edits = Object.keys(a.seedOverrides).length + a.addedClusters.length +
    [a.addedGalaxies, a.addedSystems, a.addedPlanets, a.addedMoons].reduce((n, m) => n + Object.values(m).reduce((k, l) => k + l.length, 0), 0) +
    Object.keys(a.worldOverrides).length;
  return `<div class="insp-section" id="authoring-panel">
    <div class="insp-sec-title">TIER AUTHORING · ${title}</div>
    ${body}
    <div class="auth-note">Authoring edits saved: ${edits} (persisted in Save / Load &amp; Exports)</div>
  </div>`;
}

function bindAuthoringPanel() {
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
  on("auth-add-cluster", () => {
    const c = state.selectedCell;
    if (!c) return;
    const e = addGalaxyCluster(state.config, c.id, c.grid);
    refreshAuthoredUniverse();
    showToast(`Added galaxy cluster ${e.id} inside cell (${c.grid.x}, ${c.grid.y}, ${c.grid.z}) · ${c.displayCode}`);
  });
  on("auth-reseed-quadrant", () => {
    const c = state.selectedCell;
    if (!c) return;
    reseedEntity(state.config, c.id);
    refreshAuthoredUniverse();
    state.selectedGalaxy = state.quadrant.galaxies[0];
    showToast(`Reseeded quadrant ${c.displayCode} (${state.quadrant.galaxies.length} galaxies)`);
  });
  on("auth-add-galaxy", () => {
    const c = state.selectedCell;
    if (!c) return;
    const sc = syncQuadrantSelector();
    const dims = quadrantSubDims();
    const placement = {
      pos: [subCellCenterNorm(sc.x, dims.x), subCellCenterNorm(sc.y, dims.y), subCellCenterNorm(sc.z, dims.z)],
      subCell: [sc.x, sc.y, sc.z]
    };
    // Store under the stable coordinate key once the grid has been reshaped; otherwise legacy cell id
    const key = cellCoordKey(c.grid) || c.id;
    const e = addGalaxy(state.config, key, placement);
    state.quadrantSelectorEmpty = false;
    refreshAuthoredUniverse();
    const g = state.quadrant.galaxies.find((x) => x.id === e.id);
    if (g) {
      state.selectedGalaxy = g;
      state.quadrantSelector = { x: sc.x, y: sc.y, z: sc.z };
      state.quadrantSelectorGalaxyId = g.id;
      state.quadrantSelectorEmpty = false;
      rebuildActiveScene(false);
    }
    showToast(`Added galaxy ${g?.name || e.id} in sub-cell (${sc.x}, ${sc.y}, ${sc.z})`);
  });
  on("auth-reseed-galaxy", () => {
    const g = state.selectedGalaxy;
    if (!g) return;
    reseedEntity(state.config, g.id);
    refreshAuthoredUniverse();
    showToast(`Reseeded galaxy ${state.selectedGalaxy?.name || g.id}`);
  });
  on("auth-add-system", () => {
    const g = state.selectedGalaxy;
    if (!g) return;
    const e = addStarSystem(state.config, g.id);
    refreshAuthoredUniverse();
    const s = state.galaxy.starSystems.find((x) => x.id === e.id);
    if (s) { state.selectedStarSystem = s; renderInspector(); }
    showToast(`Added star system ${s?.name || e.id}`);
  });
  on("auth-reseed-system", () => {
    const s = state.selectedStarSystem;
    if (!s) return;
    reseedEntity(state.config, s.id);
    state.authorBodyId = null;
    refreshAuthoredUniverse();
    showToast(`Reseeded star system ${state.starSystem?.name || s.id} (${state.starSystem.planets.length} worlds)`);
  });
  on("auth-add-planet", () => {
    const s = state.selectedStarSystem;
    if (!s) return;
    const e = addPlanet(state.config, s.id);
    refreshAuthoredUniverse();
    state.authorBodyId = e.id;
    renderInspector();
    showToast(`Added planet ${findBodyRef(e.id)?.ref.name || e.id}`);
  });
  const planetForMoonAdd = () => {
    const f = findBodyRef(currentAuthorBodyId());
    return f ? f.planet : state.selectedWorld;
  };
  on("auth-add-moon", () => {
    const p = planetForMoonAdd();
    if (!p) return;
    const e = addMoon(state.config, p.id, false);
    refreshAuthoredUniverse();
    state.authorBodyId = e.id;
    renderInspector();
    showToast(`Added moon ${findBodyRef(e.id)?.ref.name || e.id} around ${p.name}`);
  });
  on("auth-add-hab-moon", () => {
    const p = planetForMoonAdd();
    if (!p) return;
    const e = addMoon(state.config, p.id, true);
    refreshAuthoredUniverse();
    state.authorBodyId = e.id;
    renderInspector();
    showToast(`Added habitable moon ${findBodyRef(e.id)?.ref.name || e.id} around ${p.name}`);
  });
  on("auth-reseed-body", () => {
    const id = currentAuthorBodyId();
    if (!id) return;
    reseedEntity(state.config, id);
    state.authorBodyId = id;
    refreshAuthoredUniverse();
    showToast(`Reseeded ${findBodyRef(id)?.ref.name || id}`);
  });
  on("auth-make-habitable", () => {
    const id = currentAuthorBodyId();
    if (!id) return;
    const was = isHabitable(state.config, id);
    makeHabitable(state.config, id, !was);
    state.authorBodyId = id;
    refreshAuthoredUniverse();
    showToast(was ? `Reverted habitability of ${findBodyRef(id)?.ref.name || id}` : `${findBodyRef(id)?.ref.name || id} is now a lush habitable world (1.0 atm, oceans)`);
  });
  const biome = $("auth-biome-select");
  if (biome) biome.addEventListener("change", (e) => {
    const id = currentAuthorBodyId();
    if (!id) return;
    setWorldStyleOverride(state.config, id, e.target.value);
    state.authorBodyId = id;
    refreshAuthoredUniverse();
    showToast(`${findBodyRef(id)?.ref.name || id} biome set to ${e.target.value}`);
  });
  inspectorEl.querySelectorAll("[data-author-body]").forEach((el) => {
    el.addEventListener("click", () => selectAuthorBody(el.dataset.authorBody));
  });
  inspectorEl.querySelectorAll("[data-sel-step]").forEach((b) => {
    b.addEventListener("click", () => {
      const [ax, dir] = b.dataset.selStep.split(":");
      const d = { x: 0, y: 0, z: 0 };
      d[ax] = Number(dir);
      nudgeSelector(d.x, d.y, d.z);
    });
  });
}

/* ── Dynamic Side Inspector Rendering (All 8 Rail Tabs) ───────────── */

function currentSelectionInfo() {
  if (state.activeTier === "overview" && state.selectedCell) {
    const c = state.selectedCell;
    if (isCellEmptyRegion(state.overview, c)) {
      return { id: c.id, title: `Empty Cell (${c.grid.x}, ${c.grid.y}, ${c.grid.z})`, name: c.name, k1: "Cell", v1: c.displayCode, k2: "Objects", v2: `${c.objectCount.toLocaleString()} · empty region`, nextLabel: "FLY INTO QUADRANT" };
    }
    return { id: c.id, title: c.displayCode, name: c.name, k1: "Depth", v1: `${c.depthMly} Mly`, k2: "Objects", v2: c.objectCount.toLocaleString(), nextLabel: "FLY INTO QUADRANT" };
  }
  if (state.activeTier === "quadrant" && state.quadrantSelectorEmpty) {
    const sc = syncQuadrantSelector();
    return { id: "", title: `Empty Cell (${sc.x}, ${sc.y}, ${sc.z})`, name: "", k1: "Sub-cell", v1: `${sc.x}, ${sc.y}, ${sc.z}`, k2: "Galaxies", v2: "0 · empty region", nextLabel: null };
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
  if (state.activeTier === "world" && state.world) {
    const w = state.world;
    return { id: w.id, title: w.name, name: w.name, k1: "Gravity", v1: `${w.gravityMs2} m/s²`, k2: "Circumf.", v2: `${w.circumferenceKm.toLocaleString()} km`, nextLabel: "LAND & WALK (6'1\")" };
  }
  if (state.world) {
    const w = state.world;
    return { id: w.id, title: `${w.name} Surface`, name: w.name, k1: "Eye Height", v1: FIRST_PERSON_EYE_HEIGHT_LABEL, k2: "Gravity", v2: `${w.gravityMs2} m/s²`, nextLabel: null };
  }
  return { id: "", title: "None", name: "", k1: "Depth", v1: "-", k2: "Objects", v2: "-", nextLabel: null };
}

function gridControlsHtml(cfg) {
  const d = getUniverseGridDims(cfg);
  const axis = (ax) => `<div class="grid-dim">
      <span class="grid-dim-label">${ax.toUpperCase()}</span>
      <div class="sel-axis">
        <button class="sel-step" data-grid-step="${ax}:-1" title="${ax.toUpperCase()} −1">−</button>
        <input class="field-input grid-dim-input" type="number" min="${GRID_DIM_MIN}" max="${GRID_DIM_MAX}" step="1" value="${d[ax]}" data-grid-axis="${ax}" aria-label="Grid ${ax.toUpperCase()}">
        <button class="sel-step" data-grid-step="${ax}:1" title="${ax.toUpperCase()} +1">+</button>
      </div>
    </div>`;
  return `<div class="grid-controls" id="grid-controls">
    <div class="field-label">Grid Dimensions (X × Y × Z) · <b id="grid-dims-readout">${d.x} × ${d.y} × ${d.z}</b></div>
    <div class="grid-dims">${axis("x")}${axis("y")}${axis("z")}</div>
    <div class="grid-quick">
      <button class="auth-btn add" id="btn-grid-expand" title="Add one cell on every axis">+1 ALL AXES (EXPAND)</button>
      <button class="auth-btn" id="btn-grid-shrink" title="Remove one cell on every axis">−1 ALL AXES</button>
      <button class="auth-btn" id="btn-grid-symmetric" title="Make Y and Z match X (symmetric cube)">SYMMETRIC CUBE</button>
    </div>
    <div class="grid-quick presets">
      ${[[4, 4, 4], [6, 6, 6], [8, 8, 8], [8, 4, 8]].map(([x, y, z]) => `<button class="preset-btn ${d.x === x && d.y === y && d.z === z ? "active" : ""}" data-grid-preset="${x},${y},${z}">${x === y && y === z ? `${x}³` : `${x}×${y}×${z}`}</button>`).join("")}
    </div>
    <div class="auth-note">${GRID_DIM_MIN}–${GRID_DIM_MAX} cells per axis. Authored clusters stay at their cell coordinates when the grid expands or reshapes.</div>
  </div>`;
}

/** Applies new grid dimensions / physical scale while preserving authored content and the selector cell. */
function applyUniverseGridChange(x, y, z, sizeGly = null) {
  const cfg = state.config;
  const prevGrid = state.selectedCell ? { ...state.selectedCell.grid } : null;
  const dims = setUniverseGridDimensions(cfg, x, y, z);
  if (sizeGly != null) setUniverseSizeGly(cfg, sizeGly);
  state.overview = generateUniverseOverview(cfg, state.names);
  if (prevGrid) {
    const c = stepSelectorCell(prevGrid, { x: 0, y: 0, z: 0 }, dims);
    state.selectedCell = findCellAtGrid(state.overview, c.x, c.y, c.z) || state.overview.cells[0];
  } else {
    state.selectedCell = state.overview.cells.find((c) => c.id === state.overview.defaultCellId) || state.overview.cells[0];
  }
  state.quadrant = generateQuadrant(state.selectedCell, cfg, state.names);
  if (!state.selectedGalaxy || state.selectedGalaxy.cellId !== state.selectedCell.id) {
    state.selectedGalaxy = state.quadrant.galaxies[0];
    state.quadrantSelector = null;
    state.quadrantSelectorEmpty = false;
  }
  state.galaxy = generateGalaxy(state.selectedGalaxy, cfg, state.names);
  if (!state.selectedStarSystem || state.selectedStarSystem.galaxyId !== state.selectedGalaxy.id) state.selectedStarSystem = state.galaxy.starSystems[0];
  state.starSystem = generateStarSystem(state.selectedStarSystem, cfg, state.names);
  if (!state.selectedWorld || state.selectedWorld.starSystemId !== state.starSystem.id) state.selectedWorld = state.starSystem.planets[0];
  state.world = generateWorldDetail(state.selectedWorld, cfg, state.names);
  rebuildActiveScene(state.activeTier === "overview");
  return dims;
}

function bindGridControls() {
  const cfg = state.config;
  const d = getUniverseGridDims(cfg);
  const apply = (x, y, z, label) => {
    const nd = applyUniverseGridChange(x, y, z);
    showToast(`${label || "Universe grid"} → ${nd.x} × ${nd.y} × ${nd.z} cells (${nd.x * nd.y * nd.z} cells)`);
  };
  inspectorEl.querySelectorAll("[data-grid-step]").forEach((b) => b.addEventListener("click", () => {
    const [ax, dir] = b.dataset.gridStep.split(":");
    const n = { ...d };
    n[ax] += Number(dir);
    apply(n.x, n.y, n.z);
  }));
  inspectorEl.querySelectorAll("[data-grid-axis]").forEach((inp) => inp.addEventListener("change", () => {
    const n = { ...d };
    n[inp.dataset.gridAxis] = parseInt(inp.value, 10);
    apply(n.x, n.y, n.z);
  }));
  inspectorEl.querySelectorAll("[data-grid-preset]").forEach((b) => b.addEventListener("click", () => {
    const [x, y, z] = b.dataset.gridPreset.split(",").map(Number);
    apply(x, y, z, "Grid preset");
  }));
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
  on("btn-grid-expand", () => apply(d.x + 1, d.y + 1, d.z + 1, "Expanded grid"));
  on("btn-grid-shrink", () => apply(d.x - 1, d.y - 1, d.z - 1, "Contracted grid"));
  on("btn-grid-symmetric", () => apply(d.x, d.x, d.x, "Symmetric cube"));
  const setScale = (v) => {
    applyUniverseGridChange(d.x, d.y, d.z, v);
    showToast(`Universe cube scale → ${cfg.universe.sizeGly} Gly`);
  };
  const sc = $("inp-univ-scale");
  if (sc) sc.addEventListener("change", (e) => setScale(parseFloat(e.target.value)));
  on("btn-scale-down", () => setScale(Number(cfg.universe.sizeGly) - 0.5));
  on("btn-scale-up", () => setScale(Number(cfg.universe.sizeGly) + 0.5));
}

function renderInspector() {
  const tab = state.activeRailTab;
  const cfg = state.config;

  if (tab === "explorer") {
    const sel = currentSelectionInfo();
    inspectorEl.innerHTML = `
      <div class="insp-header"><span>GALAXY EXPLORER</span><span>⌃</span></div>
      ${authoringPanelHtml()}` + `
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
        <button class="scale-card ${["galaxy","star-system"].includes(state.activeTier) ? "active" : ""}" data-tier="galaxy">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-28 12 12)"/></svg>
          <div>
            <div class="scale-card-title">GALAXY &amp; STARS</div>
            <div class="scale-card-sub">Isolate Galaxy<br>Solar System View</div>
          </div>
        </button>
        <button class="scale-card ${["world","surface"].includes(state.activeTier) ? "active" : ""}" data-tier="surface">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 15c4-3 8-2 11 0s5 1 7-1"/></svg>
          <div>
            <div class="scale-card-title">WORLD &amp; TERRAIN</div>
            <div class="scale-card-sub">Walkable Surface (6'1")<br>First-Person &amp; Free-Fly</div>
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
        ${gridControlsHtml(cfg)}
        <div class="field-row">
          <span class="field-label">Universe Size</span>
          <select class="field-select" id="inp-univ-size">
            ${Array.from(new Set([0.5, 1.0, 2.0, 10.0, 93.0, Number(cfg.universe.sizeGly)])).sort((a, b) => a - b).map((v) => `<option value="${v}" ${cfg.universe.sizeGly === v ? "selected" : ""}>${v.toFixed(1)} Gly³</option>`).join("")}
          </select>
        </div>
        <div class="field-row">
          <span class="field-label">Cube Scale (Gly)</span>
          <div class="seed-wrap scale-wrap">
            <button class="icon-sm-btn" id="btn-scale-down" title="Shrink physical scale by 0.5 Gly">−</button>
            <input class="field-input" id="inp-univ-scale" type="number" min="0.1" max="93" step="0.5" value="${Number(cfg.universe.sizeGly)}" title="Physical extent of the universe cube along X (0.1 – 93 Gly)">
            <button class="icon-sm-btn" id="btn-scale-up" title="Expand physical scale by 0.5 Gly">+</button>
          </div>
        </div>
        <div class="field-row">
          <span class="field-label">Cell Resolution</span>
          <select class="field-select" id="inp-cell-res">
            ${[64, 128, 256].map((r) => `<option value="${r}" ${cfg.universe.cellResolution === r ? "selected" : ""}>${r}³</option>`).join("")}
          </select>
        </div>
        <div class="field-row">
          <span class="field-label">Total Cells</span>
          <input class="field-input" readonly id="inp-total-cells" value="${(() => { const d = getUniverseGridDims(cfg); return `${(d.x * d.y * d.z).toLocaleString()} cells`; })()}" title="${(() => { const d = getUniverseGridDims(cfg); return `${d.x} × ${d.y} × ${d.z} grid cells · ${cfg.universe.totalCells.toLocaleString()} volumetric resolution cells`; })()}">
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

    inspectorEl.querySelectorAll("[data-tier]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.tier === "surface") enterFirstPersonSurface();
      else {
        if (state.navMode === "first-person") setNavMode("orbit");
        transitionToTier(b.dataset.tier);
      }
    }));
    $("inp-lod-bias").addEventListener("change", (e) => { setLodBias(cfg, e.target.value); rebuildActiveScene(false); });
    $("inp-max-dist").addEventListener("change", (e) => { cfg.lod.maxDetailDistanceLy = parseInt(e.target.value, 10) || 1000000; });
    $("inp-min-dist").addEventListener("change", (e) => { cfg.lod.minDetailDistanceLy = parseInt(e.target.value, 10) || 1000; });
    inspectorEl.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
      applyQualityPreset(cfg, b.dataset.preset);
      rebuildActiveScene(false);
      showToast(`Quality preset set to ${b.dataset.preset}`);
    }));
    $("inp-univ-size").addEventListener("change", (e) => { const d = getUniverseGridDims(cfg); applyUniverseGridChange(d.x, d.y, d.z, parseFloat(e.target.value) || 1.0); });
    bindGridControls();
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
    bindAuthoringPanel();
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
        <button class="full-btn accent" id="tool-walk">🚶 WALK TERRAIN (6'1")</button>
        <button class="full-btn" id="tool-play">${state.navMode === "free-fly" ? "EXIT FREE-FLY" : "✈ LAUNCH SEAMLESS FREE-FLY"}</button>
      </div>
      <div class="insp-section">
        <div class="insp-sec-title">CLEAN PORTABLE EXPORTS</div>
        <button class="full-btn" id="tool-exp-json">Export Manifest (.vue.json)</button>
        <button class="full-btn" id="tool-exp-usda">Export OpenUSD (.usda)</button>
        <button class="full-btn" id="tool-exp-glb">Export World Mesh (.glb)</button>
        <button class="full-btn accent" id="tool-exp-zip">Download Full Engine Bundle (.zip)</button>
      </div>
    `;
    $("tool-walk").addEventListener("click", () => enterFirstPersonSurface());
    $("tool-play").addEventListener("click", () => { setNavMode(state.navMode === "free-fly" ? "orbit" : "free-fly"); renderInspector(); });
    $("tool-exp-json").addEventListener("click", downloadManifest);
    $("tool-exp-usda").addEventListener("click", downloadOpenUSD);
    $("tool-exp-glb").addEventListener("click", downloadGLB);
    $("tool-exp-zip").addEventListener("click", downloadFullZip);
    return;
  }

  inspectorEl.innerHTML = `
    <div class="insp-header"><span>PREFERENCES</span></div>
    <div class="insp-section">
      <div class="info-kv"><span>First-Person Height:</span><b>${FIRST_PERSON_EYE_HEIGHT_LABEL}</b></div>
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
    setNavMode("orbit");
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
    authoring: serializeAuthoring(getAuthoring(state.config)),
    activeTier: state.activeTier,
    selectedCell: state.selectedCell,
    selectedGalaxy: state.selectedGalaxy,
    selectedStarSystem: state.selectedStarSystem,
    selectedWorld: state.selectedWorld,
    quadrant: state.quadrant,
    galaxy: state.galaxy,
    starSystem: state.starSystem,
    world: state.world
  };
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function slugProject() {
  return (state.config.projectName || "default-universe").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "universe";
}

function downloadManifest() {
  const manifest = buildUniverseManifest(getExportSnapshot());
  const json = JSON.stringify(manifest, null, 2);
  triggerDownload(new Blob([json], { type: "application/json" }), `${slugProject()}.vue.json`);
  showToast("Exported clean .vue.json manifest");
}

function downloadOpenUSD() {
  const usda = exportOpenUSD(getExportSnapshot());
  triggerDownload(new Blob([usda], { type: "text/plain" }), `${slugProject()}.usda`);
  showToast("Exported OpenUSD (.usda) scene hierarchy");
}

function downloadGLB() {
  const segs = Math.min(64, state.config.lod.planetSegments || 48);
  const glb = exportGLB(state.world || state.selectedWorld, segs);
  triggerDownload(new Blob([glb], { type: "model/gltf-binary" }), `${slugProject()}-world.glb`);
  showToast("Exported procedural world .glb mesh");
}

async function downloadFullZip() {
  if (typeof window.JSZip !== "function") {
    downloadManifest();
    return;
  }
  const zip = new window.JSZip();
  const slug = slugProject();
  const snap = getExportSnapshot();
  zip.file(`${slug}.vue.json`, JSON.stringify(buildUniverseManifest(snap), null, 2));
  zip.file(`${slug}.usda`, exportOpenUSD(snap));
  zip.file(`${slug}-world.glb`, exportGLB(state.world || state.selectedWorld, 40));
  const importers = generateEngineImporters(state.config.projectName);
  for (const [path, code] of Object.entries(importers)) {
    zip.file(path, code);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, `${slug}-engine-export.zip`);
  showToast("Downloaded complete clean export bundle (.zip)");
}

function saveProjectLocal() {
  const manifest = buildUniverseManifest(getExportSnapshot());
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(manifest)); } catch (_) {}
  downloadManifest();
}

function loadProjectFromFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || "{}"));
      if (data.globals) {
        state.config = createGlobalConfig({
          projectName: data.projectName || "Loaded Universe",
          ...data.globals
        });
      }
      if (data.customNames) state.names.load(data.customNames);
      const loadedAuth = data.authoring || data.globals?.authoring;
      if (loadedAuth) state.config.authoring = createAuthoringState(loadedAuth);
      state.authorBodyId = null;
      regenerateUniverse();
      showToast(`Loaded project: ${state.config.projectName}`);
    } catch (_) {
      showToast("Invalid .vue.json file");
    }
  };
  reader.readAsText(file);
}

/* ── Raycasting & First-Person / Free-Fly Look Drag ───────────────── */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hitTest(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(pickables, false);
  return hits.length > 0 ? hits[0].object : null;
}

/** Touch slop radius (CSS px) so a fingertip on a phone still lands on small clusters, stars and planets. */
const TOUCH_PICK_SLOP_PX = 22;

/**
 * Touch-tolerant pick: exact ray first, then rings of sample rays around the fingertip.
 * Returns the pickable hit on the nearest ring, or null.
 */
function hitTestTouch(clientX, clientY, slop = TOUCH_PICK_SLOP_PX) {
  const direct = hitTest(clientX, clientY);
  if (direct || !(slop > 0)) return direct;
  let best = null, bestD = Infinity;
  for (const r of [slop * 0.4, slop * 0.7, slop]) {
    const steps = r < slop * 0.5 ? 8 : 16;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + (r === slop * 0.7 ? Math.PI / 16 : 0);
      const h = hitTest(clientX + Math.cos(a) * r, clientY + Math.sin(a) * r);
      if (h && r < bestD) { best = h; bestD = r; }
    }
    if (best) break; // nearest ring wins
  }
  return best;
}

function isTouchLikePointer(type) {
  return type === "touch" || type === "pen";
}

canvas.addEventListener("pointerdown", (e) => {
  if (state.navMode !== "orbit") {
    fpDragging = true;
    fpLastX = e.clientX;
    fpLastY = e.clientY;
  }
});
window.addEventListener("pointerup", () => { fpDragging = false; });

canvas.addEventListener("pointermove", (e) => {
  if (state.navMode !== "orbit" && fpDragging) {
    const dx = e.clientX - fpLastX;
    const dy = e.clientY - fpLastY;
    fpLastX = e.clientX;
    fpLastY = e.clientY;
    state.fpYaw -= dx * 0.0045;
    state.fpPitch = Math.max(-1.42, Math.min(1.42, state.fpPitch - dy * 0.0045));
    updateFirstPersonLookTarget();
    return;
  }
  if (state.navMode !== "orbit") return;

  const hit = hitTest(e.clientX, e.clientY);
  if (hit && hit.userData?.entity) {
    const ent = hit.userData.entity;
    const label = ent.name || ent.displayCode || ent.id;
    const sub = hit.userData.pickType === "cell"
      ? `${ent.displayCode} · ${ent.objectCount} objects (double-click to enter)`
      : hit.userData.pickType === "galaxy"
        ? `${ent.type} · ${ent.diameterKly} kly (double-click to isolate)`
        : hit.userData.pickType === "star-system"
          ? `Class ${ent.spectralClass} · ${ent.planetCount} planets (double-click)`
          : hit.userData.pickType === "surface"
            ? `${ent.worldStyle} · double-click to land & walk (6'1")`
            : `${ent.worldStyle} · ${ent.orbitAU} AU (double-click to orbit)`;
    hoverTip.innerHTML = `<div>${escapeHtml(label)}</div><div class="tip-sub">${escapeHtml(sub)}</div>`;
    hoverTip.style.display = "block";
    hoverTip.style.left = `${e.offsetX + 14}px`;
    hoverTip.style.top = `${e.offsetY - 12}px`;
  } else {
    hoverTip.style.display = "none";
  }
});

let tapStart = null;
canvas.addEventListener("pointerdown", (e) => { tapStart = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, type: e.pointerType }; }, true);

function wasShortTap(e) {
  if (!tapStart) return true;
  // Fingers jitter more than a mouse; allow a little more travel for touch taps.
  const tol = isTouchLikePointer(tapStart.type) ? 16 : 7;
  return Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) <= tol;
}

/**
 * Raycasts a tap that missed every cluster/galaxy against the selector's horizontal slice plane,
 * falling back to the bounding cube faces / closest point inside the cube. Returns a cell or null.
 */
function pickGridCellFromTap(clientX, clientY) {
  const tier = state.activeTier;
  if (tier !== "overview" && tier !== "quadrant") return null;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const dims = currentSelectorDims();
  const size = tier === "overview" ? overviewGridSize() : [QUADRANT_CUBE_UNITS, QUADRANT_CUBE_UNITS, QUADRANT_CUBE_UNITS];
  const half = size.map((v) => v * 0.5);
  const cur = currentSelectorCell();
  const curCenter = tier === "overview" ? overviewCellCenter(cur) : quadrantSubCellCenterWorld(cur);
  const ray = raycaster.ray;
  const inside = (p, pad = 1e-6) => Math.abs(p.x) <= half[0] + pad && Math.abs(p.y) <= half[1] + pad && Math.abs(p.z) <= half[2] + pad;
  let p = null;
  // 1) Horizontal slice plane through the current selector cell
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -curCenter[1]);
  const hitPlane = new THREE.Vector3();
  if (ray.intersectPlane(plane, hitPlane) && inside(hitPlane)) p = hitPlane.clone();
  // 2) Bounding cube entry point
  if (!p) {
    const box = new THREE.Box3(new THREE.Vector3(-half[0], -half[1], -half[2]), new THREE.Vector3(half[0], half[1], half[2]));
    const hb = new THREE.Vector3();
    if (box.containsPoint(ray.origin)) p = ray.origin.clone();
    else if (ray.intersectBox(box, hb)) p = hb.clone();
  }
  // 3) Closest point on the ray to the cube, if it passes near the cube
  if (!p) {
    const box = new THREE.Box3(new THREE.Vector3(-half[0], -half[1], -half[2]), new THREE.Vector3(half[0], half[1], half[2]));
    const onRay = new THREE.Vector3();
    const onBox = new THREE.Vector3();
    // sample along ray for closest approach to box center
    let best = Infinity, bestP = null;
    for (let t = 0; t < 400; t += 0.5) {
      const q = ray.at(t, new THREE.Vector3());
      box.clampPoint(q, onBox);
      const d = q.distanceTo(onBox);
      if (d < best) { best = d; bestP = onBox.clone(); }
    }
    void onRay;
    const tol = Math.max(...size) * 0.08;
    if (bestP && best <= tol) p = bestP;
  }
  if (!p) return null;
  const idx = (v, h, n) => Math.max(0, Math.min(n - 1, Math.floor(((v + h) / (2 * h)) * n)));
  return {
    x: idx(p.x, half[0], dims.x),
    y: tier === "overview" || !inside(p) ? idx(p.y, half[1], dims.y) : cur.y,
    z: idx(p.z, half[2], dims.z)
  };
}

let suppressClickUntil = 0;

canvas.addEventListener("click", (e) => {
  if (state.navMode !== "orbit") return;
  if (performance.now() < suppressClickUntil) return; // click that belongs to a touch double-tap drill-down
  if (!wasShortTap(e)) return; // orbit drag, not a tap
  const touchTap = tapStart ? isTouchLikePointer(tapStart.type) : (e.pointerType ? isTouchLikePointer(e.pointerType) : false);
  const hit = touchTap ? hitTestTouch(e.clientX, e.clientY) : hitTest(e.clientX, e.clientY);
  if (!hit || !hit.userData?.entity) {
    const cell = pickGridCellFromTap(e.clientX, e.clientY);
    if (cell) {
      setSelectorCell(cell);
      const occ = selectorCellOccupied();
      showToast(`${occ ? "Selector moved to cell" : "Empty cell selected"} (${cell.x}, ${cell.y}, ${cell.z})`);
    }
    return;
  }
  const { pickType, entity } = hit.userData;
  if (pickType === "cell") {
    state.selectedCell = entity;
    placeSelectorAtCell(entity.grid);
  } else if (pickType === "galaxy") {
    state.selectedGalaxy = entity;
    state.quadrantSelector = galaxySubCell(entity);
    state.quadrantSelectorGalaxyId = entity.id;
    state.quadrantSelectorEmpty = false;
    placeSelectorAtCell(state.quadrantSelector);
  }
  else if (pickType === "star-system") state.selectedStarSystem = entity;
  else if (pickType === "world") state.selectedWorld = entity;
  renderInspector();
});

/** Selects the picked entity and flies one tier deeper. Returns true if it drilled. */
function drillIntoHit(hit) {
  if (!hit || !hit.userData?.entity) return false;
  const { pickType, entity } = hit.userData;
  if (pickType === "cell") { state.selectedCell = entity; transitionToTier("quadrant"); }
  else if (pickType === "galaxy") { state.selectedGalaxy = entity; transitionToTier("galaxy"); }
  else if (pickType === "star-system") { state.selectedStarSystem = entity; transitionToTier("star-system"); }
  else if (pickType === "world") { state.selectedWorld = entity; transitionToTier("world"); }
  else if (pickType === "surface") enterFirstPersonSurface();
  else return false;
  return true;
}

let lastSyntheticDoubleTapAt = -1e9;

canvas.addEventListener("dblclick", (e) => {
  if (state.navMode !== "orbit") return;
  // Android Chrome / desktop touch screens may still synthesize dblclick after our pointer double-tap.
  if (performance.now() - lastSyntheticDoubleTapAt < 800) return;
  const touchLike = isTouchLikePointer(e.pointerType) || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  drillIntoHit(touchLike ? hitTestTouch(e.clientX, e.clientY) : hitTest(e.clientX, e.clientY));
});

/* Custom touch double-tap drill-down.
 * iOS WebKit (Safari and Chrome for iOS) does not reliably fire dblclick for
 * touch on a canvas that OrbitControls marks touch-action: none, so two short,
 * low-movement, single-finger taps are detected from pointer events directly. */
const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_PX = 40;
const SINGLE_TAP_MAX_MS = 500;
const SINGLE_TAP_MOVE_PX = 16;
const activeTouchPointers = new Set();
let touchGestureMulti = false;
let touchDown = null;
let lastTouchTap = null; // { t, x, y, hit }

function onTouchPointerDown(e) {
  if (!isTouchLikePointer(e.pointerType)) return;
  activeTouchPointers.add(e.pointerId);
  if (activeTouchPointers.size > 1) {
    touchGestureMulti = true; // pinch / two-finger pan: never a tap
    lastTouchTap = null;
    return;
  }
  touchGestureMulti = false;
  touchDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
}

function onTouchPointerMove(e) {
  if (touchDown && e.pointerId === touchDown.id) {
    touchDown.moved = Math.max(touchDown.moved, Math.hypot(e.clientX - touchDown.x, e.clientY - touchDown.y));
  }
}

function onTouchPointerEnd(e, cancelled) {
  if (!isTouchLikePointer(e.pointerType)) return;
  if (!activeTouchPointers.has(e.pointerId)) return;
  activeTouchPointers.delete(e.pointerId);
  const down = touchDown;
  if (activeTouchPointers.size > 0) return; // wait for all fingers to lift
  const multi = touchGestureMulti;
  touchGestureMulti = false;
  touchDown = null;
  if (cancelled || multi || !down || down.id !== e.pointerId) { lastTouchTap = null; return; }
  if (state.navMode !== "orbit") { lastTouchTap = null; return; }
  const now = performance.now();
  if (now - down.t > SINGLE_TAP_MAX_MS || down.moved > SINGLE_TAP_MOVE_PX) { lastTouchTap = null; return; }
  const x = e.clientX, y = e.clientY;
  const prev = lastTouchTap;
  if (prev && now - prev.t <= DOUBLE_TAP_MS && Math.hypot(x - prev.x, y - prev.y) <= DOUBLE_TAP_PX) {
    lastTouchTap = null;
    let hit = hitTestTouch(x, y) || hitTestTouch(prev.x, prev.y);
    // Finger shifted off the asset between taps: fall back to what the first tap landed on.
    if (!hit && prev.hit) hit = prev.hit;
    if (hit && drillIntoHit(hit)) {
      lastSyntheticDoubleTapAt = performance.now();
      suppressClickUntil = performance.now() + 600;
      hoverTip.style.display = "none";
    }
    return;
  }
  lastTouchTap = { t: now, x, y, hit: hitTestTouch(x, y) };
}

canvas.addEventListener("pointerdown", onTouchPointerDown, true);
canvas.addEventListener("pointermove", onTouchPointerMove, true);
canvas.addEventListener("pointerup", (e) => onTouchPointerEnd(e, false), true);
canvas.addEventListener("pointercancel", (e) => onTouchPointerEnd(e, true), true);
window.addEventListener("pointerup", (e) => { if (e.target !== canvas) onTouchPointerEnd(e, false); }, true);

/* ── UI & Touch Pad Wire-Up ───────────────────────────────────────── */

document.querySelectorAll(".rail-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".rail-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.activeRailTab = btn.dataset.tab;
    renderInspector();
  });
});

document.querySelectorAll("#touch-pad [data-key]").forEach((btn) => {
  const code = btn.dataset.key;
  const down = (e) => { e.preventDefault(); keysPressed.add(code); };
  const up = (e) => { e.preventDefault(); keysPressed.delete(code); };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("pointerleave", up);
});

$("project-select").addEventListener("change", (e) => {
  if (e.target.value === "New Custom Project") {
    const custom = prompt("New Project Name:", "My Visible Universe");
    if (custom && custom.trim()) {
      const opt = document.createElement("option");
      opt.value = custom.trim();
      opt.textContent = `Project: ${custom.trim()}`;
      e.target.insertBefore(opt, e.target.lastElementChild);
      e.target.value = custom.trim();
      state.config.projectName = custom.trim();
      state.config.universe.seed = randomSeedString();
      regenerateUniverse();
    } else {
      e.target.value = state.config.projectName;
    }
  } else {
    state.config.projectName = e.target.value;
    showToast(`Switched to ${state.config.projectName}`);
  }
});

$("btn-save").addEventListener("click", saveProjectLocal);
$("btn-load").addEventListener("click", () => $("file-load-input").click());
$("file-load-input").addEventListener("change", (e) => {
  if (e.target.files?.[0]) loadProjectFromFile(e.target.files[0]);
  e.target.value = "";
});
$("btn-hud-dock-toggle")?.addEventListener("click", () => {
  $("surface-hud-dock")?.classList.toggle("collapsed");
  syncSurfaceHudDock();
});
$("btn-walk-fp").addEventListener("click", () => {
  if (state.navMode === "first-person") setNavMode("orbit");
  else enterFirstPersonSurface();
});
$("btn-play").addEventListener("click", () => {
  setNavMode(state.navMode === "free-fly" ? "orbit" : "free-fly");
});
$("btn-toggle-fp-fly").addEventListener("click", () => {
  if (state.navMode === "first-person") setNavMode("free-fly");
  else enterFirstPersonSurface();
});
$("btn-exit-play").addEventListener("click", () => setNavMode("orbit"));
$("play-speed-slider").addEventListener("input", (e) => {
  state.playSpeed = parseFloat(e.target.value);
  $("play-speed-val").textContent = `${state.playSpeed.toFixed(1)}×`;
});
$("btn-export").addEventListener("click", () => $("modal-export").classList.add("open"));
$("btn-settings").addEventListener("click", () => document.querySelector('.rail-btn[data-tab="preferences"]')?.click());
$("btn-docs").addEventListener("click", () => $("modal-docs").classList.add("open"));
$("btn-help").addEventListener("click", () => $("modal-docs").classList.add("open"));

function setSimTimeRate(rate) {
  state.simTimeRate = Number(rate) || 0;
  state.simPaused = state.simTimeRate === 0;
  document.querySelectorAll("#sky-hud [data-sim-rate]").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.simRate) === state.simTimeRate);
  });
}

function jumpDayPhase(phase) {
  if (!state.starSystem || !state.world) return;
  state.simTime = computeTimeForDayPhase(state.starSystem, state.selectedWorld, state.world, state.simTime, phase);
  updateSurfaceSkyAndLighting(performance.now() * 0.001);
  updateSkyHudDisplay(state.surfaceSkyState);
}

document.querySelectorAll("#sky-hud [data-sim-rate]").forEach((btn) => {
  btn.addEventListener("click", () => setSimTimeRate(Number(btn.dataset.simRate)));
});

document.querySelectorAll("#sky-hud [data-day-phase]").forEach((btn) => {
  btn.addEventListener("click", () => jumpDayPhase(btn.dataset.dayPhase));
});

$("btn-sky-flyto")?.addEventListener("click", () => {
  const id = $("sky-target-select")?.value;
  if (!id) return;
  if (state.activeTier !== "surface") enterFirstPersonSurface();
  if (continuousSpace) {
    setNavMode("free-fly");
    continuousSpace.startAutopilotTo(id);
    showToast("Autopilot engaged — flying through continuous space");
  }
});

$("btn-sky-land")?.addEventListener("click", () => {
  const id = $("sky-target-select")?.value;
  if (state.activeTier !== "surface") enterFirstPersonSurface();
  if (continuousSpace) {
    continuousSpace.placePlayerOnSurface(id || continuousSpace.activeBody.id, state.simTime, [0, 1, 0]);
    continuousSpace.updateQuadtreeMeshes(true);
    state.fpYaw = continuousSpace.fpYaw;
    state.fpPitch = continuousSpace.fpPitch;
    setNavMode("first-person");
    showToast(`Landed at 6'1" (1.854 m) on ${continuousSpace.activeBody.name}`);
  }
});

document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => $(btn.dataset.close).classList.remove("open"));
});
document.querySelectorAll(".modal-backdrop").forEach((m) => {
  m.addEventListener("click", (e) => { if (e.target === m) m.classList.remove("open"); });
});

$("exp-json").addEventListener("click", downloadManifest);
$("exp-usda").addEventListener("click", downloadOpenUSD);
$("exp-glb").addEventListener("click", downloadGLB);
$("exp-zip").addEventListener("click", downloadFullZip);

$("cam-mode").addEventListener("change", (e) => {
  setNavMode("orbit");
  const m = e.target.value;
  if (m === "top") flyCameraTo([0, 28, 0.01], [0, 0, 0]);
  else if (m === "side") flyCameraTo([28, 0.5, 0], [0, 0, 0]);
  else if (m === "iso") flyCameraTo([20, 20, 20], [0, 0, 0]);
  else flyCameraTo([17.5, 12.5, 21.5], [0, 0, 0]);
});

$("btn-toggle-grid").addEventListener("click", (e) => {
  state.showGrid = !state.showGrid;
  e.currentTarget.classList.toggle("active", state.showGrid);
  if (gridLinesRef) gridLinesRef.visible = state.showGrid;
});
$("btn-toggle-wire").addEventListener("click", (e) => {
  state.showWireframe = !state.showWireframe;
  if (continuousSpace) continuousSpace.setWireframe(state.showWireframe);
  e.currentTarget.classList.toggle("active", state.showWireframe);
  rebuildActiveScene(false);
});
$("btn-toggle-dust").addEventListener("click", (e) => {
  state.showDust = !state.showDust;
  e.currentTarget.classList.toggle("active", state.showDust);
  if (dustGroupRef) dustGroupRef.visible = state.showDust;
});

document.querySelectorAll(".rtool-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".rtool-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tool = btn.dataset.tool;
    state.activeTool = tool;
    if (tool === "focus") flyCameraTo([camera.position.x * 0.72, camera.position.y * 0.72, camera.position.z * 0.72], [0, 0, 0], 450);
    else if (tool === "zoom") flyCameraTo([camera.position.x * 0.58, camera.position.y * 0.58, camera.position.z * 0.58], controls.target.toArray(), 400);
    else if (tool === "pan") { controls.mouseButtons.LEFT = THREE.MOUSE.PAN; showToast("Left-drag set to Pan"); }
    else if (tool === "rotate") { controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE; state.autoRotate = !state.autoRotate; showToast(state.autoRotate ? "Auto-Rotate ON" : "Auto-Rotate OFF"); }
    if (tool !== "pan") controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  });
});

$("btn-reset-view").addEventListener("click", () => {
  state.autoRotate = false;
  setNavMode("orbit");
  if (state.activeTier === "surface") transitionToTier("world");
  else flyCameraTo([17.5, 12.5, 21.5], [0, 0, 0]);
});

window.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
  keysPressed.add(e.code);
  if (e.code === "KeyR") $("btn-reset-view").click();
  if (e.code === "Escape") stepUpTier();
  if ((state.activeTier === "overview" || state.activeTier === "quadrant") && state.navMode === "orbit" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const nudges = {
      ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0],
      ArrowDown: [0, 0, 1], ArrowUp: [0, 0, -1],
      PageUp: [0, 1, 0], PageDown: [0, -1, 0],
      BracketRight: [0, 1, 0], BracketLeft: [0, -1, 0]
    };
    const n = nudges[e.code];
    if (n) {
      e.preventDefault();
      nudgeSelector(n[0], n[1], n[2]);
    }
  }
});
window.addEventListener("keyup", (e) => keysPressed.delete(e.code));

/* ── Gamepad Polling Helper ───────────────────────────────────────── */

function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp || !gp.connected) continue;
    const dz = (v) => (Math.abs(v) > 0.14 ? v : 0);
    return {
      connected: true,
      id: gp.id.slice(0, 12),
      moveX: dz(gp.axes[0] || 0),
      moveZ: dz(gp.axes[1] || 0),
      lookX: dz(gp.axes[2] || 0),
      lookY: dz(gp.axes[3] || 0),
      up: Boolean(gp.buttons[0]?.pressed || gp.buttons[7]?.pressed),
      down: Boolean(gp.buttons[1]?.pressed || gp.buttons[6]?.pressed)
    };
  }
  return { connected: false, id: "NONE", moveX: 0, moveZ: 0, lookX: 0, lookY: 0, up: false, down: false };
}

/* ── Live 3D XYZ Orientation Axis Gizmo ───────────────────────────── */

function drawAxisGizmo() {
  const w = gizmoCanvas.width;
  const h = gizmoCanvas.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  gizmoCtx.clearRect(0, 0, w, h);

  const invQ = camera.quaternion.clone().invert();
  const axes = [
    { vec: new THREE.Vector3(1, 0, 0), label: "X", color: "#f87171" },
    { vec: new THREE.Vector3(0, 1, 0), label: "Y", color: "#4ade80" },
    { vec: new THREE.Vector3(0, 0, 1), label: "Z", color: "#38bdf8" }
  ];
  axes.forEach((a) => a.vec.applyQuaternion(invQ));
  axes.sort((a, b) => a.vec.z - b.vec.z);

  for (const a of axes) {
    const ex = cx + a.vec.x * 40;
    const ey = cy - a.vec.y * 40;
    gizmoCtx.strokeStyle = a.color;
    gizmoCtx.lineWidth = 2.4;
    gizmoCtx.beginPath();
    gizmoCtx.moveTo(cx, cy);
    gizmoCtx.lineTo(ex, ey);
    gizmoCtx.stroke();

    gizmoCtx.fillStyle = a.color;
    gizmoCtx.font = "bold 18px Inter, sans-serif";
    gizmoCtx.textAlign = "center";
    gizmoCtx.textBaseline = "middle";
    gizmoCtx.fillText(a.label, cx + a.vec.x * 52, cy - a.vec.y * 52);
  }
}

/* ── Resize & Main Render Loop ────────────────────────────────────── */

function handleResize() {
  const wrap = $("viewport-wrap");
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener("resize", handleResize);
handleResize();

let lastTime = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (camAnim && state.navMode === "orbit") {
    const t = Math.min(1, (now - camAnim.startTime) / camAnim.duration);
    const ease = 1 - Math.pow(1 - t, 3);
    camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
    controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
    if (t >= 1) camAnim = null;
  }

  // First-Person Ground (6'1") & Seamless Free-Fly + Gamepad Controller
  if (state.navMode !== "orbit") {
    const gp = pollGamepad();
    $("play-pad-val").textContent = gp.connected ? gp.id : "NONE";

    if (gp.lookX || gp.lookY) {
      state.fpYaw -= gp.lookX * 2.1 * dt;
      state.fpPitch = Math.max(-1.42, Math.min(1.42, state.fpPitch - gp.lookY * 1.6 * dt));
    }

    const fwd = new THREE.Vector3(-Math.sin(state.fpYaw), 0, -Math.cos(state.fpYaw)).normalize();
    const fwd3D = new THREE.Vector3(
      -Math.sin(state.fpYaw) * Math.cos(state.fpPitch),
      Math.sin(state.fpPitch),
      -Math.cos(state.fpYaw) * Math.cos(state.fpPitch)
    ).normalize();
    const right = new THREE.Vector3(Math.cos(state.fpYaw), 0, -Math.sin(state.fpYaw)).normalize();

    const moveF = (keysPressed.has("KeyW") || keysPressed.has("ArrowUp") ? 1 : 0)
      - (keysPressed.has("KeyS") || keysPressed.has("ArrowDown") ? 1 : 0)
      - gp.moveZ;
    const moveR = (keysPressed.has("KeyD") || keysPressed.has("ArrowRight") ? 1 : 0)
      - (keysPressed.has("KeyA") || keysPressed.has("ArrowLeft") ? 1 : 0)
      + gp.moveX;
    const moveU = (keysPressed.has("Space") || keysPressed.has("KeyE") || gp.up ? 1 : 0)
      - (keysPressed.has("ShiftLeft") || keysPressed.has("ShiftRight") || keysPressed.has("KeyQ") || gp.down ? 1 : 0);

    if (state.activeTier === "surface" && continuousSpace) {
      // Unified Floating-Origin 360° Spherical Walking (6'1") & Seamless Surface <-> Atmosphere <-> Space Free-Fly!
      continuousSpace.fpYaw = state.fpYaw;
      continuousSpace.fpPitch = state.fpPitch;
      if (moveF || moveR || moveU) continuousSpace.cancelAutopilot();
      continuousSpace.stepMotion({
        dt,
        navMode: state.navMode,
        moveF,
        moveR,
        moveU,
        playSpeed: state.playSpeed,
        simTimeSec: state.simTime
      });
      state.altitudeM = continuousSpace.altitudeM;
    } else {
      // Seamless Free-Fly across map/space tiers
      const flySpeed = 12.0 * state.playSpeed * dt;
      camera.position.addScaledVector(fwd3D, moveF * flySpeed);
      camera.position.addScaledVector(right, moveR * flySpeed);
      camera.position.y += moveU * flySpeed;

      const distFromOrigin = camera.position.length();
      state.altitudeM = distFromOrigin * 1000;
      if (distFromOrigin > 48 && state.activeTier !== "overview") {
        const order = ["overview", "quadrant", "galaxy", "star-system", "world"];
        const idx = order.indexOf(state.activeTier);
        if (idx > 0) {
          transitionToTier(order[idx - 1]);
          camera.position.set(0, 8, 16);
          showToast(`Entered ${order[idx - 1].toUpperCase()} scale`);
        }
      }
      updateFirstPersonLookTarget();
    }

    if (testModeGroup) {
      testModeGroup.position.copy(camera.position).addScaledVector(fwd3D, 3.2);
      testModeGroup.quaternion.copy(camera.quaternion);
    }

    const gVal = (state.activeTier === "world" || state.activeTier === "surface") && state.world ? state.world.gravityMs2 : 0.0;
    const pVal = (state.activeTier === "world" || state.activeTier === "surface") && state.world ? state.world.atmosphere.pressureAtm : 0.0;
    $("play-grav-val").textContent = `${gVal.toFixed(2)} m/s²`;
    $("play-pres-val").textContent = `${pVal.toFixed(2)} atm`;
    $("play-alt-val").textContent = state.altitudeM < 1000 ? `${state.altitudeM.toFixed(2)} m` : `${(state.altitudeM / 1000).toFixed(1)} km`;
    $("play-lod-val").textContent = state.liveLod.label;
  } else {
    if (state.activeTier === "surface" && continuousSpace) {
      continuousSpace.stepMotion({ dt, navMode: "orbit", moveF: 0, moveR: 0, moveU: 0, playSpeed: state.playSpeed, simTimeSec: state.simTime });
    } else {
      controls.autoRotate = state.autoRotate;
      controls.autoRotateSpeed = 0.85;
      controls.update();
    }
  }

  // Shared Continuous Real-Time Simulation Clock (Orbits, Planet Rotation, Moons, Seasons)
  const orbitalMul = state.config.physics.orbitalTimeScale || 1.0;
  if (!state.simPaused && state.simTimeRate > 0) {
    state.simTime += dt * state.simTimeRate * orbitalMul;
  }

  // Selector boxes stay strictly axis-aligned with the cubic grid
  alignSelector();

  // Scene Animations
  const timeScale = state.simPaused ? 0 : orbitalMul;
  for (const ref of animatedRefs) {
    if (ref.type === "spinY") {
      ref.obj.rotation.y += ref.speed * dt * timeScale;
    } else if (ref.type === "orbit") {
      ref.phase += ref.speed * dt * timeScale;
      ref.mesh.position.set(
        Math.cos(ref.phase) * ref.orbitR,
        Math.sin(ref.phase) * ref.orbitR * ref.tilt,
        Math.sin(ref.phase) * ref.orbitR
      );
    }
  }

  if (state.activeTier === "star-system" && state.starSystem) {
    // Advance star system view using the shared ephemeris clock (visual boost when rate=1 so orbits gently glide)
    const visualSim = state.simTimeRate === 1 ? state.simTime * 18000 : state.simTime;
    updateStarSystemPositions(computeStarSystemEphemeris(state.starSystem, visualSim));
  } else if (state.activeTier === "surface" || state.activeTier === "world") {
    updateSurfaceSkyAndLighting(now * 0.001);
  }

  // Live Auto-LOD & Auto-Tessellation Evaluation
  if (state.activeTier === "surface") {
    const altLod = computeAltitudeLOD(state.altitudeM, state.world?.radiusKm || 6371, state.config);
    state.liveLod = { level: altLod.level, label: altLod.label, detailFactor: altLod.detailFactor, segments: altLod.segments };
  } else {
    const targetR = state.activeTier === "world" ? 4.5 : 10.0;
    const dist = camera.position.distanceTo(controls.target);
    const lodRes = computeAutoLOD(dist, targetR, state.config);
    const tess = computeAutoTessellation(lodRes, targetR, state.config);
    state.liveLod = { ...lodRes, segments: tess.segments };

    if (state.activeTier === "world" && worldPlanetMesh && Math.abs(tess.segments - worldLastSegments) >= 8) {
      worldLastSegments = tess.segments;
      const nextGeo = buildWorldPlanetMesh(tess.segments);
      worldPlanetMesh.geometry.dispose();
      worldPlanetMesh.geometry = nextGeo;
    }
  }

  renderer.render(scene, camera);
  drawAxisGizmo();

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    const fps = Math.round(fpsFrames / fpsAccum);
    $("stat-fps").textContent = String(fps);
    const memMb = performance.memory ? Math.round(performance.memory.usedJSHeapSize / (1024 * 1024)) : 48;
    $("stat-mem").textContent = `${memMb} MB`;
    const lodEl = $("info-lod-val");
    if (lodEl) lodEl.textContent = state.liveLod.label;
    if (state.surfaceSkyState && (state.activeTier === "surface" || state.activeTier === "world")) {
      updateSkyHudDisplay(state.surfaceSkyState);
    }
    fpsFrames = 0;
    fpsAccum = 0;
  }
}

/* ── Boot Starter Universe Immediately ────────────────────────────── */

window.__VUE_ENGINE__ = {
  get state() { return state; },
  get controls() { return controls; },
  get renderer() { return renderer; },
  get camera() { return camera; },
  get pickables() { return pickables; },
  get surfaceSkySystem() { return surfaceSkySystem; },
  get continuousSpace() { return continuousSpace; },
  get MAP_TIERS() { return Array.from(MAP_TIERS); },
  setSimTime(sec) { state.simTime = Number(sec) || 0; updateSurfaceSkyAndLighting(performance.now() * 0.001); updateSkyHudDisplay(state.surfaceSkyState); },
  setSimTimeRate,
  jumpDayPhase,
  transitionToTier,
  enterFirstPersonSurface,
  get highlight() { return highlightMeshRef; },
  get gridLines() { return gridLinesRef; },
  get tierGroup() { return tierGroup; },
  get camera() { return camera; },
  setSelectorCell,
  nudgeSelector,
  currentSelectorCell,
  applyUniverseGridChange
};

regenerateUniverse();
requestAnimationFrame(animate);

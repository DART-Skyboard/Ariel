import { createAuthoringState } from "./authoring.js";
/**
 * Visible Universe Engine — Global Engine Function & Variable Framework
 * Unified global registry governing Auto-LOD, Auto-Tessellation, Volumetric Universe,
 * Lighting/GI, Atmosphere/Fluid/Physics, Shader features, and Procedural Plugins.
 *
 * Pure ES module; aligns cleanly with JOTS v389 terrain-lod & worldstyle parameter contracts
 * while maintaining zero JOTS coupling.
 */

import { clamp, radicalCircumference } from "./prng.js";

export const FIRST_PERSON_EYE_HEIGHT_M = 1.854;
export const FIRST_PERSON_EYE_HEIGHT_LABEL = "6'1\" (1.854 m)";

export const SCALE_TIERS = Object.freeze([
  { id: "overview",    index: 0, label: "OVERVIEW",     title: "Galaxy Cluster (All)", subtitle: "Volumetric Universe View", unitLabel: "1 Gly",     unitMeters: 9.461e24 },
  { id: "quadrant",    index: 1, label: "QUADRANT",     title: "Quadrant Region",      subtitle: "Galaxy Cluster Region",    unitLabel: "125 Mly",   unitMeters: 1.183e24 },
  { id: "galaxy",      index: 2, label: "GALAXY",       title: "Isolate Galaxy",       subtitle: "Solar System View",        unitLabel: "25 kly",    unitMeters: 2.365e20 },
  { id: "star-system", index: 3, label: "SOLAR SYSTEM", title: "Star System",          subtitle: "Orbital & Asteroid View",  unitLabel: "10 AU",     unitMeters: 1.496e12 },
  { id: "world",       index: 4, label: "WORLD",        title: "Planetary Orbit",      subtitle: "Atmosphere & Planet LOD",  unitLabel: "10,000 km", unitMeters: 1.0e7 },
  { id: "surface",     index: 5, label: "SURFACE",      title: "Walkable Terrain (6'1\")", subtitle: "First-Person & Free-Fly", unitLabel: "100 m", unitMeters: 100 }
]);

export const QUALITY_PRESETS = Object.freeze({
  LOW: {
    id: "LOW",
    lodBias: "performance",
    lodBiasFactor: 0.65,
    maxLodLevel: 2,
    maxTessellation: 24,
    planetSegments: 32,
    particleScale: 0.55,
    shadowCascades: 1,
    shadowMapSize: 512,
    giBounces: 1,
    volumetricSteps: 8,
    reflectionQuality: "low"
  },
  MEDIUM: {
    id: "MEDIUM",
    lodBias: "balanced",
    lodBiasFactor: 1.0,
    maxLodLevel: 3,
    maxTessellation: 48,
    planetSegments: 48,
    particleScale: 1.0,
    shadowCascades: 2,
    shadowMapSize: 1024,
    giBounces: 2,
    volumetricSteps: 16,
    reflectionQuality: "medium"
  },
  HIGH: {
    id: "HIGH",
    lodBias: "quality",
    lodBiasFactor: 1.45,
    maxLodLevel: 4,
    maxTessellation: 72,
    planetSegments: 64,
    particleScale: 1.45,
    shadowCascades: 3,
    shadowMapSize: 2048,
    giBounces: 3,
    volumetricSteps: 24,
    reflectionQuality: "high"
  },
  ULTRA: {
    id: "ULTRA",
    lodBias: "ultra",
    lodBiasFactor: 2.0,
    maxLodLevel: 5,
    maxTessellation: 96,
    planetSegments: 96,
    particleScale: 2.0,
    shadowCascades: 4,
    shadowMapSize: 4096,
    giBounces: 4,
    volumetricSteps: 36,
    reflectionQuality: "ultra"
  }
});

export const LOD_BIAS_FACTORS = Object.freeze({
  performance: 0.65,
  balanced: 1.0,
  quality: 1.45,
  ultra: 2.0
});

export const DEFAULT_PLUGINS = Object.freeze([
  { id: "cosmic-web-core",         name: "Cosmic Web Filaments",       tier: "overview",    enabled: true,  version: "1.0.0", description: "Generates 3D volumetric galaxy clusters, filaments, and void regions." },
  { id: "spiral-galaxy-gen",       name: "Volumetric Galaxy Forge",    tier: "galaxy",      enabled: true,  version: "1.0.0", description: "Spiral, barred, elliptical, and irregular galaxies with interstellar dust clouds." },
  { id: "kepler-star-system",      name: "Kepler Orbital & Belts",     tier: "star-system", enabled: true,  version: "1.0.0", description: "Spectral stars, planets, moons, asteroid belts, and comets." },
  { id: "terrain-erosion-lod",     name: "Auto-LOD & Tessellation",    tier: "world",       enabled: true,  version: "1.0.0", description: "3D spherical heightfield, ridged mountains, craters, mesas, and chunked LOD." },
  { id: "strict-sea-level-water",  name: "Strict Sea-Level Ocean",     tier: "world",       enabled: true,  version: "1.0.0", description: "Depth-graded water basins, shoreline foam, and fluid wave spectra." },
  { id: "volumetric-atmosphere",   name: "Volumetric Atmosphere & GI", tier: "world",       enabled: true,  version: "1.0.0", description: "Rayleigh/Mie scattering, cloud decks, gas velocities, mist, and shadows." }
]);

export function createGlobalConfig(overrides = {}) {
  const cellRes = overrides.universe?.cellResolution ?? 128;
  const presetKey = (overrides.lod?.qualityPreset || "MEDIUM").toUpperCase();
  const preset = QUALITY_PRESETS[presetKey] || QUALITY_PRESETS.MEDIUM;

  const base = {
    projectName: overrides.projectName || "Default Universe",
    lod: {
      bias: preset.lodBias,
      biasFactor: preset.lodBiasFactor,
      maxDetailDistanceLy: 1000000,
      minDetailDistanceLy: 1000,
      qualityPreset: preset.id,
      autoLod: true,
      autoTessellation: true,
      maxLodLevel: preset.maxLodLevel,
      maxTessellation: preset.maxTessellation,
      planetSegments: preset.planetSegments,
      skirtDropRatio: 0.14,
      ...(overrides.lod || {})
    },
    universe: {
      sizeGly: 1.0,
      cellResolution: cellRes,
      totalCells: cellRes * cellRes * cellRes,
      macroGridDivisions: 8,
      seed: "VU-7G4K-92LM",
      filamentDensity: 0.62,
      clusterThreshold: 0.66,
      voidThreshold: 0.28,
      ...(overrides.universe || {})
    },
    lighting: {
      giIntensity: 1.15,
      giBounces: preset.giBounces,
      sunIntensity: 2.35,
      ambientFill: 0.35,
      shadowCascades: preset.shadowCascades,
      shadowMapSize: preset.shadowMapSize,
      reflectionQuality: preset.reflectionQuality,
      bloomStrength: 0.65,
      exposure: 1.08,
      ...(overrides.lighting || {})
    },
    atmosphere: {
      enabled: true,
      volumetricClouds: true,
      dustClouds: true,
      interstellarNebulae: true,
      rayleighScale: 1.0,
      mieScale: 0.85,
      mistDensity: 0.28,
      fogFalloff: 0.015,
      volumetricSteps: preset.volumetricSteps,
      ...(overrides.atmosphere || {})
    },
    physics: {
      gravityScale: 1.0,
      atmosphericPressureScale: 1.0,
      gasVelocityScale: 1.0,
      fluidDynamicsQuality: preset.id,
      windTurbulence: 0.45,
      orbitalTimeScale: 1.0,
      ...(overrides.physics || {})
    },
    shaders: {
      pbrEnabled: true,
      sssEnabled: true,
      normalMicroDetail: true,
      waterCaustics: true,
      deformationSystem: true,
      vegetationDensity: 0.65,
      ...(overrides.shaders || {})
    },
    plugins: DEFAULT_PLUGINS.map((p) => ({ ...p }))
  };

  // Persistent per-tier procedural authoring layer (seed overrides, added entities, world traits)
  base.authoring = createAuthoringState(overrides.authoring || {});

  // Resizable universe cube grid: X × Y × Z cell dimensions (default macroGridDivisions³ = 8³)
  const gridFallback = Math.max(2, Math.min(16, Math.round(Number(base.universe.macroGridDivisions) || 8)));
  const gd = (v) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && v != null ? Math.max(2, Math.min(16, n)) : gridFallback;
  };
  base.universe.gridX = gd(base.universe.gridX);
  base.universe.gridY = gd(base.universe.gridY);
  base.universe.gridZ = gd(base.universe.gridZ);
  base.universe.gridCellCount = base.universe.gridX * base.universe.gridY * base.universe.gridZ;

  base.universe.totalCells =
    base.universe.cellResolution * base.universe.cellResolution * base.universe.cellResolution;
  return base;
}

export function applyQualityPreset(config, presetName) {
  const key = String(presetName || "MEDIUM").toUpperCase();
  const preset = QUALITY_PRESETS[key] || QUALITY_PRESETS.MEDIUM;
  config.lod.qualityPreset = preset.id;
  config.lod.bias = preset.lodBias;
  config.lod.biasFactor = preset.lodBiasFactor;
  config.lod.maxLodLevel = preset.maxLodLevel;
  config.lod.maxTessellation = preset.maxTessellation;
  config.lod.planetSegments = preset.planetSegments;
  config.lighting.shadowCascades = preset.shadowCascades;
  config.lighting.shadowMapSize = preset.shadowMapSize;
  config.lighting.giBounces = preset.giBounces;
  config.lighting.reflectionQuality = preset.reflectionQuality;
  config.atmosphere.volumetricSteps = preset.volumetricSteps;
  config.physics.fluidDynamicsQuality = preset.id;
  return config;
}

export function setLodBias(config, biasKey) {
  const key = String(biasKey || "balanced").toLowerCase();
  const factor = LOD_BIAS_FACTORS[key] ?? 1.0;
  config.lod.bias = key in LOD_BIAS_FACTORS ? key : "balanced";
  config.lod.biasFactor = factor;
  return config;
}

export function setCellResolution(config, resolution) {
  const res = clamp(Math.round(Number(resolution) || 128), 16, 512);
  config.universe.cellResolution = res;
  config.universe.totalCells = res * res * res;
  return config;
}

/**
 * Computes automatic LOD tier (0..maxLodLevel) and normalized detail factor [0..1]
 * from camera distance, target bounding radius, and global LOD config.
 */
export function computeAutoLOD(distance, targetRadius, config) {
  const lod = config?.lod || createGlobalConfig().lod;
  const r = Math.max(1e-4, Number(targetRadius) || 1);
  const d = Math.max(r * 0.25, Number(distance) || r * 4);
  const ratio = d / r;
  const biasFactor = lod.biasFactor || 1.0;

  if (!lod.autoLod) {
    const fixedLevel = clamp(lod.maxLodLevel - 1, 1, lod.maxLodLevel);
    return {
      level: fixedLevel,
      label: lodLevelLabel(fixedLevel),
      detailFactor: clamp(fixedLevel / Math.max(1, lod.maxLodLevel), 0.15, 1.0),
      distanceRatio: ratio
    };
  }

  // Closer camera ratio -> higher detail factor
  const rawDetail = clamp((6.0 * biasFactor) / Math.max(0.5, ratio), 0.0, 1.0);
  const level = clamp(Math.round(rawDetail * lod.maxLodLevel), 0, lod.maxLodLevel);

  return {
    level,
    label: lodLevelLabel(level),
    detailFactor: rawDetail,
    distanceRatio: ratio
  };
}

export function lodLevelLabel(level) {
  if (level <= 0) return "0 (Impostor)";
  if (level === 1) return "1 (Coarse)";
  if (level === 2) return "2 (Low)";
  if (level === 3) return "3 (Medium)";
  if (level === 4) return "4 (High)";
  return `${level} (Ultra)`;
}

/**
 * Computes automatic tessellation segment count & vertex spacing (using Radical Circumference
 * for surface arc spacing, aligned with JOTS dm-terrain-lod & dm-radical-circ).
 */
export function computeAutoTessellation(lodResult, targetRadius, config) {
  const lod = config?.lod || createGlobalConfig().lod;
  const minSeg = 16;
  const maxSeg = lod.maxTessellation || 48;
  const detail = lod.autoTessellation ? (lodResult?.detailFactor ?? 0.5) : 0.5;
  const segments = Math.round(minSeg + (maxSeg - minSeg) * clamp(detail, 0, 1));
  const circumference = radicalCircumference((targetRadius || 1) * 2);
  const spacing = circumference / Math.max(8, segments * 2);
  return {
    segments,
    vertexSpacing: spacing,
    skirtDrop: skirtDrop(spacing, lod.skirtDropRatio)
  };
}

/**
 * Aligned with JOTS ui/dm-terrain-lod.js:
 * groundSlope(hx, hz, step) -> normal (hx, 2*step, hz) -> (1 - ny) * 1.6
 */
export function groundSlope(hx, hz, step) {
  const ny = 2 * Math.max(1e-5, step);
  const L = Math.hypot(hx, ny, hz) || 1;
  return (1 - ny / L) * 1.6;
}

export function skirtDrop(step, ratio = 0.14) {
  return Math.max(1e-4, step * ratio);
}

/**
 * Extensible plugin registry helper.
 */
export function registerPlugin(config, plugin) {
  if (!config || !Array.isArray(config.plugins) || !plugin?.id) return false;
  const idx = config.plugins.findIndex((p) => p.id === plugin.id);
  const entry = {
    id: String(plugin.id),
    name: String(plugin.name || plugin.id),
    tier: String(plugin.tier || "overview"),
    enabled: plugin.enabled !== false,
    version: String(plugin.version || "1.0.0"),
    description: String(plugin.description || "")
  };
  if (idx >= 0) config.plugins[idx] = entry;
  else config.plugins.push(entry);
  return true;
}

export function isPluginEnabled(config, pluginId) {
  const found = config?.plugins?.find((p) => p.id === pluginId);
  return found ? Boolean(found.enabled) : true;
}

export function computeAltitudeLOD(altitudeM, radiusKm = 6371, config = null) {
  const alt = Math.max(0, Number(altitudeM) || 0);
  const cfg = config || createGlobalConfig();
  const radiusM = Math.max(1000, (Number(radiusKm) || 6371) * 1000);
  const altRatio = alt / radiusM;
  const bias = cfg.lod.biasFactor || 1.0;
  const detailFactor = clamp(1.0 / (1.0 + Math.log10(1 + alt / 250) * (0.42 / bias)), 0.12, 1.0);
  const level = clamp(Math.round(detailFactor * cfg.lod.maxLodLevel), 0, cfg.lod.maxLodLevel);
  const maxSeg = cfg.lod.maxTessellation || 48;
  const segments = Math.round(16 + (maxSeg - 16) * detailFactor);
  const zone = alt < 120 ? "ground"
    : alt < 18000 ? "low-atmosphere"
      : alt < 120000 ? "upper-atmosphere"
        : altRatio < 2.5 ? "orbit"
          : "deep-space";
  return { altitudeM: alt, zone, level, label: lodLevelLabel(level), detailFactor, segments };
}

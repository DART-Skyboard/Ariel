/**
 * Visible Universe Engine — Per-Tier Procedural Authoring & Override Layer
 * Pure ES module (zero DOM, zero Three.js, zero game-specific coupling).
 *
 * Persistent authoring state stored in the engine config (config.authoring):
 *  - seedOverrides:  { [entityId]: seedNumber }   local reseed of one cell/galaxy/system/planet/moon
 *  - addedClusters:  [{ id, cellId, seed }]        extra galaxy clusters inside a cubic cell
 *  - addedGalaxies:  { [quadrantCellId]: [{ id, seed }] }
 *  - addedSystems:   { [galaxyId]: [{ id, seed }] }
 *  - addedPlanets:   { [systemId]: [{ id, seed }] }
 *  - addedMoons:     { [planetId]: [{ id, seed, habitable }] }
 *  - worldOverrides: { [planetOrMoonId]: { habitable, worldStyle, pressureAtm, hasOcean,
 *                                          atmosphereComposition, vegetationDensity } }
 *
 * Every generator consults this layer, so edits at one tier never reset the rest of the universe.
 */

import { hashString, mulberry32 } from "./prng.js";

export const HABITABLE_ATMOSPHERE_COMPOSITION = "N₂ 77% · O₂ 21% · Ar 1% · H₂O 1%";
export const AUTHORING_WORLD_STYLES = Object.freeze(["lush", "mesa", "volcanic", "ice", "crater"]);

export function createAuthoringState(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : {});
  const arr = (v) => (Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : []);
  return {
    version: 1,
    seedOverrides: obj(src.seedOverrides),
    reseedCounts: obj(src.reseedCounts),
    addedClusters: arr(src.addedClusters),
    addedGalaxies: obj(src.addedGalaxies),
    addedSystems: obj(src.addedSystems),
    addedPlanets: obj(src.addedPlanets),
    addedMoons: obj(src.addedMoons),
    worldOverrides: obj(src.worldOverrides),
    counters: obj(src.counters)
  };
}

export function getAuthoring(config) {
  if (!config || typeof config !== "object") return createAuthoringState();
  if (!config.authoring || typeof config.authoring !== "object") config.authoring = createAuthoringState();
  const a = config.authoring;
  // Normalize partially-loaded authoring blocks in place
  for (const k of ["seedOverrides", "reseedCounts", "addedGalaxies", "addedSystems", "addedPlanets", "addedMoons", "worldOverrides", "counters"]) {
    if (!a[k] || typeof a[k] !== "object" || Array.isArray(a[k])) a[k] = {};
  }
  if (!Array.isArray(a.addedClusters)) a.addedClusters = [];
  return a;
}

export function serializeAuthoring(authoring) {
  return createAuthoringState(authoring || {});
}

export function seedOverrideFor(config, entityId) {
  const a = config && config.authoring;
  if (!a || !a.seedOverrides) return null;
  const v = a.seedOverrides[String(entityId)];
  return Number.isFinite(v) ? (v >>> 0) : null;
}

function nextCounter(a, key) {
  a.counters[key] = (Number(a.counters[key]) || 0) + 1;
  return a.counters[key];
}

function freshSeed(entityId, iteration) {
  return hashString(`author:${entityId}:${iteration}:${Date.now()}:${Math.random()}`) >>> 0;
}

/** Assigns a fresh local seed variation to one entity only. Returns the new seed. */
export function reseedEntity(config, entityId) {
  const a = getAuthoring(config);
  const id = String(entityId);
  const iter = (Number(a.reseedCounts[id]) || 0) + 1;
  a.reseedCounts[id] = iter;
  const seed = freshSeed(id, iter);
  a.seedOverrides[id] = seed;
  return seed;
}

export function clearSeedOverride(config, entityId) {
  const a = getAuthoring(config);
  delete a.seedOverrides[String(entityId)];
}

export function addGalaxyCluster(config, cellId, grid = null) {
  const a = getAuthoring(config);
  const n = nextCounter(a, `cluster:${cellId}`);
  const entry = { id: `${cellId}-CLX${n}`, cellId: String(cellId), seed: freshSeed(`${cellId}-CLX${n}`, n) };
  if (grid && Number.isFinite(grid.x) && Number.isFinite(grid.y) && Number.isFinite(grid.z)) {
    entry.grid = { x: grid.x, y: grid.y, z: grid.z };
  }
  a.addedClusters.push(entry);
  return entry;
}

function addTo(map, parentId, idPrefix, counterKey) {
  const n = nextCounter(map.__a, `${counterKey}:${parentId}`);
  const id = `${parentId}-${idPrefix}${n}`;
  const list = map.obj[parentId] || (map.obj[parentId] = []);
  const entry = { id, seed: freshSeed(id, n) };
  list.push(entry);
  return entry;
}

export function addGalaxy(config, cellId, placement = null) {
  const a = getAuthoring(config);
  const entry = addTo({ __a: a, obj: a.addedGalaxies }, String(cellId), "GX", "galaxy");
  if (placement && Array.isArray(placement.pos) && placement.pos.length === 3) {
    entry.pos = placement.pos.map(Number);
    if (Array.isArray(placement.subCell)) entry.subCell = placement.subCell.map(Number);
  }
  return entry;
}
export function addStarSystem(config, galaxyId) {
  const a = getAuthoring(config);
  return addTo({ __a: a, obj: a.addedSystems }, String(galaxyId), "SX", "system");
}
export function addPlanet(config, systemId) {
  const a = getAuthoring(config);
  return addTo({ __a: a, obj: a.addedPlanets }, String(systemId), "PX", "planet");
}
export function addMoon(config, planetId, habitable = false) {
  const a = getAuthoring(config);
  const entry = addTo({ __a: a, obj: a.addedMoons }, String(planetId), "MX", "moon");
  if (habitable) {
    entry.habitable = true;
    makeHabitable(config, entry.id, true);
  }
  return entry;
}

export function getWorldOverride(config, worldId) {
  const a = config && config.authoring;
  return (a && a.worldOverrides && a.worldOverrides[String(worldId)]) || null;
}

export function setWorldOverride(config, worldId, patch) {
  const a = getAuthoring(config);
  const id = String(worldId);
  const cur = a.worldOverrides[id] || {};
  a.worldOverrides[id] = { ...cur, ...patch };
  return a.worldOverrides[id];
}

/** Turns any planet or moon into a lush habitable world (or reverts when on=false). */
export function makeHabitable(config, worldId, on = true) {
  const a = getAuthoring(config);
  const id = String(worldId);
  if (!on) {
    const cur = a.worldOverrides[id];
    if (cur) {
      delete cur.habitable;
      if (cur.worldStyle === "lush" && cur.__habitableStyle) delete cur.worldStyle;
      delete cur.__habitableStyle;
      delete cur.pressureAtm;
      delete cur.hasOcean;
      delete cur.atmosphereComposition;
      delete cur.vegetationDensity;
      if (Object.keys(cur).length === 0) delete a.worldOverrides[id];
    }
    return null;
  }
  a.worldOverrides[id] = {
    ...(a.worldOverrides[id] || {}),
    habitable: true,
    worldStyle: "lush",
    __habitableStyle: true,
    pressureAtm: 1.0,
    hasOcean: true,
    atmosphereComposition: HABITABLE_ATMOSPHERE_COMPOSITION,
    vegetationDensity: 0.78
  };
  return a.worldOverrides[id];
}

export function setWorldStyleOverride(config, worldId, style) {
  if (!AUTHORING_WORLD_STYLES.includes(style)) return null;
  const a = getAuthoring(config);
  const id = String(worldId);
  const cur = { ...(a.worldOverrides[id] || {}) };
  if (style === "lush") return makeHabitable(config, id, true);
  delete cur.habitable;
  delete cur.__habitableStyle;
  delete cur.atmosphereComposition;
  delete cur.pressureAtm;
  delete cur.vegetationDensity;
  cur.worldStyle = style;
  cur.hasOcean = style === "ice";
  a.worldOverrides[id] = cur;
  return cur;
}

export function isHabitable(config, worldId) {
  const o = getWorldOverride(config, worldId);
  return Boolean(o && o.habitable);
}

export function authoringRng(seed) {
  return mulberry32((seed >>> 0) || 1);
}

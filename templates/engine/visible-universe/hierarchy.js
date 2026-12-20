/**
 * Visible Universe Engine — Deterministic 5-Tier Volumetric Hierarchy Generator
 *
 * Tiers:
 *   1. Visible Universe (volumetric 3D cubic grid, cosmic web clusters, filaments, voids)
 *   2. Quadrant         (isolated volumetric cell e.g. C-0457 / Q2-17 with cluster galaxies)
 *   3. Galaxy           (isolated galaxy in volumetric cube with dust clouds & star systems)
 *   4. Star System      (boiling star, planets, moons, asteroid belts, comets)
 *   5. World / Planet   (heightfield terrain, strict sea-level water, atmosphere, physics, biomes)
 *
 * Pure ES module (zero DOM, zero Three.js, zero JOTS coupling).
 */

import {
  parseSeed,
  hashString,
  mulberry32,
  fbm3D,
  ridgedFbm3D,
  radicalCircumference,
  clamp
} from "./prng.js";
import { createGlobalConfig, isPluginEnabled } from "./globals.js";

/* ── Procedural Naming + Custom Name Override Registry ────────────── */

const SYLLABLES_A = [
  "Ael", "Vyr", "Sol", "Kor", "Thal", "Nyx", "Ori", "Cael", "Zeph", "Lyra",
  "Drak", "Vela", "Kael", "Syr", "Taur", "Arct", "Meri", "Cygn", "Aure", "Novi",
  "Heli", "Vega", "Riga", "Xan", "Ophi", "Erid", "Cassi", "Pavo", "Delph", "Sera"
];
const SYLLABLES_B = [
  "ion", "ara", "is", "os", "en", "ul", "ex", "ia", "on", "or",
  "um", "al", "eth", "ir", "an", "yx", "ae", "us", "el", "ok"
];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function proceduralName(rng, suffix = "") {
  const a = SYLLABLES_A[Math.floor(rng() * SYLLABLES_A.length)];
  const b = SYLLABLES_B[Math.floor(rng() * SYLLABLES_B.length)];
  const addThird = rng() > 0.62;
  const c = addThird ? "-" + Math.floor(10 + rng() * 89) : "";
  return `${a}${b}${c}${suffix ? " " + suffix : ""}`;
}

export class NameRegistry {
  constructor(initial = {}) {
    this._map = new Map();
    this.load(initial);
  }
  set(entityId, customName) {
    const id = String(entityId || "").trim();
    if (!id) return;
    const trimmed = String(customName ?? "").trim();
    if (!trimmed) this._map.delete(id);
    else this._map.set(id, trimmed);
  }
  get(entityId, fallbackProceduralName = "") {
    return this._map.get(String(entityId)) || fallbackProceduralName;
  }
  has(entityId) {
    return this._map.has(String(entityId));
  }
  clear(entityId) {
    this._map.delete(String(entityId));
  }
  clearAll() {
    this._map.clear();
  }
  serialize() {
    const out = {};
    for (const [k, v] of this._map.entries()) out[k] = v;
    return out;
  }
  load(obj = {}) {
    this._map.clear();
    if (obj && typeof obj === "object") {
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string" && v.trim()) this._map.set(k, v.trim());
      }
    }
  }
}

/* ── Spectral Star & World Style Tables (aligned with JOTS dm-star & dm-worldstyle) ── */

export const SPECTRAL_CLASSES = Object.freeze([
  { cls: "O", weight: 0.03, tempMin: 30000, tempMax: 45000, radiusMin: 6.5,  radiusMax: 14.0, color: "#9bb8ff", corona: "#6f9eff" },
  { cls: "B", weight: 0.07, tempMin: 10500, tempMax: 29000, radiusMin: 2.2,  radiusMax: 6.2,  color: "#b7ceff", corona: "#88b2ff" },
  { cls: "A", weight: 0.12, tempMin: 7500,  tempMax: 10200, radiusMin: 1.4,  radiusMax: 2.2,  color: "#dce8ff", corona: "#b6d2ff" },
  { cls: "F", weight: 0.16, tempMin: 6000,  tempMax: 7400,  color: "#f8f4e8", radiusMin: 1.15, radiusMax: 1.45, corona: "#ffe8b8" },
  { cls: "G", weight: 0.22, tempMin: 5200,  tempMax: 5950,  color: "#fff1c8", radiusMin: 0.9,  radiusMax: 1.15, corona: "#ffd17a" },
  { cls: "K", weight: 0.22, tempMin: 3700,  tempMax: 5150,  color: "#ffd099", radiusMin: 0.7,  radiusMax: 0.92, corona: "#ff9d52" },
  { cls: "M", weight: 0.18, tempMin: 2600,  tempMax: 3650,  color: "#ff9c6e", radiusMin: 0.35, radiusMax: 0.68, corona: "#ff6638" }
]);

export const WORLD_STYLES = Object.freeze(["lush", "mesa", "ice", "crater", "volcanic"]);

function pickSpectralClass(rng) {
  let r = rng();
  for (const s of SPECTRAL_CLASSES) {
    r -= s.weight;
    if (r <= 0) return s;
  }
  return SPECTRAL_CLASSES[4]; // G
}

/* ── Tier 1: Visible Universe Overview ────────────────────────────── */

export function formatCellId(gx, gy, gz, div = 8) {
  const linear = gz * div * div + gy * div + gx;
  const cellNum = String(linear + 1).padStart(4, "0");
  const quadIdx = (gx >= div / 2 ? 1 : 0) + (gy >= div / 2 ? 2 : 0) + 1;
  const subIdx = gz * 4 + (gy % 4) + 1;
  return {
    id: `C-${cellNum}`,
    quadrantCode: `Q${quadIdx}-${String(subIdx).padStart(2, "0")}`,
    displayCode: `C-${cellNum} / Q${quadIdx}-${String(subIdx).padStart(2, "0")}`
  };
}

export function generateUniverseOverview(configInput, nameRegistry = null) {
  const config = configInput || createGlobalConfig();
  const baseSeed = parseSeed(config.universe.seed);
  const div = config.universe.macroGridDivisions || 8;
  const sizeGly = config.universe.sizeGly || 1.0;
  const cellRes = config.universe.cellResolution || 128;
  const cosmicWebEnabled = isPluginEnabled(config, "cosmic-web-core");

  const cells = [];
  const clusters = [];
  const filaments = [];
  const voids = [];
  const dustClouds = [];

  const half = div * 0.5;
  const spanMly = sizeGly * 1000;

  for (let gz = 0; gz < div; gz++) {
    for (let gy = 0; gy < div; gy++) {
      for (let gx = 0; gx < div; gx++) {
        const nx = (gx + 0.5) / div;
        const ny = (gy + 0.5) / div;
        const nz = (gz + 0.5) / div;

        const webSignal = cosmicWebEnabled
          ? ridgedFbm3D(nx * 2.8, ny * 2.8, nz * 2.8, baseSeed + 17, 4)
          : 0.5;
        const clusterNoise = (fbm3D(nx * 4.2, ny * 4.2, nz * 4.2, baseSeed + 91, 3) + 1) * 0.5;
        const density = clamp(webSignal * 0.72 + clusterNoise * 0.28, 0, 1);

        let regionType = "GALAXY_FILAMENT";
        if (density >= config.universe.clusterThreshold) regionType = "GALAXY_CLUSTER";
        else if (density <= config.universe.voidThreshold) regionType = "VOID_REGION";

        const codes = formatCellId(gx, gy, gz, div);
        const cellSeed = hashString(`${config.universe.seed}:${codes.id}`, baseSeed);
        const rng = mulberry32(cellSeed);
        const proceduralLabel = proceduralName(rng, regionType === "VOID_REGION" ? "Void" : "Cluster");

        // Normalized cube coordinates in [-1, 1]
        const px = (gx + 0.5 - half) / half;
        const py = (gy + 0.5 - half) / half;
        const pz = (gz + 0.5 - half) / half;

        const depthMly = Math.round(((gz + 0.5) / div) * spanMly);
        const objectCount = regionType === "GALAXY_CLUSTER"
          ? Math.round(900 + density * 1400)
          : regionType === "GALAXY_FILAMENT"
            ? Math.round(280 + density * 650)
            : Math.round(18 + density * 90);

        const cell = {
          id: codes.id,
          quadrantCode: codes.quadrantCode,
          displayCode: codes.displayCode,
          proceduralName: proceduralLabel,
          name: nameRegistry ? nameRegistry.get(codes.id, proceduralLabel) : proceduralLabel,
          grid: { x: gx, y: gy, z: gz },
          pos: [px, py, pz],
          density,
          regionType,
          depthMly,
          objectCount,
          lodLevel: config.lod.maxLodLevel,
          status: "GENERATED",
          seed: cellSeed
        };
        cells.push(cell);

        if (regionType === "GALAXY_CLUSTER") {
          clusters.push({
            id: `${codes.id}-cl`,
            cellId: codes.id,
            pos: [
              px + (rng() - 0.5) * (1.2 / div),
              py + (rng() - 0.5) * (1.2 / div),
              pz + (rng() - 0.5) * (1.2 / div)
            ],
            density,
            radius: 0.08 + density * 0.14,
            hue: rng() < 0.45 ? "blue" : rng() < 0.78 ? "violet" : "gold"
          });
        } else if (regionType === "VOID_REGION") {
          voids.push({ id: `${codes.id}-vd`, cellId: codes.id, pos: [px, py, pz], radius: 0.18 });
        }
      }
    }
  }

  // Build deterministic cosmic web filament links between neighboring high-density clusters
  const maxLinkDist = 0.58;
  for (let i = 0; i < clusters.length; i++) {
    const a = clusters[i];
    let links = 0;
    for (let j = i + 1; j < clusters.length && links < 3; j++) {
      const b = clusters[j];
      const dx = a.pos[0] - b.pos[0];
      const dy = a.pos[1] - b.pos[1];
      const dz = a.pos[2] - b.pos[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= maxLinkDist) {
        filaments.push({
          from: a.pos,
          to: b.pos,
          strength: clamp((a.density + b.density) * 0.5, 0.2, 1.0)
        });
        links++;
      }
    }
  }

  // Interstellar cosmic dust clouds
  const dustRng = mulberry32(baseSeed ^ 0x55aa3311);
  const dustCount = config.atmosphere.dustClouds ? 48 : 0;
  for (let i = 0; i < dustCount; i++) {
    const anchor = clusters.length > 0 ? clusters[i % clusters.length] : { pos: [0, 0, 0] };
    dustClouds.push({
      id: `dust-${i}`,
      pos: [
        clamp(anchor.pos[0] + (dustRng() - 0.5) * 0.35, -0.95, 0.95),
        clamp(anchor.pos[1] + (dustRng() - 0.5) * 0.35, -0.95, 0.95),
        clamp(anchor.pos[2] + (dustRng() - 0.5) * 0.35, -0.95, 0.95)
      ],
      radius: 0.14 + dustRng() * 0.22,
      opacity: 0.08 + dustRng() * 0.14,
      color: dustRng() > 0.5 ? "#5a7cff" : "#a855f7"
    });
  }

  // Default featured cell near the volumetric center (matches mockup highlight!)
  const centerIdx = Math.floor(div / 2) * div * div + Math.floor(div / 2) * div + Math.floor(div / 2);
  const defaultCell = cells[centerIdx] || cells[0];

  return {
    tier: "overview",
    seed: config.universe.seed,
    sizeGly,
    cellResolution: cellRes,
    totalCells: cellRes * cellRes * cellRes,
    macroGridDivisions: div,
    defaultCellId: defaultCell.id,
    cells,
    clusters,
    filaments,
    voids,
    dustClouds
  };
}

/* ── Tier 2: Quadrant (Isolated Volumetric Cell) ──────────────────── */

const GALAXY_TYPES = ["spiral", "barred-spiral", "elliptical", "ring", "irregular"];

export function generateQuadrant(cell, configInput, nameRegistry = null) {
  const config = configInput || createGlobalConfig();
  const baseSeed = parseSeed(config.universe.seed);
  const cellId = typeof cell === "string" ? cell : cell.id;
  const qSeed = hashString(`${config.universe.seed}:quadrant:${cellId}`, baseSeed);
  const rng = mulberry32(qSeed);

  const density = typeof cell === "object" && cell.density != null ? cell.density : 0.65;
  const galaxyCount = Math.round(14 + density * 22);
  const galaxies = [];

  for (let i = 0; i < galaxyCount; i++) {
    const id = `${cellId}-G${String(i + 1).padStart(2, "0")}`;
    const procName = proceduralName(rng, rng() > 0.72 ? "Majoris" : "");
    const type = GALAXY_TYPES[Math.floor(rng() * GALAXY_TYPES.length)];
    const arms = type === "spiral" || type === "barred-spiral" ? (2 + Math.floor(rng() * 4)) : 0;
    const diameterKly = Math.round(35 + rng() * 165);
    const radiusNorm = 0.08 + (diameterKly / 200) * 0.14;

    galaxies.push({
      id,
      cellId,
      proceduralName: procName,
      name: nameRegistry ? nameRegistry.get(id, procName) : procName,
      type,
      arms,
      diameterKly,
      circumferenceKly: radicalCircumference(diameterKly),
      starCountBillions: Number((15 + rng() * 380).toFixed(1)),
      pos: [
        (rng() - 0.5) * 1.55,
        (rng() - 0.5) * 1.35,
        (rng() - 0.5) * 1.55
      ],
      tilt: [(rng() - 0.5) * 1.4, rng() * 3.0, (rng() - 0.5) * 1.4],
      radiusNorm,
      coreColor: rng() > 0.35 ? "#ffdca8" : "#c5dcff",
      armColor: rng() < 0.45 ? "#5ea8ff" : rng() < 0.8 ? "#9b72ff" : "#ff9b6a",
      dustDensity: Number((0.25 + rng() * 0.65).toFixed(2)),
      seed: hashString(id, qSeed)
    });
  }

  return {
    tier: "quadrant",
    cellId,
    quadrantCode: typeof cell === "object" ? cell.quadrantCode : "Q2-17",
    displayCode: typeof cell === "object" ? cell.displayCode : `${cellId} / Q2-17`,
    depthMly: typeof cell === "object" ? cell.depthMly : 512,
    objectCount: typeof cell === "object" ? cell.objectCount : galaxyCount * 42,
    galaxies,
    seed: qSeed
  };
}

/* ── Tier 3: Galaxy (Isolated Galaxy + Selectable Star Systems) ───── */

export function generateGalaxy(galaxyRef, configInput, nameRegistry = null) {
  const config = configInput || createGlobalConfig();
  const baseSeed = parseSeed(config.universe.seed);
  const gId = typeof galaxyRef === "string" ? galaxyRef : galaxyRef.id;
  const gSeed = hashString(`${config.universe.seed}:galaxy:${gId}`, baseSeed);
  const rng = mulberry32(gSeed);

  const type = galaxyRef?.type || "spiral";
  const arms = galaxyRef?.arms || 4;
  const diameterKly = galaxyRef?.diameterKly || 110;
  const starSystemCount = 64;
  const starSystems = [];
  const nebulae = [];

  for (let i = 0; i < starSystemCount; i++) {
    const id = `${gId}-S${String(i + 1).padStart(3, "0")}`;
    const procName = proceduralName(rng);
    const spec = pickSpectralClass(rng);
    const tempK = Math.round(spec.tempMin + rng() * (spec.tempMax - spec.tempMin));
    const radiusSolar = Number((spec.radiusMin + rng() * (spec.radiusMax - spec.radiusMin)).toFixed(2));

    // Spiral / elliptical distribution inside [-0.88, 0.88]
    const radial = 0.08 + Math.pow(rng(), 0.72) * 0.8;
    const armIdx = arms > 0 ? i % arms : 0;
    const baseAngle = arms > 0
      ? (armIdx / arms) * 6.2831853 + radial * 4.4 + (rng() - 0.5) * 0.58
      : rng() * 6.2831853;
    const ySpread = type === "elliptical" ? 0.45 : (0.14 * (1 - radial * 0.65));

    const px = Math.cos(baseAngle) * radial;
    const pz = Math.sin(baseAngle) * radial;
    const py = (rng() - 0.5) * ySpread;

    starSystems.push({
      id,
      galaxyId: gId,
      proceduralName: procName,
      name: nameRegistry ? nameRegistry.get(id, procName) : procName,
      spectralClass: spec.cls,
      temperatureK: tempK,
      radiusSolar,
      color: spec.color,
      coronaColor: spec.corona,
      planetCount: 3 + Math.floor(rng() * 7),
      hasAsteroidBelt: rng() > 0.25,
      hasComet: rng() > 0.45,
      pos: [px, py, pz],
      distanceFromCoreKly: Number((radial * diameterKly * 0.5).toFixed(2)),
      seed: hashString(id, gSeed)
    });
  }

  // Interstellar dust clouds & nebulae inside the galaxy
  const nebulaCount = config.atmosphere.interstellarNebulae ? 24 : 0;
  for (let i = 0; i < nebulaCount; i++) {
    const radial = 0.14 + rng() * 0.68;
    const angle = rng() * 6.2831853;
    nebulae.push({
      id: `${gId}-neb-${i}`,
      pos: [Math.cos(angle) * radial, (rng() - 0.5) * 0.12, Math.sin(angle) * radial],
      radius: 0.12 + rng() * 0.18,
      color: rng() < 0.4 ? "#3b82f6" : rng() < 0.75 ? "#a855f7" : "#f472b6",
      gasVelocityKms: Number((12 + rng() * 65).toFixed(1))
    });
  }

  return {
    tier: "galaxy",
    id: gId,
    name: nameRegistry ? nameRegistry.get(gId, galaxyRef?.name || gId) : (galaxyRef?.name || gId),
    type,
    arms,
    diameterKly,
    circumferenceKly: radicalCircumference(diameterKly),
    coreColor: galaxyRef?.coreColor || "#ffdca8",
    armColor: galaxyRef?.armColor || "#5ea8ff",
    dustDensity: galaxyRef?.dustDensity ?? 0.55,
    starSystems,
    nebulae,
    seed: gSeed
  };
}

/* ── Tier 4: Star System (Star, Planets, Moons, Asteroid Belts, Comets) ── */

export function generateStarSystem(starRef, configInput, nameRegistry = null) {
  const config = configInput || createGlobalConfig();
  const baseSeed = parseSeed(config.universe.seed);
  const sId = typeof starRef === "string" ? starRef : starRef.id;
  const sSeed = hashString(`${config.universe.seed}:system:${sId}`, baseSeed);
  const rng = mulberry32(sSeed);

  const spec = SPECTRAL_CLASSES.find((s) => s.cls === starRef?.spectralClass) || pickSpectralClass(rng);
  const temperatureK = starRef?.temperatureK || Math.round(spec.tempMin + rng() * (spec.tempMax - spec.tempMin));
  const radiusSolar = starRef?.radiusSolar || Number((spec.radiusMin + rng() * (spec.radiusMax - spec.radiusMin)).toFixed(2));
  const starName = nameRegistry ? nameRegistry.get(sId, starRef?.name || proceduralName(rng)) : (starRef?.name || proceduralName(rng));

  const planetCount = starRef?.planetCount || (4 + Math.floor(rng() * 5));
  const planets = [];
  let orbitAU = 0.45 + rng() * 0.35;

  for (let i = 0; i < planetCount; i++) {
    const id = `${sId}-P${i + 1}`;
    const procName = `${starName} ${ROMAN[i] || (i + 1)}`;
    const radiusKm = Math.round(2400 + rng() * 11500);
    // Pick biome style influenced by orbital zone
    let worldStyle = WORLD_STYLES[Math.floor(rng() * WORLD_STYLES.length)];
    if (i === 0 && rng() > 0.35) worldStyle = rng() > 0.5 ? "volcanic" : "crater";
    else if (i >= 1 && i <= 3 && rng() > 0.45) worldStyle = rng() > 0.4 ? "lush" : "mesa";
    else if (i >= planetCount - 2 && rng() > 0.35) worldStyle = "ice";

    const hasOcean = worldStyle === "lush" || (worldStyle === "ice" && rng() > 0.45) || (worldStyle === "mesa" && rng() > 0.72);
    const gravityMs2 = Number(((radiusKm / 6371) * (8.4 + rng() * 3.2) * config.physics.gravityScale).toFixed(2));
    const pressureAtm = worldStyle === "crater"
      ? 0.0
      : Number(((0.25 + rng() * 2.1) * config.physics.atmosphericPressureScale).toFixed(2));
    const extRng = mulberry32(hashString(`ext:${id}`, sSeed));
    const moonCount = radiusKm > 8500
      ? (1 + Math.floor(extRng() * 5)) // 1..5 moons for large worlds
      : radiusKm > 5200
        ? (1 + Math.floor(extRng() * 3)) // 1..3 moons for mid-size worlds
        : Math.floor(extRng() * 2); // 0..1 moons for small worlds
    const MOON_COLORS = ["#d8dce4", "#c9bea8", "#b9d4ea", "#d8b48c", "#c8a99e", "#e5dec9"];
    const moons = [];
    for (let m = 0; m < moonCount; m++) {
      const mId = `${id}-M${m + 1}`;
      const mRadiusKm = Math.round(420 + rng() * 1550);
      const distanceKm = Math.round(radiusKm * (10 + m * 8.5 + extRng() * 6.0));
      const orbitalPeriodDays = Number(Math.max(1.4, (3.2 + m * 6.8 + extRng() * 5.0) * Math.sqrt(distanceKm / 120000)).toFixed(2));
      moons.push({
        id: mId,
        name: nameRegistry ? nameRegistry.get(mId, `${procName}-${String.fromCharCode(97 + m)}`) : `${procName}-${String.fromCharCode(97 + m)}`,
        radiusKm: mRadiusKm,
        distanceKm,
        orbitRadiusNorm: 1.8 + m * 0.85,
        orbitalPeriodDays,
        inclinationRad: Number(((extRng() - 0.5) * 0.34).toFixed(3)),
        albedo: Number((0.16 + extRng() * 0.56).toFixed(2)),
        color: MOON_COLORS[Math.floor(extRng() * MOON_COLORS.length)],
        phase: rng() * 6.2831853,
        speed: 0.5 + rng() * 0.9
      });
    }

    const axialTilt = Number(((rng() - 0.5) * 0.72).toFixed(3));
    const orbitalPeriodDays = Number(Math.max(38, 365.25 * Math.pow(orbitAU, 1.5)).toFixed(1));
    const rotationPeriodHours = Number((11 + extRng() * 28).toFixed(1));

    planets.push({
      id,
      starSystemId: sId,
      proceduralName: procName,
      name: nameRegistry ? nameRegistry.get(id, procName) : procName,
      worldStyle,
      radiusKm,
      circumferenceKm: radicalCircumference(radiusKm * 2),
      orbitAU: Number(orbitAU.toFixed(2)),
      orbitalPerimeterAU: Number(radicalCircumference(orbitAU * 2).toFixed(2)),
      orbitalPeriodDays,
      orbitSpeed: Number((0.45 / Math.sqrt(orbitAU)).toFixed(3)),
      orbitPhase: rng() * 6.2831853,
      orbitTilt: Number(((rng() - 0.5) * 0.14).toFixed(3)),
      axialTilt,
      axialTiltDeg: Number((Math.abs(axialTilt) * 57.2957795).toFixed(1)),
      rotationPeriodHours,
      rotationPhase: Number((extRng() * 6.2831853).toFixed(3)),
      seasonEpochPhase: Number((extRng() * 6.2831853).toFixed(3)),
      gravityMs2,
      pressureAtm,
      hasOcean,
      hasRings: i >= 2 && rng() > 0.72,
      moons,
      seed: hashString(id, sSeed)
    });

    orbitAU += 0.65 + rng() * (0.75 + i * 0.32);
  }

  // Asteroid Belts
  const asteroidBelts = [];
  const beltCount = 1 + (rng() > 0.55 ? 1 : 0);
  for (let b = 0; b < beltCount; b++) {
    const innerAU = Number((1.8 + b * 2.6 + rng() * 0.8).toFixed(2));
    const outerAU = Number((innerAU + 0.55 + rng() * 0.65).toFixed(2));
    asteroidBelts.push({
      id: `${sId}-BELT-${b + 1}`,
      name: `${starName} Belt ${b + 1}`,
      innerAU,
      outerAU,
      count: 140 + Math.floor(rng() * 140),
      inclination: Number(((rng() - 0.5) * 0.12).toFixed(3)),
      seed: hashString(`belt-${b}`, sSeed)
    });
  }

  // Comets
  const comets = [];
  const cometCount = 1 + Math.floor(rng() * 3);
  for (let c = 0; c < cometCount; c++) {
    const cId = `${sId}-COMET-${c + 1}`;
    const procName = `C/${Math.floor(2000 + rng() * 900)} ${proceduralName(rng)}`;
    comets.push({
      id: cId,
      proceduralName: procName,
      name: nameRegistry ? nameRegistry.get(cId, procName) : procName,
      perihelionAU: Number((0.45 + rng() * 0.9).toFixed(2)),
      aphelionAU: Number((4.5 + rng() * 7.5).toFixed(2)),
      inclination: Number(((rng() - 0.5) * 0.85).toFixed(3)),
      phase: rng() * 6.2831853,
      tailLength: Number((0.4 + rng() * 0.7).toFixed(2))
    });
  }

  const primaryStar = {
    id: `${sId}-STAR`,
    name: starName,
    spectralClass: spec.cls,
    temperatureK,
    radiusSolar,
    color: spec.color,
    coronaColor: spec.corona,
    prominenceActivity: Number((0.25 + rng() * 0.75).toFixed(2)),
    separationAU: 0,
    orbitPhase: 0,
    orbitTilt: 0,
    orbitalPeriodDays: 0,
    luminosity: 1.0
  };

  // Multi-star procedural generation (1-3 host stars: single ~55%, binary ~32%, trinary ~13%)
  const starRng = mulberry32(hashString(`stars:${sId}`, sSeed));
  const starRoll = starRng();
  const starCount = starRoll < 0.55 ? 1 : starRoll < 0.87 ? 2 : 3;
  const stars = [primaryStar];
  const compLetters = ["B", "C"];
  for (let si = 1; si < starCount; si++) {
    const cSpec = pickSpectralClass(starRng);
    const cTemp = Math.round(cSpec.tempMin + starRng() * (cSpec.tempMax - cSpec.tempMin));
    const cRad = Number(Math.min(radiusSolar * 0.82, cSpec.radiusMin + starRng() * (cSpec.radiusMax - cSpec.radiusMin)).toFixed(2));
    const sepAU = Number((0.06 + si * 0.08 + starRng() * 0.09).toFixed(3));
    stars.push({
      id: `${sId}-STAR-${compLetters[si - 1]}`,
      name: `${starName} ${compLetters[si - 1]}`,
      spectralClass: cSpec.cls,
      temperatureK: cTemp,
      radiusSolar: Math.max(0.28, cRad),
      color: cSpec.color,
      coronaColor: cSpec.corona,
      prominenceActivity: Number((0.2 + starRng() * 0.7).toFixed(2)),
      separationAU: sepAU,
      orbitPhase: Number((starRng() * 6.2831853).toFixed(3)),
      orbitTilt: Number(((starRng() - 0.5) * 0.28).toFixed(3)),
      orbitalPeriodDays: Number((14 + si * 28 + starRng() * 35).toFixed(1)),
      luminosity: Number((0.35 + starRng() * 0.45).toFixed(2))
    });
  }

  return {
    tier: "star-system",
    id: sId,
    name: starName,
    star: primaryStar,
    stars,
    planets,
    asteroidBelts,
    comets,
    seed: sSeed
  };
}

/* ── Tier 5: World / Planet / Asteroid Surface & Environment Detail ─ */

const STYLE_PALETTES = Object.freeze({
  lush: {
    deepSea: "#0a2a4a", shallowSea: "#167a8a", sand: "#c7b28a",
    lowland: "#2d6a42", highland: "#4e5d44", peak: "#dce4ea",
    atmoColor: "#54a8ff", cloudColor: "#eef6ff", flora: "Temperate Canopy & Coastal Kelp"
  },
  mesa: {
    deepSea: "#1c333f", shallowSea: "#3a6970", sand: "#c88652",
    lowland: "#a85a34", highland: "#7a3b24", peak: "#d6a57a",
    atmoColor: "#e69c68", cloudColor: "#f2d6bc", flora: "Arid Scrub & Canyon Moss"
  },
  ice: {
    deepSea: "#0a1f38", shallowSea: "#225878", sand: "#9db7c8",
    lowland: "#cfe3f0", highland: "#a5c8de", peak: "#f4faff",
    atmoColor: "#7ec8ff", cloudColor: "#e4f3ff", flora: "Cryo-Lichen & Sub-Glacial Vents"
  },
  crater: {
    deepSea: "#181c22", shallowSea: "#2c323b", sand: "#6f747d",
    lowland: "#575c65", highland: "#7b808a", peak: "#aeb4be",
    atmoColor: "#607080", cloudColor: "#9aa4b0", flora: "None (Airless Regolith)"
  },
  volcanic: {
    deepSea: "#300d07", shallowSea: "#b83610", sand: "#3d2d29",
    lowland: "#262223", highland: "#443a38", peak: "#ff6622",
    atmoColor: "#ff7840", cloudColor: "#634c46", flora: "Thermophilic Basalt Spores"
  }
});

/**
 * Generates deterministic world surface & environment detail, including a pure 3D
 * spherical heightfield function terrainHeight(dx, dy, dz, spacing) aligned with
 * JOTS PlanetField.height(dir[0], dir[1], dir[2], spacing).
 */
export function generateWorldDetail(planetRef, configInput, nameRegistry = null) {
  const config = configInput || createGlobalConfig();
  const baseSeed = parseSeed(config.universe.seed);
  const wId = typeof planetRef === "string" ? planetRef : planetRef.id;
  const wSeed = planetRef?.seed || hashString(`${config.universe.seed}:world:${wId}`, baseSeed);
  const rng = mulberry32(wSeed);

  const worldStyle = WORLD_STYLES.includes(planetRef?.worldStyle)
    ? planetRef.worldStyle
    : WORLD_STYLES[Math.floor(rng() * WORLD_STYLES.length)];
  const palette = STYLE_PALETTES[worldStyle];
  const radiusKm = planetRef?.radiusKm || Math.round(3200 + rng() * 8200);
  const hasOcean = planetRef?.hasOcean != null ? planetRef.hasOcean : (worldStyle === "lush" || worldStyle === "ice");
  const seaLevelNorm = hasOcean ? (worldStyle === "lush" ? 0.0 : -0.06) : -1.0;

  const gravityMs2 = planetRef?.gravityMs2 ?? Number(((radiusKm / 6371) * 9.81 * config.physics.gravityScale).toFixed(2));
  const pressureAtm = planetRef?.pressureAtm ?? (worldStyle === "crater" ? 0.0 : Number((0.85 * config.physics.atmosphericPressureScale).toFixed(2)));
  const windVelocityMs = pressureAtm > 0.02
    ? Number(((8 + rng() * 34) * config.physics.gasVelocityScale).toFixed(1))
    : 0.0;

  const name = nameRegistry ? nameRegistry.get(wId, planetRef?.name || proceduralName(rng)) : (planetRef?.name || proceduralName(rng));

  /**
   * 3D unit-sphere heightfield in normalized radius units (~[-0.08, +0.09]).
   * spacing parameter attenuates fine octaves smoothly for anti-aliased LOD transitions
   * (same contract as JOTS PlanetField.height(dx, dy, dz, spacing)).
   */
  function terrainHeight(dx, dy, dz, spacing = 0.02) {
    const len = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;

    const octaves = spacing > 0.12 ? 3 : spacing > 0.04 ? 4 : 5;
    const continents = fbm3D(nx * 2.1, ny * 2.1, nz * 2.1, wSeed + 11, octaves);
    const ridges = ridgedFbm3D(nx * 4.6, ny * 4.6, nz * 4.6, wSeed + 37, octaves);

    let h = continents * 0.055 + (ridges - 0.35) * 0.032;

    if (worldStyle === "mesa") {
      // Stepped tablelands (aligned with JOTS dm-worldstyle mesa)
      const stepped = Math.round(h * 42) / 42;
      h = h * 0.45 + stepped * 0.55;
    } else if (worldStyle === "crater") {
      // Impact basins with raised rims
      const cNoise = ridgedFbm3D(nx * 7.2, ny * 7.2, nz * 7.2, wSeed + 71, 3);
      h = continents * 0.025 + (cNoise > 0.62 ? (cNoise - 0.62) * 0.08 : -cNoise * 0.03);
    } else if (worldStyle === "ice") {
      // Smooth shelves with sastrugi ridges
      h = continents * 0.032 + (ridges - 0.45) * 0.018;
    } else if (worldStyle === "volcanic") {
      // Sharp basalt ridges over glowing lowlands
      h = continents * 0.04 + Math.pow(ridges, 1.6) * 0.058 - 0.012;
    }

    return h;
  }

  return {
    tier: "world",
    id: wId,
    name,
    worldStyle,
    palette,
    radiusKm,
    circumferenceKm: radicalCircumference(radiusKm * 2),
    gravityMs2,
    axialTilt: planetRef?.axialTilt ?? Number(((rng() - 0.5) * 0.55).toFixed(3)),
    axialTiltDeg: planetRef?.axialTiltDeg ?? Number((Math.abs((planetRef?.axialTilt ?? 0.36)) * 57.2957795).toFixed(1)),
    rotationPeriodHours: planetRef?.rotationPeriodHours ?? Number((14 + rng() * 22).toFixed(1)),
    orbitalPeriodDays: planetRef?.orbitalPeriodDays ?? Number(Math.max(45, 365.25 * Math.pow(planetRef?.orbitAU || 1.0, 1.5)).toFixed(1)),
    orbitAU: planetRef?.orbitAU ?? 1.0,
    moons: Array.isArray(planetRef?.moons) ? planetRef.moons : [],
    atmosphere: {
      enabled: config.atmosphere.enabled && pressureAtm > 0.01,
      pressureAtm,
      rayleighColor: palette.atmoColor,
      cloudColor: palette.cloudColor,
      cloudCoverage: pressureAtm > 0.05 ? Number((0.25 + rng() * 0.55).toFixed(2)) : 0,
      windVelocityMs,
      mistDensity: pressureAtm > 0.05 ? config.atmosphere.mistDensity : 0,
      hazeOpacity: pressureAtm > 0.05 ? Number((worldStyle === "volcanic" ? 0.62 : worldStyle === "mesa" ? 0.48 : 0.24).toFixed(2)) : 0,
      dustOpacity: pressureAtm > 0.05 ? Number((worldStyle === "volcanic" ? 0.55 : worldStyle === "mesa" ? 0.52 : 0.12).toFixed(2)) : 0,
      composition: worldStyle === "lush" ? "N₂ 76% · O₂ 22% · Ar 1.5%"
        : worldStyle === "mesa" ? "CO₂ 82% · N₂ 15% · Dust 3%"
          : worldStyle === "ice" ? "N₂ 88% · CH₄ 9% · H₂O 3%"
            : worldStyle === "volcanic" ? "SO₂ 54% · CO₂ 38% · Ash 8%"
              : "Vacuum (Exosphere)"
    },
    water: {
      hasOcean,
      seaLevelNorm,
      deepColor: palette.deepSea,
      shallowColor: palette.shallowSea,
      waveHeightM: hasOcean ? Number((0.8 + windVelocityMs * 0.08).toFixed(2)) : 0,
      foamIntensity: hasOcean ? 0.65 : 0
    },
    vegetation: {
      density: worldStyle === "lush" ? config.shaders.vegetationDensity : worldStyle === "mesa" ? 0.18 : 0.0,
      dominantFlora: palette.flora
    },
    seed: wSeed,
    terrainHeight
  };
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  parseSeed,
  randomSeedString,
  radicalCircumference,
  radicalArea,
  radicalEighth,
  createGlobalConfig,
  applyQualityPreset,
  setLodBias,
  setCellResolution,
  computeAutoLOD,
  FIRST_PERSON_EYE_HEIGHT_M,
  computeAutoTessellation,
  computeAltitudeLOD,
  groundSlope,
  skirtDrop,
  registerPlugin,
  isPluginEnabled,
  NameRegistry,
  generateUniverseOverview,
  generateQuadrant,
  generateGalaxy,
  generateStarSystem,
  generateWorldDetail,
  computeAtmosphereOpticalParams,
  evaluateAtmosphericTransmittance,
  computeStarSystemEphemeris,
  computePlanetSurfaceSky,
  computeTimeForDayPhase,
  CUBE_FACES,
  cubeFaceToUnitSphere,
  computePlayableSphereRadiusM,
  samplePlanetSurfaceRadius,
  selectSphereQuadtreeLeaves,
  buildSpherePatchMeshData,
  MANIFEST_SCHEMA,
  buildUniverseManifest,
  createAuthoringState,
  getAuthoring,
  reseedEntity,
  addGalaxyCluster,
  addGalaxy,
  addStarSystem,
  addPlanet,
  addMoon,
  makeHabitable,
  setWorldStyleOverride,
  HABITABLE_ATMOSPHERE_COMPOSITION,
  exportOpenUSD,
  buildProceduralPlanetMeshData,
  exportGLB,
  generateEngineImporters,
  getUniverseGridDims,
  setUniverseGridDimensions,
  setUniverseSizeGly,
  findCellAtGrid,
  isCellEmptyRegion,
  cellCoordKey,
  stepSelectorCell,
  subCellCenterNorm,
  subCellIndexFromNorm,
  serializeAuthoring
} from "../../templates/engine/visible-universe/index.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("PASS:", name);
}

test("1. Deterministic seed parsing & Radical Circumference (no pi)", () => {
  assert.equal(parseSeed("VU-7G4K-92LM"), parseSeed("VU-7G4K-92LM"));
  assert.notEqual(parseSeed("VU-7G4K-92LM"), parseSeed("VU-AAAA-BBBB"));
  assert.match(randomSeedString(), /^VU-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(radicalCircumference(10), 30);
  assert.equal(radicalArea(10), 900);
  assert.equal(radicalEighth(16), 2);
});

test("2. Global config, quality presets, cell resolution, plugins", () => {
  const cfg = createGlobalConfig();
  assert.equal(cfg.universe.cellResolution, 128);
  assert.equal(cfg.universe.totalCells, 2097152);
  applyQualityPreset(cfg, "ULTRA");
  assert.equal(cfg.lod.qualityPreset, "ULTRA");
  assert.equal(cfg.lod.maxLodLevel, 5);
  assert.equal(cfg.lighting.shadowMapSize, 4096);
  setLodBias(cfg, "performance");
  assert.equal(cfg.lod.biasFactor, 0.65);
  setCellResolution(cfg, 64);
  assert.equal(cfg.universe.totalCells, 64 * 64 * 64);
  assert.equal(isPluginEnabled(cfg, "cosmic-web-core"), true);
  registerPlugin(cfg, { id: "custom-nebula", name: "Custom Nebula", tier: "galaxy", enabled: true });
  assert.equal(isPluginEnabled(cfg, "custom-nebula"), true);
});

test("3. Auto-LOD, Auto-Tessellation & JOTS terrain-lod helper alignment", () => {
  const cfg = createGlobalConfig();
  const farLod = computeAutoLOD(80, 4.5, cfg);
  const nearLod = computeAutoLOD(6, 4.5, cfg);
  assert.ok(nearLod.level >= farLod.level, "Closer camera must yield >= LOD level");
  assert.ok(nearLod.detailFactor > farLod.detailFactor, "Closer camera must yield higher detailFactor");
  const farTess = computeAutoTessellation(farLod, 4.5, cfg);
  const nearTess = computeAutoTessellation(nearLod, 4.5, cfg);
  assert.ok(nearTess.segments >= farTess.segments, "Closer camera must yield >= tessellation segments");
  assert.ok(groundSlope(0.5, 0.5, 1.0) > 0);
  assert.ok(skirtDrop(1.0) > 0);
});

test("4. Deterministic 5-tier volumetric hierarchy generation", () => {
  const cfg = createGlobalConfig();
  const names = new NameRegistry();
  const ov1 = generateUniverseOverview(cfg, names);
  const ov2 = generateUniverseOverview(cfg, names);
  assert.equal(ov1.cells.length, 512);
  assert.equal(ov1.defaultCellId, ov2.defaultCellId);
  assert.equal(ov1.clusters.length, ov2.clusters.length);
  assert.ok(ov1.clusters.length > 10, "Should generate galaxy clusters");
  assert.ok(ov1.filaments.length > 5, "Should generate cosmic web filaments");

  const cell = ov1.cells.find((c) => c.id === ov1.defaultCellId);
  const quad = generateQuadrant(cell, cfg, names);
  assert.ok(quad.galaxies.length >= 14);

  const gal = generateGalaxy(quad.galaxies[0], cfg, names);
  assert.equal(gal.starSystems.length, 64);
  assert.ok(gal.nebulae.length > 0);

  const sys = generateStarSystem(gal.starSystems[0], cfg, names);
  assert.ok(sys.planets.length >= 3);
  assert.ok(sys.asteroidBelts.length >= 1);
  assert.ok(sys.comets.length >= 1);

  const world = generateWorldDetail(sys.planets[0], cfg, names);
  assert.equal(typeof world.terrainHeight, "function");
  const h1 = world.terrainHeight(0.3, 0.7, 0.64, 0.02);
  const h2 = world.terrainHeight(0.3, 0.7, 0.64, 0.02);
  assert.equal(h1, h2);
  assert.equal(world.circumferenceKm, world.radiusKm * 2 * 3);
});

test("5. Custom Name Overrides propagate across hierarchy", () => {
  const cfg = createGlobalConfig();
  const names = new NameRegistry();
  const ov = generateUniverseOverview(cfg, names);
  const cell = ov.cells[0];
  names.set(cell.id, "Hyperion Sector");
  const ovRenamed = generateUniverseOverview(cfg, names);
  assert.equal(ovRenamed.cells[0].name, "Hyperion Sector");
  names.clear(cell.id);
  assert.equal(names.has(cell.id), false);
});

test("6. Clean Export strips test-mode props & zero JOTS coupling", () => {
  const cfg = createGlobalConfig();
  const names = new NameRegistry({ "C-0001": "Custom Sector" });
  const ov = generateUniverseOverview(cfg, names);
  const cell = ov.cells[0];
  const quad = generateQuadrant(cell, cfg, names);
  const gal = generateGalaxy(quad.galaxies[0], cfg, names);
  const sys = generateStarSystem(gal.starSystems[0], cfg, names);
  const world = generateWorldDetail(sys.planets[0], cfg, names);

  const dirtyState = {
    config: cfg,
    customNames: names.serialize(),
    activeTier: "world",
    selectedCell: cell,
    selectedGalaxy: quad.galaxies[0],
    selectedStarSystem: gal.starSystems[0],
    selectedWorld: sys.planets[0],
    quadrant: quad,
    galaxy: gal,
    starSystem: sys,
    world,
    // Transient playable test-mode fields that MUST be stripped:
    testMode: true,
    playMode: true,
    playState: { speed: 5.0 },
    explorerProp: { mesh: "TestCraft" },
    testCraft: { hull: "cone" }
  };

  const manifest = buildUniverseManifest(dirtyState);
  const jsonStr = JSON.stringify(manifest);
  assert.equal(manifest.schema, MANIFEST_SCHEMA);
  assert.equal(jsonStr.includes("testMode"), false);
  assert.equal(jsonStr.includes("playMode"), false);
  assert.equal(jsonStr.includes("explorerProp"), false);
  assert.equal(jsonStr.includes("testCraft"), false);
  assert.equal(/dartmeadow|jots|articren|emma/i.test(jsonStr), false, "Export must have zero JOTS coupling");

  const usda = exportOpenUSD(dirtyState);
  assert.ok(usda.startsWith("#usda 1.0"));
  assert.ok(usda.includes('def Xform "VisibleUniverse"'));
  assert.ok(usda.includes('def Sphere "PrimaryStar"'));
  assert.equal(usda.includes("testCraft"), false);

  const meshData = buildProceduralPlanetMeshData(world, 16);
  assert.ok(meshData.positions.length > 100);
  assert.ok(meshData.indices.length > 100);

  const glb = exportGLB(world, 16);
  assert.ok(glb instanceof Uint8Array);
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67, "GLB magic must be glTF");
  assert.equal(dv.getUint32(4, true), 2, "GLB version must be 2");
  assert.equal(dv.getUint32(8, true), glb.byteLength, "GLB total length header must match");
  const jsonLen = dv.getUint32(12, true);
  assert.equal(dv.getUint32(16, true), 0x4e4f534a, "First chunk must be JSON");
  const parsedGltf = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  assert.equal(parsedGltf.asset.version, "2.0");
  assert.equal(parsedGltf.accessors.length, 5);
  assert.equal(parsedGltf.accessors[0].min.length, 3);
  assert.equal(parsedGltf.accessors[0].max.length, 3);

  const importers = generateEngineImporters("Test Universe");
  assert.equal(Object.keys(importers).length, 4);
  assert.ok(importers["importers/import_vue_unreal.py"].includes("unreal"));
  assert.ok(importers["importers/VisibleUniverseImporter.cs"].includes("UnityEditor"));
  assert.ok(importers["importers/import_vue_blender.py"].includes("bpy"));
  assert.ok(importers["importers/visible_universe_importer.gd"].includes("extends Node3D"));
});

test("7. Static safety checks on web app files & app grid", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
  const appJs = fs.readFileSync(path.join(root, "templates/visible-universe-engine-app.js"), "utf8");
  const appHtml = fs.readFileSync(path.join(root, "templates/visible-universe-engine.html"), "utf8");
  const indexHtml = fs.readFileSync(path.join(root, "templates/index.html"), "utf8");

  assert.equal(appJs.includes("THREE.LineLoop"), false, "Must not use THREE.LineLoop");
  assert.equal(/dartmeadow|articren|jots/i.test(appJs), false, "Standalone app must have zero JOTS coupling");
  assert.ok(appHtml.includes("VISIBLE UNIVERSE ENGINE"));
  assert.ok(appHtml.includes("visible-universe-engine-app.js"));
  assert.ok(indexHtml.includes("/visible-universe-engine.html"));
  assert.ok(indexHtml.includes("/icons/visible-universe-engine-vue.svg"));
});


test("8. First-Person 6'1\" eye height (1.854 m) & Altitude Auto-LOD", () => {
  assert.equal(FIRST_PERSON_EYE_HEIGHT_M, 1.854);
  const cfg = createGlobalConfig();
  const groundLod = computeAltitudeLOD(1.854, 6371, cfg);
  const orbitLod = computeAltitudeLOD(250000, 6371, cfg);
  assert.equal(groundLod.zone, "ground");
  assert.equal(orbitLod.zone, "orbit");
  assert.ok(groundLod.detailFactor > orbitLod.detailFactor, "Ground altitude must yield higher detail than orbit");
  assert.ok(groundLod.segments >= orbitLod.segments, "Ground altitude must yield >= tessellation segments");
});


test("9. Multi-star (1-3) & Moon (0-5) procedural generation + physical orbital params", () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const quad = generateQuadrant(ov.cells[0], cfg);
  const gal = generateGalaxy(quad.galaxies[0], cfg);

  const starCounts = new Set();
  let moonPlanets = 0;
  for (let i = 0; i < 24; i++) {
    const sys = generateStarSystem(gal.starSystems[i], cfg);
    assert.ok(Array.isArray(sys.stars) && sys.stars.length >= 1 && sys.stars.length <= 3, "System must have 1-3 stars");
    assert.equal(sys.star.id, sys.stars[0].id, "Primary star must match stars[0]");
    starCounts.add(sys.stars.length);
    for (const p of sys.planets) {
      assert.ok(p.rotationPeriodHours >= 2 && Number.isFinite(p.rotationPeriodHours));
      assert.ok(p.orbitalPeriodDays >= 30 && Number.isFinite(p.orbitalPeriodDays));
      assert.ok(Array.isArray(p.moons) && p.moons.length >= 0 && p.moons.length <= 5);
      if (p.moons.length > 0) {
        moonPlanets++;
        for (const m of p.moons) {
          assert.ok(m.distanceKm > 0 && m.radiusKm > 0 && m.albedo > 0 && m.albedo <= 1);
          assert.match(m.color, /^#[0-9a-f]{6}$/i);
        }
      }
    }
  }
  assert.ok(starCounts.has(1) && (starCounts.has(2) || starCounts.has(3)), "Must generate both single and multi-star systems");
  assert.ok(moonPlanets > 10, "Should generate moons across worlds");
});

test("10. Real-time day/night cycle, axial-tilt seasons & zero NaN/Infinity", () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const quad = generateQuadrant(ov.cells[0], cfg);
  const gal = generateGalaxy(quad.galaxies[0], cfg);
  const sys = generateStarSystem(gal.starSystems[0], cfg);
  const planet = sys.planets.find((p) => Math.abs(p.axialTilt) > 0.08) || sys.planets[0];
  const world = generateWorldDetail(planet, cfg);

  // Day/Night sun elevation changes smoothly over rotation period
  const tDay = computeTimeForDayPhase(sys, planet, world, 0, "day");
  const tNight = computeTimeForDayPhase(sys, planet, world, 0, "night");
  const skyDay = computePlanetSurfaceSky(sys, planet, world, tDay);
  const skyNight = computePlanetSurfaceSky(sys, planet, world, tNight);

  assert.ok(skyDay.primaryStar.elevationSin > skyNight.primaryStar.elevationSin, "Day sun elevation must exceed night sun elevation");
  assert.equal(skyDay.dayPhase, "Day");
  assert.equal(skyNight.dayPhase, "Night");

  // Seasonal progression across 4 orbital quarters
  const yearSec = planet.orbitalPeriodDays * 86400;
  const seasonsSeen = new Set();
  const decls = [];
  for (let q = 0; q < 4; q++) {
    const s = computePlanetSurfaceSky(sys, planet, world, q * yearSec * 0.25);
    seasonsSeen.add(s.season);
    decls.push(s.solarDeclinationDeg);
    assert.ok(Number.isFinite(s.primaryStar.elevationSin));
    assert.ok(s.celestialBasis.every((v) => Number.isFinite(v)));
    for (const m of s.moons) {
      assert.ok(Number.isFinite(m.elevationSin) && Number.isFinite(m.phaseFraction));
    }
    for (const sp of s.siblingPlanets) {
      assert.ok(Number.isFinite(sp.elevationSin) && Number.isFinite(sp.brightness));
    }
  }
  assert.ok(seasonsSeen.size >= 3 || planet.axialTiltDeg < 2.5, "Must cycle through seasons across orbital year");

  // Shared ephemeris produces finite positions
  const eph = computeStarSystemEphemeris(sys, tDay);
  assert.equal(eph.planets.length, sys.planets.length);
  assert.ok(eph.planets.every((p) => p.posAU.every(Number.isFinite)));
});

test("11. Volumetric atmosphere transmittance: night clarity > day scattering & airless daytime clarity", () => {
  const denseWorld = { worldStyle: "lush", atmosphere: { enabled: true, pressureAtm: 1.2, mistDensity: 0.25 } };
  const thinWorld = { worldStyle: "crater", atmosphere: { enabled: false, pressureAtm: 0.0, mistDensity: 0 } };
  const denseParams = computeAtmosphereOpticalParams(denseWorld);
  const thinParams = computeAtmosphereOpticalParams(thinWorld);

  const denseNoon = evaluateAtmosphericTransmittance(0.85, 0.85, denseParams);
  const denseNight = evaluateAtmosphericTransmittance(0.85, -0.55, denseParams);
  const thinNoon = evaluateAtmosphericTransmittance(0.85, 0.85, thinParams);

  assert.ok(denseNight.starVisibility > denseNoon.starVisibility + 0.5, "Night sky must clear out to reveal stars vs daytime scattering");
  assert.ok(denseNoon.skyLuminance > 0.5, "Dense atmosphere daytime sky must scatter significant daylight");
  assert.ok(denseNight.skyLuminance < 0.05, "Nighttime sky scattering must drop to near zero");
  assert.ok(thinNoon.starVisibility > 0.95, "Airless world must keep crisp stars even at high noon");
});

test("12. OrbitControls damping disabled & zero post-effects in map levels", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
  const appJs = fs.readFileSync(path.join(root, "templates/visible-universe-engine-app.js"), "utf8");
  const skyJs = fs.readFileSync(path.join(root, "templates/visible-universe-sky.js"), "utf8");

  assert.ok(appJs.includes("controls.enableDamping = false"), "OrbitControls must have enableDamping = false");
  assert.equal(appJs.includes("enableDamping = true"), false, "Must not enable OrbitControls damping");
  assert.equal(/EffectComposer|UnrealBloomPass|FilmPass|AfterimagePass/.test(appJs + skyJs), false, "Must have zero post-processing passes");
  assert.equal(/dartmeadow|articren|jots/i.test(skyJs), false, "Sky module must have zero JOTS coupling");
});


test("13. 360° Cube-Sphere Quadtree LOD radial subdivision & full-globe coverage", () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const quad = generateQuadrant(ov.cells[0], cfg);
  const gal = generateGalaxy(quad.galaxies[0], cfg);
  const sys = generateStarSystem(gal.starSystems[0], cfg);
  const world = generateWorldDetail(sys.planets[0], cfg);

  // Verify analytical cube-to-sphere unit length across all 6 faces
  for (let f = 0; f < 6; f++) {
    for (const u of [-1, -0.5, 0, 0.5, 1]) {
      for (const v of [-1, 0, 1]) {
        const p = cubeFaceToUnitSphere(f, u, v);
        const len = Math.hypot(p[0], p[1], p[2]);
        assert.ok(Math.abs(len - 1.0) < 1e-6, "Unit sphere mapping must have unit length");
      }
    }
  }

  const radiusM = computePlayableSphereRadiusM(world.radiusKm, false);
  const sample = samplePlanetSurfaceRadius(world, [0, 1, 0], radiusM);
  const camLocal = [0, sample.surfaceRadiusM + FIRST_PERSON_EYE_HEIGHT_M, 0];

  const leaves = selectSphereQuadtreeLeaves(world, radiusM, camLocal, { maxLevel: 6, minLevel: 1, splitFactor: 2.1, maxLeaves: 96 });
  assert.ok(leaves.length >= 24 && leaves.length <= 120, "Quadtree leaf count should stay compact and bounded");

  const facesCovered = new Set(leaves.map((l) => l.face));
  assert.equal(facesCovered.size, 6, "Full 360° planet must cover all 6 cube faces");

  const nearLeaves = leaves.filter((l) => l.distanceM < radiusM * 0.35);
  const farLeaves = leaves.filter((l) => l.distanceM > radiusM * 1.6);
  assert.ok(nearLeaves.length > 0 && farLeaves.length > 0, "Must have both near and far-side patches");
  const maxNearLvl = Math.max(...nearLeaves.map((l) => l.level));
  const maxFarLvl = Math.max(...farLeaves.map((l) => l.level));
  assert.ok(maxNearLvl >= 4, "Patches right under the camera must subdivide to high detail");
  assert.ok(maxNearLvl > maxFarLvl, "Near patches must have higher LOD level than far-side patches");
});

test("14. Crack-free quadtree patch skirts, floating-origin precision & zero JOTS coupling", () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const quad = generateQuadrant(ov.cells[0], cfg);
  const gal = generateGalaxy(quad.galaxies[0], cfg);
  const sys = generateStarSystem(gal.starSystems[0], cfg);
  const world = generateWorldDetail(sys.planets[0], cfg);
  const radiusM = computePlayableSphereRadiusM(world.radiusKm, false);
  const leaves = selectSphereQuadtreeLeaves(world, radiusM, [0, radiusM + 2, 0], { maxLevel: 5, minLevel: 1 });

  const N = 12;
  const mesh = buildSpherePatchMeshData(world, radiusM, leaves[0], N);
  const expectedVerts = (N + 1) * (N + 1) + 4 * (N + 1);
  assert.equal(mesh.vertexCount, expectedVerts, "Patch must include 4 crack-free edge skirts");
  assert.equal(mesh.positions.length, expectedVerts * 3);
  assert.ok(mesh.positions.every(Number.isFinite), "All patch vertices must be finite");
  assert.ok(mesh.normals.every(Number.isFinite), "All patch normals must be finite");
  assert.ok(mesh.indices.every((idx) => idx < expectedVerts), "All indices must be in bounds");

  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
  const spaceJs = fs.readFileSync(path.join(root, "templates/visible-universe-space.js"), "utf8");
  const lodJs = fs.readFileSync(path.join(root, "templates/engine/visible-universe/sphere-lod.js"), "utf8");
  assert.equal(/dartmeadow|articren|jots/i.test(spaceJs + lodJs), false, "Sphere LOD & space modules must have zero JOTS coupling");
  assert.equal(lodJs.includes("Math.PI"), false, "sphere-lod.js must not use Math.PI");
});


test('15. Per-cell cluster addition & quadrant reseeding without mutating sibling quadrants', () => {
  const cfg = createGlobalConfig();
  const base = generateUniverseOverview(cfg);
  const cellA = base.cells.find((c) => c.regionType !== 'GALAXY_CLUSTER') || base.cells[10];
  const cellB = base.cells.find((c) => c.id !== cellA.id && c.id !== base.cells[11].id) ;
  const qBBefore = JSON.stringify(generateQuadrant(cellB, cfg).galaxies);
  const clustersBefore = base.clusters.length;
  const added = addGalaxyCluster(cfg, cellA.id);
  const after = generateUniverseOverview(cfg);
  assert.equal(after.clusters.length, clustersBefore + 1, 'Added cluster appears in overview');
  assert.ok(after.clusters.some((c) => c.id === added.id && c.cellId === cellA.id), 'Added cluster belongs to selected cell');
  assert.equal(after.cells.find((c) => c.id === cellA.id).regionType, 'GALAXY_CLUSTER');
  const qABefore = generateQuadrant(cellA, cfg);
  reseedEntity(cfg, cellA.id);
  const ov2 = generateUniverseOverview(cfg);
  assert.notEqual(ov2.cells.find((c) => c.id === cellA.id).seed, base.cells.find((c) => c.id === cellA.id).seed, 'Quadrant reseed changes the cell seed');
  const qAAfter = generateQuadrant(ov2.cells.find((c) => c.id === cellA.id), cfg);
  assert.notEqual(qAAfter.seed, qABefore.seed, 'Quadrant reseed changes quadrant galaxies seed');
  assert.notEqual(JSON.stringify(qAAfter.galaxies.map((g) => g.name + g.type)), JSON.stringify(qABefore.galaxies.map((g) => g.name + g.type)), 'Quadrant reseed yields a new galaxy variation');
  const cellB2 = ov2.cells.find((c) => c.id === cellB.id);
  assert.equal(JSON.stringify(generateQuadrant(cellB2, cfg).galaxies), qBBefore, 'Sibling quadrant untouched by reseed/cluster addition');
  for (const c of base.cells) {
    if (c.id === cellA.id) continue;
    assert.equal(ov2.cells.find((x) => x.id === c.id).seed, c.seed, 'Other cells keep their seeds');
  }
});

test('16. Adding & reseeding galaxies, star systems, planets, and moons', () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const cell = ov.cells.find((c) => c.id === ov.defaultCellId) || ov.cells[0];
  const q0 = generateQuadrant(cell, cfg);
  const gAdd = addGalaxy(cfg, cell.id);
  const q1 = generateQuadrant(cell, cfg);
  assert.equal(q1.galaxies.length, q0.galaxies.length + 1, 'Added galaxy appears in quadrant');
  assert.ok(q1.galaxies.some((g) => g.id === gAdd.id && g.added), 'Added galaxy flagged');
  assert.deepEqual(q1.galaxies.slice(0, q0.galaxies.length).map((g) => g.seed), q0.galaxies.map((g) => g.seed), 'Existing galaxies unchanged by addition');

  const target = q1.galaxies[1];
  const siblingBefore = JSON.stringify(q1.galaxies[2]);
  const galBefore = generateGalaxy(target, cfg);
  reseedEntity(cfg, target.id);
  const q2 = generateQuadrant(cell, cfg);
  const target2 = q2.galaxies.find((g) => g.id === target.id);
  assert.notEqual(target2.seed, target.seed, 'Reseed Galaxy changes selected galaxy seed');
  assert.equal(JSON.stringify(q2.galaxies.find((g) => g.id === q1.galaxies[2].id)), siblingBefore, 'Sibling galaxy untouched');
  const galAfter = generateGalaxy(target2, cfg);
  assert.notEqual(galAfter.seed, galBefore.seed, 'Reseeded galaxy regenerates its star systems');

  const sysAdd = addStarSystem(cfg, target2.id);
  const gal3 = generateGalaxy(target2, cfg);
  assert.equal(gal3.starSystems.length, galAfter.starSystems.length + 1, 'Added star system appears in galaxy');
  const sysRef = gal3.starSystems[0];
  const sysBefore = generateStarSystem(sysRef, cfg);
  const otherSysRef = gal3.starSystems[1];
  const otherBefore = JSON.stringify(generateStarSystem(otherSysRef, cfg).planets);
  reseedEntity(cfg, sysRef.id);
  const sysAfter = generateStarSystem(sysRef, cfg);
  assert.notEqual(sysAfter.seed, sysBefore.seed, 'Reseed Star System changes system seed');
  assert.notEqual(JSON.stringify(sysAfter.planets.map((p) => [p.worldStyle, p.radiusKm, p.orbitAU])), JSON.stringify(sysBefore.planets.map((p) => [p.worldStyle, p.radiusKm, p.orbitAU])), 'Reseed Star System yields new planets/orbits');
  assert.equal(JSON.stringify(generateStarSystem(otherSysRef, cfg).planets), otherBefore, 'Sibling star system untouched');

  const pAdd = addPlanet(cfg, sysRef.id);
  let sys = generateStarSystem(sysRef, cfg);
  assert.ok(sys.planets.some((p) => p.id === pAdd.id && p.added), 'Added planet appears in star system');
  const planet = sys.planets[0];
  const planetSibling = JSON.stringify(sys.planets[1]);
  const wBefore = generateWorldDetail(planet, cfg).seed;
  reseedEntity(cfg, planet.id);
  sys = generateStarSystem(sysRef, cfg);
  const planet2 = sys.planets.find((p) => p.id === planet.id);
  assert.notEqual(generateWorldDetail(planet2, cfg).seed, wBefore, 'Reseed Body changes planet terrain seed');
  assert.equal(JSON.stringify(sys.planets.find((p) => p.id === sys.planets[1].id)), planetSibling, 'Sibling planet untouched');

  const mAdd = addMoon(cfg, planet.id, false);
  sys = generateStarSystem(sysRef, cfg);
  const host = sys.planets.find((p) => p.id === planet.id);
  const moon = host.moons.find((m) => m.id === mAdd.id);
  assert.ok(moon && moon.added, 'Added moon orbits selected planet');
  const moonSeedBefore = moon.seed;
  reseedEntity(cfg, moon.id);
  sys = generateStarSystem(sysRef, cfg);
  const moon2 = sys.planets.find((p) => p.id === planet.id).moons.find((m) => m.id === mAdd.id);
  assert.notEqual(moon2.seed, moonSeedBefore, 'Reseed Body changes moon seed');
  const moonBefore = { ...moon, seed: moonSeedBefore, isMoon: true, moons: [] };
  const mwBefore = generateWorldDetail(moonBefore, { ...cfg, authoring: { ...cfg.authoring, seedOverrides: {} } });
  const mw = generateWorldDetail({ ...moon2, isMoon: true, moons: [] }, cfg);
  assert.notEqual(mw.seed, mwBefore.seed, 'Moon world detail uses reseeded moon seed');
  const sampleA = mw.terrainHeight(0.3, 0.5, 0.8, 0.01);
  const sampleB = mwBefore.terrainHeight(0.3, 0.5, 0.8, 0.01);
  assert.notEqual(sampleA, sampleB, 'Reseeded moon terrain differs');
});

test('17. Make Habitable on a planet and a moon, persisted through Save/Load & Export', () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const cell = ov.cells.find((c) => c.id === ov.defaultCellId) || ov.cells[0];
  const q = generateQuadrant(cell, cfg);
  const gal = generateGalaxy(q.galaxies[0], cfg);
  let sys = generateStarSystem(gal.starSystems[0], cfg);
  const planet = sys.planets.find((p) => p.worldStyle !== 'lush') || sys.planets[0];
  const hostWithMoon = sys.planets.find((p) => p.moons.length > 0) || sys.planets[0];
  const mAdd = addMoon(cfg, hostWithMoon.id, true);
  makeHabitable(cfg, planet.id, true);
  sys = generateStarSystem(gal.starSystems[0], cfg);
  const pRef = sys.planets.find((p) => p.id === planet.id);
  const pw = generateWorldDetail(pRef, cfg);
  for (const [label, w] of [['planet', pw]]) {
    assert.equal(w.worldStyle, 'lush', label + ' habitable worldStyle lush');
    assert.equal(w.water.hasOcean, true, label + ' hasOcean');
    assert.ok(Math.abs(w.atmosphere.pressureAtm - 1.0) < 0.05, label + ' ~1 atm');
    assert.equal(w.atmosphere.enabled, true, label + ' atmosphere enabled');
    assert.equal(w.atmosphere.composition, HABITABLE_ATMOSPHERE_COMPOSITION, label + ' breathable composition');
    assert.equal(w.habitable, true);
  }
  assert.equal(pRef.worldStyle, 'lush', 'Planet ref reflects habitable style');
  const moonRef = sys.planets.find((p) => p.id === hostWithMoon.id).moons.find((m) => m.id === mAdd.id);
  assert.ok(moonRef && moonRef.habitable, 'Added habitable moon flagged');
  const mw = generateWorldDetail({ id: moonRef.id, name: moonRef.name, isMoon: true, seed: moonRef.seed, worldStyle: moonRef.worldStyle, radiusKm: moonRef.radiusKm, pressureAtm: moonRef.pressureAtm, hasOcean: moonRef.hasOcean, moons: [] }, cfg);
  assert.equal(mw.worldStyle, 'lush', 'moon habitable worldStyle lush');
  assert.equal(mw.water.hasOcean, true, 'moon hasOcean');
  assert.ok(Math.abs(mw.atmosphere.pressureAtm - 1.0) < 0.05, 'moon ~1 atm');
  assert.equal(mw.atmosphere.composition, HABITABLE_ATMOSPHERE_COMPOSITION, 'moon breathable composition');

  // Save/Load round trip through the manifest (Save writes buildUniverseManifest JSON)
  const manifest = buildUniverseManifest({ config: cfg, customNames: {}, authoring: cfg.authoring, starSystem: sys });
  const json = JSON.parse(JSON.stringify(manifest));
  assert.ok(json.authoring, 'Export manifest includes authoring layer');
  const loaded = createGlobalConfig({ projectName: json.projectName, ...json.globals, authoring: json.authoring });
  assert.deepEqual(loaded.authoring.worldOverrides[planet.id], cfg.authoring.worldOverrides[planet.id], 'Planet habitability survives Save/Load');
  const sysL = generateStarSystem(gal.starSystems[0], loaded);
  const pwL = generateWorldDetail(sysL.planets.find((p) => p.id === planet.id), loaded);
  assert.equal(pwL.worldStyle, 'lush');
  assert.equal(pwL.atmosphere.composition, HABITABLE_ATMOSPHERE_COMPOSITION);
  const moonL = sysL.planets.find((p) => p.id === hostWithMoon.id).moons.find((m) => m.id === mAdd.id);
  assert.ok(moonL && moonL.habitable && moonL.worldStyle === 'lush' && moonL.hasOcean === true, 'Habitable added moon survives Save/Load');
  assert.equal(sysL.planets.length, sys.planets.length, 'Added planets survive Save/Load');

  // Biome cycling + revert
  setWorldStyleOverride(cfg, planet.id, 'volcanic');
  assert.equal(generateWorldDetail(generateStarSystem(gal.starSystems[0], cfg).planets.find((p) => p.id === planet.id), cfg).worldStyle, 'volcanic');
});

test('18. Surface micro-terrain relief at 6 ft 1 in scale + authoring module hygiene', () => {
  const cfg = createGlobalConfig();
  const ov = generateUniverseOverview(cfg);
  const q = generateQuadrant(ov.cells.find((c) => c.id === ov.defaultCellId) || ov.cells[0], cfg);
  const gal = generateGalaxy(q.galaxies[0], cfg);
  const sys = generateStarSystem(gal.starSystems[0], cfg);
  let checked = 0;
  for (const p of sys.planets) {
    if (p.hasOcean) continue;
    const w = generateWorldDetail(p, cfg);
    const R = computePlayableSphereRadiusM(p.radiusKm, false);
    let mn = Infinity, mx = -Infinity;
    for (let i = -20; i <= 20; i++) {
      const s = samplePlanetSurfaceRadius(w, [i * 3 / R, 1, 0], R, 0.004);
      mn = Math.min(mn, s.terrainRadiusM); mx = Math.max(mx, s.terrainRadiusM);
    }
    assert.ok(mx - mn > 1.0, p.name + ' has visible local relief over 120 m (' + (mx - mn).toFixed(2) + ' m)');
    checked++;
  }
  assert.ok(checked > 0, 'At least one dry planet checked');
  const leaves = selectSphereQuadtreeLeaves(generateWorldDetail(sys.planets[0], cfg), 1500, [0, 1502, 0], { maxLevel: 6 });
  const leaf = leaves.sort((a, b) => b.level - a.level)[0];
  const mesh = buildSpherePatchMeshData(generateWorldDetail(sys.planets[0], cfg), 1500, leaf, 12);
  assert.ok(mesh.normals.every(Number.isFinite) && mesh.colors.every((c) => Number.isFinite(c) && c >= 0 && c <= 1), 'FD normals & shaded colors finite');
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const authJs = fs.readFileSync(path.join(root, 'templates/engine/visible-universe/authoring.js'), 'utf8');
  assert.equal(/dartmeadow|articren|jots/i.test(authJs), false, 'authoring.js zero JOTS coupling');
  assert.equal(authJs.includes('Math.PI'), false, 'authoring.js no Math.PI');
  const hier = fs.readFileSync(path.join(root, 'templates/engine/visible-universe/hierarchy.js'), 'utf8');
  assert.equal(hier.includes('Math.PI'), false, 'hierarchy.js no Math.PI');
});

test('19. Empty-cell selection & X/Y/Z selector translation clamped within custom X × Y × Z bounds', () => {
  const cfg = createGlobalConfig();
  assert.deepEqual(getUniverseGridDims(cfg), { x: 8, y: 8, z: 8 }, 'Default grid is 8×8×8');
  setUniverseGridDimensions(cfg, 6, 4, 8);
  const dims = getUniverseGridDims(cfg);
  assert.deepEqual(dims, { x: 6, y: 4, z: 8 });
  const ov = generateUniverseOverview(cfg);
  assert.equal(ov.cells.length, 6 * 4 * 8, 'Non-cubic grid generates X·Y·Z cells');
  assert.equal(new Set(ov.cells.map((c) => c.id)).size, ov.cells.length, 'Cell ids unique in non-cubic grid');
  // Translation steps and clamping
  let sel = { x: 0, y: 0, z: 0 };
  sel = stepSelectorCell(sel, { x: -1, y: -1, z: -1 }, dims);
  assert.deepEqual(sel, { x: 0, y: 0, z: 0 }, 'Clamped at lower bound');
  for (let i = 0; i < 20; i++) sel = stepSelectorCell(sel, { x: 1, y: 1, z: 1 }, dims);
  assert.deepEqual(sel, { x: 5, y: 3, z: 7 }, 'Clamped at upper bound per axis');
  sel = stepSelectorCell(sel, { x: -2, y: 0, z: -3 }, dims);
  assert.deepEqual(sel, { x: 3, y: 3, z: 4 });
  const cell = findCellAtGrid(ov, sel.x, sel.y, sel.z);
  assert.ok(cell && cell.grid.x === 3 && cell.grid.y === 3 && cell.grid.z === 4, 'Selector resolves to the cell at its coordinates');
  // Every grid coordinate maps to exactly one cell, including empty regions
  let emptyCount = 0;
  for (let z = 0; z < dims.z; z++) for (let y = 0; y < dims.y; y++) for (let x = 0; x < dims.x; x++) {
    const c = findCellAtGrid(ov, x, y, z);
    assert.ok(c, `cell (${x},${y},${z}) exists`);
    if (isCellEmptyRegion(ov, c)) emptyCount++;
  }
  assert.ok(emptyCount > 0, 'Grid contains empty regions that can be selected');
  // Quadrant sub-cell mapping round trip (3×3×3)
  for (let i = 0; i < 3; i++) assert.equal(subCellIndexFromNorm(subCellCenterNorm(i, 3), 3), i);
  const sub = { x: 3, y: 3, z: 3 };
  assert.deepEqual(stepSelectorCell({ x: 2, y: 1, z: 0 }, { x: 1, y: -5, z: -1 }, sub), { x: 2, y: 0, z: 0 }, 'Quadrant sub-cell translation clamps to 0..2');
});

test('20. Spawning a Galaxy Cluster in an empty Overview cell & a Galaxy in an empty Quadrant sub-cell at selector coordinates', () => {
  const cfg = createGlobalConfig();
  let ov = generateUniverseOverview(cfg);
  const empty = ov.cells.find((c) => isCellEmptyRegion(ov, c));
  assert.ok(empty, 'Found an empty overview cell');
  const before = ov.clusters.length;
  const entry = addGalaxyCluster(cfg, empty.id, empty.grid);
  assert.deepEqual(entry.grid, { x: empty.grid.x, y: empty.grid.y, z: empty.grid.z }, 'Added cluster records selector cell coordinates');
  ov = generateUniverseOverview(cfg);
  assert.equal(ov.clusters.length, before + 1);
  const spawned = ov.clusters.find((c) => c.id === entry.id);
  const host = ov.cells.find((c) => c.id === spawned.cellId);
  assert.deepEqual(host.grid, empty.grid, 'Cluster spawned inside the exact selected empty cell');
  const halfCell = 1 / 8;
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(spawned.pos[k] - host.pos[k]) <= halfCell, 'Cluster lies within the selected cell bounds');
  assert.equal(isCellEmptyRegion(ov, host), false, 'Cell is occupied after adding');
  // Entering the quadrant of the newly populated cell shows its galaxies
  const q = generateQuadrant(host, cfg);
  assert.ok(q.galaxies.length > 0, 'New cluster quadrant has galaxies');

  // Quadrant: add a galaxy at an empty sub-cell center
  const sub = { x: 0, y: 2, z: 1 };
  const placement = { pos: [subCellCenterNorm(sub.x, 3), subCellCenterNorm(sub.y, 3), subCellCenterNorm(sub.z, 3)], subCell: [sub.x, sub.y, sub.z] };
  const gBefore = q.galaxies.length;
  const gEntry = addGalaxy(cfg, cellCoordKey(host.grid), placement);
  const q2 = generateQuadrant(ov.cells.find((c) => c.id === host.id), cfg);
  assert.equal(q2.galaxies.length, gBefore + 1, 'Galaxy added to quadrant');
  const ng = q2.galaxies.find((g) => g.id === gEntry.id);
  assert.ok(ng && ng.added, 'Added galaxy present');
  assert.deepEqual(ng.pos, placement.pos, 'Added galaxy placed exactly at the selector sub-cell center');
  assert.deepEqual([0, 1, 2].map((k) => subCellIndexFromNorm(ng.pos[k], 3)), [sub.x, sub.y, sub.z], 'Added galaxy sits in the selected sub-cell');
  // Sibling quadrants unaffected
  const other = ov.cells.find((c) => c.id !== host.id);
  assert.equal(generateQuadrant(other, cfg).galaxies.some((g) => g.added), false, 'Other quadrants get no added galaxy');
});

test('21. Expanding/reshaping the universe cube grid preserves authored clusters through Save/Load & Export', () => {
  const cfg = createGlobalConfig();
  let ov = generateUniverseOverview(cfg);
  const target = ov.cells.find((c) => c.grid.x === 6 && c.grid.y === 7 && c.grid.z === 5);
  const entry = addGalaxyCluster(cfg, target.id, target.grid);
  reseedEntity(cfg, target.id);
  const gEntry = addGalaxy(cfg, cellCoordKey(target.grid), { pos: [0, 0, 0], subCell: [1, 1, 1] });
  const legacyCell = ov.cells.find((c) => c.grid.x === 2 && c.grid.y === 1 && c.grid.z === 3);
  const legacy = addGalaxyCluster(cfg, legacyCell.id); // legacy entry without grid stamp

  // Expand to 12³
  assert.deepEqual(setUniverseGridDimensions(cfg, 12, 12, 12), { x: 12, y: 12, z: 12 });
  ov = generateUniverseOverview(cfg);
  assert.equal(ov.cells.length, 1728);
  assert.deepEqual(ov.gridDims, { x: 12, y: 12, z: 12 });
  let host = ov.cells.find((c) => ov.clusters.some((cl) => cl.id === entry.id && cl.cellId === c.id));
  assert.deepEqual(host.grid, { x: 6, y: 7, z: 5 }, 'Authored cluster stays at its cell coordinates after expansion');
  let lhost = ov.cells.find((c) => ov.clusters.some((cl) => cl.id === legacy.id && cl.cellId === c.id));
  assert.deepEqual(lhost.grid, { x: 2, y: 1, z: 3 }, 'Legacy added cluster stays at its coordinates after expansion');
  assert.ok(generateQuadrant(host, cfg).galaxies.some((g) => g.id === gEntry.id), 'Added galaxy stays in its quadrant after expansion');

  // Non-cubic reshape 6×4×8 (authored cluster at y=7 falls outside: retained in authoring, hidden)
  setUniverseGridDimensions(cfg, 6, 4, 8);
  ov = generateUniverseOverview(cfg);
  assert.equal(ov.cells.length, 6 * 4 * 8);
  assert.equal(ov.clusters.some((cl) => cl.id === entry.id), false, 'Cluster outside shrunken bounds hidden, not deleted');
  assert.ok(cfg.authoring.addedClusters.some((a) => a.id === entry.id), 'Out-of-bounds authored cluster retained');
  lhost = ov.cells.find((c) => ov.clusters.some((cl) => cl.id === legacy.id && cl.cellId === c.id));
  assert.deepEqual(lhost.grid, { x: 2, y: 1, z: 3 }, 'Legacy cluster kept at coordinates in non-cubic grid');

  // Expand again: restored
  setUniverseGridDimensions(cfg, 8, 8, 8);
  ov = generateUniverseOverview(cfg);
  host = ov.cells.find((c) => ov.clusters.some((cl) => cl.id === entry.id && cl.cellId === c.id));
  assert.deepEqual(host.grid, { x: 6, y: 7, z: 5 }, 'Authored cluster restored at its coordinates when expanded again');

  // Clamping
  assert.deepEqual(setUniverseGridDimensions(cfg, 1, 99, 6.4), { x: 2, y: 16, z: 6 }, 'Dimensions clamp to 2..16');
  setUniverseGridDimensions(cfg, 6, 4, 8);
  assert.equal(setUniverseSizeGly(cfg, 2.5), 2.5);

  // Save/Load & Export round trip (manifest globals.universe + authoring)
  const manifest = buildUniverseManifest({ config: cfg, authoring: serializeAuthoring(cfg.authoring) });
  const json = JSON.parse(JSON.stringify(manifest));
  assert.equal(json.globals.universe.gridX, 6);
  assert.equal(json.globals.universe.gridY, 4);
  assert.equal(json.globals.universe.gridZ, 8);
  assert.equal(json.globals.universe.sizeGly, 2.5);
  const loaded = createGlobalConfig({ ...json.globals, authoring: json.authoring || json.globals.authoring });
  assert.deepEqual(getUniverseGridDims(loaded), { x: 6, y: 4, z: 8 }, 'Grid dimensions survive Save/Load');
  assert.equal(loaded.universe.sizeGly, 2.5, 'Cube scale survives Save/Load');
  const lov = generateUniverseOverview(loaded);
  assert.equal(lov.cells.length, 192);
  const lhost2 = lov.cells.find((c) => lov.clusters.some((cl) => cl.id === legacy.id && cl.cellId === c.id));
  assert.deepEqual(lhost2.grid, { x: 2, y: 1, z: 3 }, 'Authored cluster survives Save/Load at its coordinates');
  setUniverseGridDimensions(loaded, 8, 8, 8);
  const lov2 = generateUniverseOverview(loaded);
  const restored = lov2.cells.find((c) => lov2.clusters.some((cl) => cl.id === entry.id && cl.cellId === c.id));
  assert.deepEqual(restored.grid, { x: 6, y: 7, z: 5 }, 'Out-of-bounds authored cluster restored after load + expand');

  // App wiring checks
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const appJs = fs.readFileSync(path.join(root, 'templates/visible-universe-engine-app.js'), 'utf8');
  assert.equal(appJs.includes('gGroup.add(buildGlowingCellCube'), false, 'Quadrant selector no longer parented to tilted galaxy group');
  assert.ok(appJs.includes('data-sel-step') && appJs.includes('selectorControlsHtml'), 'Selector translation controls wired');
  assert.ok(appJs.includes('pickGridCellFromTap'), 'Empty-cell tap selection wired');
  assert.ok(appJs.includes('btn-grid-expand') && appJs.includes('data-grid-preset'), 'Grid dimension controls wired');
  assert.ok(appJs.includes('controls.enableDamping = false'));
});

console.log(`\nALL ${passed}/${passed} VISIBLE UNIVERSE ENGINE TESTS PASSED.`);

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
  exportOpenUSD,
  buildProceduralPlanetMeshData,
  exportGLB,
  generateEngineImporters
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

console.log(`\nALL ${passed}/${passed} VISIBLE UNIVERSE ENGINE TESTS PASSED.`);

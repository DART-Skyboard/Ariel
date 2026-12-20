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

console.log(`\nALL ${passed}/${passed} VISIBLE UNIVERSE ENGINE TESTS PASSED.`);

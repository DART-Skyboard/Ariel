/**
 * Visible Universe Engine — Portable Clean Export Pipeline
 *
 * Produces:
 *   1. Universal Universe Manifest JSON (.vue.json)
 *   2. OpenUSD ASCII (.usda) scene hierarchy (Unreal, Unity, Blender, Godot compatible)
 *   3. Spec-compliant Binary glTF 2.0 (.glb) procedural planet/star/asteroid mesh
 *   4. Lightweight starter importer scripts for Unreal (Python), Unity (C#), Blender (Python), Godot (GDScript)
 *
 * Strictly strips all transient playable test-mode / explorer props and contains zero JOTS coupling.
 */

import { clamp } from "./prng.js";
import { generateWorldDetail } from "./hierarchy.js";

export const MANIFEST_SCHEMA = "visible-universe-engine/1.0";

const STRIPPED_KEYS = new Set([
  "testMode",
  "playMode",
  "playState",
  "explorerProp",
  "testCraft",
  "testCharacter",
  "cameraRig",
  "runtimeFps"
]);

function stripTransientFields(value) {
  if (Array.isArray(value)) return value.map(stripTransientFields);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (STRIPPED_KEYS.has(k)) continue;
      if (typeof v === "function") continue;
      out[k] = stripTransientFields(v);
    }
    return out;
  }
  return value;
}

/* ── 1. Universal Universe Manifest (.vue.json) ───────────────────── */

export function buildUniverseManifest(state) {
  const cleanState = stripTransientFields(state || {});
  const config = cleanState.config || {};
  const manifest = {
    schema: MANIFEST_SCHEMA,
    exportedAt: new Date().toISOString(),
    generator: "Visible Universe Engine (Standalone)",
    projectName: config.projectName || "Default Universe",
    seed: config.universe?.seed || "VU-7G4K-92LM",
    globals: {
      universe: config.universe || {},
      lod: config.lod || {},
      lighting: config.lighting || {},
      atmosphere: config.atmosphere || {},
      physics: config.physics || {},
      shaders: config.shaders || {},
      plugins: (config.plugins || []).map((p) => ({
        id: p.id,
        name: p.name,
        tier: p.tier,
        enabled: Boolean(p.enabled),
        version: p.version
      }))
    },
    customNames: cleanState.customNames || {},
    authoring: cleanState.authoring || config.authoring || null,
    focus: {
      tier: cleanState.activeTier || "overview",
      selectedCellId: cleanState.selectedCell?.id || null,
      selectedQuadrantCode: cleanState.selectedCell?.quadrantCode || null,
      selectedGalaxyId: cleanState.selectedGalaxy?.id || null,
      selectedStarSystemId: cleanState.selectedStarSystem?.id || null,
      selectedWorldId: cleanState.selectedWorld?.id || null
    },
    hierarchy: {
      quadrant: cleanState.quadrant ? {
        cellId: cleanState.quadrant.cellId,
        displayCode: cleanState.quadrant.displayCode,
        depthMly: cleanState.quadrant.depthMly,
        galaxies: (cleanState.quadrant.galaxies || []).map((g) => ({
          id: g.id, name: g.name, type: g.type, arms: g.arms,
          diameterKly: g.diameterKly, pos: g.pos, coreColor: g.coreColor, armColor: g.armColor
        }))
      } : null,
      galaxy: cleanState.galaxy ? {
        id: cleanState.galaxy.id,
        name: cleanState.galaxy.name,
        type: cleanState.galaxy.type,
        arms: cleanState.galaxy.arms,
        diameterKly: cleanState.galaxy.diameterKly,
        starSystems: (cleanState.galaxy.starSystems || []).map((s) => ({
          id: s.id, name: s.name, spectralClass: s.spectralClass,
          temperatureK: s.temperatureK, radiusSolar: s.radiusSolar, pos: s.pos
        }))
      } : null,
      starSystem: cleanState.starSystem ? {
        id: cleanState.starSystem.id,
        name: cleanState.starSystem.name,
        star: cleanState.starSystem.star,
        planets: cleanState.starSystem.planets,
        asteroidBelts: cleanState.starSystem.asteroidBelts,
        comets: cleanState.starSystem.comets
      } : null,
      world: cleanState.world ? {
        id: cleanState.world.id,
        name: cleanState.world.name,
        worldStyle: cleanState.world.worldStyle,
        radiusKm: cleanState.world.radiusKm,
        circumferenceKm: cleanState.world.circumferenceKm,
        gravityMs2: cleanState.world.gravityMs2,
        atmosphere: cleanState.world.atmosphere,
        water: cleanState.world.water,
        vegetation: cleanState.world.vegetation,
        seed: cleanState.world.seed
      } : null
    }
  };
  return manifest;
}

/* ── 2. OpenUSD ASCII (.usda) Scene Hierarchy ─────────────────────── */

function usdIdent(raw, fallback = "Node") {
  const cleaned = String(raw || fallback).replace(/[^A-Za-z0-9_]/g, "_");
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : (cleaned || fallback);
}

export function exportOpenUSD(state) {
  const m = buildUniverseManifest(state);
  const lines = [
    "#usda 1.0",
    "(",
    `    doc = "Exported by Visible Universe Engine — ${m.projectName}"`,
    "    metersPerUnit = 1",
    '    upAxis = "Y"',
    "    customLayerData = {",
    `        string schema = "${MANIFEST_SCHEMA}"`,
    `        string seed = "${m.seed}"`,
    `        double universeSizeGly = ${Number(m.globals.universe.sizeGly || 1.0)}`,
    `        int cellResolution = ${Number(m.globals.universe.cellResolution || 128)}`,
    "    }",
    ")",
    "",
    'def Xform "VisibleUniverse" (',
    '    kind = "assembly"',
    ")",
    "{",
    `    custom string vue:seed = "${m.seed}"`,
    `    custom string vue:lodPreset = "${m.globals.lod.qualityPreset || "MEDIUM"}"`,
    `    custom string vue:lodBias = "${m.globals.lod.bias || "balanced"}"`,
    `    custom bool vue:autoLod = ${m.globals.lod.autoLod !== false ? "true" : "false"}`,
    `    custom bool vue:autoTessellation = ${m.globals.lod.autoTessellation !== false ? "true" : "false"}`
  ];

  if (m.hierarchy.quadrant) {
    const q = m.hierarchy.quadrant;
    const qName = usdIdent(q.cellId, "Quadrant");
    lines.push(`    def Xform "${qName}" {`);
    lines.push(`        custom string vue:displayCode = "${q.displayCode || q.cellId}"`);
    lines.push(`        custom double vue:depthMly = ${Number(q.depthMly || 512)}`);
    for (const g of (q.galaxies || []).slice(0, 24)) {
      const gName = usdIdent(`${g.name}_${g.id}`, "Galaxy");
      const [gx, gy, gz] = g.pos || [0, 0, 0];
      lines.push(`        def Xform "${gName}" {`);
      lines.push(`            double3 xformOp:translate = (${(gx * 100).toFixed(3)}, ${(gy * 100).toFixed(3)}, ${(gz * 100).toFixed(3)})`);
      lines.push('            uniform token[] xformOpOrder = ["xformOp:translate"]');
      lines.push(`            custom string vue:galaxyType = "${g.type}"`);
      lines.push(`            custom double vue:diameterKly = ${Number(g.diameterKly || 100)}`);
      lines.push("        }");
    }
    lines.push("    }");
  }

  if (m.hierarchy.starSystem) {
    const sys = m.hierarchy.starSystem;
    const sysName = usdIdent(sys.name, "StarSystem");
    lines.push(`    def Xform "${sysName}" {`);
    if (sys.star) {
      lines.push('        def Sphere "PrimaryStar" {');
      lines.push(`            double radius = ${(Number(sys.star.radiusSolar || 1) * 10).toFixed(3)}`);
      lines.push(`            custom string vue:spectralClass = "${sys.star.spectralClass}"`);
      lines.push(`            custom double vue:temperatureK = ${Number(sys.star.temperatureK || 5778)}`);
      lines.push("        }");
    }
    for (const p of (sys.planets || [])) {
      const pName = usdIdent(p.name, "Planet");
      const ox = (Number(p.orbitAU || 1) * 40).toFixed(3);
      const rad = (Number(p.radiusKm || 6371) / 2000).toFixed(3);
      lines.push(`        def Sphere "${pName}" {`);
      lines.push(`            double radius = ${rad}`);
      lines.push(`            double3 xformOp:translate = (${ox}, 0, 0)`);
      lines.push('            uniform token[] xformOpOrder = ["xformOp:translate"]');
      lines.push(`            custom string vue:worldStyle = "${p.worldStyle}"`);
      lines.push(`            custom double vue:orbitAU = ${Number(p.orbitAU || 1)}`);
      lines.push(`            custom double vue:gravityMs2 = ${Number(p.gravityMs2 || 9.81)}`);
      lines.push(`            custom double vue:pressureAtm = ${Number(p.pressureAtm || 1.0)}`);
      lines.push(`            custom bool vue:hasOcean = ${p.hasOcean ? "true" : "false"}`);
      lines.push("        }");
    }
    lines.push("    }");
  }

  lines.push("}", "");
  return lines.join("\n");
}

/* ── 3. Procedural Planet/World Mesh + Binary glTF 2.0 (.glb) ─────── */

function hexToRgb01(hex) {
  const h = String(hex || "#808080").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0x808080;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function buildProceduralPlanetMeshData(worldInput, segments = 32) {
  const world = typeof worldInput?.terrainHeight === "function"
    ? worldInput
    : generateWorldDetail(worldInput || { id: "VUE-WORLD-1", worldStyle: "lush" });

  const seg = clamp(Math.round(segments), 8, 96);
  const latCount = seg;
  const lonCount = seg * 2;
  const vertCount = (latCount + 1) * (lonCount + 1);

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const pal = world.palette || {};
  const cDeep = hexToRgb01(pal.deepSea || "#0a2a4a");
  const cShal = hexToRgb01(pal.shallowSea || "#167a8a");
  const cSand = hexToRgb01(pal.sand || "#c7b28a");
  const cLow  = hexToRgb01(pal.lowland || "#2d6a42");
  const cHigh = hexToRgb01(pal.highland || "#4e5d44");
  const cPeak = hexToRgb01(pal.peak || "#dce4ea");

  const hasOcean = Boolean(world.water?.hasOcean);
  const seaLevel = world.water?.seaLevelNorm ?? 0.0;
  const spacing = 1.0 / seg;

  let vIdx = 0;
  for (let lat = 0; lat <= latCount; lat++) {
    const v = lat / latCount;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let lon = 0; lon <= lonCount; lon++) {
      const u = lon / lonCount;
      const phi = u * Math.PI * 2;
      const nx = sinT * Math.cos(phi);
      const ny = cosT;
      const nz = sinT * Math.sin(phi);

      const rawH = world.terrainHeight(nx, ny, nz, spacing);
      const clampedH = hasOcean && rawH < seaLevel ? seaLevel : rawH;
      const r = 1.0 + clampedH;

      positions[vIdx * 3] = nx * r;
      positions[vIdx * 3 + 1] = ny * r;
      positions[vIdx * 3 + 2] = nz * r;

      normals[vIdx * 3] = nx;
      normals[vIdx * 3 + 1] = ny;
      normals[vIdx * 3 + 2] = nz;

      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = v;

      let rgb;
      if (hasOcean && rawH < seaLevel) {
        const depthT = clamp((seaLevel - rawH) / 0.045, 0, 1);
        rgb = [
          cShal[0] + (cDeep[0] - cShal[0]) * depthT,
          cShal[1] + (cDeep[1] - cShal[1]) * depthT,
          cShal[2] + (cDeep[2] - cShal[2]) * depthT
        ];
      } else if (hasOcean && rawH < seaLevel + 0.008) {
        rgb = cSand;
      } else if (rawH < 0.028) {
        rgb = cLow;
      } else if (rawH < 0.052) {
        rgb = cHigh;
      } else {
        rgb = cPeak;
      }

      colors[vIdx * 3] = rgb[0];
      colors[vIdx * 3 + 1] = rgb[1];
      colors[vIdx * 3 + 2] = rgb[2];
      vIdx++;
    }
  }

  const triCount = latCount * lonCount * 2;
  const indices = new Uint32Array(triCount * 3);
  let iIdx = 0;
  for (let lat = 0; lat < latCount; lat++) {
    for (let lon = 0; lon < lonCount; lon++) {
      const a = lat * (lonCount + 1) + lon;
      const b = a + lonCount + 1;
      indices[iIdx++] = a;
      indices[iIdx++] = b;
      indices[iIdx++] = a + 1;
      indices[iIdx++] = b;
      indices[iIdx++] = b + 1;
      indices[iIdx++] = a + 1;
    }
  }

  return { name: world.name || "ProceduralWorld", positions, normals, colors, uvs, indices };
}

export function exportGLB(worldInput, segments = 32) {
  const mesh = buildProceduralPlanetMeshData(worldInput, segments);

  // Compute min/max for POSITION accessor (required by glTF 2.0 spec)
  const posMin = [Infinity, Infinity, Infinity];
  const posMax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = mesh.positions[i + k];
      if (v < posMin[k]) posMin[k] = v;
      if (v > posMax[k]) posMax[k] = v;
    }
  }

  const chunks = [
    new Uint8Array(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength),
    new Uint8Array(mesh.normals.buffer, mesh.normals.byteOffset, mesh.normals.byteLength),
    new Uint8Array(mesh.colors.buffer, mesh.colors.byteOffset, mesh.colors.byteLength),
    new Uint8Array(mesh.uvs.buffer, mesh.uvs.byteOffset, mesh.uvs.byteLength),
    new Uint8Array(mesh.indices.buffer, mesh.indices.byteOffset, mesh.indices.byteLength)
  ];

  const offsets = [];
  let binLen = 0;
  for (const c of chunks) {
    offsets.push(binLen);
    binLen += c.byteLength;
    const pad = (4 - (binLen % 4)) % 4;
    binLen += pad;
  }

  const binBuf = new Uint8Array(binLen);
  for (let i = 0; i < chunks.length; i++) {
    binBuf.set(chunks[i], offsets[i]);
  }

  const vCount = mesh.positions.length / 3;
  const gltf = {
    asset: { version: "2.0", generator: "Visible Universe Engine GLB Exporter" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: mesh.name }],
    materials: [{
      name: "ProceduralWorldPBR",
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0.05,
        roughnessFactor: 0.82
      }
    }],
    meshes: [{
      name: mesh.name,
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2, TEXCOORD_0: 3 },
        indices: 4,
        material: 0
      }]
    }],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: chunks[0].byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: chunks[1].byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: chunks[2].byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[3], byteLength: chunks[3].byteLength, target: 34962 },
      { buffer: 0, byteOffset: offsets[4], byteLength: chunks[4].byteLength, target: 34963 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vCount, type: "VEC3", min: posMin, max: posMax },
      { bufferView: 1, componentType: 5126, count: vCount, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: vCount, type: "VEC3" },
      { bufferView: 3, componentType: 5126, count: vCount, type: "VEC2" },
      { bufferView: 4, componentType: 5125, count: mesh.indices.length, type: "SCALAR" }
    ]
  };

  const enc = new TextEncoder();
  const jsonRaw = enc.encode(JSON.stringify(gltf));
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonLen = jsonRaw.byteLength + jsonPad;
  const totalLen = 12 + 8 + jsonLen + 8 + binLen;

  const glb = new Uint8Array(totalLen);
  const view = new DataView(glb.buffer);

  // Header: magic "glTF", version 2, total length
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);

  // JSON chunk
  view.setUint32(12, jsonLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.set(jsonRaw, 20);
  for (let i = 0; i < jsonPad; i++) glb[20 + jsonRaw.byteLength + i] = 0x20;

  // BIN chunk
  const binOff = 20 + jsonLen;
  view.setUint32(binOff, binLen, true);
  view.setUint32(binOff + 4, 0x004e4942, true);
  glb.set(binBuf, binOff + 8);

  return glb;
}

/* ── 4. Starter Engine Importer Scripts ───────────────────────────── */

export function generateEngineImporters(projectName = "Default Universe") {
  const safeName = String(projectName || "Default Universe").replace(/"/g, "'");
  return {
    "importers/import_vue_unreal.py": `# Visible Universe Engine -> Unreal Engine 5 Python Importer
# Project: ${safeName}
import json, unreal

def import_vue_manifest(manifest_path):
    with open(manifest_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    sys_data = (data.get("hierarchy") or {}).get("starSystem") or {}
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for p in sys_data.get("planets", []):
        loc = unreal.Vector(float(p.get("orbitAU", 1.0)) * 4000.0, 0.0, 0.0)
        actor = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, loc)
        actor.set_actor_label(p.get("name", "Planet"))
    unreal.log("Imported Visible Universe manifest: " + data.get("projectName", ""))
`,
    "importers/VisibleUniverseImporter.cs": `// Visible Universe Engine -> Unity Editor C# Importer
// Project: ${safeName}
using System.IO;
using UnityEditor;
using UnityEngine;

public static class VisibleUniverseImporter {
    [MenuItem("Tools/Visible Universe/Import Manifest (.vue.json)")]
    public static void ImportManifest() {
        string path = EditorUtility.OpenFilePanel("Select Visible Universe Manifest", "", "json");
        if (string.IsNullOrEmpty(path)) return;
        string json = File.ReadAllText(path);
        var root = new GameObject("VisibleUniverse_Root");
        Debug.Log("[VisibleUniverseEngine] Loaded manifest (" + json.Length + " bytes) into " + root.name);
    }
}
`,
    "importers/import_vue_blender.py": `# Visible Universe Engine -> Blender 4.x Python Importer
# Project: ${safeName}
import json, bpy

def import_vue_manifest(manifest_path):
    with open(manifest_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    coll = bpy.data.collections.new(data.get("projectName", "VisibleUniverse"))
    bpy.context.scene.collection.children.link(coll)
    sys_data = (data.get("hierarchy") or {}).get("starSystem") or {}
    for p in sys_data.get("planets", []):
        bpy.ops.mesh.primitive_uv_sphere_add(
            radius=max(0.5, float(p.get("radiusKm", 6371)) / 2000.0),
            location=(float(p.get("orbitAU", 1.0)) * 20.0, 0.0, 0.0)
        )
        obj = bpy.context.active_object
        obj.name = p.get("name", "Planet")
`,
    "importers/visible_universe_importer.gd": `# Visible Universe Engine -> Godot 4 GDScript Importer
# Project: ${safeName}
@tool
extends Node3D

@export_file("*.json") var manifest_path: String = ""

func load_visible_universe() -> void:
	if manifest_path.is_empty():
		return
	var raw := FileAccess.get_file_as_string(manifest_path)
	var data = JSON.parse_string(raw)
	if typeof(data) != TYPE_DICTIONARY:
		return
	var sys = data.get("hierarchy", {}).get("starSystem", {})
	for p in sys.get("planets", []):
		var mi := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = max(0.5, float(p.get("radiusKm", 6371.0)) / 2000.0)
		mi.mesh = sphere
		mi.name = str(p.get("name", "Planet"))
		mi.position = Vector3(float(p.get("orbitAU", 1.0)) * 20.0, 0.0, 0.0)
		add_child(mi)
`
  };
}

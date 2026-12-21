/**
 * Visible Universe Engine — Unified Floating-Origin Continuous Star System & 360° Sphere-LOD Controller
 * Renders the entire active star system in one continuous camera-relative floating-origin 3D space:
 *  - Active planet or moon: full 360° camera-centered cube-sphere quadtree LOD with crack-free skirts,
 *    spherical sea-level ocean shell, and dual-mode volumetric atmosphere (inside Rayleigh/Mie sky dome
 *    seamlessly transitioning to outer orbital Fresnel atmospheric limb shell as you ascend).
 *  - All moons, sibling planets, and 1-3 host stars in the same continuous space at real-time ephemeris positions.
 *  - Radial spherical 6'1" (1.854 m) walking with local-up gravity and altitude-scaled seamless Free-Fly.
 */

import * as THREE from "three";
import {
  FIRST_PERSON_EYE_HEIGHT_M,
  generateWorldDetail,
  computeStarSystemEphemeris,
  computePlanetSurfaceSky,
  computePlayableSphereRadiusM,
  samplePlanetSurfaceRadius,
  selectSphereQuadtreeLeaves,
  buildSpherePatchMeshData
} from "./engine/visible-universe/index.js";
import { createPlanetSurfaceSkySystem } from "./visible-universe-sky.js";

const AU_TO_SPACE_M = 46000;
const STYLE_HEX = { lush: 0x3b9e6c, mesa: 0xc87444, ice: 0x9cd8f5, crater: 0x868c96, volcanic: 0xd94e28 };

function normalize3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/* ── Outer Volumetric Orbital Atmosphere Limb Shader ──────────────── */

function createOuterAtmosphereLimbMesh(radiusM, rayleighHex) {
  const geo = new THREE.SphereGeometry(radiusM * 1.14, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uAtmoColor: { value: new THREE.Color(rayleighHex || "#54a8ff") },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5) },
      uOpacity: { value: 0.85 }
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uAtmoColor;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize(vNormalWorld);
        // BackSide normal points outward; grazing limb has small |dot(n, view)|
        float rim = pow(clamp(1.0 - abs(dot(n, normalize(vViewDir))), 0.0, 1.0), 2.8);
        float sunLit = smoothstep(-0.28, 0.45, dot(n, normalize(uSunDir)));
        float twilight = smoothstep(-0.30, 0.05, dot(n, normalize(uSunDir))) * (1.0 - smoothstep(0.05, 0.45, dot(n, normalize(uSunDir))));
        vec3 col = mix(uAtmoColor, vec3(1.0, 0.48, 0.22), twilight * 0.65) * (0.12 + 0.95 * sunLit);
        float alpha = rim * (0.14 + 0.86 * sunLit) * uOpacity;
        gl_FragColor = vec4(col * alpha * 1.4, alpha);
      }
    `
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 8;
  mesh.name = "OuterAtmosphereLimb";
  return { mesh, material: mat };
}

/* ── Unified Continuous Star System Space Controller ──────────────── */

export function createContinuousStarSystemSpace({ starSystem, initialPlanet, config, names, galaxy, wireframe = false }) {
  const root = new THREE.Group();
  root.name = "ContinuousStarSystemSpace";

  // 1. Build visitable body registry (every planet + every moon in the star system)
  const bodies = [];
  const bodyById = new Map();

  for (const p of (starSystem.planets || [])) {
    const pWorld = generateWorldDetail(p, config, names);
    const pRadiusM = computePlayableSphereRadiusM(p.radiusKm, false);
    const pBody = {
      id: p.id,
      name: p.name,
      type: "planet",
      planetRef: p,
      parentPlanetId: p.id,
      world: pWorld,
      radiusM: pRadiusM,
      atmoHeightM: pWorld.atmosphere.enabled ? Math.max(220, pRadiusM * 0.22) : 0,
      pos: [0, 0, 0], // Float64 world meters
      proxyGroup: null
    };
    bodies.push(pBody);
    bodyById.set(pBody.id, pBody);

    for (let mi = 0; mi < (p.moons || []).length; mi++) {
      const m = p.moons[mi];
      const mWorld = generateWorldDetail({
        id: m.id,
        name: m.name,
        isMoon: true,
        seed: m.seed,
        worldStyle: m.worldStyle || (mi % 3 === 1 ? "ice" : "crater"),
        radiusKm: m.radiusKm,
        gravityMs2: Number(((m.radiusKm / 6371) * 9.81).toFixed(2)),
        pressureAtm: m.pressureAtm != null ? m.pressureAtm : (mi % 3 === 1 ? 0.08 : 0.0),
        hasOcean: Boolean(m.hasOcean),
        axialTilt: 0.08,
        axialTiltDeg: 4.6,
        rotationPeriodHours: Number((m.orbitalPeriodDays * 24).toFixed(1)),
        orbitalPeriodDays: p.orbitalPeriodDays,
        orbitAU: p.orbitAU,
        moons: []
      }, config, names);
      const mRadiusM = computePlayableSphereRadiusM(m.radiusKm, true);
      const mBody = {
        id: m.id,
        name: m.name,
        type: "moon",
        moonIndex: mi,
        moonRef: m,
        planetRef: p,
        parentPlanetId: p.id,
        world: mWorld,
        radiusM: mRadiusM,
        atmoHeightM: mWorld.atmosphere.enabled ? Math.max(90, mRadiusM * 0.16) : 0,
        orbitDistM: pRadiusM * (3.9 + mi * 2.5),
        pos: [0, 0, 0],
        proxyGroup: null
      };
      bodies.push(mBody);
      bodyById.set(mBody.id, mBody);
    }
  }

  // 2. Create 3D proxy meshes for all bodies (hidden when a body is currently active as full 360° LOD sphere)
  const proxyContainer = new THREE.Group();
  proxyContainer.name = "StarSystemBodies";
  root.add(proxyContainer);

  for (const b of bodies) {
    const grp = new THREE.Group();
    grp.name = "BodyProxy_" + b.id;
    const colHex = b.type === "moon"
      ? (b.moonRef?.color || "#d4d8e0")
      : (STYLE_HEX[b.world.worldStyle] || 0x60a5fa);
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(b.radiusM, 32, 22),
      new THREE.MeshStandardMaterial({
        color: colHex,
        roughness: b.world.worldStyle === "ice" ? 0.42 : 0.88,
        metalness: 0.05
      })
    );
    grp.add(sphere);
    if (b.type === "planet" && b.planetRef.hasRings) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(b.radiusM * 1.38, b.radiusM * 2.15, 56),
        new THREE.MeshBasicMaterial({ color: 0xcbd5e1, side: THREE.DoubleSide, transparent: true, opacity: 0.42 })
      );
      ring.rotation.x = 1.42;
      grp.add(ring);
    }
    if (b.world.atmosphere.enabled) {
      const limb = createOuterAtmosphereLimbMesh(b.radiusM, b.world.atmosphere.rayleighColor);
      grp.add(limb.mesh);
      grp.userData.limb = limb;
    }
    proxyContainer.add(grp);
    b.proxyGroup = grp;
  }

  // 3. Active 360° Cube-Sphere Quadtree LOD Container
  const lodGroup = new THREE.Group();
  lodGroup.name = "ActivePlanetSphereLOD";
  root.add(lodGroup);

  let activeBody = bodyById.get(initialPlanet?.id) || bodies[0];
  let patchMap = new Map(); // key -> { mesh, centerOffset, level }
  let activeOceanMesh = null;
  let activeLimb = null;
  let terrainMaterial = null;
  let skySystem = null;
  let lastLodCamLocal = [1e9, 1e9, 1e9];
  let activeStats = { leafCount: 0, maxLevel: 0, triangleCount: 0 };

  // 4. Player Float64 World Position & Radial Spherical Orientation Frame
  const playerPos = [0, 0, 0]; // Float64 meters in continuous star system space
  let radialVel = 0;
  let onGround = true;
  let localUp = [0, 1, 0];
  let localNorth = [0, 0, -1];
  let fpYaw = 0;
  let fpPitch = 0.14;
  let altitudeM = FIRST_PERSON_EYE_HEIGHT_M;
  let atmoAltitudeFactor = 1.0;
  let autopilotTargetId = null;
  let onActiveBodyChange = null;

  function clearActiveLodMeshes() {
    for (const entry of patchMap.values()) {
      lodGroup.remove(entry.mesh);
      entry.mesh.geometry.dispose();
    }
    patchMap.clear();
    if (activeOceanMesh) {
      lodGroup.remove(activeOceanMesh);
      activeOceanMesh.geometry.dispose();
      activeOceanMesh.material.dispose();
      activeOceanMesh = null;
    }
    if (activeLimb) {
      lodGroup.remove(activeLimb.mesh);
      activeLimb.mesh.geometry.dispose();
      activeLimb.material.dispose();
      activeLimb = null;
    }
    if (terrainMaterial) {
      terrainMaterial.dispose();
      terrainMaterial = null;
    }
  }

  function activateBody(body) {
    clearActiveLodMeshes();
    if (skySystem) {
      root.remove(skySystem.group);
      skySystem.dispose();
      skySystem = null;
    }

    activeBody = body;
    for (const b of bodies) {
      if (b.proxyGroup) b.proxyGroup.visible = (b.id !== activeBody.id);
    }

    terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: activeBody.world.worldStyle === "ice" ? 0.38 : 0.86,
      metalness: 0.04,
      wireframe: Boolean(wireframe)
    });

    // Full 360° spherical sea-level water shell
    if (activeBody.world.water.hasOcean) {
      const s = samplePlanetSurfaceRadius(activeBody.world, [0, 1, 0], activeBody.radiusM);
      const oceanGeo = new THREE.SphereGeometry(s.seaRadiusM, 64, 40);
      const oceanMat = new THREE.MeshPhysicalMaterial({
        color: activeBody.world.water.shallowColor,
        roughness: 0.14,
        metalness: 0.06,
        transparent: true,
        opacity: 0.72,
        clearcoat: 0.82
      });
      activeOceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
      activeOceanMesh.name = "SphericalOceanShell";
      lodGroup.add(activeOceanMesh);
    }

    // Outer volumetric Fresnel atmosphere limb shell (smoothly takes over as you ascend into space)
    if (activeBody.world.atmosphere.enabled) {
      activeLimb = createOuterAtmosphereLimbMesh(activeBody.radiusM, activeBody.world.atmosphere.rayleighColor);
      lodGroup.add(activeLimb.mesh);
    }

    // Volumetric translucent inside-atmosphere sky dome + rotating starfield/galaxy + host stars
    const parentPlanet = activeBody.planetRef || initialPlanet;
    skySystem = createPlanetSurfaceSkySystem(starSystem, parentPlanet, activeBody.world, galaxy);
    root.add(skySystem.group);
    lastLodCamLocal = [1e9, 1e9, 1e9];

    if (typeof onActiveBodyChange === "function") onActiveBodyChange(activeBody);
  }

  function updateEphemerisPositions(simTimeSec) {
    const eph = computeStarSystemEphemeris(starSystem, simTimeSec);
    for (const ep of eph.planets) {
      const pBody = bodyById.get(ep.id);
      if (!pBody) continue;
      pBody.pos[0] = ep.posAU[0] * AU_TO_SPACE_M;
      pBody.pos[1] = ep.posAU[1] * AU_TO_SPACE_M;
      pBody.pos[2] = ep.posAU[2] * AU_TO_SPACE_M;
      for (let mi = 0; mi < ep.moons.length; mi++) {
        const em = ep.moons[mi];
        const mBody = bodyById.get(em.id);
        if (!mBody) continue;
        const dist = mBody.orbitDistM;
        const inc = em.inclinationRad || 0;
        mBody.pos[0] = pBody.pos[0] + Math.cos(em.currentPhase) * dist;
        mBody.pos[1] = pBody.pos[1] + Math.sin(em.currentPhase) * dist * Math.sin(inc);
        mBody.pos[2] = pBody.pos[2] + Math.sin(em.currentPhase) * dist * Math.cos(inc);
      }
    }
    return eph;
  }

  function rebuildTangentFrame(newUp) {
    localUp = normalize3(newUp);
    // Parallel-transport localNorth onto tangent plane perpendicular to localUp
    const d = dot3(localNorth, localUp);
    let nx = localNorth[0] - localUp[0] * d;
    let ny = localNorth[1] - localUp[1] * d;
    let nz = localNorth[2] - localUp[2] * d;
    if (Math.hypot(nx, ny, nz) < 1e-4) {
      const fallback = Math.abs(localUp[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const c = cross3(fallback, localUp);
      nx = c[0]; ny = c[1]; nz = c[2];
    }
    localNorth = normalize3([nx, ny, nz]);
  }

  function getBasisVectors() {
    const east = normalize3(cross3(localNorth, localUp));
    const north = normalize3(cross3(localUp, east));
    const cosY = Math.cos(fpYaw), sinY = Math.sin(fpYaw);
    const cosP = Math.cos(fpPitch), sinP = Math.sin(fpPitch);
    // Horizontal forward/right on the sphere tangent plane
    const fwdHoriz = normalize3([
      north[0] * cosY - east[0] * sinY,
      north[1] * cosY - east[1] * sinY,
      north[2] * cosY - east[2] * sinY
    ]);
    const rightHoriz = normalize3(cross3(fwdHoriz, localUp));
    // 3D look direction including pitch
    const lookDir = normalize3([
      fwdHoriz[0] * cosP + localUp[0] * sinP,
      fwdHoriz[1] * cosP + localUp[1] * sinP,
      fwdHoriz[2] * cosP + localUp[2] * sinP
    ]);
    return { up: localUp, east, north, fwdHoriz, rightHoriz, lookDir };
  }

  function placePlayerOnSurface(bodyId, simTimeSec = 0, unitDir = [0, 1, 0]) {
    updateEphemerisPositions(simTimeSec);
    const target = bodyById.get(bodyId) || activeBody;
    if (target.id !== activeBody.id) activateBody(target);
    let u = normalize3(unitDir);
    // Ocean worlds: land the 6'1" walker on dry ground (spiral search) instead of a flat sea surface
    if (activeBody.world?.water?.hasOcean) {
      const isDry = (d) => {
        const smp = samplePlanetSurfaceRadius(activeBody.world, d, activeBody.radiusM, 0.01);
        return smp.terrainRadiusM > smp.seaRadiusM + 1.2;
      };
      if (!isDry(u)) {
        const ref = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const t1 = normalize3(cross3(ref, u));
        const t2 = normalize3(cross3(u, t1));
        let found = null;
        for (let ring = 1; ring <= 40 && !found; ring++) {
          const ang = ring * 0.035;
          for (let k = 0; k < 16; k++) {
            const th = (k / 16) * 6.2831853 + ring * 0.4;
            const c = Math.cos(th) * ang, sn = Math.sin(th) * ang;
            const d = normalize3([
              u[0] + t1[0] * c + t2[0] * sn,
              u[1] + t1[1] * c + t2[1] * sn,
              u[2] + t1[2] * c + t2[2] * sn
            ]);
            if (isDry(d)) { found = d; break; }
          }
        }
        if (found) u = found;
      }
    }
    const s = samplePlanetSurfaceRadius(activeBody.world, u, activeBody.radiusM, 0.01);
    const rEye = s.surfaceRadiusM + FIRST_PERSON_EYE_HEIGHT_M;
    playerPos[0] = activeBody.pos[0] + u[0] * rEye;
    playerPos[1] = activeBody.pos[1] + u[1] * rEye;
    playerPos[2] = activeBody.pos[2] + u[2] * rEye;
    radialVel = 0;
    onGround = true;
    localNorth = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [0, 0, -1];
    rebuildTangentFrame(u);
    fpYaw = 0;
    fpPitch = 0.14;
    altitudeM = FIRST_PERSON_EYE_HEIGHT_M;
    autopilotTargetId = null;
  }

  function updateQuadtreeMeshes(forceAll = false) {
    const camLocal = [
      playerPos[0] - activeBody.pos[0],
      playerPos[1] - activeBody.pos[1],
      playerPos[2] - activeBody.pos[2]
    ];
    const moved = Math.hypot(
      camLocal[0] - lastLodCamLocal[0],
      camLocal[1] - lastLodCamLocal[1],
      camLocal[2] - lastLodCamLocal[2]
    );
    if (!forceAll && moved < Math.max(1.5, altitudeM * 0.04) && patchMap.size > 0) return;
    lastLodCamLocal = camLocal;

    const maxLvl = altitudeM < 300 ? 6 : altitudeM < 1200 ? 5 : 4;
    const leaves = selectSphereQuadtreeLeaves(activeBody.world, activeBody.radiusM, camLocal, {
      maxLevel: maxLvl,
      minLevel: 1,
      splitFactor: 2.1,
      maxLeaves: 92
    });

    const wanted = new Set(leaves.map((l) => l.key));
    for (const [key, entry] of patchMap.entries()) {
      if (!wanted.has(key)) {
        lodGroup.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        patchMap.delete(key);
      }
    }

    let builtThisFrame = 0;
    const budget = forceAll ? 120 : 18;
    let maxSeenLevel = 0;
    let totalTris = 0;

    for (const leaf of leaves) {
      if (leaf.level > maxSeenLevel) maxSeenLevel = leaf.level;
      let entry = patchMap.get(leaf.key);
      if (!entry && builtThisFrame < budget) {
        const data = buildSpherePatchMeshData(activeBody.world, activeBody.radiusM, leaf, 12);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
        geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
        geo.setAttribute("color", new THREE.BufferAttribute(data.colors, 3));
        geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
        const mesh = new THREE.Mesh(geo, terrainMaterial);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.frustumCulled = true;
        lodGroup.add(mesh);
        entry = { mesh, centerOffset: data.centerOffset, level: data.level, triangleCount: data.triangleCount };
        patchMap.set(leaf.key, entry);
        builtThisFrame++;
      }
      if (entry) totalTris += entry.triangleCount;
    }

    activeStats = { leafCount: patchMap.size, maxLevel: maxSeenLevel, triangleCount: totalTris };
  }

  function checkNearestBodyPromotion() {
    // Seamlessly promote any moon or sibling planet when the player flies close to it!
    let bestBody = activeBody;
    let bestScore = Math.hypot(
      playerPos[0] - activeBody.pos[0],
      playerPos[1] - activeBody.pos[1],
      playerPos[2] - activeBody.pos[2]
    ) - activeBody.radiusM;

    for (const b of bodies) {
      if (b.id === activeBody.id) continue;
      const dSurf = Math.hypot(
        playerPos[0] - b.pos[0],
        playerPos[1] - b.pos[1],
        playerPos[2] - b.pos[2]
      ) - b.radiusM;
      if (dSurf < b.radiusM * 3.8 && dSurf < bestScore * 0.88) {
        bestScore = dSurf;
        bestBody = b;
      }
    }
    if (bestBody.id !== activeBody.id) {
      activateBody(bestBody);
      const u = normalize3([
        playerPos[0] - activeBody.pos[0],
        playerPos[1] - activeBody.pos[1],
        playerPos[2] - activeBody.pos[2]
      ]);
      rebuildTangentFrame(u);
      updateQuadtreeMeshes(true);
    }
  }

  function stepMotion({ dt, navMode, moveF, moveR, moveU, playSpeed, simTimeSec }) {
    // Save previous active body position so orbiting planet carries walking player with it!
    const prevBodyPos = [activeBody.pos[0], activeBody.pos[1], activeBody.pos[2]];
    updateEphemerisPositions(simTimeSec);
    const bodyDelta = [
      activeBody.pos[0] - prevBodyPos[0],
      activeBody.pos[1] - prevBodyPos[1],
      activeBody.pos[2] - prevBodyPos[2]
    ];
    if (altitudeM < activeBody.radiusM * 2.5) {
      playerPos[0] += bodyDelta[0];
      playerPos[1] += bodyDelta[1];
      playerPos[2] += bodyDelta[2];
    }

    // Optional smooth autopilot flight toward a selected moon or sibling planet
    if (autopilotTargetId) {
      const tgt = bodyById.get(autopilotTargetId);
      if (!tgt) { autopilotTargetId = null; }
      else {
        const dx = tgt.pos[0] - playerPos[0];
        const dy = tgt.pos[1] - playerPos[1];
        const dz = tgt.pos[2] - playerPos[2];
        const dist = Math.hypot(dx, dy, dz);
        const stopDist = tgt.radiusM * 1.48;
        if (dist <= stopDist + 25) {
          autopilotTargetId = null;
          if (tgt.id !== activeBody.id) activateBody(tgt);
          const u = normalize3([playerPos[0] - tgt.pos[0], playerPos[1] - tgt.pos[1], playerPos[2] - tgt.pos[2]]);
          rebuildTangentFrame(u);
        } else {
          const dir = [dx / dist, dy / dist, dz / dist];
          const speed = Math.max(120, Math.min(28000, (dist - stopDist) * 1.65));
          const step = Math.min(dist - stopDist, speed * dt);
          playerPos[0] += dir[0] * step;
          playerPos[1] += dir[1] * step;
          playerPos[2] += dir[2] * step;
        }
      }
    }

    const basis = getBasisVectors();

    if (navMode === "first-person") {
      // 360° Spherical Walking with Radial Gravity & 6'1" (1.854 m) Eye Height
      const walkSpeed = 6.5 * playSpeed * dt;
      playerPos[0] += (basis.fwdHoriz[0] * moveF + basis.rightHoriz[0] * moveR) * walkSpeed;
      playerPos[1] += (basis.fwdHoriz[1] * moveF + basis.rightHoriz[1] * moveR) * walkSpeed;
      playerPos[2] += (basis.fwdHoriz[2] * moveF + basis.rightHoriz[2] * moveR) * walkSpeed;

      const rel = [playerPos[0] - activeBody.pos[0], playerPos[1] - activeBody.pos[1], playerPos[2] - activeBody.pos[2]];
      const curR = Math.hypot(rel[0], rel[1], rel[2]) || activeBody.radiusM;
      const u = [rel[0] / curR, rel[1] / curR, rel[2] / curR];
      rebuildTangentFrame(u);

      const sample = samplePlanetSurfaceRadius(activeBody.world, u, activeBody.radiusM, 0.01);
      const targetEyeR = sample.surfaceRadiusM + FIRST_PERSON_EYE_HEIGHT_M;

      if (moveU > 0 && onGround) {
        radialVel = 5.4;
        onGround = false;
      }
      const g = Math.max(1.2, activeBody.world.gravityMs2 || 9.81);
      radialVel -= g * dt;
      let nextR = curR + radialVel * dt;
      if (nextR <= targetEyeR) {
        nextR = targetEyeR;
        radialVel = 0;
        onGround = true;
      }
      playerPos[0] = activeBody.pos[0] + u[0] * nextR;
      playerPos[1] = activeBody.pos[1] + u[1] * nextR;
      playerPos[2] = activeBody.pos[2] + u[2] * nextR;
      altitudeM = Math.max(FIRST_PERSON_EYE_HEIGHT_M, nextR - sample.surfaceRadiusM);
    } else if (navMode === "free-fly" && !autopilotTargetId) {
      // Seamless Altitude-Scaled Free-Fly: Surface -> Atmosphere -> Orbit -> Moons -> Sibling Planets
      const altBoost = altitudeM < 45
        ? 14.0
        : altitudeM < 400
          ? 14.0 + (altitudeM - 45) * 0.9
          : Math.min(18000, 330 + Math.pow(altitudeM - 400, 1.18) * 0.48);
      const flyStep = altBoost * playSpeed * dt;
      playerPos[0] += (basis.lookDir[0] * moveF + basis.rightHoriz[0] * moveR + basis.up[0] * moveU) * flyStep;
      playerPos[1] += (basis.lookDir[1] * moveF + basis.rightHoriz[1] * moveR + basis.up[1] * moveU) * flyStep;
      playerPos[2] += (basis.lookDir[2] * moveF + basis.rightHoriz[2] * moveR + basis.up[2] * moveU) * flyStep;

      checkNearestBodyPromotion();

      const rel = [playerPos[0] - activeBody.pos[0], playerPos[1] - activeBody.pos[1], playerPos[2] - activeBody.pos[2]];
      const curR = Math.hypot(rel[0], rel[1], rel[2]) || activeBody.radiusM;
      const u = [rel[0] / curR, rel[1] / curR, rel[2] / curR];
      rebuildTangentFrame(u);

      const sample = samplePlanetSurfaceRadius(activeBody.world, u, activeBody.radiusM, 0.015);
      const minR = sample.surfaceRadiusM + FIRST_PERSON_EYE_HEIGHT_M;
      const clampedR = Math.max(minR, curR);
      if (clampedR !== curR) {
        playerPos[0] = activeBody.pos[0] + u[0] * clampedR;
        playerPos[1] = activeBody.pos[1] + u[1] * clampedR;
        playerPos[2] = activeBody.pos[2] + u[2] * clampedR;
      }
      altitudeM = Math.max(FIRST_PERSON_EYE_HEIGHT_M, clampedR - sample.surfaceRadiusM);
    } else {
      const rel = [playerPos[0] - activeBody.pos[0], playerPos[1] - activeBody.pos[1], playerPos[2] - activeBody.pos[2]];
      const curR = Math.hypot(rel[0], rel[1], rel[2]) || activeBody.radiusM;
      const u = [rel[0] / curR, rel[1] / curR, rel[2] / curR];
      rebuildTangentFrame(u);
      const sample = samplePlanetSurfaceRadius(activeBody.world, u, activeBody.radiusM, 0.015);
      altitudeM = Math.max(0, curR - sample.surfaceRadiusM);
    }

    // Smooth altitude atmosphere factor: 1.0 on ground -> 0.0 cleanly in orbital/interplanetary space
    const atmoH = activeBody.atmoHeightM > 10 ? activeBody.atmoHeightM : 200;
    atmoAltitudeFactor = activeBody.world.atmosphere.enabled
      ? Math.max(0, Math.min(1, 1.0 - Math.max(0, altitudeM - atmoH * 0.12) / (atmoH * 1.05)))
      : 0.0;

    updateQuadtreeMeshes(false);
  }

  function syncSceneToCamera(camera, simTimeSec, elapsedSec) {
    // Floating-Origin: camera stays at (0, 0, 0) for jitter-free millimeter precision at 6'1"!
    camera.position.set(0, 0, 0);
    const basis = getBasisVectors();
    camera.up.set(basis.up[0], basis.up[1], basis.up[2]);
    camera.lookAt(basis.lookDir[0], basis.lookDir[1], basis.lookDir[2]);

    // Dynamic near/far clip plane for crisp ground detail + 250 km interplanetary sightlines
    const desiredNear = altitudeM < 30 ? 0.18 : altitudeM < 400 ? 0.8 : 4.0;
    if (Math.abs(camera.near - desiredNear) > 0.05 || camera.far < 240000) {
      camera.near = desiredNear;
      camera.far = 260000;
      camera.updateProjectionMatrix();
    }

    // Position active 360° LOD patches relative to playerPos (Float64 subtraction -> Float32)
    const bx = activeBody.pos[0] - playerPos[0];
    const by = activeBody.pos[1] - playerPos[1];
    const bz = activeBody.pos[2] - playerPos[2];
    for (const entry of patchMap.values()) {
      entry.mesh.position.set(
        bx + entry.centerOffset[0],
        by + entry.centerOffset[1],
        bz + entry.centerOffset[2]
      );
    }
    if (activeOceanMesh) activeOceanMesh.position.set(bx, by, bz);

    // Compute real-time sky ephemeris for the active body
    const sky = computePlanetSurfaceSky(starSystem, activeBody.planetRef, activeBody.world, simTimeSec);
    const pSun = sky.primaryStar.dir;

    if (activeLimb) {
      activeLimb.mesh.position.set(bx, by, bz);
      activeLimb.material.uniforms.uSunDir.value.set(pSun[0], pSun[1], pSun[2]).normalize();
      // Outer limb glows more prominently as you ascend into space
      activeLimb.material.uniforms.uOpacity.value = Math.max(0.18, 1.0 - atmoAltitudeFactor * 0.72);
    }

    // Position all other moons & sibling planets in the exact same continuous floating-origin space!
    for (const b of bodies) {
      if (!b.proxyGroup || b.id === activeBody.id) continue;
      b.proxyGroup.position.set(
        b.pos[0] - playerPos[0],
        b.pos[1] - playerPos[1],
        b.pos[2] - playerPos[2]
      );
      if (b.proxyGroup.userData.limb) {
        b.proxyGroup.userData.limb.material.uniforms.uSunDir.value.set(pSun[0], pSun[1], pSun[2]).normalize();
      }
    }

    // Update volumetric translucent atmosphere dome + rotating starfield/galaxy + host star(s)
    // hideSkyProxies=true because real 3D moons & sibling planets are rendered in continuous space!
    if (skySystem) {
      skySystem.update(sky, camera, elapsedSec, {
        atmoAltitudeFactor,
        localUp: basis.up,
        hideSkyProxies: true
      });
    }

    return { sky, basis, altitudeM, atmoAltitudeFactor, activeBody, stats: activeStats };
  }

  function dispose() {
    clearActiveLodMeshes();
    if (skySystem) {
      root.remove(skySystem.group);
      skySystem.dispose();
      skySystem = null;
    }
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }

  // Initialize active body immediately
  activateBody(activeBody);
  placePlayerOnSurface(activeBody.id, 0, [0, 1, 0]);
  updateQuadtreeMeshes(true);

  return {
    group: root,
    bodies,
    get activeBody() { return activeBody; },
    get skySystem() { return skySystem; },
    get altitudeM() { return altitudeM; },
    get atmoAltitudeFactor() { return atmoAltitudeFactor; },
    get stats() { return activeStats; },
    get fpYaw() { return fpYaw; },
    set fpYaw(v) { fpYaw = v; },
    get fpPitch() { return fpPitch; },
    set fpPitch(v) { fpPitch = v; },
    setOnActiveBodyChange(fn) { onActiveBodyChange = fn; },
    setWireframe(flag) { wireframe = Boolean(flag); if (terrainMaterial) terrainMaterial.wireframe = wireframe; },
    placePlayerOnSurface,
    startAutopilotTo(bodyId) { autopilotTargetId = bodyId; },
    cancelAutopilot() { autopilotTargetId = null; },
    get autopilotTargetId() { return autopilotTargetId; },
    stepMotion,
    syncSceneToCamera,
    updateQuadtreeMeshes,
    dispose
  };
}

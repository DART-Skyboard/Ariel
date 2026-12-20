/**
 * Visible Universe Engine — Volumetric Dynamically Shaded Planet Surface Sky
 * Renders a physically inspired translucent Rayleigh + Mie atmospheric dome over the
 * real procedurally generated celestial sphere: host star(s) (1-3), physically phased
 * moons (0-5), sibling planets, and rotating starfield + local galaxy band.
 *
 * Open Atmospheric Scattering References:
 *  - Nishita et al. (1993), "Display of the Earth Taking into Account Atmospheric Scattering", SIGGRAPH.
 *  - Preetham et al. (1999), "A Practical Analytic Model for Daylight", SIGGRAPH.
 *  - Bruneton & Neyret (2008), "Precomputed Atmospheric Scattering", EGSR.
 *  - Kasten & Young (1989), "Revised optical air mass tables and approximation formula", Applied Optics.
 */

import * as THREE from "three";
import { mulberry32, hashString } from "./engine/visible-universe/index.js";

const SKY_RADIUS = 490;
const STAR_RADIUS = 478;
const SUN_DIST = 468;
const MOON_DIST = 452;
const PLANET_DIST = 462;

/* ── 1. Volumetric Rayleigh + Mie Translucent Atmosphere Dome ─────── */

function createVolumetricSkyDome() {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDirs: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0)] },
      uSunColors: { value: [new THREE.Color(0xfff1c8), new THREE.Color(0xfff1c8), new THREE.Color(0xfff1c8)] },
      uSunIntensities: { value: new THREE.Vector3(1, 0, 0) },
      uSunCount: { value: 1 },
      uRayleighBeta: { value: new THREE.Vector3(0.22, 0.52, 1.0) },
      uMieBeta: { value: new THREE.Vector3(0.24, 0.25, 0.28) },
      uOzoneTint: { value: new THREE.Vector3(0.16, 0.24, 0.58) },
      uMieG: { value: 0.76 },
      uDensityFactor: { value: 1.0 },
      uMoonDir: { value: new THREE.Vector3(0, 0.5, -0.8) },
      uMoonGlow: { value: 0.0 },
      uMoonColor: { value: new THREE.Color(0xd8e4ff) },
      uSeasonTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) }
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      // Rayleigh + Henyey-Greenstein Mie single scattering with Kasten-Young airmass
      // (Nishita 1993 / Preetham 1999 / Bruneton 2008)
      uniform vec3 uSunDirs[3];
      uniform vec3 uSunColors[3];
      uniform vec3 uSunIntensities;
      uniform int uSunCount;
      uniform vec3 uRayleighBeta;
      uniform vec3 uMieBeta;
      uniform vec3 uOzoneTint;
      uniform float uMieG;
      uniform float uDensityFactor;
      uniform vec3 uMoonDir;
      uniform float uMoonGlow;
      uniform vec3 uMoonColor;
      uniform vec3 uSeasonTint;
      varying vec3 vLocalDir;

      float airmass(float elevSin) {
        float s = clamp(elevSin, 0.0, 1.0);
        float deg = asin(s) * 57.29578;
        float denom = s + 0.50572 * pow(max(0.05, deg + 6.07995), -1.6364);
        return clamp(1.0 / max(0.03, denom), 1.0, 28.0);
      }

      void main() {
        vec3 viewDir = normalize(vLocalDir);
        float horizonMask = smoothstep(-0.08, 0.025, viewDir.y);
        if (horizonMask <= 0.001 || uDensityFactor <= 0.004) {
          gl_FragColor = vec4(0.0);
          return;
        }

        float viewElev = max(0.0, viewDir.y);
        float mView = airmass(viewElev);
        // Beer-Lambert optical depth & transmittance along view ray
        vec3 viewTau = (uRayleighBeta * 0.14 + uMieBeta * 0.11) * mView;
        vec3 viewTrans = exp(-viewTau);
        vec3 viewInScatter = 1.0 - viewTrans;

        float g = clamp(uMieG, 0.1, 0.92);
        float g2 = g * g;

        vec3 totalScatter = vec3(0.0);
        float maxDay = 0.0;

        for (int i = 0; i < 3; i++) {
          if (i >= uSunCount) break;
          vec3 sDir = normalize(uSunDirs[i]);
          float sInt = (i == 0) ? uSunIntensities.x : ((i == 1) ? uSunIntensities.y : uSunIntensities.z);
          if (sInt <= 0.001) continue;

          float sunElev = sDir.y;
          float dayFade = smoothstep(-0.20, 0.26, sunElev);
          float twilight = smoothstep(-0.22, 0.02, sunElev) * (1.0 - smoothstep(0.05, 0.36, sunElev));
          maxDay = max(maxDay, dayFade);
          if (dayFade <= 0.001 && twilight <= 0.001) continue;

          float cosTheta = clamp(dot(viewDir, sDir), -1.0, 1.0);
          float phaseR = 0.75 * (1.0 + cosTheta * cosTheta);
          float phaseM = (1.0 - g2) / max(0.08, 4.0 * pow(max(0.04, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));

          // Solar path airmass reddens sunlight near sunrise/sunset
          float mSun = airmass(max(0.0, sunElev));
          vec3 sunTrans = exp(-(uRayleighBeta * 0.20 + uMieBeta * 0.10) * mSun);

          vec3 rayleighPart = uRayleighBeta * phaseR * viewInScatter * (0.55 + 0.45 * sunTrans);
          vec3 miePart = uMieBeta * phaseM * (0.35 + 0.65 * viewInScatter) * sunTrans;

          // Warm horizon twilight belt & zenith ozone deep-blue band
          float horizBand = pow(1.0 - viewElev, 3.6);
          float sunHorizAlign = pow(max(0.0, cosTheta * 0.5 + 0.5), 2.5);
          vec3 twilightGlow = vec3(1.0, 0.42, 0.18) * horizBand * (0.35 + 0.85 * sunHorizAlign) * twilight * min(1.4, uDensityFactor);
          vec3 ozoneBelt = uOzoneTint * (0.35 + 0.65 * viewElev) * twilight * 0.45;

          vec3 starLight = uSunColors[i] * sInt;
          totalScatter += starLight * ((rayleighPart + miePart * 0.42) * dayFade + twilightGlow * 0.65 + ozoneBelt);
        }

        // Subtle night airglow & moonlight atmospheric halo (transparent at night!)
        float nightWeight = 1.0 - maxDay;
        float horizHaze = pow(1.0 - viewElev, 5.0);
        vec3 nightAirglow = uOzoneTint * (0.016 + 0.042 * horizHaze) * min(1.0, uDensityFactor) * nightWeight;
        if (uMoonGlow > 0.005) {
          float mCos = clamp(dot(viewDir, normalize(uMoonDir)), -1.0, 1.0);
          float mHalo = pow(max(0.0, mCos), 10.0) * 0.18 + 0.04;
          nightAirglow += uMoonColor * uMoonGlow * mHalo * min(1.0, uDensityFactor) * nightWeight;
        }

        vec3 col = (totalScatter * uSeasonTint + nightAirglow) * horizonMask;
        // Soft highlight compression so additive sky never clips harshly
        col = col / (vec3(1.0) + col * 0.42);
        float alpha = clamp(max(col.r, max(col.g, col.b)) * 1.15, 0.0, 1.0) * horizonMask;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.name = "VolumetricSkyDome";
  return { mesh, material: mat };
}

/* ── 2. Rotating Procedural Starfield + Local Galaxy Band ─────────── */

function createCelestialBackdrop(seed, galaxyTilt = [0.4, 0.2, 0.3]) {
  const rng = mulberry32(hashString("surface-stars", seed || 1337));
  const fieldCount = 2800;
  const bandCount = 1400;
  const total = fieldCount + bandCount;

  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const mags = new Float32Array(total);
  const sizes = new Float32Array(total);

  const STAR_PALETTE = [
    [0.64, 0.78, 1.0],  // O/B blue-white
    [0.86, 0.92, 1.0],  // A white-blue
    [1.0,  0.98, 0.94], // F white
    [1.0,  0.93, 0.78], // G yellow-white
    [1.0,  0.80, 0.58], // K orange
    [1.0,  0.65, 0.48]  // M warm red-orange
  ];

  // Field stars distributed uniformly on celestial sphere
  for (let i = 0; i < fieldCount; i++) {
    const u = rng() * 2 - 1;
    const theta = rng() * 6.283185307179586;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    positions[i * 3]     = s * Math.cos(theta) * STAR_RADIUS;
    positions[i * 3 + 1] = u * STAR_RADIUS;
    positions[i * 3 + 2] = s * Math.sin(theta) * STAR_RADIUS;

    const pal = STAR_PALETTE[Math.floor(rng() * STAR_PALETTE.length)];
    // Power-law brightness: a few brilliant 1st-magnitude stars, many crisp fainter stars
    const mag = 0.16 + Math.pow(rng(), 2.2) * 0.84;
    colors[i * 3]     = pal[0];
    colors[i * 3 + 1] = pal[1];
    colors[i * 3 + 2] = pal[2];
    mags[i] = mag;
    sizes[i] = 1.4 + mag * 3.1;
  }

  // Local Galaxy Band (Milky Way-like inclined plane)
  const galEuler = new THREE.Euler(galaxyTilt[0] || 0.52, galaxyTilt[1] || 0.25, galaxyTilt[2] || 0.38);
  const galQuat = new THREE.Quaternion().setFromEuler(galEuler);
  const tmp = new THREE.Vector3();
  for (let j = 0; j < bandCount; j++) {
    const idx = fieldCount + j;
    const lon = rng() * 6.283185307179586;
    // Gaussian-like spread around galactic plane
    const lat = ((rng() + rng() + rng()) / 3 - 0.5) * 0.36;
    tmp.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).applyQuaternion(galQuat);
    positions[idx * 3]     = tmp.x * STAR_RADIUS;
    positions[idx * 3 + 1] = tmp.y * STAR_RADIUS;
    positions[idx * 3 + 2] = tmp.z * STAR_RADIUS;

    const warmCore = Math.exp(-Math.pow(Math.sin(lon * 0.5), 2) * 3.0);
    colors[idx * 3]     = 0.68 + warmCore * 0.28;
    colors[idx * 3 + 1] = 0.76 + warmCore * 0.14;
    colors[idx * 3 + 2] = 0.98 - warmCore * 0.10;
    const mag = 0.12 + Math.pow(rng(), 2.6) * 0.52 + warmCore * 0.15;
    mags[idx] = Math.min(0.95, mag);
    sizes[idx] = 1.6 + mag * 2.8;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aMag", new THREE.BufferAttribute(mags, 1));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSkyLuminance: { value: 0.0 },
      uAtmoDensity: { value: 1.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uTwinkleTime: { value: 0.0 },
      uHorizonClipStrength: { value: 1.0 }
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aMag;
      attribute float aSize;
      uniform float uSkyLuminance;
      uniform float uAtmoDensity;
      uniform float uPixelRatio;
      uniform float uTwinkleTime;
      uniform float uHorizonClipStrength;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec3 dir = normalize(worldPos.xyz - cameraPosition);
        float horizonClip = mix(1.0, smoothstep(-0.03, 0.045, dir.y), uHorizonClipStrength);

        // Atmospheric extinction near horizon (Beer-Lambert)
        float airm = 1.0 / max(0.06, max(dir.y, 0.0) + 0.08);
        float ext = exp(-uAtmoDensity * 0.055 * airm);

        // Daytime sky contrast masks dimmer stars while bright stars & thin atmospheres shine through
        float threshold = uSkyLuminance * 0.90;
        float dayVis = smoothstep(threshold - 0.04, threshold + 0.22, aMag);
        float twinkle = 0.88 + 0.12 * sin(uTwinkleTime * 2.4 + position.x * 0.17 + position.z * 0.23);

        vColor = aColor;
        vAlpha = aMag * dayVis * ext * horizonClip * twinkle;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (0.75 + 0.45 * vAlpha), 1.0, 9.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.008) discard;
        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-d * d * 18.0);
        gl_FragColor = vec4(vColor * (0.85 + core * 0.55), vAlpha * core);
      }
    `
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = 1;
  points.frustumCulled = false;
  points.name = "ProceduralCelestialStars";
  return { points, material: mat };
}

/* ── 3. Host Star Disc + Corona Billboard (1-3 stars) ─────────────── */

function createHostStarBillboard(star) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCoreColor: { value: new THREE.Color(star.color || "#fff1c8") },
      uCoronaColor: { value: new THREE.Color(star.coronaColor || "#ffd17a") },
      uExtinction: { value: new THREE.Vector3(1, 1, 1) },
      uHorizonFade: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uCoreColor;
      uniform vec3 uCoronaColor;
      uniform vec3 uExtinction;
      uniform float uHorizonFade;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float disc = 1.0 - smoothstep(0.14, 0.21, r);
        float innerCorona = exp(-r * 4.2) * 0.85;
        float outerGlow = exp(-r * 2.0) * 0.32;
        vec3 col = (uCoreColor * (disc * 2.4 + innerCorona) + uCoronaColor * outerGlow) * uExtinction;
        float alpha = clamp(disc + innerCorona * 0.75 + outerGlow * 0.5, 0.0, 1.0) * uHorizonFade;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  mesh.name = "HostStar_" + (star.id || "0");
  return { mesh, material: mat };
}

/* ── 4. Physically Phased Procedural Moon Sphere (0-5 moons) ──────── */

function createMoonSphere(moon, idx) {
  const geo = new THREE.SphereGeometry(1, 28, 20);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uBaseColor: { value: new THREE.Color(moon.color || "#d8dce4") },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, -0.5) },
      uSunColor: { value: new THREE.Color(0xfff1c8) },
      uSkyLuminance: { value: 0.0 },
      uAtmoDensity: { value: 1.0 },
      uHorizonFade: { value: 1.0 },
      uSeed: { value: (idx + 1) * 17.31 + (moon.radiusKm || 800) * 0.013 }
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSkyLuminance;
      uniform float uAtmoDensity;
      uniform float uHorizonFade;
      uniform float uSeed;
      varying vec3 vNormalWorld;
      varying vec3 vLocalPos;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float vnoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash31(i + vec3(0,0,0));
        float n100 = hash31(i + vec3(1,0,0));
        float n010 = hash31(i + vec3(0,1,0));
        float n110 = hash31(i + vec3(1,1,0));
        float n001 = hash31(i + vec3(0,0,1));
        float n101 = hash31(i + vec3(1,0,1));
        float n011 = hash31(i + vec3(0,1,1));
        float n111 = hash31(i + vec3(1,1,1));
        return mix(
          mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
          mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
          f.z
        );
      }

      void main() {
        if (uHorizonFade <= 0.005) discard;
        vec3 n = normalize(vNormalWorld);
        vec3 p = vLocalPos * 3.4 + vec3(uSeed);
        float maria = vnoise(p) * 0.65 + vnoise(p * 2.4) * 0.35;
        float craters = vnoise(p * 6.5);
        float albedo = mix(0.62, 1.16, smoothstep(0.28, 0.78, maria)) * (0.90 + 0.18 * craters);

        float ndl = dot(n, normalize(uSunDir));
        // Soft lunar Lommel-Seeliger-like limb response + crisp phase terminator
        float lit = smoothstep(-0.04, 0.10, ndl) * (0.28 + 0.72 * pow(max(0.0, ndl), 0.78));
        float planetshine = 0.045 * (1.0 - uSkyLuminance * 0.85);
        vec3 col = uBaseColor * albedo * (uSunColor * lit * 1.35 + vec3(0.55, 0.72, 0.95) * planetshine);

        // During daytime, unlit hemisphere fades transparently into the bright sky dome
        float darkOpacity = mix(0.96, 0.04, clamp(uSkyLuminance * 1.25, 0.0, 1.0));
        float alpha = mix(darkOpacity, 1.0, clamp(lit * 1.6, 0.0, 1.0)) * uHorizonFade;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  mesh.name = "Moon_" + (moon.id || idx);
  return { mesh, material: mat };
}

/* ── 5. Sibling Planets in Local Sky ──────────────────────────────── */

function createSiblingPlanetSprite(sib) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(sib.color || "#93c5fd") },
      uBrightness: { value: 1.0 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uBrightness;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float core = 1.0 - smoothstep(0.18, 0.34, r);
        float halo = exp(-r * 3.8) * 0.65;
        gl_FragColor = vec4(uColor * (core * 1.6 + halo) * uBrightness, (core + halo) * uBrightness);
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  mesh.name = "SiblingPlanet_" + (sib.id || "0");
  return { mesh, material: mat };
}

/* ── Complete Surface Sky Controller ──────────────────────────────── */

export function createPlanetSurfaceSkySystem(starSystem, planet, world, galaxy = null) {
  const root = new THREE.Group();
  root.name = "PlanetSurfaceSkySystem";

  // Rotating celestial frame (holds procedural starfield + local galaxy band)
  const celestialFrame = new THREE.Group();
  celestialFrame.name = "CelestialFrame";
  const stars = createCelestialBackdrop(starSystem?.seed || world?.seed || 1, galaxy?.tilt || [0.52, 0.25, 0.38]);
  celestialFrame.add(stars.points);
  root.add(celestialFrame);

  // Volumetric translucent atmosphere dome
  const dome = createVolumetricSkyDome();
  root.add(dome.mesh);

  // Host star billboards (1-3 stars)
  const rawStars = Array.isArray(starSystem?.stars) && starSystem.stars.length > 0
    ? starSystem.stars
    : (starSystem?.star ? [starSystem.star] : [{ id: "STAR-0", color: "#fff1c8", coronaColor: "#ffd17a" }]);
  const hostStarObjs = rawStars.slice(0, 3).map((st) => {
    const obj = createHostStarBillboard(st);
    root.add(obj.mesh);
    return obj;
  });

  // Procedurally generated moons (0-5)
  const rawMoons = Array.isArray(planet?.moons) ? planet.moons : (Array.isArray(world?.moons) ? world.moons : []);
  const moonObjs = rawMoons.map((m, idx) => {
    const obj = createMoonSphere(m, idx);
    root.add(obj.mesh);
    return obj;
  });

  // Sibling planets in the same star system
  const siblingData = (starSystem?.planets || []).filter((p) => p.id !== (planet?.id || world?.id));
  const siblingObjs = siblingData.map((sib) => {
    const obj = createSiblingPlanetSprite(sib);
    root.add(obj.mesh);
    return obj;
  });

  const basisMat = new THREE.Matrix4();
  const tmpVec = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  const upQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const localUpVec = new THREE.Vector3(0, 1, 0);

  function update(skyState, camera, elapsedSec = 0, opts = {}) {
    const atmoAlt = opts.atmoAltitudeFactor != null ? Math.max(0, Math.min(1, opts.atmoAltitudeFactor)) : 1.0;
    const hide3DBodies = Boolean(opts.hideSkyProxies);

    // Keep sky centered on camera for infinite celestial parallax
    root.position.copy(camera.position);

    // Align sky dome zenith (+Y) to the player's radial normal on the 360° spherical planet!
    if (opts.localUp) {
      localUpVec.set(opts.localUp[0], opts.localUp[1], opts.localUp[2]).normalize();
      upQuat.setFromUnitVectors(yAxis, localUpVec);
      root.quaternion.copy(upQuat);
    } else {
      root.quaternion.identity();
    }

    // 1. Rotate inertial celestial backdrop into planet local horizon frame
    const b = skyState.celestialBasis;
    basisMat.set(
      b[0], b[1], b[2], 0,
      b[3], b[4], b[5], 0,
      b[6], b[7], b[8], 0,
      0,    0,    0,    1
    );
    celestialFrame.quaternion.setFromRotationMatrix(basisMat);

    const atmo = skyState.atmoParams;
    const skyLum = skyState.zenithVis.skyLuminance * atmoAlt;
    const effDensity = atmo.densityFactor * atmoAlt;
    stars.material.uniforms.uSkyLuminance.value = skyLum;
    stars.material.uniforms.uAtmoDensity.value = effDensity;
    stars.material.uniforms.uTwinkleTime.value = elapsedSec;
    stars.material.uniforms.uHorizonClipStrength.value = atmoAlt;

    // 2. Update Volumetric Atmosphere Dome uniforms
    const u = dome.material.uniforms;
    u.uRayleighBeta.value.set(atmo.rayleighBeta[0], atmo.rayleighBeta[1], atmo.rayleighBeta[2]);
    u.uMieBeta.value.set(atmo.mieBeta[0], atmo.mieBeta[1], atmo.mieBeta[2]);
    u.uOzoneTint.value.set(atmo.ozoneTint[0], atmo.ozoneTint[1], atmo.ozoneTint[2]);
    u.uMieG.value = atmo.mieG;
    u.uDensityFactor.value = effDensity;
    u.uSunCount.value = Math.min(3, skyState.hostStars.length);

    // Subtle seasonal illumination tint (Summer slightly warmer, Winter slightly crisper)
    if (skyState.season === "Summer") u.uSeasonTint.value.set(1.04, 1.01, 0.96);
    else if (skyState.season === "Winter") u.uSeasonTint.value.set(0.94, 0.99, 1.06);
    else if (skyState.season === "Autumn") u.uSeasonTint.value.set(1.05, 0.98, 0.93);
    else u.uSeasonTint.value.set(1.0, 1.02, 1.0);

    const intens = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const st = skyState.hostStars[i];
      if (st) {
        u.uSunDirs.value[i].set(st.dir[0], st.dir[1], st.dir[2]).normalize();
        u.uSunColors.value[i].set(st.color || "#fff1c8");
        intens[i] = st.intensity;
      } else {
        u.uSunDirs.value[i].set(0, -1, 0);
        intens[i] = 0;
      }
    }
    u.uSunIntensities.value.set(intens[0], intens[1], intens[2]);

    // 3. Position & shade Host Star(s)
    for (let i = 0; i < hostStarObjs.length; i++) {
      const obj = hostStarObjs[i];
      const st = skyState.hostStars[i];
      if (!st || st.elevationSin < -0.14) {
        obj.mesh.visible = false;
        continue;
      }
      obj.mesh.visible = true;
      obj.mesh.position.set(st.dir[0] * SUN_DIST, st.dir[1] * SUN_DIST, st.dir[2] * SUN_DIST);
      obj.mesh.lookAt(camera.position);
      const discSize = Math.max(22, Math.min(130, SUN_DIST * Math.tan(st.angularRadiusRad) * 5.2));
      obj.mesh.scale.set(discSize, discSize, 1);

      const lowSun = Math.max(0, Math.min(1, (st.elevationSin + 0.04) / 0.35));
      const hFade = Math.max(0, Math.min(1, (st.elevationSin + 0.06) / 0.10));
      const redR = 1.0;
      const redG = Math.max(0.35, 0.45 + 0.55 * lowSun);
      const redB = Math.max(0.18, 0.22 + 0.78 * lowSun * lowSun);
      obj.material.uniforms.uExtinction.value.set(redR, redG, redB);
      obj.material.uniforms.uHorizonFade.value = hFade;
    }

    // 4. Position & shade Procedurally Generated Moons + find brightest moon for night halo
    const pSunDir = skyState.primaryStar.dir;
    const pSunCol = skyState.primaryStar.color || "#fff1c8";
    let brightestMoonGlow = 0;
    for (let i = 0; i < moonObjs.length; i++) {
      const obj = moonObjs[i];
      const m = skyState.moons[i];
      if (hide3DBodies || !m || m.elevationSin < -0.10) {
        obj.mesh.visible = false;
        continue;
      }
      obj.mesh.visible = true;
      obj.mesh.position.set(m.dir[0] * MOON_DIST, m.dir[1] * MOON_DIST, m.dir[2] * MOON_DIST);
      const rWorld = Math.max(6.0, Math.min(44.0, MOON_DIST * Math.tan(m.angularRadiusRad)));
      obj.mesh.scale.setScalar(rWorld);
      obj.mesh.lookAt(camera.position);

      const hFade = Math.max(0, Math.min(1, (m.elevationSin + 0.05) / 0.10));
      obj.material.uniforms.uSunDir.value.set(pSunDir[0], pSunDir[1], pSunDir[2]).normalize();
      obj.material.uniforms.uSunColor.value.set(pSunCol);
      obj.material.uniforms.uSkyLuminance.value = skyLum;
      obj.material.uniforms.uAtmoDensity.value = atmo.densityFactor;
      obj.material.uniforms.uHorizonFade.value = hFade;

      const glow = m.phaseFraction * m.albedo * Math.max(0, m.elevationSin);
      if (glow > brightestMoonGlow) {
        brightestMoonGlow = glow;
        u.uMoonDir.value.set(m.dir[0], m.dir[1], m.dir[2]).normalize();
        u.uMoonColor.value.set(m.color || "#d8e4ff");
      }
    }
    u.uMoonGlow.value = Math.min(1.0, brightestMoonGlow * 1.4);

    // 5. Position & shade Sibling Planets
    for (let i = 0; i < siblingObjs.length; i++) {
      const obj = siblingObjs[i];
      const sib = skyState.siblingPlanets[i];
      if (hide3DBodies || !sib || sib.elevationSin < -0.04) {
        obj.mesh.visible = false;
        continue;
      }
      obj.mesh.visible = true;
      obj.mesh.position.set(sib.dir[0] * PLANET_DIST, sib.dir[1] * PLANET_DIST, sib.dir[2] * PLANET_DIST);
      obj.mesh.lookAt(camera.position);
      const sz = Math.max(4.5, Math.min(12.0, 5.2 + sib.brightness * 3.8));
      obj.mesh.scale.set(sz, sz, 1);
      const hFade = Math.max(0, Math.min(1, (sib.elevationSin + 0.02) / 0.08));
      const dayContrast = Math.max(0.15, 1.0 - skyLum * 0.78);
      obj.material.uniforms.uBrightness.value = sib.brightness * hFade * dayContrast;
    }
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }

  return {
    group: root,
    dome,
    stars,
    hostStarObjs,
    moonObjs,
    siblingObjs,
    update,
    dispose
  };
}

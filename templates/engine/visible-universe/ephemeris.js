/**
 * Visible Universe Engine — Real-Time Celestial Ephemeris, Seasons & Atmospheric Optical Model
 * Pure ES module (zero DOM, zero Three.js, zero game-specific coupling).
 *
 * Open Scientific & Graphics References:
 *  - Atmospheric Rayleigh + Mie single scattering & airmass optical depth:
 *      Nishita et al. (1993), "Display of the Earth Taking into Account Atmospheric Scattering", SIGGRAPH.
 *      Preetham et al. (1999), "A Practical Analytic Model for Daylight", SIGGRAPH.
 *      Bruneton & Neyret (2008), "Precomputed Atmospheric Scattering", EGSR.
 *      Kasten & Young (1989), "Revised optical air mass tables and approximation formula", Applied Optics.
 *  - Keplerian circular-inclined ephemeris & Equatorial-to-Horizontal (Alt/Az) transforms:
 *      Jean Meeus, "Astronomical Algorithms" (2nd ed.).
 *  - Circumference metrics follow Justin Craig Venable's Radical Circumference (ArcEdge, no pi).
 */

import { clamp, radicalCircumference } from "./prng.js";

const FULL_TURN = 6.283185307179586;
const DEG_TO_RAD = 0.017453292519943295;
const RAD_TO_DEG = 57.29577951308232;
const AU_KM = 149597870.7;
const SOLAR_RADIUS_KM = 696340;

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (len < 1e-12) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function mat3MulVec(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
  ];
}

function wrapAngle(a) {
  const r = a % FULL_TURN;
  return r < 0 ? r + FULL_TURN : r;
}

/* ── Atmospheric Optical & Scattering Parameters ─────────────────── */

/**
 * Derives Rayleigh, Mie, ozone/absorption, and haze parameters directly from
 * a procedurally generated world's atmosphere composition and surface pressure.
 */
export function computeAtmosphereOpticalParams(world) {
  const atmo = world?.atmosphere || {};
  const style = world?.worldStyle || "lush";
  const pressureAtm = Math.max(0, Number(atmo.pressureAtm) || 0);
  const enabled = Boolean(atmo.enabled) && pressureAtm > 0.005;
  const densityFactor = enabled ? clamp(pressureAtm, 0, 3.5) : 0;

  // Spectral scattering profiles (relative sea-level beta_R, beta_M, ozone tint, Mie g)
  let baseRayleigh = [0.22, 0.52, 1.0];
  let baseMie = [0.85, 0.88, 0.94];
  let ozoneTint = [0.16, 0.24, 0.58];
  let mieG = 0.76;
  let hazeStrength = 0.28;

  if (style === "mesa") {
    // CO2 + iron-oxide dust: warm salmon-amber sky, stronger forward Mie haze
    baseRayleigh = [0.92, 0.48, 0.26];
    baseMie = [1.0, 0.72, 0.48];
    ozoneTint = [0.35, 0.22, 0.28];
    mieG = 0.80;
    hazeStrength = 0.46;
  } else if (style === "ice") {
    // N2 + CH4: crisp arctic cyan-blue with low dust haze
    baseRayleigh = [0.18, 0.62, 1.0];
    baseMie = [0.82, 0.92, 1.0];
    ozoneTint = [0.10, 0.30, 0.65];
    mieG = 0.72;
    hazeStrength = 0.20;
  } else if (style === "volcanic") {
    // SO2 + CO2 + volcanic ash: fiery ochre-crimson scattering & dense Mie halo
    baseRayleigh = [1.0, 0.44, 0.18];
    baseMie = [1.0, 0.58, 0.32];
    ozoneTint = [0.42, 0.16, 0.14];
    mieG = 0.84;
    hazeStrength = 0.58;
  } else if (style === "crater") {
    // Vacuum / tenuous exosphere
    baseRayleigh = [0.18, 0.32, 0.55];
    baseMie = [0.5, 0.55, 0.65];
    ozoneTint = [0.05, 0.08, 0.16];
    mieG = 0.70;
    hazeStrength = 0.04;
  }

  const mist = clamp(Number(atmo.mistDensity) || 0, 0, 1);
  const rayleighScale = densityFactor * (0.85 + 0.15 * clamp(pressureAtm, 0, 2));
  const mieScale = densityFactor * (hazeStrength + mist * 0.45);

  return {
    enabled,
    pressureAtm,
    densityFactor,
    rayleighBeta: [
      baseRayleigh[0] * rayleighScale,
      baseRayleigh[1] * rayleighScale,
      baseRayleigh[2] * rayleighScale
    ],
    mieBeta: [
      baseMie[0] * mieScale,
      baseMie[1] * mieScale,
      baseMie[2] * mieScale
    ],
    ozoneTint,
    mieG,
    hazeStrength: enabled ? clamp(hazeStrength * Math.min(1.5, densityFactor), 0, 1) : 0,
    isThinAtmosphere: pressureAtm < 0.15
  };
}

/**
 * Kasten-Young (1989) optical airmass approximation for a view ray elevation sine in [-1, 1].
 */
export function opticalAirmass(elevSin) {
  const s = clamp(Number(elevSin) || 0, 0.0, 1.0);
  const elevDeg = Math.asin(s) * RAD_TO_DEG;
  const denom = s + 0.50572 * Math.pow(Math.max(0.01, elevDeg + 6.07995), -1.6364);
  return clamp(1.0 / Math.max(0.025, denom), 1.0, 38.0);
}

/**
 * Evaluates physical atmospheric transmittance and background star/moon visibility
 * for a given view elevation and primary host star elevation.
 *
 * Guarantees:
 *  - Airless / thin worlds (< 0.15 atm) preserve crisp stars even during daytime.
 *  - Earth-like & dense worlds scatter bright daylight (masking dim stars) while
 *    clearing out at night so the full celestial sphere shines through transparently.
 */
export function evaluateAtmosphericTransmittance(viewElevSin, sunElevSin, atmoParams) {
  const p = atmoParams || computeAtmosphereOpticalParams(null);
  const airmass = opticalAirmass(Math.max(0, viewElevSin));

  if (!p.enabled || p.densityFactor <= 0.005) {
    return {
      transmittance: 1.0,
      skyLuminance: 0.0,
      starVisibility: 1.0,
      moonVisibility: 1.0,
      airmass
    };
  }

  // Optical depth along view ray (Beer-Lambert transmittance = exp(-tau))
  const avgBeta = (p.rayleighBeta[0] + p.rayleighBeta[1] + p.rayleighBeta[2]) / 3.0
    + (p.mieBeta[0] + p.mieBeta[1] + p.mieBeta[2]) / 3.0;
  const tau = avgBeta * 0.16 * airmass;
  const transmittance = clamp(Math.exp(-tau), 0.05, 1.0);

  // Smooth daylight factor from civil/nautical twilight (-0.20) to high sun (+0.45)
  const dayFactor = clamp((sunElevSin + 0.18) / 0.52, 0.0, 1.0);
  const smoothDay = dayFactor * dayFactor * (3.0 - 2.0 * dayFactor);

  // Scattered sky luminance scales with atmosphere density and sun elevation
  const densityVis = 1.0 - Math.exp(-p.densityFactor * 1.45);
  const horizonBoost = clamp(1.0 + (airmass - 1.0) * 0.06, 1.0, 1.8);
  const skyLuminance = clamp(smoothDay * densityVis * horizonBoost, 0.0, 1.0);

  // Dim stars are masked by bright daytime scattering, but return cleanly at twilight/night
  // and remain clearly visible on thin atmospheres (< 0.15 atm).
  const starVisibility = clamp(transmittance * (1.0 - skyLuminance * 0.92), 0.04, 1.0);
  // Moons have much higher surface brightness so they remain visible through daytime skies
  const moonVisibility = clamp(transmittance * (1.0 - skyLuminance * 0.35), 0.25, 1.0);

  return {
    transmittance,
    skyLuminance,
    starVisibility,
    moonVisibility,
    airmass
  };
}

/* ── Real-Time Star System Ephemeris (Stars, Planets, Moons) ─────── */

/**
 * Computes real-time 3D heliocentric positions (in AU) for all host stars (1-3),
 * all planets, and all moons in a star system at simulation time simTimeSec.
 */
export function computeStarSystemEphemeris(starSystem, simTimeSec = 0) {
  const t = Number.isFinite(simTimeSec) ? simTimeSec : 0;
  const rawStars = Array.isArray(starSystem?.stars) && starSystem.stars.length > 0
    ? starSystem.stars
    : (starSystem?.star ? [starSystem.star] : []);

  // Host star(s) positions around system barycenter (AU)
  const stars = rawStars.map((st, idx) => {
    const sep = Number(st.separationAU) || 0;
    if (sep <= 1e-6) {
      return {
        ...st,
        index: idx,
        posAU: [0, 0, 0]
      };
    }
    const periodSec = Math.max(86400, (Number(st.orbitalPeriodDays) || (18 + idx * 34)) * 86400);
    const ang = (Number(st.orbitPhase) || 0) + (t / periodSec) * FULL_TURN;
    const tilt = Number(st.orbitTilt) || 0;
    return {
      ...st,
      index: idx,
      posAU: [
        Math.cos(ang) * sep,
        Math.sin(ang) * sep * Math.sin(tilt),
        Math.sin(ang) * sep * Math.cos(tilt)
      ]
    };
  });

  // Planets orbiting the system barycenter (AU)
  const planets = (starSystem?.planets || []).map((p) => {
    const orbitAU = Math.max(0.15, Number(p.orbitAU) || 1.0);
    const orbitalPeriodDays = Number(p.orbitalPeriodDays) || Math.max(30, 365.25 * Math.pow(orbitAU, 1.5));
    const orbitalPeriodSec = orbitalPeriodDays * 86400;
    const phase = wrapAngle((Number(p.orbitPhase) || 0) + (t / orbitalPeriodSec) * FULL_TURN);
    const tilt = Number(p.orbitTilt) || 0;
    const px = Math.cos(phase) * orbitAU;
    const py = Math.sin(phase) * orbitAU * Math.sin(tilt);
    const pz = Math.sin(phase) * orbitAU * Math.cos(tilt);

    const moons = (p.moons || []).map((m, mi) => {
      const distKm = Number(m.distanceKm) || Math.round((Number(p.radiusKm) || 6371) * (12 + mi * 9));
      const mPeriodDays = Number(m.orbitalPeriodDays) || Math.max(1.2, 4.5 + mi * 8.5);
      const mPeriodSec = mPeriodDays * 86400;
      const mPhase = wrapAngle((Number(m.phase) || 0) + (t / mPeriodSec) * FULL_TURN);
      const inc = Number(m.inclinationRad) || 0.08 * ((mi % 2 === 0) ? 1 : -1);
      const mx = Math.cos(mPhase) * distKm;
      const my = Math.sin(mPhase) * distKm * Math.sin(inc);
      const mz = Math.sin(mPhase) * distKm * Math.cos(inc);
      return {
        ...m,
        distanceKm: distKm,
        orbitalPeriodDays: mPeriodDays,
        currentPhase: mPhase,
        relPosKm: [mx, my, mz],
        posAU: [px + mx / AU_KM, py + my / AU_KM, pz + mz / AU_KM]
      };
    });

    return {
      ...p,
      orbitalPeriodDays,
      currentOrbitPhase: phase,
      orbitalCircumferenceAU: radicalCircumference(orbitAU * 2),
      posAU: [px, py, pz],
      moons
    };
  });

  return {
    simTimeSec: t,
    stars,
    planets
  };
}

/* ── Planet Surface Horizontal Sky Frame, Day/Night & Seasons ────── */

/**
 * Computes the real-time sky state as seen by an observer standing on a planet's
 * terrain surface: host star(s), phased moons, sibling planets, rotating starfield
 * basis, axial-tilt season, local solar time, and atmospheric visibility.
 *
 * Local Horizon Coordinate Convention (matches Three.js Y-up):
 *   +X = East, +Y = Zenith (Up), -Z = North, +Z = South
 */
export function computePlanetSurfaceSky(starSystem, planetRef, world, simTimeSec = 0, observerLatRad = 0.48, observerLonRad = 0) {
  const eph = computeStarSystemEphemeris(starSystem, simTimeSec);
  const planetId = planetRef?.id || world?.id;
  const planet = eph.planets.find((p) => p.id === planetId) || eph.planets[0] || {
    id: planetId || "world-0",
    name: world?.name || "World",
    orbitAU: 1.0,
    currentOrbitPhase: 0,
    axialTilt: 0.41,
    axialTiltDeg: 23.5,
    rotationPeriodHours: 24,
    rotationPhase: 0,
    radiusKm: world?.radiusKm || 6371,
    posAU: [1, 0, 0],
    moons: []
  };

  // Axial tilt (obliquity) tilts the planet's spin axis in the orbital plane
  const obliquity = Number.isFinite(planet.axialTilt)
    ? planet.axialTilt
    : ((Number(planet.axialTiltDeg) || 23.4) * DEG_TO_RAD);
  const axialTiltDeg = Math.abs(obliquity * RAD_TO_DEG);

  // Spin axis in inertial ecliptic space (tilted along +X by obliquity)
  const spinAxis = normalize3(Math.sin(obliquity), Math.cos(obliquity), 0);
  const eqX = normalize3(Math.cos(obliquity), -Math.sin(obliquity), 0);
  const eqZ = cross3(spinAxis, eqX);

  // Planet sidereal rotation angle at simTimeSec
  const rotHours = Math.max(2.0, Number(planet.rotationPeriodHours) || 24.0);
  const rotPeriodSec = rotHours * 3600;
  const siderealAngle = wrapAngle((Number(planet.rotationPhase) || 0) + (eph.simTimeSec / rotPeriodSec) * FULL_TURN + observerLonRad);

  const cosSid = Math.cos(siderealAngle);
  const sinSid = Math.sin(siderealAngle);
  const cosLat = Math.cos(observerLatRad);
  const sinLat = Math.sin(observerLatRad);

  // Observer's meridian equatorial vector
  const eqMeridian = [
    eqX[0] * cosSid + eqZ[0] * sinSid,
    eqX[1] * cosSid + eqZ[1] * sinSid,
    eqX[2] * cosSid + eqZ[2] * sinSid
  ];

  // Local East (+X), Zenith (+Y), South (+Z) unit vectors in inertial ecliptic space
  const localEast = normalize3(
    -eqX[0] * sinSid + eqZ[0] * cosSid,
    -eqX[1] * sinSid + eqZ[1] * cosSid,
    -eqX[2] * sinSid + eqZ[2] * cosSid
  );
  const localUp = normalize3(
    eqMeridian[0] * cosLat + spinAxis[0] * sinLat,
    eqMeridian[1] * cosLat + spinAxis[1] * sinLat,
    eqMeridian[2] * cosLat + spinAxis[2] * sinLat
  );
  const localSouth = normalize3(...cross3(localEast, localUp));

  // Row-major 3x3 matrix transforming inertial direction into local horizon space (X=East, Y=Up, Z=South)
  const celestialBasis = [
    localEast[0],  localEast[1],  localEast[2],
    localUp[0],    localUp[1],    localUp[2],
    localSouth[0], localSouth[1], localSouth[2]
  ];

  const toLocalDir = (vec) => normalize3(...mat3MulVec(celestialBasis, vec));

  // 1. Host Star(s) in local sky
  const hostStars = eph.stars.map((st, idx) => {
    const dx = st.posAU[0] - planet.posAU[0];
    const dy = st.posAU[1] - planet.posAU[1];
    const dz = st.posAU[2] - planet.posAU[2];
    const distAU = Math.max(0.05, Math.hypot(dx, dy, dz));
    const inertialDir = normalize3(dx, dy, dz);
    const dir = toLocalDir(inertialDir);
    const radiusKm = (Number(st.radiusSolar) || 1.0) * SOLAR_RADIUS_KM;
    const rawAngRad = Math.atan2(radiusKm, distAU * AU_KM);
    const angularRadiusRad = clamp(rawAngRad * 3.8, 0.014, 0.12);
    const relFlux = clamp((Number(st.luminosity) || (idx === 0 ? 1.0 : 0.45)) / (distAU * distAU), 0.15, 2.5);
    return {
      id: st.id,
      name: st.name,
      spectralClass: st.spectralClass || "G",
      temperatureK: st.temperatureK || 5778,
      color: st.color || "#fff1c8",
      coronaColor: st.coronaColor || "#ffd17a",
      dir,
      inertialDir,
      elevationSin: dir[1],
      elevationDeg: Math.asin(clamp(dir[1], -1, 1)) * RAD_TO_DEG,
      distAU,
      angularRadiusRad,
      intensity: idx === 0 ? 1.0 : clamp(relFlux * 0.55, 0.25, 0.85)
    };
  });

  const primaryStar = hostStars[0] || {
    dir: [0, 0.6, -0.8],
    inertialDir: [1, 0, 0],
    elevationSin: 0.6,
    color: "#fff1c8",
    coronaColor: "#ffd17a",
    intensity: 1.0
  };

  // 2. Real-time Season from solar declination relative to planet's spin axis
  const solarDeclSin = clamp(dot3(primaryStar.inertialDir, spinAxis), -1, 1);
  const solarDeclinationDeg = Math.asin(solarDeclSin) * RAD_TO_DEG;
  const seasonLon = wrapAngle(planet.currentOrbitPhase + (Number(planet.seasonEpochPhase) || 0));
  const seasonQuarter = Math.floor((seasonLon / FULL_TURN) * 4) % 4;
  const SEASON_NAMES = ["Spring", "Summer", "Autumn", "Winter"];
  const season = axialTiltDeg < 2.5 ? "Equinox" : SEASON_NAMES[seasonQuarter];
  const seasonProgress = seasonLon / FULL_TURN;

  // 3. Local Solar Time (hours 0..24; 12:00 = solar noon)
  const sunEqLon = Math.atan2(dot3(primaryStar.inertialDir, eqZ), dot3(primaryStar.inertialDir, eqX));
  const hourAngle = wrapAngle(siderealAngle - sunEqLon);
  const localSolarHours = ((hourAngle / FULL_TURN) * 24 + 12) % 24;
  const hh = Math.floor(localSolarHours);
  const mm = Math.floor((localSolarHours - hh) * 60);
  const localTimeLabel = String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");

  let maxSunElevSin = -1;
  for (const s of hostStars) {
    if (s.elevationSin > maxSunElevSin) maxSunElevSin = s.elevationSin;
  }
  const dayPhase = maxSunElevSin > 0.14 ? "Day"
    : maxSunElevSin > -0.16 ? "Twilight"
      : "Night";

  // 4. Procedurally Generated Moons in Local Sky with Physical Lunar Phases
  const moons = (planet.moons || []).map((m) => {
    const distKm = Math.max(12000, Number(m.distanceKm) || 180000);
    const inertialDir = normalize3(m.relPosKm[0], m.relPosKm[1], m.relPosKm[2]);
    const dir = toLocalDir(inertialDir);
    const radiusKm = Math.max(180, Number(m.radiusKm) || 900);
    const rawAngRad = Math.atan2(radiusKm, distKm);
    const angularRadiusRad = clamp(rawAngRad * 3.6, 0.012, 0.095);

    // Phase fraction: 1.0 = Full Moon (opposite sun), 0.0 = New Moon (near sun)
    const cosElongation = clamp(dot3(inertialDir, primaryStar.inertialDir), -1, 1);
    const phaseFraction = 0.5 * (1.0 - cosElongation);

    return {
      id: m.id,
      name: m.name,
      color: m.color || "#d4d8e0",
      albedo: Number(m.albedo) || 0.32,
      radiusKm,
      distanceKm: distKm,
      dir,
      elevationSin: dir[1],
      elevationDeg: Math.asin(clamp(dir[1], -1, 1)) * RAD_TO_DEG,
      angularRadiusRad,
      phaseFraction,
      aboveHorizon: dir[1] > -0.06
    };
  });

  // 5. Sibling Planets in Local Sky
  const siblingPlanets = eph.planets
    .filter((p) => p.id !== planet.id)
    .map((p) => {
      const dx = p.posAU[0] - planet.posAU[0];
      const dy = p.posAU[1] - planet.posAU[1];
      const dz = p.posAU[2] - planet.posAU[2];
      const distAU = Math.max(0.05, Math.hypot(dx, dy, dz));
      const inertialDir = normalize3(dx, dy, dz);
      const dir = toLocalDir(inertialDir);
      const toSunFromSib = normalize3(-p.posAU[0], -p.posAU[1], -p.posAU[2]);
      const toObsFromSib = [-inertialDir[0], -inertialDir[1], -inertialDir[2]];
      const phaseFraction = 0.5 * (1.0 + clamp(dot3(toSunFromSib, toObsFromSib), -1, 1));
      const brightness = clamp(((p.radiusKm || 6000) / 6000) * (0.45 + 0.55 * phaseFraction) / (distAU * 0.8 + 0.35), 0.15, 1.5);
      const styleHex = p.worldStyle === "lush" ? "#7dd3fc"
        : p.worldStyle === "mesa" ? "#fb923c"
          : p.worldStyle === "ice" ? "#bae6fd"
            : p.worldStyle === "volcanic" ? "#f97316"
              : "#cbd5e1";
      return {
        id: p.id,
        name: p.name,
        worldStyle: p.worldStyle,
        color: styleHex,
        dir,
        elevationSin: dir[1],
        distAU: Number(distAU.toFixed(2)),
        phaseFraction,
        brightness,
        aboveHorizon: dir[1] > -0.03
      };
    });

  // 6. Atmospheric Optical Params & Zenith Visibility
  const atmoParams = computeAtmosphereOpticalParams(world);
  const zenithVis = evaluateAtmosphericTransmittance(0.85, maxSunElevSin, atmoParams);

  const visibleHostStars = hostStars.filter((s) => s.elevationSin > -0.05).length;
  const visibleMoons = moons.filter((m) => m.aboveHorizon).length;
  const visibleSiblingPlanets = siblingPlanets.filter((p) => p.aboveHorizon).length;

  return {
    simTimeSec: eph.simTimeSec,
    celestialBasis,
    hostStars,
    primaryStar,
    moons,
    siblingPlanets,
    atmoParams,
    zenithVis,
    maxSunElevSin,
    localSolarHours,
    localTimeLabel,
    dayPhase,
    season,
    seasonProgress,
    axialTiltDeg: Number(axialTiltDeg.toFixed(1)),
    solarDeclinationDeg: Number(solarDeclinationDeg.toFixed(1)),
    visibleHostStars,
    visibleMoons,
    visibleSiblingPlanets,
    rotationPeriodHours: Number(rotHours.toFixed(1))
  };
}

/**
 * Computes a simulation time offset (in seconds) that places the primary host star
 * at a desired time of day ("dawn", "day", "sunset", "night") on the given planet.
 */
export function computeTimeForDayPhase(starSystem, planetRef, world, currentSimTimeSec, targetPhase) {
  const targetHours = targetPhase === "dawn" ? 6.15
    : targetPhase === "day" ? 11.2
      : targetPhase === "sunset" ? 17.85
        : 23.2;
  const sky = computePlanetSurfaceSky(starSystem, planetRef, world, currentSimTimeSec);
  const rotSec = (sky.rotationPeriodHours || 24) * 3600;
  let deltaHours = targetHours - sky.localSolarHours;
  if (deltaHours < -12) deltaHours += 24;
  if (deltaHours > 12) deltaHours -= 24;
  return currentSimTimeSec + (deltaHours / 24) * rotSec;
}

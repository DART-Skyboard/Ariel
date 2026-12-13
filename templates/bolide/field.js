/* BOLIDE globe field.
   ETOPO basins hold a fine blue volume. Air is smoke-grain, not a gas sim.
   A shock ring, offset fire/smoke, and breakaway crust appear only after impact.
   Counts are a picture of the front, not a parcel per cubic metre of air. */
(function () {
  const R = 6371;
  const MU = 398600.4418;
  const ESC = 11.186;
  const YU = 7.292115e-5;
  const G = 9.80665;
  const SOUND = 0.34;
  const TSUNAMI = Math.sqrt(G * 4000) / 1000;
  const EXAG = 26;
  const QUALITY = {
    coarse: { water: 11000, cloud: 4200, crest: 1600, shock: 1400, fire: 480, smoke: 900, dust: 700, rays: 240 },
    lab: { water: 26000, cloud: 11000, crest: 2800, shock: 2200, fire: 860, smoke: 1800, dust: 1400, rays: 420 },
    fine: { water: 42000, cloud: 16000, crest: 4200, shock: 3200, fire: 1200, smoke: 2600, dust: 2000, rays: 640 },
  };
  const PACE = { entry: 1, ocean: 420, sweep: 2100 };
  const MAX = 78000;
  const W = 720;
  const H = 360;

  const state = {
    quality: "lab",
    pace: "ocean",
    elev: null,
    spec: null,
    cloud: null,
    built: false,
    sculpted: false,
    vol: null,
    evt: null,
    pool: null,
    vPos: null,
    vCol: null,
    ePos: null,
    eCol: null,
    n: 0,
    cursor: 0,
    hi: 0,
    kindN: null,
    impacts: [],
    pending: [],
    chunks: [],
    escaped: 0,
    clock: 0,
    readout: null,
    shard: null,
    annulus: null,
  };

  function budget() {
    return QUALITY[state.quality] || QUALITY.lab;
  }

  function ll(lat, lon, alt) {
    const c = Math.cos(lat);
    const r = R + alt;
    return [r * c * Math.cos(lon), r * Math.sin(lat), -r * c * Math.sin(lon)];
  }

  function dest(lat, lon, bearing, distKm) {
    const d = distKm / R;
    const lat2 = Math.asin(
      Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(bearing)
    );
    const lon2 =
      lon +
      Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(lat),
        Math.cos(d) - Math.sin(lat) * Math.sin(lat2)
      );
    return { lat: lat2, lon: lon2 };
  }

  function wrapU(lon) {
    let u = (lon + Math.PI) / (Math.PI * 2);
    u = u % 1;
    if (u < 0) u += 1;
    return u;
  }

  function sampleCell(lat, lon) {
    const u = wrapU(lon);
    const v = (Math.PI / 2 - lat) / Math.PI;
    const x = Math.max(0, Math.min(W - 1, (u * W) | 0));
    const y = Math.max(0, Math.min(H - 1, (v * H) | 0));
    const i = (y * W + x) * 4;
    let elev = ((state.elev[i] << 8) | state.elev[i + 1]) - 12000;
    if (elev < -11000) elev = -11000;
    else if (elev > 9000) elev = 9000;
    return [elev, state.elev[i + 2]];
  }

  function elevAt(lat, lon) {
    if (!state.elev) return 0;
    return sampleCell(lat, lon)[0];
  }

  function coastW(lat, lon) {
    if (!state.elev) return 0;
    return sampleCell(lat, lon)[1];
  }

  function specAt(lat, lon) {
    if (!state.spec) return 0;
    const u = wrapU(lon);
    const v = (Math.PI / 2 - lat) / Math.PI;
    const x = Math.max(0, Math.min(state.specW - 1, (u * state.specW) | 0));
    const y = Math.max(0, Math.min(state.specH - 1, (v * state.specH) | 0));
    return state.spec[y * state.specW + x] / 255;
  }

  function cloudAt(lat, lon) {
    if (!state.cloud) return 0;
    const u = wrapU(lon);
    const v = (Math.PI / 2 - lat) / Math.PI;
    const x = Math.max(0, Math.min(state.cloudW - 1, (u * state.cloudW) | 0));
    const y = Math.max(0, Math.min(state.cloudH - 1, (v * state.cloudH) | 0));
    return state.cloud[y * state.cloudW + x] / 255;
  }

  function isWater(lat, lon, elev) {
    const e = elev == null ? elevAt(lat, lon) : elev;
    if (e < -8) return true;
    return specAt(lat, lon) > 0.72 && e < 160;
  }

  function loadImage(src, done) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.src = src;
  }

  function pixels(img, w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  }

  function loadGrids() {
    loadImage("/bolide/assets/relief.png", (img) => {
      state.elev = pixels(img, W, H);
    });
    loadImage("/bolide/assets/earth-spec-6aAFN27D.jpg", (img) => {
      const w = 360;
      const h = 180;
      const px = pixels(img, w, h);
      const m = new Uint8Array(w * h);
      for (let i = 0; i < m.length; i++) m[i] = px[i * 4];
      state.spec = m;
      state.specW = w;
      state.specH = h;
      if (state.built) seedStanding();
    });
    loadImage("/bolide/assets/earth-clouds-Cr_PifaY.png", (img) => {
      const w = 360;
      const h = 180;
      const px = pixels(img, w, h);
      const m = new Uint8Array(w * h);
      for (let i = 0; i < m.length; i++) {
        m[i] = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]);
      }
      state.cloud = m;
      state.cloudW = w;
      state.cloudH = h;
      if (state.built) fillClouds();
    });
  }

  function sculpt(world) {
    if (state.sculpted || !state.elev || !world.globe) return;
    const geo = world.globe.geometry;
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    if (!pos || !uv) return;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      const lat = (v - 0.5) * Math.PI;
      const lon = (u - 0.5) * Math.PI * 2;
      const elev = elevAt(lat, lon);
      const lift = (elev / 1000) * EXAG;
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const r = R + lift;
      pos.setXYZ(i, (x / len) * r, (y / len) * r, (z / len) * r);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    if (geo.attributes.normal) geo.attributes.normal.needsUpdate = true;
    geo.computeBoundingSphere();
    state.sculpted = true;
    const shell = world.clouds && world.clouds.material;
    if (shell) shell.opacity = Math.min(shell.opacity || 0.2, 0.2);
  }

  function sprite(Texture) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,0.95)");
    grd.addColorStop(0.22, "rgba(255,255,255,0.45)");
    grd.addColorStop(0.55, "rgba(255,255,255,0.08)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const tex = new Texture(c);
    if ("colorSpace" in tex) tex.colorSpace = "srgb";
    tex.needsUpdate = true;
    return tex;
  }

  function pointMat(stars, mapTex, opts) {
    const mat = stars.material.clone();
    mat.vertexColors = true;
    mat.color && mat.color.setHex && mat.color.setHex(0xffffff);
    mat.transparent = true;
    mat.opacity = opts.opacity;
    mat.depthWrite = false;
    mat.sizeAttenuation = false;
    const dpr = Math.min(2, Math.max(1, opts.dpr || 1));
    mat.size = opts.size * dpr;
    mat.map = opts.map;
    mat.blending = opts.blending;
    mat.alphaTest = 0.02;
    return mat;
  }

  function ensure(world) {
    if (state.built) {
      sculpt(world);
      return;
    }
    if (!state.elev || !world.globe || !world.scene) return;
    let stars = null;
    world.scene.traverse((o) => {
      if (!stars && o.isPoints) stars = o;
    });
    if (!stars) return;
    const mapTex =
      world.globe.material &&
      (world.globe.material.map || world.globe.material.normalMap || world.globe.material.specularMap);
    if (!mapTex) return;
    sculpt(world);
    const N = MAX;
    state.pool = {
      lat: new Float32Array(N),
      lon: new Float32Array(N),
      alt: new Float32Array(N),
      bear: new Float32Array(N),
      dist: new Float32Array(N),
      frac: new Float32Array(N),
      amp: new Float32Array(N),
      phase: new Float32Array(N),
      kind: new Uint8Array(N),
      src: new Uint16Array(N),
      on: new Uint8Array(N),
    };
    state.vPos = new Float32Array(N * 3);
    state.vCol = new Float32Array(N * 3);
    state.ePos = new Float32Array(N * 3);
    state.eCol = new Float32Array(N * 3);
    const Attr = stars.geometry.attributes.position.constructor;
    const Geo = stars.geometry.constructor;
    const tex = sprite(mapTex.constructor);
    const dpr = (world.renderer && world.renderer.getPixelRatio && world.renderer.getPixelRatio()) || 1;
    function cloud(pos, col, mat) {
      const geo = new Geo();
      geo.setAttribute("position", new Attr(pos, 3));
      geo.setAttribute("color", new Attr(col, 3));
      const pts = new stars.constructor(geo, mat);
      pts.frustumCulled = false;
      world.earth.add(pts);
      return pts;
    }
    state.vol = cloud(
      state.vPos,
      state.vCol,
      pointMat(stars, mapTex, { opacity: 0.55, size: 1.45, blending: 1, dpr: dpr, map: tex })
    );
    state.vol.name = "bolide-volume";
    state.evt = cloud(
      state.ePos,
      state.eCol,
      pointMat(stars, mapTex, { opacity: 0.92, size: 2.8, blending: 2, dpr: dpr, map: tex })
    );
    state.evt.name = "bolide-front";
    state.annulus = makeAnnulus(Geo, Attr);
    state.shard = makeShard(Geo, Attr);
    state.spike = makeSpike(Geo, Attr);
    state.built = true;
    state.n = 0;
    state.kindN = new Uint32Array(8);
    seedStanding();
    if (state.pending.length) {
      const q = state.pending;
      state.pending = [];
      for (const frag of q) ignite(world, frag);
    }
  }

  function makeAnnulus(Geo, Attr) {
    const seg = 160;
    const inner = 0.84;
    const pos = new Float32Array(seg * 6);
    const idx = new Uint16Array(seg * 6);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos[i * 6] = c * inner;
      pos[i * 6 + 1] = s * inner;
      pos[i * 6 + 3] = c;
      pos[i * 6 + 4] = s;
      const n = (i + 1) % seg;
      const o = i * 6;
      idx[o] = i * 2;
      idx[o + 1] = i * 2 + 1;
      idx[o + 2] = n * 2 + 1;
      idx[o + 3] = i * 2;
      idx[o + 4] = n * 2 + 1;
      idx[o + 5] = n * 2;
    }
    const geo = new Geo();
    geo.setAttribute("position", new Attr(pos, 3));
    geo.setIndex(new Attr(idx, 1));
    return geo;
  }

  function makeShard(Geo, Attr) {
    const n = 7;
    const ring = [[0, 0, 0.02]];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.2;
      const rad = 0.45 + ((i * 5) % 4) * 0.12;
      ring.push([Math.cos(a) * rad, Math.sin(a) * rad * 0.78, (i % 2 ? 0.07 : -0.04)]);
    }
    const pos = [];
    for (let i = 1; i <= n; i++) {
      const b = ring[i];
      const c = ring[i === n ? 1 : i + 1];
      pos.push(0, 0, 0.02, b[0], b[1], b[2], c[0], c[1], c[2]);
      pos.push(0, 0, -0.05, c[0], c[1], c[2] - 0.08, b[0], b[1], b[2] - 0.08);
    }
    const geo = new Geo();
    geo.setAttribute("position", new Attr(new Float32Array(pos), 3));
    geo.computeVertexNormals();
    return geo;
  }

  function makeSpike(Geo, Attr) {
    const pos = new Float32Array([
      0, 0.1, 0,
      1, 0.008, 0.004,
      1, -0.008, -0.004,
      0, -0.1, 0,
    ]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
    const geo = new Geo();
    geo.setAttribute("position", new Attr(pos, 3));
    geo.setIndex(new Attr(idx, 1));
    return geo;
  }

  function alloc() {
    const on = state.pool.on;
    const N = on.length;
    for (let k = 0; k < N; k++) {
      const i = (state.cursor + k) % N;
      if (!on[i]) {
        state.cursor = (i + 1) % N;
        on[i] = 1;
        if (i >= state.hi) state.hi = i + 1;
        state.n++;
        return i;
      }
    }
    return -1;
  }

  function drop(i) {
    if (!state.pool.on[i]) return;
    const k = state.pool.kind[i];
    if (state.kindN && state.kindN[k]) state.kindN[k]--;
    state.pool.on[i] = 0;
    state.n--;
  }

  function countKind(kind) {
    return state.kindN ? state.kindN[kind] : 0;
  }

  function dropKind(kind, keep) {
    const p = state.pool;
    let n = 0;
    for (let i = 0; i < state.hi; i++) if (p.on[i] && p.kind[i] === kind) n++;
    for (let i = state.hi - 1; i >= 0 && n > keep; i--) {
      if (p.on[i] && p.kind[i] === kind) {
        drop(i);
        n--;
      }
    }
  }

  function randOcean() {
    let fallback = null;
    for (let n = 0; n < 28; n++) {
      const lat = Math.asin(Math.random() * 2 - 1);
      const lon = (Math.random() * 2 - 1) * Math.PI;
      const e = elevAt(lat, lon);
      if (!isWater(lat, lon, e)) continue;
      const w = coastW(lat, lon);
      const lake = e >= -8;
      const crowded = lake || w >= 150;
      const q = { lat: lat, lon: lon, e: e, w: w, lake: lake };
      if (!fallback) fallback = q;
      if (crowded ? Math.random() < 0.72 : Math.random() < 0.42) return q;
    }
    return fallback;
  }

  function spawnWater() {
    const q = randOcean();
    if (!q) return false;
    const i = alloc();
    if (i < 0) return false;
    const p = state.pool;
    p.kind[i] = 1;
    p.lat[i] = q.lat;
    p.lon[i] = q.lon;
    p.frac[i] = q.lake || q.w >= 150 ? Math.random() : 0.8 + Math.random() * 0.2;
    p.amp[i] = 0.55 + (q.lake ? 0.35 : Math.min(0.4, q.w / 500));
    p.phase[i] = Math.random() * Math.PI * 2;
    p.alt[i] = 0;
    p.bear[i] = Math.random() * Math.PI * 2;
    p.dist[i] = 0;
    p.src[i] = 65535;
    state.kindN[1]++;
    return true;
  }

  function spawnCloud() {
    if (!state.cloud) return false;
    for (let n = 0; n < 16; n++) {
      const lat = Math.asin(Math.random() * 2 - 1);
      const lon = (Math.random() * 2 - 1) * Math.PI;
      const a = cloudAt(lat, lon);
      if (a < 0.22) continue;
      if (a < 0.45 && Math.random() < 0.55) continue;
      const i = alloc();
      if (i < 0) return false;
      const p = state.pool;
      p.kind[i] = 0;
      p.lat[i] = lat;
      p.lon[i] = lon;
      p.alt[i] = 6 + Math.random() * 16;
      p.amp[i] = 0.16 + a * 0.42;
      p.phase[i] = Math.random() * 6;
      p.frac[i] = a;
      p.src[i] = 65535;
      state.kindN[0]++;
      return true;
    }
    return false;
  }

  function seedStanding() {
    const b = budget();
    dropKind(1, 0);
    dropKind(0, 0);
    let guard = 0;
    while (countKind(1) < b.water && guard < b.water * 3) {
      guard++;
      if (!spawnWater()) break;
    }
    fillClouds();
  }

  function fillClouds() {
    if (!state.built || !state.cloud) return;
    const b = budget();
    let guard = 0;
    while (countKind(0) < b.cloud && guard < b.cloud * 4) {
      guard++;
      if (!spawnCloud()) break;
    }
  }

  function wind(lat) {
    const deg = (lat * 180) / Math.PI;
    if (Math.abs(deg) < 22) return -0.0035;
    if (Math.abs(deg) < 58) return 0.0055;
    return -0.0022;
  }

  function shockKm(age, energy, pace) {
    const t = Math.max(0.35, age);
    const ej = Math.max(1, energy) * 4.184e15;
    const sedov = Math.pow((ej * t * t) / 1.2, 0.2) / 1000;
    const acoustic = SOUND * t;
    return Math.min(21000, Math.max(sedov, acoustic) * Math.max(1, pace / 10));
  }

  function runupM(hit, distKm) {
    const e = Math.max(0.05, hit.energy);
    const local = Math.min(2800, Math.pow(e, 0.35) * 1.8 + hit.crater * 6);
    const decay = 320 + Math.pow(e, 0.25) * 90;
    return local * Math.exp(-Math.max(0, distKm) / decay);
  }

  function localOf(world, x, y, z) {
    const a = -world.earth.rotation.y;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [c * x + s * z, y, -s * x + c * z];
  }

  function downrange(world, frag, lat, lon) {
    const v = frag.impactVel || frag.burstVel;
    if (!v) return 0;
    const L = localOf(world, v.x || 0, v.y || 0, v.z || 0);
    const p = ll(lat, lon, 0);
    const plen = Math.hypot(p[0], p[1], p[2]) || 1;
    const ru = [p[0] / plen, p[1] / plen, p[2] / plen];
    const dot = L[0] * ru[0] + L[1] * ru[1] + L[2] * ru[2];
    const tx = L[0] - ru[0] * dot;
    const ty = L[1] - ru[1] * dot;
    const tz = L[2] - ru[2] * dot;
    const east = [-Math.sin(lon), 0, -Math.cos(lon)];
    const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
    const be = tx * east[0] + ty * east[1] + tz * east[2];
    const bn = tx * north[0] + ty * north[1] + tz * north[2];
    if (be * be + bn * bn < 1e-6) return 0;
    return Math.atan2(be, bn);
  }

  function spawnBurst(kind, hitIndex, n, even) {
    const hit = state.impacts[hitIndex];
    const p = state.pool;
    for (let k = 0; k < n; k++) {
      const i = alloc();
      if (i < 0) return;
      p.kind[i] = kind;
      if (state.kindN) state.kindN[kind]++;
      p.src[i] = hitIndex;
      p.phase[i] = Math.random();
      p.bear[i] = even ? ((k + Math.random() * 0.35) / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      if (kind === 4 || kind === 5) {
        const spread = kind === 4 ? 0.42 : 0.85;
        p.bear[i] = hit.aim + (Math.random() - 0.5) * spread;
        p.dist[i] = hit.crater * (kind === 4 ? 0.2 + Math.random() * 1.8 : 1.6 + Math.random() * 9);
        p.alt[i] = (hit.base || 0) + (kind === 4 ? 2 + Math.random() * 36 : 18 + Math.random() * 110);
        p.amp[i] = kind === 4 ? 0.8 + Math.random() * 0.35 : 0.4 + Math.random() * 0.4;
      } else if (kind === 3) {
        p.dist[i] = 1;
        p.alt[i] = (hit.base || 8) + Math.random() * 18;
        p.amp[i] = 0.75 + Math.random() * 0.3;
      } else if (kind === 6) {
        p.dist[i] = hit.crater * (0.15 + Math.random() * Math.random() * 6);
        p.alt[i] = 0.3;
        p.amp[i] = 0.35 + Math.random() * 0.45;
        p.frac[i] = Math.random();
      } else if (kind === 7) {
        const hairs = Math.min(36, n);
        const slot = k % hairs;
        const along = Math.floor(k / hairs);
        const span = Math.max(1, Math.floor((n - 1) / hairs));
        const t = along / span;
        p.bear[i] = (slot / hairs) * Math.PI * 2;
        p.phase[i] = 0.12 + t * 0.86;
        p.dist[i] = hit.crater * (0.35 + t * 4);
        p.alt[i] = (hit.base || 4) + t * 22;
        p.amp[i] = 0.95 - t * 0.2;
        p.frac[i] = 0.55 + (slot % 5) * 0.08;
      } else {
        p.dist[i] = 1;
        p.frac[i] = Math.random() < 0.72 ? 1 : 0.62;
        p.alt[i] = 0.2;
        p.amp[i] = 0.7 + Math.random() * 0.35;
      }
    }
  }

  function placeRing(mesh, lat, lon, radiusKm, altKm) {
    const east = [-Math.sin(lon), 0, -Math.cos(lon)];
    const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
    const up = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
    const m = mesh.matrix.elements;
    const rad = Math.max(8, radiusKm);
    m[0] = east[0] * rad;
    m[1] = east[1] * rad;
    m[2] = east[2] * rad;
    m[3] = 0;
    m[4] = north[0] * rad;
    m[5] = north[1] * rad;
    m[6] = north[2] * rad;
    m[7] = 0;
    m[8] = up[0];
    m[9] = up[1];
    m[10] = up[2];
    m[11] = 0;
    const p = ll(lat, lon, altKm);
    m[12] = p[0];
    m[13] = p[1];
    m[14] = p[2];
    m[15] = 1;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldNeedsUpdate = true;
  }

  function writeBeam(m, o, lat, lon, bearing, tilt, length, alt) {
    const east = [-Math.sin(lon), 0, -Math.cos(lon)];
    const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)];
    const up = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
    const tx = east[0] * Math.sin(bearing) + north[0] * Math.cos(bearing);
    const ty = east[1] * Math.sin(bearing) + north[1] * Math.cos(bearing);
    const tz = east[2] * Math.sin(bearing) + north[2] * Math.cos(bearing);
    const lean = Math.max(0, Math.min(1, tilt));
    let dx = tx * (1 - lean) + up[0] * lean;
    let dy = ty * (1 - lean) + up[1] * lean;
    let dz = tz * (1 - lean) + up[2] * lean;
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl;
    dy /= dl;
    dz /= dl;
    let sx = dy * up[2] - dz * up[1];
    let sy = dz * up[0] - dx * up[2];
    let sz = dx * up[1] - dy * up[0];
    let sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-4) {
      sx = dy * east[2] - dz * east[1];
      sy = dz * east[0] - dx * east[2];
      sz = dx * east[1] - dy * east[0];
      sl = Math.hypot(sx, sy, sz) || 1;
    }
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const width = Math.max(2.4, length * 0.16);
    m[o] = dx * length;
    m[o + 1] = dy * length;
    m[o + 2] = dz * length;
    m[o + 3] = 0;
    m[o + 4] = sx * width;
    m[o + 5] = sy * width;
    m[o + 6] = sz * width;
    m[o + 7] = 0;
    m[o + 8] = up[0] * width * 0.28;
    m[o + 9] = up[1] * width * 0.28;
    m[o + 10] = up[2] * width * 0.28;
    m[o + 11] = 0;
    const p = ll(lat, lon, alt);
    m[o + 12] = p[0];
    m[o + 13] = p[1];
    m[o + 14] = p[2];
    m[o + 15] = 1;
  }

  function glowMat(world, hex, intensity) {
    const mat = world.inst.material.clone();
    mat.map = null;
    if (mat.emissiveMap) mat.emissiveMap = null;
    if (mat.normalMap) mat.normalMap = null;
    if (mat.roughnessMap) mat.roughnessMap = null;
    if (mat.metalnessMap) mat.metalnessMap = null;
    mat.color && mat.color.setHex && mat.color.setHex(hex);
    mat.emissive && mat.emissive.setHex && mat.emissive.setHex(hex);
    if ("emissiveIntensity" in mat) mat.emissiveIntensity = intensity;
    mat.transparent = true;
    mat.opacity = 0.92;
    mat.depthWrite = false;
    mat.side = 2;
    mat.blending = 2;
    if ("roughness" in mat) mat.roughness = 1;
    if ("metalness" in mat) mat.metalness = 0;
    return mat;
  }

  function crownReach(hit) {
    const e = Math.max(0.05, hit.energy);
    const full = Math.min(R * 0.5, Math.max(hit.crater * 6, Math.pow(e, 0.33) * 26));
    const grow = Math.min(1, (hit.shock || 6) / Math.max(70, full * 0.32));
    return Math.max(hit.crater * 1.2, full * (0.16 + 0.84 * grow));
  }

  function spawnCrown(world, hit) {
    if (!world.inst || !state.spike) return;
    let n = hit.energy > 8000 ? 72 : hit.energy > 30 ? 56 : 36;
    n = Math.max(28, Math.round(n / Math.sqrt(Math.max(1, state.impacts.length))));
    const mesh = new world.inst.constructor(state.spike, glowMat(world, 0xfff1cc, 3.3), n);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    world.earth.add(mesh);
    const meta = [];
    for (let i = 0; i < n; i++) {
      const crack = i % 9 === 0;
      meta.push({
        bear: (i / n) * Math.PI * 2 + ((i * 5) % 7) * 0.008,
        tilt: crack ? 0.05 : 0.2 + ((i * 17) % 10) / 12,
        lenK: crack ? 0.14 + (i % 3) * 0.03 : 0.3 + ((i * 13) % 11) / 12,
      });
    }
    hit.crown = mesh;
    hit.spikeMeta = meta;
    const flash = new world.globe.constructor(world.inst.geometry, glowMat(world, 0xfff7e8, 5));
    flash.frustumCulled = false;
    flash.renderOrder = 5;
    world.earth.add(flash);
    hit.flash = flash;
  }

  function stepCrown(hit) {
    if (!hit.crown && !hit.flash) return;
    const reach = crownReach(hit);
    const fade = Math.max(0, 1.2 / (1 + (hit.shock || 1) / Math.max(480, reach)));
    const root = dest(hit.lat, hit.lon, hit.aim || 0, Math.min(hit.crater * 0.45, 80));
    if (hit.crown && hit.spikeMeta) {
      const arr = hit.crown.instanceMatrix.array;
      const meta = hit.spikeMeta;
      for (let i = 0; i < meta.length; i++) {
        const s = meta[i];
        writeBeam(arr, i * 16, hit.lat, hit.lon, s.bear, s.tilt, Math.max(5, reach * s.lenK), (hit.base || 6) + 3);
      }
      hit.crown.instanceMatrix.needsUpdate = true;
      hit.crown.material.opacity = Math.min(0.96, fade);
      hit.crown.visible = fade > 0.045;
    }
    if (hit.flash) {
      const rad = Math.max(10, Math.min(320, hit.crater * 2.4 + Math.pow(Math.max(0.05, hit.energy), 0.28) * 7));
      hit.flash.scale.setScalar(rad * (0.55 + 0.45 * Math.min(1, (hit.shock || 6) / 180)));
      const p = ll(root.lat, root.lon, (hit.base || 8) + rad * 0.12);
      hit.flash.position.set(p[0], p[1], p[2]);
      hit.flash.material.opacity = Math.min(0.9, fade * 1.25);
      hit.flash.visible = fade > 0.05;
    }
  }

  function makeRing(world) {
    const mat = world.inst.material.clone();
    mat.map = null;
    mat.color && mat.color.setHex && mat.color.setHex(0xfff4d2);
    mat.emissive && mat.emissive.setHex && mat.emissive.setHex(0xffe3a4);
    if ("emissiveIntensity" in mat) mat.emissiveIntensity = 2.4;
    mat.transparent = true;
    mat.opacity = 0.9;
    mat.depthWrite = false;
    mat.side = 2;
    mat.blending = 2;
    if ("roughness" in mat) mat.roughness = 1;
    if ("metalness" in mat) mat.metalness = 0;
    const mesh = new world.globe.constructor(state.annulus, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.matrixAutoUpdate = false;
    world.earth.add(mesh);
    return mesh;
  }

  function ignite(world, frag) {
    ensure(world);
    if (!state.built || !frag || !frag.impactPos) {
      if (frag && frag.impactPos) state.pending.push(frag);
      return;
    }
    const ground = frag.outcome === "ground";
    const src = ground || !frag.burstPos ? frag.impactPos : frag.burstPos;
    const L = localOf(world, src.x, src.y, src.z);
    const rr = Math.hypot(L[0], L[1], L[2]) || 1;
    const lat = Math.asin(Math.max(-1, Math.min(1, L[1] / rr)));
    const lon = Math.atan2(-L[2], L[0]);
    const energy = Math.max(0.05, frag.energyMt || frag.energy || 1);
    const crater = Math.max(0.4, (frag.craterM || frag.diameterM || 400) / 1000);
    const aim = downrange(world, frag, lat, lon);
    const base = ground ? 8 : Math.max(12, frag.burstAltKm || 28);
    state.impacts.push({
      lat: lat,
      lon: lon,
      t0: world.simTime || state.clock || 0,
      energy: energy,
      crater: crater,
      aim: aim,
      shock: 6,
      sea: ground ? 1 : 0,
      ground: ground,
      base: base,
      ring: world.inst ? makeRing(world) : null,
    });
    const h = state.impacts.length - 1;
    const b = budget();
    const scale = Math.min(1, 0.4 + Math.log10(energy + 1) / 8) / Math.sqrt(state.impacts.length);
    spawnBurst(3, h, Math.max(80, Math.round(b.shock * scale)), true);
    spawnCrown(world, state.impacts[h]);
    stepCrown(state.impacts[h]);
    if (ground) {
      spawnBurst(2, h, Math.max(60, Math.round(b.crest * Math.min(1, 0.5 + scale))), true);
      spawnBurst(6, h, Math.max(40, Math.round(b.dust * scale)), false);
      spawnChunks(world, state.impacts[h], frag);
    }
    spawnBurst(4, h, Math.max(30, Math.round(b.fire * scale)), false);
    spawnBurst(5, h, Math.max(40, Math.round(b.smoke * scale)), false);
    const placed = state.impacts[h];
    if (placed.ring) {
      placeRing(placed.ring, placed.lat, placed.lon, Math.max(placed.crater * 1.4, 18), (placed.base || 10) + 6);
    }
  }

  function rockMaterial(base, molten) {
    const mat = base.clone();
    if (molten) {
      mat.color && mat.color.setHex && mat.color.setHex(0x9a4a2a);
      mat.emissive && mat.emissive.setHex && mat.emissive.setHex(0xff5a1a);
      if ("emissiveIntensity" in mat) mat.emissiveIntensity = 0.9;
    } else {
      mat.color && mat.color.setHex && mat.color.setHex(Math.random() < 0.5 ? 0x6e6256 : 0x8a7360);
      mat.emissive && mat.emissive.setHex && mat.emissive.setHex(0x000000);
    }
    if ("roughness" in mat) mat.roughness = 0.82;
    if ("metalness" in mat) mat.metalness = molten ? 0.15 : 0.05;
    return mat;
  }

  function spawnChunks(world, hit, frag) {
    if (!world.inst || !state.shard || state.chunks.length > 96) return;
    if (hit.energy < 1 && hit.crater < 2) return;
    const energy = hit.energy;
    const n = Math.min(28, Math.max(4, Math.round(3 + Math.log10(energy + 1) * 3.2)));
    const room = 96 - state.chunks.length;
    const count = Math.min(n, room);
    const speed0 = frag.impactVel ? Math.hypot(frag.impactVel.x, frag.impactVel.y, frag.impactVel.z) : 12;
    const ip = frag.impactPos;
    const plen = Math.hypot(ip.x, ip.y, ip.z) || 1;
    const ru = [ip.x / plen, ip.y / plen, ip.z / plen];
    let aim = [0, 0, 0];
    if (frag.impactVel) {
      const vx = frag.impactVel.x;
      const vy = frag.impactVel.y;
      const vz = frag.impactVel.z;
      const d = vx * ru[0] + vy * ru[1] + vz * ru[2];
      aim = [vx - ru[0] * d, vy - ru[1] * d, vz - ru[2] * d];
      const al = Math.hypot(aim[0], aim[1], aim[2]) || 1;
      aim = [aim[0] / al, aim[1] / al, aim[2] / al];
    }
    const bias = Math.min(0.55, 0.08 + Math.log10(energy + 1) / 12);
    const slab = Math.min(520, Math.max(8, hit.crater * 1.35 + Math.pow(energy, 0.22) * 4));
    for (let k = 0; k < count; k++) {
      const molten = k < count * 0.34;
      const mat = rockMaterial(world.inst.material, molten);
      const mesh = new world.globe.constructor(state.shard, mat);
      const slabby = (k < 3 ? slab * (1.15 + Math.random() * 0.6) : slab * (0.28 + Math.random() * 0.7));
      mesh.scale.set(slabby * (0.7 + Math.random() * 0.8), slabby * (0.45 + Math.random() * 0.5), slabby * (0.18 + Math.random() * 0.22));
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      mesh.frustumCulled = false;
      const lift = 4 + Math.random() * 16 + (molten ? 12 : 0);
      const pos = [ru[0] * (R + lift), ru[1] * (R + lift), ru[2] * (R + lift)];
      mesh.position.set(pos[0], pos[1], pos[2]);
      world.scene.add(mesh);
      let spd = (0.18 + Math.random() * 0.55) * Math.min(18, Math.max(2.5, speed0 * 0.35));
      if (Math.random() < bias) spd = ESC + 0.6 + Math.random() * 6.5;
      const jx = (Math.random() - 0.5) * 2;
      const jy = (Math.random() - 0.5) * 2;
      const jz = (Math.random() - 0.5) * 2;
      let dx = ru[0] * 0.78 + aim[0] * 0.28 + jx * 0.32;
      let dy = ru[1] * 0.78 + aim[1] * 0.28 + jy * 0.32;
      let dz = ru[2] * 0.78 + aim[2] * 0.28 + jz * 0.32;
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl;
      dy /= dl;
      dz /= dl;
      const spin = rotAdd(pos[0], pos[1], pos[2]);
      state.chunks.push({
        mesh: mesh,
        pos: pos,
        vel: [dx * spd + spin[0], dy * spd + spin[1], dz * spd + spin[2]],
        spin: [(Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.3],
        escaped: false,
        alive: true,
      });
    }
  }

  function rotAdd(x, y, z) {
    return [YU * z, 0, -YU * x];
  }

  function stepChunks(dt) {
    if (!(dt > 0)) return;
    for (let i = state.chunks.length - 1; i >= 0; i--) {
      const c = state.chunks[i];
      if (!c.alive) continue;
      const x = c.pos[0];
      const y = c.pos[1];
      const z = c.pos[2];
      const r = Math.hypot(x, y, z) || 1;
      const g = MU / (r * r);
      c.vel[0] -= (x / r) * g * dt;
      c.vel[1] -= (y / r) * g * dt;
      c.vel[2] -= (z / r) * g * dt;
      const alt = r - R;
      if (alt < 90) {
        const rho = Math.exp(-Math.max(0, alt) / 8.4);
        const damp = Math.exp(-0.012 * rho * dt);
        c.vel[0] *= damp;
        c.vel[1] *= damp;
        c.vel[2] *= damp;
      }
      c.pos[0] += c.vel[0] * dt;
      c.pos[1] += c.vel[1] * dt;
      c.pos[2] += c.vel[2] * dt;
      const r2 = Math.hypot(c.pos[0], c.pos[1], c.pos[2]);
      const sp = Math.hypot(c.vel[0], c.vel[1], c.vel[2]);
      c.mesh.position.set(c.pos[0], c.pos[1], c.pos[2]);
      c.mesh.rotation.x += c.spin[0] * dt;
      c.mesh.rotation.y += c.spin[1] * dt;
      c.mesh.rotation.z += c.spin[2] * dt;
      if (!c.escaped && r2 > R + 400 && sp > ESC * Math.sqrt(R / r2)) {
        c.escaped = true;
        state.escaped++;
      }
      if (r2 < R + 2 && c.vel[0] * c.pos[0] + c.vel[1] * c.pos[1] + c.vel[2] * c.pos[2] < 0) {
        c.alive = false;
        c.mesh.visible = false;
      } else if (r2 > R * 4.2) {
        c.alive = false;
        c.mesh.visible = false;
      }
    }
  }

  function clearChunks() {
    for (const c of state.chunks) {
      c.mesh.removeFromParent();
      c.mesh.material && c.mesh.material.dispose && c.mesh.material.dispose();
    }
    state.chunks = [];
    state.escaped = 0;
  }

  function clearRings() {
    for (const hit of state.impacts) {
      if (hit.ring) {
        hit.ring.removeFromParent();
        hit.ring.material && hit.ring.material.dispose && hit.ring.material.dispose();
        hit.ring = null;
      }
      if (hit.crown) {
        hit.crown.removeFromParent();
        hit.crown.material && hit.crown.material.dispose && hit.crown.material.dispose();
        hit.crown = null;
        hit.spikeMeta = null;
      }
      if (hit.spikes) {
        for (const s of hit.spikes) {
          s.mesh.removeFromParent();
          s.mesh.material && s.mesh.material.dispose && s.mesh.material.dispose();
        }
        hit.spikes = null;
      }
      if (hit.flash) {
        hit.flash.removeFromParent();
        hit.flash.material && hit.flash.material.dispose && hit.flash.material.dispose();
        hit.flash = null;
      }
    }
  }

  function clear() {
    clearRings();
    state.impacts = [];
    clearChunks();
    if (!state.pool) return;
    state.pool.on.fill(0);
    state.n = 0;
    state.hi = 0;
    state.cursor = 0;
    if (state.kindN) state.kindN.fill(0);
    seedStanding();
    paint(0);
  }

  function ride(hit, bearing, dist) {
    let d = Math.max(0, dist);
    for (let n = 0; n < 7; n++) {
      const q = dest(hit.lat, hit.lon, bearing, d);
      const elev = elevAt(q.lat, q.lon);
      const water = isWater(q.lat, q.lon, elev);
      const ru = runupM(hit, d);
      if (water || ru > elev + 8) return { q: q, elev: elev, water: water, d: d, ru: ru };
      d *= 0.78;
    }
    const q = dest(hit.lat, hit.lon, bearing, d);
    return { q: q, elev: elevAt(q.lat, q.lon), water: false, d: d, ru: runupM(hit, d) };
  }

  function step(dt, pace) {
    const p = state.pool;
    const hits = state.impacts;
    for (const hit of hits) {
      const age = Math.max(0, (state.clock || 0) - hit.t0);
      hit.shock = shockKm(age, hit.energy, pace);
      if (hit.ground) hit.sea = Math.min(20015, TSUNAMI * Math.max(1, pace) * age);
      if (hit.ring) {
        const alt = (hit.base || 10) + 6;
        placeRing(hit.ring, hit.lat, hit.lon, Math.max(hit.crater * 1.4, hit.shock), alt);
        const fade = Math.max(0, 1.25 / (1 + hit.shock / 640));
        hit.ring.material.opacity = Math.min(0.95, fade);
        hit.ring.visible = fade > 0.05 && hit.shock < 20000;
      }
      stepCrown(hit);
    }
    for (let i = 0; i < state.hi; i++) {
      if (!p.on[i]) continue;
      const kind = p.kind[i];
      if (kind === 1) {
        const beforeLon = p.lon[i];
        const beforeLat = p.lat[i];
        p.lon[i] += wind(p.lat[i]) * dt * (0.35 + p.amp[i]);
        p.lat[i] += Math.sin(p.phase[i] + (state.clock || 0) * 0.15) * dt * 0.0008;
        if (!isWater(p.lat[i], p.lon[i])) {
          p.lon[i] = beforeLon;
          p.lat[i] = beforeLat;
          p.bear[i] += 1.7;
        }
        continue;
      }
      if (kind === 0) {
        p.lon[i] += wind(p.lat[i]) * dt * (0.55 + p.frac[i]);
        p.alt[i] = 6 + ((p.alt[i] - 6 + dt * 0.12) % 18);
        continue;
      }
      const hit = hits[p.src[i]];
      if (!hit) {
        drop(i);
        continue;
      }
      if (kind === 3) {
        p.dist[i] = hit.shock * (0.92 + p.phase[i] * 0.1);
        p.alt[i] = (hit.base || 8) + p.phase[i] * 26;
        p.amp[i] = Math.max(0.06, 1.2 / (1 + hit.shock / 420));
        const q = dest(hit.lat, hit.lon, p.bear[i], p.dist[i]);
        p.lat[i] = q.lat;
        p.lon[i] = q.lon;
        if (p.amp[i] < 0.07 || hit.shock > 19000) drop(i);
      } else if (kind === 2) {
        const front = hit.sea * (p.frac[i] < 0.8 ? 0.62 : 1);
        p.dist[i] = front * (0.985 + p.phase[i] * 0.03);
        const rode = ride(hit, p.bear[i], p.dist[i]);
        p.lat[i] = rode.q.lat;
        p.lon[i] = rode.q.lon;
        p.alt[i] = rode.water ? 0.4 + p.phase[i] * 1.4 : Math.max(0.6, rode.elev / 1000 + 0.4);
        const band = Math.abs(rode.d - front);
        p.amp[i] = band < Math.max(40, front * 0.04) ? 0.95 : 0.35;
        if (!rode.water && rode.ru < rode.elev) p.amp[i] *= 0.35;
        if (hit.sea > 19800) p.amp[i] *= 0.96;
        if (p.amp[i] < 0.08) drop(i);
      } else if (kind === 4 || kind === 5) {
        const along = kind === 4 ? 0.7 : 1.35;
        p.dist[i] += dt * along * (0.4 + p.phase[i]) * Math.min(6, 1 + pace / 220);
        p.alt[i] += dt * (kind === 4 ? 4.2 : 1.8) * (0.55 + p.phase[i]);
        p.bear[i] = hit.aim + (p.bear[i] - hit.aim) * 0.997;
        const q = dest(hit.lat, hit.lon, p.bear[i], p.dist[i]);
        p.lat[i] = q.lat;
        p.lon[i] = q.lon;
        p.amp[i] *= Math.exp(-dt * (kind === 4 ? 0.18 : 0.045));
        if (p.amp[i] < 0.05 || p.alt[i] > 520 || p.dist[i] > 7000) drop(i);
      } else if (kind === 6) {
        const q = dest(hit.lat, hit.lon, p.bear[i], p.dist[i]);
        const elev = elevAt(q.lat, q.lon);
        if (isWater(q.lat, q.lon, elev) && p.dist[i] > hit.crater * 1.2) {
          p.amp[i] *= 0.92;
        }
        p.lat[i] = q.lat;
        p.lon[i] = q.lon;
        p.alt[i] = Math.max(0.2, elev > 0 ? elev / 1000 : 0.3);
        if (p.amp[i] < 0.08) drop(i);
      } else if (kind === 7) {
        const reach = Math.min(1800, Math.max(hit.crater * 5, hit.shock * (0.1 + p.frac[i] * 0.14)));
        const t = Math.max(0.08, Math.min(1, p.phase[i]));
        p.dist[i] = Math.max(hit.crater * 0.25, reach * t);
        p.alt[i] = (hit.base || 4) + p.dist[i] * (0.055 + ((p.bear[i] * 5) % 1) * 0.1);
        p.amp[i] = Math.max(0.05, (1.2 / (1 + hit.shock / 860)) * (1.05 - t * 0.4));
        const q = dest(hit.lat, hit.lon, p.bear[i], p.dist[i]);
        p.lat[i] = q.lat;
        p.lon[i] = q.lon;
        if (p.amp[i] < 0.06 || hit.shock > 19000) drop(i);
      }
    }
  }

  function surfaceLift(elev) {
    return Math.max(0, (elev / 1000) * EXAG);
  }

  function writeAt(pos, col, n, lat, lon, alt, r, g, b) {
    const o = n * 3;
    const xyz = ll(lat, lon, alt);
    pos[o] = xyz[0];
    pos[o + 1] = xyz[1];
    pos[o + 2] = xyz[2];
    col[o] = r;
    col[o + 1] = g;
    col[o + 2] = b;
  }

  function paint(clock) {
    if (!state.vol) return;
    const p = state.pool;
    let vn = 0;
    let en = 0;
    let waterN = 0;
    for (let i = 0; i < state.hi; i++) {
      if (!p.on[i]) continue;
      const kind = p.kind[i];
      const elev = elevAt(p.lat[i], p.lon[i]);
      const a = p.amp[i];
      let alt = 0;
      let r;
      let g;
      let b;
      let event = false;
      if (kind === 1) {
        waterN++;
        const depth = Math.min(0, elev / 1000);
        const skin = Math.max(0, Math.min(1, p.frac[i]));
        alt = depth * EXAG * (1 - skin);
        const shallow = skin * (elev > -800 ? 1 : 0.35);
        r = (0.03 + 0.12 * shallow) * a;
        g = (0.16 + 0.42 * shallow) * a;
        b = (0.42 + 0.5 * shallow) * a;
      } else if (kind === 0) {
        alt = surfaceLift(elev) + p.alt[i];
        r = 0.72 * a;
        g = 0.76 * a;
        b = 0.8 * a;
      } else if (kind === 6) {
        alt = surfaceLift(Math.max(0, elev)) + 0.5;
        r = (0.45 + p.frac[i] * 0.2) * a;
        g = 0.36 * a;
        b = 0.24 * a;
      } else if (kind === 2) {
        waterN++;
        event = true;
        alt = elev >= 0 ? surfaceLift(elev) + 1.2 : 0.8 + Math.sin(clock * 3 + p.phase[i] * 6) * 0.6;
        r = 0.55 * a;
        g = 0.86 * a;
        b = 1 * a;
      } else if (kind === 3) {
        event = true;
        alt = surfaceLift(elev) + p.alt[i];
        r = 1 * a;
        g = 0.9 * a;
        b = 0.62 * a;
      } else if (kind === 4) {
        event = true;
        alt = surfaceLift(elev) + p.alt[i];
        r = 1 * a;
        g = (0.34 + p.phase[i] * 0.3) * a;
        b = 0.05 * a;
      } else if (kind === 7) {
        event = true;
        alt = surfaceLift(Math.max(0, elev)) + p.alt[i];
        r = 1 * a;
        g = (0.78 + p.phase[i] * 0.2) * a;
        b = 0.45 * a;
      } else {
        event = true;
        alt = surfaceLift(elev) + p.alt[i];
        r = 0.55 * a;
        g = 0.5 * a;
        b = 0.46 * a;
      }
      if (event) writeAt(state.ePos, state.eCol, en++, p.lat[i], p.lon[i], alt, r, g, b);
      else writeAt(state.vPos, state.vCol, vn++, p.lat[i], p.lon[i], alt, r, g, b);
    }
    const va = state.vol.geometry.attributes;
    const ea = state.evt.geometry.attributes;
    va.position.needsUpdate = true;
    va.color.needsUpdate = true;
    ea.position.needsUpdate = true;
    ea.color.needsUpdate = true;
    state.vol.geometry.setDrawRange(0, Math.max(vn, 0));
    state.evt.geometry.setDrawRange(0, Math.max(en, 0));
    if (state.readout) {
      if (state.impacts.length) {
        const h = state.impacts[state.impacts.length - 1];
        state.readout.textContent =
          "shock " +
          Math.round(h.shock) +
          " km · wave " +
          Math.round(h.sea) +
          " km · water " +
          waterN +
          " · out " +
          state.escaped;
      } else {
        state.readout.textContent = "basins " + waterN + " · standing air 14.7 psi";
      }
    }
  }

  function tick(world, frameDt) {
    ensure(world);
    if (!state.built) return;
    const shell = world.clouds && world.clouds.material;
    if (shell && shell.opacity > 0.2) shell.opacity = 0.2;
    const running = world.phase === "running";
    const speed = running ? world.runSpeed || 1 : world.phase === "paused" ? 0 : 0.2;
    const dt = Math.min(1.15, Math.max(0, frameDt) * speed);
    if (running && typeof world.simTime === "number") state.clock = world.simTime;
    else state.clock = (state.clock || 0) + dt;
    const pace = PACE[state.pace] || PACE.ocean;
    if (dt > 0) step(dt, pace);
    if (world.phase !== "paused" && state.chunks.length) {
      const cs = running ? world.runSpeed || 1 : 1;
      stepChunks(Math.min(1.15, Math.max(0, frameDt) * cs));
    }
    paint(state.clock || 0);
  }

  function ui() {
    if (document.getElementById("bolide-field")) return;
    const bar = document.createElement("div");
    bar.id = "bolide-field";
    bar.style.cssText =
      "position:fixed;z-index:40;left:12px;top:108px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:300px;padding:8px;border-radius:10px;background:rgba(12,14,18,.78);border:1px solid rgba(255,255,255,.08);color:#e7e1d6;font:12px/1.3 'IBM Plex Sans',system-ui,sans-serif;pointer-events:auto";
    const title = document.createElement("span");
    title.textContent = "Field";
    title.style.cssText = "letter-spacing:.14em;text-transform:uppercase;color:#e2b34a;font-size:10px";
    bar.appendChild(title);
    function btn(label, on, group) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.dataset.group = group;
      b.style.cssText =
        "height:32px;padding:0 8px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:#1a1e26;color:#e7e1d6;cursor:pointer";
      b.addEventListener("click", () => {
        on();
        mark();
      });
      bar.appendChild(b);
      return b;
    }
    const buttons = [
      btn("Coarse", () => {
        state.quality = "coarse";
        if (state.built) seedStanding();
      }, "q"),
      btn("Lab 30", () => {
        state.quality = "lab";
        if (state.built) seedStanding();
      }, "q"),
      btn("Fine", () => {
        state.quality = "fine";
        if (state.built) seedStanding();
      }, "q"),
      btn("Entry", () => (state.pace = "entry"), "p"),
      btn("Ocean", () => (state.pace = "ocean"), "p"),
      btn("Sweep", () => (state.pace = "sweep"), "p"),
    ];
    function mark() {
      buttons.forEach((b) => {
        const on =
          (b.dataset.group === "q" && b.textContent.toLowerCase().startsWith(state.quality.slice(0, 3))) ||
          (b.dataset.group === "p" && b.textContent.toLowerCase() === state.pace);
        b.style.background = on ? "#e2b34a" : "#1a1e26";
        b.style.color = on ? "#14120c" : "#e7e1d6";
      });
    }
    mark();
    const note = document.createElement("div");
    note.style.cssText = "flex-basis:100%;color:#9aa3ad;font-size:11px";
    note.textContent = "Blue water stays in the basins. Impact throws a spike crown, offset fire, and crust.";
    const read = document.createElement("div");
    read.style.cssText = "flex-basis:100%;color:#d7dee6;font-variant-numeric:tabular-nums";
    read.textContent = "loading relief · sea level 14.7 psi";
    state.readout = read;
    bar.appendChild(note);
    bar.appendChild(read);
    document.body.appendChild(bar);
  }

  window.BolideField = { tick: tick, ignite: ignite, clear: clear, state: state };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      loadGrids();
      ui();
    });
  } else {
    loadGrids();
    ui();
  }
})();

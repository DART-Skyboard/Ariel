/* Globe field for BOLIDE. Parcels ride the shock, the sea, and the air.
   Density is a front budget, not a literal count per cubic metre of the atmosphere. */
(function () {
  const R = 6371;
  const G = 9.80665;
  const SOUND = 0.34;
  const TSUNAMI = Math.sqrt(G * 4000) / 1000;
  const QUALITY = { coarse: 5200, lab: 16800, fine: 42000 };
  const PACE = { entry: 1, ocean: 420, sweep: 2100 };

  const state = {
    quality: "lab",
    pace: "ocean",
    ready: false,
    mask: null,
    mw: 360,
    mh: 180,
    impacts: [],
    alive: 0,
    pool: null,
    pos: null,
    col: null,
    clouds: null,
    built: false,
    points: null,
    readout: null,
  };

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

  function oceanAt(lat, lon) {
    const mask = state.mask;
    if (!mask) return true;
    let u = ((lon / (Math.PI * 2) + 1) % 1) * state.mw;
    let v = (0.5 - lat / Math.PI) * state.mh;
    const x = Math.max(0, Math.min(state.mw - 1, u | 0));
    const y = Math.max(0, Math.min(state.mh - 1, v | 0));
    return mask[y * state.mw + x] === 1;
  }

  function loadMask() {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = state.mw;
      c.height = state.mh;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, state.mw, state.mh);
      const px = g.getImageData(0, 0, state.mw, state.mh).data;
      const mask = new Uint8Array(state.mw * state.mh);
      for (let i = 0; i < mask.length; i++) {
        const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2];
        mask[i] = b > r + 6 && b >= gg && r < 150 ? 1 : 0;
      }
      state.mask = mask;
    };
    img.src = "/bolide/assets/earth-day-BV8Hi_nX.jpg";
  }

  function budget() {
    return QUALITY[state.quality] || QUALITY.lab;
  }

  function ensure(world) {
    if (state.built) return;
    let points = null;
    world.scene.traverse((o) => {
      if (!points && o.isPoints) points = o;
    });
    if (!points) return;
    const N = QUALITY.fine;
    state.pool = {
      lat: new Float32Array(N),
      lon: new Float32Array(N),
      alt: new Float32Array(N),
      bear: new Float32Array(N),
      dist: new Float32Array(N),
      dir: new Float32Array(N),
      amp: new Float32Array(N),
      kind: new Uint8Array(N),
      src: new Uint16Array(N),
      on: new Uint8Array(N),
    };
    state.pos = new Float32Array(N * 3);
    state.col = new Float32Array(N * 3);
    const geo = new points.geometry.constructor();
    geo.setAttribute("position", new points.geometry.attributes.position.constructor(state.pos, 3));
    geo.setAttribute("color", new points.geometry.attributes.position.constructor(state.col, 3));
    const mat = points.material.clone();
    mat.vertexColors = true;
    mat.color && mat.color.set && mat.color.setHex(0xffffff);
    mat.transparent = true;
    mat.opacity = 0.9;
    mat.depthWrite = false;
    mat.size = 220;
    mat.sizeAttenuation = true;
    const cloud = new points.constructor(geo, mat);
    cloud.frustumCulled = false;
    cloud.name = "bolide-field";
    world.earth.add(cloud);
    state.points = cloud;
    state.built = true;
    state.alive = 0;
    seedAir();
  }

  function seedAir() {
    const n = Math.min(2800, budget());
    for (let i = 0; i < n; i++) spawnAmbient(i);
    state.alive = n;
  }

  function spawnAmbient(i) {
    const p = state.pool;
    p.on[i] = 1;
    p.kind[i] = 0;
    p.lat[i] = Math.asin(Math.random() * 2 - 1);
    p.lon[i] = (Math.random() * 2 - 1) * Math.PI;
    p.alt[i] = 1.5 + Math.random() * 11;
    p.amp[i] = 0.35 + Math.random() * 0.4;
    p.bear[i] = 0;
    p.dist[i] = 0;
    p.dir[i] = 1;
    p.src[i] = 65535;
  }

  function freeSlot() {
    const on = state.pool.on;
    for (let i = 0; i < on.length; i++) if (!on[i]) return i;
    return -1;
  }

  function spawnFront(kind, impactIndex) {
    const i = freeSlot();
    if (i < 0) return false;
    const hit = state.impacts[impactIndex];
    const p = state.pool;
    p.on[i] = 1;
    p.kind[i] = kind;
    p.src[i] = impactIndex;
    p.bear[i] = Math.random() * Math.PI * 2;
    p.dist[i] =
      kind === 4
        ? Math.random() * Math.max(6, hit.crater * 2)
        : kind === 2
          ? Math.max(1, hit.sea) * (0.55 + Math.random() * 0.45)
          : Math.max(2, hit.radius) * (0.62 + Math.random() * 0.38);
    p.dir[i] = 1;
    p.amp[i] = kind === 4 ? 0.8 + Math.random() * 0.5 : 0.55 + Math.random() * 0.45;
    p.alt[i] = kind === 2 ? 0.35 + Math.random() * 0.8 : kind === 4 ? 0.6 + Math.random() * 4 : 6 + Math.random() * 22;
    const q = dest(hit.lat, hit.lon, p.bear[i], Math.max(1, p.dist[i]));
    p.lat[i] = q.lat;
    p.lon[i] = q.lon;
    state.alive++;
    return true;
  }

  function ignite(world, frag) {
    ensure(world);
    if (!state.built || !frag.impactPos) return;
    const earth = world.earth;
    const a = -earth.rotation.y;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = frag.impactPos.x;
    const y = frag.impactPos.y;
    const z = frag.impactPos.z;
    const lx = c * x + s * z;
    const ly = y;
    const lz = -s * x + c * z;
    const rr = Math.hypot(lx, ly, lz) || 1;
    const lat = Math.asin(Math.max(-1, Math.min(1, ly / rr)));
    const lon = Math.atan2(-lz, lx);
    const energy = Math.max(0.01, frag.energyMt || 1);
    state.impacts.push({
      lat,
      lon,
      t0: world.simTime || 0,
      energy,
      radius: 4,
      sea: 2,
      crater: Math.max(1, (frag.craterM || frag.diameterM || 300) / 1000),
    });
    const burst = Math.min(900, Math.floor(80 + Math.log10(energy + 1) * 140));
    for (let n = 0; n < burst; n++) spawnFront(n % 5 === 0 ? 4 : 3, state.impacts.length - 1);
  }

  function clear(world) {
    state.impacts = [];
    if (!state.pool) return;
    state.pool.on.fill(0);
    state.alive = 0;
    seedAir();
    paint();
  }

  function wind(lat) {
    const deg = lat * 180 / Math.PI;
    if (Math.abs(deg) < 28) return -0.012;
    if (Math.abs(deg) < 62) return 0.02;
    return -0.008;
  }

  function shockRadius(age, energy) {
    const t = Math.max(0.4, age);
    const ej = energy * 4.184e15;
    const sedov = Math.pow((ej * t * t) / 1.2, 0.2) / 1000;
    return Math.max(sedov, SOUND * t * 0.45);
  }

  function step(dt) {
    const p = state.pool;
    const pace = PACE[state.pace] || PACE.ocean;
    const hits = state.impacts;
    for (const hit of hits) {
      hit.radius = shockRadius(Math.max(0.2, (state.clock || 0) - hit.t0), hit.energy);
      hit.sea = Math.min(20015, TSUNAMI * pace * Math.max(0, (state.clock || 0) - hit.t0));
    }
    const n = p.on.length;
    for (let i = 0; i < n; i++) {
      if (!p.on[i]) continue;
      const kind = p.kind[i];
      if (kind === 0) {
        p.lon[i] += wind(p.lat[i]) * dt * (0.15 + p.amp[i]);
        p.alt[i] = 1.5 + ((p.alt[i] - 1.5 + dt * 0.02) % 11);
        continue;
      }
      const hit = hits[p.src[i]];
      if (!hit) {
        p.on[i] = 0;
        state.alive--;
        continue;
      }
      if (kind === 2) p.dist[i] += TSUNAMI * pace * dt * p.dir[i];
      else if (kind === 4) {
        p.dist[i] += dt * 0.35 * pace * 0.05;
        p.alt[i] += dt * (1.4 + p.amp[i]);
        p.amp[i] *= Math.exp(-dt * 0.35);
      } else {
        const target = hit.radius * (0.72 + (i % 7) * 0.04);
        p.dist[i] += (target - p.dist[i]) * Math.min(1, dt * 0.85);
        p.alt[i] += dt * (kind === 3 ? 0.35 : 0.12) * p.amp[i];
      }
      if (p.dist[i] < 0) {
        p.dist[i] = Math.abs(p.dist[i]);
        p.dir[i] = 1;
        p.amp[i] *= 0.55;
      }
      const q = dest(hit.lat, hit.lon, p.bear[i], Math.max(0, p.dist[i]));
      const sea = oceanAt(q.lat, q.lon);
      if (kind === 2 && !sea) {
        p.dir[i] = -1;
        p.alt[i] = Math.min(8, p.alt[i] + 1.1);
        p.amp[i] *= 0.74;
      } else if (kind === 2 && sea && p.dir[i] < 0) {
        p.alt[i] = Math.max(0.25, p.alt[i] - dt * 0.45);
      }
      if ((kind === 3 || kind === 1) && p.alt[i] > 70) p.amp[i] *= 0.9;
      for (let k = 0; k < hits.length; k++) {
        if (k === p.src[i] || kind === 2) continue;
        if (Math.abs(p.dist[i] - hits[k].radius) < 160) {
          p.alt[i] += dt * 2.4;
          p.amp[i] = Math.min(1.5, p.amp[i] + dt * 0.12);
        }
      }
      p.lat[i] = q.lat;
      p.lon[i] = q.lon;
      const far = p.dist[i] > 2500;
      if (far && p.amp[i] < 0.45 && (i & 3) === 0) p.amp[i] *= 0.985;
      if (p.amp[i] < 0.08 || p.dist[i] > 19000 || p.alt[i] > 140) {
        p.on[i] = 0;
        state.alive--;
      }
    }
    const cap = budget();
    let guard = 0;
    while (state.alive < cap && hits.length && guard < 240) {
      guard++;
      const h = (guard + (state.clock | 0)) % hits.length;
      const roll = guard % 7;
      const kind = roll < 3 ? 2 : roll < 6 ? 1 : 3;
      if (kind === 2 && hits[h].sea < 8) continue;
      if (!spawnFront(kind, h)) break;
    }
  }

  function paint() {
    if (!state.points) return;
    const p = state.pool;
    const pos = state.pos;
    const col = state.col;
    const n = p.on.length;
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      const o = p.on[i] ? i : -1;
      if (o < 0) {
        pos[i * 3 + 1] = -R * 4;
        continue;
      }
      drawn++;
      const xyz = ll(p.lat[i], p.lon[i], p.alt[i]);
      pos[i * 3] = xyz[0];
      pos[i * 3 + 1] = xyz[1];
      pos[i * 3 + 2] = xyz[2];
      const a = p.amp[i];
      const k = p.kind[i];
      let r, g, b;
      if (k === 2) {
        r = 0.55; g = 0.82; b = 1;
      } else if (k === 4) {
        r = 1; g = 0.42 + a * 0.2; b = 0.12;
      } else if (k === 3) {
        r = 0.72; g = 0.58; b = 0.42;
      } else if (k === 0) {
        r = 0.75; g = 0.8; b = 0.88;
      } else {
        r = 1; g = 0.82; b = 0.55;
      }
      col[i * 3] = r * a;
      col[i * 3 + 1] = g * a;
      col[i * 3 + 2] = b * a;
    }
    const attr = state.points.geometry.attributes;
    attr.position.needsUpdate = true;
    attr.color.needsUpdate = true;
    state.points.geometry.setDrawRange(0, n);
    if (state.readout && state.impacts.length) {
      const h = state.impacts[state.impacts.length - 1];
      state.readout.textContent =
        "shock " + Math.round(h.radius) + " km · sea " + Math.round(h.sea) + " km · parcels " + drawn;
    } else if (state.readout) {
      state.readout.textContent = "standing air · sea level 14.7 psi";
    }
  }

  function tick(world, frameDt) {
    ensure(world);
    if (!state.built) return;
    const running = world.phase === "running";
    const dt = Math.min(1.5, Math.max(0, frameDt) * (running ? world.runSpeed || 1 : 0.2));
    if (running) state.clock = world.simTime || 0;
    else state.clock = (state.clock || 0) + dt;
    if (dt > 0) step(running ? frameDt * (world.runSpeed || 1) : frameDt * 0.2);
    paint();
  }

  function ui() {
    if (document.getElementById("bolide-field")) return;
    const bar = document.createElement("div");
    bar.id = "bolide-field";
    bar.style.cssText =
      "position:fixed;z-index:40;left:12px;top:108px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:280px;padding:8px;border-radius:10px;background:rgba(12,14,18,.78);border:1px solid rgba(255,255,255,.08);color:#e7e1d6;font:12px/1.3 'IBM Plex Sans',system-ui,sans-serif;pointer-events:auto";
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
      btn("Coarse", () => (state.quality = "coarse"), "q"),
      btn("Lab 30", () => (state.quality = "lab"), "q"),
      btn("Fine", () => (state.quality = "fine"), "q"),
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
    note.textContent = "Parcels crowd the shock and the water. They thin as the wave dies.";
    const read = document.createElement("div");
    read.style.cssText = "flex-basis:100%;color:#d7deE6;font-variant-numeric:tabular-nums";
    read.textContent = "standing air · sea level 14.7 psi";
    state.readout = read;
    bar.appendChild(note);
    bar.appendChild(read);
    document.body.appendChild(bar);
  }

  window.BolideField = { tick, ignite, clear, state };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { loadMask(); ui(); });
  else { loadMask(); ui(); }
})();

// Simulated air traffic over Melbourne (scenery only; no collisions). Live flight feeds (ADSB.lol, OpenSky) send no CORS
// headers, so a browser game can't fetch them: these are scripted flights on the real approach and departure paths
// of Melbourne Airport (YMML, runways 09/27 and 16/34), plus high overflights with contrails, and light planes
// circling Essendon (YMEN), Moorabbin (YMMB) and the bay. Models: models/aircraft/{jet,light}.json (tools/make_aircraft.py).
// One model per aircraft slot (a handful), nothing allocated per frame. ?noplanes turns it off; __city.planes.debug() lists them.
// The routes never enter the CBD box below 400 m (see CBD_BOX / clampCbd).
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---- the Melbourne world frame (same constants as tools/melbourne/osm.mjs, which is node-only) ----
const LAT0 = -37.815488, LON0 = 144.966545, BEARING = (-19.18 * Math.PI) / 180;
const A_ = 6378137.0, E2 = 6.69437999014e-3, PHI0 = (LAT0 * Math.PI) / 180, S0 = Math.sin(PHI0);
const KX = (Math.PI / 180) * (A_ / Math.sqrt(1 - E2 * S0 * S0)) * Math.cos(PHI0);
const KY = (Math.PI / 180) * ((A_ * (1 - E2)) / Math.pow(1 - E2 * S0 * S0, 1.5));
const BC = Math.cos(BEARING), BS = Math.sin(BEARING);
const toWorld = (lon, lat) => { const e = (lon - LON0) * KX, n = (lat - LAT0) * KY; return [e * BC - n * BS, -(e * BS + n * BC)]; };
/** World unit vector for a true heading (degrees) */
const dirOf = (deg) => { const h = (deg * Math.PI) / 180, e = Math.sin(h), n = Math.cos(h); return [e * BC - n * BS, -(e * BS + n * BC)]; };

const CBD_BOX = 2200; // |x|,|z| below this: nothing under 400 m
const CBD_MIN_Y = 400;
const clampCbd = (x, z, y) => (Math.abs(x) < CBD_BOX && Math.abs(z) < CBD_BOX && y < CBD_MIN_Y ? CBD_MIN_Y : y);

// Real-ish thresholds (lon, lat). Airliners land on the runway named, flying in along its extended centreline.
const ML = { r27: [144.8745, -37.6720], r34: [144.8465, -37.6870], r16: [144.8395, -37.6600], r09: [144.8120, -37.6725] };
const YMEN = [144.9063, -37.7281], YMMB = [145.1022, -37.9758], BAY = [144.915, -37.905];

const TAN3 = Math.tan((3 * Math.PI) / 180);
function line(pts, speed, kind, name, extra) { return { name, kind, speed, pts, ...extra }; }
function approach(name, thr, hdg, startAlt) {
  const [tx, tz] = toWorld(thr[0], thr[1]), [dx, dz] = dirOf(hdg), L = (startAlt - 12) / TAN3;
  return line([[tx - dx * L, startAlt, tz - dz * L], [tx, 12, tz], [tx + dx * 900, 3, tz + dz * 900]], 72, 'jet', name);
}
function departure(name, thr, hdg, ceiling, deg) {
  const [tx, tz] = toWorld(thr[0], thr[1]), [dx, dz] = dirOf(hdg), L = ceiling / Math.tan((deg * Math.PI) / 180);
  return line([[tx, 3, tz], [tx + dx * 1800, 40, tz + dz * 1800], [tx + dx * L, ceiling, tz + dz * L]], 105, 'jet', name);
}
function overflight(name, lon, lat, hdg, alt) {
  const [cx, cz] = toWorld(lon, lat), [dx, dz] = dirOf(hdg);
  return line([[cx - dx * 70000, alt, cz - dz * 70000], [cx + dx * 70000, alt, cz + dz * 70000]], 230, 'jet', name, { contrail: true });
}
/** Rounded-rectangle circuit (stadium) round (lon, lat), long side along hdg, `clockwise` or not. */
function circuit(name, c, hdg, halfLen, rad, alt, speed, ccw) {
  const [cx, cz] = toWorld(c[0], c[1]), [dx, dz] = dirOf(hdg), px = -dz, pz = dx, sd = ccw ? -1 : 1, pts = [];
  for (let i = 0; i < 24; i++) {
    const far = i < 12, th = far ? -Math.PI / 2 + (i / 11) * Math.PI : Math.PI / 2 + ((i - 12) / 11) * Math.PI;
    const along = (far ? halfLen : -halfLen) + rad * 0.6 * Math.cos(th), side = rad * Math.sin(th) * sd;
    pts.push([cx + dx * along + px * side, alt, cz + dz * along + pz * side]);
  }
  pts.push(pts[0].slice());
  return line(pts, speed, 'light', name, { loop: true });
}
function bayLoop(name, c, rad, alt, speed) {
  const [cx, cz] = toWorld(c[0], c[1]), pts = [];
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; pts.push([cx + Math.cos(a) * rad * 1.3, alt, cz + Math.sin(a) * rad]); }
  pts.push(pts[0].slice());
  return line(pts, speed, 'light', name, { loop: true });
}

/** The arrival from Sydney and Brisbane: in over the bay, across the CBD at a visible height, then joining the runway 34
 *  approach about 12 km out (the one jet route that passes over the playable city) */
function cityArrival(name) {
  const [ax, az] = toWorld(145.06, -37.93), [cx, cz] = toWorld(144.9631, -37.8136), [tx, tz] = toWorld(ML.r34[0], ML.r34[1]);
  const [dx, dz] = dirOf(340), J = 12000;
  return line([[ax, 3300, az], [cx, 2300, cz], [tx - dx * J, 12 + J * TAN3, tz - dz * J], [tx, 12, tz], [tx + dx * 900, 3, tz + dz * 900]], 80, 'jet', name);
}

function buildRoutes() {
  return {
    city: cityArrival('arrival over the CBD (from the south-east, joining approach 34)'),
    app27: approach('approach 27 (from the east, over the northern suburbs)', ML.r27, 270, 2400),
    app34: approach('approach 34 (from the south-east, over Essendon)', ML.r34, 340, 2000),
    app16: approach('approach 16 (from the north-north-west)', ML.r16, 160, 1800),
    dep09: departure('departure 09 (east, over Broadmeadows)', ML.r09, 90, 3200, 6),
    dep16: departure('departure 16 (south-south-east)', ML.r16, 160, 3200, 6),
    dep27: departure('departure 27 (west)', ML.r27, 270, 3200, 7),
    dep34: departure('departure 34 (north-north-west)', ML.r34, 340, 3200, 6),
    over1: overflight('overflight NW-SE', 144.97, -37.55, 140, 10200),
    over2: overflight('overflight W-E', 144.9, -37.62, 80, 8600),
    over3: overflight('overflight SW-NE', 144.85, -37.75, 35, 11000),
    essendon: circuit('Essendon circuit', YMEN, 170, 1500, 900, 420, 52, false),
    moorabbin: circuit('Moorabbin circuit', YMMB, 130, 1400, 800, 380, 48, true),
    bay: bayLoop('scenic bay loop', BAY, 3200, 480, 55),
  };
}

const LIVERIES = [0xc8282d, 0x1f56b8, 0xee8a1a, 0x2a8a5a];

export async function createPlanes({ scene, lightingSystem = null, lite = false }) {
  const loader = new GLTFLoader();
  const base = new URL('../../models/aircraft/', import.meta.url);
  const [jetG, lightG] = await Promise.all(['jet', 'light'].map((k) => loader.loadAsync(new URL(k + '.json', base).href)));
  const routes = buildRoutes();
  for (const r of Object.values(routes)) { // segment lengths
    r.cum = [0];
    for (let i = 1; i < r.pts.length; i++) r.cum.push(r.cum[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1], r.pts[i][2] - r.pts[i - 1][2]));
    r.len = r.cum[r.cum.length - 1];
  }

  const rng = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(4271);
  const pick = (table) => { let t = 0; for (const k in table) t += table[k]; let r = rng() * t; for (const k in table) { r -= table[k]; if (r <= 0) return k; } return Object.keys(table)[0]; };
  const AIRLINER = { city: 2.4, app27: 2.2, app34: 1.6, app16: 0.8, dep09: 1.2, dep16: 1.2, dep27: 0.6, dep34: 0.6, over1: 0.7, over2: 0.7, over3: 0.7 };
  const OVER = { over1: 1, over2: 1, over3: 1, app27: 0.8, dep09: 0.8 };
  const LIGHT_A = { essendon: 1 }, LIGHT_B = { moorabbin: 1, bay: 0.8 };
  const slotDefs = lite ? [{ t: AIRLINER, kind: 'jet' }, { t: AIRLINER, kind: 'jet' }, { t: { essendon: 1, bay: 0.5 }, kind: 'light' }]
    : [{ t: AIRLINER, kind: 'jet' }, { t: AIRLINER, kind: 'jet' }, { t: OVER, kind: 'jet' }, { t: LIGHT_A, kind: 'light' }, { t: LIGHT_B, kind: 'light' }];

  // ---- shared bits ----
  const lampGeo = new THREE.SphereGeometry(0.5, 6, 4);
  const lampMat = (c) => { const m = new THREE.MeshBasicMaterial({ color: c, fog: false, toneMapped: false }); return m; };
  const mats = { red: lampMat(0xff2418), green: lampMat(0x20ff50), white: lampMat(0xffffff) };

  function makeModel(kind, liveryIdx) {
    const src = kind === 'jet' ? jetG.scene : lightG.scene, root = src.clone(true), s = kind === 'jet' ? 0.42 : 0.275;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
      o.material = o.material.clone();
      if (kind === 'jet' && o.material.name === 'Body') { // white hull, coloured tail fin
        const g = o.geometry.clone(), p = g.attributes.position, c = new Float32Array(p.count * 3), col = new THREE.Color(LIVERIES[liveryIdx % LIVERIES.length]);
        for (let i = 0; i < p.count; i++) {
          const tail = p.getZ(i) < -30 && p.getY(i) > 9.5;
          c[i * 3] = tail ? col.r : 1; c[i * 3 + 1] = tail ? col.g : 1; c[i * 3 + 2] = tail ? col.b : 1;
        }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        o.geometry = g; o.material.vertexColors = true;
      }
    });
    const inner = new THREE.Group(); inner.add(root); inner.scale.setScalar(s);
    return inner;
  }

  const N_TRAIL = 22;
  function makeTrail() { // two crossed ribbons (flat + upright) with the alpha fading out along their length
    const verts = N_TRAIL * 2 * 2, pos = new Float32Array(verts * 3), col = new Float32Array(verts * 4), idx = [];
    for (let r = 0; r < 2; r++) for (let i = 0; i < N_TRAIL - 1; i++) { const a = r * N_TRAIL * 2 + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    for (let v = 0; v < verts; v++) { const i = (v >> 1) % N_TRAIL, a = Math.pow(1 - i / (N_TRAIL - 1), 1.6) * 0.55; col[v * 4] = col[v * 4 + 1] = col[v * 4 + 2] = 1; col[v * 4 + 3] = a; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'contrail';
    return { mesh, pts: new Float32Array(N_TRAIL * 3), fill: 0, lx: 0, ly: 0, lz: 0 };
  }

  const slots = slotDefs.map((d, i) => {
    const group = new THREE.Group(); group.rotation.order = 'YXZ'; group.visible = false; group.name = 'aircraft-' + i;
    const model = makeModel(d.kind, i); group.add(model);
    const half = d.kind === 'jet' ? 17 : 5.5, hy = d.kind === 'jet' ? 1.5 : 3, hz = d.kind === 'jet' ? -6 : 0.3, ty = d.kind === 'jet' ? 11 : 3.3, tz = d.kind === 'jet' ? -19.5 : -4.2;
    const lamps = [[-half, hy, hz, mats.red, 0], [half, hy, hz, mats.green, 0], [0, ty, tz, mats.white, 1], [0, 0.3, 0, mats.white, 2]].map(([x, y, z, m, type]) => {
      const l = new THREE.Mesh(lampGeo, m); l.position.set(x, y, z); l.frustumCulled = false; l.visible = false; l.userData.type = type; group.add(l); return l;
    });
    scene.add(group);
    const trail = d.kind === 'jet' ? makeTrail() : null; if (trail) scene.add(trail.mesh);
    return { id: i, def: d, group, lamps, trail, route: null, name: '', s: 0, seg: 0, speed: 0, wait: i * 2, active: false, phase: rng() * 5, yaw: 0, roll: 0, x: 0, y: 0, z: 0, hdg: 0, pitch: 0 };
  });

  function assign(sl, routeKey, frac) {
    const r = routes[routeKey]; if (!r) return false;
    sl.route = r; sl.key = routeKey; sl.speed = r.speed * (0.92 + rng() * 0.16);
    sl.s = (frac ?? (r.loop ? rng() : 0.3 + rng() * 0.65)) * r.len; sl.seg = 0; sl.active = true; sl.roll = 0; sl.yaw = NaN;
    sl.group.visible = true;
    if (sl.trail) { sl.trail.fill = 0; sl.trail.mesh.visible = !!r.contrail; }
    place(sl, 0, true);
    return true;
  }

  const _e = new THREE.Euler();
  function place(sl, dt, snap) {
    const r = sl.route, P = r.pts, C = r.cum;
    sl.s += sl.speed * dt;
    if (sl.s >= r.len) { if (r.loop) sl.s -= r.len; else { retire(sl); return; } }
    if (sl.seg >= P.length - 1 || C[sl.seg] > sl.s) sl.seg = 0;
    while (sl.seg < P.length - 2 && C[sl.seg + 1] < sl.s) sl.seg++;
    const a = P[sl.seg], b = P[sl.seg + 1], u = (sl.s - C[sl.seg]) / Math.max(1e-6, C[sl.seg + 1] - C[sl.seg]);
    sl.x = a[0] + (b[0] - a[0]) * u; sl.z = a[2] + (b[2] - a[2]) * u;
    const dx = b[0] - a[0], dz = b[2] - a[2], horiz = Math.hypot(dx, dz) || 1;
    sl.y = clampCbd(sl.x, sl.z, a[1] + (b[1] - a[1]) * u);
    const hdg = Math.atan2(dx, dz); // the model's nose is +z
    let dyaw = 0;
    if (Number.isNaN(sl.yaw)) sl.yaw = hdg; else { dyaw = ((hdg - sl.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; sl.yaw += dyaw * Math.min(1, dt * 1.6); }
    const bank = dt > 0 ? Math.max(-0.45, Math.min(0.45, (dyaw * 1.6) * sl.speed * 0.02)) : 0;
    sl.roll += (bank - sl.roll) * Math.min(1, dt * 1.5);
    sl.pitch = Math.atan2(b[1] - a[1], horiz) * 0.9;
    sl.hdg = sl.yaw;
    sl.group.position.set(sl.x, sl.y, sl.z);
    _e.set(-sl.pitch, sl.yaw, -sl.roll, 'YXZ'); sl.group.rotation.copy(_e);
    const T = sl.trail;
    if (T && r.contrail) {
      if (T.fill === 0) { for (let i = 0; i < N_TRAIL; i++) { T.pts[i * 3] = sl.x; T.pts[i * 3 + 1] = sl.y; T.pts[i * 3 + 2] = sl.z; } T.fill = 1; T.lx = sl.x; T.lz = sl.z; }
      else if (Math.hypot(sl.x - T.lx, sl.z - T.lz) > 350) { T.pts.copyWithin(3, 0, (N_TRAIL - 1) * 3); T.lx = sl.x; T.lz = sl.z; }
      T.pts[0] = sl.x; T.pts[1] = sl.y; T.pts[2] = sl.z;
      const pp = T.mesh.geometry.attributes.position.array, sx = Math.cos(sl.yaw), sz = -Math.sin(sl.yaw); // horizontal side vector
      for (let i = 0; i < N_TRAIL; i++) {
        const w = 6 + (i / (N_TRAIL - 1)) * 70, x = T.pts[i * 3], y = T.pts[i * 3 + 1], z = T.pts[i * 3 + 2];
        let o = i * 6; // flat ribbon
        pp[o] = x - sx * w; pp[o + 1] = y; pp[o + 2] = z - sz * w; pp[o + 3] = x + sx * w; pp[o + 4] = y; pp[o + 5] = z + sz * w;
        o = (N_TRAIL + i) * 6; // upright ribbon
        pp[o] = x; pp[o + 1] = y - w; pp[o + 2] = z; pp[o + 3] = x; pp[o + 4] = y + w; pp[o + 5] = z;
      }
      T.mesh.geometry.attributes.position.needsUpdate = true;
    }
  }
  function retire(sl) { sl.active = false; sl.group.visible = false; if (sl.trail) sl.trail.mesh.visible = false; sl.wait = 6 + rng() * 25; }

  slots.forEach((sl) => assign(sl, pick(sl.def.t)));

  let t = 0;
  function update(dt, camPos) {
    if (dt > 0.5) dt = 0.5;
    t += dt;
    const night = lightingSystem?.uNightFactor?.value ?? 0, lampsOn = night > 0.25;
    for (const sl of slots) {
      if (!sl.active) { sl.wait -= dt; if (sl.wait <= 0) assign(sl, pick(sl.def.t), sl.def.kind === 'light' ? undefined : 0); continue; }
      place(sl, dt, false);
      if (!sl.active) continue;
      // nav lights / strobe (night only), grown with distance so they show from far away
      const d = camPos ? Math.hypot(camPos.x - sl.x, camPos.y - sl.y, camPos.z - sl.z) : 500, k = Math.max(1, d * 0.0035);
      const flash = (t + sl.phase) % 1.3 < 0.1 || ((t + sl.phase) % 1.3 > 0.25 && (t + sl.phase) % 1.3 < 0.33);
      for (const l of sl.lamps) {
        const ty = l.userData.type;
        l.visible = lampsOn && (ty === 0 ? true : ty === 1 ? flash : ((t * 0.83 + sl.phase) % 1.1 < 0.08));
        if (l.visible) l.scale.setScalar(k * (ty ? 1.6 : 1));
      }
    }
  }

  const debug = () => slots.map((s) => ({ id: s.id, type: s.def.kind, route: s.active ? s.route.name : null, key: s.key, active: s.active, x: Math.round(s.x), y: Math.round(s.y), z: Math.round(s.z), altitude: Math.round(s.y), speed: Math.round(s.speed), heading: +s.hdg.toFixed(3), contrail: !!(s.route && s.route.contrail) }));
  return { update, debug, slots, routes, assign: (i, key, frac) => assign(slots[i], key, frac), toWorld, CBD_BOX, CBD_MIN_Y };
}

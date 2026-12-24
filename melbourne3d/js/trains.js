import * as THREE from 'three/webgpu';
import { terrainHeight, drapeGeometry } from './terrain.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Q } from './quality.js';
import { TRAIN_ROUTES } from './train-data.js';
import { sharedAudioContext } from './audio-context.js';
import { RAIL_LOW, inYard, railLift } from './rail-yard-area.js';
import { createRailYards } from './rail-yards.js';

// Melbourne's metro trains (the sibling of js/trams.js).
// - Routes: js/train-data.js, built by tools/melbourne/build-train-lines.mjs from the OpenStreetMap route=train relations
//   (c) OpenStreetMap contributors, ODbL: each direction of a suburban line (Cross City / Werribee / Williamstown /
//   Sandringham, Craigieburn, Upfield, Frankston, Glen Waverley, Lilydale, Belgrave, Alamein, Mernda, Flemington...) as far
//   as the game's OSM tiles reach, with its platforms (stops) and level crossings.
// - Trains are 6 cars (cab, 4 middles, cab: models/custom/train_cab.json and train_mid.json, from tools/make_trains.py),
//   each car placed on the track by its two bogie positions so it follows curves, and the rail's height: the ground, or
//   the rail bridges' decks and embankments (js/rail-overpasses.js railBedHeight). Stripes (blue from the model, plus red and
//   yellow added here) in a generic metro livery, no real logos.
// - Running: cruise 80 km/h, stop ~30 s at platforms, brake for a train, car, person or the player on the track ahead.
//   How many run follows the game's time of day (PRESET_HOUR, as trams) as a plausible headway (peak 8 min, day 15, evening 20,
//   none 11 pm - 5 am), capped by quality (low 4, medium 8, high 12) and distance-culled. A train enters at a route's start
//   and leaves where the OSM data ends (cars past an end are hidden, as in a tunnel portal).
// - Solid: footprints() per car (like trams, for the player's vehicles, people and traffic); at level crossings the traffic
//   waits while a train approaches (crossingBoxes()); a horn sounds before each crossing and a rumble (procedural Web Audio,
//   no samples) is panned by direction and fades with distance. ?notrains turns it all off.

const GAUGE = 1.435, RAIL_W = 0.08;
const CAR_L = 23, CAR_SPACE = 23.4, BOGIE = 8.7, N_CARS = 6, TRAIN_L = CAR_SPACE * N_CARS;
const CRUISE = 22, ACCEL = 0.9, BRAKE = 1.0;
const DWELL = 30;
const HALF_L = 11.5, HALF_W = 1.5;
const LOOK = 70, CLEAR = 2.2;
const RETARGET = 5, SPAWN_GAP = 4;
const RAIL_LIFT = RAIL_LOW; // the rail head over the ground (in the city's yards it stands higher, on a ballast bed: Route.lift)
const PRESET_HOUR = { golden: 17, midday: 12, twilight: 19, midnight: 23 };

class Route {
  constructor(r, i) {
    this.i = i; this.name = r.name; this.line = r.line; this.from = r.from; this.to = r.to;
    this.pts = [];
    for (let k = 0; k < r.pts.length; k += 2) this.pts.push(new THREE.Vector2(r.pts[k], r.pts[k + 1]));
    this.cum = [0];
    for (let k = 1; k < this.pts.length; k++) this.cum.push(this.cum[k - 1] + this.pts[k].distanceTo(this.pts[k - 1]));
    this.length = this.cum[this.cum.length - 1];
    // a train stops with its middle at the platform: its front is TRAIN_L / 2 on
    this.stops = r.stops.map(([name, s]) => ({ name, s, front: s + TRAIN_L / 2 })).filter((q) => q.front < this.length - 10);
    this.cross = r.cross.map(([s, x, z]) => ({ s, x, z }));
    this.count = 0; this.target = 0; this.hw = 0;
    this.T = this.length / 14 + this.stops.length * (DWELL + 25);
  }
  /** The rail's height every 2 m: the bridges' decks and embankments where there are some, bridged across the gaps between
   *  them (a viaduct runs on between the streets it crosses), else the ground; never steeper than 1 in 5 */
  buildProfile(bed, ground) {
    const n = Math.floor(this.length / 2) + 2, y = new Float32Array(n), has = new Uint8Array(n);
    const q = new THREE.Vector2();
    // how high the rails stand over the ground every 2 m: railLift in a yard (down to the street
    // where one crosses it), RAIL_LOW outside, eased over ~12 m
    const raw = new Float32Array(n).fill(RAIL_LOW);
    this.level = new Uint8Array(n); // (in a yard: rail-yards.js draws the track there, crossings included)
    for (let i = 0; i < n; i++) { this.sample(i * 2, q); if (inYard(q.x, q.y)) { this.level[i] = 1; raw[i] = railLift(q.x, q.y); } }
    this.lift = raw.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += raw[Math.max(0, Math.min(n - 1, i + k))]; return Math.max(raw[i] > RAIL_LOW ? raw[i] - 0.04 : 0, s / 7); });
    for (let i = 0; i < n; i++) {
      this.sample(i * 2, q);
      const b = bed(q.x, q.y);
      has[i] = b !== null ? 1 : 0;
      y[i] = b !== null ? b + 0.16 : ground(q.x, q.y) + this.lift[i];
    }
    for (let i = 0; i < n; i++) { // gaps between two bed stretches: straight across when the bed is well over the ground
      if (has[i]) continue;
      let j = i; while (j < n && !has[j]) j++;
      if (i > 0 && j < n && j - i < 220) {
        const y0 = y[i - 1], y1 = y[j], g0 = y[i], g1 = y[j - 1];
        if (y0 - g0 > 1.5 && y1 - g1 > 1.5) for (let k = i; k < j; k++) y[k] = y0 + ((y1 - y0) * (k - i + 1)) / (j - i + 1);
      }
      i = j;
    }
    for (let pass = 0; pass < 2; pass++) { // (a ramp no steeper than 1 in 5: the lower side is lifted)
      for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] - 0.4);
      for (let i = n - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - 0.4);
    }
    this.prof = y;
  }
  yAt(s) {
    const f = Math.max(0, Math.min(this.prof.length - 1.001, s / 2)), i = Math.floor(f);
    return this.prof[i] + (this.prof[i + 1] - this.prof[i]) * (f - i);
  }
  sample(s, out) {
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const t = (s - this.cum[lo]) / Math.max(1e-6, this.cum[hi] - this.cum[lo]);
    return out.copy(this.pts[lo]).lerp(this.pts[hi], t);
  }
}

function buildTracks(group, routes, bed) {
  const rails = [], ballast = [], eRails = [], eBallast = [];
  for (const r of routes) {
    const P = r.pts;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1];
      const mx = (a.x + b.x) / 2, mz = (a.y + b.y) / 2;
      if (bed(mx, mz) !== null) continue; // (the bridge draws its own)
      const li = Math.min(r.lift.length - 1, Math.round((r.cum[i] + r.cum[i + 1]) / 4));
      if (r.lift[li] > RAIL_LOW + 0.004 || r.level[li]) continue; // (in the yards: js/rail-yards.js)
      const ym = r.yAt(r.cum[i]) - RAIL_LIFT;
      const elevated = ym - terrainHeight(mx, mz) > 1.2; // a viaduct between two bridges: drawn at the rail's own height
      const dx = b.x - a.x, dz = b.y - a.y, L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const nx = -dz / L, nz = dx / L;
      const ya = r.yAt(r.cum[i]) - RAIL_LIFT + 0.03, yb = r.yAt(r.cum[i + 1]) - RAIL_LIFT + 0.03;
      const strip = (o0, o1, lift, out) => out.push(a.x + nx * o0, ya + lift, a.y + nz * o0, b.x + nx * o1, yb + lift, b.y + nz * o1, b.x + nx * o0, yb + lift, b.y + nz * o0,
        a.x + nx * o0, ya + lift, a.y + nz * o0, a.x + nx * o1, ya + lift, a.y + nz * o1, b.x + nx * o1, yb + lift, b.y + nz * o1);
      if (elevated) { strip(-1.9, 1.9, 0, eBallast); for (const sd of [-GAUGE / 2, GAUGE / 2]) strip(sd - RAIL_W / 2, sd + RAIL_W / 2, 0.1, eRails); continue; }
      strip(-1.9, 1.9, 0, ballast);
      for (const sd of [-GAUGE / 2, GAUGE / 2]) strip(sd - RAIL_W / 2, sd + RAIL_W / 2, 0, rails);
    }
  }
  // (the grounded strips are flat at y = 0 and draped on the terrain; the elevated ones keep the height they were given)
  for (const arr of [ballast, rails]) for (let i = 1; i < arr.length; i += 3) arr[i] = 0;
  const mk = (arr, color, lift, metal, name, drape = true) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    if (drape) drapeGeometry(g, { maxEdge: 6, lift });
    const m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color, metalness: metal, roughness: metal ? 0.32 : 0.95 }));
    m.receiveShadow = true; m.name = name;
    group.add(m);
  };
  mk(ballast, 0x5d5a55, 0.05, 0, 'TrainBallast');
  mk(rails, 0x8d9094, 0.12, 0.85, 'TrainRails');
  if (eBallast.length) { mk(eBallast, 0x5d5a55, 0, 0, 'TrainViaductBallast', false); mk(eRails, 0x8d9094, 0, 0.85, 'TrainViaductRails', false); }
  return { rails: (rails.length + eRails.length) / 18 };
}

async function loadParts(name) {
  const gltf = await new GLTFLoader().loadAsync(new URL(`../../models/custom/${name}.json`, import.meta.url).href);
  gltf.scene.updateMatrixWorld(true);
  const byMat = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const key = o.material.name || o.material.uuid;
    if (!byMat.has(key)) byMat.set(key, { material: o.material, geos: [] });
    byMat.get(key).geos.push(g.index ? g.toNonIndexed() : g);
  });
  const parts = [...byMat.values()].map(({ material, geos }) => ({ material, geometry: mergeGeometries(geos, false) }));
  // the red and yellow stripes under and over the model's blue one (generic metro livery)
  const stripe = (color, y, h, z0, z1) => {
    const g = new THREE.BoxGeometry(3.07, h, z1 - z0).toNonIndexed();
    g.translate(0, y, (z0 + z1) / 2);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    return { material: new THREE.MeshStandardNodeMaterial({ color, roughness: 0.45 }), geometry: g };
  };
  const z0 = name === 'train_cab' ? -10.9 : -11.4;
  parts.push(stripe(0xd62d2d, 1.14, 0.1, z0, 11.4), stripe(0xf2c230, 1.7, 0.1, z0, 11.4));
  return parts;
}

export async function createTrainSystem(scene, { railBedHeight = null, colliders = [], blocked = undefined } = {}) {
  const group = new THREE.Group();
  group.name = 'Trains';
  scene.add(group);
  const bed = railBedHeight || (() => null);
  const routes = TRAIN_ROUTES.map((r, i) => new Route(r, i)).filter((r) => r.length > 500);
  for (const r of routes) r.buildProfile(bed, terrainHeight);
  const tracks = buildTracks(group, routes, bed);
  const yards = createRailYards({ scene, routes, bed, colliders, blocked });
  let cabParts = [], midParts = [];
  try { [cabParts, midParts] = await Promise.all([loadParts('train_cab'), loadParts('train_mid')]); } catch (e) { console.warn('[trains] model failed to load', e); }
  const maxTrains = { low: 4, medium: 8, high: 12 }[Q.cars >= 200 ? 'high' : Q.cars >= 130 ? 'medium' : 'low'];

  const trains = [];
  for (let k = 0; k < maxTrains; k++) trains.push({ route: null, active: false, s: 0, v: 0, dwell: 0, stop: 0, ahead: Infinity, check: 0, cars: Array.from({ length: N_CARS }, () => ({ m: null, x: 0, z: 0, yaw: 0, on: false })), stuck: 0, hornAt: -1 });
  const mkMesh = (parts, count, name) => parts.map(({ material, geometry }) => {
    const m = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    m.count = count; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = name;
    group.add(m);
    return m;
  });
  const cabMeshes = mkMesh(cabParts, maxTrains * 2, 'TrainCabs');
  const midMeshes = mkMesh(midParts, maxTrains * 4, 'TrainCars');
  { // the trains stabled on the yards' sidings: the same models, standing still
    const e = new THREE.Euler(), qt = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4();
    for (const [cab, parts] of [[true, cabParts], [false, midParts]]) {
      const cars = yards.stabled.filter((c) => c.cab === cab);
      if (!cars.length) continue;
      for (const m of mkMesh(parts, cars.length, 'StabledTrains')) {
        cars.forEach((c, i) => m.setMatrixAt(i, m4.compose(p.set(c.x, c.y, c.z), qt.setFromEuler(e.set(c.pitch, c.yaw, 0, 'YXZ')), one)));
        m.computeBoundingSphere(); m.frustumCulled = true;
      }
    }
  }

  let camX = 0, camZ = 0;
  const clockHour = () => {
    const preset = typeof window !== 'undefined' ? window.__city?.lighting?.activePresetId : null;
    if (clockOverride !== null) return clockOverride;
    return PRESET_HOUR[preset] ?? +new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
  };
  let clockOverride = null;
  const headway = (h) => (h >= 23 || h < 5 ? 0 : (h >= 7 && h < 9) || (h >= 16 && h < 19) ? 8 : h < 19 ? 15 : 20);
  const stopIndex = (t) => { const st = t.route.stops; let i = 0; while (i < st.length && st[i].front <= t.s + 0.5) i++; return i; };
  const routeDist = (r) => { let d = 1e18; for (let i = 0; i < r.pts.length; i += 8) d = Math.min(d, (r.pts[i].x - camX) ** 2 + (r.pts[i].y - camZ) ** 2); return d; };
  function retarget() {
    const hw = headway(clockHour());
    for (const r of routes) { r.hw = hw; r.count = 0; r.target = 0; }
    for (const t of trains) if (t.active) t.route.count++;
    if (!hw) return;
    let left = maxTrains;
    for (const r of routes.map((q) => ({ q, d: routeDist(q) })).sort((a, b) => a.d - b.d)) {
      if (left <= 0) break;
      const want = Math.min(left, Math.max(1, Math.round(r.q.T / (hw * 60))));
      r.q.target = want; left -= want;
    }
  }
  const nearTrain = (x, z, r, except) => { for (const t of trains) { if (!t.active || t === except) continue; for (const c of t.cars) if (c.on && Math.abs(c.x - x) < r && Math.abs(c.z - z) < r) return true; } return false; };
  function spawn(r, s) {
    const t = trains.find((q) => !q.active);
    if (!t) return null;
    t.active = true; t.route = r; t.s = s; t.v = 0; t.dwell = 0; t.ahead = Infinity; t.stuck = 0; t.hornAt = -1;
    t.stop = stopIndex(t);
    r.count++;
    return t;
  }
  function retire(t) { if (t.route) t.route.count--; t.active = false; t.route = null; for (const c of t.cars) { c.on = false; c.m = null; } }
  const P = new THREE.Vector2(), A = new THREE.Vector2(), B = new THREE.Vector2();
  function place(t) {
    const r = t.route;
    for (let k = 0; k < N_CARS; k++) {
      const c = t.cars[k], sc = t.s - CAR_SPACE * (k + 0.5);
      c.on = sc > BOGIE && sc < r.length - BOGIE;
      if (!c.on) { c.m = null; continue; }
      r.sample(sc + BOGIE, A); r.sample(sc - BOGIE, B);
      const yF = r.yAt(sc + BOGIE), yR = r.yAt(sc - BOGIE);
      const yaw = Math.atan2(A.x - B.x, A.y - B.y);
      const d = Math.hypot(A.x - B.x, A.y - B.y) || 1;
      const flip = k === N_CARS - 1 ? Math.PI : 0; // the rear cab faces backwards
      (c.q || (c.q = new THREE.Quaternion())).setFromEuler(EUL.set(-Math.atan2(yF - yR, d) * (flip ? -1 : 1), yaw + flip, 0, 'YXZ'));
      c.x = (A.x + B.x) / 2; c.z = (A.y + B.y) / 2; c.y = (yF + yR) / 2; c.yaw = yaw;
      (c.m || (c.m = new THREE.Matrix4())).compose(POS.set(c.x, c.y, c.z), c.q, ONE);
    }
  }
  const EUL = new THREE.Euler(), POS = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
  function compact(cam) {
    const cx = cam ? cam.x : 0, cz = cam ? cam.z : 0, rr = cam ? Math.min(1500, Q.viewDist) : Infinity;
    let anyCab = false, anyMid = false;
    trains.forEach((t, ti) => {
      t.cars.forEach((c, k) => {
        const near = c.m && (c.x - cx) ** 2 + (c.z - cz) ** 2 < rr * rr;
        const cab = k === 0 || k === N_CARS - 1;
        const slot = cab ? ti * 2 + (k ? 1 : 0) : ti * 4 + (k - 1);
        for (const m of cab ? cabMeshes : midMeshes) m.setMatrixAt(slot, near ? c.m : HIDE);
        if (near) { if (cab) anyCab = true; else anyMid = true; }
      });
    });
    for (const m of cabMeshes) { m.instanceMatrix.needsUpdate = true; if (cam) m.visible = anyCab; }
    for (const m of midMeshes) { m.instanceMatrix.needsUpdate = true; if (cam) m.visible = anyMid; }
  }
  /** Fill every route's target at once, trains spread along their route and clear of each other */
  function fill() {
    for (const t of trains) if (t.active) retire(t);
    retarget();
    for (const r of routes) {
      for (let k = 0; k < r.target; k++) {
        for (let tries = 0; tries < 12; tries++) {
          const s = TRAIN_L + 60 + Math.random() * Math.max(10, r.length - TRAIN_L - 200);
          const t = spawn(r, s);
          if (!t) break;
          place(t);
          if (nearTrain(t.cars[0].x, t.cars[0].z, 220, t) || nearTrain(t.cars[3].x, t.cars[3].z, 220, t)) { retire(t); continue; }
          break;
        }
      }
    }
    trains.forEach((t) => t.active && place(t));
  }
  fill();
  compact(null);
  let nextRetarget = RETARGET, nextSpawn = 0;

  // Anything on the track in the next LOOK m ahead of the front? -> distance, or Infinity
  function blockedAhead(t, obs) {
    const r = t.route;
    const fx = Math.sin(t.cars[0].yaw), fz = Math.cos(t.cars[0].yaw);
    for (let d = 8; d <= LOOK; d += 6) {
      r.sample(t.s + d, P);
      for (const o of trains) {
        if (!o.active || o === t) continue;
        for (const c of o.cars) {
          if (!c.on || Math.abs(c.x - P.x) > 14 || Math.abs(c.z - P.y) > 14) continue;
          const dx = P.x - c.x, dz = P.y - c.z, a = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw), sd = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
          if (Math.abs(a) < HALF_L + 1 && Math.abs(sd) < HALF_W + 0.7) return d;
        }
      }
      if (!obs || r.yAt(t.s + d) - terrainHeight(P.x, P.y) > 3) continue; // (up on a bridge: what is on the street below isn't in its way)
      const test = (x, z) => (x - P.x) ** 2 + (z - P.y) ** 2 < CLEAR * CLEAR;
      for (const q of obs.peds) if (q.placed && !q.dead && Math.abs(q.x - P.x) < 3 && Math.abs(q.z - P.y) < 3 && test(q.x, q.z)) return d;
      for (const c of obs.cars) if ((c.edge || c.parked) && Math.abs(c.x - P.x) < 4 && Math.abs(c.z - P.y) < 4 && test(c.x, c.z)) return d;
      if (obs.player && test(obs.player.x, obs.player.z)) return d;
    }
    void fx; void fz;
    return Infinity;
  }

  // --- sound: a rumble (filtered noise, panned and faded by the nearest car) and a horn before a level crossing ---------
  let au = null;
  function audio() {
    if (au) return au;
    const ctx = sharedAudioContext();
    if (!ctx) return null;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } // brown noise
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    src.connect(lp); lp.connect(gain); if (pan) { gain.connect(pan); pan.connect(ctx.destination); } else gain.connect(ctx.destination);
    src.start();
    au = { ctx, gain, pan, lp };
    return au;
  }
  function horn(a, vol, panv) {
    const { ctx } = a, now = ctx.currentTime;
    const g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(vol, now + 0.05); g.gain.setValueAtTime(vol, now + 0.9); g.gain.linearRampToValueAtTime(0, now + 1.3);
    for (const f of [311, 415]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(now); o.stop(now + 1.4); }
    lp.connect(g); if (p) { p.pan.value = panv; g.connect(p); p.connect(ctx.destination); } else g.connect(ctx.destination);
  }
  let hornCount = 0;
  const camRight = new THREE.Vector3();
  function sound(cam) {
    if (!cam) return;
    const a = audio();
    if (!a) return;
    let best = 1e9, bc = null, bv = 0;
    for (const t of trains) if (t.active) for (const c of t.cars) if (c.on) { const d = Math.hypot(c.x - camX, c.z - camZ); if (d < best) { best = d; bc = c; bv = t.v; } }
    let vol = 0, panv = 0;
    if (bc && best < 260) {
      vol = Math.pow(1 - best / 260, 2) * Math.min(1, bv / 8 + 0.1) * 0.5;
      if (cam.matrixWorld) { camRight.setFromMatrixColumn(cam.matrixWorld, 0); panv = Math.max(-1, Math.min(1, ((bc.x - camX) * camRight.x + (bc.z - camZ) * camRight.z) / Math.max(10, best))); }
    }
    a.gain.gain.setTargetAtTime(vol, a.ctx.currentTime, 0.3);
    if (a.pan) a.pan.pan.setTargetAtTime(panv, a.ctx.currentTime, 0.3);
    a.lp.frequency.setTargetAtTime(160 + Math.min(1, best < 260 ? bv / 22 : 0) * 260, a.ctx.currentTime, 0.3);
  }
  function maybeHorn(t, cam) {
    if (!cam || !au) return;
    for (const c of t.route.cross) {
      if (t.s > c.s - 130 && t.s < c.s - 90 && t.hornAt !== c.s && t.v > 3) {
        t.hornAt = c.s;
        const d = Math.hypot(c.x - camX, c.z - camZ);
        if (d < 450) { hornCount++; horn(au, 0.22 * Math.pow(1 - d / 450, 1.5), 0); }
      }
    }
  }

  function update(dt, obstacles = null, cam = null) {
    if (!cabMeshes.length) return;
    dt = Math.min(dt, 0.1);
    const camPos = cam ? (cam.position || cam) : null;
    if (camPos) { camX = camPos.x; camZ = camPos.z; }
    if ((nextRetarget -= dt) <= 0) {
      nextRetarget = RETARGET;
      retarget();
      for (const t of trains) if (t.active && (t.route.count > t.route.target || t.route.hw === 0) && Math.hypot(t.cars[0].x - camX, t.cars[0].z - camZ) > 500 && Math.hypot(t.cars[5].x - camX, t.cars[5].z - camZ) > 500) retire(t);
    }
    if ((nextSpawn -= dt) <= 0) {
      nextSpawn = SPAWN_GAP;
      for (const r of routes) {
        if (r.count >= r.target) continue;
        const p = r.pts[0];
        if ((p.x - camX) ** 2 + (p.y - camZ) ** 2 < 150 * 150 || nearTrain(p.x, p.y, 260, null)) continue;
        spawn(r, 0);
        break;
      }
    }
    const obs = obstacles ? obstacles() : null;
    for (const t of trains) {
      if (!t.active) continue;
      const r = t.route;
      if (t.dwell > 0) t.dwell -= dt;
      else {
        const stop = r.stops[t.stop];
        const toStop = stop ? stop.front - t.s : Infinity;
        if ((t.check -= dt) <= 0) { t.check = 0.25; t.ahead = blockedAhead(t, obs); }
        const room = Math.max(0, t.ahead - 10);
        const vMax = Math.min(CRUISE, stop ? Math.sqrt(2 * BRAKE * Math.max(0, toStop)) + 0.3 : CRUISE, t.ahead < Infinity ? Math.sqrt(2 * 1.2 * room) : Infinity);
        if (t.v > vMax) t.v = Math.max(vMax, t.v - 2.5 * dt);
        else t.v = Math.min(vMax, t.v + ACCEL * dt);
        t.s += t.v * dt;
        if (stop && toStop < 0.5) { t.s = stop.front; t.v = 0; t.dwell = DWELL; t.stop++; }
        t.stuck = t.v < 0.05 ? t.stuck + dt : 0;
        maybeHorn(t, camPos);
      }
      place(t);
      if (t.s - TRAIN_L > r.length + 5) retire(t);
      else if (t.stuck > 120 && Math.hypot(t.cars[0].x - camX, t.cars[0].z - camZ) > 400) retire(t);
    }
    compact(camPos);
    sound(cam && cam.matrixWorld ? cam : null);
  }

  /** Each car's footprint near (x, z): a solid box like a tram's */
  function footprints(x = 0, z = 0, r = Infinity) {
    const out = [];
    for (const t of trains) {
      if (!t.active) continue;
      for (const c of t.cars) {
        if (!c.on || Math.abs(c.x - x) > r || Math.abs(c.z - z) > r) continue;
        if (c.y - terrainHeight(c.x, c.z) > 3) continue; // up on a bridge: the street runs on under it
        out.push({ key: c, kind: 'tram', x: c.x, z: c.z, yaw: c.yaw, halfL: HALF_L, halfW: HALF_W, speed: t.v, mass: 0 });
      }
    }
    return out;
  }
  /** Boxes over each level crossing a train is about to cross (from 100 m before to 25 m past): the traffic waits for it */
  function crossingBoxes(x = 0, z = 0, r = Infinity) {
    const out = [];
    for (const t of trains) {
      if (!t.active) continue;
      for (const c of t.route.cross) {
        if (Math.abs(c.x - x) > r || Math.abs(c.z - z) > r) continue;
        if (t.s > c.s - 100 && t.s - TRAIN_L < c.s + 12) {
          t.route.sample(c.s + 1, A); t.route.sample(c.s - 1, B);
          out.push({ key: c, kind: 'gate', x: c.x, z: c.z, yaw: Math.atan2(A.x - B.x, A.y - B.y), halfL: 5, halfW: 9, speed: 0, mass: 0 });
        }
      }
    }
    return out;
  }
  function setClock(h) { clockOverride = h === undefined || h === null ? null : h; fill(); compact(null); return clockHour(); }
  function debug() {
    const active = trains.filter((t) => t.active);
    return {
      cap: maxTrains, total: active.length, hour: clockHour(), headway: headway(clockHour()), routes: routes.length, hornCount,
      lines: [...new Set(routes.map((r) => r.line))],
      trains: active.map((t) => {
        const cars = t.cars.filter((c) => c.on);
        let maxGap = 0;
        for (let k = 0; k + 1 < N_CARS; k++) {
          const a = t.cars[k], b = t.cars[k + 1];
          if (!a.on || !b.on) continue;
          const ex = a.x - Math.sin(a.yaw) * HALF_L, ez = a.z - Math.cos(a.yaw) * HALF_L; // a's rear end
          const fx = b.x + Math.sin(b.yaw) * HALF_L, fz = b.z + Math.cos(b.yaw) * HALF_L; // b's front end
          maxGap = Math.max(maxGap, Math.hypot(ex - fx, ez - fz));
        }
        const mid = cars[Math.floor(cars.length / 2)];
        return { route: t.route.name, line: t.route.line, s: t.s, len: t.route.length, v: t.v, dwell: t.dwell, stopped: t.dwell > 0,
          at: t.dwell > 0 ? t.route.stops[t.stop - 1]?.name ?? '' : null, cars: cars.length, maxGap,
          x: mid ? mid.x : null, z: mid ? mid.z : null, elev: t.cars[0].y - terrainHeight(t.cars[0].x, t.cars[0].z), headX: t.cars[0].x, headZ: t.cars[0].z, yaw: t.cars[0].yaw, y: t.cars[0].y };
      }),
      routeStops: routes.map((r) => ({ name: r.name, stops: r.stops.map((q) => ({ name: q.name, s: q.s })) }))
    };
  }
  console.info(`[trains] ${routes.length} routes, up to ${maxTrains} trains (${trains.filter((t) => t.active).length} now), ${tracks.rails} rail pieces`);
  return { group, update, trains, routes, yards, footprints, crossingBoxes, setClock, debug };
}

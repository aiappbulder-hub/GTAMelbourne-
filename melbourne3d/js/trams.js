import * as THREE from 'three/webgpu';
import { terrainHeight, drapeGeometry, terrainBreaks } from './terrain.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './geodata.js';
import { Q } from './quality.js';
import { freewayClearance } from './freeway-footprint.js';
import { groundIndexFor } from './ground-index.js';
import { TRAM_TIMETABLE } from './tram-timetable.js';

// Melbourne's trams (js/melbourne-geodata.js `trams` and `tramTracks`, from OpenStreetMap):
// - the rails of every at-grade track, as pairs of steel strips set into the road, and the overhead wire above them;
// - trams running the real routes (86, 96, 109, 11, 12, 30, 35, 48, 58, 70...), stopping about every 300 m and, at a
//   terminus, turning onto the route's line in the other direction. How many run on each route follows the real Yarra Trams
//   timetable (js/tram-timetable.js, from the Transport Victoria GTFS Schedule, CC BY 4.0; built by
//   tools/melbourne/build-tram-timetable.mjs): the headway for the day and hour (the game's time-of-day preset as the hour, Melbourne's real day),
//   route length / (running time incl. stops) / headway trams per line, spawned and retired at the line ends as it changes,
//   none late at night, stopping at the route's real stops. The tram is the old game's model
//   (models/custom/tram.json, made in Blender by tools/make_models.py), its parts merged by material into one
//   instanced mesh each, so all the trams together cost a handful of draw calls.

const GAUGE = 1.435;
const RAIL_W = 0.075;
const RAIL_Y = 0.022; // (1 cm over the road paint, js/road-paint.js, which is 0.012 up: level with it, the two fought where a line crosses the track)
const WIRE_Y = 5.6;
const CRUISE = 11; // m/s (40 km/h)
const ACCEL = 1.1;
const STOP_EVERY = 300; // (a line with no timetable stops)
const SNAP = 15; // a timetable stop counts as on a line within this far (m)
const RETARGET = 5; // s between recounting how many trams each line should have
const SPAWN_GAP = 3; // s between two trams entering
const DWELL = 7;
// A tram looks down its track: anyone (or any car) within this far of its front, near the rails, and it brakes to a
// stop until they're clear
const FRONT = 6.6; // from a tram's middle to its nose (m): the model is 12.9 m long
const LOOK = 16;
const TRAM_HALF_L = 6.5, TRAM_HALF_W = 1.4;
const CLEAR = 1.9; // half the width it needs (m)

const toPts = (flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return out;
};

function buildTracks(group) {
  const rails = [];
  const wires = [];
  for (const flat of GEO.tramTracks || []) {
    const P = toPts(flat);
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1];
      const d = b.clone().sub(a);
      const L = d.length();
      if (L < 0.05) continue;
      d.divideScalar(L);
      const nx = -d.y, nz = d.x;
      for (const side of [-GAUGE / 2, GAUGE / 2]) {
        const o0 = side - RAIL_W / 2, o1 = side + RAIL_W / 2;
        // cut where the rail crosses the terrain grid's lines, where the ground bends (js/terrain.js terrainBreaks):
        // draped in straight pieces between the bends, the rail stays on the road instead of sagging into a crest
        const ts = terrainBreaks(a.x + nx * side, a.y + nz * side, b.x + nx * side, b.y + nz * side);
        for (let k = 0; k + 1 < ts.length; k++) {
          const p = a.clone().lerp(b, ts[k]), q = a.clone().lerp(b, ts[k + 1]);
          const ax0 = p.x + nx * o0, az0 = p.y + nz * o0, ax1 = p.x + nx * o1, az1 = p.y + nz * o1;
          const bx0 = q.x + nx * o0, bz0 = q.y + nz * o0, bx1 = q.x + nx * o1, bz1 = q.y + nz * o1;
          rails.push(ax0, RAIL_Y, az0, bx1, RAIL_Y, bz1, bx0, RAIL_Y, bz0, ax0, RAIL_Y, az0, ax1, RAIL_Y, az1, bx1, RAIL_Y, bz1);
        }
      }
      // the wire dips under a freeway's deck (js/freeway-footprint.js): 0.3 m under its underside, in pieces of 6 m or
      // less where one is near, instead of running through the slab
      const wy = (x, z) => Math.max(4.6, Math.min(WIRE_Y, freewayClearance(x, z, 1) - 0.3));
      let near = false;
      for (let t = 0; t <= L && !near; t += 4) near = freewayClearance(a.x + d.x * t, a.y + d.y * t, 4) < WIRE_Y + 0.5;
      const n = near ? Math.ceil(L / 6) : 1;
      for (let k = 0; k < n; k++) {
        const x0 = a.x + d.x * (L * k) / n, z0 = a.y + d.y * (L * k) / n, x1 = a.x + d.x * (L * (k + 1)) / n, z1 = a.y + d.y * (L * (k + 1)) / n;
        wires.push(x0, near ? wy(x0, z0) : WIRE_Y, z0, x1, near ? wy(x1, z1) : WIRE_Y, z1);
      }
    }
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(rails, 3));
  railGeo.computeVertexNormals();
  // the strips are wound either way round: make every normal point up
  const n = railGeo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  drapeGeometry(railGeo, { maxEdge: 6, lift: 0.03 }); // along the hills (js/terrain.js), within ~6 mm of the ground
  const railMesh = new THREE.Mesh(railGeo, new THREE.MeshStandardNodeMaterial({ color: 0x8a8c8f, metalness: 0.85, roughness: 0.32 }));
  railMesh.receiveShadow = true;
  railMesh.name = 'TramRails';
  group.add(railMesh);
  const wireGeo = new THREE.BufferGeometry();
  for (let i = 0; i < wires.length; i += 3) wires[i + 1] += terrainHeight(wires[i], wires[i + 2]);
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  const wireMesh = new THREE.LineSegments(wireGeo, new THREE.LineBasicNodeMaterial({ color: 0x1d1f22 }));
  wireMesh.name = 'TramWires';
  group.add(wireMesh);
  return { rails: rails.length / 18, wires: wires.length / 6 };
}

// The rails are draped on the bare terrain, but the city's rendered ground is not always the terrain: OSM's tracks run a
// few metres off the Hoddle Grid's measured street lines (Collins St east of Russell St, La Trobe St), cut kerb corners
// on their curves and cross plazas and medians, where the footpath's paving stands 0.22-0.4 m up and buried them; and a
// big triangle of the adaptively draped road deck can sit a few centimetres over the terrain in a hollow. Once the
// ground is draped (main.js, after the scene's culling has cut it into tiles), every rail vertex is raised to the
// rendered surface under it (js/ground-index.js: the city grid's deck, kerb islands, paving and parks, within 0.8 m of
// the terrain, so not a freeway deck or a roof), so a rail crossing paving lies set into it, as in the Bourke St Mall.
// Returns how many vertices were raised.
function settleRails(scene) {
  const maxHit = groundIndexFor(scene);
  if (!maxHit) return 0;
  const UP = RAIL_Y + 0.03; // the rail's top over the ground it was draped on (drapeGeometry's lift)
  let raised = 0;
  const done = new Set();
  scene.traverse((o) => {
    if (o.name !== 'TramRails' || !o.isMesh || done.has(o.geometry.attributes.position)) return;
    done.add(o.geometry.attributes.position);
    o.updateWorldMatrix(true, false);
    const P = o.geometry.attributes.position, A = P.array, S = P.itemSize, e = o.matrixWorld.elements;
    const dy = e[13]; // (the chunks are in world space, at most translated)
    let changed = false;
    for (let i = 0; i < P.count; i++) {
      const x = A[i * S] + e[12], y = A[i * S + 1] + dy, z = A[i * S + 2] + e[14];
      const base = y - UP;
      const g = maxHit(x, z, base - 0.3, base + 0.8);
      if (g > base + 0.004) { A[i * S + 1] = g + UP - dy; raised++; changed = true; }
    }
    if (changed) { P.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere(); }
  });
  return raised;
}

// One geometry per material, in the tram's own frame (the model is 13 m long along z)
async function loadTramParts() {
  const url = new URL('../../models/custom/tram.json', import.meta.url).href;
  const gltf = await new GLTFLoader().loadAsync(url);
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
  return [...byMat.values()].map(({ material, geos }) => ({ material, geometry: mergeGeometries(geos, false) }));
}

class Line {
  constructor(route) {
    this.ref = route.ref;
    this.name = route.name;
    this.pts = toPts(route.pts);
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) this.cum.push(this.cum[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    this.length = this.cum[this.cum.length - 1];
    this.next = null; // the line a tram carries on along at the end of this one
    this.stops = []; // { name, s, x, z } along the line, in running order
    this.dir = 0; // which GTFS direction this line runs
    this.target = 0; this.count = 0; this.hw = 0; this.T = 1;
  }
  /** The distance along the line of the point nearest (x, z), and how far off it is */
  project(x, z) {
    let best = 1e9, bs = 0;
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const a = this.pts[i], b = this.pts[i + 1], dx = b.x - a.x, dz = b.y - a.y, L2 = dx * dx + dz * dz || 1e-6;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / L2));
      const d = Math.hypot(x - a.x - dx * t, z - a.y - dz * t);
      if (d < best) { best = d; bs = this.cum[i] + Math.sqrt(L2) * t; }
    }
    return { s: bs, d: best };
  }
  sample(s, out) {
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m;
    }
    const t = (s - this.cum[lo]) / Math.max(1e-6, this.cum[hi] - this.cum[lo]);
    return out.copy(this.pts[lo]).lerp(this.pts[hi], t);
  }
}

export async function createTramSystem(scene) {
  const group = new THREE.Group();
  group.name = 'Trams';
  scene.add(group);
  const tracks = buildTracks(group);

  const lines = (GEO.trams || []).map((r) => new Line(r)).filter((l) => l.length > 400);
  // At a line's end, carry on along a line of the same route that starts within 80 m (the way back from a terminus)
  for (const l of lines) {
    const end = l.pts[l.pts.length - 1];
    let best = null, bd = 80;
    for (const m of lines) {
      if (m === l || m.ref !== l.ref) continue;
      const d = m.pts[0].distanceTo(end);
      if (d < bd) { bd = d; best = m; }
    }
    l.next = best;
  }

  let parts = [];
  try {
    parts = await loadTramParts();
  } catch (e) {
    console.warn('[trams] model failed to load', e);
  }
  const maxTrams = { low: 14, medium: 26, high: 40 }[Q.cars >= 200 ? 'high' : Q.cars >= 130 ? 'medium' : 'low'];

  // The real stops on each line, its direction (read from the order of direction 0's stops along it), and how long a trip
  // along it takes (running between the stops at CRUISE with its pull-away and braking, plus the dwell at each)
  for (const l of lines) {
    const tt = TRAM_TIMETABLE[l.ref];
    if (tt) {
      let asc = 0, desc = 0, last = null;
      const found = [];
      tt.stops.forEach(([name, x, z], i) => {
        const pr = l.project(x, z);
        if (pr.d > SNAP) return;
        found.push({ name, s: pr.s, x, z });
        if (i < tt.n0) { if (last !== null) { if (pr.s > last + 5) asc++; else if (pr.s < last - 5) desc++; } last = pr.s; }
      });
      l.dir = asc >= desc ? 0 : 1;
      found.sort((p, q) => p.s - q.s);
      for (const f of found) if (!l.stops.length || f.s - l.stops[l.stops.length - 1].s > 70) l.stops.push(f);
    }
    if (l.stops.length < 2) { // no timetable (or none on this line): a stop every STOP_EVERY
      l.stops = [];
      for (let s = STOP_EVERY; s < l.length - 20; s += STOP_EVERY) { const p = l.sample(s, new THREE.Vector2()); l.stops.push({ name: '', s, x: p.x, z: p.y }); }
    }
    let T = 0, prev = 0;
    for (const st of [...l.stops.map((q) => q.s), l.length]) { T += (st - prev) / CRUISE + 6.6 + DWELL; prev = st; }
    l.T = T;
  }
  const lineHw = (l, clock) => {
    const tt = TRAM_TIMETABLE[l.ref];
    if (!tt) return 0;
    const day = tt.hw[clock.day];
    const d = day[l.dir].some((v) => v) ? l.dir : 1 - l.dir; // (a loop like the City Circle only has one direction)
    return day[d][clock.hour] || 0;
  };

  // Melbourne's clock: the game has no day or hour of its own. { day: wk|fri|sat|sun, hour: 0..28 }, where the small hours
  // (before 5 am) are the night before's 24..28, as the timetable has them
  let clockOverride = null;
  const DAYKEY = ['sun', 'wk', 'wk', 'wk', 'wk', 'fri', 'sat'];
  // The hour follows the game's own time of day (the lighting preset) so the trams match what you see: Golden Hour is the
  // 5 pm peak, Midday noon, Blue Hour 7 pm, Midnight 11 pm. The day of the week is Melbourne's real one.
  const PRESET_HOUR = { golden: 17, midday: 12, twilight: 19, midnight: 23 };
  function melbClock() {
    if (clockOverride) return clockOverride;
    const f = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(f.find((p) => p.type === 'weekday').value);
    const preset = typeof window !== 'undefined' ? window.__city?.lighting?.activePresetId : null;
    const h = PRESET_HOUR[preset] ?? +f.find((p) => p.type === 'hour').value;
    return clockFor(wd, h);
  }
  function clockFor(wd, h) { return h < 5 ? { day: DAYKEY[(wd + 6) % 7], hour: h + 24 } : { day: DAYKEY[wd], hour: h }; }

  const trams = [];
  for (let k = 0; k < maxTrams; k++) trams.push({ line: null, active: false, s: 0, v: 0, dwell: 0, stop: 0 });
  let camX = 0, camZ = 0;
  const lineDist = (l) => { let d = 1e18; for (let i = 0; i < l.pts.length; i += 6) d = Math.min(d, (l.pts[i].x - camX) ** 2 + (l.pts[i].y - camZ) ** 2); return d; };
  const stopIndex = (t) => { const st = t.line.stops; let i = 0; while (i < st.length && st[i].s <= t.s + 0.5) i++; return i; };
  function retarget(clock) {
    for (const l of lines) { l.hw = lineHw(l, clock); l.count = 0; l.target = 0; }
    for (const t of trams) if (t.active) t.line.count++;
    // how many each line wants (running time / headway); when the quality's cap is short, every line gets its share of the
    // cap, the spare trams going to the lines nearest the camera
    const want = lines.map((l) => (l.hw ? l.T / (l.hw * 60) : 0));
    const W = want.reduce((x, y) => x + y, 0);
    const f = W > maxTrams ? maxTrams / W : 1;
    const order = lines.map((l, i) => ({ i, d: lineDist(l) })).sort((p, q) => p.d - q.d).map((e) => e.i);
    let left = maxTrams;
    const frac = [];
    for (const i of order) {
      const w = want[i] * f;
      lines[i].target = Math.floor(w); left -= lines[i].target;
      if (w >= 0.3) frac.push([i, w - Math.floor(w) + (Math.floor(w) === 0 ? 0.5 : 0)]); // (a line with a tram or two a trip gets one before another gets a second)
    }
    frac.sort((p, q) => q[1] - p[1]);
    let extra = Math.min(left, Math.round(want.reduce((x, y, i) => x + y * f - lines[i].target, 0)));
    for (const [i] of frac) { if (extra <= 0) break; lines[i].target++; extra--; }
  }
  function spawn(l, s) {
    const t = trams.find((q) => !q.active);
    if (!t) return null;
    t.active = true; t.line = l; t.s = s; t.v = 0; t.dwell = 0; t.stop = 0; t.ahead = Infinity;
    t.stop = stopIndex(t);
    l.count++;
    return t;
  }
  function retire(t) { if (t.line) t.line.count--; t.active = false; t.line = null; t.m = null; t.cx = undefined; }
  /** Put every line's trams on it at once (at the start, or when the clock is set by hand) */
  function fill() {
    for (const t of trams) if (t.active) retire(t);
    retarget(melbClock());
    for (const l of lines) for (let k = 0; k < l.target; k++) spawn(l, (k + 0.2 + Math.random() * 0.6) * (l.length / l.target));
  }
  fill();
  let nextRetarget = RETARGET, nextSpawn = 0;

  const meshes = parts.map(({ material, geometry }) => {
    const m = new THREE.InstancedMesh(geometry, material, Math.max(1, trams.length));
    m.count = trams.length;
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false; // the trams move: their bounds would go stale
    m.name = 'TramBodies';
    group.add(m);
    return m;
  });

  const A = new THREE.Vector2(), B = new THREE.Vector2(), M4 = new THREE.Matrix4(), Qn = new THREE.Quaternion();
  const EUL = new THREE.Euler(), POS = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  function place(i, t) {
    const l = t.line;
    l.sample(t.s + 4, A);
    l.sample(t.s - 4, B);
    const yaw = Math.atan2(A.x - B.x, A.y - B.y);
    const hA = terrainHeight(A.x, A.y), hB = terrainHeight(B.x, B.y);
    Qn.setFromEuler(EUL.set(-Math.atan2(hA - hB, 8), yaw, 0, 'YXZ')); // the body follows the slope
    POS.set((A.x + B.x) / 2, (hA + hB) / 2, (A.y + B.y) / 2);
    t.cx = POS.x; t.cz = POS.z; t.yaw = yaw; // its footprint (for the traffic and the player, footprints())
    (t.m || (t.m = new THREE.Matrix4())).compose(POS, Qn, ONE);
  }
  // Only the trams near the camera are drawn (and cast shadows). Every tram keeps its own instance slot from frame to
  // frame: the High preset's TRAA pairs each slot with last frame's matrix in that slot (three's InstanceNode motion
  // vectors), so re-sorting by distance gave a tram another tram's motion and it shimmered. A tram out of range gets a
  // zero-scale matrix (clipped for free); when none is in range the meshes are hidden, and the destination signs
  // (~7.5k triangles each) are only counted up to the last slot of a tram within 160 m.
  const signMeshes = meshes.filter((m) => /dest/i.test(m.material.name || ''));
  const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
  function compact(cam) {
    const cx = cam ? cam.x : 0, cz = cam ? cam.z : 0, r = cam ? Math.min(1200, Q.viewDist) : Infinity;
    let any = false, signs = 0;
    for (let k = 0; k < trams.length; k++) {
      const t = trams[k];
      if (!t.m) { for (const m of meshes) m.setMatrixAt(k, HIDE); continue; }
      t.d2 = (t.cx - cx) * (t.cx - cx) + (t.cz - cz) * (t.cz - cz);
      const near = t.d2 < r * r;
      if (near) { any = true; if (t.d2 < 160 * 160) signs = k + 1; }
      for (const m of meshes) m.setMatrixAt(k, near ? t.m : HIDE);
    }
    for (const m of meshes) { m.count = trams.length; m.instanceMatrix.needsUpdate = true; }
    for (const m of signMeshes) m.count = signs;
    if (cam) for (const m of meshes) m.visible = any && m.count > 0; // (an instanced mesh with no instances still costs a draw call; all shown at load for the shader precompile)
  }
  trams.forEach((t, i) => { if (t.active) place(i, t); });
  compact(null);

  // Is there someone or something on the track in the next LOOK metres ahead of tram t? Returns the distance, or Infinity
  const P = new THREE.Vector2();
  function blockedAhead(t, obs) {
    if (!obs) return Infinity;
    let first = Infinity;
    // something already in the way of its body (a car stopped across the tracks): stay put
    if (t.cx !== undefined) {
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      const inBody = (x, z, w) => { const dx = x - t.cx, dz = z - t.cz, a = dx * fx + dz * fz, s = dx * fz - dz * fx; return Math.abs(a) < TRAM_HALF_L + 0.5 && Math.abs(s) < TRAM_HALF_W + w; };
      for (const c of obs.cars) if ((c.edge || c.parked) && Math.abs(c.x - t.cx) < 10 && Math.abs(c.z - t.cz) < 10 && inBody(c.x, c.z, c.halfWidth || 0.9)) return FRONT;
      if (obs.player && inBody(obs.player.x, obs.player.z, 0.9)) return FRONT;
    }
    for (let d = FRONT; d <= FRONT + LOOK && d < first; d += 2) {
      t.line.sample(Math.min(t.s + d, t.line.length), P);
      const test = (x, z) => (x - P.x) * (x - P.x) + (z - P.y) * (z - P.y) < CLEAR * CLEAR;
      for (const q of obs.peds) if (q.placed && !q.dead && Math.abs(q.x - P.x) < 3 && Math.abs(q.z - P.y) < 3 && test(q.x, q.z)) { first = d; break; }
      if (first < Infinity) break;
      for (const c of obs.cars) if ((c.edge || c.parked) && Math.abs(c.x - P.x) < 4 && Math.abs(c.z - P.y) < 4 && test(c.x, c.z)) { first = d; break; }
      if (first < Infinity) break;
      if (obs.player && test(obs.player.x, obs.player.z)) first = d;
    }
    return first;
  }

  function update(dt, obstacles = null, cam = null) {
    if (!meshes.length) return;
    dt = Math.min(dt, 0.1);
    if (cam) { camX = cam.x; camZ = cam.z; }
    // the timetable: recount the trams each line should have, retire the surplus out of sight, let one more in now and then
    if ((nextRetarget -= dt) <= 0) {
      nextRetarget = RETARGET;
      retarget(melbClock());
      for (const t of trams) if (t.active && t.line.count > t.line.target && (t.cx - camX) ** 2 + (t.cz - camZ) ** 2 > 450 * 450) retire(t);
    }
    if ((nextSpawn -= dt) <= 0) {
      nextSpawn = SPAWN_GAP;
      for (const l of lines) {
        if (l.count >= l.target) continue;
        const p = l.pts[0];
        if ((p.x - camX) ** 2 + (p.y - camZ) ** 2 < 150 * 150 || trams.some((t) => t.active && t.line === l && t.s < 120)) continue;
        spawn(l, 0);
        break;
      }
    }
    const obs = obstacles ? obstacles() : null;
    trams.forEach((t, i) => {
      if (!t.active) return;
      const line = t.line;
      if (t.dwell > 0) {
        t.dwell -= dt;
      } else {
        // brake for the next stop (and for anyone on the track ahead), dwell there, then pull away
        const stop = line.stops[t.stop];
        const nextStop = stop ? stop.s : line.length;
        const toStop = Math.min(nextStop, line.length) - t.s;
        const ahead = (t.check = (t.check || 0) - dt) <= 0 ? (t.check = 0.25, t.ahead = blockedAhead(t, obs)) : t.ahead ?? Infinity;
        const room = Math.max(0, ahead - FRONT - 2.5);
        const vMax = Math.min(CRUISE, Math.sqrt(2 * ACCEL * Math.max(0, toStop)) + 0.3, ahead < Infinity ? Math.sqrt(2 * 2.5 * room) : Infinity);
        if (t.v > vMax) t.v = Math.max(vMax, t.v - 3.5 * dt); // the brakes are firmer than the pull-away
        t.v = Math.min(vMax, t.v + ACCEL * dt);
        t.s += t.v * dt;
        if (stop && toStop < 0.4 && t.s < line.length - 1) {
          t.s = nextStop + 0.5;
          t.v = 0;
          t.dwell = DWELL;
          t.stop++;
        }
      }
      if (t.s >= line.length) {
        const next = line.next || line;
        // carry on along the next line unless it already has all it should (or the timetable has no trams now)
        if (next.target > 0 && next.count - (next === line ? 1 : 0) <= next.target) {
          if (next !== line) { line.count--; next.count++; }
          t.line = next;
          t.s = 0;
          t.v = 0;
          t.dwell = line.next ? DWELL * 2 : 0;
          t.stop = stopIndex(t);
        } else {
          retire(t);
          return;
        }
      }
      place(i, t);
    });
    for (const t of trams) if (!t.active) t.m = null;
    compact(cam);
  }

  console.info(`[trams] ${lines.length} route lines (${new Set(lines.map((l) => l.ref)).size} routes), up to ${maxTrams} trams (${trams.filter((t) => t.active).length} now), ${tracks.rails} rail pieces`);
  /** Each tram's footprint (centre, heading, half length and width, speed), near (x, z) */
  function footprints(x = 0, z = 0, r = Infinity) {
    const out = [];
    for (const t of trams) {
      if (!t.active || t.cx === undefined || Math.abs(t.cx - x) > r || Math.abs(t.cz - z) > r) continue;
      out.push({ key: t, kind: 'tram', x: t.cx, z: t.cz, yaw: t.yaw, halfL: TRAM_HALF_L, halfW: TRAM_HALF_W, speed: t.v, mass: 0 });
    }
    return out;
  }
  /** Hold the clock at a day (0 = Sunday .. 6 = Saturday) and hour (0..23), or let it follow Melbourne's again (no arguments); refills the lines */
  function setClock(wd, h) {
    clockOverride = wd === undefined || wd === null ? null : clockFor(wd, h);
    fill();
    for (let i = 0; i < trams.length; i++) if (trams[i].active) place(i, trams[i]);
    compact(null);
    return clockOverride || melbClock();
  }
  /** The timetable's state: the clock, each route's headway (minutes, per direction), how many trams run and where they stop next */
  function debug() {
    const clock = melbClock();
    const routes = {};
    for (const l of lines) {
      const r = routes[l.ref] ||= { headway: [0, 0], lines: 0, target: 0, trams: 0, stops: TRAM_TIMETABLE[l.ref] ? TRAM_TIMETABLE[l.ref].stops.length : 0 };
      r.headway[l.dir] = l.hw; r.lines++; r.target += l.target; r.trams += l.count;
    }
    const active = trams.filter((t) => t.active);
    return {
      clock, cap: maxTrams, total: active.length, routes,
      trams: active.map((t) => ({ ref: t.line.ref, dir: t.line.dir, x: t.cx, z: t.cz, s: t.s, v: t.v, dwell: t.dwell,
        stopped: t.dwell > 0, at: t.dwell > 0 ? t.line.stops[t.stop - 1]?.name ?? '' : null,
        next: t.line.stops.slice(t.stop, t.stop + 2).map((q) => q.name) })),
      lineStops: lines.map((l) => ({ ref: l.ref, dir: l.dir, stops: l.stops.map((q) => ({ name: q.name, x: q.x, z: q.z })) }))
    };
  }
  return { group, update, trams, lines, footprints, setClock, debug, settleRails: () => settleRails(scene) };
}

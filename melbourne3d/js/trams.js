import * as THREE from 'three/webgpu';
import { attribute, float, texture, uv, vec2 } from 'three/tsl';
import { terrainHeight, drapeGeometry, terrainBreaks } from './terrain.js';
import { TRAM, buildTramGeometry, signGeometry } from './tram-model.js';
import { GEO } from './geodata.js';
import { Q, QUALITY } from './quality.js';
import { buildTramWires } from './tram-wires.js';
import { groundIndexFor } from './ground-index.js';
import { TRAM_TIMETABLE } from './tram-timetable.js';

// Melbourne's trams (js/melbourne-geodata.js `trams` and `tramTracks`, from OpenStreetMap):
// - the rails of every at-grade track, as pairs of steel strips set into the road, and the overhead wire above them;
// - trams running the real routes (86, 96, 109, 11, 12, 30, 35, 48, 58, 70...), stopping about every 300 m and, at a
//   terminus, turning onto the route's line in the other direction. How many run on each route follows the real Yarra Trams
//   timetable (js/tram-timetable.js, from the Transport Victoria GTFS Schedule, CC BY 4.0; built by
//   tools/melbourne/build-tram-timetable.mjs): the headway for the day and hour (the game's time-of-day preset as the hour, Melbourne's real day),
//   route length / (running time incl. stops) / headway trams per line, spawned and retired at the line ends as it changes,
//   none late at night, stopping at the route's real stops. The tram is our own real-size E-class (js/tram-model.js),
//   33.45 m in three sections: each is placed on the line by its own bogies, so it bends through corners, and each has
//   its own box for collisions. The sections are instanced, so all the trams together cost a handful of draw calls:
//   the nearest few (not on Low) with glazing and an inside, the rest a cheaper shell.

const GAUGE = 1.435;
const RAIL_W = 0.075;
const RAIL_Y = 0.022; // (1 cm over the road paint, js/road-paint.js, which is 0.012 up: level with it, the two fought where a line crosses the track)
const CRUISE = 11; // m/s (40 km/h)
const ACCEL = 1.1;
const STOP_EVERY = 300; // (a line with no timetable stops)
const SNAP = 15; // a timetable stop counts as on a line within this far (m)
const RETARGET = 5; // s between recounting how many trams each line should have
const SPAWN_GAP = 3; // s between two trams entering
const DWELL = 7;
// A tram looks down its track: anyone (or any car) within this far of its front, near the rails, and it brakes to a
// stop until they're clear
const FRONT = TRAM.length / 2; // from a tram's middle to its nose, or its tail (m)
const LOOK = 16;
const TRAM_HALF_W = TRAM.width / 2;
const CLEAR = 1.9; // half the width it needs (m)
// each section's box: its body's middle, forward of its origin (js/tram-model.js), and half its length
const SECTION = [{ mid: TRAM.end / 2, half: TRAM.end / 2 }, { mid: 0, half: TRAM.joint }, { mid: TRAM.end / 2, half: TRAM.end / 2 }];
const END_REACH = TRAM.endBogie; // joint to an end section's bogie
const HI_SLOTS = 8, HI_IN = 95, HI_OUT = 110; // how many trams get the near model, and from how far (m)
const JAMMED = 45; // s held still by a car or another tram before a tram out of sight is taken off

const toPts = (flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return out;
};

function buildTracks(group, network) {
  const rails = [];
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
  const wires = buildTramWires(group, GEO.tramTracks || [], network);
  return { rails: rails.length / 18, wires: wires.segments };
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
  maxHit.clear?.();
  return raised;
}

/** The destination signs: one texture, a row per line (amber route number and where it's going) */
function signAtlas(lines) {
  const W = 192, H = 24, c = document.createElement('canvas');
  c.width = W; c.height = H * lines.length;
  const g = c.getContext('2d');
  g.fillStyle = '#07080a'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffb31a'; g.textBaseline = 'middle';
  lines.forEach((l, i) => {
    const to = (l.name || '').split('=>').pop().replace(/^Tram \S+:|Shopping Centre|University|Campus/g, '').trim();
    g.font = '700 20px sans-serif'; g.textAlign = 'left'; g.fillText(l.ref, 4, i * H + H / 2 + 1);
    g.font = '600 14px sans-serif'; g.fillText(to, 45, i * H + H / 2 + 1, W - 49);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // (0.8 MB: Low's texture budget is tight)
  return t;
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
  /** The point s along the line; past either end it carries on straight (a tram's tail at the start of its line) */
  sample(s, out) {
    let lo = 0, hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m;
    }
    const t = (s - this.cum[lo]) / Math.max(1e-6, this.cum[hi] - this.cum[lo]); // (under 0 or over 1: past an end)
    return out.copy(this.pts[lo]).lerp(this.pts[hi], t);
  }
}

export async function createTramSystem(scene, network = null) {
  const group = new THREE.Group();
  group.name = 'Trams';
  scene.add(group);
  const tracks = buildTracks(group, network);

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

  const maxTrams = { low: 14, medium: 26, high: 40 }[Q.cars >= 200 ? 'high' : Q.cars >= 130 ? 'medium' : 'low'];

  // A tram is 33 m long: where standing at a stop would leave its nose or tail across a junction, it stands a little
  // short of the stop or past it instead
  const junctions = (network?.nodes || []).filter((n) => !n.shape && (n.arms?.length ?? 0) >= 3);
  function standClear(l) {
    const across = [];
    for (const n of junctions) {
      if (!l.stops.some((q) => Math.abs(q.x - n.x) < 70 && Math.abs(q.z - n.z) < 70)) continue;
      const pr = l.project(n.x, n.z);
      if (pr.d < 8) across.push({ s: pr.s, half: Math.min(11, Math.max(6, n.hx || 0, n.hz || 0)) });
    }
    const overlap = (s) => across.reduce((sum, j) => sum + Math.max(0, FRONT + j.half - Math.abs(s - j.s)), 0);
    const P = new THREE.Vector2();
    for (const q of l.stops) {
      let best = q.s, least = overlap(q.s);
      for (let off = 2; off <= 28 && least > 0; off += 2) for (const s of [q.s - off, q.s + off]) { const o = overlap(s); if (o < least - 0.5) { least = o; best = s; } }
      q.s = Math.max(FRONT, Math.min(l.length - FRONT, best));
      l.sample(q.s, P);
      q.x = P.x; q.z = P.y;
    }
    l.stops.sort((p, q) => p.s - q.s);
  }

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
    standClear(l);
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
  for (let k = 0; k < maxTrams; k++) {
    const t = { line: null, active: false, s: 0, v: 0, dwell: 0, stop: 0, jam: 0, hi: -1, sec: [] };
    for (let j = 0; j < 3; j++) t.sec.push({ tram: t, i: j, x: 0, y: 0, z: 0, yaw: 0, m: new THREE.Matrix4() }); // front, middle, rear
    trams.push(t);
  }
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
    t.active = true; t.line = l; t.s = Math.max(FRONT, Math.min(l.length - FRONT, s)); t.v = 0; t.dwell = 0; t.stop = 0; t.ahead = Infinity; t.jam = 0; t.check = 0; t.held = null;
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
  lines.forEach((l, i) => { l.row = i; });
  fill();
  let nextRetarget = RETARGET, nextSpawn = 0;

  // ---- the meshes: a cheap shell for every tram (slot = the tram's index), and on Medium and High the near trams' own
  const bodyMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1, side: THREE.DoubleSide });
  bodyMat.name = 'TramBody';
  bodyMat.emissiveNode = attribute('color', 'vec3').mul(attribute('glow', 'float')); // the lamps
  const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x1a2c36, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.72, depthWrite: false });
  glassMat.name = 'TramGlass';
  const meshes = [];
  function instanced(geometry, material, count, shadow) {
    const m = new THREE.InstancedMesh(geometry, material, count);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    m.frustumCulled = false; // the trams move: their bounds would go stale
    m.name = 'TramBodies';
    group.add(m);
    meshes.push(m);
    return m;
  }
  const loGeo = buildTramGeometry(true);
  const lo = [loGeo.front, loGeo.mid, loGeo.rear].map((g) => instanced(g.body, bodyMat, maxTrams, true));
  let hi = null;
  if (QUALITY !== 'low') {
    const g = buildTramGeometry(false);
    hi = {
      body: [g.front, g.mid, g.rear].map((p) => instanced(p.body, bodyMat, HI_SLOTS, true)),
      endGlass: instanced(g.front.glazing, glassMat, HI_SLOTS * 2, false),
      midGlass: instanced(g.mid.glazing, glassMat, HI_SLOTS, false)
    };
    g.rear.glazing.dispose();
  }
  // the destination signs, front and back (instances 2k and 2k + 1), each showing its line's row of the atlas
  const atlas = signAtlas(lines), rows = lines.length;
  const signGeo = signGeometry();
  const signRow = new THREE.InstancedBufferAttribute(new Float32Array(maxTrams * 2), 1);
  signGeo.setAttribute('signRow', signRow);
  const signMat = new THREE.MeshBasicNodeMaterial();
  signMat.name = 'TramSign';
  signMat.colorNode = texture(atlas, vec2(uv().x, float(rows - 1).sub(attribute('signRow', 'float')).add(uv().y).div(rows)));
  const signs = instanced(signGeo, signMat, maxTrams * 2, false);

  const A = new THREE.Vector2(), B = new THREE.Vector2(), J = new THREE.Vector2(), Qn = new THREE.Quaternion();
  const EUL = new THREE.Euler(), POS = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  // one section, its origin at (x, y, z), pointing along (dx, dz), rising `rise` m per metre forward
  function setSection(q, x, y, z, dx, dz, rise, backwards) {
    const L = Math.hypot(dx, dz) || 1, fx = dx / L, fz = dz / L, yaw = Math.atan2(fx, fz), { mid } = SECTION[q.i];
    Qn.setFromEuler(EUL.set(-Math.atan(rise), yaw, 0, 'YXZ'));
    q.m.compose(POS.set(x, y, z), Qn, ONE);
    q.x = x + fx * mid; q.z = z + fz * mid; q.y = y + rise * mid; // its box (footprints()), heading the way the tram goes
    q.yaw = backwards ? yaw + Math.PI : yaw;
  }
  // The middle section rides its two bogies on the line; each end section hangs between its joint with the middle and
  // its own bogie, which is END_REACH from the joint and on the line too
  function place(t) {
    const l = t.line;
    l.sample(t.s + TRAM.midBogie, A);
    l.sample(t.s - TRAM.midBogie, B);
    let dx = A.x - B.x, dz = A.y - B.y;
    const D = Math.hypot(dx, dz) || 1, cx = (A.x + B.x) / 2, cz = (A.y + B.y) / 2;
    dx /= D; dz /= D;
    const hA = terrainHeight(A.x, A.y), hB = terrainHeight(B.x, B.y), cy = (hA + hB) / 2, rise = (hA - hB) / D;
    t.cx = cx; t.cz = cz; t.yaw = Math.atan2(dx, dz);
    setSection(t.sec[1], cx, cy, cz, dx, dz, rise, false);
    for (const [i, way] of [[0, 1], [2, -1]]) {
      const jx = cx + dx * TRAM.joint * way, jz = cz + dz * TRAM.joint * way, jy = cy + rise * TRAM.joint * way;
      let s = t.s + way * (TRAM.joint + END_REACH);
      for (let n = 0; n < 3; n++) s += way * (END_REACH - l.sample(s, J).distanceTo(B.set(jx, jz)));
      l.sample(s, J);
      setSection(t.sec[i], jx, jy, jz, J.x - jx, J.y - jz, (terrainHeight(J.x, J.y) - jy) / END_REACH, way < 0);
    }
    t.m = t.sec[1].m;
  }
  // Only the trams near the camera are drawn. A tram keeps its instance slots from frame to frame: the High preset's
  // TRAA pairs each slot with last frame's matrix in that slot (three's InstanceNode motion vectors), so re-sorting by
  // distance gave a tram another tram's motion and it shimmered. A slot not in use gets a zero-scale matrix, and each
  // mesh is counted only up to its last slot in use (an empty one is hidden: it would still cost a draw call).
  const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
  const slots = new Array(HI_SLOTS).fill(null);
  function compact(cam) {
    const cx = cam ? cam.x : 0, cz = cam ? cam.z : 0, r = cam ? Math.min(1200, Q.viewDist) : Infinity;
    let loN = 0, hiN = 0, signN = 0;
    for (let k = 0; k < trams.length; k++) {
      const t = trams[k];
      const d2 = t.m ? (t.cx - cx) * (t.cx - cx) + (t.cz - cz) * (t.cz - cz) : Infinity;
      const near = !!t.m && d2 < r * r;
      const close = !!hi && !!cam && near && d2 < (t.hi >= 0 ? HI_OUT * HI_OUT : HI_IN * HI_IN);
      if (!close && t.hi >= 0) { slots[t.hi] = null; t.hi = -1; }
      if (close && t.hi < 0) { const free = slots.indexOf(null); if (free >= 0) { slots[free] = t; t.hi = free; } }
      for (let j = 0; j < 3; j++) lo[j].setMatrixAt(k, near && t.hi < 0 ? t.sec[j].m : HIDE);
      if (near && t.hi < 0) loN = k + 1;
      signs.setMatrixAt(2 * k, near ? t.sec[0].m : HIDE);
      signs.setMatrixAt(2 * k + 1, near ? t.sec[2].m : HIDE);
      if (near) signN = 2 * k + 2;
      if (t.line && signRow.array[2 * k] !== t.line.row) { signRow.array[2 * k] = signRow.array[2 * k + 1] = t.line.row; signRow.needsUpdate = true; }
    }
    if (hi) {
      for (let h = 0; h < HI_SLOTS; h++) {
        const t = slots[h];
        if (t) hiN = h + 1;
        for (let j = 0; j < 3; j++) hi.body[j].setMatrixAt(h, t ? t.sec[j].m : HIDE);
        hi.endGlass.setMatrixAt(2 * h, t ? t.sec[0].m : HIDE);
        hi.endGlass.setMatrixAt(2 * h + 1, t ? t.sec[2].m : HIDE);
        hi.midGlass.setMatrixAt(h, t ? t.sec[1].m : HIDE);
      }
    }
    // (with no camera, at load, everything is shown: the shader precompile has to see it)
    const show = (m, n) => { m.count = cam ? n : Math.max(1, n); m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; };
    for (const m of lo) show(m, loN);
    if (hi) { for (const m of hi.body) show(m, hiN); show(hi.endGlass, hiN * 2); show(hi.midGlass, hiN); }
    show(signs, signN);
  }
  for (const t of trams) if (t.active) place(t);
  compact(null);

  // Is (x, z) within a section's box, grown by `long` at its ends and reaching `wide` to each side?
  const inBox = (q, x, z, long, wide) => {
    const fx = Math.sin(q.yaw), fz = Math.cos(q.yaw), dx = x - q.x, dz = z - q.z;
    return Math.abs(dx * fx + dz * fz) < SECTION[q.i].half + long && Math.abs(dx * fz - dz * fx) < wide;
  };
  // Is there someone or something on the track in the next LOOK metres ahead of tram t? Returns the distance (from its
  // middle), or Infinity, and says what it is in t.held
  const P = new THREE.Vector2(), ahead = [];
  function blockedAhead(t, obs) {
    t.held = null;
    // trams going the same way in front of it (never one crossing or coming the other way, and of two side by side only
    // the one behind waits, so no two can wait for each other)
    ahead.length = 0;
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    for (const o of trams) {
      if (o === t || !o.active || o.cx === undefined || Math.abs(o.cx - t.cx) > 70 || Math.abs(o.cz - t.cz) > 70) continue;
      const ox = Math.sin(o.yaw), oz = Math.cos(o.yaw);
      if (fx * ox + fz * oz > 0.7 && (o.cx - t.cx) * (fx + ox) + (o.cz - t.cz) * (fz + oz) > 0) ahead.push(o);
    }
    // something already in the way of its body: a car stopped across the tracks at its nose, the player anywhere along it
    if (obs && t.cx !== undefined) {
      const nose = t.sec[0];
      for (const c of obs.cars) if ((c.edge || c.parked) && Math.abs(c.x - nose.x) < 9 && Math.abs(c.z - nose.z) < 9 && inBox(nose, c.x, c.z, 0.5, TRAM_HALF_W + (c.halfWidth || 0.9))) { t.held = 'car'; return FRONT; }
      if (obs.player && t.sec.some((q) => inBox(q, obs.player.x, obs.player.z, 0.5, TRAM_HALF_W + 0.9))) { t.held = 'player'; return FRONT; }
    }
    for (let d = FRONT; d <= FRONT + LOOK; d += 2) {
      t.line.sample(Math.min(t.s + d, t.line.length), P);
      if (ahead.some((o) => o.sec.some((q) => inBox(q, P.x, P.y, 0.5, 2)))) { t.held = 'tram'; return d; }
      if (!obs) continue;
      const test = (x, z) => (x - P.x) * (x - P.x) + (z - P.y) * (z - P.y) < CLEAR * CLEAR;
      for (const q of obs.peds) if (q.placed && !q.dead && Math.abs(q.x - P.x) < 3 && Math.abs(q.z - P.y) < 3 && test(q.x, q.z)) { t.held = 'ped'; return d; }
      for (const c of obs.cars) if ((c.edge || c.parked) && Math.abs(c.x - P.x) < 4 && Math.abs(c.z - P.y) < 4 && test(c.x, c.z)) { t.held = 'car'; return d; }
      if (obs.player && test(obs.player.x, obs.player.z)) { t.held = 'player'; return d; }
    }
    return Infinity;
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
        // (not while another tram is still standing where it would appear)
        if ((p.x - camX) ** 2 + (p.y - camZ) ** 2 < 150 * 150 || trams.some((t) => t.active && ((t.line === l && t.s < 120) || Math.hypot(t.cx - p.x, t.cz - p.y) < TRAM.length + 8))) continue;
        spawn(l, 0);
        break;
      }
    }
    const obs = obstacles ? obstacles() : null;
    for (const t of trams) {
      if (!t.active) continue;
      const line = t.line;
      if (t.dwell > 0) {
        t.dwell -= dt;
      } else {
        // brake for the next stop (and for anyone on the track ahead), dwell there, then pull away
        const stop = line.stops[t.stop];
        const nextStop = stop ? stop.s : line.length;
        const toStop = Math.min(nextStop, line.length - FRONT) - t.s;
        const ahead = (t.check = (t.check || 0) - dt) <= 0 ? (t.check = 0.25, t.ahead = blockedAhead(t, obs)) : t.ahead ?? Infinity;
        const room = Math.max(0, ahead - FRONT - 2.5);
        const vMax = Math.min(CRUISE, Math.sqrt(2 * ACCEL * Math.max(0, toStop)) + 0.3, ahead < Infinity ? Math.sqrt(2 * 2.5 * room) : Infinity);
        if (t.v > vMax) t.v = Math.max(vMax, t.v - 3.5 * dt); // the brakes are firmer than the pull-away
        t.v = Math.min(vMax, t.v + ACCEL * dt);
        t.s += t.v * dt;
        // stuck behind a car or a tram that isn't going anywhere: out of sight, it is taken off (a jam can't build up)
        t.jam = t.v < 0.3 && (t.held === 'car' || t.held === 'tram') && toStop > 0.5 ? t.jam + dt : 0;
        if (t.jam > JAMMED && (t.cx - camX) ** 2 + (t.cz - camZ) ** 2 > 150 * 150) { retire(t); continue; }
        if (stop && toStop < 0.4 && stop.s < line.length - FRONT - 0.5) {
          t.s = nextStop + 0.5;
          t.v = 0;
          t.dwell = DWELL;
          t.stop++;
        }
      }
      if (t.s >= line.length - FRONT - 0.05) { // the nose is at the end of the line
        const next = line.next || line;
        // carry on along the next line unless it already has all it should (or the timetable has no trams now)
        if (next.target > 0 && next.count - (next === line ? 1 : 0) <= next.target) {
          if (next !== line) { line.count--; next.count++; }
          t.line = next;
          t.s = FRONT; // (its tail at the next line's start)
          t.v = 0;
          t.dwell = line.next ? DWELL * 2 : 0;
          t.stop = stopIndex(t);
        } else {
          retire(t);
          continue;
        }
      }
      place(t);
    }
    for (const t of trams) if (!t.active) t.m = null;
    compact(cam);
  }

  console.info(`[trams] ${lines.length} route lines (${new Set(lines.map((l) => l.ref)).size} routes), up to ${maxTrams} trams (${trams.filter((t) => t.active).length} now), ${tracks.rails} rail pieces`);
  /** Each tram's footprints, one a section (centre, heading, half length and width, speed), near (x, z). `tram` is the
   *  tram a section belongs to, `key` the section itself */
  function footprints(x = 0, z = 0, r = Infinity) {
    const out = [];
    for (const t of trams) {
      if (!t.active || t.cx === undefined || Math.abs(t.cx - x) > r + FRONT || Math.abs(t.cz - z) > r + FRONT) continue;
      for (const q of t.sec) {
        if (Math.abs(q.x - x) > r || Math.abs(q.z - z) > r) continue;
        out.push({ key: q, tram: t, kind: 'tram', x: q.x, z: q.z, yaw: q.yaw, halfL: SECTION[q.i].half, halfW: TRAM_HALF_W, speed: t.v, mass: 0 });
      }
    }
    return out;
  }
  /** Hold the clock at a day (0 = Sunday .. 6 = Saturday) and hour (0..23), or let it follow Melbourne's again (no arguments); refills the lines */
  function setClock(wd, h) {
    clockOverride = wd === undefined || wd === null ? null : clockFor(wd, h);
    fill();
    for (const t of trams) if (t.active) place(t);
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
        stopped: t.dwell > 0, held: t.held, at: t.dwell > 0 ? t.line.stops[t.stop - 1]?.name ?? '' : null,
        next: t.line.stops.slice(t.stop, t.stop + 2).map((q) => q.name) })),
      lineStops: lines.map((l) => ({ ref: l.ref, dir: l.dir, stops: l.stops.map((q) => ({ name: q.name, x: q.x, z: q.z })) }))
    };
  }
  return { group, update, trams, lines, footprints, setClock, debug, settleRails: () => settleRails(scene) };
}

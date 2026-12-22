// The city rail yards (Melbourne only; where they are: js/rail-yard-area.js): the ballast ground, the tracks the trains run
// on (js/trains.js hands over each route's line and rail height) as raised beds with sleepers and steel rails, overhead
// wires on gantries, signals, sidings with trains stabled on them, and the two covered ends the lines run out of: the
// concourse at Swanston St and the deck by Federation Square.
//
// Built not to flicker:
//  - every layer stands clear of the one below it (yard 0.32 m over the terrain, bed 0.46, rails 0.62), never by
//    polygonOffset, which is what used to pull the yard's ground up over the rails;
//  - one bed and one pair of rails per real track, however many train lines share it;
//  - stones and sleepers are drawn by the material and average out with distance;
//  - rails never get thinner than a pixel: far ones are widened and faded into the ballast by the same amount; wires fade out.
// Draw calls: ground 1, and per half (west, east) bed, rails, steelwork, wires, lamps.
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, uv, mix, smoothstep, fract, abs, max, fwidth, floor, sin, dot, vec2, positionLocal, positionWorld, cameraPosition, attribute, length, color } from 'three/tsl';
import { terrainHeight, drapeGeometry } from './terrain.js';
import { spencerSidings, fillSpencer } from './rail-yard-fill.js';
import { RINGS, RAIL_TOP, RAIL_LOW, inYard, streetGap, yardLift } from './rail-yard-area.js';
import { cityUniforms } from './tsl-materials.js';

const GAUGE = 1.435;
const hash2 = (p) => fract(sin(dot(floor(p), vec2(12.9898, 78.233))).mul(43758.5453));
const ballastColor = Fn(([p0, far]) => {
  // (the grid the stones are drawn on is turned and bent, so they read as broken stone and not as tiles)
  const r = vec2(p0.x.mul(0.8).sub(p0.y.mul(0.6)), p0.x.mul(0.6).add(p0.y.mul(0.8)));
  const p = r.add(vec2(sin(r.y.mul(31).add(r.x.mul(7))), sin(r.x.mul(27).sub(r.y.mul(11)))).mul(0.028));
  const stones = mix(hash2(p.mul(15)).mul(0.65).add(hash2(p.mul(vec2(6.3, 7.1))).mul(0.35)), float(0.5), far);
  return vec3(0.135, 0.12, 0.105).mul(stones.mul(1.0).add(0.5));
});

// ---- the ground -------------------------------------------------------------------------------------------------------
function buildGround() {
  const pos = [], idx = [];
  for (const ring of RINGS) {
    const base = pos.length / 3;
    for (const [x, z] of ring) pos.push(x, 0, z);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
      const cross = (ring[b][0] - ring[a][0]) * (ring[c][1] - ring[a][1]) - (ring[b][1] - ring[a][1]) * (ring[c][0] - ring[a][0]);
      if (cross > 0) idx.push(base + a, base + c, base + b); else idx.push(base + a, base + b, base + c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  drapeGeometry(g, { maxEdge: 9, lift: 0 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + yardLift(p.getX(i), p.getZ(i)));
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.colorNode = Fn(() => {
    const q = positionWorld.xz, far = smoothstep(0.03, 0.2, max(fwidth(q.x), fwidth(q.y)));
    // drier, dustier ground than the beds, with darker oily patches
    const patch = sin(q.x.mul(0.071).add(sin(q.y.mul(0.093)).mul(2.1))).mul(sin(q.y.mul(0.117).add(q.x.mul(0.031)))).mul(0.5).add(0.5);
    return mix(vec3(0.175, 0.145, 0.11), vec3(0.10, 0.09, 0.078), patch).mul(ballastColor(q, far).x.div(0.135).mul(0.7).add(0.3));
  })();
  const m = new THREE.Mesh(g, mat);
  m.name = 'RailYards-ground'; m.receiveShadow = true;
  return m;
}

// ---- a kit: boxes along any direction, in vertex colours ----------------------------------------------------------------
function kit() {
  const pos = [], col = [], idx = [], tones = {};
  const face = (a, b, c, d, hex) => { // counter-clockwise from outside
    const t = (tones[hex] ||= new THREE.Color(hex)), k = pos.length / 3;
    for (const p of [a, b, c, d]) { pos.push(p[0], p[1], p[2]); col.push(t.r, t.g, t.b); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  /** a box from point a to point b ([x, y, z], its middle line), w wide (level) and h high */
  const bar = (a, b, w, h, hex) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[2]);
    let s, u;
    if (L < 1e-4) { s = [w / 2, 0, 0]; u = [0, 0, h / 2]; if (d[1] > 0) u[2] = -h / 2; } else { s = [(-d[2] / L) * w / 2, 0, (d[0] / L) * w / 2]; u = [0, h / 2, 0]; }
    const P = (q, i, j) => [q[0] + s[0] * i + u[0] * j, q[1] + s[1] * i + u[1] * j, q[2] + s[2] * i + u[2] * j];
    face(P(a, 1, 1), P(b, 1, 1), P(b, -1, 1), P(a, -1, 1), hex); face(P(a, -1, -1), P(b, -1, -1), P(b, 1, -1), P(a, 1, -1), hex);
    face(P(a, 1, -1), P(b, 1, -1), P(b, 1, 1), P(a, 1, 1), hex); face(P(b, -1, -1), P(a, -1, -1), P(a, -1, 1), P(b, -1, 1), hex);
    face(P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1), hex); face(P(b, 1, -1), P(b, -1, -1), P(b, -1, 1), P(b, 1, 1), hex);
  };
  /** an upright box: x0..x1, z0..z1, y0..y1 */
  const block = (x0, x1, z0, z1, y0, y1, hex) => {
    face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], hex); face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex);
    face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex); face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex);
    face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex); face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex);
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  return { face, bar, block, geometry, get n() { return idx.length; } };
}

// ---- the real tracks: every route sampled each 2 m, a stretch another route already laid left out -----------------------
function uniqueTracks(routes, bed) {
  const seen = new Map(), key = (x, z) => Math.floor(x / 3) * 100003 + Math.floor(z / 3), out = [];
  const q = new THREE.Vector2();
  for (const r of routes) {
    let cur = null; const mine = [];
    const flush = () => { if (cur && cur.length > 3) out.push(cur); cur = null; };
    for (let s = 0; s <= r.length; s += 2) {
      const i = Math.min(r.lift.length - 1, Math.round(s / 2));
      r.sample(s, q);
      if (r.lift[i] <= RAIL_LOW + 0.004 && !r.level?.[i]) { flush(); continue; }
      const x = q.x, z = q.y, P = { x, z, y: r.yAt(s) };
      if (bed(x, z) !== null) { flush(); continue; }
      let near = false;
      const cx = Math.floor(x / 3), cz = Math.floor(z / 3);
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) for (const p of seen.get((cx + a) * 100003 + cz + b) || []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 1.1) { near = true; break; }
      if (near) { if (cur) { cur.push(P); flush(); } } else { (cur ||= []).push(P); mine.push(P); }
    }
    flush();
    for (const p of mine) { const k = key(p.x, p.z); (seen.get(k) || seen.set(k, []).get(k)).push(p); }
  }
  for (const t of out) dress(t);
  return out;
}
function dress(t) { // unit direction (dx, dz), distance along
  let c = 0;
  t.forEach((p, i) => {
    const a = t[Math.max(0, i - 1)], b = t[Math.min(t.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.dx = (b.x - a.x) / l; p.dz = (b.z - a.z) / l;
    if (i) c += Math.hypot(p.x - t[i - 1].x, p.z - t[i - 1].z);
    p.s = c;
  });
  return t;
}

function bedMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = Fn(() => {
    const p = uv(), al = p.x, ac = p.y;
    const fa = fwidth(al), fc = max(fwidth(ac), 0.01), far = smoothstep(0.03, 0.2, max(fa, fc));
    let c = ballastColor(vec2(al, ac), far).mul(vec3(1.0, 0.97, 0.95));
    // concrete sleepers every 0.68 m, half sunk in the stones; far off they become their average
    const d = abs(fract(al.div(0.68)).sub(0.5)).mul(0.68);
    const across = float(1).sub(smoothstep(float(1.27).sub(fc), float(1.27).add(fc), abs(ac)));
    const one = float(1).sub(smoothstep(float(0.125).sub(fa.mul(0.6)), float(0.125).add(fa.mul(0.6)), d));
    const sl = mix(one, float(0.37), smoothstep(0.18, 0.5, fa)).mul(across);
    c = mix(c, vec3(0.25, 0.235, 0.21).mul(hash2(vec2(al.div(0.68), 3)).mul(mix(0.25, 0.0, far)).add(0.85)), sl.mul(0.9));
    // brake dust and rust beside the rails
    const rust = float(1).sub(smoothstep(0.05, 0.4, abs(abs(ac).sub(GAUGE / 2))));
    return mix(c, vec3(0.11, 0.062, 0.038), rust.mul(0.5));
  })();
  return m;
}
function railMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.38, metalness: 0.55 });
  const out = attribute('railSide', 'vec3'), top = attribute('railTop', 'float');
  // at least ~1 pixel wide: `grow` is how far each side moves out at this distance
  const HALF = 0.037;
  const halfAt = (dist) => max(float(HALF), dist.mul(0.00062));
  m.positionNode = positionLocal.add(out.mul(halfAt(length(cameraPosition.sub(positionLocal))).sub(HALF)));
  const cover = float(HALF).div(halfAt(length(cameraPosition.sub(positionWorld)))); // how much of that pixel is really rail
  m.colorNode = mix(vec3(0.125, 0.10, 0.085), mix(vec3(0.13, 0.075, 0.05), vec3(0.5, 0.51, 0.53), top), smoothstep(0.05, 0.9, cover));
  m.metalnessNode = cover.mul(top).mul(0.6);
  return m;
}
// a track's points thinned to the ones that matter: every 12 m where it runs straight and even, closer on bends and slopes
function thin(t) {
  const out = [t[0]];
  let k = 0;
  for (let i = 2; i < t.length; i++) {
    const a = t[k], b = t[i];
    let far = b.s - a.s > 12;
    for (let j = k + 1; j < i && !far; j++) {
      const p = t[j], u = (p.s - a.s) / (b.s - a.s || 1);
      far = Math.hypot(a.x + (b.x - a.x) * u - p.x, a.z + (b.z - a.z) * u - p.z) > 0.03 || Math.abs(a.y + (b.y - a.y) * u - p.y) > 0.025
        || Math.abs(yardLift(p.x, p.z) - yardLift(a.x, a.z)) > 0.04;
    }
    if (far) { out.push(t[i - 1]); k = i - 1; }
  }
  out.push(t[t.length - 1]);
  return out;
}
function buildTrackMeshes(full, name, mats, group) {
  const tracks = full.map(thin);
  const pos = [], uvs = [], idx = [], rp = [], ro = [], rt = [], ri = [];
  tracks.forEach((t, ti) => {
    const drop = 0.15 + (ti % 6) * 0.006; // (beds that meet at points lie a few mm apart)
    const base = pos.length / 3;
    t.forEach((p) => {
      const nx = -p.dz, nz = p.dx, yb = p.y - drop;
      for (const [o, y] of [[-2.35, null], [-1.62, yb], [1.62, yb], [2.35, null]]) {
        const x = p.x + nx * o, z = p.z + nz * o;
        pos.push(x, y ?? Math.min(yb - 0.02, terrainHeight(x, z) + yardLift(x, z) - 0.06), z);
        uvs.push(p.s, o);
      }
    });
    for (let i = 0; i + 1 < t.length; i++) for (let k = 0; k < 3; k++) { const a = base + i * 4 + k, b = a + 4; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    for (const sd of [-GAUGE / 2, GAUGE / 2]) for (let i = 0; i + 1 < t.length; i++) {
      const A = t[i], B = t[i + 1], pt = (p, o, y) => [p.x - p.dz * (sd + o), p.y + y, p.z + p.dx * (sd + o)];
      const put = (p, o, y, s, tp) => { rp.push(...pt(p, o, y)); ro.push(-p.dz * s, 0, p.dx * s); rt.push(tp); };
      const w = 0.037;
      for (const [o0, y0, o1, y1, s0, s1, tp] of [[-w, 0, w, 0, -1, 1, 1], [w, 0, w, -0.17, 1, 1, 0], [-w, -0.17, -w, 0, -1, -1, 0]]) {
        const k = rp.length / 3;
        put(A, o0, y0, s0, tp); put(B, o0, y0, s0, tp); put(A, o1, y1, s1, tp); put(B, o1, y1, s1, tp);
        ri.push(k, k + 2, k + 1, k + 2, k + 3, k + 1);
      }
    }
  });
  if (!idx.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  const h = new THREE.BufferGeometry();
  h.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); h.setAttribute('railSide', new THREE.Float32BufferAttribute(ro, 3)); h.setAttribute('railTop', new THREE.Float32BufferAttribute(rt, 1)); h.setIndex(ri); h.computeVertexNormals();
  const b = new THREE.Mesh(g, mats.bed), r = new THREE.Mesh(h, mats.rail);
  b.name = `RailYards-beds-${name}`; r.name = `RailYards-rails-${name}`;
  b.receiveShadow = r.receiveShadow = true;
  group.add(b, r);
}

// ---- sidings beside the northernmost Jolimont tracks, with trains stabled on them ------------------------------------------
function buildSidings(tracks, clear) {
  // the northernmost track through x = 300: the one whose z there is least
  const at = (t, x) => t.find((p) => Math.abs(p.x - x) < 1.2);
  const north = tracks.filter((t) => at(t, 300) && at(t, 440)).sort((a, b) => at(a, 300).z - at(b, 300).z)[0];
  if (!north) return [];
  const p0 = north[0].x < north[north.length - 1].x ? north : [...north].reverse(), out = [];
  for (const off of [7.5, 13]) for (const [xa, xb] of [[283, 446], [508, 676]]) {
    let run = [];
    const best = [];
    for (const p of p0) {
      const s = p.dx < 0 ? -1 : 1, x = p.x + p.dz * s * off, z = p.z - p.dx * s * off;
      const ok = x > xa && x < xb && inYard(x, z) && streetGap(x, z) > 4 && clear(x, z, 2.4);
      if (ok) run.push({ x, z, y: terrainHeight(x, z) + RAIL_TOP });
      if (!ok || p === p0[p0.length - 1]) { if (run.length > best.length) { best.length = 0; best.push(...run); } run = []; }
    }
    if (best.length > 26) { // even out the ground's bumps along the siding
      const y = best.map((_, i) => { let s = 0, n = 0; for (let k = -6; k <= 6; k++) if (best[i + k]) { s += best[i + k].y; n++; } return s / n; });
      best.forEach((p, i) => { p.y = y[i]; });
      out.push(dress(best));
    }
  }
  return out;
}

/** Everything in the yards. routes: js/trains.js' (with their rail heights and `lift`), bed: the rail bridges' deck height
 *  at (x, z) or null, colliders: the city's (sidings and masts keep clear of them), blocked(x, z): on a platform */
export function createRailYards({ scene, routes, bed, colliders = [], blocked = () => false }) {
  const group = new THREE.Group();
  group.name = 'RailYards';
  scene.add(group);
  group.add(buildGround());
  const within = (c, a, b, d, e) => c.maxX > a && c.minX < b && c.maxZ > d && c.minZ < e;
  const solid = colliders.filter((c) => (within(c, -620, 1560, 200, 1520) || within(c, -2150, -1200, -2600, -200)) && !c.bridge && c.maxY - (c.minY || 0) > 1);
  const clear = (x, z, r) => !solid.some((c) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
  const tracks = uniqueTracks(routes, bed);
  const spencer = spencerSidings(tracks, clear, dress);
  const sidings = [...buildSidings(tracks, clear), ...spencer];
  const mats = { bed: bedMaterial(), rail: railMaterial() };
  const HALVES = ['west', 'east', 'north'], halfX = (x) => (x < -900 ? 'north' : x < 0 ? 'west' : 'east');
  const half = (t) => halfX(t[Math.floor(t.length / 2)].x);
  const steel = { west: kit(), east: kit(), north: kit() }, wires = { west: [], east: [], north: [] }, lamps = { west: kit(), east: kit(), north: kit() };
  const mine = [];
  const all = [...tracks, ...sidings];
  for (const h of HALVES) buildTrackMeshes(all.filter((t) => half(t) === h), h, mats, group);

  // buffer stops at the sidings' ends
  for (const t of sidings) for (const [p, s] of [[t[0], 1], [t[t.length - 1], -1]]) {
    const K = steel[half(t)], P = (a, o, y) => [p.x + p.dx * s * a - p.dz * o, p.y + y, p.z + p.dz * s * a + p.dx * o];
    for (const o of [-0.72, 0.72]) { K.bar(P(0.4, o, -0.1), P(0.4, o, 1.1), 0.16, 0.16, 0xb8342a); K.bar(P(1.9, o, 0), P(0.4, o, 0.95), 0.12, 0.12, 0xb8342a); }
    K.bar(P(0.4, -1.1, 0.95), P(0.4, 1.1, 0.95), 0.2, 0.34, 0xe8e4da);
  }

  // ---- gantries: across the tracks every ~48 m. The lines followed: one long track per yard
  const cell = new Map(), ck = (x, z) => Math.floor(x / 12) * 100003 + Math.floor(z / 12);
  all.forEach((t, ti) => t.forEach((p, i) => { const k = ck(p.x, p.z); (cell.get(k) || cell.set(k, []).get(k)).push([ti, i]); }));
  const near = (x, z) => { const o = [], cx = Math.floor(x / 12), cz = Math.floor(z / 12); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) o.push(...(cell.get((cx + a) * 100003 + cz + b) || [])); return o; };
  const hung = all.map(() => []); // per track: the places its wires hang from: { i, y }
  const GREY = 0x6d7478, DARK = 0x3a4044;
  let signalN = 0;
  const lead = [];
  for (const t of [...tracks].sort((a, b) => b.length - a.length)) for (let i = 8; i < t.length - 4; i += 24) {
    const p = t[i];
    if (inYard(p.x, p.z) && !lead.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 40 || (Math.abs((q.x - p.x) * p.dx + (q.z - p.z) * p.dz) < 30 && Math.hypot(q.x - p.x, q.z - p.z) < 95))) lead.push(p);
  }
  for (const c of lead) {
    const nx = -c.dz, nz = c.dx;
    if (c.x > -100 && c.x < 290) continue; // (under the covered ends)
    // the tracks this gantry spans, by their offset across
    const cross = [];
    for (let o = -72; o <= 72; o += 1) {
      const x = c.x + nx * o, z = c.z + nz * o;
      for (const [ti, i] of near(x, z)) {
        const p = all[ti][i], a = (p.x - c.x) * c.dx + (p.z - c.z) * c.dz, b = (p.x - c.x) * nx + (p.z - c.z) * nz;
        if (Math.abs(a) < 1.05 && Math.abs(b - o) < 1 && Math.abs(p.dx * c.dx + p.dz * c.dz) > 0.8 && !cross.some((q) => q.ti === ti)) cross.push({ ti, i, b, y: p.y });
      }
    }
    cross.sort((a, b) => a.b - b.b);
    if (!cross.length) continue;
    // legs outside the outermost tracks and wherever there's room between two
    const at = (b) => ({ b, x: c.x + nx * b, z: c.z + nz * b });
    const legs = [at(cross[0].b - 3)];
    for (let k = 0; k + 1 < cross.length; k++) { const g = cross[k + 1].b - cross[k].b, m = at((cross[k].b + cross[k + 1].b) / 2); if (g > 5.6 && !blocked(m.x, m.z) && m.b - legs[legs.length - 1].b > 7) legs.push(m); }
    const last = at(cross[cross.length - 1].b + 3);
    legs.push(last);
    const ok = legs.filter((l) => streetGap(l.x, l.z) > 1.2 && clear(l.x, l.z, 0.4) && !blocked(l.x, l.z));
    if (ok.length < 2 || ok[ok.length - 1].b < cross[0].b) continue;
    const h = halfX(c.x), K = steel[h];
    const ground = (l) => terrainHeight(l.x, l.z);
    const topY = (l) => l.top;
    for (const l of ok) l.top = ground(l) + 7.6;
    for (const l of ok) {
      K.bar([l.x, ground(l) - 0.3, l.z], [l.x, topY(l) + 0.35, l.z], 0.26, 0.26, GREY);
      K.block(l.x - 0.4, l.x + 0.4, l.z - 0.4, l.z + 0.4, ground(l) - 0.3, ground(l) + 0.62, 0x8c8983);
      mine.push({ minX: l.x - 0.4, maxX: l.x + 0.4, minZ: l.z - 0.4, maxZ: l.z + 0.4, minY: ground(l) - 1, maxY: topY(l) });
    }
    const beamAt = (b) => { // the beam's middle at offset b, and its height there
      let k = 0; while (k + 2 < ok.length && ok[k + 1].b < b) k++;
      const A = ok[k], B = ok[k + 1], t = Math.max(0, Math.min(1, (b - A.b) / (B.b - A.b)));
      return A.top + (B.top - A.top) * t;
    };
    for (let k = 0; k + 1 < ok.length; k++) {
      const A = ok[k], B = ok[k + 1], n = Math.max(2, Math.round((B.b - A.b) / 1.8));
      K.bar([A.x, A.top + 0.3, A.z], [B.x, B.top + 0.3, B.z], 0.14, 0.12, GREY); K.bar([A.x, A.top - 0.3, A.z], [B.x, B.top - 0.3, B.z], 0.14, 0.12, GREY);
      for (let j = 0; j < n; j++) { const f = (u, s) => [A.x + (B.x - A.x) * u, A.top + (B.top - A.top) * u + s * 0.3, A.z + (B.z - A.z) * u]; K.bar(f(j / n, j % 2 ? 1 : -1), f((j + 1) / n, j % 2 ? -1 : 1), 0.07, 0.07, GREY); }
    }
    const b0 = ok[0].b, b1 = ok[ok.length - 1].b;
    for (const q of cross) {
      if (q.b < b0 || q.b > b1) continue;
      const x = c.x + nx * q.b, z = c.z + nz * q.b, by = beamAt(q.b) - 0.36, hang = q.y + 6.15;
      if (by > hang) K.bar([x, hang - 0.1, z], [x, by, z], 0.07, 0.07, DARK);
      K.block(x - 0.09, x + 0.09, z - 0.09, z + 0.09, hang - 0.32, hang - 0.08, 0x6b3b2a); // the insulator
      K.bar([x + nx * 0.9, q.y + 5.35, z + nz * 0.9], [x, q.y + 5.35, z], 0.04, 0.04, DARK); // the steady arm
      hung[q.ti].push({ i: q.i, y: hang - 0.3 });
      if (++signalN % 3 === 0) { // a signal beside the track, hung from the beam
        const sx = x + nx * 1.75, sz = z + nz * 1.75, sy = by - 0.1, f = signalN % 2 ? 1 : -1, F = 0.16;
        if (q.b + 1.75 > b1) continue;
        K.bar([sx, sy - 0.2, sz], [sx, sy + 0.1, sz], 0.08, 0.08, DARK);
        K.bar([sx - c.dx * 0.14, sy - 0.75, sz - c.dz * 0.14], [sx + c.dx * 0.14, sy - 0.75, sz + c.dz * 0.14], 0.46, 1.1, 0x15181a);
        const L = lamps[h];
        for (const [dy, hex, on] of [[-0.45, 0xff2a1a, signalN % 4 !== 0], [-0.78, 0xffb020, false], [-1.1, 0x23ff7a, signalN % 4 === 0]]) {
          const e = (u, v) => [sx + c.dx * f * F + nx * u, sy + dy + v, sz + c.dz * f * F + nz * u], r = 0.1;
          const quad = [e(-r, -r), e(r, -r), e(r, r), e(-r, r)];
          if (f * 1 > 0) quad.reverse();
          L.face(...quad, on ? hex : 0x201a18);
        }
      }
    }
  }
  // ---- the wires: a contact wire level over the track, a catenary sagging to it between gantries, droppers joining them
  all.forEach((t, ti) => {
    const H = hung[ti].sort((a, b) => a.i - b.i), W = wires[half(t)];
    for (let k = 0; k + 1 < H.length; k++) {
      const A = H[k], B = H[k + 1], len = t[B.i].s - t[A.i].s;
      if (len > 130 || len < 6) continue;
      let prev = null;
      for (let i = A.i; i <= B.i; i += 2) {
        const j = Math.min(B.i, i), p = t[j], u = (p.s - t[A.i].s) / len, off = (4 * u * (1 - u));
        const c = [p.x, p.y + 5.35, p.z], m = [p.x, Math.max(p.y + 5.5, p.y + 5.82 - off * 0.4), p.z];
        if (prev) { W.push(...prev.c, ...c, ...prev.m, ...m); if (((j - A.i) / 2) % 2 === 0) W.push(...c, ...m); }
        prev = { c, m };
      }
    }
  });

  const filled = fillSpencer({ sidings: spencer, K: steel.north, L: lamps.north, solids: mine });

  const glass = kit(); // the concourse's windows, lit from inside after dark
  buildEnds({ steel, lamps, mine, glass });

  const body = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1 });
  const lit = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  const wire = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false });
  wire.colorNode = color(0x1b1d1f);
  wire.opacityNode = smoothstep(260, 40, length(cameraPosition.sub(positionWorld))).mul(0.85); // (a line is always a pixel wide: it fades instead of crawling)
  for (const h of HALVES) {
    if (steel[h].n) { const m = new THREE.Mesh(steel[h].geometry(), body); m.name = `RailYards-steel-${h}`; m.castShadow = m.receiveShadow = true; group.add(m); }
    if (lamps[h].n) { const m = new THREE.Mesh(lamps[h].geometry(), lit); m.name = `RailYards-lamps-${h}`; group.add(m); }
    if (wires[h].length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires[h], 3));
      const m = new THREE.LineSegments(g, wire); m.name = `RailYards-wires-${h}`; group.add(m);
    }
  }
  {
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.2 });
    mat.emissiveNode = color(0xffc87a).mul(smoothstep(0.45, 1.1, cityUniforms.uInteriorGlow)).mul(0.75);
    const m = new THREE.Mesh(glass.geometry(), mat); m.name = 'RailYards-glass'; m.receiveShadow = true; group.add(m);
  }
  // ---- the stabled trains: where each car stands (js/trains.js draws them with its own models)
  const stabled = [];
  for (const t of sidings) {
    if (t.spencer && t.use !== 'train') continue; // (freight, or an empty road)
    const from = t.from || 5, L = t[t.length - 1].s, n = Math.min(6, Math.floor((L - from - 3) / 23.4));
    const pt = (s) => { let i = 0; while (i + 2 < t.length && t[i + 1].s < s) i++; const A = t[i], B = t[i + 1], u = (s - A.s) / (B.s - A.s || 1); return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, z: A.z + (B.z - A.z) * u }; };
    if (n < 3) continue;
    for (let k = 0; k < n; k++) {
      const s = from + 23.4 * (k + 0.5), a = pt(s + 8.7), b = pt(s - 8.7), yaw = Math.atan2(a.x - b.x, a.z - b.z), end = k === 0 || k === n - 1;
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, yaw: yaw + (k === 0 ? Math.PI : 0), pitch: -Math.atan2(a.y - b.y, 17.4) * (k === 0 ? -1 : 1), cab: end };
      stabled.push(c);
      const cs = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw)), ex = 1.55 * cs + 11.6 * sn, ez = 1.55 * sn + 11.6 * cs;
      mine.push({ minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez, minY: c.y - 1, maxY: c.y + 3.9, obb: { cx: c.x, cz: c.z, hx: 1.55, hz: 11.6, cs: Math.cos(yaw), sn: Math.sin(yaw) } });
    }
  }
  return { group, colliders: mine, stabled, stats: { tracks: tracks.length, sidings: sidings.length, gantries: lead.length, spencer: { sidings: spencer.length, ...filled } } };
}

// ---- the covered ends -------------------------------------------------------------------------------------------------------
// Trains leave the map's data at Swanston St and by Federation Square. In the open they blinked out of the air; now each
// line runs in under a roof first: the station's concourse (cream, over the platforms' ends) and a road deck in concrete.
function buildEnds({ steel, lamps, mine, glass }) {
  const wall = (x0, x1, z0, z1, y0, y1) => mine.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: y0, maxY: y1 });
  { // the concourse: x -96 to -62, from the station's back wall to the river side
    const K = steel.west, L = lamps.west, x0 = -96, x1 = -62, z0 = 281, z1 = 355, y = 10.3, CREAM = 0xe6dcc0, OCH = 0xc99a4a, GLASS = 0x2a3640;
    K.block(x0, x1, z0, z1, y, y + 0.9, 0x77736b); // the floor over the tracks
    K.block(x0, -71.4, 262.4, z0, y, y + 0.9, 0x77736b); // (and over the two tracks that run in under the dome)
    K.block(x0 - 0.35, x0, 262.4, z1 + 0.35, y - 0.55, y + 1.5, 0x24483b); // the fascia facing down the platforms
    // the hall on it: glazed between cream piers under a flat roof
    const hx0 = x0 + 2, hx1 = x1 - 0.5, hz0 = z0 + 1, hz1 = z1 - 1, top = y + 5.2;
    glass.block(hx0, hx1, hz0, hz1, y + 0.9, top, GLASS);
    K.block(hx0 - 0.7, hx1 + 0.4, hz0 - 0.4, hz1 + 0.6, top, top + 0.55, CREAM);
    for (let z = hz0; z <= hz1 + 0.01; z += (hz1 - hz0) / 12) for (const x of [hx0, hx1]) K.block(x - 0.2, x + 0.2, z - 0.35, z + 0.35, y + 0.9, top, CREAM);
    for (let x = hx0; x <= hx1 + 0.01; x += (hx1 - hx0) / 5) K.block(x - 0.35, x + 0.35, hz1 - 0.2, hz1 + 0.2, y + 0.9, top, CREAM);
    // the walls down to the ground on the street and river sides, with piers
    const g1 = Math.min(terrainHeight(x1, z0), terrainHeight(x1, z1)) - 1, g2 = Math.min(terrainHeight(x0, z1), terrainHeight(x1, z1)) - 1;
    K.block(x1 - 0.6, x1 - 0.02, z0, z1, g1, y, OCH); wall(x1 - 0.6, x1, z0, z1, g1, top);
    K.block(x0 + 6, x1 - 0.6, z1 - 0.6, z1 - 0.02, g2, y, OCH); wall(x0 + 6, x1, z1 - 0.6, z1, g2, top);
    for (let z = z0 + 0.5; z < z1; z += 8.05) K.block(x1 - 0.1, x1 + 0.22, z - 0.45, z + 0.45, g1, y + 0.9, CREAM);
    for (let x = x0 + 6.6; x < x1; x += 9) K.block(x - 0.45, x + 0.45, z1 - 0.1, z1 + 0.22, g2, y + 0.9, CREAM);
    // tall windows in pairs between the piers, on cream sills, with a bluestone plinth under them
    for (let k = 0; k < 9; k++) for (const o of [2.4, 5.65]) {
      const z = z0 + 0.5 + k * 8.05 + o, g = Math.max(terrainHeight(x1, z), 0) + 2.1;
      if (y - 1 - g < 1.5 || z + 1 > z1) continue;
      K.block(x1 - 0.1, x1 + 0.1, z - 1.15, z + 1.15, g - 0.2, y - 0.95, CREAM); glass.block(x1 - 0.1, x1 + 0.13, z - 0.9, z + 0.9, g, y - 1.2, GLASS);
      for (const m of [-0.3, 0.3]) K.block(x1 - 0.1, x1 + 0.16, z + m - 0.03, z + m + 0.03, g, y - 1.2, CREAM);
      K.block(x1 - 0.1, x1 + 0.16, z - 0.9, z + 0.9, y - 2.4, y - 2.32, CREAM); K.block(x1 - 0.1, x1 + 0.24, z - 1.25, z + 1.25, g - 0.35, g - 0.18, CREAM);
    }
    for (let z = z0; z < z1 - 0.1; z += (z1 - z0) / 12) { const e = z + (z1 - z0) / 12; K.block(x1 - 0.1, x1 + 0.12, z, e, g1, Math.max(terrainHeight(x1, z), terrainHeight(x1, e)) + 1.0, 0x5b5d60); }
    for (let z = hz0 + (hz1 - hz0) / 24; z < hz1; z += (hz1 - hz0) / 12) for (const x of [hx0 - 0.04, hx1 + 0.04]) for (const m of [-1.5, 0, 1.5]) K.block(x - 0.05, x + 0.05, z + m - 0.05, z + m + 0.05, y + 0.9, top, 0x8d8f88);
    K.block(hx0 + 1, hx1 - 1, hz0 + 1.5, hz1 - 1.5, top + 0.55, top + 0.9, 0x5a5f62); // the roof's own covering, and its plant
    for (let z = hz0 + 8; z < hz1 - 6; z += 15) { K.block(-84, -78, z - 2, z + 2, top + 0.9, top + 2.5, 0x8b9094); K.block(-75, -72, z - 1, z + 1, top + 0.9, top + 1.9, 0x9a9fa2); }
    K.block(x1 - 0.1, x1 + 0.3, z0, z1, y - 0.2, y + 0.25, CREAM); K.block(x0 + 6, x1 + 0.3, z1 - 0.1, z1 + 0.3, y - 0.2, y + 0.25, CREAM);
    wall(hx0, x1, z0, z1, y, top + 0.5);
    // lights under it
    for (let x = x0 + 5; x < x1 - 3; x += 9) for (let z = 268; z < z1 - 3; z += 6.5) if (z > z0 || x < -76) L.face([x - 1.4, y - 0.04, z - 0.12], [x + 1.4, y - 0.04, z - 0.12], [x + 1.4, y - 0.04, z + 0.12], [x - 1.4, y - 0.04, z + 0.12], 0xfff2d8);
  }
  { // the deck by Federation Square: x 246 to 281
    const K = steel.east, L = lamps.east, x0 = 246, x1 = 281, z0 = 262, z1 = 346, CONC = 0x98948b, DK = 0x5c5a55;
    let hi = -1e9, lo = 1e9; for (let z = z0; z <= z1; z += 4) for (const x of [x0, x1]) { const h = terrainHeight(x, z); hi = Math.max(hi, h); lo = Math.min(lo, h); }
    const y = hi + 6.9;
    K.block(x0, x1, z0, z1, y, y + 1.1, DK);
    K.block(x0 - 0.15, x1 + 0.3, z0 - 0.3, z1 + 0.3, y + 1.1, y + 1.35, CONC);
    K.block(x1, x1 + 0.4, z0 - 0.3, z1 + 0.3, y - 0.3, y + 2.2, CONC); K.block(x0 - 0.4, x0, z0 - 0.3, z1 + 0.3, y - 0.3, y + 2.2, CONC);
    for (const z of [z0, z1]) { K.block(x0, x1, z - 0.4, z + 0.4, lo - 1, y + 2.2, CONC); wall(x0, x1, z - 0.4, z + 0.4, lo - 1, y + 2.2); }
    K.block(x0 - 0.4, x0 + 0.3, z0, z1, lo - 1, y, CONC); wall(x0 - 0.4, x0 + 0.3, z0, z1, lo - 1, y + 2.2);
    for (let z = z0 + 7; z < z1; z += 7) { K.block(x0 - 0.62, x0 - 0.3, z - 0.3, z + 0.3, lo - 1, y + 1, DK); K.block(x1 + 0.3, x1 + 0.52, z - 0.3, z + 0.3, y - 0.3, y + 2.2, DK); }
    for (let x = x0 + 5; x < x1 - 3; x += 9) for (let z = z0 + 5; z < z1 - 3; z += 7) L.face([x - 1.4, y - 0.04, z - 0.12], [x + 1.4, y - 0.04, z - 0.12], [x + 1.4, y - 0.04, z + 0.12], [x - 1.4, y - 0.04, z + 0.12], 0xfff2d8);
  }
}

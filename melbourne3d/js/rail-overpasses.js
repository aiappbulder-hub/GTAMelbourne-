// The railway's bridges over Melbourne's streets (Melbourne only): Dudley St, Lloyd St and Radcliffe St under the North
// and West Melbourne yards, the Flinders Street Viaduct over Spencer St, Kings Way, William St and Queens Bridge St,
// Jolimont Rd, Punt Rd at Richmond, and Footscray's (Napier, Nicholson, Victoria, Sims and Maribyrnong Sts, Dynon Rd,
// Francis St). Found in the OSM data by tools/melbourne/build-rail-overpasses.mjs (js/rail-overpass-data.js).
//
// The streets stay at grade (traffic, trams, wires and lane paint are drawn at fixed heights over the terrain), so the
// railway goes over them: a ballasted deck on steel plate girders, its soffit CLEAR m over the road (the tram wires
// hang at 5.6 m), concrete parapets, round concrete columns under a headstock wherever the ground is clear of every
// road and footpath, a concrete abutment at each end of the deck, and behind it an embankment between bluestone
// retaining walls that ramps down to the ground (cut short with an end wall where it meets another street or a
// building). Electrified lines get steel portal masts (the wires, a few cm thick, only shimmered); LED battens under
// the girders light the road.
//
// Everything is merged into one mesh per material. createRailOverpasses returns the colliders (oriented boxes, as
// js/bridges.js: the columns, the abutments and embankments, and the decks from their soffit up, for the helicopter).
import * as THREE from 'three/webgpu';
import { Fn, vec2, vec3, float, uv, mix, smoothstep, fract, abs, max, fwidth, floor, sin, dot } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAIL_OVERPASSES, RAIL_STEP } from './rail-overpass-data.js';
import { terrainHeight } from './terrain.js';
import { buildFlindersViaduct } from './flinders-viaduct.js';
import { polygonContains } from './building-collision.js';
import { createFreewayMaterial, createParkLampGlobeMaterial } from './tsl-materials.js';

const CLEAR = 6.2; // soffit over the road
const GIRDER = 1.5; // plate girders' depth
const SLAB = 0.35; // the deck slab on them
const BALLAST = 0.32; // ballast bed over the slab (the embankments' formation too)
const PARAPET = 1.15;
const RAMP = 5; // the embankments fall 1 in RAMP after a level LEVEL m
const LEVEL = 8;
const PIER_EVERY = 16; // m between pier rows on long decks
const RAIL_GAUGE = 1.435; // (Melbourne's broad gauge is 1.6 m: close enough for the look)
const CONCRETE = [0.66, 0.64, 0.6];

// --- Geometry: flat-shaded quads collected per material ----------------------------------------------------------------
function collector() {
  const parts = new Map();
  const get = (key) => parts.get(key) || parts.set(key, { pos: [], nor: [], uv: [], col: [], geos: [] }).get(key);
  // a quad a-b-c-d (any winding: turned to face `want`), uvs per corner
  function quad(key, a, b, c, d, want, uvs = null, col = CONCRETE) {
    const P = get(key);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz);
    if (L < 1e-9) return;
    nx /= L; ny /= L; nz /= L;
    let order = [0, 1, 2, 0, 2, 3];
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { order = [0, 2, 1, 0, 3, 2]; nx = -nx; ny = -ny; nz = -nz; }
    const v = [a, b, c, d], t = uvs || [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const k of order) { P.pos.push(...v[k]); P.nor.push(nx, ny, nz); P.uv.push(...t[k]); P.col.push(...col); }
  }
  // a three.js primitive moved into the world
  function prim(key, geo, m, col = CONCRETE) {
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m);
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(col, i * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    get(key).geos.push(g);
  }
  function build() {
    const out = new Map();
    for (const [key, P] of parts) {
      const list = P.geos.slice();
      if (P.pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(P.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(P.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(P.col, 3));
        list.push(g);
      }
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (geo) out.set(key, geo);
      parts.delete(key); // (the plain lists are large and this scope lives on: let them go)
    }
    return out;
  }
  return { quad, prim, build };
}

// --- Materials -----------------------------------------------------------------------------------------------------------
const hash = (p) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
function ballastMaterial(tracks) {
  // uv: (metres along, metres across from the track's centre); tracks: draw sleepers under the rails
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.colorNode = Fn(() => {
    const p = uv();
    const aa = max(fwidth(p.y), 0.02), fade = smoothstep(0.35, 1.0, aa);
    const grain = hash(floor(p.mul(5.0)));
    const gravel = vec3(0.165, 0.147, 0.128).mul(grain.mul(0.5).add(0.72));
    if (!tracks) return gravel;
    const sleeperPhase = abs(fract(p.x.div(0.66)).sub(0.5)).mul(0.66);
    const sleeper = float(1).sub(smoothstep(0.12, aa.mul(0.8).add(0.12), sleeperPhase)).mul(float(1).sub(smoothstep(1.25, aa.add(1.25), abs(p.y))));
    const conc = vec3(0.27, 0.255, 0.23).mul(grain.mul(0.15).add(0.85)); // concrete sleepers
    return mix(gravel, mix(conc, gravel.mul(0.9), fade.mul(0.7)), sleeper);
  })();
  return mat;
}
function bluestoneMaterial() {
  // uv: (metres along, height): coursed basalt blocks with recessed mortar
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  mat.colorNode = Fn(() => {
    const p = uv();
    const row = floor(p.y.div(0.38));
    const u = p.x.div(0.82).add(row.mul(0.5));
    const id = vec2(floor(u), row);
    const tone = hash(id).mul(0.22).add(0.82);
    const aa = max(fwidth(p.y), 0.01);
    const my = abs(fract(p.y.div(0.38)).sub(0.5)).mul(0.38), mx = abs(fract(u).sub(0.5)).mul(0.82);
    const mortar = max(float(1).sub(smoothstep(0.012, aa.add(0.012), float(0.19).sub(my))), float(1).sub(smoothstep(0.012, aa.add(0.012), float(0.41).sub(mx))));
    const stone = vec3(0.17, 0.17, 0.18).mul(tone).mul(hash(floor(p.mul(9.0))).mul(0.12).add(0.94));
    return mix(stone, vec3(0.3, 0.29, 0.27), mortar.mul(float(1).sub(smoothstep(0.04, 0.12, aa))));
  })();
  return mat;
}

// --- One bundle's frame ------------------------------------------------------------------------------------------------
function frameOf(spec) {
  const f = spec.pts, n = f.length / 2;
  const P = [], D = [], N = [];
  for (let i = 0; i < n; i++) P.push([f[i * 2], f[i * 2 + 1]]);
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    D.push([dx / L, dz / L]);
    N.push([dz / L, -dx / L]); // (the generator's "left" offsets)
  }
  const at = (i, t) => [P[i][0] + N[i][0] * t, P[i][1] + N[i][1] * t];
  return { P, D, N, n, at };
}

function pointInCollider(c, x, z) {
  if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) return false;
  if (c.polygon) return polygonContains(c.polygon, x, z);
  if (c.obb) {
    const o = c.obb, dx = x - o.cx, dz = z - o.cz;
    return Math.abs(dx * o.cs - dz * o.sn) <= o.hx && Math.abs(dx * o.sn + dz * o.cs) <= o.hz;
  }
  return true;
}

function buildBundle(spec, C, colliders, worldColliders) {
  const F = frameOf(spec);
  const { P, D, N, n, at } = F;
  const tr = spec.tracks, half = (tr[tr.length - 1] - tr[0]) / 2 + 2.4;
  const clear = [...spec.clear].map((ch) => ch === '1');
  const [d0, d1] = spec.deck;
  const electric = !/ARTC|Standard Gauge/i.test(spec.rail);
  const prof = []; // [x, z, rail-top y] of every track's bed on the deck and the embankments (js/trains.js rides on it)

  // the ground under each sample (the highest of the centre and both edges)
  const ground = P.map((_, i) => Math.max(...[-half, 0, half].map((t) => terrainHeight(...at(i, t)))));
  const groundAt = (i, t) => terrainHeight(...at(i, t));

  // buildings in the way: any big solid over the formation (its width at 5 points) at the deck's height
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const near = worldColliders.filter((c) => c.maxX > x0 - half && c.minX < x1 + half && c.maxZ > z0 - half && c.minZ < z1 + half
    && (c.polygon || Math.max(c.maxX - c.minX, c.maxZ - c.minZ) > 3) && (c.maxY ?? 99) - (c.minY ?? 0) > 2.5 && !c.curb);
  const occupied = P.map((_, i) => {
    for (const t of [-half, -half / 2, 0, half / 2, half]) {
      const [x, z] = at(i, t);
      if (near.some((c) => pointInCollider(c, x, z) && (c.maxY ?? 99) > ground[i] + 3)) return true;
    }
    return false;
  });

  // the deck's soffit: CLEAR over the highest ground within 16 m, smoothed
  const soff = new Array(n).fill(0);
  for (let i = d0; i <= d1; i++) {
    let m = -Infinity;
    for (let k = Math.max(d0, i - 8); k <= Math.min(d1, i + 8); k++) m = Math.max(m, ground[k]);
    soff[i] = m + CLEAR;
  }
  for (let pass = 0; pass < 2; pass++) {
    const s = soff.slice();
    for (let i = d0; i <= d1; i++) {
      let sum = 0, cnt = 0;
      for (let k = Math.max(d0, i - 4); k <= Math.min(d1, i + 4); k++) { sum += s[k]; cnt++; }
      soff[i] = Math.max(sum / cnt, ground[i] + CLEAR);
    }
  }
  const slabTop = (i) => soff[i] + GIRDER + SLAB;

  // a swept box along samples i..j between offsets ta < tb, bottom lo(i), top hi(i); faces: top, bottom, sides, ends
  function sweep(key, i, j, ta, tb, lo, hi, faces = {}, col = CONCRETE) {
    const k = { top: key, bottom: key, sides: key, ends: key, ...faces };
    for (let q = i; q < j; q++) {
      const a0 = at(q, ta), b0 = at(q, tb), a1 = at(q + 1, ta), b1 = at(q + 1, tb);
      const s0 = q * RAIL_STEP, s1 = (q + 1) * RAIL_STEP;
      const n0 = N[q];
      if (k.top) C.quad(k.top, [a0[0], hi(q), a0[1]], [b0[0], hi(q), b0[1]], [b1[0], hi(q + 1), b1[1]], [a1[0], hi(q + 1), a1[1]], [0, 1, 0], [[s0, ta], [s0, tb], [s1, tb], [s1, ta]], col);
      if (k.bottom) C.quad(k.bottom, [a0[0], lo(q), a0[1]], [b0[0], lo(q), b0[1]], [b1[0], lo(q + 1), b1[1]], [a1[0], lo(q + 1), a1[1]], [0, -1, 0], [[s0, ta], [s0, tb], [s1, tb], [s1, ta]], col);
      if (k.sides) {
        C.quad(k.sides, [a0[0], lo(q), a0[1]], [a1[0], lo(q + 1), a1[1]], [a1[0], hi(q + 1), a1[1]], [a0[0], hi(q), a0[1]], [-n0[0], 0, -n0[1]], [[s0, lo(q)], [s1, lo(q + 1)], [s1, hi(q + 1)], [s0, hi(q)]], col);
        C.quad(k.sides, [b0[0], lo(q), b0[1]], [b1[0], lo(q + 1), b1[1]], [b1[0], hi(q + 1), b1[1]], [b0[0], hi(q), b0[1]], [n0[0], 0, n0[1]], [[s0, lo(q)], [s1, lo(q + 1)], [s1, hi(q + 1)], [s0, hi(q)]], col);
      }
    }
    if (k.ends) for (const [q, sgn] of [[i, -1], [j, 1]]) {
      const a = at(q, ta), b = at(q, tb), d = D[q];
      C.quad(k.ends, [a[0], lo(q), a[1]], [b[0], lo(q), b[1]], [b[0], hi(q), b[1]], [a[0], hi(q), a[1]], [d[0] * sgn, 0, d[1] * sgn], [[ta, lo(q)], [tb, lo(q)], [tb, hi(q)], [ta, hi(q)]], col);
    }
  }
  // an oriented box collider over samples i..j, offsets ta..tb, from y0 to y1
  function collide(i, j, ta, tb, y0, y1, kind, pad = 0.1) {
    const m = (i + j) / 2, mi = Math.floor(m), d = D[mi];
    const pa = at(i, (ta + tb) / 2), pb = at(j, (ta + tb) / 2);
    const cx = (pa[0] + pb[0]) / 2, cz = (pa[1] + pb[1]) / 2;
    const hz = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) / 2 + pad, hx = (tb - ta) / 2;
    const ex = Math.abs(d[1]) * hx + Math.abs(d[0]) * hz, ez = Math.abs(d[0]) * hx + Math.abs(d[1]) * hz;
    colliders.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: y0, maxY: y1, obb: { cx, cz, hx, hz, cs: d[1], sn: d[0] }, railBridge: spec.name, kind });
  }
  // a box centred on sample i (fractional offsets along with ds), across t, its own size across/along
  function boxAt(key, i, t, ds, y0, y1, w, len, col) {
    const d = D[i], [x, z] = at(i, t);
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(d[0], d[1])).setPosition(x + d[0] * ds, (y0 + y1) / 2, z + d[1] * ds);
    C.prim(key, new THREE.BoxGeometry(w, y1 - y0, len), m, col);
  }

  // --- the deck, in runs of samples free of buildings -----------------------------------------------------------------
  const runs = [];
  for (let i = d0; i <= d1; i++) {
    if (occupied[i]) continue;
    let j = i;
    while (j + 1 <= d1 && !occupied[j + 1]) j++;
    if (j > i) runs.push([i, j]);
    i = j;
  }
  const girderTs = [];
  const nG = Math.max(3, Math.round((half * 2) / 3.2) + 1);
  for (let g = 0; g < nG; g++) girderTs.push(-half + 0.25 + ((half * 2 - 0.5) * g) / (nG - 1));
  for (const [i, j] of runs) {
    const lo = (q) => soff[q], gTop = (q) => soff[q] + GIRDER, top = (q) => slabTop(q);
    // the slab (its underside the soffit between the girders), the ballast bed, the parapets with a coping
    sweep('concrete', i, j, -half, half, gTop, top, { top: null });
    sweep('ballast', i, j, -half + 0.35, half - 0.35, top, (q) => top(q) + BALLAST, { bottom: null, ends: null });
    for (const s of [-1, 1]) {
      const ta = s < 0 ? -half : half - 0.3, tb = s < 0 ? -half + 0.3 : half;
      sweep('concrete', i, j, ta, tb, top, (q) => top(q) + PARAPET, { bottom: null });
      sweep('concrete', i, j, s < 0 ? -half - 0.08 : half - 0.38, s < 0 ? -half + 0.38 : half + 0.08, (q) => top(q) + PARAPET, (q) => top(q) + PARAPET + 0.12, { bottom: null });
    }
    // the plate girders: deep webs with a bottom flange; the outer two are the fascia, with stiffeners every 4 m
    for (const [g, t] of girderTs.entries()) {
      const outer = g === 0 || g === girderTs.length - 1;
      sweep('steel', i, j, t - (outer ? 0.12 : 0.08), t + (outer ? 0.12 : 0.08), lo, gTop, { top: null });
      sweep('steel', i, j, t - 0.32, t + 0.32, lo, (q) => lo(q) + 0.07, { top: null });
      if (outer) for (let q = i; q <= j; q += 2) boxAt('steel', q, t + (g === 0 ? -0.16 : 0.16), 0, soff[q] + 0.07, gTop(q) - 0.05, 0.12, 0.16);
    }
    // the tracks: a sleeper bed and two rails each
    for (const c of tr) {
      const tc = c - (tr[0] + tr[tr.length - 1]) / 2;
      for (let q = i; q <= j; q++) { const pt = at(q, tc); prof.push([pt[0], pt[1], top(q) + BALLAST + 0.02]); }
      for (let q = i; q < j; q++) {
        const a0 = at(q, tc - 1.3), b0 = at(q, tc + 1.3), a1 = at(q + 1, tc - 1.3), b1 = at(q + 1, tc + 1.3);
        const y0 = top(q) + BALLAST + 0.02, y1 = top(q + 1) + BALLAST + 0.02, s0 = q * RAIL_STEP, s1 = s0 + RAIL_STEP;
        C.quad('sleepers', [a0[0], y0, a0[1]], [b0[0], y0, b0[1]], [b1[0], y1, b1[1]], [a1[0], y1, a1[1]], [0, 1, 0], [[s0, -1.3], [s0, 1.3], [s1, 1.3], [s1, -1.3]]);
      }
      for (const r of [-RAIL_GAUGE / 2, RAIL_GAUGE / 2]) sweep('rail', i, j, tc + r - 0.04, tc + r + 0.04, (q) => top(q) + BALLAST + 0.02, (q) => top(q) + BALLAST + 0.18, { bottom: null });
    }
    // the deck's collider, from its soffit up (cars pass under; a helicopter can't fly through)
    for (let q = i; q < j; q += 4) {
      const e = Math.min(j, q + 4);
      collide(q, e, -half, half, Math.min(soff[q], soff[e]), Math.max(top(q), top(e)) + PARAPET + 0.2, 'deck');
    }
    // overhead masts: steel portals across the deck every ~44 m on the electrified lines
    if (electric) for (let q = i + 3; q <= j - 3; q += 22) {
      const y = top(q) + BALLAST;
      for (const s of [-1, 1]) boxAt('steel', q, s * (half - 0.15), 0, top(q), y + 7.2, 0.3, 0.3);
      boxAt('steel', q, 0, 0, y + 6.7, y + 7.0, half * 2, 0.25);
      for (const c of tr) boxAt('steel', q, c - (tr[0] + tr[tr.length - 1]) / 2, 0, y + 5.5, y + 6.7, 0.06, 0.06); // droppers
    }
  }
  // --- supports: pier rows on clear ground under the deck, abutments at the deck's ends -----------------------------------
  const deckAt = (i) => runs.some(([a, b]) => i >= a && i <= b);
  const piers = [];
  let last = d0;
  for (let i = d0 + 1; i < d1; i++) {
    if (!clear[i] || occupied[i] || !deckAt(i) || (d1 - i) * RAIL_STEP < 6) continue;
    // next to a road (the sample on one side is not clear), or every PIER_EVERY m
    const edge = !clear[i - 1] || !clear[i + 1];
    if ((edge && (i - last) * RAIL_STEP > 6) || (i - last) * RAIL_STEP >= PIER_EVERY) { piers.push(i); last = i; }
  }
  const nCol = Math.max(2, Math.round((half * 2 - 2) / 6) + 1);
  for (const i of piers) {
    const capLo = soff[i] - 1.1;
    boxAt('concrete', i, 0, 0, capLo, soff[i], half * 2 - 0.4, 1.5); // the headstock
    for (let k = 0; k < nCol; k++) {
      const t = -half + 1.2 + ((half * 2 - 2.4) * k) / (nCol - 1), g = groundAt(i, t) - 0.6;
      const [x, z] = at(i, t);
      C.prim('concrete', new THREE.CylinderGeometry(0.55, 0.55, capLo - g, 16), new THREE.Matrix4().makeTranslation(x, (capLo + g) / 2, z));
      colliders.push({ minX: x - 0.6, maxX: x + 0.6, minZ: z - 0.6, maxZ: z + 0.6, minY: g, maxY: capLo, obb: { cx: x, cz: z, hx: 0.6, hz: 0.6, cs: 1, sn: 0 }, railBridge: spec.name, kind: 'pier' });
    }
  }
  // lights under the deck, over the road and footpaths: LED battens on the girders' flanges, every 8 m
  for (const [i, j] of runs) for (let q = i; q <= j; q += 4) {
    if (clear[q]) continue;
    for (const t of girderTs.slice(1, -1).filter((_, k) => k % 3 === 1)) boxAt('lamp', q, t, 0, soff[q] - 0.1, soff[q] - 0.02, 0.22, 1.4);
  }

  // --- abutments and embankments, out from each end of the deck ------------------------------------------------------
  for (const [end, dir] of [[d0, -1], [d1, 1]]) {
    if (occupied[end] || !deckAt(end)) continue;
    const topAt = new Map();
    const y0 = slabTop(end);
    topAt.set(end, y0);
    let q = end;
    while (true) {
      const nq = q + dir;
      if (nq < 0 || nq >= n || !clear[nq] || occupied[nq]) break;
      const dist = Math.abs(nq - end) * RAIL_STEP;
      const y = y0 - Math.max(0, dist - LEVEL) / RAMP;
      if (y < ground[nq] + 0.4) break;
      topAt.set(nq, y);
      q = nq;
    }
    const a = Math.min(end, q), b = Math.max(end, q);
    const hi = (k) => topAt.get(k), lo = (k) => ground[k] - 0.8;
    // the abutment: concrete, the first 2 m, from below the ground to the slab (its face under the deck's end)
    const ab0 = dir < 0 ? Math.max(a, end - 1) : end, ab1 = dir < 0 ? end : Math.min(b, end + 1);
    if (ab1 > ab0) sweep('concrete', ab0, ab1, -half - 0.3, half + 0.3, lo, hi);
    else boxAt('concrete', end, 0, 0, lo(end), hi(end), half * 2 + 0.6, 1.6);
    collide(ab1 > ab0 ? ab0 : end, ab1 > ab0 ? ab1 : end, -half - 0.3, half + 0.3, lo(end), hi(end) + 0.5, 'abutment', ab1 > ab0 ? 0.1 : 0.8);
    if (b > a + 1) {
      const e0 = dir < 0 ? a : end + 1, e1 = dir < 0 ? end - 1 : b;
      if (e1 > e0) {
        // the fill between bluestone walls, a ballast formation on top, and the walls' coping
        sweep('bluestone', e0, e1, -half, half, lo, hi, { top: 'ballast', bottom: null });
        for (const s of [-1, 1]) sweep('concrete', e0, e1, s < 0 ? -half - 0.1 : half - 0.4, s < 0 ? -half + 0.4 : half + 0.1, hi, (k) => hi(k) + 0.35, { bottom: null });
        for (let k = e0; k < e1; k += 3) { const e = Math.min(e1, k + 3); collide(k, e, -half - 0.1, half + 0.1, lo(k), Math.max(hi(k), hi(e)) + 0.35, 'embankment'); }
      }
    }
    // the tracks on the embankment
    for (const c of tr) {
      const tc = c - (tr[0] + tr[tr.length - 1]) / 2;
      for (let k = a; k <= b; k++) { const pt = at(k, tc); prof.push([pt[0], pt[1], hi(k) + 0.02]); }
      for (let k = a; k < b; k++) {
        const p0 = at(k, tc - 1.3), p1 = at(k, tc + 1.3), p2 = at(k + 1, tc + 1.3), p3 = at(k + 1, tc - 1.3);
        const y0 = hi(k) + 0.02, y1 = hi(k + 1) + 0.02, s0 = k * RAIL_STEP, s1 = s0 + RAIL_STEP;
        C.quad('sleepers', [p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p2[0], y1, p2[1]], [p3[0], y1, p3[1]], [0, 1, 0], [[s0, -1.3], [s0, 1.3], [s1, 1.3], [s1, -1.3]]);
      }
      for (const r of [-RAIL_GAUGE / 2, RAIL_GAUGE / 2]) sweep('rail', a, b, tc + r - 0.04, tc + r + 0.04, (k) => hi(k) + 0.02, (k) => hi(k) + 0.18, { bottom: null });
    }
  }
  return { name: spec.name, deck: runs, piers: piers.length, prof };
}

export function createRailOverpasses({ scene, colliders: worldColliders = [] }) {
  const group = new THREE.Group();
  group.name = 'RailOverpasses';
  const C = collector();
  const colliders = [];
  // (the viaduct west of Flinders Street Station is laid out from the trains' own lines: js/flinders-viaduct.js)
  const built = RAIL_OVERPASSES.filter((s) => !s.name.startsWith('Flinders Street /')).map((spec) => buildBundle(spec, C, colliders, worldColliders));
  const viaduct = buildFlindersViaduct(C, colliders);
  if (viaduct) built.push(viaduct);
  const concrete = createFreewayMaterial();
  const materials = {
    concrete,
    steel: new THREE.MeshStandardNodeMaterial({ color: 0x47515a, roughness: 0.55, metalness: 0.5 }),
    rail: new THREE.MeshStandardNodeMaterial({ color: 0x8d8984, roughness: 0.35, metalness: 0.85 }),
    ballast: ballastMaterial(false),
    sleepers: ballastMaterial(true),
    bluestone: bluestoneMaterial(),
    lamp: createParkLampGlobeMaterial()
  };
  materials.sleepers.polygonOffset = true;
  materials.sleepers.polygonOffsetFactor = -1;
  materials.sleepers.polygonOffsetUnits = -1;
  let triangles = 0;
  for (const [key, geo] of C.build()) {
    geo.computeBoundingSphere();
    triangles += geo.attributes.position.count / 3;
    const mesh = new THREE.Mesh(geo, materials[key]);
    mesh.name = `RailOverpasses-${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = key !== 'sleepers' && key !== 'lamp';
    group.add(mesh);
  }
  scene.add(group);
  // the height of the rail bed (the ballast's top) where a track runs on a deck or embankment, or null: a 6 m hash of the
  // tracks' sample points (every 2 m), the nearest within 2.5 m
  const hash = new Map();
  for (const b of built) for (const q of b.prof) { const k = Math.floor(q[0] / 6) * 100003 + Math.floor(q[1] / 6); (hash.get(k) || hash.set(k, []).get(k)).push(q); }
  function railBedHeight(x, z) {
    const v = viaduct?.top(x, z) ?? null;
    if (v !== null) return v;
    let best = 6.25, y = null;
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of hash.get((cx + i) * 100003 + cz + j) || []) {
      const d = (q[0] - x) * (q[0] - x) + (q[1] - z) * (q[1] - z);
      if (d < best) { best = d; y = q[2]; }
    }
    return y;
  }
  return { group, bridges: built, colliders, viaduct, railBedHeight, stats: { meshes: group.children.length, triangles } };
}

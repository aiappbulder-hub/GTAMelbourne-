// The Flinders Street Viaduct: the six railway tracks west out of Flinders Street Station, up over Queens Bridge St, William St,
// Kings Way, Spencer St and Flinders St and down again to the south end of Southern Cross (js/rail-overpasses.js builds the city's
// other rail bridges and draws this one with them, in the same materials).
//
// It is laid out from the lines the trains really run on (js/train-data.js), so a deck is always under every track:
//  - AXIS: one of the through lines, a point every STEP m; every other track's distance from it is measured at each point;
//  - from the station the tracks climb together, no steeper than 1 in 27, on a ramp between bluestone walls with brick vaults in
//    them (Banana Alley's); before Queens Bridge St it becomes two bridges side by side, four tracks and two;
//  - past Flinders St they come down together on a second ramp to the level of Southern Cross;
//  - the bridges stand on concrete columns wherever the ground is clear of roads, footpaths and the river.
// top(x, z) is the bed under the rails anywhere on it; the trains take their height from it (js/trains.js).
import * as THREE from 'three/webgpu';
import { TRAIN_ROUTES } from './train-data.js';
import { GEO } from './melbourne-geodata.js';
import { inWater } from './melbourne-config.js';
import { terrainHeight } from './terrain.js';

const STEP = 2;
const FROM = 246, TO = 1372; // m along the axis: just past the platforms' ends; where the lines' data ends at Southern Cross
const CLEAR = 6.2, UNDER = 4.7; // soffit over a road (tram wires hang at 5.6 m), and over the rest
const GIRDER = 1.15, SLAB = 0.3, BALLAST = 0.32, DEPTH = GIRDER + SLAB + BALLAST;
const GRADE = 0.036, GRADE_WEST = 0.047; // the steepest the bed climbs from the station, and comes down to Southern Cross
const EDGE = 2.3; // from the outer track's centre to the parapet's outside
const BED = 0.46; // the bed over the ground where it is down on it (the yard's beds, js/rail-yards.js)
const GAUGE = 1.435;
const CONCRETE = [0.66, 0.64, 0.6], BRICK = [0.4, 0.2, 0.14], DARK = [0.07, 0.065, 0.06], TIMBER = [0.13, 0.2, 0.17];

const smooth = (a, r, n = 1) => {
  for (let p = 0; p < n; p++) a = a.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++) { s += a[k]; c++; } return s / c; });
  return a;
};
const softMax = (a, b, w = 0.7) => { const h = Math.max(0, w - Math.abs(a - b)) / w; return Math.max(a, b) + (h * h * w) / 4; };

function layout() {
  const route = TRAIN_ROUTES.find((r) => r.pts[0] < -60 && r.pts[0] > -70 && Math.abs(r.pts[1] - 301.9) < 1 && r.pts[r.pts.length - 2] < -1290);
  if (!route) return null;
  // the axis, evenly spaced and rounded off
  const raw = [];
  for (let i = 0; i < route.pts.length; i += 2) raw.push([route.pts[i], route.pts[i + 1]]);
  let X = [], Z = [], run = 0, next = FROM;
  for (let i = 0; i + 1 < raw.length; i++) {
    const [ax, az] = raw[i], [bx, bz] = raw[i + 1], L = Math.hypot(bx - ax, bz - az);
    while (next <= run + L && next <= TO) { const t = (next - run) / L; X.push(ax + (bx - ax) * t); Z.push(az + (bz - az) * t); next += STEP; }
    run += L;
  }
  const n = X.length;
  X = smooth(X, 4); Z = smooth(Z, 4);
  const D = X.map((_, i) => { const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3), dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz); return [dx / l, dz / l]; });
  const at = (i, t) => [X[i] + D[i][1] * t, Z[i] - D[i][0] * t];
  // every track's offset at each point (+: towards the river)
  const segs = [];
  for (const r of TRAIN_ROUTES) for (let i = 0; i + 3 < r.pts.length; i += 2) {
    const s = [r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]];
    if (Math.min(s[0], s[2]) < -200 && Math.max(s[0], s[2]) > -1400 && Math.max(s[1], s[3]) > 40 && Math.min(s[1], s[3]) < 420) segs.push(s);
  }
  const tracks = X.map((x, i) => {
    const z = Z[i], [dx, dz] = D[i], off = [];
    for (const [ax, az, bx, bz] of segs) {
      const sa = (ax - x) * dx + (az - z) * dz, sb = (bx - x) * dx + (bz - z) * dz;
      if ((sa > 0) === (sb > 0)) continue;
      const k = sa / (sa - sb), q = (ax + (bx - ax) * k - x) * dz - (az + (bz - az) * k - z) * dx;
      if (Math.abs(q) < 50) off.push(q);
    }
    off.sort((a, b) => a - b);
    return off.filter((q, k) => !k || q - off[k - 1] > 0.8);
  });
  for (let i = 1; i < n; i++) if (tracks[i].length < 2) tracks[i] = tracks[i - 1];
  const edge = (f) => smooth(tracks.map(f), 3, 2);
  const lo = edge((t) => t[0] - EDGE), hi = edge((t) => t[t.length - 1] + EDGE);
  // the two bridges: the river pair, and the rest
  const mid0 = edge((t) => (t[t.length - 3] ?? t[0]) + EDGE), mid1 = edge((t) => t[t.length - 2] - EDGE);

  // the roads under it, with their footpaths
  const cells = new Map(), C = 40;
  for (const r of GEO.roads) {
    const f = r[5];
    if (!Array.isArray(f)) continue;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const x0 = Math.min(f[i], f[i + 2]) - 14, x1 = Math.max(f[i], f[i + 2]) + 14, z0 = Math.min(f[i + 1], f[i + 3]) - 14, z1 = Math.max(f[i + 1], f[i + 3]) + 14;
      if (x1 < -1400 || x0 > -280 || z1 < 40 || z0 > 380) continue;
      for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) { const k = a * 10007 + b; (cells.get(k) || cells.set(k, []).get(k)).push([f[i], f[i + 1], f[i + 2], f[i + 3], r[1] / 2]); }
    }
  }
  const roadGap = (x, z) => {
    let best = 99;
    for (const [ax, az, bx, bz, h] of cells.get(Math.floor(x / C) * 10007 + Math.floor(z / C)) || []) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z) - h);
    }
    return best;
  };
  const across = (i, a, b, f) => { let m = -Infinity; for (let k = 0; k <= 12; k++) m = Math.max(m, f(...at(i, a + ((b - a) * k) / 12))); return m; };
  const roadAt = X.map((_, i) => -across(i, lo[i], hi[i], (x, z) => -roadGap(x, z)));
  // the bridges reach from before the first street's footpath to past the last one's
  let i0 = roadAt.findIndex((g) => g < 4.6) - 1, i1 = n - 1;
  while (i1 > 0 && roadAt[i1] >= 4.6) i1--;
  i1++;
  // the bed: high enough over everything it crosses, eased down each way at GRADE
  const need = X.map((_, i) => (i < i0 || i > i1 ? -99 : across(i, lo[i], hi[i], terrainHeight) + (roadAt[i] < 3 ? CLEAR : UNDER) + DEPTH));
  let bed = need.slice();
  for (let i = 1; i < n; i++) bed[i] = Math.max(bed[i], bed[i - 1] - (i > i1 ? GRADE_WEST : GRADE) * STEP);
  for (let i = n - 2; i >= 0; i--) bed[i] = Math.max(bed[i], bed[i + 1] - GRADE * STEP);
  const eased = smooth(bed, 9, 2);
  let lift = 0;
  for (let i = i0; i <= i1; i++) lift = Math.max(lift, need[i] - eased[i]);
  bed = eased.map((y) => y + lift);
  const topAt = (i, t) => { const g = terrainHeight(...at(i, t)) + BED; return i >= i0 && i <= i1 ? bed[i] : softMax(bed[i], g); };
  // where a point is on it: { f: point along (a fraction), t: metres across }, or null
  const grid = new Map();
  for (let i = 0; i < n; i++) { const k = Math.floor(X[i] / 50) * 10007 + Math.floor(Z[i] / 50); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  function locate(x, z) {
    let bi = -1, bd = 60 * 60;
    const cx = Math.floor(x / 50), cz = Math.floor(z / 50);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get((cx + a) * 10007 + cz + b) || []) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (bi < 0) return null;
    const along = (x - X[bi]) * D[bi][0] + (z - Z[bi]) * D[bi][1];
    if ((bi === 0 && along < -0.5) || (bi === n - 1 && along > 1)) return null;
    return { f: Math.max(0, Math.min(n - 1.001, bi + along / STEP)), t: (x - X[bi]) * D[bi][1] - (z - Z[bi]) * D[bi][0] };
  }
  function top(x, z, pad = 0) {
    if (x > -290 || x < -1330 || z < 40 || z > 380) return null;
    const q = locate(x, z);
    if (!q) return null;
    const i = Math.floor(q.f), k = q.f - i;
    if (q.t < lo[i] - pad || q.t > hi[i] + pad) return null;
    return topAt(i, q.t) * (1 - k) + topAt(i + 1, q.t) * k;
  }
  return { n, at, D, tracks, lo, hi, mid0, mid1, i0, i1, bed, topAt, top, roadGap, locate };
}

/** Builds it into the collector C (js/rail-overpasses.js) and pushes its colliders; null when the lines aren't in the data */
export function buildFlindersViaduct(C, colliders) {
  const V = layout();
  if (!V) { console.warn('[viaduct] the Flinders Street lines were not found'); return null; }
  const { n, at, D, tracks, lo, hi, mid0, mid1, i0, i1, bed, topAt, roadGap } = V;
  const NAME = 'Flinders Street Viaduct';
  const P = (i, t, y) => { const [x, z] = at(i, t); return [x, y, z]; };
  const out = (i, s) => [D[i][1] * s, 0, -D[i][0] * s];
  const ground = (i, t) => terrainHeight(...at(i, t));
  // a swept box from point a to b: across from ta(i) to tb(i), up from y0(i, t) to y1(i, t)
  function sweep(key, a, b, ta, tb, y0, y1, { top = key, bottom = key, sides = key, ends = key, cols = 1, every = 1 } = {}, col = CONCRETE) {
    for (let i = a; i < b; i += every) {
      const j = Math.min(b, i + every), s0 = i * STEP, s1 = j * STEP;
      for (let c = 0; c < cols; c++) {
        const f = (k, u) => ta(k) + ((tb(k) - ta(k)) * u) / cols, a0 = f(i, c), b0 = f(i, c + 1), a1 = f(j, c), b1 = f(j, c + 1);
        const uvs = [[s0, a0], [s0, b0], [s1, b1], [s1, a1]];
        if (top) C.quad(top, P(i, a0, y1(i, a0)), P(i, b0, y1(i, b0)), P(j, b1, y1(j, b1)), P(j, a1, y1(j, a1)), [0, 1, 0], uvs, col);
        if (bottom) C.quad(bottom, P(i, a0, y0(i, a0)), P(i, b0, y0(i, b0)), P(j, b1, y0(j, b1)), P(j, a1, y0(j, a1)), [0, -1, 0], uvs, col);
      }
      if (sides) for (const [f, s] of [[ta, -1], [tb, 1]]) {
        const p = f(i), q = f(j);
        C.quad(sides, P(i, p, y0(i, p)), P(j, q, y0(j, q)), P(j, q, y1(j, q)), P(i, p, y1(i, p)), out(i, s), [[s0, y0(i, p)], [s1, y0(j, q)], [s1, y1(j, q)], [s0, y1(i, p)]], col);
      }
    }
    if (ends) for (const [i, s] of [[a, -1], [b, 1]]) {
      const p = ta(i), q = tb(i);
      C.quad(ends, P(i, p, y0(i, p)), P(i, q, y0(i, q)), P(i, q, y1(i, q)), P(i, p, y1(i, p)), [D[i][0] * s, 0, D[i][1] * s], [[p, y0(i, p)], [q, y0(i, q)], [q, y1(i, q)], [p, y1(i, p)]], col);
    }
  }
  const box = (key, i, t, y0, y1, w, len, col, ds = 0) => {
    const [x, z] = at(i, t);
    C.prim(key, new THREE.BoxGeometry(w, y1 - y0, len), new THREE.Matrix4().makeRotationY(Math.atan2(D[i][0], D[i][1])).setPosition(x + D[i][0] * ds, (y0 + y1) / 2, z + D[i][1] * ds), col);
  };
  function solid(a, b, ta, tb, y0, y1, kind) {
    const m = (a + b) >> 1, pa = at(a, (ta(a) + tb(a)) / 2), pb = at(b, (ta(b) + tb(b)) / 2);
    const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1, dx = (pb[0] - pa[0]) / L, dz = (pb[1] - pa[1]) / L, cx = (pa[0] + pb[0]) / 2, cz = (pa[1] + pb[1]) / 2;
    const hx = (tb(m) - ta(m)) / 2, hz = L / 2 + 0.1, ex = Math.abs(dz) * hx + Math.abs(dx) * hz, ez = Math.abs(dx) * hx + Math.abs(dz) * hz;
    colliders.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: y0, maxY: y1, obb: { cx, cz, hx, hz, cs: dz, sn: dx }, railBridge: NAME, kind });
  }

  // --- the bridges ---------------------------------------------------------------------------------------------------------
  const L = (i) => lo[i], H = (i) => hi[i];
  const spans = [{ ta: L, tb: (i) => mid0[i], cols: 3 }, { ta: (i) => mid1[i], tb: H, cols: 2 }];
  const sof = (i) => bed[i] - DEPTH, slab = (i) => bed[i] - BALLAST, gTop = (i) => bed[i] - BALLAST - SLAB;
  let piers = 0;
  for (const B of spans) {
    const w = (i) => B.tb(i) - B.ta(i);
    sweep('concrete', i0, i1, B.ta, B.tb, gTop, slab, { top: null });
    sweep('ballast', i0, i1, (i) => B.ta(i) + 0.28, (i) => B.tb(i) - 0.28, slab, (i) => bed[i], { bottom: null, sides: null, ends: null });
    for (const s of [0, 1]) { // parapets with a coping
      const a = (i) => (s ? B.tb(i) - 0.28 : B.ta(i)), a1 = (i) => a(i) + 0.28;
      sweep('concrete', i0, i1, a, a1, slab, (i) => slab(i) + 1.15, { bottom: null, top: null });
      sweep('concrete', i0, i1, (i) => a(i) - 0.07, (i) => a1(i) + 0.07, (i) => slab(i) + 1.15, (i) => slab(i) + 1.28);
    }
    const nG = Math.max(3, Math.round(w(i0) / 2.8) + 1);
    for (let g = 0; g < nG; g++) { // plate girders, the outer two with stiffeners
      const t = (i) => B.ta(i) + 0.3 + ((w(i) - 0.6) * g) / (nG - 1), o = g === 0 || g === nG - 1;
      sweep('steel', i0, i1, (i) => t(i) - 0.1, (i) => t(i) + 0.1, sof, gTop, { top: null, bottom: null });
      sweep('steel', i0, i1, (i) => t(i) - 0.3, (i) => t(i) + 0.3, sof, (i) => sof(i) + 0.08);
      if (o) for (let i = i0; i <= i1; i += 2) box('steel', i, t(i) + (g ? 0.15 : -0.15), sof(i) + 0.08, gTop(i) - 0.04, 0.12, 0.14);
    }
    for (let i = i0; i < i1; i += 4) { const e = Math.min(i1, i + 4); solid(i, e, B.ta, B.tb, Math.min(sof(i), sof(e)), Math.max(slab(i), slab(e)) + 1.3, 'deck'); }
    // columns under a headstock: the farthest clear spot within 18 m of the last, else the first one after it
    const spots = (i) => { const out = []; for (let k = 0; k < B.cols; k++) out.push(B.ta(i) + 1.1 + ((w(i) - 2.2) * k) / (B.cols - 1)); return out; };
    const stands = (i) => spots(i).every((t) => { const [x, z] = at(i, t); return roadGap(x, z) > 4.9 && !inWater(x, z) && !(x > -601.5 && x < -592.5 && z > 262 && z < 280); }); // (nor in the way out of the lane by Queens Bridge St)
    let last = i0;
    for (;;) {
      let pick = -1;
      for (let i = last + 5; i <= Math.min(i1 - 4, last + 9); i++) if (stands(i)) pick = i;
      if (pick < 0) for (let i = last + 10; i <= i1 - 4 && pick < 0; i++) if (stands(i)) pick = i;
      if (pick < 0) break;
      const i = pick, cap = sof(i) - 1;
      { const c = (B.ta(i) + B.tb(i)) / 2; box('concrete', i, c, cap, sof(i), w(i) - 0.5, 1.5); }
      for (const t of spots(i)) {
        const [x, z] = at(i, t), g = terrainHeight(x, z) - 0.6;
        C.prim('concrete', new THREE.CylinderGeometry(0.55, 0.55, cap - g, 16), new THREE.Matrix4().makeTranslation(x, (cap + g) / 2, z));
        C.prim('bluestone', new THREE.CylinderGeometry(0.78, 0.82, 1.5, 16), new THREE.Matrix4().makeTranslation(x, g + 0.75, z));
        colliders.push({ minX: x - 0.7, maxX: x + 0.7, minZ: z - 0.7, maxZ: z + 0.7, minY: g, maxY: cap, obb: { cx: x, cz: z, hx: 0.7, hz: 0.7, cs: 1, sn: 0 }, railBridge: NAME, kind: 'pier' });
      }
      piers++;
      last = i;
    }
    for (let i = i0 + 2; i < i1; i += 4) { // lamps over the streets and footpaths
      const t = (B.ta(i) + B.tb(i)) / 2;
      if (roadGap(...at(i, t)) < 5) for (const o of B.cols > 2 ? [-4, 1.4] : [1.2]) box('lamp', i, t + o, sof(i) + 0.3, sof(i) + 0.4, 0.22, 1.4);
    }
  }

  // --- the ramps ---------------------------------------------------------------------------------------------------------
  const wall = (i, t) => topAt(i, t), foot = (i, t) => Math.min(ground(i, t) - 0.8, wall(i, t) - 0.3);
  for (const [a, b] of [[0, i0], [i1, n - 1]]) {
    sweep('bluestone', a, b, L, H, foot, wall, { top: 'ballast', bottom: null, ends: null, cols: 12 });
    // the end wall where the bridges begin, and the gap between them behind it
    const e = a === 0 ? b : a, s = a === 0 ? 1 : -1;
    C.quad('concrete', P(e, lo[e], ground(e, lo[e]) - 1), P(e, hi[e], ground(e, hi[e]) - 1), P(e, hi[e], bed[e]), P(e, lo[e], bed[e]), [D[e][0] * s, 0, D[e][1] * s]);
    box('concrete', e, (mid0[e] + mid1[e]) / 2, bed[e] - 0.1, bed[e] + 0.96, mid1[e] - mid0[e], 0.3);
    for (const side of [-1, 1]) {
      const t = side < 0 ? L : H, high = (i) => wall(i, t(i)) - ground(i, t(i));
      // a parapet along the wall's top where it is higher than a step
      let i = a;
      while (i < b) {
        if (high(i) < 0.9) { i++; continue; }
        let j = i; while (j < b && high(j + 1) >= 0.9) j++;
        if (j > i) {
          sweep('concrete', i, j, (k) => (side < 0 ? t(k) - 0.08 : t(k) - 0.34), (k) => (side < 0 ? t(k) + 0.34 : t(k) + 0.08), (k, q) => wall(k, t(k)) - 0.25, (k) => wall(k, t(k)) + 0.95);
        }
        i = j + 1;
      }
      // brick vaults: arched fronts with timber doors, wherever the wall is tall enough
      for (let k = a + 4; k < b - 3; k += 4) {
        const room = Math.min(high(k - 1), high(k + 1));
        if (room < 3.1) continue;
        const g = Math.max(ground(k - 1, t(k - 1)), ground(k + 1, t(k + 1))), h = Math.min(3.5, room - 1.2), r = 1.75, spring = Math.max(0.4, h - r);
        const arch = (R, y) => { const s = new THREE.Shape(); s.moveTo(-R, -0.5); s.lineTo(R, -0.5); s.lineTo(R, y); s.absarc(0, y, R, 0, Math.PI, false); s.lineTo(-R, -0.5); return s; };
        const rim = arch(r + 0.42, spring); rim.holes.push(arch(r, spring));
        const [x, z] = at(k, t(k)), m = new THREE.Matrix4().makeRotationY(Math.atan2(D[k][1] * side, -D[k][0] * side)).setPosition(x, g, z);
        const put = (key, geo, col, dz) => C.prim(key, geo, new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(0, 0, dz)), col);
        put('concrete', new THREE.ExtrudeGeometry(rim, { depth: 0.3, bevelEnabled: false, curveSegments: 10 }), BRICK, -0.12);
        put('concrete', new THREE.ShapeGeometry(arch(r, spring), 10), DARK, 0.05);
        put('concrete', new THREE.BoxGeometry(2.3, spring + 0.9, 0.08).translate(0, (spring + 0.9) / 2 - 0.25, 0), TIMBER, 0.09);
      }
    }
    for (let i = a; i < b; i += 4) { // solid where it is more than a step up (below that you walk on to it: groundHeight)
      const j = Math.min(b, i + 4), m = (i + j) >> 1;
      const highest = Math.max(...[0, 0.5, 1].map((u) => { const q = lo[m] + (hi[m] - lo[m]) * u; return wall(m, q) - ground(m, q); }));
      if (highest < 0.9) continue;
      // (in strips across, so its top follows the bed and its foot the ground)
      for (let c = 0; c < 4; c++) {
        const f = (k, u) => lo[k] + ((hi[k] - lo[k]) * u) / 4, q = f(m, c + 0.5);
        if (wall(m, q) - ground(m, q) < 0.9) continue;
        solid(i, j, (k) => f(k, c), (k) => f(k, c + 1), ground(m, q) - 1, wall(m, q) + 0.1, 'embankment');
      }
    }
  }

  // --- the tracks, one bed and one pair of rails however many lines share it ---------------------------------------------------
  const seen = new Map(), key = (x, z) => Math.floor(x / 3) * 100003 + Math.floor(z / 3);
  for (const r of TRAIN_ROUTES) {
    const pts = [];
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const [ax, az, bx, bz] = [r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3]], l = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(l / 2));
      for (let k = 0; k < m; k++) pts.push([ax + ((bx - ax) * k) / m, az + ((bz - az) * k) / m]);
    }
    const mine = [];
    let prev = null, s = 0;
    pts.forEach(([x, z], i) => {
      const y = V.top(x, z);
      let there = y === null;
      const cx = Math.floor(x / 3), cz = Math.floor(z / 3);
      for (let a = -1; a <= 1 && !there; a++) for (let b = -1; b <= 1 && !there; b++) for (const q of seen.get((cx + a) * 100003 + cz + b) || []) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < 1.1) { there = true; break; }
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      const c = y === null ? null : { x, z, y, dx: (p1[0] - p0[0]) / l, dz: (p1[1] - p0[1]) / l };
      if (c && prev && !(there && prev.there)) {
        const s1 = s + Math.hypot(x - prev.x, z - prev.z), q = (p, o, h) => [p.x + p.dz * o, p.y + h, p.z - p.dx * o], up = [0, 1, 0];
        C.quad('sleepers', q(prev, -1.3, 0.03), q(prev, 1.3, 0.03), q(c, 1.3, 0.03), q(c, -1.3, 0.03), up, [[s, -1.3], [s, 1.3], [s1, 1.3], [s1, -1.3]]);
        for (const g of [-GAUGE / 2, GAUGE / 2]) {
          C.quad('rail', q(prev, g - 0.04, 0.16), q(prev, g + 0.04, 0.16), q(c, g + 0.04, 0.16), q(c, g - 0.04, 0.16), up);
          for (const e of [-1, 1]) C.quad('rail', q(prev, g + e * 0.04, 0.02), q(c, g + e * 0.04, 0.02), q(c, g + e * 0.04, 0.16), q(prev, g + e * 0.04, 0.16), [c.dz * e, 0, -c.dx * e]);
        }
        s = s1;
      }
      if (c) { c.there = there; if (!there) mine.push([x, z]); }
      prev = c;
    });
    for (const p of mine) { const k = key(p[0], p[1]); (seen.get(k) || seen.set(k, []).get(k)).push(p); }
  }

  // --- steel portals for the overhead wires, every 44 m ---------------------------------------------------------------------
  const portal = (i, a, b) => {
    for (const t of [a, b]) box('steel', i, t, topAt(i, t) - 0.4, bed[i] + 7.2, 0.3, 0.3);
    const y = Math.max(topAt(i, a), topAt(i, b));
    for (const h of [6.3, 6.95]) box('steel', i, (a + b) / 2, y + h, y + h + 0.14, b - a, 0.16);
    for (const c of tracks[i]) if (c > a && c < b) box('steel', i, c, y + 5.5, y + 6.3, 0.06, 0.06);
  };
  for (let i = 20; i < n - 6; i += 22) {
    if (i > i0 && i < i1) for (const B of spans) portal(i, B.ta(i) + 0.14, B.tb(i) - 0.14);
    else portal(i, lo[i] + 0.4, hi[i] - 0.4);
  }

  const { top } = V;
  return {
    name: NAME, deck: [[i0, i1]], piers, prof: [], top, layout: V,
    /** For controllerManager.extraGround: the low ends of the ramps, where you can step up on to them */
    groundHeight(x, z) { const y = top(x, z); return y !== null && y - terrainHeight(x, z) < 1.2 ? y : null; }
  };
}

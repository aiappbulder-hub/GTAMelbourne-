// The racing line of a street race (js/street-race.js), built from the real road: no three.js here, so
// tools/melbourne/check-race-lines.mjs can build and check the same lines in node.
//
//  1. The anchors are joined along the streets with the GPS router (js/gps.js: one-way signs respected, so on a divided
//     road it keeps to its own carriageway).
//  2. At every 2 m the road is measured across, kerb to kerb: footpaths, medians and traffic islands (the kerb islands the
//     city is built from), buildings, landmarks, freeway piers and water all end it. Openings of side streets are ignored.
//  3. The line is put in the left half of a two-way road (Melbourne drives on the left) or the middle of a one-way one,
//     its corners are swept inside the junction, and it is relaxed until it bends no more than it must while a car's
//     width and some stays clear of everything solid.
//  4. Along the finished line the free room to the left and right is measured again: `lo`..`hi` is where a racing car's
//     middle may go (`mid`: beyond it is the oncoming side), and `gl`..`gr` the kerbs a gate stands between.
//
// Lateral offsets are metres to the RIGHT of the way the line runs, as in js/road-network.js (right = (-dz, dx)).
import { polygonContains, polygonBoxOverlaps } from './building-collision.js';

export const LINE_STEP = 2;
export const CAR_HALF_W = 0.95, CAR_HALF_L = 2.3;
const REACH = 17; // how far across a road is measured from its centreline
const RAY = 0.5;
const ROOM = CAR_HALF_W + 0.55; // the line's middle to anything solid
const EDGE = CAR_HALF_W + 0.25; // how close to the kerb a racing car may put its middle
const OPENING = 13; // stations (26 m): a side street's mouth is no wider than this

/**
 * What is solid on the ground: the kerb islands (blocks: js/melbourne-config.js BLOCKS) and every collider a car would hit
 * (colliders(x, z, r) -> list) at street level (ground(x, z)). Returns solids(x, z, r) -> hit(px, pz), with hit.box(x, z,
 * heading, halfW, halfL): 0 clear, 1 a kerb island, 2 a building or the like.
 */
export function createSolids({ blocks, colliders, ground }) {
  const CELL = 64, cells = new Map();
  for (const b of blocks) {
    const o = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, poly: { outer: b.poly, holes: [] }, kerb: true };
    for (let i = Math.floor(b.minX / CELL); i <= Math.floor(b.maxX / CELL); i++) for (let j = Math.floor(b.minZ / CELL); j <= Math.floor(b.maxZ / CELL); j++) {
      const k = i * 100003 + j;
      (cells.get(k) || cells.set(k, []).get(k)).push(o);
    }
  }
  const made = new WeakMap();
  const outline = (c) => { // a collider's footprint: its outline, its turned box or its bounds
    let p = made.get(c);
    if (p) return p;
    const o = c.obb;
    if (c.polygon) p = c.polygon;
    else {
      const at = o ? (u, v) => ({ x: o.cx + u * o.hx * o.cs + v * o.hz * o.sn, z: o.cz - u * o.hx * o.sn + v * o.hz * o.cs })
        : (u, v) => ({ x: u < 0 ? c.minX : c.maxX, z: v < 0 ? c.minZ : c.maxZ });
      p = { outer: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], holes: [] };
    }
    made.set(c, p);
    return p;
  };
  return (x, z, r) => {
    const list = [], reach = (o) => o.minX < x + r && o.maxX > x - r && o.minZ < z + r && o.maxZ > z - r;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      for (const o of cells.get(i * 100003 + j) || []) if (reach(o) && !list.includes(o)) list.push(o);
    }
    for (const c of colliders(x, z, r)) {
      if (!reach(c)) continue;
      const g = ground(Math.max(c.minX, Math.min(c.maxX, x)), Math.max(c.minZ, Math.min(c.maxZ, z)));
      if ((c.minY ?? 0) > g + 1.6 || c.maxY < g + 0.35) continue; // (a bridge or a freeway overhead, a tunnel below)
      list.push({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ, poly: outline(c), kerb: false });
    }
    const hit = (px, pz) => {
      for (const o of list) if (px > o.minX && px < o.maxX && pz > o.minZ && pz < o.maxZ && polygonContains(o.poly, px, pz)) return true;
      return false;
    };
    hit.box = (px, pz, h, hw, hl) => {
      let k = 0;
      for (const o of list) {
        if (px + 3 < o.minX || px - 3 > o.maxX || pz + 3 < o.minZ || pz - 3 > o.maxZ || (k && o.kerb)) continue;
        if (polygonBoxOverlaps(o.poly, px, pz, hw, hl, Math.cos(h), Math.sin(h))) { if (!o.kerb) return 2; k = 1; }
      }
      return k;
    };
    return hit;
  };
}

// Is there a street the other way on the same roadway? (x, z, unit way, left edge, right edge) -> boolean. The city's wide
// roads are two one-way centrelines, side by side on one strip of asphalt or either side of a median.
const WAYS = new WeakMap();
function oppositeWays(gps) {
  if (WAYS.has(gps)) return WAYS.get(gps);
  const CELL = 40, cells = new Map();
  for (const l of gps.links) for (let k = 0; k + 1 < l.xs.length; k++) {
    const ax = l.xs[k], az = l.zs[k], bx = l.xs[k + 1], bz = l.zs[k + 1], s = [ax, az, bx, bz, l.dir];
    for (let i = Math.floor(Math.min(ax, bx) / CELL); i <= Math.floor(Math.max(ax, bx) / CELL); i++) for (let j = Math.floor(Math.min(az, bz) / CELL); j <= Math.floor(Math.max(az, bz) / CELL); j++) {
      const q = i * 100003 + j;
      (cells.get(q) || cells.set(q, []).get(q)).push(s);
    }
  }
  const fn = (x, z, dx, dz, left, right) => {
    for (let o = left + 0.5; o < right; o += 1) {
      const px = x - dz * o, pz = z + dx * o;
      for (const [ax, az, bx, bz, dir] of cells.get(Math.floor(px / CELL) * 100003 + Math.floor(pz / CELL)) || []) {
        const ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez) || 1, t = ((px - ax) * ex + (pz - az) * ez) / (L * L);
        if (t < 0 || t > 1 || Math.abs((px - ax) * ez - (pz - az) * ex) / L > 0.6) continue;
        const along = (ex * dx + ez * dz) / L;
        if (dir === 0 ? Math.abs(along) > 0.9 : along * dir < -0.9) return true;
      }
    }
    return false;
  };
  WAYS.set(gps, fn);
  return fn;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// the narrowest within `r` stations each side, then the widest of those: bumps (side streets) narrower than 2r go
function opening(a, r) {
  const n = a.length, e = new Float32Array(n), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = Infinity; for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) m = Math.min(m, a[k]); e[i] = m; }
  for (let i = 0; i < n; i++) { let m = -Infinity; for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) m = Math.max(m, e[k]); o[i] = m; }
  return o;
}
function smooth(a, r, passes = 1) {
  let s = a;
  for (let p = 0; p < passes; p++) {
    const o = new Float32Array(s.length);
    for (let i = 0; i < s.length; i++) { let t = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(s.length - 1, i + r); k++) { t += s[k]; c++; } o[i] = t / c; }
    s = o;
  }
  return s;
}
// points every `step` metres along a polyline (its last point included); `tag` is carried from the segment
function resample(pts, step) {
  const out = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) continue;
    let d = step - carry;
    while (d <= L) { const t = d / L; out.push({ ...a, x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); d += step; }
    carry = L - (d - step);
  }
  return out;
}

/**
 * anchors: [[x, z, flags], ...] (flags: 's' straight here from the one before, along the drawn road, where the street
 * graph lies off it: the CBD's grid is drawn square; 'v' no checkpoint here); gps: js/gps.js createGps(); solids(x, z, r) -> (px, pz) => boolean, what is solid round there.
 * `rest`: awaited now and then, so a slow phone doesn't freeze while it is built.
 */
export async function buildRaceLine(anchors, { gps, solids, rest = null }) {
  // --- 1. along the streets
  const raw = [], used2 = oppositeWays(gps);
  for (let k = 0; k + 1 < anchors.length; k++) {
    const a = anchors[k], b = anchors[k + 1], straight = (b[2] || '').includes('s');
    const r = straight ? { pts: [{ x: a[0], z: a[1] }, { x: b[0], z: b[1] }] } : gps.route(a[0], a[1], b[0], b[1]);
    if (!r) return null;
    if (raw.length) raw[raw.length - 1].s = straight ? 1 : 0;
    for (const p of r.pts) {
      const q = raw[raw.length - 1];
      if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.5) raw.push({ x: p.x, z: p.z, s: straight ? 1 : 0 });
    }
  }
  if (raw.length < 2) return null;
  const C = resample(raw, LINE_STEP);
  const n = C.length;
  const ci = (i) => Math.max(0, Math.min(n - 1, i));
  // the street's own direction at each point, over a few metres of it
  const D = C.map((p, i) => { const a = C[ci(i - 2)], b = C[ci(i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; });

  // --- 2. across them
  const ray = (hit, x, z, dx, dz, max) => {
    for (let d = 0; d <= max; d += RAY) if (hit(x + dx * d, z + dz * d)) return Math.max(0, d - RAY);
    return max;
  };
  const L = new Float32Array(n), R = new Float32Array(n), twoWay = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (rest && i % 400 === 399) await rest();
    const p = C[i], rx = -D[i].z, rz = D[i].x, hit = solids(p.x, p.z, REACH + 2);
    // (a centreline drawn over a traffic island: measured from the nearest road beside it, the left first)
    let o = 0;
    if (hit(p.x, p.z)) for (let d = RAY; d <= 8; d += RAY) { if (!hit(p.x - rx * d, p.z - rz * d)) { o = -d; break; } if (!hit(p.x + rx * d, p.z + rz * d)) { o = d; break; } }
    const x = p.x + rx * o, z = p.z + rz * o;
    L[i] = o - ray(hit, x, z, -rx, -rz, REACH); R[i] = o + ray(hit, x, z, rx, rz, REACH);
    twoWay[i] = p.s || used2(p.x, p.z, D[i].x, D[i].z, L[i], R[i]) ? 1 : 0;
  }
  // corners: where the street turns more than 25° within 16 m
  const turn = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = D[ci(i - 4)], b = D[ci(i + 4)]; turn[i] = wrap(Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z)); }
  const corner = turn.map((t) => (Math.abs(t) > 0.44 ? 1 : 0));
  // each stretch between corners has its own cross-section, side streets' mouths taken off it
  const lane = new Float32Array(n), used = new Uint8Array(n);
  for (let i = 0; i < n;) {
    if (corner[i]) { i++; continue; }
    let j = i; while (j < n && !corner[j]) j++;
    const w = Math.min(OPENING, Math.floor((j - i) / 2));
    const l = opening(L.slice(i, j).map((v) => -v), w), r = opening(R.slice(i, j), w);
    for (let k = i; k < j; k++) {
      L[k] = -l[k - i]; R[k] = r[k - i]; used[k] = 1;
      // the left half of a two-way road, the middle of a one-way one
      const mid = twoWay[k] ? (L[k] + R[k]) / 2 : R[k];
      const c = (L[k] + mid) / 2;
      lane[k] = Math.min(R[k] - ROOM, Math.max(L[k] + ROOM, c));
    }
    const s = smooth(lane.slice(i, j), 5, 2);
    for (let k = i; k < j; k++) lane[k] = s[k - i];
    i = j;
  }
  // --- 3. the line: offset into its lane, the corners swept
  const off = (i, o) => ({ x: C[i].x - D[i].z * o, z: C[i].z + D[i].x * o, dx: D[i].x, dz: D[i].z, i });
  const pts = [];
  for (let i = 0; i < n;) {
    if (used[i]) { pts.push(off(i, lane[i])); i++; continue; }
    let j = i; while (j < n && !used[j]) j++;
    // back off from the corner far enough for the sweep: more for a bigger angle and for a lane far from the inside
    const a = pts.length ? pts[pts.length - 1] : null;
    if (!a || j >= n) { for (let k = i; k < j; k++) pts.push(off(k, lane[Math.max(0, i - 1)] || 0)); i = j; continue; }
    const back = 6;
    for (let k = 0; k < back && pts.length > 2; k++) pts.pop();
    const A = pts[pts.length - 1];
    if (A.dx === undefined) { const q = pts[pts.length - 2] || A, l = Math.hypot(A.x - q.x, A.z - q.z) || 1; A.dx = (A.x - q.x) / l; A.dz = (A.z - q.z) / l; } // (straight out of another corner)
    const jb = Math.min(n - 1, j + back), B = off(jb, lane[jb] || 0);
    const ang = Math.abs(wrap(Math.atan2(B.dx, B.dz) - Math.atan2(A.dx, A.dz)));
    const cr = A.dx * B.dz - A.dz * B.dx;
    let k0, k3;
    if (Math.abs(cr) > 0.35) { // the arms reach to where the two lanes cross
      const t = ((B.x - A.x) * B.dz - (B.z - A.z) * B.dx) / cr, u = ((B.x - A.x) * A.dz - (B.z - A.z) * A.dx) / cr;
      const d = Math.hypot(B.x - A.x, B.z - A.z);
      k0 = 0.6 * Math.min(d, Math.max(2, t)); k3 = 0.6 * Math.min(d, Math.max(2, -u));
    } else k0 = k3 = Math.hypot(B.x - A.x, B.z - A.z) * (0.34 + 0.1 * ang);
    const N = 24;
    for (let k = 1; k < N; k++) {
      const t = k / N, u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
      pts.push({ x: b0 * A.x + b1 * (A.x + A.dx * k0) + b2 * (B.x - B.dx * k3) + b3 * B.x, z: b0 * A.z + b1 * (A.z + A.dz * k0) + b2 * (B.z - B.dz * k3) + b3 * B.z, c: 1 });
    }
    i = jb;
  }
  let Q = resample(pts, LINE_STEP);
  // relax it: each point towards the middle of its neighbours, held near its lane, and pushed off anything within ROOM
  const DIRS = Array.from({ length: 16 }, (_, k) => [Math.sin(k * Math.PI / 8), Math.cos(k * Math.PI / 8)]);
  for (let round = 0; round < 3; round++) {
    const m = Q.length, H = Q.map((p) => ({ x: p.x, z: p.z }));
    if (rest) await rest();
    for (let it = 0; it < 60; it++) {
      const check = it % 6 === 5;
      for (let i = 2; i < m - 2; i++) {
        const p = Q[i], a = Q[i - 1], b = Q[i + 1], a2 = Q[i - 2], b2 = Q[i + 2];
        // (fourth differences: it evens the bend out instead of pulling the corner in)
        const fx = (-(a2.x + b2.x) + 4 * (a.x + b.x)) / 6 - p.x, fz = (-(a2.z + b2.z) + 4 * (a.z + b.z)) / 6 - p.z;
        p.x += fx * 0.5 + (H[i].x - p.x) * 0.004; p.z += fz * 0.5 + (H[i].z - p.z) * 0.004;
        if (!check) continue;
        const hit = p.hit || (p.hit = solids(p.x, p.z, 8));
        let px = 0, pz = 0;
        // (more room in a bend: the back of the car cuts in)
        const bend = Math.hypot(a2.x + b2.x - 2 * p.x, a2.z + b2.z - 2 * p.z) / 16; // 1 / radius
        for (const r of [0.7, ROOM + Math.min(0.7, bend * 8)]) for (const [ux, uz] of DIRS) if (hit(p.x + ux * r, p.z + uz * r)) { px -= ux; pz -= uz; }
        const l = Math.hypot(px, pz);
        if (l > 0.01) { p.x += (px / l) * 0.35; p.z += (pz / l) * 0.35; }
      }
    }
    Q = resample(Q.map((p) => ({ x: p.x, z: p.z })), LINE_STEP);
  }
  // --- 4. the finished line
  const m = Q.length, qi = (i) => Math.max(0, Math.min(m - 1, i));
  const X = Float32Array.from(Q, (p) => p.x), Z = Float32Array.from(Q, (p) => p.z), S = new Float32Array(m), HD = new Float32Array(m), curv = new Float32Array(m);
  for (let i = 1; i < m; i++) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
  for (let i = 0; i < m; i++) HD[i] = Math.atan2(X[qi(i + 1)] - X[qi(i - 1)], Z[qi(i + 1)] - Z[qi(i - 1)]);
  for (let i = 0; i < m; i++) curv[i] = wrap(HD[qi(i + 2)] - HD[qi(i - 2)]) / (LINE_STEP * Math.max(1, qi(i + 2) - qi(i - 2))); // + is a left turn
  const lo = new Float32Array(m), hi = new Float32Array(m), mid = new Float32Array(m), gl = new Float32Array(m), gr = new Float32Array(m);
  for (let i = 0, near = 0; i < m; i++) {
    if (rest && i % 400 === 399) await rest();
    const dx = Math.sin(HD[i]), dz = Math.cos(HD[i]), hit = solids(X[i], Z[i], REACH * 2 + 2);
    gl[i] = ray(hit, X[i], Z[i], dz, -dx, REACH); gr[i] = ray(hit, X[i], Z[i], -dz, dx, REACH * 1.6);
    // the oncoming side begins at the middle of a two-way road
    let b = 0, bd = Infinity;
    for (let k = Math.max(0, near - 12); k <= Math.min(n - 1, near + 40); k++) { const d = (C[k].x - X[i]) ** 2 + (C[k].z - Z[i]) ** 2; if (d < bd) { bd = d; b = k; } }
    near = b;
    mid[i] = twoWay[b] ? 1 : 0;
  }
  const w = OPENING, l = opening(gl, w), r = opening(gr, w);
  for (let i = 0; i < m; i++) mid[i] = mid[i] ? Math.max(1.2, (r[i] - l[i]) / 2) : 99;
  const md = smooth(mid, 3);
  // (round a corner the room is measured across a turning line: no more than a car's width is used there)
  for (let i = 0; i < m; i++) {
    gl[i] = -l[i]; gr[i] = r[i];
    const c = Math.max(...[-6, -3, 0, 3, 6].map((k) => Math.abs(curv[qi(i + k)])));
    const most = c > 0.045 ? 2.4 : c > 0.02 ? 3.6 : 99;
    const more = Math.min(0.6, c * 7);
    lo[i] = Math.max(-most, Math.min(0, gl[i] + EDGE + more)); hi[i] = Math.min(most, Math.max(0, gr[i] - EDGE - more));
    mid[i] = md[i];
  }
  // the bounds come in no faster than a car can follow them
  for (let i = 1; i < m; i++) { lo[i] = Math.max(lo[i], lo[i - 1] - 0.35); hi[i] = Math.min(hi[i], hi[i - 1] + 0.35); }
  for (let i = m - 2; i >= 0; i--) { lo[i] = Math.max(lo[i], lo[i + 1] - 0.35); hi[i] = Math.min(hi[i], hi[i + 1] + 0.35); }
  // the checkpoints: each anchor (the first is the start) at the nearest straight bit of the line, clear of the junction
  const cps = [];
  let from = 0;
  for (let k = 1; k < anchors.length; k++) {
    if ((anchors[k][2] || '').includes('v')) continue; // (only a point the road goes through)
    let bi = from, bd = Infinity;
    const [ax, az] = anchors[k];
    for (let i = from; i < m; i++) { const d = (X[i] - ax) ** 2 + (Z[i] - az) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (k === anchors.length - 1) bi = m - 14; // the last is the finish, with room to stop after it
    let best = bi, bc = Infinity;
    for (let i = Math.max(from + 5, bi - 24); i <= Math.min(m - 8, bi + 24); i++) {
      let c = Math.abs(i - bi) * 0.02;
      for (let q = -5; q <= 5; q++) c += Math.abs(curv[qi(i + q)]) * 6 + (Math.abs(-gl[i] + gl[qi(i + q)]) + Math.abs(gr[i] - gr[qi(i + q)])) * 0.05;
      const raw0 = solids(X[i], Z[i], 26), dx = Math.sin(HD[i]), dz = Math.cos(HD[i]);
      // kerbs really there on both sides (not a side street's mouth)
      if (!raw0(X[i] + dz * (-gl[i] + 1.2), Z[i] - dx * (-gl[i] + 1.2))) c += 1.5;
      if (!raw0(X[i] - dz * (gr[i] + 1.2), Z[i] + dx * (gr[i] + 1.2))) c += 1.5;
      if (c < bc) { bc = c; best = i; }
    }
    if (best > from + 2) { cps.push({ x: X[best], z: Z[best], i: best, s: S[best], heading: HD[best], left: gl[best], right: gr[best] }); from = best; }
  }
  return { n: m, X, Z, S, H: HD, L: S[m - 1], curv, lo, hi, mid, gl, gr, cps, raw: C };
}

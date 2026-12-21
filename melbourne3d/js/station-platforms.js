// Flinders Street Station's platforms (Melbourne only): four island platforms standing BETWEEN the tracks the trains run on
// (js/train-data.js), each with a walkable deck, white edge line and yellow tactile strip, ramps at both ends, a canopy on
// cream columns with lights under it, name boards, platform numbers and seats.
//
// They replace the canopies that came with the station model: those ran straight across the yard, so their posts stood on
// the tracks with no platform under them, and the roof's top and underside were one and the same plane, which flickered.
// The platforms follow the ground down to the river, section by section, a metre over it.
//
// Two meshes of vertex colours and one of signs: 4 draw calls in all. Returns { group, colliders, groundHeight }.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep } from 'three/tsl';
import { TRAIN_ROUTES } from './train-data.js';
import { terrainHeight } from './terrain.js';
import { cityUniforms } from './tsl-materials.js';

const X0 = -292, X1 = -70, STEP = 6; // the platforms' reach along the yard (world x)
const RAMP = 9; // metres of ramp at each end
const HIGH = 1.5; // the deck over the ground (the rails stand 0.62 m over it)
const TRAIN = 1.72; // from a track's centre to a platform's edge (a train is 3 m wide)
const MAX_W = 11.5;
const ROOF = [X0 + 24, X1 - 28], ROOF_H = 3.9;
const PAIRS = [[1, 2], [2, 3], [4, 5], [5, 6]]; // which tracks (north to south, at x = -200) each platform stands between

// Each track's z at x, followed out from x = -200 so a track keeps its number as the yard fans out
function traceTracks() {
  const at = (x) => {
    const zs = [];
    for (const r of TRAIN_ROUTES) {
      const p = r.pts;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if ((p[i] - x) * (p[i + 2] - x) > 0 || p[i] === p[i + 2]) continue;
        const z = p[i + 1] + ((p[i + 3] - p[i + 1]) * (x - p[i])) / (p[i + 2] - p[i]);
        if (z > 262 && z < 356) zs.push(z);
      }
    }
    zs.sort((a, b) => a - b);
    return zs.filter((z, i) => !i || z - zs[i - 1] > 1.2);
  };
  const start = at(-200), n = Math.round((X1 - X0) / STEP) + 1;
  const xs = Array.from({ length: n }, (_, i) => X0 + i * STEP), mid = xs.findIndex((x) => x >= -200);
  const tracks = start.map((z0) => {
    const out = new Array(n);
    for (const dir of [1, -1]) {
      let z = z0;
      for (let i = dir > 0 ? mid : mid - 1; i >= 0 && i < n; i += dir) {
        const c = at(xs[i]).reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a), Infinity);
        if (Math.abs(c - z) < 2.5) z = c;
        out[i] = z;
      }
    }
    return out;
  });
  return { xs, tracks, at };
}

export function createStationPlatforms({ scene }) {
  const { xs, tracks, at } = traceTracks();
  if (tracks.length < 7) { console.warn('[platforms] expected 7 tracks behind the station, found', tracks.length); return null; }
  const pos = [], col = [], idx = [], gpos = [], gidx = [], spos = [], suv = [], sidx = [];
  const C = {}, tone = (hex) => (C[hex] ||= new THREE.Color(hex));
  const quad = (a, b, c, d, hex) => { // a, b, c, d round the face, counter-clockwise from outside
    const k = pos.length / 3, t = tone(hex);
    for (const p of [a, b, c, d]) { pos.push(...p); col.push(t.r, t.g, t.b); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const glow = (a, b, c, d) => { const k = gpos.length / 3; gpos.push(...a, ...b, ...c, ...d); gidx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  // a block from station A to station B ({ x, zn, zs (north and south sides), y0n, y0s, y1n, y1s (its bottom and top) })
  const block = (A, B, hex, { ends = true, bottom = true, side = hex } = {}) => {
    const v = (S, s, h) => [S.x, S[(h ? 'y1' : 'y0') + s], S['z' + s]];
    quad(v(A, 's', 1), v(B, 's', 1), v(B, 'n', 1), v(A, 'n', 1), hex);
    if (bottom) quad(v(A, 'n', 0), v(B, 'n', 0), v(B, 's', 0), v(A, 's', 0), hex);
    quad(v(A, 's', 0), v(B, 's', 0), v(B, 's', 1), v(A, 's', 1), side);
    quad(v(B, 'n', 0), v(A, 'n', 0), v(A, 'n', 1), v(B, 'n', 1), side);
    if (ends === true || ends === 'a') quad(v(A, 'n', 0), v(A, 's', 0), v(A, 's', 1), v(A, 'n', 1), side);
    if (ends === true || ends === 'b') quad(v(B, 's', 0), v(B, 'n', 0), v(B, 'n', 1), v(B, 's', 1), side);
  };
  const S = (x, zn, zs, y0, y1) => ({ x, zn, zs, y0n: y0, y0s: y0, y1n: y1, y1s: y1 });
  const post = (x, z, r, y0, y1, hex) => block(S(x - r, z - r, z + r, y0, y1), S(x + r, z - r, z + r, y0, y1), hex);
  // a sign: a box with a picture on the faces along the platform's length (u: its slot in the sign sheet, 0..1)
  const sign = (x, z, w, h, y, u0, u1, v0, v1) => {
    for (const s of [-1, 1]) {
      const k = spos.length / 3, zz = z + s * 0.055, l = (s * w) / 2; // (its left as read from that side)
      spos.push(x - l, y, zz, x + l, y, zz, x + l, y + h, zz, x - l, y + h, zz);
      suv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      sidx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  };

  const colliders = [], decks = [];
  PAIRS.forEach(([ta, tb], pi) => {
    // the platform's two edges and its height at each station
    const st = xs.map((x, i) => {
      const zn = tracks[ta][i] + TRAIN;
      return { x, zn, zs: Math.max(zn + 3, Math.min(tracks[tb][i] - TRAIN, zn + MAX_W)), g: 0, y: 0 };
    });
    // (another line crossing between the two narrows the platform there, so no train runs through it)
    st.forEach((q) => { for (const z of at(q.x)) if (z > q.zn - 1 && z < q.zs + TRAIN) { if (z - q.zn > q.zs - z) q.zs = Math.min(q.zs, z - TRAIN); else q.zn = Math.max(q.zn, z + TRAIN); } });
    for (const q of st) q.g = Math.max(terrainHeight(q.x, q.zn), terrainHeight(q.x, (q.zn + q.zs) / 2));
    const sm = (key) => { const v = st.map((_, i) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) if (st[i + k]) { s += st[i + k][key]; n++; } return s / n; }); return v; };
    const g = sm('g');
    st.forEach((q, i) => { q.y = g[i] + HIGH; });
    let ok = st.map((q) => q.zs - q.zn > 3.2);
    let a = 0, b = st.length - 1;
    while (a < b && !ok[a]) a++;
    while (b > a && !ok[b]) b--;
    const P = st.slice(a, b + 1);
    if (P.length < 8) return;
    const foot = (q) => Math.min(terrainHeight(q.x, q.zn), terrainHeight(q.x, q.zs)) - 0.5;
    const lerpAt = (x) => { // the platform at any x
      const i = Math.max(0, Math.min(P.length - 2, Math.floor((x - P[0].x) / STEP))), t = Math.max(0, Math.min(1, (x - P[i].x) / STEP)), A = P[i], B = P[i + 1];
      const m = (k) => A[k] + (B[k] - A[k]) * t;
      return { x, zn: m('zn'), zs: m('zs'), y: m('y') };
    };
    const strip = (A, B, za, zb, lift, hex) => quad([A.x, A.y + lift, zb(A)], [B.x, B.y + lift, zb(B)], [B.x, B.y + lift, za(B)], [A.x, A.y + lift, za(A)], hex);
    const slab = (A, B, ends) => {
      const a2 = S(A.x, A.zn, A.zs, foot(A), A.y), b2 = S(B.x, B.zn, B.zs, foot(B), B.y);
      block(a2, b2, 0x8d8a84, { ends, bottom: false, side: 0x6e5a4e });
      // the coping stones' lip over the brick face, the white line on it and the yellow tactile strip inside
      for (const s of [-1, 1]) {
        const e = (q) => (s < 0 ? q.zn : q.zs);
        const lip = (q) => { const z0 = e(q) + s * 0.07, z1 = e(q) - s * 0.05; return S(q.x, Math.min(z0, z1), Math.max(z0, z1), q.y - 0.2, q.y + 0.012); };
        block(lip(A), lip(B), 0xb9b4aa, { ends });
        const row = (o0, o1, lift, hex) => { const lo = Math.max(s * -o0, s * -o1), hi = Math.min(s * -o0, s * -o1); strip(A, B, (q) => e(q) + Math.min(lo, hi), (q) => e(q) + Math.max(lo, hi), lift, hex); };
        row(0.1, 0.22, 0.024, 0xf1efe6);
        row(0.6, 1.0, 0.024, 0xe2b21c);
      }
    };
    for (let i = 0; i + 1 < P.length; i++) slab(P[i], P[i + 1], i === 0 ? 'a' : i + 2 === P.length ? 'b' : false);
    // the ramps down to the yard
    const ramps = [];
    for (const dir of [-1]) { // (the east ends run in under the concourse, js/rail-yards.js)
      const q = dir < 0 ? P[0] : P[P.length - 1], x = q.x + dir * RAMP, in_ = 0.9;
      const lo = Math.max(terrainHeight(x, q.zn + in_), terrainHeight(x, q.zs - in_)) + 0.33;
      const hiS = S(q.x, q.zn + in_, q.zs - in_, foot(q), q.y), loS = S(x, q.zn + in_, q.zs - in_, lo - 0.9, lo);
      block(dir < 0 ? loS : hiS, dir < 0 ? hiS : loS, 0x86837d, { bottom: false, side: 0x6e5a4e });
      ramps.push({ xa: q.x, xb: x, ya: q.y, yb: lo, zn: q.zn + in_, zs: q.zs - in_ });
    }
    decks.push({ P, lerpAt, x0: P[0].x, x1: P[P.length - 1].x, ramps });
    for (let i = 0; i + 1 < P.length; i++) {
      const A = P[i], B = P[i + 1], y0 = Math.min(foot(A), foot(B));
      colliders.push({
        minX: A.x, maxX: B.x, minZ: Math.min(A.zn, B.zn), maxZ: Math.max(A.zs, B.zs), minY: y0 - 2, groundY: y0, maxY: Math.min(A.y, B.y) - 0.05, platform: true,
        polygon: { outer: [{ x: A.x, z: A.zn }, { x: B.x, z: B.zn }, { x: B.x, z: B.zs }, { x: A.x, z: A.zs }], holes: [] }
      });
    }

    // the canopy: two leaves falling gently to a gutter over the columns, each a real slab 0.14 m thick
    const rx = P.map((q) => q.x).filter((x) => x >= ROOF[0] && x <= ROOF[1]);
    const mid = (q) => (q.zn + q.zs) / 2, wing = (q) => (q.zs - q.zn) / 2 - 0.35;
    const roof = 0x59636a, trim = 0x24483b, cream = 0xe6dcc0;
    for (let i = 0; i + 1 < rx.length; i++) {
      const A = lerpAt(rx[i]), B = lerpAt(rx[i + 1]), ends = i === 0 ? 'a' : i + 2 === rx.length ? 'b' : false;
      for (const s of [-1, 1]) {
        const leaf = (q) => {
          const inn = mid(q), out = mid(q) + s * wing(q), yi = q.y + ROOF_H, yo = yi + 0.55;
          return s < 0 ? { x: q.x, zn: out, zs: inn, y0n: yo, y0s: yi, y1n: yo + 0.14, y1s: yi + 0.14 } : { x: q.x, zn: inn, zs: out, y0n: yi, y0s: yo, y1n: yi + 0.14, y1s: yo + 0.14 };
        };
        block(leaf(A), leaf(B), roof, { ends, side: trim });
        const fascia = (q) => { const z = mid(q) + s * (wing(q) + 0.03), y = q.y + ROOF_H + 0.55; return S(q.x, z - 0.03, z + 0.03, y - 0.22, y + 0.2); };
        block(fascia(A), fascia(B), trim, { ends });
        // the light strip hung under each leaf
        const lz = (q) => mid(q) + s * wing(q) * 0.55, ly = (q) => q.y + ROOF_H + 0.55 * 0.55 - 0.1;
        const m = (t) => ({ x: A.x + (B.x - A.x) * t, z: lz(A) + (lz(B) - lz(A)) * t, y: ly(A) + (ly(B) - ly(A)) * t }), p = m(0.2), r = m(0.8);
        block(S(p.x, p.z - 0.12, p.z + 0.12, p.y, p.y + 0.08), S(r.x, r.z - 0.12, r.z + 0.12, r.y, r.y + 0.08), 0x9aa0a4);
        glow([p.x, p.y - 0.012, p.z - 0.09], [r.x, r.y - 0.012, r.z - 0.09], [r.x, r.y - 0.012, r.z + 0.09], [p.x, p.y - 0.012, p.z + 0.09]);
      }
      const gut = (q) => S(q.x, mid(q) - 0.2, mid(q) + 0.2, q.y + ROOF_H - 0.26, q.y + ROOF_H + 0.02);
      block(gut(A), gut(B), trim, { ends });
    }
    let k = 0;
    for (let x = ROOF[0] + 3; x < ROOF[1] - 2; x += 12, k++) {
      const q = lerpAt(x), z = mid(q), y = q.y, w = wing(q);
      post(x, z, 0.24, y, y + 0.7, trim);
      post(x, z, 0.13, y + 0.7, y + ROOF_H - 0.2, cream);
      post(x, z, 0.2, y + ROOF_H - 0.5, y + ROOF_H - 0.24, cream);
      for (const s of [-1, 1]) { // raking brackets out to the leaves
        const p0 = { z: z + s * 0.12, y: y + 2.7 }, p1 = { z: z + s * w * 0.62, y: y + ROOF_H + 0.55 * 0.62 - 0.02 };
        const n = p0.z < p1.z ? p0 : p1, f = n === p0 ? p1 : p0;
        const arm = (xx) => ({ x: xx, zn: n.z, zs: f.z, y0n: n.y - 0.09, y0s: f.y - 0.09, y1n: n.y, y1s: f.y });
        block(arm(x - 0.06), arm(x + 0.06), cream);
      }
      colliders.push({ minX: x - 0.24, maxX: x + 0.24, minZ: z - 0.24, maxZ: z + 0.24, minY: y - 0.1, maxY: y + ROOF_H, platform: true });
      if (k % 2 === 0) { // a double seat, back to back
        const bx = x + 4, b = lerpAt(bx), bz = mid(b);
        for (const s of [-1, 1]) block(S(bx - 1.1, Math.min(bz + s * 0.08, bz + s * 0.52), Math.max(bz + s * 0.08, bz + s * 0.52), b.y + 0.4, b.y + 0.46), S(bx + 1.1, Math.min(bz + s * 0.08, bz + s * 0.52), Math.max(bz + s * 0.08, bz + s * 0.52), b.y + 0.4, b.y + 0.46), 0x9b6a3a);
        block(S(bx - 1.1, bz - 0.04, bz + 0.04, b.y + 0.5, b.y + 0.92), S(bx + 1.1, bz - 0.04, bz + 0.04, b.y + 0.5, b.y + 0.92), 0x9b6a3a);
        for (const o of [-0.9, 0.9]) block(S(bx + o - 0.04, bz - 0.45, bz + 0.45, b.y, b.y + 0.4), S(bx + o + 0.04, bz - 0.45, bz + 0.45, b.y, b.y + 0.4), 0x2b2f33);
      } else { // a name board, with the platform's two numbers hung further on
        const nx = x + 4, b = lerpAt(nx);
        block(S(nx - 1.62, mid(b) - 0.04, mid(b) + 0.04, b.y + 1.58, b.y + 2.32), S(nx + 1.62, mid(b) - 0.04, mid(b) + 0.04, b.y + 1.58, b.y + 2.32), 0x10264a);
        for (const o of [-1.5, 1.5]) post(nx + o, mid(b), 0.035, b.y, b.y + 1.6, 0x2b2f33);
        sign(nx, mid(b), 3.2, 0.7, b.y + 1.6, 0, 1, 0.5, 1);
        const m = lerpAt(x + 8);
        for (const s of [-1, 1]) {
          const z2 = mid(m) + s * wing(m) * 0.7, n = pi * 2 + (s < 0 ? 0 : 1), y2 = m.y + 2.75;
          block(S(m.x - 0.42, z2 - 0.04, z2 + 0.04, y2 - 0.02, y2 + 0.82), S(m.x + 0.42, z2 - 0.04, z2 + 0.04, y2 - 0.02, y2 + 0.82), 0x10264a);
          post(m.x, z2, 0.025, y2 + 0.8, m.y + ROOF_H + 0.4, 0x2b2f33);
          sign(m.x, z2, 0.8, 0.8, y2, n / 8, (n + 1) / 8, 0, 0.5);
        }
      }
    }
  });

  const group = new THREE.Group();
  group.name = 'StationPlatforms';
  const geo = (p, i, extra = {}) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    for (const [k, [a, n]] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(i); g.computeVertexNormals();
    return g;
  };
  const body = new THREE.Mesh(geo(pos, idx, { color: [col, 3] }), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.82 }));
  body.name = 'StationPlatforms-body'; body.castShadow = body.receiveShadow = true;
  const lit = new THREE.MeshBasicNodeMaterial();
  lit.colorNode = mix(color(0xb8bcbc), color(0xfff0d0).mul(2.2), smoothstep(0.4, 1.1, cityUniforms.uInteriorGlow));
  const lights = new THREE.Mesh(geo(gpos, gidx), lit);
  lights.name = 'StationPlatforms-lights';
  const signs = new THREE.Mesh(geo(spos, sidx, { uv: [suv, 2] }), new THREE.MeshStandardNodeMaterial({ map: signSheet(), roughness: 0.6, side: THREE.DoubleSide }));
  signs.name = 'StationPlatforms-signs';
  group.add(body, lights, signs);
  scene.add(group);

  // the steps up to the corner entrance (tools/fss/build_fss.py): a landing 0.9 m deep at the doors, then 0.19 m down every
  // 0.36 m. Measured from the doorway's line, (-36.2, 250.4) to (-23.3, 263.2)
  const station = scene.getObjectByName('FlindersStreetStation');
  function stepsHeight(x, z) {
    if (!station || x < -38 || x > -17 || z < 245 || z > 265) return null;
    const u = ((x + 36.2) * 12.9 + (z - 250.4) * 12.8) / 18.17, out = ((x + 36.2) * 12.8 - (z - 250.4) * 12.9) / 18.17;
    if (u < 0.6 || u > 17.57 || out < 0 || out > 4.86) return null;
    const h = station.position.y + 0.9 - (Math.max(0, out - 0.9) / 0.36) * 0.19;
    return h > terrainHeight(x, z) + 0.22 ? h : null;
  }
  // people walk on the decks and the ramps (vehicles are stopped by the platforms' sides)
  function groundHeight(x, z, mode, y) {
    if (mode !== 'person') return null;
    const st = stepsHeight(x, z);
    if (st !== null) return st;
    if ( x < X0 - RAMP || x > X1 + RAMP || z < 262 || z > 356) return null;
    for (const d of decks) {
      if (x >= d.x0 && x <= d.x1) {
        const q = d.lerpAt(x);
        if (z >= q.zn && z <= q.zs) return y === undefined || y > q.y - 0.7 ? q.y : null;
      } else for (const r of d.ramps) {
        const t = (x - r.xa) / (r.xb - r.xa);
        if (t >= 0 && t <= 1 && z >= r.zn && z <= r.zs) { const h = r.ya + (r.yb - r.ya) * t; return y === undefined || y > h - 0.7 ? h : null; }
      }
    }
    return null;
  }
  return { group, colliders, groundHeight, decks };
}

// The signs' picture: the station's name board on top, the platform numbers 1-8 below
function signSheet() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#10264a'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 74px "Helvetica Neue", Arial, sans-serif'; g.save(); g.scale(1.75, 1); g.fillText('Flinders Street', 512 / 1.75, 66); g.restore(); // (the slot is stretched on the board: drawn wide to come out true)
  for (let i = 0; i < 8; i++) { g.font = '700 96px "Helvetica Neue", Arial, sans-serif'; g.fillText(String(i + 1), i * 128 + 64, 196); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

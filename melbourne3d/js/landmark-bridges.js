// The Bolte Bridge and the West Gate Bridge (Melbourne only): the structure of the two big bridges over the lower Yarra.
// Their roads are the freeways' own (js/freeways.js draws and drives the decks: CityLink over the Bolte, the West Gate
// Freeway over the West Gate, with the real deck heights set when the freeway data is built, tools/melbourne/
// build-freeways.mjs BIG_BRIDGES); this adds what carries them, fitted to that data at load: each bridge's line and its
// median from the carriageways' points near the main span (js/big-bridges.js), and the deck's height along it.
//
//  - The Bolte Bridge (1999, CityLink): twin decks on a 173 m main span between two 140 m silver pylons standing free in
//    the median, with long concrete viaducts down to the ground at each end. The pylons carry a band of lights at the top.
//  - The West Gate Bridge (1978): a 336 m cable-stayed main span 58 m over the river, a steel box girder 37 m wide hung
//    from two steel towers by a single central plane of stays, on long approach viaducts of twin concrete columns. 2.6 km.
//
// Built once into two merged meshes (vertex colours on the freeways' lit material, js/tsl-materials.js
// createFreewayMaterial, so the asphalt takes its grain; and the lamp heads in the park lamps' night glow), so the pair
// costs two draw calls. The towers' legs and the pylons are colliders.
import * as THREE from 'three/webgpu';
import { fromLonLat } from './melbourne-config.js';
import { terrainHeight } from './terrain.js';
import { FREEWAYS } from './freeway-data.js';
import { BIG_BRIDGES } from './big-bridges.js';
import { createFreewayMaterial, createParkLampGlobeMaterial } from './tsl-materials.js';

const C = {
  asphalt: [0.25, 0.255, 0.265], paint: [0.9, 0.885, 0.84], concrete: [0.66, 0.65, 0.62], concreteDark: [0.47, 0.46, 0.44],
  barrier: [0.74, 0.73, 0.7], steel: [0.6, 0.63, 0.66], steelDark: [0.42, 0.45, 0.48], pylon: [0.78, 0.8, 0.83], cable: [0.86, 0.87, 0.88],
  pole: [0.5, 0.52, 0.55], glow: [1, 1, 1]
};

// Vertex-coloured triangles, merged
class Buf {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  // a box with its 8 corners given: bottom a b c d, top e f g h (each ring counter-clockwise seen from above)
  hexa(a, b, c, d, e, f, g, h, col) {
    this.quad(e, f, g, h, col); this.quad(a, d, c, b, col);
    this.quad(a, b, f, e, col); this.quad(b, c, g, f, col); this.quad(c, d, h, g, col); this.quad(d, a, e, h, col);
  }
  // a box from p to q (its axis), w wide (horizontal, across) and h high (perpendicular to both)
  beam(p, q, w, h, col) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d);
    if (L < 1e-6) return;
    const u = d.map((v) => v / L);
    let s = [u[2], 0, -u[0]]; // across: horizontal, perpendicular to the axis
    const sl = Math.hypot(s[0], s[2]);
    s = sl < 1e-4 ? [1, 0, 0] : [s[0] / sl, 0, s[2] / sl];
    const n = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]]; // up-ish
    const P = (o, sw, sh) => [o[0] + s[0] * sw + n[0] * sh, o[1] + s[1] * sw + n[1] * sh, o[2] + s[2] * sw + n[2] * sh];
    const W = w / 2, H = h / 2;
    const a = P(p, -W, -H), b = P(p, W, -H), c = P(p, W, H), d2 = P(p, -W, H);
    const e = P(q, -W, -H), f = P(q, W, -H), g = P(q, W, H), hh = P(q, -W, H);
    this.quad(a, b, c, d2, col); this.quad(e, hh, g, f, col);
    this.quad(a, e, f, b, col); this.quad(b, f, g, c, col); this.quad(c, g, hh, d2, col); this.quad(d2, hh, e, a, col);
  }
  // an upright tapered column at (x, z) from y0 to y1, half sizes (along ux,uz / across) at the bottom and the top
  column(x, z, ux, uz, y0, y1, hl0, hw0, hl1, hw1, col) {
    const nx = -uz, nz = ux;
    const R = (hl, hw, y) => [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([l, w]) => [x + ux * l + nx * w, y, z + uz * l + nz * w]);
    const B = R(hl0, hw0, y0), T = R(hl1, hw1, y1);
    this.hexa(B[0], B[3], B[2], B[1], T[0], T[3], T[2], T[1], col);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// A bridge fitted to the freeway data: the carriageways' points within `reach` of the main span's middle give its line
// (their principal direction) and median (their mean); s along the line from the middle, o across it.
function fit(b) {
  const c = fromLonLat(b.lon, b.lat), reach = b.clear + 120;
  const pts = [];
  for (const w of FREEWAYS.ways) {
    const width = w[2], P = w[4];
    for (let i = 0; i < P.length; i += 4) {
      const x = P[i], z = P[i + 1], h = P[i + 2];
      if (h > 5 && Math.hypot(x - c.x, z - c.z) < reach) pts.push({ x, z, y: terrainHeight(x, z) + h, hw: width / 2 });
    }
  }
  if (pts.length < 10) return null;
  let mx = 0, mz = 0;
  for (const p of pts) { mx += p.x; mz += p.z; }
  mx /= pts.length; mz /= pts.length;
  let sxx = 0, sxz = 0, szz = 0;
  for (const p of pts) { const dx = p.x - mx, dz = p.z - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
  // the middle of the main span, on the line
  const sc = (c.x - mx) * ux + (c.z - mz) * uz;
  const ox = mx + ux * sc, oz = mz + uz * sc;
  const local = pts.map((p) => ({ s: (p.x - ox) * ux + (p.z - oz) * uz, o: -(p.x - ox) * uz + (p.z - oz) * ux, y: p.y, hw: p.hw }));
  // the median: the gap between the carriageways' inner edges near the middle; the deck's outer edges
  let gap = Infinity, W = 0;
  for (const p of local) if (Math.abs(p.s) < b.clear) { gap = Math.min(gap, Math.abs(p.o) - p.hw); W = Math.max(W, Math.abs(p.o) + p.hw); }
  const deckY = (s) => {
    let best = null, bd = Infinity;
    for (const p of local) { const d = Math.abs(p.s - s) + Math.abs(p.o) * 0.05; if (d < bd) { bd = d; best = p; } }
    return best ? best.y : 0;
  };
  return {
    ux, uz, gap: Math.max(0, gap), W, deckY,
    at: (s, o = 0, y = 0) => [ox + ux * s - uz * o, y, oz + uz * s + ux * o]
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The West Gate Bridge: a steel box girder under the deck over the river, four concrete river piers, and two steel
// towers in the median, 45 m above the deck, each with a single central plane of four stays either way
function buildWestGate(B, G, colliders) {
  const b = BIG_BRIDGES.westGate, F = fit(b);
  if (!F) return;
  const half = b.main / 2, CS = half + b.side, DECK_T = 1.4;
  // the girder: a deep steel box under the deck, the whole steel span
  for (let s = -CS; s < CS; s += 12) {
    const ya = F.deckY(s) - DECK_T, yb = F.deckY(s + 12) - DECK_T;
    for (const sgn of [-1, 1]) B.beam(F.at(s, sgn * (F.W - 0.4), ya - 1.3), F.at(s + 12, sgn * (F.W - 0.4), yb - 1.3), 0.5, 2.6, C.steel);
    B.beam(F.at(s, 0, ya - 2.6), F.at(s + 12, 0, yb - 2.6), F.W * 2 - 1, 0.3, C.steelDark);
  }
  // the river piers: under the towers and at the ends of the steel span
  for (const s of [-CS, CS, -half, half]) {
    const top = F.deckY(s) - DECK_T - 2.6, tower = Math.abs(Math.abs(s) - half) < 1;
    for (const o of [-F.W * 0.55, F.W * 0.55]) { const p = F.at(s, o); B.column(p[0], p[2], F.ux, F.uz, -6, top - 2, tower ? 4.5 : 3, 4, tower ? 3.4 : 2.4, 3, C.concrete); }
    B.beam(F.at(s, -F.W, top - 1), F.at(s, F.W, top - 1), tower ? 7 : 4, 2, C.concrete);
  }
  // the towers: two steel legs standing just outside the deck's edges and leaning in to a head over the middle, joined
  // under the deck and again 15 m above it (a portal over the road: the carriageways run side by side, with no median)
  for (const sgn of [-1, 1]) {
    const st = sgn * half, yd = F.deckY(st), head = yd + 45, legO = F.W + 1.8;
    for (const o of [-legO, legO]) {
      B.beam(F.at(st, o, yd - DECK_T - 2.6), F.at(st, o * 0.12, head - 4), 2.4, 4.5, C.steel);
      const p = F.at(st, o);
      colliders.push(box(p[0], p[2], 1.6, yd - 6, yd + 12, 'West Gate Bridge tower'));
    }
    const k = 15 / 45; // where the upper strut meets the leaning legs
    B.beam(F.at(st, -legO * (1 - k * 0.88), yd + 15), F.at(st, legO * (1 - k * 0.88), yd + 15), 3, 2, C.steel);
    B.beam(F.at(st, -legO, yd - DECK_T - 2), F.at(st, legO, yd - DECK_T - 2), 3.4, 2.4, C.steel);
    const hp = F.at(st, 0);
    B.column(hp[0], hp[2], F.ux, F.uz, head - 7, head + 1.5, 3.2, legO * 0.14 + 1.2, 2.6, legO * 0.12 + 0.8, C.steel);
    G.column(hp[0], hp[2], F.ux, F.uz, head + 1.5, head + 1.9, 0.5, 0.5, 0.5, 0.5, [1, 0.2, 0.2]); // aircraft warning light
    for (const dir of [-1, 1]) {
      const reach = dir === sgn ? b.side - 6 : half - 8; // outwards over the side span, inwards to near midspan
      for (let k = 1; k <= 4; k++) {
        const s = st + dir * reach * (k / 4);
        B.beam(F.at(st, 0, head - 0.8 - k * 1.1), F.at(s, 0, F.deckY(s) + 0.6), 0.55, 0.55, C.cable);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The Bolte Bridge: two 140 m silver pylons standing free in the median at the ends of the main span, with a cross-
// girder under the decks and a crown of lights, and big piers under each deck at the ends of the main bridge
function buildBolte(B, G, colliders) {
  const b = BIG_BRIDGES.bolte, F = fit(b);
  if (!F) return;
  const half = b.main / 2, END = half + b.side;
  const pw = Math.max(1.2, Math.min(3.4, F.gap / 2 - 0.5)); // the pylon's half width across (it stands in the median)
  for (const s of [-half, half]) {
    const p = F.at(s), yd = F.deckY(s);
    B.column(p[0], p[2], F.ux, F.uz, -6, 140 - 14, 4.2, pw, 2.7, pw * 0.65, C.pylon);
    B.column(p[0], p[2], F.ux, F.uz, 140 - 14, 140, 2.7, pw * 0.65, 1.2, pw * 0.45, C.pylon); // the tapered tip
    B.beam(F.at(s, -F.W, yd - 3.6), F.at(s, F.W, yd - 3.6), 5, 2.4, C.concrete);
    for (const o of [-F.W * 0.6, F.W * 0.6]) { const q = F.at(s, o); B.column(q[0], q[2], F.ux, F.uz, -6, yd - 4.8, 2.8, 3.4, 2.4, 3, C.concrete); }
    for (const yy of [112, 118, 124]) G.column(p[0], p[2], F.ux, F.uz, yy, yy + 0.6, 2.95, pw * 0.72, 2.92, pw * 0.71, C.glow);
    // solid up to the deck's underside only: the freeway data's two carriageways overlap each other 1-1.5 m over the median (each is
    // 16.5 m wide with its centre 6.7-8 m from it), so the pylon (a 2.4 m wide footprint) stands inside the inner lanes, and a car crashed into
    // it at 60 km/h on the deck. Its footprint is the mesh's own, turned with the bridge (the old square AABB was wider).
    colliders.push(orientedBox(p[0], p[2], F.ux, F.uz, 4.2 + 0.1, pw + 0.1, -6, yd - 4, 'Bolte Bridge pylon'));
  }
  for (const s of [-END, END]) {
    const yd = F.deckY(s);
    for (const o of [-F.W * 0.6, F.W * 0.6]) {
      const q = F.at(s, o);
      B.column(q[0], q[2], F.ux, F.uz, -6, yd - 3.4, 2.4, 3, 2, 2.6, C.concrete);
    }
    B.beam(F.at(s, -F.W, yd - 2.4), F.at(s, F.W, yd - 2.4), 3.2, 2, C.concrete);
  }
}

// an upright AABB collider of half size h at (x, z)
function box(x, z, h, y0, y1, name) {
  return { minX: x - h, maxX: x + h, minZ: z - h, maxZ: z + h, minY: y0, maxY: y1, landmark: name };
}

// an oriented collider: half sizes hl along (ux, uz) and hw across, as the bridge's own column() lays its footprint
function orientedBox(x, z, ux, uz, hl, hw, y0, y1, name) {
  const ex = Math.abs(ux) * hl + Math.abs(uz) * hw, ez = Math.abs(uz) * hl + Math.abs(ux) * hw;
  // buildingContact (js/controllers.js): local x = dx*cs - dz*sn is the across axis (-uz, ux), local z the along axis
  return { minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, minY: y0, maxY: y1, obb: { cx: x, cz: z, hx: hw, hz: hl, cs: -uz, sn: -ux }, landmark: name };
}

export function createLandmarkBridges({ scene }) {
  const B = new Buf(), G = new Buf(), colliders = [];
  buildWestGate(B, G, colliders);
  buildBolte(B, G, colliders);
  const group = new THREE.Group();
  group.name = 'LandmarkBridges';
  // (double-sided: the boxes are wound by hand, and a double-sided material lights a back face from its flipped normal)
  const litMat = createFreewayMaterial();
  litMat.side = THREE.DoubleSide;
  const lit = new THREE.Mesh(B.geometry(), litMat);
  lit.name = 'LandmarkBridgesLit';
  lit.castShadow = false; lit.receiveShadow = true;
  const glow = new THREE.Mesh(G.geometry(), createParkLampGlobeMaterial());
  glow.name = 'LandmarkBridgesGlow';
  group.add(lit, glow);
  scene.add(group);
  return { group, colliders };
}

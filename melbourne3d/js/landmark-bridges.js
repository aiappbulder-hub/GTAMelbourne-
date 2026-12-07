// The Bolte Bridge and the West Gate Bridge (Melbourne only): the two big bridges over the lower Yarra, west of the map's
// playable edge, built at full size where they really stand, as skyline landmarks over the river (js/lower-yarra.js adds
// the river past the edge). They are scenery: no road network, traffic or ground for the player runs on them.
//
//  - The Bolte Bridge (1999, CityLink): twin decks on a 173 m main span between two 140 m silver pylons standing free in
//    the median, with long concrete viaducts down to the ground at each end. The pylons carry a band of lights at the top.
//  - The West Gate Bridge (1978): a 336 m cable-stayed main span 58 m over the river, a steel box girder 37 m wide hung
//    from two steel towers by a single central plane of stays, on long approach viaducts of twin concrete columns. 2.6 km.
//
// Positions are the bridges' real ends through fromLonLat (js/melbourne-config.js), each centred on the river's
// centreline. Built once into two merged meshes (vertex colours on the freeways' lit material, js/tsl-materials.js
// createFreewayMaterial, so the asphalt takes its grain; and the lamp heads in the park lamps' night glow), so the pair
// costs two draw calls. The towers and pylons are colliders (for the helicopter).
import * as THREE from 'three/webgpu';
import { fromLonLat } from './melbourne-config.js';
import { terrainHeight } from './terrain.js';
import { lowerYarraLine } from './lower-yarra.js';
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

// A bridge's frame: an axis from a to b (world x, z), s metres along it, o metres across (right of the way a -> b)
function frame(a, b) {
  const L = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
  return {
    L, ux, uz,
    at: (s, o = 0, y = 0) => [a.x + ux * s - uz * o, y, a.z + uz * s + ux * o],
    // where the axis crosses the river's centreline (js/lower-yarra.js): s
    river() {
      let best = null;
      const line = lowerYarraLine(10);
      for (const c of line) {
        const s = (c.x - a.x) * ux + (c.z - a.z) * uz, o = Math.abs(-(c.x - a.x) * uz + (c.z - a.z) * ux);
        if (s > 0 && s < L && (!best || o < best.o)) best = { s, o };
      }
      return best ? best.s : L / 2;
    }
  };
}

// The road deck: from s0 to s1 in steps, at height y(s), carriageways (each [centre offset, width]), on a girder `depth`
// deep in colour `girder`; edge and median barriers, lane lines, and lamp poles on the median or edges every `lampEvery`
function deck(B, G, F, { s0, s1, y, ways, depth, girder, lampEvery = 48, lampAt = 'median', step = 12, solidUnder = true }) {
  const n = Math.max(1, Math.round((s1 - s0) / step));
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n, ya = y(a), yb = y(b);
    for (const [oc, w] of ways) {
      const h = w / 2;
      // asphalt top
      B.quad(F.at(a, oc - h, ya), F.at(b, oc - h, yb), F.at(b, oc + h, yb), F.at(a, oc + h, ya), C.asphalt);
      // the girder under it (a box: the soffit and both faces)
      if (solidUnder) {
        const A0 = F.at(a, oc - h, ya - depth), A1 = F.at(a, oc + h, ya - depth), B0 = F.at(b, oc - h, yb - depth), B1 = F.at(b, oc + h, yb - depth);
        B.quad(A0, A1, B1, B0, girder);
        B.quad(F.at(a, oc - h, ya), F.at(a, oc - h, ya - depth), F.at(b, oc - h, yb - depth), F.at(b, oc - h, yb), girder);
        B.quad(F.at(b, oc + h, yb), F.at(b, oc + h, yb - depth), F.at(a, oc + h, ya - depth), F.at(a, oc + h, ya), girder);
      }
      // barriers at both edges
      for (const e of [oc - h + 0.3, oc + h - 0.3]) B.beam(F.at(a, e, ya + 0.45), F.at(b, e, yb + 0.45), 0.6, 0.9, C.barrier);
      // lane lines: dashed, 3.5 m lanes
      const lanes = Math.max(1, Math.round((w - 3) / 3.5));
      for (let k = 1; k < lanes; k++) {
        const o = oc - h + 1.5 + ((w - 3) * k) / lanes;
        const m = (a + b) / 2, ym = (ya + yb) / 2;
        B.beam(F.at(m - 1.5, o, ym + 0.03), F.at(m + 1.5, o, ym + 0.03), 0.15, 0.02, C.paint);
      }
    }
    // the ends of each step, closed (seen from below at the end of a viaduct)
  }
  // lamp poles
  const nl = Math.floor((s1 - s0) / lampEvery);
  for (let k = 0; k <= nl; k++) {
    const s = s0 + (s1 - s0) * (nl ? k / nl : 0.5), ys = y(s);
    const spots = lampAt === 'median' ? [[0, [-1, 1]]] : ways.flatMap(([oc, w]) => [[oc - w / 2 + 0.3, [1]], [oc + w / 2 - 0.3, [-1]]]);
    for (const [o, arms] of spots) {
      B.beam(F.at(s, o, ys + 0.9), F.at(s, o, ys + 12), 0.3, 0.3, C.pole);
      for (const dir of arms) {
        B.beam(F.at(s, o, ys + 11.8), F.at(s, o + dir * 2.6, ys + 12.1), 0.16, 0.16, C.pole);
        G.beam(F.at(s, o + dir * 2.4, ys + 11.95), F.at(s, o + dir * 3.3, ys + 11.95), 0.45, 0.22, C.glow);
      }
    }
  }
}

// A smooth climb: 0 at u <= 0, 1 at u >= 1
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

// ---------------------------------------------------------------------------------------------------------------------
// The West Gate Bridge
function buildWestGate(B, G, colliders) {
  const F = frame(fromLonLat(144.8865, -37.8258), fromLonLat(144.9145, -37.8344));
  const sc = F.river();
  const MAIN = 336, SIDE = 144, TOP = 58, CS = MAIN / 2 + SIDE; // the cable-stayed part: sc +- CS
  const W = 37.4, ways = [[-9.6, 17.4], [9.6, 17.4]]; // two carriageways either side of a 1.8 m median
  const ground = (s) => { const p = F.at(s); return Math.max(0, terrainHeight(p[0], p[2])); };
  const y = (s) => {
    const d = Math.abs(s - sc);
    if (d <= CS) return TOP - 3 * (d / CS) ** 2; // a gentle crest over the steel span
    const end = s < sc ? 0 : F.L, run = Math.abs(end - (s < sc ? sc - CS : sc + CS));
    const u = (d - CS) / run; // 0 at the steel span's end, 1 at the ground
    return Math.max(ground(s), (TOP - 3) * (1 - ease(u)) + ground(s) * ease(u));
  };
  const s0 = 0, s1 = F.L;
  // the steel box girder over the river and the concrete approaches
  deck(B, G, F, { s0: sc - CS, s1: sc + CS, y, ways, depth: 4, girder: C.steel, lampAt: 'median' });
  deck(B, G, F, { s0, s1: sc - CS, y, ways, depth: 3, girder: C.concreteDark, lampAt: 'median' });
  deck(B, G, F, { s0: sc + CS, s1, y, ways, depth: 3, girder: C.concreteDark, lampAt: 'median' });
  // median barrier the whole way
  const nm = Math.round(F.L / 12);
  for (let i = 0; i < nm; i++) { const a = (F.L * i) / nm, b = (F.L * (i + 1)) / nm; B.beam(F.at(a, 0, y(a) + 0.45), F.at(b, 0, y(b) + 0.45), 0.6, 0.9, C.barrier); }

  // approach piers: twin tapered concrete columns under each pair of carriageways, joined by a crosshead, every 67 m
  const pier = (s) => {
    const top = y(s) - 3, base = Math.min(ground(s), -2) - 1;
    if (top - base < 2) return;
    for (const o of [-9.6, 9.6]) { const p = F.at(s, o); B.column(p[0], p[2], F.ux, F.uz, base, top - 2.5, 2.2, 2.6, 1.6, 1.9, C.concrete); }
    const L0 = F.at(s, -14, top - 1.25), L1 = F.at(s, 14, top - 1.25);
    B.beam(L0, L1, 3.2, 2.5, C.concrete);
  };
  for (let s = sc - CS - 67; s > 30; s -= 67) pier(s);
  for (let s = sc + CS + 67; s < F.L - 30; s += 67) pier(s);
  // the four big river piers at the ends of the steel span and under the towers: wide concrete walls
  for (const s of [sc - CS, sc + CS, sc - MAIN / 2, sc + MAIN / 2]) {
    const top = y(s) - 4, tower = Math.abs(Math.abs(s - sc) - MAIN / 2) < 1;
    for (const o of [-11, 11]) { const p = F.at(s, o); B.column(p[0], p[2], F.ux, F.uz, -6, top, tower ? 4.5 : 3, 4.5, tower ? 3.4 : 2.4, 3.6, C.concrete); }
    B.beam(F.at(s, -15, top - 1.5), F.at(s, 15, top - 1.5), tower ? 7 : 4, 3, C.concrete);
  }
  // the towers: two steel legs in the median, 45 m above the deck, leaning together into a single head
  for (const sgn of [-1, 1]) {
    const st = sc + sgn * MAIN / 2, yd = y(st), head = yd + 45;
    for (const o of [-2.6, 2.6]) {
      const b0 = F.at(st, o, yd - 4), t0 = F.at(st, o * 0.4, head - 4);
      B.beam(b0, t0, 3.2, 5, C.steel);
    }
    // a cross strut a third of the way up, and the head where the stays anchor
    B.beam(F.at(st, -2.2, yd + 15), F.at(st, 2.2, yd + 15), 4.4, 2.2, C.steel);
    const hp = F.at(st, 0, head);
    B.column(hp[0], hp[2], F.ux, F.uz, head - 7, head + 1.5, 3.2, 2.8, 2.6, 2.2, C.steel);
    G.column(hp[0], hp[2], F.ux, F.uz, head + 1, head + 1.4, 0.5, 0.5, 0.5, 0.5, [1, 0.2, 0.2]); // aircraft warning light
    colliders.push(box(hp[0], hp[2], 6, yd - 4, head + 1.4, 'West Gate Bridge tower'));
    // the stays: a single central plane, four each way, from the head to the deck's centreline
    for (const dir of [-1, 1]) {
      const reach = dir === sgn ? SIDE - 6 : MAIN / 2 - 8; // outwards over the side span, inwards to near midspan
      for (let k = 1; k <= 4; k++) {
        const s = st + dir * reach * (k / 4), ys = y(s);
        B.beam(F.at(st, 0, head - 0.8 - k * 1.1), F.at(s, 0, ys + 0.6), 0.55, 0.55, C.cable);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The Bolte Bridge
function buildBolte(B, G, colliders) {
  const F = frame(fromLonLat(144.9309, -37.8128), fromLonLat(144.9327, -37.8252));
  const sc = F.river();
  const MAIN = 173, HALF = 245, TOP = 27; // main span; the main bridge reaches sc +- HALF; deck top over the river
  const ways = [[-12.5, 17], [12.5, 17]]; // twin decks, 8 m apart: the pylons stand between them
  const ground = (s) => { const p = F.at(s); return Math.max(0, terrainHeight(p[0], p[2])); };
  const y = (s) => {
    const d = Math.abs(s - sc);
    if (d <= HALF) return TOP - 5 * (d / HALF) ** 2;
    const end = s < sc ? 0 : F.L, run = Math.abs(end - (s < sc ? sc - HALF : sc + HALF));
    const u = (d - HALF) / run;
    return Math.max(ground(s), (TOP - 5) * (1 - ease(u)) + ground(s) * ease(u));
  };
  deck(B, G, F, { s0: 0, s1: F.L, y, ways, depth: 2.6, girder: C.concreteDark, lampAt: 'edges', lampEvery: 40 });
  // piers: a single column with a hammerhead under each deck, every 45 m (the river piers at the main span's ends)
  const pier = (s, big) => {
    const top = y(s) - 2.6, base = Math.min(ground(s), -2) - 1;
    if (top - base < 2) return;
    for (const [o] of ways) {
      const p = F.at(s, o);
      B.column(p[0], p[2], F.ux, F.uz, base, top - 2, big ? 2.6 : 1.6, big ? 3.2 : 2.2, big ? 2.2 : 1.3, big ? 2.8 : 1.8, C.concrete);
      const h0 = F.at(s, o - 7.5, top - 1), h1 = F.at(s, o + 7.5, top - 1);
      B.beam(h0, h1, big ? 4.4 : 2.8, 2, C.concrete);
    }
  };
  for (let s = sc - HALF; s > 25; s -= 45) pier(s, s === sc - HALF);
  for (let s = sc + HALF; s < F.L - 25; s += 45) pier(s, s === sc + HALF);
  for (const s of [sc - MAIN / 2, sc + MAIN / 2]) {
    // the pylon: 140 m, a tapering silver column in the median from the river, a cross-girder under the decks, and its
    // crown of lights
    const p = F.at(s), yd = y(s);
    B.column(p[0], p[2], F.ux, F.uz, -6, 140 - 14, 4.2, 3.4, 2.7, 2.2, C.pylon);
    B.column(p[0], p[2], F.ux, F.uz, 140 - 14, 140, 2.7, 2.2, 1.2, 1.6, C.pylon); // the tapered tip
    B.beam(F.at(s, -21, yd - 3.6), F.at(s, 21, yd - 3.6), 5, 2.4, C.concrete);
    for (const [o] of ways) { const q = F.at(s, o); B.column(q[0], q[2], F.ux, F.uz, -6, yd - 4.8, 2.8, 3.4, 2.4, 3, C.concrete); }
    // light bands near the top (four faces)
    for (const yy of [112, 118, 124]) G.column(p[0], p[2], F.ux, F.uz, yy, yy + 0.6, 2.95, 2.4, 2.92, 2.38, C.glow);
    colliders.push(box(p[0], p[2], 5.5, -6, 140, 'Bolte Bridge pylon'));
  }
}

// an upright AABB collider of half size h at (x, z)
function box(x, z, h, y0, y1, name) {
  return { minX: x - h, maxX: x + h, minZ: z - h, maxZ: z + h, minY: y0, maxY: y1, landmark: name };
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
// (for tests and the map) the bridges' spots
export const LANDMARK_BRIDGES = {
  bolte: () => fromLonLat(144.9319, -37.8203),
  westGate: () => fromLonLat(144.8975, -37.8294)
};

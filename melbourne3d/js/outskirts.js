// The suburbs past the edge of the surveyed map. The building data stops at GEO.bounds, and beyond it (and in the strip
// just inside it that has no kerb blocks) there was only the bare road deck, running flat to the horizon: Carlton's north,
// St Kilda's south, Richmond. This fills that land with made-up Melbourne streets: rows of terraces, cottages and shops
// with verandahs, front fences and yard trees near the player, coarser rooftops further out, and a textured suburb ground
// to the fog. Nothing is placed on a road, rail, freeway, building, kerb block, park or water. Rows are laid out in frames
// along each edge of the map (u along it, v outwards), made a tile at a time as the player comes near and drawn from a
// handful of instanced meshes. Only the few houses inside the map are solid (the player can't cross the edge).
import { onPentridge } from './pentridge.js';
import * as THREE from 'three/webgpu';
import { uv, texture, attribute, instanceIndex, hash, step, float } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './melbourne-geodata.js';
import { ROADS, blockAt } from './city-config.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { TRAIN_ROUTES } from './train-data.js';
import { freewayClearance } from './freeway-footprint.js';
import { terrainHeight } from './terrain.js';
import { PLACES } from './story/places.js';
import { airportClear } from './airport-data.js';

const ROW = 56, ROW_STREET = 12, DEPTH = 22; // a row period: a street, then two lots back to back
const SPAN = 140, CROSS = 12, LOT = 7; // along a row: a cross street every SPAN
const INNER = -112, OUTER = 672; // v of the made-up streets; past OUTER only the textured ground
const HORIZON = 2600;

const pairs = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] }); return out; };
const inside = (pts, x, z) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i].z > z) !== (pts[j].z > z) && x < ((pts[j].x - pts[i].x) * (z - pts[i].z)) / (pts[j].z - pts[i].z) + pts[i].x) c = !c;
  return c;
};
const boxOf = (pts) => pts.reduce((b, p) => [Math.min(b[0], p.x), Math.min(b[1], p.z), Math.max(b[2], p.x), Math.max(b[3], p.z)], [Infinity, Infinity, -Infinity, -Infinity]);
const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(ax + t * dx - x, az + t * dz - z);
};
const rnd = (a, b, k) => { const s = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
// a bucket grid of items by their box
function bucket(cell = 64) {
  const m = new Map();
  return {
    add(box, item) {
      for (let i = Math.floor(box[0] / cell); i <= Math.floor(box[2] / cell); i++) for (let j = Math.floor(box[1] / cell); j <= Math.floor(box[3] / cell); j++) {
        const k = i * 100000 + j;
        (m.get(k) || m.set(k, []).get(k)).push(item);
      }
    },
    at: (x, z) => m.get(Math.floor(x / cell) * 100000 + Math.floor(z / cell)) || []
  };
}

export function createSurroundings() {
  const EDGE = pairs(GEO.bounds);
  const land = GEO.landOuter ? pairs(GEO.landOuter) : null;
  const waters = (GEO.waterOutlines || []).map(pairs).map((ring) => ({ ring, box: boxOf(ring) }));
  const parks = bucket(128), rails = bucket(), roads = bucket(), solids = bucket();
  for (const p of GEO.parks) for (const r of p.rings || []) { const ring = pairs(r), box = boxOf(ring); parks.add(box, { ring, box }); }
  const addLine = (grid, pts, pad) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      grid.add([Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad, Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad], [a.x, a.z, b.x, b.z, pad]);
    }
  };
  for (const r of ROADS) addLine(roads, r.pts, r.w / 2 + 3);
  for (const t of TRAIN_ROUTES) addLine(rails, pairs(t.pts), 7);
  for (const r of GEO.railYards || []) { const ring = pairs(r.ring); addLine(rails, [...ring, ring[0]], 6); rails.add(boxOf(ring), { ring }); }
  for (const b of REAL_BUILDINGS) solids.add([b.minX - 2, b.minZ - 2, b.maxX + 2, b.maxZ + 2], b);
  const places = Object.values(PLACES);

  // the frames: one per edge of the map, u along it, v outwards
  const segs = [];
  const orient = Math.sign(EDGE.reduce((a, p, i) => { const q = EDGE[(i + 1) % EDGE.length]; return a + p.x * q.z - q.x * p.z; }, 0)) || 1;
  for (let i = 0; i < EDGE.length; i++) {
    const a = EDGE[i], b = EDGE[(i + 1) % EDGE.length], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 40) continue;
    const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    segs.push({ a, b, len, ux, uz, nx: uz * orient, nz: -ux * orient });
  }
  const nearestSeg = (x, z) => {
    let best = null, d = Infinity;
    for (const s of segs) { const e = segDist(x, z, s.a.x, s.a.z, s.b.x, s.b.z); if (e < d - 1e-6) { d = e; best = s; } }
    return best;
  };
  const insideEdge = (x, z) => inside(EDGE, x, z);

  // is (x, z) open ground, clear of everything that is really there?
  const dry = (x, z) => (!land || inside(land, x, z)) && !waters.some((w) => x > w.box[0] - 8 && x < w.box[2] + 8 && z > w.box[1] - 8 && z < w.box[3] + 8
    && (inside(w.ring, x, z) || inside(w.ring, x + 8, z) || inside(w.ring, x - 8, z) || inside(w.ring, x, z + 8) || inside(w.ring, x, z - 8)));
  const offLines = (grid, x, z) => !grid.at(x, z).some((s) => (s.ring ? inside(s.ring, x, z) : segDist(x, z, s[0], s[1], s[2], s[3]) < s[4]));
  const offBuildings = (x, z) => !solids.at(x, z).some((b) => x > b.minX - 2 && x < b.maxX + 2 && z > b.minZ - 2 && z < b.maxZ + 2
    && b.polygons.some((p) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([ox, oz]) => inside(p.outer, x + ox, z + oz))));
  const inPark = (x, z) => parks.at(x, z).some((p) => inside(p.ring, x, z));
  const open = (x, z) => !airportClear(x, z) && !blockAt(x, z) && offLines(roads, x, z) && offLines(rails, x, z) && offBuildings(x, z)
    && freewayClearance(x, z, 4) > 6 && dry(x, z);

  // ------------------------------------------------------------------------------------------------------------ lots
  const tiles = new Map();
  const world = (s, u, v) => ({ x: s.a.x + s.ux * u + s.nx * v, z: s.a.z + s.uz * u + s.nz * v });
  // one tile: SPAN along the row by one ROW period out
  function tile(si, iu, iv) {
    const key = si + ':' + iu + ':' + iv;
    let t = tiles.get(key);
    if (t) return t;
    const s = segs[si];
    t = { lots: [] };
    tiles.set(key, t);
    for (let k = 0; k < Math.floor((SPAN - CROSS) / LOT); k++) for (let side = 0; side < 2; side++) {
      const u = iu * SPAN + CROSS + (k + 0.5) * LOT, v = iv * ROW + ROW_STREET + (side + 0.5) * DEPTH;
      if (u < -OUTER || u > s.len + OUTER || v < INNER || v > OUTER) continue;
      const c = world(s, u, v);
      const inMap = insideEdge(c.x, c.z);
      if (inMap && v > 4) continue;
      if (nearestSeg(c.x, c.z) !== s) continue;
      const front = side ? 1 : -1; // (+1: the house faces the street at higher v)
      const corners = [[-0.48, -0.5], [0.48, -0.5], [0.48, 0.5], [-0.48, 0.5], [0, 0], [0, -0.5], [0, 0.5]].map(([i, j]) => world(s, u + i * LOT, v + j * DEPTH));
      if (!corners.every((p) => open(p.x, p.z))) continue;
      if (places.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 18)) continue;
      t.lots.push({ s, u, v, x: c.x, z: c.z, front, inMap, park: inPark(c.x, c.z), r: (n) => rnd(u + si * 911, v, n) });
    }
    return t;
  }

  // ------------------------------------------------------------------------------------------------- inside colliders
  const colliders = [];
  segs.forEach((s, si) => {
    for (let iu = Math.floor(-OUTER / SPAN); iu * SPAN < s.len + OUTER; iu++) for (let iv = Math.floor(INNER / ROW); iv * ROW <= 0; iv++) {
      for (const l of tile(si, iu, iv).lots) {
        if (!(l.inMap || l.v < 16) || l.park) continue;
        const h = house(l);
        const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => world(s, l.u + (i * h.w) / 2, l.v + l.front * h.at + (j * h.d) / 2));
        const [minX, minZ, maxX, maxZ] = boxOf(pts), y = terrainHeight(l.x, l.z);
        colliders.push({ minX, maxX, minZ, maxZ, minY: y - 3, groundY: y - 3, maxY: y + h.h + 2, polygon: { outer: pts, holes: [] } });
      }
    }
  });

  function house(l) {
    const k = l.r(1), shop = k > 0.9, two = shop || k > 0.68;
    const w = k < 0.55 ? LOT - 0.25 : LOT - 1.4, d = 9 + l.r(2) * 3;
    return { shop, two, w: shop ? LOT - 0.1 : w, d, h: two ? 6.2 + l.r(3) * 0.8 : 3.3 + l.r(3) * 0.5, at: DEPTH / 2 - d / 2 - (shop ? 1.4 : 3.4) };
  }

  return { segs, tile, world, house, colliders, nearestSeg, insideEdge, dry, open, EDGE };
}

// ------------------------------------------------------------------------------------------------------------ drawing
function canvas(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// facade atlas, one storey: left half the street front (a door and a sash window), right half a side or back wall
function facade(ctx, W, H, lit) {
  ctx.fillStyle = lit ? '#000' : '#e9e5de';
  ctx.fillRect(0, 0, W, H);
  if (!lit) {
    ctx.strokeStyle = 'rgba(60,40,30,0.16)';
    for (let y = 6; y < H; y += 9) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.fillStyle = '#b9b2a6';
    ctx.fillRect(0, 0, W, 7); ctx.fillRect(0, H - 9, W, 9);
  }
  const win = (x, y, w, h) => {
    if (lit) { ctx.fillStyle = '#ffd08a'; ctx.fillRect(x, y, w, h); return; }
    ctx.fillStyle = '#f7f5f0'; ctx.fillRect(x - 5, y - 6, w + 10, h + 11);
    ctx.fillStyle = '#26313c'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#e8e4da'; ctx.fillRect(x, y + h / 2 - 2, w, 4); ctx.fillRect(x + w / 2 - 1, y, 3, h);
  };
  win(W * 0.06, H * 0.24, W * 0.12, H * 0.52);
  win(W * 0.21, H * 0.24, W * 0.12, H * 0.52);
  if (!lit) {
    ctx.fillStyle = '#4a2f28'; ctx.fillRect(W * 0.37, H * 0.26, W * 0.09, H * 0.65);
    ctx.fillStyle = '#26313c'; ctx.fillRect(W * 0.38, H * 0.2, W * 0.07, H * 0.05);
  }
  win(W * 0.69, H * 0.3, W * 0.11, H * 0.4);
}

// a box of unit size standing on y = 0, its front (+z) on the atlas's left half, the other sides on the right
function bodyGeometry(storeys) {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) {
    const face = Math.floor(i / 4); // +x -x +y -y +z -z
    if (face === 2 || face === 3) a.setXY(i, 0.99, 0.02);
    else a.setXY(i, (face === 4 ? 0 : 0.5) + a.getX(i) * 0.5, a.getY(i) * storeys);
  }
  return g;
}
const tint = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
};
const box = (w, h, d, x, y, z, hex = 0xffffff) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(), hex);
// a gable roof, ridge along x: 1 wide, 1 deep, 1 high
function gable() {
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], C = [0.5, 0, -0.5], D = [-0.5, 0, -0.5], E = [-0.5, 1, 0], F = [0.5, 1, 0];
  const pos = [A, B, F, A, F, E, C, D, E, C, E, F, B, C, F, D, A, E].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return tint(g, 0xffffff);
}

const WALLS = [0xf1e6cd, 0xb5654a, 0xd9c3a0, 0x9d4f3e, 0xf4f1ea, 0xa9b7a2, 0xbfc7cf, 0xc99a6b, 0xe2d6c2].map((c) => new THREE.Color(c));
const ROOFS = [0x5b626b, 0x8d4436, 0x9aa1a6, 0x454a50, 0xa3553d, 0x6d7a70].map((c) => new THREE.Color(c));
const TRIM = [0xf2efe6, 0x2f4a3c, 0x6b2b2b, 0x33465c, 0xd9cfb8].map((c) => new THREE.Color(c));
const LEAVES = [0x4e6b2f, 0x6b8037, 0x3f5c34, 0x7d8a52].map((c) => new THREE.Color(c));

export function createOutskirts({ scene, surroundings, night, level = 'low' }) {
  const S = surroundings;
  const NEAR = level === 'high' ? 380 : level === 'medium' ? 300 : 230;
  const FAR = level === 'high' ? 1100 : level === 'medium' ? 900 : 750;
  const group = new THREE.Group();
  group.name = 'Outskirts';

  const front = canvas(256, 128, (c, w, h) => facade(c, w, h, false), true);
  const glow = canvas(256, 128, (c, w, h) => facade(c, w, h, true), true);
  const wallMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, map: front });
  wallMat.emissiveNode = texture(glow, uv()).rgb.mul(night || float(0)).mul(step(hash(instanceIndex.add(7)), float(0.4))).mul(0.9);
  const flat = () => new THREE.MeshStandardNodeMaterial({ roughness: 0.85, vertexColors: true });
  // the lot: footpath at the street, front garden path and yard behind, on a plane 1 x 1 whose +z is the street
  const lotTex = canvas(64, 256, (c, w, h) => {
    c.fillStyle = '#788a52'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) { c.fillStyle = ['#6c7d47', '#86955c', '#8d8660'][i % 3]; c.fillRect(rnd(i, 1, 1) * w, rnd(i, 2, 2) * h, 3, 3); }
    c.fillStyle = '#9a9082'; c.fillRect(0, 0, w, h * 0.16); // (back lane)
    c.fillStyle = '#a7a49c'; c.fillRect(0, h * 0.86, w, h * 0.14); // (footpath)
    c.fillStyle = '#6f6d68'; c.fillRect(0, h * 0.985, w, h * 0.015); // (kerb)
    c.fillStyle = '#b39b84'; c.fillRect(w * 0.6, h * 0.62, w * 0.16, h * 0.24);
    c.strokeStyle = 'rgba(70,60,45,0.5)'; c.lineWidth = 2; c.strokeRect(0, h * 0.16, w, h * 0.44);
  });
  const lotMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, map: lotTex });
  const lotGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const verandah = mergeGeometries([
    box(1, 0.09, 1.7, 0, 2.75, 0.85), box(1, 0.22, 0.05, 0, 2.66, 1.7),
    box(0.018, 2.7, 0.09, -0.46, 1.35, 1.64), box(0.018, 2.7, 0.09, 0, 1.35, 1.64), box(0.018, 2.7, 0.09, 0.46, 1.35, 1.64)
  ]);
  const fenceParts = [box(1, 0.06, 0.04, 0, 0.78, 0), box(1, 0.06, 0.04, 0, 0.3, 0)];
  for (let i = 0; i < 11; i++) fenceParts.push(box(0.035, 0.95, 0.035, -0.48 + i * 0.096, 0.475, 0));
  const fence = mergeGeometries(fenceParts);
  const tree = mergeGeometries([
    tint(new THREE.CylinderGeometry(0.14, 0.2, 2.2, 5).translate(0, 1.1, 0).toNonIndexed(), 0x6b5440),
    tint(new THREE.IcosahedronGeometry(1.7, 1).scale(1, 0.85, 1).translate(0, 3.2, 0), 0xffffff),
    tint(new THREE.IcosahedronGeometry(1.15, 0).translate(1.0, 2.6, 0.5), 0xdddddd)
  ].map((g) => { g.deleteAttribute('uv'); return g; }));
  // the far rooftops: walls and a gable in one, 1 x 1 x 1
  const farGeo = mergeGeometries([box(1, 0.66, 1, 0, 0.33, 0, 0xb8a58c), gable().scale(1.02, 0.34, 1.04).translate(0, 0.66, 0)].map((g) => { g.deleteAttribute('uv'); return g; }));

  const meshes = {};
  const make = (name, geo, mat, cap, colored = true) => {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.name = 'Outskirts_' + name;
    m.frustumCulled = false;
    m.count = 0;
    m.receiveShadow = false;
    if (colored) m.setColorAt(0, WALLS[0]);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    meshes[name] = m;
    return m;
  };
  const CAP = level === 'high' ? 4200 : 2600;
  make('lot', lotGeo, lotMat, CAP);
  make('house1', bodyGeometry(1), wallMat, CAP);
  make('house2', bodyGeometry(2), wallMat, CAP);
  make('roof', gable(), flat(), CAP);
  make('verandah', verandah, flat(), CAP);
  make('fence', fence, flat(), CAP);
  make('tree', tree, flat(), CAP * 2);
  make('far', farGeo, flat(), level === 'high' ? 6000 : 4000);

  // the ground out to the fog: a painted suburb seen from street level (roofs, gardens, streets), one mesh
  {
    const tex = canvas(512, 512, (c, w, h) => {
      c.fillStyle = '#6f7a55'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 1500; i++) {
        const x = rnd(i, 3, 1) * w, y = Math.floor(rnd(i, 4, 2) * 8) * 64 + 10 + Math.floor(rnd(i, 5, 3) * 2) * 24;
        c.fillStyle = ['#8d5a4a', '#7c848c', '#a9a49a', '#5d6166', '#9b6b55', '#55703c', '#4d6638'][i % 7];
        c.fillRect(x, y, 8 + rnd(i, 6, 4) * 14, 14 + rnd(i, 7, 5) * 6);
      }
      c.fillStyle = '#77736d';
      for (let y = 0; y < h; y += 64) c.fillRect(0, y, w, 8);
      for (let x = 0; x < w; x += 160) c.fillRect(x, 0, 9, h);
    }, true);
    const pos = [], uvs = [];
    const C = 100;
    for (const s of S.segs) {
      for (let u = -HORIZON; u < s.len + HORIZON; u += C) for (let v = OUTER - 20; v < HORIZON; v += C) {
        const q = [[u, v], [u + C, v], [u + C, v + C], [u, v + C]].map(([a, b]) => S.world(s, a, b));
        const mid = S.world(s, u + C / 2, v + C / 2);
        if (S.insideEdge(mid.x, mid.z) || S.nearestSeg(mid.x, mid.z) !== s || !q.every((p) => S.dry(p.x, p.z) && !S.insideEdge(p.x, p.z))) continue;
        const P = q.map((p) => [p.x, terrainHeight(p.x, p.z) + 0.03, p.z]);
        const T = [[u, v], [u + C, v], [u + C, v + C], [u, v + C]].map(([a, b]) => [a / 320, b / 448]);
        const up = (q[1].z - q[0].z) * (q[2].x - q[0].x) - (q[1].x - q[0].x) * (q[2].z - q[0].z);
        for (const i of up > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { pos.push(...P[i]); uvs.push(...T[i]); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.95 }));
    mesh.name = 'Outskirts_horizon';
    group.add(mesh);
  }

  const M = new THREE.Matrix4();
  const count = {};
  // a lot's frame: x along the row, z towards its street; placed at (lx, ly, lz) in it, scaled, lying on the slope (su, sv)
  function put(name, l, lx, ly, lz, sx, sy, sz, color, su = 0, sv = 0) {
    const m = meshes[name], k = count[name];
    if (k >= m.instanceMatrix.count) return;
    const f = l.front, ax = l.s.ux * f, az = l.s.uz * f, bx = l.s.nx * f, bz = l.s.nz * f; // (local x and z in the world)
    // (x = a cross of up and z, so the frame stays right-handed)
    let xx = bz, xz = -bx;
    const x = l.x + xx * lx + bx * lz, z = l.z + xz * lx + bz * lz;
    M.set(
      xx * sx, 0, bx * sz, x,
      su * sx, sy, sv * sz, l.y + ly,
      xz * sx, 0, bz * sz, z,
      0, 0, 0, 1);
    m.setMatrixAt(k, M);
    if (color) m.setColorAt(k, color);
    count[name] = k + 1;
  }

  const WHITE = new THREE.Color(1, 1, 1), SHADE = new THREE.Color();
  function detail(l) {
    if (onPentridge(l.x, l.z)) return; // (the prison's ground, js/pentridge.js)
    l.y ??= terrainHeight(l.x, l.z);
    // the slope along the lot's own x and z
    const f = l.front, bx = l.s.nx * f, bz = l.s.nz * f;
    const su = (terrainHeight(l.x + bz * 4, l.z - bx * 4) - terrainHeight(l.x - bz * 4, l.z + bx * 4)) / 8;
    const sv = (terrainHeight(l.x + bx * 10, l.z + bz * 10) - terrainHeight(l.x - bx * 10, l.z - bz * 10)) / 20;
    put('lot', l, 0, 0.05, 0, LOT + 0.05, 1, DEPTH, SHADE.setScalar(0.85 + l.r(9) * 0.2), su, sv);
    const lift = (z) => sv * z; // (the ground at z, against the lot's middle)
    if (l.park) {
      for (let i = 0; i < 2; i++) put('tree', l, (l.r(20 + i) - 0.5) * 4, lift((i - 0.5) * 9), (i - 0.5) * 9, 1.2, 1.3 + l.r(22 + i) * 0.6, 1.2, LEAVES[(l.r(24 + i) * 4) | 0]);
      return;
    }
    const h = S.house(l), wall = WALLS[(l.r(4) * WALLS.length) | 0], roof = ROOFS[(l.r(5) * ROOFS.length) | 0], trim = TRIM[(l.r(6) * TRIM.length) | 0];
    const z = h.at, y = lift(z) - 0.25; // (sunk a little into the slope)
    put(h.two ? 'house2' : 'house1', l, 0, y, z, h.w, h.h + 0.25, h.d, wall);
    if (h.shop) put('roof', l, 0, y + h.h + 0.25, z - 0.6, h.w - 0.3, 0.8, h.d - 1.6, roof);
    else put('roof', l, 0, y + h.h + 0.25, z, h.w + 0.15, 1.5 + l.r(7), h.d + 0.5, roof);
    put('verandah', l, 0, y + 0.25, z + h.d / 2, h.w, 1, h.shop ? 1.4 : 1, h.shop ? trim : l.r(8) < 0.5 ? WHITE : roof);
    if (!h.shop) put('fence', l, 0, lift(DEPTH / 2 - 1.9), DEPTH / 2 - 1.9, LOT - 0.1, 1, 1, trim);
    if (l.r(11) < 0.55) put('tree', l, (l.r(12) - 0.5) * 4, lift(-7), -5 - l.r(13) * 4, 0.9, 0.8 + l.r(14) * 0.7, 0.9, LEAVES[(l.r(15) * 4) | 0]);
    if (!h.shop && l.r(16) < 0.18) put('tree', l, -2.4, lift(9.6), 9.6, 0.55, 0.65, 0.55, LEAVES[(l.r(17) * 4) | 0]); // (street tree)
  }
  // further out a lot is just its house's roofline, three lots to one block
  function coarse(l, i) {
    if (i % 3 !== 1 || onPentridge(l.x, l.z)) return;
    l.y ??= terrainHeight(l.x, l.z);
    const tall = l.r(30) > 0.97;
    put('far', l, 0, -0.3, l.park ? 0 : 3, l.park ? 9 : LOT * 3.1, tall ? 14 + l.r(31) * 12 : 4 + l.r(31) * 3.5, l.park ? 9 : 11, l.park ? LEAVES[(l.r(32) * 4) | 0] : ROOFS[(l.r(33) * ROOFS.length) | 0]);
    put('lot', l, 0, 0.05, 0, LOT * 3.05, 1, DEPTH, SHADE.setScalar(0.85));
  }

  const last = { x: Infinity, z: Infinity };
  const stats = { near: 0, far: 0, ms: 0 };
  function update(x, z) {
    if (Math.hypot(x - last.x, z - last.z) < 30) return;
    last.x = x; last.z = z;
    const t0 = performance.now();
    for (const k in meshes) count[k] = 0;
    stats.near = stats.far = 0;
    const want = [];
    S.segs.forEach((s, si) => {
      const u = (x - s.a.x) * s.ux + (z - s.a.z) * s.uz, v = (x - s.a.x) * s.nx + (z - s.a.z) * s.nz;
      if (v < -FAR - 120 || v > OUTER + FAR || u < -FAR - OUTER || u > s.len + FAR + OUTER) return;
      for (let iu = Math.floor((u - FAR) / SPAN); iu <= Math.floor((u + FAR) / SPAN); iu++) {
        for (let iv = Math.max(Math.floor(INNER / ROW), Math.floor((v - FAR) / ROW)); iv <= Math.min(Math.floor(OUTER / ROW), Math.floor((v + FAR) / ROW)); iv++) {
          const c = S.world(s, (iu + 0.5) * SPAN, (iv + 0.5) * ROW), d = Math.hypot(c.x - x, c.z - z);
          if (d < FAR) want.push([d, si, iu, iv]);
        }
      }
    });
    want.sort((a, b) => a[0] - b[0]); // (the nearest first, should a pool fill)
    let made = performance.now();
    for (const [d, si, iu, iv] of want) {
      const lots = S.tile(si, iu, iv).lots;
      if (d < NEAR) { for (const l of lots) detail(l); stats.near += lots.length; } else { lots.forEach(coarse); stats.far += lots.length; }
    }
    for (const k in meshes) {
      const m = meshes[k];
      m.count = count[k];
      m.visible = m.count > 0;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    stats.ms = Math.round(performance.now() - t0);
  }
  scene.add(group);
  return { group, update, stats, meshes, surroundings: S };
}

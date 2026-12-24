// Melbourne's wildlife (js/wildlife.js). Ten species spawn out of habitat around the camera and despawn when it leaves:
//   silver gulls (flocks over the Yarra, Docklands and the bay, some standing on the banks), pelicans (gliding low over the
//   water), Pacific black ducks (swimming on the river and ponds, dabbling), feral pigeons (flocks pecking in Federation
//   Square, the Town Hall frontage and the Bourke St Mall: they burst up when the player runs at them or a car passes within
//   4 m, fly off and land again), Australian magpies (lawns; in spring, rarely, one swoops the player), masked lapwings
//   (ovals and lawns), rainbow lorikeets (noisy pairs flitting between trees), common brushtail possums (night only, in park
//   trees, glowing eyes), grey-headed flying foxes (dusk and night, high over the river) and butterflies (parks by day).
//
// Habitat comes from the geodata: one 10 m raster mask (sea / river / pond and lake / lawn / sports oval) is painted from
// GEO.water and GEO.parks, and the mapped trees (js/city-trees.js) are bucketed in a grid. Spawning is rejection sampling of
// that mask in a ring (40..230 m) round the camera, so nothing is precomputed per animal. Only animals within 250 m of the
// camera exist; caps per quality tier (low-lite 40, low 60, medium 120, high 200 animals in all).
//
// Cost: each species is up to three InstancedMeshes (body, left wing, right wing; possums add an eyes mesh) with vertex
// colours, so about 30 draw calls however many animals. Wings flap by rotating the per-instance wing matrices about the
// shoulder (CPU, scratch matrices, no per-frame allocation). Flocks use small boids (seek, separation, cohesion, alignment).
// Calls are procedural Web Audio (no samples), panned and attenuated by distance from the camera.
//
// ?nowildlife turns it off. __city.wildlife.debug() reports counts and states; .animals(id), .focus(id), .forceSwoop().
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './melbourne-geodata.js';
import { terrainHeight } from './terrain.js';
import { playReal } from './real-sounds.js';
import { groundIndexFor } from './ground-index.js';
import { LITE, QUALITY } from './quality.js';
import { TELEPORT_LOCATIONS } from './city-config.js';

export const CONFIG = {
  total: LITE ? 40 : QUALITY === 'low' ? 60 : QUALITY === 'medium' ? 120 : 200,
  range: 250, // animals further than this from the camera are released
  spawnMin: 25, spawnMax: 225, // the ring they appear in
  waterY: -1.6, // the water plane (js/water.js)
  pigeonScare: 4.0, runSpeed: 3.0, carScare: 4.0,
  swoopCooldown: 80, swoopChancePerSec: 0.05 // spring only (Sep..Nov in Melbourne), or ?swoop
};
const TAU = Math.PI * 2;
const SCALE = 1.25; // birds are drawn a little larger than life so they read from the street
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.floor(rnd(a, b + 1));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (d) => ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
// ground under (x, z): the terrain, or the lawn/path surface of the city grid when a bit above it (js/ground-index.js)
let hit = null, hitTry = 0, hitScene = null;
function gy(x, z) {
  const t = terrainHeight(x, z);
  if (!hit && hitScene && performance.now() > hitTry) { hit = groundIndexFor(hitScene); hitTry = performance.now() + 3000; }
  if (hit) { const h = hit(x, z, t, t + 0.8); if (h > t) return h; }
  return t;
}

// ---------------------------------------------------------------------------------------------------------------------
// Habitat mask
const MX0 = -3000, MZ0 = -4600, MC = 10, MNX = 620, MNZ = 900;
const mask = new Uint8Array(MNX * MNZ); // 0 land, 1 bay, 2 river, 3 pond or lake, 4 lawn, 5 oval
const maskAt = (x, z) => {
  const i = Math.floor((x - MX0) / MC), j = Math.floor((z - MZ0) / MC);
  return i < 0 || j < 0 || i >= MNX || j >= MNZ ? 0 : mask[j * MNX + i];
};
const WATER = (1 << 1) | (1 << 2) | (1 << 3), STILL = (1 << 2) | (1 << 3), LAWN = (1 << 4) | (1 << 5);
function paint(rings, code) {
  let z0 = 1e9, z1 = -1e9;
  for (const r of rings) for (let k = 1; k < r.length; k += 2) { if (r[k] < z0) z0 = r[k]; if (r[k] > z1) z1 = r[k]; }
  const j0 = Math.max(0, Math.floor((z0 - MZ0) / MC)), j1 = Math.min(MNZ - 1, Math.ceil((z1 - MZ0) / MC));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const zc = MZ0 + (j + 0.5) * MC;
    xs.length = 0;
    for (const r of rings) {
      const n = r.length;
      for (let k = 0, p = n - 2; k < n; p = k, k += 2) {
        const za = r[p + 1], zb = r[k + 1];
        if ((za <= zc) !== (zb <= zc)) xs.push(r[p] + ((zc - za) / (zb - za)) * (r[k] - r[p]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - MX0) / MC - 0.5)), i1 = Math.min(MNX - 1, Math.floor((xs[q + 1] - MX0) / MC - 0.5));
      for (let i = i0; i <= i1; i++) mask[j * MNX + i] = code;
    }
  }
}
function buildMask() {
  for (const p of GEO.parks) if (p.cat !== 'pitch' && p.cat !== 'recreation_ground') paint(p.rings, 4);
  for (const p of GEO.parks) if (p.cat === 'pitch' || p.cat === 'recreation_ground') paint(p.rings, 5);
  for (const w of GEO.water) paint(w.rings, w.kind === 'sea' ? 1 : w.kind === 'river' ? 2 : 3);
}

// Plazas for the pigeons (world metres). Fed Square's deck is the one js/forma-landmarks.js lays (the model's frame about the site).
const FED = GEO.landmarks['Federation Square'] || { x: 142.7, z: 345.9 };
const FED_DECK = [[-125, 93], [-50, 93], [-50, 36], [5, 36], [5, -45], [-45, -62], [-107, -43], [-124, -42]].map(([x, y]) => [FED.x + x, FED.z - y]);
const swanX = TELEPORT_LOCATIONS.flinders.x - 3.6, elizX = TELEPORT_LOCATIONS.bourke.x - 3.6, bourkeZ = TELEPORT_LOCATIONS.bourke.z - 40;
const TOWNHALL = GEO.landmarks['Melbourne Town Hall'] || { x: 42.5, z: -43.4 };
const PLAZAS = [
  { name: 'Federation Square', poly: FED_DECK, x: FED.x - 60, z: FED.z - 10, r: 80 },
  { name: 'Bourke St Mall', rect: [(swanX + elizX) / 2, bourkeZ, (elizX - swanX) / 2 - 14, 4.5], x: (swanX + elizX) / 2, z: bourkeZ, r: 90 },
  { name: 'City Square', rect: [swanX + 12.5, TOWNHALL.z, 3, 18], x: swanX + 12.5, z: TOWNHALL.z, r: 25 }
];
function inPoly(p, x, z) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}
function plazaPoint(pl, out) {
  for (let k = 0; k < 24; k++) {
    if (pl.rect) { const [cx, cz, hx, hz] = pl.rect; out.x = cx + rnd(-hx, hx); out.z = cz + rnd(-hz, hz); return true; }
    const x = pl.x + rnd(-pl.r, pl.r), z = pl.z + rnd(-pl.r, pl.r);
    if (inPoly(pl.poly, x, z)) { out.x = x; out.z = z; return true; }
  }
  return false;
}

// Trees, bucketed in 50 m cells over the mask's extent
const TC = 50, TNX = Math.ceil((MNX * MC) / TC), TNZ = Math.ceil((MNZ * MC) / TC);
let treeXZ = null, treeStart = null, treeIdx = null;
async function buildTrees() {
  let T;
  try { T = (await import('./city-trees.js')).REAL_TREES; } catch (e) { T = new Float32Array(0); }
  const n = T.length / 2, cnt = new Uint32Array(TNX * TNZ + 1), cell = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const ci = Math.floor((T[i * 2] - MX0) / TC), cj = Math.floor((T[i * 2 + 1] - MZ0) / TC);
    cell[i] = ci < 0 || cj < 0 || ci >= TNX || cj >= TNZ ? -1 : cj * TNX + ci;
    if (cell[i] >= 0) cnt[cell[i] + 1]++;
  }
  for (let c = 0; c < TNX * TNZ; c++) cnt[c + 1] += cnt[c];
  const fill = cnt.slice(), idx = new Uint32Array(cnt[TNX * TNZ]);
  for (let i = 0; i < n; i++) if (cell[i] >= 0) idx[fill[cell[i]]++] = i;
  treeXZ = T; treeStart = cnt; treeIdx = idx;
}
const _t = { x: 0, z: 0 };
/** a random tree within (rMin, rMax) of (cx, cz) into _t; parkOnly keeps trees at the edge of or inside a lawn */
function treeNear(cx, cz, rMin, rMax, parkOnly) {
  if (!treeXZ || treeIdx.length === 0) return false;
  for (let k = 0; k < 30; k++) {
    const a = rnd(0, TAU), r = rnd(rMin, rMax), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const ci = Math.floor((x - MX0) / TC), cj = Math.floor((z - MZ0) / TC);
    if (ci < 0 || cj < 0 || ci >= TNX || cj >= TNZ) continue;
    const c = cj * TNX + ci, n = treeStart[c + 1] - treeStart[c];
    if (!n) continue;
    const t = treeIdx[treeStart[c] + Math.floor(Math.random() * n)], tx = treeXZ[t * 2], tz = treeXZ[t * 2 + 1];
    if (parkOnly && !(LAWN & (1 << maskAt(tx, tz))) && !(LAWN & (1 << maskAt(tx + 14, tz))) && !(LAWN & (1 << maskAt(tx - 14, tz))) && !(LAWN & (1 << maskAt(tx, tz + 14))) && !(LAWN & (1 << maskAt(tx, tz - 14)))) continue;
    _t.x = tx; _t.z = tz; return true;
  }
  return false;
}
const _p = { x: 0, z: 0 };
/** a random mask cell of the given kinds in the ring (rMin, rMax) round (cx, cz), into _p */
function maskNear(codes, cx, cz, rMin, rMax) {
  for (let k = 0; k < 24; k++) {
    const a = rnd(0, TAU), r = rnd(rMin, rMax), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (codes & (1 << maskAt(x, z))) { _p.x = x + rnd(-4, 4); _p.z = z + rnd(-4, 4); return true; }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry (forward +z, up +y, feet on y = 0; parts carry vertex colours that multiply the instance tint)
function colour(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const ell = (rx, ry, rz, x, y, z, hex, s = 8, h = 6) => colour(new THREE.SphereGeometry(1, s, h).scale(rx, ry, rz).translate(x, y, z), hex);
const box = (w, h, l, x, y, z, hex, rx = 0) => colour(new THREE.BoxGeometry(w, h, l).rotateX(rx).translate(x, y, z), hex);
const cone = (r, len, x, y, z, hex, tilt = 0) => colour(new THREE.ConeGeometry(r, len, 6).rotateX(Math.PI / 2 + tilt).translate(x, y, z + len / 2), hex);
const legs = (x, h, z, hex, w = 0.012) => [box(w, h, w, x, h / 2, z, hex), box(w, h, w, -x, h / 2, z, hex)];
/** a wing: shoulder at the origin, extending along +x (or -x for the left), chord along z. cols = front root, front mid, tip, trailing outer, trailing root */
function wingGeo(side, hs, c0, c1, sweep, cols) {
  const P = [[0, 0, c0 / 2], [hs * 0.55, 0, c0 * 0.45 - sweep * 0.2], [hs, -0.01, -sweep], [hs * 0.72, 0, -c1 - sweep * 0.3], [0, 0, -c0 / 2]];
  const pos = new Float32Array(15), col = new Float32Array(15), nor = new Float32Array(15);
  for (let i = 0; i < 5; i++) {
    pos.set([P[i][0] * side, P[i][1], P[i][2]], i * 3); nor.set([0, 1, 0], i * 3);
    const c = new THREE.Color(cols[i]); col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex([0, 1, 4, 1, 3, 4, 1, 2, 3]);
  return g;
}
const merge = (parts) => mergeGeometries(parts.flat());

// ids: gull, pelican, duck, pigeon, magpie, lapwing, lorikeet, possum, bat, butterfly
const SPECIES = [
  { id: 'gull', w: 0.15, shoulder: [0.06, 0.04, 0.03], flap: 4.2, speed: 8,
    wing: { hs: 0.5, c0: 0.17, c1: 0.06, sw: 0.1, cols: [0xe8ecef, 0xaab3bb, 0x161616, 0x8f99a3, 0xdde2e6] },
    body: () => merge([ell(0.07, 0.065, 0.2, 0, 0.17, 0, 0xf3f3f1), ell(0.045, 0.045, 0.05, 0, 0.22, 0.2, 0xffffff), cone(0.015, 0.075, 0, 0.215, 0.24, 0xe6b01c), box(0.05, 0.012, 0.13, 0, 0.17, -0.25, 0xf6f6f6, 0.1),
      ell(0.1, 0.025, 0.1, 0, 0.2, -0.04, 0xa5aeb6), ell(0.01, 0.01, 0.01, 0.034, 0.23, 0.225, 0x111111, 4, 3), ell(0.01, 0.01, 0.01, -0.034, 0.23, 0.225, 0x111111, 4, 3), ...legs(0.025, 0.12, 0.02, 0xd8402a)]) },
  { id: 'pelican', w: 0.03, shoulder: [0.12, 0.2, 0.05], flap: 1.8, speed: 9,
    wing: { hs: 1.15, c0: 0.4, c1: 0.15, sw: 0.25, cols: [0xf5f5f3, 0xefefec, 0x141414, 0x2a2a2a, 0xf0f0ee] },
    body: () => merge([ell(0.18, 0.17, 0.46, 0, 0.35, 0, 0xf6f6f4), ell(0.09, 0.09, 0.2, 0, 0.5, 0.36, 0xf8f8f6), ell(0.06, 0.06, 0.07, 0, 0.6, 0.5, 0xf6f6f4), cone(0.045, 0.5, 0, 0.58, 0.54, 0xe2a98d, 0.1),
      ell(0.05, 0.05, 0.22, 0, 0.51, 0.7, 0xf0b79a), box(0.1, 0.03, 0.2, 0, 0.36, -0.5, 0x2a2a2a, 0.15), ...legs(0.06, 0.2, 0, 0xc9877a, 0.03)]) },
  { id: 'duck', w: 0.09, shoulder: [0.07, 0.15, 0], flap: 7, speed: 9,
    wing: { hs: 0.3, c0: 0.16, c1: 0.07, sw: 0.05, cols: [0x57493a, 0x5e5040, 0x2c3530, 0x6a5a48, 0x4a3e32] },
    body: () => merge([ell(0.09, 0.08, 0.2, 0, 0.1, 0, 0x594b3c), ell(0.055, 0.06, 0.07, 0, 0.2, 0.17, 0x4b4a3a), ell(0.057, 0.012, 0.07, 0, 0.215, 0.17, 0xcdc3a5), cone(0.02, 0.07, 0, 0.19, 0.22, 0x3a3f33, 0.08),
      ell(0.035, 0.03, 0.05, 0, 0.12, -0.2, 0x2a2a28), ell(0.012, 0.012, 0.012, 0.04, 0.22, 0.2, 0x0f0f0f, 4, 3), ell(0.012, 0.012, 0.012, -0.04, 0.22, 0.2, 0x0f0f0f, 4, 3)]) },
  { id: 'pigeon', w: 0.30, shoulder: [0.04, 0.12, 0.03], flap: 9, speed: 8,
    wing: { hs: 0.27, c0: 0.12, c1: 0.06, sw: 0.04, cols: [0x959ba3, 0x8a9099, 0x4a4f58, 0x6d737c, 0x7f858d] },
    body: () => merge([ell(0.065, 0.065, 0.15, 0, 0.12, 0, 0x8d939c), ell(0.04, 0.04, 0.045, 0, 0.17, 0.14, 0x59736a), ell(0.038, 0.036, 0.04, 0, 0.2, 0.17, 0x8a9099), cone(0.01, 0.035, 0, 0.2, 0.2, 0x2b2b2b),
      box(0.07, 0.01, 0.12, 0, 0.12, -0.2, 0x555a63, 0.1), ell(0.01, 0.01, 0.01, 0.028, 0.21, 0.185, 0xe0762a, 4, 3), ell(0.01, 0.01, 0.01, -0.028, 0.21, 0.185, 0xe0762a, 4, 3), ...legs(0.02, 0.07, 0.02, 0xc4576a, 0.01)]) },
  { id: 'magpie', w: 0.07, shoulder: [0.05, 0.19, 0.03], flap: 6, speed: 11,
    wing: { hs: 0.33, c0: 0.14, c1: 0.07, sw: 0.06, cols: [0xf2f2f2, 0xf0f0f0, 0x141416, 0x1a1a1c, 0x1a1a1c] },
    body: () => merge([ell(0.06, 0.065, 0.16, 0, 0.2, 0, 0x151517), ell(0.062, 0.05, 0.1, 0, 0.22, -0.02, 0xf3f3f3), ell(0.045, 0.045, 0.05, 0, 0.255, 0.15, 0x121214), ell(0.047, 0.02, 0.04, 0, 0.275, 0.1, 0xf4f4f4),
      cone(0.015, 0.075, 0, 0.25, 0.19, 0xb9c3cb), box(0.06, 0.012, 0.15, 0, 0.2, -0.22, 0xf0f0f0, 0.1), box(0.055, 0.012, 0.1, 0, 0.2, -0.17, 0x151517, 0.1),
      ell(0.01, 0.01, 0.01, 0.035, 0.265, 0.17, 0xcc3a22, 4, 3), ell(0.01, 0.01, 0.01, -0.035, 0.265, 0.17, 0xcc3a22, 4, 3), ...legs(0.02, 0.13, 0.01, 0x1a1a1a, 0.011)]) },
  { id: 'lapwing', w: 0.05, shoulder: [0.05, 0.3, 0.03], flap: 5, speed: 10,
    wing: { hs: 0.4, c0: 0.16, c1: 0.08, sw: 0.07, cols: [0x8a7960, 0x86745c, 0x151515, 0x2b2620, 0x7b6c55] },
    body: () => merge([ell(0.07, 0.07, 0.17, 0, 0.32, 0, 0x7f6f58), ell(0.06, 0.04, 0.12, 0, 0.3, 0.02, 0xf4f4f0), ell(0.04, 0.04, 0.045, 0, 0.43, 0.16, 0xf6f6f4), ell(0.043, 0.02, 0.04, 0, 0.455, 0.15, 0x161616), ell(0.03, 0.03, 0.012, 0.045, 0.43, 0.17, 0xe8c524, 5, 4), ell(0.03, 0.03, 0.012, -0.045, 0.43, 0.17, 0xe8c524, 5, 4),
      cone(0.013, 0.07, 0, 0.42, 0.2, 0xe3c12a), box(0.07, 0.012, 0.11, 0, 0.32, -0.2, 0xf3f3f0, 0.1), box(0.065, 0.013, 0.04, 0, 0.32, -0.26, 0x151515, 0.1), ...legs(0.025, 0.26, 0.01, 0xd8c04a, 0.012)]) },
  { id: 'lorikeet', w: 0.08, shoulder: [0.04, 0.18, 0.02], flap: 14, speed: 14,
    wing: { hs: 0.2, c0: 0.1, c1: 0.045, sw: 0.04, cols: [0x2f9a3c, 0x38a846, 0xe8c82a, 0x2a7a35, 0x2f9a3c] },
    body: () => merge([ell(0.045, 0.05, 0.12, 0, 0.16, 0, 0x2f9a3c), ell(0.046, 0.04, 0.07, 0, 0.145, 0.05, 0xe8742a), ell(0.04, 0.04, 0.04, 0, 0.195, 0.1, 0x2a4fc8), ell(0.042, 0.015, 0.03, 0, 0.17, 0.085, 0xd7d93a), ell(0.025, 0.02, 0.03, 0, 0.17, 0.12, 0x8ab04a),
      cone(0.012, 0.045, 0, 0.185, 0.14, 0xe8502a, 0.15), box(0.03, 0.008, 0.2, 0, 0.15, -0.2, 0x2a8a3a, 0.08), box(0.025, 0.009, 0.06, 0, 0.152, -0.31, 0xe8a82a, 0.08), ...legs(0.015, 0.05, 0.01, 0x777777, 0.009)]) },
  { id: 'possum', w: 0.05, shoulder: null,
    body: () => merge([ell(0.09, 0.085, 0.17, 0, 0.14, 0, 0x9c9c9a, 10, 8), ell(0.07, 0.05, 0.12, 0, 0.1, 0.02, 0xc9c6bd, 8, 6), ell(0.058, 0.055, 0.065, 0, 0.19, 0.16, 0xa9a8a4, 10, 8),
      cone(0.03, 0.1, 0, 0.175, 0.19, 0xb4b0a8, 0.05), ell(0.014, 0.012, 0.014, 0, 0.18, 0.3, 0xe58f9a, 6, 5),
      ell(0.032, 0.05, 0.012, 0.042, 0.25, 0.145, 0x8c8a86, 7, 6), ell(0.022, 0.036, 0.008, 0.042, 0.25, 0.155, 0xe0aaa4, 6, 5), ell(0.032, 0.05, 0.012, -0.042, 0.25, 0.145, 0x8c8a86, 7, 6), ell(0.022, 0.036, 0.008, -0.042, 0.25, 0.155, 0xe0aaa4, 6, 5),
      ell(0.034, 0.034, 0.05, 0, 0.12, -0.18, 0x6e6a66, 7, 6), ell(0.036, 0.036, 0.06, 0, 0.1, -0.25, 0x2c2826, 7, 6), ell(0.038, 0.038, 0.06, 0, 0.09, -0.34, 0x24201f, 7, 6), ell(0.04, 0.04, 0.06, 0, 0.1, -0.43, 0x1d1a19, 7, 6),
      ell(0.042, 0.042, 0.05, 0, 0.14, -0.5, 0x1a1817, 7, 6), ell(0.04, 0.04, 0.045, 0, 0.2, -0.53, 0x1a1817, 7, 6), ell(0.034, 0.034, 0.04, 0, 0.26, -0.5, 0x151312, 7, 6),
      ell(0.02, 0.03, 0.03, 0.07, 0.03, 0.11, 0x8a8782, 6, 5), ell(0.02, 0.03, 0.03, -0.07, 0.03, 0.11, 0x8a8782, 6, 5), ell(0.024, 0.035, 0.04, 0.075, 0.03, -0.1, 0x8a8782, 6, 5), ell(0.024, 0.035, 0.04, -0.075, 0.03, -0.1, 0x8a8782, 6, 5)]),
    eyes: () => mergeGeometries([ell(0.016, 0.016, 0.012, 0.03, 0.205, 0.205, 0xffd878, 6, 4), ell(0.016, 0.016, 0.012, -0.03, 0.205, 0.205, 0xffd878, 6, 4)]) },
  { id: 'bat', w: 0.07, shoulder: [0.04, 0.0, 0.05], flap: 3.4, speed: 8,
    wing: { hs: 0.5, c0: 0.2, c1: 0.05, sw: 0.1, cols: [0x2a211c, 0x1b1714, 0x100e0d, 0x1b1714, 0x241c18] },
    body: () => merge([ell(0.05, 0.05, 0.1, 0, 0, 0, 0x4a3a30), ell(0.055, 0.05, 0.05, 0, 0.012, 0.075, 0xb5642a), ell(0.035, 0.032, 0.04, 0, 0.02, 0.13, 0x5a4636), cone(0.015, 0.045, 0, 0.012, 0.15, 0x3e3029), ell(0.011, 0.02, 0.006, 0.02, 0.055, 0.12, 0x2a2018, 4, 3), ell(0.011, 0.02, 0.006, -0.02, 0.055, 0.12, 0x2a2018, 4, 3)]) },
  { id: 'butterfly', w: 0.12, shoulder: [0.004, 0.005, 0], flap: 12, speed: 1.4,
    wing: { hs: 0.03, c0: 0.035, c1: 0.03, sw: 0.0, cols: [0xffffff, 0xffffff, 0x2a1a10, 0xe8e0d0, 0xffffff] },
    body: () => merge([box(0.006, 0.006, 0.04, 0, 0, 0, 0x2a1d14)]) }
];
const NSP = SPECIES.length, G = { gull: 0, pelican: 1, duck: 2, pigeon: 3, magpie: 4, lapwing: 5, lorikeet: 6, possum: 7, bat: 8, butterfly: 9 };
const BUTTERFLY_TINTS = [0xffb347, 0xf5f0e0, 0xf6e050, 0xd9824a, 0x9ec3ff];

// states
const S_GROUND = 0, S_FLY = 1, S_FLEE = 2, S_LAND = 3, S_SWIM = 4, S_STAND = 5, S_PERCH = 6, S_SWOOP = 7, S_DESCEND = 8, S_RUN = 9, S_CLIMB = 10;
const STATE_NAMES = ['ground', 'fly', 'flee', 'land', 'swim', 'stand', 'perch', 'swoop', 'descend', 'run', 'climb'];

// scratch
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _root = new THREE.Matrix4(), _w = new THREE.Matrix4(), _m = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _sw = new THREE.Vector3(), _c = new THREE.Color();
const _Z = new THREE.Vector3(0, 0, 1), _fwd = new THREE.Vector3();

export function createWildlife({ scene, controllerManager: cm, cameraSystem, lightingSystem, getAudio = () => null, getCars = () => [] }) {
  buildMask();
  hitScene = scene;
  const treesReady = buildTrees();
  const flags = new URLSearchParams(location.search);
  const forceSpring = flags.has('swoop');
  const spring = forceSpring || [8, 9, 10].includes(new Date().getMonth());

  // --- meshes
  const root = new THREE.Group(); root.name = 'wildlife'; scene.add(root);
  const bodyMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9 });
  const wingMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const possumMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, emissive: new THREE.Color(0x3a3c42) }); // (a faint lift so the grey fur reads at night)
  const eyeMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe9a0 });
  const weightSum = SPECIES.reduce((s, d) => s + d.w, 0);
  const sp = SPECIES.map((d, k) => {
    const cap = Math.max(k === G.pelican ? 2 : 3, Math.round((CONFIG.total * d.w) / weightSum));
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; for (let i = 0; i < cap; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, _c.set(0xffffff)); } m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); return m; };
    const o = { d, k, cap, n: 0, body: mk(d.body(), k === G.possum ? possumMat : bodyMat), wl: null, wr: null, eyes: null, pool: [] };
    if (d.wing) { const w = d.wing; o.wl = mk(wingGeo(-1, w.hs, w.c0, w.c1, w.sw, w.cols), wingMat); o.wr = mk(wingGeo(1, w.hs, w.c0, w.c1, w.sw, w.cols), wingMat); }
    if (d.eyes) { o.eyes = new THREE.InstancedMesh(d.eyes(), eyeMat, cap); o.eyes.frustumCulled = false; for (let i = 0; i < cap; i++) o.eyes.setMatrixAt(i, ZERO); root.add(o.eyes); }
    for (let i = 0; i < cap; i++) o.pool.push({ s: o, idx: i, on: false, dirty: false, g: null, st: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, sp: 0, vy: 0, ph: 0, fold: 0, hz: 0, amp: 0, sc: 1, bob: 0,
      t: 0, ax: 0, az: 0, tx: 0, tz: 0, ty: 0, callT: 0, ox: 0, oz: 0, lift: 0, aux: 0, aux2: 0, tint: 1 });
    return o;
  });
  const GROUPS = [];
  for (let i = 0; i < 48; i++) GROUPS.push({ on: false, s: null, m: [], mode: 0, t: 0, cx: 0, cz: 0, R: 30, w: 0.2, th: 0, ty: 20, tx: 0, tz: 0, mx: 0, mz: 0, hx: 0, hz: 1, plaza: null, rt: 0 });

  const st = { t: 0, spawnT: 0, px: 0, pz: 0, pspeed: 0, running: false, onFoot: true, bursts: 0, swoops: 0, swoopT: 40, calls: 0, lastCall: 0, callKinds: {}, nf: 0, pyaw: 0, firstFrames: 0, camX: 0, camZ: 0, lastBurst: -99 };
  const counts = new Int32Array(NSP);

  // ----------------------------------------------------------------------------------------------------------------
  // Sound: procedural calls, panned and attenuated from the camera
  let noiseBuf = null;
  function sound(kind, x, y, z, vol = 1) {
    const au = getAudio(), ctx = au?.context;
    if (!ctx || ctx.state !== 'running' || !au.mix) return;
    const cam = cameraSystem.camera, dx = x - cam.position.x, dz = z - cam.position.z, dist = Math.hypot(dx, dz, y - cam.position.y);
    const now = ctx.currentTime;
    if (dist > 95 || now - st.lastCall < 0.3) return;
    st.lastCall = now; st.calls++; st.callKinds[kind] = (st.callKinds[kind] || 0) + 1;
    cam.getWorldDirection(_fwd);
    const pan = clamp(((dx * -_fwd.z + dz * _fwd.x) / (Math.hypot(dx, dz) || 1)) * 0.8, -0.9, 0.9);
    const out = ctx.createGain(), pn = ctx.createStereoPanner();
    out.gain.value = (0.5 * vol) / (1 + dist / 7); pn.pan.value = pan;
    out.connect(pn); pn.connect(au.mix);
    const t0 = now + 0.02;
    const osc = (type, f0, f1, at, dur, g, bp = 0, bq = 1.2) => {
      const o = ctx.createOscillator(), gn = ctx.createGain(); let tail = o;
      o.type = type; o.frequency.setValueAtTime(f0, t0 + at); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + at + dur);
      gn.gain.setValueAtTime(0.0001, t0 + at); gn.gain.exponentialRampToValueAtTime(g, t0 + at + Math.min(0.02, dur / 3)); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      if (bp) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = bp; f.Q.value = bq; o.connect(f); tail = f; }
      tail.connect(gn); gn.connect(out); o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
    };
    const noise = (at, dur, g, hz, q = 0.8, type = 'bandpass') => {
      if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
      s.buffer = noiseBuf; s.loop = true; f.type = type; f.frequency.value = hz; f.Q.value = q;
      gn.gain.setValueAtTime(0.0001, t0 + at); gn.gain.exponentialRampToValueAtTime(g, t0 + at + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      s.connect(f); f.connect(gn); gn.connect(out); s.start(t0 + at, Math.random()); s.stop(t0 + at + dur + 0.05);
    };
    if (kind === 'carol' && playReal(ctx, out, 'magpie', { gain: 0.8, rate: rnd(0.96, 1.05) })) return;
    if (kind === 'squawk' && playReal(ctx, out, 'gulls', { gain: 0.7, rate: rnd(0.95, 1.06) })) return;
    if (kind === 'carol') { // the magpie's warble: a run of liquid notes
      const base = rnd(700, 950); let at = 0;
      for (let i = 0; i < rint(5, 8); i++) { const f = base * [1, 1.5, 1.26, 1.78, 1.12, 1.68][i % 6]; osc('triangle', f * 1.08, f, at, rnd(0.12, 0.2), 0.5); osc('sine', f * 2.02, f * 1.95, at, 0.12, 0.12); at += rnd(0.13, 0.22); }
    } else if (kind === 'squawk') { for (let i = 0; i < rint(2, 4); i++) osc('sawtooth', 1750 - i * 60, 1050, i * 0.3, 0.22, 0.35, 1900, 1.4); }
    else if (kind === 'screech') { for (let i = 0; i < rint(2, 4); i++) { osc('square', 3500, 2500, i * 0.11, 0.07, 0.2, 3200, 2); } }
    else if (kind === 'kek') { for (let i = 0; i < rint(4, 7); i++) osc('square', 2300, 1700, i * 0.11, 0.05, 0.25, 2200, 3); }
    else if (kind === 'quack') { for (let i = 0; i < rint(1, 3); i++) osc('sawtooth', 560, 290, i * 0.24, 0.17, 0.3, 950, 1.5); }
    else if (kind === 'coo') { osc('sine', 300, 250, 0, 0.3, 0.3); osc('sine', 290, 240, 0.4, 0.34, 0.3); }
    else if (kind === 'wings') { noise(0, 0.4, 0.5, 1400, 0.6); noise(0.12, 0.3, 0.3, 1900, 0.6); }
    else if (kind === 'swoop') { noise(0, 0.5, 0.5, 900, 0.4); noise(0.35, 0.05, 0.9, 3500, 1, 'highpass'); noise(0.47, 0.05, 0.9, 3500, 1, 'highpass'); osc('square', 2800, 1900, 0.0, 0.06, 0.1, 2800, 3); }
    else if (kind === 'hiss') { noise(0, 0.7, 0.3, 5000, 0.5, 'highpass'); }
    else if (kind === 'chitter') { for (let i = 0; i < 6; i++) osc('square', 4400, 3600, i * 0.07, 0.04, 0.08, 4200, 3); }
  }

  // ----------------------------------------------------------------------------------------------------------------
  // Spawning
  function newGroup(o, mode = 0) {
    for (const g of GROUPS) if (!g.on) { g.on = true; g.s = o; g.m.length = 0; g.mode = mode; g.t = 0; g.plaza = null; g.rt = 0; return g; }
    return null;
  }
  function addBird(g, x, z, y, state, yaw = rnd(0, TAU)) {
    const o = g.s;
    let a = null;
    for (const c of o.pool) if (!c.on) { a = c; break; }
    if (!a) return null;
    a.on = true; a.dirty = true; a.g = g; a.st = state; a.x = x; a.z = z; a.y = y; a.yaw = yaw; a.pitch = 0; a.roll = 0; a.sp = 0; a.vy = 0; a.ph = rnd(0, TAU); a.t = rnd(0.3, 3);
    a.fold = state === S_FLY ? 1 : 0; a.hz = 0; a.amp = 0.7; a.bob = 0; a.lift = 0; a.aux = 0; a.aux2 = 0; a.sc = SCALE * rnd(0.92, 1.08); a.ax = x; a.az = z; a.callT = rnd(2, 12);
    a.tint = rnd(0.88, 1);
    o.body.setColorAt(a.idx, _c.setRGB(a.tint, a.tint, a.tint)); o.body.instanceColor.needsUpdate = true;
    if (o.k === G.butterfly) { _c.set(BUTTERFLY_TINTS[rint(0, BUTTERFLY_TINTS.length - 1)]); o.wl.setColorAt(a.idx, _c); o.wr.setColorAt(a.idx, _c); o.wl.instanceColor.needsUpdate = o.wr.instanceColor.needsUpdate = true; a.sc = rnd(1.3, 2); }
    else if (o.k === G.gull || o.k === G.pigeon) { _c.setRGB(a.tint, a.tint, a.tint); if (o.wl) { o.wl.setColorAt(a.idx, _c); o.wr.setColorAt(a.idx, _c); o.wl.instanceColor.needsUpdate = o.wr.instanceColor.needsUpdate = true; } }
    g.m.push(a); o.n++;
    return a;
  }
  function release(a) {
    if (!a.on) return;
    a.on = false; a.dirty = true; a.s.n--;
    const g = a.g; if (g) { const i = g.m.indexOf(a); if (i >= 0) g.m.splice(i, 1); if (!g.m.length) g.on = false; }
    a.g = null;
  }
  const free = (o) => o.cap - o.n;
  const camDist = (x, z) => Math.hypot(x - st.camX, z - st.camZ);

  const spawners = [
    // gulls: a flock circling over the water, or standing on the bank
    (o) => {
      if (free(o) < 3 || !maskNear(WATER, st.camX, st.camZ, CONFIG.spawnMin, CONFIG.spawnMax)) return false;
      const stand = Math.random() < 0.4, n = Math.min(free(o), rint(3, 6));
      if (stand) {
        let found = false;
        for (let k = 0; k < 8 && !found; k++) { const a = rnd(0, TAU); for (let r = 1; r <= 7; r++) { const x = _p.x + Math.cos(a) * r * MC, z = _p.z + Math.sin(a) * r * MC; if (!(WATER & (1 << maskAt(x, z)))) { _t.x = _p.x + Math.cos(a) * (r * MC - 5); _t.z = _p.z + Math.sin(a) * (r * MC - 5); found = true; break; } } }
        if (!found || (WATER & (1 << maskAt(_t.x, _t.z)))) return false;
        const g = newGroup(o, 1); if (!g) return false;
        for (let i = 0; i < n; i++) { const x = _t.x + rnd(-2.5, 2.5), z = _t.z + rnd(-2.5, 2.5); addBird(g, x, z, gy(x, z) + 0.05, S_STAND); }
        g.cx = _t.x; g.cz = _t.z; return true;
      }
      const g = newGroup(o, 0); if (!g) return false;
      g.cx = _p.x; g.cz = _p.z; g.R = rnd(25, 55); g.w = rnd(0.12, 0.22) * (Math.random() < 0.5 ? -1 : 1); g.th = rnd(0, TAU); g.ty = rnd(14, 30); g.t = rnd(15, 35);
      for (let i = 0; i < n; i++) { const a = addBird(g, _p.x + rnd(-15, 15), _p.z + rnd(-15, 15), g.ty + rnd(-3, 3), S_FLY); if (a) a.sp = 7; }
      return true;
    },
    // pelicans: one or two gliding low over the water
    (o) => {
      if (free(o) < 1 || !maskNear(WATER, st.camX, st.camZ, 50, CONFIG.spawnMax)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      g.tx = _p.x; g.tz = _p.z; g.ty = rnd(5, 9); g.t = 0;
      for (let i = 0, n = Math.min(free(o), rint(1, 2)); i < n; i++) { const a = addBird(g, _p.x + i * 6, _p.z + i * 4, g.ty, S_FLY); if (a) { a.sp = 8; a.yaw = rnd(0, TAU); } }
      return true;
    },
    // ducks: a few swimming on river or pond
    (o) => {
      if (free(o) < 2 || !maskNear(STILL, st.camX, st.camZ, 15, CONFIG.spawnMax)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      g.cx = _p.x; g.cz = _p.z;
      for (let i = 0, n = Math.min(free(o), rint(2, 5)); i < n; i++) { const x = _p.x + rnd(-3, 3), z = _p.z + rnd(-3, 3); if (STILL & (1 << maskAt(x, z))) addBird(g, x, z, CONFIG.waterY, S_SWIM); }
      if (!g.m.length) { g.on = false; return false; }
      return true;
    },
    // pigeons: a flock in a plaza
    (o) => {
      if (free(o) < 4) return false;
      const cand = PLAZAS.filter((p) => camDist(p.x, p.z) < CONFIG.spawnMax + p.r);
      if (!cand.length) return false;
      const pl = cand[rint(0, cand.length - 1)];
      if (!plazaPoint(pl, _p)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      g.plaza = pl; g.cx = _p.x; g.cz = _p.z;
      for (let i = 0, n = Math.min(free(o), rint(5, 9)); i < n; i++) {
        const x = _p.x + rnd(-3, 3), z = _p.z + rnd(-3, 3), a = addBird(g, x, z, gy(x, z), S_GROUND);
        if (a) a.lift = 0.2;
      }
      return true;
    },
    // magpies on a lawn
    (o) => {
      if (st.nf > 0.5 || free(o) < 1 || !maskNear(LAWN, st.camX, st.camZ, CONFIG.spawnMin, CONFIG.spawnMax)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      for (let i = 0, n = Math.min(free(o), rint(1, 3)); i < n; i++) addBird(g, _p.x + rnd(-5, 5), _p.z + rnd(-5, 5), 0, S_GROUND);
      return true;
    },
    // lapwings on an oval or lawn (ovals first)
    (o) => {
      if (st.nf > 0.5 || free(o) < 1 || !(maskNear(1 << 5, st.camX, st.camZ, CONFIG.spawnMin, CONFIG.spawnMax) || maskNear(LAWN, st.camX, st.camZ, CONFIG.spawnMin, CONFIG.spawnMax))) return false;
      const g = newGroup(o, 0); if (!g) return false;
      for (let i = 0, n = Math.min(free(o), rint(1, 2)); i < n; i++) addBird(g, _p.x + rnd(-6, 6), _p.z + rnd(-6, 6), 0, S_GROUND);
      return true;
    },
    // lorikeets: a pair perched in a tree
    (o) => {
      if (st.nf > 0.5 || free(o) < 2 || !treeNear(st.camX, st.camZ, CONFIG.spawnMin, CONFIG.spawnMax, false)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      g.tx = _t.x; g.tz = _t.z; g.ty = gy(_t.x, _t.z) + 6.5; g.t = rnd(2, 6);
      for (let i = 0; i < 2; i++) addBird(g, _t.x + rnd(-0.7, 0.7), _t.z + rnd(-0.7, 0.7), g.ty + rnd(-0.5, 0.2), S_PERCH);
      return true;
    },
    // possums: night, in park trees
    (o) => {
      if (st.nf < 0.5 || free(o) < 1 || !treeNear(st.camX, st.camZ, 10, CONFIG.spawnMax - 40, true)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      const a = addBird(g, _t.x + 0.25, _t.z, gy(_t.x, _t.z) + 2.4, S_PERCH);
      a.ax = _t.x; a.az = _t.z; a.t = rnd(3, 8); a.pitch = -0.3; a.aux = 0;
      return true;
    },
    // flying foxes: dusk and night, over the river
    (o) => {
      if (st.nf < 0.2 || free(o) < 3 || !(maskNear(1 << 2, st.camX, st.camZ, 60, CONFIG.spawnMax) || maskNear(LAWN, st.camX, st.camZ, 60, CONFIG.spawnMax))) return false;
      const g = newGroup(o, 0); if (!g) return false;
      g.ty = rnd(28, 55); g.tx = _p.x; g.tz = _p.z; g.t = 0;
      for (let i = 0, n = Math.min(free(o), rint(3, 6)); i < n; i++) { const a = addBird(g, _p.x + rnd(-14, 14), _p.z + rnd(-14, 14), g.ty + rnd(-4, 4), S_FLY); if (a) { a.sp = 7; a.yaw = rnd(0, TAU); } }
      return true;
    },
    // butterflies over park lawns by day
    (o) => {
      if (st.nf > 0.3 || free(o) < 2 || !maskNear(1 << 4, st.camX, st.camZ, 15, CONFIG.spawnMax - 40)) return false;
      const g = newGroup(o, 0); if (!g) return false;
      for (let i = 0, n = Math.min(free(o), rint(2, 4)); i < n; i++) { const a = addBird(g, _p.x + rnd(-4, 4), _p.z + rnd(-4, 4), 0, S_FLY); if (a) { a.aux = rnd(0.6, 2.2); a.tx = a.x; a.tz = a.z; a.ty = a.aux; a.y = gy(a.x, a.z) + a.aux; a.ax = _p.x; a.az = _p.z; } }
      return true;
    }
  ];

  // ----------------------------------------------------------------------------------------------------------------
  // Movement
  const _sep = { x: 0, z: 0 };
  /** flock steering: separation, cohesion and alignment folded into the seek target (tx, tz) */
  function boid(a, g, tx, tz) {
    let sx = 0, sz = 0;
    for (const b of g.m) {
      if (b === a || !b.on || b.st === S_GROUND || b.st === S_PERCH || b.st === S_STAND) continue;
      const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
      if (d2 < 9 && d2 > 0.0001) { const k = (3 - Math.sqrt(d2)) / Math.sqrt(d2); sx += dx * k; sz += dz * k; }
    }
    _sep.x = tx + sx * 3 + (g.mx - a.x) * 0.15 + g.hx * 6; _sep.z = tz + sz * 3 + (g.mz - a.z) * 0.15 + g.hz * 6;
  }
  function steer(a, tx, ty, tz, speed, turn, dt, climb = 4) {
    const d = angDiff(Math.atan2(tx - a.x, tz - a.z) - a.yaw), mt = turn * dt;
    a.yaw += clamp(d, -mt, mt);
    a.roll += (clamp(-d * 1.1, -0.75, 0.75) - a.roll) * Math.min(1, dt * 4);
    a.sp += (speed - a.sp) * Math.min(1, dt * 1.5);
    a.x += Math.sin(a.yaw) * a.sp * dt; a.z += Math.cos(a.yaw) * a.sp * dt;
    a.vy += (clamp((ty - a.y) * 0.9, -climb, climb) - a.vy) * Math.min(1, dt * 2);
    a.y += a.vy * dt;
    a.pitch += (-Math.atan2(a.vy, Math.max(a.sp, 1)) - a.pitch) * Math.min(1, dt * 4);
  }
  /** a ground animal wandering about its anchor: a few steps, then a peck */
  function wander(a, dt, speed, range, peck) {
    a.t -= dt;
    if (a.t <= 0) {
      if (a.aux > 0.5 || !peck) { a.aux = 0; a.t = rnd(0.8, 2.5); a.tx = a.ax + rnd(-range, range); a.tz = a.az + rnd(-range, range); a.aux2 = 1; }
      else { a.aux = 1; a.t = rnd(0.5, 1.6); a.aux2 = 0; }
    }
    const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
    if (a.aux2 && d > 0.15) {
      const want = Math.atan2(dx, dz);
      a.yaw += clamp(angDiff(want - a.yaw), -6 * dt, 6 * dt);
      const sp = Math.min(speed, d / dt);
      a.x += Math.sin(a.yaw) * sp * dt; a.z += Math.cos(a.yaw) * sp * dt;
      a.bob = Math.abs(Math.sin(st.t * 9 + a.ph)) * 0.012; a.pitch += (-0.12 + Math.sin(st.t * 9 + a.ph) * 0.12 - a.pitch) * Math.min(1, dt * 12);
    } else {
      a.bob = 0;
      a.pitch += ((a.aux > 0.5 ? 0.55 + Math.sin(st.t * 14 + a.ph) * 0.12 : 0) - a.pitch) * Math.min(1, dt * 10);
    }
    a.y = gy(a.x, a.z) + a.lift;
  }
  const playerThreat = (a, r, needMove) => {
    const d = Math.hypot(a.x - st.px, a.z - st.pz);
    return d < r && (!needMove || st.running || !st.onFoot || d < 1.8);
  };
  const carThreat = (a, r) => {
    if (!st.onFoot && st.pspeed > 2 && Math.hypot(a.x - st.px, a.z - st.pz) < r) return true;
    if (Math.hypot(a.x - st.px, a.z - st.pz) > 60) return false;
    for (const c of getCars()) { if (c.parked || Math.abs(c.speed || 0) < 1.5) continue; const dx = a.x - c.x, dz = a.z - c.z; if (dx * dx + dz * dz < r * r) return true; }
    return false;
  };
  function takeOff(a, away, dist, alt, secs) {
    a.st = S_FLEE; a.t = secs; a.ty = gy(a.x, a.z) + alt + rnd(-1.5, 1.5); a.sp = 2;
    a.yaw = away; // (yaw is measured from +z toward +x)
    a.tx = a.x + Math.sin(away) * dist + rnd(-6, 6); a.tz = a.z + Math.cos(away) * dist + rnd(-6, 6);
    a.vy = 3;
  }

  const FLEE = { // species: [trigger radius, flight distance, altitude, seconds]
    [G.pigeon]: [CONFIG.pigeonScare, 60, 10, 7], [G.magpie]: [5, 14, 3, 2.5], [G.lapwing]: [9, 25, 7, 6], [G.gull]: [8, 80, 14, 12]
  };

  function think(a, dt, g) {
    const k = a.s.k;
    const dp = Math.hypot(a.x - st.px, a.z - st.pz);
    switch (k) {
      case G.gull: {
        if (a.st === S_STAND) {
          a.fold += (0 - a.fold) * Math.min(1, dt * 8); a.hz = 0; a.y = gy(a.x, a.z) + 0.05; a.bob = 0;
          a.t -= dt; if (a.t <= 0) { a.t = rnd(1, 4); a.yaw += rnd(-0.8, 0.8); }
          a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(12, 28); if (dp < 90) sound('squawk', a.x, a.y + 0.3, a.z, 0.7); }
          if (dp < 8 || carThreat(a, 6)) { if (g.mode === 1) { g.mode = 2; g.t = 0; g.cx = a.x; g.cz = a.z; g.R = rnd(30, 50); g.th = rnd(0, TAU); g.w = rnd(0.12, 0.2); g.ty = rnd(12, 24); g.rt = rnd(18, 30); for (const b of g.m) { if (b.st === S_STAND) { b.st = S_FLEE; b.t = 99; b.sp = 2; b.vy = 3; b.ty = g.ty; b.fold = 0; } } sound('squawk', a.x, a.y, a.z); } }
          break;
        }
        const tgt = g.mode === 1 ? null : g;
        const th = g.th + (g.m.indexOf(a) / Math.max(1, g.m.length)) * 0.8;
        let tx = g.cx + Math.cos(th) * g.R, tz = g.cz + Math.sin(th) * g.R;
        boid(a, g, tx, tz);
        steer(a, _sep.x, g.ty + Math.sin(st.t * 0.4 + a.ph) * 3, _sep.z, a.st === S_FLEE ? 9 : 7.5, 1.6, dt, 3);
        a.amp = 0.7; a.hz = Math.sin(st.t * 0.5 + a.ph * 3) > -0.2 ? 4.2 : 0; a.fold = 1;
        a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(10, 24); if (dp < 90) sound('squawk', a.x, a.y, a.z, 0.8); }
        if (tgt && a.st === S_FLEE && a.y > g.ty - 3) a.st = S_FLY;
        break;
      }
      case G.pelican: {
        const d = Math.hypot(g.tx - a.x, g.tz - a.z);
        if (d < 25 || g.t <= 0) { // a new stretch of water
          const near = maskNear(WATER, a.x, a.z, 90, 220);
          if (near) { g.tx = _p.x; g.tz = _p.z; } else { g.tx = a.x + rnd(-200, 200); g.tz = a.z + rnd(-200, 200); }
          g.t = rnd(20, 40);
        }
        const ty = Math.max(4.5, gy(a.x, a.z) + 4) + Math.sin(st.t * 0.3 + a.ph) * 1.2;
        steer(a, g.tx + (g.m.indexOf(a)) * 8, ty, g.tz, 9, 0.7, dt, 2);
        const flapping = Math.sin(st.t * 0.35 + a.ph * 2) > 0.3;
        a.hz = flapping ? 1.8 : 0; a.amp = 0.6; a.fold = 1;
        break;
      }
      case G.duck: {
        a.y = CONFIG.waterY + Math.sin(st.t * 1.6 + a.ph) * 0.012; a.fold += (0 - a.fold) * Math.min(1, dt * 8);
        a.t -= dt;
        if (a.t <= 0) { a.t = rnd(2, 6); a.aux2 = Math.random() < 0.25 ? 1.6 : 0; a.tx = rnd(-1, 1); a.tz = rnd(-1, 1); a.aux = rnd(0.15, 0.5); }
        const nx = a.x + Math.sin(a.yaw) * a.aux * dt * 2.5, nz = a.z + Math.cos(a.yaw) * a.aux * dt * 2.5;
        if (STILL & (1 << maskAt(nx + Math.sin(a.yaw) * 3, nz + Math.cos(a.yaw) * 3))) { a.x = nx; a.z = nz; a.yaw += (a.tx * 0.5 + Math.sin(st.t * 0.3 + a.ph) * 0.15) * dt; }
        else a.yaw += 1.6 * dt;
        // loosely follow the group
        const gdx = g.mx - a.x, gdz = g.mz - a.z; if (gdx * gdx + gdz * gdz > 36) a.yaw += clamp(angDiff(Math.atan2(gdx, gdz) - a.yaw), -0.8 * dt, 0.8 * dt);
        a.pitch += ((a.aux2 > 0 ? 0.9 : 0) - a.pitch) * Math.min(1, dt * 3); a.aux2 = Math.max(0, a.aux2 - dt);
        a.bob = 0;
        if (dp < 6 && (st.running || !st.onFoot)) { a.aux = 0.9; a.yaw += clamp(angDiff(Math.atan2(a.x - st.px, a.z - st.pz) - a.yaw), -2 * dt, 2 * dt); }
        a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(15, 40); if (dp < 60) sound('quack', a.x, a.y + 0.2, a.z, 0.7); }
        break;
      }
      case G.pigeon: {
        if (a.st === S_GROUND) {
          wander(a, dt, 0.5, 2.5, true); a.fold += (0 - a.fold) * Math.min(1, dt * 8); a.hz = 0;
          a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(10, 25); if (dp < 40) sound('coo', a.x, a.y, a.z, 0.5); }
          const scared = (dp < CONFIG.pigeonScare && (st.running || !st.onFoot)) || dp < 2.2 || carThreat(a, CONFIG.carScare);
          if (scared) {
            st.bursts++; st.lastBurst = st.t;
            let away = Math.atan2(a.x - st.px, a.z - st.pz); if (dp > 8) away = rnd(0, TAU);
            for (const b of g.m) if (b.st === S_GROUND) { b.st = S_FLEE; b.t = -rnd(0, 0.35); b.aux2 = away + rnd(-0.7, 0.7); b.aux = rnd(5, 9); }
            sound('wings', a.x, a.y + 1, a.z, 0.9);
          }
        } else if (a.st === S_FLEE) {
          a.t += dt; // (negative = the startle delay)
          if (a.t < 0) { a.y = gy(a.x, a.z) + a.lift; break; }
          if (a.sp === 0) { a.sp = 3; a.vy = 4; a.ty = gy(a.x, a.z) + rnd(7, 14); a.yaw = a.aux2; a.tx = a.x + Math.sin(a.aux2) * 70; a.tz = a.z + Math.cos(a.aux2) * 70; }
          boid(a, g, a.tx, a.tz);
          steer(a, _sep.x, a.ty, _sep.z, a.aux + 3, 3, dt, 6);
          a.hz = 9; a.amp = 0.8; a.fold = 1;
          if (a.t > 5 + (a.idx % 4)) { // time to come back down in a plaza
            a.st = S_LAND; const pl = g.plaza || PLAZAS[0];
            if (plazaPoint(pl, _p) && Math.hypot(_p.x - st.px, _p.z - st.pz) > 6) { a.ax = _p.x; a.az = _p.z; } else { a.ax = a.x; a.az = a.z; }
            a.tx = a.ax; a.tz = a.az; a.t = 0;
          }
        } else if (a.st === S_LAND) {
          a.t += dt;
          const d = Math.hypot(a.tx - a.x, a.tz - a.z), gyy = gy(a.tx, a.tz) + a.lift;
          boid(a, g, a.tx, a.tz);
          steer(a, d < 20 ? a.tx : _sep.x, d < 20 ? gyy + Math.min(10, d * 0.45) : Math.max(a.y, 8), d < 20 ? a.tz : _sep.z, d < 10 ? 4 : 8, 3, dt, 6);
          a.hz = 9; a.amp = 0.8; a.fold = 1;
          if (d < 1.5 && a.y < gyy + 1.2 || a.t > 40) { a.st = S_GROUND; a.x = a.tx; a.z = a.tz; a.y = gyy; a.sp = 0; a.vy = 0; a.roll = 0; a.pitch = 0; a.t = rnd(0.3, 1); a.aux = 0; }
        }
        break;
      }
      case G.magpie: case G.lapwing: {
        const f = FLEE[k];
        if (a.st === S_GROUND) {
          wander(a, dt, k === G.magpie ? 0.7 : 0.9, 5, true); a.fold += (0 - a.fold) * Math.min(1, dt * 8); a.hz = 0;
          a.callT -= dt;
          if (a.callT <= 0) { a.callT = rnd(14, 34); if (k === G.magpie && st.nf < 0.3 && dp < 70) sound('carol', a.x, a.y + 0.3, a.z); else if (k === G.lapwing && dp < 70) sound('kek', a.x, a.y + 0.3, a.z, 0.8); }
          if ((dp < f[0] && (st.running || dp < 2.5 || !st.onFoot)) || carThreat(a, 6)) {
            takeOff(a, Math.atan2(a.x - st.px, a.z - st.pz) + rnd(-0.6, 0.6), f[1], f[2], f[3]);
            if (k === G.lapwing) sound('kek', a.x, a.y + 1, a.z, 1.0);
          } else if (k === G.magpie && spring && st.onFoot && st.swoopT <= 0 && dp < 24 && dp > 8 && Math.random() < CONFIG.swoopChancePerSec * dt) {
            a.st = S_SWOOP; a.aux = 0; a.t = 0; a.sp = 4; a.vy = 4; a.ty = gy(a.x, a.z) + 10; st.swoopT = CONFIG.swoopCooldown;
            // start well away from the player, behind them
            a.yaw = Math.atan2(st.px - a.x, st.pz - a.z);
          }
        } else if (a.st === S_FLEE) {
          a.t -= dt;
          steer(a, a.tx, a.ty, a.tz, k === G.magpie ? 8 : 9, 3, dt, 5); a.hz = f ? 6 : 6; a.amp = 0.8; a.fold = 1;
          if (a.t <= 0) { a.st = S_LAND; a.ax = a.tx + rnd(-4, 4); a.az = a.tz + rnd(-4, 4); a.tx = a.ax; a.tz = a.az; }
        } else if (a.st === S_LAND) {
          const d = Math.hypot(a.tx - a.x, a.tz - a.z), gyy = gy(a.tx, a.tz);
          steer(a, a.tx, gyy + Math.max(0.2, d * 0.35), a.tz, d < 6 ? 3.5 : 7, 3, dt, 4); a.hz = 6; a.amp = 0.8; a.fold = 1;
          if (d < 1.2 || a.y <= gyy + 0.1) { a.st = S_GROUND; a.y = gyy; a.sp = 0; a.vy = 0; a.roll = 0; a.pitch = 0; a.aux = 0; a.t = rnd(0.3, 1); a.x = a.tx; a.z = a.tz; }
        } else if (a.st === S_SWOOP) { // climb, dive at the player's head, pass over, go back to the lawn
          a.t += dt;
          if (a.aux === 0) { steer(a, a.x + (a.x - st.px) * 0.2, a.ty, a.z + (a.z - st.pz) * 0.2, 8, 2, dt, 5); a.hz = 6; a.amp = 0.8; a.fold = 1; if (a.y > a.ty - 1.5 || a.t > 4) a.aux = 1; }
          else if (a.aux === 1) {
            steer(a, st.px, st.py + 1.9, st.pz, 13, 4, dt, 9); a.hz = 0; a.fold = 1; a.amp = 0;
            if (Math.hypot(a.x - st.px, a.z - st.pz) < 1.6) { a.aux = 2; a.t = 0; st.swoops++; sound('swoop', a.x, a.y, a.z, 1.4); }
            else if (a.t > 12) a.aux = 2;
          } else {
            const ax = a.x + Math.sin(a.yaw) * 30, az = a.z + Math.cos(a.yaw) * 30; steer(a, ax, gy(ax, az) + 6, az, 10, 1, dt, 4); a.hz = 6; a.amp = 0.8; a.fold = 1;
            if (a.t > 3.5) { a.st = S_LAND; a.tx = a.ax; a.tz = a.az; }
          }
        }
        break;
      }
      case G.lorikeet: {
        if (a.st === S_PERCH) {
          a.fold += (0 - a.fold) * Math.min(1, dt * 8); a.hz = 0; a.pitch += (-0.35 - a.pitch) * Math.min(1, dt * 6); a.roll += (0 - a.roll) * Math.min(1, dt * 6);
          a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(4, 11); if (dp < 80 && st.nf < 0.5) sound('screech', a.x, a.y, a.z); }
          if (g.m.every((b) => b.st === S_PERCH)) {
            g.t -= dt / g.m.length;
            if (g.t <= 0 && g.m[0] === a) { // fly to another tree
              if (treeNear(g.tx, g.tz, 40, 130, false)) { g.tx = _t.x; g.tz = _t.z; g.ty = gy(_t.x, _t.z) + 6.5; for (const b of g.m) { b.st = S_FLY; b.vy = 2; b.sp = 4; b.yaw = Math.atan2(g.tx - b.x, g.tz - b.z); b.t = 0; } sound('screech', a.x, a.y, a.z, 1); } else g.t = 3;
            }
          }
        } else {
          a.t += dt;
          const off = (a.idx % 2 ? 1 : -1) * 0.6, tx = g.tx + off, tz = g.tz - off, d = Math.hypot(tx - a.x, tz - a.z);
          steer(a, tx + Math.sin(a.t * 4 + a.ph) * 3, g.ty + Math.min(d * 0.15, 4), tz + Math.cos(a.t * 3 + a.ph) * 3 * Math.min(1, d / 15), 14, 4, dt, 5);
          a.hz = 14; a.amp = 0.8; a.fold = 1;
          if (d < 2.2 || a.t > 25) { a.st = S_PERCH; a.x = tx; a.z = tz; a.y = g.ty + rnd(-0.4, 0.2); a.sp = 0; a.vy = 0; g.t = rnd(3, 8); }
          a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(3, 8); if (dp < 80) sound('screech', a.x, a.y, a.z); }
        }
        break;
      }
      case G.possum: {
        a.fold = 0; a.hz = 0;
        if (a.st === S_PERCH) {
          a.t -= dt; a.bob = Math.sin(st.t * 1.5 + a.ph) * 0.01; a.yaw = Math.atan2(a.x - a.ax, a.z - a.az) + Math.PI + Math.sin(st.t * 0.3 + a.ph) * 0.4 * 0; a.pitch += (0 - a.pitch) * Math.min(1, dt * 5);
          a.callT -= dt; if (a.callT <= 0) { a.callT = rnd(20, 40); if (dp < 25) sound('hiss', a.x, a.y, a.z, 0.5); }
          if (a.t <= 0) { a.st = S_DESCEND; a.t = 0; }
        } else if (a.st === S_DESCEND) {
          const gg = gy(a.x, a.z); a.y -= 1.3 * dt; a.pitch += (1.35 - a.pitch) * Math.min(1, dt * 5); a.bob = 0;
          if (a.y <= gg + 0.02) { a.y = gg; a.st = S_RUN; a.t = rnd(2, 6); a.pitch = 0; if (treeNear(a.x, a.z, 6, 28, true)) { a.tx = _t.x; a.tz = _t.z; } else { a.tx = a.ax; a.tz = a.az; } }
        } else if (a.st === S_RUN) {
          const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
          a.yaw += clamp(angDiff(Math.atan2(dx, dz) - a.yaw), -5 * dt, 5 * dt);
          const sp = dp < 4 ? 3.6 : 2.0;
          a.x += Math.sin(a.yaw) * sp * dt; a.z += Math.cos(a.yaw) * sp * dt; a.y = gy(a.x, a.z); a.bob = Math.abs(Math.sin(st.t * 10 + a.ph)) * 0.04; a.pitch = Math.sin(st.t * 10 + a.ph) * 0.08;
          if (d < 0.8) { a.st = S_CLIMB; a.ax = a.tx; a.az = a.tz; }
        } else if (a.st === S_CLIMB) {
          a.y += 1.2 * dt; a.pitch += (-1.3 - a.pitch) * Math.min(1, dt * 5);
          if (a.y >= gy(a.x, a.z) + 2.4) { a.st = S_PERCH; a.t = rnd(4, 10); a.x = a.ax + 0.25; a.z = a.az; }
        }
        break;
      }
      case G.bat: {
        const d = Math.hypot(g.tx - a.x, g.tz - a.z);
        if (d < 30 || g.t <= 0) { if (g.on && g.m[0] === a) { if (maskNear(1 << 2, a.x, a.z, 80, 200)) { g.tx = _p.x; g.tz = _p.z; } else { g.tx = a.x + rnd(-150, 150); g.tz = a.z + rnd(-150, 150); } g.t = rnd(15, 30); } }
        boid(a, g, g.tx, g.tz);
        steer(a, _sep.x, g.ty + Math.sin(st.t * 0.5 + a.ph) * 3, _sep.z, 8, 1.1, dt, 2);
        a.hz = 3.4; a.amp = 0.85; a.fold = 1;
        if (st.nf < 0.12) { g.tx = a.x + 300; g.tz = a.z; } // dawn: off to roost
        break;
      }
      case G.butterfly: {
        a.fold = 1; a.hz = 12; a.amp = 1.05;
        a.t -= dt;
        if (a.t <= 0) { a.t = rnd(0.8, 2.6); a.tx = a.ax + rnd(-7, 7); a.tz = a.az + rnd(-7, 7); a.ty = rnd(0.5, 2.2); }
        const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
        a.yaw += clamp(angDiff(Math.atan2(dx, dz) - a.yaw) + Math.sin(st.t * 3 + a.ph) * 0.5, -5 * dt, 5 * dt);
        const sp = Math.min(1.4, d + 0.2); a.x += Math.sin(a.yaw) * sp * dt; a.z += Math.cos(a.yaw) * sp * dt;
        a.aux += (a.ty - a.aux) * dt; a.y = gy(a.x, a.z) + a.aux + Math.sin(st.t * 5 + a.ph) * 0.12;
        a.pitch = 0.2; a.roll = Math.sin(st.t * 4 + a.ph) * 0.3;
        break;
      }
    }
  }

  // ----------------------------------------------------------------------------------------------------------------
  // Matrices
  function put(a, dt) {
    const o = a.s, i = a.idx;
    if (!a.on) { if (a.dirty) { a.dirty = false; o.body.setMatrixAt(i, ZERO); if (o.wl) { o.wl.setMatrixAt(i, ZERO); o.wr.setMatrixAt(i, ZERO); } if (o.eyes) o.eyes.setMatrixAt(i, ZERO); } return; }
    _e.set(a.pitch, a.yaw, a.roll);
    _q.setFromEuler(_e);
    _v.set(a.x, a.y + a.bob, a.z); _s.set(a.sc, a.sc, a.sc);
    _root.compose(_v, _q, _s);
    o.body.setMatrixAt(i, _root);
    if (o.eyes) o.eyes.setMatrixAt(i, _root);
    if (o.wl) {
      a.ph += a.hz * TAU * dt;
      const sh = o.d.shoulder, f = a.fold, ang = f * ((a.hz > 0 ? a.amp * Math.sin(a.ph) : 0) + 0.1) + (1 - f) * -1.2, sx = 0.3 + 0.7 * f;
      _sw.set(sx, 1, 1);
      _qw.setFromAxisAngle(_Z, ang); _v.set(sh[0], sh[1], sh[2]);
      _w.compose(_v, _qw, _sw); _m.multiplyMatrices(_root, _w); o.wr.setMatrixAt(i, _m);
      _qw.setFromAxisAngle(_Z, -ang); _v.set(-sh[0], sh[1], sh[2]);
      _w.compose(_v, _qw, _sw); _m.multiplyMatrices(_root, _w); o.wl.setMatrixAt(i, _m);
    }
  }

  // ----------------------------------------------------------------------------------------------------------------
  let prevPx = NaN, prevPz = NaN;
  function update(dt) {
    dt = Math.min(dt, 0.1); if (!(dt > 0)) return;
    st.t += dt; st.swoopT -= dt;
    const cam = cameraSystem.currentPos, ent = cm.getActiveEntity(), pp = ent.position;
    st.camX = cam.x; st.camZ = cam.z; st.px = pp.x; st.pz = pp.z; st.py = pp.y; st.onFoot = cm.activeMode === 'person';
    if (Number.isFinite(prevPx)) { const d = Math.hypot(pp.x - prevPx, pp.z - prevPz); st.pspeed += ((d > 8 ? 0 : d / dt) - st.pspeed) * Math.min(1, dt * 8); }
    prevPx = pp.x; prevPz = pp.z;
    st.running = st.onFoot ? st.pspeed > CONFIG.runSpeed : st.pspeed > 2;
    st.nf = lightingSystem?.uNightFactor?.value ?? 0;

    // release: out of range, or the wrong time of day
    counts.fill(0);
    for (const o of sp) for (const a of o.pool) {
      if (!a.on) continue;
      if (camDist(a.x, a.z) > CONFIG.range + 20) { release(a); continue; }
      const k = o.k;
      if ((k === G.possum && st.nf < 0.4) || ((k === G.magpie || k === G.lapwing || k === G.lorikeet) && st.nf > 0.7) || (k === G.butterfly && st.nf > 0.4) || (k === G.bat && st.nf < 0.1 && camDist(a.x, a.z) > 120)) release(a);
    }
    // groups: means and mean headings, timers
    for (const g of GROUPS) {
      if (!g.on) continue;
      let n = 0, mx = 0, mz = 0, hx = 0, hz = 0;
      for (const a of g.m) { if (!a.on) continue; n++; mx += a.x; mz += a.z; hx += Math.sin(a.yaw); hz += Math.cos(a.yaw); }
      if (!n) { g.on = false; continue; }
      g.mx = mx / n; g.mz = mz / n; const hl = Math.hypot(hx, hz) || 1; g.hx = hx / hl; g.hz = hz / hl;
      g.t -= dt;
      if (g.s.k === G.gull && g.mode !== 1) { g.th += g.w * dt; if (g.t <= 0) { if (maskNear(WATER, g.mx, g.mz, 40, 160)) { g.cx = _p.x; g.cz = _p.z; } g.t = rnd(20, 40); } }
    }
    // spawn
    st.spawnT -= dt;
    if (st.spawnT <= 0) {
      st.spawnT = st.firstFrames < 60 ? 0.02 : 0.25; st.firstFrames++;
      let best = -1, bestScore = 0;
      for (let k = 0; k < NSP; k++) {
        const o = sp[k], score = (o.cap - o.n) / o.cap * (0.3 + Math.random()) * (o.n < 2 ? 1.6 : 1);
        if (o.cap - o.n > 0 && score > bestScore) { bestScore = score; best = k; }
      }
      if (best >= 0) { for (let tries = 0; tries < 3; tries++) { if (spawners[best](sp[best])) break; best = (best + 1 + rint(0, NSP - 2)) % NSP; } }
      if (st.firstFrames < 60) { const k2 = rint(0, NSP - 1); if (sp[k2].n < sp[k2].cap) spawners[k2](sp[k2]); }
    }
    // think and draw
    for (const o of sp) {
      for (const a of o.pool) {
        if (a.on) {
          think(a, dt, a.g);
          if (a.on) counts[o.k]++;
        }
        put(a, dt);
      }
      o.body.instanceMatrix.needsUpdate = true;
      const out = counts[o.k] > 0; // a species with none about is not drawn at all (its instances are all zero-sized)
      o.body.visible = out;
      if (o.wl) { o.wl.instanceMatrix.needsUpdate = true; o.wr.instanceMatrix.needsUpdate = true; o.wl.visible = o.wr.visible = out; }
      if (o.eyes) { o.eyes.instanceMatrix.needsUpdate = true; o.eyes.visible = out && st.nf > 0.3; }
    }
  }

  // ----------------------------------------------------------------------------------------------------------------
  function debug() {
    const by = {};
    for (const o of sp) {
      const states = {};
      for (const a of o.pool) if (a.on) states[STATE_NAMES[a.st]] = (states[STATE_NAMES[a.st]] || 0) + 1;
      by[o.d.id] = { n: o.n, cap: o.cap, states };
    }
    return { total: sp.reduce((s, o) => s + o.n, 0), cap: sp.reduce((s, o) => s + o.cap, 0), by, night: st.nf, bursts: st.bursts, swoops: st.swoops, spring, calls: st.calls, callKinds: st.callKinds,
      pspeed: st.pspeed, running: st.running, plazas: PLAZAS.map((p) => ({ name: p.name, x: p.x, z: p.z })), maskCells: mask.reduce((s, v) => s + (v ? 1 : 0), 0), trees: treeXZ ? treeXZ.length / 2 : 0, swanX, bourkeZ };
  }
  const animals = (id) => sp[G[id]].pool.filter((a) => a.on).map((a) => ({ x: a.x, y: a.y, z: a.z, st: STATE_NAMES[a.st], yaw: a.yaw }));
  const focus = (id) => { const l = animals(id); return l.length ? l[0] : null; };
  const forceSwoop = () => { st.swoopT = 0; for (const a of sp[G.magpie].pool) if (a.on && a.st === S_GROUND) { a.st = S_SWOOP; a.aux = 0; a.t = 0; a.sp = 4; a.vy = 4; a.ty = gy(a.x, a.z) + 10; st.swoopT = CONFIG.swoopCooldown; return true; } return false; };
  const clear = () => { for (const o of sp) for (const a of o.pool) release(a); };
  return { update, debug, animals, focus, forceSwoop, clear, ready: treesReady, group: root, species: SPECIES.map((d) => d.id) };
}

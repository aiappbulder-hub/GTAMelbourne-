import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { IS_MELBOURNE } from './city.js';
import { blockAt, BLOCKS } from './city-config.js';
import { pavedPlazaRects } from './city-grid.js';
import { GEO } from './geodata.js';
import { terrainHeight } from './terrain.js';
import { onRiverPath } from './river-path-line.js';
import { inYard } from './rail-yard-area.js';
import { freewayClearance } from './freeway-footprint.js';
import { Q, QUALITY } from './quality.js';

// Everyday Melbourne street furniture, modelled here in code (no third-party models). Every piece is one merged,
// vertex-coloured geometry drawn instanced, one InstancedMesh per kind per 300 m cell (frustum culled, and cells
// beyond the tier's draw distance are hidden, update()).
//   - tram stops: on the real routes (js/trams.js halts its trams every 300 m along each line, so these coincide with
//     where the trams stop): a safety-zone platform with a glass shelter and a yellow/green PTV-style sign pole in the
//     CBD, a plain stop pole on the footpath elsewhere
//   - bus shelters on long footpath edges outside the CBD
//   - CBD footpaths: timber-slat benches, green/silver bins with yellow-lidded recycling bins beside many, curved steel
//     bike hoops, drinking fountains, parking ticket machines at the kerb and a few bike share docks
//   - suburban footpaths: red-lid wheelie bins out the front of some houses
//   ?nofurniture  skips all of it (before/after comparisons). Low places roughly 40% of the amount and draws nearer.
const CELL = 300;
const SW_TOP = 0.22; // the footpath slab's top (js/city-grid.js)
export const FURNITURE_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('nofurniture');
const AMOUNT = QUALITY === 'low' ? 0.4 : QUALITY === 'medium' ? 0.75 : 1;
const DRAW_DIST = { low: 380, medium: 650, high: 1000 }[QUALITY];
const CBD_R = 1500; // from (0, 150), as js/street-details.js

// ---- geometry kit: boxes and cylinders with a vertex colour, merged per piece ----
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (w, h, d, x, y, z, hex, ry = 0, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  return paint(g.translate(x, y, z), hex);
};
const cyl = (r, h, x, y, z, hex, seg = 8) => paint(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y + h / 2, z), hex);
// a bar from a to b (cheap hoop segments)
function bar(a, b, t, hex) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const g = new THREE.CylinderGeometry(t, t, L, 5);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  const m = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return paint(g.translate(m.x, m.y, m.z), hex);
}
const merge = (parts) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);

const STEEL = 0x9aa0a6, DARK = 0x2b2f33, TIMBER = 0xa8743c, GREEN = 0x1f5c3a, YELLOW = 0xf2c200, PTV_GREEN = 0x00843d;

// Pieces (+Z = towards the street, origin on the ground)
function makeBench() {
  const p = [];
  for (let i = 0; i < 5; i++) p.push(box(1.8, 0.04, 0.07, 0, 0.44, -0.2 + i * 0.1, TIMBER)); // seat slats
  for (let i = 0; i < 3; i++) p.push(box(1.8, 0.04, 0.07, 0, 0.62 + i * 0.1, -0.27, TIMBER, 0, -0.15)); // back slats
  for (const x of [-0.8, 0.8]) {
    p.push(box(0.06, 0.44, 0.5, x, 0.22, 0, STEEL));
    p.push(box(0.06, 0.5, 0.06, x, 0.7, -0.28, STEEL, 0, -0.15));
  }
  return merge(p);
}
function makeBin() { // the green and silver CBD bin
  return merge([
    cyl(0.25, 0.8, 0, 0.0, 0, GREEN, 10), cyl(0.27, 0.08, 0, 0.8, 0, STEEL, 10), cyl(0.2, 0.06, 0, 0.88, 0, DARK, 10),
    box(0.22, 0.12, 0.02, 0, 0.55, 0.255, DARK)
  ]);
}
function makeHoop() { // Melbourne's curved steel hoop: a tall inverted U, two sunk legs
  const p = [], R = 0.4, N = 8;
  const pt = (k) => { const a = (k / N) * Math.PI; return new THREE.Vector3(Math.cos(a) * R, 0.45 + Math.sin(a) * 0.4, 0); };
  p.push(bar(new THREE.Vector3(R, 0, 0), pt(0), 0.025, STEEL), bar(new THREE.Vector3(-R, 0, 0), pt(N), 0.025, STEEL));
  for (let k = 0; k < N; k++) p.push(bar(pt(k), pt(k + 1), 0.025, STEEL));
  return merge(p);
}
function makeFountain() {
  return merge([
    box(0.3, 0.9, 0.3, 0, 0.45, 0, STEEL), box(0.5, 0.06, 0.4, 0, 0.93, 0.05, 0xc9ced3),
    box(0.1, 0.12, 0.1, 0, 1.02, -0.08, DARK), box(0.34, 0.1, 0.34, 0, 0.05, 0, DARK)
  ]);
}
function makeWheelie() {
  return merge([
    box(0.5, 0.78, 0.55, 0, 0.45, 0, 0x2e3b34), box(0.54, 0.06, 0.6, 0, 0.88, 0.0, 0xc4161c), box(0.5, 0.05, 0.08, 0, 0.92, 0.3, 0xc4161c),
    box(0.06, 0.14, 0.14, 0.27, 0.07, -0.2, DARK), box(0.06, 0.14, 0.14, -0.27, 0.07, -0.2, DARK)
  ]);
}
// Sign pole with a yellow/green PTV-style head (the stop number panel is a dark block with white pips: texture-free)
function signParts(tall) {
  const h = tall ? 3.2 : 2.9;
  return [
    cyl(0.04, h, 0, 0, 0, STEEL, 6), box(0.5, 0.62, 0.04, 0, h - 0.3, 0.05, YELLOW), box(0.5, 0.18, 0.045, 0, h - 0.5, 0.05, PTV_GREEN),
    box(0.26, 0.2, 0.05, 0, h - 0.2, 0.06, PTV_GREEN), box(0.16, 0.12, 0.055, 0, h - 0.2, 0.065, 0xffffff),
    box(0.07, 0.08, 0.058, -0.03, h - 0.2, 0.068, DARK), box(0.05, 0.08, 0.058, 0.04, h - 0.2, 0.068, DARK)
  ];
}
function makeStopPole() { return merge(signParts(false)); }
// Local frame for tram pieces: +X = across the road to the platform side, +Z = along the track
function makePlatform() {
  return merge([
    box(1.5, 0.2, 13, 0, 0.1, 0, 0xa7a49d),
    box(0.4, 0.205, 13, -0.55, 0.1, 0, YELLOW), // the tactile edge along the track side
    box(0.12, 0.3, 0.12, -0.7, 0.15, 6.6, 0xffffff), box(0.12, 0.3, 0.12, -0.7, 0.15, -6.6, 0xffffff)
  ]);
}
function makeShelter() {
  const p = [], x0 = 0.35; // on the back (footpath) half of the platform; origin on the platform top
  for (const z of [-2.6, 2.6]) for (const dx of [-0.4, 0.4]) p.push(box(0.07, 2.5, 0.07, x0 + dx, 1.25, z, DARK));
  p.push(box(1.3, 0.1, 5.5, x0, 2.55, 0, 0x2f3d38), box(1.4, 0.05, 5.7, x0, 2.62, 0, GREEN));
  p.push(box(0.04, 2.1, 5.2, x0 + 0.42, 1.15, 0, 0x9fc8c4)); // back glass panel
  for (const z of [-2.6, 2.6]) p.push(box(0.8, 2.1, 0.03, x0, 1.15, z, 0xa9d3cf)); // end glass
  p.push(box(0.04, 1.5, 0.05, x0 + 0.42, 1.1, 0, DARK)); // mullion
  p.push(box(0.4, 0.05, 2.2, x0 + 0.1, 0.55, 0.5, STEEL), box(0.05, 0.35, 0.05, x0 + 0.1, 0.38, 0.5, STEEL)); // leaning rail
  p.push(...signParts(true).map((g) => g.translate(-0.55, 0, 3.6)));
  return merge(p);
}
function makeBusShelter() { // local +Z = the street
  const p = [];
  for (const x of [-1.5, 1.5]) p.push(box(0.07, 2.4, 0.07, x, 1.2, -0.5, DARK));
  p.push(box(3.4, 0.08, 1.7, 0, 2.45, -0.05, 0x3a4a52), box(3.5, 0.05, 1.8, 0, 2.52, -0.05, 0x7a8a92));
  p.push(box(3.0, 1.6, 0.04, 0, 1.35, -0.55, 0x9fc8c4), box(0.04, 1.6, 1.0, -1.5, 1.35, -0.05, 0x9fc8c4)); // glass back and one side
  p.push(box(2.0, 0.05, 0.4, 0, 0.5, -0.3, TIMBER), box(0.05, 0.5, 0.35, -0.8, 0.25, -0.3, STEEL), box(0.05, 0.5, 0.35, 0.8, 0.25, -0.3, STEEL));
  p.push(...signParts(false).map((g) => g.translate(2.1, 0, 0.3)));
  return merge(p);
}
function makeRecycle() { // the yellow-lidded recycling bin that stands beside the green one
  return merge([
    cyl(0.25, 0.8, 0, 0.0, 0, 0x3c4246, 10), cyl(0.27, 0.08, 0, 0.8, 0, 0xf2c200, 10), cyl(0.2, 0.06, 0, 0.88, 0, DARK, 10),
    box(0.3, 0.16, 0.02, 0, 0.55, 0.255, 0xf2c200), box(0.18, 0.03, 0.025, 0, 0.55, 0.26, DARK)
  ]);
}
function makeMeter() { // a parking ticket machine: charcoal pillar, blue "P" panel on top, screen and keypad (+Z = footpath)
  return merge([
    box(0.42, 0.08, 0.34, 0, 0.04, 0, DARK), box(0.36, 1.32, 0.28, 0, 0.74, 0, 0x3a3f44),
    box(0.37, 0.26, 0.29, 0, 1.53, 0, 0x1d56a8), box(0.14, 0.17, 0.3, 0, 1.53, 0, 0xffffff), box(0.07, 0.09, 0.305, 0.015, 1.55, 0, 0x1d56a8),
    box(0.2, 0.13, 0.02, 0, 1.18, 0.145, 0x86b6c8), box(0.18, 0.14, 0.02, 0, 0.98, 0.145, 0x7d838a), box(0.08, 0.04, 0.02, 0, 0.84, 0.145, 0x111111)
  ]);
}
// A bike share dock: a 6 m base rail of docking posts with a kiosk at one end and four blue bikes in the docks
// (+Z = the street: the bikes stand nose-in to the posts, across the footpath edge)
function makeBikeDock() {
  const p = [box(6, 0.06, 0.32, 0, 0.03, 0, 0x6b7076)];
  p.push(box(0.5, 1.9, 0.3, -3.35, 0.95, 0, 0x2a2e33), box(0.46, 0.7, 0.31, -3.35, 1.45, 0, 0x1f6fd1), box(0.3, 0.2, 0.315, -3.35, 1.0, 0, 0x9cc4d8));
  const BLUE = 0x1f6fd1;
  for (let i = 0; i < 6; i++) {
    const x = -2.5 + i * 1.0;
    p.push(box(0.12, 0.72, 0.16, x, 0.39, 0, 0x8c9298), box(0.14, 0.1, 0.18, x, 0.72, 0.02, DARK));
    if (i === 2 || i === 5) continue; // two empty docks
    const wheel = (z) => paint(new THREE.TorusGeometry(0.31, 0.022, 3, 12).rotateY(Math.PI / 2).translate(x, 0.34, z), 0x2a2a2a);
    const fz = 0.55, rz = 1.6; // front wheel near the dock
    p.push(wheel(fz), wheel(rz));
    const V = (y, z) => new THREE.Vector3(x, y, z);
    const head = V(0.95, fz + 0.18), bb = V(0.36, 1.1), seat = V(0.92, 1.3), axle = V(0.34, rz);
    p.push(bar(V(0.34, fz), head, 0.02, BLUE), bar(head, bb, 0.03, BLUE), bar(head, seat, 0.022, BLUE)); // fork, down tube, top tube
    p.push(bar(bb, seat, 0.025, BLUE), bar(bb, axle, 0.018, BLUE), bar(seat, axle, 0.018, BLUE)); // seat tube, stays
    p.push(box(0.12, 0.05, 0.24, x, 1.0, 1.32, DARK), bar(seat, V(1.0, 1.32), 0.015, STEEL), box(0.55, 0.03, 0.03, x, 1.05, fz + 0.16, DARK)); // saddle, post, bars
    p.push(box(0.32, 0.18, 0.24, x, 0.82, fz + 0.02, BLUE)); // the front basket
  }
  return merge(p);
}
const KINDS = { recycle: makeRecycle, meter: makeMeter, bikeDock: makeBikeDock, bench: makeBench, bin: makeBin, hoop: makeHoop, fountain: makeFountain, wheelie: makeWheelie, stopPole: makeStopPole, platform: makePlatform, shelter: makeShelter, busShelter: makeBusShelter };

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const plazas = pavedPlazaRects || [];
const inPlaza = (x, z, m = 1) => plazas.some((r) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m);
// on a real footpath (not park, median or plaza) with `pad` metres of footpath all round
export function onFootpath(x, z, pad = 0.6) {
  const b = blockAt(x, z);
  if (!b || b.median || b.park > 0.6 || inPlaza(x, z, 1)) return false;
  if (inYard(x, z)) return false; // (nor in the rail yards)
  if (onRiverPath(x, z, pad + 2.5)) return false; // (nothing stands on the Yarra's bike path: room for a coffee cart's own size)
  for (const [dx, dz] of [[pad, 0], [-pad, 0], [0, pad], [0, -pad]]) { const q = blockAt(x + dx, z + dz); if (!q || q.median) return false; }
  return freewayClearance(x, z, 4) >= 10;
}

/** Build all the furniture into one group on `scene`. Returns { group, counts, update(cameraPosition, dt) } (null when off). */
export function buildStreetFurniture(scene) {
  if (!FURNITURE_ON || !IS_MELBOURNE) return null;
  const list = {};
  for (const k of Object.keys(KINDS)) list[k] = [];
  const add = (kind, x, z, yaw, y = null) => list[kind].push([x, (y ?? terrainHeight(x, z) + SW_TOP), z, yaw]);
  const taken = []; // placed spots: keep pieces apart
  const free = (x, z, r) => { for (const t of taken) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < r * r) return false; taken.push([x, z]); return true; };
  const keep = (h, p) => h < p * AMOUNT;

  const NO_TRAM_STOPS = !new URLSearchParams(location.search).has('tramstops');
  // ---- tram stops, where js/trams.js halts its trams: every 300 m along each line ----
  const stopSpots = [];
  const tramStops = { shelter: 0, pole: 0 };
  for (const route of GEO.trams || []) {
    const P = [];
    for (let i = 0; i < route.pts.length; i += 2) P.push([route.pts[i], route.pts[i + 1]]);
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const total = cum[cum.length - 1];
    if (total <= 400) continue; // trams.js ignores short lines
    const at = (s) => {
      s = Math.max(0, Math.min(total, s));
      let k = 1;
      while (k < cum.length - 1 && cum[k] < s) k++;
      const t = (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
      return [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * t, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * t];
    };
    for (let s = 300; s < total - 20; s += 300) {
      const [cx, cz] = at(s + 0.5), [ax, az] = at(s + 6), [bx, bz] = at(s - 6);
      let tx = ax - bx, tz = az - bz;
      const tl = Math.hypot(tx, tz);
      if (tl < 1) continue;
      tx /= tl; tz /= tl;
      if (stopSpots.some((q) => (q[0] - cx) ** 2 + (q[1] - cz) ** 2 < 45 * 45)) continue; // routes share streets
      if (freewayClearance(cx, cz, 4) < 10) continue;
      // which side has the footpath: the nearer one within 9 m of the track
      let side = 0, reach = 0;
      for (const sg of [1, -1]) {
        for (let d = 2.6; d < 9; d += 0.6) {
          const b = blockAt(cx - tz * sg * d, cz + tx * sg * d);
          if (b && !b.median && !(b.park > 0.6)) { if (!side || d < reach) { side = sg; reach = d; } break; }
        }
      }
      if (!side) continue;
      const nx = -tz * side, nz = tx * side; // across the road to the footpath
      stopSpots.push([cx, cz, Math.atan2(tx, tz), side]);
      const cbd = Math.hypot(cx, cz - 150) < CBD_R * 1.1;
      const yaw = Math.atan2(-nz, nx); // local +X -> (nx, nz)
      if (NO_TRAM_STOPS) continue; // (owner: no tram stop furniture; the trams still halt here)
      if (cbd) {
        const px = cx + nx * 2.65, pz = cz + nz * 2.65, h = terrainHeight(px, pz);
        add('platform', px, pz, yaw, h);
        add('shelter', px, pz, yaw, h + 0.2);
        tramStops.shelter++;
        taken.push([px, pz]);
      } else {
        const d = reach + 1.0, px = cx + nx * d, pz = cz + nz * d; // a stop pole a metre in from the kerb
        if (onFootpath(px, pz, 0.4)) { add('stopPole', px, pz, yaw - Math.PI / 2); tramStops.pole++; taken.push([px, pz]); }
      }
    }
  }

  // ---- footpath edges (as js/cafe-props.js / js/street-details.js) ----
  let nBench = 0, nBin = 0, nHoop = 0, nFount = 0, nWheel = 0, nBus = 0, nRecycle = 0, nMeter = 0, nDock = 0;
  const docks = [];
  // a green litter bin, and (often) the yellow-lidded recycling bin beside it
  const addBin = (x, z, yaw, ux, uz, h) => {
    add('bin', x, z, yaw); nBin++;
    if (h > 0.4) { const rx = x - ux * 0.62, rz = z - uz * 0.62; if (onFootpath(rx, rz, 0.4) && free(rx, rz, 0.5)) { add('recycle', rx, rz, yaw); nRecycle++; } }
  };
  for (const b of BLOCKS || []) {
    if (!b || !b.poly || b.poly.length < 3 || b.median || b.park > 0.6) continue;
    const poly = b.poly;
    for (let i = 0; i < poly.length; i++) {
      const p0 = poly[i], p1 = poly[(i + 1) % poly.length];
      const dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
      if (len < 24) continue;
      const ux = dx / len, uz = dz / len, mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
      let inx = -uz, inz = ux;
      if (blockAt(mx + inx * 1.6, mz + inz * 1.6) !== b) { inx = uz; inz = -ux; }
      if (blockAt(mx + inx * 1.6, mz + inz * 1.6) !== b) continue;
      if (blockAt(mx - inx * 2.5, mz - inz * 2.5)) continue; // must front an open roadway
      const yaw = Math.atan2(-inx, -inz); // +Z faces the street
      const dC = Math.hypot(mx, mz - 150);
      const at = (f, off) => [p0.x + dx * f + inx * off, p0.z + dz * f + inz * off];
      const h = (s) => hash(mx, mz, s);
      if (dC < CBD_R) {
        if (len >= 30) {
          if (keep(h(1), 0.35)) {
            const [x, z] = at(0.5 - 0.15 * h(2), 2.3);
            if (onFootpath(x, z, 0.9) && free(x, z, 3)) {
              add('bench', x, z, yaw); nBench++;
              if (keep(h(3), 0.7)) { const bx = x + ux * 1.6, bz = z + uz * 1.6; if (onFootpath(bx, bz, 0.5) && free(bx, bz, 1)) addBin(bx, bz, yaw, ux, uz, h(14)); }
            }
          }
          if (keep(h(4), 0.25)) {
            const [x, z] = at(0.25 + 0.1 * h(5), 1.9);
            if (onFootpath(x, z, 0.7) && free(x, z, 4)) {
              for (let k = 0; k < 3; k++) { const hx = x + ux * k * 0.9, hz = z + uz * k * 0.9; if (onFootpath(hx, hz, 0.5)) { add('hoop', hx, hz, yaw + Math.PI / 2); nHoop++; } }
            }
          }
          if (keep(h(6), 0.06)) { const [x, z] = at(0.7, 2.0); if (onFootpath(x, z, 0.8) && free(x, z, 6)) { add('fountain', x, z, yaw); nFount++; } }
        }
        if (len >= 50 && keep(h(7), 0.3)) { const [x, z] = at(0.82, 2.0); if (onFootpath(x, z, 0.8) && free(x, z, 3)) addBin(x, z, yaw, ux, uz, h(15)); }
        // parking ticket machines at the kerb, screen to the footpath (one or two along a block)
        if (len >= 40) {
          for (const [f, k] of [[0.36, 16], [0.64, 17]]) {
            if (!keep(h(k), 0.32)) continue;
            const [x, z] = at(f, 0.65);
            if (onFootpath(x, z, 0.35) && free(x, z, 2.5)) { add('meter', x, z, yaw + Math.PI); nMeter++; }
          }
        }
        // a bike share dock along the back of a wide footpath
        if (len >= 70 && keep(h(18), 0.12)) {
          const [x, z] = at(0.55, 3.3);
          const ok = [-3.6, -1.5, 0, 1.5, 3.1].every((d) => onFootpath(x + ux * d, z + uz * d, 0.3) && onFootpath(x + ux * d - inx * 1.9, z + uz * d - inz * 1.9, 0.3));
          const pts = [-3.4, -1.7, 0, 1.7, 3.2].flatMap((d) => [[x + ux * d, z + uz * d], [x + ux * d - inx * 1.6, z + uz * d - inz * 1.6]]);
          const clear = pts.every(([px, pz]) => !taken.some((t) => (t[0] - px) ** 2 + (t[1] - pz) ** 2 < 1.6 * 1.6));
          if (ok && clear && !docks.some((d) => (d[0] - x) ** 2 + (d[1] - z) ** 2 < 160 * 160)) { add('bikeDock', x, z, yaw); nDock++; docks.push([x, z]); taken.push(...pts); }
        }
      } else if (dC > CBD_R * 1.3) {
        if (len >= 20 && keep(h(8), 0.4)) {
          const [x, z] = at(0.2 + 0.6 * h(9), 1.9);
          if (onFootpath(x, z, 0.5) && free(x, z, 3)) {
            add('wheelie', x, z, yaw + (h(10) - 0.5) * 0.4); nWheel++;
            if (h(11) > 0.5) { const wx = x + ux * 0.7, wz = z + uz * 0.7; if (onFootpath(wx, wz, 0.4)) { add('wheelie', wx, wz, yaw); nWheel++; } }
          }
        }
        if (len >= 70 && keep(h(12), 0.05)) { const [x, z] = at(0.5, 2.6); if (onFootpath(x, z, 1.2) && free(x, z, 25)) { add('busShelter', x, z, yaw); nBus++; } }
      }
    }
  }

  // ---- group the placements into 300 m cells, one instanced mesh per kind per cell ----
  const group = new THREE.Group();
  group.name = 'StreetFurniture';
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const meshes = [];
  let triangles = 0;
  for (const [kind, items] of Object.entries(list)) {
    if (!items.length) continue;
    const geo = KINDS[kind]();
    const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    const cells = new Map();
    for (const it of items) { const key = Math.floor(it[0] / CELL) + ',' + Math.floor(it[2] / CELL); (cells.get(key) || cells.set(key, []).get(key)).push(it); }
    for (const arr of cells.values()) {
      const im = new THREE.InstancedMesh(geo, mat, arr.length);
      arr.forEach((it, i) => im.setMatrixAt(i, m4.compose(pv.set(it[0], it[1], it[2]), q.setFromAxisAngle(up, it[3]), sv)));
      im.name = 'Furniture_' + kind;
      im.castShadow = kind === 'shelter' || kind === 'busShelter' || kind === 'bikeDock';
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
      meshes.push(im);
      triangles += tris * arr.length;
    }
  }
  scene.add(group);
  const counts = { tramShelters: tramStops.shelter, tramPoles: tramStops.pole, bench: nBench, bin: nBin, hoop: nHoop, fountain: nFount, wheelie: nWheel, busShelter: nBus, recycle: nRecycle, meter: nMeter, bikeDock: nDock, instances: Object.values(list).reduce((s, a) => s + a.length, 0), cells: meshes.length, triangles };
  console.info('[street-furniture]', JSON.stringify(counts));
  group.userData.counts = counts;
  group.userData.taken = taken; // [x, z] spots the pieces occupy (js/city-clutter.js keeps clear of them)
  group.userData.stops = stopSpots; // [x, z, track heading, side] (for tests and screenshots)

  let tick = 0;
  // hide cells beyond the draw distance (four times a second is plenty)
  function update(cam, dt = 1 / 60) {
    tick -= dt;
    if (tick > 0) return;
    tick = 0.25;
    const r = Math.min(DRAW_DIST, Number.isFinite(Q.viewDist) ? Q.viewDist : DRAW_DIST);
    for (const m of meshes) {
      const s = m.boundingSphere, dx = s.center.x - cam.x, dz = s.center.z - cam.z, lim = r + s.radius;
      m.visible = dx * dx + dz * dz < lim * lim;
    }
  }
  return { group, counts, update };
}

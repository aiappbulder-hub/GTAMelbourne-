import { fineWire } from './tram-wires.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './geodata.js';
import { terrainHeight } from './terrain.js';
import { QUALITY } from './quality.js';
import { districtAt, blockAt } from './city-config.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { polygonContains } from './building-collision.js';
import { STREET_POLE_CELLS } from './street-details.js';

// Melbourne's suburban power poles and overhead wires, built procedurally (no third-party models).
//   - Four pole variants (timber with an arm and LV spreader, concrete with two arms, with a fuse box,
//     with a pole-top transformer can), each ONE merged vertex-coloured geometry, drawn instanced (<= 4 draws per cell).
//   - Poles stand 1.4 m outside the kerb on one side of each residential street (OSM centrelines, GEO.roads, width
//     6.5 - 12.4 m, not highways) every 35-45 m, outside the Hoddle Grid (the CBD's power is underground). They skip
//     junctions (roadGraph nodes), tram routes (which have their own overhead poles) and buildings.
//   - Wires: 3 (Low) or 4 conductors per span as catenary curves, ONE LineSegments per cell; Medium and High add
//     service drops from some poles to the nearest house wall.
//   - Cells are 300 m; only those within a quality-dependent radius of the camera are built (one per frame) and drawn.
//   ?nopower  skips everything (before/after comparisons)
export const POWER_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('nopower');

const CELL = 300;
const RADIUS = { low: 330, medium: 520, high: 750 }[QUALITY] || 330;
const DISPOSE = 1600;
const WIRE_SEGS = QUALITY === 'low' ? 6 : 10;
const DROPS = QUALITY !== 'low';
const HODDLE = { x0: -1290, x1: 810, z0: -810, z1: 360 }; // grid.extent (melbourne-geodata) plus ~120 m
const KERB_GAP = 1.4;
const MAX_SPAN = 62;
const G = 24; // spatial hash size for nodes / trams / buildings

const hash = (a, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------------------------------------------------
// Pole geometry (local frame: +x points to the road, +y up, z along the road)
// ---------------------------------------------------------------------------------------------------------------------
const H = 10.4;
const TIMBER = [0.36, 0.28, 0.2], CONCRETE = [0.6, 0.6, 0.58], ARM = [0.3, 0.23, 0.17], INSUL = [0.62, 0.66, 0.6], CAN = [0.42, 0.45, 0.42], STEEL = [0.45, 0.45, 0.47];
function tint(geo, x, y, z, col, rz = 0) {
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(1, 1, 1)));
  const n = geo.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  geo.deleteAttribute('uv');
  return geo;
}
const box = (w, h, d, x, y, z, col, rz) => tint(new THREE.BoxGeometry(w, h, d), x, y, z, col, rz);
const cyl = (r0, r1, h, seg, x, y, z, col) => tint(new THREE.CylinderGeometry(r1, r0, h, seg), x, y, z, col);

function makePole(variant) {
  const parts = [];
  const concrete = variant === 1;
  parts.push(cyl(concrete ? 0.2 : 0.19, concrete ? 0.12 : 0.1, H, concrete ? 8 : 7, 0, H / 2, 0, concrete ? CONCRETE : TIMBER));
  parts.push(box(2.0, 0.12, 0.1, 0, H - 0.5, 0, ARM)); // HV cross-arm (runs across the street)
  for (const x of [-0.85, 0.85]) parts.push(cyl(0.05, 0.035, 0.28, 5, x, H - 0.3, 0, INSUL));
  parts.push(cyl(0.05, 0.035, 0.3, 5, 0, H + 0.1, 0, INSUL)); // top-pin insulator
  const attach = { hv: [[-0.85, H - 0.08, 0], [0, H + 0.28, 0], [0.85, H - 0.08, 0]], lv: [0.55, 8.1, 0] };
  if (variant === 1) { // a second, lower arm
    parts.push(box(1.6, 0.12, 0.1, 0, 8.7, 0, ARM));
    for (const x of [-0.65, 0.65]) parts.push(cyl(0.05, 0.035, 0.28, 5, x, 8.9, 0, INSUL));
    attach.lv = [0.65, 9.05, 0];
  } else {
    parts.push(box(0.9, 0.07, 0.1, 0.55, 8.0, 0, ARM)); // LV spreader
  }
  if (variant === 2) { // a stay-wire bracket and a fuse box (no street-light arm: the streets have their own lights, js/street-details.js)
    parts.push(box(0.5, 0.08, 0.08, -0.3, 7.2, 0, STEEL));
    parts.push(box(0.22, 0.4, 0.18, 0.2, 3.2, 0, STEEL));
  }
  if (variant === 3) { // pole-top transformer can, away from the road
    parts.push(cyl(0.34, 0.34, 1.0, 8, -0.5, 8.9, 0, CAN));
    parts.push(cyl(0.2, 0.05, 0.12, 6, -0.5, 9.46, 0, STEEL));
  }
  return { geo: mergeGeometries(parts, false), attach };
}
let VARIANTS = null;

// ---------------------------------------------------------------------------------------------------------------------
// Data: suburban road polylines, junctions, tram routes, buildings
// ---------------------------------------------------------------------------------------------------------------------
const cellOf = (v) => Math.floor(v / CELL);
const key = (i, j) => i + ',' + j;
let roadCells = null, nodeGrid = null, tramGrid = null, bldGrid = null;

function addTo(grid, k, v) { (grid.get(k) || grid.set(k, []).get(k)).push(v); }
const inHoddle = (x, z) => x > HODDLE.x0 && x < HODDLE.x1 && z > HODDLE.z0 && z < HODDLE.z1;
// Underground-power districts, then parks and water (rings with a bounding box each)
const NO_POWER = new Set(['cbd', 'docklands', 'southbank', 'south_wharf', 'fishermans_bend', 'st_kilda_road', 'coode_island', 'west_melbourne']);
let areas = null;
function ringIn(r, x, z) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < r[j] + (r[i] - r[j]) * (z - r[j + 1]) / (r[i + 1] - r[j + 1])) inside = !inside;
  return inside;
}
function inArea(x, z) {
  if (!areas) {
    areas = [];
    for (const a of [...(GEO.parks || []), ...(GEO.water || [])]) for (const r of a.rings || []) {
      if (!r || r.length < 6 || typeof r[0] !== 'number') continue;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
      areas.push({ r, x0, x1, z0, z1 });
    }
  }
  for (const a of areas) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && ringIn(a.r, x, z)) return true;
  return false;
}
function crossesBuilding(a, b) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 4);
  for (let s = 1; s < n; s++) if (inBuilding(a[0] + (b[0] - a[0]) * s / n, a[2] + (b[2] - a[2]) * s / n, 0)) return true;
  return false;
}

function prepare() {
  roadCells = new Map();
  GEO.roads.forEach((r, id) => {
    const [name, w, , , hw, pts] = r;
    if (hw || !name || w < 6.5 || w > 12.4 || pts.length < 4) return;
    const road = { pts, w, id };
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]); }
    for (let i = cellOf(x0 - 20); i <= cellOf(x1 + 20); i++) for (let j = cellOf(z0 - 20); j <= cellOf(z1 + 20); j++) addTo(roadCells, key(i, j), road);
  });
  nodeGrid = new Map();
  const nodes = GEO.roadGraph?.nodes || [];
  for (let i = 0; i + 1 < nodes.length; i += 2) addTo(nodeGrid, Math.floor(nodes[i] / G) + ',' + Math.floor(nodes[i + 1] / G), [nodes[i], nodes[i + 1]]);
  tramGrid = new Map();
  const seg = (ax, az, bx, bz) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 10));
    for (let s = 0; s <= n; s++) { const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n; addTo(tramGrid, Math.floor(x / G) + ',' + Math.floor(z / G), [x, z]); }
  };
  for (const t of GEO.tramTracks || []) for (let k = 0; k + 3 < t.length; k += 2) seg(t[k], t[k + 1], t[k + 2], t[k + 3]);
  for (const tr of GEO.trams || []) { const p = tr.pts; for (let k = 0; k + 3 < p.length; k += 2) seg(p[k], p[k + 1], p[k + 2], p[k + 3]); }
  bldGrid = new Map();
  for (const b of REAL_BUILDINGS) {
    for (const poly of b.polygons) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of poly.outer) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
      const e = { poly, x0, x1, z0, z1 };
      for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++) for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++) addTo(bldGrid, i + ',' + j, e);
    }
  }
}

// A street light or signal pole (js/street-details.js) within r: a power pole there would stand beside it as a pair
function nearStreetPole(x, z, r) {
  const m = STREET_POLE_CELLS.map, C = STREET_POLE_CELLS.cell;
  if (!m) return false;
  for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) {
    const l = m.get(i + ',' + j);
    if (l) for (const p of l) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
  }
  return false;
}
function anyNear(grid, x, z, r) {
  const r2 = r * r;
  for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++) for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++) {
    const l = grid.get(i + ',' + j);
    if (l) for (const p of l) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < r2) return true;
  }
  return false;
}
function inBuilding(x, z, pad) {
  for (let i = Math.floor((x - pad) / G); i <= Math.floor((x + pad) / G); i++) for (let j = Math.floor((z - pad) / G); j <= Math.floor((z + pad) / G); j++) {
    const l = bldGrid.get(i + ',' + j);
    if (!l) continue;
    for (const e of l) {
      if (x < e.x0 - pad || x > e.x1 + pad || z < e.z0 - pad || z > e.z1 + pad) continue;
      if (polygonContains(e.poly, x, z) || polygonContains(e.poly, x + pad, z) || polygonContains(e.poly, x - pad, z) ||
          polygonContains(e.poly, x, z + pad) || polygonContains(e.poly, x, z - pad)) return true;
    }
  }
  return false;
}
// The house-outline vertex nearest (x, z) within r (for service drops)
function nearestWall(x, z, r) {
  let best = null, bd = r * r;
  for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++) for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++) {
    const l = bldGrid.get(i + ',' + j);
    if (l) for (const e of l) for (const p of e.poly.outer) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } }
  }
  return best;
}

// Poles of one road, deterministic from the road itself so every cell sees the same ones
const roadPoles = new Map();
const DBG = { road: 0, base: 0, kept: 0, district: 0, area: 0, spansTotal: 0, spansCross: 0, spansLong: 0 };
const districts = {};
function pickVariant(id, k) { const h = hash(id, k, 9.9); return h < 0.55 ? 0 : h < 0.75 ? 1 : h < 0.9 ? 2 : 3; }
function polesOf(road) {
  let list = roadPoles.get(road.id);
  if (list) return list;
  list = [];
  const { pts, w, id } = road;
  const side = hash(id, 1.7) < 0.5 ? 1 : -1;
  let station = 4 + hash(id, 2.3) * 30, k = 0, acc = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.1) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    while (station <= acc + L) {
      const nx = -uz * side, nz = ux * side; // from the centreline out to the pole
      // On the drawn footpath, never the roadway or a median: OSM's width often differs from the drawn road (and a
      // dual carriageway's other half or a crossing road can lie where the offset lands), so step out from the
      // nominal kerb until the pole stands on a kerb island that isn't a median, with the roadway behind it. And never
      // beside a street light or signal pole (js/street-details.js), where the two would stand as a pair: slide the
      // pole a few metres along the kerb to clear it
      let x = 0, z = 0, cx = 0, cz = 0, onPath = false, clear = false;
      for (const shift of [0, 5, -5, 9, -9]) {
        const t = Math.max(0, Math.min(L, station - acc + shift));
        cx = ax + ux * t; cz = az + uz * t;
        onPath = false;
        for (const extra of [0, 1.2, 2.4, 3.6]) {
          const off = w / 2 + KERB_GAP + extra;
          x = cx + nx * off; z = cz + nz * off;
          const b = blockAt(x, z), b2 = blockAt(x + nx * 0.8, z + nz * 0.8);
          if (b && !b.median && b2 === b) { onPath = true; break; }
        }
        clear = onPath && !nearStreetPole(x, z, 6);
        if (clear) break;
      }
      if (!onPath) DBG.road++;
      const base = clear && !inHoddle(x, z) && !anyNear(nodeGrid, cx, cz, 14) && !anyNear(tramGrid, x, z, 10) && !inBuilding(x, z, 1.2);
      const dist = districtAt(x, z), isD = NO_POWER.has(dist), isA = base && !isD && inArea(x, z);
      if (base) { DBG.base++; if (isD) { DBG.district++; districts[dist] = (districts[dist] || 0) + 1; } else if (isA) DBG.area++; else DBG.kept++; }
      const ok = base && !isD && !isA;
      // local +x (towards the road) = (-nx, -nz): rotation about Y by yaw maps +x to (cos, -sin)
      if (ok) list.push({ x, z, yaw: Math.atan2(nz, -nx), vx: -nx, vz: -nz, variant: pickVariant(id, k), k, y: terrainHeight(x, z) - 0.1 });
      k++;
      station += 35 + hash(id, k, 3.1) * 10;
    }
    acc += L;
  }
  roadPoles.set(id, list);
  return list;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------------------------------------------------
const toWorld = (p, a) => { const c = Math.cos(p.yaw), s = Math.sin(p.yaw); return [p.x + a[0] * c + a[2] * s, p.y + a[1], p.z - a[0] * s + a[2] * c]; };
function catenary(out, a, b, sag, segs, ox, oz) {
  let prev = null;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    if (prev) out.push(prev[0] - ox, prev[1], prev[2] - oz, q[0] - ox, q[1], q[2] - oz);
    prev = q;
  }
}

function buildCell(i, j, wireMat, poleMat) {
  if (!VARIANTS) VARIANTS = [0, 1, 2, 3].map((v) => makePole(v));
  const byVariant = [[], [], [], []];
  const wires = [];
  const ox = (i + 0.5) * CELL, oz = (j + 0.5) * CELL;
  for (const road of roadCells.get(key(i, j)) || []) {
    const list = polesOf(road);
    for (let n = 0; n < list.length; n++) {
      const p = list[n];
      if (cellOf(p.x) !== i || cellOf(p.z) !== j) continue;
      byVariant[p.variant].push(p);
      const A = VARIANTS[p.variant].attach;
      const q = list[n + 1];
      if (q && q.k - p.k <= 2) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d >= MAX_SPAN) DBG.spansLong++;
        else { DBG.spansTotal++; if (crossesBuilding([p.x, 0, p.z], [q.x, 0, q.z])) DBG.spansCross++; }
        if (d < MAX_SPAN && !crossesBuilding([p.x, 0, p.z], [q.x, 0, q.z])) {
          const B = VARIANTS[q.variant].attach;
          const sag = Math.min(1.5, 0.55 + 0.45 * (d / 40) ** 2);
          for (let w = 0; w < 3; w++) catenary(wires, toWorld(p, A.hv[w]), toWorld(q, B.hv[w]), sag, WIRE_SEGS, ox, oz);
          if (QUALITY !== 'low') catenary(wires, toWorld(p, A.lv), toWorld(q, B.lv), sag * 0.8, WIRE_SEGS, ox, oz);
        }
      }
      if (DROPS && hash(road.id, p.k, 5.5) < 0.4) {
        const wall = nearestWall(p.x - p.vx * 10, p.z - p.vz * 10, 12); // the house side: away from the road
        if (wall) catenary(wires, toWorld(p, A.lv), [wall.x, terrainHeight(wall.x, wall.z) + 3.4, wall.z], 0.35, 4, ox, oz);
      }
    }
  }
  if (!byVariant.some((l) => l.length)) return null;
  const group = new THREE.Group();
  group.name = 'PowerCell';
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), pp = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  byVariant.forEach((items, v) => {
    if (!items.length) return;
    const im = new THREE.InstancedMesh(VARIANTS[v].geo, poleMat, items.length);
    items.forEach((p, n) => { pp.set(p.x, p.y, p.z); q4.setFromAxisAngle(up, p.yaw); im.setMatrixAt(n, m4.compose(pp, q4, sc)); });
    im.castShadow = false; im.receiveShadow = false;
    im.computeBoundingSphere();
    group.add(im);
  });
  if (wires.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wires), 3));
    g.computeBoundingSphere();
    const ls = new THREE.LineSegments(g, wireMat);
    ls.position.set(ox, 0, oz);
    ls.frustumCulled = true;
    group.add(ls);
  }
  return group;
}

/** Hook: createPowerLines(scene, cameraSystem). It ticks itself (requestAnimationFrame) and returns { stats, root }. */
export function createPowerLines(scene, cameraSystem) {
  if (!POWER_ON) return null;
  const root = new THREE.Group();
  root.name = 'PowerLines';
  scene.add(root);
  const wireMat = fineWire(0x2a2d31, 0.6, 30, 150);
  const poleMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const cells = new Map();
  const stats = { poles: 0, wireSegs: 0, cells: 0, ms: 0 };
  let ready = false;
  const tick = () => {
    requestAnimationFrame(tick);
    const cam = cameraSystem?.camera;
    if (!cam) return;
    const cx = cam.position.x, cz = cam.position.z;
    if (!ready) { const t = performance.now(); prepare(); stats.ms += performance.now() - t; ready = true; return; }
    let built = 0;
    for (let i = cellOf(cx - RADIUS); i <= cellOf(cx + RADIUS); i++) for (let j = cellOf(cz - RADIUS); j <= cellOf(cz + RADIUS); j++) {
      const k = key(i, j);
      const dx = Math.max(i * CELL - cx, 0, cx - (i + 1) * CELL), dz = Math.max(j * CELL - cz, 0, cz - (j + 1) * CELL);
      const near = dx * dx + dz * dz < RADIUS * RADIUS;
      let c = cells.get(k);
      if (c === undefined) {
        if (!near || built >= 3) continue;
        const t = performance.now();
        const g = buildCell(i, j, wireMat, poleMat);
        stats.ms += performance.now() - t; built++;
        c = { group: g, i, j };
        if (g) {
          root.add(g); stats.cells++;
          g.traverse((o) => { if (o.isInstancedMesh) stats.poles += o.count; else if (o.isLineSegments) stats.wireSegs += o.geometry.attributes.position.count / 2; });
        }
        cells.set(k, c);
      }
      if (c.group) c.group.visible = near;
    }
    for (const [k, c] of cells) {
      if (Math.abs((c.i + 0.5) * CELL - cx) > DISPOSE || Math.abs((c.j + 0.5) * CELL - cz) > DISPOSE) {
        if (c.group) { root.remove(c.group); c.group.traverse((o) => { if (o.isLineSegments) o.geometry.dispose(); }); }
        cells.delete(k);
      }
    }
  };
  requestAnimationFrame(tick);
  // Debug: build every cell within r of (x, z) now and report the counts and skip reasons
  const debugCount = (x, z, r) => {
    if (!roadCells) prepare();
    roadPoles.clear(); for (const k in DBG) DBG[k] = 0; for (const k in districts) delete districts[k];
    let poles = 0;
    for (let i = cellOf(x - r); i <= cellOf(x + r); i++) for (let j = cellOf(z - r); j <= cellOf(z + r); j++) {
      const g = buildCell(i, j, wireMat, poleMat);
      if (g) g.traverse((o) => { if (o.isInstancedMesh) poles += o.count; });
    }
    return { poles, ...DBG, districts: { ...districts } };
  };
  return { stats, root, debugCount, poles: () => [...roadPoles.values()].flat() };
}

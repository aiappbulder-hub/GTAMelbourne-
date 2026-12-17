import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { IS_MELBOURNE } from './city.js';
import { blockAt, BLOCKS } from './city-config.js';
import { terrainHeight } from './terrain.js';
import { freewayClearance } from './freeway-footprint.js';
import { Q, QUALITY } from './quality.js';
import { GEO } from './geodata.js';
import { onFootpath } from './street-furniture.js';

// City clutter: props authored with Sculta (tools/sculta/*.sculta -> assets/props/sculta/*.glb, GPL-3.0, see CREDITS.md).
// Each prop is baked into ONE vertex-coloured geometry (a 'glow' attribute lights the lamps, the arrow board's arrow), shared by
// one material, and drawn instanced: one InstancedMesh per kind per 300 m cell, frustum culled and hidden beyond the tier's
// draw distance (as js/street-furniture.js). Placement is decided synchronously (so the solid ones can join the colliders), the
// models load afterwards (commit).
//   laneways (Degraves St, Hosier Lane, AC/DC Lane, Centre Place): a skip with a lid (solid), milk crates, a pallet, a wall AC
//     condenser with its pipe run and drums, against the walls, clear of the lane's own bins and tables
//   coffee carts (solid): Federation Square, the Southbank promenade, Docklands, the State Library
//   e-scooter clusters of 2-5 on CBD footpaths near corners
//   bollards (and concrete planters at the run ends) along Swanston St, Bourke St Mall and the Princes Bridge approaches
//   roadworks: 3-5 small sites on the footpath at the kerb (arrow board, cones, water barriers, shade-cloth mesh fence); nothing closed
//   ?nosculta (or ?nofurniture) skips all of it. Low places ~40% of the scatter and draws nearer.
const BASE = new URL('../assets/props/sculta/', import.meta.url).href;
const FILES = {
  dumpster: 'dumpster.glb', crates: 'crates.glb', pallet: 'pallet.glb', acUnit: 'ac-unit.glb', drums: 'drums.glb',
  cart: 'coffee-cart.glb', scooter: 'scooter.glb', bollard: 'bollard.glb', planter: 'planter.glb',
  cone: 'cone.glb', barrier: 'barrier.glb', fence: 'fence.glb', arrowBoard: 'arrow-board.glb'
};
const CELL = 300;
const SW_TOP = 0.22;
const CBD_R = 1500;
export const CLUTTER_ON = typeof location === 'undefined' || (!new URLSearchParams(location.search).has('nosculta') && !new URLSearchParams(location.search).has('nofurniture'));
const AMOUNT = QUALITY === 'low' ? 0.4 : QUALITY === 'medium' ? 0.75 : 1;
const DRAW_DIST = { low: 380, medium: 650, high: 1000 }[QUALITY];
const SITES = QUALITY === 'low' ? 3 : QUALITY === 'medium' ? 4 : 5;
const CARTS = QUALITY === 'low' ? 3 : QUALITY === 'medium' ? 4 : 5;
const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
// footprints (half width along local X, half depth along local Z, height) of the solid props
const SOLID = { dumpster: [0.95, 0.6, 1.25], cart: [1.4, 1.0, 2.5] };

/** Place everything. Returns null when off, else { list, counts, colliders, commit(scene, groundAt), update(camPos, dt) }. */
export async function createCityClutter({ colliders = [], furnitureTaken = [] } = {}) {
  if (!CLUTTER_ON || !IS_MELBOURNE) return null;
  const { LANES, laneGaps, laneFixtures } = await import('./melb-night.js');
  const { PLACES } = await import('./story/places.js');
  const list = {};
  for (const k of Object.keys(FILES)) list[k] = [];
  const solid = [];
  const taken = furnitureTaken.map((t) => [t[0], t[1]]);
  const free = (x, z, r, keepIt = true) => { for (const t of taken) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < r * r) return false; if (keepIt) taken.push([x, z]); return true; };
  const keep = (h, p) => h < p * AMOUNT;
  const add = (kind, x, z, yaw, s = 1) => {
    list[kind].push([x, z, yaw, s]);
    const f = SOLID[kind];
    if (f) { // an axis-aligned box over the rotated footprint
      const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
      const hx = f[0] * c + f[1] * sn, hz = f[0] * sn + f[1] * c;
      solid.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, maxY: terrainHeight(x, z) + SW_TOP + f[2], kind: 'clutter_' + kind });
    }
  };

  // ---- building/collider boxes, binned for "is this spot built over" ----
  const bins = new Map();
  for (const c of colliders) {
    if (c.minX === undefined || (c.maxY ?? 99) - (c.minY ?? 0) < 1.5) continue;
    for (let gx = Math.floor((c.minX - 1) / 32); gx <= Math.floor((c.maxX + 1) / 32); gx++) for (let gz = Math.floor((c.minZ - 1) / 32); gz <= Math.floor((c.maxZ + 1) / 32); gz++) {
      const k = gx + ',' + gz; (bins.get(k) || bins.set(k, []).get(k)).push(c);
    }
  }
  // tram tracks, binned: nothing is placed within 2.8 m of one (the trams' swing and the safety zones)
  const trSeg = new Map();
  for (const tr of GEO.trams || []) {
    const q = tr.pts;
    for (let k = 0; k + 3 < q.length; k += 2) {
      const sg = [q[k], q[k + 1], q[k + 2], q[k + 3]];
      for (let gx = Math.floor((Math.min(sg[0], sg[2]) - 3) / 32); gx <= Math.floor((Math.max(sg[0], sg[2]) + 3) / 32); gx++) for (let gz = Math.floor((Math.min(sg[1], sg[3]) - 3) / 32); gz <= Math.floor((Math.max(sg[1], sg[3]) + 3) / 32); gz++) {
        const key = gx + ',' + gz; (trSeg.get(key) || trSeg.set(key, []).get(key)).push(sg);
      }
    }
  }
  const tramNear = (x, z, r) => {
    for (const [ax, az, bx, bz] of trSeg.get(Math.floor(x / 32) + ',' + Math.floor(z / 32)) || []) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < r) return true;
    }
    return false;
  };
  const built = (x, z, m = 0.8) => {
    if (tramNear(x, z, 2.8)) return true;
    for (const c of bins.get(Math.floor(x / 32) + ',' + Math.floor(z / 32)) || []) {
      if (x > c.minX - m && x < c.maxX + m && z > c.minZ - m && z < c.maxZ + m) {
        if (c.polygon && c.polygon.length > 2) { // the surveyed outline, when the collider has one
          let inside = false;
          const P = c.polygon;
          for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside; }
          if (!inside) continue;
        }
        return true;
      }
    }
    return false;
  };

  // ---- the footpath edges (as js/street-furniture.js): { p0, d (unit), in (unit, into the footpath), len, yaw (+Z = the street) } ----
  const edges = [];
  for (const b of BLOCKS || []) {
    if (!b || !b.poly || b.poly.length < 3 || b.median || b.park > 0.6) continue;
    const poly = b.poly;
    for (let i = 0; i < poly.length; i++) {
      const p0 = poly[i], p1 = poly[(i + 1) % poly.length];
      const dx = p1.x - p0.x, dz = p1.z - p0.z, len = Math.hypot(dx, dz);
      if (len < 20) continue;
      const ux = dx / len, uz = dz / len, mx = (p0.x + p1.x) * 0.5, mz = (p0.z + p1.z) * 0.5;
      let inx = -uz, inz = ux;
      if (blockAt(mx + inx * 1.6, mz + inz * 1.6) !== b) { inx = uz; inz = -ux; }
      if (blockAt(mx + inx * 1.6, mz + inz * 1.6) !== b) continue;
      if (blockAt(mx - inx * 2.5, mz - inz * 2.5)) continue; // must front an open roadway
      edges.push({ p0, ux, uz, inx, inz, len, mx, mz, yaw: Math.atan2(-inx, -inz), dC: Math.hypot(mx, mz - 150) });
    }
  }
  const at = (e, t, off) => [e.p0.x + e.ux * t + e.inx * off, e.p0.z + e.uz * t + e.inz * off]; // t metres along, off metres in from the kerb

  // ---------------- laneways ----------------
  const laneCount = {};
  for (const L of LANES) {
    const rows = laneGaps(L), ok = rows.filter(Boolean);
    const fixtures = laneFixtures(L, rows);
    const used = [];
    const walled = ok.filter((r) => (r.wa || r.wb) && r.z > L.z0 + 5 && r.z < L.z1 - 5);
    if (!walled.length) continue;
    // the plan: kind, how many, what wall clearance the prop needs (half depth), whether it needs the lane this wide
    const plan = [['dumpster', L.name === 'Degraves St' ? 2 : 1, 0.62, 3.0, 1.9, 1], ['acUnit', 2, 0.02, 2.0, 1.0, 0.9], ['crates', 2, 0.35, 2.0, 0.5, 0.8], ['pallet', 1, 0.6, 2.4, 0.9, 0.8], ['drums', 1, 0.5, 2.0, 0.6, 0.8]];
    let tries = 0;
    for (const [kind, n, off, minW, rad, prob] of plan) {
      let placed = 0;
      for (let a = 0; a < 40 && placed < n; a++) {
        tries++;
        if (kind !== 'dumpster' && !keep(hash(L.x, a + tries, 5), prob)) continue;
        const r = walled[Math.floor(hash(L.x + placed, a, tries) * walled.length)];
        if (r.b - r.a < minW) continue;
        const left = r.wa && (!r.wb || hash(r.z, a, 3) < 0.5);
        const wallX = left ? r.a : r.b;
        const x = left ? wallX + off : wallX - off, z = r.z;
        const fx = left ? 1 : -1; // faces into the lane
        if (fixtures.some((f) => (f[0] - x) ** 2 + (f[1] - z) ** 2 < (f[2] + rad) ** 2)) continue;
        if (used.some((u) => (u[0] - x) ** 2 + (u[1] - z) ** 2 < (u[2] + rad) ** 2)) continue;
        // the lane must stay passable: a prop leaves at least 1.2 m
        if (r.b - r.a - (kind === 'acUnit' ? 0.4 : off * 2 + (kind === 'dumpster' ? 0.5 : 0)) < 1.2) continue;
        // keep clear of the lane's mouth (the footpath) so nothing stands on the kerb or in a doorway gap
        if (z < L.z0 + 6 || z > L.z1 - 6) continue;
        add(kind, x, z, Math.atan2(fx, 0) + (kind === 'dumpster' || kind === 'pallet' ? 0 : (hash(z, a, 9) - 0.5) * 0.3));
        used.push([x, z, rad]);
        placed++;
        laneCount[kind] = (laneCount[kind] || 0) + 1;
      }
    }
  }

  // ---------------- bollards and planters ----------------
  const zones = [
    (x, z, e) => x > -30 && x < 22 && z > -470 && z < 226 && Math.abs(e.uz) > 0.9, // Swanston St (runs N-S)
    (x, z, e) => x > -245 && x < -14 && z > -250 && z < -195 && Math.abs(e.ux) > 0.9, // Bourke St Mall (E-W)
    (x, z, e) => x > -30 && x < 30 && z > 250 && z < 620 && Math.abs(e.uz) > 0.9 // the Princes Bridge approaches
  ];
  let nBollard = 0, nPlanter = 0;
  for (const e of edges) {
    if (!zones.some((zf) => zf(e.mx, e.mz, e))) continue;
    const runs = e.len >= 60 ? [0.3, 0.7] : [0.5];
    runs.forEach((f, ri) => {
      if (!keep(hash(e.mx, e.mz, 60 + ri), 1)) return; // Low builds ~40% of the runs
      const n = 6 + Math.floor(hash(e.mx, e.mz, 20 + ri) * 3);
      const c = e.len * f, span = (n - 1) * 2.1;
      const pts = [];
      for (let k = 0; k < n; k++) pts.push(at(e, c - span / 2 + k * 2.1, 0.5));
      const pl = [at(e, c - span / 2 - 1.9, 0.5), at(e, c + span / 2 + 1.9, 0.5)];
      if (!pts.every(([x, z]) => onFootpath(x, z, 0.3) && !built(x, z, 0.3))) return;
      if (!pts.every(([x, z]) => free(x, z, 0.9, false))) return;
      for (const [x, z] of pts) { add('bollard', x, z, 0); taken.push([x, z]); nBollard++; }
      for (const [x, z] of pl) if (onFootpath(x, z, 0.4) && !built(x, z, 0.4) && free(x, z, 1.4)) { add('planter', x, z, e.yaw); nPlanter++; }
    });
  }

  // ---------------- e-scooter clusters near corners ----------------
  let nScoot = 0, nCluster = 0;
  const scootCap = Math.round(70 * AMOUNT);
  for (const e of edges) {
    if (e.dC > CBD_R * 0.9 || e.len < 24 || nScoot >= scootCap) continue;
    for (const [ci, t0, dir] of [[0, 4.5, 1], [1, e.len - 4.5, -1]]) {
      if (!keep(hash(e.mx, e.mz, 30 + ci), 0.16)) continue;
      const n = 2 + Math.floor(hash(e.mx, e.mz, 33 + ci) * 4); // 2..5
      const off = 1.1 + hash(e.mx, e.mz, 36 + ci) * 0.5, par = hash(e.mx, e.mz, 38 + ci) < 0.5;
      const pts = [];
      for (let k = 0; k < n; k++) pts.push(at(e, t0 + dir * k * 0.62, off));
      if (!pts.every(([x, z]) => onFootpath(x, z, 0.7) && !built(x, z, 0.5) && free(x, z, 0.5, false))) continue;
      pts.forEach(([x, z], k) => {
        taken.push([x, z]);
        add('scooter', x, z, e.yaw + (par ? Math.PI / 2 : 0) + (hash(x, z, 4) - 0.5) * 0.5);
        nScoot++;
      });
      nCluster++;
    }
  }

  // ---------------- roadworks ----------------
  const sites = [];
  const siteCand = edges.filter((e) => e.len >= 34 && e.dC < 3500 && e.dC > 150).map((e) => ({ e, h: hash(e.mx, e.mz, 50) })).sort((a, b) => a.h - b.h);
  const cnt = { cone: 0, barrier: 0, fence: 0, arrowBoard: 0 };
  for (const { e } of siteCand) {
    if (sites.length >= SITES) break;
    if (sites.length === 0 && e.dC > CBD_R) continue; // the first site is in the CBD
    if (sites.some((s) => (s[0] - e.mx) ** 2 + (s[1] - e.mz) ** 2 < 350 * 350)) continue;
    const t0 = e.len * 0.5 - 8; // site runs t0 .. t0 + 16 along the edge
    const items = [];
    // arrow board at the approach end, facing along the edge, pointing the traffic away from the kerb
    const ab = at(e, t0 - 2.5, 1.1);
    items.push(['arrowBoard', ab[0], ab[1], Math.atan2(e.ux, e.uz)]);
    for (let k = 0; k < 3; k++) { const p = at(e, t0 + 1.2 + k * 1.8, 0.55); items.push(['barrier', p[0], p[1], e.yaw]); }
    for (let k = 0; k < 3; k++) { const p = at(e, t0 + 7.4 + k * 2.4, 2.1); items.push(['fence', p[0], p[1], e.yaw]); }
    for (let k = 0; k < 7; k++) { const p = at(e, t0 + 0.3 + k * 2.2, k % 2 ? 0.35 : 0.4); items.push(['cone', p[0], p[1], hash(k, e.mx, 2) * 6.28]); }
    if (!items.every(([, x, z]) => onFootpath(x, z, 0.35) && !built(x, z, 0.4) && free(x, z, 0.5, false))) continue;
    for (const [kind, x, z, yaw] of items) { add(kind, x, z, kind === 'barrier' || kind === 'fence' ? e.yaw : yaw); taken.push([x, z]); cnt[kind]++; }
    sites.push([e.mx, e.mz]);
  }

  // ---------------- coffee carts ----------------
  const ANCH = [
    ['Federation Square', PLACES.FEDSQ_PLAZA], ['Southbank promenade', PLACES.CROWN], ['Docklands', PLACES.DOCK_COLLINS], ['State Library', PLACES.STATELIB],
    ['Federation Square (Swanston side)', { x: PLACES.FEDSQ_PLAZA.x - 60, z: PLACES.FEDSQ_PLAZA.z - 10 }]
  ];
  const cartSpots = [];
  for (const [name, p] of ANCH.slice(0, CARTS)) {
    if (!p) continue;
    let done = false;
    for (let r = 0; r <= 220 && !done; r += 4) {
      const steps = Math.max(1, Math.round(r * 0.5));
      for (let k = 0; k < steps && !done; k++) {
        const a = (k / steps) * Math.PI * 2 + hash(p.x, p.z, r) * 6;
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        for (let yi = 0; yi < 4 && !done; yi++) {
          const yaw = yi * Math.PI / 2, s = Math.sin(yaw), c = Math.cos(yaw);
          const pts = [[0, 0], [1.6, 1.0], [-1.6, 1.0], [1.6, -1.0], [-1.6, -1.0], [0, 2.6]].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]); // (local +Z in front is open space)
          if (!pts.every(([px, pz], i) => { const b = blockAt(px, pz); return b && !b.median && !(b.park > 0.6 && i < 5) && freewayClearance(px, pz, 4) >= 10 && (i >= 5 ? !built(px, pz, 0.2) : !built(px, pz, 0.5)); })) continue;
          if (!free(x, z, 3.5)) continue;
          if (cartSpots.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < 25 * 25)) continue;
          add('cart', x, z, yaw);
          cartSpots.push([x, z, name]);
          done = true;
        }
      }
    }
  }

  const counts = {
    dumpster: list.dumpster.length, crates: list.crates.length, pallet: list.pallet.length, acUnit: list.acUnit.length, drums: list.drums.length,
    cart: list.cart.length, scooter: nScoot, scooterClusters: nCluster, bollard: nBollard, planter: nPlanter, sites: sites.length, ...cnt
  };
  console.info('[city-clutter]', JSON.stringify(counts));

  // ---------------- load the models and build the instanced meshes ----------------
  const group = new THREE.Group();
  group.name = 'CityClutter';
  const meshes = [];
  const loader = new GLTFLoader();
  function bake(gltf) { // one geometry: node transforms applied, the material colours as vertex colours, emissive parts marked in 'glow'
    gltf.scene.updateMatrixWorld(true);
    const parts = [];
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      let g = o.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(o.matrixWorld);
      const n = g.attributes.position.count, col = new Float32Array(n * 3), glow = new Float32Array(n);
      const m = o.material, em = m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05;
      const c = em ? m.emissive : m.color;
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; glow[i] = em ? 1 : 0; }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', g.attributes.position); out.setAttribute('normal', g.attributes.normal);
      out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
      parts.push(out);
    });
    return mergeGeometries(parts, false);
  }
  let tick = 0;
  async function commit(scene, groundAt) {
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.15 });
    mat.emissiveNode = attribute('color', 'vec3').mul(attribute('glow', 'float')).mul(1.4);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const tris = {};
    for (const [kind, items] of Object.entries(list)) {
      if (!items.length) continue;
      let geo;
      try { geo = bake(await loader.loadAsync(BASE + FILES[kind])); } catch (err) { console.warn('city-clutter: ' + kind + ' failed to load', err); continue; }
      tris[kind] = geo.attributes.position.count / 3;
      const cells = new Map();
      for (const it of items) { const key = Math.floor(it[0] / CELL) + ',' + Math.floor(it[1] / CELL); (cells.get(key) || cells.set(key, []).get(key)).push(it); }
      for (const arr of cells.values()) {
        const im = new THREE.InstancedMesh(geo, mat, arr.length);
        arr.forEach((it, i) => {
          let y = groundAt ? groundAt(it[0], it[1]) : NaN;
          if (!Number.isFinite(y)) y = terrainHeight(it[0], it[1]) + SW_TOP;
          it[4] = y;
          im.setMatrixAt(i, m4.compose(pv.set(it[0], y, it[1]), q.setFromAxisAngle(up, it[2]), sv.setScalar(it[3])));
        });
        im.name = 'Clutter_' + kind;
        im.castShadow = kind === 'cart' || kind === 'dumpster';
        im.receiveShadow = true;
        im.computeBoundingSphere();
        group.add(im);
        meshes.push(im);
      }
    }
    group.userData.tris = tris;
    scene.add(group);
  }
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
  return { list, counts, colliders: solid, group, meshes, cartSpots, sites, commit, update };
}

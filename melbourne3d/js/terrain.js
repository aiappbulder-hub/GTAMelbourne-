// Melbourne's terrain: gentle real hills over the old flat city. terrainHeight(x, z) is metres above the river level (the
// old y = 0), bilinear over the baked grid in js/melbourne-terrain-data.js (tools/melbourne/build-terrain.mjs): 0 along the
// river, the coast, the bridges and the helipad, at most about 8% steep. `?flat` in the URL forces 0 everywhere (the old
// flat city), and so does a failed data load: every consumer reads the height through this module.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TERRAIN_DATA } from './melbourne-terrain-data.js';
import { drapeArrays, makeTerrainSampler } from './drape-core.js';

export const TERRAIN_FLAT = typeof location !== 'undefined' && new URLSearchParams(location.search).has('flat');

const { x0: X0, z0: Z0, cell: CELL, nx: NX, nz: NZ, unit: UNIT } = TERRAIN_DATA;
const GRID = (() => {
  const bin = atob(TERRAIN_DATA.data);
  const g = new Float32Array(bin.length);
  for (let i = 0; i < g.length; i++) g[i] = bin.charCodeAt(i) * UNIT;
  return g;
})();
const X1 = X0 + (NX - 1) * CELL, Z1 = Z0 + (NZ - 1) * CELL;

/** Terrain height above the river level at (x, z), in metres. */
export function terrainHeight(x, z) {
  if (TERRAIN_FLAT) return 0;
  if (!(x > X0 && x < X1 && z > Z0 && z < Z1)) return 0;
  const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const k = j * NX + i;
  return GRID[k] * (1 - u) * (1 - v) + GRID[k + 1] * u * (1 - v) + GRID[k + NX] * (1 - u) * v + GRID[k + NX + 1] * u * v;
}

/**
 * Where the straight line from (ax, az) to (bx, bz) crosses the terrain grid's lines: sorted fractions along it, 0 and 1
 * included. The bilinear terrain bends along those lines, so a thin overlay (the tram rails) cut there and draped
 * follows the ground instead of cutting a chord under a crest (a chord over a 12.5 m piece sagged up to 11 cm).
 */
export function terrainBreaks(ax, az, bx, bz) {
  const ts = [0, 1];
  if (TERRAIN_FLAT) return ts;
  for (const [p, q, o, e] of [[ax, bx, X0, X1], [az, bz, Z0, Z1]]) {
    if (Math.abs(q - p) < 1e-6) continue;
    const lo = Math.max(o, Math.min(p, q)), hi = Math.min(e, Math.max(p, q)); // (inside the grid: outside it is flat)
    for (let g = Math.ceil((lo - o) / CELL) * CELL + o; g < hi; g += CELL) { const t = (g - p) / (q - p); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
  }
  return ts.sort((a, b) => a - b);
}

/** Layered surfaces under the terrain or over it (the freeways' tunnels and decks, js/freeways.js): fn(x, z, y) returns
 * the surface for something at height y there, or null. The cameras use floorAt so they follow a car into a tunnel. */
export const groundHooks = { under: null };
/** The floor under (x, z) for something at height y: a layered surface if one applies, else the terrain. */
export function floorAt(x, z, y) {
  if (groundHooks.under) { const v = groundHooks.under(x, z, y); if (v !== null) return v; }
  return terrainHeight(x, z);
}

/** Highest terrain over a footprint (a list of {x, z} or [x, z] corners, or a bounding box {minX, maxX, minZ, maxZ}). */
export function terrainRange(pts) {
  let lo = Infinity, hi = -Infinity;
  const take = (x, z) => { const h = terrainHeight(x, z); if (h < lo) lo = h; if (h > hi) hi = h; };
  if (pts.minX !== undefined) {
    take(pts.minX, pts.minZ); take(pts.maxX, pts.minZ); take(pts.minX, pts.maxZ); take(pts.maxX, pts.maxZ);
    take((pts.minX + pts.maxX) / 2, (pts.minZ + pts.maxZ) / 2);
  } else for (const p of pts) Array.isArray(p) ? take(p[0], p[1]) : take(p.x, p.z);
  return { lo, hi };
}

/** The unit up-vector of the terrain at (x, z), written into out ({x, y, z}); slope sampled over `d` metres. */
export function terrainNormal(x, z, out = { x: 0, y: 1, z: 0 }, d = 1.5) {
  if (TERRAIN_FLAT) { out.x = 0; out.y = 1; out.z = 0; return out; }
  const dx = (terrainHeight(x + d, z) - terrainHeight(x - d, z)) / (2 * d);
  const dz = (terrainHeight(x, z + d) - terrainHeight(x, z - d)) / (2 * d);
  const L = Math.hypot(dx, 1, dz);
  out.x = -dx / L; out.y = 1 / L; out.z = -dz / L;
  return out;
}

// Draping: the kernel is js/drape-core.js (shared with the workers of drapeGroupAsync). ?fulldrape: every edge over
// maxEdge is split, as before adaptive draping. ?drapetol= / ?drapecap= tune it. ?drapestats: the worst gap between the
// draped surface and the terrain at triangle centroids (drapeStats). ?nodrapeworkers: the city's ground on this thread.
const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const DRAPE_OPTS = { tol: +(QS.get('drapetol') || 0.015), cap: +(QS.get('drapecap') || 100), stats: QS.has('drapestats') };
const FULL_DRAPE_Q = QS.has('fulldrape');
export const drapeStats = { tris: 0, verts: 0, maxErr: 0, sumErr: 0, n: 0 };
const TERRAIN_GRID = { x0: X0, z0: Z0, cell: CELL, nx: NX, nz: NZ, grid: GRID };
const SAMPLER = makeTerrainSampler(TERRAIN_GRID);
const addStats = (st) => { drapeStats.tris += st.tris; drapeStats.verts += st.verts; drapeStats.n += st.n; drapeStats.sumErr += st.sumErr; drapeStats.maxErr = Math.max(drapeStats.maxErr, st.maxErr); };
const jobOf = (geometry) => ({
  attrs: Object.keys(geometry.attributes).map((n) => { const a = geometry.attributes[n]; return { name: n, size: a.itemSize, norm: a.normalized, array: a.array }; }),
  index: geometry.index ? geometry.index.array : null
});
function applyDrape(geometry, r) {
  for (const a of r.attrs) geometry.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.size, a.norm));
  geometry.setIndex(new THREE.BufferAttribute(r.index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  addStats(r.stats);
  return geometry;
}
const liftOnly = (geometry, lift) => { if (lift) { const p = geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + lift); p.needsUpdate = true; } return geometry; };

/**
 * Drapes a geometry (in world coordinates) over the terrain in place (js/drape-core.js): edges longer than maxEdge are
 * bisected, then each vertex is raised by the terrain + lift. `adaptive` keeps big triangles where the ground is flat
 * (the city's ground; not for thin overlays). Returns the geometry.
 */
export function drapeGeometry(geometry, { maxEdge = 25, lift = 0, adaptive = false } = {}) {
  if (TERRAIN_FLAT) return liftOnly(geometry, lift);
  const { attrs, index } = jobOf(geometry);
  return applyDrape(geometry, drapeArrays(attrs, index, { maxEdge, lift, adaptive: adaptive && !FULL_DRAPE_Q, ...DRAPE_OPTS }, SAMPLER));
}

// A pool of drape workers (the phone's other cores), made on first use
let pool = null;
function drapePool() {
  if (pool !== null) return pool;
  pool = false;
  if (QS.has('nodrapeworkers') || typeof Worker === 'undefined') return pool;
  try {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    const workers = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./drape-worker.js', import.meta.url), { type: 'module' });
      w.postMessage({ terrain: TERRAIN_GRID });
      workers.push({ w, load: 0 });
    }
    const waiting = new Map();
    let nextId = 1;
    for (const wk of workers) {
      wk.w.onmessage = (e) => { const cb = waiting.get(e.data.id); waiting.delete(e.data.id); cb(e.data, wk); };
      wk.w.onerror = (e) => { console.warn('[drape] worker failed', e.message); for (const [id, cb] of waiting) { waiting.delete(id); cb({ error: e.message }, wk); } };
    }
    pool = {
      run(job, opts, size) {
        const wk = workers.reduce((a, b) => (b.load < a.load ? b : a));
        wk.load += size;
        const id = nextId++;
        return new Promise((resolve) => {
          waiting.set(id, (r, w) => { w.load -= size; resolve(r); });
          // (the arrays are copied, not transferred: if a worker fails, this thread drapes the untouched geometry)
          wk.w.postMessage({ id, attrs: job.attrs, index: job.index, opts });
        });
      }
    };
  } catch (e) {
    console.warn('[drape] no workers', e);
    pool = false;
  }
  return pool;
}

const _m = new THREE.Matrix4();

/** Raises each instance of an InstancedMesh (world matrices, not parented anywhere odd) by the terrain at its position. */
export function liftInstances(mesh, extra = 0) {
  if (TERRAIN_FLAT && !extra) return mesh;
  const e = mesh.instanceMatrix.array;
  for (let i = 0; i < mesh.count; i++) e[i * 16 + 13] += terrainHeight(e[i * 16 + 12], e[i * 16 + 14]) + extra;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.boundingSphere !== undefined) { mesh.boundingSphere = null; mesh.boundingBox = null; }
  return mesh;
}

/** An InstancedMesh's instances baked into one plain Mesh (world space), so they can be draped. */
export function bakeInstances(mesh) {
  const geos = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _m);
    geos.push(mesh.geometry.clone().applyMatrix4(_m));
  }
  const geo = geos.length ? mergeGeometries(geos, false) : mesh.geometry.clone();
  const out = new THREE.Mesh(geo, mesh.material);
  out.castShadow = mesh.castShadow; out.receiveShadow = mesh.receiveShadow; out.name = mesh.name;
  return out;
}

/**
 * Drapes every mesh under a group (whose own transform is the identity) over the terrain: plain meshes by drapeGeometry,
 * instanced boxes (userData.bakeToDrape or a 24-vertex unit box) baked and draped, other instanced meshes lifted per
 * instance. `skip` is a set of objects to leave alone (the water).
 */
export function drapeGroup(group, opts = {}) {
  drapeGroupImpl(group, opts, null);
}

/**
 * drapeGroup with the meshes draped by a pool of Web Workers (js/drape-worker.js) while this thread carries on building
 * the rest of the city: resolves once every mesh is draped (in place, as drapeGroup). Falls back to this thread.
 */
export function drapeGroupAsync(group, opts = {}) {
  const p = !TERRAIN_FLAT && drapePool();
  if (!p) { drapeGroup(group, opts); return Promise.resolve(); }
  const jobs = [];
  drapeGroupImpl(group, opts, (geometry, o) => jobs.push([geometry, o]));
  const byGeo = new Map(); // (a geometry shared by two meshes is draped twice, one after the other, as drapeGroup does)
  const all = jobs.map(([geometry, o]) => {
    const run = () => {
      const job = jobOf(geometry), size = geometry.attributes.position.count;
      return p.run(job, { ...o, adaptive: !FULL_DRAPE_Q, ...DRAPE_OPTS }, size).then((r) => {
        if (r.error) { console.warn('[drape] worker error, draping here', r.error); drapeGeometry(geometry, { ...o, adaptive: true }); } else applyDrape(geometry, r);
      });
    };
    const prev = byGeo.get(geometry);
    const done = prev ? prev.then(run) : run();
    byGeo.set(geometry, done);
    return done;
  });
  return Promise.all(all).then(() => undefined);
}

function drapeGroupImpl(group, { skip = new Set(), maxEdge = 25, lift = 0 } = {}, defer) {
  if (TERRAIN_FLAT && !lift) return;
  const todo = [];
  for (const o of [...group.children]) {
    if (skip.has(o)) continue;
    if (o.isMesh) todo.push(o);
    else if (o.isObject3D && !o.isLight) o.position.y += terrainHeight(o.position.x, o.position.z) + lift; // a nested group: rigid
  }
  const drape = (geometry) => (defer && !TERRAIN_FLAT ? defer(geometry, { maxEdge, lift }) : drapeGeometry(geometry, { maxEdge, lift, adaptive: true }));
  for (const o of todo) {
    if (o.isInstancedMesh) {
      if (o.userData.bakeToDrape) {
        const baked = bakeInstances(o);
        drape(baked.geometry);
        o.parent.add(baked);
        o.parent.remove(o);
      } else liftInstances(o, lift);
    } else if (o.geometry && o.geometry.attributes.position) {
      drape(o.geometry);
    }
  }
}

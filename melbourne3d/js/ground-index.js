// A fast stand-in for THREE.Raycaster's straight-down rays onto a group's meshes at build time (river-path.js, dogs.js).
// Raycaster tests every triangle of the huge merged city-grid meshes per ray; this bins the triangles once by XZ cell and
// tests only the few under the query point. Same hits: front faces (per material.side), vertical ray, any height.
import * as THREE from 'three/webgpu';

const CELL = 8;
const _v = new THREE.Vector3();

const groundMesh = (o) => o.isMesh && !(o.material && o.material.transparent) && !!o.geometry.attributes.position;

/** The index over every mesh under root; or, with rect { x0, x1, z0, z1 }, over the triangles reaching into it only */
export function buildGroundIndex(root, rect = null, meshes = null) {
  if (!meshes) { root.updateWorldMatrix(true, true); meshes = []; root.traverse((o) => { if (groundMesh(o)) meshes.push(o); }); }
  // (typed arrays that double as they fill and are cut to size at the end. Sized for every triangle of every mesh up front, the
  // tiles held 720 MB, nearly all of it empty: a phone's browser closed the page a minute into a drive)
  let T = new Float32Array(4096 * 9), nt = 0;
  const cells = new Map();
  const big = [];
  for (const o of meshes) {
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const side = mat ? mat.side : THREE.FrontSide;
    const wm = o.matrixWorld;
    const n = pos.count, w = new Float32Array(n * 3);
    const e = wm.elements, P = pos.array, S = pos.itemSize, ia = idx ? idx.array : null;
    for (let i = 0; i < n; i++) {
      const px = P[i * S], py = P[i * S + 1], pz = P[i * S + 2];
      w[i * 3] = e[0] * px + e[4] * py + e[8] * pz + e[12]; w[i * 3 + 1] = e[1] * px + e[5] * py + e[9] * pz + e[13]; w[i * 3 + 2] = e[2] * px + e[6] * py + e[10] * pz + e[14];
    }
    const total = idx ? idx.count : n;
    for (let t = 0; t + 2 < total; t += 3) {
      const a = (ia ? ia[t] : t) * 3, b = (ia ? ia[t + 1] : t + 1) * 3, c = (ia ? ia[t + 2] : t + 2) * 3;
      const ax = w[a], az = w[a + 2], bx = w[b], bz = w[b + 2], cx = w[c], cz = w[c + 2];
      if (rect && (Math.max(ax, bx, cx) < rect.x0 || Math.min(ax, bx, cx) > rect.x1 || Math.max(az, bz, cz) < rect.z0 || Math.min(az, bz, cz) > rect.z1)) continue;
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (side === THREE.FrontSide ? !(ny > 0) : side === THREE.BackSide ? !(ny < 0) : ny === 0) continue;
      const id = nt++, o9 = id * 9;
      if (o9 + 9 > T.length) { const grown = new Float32Array(T.length * 2); grown.set(T); T = grown; }
      T[o9] = ax; T[o9 + 1] = w[a + 1]; T[o9 + 2] = az; T[o9 + 3] = bx; T[o9 + 4] = w[b + 1]; T[o9 + 5] = bz; T[o9 + 6] = cx; T[o9 + 7] = w[c + 1]; T[o9 + 8] = cz;
      let x0 = Math.floor(Math.min(ax, bx, cx) / CELL), x1 = Math.floor(Math.max(ax, bx, cx) / CELL);
      let z0 = Math.floor(Math.min(az, bz, cz) / CELL), z1 = Math.floor(Math.max(az, bz, cz) / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) { big.push(id); continue; } // huge sheets (the sea, the lawns) are tested for every query
      if (rect) { // (nobody asks this tile about a point outside it)
        x0 = Math.max(x0, Math.floor(rect.x0 / CELL)); x1 = Math.min(x1, Math.floor(rect.x1 / CELL));
        z0 = Math.max(z0, Math.floor(rect.z0 / CELL)); z1 = Math.min(z1, Math.floor(rect.z1 / CELL));
      }
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const k = i * 262144 + j;
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(id);
      }
    }
  }
  T = T.slice(0, nt * 9);
  for (const [k, l] of cells) cells.set(k, Uint32Array.from(l));
  /** Highest surface y under (x, z) with lo < y < hi, or -Infinity */
  return function maxHit(x, z, lo, hi) {
    const l = cells.get(Math.floor(x / CELL) * 262144 + Math.floor(z / CELL));
    let best = -Infinity;
    for (let q = 0, n = (l ? l.length : 0) + big.length; q < n; q++) {
      const o = (l && q < l.length ? l[q] : big[q - (l ? l.length : 0)]) * 9;
      const ax = T[o], ay = T[o + 1], az = T[o + 2], bx = T[o + 3], by = T[o + 4], bz = T[o + 5], cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
      const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (det === 0) continue;
      const px = x - ax, pz = z - az;
      const u = (px * (cz - az) - pz * (cx - ax)) / det; // weight of b
      const v = ((bx - ax) * pz - (bz - az) * px) / det; // weight of c
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y = ay + (by - ay) * u + (cy - ay) * v;
      if (y > lo && y < hi && y > best) best = y;
    }
    return best;
  };
}

const KEY = '__groundIndex';
export function groundIndexFor(scene) {
  const grid = scene.getObjectByName('MelbourneCityGrid');
  if (!grid) return null;
  return grid.userData[KEY] ||= lazyGroundIndex(grid);
}

// Built a 550 m tile at a time, when a query first lands in it, from the meshes whose bounds reach into the tile (the
// city's ground is split into 550 m chunks by js/scene-culling.js before anything asks): the river path, the dogs and
// the park paths only ever ask about a few tiles, where the whole city took ~0.7 s to index at start-up
const TILE = 550;
function lazyGroundIndex(root) {
  root.updateWorldMatrix(true, true);
  const meshes = [];
  root.traverse((o) => {
    if (!groundMesh(o)) return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    meshes.push({ o, box: g.boundingBox.clone().applyMatrix4(o.matrixWorld) });
  });
  const tiles = new Map();
  function maxHit(x, z, lo, hi) {
    const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = i * 65536 + j;
    let f = tiles.get(k);
    if (!f) {
      const rect = { x0: i * TILE - 1, x1: (i + 1) * TILE + 1, z0: j * TILE - 1, z1: (j + 1) * TILE + 1 };
      const here = meshes.filter(({ box: b }) => b.max.x >= rect.x0 && b.min.x <= rect.x1 && b.max.z >= rect.z0 && b.min.z <= rect.z1).map((m) => m.o);
      tiles.set(k, f = buildGroundIndex(root, rect, here));
    }
    return f(x, z, lo, hi);
  }
  maxHit.clear = () => tiles.clear(); // (a tile is built again if anyone asks: they hold ~100 MB after the tram rails are settled)
  return maxHit;
}

// A fast stand-in for THREE.Raycaster's straight-down rays onto a group's meshes at build time (river-path.js, dogs.js).
// Raycaster tests every triangle of the huge merged city-grid meshes per ray; this bins the triangles once by XZ cell and
// tests only the few under the query point. Same hits: front faces (per material.side), vertical ray, any height.
import * as THREE from 'three/webgpu';

const CELL = 8;
const _v = new THREE.Vector3();

export function buildGroundIndex(root) {
  root.updateWorldMatrix(true, true);
  // (one typed array sized for every triangle up front: pushing millions of floats into a plain array cost ~1 s)
  let total = 0;
  root.traverse((o) => {
    if (!o.isMesh || (o.material && o.material.transparent) || !o.geometry.attributes.position) return;
    total += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  });
  const T = new Float32Array(Math.ceil(total) * 9);
  let nt = 0;
  const cells = new Map();
  const big = [];
  root.traverse((o) => {
    if (!o.isMesh || (o.material && o.material.transparent)) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    if (!pos) return;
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
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (side === THREE.FrontSide ? !(ny > 0) : side === THREE.BackSide ? !(ny < 0) : ny === 0) continue;
      const id = nt++, o9 = id * 9;
      T[o9] = ax; T[o9 + 1] = w[a + 1]; T[o9 + 2] = az; T[o9 + 3] = bx; T[o9 + 4] = w[b + 1]; T[o9 + 5] = bz; T[o9 + 6] = cx; T[o9 + 7] = w[c + 1]; T[o9 + 8] = cz;
      const x0 = Math.floor(Math.min(ax, bx, cx) / CELL), x1 = Math.floor(Math.max(ax, bx, cx) / CELL);
      const z0 = Math.floor(Math.min(az, bz, cz) / CELL), z1 = Math.floor(Math.max(az, bz, cz) / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) { big.push(id); continue; } // huge sheets (the sea, the lawns) are tested for every query
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const k = i * 262144 + j;
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(id);
      }
    }
  });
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
  return grid.userData[KEY] ||= buildGroundIndex(grid);
}

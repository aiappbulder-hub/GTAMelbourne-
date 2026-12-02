import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Poly Haven CC0 street props (assets/props/, see CREDITS.md), lowest LOD: Outdoor Table Chair Set 01 (a table with two
// chairs), Standing Chalkboard 01 and Utility Box 02, decimated to ~5k / 0.8k / 1.3k triangles with a 512 px colour map
// each. Every prop is drawn instanced; placements are cut into CELL-metre cells so the frustum culls the far ones
// (cafe set 2 draws, chalkboard 2, utility box 1, per visible cell).
//   ?noprops  skips them (before/after comparisons)
const BASE = new URL('../assets/props/', import.meta.url).href;
const FILES = { cafe: 'cafe-set.glb', board: 'chalkboard.glb', box: 'utility-box.glb' };
const CELL = 300;
export const PROPS_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('noprops');
const _cache = new Map();

function loadProp(kind) {
  let p = _cache.get(kind);
  if (!p) {
    p = new GLTFLoader().loadAsync(BASE + FILES[kind]).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const parts = []; // { geo, mat }: one entry per material, node transforms baked into the geometry
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
        let part = parts.find((q) => q.src === o.material);
        if (!part) {
          const m = new THREE.MeshStandardNodeMaterial({ map: o.material.map, roughness: 0.75, metalness: 0.0 });
          part = { src: o.material, mat: m, geos: [] };
          parts.push(part);
        }
        part.geos.push(geo);
      });
      return parts.map((q) => ({ mat: q.mat, geo: mergeIndexed(q.geos) }));
    });
    _cache.set(kind, p);
  }
  return p;
}

// Merge geometries (quantised attributes are de-quantised first so they can be concatenated)
function mergeIndexed(geos) {
  const prep = geos.map((g) => {
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const a = g.getAttribute(name);
      if (!a) continue;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
      out.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
    out.setIndex(Array.from(g.index.array));
    return out;
  });
  if (prep.length === 1) return prep[0];
  let off = 0;
  const idx = [];
  const attrs = { position: [], normal: [], uv: [] };
  for (const g of prep) {
    for (const k of Object.keys(attrs)) attrs[k].push(g.getAttribute(k).array);
    for (const i of g.index.array) idx.push(i + off);
    off += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  for (const [k, arrs] of Object.entries(attrs)) {
    const n = arrs.reduce((s, a) => s + a.length, 0);
    const f = new Float32Array(n);
    let o = 0;
    for (const a of arrs) { f.set(a, o); o += a.length; }
    out.setAttribute(k, new THREE.BufferAttribute(f, prep[0].getAttribute(k).itemSize));
  }
  out.setIndex(idx);
  return out;
}

/**
 * Collect placements with add(kind, x, y, z, yaw, scale = 1) (kind 'cafe' | 'board' | 'box'), then commit(parent):
 * loads the models and adds the instanced meshes to `parent` once they arrive.
 */
export function createCafeProps() {
  const list = { cafe: [], board: [], box: [] };
  return {
    counts: () => ({ cafe: list.cafe.length, board: list.board.length, box: list.box.length }),
    add(kind, x, y, z, yaw, scale = 1) { list[kind].push([x, y, z, yaw, scale]); },
    async commit(parent) {
      if (!PROPS_ON) return;
      const group = new THREE.Group();
      group.name = 'CafeProps';
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      for (const kind of Object.keys(list)) {
        if (!list[kind].length) continue;
        let parts;
        try { parts = await loadProp(kind); } catch (e) { console.warn('cafe-props: ' + kind + ' failed to load', e); continue; }
        const cells = new Map();
        for (const it of list[kind]) {
          const key = Math.floor(it[0] / CELL) + ',' + Math.floor(it[2] / CELL);
          (cells.get(key) || cells.set(key, []).get(key)).push(it);
        }
        for (const items of cells.values()) {
          for (const { geo, mat } of parts) {
            const im = new THREE.InstancedMesh(geo, mat, items.length);
            items.forEach((it, i) => {
              p.set(it[0], it[1], it[2]); q.setFromAxisAngle(up, it[3]); s.setScalar(it[4]);
              im.setMatrixAt(i, m4.compose(p, q, s));
            });
            im.castShadow = false;
            im.receiveShadow = true;
            im.computeBoundingSphere();
            group.add(im);
          }
        }
      }
      parent.add(group);
    }
  };
}

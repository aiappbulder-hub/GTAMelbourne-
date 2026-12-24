import { POTATO } from './quality.js';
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
      return parts.map((q) => ({ name: q.src.name, mat: q.mat, geo: mergeIndexed(q.geos) }));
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

// Food and plates on the cafe tables (assets/props/food.glb, Poly Haven CC0). Loaded only once there are tables, instanced per
// FOOD_CELL-metre cell and dropped altogether past FOOD_SEE metres, where a croissant is under a pixel.
const FOOD_CELL = 40, FOOD_SEE = 55;
// what a table has: [food, x, z, yaw] from the table's centre (metres); food names are the GLB's mesh names
const SPREADS = [
  [['croissant', -0.14, 0.02, 0.6], ['croissant', -0.1, 0.1, 2.2], ['food_apple_01', 0.16, -0.08, 0]],
  [['carrot_cake', 0.0, 0.0, 0.3], ['food_apple_01', 0.19, 0.12, 1]],
  [['strawberry_chocolate_cake', -0.05, 0.02, 1.4], ['croissant', 0.19, -0.05, 4]],
  [['hamburger_buns', -0.15, -0.04, 0], ['hamburger_buns', 0.15, 0.06, 2], ['food_apple_01', 0.0, 0.14, 3]]
];
const PLATE_R = { croissant: 0.11, food_apple_01: 0, carrot_cake: 0.15, strawberry_chocolate_cake: 0.15, hamburger_buns: 0.09 };
async function addFood(parent, tables) {
  const [set, gltf] = await Promise.all([loadProp('cafe'), new GLTFLoader().loadAsync(BASE + 'food.glb')]);
  // the table's top, measured from the cafe set itself
  const table = set.find((q) => /table$/.test(q.name)) || set[set.length - 1];
  table.geo.computeBoundingBox();
  const top = table.geo.boundingBox.max.y, mid = table.geo.boundingBox.getCenter(new THREE.Vector3());
  const kinds = { plate: { geo: new THREE.CylinderGeometry(1, 0.8, 0.012, 20).translate(0, 0.006, 0), mat: new THREE.MeshStandardNodeMaterial({ color: 0xf1efe9, roughness: 0.3 }) } };
  gltf.scene.traverse((o) => { if (o.isMesh) kinds[o.name] = { geo: o.geometry, mat: new THREE.MeshStandardNodeMaterial({ map: o.material.map, roughness: 0.7 }) }; });
  const cells = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  tables.forEach(([x, y, z, yaw, scale], i) => {
    const key = Math.floor(x / FOOD_CELL) + ',' + Math.floor(z / FOOD_CELL);
    const cell = cells.get(key) || cells.set(key, { at: new THREE.Vector3(x, y, z), lists: {} }).get(key);
    const put = (kind, dx, dy, dz, turn, k) => {
      p.set(mid.x + dx, top + dy, mid.z + dz).multiplyScalar(scale).applyAxisAngle(up, yaw).add(s.set(x, y, z)).sub(cell.at);
      q.setFromAxisAngle(up, yaw + turn); s.set(k * scale, scale, k * scale);
      (cell.lists[kind] ||= []).push(new THREE.Matrix4().copy(m4.compose(p, q, s)));
    };
    for (const [kind, dx, dz, turn] of SPREADS[i % SPREADS.length]) {
      const r = PLATE_R[kind];
      if (r) put('plate', dx, 0.001, dz, 0, r);
      put(kind, dx, r ? 0.014 : 0.002, dz, turn, 1);
    }
  });
  for (const cell of cells.values()) {
    const near = new THREE.Group(), lod = new THREE.LOD();
    for (const [kind, list] of Object.entries(cell.lists)) {
      const im = new THREE.InstancedMesh(kinds[kind].geo, kinds[kind].mat, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.receiveShadow = true; im.computeBoundingSphere();
      near.add(im);
    }
    lod.position.copy(cell.at); lod.addLevel(near, 0); lod.addLevel(new THREE.Object3D(), FOOD_SEE);
    parent.add(lod);
  }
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
      if (POTATO) return; // (never drawn there, js/potato.js: not loaded either)
      if (!PROPS_ON) return;
      const group = new THREE.Group();
      group.name = 'CafeProps';
      if (list.cafe.length) addFood(group, list.cafe).catch((e) => console.warn('cafe-props: food failed to load', e));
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

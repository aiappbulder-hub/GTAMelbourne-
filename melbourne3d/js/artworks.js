// The City of Melbourne's real public artworks, fountains and monuments (js/artworks-data.js, built by
// tools/melbourne/build-artworks.mjs from City of Melbourne Open Data, CC BY 4.0), each drawn as a simple authored
// interpretation chosen by kind: bronze statue on a plinth, abstract sculpture (rings / stacked blocks / twisted column /
// arch, picked by a hash of the name), fountain, memorial obelisk on steps, pavement plaque disc.
// Cost: one InstancedMesh per variant (8 draw calls, one shared material), re-packed to the instances within DRAW_DIST
// every 0.5 s (no per-frame allocation). Statues, fountains and memorials are solid (circle-ish AABB colliders).
// A name label ("Burke and Wills Monument · Charles Summers, 1865") shows within 4 m of the player.
// Placement: snapped to terrain at runtime; an artwork that falls on a road is nudged onto the nearest footpath/park
// (blockAt), or skipped. ?noartworks turns it all off.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARTWORKS } from './artworks-data.js';
import { terrainHeight } from './terrain.js';
import { blockAt } from './city-config.js';
import { freewayClearance } from './freeway-footprint.js';
import { QUALITY } from './quality.js';

export const ARTWORKS_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('noartworks');
const DRAW_DIST = { low: 260, medium: 420, high: 650 }[QUALITY] ?? 420;
const LABEL_DIST = 4, SW_TOP = 0.22;
const VARIANTS = ['statue', 'rings', 'blocks', 'twist', 'arch', 'fountain', 'memorial', 'plaque'];
const PAINT = [[0.85, 0.15, 0.12], [0.95, 0.55, 0.1], [0.15, 0.35, 0.8], [0.1, 0.6, 0.55], [0.9, 0.9, 0.85], [0.95, 0.8, 0.15]];

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

// ---- geometry: parts merged into one vertex-coloured geometry per variant ----
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function part(geo, col, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  _m.compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = col[0]; c[i * 3 + 1] = col[1]; c[i * 3 + 2] = col[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const STONE = [0.5, 0.49, 0.46], STONE2 = [0.38, 0.38, 0.37], BRONZE = [0.2, 0.15, 0.09], STEEL = [0.72, 0.74, 0.76], BRASS = [0.7, 0.55, 0.2], WATER = [0.25, 0.45, 0.55];

function buildVariant(v) {
  const P = [];
  if (v === 'statue') {
    P.push(part(box(1.8, 0.35, 1.8), STONE2, 0, 0.175, 0), part(box(1.3, 1.5, 1.3), STONE, 0, 1.1, 0), part(box(1.5, 0.15, 1.5), STONE2, 0, 1.9, 0));
    P.push(part(box(0.22, 0.85, 0.3), BRONZE, -0.15, 2.4, 0), part(box(0.22, 0.85, 0.3), BRONZE, 0.15, 2.4, 0));
    P.push(part(cyl(0.3, 0.26, 0.8, 8), BRONZE, 0, 3.2, 0), part(new THREE.SphereGeometry(0.17, 8, 6), BRONZE, 0, 3.78, 0));
    P.push(part(box(0.12, 0.65, 0.14), BRONZE, -0.4, 3.2, 0, 0, 0, 0.18), part(box(0.12, 0.65, 0.14), BRONZE, 0.4, 3.3, 0.1, -0.5, 0, -0.15));
  } else if (v === 'rings') {
    P.push(part(box(0.9, 0.3, 0.9), STONE2, 0, 0.15, 0));
    for (let i = 0; i < 3; i++) P.push(part(new THREE.TorusGeometry(0.8 - i * 0.15, 0.07, 6, 24), STEEL, 0, 1.4 + i * 0.5, 0, i * 0.7, i * 1.1, 0.4));
  } else if (v === 'blocks') {
    P.push(part(box(0.9, 1.2, 0.9), [1, 1, 1], 0, 0.6, 0), part(box(0.8, 1.0, 0.8), [0.8, 0.8, 0.8], 0.25, 1.7, -0.1, 0, 0.5, 0), part(box(0.7, 0.9, 0.7), [1, 1, 1], -0.15, 2.65, 0.15, 0, 1.0, 0));
  } else if (v === 'twist') {
    P.push(part(box(0.8, 0.25, 0.8), STONE2, 0, 0.125, 0));
    for (let i = 0; i < 10; i++) P.push(part(box(0.5 - i * 0.02, 0.4, 0.22), STEEL, 0, 0.45 + i * 0.36, 0, 0, i * 0.3, 0));
  } else if (v === 'arch') {
    P.push(part(box(0.35, 3, 0.5), STEEL, -1.3, 1.5, 0), part(box(0.35, 3, 0.5), STEEL, 1.3, 1.5, 0), part(box(3.0, 0.4, 0.5), STEEL, 0, 3.0, 0));
    P.push(part(new THREE.TorusGeometry(0.9, 0.08, 6, 16, Math.PI), [0.9, 0.9, 0.9], 0, 3.2, 0));
  } else if (v === 'fountain') {
    P.push(part(cyl(1.7, 1.8, 0.5, 20), STONE, 0, 0.25, 0), part(cyl(1.5, 1.5, 0.05, 20), WATER, 0, 0.45, 0), part(cyl(0.22, 0.3, 1.5, 10), STONE2, 0, 1.1, 0), part(cyl(0.8, 0.3, 0.25, 14), STONE, 0, 1.9, 0), part(cyl(0.7, 0.7, 0.04, 14), WATER, 0, 2.0, 0), part(new THREE.SphereGeometry(0.12, 6, 5), STONE2, 0, 2.2, 0));
  } else if (v === 'memorial') {
    P.push(part(box(2.6, 0.2, 2.6), STONE2, 0, 0.1, 0), part(box(1.9, 0.2, 1.9), STONE, 0, 0.3, 0), part(box(1.2, 0.8, 1.2), STONE2, 0, 0.8, 0), part(cyl(0.18, 0.4, 3.8, 4), STONE, 0, 3.1, 0, 0, Math.PI / 4), part(cyl(0.001, 0.18, 0.4, 4), STONE, 0, 5.2, 0, 0, Math.PI / 4));
  } else { // plaque: a flat brass disc set in the pavement
    P.push(part(cyl(0.45, 0.45, 0.04, 14), BRASS, 0, 0.02, 0));
  }
  const g = mergeGeometries(P, false);
  g.computeBoundingSphere();
  return g;
}

// ---- footprint (half size, height) used for the colliders ----
const SOLID = { statue: [0.9, 4.0], rings: [0.5, 2.8], blocks: [0.55, 3.0], twist: [0.4, 4.0], arch: [1.5, 3.4], fountain: [1.8, 2.2], memorial: [1.3, 5.4] };
const VARIANT_OF = (a) => (a[3] === 0 ? 'statue' : a[3] === 2 ? 'fountain' : a[3] === 3 ? 'memorial' : a[3] === 4 ? 'plaque' : ['rings', 'blocks', 'twist', 'arch'][Math.floor(hash(a[0]) * 4)]);

function walkable(x, z) {
  const b = blockAt(x, z);
  if (!b || b.median) return false;
  for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) { const q = blockAt(x + dx, z + dz); if (!q || q.median) return false; }
  return freewayClearance(x, z, 4) >= 10;
}

export function createArtworks({ scene, colliders = [] } = {}) {
  if (!ARTWORKS_ON) return null;
  const list = []; // placed: { name, artist, year, x, z, y, variant }
  let skipped = 0, nudged = 0;
  const skippedNames = [];
  for (const a of ARTWORKS) {
    let [x, z] = [a[4], a[5]], ok = walkable(x, z);
    if (!ok) {
      for (let r = 1.5; r <= 14 && !ok; r += 1.5) for (let k = 0; k < 12 && !ok; k++) {
        const t = (k / 12) * Math.PI * 2, nx = a[4] + Math.cos(t) * r, nz = a[5] + Math.sin(t) * r;
        if (walkable(nx, nz)) { x = nx; z = nz; ok = true; nudged++; }
      }
    }
    if (!ok) { skipped++; skippedNames.push(a[0]); continue; }
    const b = blockAt(x, z), variant = VARIANT_OF(a);
    list.push({ name: a[0], artist: a[1], year: a[2], x, z, y: terrainHeight(x, z) + ((b?.park ?? 0) > 0.5 ? 0.04 : SW_TOP) + (variant === 'plaque' ? 0.005 : 0), variant, yaw: hash(a[0] + 'y') * Math.PI * 2, s: variant === 'statue' || variant === 'memorial' || variant === 'fountain' || variant === 'plaque' ? 1 : 0.8 + hash(a[0] + 's') * 0.55, tint: hash(a[0] + 't') });
  }
  // colliders
  const solid = [];
  for (const o of list) {
    const f = SOLID[o.variant];
    if (!f) continue;
    const h = f[0] * o.s, wide = o.variant === 'arch' ? Math.abs(Math.cos(o.yaw)) * h + Math.abs(Math.sin(o.yaw)) * 0.4 * o.s : h;
    const dz = o.variant === 'arch' ? Math.abs(Math.sin(o.yaw)) * h + Math.abs(Math.cos(o.yaw)) * 0.4 * o.s : h;
    solid.push({ minX: o.x - wide, maxX: o.x + wide, minZ: o.z - dz, maxZ: o.z + dz, maxY: o.y + f[1] * o.s, kind: 'artwork' });
  }
  colliders.push(...solid);

  // meshes
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
  const group = new THREE.Group();
  group.name = 'Artworks';
  const sets = {};
  let tris = 0;
  for (const v of VARIANTS) {
    const items = list.filter((o) => o.variant === v);
    if (!items.length) continue;
    const geo = buildVariant(v);
    tris += (geo.attributes.position.count / 3) | 0;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = 'Artwork_' + v;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    const mats = new Float32Array(items.length * 16), cols = new Float32Array(items.length * 3);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    items.forEach((o, i) => {
      m4.compose(pv.set(o.x, o.y, o.z), q.setFromAxisAngle(up, o.yaw), sv.set(o.s, o.s, o.s));
      m4.toArray(mats, i * 16);
      const c = v === 'blocks' ? PAINT[Math.floor(o.tint * PAINT.length)] : v === 'rings' || v === 'arch' ? [1, 1, 1].map((x, k) => (k === 2 ? 1 : 0.92 + o.tint * 0.1)) : [1, 1, 1];
      cols.set(c, i * 3);
    });
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    sets[v] = { mesh, items, mats, cols };
    group.add(mesh);
  }
  scene.add(group);

  // label
  let label = null, shown = null;
  if (typeof document !== 'undefined') {
    label = document.createElement('div');
    label.id = 'artwork-label';
    label.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);padding:6px 14px;background:rgba(10,12,16,0.72);color:#f2efe6;font:600 14px/1.3 system-ui,sans-serif;border:1px solid rgba(255,255,255,0.25);border-radius:6px;pointer-events:none;z-index:30;display:none;white-space:nowrap;text-shadow:0 1px 2px #000';
    document.body.appendChild(label);
  }

  let lastX = 1e9, lastZ = 1e9, acc = 99, visibleCount = 0;
  const repack = (px, pz) => {
    visibleCount = 0;
    for (const v in sets) {
      const s = sets[v];
      let n = 0;
      for (let i = 0; i < s.items.length; i++) {
        const o = s.items[i];
        if ((o.x - px) ** 2 + (o.z - pz) ** 2 > DRAW_DIST * DRAW_DIST) continue;
        s.mesh.instanceMatrix.array.set(s.mats.subarray(i * 16, i * 16 + 16), n * 16);
        s.mesh.instanceColor.array.set(s.cols.subarray(i * 3, i * 3 + 3), n * 3);
        n++;
      }
      s.mesh.count = n;
      s.mesh.instanceMatrix.needsUpdate = true;
      s.mesh.instanceColor.needsUpdate = true;
      visibleCount += n;
    }
    lastX = px; lastZ = pz;
  };
  let nearest = null, nearestD = Infinity;
  const nearestTo = (px, pz, py) => {
    nearest = null; nearestD = Infinity;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], d = Math.hypot(o.x - px, o.z - pz);
      if (d < nearestD && Math.abs(o.y - py) < 12) { nearestD = d; nearest = o; }
    }
  };
  /** Per frame: pos = the player's position. */
  const update = (pos, dt = 0.016) => {
    if (!pos) return;
    acc += dt;
    if (acc > 0.5 && (Math.abs(pos.x - lastX) > 15 || Math.abs(pos.z - lastZ) > 15 || visibleCount === 0 && lastX > 1e8)) { acc = 0; repack(pos.x, pos.z); }
    nearestTo(pos.x, pos.z, pos.y);
    const near = nearest && nearestD < LABEL_DIST ? nearest : null;
    if (near !== shown) {
      shown = near;
      if (label) {
        if (near) { label.textContent = near.name + (near.artist || near.year ? ' \u00b7 ' + [near.artist, near.year].filter(Boolean).join(', ') : ''); label.style.display = 'block'; } else label.style.display = 'none';
      }
    }
  };
  const debug = () => ({
    placed: list.length, skipped, nudged, skippedNames, visible: visibleCount, drawCalls: Object.keys(sets).length, triangles: tris, colliders: solid.length,
    labelShown: shown ? shown.name : null, nearest: nearest ? { name: nearest.name, artist: nearest.artist, year: nearest.year, x: nearest.x, z: nearest.z, d: +nearestD.toFixed(1) } : null,
    find: (s) => list.filter((o) => o.name.toLowerCase().includes(s.toLowerCase())), list
  });
  return { group, list, colliders: solid, update, debug };
}

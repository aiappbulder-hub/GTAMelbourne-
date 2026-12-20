// The City of Melbourne's real public artworks, fountains and monuments (js/artworks-data.js, built by
// tools/melbourne/build-artworks.mjs from City of Melbourne Open Data, CC BY 4.0), each drawn as a simple authored
// interpretation chosen by kind: bronze statue on a plinth, abstract sculpture (rings / stacked blocks / twisted column /
// arch, picked by a hash of the name), fountain, memorial obelisk on steps, pavement plaque disc.
// Cost: one InstancedMesh per variant (up to ~15 draw calls, 5 shared materials), re-packed to the instances within DRAW_DIST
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
const PAINT = [[0.85, 0.12, 0.1], [0.95, 0.75, 0.1], [0.95, 0.95, 0.92], [0.15, 0.35, 0.8], [0.1, 0.6, 0.55]];
const FIGURES = ['Male_Adult_03', 'Female_Adult_04', 'Male_Adult_04']; // Microsoft Rocketbox (MIT), baked to static bronze
const FIG_H = 2.0, FIG_SCALE = 1.5; // the plinth top, and the monumental scale of the figure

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
const cyl = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s);
const ball = (r) => new THREE.SphereGeometry(r, 16, 12);
const W = [1, 1, 1];
const STONE = [0.5, 0.49, 0.46], STONE2 = [0.38, 0.38, 0.37], BRONZE = [0.3, 0.27, 0.17], BRASS = [0.75, 0.6, 0.25], WATER = [0.25, 0.45, 0.55];

function helix(r, h, turns, phase, tube) {
  const pts = [];
  for (let i = 0; i <= 48; i++) { const t = i / 48, a = phase + t * turns * Math.PI * 2, k = r * (1 - 0.35 * t); pts.push(new THREE.Vector3(Math.cos(a) * k, 0.3 + t * h, Math.sin(a) * k)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, tube, 8);
}
function buildVariant(v) {
  const P = [];
  if (v === 'statue') { // the plinth (the figure is a separate baked bronze mesh standing on it)
    P.push(part(box(1.8, 0.35, 1.8), STONE2, 0, 0.175, 0), part(box(1.3, 1.5, 1.3), STONE, 0, 1.1, 0), part(box(1.5, 0.15, 1.5), STONE2, 0, 1.925, 0));
  } else if (v === 'rings') {
    P.push(part(cyl(0.45, 0.5, 0.2, 16), STONE2, 0, 0.1, 0));
    for (let i = 0; i < 3; i++) P.push(part(new THREE.TorusGeometry(0.85 - i * 0.14, 0.07, 12, 40), W, 0, 1.3 + i * 0.1, 0, i * 0.6 + 0.3, i * 1.0, 0.25 * i));
    P.push(part(cyl(0.05, 0.05, 1.2, 8), W, 0, 0.8, 0));
  } else if (v === 'arc') {
    P.push(part(new THREE.TorusGeometry(1.4, 0.1, 12, 40, Math.PI), W, 0, 0.2, 0, 0, 0, 0), part(new THREE.TorusGeometry(1.4, 0.1, 12, 40, Math.PI), W, 0, 0.2, 0, 0, 0.5, 0, 0.8, 0.8, 0.8), part(cyl(0.16, 0.2, 0.2, 10), STONE2, -1.4, 0.1, 0), part(cyl(0.16, 0.2, 0.2, 10), STONE2, 1.4, 0.1, 0));
  } else if (v === 'twist') {
    P.push(part(cyl(0.55, 0.6, 0.25, 16), STONE2, 0, 0.125, 0));
    for (let k = 0; k < 3; k++) P.push(part(helix(0.4, 3.4, 1.5, (k / 3) * Math.PI * 2, 0.11), W, 0, 0, 0));
  } else if (v === 'spheres') {
    P.push(part(cyl(0.5, 0.55, 0.2, 16), STONE2, 0, 0.1, 0), part(ball(0.7), W, 0, 0.95, 0), part(ball(0.5), W, 0.6, 1.9, 0.1), part(ball(0.38), W, -0.35, 2.55, -0.2), part(ball(0.28), W, 0.1, 3.15, 0.1));
  } else if (v === 'fountain') {
    P.push(part(cyl(1.7, 1.8, 0.5, 24), STONE, 0, 0.25, 0), part(cyl(1.5, 1.5, 0.05, 24), WATER, 0, 0.45, 0), part(cyl(0.22, 0.3, 1.5, 12), STONE2, 0, 1.1, 0), part(cyl(0.8, 0.3, 0.25, 16), STONE, 0, 1.9, 0), part(cyl(0.7, 0.7, 0.04, 16), WATER, 0, 2.0, 0), part(ball(0.12), STONE2, 0, 2.2, 0));
  } else if (v === 'memorial') {
    P.push(part(box(2.6, 0.2, 2.6), STONE2, 0, 0.1, 0), part(box(1.9, 0.2, 1.9), STONE, 0, 0.3, 0), part(box(1.2, 0.8, 1.2), STONE2, 0, 0.8, 0), part(cyl(0.18, 0.4, 3.8, 4), STONE, 0, 3.1, 0, 0, Math.PI / 4), part(cyl(0.001, 0.18, 0.4, 4), STONE, 0, 5.2, 0, 0, Math.PI / 4));
  } else if (v === 'post') { // hitching post / bollard: a short bronze post with a ring
    P.push(part(cyl(0.09, 0.11, 1.0, 10), BRONZE, 0, 0.5, 0), part(ball(0.12), BRONZE, 0, 1.05, 0), part(new THREE.TorusGeometry(0.1, 0.02, 6, 14), BRONZE, 0.12, 0.8, 0, 0, Math.PI / 2, 0));
  } else if (v === 'drinker') { // drinking fountain: a stone pedestal, a basin and a bronze spout
    P.push(part(box(0.5, 0.2, 0.5), STONE2, 0, 0.1, 0), part(cyl(0.16, 0.22, 0.75, 10), STONE, 0, 0.55, 0), part(cyl(0.34, 0.22, 0.14, 14), STONE, 0, 1.0, 0), part(cyl(0.27, 0.27, 0.03, 14), WATER, 0, 1.06, 0), part(cyl(0.025, 0.025, 0.28, 6), BRASS, 0, 1.22, 0));
  } else if (v === 'sundial') {
    P.push(part(cyl(0.3, 0.38, 0.2, 12), STONE2, 0, 0.1, 0), part(cyl(0.2, 0.26, 0.75, 12), STONE, 0, 0.58, 0), part(cyl(0.42, 0.42, 0.05, 20), BRASS, 0, 1.0, 0, 0.35, 0, 0), part(box(0.02, 0.3, 0.2), BRASS, 0, 1.12, 0.02, 0.35, 0, 0));
  } else if (v === 'bell') { // a pole with a bronze bell
    P.push(part(cyl(0.05, 0.07, 3.2, 8), STONE2, 0, 1.6, 0), part(cyl(0.12, 0.42, 0.55, 14), BRONZE, 0, 2.95, 0.4, 0, 0, 0), part(cyl(0.03, 0.03, 0.7, 6), STONE2, 0, 3.25, 0.2, Math.PI / 2, 0, 0), part(cyl(0.05, 0.07, 3.0, 8), STONE2, 0.9, 1.5, 0), part(cyl(0.1, 0.34, 0.45, 14), BRONZE, 0.9, 2.7, 0.35));
  } else { // plaque: a flat brass disc set in the pavement
    P.push(part(cyl(0.45, 0.45, 0.04, 16), BRASS, 0, 0.02, 0));
  }
  const g = mergeGeometries(P, false);
  g.computeBoundingSphere();
  return g;
}

// ---- real human figures: Rocketbox GLBs, arms lowered, skinning baked once into static geometry ----
const _v = new THREE.Vector3();
async function bakeFigure(loader, id) {
  const gl = await loader.loadAsync(new URL(`../assets/people/${id}.glb`, import.meta.url).href);
  const root = gl.scene;
  root.updateMatrixWorld(true);
  const bone = (n) => { let r = null; root.traverse((o) => { if (o.isBone && o.name === n) r = o; }); return r; };
  const wp = (o) => o.getWorldPosition(new THREE.Vector3());
  const aim = (b, child, target) => { // turn bone `b` so that b -> child points along `target`
    const dir = wp(child).sub(wp(b)).normalize(), qw = new THREE.Quaternion(), pq = new THREE.Quaternion();
    qw.setFromUnitVectors(dir, target.clone().normalize());
    b.getWorldQuaternion(pq); pq.premultiply(qw);
    b.parent.getWorldQuaternion(qw); b.quaternion.copy(qw.invert().multiply(pq));
    root.updateMatrixWorld(true);
  };
  for (const [sd, sx] of [['L', 1], ['R', -1]]) {
    const up = bone(`Bip01_${sd}_UpperArm`), fo = bone(`Bip01_${sd}_Forearm`), ha = bone(`Bip01_${sd}_Hand`);
    if (!up || !fo || !ha) continue;
    const out = Math.sign(wp(up).x - wp(bone('Bip01_Spine')?.parent || root).x) || sx;
    aim(up, fo, new THREE.Vector3(out * 0.18, -1, 0.05));
    aim(fo, ha, new THREE.Vector3(out * 0.08, -1, 0.35));
  }
  root.updateMatrixWorld(true);
  const geos = [];
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const n = o.geometry.attributes.position.count, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { o.getVertexPosition(i, _v); _v.applyMatrix4(o.matrixWorld); pos.set([_v.x, _v.y, _v.z], i * 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    geos.push(g);
  });
  const g = mergeGeometries(geos, false);
  g.computeBoundingBox();
  const bb = g.boundingBox, hgt = bb.max.y - bb.min.y;
  g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  g.scale(FIG_SCALE * 1.8 / hgt, FIG_SCALE * 1.8 / hgt, FIG_SCALE * 1.8 / hgt);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  root.traverse((o) => { o.geometry?.dispose?.(); });
  return g;
}

// ---- footprint (half size, height) used for the colliders ----
const SOLID = { statue: [0.9, 5.0], rings: [0.9, 2.2], arc: [1.5, 3.0], twist: [0.5, 3.8], spheres: [0.8, 3.4], fountain: [1.8, 2.2], memorial: [1.3, 5.4], post: [0.2, 1.1], drinker: [0.35, 1.3], sundial: [0.4, 1.2], bell: [0.9, 3.3] };
const ABSTRACT = ['rings', 'arc', 'twist', 'spheres'];
const STEEL_V = { rings: 1, arc: 1 }, PAINT_V = { twist: 1, spheres: 1 };
function VARIANT_OF(a) {
  const n = a[0].toLowerCase();
  if (a[3] === 4) return 'plaque';
  if (/sundial/.test(n)) return 'sundial';
  if (/bells?\b/.test(n)) return 'bell';
  if (/hitching post|bollard|\bpost\b/.test(n)) return 'post';
  if (/drinking fountain/.test(n)) return 'drinker';
  return a[3] === 0 ? 'statue' : a[3] === 2 ? 'fountain' : a[3] === 3 ? 'memorial' : ABSTRACT[Math.floor(hash(a[0]) * 4)];
}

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
    list.push({ name: a[0], artist: a[1], year: a[2], x, z, y: terrainHeight(x, z) + ((b?.park ?? 0) > 0.5 ? 0.04 : SW_TOP) + (variant === 'plaque' ? 0.005 : 0), variant, yaw: hash(a[0] + 'y') * Math.PI * 2, s: ABSTRACT.includes(variant) ? 0.8 + hash(a[0] + 's') * 0.55 : 1, tint: hash(a[0] + 't'), fig: Math.floor(hash(a[0] + 'f') * FIGURES.length) });
  }
  // colliders
  const solid = [];
  for (const o of list) {
    const f = SOLID[o.variant];
    if (!f) continue;
    const h = f[0] * o.s, wide = o.variant === 'arc' ? Math.abs(Math.cos(o.yaw)) * h + Math.abs(Math.sin(o.yaw)) * 0.4 * o.s : h;
    const dz = o.variant === 'arc' ? Math.abs(Math.sin(o.yaw)) * h + Math.abs(Math.cos(o.yaw)) * 0.4 * o.s : h;
    solid.push({ minX: o.x - wide, maxX: o.x + wide, minZ: o.z - dz, maxZ: o.z + dz, maxY: o.y + f[1] * o.s, kind: 'artwork' });
  }
  colliders.push(...solid);

  let lastX = 1e9;
  // meshes: one InstancedMesh per variant (and per figure model), four shared materials
  const mk = (o) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, ...o });
  const MATS = {
    stone: mk({ roughness: 0.8, metalness: 0.05 }),
    steel: mk({ roughness: 0.15, metalness: 1.0 }),       // polished stainless
    paint: mk({ roughness: 0.35, metalness: 0.15 }),       // painted steel, tinted per piece
    bronze: mk({ roughness: 0.4, metalness: 0.85 })
  };
  const figMat = new THREE.MeshStandardNodeMaterial({ color: 0x7d8a63, roughness: 0.35, metalness: 0.9 }); // dark bronze, a verdigris tint
  const matOf = (v) => (STEEL_V[v] ? MATS.steel : PAINT_V[v] ? MATS.paint : v === 'post' || v === 'bell' ? MATS.bronze : MATS.stone);
  const group = new THREE.Group();
  group.name = 'Artworks';
  const sets = {};
  let tris = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  const addSet = (key, geo, mat, items, yOff, tinted, scl = 1) => {
    if (!items.length) return;
    tris += geo.index ? (geo.index.count / 3) | 0 : (geo.attributes.position.count / 3) | 0;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = 'Artwork_' + key;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    const mats = new Float32Array(items.length * 16), cols = tinted ? new Float32Array(items.length * 3) : null;
    items.forEach((o, i) => {
      m4.compose(pv.set(o.x, o.y + yOff, o.z), q.setFromAxisAngle(up, o.yaw), sv.set(o.s * scl, o.s * scl, o.s * scl));
      m4.toArray(mats, i * 16);
      if (tinted) cols.set(PAINT_V[o.variant] ? PAINT[Math.floor(o.tint * PAINT.length)] : [1, 1, 1], i * 3);
    });
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tinted) { mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    sets[key] = { mesh, items, mats, cols };
    group.add(mesh);
    lastX = 1e9; // (repack on the next update)
  };
  for (const v of Object.keys(SOLID).concat(['plaque'])) addSet(v, buildVariant(v), matOf(v), list.filter((o) => o.variant === v), 0, !!PAINT_V[v]);
  scene.add(group);
  // the bronze figures, baked lazily: when the player first comes within 350 m of a statue
  const statues = list.filter((o) => o.variant === 'statue');
  let figState = statues.length ? 0 : 2; // 0 idle, 1 loading, 2 done
  const loadFigures = async () => {
    figState = 1;
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      for (let k = 0; k < FIGURES.length; k++) {
        const items = statues.filter((o) => o.fig === k);
        if (!items.length) continue;
        addSet('fig' + k, await bakeFigure(loader, FIGURES[k]), figMat, items, FIG_H, false);
      }
    } catch (e) { console.warn('artworks: figures failed', e); }
    figState = 2;
  };

  // label
  let label = null, shown = null;
  if (typeof document !== 'undefined') {
    label = document.createElement('div');
    label.id = 'artwork-label';
    label.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);padding:6px 14px;background:rgba(10,12,16,0.72);color:#f2efe6;font:600 14px/1.3 system-ui,sans-serif;border:1px solid rgba(255,255,255,0.25);border-radius:6px;pointer-events:none;z-index:30;display:none;white-space:nowrap;text-shadow:0 1px 2px #000';
    document.body.appendChild(label);
  }

  let lastZ = 1e9, acc = 99, visibleCount = 0;
  const repack = (px, pz) => {
    visibleCount = 0;
    for (const v in sets) {
      const s = sets[v];
      let n = 0;
      for (let i = 0; i < s.items.length; i++) {
        const o = s.items[i];
        if ((o.x - px) ** 2 + (o.z - pz) ** 2 > DRAW_DIST * DRAW_DIST) continue;
        s.mesh.instanceMatrix.array.set(s.mats.subarray(i * 16, i * 16 + 16), n * 16);
        if (s.cols) s.mesh.instanceColor.array.set(s.cols.subarray(i * 3, i * 3 + 3), n * 3);
        n++;
      }
      s.mesh.count = n;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.cols) s.mesh.instanceColor.needsUpdate = true;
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
    if (figState === 0 && acc > 0.4) { for (const o of statues) if ((o.x - pos.x) ** 2 + (o.z - pos.z) ** 2 < 350 * 350) { loadFigures(); break; } }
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
    placed: list.length, skipped, nudged, skippedNames, visible: visibleCount, drawCalls: Object.keys(sets).length, figures: Object.keys(sets).filter((k) => k.startsWith('fig')).length, figState, triangles: tris, colliders: solid.length,
    labelShown: shown ? shown.name : null, nearest: nearest ? { name: nearest.name, artist: nearest.artist, year: nearest.year, x: nearest.x, z: nearest.z, d: +nearestD.toFixed(1) } : null,
    find: (s) => list.filter((o) => o.name.toLowerCase().includes(s.toLowerCase())), list
  });
  return { group, list, colliders: solid, update, debug };
}

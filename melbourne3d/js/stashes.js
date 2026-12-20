// Hidden stashes: 50 dark canvas duffel bags of cash, tucked 3-8 m from 50 of the real public artworks (js/artworks.js),
// like GTA's hidden packages. Walk or ride into one (within 1.2 m) to take it: $500, a chime and a toast. 10 / 25 / 50
// found pay bonuses of $5,000 / $15,000 / $50,000. Collected ids are kept in the game save (missions.js, save.stashes),
// so they stay collected across reloads and "New game" clears them. ?nostashes turns it off.
// Cost: one InstancedMesh (vertex-coloured, ~1.1k triangles), only the bags within DRAW_DIST are packed, and only those
// within BOB_DIST are animated (a bob and a slow turn, with a small gold glint diamond floating over the bag). No
// per-frame allocation. Pickup is checked every frame against the nearest few (a plain distance loop over <= 50).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { blockAt } from './city-config.js';
import { freewayClearance } from './freeway-footprint.js';

export const STASHES_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('nostashes');
export const STASH_CFG = { count: 50, cash: 500, bonus: { 10: 5000, 25: 15000, 50: 50000 }, pickupR: 1.2, minR: 3, maxR: 8, drawDist: 90, bobDist: 45, scale: 1.4, glintY: 1.25 };

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
const money = (n) => `$${n.toLocaleString('en-AU')}`;

// ---- the bag: a rounded duffel on its side, 0.62 m long ----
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
function buildBag() {
  const CANVAS = [0.13, 0.14, 0.15], CANVAS2 = [0.2, 0.21, 0.2], WEBBING = [0.07, 0.07, 0.07], ZIP = [0.65, 0.62, 0.5], GOLD = [1, 0.82, 0.25], GREEN = [0.25, 0.55, 0.3];
  const P = [];
  // body: a capsule lying along X, a little flattened (squashed in z), sitting on the ground
  P.push(part(new THREE.CapsuleGeometry(0.17, 0.34, 6, 14), CANVAS, 0, 0.17, 0, 0, 0, Math.PI / 2, 1, 1, 0.82));
  // end panels (lighter canvas discs) and a base patch
  for (const s of [-1, 1]) P.push(part(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), CANVAS2, s * 0.335, 0.17, 0, 0, 0, Math.PI / 2, 1, 1, 0.8));
  // zip line along the top, with a brass pull
  P.push(part(new THREE.BoxGeometry(0.5, 0.012, 0.016), ZIP, 0, 0.343, 0));
  P.push(part(new THREE.BoxGeometry(0.03, 0.02, 0.03), ZIP, 0.24, 0.35, 0));
  // two grab handles: webbing arches over the top, mounted either side of the zip
  for (const dx of [-0.11, 0.11]) P.push(part(new THREE.TorusGeometry(0.075, 0.012, 6, 14, Math.PI), WEBBING, dx, 0.33, 0, 0, Math.PI / 2, 0));
  // the shoulder strap: a band round the body and a loop standing off the side
  P.push(part(new THREE.TorusGeometry(0.15, 0.01, 6, 16), WEBBING, 0.0, 0.17, 0, 0, Math.PI / 2, 0, 1, 1.0, 1.15));
  P.push(part(new THREE.TorusGeometry(0.2, 0.012, 6, 20, Math.PI * 1.15), WEBBING, 0, 0.3, 0.13, 0, 0, 0.3, 1.7, 0.6, 1));
  // a cash corner peeking from the zip, and the glint diamond floating above
  P.push(part(new THREE.BoxGeometry(0.07, 0.01, 0.04), GREEN, -0.18, 0.348, 0.012, 0, 0.4, 0.1));
  const g = mergeGeometries(P, false);
  g.computeBoundingSphere();
  return g;
}

// a short two-note chime (no sample files: a pair of oscillators)
let _ac = null;
function chime(big = false) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    _ac = _ac || new AC();
    if (_ac.state === 'suspended') _ac.resume();
    const t0 = _ac.currentTime, notes = big ? [660, 880, 1320] : [880, 1320];
    notes.forEach((f, i) => {
      const o = _ac.createOscillator(), g = _ac.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + i * 0.09 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 0.35);
      o.connect(g).connect(_ac.destination);
      o.start(t0 + i * 0.09); o.stop(t0 + i * 0.09 + 0.4);
    });
  } catch { /* audio unavailable */ }
}

function walkable(x, z) {
  const b = blockAt(x, z);
  if (!b || b.median) return false;
  for (const [dx, dz] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) { const q = blockAt(x + dx, z + dz); if (!q || q.median) return false; }
  return freewayClearance(x, z, 4) >= 10;
}

export function createStashes({ scene, artworks, missionSystem, controllerManager, colliders = [], trees = null }) {
  if (!STASHES_ON || !artworks?.list?.length) return null;
  const C = STASH_CFG;
  const works = artworks.list;

  // 1. choose the artworks: farthest-point sampling, so the 50 spread over the whole map (deterministic: the same
  //    list order and a fixed first pick)
  const chosen = [];
  let first = 0;
  for (let i = 1; i < works.length; i++) if (works[i].name + works[i].x < works[first].name + works[first].x) first = i;
  const dmin = new Float64Array(works.length).fill(Infinity);
  let cur = first;
  while (chosen.length < Math.min(C.count * 2, works.length)) { // (2x: spares, in case a spot can't be found)
    chosen.push(cur);
    let best = -1, bd = -1;
    for (let i = 0; i < works.length; i++) {
      dmin[i] = Math.min(dmin[i], (works[i].x - works[cur].x) ** 2 + (works[i].z - works[cur].z) ** 2);
      if (dmin[i] > bd) { bd = dmin[i]; best = i; }
    }
    if (best < 0 || bd <= 0) break;
    cur = best;
  }

  // 2. a spot 3-8 m from each: walkable ground, clear of buildings, preferring beside a tree or tucked behind the plinth
  const blocked = (x, z) => {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.obb || c.minX === undefined) continue;
      if (x > c.minX - 0.6 && x < c.maxX + 0.6 && z > c.minZ - 0.6 && z < c.maxZ + 0.6) return true;
    }
    return false;
  };
  const treeNear = (x, z) => {
    if (!trees) return false;
    for (let i = 0; i < trees.length; i += 2) {
      const dx = trees[i] - x; if (dx > 2.2 || dx < -2.2) continue;
      const dz = trees[i + 1] - z; if (dx * dx + dz * dz < 2.2 * 2.2 && dx * dx + dz * dz > 0.5) return true;
    }
    return false;
  };
  const items = [];
  for (const wi of chosen) {
    if (items.length >= C.count) break;
    const w = works[wi];
    let best = null, bs = -1;
    for (let k = 0; k < 20; k++) {
      const a = hash(w.name + 'a' + k) * Math.PI * 2, r = C.minR + hash(w.name + 'r' + k) * (C.maxR - C.minR);
      const x = w.x + Math.cos(a) * r, z = w.z + Math.sin(a) * r;
      if (!walkable(x, z) || blocked(x, z)) continue;
      const bk = blockAt(x, z);
      let s = 1 + hash(w.name + 's' + k) * 0.3 + (treeNear(x, z) ? 2 : 0);
      if (works.some((o) => o !== w && (o.x - x) ** 2 + (o.z - z) ** 2 < 4)) s -= 5; // not on top of another work
      if (s > bs) { bs = s; best = { x, z, y: terrainHeight(x, z) + ((bk?.park ?? 0) > 0.5 ? 0.04 : 0.22) }; }
    }
    if (!best) continue;
    items.push({ id: items.length, work: w.name, x: best.x, z: best.z, y: best.y, yaw: hash(w.name + 'yaw') * Math.PI * 2, ph: hash(w.name + 'ph') * 6.28, got: false });
  }
  const total = items.length;
  const saved = new Set(missionSystem?.stashes || []);
  const key = (it) => it.work; // (stable across rebuilds)
  items.forEach((it) => { it.key = key(it); it.got = saved.has(it.key); });

  // 3. the mesh
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  const mesh = new THREE.InstancedMesh(buildBag(), mat, Math.max(1, total));
  mesh.name = 'Stashes';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  // the glint: a glowing gold diamond floating over each bag, unlit so it reads (and blooms) from a distance
  const glint = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22).scale(0.75, 1.3, 0.75),
    new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(2.6, 1.55, 0.12), fog: false }), Math.max(1, total));
  glint.name = 'StashGlints';
  glint.frustumCulled = false;
  glint.matrixAutoUpdate = false;
  glint.count = 0;
  glint.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(glint);
  const garr = glint.instanceMatrix.array;

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3(C.scale, C.scale, C.scale), one = new THREE.Vector3(1, 1, 1);
  const arr = mesh.instanceMatrix.array;
  let t = 0, visible = 0, nearest = null, nearestD = Infinity, collected = items.filter((i) => i.got).length;

  // progress line in the Jobs popover (an existing panel)
  let line = null;
  if (typeof document !== 'undefined') {
    const pop = document.getElementById('teleport-popover');
    if (pop) {
      line = document.createElement('div');
      line.className = 'pop-sub';
      line.id = 'stash-progress';
      line.style.cssText = 'padding:6px 12px;opacity:.85';
      pop.append(line);
    }
  }
  const showLine = () => { if (line) line.textContent = `Stashes ${collected}/${total}`; };
  showLine();

  // toast
  let toastEl = null, toastT = 0;
  const toast = (text, sub = '') => {
    if (typeof document === 'undefined') return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'stash-toast';
      toastEl.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:45;padding:9px 18px;background:rgba(10,12,16,.82);color:#f4f1e6;font:700 17px/1.3 system-ui,sans-serif;border:1px solid #d9a441;border-radius:8px;text-align:center;pointer-events:none;text-shadow:0 1px 2px #000;display:none';
      document.body.append(toastEl);
    }
    toastEl.textContent = '';
    toastEl.append(text);
    if (sub) { const s = document.createElement('div'); s.style.cssText = 'font:500 13px system-ui;color:#8ee07a;margin-top:2px'; s.textContent = sub; toastEl.append(s); }
    toastEl.style.display = 'block';
    toastT = 4;
  };
  let bonusToast = null, bonusT = 0;

  const collect = (it) => {
    it.got = true; collected++;
    missionSystem?.collectStash?.(it.key);
    missionSystem?.addMoney?.(C.cash);
    const bonus = C.bonus[collected] || 0;
    if (bonus) { missionSystem?.addMoney?.(bonus); bonusToast = `Stash bonus: ${collected} found \u00b7 ${money(bonus)}`; bonusT = 2.2; }
    chime(!!bonus);
    toast(`Stash ${collected}/${total} \u00b7 ${money(C.cash)} \u00b7 near ${it.work}`);
    showLine();
  };

  const update = (dt) => {
    t += dt;
    if (toastT > 0) {
      toastT -= dt;
      if (bonusT > 0 && (bonusT -= dt) <= 0 && bonusToast) { toast(bonusToast); bonusToast = null; }
      else if (toastT <= 0 && toastEl) toastEl.style.display = 'none';
    }
    const mode = controllerManager?.activeMode;
    const ent = mode === 'person' || mode === 'cyclist' ? controllerManager.getActiveEntity?.() : null;
    const pos = ent?.position || controllerManager?.entities?.person?.position;
    if (!pos) return;
    visible = 0; nearest = null; nearestD = Infinity;
    const R2 = C.pickupR * C.pickupR, D2 = C.drawDist * C.drawDist, B2 = C.bobDist * C.bobDist;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.got) continue;
      const dx = it.x - pos.x, dz = it.z - pos.z, d2 = dx * dx + dz * dz;
      if (d2 < nearestD * nearestD) { nearestD = Math.sqrt(d2); nearest = it; }
      if (d2 > D2) continue;
      if (ent && d2 < R2 && Math.abs(it.y - pos.y) < 2.5) { collect(it); continue; }
      const near = d2 < B2;
      const bob = near ? 0.05 + Math.sin(t * 2.2 + it.ph) * 0.05 : 0;
      q.setFromAxisAngle(up, it.yaw + (near ? t * 0.6 : 0));
      m4.compose(pv.set(it.x, it.y + bob, it.z), q, sv);
      m4.toArray(arr, visible * 16);
      q.setFromAxisAngle(up, t * 1.8 + it.ph);
      m4.compose(pv.set(it.x, it.y + C.glintY + Math.sin(t * 2.2 + it.ph) * 0.08, it.z), q, one);
      m4.toArray(garr, visible * 16);
      visible++;
    }
    mesh.count = visible; glint.count = visible;
    mesh.instanceMatrix.needsUpdate = true; glint.instanceMatrix.needsUpdate = true;
  };

  const debug = () => ({
    total, collected, visible,
    nearest: nearest ? { id: nearest.id, work: nearest.work, x: nearest.x, z: nearest.z, y: nearest.y, d: +nearestD.toFixed(1) } : null,
    items: items.map((i) => ({ id: i.id, work: i.work, x: i.x, z: i.z, y: i.y, got: i.got }))
  });
  const resetAll = () => {
    missionSystem?.resetStashes?.();
    items.forEach((i) => { i.got = false; });
    collected = 0;
    showLine();
  };
  return { mesh, items, update, debug, resetAll };
}

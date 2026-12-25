// js/jetski.js: jetskis to ride on the Yarra, the harbour and the bay. Moored in pairs at floating pontoons (SPOTS: Southbank,
// Birrarung Marr, Docklands, St Kilda pier) with a hire sign on the quay above; F / the prompt / gamepad B gets on and off, from the
// quay, the pontoon or the water. It planes, leans into turns, skips over the chop and leaps off the wakes of the ferries and
// the two NPC riders off St Kilda, and bounces off banks, bridge piers, pontoons and boats. js/swim.js has the water and spray.
// The mode is 'jetski' (controllers.js); the model is one mesh and its handlebars, vertex coloured, shared by them all.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, texture, uv, vec4 } from 'three/tsl';
import { waterAt, beachAt, edgeNear, WL } from './waterways.js';
import { buildingContact, collisionBody } from './controllers.js';
import { getIslandBoundsAtZ } from './city-config.js';
import { poseBikeRider, rigOf, releaseBikeRider } from './bicycle-rider.js';
import { settings } from './settings.js';

export const JETSKI = { top: 31, reverse: 4, accel: 13, turn: 1.75, reach: 4.6, quayReach: 8.5, show: 260 };
// (a point on the bank near which the pontoon floats, the nearest edge is found from it; or `at`, out on the water)
export const SPOTS = [
  { id: 'southbank', name: 'Southbank', x: -330, z: 440 },
  { id: 'birrarung', name: 'Birrarung Marr', x: 190, z: 440 },
  { id: 'docklands', name: 'Docklands', x: -1830, z: -260 },
  { id: 'stkilda', name: 'St Kilda Pier', at: [-1700.7, 5212.5], heading: -1.726, sign: [-1700.45, 1.1, 5210.9, 2.986] }
];
const PAINTS = [[0xe8481c, 0xf4f5f5], [0x1386d8, 0xf4f5f5], [0xb7e01d, 0x1b1d20], [0xf2c21a, 0x1b1d20]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The chop: what the hull rides over (the drawn water is flat). Small on the river, a proper swell out in the bay */
const chop = (x, z, t, bay) => (bay ? 0.32 : 0.12) * (Math.sin(x * 0.19 + t * 1.3) * 0.5 + Math.sin(z * 0.27 - t * 1.7 + x * 0.05) * 0.35 + Math.sin((x + z) * 0.55 + t * 2.3) * 0.15);

// --- the model ---------------------------------------------------------------------------------------------------------------
// Lofts: cross sections (x, y) of the right half, mirrored; `bands` colours runs of the profile, each smooth in itself
function loft(sections, bands, caps = null) {
  const pos = [], idx = [], col = [], C = new THREE.Color();
  for (const [j0, j1, hex] of bands) for (const s of [1, -1]) {
    const base = pos.length / 3, n = j1 - j0 + 1;
    C.setHex(hex);
    for (const { z, p } of sections) for (let j = j0; j <= j1; j++) { pos.push(p[j][0] * s, p[j][1], z + (p[j][2] || 0)); col.push(C.r, C.g, C.b); }
    for (let i = 0; i + 1 < sections.length; i++) for (let j = 0; j + 1 < n; j++) {
      const a = base + i * n + j, b = a + 1, c = a + n, d = c + 1;
      if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  if (caps !== null) for (const end of [0, sections.length - 1]) {
    C.setHex(caps);
    const { z, p } = sections[end], base = pos.length / 3, ring = [...p.map((q) => [q[0], q[1], z + (q[2] || 0)]), ...p.slice().reverse().map((q) => [-q[0], q[1], z + (q[2] || 0)])];
    for (const q of ring) { pos.push(...q); col.push(C.r, C.g, C.b); }
    for (let i = 1; i + 1 < ring.length; i++) end ? idx.push(base, base + i, base + i + 1) : idx.push(base, base + i + 1, base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}
function tint(g, hex) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, c = new Float32Array(n * 3), C = new THREE.Color(hex);
  for (let i = 0; i < n; i++) c.set([C.r, C.g, C.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const box = (w, h, l, x, y, z, hex, rx = 0) => tint(new THREE.BoxGeometry(w, h, l).rotateX(rx).translate(x, y, z), hex);
const bar = (a, b, r, hex, seg = 7) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A); return tint(new THREE.CylinderGeometry(r, r, d.length(), seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), hex); };
const DARK = 0x16181b, SEAT = 0x25272b, GREY = 0x6d7378;

/** Bow toward +z, y = 0 at the waterline, 3.3 m long. Returns { body, bars } geometries */
export function buildJetski([paint, second]) {
  const parts = [];
  // the hull: a V bottom, the chine, a rubber bumper, the deck's edge, down into the footwells
  const H = [[-1.62, 0.5, 0], [-1.3, 0.54, 0], [-0.4, 0.57, 0], [0.4, 0.56, 0.01], [0.95, 0.47, 0.06], [1.3, 0.33, 0.14], [1.55, 0.17, 0.25], [1.68, 0.05, 0.34]];
  parts.push(loft(H.map(([z, w, r]) => ({ z, p: [
    [0, -0.27 + r * 1.1], [w * 0.82, -0.1 + r], [w, 0.02 + r], [w * 1.04, 0.1 + r], [w * 1.04, 0.17 + r], [w * 0.98, 0.3 + r * 0.9], [w * 0.86, 0.36 + r * 0.8], [w * 0.74, z < 0.9 ? 0.21 : 0.37 + r * 0.7], [w * 0.3, z < 0.9 ? 0.21 : 0.42 + r * 0.7]] })),
  [[0, 1, second], [1, 3, paint], [3, 4, DARK], [4, 6, paint], [6, 8, 0x2b2e33]], DARK));
  // the pod: the engine cover under the seat, swelling forward into the bonnet
  const P = [[-1.42, 0.17, 0.5, 0.34], [-1.1, 0.24, 0.62, 0.4], [-0.6, 0.25, 0.66, 0.42], [-0.05, 0.25, 0.64, 0.42], [0.25, 0.29, 0.72, 0.5], [0.55, 0.37, 0.84, 0.56], [0.9, 0.36, 0.78, 0.54], [1.25, 0.24, 0.66, 0.5], [1.52, 0.08, 0.56, 0.48]];
  parts.push(loft(P.map(([z, w, h, m]) => ({ z, p: [[w * 1.05, 0.18], [w * 1.08, m * 0.8], [w, m], [w * 0.8, h - 0.05], [w * 0.4, h], [0, h + 0.015]] })), [[0, 1, second], [1, 3, paint], [3, 5, z0(paint)]], paint));
  // the seat: two steps, the rider's lower than the passenger's
  parts.push(loft([[-1.38, 0.12, 0.66], [-1.25, 0.18, 0.78], [-0.85, 0.19, 0.8], [-0.7, 0.185, 0.73], [-0.3, 0.18, 0.7], [0.1, 0.16, 0.73], [0.24, 0.1, 0.78]].map(([z, w, h]) => ({ z, p: [[w, 0.55], [w * 1.08, h - 0.07], [w * 0.85, h - 0.012], [w * 0.4, h], [0, h]] })), [[0, 1, DARK], [1, 4, SEAT]], DARK));
  // bonnet stripe, side flashes, intakes, console, screen, mirrors
  for (const s of [-1, 1]) {
    parts.push(box(0.02, 0.06, 1.0, s * 0.585, 0.235, -0.45, second), box(0.018, 0.05, 0.6, s * 0.572, 0.245, 0.35, DARK));
    parts.push(box(0.05, 0.09, 0.34, s * 0.375, 0.6, 0.62, DARK, 0.12), box(0.04, 0.018, 0.52, s * 0.41, 0.222, 0.2, GREY), box(0.22, 0.02, 1.35, s * 0.4, 0.222, -0.55, 0x3a3e44));
    parts.push(bar([s * 0.3, 0.8, 0.66], [s * 0.42, 0.93, 0.6], 0.018, DARK), box(0.17, 0.09, 0.05, s * 0.47, 0.95, 0.6, paint), box(0.14, 0.066, 0.01, s * 0.47, 0.95, 0.572, 0xbfd0da));
  }
  parts.push(box(0.12, 0.012, 0.75, 0, 0.8, 0.95, second, 0.3));
  parts.push(tint(new THREE.CylinderGeometry(0.2, 0.25, 0.2, 10, 1).scale(1, 1, 0.75).rotateX(-0.5).translate(0, 0.9, 0.5), DARK), box(0.2, 0.012, 0.13, 0, 1.005, 0.42, 0x3fd0ff, -0.55));
  // grab rail, boarding deck, the jet's nozzle, a tow eye, the pole flag
  parts.push(bar([-0.2, 0.62, -1.4], [-0.2, 0.86, -1.52], 0.018, GREY), bar([0.2, 0.62, -1.4], [0.2, 0.86, -1.52], 0.018, GREY), bar([-0.2, 0.86, -1.52], [0.2, 0.86, -1.52], 0.02, GREY));
  parts.push(box(0.86, 0.035, 0.34, 0, 0.23, -1.55, 0x33373c), tint(new THREE.CylinderGeometry(0.1, 0.13, 0.3, 10).rotateX(Math.PI / 2).translate(0, -0.05, -1.7), GREY), tint(new THREE.TorusGeometry(0.05, 0.014, 5, 10).translate(0, 0.42, 1.63), GREY));
  const body = mergeGeometries(parts);
  const g = [bar([0, -0.12, 0.05], [0, 0.06, 0], 0.045, DARK), bar([-0.2, 0.08, 0], [0.2, 0.08, 0], 0.024, DARK), box(0.2, 0.07, 0.1, 0, 0.09, 0.0, second)];
  for (const s of [-1, 1]) g.push(bar([s * 0.18, 0.08, 0], [s * 0.42, 0.1, -0.07], 0.024, DARK), bar([s * 0.28, 0.092, -0.03], [s * 0.42, 0.1, -0.07], 0.032, 0x34373c), bar([s * 0.24, 0.1, 0.05], [s * 0.38, 0.11, 0.02], 0.008, GREY, 5));
  return { body, bars: mergeGeometries(g) };
}
function z0(hex) { return new THREE.Color(hex).multiplyScalar(0.86).getHex(); }

/** A rider for the NPC skis, in one piece with the hull (they are never close up) */
function riderGeometry(vest, skin, shorts) {
  const j = (a, b, r, c) => bar(a, b, r, c, 7), p = [];
  p.push(tint(new THREE.CapsuleGeometry(0.17, 0.36, 3, 9).scale(1.15, 1, 0.8).rotateX(0.35).translate(0, 1.12, -0.2), vest), tint(new THREE.SphereGeometry(0.115, 10, 8).scale(0.9, 1.1, 1).translate(0, 1.62, 0.0), skin), tint(new THREE.SphereGeometry(0.122, 9, 6, 0, 6.3, 0, 1.5).translate(0, 1.64, -0.015), 0x2a1c12), j([0, 1.4, -0.08], [0, 1.55, -0.03], 0.05, skin));
  for (const s of [-1, 1]) p.push(j([s * 0.2, 1.34, -0.1], [s * 0.34, 1.12, 0.12], 0.05, skin), j([s * 0.34, 1.12, 0.12], [s * 0.36, 1.05, 0.38], 0.042, skin), j([s * 0.1, 0.84, -0.3], [s * 0.3, 0.72, 0.18], 0.085, shorts), j([s * 0.3, 0.72, 0.18], [s * 0.38, 0.3, 0.1], 0.055, skin), box(0.1, 0.07, 0.25, s * 0.38, 0.26, 0.16, skin));
  return mergeGeometries(p);
}

// --- the foam trail: one strip of quads behind a moving ski, widening and fading -------------------------------------------
const TRAIL = 44;
function makeTrail(scene, light) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 420; i++) { const e = Math.random(), x = e < 0.55 ? (Math.random() < 0.5 ? 5 + Math.random() * 9 : 50 + Math.random() * 9) : Math.random() * 64; g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.4})`; g.beginPath(); g.arc(x, Math.random() * 128, 0.8 + Math.random() * 2.6, 0, 7); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const geo = new THREE.BufferGeometry(), dyn = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
  const P = dyn(new Float32Array(TRAIL * 6), 3), U = dyn(new Float32Array(TRAIL * 4), 2), F = dyn(new Float32Array(TRAIL * 2), 1), idx = [];
  for (let i = 0; i + 1 < TRAIL; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  geo.setAttribute('position', P); geo.setAttribute('uv', U); geo.setAttribute('aFade', F); geo.setIndex(idx);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.colorNode = vec4(light, light, light, texture(tex, uv()).a.mul(attribute('aFade', 'float')));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; mesh.name = 'JetskiTrail';
  scene.add(mesh);
  const pts = []; // newest first: { x, z, h, v, age, len }
  let len = 0;
  return {
    pts,
    update(dt, x, z, h, v, w, wet) {
      for (const q of pts) q.age += dt;
      while (pts.length && pts[pts.length - 1].age > 4.2) pts.pop();
      const a = pts[0];
      if (wet && v > 2 && (!a || Math.hypot(a.x - x, a.z - z) > 1.5 + v * 0.06)) { len += a ? Math.hypot(a.x - x, a.z - z) : 0; pts.unshift({ x, z, h, v, age: 0, len }); if (pts.length > TRAIL - 1) pts.pop(); }
      mesh.visible = pts.length > 1;
      if (!mesh.visible) return;
      const p = P.array, u = U.array, f = F.array;
      for (let i = 0; i < TRAIL; i++) {
        const q = pts[Math.min(i, pts.length - 1)], k = q.age / 4.2, half = 0.45 + q.age * (0.35 + q.v * 0.028), rx = Math.cos(q.h), rz = -Math.sin(q.h);
        p[i * 6] = q.x + rx * half; p[i * 6 + 1] = w + 0.05; p[i * 6 + 2] = q.z + rz * half;
        p[i * 6 + 3] = q.x - rx * half; p[i * 6 + 4] = w + 0.05; p[i * 6 + 5] = q.z - rz * half;
        u[i * 4] = 0; u[i * 4 + 2] = 1; u[i * 4 + 1] = u[i * 4 + 3] = q.len * 0.16;
        f[i * 2] = f[i * 2 + 1] = Math.min(1, q.v / 9) * (1 - k) * 0.95;
      }
      P.needsUpdate = U.needsUpdate = F.needsUpdate = true;
    }
  };
}

// --- the game ------------------------------------------------------------------------------------------------------------------------
export function createJetskis({ scene, controllerManager: cm, swim, selectMode, mapSystem, getGameplay, getBoats, getAudio }) {
  const { fx } = swim;
  let mat = null, trail = null, clock = 0;
  const geos = new Map();
  const skis = []; // { x, z, h, y, home, paint, obj, bars, v }
  const pontoons = [];
  const say = (s, n = 3) => window.__city?.missionSystem?.sub?.(s, n) ?? getGameplay()?.sayHint?.(s);

  for (const s of SPOTS) {
    let e = null, x, z, h;
    if (s.at) { [x, z] = s.at; h = s.heading; } else {
      e = edgeNear(s.x, s.z, 90);
      if (!e) continue;
      x = e.x - e.nx * 1.9; z = e.z - e.nz * 1.9; h = Math.atan2(-e.nz, e.nx); // (along the bank)
    }
    const fxd = Math.sin(h), fzd = Math.cos(h), P = { id: s.id, name: s.name, x, z, h, e, sign: s.sign, mesh: null, sx: fxd, sz: fzd, half: [1.1, 4.4] };
    pontoons.push(P);
    // a pair on the river side of the pontoon, bows along it
    const rx = e ? -e.nx : Math.cos(h), rz = e ? -e.nz : -Math.sin(h);
    for (const k of [-1, 1]) skis.push({ home: [x + rx * 2.15 + fxd * k * 2.2, z + rz * 2.15 + fzd * k * 2.2, h], paint: skis.length % PAINTS.length, spot: P, v: 0, x: 0, z: 0, h: 0, y: WL, obj: null, away: 0, ph: skis.length * 1.7 });
  }
  for (const k of skis) [k.x, k.z, k.h] = k.home;
  /** On the pontoon's deck? (ground for whoever is down there, not for people on the quay) */
  const onPontoon = (x, z, grow = 0) => { for (const p of pontoons) { const dx = x - p.x, dz = z - p.z; if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue; if (Math.abs(dx * p.sx + dz * p.sz) < p.half[1] + grow && Math.abs(dx * p.sz - dz * p.sx) < p.half[0] + grow) return p; } return null; };
  cm.extraGround.push((x, z, mode, y) => (y !== undefined && onPontoon(x, z) && y < WL + 6.5 && (y < -0.9 || waterAt(x, z) !== null) ? WL + 0.42 : null));
  mapSystem?.addBlipSource?.(() => pontoons.map((p) => ({ x: p.x, z: p.z, kind: 'pickup', color: '#35c8f0', icon: 'J', label: `Jetskis, ${p.name}`, size: 6 })));

  const material = () => (mat ||= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.08, side: THREE.DoubleSide }));
  function model(paint, extra = null) {
    let g = geos.get(paint);
    if (!g) geos.set(paint, (g = buildJetski(PAINTS[paint])));
    const obj = new THREE.Group(), bars = new THREE.Mesh(g.bars, material());
    obj.name = 'Jetski';
    obj.add(new THREE.Mesh(extra ? mergeGeometries([g.body, extra]) : g.body, material()), bars);
    bars.position.set(0, 0.97, 0.38); bars.rotation.x = -0.25;
    obj.rotation.order = 'YXZ'; obj.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    obj.userData.bars = bars;
    return obj;
  }
  function buildPontoon(p) {
    const parts = [box(2.2, 0.16, 8.8, 0, 0.34, 0, 0x8d7355)];
    for (let z = -4.2; z <= 4.2; z += 0.6) parts.push(box(2.16, 0.012, 0.05, 0, 0.424, z, 0x5e4a35));
    for (const x of [-0.8, 0.8]) parts.push(box(0.5, 0.5, 8.4, x, 0.02, 0, 0x3b4046));
    for (const z of [-3.9, 3.9]) for (const x of [-0.95, 0.95]) parts.push(tint(new THREE.CylinderGeometry(0.07, 0.09, 0.34, 7).translate(x, 0.58, z), 0xd7dade));
    if (p.e) { // the ladder up the quay, on the bank's side
      const s = Math.sign(p.e.nx * Math.cos(p.h) - p.e.nz * Math.sin(p.h)) || 1;
      for (const z of [-0.26, 0.26]) parts.push(box(0.06, 5.4, 0.06, s * 1.78, 2.6, z, 0xe2b21c));
      for (let y = 0.4; y < 4.6; y += 0.32) parts.push(box(0.045, 0.045, 0.5, s * 1.78, y, 0, 0xe2b21c));
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(mergeGeometries(parts), material()));
    g.position.set(p.x, WL, p.z); g.rotation.y = p.h;
    // the hire sign, up where people walk
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const q = c.getContext('2d');
    q.fillStyle = '#0c4f7a'; q.fillRect(0, 0, 256, 128); q.fillStyle = '#35c8f0'; q.fillRect(0, 98, 256, 30);
    q.fillStyle = '#fff'; q.textAlign = 'center'; q.font = '900 50px Arial, sans-serif'; q.fillText('JETSKIS', 128, 58); q.font = '700 22px Arial, sans-serif'; q.fillText('JUMP ON. HANG ON.', 128, 87);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide }));
    const L = p.e, sy = L ? cm.getGroundHeight(L.x + L.nx * 0.6, L.z + L.nz * 0.6, 'person', 1) : 0.42 + WL;
    const sx = L ? L.x + L.nx * 0.45 : p.x + p.sx * 4.1, sz = L ? L.z + L.nz * 0.45 : p.z + p.sz * 4.1, yaw = L ? Math.atan2(L.nx, L.nz) : p.h + Math.PI / 2;
    const post = new THREE.Mesh(mergeGeometries([bar([0, 0, 0], [0, 1.4, 0], 0.045, GREY), box(1.6, 0.85, 0.04, 0, 1.75, -0.03, 0x20252a)]), material());
    face.position.y = 1.75;
    const sign = new THREE.Group(), G = p.sign || [sx, sy, sz, yaw]; sign.add(post, face); sign.position.set(G[0], G[1], G[2]); sign.rotation.y = G[3];
    const root = new THREE.Group(); root.name = 'JetskiMooring'; root.add(g, sign);
    scene.add(root); root.updateMatrixWorld(true);
    return root;
  }

  // --- the ski being ridden ------------------------------------------------------------------------------------------------------------
  const ent = { type: 'jetski', label: 'Jetski', mesh: new THREE.Group(), position: new THREE.Vector3(), heading: 0, speed: 0, vx: 0, vz: 0, cameraTargetOffset: new THREE.Vector3(0, 0.75, 0), chaseDistance: 6.2, chaseHeight: 1.9 };
  ent.mesh.name = 'PlayerJetski'; ent.mesh.visible = false; scene.add(ent.mesh);
  const lean = new THREE.Group(); lean.rotation.order = 'XZY'; ent.mesh.add(lean);
  const node = (x, y, z, to = lean) => { const o = new THREE.Object3D(); o.position.set(x, y, z); to.add(o); return o; };
  const S = { y: WL, vy: 0, pitch: 0, roll: 0, air: false, steer: 0, slip: 0, hitT: 0, wakeT: 0, spray: 0, stand: 0, airT: 0, level: WL };
  // what js/bicycle-rider.js needs to sit someone on it: a seat, grips (left first) and footwells
  const seatRig = { mesh: ent.mesh, leanPivot: lean, bikeFrame: { seat: { y: 0.7, z: -0.28 } }, grips: [null, null], pedals: [node(0.37, 0.24, 0.16), node(-0.37, 0.24, 0.16)], pedalPhase: 0, footDown: 0, riderStanding: 0 };
  let riding = null, onBody = false;
  cm.entities.jetski = ent;
  swim.setRider((a, dt, api) => {
    if (cm.activeMode !== 'jetski' || !riding) {
      if (onBody) { onBody = false; releaseBikeRider(a); api.setHand(a, 'right', null); api.setHand(a, 'left', null); }
      return false;
    }
    api.play(a, 'idle', 1, 0);
    api.tickActor(a, onBody ? dt : 1);
    if (!onBody) { releaseBikeRider(a); onBody = true; rigOf(a); api.setHand(a, 'right', 'wheel'); api.setHand(a, 'left', 'wheel'); }
    a.heading = a.vh = ent.heading;
    seatRig.riderStanding = S.stand;
    poseBikeRider(a, seatRig, { pov: window.__city?.cameraSystem?.activePresetId === 'pov' });
    api.applyHands(a, dt); api.faceLife(a, dt, false);
    return true;
  });

  /** The jetski that could be got on from (x, z): from the quay above its pontoon, the pontoon, or the water */
  function near(x, z) {
    if (cm.activeMode !== 'person' || swim.falling) return null;
    let best = null;
    const down = cm.entities.person.position.y < -1;
    for (const k of skis) {
      const d = Math.hypot(k.x - x, k.z - z), reach = down ? JETSKI.reach : JETSKI.quayReach;
      if (d < reach && (!best || d < best.d)) best = { ski: k, x: k.x, z: k.z, d, dist: Math.min(d, down ? d : d * 0.6) };
    }
    return best;
  }
  function mount(o) {
    if (cm.activeMode !== 'person') return false;
    const k = o.ski || o, p = cm.entities.person;
    if (Math.hypot(k.x - p.position.x, k.z - p.position.z) > 12) return false;
    if (!k.obj) k.obj = model(k.paint), k.obj.visible = true;
    riding = k;
    scene.remove(k.obj);
    k.obj.position.set(0, 0, 0); k.obj.rotation.set(0, 0, 0); k.obj.visible = true;
    lean.add(k.obj);
    seatRig.grips = [node(0.36, 0.1, -0.055, k.obj.userData.bars), node(-0.36, 0.1, -0.055, k.obj.userData.bars)];
    ent.position.set(k.x, k.y, k.z); ent.heading = k.h; ent.speed = 0; ent.vx = ent.vz = 0; ent.label = 'Jetski';
    Object.assign(S, { level: waterAt(k.x, k.z) ?? WL, y: k.y, vy: 0, pitch: 0, roll: 0, air: false, steer: 0, slip: 0, stand: 0 });
    selectMode('jetski');
    if (cm.activeMode !== 'jetski') { riding = null; lean.remove(k.obj); scene.add(k.obj); return false; }
    ent.mesh.position.copy(ent.position); ent.mesh.rotation.y = ent.heading; ent.mesh.updateMatrixWorld(true);
    fx.splash(k.x, S.level, k.z, 0.7); swim.plop(0.8);
    return true;
  }
  function release() { // left floating where it is
    const k = riding;
    if (!k) return;
    riding = null;
    k.x = ent.position.x; k.z = ent.position.z; k.h = ent.heading; k.v = 0; k.away = 0;
    lean.remove(k.obj); k.obj.position.copy(ent.position); k.obj.rotation.set(0, k.h, 0); scene.add(k.obj);
    ent.mesh.visible = false;
  }
  /** Off it: up on to the pontoon, pier or bank beside, else into the water. instant: whatever the speed */
  function dismount(instant = false) {
    if (cm.activeMode !== 'jetski') return false;
    if (!instant && Math.abs(ent.speed) > 5) { say('Slow down before you get off.', 1.5); return false; }
    const { x, z } = ent.position, h = ent.heading;
    selectMode('person');
    if (cm.activeMode !== 'person') return false;
    const p = onPontoon(x, z, 2.6);
    if (p) { const a = clamp((x - p.x) * p.sx + (z - p.z) * p.sz, -3.6, 3.6); cm.placePerson(p.x + p.sx * a, WL + 0.42, p.z + p.sz * a, h); return true; }
    const e = edgeNear(x, z, 3.2), o = e && beachAt(x, z) === null ? swim.landing(e) : null;
    if (o) { cm.placePerson(o.x, o.y, o.z, Math.atan2(o.dx, o.dz)); return true; }
    const b = beachAt(x, z);
    if (b !== null && b > WL - 1) { cm.placePerson(x, b, z, h); return true; }
    if (!swim.drop(x + Math.cos(h) * 1.1, z - Math.sin(h) * 1.1, h)) swim.drop(x, z, h);
    return true;
  }

  const contact = { nx: 0, nz: 0, depth: 0 };
  /** Solid to a hull at (x, z), radius r: writes the way out to `contact`, or false */
  function solid(x, z, r) {
    const beach = beachAt(x, z);
    if (beach !== null) { if (beach < WL - 0.3) return false; }
    const w = waterAt(x, z), e = beach === null || beach > WL - 0.3 ? edgeNear(x, z, beach !== null ? 27 : w === null ? 30 : r) : null;
    if (w === null || beach !== null || e) {
      if (!e) return false;
      contact.nx = -e.nx; contact.nz = -e.nz; contact.depth = beach !== null ? 0.25 : w === null ? e.d + r : r - e.d;
      return contact.depth > 0;
    }
    const p = onPontoon(x, z, r);
    if (p) {
      const dx = x - p.x, dz = z - p.z, l = dx * p.sx + dz * p.sz, a = dx * p.sz - dz * p.sx, ol = p.half[1] + r - Math.abs(l), oa = p.half[0] + r - Math.abs(a);
      if (ol < oa) { const s = Math.sign(l) || 1; contact.nx = p.sx * s; contact.nz = p.sz * s; contact.depth = ol; } else { const s = Math.sign(a) || 1; contact.nx = p.sz * s; contact.nz = -p.sx * s; contact.depth = oa; }
      return true;
    }
    const d = swim.deckAt(x, z, S.level + 1);
    if (d !== null && d > S.level + 0.2 && d < 2 && d > 0.5) { // St Kilda Pier: piles too close together to ride under
      let bx = 0, bz = 0;
      for (let i = 0; i < 12; i++) { const a = i * 0.5236, q = swim.deckAt(x + Math.sin(a) * 2.5, z + Math.cos(a) * 2.5, S.level + 1); if (q === null || q < 0.5) { bx += Math.sin(a); bz += Math.cos(a); } }
      const n = Math.hypot(bx, bz) || 1; contact.nx = bx / n; contact.nz = bz / n; contact.depth = 0.35; return true;
    }
    const body = collisionBody('person', r, 0);
    for (const c of cm.nearColliders(x, z, r + 1)) if (buildingContact(c, x, S.level, z, body, contact)) return true;
    for (const b of getBoats?.() || []) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
      const s = Math.sin(b.h), c = Math.cos(b.h), l = dx * s + dz * c, a = dx * c - dz * s, ol = b.L / 2 + r - Math.abs(l), oa = (b.kind === 'shell' ? 0.35 : b.beam / 2) + r - Math.abs(a);
      if (ol <= 0 || oa <= 0) continue;
      if (ol < oa) { const k = Math.sign(l) || 1; contact.nx = s * k; contact.nz = c * k; contact.depth = ol; } else { const k = Math.sign(a) || 1; contact.nx = c * k; contact.nz = -s * k; contact.depth = oa; }
      return true;
    }
    for (const o of [...skis, ...npcs]) {
      if (o === riding || Math.abs(o.x - x) > 3) continue;
      const dx = x - o.x, dz = z - o.z, d2 = Math.hypot(dx, dz);
      if (d2 < r + 0.8 && d2 > 0.01) { contact.nx = dx / d2; contact.nz = dz / d2; contact.depth = r + 0.8 - d2; return true; }
    }
    return false;
  }
  /** A wake crossed: how hard it throws the hull up */
  function wakeKick(x, z, v) {
    if (S.wakeT > 0 || v < 11) return 0;
    for (const b of [...(getBoats?.() || []), ...npcs]) {
      if (b.kind === 'shell' || (b.v || 0) < 2) continue;
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > 45 || Math.abs(dz) > 45) continue;
      const back = -(dx * Math.sin(b.h) + dz * Math.cos(b.h)), side = Math.abs(dx * Math.cos(b.h) - dz * Math.sin(b.h));
      if (back > 1 && back < 34 && Math.abs(side - (0.8 + back * 0.27)) < 0.9) return clamp(1.6 + v * 0.1 + (b.L || 3) * 0.05, 2, 5.4);
    }
    return 0;
  }

  /** One step of riding, called by controllers.js in 'jetski' mode */
  ent.step = (dt) => {
    if (!riding) return;
    ent.mesh.visible = true;
    const K = cm.keys, thr = (K.forward || 0) - (K.backward || 0), turn = (K.left || 0) - (K.right || 0);
    const steps = Math.max(1, Math.ceil(dt / 0.02)), d = dt / steps, P = ent.position;
    for (let i = 0; i < steps; i++) {
      const v = ent.speed, a = Math.abs(v), wet = !S.air;
      // thrust fades towards the top; the hull drags hard off the plane and little on it
      if (wet) {
        if (thr > 0) ent.speed += JETSKI.accel * thr * (1 - Math.max(0, v) / (JETSKI.top * 1.12)) * d * (v < 0 ? 2 : 1);
        else if (thr < 0) ent.speed += (v > 0.5 ? -15 : v > -JETSKI.reverse ? -5 : 0) * -thr * d;
        ent.speed *= Math.exp(-d * (thr > 0 ? 0.045 : a > 8 ? 0.42 : 0.75));
        if (!thr && a < 0.06) ent.speed = 0;
      }
      S.steer += (turn - S.steer) * (1 - Math.exp(-d * 7));
      // the jet steers it: full bite under power, half coasting, next to nothing in the air
      const bite = (wet ? (thr > 0 ? 1 : 0.6) : 0.12) * clamp(a / 5, 0.25 * Math.abs(thr), 1) * (1 - 0.42 * clamp((a - 9) / 24, 0, 1));
      const yaw = S.steer * JETSKI.turn * bite * (v < -0.3 ? -1 : 1);
      ent.heading = wrap(ent.heading + yaw * d);
      if (wet) { S.slip += -yaw * ent.speed * 0.5 * d; S.slip *= Math.exp(-d * 2.6); ent.speed *= 1 - Math.min(0.02, Math.abs(yaw) * 0.16 * d); } // (it skids out in a hard turn)
      const s = Math.sin(ent.heading), c = Math.cos(ent.heading);
      ent.vx = c * S.slip; ent.vz = -s * S.slip;
      P.x += (s * ent.speed + ent.vx) * d; P.z += (c * ent.speed + ent.vz) * d;
      // up and down: buoyancy over the chop; fast enough, it leaves the top of a wave
      const bay = P.z > 4300 && P.x < -1400, hgt = S.level + chop(P.x, P.z, clock, bay) + clamp(a / 18, 0, 1) * 0.12;
      if (S.air) { S.vy -= 9.8 * d; S.airT += d; } else S.vy += (S.y > hgt + 0.03 && a > 10 ? -9.8 : (hgt - S.y) * 60 - S.vy * 9) * d; // (fast, the hull drops back rather than being held down)
      const kick = wet ? wakeKick(P.x, P.z, a) : 0;
      if (kick) { S.vy = kick; S.air = true; S.airT = 0; S.wakeT = 1.1; swim.plop(1, 900); for (let q = 0; q < 14; q++) fx.drop(P.x, S.level, P.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 2, (Math.random() - 0.5) * 4, 0.35, 0.6, S.level); }
      S.wakeT = Math.max(0, S.wakeT - d);
      S.y += S.vy * d;
      if (!S.air && S.y > hgt + 0.14 && a > 12) { S.air = true; S.airT = 0; }
      if (S.air && S.y <= hgt) {
        const hit = -S.vy; S.air = false; S.vy *= 0.25;
        if (hit > 1.2) { const n = clamp(hit / 3, 0.5, 1.8); fx.splash(P.x, S.level, P.z, n); swim.plop(n, 750); S.stand = 1; ent.speed *= 0.96; }
      }
      // what's in the way: bow, middle and stern
      S.hitT = Math.max(0, S.hitT - d);
      for (const [along, r] of [[1.15, 0.45], [0, 0.6], [-1.1, 0.5]]) {
        const x = P.x + s * along, z = P.z + c * along;
        if (S.y > S.level + 1.1 && waterAt(x, z) !== null || !solid(x, z, r)) continue;
        const { nx, nz, depth } = contact;
        P.x += nx * Math.min(depth, 2.5); P.z += nz * Math.min(depth, 2.5);
        const vx = s * ent.speed + ent.vx, vz = c * ent.speed + ent.vz, vn = vx * nx + vz * nz;
        if (vn < 0) {
          const k = beachAt(x, z) !== null ? 1.02 : 1.35, ax = vx - nx * vn * k, az = vz - nz * vn * k;
          ent.speed = ax * s + az * c; S.slip = ax * c - az * s;
          ent.heading = wrap(ent.heading + clamp((s * nz - c * nx) * -Math.min(0.5, -vn * 0.05) * (along > 0 ? 1 : -0.4), -0.4, 0.4) * (ent.speed >= 0 ? 1 : 0.3)); // (the bow slides off along it)
          if (vn < -3 && S.hitT <= 0) { S.hitT = 0.5; fx.splash(x, S.level, z, clamp(-vn / 9, 0.5, 1.6)); swim.plop(clamp(-vn / 7, 0.6, 2.2), 420); if (vn < -17) getGameplay()?.hurtPlayer?.(Math.min(24, (-vn - 15) * 1.6)); }
        }
      }
      // the edge of the world, well out in the bay
      const west = getIslandBoundsAtZ(P.z).westX;
      if (P.z > 7400 || (P.z > 4200 && P.x < west - 1200)) { P.z = Math.min(P.z, 7400); if (P.z > 4200) P.x = Math.max(P.x, west - 1200); if (S.hitT <= 0) { S.hitT = 6; say('That is far enough out. Next stop, Tasmania.', 3); } ent.speed *= 0.97; }
    }
    const a = Math.abs(ent.speed), s = Math.sin(ent.heading), c = Math.cos(ent.heading);
    P.y = S.y;
    const ahead = chop(P.x + s * 1.5, P.z + c * 1.5, clock, P.z > 4300) - chop(P.x - s * 1.2, P.z - c * 1.2, clock, P.z > 4300);
    const plane = thr > 0 ? 0.16 * (1 - clamp(a / 20, 0, 0.75)) + 0.02 : thr < 0 && ent.speed > 3 ? -0.07 : 0;
    S.pitch += ((S.air ? clamp(S.vy * 0.055, -0.2, 0.26) : plane + Math.atan(ahead / 2.7) * 0.9) - S.pitch) * (1 - Math.exp(-dt * 7));
    S.roll += (S.steer * clamp(a / 14, 0.1, 1) * 0.52 + Math.sin(clock * 1.5) * 0.03 * (1 - clamp(a / 8, 0, 1)) - S.roll) * (1 - Math.exp(-dt * 6));
    S.stand += ((S.air || a > 24 ? 0.75 : 0) - S.stand) * (1 - Math.exp(-dt * (S.air ? 8 : 3)));
    lean.rotation.set(-S.pitch, 0, -S.roll);
    riding.obj.userData.bars.rotation.y = S.steer * 0.45;
    // spray: a rooster tail from the jet, sheets off the chines in a turn
    if (!S.air && a > 2) {
      S.spray += dt * (8 + a * 1.9);
      while (S.spray > 1) {
        S.spray -= 1;
        const r = Math.random() - 0.5, L = S.level;
        if (Math.random() < 0.45) fx.drop(P.x - s * 1.8, L + 0.1, P.z - c * 1.8, -s * a * 0.12 + c * r * 1.6, 1.2 + a * 0.12 * (thr > 0 ? 1.25 : 0.6), -c * a * 0.12 - s * r * 1.6, 0.25 + a * 0.012, 0.6, L);
        else { const q = Math.random() < 0.5 + S.steer * 0.35 ? 1 : -1, z = 0.7 - Math.random() * 1.2; fx.drop(P.x + s * z + c * q * 0.6, L + 0.05, P.z + c * z - s * q * 0.6, s * ent.speed * 0.45 + c * q * (1.2 + a * 0.09), 0.7 + a * 0.055, c * ent.speed * 0.45 - s * q * (1.2 + a * 0.09), 0.2 + a * 0.01, 0.5, L, 0.7); }
      }
    }
  };

  // --- sound: a buzzy two-stroke note over the wash of the jet, through the game's own mix ------------------------------------
  let snd = null;
  function sound(on, v, thr) {
    const A = getAudio?.(), c = A?.context;
    if (!on || !settings.get('engine') || !c || c.state !== 'running' || !A.master) {
      if (snd) { const { c: k, out, src } = snd; snd = null; out.gain.setTargetAtTime(0, k.currentTime, 0.1); for (const o of src) o.stop(k.currentTime + 0.6); }
      return;
    }
    if (!snd) {
      const out = c.createGain(), lp = c.createBiquadFilter(), a = c.createOscillator(), b = c.createOscillator(), n = c.createBufferSource(), bp = c.createBiquadFilter(), ng = c.createGain(), eg = c.createGain();
      out.gain.value = 0; a.type = 'sawtooth'; b.type = 'square'; lp.type = 'lowpass'; lp.Q.value = 2; bp.type = 'bandpass'; bp.Q.value = 0.5; eg.gain.value = 0.5;
      const buf = c.createBuffer(1, c.sampleRate, c.sampleRate), q = buf.getChannelData(0); for (let i = 0; i < q.length; i++) q[i] = Math.random() * 2 - 1;
      n.buffer = buf; n.loop = true;
      a.connect(lp); b.connect(lp); lp.connect(eg); eg.connect(out); n.connect(bp); bp.connect(ng); ng.connect(out); out.connect(A.master);
      a.start(); b.start(); n.start();
      snd = { c, out, lp, a, b, bp, ng, src: [a, b, n], rev: 0 };
    }
    const T = c.currentTime, k = clamp(v / JETSKI.top, 0, 1);
    snd.rev += ((S.air ? 1.15 : 0.12 + 0.5 * k + 0.38 * Math.max(0, thr)) - snd.rev) * 0.12;
    const f = 42 + snd.rev * 105;
    snd.a.frequency.setTargetAtTime(f, T, 0.03); snd.b.frequency.setTargetAtTime(f * 1.505, T, 0.03);
    snd.lp.frequency.setTargetAtTime(260 + snd.rev * 1500, T, 0.05); snd.bp.frequency.setTargetAtTime(500 + k * 1500, T, 0.08);
    snd.ng.gain.setTargetAtTime(S.air ? 0.04 : 0.05 + k * 0.4, T, 0.06); snd.out.gain.setTargetAtTime(0.13 + 0.1 * snd.rev, T, 0.08);
  }

  // --- two riders off St Kilda, carving loops out past the pier ------------------------------------------------------------------------
  const npcs = [0, 1].map((i) => ({ i, x: -1700, z: 5000, h: 0, v: 13 + i * 2, L: 3.3, beam: 1.2, u: i * 2.4, obj: null, air: 0, vy: 0, y: 0, roll: 0, spray: 0, live: false }));
  function stepNpc(o, dt, p) {
    const cx = -1760, cz = 5030, close = Math.hypot(p.x - cx, p.z - cz) < 520;
    if (!close) { if (o.obj) o.obj.visible = false; o.live = false; o.v = 0; return; }
    if (!o.obj) { o.obj = model(o.i + 2, o.i ? riderGeometry(0xf0f0ee, 0xc98f68, 0x1c4f8a) : riderGeometry(0xe2542a, 0xe0b08c, 0x20242a)); o.obj.userData.bars.visible = true; scene.add(o.obj); }
    o.live = o.obj.visible = true;
    const px = o.x, pz = o.z, W = 12.5 + o.i * 2.5, rx = 120 - o.i * 34, rz = 62 - o.i * 14;
    const at = (u) => [cx + Math.sin(u) * rx, cz + Math.sin(u * 2) * rz * 0.8 + Math.cos(u) * 18];
    const q = at(o.u + 0.01), q0 = at(o.u), sp = Math.hypot(q[0] - q0[0], q[1] - q0[1]) / 0.01;
    if (Math.hypot(p.x - o.x, p.z - o.z) > 6 || cm.activeMode !== 'jetski') o.u += (W / Math.max(20, sp)) * dt; // (they wait for a rider right on them)
    [o.x, o.z] = at(o.u);
    const h = Math.atan2(o.x - px, o.z - pz), dh = Math.hypot(o.x - px, o.z - pz) > 0.01 ? wrap(h - o.h) : 0;
    o.v = W; o.h = wrap(o.h + dh * Math.min(1, dt * 8)); o.roll += (clamp(dh * 1.4 / Math.max(dt, 0.01) * 0.12, -0.45, 0.45) - o.roll) * Math.min(1, dt * 4);
    o.y = chop(o.x, o.z, clock, true) + 0.1;
    o.obj.position.set(o.x, WL + o.y, o.z); o.obj.rotation.set(-0.06, o.h, -o.roll);
    o.obj.updateMatrixWorld(true);
    o.spray += dt * 14;
    while (o.spray > 1) { o.spray -= 1; const r = Math.random() - 0.5; fx.drop(o.x - Math.sin(o.h) * 1.7, WL + 0.1, o.z - Math.cos(o.h) * 1.7, Math.cos(o.h) * r * 2, 1.6 + Math.random(), -Math.sin(o.h) * r * 2, 0.4, 0.6, WL); }
    if ((o.rip = (o.rip || 0) - dt) < 0) { o.rip = 0.16; fx.ripple(o.x - Math.sin(o.h) * 2, WL, o.z - Math.cos(o.h) * 2, 4.2, 1.7, 0.5); }
  }

  function update(dt) {
    clock += dt;
    const p = cm.getActiveEntity().position;
    if (riding && cm.activeMode !== 'jetski') release(); // (another mode chosen)
    for (const q of pontoons) {
      const near_ = Math.hypot(q.x - p.x, q.z - p.z) < JETSKI.show;
      if (near_ && !q.mesh) q.mesh = buildPontoon(q);
      if (q.mesh) q.mesh.visible = near_;
    }
    for (const k of skis) {
      if (k === riding) continue;
      const d = Math.hypot(k.x - p.x, k.z - p.z);
      if (Math.hypot(k.x - k.home[0], k.z - k.home[1]) > 1 && d > JETSKI.show && Math.hypot(k.home[0] - p.x, k.home[1] - p.z) > 60) [k.x, k.z, k.h] = k.home; // (somebody brings it back)
      const show = d < JETSKI.show;
      if (show && !k.obj) { k.obj = model(k.paint); scene.add(k.obj); }
      if (!k.obj) continue;
      k.obj.visible = show;
      if (!show) continue;
      k.y = (waterAt(k.x, k.z) ?? WL) + Math.sin(clock * 1.1 + k.ph) * 0.03;
      k.obj.position.set(k.x, k.y, k.z); k.obj.rotation.set(Math.sin(clock * 0.9 + k.ph) * 0.015, k.h, Math.sin(clock * 1.3 + k.ph) * 0.03);
      k.obj.updateMatrixWorld(true);
    }
    for (const o of npcs) stepNpc(o, dt, p);
    const on = cm.activeMode === 'jetski' && !!riding;
    if (on) { ent.mesh.updateMatrixWorld(true); trail ||= makeTrail(scene, fx.light); }
    trail?.update(dt, ent.position.x - Math.sin(ent.heading) * 1.5, ent.position.z - Math.cos(ent.heading) * 1.5, ent.heading, on ? Math.abs(ent.speed) : 0, S.level, on && !S.air);
    sound(on, Math.abs(ent.speed), (cm.keys.forward || 0) - (cm.keys.backward || 0));
  }
  return { near, mount, dismount, update, skis, pontoons, npcs, ent, state: S, get riding() { return riding; } };
}

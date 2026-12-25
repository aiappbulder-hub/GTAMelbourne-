// Where a bullet meets a vehicle (js/gameplay.js applyHit): a tyre, a window with somebody behind it, or bodywork; and the
// marks it leaves (bullet holes and cracked glass that ride with the car, bus or tram). Nothing runs unless a shot is fired,
// but the marks, which cost one instanced draw and no allocations.
import * as THREE from 'three/webgpu';
import { BODY_SPECS } from './cars.js';
import { seatOf } from './car-cabins.js';

const HEAD = 0.45; // m from the middle of a head that still counts
function headDist(hit, ox, oz, fx, fz, gy, s, x) {
  const hx = ox + fz * x + fx * s.z, hz = oz - fx * x + fz * s.z, hy = gy + s.y;
  const t = Math.max(-0.2, Math.min(2.4, (hx - hit.x) * hit.dx + (hy - hit.y) * hit.dy + (hz - hit.z) * hit.dz));
  return Math.hypot(hit.x + hit.dx * t - hx, hit.y + hit.dy * t - hy, hit.z + hit.dz * t - hz);
}
/** v: { x, z, yaw, gy, bodyType }; who: who sits in it { driver, mate }. -> { part: 'tyre', wheel } (bits: 0 front right,
 *  1 front left, 2 rear right, 3 rear left) | { part: 'window', who: 'driver' | 'mate' | null } | { part: 'body' } */
export function carPart(v, hit, driver, mate) {
  const kind = String(v.bodyType || 'sedan'), spec = BODY_SPECS[kind] || BODY_SPECS.sedan;
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = hit.x - v.x, rz = hit.z - v.z;
  const a = rx * fx + rz * fz, c = rx * fz - rz * fx, h = hit.y - v.gy;
  const r = spec.wheelRadius ?? 0.35, wz = spec.wheelZ ?? 1.35, wx = spec.wheelX ?? 0.8, hl = v.halfL ?? 2.2;
  if (h < 2 * r + 0.14 && Math.abs(c) > wx - 0.4 && (Math.abs(Math.abs(a) - wz) < r + 0.2 || Math.abs(a) > hl - 0.3))
    return { part: 'tyre', wheel: (a > 0 ? 0 : 2) + (c > 0 ? 1 : 0) };
  const s = seatOf(BODY_SPECS[kind] ? kind : 'sedan');
  if (h > s.y - 0.36 && a > s.z - 1.5 && a < s.z + 1.3) {
    const d = driver ? headDist(hit, v.x, v.z, fx, fz, v.gy, s, s.x) : 9, m = mate ? headDist(hit, v.x, v.z, fx, fz, v.gy, s, -s.x) : 9;
    return { part: 'window', who: d < HEAD && d <= m ? 'driver' : m < HEAD ? 'mate' : null };
  }
  return { part: 'body' };
}

function texture(crack) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  // left half: a bullet hole; right half: a cracked pane
  g.fillStyle = 'rgba(200,205,210,0.9)'; g.beginPath(); g.arc(32, 32, 14, 0, 7); g.fill();
  g.fillStyle = '#08090a'; g.beginPath(); g.arc(32, 32, 9, 0, 7); g.fill();
  g.strokeStyle = 'rgba(235,245,255,0.92)'; g.lineWidth = 1.6;
  for (let i = 0; i < 11; i++) { const a = i * 0.58 + (i % 3) * 0.14, L = 18 + ((i * 13) % 13); g.beginPath(); g.moveTo(96, 32); g.lineTo(96 + Math.cos(a) * L * 0.5 + 2, 32 + Math.sin(a) * L * 0.55 - 2); g.lineTo(96 + Math.cos(a + 0.12) * L, 32 + Math.sin(a + 0.12) * L); g.stroke(); }
  g.beginPath(); g.arc(96, 32, 9, 0, 7); g.stroke();
  g.fillStyle = '#10141a'; g.beginPath(); g.arc(96, 32, 3.5, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.offset.x = crack ? 0.5 : 0; t.repeat.x = 0.5;
  return t;
}

/** Marks that stay on a moving thing. pose(owner, out) fills out { x, y, z, yaw }, false when the owner is gone */
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export function createShotMarks(scene, max = 24) {
  const slots = Array.from({ length: max }, () => ({ owner: null, pose: null, a: 0, c: 0, h: 0, face: 0, size: 0.1 }));
  const geo = new THREE.PlaneGeometry(1, 1), out = { x: 0, y: 0, z: 0, yaw: 0 }, o = new THREE.Object3D();
  const meshes = [false, true].map((crack) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicNodeMaterial({ map: texture(crack), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }), max);
    m.name = crack ? 'ShotCracks' : 'ShotHoles'; m.frustumCulled = false; m.visible = false; scene.add(m);
    for (let i = 0; i < max; i++) m.setMatrixAt(i, ZERO); // (always `max` instances, the spare ones at no size: the count is fixed at compile)
    return m;
  });
  let next = 0, live = 0;
  return {
    get count() { return live; },
    /** a mark at the world point p (x, y, z) on `owner`; dir: the way the bullet went */
    add(owner, pose, p, dx, dz, crack = false) {
      if (!pose(owner, out)) return;
      const s = slots[next++ % max], fx = Math.sin(out.yaw), fz = Math.cos(out.yaw), rx = p.x - dx * 0.04 - out.x, rz = p.z - dz * 0.04 - out.z;
      s.owner = owner; s.pose = pose; s.crack = crack; s.a = rx * fx + rz * fz; s.c = rx * fz - rz * fx; s.h = p.y - out.y;
      s.face = Math.atan2(-dx, -dz) - out.yaw; s.face = Math.round(s.face / (Math.PI / 2)) * (Math.PI / 2); // (flat on that side)
      s.size = crack ? 0.34 + (next % 3) * 0.06 : 0.09;
    },
    drop(owner) { for (const s of slots) if (s.owner === owner) s.owner = null; },
    update() {
      let n0 = 0, n1 = 0; live = 0;
      for (const s of slots) {
        if (!s.owner) continue;
        if (!s.pose(s.owner, out)) { s.owner = null; continue; }
        const fx = Math.sin(out.yaw), fz = Math.cos(out.yaw);
        o.position.set(out.x + fx * s.a + fz * s.c, out.y + s.h, out.z + fz * s.a - fx * s.c);
        o.rotation.set(0, out.yaw + s.face, 0); o.scale.setScalar(s.size); o.updateMatrix();
        meshes[s.crack ? 1 : 0].setMatrixAt(s.crack ? n1++ : n0++, o.matrix); live++;
      }
      for (const [i, n] of [[0, n0], [1, n1]]) { const m = meshes[i]; if (!n && !m.visible) continue; for (let k = n; k < max; k++) m.setMatrixAt(k, ZERO); m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
    }
  };
}

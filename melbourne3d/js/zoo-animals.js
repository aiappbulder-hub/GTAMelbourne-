// The animals of Melbourne Zoo (js/zoo-plan.js says who lives in which yard). Each kind is one body modelled in code from rounded
// parts, painted (stripes, patches, manes), and drawn as one instanced mesh: the legs swing and the heads dip in the vertex shader
// from four numbers a beast, so a hundred and more animals cost one draw call a kind. They stroll about their yards, stop, graze
// and look up; they keep off the ponds, the rocks' middle and the buildings. Only kinds near the camera are drawn or moved.
import * as THREE from 'three/webgpu';
import { attribute, cos, float, positionGeometry, normalGeometry, sin, time, transformNormalToView, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { AVIARY, BUILDINGS, PONDS, YARDS, inPlan } from './zoo-plan.js';
import { seeded } from './landmark-kit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), _c = new THREE.Color();
/** Builds one kind: it faces +z, its feet are at y 0. rig: 0 fixed, 1 a leg (swings), 2 the head and neck (dips), 3 a tail (sways) */
class Beast {
  constructor() { this.g = []; }
  add(geo, tone, rig = [0, 0, 0, 0]) {
    geo = geo.index ? geo.toNonIndexed() : geo; geo.deleteAttribute('uv'); const p = geo.attributes.position, n = p.count, c = new Float32Array(n * 3), r = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { _c.set(typeof tone === 'function' ? tone(p.getX(i), p.getY(i), p.getZ(i)) : tone); c.set([_c.r, _c.g, _c.b], i * 3); r.set(rig, i * 4); }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.setAttribute('aRig', new THREE.BufferAttribute(r, 4)); this.g.push(geo); return this;
  }
  /** an egg at p, half sizes r, tipped by `tip` about x */
  egg(p, r, tone, rig, tip = 0, seg = 12) { const g = new THREE.SphereGeometry(1, seg, Math.ceil(seg * 0.7)); g.scale(...r).rotateX(tip).translate(...p); return this.add(g, tone, rig); }
  /** a limb from a to b, thickness ra to rb, with rounded ends */
  limb(a, b, ra, rb, tone, rig, seg = 8) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length(), g = new THREE.CylinderGeometry(rb, ra, L, seg, typeof tone === 'function' ? 14 : 1), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
    g.applyQuaternion(q).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); this.add(g, tone, rig);
    return this.add(new THREE.SphereGeometry(rb * 1.02, seg, 5).translate(...b), tone, rig);
  }
  /** four legs: h hip height, w half track, z0/z1 back and front; hoof colour */
  legs(h, w, z0, z1, r0, r1, tone, hoof = 0x2c2622) {
    for (const [x, z, ph] of [[-w, z1, 0], [w, z1, Math.PI], [-w, z0, Math.PI], [w, z0, 0]]) { const rig = [1, ph, h, z], back = z === z0 ? -0.05 * h : 0; this.egg([x * 0.92, h * 1.02, z], [r0 * 1.25, h * 0.24, r0 * 1.7], tone, rig, 0, 9).limb([x, h * 1.02, z], [x, h * 0.48, z + back], r0, r1 * 1.15, tone, rig).limb([x, h * 0.48, z + back], [x, 0.05 * h, z], r1 * 1.1, r1, tone, rig).egg([x, 0.045 * h, z + r1 * 0.3], [r1 * 1.25, 0.05 * h, r1 * 1.5], hoof, rig, 0, 7); }
    return this;
  }
  ears(p, r, tone, rig, gap) { for (const e of [-1, 1]) this.egg([e * gap, p[1], p[2]], r, tone, rig, 0, 7); return this; }
  eyes(p, r, gap, rig, tone = 0x0c0a09) { for (const e of [-1, 1]) this.egg([e * gap, p[1], p[2]], [r, r, r], tone, rig, 0, 6); return this; }
  done() { const g = mergeGeometries(this.g, false); g.computeBoundingSphere(); return g; }
}
const noise = (x, y, z) => Math.sin(x * 7.1 + Math.sin(z * 5.3) * 1.7) + Math.sin(y * 6.3 + x * 3.1) + Math.sin(z * 6.7 + y * 2.3);
/** a cat, by its sizes and colours */
function cat({ coat, belly = 0xe6d5b4, h = 0.78, L = 0.72, mane = null, tail = 0.8, tuft = null }) {
  const b = new Beast(), H = [2, 0, h * 1.05, L * 0.8], hy = h * 1.35, hz = L * 1.35;
  b.egg([0, h * 0.98, 0], [h * 0.3, h * 0.33, L * 0.98], (x, y, z) => (y < h * 0.8 ? belly : coat(x, y, z)), undefined, 0, 18).egg([0, h * 1.05, L * 0.62], [h * 0.3, h * 0.36, L * 0.42], coat).egg([0, h * 0.98, -L * 0.62], [h * 0.31, h * 0.36, L * 0.4], coat);
  b.limb([0, h * 1.12, L * 0.8], [0, hy, hz - 0.08], h * 0.24, h * 0.2, coat, H).egg([0, hy, hz], [h * 0.2, h * 0.2, h * 0.23], coat, H, 0, 14).egg([0, hy - h * 0.06, hz + h * 0.2], [h * 0.12, h * 0.1, h * 0.13], belly, H).egg([0, hy - h * 0.01, hz + h * 0.31], [h * 0.05, h * 0.035, h * 0.04], 0x3a2320, H, 0, 7);
  b.ears([0, hy + h * 0.18, hz - h * 0.04], [h * 0.07, h * 0.08, h * 0.04], coat, H, h * 0.14).eyes([0, hy + h * 0.05, hz + h * 0.19], h * 0.028, h * 0.09, H, 0x2a2410);
  if (mane) b.egg([0, hy - h * 0.05, hz - h * 0.14], [h * 0.4, h * 0.45, h * 0.27], mane, H, 0, 14).egg([0, h * 1.0, L * 0.85], [h * 0.3, h * 0.42, h * 0.3], mane, H);
  b.limb([0, h * 1.15, -L * 0.95], [0, h * 0.62, -L * 1.35], h * 0.07, h * 0.06, coat, [3, 0, h, -L]).limb([0, h * 0.62, -L * 1.35], [0, h * 0.5, -L * 1.35 - tail * 0.4], h * 0.06, h * 0.05, coat, [3, 0, h, -L]);
  if (tuft) b.egg([0, h * 0.5, -L * 1.4 - tail * 0.4], [h * 0.09, h * 0.08, h * 0.13], tuft, [3, 0, h, -L]);
  return b.legs(h * 0.92, h * 0.19, -L * 0.68, L * 0.66, h * 0.15, h * 0.075, (x, y, z) => coat(x, y, z), 0xb79b70).done();
}
/** a hopper on the grass: hips low, chest forward, forepaws down */
function hopper(tone, belly, s = 1) {
  const b = new Beast(), H = [2, 0, 0.85 * s, 0.34 * s], T = [3, 0, 0.5 * s, -0.3 * s], P = (x, y, z) => [x * s, y * s, z * s];
  b.egg(P(0, 0.62, -0.12), P(0.23, 0.32, 0.36), (x, y) => (y < 0.45 * s ? belly : tone), undefined, 0.55, 14).egg(P(0, 0.8, 0.22), P(0.15, 0.2, 0.28), tone, undefined, -0.35);
  b.limb(P(0, 0.88, 0.36), P(0, 1.08, 0.52), 0.1 * s, 0.07 * s, tone, H).egg(P(0, 1.13, 0.58), P(0.075, 0.08, 0.11), tone, H).egg(P(0, 1.09, 0.7), P(0.045, 0.045, 0.09), belly, H).egg(P(0, 1.1, 0.785), P(0.022, 0.02, 0.018), 0x1a1412, H, 0, 6).ears(P(0, 1.28, 0.55), P(0.032, 0.13, 0.022), tone, H, 0.055 * s).eyes(P(0, 1.15, 0.65), 0.016 * s, 0.062 * s, H);
  for (const e of [-1, 1]) b.egg(P(e * 0.17, 0.5, -0.1), P(0.1, 0.27, 0.2), tone, undefined, 0.4).limb(P(e * 0.18, 0.34, 0.06), P(e * 0.18, 0.1, -0.2), 0.065 * s, 0.035 * s, tone).limb(P(e * 0.18, 0.06, -0.22), P(e * 0.18, 0.04, 0.22), 0.04 * s, 0.03 * s, 0x4a3a30).limb(P(e * 0.11, 0.72, 0.36), P(e * 0.1, 0.42, 0.46), 0.045 * s, 0.028 * s, tone).limb(P(e * 0.1, 0.42, 0.46), P(e * 0.1, 0.28, 0.55), 0.026 * s, 0.022 * s, 0x4a3a30);
  return b.limb(P(0, 0.45, -0.4), P(0, 0.14, -0.78), 0.13 * s, 0.07 * s, tone, T).limb(P(0, 0.14, -0.78), P(0, 0.05, -1.4), 0.07 * s, 0.025 * s, tone, T).done();
}
/** a bird on two legs */
function bird({ body, neck = body, h, bw, nl, bill, billL = 0.12, legTone = 0x6a5a48, casque = null, pouch = null, head = neck }) {
  const b = new Beast(), H = [2, 0, h + bw * 0.4, bw * 0.8], top = h + bw * 0.4 + nl;
  b.egg([0, h + bw * 0.35, -bw * 0.1], [bw * 0.72, bw * 0.75, bw * 1.15], (x, y, z) => _c.set(body).multiplyScalar(0.86 + 0.09 * noise(x * 5, y * 5, z * 5) * 0.5 + 0.08).getHex(), undefined, 0.12, 14).egg([0, h + bw * 0.3, -bw * 1.1], [bw * 0.3, bw * 0.35, bw * 0.4], body);
  b.limb([0, h + bw * 0.5, bw * 0.75], [0, h + bw * 0.6 + nl * 0.45, bw * 1.15], bw * 0.26, bw * 0.14, neck, H).limb([0, h + bw * 0.6 + nl * 0.45, bw * 1.15], [0, top, bw * 1.1], bw * 0.14, bw * 0.11, neck, H).egg([0, top + 0.03, bw * 1.18], [bw * 0.16, bw * 0.17, bw * 0.24], head, H).limb([0, top + 0.01, bw * 1.35], [0, top - 0.04, bw * 1.35 + billL], bw * 0.09, bw * 0.03, bill, H, 6).eyes([0, top + 0.05, bw * 1.27], bw * 0.045, bw * 0.13, H, 0x1a0d05);
  if (casque) b.egg([0, top + bw * 0.24, bw * 1.14], [bw * 0.04, bw * 0.2, bw * 0.17], casque, H); if (pouch) b.egg([0, top - 0.07, bw * 1.35 + billL * 0.45], [bw * 0.07, bw * 0.12, billL * 0.5], pouch, H);
  for (const e of [-1, 1]) { const rig = [1, e > 0 ? 0 : Math.PI, h, 0]; b.limb([e * bw * 0.32, h * 1.05, 0], [e * bw * 0.32, h * 0.5, -h * 0.06], bw * 0.13, bw * 0.06, legTone, rig, 6).limb([e * bw * 0.32, h * 0.5, -h * 0.06], [e * bw * 0.32, 0.03, 0.01], bw * 0.06, bw * 0.05, legTone, rig, 6).egg([e * bw * 0.32, 0.025, bw * 0.14], [bw * 0.1, 0.025, bw * 0.28], legTone, rig, 0, 6); }
  return b.done();
}
/** a big ape, on its knuckles */
function ape(fur, face, s, back = fur) {
  const b = new Beast(), P = (x, y, z) => [x * s, y * s, z * s], H = [2, 0, 1.05 * s, 0.35 * s];
  b.egg(P(0, 0.82, -0.05), P(0.36, 0.36, 0.52), (x, y, z) => (y > 0.85 * s && z < 0.1 * s ? back : fur), undefined, -0.42, 14).egg(P(0, 1.02, 0.28), P(0.4, 0.32, 0.3), fur).egg(P(0, 0.62, -0.38), P(0.3, 0.3, 0.27), fur);
  b.egg(P(0, 1.3, 0.48), P(0.19, 0.22, 0.2), fur, H).egg(P(0, 1.44, 0.42), P(0.13, 0.12, 0.14), fur, H).egg(P(0, 1.27, 0.62), P(0.13, 0.13, 0.09), face, H).egg(P(0, 1.2, 0.68), P(0.1, 0.075, 0.08), face, H).eyes(P(0, 1.32, 0.695), 0.016 * s, 0.05 * s, H);
  for (const e of [-1, 1]) b.limb(P(e * 0.38, 1.05, 0.28), P(e * 0.45, 0.55, 0.36), 0.15 * s, 0.12 * s, fur, [1, e > 0 ? 0 : Math.PI, 1.05 * s, 0.28 * s]).limb(P(e * 0.45, 0.55, 0.36), P(e * 0.4, 0.07, 0.42), 0.12 * s, 0.09 * s, fur, [1, e > 0 ? 0 : Math.PI, 1.05 * s, 0.28 * s]).limb(P(e * 0.24, 0.56, -0.36), P(e * 0.3, 0.28, -0.16), 0.17 * s, 0.11 * s, fur, [1, e > 0 ? Math.PI : 0, 0.56 * s, -0.36 * s]).limb(P(e * 0.3, 0.28, -0.16), P(e * 0.28, 0.06, -0.28), 0.1 * s, 0.08 * s, fur, [1, e > 0 ? Math.PI : 0, 0.56 * s, -0.36 * s]);
  return b.done();
}
/** a small four-footed one */
function small({ tone, belly = tone, h, L, w, snout = 1, ear = 1, tail = 0, tailTone = tone, tailUp = 0, sit = false, mask = null, foot = 0x2c2622 }) {
  const b = new Beast(), H = [2, 0, h * 1.1, L * 0.7], hy = sit ? h * 2.5 : h * 1.35, hz = sit ? L * 0.3 : L * 1.12, r = w * 0.78;
  if (sit) b.egg([0, h * 1.15, 0], [w, h * 1.2, w * 0.9], (x, y, z) => (z > w * 0.35 ? belly : tone), undefined, -0.1, 12); else b.egg([0, h * 1.05, 0], [w, w * 1.02, L], (x, y) => (y < h * 0.8 ? belly : typeof tone === 'function' ? tone(x, y, 0) : tone), undefined, 0, 14);
  b.limb([0, h * 1.15, sit ? L * 0.1 : L * 0.7], [0, hy, hz - r * 0.3], w * 0.7, r * 0.8, tone, H).egg([0, hy, hz], [r, r * 0.95, r * 1.1], tone, H).egg([0, hy - r * 0.25, hz + r * (0.75 + 0.35 * snout)], [r * 0.45, r * 0.4, r * 0.6 * snout], belly, H).egg([0, hy - r * 0.15, hz + r * (0.95 + 0.85 * snout)], [r * 0.18, r * 0.14, r * 0.12], 0x17110f, H, 0, 6);
  b.ears([0, hy + r * 0.8, hz - r * 0.15], [r * 0.3 * ear, r * 0.4 * ear, r * 0.16], tone, H, r * 0.6).eyes([0, hy + r * 0.22, hz + r * 0.85], r * (mask ? 0.16 : 0.12), r * 0.42, H); if (mask) for (const e of [-1, 1]) b.egg([e * r * 0.42, hy + r * 0.2, hz + r * 0.68], [r * 0.32, r * 0.3, r * 0.25], mask, H, 0, 7);
  if (tail) for (let i = 0; i < 6; i++) { const a = (k) => { const t = k / 6; return [0, h * 1.1 + Math.sin(t * 2.2) * tail * tailUp, -L * 0.9 - t * tail * (1 - tailUp * 0.5)]; }; b.limb(a(i), a(i + 1), w * 0.24, w * 0.22, typeof tailTone === 'function' ? tailTone(i) : tailTone, [3, 0, h, -L * 0.9], 6); }
  if (sit) for (const e of [-1, 1]) b.limb([e * w * 0.6, h * 1.7, w * 0.6], [e * w * 0.4, h * 1.15, w * 1.1], w * 0.24, w * 0.16, tone).egg([e * w * 0.7, h * 0.12, w * 0.6], [w * 0.3, h * 0.14, w * 0.7], foot); else b.legs(h * 0.95, w * 0.62, -L * 0.62, L * 0.6, w * 0.32, w * 0.2, typeof tone === 'function' ? tone(0, h * 2, 0) : tone, foot);
  return b.done();
}

const KINDS = {
  elephant() { const b = new Beast(), g = 0x8b8580, H = [2, 0, 2.3, 1.2];
    b.egg([0, 1.72, 0], [0.82, 0.88, 1.5], (x, y, z) => _c.set(g).multiplyScalar(0.92 + noise(x * 2, y * 3, z * 2) * 0.03).getHex(), undefined, 0, 20).egg([0, 1.8, -0.8], [0.76, 0.82, 0.75], g).legs(1.45, 0.48, -1.0, 0.95, 0.36, 0.25, g, 0x6d6863);
    b.egg([0, 2.35, 1.5], [0.47, 0.56, 0.5], g, H, 0, 14).egg([0, 2.68, 1.42], [0.34, 0.26, 0.34], g, H); for (const e of [-1, 1]) b.egg([e * 0.6, 2.2, 1.28], [0.34, 0.52, 0.07], (x) => (Math.abs(x) > 0.75 ? 0xa58f86 : g), H, 0.1).limb([e * 0.2, 2.02, 1.86], [e * 0.24, 1.72, 2.2], 0.06, 0.035, 0xefe6cf, H, 6);
    let p = [0, 2.2, 1.9]; for (let i = 1; i <= 8; i++) { const t = i / 8, q = [0, 2.2 - t * 1.75, 1.9 + Math.sin(t * 3) * 0.22]; b.limb(p, q, 0.2 - (i - 1) * 0.015, 0.2 - i * 0.015, g, H, 10); p = q; }
    return b.eyes([0, 2.4, 1.88], 0.035, 0.36, H).limb([0, 2.0, -1.5], [0, 0.95, -1.62], 0.06, 0.03, g, [3, 0, 2, -1.5], 6).egg([0, 0.85, -1.63], [0.05, 0.14, 0.05], 0x37312d, [3, 0, 2, -1.5], 0, 6).done(); },
  giraffe() { const b = new Beast(), H = [2, 0, 2.6, 0.9], pat = (x, y, z) => { const u = (y + z * 0.4) * 2.6, v = (z - y * 0.25 + x) * 2.6, f = (q) => Math.abs(q - Math.round(q)); return f(u + (Math.floor(v) % 2) * 0.5) < 0.09 || f(v) < 0.09 ? 0xf0dfb8 : 0xa5642c; };
    b.egg([0, 2.35, 0], [0.42, 0.52, 0.98], pat, undefined, -0.17, 40).legs(1.95, 0.24, -0.72, 0.66, 0.2, 0.085, (x, y, z) => (y < 0.95 ? 0xe9d7b0 : pat(x, y, z)), 0x3b2c22);
    let p = [0, 2.55, 0.75]; for (let i = 1; i <= 12; i++) { const t = i / 12, q = [0, 2.55 + t * 2.0, 0.75 + t * 0.95]; const g = new THREE.CylinderGeometry(0.27 - t * 0.15, 0.285 - t * 0.15, 0.22, 16, 2).rotateX(0.443).translate(0, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2); b.add(g, pat, H); p = q; } b.limb([0, 2.75, 0.68], [0, 4.6, 1.56], 0.05, 0.035, 0x8a5528, H, 6);
    return b.egg([0, 4.68, 1.86], [0.13, 0.15, 0.27], 0xc98d54, H, 0.35).egg([0, 4.56, 2.1], [0.09, 0.09, 0.15], 0xe6d0a4, H, 0.3).ears([0, 4.76, 1.64], [0.14, 0.045, 0.04], 0xd9b27c, H, 0.2).limb([-0.06, 4.8, 1.74], [-0.07, 4.97, 1.7], 0.025, 0.035, 0x4a3020, H, 6).limb([0.06, 4.8, 1.74], [0.07, 4.97, 1.7], 0.025, 0.035, 0x4a3020, H, 6).eyes([0, 4.72, 1.93], 0.026, 0.115, H).limb([0, 2.3, -0.98], [0, 1.4, -1.1], 0.045, 0.025, 0xb9793f, [3, 0, 2.3, -1], 6).egg([0, 1.25, -1.1], [0.05, 0.18, 0.05], 0x231a15, [3, 0, 2.3, -1], 0, 6).done(); },
  zebra() { const st = (x, y, z) => (Math.sin(z * 26 + y * 7 + Math.sin(y * 6) * 0.8) > 0 ? 0x1c1a1a : 0xf2efe8), ls = (x, y) => (Math.sin(y * 44) > 0.1 ? 0x1c1a1a : 0xf2efe8), b = new Beast(), H = [2, 0, 1.2, 0.6];
    b.egg([0, 1.05, 0], [0.3, 0.34, 0.76], st, undefined, 0, 44).legs(0.88, 0.17, -0.55, 0.52, 0.12, 0.055, ls, 0x1d1a18);
    for (let i = 0; i < 10; i++) { const t = (i + 0.5) / 10; b.add(new THREE.CylinderGeometry(0.2 - t * 0.075, 0.205 - t * 0.075, 0.09, 12, 1).rotateX(0.75).translate(0, 1.16 + t * 0.5, 0.58 + t * 0.44), i % 2 ? 0x1c1a1a : 0xf2efe8, H); } b.limb([0, 1.38, 0.52], [0, 1.82, 0.95], 0.05, 0.05, 0x1c1a1a, H, 6);
    return b.egg([0, 1.68, 1.12], [0.105, 0.125, 0.22], (x, y, z) => (Math.sin(z * 50) > 0 ? 0x1c1a1a : 0xf2efe8), H, 0.55, 20).egg([0, 1.55, 1.3], [0.08, 0.08, 0.1], 0x2a2524, H).ears([0, 1.85, 1.0], [0.03, 0.09, 0.02], 0xd8d4cc, H, 0.075).eyes([0, 1.73, 1.16], 0.018, 0.095, H).limb([0, 1.15, -0.74], [0, 0.6, -0.86], 0.035, 0.06, 0x24201f, [3, 0, 1.1, -0.75], 6).done(); },
  rhino() { const b = new Beast(), g = 0x938d84, H = [2, 0, 1.2, 1.0]; b.egg([0, 1.12, 0], [0.6, 0.62, 1.2], g, undefined, 0, 18).egg([0, 1.32, 0.72], [0.48, 0.5, 0.5], g).legs(0.85, 0.36, -0.8, 0.8, 0.27, 0.18, g, 0x77716a); return b.limb([0, 1.25, 1.0], [0, 1.02, 1.45], 0.4, 0.3, g, H).egg([0, 0.9, 1.72], [0.27, 0.27, 0.42], g, H, 0.35).limb([0, 1.02, 1.98], [0, 1.5, 2.16], 0.11, 0.015, 0x6b6258, H).limb([0, 1.12, 1.74], [0, 1.36, 1.8], 0.09, 0.02, 0x6b6258, H).ears([0, 1.35, 1.38], [0.06, 0.13, 0.05], g, H, 0.19).eyes([0, 1.02, 1.78], 0.025, 0.25, H).limb([0, 1.35, -1.15], [0, 0.8, -1.26], 0.05, 0.03, g, [3, 0, 1.3, -1.15], 6).done(); },
  lion: () => cat({ coat: () => 0xc99b5c, mane: 0x6e3f1d, tuft: 0x3a2413, h: 0.92, L: 0.84 }),
  lioness: () => cat({ coat: () => 0xcfa468, tuft: 0x3a2413, h: 0.84, L: 0.8 }),
  tiger: () => cat({ coat: (x, y, z) => (Math.sin(z * 24 + Math.sin(y * 9 + x * 4) * 1.3) > 0.62 ? 0x1c1512 : 0xd9772b), belly: 0xf1e7d6, h: 0.8, L: 0.82, tail: 1 }),
  gorilla: () => ape(0x1f1e20, 0x2b2726, 1.02, 0x77787c), orangutan: () => ape(0xa24a1c, 0x5b4038, 0.82),
  baboon: () => small({ tone: 0xa9a296, belly: 0xc98f80, h: 0.5, L: 0.34, w: 0.17, snout: 1.5, ear: 0.7, tail: 0.45, tailUp: 0.5 }),
  lemur: () => small({ tone: 0x8d8b8a, belly: 0xefebe4, h: 0.24, L: 0.2, w: 0.095, snout: 1.1, ear: 1.2, tail: 0.62, tailUp: 0.9, tailTone: (i) => (i % 2 ? 0xf0ede6 : 0x18181a), mask: 0x18181a }),
  dingo: () => small({ tone: 0xc58b4e, belly: 0xeeddbc, h: 0.5, L: 0.42, w: 0.14, snout: 1.4, ear: 1.3, tail: 0.36, tailUp: 0.2, foot: 0xe8dcc0 }),
  roo: () => hopper(0xa9643c, 0xe0c7a4, 1.12), wallaby: () => hopper(0x7d6f62, 0xc9b79c, 0.72),
  emu: () => bird({ body: 0x54443a, neck: 0x3c3a40, h: 0.85, bw: 0.36, nl: 0.62, bill: 0x2f2a2a }), cassowary: () => bird({ body: 0x17161a, neck: 0x2b5fb0, head: 0x3f86c9, h: 0.75, bw: 0.36, nl: 0.45, bill: 0x2b2624, casque: 0x8a7a5c }),
  pelican: () => bird({ body: 0xf2f0ea, h: 0.22, bw: 0.25, nl: 0.42, bill: 0xf0b7a0, billL: 0.4, pouch: 0xeba58d, legTone: 0x5a6470 }), ibis: () => bird({ body: 0xf0eee8, neck: 0x1c1b1c, h: 0.3, bw: 0.15, nl: 0.2, bill: 0x1c1b1c, billL: 0.2, legTone: 0x6a4a42 }),
  penguin() { const b = new Beast(), n = 0x35507a, w = 0xf3f3ef; b.egg([0, 0.2, 0], [0.085, 0.165, 0.085], (x, y, z) => (z > 0.02 ? w : n), undefined, -0.08, 16).egg([0, 0.38, 0.015], [0.055, 0.058, 0.062], n, [2, 0, 0.32, 0]).limb([0, 0.375, 0.06], [0, 0.365, 0.115], 0.014, 0.006, 0x23282f, [2, 0, 0.32, 0], 6).eyes([0, 0.392, 0.055], 0.008, 0.033, [2, 0, 0.32, 0]); for (const e of [-1, 1]) b.egg([e * 0.095, 0.21, -0.01], [0.014, 0.1, 0.036], n, [1, e * 1.6, 0.3, 0], 0, 7).egg([e * 0.04, 0.012, 0.035], [0.03, 0.012, 0.05], 0xd9a79a, [1, e > 0 ? 0 : 3.14, 0.1, 0], 0, 6); return b.done(); },
  seal() { const b = new Beast(), g = 0x4b3f38, H = [2, 0, 0.5, 0.45]; b.egg([0, 0.3, -0.1], [0.26, 0.27, 0.72], g, undefined, -0.18, 14).limb([0, 0.42, 0.42], [0, 0.82, 0.66], 0.22, 0.13, g, H).egg([0, 0.9, 0.73], [0.12, 0.12, 0.16], g, H).egg([0, 0.86, 0.87], [0.065, 0.06, 0.07], 0x6d5d52, H).eyes([0, 0.94, 0.83], 0.018, 0.06, H); for (const e of [-1, 1]) b.egg([e * 0.32, 0.1, 0.25], [0.24, 0.035, 0.11], 0x2f2724, [1, e, 0.2, 0.25]).egg([e * 0.1, 0.07, -0.88], [0.07, 0.03, 0.2], 0x2f2724); return b.done(); },
  tapir: () => small({ tone: 0x2a292b, belly: 0x2a292b, h: 0.62, L: 0.72, w: 0.32, snout: 1.7, ear: 0.7 }), peccary: () => small({ tone: 0x5d544c, h: 0.32, L: 0.34, w: 0.16, snout: 1.6, ear: 0.7 }), wombat: () => small({ tone: 0x7a6450, h: 0.2, L: 0.36, w: 0.2, snout: 0.7, ear: 0.7 }), otter: () => small({ tone: 0x6a4a35, belly: 0xd6bf9f, h: 0.13, L: 0.3, w: 0.085, snout: 0.8, ear: 0.5, tail: 0.36 }),
  koala: () => small({ tone: 0x9a9a9c, belly: 0xe8e4dd, h: 0.2, L: 0.2, w: 0.16, snout: 0.5, ear: 1.7, sit: true }), meerkat: () => small({ tone: 0xc2a075, belly: 0xe7d6b6, h: 0.12, L: 0.08, w: 0.055, snout: 1, ear: 0.5, sit: true, mask: 0x3a2c22 }),
  tortoise() { const b = new Beast(), H = [2, 0, 0.35, 0.45]; b.add(new THREE.SphereGeometry(1, 14, 7, 0, 6.2832, 0, 1.62).scale(0.46, 0.44, 0.6).translate(0, 0.2, 0), (x, y, z) => (Math.sin(x * 17) * Math.sin(z * 14) > -0.12 ? 0x5a4d36 : 0x3a3225)).legs(0.24, 0.32, -0.35, 0.35, 0.11, 0.1, 0x5f5748, 0x4a4438); return b.limb([0, 0.28, 0.5], [0, 0.42, 0.78], 0.09, 0.07, 0x6a6152, H).egg([0, 0.45, 0.85], [0.08, 0.075, 0.11], 0x6a6152, H).eyes([0, 0.48, 0.91], 0.012, 0.06, H).done(); }
};
// how many live in a yard (by its size), how fast they stroll, how far a head goes down to feed
const HABIT = { elephant: [400, 0.9, 0.25, 4], giraffe: [260, 1.1, 0.5, 4], zebra: [220, 1.2, 1.05, 6], rhino: [300, 0.8, 0.35, 2], lion: [900, 0.8, 0.3, 1], lioness: [500, 0.9, 0.3, 3], tiger: [350, 1, 0.3, 2], gorilla: [380, 0.7, 0.3, 5], orangutan: [150, 0.6, 0.3, 4], baboon: [70, 0.9, 0.7, 10], lemur: [140, 0.8, 0.5, 9], dingo: [160, 1.2, 0.6, 3], roo: [600, 0.5, 0.75, 10], wallaby: [60, 0.4, 0.7, 6], emu: [140, 1, 0.9, 5], cassowary: [110, 0.8, 0.7, 2], pelican: [60, 0.5, 0.2, 7], ibis: [90, 0.6, 1.1, 9], penguin: [18, 0.35, 0.2, 14], seal: [90, 0.25, 0.15, 4], tapir: [160, 0.7, 0.4, 2], peccary: [50, 0.7, 0.6, 5], wombat: [70, 0.3, 0.3, 3], otter: [40, 0.7, 0.3, 3], koala: [45, 0, 0.15, 4], meerkat: [12, 0, 0.2, 9], tortoise: [60, 0.08, 0.2, 4] };
const RANGE = 260;

function material() {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88 });
  const rig = attribute('aRig', 'vec4'), at = attribute('iAt', 'vec4'), pose = attribute('iPose', 'vec4'); // at: x y z yaw; pose: stride, walk, dip, scale
  const leg = rig.x.equal(1).select(float(1), 0), head = rig.x.equal(2).select(float(1), 0), tail = rig.x.equal(3).select(float(1), 0);
  const ang = leg.mul(sin(pose.x.add(rig.y)).mul(0.42).mul(pose.y)).add(head.mul(pose.z.add(sin(time.mul(0.9).add(at.x)).mul(0.03))));
  const sway = tail.mul(sin(time.mul(1.7).add(at.z)).mul(0.22));
  const turn = (v, pivot) => { // about x at the joint, then the tail's sway and the beast's heading about y
    const y = v.y.sub(pivot.x), z = v.z.sub(pivot.y), c = cos(ang), s = sin(ang), Y = y.mul(c).sub(z.mul(s)), Z = y.mul(s).add(z.mul(c));
    const sc = cos(sway), ss = sin(sway), X1 = v.x.mul(sc).add(Z.mul(ss)), Z1 = Z.mul(sc).sub(v.x.mul(ss)).add(pivot.y), k = cos(at.w), q = sin(at.w);
    return vec3(X1.mul(k).add(Z1.mul(q)), Y.add(pivot.x), Z1.mul(k).sub(X1.mul(q)));
  };
  m.positionNode = turn(positionGeometry, rig.zw).mul(pose.w).add(at.xyz);
  m.normalNode = transformNormalToView(turn(normalGeometry, vec4(0).xy)).toVarying().normalize();
  return m;
}

export function createZooAnimals({ scene }) {
  const root = new THREE.Group(); root.name = 'ZooAnimals'; scene.add(root);
  const rnd = seeded(2026), mat = material(), herds = new Map(), all = [];
  const free = (y, x, z, m = 1.1) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([a, b]) => inPlan(y.p, x + a, z + b)) && !y.solids.some((p) => inPlan(p, x, z) || inPlan(p, x + 1, z) || inPlan(p, x - 1, z) || inPlan(p, x, z + 1) || inPlan(p, x, z - 1));
  const spot = (y, m) => { for (let i = 0; i < 40; i++) { const x = y.box[0] + rnd() * (y.box[2] - y.box[0]), z = y.box[1] + rnd() * (y.box[3] - y.box[1]); if (free(y, x, z, m)) return [x, z]; } return null; };
  const settle = (y, kind) => {
    const [per, speed, dip, most] = HABIT[kind], n = Math.max(1, Math.min(most, Math.round(y.area / per))), big = Math.min(2, speed * 1.4 + 0.3);
    for (let i = 0; i < n; i++) { const at = spot(y, big) || spot(y, 0.4); if (!at) continue; const a = { y, kind, x: at[0], z: at[1], yaw: rnd() * 6.283, to: null, wait: rnd() * 9, stride: rnd() * 6, walk: 0, dip: 0, want: 0, speed, max: dip, s: 0.88 + rnd() * 0.22 }; (herds.get(kind) || herds.set(kind, []).get(kind)).push(a); all.push(a); }
  };
  const solids = [...BUILDINGS, ...PONDS];
  for (const y of YARDS) {
    if (!y.species || !KINDS[y.species]) continue;
    y.solids = solids.filter((s) => s.box[0] < y.box[2] && s.box[2] > y.box[0] && s.box[1] < y.box[3] && s.box[3] > y.box[1] && !['seal', 'penguin', 'otter'].includes(y.species)).map((s) => s.p);
    settle(y, y.species); if (y.species === 'lion') settle(y, 'lioness');
  }
  { const e = Array.from({ length: 16 }, (_, i) => [AVIARY.x + Math.cos(i * 0.3927) * AVIARY.rx * 0.75, AVIARY.z + Math.sin(i * 0.3927) * AVIARY.rz * 0.7]), xs = e.map((p) => p[0]), zs = e.map((p) => p[1]); settle({ p: e, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], c: [AVIARY.x, AVIARY.z], area: 900, solids: solids.map((s) => s.p) }, 'ibis'); }
  let tris = 0;
  for (const [kind, list] of herds) {
    const src = KINDS[kind](), g = new THREE.InstancedBufferGeometry(); for (const k of ['position', 'normal', 'color', 'aRig']) g.setAttribute(k, src.attributes[k]);
    g.instanceCount = list.length; tris += (src.attributes.position.count / 3) * list.length;
    list.at = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4).setUsage(THREE.DynamicDrawUsage); list.pose = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iAt', list.at); g.setAttribute('iPose', list.pose);
    const m = new THREE.Mesh(g, mat); m.name = `Zoo ${kind}`; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.visible = false; root.add(m); list.mesh = m; write(list);
  }
  function write(list) { list.forEach((a, i) => { list.at.array.set([a.x, terrainHeight(a.x, a.z) + 0.43, a.z, a.yaw], i * 4); list.pose.array.set([a.stride, a.walk, a.dip, a.s], i * 4); }); list.at.needsUpdate = list.pose.needsUpdate = true; }
  function step(a, dt) {
    if (a.to) {
      const dx = a.to[0] - a.x, dz = a.to[1] - a.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz); let t = ((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      a.yaw += Math.max(-1, Math.min(1, t)) * dt * 1.6; const go = Math.abs(t) < 0.7 ? 1 : 0.25; a.walk += (go - a.walk) * Math.min(1, dt * 3);
      const nx = a.x + Math.sin(a.yaw) * a.speed * a.walk * dt, nz = a.z + Math.cos(a.yaw) * a.speed * a.walk * dt;
      if (d < 0.6 || !free(a.y, nx, nz, 0.5)) { a.to = null; a.wait = 4 + Math.random() * 14; a.want = Math.random() < 0.65 ? a.max : -0.08; } else { a.x = nx; a.z = nz; }
      a.stride += dt * (2.2 + a.speed * 4.2) * a.walk; a.want = d < 0.6 ? a.want : 0;
    } else {
      a.walk += -a.walk * Math.min(1, dt * 4); a.wait -= dt;
      if (Math.random() < dt * 0.12) a.want = a.want > 0.1 ? -0.05 : a.max;
      if (a.wait <= 0 && a.speed > 0) { for (let i = 0; i < 8; i++) { const r = 3 + Math.random() * 10, q = a.yaw + (Math.random() - 0.5) * 3, x = a.x + Math.sin(q) * r, z = a.z + Math.cos(q) * r; if (free(a.y, x, z, 1)) { a.to = [x, z]; a.want = 0; break; } } if (!a.to) a.wait = 3; }
    }
    a.dip += (a.want - a.dip) * Math.min(1, dt * 1.6);
  }
  return {
    group: root, all, herds, stats: { kinds: herds.size, animals: all.length, tris: Math.round(tris) },
    update(dt, eye) {
      const away = eye.z > -3150 || eye.x < -900 || eye.x > 800; if (away) { if (root.visible) root.visible = false; return; }
      root.visible = true; dt = Math.min(dt, 0.1);
      for (const [, list] of herds) { let d = Infinity; for (const a of list) d = Math.min(d, Math.hypot(a.x - eye.x, a.z - eye.z)); const on = d < RANGE; list.mesh.visible = on; if (!on) continue; if (d < 140) for (const a of list) step(a, dt); write(list); }
    }
  };
}

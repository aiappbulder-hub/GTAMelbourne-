// The burnt wreck of a car that blew up: thrown into the air (js/car-tumble.js), rolling, landing on whatever cars are there, then lying where it
// stopped: solid, smouldering, and towed off once nobody is looking. Traffic cars stay in js/traffic.js's list (`v.blast` tells it how to draw
// them, v.x / v.z / v.yaw keep them solid); police cars and the player's own leave a charred copy that this file owns. At most MAX lie about.
import * as THREE from 'three/webgpu';
import { positionLocal, vec3, mix, sin, smoothstep, mx_noise_float } from 'three/tsl';
import { createTumble, boxHull } from './car-tumble.js';
import { collisionBody, buildingContact } from './controllers.js';
import { QUALITY } from './quality.js';

export const WRECK = { max: QUALITY === 'low' ? 5 : 9, life: 60, longest: 72, flames: 11, smoke: 34 };
const rnd = (a, b) => a + Math.random() * (b - a);

/** Burnt paint: soot, with rust and pale ash in patches */
export function charMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0.08 }), p = positionLocal;
  // (uneven noise at two sizes, so it never reads as a pattern)
  const a = mx_noise_float(p.mul(1.3)), b = mx_noise_float(p.mul(vec3(4.7, 9, 3.9)).add(7.3));
  m.colorNode = mix(mix(vec3(0.012, 0.011, 0.0105), vec3(0.026, 0.017, 0.012), smoothstep(-0.1, 0.7, a)), vec3(0.036, 0.034, 0.032), smoothstep(0, 0.8, b).mul(0.45));
  return m;
}

const NOT_BODY = /shadow|spill|beam|glow|halo|driver|occupant|passenger/i;
export const isBody = (o) => o.isMesh && !o.isSkinnedMesh && !NOT_BODY.test(o.name) && !NOT_BODY.test(o.parent?.name || '') && ![].concat(o.material).some((m) => m?.blending === THREE.AdditiveBlending);
/** One or two wheels are blown off (hidden; putWheelsBack undoes it) */
export function blowWheels(root) {
  const found = [];
  (function walk(o) { for (const c of o.children) { if (/wheel/i.test(c.name) && !/steer/i.test(c.name)) found.push(c); else walk(c); } })(root);
  if (found.length < 4 || root.userData.blown) return;
  const k = Math.floor(Math.random() * found.length); root.userData.blown = Math.random() < 0.5 ? [found[k]] : [found[k], found[(k + 1) % found.length]];
  for (const w of root.userData.blown) w.visible = false;
}
export function putWheelsBack(root) { for (const w of root.userData.blown || []) w.visible = true; delete root.userData.blown; }

// The model's outermost points in 26 directions, in its own frame: what it will rest on
const DIRS = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push([x, y, z * 0.7]);
const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
export function hullOf(root) {
  const best = DIRS.map(() => [-1e9, null]); root.updateWorldMatrix(true, true); inv.copy(root.matrixWorld).invert();
  let n = 0;
  (function walk(o) {
    if (!o.visible && o !== root) return;
    if (isBody(o) && o.geometry.attributes.position?.array.length) {
      const pos = o.geometry.attributes.position, e = rel.multiplyMatrices(inv, o.matrixWorld).elements, step = Math.max(1, Math.floor(pos.count / 6000));
      for (let i = 0; i < pos.count; i += step) {
        const a = pos.getX(i), b = pos.getY(i), c = pos.getZ(i), x = e[0] * a + e[4] * b + e[8] * c + e[12], y = e[1] * a + e[5] * b + e[9] * c + e[13], z = e[2] * a + e[6] * b + e[10] * c + e[14];
        if (Math.abs(x) > 1.7 || Math.abs(z) > 5 || y < -0.4 || y > 3.6) continue;
        n++;
        for (let d = 0; d < DIRS.length; d++) { const D = DIRS[d], h = D[0] * x + D[1] * y + D[2] * z, B = best[d]; if (h > B[0] + 1e-4) { B[0] = h; B[1] = [x, y, z]; } }
      }
    }
    for (const c of o.children) walk(c);
  })(root);
  if (n < 50) return null;
  const out = []; for (const [, p] of best) if (p && !out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.03)) out.push(p);
  const w = Math.max(...out.map((p) => p[0])) - Math.min(...out.map((p) => p[0])), l = Math.max(...out.map((p) => p[2])) - Math.min(...out.map((p) => p[2]));
  return out.length >= 6 && w > 1 && l > 2 ? out : null;
}

/** env: { scene, cm, trafficSystem, cfx, camera(), hurt(v, dmg), sound(kind, dist), player() -> { x, y, z, onFoot }, hitPlayer(dmg, x, z), gentle() (nobody is hurt) } */
export function createWrecks(env) {
  const { cm, trafficSystem, cfx } = env, list = [], fx = cfx.fx, contact = { nx: 0, nz: 0, depth: 0 }, q = new THREE.Quaternion(), qy = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), off = new THREE.Vector3();
  const ground = (x, z, y) => cm.getGroundHeight(x, z, 'person', y) ?? 0;
  function walls(b) {
    const body = collisionBody('car', 1.2, b.yaw), y = b.y;
    for (const c of cm.nearColliders(b.p[0], b.p[2], 7)) {
      if (!buildingContact(c, b.p[0], Math.max(b.floor, y), b.p[2], body, contact) || contact.depth > 2.6) continue;
      const { nx, nz, depth } = contact, vn = b.v[0] * nx + b.v[2] * nz;
      b.p[0] += nx * depth; b.p[2] += nz * depth;
      if (vn < 0) { b.v[0] -= nx * vn * 1.3; b.v[2] -= nz * vn * 1.3; b.w[1] += rnd(-0.8, 0.8); }
    }
  }
  const dist = (x, z) => { const p = env.player(); return Math.hypot(p.x - x, p.z - z); };
  const seen = (e) => { const c = env.camera(); if (!c) return false; const m = c.matrixWorld.elements, dx = e.b.p[0] - m[12], dz = e.b.p[2] - m[14], d = Math.hypot(dx, dz); return d < 9 || (d < 170 && (-dx * m[8] - dz * m[10]) / (d * Math.hypot(m[8], m[10]) || 1) > 0.4); };

  /** o: { v (a traffic car) or root (a charred copy, js/car-fire.js hulk), x, y, z, yaw, halfL, halfW, away: [x, z] (thrown this way, if any), power } */
  function add(o) {
    const v = o.v || null, heavy = (o.halfL || 2.2) > 2.6 ? 0.72 : 1, k = heavy * (o.power || 1), a = o.away ? Math.atan2(o.away[0], o.away[1]) + rnd(-0.5, 0.5) : rnd(0, 6.28), out = rnd(1.6, 3.6) * k;
    const shape = v ? v.blastRoot : o.root, saved = shape && !v ? shape.quaternion.clone() : null;
    const side = Math.random() < 0.5 ? -1 : 1, hull = (shape && hullOf(shape)) || boxHull(o.halfW || 0.92, o.halfL || 2.2);
    if (saved) shape.quaternion.copy(saved);
    const e = { v, root: v ? null : o.root, gen: v?.carGen || 0, t: 0, puffT: 0, flameT: 0, soundT: 0, hit: new Set(), hitPlayer: false, key: {},
      b: createTumble({ x: o.x, y: o.y + 0.05, z: o.z, yaw: o.yaw, hull, vel: [Math.sin(a) * out, rnd(7.4, 9.6) * Math.sqrt(k), Math.cos(a) * out], spin: [rnd(-1.5, 1.5) * k, rnd(-1, 1), side * rnd(3, 6) * k], ground, walls,
        onHit: (sp) => { if (sp > 2.4 && e.soundT <= 0) { e.soundT = 0.3; land(e, sp); } } }) };
    const b = e.b;
    e.halfW = o.halfW || b.halfW; e.halfL = o.halfL || b.halfL;
    if (v) v.blast = { e, pose: (obj) => { obj.position.set(b.x, b.y, b.z); obj.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]); } };
    list.push(e); follow(e);
    if (list.length > WRECK.max) { const spare = list.filter((w) => w !== e && w.b.rest); remove(spare.find((w) => !seen(w)) || spare[0] || list[0]); }
    return e;
  }
  function land(e, sp) {
    const b = e.b, d = dist(b.p[0], b.p[2]);
    env.sound('carland', d, Math.min(1, sp / 8));
    fx.scrape(b.p[0], b.floor, b.p[2], b.v[0], b.v[2], fx.low ? 5 : 10);
    if (d < 90) for (let i = 0; i < 2; i++) fx.puff(b.p[0] + rnd(-1, 1), b.floor + 0.3, b.p[2] + rnd(-1, 1), 0.9, 0.15, 0.9);
  }
  function follow(e) { // the solid thing goes where the body goes
    const b = e.b, v = e.v;
    if (v) {
      v.x = v.prevX = b.p[0]; v.z = v.prevZ = b.p[2]; v.yaw = b.yaw; v.yawOffset = 0; v.tx = Math.sin(b.yaw); v.tz = Math.cos(b.yaw);
      v.vx = v.vz = v.yawVel = v.speed = v.acc = v.pitch = v.roll = v.pitchVel = v.rollVel = 0; if (v.y !== undefined) v.y = b.floor;
    } else { e.root.position.set(b.x, b.y, b.z); e.root.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]); e.root.updateMatrixWorld(true); }
    if (b.rest && !e.lain) e.lain = { x: b.p[0], z: b.p[2], yaw: b.yaw, dy: b.y - ground(b.p[0], b.p[2], b.p[1]), ox: b.x - b.p[0], oz: b.z - b.p[2], q: b.q.slice() };
  }
  // lying still, a traffic wreck can still be shunted along by a car (js/traffic.js moves v): the drawing goes with it, lying as it lay
  function shunted(e) {
    const v = e.v, l = e.lain, b = e.b;
    if (!v || !l) return;
    if (Math.abs(v.x - b.p[0]) + Math.abs(v.z - b.p[2]) + Math.abs(v.yaw - b.yaw) < 0.002) return;
    qy.setFromAxisAngle(Y, v.yaw - l.yaw); q.fromArray(l.q).premultiply(qy); off.set(l.ox, 0, l.oz).applyQuaternion(qy);
    b.q = q.toArray(); b.p[0] = v.x; b.p[2] = v.z; b.yaw = v.yaw; b.x = v.x + off.x; b.z = v.z + off.z; b.y = ground(v.x, v.z, b.p[1]) + l.dy; b.p[1] = b.y + 0.7; b.floor = b.y - l.dy;
    v.tx = Math.sin(v.yaw); v.tz = Math.cos(v.yaw);
  }
  // it comes down on, or rolls into, other cars and people
  function others(e) {
    const b = e.b, sp = Math.hypot(b.v[0], b.v[2]) + Math.abs(b.v[1]) * 0.6;
    if (b.p[1] - b.floor > 2.3 || b.t < 0.25) return;
    for (const o of trafficSystem.cars) {
      if (o === e.v || o.driven || !(o.edge || o.parked)) continue;
      const dx = o.x - b.p[0], dz = o.z - b.p[2], d = Math.hypot(dx, dz), reach = 2.1 + (o.halfWidth || 0.9) * 0.6;
      if (d > reach || d < 1e-3) continue;
      const nx = dx / d, nz = dz / d, give = (reach - d) * 0.35; b.p[0] -= nx * give; b.p[2] -= nz * give;
      const vn = b.v[0] * nx + b.v[2] * nz; if (vn > 0) { b.v[0] -= nx * vn * 1.2; b.v[2] -= nz * vn * 1.2; }
      if (e.hit.has(o) || o.blast) continue;
      e.hit.add(o); trafficSystem.barge(o, nx * (1.5 + Math.max(0, vn) * 0.7), nz * (1.5 + Math.max(0, vn) * 0.7), rnd(-0.8, 0.8)); if (sp > 2) env.hurt(o, 55);
    }
    if (sp < 2.5 || b.p[1] - b.floor > 1.7) return;
    for (const p of trafficSystem.peds) if (p.placed && !p.dead && Math.abs(p.x - b.p[0]) < 1.7 && Math.abs(p.z - b.p[2]) < 1.7) { if (env.gentle()) trafficSystem.scarePeds(p.x, p.z, 1, 8); else trafficSystem.floorPed(p, b.p[0], b.p[2], 4); }
    const P = env.player(); if (P.onFoot && !e.hitPlayer && Math.hypot(P.x - b.p[0], P.z - b.p[2]) < 1.7 && Math.abs(P.y - b.floor) < 2) { e.hitPlayer = true; env.hitPlayer(30, b.p[0], b.p[2]); }
  }
  function remove(e) {
    const i = list.indexOf(e); if (i < 0) return; list.splice(i, 1);
    if (seen(e)) for (let k = 0; k < 5; k++) fx.puff(e.b.p[0] + rnd(-1.5, 1.5), e.b.floor + 0.6, e.b.p[2] + rnd(-1.5, 1.5), 1.7, 0.6, 2);
    const v = e.v;
    if (!v) { cfx.dropHulk(e.root); return; }
    if (v.blast?.e !== e) return;
    v.blast = null; if (v.carGen === e.gen || (v.carGen || 0) === e.gen) { if (!v.driven) { v.parked = false; v.edge = v.move = v.conn = v.trail = v.commit = null; v.claimed = false; v.speed = 0; } }
  }
  function update(dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i], b = e.b, v = e.v;
      if (v && ((v.carGen || 0) !== e.gen || !v.burnt || v.blast?.e !== e)) { if (v.blast?.e === e) v.blast = null; list.splice(i, 1); continue; } // (back in the traffic, whole)
      e.t += dt; e.soundT -= dt;
      if (!b.rest) { others(e); b.step(dt); follow(e); if (b.rest) cfx.fx.scorch(b.p[0], b.floor, b.p[2], 2.6); } else shunted(e);
      const near = dist(b.p[0], b.p[2]) < 140;
      if (near && e.t < WRECK.flames && (e.flameT -= dt) <= 0) { e.flameT = 0.13 + e.t * 0.02; cfx.flame(b.p[0] + rnd(-0.6, 0.6), b.p[1] + 0.25, b.p[2] + rnd(-0.6, 0.6), 2.6 * (1 - (e.t / WRECK.flames) * 0.6)); }
      if (near && e.t < WRECK.smoke && (e.puffT -= dt) <= 0) { e.puffT = (b.rest ? 0.3 : 0.09) * (fx.low ? 1.5 : 1) * (1 + (e.t / WRECK.smoke) * 2) * Math.max(1, list.length / 3); fx.puff(b.p[0], b.p[1] + 0.5, b.p[2], e.t < WRECK.flames ? 1.1 : 0.7, 0.85, 2.6); }
      if (e.t > WRECK.life && (e.t > WRECK.longest || !seen(e))) remove(e);
    }
  }
  return {
    list, add, update, remove,
    has: (v) => list.some((e) => e.v === v), of: (v) => list.find((e) => e.v === v),
    get burning() { return list.find((e) => e.t < WRECK.flames) || null; },
    /** The wrecks that are not traffic cars, as solid boxes */
    boxes: () => list.filter((e) => !e.v).map((e) => ({ key: e.key, kind: 'parked', x: e.b.p[0], y: e.b.floor, z: e.b.p[2], yaw: e.b.yaw, halfL: e.halfL, halfW: e.halfW, speed: 0, mass: 1600, still: true }))
  };
}

// js/viewmodel.js: the gun and hands seen in first person (js/gun-aim.js). The weapon's own model (js/weapons.js) held in
// front of the camera with two gloved hands and sleeves, moved by what the player does: it trails a turn of the view a little,
// bobs with the step, drops for a sprint, kicks for a shot, comes up to the eye to aim, tips over for a reload and rises
// from below when drawn. Everything is worked out in the camera's space and placed after the camera, so it can't shake
// against the view.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPON_BY_ID, buildWeaponModel } from './weapons.js';

const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
// hip and ads: the gun's origin in camera space (x right, y up, z back). ads: its sights on the middle of the view.
// grip / fore: where each hand is on the gun (gun space: +z the muzzle, +x the left); under: the fore hand is palm up
const POSE = {
  pistol: { hip: [0.13, -0.17, -0.4], ads: [0, -0.094, -0.4], grip: [0, -0.04, -0.02], fore: [0.012, -0.055, -0.005] },
  uzi: { hip: [0.14, -0.19, -0.36], ads: [0, -0.13, -0.34], grip: [0, -0.035, -0.03], fore: [0, 0.0, 0.17], under: true },
  shotgun: { hip: [0.14, -0.19, -0.3], ads: [0, -0.1, -0.24], grip: [0, -0.035, -0.02], fore: [0, 0.0, 0.3], under: true },
  m4: { hip: [0.14, -0.2, -0.3], ads: [0, -0.129, -0.24], grip: [0, -0.04, -0.03], fore: [0, 0.03, 0.31], under: true },
  sniper: { hip: [0.15, -0.21, -0.28], ads: [0, -0.125, -0.2], grip: [0, -0.04, -0.03], fore: [0, 0.01, 0.34], under: true },
  rocket: { hip: [0.17, -0.2, -0.3], ads: [0.08, -0.2, -0.28], grip: [0, -0.03, 0], fore: [0, -0.03, 0.28] }
};
const KICK = { pistol: 0.75, uzi: 0.4, shotgun: 1.5, m4: 0.5, sniper: 1.6, rocket: 1.8 };

export function createViewmodel({ scene, camera }) {
  const root = new THREE.Group(); root.name = 'Viewmodel'; root.visible = false; scene.add(root);
  root.scale.setScalar(0.3); // (small and close to the eye: it looks the same, and never pokes through a wall)
  const gun = new THREE.Group(); root.add(gun);
  const skin = new THREE.MeshStandardNodeMaterial({ color: 0x1d1f22, roughness: 0.85 }), sleeve = new THREE.MeshStandardNodeMaterial({ color: 0x2f3a46, roughness: 0.95 });
  const models = {};
  const flat = (o) => o.traverse((m) => { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; });
  // a gloved fist (palm and four curled fingers round +y, thumb over) and a forearm that runs back from it
  function makeHand(side) {
    const h = new THREE.Group(), add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); h.add(m); return m; };
    add(new RoundedBoxGeometry(0.034, 0.086, 0.07, 2, 0.015), skin, -side * 0.026, 0, -0.012);
    const f = new THREE.CapsuleGeometry(0.0105, 0.038, 3, 8);
    for (let i = 0; i < 4; i++) add(f, skin, side * 0.002, 0.031 - i * 0.021, 0.034, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) add(f, skin, side * 0.026, 0.031 - i * 0.021, 0.012, Math.PI / 2, 0);
    add(new THREE.CapsuleGeometry(0.0115, 0.04, 3, 8), skin, side * 0.012, 0.05, 0.0, Math.PI / 2 - 0.3, 0);
    const arm = new THREE.Group(); h.add(arm);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.045, 14).rotateX(Math.PI / 2).translate(0, 0, -0.03), skin);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.058, 0.42, 14).rotateX(Math.PI / 2).translate(0, 0, -0.25), sleeve);
    arm.add(cuff, tube); h.userData.arm = arm;
    return h;
  }
  const right = makeHand(-1), left = makeHand(1);
  gun.add(right, left);
  const magM = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.13, 0.05, 1, 0.005), new THREE.MeshStandardNodeMaterial({ color: 0x1b1c1e, roughness: 0.4, metalness: 0.7 }));
  gun.add(magM);
  const S = { id: null, draw: 0, x: 0, y: 0, yaw: null, pitch: 0, step: 0, move: 0, run: 0, k: 0, kv: 0, side: 0, air: 0 };
  const muzzle = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), O = new THREE.Vector3();
  // the forearm from the wrist towards an elbow at (ex, ey, ez) in gun space
  function armTo(h, ex, ey, ez) {
    v.set(h.position.x - ex, h.position.y - ey, h.position.z - ez).normalize();
    m4.lookAt(v, O, up); // (+z towards v)
    q.setFromRotationMatrix(m4);
    h.userData.arm.quaternion.copy(h.quaternion).invert().multiply(q);
  }
  /** Each frame, after the camera. o: { on, id, k (0..1 to the eye), yaw, pitch, speed, sprint, air, reload (0..1), fired } */
  function update(dt, o) {
    const P = POSE[o.id];
    if (!o.on || !P) { root.visible = false; S.yaw = null; S.id = null; return; }
    root.visible = true;
    if (S.id !== o.id) {
      S.id = o.id; S.draw = 0; S.k = S.kv = 0;
      for (const [id, m] of Object.entries(models)) m.visible = id === o.id;
      if (!models[o.id]) { const m = models[o.id] = buildWeaponModel(o.id); flat(m); gun.add(m); }
    }
    S.draw = Math.min(1, S.draw + dt / 0.32);
    // how far behind the view it hangs, from how fast the view turns
    if (S.yaw === null) { S.yaw = o.yaw; S.pitch = o.pitch; }
    const dy = Math.atan2(Math.sin(o.yaw - S.yaw), Math.cos(o.yaw - S.yaw)), dp = o.pitch - S.pitch;
    S.yaw = o.yaw; S.pitch = o.pitch;
    const rate = dt > 0 ? 1 / dt : 0, lag = 1 - Math.exp(-dt * 12), cl = (n) => Math.max(-1, Math.min(1, n));
    S.x += (cl(dy * rate * 0.16) - S.x) * lag;
    S.y += (cl(dp * rate * 0.16) - S.y) * lag;
    const ease = 1 - Math.exp(-dt * 9);
    S.move += (Math.min(1, o.speed / 4.4) - S.move) * ease;
    S.run += ((o.sprint ? 1 : 0) - S.run) * ease;
    S.air += ((o.air ? 1 : 0) - S.air) * ease;
    S.step += dt * (4.5 + o.speed * 1.15);
    if (o.fired) { S.kv += 26 * (KICK[o.id] || 1); S.side = (Math.random() - 0.5) * 2; }
    for (let n = Math.max(1, Math.ceil(dt / 0.006)), i = 0, h = dt / n; i < n; i++) { S.kv += (-520 * S.k - 36 * S.kv) * h; S.k += S.kv * h; }
    const k = o.k, hip = 1 - k, r = o.reload, rE = r > 0 ? smooth(Math.min(1, r * 7, (1 - r) * 6)) : 0, bob = S.move * (0.25 + 0.75 * hip) * (1 - S.air), d = 1 - smooth(S.draw), run = S.run * hip * (1 - rE);
    gun.position.set(
      P.hip[0] * hip + P.ads[0] * k + Math.sin(S.step) * 0.009 * bob + S.x * 0.02 * (0.25 + 0.75 * hip) - run * 0.05 - rE * 0.03,
      P.hip[1] * hip + P.ads[1] * k - Math.abs(Math.cos(S.step)) * 0.009 * bob - S.y * 0.016 * (0.25 + 0.75 * hip) - run * 0.05 - d * 0.28 - rE * 0.02 + S.k * 0.006 + S.air * 0.012,
      P.hip[2] * hip + P.ads[2] * k + S.k * 0.05 + rE * 0.03);
    e.set(S.k * 0.075 * (0.45 + 0.55 * hip) - S.y * 0.05 * hip - run * 0.35 - d * 0.7 + rE * 0.42, S.x * 0.06 * hip + run * 0.65 + hip * 0.02 + S.k * S.side * 0.012, Math.sin(S.step) * 0.012 * bob + S.x * 0.05 * hip + rE * 0.5 + run * 0.12);
    gun.quaternion.setFromEuler(e).multiply(q.setFromAxisAngle(up, Math.PI)); // (the models point down +z)
    // the hands: the right on the grip; the left on the fore-end, off to the belt and back with a magazine for a reload
    right.position.set(P.grip[0], P.grip[1], P.grip[2]); right.rotation.set(0.25, 0, 0);
    const spec = WEAPON_BY_ID[o.id], mz = o.id === 'pistol' ? -0.02 : 0.1, my = -0.1;
    let lx = P.fore[0], ly = P.fore[1], lz = P.fore[2], out = 0;
    if (r > 0) {
      const a = smooth(r / 0.22), b = smooth((r - 0.3) / 0.25), c = smooth((r - 0.68) / 0.22);
      const bx = 0.12, by = -0.34, bz = -0.12;
      if (r < 0.3) { lx += (bx - lx) * a; ly += (by - ly) * a; lz += (bz - lz) * a; out = 1; }
      else if (r < 0.68) { lx = bx * (1 - b); ly = by + (my - 0.05 - by) * b; lz = bz + (mz - bz) * b; out = 1; }
      else { ly = my - 0.05 + (ly - my + 0.05) * c; lz = mz + (lz - mz) * c; lx *= c; }
      ly += r > 0.55 && r < 0.68 ? 0.02 * Math.sin((r - 0.55) / 0.13 * Math.PI) : 0; // (home with a tap)
    }
    left.position.set(lx, ly - (P.under ? 0.03 : 0), lz);
    left.rotation.set(P.under ? 0 : 0.25, 0, P.under ? 1.35 : 0);
    armTo(right, -0.14, -0.26, -0.42);
    armTo(left, 0.26, -0.3, lz - 0.34);
    magM.visible = out > 0 && r > 0.28 && spec.mag > 1 && o.id !== 'shotgun';
    if (magM.visible) magM.position.set(lx, ly + 0.05, lz);
    camera.updateMatrixWorld();
    root.position.setFromMatrixPosition(camera.matrixWorld);
    root.quaternion.setFromRotationMatrix(camera.matrixWorld);
    root.updateMatrixWorld(true);
    muzzle.set(0, spec.id === 'rocket' ? 0.12 : 0.06, spec.muzzle).applyMatrix4(gun.matrixWorld);
  }
  // compiled with the rest of the scene, so the first look through it doesn't stall
  for (const id of Object.keys(POSE)) { const m = models[id] = buildWeaponModel(id); m.visible = false; gun.add(m); }
  flat(root);
  return { update, muzzle, root, get visible() { return root.visible; } };
}

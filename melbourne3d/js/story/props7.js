// js/story/props7.js: the small things people handle in parts 7 to 9 (a few triangles each), and pouring a drink.
// giveProp(cast, who, kind) puts one in a hand (who: 'player' or a cast.setActor key). A prop's own +y runs out of the fist.
import * as THREE from 'three/webgpu';

const mats = new Map();
const M = (color, emit = false) => {
  const k = `${color}:${emit}`;
  if (!mats.has(k)) mats.set(k, emit ? new THREE.MeshBasicNodeMaterial({ color }) : new THREE.MeshStandardNodeMaterial({ color, roughness: 0.8 }));
  return mats.get(k);
};
const box = (g, w, h, d, color, x = 0, y = 0, z = 0, emit = false) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(color, emit)); m.position.set(x, y, z); g.add(m); return m; };
const cyl = (g, r0, r1, h, color, x = 0, y = 0, z = 0, open = false, seg = 8) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), M(color)); m.position.set(x, y, z); g.add(m); return m; };

const KINDS = {
  cup: (g) => { cyl(g, 0.04, 0.034, 0.09, 0xf1efe8); box(g, 0.02, 0.045, 0.012, 0xf1efe8, 0.05, 0, 0); },
  glass: (g) => { const m = cyl(g, 0.036, 0.03, 0.11, 0xcfe4ea, 0, 0, 0, true); m.material = new THREE.MeshStandardNodeMaterial({ color: 0xdff2f7, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, roughness: 0.2 }); },
  bottle: (g) => { cyl(g, 0.042, 0.042, 0.2, 0x214a2a); cyl(g, 0.014, 0.04, 0.05, 0x214a2a, 0, 0.125, 0); cyl(g, 0.014, 0.014, 0.07, 0x214a2a, 0, 0.18, 0); box(g, 0.087, 0.07, 0.087, 0xe8dcb8, 0, -0.01, 0); },
  teapot: (g) => { cyl(g, 0.07, 0.085, 0.12, 0x7a2f2a); cyl(g, 0.045, 0.07, 0.03, 0x7a2f2a, 0, 0.075, 0); box(g, 0.025, 0.025, 0.025, 0x2a1a14, 0, 0.1, 0); const s = cyl(g, 0.012, 0.022, 0.12, 0x7a2f2a, 0.11, 0.02, 0); s.rotation.z = -0.9; box(g, 0.02, 0.09, 0.02, 0x2a1a14, -0.11, 0, 0); },
  ladle: (g) => { cyl(g, 0.008, 0.008, 0.28, 0xb9bec6, 0, 0.1, 0); cyl(g, 0.045, 0.03, 0.05, 0xb9bec6, 0, 0.26, 0); cyl(g, 0.04, 0.04, 0.012, 0xc2602a, 0, 0.282, 0); },
  phone: (g) => { box(g, 0.07, 0.14, 0.012, 0x17181c, 0, 0.05, 0); box(g, 0.058, 0.115, 0.004, 0x9fd0ff, 0, 0.05, 0.008, true); },
  cap: (g) => { cyl(g, 0.085, 0.1, 0.05, 0x33445c, 0, 0.02, 0); box(g, 0.14, 0.012, 0.09, 0x2a3a52, 0, 0, 0.1); },
  notebook: (g) => { box(g, 0.1, 0.15, 0.02, 0x1c2434, 0, 0.05, 0); box(g, 0.085, 0.13, 0.006, 0xf3efe2, 0, 0.05, 0.012); },
  vape: (g) => { box(g, 0.028, 0.11, 0.02, 0x8a3df0, 0, 0.03, 0); },
  plate: (g) => { cyl(g, 0.12, 0.09, 0.015, 0xf4f2ea, 0, 0, 0, false, 12); box(g, 0.1, 0.035, 0.08, 0xc9702c, 0, 0.022, 0); box(g, 0.1, 0.008, 0.08, 0xf0c862, 0, 0.042, 0); },
  bag: (g) => { box(g, 0.42, 0.2, 0.22, 0x23262b, 0, -0.14, 0); box(g, 0.16, 0.02, 0.03, 0x101114, 0, 0, 0); box(g, 0.02, 0.05, 0.02, 0x101114, -0.07, -0.02, 0); box(g, 0.02, 0.05, 0.02, 0x101114, 0.07, -0.02, 0); box(g, 0.43, 0.015, 0.02, 0x8c8f96, 0, -0.038, 0); },
  bomb: (g) => { box(g, 0.16, 0.06, 0.09, 0x6b5a3a); for (const x of [-0.05, 0, 0.05]) box(g, 0.035, 0.065, 0.095, 0x9c3a2a, x, 0, 0); box(g, 0.025, 0.02, 0.025, 0xff2020, 0.05, 0.045, 0, true); },
  detonator: (g) => { box(g, 0.05, 0.11, 0.035, 0x3a3d44, 0, 0.03, 0); box(g, 0.022, 0.02, 0.022, 0xd92c20, 0, 0.095, 0); },
  napkin: (g) => { box(g, 0.16, 0.012, 0.12, 0xfbfaf6, 0, 0.03, 0); },
  olive: (g) => { box(g, 0.022, 0.028, 0.022, 0x5a6b25, 0, 0.03, 0); },
  duster: (g) => { cyl(g, 0.008, 0.008, 0.2, 0x8a5a2e, 0, 0.06, 0); cyl(g, 0.07, 0.02, 0.14, 0xd9a0c8, 0, 0.22, 0); },
  shaker: (g) => { cyl(g, 0.045, 0.036, 0.15, 0xc3c8d0, 0, 0.03, 0); cyl(g, 0.026, 0.045, 0.06, 0xdfe3e8, 0, 0.13, 0); },
  money: (g) => { box(g, 0.16, 0.05, 0.075, 0x4f9a63); box(g, 0.035, 0.052, 0.078, 0xe7e2cf); }
};

export function makeProp(scene, kind) {
  const g = new THREE.Group();
  g.name = `Prop:${kind}`;
  KINDS[kind](g);
  scene.add(g);
  return g;
}
const GRIP = { cup: ['cup'], glass: ['cup'], bottle: ['cup'], teapot: ['fist'], ladle: ['fist'], phone: ['phone'], vape: ['vape'], olive: ['pinch'], shaker: ['cup'], detonator: ['fist'] };
/** Put a thing in somebody's hand. Returns it (its .drop() takes it out again; call every frame until .held) */
export function giveProp(cast, scene, who, kind, { side = 'right', pose = GRIP[kind]?.[0] || 'fist', lean = 0, grip = null } = {}) {
  const g = makeProp(scene, kind);
  g.visible = false;
  g.held = false;
  g.grab = () => { if (!g.held) g.held = !!cast.setHand(who, side, pose, { prop: g, lean, grip }); return g.held; };
  g.drop = () => { cast.setHand(who, side, null); g.held = false; g.visible = false; };
  g.grab();
  return g;
}

/** A bottle or teapot (standing at its own place) is lifted over a glass, tipped, a stream falls, the level rises, and it is set
 *  down again. Returns { update(dt), hand (where the pouring hand is, world), done } */
export function pour(scene, vessel, glass, seconds = 3.5, color = 0x7a1020) {
  const home = vessel.position.clone(), top = glass.position;
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5), M(color, true));
  const level = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.028, 1, 8), M(color, true));
  stream.visible = false;
  level.visible = false;
  scene.add(stream, level);
  // the side the pourer stands on: away from the glass towards the vessel's home
  const away = home.clone().sub(top).setY(0).normalize();
  const over = top.clone().addScaledVector(away, 0.19).add(new THREE.Vector3(0, 0.3, 0));
  const tip = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), away).normalize();
  const api = {
    t: 0, done: false, hand: home.clone(), meshes: [stream, level],
    update(dt) {
      api.t += dt;
      const k = Math.min(1, api.t / seconds);
      const lift = Math.min(1, k / 0.22), back = Math.max(0, (k - 0.8) / 0.2), a = lift * (1 - back);
      vessel.position.lerpVectors(home, over, a);
      vessel.quaternion.setFromAxisAngle(tip, -1.9 * Math.max(0, Math.min(1, (a - 0.6) / 0.4)));
      api.hand.copy(vessel.position);
      const running = k > 0.24 && k < 0.78;
      stream.visible = running;
      if (running) {
        const mouth = new THREE.Vector3(0, 0.22, 0).applyQuaternion(vessel.quaternion).add(vessel.position);
        const to = top.clone().add(new THREE.Vector3(0, 0.02, 0)), d = to.clone().sub(mouth);
        stream.position.copy(mouth).addScaledVector(d, 0.5);
        stream.scale.y = d.length();
        stream.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      }
      const full = Math.max(0, Math.min(1, (k - 0.26) / 0.5)) * 0.06;
      level.visible = full > 0.004;
      level.scale.y = Math.max(0.001, full);
      level.position.copy(top).y += -0.05 + full / 2;
      api.done = k >= 1;
    }
  };
  return api;
}

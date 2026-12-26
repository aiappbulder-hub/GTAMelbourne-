// js/story/props.js: the things people handle in the new story's cut scenes (a few triangles each), shared by every part.
//   giveProp(person, name, opts)  a prop in a hand: person is a cast actor (cast.actor(key)); returns the prop (or null).
//                                 opts: { side: 'right' | 'left', grip (m up the prop), lean, pose (js/hand-poses.js) }
//   giveProp(person, null, opts)  takes it away again
//   pour(person, name, glass, seconds, opts) -> { step(dt), stop(), done }: a bottle or teapot tipped over `glass` (a
//                                 propMesh('wine' | 'beer' | 'tumbler' | 'cup') standing in the scene): a stream, the level
//                                 rising. step(dt) returns the reach target to put in that person's setActor pose.
//   propMesh(name)                a loose prop to stand on a table; its origin is at its base, +y up
import * as THREE from 'three/webgpu';
import { setHand } from '../hand-poses.js';

const mats = new Map();
function mat(color, rough = 0.6, metal = 0, opacity = 1) {
  const k = `${color}:${rough}:${metal}:${opacity}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardNodeMaterial({ color, roughness: rough, metalness: metal, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide }));
  return mats.get(k);
}
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = !m.transparent; return o; };
const cyl = (r0, r1, h, m, y = 0, open = false, n = 12) => mesh(new THREE.CylinderGeometry(r1, r0, h, n, 1, open), m, 0, y + h / 2, 0);
const box = (w, h, d, m, x = 0, y = 0, z = 0) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);

// a glass or a cup: walls, a base and the drink in it, whose height `fill` sets (0..1)
function vessel(g, r0, r1, h, wall, drink, froth = false) {
  g.add(cyl(r0, r1, h, wall, 0, true), cyl(r0, r0, 0.006, wall));
  const liquid = cyl(r0 * 0.92, r0 * 0.92 + (r1 - r0) * 0.8, 1, drink);
  const head = froth ? cyl(r1 * 0.9, r1 * 0.93, 0.018, mat(0xf4ead2, 0.9)) : null;
  g.add(liquid); if (head) g.add(head);
  g.userData.fill = (k) => {
    const v = Math.max(0, Math.min(1, k)), y = Math.max(0.001, v * h * 0.86);
    g.userData.level = v;
    liquid.scale.y = y; liquid.position.y = y / 2 + 0.006; liquid.visible = v > 0.01;
    if (head) { head.position.y = y + 0.012; head.visible = v > 0.3; }
  };
  g.userData.top = h;
  g.userData.fill(0);
}

const MAKERS = {
  wine(g) { // a stemmed glass
    const w = mat(0xdfeef2, 0.1, 0, 0.35), bowl = new THREE.Group();
    vessel(bowl, 0.02, 0.042, 0.09, w, mat(0x5c0a14, 0.3));
    bowl.position.y = 0.075;
    g.add(cyl(0.036, 0.034, 0.005, w), cyl(0.005, 0.005, 0.072, w, 0.004), bowl);
    g.userData = { fill: (k) => { bowl.userData.fill(k * 0.6); g.userData.level = k; }, top: 0.165, level: 0 };
  },
  beer(g) { vessel(g, 0.03, 0.04, 0.14, mat(0xdfeef2, 0.1, 0, 0.32), mat(0xc8861a, 0.3), true); },
  tumbler(g) { vessel(g, 0.033, 0.037, 0.085, mat(0xdfeef2, 0.1, 0, 0.32), mat(0xa85a10, 0.3)); },
  cup(g) {
    vessel(g, 0.032, 0.04, 0.085, mat(0xe9e6df, 0.4), mat(0x6a3a14, 0.5));
    g.add(mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 10), mat(0xe9e6df, 0.4), 0.044, 0.045, 0));
  },
  bottle(g) { // tip of the neck at y 0.32
    const glass = mat(0x14301c, 0.15, 0.1);
    g.add(cyl(0.037, 0.037, 0.2, glass), cyl(0.037, 0.013, 0.045, glass, 0.2), cyl(0.013, 0.012, 0.075, glass, 0.245), cyl(0.038, 0.038, 0.07, mat(0xeadfc2, 0.8), 0.06));
    g.userData.spout = new THREE.Vector3(0, 0.32, 0);
  },
  teapot(g) {
    const t = mat(0x9fb8c4, 0.3);
    g.add(mesh(new THREE.SphereGeometry(0.085, 14, 10), t, 0, 0.085, 0), cyl(0.04, 0.035, 0.022, t, 0.16));
    const spout = cyl(0.016, 0.009, 0.11, t);
    spout.position.set(0, 0.16, 0.085); spout.rotation.x = 0.8;
    g.add(spout, mesh(new THREE.TorusGeometry(0.045, 0.009, 6, 12), t, 0, 0.1, -0.095));
    g.userData.spout = new THREE.Vector3(0, 0.2, 0.12);
  },
  phone(g) { g.add(box(0.072, 0.145, 0.009, mat(0x101216, 0.3, 0.4), 0, 0.07, 0), box(0.064, 0.132, 0.002, mat(0x3a5a8a, 0.2), 0, 0.07, 0.006)); },
  envelope(g) { g.add(box(0.22, 0.012, 0.11, mat(0xc9a86a, 0.9), 0, 0.006, 0), box(0.03, 0.002, 0.03, mat(0xa3231f, 0.6), 0, 0.013, 0)); },
  bag(g) { g.add(box(0.34, 0.2, 0.16, mat(0x23262b, 0.8), 0, 0.1, 0), mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 12, Math.PI), mat(0x23262b, 0.8), 0, 0.2, 0)); },
  bread(g) { // half a round loaf
    const b = mesh(new THREE.SphereGeometry(0.065, 12, 8), mat(0xb9772f, 0.9), 0, 0.035, 0);
    b.scale.set(1, 0.6, 0.75);
    g.add(b, box(0.012, 0.055, 0.075, mat(0xecd9a8, 0.95), 0.06, 0.035, 0));
  },
  plate(g) { g.add(cyl(0.09, 0.125, 0.016, mat(0xf0eee8, 0.3)), cyl(0.085, 0.085, 0.002, mat(0xdcd8ce, 0.4), 0.016)); },
  cigarette(g) { g.add(cyl(0.004, 0.004, 0.075, mat(0xf2efe6, 0.9)), cyl(0.0045, 0.0045, 0.012, mat(0xd8702a, 0.5), 0.075)); },
  broom(g) { g.add(cyl(0.014, 0.014, 1.15, mat(0x8a5a2c, 0.8), 0.1), box(0.3, 0.12, 0.05, mat(0xc9a44a, 0.95), 0, 0.06, 0), box(0.3, 0.035, 0.065, mat(0x6a2020, 0.8), 0, 0.125, 0)); },
  stool(g) { // a bar stool; userData.legs[0] is the one that bends
    const chrome = mat(0xb9bec6, 0.25, 0.9), legs = [];
    g.add(cyl(0.17, 0.17, 0.06, mat(0x7a1f1f, 0.6), 0.72, false, 16));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, hip = new THREE.Group();
      hip.position.set(Math.cos(a) * 0.1, 0.72, Math.sin(a) * 0.1);
      const leg = cyl(0.018, 0.018, 0.73, chrome, -0.73);
      hip.add(leg); hip.rotation.set(-Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12);
      g.add(hip); legs.push(hip);
    }
    const ring = mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 20), chrome, 0, 0.28, 0);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    g.userData.legs = legs;
  },
  glassbits(g) { // broken glass on the footpath
    const m = mat(0xbfe3ea, 0.05, 0.2, 0.75);
    for (let i = 0; i < 22; i++) {
      const s = mesh(new THREE.TetrahedronGeometry(0.018 + (i % 4) * 0.006), m, Math.cos(i * 2.4) * (0.04 + (i % 7) * 0.035), 0.008, Math.sin(i * 2.4) * (0.04 + (i % 5) * 0.04));
      s.scale.y = 0.3; g.add(s);
    }
  }
};

export function propMesh(name) {
  const g = new THREE.Group();
  g.name = name;
  MAKERS[name]?.(g);
  return g;
}

// how each is held: how far up it the fingers close, and the hand's shape
const HOLD = { wine: [0.04, 'pinch'], beer: [0.07, 'cup'], tumbler: [0.045, 'cup'], cup: [0.045, 'cup'], bottle: [0.11, 'cup'], teapot: [0.1, 'fist'], phone: [0.05, 'phone'], envelope: [0, 'pinch'],
  bag: [0.26, 'fist'], bread: [0.035, 'cup'], plate: [0, 'pinch'], cigarette: [0.02, 'vape'], broom: [0.9, 'fist'], stool: [0.74, 'fist'] };

export function giveProp(person, name, opts = {}) {
  if (!person?.group) return null;
  const side = opts.side || 'right', held = (person.storyProps ||= {});
  if (held[side] && held[side].name !== name) { held[side].removeFromParent(); held[side] = null; setHand(person, side, null); }
  if (!name) return null;
  if (!held[side]) {
    held[side] = propMesh(name);
    held[side].userData.fill?.(0.6);
    person.group.parent?.add(held[side]); // (placed in the world each frame by js/hand-poses.js placeProps)
  }
  const [grip, pose] = HOLD[name] || [0, 'fist'];
  setHand(person, side, opts.pose || pose, { prop: held[side], grip: opts.grip ?? grip, lean: opts.lean || 0 });
  return held[side];
}

const _s = new THREE.Vector3(), _a = new THREE.Vector3(), _d = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
const smooth = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };

export function pour(person, name, glass, seconds = 2.5, { side = 'right', from = 0, to = 0.85 } = {}) {
  if (!person?.group || !glass) return { step: () => null, stop() {}, done: true };
  const prop = giveProp(person, name, { side });
  const spout = prop.userData.spout || new THREE.Vector3(0, 0.32, 0), grip = HOLD[name]?.[0] ?? 0.1;
  const stream = mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 6), mat(name === 'teapot' ? 0x8a4a18 : glass.name === 'wine' ? 0x6e0d18 : glass.name === 'beer' ? 0xd99a22 : 0xb8661a, 0.2));
  stream.visible = false;
  person.group.parent.add(stream);
  const f = new THREE.Vector3(), p = new THREE.Vector3(), along = new THREE.Vector3(), at = new THREE.Vector3();
  let t = 0;
  const out = {
    done: false,
    stop() { out.done = true; stream.removeFromParent(); },
    step(dt) {
      if (out.done) return null;
      t += dt;
      const w = smooth(t / 0.45) * smooth((seconds + 0.9 - t) / 0.45), tip = smooth((t - 0.35) / 0.4) * smooth((seconds + 0.45 - t) / 0.35);
      const h = person.heading, left = side === 'left';
      glass.getWorldPosition(at);
      at.y += (glass.userData.top || 0.1) + 0.06;
      // the way from this person to the glass, flat: what the bottle leans
      _d.set(at.x - person.group.position.x, 0, at.z - person.group.position.z).normalize();
      const tilt = tip * (name === 'teapot' ? 0.75 : 1.75);
      along.set(_d.x * Math.sin(tilt), Math.cos(tilt), _d.z * Math.sin(tilt));
      // where the grip has to be for the spout to hang just over the glass
      const rise = spout.y - grip;
      if (name === 'teapot') at.addScaledVector(_d, -spout.z).y -= rise - 0.06;
      else at.addScaledVector(along, -rise);
      f.set(Math.sin(h), 0, Math.cos(h));
      p.set(Math.cos(h), 0, -Math.sin(h)).multiplyScalar(left ? -1 : 1);
      const flowing = t > 0.75 && t < seconds + 0.2;
      stream.visible = flowing;
      if (flowing) {
        _s.copy(spout).sub(_a.set(0, grip, 0)).applyQuaternion(prop.quaternion).add(_a.copy(prop.position).addScaledVector(_d.set(0, 1, 0).applyQuaternion(prop.quaternion), grip));
        glass.getWorldPosition(_a); _a.y += (glass.userData.top || 0.1) * 0.6;
        _d.subVectors(_s, _a);
        const len = Math.max(0.01, _d.length());
        stream.position.copy(_a).addScaledVector(_d, 0.5);
        stream.scale.set(1, len, 1);
        stream.quaternion.setFromUnitVectors(_UP, _d.normalize());
        glass.userData.fill?.(from + (to - from) * smooth((t - 0.75) / (seconds - 0.55)));
      }
      if (t > seconds + 0.9) { out.stop(); return null; }
      return { x: at.x, y: at.y, z: at.z, w, left, f, p, along, grip: 'pinch' };
    }
  };
  return out;
}

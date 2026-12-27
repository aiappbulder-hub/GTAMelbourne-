// js/story/rat-kit.js: what the scenes of parts 7 to 9 (js/story/rat7.js to rat9.js) share on top of js/story/shots.js: shots
// made from one running list of who is there, warm light on faces, the game's dials put away, and a few more things to hold.
import * as THREE from 'three/webgpu';

const city = () => window.__city;

// ---- shots ------------------------------------------------------------------------------------------------------------
const ONCE = ['at', 'path', 'do', 'speed', 'wait', 'loop', 'act'];
/** people: { name: { ...shots.js person } }; cuts: [{ set: { name: changes | null }, ...shot }]. Each shot keeps the people of
 *  the one before; `at`, `path` and `do` are only for the shot that says them. */
export function cuts(people, list) {
  const now = {};
  return list.map(({ set = {}, ...shot }, i) => {
    for (const n of Object.keys(now)) for (const k of ONCE) delete now[n][k];
    // (the first shot starts from `people`; `set` changes them)
    if (!i) for (const [n, o] of Object.entries(people)) now[n] = { ...o };
    for (const [n, o] of Object.entries(set)) { if (o === null) delete now[n]; else now[n] = { ...now[n], ...o }; }
    return { ...shot, people: Object.entries(now).map(([n, o]) => ({ who: n, ...o })) };
  });
}

// ---- light and screen ---------------------------------------------------------------------------------------------------
let saved = null;
/** Warm light on everybody for as long as a scene lasts (call each frame; `off` puts the sky's back) */
export function warm(hemi = 2.6, sun = 0.25) {
  const L = city()?.lightingSystem;
  if (!L?.hemiLight) return;
  saved ||= { sun: L.sunLight.intensity, hemi: L.hemiLight.intensity, sky: L.hemiLight.color.getHex(), ground: L.hemiLight.groundColor.getHex() };
  L.sunLight.intensity = sun; L.hemiLight.intensity = hemi;
  L.hemiLight.color.setHex(0xffe2b8); L.hemiLight.groundColor.setHex(0x9a7a5a);
}
function off() {
  const L = city()?.lightingSystem;
  if (!saved || !L?.hemiLight) return;
  L.sunLight.intensity = saved.sun; L.hemiLight.intensity = saved.hemi;
  L.hemiLight.color.setHex(saved.sky); L.hemiLight.groundColor.setHex(saved.ground);
  saved = null;
}
const CSS = `body.rat-scene :is(#hud-cluster, #minimap-card, .gp-speedo, .gp-prompt, .gp-weapon, .gp-hp, .gp-shield, .gm-money, .gm-timer, .gm-objective, .gm-skip, .gm-sub, .in-prompt, .mu-toast, #potato-hint, header, .toolbar) { visibility: hidden !important; }`;

// ---- things -----------------------------------------------------------------------------------------------------------
const mats = new Map();
export const mat = (color, o) => { const k = color + JSON.stringify(o || ''); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.7, ...o })); return mats.get(k); };
export const lamp = (color) => { const k = `g${color}`; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicNodeMaterial({ color })); return mats.get(k); };
export const box = (g, w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof m === 'number' ? mat(m) : m); o.position.set(x, y, z); g.add(o); return o; };
export const cyl = (g, r0, r1, h, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 10), typeof m === 'number' ? mat(m) : m); o.position.set(x, y, z); g.add(o); return o; };

export const THINGS = {
  // an egg flip with a slab of lasagne on it (origin: the hand; the blade lies level ahead along +z and a little below)
  flip: (g) => {
    const steel = 0xb9bec6, h = cyl(g, 0.009, 0.011, 0.13, 0x1c1c20, 0, 0.005, 0.0), n = cyl(g, 0.004, 0.004, 0.13, steel, 0, -0.056, 0.112);
    h.rotation.x = n.rotation.x = Math.PI / 2 + 0.55;
    box(g, 0.085, 0.003, 0.11, steel, 0, -0.092, 0.222);
    [[0xe2b562, 0.012], [0xa93a1c, 0.01], [0xe8c274, 0.008], [0x9c3216, 0.011], [0xf0d48a, 0.01]].reduce((y, [c, t], k) => { box(g, 0.092 - (k % 2) * 0.006, t, 0.098 - (k % 2) * 0.006, c, 0, y + t / 2, 0.224); return y + t; }, -0.09);
    for (const [x, z] of [[-0.02, 0.2], [0.024, 0.236], [-0.012, 0.252]]) box(g, 0.026, 0.004, 0.02, 0x8a3a14, x, -0.038, z); // (the baked bits on top)
  },
  teapot: (g) => { cyl(g, 0.07, 0.085, 0.12, 0x7a2f2a); cyl(g, 0.045, 0.07, 0.03, 0x7a2f2a, 0, 0.075, 0); box(g, 0.025, 0.025, 0.025, 0x2a1a14, 0, 0.1, 0); cyl(g, 0.012, 0.022, 0.12, 0x7a2f2a, 0, 0.02, 0.11).rotation.x = 0.9; box(g, 0.018, 0.076, 0.018, 0x2a1a14, 0, 0, -0.137); for (const y of [-0.033, 0.033]) box(g, 0.012, 0.012, 0.06, 0x2a1a14, 0, y, -0.105); g.userData.mouth = 0.1; },
  fork: (g) => { box(g, 0.012, 0.15, 0.006, 0xc9ccd2, 0, 0.03, 0); box(g, 0.028, 0.04, 0.006, 0xc9ccd2, 0, 0.12, 0); },
  cap: (g) => { cyl(g, 0.085, 0.1, 0.05, 0x33445c, 0, 0.02, 0); box(g, 0.14, 0.012, 0.09, 0x2a3a52, 0, 0, 0.1); },
  bag: (g) => { box(g, 0.42, 0.2, 0.22, 0x23262b, 0, -0.14, 0); box(g, 0.16, 0.02, 0.03, 0x101114); for (const x of [-0.07, 0.07]) box(g, 0.02, 0.05, 0.02, 0x101114, x, -0.02, 0); box(g, 0.43, 0.015, 0.02, 0x8c8f96, 0, -0.038, 0); },
  bomb: (g) => { box(g, 0.16, 0.06, 0.09, 0x6b5a3a); for (const x of [-0.05, 0, 0.05]) box(g, 0.035, 0.065, 0.095, 0x9c3a2a, x, 0, 0); box(g, 0.03, 0.025, 0.03, lamp(0xff2020), 0.05, 0.047, 0).name = 'light'; },
  detonator: (g) => { box(g, 0.05, 0.11, 0.035, 0x3a3d44, 0, 0.03, 0); box(g, 0.022, 0.02, 0.022, 0xd92c20, 0, 0.095, 0); },
  pistol: (g) => { g.userData.inPalm = true; box(g, 0.03, 0.1, 0.045, 0x1b1c20); box(g, 0.034, 0.045, 0.18, 0x2a2c32, 0, 0.065, 0.06); },
  magazine: (g) => { box(g, 0.024, 0.1, 0.038, 0x15161a); },
  napkin: (g) => { box(g, 0.17, 0.01, 0.15, 0xfbfaf6, 0, 0.02, 0); },
  olive: (g) => { box(g, 0.026, 0.032, 0.026, 0x5a6b25, 0, 0.03, 0); box(g, 0.005, 0.09, 0.005, 0xd9b77a, 0, 0.06, 0); },
  shaker: (g) => { cyl(g, 0.048, 0.038, 0.16, mat(0xc3c8d0, { metalness: 0.7, roughness: 0.3 }), 0, 0.02, 0); cyl(g, 0.028, 0.048, 0.06, mat(0xdfe3e8, { metalness: 0.7, roughness: 0.3 }), 0, 0.13, 0); },
  // knitting: two wooden needles crossed between the hands, and a striped scarf hanging off them in folds (origin: where the needles
  // cross; +x towards the right hand, +z away from the knitter)
  knitting: (g) => {
    for (const s of [-1, 1]) {
      const n = new THREE.Group(); cyl(n, 0.0045, 0.0045, 0.3, 0xd9b77a, 0, 0, 0); cyl(n, 0.011, 0.011, 0.012, 0x8a2f4a, 0, -0.15, 0);
      n.rotation.z = s * 0.95; n.position.set(s * 0.06, -0.005, s * 0.008); g.add(n);
    }
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
    for (let r = 0; r < 32; r++) for (let k = 0; k < 16; k++) { // rows of little V stitches
      x.fillStyle = Math.floor(r / 4) % 3 === 2 ? '#efe3d0' : '#c4476f'; x.fillRect(k * 4, r * 4, 4, 4);
      x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(k * 4, r * 4 + 3, 4, 1); x.fillRect(k * 4 + 1 + (r % 2), r * 4, 1, 3);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.PlaneGeometry(0.17, 0.36, 10, 14).translate(0, -0.185, 0), v = p.attributes.position;
    for (let i = 0; i < v.count; i++) { const d = -v.getY(i) / 0.36; v.setXYZ(i, v.getX(i) * (1 - 0.18 * d), v.getY(i), Math.sin(v.getX(i) * 62) * 0.013 * (0.3 + d) + 0.05 * d * d); }
    p.computeVertexNormals();
    g.add(new THREE.Mesh(p, new THREE.MeshStandardNodeMaterial({ map: t, roughness: 1, side: THREE.DoubleSide })));
  },
  plate: (g) => { cyl(g, 0.13, 0.1, 0.015, 0xf4f2ea); box(g, 0.11, 0.04, 0.09, 0xc9702c, 0, 0.025, 0); box(g, 0.11, 0.01, 0.09, 0xf0c862, 0, 0.05, 0); }
};
/** A scene's own loose things and hands: kit.thing(key, kind), kit.hold(name, object, side, pose) every frame, kit.end() */
export function kit() {
  const made = new Map(), meshes = new Set(), hands = new Set();
  let styled = false;
  const who = (n) => (n === 'You' ? 'player' : `cut_${n}`);
  const k = {
    add(o) { city().scene.add(o); meshes.add(o); return o; },
    thing(key, kind) {
      let o = made.get(key);
      if (!o) { o = new THREE.Group(); o.name = `Prop:${kind}`; THINGS[kind](o); made.set(key, o); }
      if (!o.parent) k.add(o);
      return o;
    },
    get: (key) => made.get(key),
    once(key, fn) { let o = made.get(key); if (!o) { o = fn(); made.set(key, o); } if (!o.parent) k.add(o); return o; },
    hold(n, prop, side = 'right', pose = 'fist', opts = {}) { hands.add(`${who(n)}|${side}`); city().cast.setHand(who(n), side, pose, { prop, ...opts }); if (prop) prop.visible = true; /* (shots.js empties the hand just before) */ },
    /** each frame of a shot: the dials away, the faces lit */
    frame(hemi, sun) {
      if (!styled) { styled = true; if (!document.getElementById('rat-kit-css')) { const s = document.createElement('style'); s.id = 'rat-kit-css'; s.textContent = CSS; document.head.append(s); } }
      document.body.classList.add('rat-scene');
      warm(hemi, sun);
    },
    end() {
      for (const h of hands) { const [n, side] = h.split('|'); city().cast.setHand(n, side, null); }
      for (const o of meshes) o.removeFromParent();
      made.clear(); meshes.clear(); hands.clear();
      document.body.classList.remove('rat-scene');
      off();
    }
  };
  return k;
}

/** A bang: filtered noise dying away (the game's own are inside js/gameplay.js) */
export function boom() {
  try {
    const A = window.__city?.audio?.ctx || (boom.ctx ||= new (window.AudioContext || window.webkitAudioContext)());
    const n = Math.floor(A.sampleRate * 1.6), buf = A.createBuffer(1, n, A.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const s = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.8;
    s.connect(f).connect(g).connect(A.destination); s.start();
  } catch { /* no sound */ }
}
/** A hand's target, local to the shot */
export const at = (api, x, y, z, w = 1, left = false) => { const p = api.world(x, y, z); return { x: p.x, y: p.y, z: p.z, w, left }; };
/** A target beside somebody: `right` metres to their right, `up` over their feet, `ahead` in front */
export function by(api, who, right, up, ahead, w = 1, left = false) {
  const q = api.person(who);
  return q ? { x: q.x - Math.cos(q.h) * right + Math.sin(q.h) * ahead, y: q.y + up, z: q.z + Math.sin(q.h) * right + Math.cos(q.h) * ahead, w, left } : null;
}

/** A person's `reach` while they are on the phone, the one pose every scene uses: the wrist below and beside the jaw, the elbow
 *  down and a little forward by the ribs, the phone flat along the cheek and the head a touch over to it (js/people.js does
 *  those two for a reach with `phone`). The other hand is left alone. */
export function onEar(who, side = 'right') {
  const mouth = new THREE.Vector3(), pole = new THREE.Vector3(), on = new THREE.Vector3(), left = side === 'left';
  return (t, api) => {
    const q = api.person(who);
    if (!q) return null;
    const m = api.cast.mouthAt(who === 'You' ? 'player' : api.key(who), mouth), sg = left ? 1 : -1;
    const lx = Math.cos(q.h) * sg, lz = -Math.sin(q.h) * sg, fx = Math.sin(q.h), fz = Math.cos(q.h);
    pole.set(fx * 0.45 + lx * 0.12, -1, fz * 0.45 + lz * 0.12);
    const to = { x: q.x + lx * 0.15 + fx * 0.07, y: m ? m.y - 0.1 : q.y + 1.47, z: q.z + lz * 0.15 + fz * 0.07, w: 1, left, pole, phone: side };
    // the phone rides on the head (js/people.js earPhone): the hand goes with it when the head turns or tips
    const ear = api.cast.actor?.(who === 'You' ? 'player' : api.key(who))?.ear;
    if (ear?.visible && ear.parent) {
      ear.getWorldPosition(on);
      const px = on.x + lx * 0.055 + fx * 0.01, py = on.y - 0.135, pz = on.z + lz * 0.055 + fz * 0.01;
      if (Math.hypot(px - to.x, py - to.y, pz - to.z) < 0.22) { to.x = px; to.y = py; to.z = pz; }
    }
    return to;
  };
}

// js/story/props.js: the small things people hold in the story's scenes, a few triangles each, made when first asked for.
//   giveProp(person, kind, side = 'right')   person: 'player' or a cast actor key ('cut_Vince'); null kind: empty hand
//   pour(person, vessel, glass, seconds)     a bottle or teapot in their hand tipped over `glass` (an Object3D from makeProp('glass'));
//                                            returns step(dt): call it each frame, true when the glass is full
// A held prop's middle is its origin and +y is up out of the grip (js/hand-poses.js placeProp).
import * as THREE from 'three/webgpu';
import { buildPoliceCruiser, addParkedBar } from '../rcc-police.js';

const mats = new Map();
const mat = (color, o) => { const k = color + JSON.stringify(o || ''); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.55, metalness: 0.05, ...o })); return mats.get(k); };
const glow = (color) => { const k = 'g' + color; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicNodeMaterial({ color })); return mats.get(k); };
const box = (g, w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
const cyl = (g, r0, r1, h, m, x = 0, y = 0, z = 0, open = false) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 10, 1, open), m); o.position.set(x, y, z); g.add(o); return o; };

const KINDS = {
  glass(g) { cyl(g, 0.038, 0.032, 0.13, mat(0xcfe6ee, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, true); const beer = cyl(g, 0.033, 0.029, 0.11, mat(0xd8941c), 0, 0, 0); const head = cyl(g, 0.034, 0.034, 0.015, mat(0xf4ecd8)); g.userData.level = (k) => { beer.visible = head.visible = k > 0.02; beer.scale.y = Math.max(0.02, k); beer.position.y = -0.055 + 0.055 * k; head.position.y = -0.055 + 0.11 * k; }; g.userData.level(0.7); },
  cup(g) { cyl(g, 0.038, 0.032, 0.085, mat(0xf0ece2)); box(g, 0.012, 0.045, 0.028, mat(0xf0ece2), 0, 0, 0.048); },
  bottle(g) { cyl(g, 0.034, 0.034, 0.2, mat(0x2c5a34), 0, -0.04, 0); cyl(g, 0.012, 0.032, 0.05, mat(0x2c5a34), 0, 0.085, 0); cyl(g, 0.012, 0.012, 0.06, mat(0x2c5a34), 0, 0.14, 0); box(g, 0.07, 0.07, 0.07, mat(0xe8dfc4), 0, -0.05, 0); g.userData.mouth = 0.17; },
  tap(g) { cyl(g, 0.018, 0.022, 0.32, mat(0xb8bcc2, { metalness: 0.8, roughness: 0.3 }), 0, 0.16, 0); box(g, 0.026, 0.09, 0.026, mat(0x8a2a20), 0, 0.36, 0); box(g, 0.02, 0.02, 0.09, mat(0xb8bcc2, { metalness: 0.8, roughness: 0.3 }), 0, 0.28, 0.05); },
  phone(g) { box(g, 0.072, 0.145, 0.01, mat(0x0c0d10)); box(g, 0.062, 0.128, 0.002, glow(0x7fb4ff), 0, 0, 0.0062); },
  vape(g) { box(g, 0.022, 0.1, 0.014, mat(0xe0b63c)); box(g, 0.012, 0.02, 0.012, mat(0x2b2b2e), 0, 0.058, 0); },
  notes(g) { box(g, 0.16, 0.022, 0.075, mat(0x4f9a78)); box(g, 0.035, 0.024, 0.077, mat(0xf2efe4)); },
  note(g) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.072), mat(0x63ab86, { side: THREE.DoubleSide })); g.add(o); },
  paper(g) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.38), mat(0xe6e2d6, { side: THREE.DoubleSide })); g.add(o); for (let i = 0; i < 6; i++) for (const s of [0.002, -0.002]) box(g, 0.24 - (i % 3) * 0.03, 0.012, 0.001, mat(0x3a3a3a), 0, 0.14 - i * 0.055, s); },
  list(g) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.16), mat(0xf6f4ea, { side: THREE.DoubleSide })); g.add(o); for (const s of [0.002, -0.002]) box(g, 0.05, 0.012, 0.001, mat(0x20242c), -0.015, 0.05, s); },
  cloth(g) { box(g, 0.14, 0.02, 0.1, mat(0xd9d4c4)); box(g, 0.05, 0.022, 0.1, mat(0x8fa8c8), 0.02, 0.001, 0); },
  notebook(g) { box(g, 0.1, 0.15, 0.02, mat(0x14181f)); box(g, 0.092, 0.142, 0.022, mat(0xf2efe4), 0.006, 0, -0.001); box(g, 0.1, 0.15, 0.003, mat(0x14181f), 0, 0, 0.0125); },
  nugget(g) { box(g, 0.045, 0.032, 0.036, mat(0xc98a32)); },
  cuffs(g) { for (const x of [-0.035, 0.035]) { const o = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 6, 12), mat(0xc8ccd2, { metalness: 0.9, roughness: 0.3 })); o.position.x = x; g.add(o); } },
  airfryer(g) { const black = mat(0x2a2c30, { metalness: 0.4, roughness: 0.35 }); cyl(g, 0.15, 0.17, 0.32, black, 0, 0.16, 0); cyl(g, 0.1, 0.15, 0.06, black, 0, 0.35, 0); box(g, 0.2, 0.11, 0.06, mat(0x17181a), 0, 0.14, 0.16); box(g, 0.1, 0.035, 0.09, mat(0xb8bcc2, { metalness: 0.7 }), 0, 0.15, 0.23); box(g, 0.08, 0.03, 0.005, glow(0xff8a2a), 0, 0.3, 0.158); },
  // a high round table (or a stand for something): origin at the floor
  table(g) { const wood = mat(0x5a3b24); cyl(g, 0.34, 0.34, 0.04, wood, 0, 1.0, 0); cyl(g, 0.04, 0.04, 1.0, mat(0x33363a, { metalness: 0.6 }), 0, 0.5, 0); cyl(g, 0.22, 0.24, 0.04, mat(0x33363a), 0, 0.02, 0); },
  // a front door in a brick frame: origin at the foot of the doorway, facing +z; userData.open(0..1) swings it in
  door(g) {
    const brick = mat(0x8a4a38), trim = mat(0xe8e0cc);
    for (const x of [-0.86, 0.86]) box(g, 0.66, 2.7, 0.24, brick, x, 1.35, -0.14); box(g, 1.06, 0.5, 0.24, brick, 0, 2.45, -0.14); box(g, 2.5, 0.12, 0.36, trim, 0, 2.76, -0.12);
    box(g, 1.06, 2.2, 0.02, glow(0x6b4a22), 0, 1.1, -0.25); box(g, 1.2, 0.08, 0.4, mat(0x6d6a66), 0, 0.04, 0.02);
    for (const x of [-0.52, 0.52]) box(g, 0.07, 2.2, 0.1, trim, x, 1.1, -0.03);
    const leaf = new THREE.Group(); leaf.position.set(-0.49, 0, -0.06); g.add(leaf);
    box(leaf, 0.96, 2.14, 0.05, mat(0x1f4a44), 0.48, 1.08, 0); for (const y of [0.55, 1.55]) box(leaf, 0.62, 0.7, 0.07, mat(0x2a5c55), 0.48, y, 0); box(leaf, 0.05, 0.05, 0.12, mat(0xc9a24a, { metalness: 0.8 }), 0.86, 1.05, 0);
    g.userData.open = (k) => { leaf.rotation.y = k * 1.7; };
  },
  policecar(g) { const car = buildPoliceCruiser().root; addParkedBar(car); g.add(car); },
  // somebody's dark sedan, lights off
  darkcar(g) { const car = buildPoliceCruiser().root; car.traverse((o) => { if (o.isMesh) o.material = /glass/i.test(o.material?.name || o.name) ? mat(0x05070a, { roughness: 0.15, metalness: 0.4 }) : mat(0x15171c, { roughness: 0.35, metalness: 0.45 }); }); g.add(car); },
  torch(g) { box(g, 0.042, 0.18, 0.042, mat(0x15171a)); box(g, 0.056, 0.025, 0.056, glow(0xfff2c0), 0, 0.1, 0); },
  cigarette(g) { box(g, 0.012, 0.09, 0.012, mat(0xeeeade)); box(g, 0.015, 0.016, 0.015, glow(0xff6a1a), 0, 0.052, 0); },
  ham(g) { const o = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mat(0xc4584e, { roughness: 0.4 })); o.scale.set(1.35, 0.9, 1); g.add(o); const rind = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(0x8a4a1c)); rind.position.x = 0.08; g.add(rind); cyl(g, 0.02, 0.026, 0.11, mat(0xf2eee4), 0.21, 0.03, 0).rotation.z = -1.2; },
  // the porch light on at night: the lamp over a front door, its warm wash on the brickwork and on the path (no real light)
  porch(g) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const k = c.getContext('2d'), r = k.createRadialGradient(32, 32, 2, 32, 32, 32);
    r.addColorStop(0, '#fff'); r.addColorStop(1, '#000'); k.fillStyle = r; k.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(c);
    const wash = (w, h, color, x, y, z, flat) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); o.position.set(x, y, z); if (flat) o.rotation.x = -Math.PI / 2; g.add(o); };
    box(g, 0.16, 0.2, 0.12, glow(0xffe2a8), 0, 2.45, 0.02);
    wash(4.6, 4.2, 0x9a6a34, 0, 2.0, 0.01); wash(3.6, 3.2, 0x6a4a26, 0, 0.03, 1.1, true);
  },
  stream(g) { const o = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.13, 5), glow(0xe0a020)); g.add(o); },
  bin(g) { box(g, 0.52, 0.95, 0.55, mat(0x1f3d2a), 0, 0.55, 0); box(g, 0.56, 0.09, 0.62, mat(0xc2a21a), 0, 1.07, 0.02); for (const x of [-0.2, 0.2]) cyl(g, 0.09, 0.09, 0.07, mat(0x111214), x, 0.09, -0.24).rotation.z = Math.PI / 2; },
  couch(g) { const c = mat(0x7a6648), d = mat(0x655338); box(g, 1.5, 0.28, 0.7, d, 0, 0.22, 0); for (const x of [-0.36, 0.36]) box(g, 0.68, 0.16, 0.58, c, x, 0.43, 0.04); box(g, 1.5, 0.55, 0.2, c, 0, 0.65, -0.28).rotation.x = -0.12; for (const x of [-0.82, 0.82]) box(g, 0.18, 0.58, 0.72, d, x, 0.37, 0); },
  hedge(g) { const greens = [0x2f5a2a, 0x3c6b30, 0x27491f]; for (let i = 0; i < 14; i++) { const o = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), mat(greens[i % 3], { roughness: 0.95 })); o.position.set((i % 5) * 0.3 - 0.6 + (i > 9 ? 0.15 : 0), 0.24 + Math.floor(i / 5) * 0.3, ((i * 7) % 3) * 0.05); o.rotation.set(i, i * 2, i * 3); g.add(o); } },
  stool(g) { cyl(g, 0.17, 0.17, 0.06, mat(0x6a1f1c), 0, 0.72, 0); for (const x of [-0.11, 0.11]) for (const z of [-0.11, 0.11]) box(g, 0.035, 0.7, 0.035, mat(0x2a1a10), x, 0.35, z); },
  // a bar: 2.4 m of counter, origin on the floor under its middle, the customers at +z
  bar(g) { box(g, 2.4, 1.02, 0.42, mat(0x3a2314), 0, 0.51, 0); box(g, 2.5, 0.06, 0.54, mat(0x7a5232, { roughness: 0.3 }), 0, 1.05, 0.02); box(g, 2.4, 0.03, 0.03, mat(0xc9a24a, { metalness: 0.8 }), 0, 0.18, 0.26); },
  // Vince's screens: a desk with a bank of security monitors, origin on the floor, he stands at +z
  screens(g) {
    box(g, 1.9, 0.05, 0.6, mat(0x241a14), 0, 0.82, 0); for (const x of [-0.88, 0.88]) box(g, 0.06, 0.82, 0.55, mat(0x17100c), x, 0.41, 0);
    const c = document.createElement('canvas'); c.width = 256; c.height = 160; const k = c.getContext('2d');
    const frame = (big) => {
      const c = document.createElement('canvas'); c.width = 128; c.height = 80;
      const k = c.getContext('2d'), poly = (col, ...pts) => { k.fillStyle = col; k.beginPath(); pts.forEach(([x, y], i) => (i ? k.lineTo(x, y) : k.moveTo(x, y))); k.closePath(); k.fill(); };
      k.fillStyle = '#16251f'; k.fillRect(0, 0, 128, 80); poly('#213830', [0, 80], [50, 26], [78, 26], [128, 80]); k.fillStyle = '#2f5044'; for (const x of [6, 104]) k.fillRect(x, 14, 18, 40);
      if (big) { // a freeze frame of a man in a navy shirt, in flat tones
        poly('#1b2a52', [30, 80], [36, 62], [52, 55], [76, 55], [92, 62], [98, 80]); poly('#26386a', [36, 62], [52, 55], [58, 80], [40, 80]); poly('#d2a283', [57, 47], [71, 47], [71, 57], [64, 63], [57, 57]);
        poly('#d9ab8b', [49, 22], [56, 14], [72, 14], [79, 23], [78, 40], [71, 50], [64, 53], [57, 50], [50, 40]); poly('#b48368', [49, 22], [57, 24], [56, 40], [61, 52], [57, 50], [50, 40]);
        poly('#2a1c16', [47, 27], [48, 14], [58, 8], [73, 9], [81, 17], [80, 30], [76, 20], [66, 18], [56, 22], [51, 20]); poly('#6b4a3c', [55, 29], [62, 28], [61, 31], [56, 31]); poly('#6b4a3c', [67, 28], [74, 29], [73, 31], [68, 31]);
        poly('#b9876b', [64, 30], [67, 40], [62, 40]); poly('#8d5a4a', [58, 44], [70, 44], [67, 46], [61, 46]); poly('#c7977a', [57, 50], [64, 53], [71, 50], [66, 47], [62, 47]);
        k.strokeStyle = '#ff3b3b'; k.lineWidth = 2; k.strokeRect(41, 5, 46, 52);
      } else for (const [x, y] of [[30, 45], [90, 35], [65, 60]]) { poly('#8fa89e', [x - 6, y + 20], [x - 5, y + 6], [x + 5, y + 6], [x + 6, y + 20]); poly('#c2b3a4', [x - 3, y - 2], [x + 3, y - 2], [x + 3, y + 5], [x - 3, y + 5]); }
      k.fillStyle = 'rgba(0,0,0,.22)'; for (let y = 0; y < 80; y += 3) k.fillRect(0, y, 128, 1);
      k.fillStyle = '#e8fff4'; k.font = 'bold 8px monospace'; k.fillText(big ? 'CAM 4  23:41  II' : 'CAM 2  23:41', 4, 9);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
    };
    const big = frame(true), small = frame(false);
    const screen = (tex, w, h, x, y, z, turn) => { const s = new THREE.Group(); box(s, w + 0.04, h + 0.04, 0.035, mat(0x0c0d10), 0, 0, -0.02); const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ map: tex })); s.add(p); s.position.set(x, y, z); s.rotation.y = turn; g.add(s); };
    screen(big, 0.72, 0.45, 0, 1.3, -0.1, 0); for (const sx of [-1, 1]) { screen(small, 0.5, 0.31, sx * 0.66, 1.2, -0.02, -sx * 0.45); screen(small, 0.5, 0.31, sx * 0.64, 1.56, -0.04, -sx * 0.45); }
  }
};
/** cast.setActor, with the hands' reaches at full weight unless they say (js/people.js wants a `w` on each) */
export const act = (cast, key, id, pose, anim) => cast.setActor(key, id, pose?.reach ? { ...pose, reach: pose.reach.map((r) => ({ w: 1, ...r })) } : pose, anim);

export function makeProp(kind) {
  const g = new THREE.Group();
  g.name = `Prop:${kind}`;
  (KINDS[kind] || KINDS.notes)(g);
  return g;
}
const held = new Map(); // 'person:side' -> { kind, obj }
const POSE = { glass: 'cup', cup: 'cup', bottle: 'cup', phone: 'phone', vape: 'vape', torch: 'cup', cigarette: 'pinch', nugget: 'pinch', note: 'pinch', list: 'pinch', paper: 'pinch' };
/** A thing in someone's hand (asked every frame is fine). The same object is handed back. */
export function giveProp(person, kind, side = 'right') {
  const city = window.__city, key = `${person}:${side}`;
  let h = held.get(key);
  if (h && h.kind !== kind) { h.obj.visible = false; h.obj.removeFromParent(); held.delete(key); h = null; }
  if (!kind) { city?.cast?.setHand(person, side, null); return null; }
  if (!h) held.set(key, h = { kind, obj: makeProp(kind) });
  if (!h.obj.parent) city?.scene?.add(h.obj);
  if (!city?.cast?.setHand(person, side, POSE[kind] || 'cup', { prop: h.obj })) h.obj.visible = false;
  return h.obj;
}
export function dropProps() {
  for (const [key, h] of held) { const [person, side] = key.split(/:(?=[^:]*$)/); window.__city?.cast?.setHand(person, side, null); h.obj.removeFromParent(); }
  held.clear();
}
export function pour(person, vessel, glass, seconds = 3) {
  const b = giveProp(person, vessel);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5), glow(vessel === 'teapot' ? 0x7a4a1c : 0xd8941c));
  stream.visible = false;
  window.__city?.scene?.add(stream);
  let t = 0;
  const from = new THREE.Vector3(), to = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  glass.userData.level?.(0);
  return (dt) => {
    t += dt;
    const k = Math.min(1, t / seconds);
    glass.userData.level?.(k * 0.85);
    stream.visible = k < 1 && t > 0.3 && !!b?.visible;
    if (stream.visible) {
      from.set(0, b.userData.mouth || 0.17, 0).applyQuaternion(b.quaternion).add(b.position);
      glass.getWorldPosition(to).y += 0.04;
      stream.position.copy(from).add(to).multiplyScalar(0.5);
      stream.scale.y = from.distanceTo(to);
      stream.quaternion.setFromUnitVectors(up, d.subVectors(from, to).normalize());
    }
    if (k >= 1) stream.removeFromParent();
    return k >= 1;
  };
}

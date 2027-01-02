// js/story/props.js: the small things people hold in the story's scenes, a few triangles each, made when first asked for.
//   giveProp(person, kind, side = 'right')   person: 'player' or a cast actor key ('cut_Vince'); null kind: empty hand
//   pour(person, vessel, glass, seconds)     a bottle or teapot in their hand tipped over `glass` (an Object3D from makeProp('glass'));
//                                            returns step(dt): call it each frame, true when the glass is full
// A held prop's middle is its origin and +y is up out of the grip (js/hand-poses.js placeProp).
//   giveProp also takes (person, kind, { side, pose, lean, grip }); person may be the actor object itself (cast.actor(key))
//   pour's step(dt) also leaves the arm's reach target on step.reach (for that person's pose) and can be stopped: step.stop()
//   propMesh(kind) is makeProp(kind). A glass, wine, tumbler or cup has userData.level(0..1)
import * as THREE from 'three/webgpu';
import { buildPoliceCruiser, addParkedBar } from '../rcc-police.js';
import { setHand } from '../hand-poses.js';
import { buildBike } from '../bikies.js';

const mats = new Map();
const mat = (color, o) => { const k = color + JSON.stringify(o || ''); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.55, metalness: 0.05, ...o })); return mats.get(k); };
const glow = (color) => { const k = 'g' + color; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicNodeMaterial({ color })); return mats.get(k); };
const box = (g, w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
const cyl = (g, r0, r1, h, m, x = 0, y = 0, z = 0, open = false) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 10, 1, open), m); o.position.set(x, y, z); g.add(o); return o; };

// the drink inside a see-through vessel: its height set by userData.level(0..1) (r0 top, r1 bottom, h full, y0 the floor of it)
function vessel(g, color, r0, r1, h, y0) {
  const d = cyl(g, r0, r1, h, mat(color, { roughness: 0.3 }));
  g.userData.level = (k) => { d.visible = k > 0.02; d.scale.y = Math.max(0.02, Math.min(1, k)); d.position.y = y0 + (h * d.scale.y) / 2; };
}

const KINDS = {
  glass(g) { cyl(g, 0.038, 0.032, 0.13, mat(0xcfe6ee, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, true); const beer = cyl(g, 0.033, 0.029, 0.11, mat(0xd8941c), 0, 0, 0); const head = cyl(g, 0.034, 0.034, 0.015, mat(0xf4ecd8)); g.userData.level = (k) => { beer.visible = head.visible = k > 0.02; beer.scale.y = Math.max(0.02, k); beer.position.y = -0.055 + 0.055 * k; head.position.y = -0.055 + 0.11 * k; }; g.userData.level(0.7); },
  cup(g) { cyl(g, 0.038, 0.032, 0.085, mat(0xf0ece2)); box(g, 0.012, 0.045, 0.028, mat(0xf0ece2), 0, 0, 0.048); },
  bottle(g) { cyl(g, 0.034, 0.034, 0.2, mat(0x2c5a34), 0, -0.04, 0); cyl(g, 0.012, 0.032, 0.05, mat(0x2c5a34), 0, 0.085, 0); cyl(g, 0.012, 0.012, 0.06, mat(0x2c5a34), 0, 0.14, 0); cyl(g, 0.0345, 0.0345, 0.075, mat(0xe8dfc4), 0, -0.05, 0);
    cyl(g, 0.014, 0.014, 0.012, mat(0x441827), 0, 0.162, 0); g.userData.mouth = 0.17; },
  // a chrome beer tap on its own drip tray: the spout reaches 0.15 to +z and pours from 0.19 up (js/story/rat5.js's stream)
  tap(g) {
    const chrome = mat(0xd4d8de, { metalness: 0.85, roughness: 0.22 }), black = mat(0x14100e, { roughness: 0.4 });
    cyl(g, 0.032, 0.036, 0.02, chrome, 0, 0.01, 0); cyl(g, 0.019, 0.022, 0.24, chrome, 0, 0.14, 0); cyl(g, 0.026, 0.026, 0.035, chrome, 0, 0.265, 0);
    box(g, 0.018, 0.018, 0.14, chrome, 0, 0.245, 0.08); box(g, 0.016, 0.04, 0.016, chrome, 0, 0.212, 0.15);
    cyl(g, 0.014, 0.009, 0.08, black, 0, 0.325, 0.02);
    box(g, 0.2, 0.012, 0.12, mat(0x8c9096, { metalness: 0.8, roughness: 0.4 }), 0, 0.006, 0.15);
  },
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
  // part 1 and 2's things: a drink in a vessel is `vessel(...)` below
  wine(g) { // a stemmed glass of red
    const w = mat(0xdfeef2, { transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false });
    cyl(g, 0.036, 0.038, 0.005, w, 0, -0.082, 0); cyl(g, 0.005, 0.005, 0.075, w, 0, -0.043, 0);
    cyl(g, 0.042, 0.022, 0.085, w, 0, 0.037, 0, true);
    vessel(g, 0x5c0a14, 0.036, 0.022, 0.055, 0.0);
    g.userData.top = 0.08; g.userData.stream = 0x6e0d18; g.userData.level(0);
  },
  tumbler(g) { cyl(g, 0.037, 0.033, 0.085, mat(0xdfeef2, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }), 0, 0, 0, true); vessel(g, 0xa85a10, 0.033, 0.031, 0.06, -0.038); g.userData.top = 0.043; g.userData.level(0); },
  teapot(g) {
    const t = mat(0x9fb8c4, { roughness: 0.3 }), body = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), t); g.add(body);
    cyl(g, 0.035, 0.04, 0.022, t, 0, 0.085, 0);
    const spout = cyl(g, 0.009, 0.016, 0.11, t, 0, 0.06, 0.095); spout.rotation.x = 0.8;
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.009, 6, 12), t); h.position.z = -0.095; h.rotation.y = Math.PI / 2; g.add(h);
    g.userData.mouth = 0.1; g.userData.spout = new THREE.Vector3(0, 0.1, 0.13); g.userData.stream = 0x8a4a18;
  },
  envelope(g) { box(g, 0.22, 0.012, 0.115, mat(0xc9a86a, { roughness: 0.9 })); box(g, 0.032, 0.002, 0.032, mat(0xa3231f), 0, 0.007, 0); },
  // Full duffel for the casino films: origin at the grab handle, body hanging below.
  // Primitive geometry only, no textures or real game pickup.
  // Open film prop for a visible cash-loading montage; origin on the surface.
  duffelOpen(g) {
    const cloth = mat(0x343e45, { roughness: .96 }), web = mat(0x161a1e, { roughness: .98 });
    box(g, .64, .055, .30, web, 0, .028, 0);
    for (const z of [-.13,.13]) {
      const panel = new THREE.Mesh(new THREE.CapsuleGeometry(.075,.48,5,12),cloth);
      panel.rotation.z=Math.PI/2;panel.position.set(0,.126,z);panel.scale.z=.60;g.add(panel);
    }
    for (const x of [-.29,.29]) box(g,.065,.16,.27,cloth,x,.10,0);
    for (const z of [-.13,.13]) box(g,.52,.018,.065,web,0,.202,z);
    const h = new THREE.Mesh(new THREE.TorusGeometry(.10,.012,5,14,Math.PI),web);h.position.set(-.17,.20,.13);g.add(h);
    // Dark interior and a few stylised paper bundles already visible inside.
    box(g,.50,.018,.18,web,0,.064,0);
    for (const x of [-.17,.11]) { box(g,.14,.055,.075,mat(0x6aab92),x,.093,0); box(g,.034,.058,.078,mat(0xf2efe4),x,.093,0); }
  },
  // the same bag before it is filled: flat, hanging from the same grab handle
  duffelFlat(g) {
    const canvas = mat(0x343e45, { roughness: 0.96 }), web = mat(0x161a1e, { roughness: 0.98 });
    box(g, 0.46, 0.26, 0.045, canvas, 0, -0.2, 0); box(g, 0.5, 0.05, 0.06, canvas, 0, -0.34, 0);
    for (const x of [-0.08, 0.08]) box(g, 0.022, 0.09, 0.02, web, x, -0.04, 0); box(g, 0.18, 0.022, 0.03, web);
  },
  // a safety deposit drawer pulled out, its little door swung open: origin at the middle of its floor, the wall towards +z
  strongbox(g) {
    const steel = mat(0x9aa1a8, { metalness: 0.75, roughness: 0.35 }), dark = mat(0x3a3e44, { metalness: 0.6, roughness: 0.5 }), gold = mat(0xd4a94e, { metalness: 0.8, roughness: 0.3 });
    box(g, 0.54, 0.02, 0.44, dark); for (const x of [-0.27, 0.27]) box(g, 0.02, 0.08, 0.44, steel, x, 0.04, 0);
    box(g, 0.56, 0.08, 0.02, steel, 0, 0.04, -0.22); box(g, 0.08, 0.025, 0.025, gold, 0, 0.045, -0.24);
    box(g, 0.02, 0.44, 0.52, steel, 0.31, 0.2, -0.04); box(g, 0.025, 0.06, 0.06, gold, 0.29, 0.2, -0.22);
  },
  duffel(g) {
    const canvas = mat(0x343e45, { roughness: 0.96 }), web = mat(0x161a1e, { roughness: 0.98 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 5, 12), canvas);
    body.rotation.z = Math.PI / 2; body.position.y = -0.25; body.scale.z = 0.86; g.add(body);
    box(g, 0.51, 0.045, 0.21, web, 0, -0.38, 0);
    for (const x of [-0.14, 0.14]) {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.012, 5, 14), web);
      strap.position.set(x, -0.25, 0); strap.rotation.y = Math.PI / 2; g.add(strap);
    }
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.012, 6, 14, Math.PI), web);
    handle.position.y = -0.10; g.add(handle);
    box(g, 0.46, 0.012, 0.028, mat(0x9d8c6a), 0, -0.096, 0);
    box(g, 0.045, 0.025, 0.035, web, 0.12, -0.083, 0);
    // Bright fictional banknote bundles peeking out of the stuffed top.
    for (const [i, x] of [-0.08, 0.055].entries()) {
      box(g, 0.145, .034, .073, mat(i ? 0xb688bc : 0x6aab92), x, -0.08, 0.012);
      box(g, .035, .037, .075, mat(0xf2efe4), x, -0.08, 0.012);
    }
  },
  bag(g) { box(g, 0.34, 0.2, 0.16, mat(0x23262b, { roughness: 0.8 })); const h = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 12, Math.PI), mat(0x23262b)); h.position.y = 0.1; g.add(h); },
  bread(g) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 8), mat(0xb9772f, { roughness: 0.9 })); b.scale.set(1, 0.6, 0.75); g.add(b); box(g, 0.012, 0.055, 0.075, mat(0xecd9a8), 0.06, 0, 0); },
  plate(g) { cyl(g, 0.125, 0.09, 0.016, mat(0xf0eee8, { roughness: 0.3 })); cyl(g, 0.085, 0.085, 0.002, mat(0xdcd8ce), 0, 0.009, 0); },
  broom(g) { cyl(g, 0.014, 0.014, 1.15, mat(0x8a5a2c), 0, -0.3, 0); box(g, 0.3, 0.12, 0.05, mat(0xc9a44a), 0, -0.93, 0); box(g, 0.3, 0.035, 0.065, mat(0x6a2020), 0, -0.86, 0); },
  glassbits(g) { const m = mat(0xbfe3ea, { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.8 }); for (let i = 0; i < 22; i++) { const s = new THREE.Mesh(new THREE.TetrahedronGeometry(0.018 + (i % 4) * 0.006), m); s.position.set(Math.cos(i * 2.4) * (0.04 + (i % 7) * 0.035), 0.008, Math.sin(i * 2.4) * (0.04 + (i % 5) * 0.04)); s.scale.y = 0.3; g.add(s); } },
  // a bar stool: origin at the floor, seat at 0.75 m; userData.legs are its four, hinged under the seat (bend one)
  stool(g) {
    const chrome = mat(0xb9bec6, { roughness: 0.25, metalness: 0.9 }), legs = [];
    cyl(g, 0.17, 0.17, 0.06, mat(0x7a1f1f), 0, 0.72, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, hip = new THREE.Group();
      hip.position.set(Math.cos(a) * 0.1, 0.72, Math.sin(a) * 0.1);
      cyl(hip, 0.018, 0.018, 0.73, chrome, 0, -0.365, 0); hip.rotation.set(-Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12);
      g.add(hip); legs.push(hip);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 20), chrome); ring.position.y = 0.28; ring.rotation.x = Math.PI / 2; g.add(ring);
    g.userData.legs = legs;
  },
  chopper(g) { g.add(buildBike(g.id % 6).group); },
  // a striped shop awning, origin on the wall under its top edge, reaching out to +z; 7 m wide
  awning(g) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 8; const k = c.getContext('2d');
    for (let i = 0; i < 16; i++) { k.fillStyle = i % 2 ? '#f4efe4' : '#b3202a'; k.fillRect(i * 16, 0, 16, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide });
    const top = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), m); top.rotation.x = -Math.PI / 2 + 0.36; top.position.set(0, -0.23, 0.61); g.add(top);
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.24), m); skirt.position.set(0, -0.57, 1.22); g.add(skirt);
  },
  // a lit window: warm glass in a dark frame, facing +z, origin at its middle
  window(g) { box(g, 1.7, 1.35, 0.04, glow(0xffb95c)); const d = mat(0x2a1a12); for (const x of [-0.87, 0, 0.87]) box(g, 0.07, 1.45, 0.09, d, x, 0, 0); for (const y of [-0.7, 0.2, 0.7]) box(g, 1.8, 0.07, 0.09, d, 0, y, 0); for (const x of [-0.45, 0.45]) box(g, 0.34, 0.3, 0.01, glow(0x7a3a24), x, -0.5, 0.03); },
  // a footpath restaurant table: origin at the floor, the cloth's top at 0.75 m
  cafetable(g) {
    const round = (r0, r1, h, m, y, open) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 20, 1, open), m); o.position.y = y; g.add(o); };
    round(0.42, 0.42, 0.03, mat(0xf2efe6, { roughness: 0.9 }), 0.735);
    round(0.425, 0.455, 0.16, mat(0xb4202a, { roughness: 0.9, side: THREE.DoubleSide }), 0.64, true);
    cyl(g, 0.03, 0.03, 0.72, mat(0x33363a, { metalness: 0.6 }), 0, 0.36, 0); round(0.22, 0.24, 0.03, mat(0x33363a), 0.015);
  },
  // a chair: origin at the floor, the seat at 0.45 m, its back at -z
  chair(g) { const w = mat(0x4a2e1a); box(g, 0.42, 0.04, 0.42, w, 0, 0.45, 0); box(g, 0.42, 0.42, 0.04, w, 0, 0.72, -0.2); for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) box(g, 0.035, 0.45, 0.035, w, x, 0.225, z); },
  // a hanging pub sign, facing +z
  sign(g) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const k = c.getContext('2d');
    k.fillStyle = '#14241c'; k.fillRect(0, 0, 512, 96); k.strokeStyle = '#d8b45a'; k.lineWidth = 6; k.strokeRect(8, 8, 496, 80);
    k.fillStyle = '#f1dca0'; k.font = 'bold 50px Georgia, serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(g.userData.text || "VINCE'S HOTEL", 256, 50);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.49), new THREE.MeshBasicNodeMaterial({ map: t })); face.position.z = 0.031; g.add(face);
    box(g, 2.66, 0.55, 0.06, mat(0x14241c));
    g.userData.paint = (text) => { k.fillStyle = '#14241c'; k.fillRect(14, 14, 484, 68); k.fillStyle = '#f1dca0'; k.fillText(text, 256, 50); t.needsUpdate = true; };
  },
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
export const propMesh = makeProp;

const held = new Map(); // 'person:side' (or the actor's uuid) -> { kind, obj, person, side }
const POSE = { glass: 'cup', wine: 'pinch', tumbler: 'cup', cup: 'cup', bottle: 'cup', teapot: 'fist', duffel: 'fist', duffelFlat: 'fist', bag: 'fist', broom: 'fist', stool: 'fist', phone: 'phone', vape: 'vape', cigarette: 'pinch', torch: 'cup', nugget: 'pinch', note: 'pinch', list: 'pinch', paper: 'pinch', envelope: 'pinch', plate: 'pinch', bread: 'cup' };
// how far up from its origin the fingers close (0: at the origin)
const GRIP = { bottle: -0.01, wine: -0.04, broom: -0.1, stool: 0.74, bag: 0.14 };
const setOn = (person, side, pose, opts) => {
  if (typeof person !== 'string') { setHand(person, side, pose, opts); return true; }
  return !!window.__city?.cast?.setHand(person, side, pose, opts);
};
/** A thing in someone's hand (asked every frame is fine). The same object is handed back. */
export function giveProp(person, kind, opts = 'right') {
  const o = typeof opts === 'string' ? { side: opts } : opts || {}, side = o.side || 'right';
  if (!person) return null;
  const key = `${typeof person === 'string' ? person : person.group.uuid}:${side}`;
  let h = held.get(key);
  if (h && h.kind !== kind) { h.obj.visible = false; h.obj.removeFromParent(); held.delete(key); h = null; }
  if (!kind) { setOn(person, side, null); return null; }
  if (!h) held.set(key, h = { kind, obj: makeProp(kind), person, side });
  if (kind === 'duffel' && !h.obj.userData.afterPlacement) {
    // The handle follows the solved fingers; gravity keeps the full bag upright.
    h.obj.userData.afterPlacement = () => {
      const a = typeof person === 'string' ? window.__city?.cast?.actor(person) : person;
      if (a) h.obj.rotation.set(0, (a.heading ?? a.group.rotation.y) + Math.PI / 2, 0);
    };
  }
  if (!h.obj.parent) (typeof person === 'string' ? window.__city?.scene : person.group.parent)?.add(h.obj);
  if (!setOn(person, side, o.pose || POSE[kind] || 'cup', { prop: h.obj, lean: o.lean || 0, grip: o.grip ?? GRIP[kind] ?? null })) h.obj.visible = false;
  return h.obj;
}
export function dropProps() {
  for (const h of held.values()) { setOn(h.person, h.side, null); h.obj.removeFromParent(); }
  held.clear();
}

const smooth = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };
const pours = new Set();
export function stopPours() {
  for (const step of pours) step.stop();
}
export function pour(person, vesselKind, glass, seconds = 3, { side = 'right', from = 0, to = 0.85 } = {}) {
  const actor = () => (typeof person === 'string' ? window.__city?.cast?.actor(person) : person);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), glow(vesselKind === 'teapot' ? 0x7a4a1c : glass.userData.stream || 0xd8941c));
  stream.visible = false;
  window.__city?.scene?.add(stream);
  let t = 0, done = false;
  const at = new THREE.Vector3(), tip = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const along = new THREE.Vector3(), f = new THREE.Vector3(), p = new THREE.Vector3(), target = { x: 0, y: 0, z: 0, w: 0, left: side === 'left', f, p, along, grip: 'pinch' };
  const bottle = vesselKind === 'bottle';
  let heldVessel, level = from;
  // The final bone transforms are only available after the hand solver.
  const afterPlacement = () => {
    const b = heldVessel;
    stream.visible = false;
    if (!b.visible || t <= 0.75 || t >= seconds + 0.1) return;
    if (b.userData.spout) tip.copy(b.userData.spout);
    else tip.set(0, b.userData.mouth || 0.17, 0);
    b.localToWorld(tip);
    glass.getWorldPosition(at);
    if (tip.y <= at.y + (glass.userData.top ?? 0.065)) return;
    at.y += glass.userData.top === 0.08 ? 0.055 * level : -0.055 + 0.11 * level;
    const flow = smooth((t - 0.75) / 0.14) * smooth((seconds + 0.1 - t) / 0.15);
    stream.visible = true;
    stream.position.copy(tip).add(at).multiplyScalar(0.5);
    stream.scale.set(flow, tip.distanceTo(at), flow);
    stream.quaternion.setFromUnitVectors(up, d.subVectors(tip, at).normalize());
  };
  glass.userData.level?.(from);
  const step = (dt) => {
    if (done) return true;
    const b = giveProp(person, vesselKind, side), a = actor();
    t += dt;
    const tilt = smooth((t - 0.35) / 0.4) * smooth((seconds + 0.5 - t) / 0.35);
    if (a && b) { // where the hand has to be for the mouth of it to hang over the glass
      glass.getWorldPosition(at); at.y += (glass.userData.top ?? 0.065) + 0.05;
      d.set(at.x - a.group.position.x, 0, at.z - a.group.position.z).normalize();
      const ang = tilt * (vesselKind === 'teapot' ? 0.7 : 1.75);
      along.set(d.x * Math.sin(ang), Math.cos(ang), d.z * Math.sin(ang));
      const mouth = b.userData.mouth || 0.17, grip = GRIP[vesselKind] || 0;
      if (vesselKind === 'teapot') { at.addScaledVector(d, -0.13); at.y -= 0.04; } else at.addScaledVector(along, -(mouth - grip));
      const h = a.heading ?? a.group.rotation.y;
      f.set(Math.sin(h), 0, Math.cos(h)); p.set(Math.cos(h), 0, -Math.sin(h)).multiplyScalar(side === 'left' ? -1 : 1);
      if (bottle) {
        // The fitted bottle points along the thumb axis. Rotate fingers down
        // as the neck tips forward, and lift clear of the rim on approach.
        target.grip = 'bottle';
        f.set(d.x * Math.cos(ang), -Math.sin(ang), d.z * Math.cos(ang));
        p.set(d.z, 0, -d.x).multiplyScalar(side === 'left' ? -1 : 1);
        at.addScaledVector(along, -grip);
        at.addScaledVector(d, -0.31 * (1 - tilt));
        at.y += 0.24 * (1 - tilt) + 0.055;
      }
      heldVessel = b;
      b.userData.afterPlacement = afterPlacement;
      target.x = at.x; target.y = at.y; target.z = at.z;
      target.w = smooth(t / 0.45) * smooth((seconds + 0.9 - t) / 0.45);
      step.reach = target;
    }
    const k = smooth((t - 0.75) / Math.max(0.3, seconds - 0.65));
    level = from + (to - from) * k;
    glass.userData.level?.(level);
    if (t > seconds + 0.9) step.stop();
    return done;
  };
  step.reach = null;
  pours.add(step);
  step.stop = () => {
    if (done) return;
    done = true;
    pours.delete(step);
    if (heldVessel?.userData.afterPlacement === afterPlacement) delete heldVessel.userData.afterPlacement;
    step.reach = null;
    stream.removeFromParent();
    stream.geometry.dispose();
  };
  return step;
}

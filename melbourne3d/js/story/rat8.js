// js/story/rat8.js: "Peace Talks", part 8 of the main story (docs/story/SCRIPT_2026.md). Vince's restaurant on Lygon Street:
// the table (Tess pours, Vince folds his napkin), Snake's bomb into the bag at your boot, Brayden carrying that bag to Vince's
// car behind him, the argument in your ear, Vince getting in and driving off while his men open fire (Tess fighting beside
// you: js/story/ally.js), the newspaper, the bang up Lygon Street, and Snake walking back out of its smoke.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep, mx_noise_float, positionLocal } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { findDoorstep, handToMouth } from './stage.js';
import { pour, makeProp } from './props.js';
import { cuts, kit, boom, at, by, box, cyl, mat, lamp, onEar } from './rat-kit.js';
import { signTexture } from '../interiors.js';
import { furnish } from '../occupants.js';
import { STORY_CAST } from '../people.js';
import { ROADS } from '../city-config.js';

export const ROUTES = {};
const VINCE = { x: 470, z: -1320 }; // Lygon Street, by Argyle Square
export const PLACES = {
  R8_START: { x: 560, z: -1470, label: "Outside Nan's" },
  R8_VINCE: { ...VINCE, label: "Vince's, Lygon Street" }
};
const spot = () => findDoorstep(VINCE.x, VINCE.z);
const here = () => ({ x: spot().x, z: spot().z });
/** A place in the restaurant's frame (x along the front, z out to the road) */
const out = (x, z) => ({
  get x() { const d = spot(), t = (d.turn * Math.PI) / 180; return d.x + x * Math.cos(t) + z * Math.sin(t); },
  get z() { const d = spot(), t = (d.turn * Math.PI) / 180; return d.z - x * Math.sin(t) + z * Math.cos(t); }
});
const scene = (shots) => ({ get at() { return here(); }, get turn() { return spot().turn; }, end: () => K.end(), shots });

const K = kit();
const CAR = [2.6, 4.9]; // Vince's black car, at the kerb
const MINE = [-6.4, 4.9]; // yours

const TABLE_SOLID = [[0, 1.55, 0.5, 0.5], [0, 2.4, 0.24, 0.24], [0, 0.7, 0.24, 0.24]]; // [x, z, half x, half z]
// ---- the restaurant: put up once, and left on the street -------------------------------------------------------------
let R = null;
function restaurant(api) {
  if (R) return R;
  const g = new THREE.Group();
  g.name = "Vince's";
  g.position.copy(api.world(0, 0, 0));
  g.rotation.y = (spot().turn * Math.PI) / 180;
  box(g, 5.6, 3.4, 0.14, 0x6b2f26, 0, 1.7, -0.12);
  box(g, 5.8, 0.14, 1.0, 0x1f4a34, 0, 2.85, 0.35).rotation.x = 0.22;
  for (let x = -2.7; x < 2.8; x += 0.45) box(g, 0.22, 0.2, 0.02, x * 10 % 9 ? 0x1f4a34 : 0xe8dcc0, x, 2.66, 0.84);
  const panes = [-1.7, 1.7].map((x) => {
    box(g, 1.75, 1.6, 0.03, lamp(0x2b1a10), x, 1.5, -0.05);
    const p = box(g, 1.6, 1.45, 0.02, lamp(0xffd488), x, 1.5, -0.02);
    for (const dx of [-0.82, 0, 0.82]) box(g, 0.05, 1.6, 0.03, 0xe8dcc0, x + dx, 1.5, 0);
    return p;
  });
  box(g, 0.95, 2.2, 0.04, 0x2a170e, 0, 1.1, -0.02);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.45), new THREE.MeshBasicNodeMaterial({ map: signTexture("VINCE'S", { fg: '#f4e3b8', bg: '#3a1410', w: 768, h: 140 }) }));
  sign.position.set(0, 3.15, 0.01);
  g.add(sign);
  // the table and its two chairs
  cyl(g, 0.52, 0.52, 0.035, 0xf4efe4, 0, 0.75, 1.55); cyl(g, 0.53, 0.56, 0.16, 0xc0392b, 0, 0.67, 1.55); cyl(g, 0.04, 0.04, 0.7, 0x2a2a2e, 0, 0.36, 1.55); cyl(g, 0.24, 0.26, 0.04, 0x2a2a2e, 0, 0.02, 1.55);
  for (const [z, s] of [[2.4, 1], [0.7, -1]]) { box(g, 0.42, 0.05, 0.4, 0x3a2314, 0, 0.43, z); box(g, 0.42, 0.48, 0.04, 0x3a2314, 0, 0.7, z + s * 0.2); for (const dx of [-0.17, 0.17]) for (const dz of [-0.16, 0.16]) box(g, 0.04, 0.43, 0.04, 0x2a1a10, dx, 0.21, z + dz); }
  for (const [x, z] of [[-0.25, 1.75], [0.22, 1.3]]) cyl(g, 0.11, 0.09, 0.012, 0xf6f4ee, x, 0.775, z);
  window.__city.scene.add(g);
  // the table and chairs stay on the street, so they are solid from now on (a turned box, like the beach umbrellas')
  const cm = window.__city.controllerManager, turn = (spot().turn * Math.PI) / 180;
  for (const [x, z, hx, hz] of TABLE_SOLID) {
    const c = out(x, z), y = cm.getGroundHeight(c.x, c.z, 'person'), e = hx + hz;
    cm.colliders.push({ minX: c.x - e, maxX: c.x + e, minZ: c.z - e, maxZ: c.z + e, minY: y - 0.5, maxY: y + 0.95, obb: { cx: c.x, cz: c.z, hx, hz, cs: Math.cos(turn), sn: -Math.sin(turn) } });
  }
  cm._colliderCells = null;
  R = { g, panes };
  return R;
}
/** The panes jumping in their frames for a second or so after the bang (k: seconds since it reached you; < 0 still) */
function rattle(k) {
  if (!R) return;
  R.panes.forEach((p, i) => { p.position.z = -0.02 + (k >= 0 && k < 1.4 ? Math.sin(k * 90 + i * 2) * 0.02 * (1 - k / 1.4) : 0); });
}
// burnt out: dark greys and rust in patches, a dull heat left in it, no glass
let burnt_;
function burntPaint() {
  if (burnt_) return burnt_;
  burnt_ = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0.25, side: THREE.DoubleSide });
  const n = mx_noise_float(positionLocal.mul(2.3));
  burnt_.colorNode = mix(mix(color(0x55514c), color(0x221f1d), smoothstep(-0.25, 0.1, n)), color(0x8a4320), smoothstep(0.12, 0.34, n));
  burnt_.emissive.set(0x120a06);
  return burnt_;
}
// the game's own sedan (models/custom/comodo.json), repainted. The model is a bare shell: `furnish` (js/occupants.js, what the
// player's own cars get) fits seats, dash, wheel, door cards and a roof lining to its glass and tints that glass
const SEAT = { x: -0.37, y: 1.21, z: 0 }; // the driver's head in the car (measured again once the model is in)
let model = null;
function sedan(tone) {
  const g = new THREE.Group();
  g.name = 'Prop:sedan';
  g.userData.wheels = [];
  model ||= new GLTFLoader().loadAsync(new URL('../../../models/custom/comodo.json', import.meta.url).href);
  model.then((gltf) => {
    const body = gltf.scene.clone(true);
    const seat = furnish(body);
    if (seat) Object.assign(SEAT, seat);
    body.traverse((o) => {
      if (/^wheel-/.test(o.name)) g.userData.wheels.push(o);
      if (!o.isMesh) return;
      if (tone === null) { if (/glass|lens/i.test(o.material?.name)) o.visible = false; else o.material = /tyre/i.test(o.material?.name) ? mat(0x0c0b0a, { roughness: 1 }) : burntPaint(); }
      else if (o.material?.name === 'Body') { o.material = o.material.clone(); o.material.color.setHex(tone); }
      else if (o.material?.name === 'TailLight') g.userData.tail = o.material = o.material.clone();
    });
    g.add(body);
  }, () => {});
  return g;
}

// ---- the bag: one bag, wherever it is. An open-topped holdall with a lid (the zip) and the bomb's light through it
function makeBag() {
  const g = new THREE.Group();
  g.name = 'Prop:bag';
  // a soft sports bag: the belly is half a squashed tube with rounded ends, the top the other half (gone while unzipped)
  const cloth = mat(0x2f5f9e, { roughness: 0.95, side: THREE.DoubleSide }), trim = mat(0x14161b, { roughness: 1 });
  const half = (parent, from, m, y) => {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.42, 12, 1, true, from, Math.PI).rotateZ(Math.PI / 2), m);
    tube.scale.set(1, 0.11, 0.135); tube.position.y = y; parent.add(tube);
    for (const x of [-0.21, 0.21]) {
      const end = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, from === Math.PI ? Math.PI / 2 : 0, Math.PI / 2), m);
      end.scale.set(0.055, 0.11, 0.135); end.position.set(x, y, 0); parent.add(end);
    }
  };
  half(g, Math.PI, cloth, -0.14);
  box(g, 0.38, 0.03, 0.2, 0xd8d4c6, 0, -0.2, 0); // newspaper
  const lid = new THREE.Group(); lid.name = 'lid'; g.add(lid);
  half(lid, 0, cloth, -0.14);
  box(lid, 0.4, 0.008, 0.022, 0xc9ccd2, 0, -0.029, 0); // the zip
  for (const x of [-0.11, 0.11]) box(lid, 0.035, 0.012, 0.29, trim, x, -0.034, 0); // straps
  for (const x of [-0.11, 0.11]) box(lid, 0.025, 0.07, 0.022, trim, x, -0.015, 0);
  box(lid, 0.245, 0.022, 0.03, trim, 0, 0.02, 0);
  // the light, big enough for a phone: a bulb through the zip and its glow
  const led = new THREE.Group(); led.name = 'led'; led.position.set(0.02, -0.02, 0); led.visible = false; g.add(led);
  led.add(new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), lamp(0xff2020)));
  led.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicNodeMaterial({ color: 0xff1010, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending })));
  return g;
}
/** open: the zip; armed: the red light (it blinks) */
function dressBag(b, { open = false, armed = true, t = 0 } = {}) {
  b.getObjectByName('lid').visible = !open;
  b.getObjectByName('led').visible = armed && !open && (t * 2.4) % 1 < 0.55;
}

// ---- Vince's car and yours: they stay on the street between scenes (and the playable step) ------------------------------
const V = { car: null, wreck: null, mine: null, ahead: null, fx: null, path: null, hidden: [] };
const flatY = (x, z) => window.__city.controllerManager.getGroundHeight(x, z, 'person');
const PARK = () => ({ a: out(...CAR), turn: ((spot().turn + 90) * Math.PI) / 180 });
function cars() {
  if (!V.car) {
    V.car = sedan(0x08080a); V.mine = sedan(0x6a1c16); V.wreck = sedan(null);
    for (const o of [V.car, V.mine, V.wreck]) window.__city.scene.add(o);
    const m = out(...MINE); V.mine.position.set(m.x, flatY(m.x, m.z), m.z); V.mine.rotation.y = PARK().turn;
    // doors that open (the shell is one piece: a leaf over it, and a dark doorway behind the leaf)
    V.doors = {};
    for (const side of [-1, 1]) {
      const leaf = new THREE.Group(), hole = new THREE.Group();
      box(leaf, 0.05, 0.56, 1.05, 0x08080a, 0, 0.66, -0.53);
      box(leaf, 0.012, 0.44, 0.92, mat(0x1a2632, { transparent: true, opacity: 0.35, depthWrite: false }), -side * 0.05, 1.14, -0.55);
      box(leaf, 0.04, 0.04, 0.86, 0x08080a, -side * 0.14, 1.36, -0.62);
      box(leaf, 0.02, 0.4, 0.9, 0x2b2e33, -side * 0.035, 0.66, -0.53);
      for (const z of [-0.2, -1.03]) box(leaf, 0.035, 0.44, 0.05, 0x08080a, -side * 0.08, 1.15, z).rotation.z = side * 0.3;
      box(leaf, 0.02, 0.03, 0.14, 0xc9ccd2, side * 0.035, 0.86, -0.9);
      box(hole, 0.01, 0.56, 1.02, 0x0b0b0e, 0, 0.66, -0.53);
      leaf.position.x = side * 1.04; hole.position.x = side * 1.0;
      leaf.visible = hole.visible = false;
      V.car.add(leaf, hole);
      V.doors[side] = { leaf, hole };
    }
    V.bag = makeBag(); V.bag.visible = false; V.car.add(V.bag);
    V.belt = new THREE.Group(); V.belt.visible = false; V.car.add(V.belt);
  }
  for (const o of [V.car, V.mine, V.wreck]) if (!o.parent) window.__city.scene.add(o);
  openBoot();
}
/** Your boot stands open (the shell is one piece: a dark mouth on the boot, and the lid up over it), once the model is in */
function openBoot() {
  if (V.boot || !V.mine.children.length) return;
  V.mine.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(V.mine.localToWorld(new THREE.Vector3(0.4, 3, -2.05)), new THREE.Vector3(0, -1, 0)).intersectObject(V.mine, true)[0];
  if (!hit) return;
  const h = V.mine.worldToLocal(hit.point.clone()).y;
  V.boot = new THREE.Group();
  box(V.boot, 1.36, 0.012, 0.6, 0x07070a, 0, h + 0.008, -2.05);
  const lid = new THREE.Group(); lid.position.set(0, h + 0.02, -1.72); lid.rotation.x = 1.15; V.boot.add(lid);
  box(lid, 1.42, 0.05, 0.64, 0x6a1c16, 0, 0, -0.32);
  box(lid, 1.3, 0.012, 0.54, 0x1b1d21, 0, -0.032, -0.32);
  V.mine.add(V.boot);
  BOOT[1] = V.mine.position.y + h + 0.25 - flatY(spot().x, spot().z); // (the bag sits down in it)
}
/** The door on side -1 (the driver's) or 1, k of the way open */
function door(side, k) {
  const d = V.doors[side];
  d.leaf.position.z = d.hole.position.z = SEAT.z + 0.55;
  d.leaf.rotation.y = -side * Math.max(0, Math.min(1, k)) * 1.15;
  d.leaf.visible = d.hole.visible = k > 0.03;
}
/** The bag strapped into the front passenger's seat (on = false: it isn't there) */
function onSeat(on, t = 0, o) {
  V.bag.visible = V.belt.visible = on;
  if (!on) return;
  V.bag.position.set(-SEAT.x, SEAT.y - 0.16, SEAT.z + 0.1);
  dressBag(V.bag, { t, ...o });
  if (V.belt.children.length) return;
  const x = -SEAT.x, y = SEAT.y - 0.16, z = SEAT.z + 0.1, belt = mat(0x4a4d55, { roughness: 1 });
  const strap = (a, b, w) => {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), o2 = box(V.belt, w, d.length(), 0.012, belt);
    o2.position.copy(A).addScaledVector(d, 0.5); o2.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  };
  strap([x + 0.3, y + 0.05, z - 0.22], [x + 0.06, y - 0.01, z + 0.02], 0.06);
  strap([x + 0.06, y - 0.01, z + 0.02], [x - 0.3, y - 0.2, z + 0.02], 0.06);
  strap([x + 0.3, y - 0.2, z + 0.13], [x + 0.2, y - 0.012, z + 0.11], 0.05);
  strap([x + 0.2, y - 0.012, z + 0.11], [x - 0.3, y - 0.2, z + 0.11], 0.05);
  box(V.belt, 0.07, 0.05, 0.05, lamp(0xc0282a), x - 0.29, y - 0.19, z + 0.07);
}
/** The car back at the kerb, whole */
function park() {
  cars();
  const P = PARK(), y = flatY(P.a.x, P.a.z);
  for (const o of [V.car, V.wreck]) { o.position.set(P.a.x, y, P.a.z); o.rotation.y = P.turn; }
  V.car.visible = true; V.wreck.visible = false;
  door(-1, 0); door(1, 0);
  if (V.news) V.news.visible = false;
  V.fx?.removeFromParent(); V.fx = null;
  V.ahead?.removeFromParent();
}

/** The cars on the street as boxes (missions.js carBoxes: the player's car and the traffic stop at them) */
function boxes() {
  const list = [];
  for (const [key, o, speed] of [['r8-vince', V.car, 0], ['r8-wreck', V.wreck, 0], ['r8-mine', V.mine, 0], ['r8-queue', V.ahead, 0]]) {
    if (!o?.parent || !o.visible || !Number.isFinite(o.position.x + o.position.z + o.rotation.y)) continue;
    list.push({ key, kind: 'parked', x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y, halfL: 2.42, halfW: 1.02, speed, mass: 0, still: true });
  }
  return list;
}
/** Move {x, z} (a body of radius r) out of the cars, the table and the chairs */
function keepOut(q, r = 0.3) {
  for (const b of boxes()) {
    const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = q.x - b.x, dz = q.z - b.z;
    let along = dx * f + dz * c, side = dx * c - dz * f;
    const L = b.halfL + r, W = b.halfW + r;
    if (Math.abs(along) >= L || Math.abs(side) >= W) continue;
    if (L - Math.abs(along) < W - Math.abs(side)) along = Math.sign(along || 1) * L; else side = Math.sign(side || 1) * W;
    q.x = b.x + f * along + c * side; q.z = b.z + c * along - f * side;
  }
  for (const [x, z, hx] of TABLE_SOLID) {
    const c = out(x, z), dx = q.x - c.x, dz = q.z - c.z, d = Math.hypot(dx, dz), R2 = hx + r;
    if (d < R2 && d > 0.001) { q.x = c.x + (dx / d) * R2; q.z = c.z + (dz / d) * R2; }
  }
}
/** Everybody on foot round the fight: you, the crowd, his men */
function solid() {
  const C = window.__city, cm = C.controllerManager;
  if (cm.activeMode === 'person') keepOut(cm.entities.person.position, 0.4);
  // (a walker's place is worked out from their route every frame: the step round goes into the route's own numbers)
  for (const p of C.trafficSystem?.peds || []) {
    if (!p.placed || p.dead) continue;
    const q = { x: p.x, z: p.z };
    keepOut(q);
    const dx = q.x - p.x, dz = q.z - p.z;
    if (!(dx || dz)) continue;
    p.t = (p.t || 0) + dx * p.ux + dz * p.uz;
    p.sep = p.sepWant = (p.sep || 0) + dx * p.uz - dz * p.ux;
    p.x = q.x; p.z = q.z;
  }
  for (const g of C.gameplay?.combat?.list || []) if (!g.dead) keepOut(g, 0.35);
}
/** The part is over (or started again): the cars go off the street */
function clearCars() {
  for (const o of [V.car, V.wreck, V.mine, V.ahead, V.fx]) o?.removeFromParent();
  V.fx = null;
}

// ---- off up Lygon Street ----------------------------------------------------------------------------------------------
const FAR = 108, VMAX = 9, ACC = 1.8, DEC = 2.5;
const AWAY = 5; // s of it that are in the film, before the controls come back
/** Out from the kerb and along the lane of whatever road it is parked on */
function route() {
  const P = PARK(), a = { x: P.a.x, z: P.a.z }, d = { x: Math.sin(P.turn), z: Math.cos(P.turn) };
  let best = null, bd = 30;
  for (const road of ROADS) {
    if (road.highway) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const p = road.pts[i - 1], q = road.pts[i], L = Math.hypot(q.x - p.x, q.z - p.z);
      if (L < 1) continue;
      const ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      if (Math.abs(ux * d.x + uz * d.z) < 0.8) continue;
      const t = Math.max(0, Math.min(L, (a.x - p.x) * ux + (a.z - p.z) * uz)), dist = Math.hypot(p.x + ux * t - a.x, p.z + uz * t - a.z);
      if (dist < bd) { bd = dist; const s = ux * d.x + uz * d.z > 0 ? 1 : -1; best = { road, i, s, ux: ux * s, uz: uz * s, x: p.x + ux * t, z: p.z + uz * t }; }
    }
  }
  const pts = [a];
  if (best) {
    const off = (a.x - best.x) * best.uz - (a.z - best.z) * best.ux, lane = Math.sign(off || 1) * Math.min(Math.abs(off), Math.max(1.6, (best.road.w || 10) / 4));
    const add = (x, z, ux, uz) => pts.push({ x: x + uz * lane, z: z - ux * lane });
    let last = { x: best.x + best.ux * 14, z: best.z + best.uz * 14 }, len = 14;
    add(last.x, last.z, best.ux, best.uz);
    for (let j = best.s > 0 ? best.i : best.i - 1; j >= 0 && j < best.road.pts.length && len < FAR + 20; j += best.s) {
      const q = best.road.pts[j], L = Math.hypot(q.x - last.x, q.z - last.z), ux = (q.x - last.x) / (L || 1), uz = (q.z - last.z) / (L || 1);
      if (L < 1 || ux * best.ux + uz * best.uz < 0.5) continue;
      add(q.x, q.z, ux, uz); last = q; len += L;
    }
    if (len < FAR + 20) { const q = pts[pts.length - 1], p = pts[pts.length - 2], L = Math.hypot(q.x - p.x, q.z - p.z) || 1; pts.push({ x: q.x + ((q.x - p.x) / L) * (FAR + 20 - len), z: q.z + ((q.z - p.z) / L) * (FAR + 20 - len) }); }
  } else pts.push({ x: a.x + d.x * (FAR + 20), z: a.z + d.z * (FAR + 20) });
  console.log('[r8] route', best ? best.road.name : 'none', JSON.stringify(pts.map((p) => [Math.round(p.x), Math.round(p.z)])));
  return pts;
}
function along(d) {
  const P = (V.path ||= route());
  for (let i = 1; i < P.length; i++) {
    const p = P[i - 1], q = P[i], L = Math.hypot(q.x - p.x, q.z - p.z);
    if (d <= L || i === P.length - 1) { const k = d / (L || 1); return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, h: Math.atan2(q.x - p.x, q.z - p.z) }; }
    d -= L;
  }
  return { ...P[0], h: PARK().turn };
}
/** Where Vince's car is t seconds after it pulls out: steady away, then braking to a stop in the queue FAR m up the road */
function driveTo(t) {
  cars();
  t = Math.max(0, t);
  const t1 = VMAX / ACC, d1 = VMAX * t1 / 2, d3 = (VMAX * VMAX) / (2 * DEC), t2 = (FAR - d1 - d3) / VMAX, t3 = VMAX / DEC;
  let d, brake = false;
  if (t < t1) d = (ACC * t * t) / 2;
  else if (t < t1 + t2) d = d1 + VMAX * (t - t1);
  else { const u = Math.min(t3, t - t1 - t2); d = d1 + VMAX * t2 + VMAX * u - (DEC * u * u) / 2; brake = true; }
  const p = along(d), ahead = along(d + 2.5);
  V.car.position.set(p.x, flatY(p.x, p.z), p.z);
  V.car.rotation.y = d < 0.5 ? PARK().turn : Math.atan2(ahead.x - p.x, ahead.z - p.z) || p.h;
  for (const w of V.car.userData.wheels) w.rotation.x = d / 0.34;
  V.car.userData.tail?.emissive?.setHex(brake ? 0xff1010 : 0x300404);
  // the car in front of him at the lights
  V.ahead ||= sedan(0x8a8f96);
  if (!V.ahead.parent) window.__city.scene.add(V.ahead);
  const q = along(FAR + 6.5);
  V.ahead.position.set(q.x, flatY(q.x, q.z), q.z); V.ahead.rotation.y = q.h;
}
/** Vince at the wheel: a scene's `reach` for him (it also puts him in the seat, wherever the car is) */
function atWheel(api, hands = null) {
  const q = api.person('Vince');
  if (!q) return null;
  V.car.updateMatrixWorld(true);
  const L = (x, y, z) => V.car.localToWorld(new THREE.Vector3(x, y, z));
  const hip = L(SEAT.x, SEAT.y - 0.66, SEAT.z - 0.06);
  q.x = hip.x; q.z = hip.z; q.h = V.car.rotation.y; q.cfg.face = (q.h * 180) / Math.PI - spot().turn; q.cfg.hips = hip.y - api.world(0, 0, 0).y; q.cfg.upright = 0.08;
  return (hands || [[SEAT.x - 0.15, SEAT.y - 0.28, SEAT.z + 0.43, false], [SEAT.x + 0.15, SEAT.y - 0.28, SEAT.z + 0.43, true]])
    .map(([x, y, z, left]) => { const p = L(x, y, z); return { x: p.x, y: p.y, z: p.z, w: 1, left }; });
}
/** A world point in the restaurant's frame, for a shot's camera */
function loc(api, v) {
  const o = api.world(0, 0, 0), t = (spot().turn * Math.PI) / 180, dx = v.x - o.x, dz = v.z - o.z;
  return [dx * Math.cos(t) - dz * Math.sin(t), v.y - o.y, dx * Math.sin(t) + dz * Math.cos(t)];
}
const inCarLoc = (api, x, y, z) => { V.car.updateMatrixWorld(true); return loc(api, V.car.localToWorld(new THREE.Vector3(x, y, z))); };

function set(t, api) {
  K.frame(1.7, 1.6);
  restaurant(api);
  cars();
}

// ---- the bang, and what is left ---------------------------------------------------------------------------------------
function blow() {
  if (V.news) V.news.visible = false;
  V.car.visible = false; V.wreck.visible = true;
  if (!V.wreck.parent) window.__city.scene.add(V.wreck);
  V.wreck.position.copy(V.car.position); V.wreck.rotation.copy(V.car.rotation);
  const g = V.fx = new THREE.Group(), c = V.car.position;
  g.position.copy(c);
  V.baseY = V.wreck.position.y;
  V.bits = [[1.6, 0.05, 1.2, 1.5, 10, 1], [0.06, 0.8, 1.1, -5, 6, -1], [0.06, 0.8, 1.1, 5, 7, 0.5], [1.4, 0.05, 0.8, -1, 8, -4]].map(([w, h, d, vx, vy, vz]) => { const o = box(g, w, h, d, mat(0x141210, { roughness: 1 }), 0, 0.9, 0); o.userData.v = new THREE.Vector3(vx, vy, vz); return o; });
  const basic = (color, opacity, add) => new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity, depthWrite: false, ...(add ? { blending: THREE.AdditiveBlending } : {}) });
  V.balls = [0xff5a10, 0xffb020, 0xfff0a0].map((col, i) => { const o = new THREE.Mesh(new THREE.SphereGeometry(1.6 - i * 0.4, 10, 8), basic(col, 0.95, true)); g.add(o); return o; });
  const puff = new THREE.SphereGeometry(1, 7, 6), flame = new THREE.SphereGeometry(0.25, 6, 5);
  V.smoke = Array.from({ length: 30 }, (_, i) => { const o = new THREE.Mesh(puff, lamp(i % 3 ? 0x151518 : 0x2a2a2e)); g.add(o); return o; });
  V.flames = Array.from({ length: 10 }, (_, i) => { const o = new THREE.Mesh(flame, basic(i % 2 ? 0xff5a10 : 0xff9a20, 0.8, true)); g.add(o); return o; });
  const lump = new THREE.IcosahedronGeometry(1, 1);
  V.fire = Array.from({ length: 18 }, (_, i) => { const o = new THREE.Mesh(lump, lamp([0xff6a10, 0xffa51e, 0xd93a08, 0x151518][i % 4])); g.add(o); return o; });
  V.over = false;
  window.__city.scene.add(g);
  window.__city.gameplay?.carFire?.cfx?.burst(c.x, c.y + 0.8, c.z, 6);
}
const over = new Map();
function overhead(i) {
  const c = i % 3 ? 0x151518 : 0x2a2a2e;
  if (!over.has(c)) over.set(c, new THREE.MeshBasicNodeMaterial({ color: c, depthTest: false, depthWrite: false, transparent: true, opacity: 1 }));
  return over.get(c);
}
/** The wreck burning: fireball, what was flung off it, the column of smoke that stays (t: s since the bang) */
function burning(t) {
  if (!V.fx) return;
  const up = Math.max(0, 6.5 * t - 7 * t * t); // (the bang lifts it off the road and drops it back)
  V.wreck.position.y = V.baseY + up;
  V.wreck.rotation.z = up * 0.12; V.wreck.rotation.x = -up * 0.08;
  for (const b of V.bits) { const v = b.userData.v, air = (v.y + Math.sqrt(v.y * v.y + 4 * 4.9 * 0.85)) / 9.8, u = Math.min(t, air); b.position.set(v.x * u, Math.max(0.05, 0.9 + v.y * u - 4.9 * u * u), v.z * u); b.rotation.set(u * 4, u * 2, u * 3); }
  V.balls.forEach((o, i) => { o.visible = t < 0.4; o.scale.setScalar(1 + t * 9 + i * 0.1); o.position.y = 1.5 + t * 2.2; o.material.opacity = Math.max(0, 0.9 * (1 - t / 0.4)); });
  V.fire.forEach((o, i) => { // lumps of fire and soot thrown out from the car, gone in a second and a half
    const k = t / (0.9 + (i % 5) * 0.14), a = i * 2.4, r = 1.2 + (i % 3) * 1.3;
    o.visible = k < 1;
    if (!o.visible) return;
    const out2 = Math.sqrt(k);
    o.position.set(Math.cos(a) * r * out2, 1 + (0.8 + (i % 4) * 1.1) * out2, Math.sin(a) * r * out2);
    o.rotation.set(a + t * 3, t * 2, a);
    o.scale.setScalar((1.6 - (i % 3) * 0.3) * Math.sin(Math.PI * Math.min(0.97, 0.2 + k * 0.8)));
  });
  V.smoke.forEach((o, i) => {
    const k = (t * 0.05 + i / V.smoke.length) % 1;
    o.visible = t > 0.3 + i * 0.06;
    // (from up the road the top of the column stands over the street trees, which would hide nearly all of it)
    if (V.over && o.position.y > 9) o.material = overhead(i);
    o.position.set(Math.sin(i * 2.4) * 0.9 + k * 4, 1 + k * 46, Math.cos(i * 1.7) * 0.9);
    o.scale.setScalar((2 + k * 8) * (k > 0.85 ? (1 - k) / 0.15 : 1)); // (thinning away at the top)
  });
  V.flames.forEach((o, i) => { const k = (t * 0.9 + i * 0.37) % 1; o.position.set(Math.sin(i * 2.1) * 0.6, 0.8 + k * 0.9, Math.cos(i * 3.7) * 1.4); o.scale.setScalar((1 - k) * (1.6 + 0.5 * Math.sin(t * (7 + i) + i))); });
}

// ---- the table --------------------------------------------------------------------------------------------------------
// (sitting: `at` is the middle of the chair's seat and `hips` how high the hips go; set hips back to undefined to stand up)
const HIPS = 0.53;
const YOU = { at: [0, 0.72], face: 0, anim: 'sit', hips: HIPS };
const VIN = { at: [0, 2.38], face: 180, anim: 'sit', hips: HIPS };
const TESS = { at: [-0.85, 1.55], face: 90 };
const OVER_YOU = { from: [-0.75, 1.6, 0.05], look: [0.2, 1.05, 2.7], to: [-0.6, 1.55, 0.2], fov: 52 };
const ON_VINCE = { from: [0.62, 1.4, 0.75], look: [-0.1, 1.12, 2.35], fov: 42 };
const ON_TESS = { from: [0.75, 1.55, 0.5], look: [-0.7, 1.35, 1.6], fov: 44 };
const ON_YOU = { from: [0.6, 1.4, 2.4], look: [-0.05, 1.15, 0.75], fov: 44 };
const PROPS = [{ key: 'glass', kind: 'glass', at: [-0.3, 0.84, 1.5] }, { key: 'wine', kind: 'glass', at: [0.3, 0.84, 1.82] }];
const napkin = (t, api) => [by(api, 'Vince', 0.1 + Math.sin(t * 1.2) * 0.02, 0.86, 0.36), by(api, 'Vince', -0.1 - Math.sin(t * 1.2) * 0.02, 0.86, 0.36, 1, true)];
const folding = (api) => { const q = api.person('Vince'); if (!q) return; const n = K.thing('napkin', 'napkin'); n.position.copy(api.world(0, 0.8, 2.02)); };
let pouring = null;
const tessPour = (t, api, dt) => { if (t > 0.3) (pouring ||= pour('cut_Tess', 'bottle', api.prop('glass'), 2.6))(dt); };
const overGlass = (t, api) => at(api, -0.45, 1.12, 1.52, Math.min(1, t * 2));
const slide = (t, api) => {
  const k = Math.min(1, Math.max(0, (t - 0.6) / 1.1));
  api.prop('glass').userData.level(0.85);
  api.prop('glass').position.copy(api.world(-0.3 + 0.24 * k, 0.84, 1.5 - 0.28 * k));
};
const BRAY = { at: [-4.6, 4.0], path: [[1.7, 4.0]], speed: 1.15, };
// the bag: on Callum's boot, in Brayden's hand, or strapped in Vince's seat
function bag(api, where, o) {
  const b = K.once('bag', makeBag);
  if (where === 'Brayden') K.hold('Brayden', b, 'right', 'fist');
  else { b.position.copy(api.world(...where)); b.rotation.set(0, (spot().turn * Math.PI) / 180, 0); }
  dressBag(b, o);
  onSeat(false);
  return b;
}
const BOOT = [-8.5, 1.34, 4.4]; // on Callum's boot
const PASS = () => CAR[0] + SEAT.z; // along the front: Vince's passenger seat
const tableTick = (extra) => (t, api, dt) => { set(t, api); folding(api); extra?.(t, api, dt); };
const onBoot = (t, api, o) => bag(api, BOOT, o);
const seated = tableTick((t, api) => { onSeat(true, api.time()); });
const earPiece = (name, cam, text, who, extra = {}) => ({ seconds: 2, phone: true, cam, props: PROPS, lines: [[who || name, text]], ...extra });

// Snake at your boot: the bomb goes in, he zips it, he walks off
const bomb = (t, api) => {
  const bm = K.thing('bomb', 'bomb');
  bm.getObjectByName('light').visible = (t * 3) % 1 < 0.6;
  bm.rotation.set(0, (spot().turn * Math.PI) / 180, 0);
  bm.getObjectByName('light').scale.setScalar(2);
  return bm;
};
const SNAKE_AT = { at: [-9.22, 4.3], face: 90, bow: 0.25 };
const overBag = (dx, dy) => (t, api) => at(api, BOOT[0] + dx, BOOT[1] + dy, BOOT[2], 1);
const SNAKE = [
  { seconds: 3.2, cam: { free: true, from: [-9.4, 1.75, 2.0], look: [-8.3, 1.15, 4.4], fov: 46 }, set: { Snake: { at: [-10.6, 3.3], path: [[-9.22, 4.3]], speed: 0.85, face: 90, reach: (t, api) => by(api, 'Snake', 0.2, 1.12, 0.35) } },
    update: (t, api) => { set(t, api); onBoot(t, api, { open: true, armed: false }); K.hold('Snake', bomb(t, api), 'right', 'pinch'); } },
  // close: his hand, the bomb, the light
  { seconds: 3.6, cam: { free: true, from: [-8.28, 1.93, 3.82], look: [-8.52, 1.17, 4.4], to: [-8.32, 1.84, 3.9], fov: 40 }, set: { Snake: { ...SNAKE_AT, path: [], reach: (t, api) => overBag(-0.08, 0.3 - 0.3 * Math.min(1, t / 1.8))(t, api) } },
    update: (t, api) => {
      set(t, api); onBoot(t, api, { open: true, armed: false });
      const bm = bomb(t, api), k = Math.min(1, t / 1.8);
      bm.visible = true; bm.position.copy(api.world(BOOT[0], BOOT[1] + 0.22 - 0.36 * k, BOOT[2]));
    } },
  { seconds: 2.6, cam: { free: true, from: [-8.05, 1.75, 3.75], look: [-8.55, 1.25, 4.4], fov: 42 }, set: { Snake: { reach: (t, api) => overBag(-0.18 + 0.34 * Math.min(1, t / 1.4), 0.03)(t, api) } },
    update: (t, api) => { set(t, api); onBoot(t, api, { open: t < 1.4, t }); const bm = bomb(t, api); bm.visible = t < 1.4; bm.position.copy(api.world(BOOT[0], BOOT[1] - 0.14, BOOT[2])); } },
  { seconds: 3, cam: { free: true, from: [-7.7, 1.6, 3.2], look: [-9.3, 1.2, 4.0], fov: 46 }, set: { Snake: { path: [[-9.6, 3.6], [-13, 3.4]], speed: 1.4, face: undefined, reach: null, bow: 0 } },
    update: (t, api) => { set(t, api); onBoot(t, api, { t }); } }
];

// Brayden: off your boot and along to Vince's car, behind Vince's back
const BEHIND = { from: [1.7, 1.65, 0.5], look: [-2.6, 1.0, 3.6], fov: 52 };
const lift = (t, api) => (t < 0.9 ? at(api, BOOT[0], BOOT[1], BOOT[2], Math.min(1, t * 2)) : null);
const CARRY = [
  { seconds: 6, cam: BEHIND, props: PROPS, set: { Snake: null, Brayden: { at: [-8.45, 3.45], path: [[-2.2, 3.45]], wait: 1, speed: 1.35, face: 0, reach: lift }, Vince: { bow: 0 } },
    update: tableTick((t, api) => bag(api, t < 0.9 ? BOOT : 'Brayden', { t: api.time() })), lines: [['Vince', "The money, and it's finished. My word.", 1.2]] },
  { seconds: 3.4, cam: OVER_YOU, props: PROPS, set: { Brayden: { at: [-1.6, 3.4], path: [[2.15, 3.35]], wait: 0, speed: 1.5, face: undefined, reach: null }, Vince: { reach: null } },
    update: tableTick((t, api) => { bag(api, 'Brayden', { t: api.time() }); door(1, (t - 2.2) * 1.2); }), lines: [['You', "It's in the car.", 0.5]] },
  // on the seat it goes, and the belt over it
  { seconds: 4, cam: { free: true, from: [4.2, 1.85, 2.55], look: [2.65, 0.85, 4.55], to: [4.0, 1.8, 2.7], fov: 40 }, props: PROPS,
    set: { Brayden: { at: [2.1, 3.42], path: [], face: 20, bow: 0.65, reach: (t, api) => at(api, PASS() - 0.2 + Math.min(0.3, Math.max(0, t - 1.4) * 0.4), 0.92, 4.2) } },
    update: tableTick((t, api) => { K.get('bag')?.removeFromParent(); onSeat(true, api.time()); V.belt.visible = t > 1.6; door(1, t < 3 ? 1 : 1 - (t - 3) * 2); }) }
];

const TABLE = scene(cuts({ You: YOU, Vince: VIN, Tess: TESS }, [
  { seconds: 3.2, cam: OVER_YOU, props: PROPS, set: { Tess: { hold: 'bottle' } }, enter: () => park(), update: tableTick((t, api) => { api.prop('glass').userData.level(0); onBoot(t, api, { armed: false }); }), lines: [['Vince', "You know my niece. She'll fix you a drink.", 0.5]] },
  { seconds: 4.5, cam: ON_TESS, props: PROPS, set: { Tess: { reach: overGlass, bow: 0.15, act: { name: 'pour', at: 0.3, arms: '' } } }, enter: () => { pouring = null; }, update: tableTick((t, api, dt) => { tessPour(t, api, dt); onBoot(t, api, { armed: false }); }), lines: [['Tess', "He's got six men out the back. I can count.", 1.2]] },
  { seconds: 3.4, cam: ON_YOU, props: PROPS, set: { Tess: { hold: null, bow: 0, act: { name: 'give', arms: '' }, reach: (t, api) => at(api, -0.3 + 0.24 * Math.min(1, Math.max(0, (t - 0.6) / 1.1)), 0.9, 1.5 - 0.28 * Math.min(1, Math.max(0, (t - 0.6) / 1.1)), t < 2 ? Math.min(1, t * 2) : 0) } }, update: tableTick((t, api) => { slide(t, api); onBoot(t, api, { armed: false }); }), lines: [['Vince', 'Ten years. You got old.', 1.4]] },
  { seconds: 2.6, cam: ON_VINCE, props: PROPS, set: { Tess: { reach: null, at: [-1.25, 1.1] }, Vince: { reach: napkin, bow: 0.15 } }, update: tableTick((t, api) => onBoot(t, api, { armed: false })), lines: [['You', 'You were already old.']] },
  ...SNAKE,
  ...CARRY
]));

// Little G on the phone: it stays at his right ear, the other hand does the arguing (a chop, a rest, a chop)
const gEar = onEar('Little G');
const onThePhone = (t, api) => { const k = Math.max(0, Math.sin(t * 2.6)) ** 2; return [gEar(t, api), by(api, 'Little G', -0.3, 1.12 + k * 0.16, 0.26 + k * 0.08, 1, true)].filter(Boolean); };
const EARS = scene(cuts({ You: { ...YOU, hold: 'glass' }, Vince: VIN, Tess: { at: [-1.25, 1.1], face: 90 } }, [
  { seconds: 3, phone: true, cam: { from: [-5.6, 1.65, 2.2], look: [-6.9, 1.35, 3.6], fov: 44 }, set: { 'Little G': { at: [-6.9, 3.4], face: 'cam', hold: 'phone', reach: onThePhone } }, update: seated, lines: [['Little G', "Bro. BRO. Snake just put something in our bag. It's fucking beeping!"]] },
  { seconds: 2.6, phone: true, cam: { from: [0.2, 1.55, 1.9], look: [1.5, 1.35, 3.4], fov: 40 }, set: { 'Little G': null, Brayden: { at: [1.5, 3.4], face: 'cam', reach: handToMouth('Brayden', 2.2) } }, update: seated, lines: [['Brayden', 'What, the money? I already dropped it off.']] },
  earPiece('Little G', { from: [-5.3, 1.65, 2.1], look: [-6.8, 1.4, 3.4], fov: 40 }, 'Dropped it off WHERE?', 'Little G', { set: { Brayden: null, 'Little G': { at: [-6.8, 3.4], face: 'cam', hold: 'phone', reach: onThePhone } }, update: seated }),
  { seconds: 3, phone: true, cam: { from: [0.3, 1.55, 1.8], look: [1.9, 1.25, 3.6], fov: 46 }, set: { 'Little G': null, Brayden: { at: [1.6, 3.4], face: 'cam', reach: (t, api) => at(api, PASS(), 1.1, 3.9, 1) } }, update: seated, lines: [['Brayden', "In Vince's car. You said it was for Vince!"]] },
  { seconds: 3.4, phone: true, cam: { from: [-5.2, 1.6, 2.0], look: [-6.8, 1.3, 3.4], fov: 46 }, set: { Brayden: null, 'Little G': { at: [-6.8, 3.4], face: 'cam', hold: 'phone', reach: onThePhone } }, update: seated, lines: [['Little G', "That's not the money, Brayden! It's newspaper! And a fucking BOMB!"]] },
  { seconds: 3.6, phone: true, cam: { from: [0.3, 1.55, 1.8], look: [1.6, 1.35, 3.4], fov: 40 }, set: { 'Little G': null, Brayden: { at: [1.6, 3.4], face: 'cam', bow: 0.2, reach: null } }, update: seated, lines: [['Brayden', "...So I shouldn't have put the seatbelt on it?", 0.5]] }
]));

// ---- out he goes ------------------------------------------------------------------------------------------------------
const MEN = [['Man1', 'Male_Adult_04', -0.2, [-1.9, 2.9]], ['Man2', 'Male_Adult_10', 0.5, [1.55, 3.1]]];
/** His men out of the door and shooting */
const gunmen = (t, api) => MEN.forEach(([n], i) => {
  if (!api.person(n)) return;
  const gun = K.thing(`gun${i}`, 'pistol'), flash = K.once(`flash${i}`, () => new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), lamp(0xffd060)));
  K.hold(n, gun, 'right', 'fist');
  flash.visible = t > 2 + i * 0.3 && (t * 3.3 + i * 0.5) % 1 < 0.3;
  const p = by(api, n, 0.12, 1.34, 0.72);
  if (p) flash.position.set(p.x, p.y, p.z);
});
const man = ([n, id, x, to]) => [n, { id, at: [x, 0.3], path: [to], speed: 1.5, wait: 0.3, face: 'You', reach: (t, api) => (t > 1.5 ? by(api, n, 0.12, 1.32, 0.55) : null) }];
const inHisCar = (t, api) => { set(t, api); onSeat(true, api.time()); };
const WALK = scene(cuts({ You: { ...YOU, hold: 'glass' }, Vince: VIN, Tess: { at: [-1.25, 1.1], face: 90 } }, [
  // he sees it, there in his own car, and smiles
  { seconds: 3, cam: ON_VINCE, props: PROPS, enter: () => park(), set: { Vince: { face: [2.6, 4.5], bow: 0 } }, update: (t, api) => { inHisCar(t, api); api.cast.setExpression(api.key('Vince'), 'amused'); } },
  { seconds: 2, cam: { free: true, from: [2.1, 1.75, 2.75], look: [3.0, 0.7, 4.8], fov: 40 }, update: inHisCar },
  // up, round the back of it, and the door opens
  { seconds: 4.2, cam: { free: true, from: [4.9, 1.75, 8.3], look: [1.2, 1.0, 5.2], fov: 50 }, set: { Vince: { at: [-0.45, 4.0], anim: null, hips: undefined, path: [[-0.45, 6.45], [2.3, 6.4]], speed: 1.15, face: undefined }, You: { anim: null, hips: undefined, face: [6, 5] } },
    update: (t, api) => { inHisCar(t, api); door(-1, (t - 2.6) * 1.1); } },
  // in he gets: the door shuts on him
  { seconds: 3.6, cam: { free: true, from: [5.6, 1.55, 7.1], look: [2.7, 1.0, 5.1], to: [5.4, 1.5, 6.9], fov: 40 }, set: { Vince: { at: [2.6, 5.3], path: [], anim: 'sit', bow: 0, reach: (t, api) => atWheel(api) } },
    update: (t, api) => { inHisCar(t, api); door(-1, t < 1.2 ? 1 : 1 - (t - 1.2) * 1.4); } },
  // a nod to the back of the restaurant
  { seconds: 2.6, cam: { free: true, from: [3.9, 1.45, 6.9], look: [2.3, 1.15, 4.9], fov: 40 }, set: { Vince: { reach: (t, api) => { const h = atWheel(api); api.person('Vince').cfg.bow = t > 0.7 && t < 1.5 ? 0.45 : 0; return h; } } }, update: inHisCar },
  // away he goes, and out they come
  { seconds: AWAY, cam: { free: true, from: [-3.4, 2.3, 8.6], look: [2.6, 1.0, 4.4], fov: 54 }, set: { Vince: { reach: (t, api) => { driveTo(t); return atWheel(api); } }, You: { at: [-0.6, 1.2], face: [4, 4] }, Tess: { at: [-1.6, 1.0], face: [4, 4] }, ...Object.fromEntries(MEN.map(man)) },
    enter: () => driveTo(0), update: (t, api) => { inHisCar(t, api); gunmen(t, api); } }
]));

// ---- the chase on foot: his men between you and him, and him getting away (missions.js calls these) ---------------------
function men(gameplay) {
  const c = gameplay.combat, me = window.__city.controllerManager.entities.person.position, list = [];
  const marks = [[8, 1.2], [-9, 1.6], [12, 3], [-12, 3], [10, 6.5], [-7, 6.8], [15, 2], [-15, 2], [6, 7]];
  const guns = ['pistol', 'pistol', 'uzi', 'pistol', 'pistol'];
  for (const [x, z] of marks) {
    const p = out(x, z), q = { x: p.x, z: p.z };
    if (list.length >= 5 || !c.free(q.x, q.z, 0.8) || Math.hypot(q.x - me.x, q.z - me.z) < 6 || !window.__city.missions.staging.around(q.x, q.z, 3).clear(q.x, q.z, 0.12)) continue;
    list.push(c.spawn({ x: q.x, z: q.z, weapon: guns[list.length], heading: Math.atan2(me.x - q.x, me.z - q.z), aggro: true }));
  }
  if (list.length < 5) list.push(...c.spawnGroup(me, 5 - list.length, guns));
  return list;
}
function chase(dt, stepT) {
  if (stepT < 8) hush();
  if (!V.car) park();
  cars();
  driveTo(AWAY + stepT);
  onSeat(true, stepT);
  restaurantStays();
  solid();
  const car = V.car;
  car.updateMatrixWorld(true);
  const hip = car.localToWorld(new THREE.Vector3(SEAT.x, SEAT.y - 0.66, SEAT.z - 0.06));
  const hands = [-0.15, 0.15].map((dx) => { const p = car.localToWorld(new THREE.Vector3(SEAT.x + dx, SEAT.y - 0.28, SEAT.z + 0.43)); return { x: p.x, y: p.y, z: p.z, w: 1, left: dx > 0 }; });
  window.__city.cast.setActor('cut_Vince', STORY_CAST.Vince, { x: hip.x, y: hip.y, z: hip.z, heading: car.rotation.y, hips: true, upright: 0.1, reach: hands }, 'sit');
}
let hushed;
function hush() {
  if (!document.getElementById('r8-hush')) { const s = document.createElement('style'); s.id = 'r8-hush'; s.textContent = 'body.r8-fight :is(.gm-big, .gm-sub, .mu-toast) { visibility: hidden !important; }'; document.head.append(s); }
  document.body.classList.add('r8-fight');
  clearTimeout(hushed); hushed = setTimeout(() => document.body.classList.remove('r8-fight'), 3000);
}
const restaurantStays = () => { if (R && !R.g.parent) window.__city.scene.add(R.g); };

// ---- the newspaper ----------------------------------------------------------------------------------------------------
const clearStreet = () => {
  const T = window.__city.trafficSystem, c = V.car.position;
  for (const q of T?.peds || []) if (q.placed && Math.hypot(q.x - c.x, q.z - c.z) < 30) q.placed = false;
  for (const v of T?.cars || []) if (!v.driven && !v.sceneHidden && Math.hypot(v.x - c.x, v.z - c.z) < 30) { v.sceneHidden = true; V.hidden.push(v); }
};
function newsInCar(on) {
  V.news ||= (() => {
    const g = new THREE.Group();
    box(g, 0.34, 0.25, 0.008, lamp(0xe6e2d4), 0, 0, 0);
    box(g, 0.29, 0.038, 0.004, lamp(0x1a1a1c), 0, 0.085, 0.006);
    for (let i = 0; i < 8; i++) box(g, 0.135, 0.008, 0.004, lamp(0x77746c), i % 2 ? 0.078 : -0.078, 0.03 - Math.floor(i / 2) * 0.035, 0.006);
    V.car.add(g);
    return g;
  })();
  V.news.visible = on;
  V.news.position.set(SEAT.x + 0.25, SEAT.y - 0.24, SEAT.z + 0.36); V.news.rotation.x = -0.18;
}
const INSIDE = { free: true, from: [0, 1.4, 0], look: [0, 1, 0], fov: 46 };
const NEAR = { free: true, from: [0, 1, 0], look: [1, 1, 0], fov: 34 };
const WIDE = { free: true, from: [-5.5, 2.3, 7.6], look: [50, 3, 7], fov: 36 };
let nearWas = null;
const lens = (near) => { const c = window.__city.cameraSystem.camera; if (near) { nearWas ??= c.near; c.near = near; } else if (nearWas !== null) { c.near = nearWas; nearWas = null; } c.updateProjectionMatrix(); };
const BOOM = {
  get at() { return here(); }, get turn() { return spot().turn; },
  end: () => { lens(0); for (const v of V.hidden) v.sceneHidden = false; V.hidden = []; window.__city.cast.setActor('cut_Vince', null, null); K.end(); },
  shots: [
    // in the car, held at the lights: one hand on the wheel, the other on the zip
    { seconds: 5.2, phone: true, cam: INSIDE, people: [{ who: 'Vince', anim: 'sit', hips: 0.6, reach: (t, api) => atWheel(api, [[SEAT.x - 0.15, SEAT.y - 0.28, SEAT.z + 0.43, false], t < 0.5 ? [SEAT.x + 0.15, SEAT.y - 0.28, SEAT.z + 0.43, true] : t < 1.6 ? [-SEAT.x - 0.16 + 0.3 * Math.min(1, (t - 0.5) / 0.9), SEAT.y - 0.16, SEAT.z + 0.1, true] : [SEAT.x + 0.37, SEAT.y - 0.34, SEAT.z + 0.35, true]]) }],
      enter: (api) => {
        for (const g of [...window.__city.gameplay.combat.list]) if (!g.dead) window.__city.gameplay.combat.remove(g);
        V.hidden = [];
        driveTo(60); lens(0.04);
        INSIDE.from = inCarLoc(api, 0.05, SEAT.y + 0.22, SEAT.z + 1.85);
        INSIDE.look = inCarLoc(api, -0.02, SEAT.y - 0.2, SEAT.z);
      },
      update: (t, api) => { set(t, api); K.frame(3.8, 1.6); newsInCar(t > 1.6); onSeat(true, t, { open: t > 0.9 }); V.belt.visible = t < 1.8; clearStreet(); if (t > 2.6) api.cast.setExpression(api.key('Vince'), 'surprised'); }, lines: [['Vince', 'Newspaper?', 2.8]] },
    { seconds: 3.4, cam: { free: true, from: [3.7, 1.6, 4.3], look: [-0.2, 1.45, 5.7], fov: 40 }, people: [{ who: 'You', at: [0.1, 6.0], face: 90 }, { who: 'Tess', at: [-0.3, 5.3], face: 90 }],
      update: (t, api) => { lens(0); set(t, api); }, lines: [['You', 'Read the obituaries.', 0.6]] },
    // near, low on the footpath: it sits at the lights a moment, and goes
    { seconds: 4.2, cam: NEAR,
      enter: (api) => {
        lens(0); driveTo(60); V.bang = false;
        NEAR.from = inCarLoc(api, 1.6, 1.1, -17); NEAR.look = inCarLoc(api, 0, 2.3, 0);
        V.near = [...NEAR.from];
      },
      update: (t, api) => {
        set(t, api); clearStreet();
        if (!V.bang) driveTo(60);
        if (t > 1 && !V.bang) { V.bang = true; blow(); boom(); window.__city.cameraSystem?.shake?.(1); }
        if (V.bang) burning(t - 1);
        const j = t > 1 && t < 1.8 ? (1.8 - t) * 0.25 : 0;
        NEAR.from = [V.near[0], V.near[1] + Math.sin(t * 61) * j, V.near[2] + Math.sin(t * 47) * j];
      } },
    // back past the two of you: the column stands over the street, and the shock reaches the windows
    { seconds: 4.5, cam: WIDE, people: [{ who: 'You', at: [0.1, 6.0], face: 90 }, { who: 'Tess', at: [-0.3, 5.3], face: 90 }],
      enter: (api) => {
        const c = loc(api, V.car.position);
        V.wide = { from: [-5.5, 2.3, 7.6], look: [c[0], c[1] + 11, c[2]] }; // (out in the road: the street trees are in the way from the footpath)
        Object.assign(WIDE, V.wide);
        V.heard = false;
      },
      update: (t, api) => {
        set(t, api); clearStreet(); V.over = true; burning(3.2 + t);
        const k = t - 0.3;
        if (k > 0 && !V.heard) { V.heard = true; boom(); window.__city.cameraSystem?.shake?.(0.7); }
        rattle(k);
        const j = k > 0 && k < 1 ? (1 - k) * 0.07 : 0;
        WIDE.from = [V.wide.from[0], V.wide.from[1] + Math.sin(t * 61) * j, V.wide.from[2] + Math.sin(t * 47) * j];
      } }
  ]
};

// ---- after ------------------------------------------------------------------------------------------------------------
// thin smoke hanging round Snake, mostly behind him so his face reads
function haze(t, api) {
  const q = api.person('Snake');
  if (!q) return;
  const from = api.world(-1.6, 0, 0.9), dx = q.x - from.x, dz = q.z - from.z, d = Math.hypot(dx, dz) || 1, ax = dx / d, az = dz / d;
  for (let i = 0; i < 30; i++) {
    const s = K.once(`haze${i}`, () => new THREE.Mesh(new THREE.SphereGeometry(0.35, 7, 6), new THREE.MeshBasicNodeMaterial({ color: 0x8a8a90, transparent: true, opacity: 0.2, depthWrite: false })));
    const k = (t * 0.12 + i / 30) % 1, side = (i % 2 ? 1 : -1) * (0.25 + ((i * 5) % 9) * 0.13), back = 0.35 + ((i * 3) % 7) * 0.2;
    s.position.set(q.x + ax * back + az * side, q.y + 0.25 + k * 2.1, q.z + az * back - ax * side);
    s.scale.setScalar(0.55 + k * 0.8);
    s.material.opacity = 0.14 * Math.sin(k * Math.PI);
  }
}
// up the road it is still burning
const wreck = (t, api) => { set(t, api); if (!V.fx) { driveTo(60); blow(); } V.car.visible = false; V.wreck.visible = true; V.over = true; burning(8 + api.time()); };
const reload = (t, api) => {
  const k = (t % 2) / 2;
  K.hold('Tess', K.thing('gun', 'pistol'), 'right', 'fist');
  if (k < 0.6) K.hold('Tess', K.thing('mag', 'magazine'), 'left', 'pinch'); else { api.cast.setHand(api.key('Tess'), 'left', null); }
};
const tessHands = (t, api) => { const k = Math.min(1, ((t % 2) / 2) * 1.8); return [by(api, 'Tess', 0.08, 1.16, 0.32), by(api, 'Tess', -0.02 - 0.2 * (1 - k), 1.0 + 0.14 * k, 0.3, 1, true)]; };
const PAIR = { You: { at: [-0.55, 1.0], face: 'Tess' }, Tess: { at: [0.45, 1.15], face: 'You', reach: tessHands } };
const C_YOU = { from: [0.75, 1.65, 0.45], look: [-0.55, 1.5, 1.05], fov: 44 };
const C_TESS = { from: [-0.9, 1.65, 0.3], look: [0.45, 1.45, 1.15], fov: 44 };
const tessTick = (t, api) => { wreck(t, api); reload(t, api); };
const AFTER0 = scene(cuts(PAIR, [
  { seconds: 3, cam: C_YOU, update: tessTick, lines: [['You', "He's your uncle.", 0.8]] },
  { seconds: 5, cam: C_TESS, update: tessTick, set: { Tess: { face: 'cam' } }, lines: [['Tess', 'He told me he had nothing to do with it. Looked me in the eye at Christmas, ten years running.', 0.5]] },
  { seconds: 3.4, cam: C_YOU, update: tessTick, set: { Tess: { face: 'You' }, You: { path: [[-0.2, 1.05]], speed: 0.4 } }, lines: [['You', 'I can afford the stool now.']] },
  { seconds: 3.4, cam: C_TESS, update: (t, api) => { tessTick(t, api); api.cast.setExpression(api.key('Tess'), 'warm'); }, lines: [['Tess', '...I knock off at ten.', 0.9]] },
  // back down the road he comes, out of the smoke
  { seconds: 6.5, cam: { free: true, from: [-1.3, 1.65, 3.3], look: [2.2, 1.3, 2.15], to: [-1.0, 1.6, 3.25], fov: 44 }, set: { You: { at: [0.75, 0.65], face: 'Snake' }, Tess: { face: 'Snake', reach: (t, api) => by(api, 'Tess', 0.05, 1.3, 0.5) }, Snake: { at: [8.5, 3.4], path: [[2.2, 2.3]], speed: 1.35, face: 'You', reach: (t, api) => by(api, 'Snake', -0.3, t < 4.4 ? 1.3 : 0.9, 0.3, t < 5.2 ? 1 : 0, true) } },
    update: (t, api) => {
      wreck(t, api);
      haze(t, api);
      K.hold('Tess', K.thing('gun', 'pistol'), 'right', 'fist');
      const d = K.thing('det', 'detonator'); d.scale.setScalar(1.7);
      if (t < 4.7) K.hold('Snake', d, 'left', 'fist');
      else { api.cast.setHand(api.key('Snake'), 'left', null); const q = api.person('Snake'), k = t - 4.7; d.visible = true; d.position.set(q.x - Math.cos(q.h) * 0.3 + Math.sin(q.h) * 0.3, Math.max(q.y + 0.04, q.y + 0.95 - 4.9 * k * k), q.z + Math.sin(q.h) * 0.3 + Math.cos(q.h) * 0.3); d.rotation.set(Math.min(1.5, k * 4), 0, 0); }
    }, lines: [['Snake', 'So. Who do I work for now?', 4.2]] }
]));
const AFTER = { get at() { return here(); }, get turn() { return spot().turn; }, shots: AFTER0.shots, end: () => { clearCars(); K.end(); } };

const TABLE_FOOT = out(0, 2.6);
export const JOBS = [{
  id: 'R8', act: '2026', name: 'Peace Talks', giver: 'Vince', crew: 'Callum', start: { place: 'R8_START' }, reward: 5000, chain: true, boxes, weather: 'midday',
  call: ['Vince', 'Lygon Street. Come hungry.'],
  begin: { card: ['PEACE TALKS', 'Lygon Street'], quick: true, car: { id: 'comodo', place: 'R8_START', heading: 0 } },
  steps: [
    { text: "Drive to Vince's on Lygon Street, with Davo.", at: { place: 'R8_VINCE' }, r: 30, car: true, passenger: 'Davo' },
    { text: 'Walk to the table.', at: TABLE_FOOT, r: 5, foot: true, retry: { at: 'R8_VINCE' } },
    { text: "Vince's table.", shots: TABLE },
    { text: 'In your ear.', shots: EARS },
    { text: 'The money.', shots: WALK },
    { text: 'Vince is getting away. Get through his men.', targets: 5, spawn: men, tick: chase, enough: { after: 60, left: 2 }, noDrive: true, keepOut, give: 'pistol', ally: 'Tess', retry: { at: 'R8_VINCE' } },
    { text: 'Newspaper.', shots: BOOM },
    { text: 'Smoke.', shots: AFTER }
  ]
}];

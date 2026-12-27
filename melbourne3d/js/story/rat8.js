// js/story/rat8.js: "Peace Talks", part 8 of the main story (docs/story/SCRIPT_2026.md). Vince's restaurant on Lygon Street:
// the table (Tess pours, Vince folds his napkin, Brayden takes the bag over the road behind him), Snake and the bag, the argument
// in your ear, Vince's black car going up, his last men (Tess fighting beside you: js/story/ally.js), and Snake out of the smoke.
import * as THREE from 'three/webgpu';
import { color, mix, smoothstep, mx_noise_float, positionLocal } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { findDoorstep, handToMouth } from './stage.js';
import { pour, makeProp } from './props.js';
import { cuts, kit, boom, at, by, box, cyl, mat, lamp } from './rat-kit.js';
import { signTexture } from '../interiors.js';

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
  // the windows' shards, for later
  const shards = new THREE.Group();
  for (let i = 0; i < 46; i++) { const s = box(shards, 0.07 + (i % 4) * 0.03, 0.05, 0.008, lamp(0xbfe0ee), ((i * 37) % 46) / 46 * 3.2 - 1.6 + (i % 2 ? 0.9 : -0.9), 0.9 + ((i * 17) % 13) / 11, 0); s.userData.v = new THREE.Vector3((i % 7 - 3) * 0.25, ((i * 3) % 5) * 0.4, 1.2 + (i % 5) * 0.5); s.userData.home = s.position.clone(); }
  shards.visible = false;
  g.add(shards);
  window.__city.scene.add(g);
  R = { g, panes, shards };
  return R;
}
function shatter(k) { // k: seconds since the bang; < 0 puts the glass back
  if (!R) return;
  R.panes.forEach((p) => { p.visible = k < 0; });
  R.shards.visible = k >= 0;
  for (const s of R.shards.children) {
    const t = Math.max(0, k), v = s.userData.v, y = s.userData.home.y + v.y * t - 4.9 * t * t;
    s.position.set(s.userData.home.x + v.x * Math.min(t, 1), Math.max(0.02, y), v.z * Math.min(t, 0.9));
    s.rotation.set(t * v.x * 6, t * 5, y > 0.02 ? t * v.z * 4 : 0);
  }
}
// burnt out: dark greys and rust in patches, a dull heat left in it, no glass
let burnt_;
function burntPaint() {
  if (burnt_) return burnt_;
  burnt_ = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0.25 });
  const n = mx_noise_float(positionLocal.mul(2.3));
  burnt_.colorNode = mix(mix(color(0x55514c), color(0x221f1d), smoothstep(-0.25, 0.1, n)), color(0x8a4320), smoothstep(0.12, 0.34, n));
  burnt_.emissive.set(0x120a06);
  return burnt_;
}
// the game's own sedan (models/custom/comodo.json), repainted: Vince's black, yours dark red
let model = null;
function sedan(tone) {
  const g = new THREE.Group();
  g.name = 'Prop:sedan';
  model ||= new GLTFLoader().loadAsync(new URL('../../../models/custom/comodo.json', import.meta.url).href);
  model.then((gltf) => {
    const body = gltf.scene.clone(true);
    body.traverse((o) => {
      if (!o.isMesh) return;
      if (tone === null) { if (/glass|lens/i.test(o.material?.name)) o.visible = false; else o.material = /tyre/i.test(o.material?.name) ? mat(0x0c0b0a, { roughness: 1 }) : burntPaint(); }
      else if (o.material?.name === 'Body') { o.material = o.material.clone(); o.material.color.setHex(tone); }
    });
    g.add(body);
  }, () => {});
  return g;
}
function cars(api, burnt = false) {
  for (const [key, [x, z], tone] of [['vcar', CAR, 0x08080a], ['mcar', MINE, 0x6a1c16]]) {
    const wreck = burnt && key === 'vcar';
    const o = K.once(`${key}${wreck ? '-burnt' : ''}`, () => {
      const c = sedan(wreck ? null : tone);
      c.position.copy(api.world(x, 0, z)); c.rotation.y = ((spot().turn + 90) * Math.PI) / 180;
      return c;
    });
    o.visible = true;
  }
}
function set(t, api, { burnt = false, glass = -1 } = {}) {
  K.frame(1.7, 1.6);
  restaurant(api);
  shatter(glass);
  cars(api, burnt);
}
// smoke puffs rising off the car
function smoke(t, api, n = 14) {
  for (let i = 0; i < n; i++) {
    const s = K.once(`puff${i}`, () => new THREE.Mesh(new THREE.SphereGeometry(0.5, 7, 6), new THREE.MeshBasicNodeMaterial({ color: 0x4a4a4e, transparent: true, opacity: 0.4, depthWrite: false })));
    const k = (t * 0.22 + i / n) % 1;
    s.position.copy(api.world(CAR[0] - 1.2 + ((i * 7) % 10) * 0.25, 0.8 + k * 3.2, CAR[1] - 0.5 + Math.sin(i * 2.4) * 0.6));
    s.scale.setScalar(0.5 + k * 1.3);
    s.material.opacity = 0.55 * (1 - k);
  }
}

// ---- the table --------------------------------------------------------------------------------------------------------
const YOU = { at: [0, 0.75], face: 0, anim: 'sit' };
const VIN = { at: [0, 2.38], face: 180, anim: 'sit' };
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
const inCar = (t, api) => { const q = api.person('Brayden'); return q && by(api, 'Brayden', 0.1, 0.9 + Math.sin(t * 5) * 0.06, 0.55); };
// the bag: in Brayden's hand, then on the seat by the car
function bag(api, where) {
  const b = K.thing('bag', 'bag');
  if (where === 'Brayden') K.hold('Brayden', b, 'right', 'fist');
  else b.position.copy(api.world(...where));
  return b;
}
const SEAT = [2.0, 0.95, 4.05];

const tableTick = (extra) => (t, api, dt) => { set(t, api); folding(api); extra?.(t, api, dt); };
const carried = tableTick((t, api) => bag(api, t < 5.4 ? 'Brayden' : SEAT));
const seated = tableTick((t, api) => bag(api, SEAT));
const earPiece = (name, cam, text, who, extra = {}) => ({ seconds: 2, phone: true, cam, props: PROPS, lines: [[who || name, text]], ...extra });

const AT_BOOT = { from: [-10.1, 1.75, 3.1], look: [-8.5, 1.15, 4.0], to: [-9.8, 1.65, 3.2], fov: 46 };
const blink = (api, t) => {
  const bm = K.thing('bomb', 'bomb'), l = bm.getObjectByName('light');
  l.visible = (t * 3) % 1 < 0.5;
  return bm;
};
const bootBag = [-8.45, 1.22, 4.3];
const SNAKE = {
  seconds: 5.5, cam: AT_BOOT, props: [],
  set: { Snake: { at: [-7.4, 3.3], path: [[-8.45, 3.7]], speed: 0.8, face: 0, bow: 0.45, reach: (t, api) => (t > 1.4 ? by(api, 'Snake', 0.15, 1.12, 0.5, Math.min(1, t - 1.4)) : by(api, 'Snake', 0.15, 1.05, 0.3)) } },
  update: (t, api) => {
    set(t, api);
    bag(api, bootBag);
    const bm = blink(api, t);
    if (t < 3.2) K.hold('Snake', bm, 'right', 'pinch'); else { api.cast.setHand(api.key('Snake'), 'right', null); bm.visible = true; bm.position.copy(api.world(bootBag[0] + 0.02, bootBag[1] + 0.02, bootBag[2])); }
  }
};

const TABLE = scene(cuts({ You: YOU, Vince: VIN, Tess: TESS }, [
  { seconds: 3.2, cam: OVER_YOU, props: PROPS, set: { Tess: { hold: 'bottle' } }, update: tableTick((t, api) => { api.prop('glass').userData.level(0); }), lines: [['Vince', "You know my niece. She'll fix you a drink.", 0.5]] },
  { seconds: 4.5, cam: ON_TESS, props: PROPS, set: { Tess: { reach: overGlass, bow: 0.15, act: { name: 'pour', at: 0.3, arms: '' } } }, enter: () => { pouring = null; }, update: tableTick(tessPour), lines: [['Tess', "He's got six men out the back. I can count.", 1.2]] },
  { seconds: 3.4, cam: ON_YOU, props: PROPS, set: { Tess: { hold: null, bow: 0, act: { name: 'give', arms: '' }, reach: (t, api) => at(api, -0.3 + 0.24 * Math.min(1, Math.max(0, (t - 0.6) / 1.1)), 0.9, 1.5 - 0.28 * Math.min(1, Math.max(0, (t - 0.6) / 1.1)), t < 2 ? Math.min(1, t * 2) : 0) } }, update: tableTick(slide), lines: [['Vince', 'Ten years. You got old.', 1.4]] },
  { seconds: 2.6, cam: ON_VINCE, props: PROPS, set: { Tess: { reach: null, at: [-1.25, 1.1] }, Vince: { reach: napkin, bow: 0.15 } }, update: tableTick(), lines: [['You', 'You were already old.']] },
  // behind him: over the road comes the bag
  { seconds: 6, cam: OVER_YOU, props: PROPS, set: { Brayden: BRAY, Vince: { bow: 0 } }, update: carried, lines: [['Vince', "The money, and it's finished. My word.", 1.2]] },
  { seconds: 3.2, cam: OVER_YOU, props: PROPS, set: { Brayden: { at: [1.7, 4.0], face: 0, bow: 0.55, reach: inCar }, Vince: { reach: null } }, update: seated, lines: [['You', "It's in the car.", 0.5]] },
  { seconds: 3, cam: { from: [0.7, 1.6, 2.6], look: [2.2, 1.0, 4.3], fov: 44 }, props: PROPS, set: { Brayden: { bow: 0.7 } }, update: seated }
]));

const EARS = scene(cuts({ You: { ...YOU, hold: 'glass' }, Vince: VIN, Tess: { at: [-1.25, 1.1], face: 90 } }, [
  SNAKE,
  { seconds: 3, phone: true, cam: { from: [-5.6, 1.65, 2.2], look: [-6.9, 1.35, 3.6], fov: 44 }, set: { Snake: { path: [[-12, 3.6]], speed: 1.1, face: undefined, reach: null, bow: 0 }, 'Little G': { at: [-6.9, 3.6], face: 'cam', reach: (t, api) => [by(api, 'Little G', 0.35 + Math.sin(t * 9) * 0.12, 1.45, 0.2), by(api, 'Little G', -0.35 - Math.sin(t * 9) * 0.12, 1.45, 0.2, 1, true)] } }, update: (t, api) => { set(t, api); bag(api, bootBag); blink(api, t).position.copy(api.world(bootBag[0], bootBag[1] + 0.04, bootBag[2])); }, lines: [['Little G', "Bro. BRO. Snake just put something in our bag. It's fucking beeping!"]] },
  { seconds: 2.6, phone: true, cam: { from: [0.2, 1.55, 2.5], look: [1.5, 1.35, 4.0], fov: 40 }, set: { Snake: null, 'Little G': null, Brayden: { at: [1.5, 4.0], face: 'cam', reach: handToMouth('Brayden', 2.2) } }, update: seated, lines: [['Brayden', 'What, the money? I already dropped it off.']] },
  earPiece('Little G', { from: [-5.3, 1.65, 2.1], look: [-6.8, 1.4, 3.6], fov: 40 }, 'Dropped it off WHERE?', 'Little G', { set: { Brayden: null, 'Little G': { at: [-6.8, 3.6], face: 'cam', reach: (t, api) => by(api, 'Little G', 0.2, 1.62, 0.02) } }, update: seated }),
  { seconds: 3, phone: true, cam: { from: [0.3, 1.55, 2.4], look: [1.7, 1.3, 4.1], fov: 46 }, set: { 'Little G': null, Brayden: { at: [1.6, 4.0], face: 'cam', reach: (t, api) => at(api, CAR[0] - 0.4, 1.05, 4.2, 1) } }, update: seated, lines: [['Brayden', "In Vince's car. You said it was for Vince!"]] },
  { seconds: 3.4, phone: true, cam: { from: [-5.2, 1.6, 2.0], look: [-6.8, 1.3, 3.6], fov: 46 }, set: { Brayden: null, 'Little G': { at: [-6.8, 3.6], face: 'cam', reach: (t, api) => [by(api, 'Little G', 0.4, 1.5 + Math.sin(t * 9) * 0.15, 0.25), by(api, 'Little G', -0.4, 1.5 - Math.sin(t * 9) * 0.15, 0.25, 1, true)] } }, update: seated, lines: [['Little G', "That's not the money, Brayden! It's newspaper! And a fucking BOMB!"]] },
  { seconds: 3.6, phone: true, cam: { from: [0.3, 1.55, 2.4], look: [1.6, 1.35, 4.0], fov: 40 }, set: { 'Little G': null, Brayden: { at: [1.6, 4.0], face: 'cam', bow: 0.2, reach: null } }, update: seated, lines: [['Brayden', "...So I shouldn't have put the seatbelt on it?", 0.5]] }
]));

// ---- out he goes ------------------------------------------------------------------------------------------------------
const SIT = [2.0, 4.05];
let banged = 0;
const paper = (api) => { const q = api.person('Vince'); if (!q) return; K.hold('Vince', K.once('news', () => makeProp('paper')), 'right', 'pinch'); };
function kaboom(t, api) {
  if (t > 0.35 && !banged) {
    banged = 1;
    const p = api.world(CAR[0], 0.8, CAR[1]);
    window.__city.gameplay?.carFire?.cfx?.burst(p.x, p.y, p.z, 4.5);
    window.__city.cameraSystem?.shake?.(1);
    boom();
  }
  const k = t - 0.35;
  set(t, api, { burnt: k > 0.15, glass: k > 0.05 ? k : -1 });
  const old = K.get('vcar'); if (old) old.visible = k <= 0.15;
  if (k > 0.3) smoke(t, api);
}
const WALK = scene(cuts({ You: { ...YOU, hold: 'glass' }, Vince: VIN, Tess: { at: [-1.25, 1.1], face: 90 } }, [
  { seconds: 3, cam: ON_VINCE, props: PROPS, enter: () => { banged = 0; }, set: { Vince: { face: [2.0, 4.6], bow: 0 } }, update: (t, api) => { seated(t, api); api.cast.setExpression(api.key('Vince'), 'amused'); } },
  { seconds: 3.6, cam: { from: [-1.3, 1.6, 2.2], look: [1.8, 1.0, 4.0], fov: 50 }, set: { Vince: { anim: null, path: [[0.7, 3.0], SIT], speed: 1, face: 180 }, You: { anim: null, face: [2, 4] } }, update: seated },
  // in he sits, the bag on his knee
  { seconds: 4, cam: { from: [1.1, 1.35, 2.3], look: [2.05, 0.95, 4.1], fov: 40 }, set: { Vince: { at: SIT, anim: 'sit', face: 180, bow: 0.3, reach: (t, api) => by(api, 'Vince', 0.18 - Math.min(0.36, Math.max(0, t - 0.8) * 0.3), 0.86, 0.38, 1) } }, update: (t, api) => { set(t, api); bag(api, [SIT[0], 0.82, SIT[1] - 0.3]); if (t > 2.2) paper(api); }, lines: [['Vince', 'Newspaper?', 2.4]] },
  { seconds: 3, cam: { from: [-0.6, 1.6, 2.2], look: [0.05, 1.5, 0.8], fov: 42 }, set: { You: { face: [2, 4] } }, update: (t, api) => { set(t, api); bag(api, [SIT[0], 0.82, SIT[1] - 0.3]); paper(api); }, lines: [['You', 'Read the obituaries.', 0.4]] },
  { seconds: 4.5, cam: { from: [-4.4, 2.1, 0.7], look: [1.6, 1.3, 3.0], to: [-4.9, 2.3, 0.8], fov: 56 }, set: { Vince: null, You: { at: [-0.5, 0.7], face: [2, 4], bow: 0.35 }, Tess: { at: [-1.4, 0.7], face: [2, 4], bow: 0.4 } }, update: kaboom }
]));

// ---- after ------------------------------------------------------------------------------------------------------------
// what's still burning inside it
function embers(t, api) {
  for (let i = 0; i < 14; i++) {
    const e = K.once(`ember${i}`, () => new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshBasicNodeMaterial({ color: i % 2 ? 0xff5a10 : 0xff9a20, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending })));
    const k = (t * 0.8 + i * 0.37) % 1;
    e.position.copy(api.world(CAR[0] - 1.3 + ((i * 5) % 14) * 0.2, 0.85 + k * 0.55, CAR[1] + Math.sin(i * 2.1) * 0.5));
    e.scale.setScalar((1 - k) * (0.8 + 0.5 * Math.abs(Math.sin(t * (7 + i) + i))));
  }
}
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
const wreck = (t, api) => { set(t, api, { burnt: true, glass: 9 }); smoke(t, api); embers(t, api); };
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
const AFTER = scene(cuts(PAIR, [
  { seconds: 3, cam: C_YOU, update: tessTick, lines: [['You', "He's your uncle.", 0.8]] },
  { seconds: 5, cam: C_TESS, update: tessTick, set: { Tess: { face: 'cam' } }, lines: [['Tess', 'He told me he had nothing to do with it. Looked me in the eye at Christmas, ten years running.', 0.5]] },
  { seconds: 3.4, cam: C_YOU, update: tessTick, set: { Tess: { face: 'You' }, You: { path: [[-0.2, 1.05]], speed: 0.4 } }, lines: [['You', 'I can afford the stool now.']] },
  { seconds: 3.4, cam: C_TESS, update: (t, api) => { tessTick(t, api); api.cast.setExpression(api.key('Tess'), 'warm'); }, lines: [['Tess', '...I knock off at ten.', 0.9]] },
  // out of the smoke
  { seconds: 6.5, cam: { from: [-1.6, 1.6, 0.9], look: [2.2, 1.2, 4.0], to: [-1.3, 1.55, 1.0], fov: 46 }, set: { You: { at: [-0.55, 1.0], face: 'Snake' }, Tess: { face: 'Snake', reach: (t, api) => by(api, 'Tess', 0.05, 1.3, 0.5) }, Snake: { at: [3.8, 5.4], path: [[0.9, 2.6]], speed: 0.8, face: 'You', reach: (t, api) => by(api, 'Snake', 0.3, t < 3.8 ? 1.1 : 0.9, 0.25, t < 4.6 ? 1 : 0) } },
    update: (t, api) => {
      wreck(t, api);
      haze(t, api);
      K.hold('Tess', K.thing('gun', 'pistol'), 'right', 'fist');
      const d = K.thing('det', 'detonator');
      if (t < 3.9) K.hold('Snake', d, 'right', 'fist');
      else { api.cast.setHand(api.key('Snake'), 'right', null); const q = api.person('Snake'), k = t - 3.9; d.visible = true; d.position.set(q.x - Math.cos(q.h) * 0.3 + Math.sin(q.h) * 0.3, Math.max(q.y + 0.04, q.y + 0.95 - 4.9 * k * k), q.z + Math.sin(q.h) * 0.3 + Math.cos(q.h) * 0.3); d.rotation.set(Math.min(1.5, k * 4), 0, 0); }
    }, lines: [['Snake', 'So. Who do I work for now?', 3.6]] }
]));

const TABLE_FOOT = out(0, 2.6);
export const JOBS = [{
  id: 'R8', act: '2026', name: 'Peace Talks', giver: 'Vince', crew: 'Callum', start: { place: 'R8_START' }, reward: 5000, chain: true, weather: 'midday',
  call: ['Vince', 'Lygon Street. Come hungry.'],
  begin: { card: ['PEACE TALKS', 'Lygon Street'], quick: true, car: { id: 'comodo', place: 'R8_START', heading: 0 } },
  steps: [
    { text: "Drive to Vince's on Lygon Street, with Davo.", at: { place: 'R8_VINCE' }, r: 30, car: true, passenger: 'Davo' },
    { text: 'Walk to the table.', at: TABLE_FOOT, r: 5, foot: true, retry: { at: 'R8_VINCE' } },
    { text: "Vince's table.", shots: TABLE },
    { text: 'In your ear.', shots: EARS },
    { text: 'The money.', shots: WALK },
    { text: "Vince's last men. Take them out: Tess is with you.", targets: 5, weapons: ['pistol', 'pistol', 'uzi', 'pistol', 'pistol'], give: 'pistol', ally: 'Tess', retry: { at: 'R8_VINCE' } },
    { text: 'Smoke.', shots: AFTER }
  ]
}];

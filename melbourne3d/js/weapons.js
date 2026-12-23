// Every weapon in one table: the player's numbers (js/gameplay.js), the numbers armed hostiles shoot with
// (js/combat.js: `npc`), the low-poly model built in code (js/people.js draws it in a hand) and the HUD icon (drawn from
// the same parts). Models are built pointing down +z with the origin in the shooting hand's palm (y up); `muzzle` and
// `support` (where the other hand holds it) are distances along z.
//
//   slot     the number key; Tab / the wheel / the GUN button cycle in table order
//   rate     seconds between shots; mag, reload (s); range (m); pellets
//   spread   the cone (radians, half-angle) a standing, unaimed first shot falls in; `move` is added at a run (js/gameplay.js
//            spreadNow). The crosshair's gap is drawn from the same number, so it always shows the real cone
//   bloom    { inc, max } (radians): every shot adds `inc`, capped at `max`; it fades in ~0.35 s once firing stops
//   aimMod   multiplies spread + bloom while aiming down the sights (0: exact)
//   recoil   { up, side, hold }: how far a shot kicks the view (radians); held fire climbs for `hold` shots, then weaves from
//            side to side in the same pattern every time, so it can be learnt and pulled against. It settles by itself
//   zoom     the view's field (degrees) while aiming; scope: [far, farther] fields through a telescopic sight instead
//   adsSpeed walking speed while aiming (m/s)
//   dmg      per pellet / hit. People in the crowd go down at any hit; the hostile's `hp` is spent.
//            A player's bullet through a hostile's head does x1.5 (HEADSHOT_MULT in js/gameplay.js; not rockets or fists)
//   blast    rockets: { r: radius m, dmg: at the centre, falls off to 0 at r }, speed m/s
//   npc      what a hostile shoots with: rate, burst (shots), err (aim error, radians, at 20 m standing still),
//            dmg (to the player per hit), range, sight
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const metal = { color: 0x1b1c1e, roughness: 0.35, metalness: 0.8 };
const dark = { color: 0x2b2d31, roughness: 0.45, metalness: 0.6 };
const grip = { color: 0x2b2420, roughness: 0.7, metalness: 0 };
const olive = { color: 0x4a5a3a, roughness: 0.6, metalness: 0.3 };
const wood = { color: 0x5a3820, roughness: 0.55, metalness: 0 };
const brass = { color: 0xb08a3c, roughness: 0.35, metalness: 0.9 };
const glass = { color: 0x2a4a7a, roughness: 0.05, metalness: 0.9 };
const steel = { color: 0x8d9298, roughness: 0.32, metalness: 0.9 };
const pink = { color: 0xff3f8a, roughness: 0.6, metalness: 0 };
const MATS = { metal, dark, grip, olive, wood, brass, glass, steel, pink };
// a part: ['b', w, h, d, x, y, z, mat, tilt] (a box with bevelled edges; tilt about x, radians) or ['c', radius, length, x, y, z, mat] (a cylinder along z)
const B = (w, h, d, x, y, z, m = 'metal', tilt = 0) => ['b', w, h, d, x, y, z, m, tilt];
const C = (r, len, x, y, z, m = 'metal') => ['c', r, len, x, y, z, m];

export const WEAPONS = [
  { id: 'pistol', slot: 1, name: 'Pistol', mag: 12, rate: 0.28, reload: 1.2, range: 90, pellets: 1, spread: 0.006, move: 0.01, dmg: 34, auto: false, sound: 'pistol', bloom: { inc: 0.008, max: 0.032 }, aimMod: 0.35, recoil: { up: 0.013, side: 0.003, hold: 99 }, zoom: 42, adsSpeed: 2.8,
    muzzle: 0.17, support: 0, hand: { fwd: 0.07, down: 0.03 }, twoHanded: false,
    npc: { rate: 0.5, burst: 3, err: 0.05, dmg: 8, range: 45, sight: 38 },
    parts: [B(0.029, 0.036, 0.192, 0, 0.058, 0.074), B(0.026, 0.02, 0.17, 0, 0.032, 0.07, 'dark'), C(0.007, 0.02, 0, 0.056, 0.172, 'dark'), B(0.03, 0.028, 0.03, 0, 0.058, -0.004, 'dark'),
      B(0.029, 0.112, 0.042, 0, -0.034, -0.02, 'grip', 0.2), B(0.031, 0.012, 0.048, 0, -0.093, -0.031, 'dark', 0.2), B(0.008, 0.005, 0.05, 0, -0.005, 0.042, 'dark'), B(0.008, 0.03, 0.005, 0, 0.008, 0.066, 'dark'), B(0.005, 0.02, 0.006, 0, 0.01, 0.035),
      B(0.004, 0.009, 0.006, 0, 0.08, 0.16), B(0.018, 0.008, 0.007, 0, 0.08, -0.012)] },
  { id: 'uzi', slot: 2, name: 'Uzi', mag: 32, rate: 0.085, reload: 1.6, range: 70, pellets: 1, spread: 0.015, move: 0.012, dmg: 16, auto: true, sound: 'uzi', bloom: { inc: 0.0032, max: 0.03 }, aimMod: 0.55, recoil: { up: 0.0065, side: 0.005, hold: 9 }, zoom: 44, adsSpeed: 2.8,
    muzzle: 0.27, support: 0.1, hand: { fwd: 0.06, down: 0.03 }, hold: { f: 0.3, s: -0.1, u: -0.12 }, twoHanded: true,
    npc: { rate: 0.13, burst: 6, err: 0.085, dmg: 4, range: 38, sight: 34 },
    parts: [B(0.046, 0.06, 0.26, 0, 0.055, 0.1), B(0.04, 0.016, 0.24, 0, 0.09, 0.1, 'dark'), C(0.011, 0.06, 0, 0.055, 0.25, 'dark'), C(0.007, 0.05, 0, 0.055, 0.29), B(0.026, 0.17, 0.034, 0, -0.085, 0.03, 'dark'), B(0.036, 0.1, 0.05, 0, -0.03, 0.025, 'grip'),
      B(0.034, 0.085, 0.036, 0, -0.028, -0.03, 'grip'), B(0.05, 0.034, 0.1, 0, 0.02, 0.17, 'grip'), B(0.006, 0.02, 0.008, 0, 0.108, 0.2), B(0.022, 0.018, 0.008, 0, 0.107, -0.01), B(0.012, 0.014, 0.02, 0, 0.104, 0.1), B(0.034, 0.05, 0.012, 0, 0.05, -0.036, 'dark')] },
  { id: 'shotgun', slot: 3, name: 'Shotgun', mag: 6, rate: 0.85, reload: 2.2, range: 26, pellets: 8, spread: 0.055, move: 0.01, dmg: 15, auto: false, sound: 'shotgun', bloom: { inc: 0.01, max: 0.02 }, aimMod: 0.75, recoil: { up: 0.045, side: 0.006, hold: 99 }, zoom: 46, adsSpeed: 2.4,
    muzzle: 0.6, support: 0.3, hand: { fwd: 0.06, down: 0.03 }, hold: { f: 0.34, s: -0.11, u: -0.1 }, twoHanded: true,
    npc: { rate: 1.1, burst: 1, err: 0.06, dmg: 9, range: 24, sight: 30, pellets: 4 },
    parts: [C(0.0125, 0.62, 0, 0.062, 0.32), C(0.0125, 0.48, 0, 0.032, 0.28, 'dark'), C(0.015, 0.02, 0, 0.032, 0.525), B(0.046, 0.042, 0.17, 0, 0.018, 0.3, 'wood'), B(0.04, 0.066, 0.2, 0, 0.045, 0.01), B(0.042, 0.02, 0.06, 0, 0.055, 0.0, 'dark'),
      B(0.036, 0.056, 0.12, 0, 0.018, -0.13, 'wood', 0.24), B(0.038, 0.1, 0.2, 0, -0.008, -0.27, 'wood', 0.08), B(0.04, 0.108, 0.018, 0, -0.008, -0.375, 'grip', 0.04), B(0.03, 0.07, 0.036, 0, -0.03, -0.01, 'wood', 0.35), B(0.008, 0.005, 0.06, 0, -0.02, 0.05), B(0.005, 0.01, 0.005, 0, 0.079, 0.62, 'brass')] },
  { id: 'm4', slot: 4, name: 'M4 Rifle', mag: 30, rate: 0.11, reload: 1.9, range: 150, pellets: 1, spread: 0.007, move: 0.02, dmg: 26, auto: true, sound: 'm4', bloom: { inc: 0.0016, max: 0.02 }, aimMod: 0.25, recoil: { up: 0.0085, side: 0.0055, hold: 10 }, zoom: 30, adsSpeed: 2.2,
    muzzle: 0.62, support: 0.38, hand: { fwd: 0.06, down: 0.03 }, hold: { f: 0.36, s: -0.11, u: -0.1 }, twoHanded: true,
    npc: { rate: 0.16, burst: 4, err: 0.04, dmg: 5, range: 60, sight: 45 },
    parts: [B(0.04, 0.05, 0.22, 0, 0.066, 0.08, 'dark'), B(0.036, 0.04, 0.17, 0, 0.03, 0.05), B(0.048, 0.048, 0.25, 0, 0.056, 0.31, 'dark'), B(0.052, 0.008, 0.24, 0, 0.056, 0.31), B(0.008, 0.052, 0.24, 0, 0.056, 0.31), B(0.022, 0.01, 0.42, 0, 0.094, 0.21),
      C(0.0085, 0.2, 0, 0.056, 0.52), C(0.013, 0.05, 0, 0.056, 0.6, 'dark'), B(0.012, 0.045, 0.014, 0, 0.085, 0.45), C(0.014, 0.14, 0, 0.05, -0.1), B(0.034, 0.075, 0.13, 0, 0.032, -0.23, 'dark'), B(0.036, 0.1, 0.018, 0, 0.026, -0.3, 'grip'),
      B(0.024, 0.085, 0.056, 0, -0.03, 0.11, 'metal', -0.08), B(0.024, 0.085, 0.054, 0, -0.1, 0.125, 'metal', -0.24), B(0.03, 0.095, 0.038, 0, -0.035, -0.028, 'grip', 0.3), B(0.008, 0.005, 0.055, 0, -0.012, 0.035),
      B(0.034, 0.012, 0.07, 0, 0.105, 0.09), B(0.006, 0.038, 0.05, 0.016, 0.128, 0.09), B(0.006, 0.038, 0.05, -0.016, 0.128, 0.09), B(0.038, 0.006, 0.05, 0, 0.149, 0.09)] },
  { id: 'sniper', slot: 5, name: 'Sniper Rifle', mag: 5, rate: 1.25, reload: 2.6, range: 400, pellets: 1, spread: 0.055, move: 0.05, dmg: 115, auto: false, sound: 'sniper', bloom: { inc: 0, max: 0 }, aimMod: 0, recoil: { up: 0.05, side: 0.006, hold: 99 }, zoom: 40, scope: [15, 6], adsSpeed: 1.5,
    muzzle: 0.86, support: 0.34, hand: { fwd: 0.06, down: 0.03 }, hold: { f: 0.36, s: -0.11, u: -0.1 }, twoHanded: true,
    npc: { rate: 2.4, burst: 1, err: 0.02, dmg: 24, range: 120, sight: 90 },
    parts: [B(0.044, 0.05, 0.36, 0, 0.03, 0.12, 'olive'), B(0.048, 0.036, 0.26, 0, 0.026, 0.36, 'olive'), C(0.017, 0.24, 0, 0.066, 0.08), C(0.0115, 0.52, 0, 0.066, 0.52), C(0.017, 0.07, 0, 0.066, 0.83, 'dark'), B(0.038, 0.06, 0.12, 0, 0.022, -0.11, 'olive', 0.2),
      B(0.04, 0.11, 0.21, 0, 0.0, -0.25, 'olive', 0.05), B(0.038, 0.03, 0.15, 0, 0.068, -0.23, 'olive'), B(0.042, 0.116, 0.02, 0, 0.0, -0.36, 'grip'), B(0.032, 0.095, 0.042, 0, -0.035, -0.03, 'olive', 0.32), B(0.026, 0.055, 0.075, 0, -0.018, 0.12, 'dark'), B(0.008, 0.005, 0.055, 0, -0.012, 0.035),
      C(0.017, 0.24, 0, 0.125, 0.08, 'dark'), C(0.027, 0.09, 0, 0.125, 0.23, 'dark'), C(0.022, 0.06, 0, 0.125, -0.06, 'dark'), C(0.0235, 0.004, 0, 0.125, 0.2755, 'glass'), B(0.02, 0.03, 0.02, 0, 0.1, 0.02), B(0.02, 0.03, 0.02, 0, 0.1, 0.14), B(0.018, 0.02, 0.022, 0, 0.148, 0.08), B(0.045, 0.01, 0.012, -0.034, 0.058, -0.03), B(0.018, 0.018, 0.018, -0.06, 0.053, -0.03, 'dark')] },
  { id: 'rocket', slot: 6, name: 'Rocket Launcher', mag: 1, rate: 1.4, reload: 2.6, range: 140, pellets: 1, spread: 0.004, move: 0.01, dmg: 120, auto: false, sound: 'rocket', bloom: { inc: 0, max: 0 }, aimMod: 0.5, recoil: { up: 0.05, side: 0.004, hold: 99 }, zoom: 44, adsSpeed: 1.8,
    speed: 42, blast: { r: 9, dmg: 150 }, muzzle: 0.6, support: 0.28, hand: { fwd: 0.04, down: 0.06 }, hold: { f: 0.3, s: -0.04, u: -0.02 }, twoHanded: true,
    npc: { rate: 3, burst: 1, err: 0.08, dmg: 30, range: 70, sight: 45, rocket: true },
    parts: [C(0.052, 0.86, 0, 0.12, 0.08, 'olive'), C(0.066, 0.12, 0, 0.12, -0.42, 'dark'), C(0.058, 0.05, 0, 0.12, -0.33, 'olive'), C(0.058, 0.06, 0, 0.12, 0.5, 'dark'), C(0.045, 0.12, 0, 0.12, 0.58, 'olive'), C(0.022, 0.06, 0, 0.12, 0.66, 'brass'),
      B(0.03, 0.1, 0.04, 0, -0.03, 0, 'grip', 0.2), B(0.03, 0.1, 0.04, 0, -0.03, 0.28, 'grip'), B(0.04, 0.03, 0.12, 0, 0.055, 0.02, 'dark'), B(0.04, 0.03, 0.06, 0, 0.055, 0.28, 'dark'), B(0.024, 0.07, 0.14, 0.05, 0.19, 0.12, 'dark'), C(0.02, 0.15, 0.05, 0.215, 0.12)] },
  { id: 'fists', slot: 7, name: 'Fists', melee: true, mag: Infinity, rate: 0.38, reload: 0, range: 1.9, pellets: 1, spread: 0, dmg: 24, auto: false, sound: 'punch', bloom: { inc: 0, max: 0 }, aimMod: 1,
    muzzle: 0, support: 0, hand: { fwd: 0, down: 0 }, twoHanded: false, npc: null, parts: [] },
  // the zoo's tranquilliser rifle (js/zoo-escape.js): a dart you can see fly, a puff of gas and no bang; whoever it hits goes to sleep
  { id: 'dart', slot: 8, name: 'Tranquilliser Rifle', mag: 3, rate: 0.9, reload: 1.7, range: 110, pellets: 1, spread: 0.009, move: 0.015, dmg: 60, auto: false, dart: true, sound: 'dart', bloom: { inc: 0, max: 0 }, aimMod: 0.1, recoil: { up: 0.012, side: 0.002, hold: 99 }, zoom: 30, adsSpeed: 2.2,
    muzzle: 0.67, support: 0.32, hand: { fwd: 0.06, down: 0.03 }, hold: { f: 0.36, s: -0.11, u: -0.1 }, twoHanded: true, npc: null,
    parts: [B(0.042, 0.048, 0.5, 0, 0.03, 0.2, 'wood'), B(0.038, 0.06, 0.12, 0, 0.018, -0.1, 'wood', 0.22), B(0.036, 0.105, 0.2, 0, -0.008, -0.24, 'wood', 0.08), B(0.04, 0.112, 0.018, 0, -0.012, -0.35, 'grip'), C(0.018, 0.22, 0, 0.066, 0.06), C(0.0125, 0.44, 0, 0.068, 0.4, 'steel'), C(0.02, 0.06, 0, 0.068, 0.635, 'dark'),
      C(0.02, 0.26, 0, 0.022, 0.42, 'steel'), C(0.0225, 0.02, 0, 0.022, 0.54, 'brass'), B(0.03, 0.09, 0.04, 0, -0.035, -0.03, 'wood', 0.32), B(0.008, 0.005, 0.055, 0, -0.012, 0.035), B(0.05, 0.012, 0.012, -0.03, 0.07, -0.02, 'steel'), C(0.007, 0.07, 0.026, 0.05, 0.16, 'pink'), C(0.007, 0.07, 0.026, 0.066, 0.16, 'pink'),
      C(0.015, 0.2, 0, 0.118, 0.07, 'dark'), C(0.021, 0.06, 0, 0.118, 0.19, 'dark'), C(0.018, 0.004, 0, 0.118, 0.222, 'glass'), B(0.016, 0.03, 0.016, 0, 0.096, 0.02), B(0.016, 0.03, 0.016, 0, 0.096, 0.13)] }
];
export const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

const matCache = new Map();
const material = (name) => {
  if (!matCache.has(name)) matCache.set(name, new THREE.MeshStandardNodeMaterial(MATS[name]));
  return matCache.get(name);
};
const partCache = new Map();
// (a weapon's parts as one geometry per material: a few draw calls each, shared by everyone holding one)
function partGeometries(id) {
  if (partCache.has(id)) return partCache.get(id);
  const by = new Map();
  for (const p of WEAPON_BY_ID[id].parts) {
    let g, mat;
    if (p[0] === 'b') {
      g = new RoundedBoxGeometry(p[1], p[2], p[3], 1, Math.min(p[1], p[2], p[3]) * 0.18);
      if (p[8]) g.rotateX(p[8]);
      g.translate(p[4], p[5], p[6]); mat = p[7];
    } else { g = new THREE.CylinderGeometry(p[1], p[1], p[2], 14).rotateX(Math.PI / 2).translate(p[3], p[4], p[5]); mat = p[6]; }
    if (g.index) g = g.toNonIndexed();
    if (!by.has(mat)) by.set(mat, []);
    by.get(mat).push(g);
  }
  const out = [...by].map(([mat, list]) => [mat, mergeGeometries(list)]);
  partCache.set(id, out);
  return out;
}
/** A weapon's model: a Group pointing down +z (empty for fists) */
export function buildWeaponModel(id) {
  const g = new THREE.Group();
  g.name = `Gun:${id}`;
  for (const [mat, geo] of partGeometries(id)) {
    const m = new THREE.Mesh(geo, material(mat));
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** The HUD icon: an SVG of the model from the side, muzzle to the right (fists: a fist) */
export function weaponIconSVG(id) {
  const w = WEAPON_BY_ID[id];
  if (!w.parts.length) return '<svg viewBox="0 0 40 24" width="40" height="24"><rect x="9" y="6" width="22" height="13" rx="5" fill="currentColor"/><rect x="11" y="3" width="4" height="6" rx="2" fill="currentColor"/><rect x="16" y="2" width="4" height="6" rx="2" fill="currentColor"/><rect x="21" y="3" width="4" height="6" rx="2" fill="currentColor"/></svg>';
  // each part as a rect: z along the screen's x, y up
  const rects = w.parts.map((p) => (p[0] === 'b' ? { l: p[6] - p[3] / 2, r: p[6] + p[3] / 2, t: p[5] + p[2] / 2, b: p[5] - p[2] / 2 } : { l: p[5] - p[2] / 2, r: p[5] + p[2] / 2, t: p[4] + p[1], b: p[4] - p[1] }));
  const x0 = Math.min(...rects.map((r) => r.l)), x1 = Math.max(...rects.map((r) => r.r));
  const y0 = Math.min(...rects.map((r) => r.b)), y1 = Math.max(...rects.map((r) => r.t));
  const k = Math.min(52 / (x1 - x0), 22 / (y1 - y0));
  const out = rects.map((r) => `<rect x="${((r.l - x0) * k + 2).toFixed(1)}" y="${((y1 - r.t) * k + 1).toFixed(1)}" width="${((r.r - r.l) * k).toFixed(1)}" height="${Math.max(1.5, (r.t - r.b) * k).toFixed(1)}" fill="currentColor"/>`).join('');
  return `<svg viewBox="0 0 56 24" width="56" height="24">${out}</svg>`;
}

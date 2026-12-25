// Drivable cars from Earth Online's first release (assets/vehicles/eo/*.glb, see assets/vehicles/eo/LICENSE and CREDITS.md):
//   Earth Online, https://github.com/duolahypercho/earthonline, commit 0e2aaaa, MIT License, Copyright (c) 2026 Duola
// Their "fleet-v3" LOD1 / LOD2 models (metres, +z forward, +x left, wheels at ground level, so scale 1 and no lift). They are
// US models: the steering wheel is on the left. Each wheel is a node `Wheel_FL` (steer, with the brake caliper) holding a
// `Wheel_FL_Spin` (disc, rim, tyre) that turns; gameplay.js drives a wheel entry by setting rotation.x (spin) and, for the
// 'wheel-front-*' ones, rotation.y (steer), so each entry here is a small proxy that splits the two onto the right nodes.
// Changes: MeshPhysicalMaterial (clearcoat, sheen, anisotropy) is flattened to MeshStandardMaterial (the cars are one
// player car at a time but the glTF has ~150 meshes); per-car paint; Victoria Police livery on the patrol sedan: white body,
// blue-and-white chequered (Sillitoe) band along both sides and "POLICE" on the doors, as in js/rcc-police.js.
// The GLBs load the first time a car is wanted (gameplay's CUSTOM_CARS `load`), not at start-up.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { QUALITY } from './quality.js';
import { fitCabin, shapeFromGlass } from './car-cabins.js';
import { BODY_SPECS, buildSteerableWheelGeo, carStyleCode, createCarWheelMaterial } from './cars.js';

const BASE = new URL('../assets/vehicles/eo/', import.meta.url).href;
// ?eolod=1|2 forces a detail level; otherwise the Low tier takes the lighter LOD2 (about 6k triangles against 20k)
const LOD = (() => {
  const f = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('eolod') : null;
  return f === '1' || f === '2' ? Number(f) : QUALITY === 'low' ? 2 : 1;
})();

// handling: [top speed, acceleration, grip] for gameplay.js's drive(); wheelbase from the GLB's wheel nodes (FL.z - RL.z)
export const EO_CARS = [
  { id: 'eo-compactHatch', file: 'compactHatch', name: 'Compact hatch', paint: 0x1f5fbf, handling: [48, 6, 12], wheelbase: 2.56, line: 'A little hatch. Fits anywhere.' },
  { id: 'eo-sedan', file: 'sedan', name: 'Family sedan', paint: 0xb9bdc3, handling: [53, 6.3, 11.5], wheelbase: 2.82, line: 'A family sedan. Sensible.' },
  { id: 'eo-wagon', file: 'wagon', name: 'Station wagon', paint: 0x2d5a42, handling: [50, 5.8, 11], wheelbase: 2.79, line: 'The wagon. Room for the whole footy team.' },
  { id: 'eo-compactSuv', file: 'compactSuv', name: 'Compact SUV', paint: 0xe9e9e5, handling: [49, 5.6, 10.5], wheelbase: 2.68, line: 'A compact SUV. School-run special.' },
  { id: 'eo-pickup', file: 'pickup', name: 'Pickup ute', paint: 0xa8241b, handling: [46, 5.3, 9.5], wheelbase: 3.68, line: 'A ute. Tradie royalty.' },
  { id: 'eo-deliveryVan', file: 'deliveryVan', name: 'Delivery van', paint: 0xf0f0ee, handling: [40, 4.3, 8.5], wheelbase: 3.3, line: 'A delivery van. Not fast, but it carries.' },
  { id: 'eo-boxTruck', file: 'boxTruck', name: 'Box truck', paint: 0xe0a21b, handling: [34, 3.2, 7], wheelbase: 4.32, line: 'A box truck. Mind the clearance.' },
  { id: 'eo-patrolSedan', file: 'patrolSedan', name: 'Victoria Police patrol sedan', police: true, lights: 'rb', handling: [62, 7.8, 12.5], wheelbase: 3.05, line: 'A patrol car. Bold.' },
  // the second batch (same commit): more body styles, three emergency vehicles made in code from the pickup, delivery van and box
  // truck (livery, light bar, ladder: see build()). `traffic: [base body kind, ...]` puts it on the street (js/traffic.js).
  { id: 'eo-coupe', file: 'coupe', name: 'Fjord Falcor GT', paint: 0x8f1d1d, handling: [56, 7, 12], wheelbase: 2.72, line: 'The Falcor GT. Two doors, one bad idea.' },
  { id: 'eo-exoticCoupe', file: 'exoticCoupe', name: 'HSB Redback V12', paint: 0xe3b11b, handling: [76, 10.2, 13.5], wheelbase: 2.62, line: 'The Redback. Venomous. Mind the trams.' },
  { id: 'eo-sedanSport', file: 'sedanSport', name: 'Holdan Comodo SSV Redline', paint: 0x20262e, handling: [60, 7.4, 12.5], wheelbase: 2.83, line: 'The Comodo SSV. Properly quick.' },
  { id: 'eo-fullSizeSuv', file: 'fullSizeSuv', name: 'Toyoda Landboss 200', paint: 0xd8d6cf, handling: [48, 5.5, 9.5], wheelbase: 3.3, line: 'The Landboss. Bull bar not included.' },
  { id: 'eo-minivan', file: 'minivan', name: 'Toyoda Tarraga people mover', paint: 0x6d7f8f, handling: [44, 4.8, 9.5], wheelbase: 2.69, line: 'The Tarraga. Seats eight, sulks at nine.' },
  { id: 'eo-patrolSuv', file: 'patrolSuv', name: 'Victoria Police patrol SUV', police: true, lights: 'rb', fit: { hw: 1.06, bandZ: [-1.25, 1.3], bandY: 0.78, textY: 0.58, textZ: -0.1 }, handling: [58, 7.2, 11], wheelbase: 2.69, line: 'A patrol SUV. Room for the paddy wagon crowd.' },
  { id: 'eo-cityBus', file: 'cityBus', name: 'Metro city bus', paint: 0x1f6f8b, handling: [30, 2.6, 6], wheelbase: 7.21, line: 'A city bus. Please move down the back.' },
  { id: 'eo-policeUte', file: 'pickup', name: 'Victoria Police ute', livery: 'police', lights: 'rb', bar: { y: 1.93, z: 0.45, w: 1.35 }, fit: { hw: 0.995, bandZ: [-2.3, 1.75], bandY: 0.95, textY: 0.72, textZ: 0.45 }, handling: [58, 7, 10.5], wheelbase: 3.68, line: 'A police ute. The tradie of the thin blue line.' },
  { id: 'eo-ambulance', file: 'deliveryVan', name: 'Ambulance', livery: 'ambulance', lights: 'rw', bar: { y: 2.56, z: 0.9, w: 1.5 }, paint: 0xf4f4f2, handling: [46, 5.2, 8.5], wheelbase: 3.3, line: 'An ambulance. Lights on, mate, you are the emergency.' },
  { id: 'eo-fireTruck', file: 'boxTruck', name: 'Fire rescue truck', livery: 'fire', lights: 'rw', bar: { y: 2.33, z: 3.0, w: 1.7 }, paint: 0xc4151c, handling: [36, 3.4, 6.5], wheelbase: 4.32, line: 'A fire truck. The ladder is on the roof, mind the bridges.' }
];
/** What goes in the street traffic (js/traffic.js): id -> [the traffic body kind it takes its footprint from, rare]. The bus is left out (the traffic has its own buses). */
// Cars made for the street only (not on the player's car button): a base model with things bolted on (accessory() below)
const EO_VARIANTS = [
  { id: 'eo-taxiSedan', file: 'sedan', paint: 0xf2b705, fit: 'taxi', roof: { y: 1.43, z: -0.25 }, wheelbase: 2.82 },
  { id: 'eo-taxiWagon', file: 'wagon', paint: 0xf2b705, fit: 'taxi', roof: { y: 1.47, z: -0.2 }, wheelbase: 2.79 },
  { id: 'eo-tradieUte', file: 'pickup', paint: 0xf0f0ee, fit: 'tradie', wheelbase: 3.68 },
  { id: 'eo-roofBoxWagon', file: 'wagon', fit: 'roofBox', roof: { y: 1.47, z: -0.45 }, wheelbase: 2.79 },
  { id: 'eo-ladderVan', file: 'deliveryVan', paint: 0xf0f0ee, fit: 'ladders', roof: { y: 2.55, z: -0.5 }, wheelbase: 3.3 }
];
// [overall length, half width] in metres of each base model: the traffic's spacing and collision box
const EO_SIZE = {
  compactHatch: [4.08, 0.9], sedan: [4.96, 0.92], wagon: [4.77, 0.92], compactSuv: [4.7, 0.95], pickup: [5.9, 0.98], deliveryVan: [5.47, 1.05],
  boxTruck: [7.68, 1.2], coupe: [4.51, 0.92], sedanSport: [4.96, 0.92], fullSizeSuv: [5.74, 1.0], minivan: [4.58, 0.98], exoticCoupe: [4.42, 0.96]
};
const defOf = (id) => EO_CARS.find((d) => d.id === id) || EO_VARIANTS.find((d) => d.id === id);
/** { len, halfWidth, axle } of a traffic car, or null */
export function eoSize(id) {
  const d = defOf(id), s = d && EO_SIZE[d.file];
  return s ? { len: s[0], halfWidth: s[1], axle: d.wheelbase / 2 } : null;
}

// the body kind (js/traffic.js CAR_KINDS / BODY_SPECS) each one stands in for on the street
export const EO_TRAFFIC = {
  'eo-compactHatch': 'sedan', 'eo-sedan': 'sedan', 'eo-wagon': 'sedan', 'eo-compactSuv': 'suv', 'eo-pickup': 'pickup', 'eo-deliveryVan': 'van',
  'eo-boxTruck': 'van', 'eo-taxiSedan': 'sedan', 'eo-taxiWagon': 'sedan', 'eo-tradieUte': 'pickup', 'eo-roofBoxWagon': 'sedan', 'eo-ladderVan': 'van',
  'eo-coupe': 'sedan', 'eo-exoticCoupe': 'sedan', 'eo-sedanSport': 'sedan', 'eo-fullSizeSuv': 'suv', 'eo-minivan': 'minivan',
  'eo-policeUte': 'pickup', 'eo-ambulance': 'van', 'eo-fireTruck': 'van'
};
// civilians in the traffic, cycled (about one car in three; the everyday ones come up most). The emergency ones are about one in sixty
export const EO_CIVILIAN_MIX = ['eo-compactHatch', 'eo-wagon', 'eo-tradieUte', 'eo-compactSuv', 'eo-taxiSedan', 'eo-deliveryVan', 'eo-sedan', 'eo-pickup',
  'eo-compactHatch', 'eo-boxTruck', 'eo-sedanSport', 'eo-roofBoxWagon', 'eo-compactSuv', 'eo-ladderVan', 'eo-minivan', 'eo-wagon', 'eo-taxiWagon', 'eo-coupe',
  'eo-compactHatch', 'eo-fullSizeSuv', 'eo-sedan', 'eo-exoticCoupe'];
export const EO_EMERGENCY_MIX = ['eo-ambulance', 'eo-fireTruck', 'eo-policeUte'];
// roughly Australian road colours: mostly white, silver and grey, then blue, red and a few others
const CIVILIAN_PAINT = [0xf4f5f6, 0xb9bdc3, 0x1f3354, 0x3a3d42, 0xf4f5f6, 0x9b1c1f, 0x14171b, 0x2b5fa8, 0x8e959c, 0x2d5a42, 0xf4f5f6, 0x7a1c1c, 0xc9b99a, 0x5b7d9a, 0xc4561c];

// the emergency vehicles' light bars: on by default, I toggles them for the car being driven (main.js)
const lightsOn = new Map();
export const hasLights = (id) => EO_CARS.some((d) => d.id === id && d.lights);
export const lightsAreOn = (id) => lightsOn.get(id) !== false;
export function toggleLights(id) { lightsOn.set(id, !lightsAreOn(id)); return lightsAreOn(id); }

const stdCache = new Map();
/** MeshStandardMaterial from a glTF material (the loader makes MeshPhysicalMaterial for the clearcoat / sheen extensions) */
function flatten(m) {
  if (!m.isMeshPhysicalMaterial) return m;
  let s = stdCache.get(m);
  if (!s) {
    s = new THREE.MeshStandardMaterial({ name: m.name, color: m.color, metalness: m.metalness, roughness: m.roughness, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, transparent: m.transparent, opacity: m.opacity, side: m.side, depthWrite: m.depthWrite });
    stdCache.set(m, s);
  }
  return s;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const plane = (w, h, x, y, z, sx) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(sx * Math.PI / 2); g.translate(x, y, z); return g; };
/** Flat decals on a car's flanks: geoms is [[geometry, name], ...] sharing one material */
function decal(root, geoms, map, extra) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.4, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, ...extra });
  for (const [g, name] of geoms) { const mesh = new THREE.Mesh(g, m); mesh.name = name; root.add(mesh); }
}
const both = (name, w, h, hw, y, z) => [[plane(w, h, hw, y, z, 1), name + '-L'], [plane(w, h, -hw, y, z, -1), name + '-R']];
const checkTex = (cols, rows, a, b) => { const t = canvasTex(cols * 16, rows * 16, (g) => { for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { g.fillStyle = (k + r) % 2 ? a : b; g.fillRect(k * 16, r * 16, 16, 16); } }); t.magFilter = THREE.NearestFilter; return t; };
const textTex = (text, color) => canvasTex(512, 96, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = color; g.font = '900 78px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4, w - 12); });
/** Victoria Police livery: white paint, tartan band and lettering on both flanks */
function policeLivery(meshes, root, bounds) {
  for (const o of meshes) if (/^(VehicleLiveryBodyBlack|VehicleLiveryWhite|VehiclePaint)$/.test(o.material.name)) o.material.color.setHex(0xf2f4f6);
  const hw = bounds.hw + 0.004, bz = bounds.bandZ, bandLen = bz[1] - bz[0], zc = (bz[0] + bz[1]) / 2;
  decal(root, both('check-band', bandLen, 0.15, hw, bounds.bandY, zc), checkTex(Math.round(bandLen / 0.075), 2, '#ffffff', '#12399c'));
  const lettering = canvasTex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#12399c'; g.font = '900 52px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', 128, 34, 240); });
  decal(root, both('POLICE', 0.8, 0.2, hw, bounds.textY, bounds.textZ), lettering, { transparent: true, alphaTest: 0.4 });
}
/** Ambulance (from the delivery van): white, a red-and-yellow checkerboard side stripe and AMBULANCE lettering (generic: no real service's logo) */
function ambulanceLivery(meshes, root) {
  for (const o of meshes) if (o.material.name === 'VehiclePaint') o.material.color.setHex(0xf4f4f2);
  decal(root, both('check-stripe', 3.6, 0.3, 1.275, 0.98, -0.85), checkTex(24, 2, '#d4141c', '#ffd200'));
  decal(root, both('AMBULANCE', 1.7, 0.32, 1.275, 1.55, -0.85), textTex('AMBULANCE', '#c4121a'), { transparent: true, alphaTest: 0.4 });
}
/** Fire truck (from the box truck): red, white stripes, roller-door side panels and a ladder on the roof */
function fireLivery(meshes, root) {
  for (const o of meshes) if (/^(VehiclePaint|VehicleBoxPanel|VehicleBoxRoof)$/.test(o.material.name)) o.material.color.setHex(0xc4151c);
  const hw = 1.2, white = canvasTex(8, 8, (g) => { g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 8, 8); });
  for (const y of [1.2, 2.78]) decal(root, both('stripe', 5.8, 0.16, hw, y, -0.95), white);
  const door = canvasTex(128, 128, (g) => { g.fillStyle = '#a9aeb4'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#6f757c'; for (let k = 0; k < 16; k++) g.fillRect(0, k * 8, 128, 2); g.fillStyle = '#2a2d31'; g.fillRect(52, 118, 24, 5); g.strokeStyle = '#3b3f44'; g.lineWidth = 4; g.strokeRect(2, 2, 124, 124); });
  for (const z of [-3.0, -1.35, 0.3]) decal(root, both('roller-door', 1.5, 1.2, hw, 1.98, z), door);
  decal(root, both('FIRE', 2.0, 0.32, hw, 3.1, -1.0), textTex('FIRE RESCUE', '#f4f4f2'), { transparent: true, alphaTest: 0.4, color: 0xffffff });
  // the ladder: two rails, rungs and four mounts on the box roof (one merged mesh)
  const parts = [], add = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const z0 = -3.4, z1 = 1.5;
  for (const x of [-0.32, 0.32]) add(0.06, 0.1, z1 - z0, x, 3.62, (z0 + z1) / 2);
  for (let z = z0 + 0.15; z < z1; z += 0.36) add(0.7, 0.04, 0.04, 0, 3.62, z);
  for (const z of [-3.1, -0.6, 1.2]) for (const x of [-0.32, 0.32]) add(0.08, 0.2, 0.08, x, 3.45, z);
  const ladder = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.8, roughness: 0.35 }));
  ladder.name = 'ladder'; ladder.castShadow = true; root.add(ladder);
}
/** A roof light bar of two lamp halves (def.bar: y, z, width); the second half is blue for police, white for fire / ambulance. Named like the GLB's
 *  own emergency materials so flashBar() drives both the same way. */
function addLightBar(root, bar, mode) {
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.4 });
  const lamp = (name, color, emissive) => { const m = new THREE.MeshStandardMaterial({ name, color, emissive, emissiveIntensity: 0.08, roughness: 0.25 }); return m; };
  const red = lamp('VehicleEmergencyRed', 0x401014, 0xff1020), second = mode === 'rb' ? lamp('VehicleEmergencyBlue', 0x101840, 0x2060ff) : lamp('VehicleEmergencyBlue', 0xdddddd, 0xffffff);
  const d = 0.34, w = bar.w, put = (g, m, name) => { const o = new THREE.Mesh(g, m); o.name = name; o.castShadow = false; root.add(o); return o; };
  put(new THREE.BoxGeometry(w + 0.1, 0.06, d + 0.08).translate(0, bar.y + 0.03, bar.z), dark, 'lightbar-base');
  const meshes = [put(new THREE.BoxGeometry(w / 2 - 0.02, 0.11, d).translate(-w / 4, bar.y + 0.115, bar.z), red, 'lightbar-red'),
    put(new THREE.BoxGeometry(w / 2 - 0.02, 0.11, d).translate(w / 4, bar.y + 0.115, bar.z), second, 'lightbar-second')];
  return meshes;
}
const flat1 = (name, color, roughness, metalness, extra) => new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
let accMats = null;
const accessoryMats = () => (accMats ||= {
  steel: flat1('acc-steel', 0x8d9399, 0.4, 0.8), black: flat1('acc-black', 0x17191c, 0.55, 0.3), alloy: flat1('acc-alloy', 0xc9ced3, 0.35, 0.8),
  sign: flat1('acc-sign', 0xffffff, 0.4, 0, { map: canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#ffd21c'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414'; g.font = '900 66px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TAXI', w / 2, h / 2 + 4, w - 20); }), emissive: 0x6a5410 })
});
/** Roof signs, racks, ladders and a toolbox for the street-only variants */
function accessory(root, def) {
  const M = accessoryMats(), parts = new Map();
  const add = (mat, w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z); (parts.get(mat) || parts.set(mat, []).get(mat)).push(g); };
  const ladder = (x, y, z, len) => { for (const s of [-0.17, 0.17]) add(M.alloy, 0.04, 0.07, len, x + s, y, z); for (let k = -len / 2 + 0.15; k < len / 2; k += 0.3) add(M.alloy, 0.32, 0.025, 0.04, x, y, z + k); };
  if (def.fit === 'taxi') {
    const { y, z } = def.roof;
    add(M.black, 0.5, 0.04, 0.2, 0, y + 0.02, z);
    add(M.black, 0.46, 0.17, 0.11, 0, y + 0.125, z);
    for (const s of [1, -1]) { const g = new THREE.PlaneGeometry(0.44, 0.155); if (s < 0) g.rotateY(Math.PI); g.translate(0, y + 0.125, z + s * 0.057); (parts.get(M.sign) || parts.set(M.sign, []).get(M.sign)).push(g); }
  } else if (def.fit === 'roofBox') {
    const { y, z } = def.roof;
    for (const x of [-0.56, 0.56]) add(M.black, 0.04, 0.09, 1.3, x, y + 0.02, z);
    for (const dz of [-0.45, 0.45]) add(M.black, 1.3, 0.04, 0.07, 0, y + 0.08, z + dz);
    add(M.black, 0.72, 0.26, 1.25, -0.14, y + 0.23, z); add(M.black, 0.62, 0.17, 0.25, -0.14, y + 0.2, z + 0.72);
  } else if (def.fit === 'ladders') {
    const { y, z } = def.roof;
    for (const dz of [-1.2, 0.2, 1.4]) { add(M.steel, 1.7, 0.05, 0.07, 0, y + 0.13, z + dz); for (const x of [-0.8, 0.8]) add(M.steel, 0.06, 0.13, 0.07, x, y + 0.05, z + dz); }
    ladder(-0.45, y + 0.2, z + 0.1, 3.4); ladder(0.35, y + 0.2, z - 0.15, 2.8);
  } else if (def.fit === 'tradie') {
    // a full-length ladder rack: posts from the tray sides, rails above the cab, a ladder on top and a toolbox behind the cab
    for (const x of [-0.94, 0.94]) { for (const z of [-2.75, -1.15]) add(M.steel, 0.07, 1.0, 0.07, x, 1.6, z); add(M.steel, 0.07, 0.07, 3.6, x, 2.1, -1.0); add(M.steel, 0.06, 0.5, 0.06, x, 1.85, 0.6); }
    for (const z of [-2.75, -1.15, 0.6]) add(M.steel, 1.95, 0.06, 0.07, 0, 2.13, z);
    ladder(-0.4, 2.21, -0.9, 3.5); ladder(0.45, 2.21, -1.1, 2.8);
    add(M.alloy, 1.6, 0.36, 0.46, 0, 1.36, -1.05); add(M.black, 1.62, 0.04, 0.48, 0, 1.56, -1.05);
  }
  for (const [mat, list] of parts) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.name = mat.name; m.castShadow = true; root.add(m); }
}
// where the livery sits on the patrol sedan's flanks (metres; half-width of the doors, band z span, heights)
const POLICE_FIT = { hw: 0.93, bandZ: [-0.95, 1.05], bandY: 0.62, textY: 0.42, textZ: -0.15 };


/** Merge every mesh outside the wheel nodes into one mesh per material (a car is a handful of draw calls, not ~150) */
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map(), gone = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (let a = o.parent; a; a = a.parent) if (/^Wheel_(FL|FR|RL|RR)(_Spin)?$/.test(a.name)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const only = new THREE.BufferGeometry();
    only.setAttribute('position', g.attributes.position);
    if (g.attributes.normal) only.setAttribute('normal', g.attributes.normal); else { g.computeVertexNormals(); only.setAttribute('normal', g.attributes.normal); }
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(only);
    gone.push(o);
  });
  for (const o of gone) o.removeFromParent();
  const out = [];
  for (const [m, list] of groups) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m);
    mesh.name = 'merged-' + m.name; mesh.castShadow = m.name !== 'VehicleGlass' && m.name !== 'VehicleGlassTint'; mesh.receiveShadow = true;
    mesh.renderOrder = m.transparent ? 1 : 0;
    root.add(mesh); out.push(mesh);
  }
  return out;
}
/** The roof bar's red and blue (or white) flash in police.js's rhythm (0.8 s alternation, 12 Hz strobe), driven by the draw while isOn() */
function flashBar(meshes, root, isOn) {
  const red = meshes.find((m) => m.material.name === 'VehicleEmergencyRed'), blue = meshes.find((m) => m.material.name === 'VehicleEmergencyBlue');
  if (!red || !blue) return;
  const tick = () => {
    const t = performance.now() / 1000, ph = (t * 1.25) % 1, on = isOn(), strobe = (t * 12) % 1 < 0.5;
    red.material.emissiveIntensity = on && ph < 0.5 && strobe ? 5 : 0.08;
    blue.material.emissiveIntensity = on && ph >= 0.5 && strobe ? 6 : 0.08;
  };
  red.onBeforeRender = tick;
  root.userData.flash = { redName: red.name, tick };
}

const linerMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.95 });
/** The models have open wheel arches: a dark block between each pair of wheels, so nobody sees daylight through the car */
function addArchLiners(root) {
  const p = new THREE.Vector3(), b = new THREE.Box3();
  root.updateMatrixWorld(true);
  for (const id of ['FL', 'RL']) {
    const w = root.getObjectByName('Wheel_' + id);
    if (!w) continue;
    root.worldToLocal(w.getWorldPosition(p));
    const r = b.setFromObject(w).getSize(new THREE.Vector3()).y / 2;
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.4, Math.abs(p.x) * 2 - 0.36), r * 1.3, r * 2.2), linerMat);
    m.name = 'ArchLiner-' + id; m.position.set(0, p.y + r * 0.38, p.z);
    root.add(m);
  }
}

/** The car's model, repainted and dressed: { root, wheels }. opts.always: the lights stay on (the traffic's) */
async function build(def, opts = {}) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(`${BASE}${def.file}-lod${opts.traffic ? 2 : def.police || def.livery === 'police' ? 1 : LOD}.glb`);
  const root = gltf.scene, light = opts.traffic || (LOD === 2 && !def.police && def.livery !== 'police');
  // the light models have a black lining close behind the glass where a cabin should be: it comes out, a cabin goes in (openUp)
  if (light) { const off = []; root.traverse((o) => { if (o.isMesh && o.material.name === 'VehicleInterior' && !/_Spin$/.test(o.parent?.name || '')) off.push(o); }); for (const o of off) o.removeFromParent(); }
  root.name = 'EoCar_' + def.id;
  const flat = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.material.name !== 'VehicleGlass' && o.material.name !== 'VehicleGlassTint';
    o.receiveShadow = true;
    const key = o.material;
    if (!flat.has(key)) { const m = flatten(key).clone(); flat.set(key, m); }
    o.material = flat.get(key);
    // (a police car's glass is solid and dark: blended glass over a bare cabin made the whole car look see-through)
    if ((def.police || def.livery === 'police') && /^VehicleGlass/.test(o.material.name)) { o.material.transparent = false; o.material.opacity = 1; o.material.depthWrite = true; o.material.color.setHex(0x0d1318); o.material.roughness = 0.12; o.castShadow = true; }
    if (def.paint !== undefined && o.material.name === 'VehiclePaint') o.material.color.setHex(def.paint);
  });
  const merged = mergeByMaterial(root);
  if (light) openUp(root, merged);
  if (light && !opts.traffic) realWheels(root);
  addArchLiners(root);
  const fit = typeof def.fit === 'object' ? def.fit : POLICE_FIT;
  if (def.police || def.livery === 'police') policeLivery(merged, root, fit);
  else if (def.livery === 'ambulance') ambulanceLivery(merged, root);
  else if (def.livery === 'fire') fireLivery(merged, root);
  if (def.fit && typeof def.fit === 'string') accessory(root, def);
  const bar = def.bar ? addLightBar(root, def.bar, def.lights) : [];
  if (def.lights) flashBar([...merged, ...bar], root, opts.always ? () => true : () => lightsAreOn(def.id));
  return { root, wheels: wheelsOf(root) };
}
/** Clear glass over a fitted cabin (js/car-cabins.js), and the driver's seat in root.userData.seat */
function openUp(root, merged) {
  const panes = merged.filter((o) => /^VehicleGlass/.test(o.material.name) && !/Lens/.test(o.material.name));
  if (!panes.length) return;
  for (const o of panes) Object.assign(o.material, { transparent: true, opacity: 0.4, depthWrite: false }), o.material.color.setHex(0x121b22), o.castShadow = false;
  const shape = shapeFromGlass(panes.map((o) => o.geometry), { floor: 0.42 });
  if (!shape) return;
  const { mesh, seat } = fitCabin(shape);
  root.add(mesh);
  root.userData.seat = seat;
}
/** Each wheel's { r, x, y, z, side } in the car's space, measured from its tyre */
function wheelSizes(root) {
  const out = {}, b = new THREE.Box3(), c = new THREE.Vector3(), s = new THREE.Vector3();
  root.updateMatrixWorld(true);
  for (const id of ['FL', 'FR', 'RL', 'RR']) {
    const w = root.getObjectByName(`Wheel_${id}_Spin`);
    if (!w) continue;
    b.setFromObject(w).getCenter(c); b.getSize(s); root.worldToLocal(c);
    out[id] = { r: s.y / 2, x: c.x, y: c.y, z: c.z, side: c.x > 0 ? 1 : -1 };
  }
  return out;
}
/** The light models' wheels are flat discs: the street cars' lathe-turned tyres and spoked rims instead */
let rimMat = null;
const rimGeo = new Map();
function realWheels(root) {
  rimMat ||= createCarWheelMaterial({ style: carStyleCode({ wheel: 2 }) });
  for (const [id, w] of Object.entries(wheelSizes(root))) {
    const spin = root.getObjectByName(`Wheel_${id}_Spin`), old = [];
    spin.traverse((o) => { if (o.isMesh) old.push(o); });
    for (const o of old) o.removeFromParent();
    if (!rimGeo.has(w.side)) rimGeo.set(w.side, buildSteerableWheelGeo(BODY_SPECS.sedan, w.side));
    const m = new THREE.Mesh(rimGeo.get(w.side), rimMat);
    m.name = 'eo-rim'; m.scale.setScalar(w.r / BODY_SPECS.sedan.wheelRadius); m.position.copy(spin.worldToLocal(root.localToWorld(new THREE.Vector3(w.x, w.y, w.z))));
    spin.add(m);
  }
}
/** gameplay.js's wheel entries for a car root: the steer node (Wheel_FL) and the spin node under it */
function wheelsOf(root) {
  const wheels = {};
  for (const [key, id] of [['wheel-front-left', 'FL'], ['wheel-front-right', 'FR'], ['wheel-back-left', 'RL'], ['wheel-back-right', 'RR']]) {
    const steer = root.getObjectByName('Wheel_' + id), spin = root.getObjectByName(`Wheel_${id}_Spin`);
    if (!steer || !spin) continue;
    spin.rotation.order = 'XYZ';
    steer.rotation.order = 'YXZ';
    wheels[key] = { rotation: { set x(v) { spin.rotation.x = v; }, get x() { return spin.rotation.x; }, set y(v) { steer.rotation.y = v; }, get y() { return steer.rotation.y; } } };
  }
  return wheels;
}

const cache = new Map();
/** { root, wheels } for gameplay.addCar's `load` */
export function loadEoCar(def) {
  if (!cache.has(def.id)) cache.set(def.id, build(def));
  return cache.get(def.id);
}

// ---- traffic (js/traffic.js): one built model per type, a clone for every car of it --------------------------------------
// A street car is baked down to a few draw calls (paint, glass, everything else in one vertex-coloured mesh, one per wheel;
// the player's version above keeps a mesh per material, about 40 draws): that is what pays for more of them on the road.
let bakedMat = null;
function bakedMaterial() {
  if (!bakedMat) {
    bakedMat = new THREE.MeshStandardNodeMaterial({ name: 'eo-baked', side: THREE.DoubleSide, vertexColors: true });
    bakedMat.roughnessNode = attribute('surf', 'vec2').x;
    bakedMat.metalnessNode = attribute('surf', 'vec2').y;
    bakedMat.emissiveNode = attribute('emit', 'vec3');
  }
  return bakedMat;
}
/** The meshes (of any plain material) in `list`, as one geometry in the frame of `frame`, the material's look in attributes */
function bakeGeometry(list, frame) {
  const inv = frame.matrixWorld.clone().invert(), geos = [], e = new THREE.Color();
  for (const o of list) {
    const m = o.material, k = /^Vehicle(Alloy|Chrome)/.test(m.name) && /_Spin$/.test(frame.name) ? 0.45 : 1, src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    if (!src.attributes.normal) src.computeVertexNormals();
    g.setAttribute('normal', src.attributes.normal.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    e.copy(m.emissive).multiplyScalar(m.emissiveIntensity);
    const n = g.attributes.position.count, color = new Float32Array(n * 3), surf = new Float32Array(n * 2), emit = new Float32Array(n * 3);
    const own = m.vertexColors ? src.attributes.color : null; // (the fitted cabin)
    for (let i = 0; i < n; i++) { if (own) { color.set([own.getX(i), own.getY(i), own.getZ(i)], i * 3); surf.set([0.88, 0], i * 2); emit.set([own.getX(i) * 0.1, own.getY(i) * 0.1, own.getZ(i) * 0.1], i * 3); continue; } color.set([m.color.r * k, m.color.g * k, m.color.b * k], i * 3); surf.set([m.roughness, m.metalness], i * 2); emit.set([e.r, e.g, e.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(surf, 2));
    g.setAttribute('emit', new THREE.BufferAttribute(emit, 3));
    geos.push(g);
  }
  return mergeVertices(mergeGeometries(geos));
}
function bakeForTraffic(root) {
  root.updateMatrixWorld(true);
  const mat = bakedMaterial(), add = (parent, g, name, shadow) => { const m = new THREE.Mesh(g, mat); m.name = name; m.castShadow = shadow; m.receiveShadow = true; parent.add(m); };
  // wheels: none here. js/traffic.js draws them with every other street car's, instanced, from these sizes
  root.userData.wheelSizes = wheelSizes(root);
  for (const id of ['FL', 'FR', 'RL', 'RR']) {
    const steer = root.getObjectByName('Wheel_' + id), spin = root.getObjectByName(`Wheel_${id}_Spin`);
    if (!steer || !spin) continue;
    const list = [], all = [];
    spin.traverse((o) => { if (o.isMesh) list.push(o); });
    steer.traverse((o) => { if (o.isMesh) all.push(o); });
    if (!list.length) continue;
    for (const o of all) o.removeFromParent();
  }
  const rest = [], glass = [];
  let glassMat = null;
  for (const o of [...root.children]) {
    if (!o.isMesh) continue;
    const m = o.material;
    if (m.map || /^Vehicle(Paint|Emergency|Livery|BoxPanel|BoxRoof)/.test(m.name)) continue; // (repainted or flashing: kept)
    if (m.transparent) {
      if (/^VehicleGlass/.test(m.name)) { glass.push(o); glassMat ||= m; } else o.removeFromParent(); // (the clear lamp covers)
      continue;
    }
    rest.push(o);
  }
  if (rest.length) { const g = bakeGeometry(rest, root); for (const o of rest) o.removeFromParent(); add(root, g, 'eo-rest', true); }
  if (glass.length > 1) {
    const g = mergeVertices(mergeGeometries(glass.map((o) => o.geometry)));
    for (const o of glass) o.removeFromParent();
    const m = new THREE.Mesh(g, glassMat); m.name = 'eo-glass'; m.renderOrder = 1; m.receiveShadow = true; root.add(m);
  }
}

const templates = new Map(), paints = new Map();
/** A car for the street traffic: { root, wheels } (its own paint if the type takes one, emergency lights always flashing) */
export async function spawnEoTraffic(id, k = 0) {
  const def = defOf(id);
  if (!def) return null;
  if (!templates.has(id)) templates.set(id, build(def, { always: true, traffic: true }).then((t) => { bakeForTraffic(t.root); return t; }));
  const tpl = await templates.get(id);
  const root = tpl.root.clone(true);
  if (tpl.root.userData.flash) { const f = tpl.root.userData.flash; const m = root.getObjectByName(f.redName); if (m) m.onBeforeRender = f.tick; }
  if (!def.livery && !def.police && !def.fit) {
    const paint = def.id === 'eo-exoticCoupe' ? 0xc41a1a : CIVILIAN_PAINT[(k * 7 + 3) % CIVILIAN_PAINT.length];
    root.traverse((o) => {
      if (!o.isMesh || o.material.name !== 'VehiclePaint') return;
      const key = o.material.uuid + paint;
      if (!paints.has(key)) { const m = o.material.clone(); m.color.setHex(paint); paints.set(key, m); }
      o.material = paints.get(key);
    });
  }
  return { root, wheels: wheelsOf(root), seat: tpl.root.userData.seat, wheelSizes: tpl.root.userData.wheelSizes };
}

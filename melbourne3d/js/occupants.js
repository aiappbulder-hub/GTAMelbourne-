// The people seen in mission cars (chase cars, tails, police cruisers on the move): heads, shoulders, arms and hands,
// low-poly, no skinning, merged into ONE mesh per car (one draw call, ~300 triangles a person) with vertex colours, so
// it costs next to nothing on a phone. A little of their own colour is emitted, or a dim cabin swallows them on Low.
// Parked empty cars get none.
import * as THREE from 'three/webgpu';
import { attribute, float, mix } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fitCabin, makeFigure, seatIn, shapeFromGlass } from './car-cabins.js';

const LOOKS = [ // driver, front passenger
  { skin: 0xe0a67e, hair: 0x2a180c, top: 0x3f86d0 },
  { skin: 0xa86c48, hair: 0x0e0b0a, top: 0xd0503c }
];
const SIDE = 0.37; // (metres either side of the middle)
const SELF_LIGHT = 0.16; // share of its own colour a figure emits: readable in shade, not a glow at night

let material = null;
const geometries = new Map();

function tinted(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
// a limb from a to b
function limb(a, b, r, hex) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r * 0.85, r, L, 5, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(...A.addScaledVector(d, L / 2).toArray());
  return tinted(g, hex);
}
// one person, the origin at the middle of the head, facing +z (wheel: with a steering wheel in hand; js/car-cabins.js has its own)
export function personGeometry(look, driver, wheel = true) { return person(look, driver, wheel); }
function person(look, driver, wheel = true, head = null) {
  const parts = [
    tinted(new THREE.SphereGeometry(0.12, 9, 7).scale(0.95, 1.08, 1), look.skin),
    tinted(new THREE.SphereGeometry(0.132, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.45).translate(0, 0.012, -0.01), look.hair),
    limb([0, -0.19, 0], [0, -0.09, 0], 0.05, look.skin), // neck
    tinted(new THREE.CapsuleGeometry(0.14, 0.14, 2, 8).rotateZ(Math.PI / 2).scale(1, 0.85, 0.8).translate(0, -0.27, -0.02), look.top), // shoulders
    tinted(new THREE.CylinderGeometry(0.17, 0.14, 0.34, 8).scale(1, 1, 0.72).translate(0, -0.45, -0.02), look.top)
  ];
  for (const s of [-1, 1]) {
    const hand = driver ? [s * 0.15, -0.27, 0.42] : [s * 0.1, -0.5, 0.28];
    const elbow = driver ? [s * 0.25, -0.41, 0.17] : [s * 0.24, -0.46, 0.06];
    parts.push(limb([s * 0.22, -0.25, 0], elbow, 0.058, look.top), limb(elbow, hand, 0.045, look.skin));
    parts.push(tinted(new THREE.SphereGeometry(0.048, 6, 4).translate(...hand), look.skin));
  }
  if (head) parts.splice(0, 2, head);
  if (driver && wheel) parts.push(tinted(new THREE.TorusGeometry(0.17, 0.022, 4, 12).rotateX(-0.35).translate(0, -0.3, 0.44), 0x30343a)); // the wheel
  return mergeGeometries(parts);
}

/** The people alone (driver first: right-hand drive, so -x; then the front passenger), head centres at the origin's height */
export function makeOccupants(n = 2) {
  if (!material) {
    material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 });
    material.emissiveNode = attribute('color', 'vec3').mul(SELF_LIGHT);
  }
  if (!geometries.has(n)) geometries.set(n, mergeGeometries(LOOKS.slice(0, n).map((look, i) => person(look, i === 0).translate(i ? SIDE : -SIDE, 0, 0))));
  const mesh = new THREE.Mesh(geometries.get(n), material);
  mesh.name = 'Occupants';
  return mesh;
}

/** The models have a steering wheel of their own in their trim, at the height of the driver's face: the trim without it (the fitted
 *  cabin's wheel is where the hands are) */
function withoutWheel(g, seat) {
  const p = g.attributes.position, ix = g.index;
  if (g.userData.noWheel || !ix) return g.userData.noWheel || g;
  const on = (i) => Math.abs(p.getX(i) - seat.x) < 0.2 && p.getY(i) > seat.y - 0.35 && p.getY(i) < seat.y + 0.26 && p.getZ(i) > seat.z + 0.1 && p.getZ(i) < seat.z + 0.75;
  const keep = [];
  for (let i = 0; i < ix.count; i += 3) { const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)]; if (!t.every(on)) keep.push(...t); }
  const n = new THREE.BufferGeometry();
  for (const k in g.attributes) n.setAttribute(k, g.attributes[k]);
  n.setIndex(keep);
  if (location.search.includes('carlook')) console.log('wheel triangles out:', (ix.count - keep.length) / 3, 'seat', JSON.stringify(seat));
  g.userData.noWheel = n; n.userData.noWheel = n;
  return n;
}

/** The Blender cars (models/custom/*.json) are bare shells: seen through their glass they were hollow. A cabin fitted to the glass
 *  (js/car-cabins.js) goes in, and their glass becomes a light tint. Returns the seat (the driver's head), or null for a car with no glass */
export function furnish(body, { glassName = /^glass$/i, cabin = true, opacity = 0.4, tint = 0x1a2632, floor = 0.34, trim = 0x77706a } = {}) {
  body.updateMatrixWorld(true);
  const inv = body.matrixWorld.clone().invert(), list = [], m = new THREE.Matrix4();
  let glass = null;
  body.traverse((o) => {
    if (!o.isMesh || !glassName.test(o.material?.name || '')) return;
    list.push(o.geometry.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
    if (!glass) { glass = o.material.clone(); glass.color.setHex(tint); glass.opacity = opacity; glass.transparent = true; glass.depthWrite = false; glass.roughness = 0.08; }
    o.material = glass; o.castShadow = false;
  });
  const shape = shapeFromGlass(list, { floor });
  if (!shape) return null;
  if (!cabin) return seatIn(shape);
  const { mesh, seat } = fitCabin(shape, trim);
  // privacy glass from behind the front seats, and a shell with an inside to it: one skin of panels let the street show through
  const split = seat.z - 0.32;
  let k = 0;
  body.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material?.name === 'Interior') { o.visible = false; return; } // (the model's own black blocks, in the way of the seats)
    if (o.material === glass) {
      const g = o.geometry, a = list[k++].attributes.position;
      if (!g.attributes.privacy) { const v = new Float32Array(a.count); for (let i = 0; i < a.count; i++) v[i] = a.getZ(i) < split ? 1 : 0; g.setAttribute('privacy', new THREE.BufferAttribute(v, 1)); }
    } else if (o.material?.name === 'Trim') o.geometry = withoutWheel(o.geometry, seat);
    else if (/^body$/i.test(o.material?.name || '') && o.material.side !== THREE.DoubleSide) { o.material = o.material.clone(); o.material.side = THREE.DoubleSide; }
  });
  glass.opacityNode = mix(float(opacity), float(0.8), attribute('privacy', 'float'));
  body.add(mesh);
  return seat;
}

// Sample Callum's existing skin once. Keep the cabin's single vertex-coloured
// draw and steering pose, including on Low. Coordinates are in the Ara bind pose.
let callumGeometry;
function driverGeometry(source) {
  if (callumGeometry) return callumGeometry;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const xyz = [], normals = [], colours = [], tint = new THREE.Color();
  source.traverse(o => {
    if (!o.isMesh || !['Skin', 'Eyes', 'Eyebrows', 'Hair'].includes(o.material.name)) return;
    const { position: pos, normal, uv } = o.geometry.attributes;
    const index = o.geometry.index, image = o.material.map?.image;
    if (!index || !uv || !normal) return;
    let rgba;
    if (image && ctx) {
      ctx.clearRect(0, 0, 128, 128);
      ctx.drawImage(image, 0, 0, 128, 128);
      rgba = ctx.getImageData(0, 0, 128, 128).data;
    }
    const dark = /Hair|Eyebrows/.test(o.material.name);
    const offset = i => 4 * (Math.max(0, Math.min(127, Math.floor(128 * uv.getX(i)))) +
      128 * Math.max(0, Math.min(127, Math.floor(128 * uv.getY(i)))));
    for (let j = 0; j < index.count; j += 3) {
      const a = index.getX(j), b = index.getX(j + 1), c = index.getX(j + 2);
      if (Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) < 1.445) continue;
      if (dark && rgba && rgba[offset(a)+3] + rgba[offset(b)+3] + rgba[offset(c)+3] < 120) continue;
      for (const i of [a,b,c]) {
        xyz.push(pos.getX(i), pos.getY(i) - 1.61, pos.getZ(i) - 0.05);
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        const k = offset(i);
        if (dark) tint.setHex(0x382923);
        else if (rgba) tint.setRGB(rgba[k]/255, rgba[k+1]/255, rgba[k+2]/255, THREE.SRGBColorSpace);
        else tint.copy(o.material.color);
        colours.push(tint.r, tint.g, tint.b);
      }
    }
  });
  if (!xyz.length) return null;
  const head = new THREE.BufferGeometry();
  for (const [key, data] of [['position', xyz], ['normal', normals], ['color', colours]])
    head.setAttribute(key, new THREE.Float32BufferAttribute(data, 3));
  callumGeometry = person({ skin: 0xc99072, top: 0x27395a, hair: 0x382923 }, true, false, head);
  return callumGeometry;
}

export function fitCallum(driver, source) {
  const g = driverGeometry(source);
  if (!g) return;
  driver.geometry = g;
  driver.material = makeOccupants(1).material;
  driver.name = 'CallumAtWheel';
}

/** One of the player's cars, furnished: a cabin if the model has none, glass to see through and a driver in root.userData.atWheel, shown
 *  while the car is driven (js/gameplay.js) */
export function furnishPlayerCar(root, model) {
  const u = model.userData;
  if (u.driver || u.ride) return; // (an open car or a bike: the player's own figure sits in it)
  const sky = /^SkylineCar_/.test(model.name);
  const seat = u.seat || (sky ? furnish(model, { glassName: /^Skyline_glass$/, cabin: false, opacity: 0.45, tint: 0x0b1116 }) : furnish(model));
  if (!seat || !(seat.y > 0.6)) return;
  const me = makeFigure(4);
  me.position.set(seat.x, seat.y, seat.z); me.visible = false;
  model.add(me); root.userData.atWheel = me;
}

/** Puts `n` people and a cabin into a car body. Returns the people: hide them when they get out */
export function addOccupants(body, n = 2) {
  const box = new THREE.Box3().setFromObject(body), seat = furnish(body), people = new THREE.Group();
  people.name = 'Occupants';
  for (let i = 0; i < n; i++) {
    const p = makeFigure(3 + i * 5, i === 0);
    if (seat) p.position.set(i ? -seat.x : seat.x, seat.y, seat.z); else p.position.set(i ? SIDE : -SIDE, box.max.y - 0.24, 0);
    people.add(p);
  }
  body.add(people);
  return people;
}

// Fit the existing animated rig using the exact head and steering-wheel datum of the fitted cabin.
const closedGrips = new WeakMap();
export function closedDriverPose(figure, dt) {
  if (!figure?.parent) return null;
  const seat = figure.position;
  if (!closedGrips.has(figure)) {
    closedGrips.set(figure, [0.15, -0.15].map(x => {
      const g = new THREE.Object3D();
      g.position.set(seat.x + x, seat.y - 0.27, seat.z + 0.42);
      figure.parent.add(g);
      return g;
    }));
  }
  return { parent: figure.parent, seat: { x: seat.x, y: seat.y - 0.66, z: seat.z }, headSeat: seat,
    grips: closedGrips.get(figure), inCar: true, plain: true, dt };
}

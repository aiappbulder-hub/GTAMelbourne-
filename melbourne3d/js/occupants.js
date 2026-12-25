// The people seen in mission cars (chase cars, tails, police cruisers on the move): heads, shoulders, arms and hands,
// low-poly, no skinning, merged into ONE mesh per car (one draw call, ~300 triangles a person) with vertex colours, so
// it costs next to nothing on a phone. A little of their own colour is emitted, or a dim cabin swallows them on Low.
// Parked empty cars get none.
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
function person(look, driver, wheel = true) {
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

/** Puts `n` people into a car body and clears its glass. Returns the mesh: hide it when they get out */
export function addOccupants(body, n = 2) {
  body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body), panes = new THREE.Box3();
  let glass = null;
  body.traverse((o) => {
    if (!o.isMesh || !/^glass$/i.test(o.material?.name || '')) return;
    panes.expandByObject(o);
    if (!glass) { glass = o.material.clone(); glass.color.setHex(0xa9c4d6); glass.opacity = 0.2; glass.transparent = true; glass.depthWrite = false; }
    o.material = glass;
  });
  const people = makeOccupants(n);
  // under the roof lining, and a little ahead of the middle of the glass (the front seats)
  people.position.set(0, box.max.y - 0.24, panes.isEmpty() ? -0.25 : (panes.min.z + panes.max.z) / 2 + 0.24);
  body.add(people);
  return people;
}

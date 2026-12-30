// The airport's own models, all built here from numbers (no files): a twin-engine airliner in made-up liveries, a
// high-wing four-seat light plane, and a plain parked car, baggage tug and cart. Noses point to +z, wheels on y = 0,
// sizes in metres. Each is one merged geometry with vertex colours, so any number of them is one draw.
import * as THREE from 'three/webgpu';
import { attribute, texture, uv, vec2, vec3, float, mix, step, smoothstep, positionGeometry, max, varying } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = new THREE.Color();
/** Give a geometry one vertex colour and a livery mask (1: painted in the airline's colour) */
export function tint(g, hex, liv = 0) {
  C.set(hex);
  const n = g.attributes.position.count, c = new Float32Array(n * 3), l = new Float32Array(n).fill(liv);
  for (let i = 0; i < n; i++) c.set([C.r, C.g, C.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('liv', new THREE.BufferAttribute(l, 1));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g.index ? g : g.setIndex([...Array(n).keys()]);
}
export const box = (w, h, d, x, y, z, hex, liv = 0) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, liv);
const noUv = (g) => { g.attributes.uv.array.fill(0); return g; };

/** A skin over rings of points: [z, halfWidth, halfHeight, centreY, squareness] along the body */
function loft(st, seg, hex, liv = 0) {
  const pos = [], idx = [];
  for (const [z, w, h, y, sq = 1] of st) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(Math.sign(c) * Math.pow(Math.abs(c), sq) * w, y + Math.sign(s) * Math.pow(Math.abs(s), sq) * h, z);
  }
  for (let k = 0; k + 1 < st.length; k++) for (let i = 0; i < seg; i++) {
    const a = k * seg + i, b = k * seg + ((i + 1) % seg), c = a + seg, d = b + seg;
    if (st[0][0] < st[st.length - 1][0]) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
  }
  for (const k of [0, st.length - 1]) { // the ends, closed
    const m = pos.length / 3; pos.push(0, st[k][3], st[k][0]);
    const front = (k === 0) === (st[0][0] > st[st.length - 1][0]);
    for (let i = 0; i < seg; i++) { const a = k * seg + i, b = k * seg + ((i + 1) % seg); front ? idx.push(m, a, b) : idx.push(m, b, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return tint(g, hex, liv);
}
/** A wing panel from a root to a tip section: each { x, y, z (leading edge), chord, t }; `up` for a fin (thick across x) */
function wing(a, b, hex, liv = 0, up = false) {
  const pos = [], idx = [];
  for (const s of [a, b]) for (const [f, t] of [[0, 0], [0.25, 0.5], [0.65, 0.4], [1, 0], [0.65, -0.3], [0.25, -0.4]]) {
    const z = s.z - s.chord * f, h = s.t * t;
    pos.push(s.x + (up ? h : 0), s.y + (up ? 0 : h), z);
  }
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; idx.push(i, j, j + 6, i, j + 6, i + 6); }
  for (let i = 1; i < 5; i++) idx.push(6, 6 + i, 7 + i, 0, i + 1, i);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // wound outward whichever way the panel runs
  g.computeBoundingBox(); const m = g.boundingBox.getCenter(new THREE.Vector3()), A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3();
  let out = 0;
  for (let i = 0; i < idx.length; i += 3) { A.fromArray(pos, idx[i] * 3); B.fromArray(pos, idx[i + 1] * 3); D.fromArray(pos, idx[i + 2] * 3); out += B.clone().sub(A).cross(D.clone().sub(A)).dot(A.sub(m)); }
  if (out < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals();
  return tint(g, hex, liv);
}
const both = (f) => [f(1), f(-1)];
const cyl = (r0, r1, len, axis, x, y, z, hex, liv = 0, seg = 10) => {
  const g = new THREE.CylinderGeometry(r0, r1, len, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  return noUv(tint(g.translate(x, y, z), hex, liv));
};

// ------------------------------------------------------------------------------------------------------- the airliner
export const JET = { half: 17, len: 19, door: [2.0, 3.9, 13.2] }; // half span, half length, the front left door
export const AIRLINES = [{ name: 'YARRA AIR', tint: 0x0f5fa8 }, { name: 'SOUTHERLY', tint: 0xd8451f }, { name: 'WATTLE JET', tint: 0xe0a312 }, { name: 'BAYSIDE', tint: 0x0d7f6d }];

export function jetGeometry() {
  const HULL = 0xf3f5f7, GREY = 0x9aa3ad, DARK = 0x16191d;
  const parts = [];
  const hull = loft([[19, 0.12, 0.12, 3.35], [18.5, 0.62, 0.6, 3.42], [17.4, 1.18, 1.15, 3.58], [15.8, 1.68, 1.68, 3.78], [13.8, 1.94, 1.95, 3.88], [11, 2, 2, 3.9], [-7, 2, 2, 3.9],
    [-10.5, 1.86, 1.8, 4.08], [-14, 1.3, 1.25, 4.55], [-17, 0.68, 0.7, 5.0], [-19, 0.2, 0.25, 5.3]], 18, HULL);
  { const p = hull.attributes.position, u = hull.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getZ(i) + 19) / 38, (p.getY(i) - 1.9) / 4); }
  parts.push(hull);
  parts.push(noUv(loft([[5.5, 1.2, 0.5, 2.15], [3.5, 2.1, 0.85, 2.25], [-3, 2.1, 0.85, 2.25], [-5.5, 1.2, 0.5, 2.3]], 10, 0xd9dde2))); // the wing's root fairing
  for (const g of both((s) => wing({ x: s * 1.6, y: 2.5, z: 4.6, chord: 7.4, t: 0.95 }, { x: s * 6.6, y: 3.0, z: 1.6, chord: 4.4, t: 0.55 }, GREY))) parts.push(g);
  for (const g of both((s) => wing({ x: s * 6.6, y: 3.0, z: 1.6, chord: 4.4, t: 0.55 }, { x: s * 16.4, y: 3.95, z: -4.1, chord: 1.8, t: 0.2 }, GREY))) parts.push(g);
  for (const g of both((s) => wing({ x: s * 16.4, y: 3.95, z: -4.1, chord: 1.8, t: 0.2 }, { x: s * 17, y: 6.1, z: -5.6, chord: 0.9, t: 0.12 }, HULL, 1, true))) parts.push(g);
  parts.push(wing({ x: 0, y: 5.2, z: -10.2, chord: 7.6, t: 0.6 }, { x: 0, y: 11.8, z: -16.6, chord: 3, t: 0.28 }, HULL, 1, true));
  for (const g of both((s) => wing({ x: s * 0.5, y: 5.1, z: -14, chord: 3.8, t: 0.4 }, { x: s * 6.2, y: 5.6, z: -17.3, chord: 1.6, t: 0.16 }, GREY))) parts.push(g);
  for (const s of [1, -1]) { // engines: a painted cowl, a dark mouth, a fan's hub, a hot end, the pylon
    parts.push(noUv(loft([[5.2, 0.98, 0.98, 1.78], [4.6, 1.16, 1.16, 1.78], [2.6, 1.14, 1.14, 1.78], [1.2, 0.86, 0.86, 1.8]], 14, HULL, 1)).translate(s * 5.7, 0, 0));
    parts.push(cyl(0.93, 0.93, 0.06, 'z', s * 5.7, 1.78, 5.2, DARK, 0, 14), cyl(0.05, 0.3, 0.4, 'z', s * 5.7, 1.78, 5.3, 0x8a9097));
    parts.push(cyl(0.6, 0.45, 1.4, 'z', s * 5.7, 1.8, 0.7, 0x5b5148), box(0.3, 0.9, 3.2, s * 5.7, 2.75, 2.2, GREY));
    parts.push(cyl(0.5, 0.5, 0.75, 'x', s * 3.1, 0.5, -1.6, DARK, 0, 12), box(0.22, 1.9, 0.3, s * 3.1, 1.4, -1.6, GREY));
  }
  parts.push(cyl(0.38, 0.38, 0.5, 'x', 0, 0.38, 13.4, DARK, 0, 12), box(0.18, 1.7, 0.2, 0, 1.2, 13.4, GREY));
  return mergeGeometries(parts.map((g) => { g.morphAttributes = {}; return g; }));
}

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** One material for every airliner: instance attributes `aTint` (the airline's colour) and `aLiv` (which name) */
export function jetMaterial(night) {
  // the cabin's side: windows, doors, the cockpit's glass (alpha: how much of the glass is lit at night)
  const skin = canvas(1024, 128, (c, w, h) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
    const X = (z) => ((z + 19) / 38) * w, Y = (y) => h - ((y - 1.9) / 4) * h;
    c.fillStyle = '#26323e';
    for (let z = -10; z < 12.2; z += 0.62) { c.beginPath(); c.roundRect(X(z), Y(4.72), 7, 13, 3); c.fill(); }
    c.strokeStyle = '#8b939b'; c.lineWidth = 1.5;
    for (const z of [13.2, -11.6]) c.strokeRect(X(z) - 12, Y(5.0), 24, 58);
    c.fillStyle = '#10161c';
    c.beginPath(); c.moveTo(X(15.6), Y(4.95)); c.lineTo(X(17.2), Y(4.62)); c.lineTo(X(17.75), Y(4.12)); c.lineTo(X(15.6), Y(4.2)); c.fill();
  });
  const names = canvas(512, 64 * AIRLINES.length, (c, w) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, 999); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    AIRLINES.forEach((a, i) => { c.font = 'italic 800 52px Barlow, Arial, sans-serif'; c.fillText(a.name, w / 2, 64 * i + 34, w - 20); });
  });
  names.flipY = false;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.38, metalness: 0.08 });
  const p = positionGeometry, livery = varying(attribute('aTint', 'vec3')), row = varying(attribute('aLiv', 'float'));
  const isHull = step(0.0005, uv().x.add(uv().y));
  const map = texture(skin, uv()).rgb;
  // the belly's sweep of colour, rising to the tail
  const sweep = step(p.y, max(float(2.75), p.z.add(5).mul(-0.42).add(2.75))).mul(isHull);
  const nu = vec2(p.z.sub(3.2).div(7.4), float(0.5).sub(p.y.sub(5.18).div(0.95)));
  const inName = step(0, nu.x).mul(step(nu.x, 1)).mul(step(0, nu.y)).mul(step(nu.y, 1)).mul(isHull);
  const flip = mix(nu.x, float(1).sub(nu.x), step(0, p.x)); // (read from either side)
  const ink = texture(names, vec2(flip, nu.y.add(row).div(AIRLINES.length))).r.mul(inName);
  const base = attribute('color', 'vec3').mul(mix(vec3(1), map, isHull));
  m.colorNode = mix(mix(base, livery, max(attribute('liv', 'float'), sweep)), livery, ink);
  const glass = smoothstep(0.35, 0.2, map.g).mul(isHull).mul(step(4.2, p.y));
  m.emissiveNode = vec3(1, 0.82, 0.5).mul(glass).mul(night).mul(0.9);
  return m;
}

// ---------------------------------------------------------------------------------------------------- the light plane
export function lightPlaneGeometry(paint = 0xc8202c) {
  const W = 0xf4f4f0, DARK = 0x15171a, GLASS = 0x16232e, STEEL = 0x8c949b, g = [];
  g.push(loft([[2.75, 0.3, 0.3, 1.12, 0.8], [2.62, 0.46, 0.42, 1.14, 0.75], [1.5, 0.53, 0.48, 1.2, 0.7], [0.9, 0.56, 0.52, 1.2, 0.65], [-0.9, 0.56, 0.52, 1.22, 0.65], [-2, 0.42, 0.42, 1.36, 0.75], [-4.9, 0.09, 0.17, 1.62, 0.9]], 16, W)); // body
  g.push(loft([[1.45, 0.45, 0.06, 1.62, 0.6], [0.85, 0.5, 0.33, 1.82, 0.55], [0.5, 0.52, 0.42, 1.9, 0.5], [-1.0, 0.5, 0.42, 1.88, 0.5], [-2.0, 0.3, 0.15, 1.72, 0.7]], 14, GLASS)); // cabin glass
  for (const s of [1, -1]) {
    for (const z of [0.55, -0.35, -1.05]) g.push(box(0.05, 0.72, 0.09, s * 0.52, 1.95, z, W)); // window posts
    g.push(wing({ x: 0, y: 2.36, z: 0.95, chord: 1.62, t: 0.3 }, { x: s * 3, y: 2.42, z: 0.95, chord: 1.62, t: 0.28 }, W));
    g.push(wing({ x: s * 3, y: 2.42, z: 0.95, chord: 1.62, t: 0.28 }, { x: s * 5.1, y: 2.5, z: 0.85, chord: 1.2, t: 0.18 }, W));
    g.push(wing({ x: s * 5.1, y: 2.5, z: 0.85, chord: 1.2, t: 0.18 }, { x: s * 5.5, y: 2.6, z: 0.75, chord: 0.95, t: 0.1 }, paint));
    { const a = new THREE.Vector3(s * 0.52, 0.95, 0.35), b = new THREE.Vector3(s * 2.7, 2.36, 0.45), d = b.clone().sub(a), st = new THREE.CylinderGeometry(0.035, 0.035, d.length(), 6); // strut
      st.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, 0.4); g.push(noUv(tint(st, W))); }
    g.push(wing({ x: s * 0.05, y: 1.66, z: -4.05, chord: 0.95, t: 0.1 }, { x: s * 1.7, y: 1.68, z: -4.25, chord: 0.62, t: 0.06 }, W));
    g.push(box(0.03, 0.1, 5, s * 0.555, 1.26, 0.3, paint)); // cheat line
    { const leg = box(0.09, 0.85, 0.14, 0, 0, 0, W); leg.rotateZ(s * 0.95).translate(s * 0.82, 0.55, -0.35); g.push(leg); }
    g.push(cyl(0.24, 0.24, 0.16, 'x', s * 1.17, 0.24, -0.35, DARK, 0, 14), noUv(loft([[0.12, 0.1, 0.09, 0.4], [-0.35, 0.13, 0.15, 0.42], [-0.85, 0.04, 0.05, 0.4]], 8, paint)).translate(s * 1.17, 0, 0));
    g.push(cyl(0.035, 0.035, 0.3, 'z', s * 0.25, 0.68, 2.0, 0x4c4a48, 0, 6));
  }
  g.push(wing({ x: 0, y: 1.6, z: -3.5, chord: 1.45, t: 0.12 }, { x: 0, y: 3.0, z: -4.4, chord: 0.7, t: 0.07 }, paint, 0, true));
  g.push(cyl(0.2, 0.2, 0.13, 'x', 0, 0.2, 1.95, DARK, 0, 14), box(0.07, 0.5, 0.09, 0, 0.55, 1.98, STEEL));
  g.push(box(0.5, 0.16, 0.05, 0, 1.2, 2.71, DARK)); // cooling intake
  return mergeGeometries(g);
}
// The fictional, unarmed Riverfire show jet. One vertex-coloured mesh, no external assets.
export function riverfireJetGeometry() {
  const g = [], hull = 0x8d989d, dark = 0x26363f, trim = 0xd7e0e2, canopy = 0x163b50;
  g.push(loft([[6.4,0.04,0.08,1.5],[5.4,0.32,0.3,1.55],[3.6,0.65,0.6,1.62],[1.8,0.92,0.75,1.63],[-1.0,1.0,0.72,1.58],[-3.5,0.88,0.64,1.5],[-5.4,0.6,0.52,1.45]], 14, hull));
  g.push(loft([[3.7,0.2,0.06,2.03],[2.9,0.53,0.40,2.08],[1.7,0.59,0.48,2.12],[0.6,0.48,0.26,2.06],[-0.15,0.18,0.06,1.97]], 12, canopy));
  for (const sign of [-1,1]) {
    g.push(wing({x:sign*0.66,y:1.5,z:2.7,chord:6.1,t:0.37},{x:sign*4.25,y:1.55,z:-1.7,chord:1.55,t:0.12},hull));
    g.push(wing({x:sign*0.5,y:1.55,z:-3.6,chord:2.0,t:0.2},{x:sign*2.2,y:1.63,z:-4.6,chord:0.75,t:0.1},trim));
    g.push(wing({x:sign*0.56,y:1.8,z:-2.9,chord:2.65,t:0.18},{x:sign*1.35,y:3.6,z:-4.35,chord:0.9,t:0.11}, 0x546871,0,true));
    g.push(cyl(0.39,0.43,0.55,'z',sign*0.47,1.45,-5.2,dark),box(0.17,0.73,0.14,sign*0.9,0.55,-1.1,trim),cyl(0.27,0.27,0.16,'x',sign*0.94,0.29,-1.1,dark));
    g.push(box(0.09,0.055,0.68,sign*4.12,1.59,-2.13,sign>0?0x44d08a:0xe24136));
  }
  g.push(box(0.12,0.9,0.13,0,0.64,3.1,trim),cyl(0.21,0.21,0.14,'x',0,0.23,3.1,dark));
  return mergeGeometries(g);
}
export function propGeometry() {
  const g = [noUv(loft([[0.34, 0.02, 0.02, 0], [0.18, 0.12, 0.12, 0], [0, 0.17, 0.17, 0]], 10, 0xc8202c))];
  for (const s of [1, -1]) { const b = box(0.13, 0.82, 0.03, 0, 0, 0, 0x1d1f22); b.rotateY(0.35).translate(0, 0.45, 0.08); if (s < 0) b.rotateZ(Math.PI); g.push(b, box(0.13, 0.1, 0.032, 0, s * 0.84, 0.08, 0xf2c230)); }
  return mergeGeometries(g);
}
/** Vertex colours and nothing else: everything on the ground here shares it */
export const plainMaterial = () => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });

// --------------------------------------------------------------------------------------------------- on the ground
/** A plain parked car: `liv` marks the panels painted by the instance's colour (`aTint`) */
export function carGeometry(taxi = false) {
  const g = [], D = 0x14181c;
  g.push(noUv(loft([[2.2, 0.72, 0.18, 0.56, 0.5], [2.1, 0.84, 0.26, 0.56, 0.45], [0.95, 0.89, 0.34, 0.62, 0.4], [-1.4, 0.89, 0.36, 0.64, 0.4], [-2.1, 0.82, 0.3, 0.66, 0.45], [-2.2, 0.7, 0.2, 0.66, 0.5]], 10, 0xffffff, 1)));
  g.push(noUv(loft([[0.95, 0.7, 0.03, 0.95, 0.5], [0.15, 0.66, 0.24, 1.15, 0.45], [-1.0, 0.65, 0.25, 1.16, 0.45], [-1.85, 0.68, 0.04, 0.96, 0.5]], 10, D)));
  g.push(box(1.1, 0.05, 1.15, 0, 1.4, -0.42, 0xffffff, 1));
  for (const x of [0.82, -0.82]) for (const z of [1.32, -1.32]) g.push(cyl(0.32, 0.32, 0.2, 'x', x, 0.32, z, 0x111214, 0, 9), box(0.21, 0.24, 0.24, x, 0.32, z, 0x9aa1a8));
  for (const x of [0.6, -0.6]) g.push(box(0.34, 0.12, 0.06, x, 0.66, 2.17, 0xf4f2e4), box(0.34, 0.12, 0.06, x, 0.74, -2.17, 0xb01a1a));
  if (taxi) g.push(box(0.62, 0.2, 0.22, 0, 1.52, -0.4, 0xfff1a8));
  return mergeGeometries(g);
}
export function tugGeometry() {
  return mergeGeometries([box(1.5, 0.6, 2.6, 0, 0.65, 0, 0xf0b21c), box(1.4, 0.1, 1.2, 0, 1.95, -0.5, 0xf0b21c), box(0.08, 1, 0.08, 0.62, 1.45, 0.05, 0x333333), box(0.08, 1, 0.08, -0.62, 1.45, 0.05, 0x333333),
    box(0.08, 1, 0.08, 0.62, 1.45, -1.05, 0x333333), box(0.08, 1, 0.08, -0.62, 1.45, -1.05, 0x333333), box(0.5, 0.5, 0.5, 0, 1.2, -0.6, 0x222222),
    ...[0.7, -0.7].flatMap((x) => [0.85, -0.85].map((z) => cyl(0.32, 0.32, 0.22, 'x', x, 0.32, z, 0x111214)))]);
}
export function cartGeometry() {
  const bags = [[-0.4, 0.95, 0.7, 0x2f3a55], [0.35, 0.95, 0.75, 0x7d2430], [-0.35, 0.95, -0.2, 0x1f1f22], [0.4, 0.95, -0.15, 0x3d6b57], [0, 0.95, -0.95, 0x9c6b32], [0.05, 1.35, 0.3, 0x494d54]];
  return mergeGeometries([box(1.5, 0.14, 2.8, 0, 0.6, 0, 0x5b6670), box(1.5, 0.08, 2.8, 0, 2.0, 0, 0xd7dbe0), ...[0.7, -0.7].flatMap((x) => [1.3, -1.3].map((z) => box(0.06, 1.4, 0.06, x, 1.3, z, 0x5b6670))),
    ...bags.map(([x, y, z, c]) => box(0.62, 0.42, 0.75, x, y - 0.05, z, c)), box(0.08, 0.08, 0.9, 0, 0.5, 1.8, 0x333333),
    ...[0.6, -0.6].flatMap((x) => [0.95, -0.95].map((z) => cyl(0.24, 0.24, 0.16, 'x', x, 0.24, z, 0x111214, 0, 8)))]);
}
/** The material for those with a painted part: `aTint` per instance */
export function paintedMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.1 });
  m.colorNode = mix(attribute('color', 'vec3'), varying(attribute('aTint', 'vec3')), attribute('liv', 'float'));
  return m;
}
/** An InstancedMesh of `n` with the per-instance attributes above */
export function herd(geo, mat, n, tints, liveries = null) {
  const g = geo.clone(), t = new Float32Array(n * 3), l = new Float32Array(n);
  for (let i = 0; i < n; i++) { C.set(tints[i % tints.length]); t.set([C.r, C.g, C.b], i * 3); l[i] = liveries ? liveries[i % liveries.length] : 0; }
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(t, 3));
  if (liveries) g.setAttribute('aLiv', new THREE.InstancedBufferAttribute(l, 1));
  const m = new THREE.InstancedMesh(g, mat, n);
  m.frustumCulled = false;
  return m;
}

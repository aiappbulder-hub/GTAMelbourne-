// See-through cars: what is behind the glass of the lofted cars (js/cars.js, js/rcc-cars.js) near the camera.
//
// The car body's material cuts its windows out (carState.x + 2, see createLoftedCarMaterial), and one mesh per body shape fills the
// hole: floor, door cards, dash, wheel, seats, headliner and pillar trims, with the tinted panes last in the same mesh. That mesh is
// drawn after the opaque world and its triangles go in order (cabin, then panes over it), so nothing needs sorting per pane and the
// only blended pixels are the windows themselves. Everything is instanced: one draw call per body shape in sight, one for all the
// drivers and one for all the passengers. Past CABIN_REACH a car goes back to its opaque dark glass; the tint thickens to that on
// the way, so the change can't be seen.
//
//   const cabins = createCarCabins({ parent, max });
//   cabins.begin(camX, camY, camZ); cabins.add(kind, id, matrix, { x, y, z }, people) -> true if this car's windows are to be cut; cabins.end();
//   cabins.sit(id, matrix, seat): a driver alone (a car with a cabin of its own: js/eo-cars.js)
//   makeCabin(kind, { driver }): the same for one car that is not an instance (the player's taxi, the police cruiser)
import * as THREE from 'three/webgpu';
import { attribute, float, mix, pow, clamp, dot, vec3, color, smoothstep, normalView, positionViewDirection, positionView } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY_SPECS, carLayout } from './cars.js';
import { rccCabin } from './rcc-cars.js';
import { personGeometry } from './occupants.js';

export const CABIN_REACH = 40; // m from the camera
const SEAT_X = 0.37;
const TRIM = { sedan: 0x4b4d52, suv: 0x6b5a48, minivan: 0x5d6066, pickup: 0x45474c, van: 0x3c3f45, taxi: 0x34373d, rccsedan: 0x6e6559, rccpickup: 0x4a4540, rccvan: 0x40434a };

/** The glasshouse of a body kind: { cowl, roofFront, roofRear, deck, at(z), floor, back, rear (a back seat), pillars, glassEnd } */
function shapeOf(kind) {
  const spec = BODY_SPECS[kind], floor = spec.sill[1][1] + 0.1;
  if (spec.rcc) { const c = rccCabin(spec.rcc); return { floor, ...c }; }
  const c = spec.cabin, at = carLayout(spec).cabin, back = spec.cargo ? c.roofRear + 0.03 : c.deck;
  return { cowl: c.cowl, roofFront: c.roofFront, roofRear: c.roofRear, deck: c.deck, at, floor, back, rear: !spec.cargo && c.roofFront - c.roofRear > 0.95, bulkhead: !!spec.cargo, pillars: c.pillars.filter((z) => z > back + 0.1), glassEnd: Math.max(back, c.glassEnd ?? c.deck) };
}
const seatCache = new Map();
/** Where the driver's head is in a body kind (the passenger's: x mirrored) */
export function seatOf(kind) {
  if (!seatCache.has(kind)) seatCache.set(kind, seatIn(shapeOf(kind)));
  return seatCache.get(kind);
}
export function seatIn(s) {
  const z = Math.min(s.roofFront - 0.2, s.cowl - 0.9), c = s.at(z);
  return { x: -Math.min(SEAT_X, c.railX - 0.2), y: Math.min(c.railY + c.h - 0.17, s.floor + 1.04), z };
}

/** The glasshouse of a car model, measured from its glass (geometries already in the car's space); null if there is none to speak of */
export function shapeFromGlass(geometries, { floor = 0.34, inset = 0.03 } = {}) {
  const pts = [], v = new THREE.Vector3();
  for (const g of geometries) { const a = g.attributes.position, ix = g.index; for (let i = 0, n = ix ? ix.count : a.count; i < n; i++) pts.push(v.fromBufferAttribute(a, ix ? ix.getX(i) : i).toArray()); }
  if (pts.length < 12) return null;
  const span = (list, k) => list.reduce((r, p) => [Math.min(r[0], p[k]), Math.max(r[1], p[k])], [Infinity, -Infinity]);
  const [, top] = span(pts, 1), side = pts.filter((p) => Math.abs(p[0]) > 0.5), low = span(side.length ? side : pts, 1)[0];
  const high = pts.filter((p) => p[1] > top - 0.07), [roofRear, roofFront] = span(high, 2), [deck, cowl] = span(pts, 2);
  const railX = high.reduce((r, p) => Math.max(r, Math.abs(p[0])), 0) - inset, beltX = pts.reduce((r, p) => Math.max(r, Math.abs(p[0])), 0) - inset;
  if (!(cowl - roofFront > 0.05) || top - low < 0.15) return null;
  const at = (z) => {
    const t = z > roofFront ? (cowl - z) / (cowl - roofFront) : z < roofRear ? (z - deck) / Math.max(0.01, roofRear - deck) : 1, k = Math.max(0, Math.min(1, t));
    return { z, beltX, beltY: low, railX: beltX + (Math.min(railX, beltX) - beltX) * k, railY: low + (top - 0.075 - low) * k, h: 0.004 + 0.03 * k, bulge: 0 };
  };
  return { fitted: true, cowl, roofFront, roofRear, deck, at, floor: Math.max(floor, low - 0.62), back: deck, rear: roofFront - roofRear > 0.7, bulkhead: false, pillars: [], glassEnd: deck };
}
/** A cabin (no panes: the model has its own glass) and its driver's seat for a car model, fitted to its glass */
export function fitCabin(shape, trim = 0x4b4d52) {
  const g = buildCabin(shape, seatIn(shape), trim, false);
  const mesh = new THREE.Mesh(g, solidMaterial()); mesh.name = 'FittedCabin';
  return { mesh, seat: seatIn(shape) };
}

const tmp = new THREE.Color();
function dress(g, hex, glass) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  tmp.setHex(hex);
  for (let i = 0; i < n; i++) tmp.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('pane', new THREE.BufferAttribute(new Float32Array(n).fill(glass), 1));
  return g;
}
/** rows of points as a smooth sheet */
function sheet(rows, hex, glass = 0) {
  const pos = rows.flat(2), idx = [], w = rows[0].length;
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < w; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return dress(g, hex, glass);
}

const geoCache = new Map();
export function cabinGeometry(kind) {
  if (!geoCache.has(kind)) geoCache.set(kind, buildCabin(shapeOf(kind), seatOf(kind), TRIM[kind] ?? 0x4b4d52, true));
  return geoCache.get(kind);
}
function buildCabin(S, seat, trim, glazed) {
  const dark = 0x1b1d21, mid = 0x2b2e33, sx = -seat.x, parts = [], panes = [];
  const shade = (k) => tmp.setHex(trim).multiplyScalar(k).getHex(), inlay = S.fitted ? shade(0.72) : mid, card = S.fitted ? shade(0.5) : mid; // (seat fronts, door cards)
  const lerp = (a, b, t) => a + (b - a) * t;
  const box = (w, h, d, x, y, z, hex, rx = 0) => parts.push(dress(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex, 0));
  const belt = S.at(seat.z), wide = belt.beltX - 0.05, f = S.floor, dashZ = Math.min(S.cowl - 0.12, seat.z + 0.74);
  const top = (c, x, drop) => c.railY + c.h * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / Math.max(c.railX, 1e-3), 4)), 0.25) - drop;
  // the tub: floor, door cards, dash and the shelf or bulkhead behind
  parts.push(sheet([[[-wide, f, S.cowl], [wide, f, S.cowl]], [[-wide, f, S.back], [wide, f, S.back]]], dark));
  const zs = [S.cowl - 0.04, seat.z + 0.2, seat.z - 0.5, S.back].filter((z, i, a) => z >= S.back && a.indexOf(z) === i);
  for (const s of [-1, 1]) {
    parts.push(sheet(zs.map((z) => { const c = S.at(z); return [[s * (c.beltX - 0.05), f, z], [s * (c.beltX - 0.07), c.beltY - 0.2, z], [s * (c.beltX - 0.03), c.beltY - 0.012, z]]; }), card));
    box(0.06, 0.05, 0.5, s * (wide - 0.06), belt.beltY - 0.24, seat.z + 0.15, trim); // arm rest
  }
  const cowl = S.at(S.cowl - 0.05), dashY = Math.min(cowl.beltY, S.at(dashZ).beltY) - 0.03;
  parts.push(sheet([[S.cowl - 0.03, dashY + 0.01], [dashZ, dashY + 0.02], [dashZ - 0.1, dashY - 0.05], [dashZ - 0.04, dashY - 0.3], [dashZ + 0.06, f]].map(([z, y]) => [[-wide, y, z], [wide, y, z]]), dark));
  box(0.34, 0.09, 0.14, seat.x, dashY + 0.04, dashZ - 0.06, dark); // instruments
  box(0.24, 0.02, 0.01, seat.x, dashY + 0.045, dashZ - 0.135, 0x9fd0e8);
  box(0.24, 0.13, 0.02, 0, dashY - 0.02, dashZ - 0.1, 0x33526a, -0.2); // the centre screen
  box(0.2, 0.22, 0.75, 0, f + 0.16, seat.z + 0.22, mid); // console
  box(0.035, 0.12, 0.035, 0, f + 0.32, seat.z + 0.36, trim);
  const wheel = new THREE.TorusGeometry(0.175, 0.017, 5, 16);
  parts.push(dress(mergeGeometries([wheel.toNonIndexed(), new THREE.BoxGeometry(0.33, 0.035, 0.02).toNonIndexed(), new THREE.BoxGeometry(0.09, 0.1, 0.03).toNonIndexed()]).rotateX(-0.38).translate(seat.x, seat.y - 0.3, seat.z + 0.45), 0x141518, 0));
  // seats
  const chair = (x, z, w, y) => {
    box(w, 0.14, 0.48, x, y, z + 0.12, trim, -0.08);
    box(w, 0.56, 0.12, x, y + 0.32, z - 0.17, trim, -0.16);
    box(w * 0.62, 0.5, 0.02, x, y + 0.33, z - 0.105, inlay, -0.16);
  };
  const cushion = seat.y - 0.74;
  for (const s of [-1, 1]) { chair(s * sx, seat.z, 0.48, cushion); box(0.25, 0.17, 0.08, s * sx, seat.y - 0.02, seat.z - 0.235, trim, -0.1); }
  if (S.rear) {
    const z = Math.max(S.roofRear - 0.02, seat.z - 0.92), low = Math.min(cushion, S.at(z - 0.2).beltY - 0.5);
    box(wide * 1.7, 0.15, 0.48, 0, low, z + 0.12, trim); box(wide * 1.7, 0.56, 0.13, 0, low + 0.32, z - 0.17, trim, -0.2);
    for (const s of [-1, 1]) box(0.24, 0.14, 0.07, s * SEAT_X, low + 0.68, z - 0.26, trim, -0.1);
    const y = Math.min(low + 0.56, S.at(S.back + 0.02).beltY - 0.03);
    parts.push(sheet([[[-wide, y, z - 0.24], [wide, y, z - 0.24]], [[-wide, y, S.back + 0.02], [wide, y, S.back + 0.02]]], dark)); // parcel shelf, boot floor
  } else {
    const c = S.at(Math.max(S.back, S.roofRear)), y = S.bulkhead ? c.railY + c.h : c.beltY - 0.03;
    parts.push(sheet([[[-wide, f, S.back + 0.02], [wide, f, S.back + 0.02]], [[-wide, y, S.back + 0.02], [wide, y, S.back + 0.02]]], mid));
  }
  // the headliner and the pillars' trims: the insides of the body panels, which are not drawn from behind
  const hl = S.fitted ? 0x4c4a47 : 0xa7a49c, roof = [0, 0.33, 0.66, 1].map((t) => lerp(S.roofFront + 0.02, Math.max(S.roofRear, S.back) - 0.02, t));
  parts.push(sheet(roof.map((z) => { const c = S.at(z), x = c.railX - 0.02; return [[-x, c.railY - 0.045, z], [-x, c.railY, z], [-x * 0.75, top(c, x * 0.75, 0.03), z], [0, top(c, 0, 0.03), z], [x * 0.75, top(c, x * 0.75, 0.03), z], [x, c.railY, z], [x, c.railY - 0.045, z]]; }), hl));
  const post = (z0, z1, dir) => { // along a raked screen's edge: a strip down the side and one across the screen
    for (const s of [-1, 1]) {
      const row = [0.02, 0.5, 1].map((t) => { const z = lerp(z0, z1, t), c = S.at(z), k = Math.min(1, 0.05 / Math.max(0.05, c.railY - c.beltY)); return [[s * (lerp(c.railX, c.beltX, k) - 0.02), c.railY - 0.05, z + dir * 0.0], [s * (c.railX - 0.018), c.railY, z], [s * (c.railX - 0.065), top(c, c.railX - 0.065, 0.02), z]]; });
      parts.push(sheet(row, 0x2a2c30));
    }
  };
  post(S.cowl, S.roofFront, 1);
  if (!S.bulkhead) post(S.back, Math.max(S.back + 0.05, S.roofRear), -1);
  const side = (z, k, off) => { const c = S.at(z); return [lerp(c.beltX, c.railX, k) + (c.bulge || 0) * 4 * k * (1 - k) - off, lerp(c.beltY, c.railY, k), z]; };
  const strip = (z0, z1, hex) => { for (const s of [-1, 1]) parts.push(sheet([z0, z1].map((z) => [0, 0.5, 1].map((k) => { const p = side(z, k, 0.018); p[0] *= s; return p; })), hex)); };
  for (const z of S.pillars) strip(z - 0.034, z + 0.034, 0x2a2c30);
  if (!S.bulkhead && S.glassEnd > S.back + 0.08) strip(S.back, S.glassEnd - 0.02, 0x2a2c30); // a wide C pillar
  box(0.2, 0.055, 0.02, 0, S.at(S.roofFront).railY - 0.01, S.roofFront + 0.12, dark); // mirror
  // the panes, a hair inside the body's own glass surface (1: windscreen and front doors, 2: darker privacy glass behind)
  const n = 7, from = S.cowl - 0.02, split = S.pillars.length ? S.pillars[0] : S.back;
  for (const s of [-1, 1]) for (const [a, b, tint] of [[from, split, 1], [split, S.back, 2]]) {
    if (a - b < 0.1) continue;
    panes.push(sheet(Array.from({ length: 5 }, (_, i) => [0, 0.34, 0.67, 1].map((k) => { const p = side(lerp(a, b, i / 4), k, 0.007); p[0] *= s; return p; })), 0xffffff, tint));
  }
  const screen = (z0, z1, tint) => panes.push(sheet(Array.from({ length: 5 }, (_, i) => { const z = lerp(z0, z1, i / 4), c = S.at(z); return Array.from({ length: n }, (_, j) => { const x = lerp(-1, 1, j / (n - 1)) * c.railX * 0.985; return [x, top(c, x, 0.008), z]; }); }), 0xffffff, tint));
  screen(S.cowl, S.roofFront - 0.02, 1);
  if (!S.bulkhead) screen(S.roofRear + 0.02, S.back, 2);
  const g = mergeVertices(mergeGeometries(glazed ? [...parts, ...panes] : parts));
  g.computeBoundingSphere();
  return g;
}

let solidMat = null;
function solidMaterial() {
  if (solidMat) return solidMat;
  solidMat = new THREE.MeshStandardNodeMaterial({ name: 'FittedCabin', side: THREE.DoubleSide, vertexColors: true, roughness: 0.88 });
  solidMat.emissiveNode = attribute('color', 'vec3').mul(0.2);
  return solidMat;
}
let cabinMat = null, bodyMat = null;
function cabinMaterial() {
  if (cabinMat) return cabinMat;
  const m = cabinMat = new THREE.MeshStandardNodeMaterial({ name: 'CarCabin', side: THREE.DoubleSide, transparent: true });
  m.forceSinglePass = true; m.depthWrite = true;
  const pane = attribute('pane', 'float'), glass = clamp(pane, 0, 1), base = attribute('color', 'vec3');
  const ndv = clamp(dot(normalView, positionViewDirection).abs(), 0, 1), rim = pow(float(1).sub(ndv), 3.2);
  const far = smoothstep(CABIN_REACH * 0.62, CABIN_REACH - 2, positionView.length());
  const tint = mix(float(0.26), float(0.4), clamp(pane.sub(1), 0, 1)).add(rim.mul(0.45));
  m.colorNode = mix(base, mix(color(0x0a1016), color(0x1a2632), rim.mul(0.55)), glass);
  m.opacityNode = mix(float(1), mix(tint, float(1), far), glass);
  m.roughnessNode = mix(float(0.88), float(0.08), glass);
  m.metalnessNode = mix(float(0), float(0.16), glass);
  m.emissiveNode = base.mul(float(1).sub(glass)).mul(0.2); // (a shaded cabin is all but black on Low, which has no bounce light)
  m.envMapIntensity = 1.35;
  return m;
}

// ---- the people: one low-poly figure, its shirt and skin coloured per car
const SHIRTS = [0x3f86d0, 0xd0503c, 0xe8e6df, 0x26282c, 0x4d7f56, 0xd9b13b, 0x7a4a86, 0x8d949c, 0xf07f2e, 0x24406e, 0xc9d4dc, 0xa33b55].map((h) => new THREE.Color(h));
const SKINS = [0xe0a67e, 0xa86c48, 0xf0c3a0, 0x7a4a30, 0xd09468, 0xc68a5e].map((h) => new THREE.Color(h));
const HAIRS = [0x2a180c, 0x0e0b0a, 0x6b4423, 0xb88d4f, 0x8a8782].map((h) => new THREE.Color(h));
function figureGeometry(driver) {
  const g = mergeVertices(personGeometry({ skin: 0xff0000, hair: 0x00ff00, top: 0x0000ff }, driver, false));
  return g;
}
function figureMaterial() {
  if (bodyMat) return bodyMat;
  const m = bodyMat = new THREE.MeshStandardNodeMaterial({ name: 'CarPeople', roughness: 0.78 });
  const k = attribute('color', 'vec3');
  const c = attribute('skinTone', 'vec3').mul(k.x).add(attribute('hairTone', 'vec3').mul(k.y)).add(attribute('shirtTone', 'vec3').mul(k.z));
  m.colorNode = c;
  m.emissiveNode = c.mul(0.16);
  return m;
}
const TONES = [['skinTone', SKINS, 5], ['hairTone', HAIRS, 11], ['shirtTone', SHIRTS, 7]];
const seeded = (id, k) => (Math.imul(id + 17, 2654435761 + k * 40503) >>> 8) & 0xffff;
const NAVY = new THREE.Color(0x1c2c4c);
/** The looks of person `id` (below nought: a police officer's shirt) */
function tone(g, slot, id) { for (const [name, list, k] of TONES) list[seeded(id, k) % list.length].toArray(g.attributes[name].array, slot * 3); if (id < 0) NAVY.toArray(g.attributes.shirtTone.array, slot * 3); }
function figures(driver, n, instanced) {
  const src = figureGeometry(driver), g = new THREE.BufferGeometry();
  g.setIndex(src.index);
  for (const k of ['position', 'normal', 'color']) g.setAttribute(k, src.attributes[k]);
  const m = instanced ? n : src.attributes.position.count, Attr = instanced ? THREE.InstancedBufferAttribute : THREE.BufferAttribute;
  for (const [name] of TONES) g.setAttribute(name, new Attr(new Float32Array(m * 3), 3));
  if (!instanced) return new THREE.Mesh(g, figureMaterial());
  const mesh = new THREE.InstancedMesh(g, figureMaterial(), n);
  mesh.frustumCulled = false; mesh.count = 0;
  return mesh;
}
/** One person, not instanced (their looks from `id`), the origin at the middle of the head */
const figureCache = new Map();
export function makeFigure(id = 0, driver = true) {
  const key = `${id}${driver}`, had = figureCache.get(key);
  if (had) return Object.assign(new THREE.Mesh(had, figureMaterial()), { name: driver ? 'CabinDriver' : 'CabinPassenger' });
  const m = figures(driver, 1, false), n = m.geometry.attributes.position.count;
  for (let i = 0; i < n; i++) tone(m.geometry, i, id);
  figureCache.set(key, m.geometry);
  m.name = driver ? 'CabinDriver' : 'CabinPassenger';
  return m;
}

/** The cabin and panes of one car: a mesh to hang on a body whose windows are cut. people: ids of [driver, passenger], null for none */
export function makeCabin(kind, people = []) {
  const cabin = new THREE.Mesh(cabinGeometry(kind), cabinMaterial());
  cabin.name = 'CarCabin'; cabin.renderOrder = 3;
  const s = seatOf(kind);
  cabin.people = people.map((id, i) => { if (id === null || id === undefined) return null; const p = makeFigure(id, i === 0); p.position.set(i ? -s.x : s.x, s.y, s.z); cabin.add(p); return p; });
  return cabin;
}

export function createCarCabins({ parent, kinds, max = 10 }) {
  const lots = new Map(), M = new THREE.Matrix4(), seatM = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const drivers = figures(true, max * 2, true), mates = figures(false, max, true);
  drivers.name = 'TrafficDrivers'; mates.name = 'TrafficPassengers';
  for (const m of [drivers, mates]) { m.setMatrixAt(0, zero); m.count = 1; parent.add(m); }
  for (const kind of kinds) {
    const mesh = new THREE.InstancedMesh(cabinGeometry(kind), cabinMaterial(), max);
    mesh.name = 'CarCabins ' + kind; mesh.frustumCulled = false;
    mesh.setMatrixAt(0, zero); mesh.count = 1; // (drawn, at no size, for the first frames: the shader compiles while the game loads)
    parent.add(mesh);
    lots.set(kind, { mesh, list: [] });
  }
  let cx = 0, cy = 0, cz = 0, reach = CABIN_REACH, asked = [], given = 0, nDrive = 0, nMate = 0, frames = 0, sat = 0;
  const flag = (a, n) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; };
  const place = (mesh, slot, matrix, x, y, z, id) => { mesh.setMatrixAt(slot, M.multiplyMatrices(matrix, seatM.makeTranslation(x, y, z))); tone(mesh.geometry, slot, id); };
  const rz = new THREE.Matrix4(), rx = new THREE.Matrix4();
  const slump = (mesh, slot, matrix, x, y, z, id, lean) => { seatM.makeTranslation(x, y, z).multiply(rz.makeRotationZ(lean)).multiply(rx.makeRotationX(0.55)); mesh.setMatrixAt(slot, M.multiplyMatrices(matrix, seatM)); tone(mesh.geometry, slot, id); };
  const api = {
    /** cars with a cabin in the last frame, for checks */
    stats: { cabins: 0, people: 0, draws: 0 },
    begin(x, y, z) { cx = x; cy = y; cz = z; asked.length = 0; given = nDrive = nMate = sat = 0; for (const l of lots.values()) l.list.length = 0; },
    distance: (p) => Math.hypot(p.x - cx, p.y - cy, p.z - cz),
    /** people: 0 nobody (parked), 1 a driver, 2 a passenger too. True: cut this car's windows (it has a cabin this frame) */
    add(kind, id, matrix, p, people = 1, slumped = false, mateDown = false) {
      const lot = lots.get(kind), d = api.distance(p);
      if (!lot || d > CABIN_REACH) return false;
      asked.push(d);
      if (d > reach || given >= max) return false;
      given++;
      lot.list.push({ d, m: matrix.clone() });
      const s = seatOf(kind);
      // (shot: slumped forward over the wheel, or against the door)
      if (people > 0) { if (slumped) slump(drivers, nDrive++, matrix, s.x, s.y - 0.24, s.z + 0.2, id, 0.35); else place(drivers, nDrive++, matrix, s.x, s.y, s.z, id); }
      if (people > 1 && mateDown) { slump(mates, nMate++, matrix, -s.x * 1.12, s.y - 0.16, s.z + 0.04, id < 0 ? id - 501 : id + 501, -0.4); return true; }
      if (people > 1) place(mates, nMate++, matrix, -s.x, s.y - 0.02, s.z, id < 0 ? id - 501 : id + 501);
      return true;
    },
    /** a driver in a car that has its own cabin; seat: { x, y, z } the middle of the head in the car's space */
    sit(id, matrix, p, seat) {
      if (sat >= max || api.distance(p) > CABIN_REACH) return false;
      sat++; place(drivers, nDrive++, matrix, seat.x, seat.y, seat.z, id);
      return true;
    },
    end() {
      frames++;
      // more cars than cabins: the reach shrinks to the nearest `max` (the next frame), and grows back when there is room
      if (asked.length > max) { asked.sort((a, b) => a - b); reach = asked[max - 1] + 0.01; } else reach = Math.min(CABIN_REACH, reach + 0.5);
      let draws = 0;
      for (const { mesh, list } of lots.values()) {
        const n = list.length;
        if (!n && frames < 3) continue;
        mesh.visible = n > 0; mesh.count = n;
        if (!n) continue;
        list.sort((a, b) => b.d - a.d); // (far ones first: a nearer car's panes go over them)
        for (let i = 0; i < n; i++) mesh.setMatrixAt(i, list[i].m);
        mesh.renderOrder = 3 - list[n - 1].d / 100;
        flag(mesh.instanceMatrix, n); draws++;
      }
      for (const [mesh, n] of [[drivers, nDrive], [mates, nMate]]) {
        if (!n && frames < 3) continue;
        mesh.visible = n > 0; mesh.count = n;
        if (!n) continue;
        flag(mesh.instanceMatrix, n);
        for (const [name] of TONES) flag(mesh.geometry.attributes[name], n);
        draws++;
      }
      api.stats.cabins = given; api.stats.people = nDrive + nMate; api.stats.draws = draws;
    }
  };
  return api;
}

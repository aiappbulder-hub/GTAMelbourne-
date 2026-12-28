// Our own model of a Melbourne E-class tram, built from public facts only (no other game's or person's model): 33.45 m
// long, 2.65 m wide, 3.65 m to the roof gear, three sections with two bellows joints, four covered bogies, five double
// doors a side, low floor. White over green, a dark glazing band, raked round cabs at both ends. No operator logos.
// js/trams.js instances the pieces and bends the tram through them.
//
// Frames: +z forward, y up from the rail. An END section's origin is its joint (body from z 0.3 to the nose at 11.375);
// the MIDDLE section's origin is its centre (body -5.1..5.1, joints at z = ±5.35). The rear end is the front one turned
// round, with red lamps.
import * as THREE from 'three/webgpu';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const TRAM = {
  length: 33.45, width: 2.65,
  joint: 5.35, // middle's centre to each joint
  end: 11.375, // joint to nose
  midBogie: 3.7, // the middle section's two bogies, either side of its centre
  endBogie: 7.4 // an end section's bogie, from its joint
};

const C = Object.fromEntries(Object.entries({
  white: 0xe9ece8, green: 0x6db52d, black: 0x121417, glass: 0x1b2b33, roof: 0x9ea4a6, dark: 0x2a2d30, bellows: 0x55595c,
  box: 0xc3c8c9, floor: 0x45484c, seat: 0x2e5a78, pole: 0xe8c21c, lamp: 0xfff3d0, tail: 0xff2a1a, metal: 0x3a3d40
}).map(([k, v]) => [k, new THREE.Color(v)]));

// The body's half cross-section, skirt to roof centre, and each band's colour ('glass' goes to the glazing)
const PROFILE = [[1.2, 0.2], [1.325, 0.36], [1.325, 0.98], [1.325, 1.07], [1.325, 2.46], [1.315, 2.57], [1.3, 2.9], [1.23, 3.05], [1.08, 3.14], [0.8, 3.19], [0, 3.21]];
const BANDS = ['dark', 'green', 'white', 'glass', 'black', 'white', 'white', 'white', 'roof', 'roof'];
const NOSE_BANDS = ['dark', 'green', 'green', 'glass', 'glass', 'white', 'white', 'white', 'roof', 'roof'];
// How far forward the cab's face stands at each height of the profile (raked windscreen), and its plan taper
const TIP = [11.05, 11.2, 11.255, 11.245, 10.56, 10.47, 10.2, 10.05, 9.93, 9.85, 9.8];
const NOSE_Z = 9.5, BULGE = 0.12;
const NOSE_U = [0, 0.3, 0.52, 0.7, 0.83, 0.92, 1], NOSE_W = [1, 0.995, 0.975, 0.935, 0.875, 0.8, 0.7];
const tipAt = (y) => {
  let i = 0;
  while (i < PROFILE.length - 2 && PROFILE[i + 1][1] < y) i++;
  const t = Math.max(0, Math.min(1, (y - PROFILE[i][1]) / (PROFILE[i + 1][1] - PROFILE[i][1])));
  return TIP[i] + (TIP[i + 1] - TIP[i]) * t;
};
/** A point just proud of the cab's face */
const face = (x, y, out = 0.015) => [x, y, tipAt(y) + BULGE * Math.max(0, 1 - Math.abs(x) / (1.325 * NOSE_W[NOSE_W.length - 1])) + out];

function mesher() {
  const pos = [], col = [], glow = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  function tri(p, q, r, color, g, from) {
    a.fromArray(p); b.fromArray(q); c.fromArray(r);
    n.subVectors(b, a).cross(m.subVectors(c, a));
    if (n.lengthSq() < 1e-10) return;
    // (wound to face away from `from`)
    if (from && n.dot(m.set((p[0] + q[0] + r[0]) / 3 - from[0], (p[1] + q[1] + r[1]) / 3 - from[1], (p[2] + q[2] + r[2]) / 3 - from[2])) < 0) [q, r] = [r, q];
    for (const v of [p, q, r]) { pos.push(...v); col.push(color.r, color.g, color.b); glow.push(g); }
  }
  const quad = (p, q, r, s, color, from, g = 0) => { tri(p, q, r, color, g, from); tri(p, r, s, color, g, from); };
  function box(x, y, z, w, h, d, color) {
    const P = (i, j, k) => [x + (i * w) / 2, y + (j * h) / 2, z + (k * d) / 2], o = [x, y, z];
    for (const s of [-1, 1]) {
      quad(P(s, -1, -1), P(s, 1, -1), P(s, 1, 1), P(s, -1, 1), color, o);
      quad(P(-1, s, -1), P(1, s, -1), P(1, s, 1), P(-1, s, 1), color, o);
      quad(P(-1, -1, s), P(1, -1, s), P(1, 1, s), P(-1, 1, s), color, o);
    }
  }
  /** A square bar from p to q */
  function bar(p, q, t, color) {
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const u = new THREE.Vector3(0, 1, 0).cross(d);
    if (u.lengthSq() < 1e-8) u.set(1, 0, 0);
    u.setLength(t / 2);
    const v = d.clone().cross(u).setLength(t / 2);
    const ring = (o) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [o[0] + u.x * i + v.x * j, o[1] + u.y * i + v.y * j, o[2] + u.z * i + v.z * j]);
    const A = ring(p), B = ring(q), mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    for (let i = 0; i < 4; i++) quad(A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i], color, mid);
  }
  function wheel(x, y, z, r, w, segs) {
    const P = (i, s) => [x + (s * w) / 2, y + r * Math.sin((i / segs) * Math.PI * 2), z + r * Math.cos((i / segs) * Math.PI * 2)];
    for (let i = 0; i < segs; i++) {
      quad(P(i, -1), P(i + 1, -1), P(i + 1, 1), P(i, 1), C.metal, [x, y, z]);
      for (const s of [-1, 1]) tri([x + (s * w) / 2, y, z], P(i, s), P(i + 1, s), C.dark, 0, [x, y, z]);
    }
  }
  function build() {
    if (!pos.length) return null;
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
    g = toCreasedNormals(g, Math.PI / 5); // (smooth round the cab and the roof's shoulder, sharp at the boxes)
    g.computeBoundingSphere();
    return g;
  }
  return { tri, quad, box, bar, wheel, build };
}

/** The straight sides, roof and belly from z0 to z1. With no separate glazing (lo) the windows are painted on. */
function shell(body, glazing, z0, z1) {
  const from = [0, 1.6, (z0 + z1) / 2];
  for (let i = 0; i < BANDS.length; i++) {
    const [x0, y0] = PROFILE[i], [x1, y1] = PROFILE[i + 1], glass = BANDS[i] === 'glass';
    for (const s of [-1, 1]) (glass && glazing ? glazing : body).quad([s * x0, y0, z0], [s * x0, y0, z1], [s * x1, y1, z1], [s * x1, y1, z0], C[BANDS[i]], from);
  }
  body.quad([-1.2, 0.2, z0], [-1.2, 0.2, z1], [1.2, 0.2, z1], [1.2, 0.2, z0], C.dark, from);
}

/** Window pillars and the doors (double doors: green frame, two dark leaves), on both sides */
function sides(body, z0, z1, doors, pillarStep) {
  for (const s of [-1, 1]) {
    const flat = (za, zb, ya, yb, x, color) => body.quad([s * x, ya, za], [s * x, ya, zb], [s * x, yb, zb], [s * x, yb, za], color, [0, (ya + yb) / 2, (za + zb) / 2]);
    for (let z = z0 + 0.05; z < z1; z += pillarStep) if (!doors.some((d) => Math.abs(d - z) < 0.85)) flat(z - 0.05, z + 0.05, 1.07, 2.46, 1.334, C.black);
    for (const d of doors) {
      flat(d - 0.76, d + 0.76, 0.28, 2.57, 1.34, C.green);
      for (const k of [-1, 1]) flat(d + (k < 0 ? -0.64 : 0.025), d + (k < 0 ? -0.025 : 0.64), 0.42, 2.44, 1.348, C.glass);
    }
  }
}

/** The bellows over a joint at z, from a section whose body ends at `edge`: ribbed, and past the joint so bends don't open */
function bellows(body, edge, joint, k, ribs) {
  const past = joint + Math.sign(joint - edge) * 0.24;
  const ring = (i) => {
    const t = i / ribs, z = edge + (past - edge) * t, f = k * (i % 2 ? 0.94 : 0.985);
    const half = PROFILE.map(([x, y]) => [x * f, 1.7 + (y - 1.7) * f, z]);
    return [...half, ...half.slice(0, -1).reverse().map(([x, y, zz]) => [-x, y, zz])];
  };
  for (let i = 0; i < ribs; i++) {
    const A = ring(i), B = ring(i + 1), from = [0, 1.7, (A[0][2] + B[0][2]) / 2];
    for (let j = 0; j + 1 < A.length; j++) body.quad(A[j], A[j + 1], B[j + 1], B[j], i % 2 ? C.dark : C.bellows, from);
  }
}

/** A covered bogie: the wheels and the fairing over them */
function bogie(body, z, lo) {
  for (const s of [-1, 1]) {
    body.box(s * 1.3, 0.4, z, 0.1, 0.52, 2.7, C.dark);
    for (const k of [-0.9, 0.9]) body.wheel(s * 0.72, 0.31, z + k, 0.31, 0.12, lo ? 8 : 14);
  }
}

/** The raked, round cab from NOSE_Z to the tip */
function cab(body, glazing, rear) {
  const ring = (k, s) => PROFILE.map(([x, y], i) => [s * x * NOSE_W[k], y, NOSE_Z + NOSE_U[k] * (TIP[i] - NOSE_Z)]);
  const from = [0, 1.7, 9];
  const out = (i) => (NOSE_BANDS[i] === 'glass' && glazing ? glazing : body);
  for (const s of [-1, 1]) {
    for (let k = 0; k + 1 < NOSE_U.length; k++) {
      const A = ring(k, s), B = ring(k + 1, s);
      for (let i = 0; i < NOSE_BANDS.length; i++) out(i).quad(A[i], B[i], B[i + 1], A[i + 1], C[NOSE_BANDS[i]], from);
      body.quad(A[0], B[0], [0, 0.2, B[0][2]], [0, 0.2, A[0][2]], C.dark, from);
    }
    // the face: from each corner to a slightly bulged centre line
    const L = ring(NOSE_U.length - 1, s), M = PROFILE.map(([, y], i) => [0, y, TIP[i] + BULGE]);
    for (let i = 0; i < NOSE_BANDS.length; i++) out(i).quad(L[i], M[i], M[i + 1], L[i + 1], C[NOSE_BANDS[i]], from);
  }
  // LED headlights (tail lamps on the rear cab), a lower grille and bumper, the windscreen's wiper, mirrors on stalks
  const patch = (x0, x1, y0, y1, color, g = 0, lift = 0.02) => body.quad(face(x0, y0, lift), face(x1, y0, lift), face(x1, y1, lift), face(x0, y1, lift), color, [0, y0, 8], g);
  for (const s of [-1, 1]) {
    patch(s * 0.42, s * 0.84, 0.7, 0.93, C.black);
    patch(s * 0.47, s * 0.8, 0.82, 0.9, rear ? C.tail : C.lamp, rear ? 0.9 : 1.6, 0.03);
    patch(s * 0.62, s * 0.8, 0.73, 0.78, rear ? C.tail : C.lamp, rear ? 0.9 : 1.6, 0.03);
    patch(0, s * 0.86, 0.36, 0.5, C.black);
    body.bar([s * 1.2, 2.35, 9.9], [s * 1.46, 2.25, 10.05], 0.05, C.black);
    body.box(s * 1.5, 2.12, 10.06, 0.1, 0.34, 0.16, C.black);
  }
  body.bar(face(0.05, 1.12, 0.035), face(0.5, 1.75, 0.035), 0.03, C.black);
  patch(-0.86, 0, 2.555, 2.9, C.black); patch(0, 0.86, 2.555, 2.9, C.black); // (the sign's box)
}

/** Seats in facing pairs, and the yellow poles by the doors */
function interior(body, z0, z1, doors) {
  const from = [0, 3, (z0 + z1) / 2];
  body.quad([-1.29, 0.42, z0], [-1.29, 0.42, z1], [1.29, 0.42, z1], [1.29, 0.42, z0], C.floor, [0, -3, from[2]]);
  let k = 0;
  for (let z = z0 + 0.45; z < z1 - 0.2; z += 0.82, k++) {
    if (doors.some((d) => Math.abs(d - z) < 1)) continue;
    for (const s of [-1, 1]) {
      body.box(s * 0.82, 0.86, z, 0.86, 0.12, 0.44, C.seat);
      body.box(s * 0.82, 1.2, z + (k % 2 ? 0.2 : -0.2), 0.86, 0.6, 0.08, C.seat);
    }
  }
  for (const d of doors) for (const s of [-1, 1]) for (const o of [-0.8, 0.8]) body.bar([s * 0.95, 0.42, d + o], [s * 0.95, 3.1, d + o], 0.045, C.pole);
}

const END_DOORS = [2.3, 5.1], MID_DOORS = [0]; // five a side over the three sections

function endSection(lo, rear) {
  const body = mesher(), glazing = lo ? null : mesher();
  shell(body, glazing, 0.3, NOSE_Z);
  cab(body, glazing, rear);
  sides(body, 0.35, NOSE_Z + 0.1, END_DOORS, lo ? 2.8 : 1.4);
  bellows(body, 0.3, 0, 0.99, lo ? 1 : 6);
  bogie(body, TRAM.endBogie, lo);
  body.box(0, 3.35, 2.9, 1.85, 0.32, 2.7, C.box);
  body.box(0, 3.41, 6.9, 1.7, 0.44, 2.4, C.box);
  body.box(0, 3.29, 9.0, 1.3, 0.2, 0.8, C.roof);
  if (!lo) {
    interior(body, 0.35, 8.9, END_DOORS);
    body.box(0, 0.9, 9.35, 2.5, 0.96, 0.08, C.dark); // the driver's partition, desk and seat
    body.box(0, 0.94, 10.6, 1.5, 0.14, 0.4, C.black);
    body.box(0, 1.35, 9.75, 0.5, 0.75, 0.12, C.black);
    for (const z of [1.9, 4.4]) body.box(0, 3.54, z, 1.2, 0.07, 0.5, C.metal);
  }
  return { body: body.build(), glazing: glazing?.build() || null };
}

function midSection(lo) {
  const body = mesher(), glazing = lo ? null : mesher(), e = 5.1;
  shell(body, glazing, -e, e);
  sides(body, -e, e, MID_DOORS, lo ? 2.8 : 1.45);
  for (const s of [-1, 1]) bellows(body, s * e, s * TRAM.joint, 0.975, lo ? 1 : 6);
  for (const s of [-1, 1]) bogie(body, s * TRAM.midBogie, lo);
  body.box(0, 3.39, -2.7, 1.9, 0.4, 2.5, C.box);
  body.box(0, 3.33, 3.2, 1.7, 0.28, 1.9, C.box);
  // the pantograph, up to the contact wire (js/tram-wires.js, 5.6 m)
  body.box(0, 3.3, 0.6, 1.1, 0.18, 1.3, C.metal);
  for (const s of lo ? [0] : [-0.28, 0.28]) body.bar([s, 3.4, 1.1], [0, 4.55, -0.2], 0.06, C.metal);
  body.bar([0, 4.55, -0.2], [0, 5.53, 0.75], 0.055, C.metal);
  body.box(0, 5.56, 0.75, 1.5, 0.05, 0.1, C.dark);
  if (!lo) {
    body.box(0, 5.54, 0.95, 1.2, 0.04, 0.08, C.dark);
    interior(body, -e + 0.05, e - 0.05, MID_DOORS);
  }
  return { body: body.build(), glazing: glazing?.build() || null };
}

/** The destination signs' quad on a cab, in the end section's frame (uv 0..1 across the sign) */
export function signGeometry() {
  const pos = [], uv = [];
  const xs = [-0.82, 0, 0.82];
  for (let i = 0; i < 2; i++) {
    const p = face(xs[i], 2.59, 0.04), q = face(xs[i + 1], 2.59, 0.04), r = face(xs[i + 1], 2.87, 0.04), s = face(xs[i], 2.87, 0.04);
    pos.push(...p, ...q, ...r, ...p, ...r, ...s);
    uv.push(i / 2, 0, (i + 1) / 2, 0, (i + 1) / 2, 1, i / 2, 0, (i + 1) / 2, 1, i / 2, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** The three sections' geometry: { front, mid, rear }, each { body, glazing }. lo: the far and Low-quality tram (no
 *  inside, the windows painted on, so one draw call a section) */
export function buildTramGeometry(lo) {
  return { front: endSection(lo, false), mid: midSection(lo), rear: endSection(lo, true) };
}

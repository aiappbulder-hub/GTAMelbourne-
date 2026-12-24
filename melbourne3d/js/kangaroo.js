// js/kangaroo.js: the escaped, furious male red kangaroo (about 1.9 m tall) for the zoo mission. Model + animation only;
// js/kangaroo-rampage.js drives it round the streets.
//
// Model: the body is not a pile of primitives. It is a signed-distance "clay" (smooth unions of tapered capsules) meshed
// once with surface nets into continuous surfaces (body+neck+head+haunches+tail; each lower leg+long foot; each arm; the
// jaw), painted with vertex colours and skinned to a small skeleton by distance to the clay's pieces. Ears, claws, eyes,
// the torn zoo collar and ear tag are added on top. ~12k triangles, one skinned draw + 4 eye meshes.
//
// Animation: every state is a function giving a flat "pose" (angles in the side plane, foot targets for two-bone leg IK);
// changes of state cross-fade the pose, and a slew limit keeps any joint from popping.
//
// Frame: +z forward, +y up, group.position = the ground under the kangaroo, heading 0 = +z. A positive rotation.x
// tips a bone's nose down / leans it forward.
//
//   const roo = createKangaroo({ scene });
//   roo.setState('box', { onStrike });  roo.hop(8);  roo.update(dt);
// The caller moves roo.pos (by speed * dt while hopping); the planted feet assume it does (hop(speed, { move: true })
// makes the kangaroo move itself along its heading instead). roo.gait says where it is in the hop.
import * as THREE from 'three/webgpu';

const D = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const step = (a, b, x) => smooth((x - a) / (b - a));
const wave = (t, hz, ph = 0) => Math.sin((t * hz + ph) * Math.PI * 2);

// ---------------------------------------------------------------------------------------------------------------------
// Skeleton (bind positions, world metres; every bone's bind rotation is identity, so animation angles read directly)
const HIP_X = 0.16, KNEE_X = 0.23, ANKLE_X = 0.2, FOOT_LEN = 0.5;
const BONES = [
  ['root', null, [0, 0, 0]],
  ['pelvis', 'root', [0, 0.82, -0.14]],
  ['spine1', 'pelvis', [0, 0.97, -0.07]],
  ['spine2', 'spine1', [0, 1.19, 0.02]],
  ['neck', 'spine2', [0, 1.42, 0.09]],
  ['head', 'neck', [0, 1.64, 0.17]],
  ['jaw', 'head', [0, 1.63, 0.23]],
  ['tail1', 'pelvis', [0, 0.74, -0.28]],
  ['tail2', 'tail1', [0, 0.43, -0.53]],
  ['tail3', 'tail2', [0, 0.17, -0.8]],
  ['tail4', 'tail3', [0, 0.085, -1.12]]
];
for (const [s, n] of [[1, 'L'], [-1, 'R']]) {
  BONES.push(
    ['ear' + n, 'head', [s * 0.07, 1.74, 0.14]],
    ['thigh' + n, 'pelvis', [s * HIP_X, 0.8, -0.12]],
    ['shin' + n, 'thigh' + n, [s * KNEE_X, 0.56, 0.2]],
    ['foot' + n, 'shin' + n, [s * ANKLE_X, 0.085, -0.14]],
    ['toe' + n, 'foot' + n, [s * ANKLE_X, 0.035, -0.14 + FOOT_LEN]],
    ['arm' + n, 'spine2', [s * 0.21, 1.31, 0.08]],
    ['fore' + n, 'arm' + n, [s * 0.32, 1.06, 0.08]],
    ['paw' + n, 'fore' + n, [s * 0.27, 0.95, 0.34]]
  );
}
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const BP = Object.fromEntries(BONES.map((b) => [b[0], b[2]]));

// ---------------------------------------------------------------------------------------------------------------------
// The head is drawn a little over life size, about its joint, so the face reads from a distance
const HEAD = 1.1;
const headUp = ([x, y, z]) => [x * HEAD, 1.64 + (y - 1.64) * HEAD, 0.17 + (z - 0.17) * HEAD];
// The clay. A piece: [bone, a, b, ra, rb, k (blend radius), sx (width factor)]
function pieces() {
  const body = [], legs = [[], []], arms = [[], []], jaw = [];
  const P = (list, bone, a, b, ra, rb, k = 0.06, sx = 1, o = {}) => list.push({ bone: BI[bone], name: bone, a, b, ra, rb, k, sx, ...o });
  // trunk: heavy hips, a tucked waist, a deep chest and square shoulders
  P(body, 'pelvis', [0, 0.82, -0.2], [0, 0.89, -0.07], 0.205, 0.2, 0.08, 0.9);
  P(body, 'spine1', [0, 0.95, -0.05], [0, 1.1, 0.0], 0.175, 0.17, 0.1, 0.88);
  P(body, 'spine2', [0, 1.18, 0.03], [0, 1.27, 0.06], 0.205, 0.19, 0.08, 1.0); // ribcage
  for (const s of [1, -1]) {
    const n = s > 0 ? 'L' : 'R';
    P(body, 'spine2', [s * 0.085, 1.25, 0.15], [s * 0.12, 1.3, 0.11], 0.092, 0.095, 0.035); // pecs
    P(body, 'spine2', [s * 0.1, 1.38, 0.04], [s * 0.21, 1.31, 0.07], 0.11, 0.095, 0.06); // shoulder
    P(body, 'arm' + n, [s * 0.21, 1.31, 0.08], [s * 0.26, 1.2, 0.08], 0.088, 0.07, 0.03); // deltoid
    // the haunch: one huge drumstick from hip to knee
    P(body, 'thigh' + n, [s * 0.14, 0.84, -0.14], [s * 0.2, 0.66, 0.07], 0.2, 0.135, 0.055, 0.75);
    P(body, 'thigh' + n, [s * 0.2, 0.66, 0.07], [s * 0.23, 0.565, 0.19], 0.125, 0.068, 0.04, 0.85);
    P(body, 'ear' + n, [s * 0.065, 1.72, 0.14], [s * 0.078, 1.77, 0.135], 0.036, 0.028, 0.02);
    P(body, 'head', [s * 0.052, 1.716, 0.235], [s * 0.07, 1.7, 0.29], 0.026, 0.017, 0.012); // brow ridge
    P(body, 'head', [s * 0.045, 1.645, 0.2], [s * 0.035, 1.64, 0.28], 0.056, 0.04, 0.02); // cheek and jaw muscle
  }
  // neck: thick, rising out of the shoulders
  P(body, 'neck', [0, 1.35, 0.06], [0, 1.52, 0.12], 0.135, 0.088, 0.07, 0.92);
  P(body, 'neck', [0, 1.5, 0.115], [0, 1.65, 0.16], 0.088, 0.078, 0.04, 0.92);
  // head: rounded skull and a long deer-like muzzle
  P(body, 'head', [0, 1.675, 0.165], [0, 1.678, 0.22], 0.094, 0.088, 0.035, 0.92);
  P(body, 'head', [0, 1.668, 0.24], [0, 1.632, 0.39], 0.066, 0.042, 0.03, 0.84);
  P(body, 'head', [0, 1.634, 0.385], [0, 1.622, 0.43], 0.045, 0.037, 0.018, 0.95);
  // jaw
  P(jaw, 'jaw', [0, 1.612, 0.235], [0, 1.592, 0.39], 0.038, 0.024, 0.02, 0.95);
  P(jaw, 'head', [0, 1.63, 0.2], [0, 1.61, 0.24], 0.052, 0.04, 0.02);
  // tail: as thick as a thigh at the root, long, tapering, lying on the ground
  P(body, 'pelvis', [0, 0.83, -0.2], [0, 0.74, -0.3], 0.19, 0.15, 0.07, 0.85);
  P(body, 'tail1', [0, 0.74, -0.29], [0, 0.43, -0.53], 0.162, 0.125, 0.06, 0.92);
  P(body, 'tail2', [0, 0.43, -0.53], [0, 0.17, -0.8], 0.125, 0.096, 0.03);
  P(body, 'tail3', [0, 0.17, -0.8], [0, 0.095, -1.12], 0.096, 0.068, 0.02);
  P(body, 'tail4', [0, 0.09, -1.12], [0, 0.058, -1.45], 0.068, 0.032, 0.02);
  [1, -1].forEach((s, i) => {
    const n = s > 0 ? 'L' : 'R', L = legs[i], A = arms[i];
    // lower leg: lean shin with a calf, the hock, then the very long narrow foot with its big middle toe
    P(L, 'thigh' + n, [s * 0.215, 0.62, 0.11], [s * 0.23, 0.55, 0.185], 0.085, 0.07, 0.03);
    P(L, 'shin' + n, [s * 0.23, 0.545, 0.18], [s * 0.215, 0.34, 0.03], 0.079, 0.054, 0.03, 0.85);
    P(L, 'shin' + n, [s * 0.215, 0.34, 0.03], [s * 0.2, 0.11, -0.14], 0.054, 0.041, 0.02, 0.85);
    P(L, 'foot' + n, [s * 0.2, 0.09, -0.145], [s * 0.2, 0.055, 0.07], 0.047, 0.047, 0.025, 1.05);
    P(L, 'foot' + n, [s * 0.2, 0.052, 0.07], [s * 0.2, 0.045, 0.25], 0.048, 0.043, 0.02, 1.15);
    P(L, 'toe' + n, [s * 0.2, 0.042, 0.25], [s * 0.2, 0.028, 0.37], 0.039, 0.022, 0.015);
    // arm: a bodybuilder's upper arm, a heavy forearm, a broad paw
    P(A, 'arm' + n, [s * 0.215, 1.31, 0.08], [s * 0.285, 1.19, 0.075], 0.074, 0.082, 0.025);
    P(A, 'arm' + n, [s * 0.285, 1.19, 0.075], [s * 0.32, 1.06, 0.08], 0.082, 0.047, 0.025);
    P(A, 'fore' + n, [s * 0.32, 1.06, 0.08], [s * 0.305, 1.025, 0.17], 0.052, 0.056, 0.02);
    P(A, 'fore' + n, [s * 0.305, 1.025, 0.17], [s * 0.27, 0.95, 0.335], 0.056, 0.032, 0.02);
    P(A, 'paw' + n, [s * 0.27, 0.95, 0.34], [s * 0.262, 0.915, 0.39], 0.035, 0.038, 0.015, 1.25);
  });
  for (const p of [...body, ...jaw]) if (p.name === 'head' || p.name === 'jaw' || p.name[0] === 'e') {
    p.a = headUp(p.a); p.b = headUp(p.b); p.ra *= HEAD; p.rb *= HEAD;
  }
  return [body, legs[0], arms[0], legs[1], arms[1], jaw];
}

function pieceDist(p, x, y, z) {
  const sx = p.sx, ax = p.a[0], ay = p.a[1], az = p.a[2];
  const bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az;
  // width factor: measured about the piece's own centre line in x
  const px = x - ax, py = y - ay, pz = z - az;
  const qx = px / sx, qb = bx / sx;
  const t = clamp((qx * qb + py * by + pz * bz) / (qb * qb + by * by + bz * bz || 1e-9), 0, 1);
  const dx = qx - qb * t, dy = py - by * t, dz = pz - bz * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.ra + (p.rb - p.ra) * t)) * Math.min(1, sx);
}
function fieldDist(list, x, y, z) {
  let d = 1;
  for (let i = 0; i < list.length; i++) {
    const p = list[i], e = pieceDist(p, x, y, z), k = p.k;
    const h = clamp(0.5 + (0.5 * (e - d)) / k, 0, 1);
    d = e + (d - e) * h - k * h * (1 - h);
  }
  return d;
}

// Surface nets over one field: one vertex per cell the surface crosses, a quad per crossed grid edge
function surfaceNets(list, cell) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of list) for (let i = 0; i < 3; i++) {
    const r = Math.max(p.ra, p.rb) * (i === 0 ? Math.max(1, p.sx) : 1) + cell * 2;
    lo[i] = Math.min(lo[i], p.a[i] - r, p.b[i] - r); hi[i] = Math.max(hi[i], p.a[i] + r, p.b[i] + r);
  }
  // (symmetric about x = 0 for the middle pieces, so the two flanks mesh alike)
  lo[0] = Math.floor(lo[0] / cell) * cell; lo[1] = Math.floor(lo[1] / cell) * cell + cell * 0.37; lo[2] = Math.floor(lo[2] / cell) * cell;
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 2);
  const [nx, ny, nz] = n;
  const F = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[i + nx * (j + ny * k)] = fieldDist(list, lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [], idx = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[at + corner[c]]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (const [a, b] of EDGES) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++;
    }
    vid[at] = pos.length / 3;
    pos.push(lo[0] + (i + sx / m) * cell, lo[1] + (j + sy / m) * cell, lo[2] + (k + sz / m) * cell);
  }
  const stride = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    for (let a = 0; a < 3; a++) {
      const f0 = F[at], f1 = F[at + stride[a]];
      if ((f0 < 0) === (f1 < 0)) continue;
      const u = stride[(a + 1) % 3], w = stride[(a + 2) % 3];
      const q = [vid[at - u - w], vid[at - w], vid[at], vid[at - u]];
      if (q.some((x) => x < 0)) continue;
      if (f0 < 0) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  // normals from the field itself: smooth, whatever the triangles do
  const nor = new Array(pos.length), e = 0.006;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    let gx = fieldDist(list, x + e, y, z) - fieldDist(list, x - e, y, z), gy = fieldDist(list, x, y + e, z) - fieldDist(list, x, y - e, z), gz = fieldDist(list, x, y, z + e) - fieldDist(list, x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nor[i] = gx / l; nor[i + 1] = gy / l; nor[i + 2] = gz / l;
  }
  return { pos, nor, idx };
}

// ---------------------------------------------------------------------------------------------------------------------
// Colours
const col = (h) => new THREE.Color(h);
const RED = col(0xa85630), RED_DARK = col(0x6e3622), RED_LIGHT = col(0xbf764c), CREAM = col(0xcdb795), DARK = col(0x33231b), BLACK = col(0x120d0b), PALE = col(0xe6dccb), EARIN = col(0xb08a76), CLAW = col(0x17110d), STRAP = col(0x1d3f63), TAG = col(0xf2c218), LEATHER = col(0x16304c);
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = smooth(x - i), v = smooth(y - j), w = smooth(z - k);
  const h = (a, b, c) => hash(i + a, j + b, k + c);
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v), lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
function paint(c, part, x, y, z, nx, ny, nz) {
  if (part === 'jaw' || (part === 'body' && y > 1.6 && z > 0.02)) { x /= HEAD; y = 1.64 + (y - 1.64) / HEAD; z = 0.17 + (z - 0.17) / HEAD; }
  c.copy(RED);
  const side = x >= 0 ? 1 : -1, ax = Math.abs(x);
  // mottling and the darker saddle along the back
  c.lerp(RED_DARK, step(0.1, 0.75, ny * 0.6 - nz * 0.75) * 0.7);
  c.lerp(RED_LIGHT, step(0.3, 0.9, Math.abs(nx)) * 0.45);
  if (part === 'body') {
    const tail = z < -0.3 && y < 0.82 - (z + 0.3) * 0.3;
    if (!tail) {
      // cream throat, chest and belly
      const front = nz * 0.95 - ny * 0.3 - Math.abs(nx) * 0.45 + (noise3(x * 22, y * 22, z * 22) - 0.5) * 0.35;
      if (y > 0.6 && y < 1.62) c.lerp(CREAM, step(0.2, 0.62, front) * (y > 1.22 && y < 1.4 ? 0.72 : 1));
      // inner haunches
      c.lerp(CREAM, step(0.2, 0.7, -nx * side) * step(0.95, 0.7, y) * 0.9);
      // crease lines that show the muscles
      const groove = Math.abs(ax - 0.012) < 0.012 && y > 1.16 && y < 1.36 && nz > 0.6;
      if (groove) c.lerp(RED_DARK, 0.45);
    } else {
      c.lerp(CREAM, step(0.0, -0.7, ny) * 0.85);
      c.lerp(DARK, step(-1.12, -1.38, z));
    }
    if (y > 1.56 && z > 0.08) { // the face
      c.lerp(RED_DARK, step(0.6, 1, ny) * 0.5);
      // pale throat and chin line
      c.lerp(PALE, step(1.645, 1.612, y) * step(0.18, 0.26, z) * 0.95);
      // the red's black muzzle patch and white cheek stripe
      const along = step(0.27, 0.36, z);
      c.lerp(DARK, along * 0.7);
      c.lerp(PALE, step(0.02, 0.006, Math.abs(y - (1.636 - (z - 0.3) * 0.05))) * step(0.22, 0.27, z) * step(0.425, 0.39, z) * step(0.3, 0.7, Math.abs(nx)));
      c.lerp(BLACK, step(0.017, 0.008, Math.hypot(y - 1.659 + (z - 0.33) * 0.25, (z - 0.345) * 0.45)) * step(0.2, 0.6, Math.abs(nx)));
      c.lerp(BLACK, step(0.405, 0.43, z) * step(1.612, 1.632, y)); // nose
      // eye surrounds: a dark frowning line over each eye
      const ey = y - 1.707 - (z - 0.262) * 0.0 - (ax - 0.06) * 0.55;
      c.lerp(DARK, step(0.018, 0.006, Math.abs(ey)) * step(0.215, 0.245, z) * step(0.305, 0.285, z) * step(0.02, 0.04, ax));
      c.lerp(DARK, step(0.034, 0.022, Math.hypot(y - 1.685, z - 0.262)) * step(0.045, 0.06, ax));
    }
  } else if (part === 'leg') {
    c.lerp(CREAM, step(0.1, 0.8, -nx * side) * 0.9);
    c.lerp(RED_LIGHT, step(0.4, 0.15, y) * 0.6);
    c.lerp(CREAM, step(0.3, 0.12, y) * 0.35);
    c.lerp(DARK, step(0.17, 0.31, z) * step(0.16, 0.08, y));
  } else if (part === 'arm') {
    c.lerp(CREAM, step(0.2, 0.8, -nx * side) * 0.8);
    c.lerp(DARK, step(0.23, 0.33, z) * step(1.04, 0.98, y));
  } else if (part === 'jaw') {
    c.copy(PALE).lerp(RED_LIGHT, step(0.26, 0.2, z) * 0.7);
    c.lerp(DARK, step(0.2, 0.7, ny) * step(0.25, 0.3, z)); // the mouth
  }
  const g = 0.9 + noise3(x * 38, y * 14, z * 38) * 0.2; // fur grain
  return c.multiplyScalar(g);
}

// ---------------------------------------------------------------------------------------------------------------------
// The geometry, built once
let GEOMETRY = null;
export function buildKangarooGeometry() {
  if (GEOMETRY) return GEOMETRY;
  const P = [], N = [], C = [], SI = [], SW = [], I = [];
  const c = new THREE.Color();
  const vert = (x, y, z, nx, ny, nz, color, bones) => {
    P.push(x, y, z); N.push(nx, ny, nz); C.push(color.r, color.g, color.b);
    for (let i = 0; i < 4; i++) { SI.push(bones[i]?.[0] ?? 0); SW.push(bones[i]?.[1] ?? (i ? 0 : 1)); }
    return P.length / 3 - 1;
  };
  const fields = pieces();
  const names = ['body', 'leg', 'arm', 'leg', 'arm', 'jaw'];
  const cells = [0.037, 0.029, 0.027, 0.029, 0.027, 0.021];
  const weight = new Float32Array(BONES.length);
  fields.forEach((list, f) => {
    const m = surfaceNets(list, cells[f]);
    const base = P.length / 3;
    for (let i = 0; i < m.pos.length; i += 3) {
      const x = m.pos[i], y = m.pos[i + 1], z = m.pos[i + 2];
      const dist = list.map((p) => pieceDist(p, x, y, z));
      const min = Math.min(...dist);
      weight.fill(0);
      list.forEach((p, k) => { const w = Math.max(0, 1 - (dist[k] - min) / 0.085); if (w > 0) weight[p.bone] = Math.max(weight[p.bone], w * w * w); });
      const top = [];
      for (let b = 0; b < weight.length; b++) if (weight[b] > 0.002) top.push([b, weight[b]]);
      top.sort((a, b) => b[1] - a[1]); top.length = Math.min(4, top.length);
      const sum = top.reduce((s, t) => s + t[1], 0) || 1;
      for (const t of top) t[1] /= sum;
      paint(c, names[f], x, y, z, m.nor[i], m.nor[i + 1], m.nor[i + 2]);
      vert(x, y, z, m.nor[i], m.nor[i + 1], m.nor[i + 2], c, top);
    }
    for (const k of m.idx) I.push(base + k);
  });

  // a loft of rings: [centre, half width vector, half depth vector, colour(angle)] -> a closed tube
  const loft = (rings, sides, bone, capEnd = true) => {
    const ids = rings.map((r) => {
      const [o, u, w, colorAt] = r, row = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
        const x = o[0] + u[0] * cs + w[0] * sn, y = o[1] + u[1] * cs + w[1] * sn, z = o[2] + u[2] * cs + w[2] * sn;
        const n = new THREE.Vector3(u[0] * cs + w[0] * sn, u[1] * cs + w[1] * sn, u[2] * cs + w[2] * sn).normalize();
        row.push(vert(x, y, z, n.x, n.y, n.z, colorAt(a), [[BI[bone], 1]]));
      }
      return row;
    });
    // wind the faces outward whichever way the rings were laid: (u x w) against the direction the rings advance
    const [o0, u0, w0] = rings[0], o1 = rings[1][0];
    const out = new THREE.Vector3(...u0).cross(new THREE.Vector3(...w0)).dot(new THREE.Vector3(o1[0] - o0[0], o1[1] - o0[1], o1[2] - o0[2])) >= 0;
    const tri = (a, b, d) => (out ? I.push(a, b, d) : I.push(a, d, b));
    for (let r = 0; r + 1 < ids.length; r++) for (let s = 0; s < sides; s++) {
      const a = ids[r][s], b = ids[r][(s + 1) % sides], d = ids[r + 1][s], e = ids[r + 1][(s + 1) % sides];
      tri(a, b, e); tri(a, e, d);
    }
    if (capEnd) for (let s = 1; s + 1 < sides; s++) {
      const last = ids[ids.length - 1];
      tri(last[0], last[s], last[s + 1]); tri(ids[0][0], ids[0][s + 1], ids[0][s]);
    }
  };
  const flat = (h) => () => h;

  for (const [s, n] of [[1, 'L'], [-1, 'R']]) {
    // ears: long, cupped forward, with a dark back edge near the tip
    const ears = [];
    const H = [[0, 0.026, 0.02], [0.05, 0.047, 0.02], [0.11, 0.056, 0.016], [0.17, 0.047, 0.012], [0.22, 0.029, 0.008], [0.252, 0.004, 0.003]];
    for (const [h, w, t] of H) {
      const o = headUp([s * (0.072 + h * 0.3), 1.738 + h * 0.95, 0.14 - h * 0.14]);
      ears.push([o, [s * w * 0.95, -s * s * w * 0.28, -s * 0 + w * 0.12], [0, t * 0.15, t], (a) => (Math.sin(a) > 0.25 && h > 0.01 && h < 0.23 ? (Math.abs(Math.cos(a)) > 0.7 ? RED_DARK : EARIN) : h > 0.19 ? RED_DARK : RED)]);
    }
    if (s < 0) ears.forEach((r) => { r[1] = [-r[1][0], -r[1][1], -r[1][2]]; r[2] = [-r[2][0], -r[2][1], -r[2][2]]; });
    // (keep the winding outward whichever the side)
    ears.forEach((r) => { r[1] = [Math.abs(r[1][0]), -s * Math.abs(r[1][0]) * 0.3, 0]; r[2] = [0, r[2][1] < 0 ? -r[2][1] : r[2][1], Math.abs(r[2][2])]; });
    loft(ears, 10, 'ear' + n);
    // claws: three on each paw, the big middle one and a side one on each foot
    for (let k = -1; k <= 1; k++) {
      const x = s * 0.262 + k * 0.028;
      claw(loft, 'paw' + n, [x, 0.912, 0.405], [x + k * 0.006, 0.862, 0.445], 0.012);
    }
    claw(loft, 'toe' + n, [s * 0.2, 0.033, 0.365], [s * 0.2, 0.008, 0.455], 0.022);
    claw(loft, 'toe' + n, [s * 0.232, 0.032, 0.335], [s * 0.24, 0.008, 0.395], 0.013);
  }
  function claw(lf, bone, a, b, r) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const dv = new THREE.Vector3(...d).normalize(), u = new THREE.Vector3(1, 0, 0), w = new THREE.Vector3().crossVectors(dv, u).normalize();
    const ring = (t, rr) => [[a[0] + d[0] * t, a[1] + d[1] * t + Math.sin(t * Math.PI) * 0.008, a[2] + d[2] * t], [u.x * rr, u.y * rr, u.z * rr], [w.x * rr, w.y * rr, w.z * rr], flat(CLAW)];
    lf([ring(0, r), ring(0.55, r * 0.65), ring(1, r * 0.08)], 5, bone, false);
  }
  // the zoo's collar, torn: a strap round the neck, a brass name plate, a broken end flapping
  {
    const collar = [], segs = 20;
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2 + 0.25, cs = Math.sin(a), sn = Math.cos(a); // a = 0 is the front
      const R = 0.116;
      const o = [cs * R * 0.94, 1.47 - sn * 0.03, 0.1 + sn * R];
      collar.push([o, [cs * 0.012, 0, sn * 0.012], [0, k > segs - 2 ? 0.016 : 0.026, 0], flat(STRAP)]);
    }
    loft(collar, 6, 'neck');
    loft([[[0.03, 1.44, 0.22], [0.016, 0, 0], [0, 0, 0.009], flat(STRAP)], [[0.07, 1.37, 0.245], [0.022, 0, 0], [0, 0, 0.005], flat(LEATHER)], [[0.08, 1.33, 0.25], [0.003, 0, 0], [0, 0, 0.002], flat(LEATHER)]], 6, 'neck');
    loft([[[-0.025, 1.446, 0.224], [0.014, 0, 0], [0, 0, 0.009], flat(TAG)], [[-0.025, 1.408, 0.236], [0.046, 0, 0], [0, 0, 0.01], flat(TAG)], [[-0.025, 1.37, 0.242], [0.014, 0, 0], [0, 0, 0.009], flat(TAG)]], 8, 'neck');
    // the yellow zoo tag in the left ear
    loft([[headUp([0.108, 1.83, 0.138]), [0.008, 0, 0], [0, 0.006, 0.02], flat(TAG)], [headUp([0.13, 1.828, 0.138]), [0.008, 0, 0], [0, 0.03, 0.03], flat(TAG)], [headUp([0.142, 1.827, 0.138]), [0.002, 0, 0], [0, 0.026, 0.026], flat(TAG)]], 8, 'earL');
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(I);
  g.computeBoundingSphere();
  return (GEOMETRY = g);
}

// ---------------------------------------------------------------------------------------------------------------------
// Poses. Angles in radians; spine/neck/head are absolute leans from the bind stance, summed down the chain below.
// Feet: (toe z, toe y, foot pitch) in the body frame; pitch > 0 = heel raised.
const TOE_REST = -0.14 + FOOT_LEN, TOE_Y = 0.035;
const KEYS = [
  'y', 'z', 'roll', 'yaw', 'lieX', 'lieY', 'pelvis', 'spine1', 'spine2', 'neck', 'head', 'headYaw', 'headRoll', 'jaw', 'spineYaw',
  'tail1', 'tail2', 'tail3', 'tail4', 'tailYaw',
  'earLx', 'earLz', 'earRx', 'earRz',
  'fLz', 'fLy', 'fLp', 'fRz', 'fRy', 'fRp',
  'aLx', 'aLz', 'eLx', 'wLx', 'aRx', 'aRz', 'eRx', 'wRx',
  'breath'
];
const K = Object.fromEntries(KEYS.map((k, i) => [k, i]));
function rest(p) {
  p.fill(0);
  p[K.fLz] = p[K.fRz] = TOE_REST;
  p[K.fLy] = p[K.fRy] = TOE_Y;
  return p;
}
const set = (p, o) => { for (const k in o) p[K[k]] = o[k]; return p; };
const arms = (p, x, z, e, w) => set(p, { aLx: x, aRx: x, aLz: z, aRz: z, eLx: e, eRx: e, wLx: w, wRx: w });
const ears = (p, x, z) => set(p, { earLx: x, earRx: x, earLz: z, earRz: z });
const feet = (p, z, y, pitch) => set(p, { fLz: z, fRz: z, fLy: y, fRy: y, fLp: pitch, fRp: pitch });
/** a twitch now and then: 0 mostly, a short flick */
const flick = (t, hz, ph) => Math.pow(Math.max(0, wave(t, hz, ph)), 24);

const STATES = {
  idle(p, t) {
    const look = Math.sin(t * 0.55) + Math.sin(t * 0.23 + 2);
    set(p, { breath: wave(t, 0.45), spine1: 0.06, spine2: 0.04, neck: -0.04, head: 0.04 + 0.05 * Math.sin(t * 0.7), headYaw: clamp(look * 0.45, -0.6, 0.6), tailYaw: 0.06 * Math.sin(t * 0.4) });
    set(p, { earLx: -0.5 * flick(t, 0.37, 0.1) + 0.05, earRx: -0.45 * flick(t, 0.29, 0.6), earLz: 0.25 * flick(t, 0.21, 0.3), earRz: 0.2 * flick(t, 0.33, 0.8) });
    arms(p, 0.06, 0, 0.1 + 0.03 * wave(t, 0.45), 0.25);
  },
  graze(p, t) {
    set(p, { y: -0.12, z: -0.04, pelvis: 0.62, spine1: 0.34, spine2: 0.28, neck: 0.3, head: -0.5 + 0.07 * wave(t, 1.6), headYaw: 0.25 * Math.sin(t * 0.6), jaw: 0.12 * Math.max(0, wave(t, 2.6)), breath: wave(t, 0.4) });
    set(p, { tail1: -0.45, tail2: 0.0, tail3: 0.12, tail4: 0.05 });
    ears(p, -0.6 - 0.3 * flick(t, 0.3, 0.2), 0.3);
    arms(p, -1.0, 0.0, -0.1, 0.4);
  },
  alert(p, t) {
    set(p, { y: 0.03, pelvis: -0.14, spine1: -0.04, spine2: -0.04, neck: 0.02, head: 0.16, headYaw: 0.12 * Math.sin(t * 1.3), breath: wave(t, 0.8), tail1: 0.12, tail2: -0.02 });
    ears(p, 0.14, -0.06);
    arms(p, 0.15, 0.06, 0.2, 0.35);
  },
  box(p, t, s) {
    // bouncing guard, alternating jabs: each arm snaps out in turn
    const hz = 2.6, c = (t * hz) % 2, side = c < 1 ? 0 : 1, f = c % 1;
    const jab = f < 0.45 ? Math.sin((f / 0.45) * Math.PI) ** 0.7 : 0;
    const l = side === 0 ? jab : 0, r = side === 1 ? jab : 0;
    const bob = 0.035 * Math.abs(Math.sin(t * hz * Math.PI));
    set(p, { y: 0.02 + bob, z: -0.03, pelvis: -0.14, spine1: 0.1 + jab * 0.08, spine2: 0.12, spineYaw: (r - l) * 0.3, neck: 0.02, head: 0.12, jaw: 0.12 + jab * 0.2, breath: wave(t, 1.6), tail1: 0.12 });
    ears(p, -0.55, 0.18);
    set(p, {
      aLx: lerp(-0.55, -1.4, l), aLz: lerp(0.38, -0.1, l), eLx: lerp(-0.7, 0.8, l), wLx: lerp(0.1, -0.1, l),
      aRx: lerp(-0.55, -1.4, r), aRz: lerp(0.38, -0.1, r), eRx: lerp(-0.7, 0.8, r), wRx: lerp(0.1, -0.1, r)
    });
    if (jab > 0.93 && s.lastJab !== Math.floor(t * hz)) { s.lastJab = Math.floor(t * hz); s.strike?.('jab', side); }
  },
  windup(p, t, s) {
    // the tell before a kick: rears back onto the tail, chest up, paws raised, trembling
    const u = smooth(t / 0.4);
    set(p, { y: 0.09 * u, z: -0.1 * u, pelvis: -0.3 * u, spine1: -0.06 * u, spine2: 0.12 * u, neck: 0.12 * u, head: 0.22 * u, jaw: 0.3 * u, breath: wave(t, 6) * 0.6, headRoll: 0.04 * wave(t, 9), tail1: 0.3 * u, tail2: -0.05 * u });
    ears(p, -0.9, 0.2);
    arms(p, -1.0, 0.45, -1.2, 0.2);
  },
  kick(p, t, s) {
    // rocks back on the tail and drives both long feet forward, ~0.6 s
    const lift = smooth(t / 0.16), drive = smooth((t - 0.13) / 0.11), back = smooth((t - 0.4) / 0.2);
    const air = lift * (1 - back);
    set(p, {
      y: 0.2 * air, z: -0.28 * air, pelvis: lerp(-0.3, -0.72, drive) * (1 - back), spine1: -0.05 * air, spine2: 0.2 * air, neck: 0.3 * air, head: 0.42 * air,
      jaw: 0.45 * air, tail1: 0.68 * air, tail2: -0.22 * air, tail3: -0.04 * air, breath: 0
    });
    ears(p, -1.0, 0.25);
    arms(p, -0.7, 0.5 * air, -1.0, 0.2);
    const fz = lerp(lerp(TOE_REST, 0.38, lift), 0.98, drive), fy = lerp(lerp(TOE_Y, 0.42, lift), 0.95, drive), fp = lerp(lerp(0, -0.15, lift), -0.95, drive);
    feet(p, lerp(fz, TOE_REST, back), lerp(fy, TOE_Y, back), lerp(fp, 0, back));
    if (t >= 0.235 && !s.struck) { s.struck = true; s.strike?.('kick'); }
  },
  stomp(p, t, s) {
    const c = t % 0.8;
    const up = smooth(c / 0.36) * (1 - smooth((c - 0.4) / 0.08)), hit = c > 0.48 ? Math.exp(-(c - 0.48) * 9) : 0;
    set(p, { y: 0.02 * up - 0.05 * hit, pelvis: -0.08 * up + 0.12 * hit, spine1: 0.08, spine2: 0.1 * hit, neck: 0.05, head: 0.14, jaw: 0.3 * up, roll: 0.06 * up, fLz: TOE_REST - 0.05 * up, fLy: TOE_Y + 0.34 * up, fLp: 0.35 * up, breath: wave(t, 1.4) });
    ears(p, -0.7, 0.2);
    arms(p, -0.25 - 0.3 * up, 0.25, -0.6, 0.2);
    const n = Math.floor((t - 0.48) / 0.8);
    if (c >= 0.48 && s.lastStomp !== n) { s.lastStomp = n; s.strike?.('stomp'); }
  },
  roar(p, t) {
    const u = smooth(t / 0.3), sh = wave(t, 11) * 0.02 * u;
    set(p, { y: 0.06 * u, pelvis: -0.2 * u, spine1: -0.1 * u, spine2: -0.12 * u, neck: -0.1 * u + sh, head: -0.28 * u + sh, jaw: 0.55 * u + sh * 3, tail1: 0.2 * u, breath: 1.2 + wave(t, 1.2), headYaw: 0.2 * Math.sin(t * 2.2) });
    ears(p, -1.05 * u, 0.35 * u);
    arms(p, -0.15 * u, 0.75 * u, -0.45 * u, -0.1);
  },
  stunned(p, t) {
    const a = wave(t, 1.1), b = wave(t, 0.8, 0.3);
    set(p, { y: -0.07, roll: 0.11 * a, pelvis: 0.12 + 0.05 * b, spine1: 0.18, spine2: 0.14 + 0.08 * b, spineYaw: 0.15 * b, neck: 0.25 + 0.1 * a, head: 0.3, headRoll: 0.3 * b, headYaw: 0.35 * a, jaw: 0.3, breath: wave(t, 1.5), tailYaw: 0.2 * a });
    set(p, { earLx: -0.9, earRx: -0.3 + 0.3 * a, earLz: 0.7, earRz: 0.5 });
    arms(p, 0.1 + 0.15 * a, 0.3, 0.45, 0.6);
  },
  sleep(p, t) {
    // flat on its side, tranquillised: slow breathing, legs loose, tail stretched out
    const br = wave(t, 0.28);
    set(p, { roll: Math.PI / 2, lieX: 0.9, lieY: 0.215, pelvis: 0.2, spine1: 0.15, spine2: 0.12, neck: 0.15, head: 0.05, headRoll: 0.18, jaw: 0.22, breath: br * 1.6, tail1: -0.6, tail2: -0.2, tail3: 0.02, tail4: 0.05 });
    ears(p, -0.8, 0.5);
    set(p, { aLx: -0.2, aLz: -0.12, eLx: 0.1, wLx: 0.5, aRx: -0.75, aRz: -0.34, eRx: -0.2, wRx: 0.4 });
    set(p, { fLz: 0.45, fLy: 0.09, fLp: 0.3, fRz: 0.22, fRy: 0.07, fRp: 0.55 });
  }
};
export const KANGAROO_STATES = [...Object.keys(STATES), 'hop'];

// ---------------------------------------------------------------------------------------------------------------------
// The hop: a real saltation. Both feet strike together, the toes stay exactly where they landed while the body travels
// over them (the stance ends after `sweep` metres, so nothing ever slides), then flight: feet tuck and swing through.
const hopStance = (v) => lerp(0.55, 1.05, clamp((v - 3) / 12, 0, 1)); // metres of body travel on the ground
const hopAir = (v) => lerp(0.26, 0.42, clamp((v - 3) / 12, 0, 1)); // seconds in the air
const TOE_MID = 0.13;
function hopPose(p, g) {
  const s = clamp((g.v - 3) / 12, 0, 1), sweep = g.sweep, toeAhead = TOE_MID + sweep * 0.5;
  const offPitch = lerp(0.7, 1.05, s);
  let lean, y, tz, ty, tp, tail, arc;
  if (g.stance) {
    const u = clamp(g.travel / sweep, 0, 1);
    const crouch = Math.sin(Math.PI * Math.min(1, u * 1.15));
    tz = toeAhead - g.travel; ty = TOE_Y; tp = offPitch * smooth((u - 0.2) / 0.8);
    y = -0.1 - 0.06 * crouch + 0.06 * smooth((u - 0.6) / 0.4);
    lean = 0.62 + 0.14 * s + 0.05 * crouch;
    tail = lerp(0.1, -0.12, crouch); arc = 0;
  } else {
    const u = clamp(g.airT / g.air, 0, 1);
    const from = g.liftZ, to = toeAhead;
    // swing: tucked up under the hips, then reaching forward for the landing
    const swing = smooth((u - 0.08) / 0.82);
    const tuck = Math.sin(Math.PI * clamp(u * 1.08, 0, 1));
    tz = lerp(from, to, swing);
    ty = TOE_Y + tuck * lerp(0.22, 0.36, s);
    tp = lerp(offPitch, 0, smooth(u / 0.85)) + tuck * 0.25;
    y = lerp(-0.04, -0.1, u);
    lean = 0.62 + 0.14 * s - 0.1 * tuck;
    arc = 4 * u * (1 - u) * (9.81 * g.air * g.air / 8) * lerp(0.75, 0.9, s) * g.bound;
    tail = lerp(0.1, 0.1, u) - 0.22 * Math.sin(u * Math.PI * 2);
  }
  set(p, {
    y: y + arc, z: 0, pelvis: lean * 0.62, spine1: lean * 0.22, spine2: lean * 0.14,
    neck: -lean * 0.3, head: -lean * 0.5 + 0.12, jaw: 0.1,
    // tail: nearly level behind, pumping against the legs
    tail1: tail - lean * 0.45 + 0.34, tail2: tail * 0.6 - 0.12, tail3: tail * 0.4 - 0.16, tail4: tail * 0.3 - 0.04, breath: 0.4
  });
  ears(p, -0.75, 0.12);
  arms(p, 0.1 - lean * 0.6, -0.1, -0.55, 0.65);
  feet(p, tz, ty, tp);
}

// ---------------------------------------------------------------------------------------------------------------------
export function createKangaroo({ scene, scale = 1, bound = 1 } = {}) {
  const geometry = buildKangarooGeometry();
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  const bones = BONES.map(([name]) => { const b = new THREE.Bone(); b.name = name; return b; });
  BONES.forEach(([name, parent, at], i) => {
    const pp = parent ? BP[parent] : [0, 0, 0];
    bones[i].position.set(at[0] - pp[0], at[1] - pp[1], at[2] - pp[2]);
    if (parent) bones[BI[parent]].add(bones[i]);
  });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'Kangaroo';
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.name = 'KangarooRoot';
  group.scale.setScalar(scale);
  group.add(mesh);
  const B = Object.fromEntries(BONES.map(([name], i) => [name, bones[i]]));

  // eyes: dark and glinting, set in the head; blinking squashes them
  const eyeGeo = new THREE.SphereGeometry(0.021, 10, 8), glintGeo = new THREE.SphereGeometry(0.0055, 6, 4);
  const eyeMat = new THREE.MeshStandardNodeMaterial({ color: 0x140a05, roughness: 0.15, metalness: 0 });
  const glintMat = new THREE.MeshBasicNodeMaterial({ color: 0xffd9b0 });
  const eyes = [1, -1].map((s) => {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    const at = headUp([s * 0.077, 1.687, 0.262]);
    e.position.set(at[0], at[1] - BP.head[1], at[2] - BP.head[2]);
    const g = new THREE.Mesh(glintGeo, glintMat);
    g.position.set(s * 0.015, 0.006, 0.01);
    e.add(g);
    B.head.add(e);
    return e;
  });
  if (scene) scene.add(group);

  const pose = rest(new Float32Array(KEYS.length)), want = new Float32Array(KEYS.length), from = new Float32Array(KEYS.length);
  let state = 'idle', t = 0, clock = Math.random() * 20, fade = 1, fadeTime = 0.2, opts = {}, mem = {};
  let blinkIn = 2, blink = 0;
  const hooks = { onLand: null, onStrike: null };
  const gait = { v: 0, target: 0, stance: true, travel: 0, sweep: 0.55, airT: 0, air: 0.3, liftZ: 0, hops: 0, move: false, bound };
  const pos = group.position;

  function setState(name, o = {}) {
    if (name !== 'hop' && !STATES[name]) return;
    if (o.onLand) hooks.onLand = o.onLand;
    if (o.onStrike) hooks.onStrike = o.onStrike;
    if (name === 'hop' && o.speed !== undefined) gait.target = o.speed;
    if (name === 'hop') gait.move = !!o.move;
    if (name === state && !o.restart) { opts = { ...opts, ...o }; return; }
    from.set(pose);
    fade = o.instant ? 1 : 0;
    // lying down and getting up take their time
    fadeTime = o.fade ?? (name === 'sleep' ? 1.6 : state === 'sleep' ? 1.0 : name === 'kick' ? 0.12 : name === 'hop' ? 0.16 : 0.2);
    state = name; t = 0; opts = o;
    mem = { strike: (kind, side) => hooks.onStrike?.({ kind, side }), struck: false };
    if (name === 'hop') {
      gait.v = gait.target || 6;
      gait.stance = true; gait.sweep = hopStance(gait.v); gait.travel = gait.sweep * 0.3;
    }
    if (o.instant) { evaluate(0); pose.set(want); snap(); }
  }
  function hop(speed, o = {}) {
    gait.target = clamp(speed, 1.5, 16);
    if (state !== 'hop') setState('hop', { ...o, speed: gait.target });
    else if (o.move !== undefined) gait.move = !!o.move;
  }

  function evaluate(dt) {
    rest(want);
    if (state === 'hop') {
      if (dt > 0) {
        if (gait.stance) {
          gait.v = gait.target;
          gait.travel += gait.v * dt;
          if (gait.travel >= gait.sweep) { // toe off
            gait.stance = false; gait.airT = (gait.travel - gait.sweep) / gait.v; gait.air = hopAir(gait.v);
            gait.liftZ = TOE_MID - gait.sweep * 0.5;
          }
        } else {
          gait.airT += dt;
          gait.v += (gait.target - gait.v) * Math.min(1, dt * 4);
          if (gait.airT >= gait.air) {
            gait.stance = true; gait.travel = Math.min((gait.airT - gait.air) * gait.v, 0.2);
            gait.sweep = hopStance(gait.v); gait.hops++;
            hooks.onLand?.({ speed: gait.v });
          }
        }
      }
      hopPose(want, gait);
    } else STATES[state](want, state === 'idle' || state === 'graze' || state === 'sleep' ? clock : t, mem);
  }

  // --- pose -> bones ------------------------------------------------------------------------------------------------
  const v = (k) => pose[K[k]];
  const thighLen = Math.hypot(BP.shinL[1] - BP.thighL[1], BP.shinL[2] - BP.thighL[2]);
  const shinLen = Math.hypot(BP.footL[1] - BP.shinL[1], BP.footL[2] - BP.shinL[2]);
  const phi = (dy, dz) => Math.atan2(dz, dy); // angle from +y towards +z: a rotation about x adds to it
  const thighBind = phi(BP.shinL[1] - BP.thighL[1], BP.shinL[2] - BP.thighL[2]);
  const shinBind = phi(BP.footL[1] - BP.shinL[1], BP.footL[2] - BP.shinL[2]);
  const toeVec = [BP.toeL[1] - BP.footL[1], BP.toeL[2] - BP.footL[2]]; // ankle -> toe, (y, z)
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  function leg(n, fz, fy, fp, pelvisA, pelvisY, pelvisZ) {
    // the hip after the pelvis has moved and tipped
    const hy = BP.thighL[1] - BP.pelvis[1], hz = BP.thighL[2] - BP.pelvis[2];
    const c = Math.cos(pelvisA), s = Math.sin(pelvisA);
    const Hy = pelvisY + hy * c - hz * s, Hz = pelvisZ + hy * s + hz * c;
    // the ankle from the toe and the foot's pitch
    const cp = Math.cos(fp), sp = Math.sin(fp);
    const ay = fy - (toeVec[0] * cp - toeVec[1] * sp), az = fz - (toeVec[0] * sp + toeVec[1] * cp);
    let dy = ay - Hy, dz = az - Hz;
    const d = clamp(Math.hypot(dy, dz), Math.abs(shinLen - thighLen) + 0.02, thighLen + shinLen - 0.002);
    const base = phi(dy, dz);
    const bend = Math.acos(clamp((thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d), -1, 1));
    // two solutions; the kangaroo's knee points forward
    const k1 = base + bend, k2 = base - bend;
    const thighA = Math.sin(k1) > Math.sin(k2) ? k1 : k2;
    const ky = Hy + Math.cos(thighA) * thighLen, kz = Hz + Math.sin(thighA) * thighLen;
    const shinA = phi(Hy + Math.cos(base) * d - ky, Hz + Math.sin(base) * d - kz);
    const tw = wrap(thighA - thighBind), sw = wrap(shinA - shinBind);
    B['thigh' + n].rotation.x = wrap(tw - pelvisA);
    B['shin' + n].rotation.x = wrap(sw - tw);
    B['foot' + n].rotation.x = wrap(fp - sw);
  }
  const root = B.root;
  root.rotation.order = 'YZX';
  function apply() {
    // lie over: roll about a line along the ground, then settle so the flank rests on it
    root.rotation.set(0, v('yaw'), v('roll'));
    root.position.set(v('lieX'), v('lieY'), 0);
    const pa = v('pelvis'), py = BP.pelvis[1] + v('y'), pz = BP.pelvis[2] + v('z');
    B.pelvis.position.set(0, py, pz);
    B.pelvis.rotation.x = pa;
    const br = v('breath');
    B.spine1.rotation.set(v('spine1'), v('spineYaw') * 0.4, 0);
    B.spine2.rotation.set(v('spine2') - br * 0.012, v('spineYaw') * 0.6, 0);
    B.spine2.scale.set(1 + br * 0.022, 1, 1 + br * 0.03);
    B.neck.rotation.set(v('neck'), v('headYaw') * 0.45, v('headRoll') * 0.4);
    B.head.rotation.set(v('head'), v('headYaw') * 0.55, v('headRoll') * 0.6);
    B.jaw.rotation.x = v('jaw') * 0.75;
    for (let i = 1; i <= 4; i++) B['tail' + i].rotation.set(v('tail' + i) - (i === 1 ? 0 : 0), -v('tailYaw') * 0.5 * (i / 2), 0);
    for (const [s, n] of [[1, 'L'], [-1, 'R']]) {
      B['ear' + n].rotation.set(v('ear' + n + 'x'), 0, -s * v('ear' + n + 'z'));
      B['arm' + n].rotation.set(v('a' + n + 'x'), 0, s * v('a' + n + 'z'));
      B['fore' + n].rotation.x = v('e' + n + 'x');
      B['paw' + n].rotation.x = v('w' + n + 'x');
      leg(n, v('f' + n + 'z'), v('f' + n + 'y'), v('f' + n + 'p'), pa, py, pz);
    }
    for (const e of eyes) e.scale.set(1, state === 'sleep' && fade > 0.6 ? 0.12 : Math.max(0.12, 1 - blink), 1);
    keepTailUp();
  }
  // the tail rests on the ground, never under it: swing its joints up until each clears
  const _a = new THREE.Vector3();
  function keepTailUp() {
    if (v('roll') > 0.4) return;
    const floor = [0.085, 0.062, 0.05];
    for (let i = 0; i < 3; i++) {
      const joint = B['tail' + (i + 1)], child = i < 2 ? B['tail' + (i + 2)] : B.tail4;
      for (let pass = 0; pass < 2; pass++) {
        group.updateMatrixWorld(true);
        child.getWorldPosition(_a);
        const h = (_a.y - group.position.y) / scale;
        if (h >= floor[i]) break;
        joint.rotation.x += Math.min(0.6, (floor[i] - h) / 0.34);
      }
    }
    // the tip
    group.updateMatrixWorld(true);
    _a.set(0, -0.03, -0.33).applyMatrix4(B.tail4.matrixWorld);
    const h = (_a.y - group.position.y) / scale;
    if (h < 0.03) B.tail4.rotation.x += Math.min(0.8, (0.03 - h) / 0.33);
  }

  // Slew limit per channel (per second): no joint can pop, whatever the states ask
  const RATE = KEYS.map((k) => (k[0] === 'f' && k.length === 3 ? (k[2] === 'p' ? 16 : 40) : k === 'y' || k === 'z' || k === 'lieX' || k === 'lieY' ? 6 : k === 'breath' ? 30 : 17));
  function update(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    t += dt; clock += dt;
    blinkIn -= dt;
    if (blinkIn <= 0) blinkIn = 1.5 + Math.random() * 3.5;
    blink = blinkIn < 0.14 ? Math.sin((blinkIn / 0.14) * Math.PI) : 0;
    // long frames are stepped finely so strikes, landings and the slew limit behave alike at any frame rate
    const n = Math.ceil(dt / (1 / 60)), h = dt / n;
    for (let i = 0; i < n; i++) {
      evaluate(h);
      if (fade < 1) {
        fade = Math.min(1, fade + h / fadeTime);
        const w = smooth(fade);
        for (let k = 0; k < want.length; k++) want[k] = from[k] + (want[k] - from[k]) * w;
      }
      for (let k = 0; k < want.length; k++) {
        const planted = state === 'hop' && gait.stance && fade >= 1 && (k === K.fLz || k === K.fRz || k === K.fLy || k === K.fRy);
        const m = planted ? 1e9 : RATE[k] * h;
        pose[k] += clamp(want[k] - pose[k], -m, m);
      }
      apply();
      limit(h);
    }
    if (state === 'hop' && gait.move) {
      const d = gait.v * dt;
      pos.x += Math.sin(group.rotation.y) * d; pos.z += Math.cos(group.rotation.y) * d;
    }
  }
  // ...and the same on the bones themselves (two-bone legs can whip near full stretch); planted legs are left exact
  const last = bones.map((b) => b.quaternion.clone());
  function limit(h) {
    const max = 21 * D * 60 * h, planted = state === 'hop' && gait.stance && fade >= 1;
    bones.forEach((b, i) => {
      if (!(planted && /^(thigh|shin|foot)/.test(b.name)) && last[i].angleTo(b.quaternion) > max) b.quaternion.copy(last[i].rotateTowards(b.quaternion, max));
      last[i].copy(b.quaternion);
    });
  }
  function snap() { apply(); bones.forEach((b, i) => last[i].copy(b.quaternion)); }
  evaluate(0); pose.set(want); snap();

  return {
    group, pos, mesh, bones: B, hooks, gait, pose: () => pose, keys: K,
    get heading() { return group.rotation.y; },
    set heading(h) { group.rotation.y = h; },
    get state() { return state; },
    get stateTime() { return t; },
    setState, hop, update,
    setVisible(b) { group.visible = !!b; },
    dispose() {
      group.parent?.remove(group);
      material.dispose(); eyeMat.dispose(); glintMat.dispose(); eyeGeo.dispose(); glintGeo.dispose();
      mesh.skeleton.dispose();
    }
  };
}

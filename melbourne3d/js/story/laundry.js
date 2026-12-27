// js/story/laundry.js: the inside of Pentridge's laundry. Two meshes, no lamps: the warm practical light is baked into the
// vertex colours (three fittings under the roof), so faces and machines read at night and on Low.
import * as THREE from 'three/webgpu';

const LAMPS = [15, 20, 25].map((x) => [x, 3.5, 11]);
/** Geometry builder in prison-local metres: each corner's colour is its own times the light reaching it */
function baked(ox, oy, oz) {
  const p = [], c = [], u = [], col = new THREE.Color();
  const corner = (q, n, color, flat) => {
    let r = 1, g = 1, b = 1;
    if (!flat) {
      r = 0.3; g = 0.27; b = 0.26;
      for (const L of LAMPS) {
        const dx = L[0] - q[0], dy = L[1] - q[1], dz = L[2] - q[2], d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1;
        const k = Math.max(0.3, Math.abs(n[0] * dx + n[1] * dy + n[2] * dz) / d) / (1 + d2 * 0.09) * 1.1;
        r += k; g += k * 0.8; b += k * 0.55;
      }
    }
    col.set(color);
    p.push(ox + q[0], oy + q[1], oz + q[2]); c.push(col.r * r, col.g * g, col.b * b);
    u.push((Math.abs(n[0]) > 0.7 ? q[2] : q[0]) * 0.25, (Math.abs(n[1]) > 0.7 ? q[2] : q[1]) * 0.25);
  };
  const normal = (a, b, d) => {
    const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  const tri = (a, b, d, ca, cb = ca, cd = ca, flat = false) => { const n = normal(a, b, d); corner(a, n, ca, flat); corner(b, n, cb, flat); corner(d, n, cd, flat); };
  const quad = (a, b, d, e, color, flat = false) => { tri(a, b, d, color, color, color, flat); tri(a, d, e, color, color, color, flat); };
  /** A wide face cut into cells of about `step`, so the light can fall across it */
  const sheet = (o, ax, ay, color, step = 1) => {
    const nx = Math.max(1, Math.round(Math.hypot(...ax) / step)), ny = Math.max(1, Math.round(Math.hypot(...ay) / step));
    const at = (i, j) => [0, 1, 2].map((k) => o[k] + ax[k] * i / nx + ay[k] * j / ny);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), typeof color === 'function' ? color(i, j) : color);
  };
  const box = (x0, x1, y0, y1, z0, z1, color) => {
    quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color); quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color); quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    g.computeBoundingSphere();
    return g;
  };
  return { tri, quad, sheet, box, geometry };
}

/** Builds the room's fittings and linings; returns [mesh, mesh] */
export function buildLaundry({ x: ox, y: oy, z: oz }, stoneMap) {
  const K = baked(ox, oy, oz), W = baked(ox, oy, oz);
  const STEEL = 0x9aa0a4, DARKSTEEL = 0x50565b, CHROME = 0xe6e9ec, ENAMEL = 0xb9b6ac, LINEN = 0xd8d2c4, CANVAS = 0x8d7b58, RUBBER = 0x17181a;

  // the walls' inner faces (bluestone under warm light) and the floor
  const inner = (o, ax, h) => W.sheet(o, ax, [0, h, 0], 0xf0d8b4);
  inner([12.41, 0, 2.41], [15.18, 0, 0], 4.2); inner([12.41, 0, 19.59], [15.18, 0, 0], 4.2);
  inner([12.41, 0, 2.41], [0, 0, 6.59], 4.2); inner([12.41, 0, 11.2], [0, 0, 8.4], 4.2); inner([12.41, 2.6, 9], [0, 0, 2.2], 1.6);
  inner([27.59, 0, 2.41], [0, 0, 9.59], 4.2); inner([27.59, 0, 14.2], [0, 0, 5.4], 4.2); inner([27.59, 2.6, 12], [0, 0, 2.2], 1.6);
  K.sheet([12.4, 0.07, 2.4], [15.2, 0, 0], [0, 0, 17.2], (i, j) => ((i + j) % 2 ? 0x6e6961 : 0x777168), 0.95);

  // a round bar from a to b
  const tube = (a, b, r, color, sides = 6) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), s = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), t = s.clone().cross(d);
    const at = (q, i) => { const g = i / sides * Math.PI * 2, c = Math.cos(g) * r, n = Math.sin(g) * r; return [q[0] + s.x * c + t.x * n, q[1] + s.y * c + t.y * n, q[2] + s.z * c + t.z * n]; };
    for (let i = 0; i < sides; i++) K.quad(at(a, i), at(b, i), at(b, i + 1), at(a, i + 1), color);
  };
  const slab = (x0, x1, y0, y1, za, zb, color) => K.box(x0, x1, y0, y1, Math.min(za, zb), Math.max(za, zb), color);

  // front loaders: an enamel cabinet, a control panel with a knob, a chrome ring round a domed glass door, washing in the drum
  const washer = (x, face, d, load) => { // face: the z of its front, d: which way it faces
    const z = (out) => face + out * d, back = face - 1.2 * d;
    slab(x - 0.68, x + 0.68, 0.1, 1.55, face, back, ENAMEL);
    slab(x - 0.62, x + 0.62, 0, 0.1, z(-0.08), back, RUBBER);
    slab(x - 0.66, x + 0.66, 1.25, 1.5, z(0), z(0.035), STEEL);
    slab(x - 0.55, x - 0.18, 1.33, 1.43, z(0), z(0.05), 0x1c3a3c);
    tube([x + 0.4, 1.375, z(0.035)], [x + 0.4, 1.375, z(0.1)], 0.065, DARKSTEEL, 8);
    K.quad([x + 0.39, 1.38, z(0.101)], [x + 0.41, 1.38, z(0.101)], [x + 0.41, 1.435, z(0.101)], [x + 0.39, 1.435, z(0.101)], CHROME);
    const n = 18, y = 0.7, pt = (r, i, out) => { const a = i / n * Math.PI * 2; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z(out)]; };
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) / n * Math.PI * 2, lit = 0.5 + 0.5 * Math.cos(a - 2.2), edge = new THREE.Color(DARKSTEEL).lerp(new THREE.Color(CHROME), lit).getHex();
      K.quad(pt(0.45, i, 0.001), pt(0.45, i + 1, 0.001), pt(0.41, i + 1, 0.08), pt(0.41, i, 0.08), edge);
      K.quad(pt(0.41, i, 0.08), pt(0.41, i + 1, 0.08), pt(0.32, i + 1, 0.07), pt(0.32, i, 0.07), edge);
      K.quad(pt(0.32, i, 0.07), pt(0.32, i + 1, 0.07), pt(0.29, i + 1, 0.02), pt(0.29, i, 0.02), RUBBER);
      // the glass: dark drum above, the wet load lying in the bottom of it
      const low = Math.sin(a) < -0.2, cloth = low ? load[(i >> 1) % load.length] : 0x121a20;
      K.tri([x, y - 0.06, z(0.075)], pt(0.29, i, 0.03), pt(0.29, i + 1, 0.03), low ? load[0] : 0x2a353d, cloth, cloth);
    }
    K.quad([x - 0.19, y + 0.06, z(0.085)], [x - 0.15, y + 0.04, z(0.085)], [x - 0.04, y + 0.2, z(0.085)], [x - 0.07, y + 0.23, z(0.085)], 0x6d7d86, true); // the shine on the glass
    slab(x + 0.4, x + 0.47, y - 0.1, y + 0.1, z(0.02), z(0.11), DARKSTEEL); // the latch
  };
  const LOADS = [[0x8f9aa8, 0xb9b4a6, 0x6b7686], [0xb4652a, 0xc98a4a, 0x8a4a20], [0xc9c5ba, 0x9c988e, 0xded9cc]];
  for (let i = 0; i < 6; i++) { washer(14 + i * 2.2, 3.6, 1, LOADS[i % 3]); washer(14 + i * 2.2, 18.4, -1, LOADS[(i + 1) % 3]); }

  // pipes along both long walls, a drop to every machine, brackets and a red valve here and there
  for (const [z, d] of [[2.62, 1], [19.38, -1]]) {
    tube([12.4, 2.55, z], [27.6, 2.55, z], 0.07, 0x8a8f8c); tube([12.4, 2.85, z], [27.6, 2.85, z], 0.05, 0x9a5a34);
    for (let i = 0; i < 6; i++) {
      const x = 14.35 + i * 2.2;
      tube([x, 2.55, z], [x, 1.5, z + d * 0.12], 0.035, 0x8a8f8c, 5);
      slab(x + 0.5, x + 0.58, 2.4, 3.0, z - d * 0.2, z, DARKSTEEL);
      if (i % 3 === 1) slab(x - 0.09, x + 0.09, 2.8, 2.9, z, z + d * 0.14, 0xa82a22);
    }
  }
  // steel folding benches with a shelf under, folded sheets on top
  for (const x of [15, 21]) {
    K.box(x, x + 3, 0.9, 0.95, 16, 17, CHROME); K.box(x + 0.08, x + 2.92, 0.28, 0.31, 16.08, 16.92, STEEL);
    for (const dx of [0.08, 2.92]) for (const z of [16.08, 16.92]) tube([x + dx, 0, z], [x + dx, 0.9, z], 0.028, STEEL);
    for (let k = 0; k < 4; k++) K.box(x + 0.25 + k * 0.012, x + 0.95 - k * 0.012, 0.95 + k * 0.06, 1.0 + k * 0.06, 16.2, 16.75, k % 2 ? 0xb8c0ce : LINEN);
    for (let k = 0; k < 3; k++) K.box(x + 1.3, x + 2.1, 0.31 + k * 0.08, 0.38 + k * 0.08, 16.2, 16.8, k % 2 ? LINEN : 0xc9a070);
  }
  // sheets on a line behind the benches, hanging in folds
  tube([13.5, 2.95, 17.7], [26.5, 2.95, 17.7], 0.012, DARKSTEEL, 4);
  for (let i = 0; i < 6; i++) {
    const x0 = 15.2 + i * 1.85 - 0.65, drop = 1.45 + (i % 2) * 0.3, col = new THREE.Color(i % 3 === 1 ? 0xb4c2d6 : 0xd4cfc2), nx = 12;
    const at = (k, v) => { const s = k / nx, w = Math.sin(s * 17 + i * 1.3); return [x0 + s * 1.3 + Math.sin(s * 9 + i) * 0.04 * v, 2.95 - v * (drop + Math.sin(s * 7 + i) * 0.04), 17.7 + w * (0.025 + 0.07 * v)]; };
    const tone = (k) => col.clone().multiplyScalar(0.78 + 0.24 * Math.cos(k / nx * 17 + i * 1.3)).getHex();
    for (let k = 0; k < nx; k++) for (const [a, b] of [[0, 0.5], [0.5, 1]]) {
      K.tri(at(k, a), at(k + 1, a), at(k + 1, b), tone(k), tone(k + 1), tone(k + 1));
      K.tri(at(k, a), at(k + 1, b), at(k, b), tone(k), tone(k + 1), tone(k));
    }
  }
  // the laundry trolley (the last cover): a canvas bag in a steel frame on castors, heaped with linen
  {
    const x = 20, z = 5, top = [[x - 0.8, 1.15, z + 0.5], [x + 0.8, 1.15, z + 0.5], [x + 0.8, 1.15, z - 0.5], [x - 0.8, 1.15, z - 0.5]], low = [[x - 0.64, 0.3, z + 0.38], [x + 0.64, 0.3, z + 0.38], [x + 0.64, 0.3, z - 0.38], [x - 0.64, 0.3, z - 0.38]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      K.quad(low[i], low[j], top[j], top[i], CANVAS); tube(top[i], top[j], 0.03, CHROME); tube(low[i], top[i], 0.022, STEEL, 5);
      tube([low[i][0], 0.02, low[i][2]], low[i], 0.022, STEEL, 5); tube([low[i][0] - 0.03, 0.07, low[i][2]], [low[i][0] + 0.03, 0.07, low[i][2]], 0.07, RUBBER, 8);
    }
    const heap = (hx, hz, rx, rz, h, color) => { const n = 7; for (let k = 0; k < n; k++) { const at = (i) => { const a = i / n * Math.PI * 2; return [hx + Math.cos(a) * rx, 1.1 + 0.06 * Math.sin(i * 2.3), hz + Math.sin(a) * rz]; }; K.tri([hx + 0.04, 1.1 + h, hz], at(k + 1), at(k), color); } };
    heap(x - 0.3, z, 0.48, 0.42, 0.34, LINEN); heap(x + 0.32, z + 0.05, 0.45, 0.44, 0.24, 0xb8c0ce); heap(x + 0.05, z - 0.15, 0.35, 0.3, 0.42, 0xccc4b2);
  }
  // the fittings themselves: enamel shades on their flex, a bright disc under each
  for (const [x, y, z] of LAMPS) {
    tube([x, 4.2, z], [x, y + 0.12, z], 0.012, RUBBER, 4);
    for (let i = 0; i < 10; i++) {
      const pt = (r, k, h) => [x + Math.cos(k / 10 * Math.PI * 2) * r, h, z + Math.sin(k / 10 * Math.PI * 2) * r];
      K.quad(pt(0.34, i, y), pt(0.34, i + 1, y), pt(0.08, i + 1, y + 0.18), pt(0.08, i, y + 0.18), 0x2f4a42);
      K.tri([x, y + 0.01, z], pt(0.3, i, y + 0.01), pt(0.3, i + 1, y + 0.01), 0xfff0cc, 0xffd890, 0xffd890, true);
    }
  }

  const make = (kit, name, o) => { const m = new THREE.Mesh(kit.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o })); m.name = name; m.matrixAutoUpdate = false; return m; };
  return [make(K, 'Pentridge-laundry'), make(W, 'Pentridge-laundry-walls', { map: stoneMap })];
}

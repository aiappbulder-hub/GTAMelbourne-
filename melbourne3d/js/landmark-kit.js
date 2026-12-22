// Building blocks for the landmarks made in code (js/mcg.js, js/fed-square.js and the fronts in js/landmark-fronts.js):
// pieces placed on a wall by metres along it, up it and out of it, all merged into one mesh to a material, in two levels
// of detail (the far one in at most two or three draw calls). The materials are shared by every landmark; `uNight` (0 by day, 1 at
// night) lights the windows, lamps and signs, set once a frame by updateLandmarkKit().
import * as THREE from 'three/webgpu';
import { uniform, uv, vec3, vertexColor, texture, mix } from 'three/tsl';

export const uNight = uniform(0);
export function updateLandmarkKit(night) { uNight.value = night; }

export function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export const seeded = (n) => { let s = n; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

// Near-white pictures that the vertex colours tint; 4 m to the tile (the default uv).
function grain(g, w, h, r, n, a) { for (let i = 0; i < n; i++) { const v = r() < 0.5 ? 255 : 90; g.fillStyle = `rgba(${v},${v - 4},${v - 12},${r() * a})`; g.beginPath(); g.ellipse(r() * w, r() * h, 3 + r() * 46, 3 + r() * 30, r() * 3, 0, 7); g.fill(); } }
function ashlarTex() { // coursed stone, 0.5 m courses
  const r = seeded(17);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#aaa59a'; g.fillRect(0, 0, w, h);
    for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) {
      const x = i * 128 + (j % 2 ? 64 : 0), v = 214 + r() * 41;
      for (const q of i < 0 ? [x, x + 512] : [x]) { g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(q + 1.5, j * 64 + 1.5, 125, 61); }
    }
    grain(g, w, h, r, 700, 0.07);
  });
}
function concreteTex() { // panels with tie holes and rain marks
  const r = seeded(23);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#eeece7'; g.fillRect(0, 0, w, h); grain(g, w, h, r, 900, 0.045);
    g.fillStyle = 'rgba(70,66,60,.4)'; g.fillRect(0, 0, w, 2.5); g.fillRect(0, h / 2, w, 1.5); g.fillRect(0, 0, 2.5, h); g.fillRect(w / 2, 0, 1.5, h);
    for (let y = 64; y < h; y += 128) for (let x = 64; x < w; x += 128) { g.fillStyle = 'rgba(60,56,50,.45)'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    for (let i = 0; i < 60; i++) { const x = r() * w, y = r() * h * 0.6, l = 60 + r() * 260, k = g.createLinearGradient(0, y, 0, y + l), a = r() * 0.09; k.addColorStop(0, `rgba(50,46,40,${a})`); k.addColorStop(1, 'rgba(50,46,40,0)'); g.fillStyle = k; g.fillRect(x, y, 2 + r() * 14, l); }
  });
}
function seatTex() { // rows of tip-up seats on concrete treads: 8 seats x 6 rows
  const r = seeded(31);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7f8083'; g.fillRect(0, 0, w, h);
    const ch = h / 6, cw = w / 8;
    for (let j = 0; j < 6; j++) { g.fillStyle = '#a3a39f'; g.fillRect(0, j * ch, w, ch * 0.24); g.fillStyle = '#4c4d50'; g.fillRect(0, j * ch + ch * 0.24, w, 4); for (let i = 0; i < 8; i++) { const v = 205 + r() * 50; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.roundRect(i * cw + 5, j * ch + ch * 0.32, cw - 10, ch * 0.56, 9); g.fill(); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(i * cw + 5, j * ch + ch * 0.72, cw - 10, ch * 0.16); } }
  });
}

let mats = null;
/** stone | concrete | paint | metal | glass (uv.x: how brightly it is lit at night, uv.y: 0 warm .. 1 cool) | lamp (glows its own colour) | seats */
export function kitMaterials() {
  if (mats) return mats;
  const std = (o) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, ...o });
  const glass = std({ roughness: 0.14, metalness: 0.35 });
  glass.emissiveNode = mix(vec3(1.0, 0.66, 0.32), vec3(0.72, 0.86, 1.0), uv().y).mul(uv().x).mul(uNight.mul(0.95).add(0.05));
  const lamp = std({ roughness: 0.6 });
  lamp.emissiveNode = vertexColor().rgb.mul(uNight.mul(1.7).add(0.18));
  const seats = std({ map: seatTex(), roughness: 0.8 });
  seats.emissiveNode = vertexColor().rgb.mul(uNight.mul(0.22)); // (under the lights)
  const stone = std({ map: ashlarTex(), roughness: 0.88 });
  stone.emissiveNode = vertexColor().rgb.mul(vec3(1.0, 0.78, 0.5)).mul(uNight.mul(0.075)); // (floodlit after dark)
  const concrete = std({ map: concreteTex(), roughness: 0.9 });
  concrete.emissiveNode = vertexColor().rgb.mul(vec3(1.0, 0.86, 0.68)).mul(uNight.mul(0.05));
  mats = {
    stone, concrete, seats,
    paint: std({ roughness: 0.75 }), metal: std({ roughness: 0.42, metalness: 0.5 }), glass, lamp
  };
  for (const [k, m] of Object.entries(mats)) m.name = `kit_${k}`;
  return mats;
}
/** A pointed (Gothic) opening's outline, `w` wide, springing so that its head is an equilateral arch */
export function pointed(c, w, y0, y1, seg = 5) {
  const ys = y1 - w * 0.866, pts = [[c - w / 2, y0]];
  for (let i = 0; i <= seg; i++) { const a = Math.PI - (i / seg) * (Math.PI / 3); pts.push([c + w / 2 + Math.cos(a) * w, ys + Math.sin(a) * w]); }
  for (let i = 1; i <= seg; i++) { const a = Math.PI / 3 - (i / seg) * (Math.PI / 3); pts.push([c - w / 2 + Math.cos(a) * w, ys + Math.sin(a) * w]); }
  pts.push([c + w / 2, y0]);
  return pts;
}
/** A sheet of signs: its picture by day, glowing by itself at night */
export function signMaterial(tex) {
  const m = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.6 });
  m.emissiveNode = texture(tex, uv()).rgb.mul(uNight.mul(0.9).add(0.12));
  m.name = 'kit_sign';
  return m;
}

/** A wall's frame: from (ax, az) to (bx, bz), left to right as seen from outside; P(along, up, out) */
export function front(ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az) || 1e-6, ux = (bx - ax) / L, uz = (bz - az) / L, n = [-uz, 0, ux];
  return { L, n, u: [ux, 0, uz], P: (s, y, o = 0) => [ax + ux * s + n[0] * o, y, az + uz * s + n[2] * o], dir: (us, uy, uo) => [ux * us + n[0] * uo, uy, uz * us + n[2] * uo] };
}
/** The walls of a plan (any winding), each a front facing out */
export function planFronts(plan) {
  let A = 0;
  plan.forEach(([ax, az], i) => { const [bx, bz] = plan[(i + 1) % plan.length]; A += ax * bz - bx * az; });
  const p = A > 0 ? [...plan].reverse() : plan; // (x right, z down: a front's outside is on its left hand going a to b)
  return p.map(([ax, az], i) => { const [bx, bz] = p[(i + 1) % p.length]; return front(ax, az, bx, bz); });
}
/** An opening's outline, bottom left round to bottom right; its head rises `rise` (0: square) */
export function outline(c, w, y0, y1, rise = 0, seg = 10) {
  const h = w / 2, pts = [[c - h, y0], [c - h, y1 - rise]];
  if (rise > 0.01) { const R = (h * h + rise * rise) / (2 * rise), cy = y1 - R, a0 = Math.atan2(y1 - rise - cy, -h), a1 = Math.atan2(y1 - rise - cy, h); for (let i = 1; i < seg; i++) { const a = a0 + ((a1 - a0) * i) / seg; pts.push([c + Math.cos(a) * R, cy + Math.sin(a) * R]); } }
  pts.push([c + h, y1 - rise], [c + h, y0]);
  return pts;
}

const _c = new THREE.Color(), tones = new Map();
const rgb = (t) => { if (Array.isArray(t)) return t; let v = tones.get(t); if (!v) { _c.set(t); tones.set(t, (v = [_c.r, _c.g, _c.b])); } return v; };
export const shade = (t, k) => rgb(t).map((v) => v * k);

export class Kit {
  /** far: the plain level of detail: every opaque stuff goes into one mesh */
  constructor(far = false) { this.far = far; this.g = {}; }
  part(k) { if (this.far && k !== 'glass' && k !== 'lamp' && k !== 'sign') k = 'paint'; return (this.g[k] ||= { pos: [], nor: [], uv: [], col: [], idx: [] }); }
  /** a flat polygon (corners in order, convex), facing the side `n` points to; uv: pairs, or none for metres / 4 */
  poly(k, pts, n, tone, t = null) {
    const q = this.part(k), b = q.pos.length / 3, c = rgb(tone);
    let nx = 0, ny = 0, nz = 0; // (Newell: the true normal)
    for (let i = 0; i < pts.length; i++) { const a = pts[i], d = pts[(i + 1) % pts.length]; nx += (a[1] - d[1]) * (a[2] + d[2]); ny += (a[2] - d[2]) * (a[0] + d[0]); nz += (a[0] - d[0]) * (a[1] + d[1]); }
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    const s = nx * n[0] + ny * n[1] + nz * n[2] < 0 ? -1 : 1; nx *= s / l; ny *= s / l; nz *= s / l;
    const flat = Math.abs(ny) > 0.8, hl = Math.hypot(nx, nz) || 1, tx = nz / hl, tz = -nx / hl;
    pts.forEach((p, i) => {
      q.pos.push(p[0], p[1], p[2]); q.nor.push(nx, ny, nz); q.col.push(c[0], c[1], c[2]);
      if (t) { const e = Array.isArray(t[0]) ? t[i] : t; q.uv.push(e[0], e[1]); } else if (k === 'glass') q.uv.push(0, 0); else if (flat) q.uv.push(p[0] / 4, p[2] / 4); else q.uv.push((p[0] * tx + p[2] * tz) / 4, p[1] / 4);
    });
    for (let i = 1; i + 1 < pts.length; i++) q.idx.push(b, b + (s > 0 ? i : i + 1), b + (s > 0 ? i + 1 : i));
  }
  /** a box on a front: a..b along, y0..y1 up, i..o out; faces: front, bacK, Left, Right, Top, Bottom */
  block(k, F, a, b, y0, y1, i, o, tone, faces = 'flrtb', t = null) {
    const P = F.P, f = (c, p, n) => { if (faces.includes(c)) this.poly(k, p, n, tone, t); };
    f('f', [P(a, y0, o), P(b, y0, o), P(b, y1, o), P(a, y1, o)], F.n); f('k', [P(a, y0, i), P(b, y0, i), P(b, y1, i), P(a, y1, i)], F.dir(0, 0, -1));
    f('t', [P(a, y1, i), P(b, y1, i), P(b, y1, o), P(a, y1, o)], [0, 1, 0]); f('b', [P(a, y0, i), P(b, y0, i), P(b, y0, o), P(a, y0, o)], [0, -1, 0]);
    f('l', [P(a, y0, i), P(a, y0, o), P(a, y1, o), P(a, y1, i)], F.dir(-1, 0, 0)); f('r', [P(b, y0, i), P(b, y0, o), P(b, y1, o), P(b, y1, i)], F.dir(1, 0, 0));
  }
  /** a wall with openings cut in it (outlines [[along, up], ...]) */
  wall(k, F, a, b, y0, y1, holes, tone, o = 0) {
    if (!holes?.length) { this.poly(k, [F.P(a, y0, o), F.P(b, y0, o), F.P(b, y1, o), F.P(a, y1, o)], F.n, tone); return; }
    const V = (q) => new THREE.Vector2(q[0], q[1]), sh = new THREE.Shape([[a, y0], [b, y0], [b, y1], [a, y1]].map(V));
    for (const h of holes) sh.holes.push(new THREE.Path(h.map(V)));
    const { shape, holes: H } = sh.extractPoints(1), all = [...shape, ...H.flat()];
    for (const t of THREE.ShapeUtils.triangulateShape(shape, H)) this.poly(k, t.map((i) => F.P(all[i].x, all[i].y, o)), F.n, tone);
  }
  /** an opening's sides, from o back to i */
  reveal(k, F, pts, o, i, tone, sill = true) {
    for (let j = 0; j < pts.length - (sill ? 0 : 1); j++) { const a = pts[j], b = pts[(j + 1) % pts.length]; this.poly(k, [F.P(...a, o), F.P(...b, o), F.P(...b, i), F.P(...a, i)], F.dir(b[1] - a[1], a[0] - b[0], 0), tone); }
  }
  /** a flat fill of an outline */
  fill(k, F, pts, o, tone, t = null) { const n = pts.length, c = [0, 1].map((e) => pts.reduce((q, p) => q + p[e], 0) / n); for (let j = 0; j < n; j++) this.poly(k, [F.P(...c, o), F.P(...pts[j], o), F.P(...pts[(j + 1) % n], o)], F.n, tone, t); }
  /** a moulding round an opening: `w` wide, its face at o, back to i */
  band(k, F, pts, w, i, o, tone) {
    const cx = (pts[0][0] + pts[pts.length - 1][0]) / 2, N = pts.map((p, j) => { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; let nx = -ty / l, ny = tx / l; const m = Math.abs(nx) > 0.35 && Math.abs(ny) > 0.35 && pts.length < 6 ? Math.SQRT2 : 1; if ((p[0] - cx) * nx < -1e-6 && Math.abs(ny) < 0.5) { nx = -nx; } return [nx * m, ny * m]; });
    const out = pts.map((p, j) => [p[0] + N[j][0] * w, p[1] + N[j][1] * w]);
    for (let j = 0; j + 1 < pts.length; j++) { const a = pts[j], b = pts[j + 1], c = out[j + 1], d = out[j]; this.poly(k, [F.P(...a, o), F.P(...b, o), F.P(...c, o), F.P(...d, o)], F.n, tone); this.poly(k, [F.P(...d, i), F.P(...c, i), F.P(...c, o), F.P(...d, o)], F.dir(N[j][0], N[j][1], 0), tone); }
  }
  /** a square bar from A to B, w wide */
  beam(k, A, B, w, tone, h = w) {
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...d) || 1, u = d.map((v) => v / l);
    let sx = u[2], sz = -u[0]; const m = Math.hypot(sx, sz); if (m < 1e-3) { sx = 1; sz = 0; } else { sx /= m; sz /= m; }
    const s = [sx, 0, sz], t = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]];
    const Q = (p, a, b) => [0, 1, 2].map((i) => p[i] + s[i] * a * w / 2 + t[i] * b * h / 2);
    for (const [a, b, c, e, n] of [[1, -1, 1, 1, s], [-1, -1, -1, 1, s.map((v) => -v)], [-1, 1, 1, 1, t], [-1, -1, 1, -1, t.map((v) => -v)]]) this.poly(k, [Q(A, a, b), Q(B, a, b), Q(B, c, e), Q(A, c, e)], n, tone);
  }
  /** rings [[radius, y], ...] bottom to top round (x, z) */
  lathe(k, x, z, prof, tone, seg = 12) {
    const q = this.part(k), c = rgb(tone);
    if (this.far) seg = Math.min(seg, 7);
    for (let j = 0; j + 1 < prof.length; j++) {
      const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], l = Math.hypot(r0 - r1, y1 - y0) || 1, ny = (r0 - r1) / l, nh = (y1 - y0) / l, b = q.pos.length / 3;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); for (const [r, y] of [prof[j], prof[j + 1]]) { q.pos.push(x + ca * r, y, z + sa * r); q.nor.push(ca * nh, ny, sa * nh); q.uv.push(k === 'glass' ? 0 : (i / seg) * r0 * 1.57, k === 'glass' ? 0 : y / 4); q.col.push(c[0], c[1], c[2]); } }
      for (let i = 0; i < seg; i++) { const a = b + i * 2; q.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  /** a level plan filled at height y */
  plate(k, plan, y, tone, up = 1) {
    const V = plan.map((p) => new THREE.Vector2(p[0], p[1]));
    for (const t of THREE.ShapeUtils.triangulateShape(V, [])) this.poly(k, t.map((i) => [plan[i][0], typeof y === 'function' ? y(...plan[i]) : y, plan[i][1]]), [0, up, 0], tone);
  }
  meshes(sign, shadow = true) {
    const M = kitMaterials(), out = new THREE.Group();
    this.tris = 0;
    for (const [k, q] of Object.entries(this.g)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
      if (k !== 'sign') g.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3));
      g.setIndex(q.idx);
      const m = new THREE.Mesh(g, k === 'sign' ? sign : M[k]);
      m.name = k; m.receiveShadow = !this.far; m.castShadow = shadow && !this.far && k !== 'lamp' && k !== 'sign' && k !== 'glass' || (shadow && this.far && k === 'paint');
      this.tris += q.idx.length / 3;
      out.add(m);
    }
    return out;
  }
}

/** draw(kit) twice, near and far, on a LOD at (x, y, z); the geometry is relative to that point */
export function buildLod(group, name, [x, y, z], far, draw, sign = null) {
  const lod = new THREE.LOD(), stats = {};
  lod.name = name;
  for (const f of [false, true]) { const K = new Kit(f); draw(K); const m = K.meshes(sign); stats[f ? 'far' : 'near'] = { calls: m.children.length, tris: K.tris }; lod.addLevel(m, f ? far : 0); }
  lod.position.set(x, y, z);
  lod.userData.stats = stats;
  group.add(lod);
  return lod;
}

/** a collider standing on a plan [[x, z], ...] (world) */
export function planCollider(plan, minY, maxY, landmark, extra = {}) {
  const xs = plan.map((p) => p[0]), zs = plan.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY, groundY: minY, maxY, landmark, polygon: { outer: plan.map(([a, b]) => ({ x: a, z: b })), holes: [] }, ...extra };
}

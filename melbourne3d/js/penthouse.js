import * as THREE from 'three/webgpu';
import { attribute, mix, uniform, texture, vec3, vec4, uv } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeBuilder, signTexture } from './interiors.js';
import { makeSwingDoor, makeSlideDoor } from './door-scene.js';

// The Eureka penthouse: a two-level luxury apartment at the top of Eureka Tower (Southbank), 268 m up, walked into from
// the tower's lobby doors on Riverside Quay. Unlike the Quiet Room and Crown Casino (sealed rooms hung far above the map)
// it stands where it really is, inside the top of the tower, so its floor-to-ceiling glass looks out over the real city,
// the Yarra and the bay, by day and by night.
//
//  - The shell (floors, walls, ceilings, stair, cove lights) is built here in code, with its light baked into the vertex
//    colours twice, once for daylight and once for the lamps after dark; the material mixes the two with the night.
//  - The furniture was modelled with Forma (tools/forma/penthouse/*.forma, assets/penthouse/*.glb), merged here by
//    material into one mesh per material; it is lit by the sun and sky, and given a warm glow after dark.
//  - While the player is inside, the tower's own model (js/melbourne-landmarks.js) is swapped for a copy cut off under the
//    penthouse floor, so its walls don't stand in the glass. The tower's collider is cut the same way for good: its
//    solid stops under the floor and starts again over the roof, and the penthouse's walls fill the gap.
//  - Ground: controllerManager.extraGround, layered (the living floor, the sunken lounge, the stair, the mezzanine), only
//    while the player is inside. Walls, glass, balustrades and furniture: AABB colliders with their own heights.
//  - Camera: main.js calls postCamera() after the follow camera, which pulls the camera in front of the first wall,
//    glass or slab between it and the player's head.
//  - Getting there: F (or E) at the lobby doors on Riverside Quay rides the lift up (a fade with the floors counting);
//    F at the lift doors inside rides it down. While inside: body.in-room (no guns, no cars, the police called off).

const BASE = new URL('../assets/penthouse/', import.meta.url).href;
const RISE = 268; // the penthouse floor over the tower's base (real Eureka: levels 87-88; the Skydeck is at 285 m)
const H = 7.4; // the double-height living room's ceiling
const MS = 3.4, MZ = 3.7; // the mezzanine slab's underside and its floor
const XA = -394, XB = -369, ZA = 584, ZB = 610; // the glass box
const MZZ = 598; // the mezzanine's edge (it covers z > MZZ)
const TX0 = -401, TZ0 = 586, TZ1 = 608; // the terrace, west of the glass (x TX0..XA)
const CORE = { x0: -373, x1: -369, z0: 600, z1: 605 }; // the lift core
const LIFT = { x: -373, z: 602.5 }; // the lift doors (on the core's west face)
const ARRIVE = { x: -374.4, z: 602.5, heading: -Math.PI / 2 };
const STAIR = { x0: -375.4, x1: -374.0, z0: 590.6, z1: 597.8 }; // rises to the south, to the mezzanine
const LOUNGE = { x0: -392.6, x1: -383.4, z0: 586.0, z1: 595.6, d: 0.35 }; // the sunken lounge
const TDOOR = { z0: 596.5, z1: 598.5 }; // the terrace door in the west glass
const POOL = { x0: -400.2, x1: -396.8, z0: 596, z1: 604 };
// the lobby doors: on the tower's north face (Riverside Quay), facing the river
const TOWER = { x0: -406.2, x1: -356.2, z0: 576.3, z1: 618.3 };
const LOBBY = { x: -381.2, z: TOWER.z0 };
const STAND_OUT = { x: LOBBY.x, z: LOBBY.z - 3.2, heading: Math.PI };
const REACH_OUT = 3.2, REACH_IN = 2.0, FADE = 0.35, RIDE = 1.7;

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ---- the lamps (local y over the floor): baked into the shell's night colours ------------------------------------------
const WARM = [1.0, 0.76, 0.46], SOFT = [1.0, 0.84, 0.62];
function lampList() {
  const L = [];
  const add = (x, y, z, c, i, r) => L.push({ x, y, z, c, i, r });
  for (const x of [-382.3, -381, -379.7]) add(x, 1.7, 606, WARM, 1.1, 4.2); // the island pendants
  for (const z of [588.4, 589.6, 590.8]) add(-379.2, 2.0, z, WARM, 0.9, 5.5); // the dining pendant
  add(-390.1, 1.25, 590.5, WARM, 1.3, 5.5); // the arc lamp over the sofa
  add(-388, 1.4, 595.0, [0.55, 0.7, 1.0], 0.5, 4); // the TV
  add(-390, 1.8, 602.4, [1.0, 0.66, 0.32], 1.3, 4.5); // the back bar
  for (const z of [604.0, 607.2]) add(-385.95, MZ + 1.0, z, WARM, 1.2, 4.2); // the bedside lamps
  for (const x of [-376.6, -375.4]) add(x, MZ + 1.65, 601.8, SOFT, 0.9, 3.2); // the vanity mirrors
  for (const x of [-385, -381]) add(x, MZ + 1.95, 606, SOFT, 0.7, 3); // the robe strips
  add(-371, MZ + 2.4, 606.6, SOFT, 0.7, 3.5); // the shower
  add(-398.5, -0.1, 600, [0.35, 0.85, 1.0], 1.4, 4.5); // the pool, lit from inside
  for (const z of [589, 595, 606]) add(-394.3, 2.6, z, SOFT, 0.5, 4); // terrace wall lights
  // cove light round both ceilings, and downlights
  for (let x = XA + 1.5; x < XB; x += 3) for (const z of [ZA + 0.6, ZB - 0.6]) add(x, H - 0.5, z, SOFT, 0.45, 5);
  for (let z = ZA + 1.5; z < ZB; z += 3) for (const x of [XA + 0.6, XB - 0.6]) add(x, H - 0.5, z, SOFT, 0.45, 5);
  for (let x = XA + 2; x < XB - 1; x += 3.2) for (let z = MZZ + 1.6; z < ZB; z += 3.2) add(x, MS - 0.1, z, SOFT, 0.55, 3.8);
  for (let x = XA + 3; x < XB - 1; x += 4.5) for (let z = ZA + 3; z < MZZ; z += 4.5) add(x, H - 0.1, z, SOFT, 0.35, 7);
  return L;
}

// ---- canvas textures --------------------------------------------------------------------------------------------------
function canvasTex(w, h, draw, repeat = true) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
// warm oak planks, 8 across a 2.4 m tile (laid along x)
const oakTex = () => canvasTex(1024, 1024, (g, w, h) => {
  const n = 8, ph = h / n;
  for (let j = 0; j < n; j++) {
    let x = -rnd() * w;
    while (x < w) {
      const len = w * (0.45 + rnd() * 0.5), t = 0.82 + rnd() * 0.3;
      g.fillStyle = `rgb(${Math.round(188 * t)},${Math.round(150 * t)},${Math.round(112 * t)})`;
      g.fillRect(x, j * ph, len, ph);
      g.globalAlpha = 0.18;
      for (let k = 0; k < 16; k++) { // the grain
        g.strokeStyle = rnd() < 0.5 ? '#5a3a1e' : '#e6c08a';
        g.lineWidth = 0.6 + rnd() * 1.6;
        const y0 = j * ph + rnd() * ph;
        g.beginPath(); g.moveTo(x, y0);
        g.bezierCurveTo(x + len * 0.3, y0 + (rnd() - 0.5) * 10, x + len * 0.7, y0 + (rnd() - 0.5) * 10, x + len, y0 + (rnd() - 0.5) * 6);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(40,24,12,0.55)'; g.fillRect(x, j * ph, 2, ph);
      x += len;
    }
    g.fillStyle = 'rgba(40,24,12,0.5)'; g.fillRect(0, j * ph, w, 2);
  }
});
// white marble with soft grey veins
const marbleTex = (base = '#ebe8e2', vein = 'rgba(110,110,118,', s = 11) => canvasTex(1024, 1024, (g, w, h) => {
  seed = s;
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 26; k++) {
    g.strokeStyle = vein + (0.08 + rnd() * 0.3) + ')';
    g.lineWidth = 0.5 + rnd() * 3;
    let x = rnd() * w, y = rnd() * h;
    g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < 6; i++) { const nx = x + (rnd() - 0.3) * 300, ny = y + (rnd() - 0.5) * 200; g.quadraticCurveTo((x + nx) / 2 + (rnd() - 0.5) * 80, (y + ny) / 2 + (rnd() - 0.5) * 80, nx, ny); x = nx; y = ny; }
    g.stroke();
  }
});
// terrace pavers: pale stone in 600 mm squares (a 2.4 m tile)
const paverTex = () => canvasTex(512, 512, (g, w) => {
  const n = 4, s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const t = 0.9 + rnd() * 0.12;
    g.fillStyle = `rgb(${Math.round(196 * t)},${Math.round(190 * t)},${Math.round(180 * t)})`;
    g.fillRect(i * s, j * s, s, s);
    g.fillStyle = 'rgba(80,76,70,0.5)'; g.fillRect(i * s, j * s, s, 2); g.fillRect(i * s, j * s, 2, s);
  }
});
// the lounge rug: a wool rug in stone and charcoal with a rust band
const rugTex = () => canvasTex(1024, 820, (g, w, h) => {
  g.fillStyle = '#b9b0a2'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(90,84,76,0.08)' : 'rgba(240,232,220,0.08)'; g.fillRect(rnd() * w, rnd() * h, 3, 3); }
  g.strokeStyle = '#3a3633'; g.lineWidth = 26; g.strokeRect(40, 40, w - 80, h - 80);
  g.strokeStyle = '#9a5634'; g.lineWidth = 8; g.strokeRect(82, 82, w - 164, h - 164);
  g.fillStyle = 'rgba(58,54,51,0.5)';
  g.beginPath(); g.ellipse(w * 0.66, h * 0.4, 170, 120, 0.4, 0, Math.PI * 2); g.fill();
}, false);
// three abstract paintings
const artTex = (k) => canvasTex(768, 512, (g, w, h) => {
  seed = 31 + k * 17;
  const pal = [['#efe6d6', '#c6773f', '#2b3640', '#d9b47a', '#7b8f86'], ['#1f2a33', '#e4c48c', '#b24d2c', '#f3efe7', '#5e7c8a'], ['#e9e1d3', '#22303a', '#9aa69a', '#c79a52', '#a4452a']][k];
  g.fillStyle = pal[0]; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 7; i++) {
    g.fillStyle = pal[1 + (i % 4)]; g.globalAlpha = 0.75 + rnd() * 0.25;
    const x = rnd() * w, y = rnd() * h, r = 50 + rnd() * 200;
    if (i % 3 === 0) { g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.fill(); }
    else if (i % 3 === 1) g.fillRect(x - r, y - r * 0.3, r * 2, r * 0.6);
    else { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y + r); g.lineTo(x - r * 0.8, y + r * 0.6); g.fill(); }
  }
  g.globalAlpha = 1;
  g.strokeStyle = pal[2]; g.lineWidth = 6; g.beginPath(); g.moveTo(w * 0.1, h * 0.8); g.bezierCurveTo(w * 0.4, h * 0.2, w * 0.6, h * 0.9, w * 0.92, h * 0.25); g.stroke();
}, false);
// the TV: the footy on, from the top deck of the MCG
const tvTex = () => canvasTex(1024, 576, (g, w, h) => {
  const sky = g.createLinearGradient(0, 0, 0, h * 0.35); sky.addColorStop(0, '#24486e'); sky.addColorStop(1, '#5f86a8');
  g.fillStyle = sky; g.fillRect(0, 0, w, h * 0.35);
  g.fillStyle = '#3a3f48'; g.fillRect(0, h * 0.25, w, h * 0.14); // the far stand
  for (let i = 0; i < 1400; i++) { g.fillStyle = ['#c9c2b8', '#1d3c78', '#7a1220', '#e0e0e0'][i % 4]; g.fillRect(Math.random() * w, h * 0.26 + Math.random() * h * 0.12, 2, 2); }
  const grass = g.createLinearGradient(0, h * 0.38, 0, h); grass.addColorStop(0, '#2f7a32'); grass.addColorStop(1, '#4aa044');
  g.fillStyle = grass; g.fillRect(0, h * 0.38, w, h * 0.62);
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'; g.fillRect(i * w / 8, h * 0.38, w / 8, h); }
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 3; g.beginPath(); g.ellipse(w / 2, h * 0.7, 120, 50, 0, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 14; i++) { const x = 120 + Math.random() * (w - 240), y = h * 0.45 + Math.random() * h * 0.45; g.fillStyle = i % 2 ? '#0b2a5a' : '#f2f2f2'; g.fillRect(x, y - 22, 9, 22); g.fillStyle = '#e8c39e'; g.fillRect(x + 1, y - 28, 7, 7); }
  g.fillStyle = 'rgba(8,12,20,0.82)'; g.fillRect(40, 36, 330, 46);
  g.fillStyle = '#fff'; g.font = '700 26px Inter, Arial, sans-serif'; g.fillText('MEL  8.11.59   v   COL  7.9.51', 54, 68);
  g.fillStyle = '#ffd23f'; g.fillRect(370, 36, 70, 46); g.fillStyle = '#111'; g.fillText('Q3', 386, 68);
}, false);

// ---- the shell builder: boxes and quads with two baked light sets ------------------------------------------------------
function makeShell(lights, occ, tile = 0) {
  const pos = [], nor = [], col = [], lday = [], lnight = [], uvs = [], idx = [];
  function lit(x, y, z, nx, ny, nz) {
    // night: a little sky glow through the glass, and the lamps
    let r = 0.045, g = 0.05, b = 0.065;
    for (const L of lights) {
      const dx = L.x - x, dy = L.y - y, dz = L.z - z, d = Math.hypot(dx, dy, dz);
      if (d >= L.r) continue;
      let f = 1 - d / L.r; f *= f;
      const lam = Math.max(0, (nx * dx + ny * dy + nz * dz) / (d || 1)) * 0.8 + 0.2;
      const k = L.i * f * lam * 2.0;
      r += L.c[0] * k; g += L.c[1] * k; b += L.c[2] * k;
    }
    // day: the sky through the glass all round: brightest by it, darker deep under the mezzanine and on ceilings
    const inside = x > XA && x < XB && z > ZA && z < ZB;
    const edge = inside ? Math.min(x - XA, XB - x, z - ZA, ZB - z) : 0;
    let d = 0.84 + 0.3 * Math.exp(-edge / 3.5);
    if (ny < -0.5) d *= 0.8;
    if (inside && z > MZZ && y < MS + 0.01) d *= 0.82 + 0.18 * Math.exp(-(ZB - z) / 2.5) ;
    if (ny > 0.5) d *= 1.04;
    // corners and under the furniture
    let ao = 1;
    if (inside) {
      const wall = Math.min(x - XA, XB - x, z - ZA, ZB - z, Math.abs(x - CORE.x0) + (z > CORE.z0 && z < CORE.z1 ? 0 : 9));
      ao *= 0.78 + 0.22 * clamp01(wall / 0.8);
    }
    if (ny > 0.5) for (const o of occ) if (x > o.x0 - 0.25 && x < o.x1 + 0.25 && z > o.z0 - 0.25 && z < o.z1 + 0.25 && Math.abs(y - o.y) < 0.2) { ao *= 0.6; break; }
    return [[d * 0.98 * ao, d * 0.99 * ao, d * ao], [r * ao, g * ao, b * ao]];
  }
  function grid(o, u, v, nu, nv, n, color, emit) {
    const base = pos.length / 3;
    const flip = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] < 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv;
      const x = o[0] + u[0] * s + v[0] * t, y = o[1] + u[1] * s + v[1] * t, z = o[2] + u[2] * s + v[2] * t;
      const alb = typeof color === 'function' ? color(x, y, z) : color;
      let D, N;
      if (emit) { D = [emit[0], emit[0], emit[0]]; N = [emit[1], emit[1], emit[1]]; } else [D, N] = lit(x, y, z, n[0], n[1], n[2]);
      pos.push(x, y, z); nor.push(n[0], n[1], n[2]); col.push(alb[0], alb[1], alb[2]);
      lday.push(D[0], D[1], D[2]); lnight.push(N[0], N[1], N[2]);
      if (tile) {
        const a = Math.abs(n[0]) > 0.5 ? [z, y] : Math.abs(n[2]) > 0.5 ? [x, y] : [x, z];
        uvs.push(a[0] / tile, a[1] / tile);
      } else uvs.push(s, 1 - t);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const cells = (len, step) => Math.max(1, Math.round(Math.abs(len) / step));
  return {
    box(a, b, color, { emit = null, step = 0.8, faces = '+x-x+y-y+z-z' } = {}) {
      const [ax, ay, az] = a, [bx, by, bz] = b, dx = bx - ax, dy = by - ay, dz = bz - az;
      const nx = cells(dx, step), ny = cells(dy, step), nz = cells(dz, step);
      if (faces.includes('+x')) grid([bx, ay, az], [0, 0, dz], [0, dy, 0], nz, ny, [1, 0, 0], color, emit);
      if (faces.includes('-x')) grid([ax, ay, az], [0, 0, dz], [0, dy, 0], nz, ny, [-1, 0, 0], color, emit);
      if (faces.includes('+y')) grid([ax, by, az], [dx, 0, 0], [0, 0, dz], nx, nz, [0, 1, 0], color, emit);
      if (faces.includes('-y')) grid([ax, ay, az], [dx, 0, 0], [0, 0, dz], nx, nz, [0, -1, 0], color, emit);
      if (faces.includes('+z')) grid([ax, ay, bz], [dx, 0, 0], [0, dy, 0], nx, ny, [0, 0, 1], color, emit);
      if (faces.includes('-z')) grid([ax, ay, az], [dx, 0, 0], [0, dy, 0], nx, ny, [0, 0, -1], color, emit);
    },
    // one flat quad from o along u and v, facing n (single cell: textures run 0..1 over it unless the shell tiles)
    quad(o, u, v, n, color, { emit = null, nu = 1, nv = 1 } = {}) { grid(o, u, v, nu, nv, n, color, emit); },
    // a square bar from p to q (a handrail, a stringer)
    beam(p, q, w, color, opt = {}) {
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d);
      const t = d.map((k) => k / L);
      let s = [t[2], 0, -t[0]]; const sl = Math.hypot(...s) || 1; s = s.map((k) => k / sl);
      const up = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]];
      const hw = w / 2;
      for (const [a, b] of [[s, up], [up, s.map((k) => -k)], [s.map((k) => -k), up.map((k) => -k)], [up.map((k) => -k), s]]) {
        const o = [p[0] + (a[0] - b[0]) * hw, p[1] + (a[1] - b[1]) * hw, p[2] + (a[2] - b[2]) * hw];
        grid(o, d, [b[0] * w, b[1] * w, b[2] * w], cells(L, 1.5), 1, a, color, opt.emit || null);
      }
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('lday', new THREE.Float32BufferAttribute(lday, 3));
      g.setAttribute('lnight', new THREE.Float32BufferAttribute(lnight, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    },
    get verts() { return pos.length / 3; }
  };
}

// ---- where the furniture goes: [model, x, local y, z, yaw] (Forma's -y, a model's front, faces +z at yaw 0) -----------
const R = Math.PI, Q = Math.PI / 2;
const PLACE = {
  sofa: [[-388, -LOUNGE.d, 590.2, 0]],
  'coffee-table': [[-388, -LOUNGE.d, 590.95, 0]],
  tv: [[-388, -LOUNGE.d, 595.35, R]],
  'arc-lamp': [[-391.75, -LOUNGE.d, 590.5, 0]],
  'dining-table': [[-379.2, 0, 589.6, Q]],
  'dining-chair': [[-380.15, 0, 588.6, Q], [-380.15, 0, 589.6, Q], [-380.15, 0, 590.6, Q], [-378.25, 0, 588.6, -Q], [-378.25, 0, 589.6, -Q], [-378.25, 0, 590.6, -Q], [-379.2, 0, 587.6, 0], [-379.2, 0, 591.6, R]],
  'linear-pendant': [[-379.2, H, 589.6, Q]],
  island: [[-381, 0, 606, R]],
  'bar-stool': [[-382.5, 0, 605.0, 0], [-381.5, 0, 605.0, 0], [-380.5, 0, 605.0, 0], [-379.5, 0, 605.0, 0], [-391.1, 0, 600.35, 0], [-390, 0, 600.35, 0], [-388.9, 0, 600.35, 0]],
  pendant: [[-382.3, MS, 606, 0], [-381, MS, 606, 0], [-379.7, MS, 606, 0]],
  'kitchen-wall': [[-381, 0, 609.35, R]],
  bar: [[-390, 0, 601.2, R]],
  armchair: [[-372.2, 0, 586.3, R], [-370.3, 0, 586.3, R], [-392.6, 0, 605.6, -Q], [-392.6, 0, 607.6, -Q], [-392.4, MZ, 608.9, -Q + 0.5]],
  tree: [[-393.2, 0, 584.9, 0], [-369.9, 0, 588.6, 1], [-385.3, 0, 597.1, 2], [-393.2, 0, 609.2, 3], [-400.3, 0, 592.6, 4], [-393.2, MZ, 602.0, 5], [-369.9, MZ, 599.2, 2]],
  plant: [[-393.4, 0, 599.4, 0], [-372, 0, 597.4, 1], [-400.4, 0, 587.0, 2], [-400.4, 0, 606.9, 3], [-395.0, 0, 607.3, 4], [-379.6, MZ, 609.4, 5], [-386.5, 0, 609.2, 1], [-376.2, 0, 609.2, 2]],
  lounger: [[-397.8, 0, 589.0, -Q], [-397.8, 0, 590.6, -Q]],
  bed: [[-387.85, MZ, 605.6, -Q]],
  robe: [[-385.0, MZ, 605.7, Q], [-381.0, MZ, 605.7, -Q]],
  bath: [[-375.6, MZ, 608.7, 0]],
  vanity: [[-376.0, MZ, 601.6, 0]]
};
// the solids (x0, z0, x1, z1, local y0, y1): colliders and the darker floor under them
const SOLIDS = [
  [-390.3, 588.5, -385.7, 590.3, -LOUNGE.d, 0.5], [-390.3, 588.5, -389.1, 591.85, -LOUNGE.d, 0.5], [-386.9, 588.5, -385.7, 591.85, -LOUNGE.d, 0.5], // the sofa
  [-388.85, 590.48, -387.15, 591.42, -LOUNGE.d, 0.1], // the coffee table
  [-389.85, 595.1, -386.15, 595.65, -LOUNGE.d, 0.4], // the TV credenza
  [-391.95, 590.3, -391.55, 590.7, -LOUNGE.d, 1.9], // the arc lamp's base
  [-380.45, 587.4, -377.95, 591.8, 0, 0.9], // the dining table and chairs
  [-383.05, 605.4, -378.95, 606.6, 0, 0.96], // the island
  [-384.0, 609.0, -378.0, 610, 0, 2.6], // the kitchen wall
  [-391.55, 600.85, -388.45, 601.55, 0, 1.1], [-391.5, 602.25, -388.5, 602.85, 0, 2.5], // the bar and back bar
  [-373.65, 585.75, -369.4, 586.85, 0, 0.8], [-393.1, 605.1, -392.1, 608.1, 0, 0.8], // armchairs
  [-386.95, 602.95, -385.5, 608.25, MZ, 1.0], [-390.2, 604.45, -385.5, 606.75, MZ, 0.75], // the bed and bedside tables
  [-385.3, 603.85, -384.7, 607.55, MZ, 2.4], [-381.3, 603.85, -380.7, 607.55, MZ, 2.4], // the robes
  [-376.55, 608.25, -374.55, 609.15, MZ, 0.6], [-377.15, 601.3, -374.85, 601.9, MZ, 0.9], // the bath, the vanity
  [-399.0, 588.55, -396.6, 591.05, 0, 0.5], // the loungers
  [POOL.x0, POOL.z0, POOL.x1, POOL.z1, 0, 0.45]
];
for (const n of ['tree', 'plant']) for (const [x, y, z] of PLACE[n]) SOLIDS.push([x - 0.32, z - 0.32, x + 0.32, z + 0.32, y, 1.4]);

export function createPenthouse({ scene, controllerManager, cameraSystem, lightingSystem = null, doorScene = null }) {
  const cm = controllerManager;
  const ref = { missionSystem: null, wanted: null };
  let inside = false;

  // the tower: its collider gives its base; cut it under the floor and over the roof
  const towerCol = cm.colliders.find((c) => c.landmark === 'eureka');
  const base = towerCol ? towerCol.maxY - 297 : (cm.getGroundHeight(LOBBY.x, LOBBY.z - 3, 'person') ?? 2);
  const Y = base + RISE;
  if (towerCol) {
    const top = towerCol.maxY;
    towerCol.maxY = Y - 0.6;
    const hi = { ...towerCol, minY: Y + H + 1.0, groundY: undefined, maxY: top };
    delete hi._order; delete hi._seen;
    cm.colliders.push(hi);
  }

  // ---- the shell -----------------------------------------------------------------------------------------------------
  const lights = lampList();
  const occ = [...SOLIDS.map(([x0, z0, x1, z1, y0]) => ({ x0, z0, x1, z1, y: y0 }))];
  const plain = makeShell(lights, occ), oakB = makeShell(lights, occ, 1.8), marbleB = makeShell(lights, occ, 2.4), paverB = makeShell(lights, occ, 2.4), darkB = makeShell(lights, occ, 2.4);
  const WHITE = C(0xf1eee8), CHAR = C(0x2a2a2c), BLACK = C(0x0c0c0d), BRASS = C(0xc49a52), STONE = C(0x3a3836), TINT = [1, 1, 1];
  const GOLD = C(0xc8932e);
  const E_LAMP = [1.0, 2.2]; // an emitter: its brightness by day, by night
  // floors: oak on both levels, the lounge sunk 0.35 m with a step round it
  const LD = LOUNGE.d;
  oakB.box([XA, -0.3, ZA], [XB, 0, LOUNGE.z0], TINT, { faces: '+y', step: 1.2 });
  oakB.box([XA, -0.3, LOUNGE.z1], [XB, 0, ZB], TINT, { faces: '+y', step: 1.2 });
  oakB.box([XA, -0.3, LOUNGE.z0], [LOUNGE.x0, 0, LOUNGE.z1], TINT, { faces: '+y', step: 1.2 });
  oakB.box([LOUNGE.x1, -0.3, LOUNGE.z0], [XB, 0, LOUNGE.z1], TINT, { faces: '+y', step: 1.2 });
  oakB.box([LOUNGE.x0, -LD - 0.3, LOUNGE.z0], [LOUNGE.x1, -LD, LOUNGE.z1], TINT, { faces: '+y', step: 1.0 });
  // (the lounge's sides: inward faces)
  plain.quad([LOUNGE.x0, -LD, LOUNGE.z0], [0, 0, LOUNGE.z1 - LOUNGE.z0], [0, LD, 0], [1, 0, 0], C(0x8a7a66), { nu: 6 });
  plain.quad([LOUNGE.x1, -LD, LOUNGE.z0], [0, 0, LOUNGE.z1 - LOUNGE.z0], [0, LD, 0], [-1, 0, 0], C(0x8a7a66), { nu: 6 });
  plain.quad([LOUNGE.x0, -LD, LOUNGE.z0], [LOUNGE.x1 - LOUNGE.x0, 0, 0], [0, LD, 0], [0, 0, 1], C(0x8a7a66), { nu: 6 });
  // a lit strip under the lounge's lip
  plain.box([LOUNGE.x0, -0.06, LOUNGE.z0 - 0.02], [LOUNGE.x1, -0.02, LOUNGE.z0], C(0xffd9a0), { emit: [0.3, 1.8], faces: '+z', step: 2 });
  // the mezzanine: its slab, oak on top, a white fascia with a light line, a white ceiling under it
  oakB.box([XA, MS, MZZ], [XB, MZ, ZB], TINT, { faces: '+y', step: 1.2 });
  oakB.box([XA, MS, MZZ], [XB, MZ, ZB], [0.86, 0.84, 0.8], { faces: '-y', step: 1.2 }); // (an oak ceiling under it)
  plain.box([XA, MS, MZZ - 0.02], [XB, MZ, MZZ], WHITE, { faces: '-z', step: 1.5 });
  plain.box([XA, MS - 0.03, MZZ + 0.05], [XB, MS, MZZ + 0.12], C(0xffe2b0), { emit: [0.4, 2.0], faces: '-y', step: 3 });
  // downlights under the mezzanine and in the high ceiling
  for (let x = XA + 2; x < XB - 1; x += 3.2) for (let z = MZZ + 1.6; z < ZB; z += 3.2) plain.box([x - 0.08, MS - 0.01, z - 0.08], [x + 0.08, MS, z + 0.08], C(0xfff1d6), { emit: E_LAMP, faces: '-y', step: 1 });
  for (let x = XA + 3; x < XB - 1; x += 4.5) for (let z = ZA + 3; z < MZZ; z += 4.5) plain.box([x - 0.09, H - 0.01, z - 0.09], [x + 0.09, H, z + 0.09], C(0xfff1d6), { emit: E_LAMP, faces: '-y', step: 1 });
  // the high ceiling, with a cove of light all round: a dropped band with a glowing slot behind it
  plain.box([XA, H, ZA], [XB, H + 0.3, ZB], WHITE, { faces: '-y', step: 2 });
  for (const [a, b, f] of [[[XA, H - 0.45, ZA + 0.45], [XB, H - 0.12, ZA + 0.5], '-y+z'], [[XA, H - 0.45, ZB - 0.5], [XB, H - 0.12, ZB - 0.45], '-y-z'],
    [[XA + 0.45, H - 0.45, ZA], [XA + 0.5, H - 0.12, ZB], '-y+x'], [[XB - 0.5, H - 0.45, ZA], [XB - 0.45, H - 0.12, ZB], '-y-x']]) plain.box(a, b, WHITE, { faces: f, step: 2 });
  for (const [a, b, f] of [[[XA, H - 0.12, ZA + 0.05], [XB, H, ZA + 0.45], '-y'], [[XA, H - 0.12, ZB - 0.45], [XB, H, ZB - 0.05], '-y'],
    [[XA + 0.05, H - 0.12, ZA], [XA + 0.45, H, ZB], '-y'], [[XB - 0.45, H - 0.12, ZA], [XB - 0.05, H, ZB], '-y']]) plain.box(a, b, C(0xffdcaa), { emit: [0.55, 1.7], faces: f, step: 3 });
  // the glass: black mullions every 2.5 m, a sill, and the slab line at the mezzanine; the glass itself is its own mesh
  const glassB = makeShell([], []);
  const glassWall = (ax, az, bx, bz, y0, y1, n) => glassB.quad([ax, y0, az], [bx - ax, 0, bz - az], [0, y1 - y0, 0], n, [1, 1, 1], { emit: [1, 1] });
  const mull = (x, z, y0, y1, alongX) => plain.box(alongX ? [x - 0.03, y0, z - 0.06] : [x - 0.06, y0, z - 0.03], alongX ? [x + 0.03, y1, z + 0.06] : [x + 0.06, y1, z + 0.03], BLACK, { step: 3 });
  glassWall(XA, ZA, XB, ZA, 0, H, [0, 0, 1]);
  glassWall(XA, ZB, -384.2, ZB, 0, H, [0, 0, -1]); glassWall(-377.8, ZB, XB, ZB, 0, H, [0, 0, -1]); glassWall(-384.2, ZB, -377.8, ZB, 2.7, H, [0, 0, -1]);
  glassWall(XB, ZA, XB, CORE.z0, 0, H, [-1, 0, 0]); glassWall(XB, CORE.z1, XB, ZB, 0, H, [-1, 0, 0]);
  glassWall(XA, ZA, XA, ZB, 0, H, [1, 0, 0]);
  for (let x = XA; x <= XB + 0.01; x += 2.5) { mull(x, ZA, 0, H, true); if (x < -384.3 || x > -377.7) mull(x, ZB, 0, H, true); }
  for (let z = ZA; z <= ZB + 0.01; z += 2.6) { mull(XA, z, 0, H, false); if (z < CORE.z0 || z > CORE.z1) mull(XB, z, 0, H, false); }
  mull(XA, TDOOR.z0, 0, 2.6, false); mull(XA, TDOOR.z1, 0, 2.6, false); plain.box([XA - 0.06, 2.6, TDOOR.z0], [XA + 0.06, 2.66, TDOOR.z1], BLACK, { step: 2 });
  for (const [a, b] of [[[XA, MS, ZA - 0.08], [XB, MZ + 0.05, ZA]], [[XA, MS, ZB], [XB, MZ + 0.05, ZB + 0.08]], [[XA - 0.08, MS, ZA], [XA, MZ + 0.05, ZB]], [[XB, MS, ZA], [XB + 0.08, MZ + 0.05, ZB]]]) plain.box(a, b, BLACK, { step: 3 });
  // the kitchen's back wall stands solid in the south glass
  plain.box([-384.3, 0, ZB - 0.05], [-377.7, 2.7, ZB], WHITE, { faces: '-z', step: 1 });
  // the lift core: charcoal stone, brass doors, a lit call panel; the doors' frame
  const coreFaces = [[[CORE.x0, 0, CORE.z0], [CORE.x1, H, CORE.z1]]];
  for (const [a, b] of coreFaces) darkB.box(a, b, TINT, { faces: '-x-z+z', step: 0.9 });
  // (the lift's doors: makeSlideDoor below, sliding apart on to the lit car)
  plain.box([CORE.x0 - 0.08, 2.5, LIFT.z - 0.9], [CORE.x0, 2.65, LIFT.z + 0.9], BRASS, { step: 1 });
  plain.box([CORE.x0 - 0.08, 0, LIFT.z - 0.9], [CORE.x0, 2.5, LIFT.z - 0.78], BRASS, { step: 1 });
  plain.box([CORE.x0 - 0.08, 0, LIFT.z + 0.78], [CORE.x0, 2.5, LIFT.z + 0.9], BRASS, { step: 1 });
  plain.box([CORE.x0 - 0.03, 1.1, LIFT.z + 1.05], [CORE.x0, 1.35, LIFT.z + 1.15], C(0xffe6b8), { emit: [1.2, 1.8], faces: '-x', step: 1 });
  // the media wall in the lounge (charcoal stone), with the TV on its north face and a painting on its south face
  darkB.box([LOUNGE.x0, -LD, 595.7], [LOUNGE.x1, 2.7, 596.3], TINT, { step: 0.9 });
  // the stair: floating oak treads on a black steel spine, glass balustrades with a brass rail
  const steps = 20, rise = MZ / steps, run = (STAIR.z1 - STAIR.z0) / steps;
  for (let i = 0; i < steps; i++) {
    const y = rise * (i + 1), z = STAIR.z0 + run * i;
    oakB.box([STAIR.x0 + 0.05, y - 0.06, z], [STAIR.x1 - 0.05, y, z + run + 0.02], TINT, { step: 2 });
  }
  plain.beam([-374.7, -0.1, STAIR.z0 - 0.2], [-374.7, MZ - 0.16, STAIR.z1], 0.22, BLACK); // the spine
  for (const x of [STAIR.x0, STAIR.x1]) {
    glassB.quad([x, 0.1, STAIR.z0], [0, MZ, STAIR.z1 - STAIR.z0], [0, 1.0, 0], [x === STAIR.x0 ? -1 : 1, 0, 0], [1, 1, 1], { emit: [1, 1] });
    plain.beam([x, 1.12, STAIR.z0], [x, MZ + 1.02, STAIR.z1], 0.05, BRASS);
  }
  // the mezzanine's glass balustrade with a brass rail
  for (const [x0, x1] of [[XA, STAIR.x0], [STAIR.x1, XB]]) {
    glassB.quad([x0, MZ, MZZ], [x1 - x0, 0, 0], [0, 1.05, 0], [0, 0, -1], [1, 1, 1], { emit: [1, 1] });
    plain.beam([x0, MZ + 1.08, MZZ], [x1, MZ + 1.08, MZZ], 0.05, BRASS);
  }
  // upstairs: the partitions between the corridor, the bedroom, the robe and the bathroom (to the ceiling)
  const WALLS_UP = [
    [XA, 601.1, -392, 601.3], [-388.5, 601.1, -383.9, 601.3], [-382.7, 601.1, -379.6, 601.3], [-378.4, 601.1, CORE.x0, 601.3],
    [-385.6, 601.3, -385.4, ZB], [-380.6, 601.3, -380.4, ZB]
  ];
  const GREIGE = C(0xd9d1c5);
  for (const [ax, az, bx, bz] of WALLS_UP) plain.box([ax, MZ, az], [bx, H, bz], GREIGE, { step: 0.9, faces: az === 601.1 ? '+x-x+y+z' : '+x-x+y-y+z-z' });
  for (const [ax, az, bx, bz] of WALLS_UP) if (az === 601.1) oakB.box([ax, MZ, az], [bx, H, bz], [0.9, 0.88, 0.85], { step: 0.9, faces: '-z' }); // oak on the corridor side
  for (const [x0, x1] of [[-392, -388.5], [-383.9, -382.7], [-379.6, -378.4]]) { plain.box([x0, MZ + 2.5, 601.1], [x1, H, 601.3], GREIGE, { step: 0.9, faces: '-y+z' }); oakB.box([x0, MZ + 2.5, 601.1], [x1, H, 601.3], [0.9, 0.88, 0.85], { step: 0.9, faces: '-z' }); } // over the openings
  // the bathroom: marble walls and floor (over the oak)
  marbleB.box([-380.4, MZ + 0.005, 601.3], [XB, MZ + 0.01, ZB], TINT, { faces: '+y', step: 1 });
  marbleB.box([-380.4, MZ, 601.3], [-380.4, H, ZB], TINT, { faces: '+x', step: 1 });
  marbleB.box([-378.4, MZ, 601.3], [CORE.x0, H, 601.3], TINT, { faces: '+z', step: 1 });
  marbleB.box([CORE.x0, MZ, CORE.z1], [CORE.x1, H, CORE.z1], TINT, { faces: '+z', step: 1 });
  marbleB.box([CORE.x0 - 0.005, MZ, 601.3], [CORE.x0 - 0.005, H, CORE.z1], TINT, { faces: '-x', step: 1 });
  // the shower: a glass screen and a brass rain head in the corner past the core
  glassB.quad([CORE.x0, MZ, 608.2], [XB - CORE.x0, 0, 0], [0, 2.3, 0], [0, 0, -1], [1, 1, 1], { emit: [1, 1] });
  plain.box([-371.3, MZ + 2.35, 606.4], [-370.9, MZ + 2.38, 606.8], BRASS, { step: 1 });
  plain.box([-371.12, MZ + 2.38, 606.58], [-371.08, H, 606.62], BRASS, { step: 1 });
  // the terrace: pale pavers, a glass balustrade, the plunge pool (raised, lit), wall lights
  paverB.box([TX0, -0.3, TZ0], [XA, 0, TZ1], TINT, { faces: '+y', step: 1 });
  for (const [a, u, n] of [[[TX0, 0, TZ0], [0, 0, TZ1 - TZ0], [1, 0, 0]], [[TX0, 0, TZ0], [XA - TX0, 0, 0], [0, 0, 1]], [[TX0, 0, TZ1], [XA - TX0, 0, 0], [0, 0, -1]]]) {
    glassB.quad(a, u, [0, 1.2, 0], n, [1, 1, 1], { emit: [1, 1] });
    plain.beam([a[0], 1.22, a[2]], [a[0] + u[0], 1.22, a[2] + u[2]], 0.06, BLACK);
  }
  plain.box([TX0 - 0.05, -0.6, TZ0 - 0.05], [XA, -0.3, TZ1 + 0.05], C(0x6d6a66), { faces: '-y-x+z-z', step: 2 });
  plain.box([POOL.x0, 0, POOL.z0], [POOL.x1, 0.45, POOL.z1], C(0x9a958c), { faces: '+x-x+z-z', step: 1 });
  for (const [a, b] of [[[POOL.x0, 0.38, POOL.z0], [POOL.x1, 0.45, POOL.z0 + 0.25]], [[POOL.x0, 0.38, POOL.z1 - 0.25], [POOL.x1, 0.45, POOL.z1]], [[POOL.x0, 0.38, POOL.z0], [POOL.x0 + 0.25, 0.45, POOL.z1]], [[POOL.x1 - 0.25, 0.38, POOL.z0], [POOL.x1, 0.45, POOL.z1]]]) plain.box(a, b, C(0xd8d2c6), { faces: '+y', step: 1 });
  plain.box([POOL.x0 + 0.25, 0.3, POOL.z0 + 0.25], [POOL.x1 - 0.25, 0.33, POOL.z1 - 0.25], C(0x38a6c2), { emit: [0.95, 1.6], faces: '+y', step: 1 });
  for (const z of [589, 595, 606]) plain.box([XA - 0.08, 2.5, z - 0.12], [XA - 0.02, 2.7, z + 0.12], C(0xffe2b0), { emit: E_LAMP, step: 1 });
  // outside: the slab edge under the plate, the roof, and a gold band round the top (the tower's gold crown)
  plain.box([XA - 0.1, -0.6, ZA - 0.1], [XB + 0.1, 0, ZB + 0.1], C(0x55524e), { faces: '-y+x+z-z', step: 2 });
  plain.box([XA - 0.1, H, ZA - 0.1], [XB + 0.1, H + 0.4, ZB + 0.1], C(0x55524e), { faces: '+y', step: 3 });
  plain.box([XA - 0.12, H + 0.0, ZA - 0.12], [XB + 0.12, H + 1.4, ZB + 0.12], GOLD, { faces: '+x-x+z-z', step: 2 });
  // the rug and the paintings (their own textures)
  const rugB = makeShell(lights, occ), artB = [0, 1, 2].map(() => makeShell(lights, []));
  rugB.quad([-391.0, -LD + 0.012, 593.1], [6.0, 0, 0], [0, 0, -5.0], [0, 1, 0], TINT, { nu: 6, nv: 5 });
  artB[0].quad([-389.6, 0.9, 596.345], [3.2, 0, 0], [0, 2.1, 0], [0, 0, 1], TINT, { nu: 3, nv: 2 }); // on the media wall, facing the bar
  artB[1].quad([-369.2, 0.8, 599.955], [-3.6, 0, 0], [0, 2.4, 0], [0, 0, -1], TINT, { nu: 3, nv: 2 }); // on the core's north face
  artB[2].quad([-385.645, MZ + 1.5, 603.8], [0, 0, 3.6], [0, 1.6, 0], [-1, 0, 0], TINT, { nu: 3, nv: 2 }); // over the bed
  // thin black frames round the paintings
  plain.box([-389.68, 0.82, 596.3], [-386.32, 3.08, 596.33], BLACK, { faces: '+z', step: 2 });
  plain.box([-372.88, 0.72, 599.97], [-369.12, 3.28, 600], BLACK, { faces: '-z', step: 2 });
  plain.box([-385.63, MZ + 1.42, 603.72], [-385.6, MZ + 3.18, 607.48], BLACK, { faces: '-x', step: 2 });

  // ---- materials -------------------------------------------------------------------------------------------------------
  const uNight = uniform(0), uGain = uniform(1.2);
  const bakeLight = mix(attribute('lday', 'vec3'), attribute('lnight', 'vec3'), uNight).mul(uGain);
  const shellMat = (map = null, opts = {}) => {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, ...opts });
    const alb = map ? texture(map, uv()).rgb.mul(attribute('color', 'vec3')) : attribute('color', 'vec3');
    m.colorNode = vec4(alb.mul(bakeLight), 1);
    return m;
  };
  const oakMap = oakTex(), marbleMap = marbleTex('#d4cec4', 'rgba(96,92,96,'), paverMap = paverTex();
  const meshes = [
    new THREE.Mesh(plain.geometry(), shellMat()), new THREE.Mesh(oakB.geometry(), shellMat(oakMap)),
    new THREE.Mesh(marbleB.geometry(), shellMat(marbleMap)), new THREE.Mesh(paverB.geometry(), shellMat(paverMap)), new THREE.Mesh(darkB.geometry(), shellMat(marbleTex('#2a2928', 'rgba(225,218,205,', 5))),
    new THREE.Mesh(rugB.geometry(), shellMat(rugTex())), ...artB.map((b, k) => new THREE.Mesh(b.geometry(), shellMat(artTex(k))))
  ];
  const glassMat = new THREE.MeshBasicNodeMaterial({ color: 0x9fb9c4, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const glass = new THREE.Mesh(glassB.geometry(), glassMat);
  glass.renderOrder = 2;
  // the TV picture (dimmed by day, bright at night)
  const tvMat = new THREE.MeshBasicNodeMaterial({ map: tvTex(), fog: false });
  const tv = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), tvMat);
  tv.position.set(-388, -LD + 1.55, 595.3 - 0.12 - 0.026); tv.rotation.y = Math.PI;
  // the pool's water: a lit blue sheet that moves a little
  const room = new THREE.Group();
  room.name = 'EurekaPenthouse';
  room.add(...meshes, glass, tv);
  room.position.y = Y;

  // ---- the furniture (Forma), merged by material over every placement ------------------------------------------------
  const uFill = uniform(0); // the lamps' warm fill on the furniture after dark
  const uLamp = uniform(1); // the lamp shades and bulbs
  const props = new THREE.Group();
  room.add(props);
  const propMat = (m) => {
    const o = new THREE.MeshStandardNodeMaterial({ color: m.color, metalness: m.metalness ?? 0, roughness: m.roughness ?? 0.6, fog: false });
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0) o.emissiveNode = vec3(m.emissive.r, m.emissive.g, m.emissive.b).mul(uLamp);
    else o.emissiveNode = vec3(m.color.r, m.color.g * 0.86, m.color.b * 0.68).mul(uFill);
    return o;
  };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
  const loader = new GLTFLoader();
  const byMat = new Map(); // material name: { mat, geos }
  let tris = 0;
  const propsReady = Promise.all(Object.entries(PLACE).map(async ([name, list]) => {
    const gltf = await loader.loadAsync(BASE + name + '.glb');
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g0 = o.geometry.clone().applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(g0.attributes)) if (k !== 'position' && k !== 'normal') g0.deleteAttribute(k);
      const g1 = g0.index ? g0.toNonIndexed() : g0;
      const key = o.material.name || o.material.uuid;
      if (!byMat.has(key)) byMat.set(key, { src: o.material, geos: [] });
      for (const [x, y, z, yaw] of list) byMat.get(key).geos.push(g1.clone().applyMatrix4(_m.compose(_v.set(x, y, z), _q.setFromAxisAngle(_up, yaw), _s)));
    });
  })).then(() => {
    for (const { src, geos } of byMat.values()) {
      const g = mergeGeometries(geos);
      tris += g.attributes.position.count / 3;
      const mesh = new THREE.Mesh(g, propMat(src));
      mesh.frustumCulled = false;
      props.add(mesh);
    }
  }).catch((e) => console.warn('penthouse props', e));
  for (const o of meshes) o.frustumCulled = false;
  glass.frustumCulled = false; tv.frustumCulled = false;
  room.visible = false;

  // ---- the tower's model, cut under the floor (shown instead of it while inside) ---------------------------------------
  let towerObj = null;
  const cutMeshes = [];
  function prepareCut() {
    if (towerObj) return;
    towerObj = scene.getObjectByName('eureka');
    if (!towerObj) return;
    towerObj.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    towerObj.traverse((o) => {
      if (!o.isMesh || o.userData.penthouseCut) return;
      const g = o.geometry, P = g.attributes.position;
      const ix = g.index ? g.index.array : [...Array(P.count).keys()];
      const keep = [];
      for (let i = 0; i < ix.length; i += 3) {
        let top = -Infinity;
        for (let k = 0; k < 3; k++) { p.fromBufferAttribute(P, ix[i + k]).applyMatrix4(o.matrixWorld); top = Math.max(top, p.y); }
        if (top < Y - 0.4) keep.push(ix[i], ix[i + 1], ix[i + 2]);
      }
      const g2 = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) g2.setAttribute(k, a);
      g2.setIndex(keep);
      g2.boundingSphere = g.boundingSphere;
      const m2 = new THREE.Mesh(g2, o.material);
      m2.userData.penthouseCut = true;
      m2.visible = false;
      m2.castShadow = o.castShadow; m2.receiveShadow = o.receiveShadow;
      cutMeshes.push({ orig: o, cut: m2 });
    });
    for (const { orig, cut } of cutMeshes) { orig.parent.add(cut); cut.position.copy(orig.position); cut.quaternion.copy(orig.quaternion); cut.scale.copy(orig.scale); cut.updateMatrixWorld(true); }
  }
  function showCut(on) {
    prepareCut();
    for (const { orig, cut } of cutMeshes) { orig.visible = !on; cut.visible = on; }
  }

  // ---- outside: the lobby doors on Riverside Quay ---------------------------------------------------------------------
  const groundY = cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? base;
  const outside = new THREE.Group();
  outside.name = 'EurekaLobbyDoor';
  {
    // a local frame: the facade at z = 0, Riverside Quay towards -z
    const oB = makeBuilder([], [1, 1, 1], [], false);
    const G2 = C(0xc9a24a), DARK = C(0x16181b);
    oB.box([-4.6, 0, -0.5], [-3.9, 6.2, 0], DARK, { step: 2 });
    oB.box([3.9, 0, -0.5], [4.6, 6.2, 0], DARK, { step: 2 });
    oB.box([-4.6, 6.2, -0.5], [4.6, 7.0, 0], G2, { step: 2 });
    oB.box([-3.9, 0, -0.1], [3.9, 6.2, -0.06], [1.35, 1.12, 0.78], { faces: '-z', emit: true, step: 1 }); // the lit lobby through the glass
    for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) oB.box([x - 0.04, 0, -0.16], [x + 0.04, 6.2, -0.08], G2, { faces: '-z+x-x', step: 2 });
    oB.box([-3.9, 3.0, -0.16], [3.9, 3.08, -0.08], G2, { faces: '-z+y-y', step: 2 });
    // a cantilevered canopy with downlights, a dark stone step
    oB.box([-6, 7.0, -5], [6, 7.35, 0], DARK, { step: 2, faces: '-y+y-z+x-x' });
    oB.box([-6.05, 6.92, -5.05], [6.05, 7.0, -0.1], G2, { step: 2, faces: '-y-z+x-x' });
    for (let x = -4.5; x <= 4.5; x += 3) for (const z of [-1.5, -3.8]) oB.box([x - 0.12, 6.88, z - 0.12], [x + 0.12, 6.92, z + 0.12], [2, 1.75, 1.2], { emit: true, step: 1, faces: '-y' });
    oB.box([-4.6, 0, -1.2], [4.6, 0.04, 0], C(0x202326), { step: 1, faces: '+y-z' });
    const oMesh = new THREE.Mesh(oB.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
    const sTex = signTexture('EUREKA', { fg: '#e7c06a', bg: '#101214', glow: 8, font: '600 110px "Playfair Display", Georgia, serif', w: 1024, h: 170 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.26), new THREE.MeshBasicNodeMaterial({ map: sTex, fog: false }));
    sign.position.set(0, 8.2, -0.05); sign.rotation.y = Math.PI;
    const subTex = signTexture('RESIDENCES  ·  PENTHOUSE LIFT', { fg: '#e9e4da', bg: '#101214', font: '600 54px Inter, Arial, sans-serif', w: 1024, h: 96 });
    const sub = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.49), new THREE.MeshBasicNodeMaterial({ map: subTex, fog: false }));
    sub.position.set(0, 7.17, -5.07); sub.rotation.y = Math.PI;
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(7.9, 1.5, 0.1), new THREE.MeshBasicNodeMaterial({ color: 0x101214, fog: false }));
    signBack.position.set(0, 8.2, 0.02);
    outside.add(oMesh, sign, sub, signBack);
  }
  const gc = document.createElement('canvas');
  gc.width = gc.height = 128;
  { const g = gc.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,215,120,0.95)'); gr.addColorStop(0.55, 'rgba(255,180,70,0.4)'); gr.addColorStop(1, 'rgba(255,160,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  glow.position.set(0, 0.07, -2.2); glow.renderOrder = 3;
  outside.add(glow);
  outside.position.set(LOBBY.x, groundY, LOBBY.z);

  // ---- the doors (js/door-scene.js): the lobby's glass doors, pulled open on Riverside Quay; the lift's, sliding apart ----
  const lobbyDoor = makeSwingDoor({ hinge: { x: LOBBY.x + 1.3, y: groundY, z: LOBBY.z - 0.24 }, t: { x: -1, z: 0 }, n: { x: 0, z: -1 }, w: 1.3, h: 3.0,
    style: { frame: 0xc9a24a, panel: 0xc9a24a, glass: 0x1c160e, glassOpacity: 0.4, glassFrom: 0.22, glassTo: 2.9, handle: 0xf0d58a } });
  const liftDoor = makeSlideDoor({ left: { x: CORE.x0 - 0.05, y: 0, z: LIFT.z - 0.75 }, t: { x: 0, z: 1 }, n: { x: -1, z: 0 }, w: 1.5, h: 2.5,
    button: { x: CORE.x0 - 0.03, y: Y + 1.22, z: LIFT.z + 1.1 }, style: { leaf: 0xb08a48 } });
  {
    // the lit car behind the lift doors (a painted view: the core is solid)
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 212;
    const g = cv.getContext('2d');
    g.fillStyle = '#5a4a36'; g.fillRect(0, 0, 128, 212);
    g.fillStyle = '#c9b48e'; g.fillRect(26, 20, 76, 160); // the back wall
    g.fillStyle = '#8f7a58'; g.beginPath(); g.moveTo(0, 0); g.lineTo(26, 20); g.lineTo(26, 180); g.lineTo(0, 212); g.fill(); g.beginPath(); g.moveTo(128, 0); g.lineTo(102, 20); g.lineTo(102, 180); g.lineTo(128, 212); g.fill();
    g.fillStyle = '#3a3026'; g.beginPath(); g.moveTo(0, 212); g.lineTo(26, 180); g.lineTo(102, 180); g.lineTo(128, 212); g.fill(); // the floor
    g.fillStyle = '#fff4d8'; g.fillRect(36, 2, 56, 10); // the light
    g.fillStyle = '#d9c7a2'; g.fillRect(40, 40, 48, 90); // a mirror
    g.fillStyle = '#e6cf8f'; g.fillRect(26, 118, 76, 3); // the handrail
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const car = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.5), new THREE.MeshBasicNodeMaterial({ map: tex, fog: false }));
    car.position.set(CORE.x0 - 0.02, 1.25, LIFT.z); car.rotation.y = -Math.PI / 2;
    room.add(car, liftDoor.root);
  }
  const watchOut = {}, watchIn = {};

  const group = new THREE.Group();
  group.name = 'EurekaPenthouseAll';
  group.add(room, outside, lobbyDoor.root);
  scene.add(group);
  group.updateMatrixWorld(true);

  // ---- colliders and ground --------------------------------------------------------------------------------------------
  const box = (ax, az, bx, bz, y0, y1, extra = {}) => ({ minX: Math.min(ax, bx), minZ: Math.min(az, bz), maxX: Math.max(ax, bx), maxZ: Math.max(az, bz), minY: Y + y0, maxY: Y + y1, room: true, ...extra });
  const T = 0.3;
  const walls = [
    box(XA - 0.1, ZA - T, XB + 0.1, ZA, -1, H + 0.5), box(XA - 0.1, ZB, XB + 0.1, ZB + T, -1, H + 0.5), box(XB, ZA, XB + T, ZB, -1, H + 0.5),
    box(XA - T, ZA, XA, TDOOR.z0, -1, H + 0.5), box(XA - T, TDOOR.z1, XA, ZB, -1, H + 0.5), box(XA - T, TDOOR.z0, XA, TDOOR.z1, 2.6, H + 0.5),
    box(CORE.x0, CORE.z0, CORE.x1, CORE.z1, -1, H + 0.5),
    // the terrace's balustrade (high enough that nobody jumps it)
    box(TX0 - T, TZ0 - T, TX0, TZ1 + T, -1, 2.4), box(TX0, TZ0 - T, XA, TZ0, -1, 2.4), box(TX0, TZ1, XA, TZ1 + T, -1, 2.4),
    // the stair's sides (all the way down), and under its high end
    box(STAIR.x0 - 0.12, STAIR.z0, STAIR.x0, STAIR.z1, -1, MZ + 1.1), box(STAIR.x1, STAIR.z0, STAIR.x1 + 0.12, STAIR.z1, -1, MZ + 1.1),
    box(STAIR.x0, 596.0, STAIR.x1, STAIR.z1, -1, 2.3),
    // the mezzanine's balustrade (upstairs only)
    box(XA, MZZ - 0.12, STAIR.x0, MZZ, MS, MZ + 1.1), box(STAIR.x1, MZZ - 0.12, XB, MZZ, MS, MZ + 1.1),
    // the media wall
    box(LOUNGE.x0, 595.65, LOUNGE.x1, 596.35, -1, 2.7),
    // the shower screen
    box(CORE.x0, 608.15, XB, 608.25, MS, MZ + 2.3),
    ...WALLS_UP.map(([ax, az, bx, bz]) => box(ax, az, bx, bz, MS, H + 0.5))
  ];
  // the gap the tower's collider leaves round the plate, at the penthouse's height (so a helicopter can't fly into it)
  const fill = [[TOWER.x0, TOWER.z0, TOWER.x1, ZA - T], [TOWER.x0, ZB + T, TOWER.x1, TOWER.z1], [XB + T, ZA - T, TOWER.x1, ZB + T], [TOWER.x0, ZA - T, TX0 - T, ZB + T], [TX0 - T, ZA - T, XA - T, TZ0 - T], [TX0 - T, TZ1 + T, XA - T, ZB + T]]
    .map(([ax, az, bx, bz]) => box(ax, az, bx, bz, -0.6, H + 1.0));
  const furniture = SOLIDS.map(([ax, az, bx, bz, y0, y1]) => box(ax, az, bx, bz, y0 - 0.3, y0 + y1));
  cm.colliders.push(...walls, ...fill, ...furniture);
  cm._colliderCells = null;
  // the camera stops in front of these (and of the floors and ceilings)
  const camBoxes = [...walls.filter((w) => w.maxY - w.minY > 1.5), box(XA - 1, MZZ, XB + 1, ZB + 1, MS, MZ), box(LOUNGE.x0, 595.65, LOUNGE.x1, 596.35, -1, 2.7)];

  const stairH = (z) => clamp01((z - STAIR.z0) / (STAIR.z1 - STAIR.z0)) * MZ;
  const person = () => cm.entities.person;
  function groundAt(x, z, y) {
    if (!inside) return null;
    const onPlate = x > XA - 0.4 && x < XB + 0.4 && z > ZA - 0.4 && z < ZB + 0.4;
    const onTerrace = x > TX0 - 0.4 && x <= XA && z > TZ0 - 0.4 && z < TZ1 + 0.4;
    if (!onPlate && !onTerrace) return null;
    const r = (y ?? person().position.y + 0.2) - Y; // (the walking rig asks without a height: the player's own)
    if (onPlate) {
      if (z > MZZ && r > MZ - 0.8) return Y + MZ; // upstairs
      if (x > STAIR.x0 && x < STAIR.x1 && z > STAIR.z0 && z < STAIR.z1 + 0.3) { const h = stairH(z); if (r > h - 0.75) return Y + h; }
      if (x > LOUNGE.x0 && x < LOUNGE.x1 && z > LOUNGE.z0 && z < LOUNGE.z1) return Y - LOUNGE.d;
    }
    return Y;
  }
  (cm.extraGround ||= []).unshift((x, z, mode, y) => groundAt(x, z, y));

  // ---- the UI: the prompt, the fade, the lift's floor counter ----------------------------------------------------------
  const elPrompt = document.createElement('button');
  elPrompt.type = 'button'; elPrompt.className = 'in-prompt'; elPrompt.hidden = true;
  document.body.append(elPrompt);
  const elFade = document.createElement('div');
  elFade.className = 'in-fade';
  elFade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:70;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;color:#e7c06a;font:600 15px/1.2 Inter,system-ui,sans-serif;letter-spacing:.22em';
  const elFloor = document.createElement('div');
  elFloor.style.cssText = 'font:300 64px/1 "Playfair Display",Georgia,serif;letter-spacing:.04em;color:#f3ead6';
  const elLabel = document.createElement('div');
  elFade.append(elLabel, elFloor);
  document.body.append(elFade);

  let fade = null, promptFor = '', clock = 0;
  const cinematic = () => document.body.classList.contains('cinematic') || document.body.classList.contains('cutscene');
  function mayEnter() {
    if (cm.activeMode !== 'person' || cinematic() || ref.missionSystem?.busy || fade) return false;
    if (ref.wanted && ref.wanted.stars > 0) return false;
    return true;
  }
  const mayLeave = () => cm.activeMode === 'person' && !cinematic() && !fade;
  function clearInside() {
    inside = false;
    room.visible = false;
    showCut(false);
    document.body.classList.remove('in-room');
  }
  function setInside(v) {
    if (v) {
      inside = true;
      room.visible = true;
      showCut(true);
      document.body.classList.add('in-room');
      cm.placePerson(ARRIVE.x, Y, ARRIVE.z, ARRIVE.heading);
      ref.wanted?.reset?.();
    } else {
      clearInside();
      cm.placePerson(STAND_OUT.x, cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? groundY, STAND_OUT.z, STAND_OUT.heading);
    }
    cameraSystem?.resetForTeleport?.();
  }
  function go(to) {
    if (fade || doorScene?.active) return false;
    if (to === 'in' ? !mayEnter() || inside : !inside || !mayLeave()) return false;
    elLabel.textContent = to === 'in' ? 'EUREKA  ·  PENTHOUSE LIFT' : 'EUREKA  ·  GOING DOWN';
    elFloor.textContent = to === 'in' ? 'G' : '88';
    if (doorScene) {
      // in through the lobby doors and into the lift (or into the lift and out through the lobby doors); the ride is the fade
      const into = to === 'in';
      return doorScene.play({
        a: into ? { door: lobbyDoor, y: groundY } : { door: liftDoor, y: Y, camOut: 3.6, camSide: 1.8 },
        swap: () => setInside(into),
        hold: RIDE, fadeEl: elFade,
        onHold: (k) => { const f = Math.round(into ? k * 88 : 88 - k * 88); elFloor.textContent = f <= 0 ? 'G' : String(f); },
        b: into ? { door: liftDoor, y: Y, to: ARRIVE, heading: ARRIVE.heading } : { door: lobbyDoor, y: groundY, to: STAND_OUT, heading: STAND_OUT.heading - 1.3 }
      });
    }
    fade = { to, t: 0, moved: false };
    cm.resetInput();
    return true;
  }
  function doorNear() {
    if (fade) return null;
    const p = person().position;
    if (!inside) {
      if (cm.activeMode !== 'person') return null;
      return Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < REACH_OUT && Math.abs(p.y - groundY) < 3 ? 'in' : null;
    }
    return Math.hypot(p.x - (LIFT.x - 0.9), p.z - LIFT.z) < REACH_IN && Math.abs(p.y - Y) < 1 ? 'out' : null;
  }
  const onKey = (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if ((e.code !== 'KeyF' && !(e.code === 'KeyE' && !cm.aiming)) || e.repeat) return;
    const k = doorNear();
    if (k) { e.stopImmediatePropagation(); go(k); }
  };
  window.addEventListener('keydown', onKey, true);
  elPrompt.addEventListener('click', (e) => { e.stopPropagation(); const k = doorNear(); if (k) go(k); });

  function update(dt) {
    clock += dt;
    const p = person().position;
    if (inside && !fade && (p.y < Y - 50 || cm.activeMode !== 'person')) clearInside(); // teleported away
    if (fade) {
      fade.t += dt;
      const hold = FADE + RIDE;
      if (!fade.moved) elFade.style.opacity = String(Math.min(1, fade.t / FADE));
      else elFade.style.opacity = String(1 - clamp01((fade.t - hold) / FADE));
      if (!fade.moved && fade.t >= FADE) { fade.moved = true; setInside(fade.to === 'in'); elFade.style.opacity = '1'; }
      if (fade.moved && fade.t < hold) {
        const k = clamp01((fade.t - FADE) / RIDE), f = Math.round(fade.to === 'in' ? k * 88 : 88 - k * 88);
        elFloor.textContent = f <= 0 ? 'G' : String(f);
      }
      elLabel.style.opacity = elFloor.style.opacity = '1';
      if (fade.moved && fade.t >= hold + FADE) { fade = null; elFade.style.opacity = '0'; }
    }
    // the night: the shell's lamp bake, the furniture's fill, the lamps
    const night = clamp01((lightingSystem?.uNightFactor?.value ?? 0) / 0.86);
    uNight.value = night;
    uFill.value = 0.04 + night * 0.3;
    uLamp.value = 0.9 + night * 1.6;
    tvMat.color.setScalar(0.85 + night * 0.4);
    if (inside) {
      if (ref.wanted && (ref.wanted.stars > 0 || ref.wanted.heat > 0)) ref.wanted.reset();
      // never out of the plate (a push from something else): back by the lift
      const onTerr = p.x > TX0 && p.x <= XA + 0.2 && p.z > TZ0 && p.z < TZ1;
      const onPlate = p.x > XA && p.x < XB && p.z > ZA && p.z < ZB;
      if (!fade && ((!onTerr && !onPlate) || p.y < Y - 2)) { cm.placePerson(ARRIVE.x, Y, ARRIVE.z, ARRIVE.heading); cameraSystem?.resetForTeleport?.(); }
    }
    // walking into the lobby doors, or the lift's, takes you through (a cut scene: js/door-scene.js)
    if (doorScene && !fade) {
      if (!inside && doorScene.watch(watchOut, lobbyDoor, { u0: -1.6, u1: 2.9, v: 2.8 }, dt, mayEnter() && Math.abs(p.y - groundY) < 3 && doorScene.calm())) go('in');
      if (inside && doorScene.watch(watchIn, liftDoor, { u0: -0.3, u1: 1.8, v: 1.8 }, dt, mayLeave() && Math.abs(p.y - Y) < 1)) go('out');
    }
    let label = '';
    const k = doorScene ? null : doorNear();
    if (k) label = k === 'in' ? 'Take the lift to the penthouse' : 'Take the lift down to the street';
    if (label !== promptFor) {
      promptFor = label;
      elPrompt.hidden = !label;
      elPrompt.replaceChildren();
      if (label) { const kb = document.createElement('kbd'); kb.textContent = 'F'; elPrompt.append(kb, document.createTextNode(label)); }
    }
    glow.material.opacity = 0.55 + Math.sin(clock * 2.2) * 0.2;
    const want = !inside && cm.activeMode === 'person' && Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < 120;
    if (glow.visible !== want) glow.visible = want;
  }

  // the camera: from the head towards the camera, stopped 0.25 m short of the first box it would pass into
  const _head = new THREE.Vector3();
  function postCamera(camera) {
    if (!inside) return;
    const q = person().position;
    _head.set(q.x, q.y + 1.55, q.z);
    const c = camera.position;
    const d = [c.x - _head.x, c.y - _head.y, c.z - _head.z], h = [_head.x, _head.y, _head.z];
    const len = Math.hypot(...d);
    if (len < 1e-4) return;
    let t = 1;
    const consider = (b) => {
      const lo = [b.minX, b.minY, b.minZ], hi = [b.maxX, b.maxY, b.maxZ];
      if (h[0] > lo[0] && h[0] < hi[0] && h[1] > lo[1] && h[1] < hi[1] && h[2] > lo[2] && h[2] < hi[2]) return; // (the head in it)
      let t0 = 0, t1 = t;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]) < 1e-9) { if (h[a] < lo[a] || h[a] > hi[a]) return; continue; }
        let ta = (lo[a] - h[a]) / d[a], tb = (hi[a] - h[a]) / d[a];
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) return;
      }
      t = Math.min(t, t0);
    };
    for (const b of camBoxes) consider(b);
    // the floors and ceilings: the level the head is on
    const up = q.y - Y > MZ - 0.8 && q.z > MZZ - 0.3;
    const yLo = Y + (up ? MZ : (q.x > LOUNGE.x0 && q.x < LOUNGE.x1 && q.z > LOUNGE.z0 && q.z < LOUNGE.z1 ? -LOUNGE.d : 0)) + 0.25;
    const underMezz = !up && q.z > MZZ;
    const yHi = Y + (underMezz ? MS : H) - 0.3;
    if (c.y + 0 < yLo && d[1] < 0) t = Math.min(t, (yLo - _head.y) / d[1]);
    if (c.y > yHi && d[1] > 0) t = Math.min(t, (yHi - _head.y) / d[1]);
    if (t < 1) {
      t = Math.max(0.08, t - 0.25 / len);
      c.set(_head.x + d[0] * t, _head.y + d[1] * t, _head.z + d[2] * t);
      camera.lookAt(cameraSystem.currentLookAt);
      camera.updateMatrixWorld();
    }
  }

  return {
    update,
    postCamera,
    attach(o) { Object.assign(ref, o); },
    get inside() { return inside; },
    get fading() { return !!fade || !!doorScene?.active; },
    propsReady,
    Y,
    /** Where a saved game puts the player when saved in here: the lobby doors */
    get exitSpot() { return { x: STAND_OUT.x, y: groundY, z: STAND_OUT.z, heading: STAND_OUT.heading }; },
    get door() { return { ...STAND_OUT, y: groundY }; },
    lift: { x: LIFT.x - 0.9, z: LIFT.z },
    /** A few steps from the lift doors, facing them (for scripted checks) */
    get exitApproach() { return { x: LIFT.x - 2.6, y: Y, z: LIFT.z, heading: Math.PI / 2 }; },
    bounds: { x0: TX0, x1: XB, z0: ZA, z1: ZB, y: Y, h: H, mz: MZ, mzz: MZZ, stair: STAIR },
    enter() { if (!inside) { setInside(true); fade = null; elFade.style.opacity = '0'; } },
    leave() { if (inside) { setInside(false); fade = null; elFade.style.opacity = '0'; } },
    use() { const k = doorNear(); return k ? go(k) : false; },
    setGain(v) { uGain.value = v; },
    debug() { return { inside, fade: fade ? fade.to : null, prompt: promptFor, door: doorNear(), tris, verts: meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0), cut: cutMeshes.length }; }
  };
}

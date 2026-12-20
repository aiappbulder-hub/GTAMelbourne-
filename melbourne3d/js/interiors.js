import * as THREE from 'three/webgpu';
import { PLACES } from './story/places.js';
import { STORY_CAST } from './people.js';
import { makeSwingDoor, doorwayTexture } from './door-scene.js';
import { vertexColor } from 'three/tsl';
import { Q, QUALITY } from './quality.js';
import { pbrTexture } from './pbr.js';

// Interiors: the Quiet Room, Gus's bar at Flinders Lane x Elizabeth St (story place HQ, MILESTONES.md).
//
// The room is a sealed box built here in code (one merged, vertex-lit mesh, no textures but two signs), hung 1500 m
// above the street over the bar's real footprint, so nothing of the city is ever in view or in earshot (the sky,
// the traffic and the rain are all a kilometre below the floor) and its places keep real map coordinates (the story's
// QR_* places carry y = ROOM.y). The street door is on the building's Elizabeth St face. F at either door fades to
// black and moves the player through; the way in and out is only ever on foot, never in a car or a cut scene.
//
//  - Ground: registered through controllerManager.extraGround, only while the player is inside (so the real street
//    under the room's map position is never lifted).
//  - Walls and furniture: AABB colliders (minY/maxY at the room's height), joined to controllerManager.colliders.
//  - Camera: main.js calls postCamera() after the follow/cut camera; it pulls the camera in along the line to the
//    player until it is inside the room, so it never leaves through a wall or the ceiling.
//  - While inside: the sun is off and the hemisphere light warm (the people are lit by it), rain hidden, the minimap
//    hidden, the police called off, and nobody can take a car or talk to a passer-by (body.in-room).
//  - Jobs: a step with `enter: true` is done when the player is inside; `inside: true` steps are played inside; when a
//    job moves on to a step that is neither, the player is shown out. A saved game inside is saved at the street door.

export const ROOM = { y: 1500, x0: -214.5, x1: -200.5, z0: 131.5, z1: 141.5, h: 3.2 };
const DOOR_OUT = { x: -215.82, z: 137 }; // the street door, on the building's west (Elizabeth St) face
const STAND_OUT = { x: PLACES.QR_DOOR.x, z: PLACES.QR_DOOR.z, heading: -Math.PI / 2 }; // where you step out: facing the street
const DOOR_IN = { x: ROOM.x0, z: 136.5 };
const ARRIVE = { x: ROOM.x0 + 2.0, z: 136.5, heading: Math.PI / 2 };
const REACH_OUT = 2.6, REACH_IN = 2.0;
const FADE = 0.32; // seconds each way
// real-light intensities (candela) and the indoor ambient: tuned by eye
const LIGHT = { pendant: 48, booth: 16, backbar: 22, neon: 6, jukebox: 4, fill: 4 };
const INDOOR = { hemi: 1.15, env: 0.8, exposure: 1.0 };

// ---------------------------------------------------------------------------------------------------------------
// A tiny mesh builder: boxes and cylinders cut into 0.5 m cells, each vertex lit once (lamps with a falloff, an
// ambient, a darkening near walls and under furniture), so the room reads as lit by its lamps without any light
// in the scene.
// ---------------------------------------------------------------------------------------------------------------
const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

export function makeBuilder(lights, ambient, occluders, shade = true, room = ROOM, { pbr = false } = {}) {
  // Geometry is kept per material group (`mat` option of box/cyl; default ''), each with world-metre box-projected UVs.
  // pbr: the vertex colour is only the AO/darkening times a tint (the lamps are real lights), not baked lamp light.
  const groups = new Map();
  const grp = (name) => { let g = groups.get(name); if (!g) groups.set(name, g = { pos: [], nor: [], col: [], uv: [], idx: [] }); return g; };
  const { x0, x1, z0, z1, y: Y, h } = room;
  function lightAt(x, y, z, nx, ny, nz) {
    let r = pbr ? 1 : ambient[0], g = pbr ? 1 : ambient[1], b = pbr ? 1 : ambient[2];
    if (!pbr) for (const L of lights) {
      const dx = L.x - x, dy = L.y - y, dz = L.z - z, d = Math.hypot(dx, dy, dz);
      if (d >= L.r) continue;
      let f = 1 - d / L.r;
      f *= f;
      const lam = Math.max(0, (nx * dx + ny * dy + nz * dz) / (d || 1)) * 0.78 + 0.22;
      const k = L.i * f * lam * 2.2;
      r += L.c[0] * k; g += L.c[1] * k; b += L.c[2] * k;
    }
    // a darker corner against a wall or the ceiling, and under the furniture
    const ly = y - Y;
    const wall = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    if (!shade) return [r, g, b];
    let ao = 0.7 + 0.3 * Math.min(1, Math.max(0, wall) / 0.9);
    ao *= 0.78 + 0.22 * Math.min(1, Math.max(0, h - ly) / 0.7);
    if (ny > 0.5 && ly < 0.05) for (const o of occluders) if (x > o.x0 - 0.3 && x < o.x1 + 0.3 && z > o.z0 - 0.3 && z < o.z1 + 0.3) { ao *= 0.62; break; }
    return [r * ao, g * ao, b * ao];
  }
  // one flat grid of (nu x nv) cells from o along u and v, facing n; the colour is [r,g,b], a function of the point,
  // or `emit` (not lit)
  function grid(o, u, v, nu, nv, n, color, emit, mat) {
    const G = grp(mat), { pos, nor, col, uv, idx } = G;
    const base = pos.length / 3;
    const flip = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] < 0;
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv;
      const x = o[0] + u[0] * s + v[0] * t, y = o[1] + u[1] * s + v[1] * t, z = o[2] + u[2] * s + v[2] * t;
      const alb = typeof color === 'function' ? color(x, y, z) : color;
      const c = emit ? alb : lightAt(x, y, z, n[0], n[1], n[2]).map((k, q) => k * alb[q]);
      pos.push(x, y, z); nor.push(n[0], n[1], n[2]); col.push(c[0], c[1], c[2]);
      if (ax > 0.5) uv.push(z, y); else if (ay > 0.5) uv.push(x, z); else uv.push(x, y);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const cells = (len, step) => Math.max(1, Math.round(len / step));
  const api = {
    // an axis-aligned box; faces: which sides to build ('+x-x+y-y+z-z'), step: the cell size
    box(a, b, color, { emit = false, step = 0.5, faces = '+x-x+y-y+z-z', mat = '' } = {}) {
      const [ax, ay, az] = a, [bx, by, bz] = b, dx = bx - ax, dy = by - ay, dz = bz - az;
      const nx = cells(dx, step), ny = cells(dy, step), nz = cells(dz, step);
      if (faces.includes('+x')) grid([bx, ay, az], [0, 0, dz], [0, dy, 0], nz, ny, [1, 0, 0], color, emit, mat);
      if (faces.includes('-x')) grid([ax, ay, az], [0, 0, dz], [0, dy, 0], nz, ny, [-1, 0, 0], color, emit, mat);
      if (faces.includes('+y')) grid([ax, by, az], [dx, 0, 0], [0, 0, dz], nx, nz, [0, 1, 0], color, emit, mat);
      if (faces.includes('-y')) grid([ax, ay, az], [dx, 0, 0], [0, 0, dz], nx, nz, [0, -1, 0], color, emit, mat);
      if (faces.includes('+z')) grid([ax, ay, bz], [dx, 0, 0], [0, dy, 0], nx, ny, [0, 0, 1], color, emit, mat);
      if (faces.includes('-z')) grid([ax, ay, az], [dx, 0, 0], [0, dy, 0], nx, ny, [0, 0, -1], color, emit, mat);
    },
    // a (tapering) vertical cylinder, smooth-shaded
    cyl(cx, cz, y0, y1, r0, r1, color, { seg = 8, emit = false, cap = true, mat = '' } = {}) {
      const { pos, nor, col, uv, idx } = grp(mat);
      const base = pos.length / 3;
      const slope = (r0 - r1) / Math.max(1e-6, y1 - y0);
      const circ = Math.PI * (r0 + r1);
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const n = [ca, slope, sa], m = Math.hypot(...n);
        for (const [y, r] of [[y0, r0], [y1, r1]]) {
          const x = cx + ca * r, z = cz + sa * r;
          const c = emit ? color : lightAt(x, y, z, n[0] / m, n[1] / m, n[2] / m).map((q, i) => q * color[i]);
          pos.push(x, y, z); nor.push(n[0] / m, n[1] / m, n[2] / m); col.push(c[0], c[1], c[2]); uv.push(k / seg * circ, y);
        }
      }
      for (let k = 0; k < seg; k++) { const a = base + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      if (cap && r1 > 0.001) {
        const t = pos.length / 3, c = emit ? color : lightAt(cx, y1, cz, 0, 1, 0).map((q, i) => q * color[i]);
        pos.push(cx, y1, cz); nor.push(0, 1, 0); col.push(c[0], c[1], c[2]); uv.push(cx, cz);
        for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; pos.push(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1); nor.push(0, 1, 0); col.push(c[0], c[1], c[2]); uv.push(cx + Math.cos(a) * r1, cz + Math.sin(a) * r1); }
        for (let k = 0; k < seg; k++) idx.push(t, t + 2 + k, t + 1 + k);
      }
    },
    /** One material group's geometry; with no name, every group merged into one (the penthouse and casino use that) */
    geometry(name) {
      const g = new THREE.BufferGeometry();
      let src;
      if (name === undefined) {
        src = { pos: [], nor: [], col: [], uv: [], idx: [] };
        for (const s of groups.values()) { const off = src.pos.length / 3; for (const k of ['pos', 'nor', 'col', 'uv']) for (const v of s[k]) src[k].push(v); for (const i of s.idx) src.idx.push(i + off); }
      } else src = grp(name);
      g.setAttribute('position', new THREE.Float32BufferAttribute(src.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(src.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(src.col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(src.uv, 2));
      g.setIndex(src.idx);
      g.computeBoundingSphere();
      return g;
    },
    get verts() { let n = 0; for (const s of groups.values()) n += s.pos.length / 3; return n; }
  };
  return api;
}

// a small canvas sign: text on a board (the street sign), or glowing text on black (the neon)
export function signTexture(text, { fg, bg, glow = 0, font = '700 64px "Playfair Display", Georgia, serif', w = 768, h = 160 }) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (glow) { g.shadowColor = fg; g.shadowBlur = glow; }
  g.fillStyle = fg;
  g.fillText(text, w / 2, h / 2 + 3);
  if (glow) g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createInteriors({ scene, controllerManager, cameraSystem, lightingSystem = null, cast = null, voices = null, doorScene = null }) {
  const cm = controllerManager;
  const { x0, x1, z0, z1, y: Y, h: H } = ROOM;
  const ref = { missionSystem: null, wanted: null, empire: null };
  let inside = false; // the player is in the room (or is being moved into it)

  // ---- the furniture: one list, used for the mesh, the colliders and the darkening under it ----------------------
  const solids = []; // { x0, x1, z0, z1, h }
  const solid = (ax, az, bx, bz, hh) => { solids.push({ x0: ax, z0: az, x1: bx, z1: bz, h: hh }); return solids[solids.length - 1]; };
  // the bar counter, the back bar, tables, stools, the booth, the jukebox
  const BAR = solid(-204.15, 133.2, -203.0, 141.0, 1.1);
  solid(-201.25, 132.5, x1, 140.6, 1.0); // the back-bar cabinet under the bottles
  const STOOLS = [134.4, 135.9, 137.4, 138.9].map((z) => [-204.88, z]);
  for (const [x, z] of STOOLS) solid(x - 0.25, z - 0.25, x + 0.25, z + 0.25, 0.8);
  const TABLES = [[-210.6, 133.0], [-207.4, 133.8]];
  for (const [x, z] of TABLES) { solid(x - 0.45, z - 0.45, x + 0.45, z + 0.45, 1.2); }
  const TSTOOLS = [[-211.65, 133.0], [-209.55, 133.0], [-207.4, 132.6 + 2.0], [-206.4, 133.8]];
  for (const [x, z] of TSTOOLS) solid(x - 0.23, z - 0.23, x + 0.23, z + 0.23, 0.8);
  solid(-212.4, 140.15, -208.4, z1, 1.3); // the booth bench against the south wall
  solid(-212.0, 138.9, -208.8, 139.75, 1.2); // its table
  solid(-212.2, 137.85, -211.6, 138.45, 0.9); solid(-209.2, 137.85, -208.6, 138.45, 0.9); // the chairs across from it
  solid(-206.7, 140.85, -205.3, z1, 2.0); // the jukebox
  solid(-203.4, 131.5, -202.1, 131.9, 2.2); // (the office door's frame, so nobody stands in it)

  // ---- lamps (baked) ------------------------------------------------------------------------------------------------
  const WARM = [1.0, 0.66, 0.34];
  const lights = [
    { x: -204.9, y: Y + 2.2, z: 134.6, c: WARM, i: 1.45, r: 3.8 },
    { x: -204.9, y: Y + 2.2, z: 136.5, c: WARM, i: 1.45, r: 3.8 },
    { x: -204.9, y: Y + 2.2, z: 138.4, c: WARM, i: 1.45, r: 3.8 },
    { x: -210.4, y: Y + 1.7, z: 139.3, c: [0.7, 0.95, 0.5], i: 1.5, r: 3.2 }, // the booth lamp
    { x: -201.4, y: Y + 1.9, z: 136.5, c: [1.0, 0.6, 0.25], i: 1.2, r: 4.5 }, // the back bar
    { x: -206.0, y: Y + 1.2, z: 140.2, c: [0.9, 0.35, 0.8], i: 0.9, r: 3.0 }, // the jukebox
    { x: -201.0, y: Y + 2.6, z: 136.5, c: [1.0, 0.35, 0.45], i: 0.8, r: 3.8 }, // the neon
    { x: -213.8, y: Y + 1.7, z: 136.5, c: [0.45, 0.6, 1.0], i: 0.65, r: 3.2 }, // the street door
    { x: -208.5, y: Y + 2.9, z: 133.5, c: WARM, i: 0.7, r: 5.0 },
    { x: -208.5, y: Y + 2.9, z: 139.0, c: WARM, i: 0.55, r: 5.0 }
  ];
  const B = makeBuilder(lights, [1, 1, 1], solids, true, ROOM, { pbr: true });
  const W = [1, 1, 1];
  const wood = (hex, k = 1) => { const c = C(hex); return [c[0] * k, c[1] * k, c[2] * k]; };

  // ---- the shell ----------------------------------------------------------------------------------------------------
  // Material groups (`mat`): floor, panel, paper, ceil, wood, top (varnished), leather, brass, paint (plain colour),
  // glass, mirror, emit (unlit glow). Textured groups take their albedo from the Poly Haven maps; vertex colour = AO.
  const T = 0.3;
  const DARK = C(0x2a1a10);
  B.box([x0, Y - 0.3, z0], [x1, Y, z1], W, { step: 0.5, faces: '+y', mat: 'floor' });
  // ceiling: dark pressed plaster with three beams
  B.box([x0, Y + H, z0], [x1, Y + H + T, z1], W, { faces: '-y', step: 1, mat: 'ceil' });
  for (const bx of [-211, -207, -203]) B.box([bx - 0.12, Y + H - 0.28, z0], [bx + 0.12, Y + H, z1], wood(0x6b4426, 0.7), { step: 1, faces: '-y+x-x', mat: 'wood' });
  // walls: panelling to 1.1 m, a timber rail, then deep red damask paper (the west wall's door is below)
  const BASE = C(0x1c120c);
  for (const [[ax, az, bx, bz], face] of [[[x0 - T, z0 - T, x0, z1 + T], '+x'], [[x1, z0 - T, x1 + T, z1 + T], '-x'], [[x0, z0 - T, x1, z0], '+z'], [[x0, z1, x1, z1 + T], '-z']]) {
    B.box([ax, Y, az], [bx, Y + 1.05, bz], W, { step: 0.4, faces: face, mat: 'panel' });
    B.box([ax, Y + 1.05, az], [bx, Y + 1.2, bz], wood(0x8a5a2e), { step: 1, faces: face, mat: 'top' });
    B.box([ax, Y + 1.2, az], [bx, Y + H, bz], W, { step: 0.4, faces: face, mat: 'paper' });
  }
  // skirting
  B.box([x0, Y, z0], [x1, Y + 0.16, z0 + 0.05], BASE, { faces: '+z', step: 1, mat: 'paint' });
  B.box([x0, Y, z1 - 0.05], [x1, Y + 0.16, z1], BASE, { faces: '-z', step: 1, mat: 'paint' });
  B.box([x0, Y, z0], [x0 + 0.05, Y + 0.16, z1], BASE, { faces: '+x', step: 1, mat: 'paint' });
  B.box([x1 - 0.05, Y, z0], [x1, Y + 0.16, z1], BASE, { faces: '-x', step: 1, mat: 'paint' });

  // ---- the street door (west wall) and the exit sign -----------------------------------------------------------------
  const zc = DOOR_IN.z;
  const DF = { mat: 'wood', step: 1 }, DFC = wood(0x6b4426, 0.5);
  B.box([x0, Y, zc - 0.62], [x0 + 0.1, Y + 2.35, zc - 0.5], DFC, { ...DF, faces: '+x+z-z+y' }); // frame
  B.box([x0, Y, zc + 0.5], [x0 + 0.1, Y + 2.35, zc + 0.62], DFC, { ...DF, faces: '+x+z-z+y' });
  B.box([x0, Y + 2.2, zc - 0.62], [x0 + 0.1, Y + 2.35, zc + 0.62], DFC, { ...DF, faces: '+x-y' });
  B.box([x0 + 0.06, Y + 2.42, zc - 0.28], [x0 + 0.1, Y + 2.62, zc + 0.28], [0.1, 0.85, 0.3], { faces: '+x', emit: true, step: 1, mat: 'emit' }); // EXIT

  // ---- the bar --------------------------------------------------------------------------------------------------------
  const BRASS = C(0xd9a54a);
  const BR = { mat: 'brass', step: 1 };
  B.box([-204.15, Y, 133.2], [-203.0, Y + 1.0, 141.0], W, { step: 0.4, mat: 'panel' }); // body
  B.box([-204.4, Y + 1.0, 133.05], [-202.85, Y + 1.1, 141.15], W, { step: 0.4, mat: 'top' }); // top
  B.box([-204.24, Y + 0.16, 133.4], [-204.1, Y + 0.2, 140.8], BRASS, { ...BR, faces: '-x+y' }); // the foot rail
  for (let z = 133.7; z < 140.9; z += 1.8) B.box([-204.3, Y + 0.12, z - 0.02], [-204.18, Y + 0.24, z + 0.02], BRASS, { ...BR, faces: '-x' });
  for (const z of [135.4, 136.2, 137.0]) { B.box([-203.7, Y + 1.1, z - 0.03], [-203.64, Y + 1.38, z + 0.03], BRASS, BR); B.box([-203.76, Y + 1.34, z - 0.03], [-203.52, Y + 1.4, z + 0.03], BRASS, BR); } // taps
  for (const [x, z] of STOOLS) { // stools: a seat on a post and a foot ring
    B.cyl(x, z, Y + 0.7, Y + 0.78, 0.23, 0.23, W, { seg: 12, mat: 'leather' });
    B.cyl(x, z, Y, Y + 0.7, 0.03, 0.03, BRASS, { seg: 8, cap: false, mat: 'brass' });
    B.cyl(x, z, Y + 0.05, Y + 0.09, 0.2, 0.2, BRASS, { seg: 10, cap: false, mat: 'brass' });
  }
  // the back bar: a mirror, three shelves of bottles, a cabinet
  B.box([x1 - 0.06, Y + 1.0, 132.5], [x1, Y + 2.5, 140.6], [0.8, 0.85, 0.82], { faces: '-x', step: 0.5, mat: 'mirror' });
  B.box([x1 - 0.7, Y, 132.5], [x1 - 0.05, Y + 1.0, 140.6], W, { step: 0.5, mat: 'panel' });
  B.box([x1 - 0.75, Y + 1.0, 132.5], [x1 - 0.02, Y + 1.04, 140.6], W, { step: 0.5, mat: 'top' });
  B.box([x1 - 0.08, Y + 0.97, 132.44], [x1, Y + 2.56, 132.5], BRASS, { ...BR, faces: '+z-x' }); B.box([x1 - 0.08, Y + 0.97, 140.6], [x1, Y + 2.56, 140.66], BRASS, { ...BR, faces: '-z-x' });
  const BOTTLES = [C(0xb8742a), C(0x2f6b3a), C(0x6fa9a0), C(0x9a1f24), C(0xd8c98a), C(0x3b5a96), C(0xa4642a)];
  for (const sy of [1.45, 1.9, 2.35]) {
    B.box([x1 - 0.34, Y + sy - 0.03, 132.5], [x1 - 0.04, Y + sy, 140.6], wood(0x6b4426), { step: 1, mat: 'wood' });
    for (let z = 132.75, n = 0; z < 140.4; z += 0.26, n++) {
      const col = BOTTLES[Math.floor(hash(n, sy * 10) * BOTTLES.length)], tall = 0.2 + hash(n, sy) * 0.1;
      B.cyl(x1 - 0.2, z, Y + sy, Y + sy + tall, 0.045, 0.045, col, { seg: 8, mat: 'glass' });
      B.cyl(x1 - 0.2, z, Y + sy + tall, Y + sy + tall + 0.1, 0.017, 0.017, col, { seg: 6, mat: 'glass' });
    }
  }
  // glasses on the counter
  for (const z of [134.6, 138.2, 139.0]) B.cyl(-203.55, z, Y + 1.1, Y + 1.2, 0.035, 0.045, [0.8, 0.85, 0.85], { seg: 8, mat: 'glass' });

  // ---- tables, stools, the booth ----------------------------------------------------------------------------------
  for (const [x, z] of TABLES) {
    B.cyl(x, z, Y + 0.72, Y + 0.78, 0.45, 0.45, W, { seg: 14, mat: 'top' });
    B.cyl(x, z, Y, Y + 0.72, 0.05, 0.05, BRASS, { seg: 8, cap: false, mat: 'brass' });
    B.cyl(x, z, Y, Y + 0.04, 0.25, 0.25, BRASS, { seg: 10, mat: 'brass' });
    B.cyl(x, z, Y + 0.78, Y + 0.84, 0.03, 0.02, [0.95, 0.75, 0.4], { seg: 6, emit: true, mat: 'emit' }); // a candle
  }
  for (const [x, z] of TSTOOLS) {
    B.cyl(x, z, Y + 0.42, Y + 0.48, 0.21, 0.21, W, { seg: 10, mat: 'leather' });
    B.cyl(x, z, Y, Y + 0.42, 0.03, 0.03, BRASS, { seg: 6, cap: false, mat: 'brass' });
  }
  const LD = { mat: 'leather', step: 0.5 };
  B.box([-212.4, Y + 0.05, 140.15], [-208.4, Y + 0.46, z1], DFC, { step: 1, mat: 'wood' }); // the booth: a bench along the wall
  B.box([-212.4, Y + 0.46, 140.15], [-208.4, Y + 0.56, z1 - 0.28], W, LD);
  B.box([-212.4, Y + 0.56, z1 - 0.28], [-208.4, Y + 1.3, z1], W, LD);
  B.box([-212.4, Y + 1.3, z1 - 0.3], [-208.4, Y + 1.36, z1], DFC, { step: 1, mat: 'wood' });
  B.box([-212.0, Y + 0.72, 138.9], [-208.8, Y + 0.78, 139.75], W, { step: 0.4, mat: 'top' });
  for (const x of [-211.2, -209.6]) B.box([x - 0.04, Y, 139.2], [x + 0.04, Y + 0.72, 139.45], DFC, { step: 1, mat: 'wood' });
  for (const x0c of [-212.2, -209.2]) { // two chairs across the table
    B.box([x0c, Y + 0.42, 137.85], [x0c + 0.6, Y + 0.5, 138.45], W, LD);
    B.box([x0c, Y, 137.85], [x0c + 0.06, Y + 0.42, 137.91], DFC, { step: 1, mat: 'wood' }); B.box([x0c + 0.54, Y, 137.85], [x0c + 0.6, Y + 0.42, 137.91], DFC, { step: 1, mat: 'wood' });
    B.box([x0c, Y + 0.5, 137.85], [x0c + 0.6, Y + 1.0, 137.92], W, LD);
  }
  // lamps hung from the beams: three over the bar, the green one over the booth
  const lamp = (x, z, y, shade, bulb) => {
    B.box([x - 0.008, y, z - 0.008], [x + 0.008, Y + H - 0.28, z + 0.008], DARK, { step: 1, faces: '+x+z', mat: 'paint' });
    B.cyl(x, z, y, y + 0.22, 0.26, 0.05, shade, { seg: 12, cap: true, mat: 'paint' });
    B.cyl(x, z, y - 0.03, y + 0.02, 0.07, 0.04, bulb, { seg: 8, emit: true, mat: 'emit' });
  };
  for (const z of [134.6, 136.5, 138.4]) lamp(-204.9, z, Y + 2.1, C(0x1a2a22), [3.0, 2.2, 1.2]);
  lamp(-210.4, 139.3, Y + 1.65, C(0x1f5a3a), [2.4, 3.0, 1.4]); // the booth lamp

  // ---- the jukebox, the office door, the phone, pictures -------------------------------------------------------------
  const JB = C(0x4a1a2a);
  B.box([-206.6, Y, 140.9], [-205.4, Y + 1.35, z1], JB, { step: 0.4, mat: 'paint' });
  B.cyl(-206.0, 141.0, Y + 1.35, Y + 1.35 + 0.01, 0.6, 0.6, JB, { seg: 6, cap: false, mat: 'paint' });
  B.box([-206.5, Y + 1.0, 140.86], [-205.5, Y + 1.5, 140.9], [1.8, 0.9, 0.25], { faces: '-z', emit: true, step: 1, mat: 'emit' }); // the amber window
  B.box([-206.5, Y + 0.45, 140.86], [-205.5, Y + 0.95, 140.9], [0.15, 0.7, 0.8], { faces: '-z', emit: true, step: 1, mat: 'emit' });
  B.box([-206.55, Y + 1.5, 140.88], [-205.45, Y + 1.56, 140.92], [1.2, 0.3, 0.7], { faces: '-z', emit: true, step: 1, mat: 'emit' });
  B.box([-203.5, Y, z0 + 0.02], [-202.0, Y + 2.15, z0 + 0.08], W, { faces: '+z', step: 0.4, mat: 'panel' }); // the back office door
  B.box([-203.6, Y, z0], [-203.5, Y + 2.25, z0 + 0.12], DFC, { faces: '+z+x', step: 1, mat: 'wood' }); B.box([-202.0, Y, z0], [-201.9, Y + 2.25, z0 + 0.12], DFC, { faces: '+z-x', step: 1, mat: 'wood' });
  B.box([-203.6, Y + 2.15, z0], [-201.9, Y + 2.25, z0 + 0.12], DFC, { faces: '+z-y', step: 1, mat: 'wood' });
  B.box([-203.28, Y + 1.3, z0 + 0.08], [-202.22, Y + 1.9, z0 + 0.1], [0.55, 0.7, 0.5], { faces: '+z', emit: true, step: 1, mat: 'emit' }); // frosted glass
  B.box([-202.25, Y + 1.0, z0 + 0.08], [-202.15, Y + 1.04, z0 + 0.2], BRASS, BR); // handle
  B.box([-203.0, Y + 1.98, z0 + 0.08], [-202.5, Y + 2.08, z0 + 0.1], BRASS, { ...BR, faces: '+z' }); // OFFICE plate
  // the office phone on the wall: a black box with a handset and a dial
  B.box([-205.5, Y + 1.25, z0], [-204.95, Y + 1.7, z0 + 0.12], [0.05, 0.05, 0.06], { faces: '+z+x-x+y', step: 1, mat: 'paint' });
  B.box([-205.58, Y + 1.38, z0 + 0.1], [-205.48, Y + 1.7, z0 + 0.17], [0.03, 0.03, 0.04], { faces: '+z+x-x+y', step: 1, mat: 'paint' });
  B.cyl(-205.22, z0 + 0.12, Y + 1.43, Y + 1.46, 0.07, 0.07, BRASS, { seg: 10, cap: false, mat: 'brass' });
  for (const [px, pz, pw, ph, side, art] of [[-208, z0, 1.0, 0.7, 'n', 0x3a5a6a], [-211.3, z0, 0.7, 0.9, 'n', 0x7a5a2a], [-206.0, z0, 0.6, 0.5, 'n', 0x4a6a3a], [x0, 133.2, 0.7, 0.55, 'w', 0x8a3a3a], [x0, 140.0, 0.6, 0.8, 'w', 0x2a4a7a]]) {
    const cx = px, cz = pz, y = Y + 1.55;
    if (side === 'n') { B.box([cx - pw / 2 - 0.05, y - 0.05, cz], [cx + pw / 2 + 0.05, y + ph + 0.05, cz + 0.06], BRASS, { ...BR, faces: '+z' }); B.box([cx - pw / 2, y, cz + 0.06], [cx + pw / 2, y + ph, cz + 0.07], C(art), { faces: '+z', step: 1, mat: 'paint' }); }
    else { B.box([cx, y - 0.05, cz - pw / 2 - 0.05], [cx + 0.06, y + ph + 0.05, cz + pw / 2 + 0.05], BRASS, { ...BR, faces: '+x' }); B.box([cx + 0.06, y, cz - pw / 2], [cx + 0.07, y + ph, cz + pw / 2], C(art), { faces: '+x', step: 1, mat: 'paint' }); }
  }

  // ---- materials: Poly Haven CC0 sets in assets/pbr/<name>/ (credited in CREDITS.md), world-metre UVs ------------------
  const lowTier = QUALITY === 'low';
  const texSet = (name, tile, mat = {}, Mat = THREE.MeshStandardNodeMaterial) => {
    const map = pbrTexture(name, 'color'), nm = pbrTexture(name, 'normal'), rm = pbrTexture(name, 'rough');
    for (const t of [map, nm, rm]) t.repeat.set(1 / tile, 1 / tile);
    return new Mat({ vertexColors: true, map, normalMap: lowTier ? null : nm, roughnessMap: rm, metalness: 0, roughness: 1, ...mat });
  };
  const mats = {
    floor: texSet('floorboards', 1.6, { color: new THREE.Color(1.5, 1.05, 0.75) }),
    panel: texSet('panelling', 1.0, { color: new THREE.Color(1.5, 1.35, 1.2) }),
    paper: texSet('wallpaper', 1.2, { color: new THREE.Color(0.8, 0.8, 0.8) }),
    ceil: texSet('plaster', 1.5, { color: new THREE.Color(0.5, 0.35, 0.26) }),
    wood: texSet('bartop', 0.8, { color: new THREE.Color(1.3, 1.1, 0.95) }),
    top: texSet('bartop', 0.8, { color: new THREE.Color(1.5, 1.2, 1.0), clearcoat: 1, clearcoatRoughness: 0.06 }, THREE.MeshPhysicalNodeMaterial),
    leather: texSet('leather', 0.5, { color: new THREE.Color(1.1, 0.9, 0.9) }),
    brass: new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 1, roughness: 0.26 }),
    paint: new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0, roughness: 0.6 }),
    glass: new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, metalness: 0, roughness: 0.04, ior: 1.5, transparent: true, opacity: 0.8, color: new THREE.Color(0.7, 0.7, 0.7) }),
    mirror: new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 1, roughness: 0.05 }),
    emit: new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false })
  };
  mats.glass.emissiveNode = vertexColor().mul(0.75); // (so the bottles still read in the dark)
  const CAST = new Set(['panel', 'wood', 'top', 'leather', 'brass', 'paint']);
  const roomMesh = new THREE.Group(); // (the room: one mesh per material, drawn only while the player is inside)
  roomMesh.name = 'QuietRoom';
  for (const [name, mat] of Object.entries(mats)) {
    const me = new THREE.Mesh(B.geometry(name), mat);
    me.name = 'QuietRoom_' + name;
    me.frustumCulled = false;
    me.castShadow = CAST.has(name);
    me.receiveShadow = name !== 'emit' && name !== 'glass';
    roomMesh.add(me);
  }
  // the neon over the back bar, and the street sign on the outside
  const neonTex = signTexture('QUIET ROOM', { fg: '#ff5a9a', bg: '#000', glow: 18, font: '700 78px "Playfair Display", Georgia, serif', w: 640, h: 160 });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicNodeMaterial({ map: neonTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  neon.position.set(x1 - 0.04, Y + 2.78, 136.5);
  neon.rotation.y = -Math.PI / 2;
  neon.frustumCulled = false;

  // ---- the real lights (only while the player is inside) ----------------------------------------------------------------
  const roomLights = [];
  const roomLightGroup = new THREE.Group();
  roomLightGroup.name = 'QuietRoomLights';
  const addLight = (L, name) => { L.name = 'QuietRoomLight_' + name; L.visible = false; roomLights.push(L); roomLightGroup.add(L); return L; };
  for (const [i, z] of [134.6, 136.5, 138.4].entries()) { // the pendants: spots from just under each shade; the middle one casts a shadow
    const s = addLight(new THREE.SpotLight(0xffa955, LIGHT.pendant, 8, 1.05, 0.75, 2), 'pendant' + i);
    s.position.set(-204.9, Y + 2.04, z);
    s.target.position.set(-204.9, Y, z);
    if (i === 1 && Q.shadows && !location.search.includes("noshadow")) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.camera.near = 0.1; s.shadow.camera.far = 4; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.02; }
    roomLightGroup.add(s.target);
  }
  { // the booth lamp: a spot down from under its green shade (a point light washed the ceiling green)
    const b = addLight(new THREE.SpotLight(0xf2e2a8, LIGHT.booth, 5, 1.0, 0.8, 2), 'booth');
    b.position.set(-210.4, Y + 1.6, 139.3); b.target.position.set(-210.4, Y, 139.3); roomLightGroup.add(b.target);
  }
  // a soft warm fill over the middle of the room, so the walls and floor read between the pools of lamp light
  addLight(new THREE.PointLight(0xffc890, LIGHT.fill, 9, 1.4), 'fill').position.set(-209.0, Y + 2.8, 136.5);
  addLight(new THREE.PointLight(0xffa040, LIGHT.backbar, 6, 2), 'backbar').position.set(-202.0, Y + 2.3, 136.5);
  if (!lowTier) {
    addLight(new THREE.PointLight(0xff4f90, LIGHT.neon, 5, 2), 'neon').position.set(x1 - 0.6, Y + 2.75, 136.5);
    addLight(new THREE.PointLight(0xc050d0, LIGHT.jukebox, 3.5, 2), 'jukebox').position.set(-206.0, Y + 1.2, 140.4);
  }

  // ---- the street door, outside ----------------------------------------------------------------------------------------
  const groundY = cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? 0.22;
  const outB = makeBuilder([], [1, 1, 1], [], false); // (the street is lit by the day: plain colours, a glow where lamps are)
  const FX = DOOR_OUT.x, DZ = DOOR_OUT.z, P = 0.16; // the facade, how far the frame stands out
  const GY = groundY;
  const FRAME = C(0x24150c);
  outB.box([FX - P, GY, DZ - 0.95], [FX, GY + 2.6, DZ - 0.78], FRAME, { step: 1 });
  outB.box([FX - P, GY, DZ + 0.78], [FX, GY + 2.6, DZ + 0.95], FRAME, { step: 1 });
  outB.box([FX - P, GY + 2.45, DZ - 0.95], [FX, GY + 2.6, DZ + 0.95], FRAME, { step: 1 });
  // (the door: makeSwingDoor below, pulled open on to the street)
  // a striped awning over it, and the lamps either side
  outB.box([FX - 1.0, GY + 2.62, DZ - 1.25], [FX - 0.02, GY + 2.72, DZ + 1.25], C(0x1d3b2c), { step: 1, faces: '-x+y-y' });
  outB.box([FX - 1.0, GY + 2.42, DZ - 1.25], [FX - 0.9, GY + 2.72, DZ + 1.25], C(0x1d3b2c), { step: 1, faces: '-x' });
  for (const s of [-1, 1]) {
    outB.box([FX - 0.12, GY + 1.9, DZ + s * 1.12 - 0.05], [FX, GY + 2.3, DZ + s * 1.12 + 0.05], FRAME, { step: 1 });
    outB.box([FX - 0.22, GY + 2.0, DZ + s * 1.12 - 0.09], [FX - 0.12, GY + 2.22, DZ + s * 1.12 + 0.09], [1.6, 1.15, 0.6], { emit: true, step: 1 });
  }
  const outMesh = new THREE.Mesh(outB.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
  outMesh.name = 'QuietRoomDoor';
  const signTex = signTexture('THE QUIET ROOM', { fg: '#e3bf6a', bg: '#14100c', font: '700 70px "Playfair Display", Georgia, serif' });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.78), new THREE.MeshBasicNodeMaterial({ map: signTex, fog: false }));
  sign.position.set(FX - 0.108, GY + 3.25, DZ);
  sign.rotation.y = -Math.PI / 2;
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 3.55), new THREE.MeshBasicNodeMaterial({ color: 0x1b140e, fog: false }));
  signBack.position.set(FX - 0.05, GY + 3.25, DZ);
  // the soft marker on the footpath: a warm pool of light that breathes
  const gc = document.createElement('canvas');
  gc.width = gc.height = 128;
  { const g = gc.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,200,120,0.95)'); gr.addColorStop(0.55, 'rgba(255,160,70,0.4)'); gr.addColorStop(1, 'rgba(255,140,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const glowTex = new THREE.CanvasTexture(gc);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  glow.position.set(FX - 1.3, GY + 0.04, DZ);
  glow.renderOrder = 3;

  const group = new THREE.Group();
  group.name = 'Interiors';
  group.add(roomMesh, neon, outMesh, sign, signBack, glow, roomLightGroup);
  // ---- the doors (js/door-scene.js): pulled open on to the street, and into the room from inside ----------------------
  const WOODDOOR = { frame: 0x3a2314, panel: 0x3a2314, glass: 0xffa04a, glassFrom: 0.95, glassTo: 2.25, handle: 0xd2a24a, thick: 0.05 };
  const outDoor = makeSwingDoor({ hinge: { x: FX - 0.03, y: GY, z: DZ - 0.78 }, t: { x: 0, z: 1 }, n: { x: -1, z: 0 }, w: 1.56, h: 2.45, style: WOODDOOR });
  const outView = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 2.45), new THREE.MeshBasicNodeMaterial({ map: doorwayTexture('#ffc27a', '#2a170c'), fog: false }));
  outView.position.set(FX - 0.003, GY + 1.225, DZ); outView.rotation.y = -Math.PI / 2;
  const inDoor = makeSwingDoor({ hinge: { x: x0 + 0.045, y: Y, z: DOOR_IN.z - 0.5 }, t: { x: 0, z: 1 }, n: { x: 1, z: 0 }, w: 1.0, h: 2.2, style: { ...WOODDOOR, panel: 0x4a2c18, frame: 0x4a2c18, glass: 0x5a7ab8, glassFrom: 1.15, glassTo: 2.05 } });
  const inView = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.2), new THREE.MeshBasicNodeMaterial({ map: doorwayTexture('#9fb6e0', '#141c2a'), fog: false }));
  inView.position.set(x0 + 0.012, Y + 1.1, DOOR_IN.z); inView.rotation.y = Math.PI / 2;
  group.add(outDoor.root, outView);
  roomMesh.add(inDoor.root, inView); // (drawn with the room)
  const watchOut = {}, watchIn = {};
  roomMesh.visible = neon.visible = false; // until the player goes in (setInside)
  scene.add(group);
  group.updateMatrixWorld(true);
  for (const o of group.children) { o.matrixAutoUpdate = false; o.updateMatrix(); o.updateMatrixWorld(true); }

  // ---- colliders and ground ---------------------------------------------------------------------------------------------
  const walls = [
    [x0 - 1, z0 - 1, x0, z1 + 1], [x1, z0 - 1, x1 + 1, z1 + 1], [x0, z0 - 1, x1, z0], [x0, z1, x1, z1 + 1]
  ].map(([ax, az, bx, bz]) => ({ minX: ax, minZ: az, maxX: bx, maxZ: bz, minY: Y - 1, maxY: Y + H + 1, room: true }));
  const furniture = solids.map((s) => ({ minX: s.x0, minZ: s.z0, maxX: s.x1, maxZ: s.z1, minY: Y - 0.5, maxY: Y + s.h, room: true }));
  cm.colliders.push(...walls, ...furniture);
  cm._colliderCells = null; // (indexed again on the next collision query)
  (cm.extraGround ||= []).push((x, z) => (inside && x > x0 - 1 && x < x1 + 1 && z > z0 - 1 && z < z1 + 1 ? Y : null));

  // ---- the UI: the prompt, the fade ----------------------------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `
.in-prompt { position: fixed; left: 50%; bottom: 212px; transform: translateX(-50%); z-index: 31; padding: 7px 14px; border-radius: 999px; background: rgba(10,12,16,.78);
  color: #fff; font: 600 14px/1 Inter, system-ui, sans-serif; cursor: pointer; white-space: nowrap; pointer-events: auto; border: 0; }
.in-prompt[hidden] { display: none; }
.in-prompt kbd { display: inline-block; min-width: 18px; margin-right: 6px; padding: 2px 5px; border-radius: 5px; background: #ffd23f; color: #111; font: 800 12px/1.2 Inter, sans-serif; text-align: center; }
.in-fade { position: fixed; inset: 0; background: #000; opacity: 0; pointer-events: none; z-index: 70; }
body.in-room #minimap-card { display: none; }
`;
  document.head.append(style);
  const elPrompt = document.createElement('button');
  elPrompt.type = 'button';
  elPrompt.className = 'in-prompt';
  elPrompt.hidden = true;
  document.body.append(elPrompt);
  const elFade = document.createElement('div');
  elFade.className = 'in-fade';
  document.body.append(elFade);

  // ---- the room's environment map: a warm, simple room (PMREM, built once on the first visit) for the metal and glass ----
  let roomEnv = null;
  function ensureEnv() {
    const pm = lightingSystem?.pmremGenerator;
    if (roomEnv || !pm) return;
    const es = new THREE.Scene();
    const face = (c) => new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(...c), side: THREE.BackSide });
    const wallC = [0.3, 0.07, 0.06];
    const box = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, H, z1 - z0), [face(wallC), face(wallC), face([0.05, 0.035, 0.03]), face([0.1, 0.06, 0.035]), face(wallC), face(wallC)]);
    box.position.set(0, H / 2 - 1.3, 0); // (the room's centre is the origin: the same axes as the real room)
    es.add(box);
    const glow = (w, hh, px, py, pz, ry, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(px - (x0 + x1) / 2, py - Y - 1.3, pz - (z0 + z1) / 2); m.rotation.y = ry; es.add(m); };
    for (const z of [134.6, 136.5, 138.4]) glow(0.7, 0.7, -204.9, Y + 2.0, z, 0, [14, 8, 3]); // the pendants
    glow(0.6, 0.12, -205.0, Y + 1.0, 136.5, 0, [0, 0, 0]);
    glow(1.8, 1.0, x1 - 0.1, Y + 1.8, 136.5, Math.PI / 2, [5, 3, 1.4]); // the back bar's glow
    glow(2.0, 0.3, x1 - 0.1, Y + 2.8, 136.5, Math.PI / 2, [9, 1.5, 4]); // the neon
    glow(1.0, 2.0, x0 + 0.1, Y + 1.1, 136.5, Math.PI / 2, [1.6, 2.0, 3.2]); // the street door
    glow(1.0, 1.0, -206.0, Y + 1.0, z1 - 0.1, 0, [4, 2, 0.6]); // the jukebox
    roomEnv = pm.fromScene(es, 0.02);
    mats.mirror.envMap = roomEnv.texture; mats.mirror.envMapIntensity = 1.3; mats.mirror.needsUpdate = true;
    for (const k of ['brass', 'glass', 'top']) { mats[k].envMap = roomEnv.texture; mats[k].needsUpdate = true; }
    mats.brass.envMapIntensity = 1.2;
  }

  // ---- state -------------------------------------------------------------------------------------------------------------------
  let fade = null; // { to: 'in' | 'out', t, moved }
  let promptFor = '';
  const saved = { sun: 0, hemi: 0, sky: 0, ground: 0, env: 0, rain: false };
  const person = () => cm.entities.person;
  const m = () => ref.missionSystem;
  const stepNow = () => m()?.step || null;
  const cinematic = () => document.body.classList.contains('cinematic') || document.body.classList.contains('cutscene');
  const hasStep = () => { const ms = m(); return !!(ms && ms.onJob); };

  // may the player go through the door now? On foot, no cut scene or choice up, no police about; and on a job, only
  // when the step wants them in (or out)
  function mayEnter() {
    const ms = m();
    if (cm.activeMode !== 'person' || cinematic() || ms?.busy || fade) return false;
    if (ref.wanted && ref.wanted.stars > 0) return false;
    if (hasStep()) { const s = stepNow(); return !!(s && (s.enter || s.inside)); }
    return true;
  }
  const mayLeave = () => cm.activeMode === 'person' && !cinematic() && !m()?.busy && !fade;

  function beginFade(to) { fade = { to, t: 0, moved: false }; cm.resetInput(); }

  function applyIndoorLight(on) {
    const L = lightingSystem;
    if (!L) return;
    if (on) {
      if (!saved.on) {
        saved.on = true;
        saved.sun = L.sunLight.intensity; saved.hemi = L.hemiLight.intensity;
        saved.sky = L.hemiLight.color.getHex(); saved.ground = L.hemiLight.groundColor.getHex();
        saved.env = scene.environmentIntensity; saved.envTex = scene.environment; saved.rain = !!L.rain?.visible; saved.preset = L.activePresetId;
      }
      L.sunLight.intensity = 0;
      L.hemiLight.color.setHex(0xffe2b8); L.hemiLight.groundColor.setHex(0x9a7a5a); L.hemiLight.intensity = INDOOR.hemi;
      if (!location.search.includes("noenv")) ensureEnv();
      if (roomEnv) scene.environment = roomEnv.texture;
      scene.environmentIntensity = INDOOR.env;
      for (const l of roomLights) l.visible = true;
      if (L.rain) L.rain.visible = false;
    } else if (saved.on) {
      saved.on = false;
      for (const l of roomLights) l.visible = false;
      if (saved.envTex !== undefined) scene.environment = saved.envTex;
      if (L.activePresetId !== saved.preset) L.applyPreset(L.activePresetId, true); // (the time of day changed while in here)
      else {
        L.sunLight.intensity = saved.sun; L.hemiLight.intensity = saved.hemi;
        L.hemiLight.color.setHex(saved.sky); L.hemiLight.groundColor.setHex(saved.ground);
        scene.environmentIntensity = saved.env;
        if (L.rain) L.rain.visible = saved.rain;
      }
    }
  }

  function setInside(v, { place = true } = {}) {
    roomMesh.visible = neon.visible = !!v; if (!v) for (const l of roomLights) l.visible = false; // (never drawn from the street: it is unculled and ~16k triangles)
    if (v) {
      inside = true;
      document.body.classList.add('in-room');
      if (place) cm.placePerson(ARRIVE.x, Y, ARRIVE.z, ARRIVE.heading);
      ref.wanted?.reset?.();
    } else {
      if (place) {
        inside = false;
        cm.placePerson(STAND_OUT.x, cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? 0.22, STAND_OUT.z, STAND_OUT.heading);
      }
      inside = false;
      document.body.classList.remove('in-room');
      applyIndoorLight(false);
      cast?.setActor('qr_ruby', null, null);
    }
    cameraSystem?.resetForTeleport?.();
  }

  function go(to) { // the doors: walked through (js/door-scene.js), or a fade out, a move and a fade in
    if (fade || doorScene?.active) return false;
    if (to === 'in' ? !mayEnter() || inside : !inside || !mayLeave()) return false;
    const p = person().position, near = to === 'in' ? Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < 4 : Math.hypot(p.x - DOOR_IN.x, p.z - DOOR_IN.z) < 4;
    if (doorScene && near) { // (shown out by a job from across the room: the fade)
      const into = to === 'in';
      return doorScene.play({
        a: into ? { door: outDoor, y: groundY } : { door: inDoor, y: Y, camOut: 3.2, camSide: 1.6 },
        swap: () => setInside(into),
        b: into ? { door: inDoor, y: Y, to: ARRIVE, heading: ARRIVE.heading } : { door: outDoor, y: groundY, to: STAND_OUT, heading: STAND_OUT.heading + 1.3 }
      });
    }
    beginFade(to);
    return true;
  }
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF' || e.repeat || (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT'))) return;
    const k = doorNear();
    if (!k) return;
    e.stopImmediatePropagation(); // (this F is for the door, not for a car or a passer-by)
    go(k);
  }, true);
  elPrompt.addEventListener('click', (e) => { e.stopPropagation(); const k = doorNear(); if (k) go(k); });

  // which door the player is at (and may use): 'in', 'out', or null
  function doorNear() {
    if (fade) return null;
    const p = person().position;
    if (!inside) return Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < REACH_OUT && p.y < Y - 50 && mayEnter() ? 'in' : null;
    return Math.hypot(p.x - DOOR_IN.x, p.z - DOOR_IN.z) < REACH_IN && mayLeave() ? 'out' : null;
  }

  let clock = 0;
  function update(dt, elapsed) {
    clock += dt;
    const p = person().position;
    // teleported away from in here (the Jobs list, a new spot): nothing of the room is left on
    if (inside && !fade && (p.y < Y - 50 || cm.activeMode !== 'person')) {
      inside = false;
      document.body.classList.remove('in-room');
      applyIndoorLight(false);
      cast?.setActor('qr_ruby', null, null);
    }
    // the fade
    if (fade) {
      fade.t += dt;
      const k = Math.min(1, fade.t / FADE);
      if (!fade.moved) elFade.style.opacity = String(k);
      else elFade.style.opacity = String(1 - Math.min(1, (fade.t - fade.hold) / FADE));
      if (!fade.moved && fade.t >= FADE) {
        fade.moved = true; fade.hold = fade.t + 0.12;
        setInside(fade.to === 'in');
        elFade.style.opacity = '1';
      }
      if (fade.moved && fade.t >= fade.hold + FADE) { fade = null; elFade.style.opacity = '0'; }
    }
    if (inside) {
      if (!fade || fade.moved) applyIndoorLight(true);
      if (ref.wanted && (ref.wanted.stars > 0 || ref.wanted.heat > 0)) ref.wanted.reset();
      if (p.x < x0 + 0.3 || p.x > x1 - 0.3 || p.z < z0 + 0.3 || p.z > z1 - 0.3) { p.x = Math.min(x1 - 0.5, Math.max(x0 + 0.5, p.x)); p.z = Math.min(z1 - 0.5, Math.max(z0 + 0.5, p.z)); }
      // a job that has moved on to a step out in the street: shown out
      const s = stepNow();
      if (!fade && hasStep() && s && !s.inside && !s.enter && !cinematic() && !m().busy) go('out');
      else if (!fade && hasStep() && !s && !m()?.inCut) { /* (between a job's steps) */ }
    }
    // Ruby at the bar when there is a till to hand over
    if (inside && ref.empire && !hasStep() && ref.empire.tillReady) {
      const q = PLACES.QR_RUBY;
      cast?.setActor('qr_ruby', STORY_CAST.Ruby, { x: q.x, y: Y, z: q.z, heading: -Math.PI / 2, ease: 7 }, 'idle');
    } else if (inside) cast?.setActor('qr_ruby', null, null);
    // walking into the door takes you through (a cut scene: js/door-scene.js)
    if (doorScene && !fade) {
      if (!inside && doorScene.watch(watchOut, outDoor, { u0: -0.6, u1: 2.2, v: 2.6 }, dt, p.y < Y - 50 && mayEnter() && doorScene.calm())) go('in');
      if (inside && doorScene.watch(watchIn, inDoor, { u0: -0.5, u1: 1.5, v: 1.6 }, dt, mayLeave())) go('out');
    }
    // the prompt (none with the walk-in doors: F still works at them)
    const k = fade || doorScene ? null : doorNear();
    const label = k === 'in' ? 'Go in' : k === 'out' ? 'Go out' : '';
    if (label !== promptFor) {
      promptFor = label;
      elPrompt.hidden = !label;
      elPrompt.replaceChildren();
      if (label) { const kb = document.createElement('kbd'); kb.textContent = 'F'; elPrompt.append(kb, document.createTextNode(label)); }
    }
    // the door's pool of light breathes; brighter when it is the way on
    glow.material.opacity = 0.55 + Math.sin(clock * 2.2) * 0.2;
    const want = !inside && (cm.activeMode === 'person') && Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < 120;
    if (glow.visible !== want) glow.visible = want;
    void elapsed;
  }

  // keep the camera inside the room: pulled in along the line to the player until it is
  const _head = new THREE.Vector3();
  function postCamera(camera) {
    if (!inside) return;
    const q = person().position;
    _head.set(q.x, q.y + 1.5, q.z);
    const c = camera.position;
    let t = 1;
    const lim = [[x0 + 0.3, x1 - 0.3], [Y + 0.3, Y + H - 0.2], [z0 + 0.3, z1 - 0.3]];
    const hv = [_head.x, _head.y, _head.z], cv = [c.x, c.y, c.z];
    for (let a = 0; a < 3; a++) {
      const d = cv[a] - hv[a];
      if (cv[a] > lim[a][1] && d > 1e-6) t = Math.min(t, (lim[a][1] - hv[a]) / d);
      else if (cv[a] < lim[a][0] && d < -1e-6) t = Math.min(t, (lim[a][0] - hv[a]) / d);
    }
    if (t < 1) {
      t = Math.max(0.12, t);
      c.set(hv[0] + (cv[0] - hv[0]) * t, hv[1] + (cv[1] - hv[1]) * t, hv[2] + (cv[2] - hv[2]) * t);
      c.x = Math.min(x1 - 0.3, Math.max(x0 + 0.3, c.x)); c.z = Math.min(z1 - 0.3, Math.max(z0 + 0.3, c.z)); c.y = Math.min(Y + H - 0.2, Math.max(Y + 0.3, c.y));
      camera.lookAt(cameraSystem.currentLookAt);
      camera.updateMatrixWorld();
    }
  }

  return {
    update,
    postCamera,
    ROOM,
    attach(o) { Object.assign(ref, o); },
    get inside() { return inside; },
    get fading() { return !!fade || !!doorScene?.active; },
    get triangles() { return B.verts; },
    /** Where a saved game puts the player when it is saved in here: the street door */
    get exitSpot() { return { x: STAND_OUT.x, y: groundY, z: STAND_OUT.z, heading: STAND_OUT.heading }; },
    get door() { return { ...STAND_OUT, y: groundY }; },
    /** A few steps in from the street door, facing it (for scripted checks) */
    exitApproach: { x: ROOM.x0 + 2.4, y: ROOM.y, z: DOOR_IN.z, heading: -Math.PI / 2 },
    /** Through the door now (scripted checks, no fade) */
    enter() { if (!inside) { setInside(true); fade = null; elFade.style.opacity = '0'; } },
    leave() { if (inside) { setInside(false); fade = null; elFade.style.opacity = '0'; } },
    /** F at a door, as the player would */
    use() { const k = doorNear(); return k ? go(k) : false; },
    debug() { return { inside, lit: !!saved.on, fade: fade ? fade.to : null, prompt: promptFor, door: doorNear(), verts: B.verts, colliders: walls.length + furniture.length }; }
  };
}

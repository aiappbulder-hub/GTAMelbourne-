// Flinders Street Station's hall: up the steps, in through the great arch under the clocks at Flinders and Swanston, and
// out again by the Flinders St door or down the passage on to the platforms.
//
// The openings are cut in the station's own model (tools/fss/build_fss.py: STEPS, PORTAL_H, FLINDERS_DOOR and PLATFORM_DOOR
// there are the numbers here), and this module builds everything behind them: a sealed room (tiled floor, tiled and
// plastered walls, a ceiling on iron columns with a lantern under the dome, ticket gates, departure boards, a coffee
// window, seats), so from outside you see the hall and never through it. It is lit by its own lamps, baked into the
// vertices once, like the bar's (js/interiors.js), so it looks the same in any weather and costs four draw calls.
//
//  - Ground: groundHeight() for controllerManager.extraGround (steps, hall, street door's stairs, passage); each tread is flat with a
//    short rise at its edge, so the walk up is a climb and not a string of jumps.
//  - Colliders: the pavilion's one solid block is lifted to the ceiling and the walls round the openings put under it.
//  - Camera: postCamera() pulls the follow camera in along its line to the player until it is in the open or in the hall.
import * as THREE from 'three/webgpu';
import { terrainHeight } from './terrain.js';
import { blockAt } from './city-config.js';
import { createPlacedPeople } from './placed-people.js';

// ---- the plan (world x, z; metres) -------------------------------------------------------------------------------------
const P0 = [-36.2, 250.4], P1 = [-23.3, 263.2], LEN = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]); // the corner's face
const UX = (P1[0] - P0[0]) / LEN, UZ = (P1[1] - P0[1]) / LEN, NX = UZ, NZ = -UX; // along it, and out of it
const MID = LEN / 2, HALF = 4.7 * (LEN / 15.06), DEEP = 0.9, DOOR_H = 5.3; // the way in under the clocks
const STEPS = { s0: 3.0, s1: 15.17, land: 0.6, run: 0.33, rise: 0.165, n: 18 };
const X0 = -61.5, X1 = -23.4, Z0 = 250.4, Z1 = 279.6, CEIL = 7.8;
const FD = { x0: -53.6, x1: -49.65, out: 249.25, sill: 250.95, rise: 0.158, run: 0.3, top: 4.0 }; // the Flinders St door
const PD = { z0: 276.05, z1: 279.6, xStair: -63, xOut: -70.05, rise: 0.157, run: 0.32, top: 1.9, h: 3.4 }; // the passage to the platforms
const GATE_X = -55.6;
const LANTERN = { x: -40.5, z: 266, r: 5.6, h: 5.4 };
const so = (x, z) => [(x - P0[0]) * UX + (z - P0[1]) * UZ, (x - P0[0]) * NX + (z - P0[1]) * NZ]; // (along, out)
const at = (s, o) => [P0[0] + UX * s + NX * o, P0[1] + UZ * s + NZ * o];
const inHall = (x, z, m = 0) => x > X0 + m && x < X1 - m && z > Z0 + m && z < Z1 - m && so(x, z)[1] < -DEEP - m;

// ---- a small mesh builder: flat pieces cut in cells, each corner lit once by the lamps ----------------------------------
function builder(lamps) {
  const G = {};
  const part = (k) => (G[k] ||= { pos: [], col: [], uv: [], idx: [] });
  const light = (p, n) => {
    let r = 0.5, g = 0.49, b = 0.47;
    for (const L of lamps) {
      const dx = L[0] - p[0], dy = L[1] - p[1], dz = L[2] - p[2], d = Math.hypot(dx, dy, dz) || 1, R = L[3];
      if (d > R) continue;
      const f = (1 - d / R) ** 2 * (0.3 + 0.7 * Math.max(0, (n[0] * dx + n[1] * dy + n[2] * dz) / d)) * L[4];
      r += f; g += f * 0.9; b += f * 0.72;
    }
    return [r, g, b];
  };
  // a flat piece from o along u and v (world vectors), facing n, uv from (u0, v0) to (u1, v1)
  function face(k, o, u, v, n, tone, { uv = null, cell = 1.6, glow = 0 } = {}) {
    const q = part(k), lu = Math.hypot(...u), lv = Math.hypot(...v), nu = Math.max(1, Math.round(lu / cell)), nv = Math.max(1, Math.round(lv / cell)), base = q.pos.length / 3;
    const c = new THREE.Color(tone), t = uv || [0, 0, 1, 1];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const a = i / nu, b = j / nv, p = [0, 1, 2].map((w) => o[w] + u[w] * a + v[w] * b), l = glow ? [glow, glow, glow] : light(p, n);
      q.pos.push(...p); q.uv.push(t[0] + (t[2] - t[0]) * a, t[1] + (t[3] - t[1]) * b); q.col.push(c.r * l[0], c.g * l[1], c.b * l[2]);
    }
    const flip = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] < 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1;
      if (flip) q.idx.push(a, d, b, b, d, e); else q.idx.push(a, b, d, b, e, d);
    }
  }
  const box = (x0, x1, y0, y1, z0, z1, tone, o = {}) => {
    const f = o.faces || '+x-x+y-y+z-z', dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, k = o.k || 'plain', w = { cell: 1.2, ...o };
    if (f.includes('+x')) face(k, [x1, y0, z0], [0, 0, dz], [0, dy, 0], [1, 0, 0], tone, w);
    if (f.includes('-x')) face(k, [x0, y0, z0], [0, 0, dz], [0, dy, 0], [-1, 0, 0], tone, w);
    if (f.includes('+z')) face(k, [x0, y0, z1], [dx, 0, 0], [0, dy, 0], [0, 0, 1], tone, w);
    if (f.includes('-z')) face(k, [x0, y0, z0], [dx, 0, 0], [0, dy, 0], [0, 0, -1], tone, w);
    if (f.includes('+y')) face(k, [x0, y1, z0], [dx, 0, 0], [0, 0, dz], [0, 1, 0], tone, w);
    if (f.includes('-y')) face(k, [x0, y0, z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0], tone, w);
  };
  // rings [[radius, y], ...] round (x, z), facing out (or in)
  const lathe = (x, z, prof, tone, { seg = 12, inward = false, glow = 0 } = {}) => {
    for (let i = 0; i < seg; i++) for (let j = 0; j + 1 < prof.length; j++) {
      const a = (i / seg) * 6.2832, b = ((i + 1) / seg) * 6.2832, m = (a + b) / 2, [r0, y0] = prof[j], [r1, y1] = prof[j + 1], s = inward ? -1 : 1;
      const A = [x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0], B = [x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0], C = [x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1], D = [x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1];
      const ny = r0 - r1, nh = y1 - y0, l = Math.hypot(ny, nh) || 1, n = [(Math.cos(m) * nh * s) / l, (ny * s) / l, (Math.sin(m) * nh * s) / l];
      const q = part('plain'), k = q.pos.length / 3, c = new THREE.Color(tone);
      for (const p of [A, B, C, D]) { const t = glow ? [glow, glow, glow] : light(p, n); q.pos.push(...p); q.uv.push(0, 0); q.col.push(c.r * t[0], c.g * t[1], c.b * t[2]); }
      const e1 = B.map((v, w) => v - A[w]), e2 = C.map((v, w) => v - A[w]), cr = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2];
      if (cr >= 0) q.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else q.idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  };
  const geometry = (k) => {
    const q = G[k], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3));
    g.setIndex(q.idx); g.computeVertexNormals();
    return g;
  };
  return { face, box, lathe, geometry, light };
}

const canvas = (w, h, draw, repeat = false) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
// the floor, 2.4 m to the picture: cream octagons with small black squares between, a terracotta one here and there
const floorTex = () => canvas(512, 512, (g) => {
  g.fillStyle = '#8f8877'; g.fillRect(0, 0, 512, 512);
  const T = 64;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const v = 205 + rnd() * 22, red = (i + j) % 8 === 0 || (i - j + 8) % 8 === 4, x = i * T, y = j * T, c = 15;
    g.fillStyle = red ? `rgb(${150 + rnd() * 18},${82 + rnd() * 10},${62 + rnd() * 8})` : `rgb(${v},${v - 9},${v - 32})`;
    g.beginPath(); g.moveTo(x + c, y + 1.5); g.lineTo(x + T - c, y + 1.5); g.lineTo(x + T - 1.5, y + c); g.lineTo(x + T - 1.5, y + T - c); g.lineTo(x + T - c, y + T - 1.5); g.lineTo(x + c, y + T - 1.5); g.lineTo(x + 1.5, y + T - c); g.lineTo(x + 1.5, y + c); g.fill();
  }
  g.fillStyle = '#2c2a28';
  for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) { g.save(); g.translate(i * T, j * T); g.rotate(Math.PI / 4); g.fillRect(-9, -9, 18, 18); g.restore(); }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(60,50,35,${rnd() * 0.07})`; g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 18, 1 + rnd() * 5); } // (scuffs)
}, true);
// the walls, 2 m wide and the hall's full height: green glazed tiles to 2 m, a chocolate band, cream tiles, then plaster and a frieze
const wallTex = () => canvas(256, 1024, (g, w, h) => {
  const m = h / CEIL, Y = (y) => h - y * m;
  g.fillStyle = '#e9e0c6'; g.fillRect(0, 0, w, h);
  const tiles = (y0, y1, tw, th, rgb, joint) => {
    g.fillStyle = joint; g.fillRect(0, Y(y1), w, (y1 - y0) * m);
    const n = Math.round((y1 - y0) / th), hh = ((y1 - y0) * m) / n, ww = w / Math.round(2 / tw);
    for (let j = 0; j < n; j++) for (let x = j % 2 ? -ww / 2 : 0; x < w; x += ww) {
      const k = 0.88 + rnd() * 0.2;
      g.fillStyle = `rgb(${rgb.map((c) => Math.min(255, c * k)).join(',')})`; g.fillRect(x + 1, Y(y1) + j * hh + 1, ww - 2, hh - 2);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x + 2, Y(y1) + j * hh + 2, ww - 4, 2);
    }
  };
  tiles(0.24, 2.0, 0.25, 0.125, [38, 84, 62], '#1c3429');
  tiles(2.16, 4.7, 0.25, 0.125, [232, 221, 190], '#b8ad90');
  g.fillStyle = '#3a2a20'; g.fillRect(0, Y(0.24), w, 0.24 * m);
  g.fillStyle = '#5b2f22'; g.fillRect(0, Y(2.16), w, 0.16 * m); g.fillStyle = '#c9a14a'; g.fillRect(0, Y(2.1), w, 3);
  g.fillStyle = '#5b2f22'; g.fillRect(0, Y(4.86), w, 0.16 * m); g.fillStyle = '#c9a14a'; g.fillRect(0, Y(4.8), w, 3);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(120,95,50,${rnd() * 0.05})`; g.fillRect(rnd() * w, Y(CEIL - 0.1) + rnd() * 2.6 * m, 10 + rnd() * 60, 4 + rnd() * 50); } // (old plaster)
  g.fillStyle = '#d6c9a4'; g.fillRect(0, Y(7.3), w, 5); g.fillStyle = '#b79f6c'; g.fillRect(0, Y(7.3) + 5, w, 2);
  g.fillStyle = '#d6c9a4'; for (let x = 8; x < w; x += 32) g.fillRect(x, Y(7.7), 16, 0.3 * m); // dentils
}, true);
// the signs, one sheet of 1024 x 1024: [x, y, w, h] in px
const SHEET = { board: [0, 0, 1024, 330], out: [0, 330, 1024, 100], fl: [0, 430, 1024, 100], plat: [0, 530, 1024, 100], coffee: [0, 630, 1024, 120], tick: [0, 750, 512, 100], news: [512, 750, 512, 100], poster1: [0, 850, 128, 174], poster2: [128, 850, 128, 174], poster3: [256, 850, 128, 174], map: [384, 850, 256, 174], screen: [640, 850, 128, 90], clock: [768, 850, 170, 170], tap: [640, 944, 128, 80] };
const signTex = () => canvas(1024, 1024, (g) => {
  const F = (s, w = 700) => { g.font = `${w} ${s}px "Helvetica Neue", Arial, sans-serif`; }, T = (t, x, y, a = 'left') => { g.textAlign = a; g.textBaseline = 'middle'; g.fillText(t, x, y); };
  g.fillStyle = '#0b0d12'; g.fillRect(0, 0, 1024, 1024);
  // departures
  g.fillStyle = '#10264a'; g.fillRect(0, 0, 1024, 46); g.fillStyle = '#fff'; F(30); T('Departures', 20, 25); T('Platform', 720, 25); T('min', 1000, 25, 'right');
  [['Sandringham', 'Prahran, Balaclava, Brighton', 13, 2], ['Upfield', 'Royal Park, Brunswick, Coburg', 5, 4], ['Belgrave', 'Richmond, Box Hill, Ringwood', 2, 6], ['Williamstown', 'Footscray, Newport', 10, 7], ['Mernda', 'Collingwood, Preston, Reservoir', 1, 9], ['Frankston', 'Caulfield, Moorabbin, Mordialloc', 8, 11]].forEach(([a, b, n, m], i) => {
    const y = 72 + i * 46; g.fillStyle = i % 2 ? '#0d1016' : '#151a24'; g.fillRect(0, y - 23, 1024, 46);
    g.fillStyle = ['#f178af', '#ffbe00', '#152c6b', '#028430', '#be1014', '#028430'][i]; g.fillRect(0, y - 23, 10, 46);
    g.fillStyle = '#ffd24a'; F(30); T(a, 24, y); g.fillStyle = '#cfd6e2'; F(21, 400); T(b, 270, y); g.fillStyle = '#fff'; F(30); T(String(n), 770, y, 'center'); T(String(m), 1000, y, 'right');
  });
  const strip = (k, t, bg = '#10264a', fg = '#fff', s = 56) => { const [x, y, w, h] = SHEET[k]; g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = fg; F(s); T(t, x + w / 2, y + h / 2 + 2, 'center'); };
  strip('out', '←  Swanston St · Federation Square', '#f0c419', '#15181d'); strip('fl', 'Flinders St  ·  Trams  ↑', '#f0c419', '#15181d'); strip('plat', 'Platforms 1 – 13   ←'); strip('tick', 'Tickets', '#0a5c55'); strip('news', 'The Daily Tram', '#7a1b1b', '#f6ecc9', 48);
  { const [x, y, w, h] = SHEET.coffee; g.fillStyle = '#1d3a2e'; g.fillRect(x, y, w, h); g.strokeStyle = '#d9b45a'; g.lineWidth = 4; g.strokeRect(x + 8, y + 8, w - 16, h - 16); g.fillStyle = '#f2dfae'; g.font = '700 62px Georgia, serif'; T('Under the Clocks · Coffee & Pies', w / 2, y + h / 2 + 3, 'center'); }
  const post = (k, bg, a, b, c, art) => { const [x, y, w, h] = SHEET[k]; g.fillStyle = bg; g.fillRect(x, y, w, h); art(x, y, w, h); g.fillStyle = c; F(19); T(a, x + w / 2, y + h - 40, 'center'); F(12, 500); T(b, x + w / 2, y + h - 18, 'center'); };
  post('poster1', '#f3e6c4', 'ST KILDA', 'by tram, 25 minutes', '#8a2c1c', (x, y, w) => { g.fillStyle = '#e8963a'; g.beginPath(); g.arc(x + w / 2, y + 66, 36, 0, 7); g.fill(); g.fillStyle = '#2a7a8c'; g.fillRect(x, y + 74, w, 44); });
  post('poster2', '#12324a', 'THE G', 'Saturday, 2.10 pm', '#fff', (x, y, w) => { g.strokeStyle = '#7ec46a'; g.lineWidth = 10; g.beginPath(); g.ellipse(x + w / 2, y + 62, 44, 30, 0, 0, 7); g.stroke(); g.fillStyle = '#c0392b'; g.beginPath(); g.ellipse(x + w / 2, y + 62, 15, 9, 0.5, 0, 7); g.fill(); });
  post('poster3', '#7a2d58', 'GALAH GIN', 'loud and pink', '#ffe3ef', (x, y, w) => { g.fillStyle = '#ffc3d8'; g.fillRect(x + w / 2 - 15, y + 44, 30, 66); g.fillRect(x + w / 2 - 6, y + 20, 12, 28); g.fillStyle = '#7a2d58'; g.fillRect(x + w / 2 - 12, y + 66, 24, 24); });
  { const [x, y, w, h] = SHEET.map; g.fillStyle = '#f4f4ef'; g.fillRect(x, y, w, h); g.lineWidth = 5; [['#152c6b', 200, 60], ['#be1014', 170, 14], ['#028430', 40, 150], ['#ffbe00', 90, 12], ['#f178af', 150, 165], ['#279fd5', 236, 130]].forEach(([c, a, b]) => { g.strokeStyle = c; g.beginPath(); g.moveTo(x + 100, y + 90); g.lineTo(x + 128, y + 90); g.lineTo(x + a, y + b); g.stroke(); }); g.strokeStyle = '#222'; g.lineWidth = 4; g.strokeRect(x + 96, y + 74, 36, 30); }
  { const [x, y, w, h] = SHEET.screen; g.fillStyle = '#0e7a70'; g.fillRect(x, y, w, h); g.fillStyle = '#fff'; F(20); T('Touch', x + w / 2, y + 28, 'center'); T('to start', x + w / 2, y + 54, 'center'); }
  { const [x, y, w, h] = SHEET.tap; g.fillStyle = '#0b2b1c'; g.fillRect(x, y, w, h); g.fillStyle = '#59e08a'; g.beginPath(); g.moveTo(x + 40, y + 22); g.lineTo(x + 92, y + 40); g.lineTo(x + 40, y + 58); g.fill(); }
  { const [x, y] = SHEET.clock, c = 85; g.fillStyle = '#f7f1dc'; g.fillRect(x, y, 170, 170); g.strokeStyle = '#1c1c1c'; for (let i = 0; i < 12; i++) { const a = i * 0.5236; g.lineWidth = i % 3 ? 4 : 8; g.beginPath(); g.moveTo(x + c + Math.cos(a) * 62, y + c + Math.sin(a) * 62); g.lineTo(x + c + Math.cos(a) * 74, y + c + Math.sin(a) * 74); g.stroke(); } g.lineCap = 'round'; g.lineWidth = 8; g.beginPath(); g.moveTo(x + c, y + c); g.lineTo(x + c + 34, y + c - 22); g.moveTo(x + c, y + c); g.lineTo(x + c - 10, y + c - 58); g.stroke(); }
});

export function createFlindersConcourse({ scene, colliders, platforms = null }) {
  const station = scene.getObjectByName('FlindersStreetStation');
  const block = colliders.find((c) => c.landmark === 'flinders' && c.polygon);
  if (!station || !block) return null;
  const F = station.position.y, RF = F + CEIL; // the hall's floor and its ceiling
  const streetY = terrainHeight(-51.6, 248.9) + 0.22; // the footpath at the Flinders St door
  const nF = Math.max(1, Math.ceil((F - streetY) / FD.rise)), rF = (F - streetY) / nF, zF = FD.sill + nF * FD.run; // its stairs, inside
  const deckY = platforms?.decks[0] ? platforms.decks[0].lerpAt(platforms.decks[0].x1).y : F - 0.8, nP = Math.round((F - deckY) / PD.rise), rP = (F - deckY) / nP, xP = PD.xStair - nP * PD.run;

  // ---- lamps: [x, y, z, reach, strength] -------------------------------------------------------------------------------
  const lamps = [], globes = [];
  for (const [x, z] of [[-58.5, 255], [-58.5, 264], [-58.5, 273], [-50.5, 257], [-50.5, 265.5], [-50.5, 274.5], [-42, 255.5], [-42, 275.5], [-33.5, 275.5], [-31.5, 262.5], [-27, 270.5], [-35.5, 256.5]]) { globes.push([x, z]); lamps.push([x, F + 5.2, z, 11, 0.85]); }
  for (let i = 0; i < 6; i++) { const a = i * 1.047; lamps.push([LANTERN.x + Math.cos(a) * 3.6, RF + 3.4, LANTERN.z + Math.sin(a) * 3.6, 13, 0.55]); }
  lamps.push([-65.5, F + 2.3, 277.8, 7, 0.9], [-69, F + 1.2, 277.8, 5, 0.8], [-51.6, F + 2.6, 251.8, 5, 0.8]);
  const B = builder(lamps), WALL = 0xffffff, DARK = 0x24313a, IRON = 0x24483b, CREAM = 0xeee4c8, STEEL = 0xaab0b4;

  // ---- floors ------------------------------------------------------------------------------------------------------------
  const floor = (x0, x1, z0, z1, y = F) => B.face('floor', [x0, y, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, 1, 0], WALL, { uv: [x0 / 2.4, z0 / 2.4, x1 / 2.4, z1 / 2.4], cell: 1.3 });
  floor(X0, FD.x0, Z0, zF); floor(FD.x1, -44, Z0, zF); floor(X0, -44, zF, Z1);
  { // (east of x = -44 the corner face cuts the hall: strips up to it, and the way through the wall)
    const n = 26, w = (X1 + 44) / n;
    for (let i = 0; i < n; i++) {
      const xa = -44 + i * w, xb = xa + w, edge = (x) => Math.max(Z0, P0[1] + ((x - P0[0]) * -NX - DEEP) / NZ); // (where out = -DEEP)
      const za = edge(xa), zb = edge(xb), q = [[xa, za], [xb, zb], [xb, Z1], [xa, Z1]];
      const hi = Math.max(za, zb);
      if (Math.abs(za - zb) > 1e-6) tri([q[0], q[1], [xa, hi]]);
      floor(xa, xb, hi, Z1);
    }
    function tri(p) { // a small corner piece, lit as one
      const c = [(p[0][0] + p[1][0] + p[2][0]) / 3, F, (p[0][1] + p[1][1] + p[2][1]) / 3];
      const o = [p[2][0], F, p[2][1]], u = [p[0][0] - o[0], 0, p[0][1] - o[2]], v = [p[1][0] - o[0], 0, p[1][1] - o[2]];
      half('floor', o, u, v, [0, 1, 0], [[o[0], o[2]], p[0], p[1]].map((q) => [q[0] / 2.4, q[1] / 2.4]), c);
    }
  }
  function half(k, o, u, v, n, uv, c) { B.tri ||= []; B.tri.push({ k, p: [o, o.map((q, i) => q + u[i]), o.map((q, i) => q + v[i])], n, uv, c }); }
  { // through the arch: stone, level with the landing outside
    const a = at(MID - HALF, 0.02), b = at(MID + HALF, 0.02);
    B.face('plain', [a[0], F - 0.004, a[1]], [b[0] - a[0], 0, b[1] - a[1]], [-NX * (DEEP + 0.03), 0, -NZ * (DEEP + 0.03)], [0, 1, 0], 0x8f9194, { cell: 1.5 });
  }
  // ---- the ceiling: cream boards between beams, open under the dome to a lantern -------------------------------------------
  const L = LANTERN;
  for (let x = X0; x < X1 - 0.01; x += (X1 - X0) / 24) for (let z = Z0; z < Z1 - 0.01; z += (Z1 - Z0) / 18) {
    const w = (X1 - X0) / 24, d = (Z1 - Z0) / 18;
    if (Math.hypot(x + w / 2 - L.x, z + d / 2 - L.z) < L.r + 1.15 || so(x + w, z)[1] > 1.2 && so(x, z + d)[1] > 0.6) continue;
    B.face('plain', [x, RF, z], [w, 0, 0], [0, 0, d], [0, -1, 0], 0xf0e8d2, { cell: 1.7 });
  }
  B.lathe(L.x, L.z, [[L.r, RF - 0.28], [L.r + 1.9, RF - 0.28]], CREAM, { seg: 24 }); B.lathe(L.x, L.z, [[L.r + 1.9, RF - 0.28], [L.r + 1.9, RF - 0.12], [L.r + 2.4, RF - 0.12], [L.r + 2.4, RF]], CREAM, { seg: 24 });
  B.lathe(L.x, L.z, [[L.r, RF - 0.28], [L.r, RF + 0.7]], CREAM, { seg: 24, inward: true });
  B.lathe(L.x, L.z, [[L.r - 0.02, RF + 0.7], [L.r - 0.02, RF + 2.9]], 0xffd9a0, { seg: 24, inward: true, glow: 1.15 }); // the band of lit glass
  B.lathe(L.x, L.z, [[L.r, RF + 2.9], [L.r - 0.25, RF + 3.1], [L.r - 0.9, RF + 4.2], [L.r - 2.4, RF + 5.1], [0.7, RF + L.h], [0.01, RF + L.h]], 0xd8c998, { seg: 24, inward: true });
  for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832, x = L.x + Math.cos(a) * (L.r - 0.08), z = L.z + Math.sin(a) * (L.r - 0.08); B.box(x - 0.07, x + 0.07, RF + 0.6, RF + 3, z - 0.07, z + 0.07, IRON, { cell: 9, faces: '+x-x+z-z' }); }
  B.lathe(L.x, L.z, [[0.05, RF + L.h], [0.05, RF - 0.6]].reverse(), IRON, { seg: 6 });
  B.lathe(L.x, L.z, [[0.12, RF - 1.75], [0.62, RF - 1.35], [0.66, RF - 1.15], [0.1, RF - 0.6]], 0xffe9c0, { seg: 14, glow: 1.5 }); // the great lamp
  for (const x of [-56, -46.6]) B.box(x - 0.2, x + 0.2, RF - 0.42, RF, Z0, Z1, CREAM, { faces: '+x-x-y' });
  for (const z of [258, 274]) B.box(X0, z === 258 ? -32.4 : X1, RF - 0.36, RF, z - 0.18, z + 0.18, CREAM, { faces: '+z-z-y' });

  // ---- the walls --------------------------------------------------------------------------------------------------------------
  // from (ax, az) to (bx, bz), y0..y1 over the floor, facing n
  const wall = (ax, az, bx, bz, y0, y1, n, s0 = 0) => { const len = Math.hypot(bx - ax, bz - az); B.face('wall', [ax, F + y0, az], [bx - ax, 0, bz - az], [0, y1 - y0, 0], [n[0], 0, n[1]], WALL, { uv: [s0 / 2, y0 / CEIL, (s0 + len) / 2, y1 / CEIL], cell: 1.6 }); };
  const xCut = P0[0] + (Z0 - P0[1]) * -(NZ / NX) - DEEP / NX, zCut = P0[1] + (-DEEP - (X1 - P0[0]) * NX) / NZ; // where the corner's inner face meets the north and east walls
  wall(X0, Z0, FD.x0, Z0, 0, CEIL, [0, 1]); wall(FD.x0, Z0, FD.x1, Z0, FD.top, CEIL, [0, 1]); wall(FD.x1, Z0, xCut, Z0, 0, CEIL, [0, 1]);
  wall(X1, zCut, X1, Z1, 0, CEIL, [-1, 0]); wall(X0, Z1, X1, Z1, 0, CEIL, [0, -1]);
  wall(X0, Z0, X0, PD.z0, 0, CEIL, [1, 0]); wall(X0, PD.z0, X0, PD.z1, PD.h, CEIL, [1, 0]);
  { const I = (s) => at(s, -DEEP), n = [-NX, -NZ], sA = so(xCut, Z0)[0], sB = so(X1, zCut)[0]; // the corner's inner face, round the way in
    for (const [a, b, y0] of [[sA, MID - HALF, 0], [MID + HALF, sB, 0], [MID - HALF, MID + HALF, DOOR_H]]) wall(...I(a), ...I(b), y0, CEIL, n);
    // an architrave round it, and the clocks again on the inside
    const slab = (a, b, y0, y1, o, tone, k = 'plain', uv = null) => { const p = at(a, -DEEP - o), q = at(b, -DEEP - o); B.face(k, [p[0], F + y0, p[1]], [q[0] - p[0], 0, q[1] - p[1]], [0, y1 - y0, 0], [-NX, 0, -NZ], tone, { uv, cell: 1.5 });
      if (k !== 'plain') return; for (const [y, ny] of [[y0, -1], [y1, 1]]) B.face('plain', [p[0], F + y, p[1]], [q[0] - p[0], 0, q[1] - p[1]], [NX * o, 0, NZ * o], [0, ny, 0], tone, { cell: 2 }); for (const [s, e] of [[a, -1], [b, 1]]) { const w = at(s, -DEEP - o); B.face('plain', [w[0], F + y0, w[1]], [NX * o, 0, NZ * o], [0, y1 - y0, 0], [UX * e, 0, UZ * e], tone, { cell: 2 }); } };
    slab(MID - HALF - 0.45, MID - HALF, 0, DOOR_H + 0.02, 0.12, CREAM); slab(MID + HALF, MID + HALF + 0.45, 0, DOOR_H + 0.02, 0.12, CREAM); slab(MID - HALF - 0.55, MID + HALF + 0.55, DOOR_H, DOOR_H + 0.5, 0.18, CREAM);
    slab(MID - 4.6, MID + 4.6, DOOR_H + 0.75, DOOR_H + 1.65, 0.16, 0x1a1512);
    const [cx, cy, cw, ch] = SHEET.clock;
    for (let i = 0; i < 7; i++) { const s = MID + (i - 3) * 1.25; slab(s + 0.38, s - 0.38, DOOR_H + 0.82, DOOR_H + 1.58, 0.18, 0xffffff, 'sign', [cx / 1024, 1 - (cy + ch) / 1024, (cx + cw) / 1024, 1 - cy / 1024]); }
  }
  // ---- the Flinders St door: a street-level sill and stairs up into the hall ------------------------------------------------
  const STONE = 0x9a9690;
  B.box(FD.x0, FD.x1, streetY - 0.3, streetY + 0.004, FD.out - 0.1, FD.sill, STONE, { faces: '+y-z' });
  for (let i = 1; i <= nF; i++) { const z = FD.sill + (i - 1) * FD.run; B.box(FD.x0, FD.x1, streetY + (i - 1) * rF, streetY + i * rF, z, z + FD.run, i === nF ? 0xb9b2a4 : STONE, { faces: '+y-z' }); B.box(FD.x0, FD.x1, streetY + i * rF - 0.03, streetY + i * rF + 0.003, z - 0.01, z + 0.05, 0xe2b21c, { faces: '+y-z', cell: 4 }); }
  for (const [x, n] of [[FD.x0, 1], [FD.x1, -1]]) {
    B.face('plain', [x, streetY - 0.2, FD.out], [0, 0, Z0 - FD.out + 0.001], [0, F + FD.top - streetY + 0.2, 0], [n, 0, 0], CREAM, { cell: 1.2 }); // the wall's thickness
    B.face('plain', [x, streetY - 0.2, Z0], [0, 0, zF - Z0], [0, F - streetY + 0.2, 0], [n, 0, 0], 0x6a675f, { cell: 1.2 }); // the stairwell
    const w = x - n * 0.12; // the railing round it
    B.box(w - 0.03, w + 0.03, F + 1.0, F + 1.06, Z0, zF, STEEL); for (let z = Z0 + 0.15; z < zF; z += 0.28) B.box(w - 0.015, w + 0.015, F, F + 1.0, z - 0.015, z + 0.015, IRON, { faces: '+x-x+z-z', cell: 9 });
  }
  B.face('plain', [FD.x0, F + FD.top, FD.out], [FD.x1 - FD.x0, 0, 0], [0, 0, Z0 - FD.out], [0, -1, 0], CREAM);
  // ---- the passage to the platforms -------------------------------------------------------------------------------------------
  const pw = PD.z1 - PD.z0, stairs = [];
  B.box(PD.xStair, X0 + 0.001, F - 0.2, F, PD.z0, PD.z1, STONE, { faces: '+y' });
  for (let i = 0; i < nP; i++) { const x = PD.xStair - i * PD.run; stairs.push(x); B.box(x - PD.run, x, F - (i + 1) * rP - 0.2, F - (i + 1) * rP, PD.z0, PD.z1, STONE, { faces: '+y' }); B.face('plain', [x, F - (i + 1) * rP, PD.z0], [0, 0, pw], [0, rP, 0], [-1, 0, 0], STONE); B.box(x, x + 0.05, F - i * rP - 0.03, F - i * rP + 0.003, PD.z0, PD.z1, 0xe2b21c, { faces: '+y-x', cell: 4 }); }
  B.box(-71.02, xP, deckY - 0.3, deckY + 0.006, PD.z0, PD.z1, STONE, { faces: '+y-x' });
  for (const [z, n] of [[PD.z0, 1], [PD.z1, -1]]) {
    B.face('wall', [-71.0, deckY - 0.1, z], [71.0 + X0, 0, 0], [0, F + PD.h - deckY + 0.1, 0], [0, 0, n], WALL, { uv: [0, 0, 4.7, (F + PD.h - deckY + 0.1) / CEIL], cell: 1.1 });
    const y = (x) => (x > PD.xStair ? F : Math.max(deckY, F - ((PD.xStair - x) / PD.run) * rP)) + 0.95; // handrails
    for (const [a, b] of [[-61.8, PD.xStair], [PD.xStair, xP], [xP, -70.6]]) for (const [dy, k] of [[0.05, 1], [0, -1]]) B.face('plain', [a, y(a) + dy, z + n * 0.06], [b - a, y(b) - y(a), 0], [0, 0, n * 0.06], [0, k, 0], STEEL), B.face('plain', [a, y(a), z + n * 0.12], [b - a, y(b) - y(a), 0], [0, 0.05, 0], [0, 0, n], STEEL);
  }
  B.face('plain', [-67, F + PD.h, PD.z0], [67 + X0, 0, 0], [0, 0, pw], [0, -1, 0], CREAM); B.face('plain', [-71, F + PD.top, PD.z0], [4, PD.h - PD.top, 0], [0, 0, pw], [0.3, -1, 0], CREAM);

  // ---- iron columns, lamps -------------------------------------------------------------------------------------------------------
  const solids = []; // [x0, x1, z0, z1, height over the floor]
  const COLS = [[-46.6, 258], [-46.6, 274], [-34, 274], [-56, 258], [-56, 274]];
  for (const [x, z] of COLS) {
    B.lathe(x, z, [[0.34, F], [0.34, F + 0.5], [0.24, F + 0.62], [0.17, F + 1.0], [0.15, F + 5.9], [0.26, F + 6.0], [0.2, F + 6.2], [0.44, F + 6.7], [0.44, RF - 0.36]], IRON, { seg: 14 });
    B.lathe(x, z, [[0.185, F + 1.0], [0.18, F + 1.12]], 0xd9b45a, { seg: 14 }); B.lathe(x, z, [[0.27, F + 5.92], [0.27, F + 6.02]], 0xd9b45a, { seg: 14 });
    solids.push([x - 0.3, x + 0.3, z - 0.3, z + 0.3, 7]);
  }
  for (const [x, z] of globes) { B.lathe(x, z, [[0.02, F + 5.5], [0.02, RF]], IRON, { seg: 5 }); B.lathe(x, z, [[0.12, F + 5.42], [0.2, F + 5.5], [0.05, F + 5.62]], IRON, { seg: 10 }); B.lathe(x, z, [[0.01, F + 4.84], [0.17, F + 4.92], [0.29, F + 5.12], [0.24, F + 5.34], [0.12, F + 5.42]], 0xfff0d2, { seg: 12, glow: 1.6 }); }
  for (const x of [-65, -68.6]) B.box(x - 0.6, x + 0.6, F + (x < -67 ? 2.3 : PD.h) - 0.1, F + (x < -67 ? 2.3 : PD.h) - 0.02, 277.7, 277.95, 0xfff2d8, { glow: 1.5, faces: '-y+x-x+z-z', cell: 9 });

  // ---- signs --------------------------------------------------------------------------------------------------------------------------
  // a board hung at (x, z), w x h, its middle at y over the floor, facing +x, -x, +z or -z
  const sign = (key, x, y, z, w, h, dir, off = 0) => {
    const [a, b, c, d] = SHEET[key], uv = [a / 1024, 1 - (b + d) / 1024, (a + c) / 1024, 1 - b / 1024], s = dir[0] === '+' ? 1 : -1;
    const o = dir[1] === 'x' ? [x + s * off, F + y - h / 2, z + (s * w) / 2] : [x - (s * w) / 2, F + y - h / 2, z + s * off], u = dir[1] === 'x' ? [0, 0, -s * w] : [s * w, 0, 0];
    B.face('sign', o, u, [0, h, 0], dir[1] === 'x' ? [s, 0, 0] : [0, 0, s], 0xffffff, { uv, cell: 20, glow: 1.05 });
  };
  const hang = (x, y, z, w, h, t = 0.07) => { B.box(x - t, x + t, F + y - h / 2 - 0.05, F + y + h / 2 + 0.05, z - w / 2 - 0.05, z + w / 2 + 0.05, 0x14181f); for (const o of [-0.4, 0.4]) B.box(x - 0.02, x + 0.02, F + y + h / 2, RF - 0.05, z + o * w - 0.02, z + o * w + 0.02, 0x14181f, { faces: '+x-x+z-z', cell: 9 }); };
  for (const z of [261.2, 270]) { hang(GATE_X + 0.5, 4.35, z, 6.2, 2.0); sign('board', GATE_X + 0.5, 4.35, z, 6.2, 2.0, '+x', 0.075); }
  hang(GATE_X + 0.5, 3.0, 265.6, 5.2, 0.5); sign('plat', GATE_X + 0.5, 3.0, 265.6, 5.2, 0.5, '+x', 0.075); sign('out', GATE_X + 0.5, 3.0, 265.6, 5.2, 0.5, '-x', 0.075);
  sign('fl', -51.62, FD.top + 0.45, Z0, 3.9, 0.42, '+z', 0.06); sign('plat', X0, PD.h + 0.4, 277.8, 3.5, 0.36, '+x', 0.06);
  sign('map', X1, 2.0, 274, 2.4, 1.6, '-x', 0.05); sign('poster1', X1, 1.95, 270.8, 1.1, 1.5, '-x', 0.05); sign('poster2', X1, 1.95, 269.2, 1.1, 1.5, '-x', 0.05); sign('poster3', X1, 1.95, 277, 1.1, 1.5, '-x', 0.05);
  sign('poster3', X0, 1.95, 262, 1.1, 1.5, '+x', 0.05); sign('poster1', X0, 1.95, 266, 1.1, 1.5, '+x', 0.05); sign('poster2', X0, 1.95, 270, 1.1, 1.5, '+x', 0.05);
  for (const [z, w, h, x, s] of [[274, 2.4, 1.6, X1, -1], [270.8, 1.1, 1.5, X1, -1], [269.2, 1.1, 1.5, X1, -1], [277, 1.1, 1.5, X1, -1], [262, 1.1, 1.5, X0, 1], [266, 1.1, 1.5, X0, 1], [270, 1.1, 1.5, X0, 1]]) B.box(Math.min(x, x + s * 0.04), Math.max(x, x + s * 0.04), F + (w > 2 ? 2 : 1.95) - h / 2 - 0.07, F + (w > 2 ? 2 : 1.95) + h / 2 + 0.07, z - w / 2 - 0.07, z + w / 2 + 0.07, IRON, { cell: 9 });

  // ---- the ticket gates across the hall -----------------------------------------------------------------------------------------------
  const GZ = []; for (let z = 260.6; z <= 271; z += 1.62) GZ.push(z);
  for (const [i, z] of GZ.entries()) {
    B.box(GATE_X - 0.8, GATE_X + 0.8, F, F + 1.02, z - 0.14, z + 0.14, 0xc3c8ca); B.box(GATE_X - 0.84, GATE_X + 0.84, F + 1.02, F + 1.08, z - 0.17, z + 0.17, 0x20262b);
    solids.push([GATE_X - 0.8, GATE_X + 0.8, z - 0.14, z + 0.14, 1.08]);
    for (const s of [1, -1]) { B.box(GATE_X + s * 0.62 - 0.13, GATE_X + s * 0.62 + 0.13, F + 1.08, F + 1.1, z - 0.1, z + 0.1, 0x35e08a, { glow: 1.1, cell: 9 }); sign('tap', GATE_X + s * 0.8, 0.72, z, 0.24, 0.16, s > 0 ? '+x' : '-x', 0.004); }
    if (i + 1 < GZ.length) for (const e of [z + 0.14, z + 1.48]) B.box(GATE_X - 0.42, GATE_X - 0.02, F + 0.35, F + 0.95, e - 0.012, e + 0.012, 0xd0483c, { cell: 9 }); // the paddles, folded open
  }
  for (const [a, b] of [[Z0, GZ[0] - 0.14], [GZ[GZ.length - 1] + 0.14, Z1]]) { // glass and steel fences either side
    B.box(GATE_X - 0.03, GATE_X + 0.03, F + 1.1, F + 1.17, a, b, STEEL); B.box(GATE_X - 0.02, GATE_X + 0.02, F + 0.14, F + 1.04, a, b, 0x6f8f8c); solids.push([GATE_X - 0.06, GATE_X + 0.06, a, b, 1.17]);
    for (let z = a + 0.1; z < b; z += 1.4) B.box(GATE_X - 0.04, GATE_X + 0.04, F, F + 1.12, z - 0.04, z + 0.04, STEEL, { faces: '+x-x+z-z', cell: 9 });
  }
  // ---- ticket machines and the paper stand on the south wall, the coffee window by the Flinders St door ------------------------------------
  for (const x of [-52.6, -51.3, -50]) { B.box(x - 0.42, x + 0.42, F, F + 1.85, Z1 - 0.6, Z1, 0x0e6d64); B.box(x - 0.36, x + 0.36, F + 0.5, F + 0.62, Z1 - 0.64, Z1 - 0.58, 0x15181c); sign('screen', x, 1.35, Z1 - 0.6, 0.56, 0.4, '-z', 0.006); solids.push([x - 0.42, x + 0.42, Z1 - 0.6, Z1, 1.85]); }
  B.box(-53.4, -49.2, F + 2.15, F + 2.65, Z1 - 0.12, Z1, 0x0a5c55); sign('tick', -51.3, 2.4, Z1 - 0.12, 2.4, 0.47, '-z', 0.006);
  { const x0 = -42.6, x1 = -37.4, z = Z1 - 1.5; // the paper stand
    B.box(x0, x1, F, F + 0.95, z, z + 0.5, 0x4a2e1c); B.box(x0 - 0.05, x1 + 0.05, F + 0.95, F + 1.0, z - 0.08, z + 0.55, 0x7a5232); B.box(x0, x1, F + 2.5, F + 3.0, z - 0.1, z, 0x7a1b1b); B.box(x0, x1, F + 2.45, F + 2.5, z - 0.1, Z1, 0x3a1512); sign('news', -40, 2.75, z - 0.1, 2.4, 0.47, '-z', 0.006);
    for (const x of [x0, x1 - 0.1]) B.box(x, x + 0.1, F, F + 2.5, z, Z1, 0x3a241a);
    for (let y = 0; y < 3; y++) for (let i = 0; i < 12; i++) B.box(x0 + 0.25 + i * 0.4, x0 + 0.53 + i * 0.4, F + 1.05 + y * 0.44, F + 1.4 + y * 0.44, Z1 - 0.12 - y * 0.0, Z1 - 0.06, [0xd9563c, 0x2f6fa8, 0xf0c419, 0xe8e2d2, 0x7a3f82, 0x3d8f5a][(i * 5 + y * 3) % 6], { cell: 9, faces: '-z+y' });
    for (let i = 0; i < 6; i++) B.box(x0 + 0.3 + i * 0.82, x0 + 0.85 + i * 0.82, F + 1.0, F + 1.1, z + 0.02, z + 0.4, i % 2 ? 0xe8e4da : 0xf3efe4, { cell: 9 });
    solids.push([x0, x1, z, Z1, 2.5]); }
  { const x0 = -48.6, x1 = -41.4, z = Z0 + 1.6; // coffee
    B.box(x0, x1, F, F + 1.05, z - 0.55, z, 0x1d3a2e); B.box(x0 - 0.05, x1 + 0.05, F + 1.05, F + 1.12, z - 0.6, z + 0.12, 0xb98a56); B.box(x0, x1, F + 2.7, F + 3.55, z - 0.12, z, 0x1d3a2e); B.box(x0, x1, F + 2.64, F + 2.7, Z0, z, 0x2a1d14); sign('coffee', -45, 3.12, z, 6.6, 0.76, '+z', 0.006);
    for (const x of [x0, x1 - 0.12]) B.box(x, x + 0.12, F, F + 2.7, Z0, z, 0x1d3a2e);
    B.box(x0 + 0.12, x1 - 0.12, F + 0.9, F + 2.6, Z0 + 0.02, Z0 + 0.05, 0xf4d9a4, { glow: 0.95, faces: '+z', cell: 9 }); // the lit back wall
    for (const y of [1.35, 1.8, 2.2]) { B.box(x0 + 0.3, x1 - 0.3, F + y - 0.04, F + y, Z0 + 0.05, Z0 + 0.35, 0x5b3a22, { cell: 3 }); for (let i = 0; i < 20; i++) B.lathe(x0 + 0.5 + i * 0.325, Z0 + 0.2, [[0.05, F + y], [0.055, F + y + 0.16], [0.02, F + y + 0.2]], [0xb5402a, 0xf0e6cc, 0x2f6b52, 0xc98a2e, 0x7a4a2a][(i * 7 + y * 10 | 0) % 5], { seg: 6 }); }
    B.box(-46.6, -45.5, F + 1.12, F + 1.62, z - 0.5, z - 0.08, 0xc9ced1); B.box(-46.5, -45.6, F + 1.32, F + 1.4, z - 0.08, z - 0.0, 0x1b1e21); // the machine
    B.box(-44.6, -42.6, F + 1.12, F + 1.5, z - 0.45, z - 0.05, 0xb9d3d6); for (let i = 0; i < 7; i++) B.lathe(-44.4 + i * 0.27, z - 0.02, [[0.09, F + 1.13], [0.11, F + 1.2], [0.01, F + 1.24]], 0xc98a42, { seg: 7 }); // the pies
    for (const x of [-47.6, -45, -42.4]) B.lathe(x, z - 0.05, [[0.04, F + 2.2], [0.17, F + 2.24], [0.05, F + 2.42]], 0xffe2ae, { seg: 10, glow: 1.4 });
    solids.push([x0, x1, Z0, z + 0.12, 3.5]); }
  // seats and a bin
  for (const [x, z] of [[-38.4, 272.2], [-29.5, 272.6]]) { B.box(x - 1.2, x + 1.2, F + 0.42, F + 0.48, z - 0.45, z + 0.45, 0x9b6a3a); B.box(x - 1.2, x + 1.2, F + 0.48, F + 0.95, z - 0.03, z + 0.03, 0x8a5c30); for (const o of [-1, 0, 1]) B.box(x + o - 0.05, x + o + 0.05, F, F + 0.42, z - 0.4, z + 0.4, DARK, { cell: 9 }); solids.push([x - 1.2, x + 1.2, z - 0.45, z + 0.45, 0.95]); }
  B.lathe(-32.4, 277.8, [[0.27, F], [0.3, F + 0.85], [0.2, F + 0.95], [0.01, F + 0.96]], 0x2d5a45, { seg: 12 }); solids.push([-32.7, -32.1, 277.5, 278.1, 0.95]);
  // two bollards at the street door keep the cars out
  for (const x of [-52.3, -50.95]) { B.lathe(x, FD.out + 0.35, [[0.09, streetY], [0.09, streetY + 0.9], [0.01, streetY + 0.96]], 0x2a2e31, { seg: 10 }); solids.push([x - 0.09, x + 0.09, FD.out + 0.26, FD.out + 0.44, streetY + 0.9 - F]); }

  // ---- meshes -----------------------------------------------------------------------------------------------------------------------------
  const group = new THREE.Group(); group.name = 'FlindersConcourse';
  const mat = (map) => { const m = new THREE.MeshBasicNodeMaterial({ vertexColors: true, map }); return m; };
  const mats = { plain: mat(null), floor: mat(floorTex()), wall: mat(wallTex()), sign: mat(signTex()) };
  for (const [k, m] of Object.entries(mats)) {
    const g = B.geometry(k), extra = (B.tri || []).filter((t) => t.k === k);
    if (extra.length) { // (the floor's slivers along the corner)
      const P = Array.from(g.attributes.position.array), U = Array.from(g.attributes.uv.array), C = Array.from(g.attributes.color.array), I = Array.from(g.index.array);
      for (const t of extra) { const b = P.length / 3; t.p.forEach((p, i) => { P.push(...p); U.push(...t.uv[i]); C.push(...B.light(p, t.n)); }); const [a, d, e] = t.p, up = (d[2] - a[2]) * (e[0] - a[0]) - (d[0] - a[0]) * (e[2] - a[2]) > 0; I.push(b, ...(up ? [b + 1, b + 2] : [b + 2, b + 1])); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(g, m); mesh.name = 'FlindersConcourse-' + k; group.add(mesh);
  }
  const pls = [[-40, 264], [-51, 268]].map(([x, z]) => { const l = new THREE.PointLight(0xffe6c0, 0, 26, 1.2); l.position.set(x, F + 5, z); group.add(l); return l; }); // (for the people: the hall itself is lit already)
  scene.add(group);

  // ---- the ground --------------------------------------------------------------------------------------------------------------------------
  // a stair as walked: flat treads, each rising to the next over the last bit before its edge. t: treads from the top (0 = on the top landing)
  const tread = (t) => { const k = Math.floor(t), f = t - k; return k + (f > 0.72 ? ((f - 0.72) / 0.28) : 0); };
  const terr = (x, z) => terrainHeight(x, z) + (blockAt(x, z) ? 0.22 : 0);
  function surface(x, z) {
    if (x < -71.2 || x > -14 || z < 246 || z > 281) return null;
    if (x > FD.x0 && x < FD.x1 && z > FD.out - 0.15 && z < zF) return z < FD.sill ? streetY : F - rF * Math.min(nF, tread((zF - z) / FD.run));
    if (inHall(x, z, -0.05)) return F;
    if (z > PD.z0 - 0.05 && z < PD.z1 + 0.05 && x <= X0 + 0.1 && x >= -71.2) return x > PD.xStair ? F : Math.max(deckY, F - rP * Math.min(nP, tread((PD.xStair - x) / PD.run) + 1 > nP ? nP : tread((PD.xStair - x) / PD.run)));
    const [s, o] = so(x, z);
    if (o <= 0.02 && o > -DEEP - 0.1 && s > MID - HALF - 0.05 && s < MID + HALF + 0.05) return F;
    if (s >= STEPS.s0 && s <= STEPS.s1 && o > -0.05 && o < STEPS.land + STEPS.run * STEPS.n) {
      const h = F - 0.02 - STEPS.rise * (o < STEPS.land ? Math.max(0, tread((o - STEPS.land) / STEPS.run + 1)) : tread((o - STEPS.land) / STEPS.run + 1)), g = terr(x, z);
      return h > g ? h : null;
    }
    return null;
  }
  const groundHeight = (x, z, mode, y) => {
    if (mode !== 'person') return null;
    const h = surface(x, z);
    return h !== null && (y === undefined || y > h - 1.4) ? h : null;
  };

  // ---- the walls to walk into ----------------------------------------------------------------------------------------------------------------
  const lo = block.minY, add = (ring, maxY, minY = lo) => { const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); colliders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY, groundY: lo, maxY, landmark: 'flinders', polygon: { outer: ring.map(([x, z]) => ({ x, z })), holes: [] } }); };
  block.minY = RF; block.groundY = lo; // the pavilion over the hall
  { const i = colliders.findIndex((c) => c.landmark === 'flinders-steps'); if (i >= 0) colliders.splice(i, 1); } // (it kept the street's furniture and walkers off the steps)
  const a0 = MID - HALF, a1 = MID + HALF;
  add([at(a0, 0), at(a0, -DEEP), [xCut, Z0], [FD.x1, Z0], [FD.x1, 249.15], [-40, 248.8], P0], RF);
  add([[FD.x0, 249.2], [FD.x0, Z0], [X0, Z0], [X0, PD.z0], [-71, PD.z0], [-71, 249.4]], RF);
  add([[-71, PD.z1], [X1, PD.z1], [X1, zCut], at(a1, -DEEP), at(a1, 0), P1, [-22.5, 263.2], [-22.5, 280.4], [-71, 280.4]], RF);
  add([[-71, PD.z0], [X0, PD.z0], [X0, PD.z1], [-71, PD.z1]], RF, F + PD.h);
  for (const [a, b] of [[2.38, 3.0], [15.17, 15.79]]) for (const [o0, o1, h] of [[0, 2.42, 1], [2.42, 4.4, 0.2], [4.4, 6.38, -0.7]]) add([at(a, o0), at(b, o0), at(b, o1), at(a, o1)], F + h); // the low walls by the steps
  add([at(3, 0), at(15.17, 0), at(15.17, 2.3), at(3, 2.3)], F - 1.25); // (cars stop at the steps)
  for (const [x0, x1, z0, z1, h] of solids) colliders.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: lo, groundY: lo, maxY: F + h, landmark: 'flinders' });
  for (const [x, n] of [[FD.x0, -1], [FD.x1, 1]]) { const w = x + n * 0.1; colliders.push({ minX: w - 0.06, maxX: w + 0.06, minZ: Z0, maxZ: zF, minY: lo, groundY: lo, maxY: F + 1.06, landmark: 'flinders' }); }

  // ---- the travellers ----------------------------------------------------------------------------------------------------------------------------
  const floorOf = (x, z) => surface(x, z) ?? terr(x, z);
  const people = createPlacedPeople(group, [
    { x: -45.2, z: 253.1, face: [-45.2, 251], pose: null }, { x: -43.6, z: 253.4, face: [-44, 251], pose: 'phone' },
    { x: -37.2, z: 267.6, face: [-36.2, 268.4], pose: 'talk' }, { x: -36.2, z: 268.5, face: [-37.2, 267.6], pose: 'talk' },
    { x: -52.6, z: 278.2, face: [-52.6, 279.5], pose: null }, { x: -47.6, z: 266.8, face: [-55, 265], pose: 'phone' },
    { x: -27.4, z: 275.2, heading: -1.2, pose: 'lean' },
    { x: -31, z: 260.6, walk: [[-34, 263.4], [-50, 264.9], [-59, 264.9], [-59.5, 277.4], [-62.4, 277.8]] },
    { x: -59, z: 268.0, walk: [[-52, 268.1], [-43, 262], [-34.6, 259.9], [-30.4, 257.6]], speed: 1.4 },
    { x: -40, z: 261, walk: [[-49.5, 256.6], [-51.7, 254.2], [-51.6, 250.2]], speed: 1.15 }
  ], floorOf, { range: 60, seed: 3, name: 'FlindersConcourse' });

  // ---- each frame -----------------------------------------------------------------------------------------------------------------------------------
  const cx = -42, cz = 265;
  function update(dt, cam) {
    if (!cam) return;
    group.visible = Math.hypot(cam.x - station.position.x, cam.y - station.position.y, cam.z - station.position.z) < 530; // (as long as the near model with its open doors is up)
    const near = Math.hypot(cam.x - cx, cam.z - cz) < 60;
    for (const l of pls) l.intensity = near ? 9 : 0;
    if (group.visible) people.update(dt, cam);
  }
  // where the camera may be: in the hall, in a way through, or outdoors
  const outside = (x, z) => x < -71.1 || x > -22.2 || z < 248.9 || z > 280.6 || so(x, z)[1] > 0.12;
  function open(x, y, z) {
    if (outside(x, z)) return true;
    if (y > RF + 3) return true; // (over the roof: not this module's business)
    const s = surface(x, z), [a, o] = so(x, z);
    if (s !== null && y < s + 0.25) return false;
    if (inHall(x, z, 0.28)) return y < RF - 0.5;
    if (o > -DEEP - 0.4 && Math.abs(a - MID) < HALF - 0.25) return y < F + DOOR_H - 0.2;
    if (x > FD.x0 + 0.2 && x < FD.x1 - 0.2 && z < Z0 + 0.4) return y < F + FD.top - 0.2;
    if (z > PD.z0 + 0.2 && z < PD.z1 - 0.2 && x < X0 + 0.4) return y < F + PD.top + ((PD.h - PD.top) * Math.min(1, Math.max(0, (x + 71) / 4))) - 0.2;
    return false;
  }
  let hold = 1;
  function postCamera(camera, player, look) {
    if (!player || Math.abs(player.x - cx) > 60 || Math.abs(player.z - cz) > 60) { hold = 1; return; }
    const c = camera.position, h = [player.x, player.y + 1.55, player.z];
    let t = 1;
    if (open(h[0], h[1], h[2])) for (let i = 1; i <= 28; i++) { const k = i / 28; if (!open(h[0] + (c.x - h[0]) * k, h[1] + (c.y - h[1]) * k, h[2] + (c.z - h[2]) * k)) { t = Math.max(0.1, (i - 1) / 28); break; } }
    hold = t < hold ? t : Math.min(t, hold + 0.04); // (in at once, out gently)
    if (hold > 0.999) return;
    c.set(h[0] + (c.x - h[0]) * hold, h[1] + (c.y - h[1]) * hold, h[2] + (c.z - h[2]) * hold);
    if (look) camera.lookAt(look);
    camera.updateMatrixWorld();
  }
  return { group, groundHeight, surface, update, postCamera, open, people, floor: F, plan: { at, so, MID, HALF, STEPS, FD, PD, GATE_X, zF, xP, deckY } };
}

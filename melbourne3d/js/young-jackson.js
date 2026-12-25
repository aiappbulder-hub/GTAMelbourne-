// Young & Jackson Hotel (1861), Melbourne's famous corner pub on the north-west corner of Flinders and Swanston Streets:
// three storeys of painted render with arched windows set deep in moulded surrounds, a cut corner with the door in it, a
// cast-iron verandah round both streets, a front bar you can see into, blade signs, a cornice and parapet, and on the roof
// a beer garden under billboards (their advertisers are made up). Chloé (Jules Lefebvre, 1875, public domain) hangs in the
// upstairs bar, behind the wide first-floor window on Swanston St.
//
// Everything is real relief (no pictures of windows), in one merged mesh to a material: about ten draw calls near, two
// beyond FAR metres, where a plain block with the fronts drawn on it takes over. The floor stands level with the footpath
// at the corner and the street rises past the north windows, whose sills step up with it. The old one stood on the highest ground under
// it, so the verandah's posts, the tables and the drinkers hung a metre over the footpath; now every post, table and pair
// of feet takes its height from the ground it stands on.
//
// buildYoungJackson() runs before the city blocks (its collider replaces the surveyed building on the footprint); update()
// takes the night factor from the lighting system and shows the "say g'day" toast on foot.
import * as THREE from 'three/webgpu';
import { LANDMARK_SITES } from './city-config.js';
import { terrainHeight, terrainRange } from './terrain.js';
import { createPlacedPeople } from './placed-people.js';
import { pubLayout } from './pub-layout.js';

const SITE = 'Young and Jackson';
const FAR = 170;
const FACE_X = -18.8; // the Swanston St front: the surveyed outline reaches 2 m past the kerb (x = -15), so it is drawn in to leave a footpath
const CUT = 1.9; // the cut corner's reach along each street
const GF = 5.0, F1 = 9.0, F2 = 12.6, ROOF = 13.0, TOP = 14.35; // string courses, roof and parapet over the floor
const DEEP = 0.34; // the windows' reveals
const VER = 3.0; // the verandah's reach

function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const seeded = (n) => { let s = n; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
// painted render, a storey to the picture's height and 4 m to its width: faint ashlar lines, chalky patches, rain streaks
// from the ledge above, soot along the foot
function renderTex() {
  const r = seeded(11);
  return canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#fffaf0'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { const v = r() < 0.5 ? 255 : 120; g.fillStyle = `rgba(${v},${v - 8},${v - 26},${r() * 0.05})`; g.beginPath(); g.ellipse(r() * w, r() * h, 8 + r() * 70, 5 + r() * 40, r() * 3, 0, 7); g.fill(); }
    for (let j = 0; j < 10; j++) { const y = (j / 10) * h; g.fillStyle = 'rgba(70,60,45,.22)'; g.fillRect(0, y, w, 2.5); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, y + 2.5, w, 2); for (let i = 0; i < 5; i++) { const x = ((i + (j % 2) / 2) / 5) * w; g.fillStyle = 'rgba(70,60,45,.18)'; g.fillRect(x, y, 2.5, h / 10); g.fillStyle = `rgba(90,75,50,${r() * 0.07})`; g.fillRect(x, y, w / 5, h / 10); } }
    for (let i = 0; i < 150; i++) { const x = r() * w, l = 60 + r() * 420, k = g.createLinearGradient(0, 0, 0, l), a = 0.02 + r() * 0.08; k.addColorStop(0, `rgba(58,50,38,${a})`); k.addColorStop(1, 'rgba(58,50,38,0)'); g.fillStyle = k; g.fillRect(x, 0, 2 + r() * 12, l); }
    let k = g.createLinearGradient(0, 0, 0, 90); k.addColorStop(0, 'rgba(40,34,26,.42)'); k.addColorStop(1, 'rgba(40,34,26,0)'); g.fillStyle = k; g.fillRect(0, 0, w, 90);
    k = g.createLinearGradient(0, h - 190, 0, h); k.addColorStop(0, 'rgba(50,42,32,0)'); k.addColorStop(1, 'rgba(50,42,32,.34)'); g.fillStyle = k; g.fillRect(0, h - 190, w, 190);
    g.strokeStyle = 'rgba(60,50,40,.3)'; g.lineWidth = 1.4; for (let i = 0; i < 9; i++) { let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); for (let q = 0; q < 8; q++) { x += (r() - 0.5) * 44; y += r() * 40; g.lineTo(x, y); } g.stroke(); }
  }, true);
}
function brickTex() {
  const r = seeded(5);
  return canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#9b8d7c'; g.fillRect(0, 0, w, h); for (let j = 0; j < 24; j++) for (let i = -1; i < 9; i++) { const v = r(); g.fillStyle = `rgb(${118 + v * 45},${62 + v * 26},${46 + v * 18})`; g.fillRect(i * 64 + (j % 2 ? 32 : 0) + 2, (j * h) / 24 + 2, 60, h / 24 - 4); } }, true);
}
// cast-iron lace: a frieze (top half, repeating every 0.5 of the width) and a corner bracket (bottom left), cut out by alpha
function laceTex() {
  return canvasTex(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512); g.strokeStyle = g.fillStyle = '#ffffff'; g.lineCap = 'round';
    const scroll = (x, y, s, r, w = 8) => { g.save(); g.translate(x, y); g.rotate(r); g.scale(s, s); g.lineWidth = w / s; g.beginPath(); for (let a = 0; a < 9.2; a += 0.2) { const q = 4 + a * 5; g[a ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } g.stroke(); g.restore(); };
    g.fillRect(0, 0, 512, 16); g.fillRect(0, 168, 512, 12);
    for (let i = 0; i < 4; i++) { const x = i * 128; g.fillRect(x - 4, 0, 8, 180); g.fillRect(x + 124, 0, 8, 180); scroll(x + 36, 62, 0.72, 0.4); scroll(x + 92, 62, 0.72, 2.7); scroll(x + 38, 124, 0.62, -0.9); scroll(x + 90, 124, 0.62, 3.9); g.beginPath(); g.arc(x + 64, 94, 13, 0, 7); g.fill(); g.lineWidth = 7; g.beginPath(); g.moveTo(x + 64, 16); g.lineTo(x + 64, 168); g.moveTo(x + 4, 94); g.lineTo(x + 124, 94); g.stroke(); g.beginPath(); g.arc(x + 64, 196, 40, 0.15, Math.PI - 0.15); g.lineWidth = 9; g.stroke(); g.beginPath(); g.arc(x + 64, 238, 9, 0, 7); g.fill(); }
    // the bracket: solid along the top and the left (against the post), an arc between, scrolls in it
    g.fillRect(0, 262, 250, 14); g.fillRect(0, 262, 14, 250); g.lineWidth = 13; g.beginPath(); g.moveTo(8, 506); g.quadraticCurveTo(40, 306, 246, 270); g.stroke();
    scroll(52, 318, 0.95, 0.5, 9); scroll(122, 296, 0.5, 1.4); scroll(34, 398, 0.5, 0); scroll(180, 284, 0.28, 1); scroll(24, 446, 0.28, 0); g.lineWidth = 7; g.beginPath(); g.moveTo(14, 276); g.lineTo(80, 344); g.stroke();
  }, true);
}

// "Chloe" (Jules Lefebvre, 1875): a stylised portrait-format impression, soft warm tones on a dark ground, in a gilt frame.
function chloeTex() {
  return canvasTex(384, 576, (g, w, h) => {
    g.fillStyle = '#b8892b'; g.fillRect(0, 0, w, h);                       // gilt frame
    g.fillStyle = '#e6c25a'; g.fillRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#8a6118'; g.fillRect(26, 26, w - 52, h - 52);
    const x0 = 38, y0 = 38, cw = w - 76, ch = h - 76;
    g.save(); g.beginPath(); g.rect(x0, y0, cw, ch); g.clip();
    const bg = g.createLinearGradient(0, y0, 0, y0 + ch);                    // dark, warm background
    bg.addColorStop(0, '#1c120c'); bg.addColorStop(1, '#2d1c12');
    g.fillStyle = bg; g.fillRect(x0, y0, cw, ch);
    const glow = g.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, 230);
    glow.addColorStop(0, 'rgba(150,100,60,0.55)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(x0, y0, cw, ch);
    // standing figure as soft blurred shapes: hair, head, a long warm silhouette, a pale drape at the hip
    g.filter = 'blur(5px)';
    g.fillStyle = '#3b2314'; g.beginPath(); g.ellipse(w / 2, 150, 40, 48, 0, 0, 7); g.fill();     // hair
    g.fillStyle = '#e3b48d'; g.beginPath(); g.ellipse(w / 2 + 2, 160, 28, 36, 0, 0, 7); g.fill(); // face
    g.fillStyle = '#d9a37a'; g.beginPath(); g.moveTo(w / 2 - 48, 215); g.quadraticCurveTo(w / 2, 200, w / 2 + 48, 215);
    g.quadraticCurveTo(w / 2 + 38, 330, w / 2 + 52, 420); g.lineTo(w / 2 - 50, 420); g.quadraticCurveTo(w / 2 - 36, 330, w / 2 - 48, 215); g.fill(); // body
    g.fillStyle = '#c98f66'; g.beginPath(); g.ellipse(w / 2 - 44, 300, 14, 70, 0.1, 0, 7); g.fill(); g.beginPath(); g.ellipse(w / 2 + 48, 300, 13, 68, -0.1, 0, 7); g.fill();
    g.fillStyle = '#e9dfcf'; g.beginPath(); g.moveTo(w / 2 - 62, 360); g.quadraticCurveTo(w / 2, 330, w / 2 + 64, 370);
    g.lineTo(w / 2 + 70, 470); g.lineTo(w / 2 - 70, 470); g.fill();                                // drapery
    g.fillStyle = '#b87f5a'; g.beginPath(); g.ellipse(w / 2 - 14, 470, 14, 50, 0, 0, 7); g.ellipse(w / 2 + 16, 470, 14, 50, 0, 0, 7); g.fill();
    g.filter = 'none';
    const vg = g.createLinearGradient(0, y0 + ch * 0.8, 0, y0 + ch);       // dark floor/foot of the canvas
    vg.addColorStop(0, 'rgba(15,8,4,0)'); vg.addColorStop(1, 'rgba(15,8,4,0.9)');
    g.fillStyle = vg; g.fillRect(x0, y0, cw, ch);
    g.restore();
  });
}
// every sign on one sheet, 2048 x 2048: name → [x, y, w, h] in pixels
const SHEET = { name: [0, 0, 2048, 150], fascia: [0, 150, 2048, 90], hotel: [0, 240, 180, 560], bar: [180, 240, 180, 560], year: [360, 240, 400, 260], chloeBar: [360, 500, 512, 90], plaque: [360, 590, 256, 60], menu: [872, 240, 220, 300], chloe: [1100, 240, 384, 576], ad1: [0, 816, 1024, 420], ad2: [1024, 816, 1024, 420], ad3: [0, 1236, 1024, 420], mat: [1500, 240, 300, 150], pot: [1500, 400, 300, 90], dial: [1500, 500, 300, 300], comein: [0, 1664, 1024, 130] };
function signSheet() {
  const chloe = chloeTex().image;
  return canvasTex(2048, 2048, (g) => {
    const T = (t, x, y, font, fill, a = 'center') => { g.font = font; g.fillStyle = fill; g.textAlign = a; g.textBaseline = 'middle'; g.fillText(t, x, y); };
    const board = (k, bg, edge, lw = 5, inset = 8) => { const [x, y, w, h] = SHEET[k]; g.fillStyle = bg; g.fillRect(x, y, w, h); if (edge) { g.strokeStyle = edge; g.lineWidth = lw; g.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2); } return [x + w / 2, y + h / 2, x, y, w, h]; };
    const SER = '"Playfair Display", Georgia, "Times New Roman", serif', GILT = '#edc869';
    { const [cx, cy] = board('name', '#16281f', GILT); T('YOUNG  &  JACKSON', cx + 4, cy + 9, `700 116px ${SER}`, '#0a120e'); T('YOUNG  &  JACKSON', cx, cy + 5, `700 116px ${SER}`, GILT); }
    { const [cx, cy, x, y, w, h] = board('fascia', '#6d1a1c', null); g.fillStyle = GILT; g.fillRect(x, y + 5, w, 4); g.fillRect(x, y + h - 9, w, 4); T('YOUNG & JACKSON   ·   FRONT BAR   ·   BISTRO   ·   CHLOÉ’S BAR   ·   ROOFTOP', cx, cy + 3, `700 46px ${SER}`, '#f8e9bd'); }
    for (const [k, t] of [['hotel', 'HOTEL'], ['bar', 'BEER']]) { const [cx, , , y, , h] = board(k, k === 'bar' ? '#6d1a1c' : '#16281f', GILT, 7, 10); [...t].forEach((c, i) => T(c, cx, y + 62 + (i * (h - 124)) / (t.length - 1), `700 104px ${SER}`, '#fbe6a6')); }
    { const [cx, cy] = board('year', '#e8dfc8', null); T('1861', cx, cy + 6, `700 150px ${SER}`, '#6b5a35'); }
    { const [cx, cy] = board('chloeBar', '#1d1712', GILT, 4, 5); T('CHLOÉ’S BAR', cx, cy + 4, `700 56px ${SER}`, GILT); }
    { const [cx, cy] = board('plaque', '#b08a35', '#6e5316', 3, 3); T('CHLOÉ, Jules Lefebvre, 1875', cx, cy, '700 18px Georgia, serif', '#2b1f08'); }
    { const [cx, , x, y] = board('menu', '#1b1e1c', '#8a5c30', 10, 5); T('Today', cx, y + 40, `italic 700 36px ${SER}`, '#fff'); ['Parma & pot  24', 'Fish & chips  22', 'Pie, mash, peas  19', 'Pot of Bunyip  7'].forEach((t, i) => T(t, x + 22, y + 92 + i * 44, '600 20px "Comic Sans MS", "Segoe Print", cursive', ['#ffe08a', '#fff', '#fff', '#a8e6b0'][i], 'left')); }
    g.drawImage(chloe, SHEET.chloe[0], SHEET.chloe[1], SHEET.chloe[2], SHEET.chloe[3]);
    { const [, , x, y, w, h] = board('ad1', '#0f3b2e', null); const k = g.createRadialGradient(x + 760, y + 210, 20, x + 760, y + 210, 420); k.addColorStop(0, '#3f9a63'); k.addColorStop(1, 'rgba(15,59,46,0)'); g.fillStyle = k; g.fillRect(x, y, w, h); // the beer
      g.fillStyle = '#e59a1f'; g.beginPath(); g.moveTo(x + 670, y + 100); g.lineTo(x + 850, y + 100); g.lineTo(x + 828, y + 385); g.lineTo(x + 692, y + 385); g.fill(); g.fillStyle = 'rgba(255,220,120,.6)'; g.fillRect(x + 694, y + 116, 22, 250); g.fillStyle = '#fffbea'; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(x + 672 + i * 25.5, y + 96 - (i % 3) * 9, 27, 0, 7); g.fill(); }
      T('BUNYIP', x + 340, y + 135, `700 142px ${SER}`, '#fbe6a6'); T('BITTER', x + 340, y + 262, `700 142px ${SER}`, '#ffffff'); T('Nobody’s seen a better one.', x + 340, y + 362, `italic 600 42px ${SER}`, '#cfe8d6'); }
    { const [, , x, y, w, h] = board('ad2', '#f3b6c8', null); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#e27a9c'; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(x + 240, y + 210); g.arc(x + 240, y + 210, 520, i * 0.698, i * 0.698 + 0.34); g.fill(); } g.fillStyle = '#8f8f9a'; g.beginPath(); g.ellipse(x + 235, y + 285, 85, 125, 0.25, 0, 7); g.fill(); g.fillStyle = '#f05f8a'; g.beginPath(); g.ellipse(x + 262, y + 270, 60, 110, 0.2, 0, 7); g.fill(); g.beginPath(); g.arc(x + 275, y + 130, 62, 0, 7); g.fill(); g.fillStyle = '#ffe3ec'; g.beginPath(); g.ellipse(x + 262, y + 82, 60, 26, -0.3, 0, 7); g.fill(); g.fillStyle = '#efe6d8'; g.beginPath(); g.moveTo(x + 325, y + 112); g.quadraticCurveTo(x + 368, y + 134, x + 330, y + 168); g.lineTo(x + 318, y + 140); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(x + 296, y + 120, 9, 0, 7); g.fill(); g.restore(); T('GALAH GIN', x + 670, y + 170, `700 104px ${SER}`, '#5c1533'); T('Loud. Pink. Everywhere by five.', x + 670, y + 284, `italic 600 38px ${SER}`, '#5c1533'); }
    { const [, , x, y] = board('ad3', '#16325c', null); g.fillStyle = '#f4c430'; g.beginPath(); g.arc(x + 210, y + 250, 150, Math.PI, 0); g.fill(); g.fillStyle = '#b5651d'; g.fillRect(x + 48, y + 250, 324, 90); g.fillStyle = '#d98a3a'; g.beginPath(); g.ellipse(x + 210, y + 250, 172, 46, 0, 0, 7); g.fill(); g.fillStyle = '#c0281c'; g.beginPath(); g.ellipse(x + 214, y + 240, 62, 20, 0.2, 0, 7); g.fill(); T('TRAMLINE PIES', x + 690, y + 165, `700 82px ${SER}`, '#fff'); T('Stop. Eat. Mind the sauce.', x + 690, y + 275, `italic 600 44px ${SER}`, '#f4c430'); }
    { const [cx, cy] = board('mat', '#efe6cf', '#6d1a1c', 6, 6); T('Y & J', cx, cy + 4, `700 74px ${SER}`, '#6d1a1c'); }
    { const [cx, cy] = board('comein', '#6d1a1c', GILT, 6, 8); T('FRONT BAR  ·  COME ON IN', cx, cy + 4, `700 62px ${SER}`, '#fbe6a6'); }
    { const [cx, cy] = board('pot', '#e9b23a', null); T('POTS $7', cx, cy + 3, `700 58px ${SER}`, '#5a1414'); }
  });
}

// ---- mesh building: pieces placed on a wall by metres along it, up it and out of it -----------------------------------------
class Parts {
  constructor() { this.g = {}; }
  part(k) { return (this.g[k] ||= { pos: [], nor: [], uv: [], col: [], idx: [] }); }
  // a flat polygon (3 or 4 corners, any winding) facing n
  poly(k, pts, n, tone, uv = null) {
    const q = this.part(k), b = q.pos.length / 3, c = tone.isColor ? tone : new THREE.Color(tone), [A, B, C] = pts;
    pts.forEach((p, i) => { q.pos.push(p[0], p[1], p[2]); q.nor.push(n[0], n[1], n[2]); const t = uv ? uv[i] : [0, 0]; q.uv.push(t[0], t[1]); q.col.push(c.r, c.g, c.b); });
    const e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], f = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const s = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (let i = 1; i + 1 < pts.length; i++) q.idx.push(b, b + (s > 0 ? i : i + 1), b + (s > 0 ? i + 1 : i));
  }
  box(k, x0, x1, y0, y1, z0, z1, tone, faces = '+x-x+y-y+z-z') {
    const w = (f, p, n, u) => { if (faces.includes(f)) this.poly(k, p, n, tone, u); }, X = (x1 - x0) / 3, Y = (y1 - y0) / 3, Z = (z1 - z0) / 3;
    w('+x', [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[0, 0], [Z, 0], [Z, Y], [0, Y]]); w('-x', [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[0, 0], [Z, 0], [Z, Y], [0, Y]]);
    w('+z', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[0, 0], [X, 0], [X, Y], [0, Y]]); w('-z', [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[0, 0], [X, 0], [X, Y], [0, Y]]);
    w('+y', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], [[0, 0], [X, 0], [X, Z], [0, Z]]); w('-y', [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[0, 0], [X, 0], [X, Z], [0, Z]]);
  }
  lathe(k, x, z, prof, tone, seg = 10) { // rings [[radius, y], ...], bottom to top; smooth round, crease between rings
    const q = this.part(k), c = new THREE.Color(tone);
    for (let j = 0; j + 1 < prof.length; j++) {
      const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], l = Math.hypot(r0 - r1, y1 - y0) || 1, ny = (r0 - r1) / l, nh = (y1 - y0) / l, b = q.pos.length / 3;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.28319, ca = Math.cos(a), sa = Math.sin(a); for (const [r, y] of [prof[j], prof[j + 1]]) { q.pos.push(x + ca * r, y, z + sa * r); q.nor.push(ca * nh, ny, sa * nh); q.uv.push(i / seg, 0); q.col.push(c.r, c.g, c.b); } }
      for (let i = 0; i < seg; i++) { const a = b + i * 2; q.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  geometry(k) {
    const q = this.g[k], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3));
    g.setIndex(q.idx);
    return g;
  }
}
// a wall: from (ax, az) to (bx, bz), left to right as seen from the street
function front(ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, n = [-uz, 0, ux];
  return { L, n, u: [ux, 0, uz], P: (s, y, o = 0) => [ax + ux * s + n[0] * o, y, az + uz * s + n[2] * o], dir: (us, uy, uo) => [ux * us + n[0] * uo, uy, uz * us + n[2] * uo] };
}
// an opening's outline, bottom left round to bottom right (arched: a segment or half round head rising `rise`)
function outline(c, w, y0, y1, rise, seg = 10) {
  const h = w / 2, pts = [[c - h, y0], [c - h, y1 - rise]];
  if (rise > 0.01) { const R = (h * h + rise * rise) / (2 * rise), cy = y1 - R, a0 = Math.atan2(y1 - rise - cy, -h), a1 = Math.atan2(y1 - rise - cy, h); for (let i = 1; i < seg; i++) { const a = a0 + ((a1 - a0) * i) / seg; pts.push([c + Math.cos(a) * R, cy + Math.sin(a) * R]); } }
  pts.push([c + h, y1 - rise], [c + h, y0]);
  return pts;
}

export function buildYoungJackson(scene) {
  const s = LANDMARK_SITES[SITE];
  if (!s || !s.ring) return { colliders: [], update() {} };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < s.ring.length; i += 2) { x0 = Math.min(x0, s.ring[i]); x1 = Math.max(x1, s.ring[i]); z0 = Math.min(z0, s.ring[i + 1]); z1 = Math.max(z1, s.ring[i + 1]); }
  x1 = Math.min(x1, FACE_X);
  const path = (x, z) => terrainHeight(x, z) + 0.22; // the footpath
  const { lo } = terrainRange({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
  const Y = path(x1 - 0.4, z1 + 0.4) + 0.05; // the pub's floor: a step up from the footpath at the corner door
  const g0 = (x, z) => path(x, z) - Y; // the footpath over the pub's floor
  const B = new Parts();
  const CREAM = 0xf3e4c0, TRIM = 0xfff6e2, DARK = 0x1f3a2e, TILE = 0x24513c, IRON = 0x1d3a2e, GILT = 0xd9b45a, WOOD = 0x5a3620, STEEL = 0x3b4043;

  // ---- walls ---------------------------------------------------------------------------------------------------------------------
  const S = front(x0, z1, x1 - CUT, z1), C = front(x1 - CUT, z1, x1, z1 - CUT), E = front(x1, z1 - CUT, x1, z0);
  // a piece of wall standing proud: a..b along, y0..y1 up, `o` out from `i`
  const block = (F, k, a, b, y0, y1, o, tone, i = 0, faces = 'fbltr') => {
    const { P, n, dir } = F, w = b - a, h = y1 - y0;
    B.poly(k, [P(a, y0, o), P(b, y0, o), P(b, y1, o), P(a, y1, o)], n, tone, [[a / 4, 0], [b / 4, 0], [b / 4, h / 4], [a / 4, h / 4]]);
    if (faces.includes('t')) B.poly(k, [P(a, y1, i), P(b, y1, i), P(b, y1, o), P(a, y1, o)], [0, 1, 0], tone);
    if (faces.includes('b')) B.poly(k, [P(a, y0, i), P(b, y0, i), P(b, y0, o), P(a, y0, o)], [0, -1, 0], tone);
    if (faces.includes('l')) B.poly(k, [P(a, y0, i), P(a, y0, o), P(a, y1, o), P(a, y1, i)], dir(-1, 0, 0), tone);
    if (faces.includes('r')) B.poly(k, [P(b, y0, i), P(b, y0, o), P(b, y1, o), P(b, y1, i)], dir(1, 0, 0), tone);
    return w;
  };
  // a rectangle of wall a..b, y0..y1 with one opening in it (or none), its texture a storey high
  const panel = (F, a, b, y0, y1, hole, tone, k = 'render') => {
    const uv = (q) => [q[0] / 4, (q[1] - y0) / (y1 - y0)];
    if (!hole) { const p = [[a, y0], [b, y0], [b, y1], [a, y1]]; B.poly(k, p.map((q) => F.P(q[0], q[1])), F.n, tone, p.map(uv)); return; }
    const sh = new THREE.Shape([[a, y0], [b, y0], [b, y1], [a, y1]].map((q) => new THREE.Vector2(...q))); sh.holes.push(new THREE.Path(hole.map((q) => new THREE.Vector2(...q))));
    const pts = sh.extractPoints(1), all = [...pts.shape, ...pts.holes[0]];
    for (const t of THREE.ShapeUtils.triangulateShape(pts.shape, pts.holes)) B.poly(k, t.map((i) => F.P(all[i].x, all[i].y)), F.n, tone, t.map((i) => uv([all[i].x, all[i].y])));
  };
  const band = (F, k, pts, wide, o, i, tone, closed = false) => { // a moulding of width `wide` round an outline, its face at o, back to i; wide < 0: inside it
    const n = pts.length, N = pts.map((p, j) => { const a = pts[j - 1] || (closed ? pts[n - 1] : p), b = pts[j + 1] || (closed ? pts[0] : p); let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; let nx = -ty, ny = tx; const e = [p[0] - a[0], p[1] - a[1]], m = Math.hypot(...e); let q = 1; if (m > 1e-6 && (b !== p)) q = 1 / Math.max(0.5, Math.abs((e[0] / m) * tx + (e[1] / m) * ty)); return [nx * q, ny * q]; });
    const out = pts.map((p, j) => [p[0] + N[j][0] * wide, p[1] + N[j][1] * wide]);
    for (let j = 0; j + 1 < n + (closed ? 1 : 0); j++) {
      const J = (j + 1) % n, a = pts[j], b = pts[J], c = out[J], d = out[j], m = [N[j][0] + N[J][0], N[j][1] + N[J][1]], l = (Math.hypot(...m) || 1) * Math.sign(wide);
      B.poly(k, [F.P(a[0], a[1], o), F.P(b[0], b[1], o), F.P(c[0], c[1], o), F.P(d[0], d[1], o)], F.n, tone, [[a[0] / 4, 0.2], [b[0] / 4, 0.2], [b[0] / 4, 0.24], [a[0] / 4, 0.24]]);
      B.poly(k, [F.P(d[0], d[1], i), F.P(c[0], c[1], i), F.P(c[0], c[1], o), F.P(d[0], d[1], o)], F.dir(m[0] / l, m[1] / l, 0), tone);
      B.poly(k, [F.P(a[0], a[1], i), F.P(b[0], b[1], i), F.P(b[0], b[1], o), F.P(a[0], a[1], o)], F.dir(-m[0] / l, -m[1] / l, 0), tone);
    }
  };
  const reveal = (F, pts, d, tone, k = 'render') => { // the opening's sides, back into the wall
    for (let j = 0; j < pts.length; j++) { const a = pts[j], b = pts[(j + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = F.dir((b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0); B.poly(k, [F.P(...a, 0), F.P(...b, 0), F.P(...b, -d), F.P(...a, -d)], n, tone, [[a[0] / 4, 0.5], [b[0] / 4, 0.5], [b[0] / 4, 0.42], [a[0] / 4, 0.42]]); }
  };
  const fill = (F, k, pts, o, tone) => { const c = [pts.reduce((q, p) => q + p[0], 0) / pts.length, pts.reduce((q, p) => q + p[1], 0) / pts.length]; for (let j = 0; j < pts.length; j++) { const a = pts[j], b = pts[(j + 1) % pts.length]; B.poly(k, [F.P(...c, o), F.P(...a, o), F.P(...b, o)], F.n, tone); } };
  const bar = (F, a, b, y0, y1, o, tone, t = 0.05) => block(F, 'paint', a, b, y0, y1, o, tone, o - t, 'tblr');
  const rnd = seeded(29), litRooms = [];

  // a window: reveal, moulded surround with a keystone, sill on brackets, sashes, glass, and a room behind it
  function sash(F, c, w, y0, y1, rise, { room = 'small', wide = false } = {}) {
    const pts = outline(c, w, y0, y1, rise);
    reveal(F, pts, DEEP, 0xd8ccb0);
    band(F, 'render', pts, 0.2, 0.09, 0, TRIM); band(F, 'render', pts, 0.07, 0.13, 0.09, TRIM);
    block(F, 'render', c - 0.15, c + 0.15, y1 - 0.06, y1 + 0.36, 0.19, TRIM); // keystone
    block(F, 'render', c - w / 2 - 0.3, c + w / 2 + 0.3, y0 - 0.14, y0, 0.24, TRIM); for (const o of [-1, 1]) block(F, 'render', c + o * (w / 2 + 0.08) - 0.08, c + o * (w / 2 + 0.08) + 0.08, y0 - 0.38, y0 - 0.14, 0.15, TRIM);
    const o = -DEEP + 0.1;
    band(F, 'paint', pts, -0.08, o, o - 0.08, DARK, true);
    const mid = y0 + (y1 - y0 - rise) * 0.56 + 0.1;
    bar(F, c - w / 2, c + w / 2, mid - 0.035, mid + 0.035, o + 0.02, DARK, 0.09);
    for (const q of wide ? [-w / 4, 0, w / 4] : [0]) bar(F, c + q - 0.022, c + q + 0.022, y0, y1 - (q ? rise * 0.3 : 0), o, DARK);
    fill(F, 'glass', pts, o - 0.045, 0xffffff);
    if (room !== 'small') return;
    // the room: warm or dark, a ceiling lamp's glow, curtains drawn back
    const lit = rnd() < 0.62, d = 1.7, a = c - w / 2 - 0.45, b = c + w / 2 + 0.45, h0 = y0 - 0.3, h1 = y1 + 0.35, i = -DEEP, T = (hex, k) => new THREE.Color(hex).multiplyScalar(k), W = lit ? [0xd9a866, 0xb98a52, 0xc88d4a][Math.floor(rnd() * 3)] : 0x4a4540, m = lit ? 1 : 0.42;
    B.poly('inside', [F.P(a, h0, i - d), F.P(b, h0, i - d), F.P(b, h1, i - d), F.P(a, h1, i - d)], F.n, T(W, m)); B.poly('inside', [F.P(a, h0, i), F.P(a, h0, i - d), F.P(a, h1, i - d), F.P(a, h1, i)], F.dir(1, 0, 0), T(W, m * 0.72)); B.poly('inside', [F.P(b, h0, i), F.P(b, h0, i - d), F.P(b, h1, i - d), F.P(b, h1, i)], F.dir(-1, 0, 0), T(W, m * 0.66));
    B.poly('inside', [F.P(a, h1, i), F.P(b, h1, i), F.P(b, h1, i - d), F.P(a, h1, i - d)], [0, -1, 0], T(0xf3dcae, m * 1.05)); B.poly('inside', [F.P(a, h0, i), F.P(b, h0, i), F.P(b, h0, i - d), F.P(a, h0, i - d)], [0, 1, 0], T(0x5a3a24, m));
    const [px, , pz] = F.P(c, 0, i - d * 0.55); B.lathe('inside', px, pz, [[0.03, h1 - 0.42], [0.17, h1 - 0.38], [0.06, h1 - 0.16], [0.01, h1 - 0.05]], T(lit ? 0xfff0cc : 0x8a8478, lit ? 1.5 : 0.6), 8);
    const cloth = [0x7a2226, 0x2f4a3c, 0xcbb890][Math.floor(rnd() * 3)]; // (in three folds)
    for (const e of [-1, 1]) for (let f = 0; f < 3; f++) { const q0 = c + e * (w / 2 + 0.06 - f * 0.1), q1 = c + e * (w / 2 - 0.04 - f * 0.1), oo = i - 0.1 - (f % 2) * 0.07, o2 = i - 0.1 - ((f + 1) % 2) * 0.07; B.poly('inside', [F.P(q0, h0, oo), F.P(q1, h0, o2), F.P(q1, h1, o2), F.P(q0, h1, oo)], F.n, T(cloth, (lit ? 0.9 : 0.5) * (f % 2 ? 0.72 : 1))); }
  }
  // the corner doors, folded back against the sides of the way in: panelled, glass in the upper half, brass at the foot; the
  // fanlight stays over them, and the date is on it in gold
  function openDoors(F, c, w, pts, o) {
    for (const e of [-1, 1]) {
      const p = c + e * (w / 2 - 0.012), n = F.dir(-e, 0, 0), leaf = (a, b, y0, y1, t, tone, k = 'paint') => { const q = p - e * t; B.poly(k, [F.P(q, y0, a), F.P(q, y0, b), F.P(q, y1, b), F.P(q, y1, a)], n, tone); if (t > 0.03) B.poly(k, [F.P(p, y0, b), F.P(q, y0, b), F.P(q, y1, b), F.P(p, y1, b)], F.n, tone); };
      const a = -0.72, b = -0.02; leaf(a, b, 0.32, 2.72, 0.045, WOOD); leaf(a + 0.1, b - 0.1, 0.5, 1.12, 0.055, 0x6d4428); leaf(a + 0.1, b - 0.1, 1.3, 2.58, 0.055, 0x9fb4a8); leaf(a + 0.1, b - 0.1, 1.98, 2.02, 0.06, WOOD); leaf(a + 0.02, b - 0.02, 0.33, 0.46, 0.058, GILT); leaf(b - 0.12, b - 0.07, 1.1, 1.55, 0.085, GILT);
    }
    const top = pts.filter((q) => q[1] > 2.8), m = [[c - w / 2, 2.87], ...top, [c + w / 2, 2.87]]; fill(F, 'glass', m, o - 0.03, 0xffffff);
    for (const k of [-0.55, 0, 0.55]) bar(F, c + k - 0.02, c + k + 0.02, 2.87, 3.95 - k * k * 0.5, o + 0.02, DARK, 0.05);
  }
  // the bays: { F, c (middle), w (bay width), sill }
  const bays = (F, n, m0, m1) => Array.from({ length: n }, (_, i) => { const w = (F.L - m0 - m1) / n; return { F, i, c: m0 + w * (i + 0.5), w, a: m0 + w * i, b: m0 + w * (i + 1) }; });
  const SB = bays(S, 7, 0.5, 0.35), EB = bays(E, 5, 0.35, 0.5), CB = [{ F: C, i: 0, c: C.L / 2, w: C.L, a: 0, b: C.L }];
  const CHLOE = EB[1];
  for (const q of [...SB, ...EB, ...CB]) {
    const { F, c, a, b } = q, corner = F === C, [gx, , gz] = F.P(c, 0, 0.3), g = Math.max(g0(gx, gz), 0), foot = -2.4;
    // ground floor: a wide window on a tiled dado, or a door
    const door = corner || (F === S && q.i === 3), low = Math.max(0.95, g + 0.6), w = corner ? 1.7 : door ? 1.75 : 2.35;
    q.door = door; q.low = low; q.gw = w;
    const y0 = door ? 0 : low, y1 = 4.0, rise = door ? 0.5 : 0.42, pts = outline(c, w, y0, y1, rise);
    panel(F, a, b, foot, GF - 0.35, pts, CREAM);
    reveal(F, pts, door ? 0.8 : DEEP, door ? 0x3a4b40 : 0xd8ccb0); band(F, 'render', pts, 0.17, 0.08, 0, TRIM);
    block(F, 'render', c - 0.17, c + 0.17, y1 - 0.05, y1 + 0.33, 0.18, TRIM);
    if (!door) {
      block(F, 'tile', c - w / 2 - 0.12, c + w / 2 + 0.12, low - 0.1, low, 0.17, TILE);
      const o = -DEEP + 0.1; band(F, 'paint', pts, -0.09, o, o - 0.08, DARK, true); bar(F, c - w / 2, c + w / 2, 3.04, 3.12, o + 0.02, DARK, 0.09); for (const k of [-1, 1]) bar(F, c + (k * w) / 6 - 0.025, c + (k * w) / 6 + 0.025, y0, y1 - 0.1, o, DARK);
      fill(F, 'glass', pts, o - 0.045, 0xffffff);
      // gold lettering's band on the glass, and leadlights over the transom
      for (let k = 0; k < 9; k++) bar(F, c - w / 2 + 0.12 + (k * (w - 0.24)) / 8 - 0.008, c - w / 2 + 0.12 + (k * (w - 0.24)) / 8 + 0.008, 3.12, y1 - 0.02 - (Math.abs(k - 4) / 4) ** 2 * rise, o - 0.03, 0x2a2a2a, 0.01);
    } else { // a pair of panelled doors with glass in their upper halves, a fanlight over them
      const o = -0.72; bar(F, c - w / 2, c + w / 2, 2.75, 2.87, o + 0.05, DARK, 0.1);
      if (corner) openDoors(F, c, w, pts, o);
      else {
      band(F, 'paint', pts, -0.1, o + 0.04, o - 0.08, DARK, true);
      for (const e of [-1, 1]) { const p = c + (e * w) / 4, h = w / 4 - 0.06; bar(F, p - h, p + h, 0.03, 1.15, o, WOOD); bar(F, p - h, p + h, 2.5, 2.75, o, WOOD); bar(F, p - h, p - h + 0.12, 1.15, 2.5, o, WOOD); bar(F, p + h - 0.12, p + h, 1.15, 2.5, o, WOOD); bar(F, p - h + 0.14, p + h - 0.14, 0.2, 0.98, o + 0.02, 0x6d4428, 0.02); bar(F, c + e * 0.07 - 0.015, c + e * 0.07 + 0.015, 1.1, 1.6, o + 0.07, GILT, 0.03); bar(F, p - h, p + h, 0.03, 0.18, o + 0.025, GILT, 0.02); }
      fill(F, 'glass', pts, o - 0.03, 0xffffff);
      }
      block(F, 'tile', c - w / 2 - 0.25, c + w / 2 + 0.25, -0.6, -0.005, 0.32, 0x6f7276);
    }
    // the tiled dado between the openings, up to the sills
    const dado = (p, r) => { if (r - p > 0.02) { block(F, 'tile', p, r, foot, low - 0.02, 0.06, TILE); block(F, 'tile', p, r, low - 0.02, low + 0.06, 0.1, 0x14291f); block(F, 'tile', p, r, foot, g + 0.24, 0.1, 0x3a3c40); } };
    if (door) { dado(a, c - w / 2 - 0.17); dado(c + w / 2 + 0.17, b); } else dado(a, b);
    // upstairs
    const chloe = q === CHLOE, ww = corner ? 1.15 : 1.25;
    { const wd = chloe ? 2.5 : ww, hole = outline(c, wd, GF + 0.95, GF + 3.45, chloe ? 0.45 : wd / 2); panel(F, a, b, GF - 0.35, F1, hole, CREAM); sash(F, c, wd, GF + 0.95, GF + 3.45, chloe ? 0.45 : wd / 2, { room: chloe ? 'chloe' : 'small', wide: chloe }); }
    { const hole = outline(c, ww, F1 + 0.75, F1 + 2.95, ww / 2); panel(F, a, b, F1, F2, hole, CREAM); sash(F, c, ww, F1 + 0.75, F1 + 2.95, ww / 2); }
    // shallow pilasters between the bays, with caps
    for (const e of q.i === 0 ? [a, b] : [b]) if (!corner) { const p0 = Math.max(0.02, e - 0.2), p1 = Math.min(F.L - 0.02, e + 0.2); block(F, 'render', p0, p1, GF + 0.72, F1 - 0.2, 0.07, TRIM); block(F, 'render', p0 - 0.05, p1 + 0.05, F1 - 0.42, F1 - 0.2, 0.13, TRIM); block(F, 'render', p0, p1, F1 + 0.24, F2 - 0.3, 0.07, TRIM); block(F, 'render', p0 - 0.05, p1 + 0.05, F2 - 0.52, F2 - 0.3, 0.13, TRIM); }
  }
  // plain ends of the walls (the margins beside the bays)
  for (const [F, a, b] of [[S, 0, 0.5], [S, S.L - 0.35, S.L], [E, 0, 0.35], [E, E.L - 0.5, E.L]]) { panel(F, a, b, -2.4, GF - 0.35, null, CREAM); panel(F, a, b, GF - 0.35, F1, null, CREAM); panel(F, a, b, F1, F2, null, CREAM); block(F, 'tile', a, b, -2.4, 0.95, 0.06, TILE); }
  // string courses, cornice on brackets, parapet: run round all three walls (mitred by running a little into each other at the cut)
  const run = (y0, y1, o, tone = TRIM, k = 'render') => { for (const F of [S, C, E]) { const e = o * 0.414; block(F, k, F === S ? 0 : -e, F === E ? F.L : F.L + e, y0, y1, o, tone, 0, F === S ? 'tbl' : F === E ? 'tbr' : 'tb'); } };
  run(GF - 0.35, GF - 0.2, 0.16); run(GF - 0.2, GF, 0.24); run(GF, GF + 0.72, 0.05, 0xdcd0b2); run(GF + 0.72, GF + 0.8, 0.12);
  run(F1 - 0.14, F1 + 0.02, 0.2); run(F1 + 0.02, F1 + 0.14, 0.3); run(F1 + 0.14, F1 + 0.24, 0.12);
  run(F2 - 0.3, F2 - 0.1, 0.1); run(F2 + 0.16, F2 + 0.3, 0.42); run(F2 + 0.3, F2 + 0.42, 0.56); run(F2 + 0.42, F2 + 0.5, 0.48);
  run(F2 - 0.1, F2 + 0.16, 0.06); run(F2 + 0.5, TOP - 0.16, 0.05, CREAM); run(TOP - 0.16, TOP, 0.18);
  for (const F of [S, C, E]) for (let q = 0.25; q < F.L - 0.1; q += 0.47) block(F, 'render', q - 0.08, q + 0.08, F2 - 0.1, F2 + 0.16, 0.34, TRIM, 0, 'blr'); // modillions
  for (const q of [...SB, ...EB]) { block(q.F, 'render', q.b - 0.22, q.b + 0.22, F2 + 0.5, TOP + 0.08, 0.14, TRIM); if (q.i === 0) block(q.F, 'render', q.a - 0.22 + 0.03, q.a + 0.22, F2 + 0.5, TOP + 0.08, 0.14, TRIM); band(q.F, 'render', [[q.a + 0.45, F2 + 0.68], [q.a + 0.45, TOP - 0.34], [q.b - 0.45, TOP - 0.34], [q.b - 0.45, F2 + 0.68]], -0.07, 0.09, 0.05, TRIM, true); }
  // the parapet's back and top, the roof, the side walls
  const PK = 0.32;
  for (const F of [S, C, E]) { const e = F === C ? 0.13 : 0; B.poly('render', [F.P(-0, TOP, 0.18), F.P(F.L, TOP, 0.18), F.P(F.L - e, TOP, -PK), F.P(e, TOP, -PK)], [0, 1, 0], TRIM); B.poly('render', [F.P(e, ROOF, -PK), F.P(F.L - e, ROOF, -PK), F.P(F.L - e, TOP, -PK), F.P(e, TOP, -PK)], F.dir(0, 0, -1), 0xcfc4a8); }
  { const t = [[x0, z0], [x1, z0], [x1, z1 - CUT], [x1 - CUT, z1], [x0, z1]]; for (let i = 1; i < 4; i++) B.poly('paint', [t[0], t[i], t[i + 1]].map((p) => [p[0], ROOF, p[1]]), [0, 1, 0], 0x6a6660); }
  { const W = front(x0, z0, x0, z1), N = front(x1, z0, x0, z0); for (const F of [W, N]) { const p = [[0, -3], [F.L, -3], [F.L, TOP - 0.05], [0, TOP - 0.05]]; B.poly('brick', p.map((q) => F.P(...q)), F.n, 0xffffff, p.map((q) => [q[0] / 2, q[1] / 2])); B.poly('brick', p.map((q) => F.P(q[0], Math.max(ROOF, q[1]), -0.3)), F.dir(0, 0, -1), 0xffffff, p.map((q) => [q[0] / 2, q[1] / 2])); B.poly('paint', [F.P(0, TOP - 0.05, 0), F.P(F.L, TOP - 0.05, 0), F.P(F.L, TOP - 0.05, -0.3), F.P(0, TOP - 0.05, -0.3)], [0, 1, 0], 0x9a938a); } }
  // the corner's pediment with the date, urns on the parapet
  { const c = C.L / 2; block(C, 'render', 0.12, C.L - 0.12, TOP, TOP + 0.95, 0.12, TRIM, -0.3); const a = [[0.0, TOP + 0.95], [C.L, TOP + 0.95], [c, TOP + 1.85]]; B.poly('render', a.map((q) => C.P(...q, 0.2)), C.n, TRIM, a.map((q) => [q[0] / 4, 0.4])); B.poly('render', a.map((q) => C.P(...q, -0.35)), C.dir(0, 0, -1), TRIM); for (const [p, q] of [[a[0], a[2]], [a[1], a[2]], [a[0], a[1]]]) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), sg = p === a[0] && q === a[1] ? [0, -1] : [((q[1] - p[1]) / l) * (p === a[0] ? -1 : 1), Math.abs(q[0] - p[0]) / l]; B.poly('render', [C.P(...p, 0.2), C.P(...q, 0.2), C.P(...q, -0.35), C.P(...p, -0.35)], C.dir(sg[0], sg[1], 0), TRIM); } }
  for (const [F, q] of [[S, 0.5], [S, SB[3].a], [S, SB[3].b], [S, S.L - 0.35], [E, 0.35], [E, E.L - 0.5]]) { const [x, , z] = F.P(q, 0, -0.08), y = TOP + 0.08; B.lathe('render', x, z, [[0.17, y], [0.17, y + 0.12], [0.07, y + 0.2], [0.09, y + 0.3], [0.23, y + 0.55], [0.25, y + 0.68], [0.1, y + 0.76], [0.06, y + 0.9], [0.005, y + 0.98]], TRIM, 10); }

  // (part "bar": the cheap room seen through the windows from down the street; close up js/pub-interior.js takes its place)
  // ---- the front bar: one room 4 m deep along both streets, seen through the windows ------------------------------------------------
  const iz = z1 - DEEP - 0.02, ix = x1 - DEEP - 0.02, bz = iz - 4.1, bx = ix - 4.1, H = 4.35, fl = 0.0;
  const lamps = []; for (let x = x0 + 2.4; x < bx; x += 3.3) lamps.push([x, iz - 1.4]); for (let z = z0 + 2; z < bz; z += 3.2) lamps.push([ix - 1.4, z]); lamps.push([ix - 2.1, iz - 2.1]);
  const glow = (p, n, tone, amb = 0.5) => { let k = amb; for (const [x, z] of lamps) { const d = [x - p[0], 2.75 - p[1], z - p[2]], l = Math.hypot(...d) || 1; if (l < 4.6) k += 0.95 * (1 - l / 4.6) ** 2 * (0.35 + 0.65 * Math.max(0, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / l)); } return new THREE.Color(tone).multiply(new THREE.Color(k, k * 0.86, k * 0.62)); };
  const inWall = (ax, az, bx_, bz_, y0, y1, n, tone) => { const L = Math.hypot(bx_ - ax, bz_ - az), m = Math.max(1, Math.round(L / 1.1)), v = Math.max(1, Math.round((y1 - y0) / 1.1)); for (let i = 0; i < m; i++) for (let j = 0; j < v; j++) { const q = (t, w) => [ax + (bx_ - ax) * t, y0 + (y1 - y0) * w, az + (bz_ - az) * t], P4 = [q(i / m, j / v), q((i + 1) / m, j / v), q((i + 1) / m, (j + 1) / v), q(i / m, (j + 1) / v)]; quad(P4, n, tone); } };
  const quad = (P4, n, tone) => { const q = B.part('bar'), b = q.pos.length / 3; B.poly('bar', P4, n, 0xffffff); P4.forEach((p, i) => { const c = glow(p, n, tone); q.col.splice((b + i) * 3, 3, c.r, c.g, c.b); }); };
  const slab = (ax, bx_, az, bz_, y, n, tone, chk = null) => { const m = Math.max(1, Math.round((bx_ - ax) / 0.9)), v = Math.max(1, Math.round((bz_ - az) / 0.9)); for (let i = 0; i < m; i++) for (let j = 0; j < v; j++) { const X = (t) => ax + ((bx_ - ax) * t) / m, Z = (t) => az + ((bz_ - az) * t) / v; quad([[X(i), y, Z(j)], [X(i + 1), y, Z(j)], [X(i + 1), y, Z(j + 1)], [X(i), y, Z(j + 1)]], n, chk && (i + j) % 2 ? chk : tone); } };
  const boxIn = (a, b, y0, y1, c, d, tone, k = 1) => { const e = (n, P4) => quad(P4, n, tone); e([1, 0, 0], [[b, y0, c], [b, y0, d], [b, y1, d], [b, y1, c]]); e([-1, 0, 0], [[a, y0, c], [a, y0, d], [a, y1, d], [a, y1, c]]); e([0, 0, 1], [[a, y0, d], [b, y0, d], [b, y1, d], [a, y1, d]]); e([0, 0, -1], [[a, y0, c], [b, y0, c], [b, y1, c], [a, y1, c]]); e([0, 1, 0], [[a, y1, c], [b, y1, c], [b, y1, d], [a, y1, d]]); };
  // the street rises to the north and west, so the boards lie in steps, each clear of the paving under the building
  const up = (z) => Math.max(g0(x0, z), g0(ix, z)) + 0.04, FB = up(bz), ZN = 4, zStep = (bz - z0 - 0.1) / ZN, zone = (z) => Math.min(ZN - 1, Math.max(0, Math.floor((bz - z) / zStep)));
  const levels = Array.from({ length: ZN }, (_, i) => Math.max(FB, g0(bx, bz - (i + 1) * zStep) + 0.04)), barFloor = (x, z) => (z >= bz ? FB : levels[zone(z)]);
  slab(x0 + 0.1, ix, bz, iz, FB, [0, 1, 0], 0x7a5232, 0x6a4528);
  levels.forEach((y, i) => { slab(bx, ix, bz - (i + 1) * zStep, bz - i * zStep, y, [0, 1, 0], 0x7a5232, 0x6a4528); const y0 = i ? levels[i - 1] : FB; if (y > y0 + 0.01) quad([[bx, y0, bz - i * zStep], [ix, y0, bz - i * zStep], [ix, y, bz - i * zStep], [bx, y, bz - i * zStep]], [0, 0, 1], 0x4a2c18); });
  const lift = (from, dy) => { const q = B.part('bar').pos; for (let i = from + 1; i < q.length; i += 3) q[i] += dy; }, mark = () => B.part('bar').pos.length; slab(x0 + 0.1, ix, bz, iz, H, [0, -1, 0], 0xf2e3bd); slab(bx, ix, z0 + 0.1, bz, H, [0, -1, 0], 0xf2e3bd);
  for (const [a, b, c, d, n] of [[x0 + 0.1, bz, bx, bz, [0, 0, 1]], [bx, bz, bx, z0 + 0.1, [1, 0, 0]], [x0 + 0.1, bz, x0 + 0.1, iz, [1, 0, 0]], [bx, z0 + 0.1, ix, z0 + 0.1, [0, 0, 1]]]) { inWall(a, b, c, d, fl, 1.35, n, 0x5a3420); inWall(a, b, c, d, 1.35, H, n, 0xc9a56a); inWall(a + n[0] * 0.03, b + n[2] * 0.03, c + n[0] * 0.03, d + n[2] * 0.03, 1.3, 1.4, n, 0x3a2012); }
  for (const F of [S, E]) { // (the street walls' inner faces, between the windows, so the room is closed)
    for (const q of F === S ? SB : EB) { const o = -DEEP - 0.02, n = F.dir(0, 0, -1); for (const [a, b, y0, y1] of [[q.a, q.c - q.gw / 2, 0, H], [q.c + q.gw / 2, q.b, 0, H], [q.c - q.gw / 2, q.c + q.gw / 2, 0, q.door ? 0.001 : q.low]]) if (b - a > 0.01 && y1 - y0 > 0.01) quad([F.P(a, y0, o), F.P(b, y0, o), F.P(b, y1, o), F.P(a, y1, o)], n, 0xb8935a); }
  }
  // the bar itself along the Flinders St side's back wall, bottles on lit shelves, stools; high tables on the Swanston St side
  { const m0 = mark(), a = SB[1].c - 0.6, b = SB[5].c - 1.0, X = (q) => S.P(q, 0)[0], A = X(a), D = X(b);
    boxIn(A, D, fl, 1.08, bz + 1.2, bz + 1.75, 0x4a2614); boxIn(A - 0.08, D + 0.08, 1.08, 1.15, bz + 1.1, bz + 1.88, 0xb5763a); boxIn(A, D, 0, 1.0, bz + 0.02, bz + 0.45, 0x3a2012);
    B.poly('bar', [[A, 1.1, bz + 0.05], [D, 1.1, bz + 0.05], [D, 3.4, bz + 0.05], [A, 3.4, bz + 0.05]], [0, 0, 1], new THREE.Color(0xffc877)); // the mirror, lit
    const G = [0x2f6b3a, 0xb8742a, 0x9a1f24, 0xd8c98a, 0x3b5a96, 0xe9e2c8]; let k = 0;
    for (const y of [1.55, 2.1, 2.65]) { boxIn(A, D, y - 0.05, y, bz + 0.05, bz + 0.34, 0x6a4020); for (let x = A + 0.2; x < D - 0.1; x += 0.23, k++) { const h = 0.22 + ((k * 7) % 5) * 0.025, c = new THREE.Color(G[(k * 5) % 6]).multiplyScalar(1.15); B.lathe('bar', x, bz + 0.2, [[0.045, y], [0.045, y + h], [0.016, y + h + 0.05], [0.016, y + h + 0.13]], c, 6); } }
    for (let x = A + 0.5; x < D; x += 1.15) { B.lathe('bar', x, bz + 2.35, [[0.2, 0.01], [0.04, 0.05], [0.04, 0.7], [0.19, 0.74], [0.2, 0.8], [0.01, 0.82]], glow([x, 0.7, bz + 2.3], [0, 1, 0], 0x7a2226), 8); }
    for (let x = A + 1; x < D; x += 2.2) for (const e of [-0.14, 0, 0.14]) B.lathe('bar', x + e, bz + 1.45, [[0.03, 1.15], [0.022, 1.5], [0.035, 1.52], [0.03, 1.66], [0.01, 1.68]], new THREE.Color([0xd9b45a, 0x9a1f24, 0x2f6b3a][Math.round(e * 7) + 1]), 6); // the taps
    lift(m0, FB);
  }
  const barTables = [[ix - 1.2, z0 + 3], [ix - 1.2, z0 + 6.4], [ix - 1.3, z0 + 9.8]];
  for (const [x, z] of barTables) { const m0 = mark(); B.lathe('bar', x, z, [[0.24, 0.01], [0.04, 0.05], [0.04, 1.02], [0.36, 1.03], [0.36, 1.08], [0.005, 1.085]], glow([x, 1, z], [0, 1, 0], 0x8a5a30), 10); for (const [e, f] of [[0.12, 0.1], [-0.14, -0.05]]) { B.lathe('bar', x + e, z + f, [[0.03, 1.085], [0.036, 1.2]], new THREE.Color(0xe59a1f), 7); B.lathe('bar', x + e, z + f, [[0.037, 1.2], [0.037, 1.225], [0.002, 1.23]], new THREE.Color(0xfffbea), 7); } lift(m0, barFloor(x, z)); }
  for (const [x, z] of lamps) { B.lathe('bar', x, z, [[0.012, 2.95], [0.012, H]], 0x2a1a10, 4); B.lathe('bar', x, z, [[0.24, 2.7], [0.22, 2.78], [0.05, 2.98]], new THREE.Color(0x1f5a3a), 10); B.lathe('bar', x, z, [[0.01, 2.62], [0.09, 2.66], [0.1, 2.74]], new THREE.Color(2.0, 1.7, 1.15), 8); }
  for (const [x, z, n] of [[x0 + 6, bz, 0], [x0 + 20.0, bz, 0]]) { boxIn(x - 0.6, x + 0.6, 1.9, 2.8, z + 0.01, z + 0.06, 0xd9b45a); boxIn(x - 0.5, x + 0.5, 2.0, 2.7, z + 0.03, z + 0.075, 0x3b5548); }

  // ---- signs: a picture from the sheet on a wall, or freestanding -----------------------------------------------------------------------
  const pic = (key, P4, n) => { const [a, b, c, d] = SHEET[key], u0 = a / 2048, u1 = (a + c) / 2048, v0 = 1 - (b + d) / 2048, v1 = 1 - b / 2048; B.poly('sign', P4, n, 0xffffff, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); };
  const onWall = (F, key, c, y, w, h, o) => pic(key, [F.P(c - w / 2, y - h / 2, o), F.P(c + w / 2, y - h / 2, o), F.P(c + w / 2, y + h / 2, o), F.P(c - w / 2, y + h / 2, o)], F.n);
  for (const F of [S, E]) { const w = F === S ? 12.6 : 10.6, h = w * 0.0735, y = (F2 + 0.5 + TOP - 0.16) / 2; block(F, 'paint', F.L / 2 - w / 2 - 0.06, F.L / 2 + w / 2 + 0.06, y - h / 2 - 0.06, y + h / 2 + 0.06, 0.24, 0x14231c); onWall(F, 'name', F.L / 2, y, w, h, 0.248); } // along the parapet, over the verandah's edge from any distance
  onWall(C, 'year', C.L / 2, TOP + 0.5, 1.2, 0.78, 0.128);
  for (const [F, q, k] of [[S, S.L - 1.15, 'hotel'], [E, 1.15, 'bar'], [S, SB[2].a, 'bar'], [E, EB[3].b, 'hotel']]) { // blade signs on iron arms
    const y0 = F1 - 1.55, y1 = F1 + 1.95, a = 0.42, b = 1.55; for (const sd of [-1, 1]) { const o = q + sd * 0.11, p = sd > 0 ? [a, b] : [b, a]; pic(k, [F.P(o, y0, p[1]), F.P(o, y0, p[0]), F.P(o, y1, p[0]), F.P(o, y1, p[1])], F.dir(sd, 0, 0)); }
    block(F, 'paint', q - 0.108, q + 0.108, y0 - 0.06, y1 + 0.06, b + 0.05, GILT, a - 0.05); for (const y of [y0 + 0.4, y1 - 0.4]) block(F, 'paint', q - 0.03, q + 0.03, y, y + 0.06, a, STEEL, 0.05);
  }
  { // the case with the day's menu by the corner door, and one by the Flinders St door
    for (const [F, q] of [[S, SB[3].b - 0.32], [S, S.L - 0.38]]) { block(F, 'paint', q - 0.3, q + 0.3, 1.25, 2.15, 0.14, WOOD); onWall(F, 'menu', q, 1.7, 0.5, 0.78, 0.146); }
  }
  // Chloé's room: she hangs a metre inside the glass, on a red wall under a picture lamp
  { const F = E, { c } = CHLOE, y0 = GF + 0.65, y1 = GF + 3.8, i = -DEEP, d = 1.25, a = c - 1.75, b = c + 1.75, Tn = (h, k) => new THREE.Color(h).multiplyScalar(k), I = (P4, n, t) => B.poly('inside', P4, n, t);
    for (let k = 0; k < 6; k++) { const p = a + ((b - a) * k) / 6, r = a + ((b - a) * (k + 1)) / 6, L = 0.62 + 0.42 * Math.exp(-(((p + r) / 2 - c) ** 2) / 0.6); I([F.P(p, y0, i - d), F.P(r, y0, i - d), F.P(r, y1, i - d), F.P(p, y1, i - d)], F.n, Tn(0xa33a2c, L)); }
    I([F.P(a, y0, i), F.P(a, y0, i - d), F.P(a, y1, i - d), F.P(a, y1, i)], F.dir(1, 0, 0), Tn(0xa33a2c, 0.5)); I([F.P(b, y0, i), F.P(b, y0, i - d), F.P(b, y1, i - d), F.P(b, y1, i)], F.dir(-1, 0, 0), Tn(0xa33a2c, 0.5)); I([F.P(a, y1, i), F.P(b, y1, i), F.P(b, y1, i - d), F.P(a, y1, i - d)], [0, -1, 0], Tn(0xf2e0b4, 0.95)); I([F.P(a, y0, i), F.P(b, y0, i), F.P(b, y0, i - d), F.P(a, y0, i - d)], [0, 1, 0], Tn(0x5a3420, 0.8));
    onWall(F, 'chloe', c, GF + 2.32, 1.42, 2.13, i - d + 0.05); block(F, 'inside', c - 0.76, c + 0.76, GF + 1.2, GF + 3.44, i - d + 0.045, Tn(0xc9a14a, 0.9), i - d); block(F, 'inside', c - 0.35, c + 0.35, GF + 3.46, GF + 3.52, i - d + 0.3, Tn(0xffe9b8, 1.6), i - d); onWall(F, 'plaque', c, GF + 1.1, 0.5, 0.12, i - d + 0.02);
    onWall(F, 'chloeBar', c, GF + 0.42 + 0.2, 2.2, 0.39, 0.245 + 0.1); block(F, 'paint', c - 1.14, c + 1.14, GF + 0.4, GF + 0.84, 0.34, 0x1d1712, 0.05);
  }

  // ---- the verandah ------------------------------------------------------------------------------------------------------------------------
  const vy = (o) => 4.62 - 0.4 * (o / VER) - 0.32 * Math.max(0, (o - VER * 0.62) / (VER * 0.38)) ** 2; // a bull-nosed roof
  const prof = [0, 0.62, 0.78, 0.9, 1].map((t) => t * VER), POST = VER - 0.22, posts = [], tanC = 0.414;
  const ends = (F, o) => (F === S ? [0, F.L + tanC * o] : F === E ? [-tanC * o, F.L] : [-tanC * o, F.L + tanC * o]);
  for (const F of [S, C, E]) {
    const N = Math.max(1, Math.round((F.L + VER * 0.4) / 0.62));
    for (let j = 0; j + 1 < prof.length; j++) { const o0 = prof[j], o1 = prof[j + 1], [a0, b0] = ends(F, o0), [a1, b1] = ends(F, o1), l = Math.hypot(o1 - o0, vy(o0) - vy(o1)), n = F.dir(0, (o1 - o0) / l, (vy(o0) - vy(o1)) / l), dn = n.map((q) => -q); // striped iron on top, boards under it
      for (let i = 0; i < N; i++) { const f = (a, b, t) => a + (b - a) * (t / N), P4 = [F.P(f(a0, b0, i), vy(o0) + 0.05, o0), F.P(f(a0, b0, i + 1), vy(o0) + 0.05, o0), F.P(f(a1, b1, i + 1), vy(o1) + 0.05, o1), F.P(f(a1, b1, i), vy(o1) + 0.05, o1)]; B.poly('paint', P4, n, i % 2 ? 0xe9dfc6 : 0x2c5a45); }
      B.poly('paint', [F.P(a0, vy(o0), o0), F.P(b0, vy(o0), o0), F.P(b1, vy(o1), o1), F.P(a1, vy(o1), o1)], dn, 0xe9e0c8); }
    // the gutter and signboard along its edge, the beam on the posts, the lace under it
    const [a, b] = ends(F, VER), edge = vy(VER); block(F, 'paint', a, b, edge - 0.02, edge + 0.12, VER + 0.08, 0x14231c, VER - 0.02);
    const [pa, pb] = ends(F, POST), beam = vy(POST) - 0.06; block(F, 'paint', pa, pb, beam - 0.12, beam, POST + 0.05, IRON, POST - 0.05);
    { const fw = Math.min(b - a - 0.8, 13), m = (a + b) / 2; if (F !== C) { block(F, 'paint', m - fw / 2 - 0.04, m + fw / 2 + 0.04, edge + 0.12, edge + 0.12 + fw * 0.046 + 0.06, VER + 0.1, 0x3a0f10, VER + 0.02); onWall(F, 'fascia', m, edge + 0.15 + (fw * 0.044) / 2, fw, fw * 0.044, VER + 0.106); }
      else { block(F, 'paint', m - 2.24, m + 2.24, edge + 0.12, edge + 0.74, VER + 0.1, 0x3a0f10, VER + 0.02); onWall(F, 'comein', m, edge + 0.43, 4.4, 0.56, VER + 0.106); } } // over the corner doors, seen from the crossing
    const n = F === S ? 7 : F === E ? 5 : 1, cs = Array.from({ length: n + 1 }, (_, i) => pa + (F === C ? 0 : F === S ? 0.25 : 0) + ((pb - pa - (F === C ? 0 : 0.25)) * i) / n);
    const lace = (s0, s1, y0, y1, u0, u1, v0, v1) => B.poly('lace', [F.P(s0, y0, POST), F.P(s1, y0, POST), F.P(s1, y1, POST), F.P(s0, y1, POST)], F.n, IRON, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    cs.forEach((q, i) => {
      if (!(F === C || (F === S && i === n) || (F === E && i === 0))) posts.push(F.P(q, 0, POST)); else if (F === C) posts.push(F.P(q, 0, POST));
      if (i === n) return;
      const r = cs[i + 1], w = r - q; lace(q, r, beam - 0.12 - 0.5, beam - 0.12, 0, Math.round(w / 0.36) / 4, 0.5, 1); // the frieze
      const k = Math.min(0.75, w / 2 - 0.05); lace(q + 0.05, q + 0.05 + k, beam - 0.62 - k, beam - 0.62, 0, 0.5, 0, 0.49); lace(r - 0.05 - k, r - 0.05, beam - 0.62 - k, beam - 0.62, 0.5, 0, 0, 0.49);
    });
    if (F !== C) for (let i = 0; i < n; i++) { const q = (cs[i] + cs[i + 1]) / 2, [x, , z] = F.P(q, 0, 1.5), t = vy(1.5); B.lathe('paint', x, z, [[0.02, t - 0.42], [0.02, t]], IRON, 5); B.lathe('lamp', x, z, [[0.01, t - 0.78], [0.11, t - 0.72], [0.16, t - 0.6], [0.12, t - 0.47], [0.05, t - 0.42]], 0xfff0d0, 10); B.lathe('paint', x, z, [[0.13, t - 0.47], [0.05, t - 0.38], [0.02, t - 0.36]], GILT, 8); }
    else { const [x, , z] = F.P(F.L / 2, 0, 1.35), t = vy(1.35); B.lathe('lamp', x, z, [[0.01, t - 0.95], [0.16, t - 0.86], [0.24, t - 0.66], [0.17, t - 0.46], [0.06, t - 0.4]], 0xfff0d0, 12); B.lathe('paint', x, z, [[0.18, t - 0.46], [0.06, t - 0.34], [0.02, t]], GILT, 10); }
  }
  for (const [x, , z] of posts) { // each stands on its own bit of footpath
    const y = g0(x, z), t = vy(POST) - 0.15;
    B.lathe('paint', x, z, [[0.17, y - 0.1], [0.17, y + 0.08], [0.12, y + 0.16], [0.12, y + 0.62], [0.09, y + 0.7], [0.075, y + 0.78], [0.055, t - 0.8], [0.09, t - 0.76], [0.06, t - 0.7], [0.06, t - 0.3], [0.13, t - 0.12], [0.13, t]], IRON, 10); B.lathe('paint', x, z, [[0.126, y + 0.6], [0.126, y + 0.64]], GILT, 10); B.lathe('paint', x, z, [[0.097, t - 0.79], [0.097, t - 0.75]], GILT, 10);
  }

  // ---- tables on the Flinders St footpath, against the wall ---------------------------------------------------------------------------------------
  const tables = [1, 2, 4, 5].map((i) => { const [x, , z] = S.P(SB[i].c, 0, 1.05); return [x, z]; });
  for (const [x, z] of tables) { const y = g0(x, z); B.lathe('paint', x, z, [[0.28, y], [0.28, y + 0.03], [0.045, y + 0.06], [0.045, y + 1.02], [0.38, y + 1.03], [0.38, y + 1.08], [0.005, y + 1.085]], 0x5b3a22, 12); for (const [e, f] of [[0.16, 0.08], [-0.15, 0.1]]) { B.lathe('paint', x + e, z + f, [[0.03, y + 1.085], [0.037, y + 1.2]], 0xe59a1f, 8); B.lathe('paint', x + e, z + f, [[0.038, y + 1.2], [0.038, y + 1.228], [0.003, y + 1.232]], 0xfffbea, 8); } }

  // ---- the roof: a deck with a bar, umbrellas, planters and strings of lights; billboards behind it ---------------------------------------------------
  const DX0 = x1 - 11, DZ0 = z0 + 6.6, D = ROOF + 0.12;
  B.box('paint', DX0, x1 - 0.4, ROOF - 0.05, D, DZ0, z1 - CUT - 0.2, 0x9a7a55); B.box('paint', DX0, x1 - CUT - 0.3, ROOF - 0.05, D, z1 - CUT - 0.2, z1 - 0.4, 0x9a7a55);
  for (let x = DX0 + 0.3; x < x1 - 2.4; x += 0.6) B.box('paint', x, x + 0.02, D - 0.01, D + 0.004, DZ0, z1 - 0.42, 0x6d5337, '+y');
  B.box('paint', DX0 + 0.2, DX0 + 5, D, D + 1.08, DZ0 + 0.9, DZ0 + 1.5, 0x2c5a45); B.box('paint', DX0 + 0.1, DX0 + 5.1, D + 1.08, D + 1.14, DZ0 + 0.82, DZ0 + 1.58, 0xb98a56); B.box('paint', DX0 + 0.1, DX0 + 5.1, D + 2.5, D + 2.62, DZ0 - 0.1, DZ0 + 1.9, 0x8a2224); for (const x of [DX0 + 0.2, DX0 + 4.9]) for (const z of [DZ0 + 0.05, DZ0 + 1.7]) B.box('paint', x - 0.05, x + 0.05, D, D + 2.5, z - 0.05, z + 0.05, 0x3a2a1c, '+x-x+z-z');
  B.box('paint', DX0 + 0.2, DX0 + 5, D, D + 2.4, DZ0 - 0.05, DZ0 + 0.05, 0x5b3a22); for (let i = 0; i < 17; i++) B.lathe('paint', DX0 + 0.6 + i * 0.26, DZ0 + 0.18, [[0.045, D + 1.5], [0.045, D + 1.75], [0.015, D + 1.86]], [0x2f6b3a, 0xb8742a, 0x9a1f24, 0xd8c98a][i % 4], 6); B.box('paint', DX0 + 0.4, DX0 + 4.8, D + 1.45, D + 1.5, DZ0 + 0.05, DZ0 + 0.32, 0x8a5c30);
  const roofT = [[x1 - 2.6, DZ0 + 2.2], [x1 - 2.8, DZ0 + 5.8], [x1 - 6.4, z1 - 2.3], [x1 - 9.6, z1 - 2.3]];
  roofT.forEach(([x, z], i) => { B.lathe('paint', x, z, [[0.3, D], [0.05, D + 0.05], [0.05, D + 1.03], [0.4, D + 1.04], [0.4, D + 1.08], [0.02, D + 1.085]], 0x7a5232, 10); B.lathe('paint', x, z, [[0.025, D + 1.08], [0.025, D + 2.75]], 0xe8e2d2, 6);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.28319, b = ((k + 1) / 8) * 6.28319, p = [x, D + 2.85, z], q = [x + Math.cos(a) * 1.45, D + 2.3, z + Math.sin(a) * 1.45], r = [x + Math.cos(b) * 1.45, D + 2.3, z + Math.sin(b) * 1.45], m = (a + b) / 2, tone = k % 2 ? 0xf3ead2 : i % 2 ? 0x8a2224 : 0x2c5a45; B.poly('paint', [p, q, r], [Math.cos(m) * 0.38, 0.92, Math.sin(m) * 0.38], tone); B.poly('paint', [p, q, r].map((v) => [v[0], v[1] - 0.015, v[2]]), [-Math.cos(m) * 0.38, -0.92, -Math.sin(m) * 0.38], tone); B.poly('paint', [q, r, [r[0], r[1] - 0.16, r[2]], [q[0], q[1] - 0.16, q[2]]], [Math.cos(m), 0, Math.sin(m)], tone); } });
  for (const [x, z, a, b] of [[DX0 + 0.35, z1 - 4.5, 0.35, 2.6], [x1 - 0.95, z1 - 5.4, 0.35, 2.4]]) { B.box('paint', x - a, x + a, D, D + 0.55, z - b, z + b, 0x4a5a50); for (let k = 0; k < 9; k++) B.lathe('paint', x + Math.sin(k * 2.1) * 0.12, z - b + 0.3 + (k * (2 * b - 0.6)) / 8, [[0.12, D + 0.5], [0.32, D + 0.75], [0.26, D + 1.05], [0.02, D + 1.25]], [0x4f7a3a, 0x3f6a34, 0x628a44][k % 3], 7); }
  const strings = [[[DX0 + 0.2, D + 2.7, DZ0 + 2], [x1 - 0.6, D + 2.7, z1 - 2.6]], [[DX0 + 0.2, D + 2.7, z1 - 0.7], [x1 - 0.6, D + 2.7, DZ0 + 0.4]], [[DX0 + 5, D + 2.6, DZ0 + 0.4], [DX0 + 5, D + 2.7, z1 - 0.7]]];
  for (const [a, b] of strings) { B.box('paint', b[0] - 0.03, b[0] + 0.03, D, b[1], b[2] - 0.03, b[2] + 0.03, 0x2b2f33, '+x-x+z-z'); B.box('paint', a[0] - 0.03, a[0] + 0.03, D, a[1], a[2] - 0.03, a[2] + 0.03, 0x2b2f33, '+x-x+z-z'); const N = 14, q = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * 0.45, a[2] + (b[2] - a[2]) * t]; for (let i = 0; i < N; i++) { const p = q(i / N), r = q((i + 1) / N); B.poly('paint', [p, r, [r[0], r[1] + 0.02, r[2]], [p[0], p[1] + 0.02, p[2]]], [0, 0, 1], 0x1a1a1a); B.poly('paint', [p, r, [r[0], r[1] + 0.02, r[2]], [p[0], p[1] + 0.02, p[2]]], [0, 0, -1], 0x1a1a1a); if (i) B.lathe('lamp', p[0], p[2], [[0.005, p[1] - 0.15], [0.05, p[1] - 0.09], [0.02, p[1]]], 0xffd890, 5); } }
  for (const [x, z] of [[x0 + 1.2, z0 + 3], [x0 + 1.2, z1 - 6], [x0 + 9.5, z0 + 0.9]]) { B.box('brick', x - 0.55, x + 0.55, ROOF, ROOF + 2.3, z - 0.4, z + 0.4, 0xffffff); B.box('render', x - 0.65, x + 0.65, ROOF + 2.3, ROOF + 2.5, z - 0.5, z + 0.5, TRIM); for (const e of [-0.28, 0.28]) B.lathe('paint', x + e, z, [[0.13, ROOF + 2.5], [0.1, ROOF + 3.05], [0.14, ROOF + 3.1]], 0xb5683c, 8); }
  // billboards on lattice frames, with lamps on arms
  const boardAt = (F, key, c, y, w, o) => { const h = w * 0.41, b = o - 0.22; onWall(F, key, c, y + h / 2, w, h, o); block(F, 'paint', c - w / 2 - 0.12, c + w / 2 + 0.12, y - 0.12, y + h + 0.12, o - 0.01, 0x2f3437, b); B.poly('paint', [F.P(c - w / 2 - 0.12, y - 0.12, b), F.P(c + w / 2 + 0.12, y - 0.12, b), F.P(c + w / 2 + 0.12, y + h + 0.12, b), F.P(c - w / 2 - 0.12, y + h + 0.12, b)], F.dir(0, 0, -1), 0x3b4043);
    for (let k = 0; k <= 4; k++) { const q = c - w / 2 + 0.2 + ((w - 0.4) * k) / 4; block(F, 'paint', q - 0.06, q + 0.06, ROOF, y + h, b, STEEL, b - 0.12); const [p, r] = [F.P(q, y + h * 0.6, b - 0.1), F.P(q, ROOF, b - 1.7)]; const l = Math.hypot(1.6, y + h * 0.6 - ROOF); B.poly('paint', [p, r, [r[0] + F.u[0] * 0.09, r[1], r[2] + F.u[2] * 0.09], [p[0] + F.u[0] * 0.09, p[1], p[2] + F.u[2] * 0.09]], F.dir(0, 1.6 / l, -(y + h * 0.6 - ROOF) / l), STEEL); if (k < 4) { const m = q + (w - 0.4) / 8; block(F, 'paint', m - 0.02, m + 0.02, y - 0.3, y - 0.26, o + 0.9, STEEL, o - 0.1); block(F, 'paint', m - 0.14, m + 0.14, y - 0.34, y - 0.22, o + 1.05, 0x22282b, o + 0.85); B.poly('lamp', [F.P(m - 0.11, y - 0.215, o + 0.87), F.P(m + 0.11, y - 0.215, o + 0.87), F.P(m + 0.11, y - 0.215, o + 1.03), F.P(m - 0.11, y - 0.215, o + 1.03)], [0, 1, 0], 0xffffff); } }
    block(F, 'paint', c - w / 2, c + w / 2, y - 0.75, y - 0.7, b + 0.5, STEEL, b - 0.1); };
  boardAt(S, 'ad1', 6.9, ROOF + 2.6, 11.2, -2.2); boardAt(E, 'ad2', E.L - 5.2, ROOF + 2.9, 9.2, -1.3); boardAt(S, 'ad3', S.L - 5.2, ROOF + 4.4, 8.2, -(z1 - z0) + 5.4);

  // ---- meshes --------------------------------------------------------------------------------------------------------------------------------
  const root = new THREE.Group(); root.name = 'YoungJackson'; root.position.y = Y; scene.add(root);
  const near = new THREE.Group(), far = new THREE.Group(); root.add(near, far);
  const std = (o) => new THREE.MeshStandardNodeMaterial({ vertexColors: true, ...o }), sheet = signSheet(), lit = [];
  const mats = {
    render: std({ map: Object.assign(renderTex(), { userData: { maxCap: 512 } }), roughness: 0.9 }), brick: std({ map: brickTex(), roughness: 0.95 }), tile: std({ roughness: 0.22 }), paint: std({ roughness: 0.55 }),
    lace: std({ map: laceTex(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6 }), sign: std({ map: sheet, emissiveMap: sheet, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.6 }),
    inside: new THREE.MeshBasicNodeMaterial({ vertexColors: true }), bar: new THREE.MeshBasicNodeMaterial({ vertexColors: true }), lamp: new THREE.MeshBasicNodeMaterial({ vertexColors: true }),
    glass: std({ color: 0x8fa6b2, transparent: true, opacity: 0.2, roughness: 0.06, metalness: 0.1, depthWrite: false })
  };
  for (const [k, m] of Object.entries(mats)) { const o = new THREE.Mesh(B.geometry(k), m); o.name = 'YoungJackson-' + k; o.castShadow = k === 'render' || k === 'brick' || k === 'paint'; o.receiveShadow = k !== 'glass' && k !== 'inside' && k !== 'bar' && k !== 'lamp'; (k === 'sign' ? root : near).add(o); }
  { // from far off: the block with its fronts drawn on
    const px = 24, tw = Math.ceil((S.L + CUT) * px), th = Math.ceil((TOP + 2.4) * px), draw = (night) => canvasTex(1024, 1024, (g) => { g.fillStyle = night ? '#000' : '#8f8878'; g.fillRect(0, 0, 1024, 1024);
      [[SB, S.L + CUT, 0, 0], [EB, E.L + CUT, CUT, 512]].forEach(([bs, L, m, top]) => { const X = (v) => ((v + m) / (L)) * 1024, V = (v) => top + 506 - ((v + 2.4) / (TOP + 2.4)) * 500; if (!night) { g.fillStyle = '#d6ccb4'; g.fillRect(0, V(TOP), 1024, V(-2.4) - V(TOP)); g.fillStyle = '#1f3f30'; g.fillRect(0, V(0.95), 1024, V(-2.4) - V(0.95)); g.fillStyle = '#efe7d3'; for (const y of [GF, F1, F2 + 0.4, TOP]) g.fillRect(0, V(y), 1024, 9); g.fillStyle = 'rgba(40,34,26,.4)'; for (const y of [GF - 0.35, F1 - 0.3, F2 - 0.05]) g.fillRect(0, V(y), 1024, 7); }
        for (const q of bs) for (const [w, y0, y1] of [[q.gw, 0.9, 4.0], [1.25, GF + 0.95, GF + 3.45], [1.25, F1 + 0.75, F1 + 2.95]]) { g.fillStyle = night ? '#ffbe6a' : '#3d342a'; const a = X(q.c - w / 2), b = X(q.c + w / 2); g.beginPath(); g.moveTo(a, V(y0)); g.lineTo(a, V(y1) + (b - a) / 2); g.arc((a + b) / 2, V(y1) + (b - a) / 2, (b - a) / 2, Math.PI, 0); g.lineTo(b, V(y0)); g.fill(); } }); });
    const q = new Parts(), v = (t, y) => 1 - (t + 506 - ((y + 2.4) / (TOP + 2.4)) * 500) / 1024, w = (F, L, a, t) => { const e = 0.03; q.poly('far', [F.P(a, -2.4), F.P(a + L, -2.4), F.P(a + L, TOP), F.P(a, TOP)], F.n, 0xffffff, [[0.001, v(t, -2.4 + e)], [0.999, v(t, -2.4 + e)], [0.999, v(t, TOP - e)], [0.001, v(t, TOP - e)]]); };
    w(S, S.L + CUT, 0, 0); w(E, E.L + CUT, -CUT, 512); const u = [[0.5, 0.004], [0.5, 0.004], [0.5, 0.004], [0.5, 0.004]]; q.poly('far', [[x0, ROOF, z0], [x1, ROOF, z0], [x1, ROOF, z1], [x0, ROOF, z1]], [0, 1, 0], 0x8a8478, u); q.poly('far', [[x0, -3, z0], [x0, -3, z1], [x0, TOP, z1], [x0, TOP, z0]], [-1, 0, 0], 0xb07a5c, u); q.poly('far', [[x0, -3, z0], [x1, -3, z0], [x1, TOP, z0], [x0, TOP, z0]], [0, 0, -1], 0xb07a5c, u); q.box('far', x0, x1 + 2.9, 4.0, 4.3, z1, z1 + 2.9, 0x5f8a74, '+x-x+z+y-y'); q.box('far', x1, x1 + 2.9, 4.0, 4.3, z0, z1, 0x5f8a74, '+x-z+y-y');
    const farMaps = [draw(false), draw(true)]; for (const t of farMaps) t.userData.maxCap = 512; // (only seen from down the street)
    mats.far = std({ map: farMaps[0], emissiveMap: farMaps[1], emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.9 }); const o = new THREE.Mesh(q.geometry('far'), mats.far); o.name = 'YoungJackson-far'; o.castShadow = true; far.add(o); far.visible = false; o.userData.nodump = true;
    mats.far.map.userData.maxCap = mats.far.emissiveMap.userData.maxCap = 512; // seen from a block away (js/texture-budget.js)
  }
  const pls = [[x1 - 8, z1 + 1.6, 3.4], [x1 - 18.5, z1 + 1.6, 3.6], [x1 + 1.3, z1 + 1.3, 3.4], [x1 + 1.5, z1 - 9.5, 3.7], [x1 - 6, z1 - 5, ROOF + 2.6]].map(([x, z, y]) => { const l = new THREE.PointLight(0xffd49a, 0, 15, 1.4); l.position.set(x, y, z); near.add(l); return l; }); // under the verandah and over the roof deck

  // ---- the drinkers: on the footpath, in the bar, up on the roof --------------------------------------------------------------------------------------
  const inBar = (x, z) => x < x1 && z < z1 && x > x0 && z > z0, floorOf = (up) => (x, z) => (up ? Y + D : inBar(x, z) ? Y + barFloor(x, z) : path(x, z));
  const by = (t, a, d = 0.62, pose = 'talk') => ({ x: t[0] + Math.cos(a) * d, z: t[1] + Math.sin(a) * d, face: t, pose });
  const street = createPlacedPeople(root, [by(tables[0], 0.15), by(tables[0], 2.9), by(tables[1], 1.2, 0.66, null), by(tables[2], 0.3), by(tables[2], 1.6), by(tables[2], 2.8, 0.62, null), by(tables[3], 2.6, 0.62, 'phone')], floorOf(false), { range: 55, seed: 7, name: 'YoungJacksonStreet' });
  const roof = createPlacedPeople(root, [by(roofT[0], 0.7), by(roofT[0], 3.4), by(roofT[1], 2.4, 0.66), by(roofT[1], 5.4, 0.66), by(roofT[2], 1.2, 0.66), by(roofT[3], 0.4, 0.66), { x: DX0 + 2.4, z: DZ0 + 2.2, heading: Math.PI, pose: null }], floorOf(true), { range: 85, seed: 9, name: 'YoungJacksonRoof' });
  for (const p of [street, roof]) p.group.position.y = -Y; // (their heights are the world's)

  // ---------- update ----------
  let toastEl = null, toastTimer = 0, armed = true;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  function toast() {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;top:110px;left:50%;transform:translateX(-50%);z-index:36;padding:8px 18px;border-radius:999px;background:rgba(8,10,16,.8);color:#f4e7c0;font:600 14px Georgia,serif;pointer-events:none;opacity:0;transition:opacity .4s';
      document.body.append(toastEl);
    }
    toastEl.textContent = "Young & Jackson. Say g'day to Chloé upstairs.";
    toastEl.style.opacity = '1'; toastTimer = 5;
  }
  let lastNight = -1;
  function update(dt, { night = 0, onFoot = false, pos = null, cam = null } = {}) {
    if (Math.abs(night - lastNight) > 0.01) {
      lastNight = night;
      const k = Math.min(1, night * 1.6), mix = (a, b) => a + (b - a) * k;
      mats.sign.emissiveIntensity = mix(0.06, 0.95); mats.far.emissiveIntensity = mix(0.03, 1);
      mats.inside.color.setScalar(mix(0.72, 1.12)); mats.bar.color.setScalar(mix(0.85, 1.12)); mats.lamp.color.setScalar(mix(0.85, 2.2));
      for (const l of pls) l.intensity = l.userData.in ? 20 : k * 24;
    }
    if (cam) {
      const isNear = Math.hypot(cam.x - cx, cam.z - cz) < FAR;
      near.visible = isNear; far.visible = !isNear;
      street.update(dt, cam); roof.update(dt, cam);
    }
    if (toastTimer > 0 && (toastTimer -= dt) <= 0 && toastEl) toastEl.style.opacity = '0';
    if (!pos) return;
    const d = Math.hypot(pos.x - cx, pos.z - cz) - 8; // roughly from the facade
    if (onFoot && d < 25 && armed) { armed = false; toast(); } else if (d > 60) armed = true;
  }
  // Walls: from the ground floor's ceiling up a plain block; below it the same outline with the front bar and the corner doors
  // cut into it like a keyhole (js/pub-layout.js), so the only way in is the corner. Cars are too wide for the doors.
  const ring = [[x0, z0], [x1, z0], [x1, z1 - CUT], [x1 - CUT, z1], [x0, z1]], plan = { x0, x1, z0, z1, Y, CUT, DEEP, S, C, E, SB, EB, path, outline }, layout = pubLayout(plan);
  const wall = (pts, minY, maxY) => ({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY, groundY: lo - 3, maxY, landmark: 'youngjackson', polygon: { outer: pts.map(([x, z]) => ({ x, z })), holes: [] } });
  const colliders = [wall(ring, Y + 4.45, Y + ROOF), wall(layout.walls, lo - 3, Y + 4.45), ...layout.furniture.map((f) => ({ ...f, groundY: lo - 3, landmark: 'youngjackson' }))];
  for (const [x, z, r, h] of [...posts.map(([x, , z]) => [x, z, 0.12, 4]), ...tables.map(([x, z]) => [x, z, 0.3, 1.08])]) colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, minY: lo - 3, groundY: lo - 3, maxY: path(x, z) + h, landmark: 'youngjackson' });
  console.info('[young-jackson] placed at', cx.toFixed(1), cz.toFixed(1));
  const barMesh = near.children.find((o) => o.name === 'YoungJackson-bar');
  return { colliders, update, group: root, plan, layout, /** two of the street's lamps stand in the front bar while the player is in it (no extra lights) */ indoor(v) { [[-33, 3.6, 215.2], [-22.6, 3.8, 212.6]].forEach(([x, y, z], i) => { const l = pls[i]; l.userData.out ||= l.position.clone(); l.userData.in = v; if (v) l.position.set(x, y, z); else l.position.copy(l.userData.out); }); lastNight = -1; }, /** the cheap room, off while the detailed one is up */ showBar(v) { barMesh.visible = v; } };
}

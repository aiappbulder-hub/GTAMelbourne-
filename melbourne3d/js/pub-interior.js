// The inside of Young & Jackson's front bar as you see it on foot: a long timber bar with taps, a back bar of bottles in front of an
// etched mirror, booths under the windows, a snug with a fire, pressed-metal ceiling, pendant lamps, pictures and the footy on.
// (Plan: js/pub-layout.js. The way it plays: js/pub.js, which builds this when you are near and throws it away when you are not.)
//
// Cost: one mesh with one picture sheet (2048 x 1024, drawn here), lit once per vertex from the lamps, so no light in the scene; the
// telly is a second mesh. The makings (`Kit`) are plain: faces cut into tiles, boxes, turned shapes and rods.
import { settings } from './settings.js';
import * as THREE from 'three/webgpu';
import { POTATO } from './quality.js';
import { F as FLOOR, WING, H, DOOR, RUN } from './pub-layout.js';

const rand = (n) => { let s = n; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const lin = new Map(), C = (hex) => { let c = lin.get(hex); if (!c) { const k = new THREE.Color(hex); lin.set(hex, c = [k.r, k.g, k.b]); } return c; };

// ---- the sheet ------------------------------------------------------------------------------------------------------------------
const W = 2048, HT = 1024;
const SHEET = {
  boards: [0, 0, 512, 512], carpet: [512, 0, 512, 512], tin: [1024, 0, 512, 512], panel: [1536, 0, 512, 512],
  portrait: [0, 512, 384, 512], races: [384, 512, 256, 192], tram: [640, 512, 256, 192], team: [384, 704, 256, 160], river: [640, 704, 256, 160], specials: [384, 864, 256, 160], mirrorSign: [640, 864, 512, 160],
  paper: [896, 512, 256, 256], wood: [1152, 512, 256, 256], brick: [1408, 512, 256, 256], fire: [1664, 512, 192, 192], labels: [1856, 512, 192, 192],
  sign: [1152, 864, 640, 160], leather: [1152, 768, 96, 96], white: [1280, 780, 60, 60], dart: [1792, 768, 256, 256]
};
function drawSheet() {
  const cv = document.createElement('canvas'), k = POTATO ? 0.5 : 1; cv.width = W * k; cv.height = HT * k;
  const g = cv.getContext('2d'); g.scale(k, k);
  const r = rand(77), SER = '"Playfair Display", Georgia, "Times New Roman", serif', GILT = '#e9c56a';
  const inside = (key, fn) => { const [x, y, w, h] = SHEET[key]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore(); };
  const text = (t, x, y, font, fill, align = 'center') => { g.font = font; g.fillStyle = fill; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, x, y); };
  const grain = (w, h, n, a, dark = '40,20,8') => { for (let i = 0; i < n; i++) { const y = r() * h, x = r() * w; g.strokeStyle = `rgba(${r() < 0.7 ? dark : '255,220,170'},${r() * a})`; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 40, y + r() * 5 - 2, x + 90, y + r() * 5 - 2, x + 60 + r() * 180, y); g.stroke(); } };
  inside('boards', (w, h) => { for (let j = 0; j < 8; j++) { const v = r(); g.fillStyle = `rgb(${150 + v * 40},${98 + v * 30},${58 + v * 22})`; g.fillRect(0, j * 64, w, 64); } grain(w, h, 420, 0.3); for (let j = 0; j < 8; j++) { g.fillStyle = 'rgba(25,12,5,.75)'; g.fillRect(0, j * 64, w, 2.5); g.fillRect(((j * 197) % 400) + 40, j * 64, 2.5, 64); g.fillStyle = 'rgba(255,225,180,.18)'; g.fillRect(0, j * 64 + 3, w, 2); } });
  inside('carpet', (w, h) => { // a pub carpet: medallions and leaves on burgundy
    g.fillStyle = '#5a1520'; g.fillRect(0, 0, w, h);
    const flower = (x, y, s) => { g.save(); g.translate(x, y); g.scale(s, s); for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.fillStyle = i % 2 ? '#c08a3a' : '#2c4a3a'; g.beginPath(); g.ellipse(0, -44, 13, 30, 0, 0, 7); g.fill(); g.fillStyle = i % 2 ? '#e5bd6c' : '#4c7a5c'; g.beginPath(); g.ellipse(0, -46, 5, 18, 0, 0, 7); g.fill(); } g.fillStyle = '#e8cf94'; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill(); g.fillStyle = '#7a1f2b'; g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill(); g.restore(); };
    g.strokeStyle = '#a8763a'; g.lineWidth = 6; for (const [x, y] of [[256, 256], [0, 0], [512, 0], [0, 512], [512, 512]]) { g.beginPath(); g.arc(x, y, 116, 0, 7); g.stroke(); flower(x, y, 1.25); }
    for (const [x, y] of [[256, 0], [0, 256], [512, 256], [256, 512]]) flower(x, y, 0.55);
    for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,.10)' : 'rgba(255,220,180,.07)'; g.fillRect(r() * w, r() * h, 3, 2); }
  });
  inside('tin', (w, h) => { // one pressed-metal ceiling panel, lit from its upper left
    g.fillStyle = '#efe4c8'; g.fillRect(0, 0, w, h);
    const ring = (x, y, R, lw) => { g.lineWidth = lw; g.strokeStyle = 'rgba(90,70,40,.5)'; g.beginPath(); g.arc(x + 3, y + 3, R, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,250,.95)'; g.beginPath(); g.arc(x - 2, y - 2, R, 0, 7); g.stroke(); };
    const petal = (x, y, a, d, s) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(90,70,40,.42)'; g.beginPath(); g.ellipse(3, -d + 3, 15 * s, 40 * s, 0, 0, 7); g.fill(); g.fillStyle = '#f9f1da'; g.beginPath(); g.ellipse(0, -d, 13 * s, 38 * s, 0, 0, 7); g.fill(); g.restore(); };
    for (const [x, y, s] of [[256, 256, 1.5], [0, 0, 0.9], [512, 0, 0.9], [0, 512, 0.9], [512, 512, 0.9]]) { ring(x, y, 112 * s, 9); ring(x, y, 24 * s, 8); for (let i = 0; i < 8; i++) petal(x, y, (i * Math.PI) / 4, 66 * s, s); }
    g.lineWidth = 9; g.strokeStyle = 'rgba(90,70,40,.5)'; g.strokeRect(12, 12, w - 20, h - 20); g.strokeStyle = 'rgba(255,255,248,.95)'; g.lineWidth = 6; g.strokeRect(7, 7, w - 16, h - 16);
  });
  inside('panel', (w, h) => { // a metre of raised timber panelling
    g.fillStyle = '#7b4a28'; g.fillRect(0, 0, w, h); g.save(); g.translate(w, 0); g.rotate(Math.PI / 2); grain(h, w, 380, 0.3); g.restore();
    for (const x of [0, 256]) { const a = x + 34, b = 60, pw = 188, ph = h - 130; g.fillStyle = 'rgba(20,8,2,.6)'; g.fillRect(a, b, pw, ph); g.fillStyle = 'rgba(255,205,140,.35)'; g.fillRect(a + 8, b + 8, pw - 8, ph - 8); g.fillStyle = '#8a5530'; g.fillRect(a + 10, b + 10, pw - 20, ph - 20); g.fillStyle = 'rgba(30,12,4,.45)'; g.fillRect(a + 26, b + 26, pw - 52, ph - 52); g.fillStyle = '#96603a'; g.fillRect(a + 30, b + 30, pw - 58, ph - 58); }
    g.fillStyle = 'rgba(20,8,2,.7)'; g.fillRect(0, h - 40, w, 5); g.fillStyle = 'rgba(255,210,150,.4)'; g.fillRect(0, 22, w, 5); g.fillStyle = 'rgba(20,8,2,.55)'; g.fillRect(0, 28, w, 5);
  });
  inside('paper', (w, h) => { g.fillStyle = '#2f5044'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(150,185,140,.38)'; for (const [x, y] of [[64, 64], [192, 192], [64, 320], [192, -64], [-64, 192], [320, 64]]) { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x, y - 56); g.bezierCurveTo(x + s * 62, y - 30, x + s * 14, y + 14, x + s * 38, y + 46); g.bezierCurveTo(x + s * 8, y + 34, x, y + 20, x, y + 56); g.fill(); } g.beginPath(); g.arc(x, y - 66, 9, 0, 7); g.fill(); } });
  inside('wood', (w, h) => { g.fillStyle = '#c79a6a'; g.fillRect(0, 0, w, h); grain(w, h, 260, 0.32, '70,35,12'); });
  inside('leather', (w, h) => { g.fillStyle = '#e9e2dc'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h); const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, 'rgba(0,0,0,.35)'); q.addColorStop(0.35, 'rgba(255,255,255,.35)'); q.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
  inside('brick', (w, h) => { g.fillStyle = '#a99a88'; g.fillRect(0, 0, w, h); for (let j = 0; j < 12; j++) for (let i = -1; i < 5; i++) { const v = r(); g.fillStyle = `rgb(${125 + v * 50},${62 + v * 28},${44 + v * 18})`; g.fillRect(i * 64 + (j % 2 ? 32 : 0) + 2, (j * h) / 12 + 2, 60, h / 12 - 4); } });
  inside('fire', (w, h) => { g.fillStyle = '#140a06'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { const x = 20 + r() * (w - 40), t = r(), y = h - 20; g.fillStyle = `rgba(255,${90 + t * 150},${20 + t * 60},.28)`; const l = (0.3 + r() * 0.7) * (h - 50) * (1 - Math.abs(x - w / 2) / w); g.beginPath(); g.moveTo(x - 14, y); g.quadraticCurveTo(x - 12, y - l * 0.5, x + r() * 12 - 6, y - l); g.quadraticCurveTo(x + 14, y - l * 0.4, x + 14, y); g.fill(); } g.fillStyle = '#ff8a2a'; g.fillRect(16, h - 26, w - 32, 8); g.fillStyle = '#2a140a'; for (const x of [18, 70, 120]) { g.beginPath(); g.ellipse(x + 26, h - 16, 32, 10, 0.1, 0, 7); g.fill(); } });
  inside('labels', (w, h) => { ['#efe3c4', '#1c2b4a', '#7a1d1f', '#e2b23f', '#24472f', '#d8d8d8', '#111111', '#b85c2a', '#efe3c4'].forEach((c, i) => { const x = (i % 3) * 64, y = Math.floor(i / 3) * 64; g.fillStyle = c; g.fillRect(x, y, 64, 64); g.fillStyle = i % 2 ? '#e9c56a' : '#7a1d1f'; g.fillRect(x, y + 8, 64, 3); g.fillRect(x, y + 52, 64, 3); text(['OLD', 'GIN', 'RYE', 'RUM', 'No 7', 'DRY', 'XO', 'ALE', 'PORT'][i], x + 32, y + 32, `700 22px ${SER}`, i % 2 ? '#e9c56a' : '#5a1414'); }); });
  // the portrait: an original, in the manner of an old studio picture: a young woman in a blue gown and a wide hat by a window
  inside('portrait', (w, h) => {
    let q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#5a4022'); q.addColorStop(0.55, '#2c2013'); q.addColorStop(1, '#17100a'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    q = g.createRadialGradient(110, 150, 10, 110, 150, 250); q.addColorStop(0, 'rgba(236,190,110,.55)'); q.addColorStop(1, 'rgba(236,190,110,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(120,40,30,.75)'; g.beginPath(); g.moveTo(w, 0); g.lineTo(300, 0); g.quadraticCurveTo(330, 220, 290, 512); g.lineTo(w, 512); g.fill(); g.strokeStyle = 'rgba(40,8,6,.5)'; g.lineWidth = 7; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(318 + i * 20, 0); g.quadraticCurveTo(346 + i * 18, 230, 312 + i * 20, 512); g.stroke(); } // the curtain
    const blob = (c, fn) => { g.fillStyle = c; g.beginPath(); fn(); g.fill(); };
    q = g.createLinearGradient(80, 300, 310, 512); q.addColorStop(0, '#5f8fb5'); q.addColorStop(0.5, '#2f567d'); q.addColorStop(1, '#152a44');
    blob(q, () => { g.moveTo(58, 512); g.bezierCurveTo(60, 400, 90, 330, 160, 312); g.lineTo(224, 312); g.bezierCurveTo(300, 330, 326, 410, 332, 512); }); // the gown
    g.strokeStyle = 'rgba(190,220,240,.35)'; g.lineWidth = 5; for (const [a, b, c2] of [[120, 360, 100], [160, 380, 150], [236, 372, 254], [270, 390, 296]]) { g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + c2) / 2 + 12, 440, c2, 512); g.stroke(); }
    blob('#4a2a16', () => g.ellipse(192, 214, 70, 86, 0, 0, 7)); // the hair
    blob('#c98f68', () => { g.moveTo(168, 250); g.lineTo(218, 250); g.lineTo(226, 322); g.lineTo(160, 322); });
    blob('#f1e8d6', () => { g.moveTo(132, 330); g.quadraticCurveTo(192, 290, 252, 330); g.quadraticCurveTo(232, 372, 192, 380); g.quadraticCurveTo(152, 372, 132, 330); }); g.strokeStyle = 'rgba(120,100,80,.45)'; g.lineWidth = 3; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(144 + i * 16, 324); g.lineTo(168 + i * 8, 372); g.stroke(); } // the lace collar
    q = g.createLinearGradient(146, 0, 240, 0); q.addColorStop(0, '#f3cfa8'); q.addColorStop(0.6, '#e0ab82'); q.addColorStop(1, '#a96f4e'); blob(q, () => g.ellipse(190, 212, 47, 62, 0, 0, 7)); // the face, lit from the left
    blob('#4a2a16', () => { g.moveTo(138, 214); g.bezierCurveTo(140, 150, 180, 146, 200, 152); g.bezierCurveTo(178, 168, 156, 182, 138, 214); }); blob('#4a2a16', () => { g.moveTo(244, 220); g.bezierCurveTo(246, 160, 214, 148, 196, 152); g.bezierCurveTo(218, 168, 234, 186, 244, 220); });
    for (const x of [171, 210]) { blob('#fbf4ea', () => g.ellipse(x, 210, 9, 5, 0, 0, 7)); blob('#3a2b20', () => g.arc(x + 1, 210, 4.6, 0, 7)); g.strokeStyle = '#4a2a16'; g.lineWidth = 3; g.beginPath(); g.arc(x, 214, 12, 3.7, 5.7); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(x, 213, 21, 4.0, 5.5); g.stroke(); }
    g.strokeStyle = 'rgba(150,90,60,.8)'; g.lineWidth = 3; g.beginPath(); g.moveTo(193, 212); g.quadraticCurveTo(200, 232, 188, 236); g.stroke(); blob('#a8433c', () => { g.moveTo(174, 251); g.quadraticCurveTo(184, 245, 190, 248); g.quadraticCurveTo(198, 245, 207, 250); g.quadraticCurveTo(191, 262, 174, 251); }); g.fillStyle = 'rgba(214,110,90,.28)'; g.beginPath(); g.arc(160, 234, 13, 0, 7); g.arc(220, 234, 12, 0, 7); g.fill();
    blob('#22160e', () => g.ellipse(196, 148, 116, 24, -0.12, 0, 7)); blob('#2d1e13', () => { g.moveTo(138, 146); g.bezierCurveTo(140, 74, 246, 66, 254, 136); }); g.strokeStyle = '#7a1f2b'; g.lineWidth = 12; g.beginPath(); g.moveTo(140, 140); g.quadraticCurveTo(196, 122, 254, 128); g.stroke(); blob('#efe3cf', () => { g.moveTo(246, 128); g.bezierCurveTo(300, 40, 350, 60, 330, 120); g.bezierCurveTo(300, 110, 270, 120, 246, 128); }); // the hat and its plume
    blob('#e0ab82', () => g.ellipse(196, 452, 42, 17, -0.15, 0, 7)); blob('#f0e4c8', () => { g.moveTo(186, 446); g.lineTo(240, 396); g.lineTo(262, 408); g.lineTo(214, 456); }); // hands with a letter
    for (let i = 0; i < 240; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? '255,230,180' : '20,10,4'},${r() * 0.09})`; g.lineWidth = 3; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 26 - 13, y + r() * 26 - 13); g.stroke(); }
    q = g.createRadialGradient(w / 2, h / 2, 170, w / 2, h / 2, 330); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,.6)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
  });
  inside('races', (w, h) => { g.fillStyle = '#b9cbd0'; g.fillRect(0, 0, w, h); g.fillStyle = '#5c7f4a'; g.fillRect(0, 104, w, h); g.fillStyle = '#e9e4d6'; g.fillRect(0, 100, w, 4); for (const [x, y, c, j] of [[60, 124, '#4a2c1a', '#b02a2a'], [128, 118, '#241812', '#e6c33c'], [190, 128, '#6a3c20', '#2a57a8']]) { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, 28, 11, -0.05, 0, 7); g.fill(); g.beginPath(); g.moveTo(x + 20, y - 6); g.lineTo(x + 40, y - 24); g.lineTo(x + 46, y - 14); g.lineTo(x + 28, y + 6); g.fill(); g.strokeStyle = c; g.lineWidth = 4; for (const [a, b] of [[-20, -38], [-14, -4], [16, 38], [20, 24]]) { g.beginPath(); g.moveTo(x + a, y + 6); g.lineTo(x + b, y + 30); g.stroke(); } g.fillStyle = j; g.beginPath(); g.ellipse(x + 4, y - 17, 12, 8, -0.5, 0, 7); g.fill(); g.beginPath(); g.arc(x + 17, y - 26, 5, 0, 7); g.fill(); } text('SPRING CARNIVAL', w / 2, 24, `700 22px ${SER}`, '#38291a'); });
  inside('tram', (w, h) => { g.fillStyle = '#d6c39c'; g.fillRect(0, 0, w, h); g.fillStyle = '#a98f66'; for (const [x, a, b] of [[0, 50, 60], [60, 34, 50], [180, 40, 76]]) g.fillRect(x, a, b, 110); g.fillStyle = '#7d6a4a'; g.fillRect(0, 150, w, 42); g.fillStyle = '#5a452c'; g.fillRect(70, 84, 130, 64); g.fillStyle = '#e4d3ac'; for (let i = 0; i < 6; i++) g.fillRect(78 + i * 20, 92, 14, 24); g.fillRect(64, 78, 142, 7); g.fillStyle = '#2a1e12'; for (const x of [96, 172]) { g.beginPath(); g.arc(x, 150, 10, 0, 7); g.fill(); } g.fillRect(134, 40, 2, 38); g.fillRect(0, 40, w, 1.5); text('Swanston St, 1908', w / 2, 178, `italic 600 17px ${SER}`, '#3a2a18'); });
  inside('team', (w, h) => { g.fillStyle = '#cdbb96'; g.fillRect(0, 0, w, h); g.fillStyle = '#8d9a6a'; g.fillRect(0, 100, w, h); for (let j = 0; j < 2; j++) for (let i = 0; i < 9 - j; i++) { const x = 28 + i * 25 + j * 12, y = 66 + j * 34; g.fillStyle = i % 2 ? '#3b2a1c' : '#4a3424'; g.fillRect(x - 9, y + 8, 18, 34); g.fillStyle = '#efe4c9'; g.fillRect(x - 3, y + 8, 6, 30); g.fillStyle = '#b08a66'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); } text('PREMIERS 1926', w / 2, 22, `700 20px ${SER}`, '#3a2a18'); });
  inside('river', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#f3c98a'); q.addColorStop(0.55, '#d98d5a'); q.addColorStop(0.56, '#5d6f7a'); q.addColorStop(1, '#2f4150'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = '#4a4136'; for (const [x, a, b] of [[10, 34, 40], [60, 20, 56], [96, 30, 46], [150, 50, 30], [210, 26, 48]]) g.fillRect(x, 90 - b, a, b); g.fillStyle = 'rgba(255,220,150,.6)'; for (let i = 0; i < 16; i++) g.fillRect(110 + r() * 50, 94 + i * 4, 10 + r() * 30, 2); g.fillStyle = '#20170f'; g.beginPath(); g.moveTo(50, 126); g.lineTo(120, 126); g.lineTo(108, 136); g.lineTo(60, 136); g.fill(); g.fillRect(84, 92, 2, 34); });
  inside('specials', (w, h) => { g.fillStyle = '#1b1e1c'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a5c30'; g.lineWidth = 9; g.strokeRect(4, 4, w - 8, h - 8); text('Counter meals', w / 2, 28, `italic 700 26px ${SER}`, '#fff'); ['Parma  24', 'Snags & mash  19', 'Pot of Bunyip  7'].forEach((t, i) => text(t, w / 2, 64 + i * 32, '600 22px "Comic Sans MS", "Segoe Print", cursive', ['#ffe08a', '#fff', '#a8e6b0'][i])); });
  inside('mirrorSign', (w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#9fae9f'); q.addColorStop(0.45, '#e8d9b0'); q.addColorStop(1, '#8c9a8c'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(60, 0); g.lineTo(150, 0); g.lineTo(60, h); g.lineTo(0, h); g.fill(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 4; g.strokeRect(12, 12, w - 24, h - 24); text('BUNYIP BITTER', w / 2, 66, `700 50px ${SER}`, '#fffdf2'); text('ALWAYS COLD, NEVER SEEN', w / 2, 118, `600 24px ${SER}`, '#fffdf2'); });
  inside('sign', (w, h) => { g.fillStyle = '#14251d'; g.fillRect(0, 0, w, h); g.strokeStyle = GILT; g.lineWidth = 6; g.strokeRect(9, 9, w - 18, h - 18); text('YOUNG & JACKSON', w / 2, 66, `700 58px ${SER}`, GILT); text('FRONT BAR  ·  SINCE 1861', w / 2, 120, `600 28px ${SER}`, '#f3e3b4'); });
  inside('dart', (w, h) => { g.fillStyle = '#17120d'; g.fillRect(0, 0, w, h); for (const [R, c] of [[118, 0], [112, 1], [96, 2], [66, 1], [56, 2]]) for (let i = 0; i < 20; i++) { g.fillStyle = [['#0c0c0c', '#0c0c0c'], ['#a5261f', '#1d6a3a'], ['#141414', '#e6d9b8']][c][i % 2]; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, R, (i * Math.PI) / 10, ((i + 1) * Math.PI) / 10); g.fill(); } g.fillStyle = '#1d6a3a'; g.beginPath(); g.arc(128, 128, 12, 0, 7); g.fill(); g.fillStyle = '#a5261f'; g.beginPath(); g.arc(128, 128, 6, 0, 7); g.fill(); });
  g.fillStyle = '#fff'; g.fillRect(...SHEET.white.map((v, i) => v + [-8, -8, 16, 16][i]));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = POTATO ? 1 : 4; t.name = 'pub-sheet'; t.userData.minCap = 1024; // (Low: 1024 wide, a quarter of the memory)
  return t;
}

// ---- the makings -------------------------------------------------------------------------------------------------------------------
export class Kit {
  constructor(lamps, ambient, sheet = SHEET, base = () => 0) { this.lamps = lamps; this.amb = ambient; this.sheet = sheet; this.base = base; this.pos = []; this.uv = []; this.col = []; this.idx = []; }
  light(x, y, z, n) {
    let r = this.amb[0], g = this.amb[1], b = this.amb[2];
    for (const L of this.lamps) { const dx = L[0] - x, dy = L[1] - y, dz = L[2] - z, d = Math.hypot(dx, dy, dz); if (d > L[3]) continue; const q = (1 - d / L[3]) ** 2 * (0.25 + 0.75 * Math.max(0, (dx * n[0] + dy * n[1] + dz * n[2]) / (d || 1))) * L[4]; r += q; g += q * (L[5] ?? 0.86); b += q * (L[6] ?? 0.66); }
    const up = Math.min(1, Math.max(0, y - this.base(x, z)) / 0.8), k = n[1] > 0.5 ? 1 : 0.72 + 0.28 * up; // (darker towards the skirting)
    return [r * k, g * k, b * k];
  }
  // a flat convex polygon with corners in order, facing n; uvs in the region's own 0..1
  poly(P, n, tone, region = 'white', uvs = null, emit = 0) {
    const [x, y, w, h] = this.sheet[region], b = this.pos.length / 3, c = Array.isArray(tone) ? tone : C(tone), e = 1.5;
    P.forEach((p, i) => { this.pos.push(p[0], p[1], p[2]); const u = uvs ? uvs[i] : [0.5, 0.5]; this.uv.push((x + e + u[0] * (w - 2 * e)) / W, 1 - (y + e + (1 - u[1]) * (h - 2 * e)) / HT); const l = emit ? [emit, emit, emit] : this.light(p[0], p[1], p[2], n); this.col.push(c[0] * l[0], c[1] * l[1], c[2] * l[2]); });
    const a = P[0], q = P[1], r = P[2], u = [q[0] - a[0], q[1] - a[1], q[2] - a[2]], v = [r[0] - a[0], r[1] - a[1], r[2] - a[2]];
    const s = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    for (let i = 1; i + 1 < P.length; i++) this.idx.push(b, b + (s > 0 ? i : i + 1), b + (s > 0 ? i + 1 : i));
  }
  // a rectangle from o along u and v, cut into tiles of tu x tv metres, each showing the whole region
  face(o, u, v, n, tone, region = 'white', tu = 1, tv = 1, emit = 0) {
    const U = Math.hypot(...u), V = Math.hypot(...v), nu = Math.max(1, Math.ceil(U / tu - 0.02)), nv = Math.max(1, Math.ceil(V / tv - 0.02));
    const at = (a, b) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a0 = (i * tu) / U, a1 = Math.min(1, ((i + 1) * tu) / U), b0 = (j * tv) / V, b1 = Math.min(1, ((j + 1) * tv) / V), e = ((a1 - a0) * U) / tu, f = ((b1 - b0) * V) / tv; this.poly([at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)], n, tone, region, [[0, 0], [e, 0], [e, f], [0, f]], emit); }
  }
  box(x0, x1, y0, y1, z0, z1, tone, { region = 'white', faces = '+x-x+y+z-z', t = 1, tv = t, emit = 0 } = {}) {
    const X = x1 - x0, Y = y1 - y0, Z = z1 - z0, f = (k, ...a) => { if (faces.includes(k)) this.face(...a, tone, region, t, tv, emit); };
    f('+x', [x1, y0, z1], [0, 0, -Z], [0, Y, 0], [1, 0, 0]); f('-x', [x0, y0, z0], [0, 0, Z], [0, Y, 0], [-1, 0, 0]); f('+z', [x0, y0, z1], [X, 0, 0], [0, Y, 0], [0, 0, 1]); f('-z', [x1, y0, z0], [-X, 0, 0], [0, Y, 0], [0, 0, -1]);
    f('+y', [x0, y1, z1], [X, 0, 0], [0, 0, -Z], [0, 1, 0]); f('-y', [x0, y0, z0], [X, 0, 0], [0, 0, Z], [0, -1, 0]);
  }
  // turned: rings [[radius, y], ...] from the bottom up
  turn(x, z, rings, tone, seg = 8, emit = 0) {
    const c = Array.isArray(tone) ? tone : C(tone), [X, Y, w, h] = this.sheet.white, u = (X + w / 2) / W, v = 1 - (Y + h / 2) / HT;
    for (let j = 0; j + 1 < rings.length; j++) { const [r0, y0] = rings[j], [r1, y1] = rings[j + 1], l = Math.hypot(r0 - r1, y1 - y0) || 1, ny = (r0 - r1) / l, nh = (y1 - y0) / l, b = this.pos.length / 3;
      for (let i = 0; i <= seg; i++) { const a = (i / seg) * 6.28319, ca = Math.cos(a), sa = Math.sin(a); for (const [r, y] of [rings[j], rings[j + 1]]) { const px = x + ca * r, pz = z + sa * r, q = emit ? [emit, emit, emit] : this.light(px, y, pz, [ca * nh, ny, sa * nh]); this.pos.push(px, y, pz); this.uv.push(u, v); this.col.push(c[0] * q[0], c[1] * q[1], c[2] * q[2]); } }
      for (let i = 0; i < seg; i++) { const a = b + i * 2; this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  }
  rod(p, q, r, tone) { // a square rod from p to q
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1, f = d.map((v) => v / l), a = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]], m = Math.hypot(...u); for (let i = 0; i < 3; i++) u[i] /= m; const v = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    for (const [n, s] of [[u, v], [u.map((k) => -k), v], [v, u], [v.map((k) => -k), u]]) { const c = (e, w) => [0, 1, 2].map((i) => e[i] + n[i] * r + s[i] * r * w); this.poly([c(p, -1), c(q, -1), c(q, 1), c(p, 1)], n, tone); }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3, col = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) col[i * 4 + k] = Math.min(65535, (this.col[i * 3 + k] / 4) * 65535); col[i * 4 + 3] = 65535; } // (0..4, so the lamps can glow; the material multiplies it back)
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setIndex(this.idx);
    return g;
  }
}
// what is left of a flat polygon on the side where f >= 0
const cut = (P, f) => { const out = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], fa = f(a), fb = f(b); if (fa >= 0) out.push(a); if (fa >= 0 !== fb >= 0) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return out; };

const GLASS = [0x2f6b3a, 0xb8742a, 0x8a1f24, 0xd8c98a, 0x3b5a96, 0xcfd6cf, 0x54341c], BRASS = 0xd9a94a, WOOD = 0xc9a37a, DARKWOOD = 0x5a3c26, RED = 0x8e2a2a, GREEN = 0x2f5a46;

/** Builds a piece at a time (a generator: js/pub.js runs a few steps a frame). Returns { group, dispose, telly } */
export function* buildInterior(plan, L) {
  const { S, C: CC, E, SB, EB, outline } = plan, { XL, IX, ZF, ZB, WX, WN, STEP_Z, at, st, bar } = L;
  // the lamps: [x, y, z, reach, strength, green, blue]
  const hang = [], HY = FLOOR + 2.3;
  for (let x = bar.x0 + 0.9; x < bar.x1; x += 2.35) hang.push([x + 0.4, HY - 0.05, bar.edge - 0.15, 0]);
  for (const b of L.booths) hang.push(b.along === 'x' ? [b.x, HY - 0.2, b.z - 0.72, 1] : [b.x - 0.72, WING + 1.98, b.z, 1]);
  for (const [x, z] of L.high) hang.push([x, HY + 0.28, z, 1]);
  hang.push([-23.0, HY + 0.35, 215.0, 2], [-32.2, HY + 0.35, 215.2, 2], [L.low[0][0], WING + 2.45, L.low[0][1], 1]);
  const lamps = hang.map(([x, y, z, k]) => [x, y - 0.1, z, k === 2 ? 7 : 4.6, k === 2 ? 1.25 : 1.35]);
  for (let x = bar.x0 + 1; x < bar.x1; x += 2.6) lamps.push([x, FLOOR + 2.55, ZB + 0.8, 2.4, 1.2]); // under the back bar's top
  lamps.push([-25.4, 3.5, ZB + 0.9, 2.6, 1.3], [L.fire.x, WING + 0.5, L.fire.z + 0.9, 3.6, 1.5, 0.55, 0.2], [-20.4, 3.4, 217.0, 3, 0.8]);
  const K = new Kit(lamps, [0.3, 0.255, 0.2], SHEET, (x, z) => (z < STEP_Z ? WING : FLOOR));
  const Fr = FLOOR, CAR = 214.35;

  // ---- floors, the steps in and up ---------------------------------------------------------------------------------------------------
  const tile = (x0, x1, z0, z1, y, n, region, size, clips = null) => {
    for (let x = x0; x < x1 - 0.01; x += size) for (let z = z0; z < z1 - 0.01; z += size) {
      const a = Math.min(x + size, x1), b = Math.min(z + size, z1), P = [[x, z], [a, z], [a, b], [x, b]];
      for (const set of clips || [[]]) { let q = P; for (const f of set) q = cut(q, f); if (q.length > 2) K.poly(q.map((p) => [p[0], y, p[1]]), n, 0xffffff, region, q.map((p) => (region === 'boards' ? [(p[0] - x) / size, (p[1] - z) / size] : [(p[0] - x) / size, (p[1] - z) / size]))); }
    }
  };
  const s = (p) => st(...p)[0], t = (p) => st(...p)[1], END = RUN.s0 + 0.34 * RUN.n, HW = RUN.half;
  const well = [[(p) => s(p) - END], [(p) => END - s(p), (p) => s(p) - DOOR.deep, (p) => t(p) - HW], [(p) => END - s(p), (p) => s(p) - DOOR.deep, (p) => -HW - t(p)]];
  tile(XL, -24, ZB, CAR, Fr, [0, 1, 0], 'boards', 1.2); tile(-24, IX, ZB, ZF, Fr, [0, 1, 0], 'boards', 1.2, well); tile(XL, -24, CAR, ZF, Fr, [0, 1, 0], 'carpet', 1.3);
  tile(WX, IX, WN, STEP_Z, WING, [0, 1, 0], 'carpet', 1.3);
  K.box(XL, -24, Fr, Fr + 0.012, CAR - 0.025, CAR + 0.025, BRASS, { faces: '+y+z-z', t: 4 }); K.box(-24.025, -23.975, Fr, Fr + 0.012, CAR, ZF, BRASS, { faces: '+y+x-x', t: 4 });
  for (let i = 0; i < RUN.n; i++) { // the steps in from the corner
    const s0 = RUN.s0 + i * 0.34, s1 = s0 + 0.34, y1 = (Fr * (i + 1)) / RUN.n, y0 = y1 - Fr / RUN.n, h = s1 <= DOOR.deep + 0.1 ? DOOR.half + 0.05 : HW, P = (a, b, y) => { const [x, z] = at(a, b); return [x, y, z]; }, r = Math.SQRT1_2;
    K.poly([P(s0, -h, y1), P(s0, h, y1), P(s1, h, y1), P(s1, -h, y1)], [0, 1, 0], 0xd8c8b0, 'wood', [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]); K.poly([P(s0, -h, y0), P(s0, h, y0), P(s0, h, y1), P(s0, -h, y1)], [r, 0, r], 0x7a5a40, 'wood', [[0, 0], [1, 0], [1, 0.15], [0, 0.15]]);
    K.poly([P(s0 - 0.01, -h, y1 + 0.004), P(s0 - 0.01, h, y1 + 0.004), P(s0 + 0.045, h, y1 + 0.004), P(s0 + 0.045, -h, y1 + 0.004)], [0, 1, 0], BRASS);
    if (s1 > DOOR.deep) for (const e of [-1, 1]) { const a = Math.max(s0, DOOR.deep); K.poly([P(a, e * HW, y1), P(s1, e * HW, y1), P(s1, e * HW, Fr), P(a, e * HW, Fr)], [-e * r, 0, e * r], DARKWOOD); }
  }
  for (const e of [-1, 1]) { const o = HW + 0.05, pts = [0.92, 1.85].map((q) => at(q, e * o)); for (const [x, z] of pts) K.turn(x, z, [[0.05, Fr], [0.05, Fr + 0.04], [0.022, Fr + 0.07], [0.022, Fr + 0.92], [0.045, Fr + 0.95], [0.03, Fr + 1.02], [0.002, Fr + 1.04]], BRASS, 8); for (const y of [0.45, 0.9]) K.rod([pts[0][0], Fr + y, pts[0][1]], [pts[1][0], Fr + y, pts[1][1]], 0.017, BRASS); }
  for (let i = 0; i < 3; i++) { const z = ZB - i / 3, y = Fr + ((WING - Fr) * (i + 1)) / 3; K.box(WX, IX, y - (WING - Fr) / 3, y, z - 1 / 3, z, 0xd8c8b0, { region: 'wood', faces: '+y+z' }); K.box(WX, IX, y, y + 0.005, z - 0.045, z, BRASS, { faces: '+y', t: 5 }); }
  yield;

  // ---- ceiling, cornice, beams -----------------------------------------------------------------------------------------------------------
  tile(XL, IX, ZB, ZF, H, [0, -1, 0], 'tin', 1.05); tile(WX, IX, WN, ZB, H, [0, -1, 0], 'tin', 1.05);
  const wallRun = (a, b, n, y0 = Fr) => { // a plain wall from a to b: panelling, a rail, paper, a cornice
    const u = [b[0] - a[0], 0, b[1] - a[1]], o = (d) => [a[0] + n[0] * d, 0, a[1] + n[1] * d], N = [n[0], 0, n[1]], f = (y, h, d, tone, region, w, hh = h) => { const q = o(d); K.face([q[0], y, q[2]], u, [0, h, 0], N, tone, region, w, hh); };
    f(y0, 1.15, 0, 0xffffff, 'panel', 1.0); f(y0 + 1.15, H - y0 - 1.15, 0, 0xffffff, 'paper', 0.9, 0.9);
    f(y0 + 1.13, 0.09, 0.035, DARKWOOD, 'white', 1.5); f(H - 0.2, 0.2, 0.06, 0xf2e6c8, 'white', 1.5); f(H - 0.42, 0.045, 0.03, BRASS, 'white', 2); f(y0, 0.13, 0.03, 0x4a2814, 'white', 1.5);
    for (const [y, d] of [[y0 + 1.22, 0.035]]) { const p = o(0), q = o(d); K.poly([[p[0], y, p[2]], [p[0] + u[0], y, p[2] + u[2]], [q[0] + u[0], y, q[2] + u[2]], [q[0], y, q[2]]], [0, 1, 0], DARKWOOD); }
  };
  wallRun([XL, ZB], [bar.x0, ZB], [0, 1]); wallRun([bar.x1, ZB], [WX, ZB], [0, 1]); wallRun([XL, ZF], [XL, ZB], [1, 0]); wallRun([WX, STEP_Z], [WX, WN], [1, 0], WING); wallRun([WX, WN], [IX, WN], [0, 1], WING);
  K.box(WX - 0.01, WX, Fr, H, ZB - 1, ZB, DARKWOOD, { region: 'wood', faces: '+x' });
  for (const x of [WX + 0.12, IX - 0.12]) { K.box(x - 0.14, x + 0.14, Fr, H, ZB - 0.14, ZB + 0.14, WOOD, { region: 'wood', t: 0.6 }); for (const [a, b] of [[Fr, Fr + 0.22], [H - 0.5, H - 0.34], [H - 0.24, H]]) K.box(x - 0.2, x + 0.2, a, b, ZB - 0.2, ZB + 0.2, DARKWOOD, { t: 2 }); }
  K.box(WX, IX, H - 0.36, H, ZB - 0.12, ZB + 0.12, WOOD, { region: 'wood', faces: '+z-z-y', t: 1.2 });
  for (const x of [-38.2, -32.5, -26.9]) K.box(x - 0.11, x + 0.11, H - 0.24, H, ZB, ZF, WOOD, { region: 'wood', faces: '+x-x-y', t: 1.2 });
  yield;

  // ---- the street walls: piers, arches over the windows, sills, frames; the shut door; the corner ----------------------------------------
  const wallBox = (F, a, b, y0, y1, o0, o1, tone, opt) => { const p = F.P(a, 0, o0), q = F.P(b, 0, o1); K.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), y0, y1, Math.min(p[2], q[2]), Math.max(p[2], q[2]), tone, opt); };
  const street = (F, q, o, a, b, base, y0, y1, rise, w) => {
    const n = [-F.n[0], 0, -F.n[2]], c = q.c, P = (v, y) => F.P(v, y, o), rect = (l, r, lo, hi, region, tone, tu, tv) => { if (r - l > 0.01 && hi - lo > 0.01) { const p = P(l, lo), e = P(r, lo); K.face([p[0], lo, p[2]], [e[0] - p[0], 0, e[2] - p[2]], [0, hi - lo, 0], n, tone, region, tu, tv); } };
    const dado = base + 1.15;
    for (const [l, r] of [[a, c - w / 2], [c + w / 2, b]]) { rect(l, r, base, dado, 'panel', 0xffffff, 1, 1.15); rect(l, r, dado, H, 'paper', 0xffffff, 0.9, 0.9); }
    if (y0 > base) rect(c - w / 2, c + w / 2, base, y0, 'panel', 0xffffff, 1, 1.15);
    const top = outline(c, w, y0, y1, rise, 8).filter((p) => p[1] >= y1 - rise - 1e-6); for (let i = 0; i + 1 < top.length; i++) { const [p, r] = [top[i], top[i + 1]]; K.poly([P(...p), P(...r), P(r[0], H), P(p[0], H)], n, C(0x47685a), 'white'); const rl = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1; void rl; }
    const g = 0.045; for (let i = 0; i + 1 < top.length; i++) { const [p, r] = [top[i], top[i + 1]]; const f = (d) => { const z = F.P(d[0], d[1], o - g); return z; }; K.poly([f(p), f(r), f([r[0], r[1] + 0.12]), f([p[0], p[1] + 0.12])], n, DARKWOOD); }
  };
  const windows = (F, q, base) => {
    const w = q.gw, o = -plan.DEEP - 0.02, c = q.c; street(F, q, o, q.a, q.b, base, q.low, 4.0, 0.42, w);
    for (const e of [-1, 1]) wallBox(F, c + e * (w / 2 + 0.05) - 0.06, c + e * (w / 2 + 0.05) + 0.06, q.low, 3.58, o, o - 0.045, DARKWOOD, { t: 1.3 });
    wallBox(F, c - w / 2 - 0.14, c + w / 2 + 0.14, q.low - 0.06, q.low, -0.12, o - 0.12, WOOD, { region: 'wood', faces: '+x-x+y+z-z', t: 1.2 });
    for (const k of [-1, 1]) wallBox(F, c + (k * w) / 6 - 0.03, c + (k * w) / 6 + 0.03, q.low, 3.86, -0.3, -0.25, 0x1f3a2e, { t: 2 });
    wallBox(F, c - w / 2, c + w / 2, 3.03, 3.13, -0.31, -0.25, 0x1f3a2e, { t: 2 });
    for (const e of [-1, 1]) wallBox(F, c + e * w / 2 - 0.04, c + e * w / 2 + 0.04, q.low, 3.6, -0.31, -0.25, 0x1f3a2e, { t: 2 });
    { const y = q.low + 0.62; wallBox(F, c - w / 2, c + w / 2, y, y + 0.025, o + 0.05, o + 0.025, BRASS, { t: 3 }); } // a brass rail across
  };
  SB.forEach((q, i) => { if (i !== 3) windows(S, q, Fr); }); EB.forEach((q, i) => windows(E, q, i < 2 ? Fr : WING));
  { const q = SB[3], o = -plan.DEEP - 0.02, w = q.gw; street(S, q, o, q.a, q.b, Fr, Fr, 4.0, 0.5, w); wallBox(S, q.c - w / 2, q.c + w / 2, Fr, 3.95, o - 0.02, o + 0.02, DARKWOOD, { region: 'panel', t: w / 2, tv: 3.3 }); for (const e of [-1, 1]) { wallBox(S, q.c + e * 0.42 - 0.27, q.c + e * 0.42 + 0.27, 1.75, 2.6, o - 0.03, o, 0x8fa39a, {}); wallBox(S, q.c + e * 0.07 - 0.02, q.c + e * 0.07 + 0.02, 1.5, 1.85, o - 0.08, o, BRASS, {}); wallBox(S, q.c + e * (w / 2 + 0.05) - 0.07, q.c + e * (w / 2 + 0.05) + 0.07, Fr, 3.55, o, o - 0.05, DARKWOOD, { t: 1.3 }); } }
  { const q = { c: CC.L / 2 }; street(CC, q, -DOOR.deep, q.c - 1.635, q.c + 1.635, Fr, Fr, 4.0, 0.5, 1.7); }
  // the bits of street wall between the last windows and the corner
  { const a = XL, o = -plan.DEEP - 0.02, p = S.P(SB[0].a, 0, o); if (p[0] > a) K.face([a, Fr, p[2]], [p[0] - a, 0, 0], [0, H - Fr, 0], [0, 0, -1], 0x47685a, 'white', 1, 1); const e = E.P(EB[4].b, 0, o); if (e[2] > WN) K.face([e[0], WING, WN], [0, 0, e[2] - WN], [0, H - WING, 0], [-1, 0, 0], 0x47685a, 'white', 1, 1); }
  yield;

  // ---- the bar -----------------------------------------------------------------------------------------------------------------------------
  { const { x0, x1, back, front, edge } = bar, y = Fr, top = y + bar.top, r = rand(9);
    K.box(x0, x1, y, top - 0.06, front, edge, 0xffffff, { region: 'panel', t: 1, tv: 1.04 }); K.box(x0, x0 + 0.5, y, top - 0.06, back, front, 0xffffff, { region: 'panel', faces: '-x+x', t: 1 }); K.box(x1 - 0.5, x1, y, top - 0.06, back, front, 0xffffff, { region: 'panel', faces: '-x+x', t: 1 });
    K.box(x0 - 0.08, x1 + 0.08, top - 0.06, top, front - 0.06, edge + 0.12, 0xe0b080, { region: 'wood', faces: '+x-x+y-y+z-z', t: 1.4, tv: 0.8 }); K.box(x0 - 0.08, x0 + 0.56, top - 0.06, top, back, front, 0xd89a62, { region: 'wood', faces: '+x-x+y', t: 1.4 }); K.box(x1 - 0.56, x1 + 0.08, top - 0.06, top, back, front, 0xd89a62, { region: 'wood', faces: '+x-x+y', t: 1.4 });
    K.rod([x0, y + 0.17, edge + 0.14], [x1, y + 0.17, edge + 0.14], 0.022, BRASS); for (let x = x0 + 0.2; x < x1; x += 1.6) K.rod([x, y + 0.17, edge], [x, y + 0.17, edge + 0.14], 0.015, BRASS);
    // taps, mats, glasses, the till
    for (let i = 0, x = x0 + 1.55; x < x1 - 1; x += 2.75, i++) { K.box(x - 0.42, x + 0.42, top, top + 0.02, front + 0.02, front + 0.3, 0x9a9a94, { t: 1 }); for (const e of [-0.28, 0, 0.28]) K.turn(x + e, front + 0.16, [[0.055, top], [0.03, top + 0.06], [0.03, top + 0.3], [0.05, top + 0.33], [0.03, top + 0.37]], BRASS, 8); K.rod([x - 0.36, top + 0.33, front + 0.16], [x + 0.36, top + 0.33, front + 0.16], 0.035, BRASS);
      [0x8a1f24, 0x2f6b3a, 0x24477a].forEach((c, k) => { const u = x + (k - 1) * 0.28; K.rod([u, top + 0.33, front + 0.16], [u, top + 0.26, front + 0.05], 0.013, 0xc9c9c4); K.turn(u, front + 0.18, [[0.018, top + 0.36], [0.034, top + 0.44], [0.04, top + 0.58], [0.002, top + 0.62]], c, 7); }); }
    for (let x = x0 + 0.5; x < x1 - 0.3; x += 0.85) { const z = edge - 0.1 + r() * 0.06; K.box(x - 0.06, x + 0.06, top, top + 0.006, z - 0.06, z + 0.06, r() < 0.5 ? 0xefe6cf : RED, { faces: '+y+z' }); if (r() < 0.42) beer(x, top + 0.006, z, 0.25 + r() * 0.75); }
    K.box(x1 - 1.4, x1 - 0.95, top, top + 0.16, front + 0.03, front + 0.38, 0x26292e); K.box(x1 - 1.33, x1 - 1.02, top + 0.16, top + 0.42, front + 0.26, front + 0.29, 0x15171a); K.box(x1 - 1.31, x1 - 1.04, top + 0.19, top + 0.4, front + 0.25, front + 0.258, [0.2, 0.7, 0.55], { faces: '-z', emit: 1 });
    // the back bar: cupboards, a mirror between timber columns, three glass shelves of bottles, the sign over it all
    K.box(x0, x1, y, y + 0.95, ZB, back, 0xffffff, { region: 'panel', faces: '+z', t: 1, tv: 0.95 }); K.box(x0, x1, y + 0.95, y + 1.0, ZB, back + 0.05, 0xc98c58, { region: 'wood', faces: '+y+z', t: 1.4, tv: 0.5 });
    const yT = y + 2.72, nBay = 5, bw = (x1 - x0) / nBay;
    for (let i = 0; i < nBay; i++) { const a = x0 + i * bw, b = a + bw; K.face([a, y + 1.0, ZB + 0.02], [bw, 0, 0], [0, 1.72, 0], [0, 0, 1], 0x9a8a68, 'white', bw / 5, 0.6); if (i % 2 === 0) K.poly([[a + 0.35, y + 1.98, ZB + 0.03], [b - 0.35, y + 1.98, ZB + 0.03], [b - 0.35, y + 2.68, ZB + 0.03], [a + 0.35, y + 2.68, ZB + 0.03]], [0, 0, 1], 0xffffff, 'mirrorSign', [[0, 0], [1, 0], [1, 1], [0, 1]], 0.8); }
    for (let i = 0; i <= nBay; i++) { const x = Math.min(x1 - 0.09, Math.max(x0 + 0.09, x0 + i * bw)); K.box(x - 0.09, x + 0.09, y + 1.0, yT, ZB, ZB + 0.34, WOOD, { region: 'wood', faces: '+x-x+z', t: 0.6, tv: 0.9 }); K.box(x - 0.12, x + 0.12, yT - 0.14, yT, ZB, ZB + 0.38, BRASS, { t: 1 }); }
    K.box(x0 - 0.05, x1 + 0.05, yT, yT + 0.3, ZB, ZB + 0.45, WOOD, { region: 'wood', faces: '+x-x+z+y-y', t: 1.2 }); K.box(x0 - 0.12, x1 + 0.12, yT + 0.3, yT + 0.38, ZB, ZB + 0.54, DARKWOOD, { faces: '+x-x+z+y-y', t: 1.5 });
    K.face([x0, yT, ZB], [x1 - x0, 0, 0], [0, H - yT, 0], [0, 0, 1], 0xffffff, 'paper', 0.9, 0.9); K.box(x0, x1, H - 0.2, H, ZB, ZB + 0.06, 0xf2e6c8, { faces: '+z-y', t: 1.5 });
    { const m = (x0 + x1) / 2; K.poly([[m - 1.5, yT - 0.12, ZB + 0.47], [m + 1.5, yT - 0.12, ZB + 0.47], [m + 1.5, yT + 0.56, ZB + 0.47], [m - 1.5, yT + 0.56, ZB + 0.47]], [0, 0, 1], 0xffffff, 'sign', [[0, 0], [1, 0], [1, 1], [0, 1]], 1.0); K.box(m - 1.54, m + 1.54, yT - 0.16, yT + 0.6, ZB + 0.4, ZB + 0.465, BRASS, { t: 1.5 }); }
    yield;
    let k = 0; for (const [sy, dz] of [[1.0, 0.2], [1.42, 0.16], [1.84, 0.16]]) { if (sy > 1) { K.box(x0, x1, y + sy - 0.025, y + sy, ZB + 0.03, ZB + 0.28, 0xbfe0d0, { faces: '+y+z-y', t: 1.4 }); }
      for (let i = 0; i < nBay; i++) for (let x = x0 + i * bw + 0.2; x < x0 + (i + 1) * bw - 0.16; x += 0.142 + r() * 0.03, k++) { if (r() < 0.06) continue; const h = 0.19 + r() * 0.07, R = 0.034 + r() * 0.008, b = y + sy, c = C(GLASS[Math.floor(r() * GLASS.length)]).map((v) => v * 1.7 + 0.03), z = ZB + dz; K.turn(x, z, [[R, b], [R, b + h * 0.75], [0.013, b + h], [0.013, b + h + 0.075]], c, 6); if (!POTATO || k % 2) { const l = Math.floor(r() * 9), u = (l % 3) / 3, v = 1 - Math.floor(l / 3) / 3; K.poly([[x - R * 0.9, b + 0.03, z + R + 0.002], [x + R * 0.9, b + 0.03, z + R + 0.002], [x + R * 0.9, b + 0.115, z + R + 0.002], [x - R * 0.9, b + 0.115, z + R + 0.002]], [0, 0, 1], 0xffffff, 'labels', [[u + 0.01, v - 0.32], [u + 0.32, v - 0.32], [u + 0.32, v - 0.01], [u + 0.01, v - 0.01]]); } } }
    for (const [x, z] of L.stools) stool(x, z, Fr, 0.76, RED);
  }
  function beer(x, y, z, full) { K.turn(x, z, [[0.03, y], [0.03 + 0.008 * full, y + 0.13 * full]], [0.95, 0.52, 0.09], 7); K.turn(x, z, [[0.037, y + 0.13 * full], [0.038, y + 0.13 * full + 0.018], [0.002, y + 0.13 * full + 0.02]], [1.1, 1.05, 0.9], 7); }
  function stool(x, z, y, h, tone) { K.turn(x, z, [[0.19, y], [0.18, y + 0.03], [0.03, y + 0.06], [0.03, y + h - 0.07]], 0x8c8a84, 8); K.turn(x, z, [[0.14, y + 0.25], [0.15, y + 0.265], [0.14, y + 0.28]], BRASS, 8); K.turn(x, z, [[0.16, y + h - 0.08], [0.185, y + h - 0.04], [0.17, y + h], [0.002, y + h + 0.012]], tone, 10); }
  function table(x, z, y, h, R) { K.turn(x, z, [[R * 0.62, y], [R * 0.58, y + 0.03], [0.05, y + 0.08], [0.045, y + h - 0.05]], 0x2b2420, 10); K.turn(x, z, [[R - 0.02, y + h - 0.045], [R, y + h - 0.02], [R - 0.01, y + h], [0.002, y + h]], 0xb0713e, 14); }
  yield;

  // ---- booths, tables, the fire ---------------------------------------------------------------------------------------------------------------
  { const r = rand(41);
    L.booths.forEach((b, i) => {
      const X = b.along === 'x', y = b.y, B = (a0, a1, y0, y1, d0, d1, tone, opt) => (X ? K.box(b.x + a0, b.x + a1, y0, y1, b.z - d1, b.z - d0, tone, opt) : K.box(b.x - d1, b.x - d0, y0, y1, b.z + a0, b.z + a1, tone, opt)), tone = i % 2 ? GREEN : RED, D1 = 1.42;
      for (const e of [-1, 1]) { const lo = (p, q) => (e > 0 ? [p, q] : [-q, -p]);
        B(...lo(0.74, 1.24), y, y + 0.36, 0.02, D1 - 0.04, DARKWOOD, { t: 1.5 }); B(...lo(0.7, 1.24), y + 0.36, y + 0.48, 0.02, D1 - 0.02, tone, { region: 'leather', t: 0.24, tv: 0.5 });
        B(...lo(1.12, 1.26), y + 0.48, y + 1.12, 0.02, D1 - 0.02, tone, { region: 'leather', t: 0.24, tv: 0.64 }); B(...lo(1.1, 1.32), y + 1.12, y + 1.18, 0, D1 + 0.02, WOOD, { region: 'wood', t: 1.2 }); B(...lo(1.26, 1.32), y, y + 1.12, 0, D1, 0xffffff, { region: 'panel', t: 1.42, tv: 1.12 }); B(...lo(0.74, 1.32), y, y + 0.36, D1 - 0.04, D1, WOOD, { region: 'wood', t: 0.6 }); B(...lo(1.06, 1.32), y + 0.36, y + 1.18, D1 - 0.01, D1 + 0.03, WOOD, { region: 'wood', t: 0.6 });
      }
      const [cx, cz] = X ? [b.x, b.z - 0.72] : [b.x - 0.72, b.z]; K.turn(cx, cz, [[0.26, y], [0.24, y + 0.04], [0.05, y + 0.08], [0.05, y + 0.7]], 0x2b2420, 8); B(-0.42, 0.42, y + 0.7, y + 0.75, 0.05, 1.36, 0xd89a62, { region: 'wood', faces: '+x-x+y+z-z', t: 1.36, tv: 0.84 });
      for (let k = 0; k < 3; k++) { const a = (r() - 0.5) * 0.6, d = 0.3 + r() * 0.8, [px, pz] = X ? [b.x + a, b.z - d] : [b.x - d, b.z + a]; beer(px, y + 0.75, pz, 0.2 + r() * 0.8); }
      K.box(cx - 0.05, cx + 0.05, y + 0.75, y + 0.87, cz - 0.03, cz + 0.03, 0xe8dcc0); // the menu's block
    });
    for (const [x, z] of L.high) { table(x, z, Fr, 1.06, 0.36); beer(x + 0.14, Fr + 1.06, z + 0.1, 0.7); beer(x - 0.16, Fr + 1.06, z - 0.08, 0.35); }
    for (const [x, z] of L.low) { table(x, z, WING, 0.74, 0.44); beer(x + 0.1, WING + 0.74, z - 0.12, 0.6); for (const a of [0.9, 3.6]) stool(x + Math.cos(a) * 0.68, z + Math.sin(a) * 0.68, WING, 0.46, GREEN); }
    const f = L.fire, y = WING; // the fireplace: a brick breast, a timber mantel, a picture over it
    for (const e of [-1, 1]) K.box(f.x + (e > 0 ? 0.42 : -f.w / 2), f.x + (e > 0 ? f.w / 2 : -0.42), y, y + 1.2, WN, WN + f.d, 0xffffff, { region: 'brick', t: 0.5 }); K.box(f.x - 0.42, f.x + 0.42, y + 0.8, y + 1.2, WN, WN + f.d, 0xffffff, { region: 'brick', faces: '+z-y', t: 0.5 });
    K.box(f.x - 0.42, f.x + 0.42, y, y + 0.05, WN, WN + f.d, 0x201a16, { faces: '+y+z' }); for (const e of [-1, 1]) K.box(f.x + e * 0.42 - 0.005, f.x + e * 0.42 + 0.005, y, y + 0.8, WN, WN + f.d, 0x35231a, { faces: e > 0 ? '-x' : '+x', t: 0.4 });
    K.poly([[f.x - 0.42, y + 0.04, WN + 0.12], [f.x + 0.42, y + 0.04, WN + 0.12], [f.x + 0.42, y + 0.8, WN + 0.12], [f.x - 0.42, y + 0.8, WN + 0.12]], [0, 0, 1], 0xffffff, 'fire', [[0, 0], [1, 0], [1, 1], [0, 1]], 1.7); K.box(f.x - f.w / 2 - 0.1, f.x + f.w / 2 + 0.1, y + 1.2, y + 1.28, WN, WN + f.d + 0.1, WOOD, { region: 'wood', faces: '+x-x+y-y+z', t: 1.2 });
    for (const [e, c] of [[-0.6, 0x2f6b3a], [-0.45, 0xb8742a], [0.55, 0xd8c98a]]) K.turn(f.x + e, WN + 0.2, [[0.05, y + 1.28], [0.05, y + 1.5], [0.016, y + 1.58], [0.016, y + 1.66]], c, 7);
  }
  yield;

  // ---- on the walls ----------------------------------------------------------------------------------------------------------------------------
  const hangPic = (key, x, y, z, w, h, n, frame = BRASS, fw = 0.07, bright = 0) => { const X = n[0] === 0, [ax, az] = X ? [n[1], 0] : [0, -n[0]], P = (a, b, d) => [x + ax * a + n[0] * d, y + b, z + az * a + n[1] * d], N = [n[0], 0, n[1]], a = w / 2, b = h / 2, o = a + fw, q = b + fw;
    K.poly([P(-a, -b, 0.03), P(a, -b, 0.03), P(a, b, 0.03), P(-a, b, 0.03)], N, 0xffffff, key, [[0, 0], [1, 0], [1, 1], [0, 1]], bright);
    for (const [u0, u1, v0, v1] of [[-o, o, b, q], [-o, o, -q, -b], [-o, -a, -b, b], [a, o, -b, b]]) { K.poly([P(u0, v0, 0.055), P(u1, v0, 0.055), P(u1, v1, 0.055), P(u0, v1, 0.055)], N, frame); } K.poly([P(-o, q, 0), P(o, q, 0), P(o, q, 0.055), P(-o, q, 0.055)], [0, 1, 0], frame); K.poly([P(-o, -q, 0), P(o, -q, 0), P(o, -q, 0.055), P(-o, -q, 0.055)], [0, -1, 0], frame); for (const e of [-1, 1]) K.poly([P(e * o, -q, 0), P(e * o, q, 0), P(e * o, q, 0.055), P(e * o, -q, 0.055)], [ax * e, 0, az * e], frame); };
  const chloe = !settings.get('kidsMode'); // Chloé herself (a photograph of the painting, below); in Kids mode the lady in the blue gown
  if (chloe) hangPic('portrait', -25.4, 2.86, ZB, 0.963, 1.9, [0, 1], BRASS, 0.13, 0.05); else hangPic('portrait', -25.4, 2.95, ZB, 1.2, 1.6, [0, 1], BRASS, 0.13, 0.95); K.box(-25.75, -25.05, 3.95, 3.99, ZB + 0.12, ZB + 0.2, BRASS); K.box(-25.72, -25.08, 3.93, 3.95, ZB + 0.12, ZB + 0.2, [2.2, 1.8, 1.2], { faces: '-y', emit: 1 });
  hangPic('team', -26.75, 2.6, ZB, 0.62, 0.4, [0, 1], DARKWOOD, 0.045); hangPic('tram', -24.15, 2.6, ZB, 0.56, 0.42, [0, 1], DARKWOOD, 0.045); hangPic('specials', XL + 1.05, 2.5, ZB, 1.1, 0.69, [0, 1], WOOD, 0.05, 0.9);
  hangPic('races', WX, 2.75, 203.4, 0.95, 0.71, [1, 0], DARKWOOD, 0.06); hangPic('river', WX, 2.75, 205.2, 0.95, 0.6, [1, 0], BRASS, 0.07); hangPic('tram', WX, 2.75, 206.9, 0.9, 0.67, [1, 0], DARKWOOD, 0.06); hangPic('team', WX, 2.75, 208.6, 0.95, 0.6, [1, 0], DARKWOOD, 0.06);
  hangPic('river', L.fire.x, WING + 1.98, WN, 1.15, 0.72, [0, 1], BRASS, 0.08, 0.8); hangPic('dart', XL, 2.45, 212.1, 0.62, 0.62, [1, 0], DARKWOOD, 0.1, 0.8);
  // the lamps
  for (const [x, y, z, k] of hang) { K.rod([x, y + 0.3, z], [x, H, z], 0.009, 0x2a1a10);
    if (k === 2) { K.turn(x, z, [[0.02, y + 0.3], [0.05, y + 0.2], [0.03, y - 0.05], [0.002, y - 0.1]], BRASS, 8); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3, px = x + Math.cos(a) * 0.38, pz = z + Math.sin(a) * 0.38; K.rod([x, y + 0.02, z], [px, y + 0.02, pz], 0.012, BRASS); K.turn(px, pz, [[0.03, y + 0.02], [0.075, y + 0.09], [0.085, y + 0.17], [0.045, y + 0.24]], [2.6, 2.1, 1.35], 8, 1); } }
    else { K.turn(x, z, [[0.2, y], [0.185, y + 0.08], [0.06, y + 0.24], [0.03, y + 0.3]], k ? 0x7a2226 : 0x1f5a3a, 12); K.turn(x, z, [[0.203, y - 0.008], [0.203, y + 0.008]], BRASS, 12); K.turn(x, z, [[0.17, y + 0.075], [0.196, y + 0.002]], [1.9, 1.55, 1.0], 12, 1); K.turn(x, z, [[0.002, y - 0.035], [0.05, y], [0.055, y + 0.05], [0.02, y + 0.1]], [3.6, 3.0, 2.0], 8, 1); } }
  yield;

  // ---- meshes --------------------------------------------------------------------------------------------------------------------------------------
  const group = new THREE.Group(); group.name = 'PubInterior'; group.position.y = plan.Y;
  const map = drawSheet(); yield;
  const mat = new THREE.MeshBasicNodeMaterial({ map, vertexColors: true }); mat.color.setScalar(4);
  const mesh = new THREE.Mesh(K.geometry(), mat); mesh.name = 'PubInterior-room'; group.add(mesh);
  const telly = makeTelly(); for (const [x, y, z, w, ry] of [[XL + 0.07, 2.85, 215.5, 1.75, Math.PI / 2], [bar.x1 - 1.45, 4.0 - 0.02, ZB + 0.62, 0.001, 0]]) { if (w < 0.1) continue; const scr = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5625), telly.mat); scr.position.set(x, y, z); scr.rotation.y = ry; scr.name = 'PubInterior-telly'; group.add(scr); const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, w * 0.5625 + 0.08, 0.05), telly.case); back.position.set(x - 0.03, y, z); back.rotation.y = ry; group.add(back); }
  const pot = new Kit([], [1, 1, 1]); K2(pot); const potMesh = new THREE.Mesh(pot.geometry(), mat); potMesh.name = 'PubInterior-pot'; potMesh.visible = false; group.add(potMesh); // the one you ordered
  for (const o of group.children) { o.castShadow = o.receiveShadow = false; }
  let art = null;
  if (chloe) { // Jules Lefebvre, "Chloé", 1875 (public domain: CREDITS.md)
    const t = new THREE.TextureLoader().load(new URL('../assets/chloe-lefebvre-1875.webp', import.meta.url).href); t.colorSpace = THREE.SRGBColorSpace; t.name = 'chloe';
    art = new THREE.Mesh(new THREE.PlaneGeometry(0.963, 1.9), new THREE.MeshBasicNodeMaterial({ map: t })); art.name = 'PubInterior-chloe'; art.position.set(-25.4, 2.86, ZB + 0.042); group.add(art);
  }
  const stats = { triangles: K.idx.length / 3, vertices: K.pos.length / 3 };
  return { group, telly, pot: potMesh, stats, dispose() { group.removeFromParent(); art?.material.map.dispose(); art?.material.dispose(); group.traverse((o) => o.geometry?.dispose()); mat.dispose(); map.dispose(); telly.dispose(); } };
}
function K2(k) { k.turn(0, 0, [[0.034, 0], [0.042, 0.14]], [0.95, 0.52, 0.09], 10); k.turn(0, 0, [[0.043, 0.14], [0.044, 0.165], [0.002, 0.168]], [1.1, 1.05, 0.9], 10); }

// The footy: two made-up sides on a small picture redrawn a few times a second while someone is in to see it
function makeTelly() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 144; const g = cv.getContext('2d');
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter; map.name = 'pub-telly';
  const mat = new THREE.MeshBasicNodeMaterial({ map }), cas = new THREE.MeshBasicNodeMaterial({ color: 0x0c0d0f }); mat.color.setScalar(1.25);
  const men = Array.from({ length: 16 }, (_, i) => ({ x: 40 + ((i * 53) % 180), y: 50 + ((i * 37) % 80), s: i % 2 })); let ball = [128, 80], to = [180, 90], T = 0, next = 0, a = 64, b = 59;
  function draw() {
    g.fillStyle = '#3d7a35'; g.fillRect(0, 0, 256, 144); for (let i = 0; i < 8; i++) if (i % 2) { g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(i * 32, 0, 32, 144); }
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(128, 84, 122, 58, 0, 0, 7); g.stroke(); g.strokeRect(112, 70, 32, 28); g.fillStyle = '#6f6a72'; g.fillRect(0, 0, 256, 20); for (let i = 0; i < 70; i++) { g.fillStyle = ['#c44', '#ddd', '#334', '#ea3'][(i * 7) % 4]; g.fillRect((i * 31) % 256, 2 + ((i * 11) % 16), 3, 3); }
    for (const m of men) { g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(m.x - 3, m.y + 8, 8, 2); g.fillStyle = m.s ? '#f4f4f4' : '#17346b'; g.fillRect(m.x - 2.5, m.y - 3, 5, 7); g.fillStyle = m.s ? '#b3261e' : '#f2c230'; g.fillRect(m.x - 2.5, m.y - 1, 5, 2); g.fillStyle = '#222'; g.fillRect(m.x - 2, m.y + 4, 4, 5); g.fillStyle = '#d7a480'; g.beginPath(); g.arc(m.x, m.y - 5, 2.4, 0, 7); g.fill(); }
    g.fillStyle = '#c4271c'; g.beginPath(); g.ellipse(ball[0], ball[1] - 6, 3.4, 2.2, T, 0, 7); g.fill();
    g.fillStyle = 'rgba(8,10,18,.88)'; g.fillRect(8, 6, 150, 18); g.fillStyle = '#fff'; g.font = '700 12px Inter, Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText(`NORTHSIDE ${a}   BAYSIDE ${b}`, 13, 15.5); map.needsUpdate = true;
  }
  draw();
  return { mat, case: cas, update(dt) { T += dt; if (T < next) return; next = T + 0.16; const d = Math.hypot(to[0] - ball[0], to[1] - ball[1]); if (d < 6) { to = [30 + Math.random() * 196, 46 + Math.random() * 78]; if (Math.random() < 0.12) Math.random() < 0.5 ? (a += 6) : (b += 6); } else { ball[0] += ((to[0] - ball[0]) / d) * 6; ball[1] += ((to[1] - ball[1]) / d) * 6; } men.forEach((m, i) => { const dx = ball[0] - m.x, dy = ball[1] - m.y, l = Math.hypot(dx, dy) || 1, v = (i % 5) * 0.5 + 0.6; if (l > 10 + (i % 7) * 9) { m.x += (dx / l) * v; m.y += (dy / l) * v; } else { m.x += Math.random() * 4 - 2; m.y += Math.random() * 3 - 1.5; } }); draw(); }, dispose() { map.dispose(); mat.dispose(); cas.dispose(); } };
}

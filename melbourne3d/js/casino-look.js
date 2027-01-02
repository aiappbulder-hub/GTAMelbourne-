// js/casino-look.js: how the casino's floor looks (js/casino.js builds it when the player comes near and frees it after).
// All made in code. The lamps' light is baked into vertex colours, so there are no real-time lights. Kept to a handful of
// draw calls for a slow phone: one mesh for everything solid, one for the carpet, one for the entry's marble, one per
// kind of felt, one atlas of signs and pokie screens, one of animated lamps (water, fire, jackpot, alarm), one of soft
// glows, and the few things that move (wheel, rotors, cage shutter, fridge door).
import * as THREE from 'three/webgpu';
import { RED_NUMBERS, WHEEL_SEGMENTS, WHEEL_SEGMENT_COUNT } from './casino-rules.js';

export const HOUSE_NAME = 'GOLDEN REEF'; // the made-up name on the signs inside; the story calls it just "the casino"

/** What stands where, besides the tables, pokies and pillars that js/casino.js lays out */
export const EXTRA = {
  fountains: [[-979.6, 563.4], [-964.4, 563.4]],
  bar: { x0: -956.2, x1: -946.6, z: 562.9 },
  vip: { x0: -999.7, x1: -987.8, z0: 560.2, z1: 565.0, h: 0.18, table: [-994.2, 562.5] },
  kitchen: { x0: -992, x1: -982, z0: 592, div: -985 },
  fridge: { x: -991.55, z: 593.1 },
  cageDoor: { x: -962, z: 595.6 }
};
/** Boxes the player can't walk through: [x0, z0, x1, z1, height] */
export function extraSolids() {
  const out = [], E = EXTRA, K = E.kitchen, V = E.vip;
  for (const [x, z] of E.fountains) out.push([x - 1.1, z - 1.1, x + 1.1, z + 1.1, 1.2]);
  out.push([E.bar.x0, E.bar.z - 0.35, E.bar.x1, E.bar.z + 0.35, 1.15]);
  // the high rollers' rope (a gap on the east side to walk in by) and their table
  out.push([V.x1 - 0.08, V.z0, V.x1 + 0.08, 561.6, 1.0], [V.x1 - 0.08, 563.8, V.x1 + 0.08, V.z1, 1.0], [V.x0, V.z1 - 0.08, V.x1, V.z1 + 0.08, 1.0]);
  out.push([V.table[0] - 1.1, V.table[1] - 0.7, V.table[0] + 1.1, V.table[1] + 0.7, 1.0]);
  // the staff corridor and kitchen
  out.push([K.x0, K.z0 - 0.2, K.x1, K.z0, 2.5], [K.x0 - 0.2, K.z0 - 0.2, K.x0, 596, 2.5]);
  for (const x of [K.x1, K.div]) out.push([x - 0.1, K.z0, x + 0.1, 593.3, 2.5], [x - 0.1, 595.4, x + 0.1, 596, 2.5]);
  out.push([-990.4, 595.25, -986.4, 596, 0.95], [E.fridge.x - 0.45, E.fridge.z - 0.55, E.fridge.x + 0.4, E.fridge.z + 0.55, 2.0]);
  // the cage's heavy door, standing open a crack wider than it should
  out.push([-962.1, 592.2, -961.9, 593.3, 2.8], [-962.1, 595.55, -961.9, 596, 2.8]);
  return out;
}

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const GOLD = C(0xd4a94e), BRASS = C(0xb8893a), BLACK = C(0x17120f), WOOD = C(0x3a1d0e), LEATHER = C(0x5a1018), STEEL = C(0xaab0b6), WHITE = C(0xf2eee4), MARBLE = C(0x2a2522), CREAM = C(0xe8dcc0);

// ---- geometry gathered into one mesh, with the light baked in ------------------------------------------------------
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
export const at = (x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function baker(light) {
  const pos = [], col = [], uv = [], idx = [];
  return {
    pos, col,
    get count() { return pos.length / 3; },
    /** Add a three geometry through matrix m; color [r,g,b] or (x,y,z)=>[r,g,b]; emit: not lit. Returns its first vertex */
    add(geo, m, color, emit = false, uvRect = null) {
      const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, base = pos.length / 3;
      _nm.getNormalMatrix(m);
      for (let i = 0; i < P.count; i++) {
        _v.fromBufferAttribute(P, i).applyMatrix4(m);
        _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
        const alb = typeof color === 'function' ? color(_v.x, _v.y, _v.z) : color;
        const l = emit || !light ? null : light(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z);
        pos.push(_v.x, _v.y, _v.z);
        col.push(l ? alb[0] * l[0] : alb[0], l ? alb[1] * l[1] : alb[1], l ? alb[2] * l[2] : alb[2]);
        if (uvRect) uv.push(uvRect[0] + U.getX(i) * uvRect[2], uvRect[1] + U.getY(i) * uvRect[3]);
        else uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      }
      const I = geo.index;
      if (I) for (let i = 0; i < I.count; i++) idx.push(base + I.getX(i));
      else for (let i = 0; i < P.count; i++) idx.push(base + i);
      return base;
    },
    /** A box from corner a to corner b. faces: which sides ('x X y Y z Z' as '+x-x+y-y+z-z'), step: cell size for the light */
    box(a, b, color, { emit = false, step = 9, faces = '+x-x+y-y+z-z' } = {}) {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const seg = d.map((l) => Math.max(1, Math.ceil(l / step)));
      const planes = { '+x': [2, 1, Math.PI / 2, 0, 0], '-x': [2, 1, -Math.PI / 2, 0, 0], '+y': [0, 2, 0, -Math.PI / 2, 0], '-y': [0, 2, 0, Math.PI / 2, 0], '+z': [0, 1, 0, 0, 0], '-z': [0, 1, Math.PI, 0, 0] };
      for (const [f, [u, v, ry, rx]] of Object.entries(planes)) {
        if (!faces.includes(f)) continue;
        const g = new THREE.PlaneGeometry(d[u], d[v], seg[u], seg[v]);
        const axis = 'xyz'.indexOf(f[1]), p = c.slice();
        p[axis] += (f[0] === '+' ? 1 : -1) * d[axis] / 2;
        this.add(g, at(p[0], p[1], p[2], ry, rx), color, emit);
      }
    },
    cyl(x, z, y0, y1, r0, r1, color, { seg = 8, emit = false, cap = true, rows = 1 } = {}) {
      this.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg, rows, true), at(x, (y0 + y1) / 2, z), color, emit);
      if (cap) this.add(new THREE.CircleGeometry(r1, seg), at(x, y1, z, 0, -Math.PI / 2), color, emit); // (the top only: nobody sees underneath)
    },
    geometry(withUv = false) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      return g;
    }
  };
}

// ---- textures (all 512 or less) ------------------------------------------------------------------------------------
function canvas(w, h, draw, repeat = false) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const numColour = (n) => (n === 0 ? '#1f8a4c' : RED_NUMBERS.has(n) ? '#b3171d' : '#111');

function feltBlackjack() {
  return canvas(512, 512, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.beginPath(); g.moveTo(16, 60); g.lineTo(w - 16, 60); g.arc(w / 2, 60, w / 2 - 16, 0, Math.PI); g.closePath();
    g.fillStyle = '#0e6b3c'; g.fill(); g.lineWidth = 10; g.strokeStyle = '#d4a94e'; g.stroke();
    g.fillStyle = '#e8d38a'; g.font = '700 26px Georgia, serif'; g.textAlign = 'center';
    g.fillText('BLACKJACK PAYS 3 TO 2', w / 2, 210); g.font = '600 18px Georgia, serif'; g.fillText('Dealer must stand on 17', w / 2, 240);
    g.strokeStyle = '#e8d38a'; g.lineWidth = 3;
    for (let i = 0; i < 5; i++) { const a = Math.PI * (0.18 + i * 0.16); g.beginPath(); g.arc(w / 2 + Math.cos(a) * 190, 60 + Math.sin(a) * 190, 24, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#2a1608'; g.fillRect(w / 2 - 90, 66, 180, 40);
    for (let i = 0; i < 9; i++) { g.fillStyle = ['#c22', '#26c', '#2a2', '#111', '#fd0'][i % 5]; g.fillRect(w / 2 - 84 + i * 19.5, 70, 15, 32); }
  });
}
function feltRoulette() {
  return canvas(512, 256, (g, w, h) => {
    g.scale(0.5, 0.5);
    g.fillStyle = '#0e6b3c'; g.fillRect(0, 0, w * 2, h * 2);
    g.lineWidth = 14; g.strokeStyle = '#d4a94e'; g.strokeRect(7, 7, w * 2 - 14, h * 2 - 14);
    const gx = 360, gy = 70, cw = 52, ch = 90;
    g.font = '700 34px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = numColour(0); g.fillRect(gx - cw, gy, cw, ch * 3); g.fillStyle = '#fff'; g.fillText('0', gx - cw / 2, gy + ch * 1.5);
    for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) {
      const n = c * 3 + (3 - r);
      g.fillStyle = numColour(n); g.fillRect(gx + c * cw + 2, gy + r * ch + 2, cw - 4, ch - 4);
      g.fillStyle = '#fff'; g.fillText(String(n), gx + c * cw + cw / 2, gy + r * ch + ch / 2);
    }
    const labels = ['1-18', 'EVEN', 'RED', 'BLACK', 'ODD', '19-36'];
    g.strokeStyle = '#e8d38a'; g.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const x = gx + i * cw * 2, y = gy + ch * 3 + 16; g.strokeRect(x, y, cw * 2, 70); g.fillStyle = '#e8d38a'; g.font = '700 26px Georgia, serif'; g.fillText(labels[i], x + cw, y + 35); }
  });
}
function feltBaccarat() {
  return canvas(512, 256, (g, w, h) => {
    g.scale(0.5, 0.5); w *= 2; h *= 2;
    g.beginPath(); g.ellipse(w / 2, h / 2, w / 2 - 12, h / 2 - 12, 0, 0, Math.PI * 2);
    g.fillStyle = '#0d4a7a'; g.fill(); g.lineWidth = 14; g.strokeStyle = '#d4a94e'; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e8d38a'; g.font = '700 56px Georgia, serif'; g.fillText('BACCARAT', w / 2, 120);
    g.lineWidth = 4;
    for (const [a, b] of [[380, 150], [320, 110]]) { g.beginPath(); g.ellipse(w / 2, h / 2 + 10, a, b, 0, 0.14 * Math.PI, 0.86 * Math.PI); g.stroke(); }
    g.font = '600 30px Georgia, serif'; g.fillText('BANKER', w / 2, 330); g.fillText('PLAYER', w / 2, 400); g.fillText('TIE PAYS 8 TO 1', w / 2, 185);
  });
}
function wheelTexture() {
  return canvas(512, 512, (g) => {
    g.scale(0.5, 0.5);
    const c = 512, R0 = c - 6, n = WHEEL_SEGMENT_COUNT, step = Math.PI * 2 / n;
    g.fillStyle = '#120c06'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + i * step, car = WHEEL_SEGMENTS[i].prize.kind === 'car';
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, R0, a0, a0 + step); g.closePath(); g.fillStyle = WHEEL_SEGMENTS[i].color; g.fill(); g.strokeStyle = '#fff6d8'; g.lineWidth = 4; g.stroke();
      g.save(); g.translate(c, c); g.rotate(a0 + step / 2); g.fillStyle = car ? '#fff' : '#101010'; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.font = `800 ${car ? 38 : 50}px Inter, Arial, sans-serif`; g.fillText(WHEEL_SEGMENTS[i].label, R0 - 28, 0); g.restore();
    }
    g.fillStyle = '#c9a24a'; g.beginPath(); g.arc(c, c, 70, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#120c06'; g.font = '800 34px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LUCKY', c, c - 14); g.fillText('WHEEL', c, c + 22);
  });
}
function carpetTexture() {
  return canvas(256, 256, (g, w) => {
    g.fillStyle = '#6a0f22'; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#d09a34'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(0, w / 2); g.lineTo(w / 2, 0); g.lineTo(w, w / 2); g.lineTo(w / 2, w); g.closePath(); g.stroke();
    g.strokeStyle = '#1d3a7a'; g.lineWidth = 8;
    for (const [x, y] of [[0, 0], [w, 0], [0, w], [w, w]]) { g.beginPath(); g.arc(x, y, 66, 0, Math.PI * 2); g.stroke(); }
    g.strokeStyle = '#0f7a70'; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, w / 2, 62, 0, Math.PI * 2); g.stroke();
    for (const [cx, cy, r, col] of [[w / 2, w / 2, 48, '#e0a63c'], [0, 0, 40, '#c2352f'], [w, 0, 40, '#c2352f'], [0, w, 40, '#c2352f'], [w, w, 40, '#c2352f']]) {
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.fillStyle = k % 2 ? col : '#f0d27a'; g.beginPath(); g.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.42, r * 0.15, a, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#fff0b8'; g.beginPath(); g.arc(cx, cy, r * 0.16, 0, Math.PI * 2); g.fill();
    }
  }, true);
}
function marbleTexture() {
  return canvas(256, 256, (g, w) => {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#2a241f' : '#0d0b0a'; g.fillRect(i * 128, j * 128, 128, 128); }
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let v = 0; v < 26; v++) {
      g.strokeStyle = v % 3 ? 'rgba(225,180,90,.55)' : 'rgba(255,245,220,.35)'; g.lineWidth = 0.6 + r() * 1.6;
      let x = r() * w, y = r() * w; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.4) * 34; y += (r() - 0.4) * 26; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = '#d4a94e'; g.lineWidth = 3; for (const k of [0, 128, 256]) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, w); g.moveTo(0, k); g.lineTo(w, k); g.stroke(); }
  }, true);
}
function glowTexture() {
  return canvas(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
}
// the atlas: signs and pokie screens, 512 x 512. RECT[name] = [u, v, w, h] in uv
const RECT = {};
function atlasTexture() {
  const cell = (name, x, y, w, h) => { RECT[name] = [x / 512, 1 - (y + h) / 512, w / 512, h / 512]; };
  return canvas(512, 512, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const sign = (name, text, x, y, w, h, fg, bg, size, glow = 0) => {
      cell(name, x, y, w, h); g.fillStyle = bg; g.fillRect(x, y, w, h);
      g.fillStyle = fg; g.font = `800 ${size}px "Playfair Display", Georgia, serif`; g.shadowColor = fg; g.shadowBlur = glow;
      g.fillText(text, x + w / 2, y + h / 2 + 2, w - 14); g.shadowBlur = 0;
      g.strokeStyle = '#d4a94e'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
    };
    sign('house', HOUSE_NAME, 0, 0, 512, 80, '#ffd66a', '#14080a', 56, 16);
    sign('cashier', 'CASHIER', 0, 80, 256, 56, '#1a1208', '#e0ba62', 38);
    sign('wheel', 'LUCKY WHEEL', 256, 80, 256, 56, '#ffcf5a', '#14080a', 32, 10);
    sign('bar', 'THE REEF BAR', 0, 136, 256, 56, '#7ff0ff', '#04141c', 32, 14);
    sign('vip', 'HIGH ROLLERS', 256, 136, 256, 56, '#ffd66a', '#2a0610', 32, 8);
    sign('staff', 'STAFF ONLY', 0, 192, 192, 48, '#fff', '#7a1018', 28);
    sign('exit', 'EXIT', 192, 192, 96, 48, '#fff', '#0f7a35', 30);
    sign('jackpot', 'JACKPOT $88,412', 288, 192, 224, 48, '#ff5ac8', '#14041c', 24, 10);
    const themes = [['#2a0a4a', '#ff3fb4', 'DRAGON GOLD', ['7', '♦', '♣']], ['#062a4a', '#3fd4ff', 'REEF RICHES', ['★', '7', '♥']], ['#3a1a02', '#ffb12f', 'OUTBACK KING', ['♠', '★', '7']]];
    themes.forEach(([bg, hi, name, syms], v) => {
      const x = v * 128, y = 240, w = 128, h = 192;
      cell('screen' + v, x, y, w, h);
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, hi); gr.addColorStop(0.3, bg); gr.addColorStop(1, '#050208');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = '#fff'; g.font = '800 15px Inter, Arial, sans-serif'; g.fillText(name, x + w / 2, y + 24, w - 8);
      for (let i = 0; i < 3; i++) { g.fillStyle = '#fbf6e8'; g.fillRect(x + 8 + i * 39, y + 58, 34, 70); g.fillStyle = ['#c0141c', '#c78a00', '#1450c0'][(i + v) % 3]; g.font = '800 34px Arial, sans-serif'; g.fillText(syms[i], x + 25 + i * 39, y + 95); }
      g.fillStyle = hi; g.font = '800 15px Inter, Arial, sans-serif'; g.fillText('GRAND $' + (25000 + v * 13750), x + w / 2, y + 150, w - 8);
      g.fillStyle = '#bbb'; g.font = '600 11px Inter, Arial, sans-serif'; g.fillText('BET  SPIN  WIN', x + w / 2, y + 175);
    });
  });
}

// ---- the build -----------------------------------------------------------------------------------------------------
/**
 * plan: { room: {x0,x1,z0,z1,y,h}, tables, pokies, pillars, wheel, cage, doorX }. low: fewer crystals and glows.
 * Returns { group, wheel (the disc group), update(dt, clock, state), setAlarm, dispose, stats }
 */
export function buildLook(plan, { low = true } = {}) {
  const { x0, x1, z0, z1, y: Y, h: H } = plan.room;
  const { tables, pokies, pillars, wheel: WH, cage: CG, doorX } = plan;
  const E = EXTRA, V = E.vip, K = E.kitchen;
  const group = new THREE.Group(); group.name = 'CasinoLook';
  const owned = []; // textures, to free

  // ---- the lamps (baked) ------------------------------------------------------------------------------------------
  const WARM = [1.0, 0.76, 0.45];
  const lights = [];
  const lamp = (x, y, z, c, i, r) => lights.push({ x, y: Y + y, z, c, i, r });
  for (const t of tables) lamp(t.x, 3.9, t.z, WARM, 1.25, 7);
  for (let x = x0 + 6; x < x1; x += 9) for (let z = z0 + 4; z < z1; z += 9) lamp(x, H - 0.5, z, [1.0, 0.82, 0.6], 0.5, 9.5);
  for (const [x, c] of [[x0 + 1, [0.85, 0.2, 1.0]], [x1 - 1, [0.2, 0.65, 1.0]], [-990.7, [1.0, 0.45, 0.15]], [-953.3, [1.0, 0.2, 0.65]]]) for (let z = 568; z < 591; z += 7) lamp(x, 2.6, z, c, 0.8, 4.6);
  lamp(doorX, 4.6, 563.5, [1.0, 0.82, 0.5], 1.3, 10);
  for (const [x, z] of E.fountains) lamp(x, 2.2, z, [0.4, 0.8, 1.0], 0.8, 4.5);
  lamp(-972, 3.4, 593.6, WARM, 1.2, 8); lamp(-978, 3.0, 591, WARM, 0.8, 6); lamp(-966, 3.0, 591, WARM, 0.8, 6);
  lamp(WH.x, 3.2, WH.z - 2.2, WARM, 1.1, 7);
  for (const x of [-954, -949]) lamp(x, 3.0, 562, [0.55, 0.85, 1.0], 0.75, 5.5);
  lamp(V.table[0], 3.2, V.table[1], [1.0, 0.6, 0.35], 1.2, 6.5);
  lamp(-988.5, 2.9, 594.2, [0.85, 0.93, 1.0], 1.1, 6); lamp(-983.5, 2.9, 594.2, [0.85, 0.93, 1.0], 0.7, 4);
  const amb = [0.34, 0.25, 0.22];
  const lightAt = (x, y, z, nx, ny, nz) => {
    let r = amb[0], g = amb[1], b = amb[2];
    for (const L of lights) {
      const dx = L.x - x, dy = L.y - y, dz = L.z - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= L.r * L.r) continue;
      const d = Math.sqrt(d2), f = (1 - d / L.r) ** 2, k = L.i * f * (Math.max(0, (nx * dx + ny * dy + nz * dz) / (d || 1)) * 0.78 + 0.22) * 2.2;
      r += L.c[0] * k; g += L.c[1] * k; b += L.c[2] * k;
    }
    return [r, g, b];
  };
  const S = baker(lightAt), carpet = baker(lightAt), marble = baker(lightAt);
  const atlas = atlasTexture(); owned.push(atlas);
  const signs = baker(null); // textured quads from the atlas
  const sign = (name, x, y, z, ry, w, h, c = [1, 1, 1]) => signs.add(new THREE.PlaneGeometry(w, h), at(x, y, z, ry), c, true, RECT[name]);

  // the animated lamps: parts in one mesh whose colours (and, for flames and water, shapes) change
  const fx = baker(null);
  const parts = []; // { kind, from, n, base:[r,g,b], k }
  const anim = (kind, geo, m, color, k = 0) => { const from = fx.count; fx.add(geo, m, color, true); parts.push({ kind, from, n: fx.count - from, base: color, k }); };
  // soft additive glows (ceiling pools, coloured light over the pokies, halos)
  const glows = baker(null);
  const glow = (x, y, z, w, d, c, flat = true, ry = 0) => glows.add(new THREE.PlaneGeometry(w, d), at(x, y, z, ry, flat ? Math.PI / 2 : 0), c, true);

  // ---- floor ------------------------------------------------------------------------------------------------------
  const Mz = 566.2;
  const floorUv = (b, scale) => (a, c) => b.add(new THREE.PlaneGeometry(c[0] - a[0], c[1] - a[1], Math.ceil((c[0] - a[0]) / 1.6), Math.ceil((c[1] - a[1]) / 1.6)), at((a[0] + c[0]) / 2, Y, (a[1] + c[1]) / 2, 0, -Math.PI / 2), [1, 1, 1], false, null, scale);
  const carpetQuad = floorUv(carpet), marbleQuad = floorUv(marble);
  marbleQuad([-983, z0], [-961, Mz]);
  carpetQuad([x0, z0], [-983, Mz]); carpetQuad([-961, z0], [x1, Mz]); carpetQuad([x0, Mz], [x1, z1]);
  // gold strips round the marble and a red carpet down the middle of it
  for (const [a, b] of [[[-983.1, z0], [-982.9, Mz]], [[-961.1, z0], [-960.9, Mz]], [[-983, Mz - 0.1], [-961, Mz + 0.1]]]) S.box([a[0], Y, a[1]], [b[0], Y + 0.014, b[1]], GOLD, { faces: '+y', step: 2 });
  S.box([doorX - 1.3, Y, z0], [doorX + 1.3, Y + 0.012, Mz], C(0x8a0c18), { faces: '+y', step: 1 });
  for (const x of [doorX - 1.4, doorX + 1.3]) S.box([x, Y, z0], [x + 0.1, Y + 0.018, Mz], GOLD, { faces: '+y', step: 1.5 });

  // ---- ceiling: dark, coffered with gold beams, warm pools in the coffers -----------------------------------------
  S.box([x0, Y + H, z0], [x1, Y + H + 0.1, z1], C(0x2a1418), { faces: '-y', step: 2.8 });
  for (let x = x0 + 4; x <= x1 - 3; x += 6) S.box([x - 0.16, Y + H - 0.4, z0], [x + 0.16, Y + H, z1], BRASS, { step: 6, faces: '-y+x-x' });
  for (let z = z0 + 6; z <= z1 - 3; z += 6) S.box([x0, Y + H - 0.4, z - 0.16], [x1, Y + H, z + 0.16], BRASS, { step: 6, faces: '-y+z-z' });
  for (let x = x0 + 1, i = 0; x < x1; x += 6, i++) for (let z = z0 + 3, j = 0; z < z1; z += 6, j++) {
    const px = Math.min(x1 - 2, x + (i ? 0 : 1));
    if ((i + j) % 2 === 0) { glow(px, Y + H - 0.02, z, 4.6, 4.6, [0.5, 0.3, 0.1]); S.cyl(px, z, Y + H - 0.08, Y + H, 0.45, 0.45, [1.5, 1.15, 0.65], { seg: 8, emit: true }); }
  }

  // ---- walls ------------------------------------------------------------------------------------------------------
  const fabric = (x, y, z) => { const v = 0.8 + hash(Math.floor(x * 0.8), Math.floor(z * 0.8)) * 0.3; return [0.16 * v, 0.012 * v, 0.03 * v]; };
  for (const [a, b, f] of [[[x0 - 0.3, z0], [x0, z1], '+x'], [[x1, z0], [x1 + 0.3, z1], '-x'], [[x0, z0 - 0.3], [x1, z0], '+z'], [[x0, z1], [x1, z1 + 0.3], '-z']]) {
    S.box([a[0], Y, a[1]], [b[0], Y + 1.1, b[1]], BLACK, { step: 1.6, faces: f });
    S.box([a[0], Y + 1.1, a[1]], [b[0], Y + 1.22, b[1]], GOLD, { step: 3, faces: f });
    S.box([a[0], Y + 1.22, a[1]], [b[0], Y + H - 0.7, b[1]], fabric, { step: 1.6, faces: f });
    S.box([a[0], Y + H - 0.7, a[1]], [b[0], Y + H, b[1]], BRASS, { step: 3, faces: f });
    const d = { '+x': [0.02, 0], '-x': [-0.02, 0], '+z': [0, 0.02], '-z': [0, -0.02] }[f];
    S.box([a[0] + d[0], Y + H - 0.82, a[1] + d[1]], [b[0] + d[0], Y + H - 0.74, b[1] + d[1]], [1.6, 0.75, 0.2], { emit: true, faces: f }); // a cove of light
  }
  // gold pilasters with a lamp on each
  for (let x = x0 + 2; x < x1; x += 4.5) for (const [z, s] of [[z0, 1], [z1, -1]]) {
    if ((s > 0 && (Math.abs(x - doorX) < 3 || (x > -957 && x < -946))) || (s < 0 && x > -993 && x < -950)) continue;
    S.box([x - 0.18, Y, Math.min(z, z + s * 0.14)], [x + 0.18, Y + H - 0.7, Math.max(z, z + s * 0.14)], GOLD, { step: 1.6, faces: (s > 0 ? '+z' : '-z') + '+x-x' });
    S.box([x - 0.12, Y + 2.6, z + s * 0.14 - 0.05], [x + 0.12, Y + 3.1, z + s * 0.14 + 0.05], [1.8, 1.3, 0.7], { emit: true });
  }

  // ---- mirrored pillars: facets light and dark by turns, gold bands -----------------------------------------------
  const mirror = (px, pz) => (x, y, z) => {
    const a = Math.atan2(z - pz, x - px), band = Math.floor((a / (Math.PI * 2)) * 10 + 20) % 10, t = (y - Y) / H;
    const v = [0.9, 0.3, 0.55, 1.45, 0.35, 0.8, 0.25, 1.05, 0.45, 0.65][band] * (0.75 + 0.4 * Math.sin(t * 7 + band));
    const tint = band % 3 === 1 ? [0.7, 0.14, 0.16] : band % 2 ? [0.82, 0.58, 0.26] : [0.72, 0.55, 0.42]; // the carpet's red, the gold, warm silver
    return [v * tint[0], v * tint[1], v * tint[2]];
  };
  for (const [px, pz] of pillars) {
    S.cyl(px, pz, Y, Y + 0.45, 0.64, 0.6, GOLD, { seg: 10, cap: true });
    S.add(new THREE.CylinderGeometry(0.5, 0.5, H - 0.95, 10, 5, true).toNonIndexed(), at(px, Y + 0.45 + (H - 0.95) / 2, pz), mirror(px, pz), true);
    S.cyl(px, pz, Y + 2.4, Y + 2.52, 0.54, 0.54, GOLD, { seg: 10 });
    S.cyl(px, pz, Y + H - 0.5, Y + H, 0.5, 0.75, GOLD, { seg: 10, cap: false });
  }

  // ---- the entry: the doors' frame, the sign, a great chandelier, two water-and-fire features ---------------------
  for (const s of [-1, 1]) S.box([doorX + s * 1.6, Y, z0], [doorX + s * 2.1, Y + 3.5, z0 + 0.22], GOLD, { step: 1.2 });
  S.box([doorX - 2.1, Y + 3.4, z0], [doorX + 2.1, Y + 3.75, z0 + 0.24], GOLD, { step: 1.2 });
  sign('exit', doorX, Y + 4.05, z0 + 0.06, 0, 0.8, 0.4);
  sign('house', doorX, Y + 4.85, z0 + 0.06, 0, 6, 0.94);
  const chandelier = (x, y, z, r, tiers, n) => {
    S.box([x - 0.025, y, z - 0.025], [x + 0.025, Y + H, z + 0.025], GOLD);
    for (let k = 0; k < tiers; k++) {
      const rr = r * (1 - k * 0.28), yy = y - k * r * 0.32;
      S.add(new THREE.TorusGeometry(rr, 0.035, 4, 18), at(x, yy, z, 0, Math.PI / 2), [1.6, 1.15, 0.45], true);
      const count = Math.max(6, Math.round(n * (1 - k * 0.25)));
      for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2 + k; anim('crystal', new THREE.OctahedronGeometry(0.075), at(x + Math.cos(a) * rr, yy - 0.16 - (i % 2) * 0.09, z + Math.sin(a) * rr, a, 0, 0, 0.8, 2, 0.8), [1.5, 1.35, 1.05], i + k * 7); }
    }
    S.add(new THREE.OctahedronGeometry(r * 0.16), at(x, y - tiers * r * 0.34, z, 0, 0, 0, 1, 1.6, 1), [1.7, 1.45, 0.9], true);
    glow(x, y - 0.3, z, r * 4, r * 4, [0.45, 0.3, 0.12]);
  };
  chandelier(doorX, Y + 5.85, 565, 1.5, 3, low ? 18 : 30);
  for (const t of tables) chandelier(t.x, Y + 4.5, t.z, 0.65, low ? 1 : 2, low ? 10 : 16);
  for (const [fx0, fz] of E.fountains) {
    S.cyl(fx0, fz, Y, Y + 0.55, 1.08, 1.12, MARBLE, { seg: 14 });
    S.add(new THREE.TorusGeometry(1.05, 0.06, 4, 18), at(fx0, Y + 0.57, fz, 0, Math.PI / 2), GOLD);
    anim('water', new THREE.CircleGeometry(0.98, 14), at(fx0, Y + 0.57, fz, 0, -Math.PI / 2), [0.04, 0.3, 0.45], fx0);
    S.cyl(fx0, fz, Y + 0.55, Y + 1.55, 0.2, 0.12, GOLD, { seg: 8 });
    S.cyl(fx0, fz, Y + 1.55, Y + 1.78, 0.16, 0.42, BRASS, { seg: 10 });
    for (let i = 0; i < 4; i++) anim('flame', new THREE.ConeGeometry(0.19 - i * 0.025, 0.7 - i * 0.07, 6, 1, true), at(fx0 + Math.cos(i * 2.2) * 0.12, Y + 2.05, fz + Math.sin(i * 2.2) * 0.12), [[1.6, 0.5, 0.05], [1.8, 0.95, 0.1], [1.9, 1.4, 0.4], [1.6, 0.35, 0.02]][i], i);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; anim('jet', new THREE.ConeGeometry(0.045, 0.6, 4, 1, true), at(fx0 + Math.cos(a) * 0.72, Y + 0.87, fz + Math.sin(a) * 0.72), [0.5, 0.95, 1.2], i + fx0); }
    glow(fx0, Y + 2.1, fz, 1.8, 1.8, [0.6, 0.28, 0.05], false, 0);
  }

  // ---- pokies: a cabinet, a lit screen, a lamp on top that chases, a stool ----------------------------------------
  const CAB = [C(0x3a1050), C(0x0c2c54), C(0x54100f)];
  const NEON = [[1.6, 0.25, 1.2], [0.15, 1.2, 1.7], [1.7, 0.9, 0.12]];
  const theme = (p, i) => (i * 7 + Math.floor(p.z)) % 3;
  const screenRanges = [];
  pokies.forEach((p, i) => {
    const t = theme(p, i), f = p.face, x = p.x, z = p.z, seen = f > 0 ? '+x' : '-x';
    const bx = (a, b, y0, y1, hz, color, opt) => S.box([x + Math.min(f * a, f * b), Y + y0, z - hz], [x + Math.max(f * a, f * b), Y + y1, z + hz], color, opt);
    bx(-0.4, 0.14, 0, 0.9, 0.38, CAB[t], { faces: seen + '+z-z' });
    bx(-0.4, 0.36, 0.82, 0.98, 0.38, BLACK, { faces: seen + '+y+z-z' }); // the button deck
    bx(0.3, 0.362, 0.9, 0.96, 0.3, NEON[t], { emit: true, faces: seen });
    bx(-0.4, 0.06, 0.98, 1.9, 0.38, CAB[t], { faces: seen + '+y+z-z' });
    for (const s of [-1, 1]) S.box([x + Math.min(f * 0.06, f * 0.09), Y + 0.98, z + s * 0.36 - 0.025], [x + Math.max(f * 0.06, f * 0.09), Y + 1.86, z + s * 0.36 + 0.025], NEON[t], { emit: true, faces: seen });
    bx(0.142, 0.15, 0.25, 0.55, 0.25, NEON[t].map((v) => v * 0.45), { emit: true, faces: seen });
    screenRanges.push({ from: signs.count, t });
    sign('screen' + t, x + f * 0.072, Y + 1.42, z, f * Math.PI / 2, 0.64, 0.82);
    anim('topper', new THREE.CylinderGeometry(0.13, 0.13, 0.66, 6, 1, true, 0, Math.PI), at(x - f * 0.15, Y + 1.9, z, 0, Math.PI / 2, 0), NEON[t], i);
    const sx = x + f * 0.95;
    S.cyl(sx, z, Y, Y + 0.6, 0.11, 0.035, BRASS, { seg: 4, cap: false }); S.cyl(sx, z, Y + 0.6, Y + 0.7, 0.2, 0.2, LEATHER, { seg: 6 });
  });
  // coloured light hanging over each row
  for (const [x, c] of [[x0 + 1.6, [0.28, 0.03, 0.4]], [x1 - 1.6, [0.02, 0.2, 0.42]], [-990.7, [0.42, 0.15, 0.02]], [-953.3, [0.4, 0.03, 0.24]]]) {
    for (let z = 568.5; z < 590; z += 4) { glow(x, Y + 2.7, z, 3.6, 4.6, c); }
    sign('jackpot', x > x0 + 3 && x < x1 - 3 ? x : (x < -970 ? x0 + 0.06 : x1 - 0.06), Y + 3.2, x > x0 + 3 && x < x1 - 3 ? 578 : 578, x < -970 ? Math.PI / 2 : -Math.PI / 2, 3.4, 0.73);
    if (x > x0 + 3 && x < x1 - 3) { sign('jackpot', x, Y + 3.2, 578, x < -970 ? -Math.PI / 2 : Math.PI / 2, 3.4, 0.73); S.box([x - 0.02, Y + 3.55, 577.98], [x + 0.02, Y + H, 578.02], GOLD); }
  }

  // ---- tables, seats, chips, cards and drinks ---------------------------------------------------------------------
  const CHIP = [C(0xd02a2a), C(0x2a5ad0), C(0x20a050), C(0x151515), C(0xf0c030)];
  const chips = (x, y, z, n, k) => { for (let i = 0; i < n; i++) S.cyl(x + (i % 3) * 0.075, z + Math.floor(i / 3) * 0.075, y, y + 0.02 + hash(k, i) * 0.07, 0.032, 0.032, CHIP[Math.abs(k + i) % 5], { seg: 5 }); };
  const card = (x, y, z, a) => { S.box([x - 0.035, y, z - 0.05], [x + 0.035, y + 0.006, z + 0.05], [0.9, 0.9, 0.85], { emit: true, faces: '+y' }); void a; };
  const drink = (x, y, z, k) => { S.cyl(x, z, y, y + 0.12, 0.028, 0.042, [[1.3, 0.75, 0.15], [1.3, 0.2, 0.3], [0.4, 1.0, 1.1]][Math.abs(k) % 3], { seg: 6, emit: true }); };
  const chair = (x, z, back) => { // back: +1 the back towards +z
    S.box([x - 0.23, Y + 0.44, z - 0.22], [x + 0.23, Y + 0.54, z + 0.22], LEATHER, { faces: '+y+x-x+z-z' });
    S.box([x - 0.23, Y + 0.54, z + back * 0.17], [x + 0.23, Y + 1.0, z + back * 0.24], LEATHER);
    S.cyl(x, z, Y, Y + 0.44, 0.17, 0.05, BRASS, { seg: 6 });
  };
  const felts = { blackjack: [], roulette: [], baccarat: [] };
  const rotorAt = [];
  tables.forEach((t, ti) => {
    const { x, z } = t, top = Y + 0.885;
    if (t.kind === 'blackjack') {
      const cz = z + 0.3 - 1.35 + (60 / 512) * 2.7;
      // the D: straight side by the dealer (+z), the arc to the players (-z)
      const dz = z + 0.33;
      S.add(new THREE.CylinderGeometry(1.3, 1.22, 0.14, 16, 1, false, Math.PI / 2, Math.PI), at(x, Y + 0.81, dz), WOOD);
      S.add(new THREE.TorusGeometry(1.3, 0.085, 5, 16, Math.PI), at(x, Y + 0.89, dz, 0, -Math.PI / 2), LEATHER);
      S.add(new THREE.TorusGeometry(1.39, 0.018, 3, 16, Math.PI), at(x, Y + 0.88, dz, 0, -Math.PI / 2), GOLD);
      S.box([x - 1.35, Y + 0.76, dz - 0.04], [x + 1.35, Y + 0.89, dz + 0.04], WOOD);
      S.cyl(x, z - 0.2, Y, Y + 0.76, 0.5, 0.22, WOOD, { seg: 8 });
      felts.blackjack.push([x, top, cz, 2.7, 2.7]);
      for (let i = 0; i < 5; i++) {
        const a = Math.PI * (0.18 + i * 0.16), sx = x - Math.cos(a) * 1.7, sz = z + 0.3 - Math.sin(a) * 1.7;
        S.cyl(sx, sz, Y, Y + 0.6, 0.16, 0.035, BRASS, { seg: 6 }); S.cyl(sx, sz, Y + 0.6, Y + 0.72, 0.22, 0.22, LEATHER, { seg: 8 });
        const px = x - Math.cos(a) * 0.86, pz = z + 0.3 - Math.sin(a) * 0.86;
        chips(px - 0.07, top, pz, 2 + ((i + ti) % 3), i + ti);
        card(px - 0.04, top + 0.002, pz + 0.2); card(px + 0.05, top + 0.006, pz + 0.18);
        if ((i + ti) % 3 === 0) drink(x - Math.cos(a) * 1.12, top, z + 0.3 - Math.sin(a) * 1.12, i);
      }
      card(x - 0.08, top + 0.004, z); card(x + 0.02, top + 0.004, z);
      S.box([x + 0.62, top, z - 0.02], [x + 0.84, top + 0.11, z + 0.16], C(0x8a1018));
    } else {
      const rou = t.kind === 'roulette', hw = rou ? 1.7 : 1.75, hd = rou ? 0.85 : 0.95;
      if (rou) {
        S.box([x - hw, Y + 0.72, z - hd], [x + hw, Y + 0.87, z + hd], WOOD, { step: 1.2 });
        for (const s of [-1, 1]) S.box([x - hw - 0.05, Y + 0.87, z + s * hd - 0.08], [x + hw + 0.05, Y + 0.93, z + s * hd + 0.08], LEATHER);
        S.add(new THREE.CylinderGeometry(0.56, 0.5, 0.12, 18, 1, true), at(x + 1.17, Y + 0.93, z), WOOD);
        S.add(new THREE.TorusGeometry(0.56, 0.03, 4, 20), at(x + 1.17, Y + 0.99, z, 0, Math.PI / 2), GOLD);
        rotorAt.push([x + 1.17, Y + 0.94, z]);
        felts.roulette.push([x, top, z, 3.4, 1.7]);
        for (let i = 0; i < 9; i++) chips(x - 1.0 + hash(ti, i) * 1.4, top + 0.002, z - 0.5 + hash(i, ti) * 0.9, 1, i);
      } else {
        S.add(new THREE.CylinderGeometry(1, 0.95, 0.15, 24), at(x, Y + 0.8, z, 0, 0, 0, hw, 1, hd), WOOD);
        S.add(new THREE.TorusGeometry(1, 0.055, 4, 24), at(x, Y + 0.885, z, 0, Math.PI / 2, 0, hw, hd, 1.4), LEATHER);
        felts.baccarat.push([x, top, z, 3.5, 1.9]);
        for (let i = 0; i < 6; i++) chair(x - 1.4 + i * 0.56, z - 1.5, -1);
        for (let i = 0; i < 6; i++) { chips(x - 1.2 + i * 0.45, top + 0.002, z - 0.42, 2 + (i % 2), i + ti); if (i % 3 === 1) drink(x - 1.0 + i * 0.45, top, z - 0.68, i); }
        card(x - 0.2, top + 0.004, z); card(x - 0.1, top + 0.004, z); card(x + 0.15, top + 0.004, z); card(x + 0.25, top + 0.004, z);
      }
      for (const s of [-0.9, 0.9]) S.cyl(x + s, z, Y, Y + 0.74, 0.38, 0.18, WOOD, { seg: 8 });
    }
    glow(x, Y + 0.02, z - 0.3, 5.4, 4.6, [0.2, 0.12, 0.04]);
  });

  // ---- the bar ----------------------------------------------------------------------------------------------------
  {
    const { x0: bx0, x1: bx1, z } = E.bar;
    S.box([bx0, Y, z - 0.25], [bx1, Y + 1.05, z + 0.25], BLACK, { step: 1.2, faces: '+x-x+z-z' });
    for (let x = bx0 + 0.3; x < bx1; x += 0.6) S.box([x, Y + 0.18, z + 0.255], [x + 0.08, Y + 0.95, z + 0.27], GOLD, { faces: '+z' });
    S.box([bx0, Y + 0.05, z + 0.26], [bx1, Y + 0.1, z + 0.28], [0.2, 1.2, 1.6], { emit: true, faces: '+z' });
    S.box([bx0 - 0.1, Y + 1.05, z - 0.35], [bx1 + 0.1, Y + 1.13, z + 0.38], C(0x6a3a20), { step: 1.2 });
    S.box([bx0 + 0.2, Y, z0], [bx1 - 0.2, Y + 1.0, z0 + 0.4], WOOD, { step: 1.5 });
    S.box([bx0 + 0.2, Y + 1.05, z0], [bx1 - 0.2, Y + 3.0, z0 + 0.04], [0.02, 0.09, 0.13], { emit: true, faces: '+z' }); // the lit back
    const hues = [[0.25, 1.1, 0.5], [1.5, 0.75, 0.12], [1.3, 1.3, 1.2], [0.3, 0.7, 1.6], [1.5, 0.2, 0.3], [0.9, 0.35, 1.4]];
    for (let r = 0; r < 3; r++) {
      const y = Y + 1.2 + r * 0.55;
      S.box([bx0 + 0.3, y - 0.04, z0], [bx1 - 0.3, y, z0 + 0.3], GOLD);
      for (let x = bx0 + 0.45, i = 0; x < bx1 - 0.4; x += 0.27, i++) {
        const c = hues[Math.floor(hash(i, r) * hues.length)], h = 0.22 + hash(r, i) * 0.1;
        S.cyl(x, z0 + 0.16, y, y + h, 0.055, 0.055, c, { seg: 5, emit: true, cap: false });
        S.cyl(x, z0 + 0.16, y + h, y + h + 0.12, 0.055, 0.018, c, { seg: 5, emit: true });
      }
    }
    sign('bar', (bx0 + bx1) / 2, Y + 3.45, z0 + 0.06, 0, 3.6, 0.8);
    glow((bx0 + bx1) / 2, Y + 2.0, z0 + 0.1, 11, 3.4, [0.03, 0.11, 0.16], false);
    for (let x = bx0 + 1.1; x < bx1; x += 1.7) { // stools and drinks
      S.cyl(x, z + 0.85, Y, Y + 0.65, 0.17, 0.035, BRASS, { seg: 6 }); S.cyl(x, z + 0.85, Y + 0.65, Y + 0.75, 0.2, 0.2, LEATHER, { seg: 8 });
      drink(x + 0.25, Y + 1.13, z + 0.12, Math.round(x));
    }
    for (let x = bx0 + 1.5; x < bx1; x += 3.2) { S.box([x - 0.02, Y + 3.0, z - 0.02], [x + 0.02, Y + H, z + 0.02], GOLD); S.cyl(x, z, Y + 2.8, Y + 3.05, 0.22, 0.08, [1.7, 1.2, 0.5], { seg: 8, emit: true }); }
  }

  // ---- the high rollers: a step up, behind a red rope -------------------------------------------------------------
  {
    S.box([V.x0, Y, V.z0], [V.x1, Y + V.h, V.z1], C(0x1a1a3a), { step: 1.4, faces: '+y+x+z' });
    S.box([V.x0, Y + V.h - 0.05, V.z1], [V.x1, Y + V.h + 0.004, V.z1 + 0.06], GOLD, { step: 2 });
    S.box([V.x1, Y + V.h - 0.05, V.z0], [V.x1 + 0.06, Y + V.h + 0.004, V.z1], GOLD, { step: 2 });
    const post = (x, z) => { S.cyl(x, z, Y + V.h, Y + V.h + 0.05, 0.16, 0.14, GOLD, { seg: 8 }); S.cyl(x, z, Y + V.h, Y + 1.05, 0.03, 0.03, GOLD, { seg: 5 }); S.add(new THREE.SphereGeometry(0.06, 6, 4), at(x, Y + 1.08, z), GOLD); };
    const rope = (ax, az, bx, bz) => { for (let i = 0; i < 4; i++) { const t0 = i / 4, t1 = (i + 1) / 4, y = (t) => Y + 1.0 - Math.sin(t * Math.PI) * 0.18; const a = new THREE.Vector3(ax + (bx - ax) * t0, y(t0), az + (bz - az) * t0), b = new THREE.Vector3(ax + (bx - ax) * t1, y(t1), az + (bz - az) * t1), d = b.clone().sub(a); S.add(new THREE.CylinderGeometry(0.035, 0.035, d.length(), 5, 1, true), new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)), C(0xa00c1c)); } };
    const run = (pts) => pts.forEach(([x, z], i) => { post(x, z); if (i) rope(pts[i - 1][0], pts[i - 1][1], x, z); });
    run([[V.x1, 560.4], [V.x1, 561.6]]); run([[V.x1, 563.8], [V.x1, V.z1]]); run([[V.x1, V.z1], [-990.6, V.z1], [-993.4, V.z1], [-996.2, V.z1], [-999, V.z1]]);
    const [tx, tz] = V.table, top = Y + V.h + 0.86;
    S.add(new THREE.CylinderGeometry(1, 0.96, 0.12, 20), at(tx, top - 0.06, tz, 0, 0, 0, 1.15, 1, 0.75), WOOD);
    S.add(new THREE.CylinderGeometry(1, 1, 0.01, 20), at(tx, top, tz, 0, 0, 0, 1.02, 1, 0.64), C(0x0e5a35));
    S.add(new THREE.TorusGeometry(1, 0.05, 4, 20), at(tx, top, tz, 0, Math.PI / 2, 0, 1.12, 0.73, 1.4), LEATHER);
    S.cyl(tx, tz, Y + V.h, top - 0.1, 0.4, 0.18, GOLD, { seg: 8 });
    for (let i = 0; i < 8; i++) chips(tx - 0.55 + hash(i, 3) * 1.0, top, tz - 0.3 + hash(3, i) * 0.5, 3, i);
    drink(tx - 0.85, top, tz + 0.2, 0); drink(tx + 0.8, top, tz - 0.15, 1); card(tx, top + 0.01, tz); card(tx + 0.1, top + 0.012, tz);
    sign('vip', (V.x0 + V.x1) / 2, Y + 3.2, z0 + 0.06, 0, 4.2, 0.92);
    chandelier(tx, Y + 4.3, tz, 0.85, 2, low ? 12 : 20);
    for (const x of [V.x0 + 0.9, V.x1 - 0.9]) { S.cyl(x, z0 + 0.6, Y + V.h, Y + 0.8, 0.28, 0.36, GOLD, { seg: 8 }); S.add(new THREE.ConeGeometry(0.5, 1.3, 7), at(x, Y + 1.45, z0 + 0.6), C(0x1f7a35)); }
  }

  // ---- the cashier's cage ------------------------------------------------------------------------------------------
  {
    const { x0: a, x1: b, z0: cz } = CG;
    S.box([a, Y, cz], [b, Y + 1.1, cz + 0.8], MARBLE, { step: 1.2, faces: '+x-x+z-z' });
    for (let x = a + 0.4; x < b; x += 1.25) S.box([x, Y + 0.16, cz - 0.02], [x + 0.6, Y + 0.92, cz], WOOD, { faces: '-z' });
    for (const y of [0.1, 0.98]) S.box([a, Y + y, cz - 0.025], [b, Y + y + 0.04, cz], GOLD, { faces: '-z', step: 4 });
    S.box([a - 0.06, Y + 1.1, cz - 0.1], [b + 0.06, Y + 1.18, cz + 0.88], GOLD, { step: 1.5 });
    const windows = [-977.5, -972, -966.5];
    for (let x = a; x <= b + 0.01; x += 0.22) {
      const gap = windows.some((w) => Math.abs(x - w) < 0.75);
      S.cyl(x, cz + 0.4, Y + (gap ? 1.85 : 1.18), Y + 2.85, 0.018, 0.018, BRASS, { seg: 4, cap: false });
    }
    for (const w of windows) {
      for (const s of [-0.78, 0.78]) S.box([w + s - 0.05, Y + 1.18, cz + 0.33], [w + s + 0.05, Y + 2.85, cz + 0.47], GOLD);
      S.box([w - 0.8, Y + 1.82, cz + 0.34], [w + 0.8, Y + 1.9, cz + 0.46], GOLD);
      S.box([w - 0.45, Y + 1.18, cz + 0.45], [w + 0.45, Y + 1.22, cz + 0.8], STEEL); // the cash tray
      for (let i = 0; i < 4; i++) S.box([w - 0.38 + i * 0.2, Y + 1.22, cz + 0.5], [w - 0.24 + i * 0.2, Y + 1.25 + (i % 3) * 0.03, cz + 0.76], [C(0x2a8a5a), C(0xc8702a), C(0x8a3a8a), C(0xd0b030)][i]);
      chips(w + 0.55, Y + 1.18, cz + 0.12, 6, Math.round(w));
      glow(w, Y + 2.25, cz + 0.55, 1.8, 1.3, [0.25, 0.17, 0.06], false);
    }
    S.box([a, Y + 2.85, cz + 0.28], [b, Y + 3.15, cz + 0.52], GOLD, { step: 1.5 });
    sign('cashier', -972, Y + 3.0, cz + 0.26, Math.PI, 2.0, 0.44);
    sign('house', -972, Y + 4.95, z1 - 0.06, Math.PI, 7.2, 1.12);
    // the back wall: safety deposit boxes (one of them a little brighter: forty-one) and the round vault door
    S.box([a, Y, z1 - 0.06], [b, Y + 3.0, z1 - 0.02], C(0x2a2018), { faces: '-z', step: 1.5 });
    for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) {
      const x = -970.4 + i * 0.6, y = Y + 0.4 + j * 0.5, hot = i === 8 && j === 2;
      S.box([x, y, z1 - 0.16], [x + 0.54, y + 0.44, z1 - 0.06], hot ? [0.9, 0.7, 0.3] : STEEL, { faces: '-z+y', emit: hot });
      S.box([x + 0.23, y + 0.18, z1 - 0.18], [x + 0.31, y + 0.26, z1 - 0.16], GOLD, { faces: '-z' });
    }
    // Decorative workbench trim and colourful film-prop money bundles, all on the
    // existing wall footprint: no navigation, collision, marker, or interactive changes.
    S.box([-970.3, Y + 0.24, z1 - 0.44], [-963.6, Y + 0.31, z1 - 0.10], BLACK);
    S.box([-970.3, Y + 0.31, z1 - 0.43], [-963.6, Y + 0.38, z1 - 0.10], STEEL);
    for (let i = 0; i < 13; i++) {
      const bx = -968.15 + (i % 7) * 0.24, bz = z1 - 0.34 + Math.floor(i / 7) * 0.115;
      const h = .04 + (i % 3) * .035, tone = [C(0x68a58a), C(0xb582bb), C(0x729fb9)][i % 3];
      S.box([bx, Y + .38, bz], [bx + .18, Y + .38 + h, bz + .09], tone);
      S.box([bx + .07, Y + .38 + h, bz - .002], [bx + .111, Y + .385 + h, bz + .092], WHITE);
    }
    // Shallow high wall shelf, neutral office binders and labelled drawers give
    // the film set some lived-in detail without occupying walking space.
    S.box([-980.3, Y + 2.45, z1 - 0.36], [-977.5, Y + 2.51, z1 - 0.03], WOOD);
    for (let i = 0; i < 11; i++) {
      const x = -980.18 + i * 0.22, h = 0.32 + .04 * (i % 3);
      S.box([x, Y + 2.51, z1 - .23], [x + .16, Y + 2.51 + h, z1 - .05], [BLACK, C(0x55656c), C(0x61432f)][i % 3]);
      S.box([x + .025, Y + 2.63, z1 - .235], [x + .135, Y + 2.69, z1 - .23], CREAM);
    }
    for (const x of [-970, -964.1]) {
      S.box([x, Y + .38, z1 - .42], [x + .29, Y + .58, z1 - .12], WOOD);
      S.box([x + .02, Y + .46, z1 - .43], [x + .27, Y + .50, z1 - .42], CREAM);
    }
    S.add(new THREE.CylinderGeometry(1.05, 1.05, 0.18, 20), at(-976, Y + 1.35, z1 - 0.14, 0, Math.PI / 2), STEEL);
    S.add(new THREE.TorusGeometry(1.1, 0.1, 5, 22), at(-976, Y + 1.35, z1 - 0.2), GOLD);
    for (let k = 0; k < 3; k++) S.add(new THREE.BoxGeometry(0.95, 0.07, 0.07), at(-976, Y + 1.35, z1 - 0.3, 0, 0, k * Math.PI / 3), GOLD);
    // the side of the cage and the heavy door: posts, lintel, and the leaf that never quite shuts
    for (let z = cz + 0.12; z < 593.2; z += 0.2) S.cyl(-962, z, Y + 1.18, Y + 2.85, 0.018, 0.018, BRASS, { seg: 4, cap: false });
    for (const z of [593.2, 595.75]) S.box([-962.14, Y, z - 0.14], [-961.86, Y + 2.85, z + 0.1], STEEL, { step: 1.5 });
    S.box([-962.14, Y + 2.6, 593.2], [-961.86, Y + 2.85, 595.75], STEEL, { step: 1.5 });
    anim('keypad', new THREE.BoxGeometry(0.04, 0.3, 0.2), at(-961.83, Y + 1.4, 593.05), [0.15, 1.4, 0.3], 0);
    for (let x = -980.5; x < -972; x += 1.4) S.box([x, Y, z1 - 0.5], [x + 0.9, Y + 0.22, z1 - 0.1], C(0x8a6a3a));
  }

  // ---- the staff corridor and kitchen --------------------------------------------------------------------------------
  {
    const wall = C(0xb9c0b4), h = 2.5;
    const w = (a, b) => { S.box([a[0], Y, a[1]], [b[0], Y + h, b[1]], wall, { step: 1.3 }); S.box([a[0] - 0.02, Y + h, a[1] - 0.02], [b[0] + 0.02, Y + h + 0.06, b[1] + 0.02], GOLD); };
    w([K.x0, K.z0 - 0.2], [K.x1 + 0.1, K.z0]); w([K.x0 - 0.2, K.z0 - 0.2], [K.x0, z1]);
    for (const x of [K.x1, K.div]) { w([x - 0.1, K.z0], [x + 0.1, 593.3]); w([x - 0.1, 595.4], [x + 0.1, z1]); S.box([x - 0.12, Y + 2.3, 593.3], [x + 0.12, Y + 2.56, 595.4], GOLD); }
    sign('staff', K.x1 + 0.13, Y + 2.43, 594.35, Math.PI / 2, 1.2, 0.3);
    sign('staff', -988.8, Y + 1.8, K.z0 - 0.22, Math.PI, 1.8, 0.45);
    for (let x = K.x0, i = 0; x < K.x1 - 0.1; x += 0.8, i++) for (let z = K.z0, j = 0; z < z1 - 0.1; z += 0.8, j++) S.box([x, Y, z], [x + 0.8, Y + 0.02, z + 0.8], (i + j) % 2 ? C(0xd8d8d0) : C(0x55605c), { faces: '+y' });
    // corridor: lockers, a mop and bucket
    for (let i = 0; i < 3; i++) S.box([-984.8 + i * 0.6, Y, 595.55], [-984.26 + i * 0.6, Y + 1.9, z1], i % 2 ? C(0x5a7a8a) : C(0x4a6a7a));
    S.cyl(-982.6, 592.4, Y, Y + 0.35, 0.18, 0.22, C(0xd0b030)); S.add(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 5), at(-982.5, Y + 0.85, 592.3, 0, 0.12, -0.15), WOOD);
    // steel benches, a sink, pots, a board with half a sandwich, shelves
    S.box([-990.4, Y + 0.84, 595.25], [-986.4, Y + 0.92, z1], STEEL, { step: 0.8 });
    for (let x = -990.3; x <= -986.5; x += 1.25) S.box([x, Y, 595.3], [x + 0.08, Y + 0.84, 595.38], STEEL);
    S.box([-990.4, Y + 0.3, 595.3], [-986.4, Y + 0.34, z1], STEEL);
    S.box([-990.4, Y + 0.92, z1 - 0.05], [-986.4, Y + 1.5, z1 - 0.01], STEEL, { faces: '-z', step: 0.8 });
    for (const [x, r, hh] of [[-990, 0.2, 0.3], [-989.4, 0.15, 0.22], [-986.9, 0.22, 0.36]]) S.cyl(x, 595.6, Y + 0.92, Y + 0.92 + hh, r, r, STEEL, { seg: 9 });
    S.box([-988.6, Y + 0.92, 595.35], [-987.9, Y + 0.95, 595.75], C(0xc89a5a)); S.box([-988.4, Y + 0.95, 595.45], [-988.15, Y + 1.01, 595.65], C(0xe0c080));
    S.box([-990.3, Y + 1.75, z1 - 0.35], [-986.5, Y + 1.8, z1], STEEL);
    for (let i = 0; i < 9; i++) S.cyl(-990 + i * 0.4, 595.82, Y + 1.8, Y + 2.0, 0.1, 0.1, [WHITE, CREAM, C(0x2a6a9a)][i % 3], { seg: 7 });
    S.box([-990.4, Y + 2.2, z1 - 0.08], [-986.4, Y + 2.28, z1 - 0.01], [1.7, 1.8, 1.9], { emit: true, faces: '-z-y+y' });
    // the fridge (its door is a mesh of its own, below): a white shell, shelves, and THE ham
    const { x: fx1, z: fz } = E.fridge;
    S.box([fx1 - 0.45, Y, fz - 0.55], [fx1 - 0.37, Y + 2.0, fz + 0.55], WHITE);
    for (const s of [-1, 1]) S.box([fx1 - 0.45, Y, fz + s * 0.55 - 0.04], [fx1 + 0.3, Y + 2.0, fz + s * 0.55 + 0.04], WHITE);
    for (const y of [0, 1.94]) S.box([fx1 - 0.45, Y + y, fz - 0.55], [fx1 + 0.3, Y + y + 0.08, fz + 0.55], WHITE);
    S.box([fx1 - 0.37, Y + 0.08, fz - 0.51], [fx1 - 0.36, Y + 1.94, fz + 0.51], [0.75, 0.95, 1.1], { emit: true, faces: '+x' });
    for (const y of [0.55, 1.05, 1.55]) S.box([fx1 - 0.37, Y + y, fz - 0.51], [fx1 + 0.22, Y + y + 0.02, fz + 0.51], STEEL);
    S.add(new THREE.SphereGeometry(1, 10, 7), at(fx1, Y + 1.24, fz - 0.05, 0.3, 0, 0, 0.23, 0.18, 0.3), [1.0, 0.3, 0.26], true);
    S.add(new THREE.SphereGeometry(1, 8, 5), at(fx1 + 0.02, Y + 1.25, fz + 0.2, 0, 0, 0, 0.16, 0.12, 0.12), [0.55, 0.22, 0.07], true);
    S.add(new THREE.CylinderGeometry(0.035, 0.045, 0.18, 6), at(fx1 + 0.04, Y + 1.27, fz + 0.36, 0, Math.PI / 2), [1.3, 1.25, 1.1], true);
    for (let i = 0; i < 4; i++) S.cyl(fx1 - 0.05, fz - 0.35 + i * 0.22, Y + 0.57, Y + 0.85, 0.06, 0.06, [[1.2, 1.2, 1.2], [1.3, 0.6, 0.1], [0.2, 0.9, 0.4], [1.2, 0.2, 0.2]][i], { emit: true, seg: 6 });
  }

  // ---- the Lucky Wheel's stand ---------------------------------------------------------------------------------------
  S.box([WH.x - 1.4, Y, WH.z - 0.7], [WH.x + 1.4, Y + 0.55, z1 - 0.1], WOOD, { step: 1 });
  S.box([WH.x - 1.45, Y + 0.55, WH.z - 0.75], [WH.x + 1.45, Y + 0.65, z1 - 0.05], GOLD, { step: 1 });
  S.box([WH.x - 0.12, Y + 0.65, WH.z - 0.2], [WH.x + 0.12, Y + WH.y, WH.z + 0.05], GOLD);
  sign('wheel', WH.x, Y + WH.y + WH.r + 0.7, WH.z - 0.5, Math.PI, 3, 0.66);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; anim('chase', new THREE.OctahedronGeometry(0.07), at(WH.x + Math.cos(a) * (WH.r + 0.18), Y + WH.y + Math.sin(a) * (WH.r + 0.18), WH.z - 0.45), [1.7, 1.3, 0.5], i); }

  // ---- alarm beacons (dark until it goes) -----------------------------------------------------------------------------
  for (const [x, y, z] of [[-972, 4.2, 560.12], [-986, 3.6, 564.06], [-958, 3.6, 564.06], [-975, 3.27, 592.6], [-999.86, 3.6, 578], [-944.14, 3.6, 578], [-976.5, 3.6, 574.56], [-967.5, 3.6, 574.56]]) {
    S.cyl(x, z, Y + y - 0.15, Y + y - 0.04, 0.07, 0.14, BRASS, { seg: 6 });
    anim('beacon', new THREE.SphereGeometry(0.12, 6, 4), at(x, Y + y, z), [0.55, 0.3, 0.12], x + z);
  }

  // ---- into meshes -------------------------------------------------------------------------------------------------
  const tinted = []; // materials that go red in the alarm: [material, base multiplier]
  const basic = (name, geo, params, mul = 1, tint = true) => {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, ...params });
    m.color.setScalar(mul);
    if (tint) tinted.push([m, mul]);
    const mesh = new THREE.Mesh(geo, m);
    mesh.name = name; mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  basic('solid', S.geometry(), { vertexColors: true, side: THREE.DoubleSide }, 1.15);
  const uvWorld = (geo, s) => { const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / s, p.getZ(i) / s); return geo; };
  const ct = carpetTexture(), mt = marbleTexture(), gt = glowTexture(), wt = wheelTexture(); owned.push(ct, mt, gt, wt);
  basic('carpet', uvWorld(carpet.geometry(true), 2.4), { vertexColors: true, map: ct }, 1.25);
  basic('marble', uvWorld(marble.geometry(true), 3.2), { vertexColors: true, map: mt }, 1.35);
  for (const [kind, make] of [['blackjack', feltBlackjack], ['roulette', feltRoulette], ['baccarat', feltBaccarat]]) {
    const b = baker(null), t = make(); owned.push(t);
    for (const [x, y, z, w, d] of felts[kind]) b.add(new THREE.PlaneGeometry(w, d), at(x, y, z, 0, -Math.PI / 2, Math.PI), [1, 1, 1], true);
    // (rotation order: flat, then turned to face the dealer's side as before)
    basic('felt-' + kind, b.geometry(true), { map: t, alphaTest: 0.5 }, 1.05);
  }
  const signMesh = basic('signs', signs.geometry(true), { map: atlas, vertexColors: true, side: THREE.FrontSide }, 1, false);
  const fxMesh = basic('lamps', fx.geometry(), { vertexColors: true, side: THREE.DoubleSide }, 1, false);
  const glowMesh = basic('glows', glows.geometry(true), { map: gt, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }, 1, false);
  glowMesh.renderOrder = 3;

  // the roulette rotors: a wheel of pockets, instanced
  const rb = baker(null);
  for (let i = 0; i < 24; i++) rb.add(new THREE.RingGeometry(0.2, 0.47, 1, 1, (i / 24) * Math.PI * 2, Math.PI / 12), at(0, 0, 0, 0, -Math.PI / 2), i === 0 ? C(0x1f8a4c) : i % 2 ? C(0xb3171d) : C(0x111111), true);
  rb.add(new THREE.ConeGeometry(0.2, 0.09, 12), at(0, 0.045, 0), WOOD.map((v) => v * 3), true);
  for (let i = 0; i < 4; i++) rb.add(new THREE.BoxGeometry(0.36, 0.025, 0.025), at(0, 0.11, 0, i * Math.PI / 4), GOLD, true);
  const rotorMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const rotors = new THREE.InstancedMesh(rb.geometry(), rotorMat, rotorAt.length);
  rotors.name = 'rotors'; rotors.frustumCulled = false; group.add(rotors); tinted.push([rotorMat, 1]);

  // the Lucky Wheel: the disc and its rim turn and point
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(WH.x, Y + WH.y, WH.z - 0.3); wheelGroup.rotation.y = Math.PI;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(WH.r, 40), new THREE.MeshBasicNodeMaterial({ map: wt, fog: false }));
  disc.position.z = 0.02; disc.name = 'wheel'; disc.frustumCulled = false;
  const wb = baker(null);
  wb.add(new THREE.TorusGeometry(WH.r + 0.05, 0.09, 5, 40), at(0, 0, 0), GOLD, true);
  wb.add(new THREE.CylinderGeometry(WH.r + 0.1, WH.r + 0.1, 0.1, 24), at(0, 0, -0.1, 0, Math.PI / 2), BLACK, true);
  wb.add(new THREE.ConeGeometry(0.14, 0.34, 3), at(0, WH.r + 0.07, 0.13, 0, Math.PI), [0.9, 0.05, 0.06], true);
  const rim = new THREE.Mesh(wb.geometry(), new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
  rim.name = 'wheelRim'; rim.frustumCulled = false;
  wheelGroup.add(disc, rim);
  group.add(wheelGroup);

  // the cage's heavy door: from its hinge on the south post, along -z. It stands a hand's width open, gives way to whoever
  // comes to it, and swings back, never quite shut
  const hd = baker(null);
  hd.box([-0.06, 0.03, -2.25], [0.06, 2.55, 0], [0.08, 0.09, 0.12], { emit: true });
  for (const y of [0.5, 1.25, 2.1]) hd.box([-0.085, y, -2.15], [0.085, y + 0.1, -0.1], [0.85, 0.62, 0.2], { emit: true });
  for (const s of [-1, 1]) hd.add(new THREE.TorusGeometry(0.2, 0.03, 4, 12), at(s * 0.1, 1.65, -1.75, Math.PI / 2), [0.95, 0.72, 0.25], true);
  const heavy = basic('heavyDoor', hd.geometry(), { vertexColors: true }, 1);
  heavy.position.set(E.cageDoor.x, Y, E.cageDoor.z);

  // the cage's shutter (up, out of sight, until the alarm) and the fridge's door
  const sh = baker(null);
  for (let i = 0; i < 9; i++) sh.box([CG.x0, i * 0.19, CG.z0 + 0.16], [CG.x1, i * 0.19 + 0.17, CG.z0 + 0.22], i % 2 ? [0.3, 0.31, 0.33] : [0.45, 0.46, 0.48], { emit: true, faces: '-z' });
  const shutter = basic('shutter', sh.geometry(), { vertexColors: true }, 1);
  const fd = baker(null);
  fd.box([0, 0.02, 0], [0.09, 1.98, 1.1], [0.82, 0.84, 0.85], { emit: true });
  fd.box([0.09, 0.9, 0.95], [0.14, 1.5, 1.01], [0.35, 0.37, 0.4], { emit: true });
  fd.box([0.095, 1.45, 0.25], [0.1, 1.7, 0.55], [0.9, 0.75, 0.2], { emit: true, faces: '+x' });
  const fridge = basic('fridgeDoor', fd.geometry(), { vertexColors: true }, 1);
  fridge.position.set(E.fridge.x + 0.3, Y, E.fridge.z - 0.55);

  // ---- moving --------------------------------------------------------------------------------------------------------
  const fxPos = fxMesh.geometry.attributes.position, fxCol = fxMesh.geometry.attributes.color;
  const basePos = fxPos.array.slice();
  const sUv = signMesh.geometry.attributes.uv, sCol = signMesh.geometry.attributes.color;
  fxPos.setUsage(THREE.DynamicDrawUsage); fxCol.setUsage(THREE.DynamicDrawUsage); sCol.setUsage(THREE.DynamicDrawUsage);
  const setCol = (attr, from, n, r, g, b) => { const a = attr.array; for (let i = from * 3, e = (from + n) * 3; i < e; i += 3) { a[i] = r; a[i + 1] = g; a[i + 2] = b; } };
  let tick = 0, shut = 0, door = 0, ajar = 0.33, alarm = false, spin = 0, angle = 0;

  function update(dt, clock, { player, jackpot = -1, spinBoost = 0 } = {}) {
    angle += dt * (0.5 + spinBoost * 9);
    rotorAt.forEach(([x, y, z], i) => rotors.setMatrixAt(i, _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, angle + i, 0)), _s.set(1, 1, 1))));
    rotors.instanceMatrix.needsUpdate = true;
    // the fridge opens when someone is at it; the shutter drops in the alarm
    const near = player && Math.hypot(player.x - E.fridge.x, player.z - E.fridge.z) < 2.6;
    door += ((near ? 1 : 0) - door) * Math.min(1, dt * 4);
    fridge.rotation.y = -door * 1.75;
    const push = player && Math.hypot(player.x - E.cageDoor.x, player.z - 594.4) < 2.4;
    const to = push ? (player.x < E.cageDoor.x ? -1.45 : 1.45) : (Math.sign(ajar) || 1) * (0.33 + Math.sin(clock * 1.3) * 0.05);
    ajar += (to - ajar) * Math.min(1, dt * (push ? 5 : 1.2));
    heavy.rotation.y = ajar; // (positive: towards the cashiers' side, away from someone outside it)
    shut += ((alarm ? 1 : 0) - shut) * Math.min(1, dt * 2.5);
    shutter.position.set(0, Y + 2.85 - shut * 1.66, 0);
    shutter.scale.y = Math.max(0.05, shut * 0.97);
    const red = alarm ? 0.5 + 0.5 * Math.sin(clock * 8) : 0;
    for (const [m, k] of tinted) {
      if (alarm) m.color.setRGB(k * (0.45 + red * 0.85), k * 0.22 * (1 - red * 0.5), k * 0.22 * (1 - red * 0.5));
      else m.color.setScalar(k);
    }
    glowMesh.material.color.setRGB(alarm ? 0.3 + red : 1, alarm ? 0.08 : 1, alarm ? 0.08 : 1);
    tick += dt;
    if (tick < 0.09) return; // the lamps change about ten times a second: enough, and cheap
    tick = 0;
    spin++;
    const fp = fxPos.array;
    for (const p of parts) {
      let k = 1;
      if (p.kind === 'crystal') k = 0.8 + 0.35 * Math.max(0, Math.sin(clock * 3 + p.k * 1.7));
      else if (p.kind === 'topper') k = p.k === jackpot ? (spin % 2 ? 2.2 : 0.2) : 0.35 + 0.65 * (((spin >> 2) + p.k) % 4 === 0 ? 1 : 0.35);
      else if (p.kind === 'chase') k = (p.k + spin) % 4 === 0 ? 1.3 : 0.35;
      else if (p.kind === 'water') k = 0.85 + 0.3 * Math.sin(clock * 4 + p.k);
      else if (p.kind === 'keypad') k = alarm ? (spin % 2) : 1;
      let r = p.base[0] * k, g = p.base[1] * k, b = p.base[2] * k;
      if (p.kind === 'keypad' && alarm) { r = 2 * k; g = 0; b = 0; }
      if (p.kind === 'beacon') { const on = alarm && (spin + Math.round(p.k)) % 4 < 2; if (alarm) { r = on ? 3 : 0.3; g = b = 0.02; } }
      else if (alarm) { r *= 0.5; g *= 0.25; b *= 0.25; }
      setCol(fxCol, p.from, p.n, r, g, b);
      if (p.kind === 'flame' || p.kind === 'jet') { // taller and shorter from the bottom
        let y0 = Infinity;
        for (let i = p.from; i < p.from + p.n; i++) y0 = Math.min(y0, basePos[i * 3 + 1]);
        const s = 0.8 + 0.25 * Math.sin(clock * (p.kind === 'flame' ? 11 : 5) + p.k * 2.4) + (p.kind === 'flame' ? (Math.random() - 0.5) * 0.3 : 0);
        for (let i = p.from; i < p.from + p.n; i++) fp[i * 3 + 1] = y0 + (basePos[i * 3 + 1] - y0) * s;
      }
    }
    fxPos.needsUpdate = fxCol.needsUpdate = true;
    // the pokies' screens: each flickers on its own, the winner flashes
    for (let i = 0; i < screenRanges.length; i++) {
      const s = screenRanges[i];
      const k = i === jackpot ? (spin % 2 ? 1.7 : 0.6) : 0.85 + 0.25 * (((spin >> 1) * 7 + i * 13) % 11 === 0 ? 1 : 0) + 0.08 * Math.sin(clock * 3 + i);
      setCol(sCol, s.from, 4, alarm ? k * 0.5 : k, alarm ? k * 0.15 : k, alarm ? k * 0.15 : k);
    }
    sCol.needsUpdate = true;
    void sUv;
  }

  function dispose() {
    group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); if (o.isInstancedMesh) o.dispose(); } });
    for (const t of owned) t.dispose();
    group.removeFromParent();
  }
  update(1, 0);
  return {
    group,
    wheel: disc,
    update,
    setAlarm(on) { alarm = !!on; },
    dispose,
    get fridgeOpen() { return door; },
    get shutter() { return shut; },
    get cageDoorAjar() { return Math.abs(ajar); },
    pokieCount: pokies.length
  };
}

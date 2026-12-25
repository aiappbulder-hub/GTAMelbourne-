// The freeways' look after Skyline Run's expressway (skyline/src/road.js, signs.js, patina.js), ported to TSL:
//  - createFreewayDeckMaterial(): the one lit material of js/freeways.js. Real asphalt (Poly Haven Asphalt 01, tiled
//    along the road with a second, larger sample and a low-frequency blotch so the tiling doesn't show), its normal
//    detail, darker polished wheel paths, expansion joints every 48 m, standing water in the ruts that turns to a mirror
//    as cityUniforms.uRoadWetness rises (the screen-space reflections and environment do the mirroring), concrete
//    (Poly Haven Concrete Wall 004, tri-planar) with drip streaks and rust stains on the barriers, decks and piers,
//    retro-reflective lane paint at night, and the street lamps' warm pools faked in the shader (no real lights).
//    The road's own frame comes from the `fw` vertex attribute js/freeways.js writes:
//      x lane coordinate (0 at the left edge line, 1 per lane), y metres along the way, z metres to the nearest lamp
//      (600 = no pool, e.g. the piers), w that lamp's head across the road in lane units. 999 in z = no road frame.
//  - createGantrySignAtlas() / createGantrySignMaterial(): green overhead route boards with real Melbourne destinations
//    on one canvas atlas (one texture, one draw call for every board), faintly retro-reflective at night.
// Textures: assets/skyline/world/ (copied from skyline/assets/world/, the puddle maps scaled to 1024 px). Low quality
// skips the two normal maps.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, vec4, attribute, positionWorld, normalWorld, cameraViewMatrix, texture, uv,
  abs, fract, floor, sin, dot, min, max, clamp, mix, step, smoothstep, exp, normalize, fwidth, vertexColor
} from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { QUALITY } from './quality.js';

const BASE = new URL('../assets/skyline/world/', import.meta.url).href;
const _tex = new Map();
function tex(file) {
  let t = _tex.get(file);
  if (!t) {
    t = new THREE.TextureLoader().load(BASE + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace; // (raw values: used as detail ratios around their means)
    t.anisotropy = 8;
    _tex.set(file, t);
  }
  return t;
}

const hash = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const noise = Fn(([p]) => {
  const q = vec2(p).toVar();
  const i = floor(q), f = fract(q).toVar();
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
});

// The lane lines, painted by the material on every road surface of js/freeways.js: solid edge lines and dashes between lanes
// (3 m in each 9 m), each filtered over the pixel it covers, so they thin out smoothly with distance instead of breaking
// into dots. From the road frame `fw` (above) and `lines`: x the number of lanes (0: no lines), y a lane's width in metres.
const laneLines = Fn(([fw, ln]) => {
  const x = fw.x, w = ln.y, px = max(fwidth(x).mul(w), 0.0001), py = max(fwidth(fw.y), 0.0001);
  // how much of the pixel (px wide) a stripe of half width h covers, d metres from its middle
  const cover = (d, h, p) => clamp(min(d.add(p.mul(0.5)), h).sub(max(d.sub(p.mul(0.5)), h.negate())).div(p), 0, 1);
  const edge = cover(abs(x).mul(w), float(0.08), px).add(cover(abs(x.sub(ln.x)).mul(w), float(0.08), px));
  const k = floor(x.add(0.5)), inside = step(0.5, k).mul(step(k, ln.x.sub(0.5)));
  const dash = cover(abs(fract(fw.y.div(9.0)).sub(0.5)).mul(9.0), float(1.5), py);
  return clamp(edge.add(cover(abs(x.sub(k)).mul(w), float(0.075), px).mul(inside).mul(mix(dash, float(1 / 3), smoothstep(3.0, 9.0, py)))), 0, 1).mul(step(0.5, ln.x));
});
const PAINT = vec3(0.9, 0.885, 0.84);

/** The tunnels' inside: unlit. The floor's lane lines, the walls' panel joints and the ceiling lights with their pools are
 *  painted from `fw` and `lines` (their codes: js/freeway-furniture.js) */
export function createTunnelMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  m.name = 'FreewayGlow';
  // (three multiplies colorNode by the vertex colour: everything here is a ratio to it)
  m.colorNode = Fn(() => {
    const fw = attribute('fw', 'vec4'), ln = attribute('lines', 'vec2'), al = fw.y, h = fw.z;
    // the ceiling lights: 2.6 m long, every 8 m, two rows; `pool` is their light along the tunnel, evened out far away
    const py = max(fwidth(al), 0.001), p = fract(al.div(8.0)), far = smoothstep(2.0, 7.0, py);
    const pool = mix(float(0.5).add(sin(p.mul(6.2832).add(0.31)).mul(0.5)), 0.5, far);
    const line = (d, w, px) => clamp(float(w).add(px.mul(0.5)).sub(abs(d)).div(px), 0, 1).mul(min(float(1), float(w).mul(2).div(px)));
    const isFloor = step(0.5, ln.x), isWall = step(-1.5, ln.x).mul(step(ln.x, -0.5)), isCeil = step(-2.5, ln.x).mul(step(ln.x, -1.5)), isPlain = step(ln.x, -2.5);
    const floorC = mix(vec3(1), vec3(0.6, 0.6, 0.56).div(max(vertexColor().rgb, vec3(0.01))), laneLines(fw, ln)).mul(pool.mul(0.75).add(0.7));
    // enamel panels: 3 m wide, a rail half way up, the lights' sheen towards the top
    const ph = max(fwidth(h), 0.001);
    const joint = max(line(fract(al.div(3.0)).sub(0.5).mul(3.0), 0.022, py), line(h.sub(2.4), 0.018, ph));
    const wallC = vec3(pool.mul(smoothstep(0.4, 3.6, h)).mul(0.42).add(0.66).add(smoothstep(1.0, 3.8, h).mul(0.1))).mul(float(1).sub(joint.mul(0.55)));
    // a light: its tube, and its glow on the ceiling round it
    const row = abs(abs(fw.x).sub(2.3)), px = max(fwidth(fw.x), 0.001);
    const run = clamp(float(1.3).add(py.mul(0.5)).sub(abs(p.sub(0.2)).mul(8.0)).div(py), 0, 1);
    const tube = clamp(float(0.17).add(px.mul(0.5)).sub(row).div(px), 0, 1).mul(mix(run, 0.33, far));
    const halo = exp(row.mul(row).mul(-2.2)).mul(pool);
    const ceilC = mix(vec3(0.75).add(halo.mul(1.5)), vec3(6.6, 6.5, 6.1), tube);
    const plainC = vec3(pool.mul(0.4).add(0.72));
    const other = float(1).sub(isFloor).sub(isWall).sub(isCeil).sub(isPlain);
    return vec4(floorC.mul(isFloor).add(wallC.mul(isWall)).add(ceilC.mul(isCeil)).add(plainC.mul(isPlain)).add(vec3(other)), 1);
  })();
  return m;
}

let _deck = null;
export function createFreewayDeckMaterial() {
  if (_deck) return _deck;
  const low = QUALITY === 'low';
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  mat.name = 'FreewayDeck';
  const tarmac = tex('asphalt.jpg'), cement = tex('concrete.jpg'), puddles = tex('wet-puddles-roughness.jpg');
  const fineN = low ? null : tex('asphalt-n.jpg'), waterN = low ? null : tex('wet-puddles-normal.jpg');

  const fw = attribute('fw', 'vec4');
  const vc0 = vertexColor(), line = laneLines(fw, attribute('lines', 'vec2')).toVar();
  const vc = mix(vc0.rgb, PAINT, line).toVar();
  const wp = positionWorld;
  const n = normalWorld;
  const night = smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow);
  const wet = cityUniforms.uRoadWetness;
  const film = smoothstep(0.2, 0.8, wet);

  // what a vertex is, from its colour (js/freeways.js C): asphalt (0.25 grey), lane paint (0.9), steel poles (bluish), concrete
  const maxc = max(vc0.r, max(vc0.g, vc0.b)); // (`line`: how much of the pixel is a painted lane line)
  const isAsphalt = smoothstep(0.34, 0.29, maxc).mul(float(1).sub(line)).toVar();
  const isPaint = max(smoothstep(0.8, 0.86, vc0.r), line).toVar();
  const isMetal = smoothstep(0.02, 0.04, vc0.b.sub(vc0.r)).mul(float(1).sub(isAsphalt)).mul(float(1).sub(line)).toVar();
  const isConcrete = clamp(float(1).sub(isAsphalt).sub(isPaint).sub(isMetal), 0, 1).toVar();
  const hasFrame = step(fw.z, 900.0).toVar();
  const lane = fw.x, along = fw.y;
  // road-aligned texture coordinates in metres (lanes ~3.6 m), world xz where there is no road frame
  const st = mix(wp.xz, vec2(lane.mul(3.6), along), hasFrame).toVar();
  const lf = fract(lane);
  // the polished wheel paths (two per lane) and the oil stripe between them
  const wheel = exp(abs(lf.sub(0.5)).sub(0.235).div(0.085).pow(2).negate()).mul(hasFrame).mul(isAsphalt).toVar();
  const oil = exp(lf.sub(0.5).div(0.07).pow(2).negate()).mul(hasFrame).mul(isAsphalt);

  // --- wet: puddles in the low spots, deeper along the ruts -----------------------------------------------------------
  const depth = texture(puddles, wp.xz.mul(0.071)).r;
  const thr = mix(float(-0.05), float(0.24), smoothstep(0.1, 1.0, wet));
  const puddle = smoothstep(thr.add(0.06), thr.sub(0.06), depth.sub(wheel.mul(0.12))).mul(isAsphalt.add(isPaint.mul(0.6)))
    .mul(smoothstep(0.6, 0.9, n.y)).mul(step(0.1, wet)).toVar();

  // --- albedo ratio -----------------------------------------------------------------------------------------------------
  const ratio = Fn(() => {
    const g1 = texture(tarmac, st.mul(0.1875)).g; // 5.3 m tile
    const g2 = texture(tarmac, st.mul(0.043).add(0.23)).r; // 23 m tile
    const blot = texture(cement, wp.xz.mul(0.0045)).r; // 220 m blotches
    const pour = noise(wp.xz.mul(0.011)); // ~90 m resurfacing patches
    let a = float(1.0).add(g1.sub(0.313).mul(6.0)).add(g2.sub(0.349).mul(3.0)).add(blot.sub(0.462).mul(5.0)).add(pour.sub(0.5).mul(0.22));
    if (fineN) a = a.add(dot(texture(fineN, st.mul(0.375)).rg.sub(0.5), vec2(0.41, 0.62)).mul(0.45));
    // expansion joints every 48 m (dark, a sliver of steel)
    const jd = abs(fract(along.div(48.0).add(0.5)).sub(0.5)).mul(48.0);
    const joint = float(1).sub(smoothstep(0.05, max(float(0.051), float(0.05).add(fwidth(along).mul(1.2))), jd)).mul(hasFrame);
    const asphalt = a.mul(float(0.5)).mul(float(1).sub(wheel.mul(0.16)).sub(oil.mul(0.07))).mul(float(1).sub(joint.mul(0.55)));
    // lane paint: worn a little with the grain
    const paint = clamp(float(0.86).add(g1.sub(0.313).mul(2.5)), 0.6, 1.05);
    // concrete: tri-planar, with drip streaks and rust below the joints
    const ay = abs(n.y);
    const side = mix(wp.xy, wp.zy, step(abs(n.z), abs(n.x)));
    const stc = mix(side, wp.xz, step(0.68, ay));
    const cg = texture(cement, stc.mul(0.245)).r;
    const c2 = texture(cement, stc.mul(0.031).add(0.4)).r;
    const vert = float(1).sub(ay);
    const drip = smoothstep(0.5, 0.85, noise(vec2(side.x.mul(2.3), wp.y.mul(0.07)))).mul(vert);
    const grime = noise(vec2(side.x.mul(0.21), wp.y.mul(0.35)).add(17.0));
    const conc = float(0.86).add(cg.sub(0.462).mul(7.0)).add(c2.sub(0.462).mul(4.0)).mul(float(1).sub(drip.mul(0.3)))
      .mul(float(0.9).add(grime.mul(0.2)));
    const metal = float(0.9).add(cg.sub(0.462).mul(2.0));
    const k = asphalt.mul(isAsphalt).add(paint.mul(isPaint)).add(conc.mul(isConcrete)).add(metal.mul(isMetal));
    // rust staining from the drips on concrete (warm tint)
    const rust = drip.mul(smoothstep(0.6, 0.85, grime)).mul(isConcrete).mul(0.45);
    const tint = mix(vec3(1.0), vec3(0.86, 0.62, 0.44), rust).mul(mix(vec3(1.0), vec3(1.0, 0.95, 0.88), isAsphalt));
    // wet: darker, puddles darker still (their brightness comes from the reflection)
    const wetK = mix(float(1), float(0.66), film.mul(float(1).sub(isMetal))).mul(mix(float(1), float(0.4), puddle));
    return tint.mul(k).mul(wetK);
  })().toVar();
  mat.colorNode = vec4(vc.div(max(vc0.rgb, vec3(0.01))).mul(ratio), 1.0); // (three multiplies by the vertex colour)

  mat.roughnessNode = Fn(() => {
    const dry = isAsphalt.mul(float(0.9).sub(wheel.mul(0.14))).add(isPaint.mul(0.62)).add(isConcrete.mul(0.88)).add(isMetal.mul(0.5));
    const damp = mix(dry, dry.mul(0.55), film);
    return mix(damp, float(0.035), puddle);
  })();

  if (!low) {
    mat.normalNode = Fn(() => {
      const up = smoothstep(0.6, 0.85, n.y);
      const g = texture(fineN, st.mul(0.375)).rg.sub(0.5).mul(0.55).mul(float(1).sub(puddle)).mul(isAsphalt.add(isPaint.mul(0.5)));
      const w = texture(waterN, wp.xz.mul(0.125)).rg.sub(0.5).mul(0.06).mul(puddle);
      const d = g.add(w).mul(up);
      const nw = normalize(n.add(vec3(d.x, 0.0, d.y)));
      return normalize(cameraViewMatrix.mul(vec4(nw, 0.0)).xyz);
    })();
  }

  // --- night: the lamps' pools, a sodium wash, and retro-reflective paint -----------------------------------------------
  mat.emissiveNode = Fn(() => {
    const albedo = vc.mul(ratio);
    const lampCol = vec3(1.0, 0.66, 0.34);
    const dx = lane.sub(fw.w).mul(3.6);
    const pool = exp(fw.z.div(11.0).pow(2).add(dx.div(8.0).pow(2)).negate()).mul(hasFrame).mul(smoothstep(-0.3, 0.25, n.y));
    const lit = pool.mul(7.0).add(0.05); // (a faint wash between the lamps)
    const glint = puddle.mul(pool).mul(1.2).add(film.mul(pool).mul(0.12)); // the pools' sheen on wet asphalt
    const paintGlow = isPaint.mul(float(0.08).add(pool.mul(0.25)));
    return albedo.mul(lampCol).mul(lit).add(lampCol.mul(glint)).add(vec3(1.0, 0.97, 0.9).mul(paintGlow)).mul(night);
  })();
  _deck = mat;
  return mat;
}

// --- Overhead gantry signs ----------------------------------------------------------------------------------------------
// Atlas: 2 columns x 4 rows of 1024 x 320 px boards on a dark grey ground (the boards' backs and edges sample its corner)
export const SIGN_COLS = 2, SIGN_ROWS = 4, SIGN_W = 1024, SIGN_H = 320;
export const SIGNS = [
  { route: 'M1', lines: ['WEST GATE FWY', 'GEELONG'] },
  { route: 'M2', lines: ['TULLAMARINE', 'AIRPORT'] },
  { route: '', lines: ['CITY', 'DOCKLANDS'] },
  { route: 'M1', lines: ['BURNLEY TUNNEL', 'MONASH FWY'] },
  { route: '', lines: ['DOMAIN TUNNEL', 'SOUTHBANK'] },
  { route: '', lines: ['PORT MELBOURNE', 'EXIT 1 km'], exit: true },
  { route: 'M1', lines: ['WEST GATE BRIDGE', 'WERRIBEE'] },
  { route: '', lines: ['CITY', 'FLINDERS ST'], exit: true }
];
// uv rectangle [u0, v0, u1, v1] of board k (v up, canvas rows from the top)
export function signRect(k) {
  const W = SIGN_COLS * SIGN_W, H = SIGN_ROWS * SIGN_H + 16;
  const c = k % SIGN_COLS, r = Math.floor(k / SIGN_COLS);
  const x0 = c * SIGN_W + 6, y0 = 16 + r * SIGN_H + 6, x1 = (c + 1) * SIGN_W - 6, y1 = 16 + (r + 1) * SIGN_H - 6;
  return [x0 / W, 1 - y1 / H, x1 / W, 1 - y0 / H];
}
export const SIGN_BACK_UV = [2 / (SIGN_COLS * SIGN_W), 1 - 4 / (SIGN_ROWS * SIGN_H + 16)];

let _signMat = null;
export function createGantrySignMaterial() {
  if (_signMat) return _signMat;
  const W = SIGN_COLS * SIGN_W, H = SIGN_ROWS * SIGN_H + 16;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { alpha: false });
  c.fillStyle = '#3b3e41'; c.fillRect(0, 0, W, H);
  const white = '#f4f8f2';
  SIGNS.forEach((s, k) => {
    const col = k % SIGN_COLS, row = Math.floor(k / SIGN_COLS);
    const x = col * SIGN_W + 6, y = 16 + row * SIGN_H + 6, w = SIGN_W - 12, h = SIGN_H - 12;
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#1c7a4c'); g.addColorStop(0.5, '#0f6a3e'); g.addColorStop(1, '#0a5a33');
    c.fillStyle = g; c.fillRect(x, y, w, h);
    c.strokeStyle = white; c.lineWidth = 7;
    c.beginPath(); c.roundRect(x + 14, y + 14, w - 28, h - 28, 18); c.stroke();
    c.textBaseline = 'middle'; c.textAlign = 'left';
    let tx = x + 50;
    if (s.route) {
      // Victorian alphanumeric route marker: gold letters on green in a gold-ruled box
      c.fillStyle = '#0b4f2c'; c.fillRect(x + 40, y + 46, 150, 96);
      c.strokeStyle = '#f2c230'; c.lineWidth = 5; c.strokeRect(x + 40, y + 46, 150, 96);
      c.fillStyle = '#f2c230'; c.font = 'bold 70px Barlow, Arial, Helvetica, sans-serif'; c.textAlign = 'center';
      c.fillText(s.route, x + 115, y + 96); c.textAlign = 'left';
      tx = x + 220;
    }
    c.fillStyle = white;
    c.font = 'bold 112px Barlow, Arial, Helvetica, sans-serif';
    c.fillText(s.lines[0], tx, y + 100, x + w - 170 - tx);
    c.font = 'bold 78px Barlow, Arial, Helvetica, sans-serif';
    c.fillText(s.lines[1], s.route ? tx : x + 50, y + 210, x + w - 170 - (s.route ? tx : x + 50));
    // the arrow: straight up (through), or up and right (an exit)
    c.save(); c.translate(x + w - 95, y + h / 2 + 30); if (s.exit) c.rotate(0.6);
    c.beginPath(); c.moveTo(-12, 80); c.lineTo(-12, -40); c.lineTo(-40, -40); c.lineTo(0, -95); c.lineTo(40, -40); c.lineTo(12, -40); c.lineTo(12, 80);
    c.closePath(); c.fillStyle = white; c.fill(); c.restore();
    // retro-reflective sheeting: faint bands, as Skyline Run's boards
    c.fillStyle = 'rgba(200,255,230,0.05)';
    for (let i = 1; i < 4; i++) c.fillRect(x + (w * i) / 4 - 1, y + 8, 2, h - 16);
  });
  const t = new THREE.CanvasTexture(cv);
  t.userData.minCap = 1024; // sign lettering stays readable on Potato
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.0, side: THREE.DoubleSide });
  mat.name = 'FreewaySigns';
  const map = texture(t, uv());
  mat.colorNode = map;
  const night = smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow);
  mat.emissiveNode = map.rgb.mul(night.mul(0.55));
  _signMat = mat;
  return mat;
}

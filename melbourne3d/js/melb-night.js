// Melbourne after dark: Flinders St Station glow + uplights, hand-placed laneways (bluestone, festoon
// lights, bins, cafe tables), Crown's gas fire pillars on the Yarra's south bank (the river boats are in js/river-boats.js).
// Everything is distance-gated and instanced; fire/lanes are skipped entirely when far from the camera.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3, color as tslColor } from 'three/tsl';
import { terrainHeight, drapeGeometry } from './terrain.js';
import { REAL_BUILDINGS } from './city-buildings.js';
import { crownFirePoints, FIRE_TOWER } from './crown-complex.js';
import { QUALITY } from './quality.js';
import { createCafeProps, PROPS_ON } from './cafe-props.js';
import { phGround, PH_ON } from './pbr.js';
import { texture, vec4 } from 'three/tsl';

const LOW = QUALITY === 'low';

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function bluestoneTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4a4e55'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 64) {
      const o = (y / 32) % 2 ? 32 : 0, v = 62 + rnd() * 26;
      g.fillStyle = `rgb(${v},${v + 3},${v + 10})`;
      g.fillRect(x + o + 1.5, y + 1.5, 61, 29);
    }
  }, [1, 1]);
}
// Laneways: a nominal centre line (x) and the stretch of block it crosses (z0..z1, kerb to kerb), at most hw wide each side.
// The paving, festoons, bins and tables are fitted to the real gap between the surveyed building footprints (laneGaps):
// rows where a building stands across the line get nothing, so nothing pokes out of a wall or past a facade.
// Blocks: Flinders Lane to Flinders St is z 125..227, Collins St to Flinders Lane z 19..116 (js/melbourne-geodata.js).
export const LANES = [
  { name: 'Degraves St', x: -75, z0: 125.3, z1: 226.7, hw: 3.2, tables: 8 },
  { name: 'Centre Place', x: -72.3, z0: 19.3, z1: 115.7, hw: 2, tables: 4 },
  { name: 'Hosier Lane', x: 75.5, z0: 125.3, z1: 226.7, hw: 4, tables: 2, oneWall: true }, // (its west side is open ground in the survey)
  { name: 'AC/DC Lane', x: 97.8, z0: 125.3, z1: 226.7, hw: 1.8, tables: 0 }
];
const SW_TOP = 0.22; // the footpath slab's top over the block (js/city-grid.js): the lane is paved on it

// The footprint test (outer ring minus holes) over the buildings near a lane
function inRing(r, x, z) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}
function coveredBy(list, x, z) {
  for (const b of list) {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    for (const p of b.polygons) if (inRing(p.outer, x, z) && !p.holes.some((h) => inRing(h, x, z))) return true;
  }
  return false;
}
// Rows of a lane (every 0.5 m of z): the free interval [a, b] around the centre line between the footprints, and whether a
// wall bounds each side within reach (festoon strings need both). A row whose centre is built over (and has no free
// spot within 1.5 m) is null.
// Where the laneway's own bins and cafe tables stand (the same rule createMelbNight uses below), so clutter keeps clear of them
export function laneFixtures(L, rows = laneGaps(L)) {
  const ok = rows.filter(Boolean), out = [];
  const walled = ok.filter((r) => (r.wa || r.wb) && r.z > L.z0 + 5 && r.z < L.z1 - 5);
  for (let i = 0; i < 6 && walled.length; i++) {
    const r = walled[Math.floor((i + 0.5) * walled.length / 6)];
    const left = r.wa && (i % 2 === 0 || !r.wb);
    out.push([left ? r.a + 0.45 : r.b - 0.45, r.z, 0.9]);
  }
  const wide = ok.filter((r) => r.b - r.a >= 3 && r.z > L.z0 + 10 && r.z < L.z1 - 10);
  for (let i = 0; i < L.tables && wide.length; i++) {
    const r = wide[Math.floor((i + 0.5) * wide.length / L.tables)];
    out.push([i % 2 ? r.b - 1.1 : r.a + 1.1, r.z, 1.6]);
  }
  return out;
}
export function laneGaps(L, buildings = REAL_BUILDINGS) {
  const reach = L.hw + 1.5, step = 0.25;
  const list = buildings.filter((b) => b.maxX > L.x - reach - 2 && b.minX < L.x + reach + 2 && b.maxZ > L.z0 - 2 && b.minZ < L.z1 + 2);
  const rows = [];
  for (let z = L.z0 + 0.25; z < L.z1; z += 0.5) {
    let c = null;
    for (const d of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) if (!coveredBy(list, L.x + d, z)) { c = L.x + d; break; }
    if (c === null) { rows.push(null); continue; }
    let a = c, b = c, wa = false, wb = false;
    while (a - step >= L.x - reach) { if (coveredBy(list, a - step, z)) { wa = true; break; } a -= step; }
    while (b + step <= L.x + reach) { if (coveredBy(list, b + step, z)) { wb = true; break; } b += step; }
    // open on a side (a car park, a forecourt): pave only the lane's own width
    if (!wa) a = Math.max(a, L.x - L.hw);
    if (!wb) b = Math.min(b, L.x + L.hw);
    rows.push(b - a >= 1 ? { z, a, b, wa, wb } : null);
  }
  // a lane is a corridor: keep the rows walled on both sides (or one, for L.oneWall), bridge breaks of up to 6 m between them (a doorway, a
  // gap between two buildings) and the mouths of up to 12 m to the kerb (across the footpath). Open ground beyond that
  // (a forecourt, a car park, the cathedral's close) stays footpath.
  const keep = rows.map((r) => !!(r && (L.oneWall ? r.wa || r.wb : r.wa && r.wb)));
  const BR = 12, MOUTH = 24; // rows (0.5 m each): 6 m breaks, 12 m mouths (Flinders St's footpath is wide)
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    if (!keep[i]) continue;
    const from = last < 0 ? (i <= MOUTH ? 0 : i) : (i - last - 1 <= BR ? last + 1 : i);
    // (only through open rows: a mouth or break with a building across it stays unpaved)
    if (rows.slice(from, i).every(Boolean)) for (let k = from; k < i; k++) keep[k] = true;
    last = i;
  }
  if (last >= 0 && rows.length - 1 - last <= MOUTH && rows.slice(last + 1).every(Boolean)) for (let k = last + 1; k < rows.length; k++) keep[k] = true;
  return rows.map((r, i) => (keep[i] ? r : null));
}


// a 660 L laneway bin, front to +z: ribbed tapered body, overhanging domed lid with a handle bar, four castors. White parts
// take the instance's colour
function laneBinGeometry() {
  const part = (g, hex) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const box = (w, h, d, x, y, z, hex = 0xffffff) => part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  const body = new THREE.BoxGeometry(0.9, 0.86, 0.66);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { p.setX(i, p.getX(i) * 0.86); p.setZ(i, p.getZ(i) * 0.86); }
  body.computeVertexNormals();
  const parts = [
    part(body.translate(0, 0.62, 0), 0xffffff),
    box(0.98, 0.07, 0.74, 0, 1.08, 0.01, 0x9a9a9a), // lid and its rim
    box(0.9, 0.06, 0.62, 0, 1.14, -0.01, 0x8c8c8c), box(0.7, 0.04, 0.42, 0, 1.18, -0.02, 0x999999),
    box(0.78, 0.05, 0.05, 0, 1.0, 0.39, 0x222222), // the handle bar and its brackets
    box(0.04, 0.1, 0.1, -0.37, 1.0, 0.35, 0x222222), box(0.04, 0.1, 0.1, 0.37, 1.0, 0.35, 0x222222),
    box(0.3, 0.14, 0.01, 0, 0.72, 0.325, 0xf2f2f2), box(0.22, 0.025, 0.012, 0, 0.72, 0.327, 0x222222) // a label
  ];
  for (const x of [-0.26, 0, 0.26]) parts.push(box(0.05, 0.62, 0.02, x, 0.5, 0.31, 0xbbbbbb)); // ribs
  for (const x of [-0.33, 0.33]) for (const z of [-0.22, 0.22]) {
    parts.push(part(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 10).rotateZ(Math.PI / 2).translate(x, 0.09, z), 0x151515));
    parts.push(box(0.09, 0.08, 0.05, x, 0.17, z, 0x55595c));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

function mergeTable() {
  const top = new THREE.CylinderGeometry(0.4, 0.4, 0.05, 10).translate(0, 0.75, 0);
  const leg = new THREE.CylinderGeometry(0.04, 0.04, 0.75, 5).translate(0, 0.375, 0);
  const pos = [], nor = [], idx = [];
  for (const g of [top, leg]) {
    const n = pos.length / 3, gi = g.index.array;
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (let i = 0; i < gi.length; i++) idx.push(gi[i] + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function createMelbNight({ scene, lightingSystem }) {
  const root = new THREE.Group();
  root.name = 'MelbNight';
  scene.add(root);
  const night = { v: 0 };
  const uGlow = uniform(0.2); // festoon / window glow multiplier
  const glowMat = (hex) => { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = tslColor(hex).mul(uGlow); return m; };

  // ---------- Flinders St Station ----------
  const stationMats = [];
  const lm = scene.getObjectByName('MelbourneLandmarks');
  const warm = { FSS: [0xffe6b8, 1.5], Ochre: [0xffa83a, 0.55], Copper: [0xffc060, 0.5], Cream: [0xffd48a, 0.5], ClockFace: [0xfff0b0, 1.6] };
  lm?.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const w = warm[m.name];
      if (w && !stationMats.some((s) => s.m === m)) stationMats.push({ m, col: new THREE.Color(w[0]), k: w[1] });
    }
  });
  const upl = [];
  for (const [x, z] of [[-240, 238], [-200, 238], [-150, 238], [-110, 238]].slice(0, LOW ? 2 : 4)) {
    const l = new THREE.PointLight(0xffa040, 0, 90, 1.6);
    l.position.set(x, 4, z);
    root.add(l);
    upl.push(l);
  }

  // ---------- Laneways ----------
  // All lanes share one paving mesh, one festoon bulb set, one bin set and one table set (4 draw calls), fitted to the
  // footprint gaps (laneGaps) and laid on the footpath slab's top so they never sink under it or float above it.
  const lanes = new THREE.Group();
  lanes.name = 'Laneways';
  root.add(lanes);
  const stone = bluestoneTex();
  const pave = [], bulbAt = [], cables = [], binAt = [], tabAt = [];
  let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
  for (const L of LANES) {
    const rows = laneGaps(L);
    // paving: consecutive rows with the same edges become one quad (world-space UVs, 4 m per stone tile)
    let run = null;
    const flush = () => { if (run) pave.push(run); run = null; };
    for (const r of rows) {
      if (!r) { flush(); continue; }
      if (run && Math.abs(run.a - r.a) < 0.01 && Math.abs(run.b - r.b) < 0.01) run.z1 = r.z + 0.25;
      else { flush(); run = { a: r.a, b: r.b, z0: r.z - 0.25, z1: r.z + 0.25 }; }
      lx0 = Math.min(lx0, r.a); lx1 = Math.max(lx1, r.b); lz0 = Math.min(lz0, r.z); lz1 = Math.max(lz1, r.z);
    }
    flush();
    // festoon strings every 10 m where both walls stand; bins against a wall; tables where the lane is 3 m or wider
    const ok = rows.filter(Boolean);
    let lastS = -1e9;
    for (const r of ok) {
      if (r.wa && r.wb && r.z - lastS >= 10 && r.z > L.z0 + 4 && r.z < L.z1 - 4) {
        lastS = r.z;
        // a sagging cable from wall to wall, a bulb hanging under it every half metre or so
        const n = Math.max(8, Math.round((r.b - r.a) / 0.55)), at = (u) => [r.a + u * (r.b - r.a), 4.75 - Math.sin(Math.PI * u) * 0.6, r.z];
        for (let k = 0; k < n; k++) {
          cables.push([at(k / n), at((k + 1) / n)]);
          if (k) bulbAt.push(at(k / n));
        }
      }
    }
    const walled = ok.filter((r) => (r.wa || r.wb) && r.z > L.z0 + 5 && r.z < L.z1 - 5);
    for (let i = 0; i < 6 && walled.length; i++) {
      const r = walled[Math.floor((i + 0.5) * walled.length / 6)];
      const left = r.wa && (i % 2 === 0 || !r.wb);
      binAt.push([left ? r.a + 0.45 : r.b - 0.45, r.z]);
    }
    const wide = ok.filter((r) => r.b - r.a >= 3 && r.z > L.z0 + 10 && r.z < L.z1 - 10);
    for (let i = 0; i < L.tables && wide.length; i++) {
      const r = wide[Math.floor((i + 0.5) * wide.length / L.tables)];
      tabAt.push([i % 2 ? r.b - 1.1 : r.a + 1.1, r.z]);
    }
  }
  if (pave.length) {
    const pos = [], uv = [], idx = [];
    for (const q of pave) {
      const n = pos.length / 3;
      pos.push(q.a, 0, q.z0, q.b, 0, q.z0, q.b, 0, q.z1, q.a, 0, q.z1);
      uv.push(q.a / 4, q.z0 / 4, q.b / 4, q.z0 / 4, q.b / 4, q.z1 / 4, q.a / 4, q.z1 / 4);
      idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    drapeGeometry(g, { maxEdge: 6, lift: SW_TOP + 0.015 });
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ map: stone, roughness: 0.55 });
    if (PH_ON) { // Poly Haven stone paving detail (js/pbr.js), fading out with distance
      const ph = phGround('stone', 1.6, 0.8, 0.8, 20, 70);
      mat.colorNode = vec4(texture(stone).rgb.mul(ph.colorRatio), 1.0);
      mat.roughnessNode = ph.roughRatio.mul(0.55);
    }
    mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -2;
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true;
    lanes.add(ground);
  }
  const ty = (x, z) => terrainHeight(x, z) + SW_TOP;
  const inst = (geo, mat, list, place) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => { place(p); im.setMatrixAt(i, m4.compose(pv, q.identity(), sc)); });
    im.computeBoundingSphere();
    lanes.add(im);
    return im;
  };
  const bulbGeo = new THREE.SphereGeometry(0.055, 8, 6).scale(1, 1.3, 1).translate(0, -0.13, 0);
  const socketGeo = new THREE.CylinderGeometry(0.028, 0.034, 0.07, 6).translate(0, -0.045, 0);
  const darkMat = new THREE.MeshStandardNodeMaterial({ color: 0x141414, roughness: 0.6 });
  const binGeo = laneBinGeometry();
  const binMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
  // a cafe table: top and leg in one geometry
  const tabGeo = mergeTable();
  const tabMat = new THREE.MeshStandardNodeMaterial({ color: 0x2c2c30, roughness: 0.5, metalness: 0.4 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
  inst(bulbGeo, glowMat(0xffc870), bulbAt, ([x, y, z]) => pv.set(x, ty(x, z) + y, z));
  inst(socketGeo, darkMat, bulbAt, ([x, y, z]) => pv.set(x, ty(x, z) + y, z));
  if (cables.length) {
    const parts = cables.map(([a, c]) => {
      const A = new THREE.Vector3(a[0], ty(a[0], a[2]) + a[1], a[2]), C = new THREE.Vector3(c[0], ty(c[0], c[2]) + c[1], c[2]), d = C.clone().sub(A);
      return new THREE.CylinderGeometry(0.014, 0.014, d.length(), 4, 1, true)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
        .translate((A.x + C.x) / 2, (A.y + C.y) / 2, (A.z + C.z) / 2);
    });
    lanes.add(new THREE.Mesh(mergeGeometries(parts, false), darkMat));
  }
  // the bins stand with their backs to the nearer wall, each turned a little and in one of the council's colours
  const binCol = [0x2e5a3c, 0x33424e, 0x7a2f28, 0x2e5a3c, 0x4a4d50].map((c) => new THREE.Color(c));
  const bins = inst(binGeo, binMat, binAt, ([x, z]) => pv.set(x, ty(x, z), z));
  if (bins) {
    binAt.forEach(([x, z], i) => {
      const lane = LANES.reduce((a, L) => (Math.abs(L.x - x) < Math.abs(a.x - x) ? L : a));
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (x < lane.x ? Math.PI / 2 : -Math.PI / 2) + ((i * 0.37) % 0.3) - 0.15);
      bins.setMatrixAt(i, m4.compose(pv.set(x, ty(x, z), z), q, sc));
      bins.setColorAt(i, binCol[i % binCol.length]);
    });
    q.identity();
    bins.computeBoundingSphere();
  }
  if (PROPS_ON) {
    // Poly Haven cafe table + two chairs (and a chalkboard beside every second one), js/cafe-props.js
    const props = createCafeProps();
    tabAt.forEach(([x, z], i) => {
      props.add('cafe', x, ty(x, z), z, (i * 1.9) % 6.28);
      if (i % 2 === 0) { const bx = x + (i % 4 === 0 ? 1.0 : -1.0), bz = z + 1.5; props.add('board', bx, ty(bx, bz), bz, Math.PI); }
    });
    props.commit(lanes);
  } else inst(tabGeo, tabMat, tabAt, ([x, z]) => pv.set(x, ty(x, z), z));
  lanes.userData.box = { x0: lx0, x1: lx1, z0: lz0, z1: lz1 };

  // ---------- Crown's gas fire towers (positions: js/crown-complex.js) ----------
  // 8 square towers of pale stone with a dark bronze fire head and a lit band at the base; at night each in turn
  // throws a fireball: a white-hot core in an orange body and a red outer flame, with a glow, rising as it burns out
  const fire = new THREE.Group();
  root.add(fire);
  const pillars = [];
  {
    const { w: TW, h: TH } = FIRE_TOWER;
    const stoneM = new THREE.MeshStandardNodeMaterial({ color: 0xd6cab2, roughness: 0.75 });
    const headM = new THREE.MeshStandardNodeMaterial({ color: 0x3a2c22, roughness: 0.4, metalness: 0.7 });
    const bandM = new THREE.MeshBasicNodeMaterial({ color: 0xffc070 });
    const shaft = new THREE.BoxGeometry(TW, TH, TW).translate(0, TH / 2, 0);
    const plinth = new THREE.BoxGeometry(TW + 0.7, 0.9, TW + 0.7).translate(0, 0.45, 0);
    const head = new THREE.BoxGeometry(TW + 0.5, 1.2, TW + 0.5).translate(0, TH + 0.6, 0);
    const band = new THREE.BoxGeometry(TW + 0.06, 0.35, TW + 0.06).translate(0, 2.4, 0);
    const grooves = new THREE.BoxGeometry(TW + 0.04, 0.12, TW + 0.04);
    const blob = new THREE.IcosahedronGeometry(1, 2);
    const flameMats = [[0xfff2c0, 1], [0xff9a2a, 0.8], [0xe2501c, 0.32]].map(([c, o]) => new THREE.MeshBasicNodeMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending }));
    const gc = document.createElement('canvas'); gc.width = gc.height = 128;
    { const g = gc.getContext('2d'), gr = g.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, 'rgba(255,200,110,0.9)'); gr.addColorStop(0.4, 'rgba(255,120,40,0.35)'); gr.addColorStop(1, 'rgba(255,80,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
    const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
    const glowMat = new THREE.SpriteNodeMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    crownFirePoints().forEach(([x, z, yaw], i) => {
      const y = Math.max(0.1, terrainHeight(x, z));
      const t = new THREE.Group(); t.position.set(x, y, z); t.rotation.y = yaw;
      t.add(new THREE.Mesh(shaft, stoneM), new THREE.Mesh(plinth, headM), new THREE.Mesh(head, headM), new THREE.Mesh(band, bandM));
      for (let gy = 4.5; gy < TH - 1; gy += 2.2) { const g = new THREE.Mesh(grooves, headM); g.position.y = gy; t.add(g); }
      root.add(t); // (the towers always stand; only the fire is skipped far away)
      const ball = new THREE.Group(); ball.position.set(x, y + TH + 1.2, z); ball.visible = false; ball.frustumCulled = false;
      const parts = flameMats.map((m, k) => { const b2 = new THREE.Mesh(blob, m); b2.frustumCulled = false; ball.add(b2); return b2; });
      const glow = new THREE.Sprite(glowMat); glow.frustumCulled = false; ball.add(glow);
      fire.add(ball);
      pillars.push({ f: ball, parts, glow, x, z, y: y + TH + 1.2, phase: i * 1.7, period: 11 + (i % 3) * 1.5 });
    });
  }
  let debugBurst = false;
  const fireLight = new THREE.PointLight(0xff8a30, 0, 70, 1.5);
  root.add(fireLight);

  // ---------- update ----------
  let time = 0;
  const near = (cam, x, z, r) => (cam.x - x) ** 2 + (cam.z - z) ** 2 < r * r;
  function update(dt, camPos) {
    time += dt;
    night.v = lightingSystem?.uNightFactor?.value ?? 0;
    const nf = night.v;
    uGlow.value = 0.15 + nf * 3.0;
    for (const s of stationMats) {
      s.m.emissive.copy(s.col);
      s.m.emissiveIntensity = nf * s.k;
    }
    const stationNear = near(camPos, -177, 265, 500);
    for (const l of upl) l.intensity = stationNear ? nf * 900 : 0;
    // lanes
    { const b = lanes.userData.box; const cx = Math.max(b.x0, Math.min(b.x1, camPos.x)), cz = Math.max(b.z0, Math.min(b.z1, camPos.z));
      lanes.visible = near(camPos, cx, cz, LOW ? 450 : 800); }
    // fire
    let best = null, bd = 1e12;
    const fireNear = near(camPos, -960, 500, 900);
    fire.visible = fireNear;
    for (const p of pillars) {
      let on = 0;
      if (fireNear && nf > 0.4) {
        const ph = debugBurst ? 1.1 : ((time + p.phase) % p.period);
        if (ph < 2.2) on = Math.sin(Math.PI * ph / 2.2);
      }
      p.f.visible = on > 0.02;
      if (p.f.visible) {
        // the burst: grows fast, rises and thins as it burns out; three shells flicker at their own rates
        const ph = debugBurst ? 1.1 : ((time + p.phase) % p.period), u = Math.min(1, ph / 2.2);
        const rise = u * 6, size = 1.2 + on * 3.2;
        p.parts.forEach((m, k) => {
          const fl = 1 + 0.18 * Math.sin(time * (31 + k * 7) + p.phase * (k + 1));
          const s = size * (0.55 + k * 0.32) * fl;
          m.scale.set(s * (1 - u * 0.25), s * (1.9 + k * 0.35 + u), s * (1 - u * 0.25));
          m.position.set(0.4 * Math.sin(time * 9 + k), rise * (0.5 + k * 0.25) + s * 0.9, 0.4 * Math.cos(time * 7 + k));
        });
        p.glow.scale.setScalar(10 + on * 18); p.glow.position.y = rise * 0.6 + 3;
        p.f.updateMatrixWorld(true); // the scene's matrices are frozen after init, so refresh by hand
        const d = (camPos.x - p.x) ** 2 + (camPos.z - p.z) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
    }
    if (best) {
      fireLight.position.set(best.x, best.y + 4, best.z);
      fireLight.intensity = 2600 * Math.max(0.25, best.parts[0].scale.x / 3);
      fireLight.updateMatrixWorld();
    } else fireLight.intensity = 0;
  }
  return { group: root, update, burstAll(on = true) { debugBurst = !!on; } };
}

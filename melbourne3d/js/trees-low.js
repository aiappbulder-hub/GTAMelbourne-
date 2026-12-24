// The surveyed trees on Low: one light model per shape (SHAPES, js/council-trees.js). Near: trunk, limbs and about a
// hundred leaf cards (under 300 triangles); far: a few crossed cards where the near crown's clumps are. Leaf colour is per
// vertex and the atlas only shapes the cards (its clear texels are white), so there are no dark fringes. Near and far
// dissolve into each other with complementary screen-door patterns. A near mesh per shape (footpath trees carry their
// pit) and four shared far silhouettes (14 draws at most), refilled from 64 m cells inside the view as the camera moves or turns.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, dot, float, fract, length, mix, normalLocal, positionWorld, screenCoordinate, smoothstep, step, texture, transformNormalToView, uv, vec2 } from 'three/tsl';
import { terrainHeight } from './terrain.js';
import { SHAPES } from './council-trees.js';

const NEAR = 52, BAND = 10, FAR = 370, FAR_BAND = 70, CELL = 64;

function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 4 x 2 tiles of 128 px: 0 broad leaves, 1 drooping needles, 2 hanging gum leaves, 3 blossom dots, 4 palm frond,
// 5 dense leaves, 6 solid with blotches (mottled bark), 7 nearly plain (other bark)
function createAtlas() {
  const T = 128, W = T * 4, H = T * 2;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const rng = rngOf(77);
  const grey = (lo) => { const v = Math.round(lo + rng() * (255 - lo)); return `rgb(${v},${v},${v})`; };
  const leaf = (x, y, rx, ry, a) => { g.fillStyle = grey(150); g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 7); g.fill(); };
  const scatter = (tile, n, spread, draw) => {
    const ox = (tile % 4) * T + T / 2, oy = Math.floor(tile / 4) * T + T / 2;
    for (let i = 0; i < n; i++) {
      const a = rng() * 6.2832, r = Math.sqrt(rng()) * spread;
      draw(ox + Math.cos(a) * r, oy + Math.sin(a) * r);
    }
  };
  scatter(0, 70, 50, (x, y) => leaf(x, y, 11, 8, rng() * 3));
  scatter(1, 110, 46, (x, y) => { g.strokeStyle = grey(160); g.lineWidth = 2.6; g.beginPath(); g.moveTo(x, y - 14); g.quadraticCurveTo(x + 3, y, x + rng() * 6 - 3, y + 15); g.stroke(); });
  scatter(2, 75, 48, (x, y) => leaf(x, y, 3.6, 13, rng() * 0.7 - 0.35));
  scatter(3, 150, 50, (x, y) => leaf(x, y, 5, 5, 0));
  scatter(5, 120, 50, (x, y) => leaf(x, y, 10, 8, rng() * 3));
  // palm frond: rib along the tile, leaflets swept forward
  g.save(); g.translate(0, T);
  g.strokeStyle = 'rgb(220,220,220)'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, T / 2); g.lineTo(T - 4, T / 2); g.stroke();
  for (let x = 4; x < T - 8; x += 7) {
    const len = 50 * Math.sin(Math.PI * (0.12 + 0.82 * (x / T)));
    for (const s of [-1, 1]) { g.strokeStyle = grey(165); g.lineWidth = 4.5; g.beginPath(); g.moveTo(x, T / 2); g.lineTo(x + len * 0.55, T / 2 + s * len); g.stroke(); }
  }
  g.restore();
  g.fillStyle = 'rgb(235,235,235)'; g.fillRect(2 * T, T, T, T);
  g.save(); g.beginPath(); g.rect(2 * T, T, T, T); g.clip();
  for (let i = 0; i < 75; i++) { g.fillStyle = grey(85); g.beginPath(); g.ellipse(2 * T + rng() * T, T + rng() * T, 4 + rng() * 9, 8 + rng() * 14, 0, 0, 7); g.fill(); }
  g.restore();
  g.fillStyle = 'rgb(225,225,225)'; g.fillRect(3 * T, T, T, T);

  let data = new Uint8Array(g.getImageData(0, 0, W, H).data.buffer);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255; // clear texels take the mean leaf brightness, so filtering never darkens an edge
    const v = a * data[i] + (1 - a) * 205;
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  const mips = [{ data, width: W, height: H }];
  for (let w = W, h = H; w > 4 && h > 4;) {
    const nw = w >> 1, nh = h >> 1, next = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 4; c++) {
      const i = (y * 2 * w + x * 2) * 4 + c;
      const v = (data[i] + data[i + 4] + data[i + w * 4] + data[i + w * 4 + 4]) / 4;
      next[(y * nw + x) * 4 + c] = c === 3 ? Math.min(255, v * 1.18) : v; // keeps the crowns from thinning out far off
    }
    mips.push({ data: next, width: nw, height: nh });
    data = next; w = nw; h = nh;
  }
  const tex = new THREE.DataTexture(mips[0].data, W, H);
  tex.mipmaps = mips;
  tex.generateMipmaps = false;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Shapes, in metres at size 1. trunk: [height, radius, colour]; clumps: [x, y, z, radius, height / radius]
const ring = (n, r, y, rad, sq, jy = 0, a0 = 0) => Array.from({ length: n }, (_, i) => {
  const a = a0 + (i / n) * 6.2832;
  return [Math.cos(a) * r, y + (i % 2 ? jy : -jy), Math.sin(a) * r, rad, sq];
});
const MODELS = {
  // broad round crown on a pale mottled trunk
  plane: { trunk: [5.5, 0.38, 0xddd7b8], bark: true, leaf: 0x6f9440, tile: 0, cards: 20, card: 2.6, clumps: [...ring(5, 3.3, 8.6, 2.7, 0.85, 0.5), [0, 11.4, 0, 3, 0.85]] },
  // vase: limbs sweeping up and out, a flat-topped wide crown
  elm: { trunk: [5, 0.4, 0x57493a], leaf: 0x477330, tile: 0, cards: 26, card: 2.3, clumps: [...ring(6, 3.8, 10.8, 2.6, 0.68, 0.4), ...ring(3, 1.6, 12.8, 2.8, 0.68), [0, 9.8, 0, 2.2, 0.75]] },
  // pale twisted leaning trunk, open clumps of grey green
  redgum: { trunk: [6.5, 0.45, 0xc4b8a2], bark: true, lean: 1.2, leaf: 0x7d9179, tile: 2, cards: 28, card: 2.7, clumps: [[-2.1, 10.4, 0.4, 3, 0.75], [2.1, 10.9, -0.9, 3, 0.75], [0.2, 12.7, 0.5, 3.2, 0.75], [0.6, 10.1, 2.1, 2.6, 0.7], [-0.4, 10.8, -2.1, 2.6, 0.7]] },
  // very tall white trunk, small high crown
  lemongum: { trunk: [12, 0.3, 0xe8e4da], leaf: 0x74924e, tile: 2, cards: 22, card: 2.1, clumps: [[-1.8, 13.6, 0, 2, 0.8], [1.9, 14.8, 0.8, 2.1, 0.8], [0, 17, -0.6, 2.2, 0.85], [0.4, 12.6, -1.9, 1.5, 0.8]] },
  // huge dark dome, short buttressed trunk
  fig: { trunk: [3.2, 1.15, 0x6f6559], leaf: 0x1b3d1d, tile: 5, cards: 22, card: 3.8, clumps: [...ring(7, 7.6, 5.9, 3.8, 0.62, 0.3), ...ring(4, 3.9, 8.4, 4, 0.62, 0, 0.5), [0, 9.8, 0, 4.2, 0.55]] },
  // fine drooping brownish green
  sheoak: { trunk: [3, 0.2, 0x4d4036], leaf: 0x66704a, tile: 1, cards: 26, card: 2.1, clumps: [[0, 5.2, 0, 2.3, 1.25], [1, 7.4, 0.4, 1.8, 1.2], [-1.3, 4.3, -0.8, 1.5, 1.2]] },
  // small, rounded, golden
  wattle: { trunk: [1.6, 0.14, 0x54463a], leaf: 0xf4d51a, tile: 3, cards: 28, card: 1.5, clumps: [[0, 3.6, 0, 2, 0.8], [1.3, 3, 0.6, 1.4, 0.8], [-1.2, 3.2, -0.7, 1.4, 0.8]] },
  palm: { trunk: [9, 0.36, 0x7a6248], bark: true, leaf: 0x3f6128, tile: 4, fronds: 15, clumps: [] },
  broadleaf: { trunk: [2.8, 0.22, 0x5e5042], leaf: 0x557e32, tile: 0, cards: 24, card: 2.1, clumps: [[0, 5.6, 0, 2.7, 0.95], [1.4, 4.4, 0.8, 1.9, 0.9], [-1.4, 4.8, -0.9, 1.9, 0.9], [0, 7.6, 0, 1.9, 0.9]] },
  // tiered cone
  conifer: { trunk: [4, 0.4, 0x54463a], leaf: 0x2c4a30, tile: 5, cards: 22, card: 2.1, clumps: [[0, 4.6, 0, 3.6, 0.5], [0, 7.6, 0, 3, 0.55], [0, 10.4, 0, 2.3, 0.6], [0, 12.6, 0, 1.6, 1], [0, 14.2, 0, 1, 1.4]] }
};

function builder() {
  const pos = [], nor = [], col = [], uvs = [], idx = [], pit = [];
  let pitting = 0;
  const c = new THREE.Color();
  const vert = (p, n, hex, shade, u, v) => {
    c.setHex(hex).multiplyScalar(shade);
    pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); uvs.push(u, v); pit.push(pitting);
    return pos.length / 3 - 1;
  };
  // tile uv (inset by 2 px against bleeding)
  const tuv = (tile, s, t) => [((tile % 4) + 0.015 + s * 0.97) / 4, (Math.floor(tile / 4) + 0.015 + t * 0.97) / 2];
  const quad = (pts, normals, hex, shade, tile, st = [[0, 0], [1, 0], [1, 1], [0, 1]]) => {
    const i = pts.map((p, k) => vert(p, normals[k], hex, shade, ...tuv(tile, ...st[k])));
    idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  };
  // a tapered tube through [point, radius] rings
  const tube = (rings, sides, hex, tile) => {
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let s = 0; s < sides; s++) {
        const at = (ri, j) => {
          const a = (j / sides) * 6.2832, n = new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).normalize();
          return [rings[ri][0].clone().add(new THREE.Vector3(Math.cos(a) * rings[ri][1], 0, Math.sin(a) * rings[ri][1])), n];
        };
        const [a, b, d, e] = [at(k, s), at(k, s + 1), at(k + 1, s + 1), at(k + 1, s)];
        const u0 = s / sides, u1 = (s + 1) / sides;
        quad([a[0], e[0], d[0], b[0]], [a[1], e[1], d[1], b[1]], hex, 1, tile, [[u0, k / 3], [u0, (k + 1) / 3], [u1, (k + 1) / 3], [u1, k / 3]]);
      }
    }
  };
  const build = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('leafColor', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('isPit', new THREE.Float32BufferAttribute(pit, 1));
    g.setIndex(idx);
    return g;
  };
  // a footpath tree's pit: kerb surround and soil, two flat quads (shown per instance)
  const addPit = () => {
    pitting = 1;
    const up = new THREE.Vector3(0, 1, 0);
    for (const [w, l, y, hex] of [[1, 1.5, 0.11, 0x77736a], [0.78, 1.28, 0.14, 0x33281f]]) {
      const P = (x, z) => new THREE.Vector3(x, y, z);
      quad([P(-w, -l), P(-w, l), P(w, l), P(w, -l)], [up, up, up, up], hex, 1, 7);
    }
    pitting = 0;
  };
  return { quad, tube, build, addPit };
}

// (white: the leaves take the instance's colour; far classes are shared by several shapes)
function buildModel(name, far, white = false) {
  const m = MODELS[name];
  const rng = rngOf(SHAPES.indexOf(name) * 977 + 5);
  const b = builder();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const [th, tr, bareTrunk] = m.trunk;
  const leafHex = white ? 0xffffff : m.leaf;
  // (the instance colour multiplies the trunk too: divided out for the one-shape classes)
  const tc = !white ? bareTrunk : name === 'broadleaf' ? 0x808080 : 0xffffff;
  if (!far) b.addPit();
  const lean = m.lean || 0;
  // bark reads through the blotched tile; plain trunks take the same tile, only paler blotches showing
  const top = V(lean, th, lean * 0.3);
  const trunk = far
    ? [[V(0, -0.3, 0), tr * 1.15], [top, tr * 0.7]]
    : [[V(0, -0.3, 0), tr * 1.35], [V(lean * 0.15, th * 0.35, 0), tr], [V(lean * 0.9, th * 0.7, lean * 0.1), tr * 0.85], [top, tr * 0.7]];
  const bark = m.bark ? 6 : 7;
  b.tube(trunk, far ? 3 : 6, tc, bark);

  if (m.fronds) {
    const head = V(0, th, 0);
    const n = far ? 7 : m.fronds;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832 + rng() * 0.3, up = [0.9, 0.35, -0.1][i % 3];
      const d = V(Math.cos(a), 0, Math.sin(a)), side = V(-d.z, 0, d.x).multiplyScalar(far ? 1.2 : 0.85);
      const mid = head.clone().addScaledVector(d, 2.3).add(V(0, up * 1.8 + 0.5, 0));
      const end = head.clone().addScaledVector(d, 4.6).add(V(0, up * 1.6 - 1.4, 0));
      const nn = V(d.x * 0.4, 0.9, d.z * 0.4).normalize();
      const shade = 0.85 + rng() * 0.3;
      const seg = (p, q, s0, s1) => b.quad([p.clone().sub(side), q.clone().sub(side), q.clone().add(side), p.clone().add(side)],
        [nn, nn, nn, nn], leafHex, shade, m.tile, [[s0, 0], [s1, 0], [s1, 1], [s0, 1]]);
      if (far) seg(head, end, 0, 1); else { seg(head, mid, 0, 0.5); seg(mid, end, 0.5, 1); }
    }
    return b.build();
  }

  const crown = m.clumps.reduce((s, c) => s.add(V(c[0], c[1], c[2])), V(0, 0, 0)).multiplyScalar(1 / m.clumps.length);
  const low = Math.min(...m.clumps.map((c) => c[1] - c[3] * c[4])), high = Math.max(...m.clumps.map((c) => c[1] + c[3] * c[4]));
  if (!far) {
    for (const [x, y, z] of m.clumps.slice(0, 6)) {
      const end = V(x, y, z), from = top.clone().setY(th * 0.9);
      const mid = from.clone().lerp(end, 0.5).add(V(0, name === 'elm' ? 1 : 0.3, 0));
      if (end.distanceTo(from) > 1) b.tube([[from, tr * 0.5], [mid, tr * 0.3], [end, tr * 0.08]], 3, tc, bark);
    }
  }
  const total = m.clumps.reduce((s, c) => s + c[3] * c[3], 0);
  const budget = m.cards * 3.6; // near: about this many cards, shared by clump area
  for (const [x, y, z, r, sq] of m.clumps) {
    const centre = V(x, y, z);
    const normalAt = (p) => p.clone().sub(centre).normalize().add(p.clone().sub(crown).normalize()).add(V(0, 0.7, 0)).normalize();
    const card = (at, right, up, shade) => {
      const pts = [at.clone().sub(right).sub(up), at.clone().add(right).sub(up), at.clone().add(right).add(up), at.clone().sub(right).add(up)];
      b.quad(pts, pts.map(normalAt), leafHex, shade, m.tile);
    };
    const shadeAt = (py) => 0.72 + 0.45 * Math.max(0, Math.min(1, (py - low) / (high - low)));
    if (far) {
      const a = rng() * 3.14;
      for (const k of [0, 1.57]) card(centre, V(Math.cos(a + k), 0, Math.sin(a + k)).multiplyScalar(r * 1.12), V(0, r * sq * 1.12, 0), shadeAt(y));
      continue;
    }
    const n = Math.max(5, Math.round((budget * r * r) / total));
    for (let i = 0; i < n; i++) {
      const u = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + rng(), q = Math.sqrt(1 - u * u), d = 0.48 + rng() * 0.55;
      const at = V(x + Math.cos(a) * q * r * d, y + u * r * sq * d, z + Math.sin(a) * q * r * d);
      const half = m.card * (0.4 + rng() * 0.22) * Math.min(1, r / 2 + 0.2);
      const face = V(Math.cos(a) * q, u * 0.6 + 0.25, Math.sin(a) * q).normalize();
      const right = V(-face.z, 0, face.x).normalize();
      const up = face.clone().cross(right).negate().normalize();
      card(at, right.multiplyScalar(half), up.multiplyScalar(half * (m.tile === 1 ? 1.35 : 1)), shadeAt(at.y) * (0.9 + rng() * 0.2));
    }
  }
  return b.build();
}

function createMaterial(atlas, far) {
  const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  const tex = texture(atlas, uv());
  const base = attribute('leafColor', 'vec3').mul(tex.r.mul(1.25));
  mat.colorNode = base;
  mat.emissiveNode = base.mul(0.1); // light through the leaves
  mat.normalNode = transformNormalToView(normalLocal).normalize(); // the crown's normal on both faces of a card
  const d = length(positionWorld.xz.sub(cameraPosition.xz));
  const noise = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
  // the far cards are all in before the near ones start to go, so a crown is never see-through between the two
  const mid = NEAR + BAND / 2;
  const keep = far
    ? step(noise, smoothstep(float(NEAR), float(mid), d)).mul(step(smoothstep(float(FAR - FAR_BAND), float(FAR), d), noise))
    // (leaves right up against the camera dissolve, so a low crown never fills the screen)
    : step(smoothstep(float(mid), float(NEAR + BAND), d), noise)
      .mul(step(noise, smoothstep(float(5), float(11), length(positionWorld.sub(cameraPosition)))));
  mat.opacityNode = far ? tex.a.mul(keep) : mix(tex.a.mul(keep), attribute('aPit', 'float'), attribute('isPit', 'float'));
  mat.alphaTest = 0.45;
  return mat;
}

/** The field for the surveyed trees; `update(position, camera)` from the frame loop. */
export function createLowTreeField(trees) {
  const group = new THREE.Group();
  group.name = 'CouncilTrees';
  const atlas = createAtlas();
  const materials = [createMaterial(atlas, false), createMaterial(atlas, true)];
  const n = trees.length;
  const mats = new Float32Array(n * 16), tints = new Float32Array(n * 3), py = new Float32Array(n);
  const cells = new Map();
  const dummy = new THREE.Object3D();
  const totals = SHAPES.map(() => 0);
  trees.forEach((t, i) => {
    const h = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
    const kind = SHAPES[t.shape], park = t.pit === undefined && kind !== 'wattle' && kind !== 'palm'; // (the parks' old trees grow to 15-22 m)
    const s = (0.4 + (t.size / 15) * 0.75 * (0.9 + h * 0.2)) * (park ? (kind === 'broadleaf' ? 1.8 : 1.45) : 1);
    py[i] = terrainHeight(t.x, t.z) + 0.2;
    dummy.position.set(t.x, py[i], t.z);
    dummy.rotation.y = t.pit ?? h * 6.2832;
    dummy.scale.set(s, s * (0.9 + ((h * 7) % 1) * 0.2), s);
    dummy.updateMatrix();
    dummy.matrix.toArray(mats, i * 16);
    const v = 0.85 + ((h * 13) % 1) * 0.3;
    tints.set([v, v, v * (0.9 + ((h * 29) % 1) * 0.2)], i * 3);
    totals[t.shape]++;
    const k = Math.floor(t.x / CELL) * 100000 + Math.floor(t.z / CELL);
    let c = cells.get(k);
    if (!c) cells.set(k, c = { x: (Math.floor(t.x / CELL) + 0.5) * CELL, z: (Math.floor(t.z / CELL) + 0.5) * CELL, y: py[i], list: [] });
    c.list.push(i);
  });
  const cellList = [...cells.values()];
  const makeMesh = (name, geo, far, cap) => {
    const mesh = new THREE.InstancedMesh(geo, materials[+far], cap);
    mesh.name = `CouncilTrees_${name}_${far ? 'far' : 'near'}`;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    if (!far) geo.setAttribute('aPit', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
    mesh.frustumCulled = false; // (culled by cell below)
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  };
  const near = SHAPES.map((name, s) => makeMesh(name, buildModel(name, false), false, Math.max(1, Math.min(totals[s], 700))));
  // far off only four silhouettes (one draw each), coloured and stretched to each shape
  const CLASSES = ['broadleaf', 'lemongum', 'conifer', 'palm'];
  const classOf = SHAPES.map((name) => Math.max(0, CLASSES.indexOf(name)));
  const far = CLASSES.map((name, c) => makeMesh(name, buildModel(name, true, true), true,
    Math.max(1, Math.min(totals.reduce((sum, v, s) => sum + (classOf[s] === c ? v : 0), 0), 6000))));
  const extent = (geo) => {
    const p = geo.attributes.position, flag = geo.attributes.isPit;
    let w = 0, h = 0;
    for (let i = 0; i < p.count; i++) if (!flag.getX(i)) { w = Math.max(w, Math.hypot(p.getX(i), p.getZ(i))); h = Math.max(h, p.getY(i)); }
    return [w, h];
  };
  const farLook = SHAPES.map((name, s) => {
    const [w, h] = extent(near[s].geometry), [fw, fh] = extent(far[classOf[s]].geometry);
    return { sx: w / fw, sy: h / fh, color: new THREE.Color(MODELS[name].leaf) };
  });
  const meshes = [...near, ...far];

  const counts = new Array(meshes.length).fill(0);
  function put(i, s, l) {
    const k = l ? SHAPES.length + classOf[s] : s;
    const mesh = meshes[k];
    const c = counts[k];
    if (c >= mesh.instanceMatrix.count) return;
    counts[k] = c + 1;
    const m = mesh.instanceMatrix.array, src = i * 16;
    for (let j = 0; j < 16; j++) m[c * 16 + j] = mats[src + j];
    const col = mesh.instanceColor.array;
    if (!l) {
      for (let j = 0; j < 3; j++) col[c * 3 + j] = tints[i * 3 + j];
      mesh.geometry.attributes.aPit.array[c] = trees[i].pit === undefined ? 0 : 1;
      return;
    }
    const look = farLook[s];
    for (let j = 0; j < 3; j++) { m[c * 16 + j] *= look.sx; m[c * 16 + 4 + j] *= look.sy; m[c * 16 + 8 + j] *= look.sx; }
    col[c * 3] = tints[i * 3] * look.color.r;
    col[c * 3 + 1] = tints[i * 3 + 1] * look.color.g;
    col[c * 3 + 2] = tints[i * 3 + 2] * look.color.b;
  }

  const last = new THREE.Vector3(Infinity, 0, 0), lastDir = new THREE.Vector3(), dir = new THREE.Vector3();
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), sphere = new THREE.Sphere();
  function update(position, camera) {
    camera?.getWorldDirection(dir);
    if (position.distanceToSquared(last) < 9 && (!camera || dir.dot(lastDir) > 0.998)) return false;
    last.copy(position); lastDir.copy(dir);
    if (camera) {
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        camera.coordinateSystem);
    }
    counts.fill(0);
    // nearest cells first, so a full mesh drops the farthest trees
    const seen = [];
    for (const c of cellList) {
      const d = Math.hypot(c.x - position.x, c.z - position.z);
      if (d > FAR + CELL) continue;
      sphere.center.set(c.x, c.y + 8, c.z);
      sphere.radius = CELL * 0.71 + 32; // (room for the camera turning before the next refill)
      if (camera && !frustum.intersectsSphere(sphere)) continue;
      seen.push([d, c]);
    }
    seen.sort((a, b) => a[0] - b[0]);
    const nearOut = NEAR + BAND + 6, farIn = NEAR - 6;
    for (const [, c] of seen) {
      for (const i of c.list) {
        const dx = mats[i * 16 + 12] - position.x, dz = mats[i * 16 + 14] - position.z, d = Math.hypot(dx, dz);
        if (d < nearOut) put(i, trees[i].shape, 0);
        if (d > farIn && d < FAR + 8) put(i, trees[i].shape, 1);
      }
    }
    meshes.forEach((mesh, k) => {
      mesh.count = counts[k];
      mesh.visible = mesh.count > 0;
      if (!mesh.count) return;
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.attributes.aPit]) {
        if (!attr) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, mesh.count * attr.itemSize);
        attr.needsUpdate = true;
      }
    });
    return true;
  }
  update(new THREE.Vector3(0, 2, 0));
  group.traverse((o) => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
  const stats = { trees: n, triangles: meshes.map((m) => m.geometry.index.count / 3) };
  return { group, update, stats, meshes };
}

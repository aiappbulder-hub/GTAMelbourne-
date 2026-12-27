// Crown Melbourne's outside, after the real complex on the Yarra's south bank:
//  - the casino podium (OSM's outline of the whole block, held to 26 m by js/city-buildings.js): dark shopfront glass,
//    a bronze-gold band and a white light-box parapet, wrapped round the plain building just outside its walls;
//  - the Whiteman St face washed purple with a row of neon crowns, and the red CROWN canopy over its driveway;
//  - the drum over the Clarendon St corner wrapped in the giant sunburst crown sign, with an awning round its foot;
//  - purple neon-ringed drums on the roof by the river (the gas fire towers on the promenade are js/melb-night.js);
//  - Crown Towers, the curved cream hotel tower with a lit crown at its top, and a crown on Crown Metropol.
// Everything is drawn in a few meshes; the signs are canvas textures. createCrownComplex({ scene }) returns
// { group, colliders } (the tower's collider, for helicopters).
import * as THREE from 'three/webgpu';
import { GEO } from './melbourne-geodata.js';
import { terrainHeight } from './terrain.js';
import { crownShopfronts } from './grand-entrances.js';

const H = 26; // the podium's height

// The gas fire towers ("Gas Brigades") along the promenade: 8 square stone towers, evenly spaced on this line by the
// river. js/melb-night.js draws them and their fireballs; their colliders are made here.
const FIRE_LINE = [[-820, 463], [-926, 488], [-1115, 535]];
export const FIRE_TOWER = { n: 8, w: 2.8, h: 13.5 };
export function crownFirePoints() {
  const seg = [];
  let tot = 0;
  for (let i = 1; i < FIRE_LINE.length; i++) { const l = Math.hypot(FIRE_LINE[i][0] - FIRE_LINE[i - 1][0], FIRE_LINE[i][1] - FIRE_LINE[i - 1][1]); seg.push(l); tot += l; }
  const out = [];
  for (let k = 0; k < FIRE_TOWER.n; k++) {
    let d = Math.max(0, (tot * k) / (FIRE_TOWER.n - 1) - 1e-3), i = 0;
    while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
    const t = Math.min(1, d / seg[i]), a = FIRE_LINE[i], b = FIRE_LINE[i + 1];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[0] - a[0], b[1] - a[1])]);
  }
  return out;
}
const SKIN = 0.35; // the facade stands this far out from the building's walls

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A crown outline: a band and five points each with a ball, inside the box (x, y, w, h); dotted for the light-bulb look */
function drawCrown(g, x, y, w, h, { fill = null, stroke = '#fff', dots = true, lw = 4 } = {}) {
  const base = y + h, band = h * 0.22, top = y + h * 0.18;
  const pts = [];
  const tips = 5;
  pts.push([x, base - band]);
  for (let i = 0; i < tips; i++) {
    const tx = x + (w * i) / (tips - 1), vx = x + (w * (i + 0.5)) / (tips - 1);
    const ty = top + (i === 2 ? 0 : i === 1 || i === 3 ? h * 0.1 : h * 0.2);
    pts.push([tx, ty]);
    if (i < tips - 1) pts.push([vx, y + h * 0.5]);
  }
  pts.push([x + w, base - band]);
  g.lineWidth = lw; g.strokeStyle = stroke; g.lineJoin = 'round';
  g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  g.stroke();
  g.strokeRect(x, base - band, w, band);
  g.fillStyle = stroke;
  for (let i = 0; i < tips; i++) {
    const tx = x + (w * i) / (tips - 1), ty = top + (i === 2 ? 0 : i === 1 || i === 3 ? h * 0.1 : h * 0.2);
    g.beginPath(); g.arc(tx, ty - h * 0.07, h * 0.06, 0, Math.PI * 2); g.fill();
  }
  if (dots) for (let i = 0; i <= 12; i++) { g.beginPath(); g.arc(x + (w * i) / 12, base - band / 2, h * 0.025, 0, Math.PI * 2); g.fill(); }
}

export function createCrownComplex({ scene }) {
  const group = new THREE.Group();
  group.name = 'CrownComplex';
  const colliders = [];
  const site = GEO.landmarks['Crown Melbourne'];
  if (!site || !site.ring) return { group, colliders };
  scene.add(group);
  const R = [];
  for (let i = 0; i < site.ring.length; i += 2) R.push([site.ring[i], site.ring[i + 1]]);
  let A = 0;
  for (let i = 0; i < R.length; i++) { const [ax, az] = R[i], [bx, bz] = R[(i + 1) % R.length]; A += ax * bz - bx * az; }
  const sgn = A > 0 ? 1 : -1;
  // each wall: its ends, length, outward normal and direction
  const walls = R.map(([ax, az], i) => {
    const [bx, bz] = R[(i + 1) % R.length], L = Math.hypot(bx - ax, bz - az) || 1;
    return { ax, az, bx, bz, L, nx: (sgn * (bz - az)) / L, nz: (-sgn * (bx - ax)) / L, ux: (bx - ax) / L, uz: (bz - az) / L };
  });

  // ---- 1. the podium skin: walls in vertex-coloured bands ----------------------------------------------------------
  const C = (hex) => new THREE.Color(hex);
  const pos = [], col = [];
  const quad = (a, b, c, d, color) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
  };
  const BANDS = [[0, 1.2, C(0x2c2622)], [1.2, 8.2, C(0x24303c)], [8.2, 9.0, C(0x1a1613)], [9.0, 20.6, C(0xa87b3a)], [20.6, 21.2, C(0x6e5228)], [21.2, 25.4, C(0xe8ecee)], [25.4, H, C(0x5a5652)]];
  for (const w of walls) {
    const ox = w.nx * SKIN, oz = w.nz * SKIN;
    for (const [y0, y1, c] of BANDS) {
      // shade by facing so the bands read in flat light
      const k = 0.82 + 0.18 * Math.max(0, -w.nz * 0.6 + w.nx * 0.4);
      const cc = c.clone().multiplyScalar(k);
      quad([w.ax + ox, y0, w.az + oz], [w.bx + ox, y0, w.bz + oz], [w.bx + ox, y1, w.bz + oz], [w.ax + ox, y1, w.az + oz], cc);
      quad([w.ax + ox, y1, w.az + oz], [w.bx + ox, y1, w.bz + oz], [w.bx + ox, y0, w.bz + oz], [w.ax + ox, y0, w.az + oz], cc); // both faces
    }
  }
  const skinGeo = new THREE.BufferGeometry();
  skinGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  skinGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  skinGeo.computeVertexNormals();
  const skinMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 });
  const skin = new THREE.Mesh(skinGeo, skinMat);
  skin.name = 'CrownPodium';
  group.add(skin);
  // the roof
  {
    const shape = new THREE.Shape();
    R.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const roof = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ color: 0x55514c, roughness: 0.9 }));
    roof.position.y = H + 0.05;
    group.add(roof);
  }

  // the shopfronts along the street and the river (js/grand-entrances.js), clear of the casino's own doors and the driveway's canopy
  const shops = crownShopfronts(walls, SKIN, (x, z) => terrainHeight(x, z) + 0.22, (x, z) => Math.hypot(x + 870.5, z - 502) < 10.5);
  group.add(shops.group);

  // ---- 2. the Whiteman St face: purple wash, a row of neon crowns, the red CROWN canopy -----------------------------
  const south = walls.filter((w) => w.nz > 0.55 && w.L > 25).sort((a, b) => b.L - a.L);
  const crownRowTex = canvasTex(2048, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#4b3bb8'); gr.addColorStop(1, '#8a5ad8');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.shadowColor = '#ff7ad9'; g.shadowBlur = 18;
    for (let i = 0; i < 8; i++) drawCrown(g, 60 + i * 250, 40, 150, 170, { stroke: '#ffd8f4', lw: 6 });
  });
  for (const w of south.slice(0, 2)) {
    const len = w.L - 6, mid = [(w.ax + w.bx) / 2, (w.az + w.bz) / 2];
    const tex = crownRowTex.clone(); tex.needsUpdate = true; tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(Math.max(1, len / 90), 1);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 11.4), new THREE.MeshBasicNodeMaterial({ map: tex }));
    p.position.set(mid[0] + w.nx * (SKIN + 0.12), 14.8, mid[1] + w.nz * (SKIN + 0.12));
    p.rotation.y = Math.atan2(w.nx, w.nz);
    group.add(p);
  }
  if (south[0]) {
    const w = south[0], mid = [(w.ax + w.bx) / 2, (w.az + w.bz) / 2], yaw = Math.atan2(w.nx, w.nz);
    const canopy = new THREE.Group();
    canopy.position.set(mid[0] + w.nx * SKIN, 0, mid[1] + w.nz * SKIN);
    canopy.rotation.y = yaw; // local +z: out from the wall
    const roofM = new THREE.MeshStandardNodeMaterial({ color: 0x3b3236, roughness: 0.6, metalness: 0.4 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(34, 1.1, 13), roofM); slab.position.set(0, 6.6, 6.5); canopy.add(slab);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(33, 12), new THREE.MeshBasicNodeMaterial({ color: 0xffd9a0 })); under.rotation.x = Math.PI / 2; under.position.set(0, 6.03, 6.5); canopy.add(under);
    for (const x of [-15, -5, 5, 15]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 6.1, 10), roofM); post.position.set(x, 3.05, 12.2); canopy.add(post); }
    const signTex = canvasTex(1024, 220, (g, w2, h2) => {
      g.fillStyle = '#c4101c'; g.fillRect(0, 0, w2, h2);
      g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 14; g.font = '700 150px "Playfair Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CROWN', w2 / 2, h2 / 2 + 8);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), new THREE.MeshBasicNodeMaterial({ map: signTex }));
    sign.position.set(0, 8.6, 13.05); canopy.add(sign);
    const back = new THREE.Mesh(new THREE.BoxGeometry(14.4, 3.4, 0.3), roofM); back.position.set(0, 8.6, 12.85); canopy.add(back);
    group.add(canopy);
    // the canopy's posts, solid
    for (const x of [-15, -5, 5, 15]) {
      const px = canopy.position.x + Math.cos(yaw) * x + Math.sin(yaw) * 12.2, pz = canopy.position.z - Math.sin(yaw) * x + Math.cos(yaw) * 12.2;
      colliders.push({ minX: px - 0.35, maxX: px + 0.35, minZ: pz - 0.35, maxZ: pz + 0.35, minY: 0, maxY: 6.2, landmark: 'Crown canopy post' });
    }
  }

  // ---- 3. the drum on the Clarendon St corner and its giant sunburst crown sign ------------------------------------
  {
    // the corner furthest south-west (Clarendon St x Whiteman St)
    let corner = R[0];
    for (const p of R) if (p[1] - p[0] > corner[1] - corner[0]) corner = p;
    const dir = Math.atan2(-0.72, 0.69); // facing south-west (out from the corner)
    const cx = corner[0] - 0.72 * 4, cz = corner[1] + 0.69 * 4, RAD = 11;
    // it hangs over the slip lane and the footpath, so it starts above them: an awning goes round its foot, and cars, trams and
    // people pass underneath
    const LIFT = terrainHeight(cx, cz) + 7.6, OUT = RAD + 1.9, top = LIFT + 27;
    const drumM = new THREE.MeshStandardNodeMaterial({ color: 0x4a3426, roughness: 0.35, metalness: 0.5 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(RAD, RAD, top - LIFT, 40), drumM); drum.position.set(cx, (top + LIFT) / 2, cz); group.add(drum);
    const awning = new THREE.Mesh(new THREE.CylinderGeometry(RAD + 0.4, OUT, 0.9, 48), new THREE.MeshStandardNodeMaterial({ color: 0xa87b3a, roughness: 0.35, metalness: 0.6 }));
    awning.position.set(cx, LIFT - 0.15, cz); group.add(awning);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(OUT + 0.05, OUT + 0.05, 0.22, 48, 1, true), new THREE.MeshBasicNodeMaterial({ color: 0xffd58a })); // (a line of light round its edge)
    lip.position.set(cx, LIFT - 0.52, cz); group.add(lip);
    const soffitTex = canvasTex(512, 512, (g, w) => { // its underside: gold ribs and rings of lamps
      g.fillStyle = '#6b4a24'; g.fillRect(0, 0, w, w);
      g.translate(w / 2, w / 2); g.strokeStyle = '#a87b3a'; g.lineWidth = 3;
      for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 40, Math.sin(a) * 40); g.lineTo(Math.cos(a) * 256, Math.sin(a) * 256); g.stroke(); }
      g.fillStyle = '#fff0c8'; g.shadowColor = '#ffd58a'; g.shadowBlur = 14;
      for (const [rad, n] of [[70, 8], [140, 16], [212, 32]]) for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * rad, Math.sin(a) * rad, 6, 0, 7); g.fill(); }
    });
    const soffit = new THREE.Mesh(new THREE.CircleGeometry(OUT, 48), new THREE.MeshBasicNodeMaterial({ map: soffitTex }));
    soffit.rotation.x = Math.PI / 2; soffit.position.set(cx, LIFT - 0.62, cz); group.add(soffit);
    const sunTex = canvasTex(1024, 1280, (g, w, h) => {
      g.fillStyle = '#1d2a8a'; g.fillRect(0, 0, w, h);
      const ox = w / 2, oy = h * 0.47;
      const cols = ['#ff2d55', '#ff6a3d', '#ffb03a', '#ff3d8a', '#e0206a'];
      for (let i = 0; i < 72; i++) {
        const a0 = (i / 72) * Math.PI * 2, a1 = ((i + 0.5) / 72) * Math.PI * 2;
        g.fillStyle = cols[i % cols.length];
        g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a0) * 1400, oy + Math.sin(a0) * 1400); g.lineTo(ox + Math.cos(a1) * 1400, oy + Math.sin(a1) * 1400); g.closePath(); g.fill();
      }
      const rg = g.createRadialGradient(ox, oy, 40, ox, oy, 520); rg.addColorStop(0, 'rgba(255,240,200,0.9)'); rg.addColorStop(0.5, 'rgba(255,120,80,0.2)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffffff'; g.lineWidth = 26; g.strokeRect(13, 13, w - 26, h - 26);
      g.fillStyle = '#fff'; for (let x = 40; x < w; x += 46) { for (const y of [30, h - 30]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } }
      g.shadowColor = '#fff'; g.shadowBlur = 24;
      drawCrown(g, 230, 260, 560, 430, { fill: 'rgba(255,255,255,0.18)', stroke: '#ffffff', lw: 18 });
      g.font = '700 220px "Playfair Display", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
      g.fillText('CROWN', w / 2, h * 0.83);
    });
    const ARC = 1.55; // radians of the drum the sign wraps
    const signGeo = new THREE.CylinderGeometry(RAD + 0.35, RAD + 0.35, 24, 32, 1, true, -ARC / 2, ARC);
    const sign = new THREE.Mesh(signGeo, new THREE.MeshBasicNodeMaterial({ map: sunTex }));
    sign.position.set(cx, LIFT + 13, cz); sign.rotation.y = dir; group.add(sign);
    // the steel frame round the sign
    const frameM = new THREE.MeshStandardNodeMaterial({ color: 0x8c8f94, metalness: 0.8, roughness: 0.35 });
    for (const a of [-ARC / 2 - 0.08, ARC / 2 + 0.08]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, top + 4 - LIFT, 0.6), frameM);
      post.position.set(cx + Math.sin(dir + a) * (RAD + 0.9), (top + 4 + LIFT) / 2, cz + Math.cos(dir + a) * (RAD + 0.9)); group.add(post);
    }
    for (const [hx, hz] of [[RAD, RAD * 0.38], [RAD * 0.71, RAD * 0.71], [RAD * 0.38, RAD]]) colliders.push({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, minY: LIFT - 0.7, maxY: top, landmark: 'Crown sign drum' }); // (round, and only up there)
  }

  // ---- 4. purple neon-ringed drums on the roof by the river ---------------------------------------------------------
  {
    const north = walls.filter((w) => w.nz < -0.55 && w.L > 20);
    const ringM = new THREE.MeshBasicNodeMaterial({ color: 0xb48cff });
    const drumM = new THREE.MeshStandardNodeMaterial({ color: 0xe6e6ea, roughness: 0.5 });
    for (const w of north.slice(0, 4)) {
      const x = (w.ax + w.bx) / 2 - w.nx * 9, z = (w.az + w.bz) / 2 - w.nz * 9;
      const d = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 9, 28), drumM); d.position.set(x, H + 4.5, z); group.add(d);
      for (const y of [2.4, 5.2, 8.0]) { const r = new THREE.Mesh(new THREE.TorusGeometry(4.55, 0.22, 6, 40), ringM); r.rotation.x = Math.PI / 2; r.position.set(x, H + y, z); group.add(r); }
    }
  }

  // ---- 5. Crown Towers: the curved cream hotel tower with a crown at its top ---------------------------------------
  const crownTex = canvasTex(512, 420, (g, w, h) => { g.clearRect(0, 0, w, h); g.shadowColor = '#fff'; g.shadowBlur = 20; drawCrown(g, 60, 50, 392, 320, { fill: 'rgba(255,255,255,0.25)', stroke: '#ffffff', lw: 14 }); });
  const crownMat = new THREE.MeshBasicNodeMaterial({ map: crownTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  {
    // the tower stands on the podium's east part by Queensbridge St, its curved face to the river (north-west)
    const TX = -800, TZ = 540, TOP = 152, W = 46, D = 26;
    const facadeTex = canvasTex(512, 1024, (g, w, h) => {
      g.fillStyle = '#e7dfcb'; g.fillRect(0, 0, w, h);
      const floors = 32, fh = h / floors;
      for (let f = 0; f < floors; f++) for (let i = 0; i < 16; i++) {
        const lit = Math.random() < 0.45;
        g.fillStyle = lit ? `hsl(${38 + Math.random() * 10}, 80%, ${62 + Math.random() * 18}%)` : '#2f3846';
        g.fillRect(i * (w / 16) + 3, f * fh + fh * 0.28, w / 16 - 6, fh * 0.52);
      }
    });
    facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping;
    // plan: a half-ellipse front (towards -z local) on a straight back
    const shape = new THREE.Shape();
    const N = 24;
    for (let i = 0; i <= N; i++) { const a = Math.PI + (i / N) * Math.PI; const px = Math.cos(a) * (W / 2), pz = Math.sin(a) * D * 0.75; i ? shape.lineTo(px, pz) : shape.moveTo(px, pz); }
    shape.lineTo(W / 2, D * 0.25); shape.lineTo(-W / 2, D * 0.25); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: TOP - H, bevelEnabled: false, curveSegments: 1 });
    geo.rotateX(-Math.PI / 2); // extrude along +y; the shape's y becomes -z
    // UVs: wrap the facade by plan distance, floors up the height
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); uv.setXY(i, (Math.atan2(z, x) / Math.PI + 1) * 3, y / (TOP - H)); }
    const towerMat = new THREE.MeshStandardNodeMaterial({ map: facadeTex, emissiveMap: facadeTex, emissive: new THREE.Color(0x6a5a40), roughness: 0.6 });
    const tower = new THREE.Mesh(geo, towerMat);
    const yaw = Math.atan2(-0.62, -0.78); // local +z (the curved face) towards the river (north-west)
    tower.position.set(TX, H, TZ); tower.rotation.y = yaw;
    tower.name = 'CrownTowers';
    group.add(tower);
    // the white spine up the curved face, rising above the roof, with the crown on it
    const spine = new THREE.Mesh(new THREE.BoxGeometry(7, TOP - H + 12, 3), new THREE.MeshStandardNodeMaterial({ color: 0xf2efe8, roughness: 0.5 }));
    const front = [Math.sin(yaw) * D * 0.75, Math.cos(yaw) * D * 0.75]; // the curve's crest (local +z)
    spine.position.set(TX + front[0] * 1.02, H + (TOP - H + 12) / 2, TZ + front[1] * 1.02); spine.rotation.y = yaw; group.add(spine);
    const cr = new THREE.Mesh(new THREE.PlaneGeometry(10, 8.2), crownMat);
    cr.position.set(TX + front[0] * 1.1, TOP + 5, TZ + front[1] * 1.1); cr.rotation.y = yaw; group.add(cr);
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 4, D * 0.5), new THREE.MeshStandardNodeMaterial({ color: 0xd9d3c4 }));
    roofCap.position.set(TX, TOP + 2, TZ); roofCap.rotation.y = yaw; group.add(roofCap);
    colliders.push({ minX: TX - W / 2, maxX: TX + W / 2, minZ: TZ - W / 2, maxZ: TZ + W / 2, minY: H, maxY: TOP + 4, landmark: 'Crown Towers' });
  }
  // ---- 6. a crown on top of Crown Metropol (Whiteman St x Clarendon St) --------------------------------------------
  {
    const cr = new THREE.Mesh(new THREE.PlaneGeometry(9, 7.4), crownMat);
    cr.position.set(-1196, 113, 826); cr.rotation.y = Math.PI * 0.8; group.add(cr);
  }
  for (const [x, z] of crownFirePoints()) {
    const r = FIRE_TOWER.w / 2 + 0.05;
    colliders.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, minY: 0, maxY: FIRE_TOWER.h + 1.2, landmark: 'Crown fire tower' });
  }
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = o.material && !o.material.isMeshBasicMaterial; } });
  return { group, colliders };
}

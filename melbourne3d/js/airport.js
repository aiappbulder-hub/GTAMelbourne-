// Melbourne Airport, compact, on its own platform at the north-west edge of the map (js/airport-data.js says where and why):
// a runway with its markings and lights, a taxiway, an apron with nine gates and their jet bridges, a glass-fronted terminal
// with a covered kerb to be dropped off at, a control tower, hangars, a car park and a chain-link fence with an open gate
// through to the hangars, where the light plane you can fly stands (js/light-plane.js). Airliners come and go
// (js/airport-traffic.js). You get there along Airport Drive, by the GPS, or from the Teleport menu.
//
// Cost: nothing is built until the camera is within BUILD metres, and it is all thrown away past DROP. The fixed scenery
// is one mesh per material (about ten draws); the ground (`airportGround`) and the colliders are numbers and always there.
import * as THREE from 'three/webgpu';
import { texture, uv, attribute, positionWorld, vec3, float } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { Q, QUALITY, POTATO } from './quality.js';
import { AP, RUNWAY, TAXI, GATES, STAND, DRIVE, LANE, airportGround, offPlatform } from './airport-data.js';
import { box, tint, carGeometry, tugGeometry, cartGeometry, paintedMaterial, plainMaterial, lightPlaneGeometry, herd, JET } from './airport-models.js';
import { createAirportTraffic } from './airport-traffic.js';
import { createLightPlane } from './light-plane.js';
import { createPlacedPeople } from './placed-people.js';

const BUILD = POTATO ? 1000 : 1500, DROP = BUILD + 350;
const Y = AP.y, T = { x0: -3090, x1: -2530, z0: -3650, z1: -3605, h: 14 }; // T: the terminal
const TOWER = { x: -2470, z: -3622 }, HANGARS = [-3388, -3340, -3292], HZ = -3632; // (the hangars' middles)
const GATE = { x: -3175, w: 7, z: -3600 }; // the open gate in the fence, by the hangars
const PARK = { x0: -3050, x1: -2690, z0: -3570, z1: -3506 };
const KERB_Z = -3590, LOOP_Z = -3492, IN_X = -3150, OUT_X = -2490;

function canvas(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const rnd = (i, k = 0) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Flat coloured quads on the ground, in one buffer */
class Flat {
  constructor() { this.p = []; this.c = []; this.col = new THREE.Color(); }
  quad(a, b, c, d, hex) { this.col.set(hex); for (const v of [a, b, c, a, c, d]) { this.p.push(v[0], v[2] ?? 0, v[1]); this.c.push(this.col.r, this.col.g, this.col.b); } }
  rect(x0, z0, x1, z1, hex, y = 0) { this.quad([x0, z0, y], [x0, z1, y], [x1, z1, y], [x1, z0, y], hex); }
  /** A line along points, w wide */
  line(P, w, hex, y = 0, gap = 0) {
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz * w / 2, nz = ux * w / 2;
      for (let s = 0; s < L; s += gap ? gap * 2 : L) { const e = Math.min(L, s + (gap || L)); this.quad([ax + ux * s + nx, az + uz * s + nz, y], [ax + ux * e + nx, az + uz * e + nz, y], [ax + ux * e - nx, az + uz * e - nz, y], [ax + ux * s - nx, az + uz * s - nz, y], hex); }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    // every face up
    const p = this.p; for (let i = 0; i < p.length; i += 9) { const up = (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]); if (up < 0) for (let k = 0; k < 3; k++) { const q = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = q; } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    return g;
  }
}

function build({ uNight }) {
  const group = new THREE.Group(); group.name = 'Airport';
  const own = []; // to dispose
  const keep = (o) => { own.push(o); return o; };
  const add = (geo, mat, name, order = 0) => { const m = new THREE.Mesh(keep(geo), mat); m.name = name; m.renderOrder = order; m.matrixAutoUpdate = false; group.add(m); return m; };
  const grain = keep(canvas(128, 128, (c, w, h) => { c.fillStyle = '#e4e4e4'; c.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { const v = 200 + (rnd(i, 1) * 55 | 0); c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(rnd(i, 2) * w, rnd(i, 3) * h, 2, 2); } }, true));
  const ground = (bias) => { const m = keep(new THREE.MeshStandardNodeMaterial({ roughness: 0.95, polygonOffset: bias > 0, polygonOffsetFactor: -bias, polygonOffsetUnits: -bias * 2 })); m.colorNode = attribute('color', 'vec3').mul(texture(grain, positionWorld.xz.mul(0.13)).rgb).mul(texture(grain, positionWorld.xz.mul(0.011)).rgb.mul(0.5).add(0.52)); return m; };

  // ---- the ground: grass and its bank, then tarmac and concrete, then paint
  const grass = new Flat(), tar = new Flat(), paint = new Flat(), G = 0x6f8248, RUN = 0x3b3d40, TAX = 0x4a4c4f, CON = 0x9a9891, ROAD = 0x3e4043, WHITE = 0xf2f2ec, YEL = 0xf0b51e;
  grass.rect(AP.x0, AP.z0, AP.x1, AP.z1, G);
  { // the bank down to the hills
    const ring = [], n = 24;
    const side = (a, b) => { for (let i = 0; i < n; i++) ring.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); };
    side([AP.x0, AP.z0], [AP.x1, AP.z0]); side([AP.x1, AP.z0], [AP.x1, AP.z1]); side([AP.x1, AP.z1], [AP.x0, AP.z1]); side([AP.x0, AP.z1], [AP.x0, AP.z0]);
    const cx = (AP.x0 + AP.x1) / 2, cz = (AP.z0 + AP.z1) / 2;
    const out = ring.map(([x, z]) => { const ex = x === AP.x0 ? -1 : x === AP.x1 ? 1 : 0, ez = z === AP.z0 ? -1 : z === AP.z1 ? 1 : 0, X = x + ex * AP.skirt, Z = z + ez * AP.skirt; return [X, Z, terrainHeight(X, Z) - 0.25 - Y]; });
    void cx; void cz;
    ring.forEach((a, i) => { const j = (i + 1) % ring.length; grass.quad([...a, 0], [...ring[j], 0], out[j], out[i], 0x64763f); });
  }
  const R0 = RUNWAY.z - RUNWAY.w / 2, R1 = RUNWAY.z + RUNWAY.w / 2, T0 = TAXI.z - 11, T1 = TAXI.z + 11;
  tar.rect(RUNWAY.x0 - 15, R0 - 4, RUNWAY.x1 + 15, R1 + 4, 0x55585a, 0.01); // shoulders
  tar.rect(RUNWAY.x0, R0, RUNWAY.x1, R1, RUN, 0.02);
  tar.rect(-3411, T0, -2119, T1, TAX, 0.02);
  for (const x of [-3400, -2750, -2130]) tar.rect(x - 11, R1, x + 11, T0, TAX, 0.02);
  tar.rect(-3140, T1, -2440, T.z0 + 3, CON, 0.02); tar.rect(-3420, T1, -3190, -3606, CON, 0.02); // apron, and the hangars'
  for (let x = -3130; x < -2440; x += 10) tar.line([[x, T1], [x, T.z0]], 0.12, 0x7c7a74, 0.03); // its joints
  for (let z = T1 + 10; z < T.z0; z += 10) tar.line([[-3140, z], [-2440, z]], 0.12, 0x7c7a74, 0.03);
  // roads: in, along the kerb, out and round; the car park; through the gate to the hangars
  tar.rect(IN_X - 5, KERB_Z - 7, IN_X + 5, AP.z1, ROAD, 0.02); tar.rect(IN_X - 5, KERB_Z - 7, OUT_X + 5, KERB_Z + 7, ROAD, 0.021);
  tar.rect(OUT_X - 5, KERB_Z, OUT_X + 5, LOOP_Z + 5, ROAD, 0.02); tar.rect(IN_X, LOOP_Z - 5, OUT_X + 5, LOOP_Z + 5, ROAD, 0.021);
  tar.rect(PARK.x0, PARK.z0, PARK.x1, PARK.z1, 0x505356, 0.02); tar.rect(-2990, PARK.z1, -2980, LOOP_Z, 0x505356, 0.02); tar.rect(-2760, PARK.z1, -2750, LOOP_Z, 0x505356, 0.02);
  tar.rect(GATE.x - 4.5, -3650, GATE.x + 4.5, KERB_Z + 4, ROAD, 0.02); tar.rect(GATE.x - 4.5, KERB_Z - 4, IN_X, KERB_Z + 4, ROAD, 0.02); tar.rect(-3195, -3694, GATE.x + 4.5, -3650, CON, 0.02);
  tar.rect(TOWER.x - 16, TOWER.z - 14, TOWER.x + 16, TOWER.z + 16, CON, 0.02);

  // runway paint: edges, centre line, threshold bars, aiming points, numbers
  paint.line([[RUNWAY.x0 + 8, R0 + 1.4], [RUNWAY.x1 - 8, R0 + 1.4]], 0.9, WHITE); paint.line([[RUNWAY.x0 + 8, R1 - 1.4], [RUNWAY.x1 - 8, R1 - 1.4]], 0.9, WHITE);
  for (let x = RUNWAY.x0 + 95; x < RUNWAY.x1 - 90; x += 50) paint.rect(x, RUNWAY.z - 0.45, x + 30, RUNWAY.z + 0.45, WHITE);
  for (const [x, s] of [[RUNWAY.x0, 1], [RUNWAY.x1, -1]]) {
    for (let k = 0; k < 12; k++) { const z = RUNWAY.z - 19.2 + k * 3.4 + (k > 5 ? 1 : 0); paint.rect(Math.min(x + s * 10, x + s * 40), z - 0.9, Math.max(x + s * 10, x + s * 40), z + 0.9, WHITE); }
    for (const q of [-1, 1]) paint.rect(Math.min(x + s * 230, x + s * 275), RUNWAY.z + q * 9 - 3, Math.max(x + s * 230, x + s * 275), RUNWAY.z + q * 9 + 3, WHITE);
  }
  { // the numbers, read by a pilot landing over them: strokes on a 4 x 9 m figure
    const DIG = { 0: [[0, 0, 0, 9], [0, 9, 4, 9], [4, 9, 4, 0], [4, 0, 0, 0]], 9: [[4, 0, 4, 9], [4, 9, 0, 9], [0, 9, 0, 4.6], [0, 4.6, 4, 4.6]], 2: [[0, 9, 4, 9], [4, 9, 4, 4.8], [4, 4.8, 0, 4.2], [0, 4.2, 0, 0], [0, 0, 4, 0]], 7: [[0, 9, 4, 9], [4, 9, 1.4, 0]] };
    const draw = (txt, x, s) => [...txt].forEach((ch, i) => { for (const [a, b, c, d] of DIG[ch]) { const at = (u, v) => [x + s * v * 1.3, RUNWAY.z + s * ((u - 2) * 1.3 + (i ? 4 : -4))]; paint.line([at(a, b), at(c, d)], 1.1, WHITE); } });
    draw('09', RUNWAY.x0 + 48, 1); draw('27', RUNWAY.x1 - 48, -1);
  }
  // taxi lines, holding points, stands
  paint.line([[-3400, TAXI.z], [-2130, TAXI.z]], 0.35, YEL);
  for (const x of [-3400, -2750, -2130]) { paint.line([[x, RUNWAY.z], [x, TAXI.z]], 0.35, YEL); for (const o of [0, 1]) paint.line([[x - 11, R1 + 20 + o], [x + 11, R1 + 20 + o]], 0.35, YEL, 0, o ? 1 : 0); }
  for (const g of GATES) { paint.line([[g.x, TAXI.z], [g.x, g.z + 19]], 0.3, YEL); paint.line([[g.x - 4, g.z + 14], [g.x + 4, g.z + 14]], 0.4, YEL); for (const s of [-1, 1]) paint.line([[g.x + s * 24, T1 + 24], [g.x + s * 24, g.z + 24]], 0.25, 0xc8332a); }
  paint.line([[STAND.x, TAXI.z], [STAND.x, STAND.z + 4]], 0.25, YEL); for (const o of [-24, 24, 48]) paint.line([[STAND.x + o, STAND.z - 6], [STAND.x + o, STAND.z + 5]], 0.2, YEL);
  // roads and the car park
  paint.line([[IN_X, KERB_Z + 9], [IN_X, AP.z1]], 0.14, WHITE, 0, 3); paint.line([[IN_X + 8, KERB_Z], [OUT_X - 8, KERB_Z]], 0.14, WHITE, 0, 3); paint.line([[IN_X + 8, LOOP_Z], [OUT_X - 8, LOOP_Z]], 0.14, WHITE, 0, 3);
  for (const x of [-2958, -2850, -2662]) for (let k = 0; k < 9; k++) paint.rect(x - 2, KERB_Z - 6.4 + k * 1.5, x + 2, KERB_Z - 5.6 + k * 1.5, WHITE); // crossings
  const bays = [];
  for (const [z, f] of [[PARK.z0 + 3, 1], [PARK.z0 + 22, 1], [PARK.z0 + 27.5, -1], [PARK.z1 - 14.5, 1], [PARK.z1 - 3, -1]]) for (let x = PARK.x0 + 4; x < PARK.x1 - 4; x += 2.8) { paint.rect(x - 1.45, z - 2.5, x - 1.35, z + 2.5, WHITE); bays.push([x, z, f]); }
  const at = (m) => { m.position.y = Y; m.updateMatrix(); return m; };
  at(add(grass.geometry(), ground(0), 'AirportGrass')); at(add(tar.geometry(), ground(1), 'AirportTarmac', 1)); 
  { const m = keep(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })); const g = at(add(paint.geometry(), m, 'AirportPaint', 2)); g.position.y += 0.035; g.updateMatrix(); }

  // ---- Airport Drive, draped, with its banks
  {
    const r = new Flat(), p = new Flat(), edge = DRIVE.map((a, i) => { const b = DRIVE[Math.min(DRIVE.length - 1, i + 1)], c = DRIVE[Math.max(0, i - 1)], L = Math.hypot(b.x - c.x, b.z - c.z) || 1; return { a, nx: -(b.z - c.z) / L, nz: (b.x - c.x) / L }; });
    const P = (e, o, dy = 0) => [e.a.x + e.nx * o, e.a.z + e.nz * o, e.a.y + dy];
    const low = (e, o) => { const x = e.a.x + e.nx * o, z = e.a.z + e.nz * o; return [x, z, Math.min(terrainHeight(x, z), e.a.y) - 0.25]; };
    for (let i = 0; i + 1 < edge.length; i++) {
      const e = edge[i], f = edge[i + 1], W = LANE + 0.9;
      r.quad(P(e, -LANE), P(f, -LANE), P(f, LANE), P(e, LANE), ROAD);
      for (const s of [-1, 1]) { r.quad(P(e, s * LANE), P(f, s * LANE), P(f, s * W), P(e, s * W), 0x8a857a); r.quad(P(e, s * W), P(f, s * W), low(f, s * (W + 6)), low(e, s * (W + 6)), 0x64763f); p.quad(P(e, s * (LANE - 0.3), 0.03), P(f, s * (LANE - 0.3), 0.03), P(f, s * (LANE - 0.45), 0.03), P(e, s * (LANE - 0.45), 0.03), WHITE); }
      if (i % 2 === 0) p.quad(P(e, -0.07, 0.03), P(f, -0.07, 0.03), P(f, 0.07, 0.03), P(e, 0.07, 0.03), WHITE);
    }
    add(r.geometry(), ground(1), 'AirportDrive', 1);
    add(p.geometry(), keep(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })), 'AirportDrivePaint', 2);
  }

  // ---- the buildings: solid parts in one mesh, glass in another
  const S = [], glassParts = [], B = (w, h, d, x, y, z, hex) => S.push(box(w, h, d, x, Y + y + h / 2, z, hex));
  const pane = (x0, z0, x1, z1, y0, y1, nu, nv) => { // a glass wall, its uv in panes
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x0, Y + y0, z0, x1, Y + y0, z1, x1, Y + y1, z1, x0, Y + y1, z0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, nu, 0, nu, nv, 0, nv], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); glassParts.push(g);
  };
  const TX = (T.x0 + T.x1) / 2, TW = T.x1 - T.x0, TD = T.z1 - T.z0, TZ = (T.z0 + T.z1) / 2, CREAM = 0xdfe2e4, STEEL = 0x6b747c, DARK = 0x2a3036;
  B(TW - 0.6, T.h - 1, TD - 0.6, TX, 0, TZ, 0x39434c); // the hall behind the glass
  B(TW + 0.4, 0.7, TD + 0.4, TX, 0, TZ, 0x8d918f); B(TW + 0.5, 0.9, TD + 0.5, TX, 5.6, TZ, CREAM); // plinth, first floor band
  pane(T.x0, T.z1 + 0.05, T.x1, T.z1 + 0.05, 0.7, T.h - 0.6, TW / 8, 3); pane(T.x1, T.z0 - 0.05, T.x0, T.z0 - 0.05, 0.7, T.h - 0.6, TW / 8, 3);
  pane(T.x1 + 0.05, T.z1, T.x1 + 0.05, T.z0, 0.7, T.h - 0.6, TD / 8, 3); pane(T.x0 - 0.05, T.z0, T.x0 - 0.05, T.z1, 0.7, T.h - 0.6, TD / 8, 3);
  { // the roof: long low waves, oversailing the kerb
    const n = 84, pos = [], idx = [], z0 = T.z0 - 4, z1 = T.z1 + 10, top = (x) => T.h + 1.5 + Math.sin(((x - T.x0) / TW) * Math.PI * 14) * 1.1;
    for (let i = 0; i <= n; i++) { const x = T.x0 - 5 + ((TW + 10) * i) / n, y = Y + top(x); pos.push(x, y, z0, x, y + 1.6, TZ, x, y, z1, x, y - 0.7, z0, x, y - 0.7, z1); }
    for (let i = 0; i < n; i++) { const a = i * 5, b = a + 5; idx.push(a, a + 1, b + 1, a, b + 1, b, a + 1, a + 2, b + 2, a + 1, b + 2, b + 1, a + 2, a + 4, b + 4, a + 2, b + 4, b + 2, a + 3, a, b, a + 3, b, b + 3, a + 4, a + 3, b + 3, a + 4, b + 3, b + 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); S.push(tint(g, 0xe9ecee));
    for (const x of [T.x0 - 5, T.x1 + 5]) B(0.3, 2.4, z1 - z0, x, T.h - 0.2 + Math.sin(((x - T.x0) / TW) * Math.PI * 14), (z0 + z1) / 2, 0xe9ecee);
    for (let x = T.x0 + 8; x < T.x1; x += 32) S.push(tint(new THREE.CylinderGeometry(0.3, 0.3, T.h + 1, 8).translate(x, Y + (T.h + 1) / 2, -3598.4), 0xf0f2f3)); // columns at the kerb
  }
  B(TW + 6, 0.16, 8, TX, 0, -3601, 0xb5b1a8); // the footpath at the doors
  B(TW * 0.8, 0.35, 5.6, TX, 4.6, -3600.4, 0xcfd4d7); // its canopy
  for (const x of [-2958, -2850, -2662]) { B(9, 3.6, 0.5, x, 0.16, T.z1 + 0.3, 0x9fb4c0); B(10, 0.4, 1.2, x, 3.7, T.z1 + 0.4, 0xe0a312); }
  for (const g of GATES) { // jet bridges: a round-house at the terminal, the tunnel, the cab at the door, its wheels
    const dx = g.x + JET.door[0] + 0.4, dz = g.z + JET.door[2], sx = g.x + 15, sz = T.z0 + 0.5, L = Math.hypot(dx - sx, dz - sz), a = Math.atan2(dx - sx, dz - sz);
    const tun = box(2.6, 2.7, L, 0, 0, 0, 0xd3d7da); tun.rotateY(a).translate((sx + dx) / 2, Y + 4.6, (sz + dz) / 2); S.push(tun);
    const win = box(2.7, 0.8, L * 0.8, 0, 0.2, 0, 0x2b3a46); win.rotateY(a).translate((sx + dx) / 2, Y + 4.6, (sz + dz) / 2); S.push(win);
    S.push(tint(new THREE.CylinderGeometry(2.3, 2.3, 3.4, 12).translate(sx, Y + 4.7, sz - 1), 0xc3c9cd), tint(new THREE.CylinderGeometry(0.6, 0.6, 3.2, 8).translate(sx, Y + 1.6, sz - 1), STEEL));
    const cab = box(3.2, 3.2, 3.2, 0, 0, 0, 0xc3c9cd); cab.rotateY(a).translate(dx + 0.9, Y + 4.6, dz + 0.5); S.push(cab);
    B(0.7, 3.2, 0.7, dx + 3, 0, dz + 3, STEEL); B(2.6, 0.8, 0.9, dx + 3, 0, dz + 3, DARK);
  }
  { // the control tower: a tapering stalk, a flared cab with canted glass, masts
    const { x, z } = TOWER, s = (r0, r1, h, y, hex, n = 12) => S.push(tint(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, Y + y + h / 2, z), hex));
    s(4, 3, 40, 0, 0xe6e4dd); s(3.1, 6.2, 3, 40, 0xcfd2d2); s(6.6, 6.6, 0.5, 43, STEEL); s(5.8, 6.7, 3.6, 43.5, 0x1c2c38, 12); s(7.2, 6.9, 0.6, 47.1, 0xe6e4dd); s(2, 1.6, 1.6, 47.7, 0xc9ccd0); s(0.12, 0.05, 7, 49.3, 0xb3352c, 5);
    for (let k = 0; k < 12; k++) { const a = ((k + 0.5) / 12) * Math.PI * 2, m = box(0.16, 3.7, 0.16, 0, 0, 0, 0xe6e4dd); m.translate(x + Math.sin(a) * 6.3, Y + 45.3, z + Math.cos(a) * 6.3); S.push(m); }
    B(16, 5, 12, x, 0, z + 4, 0xcfcfc8); for (let k = 0; k < 9; k++) B(0.9, 0.9, 0.2, x + 0, 5 + k * 4, z + 3.95 - k * 0.1, 0x25323c);
  }
  HANGARS.forEach((x, i) => { // hangars, open to the north
    const c = [0xb9c3c8, 0x9fb3a6, 0xc9bca2][i], w = 42, d = 26, h = 9;
    B(0.4, h, d, x - w / 2, 0, HZ, c); B(0.4, h, d, x + w / 2, 0, HZ, c); B(w, h, 0.4, x, 0, HZ + d / 2, c); B(w, 1.4, 0.4, x, h - 1.4, HZ - d / 2, c);
    for (const s of [-1, 1]) B(6, h - 1.4, 0.3, x + s * (w / 2 - 3), 0, HZ - d / 2 - 0.3, 0x7f8a90);
    const g = new THREE.CylinderGeometry(w * 0.9, w * 0.9, d + 1, 14, 1, false, -0.589, 1.178).rotateX(-Math.PI / 2); g.translate(x, Y + h - w * 0.9 * Math.cos(0.589), HZ); // a shallow barrel roof
    S.push(tint(g, 0x8f999e)); B(w, 0.06, d, x, 0, HZ, 0x8a8883);
  });
  // light masts on the apron and in the car park, the windsock
  for (const [x, z, h] of [[-3120, T.z0 - 2, 22], [-2820, T.z0 - 2, 22], [-2500, T.z0 - 2, 22], [-3040, -3538, 12], [-2870, -3538, 12], [-2700, -3538, 12], [-3205, -3650, 14]]) { S.push(tint(new THREE.CylinderGeometry(0.14, 0.24, h, 6).translate(x, Y + h / 2, z), STEEL)); B(3, 0.35, 0.9, x, h, z, 0x3a4147); }
  { const x = -3300, z = -3846; S.push(tint(new THREE.CylinderGeometry(0.08, 0.12, 6, 6).translate(x, Y + 3, z), 0xe6e4dd)); for (let k = 0; k < 4; k++) S.push(tint(new THREE.CylinderGeometry(0.5 - k * 0.09, 0.42 - k * 0.09, 0.8, 8, 1, true).rotateZ(Math.PI / 2 - 0.15).translate(x + 0.5 + k * 0.78, Y + 5.8 - k * 0.12, z), k % 2 ? 0xffffff : 0xe8641c)); }
  // the entrance sign's posts
  B(0.5, 7, 0.5, IN_X - 7.5, 0, AP.z1 - 6, STEEL); B(0.5, 7, 0.5, IN_X + 7.5, 0, AP.z1 - 6, STEEL); B(15.5, 2.8, 0.3, IN_X, 5.2, AP.z1 - 6, 0x123a66);
  // service vehicles that never move, luggage under the planes' noses
  const drop = (g, x, z, h) => { const q = g.clone().rotateY(h).translate(x, Y + 0.05, z); S.push(q); };
  { const tug = tugGeometry(), cart = cartGeometry();
    [1, 4, 7].forEach((k) => { const g = GATES[k], x = g.x - 9, z = g.z + 2; drop(tug, x, z, 0); for (let n = 1; n < 4; n++) drop(cart, x, z - 0.6 - n * 3.6, 0); });
    drop(tug, -2470, -3700, 1.2); drop(lightPlaneGeometry(0x1f5fa8), STAND.x - 24, STAND.z + 1, Math.PI + 0.1); drop(lightPlaneGeometry(0x2a8a5a), STAND.x + 48, STAND.z + 2, Math.PI - 0.15); drop(lightPlaneGeometry(0xe0a312), HANGARS[0], HZ, Math.PI); tug.dispose(); cart.dispose(); }
  const solid = keep(mergeGeometries(S.map((g) => { g.deleteAttribute('liv'); return g; }))); S.forEach((g) => g.dispose());
  { const m = keep(plainMaterial()); m.side = THREE.DoubleSide; add(solid, m, 'AirportBuildings'); }
  {
    const day = keep(canvas(128, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8fb3c6'); g.addColorStop(1, '#4b6675'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(20,32,42,.35)'; c.fillRect(0, h * 0.62, w, h * 0.38); c.fillStyle = '#dfe5e8'; c.fillRect(0, 0, w, 5); c.fillRect(0, h - 5, w, 10); c.fillRect(0, 0, 5, h); c.fillRect(w - 4, 0, 4, h); c.fillStyle = '#9fb0b8'; c.fillRect(w / 2 - 1, 0, 3, h); }, true));
    const lit = keep(canvas(256, 128, (c, w, h) => { for (let i = 0; i < 4; i++) { const v = 120 + rnd(i, 9) * 110; c.fillStyle = `rgb(${v | 0},${v * 0.84 | 0},${v * 0.6 | 0})`; c.fillRect(i * 64 + 4, 8, 56, h - 16); c.fillStyle = 'rgba(30,24,18,.6)'; for (let k = 0; k < 3; k++) c.fillRect(i * 64 + 10 + rnd(i, k) * 40, h * 0.66, 5, h * 0.27); } }, true));
    const m = keep(new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.35, map: day })); m.emissiveNode = texture(lit, uv().mul(vec3(0.25, 1, 1).xy)).rgb.mul(uNight).mul(0.85);
    add(mergeGeometries(glassParts), m, 'AirportGlass'); glassParts.forEach((g) => g.dispose());
  }
  // ---- signs, from one sheet
  {
    const rows = ['MELBOURNE AIRPORT', 'DEPARTURES', 'ARRIVALS', 'HANGARS · FLYING CLUB'];
    const t = keep(canvas(1024, 512, (c) => { c.fillStyle = '#123a66'; c.fillRect(0, 0, 1024, 512); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; rows.forEach((r, i) => { c.font = '800 84px Barlow, Arial, sans-serif'; c.fillText(r, 512, 48 + i * 96, 980); }); c.fillStyle = '#f0b51e'; c.fillRect(0, 384, 1024, 128); c.fillStyle = '#16191d'; c.font = '800 92px Barlow, Arial, sans-serif'; GATES.forEach((_, i) => c.fillText(String(i + 1), 56 + i * 113, 452)); }));
    const g = [], quad = (x, y, z, w, h, ry, r) => { const q = new THREE.PlaneGeometry(w, h), a = q.attributes.uv; for (let i = 0; i < 4; i++) a.setXY(i, r[0] + a.getX(i) * (r[2] - r[0]), 1 - (r[1] + (1 - a.getY(i)) * (r[3] - r[1]))); g.push(q.rotateY(ry).translate(x, Y + y, z)); };
    const row = (i) => [0, i * 96 / 512, 1, (i + 1) * 96 / 512];
    quad(TX, T.h - 0.9 - 1.3, T.z1 + 0.6, 38, 3.6, 0, row(0)); quad(TX, T.h - 2.2, T.z0 - 0.6, 38, 3.6, Math.PI, row(0));
    quad(-2958, 5.6, -3597.4, 11, 1.03, 0, row(1)); quad(-2662, 5.6, -3597.4, 11, 1.03, 0, row(2)); quad(IN_X, 6.6, AP.z1 - 5.8, 15, 2.6, 0, row(0));
    quad(GATE.x, 6, GATE.z + 0.4, 10, 0.94, 0, row(3));
    GATES.forEach((q, i) => quad(q.x + 15, 7.6, T.z0 - 3.6, 2.2, 2.2, Math.PI, [i * 113 / 1024, 386 / 512, (i * 113 + 112) / 1024, 510 / 512]));
    const m = keep(new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.6 })); m.emissiveNode = texture(t, uv()).rgb.mul(uNight.mul(0.7).add(0.08));
    add(mergeGeometries(g), m, 'AirportSigns');
  }
  // ---- the fence: chain-link you see through
  {
    const t = keep(canvas(64, 64, (c) => { c.strokeStyle = '#aab2b6'; c.lineWidth = 3; for (let k = -64; k <= 64; k += 16) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k + 64, 64); c.moveTo(k + 64, 0); c.lineTo(k, 64); c.stroke(); } }, true));
    const pos = [], uvs = [], idx = [], posts = [];
    for (const [ax, az, bx, bz] of FENCES) { const L = Math.hypot(bx - ax, bz - az), i = pos.length / 3; pos.push(ax, Y, az, bx, Y, bz, bx, Y + 2.4, bz, ax, Y + 2.4, az); uvs.push(0, 0, L / 1.2, 0, L / 1.2, 2, 0, 2); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); for (let s = 0; s <= L; s += 12) posts.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    add(g, keep(new THREE.MeshStandardNodeMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 })), 'AirportFence');
    const p = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5).translate(0, 1.3, 0)), keep(new THREE.MeshStandardNodeMaterial({ color: 0x9aa3a8, roughness: 0.6 })), posts.length), M = new THREE.Matrix4();
    posts.forEach(([x, z], i) => p.setMatrixAt(i, M.makeTranslation(x, Y, z))); p.name = 'AirportFencePosts'; p.computeBoundingSphere(); group.add(p); keep(p);
  }
  // ---- cars in the car park, taxis and cars at the kerb
  {
    const cars = bays.filter((_, i) => rnd(i, 5) < (QUALITY === 'low' ? 0.15 : 0.35)), kerb = [-3010, -2996, -2982, -2925, -2890, -2700, -2640, -2626, -2612, -2598], n = cars.length, M = new THREE.Matrix4(), E = new THREE.Euler(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    const mat = keep(paintedMaterial()), COL = [0xe8e8e6, 0x1f2226, 0x8b9299, 0x9b1c20, 0x274b7a, 0xf4f4f2, 0x565d63, 0x3e5a45];
    const put = (m, i, x, z, h) => m.setMatrixAt(i, M.compose(v.set(x, Y + 0.05, z), q.setFromEuler(E.set(0, h, 0)), s));
    const a = keep(herd(carGeometry(), mat, n + 4, Array.from({ length: n + 4 }, (_, i) => COL[(rnd(i, 6) * COL.length) | 0]))), b = keep(herd(carGeometry(true), mat, 6, [0xf2c40e]));
    cars.forEach(([x, z, f], i) => put(a, i, x, z + (rnd(i, 7) - 0.5) * 0.5, f > 0 ? 0 : Math.PI));
    let ai = n, bi = 0; kerb.forEach((x, i) => { const taxi = i < 3 || i > 6; put(taxi && bi < 6 ? b : a, taxi && bi < 6 ? bi++ : ai++, x, KERB_Z - 5.6, Math.PI / 2); });
    a.count = ai; b.count = bi;
    for (const m of [a, b]) { m.name = 'AirportCars'; m.frustumCulled = true; m.computeBoundingSphere(); own.push(m.geometry); group.add(m); }
    group.userData.cars = [...cars.map(([x, z]) => [x, z, 0]), ...kerb.map((x) => [x, KERB_Z - 5.6, 1])];
  }
  // ---- lights, from dusk: runway edges and ends, taxiway, approach, the PAPI
  const lights = new THREE.Group(); lights.name = 'AirportLights'; lights.visible = false; group.add(lights);
  {
    const L = []; for (let x = RUNWAY.x0; x <= RUNWAY.x1; x += 45) for (const z of [R0 - 1.5, R1 + 1.5]) L.push([x, 0.35, z, 0xfff2c8]);
    for (let z = R0; z <= R1; z += 5) L.push([RUNWAY.x0 - 3, 0.35, z, 0xff3020], [RUNWAY.x1 + 3, 0.35, z, 0x30ff70]);
    for (let x = -3385; x < -2120; x += 36) for (const z of [T0 - 1, T1 + 1]) if (z < T1 || x < -3200 && x > -3410 || x > -2430) L.push([x, 0.3, z, 0x3060ff]);
    for (let k = 0; k < 4; k++) L.push([RUNWAY.x1 - 250, 0.6, R0 - 8 - k * 4, k < 2 ? 0xffffff : 0xff3020]);
    for (const [x, z, h] of [[-3120, T.z0 - 2, 22], [-2820, T.z0 - 2, 22], [-2500, T.z0 - 2, 22], [-3040, -3538, 12], [-2870, -3538, 12], [-2700, -3538, 12], [-3205, -3650, 14]]) for (const o of [-1, 0, 1]) L.push([x + o, h, z, 0xfff0d0, 2]);
    L.push([TOWER.x, 56.5, TOWER.z, 0xff2010, 2]);
    const m = keep(new THREE.InstancedMesh(keep(new THREE.OctahedronGeometry(0.28)), keep(new THREE.MeshBasicMaterial({ fog: false, toneMapped: false })), L.length)), M = new THREE.Matrix4(), c = new THREE.Color();
    L.forEach(([x, y, z, h, k = 1], i) => { m.setMatrixAt(i, M.makeScale(k, k, k).setPosition(x, Y + y, z)); m.setColorAt(i, c.set(h)); }); m.computeBoundingSphere(); lights.add(m);
  }
  group.userData.dispose = () => { group.removeFromParent(); for (const o of own) o.dispose?.(); };
  return group;
}

// fence runs [ax, az, bx, bz]: round the runway side, and between the road side and the planes, with the gate left open
const F = 5, FENCES = [
  [AP.x0 + F, AP.z0 + F, AP.x1 - F, AP.z0 + F], [AP.x1 - F, AP.z0 + F, AP.x1 - F, AP.z1 - F], [AP.x1 - F, AP.z1 - F, IN_X + 9, AP.z1 - F], [IN_X - 9, AP.z1 - F, AP.x0 + F, AP.z1 - F], [AP.x0 + F, AP.z1 - F, AP.x0 + F, AP.z0 + F],
  [AP.x0 + F, GATE.z, GATE.x - GATE.w, GATE.z], [GATE.x + GATE.w, GATE.z, T.x0, GATE.z], [T.x1, GATE.z, AP.x1 - F, GATE.z]
];

/** What is solid, for js/controllers.js: always there, whether or not the scenery is built */
function colliders() {
  const out = [], c = (x0, z0, x1, z1, h, y = -1) => out.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY: Y + y, groundY: Y + y, maxY: Y + h });
  for (const [ax, az, bx, bz] of FENCES) c(Math.min(ax, bx) - 0.12, Math.min(az, bz) - 0.12, Math.max(ax, bx) + 0.12, Math.max(az, bz) + 0.12, 2.4);
  c(T.x0, T.z0, T.x1, T.z1, T.h + 2.5);
  c(TOWER.x - 8, TOWER.z - 4, TOWER.x + 8, TOWER.z + 10, 5); c(TOWER.x - 3.6, TOWER.z - 3.6, TOWER.x + 3.6, TOWER.z + 3.6, 44); c(TOWER.x - 6.5, TOWER.z - 6.5, TOWER.x + 6.5, TOWER.z + 6.5, 49, 40);
  for (const x of HANGARS) { c(x - 21.2, HZ - 13, x - 20.8, HZ + 13, 9); c(x + 20.8, HZ - 13, x + 21.2, HZ + 13, 9); c(x - 21, HZ + 12.8, x + 21, HZ + 13.2, 9); c(x - 21, HZ - 13.5, x - 15, HZ - 13, 9); c(x + 15, HZ - 13.5, x + 21, HZ - 13, 9); c(x - 21, HZ - 13, x + 21, HZ + 13, 15, 8.6); }
  for (const g of GATES) c(g.x + 14, T.z0 - 1.5, g.x + 16, T.z0, 6);
  for (const s of [-1, 1]) c(IN_X + s * 7.5 - 0.3, AP.z1 - 6.3, IN_X + s * 7.5 + 0.3, AP.z1 - 5.7, 8);
  for (let x = T.x0 + 8; x < T.x1; x += 32) c(x - 0.3, -3598.7, x + 0.3, -3598.1, T.h);
  return out;
}

export function createAirport({ scene, controllerManager: cm, mapSystem = null, selectMode, uNight, gameplay = () => null, missionSystem = () => null }) {
  (cm.extraGround ||= []).push((x, z) => airportGround(x, z));
  cm.colliders.push(...colliders()); cm._colliderCells = null;
  if (mapSystem) mapSystem.extraIcons.push({ x: -2850, z: -3625, kind: 'plane' }, { x: STAND.x, z: STAND.z, kind: 'plane' }); // (the terminal, and the plane you can fly)

  const el = document.createElement('button'); el.type = 'button'; el.className = 'in-prompt'; el.hidden = true; document.body.append(el);
  let shown = '', act = null;
  el.addEventListener('click', () => act?.());
  function prompt(p) {
    act = p ? p[2] : null; const key = p ? p[1] : '';
    if (key === shown) return;
    shown = key; el.hidden = !p; el.replaceChildren();
    if (p) { const k = document.createElement('kbd'); k.textContent = p[0]; el.append(k, p[1]); }
  }
  const say = (t, s = 3) => missionSystem()?.sub?.(t, s);
  let planePrompt = null, jetPrompt = null;
  const plane = createLightPlane({ scene, cm, selectMode, prompt: p => { planePrompt = p; }, gameplay, say });
  let jet = null; // allocate the secret aircraft only on the first airport visit, never at normal city startup
  const makeJet = () => (jet ||= createLightPlane({ scene, cm, selectMode, prompt: p => { jetPrompt = p; }, gameplay, say,
    riverfire: true, stand: { x: -3380, z: -3690, heading: Math.PI } })); // beside hangars; no map icon

  let group = null, traffic = null, people = null, lights = null, wait = 0, told = false;
  const night = () => uNight?.value ?? 0;
  function make() {
    makeJet();
    group = build({ uNight: uNight || float(0) }); lights = group.getObjectByName('AirportLights'); scene.add(group); group.updateMatrixWorld(true);
    traffic = createAirportTraffic({ parent: group, night, uNight: uNight || float(0), movers: POTATO ? 1 : 2, parked: QUALITY === 'low' ? 4 : 6 });
    const W = []; // travellers on the footpath and the crossings
    [[-2958, 1], [-2850, 1], [-2662, 1]].forEach(([x]) => { W.push({ x: x - 3, z: -3602.5, walk: [[x - 3, -3602.5], [x - 30, -3601.8]] }, { x: x + 1, z: -3598.2, walk: [[x + 1, -3603.5], [x + 1, -3580], [x + 4, -3574]] }, { x: x + 6, z: -3602, face: [x + 7, -3601], pose: 'talk' }, { x: x + 7.1, z: -3601.2, face: [x + 6, -3602], pose: 'talk' }, { x: x - 8, z: -3599, heading: 0, pose: 'phone' }); });
    people = createPlacedPeople(group, W, (x, z) => (z < -3597 && z > T.z1 ? Y + 0.16 : Y), { range: 90, seed: 31, name: 'AirportPeople' });
  }
  function drop() { traffic.dispose(); traffic = null; scene.remove(group); group.userData.dispose(); group.traverse((o) => { if (o.name.startsWith?.('AirportPeople')) o.geometry?.dispose?.(); }); group = people = lights = null; }

  function update(dt, cam) {
    const d = offPlatform(cam.x, cam.z);
    if (!group && d < BUILD && (wait += dt) > 0.2) { make(); wait = 0; } else if (group && d > DROP) drop();
    if (group) {
      lights.visible = night() > 0.25;
      traffic.update(dt, cam, !document.hidden && d < 900);
      people.update(dt, cam);
      const e = cm.getActiveEntity();
      if (e && offPlatform(e.position.x, e.position.z) === 0 && e.position.y < Y + 9) {
        if (e.plane ? traffic.solid(e.riverfire ? jet.state : plane.state, 1.5) : traffic.solid(e.position, e.type === 'car' ? 1.2 : 0.4)) e.speed *= 0.4;
        carsSolid(e);
      }
    }
    plane.update(dt, cam); jet?.update(dt, cam); prompt(jetPrompt || planePrompt);
    // driven in: say where the plane is, once a visit
    const off = offPlatform(cam.x, cam.z);
    if (off > 200) told = false;
    else if (!told && off === 0 && cm.activeMode === 'car') { told = true; say('To fly: drive through the gate west of the terminal to the second plane marker, and get out', 8); }
  }
  // the parked cars push back
  function carsSolid(e) {
    if (e.plane) return;
    const p = e.position; if (p.z < KERB_Z - 9 || p.z > PARK.z1 + 3) return;
    const r = e.type === 'car' ? 1.0 : 0.35;
    for (const [x, z, along] of group.userData.cars) {
      const hx = (along ? 2.2 : 0.9) + r, hz = (along ? 0.9 : 2.2) + r, dx = p.x - x, dz = p.z - z;
      if (Math.abs(dx) >= hx || Math.abs(dz) >= hz) continue;
      if (hx - Math.abs(dx) < hz - Math.abs(dz)) p.x = x + Math.sign(dx || 1) * hx; else p.z = z + Math.sign(dz || 1) * hz;
      if (Math.abs(e.speed) > 2) e.speed *= 0.5;
    }
  }
  return { update, plane, get jet() { return jet; }, get built() { return !!group; }, get group() { return group; }, get traffic() { return traffic; } };
}

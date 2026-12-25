// Illegal street races through real Melbourne streets, in live city traffic.
//
//  - Routes are lists of anchor points; js/race-line.js joins them along the streets and builds the racing line from the real
//    road (kerb to kerb, on the left, clear of every kerb island and building). The next checkpoint is the map waypoint, so the
//    minimap/GPS line shows the way, and glowing gates span the road at the next two checkpoints.
//  - 4 AI racers (js/race-racers.js) are steered like cars: they brake for corners, overtake with room, are solid to each other,
//    the traffic, the trams and the player, and are rubber-banded by a few per cent of pace.
//  - Start from the Jobs list (js/main.js), by driving into the meet-up marker in the CBD, or __city.streetRace.start(i).
//    3-2-1, then HUD: position, checkpoint n/N, time. The finish card shows the place and pays cash (1st $3,000, 2nd $1,500,
//    3rd $600). Near misses and overtakes of traffic add bonus cash ("NEAR MISS +300"), paid at the finish. A hard hit on
//    traffic adds a little heat (js/wanted.js). Leaving the car for 10 s or the route for 12 s ends it.
//  - Zero cost when no race is running (update returns after a marker check).
import * as THREE from 'three/webgpu';
import { addOccupants } from './occupants.js';
import { terrainHeight } from './terrain.js';
import { createGps } from './gps.js';
import { BLOCKS } from './melbourne-config.js';
import { buildRaceLine, createSolids, CAR_HALF_L as HL, CAR_HALF_W as HW } from './race-line.js';
import { createRacers } from './race-racers.js';

// Anchors are world metres (x east, z south; flags in js/race-line.js), each on the carriageway that runs the right way, so
// every leg follows its street with no detours (tools/melbourne/check-race-lines.mjs checks every metre).
// (The CityLink / West Gate freeways are not in the GPS street graph, so no freeway race yet.)
export const ROUTES = [
  { name: 'CBD Sprint', sub: 'Flinders St, Spring St, La Trobe St, Spencer St loop',
    anchors: [[-730, 237], [-300, 237, 's'], [300, 237, 's'], [692, 237, 'sv'], [692, -100, 's'], [692, -440, 's'], [692, -689, 'sv'], [350, -689, 's'], [-360, -689, 's'],
      [-820, -689, 's'], [-1168, -689, 'sv'], [-1168, -340, 's'], [-1168, 120, 's'], [-1168, 237, 'sv'], [-780, 237, 's']] },
  { name: 'Southbank Run', sub: 'City Rd, St Kilda Rd, back along Dorcas St and up Sturt St',
    anchors: [[-1349.8, 800.6], [-999.1, 684], [-700.7, 673], [-557.5, 704.3], [-400.8, 741.1, 'v'], [-233.1, 843.9], [-59.9, 917.3, 'v'], [23.2, 1100], [-47, 1455, 'v'], [-82, 1502, 'sv'], [-93.5, 1527, 'sv'], [-119, 1517.5, 'sv'], [-140, 1514, 'sv'], [-419.9, 1520.5], [-600, 1524, 'v'], [-640, 1519, 'sv'], [-585, 1415, 'sv'], [-510, 1300], [-294.9, 966.6]] },
  { name: 'St Kilda Rd Sprint', sub: 'Down St Kilda Rd, Fitzroy St and the Esplanade to the beach',
    anchors: [[-6, 2500], [-26, 2950], [-58, 3450], [-72, 4000.8], [-107, 4540], [-86, 4640, 'sv'], [-100, 4715, 'sv'], [-128, 4774, 'sv'], [-205, 4797, 'sv'], [-294.9, 4831], [-691.2, 4956.3], [-997.5, 5052.7], [-1270.2, 5253.4], [-1193.8, 5457.9]] }
];
const MEET = { x: -690, z: 232 }; // the CBD meet-up, on Flinders St near route 0's start
const PRIZES = [3000, 1500, 600];
const RIVALS = [
  { file: 'comodo', name: 'Dazza', color: 0x1d4fd8, skill: 0.95, nerve: 0.9 },
  { file: 'clubbie', name: 'Shazza', color: 0xf2c21a, skill: 0.8, nerve: 0.75 },
  { file: 'barrina', name: 'Gaz', color: 0x18a058, skill: 0.68, nerve: 0.5 },
  { file: 'territorial', name: 'Bruce', color: 0xe8e8e8, skill: 0.5, nerve: 0.35 }
];
const GRID = { s: 52, gap: 8, lat: 1.5 }; // the grid: the pole's place along the line, metres back per car, metres either side of it
const NEAR_MISS = { min: 1.7, max: 3.4, speed: 18, pay: 300, cool: 2.5 };
const OVERTAKE_PAY = 100;

const CSS = `
.sr-hud { position: fixed; top: 84px; left: 50%; transform: translateX(-50%); z-index: 31; display: none; gap: 14px; padding: 8px 16px;
  border-radius: 12px; background: rgba(10,12,16,.82); color: #fff; font: 800 17px/1 'JetBrains Mono', monospace; pointer-events: none; white-space: nowrap; }
.sr-hud.on { display: flex; }
.sr-hud b { color: #ff4fa0; }
.sr-count { position: fixed; left: 50%; top: 74%; transform: translate(-50%, -50%); z-index: 40; color: #fff; pointer-events: none; text-align: center;
  font: 900 clamp(48px, 11vw, 130px)/1.05 Inter, system-ui, sans-serif; text-shadow: 0 6px 30px rgba(0,0,0,.6); display: none; }
.sr-count small { display: block; font-size: 0.28em; color: #ffd23f; letter-spacing: .08em; }
.sr-count.on { display: block; }
body.street-racing .gm-objective, body.street-racing .gm-pointer { display: none !important; }
@media (max-width: 700px) { .sr-hud { top: 64px; font-size: 12px; gap: 9px; padding: 6px 10px; } }
`;

export function createStreetRace({ scene, controllerManager, missionSystem, teleportTo, selectMode, trafficSystem = null, mapSystem = null, wanted = null, getGround = null }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const hud = document.createElement('div');
  hud.className = 'sr-hud';
  const count = document.createElement('div');
  count.className = 'sr-count';
  document.body.append(hud, count);

  let gps = null;
  const cm = controllerManager;
  const solids = createSolids({ blocks: BLOCKS, colliders: (x, z, r) => cm.nearColliders(x, z, r), ground: terrainHeight });
  const groundAt = (x, z) => { const h = getGround ? getGround(x, z) : null; return typeof h === 'number' && isFinite(h) ? h : terrainHeight(x, z); };

  // --- gates and the meet-up marker -----------------------------------------------------------------------------------------
  const gateMat = (hex, opacity = 0.55) => new THREE.MeshBasicNodeMaterial({ color: hex, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const mkPillar = (hex, r, h) => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20, 1, true), gateMat(hex));
    m.position.y = h / 2;
    g.add(m);
    g.visible = false;
    scene.add(g);
    return g;
  };
  // A gate across the road: a lit post at each kerb, a beam between their tops, a faint curtain of light and a line on the
  // asphalt. Its parts are laid between the two kerbs each time it moves, each post on its own ground.
  const GATE_H = 6.5, unit = new THREE.BoxGeometry(1, 1, 1);
  const mkGate = (hex) => {
    const g = new THREE.Group(), solid = new THREE.MeshBasicNodeMaterial({ color: hex });
    const box = (mat) => { const m = new THREE.Mesh(unit, mat); g.add(m); return m; };
    const glow = gateMat(hex, 0.3);
    const parts = { postL: box(solid), postR: box(solid), haloL: box(glow), haloR: box(glow), beam: box(solid), haloB: box(glow) };
    const curtain = new THREE.Mesh(new THREE.BufferGeometry(), gateMat(hex, 0.1));
    curtain.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)); curtain.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    const N = 12, line = new THREE.Mesh(new THREE.BufferGeometry(), gateMat(hex, 0.8)), idx = [];
    line.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3));
    for (let i = 0; i < N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    line.geometry.setIndex(idx);
    curtain.frustumCulled = line.frustumCulled = false;
    g.add(curtain, line);
    g.visible = false;
    scene.add(g);
    const ends = {};
    return { group: g, ends, get visible() { return g.visible; }, set visible(v) { g.visible = v; }, place(cp) {
      const h = cp.heading, rx = -Math.cos(h), rz = Math.sin(h), l = cp.left + 0.35, r = cp.right - 0.35;
      const ax = cp.x + rx * l, az = cp.z + rz * l, bx = cp.x + rx * r, bz = cp.z + rz * r, ya = groundAt(ax, az), yb = groundAt(bx, bz);
      const top = Math.max(ya, yb) + GATE_H, w = r - l;
      Object.assign(ends, { ax, az, ya, bx, bz, yb, w, h });
      const set = (m, x, y, z, sx, sy, sz) => { m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = h; };
      set(parts.postL, ax, (ya + top) / 2, az, 0.28, top - ya, 0.28); set(parts.postR, bx, (yb + top) / 2, bz, 0.28, top - yb, 0.28);
      set(parts.haloL, ax, (ya + top) / 2, az, 0.8, top - ya, 0.8); set(parts.haloR, bx, (yb + top) / 2, bz, 0.8, top - yb, 0.8);
      set(parts.beam, (ax + bx) / 2, top, (az + bz) / 2, w + 0.3, 0.34, 0.34); set(parts.haloB, (ax + bx) / 2, top, (az + bz) / 2, w + 0.8, 0.9, 0.9);
      const c = curtain.geometry.attributes.position; c.setXYZ(0, ax, ya, az); c.setXYZ(1, bx, yb, bz); c.setXYZ(2, ax, top, az); c.setXYZ(3, bx, top, bz); c.needsUpdate = true;
      const p = line.geometry.attributes.position, fx = Math.sin(h) * 0.35, fz = Math.cos(h) * 0.35;
      for (let i = 0; i <= N; i++) { const x = ax + (bx - ax) * i / N, z = az + (bz - az) * i / N; p.setXYZ(i * 2, x - fx, groundAt(x - fx, z - fz) + 0.06, z - fz); p.setXYZ(i * 2 + 1, x + fx, groundAt(x + fx, z + fz) + 0.06, z + fz); }
      p.needsUpdate = true;
    } };
  };
  const marker = mkPillar(0xff4fa0, 3, 90);
  const gateA = mkGate(0xffc21f), gateB = mkGate(0x3aa8ff);
  const placeAt = (g, x, z) => { g.position.set(x, groundAt(x, z) + 0.1, z); };
  placeAt(marker, MEET.x, MEET.z);

  // --- the rivals' cars -----------------------------------------------------------------------------------------------------
  const models = new Map();
  async function model(def) {
    if (!models.has(def.file)) {
      models.set(def.file, (async () => {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        return new GLTFLoader().loadAsync(new URL(`../../models/custom/${def.file}.json`, import.meta.url).href);
      })());
    }
    const gltf = await models.get(def.file);
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = gltf.scene.clone(true), lamps = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (o.material && o.material.name === 'Body') { o.material = o.material.clone(); o.material.color.setHex(def.color); }
      if (o.material && o.material.name === 'TailLight') { o.material = o.material.clone(); lamps.push(o.material); } // (its brake lights)
    });
    root.add(body);
    const wheels = ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'].map((n) => body.getObjectByName(n)).filter(Boolean);
    for (const w of wheels) w.rotation.order = 'YXZ'; // (turned, then rolling)
    const shell = body.getObjectByName('body') || body;
    shell.rotation.order = 'YXZ';
    addOccupants(shell, 1); // (its driver, and a cabin behind clear glass)
    root.visible = false;
    scene.add(root);
    return { root, wheels, lamps, shell, roll: 0, pitch: 0 };
  }
  let rivals = [], R = null; // R: js/race-racers.js, the cars being driven

  // --- the racing line -----------------------------------------------------------------------------------------------------
  let route = null, P = null; // P: js/race-line.js
  const lines = new Map();
  async function buildPath(def) {
    if (lines.has(def)) return lines.get(def);
    gps = gps || mapSystem?.gps || createGps();
    const line = await buildRaceLine(def.anchors, { gps, solids, rest: () => new Promise((r) => setTimeout(r)) });
    if (line) lines.set(def, line);
    return line;
  }

  // --- the race ------------------------------------------------------------------------------------------------------------
  let state = 'idle', t = 0, raceT = 0, nextCp = 0, pIdx = 0, offT = 0, outT = 0, bonus = 0, gridPos = null, curRoute = -1, finishOrder = 0;
  let ourWaypoint = null, mine = 0;
  const seen = new Map(); // traffic car -> { ahead: bool, cool: time }
  let prevSpeed = 0, heatCool = 0;
  const car = () => controllerManager.entities.car;
  const say = (s, secs = 3) => missionSystem?.sub?.(s, secs);

  function setWaypoint() {
    if (!mapSystem) return;
    const cp = P.cps[Math.min(nextCp, P.cps.length - 1)];
    ourWaypoint = { x: cp.x, z: cp.z, name: `${route.name}: checkpoint ${Math.min(nextCp + 1, P.cps.length)}` };
    mapSystem.waypoint = ourWaypoint;
  }
  function showGates() {
    const a = P.cps[nextCp], b = P.cps[nextCp + 1];
    gateA.visible = !!a; gateB.visible = !!b;
    if (a) gateA.place(a);
    if (b) gateB.place(b);
  }

  async function start(i = 0) {
    if (state === 'done') end(); // (straight into another go)
    if (state !== 'idle' || missionSystem?.inCut) return false;
    const fr = window.__city?.freewayRun; if (fr && fr.state && fr.state !== 'idle') fr.stop(); // one mode at a time
    i = Math.max(0, Math.min(ROUTES.length - 1, i | 0));
    state = 'loading';
    route = ROUTES[i];
    curRoute = i;
    P = await buildPath(route);
    if (!P) { state = 'idle'; return false; }
    if (controllerManager.activeMode !== 'car') selectMode('car');
    const D = car().drive || { speed: 50 };
    if (!rivals.length) rivals = await Promise.all(RIVALS.map(async (def) => ({ def, ...(await model(def)) })));
    // the grid: two by two up the lane, the player last; a little further on if there's traffic standing where it would be
    const slot = (k, s0) => {
      const s = s0 - k * GRID.gap, j = Math.floor(s / 2), lat = k % 2 ? GRID.lat : -GRID.lat;
      return { s, lat: Math.max(P.lo[j] + 0.2, Math.min(P.hi[j] - 0.2, lat)) };
    };
    let s0 = GRID.s;
    const put = (g) => locOf(g.s, g.lat);
    for (; s0 < P.cps[0].s - 60; s0 += 8) {
      const at = [0, 1, 2, 3, 4].map((k) => put(slot(k, s0)));
      if (!trafficCars().some((o) => (o.edge || o.parked) && !o.driven && at.some((q) => Math.hypot(o.x - q.x, o.z - q.z) < 7))) break;
    }
    R = createRacers({ P, solids, defs: RIVALS, slots: RIVALS.map((_, k) => slot(k, s0)), vTop: Math.min(40, D.speed * 0.8) });
    R.setHit(onRacerHit);
    for (const r of rivals) { r.root.visible = true; r.roll = r.pitch = 0; }
    const g = slot(rivals.length, s0), p = put(g);
    teleportTo(p.x, p.z, p.heading);
    gridPos = p;
    pIdx = Math.floor(g.s / 2); mine = g.s;
    nextCp = 0; bonus = 0; offT = 0; outT = 0; finishOrder = 0; seen.clear();
    state = 'countdown';
    t = 0;
    marker.visible = false;
    hud.classList.add('on');
    document.body.classList.add('street-racing');
    setWaypoint(); showGates();
    say(`${route.name}: ${P.cps.length} checkpoints. Wait for the lights.`, 3);
    return true;
  }
  function clearWaypoint() { if (mapSystem && mapSystem.waypoint === ourWaypoint) mapSystem.waypoint = null; ourWaypoint = null; }
  function finish(text, sub = '', prize = 0) {
    state = 'done';
    t = 0;
    hud.classList.remove('on');
    count.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    count.classList.add('on');
    gateA.visible = gateB.visible = false;
    clearWaypoint();
    if (prize) missionSystem?.addMoney?.(prize);
  }
  function end() {
    state = 'idle';
    document.body.classList.remove('street-racing');
    count.classList.remove('on');
    hud.classList.remove('on');
    gateA.visible = gateB.visible = false;
    for (const r of rivals) r.root.visible = false;
    clearWaypoint();
  }
  const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const trafficCars = () => (trafficSystem ? trafficSystem.cars : []);

  const locOf = (s, lat) => { let i = Math.max(0, Math.min(P.n - 2, Math.floor(s / 2))); const h = P.H[i]; const d = s - P.S[i]; return { x: P.X[i] + Math.sin(h) * d - Math.cos(h) * lat, z: P.Z[i] + Math.cos(h) * d + Math.sin(h) * lat, heading: h }; };
  const here = {};
  function playerOnPath() {
    const c = car().position;
    R.locate(c.x, c.z, pIdx - 40, pIdx + 120, here);
    if (here.d > 60) R.locate(c.x, c.z, 0, P.n - 1, here); // lost the window (a long jump): search the whole line
    return here;
  }

  // Everything on wheels near the racers, as js/race-racers.js takes it: the traffic (it gives way when hit, the way the
  // player's own hits do), the trams, and the player's car
  const others = [], pool = [];
  let used = 0;
  const other = () => pool[used] || (pool[used] = {});
  function trafficHit(b, sp) {
    const v = this.ref;
    v.speed = Math.max(0, b.vx * b.sin + b.vz * b.cos);
    v.vx = b.vx - b.sin * v.speed; v.vz = b.vz - b.cos * v.speed;
    v.yawVel = b.angularVel - (v.yawRate || 0);
    v.impactTime = Math.max(v.impactTime || 0, 0.8);
    if (v.rollVel !== undefined) v.rollVel += Math.min(1.2, sp * 0.1);
  }
  const me = {
    player: true, mass: 1600, hl: 2.25, hw: 0.92,
    push(dx, dz) { const e = car(); e.position.x += dx; e.position.z += dz; if (e.mesh) e.mesh.position.copy(e.position); },
    hit(b, sp, k) {
      const e = car();
      e.speed = b.vx * b.sin + b.vz * b.cos;
      e.vx = b.vx - b.sin * e.speed; e.vz = b.vz - b.cos * e.speed;
      e.angularVel = b.angularVel;
      if (e.rollVel !== undefined) { const kick = Math.min(10, k.impulse / 1600); e.rollVel += (k.nx * b.cos - k.nz * b.sin) * kick * 0.16; e.pitchVel -= (k.nx * b.sin + k.nz * b.cos) * kick * 0.12; }
    }
  };
  const loop = (cb) => { for (const r of R.list) if (cb(r)) return true; return false; };
  function gather() {
    others.length = 0; used = 0;
    const T = trafficSystem;
    for (const set of [T?.cars, T?.buses]) for (const v of set || []) {
      if (v.driven || !(v.edge || v.parked) || !loop((r) => Math.abs(v.x - r.x) < 110 && Math.abs(v.z - r.z) < 110)) continue;
      const o = other(); used++;
      o.ref = v; o.x = v.x; o.z = v.z; o.h = v.yaw + (v.yawOffset || 0); o.v = v.speed || 0; o.hl = v.halfL ?? v.half ?? 2.2; o.hw = v.halfWidth || 0.93; o.mass = v.mass ?? 1600;
      o.vx = Math.sin(o.h) * o.v + (v.vx || 0); o.vz = Math.cos(o.h) * o.v + (v.vz || 0); o.w = (v.yawRate || 0) + (v.yawVel || 0); o.hit = trafficHit;
      others.push(o);
    }
    const trams = window.__city?.trams?.footprints, seenTram = new Set();
    if (trams) for (const r of R.list) for (const f of trams(r.x, r.z, 90)) {
      if (seenTram.has(f.key)) continue;
      seenTram.add(f.key);
      const o = other(); used++;
      o.ref = f; o.x = f.x; o.z = f.z; o.h = f.yaw; o.v = f.speed || 0; o.hl = f.halfL; o.hw = f.halfW; o.mass = 0; o.vx = o.vz = undefined; o.w = 0; o.hit = null;
      others.push(o);
    }
    const c = car();
    if (cm.activeMode === 'car') {
      me.x = c.position.x; me.z = c.position.z; me.h = c.heading; me.v = c.speed || 0; me.w = c.angularVel || 0;
      me.vx = Math.sin(me.h) * me.v + (c.vx || 0); me.vz = Math.cos(me.h) * me.v + (c.vz || 0);
      others.push(me);
    } else if (c?.mesh?.visible) { const o = other(); used++; Object.assign(o, { ref: c, x: c.position.x, z: c.position.z, h: c.heading, v: 0, hl: 2.25, hw: 0.92, mass: 1600, vx: 0, vz: 0, w: 0, hit: null }); others.push(o); }
  }
  function onRacerHit(r, o, sp, k) {
    if (o.player && sp > 1) cm.reportCollision?.(car(), rivals[r.k], 'solid', k.x, 0.6, k.z, -k.nx, 0, -k.nz, Math.min(sp, 18));
  }
  const unseen = (r) => { const p = car().position; return Math.hypot(r.x - p.x, r.z - p.z) > 170; };

  // Skyline-style bonuses against the street's traffic
  function scoring(dt, c) {
    const sp = Math.abs(c.speed);
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const now = performance.now() / 1000;
    for (const o of trafficCars()) {
      if (o.driven) continue;
      const dx = o.x - c.position.x, dz = o.z - c.position.z;
      if (Math.abs(dx) > 40 || Math.abs(dz) > 40) { const r = seen.get(o); if (r) { r.ahead = false; if (!r.paid) seen.delete(o); } continue; }
      const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
      let rec = seen.get(o);
      if (!rec) { rec = { ahead: along > 0, cool: 0 }; seen.set(o, rec); }
      if (along > 6 && Math.abs(side) < 6) rec.ahead = true;
      else if (rec.ahead && !rec.paid && along < -4 && Math.abs(side) < 8 && sp > 8) {
        rec.ahead = false; rec.paid = true; bonus += OVERTAKE_PAY; say(`OVERTAKE +${OVERTAKE_PAY}`, 1.2);
      }
      const dist = Math.hypot(dx, dz);
      if (sp > NEAR_MISS.speed && Math.abs(along) < 3 && Math.abs(side) > NEAR_MISS.min && Math.abs(side) < NEAR_MISS.max && now > rec.cool) {
        rec.cool = now + NEAR_MISS.cool; bonus += NEAR_MISS.pay; say(`NEAR MISS +${NEAR_MISS.pay}`, 1.2);
      }
      // a hard hit: the heat goes up a little
      if (dist < 3.2 && prevSpeed - sp > 9 && heatCool <= 0) { wanted?.crime?.('hit', c.position.x, c.position.z); heatCool = 6; }
    }
    heatCool -= dt;
    prevSpeed = sp;
  }

  function update(dt) {
    if (state === 'idle') {
      marker.visible = !missionSystem?.inCut;
      if (!marker.visible) return;
      marker.children[0].material.opacity = 0.4 + Math.sin(performance.now() / 300) * 0.1;
      const e = controllerManager.entities.car;
      if (controllerManager.activeMode === 'car' && e && Math.hypot(e.position.x - MEET.x, e.position.z - MEET.z) < 6 && !window.__city?.race?.racing) start(0);
      return;
    }
    t += dt;
    if (state === 'loading') return;
    if (state === 'done') { gather(); R.step(dt, others, null, true, unseen); placeRivals(dt); if (t > 4.5) end(); return; }
    const c = car();
    if (state === 'countdown') {
      c.position.x = gridPos.x; c.position.z = gridPos.z; c.heading = gridPos.heading; c.speed = 0; c.vx = c.vz = 0;
      const n = 3 - Math.floor(t);
      count.textContent = n > 0 ? String(n) : 'GO!';
      count.classList.add('on');
      if (t >= 3) { state = 'racing'; raceT = 0; prevSpeed = 0; }
      R.step(dt, [], null, false);
      placeRivals(dt);
      updateHud(0);
      return;
    }
    raceT += dt;
    if (t > 3.8) count.classList.remove('on');
    // leaving the car or the route for long ends it
    offT = controllerManager.activeMode !== 'car' ? offT + dt : 0;
    const on = playerOnPath();
    outT = on.d > 130 ? outT + dt : 0;
    if (offT > 10 || outT > 12) { finish('RACE ABANDONED'); return; }
    pIdx = on.i; mine = on.s;
    // checkpoints: through the gate (or as good as)
    const cp = P.cps[nextCp];
    if (cp && ((Math.abs(on.s - cp.s) < 14 && on.lat > cp.left - 3 && on.lat < cp.right + 3 && on.s > cp.s - 3) || Math.hypot(c.position.x - cp.x, c.position.z - cp.z) < 8)) {
      nextCp++;
      if (nextCp < P.cps.length) { setWaypoint(); showGates(); say(`Checkpoint ${nextCp}/${P.cps.length}`, 1.2); }
    }
    gather();
    R.step(dt, others, mine, true, unseen);
    scoring(dt, c);
    placeRivals(dt);
    updateHud(mine);
    if (nextCp >= P.cps.length) {
      const place = 1 + R.list.filter((r) => r.done).length;
      const secs = raceT;
      const prize = (PRIZES[place - 1] || 0) + bonus;
      finish(`${['1ST', '2ND', '3RD', '4TH', '5TH'][place - 1]}  ${fmt(secs)}`, `${prize ? `+$${prize.toLocaleString('en-AU')}` : 'No prize'}${bonus ? ` (bonus $${bonus})` : ''}`, prize);
      say(`${route.name}: P${place}${prize ? ` +$${prize.toLocaleString('en-AU')}` : ''}`, 5);
    }
  }
  // the cars where they are: on the ground's slope, leaning out of corners, diving under brakes, front wheels turned
  function placeRivals(dt) {
    rivals.forEach((m, k) => {
      const r = R.list[k], fx = Math.sin(r.h), fz = Math.cos(r.h);
      const yF = groundAt(r.x + fx * 1.35, r.z + fz * 1.35), yB = groundAt(r.x - fx * 1.35, r.z - fz * 1.35);
      const yR = groundAt(r.x - fz * 0.8, r.z + fx * 0.8), yL = groundAt(r.x + fz * 0.8, r.z - fx * 0.8);
      m.root.position.set(r.x, (yF + yB) / 2, r.z);
      m.root.rotation.set(-Math.atan2(yF - yB, 2.7), r.h, Math.max(-0.2, Math.min(0.2, Math.atan2(yL - yR, 1.6))));
      // (a left turn, yaw rate above nought, rolls the body to the right)
      const ease = Math.min(1, dt * 7), roll = Math.max(-0.075, Math.min(0.075, r.v * (r.yawRate || 0) * 0.008)), pitch = Math.max(-0.035, Math.min(0.05, -r.acc * 0.0055));
      m.roll += (roll - m.roll) * ease; m.pitch += (pitch - m.pitch) * ease;
      m.shell.rotation.set(m.pitch, 0, m.roll);
      m.wheels.forEach((w, i) => { w.rotation.x += (r.v * dt) / 0.33; if (i < 2) w.rotation.y = r.steer; });
      for (const l of m.lamps) { if (l.emissive) { l.emissive.setHex(0xff1408); l.emissiveIntensity = r.brake ? 3.2 : 0.35; } }
    });
  }
  function boxes() {
    if (state === 'idle' || state === 'loading' || !R) return [];
    return R.list.map((r, k) => ({ key: rivals[k], x: r.x, z: r.z, yaw: r.h, halfL: HL, halfW: HW, speed: r.v, kind: 'racer' }));
  }
  function updateHud(mineS) {
    const rank = 1 + R.list.filter((r) => r.done || r.s > mineS).length;
    const secs = state === 'racing' ? raceT : 0;
    hud.innerHTML = `<span>POS <b>${rank}/${rivals.length + 1}</b></span><span>CP <b>${Math.min(nextCp + 1, P.cps.length)}/${P.cps.length}</b></span><span>${fmt(secs)}</span>${bonus ? `<span>+<b>$${bonus}</b></span>` : ''}`;
  }

  return {
    start, update, end, boxes, routes: ROUTES,
    get racing() { return state !== 'idle'; },
    get state() { return state; },
    debug() { return { t: +t.toFixed(1), state, nextCp, cps: P && P.cps.length, cp: P && P.cps[nextCp], bonus, mine: Math.round(mine), raceT, rivals: (R ? R.list : []).map((r) => ({ s: Math.round(r.s), v: +r.v.toFixed(1), done: r.done, finishT: r.finishT, jams: r.jams, moved: r.moved || 0, hits: r.hits, lat: +r.lat.toFixed(1), stuck: r.stuckAll })), L: P && P.L }; },
    /** (checks) the racing line, the racers and the gates */
    get line() { return P; }, get racers() { return R; }, gates: [gateA, gateB],
    meet: MEET
  };
}

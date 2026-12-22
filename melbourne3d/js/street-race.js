// Illegal street races through real Melbourne streets, in live city traffic.
//
//  - Routes are lists of anchor points snapped onto the street graph (js/gps.js). Each leg is routed with the GPS router and the
//    legs are joined into one polyline (resampled every 4 m). The next checkpoint is the map waypoint, so the minimap/GPS line
//    shows the way, and glowing gates stand in the world at the next two checkpoints.
//  - 4 AI racers follow the polyline with a curvature speed profile (as js/race.js does), slow and swerve round traffic cars
//    ahead, and are rubber-banded lightly to the player's position.
//  - Start from the Jobs list (js/main.js), by driving into the meet-up marker in the CBD, or __city.streetRace.start(i).
//    3-2-1, then HUD: position, checkpoint n/N, time. The finish card shows the place and pays cash (1st $3,000, 2nd $1,500,
//    3rd $600). Near misses and overtakes of traffic add bonus cash ("NEAR MISS +300"), paid at the finish. A hard hit on
//    traffic adds a little heat (js/wanted.js). Leaving the car for 10 s or the route for 12 s ends it.
//  - Zero cost when no race is running (update returns after a marker check).
import * as THREE from 'three/webgpu';
import { terrainHeight } from './terrain.js';
import { createGps } from './gps.js';

// Anchors are world metres (x east, z south; flags in js/race-line.js), each on the carriageway that runs the right way, so
// every leg follows its street with no detours (tools/melbourne/check-race-lines.mjs checks every metre).
// (The CityLink / West Gate freeways are not in the GPS street graph, so no freeway race yet.)
export const ROUTES = [
  { name: 'CBD Sprint', sub: 'Flinders St, Spring St, La Trobe St, Spencer St loop',
    anchors: [[-730, 237], [-300, 237, 's'], [300, 237, 's'], [692, 237, 'sv'], [692, -100, 's'], [692, -440, 's'], [692, -689, 'sv'], [350, -689, 's'], [-360, -689, 's'],
      [-820, -689, 's'], [-1168, -689, 'sv'], [-1168, -340, 's'], [-1168, 120, 's'], [-1168, 237, 'sv'], [-780, 237, 's']] },
  { name: 'Southbank Run', sub: 'City Rd, Sturt St and up St Kilda Rd to the Arts Centre',
    anchors: [[-1349.8, 800.6], [-999.1, 684], [-638.9, 736.2], [-475.3, 1188.2], [-581.5, 1419.9], [-738.3, 1659.2, 'v'], [-450, 1653.2], [-148.5, 1647.1, 'v'], [-5.4, 1200], [-4.8, 1000.1]] },
  { name: 'St Kilda Rd Sprint', sub: 'The Shrine down St Kilda Rd to the beach',
    anchors: [[-112.8, 1656.6], [-103.5, 2054.6], [8.8, 2399.5], [-41.2, 3400.9], [-72, 4000.8], [-107, 4540], [-86, 4640, 'sv'], [-100, 4715, 'sv'], [-128, 4774, 'sv'], [-205, 4797, 'sv'], [-294.9, 4831], [-691.2, 4956.3], [-997.5, 5052.7], [-1270.2, 5253.4], [-1193.8, 5457.9]] }
];
const MEET = { x: -690, z: 232 }; // the CBD meet-up, on Flinders St near route 0's start
const PRIZES = [3000, 1500, 600];
const RIVALS = [
  { file: 'comodo', name: 'Dazza', color: 0x1d4fd8, skill: 0.95 },
  { file: 'clubbie', name: 'Shazza', color: 0xf2c21a, skill: 0.92 },
  { file: 'barrina', name: 'Gaz', color: 0x18a058, skill: 0.89 },
  { file: 'territorial', name: 'Bruce', color: 0xe8e8e8, skill: 0.86 }
];
const STEP = 4; // metres between path points
const GATE_R = 26; // metres to count a checkpoint
const START_S = 40; // the start line along the path
const NEAR_MISS = { min: 1.7, max: 3.4, speed: 18, pay: 300, cool: 2.5 };
const OVERTAKE_PAY = 100;

const CSS = `
.sr-hud { position: fixed; top: 84px; left: 50%; transform: translateX(-50%); z-index: 31; display: none; gap: 14px; padding: 8px 16px;
  border-radius: 12px; background: rgba(10,12,16,.82); color: #fff; font: 800 17px/1 'JetBrains Mono', monospace; pointer-events: none; white-space: nowrap; }
.sr-hud.on { display: flex; }
.sr-hud b { color: #ff4fa0; }
.sr-count { position: fixed; left: 50%; top: 36%; transform: translate(-50%, -50%); z-index: 40; color: #fff; pointer-events: none; text-align: center;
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
  const groundAt = (x, z) => { const h = getGround ? getGround(x, z) : null; return typeof h === 'number' && isFinite(h) ? h : terrainHeight(x, z); };

  // --- gates and the meet-up marker -----------------------------------------------------------------------------------------
  const gateMat = (hex) => new THREE.MeshBasicNodeMaterial({ color: hex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const mkPillar = (hex, r, h) => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20, 1, true), gateMat(hex));
    m.position.y = h / 2;
    g.add(m);
    g.visible = false;
    scene.add(g);
    return g;
  };
  const marker = mkPillar(0xff4fa0, 4, 110);
  const gateA = mkPillar(0xffd23f, 6, 60), gateB = mkPillar(0x58c8ff, 4, 36);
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
    const body = gltf.scene.clone(true);
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (o.material && o.material.name === 'Body') { o.material = o.material.clone(); o.material.color.setHex(def.color); }
    });
    root.add(body);
    const wheels = ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'].map((n) => body.getObjectByName(n)).filter(Boolean);
    root.visible = false;
    scene.add(root);
    return { root, wheels };
  }
  let rivals = [];

  // --- the path ------------------------------------------------------------------------------------------------------------
  let route = null, P = null; // P: { n, X, Z, S, L, curv, cps: [{ x, z, i }] }
  function buildPath(def) {
    gps = gps || mapSystem?.gps || createGps();
    const raw = [];
    for (let k = 0; k + 1 < def.anchors.length; k++) {
      const [ax, az] = def.anchors[k], [bx, bz] = def.anchors[k + 1];
      const r = gps.route(ax, az, bx, bz);
      if (!r) continue;
      for (const p of r.pts) {
        const q = raw[raw.length - 1];
        if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.5) raw.push({ x: p.x, z: p.z });
      }
    }
    if (raw.length < 4) return null;
    // resample every STEP metres
    const xs = [raw[0].x], zs = [raw[0].z];
    let carry = 0;
    for (let i = 1; i < raw.length; i++) {
      const a = raw[i - 1], b = raw[i];
      const seg = Math.hypot(b.x - a.x, b.z - a.z);
      let d = STEP - carry;
      while (d <= seg) { const t = d / seg; xs.push(a.x + (b.x - a.x) * t); zs.push(a.z + (b.z - a.z) * t); d += STEP; }
      carry = seg - (d - STEP);
    }
    const n = xs.length;
    const X = Float32Array.from(xs), Z = Float32Array.from(zs), S = new Float32Array(n);
    for (let i = 1; i < n; i++) S[i] = S[i - 1] + STEP;
    const curv = new Float32Array(n);
    const ix = (i) => Math.max(0, Math.min(n - 1, i));
    for (let i = 0; i < n; i++) {
      const a1 = Math.atan2(X[ix(i + 3)] - X[i], Z[ix(i + 3)] - Z[i]), a0 = Math.atan2(X[i] - X[ix(i - 3)], Z[i] - Z[ix(i - 3)]);
      const d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      curv[i] = Math.abs(d) / (6 * STEP);
    }
    // checkpoints: the anchors after the first, each at its nearest path point (searched forward from the last one)
    const cps = [];
    let from = 0;
    for (let k = 1; k < def.anchors.length; k++) {
      const [ax, az] = def.anchors[k];
      let bi = from, bd = Infinity;
      for (let i = from; i < n; i++) { const d = (X[i] - ax) ** 2 + (Z[i] - az) ** 2; if (d < bd) { bd = d; bi = i; } }
      // (the last anchor is the finish: take the path's end)
      if (k === def.anchors.length - 1) bi = n - 1;
      if (bi > from + 2 || k === def.anchors.length - 1) { cps.push({ x: X[bi], z: Z[bi], i: bi }); from = bi; }
    }
    return { n, X, Z, S, L: S[n - 1], curv, cps, profile: null };
  }
  function buildProfile(vTop, aLat, aBrake) {
    const { n, curv } = P;
    const pr = new Float32Array(n);
    for (let i = 0; i < n; i++) pr[i] = Math.min(vTop, Math.sqrt(aLat / Math.max(curv[i], 1e-4)));
    for (let pass = 0; pass < 2; pass++) for (let i = n - 2; i >= 0; i--) pr[i] = Math.min(pr[i], Math.sqrt(pr[i + 1] * pr[i + 1] + 2 * aBrake * STEP));
    P.profile = pr;
  }
  const idxAt = (s) => Math.max(0, Math.min(P.n - 2, Math.floor(s / STEP)));
  const at = (s, lane) => {
    const i = idxAt(s), t = Math.max(0, Math.min(1, (s - P.S[i]) / STEP));
    const j = i + 1, x = P.X[i] + (P.X[j] - P.X[i]) * t, z = P.Z[i] + (P.Z[j] - P.Z[i]) * t;
    const a = Math.max(0, i - 1), b = Math.min(P.n - 1, i + 2);
    const tx = P.X[b] - P.X[a], tz = P.Z[b] - P.Z[a], tl = Math.hypot(tx, tz) || 1;
    return { x: x - (tz / tl) * lane, z: z + (tx / tl) * lane, heading: Math.atan2(tx, tz) };
  };

  // --- the race ------------------------------------------------------------------------------------------------------------
  let state = 'idle', t = 0, startT = 0, nextCp = 0, pIdx = 0, offT = 0, outT = 0, bonus = 0, gridPos = null, curRoute = -1, finishOrder = 0;
  let ourWaypoint = null;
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
    if (a) placeAt(gateA, a.x, a.z);
    if (b) placeAt(gateB, b.x, b.z);
  }

  async function start(i = 0) {
    if (state !== 'idle' || missionSystem?.inCut) return false;
    const fr = window.__city?.freewayRun; if (fr && fr.state && fr.state !== 'idle') fr.stop(); // one mode at a time
    i = Math.max(0, Math.min(ROUTES.length - 1, i | 0));
    state = 'loading';
    route = ROUTES[i];
    curRoute = i;
    P = buildPath(route);
    if (!P) { state = 'idle'; return false; }
    if (controllerManager.activeMode !== 'car') selectMode('car');
    const D = car().drive || { speed: 50, grip: 15 };
    buildProfile(D.speed * 0.85, (D.grip || 15) * 0.85, 9);
    if (!rivals.length) rivals = await Promise.all(RIVALS.map(async (def) => ({ def, ...(await model(def)) })));
    const slot = (k) => ({ s: START_S - Math.floor(k / 2) * 8, lane: k % 2 ? 2.4 : -2.4 });
    rivals.forEach((r, k) => {
      const g = slot(k);
      Object.assign(r, { s: g.s, lane: g.lane, laneWant: g.lane, v: 0, done: false, finishT: 0 });
      r.root.visible = true;
    });
    const g = slot(rivals.length);
    const p = at(g.s, g.lane);
    teleportTo(p.x, p.z, p.heading);
    gridPos = p;
    pIdx = idxAt(g.s);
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

  function playerOnPath() {
    const c = car().position;
    let best = pIdx, bd = Infinity;
    const lo = Math.max(0, pIdx - 40), hi = Math.min(P.n - 1, pIdx + 120);
    for (let i = lo; i <= hi; i++) { const d = (P.X[i] - c.x) ** 2 + (P.Z[i] - c.z) ** 2; if (d < bd) { bd = d; best = i; } }
    if (bd > 60 * 60) { // lost the window (a long jump): search the whole path
      for (let i = 0; i < P.n; i++) { const d = (P.X[i] - c.x) ** 2 + (P.Z[i] - c.z) ** 2; if (d < bd) { bd = d; best = i; } }
    }
    return { idx: best, dist: Math.sqrt(bd) };
  }

  // The rivals: speed profile, a rubber band, and a swerve round traffic ahead
  function driveRivals(dt, mineS) {
    const cars = trafficCars();
    for (const r of rivals) {
      if (r.done) { r.v = Math.max(0, r.v - 8 * dt); r.s += r.v * dt; continue; }
      let want = P.profile[idxAt(r.s)] * r.def.skill;
      // light rubber band: more pace when well behind the player, a touch less when far ahead
      const gap = mineS - r.s;
      want *= gap > 120 ? 1.1 : gap < -200 ? 0.9 : 1;
      const p = at(r.s, r.lane);
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      let swerve = 0;
      for (const o of cars) {
        if (o.driven || !(o.edge || o.parked) || o.parked) continue;
        const dx = o.x - p.x, dz = o.z - p.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
        if (along > 1 && along < 26 && Math.abs(side) < 2.6) {
          const ov = Math.abs(o.speed) || 0;
          want = Math.min(want, Math.max(ov, 5) + Math.max(0, along - 8) * 0.5);
          swerve = side > 0 ? -2.6 : 2.6;
        }
      }
      const PL = car().position, pdx = PL.x - p.x, pdz = PL.z - p.z;
      const pal = pdx * fx + pdz * fz, pside = pdx * fz - pdz * fx;
      if (pal > 1 && pal < 14 && Math.abs(pside) < 2.2) { want = Math.min(want, Math.abs(car().speed) + 1); swerve = pside > 0 ? -2.6 : 2.6; }
      r.laneWant = swerve || r.laneWant * (1 - Math.min(1, dt * 0.3));
      r.lane += Math.max(-3 * dt, Math.min(3 * dt, r.laneWant - r.lane));
      r.lane = Math.max(-3.5, Math.min(3.5, r.lane));
      r.v += Math.max(-14 * dt, Math.min((r.v < 20 ? 8 : 5) * dt, want - r.v));
      r.s += r.v * dt;
      if (r.s >= P.L - 6 && !r.done) { r.done = true; r.finishT = ++finishOrder; }
    }
  }
  // Skyline-style bonuses against the street's traffic
  function scoring(dt, c) {
    const sp = Math.abs(c.speed);
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const now = performance.now() / 1000;
    for (const o of trafficCars()) {
      if (o.driven) continue;
      const dx = o.x - c.position.x, dz = o.z - c.position.z;
      if (Math.abs(dx) > 40 || Math.abs(dz) > 40) { seen.delete(o); continue; }
      const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
      let rec = seen.get(o);
      if (!rec) { rec = { ahead: along > 0, cool: 0 }; seen.set(o, rec); }
      if (along > 6 && Math.abs(side) < 6) rec.ahead = true;
      else if (rec.ahead && along < -4 && Math.abs(side) < 8 && sp > 8) {
        rec.ahead = false; bonus += OVERTAKE_PAY; say(`OVERTAKE +${OVERTAKE_PAY}`, 1.2);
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
    if (state === 'done') { if (t > 4.5) end(); return; }
    const c = car();
    if (state === 'countdown') {
      c.position.x = gridPos.x; c.position.z = gridPos.z; c.heading = gridPos.heading; c.speed = 0; c.vx = c.vz = 0;
      const n = 3 - Math.floor(t);
      count.textContent = n > 0 ? String(n) : 'GO!';
      count.classList.add('on');
      if (t >= 3) { state = 'racing'; startT = performance.now(); prevSpeed = 0; }
      placeRivals(0);
      updateHud(0);
      return;
    }
    if (t > 3.8) count.classList.remove('on');
    // leaving the car or the route for long ends it
    offT = controllerManager.activeMode !== 'car' ? offT + dt : 0;
    const me = playerOnPath();
    outT = me.dist > 130 ? outT + dt : 0;
    if (offT > 10 || outT > 12) { finish('RACE ABANDONED'); return; }
    pIdx = me.idx;
    const mineS = P.S[me.idx];
    // checkpoints
    const cp = P.cps[nextCp];
    if (cp && Math.hypot(c.position.x - cp.x, c.position.z - cp.z) < GATE_R) {
      nextCp++;
      if (nextCp < P.cps.length) { setWaypoint(); showGates(); say(`Checkpoint ${nextCp}/${P.cps.length}`, 1.2); }
    }
    driveRivals(dt, mineS);
    collide(c);
    scoring(dt, c);
    placeRivals(dt);
    updateHud(mineS);
    if (nextCp >= P.cps.length) {
      const place = 1 + rivals.filter((r) => r.done).length;
      const secs = (performance.now() - startT) / 1000;
      const prize = (PRIZES[place - 1] || 0) + bonus;
      finish(`${['1ST', '2ND', '3RD', '4TH', '5TH'][place - 1]}  ${fmt(secs)}`, `${prize ? `+$${prize.toLocaleString('en-AU')}` : 'No prize'}${bonus ? ` (bonus $${bonus})` : ''}`, prize);
      say(`${route.name}: P${place}${prize ? ` +$${prize.toLocaleString('en-AU')}` : ''}`, 5);
    }
  }
  // the player's car against each rival: simple separation (like js/race.js)
  const HL = 2.3, HW = 0.95;
  function collide(c) {
    for (const r of rivals) {
      const p = at(r.s, r.lane);
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const dx = c.position.x - p.x, dz = c.position.z - p.z;
      const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
      const pa = HL * 2 - Math.abs(along), ps = HW * 2 - Math.abs(side);
      if (pa <= 0 || ps <= 0) continue;
      if (pa < ps * 1.6) {
        const k = Math.sign(along || 1) * pa;
        c.position.x += fx * k; c.position.z += fz * k;
        const mine = c.speed * (Math.sin(c.heading) * fx + Math.cos(c.heading) * fz);
        if (along < 0) { if (mine > r.v) c.speed = r.v * 0.95; } else r.v = Math.min(r.v, Math.max(0, mine) * 0.95);
      } else {
        const k = Math.sign(side || 1) * ps;
        c.position.x += fz * k; c.position.z -= fx * k;
        r.laneWant = r.lane - Math.sign(side || 1) * 2.5;
        c.speed *= 0.97;
      }
    }
  }
  function placeRivals(dt) {
    for (const r of rivals) {
      const p = at(r.s, r.lane);
      r.root.position.set(p.x, groundAt(p.x, p.z), p.z);
      r.root.rotation.set(0, p.heading, 0);
      for (const w of r.wheels) w.rotation.x += (r.v * dt) / 0.33;
    }
  }
  function boxes() {
    if (state === 'idle' || state === 'loading') return [];
    return rivals.map((r) => { const p = at(r.s, r.lane); return { x: p.x, z: p.z, yaw: p.heading, halfL: HL, halfW: HW }; });
  }
  function updateHud(mineS) {
    const rank = 1 + rivals.filter((r) => r.done || r.s > mineS).length;
    const secs = state === 'racing' ? (performance.now() - startT) / 1000 : 0;
    hud.innerHTML = `<span>POS <b>${rank}/${rivals.length + 1}</b></span><span>CP <b>${Math.min(nextCp + 1, P.cps.length)}/${P.cps.length}</b></span><span>${fmt(secs)}</span>${bonus ? `<span>+<b>$${bonus}</b></span>` : ''}`;
  }

  return {
    start, update, end, boxes, routes: ROUTES,
    get racing() { return state !== 'idle'; },
    get state() { return state; },
    debug() { return { t: +t.toFixed(1), state, nextCp, cps: P && P.cps.length, cp: P && P.cps[nextCp], bonus, rivals: rivals.map((r) => ({ s: Math.round(r.s), v: +r.v.toFixed(1), done: r.done })), L: P && P.L }; },
    meet: MEET
  };
}

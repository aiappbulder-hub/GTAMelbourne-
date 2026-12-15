// FREEWAY RUN: an arcade score run along Melbourne's freeways (CityLink, the West Gate) through the ambient highway
// traffic (js/traffic.js createHighwayTraffic), at night. Written from scratch for this game.
//
//  - Start: drive into the orange marker on a freeway deck, pick "Freeway Run" in the Jobs list, or call
//    __city.freewayRun.start(). The player's car is put on the deck facing along the traffic in the sports car's
//    handling ("HOLD GAS TO MERGE"), the time of day goes to night and the traffic near the player is thickened.
//  - Score: OVERTAKE (each same-way traffic car passed, scaled by speed), NEAR MISS (passing within 1.5 m of it at
//    speed), a combo x1..x8 (+1 for every 3 clean passes in a row; CONTACT or 4 s without a pass resets it), DRIFT
//    (slip angle x speed x combo while sliding, banked when the slide ends if it is worth 15 or more) and SPEED
//    TRAPS (gates along the route: over 150 km/h pays by speed).
//  - Ends: 5 s off the freeway, a heavy crash, or leaving the car -> a results card (score, best, passes, near misses,
//    top speed). R restarts, Esc / the Exit button leaves and restores normal play. Best score is kept in localStorage.
//  - Speeds shown are the game's km/h (real m/s * 3.6 / DISPLAY_DIV, js/travel-scale.js).
//  - Optional N2O bar: shown only while the car's `nitro` (0..1) is a number (another feature may provide it).
//  - Costs nothing while idle: update() only tests the distance to the start marker.
import * as THREE from 'three/webgpu';
import { DISPLAY_DIV } from './travel-scale.js';
import { SPORTS_DRIVE } from './controllers.js';

const KEY = 'gm-freeway-run-best';
export const RUN_CFG = {
  minLaneSpeed: 21, // freeway chain lanes (the city's bridge lanes crawl at 13)
  minLaneLen: 2500,
  offFreewaySecs: 5,
  heavyCrash: 24, // m/s into a wall: ends the run
  // Scoring, ported from Skyline Run (interface.js): 100 per overtake x combo, combo = 1 + floor(streak / 3), +0.36 a
  // metre, takedown 1000, drift = dt * kmh * slip * combo (banked above 15), speed trap = kmh * 3 from 145 km/h
  passPoints: 100, metrePoints: 0.36, takedownPoints: 1000, takedownClosing: 18, // m/s closing speed that wrecks a car
  nearMissGap: 1.5, nearMissMinKmh: 80, nearMissPoints: 150, // (ours: Skyline has no near miss)
  carHalfWidth: 0.95, carHalfLen: 2.3,
  comboEvery: 3, comboMax: 8, comboTimeout: 4,
  trapKmh: 145, trapCount: 4, trapFirst: 700, trapEvery: 1100, trapPerKmh: 3,
  driftMinSlip: 0.26, driftMinSpeed: 39, driftBankMin: 15, driftGrace: 0.35, // (min speed in km/h)
  nitroPass: 0.036, nitroNear: 0.08, // added with car.addNitro when it exists
  densityAhead: 20, // traffic cars wanted within 900 m ahead per lane of the player's carriageway
  mergeSpeed: 25, // m/s: the "HOLD GAS" prompt goes
  startSpeed: 14
};
const CFG = RUN_CFG;
const kmhOf = (v) => Math.abs(v) * 3.6 / DISPLAY_DIV;

const CSS = `
@font-face { font-family: Race; src: url(assets/skyline/fonts/barlow2.ttf); font-display: swap; }
.fr-hud, .fr-speed, .fr-btns, .fr-card { --gold: #ffb441; --ice: #9bebff;
  font-family: Race, Barlow, 'Arial Narrow', 'Segoe UI', Arial, sans-serif; }
.fr-hud { position: fixed; inset: 0; z-index: 31; display: none; pointer-events: none; color: #fff; filter: drop-shadow(0 .09rem .35rem #000a); }
.fr-hud.on { display: block; }
.fr-run { position: absolute; top: 76px; left: 14px; }
.fr-place { display: flex; align-items: center; font-size: 13px; letter-spacing: .19em; font-weight: 600; text-transform: uppercase; }
.fr-place:before { content: 'FR'; font-weight: 800; color: #131311; margin-right: 10px; background: var(--gold); padding: 2px 6px; letter-spacing: .04em; }
.fr-score { display: inline-block; margin: 5px 0; font: italic 800 clamp(34px, 6.4vw, 60px)/.98 inherit; font-family: inherit; letter-spacing: -.03em; }
.fr-multi { font: italic 800 clamp(20px, 3.4vw, 30px) inherit; font-family: inherit; color: var(--gold); margin-left: 8px; }
.fr-stats { font-size: 12px; letter-spacing: .09em; font-weight: 600; }
.fr-notice { position: absolute; top: 15vh; left: 50%; transform: translateX(-50%); text-align: center; white-space: nowrap; font-style: italic; font-weight: 800;
  font-size: clamp(20px, 4.2vw, 32px); color: var(--gold); opacity: 0; }
.fr-notice.bad { color: #ff6a55; }
.fr-notice.show { opacity: 1; }
.fr-radar { position: absolute; top: 6vh; left: 50%; transform: translateX(-50%); font-size: 13px; letter-spacing: .19em; font-weight: 600; text-align: center; white-space: nowrap; }
.fr-merge { position: absolute; bottom: 24vh; left: 50%; transform: translateX(-50%); font-size: clamp(18px, 4vw, 26px); font-weight: 800; letter-spacing: .1em; white-space: nowrap;
  padding: 10px 22px; background: rgba(16,18,21,.88); animation: fr-blink .8s steps(2) infinite; }
@keyframes fr-blink { 50% { opacity: .35; } }
.fr-speed { position: fixed; right: 300px; bottom: 120px; z-index: 31; display: none; width: 190px; text-align: right; color: #fff; pointer-events: none; filter: drop-shadow(0 .09rem .35rem #000a); }
.fr-speed.on { display: block; }
.fr-kmh { font: italic 800 clamp(44px, 8vw, 84px)/.98 inherit; font-family: inherit; white-space: nowrap; letter-spacing: -.03em; }
.fr-kmh small { font-size: 14px; letter-spacing: .05em; margin-left: 8px; font-style: normal; }
.fr-bar { height: 6px; background: #ffffff49; transform: skew(-20deg); overflow: hidden; margin: 6px 0 8px; }
.fr-bar i { display: block; width: 100%; height: 100%; background: var(--gold); transform-origin: left; transform: scaleX(0); }
.fr-n2o { display: none; align-items: center; gap: 10px; font: italic 700 15px inherit; font-family: inherit; color: var(--ice); }
.fr-n2o.on { display: flex; }
.fr-n2o .fr-bar { flex: 1; height: 5px; margin: 0; }
.fr-n2o .fr-bar i { background: var(--ice); }
.fr-btns { position: fixed; top: 76px; right: 12px; z-index: 32; display: none; gap: 8px; }
.fr-btns.on { display: flex; }
.fr-btn { pointer-events: auto; padding: 10px 14px; border: 1px solid #ffffff36; background: #1515157d; color: #fff; cursor: pointer;
  font: 700 12px/1 inherit; font-family: inherit; letter-spacing: .08em; touch-action: manipulation; }
.fr-btn:hover { background: #ffb44150; }
.fr-card { position: fixed; inset: 0; z-index: 45; display: none; align-items: center; justify-content: center; background: rgba(9,9,11,.6); }
.fr-card.on { display: flex; }
.fr-card > div { min-width: min(86vw, 340px); padding: 24px 28px; background: #121418fa; border-top: 3px solid var(--gold); color: #fff;
  font-weight: 600; font-size: 15px; line-height: 1.8; text-align: center; letter-spacing: .06em; }
.fr-card h2 { margin: 0 0 4px; font: italic 800 30px/1.1 inherit; font-family: inherit; color: var(--gold); }
.fr-card .big { font: italic 800 56px/1.1 inherit; font-family: inherit; }
.fr-card .row { display: flex; justify-content: space-between; gap: 18px; }
.fr-card .why { opacity: .7; font-size: 12px; }
.fr-card .fr-btns2 { display: flex; gap: 10px; justify-content: center; margin-top: 14px; }
`;

/**
 * The run scorer (Skyline Run's rules, adapted): a reusable object a mode calls every frame with the player's car and the
 * traffic near it (the freeway run here; a street race may do the same). It owns score, combo, passes, near misses,
 * takedowns, drift, speed-trap gates and distance; the mode owns everything else (HUD, start, end).
 *
 *   const sc = createRunScorer({ onNotice: (text, bad, secs) => ..., nitro: true });
 *   sc.reset();
 *   sc.addGate({ x, y, z, tx, tz })           // a speed trap across the road, (tx, tz) the travel direction
 *   sc.update(dt, car, traffic, { yawOf, vOf }) // per frame; `traffic` = objects with x, y, z, yaw (and v, placed, hidden)
 *   sc.state -> { score, streak, passes, near, takedowns, traps, topKmh, dist, drift, ... }, sc.mult()
 * A traffic car with no collision of its own (the highway traffic) is tested here: overlapping it is CONTACT, or a
 * TAKEDOWN when the closing speed is high (the wrecked car is stopped: o.v = 0).
 */
export function createRunScorer(opts = {}) {
  const cfg = { ...RUN_CFG, ...opts };
  const yawOf = opts.yawOf || ((o) => o.yaw);
  const vOf = opts.vOf || ((o) => o.v || 0);
  const rec = new Map(); // traffic car -> { f: last forward offset, gap: smallest body gap while alongside, hit }
  const gates = [];
  let st = null, rnd = 1;
  const notice = (text, bad = false, secs) => opts.onNotice && opts.onNotice(text, bad, secs);
  const fresh = () => ({ score: 0, streak: 0, comboT: 0, passes: 0, near: 0, takedowns: 0, traps: 0, topKmh: 0, dist: 0, drift: 0, driftGrace: 0, contactCd: 0, t: 0, kmh: 0 });
  st = fresh();
  const mult = () => Math.min(cfg.comboMax, 1 + Math.floor(st.streak / cfg.comboEvery));
  const add = (pts) => { st.score += pts; };
  function contact(why = 'CONTACT') {
    if (st.contactCd > 0) return false;
    st.contactCd = 0.8; st.streak = 0; st.comboT = 0;
    notice(why, true, 0.47);
    return true;
  }
  function reset() { st = fresh(); rec.clear(); gates.length = 0; scorer.state = st; }
  function addGate(g) { gates.push({ x: g.x, y: g.y ?? 0, z: g.z, tx: g.tx, tz: g.tz, prev: null, done: false }); }
  function nextGateDist(px, pz) {
    let best = Infinity;
    for (const g of gates) if (!g.done) { const s = (g.x - px) * g.tx + (g.z - pz) * g.tz; if (s > 0 && s < best) best = s; }
    return best;
  }
  function update(dt, car, traffic) {
    st.t += dt;
    st.contactCd = Math.max(0, st.contactCd - dt);
    const sp = car.speed, kmh = kmhOf(sp);
    st.kmh = kmh;
    st.topKmh = Math.max(st.topKmh, kmh);
    if (sp > 0) { st.dist += sp * dt / DISPLAY_DIV; add(sp * dt / DISPLAY_DIV * cfg.metrePoints); }
    if (st.streak > 0) { st.comboT += dt; if (st.comboT > cfg.comboTimeout) { st.streak = 0; st.comboT = 0; } }
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    const px = car.position.x, pz = car.position.z, py = car.position.y;
    for (let i = 0; i < traffic.length; i++) {
      const o = traffic[i];
      if (o.placed === false || o.hidden) continue;
      const dx = o.x - px, dz = o.z - pz;
      if (dx > 90 || dx < -90 || dz > 90 || dz < -90) { if (rec.size) rec.delete(o); continue; }
      const yaw = yawOf(o);
      if (Math.abs(o.y - py) > 3.5 || Math.sin(yaw) * sin + Math.cos(yaw) * cos < 0.6) continue;
      const f = dx * sin + dz * cos, side = dx * cos - dz * sin;
      let r = rec.get(o);
      if (!r) { r = { f, gap: 99, hit: false }; rec.set(o, r); }
      if (Math.abs(f) < 12) { const gap = Math.abs(side) - 2 * cfg.carHalfWidth; if (gap < r.gap) r.gap = gap; }
      if (Math.abs(f) < cfg.carHalfLen * 2 - 0.2 && Math.abs(side) < cfg.carHalfWidth * 2 - 0.1) {
        if (!r.hit) {
          r.hit = true;
          // (a car the player hit spins out, js/traffic.js knock(): its own closing speed counts, as its speed has changed by now)
          if (Math.max(sp - vOf(o), o.wreck ? o.wreck.closing : 0) > cfg.takedownClosing) {
            st.takedowns++; add(cfg.takedownPoints);
            notice('TAKEDOWN   +' + cfg.takedownPoints.toLocaleString('en-US'), false, 1.83);
            if (!o.wreck) o.v = 0;
          } else { if (!o.wreck) car.speed *= 0.8; contact(); }
        }
      }
      if (r.f > 0 && f <= 0 && Math.abs(side) < 7) {
        if (!r.hit && st.contactCd <= 0) {
          st.passes++; st.streak++; st.comboT = 0;
          const m = mult(), pts = cfg.passPoints * m;
          add(pts);
          car.addNitro?.(cfg.nitroPass);
          if (r.gap < cfg.nearMissGap && kmh >= cfg.nearMissMinKmh) {
            st.near++;
            const np = Math.round((cfg.nearMissPoints + kmh) * m);
            add(np); car.addNitro?.(cfg.nitroNear);
            notice(`NEAR MISS   +${pts + np}`);
          } else notice(`OVERTAKE   +${pts}`);
        }
        rec.delete(o);
        continue;
      }
      r.f = f;
      if (f < -40) rec.delete(o);
    }
    if (rec.size > 400) rec.clear();

    // drift: slip x speed x combo, banked when the slide ends
    const vx = sin * sp + (car.vx || 0), vz = cos * sp + (car.vz || 0);
    const fwd = vx * sin + vz * cos, sideV = vx * cos - vz * sin;
    const slip = Math.atan2(Math.abs(sideV), Math.max(0.1, Math.abs(fwd)));
    if (kmh > cfg.driftMinSpeed && slip > cfg.driftMinSlip && st.contactCd <= 0.3) {
      st.drift += dt * kmh * slip * mult();
      st.driftGrace = cfg.driftGrace;
    } else if (st.drift > 0) {
      st.driftGrace -= dt;
      if (st.driftGrace <= 0) {
        if (st.drift > cfg.driftBankMin) { add(st.drift); notice('DRIFT   +' + Math.floor(st.drift).toLocaleString('en-US')); }
        st.drift = 0;
      }
    }

    // speed traps
    for (const g of gates) {
      const s = (px - g.x) * g.tx + (pz - g.z) * g.tz;
      const lat = Math.abs((px - g.x) * g.tz - (pz - g.z) * g.tx);
      if (!g.done && g.prev !== null && g.prev < 0 && s >= 0 && lat < 20 && Math.abs(py - g.y) < 6) {
        g.done = true;
        const k = Math.round(kmh);
        if (k >= cfg.trapKmh) { const bonus = k * cfg.trapPerKmh; add(bonus); st.traps++; notice(`SPEED TRAP   ${k} KM/H   +${bonus}`, false, 1.82); }
        else if (k > 25) notice(`SPEED TRAP   ${k} / ${cfg.trapKmh} KM/H`, true, 1.05);
      }
      g.prev = s;
    }
  }
  const scorer = { state: st, reset, update, addGate, nextGateDist, contact, mult, gates, cfg, rand: () => (rnd = (rnd * 16807) % 2147483647) / 2147483647, seed: (n) => { rnd = n || 1; } };
  return scorer;
}

export function createFreewayRun({ scene, controllerManager: cm, cameraSystem, freeways, highwayTraffic, missionSystem, teleportTo, selectMode, selectTime, lightingSystem }) {
  if (!freeways || !highwayTraffic) return null;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const mk = (cls, parent = document.body, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
  const hud = mk('fr-hud');
  const run = mk('fr-run', hud);
  mk('fr-place', run).textContent = 'Freeway Run';
  const elScore = mk('fr-score', run, 'b'), elMulti = mk('fr-multi', run, 'i');
  const elStats = mk('fr-stats', run);
  const elNotice = mk('fr-notice', hud);
  const elRadar = mk('fr-radar', hud);
  const elMerge = mk('fr-merge', hud);
  const speedBox = mk('fr-speed');
  const elKmh = mk('fr-kmh', speedBox);
  const rpmBar = mk('fr-bar', speedBox); const rpmFill = mk('', rpmBar, 'i');
  const n2o = mk('fr-n2o', speedBox); mk('', n2o, 'span').textContent = 'N₂O';
  const n2oBar = mk('fr-bar', n2o); const n2oFill = mk('', n2oBar, 'i');
  const btns = mk('fr-btns');
  const bRestart = mk('fr-btn', btns, 'button'); bRestart.textContent = 'RESTART [R]'; bRestart.type = 'button';
  const bExit = mk('fr-btn', btns, 'button'); bExit.textContent = 'EXIT [ESC]'; bExit.type = 'button';
  const card = mk('fr-card');
  const cardBox = mk('', card);

  let best = 0;
  try { best = Number(localStorage.getItem(KEY)) || 0; } catch { /* private mode */ }
  let noticeUntil = 0, clock = 0;
  const scorer = createRunScorer({
    onNotice(text, bad, secs = 1.28) {
      elNotice.textContent = text; elNotice.classList.toggle('bad', !!bad); elNotice.classList.add('show'); noticeUntil = clock + secs;
    }
  });


  // --- The routes: the freeway chains' lanes, and a coarse grid of their points to find the player's lane ----------
  let runLanes = null, grid = null, startPick = null;
  const GC = 40;
  const gkey = (x, z) => Math.floor(x / GC) * 65536 + Math.floor(z / GC);
  function prepare() {
    if (runLanes) return;
    runLanes = freeways.lanes.filter((l) => l.speed >= CFG.minLaneSpeed && l.cum && l.len >= CFG.minLaneLen);
    if (!runLanes.length) runLanes = highwayTraffic.lanes.filter((l) => l.speed >= CFG.minLaneSpeed && l.cum);
    grid = new Map();
    runLanes.forEach((l, li) => l.pts.forEach((p, pi) => { const k = gkey(p.x, p.z); (grid.get(k) || grid.set(k, []).get(k)).push(li, pi); }));
    // the start: the lane with the most high-up deck that has a clear stretch (no barrier or pillar across the lane in the
    // 150 m ahead: some lanes begin at a gore or a junction wall) from 150 m in
    const clear = (l, i) => {
      for (let k = i; k < l.pts.length && l.cum[k] < l.cum[i] + 150; k++) {
        const p = l.pts[k];
        for (const c of cm.nearColliders(p.x, p.z, 3)) {
          if (p.y + 2 <= (c.minY ?? 0) || p.y + 0.2 >= c.maxY) continue;
          if (p.x > c.minX - 2.2 && p.x < c.maxX + 2.2 && p.z > c.minZ - 2.2 && p.z < c.maxZ + 2.2) return false;
        }
      }
      return true;
    };
    let bestScore = -1;
    startPick = null;
    for (const l of runLanes) {
      let hi = 0;
      for (const p of l.pts) if (p.y > 8) hi++;
      const s = hi * 2 + l.len / 100;
      if (s <= bestScore) continue;
      let idx = -1;
      for (let i = 1; i < l.pts.length - 60; i++) if (l.cum[i] > 150 && l.pts[i].y > 8 && clear(l, i)) { idx = i; break; }
      if (idx < 0) for (let i = 1; i < l.pts.length - 60; i++) if (l.cum[i] > 150 && clear(l, i)) { idx = i; break; }
      if (idx < 0) continue;
      bestScore = s;
      startPick = { lane: l, idx };
    }
    if (!startPick) startPick = { lane: runLanes[0], idx: Math.min(10, runLanes[0].pts.length - 1) };
  }
  const startPoint = () => { prepare(); const { lane, idx } = startPick; const p = lane.pts[idx]; return { x: p.x, y: p.y, z: p.z, heading: lane.yaw[idx] }; };

  // --- Marker on the deck + speed trap gates ------------------------------------------------------------------------
  const markerMat = new THREE.MeshBasicNodeMaterial({ color: 0xffb441, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const marker = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 90, 20, 1, true), markerMat);
  marker.visible = false;
  scene.add(marker);
  const gateMat = new THREE.MeshBasicNodeMaterial({ color: 0xffb441, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const gateGeo = new THREE.PlaneGeometry(22, 6);
  const gates = new THREE.Group();
  gates.visible = false;
  scene.add(gates);
  let markerPos = null;

  let state = 'idle'; // idle | run | results
  let armed = true, prevDrive, prevTime = null, offT = 0, merged = false, densT = 0;
  const car = () => cm.entities.car;

  // --- Where the player is on the freeway lanes ---------------------------------------------------------------------
  function locate(c) {
    let best = null, bd = 30 * 30;
    const h = c.heading, sx = Math.sin(h), cz = Math.cos(h);
    const x = c.position.x, z = c.position.z, y = c.position.y;
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
      const cell = grid.get(gkey(x + gx * GC, z + gz * GC));
      if (!cell) continue;
      for (let k = 0; k < cell.length; k += 2) {
        const l = runLanes[cell[k]], i = cell[k + 1], p = l.pts[i];
        if (Math.abs(p.y - y) > 6) continue;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d >= bd) continue;
        if (Math.sin(l.yaw[i]) * sx + Math.cos(l.yaw[i]) * cz < 0.3) continue; // the other way
        bd = d; best = { lane: l, idx: i };
      }
    }
    return best;
  }

  // Thicken the traffic around the player: cars well behind (passed) or very far are moved to the road ahead
  function densify(c) {
    const loc = locate(c);
    if (!loc) return;
    const lanes = [loc.lane, ...(loc.lane.sibs || [])];
    const frac = loc.lane.cum[loc.idx] / loc.lane.len;
    for (const L of lanes) {
      if (!L.cars) continue;
      const pu = frac * L.len;
      let ahead = 0;
      for (const o of L.cars) { const d = o.u - pu; if (d > 0 && d < 900) ahead++; }
      let moved = 0;
      for (const o of L.cars) {
        const d = o.u - pu;
        const behind = d < -250, far = d > 1800;
        if (!(behind || (far && ahead < CFG.densityAhead))) continue;
        if (moved >= 3) break;
        for (let tries = 0; tries < 4; tries++) {
          const u = pu + 380 + scorer.rand() * 520;
          if (u > L.len - 80) break;
          let free = true;
          for (const q of L.cars) if (q !== o && Math.abs(q.u - u) < 45) { free = false; break; }
          if (!free) continue;
          o.u = u; o.v = o.v0 * 0.9; o.seg = 0; o.stall = 0; o.hold = 0;
          moved++; if (far) ahead++;
          break;
        }
      }
    }
  }

  // --- Start / stop ---------------------------------------------------------------------------------------------------
  function start() {
    if (missionSystem?.inCut) return false;
    if (window.__city?.streetRace?.racing) window.__city.streetRace.end(); // one mode at a time
    prepare();
    if (state === 'idle') prevTime = lightingSystem?.activePresetId ?? null;
    if (cm.activeMode !== 'car') selectMode('car');
    const e = car();
    if (state === 'idle') prevDrive = e.drive;
    // the Mustang when another feature offers it, else the fastest car there is (the sports car's handling)
    try { if (typeof window.__city?.spawnMustang === 'function') window.__city.spawnMustang(); } catch { /* optional */ }
    // (the Mustang keeps its own handling: Highvale's Mustang profile, or Skyline Run's)
    if (e.drive?.handling !== 'skyline' && !e.drive?.hv?.factory) e.drive = SPORTS_DRIVE;
    const sp = startPoint();
    teleportTo(sp.x, sp.z, sp.heading); // (resets the car, the camera and the touch stick)
    // on the deck: the street query under it has no deck, so the car is put at the lane's own height
    e.position.set(sp.x, sp.y + 0.05, sp.z);
    e.heading = sp.heading;
    e.speed = CFG.startSpeed;
    e.vx = e.vz = 0;
    e.mesh.position.copy(e.position);
    e.mesh.rotation.y = e.heading;
    cameraSystem?.resetForTeleport?.();
    if (selectTime) selectTime('midnight');
    scorer.reset();
    scorer.seed((Date.now() % 100000) + 1);
    const { lane, idx } = startPick;
    gates.clear();
    let u = lane.cum[idx] + CFG.trapFirst;
    for (let n = 0; n < CFG.trapCount && u < lane.len - 120; n++, u += CFG.trapEvery) {
      const i = lane.cum.findIndex((cu) => cu >= u);
      if (i < 1) break;
      const p = lane.pts[i], yaw = lane.yaw[i];
      scorer.addGate({ x: p.x, y: p.y, z: p.z, tx: Math.sin(yaw), tz: Math.cos(yaw) });
      const m = new THREE.Mesh(gateGeo, gateMat);
      m.position.set(p.x, p.y + 3, p.z);
      m.rotation.y = yaw;
      gates.add(m);
    }
    gates.visible = true;
    densT = 0; offT = 0; merged = false;
    state = 'run';
    armed = false;
    card.classList.remove('on');
    hud.classList.add('on'); speedBox.classList.add('on'); btns.classList.add('on');
    document.body.classList.add('freeway-run');
    elMerge.textContent = 'HOLD GAS TO MERGE';
    elMerge.style.display = '';
    wrapCollisions(true);
    densify(e);
    return true;
  }

  function showCard(why) {
    state = 'results';
    const S = scorer.state, score = Math.floor(S.score);
    const isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem(KEY, String(best)); } catch { /* ignore */ } }
    cardBox.replaceChildren();
    mk('', cardBox, 'h2').textContent = 'FREEWAY RUN';
    mk('why', cardBox).textContent = why;
    mk('big', cardBox).textContent = score.toLocaleString('en-US');
    mk('', cardBox).textContent = isBest ? 'NEW PERSONAL BEST' : `PERSONAL BEST ${best.toLocaleString('en-US')}`;
    for (const [k, v] of [['Cars passed', S.passes], ['Near misses', S.near], ['Takedowns', S.takedowns], ['Top speed', `${Math.round(S.topKmh)} km/h`]]) {
      const r = mk('row', cardBox); mk('', r, 'span').textContent = k; mk('', r, 'b').textContent = v;
    }
    const b2 = mk('fr-btns2', cardBox);
    const r1 = mk('fr-btn', b2, 'button'); r1.textContent = 'RESTART [R]'; r1.type = 'button'; r1.addEventListener('click', () => start());
    const r2 = mk('fr-btn', b2, 'button'); r2.textContent = 'EXIT [ESC]'; r2.type = 'button'; r2.addEventListener('click', () => stop());
    card.classList.add('on');
    hud.classList.remove('on'); btns.classList.remove('on');
    wrapCollisions(false);
    gates.visible = false;
  }

  function stop() {
    if (state === 'idle') return;
    wrapCollisions(false);
    const e = car();
    if (e) e.drive = prevDrive ?? null;
    if (selectTime && prevTime && prevTime !== 'midnight') selectTime(prevTime);
    state = 'idle';
    armed = false;
    hud.classList.remove('on'); speedBox.classList.remove('on'); btns.classList.remove('on'); card.classList.remove('on');
    document.body.classList.remove('freeway-run');
    gates.visible = false;
  }

  // Collisions the controllers report (barriers, walls, street cars): CONTACT, and a heavy one ends the run
  function wrapCollisions(on) {
    if (on) {
      if (Object.prototype.hasOwnProperty.call(cm, 'reportCollision')) return;
      const orig = cm.reportCollision.bind(cm);
      cm.reportCollision = (a, b, kind, x, y, z, nx, ny, nz, speed) => {
        if (state === 'run' && speed > 1.5) {
          if (speed >= CFG.heavyCrash) { scorer.contact('CRASH'); showCard('You crashed.'); }
          else scorer.contact();
        }
        return orig(a, b, kind, x, y, z, nx, ny, nz, speed);
      };
    } else delete cm.reportCollision;
  }

  window.addEventListener('keydown', (e) => {
    if (state === 'idle') return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stop(); }
    else if (e.code === 'KeyR' && !e.repeat) { e.stopImmediatePropagation(); start(); }
  }, true);
  bRestart.addEventListener('click', () => start());
  bExit.addEventListener('click', () => stop());

  const fmt = (n) => Math.floor(n).toLocaleString('en-US');
  // --- Per frame ------------------------------------------------------------------------------------------------------
  function update(dt) {
    clock += dt;
    if (state === 'idle') {
      // the marker on the deck: visible and live only near the player
      if (!startPick) { if (!freeways.lanes?.length) return; prepare(); }
      if (!markerPos) { markerPos = startPoint(); marker.position.set(markerPos.x, markerPos.y + 45, markerPos.z); }
      const pe = cm.getActiveEntity();
      const d = Math.hypot(pe.position.x - markerPos.x, pe.position.z - markerPos.z);
      marker.visible = d < 700;
      if (!armed) { if (d > 70) armed = true; return; }
      if (d < 6 && Math.abs(pe.position.y - markerPos.y) < 4 && cm.activeMode === 'car' && !missionSystem?.inCut) start();
      return;
    }
    if (state !== 'run') return;
    const e = car();
    if (cm.activeMode !== 'car') { showCard('You left the car.'); return; }
    scorer.update(dt, e, highwayTraffic.cars);
    const S = scorer.state;
    if (!merged && e.speed > CFG.mergeSpeed) { merged = true; elMerge.style.display = 'none'; }
    if (noticeUntil && clock > noticeUntil) { elNotice.classList.remove('show'); noticeUntil = 0; }

    // off the freeway for too long
    const kind = freeways.layerKind(e.position.x, e.position.z, e.position.y);
    if (kind === null) {
      offT += dt;
      if (offT > CFG.offFreewaySecs) { showCard('You left the freeway.'); return; }
      if (offT > 1.5) { elMerge.textContent = `BACK ON THE FREEWAY   ${Math.ceil(CFG.offFreewaySecs - offT)}`; elMerge.style.display = ''; }
    } else { if (offT > 0 && merged) elMerge.style.display = 'none'; offT = 0; }

    densT -= dt;
    if (densT <= 0) { densT = 0.5; densify(e); }

    const kmh = S.kmh;
    if (S.score > best) { /* the best is stored when the run ends */ }
    elScore.textContent = fmt(S.score);
    const m = scorer.mult();
    elMulti.textContent = m > 1 ? ' ×' + m : '';
    elStats.textContent = `${(S.dist / 1000).toFixed(2)} KM   /   ${S.takedowns} TAKEDOWNS   /   ${S.traps} TRAPS   /   BEST ${fmt(Math.max(best, S.score))}`;
    if (S.drift >= CFG.driftBankMin) { elNotice.textContent = 'DRIFT  +' + fmt(S.drift); elNotice.classList.remove('bad'); elNotice.classList.add('show'); noticeUntil = clock + 0.3; }
    const gd = scorer.nextGateDist(e.position.x, e.position.z);
    elRadar.textContent = gd < 250 ? `◉  SPEED TRAP   ·   ${Math.ceil(gd)} M   /   ${CFG.trapKmh} KM/H` : '';
    elKmh.replaceChildren(String(Math.round(kmh)), Object.assign(document.createElement('small'), { textContent: 'KM/H' }));
    const top = ((e.drive && e.drive.speed) || 50) * 3.6 / DISPLAY_DIV;
    rpmFill.style.transform = `scaleX(${Math.min(1, kmh / top)})`;
    const nit = e.nitro;
    const hasN = typeof nit === 'number';
    n2o.classList.toggle('on', hasN);
    if (hasN) n2oFill.style.transform = `scaleX(${Math.max(0, Math.min(1, nit))})`;
  }

  return {
    start, stop, update, scorer, get state() { return state; }, get best() { return best; },
    get score() { return scorer.state.score; }, get run() { return scorer.state; }, startPoint,
    get lane() { prepare(); return startPick.lane; }
  };
}

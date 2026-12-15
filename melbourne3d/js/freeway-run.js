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
const CFG = {
  minLaneSpeed: 21, // freeway chain lanes (the city's bridge lanes crawl at 13)
  minLaneLen: 2500,
  offFreewaySecs: 5,
  heavyCrash: 24, // m/s into a wall: ends the run
  nearMissGap: 1.5, // m between the two bodies
  nearMissMinKmh: 80,
  carHalfWidth: 0.95,
  carHalfLen: 2.3,
  comboEvery: 3, comboMax: 8, comboTimeout: 4,
  trapKmh: 150, trapCount: 4, trapFirst: 700, trapEvery: 1100,
  driftMinSlip: 0.17, driftMinSpeed: 10, driftGrace: 0.35, driftBankMin: 15, driftRate: 2.5,
  densityAhead: 20, // traffic cars wanted within 900 m ahead per lane of the player's carriageway
  mergeSpeed: 25, // m/s: the "HOLD GAS" prompt goes
  startSpeed: 14
};
const kmhOf = (v) => Math.abs(v) * 3.6 / DISPLAY_DIV;

const CSS = `
.fr-hud { position: fixed; top: 84px; left: 50%; transform: translateX(-50%); z-index: 31; display: none; flex-direction: column; align-items: center;
  gap: 4px; color: #fff; font: 800 16px/1 'JetBrains Mono', monospace; pointer-events: none; text-shadow: 0 2px 10px rgba(0,0,0,.7); }
.fr-hud.on { display: flex; }
.fr-panel { display: flex; align-items: baseline; gap: 14px; padding: 8px 18px; border-radius: 12px; background: rgba(10,12,16,.82); }
.fr-score { font-size: clamp(26px, 6vw, 44px); letter-spacing: .02em; }
.fr-combo { font-size: clamp(18px, 4vw, 28px); color: #ffd23f; }
.fr-sub { display: flex; gap: 14px; font-size: 12px; opacity: .85; }
.fr-sub b { color: #ffd23f; }
.fr-notice { height: 24px; font-size: clamp(16px, 3.6vw, 22px); color: #ffd23f; opacity: 0; white-space: nowrap; }
.fr-notice.bad { color: #ff5a4d; }
.fr-notice.show { animation: fr-flash 1.1s ease-out; }
@keyframes fr-flash { 0% { opacity: 1; transform: scale(1.25); } 20% { opacity: 1; transform: scale(1); } 60% { opacity: 1; } 100% { opacity: 0; } }
.fr-merge { font-size: clamp(18px, 4vw, 26px); color: #fff; animation: fr-blink .8s steps(2) infinite; }
@keyframes fr-blink { 50% { opacity: .25; } }
.fr-speed { position: fixed; right: 18px; bottom: 150px; z-index: 31; display: none; text-align: right; color: #fff; pointer-events: none;
  font: 900 clamp(28px, 6vw, 46px)/1 'JetBrains Mono', monospace; text-shadow: 0 2px 10px rgba(0,0,0,.7); }
.fr-speed.on { display: block; }
.fr-speed small { display: block; font-size: 12px; opacity: .8; letter-spacing: .1em; }
.fr-n2o { display: none; margin-top: 6px; height: 7px; width: 120px; margin-left: auto; border-radius: 4px; background: rgba(255,255,255,.2); overflow: hidden; }
.fr-n2o.on { display: block; }
.fr-n2o i { display: block; height: 100%; width: 0; background: #3aa0ff; }
.fr-btns { position: fixed; top: 84px; right: 12px; z-index: 32; display: none; gap: 8px; }
.fr-btns.on { display: flex; }
.fr-btn { pointer-events: auto; padding: 8px 12px; border-radius: 10px; border: 0; background: rgba(10,12,16,.82); color: #fff; cursor: pointer;
  font: 800 12px/1 'JetBrains Mono', monospace; touch-action: manipulation; }
.fr-card { position: fixed; inset: 0; z-index: 45; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.45); }
.fr-card.on { display: flex; }
.fr-card > div { min-width: min(86vw, 340px); padding: 22px 26px; border-radius: 16px; background: rgba(10,12,16,.92); color: #fff;
  font: 700 15px/1.7 'JetBrains Mono', monospace; text-align: center; }
.fr-card h2 { margin: 0 0 6px; font: 900 22px/1.2 Inter, system-ui, sans-serif; color: #ffd23f; letter-spacing: .06em; }
.fr-card .big { font-size: 40px; font-weight: 900; line-height: 1.2; }
.fr-card .row { display: flex; justify-content: space-between; gap: 18px; }
.fr-card .why { opacity: .7; font-size: 12px; }
.fr-card .fr-btns2 { display: flex; gap: 10px; justify-content: center; margin-top: 14px; }
`;

export function createFreewayRun({ scene, controllerManager: cm, cameraSystem, freeways, highwayTraffic, missionSystem, teleportTo, selectMode, selectTime, lightingSystem }) {
  if (!freeways || !highwayTraffic) return null;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const mk = (cls, parent = document.body, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
  const hud = mk('fr-hud');
  const panel = mk('fr-panel', hud);
  const elScore = mk('fr-score', panel), elCombo = mk('fr-combo', panel);
  const elMerge = mk('fr-merge', hud);
  const elNotice = mk('fr-notice', hud);
  const sub = mk('fr-sub', hud);
  const elBest = mk('', sub, 'span'), elPass = mk('', sub, 'span');
  const speedBox = mk('fr-speed');
  const elKmh = mk('', speedBox, 'span');
  const kmhSmall = mk('', speedBox, 'small'); kmhSmall.textContent = 'KM/H';
  const n2o = mk('fr-n2o', speedBox); const n2oFill = mk('', n2o, 'i');
  const btns = mk('fr-btns');
  const bRestart = mk('fr-btn', btns, 'button'); bRestart.textContent = 'RESTART [R]'; bRestart.type = 'button';
  const bExit = mk('fr-btn', btns, 'button'); bExit.textContent = 'EXIT [Esc]'; bExit.type = 'button';
  const card = mk('fr-card');
  const cardBox = mk('', card);

  let best = 0;
  try { best = Number(localStorage.getItem(KEY)) || 0; } catch { /* private mode */ }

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
    // the start: the lane with the longest high-up stretch, a point 150 m into it
    let bestLane = null, bestScore = -1;
    for (const l of runLanes) {
      let hi = 0;
      for (const p of l.pts) if (p.y > 8) hi++;
      const s = hi * 2 + l.len / 100;
      if (s > bestScore) { bestScore = s; bestLane = l; }
    }
    // the first sustained elevated point in the lane, else 300 m in
    let idx = 0;
    const P = bestLane.pts;
    for (let i = 1; i < P.length - 60; i++) { if (P[i].y > 8 && bestLane.cum[i] > 150) { idx = i; break; } }
    if (!idx) idx = Math.max(1, P.findIndex((_, i) => bestLane.cum[i] > 300));
    startPick = { lane: bestLane, idx };
  }
  const startPoint = () => { prepare(); const { lane, idx } = startPick; const p = lane.pts[idx]; return { x: p.x, y: p.y, z: p.z, heading: lane.yaw[idx] }; };

  // --- Marker on the deck + speed trap gates ------------------------------------------------------------------------
  const markerMat = new THREE.MeshBasicNodeMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const marker = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 90, 20, 1, true), markerMat);
  marker.visible = false;
  scene.add(marker);
  const gateMat = new THREE.MeshBasicNodeMaterial({ color: 0xffb02e, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const gateGeo = new THREE.PlaneGeometry(22, 6);
  const gates = new THREE.Group();
  gates.visible = false;
  scene.add(gates);
  let markerPos = null;

  // --- State ----------------------------------------------------------------------------------------------------------
  let state = 'idle'; // idle | run | results
  let armed = true;
  let prevDrive, prevTime = null, prevCamTouched = false;
  let S = null; // the run
  let noticeT = 0;
  const car = () => cm.entities.car;
  const rec = new Map(); // traffic car -> { f: last forward offset, gap: smallest body gap while alongside, hit }
  let densT = 0;

  function fresh() {
    return { score: 0, streak: 0, comboT: 0, passes: 0, near: 0, topKmh: 0, off: 0, drift: 0, driftGrace: 0, traps: [], contactCd: 0,
      laneRef: null, idx: 0, merged: false, t: 0, why: '', rnd: 12345 };
  }
  const mult = () => Math.min(CFG.comboMax, 1 + Math.floor(S.streak / CFG.comboEvery));
  const rand = () => (S.rnd = (S.rnd * 16807) % 2147483647) / 2147483647;

  function notice(text, bad = false) {
    elNotice.textContent = text;
    elNotice.classList.toggle('bad', bad);
    elNotice.classList.remove('show');
    void elNotice.offsetWidth;
    elNotice.classList.add('show');
  }
  function add(points) { S.score += Math.round(points); }
  function contact(why = 'CONTACT') {
    if (S.contactCd > 0) return;
    S.contactCd = 0.8;
    S.streak = 0; S.comboT = 0;
    notice(why, true);
  }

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
          const u = pu + 380 + rand() * 520;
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
    prepare();
    if (state === 'idle') {
      prevTime = lightingSystem?.activePresetId ?? null;
    }
    if (cm.activeMode !== 'car') selectMode('car');
    const e = car();
    if (state === 'idle') prevDrive = e.drive;
    e.drive = SPORTS_DRIVE;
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
    S = fresh();
    S.rnd = (Date.now() % 100000) + 1;
    // speed traps: gates across the carriageway further along the lane
    const { lane, idx } = startPick;
    gates.clear();
    let u = lane.cum[idx] + CFG.trapFirst;
    for (let n = 0; n < CFG.trapCount && u < lane.len - 120; n++, u += CFG.trapEvery) {
      let i = lane.cum.findIndex((cu) => cu >= u);
      if (i < 1) break;
      const p = lane.pts[i], yaw = lane.yaw[i];
      const g = { x: p.x, y: p.y, z: p.z, tx: Math.sin(yaw), tz: Math.cos(yaw), prev: null, done: false };
      S.traps.push(g);
      const m = new THREE.Mesh(gateGeo, gateMat);
      m.position.set(p.x, p.y + 3, p.z);
      m.rotation.y = yaw; // (the plane's normal along the lane)
      gates.add(m);
    }
    gates.visible = true;
    densT = 0;
    rec.clear();
    state = 'run';
    armed = false;
    card.classList.remove('on');
    hud.classList.add('on'); speedBox.classList.add('on'); btns.classList.add('on');
    document.body.classList.add('freeway-run');
    elMerge.textContent = 'HOLD GAS TO MERGE';
    elMerge.style.display = '';
    notice('FREEWAY RUN');
    wrapCollisions(true);
    densify(e);
    drawHud();
    return true;
  }

  function showCard(why) {
    state = 'results';
    const isBest = S.score > best;
    if (isBest) { best = S.score; try { localStorage.setItem(KEY, String(best)); } catch { /* ignore */ } }
    cardBox.replaceChildren();
    const h = mk('', cardBox, 'h2'); h.textContent = 'FREEWAY RUN';
    const why_ = mk('why', cardBox); why_.textContent = why;
    const big = mk('big', cardBox); big.textContent = S.score.toLocaleString();
    const nb = mk('', cardBox); nb.textContent = isBest ? 'NEW PERSONAL BEST' : `PERSONAL BEST ${best.toLocaleString()}`;
    for (const [k, v] of [['Cars passed', S.passes], ['Near misses', S.near], ['Top speed', `${Math.round(S.topKmh)} km/h`]]) {
      const r = mk('row', cardBox); mk('', r, 'span').textContent = k; mk('', r, 'b').textContent = v;
    }
    const b2 = mk('fr-btns2', cardBox);
    const r1 = mk('fr-btn', b2, 'button'); r1.textContent = 'RESTART [R]'; r1.type = 'button'; r1.addEventListener('click', () => start());
    const r2 = mk('fr-btn', b2, 'button'); r2.textContent = 'EXIT [Esc]'; r2.type = 'button'; r2.addEventListener('click', () => stop());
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
    S = null;
    hud.classList.remove('on'); speedBox.classList.remove('on'); btns.classList.remove('on'); card.classList.remove('on');
    document.body.classList.remove('freeway-run');
    gates.visible = false;
    rec.clear();
  }

  // Collisions the controllers report (barriers, walls, street cars): CONTACT, and a heavy one ends the run
  function wrapCollisions(on) {
    if (on) {
      if (Object.prototype.hasOwnProperty.call(cm, 'reportCollision')) return;
      const orig = cm.reportCollision.bind(cm);
      cm.reportCollision = (a, b, kind, x, y, z, nx, ny, nz, speed) => {
        if (state === 'run' && S && speed > 1.5) {
          if (speed >= CFG.heavyCrash) { S.why = 'CRASHED'; contact('CRASH'); showCard('You crashed.'); }
          else contact();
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

  function drawHud() {
    elScore.textContent = S.score.toLocaleString();
    elCombo.textContent = `x${mult()}`;
    elBest.innerHTML = `BEST <b>${Math.max(best, S.score).toLocaleString()}</b>`;
    elPass.innerHTML = `PASSES <b>${S.passes}</b> &nbsp; NEAR <b>${S.near}</b>`;
  }

  // --- Per frame ------------------------------------------------------------------------------------------------------
  function update(dt) {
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
    S.t += dt;
    S.contactCd = Math.max(0, S.contactCd - dt);
    const sp = e.speed;
    const kmh = kmhOf(sp);
    S.topKmh = Math.max(S.topKmh, kmh);
    if (!S.merged && sp > CFG.mergeSpeed) { S.merged = true; elMerge.style.display = 'none'; }

    // combo timer
    if (S.streak > 0) { S.comboT += dt; if (S.comboT > CFG.comboTimeout) { S.streak = 0; S.comboT = 0; } }

    // off the freeway for too long
    const kind = freeways.layerKind(e.position.x, e.position.z, e.position.y);
    if (kind === null) { S.off += dt; if (S.off > CFG.offFreewaySecs) { showCard('You left the freeway.'); return; } if (S.off > 1.5) elMerge.textContent = `BACK ON THE FREEWAY ${Math.ceil(CFG.offFreewaySecs - S.off)}`, elMerge.style.display = ''; }
    else { if (S.off > 0 && S.merged) elMerge.style.display = 'none'; S.off = 0; }

    // traffic: passes, near misses, contact
    const sin = Math.sin(e.heading), cos = Math.cos(e.heading);
    const px = e.position.x, pz = e.position.z, py = e.position.y;
    const cars = highwayTraffic.cars;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i];
      if (!o.placed || o.hidden) continue;
      const dx = o.x - px, dz = o.z - pz;
      if (dx > 90 || dx < -90 || dz > 90 || dz < -90) { if (rec.size && rec.has(o)) rec.delete(o); continue; }
      if (Math.abs(o.y - py) > 3.5 || Math.sin(o.yaw) * sin + Math.cos(o.yaw) * cos < 0.6) continue;
      const f = dx * sin + dz * cos;
      const side = dx * cos - dz * sin;
      let r = rec.get(o);
      if (!r) { r = { f, gap: 99, hit: false }; rec.set(o, r); }
      if (Math.abs(f) < 12) {
        const gap = Math.abs(side) - 2 * CFG.carHalfWidth;
        if (gap < r.gap) r.gap = gap;
      }
      // the bodies overlap: contact (the highway cars have no collision of their own)
      if (Math.abs(f) < CFG.carHalfLen * 2 - 0.2 && Math.abs(side) < CFG.carHalfWidth * 2 - 0.1) {
        if (!r.hit) { r.hit = true; e.speed *= 0.8; }
        contact();
      }
      if (r.f > 0 && f <= 0 && Math.abs(side) < 7) {
        // passed
        if (!r.hit && S.contactCd <= 0) {
          S.passes++; S.streak++; S.comboT = 0;
          const m = mult();
          const pts = (40 + kmh * 0.6) * m;
          add(pts);
          if (r.gap < CFG.nearMissGap && kmh >= CFG.nearMissMinKmh) {
            S.near++;
            const np = (150 + kmh) * m;
            add(np);
            notice(`NEAR MISS +${Math.round(np + pts)}`);
          } else notice(`OVERTAKE +${Math.round(pts)}`);
        }
        rec.delete(o);
        continue;
      }
      r.f = f;
      if (f < -40) rec.delete(o);
    }
    if (rec.size > 400) rec.clear();

    // drift: slip angle x speed x combo, banked when the slide ends
    const vx = sin * sp + (e.vx || 0), vz = cos * sp + (e.vz || 0);
    const fwd = vx * sin + vz * cos, sideV = vx * cos - vz * sin;
    const slip = Math.atan2(Math.abs(sideV), Math.max(0.1, Math.abs(fwd)));
    if (Math.abs(sp) > CFG.driftMinSpeed && slip > CFG.driftMinSlip && S.contactCd <= 0.3) {
      S.drift += slip * kmh * mult() * CFG.driftRate * dt;
      S.driftGrace = CFG.driftGrace;
    } else if (S.drift > 0) {
      S.driftGrace -= dt;
      if (S.driftGrace <= 0) {
        if (S.drift >= CFG.driftBankMin) { add(S.drift); notice(`DRIFT +${Math.round(S.drift)}`); }
        S.drift = 0;
      }
    }

    // speed traps
    for (const g of S.traps) {
      const s = (px - g.x) * g.tx + (pz - g.z) * g.tz;
      const lat = Math.abs((px - g.x) * g.tz - (pz - g.z) * g.tx);
      if (!g.done && g.prev !== null && g.prev < 0 && s >= 0 && lat < 20 && Math.abs(py - g.y) < 6) {
        g.done = true;
        if (kmh >= CFG.trapKmh) { const p = 500 + (kmh - CFG.trapKmh) * 12.5; add(p); notice(`SPEED TRAP ${Math.round(kmh)} KM/H +${Math.round(p)}`); }
        else notice(`SPEED TRAP ${Math.round(kmh)} KM/H: TOO SLOW`, true);
      }
      g.prev = s;
    }

    // keep the road busy
    densT -= dt;
    if (densT <= 0) { densT = 0.5; densify(e); }

    elKmh.textContent = Math.round(kmh);
    drawHud();
    const nit = e.nitro;
    const hasN = typeof nit === 'number';
    n2o.classList.toggle('on', hasN);
    if (hasN) n2oFill.style.width = `${Math.max(0, Math.min(1, nit)) * 100}%`;
  }

  return {
    start, stop, update, get state() { return state; }, get best() { return best; },
    get score() { return S ? S.score : 0; }, get run() { return S; }, startPoint,
    get lane() { prepare(); return startPick.lane; }
  };
}

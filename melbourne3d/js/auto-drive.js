// Auto drive: click the waypoint (its marker, the button, or a spot on the full map) and the car drives itself there along the GPS
// route while a director cuts between film cameras. "Skip drive" is the fast mode: straight to the waypoint, so to the next job.
//   const ad = createAutoDrive({ cm, cameraSystem, mapSystem, trafficSystem, tramSystem, gameplay, missions, teleportTo })
//   ad.start() / ad.stop(why) / ad.skip()   ad.preUpdate(dt) before controllerManager.update, ad.postUpdate() after it
//   ad.applyCamera(dt) after cameraSystem.update
// It drives the car through its own controls (the same keys a player holds), so it handles, leans and crashes like any drive.
// Any steering, throttle or brake from the player hands the wheel straight back.
import * as THREE from 'three/webgpu';
import { createGps } from './gps.js';
import { floorAt, terrainHeight } from './terrain.js';
import { polygonContains } from './building-collision.js';
import { blockAt } from './city-config.js';
import { buildingContact, collisionBody } from './controllers.js';

const STEP = 2; // metres between path points
// "Step on it" (mission drives): [normal, fast] for cornering, braking, the street's speed and the car's own pull
// and, in traffic: how soon it pulls out (s), how quickly it moves across (m/s), how fast it goes by (m/s)
// and what it brakes at (m/s2). No traffic light is waited at: a queue is something to drive round
const FAST = { cruise: 4, boost: 4.5, shot: 0.55, wait: 0.1, slew: 7.5, pass: 40, walk: 2.8, yield: 70, kick: 16, brake: 14 };
const LAT_G = 4.2, BRAKE = 4.5; // m/s2: how hard it corners and slows
const CORNER = { auto: 4.5, fast: 14 }; // m/s2 round a bend
const WHEELBASE = 2.76, TURN = WHEELBASE * 17; // the car's own steering lock at speed (js/controllers.js)
const KEEP = 1.75; // metres kept from the car's middle to a kerb or anything standing
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const CSS = `
.ad-bar { position: fixed; left: 312px; bottom: 26px; z-index: 32; display: flex; gap: 8px; }
.ad-bar[hidden], body.roo-on .ad-bar, body.roo-on .ad-map, body.cinematic .ad-bar, body.cutscene .ad-bar, body.in-room .ad-bar { display: none; }
.ad-btn { padding: 9px 14px; min-height: 44px; border: 1px solid rgba(255,255,255,.45); border-radius: 999px; background: rgba(10,12,16,.72); color: #fff;
  font: 700 13px/1.1 Inter, system-ui, sans-serif; letter-spacing: .02em; cursor: pointer; touch-action: manipulation; white-space: nowrap; }
.ad-btn.main { background: #ff4fa3; border-color: #ff4fa3; color: #1a0510; }
.ad-btn:hover, .ad-btn:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
.ad-btn[hidden] { display: none; }
.ad-map { position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); z-index: 5; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; max-width: 94vw;
  padding: 10px 12px; border-radius: 14px; background: rgba(10,12,16,.88); color: #fff; font: 600 13px/1.3 Inter, system-ui, sans-serif; }
.ad-map[hidden] { display: none; }
.ad-map span { flex: 1 1 100%; text-align: center; }
.ad-film { position: fixed; left: 0; right: 0; height: 7vh; background: #000; z-index: 25; pointer-events: none; transition: transform .7s ease; }
.ad-film.t { top: 0; transform: translateY(-100%); } .ad-film.b { bottom: 0; transform: translateY(100%); }
body.auto-film .ad-film { transform: none; }
body.auto-film .gm-sub { bottom: calc(7vh + 24px); }
body.auto-film .ad-bar { left: auto; right: 18px; bottom: calc(7vh + 16px); }
body.auto-film :is(#hud-cluster, header, .brand, .mu-touch, .gp-speedo, .gp-prompt, .gp-horn, .gm-skipjob, .gm-pointer, #touch-controls, .toolbar, .car-panel) { visibility: hidden; }
.ad-fade { position: fixed; inset: 0; background: #000; opacity: 0; z-index: 58; pointer-events: none; transition: opacity .3s ease; }
.ad-fade.on { opacity: 1; }
body.touch-enabled.auto-film .gm-sub { bottom: calc(7vh + 74px); }
@media (max-width: 620px) and (orientation: portrait) {
  body.touch-enabled:not(.auto-film) .ad-bar { left: 12px; bottom: auto; top: 310px; flex-direction: column; gap: 5px; }
  body.touch-enabled:not(.auto-film) .ad-btn { min-height: 40px; }
  body.touch-enabled.auto-film .ad-bar { top: auto; bottom: calc(7vh + 16px); left: 50%; right: auto; transform: translateX(-50%); }
  body.auto-film .ad-bar { left: 50%; right: auto; transform: translateX(-50%); }
  .ad-map { width: 94vw; bottom: 120px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  body.touch-enabled:not(.auto-film) .ad-bar { left: 262px; bottom: 12px; gap: 6px; } /* (along the bottom, beside the station button: at the right it sat on the N2O) */
  body.touch-enabled:not(.auto-film) .ad-btn { padding: 9px 11px; font-size: 12px; }
  body.touch-enabled.auto-film .ad-bar { left: auto; right: 14px; top: auto; bottom: calc(7vh + 12px); }
}
`;

export function createAutoDrive({ cm, cameraSystem, mapSystem, trafficSystem, gameplay = () => null, missions = () => null, teleportTo, trees = null, props = null, freeways = null, highway = null }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const mk = (tag, cls, parent = document.body, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; parent.append(e); return e; };
  const button = (parent, text, fn, main = false) => {
    const b = mk('button', 'ad-btn' + (main ? ' main' : ''), parent, text); b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); b.blur(); fn(); }); return b;
  };
  mk('div', 'ad-film t'); mk('div', 'ad-film b');
  const fadeEl = mk('div', 'ad-fade');
  const bar = mk('div', 'ad-bar'); bar.hidden = true;
  const bDrive = button(bar, 'Auto drive', () => (on ? stop('You have the wheel.') : start()), true);
  const bCam = button(bar, 'Normal camera', () => { film = !film; shot = null; if (!film) endFilm(); });
  const bFast = button(bar, 'Step on it', () => stepOnIt(!(on && fast)));
  const bSkip = button(bar, 'Skip drive', () => skip());
  let fast = false, honest = false; // (honest: js/autoplay.js drives: the car is never put anywhere, only driven)

  let lim = null, on = false, film = true, token = 0, back = 0, backSteer = 0, threes = 0, tries = 0, reached = 0, idle = 0, gone = 0;
  let path = null; // [{ x, z, v, h }]
  let at = 0, key = '', off = 0, offWant = 0, stuck = 0, waitT = 0, passT = 0, held = 0, finalLeg = false, t = 0, gps = null, widths = null;

  const car = () => cm.entities.car;
  const wp = () => mapSystem.waypoint;
  const keyOf = (w) => (w ? `${Math.round(w.x)}|${Math.round(w.z)}` : '');
  const cls = document.body.classList;
  const busy = () => !!missions()?.busy || cls.contains('cinematic') || cls.contains('cutscene') || cls.contains('in-room');
  const say = (s, secs = 2.5) => missions()?.sub?.(s, secs);
  const step = () => missions()?.step || null;
  const canSkip = () => !!wp() && !busy() && !step()?.lead && !step()?.targets && !step()?.roo?.chase && !step()?.ride;
  const fade = (fn) => { const my = ++token; fadeEl.classList.add('on'); setTimeout(async () => { try { if (my === token) await fn(); } finally { setTimeout(() => fadeEl.classList.remove('on'), 120); } }, 320); };

  // ---------------------------------------------------------------- the way there
  const layer = (x, z, y) => (freeways && freeways.layerKind(x, z, y) !== null ? 1 : null); // (the car is on a freeway)
  // how far left of a street's centreline to drive (traffic keeps left): a quarter of a two-way street
  function leftOf(x, z, h) {
    if (!widths) { widths = new Map(); for (const l of gps.links) widths.set(l, l.w || 8); }
    const s = gps.snap(x, z);
    if (!s || s.d > 6) return 0;
    const w = Math.min(24, widths.get(s.link)), lanes = Math.max(1, s.link.lanes || 1);
    if (s.link.dir) return lanes > 1 ? w / (2 * lanes) * (lanes % 2 ? 0 : 1) : 0;
    return Math.min(w / 4, 4.5);
  }
  function plan(fromX, fromZ) {
    const w = wp(); if (!w) return null;
    if (!gps) {
      gps = mapSystem.gps || (mapSystem.gps = createGps());
      // streets of the map that are only paving in the game (footpaths, plazas): kept out of the way there
      for (const l of gps.links) {
        if (l.fwy || l.track) continue; // (a track is meant to be off the streets: js/gps.js)
        let n = 0, on = 0;
        for (let k = 0; k + 1 < l.xs.length; k++) {
          const len = l.cum[k + 1] - l.cum[k], m = Math.max(1, Math.ceil(len / 9));
          for (let j = 0; j < m; j++) { const f = (j + 0.5) / m, b = blockAt(l.xs[k] + (l.xs[k + 1] - l.xs[k]) * f, l.zs[k] + (l.zs[k + 1] - l.zs[k]) * f); n++; if (b && !b.median) on++; }
        }
        if (on / n > 0.4) { l.cost = l.L * 8 + 40; l.bad = true; }
      }
      mapSystem.route = null; // (the line on the map shows the same way)
    }
    const r = gps.trip({ x: fromX, z: fromZ, y: car().position.y }, w.x, w.z, cm.activeMode === 'car' ? layer : null);
    if (!r || r.pts.length < 2 || r.length < 5) return null;
    // even points
    const P = [];
    let carry = 0;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 1e-6) continue;
      let s = carry;
      // (`y`: up on a freeway, its road's height there; `lanes`: how many it has)
      const up = a.y !== undefined && b.y !== undefined;
      for (; s < L; s += STEP) P.push({ x: a.x + (b.x - a.x) * s / L, z: a.z + (b.z - a.z) * s / L, h: Math.atan2(b.x - a.x, b.z - a.z), y: up ? a.y + (b.y - a.y) * s / L : undefined, lanes: up ? Math.min(a.lanes, b.lanes) : 0 });
      carry = s - L;
    }
    const e = r.pts[r.pts.length - 1]; P.push({ x: e.x, z: e.z, h: P.length ? P[P.length - 1].h : 0 });
    const Q = fitToRoad(P);
    // speeds: the street's own, slower for the bends, and slowing down for them in time
    for (let i = 0; i < Q.length; i++) {
      const a = Q[Math.max(0, i - 2)], b = Q[Math.min(Q.length - 1, i + 2)], k = Math.max(Math.abs(wrap(b.h - a.h)) / (4 * STEP), 1e-4);
      const g = i % 10 || Q[i].y !== undefined ? null : gps.snap(Q[i].x, Q[i].z);
      Q[i].cruise = Q[i].y !== undefined ? (Q[i].lanes > 1 ? 25 : 16) : g ? (g.link.w >= 13 ? 23 : g.link.w >= 9 ? 18 : 14) : Q[i - 1]?.cruise || 16;
      // (what the tyres will hold, and what the steering can turn at that speed)
      const v = Math.min(Q[i].cruise * (fast ? FAST.cruise : 1), Math.sqrt((fast ? CORNER.fast : CORNER.auto) / k), ((fast ? 0.85 : 0.65) * 17 / (1.6 * k)) ** (1 / 1.75));
      Q[i].v = Math.max(4.5, v);
    }
    Q[Q.length - 1].v = 3;
    for (let i = Q.length - 2; i >= 0; i--) Q[i].v = Math.min(Q[i].v, Math.sqrt(Q[i + 1].v ** 2 + 2 * (fast ? FAST.brake : BRAKE) * STEP));
    return Q;
  }

  // ---------------------------------------------------------------- staying on the road
  // Is (x, z) somewhere a wheel may go: roadway or a deck (not a kerb island, footpath or lawn), and nothing standing there
  function roadAt(x, z) { return !blockAt(x, z) || (cm.layerHeight ? cm.layerHeight(x, z, terrainHeight(x, z)) !== null : false); }
  const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  // how many of the eight points round (x, z) are off the road
  const offRoad = (x, z, r = KEEP) => RING.reduce((n, [c, d]) => n + (roadAt(x + c * r, z + d * r) ? 0 : 1), roadAt(x, z) ? 0 : 4);
  function standing(x, z) {
    const y = terrainHeight(x, z);
    if ((cm.nearColliders?.(x, z, KEEP + 1) || []).some((b) => x > b.minX - KEEP && x < b.maxX + KEEP && z > b.minZ - KEEP && z < b.maxZ + KEEP && !(b.minY > y + 2) && !(b.maxY < y + 0.5) && (!b.polygon || polygonContains(b.polygon, x, z)))) return true;
    return !!props?.near(x, z, KEEP).length;
  }
  const mean = (a, n) => { const c = [0]; for (const v of a) c.push(c[c.length - 1] + v); return a.map((_, i) => { const k = Math.min(n, i, a.length - 1 - i); return (c[i + k + 1] - c[i - k]) / (2 * k + 1); }); };
  // From the street's centreline to the line to drive: the left lane, corners rounded, never over a kerb. The sideways
  // place at each point is picked for the whole way at once (cheapest run of places: near the lane, clear, no jinks)
  function fitToRoad(P) {
    if (props && !props.hash.size) props.scan();
    let bx = P.map((p) => p.x), bz = P.map((p) => p.z);
    for (let k = 0; k < 2; k++) { bx = mean(bx, 3); bz = mean(bz, 3); }
    const n = P.length, hb = bx.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return Math.atan2(bx[b] - bx[a], bz[b] - bz[a]); });
    const GAP = 0.45, M = 41, lat = (j) => (j - 20) * GAP; // (positive: left of the way)
    let cost = new Float64Array(M), next = new Float64Array(M);
    const from = [];
    for (let i = 0; i < n; i++) {
      const up = P[i].y !== undefined, want = up ? 0 : leftOf(P[i].x, P[i].z, P[i].h), back = new Int8Array(M); // (a freeway's points run down its left lane already, clear of everything)
      for (let j = 0; j < M; j++) {
        const l = lat(j), x = bx[i] + Math.cos(hb[i]) * l, z = bz[i] - Math.sin(hb[i]) * l;
        let best = i ? 1e18 : 0, bj = j;
        if (i) for (let q = Math.max(0, j - 3); q <= Math.min(M - 1, j + 3); q++) { const c = cost[q] + 1.6 * (lat(q) - l) ** 2; if (c < best) { best = c; bj = q; } }
        next[j] = best + (up ? 2 * l * l : 0.12 * (l - want) ** 2 + (l < -0.5 ? 0.4 : 0) + offRoad(x, z) * 60 + (standing(x, z) ? 400 : 0));
        back[j] = bj - j;
      }
      from.push(back); [cost, next] = [next, cost];
    }
    let j = 0; for (let q = 1; q < M; q++) if (cost[q] < cost[j]) j = q;
    const xs = new Array(n), zs = new Array(n);
    for (let i = n - 1; i >= 0; i--) { const l = lat(j); xs[i] = bx[i] + Math.cos(hb[i]) * l; zs[i] = bz[i] - Math.sin(hb[i]) * l; j += from[i][j]; }
    // pulled smooth like a band, and pushed back off the kerbs as it goes
    for (let pass = 0; pass < 30; pass++) {
      for (let i = 1; i < n - 1; i++) {
        const x = xs[i] + ((xs[i - 1] + xs[i + 1]) / 2 - xs[i]) * 0.5, z = zs[i] + ((zs[i - 1] + zs[i + 1]) / 2 - zs[i]) * 0.5;
        if (P[i].y !== undefined) { if (P[Math.min(n - 1, i + 12)].y !== undefined && P[Math.max(0, i - 12)].y !== undefined) { xs[i] = x; zs[i] = z; } continue; } // (a ramp's foot is not cut across: its walls)
        let px = 0, pz = 0;
        for (const [c, d] of RING) if (!roadAt(x + c * KEEP, z + d * KEEP)) { px -= c; pz -= d; }
        const m = Math.hypot(px, pz), nx = m ? x + px / m * 0.3 : x, nz = m ? z + pz / m * 0.3 : z;
        if (!standing(nx, nz)) { xs[i] = nx; zs[i] = nz; }
      }
    }
    // even points again
    const Q = [];
    let carry = 0;
    for (let i = 0; i + 1 < n; i++) {
      const L = Math.hypot(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
      if (L < 1e-6) continue;
      let d = carry;
      for (; d < L; d += STEP) Q.push({ x: xs[i] + (xs[i + 1] - xs[i]) * d / L, z: zs[i] + (zs[i + 1] - zs[i]) * d / L, h: 0, v: 0, y: P[i].y, lanes: P[i].lanes });
      carry = d - L;
    }
    Q.push({ x: xs[n - 1], z: zs[n - 1], h: 0, v: 0 });
    for (let i = 0; i < Q.length; i++) { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(Q.length - 1, i + 1)]; Q[i].h = Math.atan2(b.x - a.x, b.z - a.z); }
    return Q;
  }

  // ---------------------------------------------------------------- start, stop, skip
  // a mission's plain drive: a place to get to with nothing to chase, tail, fight or beat the clock at
  const plainDrive = () => !!missions()?.plainDrive;
  function stepOnIt(v) {
    if (!v) { fast = false; cm.autoBoost = 1; replan(); return; }
    if (!plainDrive()) return;
    fast = true;
    if (on) replan(); else if (!start(true)) fast = false;
  }
  function replan() {
    if (!on) return;
    const c = car(), p = plan(c.position.x, c.position.z);
    if (p) { path = p; at = reached = idle = 0; off = offWant = 0; finalLeg = false; shot = null; }
  }
  function start(quick = false, opts = {}) {
    if (document.body.classList.contains('roo-on')) return false; // (a kangaroo hops the whole way: js/kangaroo-player.js)
    if (on || busy()) return false;
    fast = quick === true; honest = !!opts.honest;
    if (honest && cm.activeMode !== 'car') return false;
    const w = wp();
    if (!w) { say('Click a spot on the map first, then Auto drive.'); return false; }
    const e = cm.getActiveEntity();
    const p = plan(e.position.x, e.position.z);
    if (!p) { say('You are already there.'); return false; }
    const inCar = cm.activeMode === 'car';
    const far = !honest && (Math.hypot(p[0].x - e.position.x, p[0].z - e.position.z) > 14 || Math.abs(wrap(p[Math.min(6, p.length - 1)].h - e.heading)) > 1.5
      || (p[0].y === undefined && offRoad(e.position.x, e.position.z, 0.9) > 0 && Math.hypot(p[0].x - e.position.x, p[0].z - e.position.z) > 2.5)); // (left up on the footpath: start from the lane)
    const go = () => {
      if (busy() || !wp()) return;
      if (!inCar) { gameplay()?.beforeMode?.('car'); if (cm.activeMode !== 'car') cm.setMode('car'); }
      if (!inCar || far) place(p[0], p[Math.min(3, p.length - 1)].h);
      path = p; key = keyOf(wp()); at = reached = idle = 0; off = offWant = 0; stuck = waitT = passT = held = t = back = tries = threes = 0; finalLeg = false; on = true; shot = null; lastShot = '';
      if (!honest) say(fast ? 'Stepping on it. Steer at any time to take over.' : 'Auto drive. Steer at any time to take over.', 3);
    };
    if (!inCar || far) fade(go); else go();
    return true;
  }
  function stop(why = '') {
    if (!on) return;
    on = false; path = null; token++; fast = false; cm.autoBoost = 1;
    fadeEl.classList.remove('on');
    release(); endFilm();
    if (why) say(why);
  }
  let preset = null; // the player's own camera, given back afterwards
  function endFilm() {
    shot = null;
    if (!cls.contains('auto-film')) return;
    cls.remove('auto-film');
    if (fov0) { cameraSystem.camera.fov = fov0; cameraSystem.camera.updateProjectionMatrix(); fov0 = 0; }
    cameraSystem.resetForTeleport();
    if (preset && preset !== 'chase') cameraSystem.setCameraPreset(preset, true);
  }
  function skip() {
    if (document.body.classList.contains('roo-on')) return false; // (a kangaroo hops the whole way: js/kangaroo-player.js)
    if (!canSkip()) return false;
    fade(() => {
      const w = wp(); if (!w || busy()) return;
      stop();
      if (step()?.foot && cm.activeMode === 'car') gameplay()?.leaveCarNow?.();
      teleportTo(w.x, w.z, cm.getActiveEntity().heading);
    });
    return true;
  }

  // ---------------------------------------------------------------- driving
  const KEYS = ['forward', 'backward', 'left', 'right', 'up', 'nitro', 'sprint'];
  const playersHands = () => ['forward', 'backward', 'left', 'right', 'up'].some((k) => cm._keyboardKeys[k] || cm._touchKeys[k] > 0.25 || cm._gamepadKeys[k] > 0.25);
  function release() { delete cm.keys.auto; for (const k of KEYS) if (Object.hasOwn(cm.keys, k)) cm._blendInput(k); }

  // everything on the road near the car: { x, z, r, vx, vz }
  const things = [], walked = new WeakMap();
  function gather(c, dt) {
    things.length = 0;
    const px = c.position.x, pz = c.position.z, add = (x, z, half, h, v) => { if (Math.abs(x - px) < 110 && Math.abs(z - pz) < 110) things.push({ x, z, half, h, v }); };
    if (highway) for (const v of highway.cars) if (v.placed && Math.abs(v.y - c.position.y) < 2.5) add(v.x, v.z, v.len / 2, v.yaw, v.v);
    if (path[at].y !== undefined && Math.abs(c.position.y - terrainHeight(px, pz)) > 2.5) return; // (up on a deck or down a tunnel: the streets' traffic is somewhere else)
    for (const list of [trafficSystem.cars, trafficSystem.buses || []]) for (const v of list) if (!v.driven && (v.edge || v.parked)) add(v.x, v.z, v.halfL || v.half || 2.3, v.yaw + (v.yawOffset || 0), v.speed || 0);
    for (const q of trafficSystem.peds) if (q.placed && !q.dead && Math.abs(q.x - px) < 45 && Math.abs(q.z - pz) < 45) {
      add(q.x, q.z, 0.4, 0, 0);
      const o = walked.get(q); // (and where they will be in a moment, stepping off the kerb)
      if (o && dt > 0) {
        o.vx += ((q.x - o.x) / dt - o.vx) * 0.2; o.vz += ((q.z - o.z) / dt - o.vz) * 0.2; o.x = q.x; o.z = q.z;
        if (Math.hypot(o.vx, o.vz) < 6) for (const f of [0.7, 1.5]) add(q.x + o.vx * f, q.z + o.vz * f, 0.4, 0, 0);
      } else walked.set(q, { x: q.x, z: q.z, vx: 0, vz: 0 });
    }
    for (const f of trafficSystem.externals || []) add(f.x, f.z, f.halfL, f.yaw, f.speed || 0);
  }
  // somebody on foot on the road ahead, anywhere across it (the cars that stopped are letting them over)
  function crossing(reach) {
    if (path[at].y !== undefined) return Infinity; // (nobody walks on a freeway; they may be under it)
    for (const q of things) {
      if (q.half >= 1) continue;
      for (let i = at + 1; i < Math.min(path.length, at + Math.ceil(reach / STEP)); i++) {
        const p = path[i];
        if (Math.hypot(p.x - q.x, p.z - q.z) < 7 && !blockAt(q.x, q.z)) return (i - at) * STEP;
      }
    }
    return Infinity;
  }
  // the nearest thing in the way with the car `o` metres right of the path: { gap, v }
  function ahead(o, reach) {
    let gap = Infinity, v = 0;
    for (const q of things) {
      let bi = -1, bd = 1e9;
      for (let i = at; i < Math.min(path.length, at + Math.ceil(reach / STEP)); i += 1) { const d = Math.hypot(path[i].x - q.x, path[i].z - q.z); if (d < bd) { bd = d; bi = i; } }
      if (bi <= at || bd > q.half + 6) continue;
      const p = path[bi], right = -(q.x - p.x) * Math.cos(p.h) + (q.z - p.z) * Math.sin(p.h);
      const al = Math.cos(q.h - p.h), wide = q.half < 1 ? 1 : Math.abs(al) * 1 + Math.sqrt(1 - al * al) * q.half;
      if (Math.abs(right - o) > wide + 1.15) continue;
      const long = q.half < 1 ? 0.5 : Math.abs(al) * q.half + Math.sqrt(1 - al * al);
      const g = (bi - at) * STEP - long - 2.3;
      if (g < gap) { gap = g; v = q.v * al; }
    }
    return { gap, v };
  }
  // "Step on it": cars going our way, coming up within 40 m, pull over to make way (towards the kerb first)
  function makeWay(c) {
    for (const list of [trafficSystem.cars, trafficSystem.buses || []]) for (const q of list) {
      if (q.driven || q.parked || !q.edge || q.wreck || Math.abs(q.x - c.position.x) > 45 || Math.abs(q.z - c.position.z) > 45) continue;
      let bi = -1, bd = 9;
      for (let i = at; i < Math.min(path.length, at + FAST.yield / STEP); i++) { const d = Math.hypot(path[i].x - q.x, path[i].z - q.z); if (d < bd) { bd = d; bi = i; } }
      if (bi < 0 || Math.cos(q.yaw - path[bi].h) < 0.7) continue;
      const p = path[bi], now = -(q.x - p.x) * Math.cos(p.h) + (q.z - p.z) * Math.sin(p.h) - off, was = now - (q.aside || 0);
      if ((bi - at) * STEP < 3 || Math.abs(was) > 2.8) continue;
      const room = (to) => { const d = to - was, x = q.x - Math.cos(p.h) * (d - (q.aside || 0)), z = q.z + Math.sin(p.h) * (d - (q.aside || 0)); return Math.abs(d) <= 3.2 && !blockAt(x - Math.cos(p.h) * Math.sign(d), z + Math.sin(p.h) * Math.sign(d)); };
      const to = [was > 0.4 ? 2.6 : -2.6, was > 0.4 ? -2.6 : 2.6].find(room);
      if (to !== undefined) { q.yieldTo = to - was; q.yieldT = 0.8; }
    }
  }
  const solidAt = (x, z, r = 1.2) => (cm.nearColliders?.(x, z, r + 1) || []).some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r && !(b.minY > car().position.y + 2.5) && !(b.maxY < car().position.y + 0.3) && (!b.polygon || polygonContains(b.polygon, x, z)));
  const spot = (i, o) => { const p = path[Math.min(path.length - 1, i)]; return { x: p.x - Math.cos(p.h) * o, z: p.z + Math.sin(p.h) * o }; };
  // (`o` metres right of the path, drawn back in where that would put a wheel over a kerb)
  function roadSpot(i, o) {
    let s = spot(i, o);
    if (path[Math.min(path.length - 1, i)].y !== undefined) return s;
    while (Math.abs(o) > 0.4 && (offRoad(s.x, s.z, 1.2) || standing(s.x, s.z))) { o -= Math.sign(o) * 0.4; s = spot(i, o); }
    return s;
  }
  // a car alongside, on the side the car would move to (`move`: metres to the right)
  function beside(c, move) {
    if (Math.abs(move) < 0.3) return false;
    const s = Math.sin(c.heading), k = Math.cos(c.heading);
    return things.some((q) => {
      if (q.half < 1) return false;
      const dx = q.x - c.position.x, dz = q.z - c.position.z, along = dx * s + dz * k, right = (dz * s - dx * k) * Math.sign(move);
      return Math.abs(along) < q.half + 3 && right > 0.6 && right < 3.4;
    });
  }
  // somebody who will be across our way when we get there (a car turning or crossing): metres to that place
  function meeting(v) {
    for (let i = at + 2; i < Math.min(path.length, at + 55); i++) {
      const d = (i - at) * STEP, tm = d / Math.max(v, 6);
      if (tm > 3) break;
      const s = spot(i, off), h = path[i].h;
      for (const q of things) {
        if (q.half < 1 || Math.abs(q.v) < 1 || Math.cos(q.h - h) > 0.85) continue;
        const dx = s.x - q.x - Math.sin(q.h) * q.v * tm, dz = s.z - q.z - Math.cos(q.h) * q.v * tm;
        const al = Math.abs(dx * Math.sin(q.h) + dz * Math.cos(q.h)), ac = Math.abs(dx * Math.cos(q.h) - dz * Math.sin(q.h));
        const c = Math.abs(Math.cos(q.h - h)), sn = Math.abs(Math.sin(q.h - h));
        if (al < q.half + 2.2 * c + 0.9 * sn + 0.5 && ac < 1 + 2.2 * sn + 0.9 * c + 0.3) return d;
      }
    }
    return Infinity;
  }

  function preUpdate(dt) {
    if (!on) return;
    t += dt;
    const c = car();
    if (cm.activeMode !== 'car' || busy() || !wp()) { stop(); return; }
    if (t > 0.6 && playersHands()) { stop('You have the wheel.'); return; }
    if (keyOf(wp()) !== key) { // the job moved on: a new place to go
      const p = plan(c.position.x, c.position.z);
      if (!p || Math.abs(wrap(p[Math.min(6, p.length - 1)].h - c.heading)) > 1.5) { stop(); return; }
      path = p; key = keyOf(wp()); at = reached = idle = 0; off = offWant = 0; finalLeg = false;
    }
    // where it is along the path
    let bd = 1e9, bi = at;
    // (`cross`: how far the car is from the line it means to be on, passing included)
    for (let i = Math.max(0, at - 3); i < Math.min(path.length, at + 8); i++) { const d = Math.hypot(path[i].x - c.position.x, path[i].z - c.position.z); if (d < bd) { bd = d; bi = i; } }
    at = bi;
    if (at > reached) { reached = at; idle = 0; } else idle += dt;
    if (idle > (fast ? 75 : 90)) { idle = 0; hop(10); return; }
    const q0 = path[at], cross = Math.abs(-(c.position.x - q0.x) * Math.cos(q0.h) + (c.position.z - q0.z) * Math.sin(q0.h) - off);
    if (fast && !honest && !plainDrive()) { stepOnIt(false); return; }
    cm.autoBoost = fast ? FAST.boost : 1;
    const left = (path.length - 1 - at) * STEP, w = wp(), toGo = Math.hypot(w.x - c.position.x, w.z - c.position.z);
    if ((left < 5 || (finalLeg && toGo < 4)) && Math.abs(c.speed) < 3.4) {
      // the marker is off the street (a yard, a wharf): on to it if it's a place for the car
      if (!finalLeg && toGo > 5 && toGo < 90 && !step()?.foot && step()?.at) {
        finalLeg = true;
        const n = Math.ceil(toGo / STEP), h = Math.atan2(w.x - c.position.x, w.z - c.position.z), x0 = c.position.x, z0 = c.position.z;
        path = Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + (w.x - x0) * i / n, z: z0 + (w.z - z0) * i / n, h, v: 4, cruise: 4 })); at = reached = idle = 0; return;
      }
      arrive(); return;
    }
    if (fast || tries > 0) makeWay(c);
    gather(c, dt);
    const v = Math.max(0, c.speed);
    const here = ahead(offWant, fast ? 130 : 60);
    // held up by something slow: round it if there's room, else wait
    waitT = here.gap < 14 + v * (fast ? 2.4 : 1) && here.v < (fast ? Math.max(6, path[at].v - 3) : 6) ? waitT + dt : Math.max(0, waitT - dt);
    passT -= dt;
    const walkers = crossing(36);
    if (waitT > (fast ? FAST.wait : 1.5) && passT <= 0 && walkers === Infinity) {
      for (const o of [3.2, -2.8, 4.5, -4.5, 6, -6, 0]) {
        if (path[at].y !== undefined && o && (o !== 3.2 || path[at].lanes < 2)) continue; // (on a freeway: the next lane, or none)
        if (Math.abs(o - offWant) < 1 || (Math.abs(o) > 5 && waitT < 4) || beside(c, o - off)) continue;
        const there = ahead(o, fast ? 120 : 50);
        let ok = there.gap > here.gap + (waitT > 4 ? 4 : 14);
        if (fast && there.v < -1) ok = ok && there.gap > (v - there.v) * 3.5; // (out on the oncoming side only with time to get past and back)
        for (let i = 2; ok && i < (fast ? 32 : 16); i += 2) { const s = spot(at + i, o); // (at speed the clear run has to be longer)
          if (solidAt(s.x, s.z) || (path[at].y === undefined && offRoad(s.x, s.z, 1.2))) ok = false; }
        if (ok) { offWant = o; passT = fast ? 1.1 : 5; waitT = 0; break; }
      }
      if (passT <= 0) passT = fast ? 0.2 : 0.5;
    } else if (offWant && passT <= 0 && ahead(0, 40).gap > 34) offWant = 0;
    // (something coming the other way while out passing: back in if there is room beside, or brake for it, below)
    if (fast && offWant > 0 && here.v < -1 && here.gap < (v - here.v) * 2.5 && ahead(0, 30).gap > 8) { offWant = 0; passT = 0.8; }
    const slew = fast ? FAST.slew : 2.6;
    if (cross > 3.5) offWant = 0;
    // (no moving across into somebody alongside; and what is in front on the way over counts too)
    if (beside(c, offWant - off)) offWant = off; else off += clamp(offWant - off, -slew * dt, slew * dt);
    const near = Math.abs(off - offWant) > 0.8 ? ahead(off, 30) : null;
    const front = near && near.gap < here.gap && near.gap < (fast ? 24 : 12) ? near : here;

    const brakes = fast ? FAST.brake - 5 : BRAKE; // (for what is in front: what the car can really do)
    let want = path[Math.min(path.length - 1, at + 1 + Math.round(v * 0.25 / STEP))].v;
    if (front.gap < 1e3) want = Math.min(want, Math.max(0, front.v) + Math.sqrt(2 * brakes * Math.max(0, front.gap - 2.5 - (fast ? v * 0.35 : v * 0.05))));
    const met = meeting(v);
    if (met < Infinity) want = Math.min(want, Math.sqrt(2 * brakes * Math.max(0, met - 6)));
    if (walkers < Infinity) want = Math.min(want, Math.abs(off) > 1.5 ? Math.sqrt(2 * BRAKE * Math.max(0, walkers - 9)) : (fast ? 4 * FAST.walk : 4) + Math.max(0, walkers - 10) * 0.35 * (fast ? FAST.walk : 1)); // (people crossing: slow, and never past the cars waiting for them)
    if (Math.abs(off) > 1.5) want = Math.min(want, fast ? FAST.pass : 9);
    if (cross > 1.2) want = Math.min(want, Math.max(5, 16 - cross * 3)); // (off the line: gently back to it)
    // steering: round the arc to a point ahead on the path (pure pursuit), with the lock the car has at this speed
    const L = clamp(2 + v * 0.35, 3.8, 16), s = roadSpot(at + Math.max(2, Math.round(L / STEP)), off);
    const a = wrap(Math.atan2(s.x - c.position.x, s.z - c.position.z) - c.heading);
    if (Math.abs(a) > 0.7) want = Math.min(want, 6);
    const lock = Math.atan(TURN / Math.max(v ** 1.75 * 1.6, TURN / Math.tan(0.62)));
    const bend = 2 * Math.sin(clamp(a, -1.5, 1.5)) / Math.max(3, Math.hypot(s.x - c.position.x, s.z - c.position.z));
    const steer = clamp(Math.atan(bend * WHEELBASE) / lock - (c.angularVel - v * bend) * 0.08, -1, 1);
    lim = { want: +want.toFixed(1), path: +path[at].v.toFixed(1), v: +v.toFixed(1), gap: here.gap < 999 ? +here.gap.toFixed(1) : -1, hv: +here.v.toFixed(1), met: met < Infinity ? met : -1, walk: walkers < Infinity ? walkers : -1, bd: +cross.toFixed(1), off: +off.toFixed(1), stuck: +stuck.toFixed(1), back: +back.toFixed(1) };
    const err = want - v;
    const gas = want < 0.3 ? 0 : clamp(err * 0.35 + 0.12, 0, fast ? 1 : 0.8), brake = err < -0.6 ? clamp(-err * 0.3, 0.05, 1) : want < 0.3 && v > 0.2 ? 0.6 : 0;
    const K = cm.keys;
    // (stepping on it: more shove than the engine has, down a clear straight)
    const clear = Math.abs(a) < 0.08 && here.gap > 35 && met === Infinity && walkers === Infinity;
    if (fast && !brake && want - v > 4 && clear && v > 2) c.speed += FAST.kick * dt;
    K.left = steer > 0.01 ? steer : false; K.right = steer < -0.01 ? -steer : false;
    K.forward = brake ? false : gas || false; K.backward = brake || false;
    if (brake && v < 0.4) { K.backward = false; } // (standing: never into reverse)
    K.up = K.nitro = K.sprint = false;
    // stepping on it: nitrous down a clear straight
    if (fast && !brake && want - v > 7 && clear && Math.abs(off) < 0.5 && here.gap > 60) K.nitro = true;
    K.auto = true; // (js/highvale-handling.js: the drive keeps the handling it was tuned on)

    // wedged (nose against something, or spun round): back out and have another go, not push along the wall
    gone += v * dt;
    if (gone > 30) gone = tries = threes = 0;
    // (a turn tighter than the car's lock, a hairpin back round a median: a three-point turn, not up over the kerb)
    const nose = (d) => path[at].y !== undefined || roadAt(c.position.x + Math.sin(c.heading) * d, c.position.z + Math.cos(c.heading) * d);
    if (back <= 0 && Math.abs(a) > 0.55 && v < 6 && threes < 4 && nose(0) && !nose(3)) { threes++; gone = 0; back = 1.3; backSteer = -Math.sign(a); }
    if (back > 0) {
      back -= dt;
      const behind = (cm.nearColliders?.(c.position.x, c.position.z, 9) || []).some((b) => buildingContact(b, c.position.x - Math.sin(c.heading) * 0.6, c.position.y, c.position.z - Math.cos(c.heading) * 0.6, collisionBody('car', 1.35, c.heading), {}));
      const kerb = c.speed < 0.5 && nose(0) && !nose(-2.8);
      K.forward = false; K.backward = behind || kerb || c.speed < -2.5 ? false : 0.6; K.nitro = false;
      K.left = backSteer > 0 ? backSteer : false; K.right = backSteer < 0 ? -backSteer : false;
      if (behind || kerb) back = 0;
      stuck = 0;
      return;
    }
    const blocked = front.gap < 6 || met < 8 || walkers < Infinity; // (somebody in the way: wait for them)
    stuck = Math.abs(c.speed) < 1 && t > 2 ? stuck + dt : bd > 14 ? stuck + dt * 2 : 0;
    if (stuck > (blocked ? (walkers < Infinity ? 30 : tries >= 2 ? 14 : fast ? 3 : 5) : 1.2)) { // (backed off twice already: it is a queue, so wait it out)
      // (boxed in behind something that isn't moving: back off a few metres for the room to get round it)
      // and go back in on whichever side has the most road clear, holding to it
      if (blocked && walkers === Infinity) {
        let best = -1;
        for (const o of [0, 3.2, -2.8, 4.5, -4.5, 6, -6]) {
          let ok = path[at].y === undefined || !o || (o === 3.2 && path[at].lanes > 1);
          for (let i = 2; ok && i < 12; i += 2) { const q = spot(at + i, o); if (solidAt(q.x, q.z) || (path[at].y === undefined && offRoad(q.x, q.z, 1.2))) ok = false; }
          const gap = ok ? Math.min(60, ahead(o, 60).gap) - Math.abs(o) * 0.3 : -1;
          if (gap > best) { best = gap; offWant = o; }
        }
        passT = 5; waitT = 0;
      }
      if (bd < 14 && tries < 5) { tries++; gone = 0; stuck = 0; back = 0.8 + tries * 0.3; backSteer = Math.abs(a) < 0.15 ? (tries % 2 ? 0.6 : -0.6) : -Math.sign(a); }
      else hop(bd > 14 ? 0 : 10);
    }
  }
  // the car put down at a point of the way (up on its deck, not on the street under it)
  function place(p, h) {
    teleportTo(p.x, p.z, h);
    if (p.y === undefined) return;
    const c = car(); c.position.set(p.x, p.y + 0.05, p.z); c.prevX = p.x; c.prevZ = p.z; c.mesh?.position.copy(c.position);
  }
  function hop(m) {
    stuck = waitT = 0;
    if (honest) { stop(); return; } // (the bot sees it has stopped and goes another way)
    for (let i = at + Math.round(m / STEP); i < path.length; i += 3) {
      const p = path[i];
      if (things.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.half + 5)) continue;
      place(p, p.h); at = i; off = offWant = 0; shot = null; return;
    }
    arrive();
  }
  function arrive() {
    const w = wp(), c = car(), d = w ? Math.hypot(w.x - c.position.x, w.z - c.position.z) : 0, s = step();
    stop();
    held = 1.5;
    if (honest) return;
    say(d > 8 ? 'Here we are. The marker is just ahead on foot.' : 'Here we are.', 3);
    if (s?.at && !s.foot && w && d > (s.r || 6) * 0.9) teleportTo(w.x, w.z, c.heading); // (a marker for the car that no street reaches)
  }
  function postUpdate(dt) {
    if (held > 0) { // rolls to a stop on arrival, unless the player drives on
      held -= dt; const c = car();
      if (cm.activeMode !== 'car' || playersHands()) held = 0; else c.speed *= Math.exp(-3 * dt);
    }
    if (on) release(); // (the keys are the player's again between frames, so their hands can be seen)
  }

  // ---------------------------------------------------------------- the film
  let shot = null, lastShot = '', fov0 = 0, head = 0;
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), goalE = new THREE.Vector3(), goalL = new THREE.Vector3();
  // f: metres forward, l: left, y: up; everything about the car, `drift` metres a second added as the shot runs
  const RIGS = {
    low: { secs: 6, fov: 42, e: [-6.2, 2.2, 0.75], d: [0.35, -0.55, 0.1], a: [2.5, 0, 0.8] }, // low behind, sliding across
    nose: { secs: 5, fov: 38, e: [7.5, 1.8, 0.7], d: [-0.2, -0.45, 0.05], a: [0, 0, 0.75] }, // ahead of it, looking back
    side: { secs: 5, fov: 40, e: [1.8, -5.2, 0.85], d: [-0.7, 0, 0], a: [0.2, 0, 0.7] }, // alongside
    wheel: { secs: 3.6, fov: 50, e: [-2.9, 1.75, 0.55], d: [0, 0, 0.03], a: [6, 1.0, 0.7] }, // down by the back wheel
    drone: { secs: 7, fov: 46, e: [-15, 0, 9], d: [1.1, 0.8, 0.8], a: [7, 0, 0.5] }, // from the air, climbing
    orbit: { secs: 7, fov: 44, orbit: 9, y: 3.2, a: [0, 0, 0.8] },
    kerb: { secs: 7, fov: 34 } // a camera left standing on the footpath: the car comes up, passes and goes
  };
  const ORDER = ['low', 'kerb', 'side', 'drone', 'nose', 'wheel', 'kerb', 'orbit'];
  let next = 0;
  const under = () => { const p = car().position; return p.y < terrainHeight(p.x, p.z) - 2; };
  function frame(R, k, E, A) {
    const p = car().position, s = Math.sin(head), c = Math.cos(head);
    const put = (o, f, l, y) => o.set(p.x + s * f + c * l, p.y + y, p.z + c * f - s * l);
    if (R === RIGS.kerb) { E.copy(shot.fixed); A.set(p.x, p.y + 0.8, p.z); return; }
    if (R.orbit) { const a = shot.a0 + k * 0.32; put(E, Math.cos(a) * R.orbit, Math.sin(a) * R.orbit, R.y); } else put(E, R.e[0] + R.d[0] * k, (R.e[1] + R.d[1] * k) * shot.flip, R.e[2] + R.d[2] * k);
    put(A, R.a[0], R.a[1] * shot.flip, R.a[2]);
    E.y = Math.max(E.y, floorAt(E.x, E.z, p.y + 1.5) + 0.45);
  }
  // no camera up in a tree's leaves, or against its trunk
  let leaves = null;
  function inTree(x, y, z) {
    if (!trees) return false;
    if (!leaves) { leaves = new Map(); for (const q of trees) { const k = Math.floor(q.x / 8) * 100003 + Math.floor(q.z / 8); (leaves.get(k) || leaves.set(k, []).get(k)).push(q); } }
    const g = y - terrainHeight(x, z), R = g > 1.8 ? 4.2 : 0.9, cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of leaves.get((cx + i) * 100003 + cz + j) || []) if (Math.hypot(q.x - x, q.z - z) < R && g < 16) return true;
    return false;
  }
  // nothing solid at the camera or between it and the car
  function clear(E) {
    const p = car().position;
    for (let i = 2; i <= 8; i++) {
      const f = i / 8, x = p.x + (E.x - p.x) * f, y = p.y + 0.9 + (E.y - p.y - 0.9) * f, z = p.z + (E.z - p.z) * f, r = i === 8 ? 0.5 : 0.1;
      for (const b of cm.nearColliders?.(x, z, 1) || []) if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r && y < (b.maxY ?? 99) && y > (b.minY ?? -99) && (!b.polygon || polygonContains(b.polygon, x, z))) return false;
      if (i > 4 && inTree(x, y, z)) return false;
      if (i === 8) for (const q of things) if (q.half > 1 && Math.hypot(q.x - x, q.z - z) < q.half + 0.4 && y < p.y + 2.2) return false;
    }
    return true;
  }
  function pick() {
    const names = under() ? ['low', 'nose'] : ORDER, v = car().speed;
    for (let n = 0; n < names.length * 2; n++) {
      const name = names[next++ % names.length];
      if (name === lastShot && n < names.length) continue;
      const flip = n % 2 ? -1 : 1;
      shot = { name, k: 0, flip, a0: Math.random() * 6.28, fixed: null, bad: 0 };
      if (name === 'kerb') {
        if (v < 7) continue;
        const i = at + Math.round((v * 2.6 + 6) / STEP); if (i >= path.length - 8) continue;
        const q = path[i], o = 5.6; // (the footpath on the car's left)
        const x = q.x + Math.cos(q.h) * o, z = q.z - Math.sin(q.h) * o;
        shot.fixed = new THREE.Vector3(x, floorAt(x, z, car().position.y + 1.5) + 0.95, z);
        if (solidAt(x, z, 0.6)) continue;
      }
      frame(RIGS[name], 0, goalE, goalL);
      if (clear(goalE)) { lastShot = name; return; }
    }
    shot = { name: 'low', k: 0, flip: 1, a0: 0, fixed: null, bad: 0 }; lastShot = 'low';
  }
  function applyCamera(dt) {
    paint();
    if (!on || !film || busy()) return;
    if (!cls.contains('auto-film')) { cls.add('auto-film'); if (!fov0) preset = cameraSystem.activePresetId; }
    const c = car(), cam = cameraSystem.camera;
    if (!fov0) fov0 = cam.fov;
    const cut = !shot;
    if (cut) { head = c.heading; pick(); }
    let R = RIGS[shot.name];
    shot.k += dt;
    head += wrap(c.heading - head) * (1 - Math.exp(-3.2 * dt)); // (the rig swings round behind the turns, softly)
    frame(R, shot.k, goalE, goalL);
    shot.bad = clear(goalE) ? 0 : shot.bad + dt;
    const past = shot.fixed && (shot.fixed.distanceTo(c.position) > 42 && shot.k > 2.5);
    if (shot.k > R.secs * (fast ? FAST.shot : 1) || shot.bad > (shot.fixed ? 0.8 : 0.25) || past) { shot = null; head = c.heading; pick(); R = RIGS[shot.name]; frame(R, 0, goalE, goalL); eye.copy(goalE); look.copy(goalL); } else if (cut) { eye.copy(goalE); look.copy(goalL); } else {
      // relative to the car the shot is held; only the swing and the bumps are eased
      look.lerp(goalL, 1 - Math.exp(-14 * dt)); eye.lerp(goalE, 1); eye.y = goalE.y;
    }
    cam.position.copy(eye); cam.up.set(0, 1, 0); cam.lookAt(look);
    // the standing camera zooms in on the car while it is far off
    const f = shot.fixed ? clamp(2 * Math.atan(3.4 / Math.max(5, shot.fixed.distanceTo(c.position))) * 180 / Math.PI, 14, 48) : R.fov;
    if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
    cameraSystem.currentPos.copy(eye); cameraSystem.currentLookAt.copy(look);
  }

  // ---------------------------------------------------------------- the buttons
  let painted = '';
  function paint() {
    { const q = wp(), e0 = cm.getActiveEntity(); if (q?.custom && !on && Math.hypot(q.x - e0.position.x, q.z - e0.position.z) < 14) mapSystem.waypoint = q.back || null; }
    const w = wp(), e = cm.getActiveEntity(), d = w ? Math.hypot(w.x - e.position.x, w.z - e.position.z) : 0;
    const show = on || (!!w && d > 45 && !busy() && !step()?.noDrive && !step()?.lead && !step()?.roo?.chase && cm.activeMode !== 'helicopter');
    const s = `${show}|${on}|${film}|${canSkip()}|${fast}|${plainDrive()}`;
    if (s === painted) return;
    painted = s;
    bar.hidden = !show; bDrive.textContent = on ? 'Stop' : 'Auto drive'; bDrive.classList.toggle('main', !on);
    bFast.hidden = !plainDrive(); bFast.textContent = on && fast ? 'Ease off' : 'Step on it';
    bCam.hidden = !on || plainDrive(); // (mission drives: three buttons at most; the film stays on)
    if (bCam.hidden && !film) film = true; bCam.textContent = film ? 'Normal camera' : 'Film cameras'; bSkip.hidden = !canSkip();
  }
  // on the full map: what to do about the waypoint just set
  const wrapEl = document.getElementById('fullmap-modal'), card = wrapEl ? mk('div', 'ad-map', wrapEl) : null;
  if (card) {
    card.hidden = true;
    const label = mk('span', '', card);
    button(card, 'Auto drive', () => { mapSystem.toggleFullMap(false); start(); }, true);
    button(card, 'Skip there', () => { mapSystem.toggleFullMap(false); const w = wp(); if (w && !step()?.lead) fade(() => { stop(); teleportTo(w.x, w.z); }); });
    button(card, 'Just mark it', () => mapSystem.toggleFullMap(false));
    // a click on the map: near the waypoint, drive there at once; anywhere else, the waypoint moves and the card asks
    mapSystem.onPick = (pos, nearWaypoint) => {
      if (nearWaypoint) { mapSystem.toggleFullMap(false); start(); return; }
      label.textContent = pos.name; card.hidden = false;
    };
    mapSystem.onOpenChange = (open) => { card.hidden = !(open && wp()); if (open && wp()) label.textContent = wp().name || 'Waypoint'; };
  }
  document.addEventListener('click', (e) => { if (e.target.closest?.('.gm-pointer')) { e.stopPropagation(); if (!on) start(); } }, true);
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && on) stop('You have the wheel.'); });

  return { start, stop, skip, preUpdate, postUpdate, applyCamera, get on() { return on; }, get fast() { return on && fast; }, get shot() { return shot?.name || null; }, get path() { return on ? path : null; }, get at() { return at; }, get left() { return path ? (path.length - at) * STEP : 0; },
    debug: () => ({ at, off, offWant, stuck, waitT, want: path?.[at]?.v, n: path?.length, why: lim, path, get bad() { return path?.filter((p) => offRoad(p.x, p.z, 1.1)).length; } }), setShot(n) { const i = ORDER.indexOf(n); if (i >= 0) { next = i; shot = null; } } };
}

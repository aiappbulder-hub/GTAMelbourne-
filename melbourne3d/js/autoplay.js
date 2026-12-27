// js/autoplay.js: a bot that plays the story (?rat, parts 1 to 9) through the game's own controls, like a person would.
//   const ap = createAutoplay({ cm, missions, gameplay, autoDrive, phone, mapSystem, trafficSystem, cast, cameraSystem })
//   ap.start() / ap.stop(why)        ap.update(dt) before controllerManager.update, ap.postUpdate() after it
//   ap.on, ap.state (what it is doing now), ap.log ([{ t, part, step, ev, text }])
// It never teleports and never calls the checks' skip or step-jump functions: it drives (js/auto-drive.js, or the car's own
// keys), walks, aims with a finger's drag, pulls the trigger, answers the phone and picks choices. Films play out. Any key,
// click or touch of the player's (outside the menus) stops it where it is. Off, it costs one early return a frame.
import { createGps } from './gps.js';
import { blockAt } from './city-config.js';
import { PENTRIDGE_SPOTS, PENTRIDGE_CENTRE, onPentridge } from './pentridge.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const CSS = `
.ap-pill { position: fixed; left: 50%; bottom: 8px; transform: translateX(-50%); z-index: 44; padding: 7px 14px; border: 1px solid rgba(255,255,255,.4); border-radius: 999px;
  background: rgba(10,12,16,.7); color: #fff; font: 700 12px/1 Inter, system-ui, sans-serif; letter-spacing: .08em; white-space: nowrap; cursor: pointer; touch-action: manipulation; }
body.cinematic .ap-pill, body.cutscene .ap-pill, body.bridging .ap-pill, .ap-pill[hidden] { display: none; }
/* while it plays: not "click the game to play", and no auto drive buttons under the pill */
body.ap-on :is(.gp-mouse, .ad-bar) { display: none !important; }`;

export function createAutoplay({ cm, missions, gameplay, autoDrive, phone, mapSystem, trafficSystem, cast = null, cameraSystem }) {
  let on = false, pill = null, t = 0, wall0 = 0, state = 'off';
  const log = [];
  const M = () => missions(), G = () => gameplay();
  const person = () => cm.entities.person, car = () => cm.entities.car;
  const me = () => cm.getActiveEntity().position;
  const inCar = () => cm.activeMode === 'car';
  const body = document.body.classList;
  const stepName = () => { const s = M()?.step; return s ? `${M().debug().step}: ${s.text}` : ''; };
  function note(ev, text = '') {
    const e = { t: +t.toFixed(1), wall: +((performance.now() - wall0) / 1000).toFixed(0), part: M()?.jobName || '', step: stepName(), ev, text };
    log.push(e); if (log.length > 2000) log.shift();
    console.log('[autoplay]', JSON.stringify(e));
  }
  const at = () => { const p = me(), e = cm.getActiveEntity(); return `${cm.activeMode} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} heading ${(e.heading ?? 0).toFixed(2)}`; };

  // ---------------------------------------------------------------- hands on the controls
  const KEYS = ['forward', 'backward', 'left', 'right', 'up', 'sprint', 'nitro'];
  let held = false; // the bot has written cm.keys this frame
  function keys(o) { held = true; for (const k of KEYS) if (Object.hasOwn(cm.keys, k)) cm.keys[k] = o[k] || false; }
  function release() { if (!held) return; held = false; for (const k of KEYS) if (Object.hasOwn(cm.keys, k)) cm._blendInput(k); }
  // one press of a key, as a player's (not `isTrusted`, so it is never taken for theirs)
  function press(code) {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  }
  let trigger = false;
  function shoot(v) { if (v) { G().trigger(true); trigger = true; } else if (trigger) { G().trigger(false); trigger = false; } }
  const cool = {}; // name -> seconds before it may be done again
  const ready = (name, secs) => { if (cool[name] > 0) return false; cool[name] = secs; return true; };

  // ---------------------------------------------------------------- walking
  let route = null, routeKey = '', routeAge = 0;
  // what is solid round (x, z): the story's own clearance test (js/staging.js); indoors, the room's walls and furniture too
  // (the rooms stand high above the city, and that test only looks near the ground)
  function ground(x, z, r) {
    const A = M().staging.around(x, z, r), y = me().y;
    if (y < 1000) return A;
    const W = (cm.nearColliders?.(x, z, r) || []).filter((c) => (c.minY ?? -1e9) < y + 1.5 && (c.maxY ?? 1e9) > y + 0.5);
    const clear = (px, pz, m = 0.45) => !W.some((c) => px > c.minX - m && px < c.maxX + m && pz > c.minZ - m && pz < c.maxZ + m);
    const line = (ax, az, bx, bz) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3); for (let i = 0; i <= n; i++) if (!clear(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, 0.2)) return false; return true; };
    return { clear, line, wall: (px, pz, m = 0) => !clear(px, pz, m) };
  }
  // A* over a grid of the ground round the walker: walls, cars and water are solid (js/staging.js's clearance test)
  // (`wide`: for a car: a coarser grid over a much bigger patch, for the long way round a building)
  function findPath(from, to, margin, wide = false) {
    const d = dist(from, to), reach = wide ? 260 : 55, CELL = wide ? 2 : 0.6, pad = wide ? 150 : 16, most = wide ? 40000 : 9000;
    const goal = d > reach ? { x: from.x + (to.x - from.x) * reach / d, z: from.z + (to.z - from.z) * reach / d } : to;
    const x0 = Math.min(from.x, goal.x) - pad, z0 = Math.min(from.z, goal.z) - pad;
    const W = Math.ceil((Math.abs(goal.x - from.x) + pad * 2) / CELL), H = Math.ceil((Math.abs(goal.z - from.z) + pad * 2) / CELL);
    const A = ground((from.x + goal.x) / 2, (from.z + goal.z) / 2, Math.hypot(W, H) * CELL / 2 + 1);
    const free = new Int8Array(W * H);
    const cx = (i) => x0 + (i + 0.5) * CELL, cz = (j) => z0 + (j + 0.5) * CELL;
    const open = (i, j) => { const k = j * W + i; if (!free[k]) { const x = cx(i), z = cz(j); free[k] = A.clear(x, z, margin) && !cm.water?.wet(x, z, cm.getGroundHeight(x, z, 'person')) ? 1 : -1; } return free[k] > 0; };
    const si = clamp(Math.floor((from.x - x0) / CELL), 0, W - 1), sj = clamp(Math.floor((from.z - z0) / CELL), 0, H - 1);
    const gScore = new Float32Array(W * H).fill(Infinity), came = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
    const heap = [];
    const push = (f, k) => { heap.push([f, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
      return top;
    };
    const h = (i, j) => Math.hypot(cx(i) - goal.x, cz(j) - goal.z) / CELL;
    gScore[sj * W + si] = 0; push(h(si, sj), sj * W + si);
    let best = sj * W + si, bh = h(si, sj), n = 0;
    while (heap.length && n++ < most) {
      const k = pop()[1];
      if (done[k]) continue;
      done[k] = 1;
      const i = k % W, j = (k / W) | 0, hh = h(i, j);
      if (hh < bh) { bh = hh; best = k; }
      if (hh < 1.5) break;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const u = i + a, v = j + b;
        if ((!a && !b) || u < 0 || v < 0 || u >= W || v >= H || !open(u, v)) continue;
        if (a && b && (!open(u, j) || !open(i, v))) continue;
        const q = v * W + u, g = gScore[k] + (a && b ? 1.414 : 1);
        if (g < gScore[q]) { gScore[q] = g; came[q] = k; push(g + h(u, v), q); }
      }
    }
    const cells = [];
    for (let k = best; k >= 0; k = came[k]) cells.push({ x: cx(k % W), z: cz((k / W) | 0) });
    cells.reverse();
    // straightened: from each point, on to the furthest one in clear sight
    const out = [];
    for (let i = 0; i < cells.length - 1;) {
      let j = Math.min(cells.length - 1, i + (wide ? 6 : 14));
      while (j > i + 1 && !A.line(cells[i].x, cells[i].z, cells[j].x, cells[j].z)) j--;
      out.push(cells[j]); i = j;
    }
    if (bh < 2.5) out.push(goal);
    return out;
  }
  // one frame of walking to `to`; true once within `r`
  function walk(to, r, dt, gait = 'jog') {
    const p = person().position, d = dist(p, to);
    if (d <= r) { route = null; return true; }
    routeAge += dt;
    const key = `${Math.round(to.x / 2)}|${Math.round(to.z / 2)}`;
    if (!route || key !== routeKey || routeAge > 1.5 || !route.length) {
      routeKey = key; routeAge = 0;
      route = findPath(p, to, 0.45);
      if (route.length < 1) route = findPath(p, to, 0.2);
    }
    while (route.length > 1 && dist(p, route[0]) < 0.7) route.shift();
    const q = route[0] || to;
    steerFoot(Math.atan2(q.x - p.x, q.z - p.z), gait === 'walk' || d < 1.5 ? 0.5 : 1, gait === 'sprint' && d > 4);
    return false;
  }
  function steerFoot(dir, mag, sprint = false) {
    const c = cm.cameraYaw ?? person().heading, f = Math.cos(dir - c) * mag, s = Math.sin(c - dir) * mag;
    keys({ forward: f > 0.05 ? f : 0, backward: f < -0.05 ? -f : 0, right: s > 0.05 ? s : 0, left: s < -0.05 ? -s : 0, sprint });
  }

  // ---------------------------------------------------------------- driving
  // the car's own keys, towards a point, at up to `want` m/s; `reverse` when it is just behind
  function steerCar(to, want) {
    const c = car(), v = c.speed, d = dist(c.position, to);
    let a = wrap(Math.atan2(to.x - c.position.x, to.z - c.position.z) - c.heading);
    if (Math.abs(a) > 2.1 && d < 18) { // (behind and near: back up to it)
      const b = wrap(a + Math.PI);
      keys({ backward: v > -4 ? 0.6 : 0, left: b < -0.08 ? 1 : 0, right: b > 0.08 ? 1 : 0 });
      return;
    }
    if (Math.abs(a) > 0.6) want = Math.min(want, 6);
    const err = want - v, steer = clamp(a * 2.2, -1, 1);
    keys({
      forward: err > 0 && want > 0.3 ? clamp(err * 0.3 + 0.15, 0, 0.9) : 0, backward: v > 0.5 && (err < -0.8 || want <= 0.3) ? clamp(-err * 0.25, 0.2, 1) : 0,
      left: steer > 0.03 ? steer : 0, right: steer < -0.03 ? -steer : 0
    });
  }
  function driveOff() { autoDrive.stop(); }
  // to a place by road: the auto drive as far as it goes, and the last bit by hand
  function drive(to, r, fast) {
    const p = car().position, d = dist(p, to);
    // out of the prison by its gravel drive (south from the east gate, then west): the GPS doesn't have it
    if (onPentridge(p.x, p.z) && !onPentridge(to.x, to.z)) {
      const x = p.x - PENTRIDGE_CENTRE.x, z = p.z - PENTRIDGE_CENTRE.z;
      const n = z < 34 ? { x: 44.5, z: 40.5 } : { x: x - 14, z: 40.5 };
      driveOff();
      steerCar({ x: PENTRIDGE_CENTRE.x + n.x, z: PENTRIDGE_CENTRE.z + n.z }, 9);
      return;
    }
    // the roads didn't get it there (a marker off every street: the auto drive only goes round): the rest of the way by
    // the clear ground, as it walks
    directT -= 0.05;
    if (direct && (d < 220 || directT > 0)) {
      driveOff();
      routeAge += 1;
      if (!route?.length || routeAge > 200) { route = findPath(p, to, 1.1, true); routeAge = 0; }
      while (route.length > 1 && dist(p, route[0]) < 6) route.shift();
      steerCar(route[0] || to, d < r * 0.6 ? 0 : clamp(d * 0.45, 3, 8));
      return;
    }
    if (d < Math.max(30, r + 14)) {
      driveOff();
      steerCar(to, d < r * 0.6 ? 0 : clamp(d * 0.45, 3, 11));
      return;
    }
    if (!autoDrive.on) {
      if (!mapSystem.waypoint) mapSystem.waypoint = { x: to.x, z: to.z, name: 'Autoplay', custom: true, ap: true };
      if (ready('autodrive', 2) && !autoDrive.start(fast, { honest: true })) steerCar(to, 9);
    }
  }
  // a point of a street about `d` metres off, away from `from` if given
  function roadPoint(d, from = null) {
    const gps = mapSystem.gps || (mapSystem.gps = createGps()), p = me();
    const ax = from ? p.x - from.x : Math.sin(cm.getActiveEntity().heading), az = from ? p.z - from.z : Math.cos(cm.getActiveEntity().heading), al = Math.hypot(ax, az) || 1;
    let best = null, bs = -Infinity;
    for (const l of gps.links) {
      if (l.fwy || l.bad) continue;
      const x = l.xs[0], z = l.zs[0], r = Math.hypot(x - p.x, z - p.z);
      if (r < d * 0.7 || r > d * 1.3) continue;
      const s = ((x - p.x) * ax + (z - p.z) * az) / (r * al) + Math.random() * 0.3;
      if (s > bs) { bs = s; best = { x, z }; }
    }
    return best || { x: p.x + (ax / al) * d, z: p.z + (az / al) * d };
  }

  // ---------------------------------------------------------------- in and out of cars
  const boarding = () => { const s = G().state; return !!(s.approaching || s.boarding || s.steppingOut); };
  function getIn(dt) {
    state = 'getting in a car';
    if (boarding()) return;
    const p = person().position;
    const own = G().sportsBoxes().map((b) => ({ x: b.x, z: b.z })).filter((b) => dist(p, b) < 90).sort((a, b) => dist(p, a) - dist(p, b))[0];
    let c = own || (car().mesh?.visible && dist(p, car().position) < 90 ? car().position : null);
    if (!c) c = trafficSystem.nearestCar(p.x, p.z, 80);
    if (!c) return;
    if (walk(c, 3.4, dt) || (dist(p, c) < 4.5 && person().speed < 0.5)) { if (ready('F', 2.5)) press('KeyF'); }
  }
  // true once on foot
  function getOut() {
    if (!inCar()) return true;
    driveOff();
    state = 'getting out';
    if (Math.abs(car().speed) > 1.5) keys({ backward: car().speed > 0 ? 0.8 : 0, forward: car().speed < 0 ? 0.8 : 0 });
    else if (!boarding() && ready('F', 2)) press('KeyF');
    return false;
  }

  // ---------------------------------------------------------------- the fight
  let foe = null, aimT = 0, react = 0, miss = { y: 0, p: 0 }, hideAt = null, hideT = 0;
  const sees = (a, g) => { const A = M().staging.around((a.x + g.x) / 2, (a.z + g.z) / 2, dist(a, g) / 2 + 2); const n = Math.ceil(dist(a, g) / 0.5); for (let i = 1; i < n; i++) if (A.wall(a.x + (g.x - a.x) * i / n, a.z + (g.z - a.z) * i / n)) return false; return true; };
  function fight(dt) {
    const p = me(), foes = G().combat.list.filter((g) => !g.dead).sort((a, b) => dist(p, a) - dist(p, b));
    let g = foes[0];
    if (!g) { // (the step's people are not gunmen, or none have come yet: the marker on the map says where)
      shoot(false);
      const w = mapSystem.waypoint;
      if (w && dist(p, w) > 14) { state = 'going to the trouble'; inCar() ? drive(w, 14, false) : walk(w, 12, dt); }
      else state = 'waiting for them';
      return;
    }
    if (inCar()) {
      if (dist(p, g) > 70 && !M().step?.noDrive) { state = 'driving to the fight'; drive(g, 25, false); return; }
      getOut(); return;
    }
    const d = dist(p, g), see = sees(p, g), st = G().state;
    // hurt: out of their sight until it comes back
    if (G().health < 35 && !hideAt) {
      for (const r of [6, 10, 15]) {
        for (let i = 0; i < 12 && !hideAt; i++) { const q = { x: p.x + Math.sin(i * 0.52) * r, z: p.z + Math.cos(i * 0.52) * r }; if (M().staging.around(q.x, q.z, 3).clear(q.x, q.z) && !sees(q, g)) hideAt = q; }
      }
      if (!hideAt) { const k = 14 / (d || 1); hideAt = { x: p.x + (p.x - g.x) * k, z: p.z + (p.z - g.z) * k }; }
      hideT = 9; note('low health', `health ${Math.round(G().health)}: taking cover`);
    }
    if (hideAt) {
      hideT -= dt; shoot(false);
      if (hideT <= 0 || G().health > 70) hideAt = null;
      else { state = 'in cover'; walk(hideAt, 1, dt, 'sprint'); return; }
    }
    if (!st.armed) { if (ready('G', 1)) press('KeyG'); return; }
    if (st.weapon === 'fists' || st.weapon === 'bat') { if (ready('slot', 1.5)) press('Digit1'); }
    if (st.ammo <= 0 && !st.reloading && ready('R', 2)) press('KeyR');
    if (!see || d > 32) { state = 'closing in'; shoot(false); walk(g, see ? 25 : 4, dt); return; }
    state = 'shooting';
    if (g !== foe) { foe = g; react = 0.35 + Math.random() * 0.4; miss = { y: (Math.random() - 0.5) * 0.05, p: (Math.random() - 0.5) * 0.03 }; aimT = 0; }
    // the view dragged on to their chest, as a finger would
    const cam = cameraSystem.camera.position;
    const wantY = Math.atan2(g.x - cam.x, g.z - cam.z) + miss.y, wantP = Math.atan2(g.y + 1.2 - cam.y, Math.hypot(g.x - cam.x, g.z - cam.z)) + miss.p;
    const ey = st.aimYaw === null ? wrap(wantY - person().heading) : wrap(wantY - st.aimYaw), ep = wantP - (st.aimYaw === null ? 0 : st.aimPitch);
    const rate = Math.min(1, dt * 7);
    G().look(-ey * rate / 0.0055, -ep * rate / 0.0055);
    react -= dt; aimT -= dt;
    if (d < 6) keys({ backward: 0.5 });
    shoot(false);
    if (react <= 0 && aimT <= 0 && Math.abs(ey) < 0.05 && Math.abs(ep) < 0.08 && st.aimYaw !== null) {
      shoot(true); aimT = 0.4 + Math.random() * 0.35;
      miss = { y: (Math.random() - 0.5) * (0.5 / Math.max(8, d)), p: (Math.random() - 0.5) * (0.3 / Math.max(8, d)) };
    }
  }

  // ---------------------------------------------------------------- the chase: along where they went
  let crumbs = [], crumbAt = 0;
  function chase(dt, s) {
    const q = M().debug().lead;
    if (!q) return;
    if (!crumbs.length || dist(crumbs[crumbs.length - 1], q) > 2) crumbs.push({ x: q.x, z: q.z });
    const p = me();
    // on foot after someone on foot, else in a car
    if (!s.lead.person && !inCar()) return getIn(dt);
    let bd = Infinity;
    for (let i = crumbAt; i < Math.min(crumbs.length, crumbAt + 30); i++) { const d = dist(p, crumbs[i]); if (d < bd) { bd = d; crumbAt = i; } }
    const near = q.dist < 18;
    if (inCar()) {
      driveOff();
      const look = Math.round((5 + Math.abs(car().speed) * 0.5) / 2);
      const to = near ? q : crumbs[Math.min(crumbs.length - 1, crumbAt + look)];
      const bend = (() => { const a = crumbs[Math.min(crumbs.length - 1, crumbAt + 2)], b = crumbs[Math.min(crumbs.length - 1, crumbAt + 12)]; return a && b ? Math.abs(wrap(Math.atan2(b.x - to.x, b.z - to.z) - Math.atan2(to.x - a.x, to.z - a.z))) : 0; })();
      const speed = s.lead.speed || 14;
      let want = clamp(speed + (q.dist - (s.lead.near ? (s.lead.near + s.lead.far) / 2.5 : 4)) * 0.3, 0, 32);
      if (bend > 0.5 && !near) want = Math.min(want, 10);
      state = 'chasing by car';
      steerCar(to, want);
    } else {
      state = 'chasing on foot';
      walk(near ? q : crumbs[Math.min(crumbs.length - 1, crumbAt + 3)], 1.5, dt, 'sprint');
    }
  }

  // ---------------------------------------------------------------- the sneak (part 6): cover to cover
  const SPOTS = [...PENTRIDGE_SPOTS.cover, PENTRIDGE_SPOTS.laundryDoor];
  let sneakAt = 0, sneakGo = false, sneakWait = 0;
  // will a torch or the tower light be on (x, z) in the next couple of seconds?
  function watched(x, z, secs) {
    for (let i = 0; i < 3; i++) {
      const a = cast?.actor?.(`r6_guard${i}`)?.group;
      if (!a?.visible) continue;
      const h = a.rotation.y;
      for (let u = 0; u <= secs; u += 0.5) {
        const gx = a.position.x + Math.sin(h) * 1.1 * u, gz = a.position.z + Math.cos(h) * 1.1 * u, dx = x - gx, dz = z - gz, d = Math.hypot(dx, dz);
        if (d < 2 || (d < 10 && Math.abs(wrap(Math.atan2(dx, dz) - h)) < 0.75)) return true;
      }
    }
    return x < PENTRIDGE_CENTRE.x + 12 && !!window.__city?.pentridge?.lit(x, z);
  }
  function sneak(dt) {
    const p = person().position, meter = document.querySelector('.sn-meter'), level = meter && meter.style.opacity !== '0' ? parseFloat(meter.querySelector('b').style.width) / 100 : 0;
    if (inCar()) return getOut();
    // the furthest cover it is standing at
    for (let i = SPOTS.length - 1; i >= 0; i--) if (dist(p, SPOTS[i]) < 1.3) { if (i >= sneakAt) { sneakAt = i + 1; sneakGo = false; sneakWait = 0; } break; }
    if (sneakAt > 0 && dist(p, SPOTS[sneakAt - 1]) > 30) { sneakAt = 0; sneakGo = false; }
    const to = SPOTS[Math.min(sneakAt, SPOTS.length - 1)];
    const from = sneakAt ? SPOTS[sneakAt - 1] : PENTRIDGE_SPOTS.start;
    if (dist(p, from) > 6 && !sneakGo && level === 0) sneakGo = true; // (put back somewhere else: carry on from there)
    if (!sneakGo) {
      state = 'hiding, waiting for the light to pass';
      sneakWait += dt;
      let safe = true;
      const d = dist(p, to), n = Math.ceil(d / 1.5);
      for (let i = 1; i <= n && safe; i++) { const f = i / n; if (watched(p.x + (to.x - p.x) * f, p.z + (to.z - p.z) * f, Math.min(2.5, f * d / 8))) safe = false; }
      if (safe || sneakWait > 25) { sneakGo = true; sneakWait = 0; }
      else if (dist(p, from) > 0.8 && dist(p, from) < 6) walk(from, 0.7, dt, 'walk');
      return;
    }
    state = `sneaking to cover ${sneakAt + 1}`;
    if (level > 0.6 && dist(p, from) < dist(p, to)) { sneakGo = false; walk(from, 0.7, dt, 'sprint'); return; }
    walk(to, 0.9, dt, 'sprint');
  }

  // ---------------------------------------------------------------- what to do now
  let direct = false, directT = 0, goal = null, awayGoal = null, stepKey = '', partKey = '', progressAt = 0, bestD = Infinity, idle = 0, tries = 0, unstick = 0, unstickDir = 1, stuckFails = {};
  function newStep() {
    goal = awayGoal = null; direct = false; crumbs = []; crumbAt = 0; route = null; hideAt = null; foe = null;
    sneakAt = 0; sneakGo = false; idle = 0; tries = 0; bestD = Infinity; unstick = 0;
    driveOff();
  }
  function goTo(to, r, onFoot, dt, fast) {
    goal = to;
    if (onFoot) { if (getOut()) { state = 'walking to the goal'; walk(to, r * 0.6, dt); } return; }
    if (!inCar()) { getIn(dt); return; }
    state = 'driving to the goal';
    drive(to, r, fast);
  }
  function act(dt) {
    const m = M(), d = m.debug(), s = m.step;
    if (d.choice) {
      state = 'choosing';
      if (ready('choice', 4)) { cool.choice = 4; const b = document.querySelector('.gm-choice:not([hidden]) button:not([disabled])'); if (b) b.click(); }
      return;
    }
    if (!m.jobName) {
      const w = mapSystem.waypoint;
      if (m.waiting) { // (the story: "Take a drive" till they ring)
        state = 'taking a drive till the phone rings';
        if (m.waiting !== 'drive') { driveOff(); if (inCar()) steerCar(car().position, 0); return; }
        if (!inCar()) return getIn(dt);
        if (!awayGoal || dist(me(), awayGoal) < 40) { awayGoal = roadPoint(600); driveOff(); mapSystem.waypoint = { x: awayGoal.x, z: awayGoal.z, name: 'A drive', custom: true, ap: true }; }
        goal = awayGoal; drive(awayGoal, 10, false);
        return;
      }
      if (w?.job !== undefined && !m.titling) return goTo(w, 7, false, dt, false);
      state = 'waiting';
      return;
    }
    if (!s) { state = 'waiting'; return; }
    if (s.run?.name === 'sneak') { goal = SPOTS[Math.min(sneakAt, SPOTS.length - 1)]; return sneak(dt); }
    if (s.run?.name === 'gate') { if (d.goal) { goal = d.goal; state = 'running for the gate'; walk({ x: PENTRIDGE_CENTRE.x + 38.5, z: PENTRIDGE_CENTRE.z + 10 }, 0.8, dt, 'sprint'); } return; }
    if (s.run || s.shots || s.talk || s.choice) { state = 'watching the scene'; return; }
    if (s.targets) { goal = null; return fight(dt); }
    if (s.lead && !s.lead.hold) { goal = d.lead; return chase(dt, s); }
    if (s.evade) {
      if (!inCar()) return getIn(dt);
      state = 'losing them';
      if (!awayGoal || dist(me(), awayGoal) < 60) { awayGoal = roadPoint(700, d.tail); driveOff(); mapSystem.waypoint = { x: awayGoal.x, z: awayGoal.z, name: 'Away', custom: true, ap: true }; }
      goal = awayGoal; drive(awayGoal, 10, true);
      return;
    }
    const g = d.goal || (s.at ? mapSystem.waypoint : null);
    if (g) {
      const onFoot = !!(s.foot || s.inside || s.enter || s.leave || (!s.car && !inCar() && dist(me(), g) < 120) || (!s.car && inCar() && dist(me(), g) < 25));
      goTo(g, s.r || 6, onFoot, dt, !!m.plainDrive);
      if ((s.enter || s.leave) && dist(me(), g) < 3 && ready('door', 2.5)) press('KeyF');
      return;
    }
    if (s.away) {
      if (!inCar()) return getIn(dt);
      state = 'driving off';
      if (!awayGoal) { awayGoal = roadPoint(s.away + 150); mapSystem.waypoint = { x: awayGoal.x, z: awayGoal.z, name: 'Away', custom: true, ap: true }; }
      goal = awayGoal; drive(awayGoal, 10, false);
      return;
    }
    if (s.car) { if (!inCar()) return getIn(dt); state = 'sitting in the car'; return; }
    state = 'waiting';
  }

  // no nearer the goal for a while: back out and go another way; three goes, then the step again
  function watchStuck(dt) {
    const moving = goal && !/waiting|watching|hiding|shooting|cover|chasing|choosing/.test(state);
    if (!moving) { idle = 0; bestD = Infinity; return; }
    if (direct && inCar() && Math.abs(car().speed) > 2) { idle = 0; return; }
    const d = dist(me(), goal);
    if (d < bestD - 2.5 || d < 3 || Math.abs(d - bestD) > 120) { bestD = d; idle = 0; return; }
    idle += dt;
    if (idle < (inCar() ? 25 : 14)) return;
    idle = 0; bestD = Infinity; tries++;
    if (tries <= 3) {
      note('unstick', `try ${tries}: ${state}, ${at()}, ${d.toFixed(0)} m to go`);
      unstick = inCar() ? 1.8 + tries * 0.5 : 1 + tries * 0.4; unstickDir = tries % 2 ? 1 : -1;
      driveOff(); route = null; direct = inCar(); directT = 15;
      return;
    }
    tries = 0;
    note('STUCK', `${state}, ${at()}, goal ${goal.x.toFixed(1)}, ${goal.z.toFixed(1)}`);
    const k = stepKey;
    stuckFails[k] = (stuckFails[k] || 0) + 1;
    if (stuckFails[k] > 1 || !M().jobName) { stop(`stuck twice: ${k}`); return; }
    M().failJob('The autopilot got stuck: again.'); // (what being shot does: the part goes again from the step's retry point)
  }

  // ---------------------------------------------------------------- the report
  let hp = 100, armour = 100, caught = false, speed = 0, path = 0, pathNoted = 0, crashes = 0, fails = 0, progress = 0;
  function report(dt) {
    const m = M(), g = G();
    const part = m.jobName || '', d = m.debug(), key = part ? `${part} step ${d.step}` : '';
    const n = Object.values(m.failCounts).reduce((a, b) => a + b, 0);
    if (n > fails) { note('fail', `${stepKey}, ${at()}`); partKey = ''; }
    fails = n;
    if (m.progress > progress) note('part done', `progress ${m.progress}`);
    progress = m.progress;
    if (part && part !== partKey) { note('part start', part); partKey = part; }
    if (key && d.step >= 0 && key !== stepKey) {
      if (stepKey && stepKey.startsWith(part)) note('done', stepKey);
      stepKey = key; newStep(); note('start', at());
    }
    if (g.health < hp - 4) note('damage', `health ${Math.round(g.health)} (${Math.round(hp - g.health)} lost)`);
    if (g.shield < armour - 20) note('armour hit', `shield ${Math.round(g.shield)}`);
    armour = g.shield;
    const seen = !!document.querySelector('.sn-black') && document.querySelector('.sn-black').style.opacity === '1';
    if (seen && !caught) { note('caught', `by a guard going to cover ${sneakAt + 1}, ${at()}`); sneakGo = false; }
    caught = seen;
    if (g.dead && hp > 0) note('died', at());
    hp = g.dead ? 0 : g.health;
    if (inCar()) {
      const c = car(), v = Math.abs(c.speed);
      if (speed - v > 7 && !d.blackout && !m.inCut) { // (not the game setting the car down for a scene)
        crashes++; note('crash', `${crashes}: ${speed.toFixed(0)} to ${v.toFixed(0)} m/s, ${at()}`); }
      speed = v;
      const b = blockAt(c.position.x, c.position.z);
      if (v > 2 && b && !b.median) path += dt;
      if (path - pathNoted >= 2) { pathNoted = path; note('footpath', `${path.toFixed(0)} s on footpaths so far, ${at()}`); }
    } else speed = 0;
  }

  function update(dt) {
    if (!on) return;
    if (!M() || !G()) return;
    t += dt;
    for (const k in cool) cool[k] -= dt;
    report(dt);
    if (cm._gamepadKeys && KEYS.some((k) => cm._gamepadKeys[k] > 0.25)) return stop('You have the wheel.');
    const film = body.contains('cinematic') || body.contains('cutscene') || body.contains('bridging') || M().inCut || M().debug().blackout;
    pill.hidden = false;
    if (phone.state === 'ringing' && !film) { if (ready('phone-wait', 99)) cool.answer = 1.2; else if (cool.answer <= 0) { cool['phone-wait'] = 0; press('Comma'); note('call', `answered ${phone.from}`); } }
    if (film || G().dead) { state = film ? 'watching the scene' : 'down'; shoot(false); driveOff(); idle = 0; return; }
    if (unstick > 0) {
      unstick -= dt;
      if (inCar()) keys({ backward: 0.7, left: unstickDir > 0 ? 1 : 0, right: unstickDir < 0 ? 1 : 0 });
      else steerFoot(person().heading + Math.PI - unstickDir * 0.9, 1);
      return;
    }
    act(dt);
    watchStuck(dt);
  }

  // ---------------------------------------------------------------- on and off
  const theirs = (e) => {
    if (!e.isTrusted || !on) return;
    if (e.type === 'keydown') { if (!e.repeat && !e.ctrlKey && !e.metaKey && !/^(F\d|Control|Meta|Alt)/.test(e.code)) stop('You have the wheel.'); return; }
    // (the menus and the toolbar are left alone: the menu's own row turns it off)
    if (!e.target.closest?.('#hud-toolbar, .popover')) stop('You have the wheel.');
  };
  function start() {
    if (on) return;
    if (!pill) {
      const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
      pill = document.createElement('button'); pill.type = 'button'; pill.className = 'ap-pill'; pill.textContent = 'AUTOPLAY \u00B7 tap to take over';
      document.body.append(pill);
    }
    pill.hidden = false;
    body.add('ap-on');
    on = true; wall0 = performance.now(); state = 'starting';
    stepKey = partKey = ''; stuckFails = {}; progress = M()?.progress || 0; fails = Object.values(M()?.failCounts || {}).reduce((a, b) => a + b, 0);
    window.addEventListener('keydown', theirs, true);
    window.addEventListener('pointerdown', theirs, true);
    note('on', 'autoplay started');
  }
  function stop(why = '') {
    if (!on) return;
    note('off', why);
    on = false; state = 'off';
    window.removeEventListener('keydown', theirs, true);
    window.removeEventListener('pointerdown', theirs, true);
    shoot(false); driveOff(); release();
    body.remove('ap-on');
    if (mapSystem.waypoint?.ap) mapSystem.waypoint = null; // (its own drive's marker)
    if (pill) pill.hidden = true;
    if (why) M()?.note?.(why, 2.5);
  }

  return { start, stop, update, postUpdate: release, log, get on() { return on; }, get state() { return state; } };
}

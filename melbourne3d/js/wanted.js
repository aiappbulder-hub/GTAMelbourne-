// The wanted level: crimes raise "heat", heat is shown as 0 to 5 stars, and police come for you.
//
//  - Crimes (called from js/gameplay.js and the pedestrian hit listener): a shot fired, a person shot or run down, a
//    carjacking, a stolen parked car, a hold-up.
//  - Who knows: a person within 45 m saw it, or a police car within 55 m did (that is at least two stars at once).
//    If nobody is around, someone still reports it: a few seconds later the radio carries it and the heat goes up
//    (a little less than a witnessed crime). So there is always a response.
//  - The response: one police car a star (four at most). Each spawns well back on the route you drove and follows it
//    (js/pursuit.js: slows for bends and traffic, solid, so it can't be driven through), with a siren that grows as
//    the nearest one closes.
//  - At two stars or more a unit that closes up and stops puts two officers on foot (js/police.js, attached below), who
//    call out, run you down, arrest you (BUSTED) or, at three stars or if you shoot, fight. Killing one is a crime ('cop').
//  - It ends when you lose them (stay out of sight for 15 s plus 8 s a star: they search a growing circle round where they last saw you), when the heat cools (it falls while no unit is within
//    80 m), or when you are BUSTED: stopped, with a police car within 16 m, for 2.5 s. Busted costs 12% of your cash.
//
// Nothing here runs during cut scenes or the intro.
import { createPursuer } from './pursuit.js';
import { createCarSounds } from './car-sounds.js';
import { settings } from './settings.js';
import { WantedMachine } from './wanted-machine.js';
import { createRoadIndex, patrolRoute, driveRoute } from './police-search.js';
import { polygonContains } from './building-collision.js';
import { terrainHeight } from './terrain.js';
import { dispatchFor } from './police-dispatch.js';

const STAR_AT = [5, 25, 45, 65, 85]; // the heat for 1 to 5 stars
const HEAT = { shot: 8, kill: 24, hit: 24, carjack: 16, theft: 6, robbery: 20, cop: 30 }; // (cop: an officer killed: always seen, three stars at least)
const WITNESS_PEOPLE = 45, WITNESS_COP = 55;

const CSS = `
.gm-wanted { position: fixed; right: 18px; top: 156px; z-index: 30; pointer-events: none; text-align: right; display: none;
  font: 800 24px/1 'JetBrains Mono', monospace; letter-spacing: .08em; text-shadow: 0 2px 6px rgba(0,0,0,.75); }
.gm-wanted.on { display: block; }
.gm-wanted .s { color: #ffd23f; }
.gm-wanted .e { color: rgba(255,255,255,.28); }
.gm-wanted small.surv { color: #ff7a6a; font-size: 14px; }
.gm-wanted small { display: block; margin-top: 4px; font: 700 11px/1 Inter, system-ui, sans-serif; letter-spacing: .18em; color: #fff; opacity: .85; }
.gm-wanted.search .s { animation: wantedFlash .7s steps(2, start) infinite; }
@keyframes wantedFlash { 50% { opacity: .15; } }
`;

export function createWanted({ scene, controllerManager, trafficSystem, voices = null, missionSystem = null, audioSystem = null }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const hud = document.createElement('div');
  hud.className = 'gm-wanted';
  document.body.append(hud);
  const sounds = createCarSounds({ audioSystem });

  let heat = 0, stars = 0, clock = 0, lastShot = -99;
  const reports = []; // crimes nobody saw: { t, x, z, heat }
  const units = []; // { p: pursuer, n }
  const history = []; // the route the player drove: a point every 4 m, newest last
  let roadblocks = null; // js/roadblock.js
  let heli = null; // js/police-heli.js
  let bustScene = null; // js/bust-scene.js
  const bustListeners = []; // (js/holdup.js: the takings are taken back)
  let police = null; // js/police.js: officers, siren, light bars
  let farT = 0, bustT = 0, label = '', labelT = 0, spawnWait = 0;
  // The state machine (js/wanted-machine.js, after Leonida): active / searching / responding, the search circle, evasion
  const machine = new WantedMachine({ searching: () => flash('SEARCHING', 2.5) });
  const roads = trafficSystem.network ? createRoadIndex(trafficSystem.network) : null;
  let extraCars = null; // main.js: trams and the player's parked cars, solid to the police
  let holdT = 0; // seconds until the next car is sent (they come one at a time, and later after one is lost)
  let seenT = 0, seenUntil = -1, sightClock = 0;
  const tuning = { spawnBack: [170, 210], apart: 3.5, reinforce: 9 }; // how far back along your route a police car appears (metres; tests shorten it)

  const player = () => controllerManager.getActiveEntity();
  const cinematic = () => document.body.classList.contains('cinematic');
  const starsOf = (h) => STAR_AT.filter((a) => h >= a).length;

  function say(text, secs = 3.5) { missionSystem?.sub?.(text, secs); }
  function flash(text, secs = 4) { label = text; labelT = secs; }

  // Who saw it: a person within 45 m, or a police car within 55 m
  function witness(x, z) {
    for (const c of trafficSystem.cars || []) {
      if (!c.isPolice || c.driven || !(c.edge || c.parked)) continue;
      if (Math.hypot(c.x - x, c.z - z) < WITNESS_COP) return 'cop';
    }
    for (const q of trafficSystem.peds || []) {
      if (!q.placed || q.dead) continue;
      if (Math.hypot(q.x - x, q.z - z) < WITNESS_PEOPLE) return 'people';
    }
    return null;
  }

  /** A crime at (x, z): kind is 'shot', 'kill', 'hit', 'carjack', 'theft' or 'robbery' */
  function crime(kind, x, z) {
    if (cinematic()) return;
    if (!settings.get('police')) return; // Police: OFF (the settings menu): no crime counts
    if (missionSystem?.onJob) return; // the police stay out of the story's jobs (a job has its own pursuers and fails)
    let add = HEAT[kind] ?? 8;
    if (kind === 'shot') { // a burst of fire is one crime
      if (clock - lastShot < 4) return;
      lastShot = clock;
    }
    if (kind === 'cop') { heat = Math.max(heat, STAR_AT[2]); raise(add, true); return; } // an officer's death is seen by his partner and the radio
    const w = witness(x, z);
    if (!w) {
      // nobody around: it gets reported anyway, in a few seconds
      reports.push({ t: clock + 6 + Math.random() * 4, x, z, heat: add * 0.7, kind });
      return;
    }
    if (w === 'cop') { add *= 1.6; heat = Math.max(heat, STAR_AT[1]); } // a police car saw it: two stars at least
    raise(add, w === 'cop');
  }
  /** A bystander phoned the police about trouble at (x, z) (js/ped-brains.js): a report arrives a few seconds later */
  function witnessCall(x, z, heat = 8) {
    if (cinematic() || !settings.get('police') || missionSystem?.onJob) return false;
    reports.push({ t: clock + 3 + Math.random() * 3, x, z, heat, kind: 'call' });
    return true;
  }

  /** A store alarm / chop-shop heat: at least `n` stars at once (no witness needed). Honours Police OFF, jobs and cut scenes */
  function alarm(n) {
    if (cinematic() || !settings.get('police') || missionSystem?.onJob) return;
    heat = Math.max(heat, (STAR_AT[n - 1] || 0) + 3); // (a margin: the heat starts draining at once)
    raise(0);
  }
  function raise(add, copSaw = false) {
    const before = stars;
    heat = Math.min(100, heat + add);
    stars = starsOf(heat);
    const p = player().position;
    machine.syncLevel(stars, { x: p.x, y: p.y, z: p.z }, copSaw);
    if (stars > before) flash(stars > 1 ? 'WANTED' : 'POLICE ALERTED', 3);
  }

  // The player's route (the police follow it)
  function record() {
    const p = player().position, last = history[history.length - 1];
    if (!last) { history.push({ x: p.x, y: p.y, z: p.z }); return; }
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    if (d > 80) { history.length = 0; history.push({ x: p.x, y: p.y, z: p.z }); return; } // a jump (teleport): a new route
    if (d >= 4) history.push({ x: p.x, y: p.y, z: p.z });
    if (history.length > 150) history.shift();
  }
  // a point on the route about `back` metres behind the player, as { index, along }
  function routePoint(back) {
    let along = 0;
    for (let i = history.length - 1; i > 0; i--) {
      along += Math.hypot(history[i].x - history[i - 1].x, history[i].z - history[i - 1].z);
      if (along >= back) return { index: i - 1, along };
    }
    return { index: 0, along };
  }

  function routeFrom(x, z) {
    let bi = -1, bd = 30;
    for (let i = 0; i < history.length; i++) { const d = Math.hypot(history[i].x - x, history[i].z - z); if (d < bd) { bd = d; bi = i; } }
    return bi >= 0 && bi < history.length - 2 ? history.slice(bi + 1).map((q) => ({ ...q })) : null;
  }
  // Roles by how many cars are chasing (after Red Clay Chase): the first tails and taps the bumper; the next two box
  // the player in from the left and right; the fourth gets ahead and brake-checks. Harder at higher stars.
  const ROLE_ORDER = [['tail', 1], ['side', 1], ['side', -1], ['front', 1]];
  function assignRoles() {
    const live = units.filter((u) => u.p.active && !u.p.parked && !u.p.leaving);
    const order = stars >= 4 && live.length >= 3 ? [ROLE_ORDER[1], ROLE_ORDER[2], ROLE_ORDER[3], ROLE_ORDER[0]] : ROLE_ORDER;
    const intensity = Math.min(1, 0.25 + stars * 0.15);
    live.forEach((u, i) => { const r = order[i % order.length]; if (r[0] === 'front' && stars < 4) u.p.setRole('tail', 1, intensity); else u.p.setRole(r[0], r[1], intensity); });
  }
  // ---- who can see the player: police cars (90 m), officers on foot and patrol cars (60 m), with a clear line (buildings block it)
  function lineClear(x1, z1, x2, z2) {
    const d = Math.hypot(x2 - x1, z2 - z1);
    if (d < 12) return true;
    const near = controllerManager.nearColliders?.((x1 + x2) / 2, (z1 + z2) / 2, d / 2 + 4) || [];
    const walls = [];
    for (const c of near) if ((c.minY ?? 0) - (c.groundY ?? 0) < 2 && (c.maxY === undefined || c.maxY - (c.groundY ?? 0) > 6)) walls.push(c);
    if (!walls.length) return true;
    const n = Math.ceil(d / 4);
    for (let i = 1; i < n; i++) {
      const x = x1 + ((x2 - x1) * i) / n, z = z1 + ((z2 - z1) * i) / n;
      for (const c of walls) {
        if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
        if (!c.polygon || polygonContains(c.polygon, x, z)) return false;
      }
    }
    return true;
  }
  function copSees() {
    const P = player().position;
    const check = (x, z, range) => { const d = Math.hypot(P.x - x, P.z - z); return d < range && (d < 12 || lineClear(x, z, P.x, P.z)); };
    for (const u of units) if (u.p.active && u.p.root && !u.p.leaving && check(u.p.position.x, u.p.position.z, 90)) return true;
    for (const o of police?.officers?.() || []) if (check(o.x, o.z, 60)) return true;
    for (const o of roadblocks?.observers() || []) if (check(o.x, o.z, o.range || 70)) return true;
    for (const c of trafficSystem.cars || []) if (c.isPolice && !c.driven && (c.edge || c.parked) && check(c.x, c.z, 60)) return true;
    // the helicopter sees over the buildings (no wall check), but not into a tunnel or cutting below the ground
    const ho = heli?.observer();
    if (ho && !ho.covered && Math.hypot(P.x - ho.x, P.z - ho.z) < ho.range) return true;
    return false;
  }
  // searching cars: road waypoints to and around the circle
  function feedSearch(u) {
    const p = u.p, c = machine.circle();
    if (!roads || !c || !p.root || p.parked || p.leaving || p.trailCount >= 3) return;
    const b = p.trailEnd || p.position;
    const h = p.trailCount ? p.heading : p.heading;
    const pts = patrolRoute(roads, b.x, b.z, h, c.x, c.z, c.r, 4);
    if (pts.length) p.extendTrail(pts);
  }
  const SURVIVE = () => (matchMedia?.('(pointer: coarse)').matches ? 45 : 60);
  let surviveT = 0;

  // Reinforcements drive in by road from out of sight: a spot 130 to 260 m off that the player can't see (behind a building, or
  // behind his back), and the way from there to him along the streets
  function inView(x, z) {
    const P = player().position, d = Math.hypot(x - P.x, z - P.z);
    if (d > 230) return false;
    const cam = window.__city?.cameraSystem?.camera;
    if (cam && d > 90) { const e = cam.matrixWorld.elements, dx = x - e[12], dz = z - e[14], l = Math.hypot(dx, dz) || 1, fl = Math.hypot(e[8], e[10]) || 1; if ((-e[8] * dx - e[10] * dz) / (l * fl) < 0.45) return false; }
    return lineClear(x, z, P.x, P.z);
  }
  let nextTry = 0, lastWay = null; // (for checks: where the last unit came from)
  function roadIn() {
    if (!roads) return null;
    const P = player().position;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, r = 140 + Math.random() * 110;
      const hit = roads.nearest(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, null, 60, 16);
      if (!hit) continue;
      const q = roads.at(hit.e, hit.s), d = Math.hypot(q.x - P.x, q.z - P.z);
      if (d < 130 || inView(q.x, q.z)) continue;
      if (units.some((u) => u.p.active && Math.hypot(u.p.position.x - q.x, u.p.position.z - q.z) < 25)) continue;
      const way = driveRoute(roads, q.x, q.z, P.x, P.z);
      if (way && way.length > 2) return way;
    }
    return null;
  }
  const offRoad = (x, z) => controllerManager.activeMode !== 'car' && trafficSystem.network?.isRoadClear && !trafficSystem.network.isRoadClear(x, z, 0.3);

  function spawnUnit() {
    const fast = Math.abs(player().speed || 0) > 12, near = tuning.spawnBack[0] < 100; // (near: a scripted check's short run)
    let way = null;
    if (!near && !(fast && routePoint(tuning.spawnBack[0]).along >= tuning.spawnBack[0])) {
      if (clock < nextTry) return false;
      nextTry = clock + 0.35;
      way = roadIn();
      if (!way) return false; // (tried again next frame)
      lastWay = { x: way[0].x, z: way[0].z, seen: inView(way[0].x, way[0].z), d: Math.hypot(way[0].x - player().position.x, way[0].z - player().position.z) };
    }
    const want = tuning.spawnBack[0] + Math.random() * (tuning.spawnBack[1] - tuning.spawnBack[0]);
    const rp = way ? { index: 0, along: 999 } : routePoint(want);
    if (rp.along < 45 && spawnWait < 12) return false; // too close to be believable: wait for the player to move (up to 12 s)
    const seed = way || history.slice(rp.index);
    if (seed.length < 2) return false;
    // not on top of a unit already there (two spawning on the same stretch of route came out stacked)
    if (units.some((u) => u.p.active && Math.hypot(u.p.position.x - seed[0].x, u.p.position.z - seed[0].z) < 14)) return false;
    const n = units.length;
    const p = createPursuer({ scene, controllerManager, traffic: () => trafficSystem, routeFrom: (x, z) => routeFrom(x, z) || (roads && driveRoute(roads, x, z, player().position.x, player().position.z)),
      overtake: true, solidCars: true, extraCars: (x, z) => extraCars?.(x, z) || [], crumbOk: (x, z) => !offRoad(x, z), roadOk: (x, z) => !trafficSystem.network?.isRoadClear || trafficSystem.network.isRoadClear(x, z, 0.3) });
    p.start({ x: seed[0].x, z: seed[0].z, file: 'police', color: 0xf4f6f8, speed: 28 + stars * 3 + Math.random() * 3, stopGap: 9 + n * 4, seed: seed.slice(1) });
    units.push({ p, n });
    return true;
  }
  // a unit leaving (the heat is off, or fewer stars): its car stays until its officers are back in it (police.adopt takes it)
  function dismiss(u) { if (!police?.adopt(u)) u.p.stop(); }
  function clearUnits() {
    for (const u of units) dismiss(u);
    units.length = 0;
    sounds.siren(0);
    police?.siren(0);
  }
  settings.onChange((k, v) => { if (k === 'police' && !v) reset(); });
  function reset() {
    machine.clear('reset');
    roadblocks?.reset();
    heat = 0;
    stars = 0;
    reports.length = 0;
    farT = bustT = spawnWait = 0;
    surviveT = 0;
    clearUnits();
  }

  function busted() {
    const money = missionSystem?.money ?? 0;
    const fine = Math.min(3000, Math.max(money >= 100 ? 100 : 0, Math.round((money * 0.12) / 10) * 10));
    if (fine) missionSystem?.addMoney?.(-fine);
    reset();
    for (const f of bustListeners) f();
    flash('BUSTED', 4);
    if (!bustScene) say(`BUSTED. The fine is $${fine.toLocaleString('en-AU')}. Behave yourself.`, 5);
    // the arrest cut scene (js/bust-scene.js): cuffs, the police car, the station. The fine is paid and the heat gone already.
    if (bustScene && !cinematic()) bustScene.start({ fine });
  }

  // The police pedestrians' hits: a car of the player's that knocks someone down is a crime
  trafficSystem.setPedHitListener?.((ped, byPlayersCar) => { if (byPlayersCar && !window.__city?.autoDrive?.on) crime('hit', ped.x, ped.z); });

  let onJobWas = false;
  function update(dt) {
    // a job starting calls the police off: stars, reports and any cars already after you are gone
    const onJob = !!missionSystem?.onJob;
    if (onJob && !onJobWas && (stars > 0 || heat > 0 || units.length)) { reset(); say('The police have lost interest.', 3); }
    onJobWas = onJob;
    if (!settings.get('police')) { if (stars > 0 || heat > 0 || units.length || reports.length) reset(); return; } // Police: OFF clears any pursuit
    if (cinematic()) return;
    dt = Math.min(dt, 0.1);
    clock += dt;
    record();
    // reports come in
    for (let i = reports.length - 1; i >= 0; i--) {
      const r = reports[i];
      if (clock < r.t) continue;
      reports.splice(i, 1);
      voices?.event?.(r.kind === 'carjack' || r.kind === 'theft' ? 'carjack' : 'gunfire', { x: r.x, y: 0, z: r.z });
      say('Police have a report of trouble nearby.', 3.5);
      flash('REPORTED', 3);
      raise(r.heat);
    }
    // the units the level calls for
    // a car that is gone (blown up, or taken) or whose officers are dead is off the chase: another is sent, by road, in its own time
    for (let i = units.length - 1; i >= 0; i--) if (!units[i].p.active) { const u = units[i]; units.splice(i, 1); police?.lostCar?.(u); holdT = Math.max(holdT, tuning.reinforce); }
    const want = dispatchFor(stars).cars;
    holdT = Math.max(0, holdT - dt);
    if (units.length < want && holdT <= 0) { spawnWait += dt; if (spawnUnit()) { spawnWait = 0; holdT = tuning.spawnBack[0] < 100 ? 0 : tuning.apart; } } else spawnWait = 0;
    if (units.length > want) dismiss(units.pop());
    // sight: every quarter second; a sighting counts for a second
    sightClock += dt; seenT -= dt;
    if (seenT <= 0) { seenT = 0.25; if (stars > 0 && copSees()) seenUntil = sightClock + 0.3; }
    machine.tick(dt, player().position, sightClock < seenUntil);
    if (machine.level !== stars && stars > 0) machine.syncLevel(stars, player().position, false);
    const srch = machine.state === 'searching';
    const circle = machine.circle();
    for (const u of units) {
      if (u.p.searching !== srch) { u.p.setSearching(srch); if (srch && circle) u.p.cutTrailAt(circle.x, circle.z); }
      if (srch) feedSearch(u);
    }
    if (stars > 0 && machine.level === 0) { reset(); flash('LOST THEM', 3); say('You lost the police.', 3); return; } // (evaded: unseen long enough)
    let nearest = Infinity;
    assignRoles();
    for (const u of units) { u.p.update(dt); nearest = Math.min(nearest, u.p.distance()); }
    const sirenLevel = units.length ? Math.max(0, Math.min(1, 1 - (nearest - 25) / 200)) : 0;
    if (police) police.siren(sirenLevel); else sounds.siren(sirenLevel);
    { const ho = heli?.observer(); if (ho && !ho.covered && Math.hypot(player().position.x - ho.x, player().position.z - ho.z) < ho.range) nearest = Math.min(nearest, 60); } // (the heat does not cool while the helicopter is over you)

    if (stars > 0) {
      // lose them: well clear for long enough. Cool off slowly while no unit is close.
      // (losing them is the state machine's evasion timer now: unseen for long enough, js/wanted-machine.js)
      if (nearest > 80) { heat = Math.max(0, heat - 1.2 * dt); stars = starsOf(heat); if (!stars) { reset(); flash('', 0); say('The heat has died down.', 3); } }
      // busted: stopped with a police car beside you
      const e = player();
      const still = Math.abs(e.speed || 0) < 2.5;
      let near = Infinity; // (a unit with officers out arrests through them: js/police.js)
      for (const u of units) if (!police?.hasCrew(u)) near = Math.min(near, u.p.distance());
      bustT = still && near < 16 ? bustT + dt : 0;
      if (bustT > 2.5) busted();
      // five stars: the survive clock runs; outlast it and they give up (after Red Clay Chase's five-star timer)
      if (stars >= 5) {
        if (surviveT <= 0) surviveT = SURVIVE();
        surviveT -= dt;
        if (surviveT <= 0) { reset(); flash('THEY GAVE UP', 4); say('You outlasted them. The police have given up.', 4); surviveT = 0; }
      } else surviveT = 0;
    } else { bustT = 0; surviveT = 0; }

    // the stars
    labelT = Math.max(0, labelT - dt);
    const on = stars > 0 || labelT > 0;
    hud.classList.toggle('on', on);
    hud.classList.toggle('search', stars > 0 && srch);
    if (on) {
      const s = '★'.repeat(stars), e2 = '★'.repeat(5 - stars);
      hud.innerHTML = `<span class="s">${s}</span><span class="e">${e2}</span>${stars >= 5 && surviveT > 0 ? `<small class="surv">SURVIVE ${Math.floor(surviveT / 60)}:${String(Math.ceil(surviveT) % 60).padStart(2, '0')}</small>` : ''}${srch ? `<small>SEARCHING</small>` : labelT > 0 && label ? `<small>${label}</small>` : ''}`;
    }
  }

  return {
    update,
    crime,
    witnessCall,
    alarm,
    reset,
    tuning,
    /** js/police.js plugs in here */
    attachPolice(p) { police = p; },
    /** js/roadblock.js plugs in here */
    attachRoadblocks(r) { roadblocks = r; },
    /** js/police-heli.js plugs in here */
    attachHeli(h) { heli = h; },
    /** js/bust-scene.js plugs in here */
    attachBustScene(b) { bustScene = b; },
    machine,
    /** 'none' | 'active' | 'responding' | 'searching' */
    get state() { return machine.state; },
    /** The search circle { x, z, r, evasion, of, inside } or null */
    searchCircle() { return machine.circle(); },
    /** The police cars after you: { p: pursuer, n } */
    get units() { return units; },
    /** A unit that has finished (police.js): out of the list, its car stopped by whoever drives it */
    lost(u) { const i = units.indexOf(u); if (i >= 0) units.splice(i, 1); holdT = Math.max(holdT, tuning.reinforce); },
    /** main.js: boxes the police cars must not drive through (trams, the player's parked cars) */
    setExtraCars(fn) { extraCars = fn; },
    /** Where a car that has finished goes: along the streets, away */
    wayOff(x, z, h) { return roads ? patrolRoute(roads, x, z, h, x + Math.sin(h) * 900, z + Math.cos(h) * 900, 60, 9) : null; },
    get lastWay() { return lastWay; },
    /** Every police car there is: chasing, standing with its officers out, left behind, driving off, at a roadblock */
    allCars() { return [...new Set([...units.map((u) => u.p), ...(police?.cars?.() || []), ...(roadblocks?.cars?.() || [])])].filter((p) => p.active && p.root); },
    drop(u) { const i = units.indexOf(u); if (i >= 0) units.splice(i, 1); },
    /** Arrest: the same BUSTED as standing still beside a police car (officers on foot call it) */
    bust: busted,
    onBust(f) { bustListeners.push(f); },
    /** Seconds since the player last fired a shot that counted as a crime */
    shotAge() { return clock - lastShot; },
    /** The route the player drove from the point nearest (x, z) on (within 30 m), or null: a unit that has left it can rejoin */
    routeFrom,
    get surviveLeft() { return surviveT; },
    /** Scripted checks: set the heat to a star count */
    setStars(n) { heat = Math.max(heat, STAR_AT[n - 1] || 0); stars = starsOf(heat); machine.syncLevel(stars, player().position, true); },
    /** The police cars' footprints (for the player on foot to bump into) */
    boxes() { return [...units.map((u) => u.p.box()), ...(police?.boxes() || []), ...(roadblocks?.boxes() || [])].filter(Boolean); },
    get stars() { return stars; },
    get heat() { return heat; },
    /** For scripted checks */
    debug() { return { state: machine.state, circle: machine.circle(), stars, heat: +heat.toFixed(1), units: units.length, nearest: units.length ? Math.min(...units.map((u) => u.p.distance())) : null, reports: reports.length, history: history.length, speeds: units.map((u) => +u.p.speed.toFixed(1)), pos: units.map((u) => [+u.p.position.x.toFixed(2), +u.p.position.z.toFixed(2)]), bust: +bustT.toFixed(1), info: units.map((u) => u.p.info) }; }
  };
}

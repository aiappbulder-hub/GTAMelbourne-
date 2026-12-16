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
//  - It ends when you lose them (stay over 230 m clear for 10 s), when the heat cools (it falls while no unit is within
//    80 m), or when you are BUSTED: stopped, with a police car within 16 m, for 2.5 s. Busted costs 12% of your cash.
//
// Nothing here runs during cut scenes or the intro.
import { createPursuer } from './pursuit.js';
import { createCarSounds } from './car-sounds.js';
import { settings } from './settings.js';

const STAR_AT = [5, 25, 45, 65, 85]; // the heat for 1 to 5 stars
const UNITS = [0, 1, 2, 3, 4, 4];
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
  let police = null; // js/police.js: officers, siren, light bars
  let farT = 0, bustT = 0, label = '', labelT = 0, spawnWait = 0;
  const tuning = { spawnBack: [170, 210] }; // how far back along your route a police car appears (metres; tests shorten it)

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
    if (kind === 'cop') { heat = Math.max(heat, STAR_AT[2]); raise(add); return; } // an officer's death is seen by his partner and the radio
    const w = witness(x, z);
    if (!w) {
      // nobody around: it gets reported anyway, in a few seconds
      reports.push({ t: clock + 6 + Math.random() * 4, x, z, heat: add * 0.7, kind });
      return;
    }
    if (w === 'cop') { add *= 1.6; heat = Math.max(heat, STAR_AT[1]); } // a police car saw it: two stars at least
    raise(add);
  }
  /** A store alarm / chop-shop heat: at least `n` stars at once (no witness needed). Honours Police OFF, jobs and cut scenes */
  function alarm(n) {
    if (cinematic() || !settings.get('police') || missionSystem?.onJob) return;
    heat = Math.max(heat, (STAR_AT[n - 1] || 0) + 3); // (a margin: the heat starts draining at once)
    raise(0);
  }
  function raise(add) {
    const before = stars;
    heat = Math.min(100, heat + add);
    stars = starsOf(heat);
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
  const SURVIVE = () => (matchMedia?.('(pointer: coarse)').matches ? 45 : 60);
  let surviveT = 0;

  function spawnUnit() {
    const want = tuning.spawnBack[0] + Math.random() * (tuning.spawnBack[1] - tuning.spawnBack[0]);
    const rp = routePoint(want);
    if (rp.along < 45 && spawnWait < 12) return false; // too close to be believable: wait for the player to move (up to 12 s)
    const seed = history.slice(rp.index);
    if (seed.length < 2) return false;
    // not on top of a unit already there (two spawning on the same stretch of route came out stacked)
    if (units.some((u) => u.p.active && Math.hypot(u.p.position.x - seed[0].x, u.p.position.z - seed[0].z) < 14)) return false;
    const n = units.length;
    const p = createPursuer({ scene, controllerManager, traffic: () => trafficSystem, routeFrom: (x, z) => routeFrom(x, z) });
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
    flash('BUSTED', 4);
    say(`BUSTED. The fine is $${fine.toLocaleString('en-AU')}. Behave yourself.`, 5);
  }

  // The police pedestrians' hits: a car of the player's that knocks someone down is a crime
  trafficSystem.setPedHitListener?.((ped, byPlayersCar) => { if (byPlayersCar) crime('hit', ped.x, ped.z); });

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
    const want = UNITS[stars];
    if (units.length < want) { spawnWait += dt; if (spawnUnit()) spawnWait = 0; } else spawnWait = 0;
    if (units.length > want) dismiss(units.pop());
    let nearest = Infinity;
    assignRoles();
    for (const u of units) { u.p.update(dt); nearest = Math.min(nearest, u.p.distance()); }
    const sirenLevel = units.length ? Math.max(0, Math.min(1, 1 - (nearest - 25) / 200)) : 0;
    if (police) police.siren(sirenLevel); else sounds.siren(sirenLevel);

    if (stars > 0) {
      // lose them: well clear for long enough. Cool off slowly while no unit is close.
      farT = units.length && nearest > 230 ? farT + dt : 0;
      if (farT > 10) { reset(); flash('LOST THEM', 3); say('You lost the police.', 3); }
      else if (nearest > 80) { heat = Math.max(0, heat - 1.2 * dt); stars = starsOf(heat); if (!stars) { reset(); flash('', 0); say('The heat has died down.', 3); } }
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
    hud.classList.toggle('search', stars > 0 && nearest > 90);
    if (on) {
      const s = '★'.repeat(stars), e2 = '★'.repeat(5 - stars);
      hud.innerHTML = `<span class="s">${s}</span><span class="e">${e2}</span>${stars >= 5 && surviveT > 0 ? `<small class="surv">SURVIVE ${Math.floor(surviveT / 60)}:${String(Math.ceil(surviveT) % 60).padStart(2, '0')}</small>` : ''}${labelT > 0 && label ? `<small>${label}</small>` : ''}`;
    }
  }

  return {
    update,
    crime,
    alarm,
    reset,
    tuning,
    /** js/police.js plugs in here */
    attachPolice(p) { police = p; },
    /** The police cars after you: { p: pursuer, n } */
    get units() { return units; },
    /** A unit that has finished (police.js): out of the list, its car stopped by whoever drives it */
    drop(u) { const i = units.indexOf(u); if (i >= 0) units.splice(i, 1); },
    /** Arrest: the same BUSTED as standing still beside a police car (officers on foot call it) */
    bust: busted,
    /** Seconds since the player last fired a shot that counted as a crime */
    shotAge() { return clock - lastShot; },
    /** The route the player drove from the point nearest (x, z) on (within 30 m), or null: a unit that has left it can rejoin */
    routeFrom,
    get surviveLeft() { return surviveT; },
    /** Scripted checks: set the heat to a star count */
    setStars(n) { heat = Math.max(heat, STAR_AT[n - 1] || 0); stars = starsOf(heat); },
    /** The police cars' footprints (for the player on foot to bump into) */
    boxes() { return [...units.map((u) => u.p.box()), ...(police?.boxes() || [])].filter(Boolean); },
    get stars() { return stars; },
    get heat() { return heat; },
    /** For scripted checks */
    debug() { return { stars, heat: +heat.toFixed(1), units: units.length, nearest: units.length ? Math.min(...units.map((u) => u.p.distance())) : null, reports: reports.length, history: history.length, speeds: units.map((u) => +u.p.speed.toFixed(1)), pos: units.map((u) => [Math.round(u.p.position.x), Math.round(u.p.position.z)]), bust: +bustT.toFixed(1), info: units.map((u) => u.p.info) }; }
  };
}

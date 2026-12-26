// The rival: Snake, a driver for a rival crew, who now and then comes after the player in free roam. One car and one
// gunman at most, so it costs about what one more traffic car does (his update measures 0.001-0.05 ms a frame).
//
//  hunt   he turns up well back on the road the player drove (as the police do: js/pursuit.js follows that route, so
//         he never cuts through buildings), in a black sedan, and runs the player down: tails close and rams, swings out
//         past stopped traffic (only where the road is wide enough). Now and then he pulls alongside a moving player and
//         fires a drive-by from his window: telegraphed (DRIVE-BY on the HUD, a line, a second's wait), three pistol
//         shots of low damage, each a real traced bullet (js/combat.js shootFrom)
//  fight  once he is close and the player is on foot or stopped, he pulls up and gets out with a gun (js/combat.js:
//         a gunman, aggressive from the start, in a black suit and gloves). A player on foot off the road (a footpath,
//         a park) is followed only along the road: he pulls up at the kerb nearest and comes the rest of the way on
//         foot. If the player drives off while he is still by his car, he gets back in and the hunt goes on.
//  end    dead: cash off him; or lost: stay 280 m clear for 12 s; a job, a cut scene, the police or the player's death
//         call him off quietly
//
// A red blip on the minimap and the full map (js/nyc-map.js addBlipSource), his engine in the city's audio
// (js/audio-sources.js extraMotors) and a tyre squeal when he swings out or brakes hard (synthesised here).
//
// Free roam only. First visit 100-160 s into the game, then every 3-5 minutes after the last ends. ?norival turns it
// off; window.__city.rival.spawnNow() brings him at once (for checks).
import * as THREE from 'three/webgpu';
import { createPursuer } from './pursuit.js';

// Snake's car: the Lamborghini Aventador SVJ in black ('skyline-snake', js/skyline-cars.js), as fast as the player's GTR. While he is
// in it, the pursuer draws a clone of the model; once he is out (or dead) the car is handed over as a parked car of the player's
// (gameplay.showcase), so F gets the player into it and it drives with its own spec (js/vehicle-specs.js 'skyline-snake').
const CAR = 'skyline-snake';
const CAR_SPEED = 56; // m/s top speed of his chase

const NAME = 'Snake';
const REWARD = 400;
const LOOK = { model: 'Business_Male_02', tint: 0x4a4a52 }; // a dark suit, darkened again: black suit, gloved hands
const DRIVE_BY = { shots: 3, gap: 0.32, warn: 0.9, dmg: 5, err: 0.07 }; // 15 hp at the very most, the aim worse at speed
const CSS = `
.gm-rival { position: fixed; right: 18px; top: 204px; z-index: 30; pointer-events: none; display: none; text-align: right;
  padding: 5px 10px; border-radius: 9px; background: rgba(10,12,16,.62); border: 1px solid rgba(255,91,74,.35);
  font: 800 12px/1.35 Inter, system-ui, sans-serif; letter-spacing: .16em; color: #ff5b4a; text-shadow: 0 1px 3px rgba(0,0,0,.8); }
.gm-rival.on { display: block; }
.gm-rival b { color: #fff; letter-spacing: .08em; }
.gm-rival i { font-style: normal; color: rgba(255,255,255,.8); font-weight: 700; letter-spacing: .1em; }
.gm-rival.warn { background: rgba(160,20,10,.8); border-color: #ff5b4a; animation: rivalWarn .3s steps(2, start) infinite; }
.gm-rival.warn i { color: #fff; }
@keyframes rivalWarn { 50% { opacity: .55; } }
body:has(.gp-speedo.on) .gm-rival { top: 360px; }
@media (max-width: 700px) { .gm-rival, body:has(.gp-speedo.on) .gm-rival { top: 196px; right: 10px; font-size: 10px; padding: 4px 8px; } }
`;

export function createRival({ scene, controllerManager: cm, trafficSystem, gameplay, missionSystem, wanted = null, mapSystem = null, audioSystem = null, night = null }) {
  const off = typeof location !== 'undefined' && /[?&]norival\b/.test(location.search);
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const hud = document.createElement('div');
  hud.className = 'gm-rival';
  document.body.append(hud);
  let hudText = '';
  const showHud = (html, warn = false) => {
    if (html !== hudText) { hud.innerHTML = html; hudText = html; }
    hud.classList.add('on');
    hud.classList.toggle('warn', warn);
  };
  const hideHud = () => { if (hudText) { hud.classList.remove('on', 'warn'); hudText = ''; } };

  const combat = gameplay.combat;
  const player = () => cm.getActiveEntity();
  const flag = (c) => document.body.classList.contains(c);
  const say = (t, s = 4) => missionSystem?.sub?.(t, s);
  const net = trafficSystem?.network;
  const onRoad = (x, z) => !net?.isRoadClear || net.isRoadClear(x, z, 0.3);
  const onFoot = () => cm.activeMode === 'person';

  // his blip and his engine
  const blip = { kind: 'blip', on: false, x: 0, z: 0, color: '#ff3b30' };
  mapSystem?.addBlipSource?.(() => (blip.on ? [{ x: blip.x, z: blip.z, kind: 'rival', icon: 'S', edge: true }] : null));
  const motor = { on: false, x: 0, y: 0, z: 0, speed: 0, acc: 0, heading: 0, kind: 'sedan', gain: 1.1 };
  audioSystem?.sources?.extraMotors?.push(motor);
  let noise = null;
  function screech(dur = 0.7, vol = 1) {
    const c = audioSystem?.context;
    if (!c || c.state !== 'running' || !audioSystem.master || audioSystem.enabled === false || !pursuer) return;
    const P = player().position, q = pursuer.position, d = Math.hypot(P.x - q.x, P.z - q.z);
    if (d > 120) return;
    if (!noise) {
      noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const a = noise.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime, g0 = (vol * 0.22) / (1 + d / 14);
    const src = c.createBufferSource();
    src.buffer = noise; src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 8;
    bp.frequency.setValueAtTime(2400, t); bp.frequency.linearRampToValueAtTime(1600, t + dur);
    const o = c.createOscillator(), og = c.createGain();
    o.type = 'triangle'; og.gain.value = 0.3;
    o.frequency.setValueAtTime(1180, t); o.frequency.linearRampToValueAtTime(880, t + dur);
    const out = c.createGain();
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(g0, t + 0.04);
    out.gain.setValueAtTime(g0, t + dur * 0.6); out.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(bp); bp.connect(out); o.connect(og); og.connect(out); out.connect(audioSystem.master);
    src.start(t); o.start(t); src.stop(t + dur + 0.05); o.stop(t + dur + 0.05);
    screeches++;
  }

  let phase = 'wait', nextAt = 100 + Math.random() * 60, t = 0, farT = 0, stillT = 0, pursuer = null, gunman = null, encounters = 0;
  let lastLat = 0, lastV = 0, screeches = 0, backT = 0;
  // the drive-by: 'pull' (drawing level), 'aim' (the warning), 'fire'; dbNext counts down to the next try
  let db = null, dbNext = 14, driveBys = 0;
  // the route the player drove (he follows it): a point every 4 m, newest last. On foot, only points on the road
  const history = [];
  function record() {
    const p = player().position, last = history[history.length - 1];
    if (cm.water?.wet(p.x, p.z, p.y)) return; // (his route stays on dry land)
    if (!last) { if (!onFoot() || onRoad(p.x, p.z)) history.push({ x: p.x, y: p.y, z: p.z }); return; }
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    if (d < 4) return;
    if (onFoot() && !onRoad(p.x, p.z)) return;
    if (d > 80) { history.length = 0; history.push({ x: p.x, y: p.y, z: p.z }); return; }
    history.push({ x: p.x, y: p.y, z: p.z });
    if (history.length > 150) history.shift();
  }
  function routeFrom(x, z) {
    let bi = -1, bd = 30;
    for (let i = 0; i < history.length; i++) { const d = Math.hypot(history[i].x - x, history[i].z - z); if (d < bd) { bd = d; bi = i; } }
    return bi >= 0 && bi < history.length - 2 ? history.slice(bi + 1).map((q) => ({ ...q })) : null;
  }
  // where to appear: about `back` metres behind the player along the route
  function seedBack(back) {
    let along = 0;
    for (let i = history.length - 1; i > 0; i--) {
      along += Math.hypot(history[i].x - history[i - 1].x, history[i].z - history[i - 1].z);
      if (along >= back) return history.slice(i - 1);
    }
    return null;
  }

  let snake = null; // the figure at the Aventador's wheel
  function spawn() {
    const seed = seedBack(120 + Math.random() * 50);
    if (!seed || seed.length < 3) return false;
    // the player's trail on foot is kept to the road (he doesn't drive along the footpath after them)
    pursuer ||= createPursuer({ scene, controllerManager: cm, traffic: () => trafficSystem, routeFrom, overtake: true,
      customCars: { [CAR]: async () => {
        const sc = await import('./skyline-cars.js');
        const built = await sc.buildSkylineCar(CAR, { night });
        const root = new THREE.Group(); root.rotation.order = 'YXZ';
        const body = built.root.clone(true);
        body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.scale.set(1, 1, 1); body.visible = true;
        root.add(body);
        const { makeOccupants } = await import('./occupants.js');
        snake = makeOccupants(1); // (him, at the wheel)
        snake.position.set(0, new THREE.Box3().setFromObject(body).max.y - 0.24, 0);
        root.add(snake);
        const wheels = [];
        body.traverse((o) => { if (o.isMesh && /_wheel_/.test(o.name)) wheels.push(o); });
        return { root, wheels };
      } },
      crumbOk: (x, z) => !onFoot() || onRoad(x, z), roadOk: onRoad });
    pursuer.start({ x: seed[0].x, z: seed[0].z, file: CAR, color: 0x0d0e10, speed: CAR_SPEED, stopGap: 4, seed: seed.slice(1) });
    pursuer.setRole('tail', 1, 1);
    if (snake) snake.visible = true;
    phase = 'hunt'; t = 0; farT = 0; stillT = 0; encounters++; db = null; dbNext = 12 + Math.random() * 6; lastLat = 0; lastV = 0; backT = 0;
    say(`${NAME}'s crew are onto you: a black Aventador, coming up behind. Lose him, or deal with him.`, 6);
    return true;
  }
  function dropGunman() {
    if (gunman && !gunman.dead) combat.remove?.(gunman);
    gunman = null;
  }
  function end(why) {
    if (pursuer) pursuer.stop();
    if (phase !== 'after') gameplay.unshow?.(CAR); // (his car goes with him; one left by a dead Snake stays for the player)
    dropGunman();
    phase = 'wait';
    db = null;
    blip.on = false; motor.on = false;
    nextAt = 180 + Math.random() * 120;
    if (why === 'lost') say(`You shook ${NAME} off.`, 3.5);
  }
  function getOut() {
    if (pursuer.speed > 6) screech(0.55, 0.8);
    pursuer.park();
    if (snake) snake.visible = false; // (out on foot)
    pursuer.setRole('tail', 1, 1);
    db = null;
    const p = pursuer.position, h = pursuer.heading, pp = player().position;
    // out of the driver's door: the car's right (right-hand drive)
    const x = p.x - Math.cos(h) * 1.7, z = p.z + Math.sin(h) * 1.7;
    gunman = combat.spawn({ x, z, weapon: encounters % 2 ? 'pistol' : 'uzi', hp: 150, aggro: true, heading: Math.atan2(pp.x - x, pp.z - z), sight: 60, model: LOOK.model, tint: LOOK.tint });
    // his car becomes a parked car of the player's (F to drive it), and the pursuer's own copy hides
    pursuer.setGhost(true);
    gameplay.showcase?.(CAR, p.x, p.z, h).then(() => { if (!gameplay.isShown?.(CAR) && pursuer) pursuer.setGhost(false); }).catch(() => pursuer.setGhost(false));
    phase = 'fight'; t = 0; backT = 0;
    say(`${NAME}: "You've been making a name for yourself. Not any more."`, 4);
  }

  // The drive-by, stepped from the hunt. Returns true while it has the HUD.
  function driveBy(dt, d) {
    const e = player(), inCar = cm.activeMode === 'car', mine = Math.abs(e.speed || 0);
    if (!db) {
      dbNext -= dt;
      if (dbNext > 0 || !inCar || mine < 8 || d > 45 || (pursuer.info?.lat || 0) > 0.3) return false;
      db = { phase: 'pull', t: 0, shots: 0, shotT: 0 };
      pursuer.setRole('side', 1, 0.1);
      return false;
    }
    db.t += dt;
    const finish = () => { db = null; dbNext = 16 + Math.random() * 10; pursuer.setRole('tail', 1, 1); };
    if (db.phase === 'pull') {
      if (!inCar || mine < 3 || db.t > 9) { finish(); return false; }
      // level with the player: within 6.5 m and not more than 3.5 m ahead or behind
      const q = pursuer.position, h = e.heading || 0;
      const along = (q.x - e.position.x) * Math.sin(h) + (q.z - e.position.z) * Math.cos(h);
      if (pursuer.roleFree && d < 6.5 && Math.abs(along) < 3.5) {
        db.phase = 'aim'; db.t = 0;
        say(`${NAME} winds his window down: a pistol!`, 2);
      }
      return false;
    }
    if (db.phase === 'aim') {
      if (db.t >= DRIVE_BY.warn) { db.phase = 'fire'; db.t = 0; db.shots = DRIVE_BY.shots; db.shotT = 0; }
      return true;
    }
    // fire: from his window on the player's side
    db.shotT -= dt;
    if (db.shotT <= 0 && db.shots > 0) {
      const q = pursuer.position, h = pursuer.heading, rx = -Math.cos(h), rz = Math.sin(h);
      const side = (e.position.x - q.x) * rx + (e.position.z - q.z) * rz >= 0 ? 1 : -1;
      combat.shootFrom?.({ x: q.x + rx * side * 1.05 + Math.sin(h) * 0.2, y: (q.y || e.position.y) + 1.25, z: q.z + rz * side * 1.05 + Math.cos(h) * 0.2 }, 'pistol', { dmg: DRIVE_BY.dmg, err: DRIVE_BY.err });
      db.shots--; db.shotT = DRIVE_BY.gap; driveBys++;
    }
    if (db.shots <= 0 && db.shotT <= 0) finish();
    return true;
  }

  function update(dt) {
    if (off) return;
    dt = Math.min(dt, 0.1);
    const busy = flag('cinematic') || flag('cutscene') || flag('in-room') || !!missionSystem?.busy || !!missionSystem?.onJob || !!gameplay.state?.dying;
    const heat = (wanted?.stars || 0) > 0;
    if (phase === 'wait') {
      hideHud();
      if (busy || heat || cm.activeMode === 'helicopter') return;
      record();
      nextAt -= dt;
      if (nextAt <= 0 && !spawn()) nextAt = 5; // (no route yet: try again shortly)
      return;
    }
    // called off: a job, a cut scene, the police on you, a helicopter
    if (busy || (heat && phase === 'hunt') || cm.activeMode === 'helicopter') { end('off'); hideHud(); return; }
    record();
    t += dt;
    const e = player();
    if (pursuer.active) {
      pursuer.update(dt);
      const q = pursuer.position, v = pursuer.speed, lat = pursuer.info?.lat || 0;
      blip.on = phase !== 'after'; blip.x = q.x; blip.z = q.z;
      motor.on = phase !== 'after' && !pursuer.parked; motor.x = q.x; motor.y = q.y || 0; motor.z = q.z; motor.heading = pursuer.heading;
      motor.acc = (v - lastV) / Math.max(dt, 1e-3); motor.speed = v;
      // a squeal as he swings out to pass, or stands on the brakes
      if ((lat > 0.3 && lastLat <= 0.3 && v > 4) || (lastV - v > 9 * dt && v > 8 && lastV - v > 0)) { if (!(t < 1)) screech(lat > 0.3 && lastLat <= 0.3 ? 0.5 : 0.4, 0.7); }
      lastLat = lat; lastV = v;
    } else { blip.on = false; motor.on = false; }
    if (phase === 'hunt') {
      const d = pursuer.distance();
      const foot = onFoot();
      stillT = (foot || Math.abs(e.speed || 0) < 3) && d < 22 ? stillT + dt : 0;
      // on foot off the road: he drives to the end of the road the player took and comes on foot from there
      const kerb = foot && pursuer.speed < 0.5 && (pursuer.info?.trail ?? 9) <= 1 && d < 60;
      backT = kerb ? backT + dt : 0;
      if (stillT > (foot ? 0.4 : 1.5) || backT > 1 || (d < 14 && t > 4 && Math.abs(e.speed || 0) < 6 && !db)) { getOut(); return; }
      farT = d > 280 ? farT + dt : 0;
      if (farT > 12 || t > 240) { end('lost'); return; }
      const warn = driveBy(dt, d);
      if (warn) showHud(`RIVAL <b>${NAME.toUpperCase()}</b><br><i>DRIVE-BY</i>`, true);
      else showHud(`RIVAL <b>${NAME.toUpperCase()}</b><br>${Math.round(d)} M`);
    } else if (phase === 'fight') {
      if (!gunman || !combat.list.includes(gunman)) { end('off'); return; }
      if (gunman.dead) {
        missionSystem?.addMoney?.(REWARD);
        say(`${NAME} is down. $${REWARD} off him.`, 4);
        phase = 'after'; t = 0;
        blip.on = false;
      } else {
        const d = Math.hypot(e.position.x - gunman.x, e.position.z - gunman.z);
        // the player drives off while he's still by his car: he gets back in and the hunt goes on
        const q = pursuer.position, byCar = Math.hypot(gunman.x - q.x, gunman.z - q.z) < 6;
        backT = cm.activeMode === 'car' && Math.abs(e.speed || 0) > 6 && d > 35 && byCar && gunman.hurtT <= 0 ? backT + dt : 0;
        if (backT > 1.5 && gameplay.isShown?.(CAR)) { // (only if his car is still where he left it)
          gameplay.unshow(CAR);
          pursuer.setGhost(false);
          dropGunman();
          pursuer.release(routeFrom(q.x, q.z));
          pursuer.setRole('tail', 1, 1);
          phase = 'hunt'; t = 5; stillT = 0; backT = 0; dbNext = 8 + Math.random() * 6;
          return;
        }
        farT = d > 220 ? farT + dt : 0;
        if (farT > 10) { end('lost'); return; }
        showHud(`RIVAL <b>${NAME.toUpperCase()}</b><br>ON FOOT · ${Math.round(d)} M`);
      }
    } else if (phase === 'after') {
      hideHud();
      // his car stays a while where he left it, then goes with the body
      if (t > 25 || pursuer.distance() > 150) end('done');
    }
  }

  return {
    update,
    /** His car's footprint, solid for the player and the traffic */
    box() { return pursuer && pursuer.active ? pursuer.box() : null; },
    spawnNow() { if (phase !== 'wait') end('off'); for (let i = 0; i < 3 && history.length < 50; i++) record(); return spawn(); },
    /** (checks) the drive-by as soon as he can */
    driveByNow() { dbNext = 0; },
    get phase() { return phase; },
    debug() {
      return { phase, t: +t.toFixed(1), nextAt: +nextAt.toFixed(1), history: history.length, dist: pursuer?.active ? +pursuer.distance().toFixed(1) : null,
        pos: pursuer?.active ? [Math.round(pursuer.position.x), Math.round(pursuer.position.z)] : null, speed: pursuer?.active ? +pursuer.speed.toFixed(1) : null,
        parked: pursuer?.parked ?? null, role: pursuer?.role ?? null, gunman: gunman ? { hp: gunman.hp, dead: gunman.dead, phase: gunman.phase, x: +gunman.x.toFixed(1), z: +gunman.z.toFixed(1), model: gunman.model } : null,
        driveBy: db ? db.phase : null, driveBys, screeches, blip: blip.on ? [Math.round(blip.x), Math.round(blip.z)] : null, motor: motor.on, drive: pursuer?.info ?? null };
    }
  };
}

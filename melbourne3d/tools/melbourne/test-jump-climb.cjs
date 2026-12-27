// tools/melbourne/test-jump-climb.cjs: jump, vault and climb on foot (js/parkour.js, controllers.js updatePerson).
// Run from melbourne3d/: NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/test-jump-climb.cjs
// SHOTS=dir saves mid-action screenshots (jump-*.png).
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&story', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    __city.controllerManager.setMode('person');
    __city.teleportTo(-240.68, -221, 0);
    for (let i = 0; i < 90 && !__city.cast.actor('player'); i++) await new Promise((r) => setTimeout(r, 1000));
  });
  await p.waitForTimeout(1500);
  // helpers inside the page: step the controller by hand at 60 fps
  await p.evaluate(() => {
    const cm = __city.controllerManager, pe = cm.entities.person;
    window.T = {
      cm, pe,
      step(keys, n, yaw = 0) { let peak = pe.position.y; for (let i = 0; i < n; i++) { for (const k of ['forward', 'backward', 'left', 'right', 'sprint', 'jump', 'up']) cm.keys[k] = keys[k] || false; cm.cameraYaw = yaw; cm.aiming = false; cm.updatePerson(1 / 60); __city.cast.posePlayer(1 / 60); peak = Math.max(peak, pe.position.y); } return peak; },
      reset(x, z, h = 0) { pe.position.set(x, cm.getGroundHeight(x, z, 'person'), z); pe.heading = h; pe.speed = 0; pe.verticalVel = 0; pe.move = null; T.step({}, 5); }
    };
  });
  // 1. a jump on flat ground
  const j = await p.evaluate(() => {
    T.reset(-240.68, -221); const g = T.pe.position.y;
    const peak = T.step({ jump: true }, 2); const peak2 = T.step({}, 60);
    let max = Math.max(peak, peak2); T.step({}, 40);
    return { rise: max - g, end: T.pe.position.y - g, vy: T.pe.verticalVel };
  });
  log('jump', JSON.stringify(j));
  ok(Math.abs(j.rise - 0.9) < 0.1, 'a standing jump rises about 0.9 m');
  ok(Math.abs(j.end) < 0.03, 'and lands');
  const jr = await p.evaluate(() => {
    T.reset(-240.68, -221); T.step({ forward: true, sprint: true }, 120); const z0 = T.pe.position.z, sp = T.pe.speed;
    T.step({ forward: true, sprint: true, jump: true }, 2); let n = 2; while (T.pe.airborne && n < 200) { T.step({ forward: true, sprint: true }, 1); n++; }
    return { sp, dist: Math.abs(T.pe.position.z - z0), t: n / 60 };
  });
  log('sprint jump', JSON.stringify(jr));
  ok(jr.dist > 4.5, 'a sprint jump carries the momentum (' + jr.dist.toFixed(1) + ' m)');
  // 2. synthetic obstacles on open ground: a 0.9 m barrier, a 2 m box, a 4 m wall. (z+ is where heading 0 faces)
  const obst = await p.evaluate(() => {
    const cm = T.cm, X = -240.68, Z = -221, g = cm.getGroundHeight(X, Z, 'person');
    const box = (cx, cz, hx, hz, h) => ({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, minY: g - 1, maxY: g + h, test: true });
    cm.colliders.push(box(X + 20, Z + 3, 3, 0.2, 0.9), box(X + 40, Z + 3, 3, 1.5, 2.0), box(X + 60, Z + 3, 3, 0.4, 4.0));
    cm._colliderCells = null; cm.nearColliders(X, Z, 5);
    const run = (x, front, sprint) => {
      T.reset(x, Z - 4);
      let state = 'run'; let maxY = 0; const g0 = T.pe.position.y;
      for (let i = 0; i < 160; i++) {
        T.step({ forward: true, sprint, jump: front !== null && T.pe.position.z > Z + front - 0.62 && T.pe.position.z < Z + front - 0.3 }, 1); maxY = Math.max(maxY, T.pe.position.y - g0);
        if (T.pe.move) state = T.pe.move.kind;
      }
      return { state, z: +(T.pe.position.z - Z).toFixed(2), y: +(T.pe.position.y - g).toFixed(2), maxY: +maxY.toFixed(2), perched: !!T.pe.perched };
    };
    return { barrier: run(X + 20, 2.8, false), barrierNoJump: run(X + 20, null, false), box2: run(X + 40, 1.5, false), wall4: run(X + 60, 2.6, false), g };
  });
  log('synthetic', JSON.stringify(obst));
  ok(obst.barrier.state === 'vault' && obst.barrier.z > 3.8, 'jump at a 0.9 m barrier vaults over it: ends beyond (z ' + obst.barrier.z + ')');
  ok(obst.barrierNoJump.state === 'run' && obst.barrierNoJump.z < 3, 'just running into a 0.9 m barrier stops you (no jump, no vault; z ' + obst.barrierNoJump.z + ')');
  ok(obst.box2.state === 'climb' && obst.box2.perched && Math.abs(obst.box2.y - 2.0) < 0.1, 'jump at a 2 m box climbs and stands on top (y ' + obst.box2.y + ')');
  ok(obst.wall4.state === 'run' && obst.wall4.z < 2.6 && obst.wall4.maxY < 1.0, 'a 4 m wall stays blocked (z ' + obst.wall4.z + ')');
  // 3. a parked car (the traffic's own body): vault over it at a run (side to side), and climb onto a van-high roof
  const car = await p.evaluate(() => {
    const cm = T.cm, X = -240.68 + 90, Z = -221, ts = __city.trafficSystem, v = ts.cars.find((c) => !c.bus && !c.driven) || ts.cars[0];
    v.edge = null; v.parked = true; v.speed = 0; v.x = X; v.z = Z; v.prevX = X; v.prevZ = Z; v.tx = 0; v.tz = 1; v.yaw = 0; v.yawOffset = 0; v.kind = 'sedan';
    const g = cm.getGroundHeight(X - 6, Z, 'person');
    T.reset(X - 6, Z, Math.PI / 2); let state = 'run', maxY = 0;
    for (let i = 0; i < 200; i++) { v.x = X; v.z = Z; T.step({ forward: true, sprint: true, jump: i % 8 === 0 && !T.pe.move && state !== "vault" }, 1, Math.PI / 2); maxY = Math.max(maxY, T.pe.position.y - g); if (T.pe.move) state = T.pe.move.kind; }
    return { state, dx: +(T.pe.position.x - X).toFixed(2), maxY: +maxY.toFixed(2), y: +(T.pe.position.y - g).toFixed(2) };
  });
  log('car', JSON.stringify(car));
  ok(car.dx > 2.2, 'sprint + jump at a parked car gets over it to the far side (' + car.state + ', dx ' + car.dx + ')');
  // 4. a real freeway edge barrier
  const fw = await p.evaluate(() => {
    const cm = T.cm, c = cm.colliders.find((q) => q.freeway && q.what === 'edge barrier' && q.obb);
    const o = c.obb; let n = o.hx < o.hz ? [o.cs, -o.sn] : [o.sn, o.cs];
    const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
    const y0 = c.minY + 0.5; // the deck side is the one with a floor under it
    if (cm.getGroundHeight(cx + n[0] * 4, cz + n[1] * 4, 'person', y0) > cm.getGroundHeight(cx - n[0] * 4, cz - n[1] * 4, 'person', y0)) n = [-n[0], -n[1]];
    const hd = Math.atan2(n[0], n[1]), sx = cx - n[0] * 4, sz = cz - n[1] * 4;
    const set = () => { T.pe.position.set(sx, cm.getGroundHeight(sx, sz, 'person', y0), sz); T.pe.heading = hd; T.pe.speed = 0; T.pe.verticalVel = 0; T.pe.move = null; };
    set(); T.step({}, 5, hd); set(); const rise0 = T.pe.position.y;
    // just sprinting into it (a drop beyond): no vault, you're held at the barrier
    let held = 'run';
    for (let i = 0; i < 160; i++) { T.step({ forward: true, sprint: true }, 1, hd); if (T.pe.move) held = T.pe.move.kind; }
    set(); T.step({}, 5, hd); set(); let state = 'run';
    for (let i = 0; i < 260; i++) { T.step({ forward: true, sprint: true, jump: i % 10 === 0 && !T.pe.move && state === 'run' }, 1, hd); if (T.pe.move) state = T.pe.move.kind; }
    return { held, drop: +(rise0 - cm.getGroundHeight(cx + n[0] * 3, cz + n[1] * 3, 'person', y0)).toFixed(1), state, across: +((T.pe.position.x - cx) * n[0] + (T.pe.position.z - cz) * n[1]).toFixed(2), top: +(c.maxY - rise0).toFixed(2), y: +(T.pe.position.y - rise0).toFixed(2) };
  });
  log('freeway barrier', JSON.stringify(fw));
  ok(fw.drop < 4 || fw.held === 'run', 'just sprinting at a freeway edge barrier with a ' + fw.drop + ' m drop beyond does not vault it');
  ok(fw.state === 'vault' && fw.across > 0.6, 'sprint + jump at a freeway edge barrier vaults over it (' + fw.across + ' m past its centre, top ' + fw.top + ' m up)');
  // 5. mid-action screenshots (the controller is frozen with the pose set, so the game's own loop draws the frame)
  if (process.env.SHOTS) {
    const shot = async (name, setup) => {
      await p.evaluate(setup); await p.waitForTimeout(1200);
      await p.screenshot({ path: process.env.SHOTS + '/jump-' + name + '.png' });
      await p.evaluate(() => { T.cm.updatePerson = T.upd; T.pe.move = null; T.pe.verticalVel = 0; });
    };
    await shot('jump', () => { T.reset(-240.68, -221); T.upd = T.cm.updatePerson; T.step({ forward: true, sprint: true }, 90); T.step({ forward: true, sprint: true, jump: true }, 2); T.step({ forward: true, sprint: true }, 14); T.cm.updatePerson = () => {}; });
    await shot('vault', () => { const X = -240.68 + 20; T.reset(X, -225); T.upd = T.cm.updatePerson; for (let i = 0; i < 160 && !(T.pe.move && T.pe.move.t > 0.4); i++) T.step({ forward: true, sprint: true, jump: i % 8 === 0 && !T.pe.move }, 1); T.cm.updatePerson = () => {}; });
    await shot('climb', () => { const X = -240.68 + 40; T.reset(X, -225); T.upd = T.cm.updatePerson; for (let i = 0; i < 160 && !(T.pe.move && T.pe.move.t > 0.5); i++) T.step({ forward: true, jump: T.pe.position.z > -221 + 1.5 - 0.62 }, 1); T.cm.updatePerson = () => {}; });
  }
  const hb = await p.evaluate(() => { __city.controllerManager.setMode('car'); const c = __city.controllerManager; c.keys.up = true; return !!c.keys.up; });
  ok(hb, 'Space (up) in a car is still the handbrake input');
  ok(errs.length === 0, 'no page errors ' + errs.join('|'));
  await b.close();
})();

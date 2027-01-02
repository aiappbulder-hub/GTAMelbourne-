// R4 "The Casino" after the alarm (js/story/heat.js). Four independent parts, PART=fight | chase | hp | drive:
//   fight  the walk-out film, the gunfight (waves, the crew), die + retry, into the car
//   chase  in the car: three cruisers, the helicopter, the roadblock, fail + retry, lose them, Clarendon Street, the notes film
//   hp     health over time: standing in the open, and jogging for the car while shooting
//   drive  the chase really driven along the way out (IDLE=40: it goes nowhere for that many seconds first; past about 70 they shoot you dead; PACE: m/s it keeps to, 17)
// Serve the repo root (python3 -m http.server 8102), then: PART=chase node melbourne3d/tools/melbourne/test-casino-shootout.cjs [shots-dir]
// QUALITY=medium for a medium set.
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8102, SHOTS = process.argv[2] || null, Q = process.env.QUALITY || 'low', PART = process.env.PART || 'fight';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  const errs = []; p.on('pageerror', (e) => { errs.push(e.message); log('PAGEERROR', e.message); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${Q}-${n}.png`, timeout: 180000 }); };
  const done = async () => { ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`); await b.close(); };
  await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?rat&webgl&quality=${Q}&nogovern&nointro&nofilm`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready, null, { timeout: 420000, polling: 500 });
  const until = (fn, ms = 240000, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 });
  await p.evaluate(async () => { window.__heat = await import('./js/story/heat.js'); const C = __city, M = C.missions; M.startNow(M.missions.findIndex((m) => m.id === 'R4')); });
  await until(() => __city.missions.debug().step >= 0 && !__city.missions.debug().blackout);
  const goto = (re) => p.evaluate((re) => { const M = __city.missions; M.debugGotoStep(M.steps.findIndex((s) => new RegExp(re).test(s.text))); }, re);
  // the game stepped by hand (software frames are far too slow to play it)
  const fwd = (secs) => p.evaluate((secs) => { const C = __city; for (let t = 0; t < secs; t += 0.05) { C.missions.update(0.05, performance.now() / 1000 + t); C.gameplay.combat.update(0.05); C.cast.tick(0.05); C.police?.update(0.05); C.policeHeli?.update(0.05); C.roadblocks?.update(0.05); } }, secs);
  const walk = (x, z) => p.evaluate(([x, z]) => { const C = __city, q = window.__heat.toWorld(x, z); C.controllerManager.placePerson(q.x, C.controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z, window.__heat.GETAWAY.heading); C.cameraSystem.resetForTeleport(); }, [x, z]);
  const bar = () => p.evaluate(() => { const e = document.querySelector('.ad-bar'); return !e || e.hidden || !e.offsetParent; });
  const fightOn = () => until(() => __city.missions.step?.text === 'Get to the car.' && window.__heat.debug()?.cops >= 3 && !__city.missions.debug().blackout);

  if (PART === 'fight') {
    await p.evaluate(() => { const M = __city.missions; M.debugGotoStep(M.steps.findIndex((s) => s.shots === window.__heat.FILM)); });
    for (let k = 0; k < 4; k++) {
      await until((k) => __city.shots.active && __city.shots.shot >= k, 240000, k);
      await p.evaluate((k) => { __city.shots.jump(k, k === 2 ? 0.1 : [2.4, 1.6, 0, 1.5][k]); if (k === 2) for (let i = 0; i < 23; i++) { __city.shots.update(0.1); __city.cast.tick(0.1); } }, k);
      await p.waitForTimeout(2500);
      await shot(`film${k + 1}`);
    }
    await fightOn();
    await p.waitForTimeout(6000); await shot('fight1');
    ok(await bar(), 'no auto drive buttons in the gunfight');
    await walk(14, 8); await fwd(6); await p.waitForTimeout(5000); await shot('fight2-crew');
    const near = await p.evaluate(() => { const C = __city, h = window.__heat; return h.debug().crew.map((q) => { const w = h.toWorld(q.x, q.z); return Math.min(99, ...C.gameplay.combat.list.filter((g) => !g.dead).map((g) => Math.hypot(g.x - w.x, g.z - w.z))); }); });
    ok(near.every((d) => d > 3), `crew stand off from the officers (nearest, m: ${near.map((d) => d.toFixed(1))})`);
    await walk(30, 9); await fwd(6); await p.waitForTimeout(5000); await shot('fight3');
    const d1 = await p.evaluate(() => window.__heat.debug());
    ok(d1.wave === 3 && d1.crew.every((q) => q.x > 12), `waves came and the crew moved up ${JSON.stringify(d1.crew)}`);
    await p.evaluate(() => __city.gameplay.hurtPlayer(1e4));
    await until(() => !__city.missions.debug().mission);
    ok(await p.evaluate(() => !window.__heat.debug() && !__city.gameplay.combat.list.length && !__city.music?.hush), 'died: officers, cruisers and hooks cleared');
    await fightOn();
    ok(true, 'retry starts at the gunfight');
    await walk(49, 9); await fwd(3); await p.waitForTimeout(3000);
    await p.evaluate(() => __city.gameplay.tryEnter());
    await until(() => __city.controllerManager.activeMode === 'car' && /Lose them/.test(__city.missions.step?.text || ''));
    ok(true, 'in the car: the chase step');
    return done();
  }
  // really driven with the keys' own inputs: west along the promenade, left into Clarendon Street and away south, all three after it
  if (PART === 'drive') {
    await goto('Get to the car'); await fightOn(); await walk(49, 9); await fwd(3); await p.waitForTimeout(3000);
    await p.evaluate(() => __city.gameplay.tryEnter());
    await until(() => __city.controllerManager.activeMode === 'car' && window.__heat.debug()?.ct >= 0);
    await p.evaluate(() => { window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; }); // (the clock is ours now)
    await p.waitForTimeout(1500);
    const r = await p.evaluate(async ([idle, pace]) => {
      const C = __city, cm = C.controllerManager, h = window.__heat, way = [[-985, 520], [-1060, 540], [-1120, 556], [-1148, 590], [-1148, 700]], out = [], car = cm.entities.car;
      let moved = 0, lx = car.position.x, lz = car.position.z, near = 99, k = 0, stuck = 0, back = 0;
      const gps = (await import('./js/gps.js')).createGps(), on = gps.route(-1148, 720, -1150, 2600); // (then the streets, as the map would send you)
      for (const q of on?.pts || []) way.push([q.x ?? q[0], q.z ?? q[1]]);
      for (let n = 0; n < 4300; n++) {
        const t = n * 0.05;
        if (n % 10 === 0) await new Promise((r) => setTimeout(r, 0)); // (models load)
        while (k < way.length - 1 && Math.hypot(way[k][0] - car.position.x, way[k][1] - car.position.z) < 14) k++;
        const off = Math.atan2(way[k][0] - car.position.x, way[k][1] - car.position.z) - car.heading, turn = Math.atan2(Math.sin(off), Math.cos(off)), v = car.speed || 0, top = Math.abs(turn) > 0.35 ? 9 : pace;
        // (held up against something for a second: back off with the wheel over, as anyone would)
        stuck = t > idle + 2 && Math.abs(v) < 1 && back <= 0 ? stuck + 0.05 : 0; if (stuck > 1) { back = 1.4; stuck = 0; } back -= 0.05;
        const K = cm.keys, go = t >= idle, st = Math.max(-1, Math.min(1, turn * 2.5)) * (back > 0 ? -1 : 1);
        K.forward = go && back <= 0 && v < top ? 1 : false; K.backward = go && (back > 0 || v > top + 3) ? 1 : false;
        K.left = go && st > 0.05 ? st : false; K.right = go && st < -0.05 ? -st : false;
        cm.update(0.05, t, null);
        C.missions.update(0.05, t); C.gameplay.combat.update(0.05); C.police?.update(0.05); C.roadblocks?.update(0.05);
        moved += Math.hypot(car.position.x - lx, car.position.z - lz); lx = car.position.x; lz = car.position.z;
        const d = h.debug(), text = C.missions.step?.text || '';
        if (d?.units?.length && n < 200) near = Math.min(near, ...d.units.map((u) => u.d));
        if (n % 200 === 0) out.push([Math.round(t), Math.round(car.position.x), Math.round(car.position.z), Math.round(car.speed || 0), k, d?.tail ?? '', d?.units?.map((u) => `${u.role}:${u.d}${u.flat ? 'F' : ''}`).join(' '), d?.block ? 'B' : '', cm.activeMode, Math.round(C.gameplay.debug?.()?.hp ?? C.gameplay.state?.hp ?? -1), 'fire' + C.gameplay.carFire.stage(car), car.flat || 0, Math.round(car.drive?.speed ?? -1)]);
        if (!/Lose them/.test(text)) return { end: +t.toFixed(1), text, mission: C.missions.debug().mission, moved: Math.round(moved), near, out };
      }
      return { end: null, moved: Math.round(moved), near, out };
    }, [+(process.env.IDLE || 0), +(process.env.PACE || 17)]);
    log(JSON.stringify(r).replace(/\],/g, '],\n  '));
    ok(r.end && /Clarendon/.test(r.text), `driven away from the police${process.env.IDLE ? ` after ${process.env.IDLE} s going nowhere` : ''} (${r.end} s)`);
    return done();
  }
  if (PART === 'hp') {
    await goto('Get to the car');
    const run = (jog) => p.evaluate((jog) => {
      const C = __city, h = window.__heat, cm = C.controllerManager, out = []; let x = 5.5, kill = 0;
      for (let t = 0; t <= 60; t += 0.05) {
        if (jog) { x = Math.min(50, x + 2.4 * 0.05); const q = h.toWorld(x, 8.5); cm.placePerson(q.x, cm.getGroundHeight(q.x, q.z, 'person'), q.z, h.GETAWAY.heading); cm.entities.person.speed = 2.4;
          kill += 0.05; if (kill > 2.5) { kill = 0; const me = cm.entities.person.position, g = C.gameplay.combat.list.filter((g) => !g.dead).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]; if (g) C.gameplay.combat.hurt(g, 99); } }
        C.missions.update(0.05, t); C.gameplay.combat.update(0.05); C.cast.tick(0.05); C.gameplay.update(0.05);
        const d = C.gameplay.debug?.() || C.gameplay.state;
        if (Math.round(t * 20) % 60 === 0) out.push([Math.round(t), Math.round(d.hp), Math.round(d.shield), Math.round(x)]);
        if (d.dying) return { died: +t.toFixed(1), out };
        if (jog && x >= 50) return { arrived: +t.toFixed(1), hp: Math.round(d.hp), shield: Math.round(d.shield), out };
      }
      return { alive: true, out };
    }, jog);
    for (const jog of [false, true]) {
      await fightOn(); await p.waitForTimeout(3000);
      const r = await run(jog);
      log(jog ? 'JOG' : 'STILL', '[t, hp, shield, x]', JSON.stringify(r));
      if (!jog) ok(r.died >= 12 && r.died <= 30, `standing still dies (${r.died} s)`); else ok(r.hp > 0, `jogging and shooting arrives (${r.arrived} s, hp ${r.hp})`);
      await p.evaluate(() => __city.gameplay.hurtPlayer(1e4));
      await until(() => !__city.missions.debug().mission);
    }
    return done();
  }
  // ---- chase ------------------------------------------------------------------------------------------------------------
  await goto('Get to the car'); await fightOn();
  const board = () => p.evaluate(async () => { const C = __city, h = window.__heat.GETAWAY; await C.gameplay.boardCar('territorial', h.x, h.z, h.heading); });
  await board();
  await goto('Lose them');
  // drive: the car carried along the promenade and out towards Clarendon Street
  // (in half-second pieces: a cruiser's model comes in between them, as it does in play)
  const drive = async (secs, speed = 11) => { for (let i = 0; i < secs * 2; i++) { await step1(speed); await p.waitForTimeout(40); } };
  const step1 = (speed) => p.evaluate((speed) => {
    const C = __city, cm = C.controllerManager, car = cm.entities.car, way = [[-924, 503], [-960, 515], [-1000, 528], [-1060, 538], [-1128, 548], [-1150, 565], [-1150, 760]];
    window.__k ??= 1;
    for (let t = 0; t < 0.5; t += 0.05) {
      const w = way[window.__k]; if (w) { const dx = w[0] - car.position.x, dz = w[1] - car.position.z, d = Math.hypot(dx, dz); if (d < 2) window.__k++; else { car.heading = Math.atan2(dx, dz); car.speed = speed; car.position.x += (dx / d) * speed * 0.05; car.position.z += (dz / d) * speed * 0.05; car.position.y = cm.getGroundHeight(car.position.x, car.position.z, 'car'); } }
      C.missions.update(0.05, performance.now() / 1000 + t); C.police?.update(0.05); C.policeHeli?.update(0.05); C.roadblocks?.update(0.05); C.cast.tick(0.05); C.gameplay.update(0.05);
    }
  }, speed);
  await p.waitForTimeout(3000);
  await drive(1, 0); await p.waitForTimeout(6000); await shot('car-occupied');
  // from the side, close: who is in it
  await p.evaluate(() => { const C = __city, c = C.controllerManager.entities.car; window.__cam = C.cameraSystem.update; const cam = C.cameraSystem.camera;
    C.cameraSystem.update = () => { const h = c.heading; cam.position.set(c.position.x + Math.sin(h) * 3.2 + Math.cos(h) * 3.4, c.position.y + 2, c.position.z + Math.cos(h) * 3.2 - Math.sin(h) * 3.4); cam.lookAt(c.position.x, c.position.y + 1.1, c.position.z); cam.updateMatrixWorld(); }; });
  await p.waitForTimeout(6000); await shot('car-crew-close');
  await p.evaluate(() => { __city.cameraSystem.update = window.__cam; });
  await drive(9); 
  let d = await p.evaluate(() => window.__heat.debug());
  const dist = await p.evaluate(() => Math.round(window.__heat.chaseDist({ distance: () => 999 })));
  ok(d.units.length === 2 && dist < 80, `three cruisers keep up (tail ${JSON.stringify(await p.evaluate(() => __city.missions.debug().tail && Math.round(__city.missions.debug().tail.dist)))} m; ${JSON.stringify(d.units)})`);
  ok(await p.evaluate(() => __city.policeHeli?.present), 'the helicopter is up');
  ok(await bar(), 'no auto drive buttons in the chase');
  // looking back at them
  const look = (fn) => p.evaluate((fn) => { const C = __city, c = C.controllerManager.entities.car, cam = C.cameraSystem.camera; window.__cam ||= C.cameraSystem.update; window.__look = new Function('C', 'c', 'cam', fn);
    C.cameraSystem.update = () => { window.__look(C, c, cam); cam.updateMatrixWorld(); }; }, fn);
  const unlook = () => p.evaluate(() => { __city.cameraSystem.update = window.__cam; });
  await look('const h = c.heading; cam.position.set(c.position.x + Math.sin(h) * 11, c.position.y + 6, c.position.z + Math.cos(h) * 11); cam.lookAt(c.position.x - Math.sin(h) * 14, c.position.y, c.position.z - Math.cos(h) * 14);');
  await p.waitForTimeout(6000); await shot('chase-behind');
  await look('const q = C.policeHeli.position; const dx = q.x - c.position.x, dz = q.z - c.position.z, d = Math.hypot(dx, dz) || 1; cam.position.set(c.position.x - (dx / d) * 9, c.position.y + 3, c.position.z - (dz / d) * 9); cam.lookAt((q.x + c.position.x) / 2, (q.y + c.position.y) / 2, (q.z + c.position.z) / 2);');
  await p.evaluate(() => { for (let i = 0; i < 200; i++) __city.policeHeli.update(0.05); });
  await p.waitForTimeout(6000); await shot('heli');
  await unlook();
  for (let i = 0; i < 8 && !(await p.evaluate(() => window.__heat.debug()?.block)); i++) await drive(2);
  const blk = await p.evaluate(() => { const B = __city.roadblocks.blocks[0]; return B && { x: B.x, z: B.z, job: B.job, officers: B.officers.length, cars: B.cars.length }; });
  ok(blk?.job, `the roadblock ${JSON.stringify(blk)}`);
  if (blk) {
    await look('const B = C.roadblocks.blocks[0]; if (!B) return; const ax = B.dx * B.appr, az = B.dz * B.appr; cam.position.set(B.x + ax * 20, c.position.y + 5, B.z + az * 20); cam.lookAt(B.x, c.position.y + 0.8, B.z);');
    await p.waitForTimeout(8000); await shot('roadblock');
    await unlook();
  }
  // out of time: the job fails and comes back at the chase
  await p.evaluate(() => __city.missions.failJob('check'));
  ok(await p.evaluate(() => !window.__heat.debug() && !__city.gameplay.combat.list.length && !__city.roadblocks.blocks.length), 'failed in the chase: cruisers, roadblock and hooks cleared');
  await until(() => /Lose them/.test(__city.missions.step?.text || '') && !__city.missions.debug().blackout && __city.controllerManager.activeMode === 'car');
  ok(true, 'retry starts at the chase, in the car');
  await p.evaluate(() => { window.__k = 1; });
  // a fair run: the car is put 320 m on once the others are on the road, and they have to get there by themselves
  await drive(8);
  await p.evaluate(() => { const c = __city.controllerManager.entities.car; c.position.x = -1150; c.position.z = 230; c.speed = 0; window.__k = 99; });
  await drive(12, 0);
  ok(await p.evaluate(() => /Clarendon/.test(__city.missions.step?.text || '')), 'clear of all three: lost them');
  ok(await p.evaluate(() => !window.__heat.debug()?.units.length && !__city.roadblocks.blocks.length), 'the chase is put away');
  await p.evaluate(() => { const c = __city.controllerManager.entities.car, q = { x: -1150, z: 700 }; c.position.x = q.x; c.position.z = q.z; c.speed = 0; });
  await drive(1, 0);
  await until(() => __city.shots.active);
  ok(await p.evaluate(() => /Two hundred/.test(__city.missions.step?.text || '') && !window.__heat.debug()), 'Clarendon Street: the notes film, everything cleared');
  await p.waitForTimeout(5000); await shot('notes');
  await p.evaluate(() => __city.missions.skipMission());
  ok(await p.evaluate(() => !window.__heat.debug() && !__city.gameplay.combat.list.length), 'skip: everything cleared');
  return done();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });

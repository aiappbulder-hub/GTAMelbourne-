// tools/melbourne/test-streets.cjs: the police on the street (drive in from out of sight, never through a car, die for good and are
// replaced by others who drive in, their car can be taken), a blast kills whoever is round it, and the view from the air when you stand
// about. PART=police|take|blast|idle|yard runs one part (they don't depend on each other). Serve the repo root on 8765. OUT=/dir: screenshots.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp', PART = process.env.PART || '';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 220) + (e.stack || '').split('\n')[1]));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 60000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  await p.goto(`http://localhost:8765/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&idle`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.police && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 200000 });
  await p.evaluate(() => { const c = __city; c.selectMode('person'); c.teleportTo(-520, 6, 0); c.gameplay.health = 100; });
  await p.waitForTimeout(1500);
  // the police's own systems stepped by hand (the software renderer draws about two frames a second)
  const step = (n, dt = 0.05) => p.evaluate(({ n, dt }) => { const c = __city; c.gameplay.health = 100; for (let i = 0; i < n; i++) { c.wanted.update(dt); c.police.update(dt); c.gameplay.combat.update(dt); window.__tt = (window.__tt || performance.now() / 1000) + dt; c.trafficSystem.update(dt, window.__tt, c.cameraSystem.currentPos, c.controllerManager.getActiveEntity(), c.controllerManager.activeMode, c.cameraSystem.camera); window.__watch?.(); } }, { n, dt });
  if (!PART || PART === 'police') {
    await p.evaluate(() => { const c = __city; c.wanted.tuning.arrest = false; c.police.tuning.arrest = false; window.__s = { first: [], over: 0, worst: 0, frames: 0 }; const seen = new Set();
      const box = (x, z, h, l, w) => ({ x, z, f: [Math.sin(h), Math.cos(h)], l, w });
      const hit = (a, q) => { let m = 9; for (const [ax, az] of [a.f, [a.f[1], -a.f[0]], q.f, [q.f[1], -q.f[0]]]) { const r = (o) => o.l * Math.abs(o.f[0] * ax + o.f[1] * az) + o.w * Math.abs(o.f[1] * ax - o.f[0] * az); m = Math.min(m, r(a) + r(q) - Math.abs((a.x - q.x) * ax + (a.z - q.z) * az)); } return m; };
      window.__watch = () => { const S = window.__s; S.frames++;
        for (const u of c.wanted.units) if (!seen.has(u)) { seen.add(u); S.first.push({ d: Math.round(u.p.distance()), seen: c.wanted.lastWay?.seen }); }
        for (const q of c.wanted.allCars()) { if (q.distance() > 85) continue; const a = box(q.position.x, q.position.z, q.heading, 2.3, 0.95);
          for (const v of c.trafficSystem.cars) { if (v.driven || !(v.edge || v.parked) || Math.abs(v.x - q.position.x) > 8 || Math.abs(v.z - q.position.z) > 8) continue; const o = hit(a, box(v.x, v.z, v.yaw + (v.yawOffset || 0), v.halfL || 2.2, v.halfWidth || 0.92)); if (o > 0.25) S.over++; S.worst = Math.max(S.worst, o); } } }; });
    await p.evaluate(() => { __city.wanted.setStars(3); });
    let near = false;
    for (let i = 0; i < 40 && !near; i++) { await step(60); near = await p.evaluate(() => { __city.wanted.setStars(3); return __city.police.officers().length > 0; }); }
    const s1 = await p.evaluate(() => ({ ...window.__s, crews: __city.police.debug().crews.length, units: __city.wanted.units.length, d: __city.wanted.units.map((u) => [Math.round(u.p.distance()), +u.p.speed.toFixed(1)]) }));
    console.log(JSON.stringify(s1));
    ok(s1.first.length > 0 && s1.first.every((f) => f.d >= 120 && !f.seen), 'every police car starts well off and out of sight');
    ok(near, 'they drive up and get out');
    ok(s1.over / s1.frames < 0.02, `never inside another car (deepest ${s1.worst.toFixed(2)} m)`);
    await p.screenshot({ path: OUT + '/st-police.jpg', type: 'jpeg', timeout: 60000 });
    // kill the first crew: they stay dead, the car stays, and nobody new climbs out of it
    const k = await p.evaluate(() => { const c = __city, crew = c.police.debug().crews[0]; const gs = c.police.officers().filter((g) => g.crew.p.position.x === c.police.officers()[0].crew.p.position.x); window.__car = gs[0].crew.p; for (const g of gs) c.gameplay.combat.hurt(g, 999, g.x + 1, g.z); return { n: gs.length, crew: !!crew }; });
    await step(40);
    const a = await p.evaluate(() => ({ active: window.__car.active, empty: __city.police.isEmpty(window.__car), inUnits: __city.wanted.units.some((u) => u.p === window.__car), dead: __city.gameplay.combat.list.filter((g) => g.dead && g.cop).length }));
    ok(k.n === 2 && a.active && a.empty && !a.inUnits && a.dead >= 2, 'both officers dead: the bodies and the empty car stay ' + JSON.stringify(a));
    const n0 = await p.evaluate(() => window.__s.first.length);
    for (let i = 0; i < 12; i++) { await step(60); await p.evaluate(() => __city.wanted.setStars(3)); }
    const s2 = await p.evaluate(() => ({ first: window.__s.first, again: __city.police.officers().some((g) => g.crew.p === window.__car), over: window.__s.over, frames: window.__s.frames, worst: window.__s.worst }));
    ok(!s2.again && s2.first.length > n0 && s2.first.every((f) => f.d >= 120), 'others are sent, in a car of their own ' + JSON.stringify(s2));
  }
  if (!PART || PART === 'take') {
    await p.evaluate(() => { const c = __city; c.wanted.tuning.arrest = c.police.tuning.arrest = false; c.wanted.setStars(2); });
    let got = false;
    for (let i = 0; i < 40 && !got; i++) { await step(60); got = await p.evaluate(() => { __city.wanted.setStars(2); return __city.police.officers().length > 0; }); }
    ok(got, 'a police car has pulled up');
    await p.evaluate(() => { const c = __city, g = c.police.officers()[0], q = g.crew.p; for (const o of c.police.officers()) c.gameplay.combat.hurt(o, 999, o.x + 1, o.z); window.__car = q; const h = q.heading; c.teleportTo(q.position.x - Math.cos(h) * -2.2, q.position.z - Math.sin(h) * 2.2, h); });
    await p.waitForTimeout(1500);
    const label = await p.evaluate(() => document.querySelector('.gp-prompt')?.textContent || [...document.querySelectorAll('[data-act="enter"]')].map((e) => e.textContent).join());
    ok(/police car/i.test(label), 'the prompt offers it: ' + label);
    await p.keyboard.press('KeyF');
    ok(await until(() => __city.controllerManager.activeMode === 'car' && /police/i.test(__city.controllerManager.entities.car.label || ''), null, 40000), 'F: driving the police car');
    ok(await p.evaluate(() => !window.__car.active && __city.wanted.stars >= 2), 'the one it was is gone, and they want it back');
    await p.waitForTimeout(1500); await p.screenshot({ path: OUT + '/st-take.jpg', type: 'jpeg', timeout: 60000 });
  }
  if (!PART || PART === 'blast') {
    const r = await p.evaluate(() => { const c = __city, P = c.controllerManager.entities.person.position, v = c.trafficSystem.cars.filter((q) => (q.edge || q.parked) && !q.isPolice && !q.driven).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
      const g = [3, 6, 14].map((d, i) => c.gameplay.combat.spawn({ x: v.x + d, z: v.z, weapon: 'pistol', hp: 100 }));
      const peds = c.trafficSystem.peds.filter((q) => q.placed && !q.dead).slice(0, 2); peds.forEach((q, i) => { q.x = v.x - 3; q.z = v.z + i * 2; });
      c.gameplay.health = 100; c.controllerManager.entities.person.position.x = v.x; c.controllerManager.entities.person.position.z = v.z + 3.5;
      c.gameplay.hurtCar('traffic', v, 0, true);
      return { hp: g.map((q) => q.hp), dead: g.map((q) => q.dead), peds: peds.map((q) => q.dead), me: c.gameplay.health }; });
    console.log(JSON.stringify(r));
    ok(r.dead[0] && r.dead[1] && !r.dead[2], 'a car blowing up kills at 3 and 6 m, not at 14');
    ok(r.peds.every(Boolean), 'and people walking by'); ok(r.me <= 0 || r.me < 5, 'and the player beside it');
  }
  if (!PART || PART === 'idle') {
    await p.evaluate(() => { __city.wanted.reset(); __city.idleView.idle = 14; });
    ok(await until(() => __city.idleView.phase === 'up', null, 40000), 'standing still: up over the city');
    await p.waitForTimeout(2500); await p.screenshot({ path: OUT + '/st-idle.jpg', type: 'jpeg', timeout: 60000 });
    const h = await p.evaluate(() => __city.cameraSystem.camera.position.y); ok(h > 300, 'camera height ' + Math.round(h));
    await p.keyboard.down('KeyW'); ok(await until(() => __city.idleView.phase === 'down', null, 20000), 'moving: on the way down');
    await p.screenshot({ path: OUT + '/st-down.jpg', type: 'jpeg', timeout: 60000 });
    ok(await until(() => __city.idleView.phase === 'off', null, 40000), 'and back'); await p.keyboard.up('KeyW');
    const d = await p.evaluate(() => { const c = __city.cameraSystem.camera.position, q = __city.controllerManager.entities.person.position; return Math.hypot(c.x - q.x, c.y - q.y, c.z - q.z); }); ok(d < 12, 'behind him again: ' + d.toFixed(1) + ' m');
    ok(await p.evaluate(() => !document.querySelector('.idle-hide')), 'the HUD is back');
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

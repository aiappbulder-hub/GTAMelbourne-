// tools/melbourne/test-police-heli.cjs: the police helicopter (js/police-heli.js, js/police-dispatch.js).
// Serve the repo root on port 8765, then: node tools/melbourne/test-police-heli.cjs  (SHOTS=dir for screenshots)
//  1. the dispatch table: cars/roadblocks/heli per star, caps by tier
//  2. 2 stars: no heli; 3 stars or more: it spawns and settles about 22 m over you (higher over tall roofs) (lower while SWAT ropes down)
//  3. it counts as a sighter: alone in the open, you stay 'active' (never 'searching'); in a tunnel (below ground) it can't see you
//  4. a searchlight at night; screenshots
//  5. stars clear: it flies off and despawns
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/048249807203/scratchpad';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 500 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) {
      sessionStorage.setItem('s', '1');
      localStorage.clear();
      localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 5000, progress: 3, flags: {} }));
    }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 120) + ' @ ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&story&police=1', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.wanted && __city.policeHeli, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { __city.selectMode('car'); });
  await p.waitForTimeout(2000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(8000);
  const step = (secs) => p.evaluate((secs) => { for (let i = 0; i < secs * 20; i++) { __city.wanted.update(0.05); __city.policeHeli.update(0.05); } }, secs);
  const H = () => p.evaluate(() => ({ h: __city.policeHeli.debug(), w: __city.wanted.debug() }));

  const mod = await p.evaluate(async () => { const m = await import('./js/police-dispatch.js'); return [0, 1, 2, 3, 4, 5].map((s) => m.dispatchFor(s, 'high', false)).concat([m.dispatchFor(5, 'low', true), m.dispatchFor(4, 'medium', false)]); });
  log('dispatch', JSON.stringify(mod.map((r) => [r.cars, r.roadblocks, r.crews, r.heli])));
  ok(mod.slice(0, 6).map((r) => r.cars).join() === '0,1,2,3,4,4', 'chase cars per star 0,1,2,3,4,4');
  ok(mod.slice(0, 6).map((r) => r.heli).join() === '0,0,0,1,1,1' && mod[6].heli === 1 && mod[6].roadblocks === 1 && mod[6].officersPerBlock === 1, 'heli from 3 stars, on Low+phone too; there 1 roadblock, 1 officer');

  await p.evaluate(() => { __city.wanted.tuning.spawnBack = [40, 60]; __city.wanted.setStars(2); });
  await step(2);
  ok(!(await H()).h.present, '2 stars: no helicopter');
  await p.evaluate(() => __city.wanted.alarm(5));
  await step(1);
  let r = await H();
  ok(r.h.present, '5 stars: the helicopter spawns ' + JSON.stringify(r.h));
  // keep the player where he is (parked on Bourke St), let it settle; the cars are far enough not to matter: jump to St Kilda where no unit is
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); e.position.x = -701; e.position.z = 4960; e.speed = 0; __city.policeHeli.position.set(-701 + 150, 150, 4960 + 100); });
  await step(25);
  r = await H();
  log('hover', JSON.stringify(r.h), r.w.state);
  ok(r.h.dist < 90 && r.h.alt > 10 && r.h.alt < 55, `hovers near the player (${r.h.dist} m away, ${r.h.alt} m up)`);
  ok(r.h.sees && r.w.state === 'active' && !r.w.circle, 'it sees you alone in the open: still active, no search circle (' + r.w.state + ')');
  await step(12);
  r = await H();
  ok(r.w.state === 'active', 'still active 12 s later: it counts as a police sighter (' + r.w.state + ')');
  // underground: it cannot see you (the whole check runs inside one evaluate: the game's own loop would put the car back on the ground)
  const under = (secs) => p.evaluate((secs) => {
    const e = __city.controllerManager.getActiveEntity(), y0 = e.position.y;
    for (let i = 0; i < secs * 20; i++) { e.position.y = y0 - 12; __city.wanted.update(0.05); __city.policeHeli.update(0.05); }
    const d = { w: __city.wanted.debug(), h: __city.policeHeli.debug() };
    e.position.y = y0;
    return d;
  }, secs);
  r = await under(5);
  ok(r.w.state === 'searching', 'player below the ground (a tunnel): the heli loses him and the search starts (' + r.w.state + ')');
  r = await under(10);
  const c = r.w.circle;
  ok(c && Math.hypot(r.h.x - c.x, r.h.z - c.z) < c.r + 40, `searching: it circles the search area (${c ? Math.hypot(r.h.x - c.x, r.h.z - c.z).toFixed(0) : '?'} m from its centre, r ${c && c.r.toFixed(0)}), present ${r.h.present}`);
  await step(3);

  // night + light + pictures: put the aircraft close in front of the player
  await p.evaluate(() => { __city.wanted.alarm(5); __city.teleportTo(-700, -219, 0); document.querySelector('[data-time="midnight"]')?.click(); });
  await p.waitForTimeout(25000);
  await p.evaluate(() => {
    const e = __city.controllerManager.getActiveEntity(), H = __city.policeHeli;
    H.tuning.altitude = 9; H.tuning.orbitRadius = 4; H.tuning.speed = 60;
    e.heading = 0; e.speed = 0;
    H.position.set(e.position.x - 9, e.position.y + 3.5, e.position.z + 26);
  });
  await step(4);
  r = await H();
  ok(r.h.light, 'at night the searchlight is on ' + JSON.stringify(r.h));
  for (let i = 0; i < 6; i++) { await step(0.5); await p.waitForTimeout(250); }
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); __city.policeHeli.position.set(e.position.x - 9, e.position.y + 3.5, e.position.z + 26); __city.policeHeli.tuning.speed = 0; }); await step(0.1);
  await p.screenshot({ path: SHOTS + '/heli-night.png' });
  await p.evaluate(() => document.querySelector('[data-time="midday"]')?.click());
  await p.waitForTimeout(3000);
  await step(1);
  await p.screenshot({ path: SHOTS + '/heli-day.png' });
  const lightDay = (await H()).h.light;
  ok(!lightDay, 'by day: no searchlight');

  // clear: it leaves and goes
  await p.evaluate(() => { __city.policeHeli.tuning.leaveSeconds = 5; __city.wanted.reset(); });
  await step(1);
  r = await H();
  ok(r.h.leaving, 'stars cleared: it flies off');
  await step(7);
  r = await H();
  ok(!r.h.present && !(await p.evaluate(() => __city.policeHeli.root.visible)), 'then it is gone (despawned)');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

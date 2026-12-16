// tools/melbourne/test-police-search.cjs: the searching state, the search circle, roadblocks and spike strips.
// Serve the repo root on port 8765, then: node tools/melbourne/test-police-search.cjs  (SHOTS=dir for screenshots)
//  1. force stars, break line of sight: active -> searching, a circle on the last-seen spot that grows; seen again -> active
//  2. unseen long enough: the level clears
//  3. a roadblock ahead at 3+ stars; driving over its strip pops the tyres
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
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=1', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.wanted && __city.gameplay && __city.police, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { document.querySelector('[data-mode="car"]').click(); });
  await p.waitForTimeout(2000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(20000);
  // drive east along Bourke St by hand at 20 Hz
  const drive = (secs, stepFn) => p.evaluate(({ secs }) => {
    const W = __city.wanted, e = __city.controllerManager.getActiveEntity();
    for (let i = 0; i < secs * 20; i++) {
      let x = e.position.x + 14 * 0.05; if (x > 350) x = -700;
      e.position.x = x; e.position.z = -219; e.heading = Math.PI / 2; e.speed = 14;
      W.update(0.05); __city.police.update(0.05);
    }
  }, { secs });
  await p.evaluate(() => { const W = __city.wanted; W.tuning.spawnBack = [40, 60]; W.setStars(4); });
  for (let k = 0; k < 60 && !(await p.evaluate(() => __city.wanted.units.some((u) => u.p.root && u.p.active) && __city.wanted.state === 'active')); k++) { await drive(1); await p.waitForTimeout(150); }
  await drive(2);
  let d = await p.evaluate(() => __city.wanted.debug());
  log('chase', JSON.stringify({ state: d.state, units: d.units, nearest: d.nearest }));
  ok(d.units >= 1 && d.state === 'active', 'units chase you and see you');
  // break line of sight: the player jumps to St Kilda, far from every unit
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); e.position.x = -701; e.position.z = 4960; e.speed = 0; });
  const step = (secs) => p.evaluate((secs) => { for (let i = 0; i < secs * 20; i++) __city.wanted.update(0.05); }, secs);
  await step(1.5);
  d = await p.evaluate(() => __city.wanted.debug());
  ok(d.state === 'active', 'out of sight for 1.5 s: still active (' + d.state + ')');
  await step(3);
  d = await p.evaluate(() => __city.wanted.debug());
  ok(d.state === 'searching' && d.circle, 'out of sight for 4.5 s: searching with a circle ' + JSON.stringify(d.circle));
  const r0 = d.circle.r;
  await step(5);
  d = await p.evaluate(() => __city.wanted.debug());
  ok(d.circle && d.circle.r > r0, `the circle grows (${r0.toFixed(0)} -> ${d.circle && d.circle.r.toFixed(0)} m)`);
  ok(d.stars >= 3, 'still wanted while searching');
  const hudSearch = await p.evaluate(() => document.querySelector('.gm-wanted').classList.contains('search'));
  ok(hudSearch, 'the HUD stars flash while searching');
  // the units drive to the circle on the roads: let them run, then look at the minimap
  await step(10);
  await p.waitForTimeout(500);
  // (for the picture: stand just outside the circle's edge on the road, so the ring shows on the radar)
  await p.evaluate(() => { const c = __city.wanted.searchCircle(), e = __city.controllerManager.getActiveEntity(); if (c) { e.position.x = c.x + c.r * 0.9; e.position.z = c.z; e.heading = -Math.PI / 2; } });
  await p.waitForTimeout(1500);
  log('picture state', JSON.stringify(await p.evaluate(() => { const d = __city.wanted.debug(); return { s: d.state, c: d.circle }; })));
  await p.screenshot({ path: SHOTS + '/police-search-minimap.png', clip: { x: 0, y: 60, width: 400, height: 300 } });
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); e.position.x = -701; e.position.z = 4960; });
  const mm = await p.evaluate(() => __city.wanted.units.map((u) => ({ s: u.p.searching, t: u.p.trailCount })));
  log('units searching', JSON.stringify(mm), JSON.stringify(await p.evaluate(() => __city.wanted.debug())).slice(0, 500));
  ok(mm.length === 0 || mm.every((u) => u.s), 'every unit is in search mode');
  // seen again: put the player on a unit
  const pos = await p.evaluate(() => { const u = __city.wanted.units.find((q) => q.p.root); return u ? { x: u.p.position.x, z: u.p.position.z } : null; });
  if (pos) {
    await p.evaluate((q) => { const e = __city.controllerManager.getActiveEntity(); e.position.x = q.x + 8; e.position.z = q.z; }, pos);
    await step(1);
    d = await p.evaluate(() => __city.wanted.debug());
    ok(d.state === 'active' && !d.circle, 'seen again: back to active');
    await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity(); e.position.x = -701; e.position.z = 4960; });
  } else log('SKIP seen again: no unit model loaded');
  // escape: stay unseen, the wanted level clears
  await step(5);
  let t = 0;
  while (t < 200 && (await p.evaluate(() => __city.wanted.stars)) > 0) { await step(5); t += 5; }
  d = await p.evaluate(() => __city.wanted.debug());
  ok(d.stars === 0 && d.state === 'none', `unseen long enough: the level clears (${t + 5} s more)`);
  // 3. roadblock
  if (await p.evaluate(() => !!__city.roadblocks)) {
    await p.evaluate(() => { __city.teleportTo(-700, -219, Math.PI / 2); });
    await p.waitForTimeout(8000);
    await p.evaluate(() => { __city.wanted.setStars(4); });
    const rb = await p.evaluate(() => __city.roadblocks.force());
    log('roadblock', JSON.stringify(rb));
    ok(!!rb, 'a roadblock was placed on the road ahead');
    if (rb) {
      await p.waitForTimeout(6000);
      await p.evaluate((rb) => { const e = __city.controllerManager.getActiveEntity(); e.position.x = rb.stripX - rb.dx * 25; e.position.z = rb.stripZ - rb.dz * 25; e.heading = Math.atan2(rb.dx, rb.dz); e.speed = 16; }, rb);
      await p.waitForTimeout(500);
      await p.screenshot({ path: SHOTS + '/police-roadblock.png' });
      const flat0 = await p.evaluate(() => !!__city.controllerManager.entities.car.flat);
      await p.evaluate((rb) => { const e = __city.controllerManager.getActiveEntity(); for (let i = 0; i < 100; i++) { e.position.x += rb.dx * 0.5; e.position.z += rb.dz * 0.5; e.speed = 16; __city.roadblocks.update(0.03); if (__city.controllerManager.entities.car.flat) break; } }, rb);
      const flat1 = await p.evaluate(() => !!__city.controllerManager.entities.car.flat);
      ok(!flat0 && flat1, 'driving over the strip pops the tyres');
      await p.screenshot({ path: SHOTS + '/police-spikes.png' });
    }
  } else log('SKIP roadblocks: not built yet');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

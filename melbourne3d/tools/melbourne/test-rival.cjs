// tools/melbourne/test-rival.cjs: the rival (js/rival.js). Serve the repo root on port 8765 (or preload
// tools/melbourne/disk-hook.cjs), then: node tools/melbourne/test-rival.cjs
//  1. driving east along Bourke St, spawnNow() brings Snake in behind on the route; he closes in while the player drives
//  2. the player stops: he pulls up and gets out with a gun (a gunman in js/combat.js)
//  3. he is shot down: the reward is paid and he is gone; the frame time with him about is measured
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 360, height: 230 } });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) {
      sessionStorage.setItem('s', '1');
      localStorage.clear();
      localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 5000, progress: 3, flags: {} }));
    }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 80) + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' | ')));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=0', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.rival && __city.gameplay, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { document.querySelector('[data-mode="car"]').click(); });
  await p.waitForTimeout(2000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(15000);
  // drive east at 14 m/s for `secs` seconds (20 Hz steps of the rival only), recording his distance
  const drive = (secs, speed) => p.evaluate(({ secs, speed }) => {
    const R = __city.rival, e = __city.controllerManager.getActiveEntity(), ds = [];
    for (let i = 0; i < secs * 20; i++) {
      e.position.x += speed * 0.05; e.position.z = -219; e.heading = Math.PI / 2; e.speed = speed;
      R.update(0.05);
      if (i % 20 === 19) ds.push(R.debug().dist);
    }
    return { ds, d: R.debug() };
  }, { secs, speed });
  await drive(12, 14); // a route to follow
  const spawned = await p.evaluate(() => __city.rival.spawnNow());
  ok(spawned, 'spawnNow brings Snake in on the route behind');
  await p.waitForTimeout(4000); // his car's model loads
  const r1 = await drive(25, 9);
  log('hunt', JSON.stringify(r1).slice(0, 600));
  const start = r1.ds.find((d) => d != null), least = Math.min(...r1.ds.filter((d) => d != null));
  ok(r1.d.phase === 'hunt' || r1.d.phase === 'fight', `he is after the player (${r1.d.phase})`);
  ok(least < start - 40 || least < 30, `he closes in: from ${start} m to ${least} m`);
  // stop: he pulls up and gets out
  const r2 = await drive(12, 0);
  log('stopped', JSON.stringify(r2.d));
  ok(r2.d.phase === 'fight' && r2.d.gunman && !r2.d.gunman.dead, 'stopped: he gets out with a gun');
  // the frame time with him and his gunman about (rendering included)
  const ft = await p.evaluate(() => new Promise((res) => { const t = []; let last = performance.now(); const f = () => { const n = performance.now(); t.push(n - last); last = n; if (t.length < 60) requestAnimationFrame(f); else res(t.slice(5).reduce((a, c) => a + c, 0) / 55); }; requestAnimationFrame(f); }));
  const cost = await p.evaluate(() => { const R = __city.rival, t0 = performance.now(); for (let i = 0; i < 200; i++) R.update(0.0005); return (performance.now() - t0) / 200; });
  log('frame ms (software renderer)', ft.toFixed(1), '| rival update ms', cost.toFixed(3));
  ok(cost < 0.5, `his update costs ${cost.toFixed(3)} ms a frame`);
  // shoot him down
  const r3 = await p.evaluate(() => {
    const R = __city.rival, C = __city.gameplay.combat, before = __city.missions?.money ?? null;
    const g = C.list.find((q) => !q.dead && q.alert);
    if (g) C.hurt(g, 999, g.x + 5, g.z);
    for (let i = 0; i < 10; i++) R.update(0.05);
    return { phase: R.phase, before, after: __city.missions?.money ?? null };
  });
  log('shot', JSON.stringify(r3));
  ok(r3.phase === 'after' && (r3.before == null || r3.after - r3.before === 400), 'shot down: $400 paid, he is done');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

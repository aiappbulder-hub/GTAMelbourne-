// tools/melbourne/test-police-spacing.cjs: police cars in a chase keep apart (js/pursuit.js LIVE, js/wanted.js spawnUnit).
// Serve the repo root on port 8765, then: node tools/melbourne/test-police-spacing.cjs
//  - at three and four stars, several units chase a car driving east along Bourke St; no two ever sit on top of each other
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
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=1', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.wanted && __city.gameplay, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => { document.querySelector('[data-mode="car"]').click(); });
  await p.waitForTimeout(2000);
  await p.evaluate(() => __city.teleportTo(-700, -219, Math.PI / 2));
  await p.waitForTimeout(20000);
  // drive east along Bourke St by hand, stepping the chase at 20 Hz; a route first, then the units
  const run = (stars, secs) => p.evaluate(({ stars, secs }) => {
    const W = __city.wanted, e = __city.controllerManager.getActiveEntity();
    W.tuning.spawnBack = [40, 60];
    W.setStars(stars);
    let worst = Infinity, maxUnits = 0, x = e.position.x;
    for (let i = 0; i < secs * 20; i++) {
      x += 14 * 0.05; if (x > 400) x = -700;
      e.position.x = x; e.position.z = -219; e.heading = Math.PI / 2; e.speed = 14;
      W.update(0.05);
      const U = W.debug().pos; maxUnits = Math.max(maxUnits, U.length);
      if (i > 200) for (let a = 0; a < U.length; a++) for (let c = a + 1; c < U.length; c++) worst = Math.min(worst, Math.hypot(U[a][0] - U[c][0], U[a][1] - U[c][1]));
    }
    return { worst: +worst.toFixed(1), maxUnits, info: W.debug().info };
  }, { stars, secs });
  for (const s of [3, 4]) {
    const r = await run(s, 60);
    log(s, 'stars', JSON.stringify(r).slice(0, 400));
    ok(r.maxUnits >= 2, `${s} stars: ${r.maxUnits} units chasing`);
    ok(r.worst >= 3.5, `${s} stars: the closest two police cars ever got is ${r.worst} m (not on top of each other)`);
  }
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1000, height: 600 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8952}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.streetRace && __city.gameplay && __city.gameplay.carDrives, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => document.querySelector('[data-mode=car]').click()); await p.waitForTimeout(1500);
  const r0 = await p.evaluate(() => __city.streetRace.start(0));
  console.log('start', r0);
  await p.waitForTimeout(1500);
  let d = await p.evaluate(() => __city.streetRace.debug());
  ok(d.state === 'countdown', 'countdown ' + JSON.stringify(d).slice(0, 200));
  await p.waitForFunction(() => __city.streetRace.debug().state === 'racing', null, { timeout: 120000 }).catch(() => {});
  d = await p.evaluate(() => __city.streetRace.debug());
  ok(d.state === 'racing', 'racing');
  await p.waitForTimeout(15000);
  const d2 = await p.evaluate(() => __city.streetRace.debug());
  ok(d2.rivals.some((r, i) => r.s > d.rivals[i].s + 2), 'AI cars move (wall-clock, slow software GL): ' + JSON.stringify(d2.rivals));
  await p.screenshot({ path: '/tmp/street-race.png' });
  // teleport through checkpoints
  const n = d2.cps;
  for (let k = 0; k < n; k++) {
    const cp = (await p.evaluate(() => __city.streetRace.debug())).cp;
    if (!cp) break;
    await p.evaluate((c) => __city.teleportTo(c.x, c.z, 0), cp);
    await p.waitForTimeout(1500);
  }
  const d3 = await p.evaluate(() => __city.streetRace.debug());
  console.log('after', JSON.stringify(d3).slice(0, 300));
  ok(d3.state === 'done' || d3.nextCp >= n, 'all checkpoints advance');
  console.log('errors', errs);
  await b.close();
})();

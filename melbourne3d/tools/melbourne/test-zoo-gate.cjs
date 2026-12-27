// tools/melbourne/test-zoo-gate.cjs: a player can find the zoo and get in. Near the top of the menu's places, found by the map search, and from where
// the menu puts them, straight ahead goes in through the gate on foot and by car. Serve the repo root (PORT, default 8765). OUT= for pictures.
const { chromium } = require('playwright'); const D = process.env.OUT || '/tmp';
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 720, height: 405 } }), bad = [], ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  p.on('pageerror', (e) => bad.push(e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 100000 });
  await p.waitForFunction(() => window.__city?.missions && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 150000, polling: 500 });
  ok((await p.evaluate(() => [...document.querySelectorAll('[data-teleport]')].findIndex((e) => e.dataset.teleport === 'zoo'))) < 3, 'near the top of the places (after the airport and the balloon)');
  const at = () => p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position; return [+e.x.toFixed(1), +e.z.toFixed(1)]; });
  for (const mode of ['car', 'person']) {
    await p.evaluate((m) => __city.selectMode(m), mode); await p.click('#btn-teleport'); if (!(await p.evaluate(() => document.querySelector('[data-fold=places]').open))) await p.click('[data-fold=places] summary'); await p.locator('[data-teleport=zoo]').click(); await p.waitForTimeout(3000);
    const from = await at(); await p.screenshot({ path: `${D}/zoo-${mode}.jpg`, type: 'jpeg' });
    await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.down('w'); if (mode === 'person') await p.keyboard.down('Shift');
    const path = []; let inside = false;
    for (let i = 0; i < 40 && !inside; i++) { await p.waitForTimeout(1500); const q = await at(); path.push(q); inside = q[1] < -3548; }
    await p.keyboard.up('w'); await p.keyboard.up('Shift'); await p.screenshot({ path: `${D}/zoo-${mode}-in.jpg`, type: 'jpeg' });
    ok(inside, `${mode}: straight in from ${from} to ${path.at(-1)} (${path.length} looks)`); if (!inside) console.log(JSON.stringify(path));
  }
  await p.keyboard.press('m'); await p.waitForTimeout(800); await p.fill('#fullmap-search', 'zoo'); await p.waitForTimeout(1500);
  const v = await p.evaluate(() => [__city.map.viewCenterX, __city.map.viewCenterZ]); ok(Math.abs(v[1] + 3522) < 5, `the map search finds it ${v}`); await p.screenshot({ path: `${D}/zoo-map.jpg`, type: 'jpeg' });
  ok(!bad.length, 'no page errors ' + JSON.stringify(bad)); await b.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });

// tools/melbourne/test-skyline-fx.cjs: the driving effects of js/skyline-fx.js on the Mustang: tyre smoke in a handbrake slide,
// rain spray on a wet road, backfire pops on lift-off, nitro flames, sparks on a collision, nothing when out of the car,
// no console errors. Serve the repo root, then: PORT=8777 SHOTDIR=/path node melbourne3d/tools/melbourne/test-skyline-fx.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  await require('./disk-route.cjs')(ctx, process.env.PORT || 8777);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => { errs.push(e.message.slice(0, 200)); if (process.env.V) console.log('[pageerror]', e.message.slice(0, 300)); });
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); if (process.env.V) console.log('[page]', m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?webgl&quality=${process.env.Q || 'high'}&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.spawnMustang, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = (n) => process.env.SHOTDIR && p.screenshot({ path: `${process.env.SHOTDIR}/fx-${n}.png` });
  await p.evaluate(() => document.querySelector('[data-mode=car]').click());
  await p.waitForTimeout(1000);
  for (let i = 0; i < 4; i++) {
    if (await p.evaluate(() => __city.controllerManager.entities.car.label?.includes('Mustang'))) break;
    await p.evaluate(() => __city.gameplay.cycleCar());
    await p.waitForTimeout(2500);
  }
  ok(await p.evaluate(() => __city.controllerManager.entities.car.label?.includes('Mustang')), 'in the Mustang');
  const fxCount = () => p.evaluate(() => __city.gameplay.skyFx.count);
  const step = (keys, steps, extra) => p.evaluate(({ keys, steps, extra }) => {
    const cm = __city.controllerManager, g = __city.gameplay;
    Object.assign(cm.keys, { forward: false, backward: false, left: false, right: false, up: false, nitro: false, sprint: false }, keys);
    return new Promise((res) => { let i = 0, peak = 0; const go = () => { for (let k = 0; k < 6 && i < steps; k++, i++) { cm.updateCar(1 / 60); g.update(1 / 60); __city.cameraSystem.update(1 / 60, performance.now() / 1000); peak = Math.max(peak, g.skyFx.count); if (extra) extra(cm, g); } if (i < steps) setTimeout(go, 5); else res(peak); }; go(); });
  }, { keys, steps, extra: null });
  await p.evaluate(() => { __city.controllerManager.resolveHorizontalCollision = () => {}; });
  await step({ forward: true }, 420);
  // handbrake slide: smoke
  let peak = await step({ forward: true, left: true, up: true }, 50);
  const s1 = await p.evaluate(() => ({ live: __city.gameplay.skyFx.haze.live, mesh: __city.gameplay.skyFx.haze.mesh.visible }));
  console.log('slide', peak, JSON.stringify(s1));
  ok(s1.live > 5 && s1.mesh, 'tyre smoke while sliding: ' + s1.live);
  await shot('smoke');
  // nitro
  await step({ forward: true }, 120);
  peak = await step({ forward: true, nitro: true }, 40);
  const nf = await p.evaluate(() => ({ glow: __city.gameplay.skyFx.glow.live, cones: __city.controllerManager._nitroFx.group.visible, act: __city.controllerManager.entities.car.nitroActive }));
  console.log('nitro', JSON.stringify(nf));
  ok(nf.act && nf.glow > 10 && !nf.cones, 'nitro flames from the pool, cones hidden: ' + nf.glow);
  await shot('flames');
  // lift-off backfire
  await step({ forward: true }, 300);
  peak = await step({}, 40);
  ok(peak > 0, 'lift-off pops: peak ' + peak);
  await shot('pops');
  // wet spray
  await p.evaluate(() => { window.__roadWet = 0; });
  const spray = await p.evaluate(async () => { const m = await import('/melbourne3d/js/vehicle-specs.js'); m.roadState.wet = 1; return true; });
  await step({ forward: true }, 400);
  const sp = await step({ forward: true }, 60);
  ok(sp > 5, 'rain spray on a wet road: peak ' + sp);
  await shot('spray');
  await p.evaluate(async () => { (await import('/melbourne3d/js/vehicle-specs.js')).roadState.wet = 0; });
  // sparks on a collision
  const sc = await p.evaluate(() => { const c = __city.controllerManager.entities.car, g = __city.gameplay; g.fxCollision({ a: c, b: {}, x: c.position.x, y: 0.6, z: c.position.z, nx: 1, nz: 0, speed: 15 }); g.update(1 / 60); return g.skyFx.glow.live; });
  ok(sc > 10, 'sparks on a collision: ' + sc);
  await p.waitForTimeout(100);
  await shot('sparks');
  // out of the car: nothing
  await p.evaluate(() => __city.gameplay.leaveCarNow());
  await step({}, 120).catch(() => {});
  await p.waitForTimeout(500);
  ok((await fxCount()) === 0, 'nothing when not driving: ' + (await fxCount()));
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();

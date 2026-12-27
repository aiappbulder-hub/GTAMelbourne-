// tools/melbourne/test-new-vehicles.cjs: the second batch of Earth Online vehicles (js/eo-cars.js). Each is placed, entered,
// driven forward a few seconds and left; checks no page errors, and takes daylight shots of the emergency vehicles and the exotic.
// Serve the repo root (python3 -m http.server 8765), then: [OUT=/dir] node melbourne3d/tools/melbourne/test-new-vehicles.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/730792368869/scratchpad/veh';
fs.mkdirSync(OUT, { recursive: true });
const IDS = (process.env.IDS || 'eo-coupe,eo-exoticCoupe,eo-sedanSport,eo-fullSizeSuv,eo-minivan,eo-patrolSuv,eo-cityBus,eo-policeUte,eo-ambulance,eo-fireTruck').split(',');
const SHOTS = { 'eo-ambulance': 'ambulance', 'eo-fireTruck': 'firetruck', 'eo-policeUte': 'policeute', 'eo-exoticCoupe': 'exotic' };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.trafficSystem && __city.gameplay.carDrives, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  try { await p.getByText(/^\s*Midday\s*$/i).first().click({ timeout: 3000, force: true }); } catch (e) { await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /midday/i.test(x.textContent + x.id + x.dataset.preset)); b?.click(); }); }
  ok(await p.evaluate((ids) => ids.every((i) => i in __city.gameplay.carDrives()), IDS), 'all ten are in the car list');
  for (const id of IDS) {
    // a clear spot on Flinders St near the free-roam start, the player on foot beside it
    await p.evaluate(() => { __city.gameplay.leaveCarNow(); });
    const pos = await p.evaluate(async (id) => {
      const g = __city.gameplay, cm = __city.controllerManager, s = __city.mustangSpot, x = s.x + 40, z = s.z, h = s.heading;
      await g.placeCar(id, x, z, h);
      cm.placePerson(x - Math.cos(h) * 2.4, cm.getGroundHeight(x, z, 'person'), z + Math.sin(h) * 2.4, h); __city.cameraSystem.resetForTeleport?.();
      return { x, z, h };
    }, id);
    await p.waitForTimeout(1200);
    for (let k = 0; k < 3 && (await p.evaluate(() => __city.controllerManager.activeMode !== 'car')); k++) {
      await p.evaluate(() => __city.gameplay.tryEnter());
      await p.waitForFunction(() => __city.controllerManager.activeMode === 'car', null, { timeout: 20000 }).catch(() => {});
    }
    const inCar = await p.evaluate(() => __city.controllerManager.activeMode === 'car');
    ok(inCar, `${id}: got in`);
    const p0 = await p.evaluate(() => { const c = __city.controllerManager.entities.car.position; return { x: c.x, z: c.z }; });
    await p.keyboard.down('KeyW');
    for (let k = 0; k < 40; k++) { await p.waitForTimeout(1000); const q = await p.evaluate(() => __city.controllerManager.entities.car.position); if (Math.hypot(q.x - p0.x, q.z - p0.z) > 25) break; }
    await p.keyboard.up('KeyW');
    const p1 = await p.evaluate(() => { const c = __city.controllerManager.entities.car.position; return { x: c.x, z: c.z }; });
    const d = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    ok(d > 3, `${id}: drove forward ${d.toFixed(1)} m`);
    await p.evaluate(() => __city.gameplay.leaveCarNow());
    ok(await p.evaluate(() => __city.controllerManager.activeMode !== 'car'), `${id}: got out`);
  }
  // daylight shots: the car parked broadside 9 m ahead of the player on foot, so its flank fills the view
  await p.evaluate(() => { document.querySelectorAll('#hud,.hud').forEach((e) => (e.style.visibility = 'hidden')); });
  for (const [id, name] of Object.entries(SHOTS)) {
    await p.evaluate(async (id) => {
      const g = __city.gameplay, cm = __city.controllerManager, s = __city.mustangSpot, h = s.heading, px = s.x + 40, pz = s.z;
      g.leaveCarNow();
      await g.placeCar(id, px + Math.sin(h) * 9, pz + Math.cos(h) * 9, h + Math.PI / 2);
      cm.placePerson(px, cm.getGroundHeight(px, pz, 'person'), pz, h); __city.cameraSystem.resetForTeleport?.();
    }, id);
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `${OUT}/${name}.png` });
  }
  // traffic: the specials are loaded and drawn
  const t = await p.evaluate(() => { const c = __city.trafficSystem.cars; return { marked: c.filter((v) => v.spKind).length, loaded: c.filter((v) => v.sp).length, emergency: c.filter((v) => /ambulance|fire|police/i.test(v.spKind || '')).length }; });
  ok(t.marked > 5 && t.loaded === t.marked, `traffic specials marked ${t.marked}, loaded ${t.loaded}, emergency ${t.emergency}`);
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})();

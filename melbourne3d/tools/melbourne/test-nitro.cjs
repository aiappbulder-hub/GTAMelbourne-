// tools/melbourne/test-nitro.cjs: the player's car gets a speed boost from nitrous (js/nitro.js), the charge drains
// (about 5.5 s) and refills, addNitro() works, the HUD bar and flames show, and the page has no errors.
// Serve the repo root, then: PORT=8777 SHOT=/path/out.png node melbourne3d/tools/melbourne/test-nitro.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.gameplay.carDrives, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const r = await p.evaluate(() => {
    const cm = __city.controllerManager, c = cm.entities.car;
    cm.setMode('car');
    cm.resolveHorizontalCollision = () => {};
    const reset = () => { c.speed = 0; c.vx = c.vz = c.angularVel = c.steerAngle = 0; c.heading = 0; c.grassMix = 0; c.position.set(0, 0, 0); c.nitro = 1; c.nitroActive = false; };
    const run = (keys, secs) => { Object.assign(cm.keys, { forward: false, backward: false, left: false, right: false, up: false, nitro: false, sprint: false }, keys); let peak = 0; for (let t = 0; t < secs; t += 1 / 60) { cm.updateCar(1 / 60); c.position.set(0, 0, 0); peak = Math.max(peak, c.speed); } return peak; };
    const out = { top: c.drive?.speed };
    reset(); out.normal = run({ forward: 1 }, 40);
    reset(); const a = run({ forward: 1 }, 40); out.settled = a;
    reset(); run({ forward: 1 }, 40); c.nitro = 1; out.boosted = run({ forward: 1, nitro: true }, 5); out.afterBoostCharge = c.nitro; out.activeAfter5 = c.nitroActive;
    reset(); run({ forward: 1 }, 1); run({ forward: 1, sprint: true }, 1); out.drain1s = c.nitro; out.activeNow = c.nitroActive;
    reset(); c.nitro = 0.05; run({ forward: 1, nitro: true }, 0.2); out.lowStart = c.nitroActive;
    reset(); run({ nitro: true }, 0.3); out.noThrottle = c.nitroActive;
    reset(); c.nitro = 0; run({ forward: 1 }, 10); out.refill10s = c.nitro;
    reset(); c.nitro = 0.2; c.addNitro(0.3); out.add = c.nitro; c.addNitro(5); out.addClamp = c.nitro;
    out.hasState = typeof c.nitro === 'number' && typeof c.nitroActive === 'boolean';
    return out;
  });
  console.log(JSON.stringify(r));
  ok(r.boosted > r.normal * 1.15, `boosted peak ${r.boosted.toFixed(1)} m/s vs normal top ${r.normal.toFixed(1)}`);
  ok(r.afterBoostCharge < 0.1 && !r.activeAfter5 || r.afterBoostCharge <= 0.05, `charge drained (${r.afterBoostCharge.toFixed(2)})`);
  ok(Math.abs(r.drain1s - (1 - 1 / 5.5)) < 0.03, `1 s of nitro drains ${(1 - r.drain1s).toFixed(2)} (expect 0.18)`);
  ok(!r.lowStart && !r.noThrottle, 'will not start under 9% charge or without throttle');
  ok(r.refill10s > 0.1, `refills while driving (${r.refill10s.toFixed(2)} in 10 s)`);
  ok(Math.abs(r.add - 0.5) < 1e-6 && r.addClamp === 1 && r.hasState, 'addNitro adds and clamps');
  // the HUD, the camera kick and the flames in the real game loop (press Shift for real)
  await p.evaluate(() => { const c = __city.controllerManager.entities.car; c.speed = 30; c.nitro = 1; });
  await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
  await p.waitForTimeout(1800);
  const hud = await p.evaluate(() => ({ active: __city.controllerManager.entities.car.nitroActive, fov: __city.cameraSystem?.camera?.fov, hidden: document.getElementById('hud-nitro').hidden, fill: document.getElementById('hud-nitro-fill').style.transform, flames: !!__city.controllerManager._nitroFx?.group.visible }));
  console.log(JSON.stringify(hud));
  ok(hud.active && !hud.hidden && hud.flames, 'real key press: nitro active, HUD bar shown, flames visible');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.keyboard.up('ShiftLeft'); await p.keyboard.up('KeyW');
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();

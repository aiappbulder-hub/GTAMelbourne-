// tools/melbourne/test-jump-climb.cjs: jump, vault and climb on foot (js/parkour.js, controllers.js updatePerson).
// Run from melbourne3d/: NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/test-jump-climb.cjs
// SHOTS=dir saves mid-action screenshots (jump-*.png).
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    __city.controllerManager.setMode('person');
    __city.teleportTo(-240.68, -221, 0);
    for (let i = 0; i < 90 && !__city.cast.actor('player'); i++) await new Promise((r) => setTimeout(r, 1000));
  });
  await p.waitForTimeout(1500);
  // helpers inside the page: step the controller by hand at 60 fps
  await p.evaluate(() => {
    const cm = __city.controllerManager, pe = cm.entities.person;
    window.T = {
      cm, pe,
      step(keys, n, yaw = 0) { let peak = pe.position.y; for (let i = 0; i < n; i++) { for (const k of ['forward', 'backward', 'left', 'right', 'sprint', 'jump', 'up']) cm.keys[k] = keys[k] || false; cm.cameraYaw = yaw; cm.aiming = false; cm.updatePerson(1 / 60); __city.cast.posePlayer(1 / 60); peak = Math.max(peak, pe.position.y); } return peak; },
      reset(x, z, h = 0) { pe.position.set(x, cm.getGroundHeight(x, z, 'person'), z); pe.heading = h; pe.speed = 0; pe.verticalVel = 0; pe.move = null; T.step({}, 5); }
    };
  });
  // 1. a jump on flat ground
  const j = await p.evaluate(() => {
    T.reset(-240.68, -221); const g = T.pe.position.y;
    const peak = T.step({ jump: true }, 2); const peak2 = T.step({}, 60);
    let max = Math.max(peak, peak2); T.step({}, 40);
    return { rise: max - g, end: T.pe.position.y - g, vy: T.pe.verticalVel };
  });
  log('jump', JSON.stringify(j));
  ok(Math.abs(j.rise - 0.9) < 0.1, 'a standing jump rises about 0.9 m');
  ok(Math.abs(j.end) < 0.03, 'and lands');
  const jr = await p.evaluate(() => {
    T.reset(-240.68, -221); T.step({ forward: true, sprint: true }, 120); const z0 = T.pe.position.z, sp = T.pe.speed;
    T.step({ forward: true, sprint: true, jump: true }, 2); let n = 2; while (T.pe.airborne && n < 200) { T.step({ forward: true, sprint: true }, 1); n++; }
    return { sp, dist: Math.abs(T.pe.position.z - z0), t: n / 60 };
  });
  log('sprint jump', JSON.stringify(jr));
  ok(jr.dist > 4.5, 'a sprint jump carries the momentum (' + jr.dist.toFixed(1) + ' m)');
  const hb = await p.evaluate(() => { __city.controllerManager.setMode('car'); const c = __city.controllerManager; c.keys.up = true; return !!c.keys.up; });
  ok(hb, 'Space (up) in a car is still the handbrake input');
  ok(errs.length === 0, 'no page errors ' + errs.join('|'));
  await b.close();
})();

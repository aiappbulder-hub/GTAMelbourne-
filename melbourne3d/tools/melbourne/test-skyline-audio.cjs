// tools/melbourne/test-skyline-audio.cjs: the Skyline engine/pass-by audio (js/skyline-audio.js) starts for a car flagged
// audio:'skyline' and follows rpm/gear/slip, and a handbrake slide lays skid marks (js/skid-marks.js).
// Serve the repo root, then: PORT=8777 SHOT=/path/skids.png node melbourne3d/tools/melbourne/test-skyline-audio.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.gameplay.skyAudio, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.mouse.click(480, 270); // a gesture, so the audio context may run
  await p.evaluate(() => document.querySelector('[data-mode=car]').click());
  await p.waitForTimeout(1000);
  await p.evaluate(() => __city.gameplay.cycleCar());
  await p.waitForFunction(() => __city.gameplay.state.mode === 'car' && __city.controllerManager.entities.car.label?.includes('Clubbie'), null, { timeout: 120000 }).catch(() => {});
  const lab = await p.evaluate(() => __city.controllerManager.entities.car.label);
  ok(/Clubbie/.test(lab), 'in the sports car: ' + lab);
  // software GL runs ~1 fps, so step the simulation by hand (the game's own updateCar and gameplay.update)
  const step = (keys, steps) => p.evaluate(({ keys, steps }) => {
    const cm = __city.controllerManager, g = __city.gameplay;
    Object.assign(cm.keys, { forward: false, backward: false, left: false, right: false, up: false, nitro: false, sprint: false }, keys);
    return new Promise((res) => { let i = 0; const go = () => { for (let k = 0; k < 10 && i < steps; k++, i++) { cm.updateCar(1 / 60); g.update(1 / 60); const f = g.skyAudio.frame; window.__peak = Math.max(window.__peak || 0, f[34], f[4]); } if (i < steps) setTimeout(go, 5); else res(); }; go(); });
  }, { keys, steps });
  await p.evaluate(() => { __city.controllerManager.resolveHorizontalCollision = () => {}; });
  await step({ forward: true }, 600);
  await p.waitForTimeout(1500);
  const a = await p.evaluate(() => { const s = __city.gameplay.skyAudio, c = __city.controllerManager.entities.car; return { mode: s.mode, ready: s.ready, running: s.running, gain: s.gainValue, rpm: s.gear.rpm, gearN: s.gear.gear, f: Array.from(s.frame.slice(0, 6)), speed: c.speed, voice: c.skylineVoice, failed: s.failed }; });
  console.log(JSON.stringify(a));
  await step({ forward: true }, 600);
  const a2 = await p.evaluate(() => { const s = __city.gameplay.skyAudio; return { mode: s.mode, ready: s.ready, running: s.running, gain: s.gainValue, rpm: s.gear.rpm, gearN: s.gear.gear, f: Array.from(s.frame.slice(0, 6)), voice: __city.controllerManager.entities.car.skylineVoice }; });
  console.log(JSON.stringify(a2));
  ok(a2.ready && a2.running && a2.voice && a2.gain > 0.1, `audio graph live (${a2.mode}), gain ${a2.gain.toFixed(2)}`);
  ok(a2.rpm > 1500 && a2.f[1] > 0.5 && a2.f[2] > 5, `rpm ${a2.rpm | 0}, gear ${a2.gearN}, throttle ${a2.f[1].toFixed(2)}, speed ${a2.f[2].toFixed(1)}`);
  await p.evaluate(() => { window.__peak = 0; });
  await step({ forward: true, left: true, up: true }, 40);
  const sl = await p.evaluate(() => ({ f4: __city.gameplay.skyAudio.frame[4], f34: window.__peak, marks: __city.gameplay.skids.count, spd: __city.controllerManager.entities.car.speed }));
  console.log(JSON.stringify(sl));
  ok(sl.marks > 5, `skid marks laid: ${sl.marks}`);
  ok(sl.f34 > 0.1, `squeal drive input ${sl.f34.toFixed(2)}`);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await step({}, 5);
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close();
})();

// R4 "The Casino", from the walk-out film through the gunfight to the car (js/story/heat.js), then fail + retry and cleanup.
// Serve the repo root (python3 -m http.server 8102), then: node melbourne3d/tools/melbourne/test-casino-shootout.cjs [shots-dir]
// QUALITY=medium for a medium set.
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8102, SHOTS = process.argv[2] || null, Q = process.env.QUALITY || 'low';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  const errs = []; p.on('pageerror', (e) => { errs.push(e.message); log('PAGEERROR', e.message); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${Q}-${n}.png`, timeout: 120000 }); };
  await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?rat&webgl&quality=${Q}&nogovern&nointro&nofilm`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready, null, { timeout: 420000, polling: 500 });
  const until = (fn, ms = 120000, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 });
  await p.evaluate(async () => { window.__heat = await import('./js/story/heat.js'); const C = __city, M = C.missions; M.startNow(M.missions.findIndex((m) => m.id === 'R4')); });
  await until(() => __city.missions.debug().step >= 0 && !__city.missions.debug().blackout);
  await p.evaluate(() => { const M = __city.missions; M.debugGotoStep(M.steps.findIndex((s) => s.shots === window.__heat.FILM)); });
  // each film shot, near its end
  for (let k = 0; k < 4; k++) {
    await until((k) => __city.shots.active && __city.shots.shot >= k, 180000, k);
    await p.evaluate((k) => __city.shots.jump(k, [2.4, 1.6, 2.4, 1.5][k]), k);
    if (k === 2) await p.evaluate(() => { __city.shots.jump(2, 0.1); for (let i = 0; i < 23; i++) { __city.shots.update(0.1); __city.cast.tick(0.1); } }); // (software frames are too slow to get there)
    await p.waitForTimeout(k === 2 ? 7000 : 2500);
    await shot(`film${k + 1}`);
  }
  if (process.env.FILM_ONLY) { ok(!errs.length, 'no page errors'); return b.close(); }
  await until(() => !__city.shots.active && __city.missions.step?.text === 'Get to the car.', 180000);
  const d0 = await p.evaluate(() => window.__heat.debug());
  ok(d0.cars === 2 && d0.alive === 3 && d0.crew.length === 3, `the fight starts ${JSON.stringify(d0)}`);
  const fwd = (secs) => p.evaluate((secs) => { const C = __city; for (let t = 0; t < secs; t += 0.05) { C.missions.update(0.05, performance.now() / 1000 + t); C.gameplay.combat.update(0.05); C.cast.tick(0.05); } }, secs);
  const walk = (x, z) => p.evaluate(([x, z]) => { const C = __city, q = window.__heat.toWorld(x, z); C.controllerManager.placePerson(q.x, C.controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z, window.__heat.GETAWAY.heading); C.cameraSystem.resetForTeleport(); }, [x, z]);
  await p.waitForTimeout(5000); await shot('fight1');
  await walk(14, 8); await fwd(6); await p.waitForTimeout(4000); await shot('fight2-crew');
  await walk(30, 9); await fwd(6); await p.waitForTimeout(4000); await shot('fight3');
  const d1 = await p.evaluate(() => window.__heat.debug());
  ok(d1.wave === 3 && d1.crew.every((q) => q.x > 12), `waves came and the crew moved up ${JSON.stringify(d1)}`);
  // die: the job fails and comes back at the gunfight
  await p.evaluate(() => __city.gameplay.hurtPlayer(1e4));
  await until(() => !__city.missions.debug().mission, 180000);
  ok(await p.evaluate(() => !window.__heat.debug() && !__city.gameplay.combat.list.length && !__city.music?.hush), 'failed: officers, cruisers and hooks cleared');
  await until(() => __city.missions.step?.text === 'Get to the car.' && window.__heat.debug()?.cops === 3, 240000);
  ok(true, 'retry starts at the gunfight');
  await walk(49, 9); await fwd(3); await p.waitForTimeout(3000); await shot('fight4-car');
  await p.evaluate(() => __city.gameplay.tryEnter());
  await until(() => __city.controllerManager.activeMode === 'car' && /Lose them|police/i.test(__city.missions.step?.text || ''), 180000);
  ok(true, 'in the car: the evade step');
  await p.waitForTimeout(5000); await shot('car');
  await p.evaluate(() => { const M = __city.missions; M.skipMission(); });
  ok(await p.evaluate(() => !window.__heat.debug() && !__city.gameplay.combat.list.length), 'skip: everything cleared');
  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });

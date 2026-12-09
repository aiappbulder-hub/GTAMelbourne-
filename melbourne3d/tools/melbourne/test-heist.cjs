// tools/melbourne/test-heist.cjs: "The House Always Wins" (js/missions.js B5), the Crown Casino heist. Plays it through: the
// promenade meet, in through the doors, the baccarat table, the box behind the cashier's cage, the alarm, out through the
// doors, a car, losing the police car and the bag to the Quiet Room. Also looks at the Forma landmarks (js/forma-landmarks.js).
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-heist.cjs [shots-dir]
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const SHOTS = process.argv[2] || null;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const HEIST = 17;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: SHOTS ? { width: 960, height: 600 } : { width: 360, height: 230 } });
  await ctx.addInitScript((save) => {
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify(save)); }
  }, { version: 2, story: 2, money: 40000, progress: 17, flags: {} });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.casino, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const until = (fn, ms = 30000, arg) => p.waitForFunction(fn, arg, { timeout: ms * 10, polling: 250 });
  const dbg = () => p.evaluate(() => __city.missions.debug());
  const ff = (secs) => p.evaluate((secs) => { for (let t = 0; t < secs && __city.missions.debug().mission; t += 0.05) __city.missions.update(0.05, performance.now() / 1000 + t); }, secs);
  const step = (n) => until((n) => __city.missions.debug().step === n, 30000, n);
  const walkTo = (x, y, z, h) => p.evaluate(([x, y, z, h]) => { const cm = __city.controllerManager; cm.placePerson(x, y ?? cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); }, [x, y, z, h]);

  // --- the landmarks -------------------------------------------------------------------------------------------------
  const lm = await p.evaluate(() => ['star', 'statelibrary', 'townhall', 'southerncross', 'stpatricks'].map((id) => !!__city.scene.getObjectByName(`Forma_${id}`)));
  ok(lm.every(Boolean), `the five Forma landmarks are in the city ${JSON.stringify(lm)}`);
  if (SHOTS) {
    for (const [n, x, z, h] of [['lm-star', -2200, -1215, -Math.PI / 2], ['lm-library', -20, -637, Math.PI / 2], ['lm-townhall', -40, 20, Math.PI * 0.8],
      ['lm-southerncross', -1130, -60, -Math.PI / 2], ['lm-stpats', 900, -240, Math.PI / 2]]) {
      await p.evaluate(([x, z, h]) => { __city.gameplay.leaveCarNow(); __city.teleportTo(x, z, h); }, [x, z, h]);
      await p.waitForTimeout(9000); await shot(n);
    }
  }
  const w0 = await p.evaluate(() => __city.scene.getObjectByName('Forma_star').children[1].rotation.z);
  await p.waitForTimeout(3000);
  ok(w0 !== (await p.evaluate(() => __city.scene.getObjectByName('Forma_star').children[1].rotation.z)), 'the Melbourne Star turns');

  // --- the heist -------------------------------------------------------------------------------------------------------
  const P = await p.evaluate(() => __city.casino ? Object.fromEntries(Object.entries({ door: __city.casino.door })) : null);
  await p.evaluate((i) => { __city.gameplay.leaveCarNow(); __city.missions.startNow(i); }, HEIST);
  ok((await dbg()).mission === 'The House Always Wins', 'B5 The House Always Wins started');
  await walkTo(P.door.x + Math.sin(P.door.heading) * 9, null, P.door.z + Math.cos(P.door.heading) * 9, P.door.heading);
  await until(() => __city.missions.debug().inCut, 60000);
  await shot('h1-cut');
  await p.evaluate(() => __city.missions.skipCut());
  await step(0);
  ok(true, 'the meet on the promenade played: step 0, go in');
  // in through the doors: walked into (the cut scene, js/door-scene.js)
  const walkIn = async () => { await p.keyboard.down('KeyW'); await until(() => __city.doorScene.active, 60000); await p.keyboard.up('KeyW'); await until(() => !__city.doorScene.active, 60000); };
  await walkTo(P.door.x + Math.sin(P.door.heading) * 2.5, null, P.door.z + Math.cos(P.door.heading) * 2.5, P.door.heading + Math.PI); await p.waitForTimeout(800);
  await walkIn();
  await step(1);
  ok(await p.evaluate(() => __city.casino.inside), 'in through the doors: the next step is the baccarat table');
  await walkTo(-972, 1600, 575.7, 0); await p.waitForTimeout(600); await ff(6);
  await step(2);
  ok(true, 'sat in at the baccarat table');
  await walkTo(-965.5, 1600, 594.6, 0); await p.waitForTimeout(600); await ff(9);
  await step(3);
  ok(await p.evaluate(() => __city.casino.alarm), "box forty-one opened behind the cage: the alarm is going");
  await shot('h2-alarm');
  await walkTo(-972, 1600, 561.4, Math.PI); await p.waitForTimeout(600); await ff(1);
  await step(4);
  await walkTo(-971.2, 1600, 563.2, Math.PI); await p.waitForTimeout(800);
  await walkIn();
  await step(5);
  ok(await p.evaluate(() => !__city.casino.inside && !__city.casino.alarm), 'out on the promenade, the alarm left behind');
  await p.evaluate(async () => { const e = __city.controllerManager.entities.person.position; await __city.gameplay.placeCar('comodo', e.x + 3.5, e.z + 2, 0); });
  await p.waitForTimeout(800);
  await p.evaluate(() => __city.gameplay.tryEnter());
  await until(() => __city.controllerManager.activeMode === 'car', 90000);
  await step(6);
  const tail = (await dbg()).tail;
  ok(!!tail && tail.dist < 80, `a police car is on you (${tail && tail.dist.toFixed(0)} m)`);
  await shot('h3-chase');
  const car = (x, z) => p.evaluate(([x, z]) => { const c = __city.controllerManager.entities.car; c.position.x = x; c.position.z = z; c.speed = 0; }, [x, z]);
  await car(-300, -900); await p.waitForTimeout(1500); await ff(12);
  await step(7);
  ok(true, 'lost the police');
  const m0 = await p.evaluate(() => __city.missions.money);
  await car(-230, 118);
  await until(() => !__city.missions.debug().mission, 60000);
  const m1 = await p.evaluate(() => __city.missions.money);
  ok(m1 - m0 >= 25000, `passed, paid ${m1 - m0}`);
  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

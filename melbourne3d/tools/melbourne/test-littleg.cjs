// tools/melbourne/test-littleg.cjs: the side story "Little G": open in the Jobs list on a new save, the drive filmed on the West Gate (both of
// them seated, the vape thrown on to the concrete), every step to the end, and the main story left where it was.
// Serve the repo root on 8765. OUT=/dir for screenshots.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 60000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&choices&webgl&quality=low&nogovern&nointro&nofilm&story`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 200000 });
  const before = await p.evaluate(() => { __city.refreshJobs?.(); const r = [...document.querySelectorAll('.job-row')].find((q) => /\d\. Little G/.test(q.textContent)); return { pr: __city.missions.progress, text: r?.textContent, off: r?.disabled }; });
  ok(/Little G/.test(before.text) && !before.off, `playable from the Jobs list on a new save: ${before.text}`);
  await p.evaluate(() => [...document.querySelectorAll('.job-row')].find((q) => /\d\. Little G/.test(q.textContent)).click());
  ok(await until(() => __city.westgate.on, null, 60000), 'the drive starts');
  ok(await until(() => { const d = __city.westgate.debug(); return d.g && d.you; }), 'both of them are in the car');
  ok(await p.evaluate(() => { let c = 0; __city.cast.actor('cut_Little G').root.traverse((o) => { if (o.name === 'Curls') c++; }); return c === 1; }), 'Little G has his curls');
  // on to the throw, a line at a time
  await p.evaluate(() => { while (__city.missions.debug().cutLine < 11) __city.missions.nextCutLine(); });
  ok(await until(() => { const d = __city.westgate.debug(); return d.thrown; }), 'the vape goes out of the window');
  await p.screenshot({ path: OUT + '/lg-throw.jpg', type: 'jpeg', timeout: 60000 });
  await p.keyboard.press('Escape');
  ok(await until(() => !__city.westgate.on && !__city.missions.busy && __city.missions.debug?.().step === 0), 'the scene ends and the job goes on');
  const at = (f) => p.evaluate(f);
  const car = await at(() => { const e = __city.controllerManager.entities.person.position, s = __city.gameplay.carInfo?.(); return { me: [e.x, e.z], s }; });
  console.log(JSON.stringify(car));
  await p.evaluate(() => { __city.teleportTo(-1140, 716, 0); }); await p.waitForTimeout(500);
  await p.keyboard.press('KeyF');
  ok(await until(() => __city.missions.debug().step === 1, null, 40000), "in Little G's car");
  const G = await at(async () => { const c = await import('./js/city-config.js'); const A = c.ROADS.filter((r) => r.raw === 'GERTRUDE STREET'), B = c.ROADS.filter((r) => r.raw === 'NICHOLSON STREET'); let best = 1e9, q; for (const r of A) for (const a of r.pts) for (const s of B) for (const b of s.pts) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < best) { best = d; q = [(a.x + b.x) / 2, (a.z + b.z) / 2]; } } return q; });
  await p.evaluate(([x, z]) => __city.teleportTo(x, z, 0), G);
  ok(await until(() => __city.missions.debug().step === 2, null, 30000), 'driven to Fitzroy');
  await p.evaluate(() => { __city.selectMode('person'); const w = __city.missions.debug().goal; if (w) __city.teleportTo(w.x, w.z, 0); });
  ok(await until(() => __city.missions.debug().step === 3, null, 30000), "at Brayden's door");
  await p.waitForTimeout(2500);
  await p.screenshot({ path: OUT + '/lg-brayden.jpg', type: 'jpeg', timeout: 60000 });
  await p.keyboard.press('Escape');
  ok(await until(() => !document.querySelector('.gm-choice').hidden, null, 30000), 'the choice');
  await p.evaluate(() => document.querySelector('.gm-choice button').click());
  ok(await until(() => __city.missions.debug().mission === null && __city.missions.flags.little_g === 'fryer', null, 60000), 'passed, the air fryer is back');
  ok(await at(() => __city.missions.progress) === before.pr, 'the main story is where it was');
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

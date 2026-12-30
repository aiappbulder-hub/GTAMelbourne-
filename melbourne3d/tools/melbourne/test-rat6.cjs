// tools/melbourne/test-rat6.cjs: "Breakout" (js/story/rat6.js), start to passed by teleporting and walking: the scenes (two or three
// pictures of each), a guard catching the player and putting them back, the drive clear to Poplar Road, no page errors.
// Serve the repo root; PORT=, OUT=/dir for pictures.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp';
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?rat&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  p.setDefaultTimeout(240000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text()) || /no such place|could not load/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.addInitScript(() => { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); localStorage.clear(); });
  const ok = (c, w, x = '') => { log(c ? 'PASS' : 'FAIL', w, x === '' ? '' : JSON.stringify(x)); if (!c) process.exitCode = 1; };
  await p.goto(URL_);
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 500000, polling: 500 });
  log('loaded');
  const run = (f, a) => p.evaluate(f, a);
  const dbg = () => run(() => ({ ...__city.missions.debug(), name: __city.missions.jobName, run: __city.missions.step?.run?.name || null, phase: __city.missions.step?.run?.q.phase || null }));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 75, timeout: 180000 }).catch((e) => log('no shot', n, e.message.slice(0, 80)));
  const until = (f, a, ms = 200000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  const wait = (ms) => p.waitForTimeout(ms);
  // everyone drawn near the player stands clear of walls and cars (not those sitting in the car)
  const crowded = () => run(() => {
    const S = __city.missions.staging, bad = [], me = __city.controllerManager.entities.person.position;
    for (const k of ['cut_You', 'cut_Snake', 'r6_walker', 'r6_smoker', 'r6_guard0', 'r6_guard1', 'r6_guard2']) {
      const a = __city.cast.actor(k);
      if (!a?.group.visible) continue;
      const { x, z } = a.group.position;
      if (Math.hypot(x - me.x, z - me.z) < 60 && !S.around(x, z, 3).clear(x, z, 0.1)) bad.push(`${k} ${x.toFixed(1)},${z.toFixed(1)}`);
    }
    return bad;
  });
  const clearOf = async (where) => { const bad = await crowded(); ok(!bad.length, `people stand clear: ${where}`, bad); };
  // hold the current line while a picture is taken (lines advance by themselves)
  const line = async (k, name) => {
    await until((k) => __city.missions.debug().cutLine >= k || !__city.missions.debug().inCut, k);
    await wait(1200); await shot(name);
  };
  const next = async () => { await run(() => __city.missions.nextCutLine()); };

  await run(() => { const M = __city.missions; M.startNow(M.missions.findIndex((m) => m.id === 'R6')); });
  ok(await until(() => __city.missions.debug().inCut), 'the job starts on the phone call');
  await until(() => !!__city.cast.actor('cut_You')?.group.visible && !!__city.cast.actor('r6_smoker')?.group.visible);
  await wait(2500); await shot('1-phone-a'); await clearOf('phone');
  for (let i = 1; i < 7; i++) { await next(); if (i === 2 || i === 3 || i === 6) { await wait(1800); await shot(`1-phone-${i}`); } }
  await next();
  ok(await until(() => __city.missions.step?.run?.name === 'sneak'), 'then the sneak');
  await wait(5000); await shot('2-sneak-start'); await clearOf('sneak start');
  const at = (x, z, h) => run(([x, z, h]) => {
    const c = __city, cm = c.controllerManager, C = c.pentridge.centre, P = cm.entities.person;
    cm.placePerson(C.x + x, cm.getGroundHeight(C.x + x, C.z + z, 'person'), C.z + z, h); P.heading = h; P.airborne = false;
  }, [x, z, h]);
  await at(-9, -13.6, 0.7); await wait(3500); await shot('2-sneak-cover');
  // stand in front of a guard: warned, then caught, then back at the last cover
  await run(() => { window.__seen = setInterval(() => {
    const m = __city.missions.step; if (m?.run?.name !== 'sneak') return clearInterval(window.__seen);
    const g = __city.cast.actor('r6_guard1'), P = __city.controllerManager.entities.person;
    if (g && !document.querySelector('.sn-black').style.opacity.startsWith('1')) { const q = g.group.position, h = g.group.rotation.y; P.position.set(q.x + Math.sin(h) * 2.5, q.y, q.z + Math.cos(h) * 2.5); } else clearInterval(window.__seen);
  }, 30); });
  ok(await until(() => +document.querySelector('.sn-meter').style.opacity === 1, null, 60000), 'a meter rises when a guard sees you');
  await shot('2-sneak-seen');
  ok(await until(() => document.querySelector('.sn-black').style.opacity === '1', null, 90000), 'caught: the screen goes black');
  await wait(5000);
  const back = await run(() => { const p = __city.controllerManager.entities.person.position, C = __city.pentridge.centre; return [p.x - C.x, p.z - C.z, __city.missions.jobName]; });
  ok(Math.hypot(back[0] + 9, back[1] + 13.6) < 2.5 && back[2], 'and you are back at the last cover, the job still on', back);
  await at(1, 6.4, 1.2); await wait(3000); await shot('2-sneak-truck');
  await at(10.6, 10, Math.PI / 2); await wait(3000); await shot('2-sneak-door');
  await at(14, 11, Math.PI / 2);
  ok(await until(() => __city.missions.step?.run?.name === 'snake'), 'through the laundry door: Snake');
  await until(() => !!__city.cast.actor('cut_Snake')?.group.visible);
  await wait(1200); await shot('3-snake-fold');
  ok(await until(() => __city.missions.debug().inCut), 'he has his lines');
  await line(0, '3-snake-turn'); await clearOf('laundry'); await next(); await line(1, '3-snake-answer'); await next();
  await wait(900); await shot('3-snake-shove'); await wait(900); await shot('3-snake-past');
  ok(await until(() => __city.missions.step?.run?.name === 'gate'), 'past him: run for the gate');
  await wait(3000); await at(30, 13, 1.7); await wait(4000); await shot('4-gate-open');
  await at(37.5, 10, Math.PI / 2);
  ok(await until(() => __city.missions.step?.run?.name === 'car' && __city.missions.debug().inCut), 'the car');
  await until(() => !!__city.cast.actor('cut_Brayden')?.group.visible && !!__city.cast.actor('cut_Little G')?.group.visible);
  await wait(3000); await shot('5-car-brayden'); await wait(1200); await shot('5-car-brayden2');
  await next(); await wait(2500); await shot('5-car-littleg');
  // the drive south and west to Poplar Road is clear of everything solid
  const blocked = await run(() => {
    const C = __city.pentridge.centre, S = __city.missions.staging, out = [];
    const way = [[44.5, 14], [44.5, 34], [38, 40.5], [0, 40.5], [-62, 40.5]];
    for (let i = 1; i < way.length; i++) for (let k = 0; k <= 20; k++) {
      const x = C.x + way[i - 1][0] + (way[i][0] - way[i - 1][0]) * k / 20, z = C.z + way[i - 1][1] + (way[i][1] - way[i - 1][1]) * k / 20;
      if (!S.around(x, z, 3).clear(x, z, 1)) out.push([+(x - C.x).toFixed(1), +(z - C.z).toFixed(1)]);
    }
    return out;
  });
  ok(!blocked.length, 'the drive to Poplar Road is clear', blocked.slice(0, 6));
  await next();
  await wait(1200); await shot('5-car-getin'); 
  await until(() => __city.missions.step?.run?.q.phase === 'away' || !__city.missions.jobName);
  for (const [n, d] of [['', 8], ['-corner', 32], ['-road', 44]]) { await until((d) => (__city.missions.step?.run?.q.gone ?? 99) > d, d).catch(() => {}); await shot('5-car-away' + n); }
  ok(await until(() => __city.missions.progress >= 6 || !__city.missions.jobName), 'passed'); // (part 7 follows straight on)
  await wait(4000); await shot('6-passed');
  const end = await run(() => ({ mode: __city.controllerManager.activeMode, progress: __city.missions.progress, ...(() => { const C = __city.pentridge.centre, q = __city.controllerManager.getActiveEntity().position; return { x: q.x - C.x, z: q.z - C.z }; })() }));
  ok(end.mode === 'car', 'and you have the car', end);
  ok(!errs.length, 'no page errors', errs.slice(0, 5));
  await b.close();
})().catch((e) => { console.log('FAIL crashed', e.message); process.exit(1); });

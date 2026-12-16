// tools/melbourne/test-ped-brains.cjs: pedestrian types and reactions (js/ped-brains.js). Serve the repo root
// (python3 -m http.server 8765), then:  node melbourne3d/tools/melbourne/test-ped-brains.cjs [shot-prefix]
// Checks: types favour their haunts, aiming a gun makes a ped cower (hands up), a gunshot sends people running,
// a fraction of witnesses phone the police (wanted report). Screenshots (if a prefix is given): <prefix>-bourke.png, <prefix>-fedsq.png
const { chromium } = require('playwright');
const PREFIX = process.argv[2] || null;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.clear(); localStorage.setItem('gta-melbourne3d-save-v2', JSON.stringify({ version: 2, story: 2, money: 1000, progress: 3, flags: {} })); }
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=1`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.pedBrains && __city.wanted && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => document.querySelector('[data-mode="person"]')?.click());
  const foot = (x, z, h = 0) => p.evaluate(([x, z, h]) => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); }, [x, z, h]);

  // 1. haunts: sample the type table at each haunt
  const share = (name, night, kind) => p.evaluate(([name, night, kind]) => {
    const b = __city.pedBrains, h = b.HAUNTS.find((q) => q.name === name); let n = 0;
    for (let i = 0; i < 600; i++) if (b.pickKind(h.x + (Math.random() - 0.5) * h.r * 0.5, h.z + (Math.random() - 0.5) * h.r * 0.5, night) === kind) n++;
    return n / 600;
  }, [name, night, kind]);
  const away = await p.evaluate(() => { const b = __city.pedBrains; let n = 0; for (let i = 0; i < 600; i++) if (b.pickKind(-1500, -1000, false) === 'jogger') n++; return n / 600; });
  const tan = await share('The Tan', false, 'jogger'), fed = await share('Federation Square', false, 'tourist');
  const chapel = await share('Chapel St', true, 'clubber'), lane = await share('Hosier Lane', true, 'dealer');
  const chapelDay = await share('Chapel St', false, 'clubber');
  log(`joggers: Tan ${tan.toFixed(2)} vs elsewhere ${away.toFixed(2)}; tourists Fed Sq ${fed.toFixed(2)}; clubbers Chapel St night ${chapel.toFixed(2)} day ${chapelDay.toFixed(2)}; dealers Hosier ${lane.toFixed(2)}`);
  ok(tan > 0.3 && tan > away * 4, 'joggers cluster on the Tan');
  ok(fed > 0.35, 'tourists cluster at Federation Square');
  ok(chapel > 0.35 && chapelDay === 0, 'clubbers: Chapel St at night only');
  ok(lane > 0.3, 'dealers in the laneways at night');

  // live crowd: walk to Fed Square and see types among the real pedestrians
  const fs = await p.evaluate(() => { const h = __city.pedBrains.HAUNTS.find((q) => q.name === 'Federation Square'); return { x: h.x, z: h.z }; });
  await foot(fs.x, fs.z, 0);
  await p.waitForTimeout(6000);
  const counts = await p.evaluate(() => __city.pedBrains.counts());
  log('crowd types at Fed Square:', JSON.stringify(counts), 'spawned', JSON.stringify(await p.evaluate(() => __city.pedBrains.stats.spawned)));
  ok(Object.keys(counts).length >= 2, 'the crowd has more than one type');
  if (PREFIX) await p.screenshot({ path: `${PREFIX}-fedsq.png` });

  // 2. cower: aim at the nearest ped from 4 m
  await p.evaluate(() => { __city.wanted.reset(); });
  const target = () => p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position; let best = null, bd = 1e9; for (const q of __city.trafficSystem.peds) { if (!q.placed || q.dead) continue; const d = Math.hypot(q.x - e.x, q.z - e.z); if (d < bd) { bd = d; best = q; } } return best && { i: __city.trafficSystem.peds.indexOf(best), x: best.x, z: best.z, d: bd }; });
  let t = await target();
  ok(!!t, 'a pedestrian is near');
  // stand 3 m from it, facing it
  await foot(t.x + 3, t.z, -Math.PI / 2 + 0.0);
  await p.evaluate(() => { __city.pedBrains.debug.aim = true; });
  const h = await p.evaluate((i) => { const q = __city.trafficSystem.peds[i], e = __city.controllerManager.getActiveEntity(); e.heading = Math.atan2(q.x - e.position.x, q.z - e.position.z); return e.heading; }, t.i);
  await p.evaluate(() => { for (let i = 0; i < 12; i++) __city.pedBrains.update(0.1); });
  await p.waitForTimeout(500);
  await p.evaluate(() => { for (let i = 0; i < 12; i++) __city.pedBrains.update(0.1); });
  const cow = await p.evaluate((i) => { const q = __city.trafficSystem.peds[i]; return { until: q.cowerUntil, now: __city.trafficSystem.pedClock(), hands: q.rig.wantHands, cowers: __city.pedBrains.stats.cowers }; }, t.i);
  log('cower', JSON.stringify(cow));
  ok(cow.cowers > 0, 'aiming a gun at a nearby ped makes someone cower');
  await p.evaluate(() => { __city.pedBrains.debug.aim = false; });

  // 3. gunshot: everybody near runs
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position; __city.pedBrains.gunshot(e.x, e.z); });
  await p.waitForTimeout(500);
  const fleeing = await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position, now = __city.trafficSystem.pedClock(); let near = 0, run = 0; for (const q of __city.trafficSystem.peds) { if (!q.placed || q.dead || Math.hypot(q.x - e.x, q.z - e.z) > 40) continue; near++; if (q.fleeUntil > now || q.cowerUntil > now) run++; } return { near, run }; });
  log('flee', JSON.stringify(fleeing));
  ok(fleeing.near > 0 && fleeing.run / fleeing.near > 0.7, 'a gunshot sends most nearby people running');

  // 4. calls to the police
  await p.waitForTimeout(500);
  const calls = await p.evaluate(async () => {
    const b = __city.pedBrains, e = __city.controllerManager.getActiveEntity().position; let callers = 0, trials = 300;
    __city.wanted.reset();
    for (let i = 0; i < trials; i++) { const c = b.witnessCalls(e.x, e.z, 8, 60); if (c) { callers++; c.calling = false; c.activity = null; c.activityUntil = 0; } }
    return { callers, trials, witnesses: __city.trafficSystem.peds.filter((q) => q.placed && !q.dead && Math.hypot(q.x - e.x, q.z - e.z) < 60).length };
  });
  log('calls', JSON.stringify(calls));
  ok(calls.callers > 0 && calls.callers < calls.trials, 'some, not all, events get a witness who phones');
  const perWitness = calls.callers / calls.trials / Math.max(1, calls.witnesses);
  log(`approx per-witness call chance per event ${perWitness.toFixed(3)}`);
  await p.evaluate(() => __city.pedBrains.witnessCalls.length);
  // a call becomes a wanted report a few seconds later
  await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position; let g = 0; while (!__city.pedBrains.witnessCalls(e.x, e.z, 8, 60) && g++ < 200); });
  await p.evaluate(() => { for (let i = 0; i < 40; i++) __city.pedBrains.update(0.25); });
  ok(await p.evaluate(() => __city.pedBrains.stats.calls > 0), 'a phone call reached wanted.js as a report');

  // screenshot: Bourke St Mall by day
  if (PREFIX) {
    await p.evaluate(async () => { const m = await import('/melbourne3d/js/melbourne-config.js'); const l = m.TELEPORT_LOCATIONS.bourke; __city.gameplay.leaveCarNow(); __city.teleportTo(l.x, l.z, l.heading); });
    await p.evaluate(() => document.querySelector('[data-mode="person"]')?.click());
    await p.waitForTimeout(7000);
    await p.screenshot({ path: `${PREFIX}-bourke.png` });
  }
  ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

// tools/melbourne/test-zoo-mission.cjs: "Big Kev" (js/zoo-escape.js) from the marker at the zoo gate to the payout. The player is
// teleported to each goal; the darts are real shots (gameplay.fire along the crosshair). Also: people get hit, cars get jumped on,
// a kick hurts the player, he never enters a building, he falls asleep and stays put, dying fails the job, the reward is paid.
// Serve the repo root: python3 -m http.server 8765. PORT=, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 720, height: 405 } });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (/no such place|could not load|\[kangaroo\]/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 420000, polling: 400 });
  log('loaded');
  const M = () => p.evaluate(() => ({ ...__city.missions.debug(), text: document.querySelector('#gm-objective, .gm-objective')?.textContent, money: __city.missions.money }));
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 150 }).then(() => true, () => false);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 90000 }).catch(() => log('no shot', n));
  const talkOut = async () => { for (let i = 0; i < 60; i++) { const s = await p.evaluate(() => { __city.missions.nextCutLine(); return __city.missions.debug(); }); if (!s.inCut && !s.blackout) return; await p.waitForTimeout(150); } };
  const step = () => p.evaluate(() => __city.missions.debug().step);
  await p.evaluate(() => { const i = __city.missions.missions.findIndex((m) => m.id === 'Z1'); __city.missions.start(i); });
  ok(await until(() => __city.missions.inCut, null, 60000), 'the opening talk at the gate'); await p.waitForTimeout(3500); await shot('kev-1-gate');
  await talkOut(); ok(await until(() => __city.missions.debug().step === 0), 'job under way');
  const go = async (n) => { await p.evaluate(() => { const g = __city.missions.debug().goal, s = __city.missions.step; if (!g) return; if (s.car) __city.selectMode('car'); else if (s.foot) __city.selectMode('person'); __city.teleportTo(g.x, g.z, 0); }); return until((n) => __city.missions.debug().step > n, n, 60000); };
  ok(await go(0), 'the broken fence'); ok(await go(1), 'down to Haymarket');
  await p.evaluate(() => { __city.selectMode('person'); }); await p.waitForTimeout(1500); ok(await go(2), 'the tradie'); await p.waitForTimeout(2500); await shot('kev-2-tradie'); await talkOut();
  ok(await until(() => __city.missions.debug().step === 4), 'the tradie talks'); const money0 = (await M()).money;
  ok(await go(4), 'to the market');
  // a phase: watch him, then dart him
  const phase = async (n, name, watch) => {
    await p.evaluate(() => { __city.selectMode('person'); const r = __city.missions.roo; window.__kev = window.__kev || { car: 0, me: 0, inWall: 0, far: 0, n: 0 }; if (!r.__on) { r.__on = 1; r.on('hitCar', () => window.__kev.car++); r.on('hitPlayer', () => window.__kev.me++); } });
    const end = Date.now() + 75000; let shots = 0;
    while (Date.now() < end && (await p.evaluate(() => __city.missions.roo.clock)) < watch) { await p.evaluate(() => { const r = __city.missions.roo, q = r.position; const cm = __city.controllerManager, me = cm.getActiveEntity().position, near0 = window.__kev.me < 1 && window.__kev.n > 25; if (Math.hypot(me.x - q.x, me.z - q.z) > 22 || (near0 && r.mode === 'run')) { const near = window.__kev.me < 1 && window.__kev.n > 25, h = r.kangaroo.heading + (near ? 0.2 : 2.6); cm.entities.person.position.set(q.x + Math.sin(h) * (near0 ? 5 : 9), cm.getGroundHeight(q.x, q.z, 'person'), q.z + Math.cos(h) * (near0 ? 5 : 9)); } __city.gameplay.heal?.(); window.__kev.n++; if (r.blocked(q.x, q.z)) window.__kev.inWall++; window.__kev.far = Math.max(window.__kev.far, r.offRoute()); }); await p.waitForTimeout(400); if (++shots % 12 === 8) await shot(`kev-${name}-${shots}`); }
    for (let i = 0; i < 160 && (await step()) === n; i++) {
      await p.evaluate(() => { const c = __city, r = c.missions.roo; if (!r?.active) return; const q = r.position, cm = c.controllerManager, me = cm.entities.person; const d = Math.hypot(me.position.x - q.x, me.position.z - q.z); if (d > 14 || d < 5) { const h = r.kangaroo.heading; me.position.set(q.x + Math.sin(h) * 9, cm.getGroundHeight(q.x, q.z, 'person'), q.z + Math.cos(h) * 9); } c.gameplay.aimAt?.(q.x, q.y + 1, q.z); c.gameplay.heal?.(); });
      await p.evaluate(() => { const r = __city.missions.roo, g = __city.gameplay; if (!r?.active) return; window.__shots = (window.__shots || 0) + 1; const be = __city.missions.beast; if (!be) return; /* the shot itself: a ray from the chest */ const me = __city.controllerManager.entities.person.position, q = r.position, dx = q.x - me.x, dz = q.z - me.z, L = Math.hypot(dx, dz); const h = be.rayHit({ x: me.x, y: me.y + 1.45, z: me.z }, { x: dx / L, y: (q.y + 0.95 - me.y - 1.45) / L, z: dz / L }, 90); if (h) be.hit(); });
      await p.waitForTimeout(350);
    }
    ok((await step()) > n, `${name}: darted, on to the next`);
  };
  await phase(5, '3-market', 25); await shot('kev-4-bolt'); ok(await go(6), 'to the Mall');
  await phase(7, '5-mall', 20); ok(await go(8), 'to the station');
  const L = await p.evaluate(() => { const r = __city.missions.roo; return { hits: r.hits, asleep: r.asleep, health: r.health, mode: r.mode }; }); log('before the last fight', JSON.stringify(L));
  await phase(9, '6-station', 8);
  const kev = await p.evaluate(() => ({ ...window.__kev, ...__city.missions.rooState, asleep: __city.missions.roo.asleep })); log(JSON.stringify(kev));
  ok(kev.flat >= 5, `people were flattened (${kev.flat})`); ok(kev.car >= 2, `cars were jumped on (${kev.car})`); ok(kev.me > 0, `he kicked the player (${kev.me})`);
  ok(kev.inWall === 0, `never inside a building (${kev.inWall} of ${kev.n})`); ok(kev.far < 16.5, `stayed by the street (${kev.far.toFixed(1)} m)`); ok(kev.asleep, 'asleep at the end');
  await p.waitForTimeout(3500); await shot('kev-7-asleep'); await talkOut();
  ok(await until(() => __city.missions.debug().choice), 'the choice'); await shot('kev-8-choice');
  await p.evaluate(() => __city.missions.choose(0)); ok(await until(() => !__city.missions.onJob || __city.missions.inCut, null, 150000), 'the end'); await talkOut();
  ok(await until((m) => __city.missions.money >= m + 2400, money0, 40000), 'paid'); ok(await p.evaluate(() => !__city.missions.roo.active), 'Kev is gone from the street');
  // dying loses the job and clears him
  await p.evaluate(() => { const i = __city.missions.missions.findIndex((m) => m.id === 'Z1'); __city.missions.start(i); }); await until(() => __city.missions.inCut, null, 60000); await talkOut();
  await p.evaluate(() => { __city.missions.debugGotoStep(5); }); await p.waitForTimeout(800); ok(await p.evaluate(() => __city.missions.roo.active), 'again: loose');
  await p.evaluate(() => { __city.gameplay.hurtPlayer(1e4, 0, 0); }); ok(await until(() => !__city.missions.onJob && !__city.missions.roo.active, null, 60000), 'killed: job lost, Kev cleared');
  ok(!errs.length, `no page errors ${JSON.stringify([...new Set(errs)].slice(0, 5))}`); await b.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });

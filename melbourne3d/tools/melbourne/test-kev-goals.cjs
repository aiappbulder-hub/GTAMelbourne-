// tools/melbourne/test-kev-goals.cjs: Big Kev's game (js/kangaroo-player.js): the three goals, the win and its stars, keep hopping,
// go again, losing, the old chase offered nowhere. Two runs under 500 s: PART=1 (goals and win), PART=2 (free, lose, again). Serve the repo root; PORT=, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=3500', '--disable-dev-shm-usage'] });
  const ctx = await b.newContext({ viewport: { width: 300, height: 400 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push((e.stack || e.message).slice(0, 500)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  const frames = (n) => p.evaluate((n) => new Promise((done) => { let i = 0; const go = () => (++i > n ? done() : requestAnimationFrame(go)); go(); }), n);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 80, timeout: 90000 }).catch(() => log('no shot', n));
  const both = async (n) => { for (const [w, h, s] of [[390, 844, 'tall'], [844, 390, 'wide']]) { await p.setViewportSize({ width: w, height: h }); await frames(8); await shot(`${n}-${s}`);
    const bad = await p.evaluate(() => { const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width && r.height && c.visibility !== 'hidden' && c.display !== 'none' && +c.opacity > 0.05; };
      const mine = [...document.querySelectorAll('.roo-goal,.roo-darts,.roo-back')].filter(vis), others = [...document.querySelectorAll('button,#minimap-card,.gm-money,.gm-objective,.roo-goal,.roo-darts,.roo-back,#touch-stick')].filter(vis);
      const out = []; for (const a of mine) for (const o of others) { if (a === o || a.contains(o) || o.contains(a)) continue; const x = a.getBoundingClientRect(), y = o.getBoundingClientRect(); if (x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom) out.push(`${a.className} x ${o.id || o.className}`); }
      const card = [...document.querySelectorAll('.roo-over:not([hidden]) *')]; for (const e of card) { const r = e.getBoundingClientRect(); if (r.height && (r.top < 0 || r.bottom > innerHeight)) out.push(`off screen ${e.tagName}`); }
      return out; });
    ok(!bad.length, `${n} ${w}x${h}: clear ${bad.join(', ')}`); } await p.setViewportSize({ width: 300, height: 400 }); };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&freeroam`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city?.rooPlayer && __city.knockdown && __city.cast?.ready, null, { timeout: 420000, polling: 500 });
  await p.evaluate(() => { window.__fixedDt = 0.05; __city.selectMode('person'); });
  log('loaded');
  const jobs = await p.evaluate(() => { __city.refreshJobs?.(); return { rows: [...document.querySelectorAll('.job-row')].length, old: [...document.querySelectorAll('.job-row .pop-name')].filter((e) => /Big Kev/.test(e.textContent)).length, row: document.querySelector('[data-roo] .pop-name')?.textContent, all: __city.missions.missions.length }; });
  ok(jobs.old === 0 && jobs.row === 'Big Kev' && jobs.rows === jobs.all - 1, `Jobs list: one Big Kev, the kangaroo ${JSON.stringify(jobs)}`);
  const money0 = await p.evaluate(() => __city.missions.money);
  await p.evaluate(() => document.querySelector('[data-roo]').click());
  ok(await until(() => __city.rooPlayer.active), 'the list row makes you Big Kev'); await frames(30);
  const goal = () => p.evaluate(() => document.querySelector('.roo-goal').innerText.replace(/\s+/g, ' '));
  ok(/^1\/3 Kick 6 cars 0\/6/.test(await goal()), `goal 1: ${await goal()}`); await both('1-goal1');
  const card = () => p.evaluate(() => document.querySelector('.roo-over').innerText);
  const kickOne = () => p.evaluate(() => { const c = __city, P = c.controllerManager.entities.person, me = P.position; window.__kicked ||= new Set();
    const v = c.trafficSystem.cars.filter((q) => !q.driven && (q.edge || q.parked) && !__kicked.has(q))[0]; if (!v) return null; __kicked.add(v); v.edge = null; v.parked = true; v.speed = 0; v.x = me.x + Math.sin(P.heading) * 4; v.z = me.z + Math.cos(P.heading) * 4; return c.rooPlayer.kick(); });
  if (process.env.PART !== '2') {
  // every place can be hopped to from the start (a 3 m flood with his own walls)
  const reach = await p.evaluate(async () => { const { CONFIG } = await import('./js/kangaroo-player.js'), r = __city.rooPlayer, cm = __city.controllerManager, S = 3, o = CONFIG.start;
    const seen = new Map([['0,0', 0]]), q = [[0, 0, cm.getGroundHeight(o.x, o.z, 'person'), 0]], want = [...CONFIG.rollSpots, CONFIG.park], found = want.map(() => null);
    for (let h = 0; h < q.length && h < 60000 && found.some((f) => f === null); h++) { const [i, j, y, n] = q[h];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, c = j + dj, k = `${a},${c}`; if (seen.has(k)) continue; const x = o.x + a * S, z = o.z + c * S, gy = cm.getGroundHeight(x, z, 'person', y); if (r.blocked(x, z, gy) || Math.abs(gy - y) > 2.5) continue; seen.set(k, 1); q.push([a, c, gy, n + S]);
        want.forEach((w, m) => { if (found[m] === null && Math.hypot(w.x - x, w.z - z) < S) found[m] = n + S; }); } }
    return found; });
  ok(reach.every((v) => v !== null), `both roll spots and the park can be reached on foot (${reach.join(', ')} m)`);
  // goal 1: cars brought to his feet
  for (let i = 0; i < 40 && await p.evaluate(() => __city.rooPlayer.goal === 0); i++) { await kickOne(); await frames(16); }
  ok(await p.evaluate(() => __city.rooPlayer.goal === 1 && !document.querySelector('.roo-cheer').hidden), 'six cars: goal 2, with a cheer');
  await frames(20);
  ok(/^2\/3 Grab Dazza's bread roll.*\d+ m$/.test(await goal()), `goal 2: ${await goal()}`);
  const far = await p.evaluate(() => { const r = __city.rooPlayer, q = __city.controllerManager.entities.person.position; return Math.hypot(r.target.x - q.x, r.target.z - q.z); });
  ok(far > 140 && far < 280, `the roll is ${far.toFixed(0)} m off`);
  ok(await p.evaluate(() => __city.mapSystem?.waypoint?.roo === true), 'and on the minimap');
  await frames(20); await both('2-goal2');
  // a look at the roll itself
  await p.evaluate(() => { const r = __city.rooPlayer, t = r.target; r.place(t.x + 2, t.z + 18); const P = __city.controllerManager.entities.person; P.heading = Math.PI; __city.controllerManager.cameraYaw = Math.PI; __city.cameraSystem.initialized = false; });
  await frames(12); await shot('2b-roll');
  await p.evaluate(() => { const r = __city.rooPlayer; r.dartHit(); r.dartHit(); r.dartHit(); r.place(r.target.x, r.target.z); });
  ok(await until(() => __city.rooPlayer.goal === 2), 'eating it: goal 3');
  ok(await p.evaluate(() => __city.rooPlayer.darts <= 1 && __city.rooPlayer.stuck === __city.rooPlayer.darts), 'and heals two darts');
  await frames(20); ok(/^3\/3 Get away!.*\d+ m$/.test(await goal()), `goal 3: ${await goal()}`);
  ok(await until(() => __city.rooPlayer.rangers.length >= 2), 'rangers on you');await both('3-goal3');
  await p.evaluate(() => __city.rooPlayer.place(300, 430));
  ok(await until(() => __city.rooPlayer.phase === 'won' && __city.rooPlayer.overShown), 'in the park: a win');
  const c1 = await card(); ok(/BIG KEV GOT AWAY!/.test(c1) && /cars kicked/.test(c1) && /[★☆]{3}/.test(c1) && /Under 2:00/.test(c1) && /\+\$1,000/.test(c1), c1.replace(/\n/g, ' | '));
  ok(await p.evaluate((m) => __city.missions.money - m === 1000 && !!JSON.parse(localStorage.getItem('gm-kev-best'))?.stars && !__city.rooPlayer.rangers.length, money0), 'paid $1,000, best saved, rangers gone');
  await frames(20); await both('4-win');
  await p.getByRole('button', { name: 'Keep hopping' }).click(); await frames(10);
  ok(await p.evaluate(() => __city.rooPlayer.active && __city.rooPlayer.free && __city.rooPlayer.phase === 'on' && document.querySelector('.roo-goal').hidden && !__city.rooPlayer.target), 'keep hopping: no goals');
  await frames(20); ok(await p.evaluate(() => !__city.rooPlayer.rangers.length), 'and no rangers');
  } else await p.evaluate(() => { __city.missions.addMoney(1000); __city.missions.setFlag('kev_paid', true); }); // (part 1 was paid)
  if (process.env.PART === '2') {
  // again, from the list, and win twice: paid once
  await p.evaluate(() => document.querySelector('[data-roo]').click()); ok(await until(() => __city.rooPlayer.active && __city.rooPlayer.goal === 0 && !__city.rooPlayer.free && __city.rooPlayer.score === 0), 'from the list again: fresh'); await frames(10);
  await p.evaluate(() => { for (let i = 0; i < 5; i++) __city.rooPlayer.dartHit(); });
  ok(await until(() => __city.rooPlayer.overShown, null, 240000), 'five darts: the lost card');
  const c2 = await card(); ok(/You got to goal 1 of 3/.test(c2) && !/Keep hopping/.test(c2), c2.replace(/\n/g, ' | '));
  await p.getByRole('button', { name: 'Go again' }).click(); await frames(10);
  ok(await p.evaluate(() => { const r = __city.rooPlayer, q = __city.controllerManager.entities.person.position; return r.active && r.goal === 0 && r.darts === 0 && !r.stuck && Math.hypot(q.x - 13, q.z - 264.5) < 6; }), 'go again: reset, at the start');
  for (let i = 0; i < 40 && await p.evaluate(() => __city.rooPlayer.goal === 0); i++) { await kickOne(); await frames(16); }
  await p.evaluate(() => { const r = __city.rooPlayer; r.place(r.target.x, r.target.z); }); ok(await until(() => __city.rooPlayer.goal === 2), 'goals 1 and 2 again');
  await p.evaluate(() => __city.rooPlayer.place(100, 560));
  ok(await until(() => __city.rooPlayer.phase === 'won'), 'Alexandra Gardens counts too'); ok(!/\+\$/.test(await card()) && await p.evaluate((m) => __city.missions.money - m === 1000, money0), 'no second payment');
  await p.getByRole('button', { name: 'Be a person' }).click();
  ok(await until(() => !__city.rooPlayer.active && !__city.rooPlayer.overShown && __city.controllerManager.entities.person.mesh.visible && !__city.mapSystem?.waypoint?.roo), 'Be a person');
  }
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { log('FAIL', e.message); process.exit(1); });

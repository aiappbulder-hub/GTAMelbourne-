// tools/melbourne/test-kids-mode.cjs: Kids mode (js/kids-mode.js): the card, straight into Big Kev, straight into being a kangaroo, no
// Little G, no swearing heard or shown. Serve the repo root; PORT=, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp', log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true }), p = await ctx.newPage(), errs = [];
  await ctx.addInitScript(() => { window.__spoken = []; const s = { speak: (u) => __spoken.push(u.text), cancel() {}, getVoices: () => [], addEventListener() {} }; Object.defineProperty(window, 'speechSynthesis', { value: s });
    localStorage.setItem('gta-melbourne3d-storymode', '1'); });
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 150000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 90000 }).catch(() => {});
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=potato&nogovern&kids`, { timeout: 300000 });
  ok(await until(() => window.__city?.kids?.open, null, 400000), 'the start card comes up by itself'); await p.waitForTimeout(1500); await shot('1-card');
  ok(await p.evaluate(() => !__city.missions.storyMode && !__city.laneway && __city.phone.state === 'idle'), 'no story calls, no laneway people');
  for (const [w, h] of [[390, 844], [844, 390]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(700);
    ok(await p.evaluate(() => [...document.querySelectorAll('.kids-card button')].every((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })), `${w}x${h}: buttons on screen and on top`); if (h > w) await shot('2-card-tall'); }
  await p.setViewportSize({ width: 640, height: 360 });
  // the text: every line Little G has, on screen
  const R = await p.evaluate(async () => {
    const K = await import('./js/kids-mode.js'), G = await import('./js/little-g-calls.js'), bad = /fuck|shit|cunt|prick|dickhead|bastard|wank|bloody|arse/i, d = await (await fetch('../data/character-voices.json')).json();
    const all = [...Object.values(G.STORIES).flat(), ...d.lines.map((l) => l.text), ...__city.missions.missions.flatMap((m) => JSON.stringify(m.steps || []).match(/"[^"]{12,}"/g) || [])];
    const left = all.map(K.clean).filter((t) => bad.test(t)), e = document.createElement('div'); document.body.append(e); e.textContent = 'Forty fucking minutes'; await 0; await new Promise((f) => setTimeout(f, 50)); const shown = e.textContent; e.remove();
    const V = __city.voices || __city.voiceManager; const n = __spoken.length; const r = V ? [V.sayText('Slow down, bro, it is only a pub.', { who: 'Little G' }), V.sayText("One fucking truck sneezes in Altona and the whole fucking west is cooked. Every single day.", { who: 'Little G' }), V.sayClip('dialogue/little-g-calls/emu_1', G.STORIES.emu[0], { who: 'Little G' })] : ['no voices'];
    return { count: all.length, left, shown, r, spoke: __spoken.length - n };
  });
  ok(!R.left.length, `${R.count} lines, none with swearing left ${R.left.slice(0, 3)}`); ok(R.shown === 'Forty flipping minutes', `on screen: ${R.shown}`);
  ok(R.r.every((x) => x === null) && !R.spoke, `Little G makes no sound ${JSON.stringify(R.r)}`);
  ok(await p.evaluate(() => { const m = __city.missions, was = m.onJob, i = m.missions.findIndex((x) => x.id === 'S1'); m.start(i); return !was && !m.onJob; }), 'his job does not start');
  await p.evaluate(() => document.querySelector('[data-kids="mission"]').click());
  ok(await until(() => __city.missions.onJob && __city.missions.inCut), 'Big Kev starts from the card'); await p.waitForTimeout(3500); await shot('3-mission');
  for (let i = 0; i < 40; i++) { if (await p.evaluate(() => { const m = __city.missions; m.nextCutLine(); const d = m.debug(); return !d.inCut && !d.blackout; })) break; await p.waitForTimeout(500); }
  ok(await until(() => __city.missions.debug().step === 0), 'its first step: the ute'); await shot('4-ute');
  await p.goto(p.url().replace('&kids', ''), { timeout: 300000 });
  ok(await until(() => window.__city?.kids?.open, null, 400000), 'still on after a reload without ?kids');
  await p.evaluate(() => { window.__fixedDt = 0.05; document.querySelector('[data-kids="kangaroo"]').click(); });
  ok(await until(() => __city.rooPlayer.active), 'a giant kangaroo from the card'); await p.waitForTimeout(4000); await shot('5-kangaroo');
  await p.waitForTimeout(3000); ok(await p.evaluate(() => __city.rooPlayer.active), 'and he stays one');
  const S = await p.evaluate(async () => { const c = __city, P = c.controllerManager.entities.person, v = c.trafficSystem.cars.find((q) => !q.driven && (q.edge || q.parked)); v.edge = null; v.parked = true; v.speed = 0; v.x = P.position.x + Math.sin(P.heading) * 4; v.z = P.position.z + Math.cos(P.heading) * 4;
    const dead = c.trafficSystem.peds.filter((q) => q.dead).length, n = c.rooPlayer.kick(); return { n, score: c.rooPlayer.score, hud: document.querySelector('.roo-darts').textContent, dead: c.trafficSystem.peds.filter((q) => q.dead).length - dead }; });
  ok(S.n >= 1 && S.score === S.n && S.hud.startsWith(`CARS ${S.n} `) && !S.dead, `a kick scores, nobody dies ${JSON.stringify(S)}`);
  await p.evaluate(() => __city.rooPlayer.end('back')); await p.waitForTimeout(800); await shot('6-over'); ok(await p.evaluate(() => __city.rooPlayer.overShown), 'the score card');
  await p.evaluate(() => document.querySelector('.roo-over button').click()); ok(await until(() => __city.rooPlayer.active && __city.rooPlayer.score === 0), 'go again');
  await p.evaluate(() => localStorage.clear()); await p.goto(p.url().replace('nogovern', 'nogovern&kangaroo'), { timeout: 300000 });
  ok(await until(() => window.__city?.rooPlayer?.active, null, 400000), 'a ?kangaroo link: a kangaroo with no taps'); ok(await p.evaluate(() => !__city.kids.open && !!document.querySelector('[data-roo]')), 'no card; the Jobs list has it too'); await p.waitForTimeout(2500); await shot('7-link');
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { log('FAIL', e.message); process.exit(1); });

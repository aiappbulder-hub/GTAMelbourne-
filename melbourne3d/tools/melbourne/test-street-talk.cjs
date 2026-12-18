// tools/melbourne/test-street-talk.cjs: talking to a passer-by and holding one up (js/street-talk.js). Serve the repo root
// (python3 -m http.server 8765), then: [PORT=8765] [OUT=/dir] node melbourne3d/tools/melbourne/test-street-talk.cjs
// 1. Talk: the scene starts (letterbox, subtitle), the passer-by is played by their cast model, and it ends by itself
// 2. A hold-up: the wallet is held out and taken (the money arrives), and the passer-by runs off afterwards
// Screenshots of each beat go to OUT/talk-*.png and OUT/mug-*.png.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/street-talk';
fs.mkdirSync(OUT, { recursive: true });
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
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story&police=0`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.trafficSystem, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { document.querySelector('[data-mode="person"]')?.click(); });

  // a passer-by near the player, with their model loaded; the player stands 2 m from them
  async function findPed() {
    for (let i = 0; i < 40; i++) {
      const r = await p.evaluate(() => {
        const cm = __city.controllerManager, pe = cm.entities.person;
        const q = __city.trafficSystem.peds.filter((q) => q.placed && !q.dead && !q.held && q.castId)
          .sort((a, b) => Math.hypot(a.x - pe.position.x, a.z - pe.position.z) - Math.hypot(b.x - pe.position.x, b.z - pe.position.z))[0];
        if (!q) return null;
        __city.cast.preload([q.castId]);
        if (!__city.cast.isLoaded(q.castId)) return 'loading';
        window.__q = q;
        cm.placePerson(q.x + 2, cm.getGroundHeight(q.x + 2, q.z, 'person'), q.z, 0);
        __city.cameraSystem.resetForTeleport();
        return { id: q.castId };
      });
      if (r && r !== 'loading') return r;
      await p.waitForTimeout(1500);
    }
    return null;
  }
  const st = () => p.evaluate(() => __city.gameplay.streetTalk.state);
  // jump to beat k at t s and let a few frames draw (the camera's push and the arms settle), then shoot
  const seekShot = async (k, t, name) => {
    await p.evaluate(([k, t]) => __city.gameplay.streetTalk.seek(k, t), [k, t]);
    await p.waitForTimeout(6000);
    await p.screenshot({ path: `${OUT}/${name}.png` });
    return p.evaluate(() => __city.gameplay.streetTalk.state && { k: __city.gameplay.streetTalk.state.k, t: __city.gameplay.streetTalk.state.t });
  };

  let ped = await findPed();
  ok(!!ped, `a passer-by with a loaded model (${ped && ped.id})`);
  if (!ped) { await b.close(); return; }
  await p.waitForTimeout(500);
  // --- talk (a gift forced so the hand-over is seen) ---
  const started = await p.evaluate(() => { const r = Math.random; Math.random = () => 0.1; const ok = __city.gameplay.streetTalk.start(window.__q, { greeting: "G'day.", line: 'Lovely day for it.' }); Math.random = r; return ok; });
  ok(started, 'the talk scene started');
  ok(await p.evaluate(() => document.body.classList.contains('cinematic') && !document.querySelector('.st-cut').hidden), 'letterbox and subtitle are up');
  await seekShot(0, 0.8, 'talk-1-you');
  await seekShot(1, 1.0, 'talk-2-them');
  const hasGive = await p.evaluate(() => { const s = __city.gameplay.streetTalk.state; return !!(s && s.n > 2); });
  if (hasGive) {
    await seekShot(2, 1.15, 'talk-3-holdout');
    await seekShot(2, 1.75, 'talk-4-taken');
    await p.evaluate(() => __city.gameplay.streetTalk.seek(2, 9));
  }
  await p.waitForFunction(() => !__city.gameplay.streetTalk.state, null, { timeout: 120000 });
  ok(await p.evaluate(() => !document.body.classList.contains('cinematic')), 'the scene ended by itself and the bars are gone');

  // --- a hold-up ---
  ped = await findPed();
  await p.waitForTimeout(500);
  const money0 = await p.evaluate(() => __city.missionSystem?.money ?? null);
  const m = await p.evaluate(() => __city.gameplay.streetTalk.start(window.__q, { mug: true, cash: 50 }));
  ok(m, 'the hold-up started');
  await seekShot(1, 1.0, 'mug-1-plea');
  await seekShot(2, 0.45, 'mug-2-pocket');
  await seekShot(2, 1.2, 'mug-3-holdout');
  await seekShot(2, 1.75, 'mug-4-taken');
  await p.evaluate(() => __city.gameplay.streetTalk.seek(2, 9));
  await p.waitForFunction(() => !__city.gameplay.streetTalk.state, null, { timeout: 120000 });
  const money1 = await p.evaluate(() => __city.missionSystem?.money ?? null);
  if (money0 !== null) ok(money1 === money0 + 50, `the wallet's $50 arrived (${money0} -> ${money1})`);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/mug-5-after.png` });
  ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
  await b.close();
})();

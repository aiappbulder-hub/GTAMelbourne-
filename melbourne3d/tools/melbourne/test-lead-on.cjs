// tools/melbourne/test-lead-on.cjs: in free roam (the default) a finished job leads on by itself: the next giver rings, the marker and
// the waypoint are up; declining goes back to quiet free roam; a side story leads to its own next part. Serve the repo root: PORT=8765.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' })).newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 180000) => p.waitForFunction(f, a, { timeout: ms, polling: 200 }).then(() => true, () => false);
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=potato&nogovern&nointro&nofilm&freeroam&nopolice`);
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 400000 });
  await p.waitForTimeout(6000);
  ok(await p.evaluate(() => !__city.missions.storyMode && __city.missions.trail === -1 && !document.querySelector('.ph.ringing')), 'free roam starts quiet');
  // a job from the Jobs list, taken to its end
  const run = (id) => p.evaluate(async (id) => {
    const M = __city.missions, i = M.missions.findIndex((m) => m.id === id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    M.startNow(i);
    for (let k = 0; k < 120 && !(M.onJob && !M.busy); k++) { document.querySelector('.gm-skip')?.click(); await wait(500); }
    await wait(500);
    if (M.onJob) M.debugGotoStep(M.steps.length);
    for (let k = 0; k < 20 && M.onJob; k++) await wait(250);
    return M.onJob ? `still on ${JSON.stringify(M.debug()).slice(0, 200)}` : M.trail >= 0 ? M.missions[M.trail].id : null;
  }, id);
  const rang = (who) => until((who) => { const e = document.querySelector('.ph.ringing'); return e && e.textContent.includes(who); }, who);
  let n = await run('S1');
  ok(n === 'S2', `Little G's first job leads to his second (${n})`);
  ok(await rang('Little G'), 'he rings by himself');
  if (process.env.OUT) await p.screenshot({ path: `${process.env.OUT}/ringing.jpg`, type: 'jpeg', quality: 80 });
  await p.evaluate(() => document.querySelector('.ph .ph-yes').click());
  ok(await until(() => __city.mapSystem?.waypoint?.job === __city.missions.trail || document.querySelector('.gm-objective, #gm-objective')?.textContent.includes("Nan's Place") || document.body.innerText.includes("Nan's Place")), 'answered: the way to the next job is up');
  n = await run('M1');
  ok(n === 'M2', `the first story job leads to the second (${n})`);
  ok(await rang('Vince'), 'Vince rings by himself');
  await p.evaluate(() => document.querySelector('.ph .ph-no').click());
  await p.waitForTimeout(2500);
  ok(await p.evaluate(() => __city.missions.trail === -1), 'declined: back to free roam');
  await p.waitForTimeout(8000);
  ok(await p.evaluate(() => !document.querySelector('.ph.ringing')), 'and nobody rings again');
  // the story asks nothing: at a choice they ask, the player answers, and it goes on, with no menu
  await p.evaluate(async () => { const M = __city.missions, i = M.missions.findIndex((m) => m.id === 'S2'); M.startNow(i); });
  await until(() => __city.missions.onJob); await p.waitForTimeout(1500);
  const at = await p.evaluate(() => { const M = __city.missions, k = M.steps.findIndex((s) => s.choice); window.__menu = 0; setInterval(() => { const e = document.querySelector('.gm-choice'); if (e && !e.hidden && e.offsetHeight) window.__menu++; }, 100); document.querySelector('.gm-skip')?.click(); M.debugGotoStep(k); return k; });
  await p.waitForTimeout(3000);
  if (process.env.OUT) await p.screenshot({ path: `${process.env.OUT}/asking.jpg`, type: 'jpeg', quality: 80 });
  ok(at > 0 && await until((k) => { const M = __city.missions; return M.onJob && M.steps.indexOf(M.step) > k; }, at, 90000), 'at a choice the story goes on by itself');
  ok(await p.evaluate(() => window.__menu === 0), 'and no menu was shown');
  // Little G rings on the player's own long drive too
  await run('M1');
  ok(await rang('Vince'), 'Vince again'); await p.evaluate(() => document.querySelector('.ph .ph-no').click()); await p.waitForTimeout(8000);
  await p.evaluate(() => { __city.selectMode('car'); __city.teleportTo(0, -200, 0); __city.mapSystem.waypoint = { x: -1500, z: 900, name: 'Somewhere', custom: true }; });
  ok(await rang('Little G'), 'Little G rings on a long drive in free roam');
  ok(!errs.length, `no page errors ${JSON.stringify(errs)}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

// melbourne3d/tools/melbourne/test-rat7.cjs: parts 7, 8 and 9 of the new story ("Nan's Place", "Peace Talks", "The End": js/story/rat7.js
// to rat9.js). Each job from start to passed (moves by teleporting, gunmen taken down through the combat system), no page
// errors, the fights' men on clear ground, two or three pictures of every shot.
// Serve the repo root: python3 -m http.server 8814. PORT=, OUT=/dir, PART=7|8|9 (one job), SHOTS=Act7 step filter (FROM=n: start at step n, AT=x,z: stand there first).
// A job fails after 240 s with no progress (step, shot and shot time unchanged), or after 2400 s in all.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp', PART = +process.env.PART || 0, FROM = +process.env.FROM || 0;
const URL_ = `http://localhost:${process.env.PORT || 8814}/melbourne3d/index.html?rat&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => { errs.push(e.message.slice(0, 200)); log('PAGEERROR', e.message.slice(0, 200)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 300000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
  log('loaded');
  const state = () => p.evaluate(() => { const M = __city.missions, S = __city.shots, s = M.step; return { ...M.debug(), name: M.jobName, shot: S?.active ? S.shot : null, at: S?.at, secs: S?.seconds, s: s && { text: s.text, car: !!s.car, foot: !!s.foot, at: !!s.at, evade: !!s.evade, targets: !!s.targets, shots: !!s.shots } }; });
  const go = (x, z, mode) => p.evaluate(([x, z, mode]) => {
    if (mode && __city.controllerManager.activeMode !== mode) { if (mode === 'person') { __city.gameplay.leaveCarNow(); __city.selectMode('person'); } else __city.selectMode('car'); }
    __city.teleportTo(x, z, 0);
  }, [x, z, mode]);
  const shot = (n) => p.screenshot({ path: `${n}.jpg`, type: 'jpeg', quality: 72, timeout: 90000 }).catch((e) => log('no shot', n, e.message.slice(0, 80)));

  // part 8's fight: Vince's car drives off up the road, stays there, is solid to you and to the crowd; close looks through its glass
  const vince = () => p.evaluate(() => __city.missions.carBoxes().find((b) => b.key === 'r8-vince'));
  async function chase(dir) {
    const c0 = await vince();
    ok(!!c0, 'R8: Vince\'s car is on the street as a solid box');
    await p.waitForTimeout(3000); await shot(`${dir}/away1`);
    await p.evaluate(() => __city.missions.debugAdvance(30));
    await p.waitForTimeout(3000);
    const c1 = await vince(), gone = Math.hypot(c1.x - c0.x, c1.z - c0.z);
    log('car', JSON.stringify([c0.x, c0.z].map(Math.round)), '->', JSON.stringify([c1.x, c1.z].map(Math.round)), Math.round(gone), 'm on');
    ok(gone > 70 && gone < 130, `R8: Vince's car stopped ${Math.round(gone)} m up the road`);
    // close pictures through its windows, from each side
    for (const [n, side] of [['win-driver', -1], ['win-passenger', 1]]) {
      await p.evaluate(([b, side]) => __city.shots.play({ at: { x: b.x, z: b.z }, turn: (b.yaw * 180) / Math.PI, shots: [{ seconds: 600, cam: { from: [side * 2.3, 1.6, 0.9], look: [0, 0.95, -0.05], fov: 45 } }] }), [c1, side]);
      await p.waitForTimeout(6000); await shot(`${dir}/${n}`);
      await p.evaluate(() => __city.shots.stop());
    }
    // you and a passer-by walk into it from the side
    const inBox = (b, x, z) => { const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = x - b.x, dz = z - b.z; return { along: dx * f + dz * c, side: dx * c - dz * f }; };
    await go(c1.x - Math.cos(c1.yaw) * 3, c1.z + Math.sin(c1.yaw) * 3, 'person');
    await p.waitForTimeout(2000);
    let last;
    for (let i = 0; i < 14; i++) {
      await p.evaluate(([b]) => { const q = __city.controllerManager.entities.person.position, dx = b.x - q.x, dz = b.z - q.z, d = Math.hypot(dx, dz) || 1; q.x += (dx / d) * 0.3; q.z += (dz / d) * 0.3; }, [c1]);
      await p.waitForTimeout(1200);
    }
    last = await p.evaluate(() => { const q = __city.controllerManager.entities.person.position; return [q.x, q.z]; });
    const me = inBox(c1, ...last);
    ok(Math.abs(me.side) > 1.15 || Math.abs(me.along) > 2.6, `R8: you stop at the car (side ${me.side.toFixed(2)}, along ${me.along.toFixed(2)})`);
    await shot(`${dir}/walk-car`);
    const ped = await p.evaluate(([b]) => { const q = __city.trafficSystem.peds.find((q) => !q.dead); if (!q) return null; q.placed = true; q.ax += b.x + 0.2 - q.x; q.az += b.z + 0.2 - q.z; q.x = b.x + 0.2; q.z = b.z + 0.2; window.__ped = q; return 1; }, [c1]);
    await p.waitForTimeout(2500);
    const at = await p.evaluate(() => [window.__ped.x, window.__ped.z, window.__ped.placed]);
    const her = inBox(c1, at[0], at[1]);
    ok(ped && at[2] && (Math.abs(her.side) > 1.1 || Math.abs(her.along) > 2.55) && Math.hypot(her.side, her.along) < 12, `R8: a passer-by is put out of the car (side ${her.side.toFixed(2)}, along ${her.along.toFixed(2)}, placed ${at[2]})`);
    await go(c0.x - 6, c0.z - 6, 'person');
  }

  async function play(id, dir) {
    fs.mkdirSync(dir, { recursive: true });
    const i = await p.evaluate((id) => __city.missions.missions.findIndex((m) => m.id === id), id);
    await p.evaluate((i) => __city.missions.startNow(i), i);
    if (FROM && process.env.AT) { const [x, z] = process.env.AT.split(',').map(Number); await go(x, z, 'person'); await p.waitForTimeout(8000); }
    if (FROM) { await p.waitForFunction(() => __city.missions.debug().step >= 0 && !__city.missions.debug().blackout, null, { timeout: 120000 }); await p.evaluate((n) => __city.missions.debugGotoStep(n), FROM); }
    const t0 = Date.now(), pics = new Set();
    let last = -2;
    let sick = false;
    let moved = Date.now(), was = '';
    while (Date.now() - t0 < 2400000 && Date.now() - moved < 240000) {
      const d = await state();
      if (!sick) sick = await p.evaluate(() => { const q = __city.controllerManager.entities.person.position; return Number.isFinite(q.x + q.z) ? null : JSON.stringify(__city.missions.carBoxes().map((b) => [b.key, b.x, b.z, b.yaw].map(String))); }).then((v) => { if (v) ok(false, `${id}: your place is not a number at step ${d.step} shot ${d.shot} ${v}`); return !!v; });
      const now = `${d.step} ${d.shot} ${d.at}`;
      if (now !== was) { was = now; moved = Date.now(); }
      if (d.name === null) return true;
      if (d.shot !== null) {
        const key = `${d.step}-${d.shot}`;
        const tag = d.at > Math.max(2.2, d.secs * 0.85) ? 'b' : d.secs === 6.5 && d.at > 1.6 && d.at < 3.2 ? 'm' : d.at > 0.7 ? 'a' : null;
        if (d.shot >= 0 && tag && !pics.has(key + tag)) { pics.add(key + tag); await shot(`${dir}/${key}${tag}`); }
        await p.waitForTimeout(150);
        continue;
      }
      if (d.blackout || d.inCut || d.step < 0 || !d.s) { await p.waitForTimeout(500); continue; }
      const s = d.s;
      if (d.step !== last) { last = d.step; log(`  ${id} step ${d.step}: ${s.text}`); await p.waitForTimeout(1500); await shot(`${dir}/step${d.step}`); }
      if (s.targets) {
        await p.waitForTimeout(5000);
        await shot(`${dir}/fight${d.step}`);
        const info = await p.evaluate(() => { const c = __city.gameplay.combat, S = __city.missions.staging; return c.list.filter((g) => !g.dead).map((g) => ({ clear: S.around(g.x, g.z, 3).clear(g.x, g.z, 0.12), hp: g.hp })); });
        ok(info.length > 0 && info.every((g) => g.clear), `${id}: ${info.length} gunmen standing on clear ground`);
        if (id === 'R8') await chase(dir);
        await p.evaluate(() => { const c = __city.gameplay.combat; for (const g of [...c.list]) if (!g.dead) c.hurt(g, 1000); });
        await p.waitForTimeout(800);
        continue;
      }
      if (s.evade) { const q = d.tail; if (q && q.dist < 300) await go(q.x + 500, q.z + 400, 'car'); await p.waitForTimeout(2000); continue; }
      if (s.at && d.goal) {
        const mode = s.car ? 'car' : 'person', off = s.car ? 5 : 0;
        await go(d.goal.x + off, d.goal.z, mode);
        await p.waitForTimeout(1500);
        continue;
      }
      await p.waitForTimeout(500);
    }
    log('stuck', JSON.stringify(await state()));
    await shot(`${dir}/stuck`);
    return false;
  }
  for (const [n, id] of [[7, 'R7'], [8, 'R8'], [9, 'R9']]) {
    if (PART && PART !== n) continue;
    const t = Date.now();
    ok(await play(id, `${OUT}/part${n}`), `${id} played to passed (${Math.round((Date.now() - t) / 1000)} s here)`);
  }
  ok(!errs.length, `no page errors ${JSON.stringify(errs.slice(0, 4))}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });

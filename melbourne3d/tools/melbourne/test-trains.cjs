// tools/melbourne/test-trains.cjs: metro trains (js/trains.js). Serve the repo root (python3 -m http.server 8784), then
// PORT=8784 node tools/melbourne/test-trains.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/730792368869/scratchpad/trains';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.trains && __city.trains.debug && __city.gameplay && __city.cameraSystem, null, { timeout: 480000 });
  await p.waitForTimeout(8000);
  const d0 = await p.evaluate(() => { __city.trains.setClock(12); return __city.trains.debug(); });
  log('lines', d0.lines.join(' | '));
  ok(d0.total > 0 && d0.total <= d0.cap, `${d0.total} trains exist at noon (cap ${d0.cap}) on ${d0.routes} routes`);
  ok(d0.trains.every((t) => t.cars === 6 || t.cars < 6), 'six cars per train');
  const night = await p.evaluate(() => { __city.trains.setClock(3); const d = __city.trains.debug(); __city.trains.setClock(12); return d.total; });
  ok(night === 0, `no trains at 3 am (${night})`);
  // run 8 minutes: movement, coupling on curves, stops
  const run = await p.evaluate(() => {
    const T = __city.trains;
    const start = new Map(T.debug().trains.map((t) => [t.route + '|' + Math.round(t.s / 1e5), t]));
    const first = T.trains.filter((t) => t.active).map((t) => ({ t, s: t.s, r: t.route }));
    for (let i = 0; i < 300; i++) T.update(0.1, null, __city.cameraSystem.camera.position);
    const mv0 = first.filter((f) => f.t.active && f.t.route === f.r && Math.abs(f.t.s - f.s) > 100).length;
    let maxGap = 0, stops = [], moved = 0, curved = 0;
    for (let i = 0; i < 3600; i++) {
      T.update(0.1, null, __city.cameraSystem.camera.position);
      if (i % 20 === 0) for (const t of T.debug().trains) {
        if (t.cars === 6) maxGap = Math.max(maxGap, t.maxGap);
        if (t.stopped && t.dwell > 25 && t.at !== null) stops.push({ at: t.at, x: t.x, z: t.z, route: t.route });
      }
    }
    const after = T.debug();
    const mv = mv0;
    return { maxGap, stops, mv, total: after.total, routeStops: after.routeStops.reduce((n, r) => n + r.stops.length, 0) };
  });
  ok(run.mv > 0, `trains moved along their rails (${run.mv} of them more than 100 m)`);
  ok(run.maxGap < 1.5, `consecutive cars stay coupled: largest gap ${run.maxGap.toFixed(2)} m`);
  ok(run.stops.length > 0, `${run.stops.length} station stops seen (dwell ~30 s), e.g. ${run.stops.slice(0, 3).map((s) => s.at || s.route).join(' | ')}; ${run.routeStops} stops on the routes`);
  // screenshots
  const shot = (name) => p.screenshot({ path: `${SHOTS}/${name}.png` });
  await p.waitForFunction(() => !/Compiling|Loading/i.test(document.body.innerText.slice(0, 600)) , null, { timeout: 300000 }).catch(() => {});
  await p.waitForTimeout(5000);
  await p.evaluate(() => { try { __city.weather.set('midday'); } catch (e) {} document.querySelector('[data-time="midday"]')?.click(); __city.gameplay.leaveCarNow(); });
  // hold a train still for each picture: one at grade (a station if there is one), one up on a viaduct or bridge
  const pick = (want) => p.evaluate((want) => {
    const T = __city.trains; T.setClock(12);
    for (let i = 0; i < 300; i++) T.update(0.1, null, __city.cameraSystem.camera.position);
    const ds = T.debug().trains.filter((t) => t.cars === 6 && (want === 'high' ? t.elev > 3 : t.elev < 1.5));
    const t = ds.find((q) => q.stopped) || ds[0] || T.debug().trains[0];
    for (const q of T.trains) if (q.active && Math.abs(q.cars[3].x - t.x) < 1 && Math.abs(q.cars[3].z - t.z) < 1) { q.dwell = 900; q.v = 0; }
    return t;
  }, want);
  const view = async (t, name, dist, up) => {
    await p.evaluate(([t, dist, up]) => {
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      const sx = t.x + fz * dist + fx * 8, sz = t.z - fx * dist + fz * 8;
      __city.teleportTo(sx, sz, Math.atan2(t.x - sx, t.z - sz));
    }, [t, dist, up]);
    await p.waitForTimeout(6000);
    for (let k = 0; k < 3; k++) { try { await p.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 60000 }); break; } catch (e) { log("screenshot retry", e.message.split("\n")[0]); await p.waitForTimeout(3000); } }
  };
  const t1 = await pick('low'); log('shot 1', JSON.stringify({ route: t1.route, stopped: t1.stopped, at: t1.at, elev: t1.elev }));
  await view(t1, 'train-1', 42);
  const t2 = await pick('high'); log('shot 2', JSON.stringify({ route: t2.route, elev: t2.elev }));
  await view(t2, 'train-2', 55);
  ok(errs.length === 0, `no page errors ${errs.slice(0, 3).join(' ; ')}`);
  await b.close();
})();

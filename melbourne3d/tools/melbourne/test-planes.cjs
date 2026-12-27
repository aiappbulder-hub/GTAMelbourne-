// tools/melbourne/test-planes.cjs: simulated air traffic (js/planes.js). Checks the aircraft exist and move, an airliner on the
// runway 27 approach descends toward YMML, no route dips below 400 m inside the CBD box, no page errors; saves two screenshots
// (an airliner on approach seen from the northern suburbs, and a light plane).
// Serve the repository root (python3 -m http.server 8765), then: node melbourne3d/tools/melbourne/test-planes.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const OUT = process.env.OUT || '/tmp/claude-0/s/730792368869/scratchpad/planes';
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 800, height: 450 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.planes && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(3000);

  let d0 = await p.evaluate(() => __city.planes.debug());
  ok(d0.filter((a) => a.active).length >= 2, `at least 2 aircraft (${d0.filter((a) => a.active).length}): ${d0.map((a) => a.type + ' ' + a.key + ' ' + a.altitude + 'm').join(', ')}`);
  const moved = (d) => d0.some((a, i) => a.active && Math.hypot(a.x - d[i].x, a.z - d[i].z) > 5);
  let d1 = d0;
  for (let i = 0; i < 40 && !moved(d1); i++) { await p.waitForTimeout(2000); d1 = await p.evaluate(() => __city.planes.debug()); } // (the loop starts late on software GL)
  ok(moved(d1), 'aircraft move');

  // an airliner on the runway 27 approach descends toward YMML
  const ap = await p.evaluate(() => {
    const P = __city.planes, thr = P.toWorld(144.8745, -37.6720), sl = P.slots[0];
    P.assign(0, 'app27', 0.5);
    const a = { x: sl.x, y: sl.y, z: sl.z }; P.update(5, null); const b = { x: sl.x, y: sl.y, z: sl.z };
    return { a, b, thr, dA: Math.hypot(a.x - thr[0], a.z - thr[1]), dB: Math.hypot(b.x - thr[0], b.z - thr[1]) };
  });
  ok(ap.b.y < ap.a.y && ap.dB < ap.dA && ap.dA < 30000, `airliner on approach descends toward YMML (alt ${ap.a.y.toFixed(0)} -> ${ap.b.y.toFixed(0)} m, distance ${ap.dA.toFixed(0)} -> ${ap.dB.toFixed(0)} m, YMML ${ap.thr.map(Math.round)})`);

  // nothing under 400 m inside the CBD box, on any route
  const cbd = await p.evaluate(() => {
    const P = __city.planes, box = P.CBD_BOX, bad = []; let n = 0, lowest = 1e9;
    for (const key of Object.keys(P.routes)) for (let i = 0; i <= 400; i++) {
      P.assign(0, key, i / 400); const s = P.slots[0]; n++;
      if (Math.abs(s.x) < box && Math.abs(s.z) < box) { lowest = Math.min(lowest, s.y); if (s.y < 400) bad.push(key); }
    }
    return { n, bad, lowest };
  });
  ok(cbd.bad.length === 0, `no aircraft below 400 m within the CBD box (${cbd.n} samples, lowest inside ${cbd.lowest})`);
  const ctr = await p.evaluate(() => { const P = __city.planes; return Object.entries(P.routes).map(([k, r]) => { let m = 1e9; for (const q of r.pts) m = Math.min(m, Math.hypot(q[0], q[2])); return k + ':' + (m / 1000).toFixed(1) + 'km'; }).join(' '); });
  log('closest vertex of each route to the CBD:', ctr);

  // screenshots
  await p.evaluate(() => document.querySelector('#time-midday')?.click());
  await p.waitForTimeout(1500);
  const shot = async (idx, key, frac, file, back, side, height, look) => {
    const info = await p.evaluate(([idx, key, frac, back, side, height, look]) => {
      const P = __city.planes, sl = P.slots[idx];
      P.assign(idx, key, frac); sl.speed = 0;
      const dx = Math.sin(sl.yaw), dz = Math.cos(sl.yaw), px = -dz, pz = dx;
      const cx = sl.x - dx * back + px * side, cz = sl.z - dz * back + pz * side;
      __city.gameplay.leaveCarNow(); __city.teleportTo(cx, cz, sl.yaw);
      const cs = __city.cameraSystem;
      if (!cs.__orig) { cs.__orig = cs.update.bind(cs); }
      cs.update = (dt, el) => { cs.__orig(dt, el); const c = cs.camera; c.position.set(cx, height, cz); c.lookAt(sl.x, sl.y + look, sl.z); c.updateMatrixWorld(true); };
      return { x: sl.x, y: sl.y, z: sl.z, cx, cz };
    }, [idx, key, frac, back, side, height, look]);
    await p.waitForTimeout(6000);
    await p.screenshot({ path: `${OUT}/${file}` });
    log('screenshot', file, JSON.stringify(info));
  };
  // 4 km out on the runway 27 approach (over Gladstone Park / Broadmeadows)
  const frac = await p.evaluate(() => { const r = __city.planes.routes.app27; return (r.len - 900 - 4000) / r.len; });
  await shot(0, 'app27', frac, 'airliner-approach.png', 120, 70, 150, 0);
  const lightIdx = await p.evaluate(() => __city.planes.slots.findIndex((s) => s.def.kind === 'light'));
  await shot(lightIdx, 'essendon', 0.1, 'light-plane.png', 45, 18, 405, 0);
  ok(errs.length === 0, 'no page errors ' + errs.slice(0, 3).join(' | '));
  await b.close();
})();

// tools/melbourne/test-beach.cjs: St Kilda beach (js/beach-life.js). Serve the repository root, then
// PORT=8765 node melbourne3d/tools/melbourne/test-beach.cjs. Exits 1 on a FAIL. About a minute.
const { chromium } = require('playwright');
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&freeroam`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage(), errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    const ok = (c, what) => { console.log(c ? 'PASS' : 'FAIL', what); if (!c) process.exitCode = 1; };
    await p.goto(URL_, { timeout: 100000 });
    await p.waitForFunction(() => window.__city?.beach && __city.gameplay && __city.missions, null, { timeout: 200000, polling: 500 });
    const far = await p.evaluate(() => { window.__fixedDt = 0.05; __city.selectMode('person'); return __city.beach.built; });
    ok(!far, 'nothing but the sand is built in the city');
    const walk = await p.evaluate(() => { // straight down the beach on foot: no step over 0.4 m until the wading line
      const B = __city.beach, cm = __city.controllerManager, out = []; let last = null, worst = 0;
      for (let d = -6; d < 50; d += 0.5) { const q = B.P(100, d), h = cm.getGroundHeight(q.x, q.z, 'person'); if (last !== null) worst = Math.max(worst, Math.abs(h - last)); last = h; out.push(h); }
      return { worst, top: out[0], end: last };
    });
    ok(walk.worst < 0.4 && walk.top > 0 && walk.end < -4.8, `promenade to water on foot: ${walk.top.toFixed(2)} to ${walk.end.toFixed(2)} m, biggest step ${walk.worst.toFixed(2)}`);
    await p.evaluate(() => { const q = __city.beach.P(100, 12); __city.teleportTo(q.x, q.z, -1.2); document.querySelector('[data-time="midday"]').click(); });
    ok(await p.waitForFunction(() => __city.beach.life?.group.visible, null, { timeout: 30000 }).then(() => true, () => false), 'the beach comes to life near it');
    await p.waitForTimeout(3000);
    const s = await p.evaluate(() => { const L = __city.beach.life; return { ...L.cost(), small: L.people.filter((a) => a.rig.s * 1.75 < 1.6).length, air: L.people.filter((a) => !a.pose && a.rig.placed && Math.abs(Math.min(a.rig.feet[0].py, a.rig.feet[1].py) - __city.beach.sandAt(a.x, a.z)) > 0.25 && __city.beach.sandAt(a.x, a.z) !== null).length, kinds: ['pose', 'walk', 'paddle', 'cricket', 'guard'].map((k) => k + ' ' + L.people.filter((a) => a[k]).length).join(', ') }; });
    ok(s.people >= 35 && !s.small && !s.air, `${s.people} adults (${s.kinds}), none under 1.6 m, ${s.air} off the ground`);
    ok(s.draws <= 18 && s.tris < 130000, `${s.draws} draws, ${s.tris} triangles`);
    // a shot: they get up, run, and come back to their towels
    await p.evaluate(() => { const q = __city.beach.P(105, 20); __city.trafficSystem.scarePeds(q.x, q.z, 40, 10); });
    await p.waitForTimeout(500);
    const ran = await p.waitForFunction(() => { const L = __city.beach.life, m = L.people.filter((a) => a.st === 'run' && Math.hypot(a.x - a.hx, a.z - a.hz) > 5); return m.length > 12 && m.some((a) => a.pose); }, null, { timeout: 60000 }).then(() => true, () => false);
    ok(ran, 'they get up and run from a shot');
    const back = await p.evaluate(() => { // (stepped here, not drawn: they walk back at 1.45 m/s)
      const B = __city.beach, cam = __city.cameraSystem.camera.position, busy = () => B.life.people.filter((a) => a.st !== 'home' || (a.pose && a.up > 0)); let t = 0;
      while (busy().length && t < 90) { B.update(0.1, cam); t += 0.1; }
      return { t: Math.round(t), left: busy().map((a) => `${a.i} ${a.st} ${a.up}`) };
    });
    ok(!back.left.length, `and are settled again ${back.t} s later ${back.left.slice(0, 4).join(', ')}`);
    await p.evaluate(() => __city.teleportTo(13, 264, 0));
    ok(await p.waitForFunction(() => !__city.beach.life.group.visible, null, { timeout: 30000 }).then(() => true, () => false), 'hidden again from the city');
    ok(!errs.length, `no page errors ${errs.slice(0, 2).join(' | ')}`);
  } finally { await b.close(); }
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });

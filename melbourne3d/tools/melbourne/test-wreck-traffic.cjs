// tools/melbourne/test-wreck-traffic.cjs: traffic stops for, and goes round, cars standing in the road (blown up, stalled, left behind)
// instead of driving into them. Serve the repo root on 8765. OUT=/dir: a screenshot.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp', URL0 = process.env.URL0 || 'http://localhost:8765/melbourne3d/index.html?old';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL0 + '?webgl&quality=low&nogovern&nointro&nofilm&eotraffic');
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(480, 270)?.tagName === 'CANVAS', null, { timeout: 100000 });
  await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-520, 6, 0); }); await p.waitForTimeout(3000);
  const r = await p.evaluate(() => {
    const c = __city, T = c.trafficSystem, pe = c.controllerManager.entities.person; let t = performance.now() / 1000;
    const step = () => { t += 1 / 30; T.update(1 / 30, t, pe.position, pe, 'person', c.cameraSystem.camera); };
    const box = (v) => { const y = v.yaw + (v.yawOffset || 0), f = [Math.sin(y), Math.cos(y)]; return { x: v.x, z: v.z, f, l: (v.halfL ?? v.half) - 0.15, w: v.halfWidth - 0.1 }; };
    const hit = (A, B) => { for (const [ax, az] of [A.f, [A.f[1], -A.f[0]], B.f, [B.f[1], -B.f[0]]]) { const e = (q) => q.l * Math.abs(q.f[0] * ax + q.f[1] * az) + q.w * Math.abs(q.f[1] * ax - q.f[0] * az); if (Math.abs((A.x - B.x) * ax + (A.z - B.z) * az) > e(A) + e(B)) return false; } return true; };
    for (let i = 0; i < 300; i++) step();
    // wreck cars in moving traffic, one at a time, mid-block, with somebody coming up behind
    const wrecks = [], pairs = new Set(); let round = 0, passed = 0, frames = 0, through = 0, most = 0; const was = new Map();
    for (let i = 0; i < 5400; i++) {
      step();
      if (i % 450 === 0 && wrecks.length < 8) {
        const v = T.cars.filter((q) => q.edge && !q.conn && !q.driven && q.s > 25 && q.edge.len - q.s > 20 && Math.hypot(q.x - pe.position.x, q.z - pe.position.z) < 220).sort((a, d) => d.speed - a.speed)[0];
        if (v) { v.edge = null; v.parked = true; v.speed = 0; v.acc = 0; v.burnt = true; v.paint0 = v.paint; v.paint = [0.015, 0.015, 0.016]; wrecks.push(v); }
      }
      frames++;
      for (const w of wrecks) { const B = box(w); for (const v of [...T.cars, ...(T.buses || [])]) { if (v === w || !v.edge) continue; if (Math.abs(v.x - w.x) > 12 || Math.abs(v.z - w.z) > 12) continue; if (hit(box(v), B)) { through++; pairs.add(v.ci + ':' + w.ci); } } }
      for (const v of T.cars) { if (v.around && !was.get(v)) round++; if (!v.around && was.get(v) && v.edge && v.aroundT < 25) passed++; was.set(v, !!v.around); if (v.edge) most = Math.max(most, v.wait); }
    }
    window.__w = wrecks[0];
    return { wrecks: wrecks.length, touching: +(through / frames).toFixed(4), pairs: pairs.size, pulledOut: round, gotPast: passed, longestWait: +most.toFixed(0), out: T.cars.filter((v) => v.edge).length };
  });
  console.log(JSON.stringify(r));
  ok(r.wrecks > 3 && r.touching < 0.02 && r.pairs <= 1, 'nobody drives into a wreck'); ok(r.pulledOut > 0 && r.gotPast > 0, 'cars pull out and get past');
  await p.evaluate(() => { const w = window.__w, P = __city.controllerManager.entities.person; P.position.set(w.x + 5, w.gy, w.z + 4); P.heading = Math.atan2(-5, -4); }); await p.waitForTimeout(3500);
  await p.screenshot({ path: OUT + '/wreck.jpg', type: 'jpeg', timeout: 60000 });
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2))); await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

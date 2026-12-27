// tools/melbourne/test-road-smooth.cjs: the roads and freeways are smooth, over the whole map. Serve the repo root (PORT, default
// 8765), then: node tools/melbourne/test-road-smooth.cjs
//  1. (no game, ~20 s) road-smooth-measure.mjs: grade jumps and steps down every street and freeway lane, corners and
//     wobble along every freeway edge.
//  2. (the game; skip with NODRIVE=1) the player's car is taken at 60 to 90 km/h down four streets and three freeways and its
//     body height is read every frame: what the player feels.
const { chromium } = require('playwright'); const PORT = process.env.PORT || 8765, AT = `http://localhost:${PORT}/melbourne3d/`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const html = await (await fetch(AT + 'index.html?old')).text(), map = html.match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
  await p.route('**/road-smooth-blank.html*', (r) => r.fulfill({ contentType: 'text/html', body: map }));
  await p.goto(AT + 'road-smooth-blank.html?quality=low');
  const m = await p.evaluate(async () => (await import('/melbourne3d/tools/melbourne/road-smooth-measure.mjs')).measure('/melbourne3d/js/'));
  console.log(JSON.stringify(m, null, 1).replace(/\n\s{3,}/g, ' '));
  ok(m.streets.jumpsPerKm['>0.5%'] < 0.1, 'streets: no grade kinks'); ok(m.freeways.jumpsPerKm['>1%'] < 0.5 && m.freeways.steps < 20, 'freeways: no bumps in any lane');
  ok(m.edge.wobble < 60 && m.edge.over4 < 15 && m.edge.joins === 0, 'freeway edges: no wobble, corners or steps at the joins');
  if (!process.env.NODRIVE) {
    await p.goto(AT + 'index.html?old&webgl&quality=low&nogovern&nointro&nofilm', { timeout: 120000 });
    await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 300000 });
    const r = await p.evaluate(async () => {
      const c = __city, C = c.controllerManager, { GEO } = await import('/melbourne3d/js/melbourne-geodata.js'); c.renderer.setAnimationLoop(null); c.selectMode('car');
      const line = (name) => { const q = GEO.roads.filter((r) => r[0] === name).map((r) => r[5]).sort((a, d) => len(d) - len(a))[0]; return Array.from({ length: q.length / 2 }, (_, i) => [q[i * 2], q[i * 2 + 1]]); };
      const len = (q) => { let s = 0; for (let i = 2; i < q.length; i += 2) s += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]); return s; };
      const roads = ['LYGON STREET', 'COLLINS STREET', 'ALBERT STREET', 'VICTORIA STREET'].map((n) => [n, line(n), 17]);
      for (const wi of [5, 67, 113]) { const w = c.freeways.ways[wi]; roads.push([w.name + ' ' + wi, w.S.map((s) => [s.x + s.nx * 2, s.z + s.nz * 2, s.y]), 25]); }
      const car = C.entities.car, out = [];
      for (const [name, P, v] of roads) {
        const dt = 1 / 60; let i = 0, d = 0, Y = [], pitch = [], sink = 0;
        car.position.set(P[0][0], P[0][2] ?? C.getGroundHeight(P[0][0], P[0][1], 'car'), P[0][1]); car.rideY = undefined;
        for (let n = 0; n < 6000 && i + 1 < P.length; n++) {
          const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az);
          if (d >= L) { d -= L; i++; n--; continue; }
          car.position.x = ax + (bx - ax) * d / L; car.position.z = az + (bz - az) * d / L; car.heading = Math.atan2(bx - ax, bz - az); car.speed = 0; car.vx = car.vz = car.angularVel = 0;
          C.updateCar(dt); d += v * dt;
          if (n > 60) { Y.push(car.position.y); pitch.push(car.kerbPitch || 0); }
          const g = c.freeways.surfaceAt(car.position.x, car.position.z, car.position.y) ?? C.getGroundHeight(car.position.x, car.position.z, 'car'); if (n > 60) sink = Math.max(sink, Math.abs(car.position.y - g));
        }
        let bumps = 0, worst = 0; // vertical acceleration of the body over 3 m/s2 (a 1 mm break at 60 fps)
        for (let k = 1; k + 1 < Y.length; k++) { const a = Math.abs(Y[k + 1] + Y[k - 1] - 2 * Y[k]) / dt / dt; if (a > 3) bumps++; worst = Math.max(worst, a); }
        out.push({ name, km: +(Y.length * v * dt / 1000).toFixed(2), jolts: bumps, worst: +worst.toFixed(1), offRoad: +sink.toFixed(3) });
      }
      return out;
    });
    console.log(r.map((q) => JSON.stringify(q)).join('\n'));
    if (!process.env.REPORT) ok(r.every((q) => q.jolts < 12 * Math.max(1, q.km) && q.worst < 12), 'driven: no jolts');
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2))); await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });

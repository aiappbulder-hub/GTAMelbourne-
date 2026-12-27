// The racing line to the waypoint (js/road-line.js): in the left lane, on the road, one draw call, hidden when it should be.
// Serve the repo root, then: URL=... node tools/melbourne/test-road-line.cjs   (SHOTS=dir for pictures)
const { chromium } = require('playwright');
const BASE = process.env.URL || `http://localhost:${process.env.PORT || 8790}/melbourne3d/index.html?old`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`${BASE}?webgl&quality=low&nogovern&nointro&nofilm&freeroam`, { timeout: 180000 });
  await p.waitForFunction(() => window.__city?.gameplay && window.__city.roadLine && window.__city.autoDrive, null, { timeout: 480000 });
  await p.waitForTimeout(8000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  // put the car at (x, z), set the waypoint, build the line
  const at = (from, to, speed = 0, y = null) => p.evaluate(({ from, to, speed, y }) => {
    const C = __city, cm = C.controllerManager;
    if (cm.activeMode !== 'car') cm.setMode('car');
    const car = cm.entities.car;
    C.mapSystem.waypoint = { x: to[0], z: to[1], custom: true, name: 'test' }; C.mapSystem.route = null;
    C.teleportTo(from[0], from[1], 0);
    if (y !== null) car.position.y = y;
    let r = C.mapSystem.updateRoute(car);
    const a = r.pts[0], n = r.pts.find((q) => Math.hypot(q.x - a.x, q.z - a.z) > 6) || r.pts[1];
    car.heading = Math.atan2(n.x - a.x, n.z - a.z); car.mesh.rotation.y = car.heading; car.speed = speed;
    C.roadLine.update(0.001); C.roadLine.mesh.visible && C.roadLine.update(0.2);
    // how far left of the route's centreline each sample lies, against the left lane there
    const off = [], lift = [];
    for (const q of C.roadLine.points().slice(4, 70)) {
      lift.push(Math.abs(q.y - cm.getGroundHeight(q.x, q.z, 'car', q.y)));
      const s = C.mapSystem.gps.snap(q.x, q.z);
      let best = null;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], c = r.pts[i + 1], dx = c.x - a.x, dz = c.z - a.z, L = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (L * L)));
        const d = Math.hypot(q.x - a.x - dx * t, q.z - a.z - dz * t);
        if (!best || d < best.d) best = { d, left: ((q.x - a.x) * dz - (q.z - a.z) * dx) / L };
      }
      const w = Math.min(24, s.link.w || 8), lanes = Math.max(1, s.link.lanes || 1);
      const want = s.link.dir ? (lanes > 1 && !(lanes % 2) ? w / (2 * lanes) : 0) : Math.min(w / 4, 4.5);
      off.push(Math.abs(best.left - want));
    }
    off.sort((a, b) => a - b);
    const col = C.roadLine.mesh.geometry.attributes.color.array;
    let red = 0; for (let i = 0; i < col.length; i += 4) if (col[i + 1] < 0.2 && col[i] > 0.9) red++;
    return { visible: C.roadLine.mesh.visible, count: C.roadLine.count, mid: off[off.length >> 1], p80: off[Math.floor(off.length * 0.8)], lift: Math.max(...lift), red, length: r.length };
  }, { from, to, speed, y });
  // a picture: the game's own loop draws it (the car held still)
  const shot = async (name, speed = 0) => {
    if (!process.env.SHOTS) return;
    // the car stood on the line looking along it, the colours for `v` m/s, then the line held as it is
    await p.evaluate((v) => {
      const C = __city, car = C.controllerManager.entities.car, rl = C.roadLine, P = rl.points(), a = P[4], c = P[9];
      C.teleportTo(a.x, a.z, Math.atan2(c.x - a.x, c.z - a.z)); car.position.y = a.y; car.speed = v; rl.update(0.2); rl.update(0.2); car.speed = 0;
      rl.real = rl.update; rl.update = () => {};
    }, speed);
    await p.waitForTimeout(7000);
    await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    await p.evaluate(() => { const rl = __city.roadLine; if (rl.real) rl.update = rl.real; });
  };
  const r = await at([-1500, 100], [900, -900]);
  console.log('city', JSON.stringify(r));
  ok(r.visible && r.count > 60, 'the line appears with a waypoint');
  ok(r.mid < 0.6, `in the left lane (median ${r.mid.toFixed(2)} m, 80% within ${r.p80.toFixed(2)} m of the route's lane)`);
  ok(r.lift < 0.3, `on the road (${r.lift.toFixed(2)} m at most)`);
  await shot('line-city');
  const meshes = await p.evaluate(() => { let n = 0, g = 0; __city.scene.traverse((o) => { if (o.name === 'RoadLine') { n++; g += o.geometry.groups.length || 1; } }); return [n, g, Array.isArray(__city.roadLine.mesh.material)]; });
  ok(meshes[0] === 1 && meshes[1] === 1 && !meshes[2], 'one mesh, one draw call');
  // before a bend, fast
  let red = null;
  for (const [from, to] of [[[-1500, -250], [-2000, 150]], [[-900, 500], [-1300, 950]], [[5, 250], [-700, -420]]]) {
    const q = await at(from, to, 45);
    if (q.red > 6) { red = q; break; }
  }
  ok(!!red, 'red ahead of a corner the car is too fast for');
  await shot('line-corner-red', 45);
  const paint = (fn) => p.evaluate(fn);
  await at([-1500, 100], [900, -900]);
  ok(await paint(() => { const C = __city; C.controllerManager.setMode('person'); C.roadLine.update(0.2); const v = C.roadLine.mesh.visible; C.controllerManager.setMode('car'); return !v; }), 'hidden on foot');
  ok(await paint(() => { const C = __city; document.body.classList.add('cutscene'); C.roadLine.update(0.2); const v = C.roadLine.mesh.visible; document.body.classList.remove('cutscene'); return !v; }), 'hidden in a cut scene');
  ok(await paint(() => { const C = __city, btn = document.querySelector('[data-opt="roadLine"]'); btn.click(); C.roadLine.update(0.2); const off = !C.roadLine.mesh.visible; btn.click(); C.roadLine.update(0.2); return off && C.roadLine.mesh.visible; }), 'the Road line switch works');
  ok(await paint(() => { const C = __city; C.mapSystem.waypoint = null; C.roadLine.update(0.2); return !C.roadLine.mesh.visible; }), 'hidden with no route');
  // freeway and ramp: on a deck
  const deck = await p.evaluate(() => {
    const F = __city.freeways, main = F.ways.find((w) => w.kind === 0 && w.S.length > 60 && w.S[20].h > 3 && !w.S[20].cov), ramp = F.ways.find((w) => w.kind === 1 && w.S.length > 20 && w.S[8].h > 1.5 && !w.S[8].cov);
    return [main, ramp].map((w, k) => { const i = k ? 6 : 15, s = w.S[i], e = w.S[w.S.length - 1], o = -s.hw + 2.4; return { from: [s.x + s.nx * o, s.z + s.nz * o], to: [e.x, e.z], y: s.y + 0.05 }; });
  });
  for (const [k, name] of ['line-freeway', 'line-ramp'].entries()) {
    const d = deck[k], q = await at(d.from, d.to, 0, d.y);
    console.log(name, JSON.stringify(q));
    ok(q.visible && q.lift < 0.3, `${name}: drawn on the deck`);
    await shot(name);
  }
  ok(!errs.length, `no page errors ${errs.slice(0, 3)}`);
  await b.close();
})();

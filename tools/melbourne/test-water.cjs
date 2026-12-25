// Swimming, cars in the water and jetskis (js/swim.js, js/jetski.js, js/waterways.js). PASS/FAIL lines, exit 1 on a failure.
//   node tools/melbourne/test-water.cjs http://localhost:8804   (needs playwright)
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8804', shots = process.env.SHOTS;
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? '  (' + JSON.stringify(extra) + ')' : ''}`); };
(async () => {
  const T0 = Date.now();
  const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await br.newPage({ viewport: shots ? { width: 640, height: 360 } : { width: 320, height: 180 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.addInitScript(() => { window.__fixedDt = 0.04; });
  await page.goto(`${base}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro${process.env.Q || ''}`);
  await page.waitForFunction(() => document.getElementById('loading-overlay')?.classList.contains('hidden') || (window.__city?.jetskis && window.__loaderDoneResolve === undefined && document.querySelector('.hidden#loading-overlay')), null, { timeout: 170000 }).catch(() => {});
  await page.waitForFunction(() => window.__city?.jetskis && window.__city.cameraSystem.initialized, null, { timeout: 60000 });
  await page.evaluate(() => {
    const c = window.__city, cm = c.controllerManager;
    if (c.missionSystem) c.missionSystem.storyMode = false;
    const p = cm.entities.person;
    window.W = {
      c, cm, p, pos: () => [p.position.x, p.position.y, p.position.z].map((v) => +v.toFixed(2)),
      // steps the player alone (no drawing): n frames with the keys held, the view looking along `yaw`
      run(n, keys, yaw, stop) { for (let i = 0; i < n; i++) { Object.assign(cm.keys, { forward: 0, backward: 0, left: 0, right: 0, jump: false, sprint: false }, keys); if (yaw !== undefined) cm.cameraYaw = yaw; cm.update(0.04, i * 0.04, null); c.swim.update(0.04); c.jetskis.update(0.04); if (stop?.()) return i; } return n; },
      foot(x, z, h = 0) { c.selectMode?.('person'); cm.setMode('person'); cm.placePerson(x, cm.getGroundHeight(x, z, 'person', 1), z, h); p.airborne = false; }
    };
  });
  const run = (f, a) => page.evaluate(f, a);
  const shot = async (name, wait = 900) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${shots}/${name}.png` }); };
  void shot;

  // 1. off the quay at Southbank, a swim, and out again
  let r = await run(() => { const { cm, c, p } = W; W.foot(-260, 441.5, Math.PI); const y0 = p.position.y; const n = W.run(140, { forward: 1 }, Math.PI, () => c.swim.swimming); return { n, y0, at: W.pos(), swim: c.swim.swimming }; });
  check(r.swim && r.at[1] < -5, 'walks off the quay and swims', r);
  r = await run(() => { const a = W.pos(); W.run(50, { forward: 1, sprint: true }, Math.PI); const v = W.p.speed; W.run(60, {}, Math.PI); const b = W.pos(); W.c.gameplay.fire(); return { a, b, v, still: W.p.speed, gun: W.cm.aiming }; });
  check(r.v > 3 && r.v < 5 && r.still < 0.3 && r.a[2] - r.b[2] > 4, 'freestyle, then treads water', r);
  r = await run(() => { const n = W.run(500, { forward: 1, sprint: true }, 0, () => !W.c.swim.active && !W.p.move && W.p.position.y > -0.5); W.run(20, {}, 0); return { n, at: W.pos() }; });
  check(r.at[1] > -0.1 && r.at[1] < 1 && r.at[2] > 436, 'climbs out over the quay wall', r);
  // 2. banks everywhere: 40 swimmers dropped along the river, the harbour and the lake all get out
  r = await run(async () => {
    const { waterAt, edgeNear } = await import('./js/waterways.js');
    const bad = []; let n = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [x0, x1, z0, z1] of [[-1300, 700, 150, 760], [-2900, -1850, -700, 300], [-1250, -420, 2550, 4200], [700, 2400, 700, 2300]]) for (let i = 0; i < 10; i++) {
      let x, z, e; for (let k = 0; k < 400; k++) { x = x0 + (x1 - x0) * rnd(); z = z0 + (z1 - z0) * rnd(); if (waterAt(x, z) !== null && (e = edgeNear(x, z, 9))) break; e = null; }
      if (!e) continue;
      n++; W.cm.setMode('person'); W.c.swim.drop(x, z, 0); W.run(2, {}, 0);
      // (straight at the nearest bank, then square on to it, as a player would)
      let t = 0, yaw = 0, out = false;
      for (; t < 21 && !out; t++) { const P = W.p.position, q = edgeNear(P.x, P.z, 40); if (q) yaw = q.d > 1.2 ? Math.atan2(q.x - P.x, q.z - P.z) : Math.atan2(q.nx, q.nz); out = W.run(20, { forward: 1 }, yaw, () => !W.c.swim.active && !W.p.move) < 20; }
      if (!out) bad.push([x | 0, z | 0, W.pos()]);
    }
    return { n, bad };
  });
  check(r.n >= 25 && !r.bad.length, 'nobody gets stuck: every bank tried can be climbed', r);
  // 3. the bridge is not water; the beach slopes in and out
  r = await run(() => { W.foot(10, 397, 0); W.run(20, { forward: 1 }, 0); const a = W.pos(), s = W.c.swim.active; W.foot(-1380, 5150, 0); return { a, s }; });
  check(!r.s && r.a[1] > -0.3, 'walking over Princes Bridge is not swimming', r);
  r = await run(async () => {
    const { GEO } = await import('./js/melbourne-geodata.js'), { beachAt, edgeNear, waterAt } = await import('./js/waterways.js');
    let e = null; for (let i = 0; i + 1 < GEO.coast.length && !e; i += 2) { const x = GEO.coast[i], z = GEO.coast[i + 1]; if (z > 4700 && z < 5150 && x < -1200 && x > -2300) e = edgeNear(x + 1, z + 1, 9); }
    if (!e) return { none: true };
    const yaw = Math.atan2(-e.nx, -e.nz); W.foot(e.x + e.nx * 0.6, e.z + e.nz * 0.6, yaw);
    let low = 9, wade = 0; W.run(400, { forward: 1 }, yaw, () => { low = Math.min(low, W.p.position.y); if (!W.c.swim.active && W.p.position.y < -4.6) wade++; return W.c.swim.swimming; });
    const swim = W.c.swim.swimming, out = W.pos(); W.run(40, { forward: 1 }, yaw); W.run(500, { forward: 1 }, yaw + Math.PI, () => W.p.position.y > -0.3);
    W.beach = [e.x, e.z, yaw];
    return { swim, wade, out, back: W.pos() };
  });
  check(r.swim && r.wade > 2 && r.back[1] > -0.4, 'wades in from the beach, swims, and walks out', r);
  // nothing that crosses the water is taken for it: the freeways' decks and tunnels, the road bridges, every place the jobs send you
  r = await run(async () => {
    const { FREEWAYS } = await import('./js/freeway-data.js'), { ROADS } = await import('./js/city-config.js'), { PLACES } = await import('./js/story/places.js'), { waterAt } = await import('./js/waterways.js');
    const { cm, c } = W, bad = []; let ways = 0, roads = 0, places = 0;
    for (const w of FREEWAYS.ways) for (let i = 0; i + 3 < w[4].length; i += 4) {
      const [x, z, y] = w[4].slice(i, i + 3); if (waterAt(x, z) === null) continue;
      ways++; const g = cm.getGroundHeight(x, z, 'car', y); if (c.swim.open(x, Math.abs(g - y) < 4 ? g : y, z) !== null) bad.push([w[0], x | 0, z | 0, y, +g.toFixed(1)]);
    }
    for (const q of ROADS) for (let i = 0; i + 1 < q.pts.length; i++) for (let k = 0; k < 1; k += 0.1) {
      const a = q.pts[i], b = q.pts[i + 1], x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k; if (waterAt(x, z) === null) continue;
      roads++; const g = cm.getGroundHeight(x, z, 'car', 0); if (c.swim.open(x, g, z) !== null) bad.push([q.name, x | 0, z | 0, +g.toFixed(1)]);
    }
    for (const [k, p] of Object.entries(PLACES)) { places++; if (c.swim.open(p.x, cm.getGroundHeight(p.x, p.z, 'person', 1), p.z) !== null) bad.push([k, p.x, p.z]); }
    return { ways, roads, places, n: bad.length, bad: bad.slice(0, 12) };
  });
  check(r.ways > 20 && r.roads > 5 && !r.n, 'freeways, tunnels, road bridges and job places over the water are dry', r);
  // 4. a car in the river
  r = await run(() => {
    const { cm, c } = W; W.foot(-262, 460, Math.PI); cm.setMode('car'); const car = cm.entities.car; car.position.set(-262, 0, 462); car.heading = Math.PI; car.speed = 0; car.vx = car.vz = 0;
    c.gameplay && (cm.entities.car.mesh.visible = true);
    const n = W.run(400, { forward: 1 }, Math.PI, () => c.swim.sunk); const sank = c.swim.sunk; let low = 0;
    const m = W.run(300, {}, Math.PI, () => { low = Math.min(low, car.position.y); return cm.activeMode === 'person'; });
    return { n, sank, m, low, mode: cm.activeMode, swim: c.swim.swimming, me: W.pos(), car: [car.position.x | 0, +car.position.y.toFixed(1), car.position.z | 0] };
  });
  check(r.sank && r.low < -4.8 && r.mode === 'person' && r.swim && r.car[1] > -0.5, 'a car floats, sinks, and its driver swims out', r);
  // 5. jetskis
  for (const id of ['southbank', 'birrarung', 'docklands', 'stkilda']) {
    r = await run((id) => {
      const { cm, c } = W, J = c.jetskis, P = J.pontoons.find((p) => p.id === id); if (!P) return { none: true };
      const e = P.e; if (e) W.foot(e.x + e.nx * 1.2, e.z + e.nz * 1.2, 0); else W.foot(-1700, 5208, 0);
      J.update(0.04); const o = J.near(W.p.position.x, W.p.position.z), ok = o && J.mount(o); W.run(10, {}, 0);
      let top = 0, air = 0, dry = 0; W.run(260, { forward: 1 }, 0, () => { top = Math.max(top, Math.abs(J.ent.speed)); if (J.state.air) air++; if (c.swim.open(J.ent.position.x, J.ent.position.y, J.ent.position.z) === null) dry++; });
      W.run(120, { forward: 1, left: 1 }, 0, () => { if (c.swim.open(J.ent.position.x, J.ent.position.y, J.ent.position.z) === null) dry++; });
      return { near: !!o, ok: !!ok, mode: cm.activeMode, top: +top.toFixed(1), air, dry, y: +J.ent.position.y.toFixed(1), at: [J.ent.position.x | 0, J.ent.position.z | 0] };
    }, id);
    check(r.ok && r.mode === 'jetski' && r.top > 9 && r.dry < 6 && r.y < -3, `jetski at ${id}: on from the quay, off along the water and stays on it`, r);
    if (r.mode === 'jetski') { const q = await run(() => { W.run(260, { backward: 1 }, 0, () => Math.abs(W.c.jetskis.ent.speed) < 2); W.c.jetskis.ent.speed = 0; W.c.jetskis.dismount(); W.run(5, {}, 0); return { m: W.cm.activeMode, s: W.c.swim.swimming, at: W.pos() }; }); check(q.m === 'person', 'and off it again', q); }
  }
  // 6. under the bridges, bank to bank of the reach, at speed
  r = await run(() => {
    const { cm, c } = W, J = c.jetskis; W.foot(-300, 436, 0); const k = J.skis[0]; k.x = -300; k.z = 415; k.h = -Math.PI / 2; W.p.position.set(-300, -4, 412); J.mount(k); J.ent.heading = Math.PI / 2;
    let hit = 0; const e = J.ent; let min = 99;
    W.run(900, { forward: 1 }, 0, () => { const pt = [[-300, 415], [-150, 400], [-60, 395], [10, 392], [90, 420], [200, 480]].find(([x]) => x > e.position.x + 8); if (!pt) return true; e.heading = Math.atan2(pt[0] - e.position.x, pt[1] - e.position.z); return false; });
    return { x: e.position.x | 0, z: e.position.z | 0, y: +e.position.y.toFixed(2), v: +e.speed.toFixed(1), mode: cm.activeMode };
  });
  check(r.x > 60 && r.mode === 'jetski', 'rides under Princes Bridge', r);
  check(!errs.length, 'no page errors', errs.slice(0, 5));
  console.log(`${((Date.now() - T0) / 1000).toFixed(0)} s`);
  console.log(await run(() => JSON.stringify({ calls: W.c.renderer.info.render.drawCalls, tris: W.c.renderer.info.render.triangles })));
  await br.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

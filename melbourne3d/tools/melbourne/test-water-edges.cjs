// Water and the edges of the map: a car driven down the bay's sand goes in and a person swims (never left standing on the sea
// or under the world); no armed man walks on water; the West Gate turns back on its loop and CityLink's closed end turns a
// car round. ?webgl quality=potato. Serve the repo root, PORT (default 8765).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' })).newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=potato&nogovern&nointro&nofilm&freeroam&nopolice`);
  await p.waitForFunction(() => window.__city?.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 400000 });
  await p.waitForTimeout(3000);
  const r = await p.evaluate(async () => {
    const C = __city, cm = C.controllerManager, S = cm.water, car = cm.entities.car, P = cm.entities.person, combat = C.gameplay.combat;
    const W = await import('/melbourne3d/js/waterways.js'), M = await import('/melbourne3d/js/melbourne-config.js');
    const { GEO } = await import('/melbourne3d/js/melbourne-geodata.js'), { FREEWAYS } = await import('/melbourne3d/js/freeway-data.js');
    const { terrainHeight: T } = await import('/melbourne3d/js/terrain.js');
    const out = { bay: [], guns: { steps: 0, wet: 0 } };
    const put = (x, z, y, h, v) => { cm.setMode('car'); car.position.set(x, y, z); car.heading = h; car.speed = v; car.vx = car.vz = 0; car.rideY = y; car._roadY = undefined; car.kerbPitch = car.kerbRoll = 0; };
    // straight down the beach into the bay, by car and on foot
    const c = GEO.coast;
    for (let i = 0; i + 3 < c.length && out.bay.length < 6; i += 2 * Math.ceil(c.length / 2 / 40)) {
      const L = Math.hypot(c[i + 2] - c[i], c[i + 3] - c[i + 1]) || 1, mx = (c[i] + c[i + 2]) / 2, mz = (c[i + 1] + c[i + 3]) / 2, nx = -(c[i + 3] - c[i + 1]) / L, nz = (c[i + 2] - c[i]) / L;
      const s = M.getIslandBoundsAtZ(mz);
      if (mx < s.westX + 40 || mx > s.eastX - 40 || mz > M.ISLAND_BOUNDS.maxZ - 40 || W.waterAt(mx + nx * 30, mz + nz * 30) === null || W.waterAt(mx - nx * 12, mz - nz * 12) !== null) continue;
      const h = Math.atan2(nx, nz), res = {};
      let x = mx - nx * 12, z = mz - nz * 12;
      put(x, z, cm.getGroundHeight(x, z, 'car'), h, 14); cm.keys.forward = 1;
      let afloat = 0;
      for (let k = 0; k < 180; k++) {
        if (cm.activeMode === 'car') { if (!S.sinking(0.05)) { cm.updateCar(0.05, 0); S.car(0.05); } if (!S.sunk && car.position.y > -1 && W.waterAt(car.position.x, car.position.z) !== null && W.beachAt(car.position.x, car.position.z) !== null && Math.hypot(car.position.x - mx, car.position.z - mz) > 8) afloat++; }
        else cm.updatePerson(0.05);
      }
      res.car = { swimming: S.swimming, y: +P.position.y.toFixed(1), overTheSea: afloat };
      x = mx - nx * 4; z = mz - nz * 4;
      cm.setMode('person'); cm.placePerson(x, cm.getGroundHeight(x, z), z, h); cm.cameraYaw = h; cm.keys.forward = 1;
      let low = 0, pops = 0, last = P.position.y;
      for (let k = 0; k < 280; k++) { cm.updatePerson(0.05); low = Math.min(low, P.position.y); if (P.position.y - last > 1) pops++; last = P.position.y; }
      cm.keys.forward = 0;
      res.person = { y: +P.position.y.toFixed(1), low: +low.toFixed(1), pops };
      out.bay.push(res);
    }
    // gunmen across the water from the player, and one put in the middle of it
    const wet = (x, z) => S.wet(x, z, cm.getGroundHeight(x, z, 'person'));
    const sites = [];
    for (let z = -600; z < 2500 && sites.length < 4; z += 97) for (let x = -2500; x < 1200 && sites.length < 4; x += 31) {
      if (wet(x, z) || W.waterAt(x + 8, z) === null) continue;
      let k = 8; while (k < 140 && wet(x + k, z)) k += 3;
      if (k < 30 || k >= 140 || sites.some((s) => Math.hypot(s[0] - x, s[1] - z) < 300)) continue;
      sites.push([x, z, x + k + 2]);
    }
    cm.setMode('person');
    const onWater = (q) => { const y = cm.getGroundHeight(q.x, q.z, 'person'); return S.open(q.x, y, q.z) !== null; };
    for (const [ax, z, bx] of sites) {
      combat.clear();
      cm.placePerson(ax - 2, cm.getGroundHeight(ax - 2, z), z, 0);
      const g = combat.spawn({ x: bx, z, aggro: true, sight: 200 }), m = combat.spawn({ x: (ax + bx) / 2, z, aggro: true, sight: 200 });
      for (let i = 0; i < 300; i++) { P.health = 100; combat.update(0.05); for (const q of [g, m]) { out.guns.steps++; if (onWater(q)) out.guns.wet++; } }
    }
    combat.clear();
    // the West Gate: along the westbound deck, round the loop and back
    const path = (w) => { const q = FREEWAYS.ways[w][4], o = []; for (let i = 0; i < q.length; i += 4) o.push([q[i], q[i + 1], q[i + 2] + T(q[i], q[i + 1])]); return o; };
    const pts = [...path(1), ...path(FREEWAYS.ways.length - 1).slice(1), ...path(2).slice(1)];
    put(pts[0][0], pts[0][1], pts[0][2] + 0.05, Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), 12);
    let i = 1, below = 0;
    for (let s = 0; s < 3600 && i < pts.length; s++) {
      const q = car.position;
      while (i < pts.length - 1 && Math.hypot(pts[i][0] - q.x, pts[i][1] - q.z) < 14) i++;
      if (i === pts.length - 1 && Math.hypot(pts[i][0] - q.x, pts[i][1] - q.z) < 10) break;
      const d = Math.atan2(pts[i][0] - q.x, pts[i][1] - q.z) - car.heading;
      car.heading += Math.max(-0.053, Math.min(0.053, Math.atan2(Math.sin(d), Math.cos(d)))); car.speed = 12;
      cm.updateCar(1 / 30, 0);
      below = Math.min(below, q.y - pts[i][2]);
    }
    out.westGate = { reached: i, of: pts.length - 1, below: +below.toFixed(1) };
    // the closed end, flat out
    const e = C.freewayEnds.ends.find((d) => d.kind === 'closed');
    put(e.x - e.dx * 40, e.z - e.dz * 40, e.top, Math.atan2(e.dx, e.dz), 25); cm.keys.forward = 1;
    let nearest = 99, low = 99;
    for (let s = 0; s < 150; s++) { cm.updateCar(1 / 30, 0); C.freewayEnds.update(1 / 30); nearest = Math.min(nearest, -((car.position.x - e.x) * e.dx + (car.position.z - e.z) * e.dz)); low = Math.min(low, car.position.y - e.top); }
    cm.keys.forward = 0;
    out.closed = { nearest: +nearest.toFixed(1), below: +low.toFixed(1), facing: +(Math.sin(car.heading) * e.dx + Math.cos(car.heading) * e.dz).toFixed(2) };
    return out;
  });
  console.log(JSON.stringify(r));
  ok(r.bay.length >= 4 && r.bay.every((s) => s.car.swimming && s.car.y < -5 && s.car.overTheSea === 0), 'a car driven down the sand goes in, and its driver swims');
  ok(r.bay.every((s) => s.person.pops === 0 && s.person.low > -7 && s.person.low < -2), 'on foot: no popping up off the end of the sand, nobody under the world');
  ok(r.guns.steps > 1000 && r.guns.wet === 0, 'no gunman walks on water');
  ok(r.westGate.reached >= r.westGate.of - 1 && r.westGate.below > -2, 'the West Gate turns round and comes back, on the deck all the way');
  ok(r.closed.nearest > 0 && r.closed.below > -1.5 && r.closed.facing < -0.8, 'the closed end turns the car round');
  ok(!errs.length, `no page errors ${JSON.stringify(errs)}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

// tools/melbourne/test-rail-overpasses.cjs: the railway's bridges over the streets (js/rail-overpasses.js) leave every
// street they cross open, and are solid. Serve the repo root on port 8765 (or the disk hook), then:
//   node tools/melbourne/test-rail-overpasses.cjs
// 1. at every crossing, 30 m either side along the road and across its width and footpaths: no column, abutment or
//    embankment collider stands there, and the deck's soffit is at least 5.8 m over the ground;
// 2. the player's car drives through every crossing both ways (time stepped by hand), and a person walks it, without
//    being stopped by a rail-bridge collider (a run stopped by something else, a building on a bend, is reported);
// 3. the car driven into an embankment's side, and a person into a column, are held.
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 320, height: 200 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&freeroam`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.railOverpasses && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };

  // 1. the streets stay open
  const statics = await p.evaluate(async () => {
    const { RAIL_OVERPASSES } = await import('/melbourne3d/js/rail-overpass-data.js');
    const { terrainHeight } = await import('/melbourne3d/js/terrain.js');
    const { GEO } = await import('/melbourne3d/js/melbourne-geodata.js');
    const cols = __city.railOverpasses.colliders;
    // (a point counts only if it is on some road or its footpaths: a straight line from a crossing can leave a bending road)
    const segs = [];
    for (const [, w, , , , f] of GEO.roads) for (let i = 0; i + 3 < f.length; i += 2) segs.push([f[i], f[i + 1], f[i + 2], f[i + 3], w / 2 + 4.0]);
    const onRoad = (x, z, near) => near.some(([ax, az, bx, bz, r]) => { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); return Math.hypot(x - ax - t * dx, z - az - t * dz) < r; });
    const inside = (c, x, z) => { const o = c.obb, dx = x - o.cx, dz = z - o.cz; return Math.abs(dx * o.cs - dz * o.sn) <= o.hx && Math.abs(dx * o.sn + dz * o.cs) <= o.hz; };
    const out = [];
    for (const s of RAIL_OVERPASSES) {
      let blocked = 0, low = Infinity, n = 0;
      for (const [x, z, ux, uz, w] of s.cross) {
        const near = segs.filter(([ax, az, bx, bz]) => Math.min(Math.hypot(ax - x, az - z), Math.hypot(bx - x, bz - z)) < 400);
        for (let a = -30; a <= 30; a += 1) for (let o = -(w / 2 + 4.0); o <= w / 2 + 4.0; o += 1) {
        const px = x + ux * a + uz * o, pz = z + uz * a - ux * o;
        if (!onRoad(px, pz, near)) continue;
        n++;
        for (const c of cols) {
          if (px < c.minX || px > c.maxX || pz < c.minZ || pz > c.maxZ || !inside(c, px, pz)) continue;
          if (c.kind === 'deck') low = Math.min(low, c.minY - terrainHeight(px, pz));
          else blocked++;
        }
      }
      }
      out.push({ name: s.name, points: n, blocked, soffit: +low.toFixed(2) });
    }
    return out;
  });
  for (const r of statics) ok(r.blocked === 0 && r.soffit >= 5.8, `${r.name}: the streets and footpaths under it are clear ${JSON.stringify(r)}`);

  // 2. drive and walk through every crossing
  const runs = await p.evaluate(async () => {
    const { RAIL_OVERPASSES } = await import('/melbourne3d/js/rail-overpass-data.js');
    const cm = __city.controllerManager, cols = new Set(__city.railOverpasses.colliders);
    const out = [];
    const { terrainHeight } = await import('/melbourne3d/js/terrain.js');
    for (const s of RAIL_OVERPASSES) for (const [x, z, ux, uz, w] of s.cross) for (const who of ['car', 'person']) for (const dir of [1, -1]) {
      const o = who === 'car' ? 0 : w / 2 + 2.3; // the person on the footpath on the left
      const sx = x - ux * dir * 28 + uz * o, sz = z - uz * dir * 28 - ux * o, heading = Math.atan2(ux * dir, uz * dir);
      cm.resetInput && cm.resetInput();
      cm.setMode(who);
      const e = cm.entities[who];
      e.position.set(sx, terrainHeight(sx, sz), sz);
      e.heading = heading; e.speed = who === 'car' ? 10 : 0; e.vx = e.vz = 0; e.angularVel = e.steerAngle = 0;
      cm.cameraYaw = heading;
      cm.keys.forward = 1; cm.keys.sprint = who === 'person' ? 1 : 0;
      let t = 0, reached = false, along = 0;
      for (; t < 30 && !reached; t += 0.05) {
        cm.update(0.05, t);
        along = (e.position.x - x) * ux * dir + (e.position.z - z) * uz * dir;
        if (along > 24) reached = true;
      }
      cm.keys.forward = 0; cm.keys.sprint = 0;
      // stopped: was it against one of ours?
      let railNear = false;
      if (!reached) for (const c of cols) {
        if (c.kind === 'deck') continue;
        const ob = c.obb, dx = e.position.x - ob.cx, dz = e.position.z - ob.cz;
        if (Math.abs(dx * ob.cs - dz * ob.sn) <= ob.hx + 3 && Math.abs(dx * ob.sn + dz * ob.cs) <= ob.hz + 3) railNear = true;
      }
      out.push({ name: s.name, who, dir, at: [x, z], reached, along: +along.toFixed(1), t: +t.toFixed(1), railNear });
    }
    cm.resetInput && cm.resetInput();
    cm.setMode('car');
    return out;
  });
  for (const r of runs) {
    if (r.reached) ok(true, `${r.name} @${r.at}: ${r.who} ${r.dir > 0 ? 'there' : 'back'} goes under`);
    else if (r.railNear) ok(false, `${r.name} @${r.at}: ${r.who} ${r.dir > 0 ? 'there' : 'back'} stopped by the rail bridge ${JSON.stringify(r)}`);
    else log('SKIP', `${r.name} @${r.at}: ${r.who} ${r.dir > 0 ? 'there' : 'back'} stopped by something else (a bend, a building) ${JSON.stringify(r)}`);
  }

  // 3. solid: the car into an embankment's side, a person into a column
  const solid = await p.evaluate(async () => {
    const { terrainHeight } = await import('/melbourne3d/js/terrain.js');
    const cm = __city.controllerManager, cols = __city.railOverpasses.colliders;
    const res = {};
    for (const [who, kind] of [['car', 'embankment'], ['person', 'pier']]) {
      const c = cols.find((k) => k.kind === kind);
      if (!c) { res[kind] = 'none'; continue; }
      const o = c.obb; // across: (cs, -sn) is local x's direction in the world
      const ax = o.cs, az = -o.sn, start = o.hx + 6;
      cm.setMode(who);
      const e = cm.entities[who];
      e.position.set(o.cx + ax * start, terrainHeight(o.cx + ax * start, o.cz + az * start), o.cz + az * start);
      const heading = Math.atan2(-ax, -az);
      e.heading = heading; e.speed = who === 'car' ? 12 : 0; e.vx = e.vz = 0;
      cm.cameraYaw = heading; cm.keys.forward = 1; cm.keys.sprint = 1;
      let minD = Infinity;
      for (let t = 0; t < 4; t += 0.05) { cm.update(0.05, t); minD = Math.min(minD, (e.position.x - o.cx) * ax + (e.position.z - o.cz) * az); }
      cm.keys.forward = 0; cm.keys.sprint = 0;
      res[kind] = { hx: o.hx, closest: +minD.toFixed(2) };
    }
    cm.resetInput && cm.resetInput();
    cm.setMode('car');
    return res;
  });
  ok(solid.embankment && solid.embankment.closest > solid.embankment.hx, `the car is held by an embankment ${JSON.stringify(solid.embankment)}`);
  ok(solid.pier && solid.pier.closest > solid.pier.hx, `a person is held by a column ${JSON.stringify(solid.pier)}`);
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

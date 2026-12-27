// tools/melbourne/test-tunnels.cjs: the freeway tunnels and ramps in the running game: auto drive takes a car down real ramps and
// through both CityLink tunnels, with the game's own car physics and traffic (stepped in code, so it takes seconds, not minutes).
// It fails on a jump in height, a hop (auto drive giving up and moving the car on), falling off, or a camera outside the tunnel.
// (The street traffic is not stepped, so the Burnley trip ends at the top of its exit, before the streets.)
// Every ramp's every lane is checked without a browser by check-ramps.mjs. Serve the repo root; PORT=, OUT=dir for pictures, ONLY=name.
const { chromium } = require('playwright');
const TRIPS = [ // from (x, z, heading or a freeway way's name), to, what it must pass
  { n: 'burnley', way: [114, 3], to: [1650, 1690], done: [1515, 1625], near: 12, kinds: ['tunnel', 'cutting'], secs: 170, snap: 40 },
  { n: 'domain', way: [126, 5], to: [-7078, -1000], done: [-1382, 1010], kinds: ['tunnel'], secs: 220, snap: 50 },
  { n: 'yarraville-on', way: [155, 0], to: [-4577, 14], kinds: ['deck'], secs: 260, snap: 45 },
  { n: 'todd-to-yarraville', way: [147, 0], to: [-7078, -1000], kinds: ['deck'], secs: 260, snap: 20 }
];
(async () => {
  const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4), ...a), errs = [];
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: process.env.OUT ? { width: 640, height: 360 } : { width: 320, height: 180 } });
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=${process.env.Q || 'potato'}&nogovern&nointro`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city?.autoDrive && window.__city?.gameplay, null, { timeout: 200000 });
  log('loaded');
  for (const T of TRIPS) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(T.n)) continue;
    const begun = await p.evaluate((T) => {
      const c = __city, F = c.freeways, w = F.ways[T.way[0]], s = w.S[T.way[1]], cm = c.controllerManager;
      c.autoDrive.stop(); if (cm.activeMode !== 'car') c.selectMode('car');
      const h = Math.atan2(s.ux, s.uz); c.teleportTo(s.x, s.z, h);
      const e = cm.getActiveEntity(); e.position.set(s.x, s.y + 0.05, s.z); e.prevX = s.x; e.prevZ = s.z; e.heading = h; e.speed = 8;
      c.map.waypoint = { x: T.to[0], z: T.to[1], name: 'test' };
      window.__R = { t: 0, m: 0, kinds: {}, jump: 0, at: '', hops: [], slow: 0, top: 0, cam: 0, camN: 0 };
      const on = c.autoDrive.start(); window.__R.path = c.autoDrive.debug().n; return on;
    }, T).catch((e) => e.message.slice(0, 300));
    if (begun !== true) { ok(false, `${T.n}: starts (${begun})`); continue; }
    await p.waitForFunction(() => window.__city.autoDrive.on, null, { timeout: 20000 }).catch(() => {});
    let done = false;
    for (let part = 0; part < 60 && !done; part++) {
      done = await p.evaluate(({ T, part }) => {
        const c = __city, cm = c.controllerManager, F = c.freeways, R = window.__R, cam = c.cameraSystem.camera, dt = 0.05;
        for (let i = 0; i < 120; i++) {
          const e = cm.getActiveEntity(), x = e.position.x, y = e.position.y, z = e.position.z;
          c.autoDrive.preUpdate(dt); cm.update(dt, R.t, null); c.autoDrive.postUpdate(dt);
          c.cameraSystem.update(dt, R.t);
          c.highwayTraffic.update(dt, cam, e, cm.activeMode);
          const ds = Math.hypot(e.position.x - x, e.position.z - z), dy = Math.abs(e.position.y - y);
          R.t += dt; R.m += ds;
          const k = F.layerKind(e.position.x, e.position.z, e.position.y); R.kinds[k] = (R.kinds[k] || 0) + 1;
          if (ds > 5) R.hops.push([Math.round(x), Math.round(z), Math.round(e.position.x), Math.round(e.position.z)]);
          else if (dy - ds * 0.12 > R.jump) { R.jump = +(dy - ds * 0.12).toFixed(3); R.at = [Math.round(x), +y.toFixed(1), Math.round(z), +e.position.y.toFixed(1)].join(); }
          R.top = Math.max(R.top, e.speed); if (e.speed < 1) R.slow += dt;
          if (k === 'tunnel' && R.kinds.tunnel > 60) { R.camN++; if (F.layerKind(cam.position.x, cam.position.z, cam.position.y) === null) R.cam++; }
          const G = T.done || T.to, there = T.done && Math.hypot(e.position.x - G[0], e.position.z - G[1]) < (T.near || 60);
          if (there || !c.autoDrive.on || R.t > T.secs) { R.end = there || !c.autoDrive.on; R.pos = [Math.round(e.position.x), Math.round(e.position.z)]; R.off = Math.round(Math.hypot(e.position.x - G[0], e.position.z - G[1])); return true; }
        }
        return false;
      }, { T, part }).catch((e) => { errs.push(e.message.slice(0, 300)); return true; });
      if (process.env.OUT && part * 6 < T.snap && (part + 1) * 6 >= T.snap) { await p.waitForTimeout(1500); await p.screenshot({ path: `${process.env.OUT}/${T.n}.png`, timeout: 60000 }).catch(() => {}); }
    }
    const R = await p.evaluate(() => window.__R);
    ok(R.end && R.off < 60 && !R.hops.length && R.jump < 0.12 && T.kinds.every((k) => R.kinds[k] > 20) && R.cam <= R.camN * 0.02, `${T.n}: ${JSON.stringify(R)}`);
  }
  ok(!errs.length, `no page errors ${[...new Set(errs)].slice(0, 4).join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });

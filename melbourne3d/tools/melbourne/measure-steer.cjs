// Steering behaviour of the player's cars: steady steer, lane change, lift-off and power-out in a corner, handbrake.
// Serve the repo root, then: PORT=8777 [CARS=mustang,comodo] node melbourne3d/tools/melbourne/measure-steer.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8777}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.gameplay.carDrives, null, { timeout: 600000 });
  await p.waitForTimeout(2000);
  const rows = await p.evaluate((ids) => {
    const cm = __city.controllerManager, c = cm.entities.car, drives = __city.gameplay.carDrives();
    const DEG = 180 / Math.PI, dt = 1 / 60;
    cm.resolveHorizontalCollision = () => {};
    const keys = (k) => Object.assign(cm.keys, { forward: 0, backward: 0, left: 0, right: 0, up: 0, nitro: false, sprint: false }, k);
    const slip = () => { const x = Math.sin(c.heading) * c.speed + c.vx, z = Math.cos(c.heading) * c.speed + c.vz; return Math.atan2(x * Math.cos(c.heading) - z * Math.sin(c.heading), Math.abs(x * Math.sin(c.heading) + z * Math.cos(c.heading))) * DEG; };
    const kmh = () => Math.hypot(Math.sin(c.heading) * c.speed + c.vx, Math.cos(c.heading) * c.speed + c.vz) * 2;
    const out = {};
    for (const id of ids) {
      if (!(id in drives)) { console.log('no car', id, Object.keys(drives).join(' ')); continue; }
      c.drive = drives[id];
      // get to v km/h in a straight line (in gear, settled)
      const at = (v) => {
        c._hv = null; c.speed = 0; c.vx = c.vz = c.angularVel = c.steerAngle = 0; c.heading = 0; c.grassMix = 0; c.nitro = 1; c.position.set(0, 0, 0);
        keys({ forward: 1 }); for (let i = 0; i < 3600 && c.speed * 2 < v; i++) { cm.updateCar(dt); c.position.set(0, 0, 0); }
      };
      // run keys(t) for secs, holding the speed near `hold` with the throttle if given
      const run = (secs, k, hold) => {
        const log = [];
        for (let i = 0, t = 0; i < secs / dt; i++, t += dt) {
          const kk = typeof k === 'function' ? k(t) : k;
          keys(hold ? { ...kk, forward: kmh() < hold ? 1 : 0 } : kk);
          cm.updateCar(dt); c.position.set(0, 0, 0);
          log.push({ t, slip: slip(), yaw: c.angularVel * DEG, v: kmh() });
        }
        return log;
      };
      const peak = (l, f) => Math.max(...l.map((r) => Math.abs(r[f])));
      const settle = (l, f, target, band) => { let t = 0; for (const r of l) if (Math.abs(r[f] - target) > band) t = r.t + dt; return +t.toFixed(2); };
      const o = {};
      for (const v of [40, 80, 120]) {
        at(v); const s = run(3, { left: 1 }, v);
        const end = s.slice(-30).reduce((a, r) => a + r.yaw, 0) / 30;
        const r = run(2.5, {}, v);
        o['steady' + v] = { yaw: +end.toFixed(1), yawPeak: +peak(s, 'yaw').toFixed(1), slipPeak: +peak(s, 'slip').toFixed(1), tSettle: settle(s, 'yaw', end, Math.abs(end) * 0.1), tCentre: settle(r, 'yaw', 0, 1.5), at02: +s[12].yaw.toFixed(1) };
      }
      for (const v of [80, 120]) {
        at(v); const l = run(3, (t) => (t < 0.35 ? { left: 1 } : t < 0.7 ? { right: 1 } : {}), v);
        o['lane' + v] = { yawPeak: +peak(l, 'yaw').toFixed(1), slipPeak: +peak(l, 'slip').toFixed(1), tSettle: +Math.max(0, settle(l, 'yaw', 0, 1.5) - 0.7).toFixed(2), headingEnd: +(c.heading * DEG).toFixed(1) };
      }
      for (const v of [80, 120]) {
        at(v); const a = run(1.5, { left: 1 }, v); const b0 = a.at(-1);
        const l = run(1.5, { left: 1 });
        o['lift' + v] = { yawBefore: +b0.yaw.toFixed(1), yawPeak: +peak(l, 'yaw').toFixed(1), slipBefore: +Math.abs(b0.slip).toFixed(1), slipPeak: +peak(l, 'slip').toFixed(1) };
      }
      for (const v of [30, 60]) {
        at(v); run(1, { left: 1 }, v);
        const a = run(2, { left: 1, forward: 1 }), r = run(2, { forward: 1 });
        o['power' + v] = { yawPeak: +peak(a, 'yaw').toFixed(1), slipPeak: +peak(a, 'slip').toFixed(1), tCentre: settle(r, 'yaw', 0, 1.5), slipExit: +peak(r, 'slip').toFixed(1) };
      }
      // tight turning: radius (world m) at 15 and 30 km/h
      for (const v of [15, 30]) { at(v); const l = run(2.5, { left: 1 }, v); const e = l.at(-1); o['radius' + v] = +((e.v / 2) / (Math.abs(e.yaw) / DEG)).toFixed(1); }
      // handbrake slide, then let go
      at(100); const h = run(1.8, { forward: 1, left: 1, up: 1 }); const h2 = run(1.5, { forward: 1 });
      o.hand = { slipMax: +peak(h, 'slip').toFixed(0), slipEnd: +Math.abs(h2.at(-1).slip).toFixed(1) };
      // touch: a half stick at 80
      at(80); const hs = run(2, { left: 0.5 }, 80);
      o.half80 = { yaw: +hs.at(-1).yaw.toFixed(1), at01: +hs[6].yaw.toFixed(1), slipPeak: +peak(hs, 'slip').toFixed(1) };
      out[id] = o;
    }
    return out;
  }, (process.env.CARS || 'mustang,comodo,taxi').split(','));
  for (const [id, o] of Object.entries(rows)) { console.log('==', id); for (const [k, v] of Object.entries(o)) console.log(k, JSON.stringify(v)); }
  await b.close();
})();

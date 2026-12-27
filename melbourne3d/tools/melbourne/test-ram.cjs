// tools/melbourne/test-ram.cjs: a car the player drives into gets out of the way: the player is through it, not stuck behind it.
// Serve the repo root on 8765 (URL0= for another copy).
const { chromium } = require('playwright'); const URL0 = process.env.URL0 || 'http://localhost:8765/melbourne3d/index.html?old';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL0 + '?webgl&quality=low&nogovern&nointro&nofilm&nopolice&eotraffic', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 280000 });
  await p.evaluate(() => { __city.selectMode('person'); __city.teleportTo(-520, 6, 0); }); await p.waitForTimeout(3000);
  const r = await p.evaluate(() => {
    const T = __city.trafficSystem, cam = __city.cameraSystem.camera, H = 1 / 60; let t = performance.now() / 1000;
    const pe = { type: 'car', position: __city.controllerManager.entities.person.position.clone(), heading: 0, speed: 0, vx: 0, vz: 0, angularVel: 0, pitchVel: 0, rollVel: 0, heaveVel: 0 };
    const home = pe.position.clone();
    const upd = (mode) => { t += H; T.update(H, t, pe.position, pe, mode, cam); };
    for (let i = 0; i < 600; i++) upd('person');
    // the player's car: full throttle, straight on, whatever is in front (6 m/s2 up to `top`)
    const run = (kind, v0, top) => {
      pe.position.copy(home); for (let i = 0; i < 240; i++) upd('person');
      const v = T.cars.filter((q) => q.edge && !q.conn && !q.driven && q.s > 25 && q.edge.len - q.s > 45 && !T.cars.some((o) => o !== q && (o.edge || o.parked) && Math.abs(o.x - q.x) < 14 && Math.abs(o.z - q.z) < 14))
        .sort((m, n) => Math.hypot(m.x - home.x, m.z - home.z) - Math.hypot(n.x - home.x, n.z - home.z))[0];
      if (!v) return { kind, none: true };
      if (kind === 'parked') { v.edge = v.move = v.conn = v.trail = v.commit = null; v.claimed = false; v.parked = true; v.speed = v.acc = 0; }
      if (kind === 'stopped') v.speed = 0;
      const fx = v.tx, fz = v.tz; pe.heading = Math.atan2(fx, fz);
      pe.position.set(v.x - fx * 12 - fz * 0.25, home.y, v.z - fz * 12 + fx * 0.25);
      pe.speed = v0; pe.vx = pe.vz = pe.angularVel = 0; pe.prevX = pe.prevZ = undefined;
      const x0 = pe.position.x, z0 = pe.position.z; let past = -1, slow = 99, touching = 0, hitAt = -1, jump = 0;
      for (let i = 0; i < 480; i++) {
        pe.prevX = pe.position.x; pe.prevZ = pe.position.z;
        pe.speed = Math.min(top, pe.speed + 6 * H);
        pe.position.x += (fx * pe.speed + pe.vx) * H; pe.position.z += (fz * pe.speed + pe.vz) * H;
        pe.vx *= 0.9; pe.vz *= 0.9; pe.heading = Math.atan2(fx, fz);
        if (hitAt < 0 && v.edge) { v.reaction = 99; v.speed = Math.min(v.speed, kind === 'moving' ? 5 : 0); } // (it doesn't dodge or drive off first)
        const bx = v.x, bz = v.z; upd('car'); jump = Math.max(jump, Math.hypot(v.x - bx, v.z - bz));
        const ahead = (v.x - pe.position.x) * fx + (v.z - pe.position.z) * fz, side = Math.abs((v.x - pe.position.x) * fz - (v.z - pe.position.z) * fx);
        if (ahead < 5.6 && ahead > 0 && side < 1.9) { touching += H; if (hitAt < 0) hitAt = i; }
        if (hitAt >= 0 && past < 0) { slow = Math.min(slow, pe.speed); if (side > 1.75 || ahead < 0) past = (i - hitAt) * H; }
      }
      return { kind, v0, clearAfter: +past.toFixed(2), slowest: +slow.toFixed(1), touching: +touching.toFixed(2), gone: +((pe.position.x - x0) * fx + (pe.position.z - z0) * fz).toFixed(0), jump: +jump.toFixed(2), finite: Number.isFinite(v.x + v.z + v.yaw + v.pitch + v.roll) };
    };
    return [run('moving', 16, 16), run('stopped', 12, 14), run('stopped', 4, 12), run('parked', 12, 14), run('parked', 3, 12)];
  });
  for (const q of r) { console.log(JSON.stringify(q)); ok(!q.none && q.clearAfter >= 0 && q.clearAfter < 2.5 && q.slowest > q.v0 * 0.55 && q.jump < 1 && q.finite, `${q.kind} car hit at ${q.v0} m/s gets out of the way`); }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2))); await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

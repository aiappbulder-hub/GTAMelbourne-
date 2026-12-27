// tools/melbourne/test-people-solid.cjs: the crowd's gait (js/pedestrians.js), and people as solid things (js/people-solid.js): the
// player walks round a passer-by and a cast member, gets out of a ring of people, and a car stops at the cast.
// Serve the repo root; PORT=8765, OUT=/dir for a picture. GAIT=1: only the gait numbers.
const { chromium } = require('playwright');
const base = `http://localhost:${process.env.PORT || 8765}/melbourne3d/`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 480, height: 270 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(base + 'tools/people/gait-sheet.html'); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const G = await p.evaluate(() => [1.4, 1.7, 2.6, 3.5, 4.8].map((v) => measure(v)));
  for (const g of G) {
    ok(g.slipCm < 1, `${g.speed} m/s: the planted foot slides ${g.slipCm} cm`);
    ok(g.cadence >= 100 && g.cadence <= (g.speed < 2 ? 150 : 200), `${g.speed} m/s: ${g.cadence} steps a minute`);
    ok(g.counter < -0.5 && g.armInBodyCm < 1, `${g.speed} m/s: shoulders against the hips (${g.counter}), arms clear of the body (${g.armInBodyCm} cm in)`);
    if (g.speed > 2) ok(g.elbow < 110 && g.lean > 5 && g.lean < 18 && g.armSwingCm > 18 && g.air > 0.1, `${g.speed} m/s runs: elbows ${g.elbow} deg, lean ${g.lean} deg, elbows swing ${g.armSwingCm} cm`);
  }
  if (!process.env.GAIT) {
    await p.goto(base + 'index.html?old&webgl&quality=low&nogovern&nointro&nofilm', { timeout: 200000 });
    await p.waitForFunction(() => window.__city?.autoDrive && __city.peopleSolid, null, { timeout: 400000, polling: 500 });
    const R = await p.evaluate(async () => {
      window.__fixedDt = 0.05;
      const c = __city, cm = c.controllerManager, P = cm.entities.person, T = c.trafficSystem, out = {}, { placedGroups } = await import('./js/placed-people.js');
      const frame = () => new Promise((r) => requestAnimationFrame(r)), frames = async (n) => { while (n-- > 0) await frame(); };
      cm.setMode('person'); c.teleportTo(-224, 120, 0); await frames(20);
      const walkAt = async (at, n = 70, each = null) => { // from 3 m south of them, straight at them
        P.position.x = at.x; P.position.z = at.z - 3; P.heading = 0; c.cameraSystem.initialized = false; const s = { min: 9, end: 0 };
        for (let i = 0; i < n; i++) { each?.(); cm.cameraYaw = 0; cm.keys.forward = 1; await frame(); s.min = Math.min(s.min, Math.hypot(P.position.x - at.x, P.position.z - at.z)); s.end = P.position.z - at.z; if (s.end > 2.5) break; }
        cm.keys.forward = 0; await frames(4); return { min: +s.min.toFixed(2), beyond: +s.end.toFixed(1) };
      };
      const free = { x: P.position.x, z: P.position.z }, floor = (x, z) => cm.getGroundHeight(x, z, 'person');
      const fake = (people) => { const g = { visible: true, userData: { people } }; placedGroups.add(g); return () => placedGroups.delete(g); };
      const q = T.peds.find((a) => a.placed && !a.dead && !a.node && !a.wait && !a.conversation);
      if (q) { T.talkToPed(q, q.x, q.z - 5, 99); const home = { x: P.position.x, z: P.position.z }; out.ped = await walkAt(q); q.talkUntil = 0; P.position.x = home.x; P.position.z = home.z; }
      c.cast.setActor('t', c.cast.playerModel, { x: free.x, y: floor(free.x, free.z), z: free.z, heading: Math.PI }); await frames(3);
      out.cast = await walkAt(free);
      window.__at = free;
      out.car = await (async () => { cm.setMode('car'); const k = cm.entities.car; k.position.x = free.x; k.position.z = free.z - 9; k.heading = 0; k.speed = 9; k.vx = k.vz = 0; let far = -9; for (let i = 0; i < 30; i++) { await frame(); far = Math.max(far, k.position.z - free.z); } return { nose: +(far + 2.25).toFixed(2), speed: +k.speed.toFixed(1) }; })();
      c.cast.setActor('t', null, null);
      { const g = { x: free.x, y: floor(free.x, free.z), z: free.z, heading: 0 }, off = fake([g]), k = cm.entities.car; k.position.x = free.x; k.position.z = free.z - 7; k.heading = 0; k.speed = 10; await frames(20); out.placedDown = !!g.down; off(); }
      cm.entities.car.position.x += 30; cm.entities.car.speed = 0; // (not parked on top of the ring)
      cm.setMode('person');
      { const y = floor(free.x, free.z), ring = Array.from({ length: 8 }, (_, i) => ({ x: free.x + Math.sin(i * 0.785) * 0.85, y, z: free.z + Math.cos(i * 0.785) * 0.85 })), off = fake(ring); P.position.x = free.x; P.position.z = free.z; P.heading = 0; let t = 0;
        for (; t < 120; t++) { cm.cameraYaw = 0; cm.keys.forward = 1; await frame(); if (Math.hypot(P.position.x - free.x, P.position.z - free.z) > 1.6) break; } cm.keys.forward = 0; off(); out.ring = +(t * 0.05).toFixed(1); }
      return out;
    });
    console.log(JSON.stringify(R));
    ok(!R.ped || (R.ped.min > 0.38 && R.ped.beyond > 0.5), 'the player goes round a passer-by, not through');
    ok(R.cast.min > 0.38 && R.cast.beyond > 0.5, 'and round a cast member');
    ok(R.car.nose < 0.6, 'a car stops at a cast member');
    ok(R.placedDown, 'a car knocks down the people of a place');
    ok(R.ring < 4, `out of a ring of eight people in ${R.ring} s`);
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

// tools/melbourne/test-shooting.cjs: what can be shot (js/gameplay.js trace/applyHit). PART=1..6:
//   1 people who belong to a place (pub, Young & Jackson, beach, laneways, airport), 2 drivers, 3 tyres, 4 buses and trams,
//   5 bikes, 6 a car wrecked half way round a corner. Serve the repo root; PORT=8765, OUT=/dir for screenshots.
const { chromium } = require('playwright');
const base = `http://localhost:${process.env.PORT || 8765}/melbourne3d/`, OUT = process.env.OUT, PART = +(process.env.PART || 1);
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }), errs = [];
  p.on('pageerror', (e) => errs.push((e.stack || e.message).slice(0, 500)));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const until = (f, a, ms = 90000) => p.waitForFunction(f, a, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const shot = (n) => (OUT ? p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 85, timeout: 60000 }).catch(() => {}) : null);
  const ev = (f, a) => p.evaluate(f, a);
  const frames = (n) => ev(async (n) => { while (n-- > 0) await new Promise((r) => requestAnimationFrame(r)); }, n);
  await p.goto(base + 'index.html?old&webgl&quality=low&nogovern&nointro&nofilm', { timeout: 200000 });
  ok(await until(() => window.__city?.gameplay && __city.wanted && __city.missions, null, 300000), 'the game is up');
  await ev(async () => {
    window.__fixedDt = 0.05; __city.selectMode('person');
    const S = await import('./js/shootables.js');
    window.__crimes = []; const crime = __city.wanted.crime; __city.wanted.crime = (k, x, z) => { __crimes.push(k); return crime(k, x, z); };
    // everyone (of a place) still up, and a shot at one of them from `d` m off at chest height
    window.__local = () => { const out = []; for (const src of S.peopleSources) src.each((o, x, y, z, low = 0) => out.push({ src, o, x, y, z, low })); return out; };
    window.__shootAt = (h, id = 'pistol', d = 1.6) => {
      for (const a of [0, 1.57, 3.14, 4.71, 0.8, 2.4, 4, 5.5]) {
        const y = h.y + 1.15 - h.low, r = __city.gameplay.testShot([h.x + Math.sin(a) * d, y + (h.low > 0.8 ? 1.2 : 0.1), h.z + Math.cos(a) * d], [h.x, y, h.z], id);
        if (r.kind === 'local' || r.kind === 'car') return r;
      }
      return null;
    };
  });
  const parts = {};
  parts[1] = async () => {
    const place = async (name, go, ready, pick, shotName) => {
      await ev(go); const up = await until(ready, null, 120000); await frames(8);
      if (!up) return ok(false, `${name}: not built`);
      const R = await ev((pick) => {
        const all = __local().filter((h) => eval(pick)(h)), h = all[0]; if (!h) return { none: true };
        const others = __local().length; __crimes.length = 0; const r = window.__shootAt(h);
        window.__victim = h;
        return { others, kind: r?.kind, mark: r?.mark, down: !!(h.o.down || h.o.dead), crimes: __crimes.join() };
      }, pick);
      await frames(14);
      const after = await ev(() => ({ gone: !__local().some((h) => h.o === __victim.o), ducking: __local().filter((h) => h.o.crouch > 0.5 || h.o.st === 'run' || h.o.gone === false).length }));
      if (shotName) { await shot(shotName); }
      ok(R.kind === 'local' && !!R.mark && R.down && after.gone, `${name}: shot, down, hit marker ${JSON.stringify(R)}`);
      ok(/kill/.test(R.crimes), `${name}: it is a crime (${R.crimes})`);
      await ev(() => __city.wanted.reset());
      return after;
    };
    const pub = await place('Young & Jackson, outside', () => __city.teleportTo(-17.4, 220, -Math.PI * 0.75), () => __local().some((h) => h.y < 30) && __city.pub.ready, '(h) => h.o.sit !== undefined || h.o.pose !== undefined');
    await ev(() => { const c = __city, L = c.pub.layout; c.controllerManager.placePerson(-31.8, c.pub.plan.Y + 0.72, L.bar.edge + 1.6, Math.PI); });
    await until(() => __city.pub.inside); await frames(20);
    const fired = await ev(async () => { const g = __city.gameplay, was = g.state.lastShot; g.fire(); await new Promise((r) => requestAnimationFrame(r)); return g.state.lastShot !== was; });
    ok(fired, 'a gun fires inside the pub');
    await ev(() => __city.wanted.reset());
    const inner = await ev(() => { const l = __city.pub.people().list, n0 = l.filter((q) => q.down).length, h = __local().find((h) => h.o === l[3]); const P = __city.controllerManager.entities.person.position;
      const r = h && __city.gameplay.testShot([P.x, P.y + 1.45, P.z], [h.x, h.y + 1.15, h.z]); window.__victim = h; return { r: r?.kind, down: l.filter((q) => q.down).length > n0 }; });
    ok(inner.r === 'local' && inner.down, 'a drinker inside is shot ' + JSON.stringify(inner));
    await frames(25);
    const duck = await ev(() => __city.pub.people().list.filter((q) => q.crouch > 0.5).length);
    ok(duck >= 5, `the others get down (${duck})`); await shot('p1-pub');
    await place('the beach', () => { const q = __city.beach.P(100, 12); __city.controllerManager.placePerson(q.x, __city.controllerManager.getGroundHeight(q.x, q.z, 'person'), q.z, -1.2); }, () => !!__city.beach.life && __city.beach.group.visible !== false,
      '(h) => h.o.pose !== undefined && h.src !== null && Math.hypot(h.x - __city.controllerManager.entities.person.position.x, h.z - __city.controllerManager.entities.person.position.z) < 60', 'p1-beach');
    await place('a laneway', () => { const l = __city.laneway.lanes[0]; __city.teleportTo(l.x, l.z0 ?? l.z, 0); }, () => __city.laneway.active.size > 0, '(h) => h.o.role !== undefined');
    await place('the airport', () => __city.teleportTo(-2850, -3590, 0), () => !!__city.airport?.built, '(h) => h.y !== 0 && h.o.rig && h.z < -3000');
    // punches and a blast
    const R = await ev(() => { const g = __city.gameplay, all = __local().filter((h) => h.o.rig && h.z < -3000), h = all[0]; if (!h) return null; g.explode(h.x + 1, h.y, h.z, { r: 5, dmg: 200 }); return { down: !!h.o.down }; });
    ok(R?.down, 'a blast knocks them over');
  };
  // cars near the player on the road, for parts 2 and 3
  const road = async () => {
    await ev(() => { __city.teleportTo(-224, 120, 0); __city.controllerManager.entities.person.ghost = true; });
    ok(await until(() => __city.trafficSystem.cars.filter((v) => v.edge && !v.burnt && Math.hypot(v.x + 224, v.z - 120) < 150).length >= 3, null, 120000), 'cars about');
    await ev(() => {
      const c = __city, P = c.controllerManager.entities.person.position;
      // the nearest car under way, and the player stood off to one side of it
      window.__car = (avoid = []) => c.trafficSystem.cars.filter((v) => v.edge && !v.burnt && !v.flat && !avoid.includes(v)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
      // a shot at a point in the car's own space (x: its left, y: up, z: forward), from off to that side
      window.__shootCar = (v, x, y, z, side = Math.sign(x) || 1, id = 'pistol') => {
        const gy = v.gy ?? c.controllerManager.getGroundHeight(v.x, v.z, 'person');
        const yaw = v.yaw + (v.yawOffset || 0), fx = Math.sin(yaw), fz = Math.cos(yaw), at = [v.x + fz * x + fx * z, gy + y, v.z - fx * x + fz * z];
        return c.gameplay.testShot([at[0] + fz * side * 3, at[1] + 0.15, at[2] - fx * side * 3], at, id);
      };
    });
  };
  const look = (name, side = 1, d = 6) => ev(([side, d]) => {
    const c = __city, v = window.__v, yaw = v.yaw + (v.yawOffset || 0), cm = c.controllerManager, P = cm.entities.person.position;
    const x = v.x + Math.cos(yaw) * d * side + Math.sin(yaw) * 2, z = v.z - Math.sin(yaw) * d * side + Math.cos(yaw) * 2;
    cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, Math.atan2(v.x - x, v.z - z)); cm.cameraYaw = Math.atan2(v.x - x, v.z - z); c.cameraSystem.initialized = false;
  }, [side, d]).then(() => frames(3)).then(() => shot(name));
  parts[2] = async () => {
    await road();
    const R = await ev(async () => {
      const { seatOf } = await import('./js/car-cabins.js');
      const v = window.__car(), s = seatOf(v.bodyType); window.__v = v; window.__crimes.length = 0;
      const before = { x: v.x, z: v.z, speed: v.speed };
      const body = __shootCar(v, v.halfWidth, 0.6, 0.2), alive = !v.slumped;
      const r = __shootCar(v, s.x, s.y, s.z);
      window.__before = before;
      return { alive, mark: r.mark, slumped: !!v.slumped, crimes: __crimes.join(), speed: +before.speed.toFixed(1) };
    });
    ok(R.alive, 'a shot in the door leaves the driver be');
    ok(R.slumped && R.mark === 'kill' && /kill/.test(R.crimes), 'a shot through the window hits the driver ' + JSON.stringify(R));
    await look('p2-driver', Math.random() < 0.5 ? 1 : -1, 4.5);
    await frames(120);
    const S = await ev(() => ({ edge: !!__v.edge, speed: Math.hypot(__v.vx, __v.vz) + __v.speed, moved: +Math.hypot(__v.x - __before.x, __v.z - __before.z).toFixed(1) }));
    ok(!S.edge && S.speed < 0.6, 'the car rolls to a stop with nobody at the wheel ' + JSON.stringify(S));
    await look('p2-driver-stopped', 1, 4);
  };
  parts[3] = async () => {
    await road();
    const R = await ev(async () => {
      const { BODY_SPECS } = await import('./js/cars.js');
      await new Promise((r) => requestAnimationFrame(r));
      const v = window.__car(), s = BODY_SPECS[v.bodyType]; window.__v = v; window.__wz = s;
      const r = __shootCar(v, s.wheelX, s.wheelRadius, s.wheelZ);
      return { kind: r.kind, flat: v.flat, slumped: !!v.slumped };
    });
    ok(R.kind === 'car' && R.flat === 2 && !R.slumped, 'a shot at a front wheel bursts it ' + JSON.stringify(R));
    await frames(30); await look('p3-flat', 1, 4.5);
    await frames(120);
    const v1 = await ev(() => __v.speed);
    await frames(220);
    const S = await ev(() => ({ speed: __v.speed, edge: !!__v.edge }));
    ok(v1 < 6.5 && S.speed < 0.6, `it slows (${v1.toFixed(1)} m/s) and stops (${S.speed.toFixed(1)} m/s)`);
    // a police car
    await ev(() => { __city.wanted.alarm(3); });
    const up = await until(() => __city.wanted.allCars().some((p) => !p.parked), null, 90000);
    ok(up, 'a police car comes');
    if (up) {
      const P = await ev(() => {
        const q = __city.wanted.allCars().find((p) => !p.parked), y = q.heading, fx = Math.sin(y), fz = Math.cos(y), s = __wz, x = 0.8;
        const at = [q.position.x + fz * x + fx * 1.35, q.root.position.y + 0.35, q.position.z - fx * x + fz * 1.35];
        window.__q = q; const r = __city.gameplay.testShot([at[0] + fz * 3, at[1] + 0.15, at[2] - fx * 3], at);
        return { kind: r.kind, flat: q.flat };
      });
      ok(P.kind === 'pcar' && P.flat > 0, 'its tyre bursts too ' + JSON.stringify(P));
      await frames(40);
      ok(await ev(() => __q.speed < 11), 'and it is slowed, still beatable');
    }
  };
  parts[4] = async () => {
    await road();
    ok(await until(() => __city.trafficSystem.buses.some((b) => b.edge), null, 120000), 'a bus about');
    await ev(() => { const c = __city, P = c.controllerManager.entities.person.position; window.__v = c.trafficSystem.buses.filter((b) => b.edge).sort((a, q) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(q.x - P.x, q.z - P.z))[0]; });
    await look('p4-bus-before', 1, 7);
    const R = await ev(async () => {
      const c = __city, P = c.controllerManager.entities.person.position;
      const b = __v ||  c.trafficSystem.buses.filter((b) => b.edge).sort((a, q) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(q.x - P.x, q.z - P.z))[0];
      window.__v = b; window.__look = true;
      window.__v = b; __crimes.length = 0;
      window.__bus = (x, y, z) => __shootCar(b, x, y, z);
      const win = __bus(1.28, 2.0, -1), body = __bus(1.28, 0.9, 0);
      return { win: win.kind, body: body.kind, mark: win.mark, crimes: __crimes.join() };
    });
    ok(R.win === 'bus' && R.body === 'bus' && !!R.mark && /hit/.test(R.crimes), 'bullets hit a bus and stop there ' + JSON.stringify(R));
    await ev(() => { __bus(1.28, 2.1, 0.2); __bus(1.28, 2.0, -0.4); __bus(1.28, 2.2, -0.9); });
    await frames(5); ok(await ev(() => __city.gameplay.shotMarks >= 4), 'the holes and cracks stay on it');
    await look('p4-bus', 1, 6);
    const D = await ev(() => { __bus(-1.28, 2.0, 4.6); return !!__v.slumped; });
    ok(D, 'the bus driver is shot');
    await frames(90);
    ok(await ev(() => __v.speed < 0.5), 'the bus stops');
    await ev(() => { for (let i = 0; i < 40 && !__v.burnt; i++) __bus(1.28, 0.9, 1); });
    await frames(25);
    ok(await ev(() => !!__v.burnt && __city.gameplay.blastLog.length > 0), 'enough shots and it is a wreck');
    await look('p4-bus-wreck', 1, 16);
    const T = await ev(() => { const t = __city.trams?.trams.find((t) => t.active && t.cx !== undefined); if (!t) return null;
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), y = t.m.elements[13] + 1.8;
      const r = __city.gameplay.testShot([t.cx + fz * 4, y, t.cz - fx * 4], [t.cx, y, t.cz]); window.__t = t; return { kind: r.kind, v: t.v, dwell: t.dwell }; });
    ok(T && T.kind === 'tram' && T.v === 0 && T.dwell > 10, 'a tram takes the hit and stands ' + JSON.stringify(T));
  };
  parts[5] = async () => {
    await road();
    ok(await until(() => __city.deliveryScooters?.nearest(), null, 120000), 'a scooter about');
    const R = await ev(async () => {
      const c = __city, cm = c.controllerManager, P = cm.entities.person, frame = () => new Promise((r) => requestAnimationFrame(r));
      P.ghost = false;
      const { meetPlayer, roomAhead } = await import('./js/two-wheels.js');
      // on foot, the car and the bicycle against a bike at a spot
      const x = P.position.x, z = P.position.z, out = {};
      P.position.x = x + 0.2; meetPlayer(cm, x, z); out.foot = +Math.hypot(P.position.x - x, P.position.z - z).toFixed(2);
      out.brake = roomAhead(0, 0, 0, 1, [], [{ placed: true, x: 0, z: 2 }]);
      out.clear = roomAhead(0, 0, 0, 1, [], []) === Infinity;
      // driven into at speed: a scooter goes over
      const S = c.deliveryScooters.scooters.filter((s) => s.parts.group.visible)[0];
      cm.setMode('car'); const k = cm.entities.car;
      for (let i = 0; i < 6 && !(S.down > 0); i++) { k.position.x = S.x; k.position.z = S.z; k.heading = S.heading; k.speed = 12; await frame(); }
      out.down = S.down > 0;
      const ext = []; c.deliveryScooters.footprints(ext); out.boxes = ext.length;
      return out;
    });
    ok(R.foot > 0.7 && R.brake === 0 && R.clear, 'a bike keeps the player off and brakes for people ' + JSON.stringify(R));
    ok(R.down && R.boxes > 0, 'run into, a scooter goes over; the traffic is told where they are');
    await frames(20); await shot('p5-scooter');
    const B = await ev(async () => {
      const c = __city, cm = c.controllerManager, frame = () => new Promise((r) => requestAnimationFrame(r));
      const lamp = [...c.knockdown.hash.values()].flatMap((l) => [...l]).filter((p) => !p.gone).sort((a, b) => Math.hypot(a.x - cm.entities.car.position.x, a.z - cm.entities.car.position.z) - Math.hypot(b.x - cm.entities.car.position.x, b.z - cm.entities.car.position.z))[0];
      cm.setMode('cyclist'); const b = cm.entities.cyclist; let min = 9;
      b.position.x = lamp.x; b.position.z = lamp.z - 4; b.position.y = cm.getGroundHeight(b.position.x, b.position.z, 'person'); b.heading = 0; b.speed = 0;
      for (let i = 0; i < 60; i++) { cm.keys.forward = 1; b.heading = 0; await frame(); min = Math.min(min, Math.hypot(b.position.x - lamp.x, b.position.z - lamp.z)); }
      cm.keys.forward = 0; return +min.toFixed(2);
    });
    ok(B > 0.3, `the bicycle does not ride through a pole (${B} m)`);
  };
  // taken off the road in the middle of an intersection, then bumped: it slides, and nothing errors
  parts[6] = async () => {
    await road();
    for (const how of ['shot', 'burnt']) {
      ok(await until(() => { const v = __city.trafficSystem.cars.find((c) => c.conn && !c.driven && !c.bus); if (!v) return false; window.__v = v; return true; }, null, 200000), how + ': a car half way round a corner');
      const R = await ev(async (how) => {
        const v = window.__v, T = __city.trafficSystem, was = !!v.conn, x = v.x, z = v.z;
        if (how === 'shot') for (let i = 0; i < 8; i++) T.shootCar(v); else __city.gameplay.carFire.hurt('traffic', v, 999, false);
        const off = !v.edge && !v.conn && !v.move;
        v.vx = 3; v.vz = 2;
        for (let i = 0; i < 15; i++) await new Promise((r) => requestAnimationFrame(r));
        return { was, off, moved: +Math.hypot(v.x - x, v.z - z).toFixed(1) };
      }, how);
      ok(R.was && R.off && R.moved > 0.1, how + ': off the road whole, and it slides ' + JSON.stringify(R));
    }
  };
  await parts[PART]();
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

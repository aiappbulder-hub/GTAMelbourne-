// Whole street races in the live game (real traffic and trams), stepped by hand at 1/30 s with the page's own loop held, so
// it is the same on a slow machine. The player's car is driven down the same line by a driver of js/race-racers.js.
// Asserts for every route: no racer in a building or on a kerb island, no overlaps with cars, the pack spread out,
// nobody stuck for long, believable finish times, gates on the ground from kerb to kerb, place, prize and retry.
//   PORT=8782 [ROUTES=0,1,2] [SHOTS=/some/dir] node tools/melbourne/test-street-race.cjs   (the repo root served on PORT)
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 }, deviceScaleFactor: 1, serviceWorkers: 'block' })).newPage();
  p.setDefaultTimeout(480000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  await p.addInitScript(() => { // (window.__hold: the page's animation loop waits)
    const raf = window.requestAnimationFrame.bind(window);
    let held = [];
    window.requestAnimationFrame = (f) => (window.__hold ? (held.push(f), 0) : raf(f));
    window.__go = () => { window.__hold = false; const h = held; held = []; h.forEach((f) => raf(f)); };
  });
  await p.goto(`http://localhost:${process.env.PORT || 8952}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice&norival`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.streetRace && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { polling: 1000 });
  await p.waitForTimeout(2000);
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    __city.selectMode('car');
    const { createRacers } = await import('./js/race-racers.js'), { createSolids } = await import('./js/race-line.js');
    const { vehicleContact } = await import('./js/vehicle-physics.js'), { BLOCKS } = await import('./js/melbourne-config.js'), { terrainHeight } = await import('./js/terrain.js');
    const C = __city, S = C.streetRace, T = C.trafficSystem, cm = C.controllerManager, car = cm.entities.car;
    const solids = createSolids({ blocks: BLOCKS, colliders: (x, z, r) => cm.nearColliders(x, z, r), ground: terrainHeight });
    let el = 1000, me = null, X = null;
    const box = (x, z, h, hl, hw) => ({ x, z, sin: Math.sin(h), cos: Math.cos(h), halfL: hl, halfW: hw });
    window.__race = {
      async start(i) {
        window.__hold = true; // (once the loop's next frame has asked for another)
        const r = await S.start(i);
        me = createRacers({ P: S.line, solids, defs: [{ skill: 0.85, nerve: 0.8 }], slots: [{ s: 60, lat: 0 }], vTop: 38 });
        const m = me.list[0], q = me.locate(car.position.x, car.position.z, 0, 200, {});
        Object.assign(m, { x: car.position.x, z: car.position.z, h: car.heading, s: q.s, lat: q.lat, lane: q.lat, aim: q.lat, i: q.i, react: 0.2 });
        X = { frames: 0, building: 0, kerb: 0, racers: 0, traffic: 0, player: 0, trams: 0, gap: 0, gapN: 0, stuck: 0, longest: 0, jumps: 0, places: new Set(), spots: [], jam: [] };
        return r;
      },
      /** until(debug, t) or `secs` of racing; returns the state */
      run(secs, until = '') {
        const dt = 1 / 30, stop = until ? new Function('d', 'S', 'me', 'return ' + until) : null;
        for (let n = 0; n < secs * 30; n++) {
          el += dt;
          const m = me.list[0], racing = S.state === 'racing';
          const list = S.racers.list, last = list.map((r) => [r.x, r.z]);
          if (racing) {
            const o = [];
            for (const v of [...T.cars, ...(T.buses || [])]) if (!v.driven && (v.edge || v.parked) && Math.abs(v.x - m.x) < 110 && Math.abs(v.z - m.z) < 110) o.push({ x: v.x, z: v.z, h: v.yaw + (v.yawOffset || 0), v: v.speed || 0, hl: v.halfL ?? v.half, hw: v.halfWidth, mass: v.mass ?? 1600, vx: Math.sin(v.yaw) * (v.speed || 0) + (v.vx || 0), vz: Math.cos(v.yaw) * (v.speed || 0) + (v.vz || 0), hit(q) { v.speed = Math.max(0, q.vx * q.sin + q.vz * q.cos); v.vx = q.vx - q.sin * v.speed; v.vz = q.vz - q.cos * v.speed; v.yawVel = q.angularVel - (v.yawRate || 0); v.impactTime = Math.max(v.impactTime || 0, 0.8); } }); // (shoved, as the player's own car shoves them)
            for (const f of C.trams.footprints(m.x, m.z, 90)) o.push({ x: f.x, z: f.z, h: f.yaw, v: f.speed || 0, hl: f.halfL, hw: f.halfW, mass: 0 });
            for (const r of list) o.push({ x: r.x, z: r.z, h: r.h, v: r.v, hl: 2.3, hw: 0.95, mass: 1500 });
            m.x = car.prevX = car.position.x; m.z = car.prevZ = car.position.z; // (pushed by a racer; the traffic sweeps from prevX)
            me.step(dt, o, null, true, () => true);
            car.position.x = m.x; car.position.z = m.z; car.position.y = cm.getGroundHeight(m.x, m.z, 'car'); car.heading = m.h; car.speed = m.v;
          }
          if (m.stuckAll > 6 && !m.told) { m.told = 1; X.me = { s: Math.round(m.s), at: [Math.round(m.x), Math.round(m.z)], lat: m.lat, lane: m.lane, back: m.backT }; }
          if (m.stuckAll < 1) m.told = 0;
          if (window.__cam) C.cameraSystem.update(dt, el);
          T.update(dt, el, car.position, car, 'car', C.cameraSystem.camera);
          C.trams.update(dt, () => ({ peds: [], cars: T.cars, player: car.position }), car.position);
          const ext = C.trams.footprints(car.position.x, car.position.z, 500); ext.push(...S.boxes()); T.setExternals(ext);
          S.update(dt);
          if (racing) {
            X.frames++;
            const live = list.filter((r) => !r.done);
            for (const r of live) {
              const k = solids(r.x, r.z, 5).box(r.x, r.z, r.h, 0.9, 2.25);
              if (k === 2) X.building++; if (k === 1) X.kerb++;
              if (k && X.spots.length < 12) X.spots.push([k, Math.round(r.x), Math.round(r.z), Math.round(r.s)]);
              const L = last[r.k]; if (Math.hypot(r.x - L[0], r.z - L[1]) > 2.4) X.jumps++;
              const a = box(r.x, r.z, r.h, 2.2, 0.9);
              for (const o of list) if (o.k > r.k && vehicleContact(a, box(o.x, o.z, o.h, 2.2, 0.9), {})) X.racers++;
              for (const v of [...T.cars, ...(T.buses || [])]) if ((v.edge || v.parked) && Math.abs(v.x - r.x) < 12 && Math.abs(v.z - r.z) < 12 && vehicleContact(a, box(v.x, v.z, v.yaw + (v.yawOffset || 0), (v.halfL ?? v.half) - 0.1, v.halfWidth - 0.05), {})) X.traffic++;
              for (const f of C.trams.footprints(r.x, r.z, 30)) if (vehicleContact(a, box(f.x, f.z, f.yaw, f.halfL - 0.1, f.halfW - 0.05), {})) X.trams++;
              if (vehicleContact(a, box(car.position.x, car.position.z, car.heading, 2.1, 0.85), {})) X.player++;
              if (Math.abs(r.v) < 1.5 && S.debug().raceT > 3) X.stuck += dt;
              if (r.stuckAll > X.longest) X.longest = r.stuckAll;
              if (r.stuckAll > 5 && !r.told) { r.told = 1; const P = S.line; X.jam.push({ k: r.k, s: Math.round(r.s), at: [Math.round(r.x), Math.round(r.z)], lat: +r.lat.toFixed(1), lane: +r.lane.toFixed(1), room: [P.lo[r.i], P.hi[r.i], P.mid[r.i]].map((v) => +v.toFixed(1)), near: [...T.cars, ...(T.buses || [])].filter((v) => (v.edge || v.parked) && Math.hypot(v.x - r.x, v.z - r.z) < 18).map((v) => { const q = S.racers.locate(v.x, v.z, r.i - 20, r.i + 20, {}); return [+(q.s - r.s).toFixed(1), +q.lat.toFixed(1), +v.speed.toFixed(1), +Math.cos(v.yaw - q.h).toFixed(1)]; }) }); }
            }
            const s = live.map((r) => r.s).sort((x, y) => x - y);
            for (let k = 1; k < s.length; k++) { X.gap += s[k] - s[k - 1]; X.gapN++; }
            X.places.add(1 + list.filter((r) => r.done || r.s > S.debug().mine).length);
          }
          if (S.state === 'done' || S.state === 'idle') break;
          if (stop && stop(S.debug(), S, me)) break;
        }
        return S.debug();
      },
      stats() { return { ...X, places: [...X.places], gap: X.gapN ? X.gap / X.gapN : 0, fin: S.racers.list.map((r) => (r.done ? +r.finishT.toFixed(1) : null)), hits: S.racers.list.map((r) => r.hits), jams: S.racers.list.map((r) => r.jams), moved: S.racers.list.map((r) => r.moved || 0), sAll: S.racers.list.map((r) => Math.round(r.s)) }; },
      money: () => C.missions?.money ?? C.missionSystem?.money ?? null
    };
  });
  const shot = async (name) => {
    if (!SHOTS) return;
    await p.evaluate(() => { window.__cam = true; });
    await p.evaluate(() => { window.__fixedDt = 0.0011; window.__go(); });
    await p.waitForTimeout(6500);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
    await p.evaluate(() => { window.__hold = true; window.__cam = false; });
    await p.waitForTimeout(600);
  };
  const cam = (s) => p.evaluate((q) => { window.__cam = true; const d = __race.run(q); window.__cam = false; return d; }, s);
  for (const i of (process.env.ROUTES || '0,1,2').split(',').map(Number)) {
    const t0 = Date.now();
    await p.evaluate((k) => __race.start(k), i);
    const g = await p.evaluate((k) => ({ name: __city.streetRace.routes[k].name, st: __city.streetRace.state, L: __city.streetRace.line.L,  grid: __city.streetRace.boxes().map((q) => [q.x, q.z]) }), i);
    ok(g.st === 'countdown', `${g.name}: on the grid, ${Math.round(g.L)} m`);
    const apart = Math.min(...g.grid.flatMap((a, k) => g.grid.slice(k + 1).map((c) => Math.hypot(a[0] - c[0], a[1] - c[1]))));
    ok(apart > 5.5, `staggered grid, cars at least ${apart.toFixed(1)} m apart`);
    // every gate: posts on the ground just inside the kerbs, square across
    const gates = await p.evaluate(() => { const S = __city.streetRace, P = S.line, out = [];
      return import('./js/race-line.js').then(async ({ createSolids }) => { const { BLOCKS } = await import('./js/melbourne-config.js'), { terrainHeight } = await import('./js/terrain.js'); const cm = __city.controllerManager;
        const so = createSolids({ blocks: BLOCKS, colliders: (x, z, r) => cm.nearColliders(x, z, r), ground: terrainHeight });
        for (const cp of P.cps) { S.gates[0].place(cp); const e = S.gates[0].ends, hit = so(cp.x, cp.z, 40); out.push({ w: e.w, bad: hit(e.ax, e.az) || hit(e.bx, e.bz), y: Math.max(Math.abs(e.ya - cm.getGroundHeight(e.ax, e.az, 'car')), Math.abs(e.yb - cm.getGroundHeight(e.bx, e.bz, 'car'))) }); }
        S.gates[0].place(P.cps[0]); return out; }); });
    ok(gates.every((q) => !q.bad && q.y < 0.05 && q.w > 5), `${gates.length} gates on the road and the ground, widths ${gates.map((q) => q.w.toFixed(0)).join('/')}`);
    // every metre of the line
    const off = await p.evaluate(async () => { const { createSolids } = await import('./js/race-line.js'), { BLOCKS } = await import('./js/melbourne-config.js'), { terrainHeight } = await import('./js/terrain.js'); const cm = __city.controllerManager, P = __city.streetRace.line;
      const so = createSolids({ blocks: BLOCKS, colliders: (x, z, r) => cm.nearColliders(x, z, r), ground: terrainHeight }); let n = 0; const at = [];
      for (let k = 0; k < P.n - 1; k++) for (const t of [0, 0.5]) { const x = P.X[k] + (P.X[k + 1] - P.X[k]) * t, z = P.Z[k] + (P.Z[k + 1] - P.Z[k]) * t; const q = so(x, z, 5).box(x, z, P.H[k], 0.95, 2.3); if (q) { n++; if (at.length < 8) at.push([q, Math.round(x), Math.round(z), Math.round(P.S[k])]); } }
      return { n, at }; });
    ok(off.n === 0, `metres of the line off the road: ${off.n} ${JSON.stringify(off.at)}`);
    if (SHOTS) { await cam(1.2); await shot(`r${i}-grid`); }
    let d = await cam(4);
    ok(d.state === 'racing', 'racing after the lights');
    if (SHOTS) await shot(`r${i}-off`);
    const cps = await p.evaluate(() => __city.streetRace.line.cps.map((c) => c.s));
    if (SHOTS) {
      await p.evaluate((s) => __race.run(200, `me.list[0].s > ${s - 45}`), cps[1]); await cam(0.7); await shot(`r${i}-gate-a`);
      const bend = await p.evaluate((s) => { const P = __city.streetRace.line; let b = 0, c = 0; for (let k = 0; k < P.n - 60; k++) if (P.S[k] > s + 60 && Math.abs(P.curv[k]) > c + 0.004) { c = Math.abs(P.curv[k]); b = k; } return P.S[b]; }, cps[1]);
      await p.evaluate((s) => __race.run(200, `me.list[0].s > ${s - 34}`), bend); await cam(0.6); await shot(`r${i}-corner`);
      const nx = cps.find((s) => s > bend + 120) || cps[cps.length - 1];
      await p.evaluate((s) => __race.run(200, `me.list[0].s > ${s - 45}`), nx); await cam(0.7); await shot(`r${i}-gate-b`);
    }
    const m0 = await p.evaluate(() => __race.money());
    d = await p.evaluate(() => __race.run(420));
    const s = await p.evaluate(() => __race.stats()), text = await p.evaluate(() => document.querySelector('.sr-count').textContent), m1 = await p.evaluate(() => __race.money());
    console.log('    ', g.name, JSON.stringify(s), text, 'money', m0, m1, 'wall s', Math.round((Date.now() - t0) / 1000));
    ok(d.state === 'done' && d.nextCp === d.cps, `finished through all ${d.cps} gates in ${d.raceT.toFixed(1)} s: ${text}`);
    ok(s.building === 0 && s.kerb === 0, `racer frames in a building ${s.building}, on a kerb ${s.kerb}`);
    ok(s.racers + s.player + s.traffic + s.trams <= s.frames * 0.004, `overlaps: racers ${s.racers}, player ${s.player}, traffic ${s.traffic}, trams ${s.trams} in ${s.frames} frames`);
    ok(s.gap > 9, `mean gap between racers ${s.gap.toFixed(1)} m`);
    ok(s.longest < 15 && s.stuck < 40, `stuck: ${s.stuck.toFixed(1)} racer-seconds in all, longest ${s.longest.toFixed(1)} s`);
    ok(s.jumps === 0, `no jumps (${s.jumps})`);
    const place = +(/^(\d)/.exec(text) || [])[1], ahead = s.fin.filter((f) => f !== null && f <= d.raceT + 0.05).length;
    ok(place === ahead + 1, `placed ${place} with ${ahead} racers home first`);
    if (m0 !== null) { const base = [3000, 1500, 600][place - 1] || 0; ok(m1 - m0 === base + d.bonus, `paid $${m1 - m0} ($${base} + bonus $${d.bonus})`); }
    ok(s.places.length > 1, `position changed during the race: ${s.places.join(', ')}`);
    // straight into another go
    await p.evaluate((k) => __race.start(k), i);
    const again = await p.evaluate(() => ({ st: __city.streetRace.state, cp: __city.streetRace.debug().nextCp, s: __city.streetRace.debug().rivals.map((r) => r.s) }));
    ok(again.st === 'countdown' && again.cp === 0 && again.s.every((v) => v < 300), 'retry puts everybody back on the grid');
    await p.evaluate(() => __city.streetRace.end());
  }
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });

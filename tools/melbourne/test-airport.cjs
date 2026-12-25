// Melbourne Airport (melbourne3d/js/airport*.js, light-plane.js) in the game, on Low: PASS/FAIL lines. Needs playwright and the site served.
//   node tools/melbourne/test-airport.cjs http://localhost:8000      (PART=1 the airport and the flight, PART=2 as a phone
// player with real taps; both without PART. OUT=dir saves pictures)
// The road out is driven, the GPS routes there, the airliners are run through whole turnarounds, and the light plane is flown: off, round, down, out, and into a wall.
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8000';
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  (' + extra + ')' : ''}`); };
const PART = +(process.env.PART || 0), OUT = process.env.OUT;

// PART 2: Teleport, board, take off, land and get out, every step a tap on what is on the screen
async function phone(b) {
  const ctx = await b.newContext({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const shot = (n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` });
  const cdp = await ctx.newCDPSession(p), touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const mid = async (s) => { const r = await p.locator(s).boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const until = (f, t = 120000) => p.waitForFunction(f, null, { timeout: t, polling: 500 });
  // the prompt button must be on the screen and clear of the stick and the action buttons
  const clear = () => p.evaluate(() => {
    const seen = (e) => !e.hidden && e.getBoundingClientRect().width > 0, box = (e) => e.getBoundingClientRect();
    const q = [...document.querySelectorAll('.in-prompt')].find(seen); if (!q) return 'no prompt';
    const a = box(q), over = [...document.querySelectorAll('#touch-stick, .touch-action')].filter(seen).filter((e) => { const c = box(e); return a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom; });
    return a.left < 0 || a.right > innerWidth ? 'off screen' : over.map((e) => e.id || e.dataset.touchAction).join() || 'ok';
  });
  try {
    await p.goto(`${base}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro`, { timeout: 200000 });
    await p.waitForFunction(() => window.__city?.airport && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 250000 });
    await p.locator('#btn-teleport').tap(); await p.locator('[data-teleport="airport"]').tap();
    await until(() => window.__city.airport.built && window.__city.airport.plane.near()); await p.waitForTimeout(5000);
    await shot('airport-arrive');
    check(await p.evaluate(() => window.__city.controllerManager.activeMode === 'person'), 'phone: Teleport puts you on foot within reach of the plane');
    let c = await clear(); check(c === 'ok', 'phone, landscape: the board button is clear of the controls', c);
    await p.setViewportSize({ width: 360, height: 740 }); await p.waitForTimeout(3000); await shot('airport-portrait');
    c = await clear(); check(c === 'ok', 'phone, portrait: the board button is clear of the controls', c);
    await p.setViewportSize({ width: 740, height: 360 }); await p.waitForTimeout(3000);
    await p.locator('.in-prompt:visible', { hasText: 'Fly the plane' }).tap();
    await until(() => window.__city.controllerManager.activeMode === 'helicopter'); await p.waitForTimeout(2000);
    await shot('airport-boarded');
    const labels = await p.evaluate(() => [...document.querySelectorAll('#touch-controls [data-touch-label]')].map((e) => e.textContent).join());
    check(/Climb/.test(labels) && /Dive/.test(labels), 'phone: the buttons read Climb and Dive', labels);
    const s = await mid('#touch-stick'), up = await mid('[data-touch-action="up"]'), dn = await mid('[data-touch-action="down"]'), push = { x: s.x, y: s.y - 60, id: 1 };
    await touch('touchStart', [{ x: s.x, y: s.y, id: 1 }]); await touch('touchMove', [push]); await touch('touchStart', [push, { x: up.x, y: up.y, id: 2 }]);
    await until(() => window.__city.airport.plane.state.y > 13.9 + 30, 200000); await shot('airport-flying');
    await touch('touchEnd', []);
    check(true, 'phone: stick up and Climb takes off');
    // (set down on a short final over the runway, so the landing does not take all day; Dive is then simply held)
    await p.evaluate(() => { const A = window.__city.airport.plane; Object.assign(A.state, { x: -2200, y: 45, z: -3895, heading: -Math.PI / 2, speed: 45, vy: 0, pitch: 0, roll: 0, throttle: 0.4, air: true }); A.ent.position.set(-2200, 45, -3895); });
    await touch('touchStart', [{ x: dn.x, y: dn.y, id: 3 }]);
    await until(() => !window.__city.airport.plane.state.air, 200000); await touch('touchEnd', []);
    await until(() => window.__city.airport.plane.state.speed < 0.5, 200000);
    check(await p.evaluate(() => window.__city.controllerManager.activeMode === 'helicopter' && !window.__city.airport.plane.state.air), 'phone: holding Dive lands it softly and it stops by itself');
    c = await clear(); check(c === 'ok', 'phone: Get out is clear of the controls', c);
    await p.locator('.in-prompt:visible', { hasText: 'Get out' }).tap();
    await until(() => window.__city.controllerManager.activeMode === 'person');
    check(true, 'phone: one tap gets out');
  } catch (e) { check(false, 'phone: ran to the end', e.message.slice(0, 300)); await shot('airport-error'); }
  check(!errs.length, 'phone: no page errors', errs.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PART === 2) { await phone(b); await b.close(); process.exit(failed ? 1 : 0); }
  const p = await b.newPage({ viewport: { width: 480, height: 270 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  try {
    await p.goto(`${base}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro`);
    await p.waitForFunction(() => window.__city?.airport && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 150000 });
    await p.evaluate(() => { window.__fixedDt = 0.001; });
    const r = await p.evaluate(async () => {
      const C = window.__city, cm = C.controllerManager, A = C.airport, D = await import('./js/airport-data.js'), o = {}, S = A.plane.state;
      const key = (k, v) => cm.setTouchInput(k, v), none = () => ['forward', 'backward', 'left', 'right', 'up', 'down'].forEach((k) => key(k, 0));
      o.before = A.built;
      const gps = C.map.gps || (await import('./js/gps.js')).createGps(), rt = gps.route(0, 0, D.KERB.x, D.KERB.z);
      o.gps = rt && { len: Math.round(rt.length), end: rt.end, last: rt.pts.slice(-1)[0] };
      // Airport Drive, in the car: kept on the line, on the ground all the way, never stopped
      C.selectMode('car'); C.teleportTo(D.DRIVE[0].x, D.DRIVE[0].z, 0);
      const car = cm.getActiveEntity(); let worst = 0, i = 1, n = 0, jump = 0, py = null;
      const way = [...D.DRIVE, { x: -3150, z: -3540 }];
      for (; n < 2500 && i < way.length; n++) {
        const w = way[i], d = Math.hypot(w.x - car.position.x, w.z - car.position.z);
        if (d < 5) { i++; continue; }
        car.heading = Math.atan2(w.x - car.position.x, w.z - car.position.z); key('forward', car.speed < 14 ? 1 : 0);
        cm.update(0.05, n * 0.05);
        worst = Math.max(worst, Math.abs(car.position.y - cm.getGroundHeight(car.position.x, car.position.z, 'car', car.position.y)));
        if (py !== null) jump = Math.max(jump, Math.abs(car.position.y - py)); py = car.position.y;
      }
      none(); o.drive = { reached: i >= way.length, steps: n, worst: +worst.toFixed(2), jump: +jump.toFixed(2), at: [car.position.x | 0, car.position.y, car.position.z | 0] };
      const cam = { x: -2850, y: 30, z: -3700 };
      for (let k = 0; k < 9 && !A.built; k++) A.update(0.1, cam);
      o.built = A.built;
      let tris = 0, draws = 0; A.group.traverseVisible((m) => { if (m.isMesh) { draws++; const g = m.geometry, c = (g.index ? g.index.count : g.attributes.position.count) / 3; tris += c * (m.isInstancedMesh ? m.count : 1); } }); o.cost = { draws, tris: Math.round(tris) };
      let bytes = 0; const seen = new Set(); A.group.traverse((m) => { if (!m.isMesh) return; for (const a of [...Object.values(m.geometry.attributes), m.geometry.index, m.instanceMatrix]) if (a && !seen.has(a.array)) { seen.add(a.array); bytes += a.array.byteLength; } }); o.cost.mb = +(bytes / 1e6).toFixed(2);
      // the airliners: a quarter of an hour of them
      const T = A.traffic, seenStates = T.jets.map(() => new Set()), loops = T.jets.map(() => 0); let close = 1e9, both = 0, off = 0;
      for (let k = 0; k < 20000; k++) {
        T.update(0.05, cam, false);
        T.jets.forEach((j, q) => { const had = seenStates[q].size && j.state === 'takeoff' && j._p !== 'takeoff'; if (had) loops[q]++; j._p = j.state; seenStates[q].add(j.state); if (j.state !== 'approach' && j.state !== 'takeoff' && j.state !== 'away' && (j.x < -3460 || j.x > -2090 || j.z < -3920 || j.z > -3660)) off++; });
        const L = [...T.jets, ...T.still].filter((j) => j.y < 40 && j.y > 0); for (let a = 0; a < L.length; a++) for (let c = a + 1; c < L.length; c++) close = Math.min(close, Math.hypot(L[a].x - L[c].x, L[a].z - L[c].z));
        if (T.jets.filter((j) => /roll|takeoff|line/.test(j.state) && j.y < 30 && j.x > -3440).length > 1) both++;
      }
      o.jets = { states: seenStates.map((s) => s.size), loops, close: Math.round(close), both, off };
      // the light plane
      const fly = (secs, until) => { for (let k = 0; k < secs * 20; k++) { cm.update(0.05, k * 0.05); A.update(0.05, S); if (until && until()) return true; } return !until; };
      C.selectMode('person'); cm.placePerson(D.STAND.x + 3, D.AP.y, D.STAND.z + 3, 0);
      o.board = A.plane.board() && cm.activeMode === 'helicopter' && cm.getActiveEntity().plane === true;
      const put = (x, y, z, h, v, air, thr) => { Object.assign(S, { x, y, z, heading: h, speed: v, vy: 0, pitch: 0, roll: 0, throttle: thr, air }); A.plane.ent.position.set(x, y, z); };
      put(-2140, D.AP.y, D.RUNWAY.z, -Math.PI / 2, 0, false, 0);
      key('forward', 1); fly(3); key('up', 1); o.off = fly(25, () => S.air && S.y > D.AP.y + 40); o.offX = Math.round(S.x); o.altHud = S.y;
      none(); const y0 = S.y; fly(10); o.level = { dy: +(S.y - y0).toFixed(1), roll: +S.roll.toFixed(3) };
      const h0 = S.heading; key('left', 1); fly(4); none(); o.turn = +(S.heading - h0).toFixed(2); key('down', 0);
      // down again: a plain approach, engine back, a flare
      put(-2075, D.AP.y + 24, D.RUNWAY.z, -Math.PI / 2, 40, true, 0.15); key('down', 0.35); fly(20, () => S.y < D.AP.y + 6); none(); key('up', 0.12); o.down = fly(25, () => !S.air); none(); key('backward', 1); o.stop = fly(25, () => S.speed < 0.5) && !S.air && cm.activeMode === 'helicopter'; none();
      o.stopX = Math.round(S.x); o.left = A.plane.leave() && cm.activeMode === 'person' && !cm.entities.helicopter.plane; const q = cm.entities.person.position; o.beside = +Math.hypot(q.x - S.x, q.z - S.z).toFixed(1);
      A.update(0.05, S); o.again = A.plane.board();
      put(-2820, D.AP.y + 7, -3500, Math.PI, 50, true, 0.8); o.wreck = fly(6, () => cm.activeMode === 'person'); o.thrown = { y: +(q.y - (cm.getGroundHeight(q.x, q.z, 'person') ?? 0)).toFixed(2), x: q.x | 0, z: q.z | 0, slot: !cm.entities.helicopter.plane };
      for (let k = 0; k < 120; k++) A.update(0.05, S); o.fresh = Math.hypot(S.x - D.STAND.x, S.z - D.STAND.z) < 1;
      cm.placePerson(D.STAND.x + 3, D.AP.y, D.STAND.z + 3, 0); A.plane.board(); put(-2000, 250, -6700, Math.PI, 60, true, 0.8); fly(25); o.edge = { z: Math.round(S.z), home: Math.cos(S.heading) > 0 };
      C.selectMode('person'); A.update(0.05, S); o.slot = !cm.entities.helicopter.plane;
      C.teleportTo(0, 0); for (let k = 0; k < 5; k++) A.update(0.1, { x: 0, y: 5, z: 0 }); o.dropped = !A.built; o.memTex = C.renderer.info.memory;
      return o;
    });
    console.log(JSON.stringify(r));
    check(!r.before, 'nothing is built while you are in the city');
    check(r.gps && r.gps.end < 6 && r.gps.len < 9000, 'the GPS routes from the CBD to the terminal kerb', JSON.stringify(r.gps));
    check(r.drive.reached && r.drive.worst < 0.35 && r.drive.jump < 0.6, 'Airport Drive can be driven all the way in', JSON.stringify(r.drive));
    check(r.built, 'the airport is built when you are near');
    check(r.cost.draws < 45 && r.cost.tris < 90000 && r.cost.mb < 8, 'within its budget on Low', JSON.stringify(r.cost));
    check(r.jets.states.every((s) => s >= 10) && r.jets.loops.every((l) => l >= 1) && r.jets.loops[0] + r.jets.loops[1] >= 3, 'airliners land, taxi, park, push back and take off, over and over', JSON.stringify(r.jets));
    check(r.jets.close > 30 && !r.jets.both && !r.jets.off, 'they never meet, share the runway or leave the tarmac', `closest ${r.jets.close} m`);
    check(r.board, 'you can get into the light plane');
    check(r.off && r.offX > -3440, 'it takes off within the runway', `at x ${r.offX}`);
    check(Math.abs(r.level.dy) < 25 && Math.abs(r.level.roll) < 0.05, 'hands off it levels itself', JSON.stringify(r.level));
    check(r.turn > 0.8, 'it banks and turns left', `${r.turn} rad`);
    check(r.down && r.stop && r.left && r.beside < 5, 'it lands, stops and lets you out beside it', `stopped at x ${r.stopX}, ${r.beside} m away`);
    check(r.wreck && Math.abs(r.thrown.y) < 1.5 && r.thrown.slot && r.fresh, 'a crash throws you clear and leaves a fresh plane', JSON.stringify(r.thrown));
    check(r.edge.home && r.slot, 'it turns back at the edge of the map, and the helicopter gets its slot back', JSON.stringify(r.edge));
    check(r.dropped, 'the airport is thrown away when you are far');
  } catch (e) { check(false, 'ran to the end', e.message); }
  check(!errs.length, 'no page errors', errs.slice(0, 3).join(' | '));
  await p.close();
  if (!PART) await phone(b);
  await b.close();
  process.exit(failed ? 1 : 0);
})();

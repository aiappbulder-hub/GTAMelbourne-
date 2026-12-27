// tools/melbourne/test-penthouse.cjs: the Eureka penthouse (js/penthouse.js). Walks up to the lobby doors on Riverside
// Quay, walks into them (the cut scene, the lift ride up), checks the floors (living, sunken lounge, stair, mezzanine, terrace), that walls, glass,
// balustrades and furniture stop the player and the camera stays in, then rides back down.
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-penthouse.cjs [shots-dir]
// (or without a server: NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" PORT=8765 node tools/melbourne/test-penthouse.cjs)
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const SHOTS = process.argv[2] || null;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: SHOTS ? { width: 960, height: 600 } : { width: 360, height: 230 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.penthouse && __city.missions && __city.gameplay, null, { timeout: 600000 });
  await p.waitForTimeout(3000);
  const until = (fn, ms = 30000, arg) => p.waitForFunction(fn, arg, { timeout: ms * 10, polling: 250 });
  const pos = () => p.evaluate(() => { const e = __city.controllerManager.entities.person.position; return { x: e.x, y: e.y, z: e.z }; });
  const ph = () => p.evaluate(() => __city.penthouse.debug());
  const B = await p.evaluate(() => __city.penthouse.bounds);
  const Y = B.y;
  const fmt = (q) => `(${q.x.toFixed(2)}, ${(q.y - Y).toFixed(2)} over the floor, ${q.z.toFixed(2)})`;
  const inPlate = (q) => q.x > B.x0 - 0.05 && q.x < B.x1 + 0.05 && q.z > B.z0 - 0.05 && q.z < B.z1 + 0.05 && q.y > Y - 1 && q.y < Y + B.h;
  const place = (x, dy, z, h) => p.evaluate(([x, y, z, h]) => { __city.controllerManager.placePerson(x, y, z, h); __city.cameraSystem.resetForTeleport(); }, [x, Y + dy, z, h]);
  // hold W until the player stops moving (or `ms` is up); the camera turns behind the player first
  const walk = async (ms = 45000) => {
    await p.waitForTimeout(1200);
    await p.keyboard.down('KeyW');
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < ms) {
      await p.waitForTimeout(1500);
      const q = await pos();
      if (last && Math.hypot(q.x - last.x, q.z - last.z) < 0.02) break;
      last = q;
    }
    await p.keyboard.up('KeyW');
    await p.waitForTimeout(400);
    return pos();
  };
  const camIn = async () => {
    const c = await p.evaluate(() => { const c = __city.cameraSystem.camera.position; return { x: c.x, y: c.y, z: c.z }; });
    return { c, ok: inPlate(c) };
  };

  // --- the lobby doors ----------------------------------------------------------------------------------------------
  const door = await p.evaluate(() => __city.penthouse.door);
  await p.evaluate(([x, z, h]) => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); }, [door.x, door.z - 7, 0]);
  await p.waitForTimeout(2500);
  ok((await ph()).door === null, 'no prompt 7 m from the lobby doors');
  await shot('1-lobby');
  // walking into the lobby doors: the cut scene (js/door-scene.js), the lift ride, the lift doors sliding open (no key)
  await p.keyboard.down('KeyW');
  await until(() => __city.doorScene.active, 60000);
  await p.keyboard.up('KeyW');
  ok(await p.evaluate(() => document.body.classList.contains('cinematic')), 'walking into the lobby doors starts the cut scene');
  await until(() => __city.penthouse.inside && !__city.penthouse.fading, 60000);
  await p.waitForTimeout(2500);
  let q = await pos();
  ok(inPlate(q) && Math.abs(q.y - Y) < 0.05, `up the lift: in the penthouse, on its floor ${fmt(q)}, ${(Y).toFixed(1)} m up`);
  ok(await p.evaluate(() => document.body.classList.contains('in-room')), 'in-room state on');
  const d = await p.evaluate(async () => { await __city.penthouse.propsReady; return __city.penthouse.debug(); });
  ok(d.tris > 10000 && d.tris < 120000 && d.cut > 0, `the Forma furniture loaded (${d.tris} triangles) and the tower's model is cut under the floor (${d.cut} parts)`);
  await shot('2-arrival');

  // --- walls and furniture stop the player --------------------------------------------------------------------------
  q = await walk(); // west from the lift: past the island, into the back bar
  ok(inPlate(q) && q.x > -388.7 && q.x < -386 && Math.abs(q.y - Y) < 0.05, `walking west from the lift: stopped by the back bar ${fmt(q)}`);
  // the drawn body (the cast's actor) walked with the player, not left standing where the walk-in ended
  const body = await p.evaluate(() => { const a = __city.cast?.actor('player'); return a ? { x: a.group.position.x, y: a.group.position.y, z: a.group.position.z } : null; });
  ok(!body || Math.hypot(body.x - q.x, body.z - q.z) < 0.3, `the body went with the player after the walk-in (body ${body && fmt(body)}, player ${fmt(q)})`);
  let cam = await camIn();
  ok(cam.ok, `camera inside ${JSON.stringify(cam.c)}`);
  await place(-380, 0, 587, Math.PI); // north, into the glass
  q = await walk();
  ok(q.z > 584.2 && q.z < 584.7 && Math.abs(q.y - Y) < 0.05, `walking north: stopped by the glass ${fmt(q)}`);
  cam = await camIn();
  ok(cam.ok, `camera inside, not out past the glass ${JSON.stringify(cam.c)}`);
  await shot('3-glass');
  // the sunken lounge
  await place(-388, 0, 593.6, 0);
  await p.waitForTimeout(1500);
  q = await pos();
  ok(Math.abs(q.y - (Y - 0.35)) < 0.05, `down in the sunken lounge ${fmt(q)}`);
  q = await walk(); // south: into the TV's credenza
  ok(q.z < 595.1 && q.z > 594, `stopped by the TV ${fmt(q)}`);

  // --- the stair to the mezzanine -----------------------------------------------------------------------------------
  await place(-374.7, 0, 589.6, 0);
  q = await walk(90000);
  ok(Math.abs(q.y - (Y + B.mz)) < 0.08 && q.z > 598 && q.z < 601, `up the stair onto the mezzanine, stopped by the bathroom wall ${fmt(q)}`);
  cam = await camIn();
  ok(cam.ok && cam.c.y > Y + B.mz, `camera upstairs ${JSON.stringify(cam.c)}`);
  await shot('4-upstairs');
  await place(-386, B.mz, 599.8, Math.PI); // north: into the balustrade
  q = await walk();
  ok(q.z > 598.0 && q.z < 598.8 && Math.abs(q.y - (Y + B.mz)) < 0.05, `the mezzanine's glass balustrade holds ${fmt(q)}`);
  await place(-389.5, B.mz, 599.6, 0); // south through the bedroom door, into the bedside table
  q = await walk();
  ok(Math.abs(q.y - (Y + B.mz)) < 0.05 && q.z > 601.3 && q.z < 604.1, `into the bedroom, stopped by the bed ${fmt(q)}`);
  await place(-376.3, B.mz, 599.5, 0);
  q = await walk(); // the bathroom: a wall
  ok(q.z < 600.9 && Math.abs(q.y - (Y + B.mz)) < 0.05, `the bathroom wall holds ${fmt(q)}`);
  await place(-379, B.mz, 599.5, 0);
  q = await walk(); // through the bathroom door, into the vanity's end? (no: past it, to the bath)
  ok(q.z > 601.3 && q.z < 610 && Math.abs(q.y - (Y + B.mz)) < 0.05, `into the bathroom ${fmt(q)}`);
  await shot('5-bathroom');
  // under the mezzanine: the ceiling holds the camera down
  await place(-384, 0, 603.5, -Math.PI / 2);
  await p.waitForTimeout(2500);
  cam = await camIn();
  ok(cam.ok && cam.c.y < Y + 3.4, `under the mezzanine the camera stays under its slab ${JSON.stringify(cam.c)}`);

  // --- the terrace -------------------------------------------------------------------------------------------------
  await place(-391.5, 0, 597.5, -Math.PI / 2);
  q = await walk();
  ok(q.x < -394.3 && q.x > -396.6 && Math.abs(q.y - Y) < 0.05, `out through the terrace door, stopped by the plunge pool ${fmt(q)}`);
  await place(-396, 0, 594.6, -Math.PI / 2);
  q = await walk();
  ok(q.x > -401 && q.x < -400.3 && Math.abs(q.y - Y) < 0.05, `the terrace's balustrade holds ${fmt(q)}`);
  await shot('6-terrace');
  ok(await p.evaluate(() => __city.penthouse.inside), 'still inside after all that');

  // --- back down -----------------------------------------------------------------------------------------------------
  const lift = await p.evaluate(() => __city.penthouse.lift);
  await place(lift.x - 1.6, 0, lift.z, Math.PI / 2);
  await p.waitForTimeout(1500);
  await p.keyboard.down('KeyW');
  await until(() => __city.doorScene.active, 60000);
  await p.keyboard.up('KeyW');
  ok(true, 'walking into the lift doors calls the lift (they slide open)');
  await until(() => !__city.penthouse.inside && !__city.penthouse.fading, 60000);
  await p.waitForTimeout(1500);
  q = await pos();
  ok(Math.hypot(q.x - door.x, q.z - door.z) < 1 && Math.abs(q.y - door.y) < 0.5, `back down on Riverside Quay by the doors (${q.x.toFixed(1)}, ${q.y.toFixed(2)}, ${q.z.toFixed(1)})`);
  ok(!(await p.evaluate(() => document.body.classList.contains('in-room'))), 'in-room state off');
  ok(await p.evaluate(() => __city.scene.getObjectByName('eureka')?.visible !== false), "the tower's whole model is back");
  await shot('7-out');
  ok(errs.length === 0, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

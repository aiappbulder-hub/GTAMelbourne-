// tools/melbourne/test-casino.cjs: Crown Casino (js/casino.js). Walks into the promenade doors (the walk-in cut scene: js/door-scene.js), checks the
// floor, walls and tables stop the player, plays a hand of each game (money moves), saves inside (back at the door), goes out.
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-casino.cjs [shots-dir]
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const SHOTS = process.argv[2] || null;
const URL_ = `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: SHOTS ? { width: 960, height: 600 } : { width: 360, height: 230 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto(URL_, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.casino && __city.missions && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const until = (fn, ms = 30000, arg) => p.waitForFunction(fn, arg, { timeout: ms * 10, polling: 250 });
  const pos = () => p.evaluate(() => { const e = __city.controllerManager.entities.person.position; return { x: e.x, y: e.y, z: e.z }; });
  const cz = () => p.evaluate(() => __city.casino.debug());
  const place = (x, z, h) => p.evaluate(([x, z, h]) => { __city.controllerManager.placePerson(x, 1600, z, h); __city.cameraSystem.resetForTeleport(); }, [x, z, h]);
  const door = await p.evaluate(() => __city.casino.door);
  ok(!(await p.evaluate(() => __city.casino.built)), 'the room is not built while the player is nowhere near');
  const inRoom = (q) => q.y > 1550 && q.x > -1000 && q.x < -944 && q.z > 560 && q.z < 596;

  // --- the street door --------------------------------------------------------------------------------------------
  await p.evaluate(([x, z, h]) => { const cm = __city.controllerManager; __city.gameplay.leaveCarNow(); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, h); __city.cameraSystem.resetForTeleport(); }, [door.x + Math.sin(door.heading) * 7, door.z + Math.cos(door.heading) * 7, door.heading + Math.PI]);
  await p.waitForTimeout(2500);
  ok((await cz()).door === null, 'no prompt 7 m from the door');
  await shot('1-outside');
  await p.keyboard.down('KeyW');
  await until(() => __city.doorScene.active, 60000);
  await p.keyboard.up('KeyW');
  ok(await p.evaluate(() => document.body.classList.contains('cinematic') && !__city.casino.inside), 'walking into the doors starts the cut scene (no key)');
  await until(() => __city.doorScene.debug()?.beat === 'pull', 30000);
  ok(true, 'the door is pulled open on its hinge (the pull beat)');
  await until(() => __city.casino.inside && !__city.casino.fading, 60000);
  await p.waitForTimeout(3000);
  ok(await p.evaluate(async () => { await __city.casino.propsReady; return __city.casino.built && !!__city.scene.getObjectByName('CasinoLook') && !!__city.scene.getObjectByName('CasinoPeople'); }), 'the room and its people are built');
  let q = await pos();
  ok(inRoom(q) && Math.abs(q.y - 1600) < 0.05, `inside, on the casino floor ${JSON.stringify(q)}`);
  ok((await cz()).lit && await p.evaluate(() => document.body.classList.contains('in-room')), 'indoor light and in-room state on');
  await shot('2-entrance');
  // walk south into the first blackjack table: stopped by it
  await p.keyboard.down('KeyW');
  for (let k = 0, last = null; k < 12; k++) { await p.waitForTimeout(2500); const z = (await pos()).z; if (last !== null && Math.abs(z - last) < 0.01) break; last = z; }
  await p.keyboard.up('KeyW');
  q = await pos();
  ok(inRoom(q) && q.z < 569.2, `stopped by the blackjack table (z ${q.z.toFixed(2)})`);
  { const body = await p.evaluate(() => { const a = __city.cast?.actor('player'); return a ? { x: a.group.position.x, z: a.group.position.z } : null; });
    ok(!body || Math.hypot(body.x - q.x, body.z - q.z) < 0.3, `the body went with the player after the walk-in ${JSON.stringify(body)}`); }
  ok((await cz()).near === 'blackjack', 'beside a blackjack table');
  const cam = await p.evaluate(() => { const c = __city.cameraSystem.camera.position; return { x: c.x, y: c.y, z: c.z }; });
  ok(inRoom(cam) && cam.y < 1606.5, `camera inside the room ${JSON.stringify(cam)}`);

  // --- the budget on Low, the people, the ways through ------------------------------------------------------------
  const cost = await p.evaluate(() => {
    let draws = 0, tris = 0, big = 0;
    const walk = (o) => { if (!o.visible) return; if (o.isMesh) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); draws++; const i = o.material.map?.image; if (i) big = Math.max(big, i.width, i.height); } o.children.forEach(walk); };
    walk(__city.scene.getObjectByName('CrownCasino').children[0]); // (the room, not the street door)
    return { draws, tris: Math.round(tris), big };
  });
  ok(cost.draws <= 27 && cost.tris < 60000 && cost.big <= 512, `the room on Low: ${cost.draws} draw calls (about 25), ${cost.tris} triangles (< 60000), largest texture ${cost.big}`);
  const snap = () => p.evaluate(() => Array.from(__city.scene.getObjectByName('people-limb').instanceMatrix.array));
  const a0 = await snap(); await p.waitForTimeout(1500); const a1 = await snap();
  ok(a0.filter((v, i) => Math.abs(v - a1[i]) > 0.005).length > 200, `the people are moving (${await p.evaluate(() => __city.casino.life.people.length)} of them)`);
  // every place in the room can be walked to from the doors (a flood fill round the furniture, the player 0.3 m wide)
  const lost = await p.evaluate(async () => {
    const { CASINO, CASINO_PLACES } = await import('./js/casino.js');
    const boxes = __city.controllerManager.colliders.filter((c) => c.room && c.minY < 1601 && c.maxY > 1600.5 && c.minX > -1002 && c.maxX < -942);
    const S = 0.2, R = 0.3, W = Math.round((CASINO.x1 - CASINO.x0) / S), H = Math.round((CASINO.z1 - CASINO.z0) / S);
    const free = (i, j) => { if (i < 1 || j < 1 || i >= W || j >= H) return false; const x = CASINO.x0 + i * S, z = CASINO.z0 + j * S; return !boxes.some((b) => x > b.minX - R && x < b.maxX + R && z > b.minZ - R && z < b.maxZ + R); };
    const cell = (x, z) => [Math.round((x - CASINO.x0) / S), Math.round((z - CASINO.z0) / S)];
    const seen = new Set(), todo = [cell(-972, 562.4)];
    while (todo.length) { const [i, j] = todo.pop(), k = i + j * 1000; if (seen.has(k) || !free(i, j)) continue; seen.add(k); todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); }
    return Object.entries(CASINO_PLACES).filter(([, q]) => q.y && !(() => { const [i, j] = cell(q.x, q.z); return seen.has(i + j * 1000); })()).map(([k]) => k);
  });
  ok(!lost.length, `every place inside is reachable from the doors ${lost}`);

  // --- the games ---------------------------------------------------------------------------------------------------
  const money = () => p.evaluate(() => __city.missions.money);
  await p.evaluate(() => __city.missions.addMoney(5000));
  const m0 = await money();
  await p.keyboard.press('KeyF');
  ok((await cz()).game === 'blackjack', 'F opens the blackjack panel');
  await p.keyboard.press('KeyF'); // deal
  await p.waitForTimeout(300);
  for (let i = 0; i < 4 && (await p.evaluate(() => __city.casino.game.phase)) === 'play'; i++) await p.keyboard.press('KeyG'); // stand
  await p.waitForTimeout(400);
  ok((await p.evaluate(() => __city.casino.game.phase)) === 'done', `a blackjack hand is settled: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await shot('3-blackjack');
  const posBefore = await pos();
  await p.keyboard.press('KeyW'); await p.waitForTimeout(600);
  ok(Math.hypot((await pos()).x - posBefore.x, (await pos()).z - posBefore.z) < 0.05, 'the panel holds the player still');
  await p.keyboard.press('Escape');
  ok((await cz()).game === null, 'Esc leaves the table');
  const m1 = await money();
  ok([0, 100, -100, 150, 200, -200].includes(m1 - m0), `blackjack moved the money by a legal amount (${m1 - m0})`);
  // roulette (the west one): stand on its north side
  await place(-981, 576.4, 0); await p.waitForTimeout(1500);
  ok((await cz()).near === 'roulette', 'beside a roulette table');
  await p.keyboard.press('KeyF'); await p.keyboard.press('Digit1');
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  ok(true, `roulette: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await shot('4-roulette');
  await p.keyboard.press('Escape');
  // baccarat
  await place(-972, 575.6, 0); await p.waitForTimeout(1500);
  ok((await cz()).near === 'baccarat', 'beside a baccarat table');
  await p.keyboard.press('KeyF'); await p.keyboard.press('Digit2');
  await p.waitForTimeout(300);
  ok((await p.evaluate(() => __city.casino.game.phase)) === 'done', `baccarat: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await p.keyboard.press('Escape');
  // pokies (west wall row)
  await place(-998.6, 575, -Math.PI / 2); await p.waitForTimeout(1500);
  ok((await cz()).near === 'pokies', 'in front of a pokie');
  await p.keyboard.press('KeyF'); await p.keyboard.press('KeyF');
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  ok(true, `pokies: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await shot('5-pokies');
  await p.keyboard.press('Escape');
  // not enough cash
  await p.evaluate(() => __city.missions.addMoney(-__city.missions.money + 5));
  await place(-972, 567.6, 0); await p.waitForTimeout(800);
  await p.keyboard.press('KeyF'); await p.keyboard.press('KeyF');
  ok(/Not enough cash/.test(await p.evaluate(() => __city.casino.game.msg)) && (await money()) === 5, 'no bet without the cash');
  await p.keyboard.press('Escape');
  await p.evaluate(() => __city.missions.addMoney(1000));

  // --- blackjack split, a dozen bet, a straight-up number, the Lucky Wheel (rigged: the shoe, the ball and the wheel) ---
  await place(-972, 567.6, 0); await p.waitForTimeout(800);
  await p.evaluate(() => __city.missions.addMoney(20000));
  let mb = await money();
  await p.evaluate(() => __city.casino.shoe.force(['8S', 'KH', '8D', '7C', '3H', 'KS', '5C']));
  await p.keyboard.press('KeyF'); await p.keyboard.press('KeyF'); // open, deal: 8 8 against K 7
  await p.waitForTimeout(300);
  ok(/Split/.test(await p.evaluate(() => document.querySelector('.cz-panel').textContent)), 'a pair offers Split');
  await p.keyboard.press('KeyS');
  await p.waitForTimeout(300);
  ok((await p.evaluate(() => __city.casino.game.hands)) === 2 && (await money()) === mb - 200, 'S splits the pair: two hands, a second bet taken');
  ok((await p.evaluate(() => (document.querySelector('.cz-panel').textContent.match(/Hand [12]/g) || []).length)) === 2, 'the panel shows both hands');
  if (SHOTS) { await p.waitForTimeout(500); await shot('casino-blackjack-split'); }
  await p.keyboard.press('KeyF'); // hit hand 1 (8+3): the 5C
  await p.waitForTimeout(200);
  for (let i = 0; i < 4 && (await p.evaluate(() => __city.casino.game.phase)) === 'play'; i++) await p.keyboard.press('KeyG');
  await p.waitForTimeout(300);
  ok((await p.evaluate(() => __city.casino.game.phase)) === 'done' && /Hand 1/.test(await p.evaluate(() => __city.casino.game.msg)), `split hand settled: ${await p.evaluate(() => __city.casino.game.msg)}`);
  { const d = (await money()) - mb; ok([-200, 0, 200, -100, 100].includes(d), `the split moved the money by a legal amount (${d})`); }
  await p.keyboard.press('Escape');
  // roulette: a dozen, then a straight-up number, on a rigged ball
  await place(-981, 576.4, 0); await p.waitForTimeout(1200);
  mb = await money();
  await p.evaluate(() => { __city.casino.rig.pocket = 15; });
  await p.keyboard.press('KeyF'); await p.keyboard.press('Digit7'); // 2nd 12
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  ok((await money()) === mb + 200 && /2nd 12/.test(await p.evaluate(() => __city.casino.game.msg)), `a 2nd-12 bet on 15 pays 2 to 1: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await p.evaluate(() => { __city.casino.rig.pocket = 17; });
  mb = await money();
  await p.keyboard.press('KeyN'); await p.keyboard.press('Digit1'); await p.keyboard.press('Digit7'); await p.keyboard.press('Enter');
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  ok((await money()) === mb + 3500 && /Straight 17/.test(await p.evaluate(() => __city.casino.game.msg)), `a typed number 17 pays 35 to 1: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await p.keyboard.press('Escape');
  // the Lucky Wheel by the cashier's cage: one spin a day
  await place(-953.5, 591.0, 0); await p.waitForTimeout(1200);
  ok((await cz()).near === 'wheel', 'beside the Lucky Wheel');
  await p.evaluate(() => { __city.casino.wheel.setDay(20000); __city.casino.wheel.force(3); __city.missions.setFlag('lucky_wheel_day', 0); });
  mb = await money();
  await p.keyboard.press('KeyF'); await p.keyboard.press('KeyF');
  ok(await p.evaluate(() => __city.casino.wheel.spinning), 'F spins the wheel');
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  const w1 = await p.evaluate(() => { const w = __city.casino.wheel; const t = ((-w.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); return { seg: Math.floor(t / (Math.PI * 2 / 20)), last: w.lastDay }; });
  ok(w1.seg === 3 && (await money()) === mb + 250, `the pointer landed on segment 3 ($250) and paid it (${w1.seg}, ${(await money()) - mb})`);
  ok(w1.last === 20000 && !(await p.evaluate(() => __city.casino.wheel.canSpin)), 'the spin day is saved and the wheel is locked');
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('gta-melbourne3d-save-v2')).flags.lucky_wheel_day) === 20000, 'the last spin day is in the saved game');
  await p.keyboard.press('KeyF');
  ok(/already spun/.test(await p.evaluate(() => __city.casino.game.msg)) && (await money()) === mb + 250, 'a second spin the same day is refused');
  await p.keyboard.press('Escape');
  if (SHOTS) { await place(-957.5, 587.0, 0.5); await p.waitForTimeout(4000); await shot('casino-lucky-wheel'); await place(-953.5, 591.0, 0); await p.waitForTimeout(1200); }
  await p.evaluate(() => { __city.casino.wheel.setDay(20001); __city.casino.wheel.force(10); });
  await p.keyboard.press('KeyF'); await p.keyboard.press('KeyF');
  await until(() => __city.casino.game && __city.casino.game.phase === 'done', 20000);
  ok(/rare car/i.test(await p.evaluate(() => __city.casino.game.msg)), `the next day it spins again: ${await p.evaluate(() => __city.casino.game.msg)}`);
  await until(() => __city.gameplay.isShown('skyline-centenario'), 30000);
  ok(true, 'the rare car is parked outside Crown');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { __city.casino.wheel.setDay(null); __city.gameplay.unshow('skyline-centenario'); });

  // --- views for the eye -------------------------------------------------------------------------------------------
  if (SHOTS) {
    for (const [n, x, z, h] of [['6-floor', -972, 563, 0], ['7-cage', -966, 589, Math.PI * 0.85], ['8-tables', -957, 574, -Math.PI / 2]]) {
      await place(x, z, h); await p.waitForTimeout(4000); await shot(n);
    }
  }

  // --- the fridge, a jackpot, the sound, the alarm -----------------------------------------------------------------
  ok(await p.evaluate(() => /The Casino/i.test(document.getElementById('hud-location').textContent)), 'the corner of the screen says The Casino');
  await place(-990, 593.4, -Math.PI / 2);
  await until(() => __city.casino.look.fridgeOpen > 0.9, 20000);
  ok(true, 'the staff fridge opens on the ham'); await shot('casino-fridge');
  await place(-960.9, 594.3, -Math.PI / 2);
  await until(() => __city.casino.look.cageDoorAjar > 1.2, 20000);
  ok(true, 'the cage door gives way');
  await p.evaluate(() => __city.casino.life.hitJackpot());
  await until(() => __city.casino.life.jackpot >= 0, 20000);
  ok(true, 'a machine pays the jackpot');
  await p.keyboard.press('ShiftLeft'); await p.waitForTimeout(800);
  ok(await p.evaluate(() => __city.casino.life.sound.playing), 'the chimes and murmur play inside');
  await place(-972, 566.5, 0); await p.waitForTimeout(1000);
  await p.evaluate(() => __city.casino.setAlarm(true));
  await until(() => __city.casino.look.shutter > 0.9 && __city.casino.life.people.some((f) => f.gone), 40000);
  ok(true, `the alarm: the shutter drops and people run out (${await p.evaluate(() => __city.casino.life.people.filter((f) => f.gone).length)} gone)`);
  await shot('casino-alarm');
  await p.evaluate(() => __city.casino.setAlarm(false));
  await until(() => __city.casino.look.shutter < 0.2, 20000);
  ok(await p.evaluate(() => __city.casino.life.people.every((f) => !f.gone) && __city.casino.look.shutter < 0.2), 'alarm off: everyone back');

  // --- saved inside, then out -------------------------------------------------------------------------------------------
  await place(-971.2, 563.2, Math.PI); await p.waitForTimeout(1500);
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const sv = await p.evaluate(() => JSON.parse(localStorage.getItem('melbourne-player-state')).entities.person);
  ok(sv.y < 100 && Math.hypot(sv.x - door.x, sv.z - door.z) < 0.3, `a save made inside puts you at the street door`);
  await p.keyboard.down('KeyW');
  await until(() => __city.doorScene.active, 60000);
  await p.keyboard.up('KeyW');
  await until(() => !__city.casino.inside && !__city.casino.fading, 60000);
  await p.waitForTimeout(1500);
  q = await pos();
  ok(q.y < 100 && Math.hypot(q.x - door.x, q.z - door.z) < 1.5, `out on the promenade ${JSON.stringify(q)}`);
  ok(!(await cz()).lit && await p.evaluate(() => !document.body.classList.contains('in-room')), 'indoor state cleared');
  if (SHOTS) { await p.waitForTimeout(3000); await shot('9-out'); }
  ok(await p.evaluate(() => !__city.casino.life?.sound.playing), 'quiet outside');
  await p.evaluate(() => { const cm = __city.controllerManager; cm.placePerson(-500, cm.getGroundHeight(-500, 700, 'person'), 700, 0); __city.cameraSystem.resetForTeleport(); });
  await until(() => !__city.casino.built, 60000);
  ok(await p.evaluate(() => !__city.scene.getObjectByName('CasinoLook') && !__city.scene.getObjectByName('CasinoPeople')), 'far away: the room is freed');
  await p.evaluate(() => __city.casino.enter()); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => __city.casino.built && __city.casino.inside), 'and built again on the way back in');
  ok(!errs.length, `no page errors ${errs.slice(0, 3).join(' | ')}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

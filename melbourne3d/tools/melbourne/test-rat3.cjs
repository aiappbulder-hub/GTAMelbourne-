// tools/melbourne/test-rat3.cjs: parts 3 (The Tip), 4 (The Casino) and 5 (The Yacht) of the new story (?rat), each from start to
// passed by teleporting: no page errors, people on clear ground, everyone in a filmed shot seen in the picture, two or three
// pictures a shot. Part 3's scene is indoors (Brayden's lounge, hung high up): no couch in the street, the player back on the
// ground afterwards, and the room gone, whether the scene played out or was skipped. Serve the repo root: python3 -m http.server 8765. PORT=, OUT=/dir, PART=3|4|5 (one part).
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp', PART = +process.env.PART || 0;
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?rat&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  const p = await ctx.newPage();
  const errs = [], warn = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  p.on('console', (m) => { if (/no such place|could not load|\[stage\]/.test(m.text())) warn.push(m.text().slice(0, 160)); });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(URL_, { timeout: 200000 });
  await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
  log('loaded');
  const dark = []; // filmed shots that came out all but black
  const snap = async (dir, n, filmed = false) => {
    const buf = await p.screenshot({ path: `${OUT}/part${dir}/${n}.jpg`, type: 'jpeg', quality: 70, timeout: 90000 }).catch((e) => { log('no shot', n, e.message.slice(0, 80)); return null; });
    if (!buf || !filmed || await p.evaluate(() => !!document.querySelector('.gm-black.on'))) return; // (a black card came up as it was taken)
    // the middle of the picture (inside the bars, above the line's box): the share of it that is as good as black
    const black = await p.evaluate(async (b64) => {
      const im = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(160, 90), g = c.getContext('2d');
      g.drawImage(im, 0, 0, 160, 90);
      const d = g.getImageData(0, 14, 160, 46).data;
      let k = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 75) k++;
      return k / (d.length / 4);
    }, buf.toString('base64'));
    if (black > 0.85) dark.push(`${n} (${Math.round(black * 100)}%)`);
  };
  const state = () => p.evaluate(() => {
    const m = __city.missions, S = __city.shots, s = m.step, d = m.debug();
    return { name: d.mission, step: d.step, blackout: d.blackout, inCut: m.inCut, shots: S?.active ? { k: S.shot, at: S.at, sec: S.seconds, n: S.count } : null,
      s: s && { text: s.text, car: !!s.car, foot: !!s.foot, at: !!s.at, r: s.r, wait: s.wait, enter: !!s.enter, leave: !!s.leave, inside: !!s.inside, evade: !!s.evade, shots: !!s.shots }, goal: d.goal };
  });
  // everyone drawn outdoors near the camera stands clear of walls and cars; who of the shot's people is in the picture
  const look = () => p.evaluate(() => {
    const S = __city.missions.staging, cam = __city.cameraSystem.camera, bad = [], seen = [], V = cam.position.constructor;
    for (const n of __city.shots.people) {
      const a = __city.cast.actor(n === 'You' ? 'player' : `cut_${n}`);
      if (!a?.group.visible) continue;
      const q = a.group.position, h = new V(q.x, q.y + 1.3, q.z).project(cam);
      if (h.z < 1 && Math.abs(h.x) < 1 && Math.abs(h.y) < 1) seen.push(n);
      if (q.y < 1000 && n !== 'man' && !S.around(q.x, q.z, 3).clear(q.x, q.z, 0.1)) bad.push(`${n} at ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
    }
    __city.scene.traverse((o) => { if (o.name === 'Prop:couch' && o.getWorldPosition(new V()).y < 1000) bad.push('a couch outdoors'); });
    const c = cam.position;
    if (c.y < 1000 && !S.around(c.x, c.z, 3).clear(c.x, c.z, 0)) bad.push(`camera in a wall or car at ${c.x.toFixed(1)},${c.z.toFixed(1)}`);
    return { bad, seen, people: __city.shots.people, card: !!document.querySelector('.gm-black.on') };
  });
  const go = (x, z, mode) => p.evaluate(([x, z, mode]) => {
    const c = __city.controllerManager;
    if (mode === 'person') { if (c.activeMode !== 'person') { __city.gameplay.leaveCarNow(); __city.selectMode('person'); } __city.teleportTo(x, z, 0); }
    else if (mode === 'car') { if (c.activeMode !== 'car') return __city.gameplay.boardCar('territorial', x, z, 0); __city.teleportTo(x, z, 0); }
  }, [x, z, mode]);

  // can the player walk it? a flood over the casino's floor, round its own walls and tables, through each place in turn
  const walk = (ids) => p.evaluate(async (ids) => {
    const { CASINO_PLACES: P, CASINO: R } = await import('./js/casino.js');
    __city.casino.enter();
    const boxes = __city.controllerManager.colliders.filter((c) => c.minX > R.x0 - 3 && c.maxX < R.x1 + 3 && c.minZ > R.z0 - 3 && c.maxZ < R.z1 + 3 && c.maxY > R.y + 0.4 && c.minY < R.y + 1.5);
    const S = 0.2, M = 0.25, free = (x, z) => x > R.x0 + M && x < R.x1 - M && z > R.z0 + M && z < R.z1 - M && !boxes.some((c) => x > c.minX - M && x < c.maxX + M && z > c.minZ - M && z < c.maxZ + M);
    const bad = [];
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = P[ids[i]], b = P[ids[i + 1]], seen = new Set(), todo = [[a.x, a.z]];
      let got = false;
      while (todo.length && !got) {
        const [x, z] = todo.shift();
        if (Math.hypot(x - b.x, z - b.z) < 1) got = true;
        for (const [dx, dz] of [[S, 0], [-S, 0], [0, S], [0, -S]]) { const nx = x + dx, nz = z + dz, k = `${Math.round(nx / S)},${Math.round(nz / S)}`; if (!seen.has(k) && free(nx, nz)) { seen.add(k); todo.push([nx, nz]); } }
      }
      if (!got) bad.push(`${ids[i]} to ${ids[i + 1]}`);
    }
    __city.casino.leave();
    return { bad, boxes: boxes.length };
  }, ids);
  async function play(part) {
    const id = `R${part}`;
    fs.mkdirSync(`${OUT}/part${part}`, { recursive: true });
    const i = await p.evaluate((id) => __city.missions.missions.findIndex((m) => m.id === id), id);
    ok(i >= 0, `${id} is in the list`);
    if (part === 4) {
      const w = await walk(['CZ_EXIT', 'CZ_BAR', 'CZ_CAGEDOOR', 'CZ_CAGE', 'CZ_CORRIDOR', 'CZ_FRIDGE', 'CZ_EXIT']);
      ok(!w.bad.length && w.boxes > 20, `the casino can be walked (${w.boxes} boxes) ${w.bad.join(', ')}`);
    }
    const money = await p.evaluate(() => __city.missions.money);
    const own = await p.evaluate((i) => __city.missions.missions[i].name, i);
    await p.evaluate((i) => __city.missions.startNow(i), i);
    if (await p.waitForFunction(() => document.body.classList.contains('gm-titling'), null, { timeout: 120000, polling: 100 }).then(() => true, () => false)) {
      await snap(part, `${id}-title`);
      const piled = await p.evaluate(() => [...document.querySelectorAll('#potato-hint, .gp-name, .gm-objective, .gm-sub, .gm-skipjob, .gm-pointer')].filter((e) => document.body.classList.contains('gm-titling') && e.textContent && getComputedStyle(e).display !== 'none').map((e) => e.className || e.id));
      ok(!piled.length, `${id} the title has the screen to itself ${piled}`);
    }
    const t0 = Date.now(), bad = new Set(), inShot = {}, listed = {}, done = new Set(), failed = [];
    let last = -2, n = 0;
    while (Date.now() - t0 < 900000) {
      const d = await state();
      if (d.name === null || (d.name !== own && done.size)) break; // (part 5 goes straight on into the breakout)
      if (d.blackout) { await p.waitForTimeout(700); continue; }
      if (d.inCut) { // Little G's drive on the West Gate
        await p.waitForTimeout(3000);
        if (!done.has('cut')) { done.add('cut'); await snap(part, `${id}-s${d.step}-film`); }
        await p.evaluate(() => __city.missions.skipCut());
        await p.waitForTimeout(500);
        continue;
      }
      if (d.step < 0 || !d.s) { await p.waitForTimeout(500); continue; }
      if (d.step !== last) { last = d.step; n = 0; log(`  ${id} step ${d.step}: ${d.s.text}`); }
      if (d.shots) {
        if (d.shots.k >= 0) {
          const marks = [0.8, d.shots.sec * 0.55, d.shots.sec - 0.4];
          for (let j = 0; j < 3; j++) {
            const key = `${d.step}-${d.shots.k}-${j}`;
            if (done.has(key) || d.shots.at < marks[j] || (j < 2 && d.shots.at >= marks[j + 1])) continue;
            done.add(key);
            const l = await look();
            for (const x of l.bad) bad.add(`step ${d.step} shot ${d.shots.k}: ${x}`);
            const sk = `${d.step}-${d.shots.k}`;
            listed[sk] = l.people; (inShot[sk] ||= new Set()); l.seen.forEach((q) => inShot[sk].add(q));
            await snap(part, `${id}-s${d.step}-${d.shots.k}${'abc'[j]}`, !l.card);
          }
        }
        await p.waitForTimeout(250);
        continue;
      }
      if (d.s.enter) { await p.evaluate(() => __city.casino.enter()); await p.waitForTimeout(1500); continue; }
      if (d.s.leave) { await snap(part, `${id}-s${d.step}`); await p.evaluate(() => __city.casino.leave()); await p.waitForTimeout(1500); continue; }
      if (d.s.evade) {
        await p.waitForTimeout(2500);
        if (!done.has('chase')) { done.add('chase'); await snap(part, `${id}-s${d.step}-chase`); }
        if (/police are on you/.test(d.s.text)) { // (js/story/heat.js: three cruisers that start once the car is rolling. The car is put well ahead of them once, and they have to get there themselves)
          if (!done.has('ahead')) { done.add('ahead'); await p.waitForTimeout(6000); await p.evaluate(() => { const c = __city.controllerManager.entities.car; c.position.x = -1150; c.position.z = 230; c.speed = 0; }); }
          continue;
        }
        const q = await p.evaluate(() => __city.missions.debug().tail);
        if (q && q.dist < 300) { const me = await p.evaluate(() => ({ ...__city.controllerManager.getActiveEntity().position })); await go(me.x + (me.x < -1800 ? 450 : -450), me.z, 'car'); }
        continue;
      }
      if (d.s.at && d.goal) {
        const g = d.goal, me = await p.evaluate(() => ({ ...__city.controllerManager.getActiveEntity().position, mode: __city.controllerManager.activeMode }));
        const mode = d.s.car ? 'car' : d.s.foot ? 'person' : me.mode;
        if (d.s.inside) { await p.evaluate(([x, y, z]) => __city.controllerManager.placePerson(x, y, z, 0), [g.x, g.y - 0.2, g.z]); await p.waitForTimeout(1500); }
        else {
          if (Math.hypot(me.x - g.x, me.z - g.z) > 2 || me.mode !== mode) await go(g.x, g.z, mode);
          await p.waitForTimeout(1500);
        }
        if (n++ === 1) await snap(part, `${id}-s${d.step}`);
        if (n > 40) { failed.push(`step ${d.step} stuck at ${JSON.stringify([g, me])}`); break; }
        continue;
      }
      if (d.s.car) { await p.evaluate(() => __city.selectMode('car')); await p.waitForTimeout(800); continue; }
      await p.waitForTimeout(500);
    }
    const end = await state();
    ok(end.name !== own && !failed.length, `${id} played to the end ${failed} ${end.name ? JSON.stringify(end) : ''}`);
    const paid = await p.evaluate(() => __city.missions.money) - money;
    ok(paid > 0, `${id} passed and paid $${paid}`);
    ok(!bad.size, `${id} everyone on clear ground ${[...bad].slice(0, 12).join('; ')}`);
    const unseen = Object.entries(listed).flatMap(([k, who]) => who.filter((w) => !inShot[k].has(w)).map((w) => `${k}:${w}`));
    ok(!unseen.length, `${id} everyone in a shot is in its picture ${unseen.join(' ')}`);
    ok(!dark.length, `${id} no shot is all but black ${dark.splice(0).join(', ')}`);
    if (part === 3) {
      await p.waitForFunction(() => !__city.shots.active, null, { timeout: 120000, polling: 200 });
      await back('after the scene');
    }
  }
  // part 4's two films, each played out and skipped: the player is left inside, where and at the step they should be, and the
  // money is really taken (box forty-one empties, the bags are full)
  async function casinoFilms() {
    await p.reload({ timeout: 200000 });
    await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
    await p.evaluate(() => __city.missions.startNow(__city.missions.missions.findIndex((m) => m.id === 'R4')));
    await p.waitForFunction(() => __city.missions.step && !__city.missions.debug().blackout, null, { timeout: 120000, polling: 500 });
    const at = (text) => p.evaluate((text) => __city.missions.missions.find((m) => m.id === 'R4').steps.findIndex((s) => s.text === text), text);
    const film = async (text) => {
      const i = await at(text);
      await p.evaluate(() => { __city.casino.enter(); __city.controllerManager.placePerson(-952.5, 1600, 564.8, 1.2); });
      await p.evaluate((i) => __city.missions.debugGotoStep(i), i);
      await p.waitForFunction(() => __city.shots.active && __city.shots.shot >= 0, null, { timeout: 120000, polling: 100 });
    };
    const after = async (when, x, z, next) => {
      await p.waitForFunction(() => !__city.shots.active, null, { timeout: 240000, polling: 100 });
      await p.waitForTimeout(1500);
      const r = await p.evaluate(() => { const q = __city.controllerManager.entities.person.position; return { x: +q.x.toFixed(1), y: +q.y.toFixed(1), z: +q.z.toFixed(1), inside: __city.casino.inside, shown: !!__city.scene.getObjectByName('CasinoLook')?.parent.visible, film: document.body.classList.contains('film-free'), away: __city.casino.life.people.filter((f) => f.gone).length, step: __city.missions.step?.text }; });
      ok(r.inside && r.shown && !r.film && !r.away && Math.hypot(r.x - x, r.z - z) < 0.6 && r.y > 1550 && r.step === next, `${when}: inside at the right spot and step ${JSON.stringify(r)}`);
    };
    const DOOR = 'The others are in. Through the door at the east end of the cage.', FRIDGE = 'Little G has wandered off: through to the staff fridge.';
    const outside = () => p.evaluate(() => !__city.casino.inside && __city.cameraSystem.camera.position.y < 1000 && __city.shots.people.includes('Brayden'));
    // played out, then skipped in each of its shots: ordering at the bar, the walk-in, the cage door, outside with Brayden
    const parts = ['ordering', 'the walk in', 'the cage door', 'outside'];
    for (const k of [-1, 0, 1, 2, 3]) {
      const how = k < 0 ? 'played out' : `skipped: ${parts[k]}`;
      await film('At the bar.');
      await p.evaluate((k) => __city.shots.jump(k < 0 ? 3 : k, 0), k);
      await p.waitForFunction(() => __city.shots.at > 1, null, { timeout: 60000, polling: 100 });
      if (k < 0 || k === 3) ok(await outside(), `bar film (${how}): the cut to Brayden is out on the promenade`);
      if (k >= 0) await p.keyboard.press('Escape');
      await after(`bar film ${how}`, -952.5, 564.8, DOOR);
      ok(await p.evaluate(() => __city.casino.life.people.every((f) => f.stay === undefined && f.job === undefined)), `bar film ${how}: the barman goes back to his rounds`);
    }
    const money = () => p.evaluate(() => { const o = (k) => __city.shots.api.prop(k); return { box: [...Array(10).keys()].filter((i) => o(`s${i}`)?.visible).length, bag: [...Array(6).keys()].filter((i) => o(`in${i}`)?.visible).length }; });
    await film('Box forty-one.');
    await p.waitForTimeout(500);
    const full = await money();
    await p.evaluate(() => __city.shots.jump(2, 0));
    await p.waitForFunction(() => __city.shots.shot !== 2 || __city.shots.at > 3.9, null, { timeout: 120000, polling: 100 });
    const empty = await money();
    ok(full.box === 10 && full.bag === 0 && empty.box <= 2 && empty.bag === 6, `the money goes from the box into the bag ${JSON.stringify([full, empty])}`);
    await after('vault film played out', -965.5, 594.6, FRIDGE);
    await film('Box forty-one.');
    await p.keyboard.press('Escape');
    await after('vault film skipped', -965.5, 594.6, FRIDGE);
    // failing later, out on the promenade in the gunfight: the checkpoint starts that fight again
    const fight = await at('Get to the car.');
    await p.evaluate(() => __city.casino.leave());
    await p.evaluate((i) => __city.missions.debugGotoStep(i), fight);
    await p.waitForTimeout(3000);
    await p.evaluate(() => __city.missions.failJob('Wasted')); // (?rat: it starts again by itself, from the checkpoint)
    await p.waitForTimeout(4000);
    await p.waitForFunction(() => __city.missions.step?.text === 'Get to the car.' && !__city.missions.debug().blackout, null, { timeout: 180000, polling: 500 });
    await p.waitForTimeout(2000);
    const r = await p.evaluate(() => ({ step: __city.missions.step?.text, inside: __city.casino.inside, y: +__city.controllerManager.getActiveEntity().position.y.toFixed(1), film: document.body.classList.contains('film-free'), shots: __city.shots.active }));
    ok(r.step === 'Get to the car.' && !r.inside && !r.film && r.y < 1000, `failing in the gunfight and trying again starts the gunfight again ${JSON.stringify(r)}`);
  }
  // the room is taken away, no couch is left about and the player stands on the street
  async function back(when) {
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      let room = 0, couch = 0;
      __city.scene.traverse((o) => { if (o.name === 'BraydensLounge') room++; if (o.name === 'Prop:couch') couch++; });
      const q = __city.controllerManager.getActiveEntity().position;
      return { room, couch, up: q.y - __city.controllerManager.getGroundHeight(q.x, q.z, 'person'), y: q.y };
    });
    ok(!r.room && !r.couch && r.y < 1000 && Math.abs(r.up) < 2, `${when}: room gone, no couch, player on the ground ${JSON.stringify(r)}`);
  }
  // the lounge scene skipped half way (Esc), from Brayden's door
  async function skipped() {
    await p.evaluate(async () => {
      const { findDoorstep } = await import('./js/story/stage.js');
      const d = findDoorstep(965, -853), a = d.turn * Math.PI / 180;
      __city.gameplay.leaveCarNow(); __city.selectMode('person');
      __city.teleportTo(d.x + Math.sin(a) * 2.6, d.z + Math.cos(a) * 2.6, 0);
      __city.shots.play(__city.missions.missions.find((m) => m.id === 'R3').steps[3].shots, () => {});
    });
    await p.waitForFunction(() => __city.shots.active && __city.shots.at > 1, null, { timeout: 120000, polling: 100 });
    const inside = await p.evaluate(() => { const o = __city.scene.getObjectByName('BraydensLounge'); return !!o && o.position.y > 1000 && __city.cameraSystem.camera.position.y > 1000; });
    ok(inside, "the scene is indoors: Brayden's lounge is built and the camera is in it");
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !__city.shots.active, null, { timeout: 60000, polling: 100 });
    await back('skipped');
  }
  // the player's car left right where a doorstep scene's camera stands: it is moved off, and the speaker's head is in sight
  async function parked() {
    await p.reload({ timeout: 200000 }); // (a fresh city: after a part has played, the story goes on to the next by itself)
    await p.waitForFunction(() => window.__city && __city.missions && __city.gameplay && __city.cast?.ready && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
    await p.waitForTimeout(3000);
    await p.evaluate(async () => {
      const { findDoorstep } = await import('./js/story/stage.js');
      const d = findDoorstep(965, -853), a = d.turn * Math.PI / 180, x = d.x + 2.2 * Math.cos(a) + 2 * Math.sin(a), z = d.z - 2.2 * Math.sin(a) + 2 * Math.cos(a);
      __city.gameplay.leaveCarNow();
      await __city.gameplay.placeCar('territorial', x, z, a + Math.PI / 2);
      __city.teleportTo(x + 3, z + 3, 0);
      __city.shots.play({ at: { x: d.x, z: d.z }, turn: d.turn, shots: [{ seconds: 20, cam: { from: [2.25, 1.65, 1.95], look: [0, 1.2, 1.5] }, people: [{ who: 'Brayden', at: [0.12, 0.6] }] }] }, () => {});
    });
    await p.waitForFunction(() => __city.shots.active && __city.shots.at > 1 && __city.cast.actor('cut_Brayden')?.group.visible, null, { timeout: 120000, polling: 100 });
    const r = await p.evaluate(async () => {
      const { vehiclesNear, sees } = await import('./js/story/clear-set.js');
      const cam = __city.cameraSystem.camera.position, head = __city.cast.actor('cut_Brayden').group.position.clone();
      head.y += 1.56;
      const inside = vehiclesNear(cam.x, cam.z, 20).filter((b) => { const f = Math.sin(b.yaw), c = Math.cos(b.yaw), dx = cam.x - b.x, dz = cam.z - b.z; return Math.abs(dx * f + dz * c) < b.halfL && Math.abs(dx * c - dz * f) < b.halfW && cam.y < b.y + 2.2; }).length;
      return { inside, sees: sees(cam, head) };
    });
    await p.evaluate(() => __city.shots.stop());
    ok(!r.inside && r.sees, `a car parked on the camera spot: camera outside every car, speaker in sight ${JSON.stringify(r)}`);
  }
  for (const part of PART ? [PART] : [3, 4, 5]) { await play(part); if (part === 3) { await parked(); await skipped(); } if (part === 4) await casinoFilms(); }
  ok(!errs.length, `no page errors ${errs.slice(0, 6).join(' | ')}`);
  if (warn.length) log('warnings', warn.slice(0, 6).join(' | '));
  await b.close();
})();

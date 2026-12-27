// The freeways' light poles and small signs fall when the car hits them at speed (js/knockdown.js, js/freeways.js posts).
// Serve the repo root, then: URL=... node tools/melbourne/test-freeway-poles.cjs   (SHOT=file.png for a picture)
const { chromium } = require('playwright');
const BASE = process.env.URL || `http://localhost:${process.env.PORT || 8790}/melbourne3d/index.html?old`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`${BASE}?webgl&quality=low&nogovern&nointro&nofilm&freeroam`, { timeout: 180000 });
  await p.waitForFunction(() => window.__city?.gameplay && window.__city.knockdown && window.__city.roadLine, null, { timeout: 480000 });
  await p.waitForTimeout(16000); // (Low's geometry freeing has run by now, js/free-geometry.js)
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(() => {
    const C = __city, cm = C.controllerManager;
    C.renderer.setAnimationLoop(null);
    if (cm.activeMode !== 'car') cm.setMode('car');
    // the car thrown at a post from 14 m back along the road, `deg` off straight, at `speed`, on the deck at height dy
    window.__hit = (kind, n, speed, dy = 0) => {
      const posts = [...C.knockdown.high.values()].flat().filter((q) => q.post.kind === kind && !q.gone && (kind !== 'post' || q.post.board));
      const q = posts[n % posts.length], post = q.post, car = cm.entities.car;
      // along the road: a lamp's arm points across it, a sign's post carries the road's heading
      const h = post.turn;
      const go = (hh) => {
        const x = q.x - Math.sin(hh) * 7, z = q.z - Math.cos(hh) * 7;
        C.teleportTo(x, z, hh); car.position.set(x, post.y + dy, z); car.prevX = x; car.prevZ = z;
        C.knockdown.update(0.001);
        car.speed = speed; car.heading = hh; car.vx = car.vz = 0;
        let v = speed, t = 0;
        for (; t < 20 && !q.gone; t++) { // (moved by hand: what is under test is the sweep, not the barrier beside)
          car.position.x += Math.sin(hh) * speed / 30; car.position.z += Math.cos(hh) * speed / 30; v = car.speed; C.knockdown.update(1 / 30);
        }
        return { hit: q.gone === true, keeps: car.speed / speed };
      };
      const r = go(h);
      for (let i = 0; i < 90; i++) C.knockdown.update(1 / 30);
      const d = C.knockdown.down.find((e) => e.prop === q);
      return { ...r, total: posts.length, angle: d?.pole.angle || 0, y: d?.g.position.y, deck: post.y, board: !!d?.board, x: q.x, z: q.z, turn: post.turn };
    };
  });
  for (const [kind, label] of [['lamp', 'light pole'], ['post', 'small sign']]) {
    let hits = 0, keeps = 1, fell = 0;
    for (let n = 0; n < 8; n++) {
      const r = await p.evaluate(([k, n]) => window.__hit(k, n * 3, 30 + n * 3), [kind, n]);
      if (r.hit) { hits++; keeps = Math.min(keeps, r.keeps); if (r.angle > 1.4 && r.y < r.deck + 1.2) fell++; }
      if (n === 0) console.log(kind, JSON.stringify(r));
    }
    ok(hits === 8, `${label}: hit every time at 108-180 km/h (${hits}/8)`);
    ok(fell === 8, `${label}: lies down on its deck (${fell}/8)`);
    ok(keeps > 0.9, `${label}: the car keeps its speed (${(keeps * 100).toFixed(0)}% at worst)`);
  }
  const under = await p.evaluate(() => window.__hit('lamp', 60, 30, -6));
  ok(!under.hit, 'a car on the street under a deck does not hit the pole above');
  // driven for real, on the car's own controls and physics: drifting out to the pole's side of the road, past it
  const driven = await p.evaluate(() => {
    const C = __city, cm = C.controllerManager, car = cm.entities.car;
    const all = [...C.knockdown.high.values()].flat().filter((q) => q.post.kind === 'lamp');
    let hits = 0, tries = 0;
    const log = [];
    for (let n = 5; n < all.length && tries < 6; n += 7) {
      const q = all[n], post = q.post, dx = Math.cos(post.turn), dz = -Math.sin(post.turn); // (from the pole in over the road)
      for (const way of [0, Math.PI]) {
        const h = post.turn + way, x = q.x - Math.sin(h) * 30 + dx * 3, z = q.z - Math.cos(h) * 30 + dz * 3;
        let straight = true, gy = post.y + 0, startY = post.y; // (only a stretch that stays on the road, on the level, all the way)
        for (let s = -30; straight && s <= 25; s += 3) { const sy = C.freeways.surfaceAt(q.x + Math.sin(h) * s + dx * 3, q.z + Math.cos(h) * s + dz * 3, gy); straight = sy !== null && Math.abs(sy - gy) < 2; if (straight) gy = sy; if (s === -30) startY = sy; }
        if (!straight) continue;
        const aim = Math.atan2(q.x + dx * 0.3 - x, q.z + dz * 0.3 - z);
        C.teleportTo(x, z, aim); car.position.set(x, startY + 0.05, z); car.prevX = x; car.prevZ = z; C.knockdown.update(0.001);
        car.heading = aim; car.speed = 33; car.vx = car.vz = 0;
        let near = 99;
        for (let i = 0; i < 45; i++) { cm.keys.forward = true; car.heading = aim; cm.update(1 / 30, 200 + i / 30, C.cameraSystem.currentPos); C.knockdown.update(1 / 30); near = Math.min(near, Math.hypot(car.position.x - q.x, car.position.z - q.z)); }
        log.push([+near.toFixed(2), +(car.position.y - post.y).toFixed(1), Math.round(car.speed), q.gone === true]);
        cm.keys.forward = false;
        if (near > 5) { log.pop(); continue; } // (the run-up went off the road: not a try)
        tries++; if (q.gone) hits++;
        break;
      }
    }
    return { hits, tries, log };
  });
  console.log('driven: [closest m, height, speed, fell]', JSON.stringify(driven.log));
  ok(driven.tries > 2 && driven.hits >= driven.tries - 1, `driven into on the car's own physics (${driven.hits}/${driven.tries})`);
  const restored = await p.evaluate(() => {
    window.__hit('lamp', 30, 30); window.__hit('post', 4, 30);
    const C = __city, car = C.controllerManager.entities.car, n = C.knockdown.down.length;
    C.teleportTo(0, 0, 0);
    for (let i = 0; i < 120; i++) C.knockdown.update(1 / 30);
    return { n, left: C.knockdown.down.length, gone: [...C.knockdown.high.values()].flat().filter((q) => q.gone).length };
  });
  ok(restored.n > 0 && restored.left === 0 && restored.gone === 0, `all stand again once the player is far off (${restored.n} -> ${restored.left})`);
  if (process.env.SHOT) {
    await p.evaluate(() => {
      const C = __city, r = window.__hit('lamp', 12, 30), cam = C.cameraSystem.camera, h = r.turn;
      const d = C.knockdown.down[C.knockdown.down.length - 1];
      d.pole.angle = 0.7; d.g.quaternion.setFromAxisAngle(d.pole.axis, 0.7);
      C.teleportTo(r.x - Math.sin(h) * 6, r.z - Math.cos(h) * 6, h);
      const car = C.controllerManager.entities.car; car.position.y = r.deck; car.mesh.position.copy(car.position);
      cam.position.set(r.x - Math.sin(h) * 22 + Math.sin(r.turn) * 7, r.deck + 7, r.z - Math.cos(h) * 22 + Math.cos(r.turn) * 7); cam.lookAt(r.x, r.deck + 3, r.z); cam.updateMatrixWorld();
      C.freeways?.update?.(cam.position, 1);
      C.lightingSystem?.update?.(0.016);
      return C.renderer.renderAsync(C.scene, cam);
    });
    await p.screenshot({ path: process.env.SHOT });
  }
  ok(!errs.length, `no page errors ${errs.slice(0, 3)}`);
  await b.close();
})();

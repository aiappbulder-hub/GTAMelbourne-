// Pentridge Prison and Vince's yacht (js/pentridge.js, js/yacht.js). PASS/FAIL lines, exit 1 on a failure.
//   node melbourne3d/tools/melbourne/test-pentridge-yacht.cjs http://localhost:8798   (needs playwright; SHOTS=dir for pictures, Q=&quality=potato)
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8798', shots = process.env.SHOTS, quality = process.env.QUALITY || 'low';
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? '  (' + JSON.stringify(extra) + ')' : ''}`); };
(async () => {
  const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await br.newPage({ viewport: shots ? { width: 640, height: 360 } : { width: 320, height: 180 } });
  page.setDefaultTimeout(180000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.addInitScript(() => { window.__fixedDt = 0.04; });
  await page.goto(`${base}/melbourne3d/index.html?old&webgl&quality=${quality}&nogovern&nointro`);
  await page.waitForFunction(() => window.__city?.yacht && window.__city.jetskis && window.__city.cameraSystem.initialized && document.getElementById('loading-overlay')?.classList.contains('hidden'), null, { timeout: 300000 });
  check(!(await page.evaluate(() => window.__city.pentridge.built || window.__city.yacht.built)), 'nothing is built while the player is far away');
  await page.evaluate(() => {
    const c = window.__city, cm = c.controllerManager;
    if (c.missionSystem) c.missionSystem.storyMode = false;
    const p = cm.entities.person;
    window.W = {
      c, cm, p, pos: () => [p.position.x, p.position.y, p.position.z].map((v) => +v.toFixed(2)),
      foot(x, z) { c.selectMode?.('person'); cm.setMode('person'); cm.placePerson(x, cm.getGroundHeight(x, z, 'person'), z, 0); p.airborne = false; },
      // walk at (x, z) with the real collisions; true if it got there
      walk(x, z, n = 500) {
        for (let i = 0; i < n; i++) {
          const dx = x - p.position.x, dz = z - p.position.z;
          if (Math.hypot(dx, dz) < 0.5) return true;
          Object.assign(cm.keys, { forward: 1, backward: 0, left: 0, right: 0, jump: false, sprint: false }); cm.cameraYaw = Math.atan2(dx, dz);
          cm.update(0.04, i * 0.04, null); c.swim.update(0.04);
          if (c.swim.active) return false;
        }
        return false;
      }
    };
    c.pentridge.ensure(); c.yacht.ensure();
  });
  const run = (f, a) => page.evaluate(f, a);

  // 1. the breakout
  const PATH = [[-15, -20], [-12, -17], [-7, -12.5], [-7, -7], [0, -7], [4, -3], [5, 6], [10.6, 10], [16, 10], [24, 12], [26.6, 13.1], [30, 13.1], [34, 10], [41, 10], [44.5, 10]].map(([x, z]) => [x - 70, z - 4306]);
  let r = await run((path) => {
    W.foot(...path[0]);
    let len = 0, i = 1;
    for (; i < path.length; i++) { if (!W.walk(...path[i])) break; len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); }
    return { i, len: Math.round(len), at: W.pos() };
  }, PATH);
  check(r.i === 13 && r.at[0] < -32, 'the shut east gate stops you', r);
  r = await run((path) => { W.c.pentridge.setGate('east', true); let i = 13; for (; i < path.length; i++) if (!W.walk(...path[i])) break; let len = 0; for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); return { i, len: Math.round(len), at: W.pos() }; }, PATH);
  check(r.i === PATH.length && r.len >= 60 && r.len <= 95, 'open, the path runs from D Division to the getaway car', r);
  r = await run(() => [[0, -20, 0, -45], [-25, 0, -50, 0], [30, -15, 50, -15], [20, 25, 45, 25], [-15, -18, -28, -18], [20, 24, 20, 16], [-8, 40, -8, 20]].map(([a, b, c, d]) => [a - 70, b - 4306, c - 70, d - 4306]).map(([ax, az, bx, bz]) => { W.foot(ax, az); return W.walk(bx, bz, 250); }));
  check(r.every((v) => !v), 'walls, D Division, the laundry and the shut main gate are solid', r);
  r = await run(() => { W.c.pentridge.setGate('main', true); W.foot(-78, -4266); return W.walk(-78, -4286, 300); });
  check(r, 'the gatehouse arch is a way through when open', r);
  r = await run(() => {
    const P = W.c.pentridge, bad = [];
    for (const k of ['start', 'laundryDoor', 'laundryBack', 'getawayCar', 'gatehouse']) { const s = P.spots[k]; W.foot(s.x, s.z); const v = { x: s.x, y: W.p.position.y, z: s.z }; W.cm.resolveHorizontalCollision(v, 0.42); if (Math.hypot(v.x - s.x, v.z - s.z) > 0.01) bad.push(k); }
    P.spots.cover.forEach((s, i) => { const v = { x: s.x, y: W.p.position.y, z: s.z }; W.cm.resolveHorizontalCollision(v, 0.42); if (Math.hypot(v.x - s.x, v.z - s.z) > 0.01) bad.push('cover' + (i + 1)); });
    P.patrols.forEach((route, j) => { W.foot(route[0].x, route[0].z); for (let i = 1; i <= route.length; i++) { const q = route[i % route.length]; if (!W.walk(q.x, q.z, 700)) bad.push(['patrol', j, i, W.pos()]); } });
    return bad;
  });
  check(!r.length, 'named spots are clear and both guard rounds can be walked', r);
  r = await run(() => { const P = W.c.pentridge, a = P.spotlights().map((c) => ({ ...c })); for (let i = 0; i < 75; i++) P.update(0.04, { pos: { x: -70, z: -4306 } }); return { a, b: P.spotlights().map((c) => ({ ...c })) }; });
  check(r.a.length === 2 && r.b.every((c, i) => Math.hypot(c.x - r.a[i].x, c.z - r.a[i].z) > 0.5 && c.r > 2), 'the spotlight pools move', r.b.map((c) => [c.x | 0, c.z | 0, c.r]));

  r = await run(() => {
    const found = {}, m = new (W.c.scene.matrixWorld.constructor)();
    W.c.scene.updateMatrixWorld();
    W.c.scene.traverse((o) => {
      if (!o.isInstancedMesh || o.name.startsWith('Pentridge') || o.name === 'LowShadows') return; // (the player's and passers-by's blob shadows)
      for (let p = o; p; p = p.parent) if (!p.visible) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m); m.premultiply(o.matrixWorld);
        const x = m.elements[12], z = m.elements[14], sc = Math.hypot(m.elements[0], m.elements[1], m.elements[2]);
        if (sc > 0.01 && Math.abs(x + 70) < 37 && Math.abs(z + 4306) < 31) { const k = o.name || o.parent?.name || o.geometry.type; found[k] = (found[k] || 0) + 1; }
      }
    });
    return found;
  });
  check(!Object.keys(r).length, 'nothing is planted inside the walls', r);

  // 2. the yacht
  r = await run(() => {
    const s = W.c.yacht.spots; W.foot(s.dockStart.x, s.dockStart.z);
    const a = W.walk(s.gangwayFoot.x, s.gangwayFoot.z), y0 = W.pos();
    const b = W.walk(s.gangwayTop.x, s.gangwayTop.z), c = W.walk(s.deck.x, s.deck.z), y1 = W.pos();
    return { a, b, c, y0, y1, swim: W.c.swim.active };
  });
  check(r.a && r.b && r.c && !r.swim && Math.abs(r.y1[1] - 0.8) < 0.1, 'walks from the street up the gangway onto the deck', r);
  r = await run(() => [[-1821, -549, -1826, -549], [-1819, -548, -1819, -540], [-1817, -549, -1817, -563]].map(([ax, az, bx, bz]) => { W.foot(ax, az); const got = W.walk(bx, bz, 200); return { got, y: W.pos()[1], swim: W.c.swim.active }; }));
  check(r.every((v) => !v.got && !v.swim && v.y > 0.5), 'the rails and the saloon hold you on the deck', r);
  r = await run(async () => { const { waterAt } = await import('./js/waterways.js'); return [[-1821, -575], [-1821, -560], [-1821, -546], [-1814.3, -560]].map(([x, z]) => waterAt(x, z)); });
  check(r.every((v) => v === -4.6), 'she floats: water under the whole hull, at sea level', r);

  // 3. budgets
  r = await run(() => Object.fromEntries(['pentridge', 'yacht'].map((k) => { let tris = 0, draws = 0; W.c[k].group.traverse((o) => { if (!o.geometry) return; draws++; if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); }); return [k, { tris, draws }]; })));
  check(r.pentridge.draws <= 8 && r.yacht.draws <= 4 && r.pentridge.tris + r.yacht.tris < 25000, 'draw calls and triangles within budget', r);

  if (shots) {
    require('fs').mkdirSync(shots, { recursive: true });
    await run(() => {
      const cam = W.c.cameraSystem; W.view = null;
      const orig = cam.update.bind(cam);
      cam.update = (...a) => { orig(...a); if (W.view) { cam.camera.position.set(...W.view.slice(0, 3)); cam.camera.lookAt(...W.view.slice(3)); cam.camera.updateMatrixWorld(); } };
    });
    const shot = async (name, view, stand) => {
      await run(([view, stand]) => { if (stand) W.foot(...stand); W.view = view; }, [view, stand]);
      await page.waitForTimeout(6000);
      await page.screenshot({ path: `${shots}/${name}.png`, timeout: 180000 });
    };
    await run(() => { document.getElementById('btn-toggle-hud').click(); W.c.pentridge.setGate('main', false, true); W.c.pentridge.setGate('east', true, true); });
    await run(() => { document.querySelector('[data-time="midday"]').click(); });
    await shot('gatehouse', [-78, 3.2, -4247, -78, 5, -4274], [-90, -4262]);
    await run(() => { document.querySelector('[data-time="golden"]').click(); });
    await shot('yard', [-84, 1.8, -4327, -65, 1.5, -4305], [-85, -4329]);
    await shot('aerial', [-20, 55, -4236, -70, 0, -4308], [-78, -4261]);
    await shot('laundry', [-66, 2.6, -4301, -54, 1.5, -4295], [-66, -4300]);
    await shot('eastgate', [-16, 2.5, -4285, -34, 2, -4297], [-23, -4290]);
    await shot('yacht-dock-day', [-1798, 4, -540, -1817, 0.5, -558], [-1800, -535]);
    await shot('yacht-stern', [-1809, 2.2, -536, -1818, 0.2, -548], [-1800, -535]);
    await shot('yacht-deck', [-1815.2, 2.6, -546.5, -1819, 1.2, -556], [-1817, -548]);
    await run(() => { document.querySelector('[data-time="midnight"]').click(); });
    await page.waitForTimeout(5000);
    console.log('NIGHT factor', await run(() => W.c.lightingSystem.uNightFactor.value));
    await shot('yacht-dock-night', [-1798, 4, -540, -1817, 0.5, -558], [-1800, -535]);
    await shot('yard-night', [-35, 16, -4284, -72, 0, -4307], [-85, -4329]);
  }
  check(!errs.length, 'no page errors', errs.slice(0, 5));
  await br.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e.message); process.exit(1); });

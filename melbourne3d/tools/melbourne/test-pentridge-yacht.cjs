// Pentridge Prison and Vince's yacht (js/pentridge.js, js/yacht.js). PASS/FAIL lines, exit 1 on a failure.
//   node melbourne3d/tools/melbourne/test-pentridge-yacht.cjs http://localhost:8798   (needs playwright; SHOTS=dir for pictures, Q=&quality=potato)
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8798', shots = process.env.SHOTS, quality = process.env.QUALITY || 'low';
let failed = 0;
const check = (ok, name, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== '' ? '  (' + JSON.stringify(extra) + ')' : ''}`); };
(async () => {
  const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await br.newPage({ viewport: shots ? { width: 800, height: 450 } : { width: 320, height: 180 } });
  page.setDefaultTimeout(180000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.addInitScript(() => { window.__fixedDt = 0.04; });
  await page.goto(`${base}/melbourne3d/index.html?webgl&quality=${quality}&nogovern&nointro`);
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
  const PATH = [[-15, -20], [-12, -17], [-7, -12.5], [-7, -7], [0, -7], [4, -3], [5, 6], [10.6, 10], [16, 10], [24, 12], [26.6, 13.1], [30, 13.1], [34, 10], [41, 10], [44.5, 10]].map(([x, z]) => [x - 390, z - 4500]);
  let r = await run((path) => {
    W.foot(...path[0]);
    let len = 0, i = 1;
    for (; i < path.length; i++) { if (!W.walk(...path[i])) break; len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); }
    return { i, len: Math.round(len), at: W.pos() };
  }, PATH);
  check(r.i === 13 && r.at[0] < -352, 'the shut east gate stops you', r);
  r = await run((path) => { W.c.pentridge.setGate('east', true); let i = 13; for (; i < path.length; i++) if (!W.walk(...path[i])) break; let len = 0; for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); return { i, len: Math.round(len), at: W.pos() }; }, PATH);
  check(r.i === PATH.length && r.len >= 60 && r.len <= 95, 'open, the path runs from D Division to the getaway car', r);
  r = await run(() => [[-390, -4520, -390, -4545], [-415, -4500, -440, -4500], [-360, -4515, -340, -4515], [-370, -4480, -370, -4455], [-405, -4518, -418, -4518], [-372, -4482, -372, -4496], [-398, -4460, -398, -4480]].map(([ax, az, bx, bz]) => { W.foot(ax, az); return W.walk(bx, bz, 250); }));
  check(r.every((v) => !v), 'walls, D Division, the laundry and the shut main gate are solid', r);
  r = await run(() => { W.c.pentridge.setGate('main', true); W.foot(-398, -4460); return W.walk(-398, -4480, 300); });
  check(r, 'the gatehouse arch is a way through when open', r);
  r = await run(() => {
    const P = W.c.pentridge, bad = [];
    for (const k of ['start', 'laundryDoor', 'laundryBack', 'getawayCar', 'gatehouse']) { const s = P.spots[k]; W.foot(s.x, s.z); const v = { x: s.x, y: W.p.position.y, z: s.z }; W.cm.resolveHorizontalCollision(v, 0.42); if (Math.hypot(v.x - s.x, v.z - s.z) > 0.01) bad.push(k); }
    P.spots.cover.forEach((s, i) => { const v = { x: s.x, y: W.p.position.y, z: s.z }; W.cm.resolveHorizontalCollision(v, 0.42); if (Math.hypot(v.x - s.x, v.z - s.z) > 0.01) bad.push('cover' + (i + 1)); });
    P.patrols.forEach((route, j) => { W.foot(route[0].x, route[0].z); for (let i = 1; i <= route.length; i++) { const q = route[i % route.length]; if (!W.walk(q.x, q.z, 700)) bad.push(['patrol', j, i, W.pos()]); } });
    return bad;
  });
  check(!r.length, 'named spots are clear and both guard rounds can be walked', r);
  r = await run(() => { const P = W.c.pentridge, a = P.spotlights().map((c) => ({ ...c })); for (let i = 0; i < 75; i++) P.update(0.04, { pos: { x: -390, z: -4500 } }); return { a, b: P.spotlights().map((c) => ({ ...c })) }; });
  check(r.a.length === 2 && r.b.every((c, i) => Math.hypot(c.x - r.a[i].x, c.z - r.a[i].z) > 0.5 && c.r > 2), 'the spotlight pools move', r.b.map((c) => [c.x | 0, c.z | 0, c.r]));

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
  r = await run(async () => { const { waterAt } = await import('./js/waterways.js'); return [[-1821, -575], [-1821, -560], [-1821, -546], [-1813, -560]].map(([x, z]) => waterAt(x, z)); });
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
    await shot('gatehouse', [-388, 3, -4438, -398, 5, -4468], [-380, -4450]);
    await shot('yard', [-404, 1.8, -4521, -385, 1.5, -4499], [-405, -4523]);
    await shot('aerial', [-340, 55, -4430, -390, 0, -4502], [-398, -4455]);
    await shot('laundry', [-384, 2.6, -4494, -374, 1.5, -4489], [-386, -4494]);
    await shot('eastgate', [-336, 2.5, -4479, -354, 2, -4491], [-343, -4484]);
    await shot('yacht-dock-day', [-1798, 4, -540, -1817, 0.5, -558], [-1800, -535]);
    await shot('yacht-deck', [-1815.2, 2.6, -546.5, -1819, 1.2, -556], [-1817, -548]);
    await run(() => document.querySelector('[data-time="night"]')?.click());
    await shot('yacht-dock-night', [-1798, 4, -540, -1817, 0.5, -558], [-1800, -535]);
    await shot('yard-night', [-355, 16, -4478, -392, 0, -4501], [-405, -4523]);
  }
  check(!errs.length, 'no page errors', errs.slice(0, 5));
  await br.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e.message); process.exit(1); });

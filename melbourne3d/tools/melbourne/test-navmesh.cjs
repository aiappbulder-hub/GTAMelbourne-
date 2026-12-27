// tools/melbourne/test-navmesh.cjs: the Recast navmesh (js/navmesh.js) loads its WASM, builds tiles round a fight, finds a
// path round a real building, and a gunman behind that building reaches the player along it without scraping the walls.
// Measures the tile build time, the path query time and the WASM heap. No page errors.
// Run from melbourne3d/: PORT=8765 NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/test-navmesh.cjs
// SHOTS=<dir> also takes screenshots (?navmesh debug view: the tiles in green, the gunman's path in yellow).
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const shots = process.env.SHOTS;
  const p = await (await b.newContext({ viewport: shots ? { width: 900, height: 560 } : { width: 360, height: 230 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm&story&navmesh', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 }); await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  const sim = (secs) => p.evaluate((secs) => { for (let t = 0; t < secs; t += 0.05) { __city.gameplay.update(0.05); __city.cast.posePlayer(0.05); } }, secs);
  const SPOT = { x: -240.68, z: -221 }; // (test-combat's corner of the CBD)
  await p.evaluate((S) => { __city.gameplay.leaveCarNow(); __city.teleportTo(S.x, S.z, 0); }, SPOT);
  await p.waitForTimeout(2000);

  // ---- the WASM loads and the tiles round the spot build -----------------------------------------------------------
  const built = await p.evaluate(async (S) => {
    const nav = __city.gameplay.combat.nav;
    nav.want(S.x, S.z, 90);
    for (let i = 0; i < 200 && nav.state !== 'ready' && nav.state !== 'failed'; i++) await new Promise((r) => setTimeout(r, 100));
    if (!nav.ready) return { state: nav.state, error: nav.error };
    nav.budget = 1e9;
    const t0 = performance.now();
    nav.want(S.x, S.z, 90); nav.update(0.016);
    const ms = performance.now() - t0;
    nav.budget = 3;
    return { ...nav.stats(), wallMs: ms };
  }, SPOT);
  log('build', JSON.stringify(built));
  ok(built.state === 'ready', 'the Recast WASM loaded (' + (built.loadMs | 0) + ' ms)');
  ok(built.tiles >= 20 && built.failedTiles === 0, `tiles round the spot built (${built.tiles} tiles, avg ${built.avgTileMs?.toFixed(1)} ms, max ${built.maxTileMs?.toFixed(1)} ms, heap ${built.heapMB?.toFixed(0)} MB)`);

  // ---- a building between two points: the path goes round it ---------------------------------------------------------
  let pick = await p.evaluate((S) => {
    const cm = __city.controllerManager, nav = __city.gameplay.combat.nav;
    const free = (x, z, r = 0.6) => cm.nearColliders(x, z, r).every((c) => !(x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r && (c.minY ?? 0) - (c.groundY ?? 0) < 2 && (c.maxY === undefined || c.maxY > 0.3)));
    const solidOn = (x, z) => !free(x, z, 0);
    const why = {};
    const no = (k) => { why[k] = (why[k] || 0) + 1; };
    // free spots on a 3 m grid round the spot, then pairs 14-40 m apart with a building on the straight line between
    const spots = [];
    for (let x = S.x - 45; x <= S.x + 45; x += 3) for (let z = S.z - 45; z <= S.z + 45; z += 3) if (free(x, z, 0.9)) spots.push({ x, z });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 4000; k++) {
      const A = spots[(rnd() * spots.length) | 0], B = spots[(rnd() * spots.length) | 0];
      const direct = Math.hypot(B.x - A.x, B.z - A.z);
      if (direct < 14 || direct > 40) { no('dist'); continue; }
      let solidRun = 0;
      for (let s = 0; s <= direct; s += 0.5) if (solidOn(A.x + (B.x - A.x) * s / direct, A.z + (B.z - A.z) * s / direct)) solidRun++;
      if (solidRun < 12) { no('nowall'); continue; } // (6 m of building at least on the straight line)
      const ax = A.x, az = A.z, bx = B.x, bz = B.z;
      {
        const path = nav.path(ax, az, bx, bz);
        if (!path || path.length < 3) { no(path ? 'straight' : 'nopath'); continue; }
        const end = path[path.length - 1];
        if (Math.hypot(end.x - bx, end.z - bz) > 1.5) { no('partial'); continue; }
        // does any piece of the path cross a solid collider? (0.25 m steps, a person's half-width clear)
        let hits = 0, len = 0;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1], q = path[i], L = Math.hypot(q.x - a.x, q.z - a.z);
          len += L;
          for (let s = 0; s <= L; s += 0.25) { const x = a.x + (q.x - a.x) * s / L, z = a.z + (q.z - a.z) * s / L; if (!free(x, z, 0.25)) hits++; }
        }
        if (len > 70) { no('long'); continue; }
        return { a: { x: ax, z: az }, b: { x: bx, z: bz }, c: { cx: (ax + bx) / 2, cz: (az + bz) / 2 }, corners: path.length, len, direct, hits, path: path.map((q) => [+q.x.toFixed(1), +q.z.toFixed(1)]) };
      }
    }
    return { why };
  }, SPOT);
  if (pick && !pick.a) { log('no pick', JSON.stringify(pick.why)); pick = null; }
  log('path', JSON.stringify(pick));
  ok(!!pick, 'a path between the two sides of a building was found');
  ok(pick && pick.hits === 0, 'it runs clear of every wall');
  ok(pick && pick.len > pick.direct + 2, `it goes round the building (${pick?.len.toFixed(1)} m against ${pick?.direct.toFixed(1)} m straight, ${pick?.corners} corners)`);

  // ---- a gunman behind the building comes round to the player ------------------------------------------------------
  if (pick) {
    await p.evaluate(({ a, b }) => {
      const gm = __city.gameplay.combat, e = __city.controllerManager.entities.person;
      gm.clear();
      e.position.x = a.x; e.position.z = a.z; e.speed = 0;
      __city.gameplay.health = 100;
      const g = gm.spawn({ x: b.x, z: b.z, weapon: 'pistol', aggro: true, hp: 9999, heading: Math.atan2(a.x - b.x, a.z - b.z) });
      g.lastSeen = 0;
    }, pick);
    let first = null, res = null, sees0 = null;
    const q0 = await p.evaluate(() => ({ ...__city.gameplay.combat.nav.stats() }));
    for (let i = 0; i < 40; i++) {
      await p.evaluate(({ a }) => { const e = __city.controllerManager.entities.person; e.position.x = a.x; e.position.z = a.z; __city.gameplay.health = 100; }, pick);
      await sim(0.5);
      res = await p.evaluate(({ a }) => { const g = __city.gameplay.combat.debug()[0]; return { ...g, d: Math.hypot(g.x - a.x, g.z - a.z) }; }, pick);
      if (!first && res.nav) first = res.nav;
      if (i === 0) sees0 = res.sees;
      if (shots && i === 4) {
        await p.evaluate(({ c, b }) => import('/melbourne3d/js/city-config.js').then(({ SCENIC_VIEWS }) => {
          Object.assign(SCENIC_VIEWS.centralPark, { pos: [c.cx + 2, 75, c.cz + 30], look: [c.cx, 0, c.cz] }); delete SCENIC_VIEWS.centralPark.centre;
          __city.selectCamera('centralPark');
        }), pick);
        await p.waitForTimeout(12000);
        await p.screenshot({ path: shots + '/navmesh-chase.png' });
        log('shot', shots + '/navmesh-chase.png');
      }
      if (res.sees && res.shots > 0 && i > 4) break;
    }
    const q1 = await p.evaluate(() => __city.gameplay.combat.nav.stats());
    log('gunman', JSON.stringify(res), 'first mode', first);
    ok(first === 'path', 'the gunman followed a navmesh path');
    ok(sees0 === false, 'at first the building hides the player from him');
    ok(res.sees && res.shots > 0, `he came round the building, saw the player and fired (${res.d.toFixed(1)} m off)`);
    ok(res.bumps <= 5, `without sliding along the walls (${res.bumps} blocked steps)`);
    log('queries', q1.queries - q0.queries, 'avg', q1.avgQueryMs.toFixed(3), 'ms');
    ok(q1.avgQueryMs < 3, `path queries are cheap (avg ${q1.avgQueryMs.toFixed(2)} ms)`);
    if (shots) {
      await p.evaluate(({ c }) => import('/melbourne3d/js/city-config.js').then(({ SCENIC_VIEWS }) => {
        Object.assign(SCENIC_VIEWS.centralPark, { pos: [c.cx - 40, 55, c.cz + 50], look: [c.cx, 0, c.cz] }); __city.selectCamera('centralPark');
      }), pick);
      await p.waitForTimeout(12000);
      await p.screenshot({ path: shots + '/navmesh-overlay.png' });
      log('shot', shots + '/navmesh-overlay.png');
    }
  }
  log('errors', JSON.stringify(errs));
  ok(errs.length === 0, 'no page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

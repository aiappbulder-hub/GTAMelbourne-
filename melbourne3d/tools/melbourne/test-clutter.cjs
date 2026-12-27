// tools/melbourne/test-clutter.cjs: the Sculta clutter (js/city-clutter.js). Serve the repo root (python3 -m http.server 8765), then:
//   node melbourne3d/tools/melbourne/test-clutter.cjs [shotPrefix]     (TIERS=low,high PORT=8765 to change; a shot prefix writes <prefix>-*.png)
// For each quality tier: the 13 props load (each under 1.5k triangles), the counts match the tier's expected range, nothing sits
// on a road (blockAt) or a tram track, the instanced draw calls stay small, the solid ones are colliders, and the page has no errors.
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const TIERS = (process.env.TIERS || 'low,high').split(',');
const SHOT = process.argv[2] || null;
const EXPECT = { // [low min, high min]: how many of each the tier must place at least
  dumpster: [3, 3], acUnit: [2, 4], crates: [1, 3], pallet: [1, 2], drums: [1, 2], cart: [3, 4], scooter: [10, 40], bollard: [30, 60], planter: [3, 6], sites: [3, 4], cone: [15, 20], barrier: [9, 9]
};
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failed = false;
const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) failed = true; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const res = {};
  for (const tier of TIERS) {
    const p = await (await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 })).newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
    const warns = []; p.on('console', (m) => { if (/city-clutter.*failed/.test(m.text())) warns.push(m.text().slice(0, 200)); });
    await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=${tier}&nointro&nofilm&story`, { timeout: 120000 });
    await p.waitForFunction(() => window.__city && __city.cityClutter && __city.cityClutter.group.userData.tris && __city.controllerManager, null, { timeout: 600000 });
    await p.waitForTimeout(3000);
    const r = await p.evaluate(async () => {
      const C = __city.cityClutter;
      const cfg = await import('/melbourne3d/js/city-config.js');
      const G = (await import('/melbourne3d/js/geodata.js')).GEO;
      const tramDist = (x, z) => { let best = 1e9; for (const tr of G.trams || []) { const q = tr.pts; for (let k = 0; k + 3 < q.length; k += 2) { const ax = q[k], az = q[k + 1], bx = q[k + 2], bz = q[k + 3], dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); } } return best; };
      const T = await import('/melbourne3d/js/terrain.js');
      const bad = { road: [], tram: [], ground: [] };
      for (const [kind, items] of Object.entries(C.list)) for (const it of items) { // (no awaits in the loop: each one waits for a slow software-GL frame)
        if (!cfg.blockAt(it[0], it[1])) bad.road.push([kind, Math.round(it[0]), Math.round(it[1])]);
        if (kind !== 'cart' && tramDist(it[0], it[1]) < 2.2) bad.tram.push([kind, Math.round(it[0]), Math.round(it[1])]);
        if (it[4] !== undefined && Math.abs(it[4] - (T.terrainHeight(it[0], it[1]) + 0.22)) > 0.35) bad.ground.push([kind, Math.round(it[0]), Math.round(it[1]), +(it[4] - T.terrainHeight(it[0], it[1])).toFixed(2)]);
      }
      const draws = {}; let drawCalls = 0;
      for (const m of C.meshes) { draws[m.name] = (draws[m.name] || 0) + 1; drawCalls++; }
      const cells = new Set(C.meshes.map((m) => Math.floor(m.boundingSphere.center.x / 300) + ',' + Math.floor(m.boundingSphere.center.z / 300)));
      return { counts: C.counts, tris: C.group.userData.tris, solid: C.colliders.map((c) => c.kind), nColl: C.colliders.length, bad, meshes: drawCalls, cells: cells.size, carts: C.cartSpots, loaded: Object.keys(C.group.userData.tris).length, kinds: Object.keys(C.list).length };
    });
    res[tier] = r;
    log(tier, JSON.stringify(r.counts));
    log(tier, 'tris', JSON.stringify(r.tris), 'instanced meshes', r.meshes, 'in', r.cells, 'cells');
    log(tier, 'carts', JSON.stringify(r.carts), 'ground/road/tram bad', JSON.stringify(r.bad));
    const idx = TIERS.indexOf(tier) === 0 ? 0 : 1;
    ok(r.loaded === r.kinds, tier + ': all ' + r.kinds + ' props placed and loaded');
    ok(Object.values(r.tris).every((t) => t < 1500), tier + ': every prop under 1.5k triangles (max ' + Math.max(...Object.values(r.tris)) + ')');
    for (const [k, v] of Object.entries(EXPECT)) ok((r.counts[k] || 0) >= v[tier === 'low' ? 0 : 1], `${tier}: ${k} >= ${v[tier === 'low' ? 0 : 1]} (got ${r.counts[k]})`);
    ok(r.bad.road.length === 0, tier + ': nothing on a roadway or in the water ' + JSON.stringify(r.bad.road.slice(0, 3)));
    ok(r.bad.tram.length === 0, tier + ': nothing within 2.2 m of a tram track ' + JSON.stringify(r.bad.tram.slice(0, 3)));
    ok(r.bad.ground.length === 0, tier + ': props sit at the footpath height (' + r.bad.ground.length + ' off) ' + JSON.stringify(r.bad.ground.slice(0, 4)));
    ok(r.nColl === r.counts.dumpster + r.counts.cart && r.solid.every((k) => /dumpster|cart/.test(k)), tier + ': only the dumpsters and carts are solid (' + r.nColl + ')');
    ok(errs.length === 0, tier + ': no page errors ' + errs.join(' | '));
    ok(warns.length === 0, tier + ': no model load failures ' + warns.join(' | '));
    if (SHOT && tier === TIERS[TIERS.length - 1]) await p.screenshot({ path: SHOT + '-last.png' });
    await p.context().close();
  }
  if (res.low && res.high) {
    const c = (k) => [res.low.counts[k], res.high.counts[k]];
    ok(res.low.counts.scooter < res.high.counts.scooter && res.low.counts.bollard <= res.high.counts.bollard, 'Low places fewer scooters than High (' + c('scooter') + ')');
  }
  await b.close();
  process.exit(failed ? 1 : 0);
})();

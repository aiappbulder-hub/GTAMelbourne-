// The landmarks a walker comes up to (js/mcg.js, fed-square.js, marvel-fronts.js, town-hall.js, st-pauls.js, grand-entrances.js,
// pier-pavilion.js) in the real game: pictures from the footpath by day and night, their draw calls and triangles, and that the ways in and the
// story places stay open. Run with the repo root served:
//   PORT=8791 OUT=/tmp/shots node tools/melbourne/test-landmarks.cjs [only,these,names]
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8791, OUT = process.env.OUT || '.', only = process.argv[2]?.split(',');
const VIEWS = [ // name, x, z, heading, mode, night too
  ['mcg', 1229, 1100, 3.14, 'person', 1], ['mcg_gate', 1229, 1068, 3.14, 'person'], ['mcg_in', 1229, 1022, 3.14, 'person', 1],
  ['fedsq', 60, 310, 1.57, 'person', 1], ['fedsq_street', 9, 300, 1.57, 'person', 1], ['fedsq_place', 125, 263, 0, 'person'],
  ['marvel', -1592, -258, 3.0, 'person', 1], ['marvel_west', -1775, -440, 1.57, 'person'], ['marvel_east', -1462, -450, -1.57, 'person'],
  ['townhall', -5, -43, 1.57, 'person', 1], ['townhall_porch', 14, -56, 0, 'person'],
  ['crown', -872, 494, 0.24, 'person', 1], ['crown_far', -878, 474, 0.24, 'person'], ['eureka', -381, 562, 0, 'person', 1], ['eureka_car', -381, 562, 3.14, 'car'],
  ['stpauls', -5, 160, 1.57, 'person', 1], ['stpauls_front', 20, 232, 2.6, 'person'], ['stkpier', -1802, 5192, -1.72, 'person', 1], ['stkpier_end', -1871, 5160, 3.14, 'person']
].filter((v) => !only || only.includes(v[0]));
// straight lines a person (0.4 m) must be able to walk
const PATHS = { 'MCG gate 1': [[1229, 1085], [1229, 1000]], 'Town Hall porch, along': [[12.4, -58], [12.4, -28]], 'Town Hall porch, in': [[8, -42.8], [17.2, -42.8]], 'Fed Square plaza': [[24, 325], [84, 300]], 'Fed Square place': [[125, 247], [125, 270]], 'Crown doors': [[-874, 488], [-871.4, 499]], 'Eureka doors': [[-381.2, 560], [-381.2, 573.5]], 'the pier': [[-1846, 5181], [-1870, 5164]] };
(async () => {
  const t0 = Date.now(), b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 720, height: 405 } }), errs = new Set();
  p.on('pageerror', (e) => errs.add(e.message.slice(0, 300))); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.add(m.text().slice(0, 300)); });
  await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 420000 }).catch((e) => { console.log('NOT READY', [...errs]); throw e; });
  console.log('loaded', (Date.now() - t0) / 1000 | 0, 's');
  const facts = await p.evaluate(async (paths) => {
    const { polygonContact } = await import('./js/building-collision.js'), cm = __city.controllerManager, out = { lod: {}, paths: {}, stray: [] }, sc = cm.scene;
    sc.traverse((o) => { if (o.isLOD && o.userData.stats) out.lod[o.name] = o.userData.stats; });
    const hit = (x, z) => { const y = cm.getGroundHeight(x, z, 'person') ?? 0; return cm.colliders.find((c) => { if (c.room || x < c.minX - 0.4 || x > c.maxX + 0.4 || z < c.minZ - 0.4 || z > c.maxZ + 0.4 || (c.maxY ?? 1e9) < y + 0.3 || (c.minY ?? -1e9) > y + 1.8) return false; if (!c.polygon) return true; const P = c.polygon.outer; let q = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].z > z) !== (P[j].z > z) && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x) q = !q; return q; }); };
    for (const [n, [[ax, az], [bx, bz]]] of Object.entries(paths)) { const L = Math.hypot(bx - ax, bz - az); let bad = null; for (let d = 0; d <= L; d += 0.4) { const c = hit(ax + ((bx - ax) * d) / L, az + ((bz - az) * d) / L); if (c) { bad = `${d.toFixed(1)} m: ${c.landmark || c.kind || c.name || 'collider'} ${[c.minX, c.maxX, c.minZ, c.maxZ].map((v) => v.toFixed(1))}`; break; } } out.paths[n] = bad || 'open'; }
    const { PLACES } = await import('./js/story/places.js'); for (const [k, q] of Object.entries(PLACES)) { if (q.y) continue; const c = hit(q.x, q.z); if (c && /mcg|fedsq|marvel|townhall|stpauls|pier/.test(c.landmark || '')) out.stray.push(`${k} in ${c.landmark}`); }
    return out;
  }, PATHS);
  console.log(JSON.stringify(facts, null, 1));
  for (const [name, x, z, h, mode, night] of VIEWS) for (const T of night ? ['midday', 'midnight'] : ['midday']) {
    if (Date.now() - t0 > (+process.env.LIMIT || 460000)) { console.log('SKIP', name, T); continue; }
    await p.evaluate(({ x, z, h, mode, T }) => { document.querySelector(`[data-time="${T}"]`)?.click(); __city.selectMode(mode); __city.teleportTo(x, z, h); }, { x, z, h, mode, T });
    await p.waitForTimeout(T === 'midday' ? 5500 : 6500);
    const at = await p.evaluate(() => { const e = __city.controllerManager.getActiveEntity().position; return [e.x, e.y, e.z].map((v) => +v.toFixed(1)).join(','); });
    await p.screenshot({ path: `${OUT}/${name}${T === 'midnight' ? '_n' : ''}.png`, timeout: 90000 }); console.log(name, T, at, (Date.now() - t0) / 1000 | 0);
  }
  console.log(errs.size ? 'ERRORS ' + JSON.stringify([...errs]) : 'no page errors');
  await b.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });

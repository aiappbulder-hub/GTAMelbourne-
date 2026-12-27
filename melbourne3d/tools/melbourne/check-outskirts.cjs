// node melbourne3d/tools/melbourne/check-outskirts.cjs (serve the repo root first; PORT=8765)
// The suburbs past the map's edge stay off roads, buildings and mission places; the parks' lawns are there; the tram
// wires hang from supports; no two neighbouring shop signs match where another was free.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 405 } });
  const logs = [], errs = [];
  p.on('console', (m) => logs.push(m.text()));
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 300000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.outskirts, null, { timeout: 400000, polling: 1000 });
  const r = await p.evaluate(async () => {
    const { surroundings: S } = __city.outskirts;
    const { ROADS, blockAt } = await import('./js/city-config.js');
    const { PLACES } = await import('./js/story/places.js');
    const { spreadSignThemes } = await import('./js/sign-themes.js');
    const near = (x, z) => ROADS.some((r) => r.pts.some((a, i) => {
      const c = r.pts[i + 1];
      if (!c) return false;
      const dx = c.x - a.x, dz = c.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
      return Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < r.w / 2;
    }));
    let lots = 0, onRoad = 0, onBlock = 0, onPlace = 0;
    for (const [x, z] of [[481, -1650], [-917, 5708], [1581, 1645]]) {
      __city.outskirts.update(x, z);
      S.segs.forEach((s, si) => {
        const u = (x - s.a.x) * s.ux + (z - s.a.z) * s.uz, v = (x - s.a.x) * s.nx + (z - s.a.z) * s.nz;
        for (let iu = Math.floor((u - 200) / 140); iu <= Math.floor((u + 200) / 140); iu++) for (let iv = Math.floor((v - 200) / 56); iv <= Math.floor((v + 200) / 56); iv++) {
          for (const l of S.tile(si, iu, iv).lots) {
            lots++;
            if (near(l.x, l.z)) onRoad++;
            if (blockAt(l.x, l.z)) onBlock++;
            if (Object.values(PLACES).some((q) => Math.hypot(q.x - l.x, q.z - l.z) < 12)) onPlace++;
          }
        }
      });
    }
    const row = spreadSignThemes([0, 1, 2, 3, 4].map((i) => ({ x: i * 9, z: 0, colorIdx: 4 })), 5);
    return { lots, onRoad, onBlock, onPlace, signs: new Set(row.map((a) => a.theme)).size };
  });
  ok(r.lots > 300 && !r.onRoad && !r.onBlock && !r.onPlace, `suburbs clear of roads, blocks and places ${JSON.stringify(r)}`);
  ok(r.signs === 5, 'five neighbouring shops, five different signs');
  const stat = (tag) => JSON.parse((logs.find((l) => l.startsWith(`[${tag}]`)) || '[x] {}').replace(/^\S+ /, ''));
  ok(stat('parkLawns').trees > 1000, `park lawns ${JSON.stringify(stat('parkLawns'))}`);
  ok(stat('tramWires').supports > 2000 && stat('tramWires').unhung < 250, `tram wires ${JSON.stringify(stat('tramWires'))}`);
  ok(!errs.length, `no page errors ${JSON.stringify(errs)}`);
  await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 300)); process.exit(1); });

// tools/melbourne/measure-spacing.cjs: how the street crowd is spread at four spots (Low): distances to the nearest person, clumps,
// people off the footpath. Steps the traffic system by itself, nothing is drawn. PORT=8765; OLD=/dir: files there (e.g.
// pedestrian-system.js from an earlier commit) are served in place of js/'s, to compare two versions.
const { chromium } = require('playwright'), fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 160, height: 90 } }); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200)));
  if (process.env.OLD) for (const f of fs.readdirSync(process.env.OLD)) await p.route(`**/js/${f}*`, (r) => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(`${process.env.OLD}/${f}`, 'utf8') }));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm`, { timeout: 200000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 400000, polling: 300 });
  const r = await p.evaluate(async () => {
    const { blockAt } = await import('./js/city-config.js'), T = __city.trafficSystem, P = T.peds, cam = __city.cameraSystem.camera, out = {};
    let time = 1000;
    for (const [name, x, z] of [['Bourke St Mall', -242, -221], ['Flinders St', -224, 120], ['Russell and Bourke', 198, -227], ['Collins St', -400, -60]]) {
      const focus = { x, y: 0, z }; cam.position.set(x, 3, z); cam.lookAt(x + 30, 2, z + 5); cam.updateMatrixWorld();
      const o = { nn: [], n: 0, k: 0, lt6: 0, lt1: 0, clump: 0, max: 0, off: 0 };
      for (let i = 0; i < 2400; i++) {
        time += 0.05; T.update(0.05, time, focus, null, 'person', cam);
        if (i < 600 || i % 40) continue;
        const L = P.filter((q) => q.placed && !q.dead && Math.hypot(q.x - x, q.z - z) < 90); o.k++; o.n += L.length;
        for (const a of L) { let d = 1e9, near = 0; for (const c of L) if (c !== a) { const h = Math.hypot(a.x - c.x, a.z - c.z); d = Math.min(d, h); if (h < 3) near++; } o.nn.push(d); if (d < 0.6) o.lt6++; if (d < 1) o.lt1++; if (near >= 4) { o.clump++; const w = a.wait ? 'w' : a.node ? 'x' : a.conversation ? 'c' : 'f'; o.kind = o.kind || {}; o.kind[w] = (o.kind[w] || 0) + 1; } o.max = Math.max(o.max, near + 1); if (!a.node && !blockAt(a.x, a.z)) o.off++; }
      }
      o.nn.sort((u, v) => u - v); const N = o.nn.length || 1, pc = (v) => +(100 * v / N).toFixed(1);
      out[name] = { people: +(o.n / o.k).toFixed(1), median: +(o.nn[N >> 1] || 0).toFixed(1), 'under 0.6 m %': pc(o.lt6), 'under 1 m %': pc(o.lt1), 'in a clump of 5+ %': pc(o.clump), 'biggest clump': o.max, kind: JSON.stringify(o.kind || {}), 'off the footpath %': pc(o.off) };
    }
    return out;
  });
  for (const k in r) console.log(k.padEnd(20), JSON.stringify(r[k]));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

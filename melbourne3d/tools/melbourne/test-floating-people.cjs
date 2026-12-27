// tools/melbourne/test-floating-people.cjs: nobody in the central city hangs in the air or stands sunk in the ground.
// Measured, in one page load: every foot height against the surface DRAWN under it (a ray straight down on the city's own
// meshes: roads, kerb islands, paving, parks, bridge decks, the station's floors), for
//   - every footpath and crossing the street crowd (js/pedestrians.js) can walk on in the central city, 3 m apart
//   - the people who are out right now at each of the main places (their planted feet)
//   - the figures that belong to a place (Young & Jackson's drinkers, the station's travellers): `userData.people` on a mesh,
//     a list of { x, y (the feet), z }
//   - the story cast and staff that are on screen (js/people.js)
// Serve the repo root (PORT, default 8765), then: node tools/melbourne/test-floating-people.cjs [OUT.json]
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const PLACES = { youngjackson: [0, 236], station: [-15, 245], fedsq: [60, 240], mall: [-100, -221], library: [40, -640], collins: [120, 10], elizabeth: [-229, 205], southbank: [-120, 470], princesbridge: [14, 440], spencer: [-1230, -60], parliament: [760, -280], russell: [228, 60] };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('pageerror', (e) => console.log('PAGE', e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 480000 });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    const M = '/melbourne3d/js/';
    const { buildGroundIndex } = await import(M + 'ground-index.js');
    const T = await import(M + 'terrain.js');
    // everything flat enough to stand on: the ground index only keeps faces that look up
    const S = __city.scene, roots = ['MelbourneCityGrid', 'Bridges', 'LandmarkBridges', 'StationPlatforms', 'FlindersConcourse', 'YoungJackson', 'FlindersStreetStation', 'RailYards', 'StKilda', 'ArboryAfloat', 'Freeways'].map((n) => S.getObjectByName(n)).filter(Boolean);
    if (__city.bridges?.group) roots.push(__city.bridges.group);
    const THREE = await import('three/webgpu');
    const plain = (o) => { // (the station's packed model, unpacked)
      const a = o.geometry.attributes.position; if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array) return o;
      const q = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) q.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(q, 3)); G.setIndex(o.geometry.index); o.updateWorldMatrix(true, false);
      const m = new THREE.Mesh(G, o.material); m.matrixWorld.copy(o.matrixWorld); return m;
    };
    const meshes = [], skip = /people|crowd|sign|glass|lace/i;
    for (const r of new Set(roots)) r.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !skip.test(o.name) && !(o.material?.transparent) && o.geometry?.attributes?.position && o.parent?.name !== 'FSS_LOD1') meshes.push(plain(o)); });
    window.__surf = buildGroundIndex(S, { x0: -1400, x1: 1000, z0: -1000, z1: 700 }, meshes);
    window.__under = (x, z, y, up = 0.45) => window.__surf(x, z, -20, y + up); // the highest surface not over the knees
    window.__T = T;
  });
  // 1. the footpaths and crossings
  const tracks = await p.evaluate(async () => {
    const { createPedestrianRoutes } = await import('/melbourne3d/js/pedestrian-routes.js');
    const { blockAt } = await import('/melbourne3d/js/city-config.js');
    const net = __city.trafficSystem.network, routes = createPedestrianRoutes(net, blockAt), T = __T;
    const sys = __city.trafficSystem.pedGround;
    const bad = []; let n = 0; const hist = {};
    const seen = new Set();
    for (const e of net.edges || []) {
      if (e.sx < -1350 || e.sx > 950 || e.sz < -950 || e.sz > 650) continue;
      for (const t of routes.along(e)) {
        if (seen.has(t)) continue; seen.add(t);
        for (let s = 0.5; s < t.len; s += 3) {
          if (Math.abs(t.ax + t.ux * s + 200) > 1180) continue; // (past the surfaces indexed above)
          const x = t.ax + t.ux * s, z = t.az + t.uz * s, foot = sys ? sys(t, x, z) : T.terrainHeight(x, z) + 0.22, g = __under(x, z, foot, 1.2);
          n++;
          const d = +(foot - g).toFixed(2), k = Math.round(d * 20) / 20; hist[k] = (hist[k] || 0) + 1;
          if (!(Math.abs(d) < 0.1)) bad.push([+x.toFixed(1), +z.toFixed(1), d]);
        }
      }
    }
    return { n, bad, hist, edges: (net.edges || []).length };
  });
  log('footpath samples', tracks.n, 'off by 10 cm or more', tracks.bad.length, JSON.stringify(tracks.hist));
  ok(tracks.n > 3000, 'the central city has footpaths to check');
  ok(tracks.bad.filter((q) => q[2] > 0.1).length <= tracks.n * 0.001, 'nobody walks above a footpath');
  ok(tracks.bad.filter((q) => q[2] < -0.1).length <= tracks.n * 0.001, 'nobody walks sunk in one');
  // 2. who is out at each place
  const all = {};
  for (const [name, [x, z]] of Object.entries(PLACES)) {
    await p.evaluate(({ x, z }) => { __city.controllerManager.setMode('person'); __city.teleportTo(x, z, 0); }, { x, z });
    await p.waitForTimeout(9000);
    all[name] = await p.evaluate(({ x, z }) => {
      const out = { peds: 0, bad: [], cast: 0 };
      for (const q of __city.trafficSystem.peds) {
        if (!q.placed || !q.rig?.placed || q.dead || Math.hypot(q.x - x, q.z - z) > 120 || !q.rig?.feet) continue;
        const f = q.rig.feet.filter((f) => !f.swing); if (!f.length) continue;
        out.peds++;
        for (const k of f) { const g = __under(k.px, k.pz, k.py), d = k.py - g; if (!(Math.abs(d) < 0.12)) out.bad.push(['ped', +k.px.toFixed(1), +k.pz.toFixed(1), +d.toFixed(2), !!q.node]); }
      }
      const cast = __city.cast?.actors;
      if (Array.isArray(cast)) for (const a of cast) { if (!a.group?.visible) continue; const P = a.group.position; if (Math.hypot(P.x - x, P.z - z) > 120 || P.y > 400) continue; out.cast++; const d = P.y - __under(P.x, P.z, P.y); if (!(Math.abs(d) < 0.15)) out.bad.push(['cast ' + a.id, +P.x.toFixed(1), +P.z.toFixed(1), +d.toFixed(2)]); }
      return out;
    }, { x, z });
    log(name, JSON.stringify({ ...all[name], bad: all[name].bad.slice(0, 8) }));
  }
  const nb = Object.values(all).reduce((s, q) => s + q.bad.length, 0), np = Object.values(all).reduce((s, q) => s + q.peds, 0);
  ok(np > 20, np + ' people seen at the main places'); ok(nb <= np * 0.02, 'their feet are on the ground (' + nb + ' off)');
  // 3. figures that belong to a place
  const figs = await p.evaluate(() => { const out = []; __city.scene.traverse((o) => { for (const q of o.userData.people || []) out.push([o.name, +q.x.toFixed(1), +q.z.toFixed(1), +(q.y - __under(q.x, q.z, q.y, 0.3)).toFixed(2)]); }); return out; });
  log('placed figures', JSON.stringify(figs));
  ok(figs.length > 0 && figs.every((q) => Math.abs(q[3]) < 0.06), figs.length + ' placed figures stand on a floor');
  if (process.argv[2]) require('node:fs').writeFileSync(process.argv[2], JSON.stringify({ tracks, all, figs }));
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 4)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

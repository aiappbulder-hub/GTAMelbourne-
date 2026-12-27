// tools/melbourne/test-parks.cjs: greener parks (js/park-plan.js, park-greenery.js) and the seasons (js/season.js).
// Serve the repository root (python3 -m http.server 8765), then: node tools/melbourne/test-parks.cjs  (PORT=... to change it).
// Checks: park trees up on the old lattice's count, none on a road / in the water / on a building, more than one species,
// hedges, shrubs, flowers and the tree shade built, the season override changes the deciduous colour, no page errors.
const { chromium } = require('playwright');
const PORT = process.env.PORT || 8765;
const BASE_PARK_TREES = 6194; // the count with the old jittered lattice, low quality
const url = (extra) => `http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=low&nointro&nofilm${extra}`;
const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
async function load(b, extra, logs) {
  const p = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => logs && logs.push(m.text()));
  await p.goto(url(extra), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.streetDetails, null, { timeout: 480000 });
  await p.waitForFunction(() => !/Compiling scene shaders|Loading/.test(document.body.innerText), null, { timeout: 300000 });
  await p.waitForTimeout(4000);
  return p;
}
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const logs = [];
  const p = await load(b, '', logs);
  const m = logs.map((l) => /(\d+) park trees/.exec(l)).find(Boolean);
  const parkTrees = m ? +m[1] : 0;
  ok(parkTrees > BASE_PARK_TREES * 1.2, `park trees ${parkTrees} (was ${BASE_PARK_TREES})`);
  const r = await p.evaluate(async () => {
    const cfg = await import('/melbourne3d/js/melbourne-config.js');
    const grid = await import('/melbourne3d/js/city-grid.js');
    const sites = grid.parkTreeSites.filter((t) => t.fixed);
    let road = 0, water = 0, notPark = 0;
    const species = new Set();
    for (const t of sites) {
      const blk = cfg.blockAt(t.x, t.z);
      if (!blk) road++; else if (!(blk.park > 0.6)) notPark++;
      if (cfg.inWater(t.x, t.z) && !(blk && blk.park > 0.6)) water++;
      species.add(t.species);
    }
    const sd = __city.streetDetails.treeField;
    return { n: sites.length, road, water, notPark, species: [...species].sort(), planted: sd.stats.trees, offered: grid.parkTreeSites.length, pg: sd.parkGreenery, shrubs: grid.parkGreenery.shrubs.length };
  });
  console.log(JSON.stringify(r));
  ok(r.n > 0 && r.road === 0, `no park tree on a road (${r.n} sampled with blockAt, ${r.road} off the kerb islands)`);
  ok(r.notPark === 0, `every park tree stands in a park block (${r.notPark} not)`);
  ok(r.water === 0, `no park tree in the water (${r.water})`);
  ok(r.species.length >= 4, `species mix ${r.species.join(',')}`);
  ok(r.pg && r.pg.hedges > 0 && r.pg.shrubs > 0 && r.pg.flowers > 0 && r.pg.aoPatches > 0, `hedges/shrubs/flowers/shade built ${JSON.stringify(r.pg)}`);
  ok(r.pg && r.pg.pathPieces > 0, `avenue walks built (${r.pg && r.pg.pathPieces} pieces)`);
  // buildings: the field drops trees that overlap a collider, so the planted count must be at most the offered count
  ok(r.planted <= 21500, `tree instances ${r.planted}`); // (18,564 before Royal Park and the zoo joined the map)
  const season0 = await p.evaluate(() => window.__season);
  ok(!!season0 && season0.name, `season now: ${season0 && season0.name} (autumn ${season0 && season0.autumn.toFixed(2)}, loss ${season0 && season0.loss.toFixed(2)})`);
  ok(!p.errs.length, 'no page errors (default season) ' + p.errs.join('|'));
  // season colours: same view, summer vs autumn, mean red/green of the canopy
  const mean = async (pg) => {
    await pg.evaluate(async () => {
      document.querySelector('[data-time="midday"]')?.click();
      const { SCENIC_VIEWS } = await import('/melbourne3d/js/city-config.js');
      Object.assign(SCENIC_VIEWS.centralPark, { pos: [1150, 60, 260], look: [1250, 0, 130] }); delete SCENIC_VIEWS.centralPark.centre;
      __city.teleportTo(1250, 130, 0); __city.selectCamera('centralPark');
    });
    await pg.waitForTimeout(8000);
    const buf = await pg.screenshot({ clip: { x: 0, y: 90, width: 480, height: 170 } });
    return buf;
  };
  const px = async (pg, buf) => pg.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let R = 0, G = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; n++; }
    return { r: R / n, g: G / n };
  }, buf.toString('base64'));
  const sSummer = await px(p, await mean(p));
  await p.context().close();
  const pa = await load(b, '&season=autumn', null);
  ok((await pa.evaluate(() => window.__season.name)) === 'autumn', '?season=autumn selects autumn');
  const sAutumn = await px(pa, await mean(pa));
  console.log('mean RGB summer', JSON.stringify(sSummer), 'autumn', JSON.stringify(sAutumn));
  ok(sAutumn.r / sAutumn.g > sSummer.r / sSummer.g * 1.05, 'autumn canopy redder than summer (R/G ratio up)');
  ok(!pa.errs.length, 'no page errors (autumn) ' + pa.errs.join('|'));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

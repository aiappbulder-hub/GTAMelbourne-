// tools/melbourne/test-minimap.cjs: the radar (js/nyc-map.js renderMinimap). Serve melbourne3d/ (or preload
// tools/melbourne/disk-hook.cjs with PORT=8801), then: node tools/melbourne/test-minimap.cjs
// 1. the radar's canvas is backed at the device pixel ratio (crisp), desktop and phone landscape
// 2. the player's spot on the radar's ground is a street, in the CBD and far out west (Footscray, Yarraville, Spotswood):
//    the radar draws GEO.roads, the same centrelines the 3D streets and the GPS use
// 3. the turned radar shows its ground exactly where it should (pixels behind the player match the unturned ground)
// 4. the radar turns with the camera: the camera's forward direction is straight up; the N sits towards true north
// 5. the Yarra and Port Phillip Bay are water on it, CityLink and the West Gate are freeway-coloured
// 6. the blip API: addBlip / updateBlip / removeBlip / addBlipSource; police cars are a source
// 7. no page errors. Screenshots of the radar to SHOTS (default: the scratch folder)
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS || '/tmp';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  for (const phone of [false, true]) {
    const ctx = await b.newContext(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }
      : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
    await p.goto(`http://localhost:${process.env.PORT || 8801}/index.html?old&webgl&quality=low&nointro&nofilm&police=1`, { timeout: 120000 });
    await p.waitForFunction(() => window.__city && __city.gameplay && __city.map && __city.wanted, null, { timeout: 480000 });
    await p.waitForTimeout(4000);
    const tag = phone ? 'phone' : 'desktop';

    const shot = async (file) => {
      const bb = await (await p.$('#minimap-card')).boundingBox();
      await p.screenshot({ path: file, clip: bb, timeout: 240000, animations: 'disabled' }).catch((e) => log('screenshot failed', e.message.slice(0, 80)));
    };

    // a street point in a district (its middle), or a fixed spot
    const places = phone ? [['cbd', [0, 0]], ['yarraville', null]] : [['cbd', [0, 0]], ['footscray', null], ['yarraville', null], ['spotswood', null], ['southbank', [-300, 560]]];
    for (const [name, at] of places) {
      const r = await p.evaluate(async ({ name, at }) => {
        const m = await import('/js/melbourne-config.js');
        let x, z, dir = 0;
        if (at) [x, z] = at;
        else {
          const pts = [];
          for (const rd of m.ROADS) for (let i = 0; i + 1 < rd.pts.length; i++) if (m.districtAt(rd.pts[i].x, rd.pts[i].z) === name) pts.push([rd.pts[i], rd.pts[i + 1]]);
          let sx = 0, sz = 0;
          for (const [q] of pts) { sx += q.x; sz += q.z; }
          sx /= pts.length; sz /= pts.length;
          let best = null, bd = 1e18;
          for (const s of pts) { const d = (s[0].x - sx) ** 2 + (s[0].z - sz) ** 2; if (d < bd && Math.hypot(s[1].x - s[0].x, s[1].z - s[0].z) > 20) { bd = d; best = s; } }
          x = (best[0].x + best[1].x) / 2; z = (best[0].z + best[1].z) / 2; dir = Math.atan2(best[1].x - best[0].x, best[1].z - best[0].z);
        }
        __city.teleportTo(x, z, dir);
        await new Promise((res) => setTimeout(res, 3000));
        // (software rendering is slow: wait for two radar frames drawn here)
        const map = __city.map, e = __city.controllerManager.getActiveEntity();
        for (let i = 0, seen = 0, last = map._miniAt; i < 600 && seen < 2; i++) {
          await new Promise((res) => setTimeout(res, 100));
          const c0 = map.miniCache;
          if (map._miniAt !== last && c0 && Math.hypot(c0.cx - e.position.x, c0.cz - e.position.z) < 300) { seen++; last = map._miniAt; }
        }
        const c = map.miniCache;
        // 2. the cached ground under the player
        const px = e.position.x, pz = e.position.z;
        const cx = Math.round(((px - c.cx) * c.s + c.half) * c.dpr), cy = Math.round(((pz - c.cz) * c.s + c.half) * c.dpr);
        const g = c.ctx.getImageData(cx - 1, cy - 1, 3, 3).data;
        const rgb = [g[16], g[17], g[18]];
        // 3. the radar 15 px straight below the player (behind the arrow) against the cached ground at that world point
        const cv = document.getElementById('minimap-canvas'), dpr = cv.width / cv.clientWidth;
        const ox = cv.clientWidth * 0.5, oy = Math.round(cv.clientHeight * 0.57), rot = map.miniRot, s = map.miniScale;
        // (a few spots behind and beside the arrow: a street name can lie over one; the closest match counts)
        let radar = null, cache = null, bestD = Infinity;
        for (const [sxp, syp] of [[0, 16], [-18, 20], [18, 20], [0, 30]]) {
          // inverse turn: screen offset -> world offset
          const lx = sxp * Math.cos(rot) + syp * Math.sin(rot), ly = -sxp * Math.sin(rot) + syp * Math.cos(rot);
          const wx = px + lx / s, wz = pz + ly / s;
          const rd = cv.getContext('2d').getImageData(Math.round((ox + sxp) * dpr), Math.round((oy + syp) * dpr), 1, 1).data;
          const ccx = Math.round(((wx - c.cx) * c.s + c.half) * c.dpr), ccy = Math.round(((wz - c.cz) * c.s + c.half) * c.dpr);
          const cc = c.ctx.getImageData(ccx, ccy, 1, 1).data;
          const d = Math.abs(rd[0] - cc[0]) + Math.abs(rd[1] - cc[1]) + Math.abs(rd[2] - cc[2]);
          if (d < bestD) { bestD = d; radar = rd; cache = cc; }
        }
        // 4. camera forward vs the radar's turn
        const cam = __city.map.cameraSystem, fx = cam.currentLookAt.x - cam.currentPos.x, fz = cam.currentLookAt.z - cam.currentPos.z;
        const L = Math.hypot(fx, fz) || 1, upx = (fx / L) * Math.cos(rot) - (fz / L) * Math.sin(rot), upy = (fx / L) * Math.sin(rot) + (fz / L) * Math.cos(rot);
        return { x: px | 0, z: pz | 0, district: m.districtAt(px, pz), rgb, radar: [radar[0], radar[1], radar[2]], cache: [cache[0], cache[1], cache[2]], up: [+upx.toFixed(3), +upy.toFixed(3)] };
      }, { name, at });
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const near = (a, bb, t = 14) => a.every((v, i) => Math.abs(v - bb[i]) <= t);
      const ROADS = ['#4b5563', '#5a6574', '#6b7686', '#8d97a5', '#d08a32', '#b8792e'].map(hex);
      log(tag, name, JSON.stringify(r));
      ok(ROADS.some((c) => near(r.rgb, c, 10)), `${tag} ${name}: the radar shows a street under the player (${r.rgb})`);
      ok(near(r.radar, r.cache, 40), `${tag} ${name}: the turned radar matches its ground (${r.radar} vs ${r.cache})`);
      ok(Math.abs(r.up[0]) < 0.02 && r.up[1] < -0.99, `${tag} ${name}: the camera's forward is straight up on the radar ${r.up}`);
      await shot(`${SHOTS}/minimap-${tag}-${name}.png`);
      if (name === 'cbd') {
        const size = await p.evaluate(() => { const c = document.getElementById('minimap-canvas'); return { cw: c.clientWidth, ch: c.clientHeight, w: c.width, h: c.height, dpr: devicePixelRatio, vis: !!c.offsetParent }; });
        log(tag, JSON.stringify(size));
        ok(size.vis && size.cw > 100 && Math.abs(size.w - Math.round(size.cw * Math.min(size.dpr, 3))) <= 1, `${tag}: radar visible and backed at the pixel ratio`);
      }
    }

    if (!phone) {
      // 4b. turning: drive in a circle, the radar's turn follows the camera
      await p.evaluate(() => __city.teleportTo(-178, 237, Math.PI / 2));
      await p.waitForTimeout(3000);
      await p.keyboard.down('KeyW'); await p.keyboard.down('KeyA');
      await p.waitForTimeout(5000);
      const turn = await p.evaluate(() => { const m = __city.map, cam = m.cameraSystem; const a = Math.atan2(cam.currentLookAt.x - cam.currentPos.x, cam.currentLookAt.z - cam.currentPos.z); let d = m.miniRot - (a - Math.PI); d = Math.atan2(Math.sin(d), Math.cos(d)); return { d, h: __city.controllerManager.getActiveEntity().heading }; });
      await shot(`${SHOTS}/minimap-${tag}-turning.png`);
      await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW');
      ok(Math.abs(turn.d) < 0.35, `while turning the radar follows the camera (off by ${turn.d.toFixed(3)} rad between frames)`);

      // 5. water and freeways in the radar's ground layers (drawn through the same view code)
      const ground = await p.evaluate(async () => {
        const { FREEWAYS } = await import('/js/freeway-data.js');
        const map = __city.map;
        const probe = (x, z) => {
          const c = document.createElement('canvas'); c.width = c.height = 64;
          const g = c.getContext('2d'); g.fillStyle = '#0a1118'; g.fillRect(0, 0, 64, 64);
          const s = 0.32;
          const v = { cx: x, cz: z, s, w: 64, h: 64, dpr: 1, minX: x - 100, maxX: x + 100, minZ: z - 100, maxZ: z + 100,
            world(ctx) { ctx.setTransform(s, 0, 0, s, 32 - x * s, 32 - z * s); }, screen() {}, toX: (q) => (q - x) * s, toY: (q) => (q - z) * s, sees: (bb) => bb && bb.maxX >= x - 100 && bb.minX <= x + 100 && bb.maxZ >= z - 100 && bb.minZ <= z + 100 };
          map.drawWorld(g, v, true);
          const d = g.getImageData(32, 32, 1, 1).data; return [d[0], d[1], d[2]];
        };
        const elevated = FREEWAYS.ways.filter((w) => /CityLink|West Gate Freeway/.test(w[0])).map((w) => { const f = w[4]; const i = 4 * Math.floor(f.length / 8); return { x: f[i], z: f[i + 1], h: f[i + 2], cov: f[i + 3] }; }).filter((q) => q.h > 4 && !q.cov);
        // a spot in the Yarra by Southbank: the middle of the water across x = -250 (melbourne-config.js inWater)
        const m = await import('/js/melbourne-config.js');
        const wet = [];
        for (let z = 250; z < 650; z += 2) if (m.inWater(-250, z)) wet.push(z);
        const yz = wet.length ? wet[wet.length >> 1] : 450;
        return { yz, yarra: probe(-250, yz), bay: probe(-3000, 4200), freeways: elevated.slice(0, 6).map((q) => probe(q.x, q.z)) };
      });
      log('ground', JSON.stringify(ground));
      const water = [10, 17, 24];
      const near = (a, bb, t) => a.every((v, i) => Math.abs(v - bb[i]) <= t);
      ok(near(ground.yarra, water, 6), 'the Yarra at Southbank is water on the map');
      ok(near(ground.bay, water, 6), 'Port Phillip Bay is water on the map');
      ok(ground.freeways.length > 2 && ground.freeways.every((c) => c[0] > 150 && c[0] > c[2] + 60), 'CityLink and the West Gate are drawn in freeway amber');

      // 6. blips
      const bl = await p.evaluate(() => {
        const m = __city.map, e = __city.controllerManager.getActiveEntity();
        const id = m.addBlip('t-snake', { x: e.position.x + 40, z: e.position.z, kind: 'rival', edge: true, icon: 'S' });
        const n1 = m.liveBlips().filter((b) => b.id === 't-snake').length;
        m.updateBlip(id, { x: e.position.x + 3000 });
        const moved = m.liveBlips().find((b) => b.id === 't-snake').x;
        const gone = m.removeBlip(id) && !m.liveBlips().some((b) => b.id === 't-snake');
        const sources = m.blipSources.size;
        return { n1, moved: moved - e.position.x, gone, sources };
      });
      ok(bl.n1 === 1 && Math.abs(bl.moved - 3000) < 1 && bl.gone, `addBlip / updateBlip / removeBlip ${JSON.stringify(bl)}`);
      ok(bl.sources >= 1, 'the police cars are a blip source');
      // the police: a unit on the chase (a stand-in car, still, 150 m off: wanted.js reads only these fields) shows as a blip
      const cops = await p.evaluate(() => {
        const e = __city.controllerManager.getActiveEntity().position, m = __city.map;
        m.addBlip('shot-snake', { x: e.x - 120, z: e.z - 60, kind: 'rival', edge: true, icon: 'S' });
        const fake = { active: true, parked: false, leaving: false, position: { x: e.x + 90, z: e.z + 120 }, update() {}, distance: () => 150, box: () => null, dismiss() {}, stop() {} };
        window.__fakeCop = { p: fake, n: 99 };
        __city.wanted.units.push(window.__fakeCop);
        const n = m.liveBlips().filter((b) => b.kind === 'police').length;
        __city.wanted.drop(window.__fakeCop); // (before the next frame: with no stars wanted.js would send it away)
        // for the picture: a police blip on the radar, one off it (on the rim) and a mission blip
        m.addBlip('shot-cop', { x: e.x + 90, z: e.z + 120, kind: 'police', edge: true });
        m.addBlip('shot-cop2', { x: e.x + 2000, z: e.z - 900, kind: 'police', edge: true });
        m.addBlip('shot-job', { x: e.x - 60, z: e.z + 150, kind: 'mission' });
        return n;
      });
      await p.waitForTimeout(2500);
      await shot(`${SHOTS}/minimap-${tag}-blips.png`);
      await p.evaluate(() => ['shot-cop', 'shot-cop2', 'shot-job'].forEach((id) => __city.map.removeBlip(id)));
      ok(cops === 1, `a police car on the chase shows as a police blip (${cops})`);
      await p.evaluate(() => __city.map.removeBlip('shot-snake'));
    }
    ok(errs.length === 0, `${tag}: no page errors ${JSON.stringify(errs.slice(0, 3))}`);
    await ctx.close();
  }
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

// Auto drive and "Step on it" held to the road: drives fixed routes with the simulation stepped directly (no rendering, so far
// faster than real time) and measures wheels on the footpath, bumps, stuck jumps and speed.
// Serve melbourne3d/'s parent (python3 -m http.server 8790 from the repo root), then: node tools/melbourne/test-auto-drive-lanes.cjs
//   URL=... overrides the page; ROUTES=cbd,long picks routes; MODES=auto,fast; OUT=file.json keeps the numbers and paths
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.URL || `http://localhost:${process.env.PORT || 8790}/melbourne3d/index.html?old`;
const ROUTES = {
  cbd: [[5, 250], [-700, -420]],
  long: [[-1500, 100], [900, -900]],
  cornerW: [[-1500, -250], [-2000, 150]], // past (-1770, 15)
  cornerS: [[-900, 500], [-1300, 950]], // past (-1140, 720)
  southbank: [[100, 700], [-900, 900]]
};
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 320, height: 200 } })).newPage();
  await p.addInitScript((seed) => { let s = seed; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }, +(process.env.SEED || 12345));
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`${BASE}?webgl&quality=potato&nogovern&nointro&nofilm&freeroam`, { timeout: 180000 });
  await p.waitForFunction(() => window.__city?.gameplay && window.__city.autoDrive && window.__city.knockdown, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  await p.evaluate(async () => {
    const C = __city, cm = C.controllerManager, ts = C.trafficSystem;
    C.renderer.setAnimationLoop(null);
    const cfg = await import('/melbourne3d/js/city-config.js');
    if (C.missions) Object.defineProperty(C.missions, 'plainDrive', { get: () => true, configurable: true });
    const old = cm._collisionListener;
    window.__hits = [];
    const hear = (e) => { old?.(e); const car = cm.entities.car; if (e.a === car || e.b === car) window.__hits.push({ kind: e.kind, speed: e.speed, x: e.x, z: e.z, what: e.b?.landmark || (e.b?.lamp ? 'lamp' : e.b?.kind || '') }); };
    cm.setCollisionListener(hear); ts.setCollisionListener?.(hear);
    let elapsed = 100;
    window.__tick = (dt) => {
      elapsed += dt;
      const cs = C.cameraSystem, ad = C.autoDrive;
      ad.preUpdate(dt); cm.update(dt, elapsed, cs.currentPos); ad.postUpdate(dt);
      cs.update(dt, elapsed); cs.camera.updateMatrixWorld();
      ts.update(dt, elapsed, cs.currentPos, cm.getActiveEntity(), cm.activeMode, cs.camera);
      C.highwayTraffic?.update(dt, cs.camera, cm.getActiveEntity(), cm.activeMode);
      C.knockdown.update(dt);
    };
    const onPath = (x, z, y) => {
      if (cm.layerHeight && cm.layerHeight(x, z, y) !== null) return false;
      const q = cfg.blockAt(x, z); if (!q) return false;
      return true; // (a block: raised footpath, island or lawn)
    };
    // the car's box against another box { x, z, yaw, halfL, halfW }
    const boxes = (a, o) => {
      const axes = [a.yaw, a.yaw + Math.PI / 2, o.yaw, o.yaw + Math.PI / 2];
      return axes.every((h) => { const ux = Math.sin(h), uz = Math.cos(h), ext = (q) => Math.abs(Math.cos(q.yaw - h)) * q.halfL + Math.abs(Math.sin(q.yaw - h)) * q.halfW; return Math.abs((o.x - a.x) * ux + (o.z - a.z) * uz) < ext(a) + ext(o); });
    };
    window.__run = (dt, secs, S) => {
      const car = cm.entities.car;
      for (let k = 0; k < secs / dt; k++) {
        const px = car.position.x, pz = car.position.z;
        window.__hits.length = 0;
        window.__tick(dt);
        if (!C.autoDrive.on) { S.done = true; return S; }
        const x = car.position.x, z = car.position.z, moved = Math.hypot(x - px, z - pz), h = car.heading, s = Math.sin(h), c = Math.cos(h);
        S.t += dt;
        if (moved > 4) { S.jumps.push([Math.round(px), Math.round(pz)]); continue; }
        S.dist += moved;
        const at = (l, w) => onPath(x + s * l + c * w, z + c * l - s * w, car.position.y);
        if ([[1.3, 0.78], [1.3, -0.78], [-1.3, 0.78], [-1.3, -0.78]].some(([l, w]) => at(l, w))) { S.wheelT += dt; if (S.where.length < 400 && k % 15 === 0) S.where.push([Math.round(x), Math.round(z)]); }
        if ([[2.18, 0.86], [2.18, -0.86], [-2.18, 0.86], [-2.18, -0.86]].some(([l, w]) => at(l, w))) S.cornerT += dt;
        const note = (cat, info) => { if (S.t - (S.last[cat] ?? -9) > 1.5) S.bumps[cat].push([Math.round(x), Math.round(z), info]); S.last[cat] = S.t; };
        const state = () => JSON.stringify(C.autoDrive.debug().why);
        for (const e of window.__hits) note(e.kind === 'vehicle' ? 'vehicle' : 'solid', `${e.what} ${e.speed.toFixed(1)} at ${Math.round(e.x - x)},${Math.round(e.z - z)} heading ${h.toFixed(1)} other ${(e.a === car ? e.b : e.a)?.yaw?.toFixed(1)}/${(e.a === car ? e.b : e.a)?.speed?.toFixed(1)} ${state()}`);
        const me = { x, z, yaw: h, halfL: 2.18, halfW: 0.86 };
        for (const v of [...ts.cars, ...(ts.buses || [])]) if (!v.driven && (v.edge || v.parked) && Math.abs(v.x - x) < 12 && Math.abs(v.z - z) < 12 && boxes(me, { x: v.x, z: v.z, yaw: v.yaw + (v.yawOffset || 0), halfL: v.halfL || v.half, halfW: v.halfWidth || 0.9 })) note('vehicle', `overlap ${car.speed.toFixed(1)}/${(v.speed || 0).toFixed(1)}`);
        for (const q of ts.peds) if (q.placed && !q.dead && Math.abs(q.x - x) < 4 && Math.abs(q.z - z) < 4) { const dx = q.x - x, dz = q.z - z; if (Math.abs(dx * s + dz * c) < 2.35 && Math.abs(dx * c - dz * s) < 1.05 && Math.abs(car.speed) > 1) note('person', car.speed.toFixed(1)); }
        if (k % 8 === 0) S.trace.push([+x.toFixed(1), +z.toFixed(1)]);
      }
      return S;
    };
  });
  const out = {};
  for (const mode of (process.env.MODES || 'auto,fast').split(',')) for (const name of (process.env.ROUTES || Object.keys(ROUTES).join(',')).split(',')) {
    const [from, to] = ROUTES[name];
    const ok = await p.evaluate(async ({ from, to, fast }) => {
      const C = __city; C.autoDrive.stop();
      if (C.controllerManager.activeMode !== 'car') C.controllerManager.setMode('car');
      C.teleportTo(from[0], from[1], 0);
      for (let i = 0; i < 90; i++) window.__tick(1 / 30);
      C.mapSystem.waypoint = { x: to[0], z: to[1], custom: true, name: 'test' };
      const r = C.autoDrive.start(fast);
      await new Promise((res) => setTimeout(res, 1200));
      return r && C.autoDrive.on;
    }, { from, to, fast: mode === 'fast' });
    if (!ok) { console.log(mode, name, 'did not start'); process.exitCode = 1; continue; }
    let S = { t: 0, dist: 0, wheelT: 0, cornerT: 0, jumps: [], bumps: { solid: [], vehicle: [], person: [] }, last: {}, where: [], trace: [], done: false };
    const wall = Date.now();
    while (!S.done && S.t < 600 && Date.now() - wall < 240000) S = await p.evaluate((S) => window.__run(1 / 30, 10, S), S);
    const end = await p.evaluate(() => { const c = __city.controllerManager.entities.car.position; return [c.x, c.z]; });
    S.short = Math.hypot(end[0] - to[0], end[1] - to[1]);
    out[`${mode} ${name}${out[`${mode} ${name}`] ? ' #' + Object.keys(out).length : ''}`] = S;
    console.log(`${mode.padEnd(4)} ${name.padEnd(9)} ${S.dist.toFixed(0).padStart(5)} m ${S.t.toFixed(0).padStart(4)} s ${(S.dist / S.t * 3.6).toFixed(1).padStart(5)} km/h  wheels on path ${(100 * S.wheelT / S.t).toFixed(1)}% (body ${(100 * S.cornerT / S.t).toFixed(1)}%)  solid ${S.bumps.solid.length} vehicle ${S.bumps.vehicle.length} person ${S.bumps.person.length} jumps ${S.jumps.length}  ${S.done ? 'arrived' : 'UNFINISHED'} ${S.short.toFixed(0)} m off${S.where.length ? '  e.g. ' + JSON.stringify(S.where.filter((_, i) => i % Math.ceil(S.where.length / 4) === 0)) : ''}`);
    if (process.env.VERBOSE) console.log('   ', JSON.stringify(S.bumps), 'jumps', JSON.stringify(S.jumps));
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out));
  for (const mode of ['auto', 'fast']) {
    const rs = Object.entries(out).filter(([k]) => k.startsWith(mode + ' ')).map(([, v]) => v);
    if (!rs.length) continue;
    const sum = (f) => rs.reduce((a, r) => a + f(r), 0), km = sum((r) => r.dist) / 1000, t = sum((r) => r.t);
    const path = 100 * sum((r) => r.wheelT) / t, solid = sum((r) => r.bumps.solid.length), veh = sum((r) => r.bumps.vehicle.length), ppl = sum((r) => r.bumps.person.length), jumps = sum((r) => r.jumps.length);
    console.log(`TOTAL ${mode}: ${km.toFixed(2)} km ${t.toFixed(0)} s ${(km / t * 3600).toFixed(1)} km/h; wheels on path ${path.toFixed(2)}%; solid ${solid}, vehicle ${veh} (${(veh / km).toFixed(2)}/km), person ${ppl}, jumps ${jumps}`);
    const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', mode, w); if (!c) process.exitCode = 1; };
    ok(path < 1, 'wheels on the footpath under 1% of the time');
    ok(solid === 0, 'no building or pole hits');
    ok(veh <= Math.max(1, km / 3), 'at most 1 vehicle bump per 3 km');
    ok(ppl === 0, 'nobody run into');
    ok(jumps === 0, 'no stuck jumps');
    ok(rs.every((r) => r.done && r.short < 120), 'every route arrives');
  }
  if (errs.length) { console.log('FAIL page errors', errs.slice(0, 3)); process.exitCode = 1; }
  await b.close();
})();

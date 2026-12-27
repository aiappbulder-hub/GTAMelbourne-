// tools/melbourne/test-crossing-crowd.cjs: people bunch at the signals' kerbs on a red, none waits on the road, they
// don't stand in each other, and they cross together on the WALK (js/crossing-crowd.js). The crowd is stepped with its
// own clock inside the page (software rendering is too slow to watch a signal cycle). Serve the repo root on 8765 (PORT).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`, { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 130000 });
  const r = await p.evaluate(async () => {
    const C = await import('/melbourne3d/js/city-config.js');
    const T = __city.trafficSystem, peds = T.peds, bunch = peds.crossing;
    const focus = { x: 228 - 30, y: 0, z: -221 - 6 }; // beside Russell St and Bourke St
    const cam = __city.cameraSystem.camera;
    cam.position.set(focus.x, 3, focus.z); cam.lookAt(228, 2, -221); cam.updateMatrixWorld();
    const s = (q) => (q.dir > 0 ? q.t : q.len - q.t);
    const dt = 0.05;
    let time = 1000, onRoad = 0, pairs = 0, close = 0, bad = 0, maxBunch = 0, maxEnd = 0, sets = 0, went = 0, ms = 0, steps = 0;
    const waitingAt = [[], []];
    const was = [false, false];
    let pending = null;
    let stoodOnGreen = 0;
    const cars = () => { const a = (T.cars || []).filter((c) => c.edge && !c.parked && !c.driven); return [a.filter((c) => Math.abs(c.speed) > 1).length, a.length]; };
    // the same streets first with no bunches, to compare how the cars get on
    const flow = { off: [0, 0], on: [0, 0] };
    bunch.enabled = false;
    for (let i = 0; i < 180 / dt; i++) {
      time += dt; T.update(dt, time, focus, null, 'person', cam);
      if (i % 20 === 0 && i * dt > 30) { const [m, n] = cars(); flow.off[0] += m; flow.off[1] += n; }
    }
    bunch.enabled = true;
    const began = time;
    for (let i = 0; i < 200 / dt; i++) {
      time += dt;
      const t0 = performance.now();
      T.update(dt, time, focus, null, 'person', cam);
      ms += performance.now() - t0; steps++;
      const walk = [C.walkSignal(time, false), C.walkSignal(time, true)];
      // [0]: crosswalk sides 0/1 go with aveWalk, [1]: sides 2/3 with stWalk
      for (const k of [0, 1]) {
        const on = C.walkSignal(time, k === 0 ? true : false);
        if (on && !was[k] && time > began + 70) {
          const group = peds.filter((q) => q.wait && !q.wait.crossing && (q.wait.end.side >= 2 ? 1 : 0) === k && q.v < 0.3 && Math.abs(s(q) - q.wait.s) < 0.5);
          if (group.length) pending = (pending || []).concat({ at: time + 6, group });
        }
        was[k] = on;
      }
      for (const e of pending || []) {
        if (e.done || time < e.at) continue;
        e.done = true; sets += e.group.length; went += e.group.filter((q) => !q.wait || s(q) > 2.05).length;
      }
      if (i % 20) continue; // once a second
      if (i * dt > 30) { const [m, n] = cars(); flow.on[0] += m; flow.on[1] += n; }
      for (const q of peds) {
        if (!q.placed || q.dead || !q.node || q.v > 0.05 || s(q) <= 2.1 || s(q) >= q.len - 2.1) continue;
        if (!C.walkSignal(time, q.side < 2)) stoodOnGreen++; // (standing on the road with the traffic's light)
      }
      const members = peds.filter((q) => q.placed && q.wait);
      maxBunch = Math.max(maxBunch, members.length);
      for (const n of bunch.busy) for (const e of bunch.ends(n)) maxEnd = Math.max(maxEnd, e.have);
      for (const q of peds) {
        if (!q.placed || q.dead || !q.node) continue;
        if (q.waiting && s(q) > 2.0 && s(q) < q.len - 2.0) onRoad++;
      }
      for (const q of members) {
        if (s(q) > q.len - 2 || (q.wait.crossing === false && s(q) > 2)) bad++;
        for (const o of peds) {
          if (o === q || !o.placed) continue;
          const d = Math.hypot(o.x - q.x, o.z - q.z);
          if (!o.wait || o.index > q.index) { pairs++; if (d < 0.35) close++; }
        }
      }
      if (i % 200 === 0) waitingAt[0].push(members.length);
    }
    return { stoodOnGreen, flow: { off: flow.off[0] / flow.off[1], on: flow.on[0] / flow.on[1], cars: flow.on[1] }, onRoad, bad, pairs, close, perMember: close / Math.max(1, waitingAt[0].reduce((a, c) => a + c, 0) * 10), maxBunch, maxEnd, sets, went, series: waitingAt[0], updateMs: ms / steps, bunchMs: bunch.stats.ms / bunch.stats.updates, placed: peds.filter((q) => q.placed).length };
  });
  console.log(JSON.stringify(r));
  ok(r.maxBunch >= 5 && r.maxEnd >= 2 && r.maxEnd <= 5, `people gather at the kerbs (${r.maxBunch} at once, ${r.maxEnd} at one kerb)`);
  ok(r.onRoad === 0 && r.bad === 0, `nobody waits on the roadway (${r.onRoad}, ${r.bad})`);
  ok(r.perMember < 0.05, `few stand or walk into each other (${r.close} close samples, ${(r.perMember * 100).toFixed(1)}%)`);
  ok(r.sets >= 5 && r.went / r.sets > 0.8, `they cross on the WALK (${r.went} of ${r.sets})`);
  ok(r.stoodOnGreen <= 3, `nobody stands about on the road against the traffic's light (${r.stoodOnGreen} person-seconds)`);
  ok(r.flow.on > r.flow.off * 0.75, `cars still flow (moving: ${(r.flow.off * 100).toFixed(0)}% without bunches, ${(r.flow.on * 100).toFixed(0)}% with)`);
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 2)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

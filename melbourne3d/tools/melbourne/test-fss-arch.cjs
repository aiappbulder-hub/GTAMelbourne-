// tools/melbourne/test-fss-arch.cjs: walks the player, with the real controller, up the steps of Flinders Street Station,
// through the arch under the clocks, about the hall (js/flinders-concourse.js), out by the Flinders St door, back in, and
// down the passage on to the platform; then back out through the arch. Every step's feet are compared with the surface
// drawn under them. Also: the walls hold, a car can't drive in, the camera stays out of the walls, nothing shows through.
// Serve the repo root (PORT, default 8765), then: node tools/melbourne/test-fss-arch.cjs [folder for pictures]
const { chromium } = require('playwright');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 480000 });
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    const THREE = await import('three/webgpu'), { buildGroundIndex } = await import('/melbourne3d/js/ground-index.js'), S = __city.scene, meshes = [];
    for (const n of ['MelbourneCityGrid', 'StationPlatforms', 'FlindersConcourse', 'FlindersStreetStation']) S.getObjectByName(n)?.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.material?.transparent || /people|sign/.test(o.name) || o.parent?.name === 'FSS_LOD1') return;
      const a = o.geometry.attributes.position; let g = o;
      if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array)) { // (the station's packed model)
        const q = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) q.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
        const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(q, 3)); G.setIndex(o.geometry.index); o.updateWorldMatrix(true, false);
        g = new THREE.Mesh(G, o.material); g.matrixWorld.copy(o.matrixWorld);
      }
      meshes.push(g);
    });
    const hit = buildGroundIndex(S, { x0: -300, x1: 40, z0: 200, z1: 360 }, meshes);
    window.__walk = (pts, run = false) => { // the controller itself, a thirtieth of a second at a time
      const cm = __city.controllerManager, q = cm.entities.person, out = { off: [], jumps: 0, path: [], stuck: null };
      for (const [x, z] of pts) {
        let n = 0;
        for (; n < 900; n++) {
          const dx = x - q.position.x, dz = z - q.position.z; if (Math.hypot(dx, dz) < 0.35) break;
          cm.cameraYaw = Math.atan2(dx, dz); cm.keys.forward = true; cm.keys.sprint = run; const y0 = q.position.y;
          cm.update(1 / 30, 1, null);
          if (Math.abs(q.position.y - y0) > 0.3) out.jumps++;
          const g = hit(q.position.x, q.position.z, -5, q.position.y + 0.6), d = q.position.y - g;
          if (Math.abs(d) > 0.13) out.off.push([+q.position.x.toFixed(1), +q.position.z.toFixed(1), +q.position.y.toFixed(2), +d.toFixed(2)]);
        }
        cm.keys.forward = false; cm.keys.sprint = false;
        out.path.push([+q.position.x.toFixed(1), +q.position.y.toFixed(2), +q.position.z.toFixed(1)]);
        if (n >= 900) { out.stuck = [x, z]; break; }
      }
      for (let i = 0; i < 10; i++) cm.update(1 / 30, 1, null);
      return out;
    };
    window.__put = (x, z, h = 0) => { __city.controllerManager.setMode('person'); __city.teleportTo(x, z, h); __city.selectCamera('chase'); };
  });
  const F = await p.evaluate(() => __city.concourse.floor);
  const shot = async (name) => { if (!process.argv[2]) return; await p.waitForTimeout(6000); await p.screenshot({ path: `${process.argv[2]}/${name}.jpg`, type: 'jpeg', quality: 85 }); log('picture', name); };
  const cam = () => p.evaluate(() => { const c = __city.cameraSystem.camera.position; return __city.concourse.open(c.x, c.y, c.z); });
  const leg = async (what, pts, y, pic, run) => {
    const r = await p.evaluate(({ pts, run }) => __walk(pts, run), { pts, run });
    log(what, JSON.stringify(r.path), 'feet off', r.off.length, JSON.stringify(r.off.slice(0, 4)));
    ok(!r.stuck, what + (r.stuck ? ': stuck short of ' + r.stuck + ' at ' + r.path[r.path.length - 1] : ''));
    ok(r.off.length <= 3 && r.jumps === 0, what + ': feet on the steps and the floor all the way');
    if (y !== null) ok(Math.abs(r.path[r.path.length - 1][1] - y) < 0.1, what + ': ends at the right height');
    if (pic) await shot(pic); if (pic) { await p.waitForTimeout(1500); ok(await cam(), what + ': the camera is not in a wall'); }
  };
  await p.evaluate(() => __put(-20.5, 247.5, -2.4));
  await p.waitForTimeout(3000); await shot('1-street');
  await leg('up the steps', [[-26.6, 253.6]], null, '2-steps');
  await leg('through the arch', [[-30.6, 257.7]], F, '3-arch');
  await leg('into the hall', [[-38, 262.5]], F, '4-hall');
  await leg('through a ticket gate', [[-50, 264.65], [-58.5, 264.65]], F, '5-gates');
  await leg('back to the Flinders St door', [[-50.5, 264.65], [-51.6, 256]], F, null);
  await leg('out on to Flinders St', [[-51.6, 248.2]], null, '6-flinders-st');
  await leg('in again', [[-51.6, 256], [-50.5, 264.65], [-58.5, 264.65]], F, null);
  await leg('down the passage to the platform', [[-59, 277.8], [-67, 277.8], [-76, 279.8]], null, '7-platform');
  await leg('back, running, and out through the arch', [[-67, 277.8], [-59, 277.8], [-58.5, 264.65], [-50, 264.65], [-38, 262.5], [-30.2, 257.3], [-22, 249]], null, '8-out', true);
  // walls hold: straight at each from the hall
  const held = await p.evaluate(() => { const cm = __city.controllerManager, q = cm.entities.person, out = []; for (const [x, z, h] of [[-30, 268, Math.PI / 2], [-44, 276, 0], [-58.5, 270, -Math.PI / 2], [-58.5, 254, Math.PI], [-40, 254, Math.PI], [-26, 266, Math.PI * 0.75]]) { __put(x, z, h); for (let i = 0; i < 90; i++) { cm.cameraYaw = h; cm.keys.forward = true; cm.update(1 / 30, 1, null); } cm.keys.forward = false; const [, o] = __city.concourse.plan.so(q.position.x, q.position.z); out.push(q.position.x > -61.6 && q.position.x < -23.3 && q.position.z > 250.3 && q.position.z < 279.7 && o < -0.8 && Math.abs(q.position.y - __city.concourse.floor) < 0.05); } return out; });
  ok(held.every(Boolean), 'the walls hold from inside ' + JSON.stringify(held));
  const car = await p.evaluate(() => { const cm = __city.controllerManager; cm.setMode('car'); __city.teleportTo(-18, 245, 0); const c = cm.entities.car; c.heading = Math.atan2(-0.705, 0.71); for (let i = 0; i < 120; i++) { c.speed = Math.max(c.speed, 8); cm.keys.forward = true; cm.update(1 / 30, 1, null); } cm.keys.forward = false; const o = __city.concourse.plan.so(c.position.x, c.position.z)[1]; cm.setMode('person'); return +o.toFixed(1); });
  ok(car > 2, 'a car stops at the steps (' + car + ' m out)');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 4)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

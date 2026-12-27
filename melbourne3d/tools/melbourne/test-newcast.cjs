// tools/melbourne/test-newcast.cjs: the new cast (tools/people/restyle.py) beside the one they replace, in the game on Low, in the
// same light: standing near and at 4 m, walking, talking, sitting and holding a cup. Serve the repo root on PORT (python3 -m
// http.server). PORT=, OUT=/dir, WHO=Female_Adult_04,New_Female_Tess (old,new)
const { chromium } = require('playwright');
const OUT = process.env.OUT || '/tmp';
const [OLD, NEW] = (process.env.WHO || 'Female_Adult_04,New_Female_Tess').split(',');
const URL_ = `http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?old&webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (/could not load|no ".*" clip/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto(URL_);
  await p.waitForFunction(() => window.__city?.cast?.ready && window.__city.missions && document.getElementById('loading-overlay')?.classList.contains('hidden') !== false, null, { timeout: 420000, polling: 500 });
  await p.addStyleTag({ content: 'body * { visibility: hidden !important } canvas { visibility: visible !important }' });
  await p.evaluate(async ([OLD, NEW]) => {
    const THREE = await import('three/webgpu');
    const C = window.__city, cast = C.cast, S = C.missions.staging, me = C.controllerManager.getActiveEntity().position;
    let spot = null;
    for (let r = 4; r < 80 && !spot; r += 2) for (let a = 0; a < 6.28 && !spot; a += .5) {
      const x = me.x + Math.sin(a) * r, z = me.z + Math.cos(a) * r, s = S.around(x, z, 8);
      let ok = true;
      for (let u = -2; u <= 2 && ok; u++) for (let v = -1; v <= 5 && ok; v++) ok = s.clear(x + u * .8, z + v, .2);
      if (ok) spot = { x, z };
    }
    spot ||= { x: me.x, z: me.z + 6 };
    const y = C.controllerManager.getGroundHeight(spot.x, spot.z, 'person');
    C.teleportTo(spot.x - 14, spot.z - 14, 0);
    const T = window.__T = { mode: 'stand', t0: performance.now(), cam: [4, 1.1, .9] };
    const cup = () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.04, .033, .11, 10), new THREE.MeshStandardMaterial({ color: 0xd8d4c8 })); C.scene.add(m); return m; };
    const cups = [cup(), cup()];
    const cs = C.cameraSystem, up = cs.update.bind(cs);
    cs.update = (...a) => { up(...a); const [d, h, look] = T.cam, face = d < 1; cs.camera.position.set(spot.x + (T.side || 0), y + h, spot.z + d); cs.camera.lookAt(spot.x + (face ? T.side : 0), y + look, spot.z); cs.camera.fov = 40; cs.camera.updateProjectionMatrix(); cs.camera.updateMatrixWorld(); };
    const tick = () => {
      const t = (performance.now() - T.t0) / 1000;
      [OLD, NEW].forEach((id, i) => {
        const x = spot.x + (i ? .5 : -.5), pose = { x, y, z: spot.z, heading: 0 };
        let anim = T.mode === 'talk' ? 'talk' : T.mode === 'sit' ? 'sit' : 'idle';
        if (T.mode === 'walk') { pose.z = spot.z - 1 + ((t * 1.3) % 3); pose.speed = 1.3; }
        cups[i].visible = false;
        if (T.mode === 'hold') {
          pose.reach = [{ x: x - .2, y: y + 1.12, z: spot.z + .28, w: 1, left: false, f: new THREE.Vector3(.25, .1, 1).normalize(), p: new THREE.Vector3(1, 0, -.2).normalize(), grip: 'fist' }];
        }
        cast.setActor('cmp' + i, id, pose, anim);
        cast.setHand('cmp' + i, 'right', T.mode === 'hold' ? 'cup' : null, { prop: T.mode === 'hold' ? cups[i] : null });
      });
      requestAnimationFrame(tick);
    };
    tick();
  }, [OLD, NEW]);
  await p.waitForFunction(() => window.__city.cast.actor('cmp0') && window.__city.cast.actor('cmp1'), null, { timeout: 200000, polling: 500 });
  const shots = [['stand4', 'stand', [4, 1.25, .9]], ['near', 'stand', [2, 1.45, 1.25]], ['faceOld', 'stand', [.85, 1.68, 1.6], -.5], ['faceNew', 'stand', [.85, 1.68, 1.6], .5], ['walkA', 'walk', [4.2, 1.2, .9]], ['walkB', 'walk', [4.2, 1.2, .9]], ['talk', 'talk', [2.3, 1.45, 1.2]], ['sit', 'sit', [3, 1.2, .7]], ['hold', 'hold', [1.9, 1.35, 1.1]], ['holdside', 'hold', [1.3, 1.4, 1.1], 1.3], ['back', 'stand', [-2.6, 1.4, 1.1]]];
  for (const [name, mode, cam, side] of shots) {
    await p.evaluate(([m, c, s]) => { const T = window.__T; T.mode = m; T.cam = c; T.side = s; T.t0 = performance.now(); }, [mode, cam, side || 0]);
    await p.waitForTimeout(name === 'walkB' ? 2600 : 4000);
    await p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 82, timeout: 120000 }).catch((e) => console.log('no shot', name, e.message.slice(0, 80)));
    console.log('shot', name);
  }
  console.log('errors', JSON.stringify(errs));
  if (errs.length) process.exitCode = 1;
  await b.close();
})();

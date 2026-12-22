// tools/melbourne/test-kill.cjs: a player with a mouse can put people down. Captures the mouse, turns the view on to the drawn body
// of a hostile (its own bones on screen, not its numbers) and clicks until he drops: over the shoulder, down the sights and in
// first person, near and far; then a pedestrian. Serve the repo root on 8765. OUT=/dir for screenshots.
const { chromium } = require('playwright'); const OUT = process.env.OUT || '/tmp';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 480, height: 280 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(240, 140)?.tagName === 'CANVAS', null, { timeout: 300000 });
  await p.evaluate(() => { __city.controllerManager.setMode('person'); __city.teleportTo(-242, -221, 0); }); await p.waitForTimeout(2500);
  await p.mouse.move(240, 140); await p.mouse.down(); await p.mouse.up(); await p.waitForFunction(() => __city.gameplay.gun.locked, null, { timeout: 20000 }).catch(() => {});
  ok(await p.evaluate(() => __city.gameplay.gun.locked), 'the mouse is captured');
  await p.evaluate(() => {
    window.step = (n) => { const g = __city.gameplay, cs = __city.cameraSystem; for (let i = 0; i < n; i++) { g.preUpdate(1 / 60); __city.controllerManager.update(1 / 60, 0, cs.currentPos); __city.cast.posePlayer(1 / 60); g.update(1 / 60); cs.update(1 / 60, 0); g.postCamera(1 / 60); } };
    // the mouse, moved until the crosshair is on the point
    window.look = (P) => { for (let i = 0; i < 6; i++) { const q = P(), c = __city.cameraSystem.camera.position, s = __city.gameplay.state, k = __city.gameplay.aimSens; const y = Math.atan2(q.x - c.x, q.z - c.z), t = Math.atan2(q.y - c.y, Math.hypot(q.x - c.x, q.z - c.z)); const d = Math.atan2(Math.sin(s.aimYaw - y), Math.cos(s.aimYaw - y)); window.dispatchEvent(new MouseEvent('mousemove', { movementX: d / k, movementY: (s.aimPitch - t) / k })); step(2); } };
  });
  for (const c of [{ w: 0, d: 8 }, { w: 0, d: 25, ads: 1 }, { w: 3, d: 15 }, { w: 3, d: 40, ads: 1 }, { w: 1, d: 10 }, { w: 2, d: 6 }, { w: 4, d: 60, ads: 1 }, { w: 0, d: 10, fp: 1 }, { w: 3, d: 25, fp: 1, ads: 1 }]) {
    const r = await p.evaluate(async (c) => {
      const g = __city.gameplay, e = __city.controllerManager.entities.person, C = g.combat; C.clear(); g.health = 1e6;
      if (g.state.firstPerson !== !!c.fp) g.toggleFirstPerson();
      e.position.x = -242; e.position.z = -221; e.speed = 0; g.selectSlot(c.w); g.gun.setHeading(0, 0); g.gun.held.key = !!c.ads; step(40);
      const m = C.spawn({ x: -242, z: -221 + c.d, weapon: 'pistol', heading: Math.PI, sight: 0.1 });
      for (let i = 0; i < 40 && !m.visible; i++) { step(2); await new Promise((r) => setTimeout(r, 150)); }
      const a = __city.cast.actor(m.key) || null; let bone = null; a?.group.traverse((o) => { if (o.isBone && /Spine2$|Spine1$|spine_0[23]$|Bip01_Spine2$/.test(o.name)) bone = o; });
      const V = e.position.constructor, chest = () => { if (bone) { bone.updateWorldMatrix(true, false); return bone.getWorldPosition(new V()); } return { x: m.x, y: m.y + 1.2, z: m.z }; };
      const hp0 = m.hp, log = []; let clicks = 0;
      for (; clicks < 14 && !m.dead; clicks++) {
        look(chest);
        const was = m.hp, canvas = document.querySelector('canvas'), sh = g.state.lastShot;
        canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons: 1 })); step(1); canvas.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
        const s = g.state.lastShot; log.push(s === sh ? 'noshot' : s.kind + ':' + (s.part || '') + ':' + (was - m.hp).toFixed(0)); step(c.w === 4 ? 90 : c.w === 2 ? 60 : 24); if (g.state.reloading > 0) step(200);
      }
      return { bone: bone?.name, chestY: +(chest().y - m.y).toFixed(2), off: [+(chest().x - m.x).toFixed(2), +(chest().z - m.z).toFixed(2)], hp0, dead: m.dead, clicks, log };
    }, c);
    console.log(JSON.stringify(c), JSON.stringify(r)); ok(r.dead && r.clicks <= 7, `weapon ${c.w} at ${c.d} m${c.ads ? ', aimed' : ''}${c.fp ? ', first person' : ''}: down in ${r.clicks}`);
  }
  await p.evaluate(() => { __city.gameplay.gun.held.key = false; step(10); });
  await p.screenshot({ path: OUT + '/kill.png' });
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

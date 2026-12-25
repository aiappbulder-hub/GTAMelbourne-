// Page side of film.cjs: the director and the shot list. A shot: { dur (s), time, at: [x, z, heading] (the player), mode,
// pre (settle frames), setup(S), cam(t, S) -> [eye, look, fov], tick(t, S, dt) }. tick runs after the game has moved
// everything and before it draws, so it wins.
(() => {
const C = window.__city, cm = C.controllerManager, cs = C.cameraSystem, cam = cs.camera;
const lerp = (a, b, k) => a + (b - a) * k, ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
const gy = (x, z) => cm.getGroundHeight(x, z, 'car') ?? 0;
let cur = null, t = 0, dt = 1 / 24, S = null;
const orig = C.rooPlayer.applyCamera;
C.rooPlayer.applyCamera = () => {
  orig?.();
  if (!cur) return;
  if (C.renderer.getPixelRatio() !== 1) C.renderer.setPixelRatio(1); // (the game drops its resolution on slow frames)
  cur.tick?.(t, S, dt);
  const c = cur.cam(t, S, t / cur.dur);
  if (!c) return;
  const [eye, look, fov] = c;
  cam.position.set(...eye); cam.up.set(0, 1, 0); cam.lookAt(...look);
  if (cam.fov !== (fov || 50)) { cam.fov = fov || 50; cam.updateProjectionMatrix(); }
  cam.updateMatrixWorld(true);
  cs.currentPos.set(...eye); cs.currentLookAt.set(...look); cs.initialized = true;
};
const raf = () => new Promise((r) => requestAnimationFrame(r));
window.__film = async (name, full) => {
  const shot = window.SHOTS[name];
  if (!shot) return 'no such shot';
  cur = null; window.__fixedDt = 0.001;
  document.querySelector(`[data-time="${shot.time || 'golden'}"]`)?.click();
  C.selectMode(shot.mode || 'person');
  if (shot.at) C.teleportTo(shot.at[0], shot.at[1], shot.at[2] || 0);
  S = { C, cm, gy };
  if (shot.setup) await shot.setup(S);
  // settle: the camera at the shot's first frame, time all but stopped for tick (t = 0)
  cur = shot; t = 0; dt = 1 / 24;
  for (let i = 0; i < (shot.pre ?? 30); i++) { window.__fixedDt = shot.preDt || 0.03; await raf(); }
  if (shot.start) await shot.start(S);
  const fps = full ? 24 : 20, n = Math.round(shot.dur * fps), keep = full ? null : shot.stills ? shot.stills.map((k) => Math.round(k * (n - 1))) : [0, n >> 1, n - 1], wait = [];
  dt = 1 / fps; t = 0; window.__fixedDt = dt;
  await new Promise((done) => {
    let i = -1;
    const go = () => {
      // (the game's own frame callback has run before this one: the canvas holds frame i)
      if (i >= 0 && (full || keep.includes(i))) wait.push(window.saveFrame(name, full ? i : keep.indexOf(i), C.renderer.domElement.toDataURL('image/jpeg', 0.92)));
      if (++i >= n) return done();
      t = i / fps;
      requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  });
  await Promise.all(wait);
  window.__fixedDt = 0.001; shot.end?.(S); cur = null;
  return 'done ' + n;
};
// ---- shots -----------------------------------------------------------------------------------------------------------
// put a player vehicle (controllers' entity) somewhere, mesh and all; slip: how far the nose is off its line (a drift)
const put = (e, x, z, h, y = gy(x, z), pitch = 0, roll = 0) => {
  e.position.set(x, y, z); e.heading = h; e.speed = 0; if ('verticalSpeed' in e) e.verticalSpeed = 0;
  e.mesh.position.set(x, y, z); e.mesh.rotation.set(pitch, h, roll, 'YXZ'); e.mesh.updateMatrixWorld(true);
};
const car = () => cm.entities.car;
const mustang = async (x, z, h) => { C.selectMode('car'); C.teleportTo(x, z, h); C.gameplay.cycleCar('skyline-mustang'); for (let i = 0; i < 400 && !/Mustang/i.test(car().label); i++) await raf(); };
// (turn a car about its drift: the nose yawed into the corner)
const smoke = (x, y, z, big = 1.1) => C.gameplay.carFire.cfx.fx.puff(x, y, z, big, 0.06, 1.1);
const cruiser = async () => { const root = (await import('./js/rcc-police.js')).buildPoliceCruiser().root; C.scene.add(root); C.police.dress({ root }); return root; };
const path = (a, b, look, look2, fov) => (t, S, k) => [mix(a, b, ease(k) * 0.5 + k * 0.5), mix(look, look2 || look, k), fov];
window.SHOTS = {
  drone: { dur: 3, time: 'golden', at: [700, 300], cam: path([900, 75, 640], [620, 105, 560], [-350, 55, 120], [-350, 70, 120], 46) },
  flinders: { dur: 1.5, at: [40, 225], cam: path([44, 7, 208], [30, 6, 214], [-22, 13, 262], null, 52) },
  yj: { dur: 1.5, at: [30, 250], cam: (t, S, k) => { const h = gy(18, 247); return [mix([22, h + 2.6, 250], [14, h + 2.8, 244], k), [-26, h + 7, 218], 52]; } },
  beach: { dur: 3, time: 'golden', setup: async (S) => { C.selectMode('person'); const c = C.beach.centre; C.teleportTo(c.x + 30, c.z, 0); for (let i = 0; i < 80; i++) await raf(); S.ok = true; },
    cam: (t, S, k) => { if (!S.ok) return null; const B = C.beach, L = B.LEN, a = B.P(L * lerp(0.66, 0.62, k), 3), b = B.P(L * 0.5, 14), h = Math.max(0, gy(a.x, a.z)); return [[a.x, h + lerp(3.6, 3, k), a.z], [b.x, 0.8, b.z], 46]; } },
  beach2: { dur: 3, time: 'golden', setup: async (S) => { C.selectMode('person'); const c = C.beach.centre; C.teleportTo(c.x + 30, c.z, 0); for (let i = 0; i < 80; i++) await raf(); S.ok = true; },
    cam: (t, S, k) => { if (!S.ok) return null; const B = C.beach, L = B.LEN, a = B.P(L * lerp(0.36, 0.4, k), 4), b = B.P(L * 0.52, 16), h = Math.max(0, gy(a.x, a.z)); return [[a.x, h + lerp(3.6, 3, k), a.z], [b.x, 0.8, b.z], 46]; } },
  littleg: { dur: 5, at: [-2168, 500], pre: 40,
    setup: async (S) => { await C.westgate.prepare(); S.line = "Look at this traffic. Who are all these people? Don't they have homes?";
      const L = await import('./js/lipsync.js'), ac = new OfflineAudioContext(1, 1, 48000), buf = await ac.decodeAudioData(await (await fetch('../assets/audio/dialogue/little-g/little_g_014.mp3')).arrayBuffer());
      S.clock = -1; S.U = L.createUtterance(S.line, 'Little G', buf.duration, () => S.clock).recording(L.analyse(buf.getChannelData(0), buf.sampleRate), () => S.clock);
      const set = C.cast.setUtterance; S.unset = () => { C.cast.setUtterance = set; }; C.cast.setUtterance = (u, from) => set.call(C.cast, S.U, from); },
    start: (S) => { const r = C.scene.getObjectByName('WestgateScene'); r.traverse((m) => { if (m.isMesh && m.geometry.type === 'CapsuleGeometry') { if (m.isInstancedMesh) m.visible = false; else m.parent.visible = false; } if (m.isInstancedMesh && m.count === 520) m.visible = false; }); },
    tick: (t, S, dt) => { S.clock = t - 0.12; const wide = t < 1.1; C.westgate.camera(wide ? 0 : 2, ['Little G', S.line], dt); C.cast.setHand?.('cut_Little G', 'right', null);
      const r = C.scene.getObjectByName('WestgateScene'); r.traverse((m) => { if (m.isMesh && m.geometry.type === 'CapsuleGeometry' && !m.isInstancedMesh) m.parent.visible = false; }); },
    pretick: true, cam: () => null, end: (S) => { S.unset(); C.westgate.end(); } },
  drift: { dur: 1.5, time: 'golden', setup: async () => { await mustang(-5, 60, Math.PI); },
    tick: (t, S) => { const k = t / 1.5, R = 13, cx = -5 + R, cz = 9 + R; // round the corner, Swanston into Collins
      const a = lerp(-0.05, 1.45, k), x = cx - R * Math.cos(a), z = cz - R * Math.sin(a), h = Math.PI - a, slip = 0.65 * Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.8);
      put(car(), x, z, h - slip); const s = Math.sin(h - slip), c = Math.cos(h - slip);
      for (const w of [-0.85, 0.85]) smoke(x - s * 1.8 + c * w, gy(x, z) + 0.25, z - c * 1.8 - s * w); S.p = [x, z]; },
    cam: (t, S) => { const x = S.p?.[0] ?? -5, z = S.p?.[1] ?? 25; return [[9, gy(9, 3) + 1.3, 3], [x, gy(x, z) + 0.7, z], 46]; } },
  police: { dur: 1.5, time: 'twilight', setup: async (S) => { await mustang(-150, 9, Math.PI / 2); for (let i = 0; i < 60; i++) await raf(); S.cops = [await cruiser(), await cruiser()]; C.wanted?.setStars(3); },
    tick: (t, S) => { const x = -185 + t * 26; put(car(), x, 9 + Math.sin(t * 2.5) * 0.8, Math.PI / 2 - Math.cos(t * 2.5) * 0.07);
      S.cops.forEach((r, i) => { const d = [7.5, 11.5][i], z = 9 + [-2.7, 2.5][i] + Math.sin(t * 2.5 - i - 1) * 0.4; r.position.set(x - d, gy(x - d, z), z); r.rotation.set(0, Math.PI / 2, 0); r.visible = true; }); S.x = x; },
    cam: (t, S) => { const x = S.x ?? -185; return [[x + 7.5, gy(x + 7.5, 10) + 1.9, 10.2], [x - 6, gy(x - 6, 9) + 0.7, 9], 52]; }, end: (S) => { S.cops.forEach((r) => C.scene.remove(r)); C.wanted?.reset(); } },
  boom: { dur: 1.5, time: 'twilight',
    setup: async (S) => { C.selectMode('person'); C.teleportTo(300, 40, 0); for (let i = 0; i < 90; i++) await raf(); const q = cm.entities.person.position; const v = C.trafficSystem.cars.filter((c) => !c.driven && (c.edge || c.parked) && !c.bus && c.kind !== 'bus').sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
      v.edge = null; v.parked = true; v.speed = 0; S.v = v; S.p = [v.x, v.z]; const h = Math.atan2(v.tx, v.tz); S.eye = [v.x + Math.sin(h) * 5.6 + Math.cos(h) * 3.4, gy(v.x, v.z) + 1.0, v.z + Math.cos(h) * 5.6 - Math.sin(h) * 3.4]; },
    tick: (t, S) => { if (t >= 0.08 && !S.done) { S.done = true; C.gameplay.carFire.hurt('traffic', S.v, 999, true); } },
    cam: (t, S) => S.eye ? [S.eye, [S.p[0], gy(...S.p) + 1.4 + Math.min(t, 1) * 1.2, S.p[1]], 62] : null },
  jetski: { dur: 1.0, time: 'golden', at: [-1700, 5212], setup: async (S) => { C.selectMode('person'); const k = C.jetskis.skis.find((s) => Math.abs(s.z - 5212) < 80) || C.jetskis.skis.at(-1); C.teleportTo(k.x, k.z, 0); for (let i = 0; i < 10; i++) await raf(); C.jetskis.mount(k);
      const e = cm.entities.jetski; e.position.x = k.x - 30; e.position.z = k.z + 45; e.heading = -Math.PI / 2; e.mesh.position.copy(e.position);
      cm.setTouchInput('forward', 1); for (let i = 0; i < 50; i++) { window.__fixedDt = 0.04; await raf(); } },
    tick: (t) => { cm.setTouchInput('forward', 1); cm.setTouchInput('left', t > 0.3 ? 0.5 : 0); },
    cam: () => { const e = cm.entities.jetski, p = e.mesh.position, h = e.heading, fx = Math.sin(h), fz = Math.cos(h); return [[p.x + fx * 4.2 + fz * 3.2, p.y + 0.9, p.z + fz * 4.2 - fx * 3.2], [p.x, p.y + 0.85, p.z], 50]; },
    end: () => { cm.setTouchInput('forward', 0); cm.setTouchInput('left', 0); C.jetskis.dismount(true); } },
  plane: { dur: 1.0, time: 'golden', at: [-300, 420], setup: async (S) => { S.m = C.airport.plane.ent.mesh.clone(true); S.m.visible = true; S.m.traverse((o) => (o.visible = true)); C.scene.add(S.m); },
    tick: (t, S) => { const x = -420 + t * 45; S.p = [x, 112 + t * 4, 470]; S.m.position.set(...S.p); S.m.rotation.set(-0.08, Math.PI / 2, 0.16 * Math.sin(t * 2), 'YXZ'); },
    cam: (t, S) => S.p ? [[S.p[0] - 13 + t * 4, S.p[1] + 3.5, S.p[2] + 14], [S.p[0] + 3, S.p[1], S.p[2] - 2], 55] : null, end: (S) => C.scene.remove(S.m) },
  bridge: { dur: 1.25, time: 'midday', setup: async (S) => {
      const ways = C.freeways.ways; let best = null; for (const w of ways) for (let i = 0; i < w.S.length; i++) { const p = w.S[i]; if (p.x < -2600 && (!best || p.y > best.y)) best = { w, i, y: p.y, x: p.x, z: p.z }; }
      console.log('wg', JSON.stringify([best.x, best.y, best.z])); S.W = best.w.S; S.i = Math.max(0, best.i - 8); const a = S.W[S.i];
      await mustang(a.x, a.z, 0); C.teleportTo(a.x, a.z, 0); },
    tick: (t, S) => { let d = t * 45, i = S.i; const W = S.W; while (i < W.length - 2 && d > Math.hypot(W[i + 1].x - W[i].x, W[i + 1].z - W[i].z)) { d -= Math.hypot(W[i + 1].x - W[i].x, W[i + 1].z - W[i].z); i++; }
      const a = W[i], b = W[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, k = d / L, fx = (b.x - a.x) / L, fz = (b.z - a.z) / L;
      S.p = [lerp(a.x, b.x, k) - fz * 2, lerp(a.y, b.y, k), lerp(a.z, b.z, k) + fx * 2]; S.f = [fx, fz]; put(car(), S.p[0], S.p[2], Math.atan2(fx, fz), S.p[1] + 0.3); },
    cam: (t, S) => { if (!S.f) return null; const b = C.gameplay.activeBody() || car().mesh, v = b.position, [fx, fz] = S.f; return [[v.x - fx * 7.5 + fz * 2, v.y + 2.1, v.z - fz * 7.5 - fx * 2], [v.x + fx * 1.5, v.y + 0.8, v.z + fz * 1.5], 52]; } },
  heli: { dur: 1.25, time: 'golden', at: [-600, 420], setup: async (S) => { S.e = cm.entities.helicopter; const T = await import('three/webgpu'); S.l = new T.PointLight(0xfff0dd, 900, 60, 2); C.scene.add(S.l); },
    tick: (t, S) => { const x = -640 + t * 26; S.p = [x, 95 + t * 3, 515]; put(S.e, x, 515, Math.PI / 2 - 0.15, S.p[1], 0.14, -0.08); S.e.mesh.visible = true; S.l.position.set(x + 7, S.p[1] + 4, 523);
      S.e.mesh.traverse((o) => { if (/rotor/i.test(o.name)) { if (/tail/i.test(o.name)) o.rotation.x += 1.3; else o.rotation.y += 1.3; } }); },
    cam: (t, S) => S.p ? [[S.p[0] + 9 - t * 3, S.p[1] + 1.5, S.p[2] + 9.5], [S.p[0] - 1, S.p[1] + 0.8, S.p[2] - 2], 52] : null, end: (S) => C.scene.remove(S.l) },
  roo: { dur: 3.5, time: 'golden', stills: [0.5, 0.71, 0.8],
    // quiet street; he hops at the lens, boots a police car, and it sails over the top
    setup: async (S) => { C.selectMode('person'); C.teleportTo(-238, -100, 0); C.rooPlayer.begin(); for (let i = 0; i < 40; i++) { window.__fixedDt = 0.04; await raf(); }
      for (let i = 0; i < 60 && !C.rooPlayer.active; i++) { C.rooPlayer.begin(); await raf(); }
      { const r = C.rooPlayer.kangaroo, q = cm.entities.person.position; console.log('kick', C.rooPlayer.active, C.rooPlayer.phase, cm.activeMode, JSON.stringify([q, r?.group.position, r?.group.visible, r?.group.scale.x])); }
      const q = cm.entities.person.position; S.x = q.x; S.y = q.y; S.z0 = q.z - 6; S.z1 = S.z0 + 20; S.car = await cruiser(); },
    tick: (t, S) => { if (!S.car) return; const me = cm.entities.person, k = Math.max(0, Math.min(1, (t - 0.5) / 1.5)), z = lerp(S.z0, S.z1, k), hop = k > 0 && k < 1 ? Math.abs(Math.sin(k * Math.PI * 3)) * 1.6 : 0;
      me.heading = 0; C.rooPlayer.place(S.x, z); me.position.y = S.y + hop; const roo = C.rooPlayer.kangaroo;
      if (roo) { roo.pos.copy(me.position); roo.group.position.copy(me.position); roo.group.rotation.y = 0; roo.setVisible(true); roo.group.scale.setScalar(2.8); }
      const u = Math.max(0, t - 2.3), cz = S.z1 + 2.8 + u * 7, cy = S.y + u * 8.5 - u * u * 3.2;
      S.car.position.set(S.x + u * 0.4, cy, cz); S.car.rotation.set(-u * 3.3, Math.PI / 2, u * 1.4, 'YXZ'); S.u = u;
      if (t >= 2.2 && !S.kicked) { S.kicked = true; roo?.setState?.('kick', { restart: true }); } },
    cam: (t, S) => { if (!S.car) return null; const z = S.z1 + 7.2, y = S.y; return [[S.x + 1.1, y + 0.55, z], [S.x, y + 2.9 + Math.min(1.4, (S.u || 0) * 2.4), S.z1], 58]; }, end: (S) => { C.scene.remove(S.car); C.rooPlayer.end('teleport'); } },
  night: { dur: 3, time: 'twilight', at: [200, 420], cam: path([330, 30, 470], [230, 40, 455], [-420, 45, 360], [-420, 65, 360], 50) },
};
window.TRAILER = { lerp, ease, mix, gy, path, C };
})();

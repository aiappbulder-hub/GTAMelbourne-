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
  const fps = full ? 24 : 20, n = Math.round(shot.dur * fps), keep = full ? null : [0, n >> 1, n - 1], wait = [];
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
const path = (a, b, look, look2, fov) => (t, S, k) => [mix(a, b, ease(k) * 0.5 + k * 0.5), mix(look, look2 || look, k), fov];
window.SHOTS = {
  drone: { dur: 3, time: 'golden', at: [700, 300], cam: path([900, 75, 640], [620, 105, 560], [-350, 55, 120], [-350, 70, 120], 46) },
  flinders: { dur: 1.5, at: [40, 225], cam: path([44, 7, 208], [30, 6, 214], [-22, 13, 262], null, 52) },
  yj: { dur: 1.5, at: [30, 250], cam: (t, S, k) => { const h = gy(18, 247); return [mix([22, h + 2.6, 250], [14, h + 2.8, 244], k), [-26, h + 7, 218], 52]; } },
  beach: { dur: 3, time: 'golden', at: [-1760, 5180], pre: 60,
    setup: async (S) => { const c = C.beach.centre; S.c = [c.x, c.z]; C.teleportTo(c.x + 30, c.z, 0); for (let i = 0; i < 80; i++) await raf();
      const L = C.beach.LEN, mid = C.beach.P(L * 0.5, 8), off = C.beach.P(L * 0.62, 34), land = C.beach.P(L * 0.62, -16); S.a = [off, land, mid, C.beach.P(L * 0.38, 8)]; console.log('beach', JSON.stringify([c, mid, off, land])); },
    cam: (t, S, k) => { if (!S.a) return null; const [, land, mid, far] = S.a, h = Math.max(0, gy(land.x, land.z)); return [[land.x + lerp(0, (far.x - mid.x) * 0.2, k), h + lerp(9, 6.5, k), land.z + lerp(0, (far.z - mid.z) * 0.2, k)], [far.x, 0.8, far.z], 55]; } },
  littleg: { dur: 5, at: [-2168, 500], pre: 40,
    setup: async (S) => { await C.westgate.prepare(); },
    start: (S) => { const r = C.scene.getObjectByName('WestgateScene'); r.traverse((m) => { if (m.isMesh && m.geometry.type === 'CapsuleGeometry') { if (m.isInstancedMesh) m.visible = false; else m.parent.visible = false; } if (m.isInstancedMesh && m.count === 520) m.visible = false; }); },
    tick: (t, S, dt) => { const wide = t < 1.1; C.westgate.camera(wide ? 0 : 2, wide ? ['You', ''] : ['Little G', 'Look at this traffic. Who are all these people? Don\'t they have homes?'], dt); C.cast.setHand?.('cut_Little G', 'right', null);
      const r = C.scene.getObjectByName('WestgateScene'); r.traverse((m) => { if (m.isMesh && m.geometry.type === 'CapsuleGeometry' && !m.isInstancedMesh) m.parent.visible = false; }); },
    pretick: true, cam: () => null, end: () => C.westgate.end() },
  drift: { dur: 1.5, time: 'golden', setup: async () => { await mustang(-5, 60, Math.PI); },
    tick: (t, S) => { const k = t / 1.5, R = 13, cx = -5 + R, cz = 9 + R; // round the corner, Swanston into Collins
      const a = lerp(-0.05, 1.45, k), x = cx - R * Math.cos(a), z = cz - R * Math.sin(a), h = Math.PI - a, slip = 0.65 * Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.8);
      put(car(), x, z, h - slip); const s = Math.sin(h - slip), c = Math.cos(h - slip);
      for (const w of [-0.85, 0.85]) smoke(x - s * 1.8 + c * w, gy(x, z) + 0.25, z - c * 1.8 - s * w); S.p = [x, z]; },
    cam: (t, S) => { const x = S.p?.[0] ?? -5, z = S.p?.[1] ?? 25; return [[9, gy(9, 3) + 1.3, 3], [x, gy(x, z) + 0.7, z], 46]; } },
  police: { dur: 1.5, time: 'twilight', setup: async (S) => { await mustang(-150, 9, Math.PI / 2); for (let i = 0; i < 60; i++) await raf(); S.cops = [];
      for (let i = 0; i < 3; i++) { const root = car().mesh.clone(true); root.traverse((o) => { if (o.isMesh && /Body|Paint/i.test(o.material?.name || '')) { o.material = o.material.clone(); o.material.color.setHex(0xf4f6f8); } }); C.scene.add(root); C.police.dress({ root }); S.cops.push(root); } },
    tick: (t, S) => { const x = -200 + t * 32; put(car(), x, 9 + Math.sin(t * 2.5) * 1.2, Math.PI / 2 - Math.cos(t * 2.5) * 0.09);
      S.cops.forEach((r, i) => { const d = [11, 17, 25][i], z = 9 + [-2.6, 2.4, -0.5][i] + Math.sin(t * 2.5 - i - 1) * 0.6; r.position.set(x - d, gy(x - d, z), z); r.rotation.set(0, Math.PI / 2, 0); }); S.x = x; },
    cam: (t, S) => { const x = S.x ?? -200; return [[x + 7, gy(x + 7, 13) + 1.7, 13.5], [x - 9, gy(x - 9, 8) + 0.8, 8], 55]; }, end: (S) => S.cops.forEach((r) => C.scene.remove(r)) },
  boom: { dur: 1.5, time: 'twilight', at: [300, 40],
    setup: async (S) => { C.teleportTo(300, 40, 0); for (let i = 0; i < 90; i++) await raf(); const q = cm.entities.person.position; const v = C.trafficSystem.cars.filter((c) => !c.driven && (c.edge || c.parked) && !c.bus && c.kind !== 'bus').sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
      v.edge = null; v.parked = true; v.speed = 0; S.v = v; S.p = [v.x, v.z]; const h = Math.atan2(v.tx, v.tz); S.eye = [v.x + Math.sin(h) * 9 + Math.cos(h) * 6, gy(v.x, v.z) + 1.6, v.z + Math.cos(h) * 9 - Math.sin(h) * 6]; },
    tick: (t, S) => { if (t >= 0.08 && !S.done) { S.done = true; C.gameplay.carFire.hurt('traffic', S.v, 999, true); } },
    cam: (t, S) => [S.eye, [S.p[0], gy(...S.p) + 1.8 + Math.min(t, 1) * 0.8, S.p[1]], 60] },
  jetski: { dur: 1.0, time: 'golden', at: [-1700, 5212], setup: async (S) => { C.selectMode('person'); const k = C.jetskis.skis.find((s) => Math.abs(s.z - 5212) < 80) || C.jetskis.skis.at(-1); C.teleportTo(k.x, k.z, 0); for (let i = 0; i < 10; i++) await raf(); C.jetskis.mount(k); S.o = [k.x - 45, k.z + 20]; },
    tick: (t, S) => { const e = cm.entities.jetski, k = t / 1.0, x = S.o[0] + t * 20, z = S.o[1], y = Math.sin(Math.min(1, k * 1.1) * Math.PI) * 3.2; const wl = S.wl ??= e.position.y;
      put(e, x, z, Math.PI / 2, wl + y, -0.45 * Math.cos(k * Math.PI), 0.12); if (y < 1) smoke(x - 2, wl + 0.2, z, 0.5); S.p = [x, wl + y, z]; },
    cam: (t, S) => S.p ? [[S.p[0] + 7 - t * 5, S.wl + 1.5, S.p[2] + 5.5], [S.p[0], S.p[1] + 0.6, S.p[2]], 48] : null, end: () => C.jetskis.dismount(true) },
  plane: { dur: 1.0, time: 'golden', at: [-300, 420], setup: async (S) => { S.m = C.airport.plane.ent.mesh.clone(true); S.m.visible = true; S.m.traverse((o) => (o.visible = true)); C.scene.add(S.m); },
    tick: (t, S) => { const x = -420 + t * 45; S.p = [x, 112 + t * 4, 470]; S.m.position.set(...S.p); S.m.rotation.set(-0.08, Math.PI / 2, 0.16 * Math.sin(t * 2), 'YXZ'); },
    cam: (t, S) => S.p ? [[S.p[0] - 13 + t * 4, S.p[1] + 3.5, S.p[2] + 14], [S.p[0] + 3, S.p[1], S.p[2] - 2], 55] : null, end: (S) => C.scene.remove(S.m) },
  bridge: { dur: 1.25, time: 'golden', setup: async (S) => {
      const ways = C.freeways.ways; let best = null; for (const w of ways) for (let i = 0; i < w.S.length; i++) { const p = w.S[i]; if (p.x < -2600 && (!best || p.y > best.y)) best = { w, i, y: p.y, x: p.x, z: p.z }; }
      console.log('wg', JSON.stringify([best.x, best.y, best.z])); S.W = best.w.S; S.i = Math.max(0, best.i - 8); const a = S.W[S.i];
      await mustang(a.x, a.z, 0); C.teleportTo(a.x, a.z, 0); },
    tick: (t, S) => { let d = t * 45, i = S.i; const W = S.W; while (i < W.length - 2 && d > Math.hypot(W[i + 1].x - W[i].x, W[i + 1].z - W[i].z)) { d -= Math.hypot(W[i + 1].x - W[i].x, W[i + 1].z - W[i].z); i++; }
      const a = W[i], b = W[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, k = d / L, fx = (b.x - a.x) / L, fz = (b.z - a.z) / L;
      S.p = [lerp(a.x, b.x, k) - fz * 2, lerp(a.y, b.y, k), lerp(a.z, b.z, k) + fx * 2]; S.f = [fx, fz]; put(car(), S.p[0], S.p[2], Math.atan2(fx, fz), S.p[1]); },
    cam: (t, S) => { if (!S.p) return null; const [x, y, z] = S.p, [fx, fz] = S.f; return [[x - fx * 6.5 + fz * 2.5, y + 1.9, z - fz * 6.5 - fx * 2.5], [x + fx * 2, y + 0.9, z + fz * 2], 55]; } },
  heli: { dur: 1.25, time: 'twilight', at: [-600, 420], setup: async (S) => { S.e = cm.entities.helicopter; },
    tick: (t, S) => { const x = -640 + t * 26; S.p = [x, 95 + t * 3, 500]; put(S.e, x, 500, Math.PI / 2 - 0.15, S.p[1], 0.14, -0.08); S.e.mesh.visible = true;
      S.e.mesh.traverse((o) => { if (/rotor/i.test(o.name)) { if (/tail/i.test(o.name)) o.rotation.x += 1.3; else o.rotation.y += 1.3; } }); },
    cam: (t, S) => S.p ? [[S.p[0] + 12 - t * 3, S.p[1] + 2, S.p[2] + 13], [S.p[0] - 2, S.p[1] + 0.5, S.p[2] - 4], 52] : null },
  roo: { dur: 3.5, time: 'golden', at: [-238, -100], pre: 20,
    setup: async (S) => { C.selectMode('person'); C.teleportTo(-238, -100, 0); C.rooPlayer.begin(); for (let i = 0; i < 40; i++) { window.__fixedDt = 0.04; await raf(); } const me = cm.entities.person, q = me.position; S.z0 = q.z; S.x = q.x;
      const v = C.trafficSystem.cars.filter((c) => !c.driven && (c.edge || c.parked) && !c.bus).sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
      v.edge = null; v.parked = true; v.speed = 0; v.x = S.x; v.z = S.z0 + 24; v.tx = 1; v.tz = 0; S.v = v; me.position.z = S.z0 - 4; C.rooPlayer.place(S.x, S.z0 - 4); },
    // quiet, then he bounds in from the far end and boots the car at the camera
    tick: (t, S) => { const me = cm.entities.person, z1 = S.z0 + 19.5; const z = t < 0.9 ? S.z0 - 4 : Math.min(z1, S.z0 - 4 + (t - 0.9) * 17); const hop = t > 0.9 && z < z1 ? Math.abs(Math.sin((t - 0.9) * 6)) * 1.3 : 0;
      me.heading = 0; C.rooPlayer.place(S.x, z); me.position.y = gy(S.x, z) + hop; const r = C.rooPlayer.kangaroo; const g = r?.group || r?.root || r; if (g?.position) { g.position.copy(me.position); g.rotation.y = 0; }
      if (z >= z1 && !S.kicked) { S.kicked = true; console.log('kick', C.rooPlayer.kick()); } },
    cam: (t, S) => [[S.x + 2.2, gy(S.x, S.z0 + 33) + 0.9, S.z0 + 33], [S.x, gy(S.x, S.z0 + 18) + 1.8 + (S.kicked ? Math.min(2.5, (t - 2.3) * 4) : 0), S.z0 + 18], 58], end: () => C.rooPlayer.end('teleport') },
  night: { dur: 3, time: 'midnight', at: [-500, 520], cam: path([150, 130, 900], [90, 165, 1000], [-420, 90, 0], [-420, 120, 0], 46) },
};
window.TRAILER = { lerp, ease, mix, gy, path, C };
})();

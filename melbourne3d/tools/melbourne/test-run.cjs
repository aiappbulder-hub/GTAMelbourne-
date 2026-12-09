// tools/melbourne/test-run.cjs: the player's on-foot locomotion feel (js/controllers.js updatePerson, js/people.js posePlayer).
// Steps the controller and the player's body by hand at 60 fps inside one evaluate (the game loop can't interleave) and measures:
// 0-to-jog and 0-to-sprint times, input-to-motion delay, stopping time and distance, turn radius at a sprint, a sharp reverse,
// partial stick speeds, and the planted foot's drift over the ground through starts, steady running and stops (no skating).
// Run from melbourne3d/: PORT=8765 NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/test-run.cjs
// STRICT=1 checks the targets; SHOTS=dir also saves game-camera frame strips (start, stop, sharp reverse).
const { chromium } = require('playwright');
const fs = require('fs');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: +(process.env.W || 480), height: +(process.env.H || 300) } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?webgl&quality=low&nointro&nofilm&story', { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast && __city.cast.ready, null, { timeout: 480000 });
  await p.waitForTimeout(3000);
  const ok = (c, w) => { log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
  await p.evaluate(async () => {
    __city.controllerManager.setMode('person');
    __city.teleportTo(-240.68, -221, 0);
    for (let i = 0; i < 90 && !__city.cast.actor('player'); i++) await new Promise((r) => setTimeout(r, 1000));
  });
  ok(await p.evaluate(() => !!__city.cast.actor('player')), 'the player actor exists');
  await p.waitForTimeout(2000);
  const r = await p.evaluate(() => {
    const cm = __city.controllerManager, cast = __city.cast, pe = cm.entities.person, a = cast.actor('player');
    const keys0 = { ...cm.keys }, coll = cm.resolveHorizontalCollision, yaw0 = cm.cameraYaw;
    cm.resolveHorizontalCollision = () => {}; // (open ground: the measures are the gait's, not a wall's)
    const dt = 1 / 60, feet = ['Left', 'Right'].map((n) => [a.root.getObjectByName(n + 'Foot'), a.root.getObjectByName(n + 'ToeBase') || a.root.getObjectByName(n + 'Foot')]);
    // a foot's contact point: the lower of the ankle and the ball of the foot (a runner is on the ball, a walker's heel lands first)
    const V = ([an, toe]) => { const A = an.getWorldPosition(new an.position.constructor()), T = toe.getWorldPosition(new an.position.constructor()); return T.y < A.y ? T : A; };
    let t = 0, prev = null;
    const rows = [];
    const setK = (k) => { for (const n of ['forward', 'backward', 'left', 'right', 'sprint']) cm.keys[n] = k[n] || 0; };
    const step = (k, n) => {
      for (let i = 0; i < n; i++) {
        setK(k); cm.cameraYaw = 0; cm.aiming = false;
        cm.updatePerson(dt); cast.posePlayer(dt); a.group.updateMatrixWorld(true);
        const f = feet.map(V);
        rows.push({ t, sp: Math.abs(pe.speed), y: pe.position.y, x: pe.position.x, z: pe.position.z, h: pe.heading, f: f.map((q) => ({ x: q.x, y: q.y, z: q.z })),
          fv: prev ? f.map((q, j) => Math.hypot(q.x - prev[j].x, q.z - prev[j].z) / dt) : [0, 0] });
        prev = f; t += dt;
      }
    };
    const reset = () => { pe.speed = 0; pe.heading = 0; pe.verticalVel = 0; pe.position.x = -240.68; pe.position.z = -221; rows.length = 0; t = 0; prev = null; step({}, 120); rows.length = 0; t = 0; };
    const out = {};
    // stance drift: each foot's stances (its contact point within 6.5 cm of the ground for 3+ frames), and how far the contact point
    // moves over each one per second (a planted foot that skates moves; one that stays put doesn't)
    const drift = (rs) => {
      const segs = [];
      for (let j = 0; j < 2; j++) {
        let s0 = -1;
        for (let i = 0; i <= rs.length; i++) {
          const down = i < rs.length && rs[i].f[j].y - rs[i].y < 0.065 && rs[i].sp > 0.3;
          if (down && s0 < 0) s0 = i;
          if (!down && s0 >= 0) {
            if (i - s0 >= 3) { const A = rs[s0].f[j], B = rs[i - 1].f[j]; segs.push(Math.hypot(B.x - A.x, B.z - A.z) / ((i - 1 - s0) * dt)); }
            s0 = -1;
          }
        }
      }
      return { n: segs.length, mean: +(segs.reduce((m, x) => m + x, 0) / (segs.length || 1)).toFixed(2), max: +Math.max(0, ...segs).toFixed(2) };
    };
    const firstT = (rs, f) => { const q = rs.find(f); return q ? +q.t.toFixed(2) : null; };
    // 1. from rest: jog (W) and sprint (W + Shift)
    reset(); step({ forward: 1 }, 150);
    const jogTop = rows.at(-1).sp;
    out.jog = { move05: firstT(rows, (q) => q.sp > 0.5), to90: firstT(rows, (q) => q.sp > 0.9 * jogTop), top: +jogTop.toFixed(2), drift: drift(rows.slice(0, 70)) };
    reset(); step({ forward: 1, sprint: 1 }, 240);
    const top = rows.at(-1).sp;
    out.sprint = { move05: firstT(rows, (q) => q.sp > 0.5), to5: firstT(rows, (q) => q.sp > 5), to90: firstT(rows, (q) => q.sp > 0.9 * top), top: +top.toFixed(2), driftStart: drift(rows.slice(0, 90)), driftSteady: drift(rows.slice(150)) };
    // 2. stop from a sprint and from a jog
    const stop = () => { const z0 = pe.position.z; rows.length = 0; t = 0; step({}, 120); return { time: firstT(rows, (q) => q.sp < 0.05), dist: +(pe.position.z - z0).toFixed(2), drift: drift(rows) }; };
    out.stopSprint = stop();
    reset(); step({ forward: 1 }, 150); out.stopJog = stop();
    // 3. a 90 degree turn at a sprint: the path's radius (speed over yaw rate while turning) and the speed kept
    reset(); step({ forward: 1, sprint: 1 }, 200);
    rows.length = 0; t = 0; step({ right: 1, sprint: 1 }, 90);
    const turning = rows.filter((q, i) => i > 0 && Math.abs(Math.atan2(Math.sin(q.h - rows[i - 1].h), Math.cos(q.h - rows[i - 1].h))) > 0.002);
    const rad = turning.slice(1).map((q, i) => q.sp / (Math.abs(Math.atan2(Math.sin(q.h - turning[i].h), Math.cos(q.h - turning[i].h))) / dt));
    out.turn90 = { radius: +(rad.reduce((m, x) => m + x, 0) / (rad.length || 1)).toFixed(2), turnTime: +(turning.length * dt).toFixed(2), minSpeed: +Math.min(...rows.map((q) => q.sp)).toFixed(2), drift: drift(rows) };
    // 4. a sharp reverse at a sprint: how long to run back the other way at 5 m/s, and how far it carries on first
    reset(); step({ forward: 1, sprint: 1 }, 200);
    const zr = pe.position.z; rows.length = 0; t = 0; step({ backward: 1, sprint: 1 }, 150);
    out.reverse = { to5back: firstT(rows, (q) => q.sp > 5 && Math.cos(q.h) < -0.9), overshoot: +(Math.max(...rows.map((q) => q.z)) - zr).toFixed(2), minSpeed: +Math.min(...rows.map((q) => q.sp)).toFixed(2), drift: drift(rows) };
    // 5. partial stick
    for (const m of [0.3, 0.5, 0.7, 1]) { reset(); step({ forward: m }, 150); out['stick' + m] = +rows.at(-1).sp.toFixed(2); }
    reset();
    cm.resolveHorizontalCollision = coll; Object.assign(cm.keys, keys0); cm.cameraYaw = yaw0;
    return out;
  });
  for (const [k, v] of Object.entries(r)) log(k, JSON.stringify(v));
  if (process.env.STRICT) {
    ok(r.sprint.to90 >= 0.6 && r.sprint.to90 <= 2.2, `sprint builds up over time (${r.sprint.to90} s to 90%)`);
    ok(r.jog.move05 <= 0.15, `responsive start (${r.jog.move05} s to 0.5 m/s)`);
    ok(r.sprint.driftStart.mean < 0.35 && r.sprint.driftSteady.mean < 0.35 && r.stopSprint.drift.mean < 0.4, 'planted feet stay put (start, steady, stop)');
    ok(r['stick0.3'] < 2.5 && r['stick0.7'] > 2.5, `partial stick walks, more stick jogs (${r['stick0.3']}, ${r['stick0.7']})`);
  }
  if (process.env.SHOTS) {
    const OUT = process.env.SHOTS; fs.mkdirSync(OUT, { recursive: true });
    if (process.env.CLEAN !== '0') await p.addStyleTag({ content: 'body > *:not(canvas) { display: none !important; }' });
    // the game runs on a fixed dt here, so each frame is 1/30 s of game time whatever the software renderer's speed
    await p.evaluate(() => { window.__fixedDt = 1 / 30; __city.controllerManager.entities.person.speed = 0; });
    const frames = (n) => p.evaluate((n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
    const strip = async (name, n, every) => { for (let i = 0; i < n; i++) { await frames(every); await p.screenshot({ path: `${OUT}/${name}-${String(i).padStart(2, '0')}.png` }); } };
    await frames(30);
    await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft');
    await strip('start', 8, 4);
    await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
    await strip('stop', 6, 4);
    await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await frames(50);
    await p.keyboard.up('KeyW'); await p.keyboard.down('KeyS');
    await strip('reverse', 8, 3);
    await p.keyboard.up('KeyS'); await p.keyboard.up('ShiftLeft');
    await p.evaluate(() => { window.__fixedDt = 0; });
  }
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})();

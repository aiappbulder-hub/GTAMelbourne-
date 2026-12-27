// tools/melbourne/probe-toggle.cjs: finds surfaces that blink while moving (per-frame switching, not z-fighting). The game
// runs normally while the player is moved a fixed step each frame along a path; every frame each mesh's drawn state
// (visible up the tree, instance count, material visible, LOD level) is recorded, and meshes that switch off and back on
// (or on and back off) within BLINK frames are listed: LOD levels, culling cells or instance counts that oscillate.
// Moving things (traffic, people, trams, birds) are left out unless ALL=1.
// Run from melbourne3d/:  PORT=8765 NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/probe-toggle.cjs [x0,z0:x1,z1 ...]
// DRIVE=m/s drives the player's car down each path instead (as in play: the chase camera follows smoothly).
// STEP=m per frame (default 0.6), BLINK=frames (default 8), TIME=midnight etc.
const { chromium } = require('playwright');
const PATHS = process.argv.slice(2).length ? process.argv.slice(2) : ['-1150,239:690,239', '690,234:-1150,234'];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&nointro&nofilm&nogovern' + (process.env.Q || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(6000);
  for (const path of PATHS) {
    const [A, B] = path.split(':').map((s) => s.split(',').map(Number));
    await p.evaluate(({ A, B, T, DRIVE }) => { if (T) document.querySelector(`[data-time="${T}"]`)?.click(); if (DRIVE) __city.controllerManager.setMode('car'); __city.teleportTo(A[0], A[1], Math.atan2(B[0] - A[0], B[1] - A[1])); }, { A, B, T: process.env.TIME || '', DRIVE: !!process.env.DRIVE });
    await p.waitForTimeout(8000);
    const r = await p.evaluate(async ({ A, B, STEP, BLINK, ALL, DRIVE, MAXF }) => {
      const S = __city.scene, cm = __city.controllerManager;
      const dyn = /Traffic|Pedestrian|People|Tram(?!Rail)|Bird|Boat|Balloon|Dog|Scooter|Police|Rival|Bik|Cast|Heli|Player|Character|Rain|Cloud|Particle/i;
      const name = (o) => { const n = []; for (let q = o; q && q !== S; q = q.parent) n.push(q.name || q.type); return n.reverse().join('/').slice(-150); };
      const drawn = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return 0; return 1; };
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.floor(len / STEP);
      const dx = (B[0] - A[0]) / len, dz = (B[1] - A[1]) / len, head = Math.atan2(dx, dz);
      const hist = new Map(); const blinks = new Map();
      // Instance slot swaps: a drawn slot whose instance jumps more than JUMP m from one frame to the next now holds
      // another object. High's TRAA takes each slot's motion from last frame's matrix in that slot (three's
      // InstanceNode), so a swapped object is reprojected with someone else's motion for a frame: it flickers.
      const prevM = new Map(), swaps = new Map(); let frames = 0, totalSwaps = 0;
      const JUMP = 12;
      const slotScan = (o) => {
        if (!o.isInstancedMesh || !drawn(o)) { prevM.delete(o); return; }
        const a = o.instanceMatrix.array, n = o.count, pv = prevM.get(o);
        if (pv) {
          let k2 = 0;
          for (let k = 0; k < Math.min(n, pv.n); k++) {
            const i = k * 16;
            const sa = a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2], sb = pv.a[i] * pv.a[i] + pv.a[i + 1] * pv.a[i + 1] + pv.a[i + 2] * pv.a[i + 2];
            if (sa < 1e-8 || sb < 1e-8) continue; // (hidden: zero-scaled)
            const dx = a[i + 12] - pv.a[i + 12], dy = a[i + 13] - pv.a[i + 13], dz = a[i + 14] - pv.a[i + 14];
            if (dx * dx + dy * dy + dz * dz > JUMP * JUMP) k2++;
          }
          if (k2) { const nm = name(o); swaps.set(nm, (swaps.get(nm) || 0) + k2); totalSwaps += k2; }
        }
        if (pv && pv.a.length === a.length) pv.a.set(a); else prevM.set(o, { a: a.slice(), n });
        prevM.get(o).n = n;
      };
      const car = DRIVE ? cm.getActiveEntity() : null;
      for (let f = 0; f <= (DRIVE ? MAXF : n); f++) {
        let x = A[0] + dx * f * STEP, z = A[1] + dz * f * STEP;
        if (DRIVE) { // DRIVE=m/s: the player's car runs down the line at that speed (the camera moves as in play)
          const t = (car.position.x - A[0]) * dx + (car.position.z - A[1]) * dz;
          if (t > len) break;
          car.position.x = A[0] + dx * t; car.position.z = A[1] + dz * t; car.heading = head; car.speed = DRIVE;
          x = car.position.x; z = car.position.z;
        } else cm.teleportActiveTo(x, z, head);
        await new Promise((res) => requestAnimationFrame(res));
        frames++;
        S.traverse(slotScan);
        S.traverse((o) => {
          if (!o.isMesh && !o.isLine && !o.isPoints) return;
          let h = hist.get(o);
          if (!h) { const nm = name(o); hist.set(o, h = { nm, skip: !ALL && dyn.test(nm), states: [] }); }
          if (h.skip) return;
          const k = drawn(o) + '|' + (o.isInstancedMesh || o.isBatchedMesh ? o.count : '') + '|' + (o.material && !Array.isArray(o.material) ? o.material.visible : '');
          const st = h.states;
          if (!st.length || st[st.length - 1].k !== k) {
            const cp = __city.cameraSystem.camera.position;
            st.push({ k, f, x: Math.round(x), z: Math.round(z), cx: +cp.x.toFixed(1), cy: +cp.y.toFixed(1), cz: +cp.z.toFixed(1) });
            const m = st.length;
            if (m >= 3 && st[m - 3].k === k && f - st[m - 2].f <= BLINK) {
              const e = blinks.get(o) || { nm: h.nm, n: 0, at: [], keys: new Set(), st };
              e.n++; if (e.at.length < 6) e.at.push(st[m - 2].x + ',' + st[m - 2].z); e.keys.add(st[m - 2].k); e.keys.add(k);
              blinks.set(o, e);
            }
          }
        });
      }
      const top = [...blinks.values()].sort((a, b) => b.n - a.n)[0];
      return { frames, totalSwaps, swaps: [...swaps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => v + ' ' + k), seq: top ? top.st.slice(0, 14).map((q) => `f${q.f}:${q.k.split('|')[0]} player ${q.x},${q.z} cam ${q.cx},${q.cy},${q.cz}`) : [], blinks: [...blinks.values()].sort((a, b) => b.n - a.n).slice(0, 30).map((e) => `${e.n}x ${e.nm} [${[...e.keys].join(' ; ')}] at ${e.at.join(' ')}`) };
    }, { A, B, STEP: +(process.env.STEP || 0.6), BLINK: +(process.env.BLINK || 8), ALL: !!process.env.ALL, DRIVE: +(process.env.DRIVE || 0), MAXF: +(process.env.MAXF || 400) });
    if (process.env.SEQ) console.log('top blinker states:\n  ' + r.seq.join('\n  '));
    console.log(path, r.frames, 'frames; instance slot swaps:', r.totalSwaps, `(${(r.totalSwaps / r.frames).toFixed(2)}/frame)` + (r.swaps.length ? '\n  ' + r.swaps.join('\n  ') : ''));
    if (!process.env.SWAPS) console.log(path, 'blinking meshes:', r.blinks.length ? '\n  ' + r.blinks.join('\n  ') : 'none');
  }
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

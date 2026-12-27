// tools/melbourne/probe-flicker.cjs: finds z-fighting (flickering surfaces). The game loop is stopped, then each view is
// rendered (plain renderer.render, no post FX) from its eye and from the eye moved a few millimetres: a still surface
// barely changes, but two coplanar surfaces fighting over the same pixels swap in speckles. Pixels that change a lot
// away from any edge of the first frame are counted and painted red over the frame (OUTDIR/<view>-flicker.png).
// Also prints the renderer's depth mode and the camera's near/far.
// REL=1: the eye and target heights are metres above the ground under them (street-level sweeps). TIME=midnight etc. sets
// the time of day. TOGGLE=1: then lets the game run ~90 frames with the player standing at the view and lists meshes whose
// drawn state (visible up the tree, layers, instance count, frustum-culled or not) changes from frame to frame, the kind
// of per-frame switching (LOD, culling caps, empty instanced meshes) that blinks a surface without any z-fighting.
// Run from melbourne3d/:  PORT=8765 NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/probe-flicker.cjs OUTDIR ['name:px,py,pz:lx,ly,lz' ...]
const { chromium } = require('playwright');
const fs = require('node:fs');
const DEFAULT_VIEWS = [
  'cbd:30,9,60:-10,3,-60', // Swanston St at Collins St, looking north
  'cbd-high:120,80,260:-60,0,-120',
  'crown:-700,14,300:-860,8,560', // Southbank, Crown's podium skins
  'crown-far:-500,60,120:-900,10,600',
  'docklands:-1650,12,-560:-1800,4,-700',
  'street:-120,2.2,-40:-120,1.2,-140' // at car height in a CBD street
];
(async () => {
  const [out, ...vs] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const views = vs.length ? vs : DEFAULT_VIEWS;
  // GPU=1: three's WebGPU backend (what Chrome players get) on SwiftShader's Vulkan, instead of ?webgl
  const GPU = !!process.env.GPU;
  const b = await chromium.launch({ args: GPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader'] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 600 } });
  // NOCLIP=1: hide EXT_clip_control, as Safari and Firefox do, so three falls back from the reversed depth buffer
  if (process.env.NOCLIP) await ctx.addInitScript(() => {
    const ge = WebGL2RenderingContext.prototype.getExtension, gs = WebGL2RenderingContext.prototype.getSupportedExtensions;
    WebGL2RenderingContext.prototype.getExtension = function (n) { return /clip_control/i.test(n) ? null : ge.call(this, n); };
    WebGL2RenderingContext.prototype.getSupportedExtensions = function () { return (gs.call(this) || []).filter((n) => !/clip_control/i.test(n)); };
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  p.on('console', (m) => { if (/\[init\]|\[overlaps\]/.test(m.text())) console.log(m.text().slice(0, 900)); });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&' + (GPU ? '' : 'webgl&') + 'nointro&nofilm' + (process.env.Q || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 480000 });
  await p.waitForTimeout(6000);
  console.log(JSON.stringify(await p.evaluate(() => ({ reversedDepth: __city.renderer.reversedDepthBuffer, backend: __city.renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl', logDepth: __city.renderer.logarithmicDepthBuffer, near: __city.cameraSystem.camera.near, far: __city.cameraSystem.camera.far }))));
  for (const v of views) {
    const [name, pos, look] = v.split(':');
    const P = pos.split(',').map(Number), L = look.split(',').map(Number);
    await p.evaluate(({ P, L, T }) => { if (T) document.querySelector(`[data-time="${T}"]`)?.click(); __city.teleportTo(L[0], L[2], 0); }, { P, L, T: process.env.TIME || '' });
    if (process.env.REL) {
      await p.waitForTimeout(3000);
      const g = await p.evaluate(({ P, L }) => [__city.controllerManager.getGroundHeight(P[0], P[2], 'person'), __city.controllerManager.getGroundHeight(L[0], L[2], 'person')], { P, L });
      P[1] += g[0]; L[1] += g[1];
    }
    await p.waitForTimeout(+(process.env.WAIT || 9000)); // (the area's chunks and props stream in)
    const r = await p.evaluate(async ({ P, L, J, LUM }) => {
      const R = __city.renderer, cam = __city.cameraSystem.camera.clone();
      window.__probeLoop = window.__probeLoop || R.getAnimationLoop();
      R.setAnimationLoop(null); // (the game stops: the frames differ only by the camera)
      const shot = async (dx) => {
        cam.position.set(P[0] + dx, P[1], P[2]); cam.lookAt(L[0], L[1], L[2]); cam.updateMatrixWorld(true);
        await R.renderAsync(__city.scene, cam);
        const c = document.createElement('canvas'); c.width = R.domElement.width; c.height = R.domElement.height;
        const g = c.getContext('2d'); g.drawImage(R.domElement, 0, 0);
        return g.getImageData(0, 0, c.width, c.height);
      };
      const A = await shot(0), B = await shot(J), A2 = await shot(0);
      const w = A.width, h = A.height, a = A.data, bb = B.data;
      let same = 0; for (let i = 0; i < a.length; i++) if (a[i] !== A2.data[i]) same++;
      const lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      const hot = new Uint8Array(w * h); let n = 0;
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = (y * w + x) * 4;
        if (Math.abs(lum(a, i) - lum(bb, i)) < LUM) continue;
        // not near an edge of frame A (a still edge moves by a sub-pixel and changes too)
        let edge = 0;
        for (let oy = -2; oy <= 2 && !edge; oy++) for (let ox = -2; ox <= 2; ox++) { const j = ((y + oy) * w + x + ox) * 4; if (Math.abs(lum(a, j) - lum(a, i)) > 30) { edge = 1; break; } }
        if (edge) continue;
        hot[y * w + x] = 1; n++;
      }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.putImageData(A, 0, 0);
      g.fillStyle = '#ff0000';
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hot[y * w + x]) g.fillRect(x - 1, y - 1, 3, 3);
      const url = c.toDataURL('image/png');
      return { n, nondeterministic: same, url };
    }, { P, L, J: +(process.env.JITTER || 0.004), LUM: +(process.env.LUM || 40) });
    fs.writeFileSync(`${out}/${name}-flicker.png`, Buffer.from(r.url.split(',')[1], 'base64'));
    console.log(name, 'flicker px', r.n, r.nondeterministic ? `(same view rendered twice differs in ${r.nondeterministic} bytes)` : '');
    await p.evaluate(() => __city.renderer.setAnimationLoop(window.__probeLoop || null));
    if (process.env.TOGGLE) {
      const t = await p.evaluate(async () => {
        const S = __city.scene;
        const hist = new Map();
        const drawn = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return 0; return 1; };
        const name = (o) => { const n = []; for (let q = o; q && q !== S; q = q.parent) n.push(q.name || q.type); return n.reverse().join('/').slice(-140); };
        for (let f = 0; f < 90; f++) {
          await new Promise((r) => requestAnimationFrame(r));
          S.traverse((o) => {
            if (!o.isMesh && !o.isLine && !o.isPoints) return;
            const k = drawn(o) + '|' + o.layers.mask + '|' + (o.isInstancedMesh ? o.count : -1) + '|' + o.frustumCulled + '|' + (o.material?.visible ?? 1);
            let h = hist.get(o); if (!h) hist.set(o, h = { n: name(o), last: k, flips: 0, keys: new Set([k]) });
            if (h.last !== k) { h.flips++; h.last = k; h.keys.add(k); }
          });
        }
        return [...hist.values()].filter((h) => h.flips > 1).sort((a, b) => b.flips - a.flips).slice(0, 25).map((h) => h.flips + ' ' + h.n + ' [' + [...h.keys].slice(0, 4).join(' ; ') + ']');
      });
      console.log(name, 'toggling meshes:', t.length ? '\n  ' + t.join('\n  ') : 'none');
    }
  }
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 300)); process.exit(1); });

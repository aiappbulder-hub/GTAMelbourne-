// tools/melbourne/probe-tram-rails.cjs: are the tram rails above the road everywhere? Samples every metre along both
// rails of every tram track (GEO.tramTracks), finds the rail's top (the TramRails mesh) and the highest other surface
// under it (plain meshes: road, ground, bridge decks, paint), and lists where the ground covers the rail.
// Run from melbourne3d/:  PORT=8765 NODE_OPTIONS="--require $PWD/tools/melbourne/disk-hook.cjs" node tools/melbourne/probe-tram-rails.cjs
// Exit code 1 if any rail is buried by more than 5 mm.
const { chromium } = require('playwright');
(async () => {
  const T0 = Date.now();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 480, height: 300 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  p.on('console', (m) => { if (/\[init\]|\[overlaps\]/.test(m.text())) console.log(m.text().slice(0, 600)); });
  await p.goto('http://localhost:' + (process.env.PORT || 8765) + '/melbourne3d/index.html?old&webgl&nointro&nofilm' + (process.env.Q || ''), { timeout: 120000 });
  await p.waitForFunction(() => window.__city && __city.gameplay, null, { timeout: 480000 });
  console.log('loaded', Math.round((Date.now() - T0) / 1000) + 's');
  await p.waitForTimeout(4000);
  const r = await p.evaluate(async () => {
    const { GEO } = await import('/melbourne3d/js/geodata.js');
    const out = { reversedDepth: __city.renderer.reversedDepthBuffer, near: __city.cameraSystem.camera.near, far: __city.cameraSystem.camera.far };
    const G = 1.435 / 2, STEP = 1;
    const S = [];
    for (const flat of GEO.tramTracks) for (let i = 0; i + 3 < flat.length; i += 2) {
      const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      for (let t = 0.3; t < L - 0.3; t += STEP) for (const s of [-G, G]) S.push({ x: ax + dx * t + nx * s, z: az + dz * t + nz * s, rail: -Infinity, ground: -Infinity, gname: '' });
    }
    const C = 4, hash = new Map();
    const key = (i, j) => i * 100003 + j;
    S.forEach((s, k) => { const h = key(Math.floor(s.x / C), Math.floor(s.z / C)); (hash.get(h) || hash.set(h, []).get(h)).push(k); });
    const v = new Float64Array(9);
    const meshes = [];
    __city.scene.updateMatrixWorld(true);
    __city.scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry?.attributes?.position) meshes.push(o); });
    const visit = (o, isRail) => {
      const g = o.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count, e = o.matrixWorld.elements;
      const W = (vi, off) => { const x = P.getX(vi), y = P.getY(vi), z = P.getZ(vi);
        v[off] = e[0] * x + e[4] * y + e[8] * z + e[12]; v[off + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; v[off + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; };
      const mc = o.material && !Array.isArray(o.material) && o.material.color ? '#' + o.material.color.getHexString() : '';
      const name = (o.name || '') + '|' + (o.material?.name || mc) + '|' + (o.parent?.name || '');
      for (let t = 0; t + 2 < n; t += 3) {
        W(I ? I.getX(t) : t, 0); W(I ? I.getX(t + 1) : t + 1, 3); W(I ? I.getX(t + 2) : t + 2, 6);
        const minX = Math.min(v[0], v[3], v[6]), maxX = Math.max(v[0], v[3], v[6]), minZ = Math.min(v[2], v[5], v[8]), maxZ = Math.max(v[2], v[5], v[8]);
        const den = (v[5] - v[8]) * (v[0] - v[6]) + (v[6] - v[3]) * (v[2] - v[8]);
        if (Math.abs(den) < 1e-6) continue; // (a wall: seen edge-on from above)
        for (let i = Math.floor(minX / C); i <= Math.floor(maxX / C); i++) for (let j = Math.floor(minZ / C); j <= Math.floor(maxZ / C); j++) {
          const L = hash.get(key(i, j)); if (!L) continue;
          for (const k of L) {
            const s = S[k];
            if (s.x < minX || s.x > maxX || s.z < minZ || s.z > maxZ) continue;
            const a = ((v[5] - v[8]) * (s.x - v[6]) + (v[6] - v[3]) * (s.z - v[8])) / den, bb = ((v[8] - v[2]) * (s.x - v[6]) + (v[0] - v[6]) * (s.z - v[8])) / den, c = 1 - a - bb;
            if (a < -1e-4 || bb < -1e-4 || c < -1e-4) continue;
            const y = a * v[1] + bb * v[4] + c * v[7];
            if (isRail) { if (y > s.rail) s.rail = y; } else if (y < s.rail + 0.6 && y > s.ground) { s.ground = y; s.gname = name; }
          }
        }
      }
    };
    // (scene-culling.js cuts the rails into cells, each a mesh named TramRails; buildings and walls are skipped: only
    // surfaces within a few metres of the road count)
    const rails = meshes.filter((m) => m.name === 'TramRails');
    for (const m of rails) visit(m, true);
    for (const m of meshes) {
      if (/^Tram/.test(m.name) || /Building|Footprint|Facade|Roof|Tower|Cornice/i.test(m.name)) continue;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox.min.y + m.matrixWorld.elements[13] > 45) continue; // (rooftops)
      visit(m, false);
    }
    out.railMeshes = rails.length;
    const ok = S.filter((s) => s.rail > -Infinity && s.ground > -Infinity);
    out.samples = S.length; out.noRail = S.filter((s) => s.rail === -Infinity).length; out.noGround = S.filter((s) => s.ground === -Infinity && s.rail > -Infinity).length;
    const bad = ok.filter((s) => s.ground > s.rail - 0.005).sort((a, b) => (b.ground - b.rail) - (a.ground - a.rail));
    out.buried = bad.length; out.buried5cm = bad.filter((s) => s.ground - s.rail > 0.05).length;
    out.byName = {}; for (const s of bad) { const k = s.gname + ' ' + (s.ground - s.rail > 0.1 ? '>10cm' : '<10cm'); out.byName[k] = (out.byName[k] || 0) + 1; }
    const worst = [];
    for (const s of bad) { if (worst.length >= 40) break; if (worst.some((w) => Math.hypot(w.x - s.x, w.z - s.z) < 40)) continue; worst.push({ x: +s.x.toFixed(1), z: +s.z.toFixed(1), rail: +s.rail.toFixed(3), ground: +s.ground.toFixed(3), d: +(s.ground - s.rail).toFixed(3), g: s.gname }); }
    out.worst = worst;
    out.hist = {};
    for (const s of ok) { const g = s.rail - s.ground; const k = g < -0.05 ? 'buried>5cm' : g < -0.005 ? 'buried' : g < 0.01 ? '0-1cm' : g < 0.025 ? '1-2.5cm' : g < 0.04 ? '2.5-4cm' : '>4cm'; out.hist[k] = (out.hist[k] || 0) + 1; }
    return out;
  });
  console.log('probed', Math.round((Date.now() - T0) / 1000) + 's');
  console.log(JSON.stringify(r, null, 1));
  if (errs.length) console.log('errors', JSON.stringify(errs.slice(0, 3)));
  await b.close();
  process.exit(r.buried ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(2); });

// Texture memory on Low and Potato: every WebGL texture, renderbuffer and buffer is counted as it is allocated, 60 s after
// arriving at two spots. Serve the repo root, then: PORT=8765 node melbourne3d/tools/melbourne/test-memory.cjs
// (REPORT=file.json also writes the lists; LEVELS=low to run one level; WAIT=seconds at the first spot.)
const { chromium } = require('playwright');
const fs = require('fs');
const PORT = process.env.PORT || 8765;
const TARGET = { low: 200, potato: 110 }; // MB of textures and renderbuffers
// MB of JavaScript heap plus typed arrays: settled, and the highest seen while loading (a phone dies at the peak)
const PAGE = { low: 1100, potato: 1100 }, PEAK = { low: 1400, potato: 1400 };
const WAIT = +(process.env.WAIT || 60);
const ok = (c, what) => { console.log(c ? 'PASS' : 'FAIL', what); if (!c) process.exitCode = 1; };

// Runs in the page before anything else
function meter() {
  const GL = WebGL2RenderingContext.prototype;
  const tex = new Map(), rb = new Map(), buf = new Map();
  window.__gpu = { tex, rb, buf };
  const BPP = { 0x8058: 4, 0x8C43: 4, 0x8051: 4, 0x8C41: 4, 0x881A: 8, 0x8814: 16, 0x8229: 1, 0x822B: 2, 0x822D: 2, 0x822F: 4, 0x822E: 4, 0x8230: 8,
    0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x8059: 4, 0x8C3A: 4, 0x8C3D: 4, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8D48: 1,
    0x1908: 4, 0x1907: 4, 0x1909: 1, 0x190A: 2, 0x1906: 1, 0x8F97: 4, 0x8236: 4, 0x8234: 2, 0x8D7C: 4, 0x8232: 1 };
  const COMP = { 0x83F0: 0.5, 0x83F1: 0.5, 0x83F3: 1, 0x9274: 0.5, 0x9278: 1, 0x93B0: 1, 0x8E8C: 1 };
  const bpp = (f) => BPP[f] ?? COMP[f] ?? 4;
  const wrap = (name, after) => { const f = GL[name]; GL[name] = function (...a) { const r = f.apply(this, a); after.call(this, a, r); return r; }; };
  const BIND = { 0x0DE1: 0x8069, 0x8513: 0x8514, 0x806F: 0x806A, 0x8C1A: 0x8C1D };
  function cur(gl, target) {
    if (target >= 0x8515 && target <= 0x851A) target = 0x8513;
    const t = gl.getParameter(BIND[target]);
    if (!t) return null;
    let e = tex.get(t);
    if (!e) tex.set(t, e = { levels: new Map(), src: '', w: 0, h: 0, d: 1, format: 0, mips: 1 });
    return e;
  }
  const size = (e, key, w, h, d, f) => e.levels.set(key, w * h * d * bpp(f));
  wrap('texStorage2D', function ([t, levels, f, w, h]) {
    const e = cur(this, t); if (!e) return;
    Object.assign(e, { w, h, format: f, mips: levels });
    const faces = t === 0x8513 ? 6 : 1;
    for (let l = 0; l < levels; l++) size(e, l, Math.max(1, w >> l), Math.max(1, h >> l), faces, f);
  });
  wrap('texStorage3D', function ([t, levels, f, w, h, d]) {
    const e = cur(this, t); if (!e) return;
    Object.assign(e, { w, h, d, format: f, mips: levels });
    for (let l = 0; l < levels; l++) size(e, l, Math.max(1, w >> l), Math.max(1, h >> l), d, f);
  });
  const describe = (s) => {
    if (!s || ArrayBuffer.isView(s)) return s ? 'data' : '';
    if (s.src !== undefined) return String(s.src).split('/').slice(-3).join('/').slice(0, 90);
    return s.constructor.name;
  };
  wrap('texImage2D', function (a) {
    const e = cur(this, a[0]); if (!e) return;
    const s = a[a.length - 1];
    let w, h;
    if (a.length >= 9) { w = a[3]; h = a[4]; } else { w = s.width; h = s.height; }
    if (a[1] === 0) Object.assign(e, { w, h, format: a[2] });
    size(e, `${a[0]}:${a[1]}`, w, h, 1, a[2]);
    if (describe(s)) e.src = describe(s);
  });
  wrap('texSubImage2D', function (a) { const e = cur(this, a[0]); if (e && describe(a[a.length - 1])) e.src = describe(a[a.length - 1]); });
  wrap('compressedTexImage2D', function (a) { const e = cur(this, a[0]); if (e) { e.levels.set(`${a[0]}:${a[1]}`, a[6].byteLength || 0); e.format = a[2]; } });
  wrap('generateMipmap', function ([t]) {
    const e = cur(this, t); if (!e || [...e.levels.keys()].every((k) => typeof k === 'number')) return; // texStorage has them already
    e.mips = 2;
    let base = 0; for (const [k, v] of e.levels) if (String(k).endsWith(':0')) base += v;
    e.levels.set('mip', base / 3);
  });
  wrap('deleteTexture', ([t]) => tex.delete(t));
  const rbo = (gl, f, w, h, samples) => { const r = gl.getParameter(0x8CA7); if (r) rb.set(r, { w, h, format: f, samples, bytes: w * h * bpp(f) * Math.max(1, samples) }); };
  wrap('renderbufferStorage', function ([, f, w, h]) { rbo(this, f, w, h, 1); });
  wrap('renderbufferStorageMultisample', function ([, s, f, w, h]) { rbo(this, f, w, h, s); });
  wrap('deleteRenderbuffer', ([r]) => rb.delete(r));
  const BB = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8A11: 0x8A28, 0x8F36: 0x8F36, 0x8F37: 0x8F37, 0x88EB: 0x88ED, 0x88EC: 0x88EF, 0x8C8E: 0x8C8F };
  wrap('bufferData', function (a) {
    const b = BB[a[0]] && this.getParameter(BB[a[0]]); if (!b) return;
    const d = a[1];
    buf.set(b, typeof d === 'number' ? d : d ? (a.length > 4 && a[4] ? a[4] * (d.BYTES_PER_ELEMENT || 1) : d.byteLength) : 0);
  });
  wrap('deleteBuffer', ([b]) => buf.delete(b));
}

// Who uses each three.js texture, and the totals
function collect() {
  const { scene, renderer } = __city, g = __gpu;
  const owners = new Map();
  const add = (t, who) => { let o = owners.get(t); if (!o) owners.set(t, o = new Set()); if (o.size < 40) o.add(who); };
  const seen = new Set();
  const nodeWalk = (n, who, depth) => {
    if (!n || typeof n !== 'object' || depth > 14 || seen.has(n)) return;
    seen.add(n);
    if (n.isTexture) return add(n, who);
    if (n.value?.isTexture) add(n.value, who);
    if (n.getChildren) for (const c of n.getChildren()) nodeWalk(c, who, depth + 1);
  };
  scene.traverse((o) => {
    if (!o.material) return;
    let path = []; for (let p = o; p && p !== scene && path.length < 3; p = p.parent) if (p.name) path.push(p.name);
    let visible = true; for (let p = o; p; p = p.parent) if (!p.visible) visible = false;
    for (const m of [].concat(o.material)) {
      const who = `${path.join('<') || o.type}/${m.name || m.type}${visible ? '' : ' (hidden)'}`;
      for (const [k, v] of Object.entries(m)) {
        if (v?.isTexture) add(v, `${who}.${k}`);
        else if (v?.isNode) { seen.clear(); nodeWalk(v, `${who}.${k}`, 0); }
      }
    }
  });
  for (const k of ['background', 'environment']) if (scene[k]?.isTexture) add(scene[k], 'scene.' + k);
  const byGl = new Map();
  let cpuImages = 0; const imgs = new Set();
  for (const [t, who] of owners) {
    const d = renderer.backend.get(t);
    if (d?.textureGPU) byGl.set(d.textureGPU, { t, who });
    const im = t.source?.data;
    if (im && !imgs.has(im) && im.width) { imgs.add(im); cpuImages += im.data ? im.data.byteLength : im.width * im.height * 4; }
  }
  const list = [];
  let texBytes = 0, count = 0;
  for (const [gl, e] of g.tex) {
    let bytes = 0; for (const v of e.levels.values()) bytes += v;
    if (!bytes) continue;
    texBytes += bytes; count++;
    const u = byGl.get(gl), t = u?.t, im = t?.source?.data;
    list.push({ mb: +(bytes / 1048576).toFixed(2), size: `${e.w}x${e.h}${e.d > 1 ? 'x' + e.d : ''}`, format: '0x' + e.format.toString(16), mips: e.mips > 1,
      name: t ? (t.name || im?.src?.split('/').slice(-2).join('/') || '') : '', source: e.src, kind: t ? t.constructor.name : 'not in scene (target, shadow map or unused)', uses: u ? [...u.who].slice(0, 3) : [], n: u?.who.size || 0 });
  }
  for (const r of g.rb.values()) { texBytes += r.bytes; list.push({ mb: +(r.bytes / 1048576).toFixed(2), size: `${r.w}x${r.h}x${r.samples}`, format: '0x' + r.format.toString(16), name: 'renderbuffer', kind: 'renderbuffer', uses: [] }); }
  let geo = 0; for (const v of g.buf.values()) geo += v;
  list.sort((a, b) => b.mb - a.mb);
  const M = 1048576;
  return { texMB: +(texBytes / M).toFixed(1), textures: count, geoMB: +(geo / M).toFixed(1), heapMB: +(performance.memory.usedJSHeapSize / M).toFixed(0), imageMB: +(cpuImages / M).toFixed(0), info: { ...renderer.info.memory }, list };
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] });
  const report = {};
  for (const level of (process.env.LEVELS || 'low,potato').split(',')) {
    const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
    await ctx.addInitScript(meter);
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const cdp = await ctx.newCDPSession(p);
    let peak = 0, stage = '', loading = true;
    const use = async () => { const h = await cdp.send('Runtime.getHeapUsage'); return Math.round((h.usedSize + h.backingStorageSize) / 1048576); };
    const watch = (async () => {
      while (loading) {
        try { const t = await use(); if (t > peak) { peak = t; stage = await p.evaluate(() => document.querySelector('#loading-status')?.textContent || ''); } } catch { /* page not there yet */ }
        await new Promise((f) => setTimeout(f, 300));
      }
    })();
    // Live memory (after a forced collection) as each loading step begins
    await p.exposeFunction('__memStage', async (label) => { if (!loading) return; await cdp.send('HeapProfiler.collectGarbage'); console.log(`  ${level} live ${await use()} MB at: ${label}`); });
    await p.goto(`http://localhost:${PORT}/melbourne3d/index.html?old&webgl&quality=${level}&nogovern&nointro&nofilm&freeroam`, { timeout: 300000 });
    await p.waitForFunction(() => window.__city && __city.gameplay && document.querySelector('.hidden#loading-overlay, #loading-overlay.hidden, .loading-overlay.hidden'), null, { timeout: 480000, polling: 1000 });
    const spots = await p.evaluate(async () => { const tl = (await import('./js/melbourne-config.js')).TELEPORT_LOCATIONS; return { swanston: [tl.flinders.x, tl.flinders.z, 0], bourke: [tl.bourke.x - 30, tl.bourke.z - 40, Math.PI / 2] }; });
    let wait = WAIT;
    for (const [spot, s] of Object.entries(spots)) {
      await p.evaluate((s) => __city.teleportTo(...s), s);
      await p.waitForTimeout(wait * 1000); wait = 15;
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const r = await p.evaluate(collect);
      r.backingMB = Math.round(heap.backingStorageSize / 1048576);
      const total = Math.round((heap.usedSize + heap.backingStorageSize) / 1048576);
      if (loading) { loading = false; await watch; console.log(`${level}: peak ${peak} MB of heap and typed arrays (${stage})`); ok(peak <= PEAK[level], `${level} peak ${peak} MB <= ${PEAK[level]}`); }
      ok(total <= PAGE[level], `${level} ${spot} heap and typed arrays ${total} MB <= ${PAGE[level]}`);
      console.log(`${level} ${spot}: typed arrays ${r.backingMB} MB, freed geometry ${await p.evaluate(() => __city.geometryFree?.freedMB.toFixed(0))} MB`);
      report[`${level}-${spot}`] = r;
      console.log(`${level} ${spot}: textures ${r.texMB} MB (${r.textures}), geometry ${r.geoMB} MB, JS heap ${r.heapMB} MB, images on the CPU ${r.imageMB} MB`);
      ok(r.texMB <= TARGET[level], `${level} ${spot} textures ${r.texMB} MB <= ${TARGET[level]}`);
    }
    ok(!errs.length, `${level} no page errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(report));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });

// tools/melbourne/bake-effekseer.cjs: bakes Effekseer effects (EffekseerForWebGL, MIT) into flipbook atlas PNGs for the game (assets/fx/).
// The game never loads the Effekseer runtime (it has no WebGPU build); this tool plays each effect offline in headless Chromium.
// Usage: RT=<dir with effekseer.min.js + effekseer.wasm> FX=<dir with the .efkefc and its Textures/Materials/Meshes> [OUT=assets/fx] [ONLY=name] node melbourne3d/tools/melbourne/bake-effekseer.cjs
// Output per effect: <name>.webp (premultiplied RGBA, lossy q90: rgb = render on black, a = 1 - mean(white render - black render)) and <name>.json (grid, frames, fps, world size).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RT = process.env.RT, FX = process.env.FX, OUT = process.env.OUT || path.join(__dirname, '../../../assets/fx');
const SPECS = JSON.parse(fs.readFileSync(process.env.SPECS || path.join(__dirname, 'bake-effekseer.json'), 'utf8'));
const MIME = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.png': 'image/png' };
const serve = (req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]), f;
  if (u === '/bake.html') f = path.join(__dirname, 'bake-effekseer.html');
  else if (u.startsWith('/rt/')) f = path.join(RT, u.slice(4));
  else if (u.startsWith('/fx/')) f = path.join(FX, u.slice(4));
  if (!f || f.includes('..') || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
};
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer(serve).listen(0); const port = srv.address().port;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--use-angle=swiftshader'] });
  for (const s of SPECS) {
    if (process.env.ONLY && process.env.ONLY !== s.name) continue;
    const p = await b.newPage({ viewport: { width: 400, height: 400 } });
    p.on('console', (m) => console.log('  [page]', m.text().slice(0, 200))); p.on('pageerror', (e) => console.log('  [pageerror]', e.message.slice(0, 300)));
    await p.goto(`http://localhost:${port}/bake.html`);
    const r = await p.evaluate((sp) => window.bakeEffect(sp), { ...s, url: '/fx/' + s.file }).catch((e) => ({ err: e.message }));
    if (r.err) { console.log('FAIL', s.name, r.err.slice(0, 300)); process.exitCode = 1; await p.close(); continue; }
    const rawf = path.join(require('os').tmpdir(), s.name + '.rgba'); fs.writeFileSync(rawf, Buffer.from(r.raw, 'base64')); // encoded by python/Pillow (webp lossy, alpha)
    require('child_process').execFileSync('python3', ['-I', path.join(__dirname, 'bake-effekseer-encode.py'), rawf, r.w, r.h, path.join(OUT, s.name + '.webp')], { stdio: 'inherit' }); fs.unlinkSync(rawf);
    const meta = { name: s.name, source: s.source, cols: s.cols, rows: s.rows, frames: s.frames, fps: Math.round(60 / s.step), duration: +(s.frames * s.step / 60).toFixed(3), loop: !!s.loop, alpha: 'premultiplied', cell: s.cell, worldWidth: s.world, anchor: [0.5, +(0.5 + (s.cy || 0) / s.size).toFixed(3)] }; // anchor: the effect origin in a cell, as a fraction from the left / top
    fs.writeFileSync(path.join(OUT, s.name + '.json'), JSON.stringify(meta));
    console.log('baked', s.name, 'mean alpha per frame', r.stats.filter((_, i) => i % 4 === 0).join(' '));
    await p.close();
  }
  await b.close(); srv.close();
})();

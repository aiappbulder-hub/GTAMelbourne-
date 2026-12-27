// tools/melbourne/disk-route.cjs: for the browser tests, answers the page's requests for http://localhost:<port>/... from
// the repo's files on disk (Playwright's request routing), so a test can run without a local web server. Other hosts
// (the CDN) go out as usual. Use: await require('./disk-route.cjs')(context, port) before page.goto.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../..'); // the repo root (melbourne3d/ is served under it)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.gz': 'application/gzip',
  '.bin': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.ktx2': 'image/ktx2', '.hdr': 'application/octet-stream', '.wasm': 'application/wasm' };
module.exports = async function diskRoute(ctx, port = 8765, root = ROOT, fallback = null) {
  await ctx.route(`http://localhost:${port}/**`, (route) => {
    const u = new URL(route.request().url());
    let f = path.join(root, decodeURIComponent(u.pathname));
    if (!f.startsWith(root)) return route.fulfill({ status: 403 });
    const file = (g) => { if (fs.existsSync(g) && fs.statSync(g).isDirectory()) g = path.join(g, 'index.html?old'); return fs.existsSync(g) && fs.statSync(g).isFile() ? g : null; };
    f = file(f) || (fallback && file(path.join(fallback, decodeURIComponent(u.pathname)))); // (the game folder's ../models, as the site serves them)
    if (!f) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' } });
  });
};

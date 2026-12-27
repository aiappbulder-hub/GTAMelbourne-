// node test-sw-update.cjs [sw.js]: does a new version still show an old file? (it must print "NEW list" after the update)
// Does a new worker version pin an old file? A small site with GitHub Pages' own caching header, the game's own sw.js, one list that changes
const http = require('http'), fs = require('fs'), { chromium } = require('playwright');
const SW = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '../../sw.js'), 'utf8'); let ver = 'v1', list = 'old list';
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0], h = { 'cache-control': 'max-age=600', etag: '"' + ver + '"' };
  if (u.endsWith('sw.js')) { r.writeHead(200, { ...h, 'content-type': 'text/javascript' }); return r.end(SW.replace(/const VERSION = '[^']*'/, `const VERSION = '${ver}'`)); }
  if (u.endsWith('.json')) { if (q.headers['if-none-match'] === h.etag) { r.writeHead(304, h); return r.end(); } r.writeHead(200, { ...h, 'content-type': 'application/json' }); return r.end(JSON.stringify(list)); }
  r.writeHead(200, { ...h, 'content-type': 'text/html' }); r.end('<title>x</title>'); }).listen(0, async () => {
  const U = `http://localhost:${srv.address().port}/m/`, b = await chromium.launch(), p = await (await b.newContext()).newPage();
  const visit = async () => { await p.goto(U); await p.evaluate(async () => { const g = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }); await g.update(); await navigator.serviceWorker.ready; }); await p.waitForTimeout(1500); await p.reload(); return p.evaluate(async () => (await fetch('../data/list.json')).json()); };
  console.log('before the update:', await visit()); ver = 'v2'; list = 'NEW list'; await visit(); console.log('after the update:', await visit());
  await b.close(); process.exit(0); });

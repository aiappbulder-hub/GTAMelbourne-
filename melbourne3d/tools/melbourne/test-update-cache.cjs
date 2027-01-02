// Real Chromium service worker upgrade test. No city renderer or real assets needed.
// NODE_PATH=<playwright modules> CHROMIUM_PATH=<optional> node melbourne3d/tools/melbourne/test-update-cache.cjs
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), assert = require('assert/strict'), path = require('path');
const next = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');
const V = +/VERSION = 'v(\d+)'/.exec(next)[1], name = (d) => `gta-melb-v${V + d}-callum`, as = (d) => next.replace(`const VERSION = 'v${V}'`, `const VERSION = 'v${V + d}'`); // (this release, the one before, the next)
const first = as(-1);
let requests = [], version = V - 1;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  requests.push(u.pathname);
  res.setHeader('Cache-Control', 'no-store');
  if (u.pathname.endsWith('/sw.js')) {
    res.setHeader('Content-Type','application/javascript');
    res.end(version === V + 1 ? as(1) : version === V ? next : first);
  } else if (u.pathname.endsWith('/index.html') || u.pathname.endsWith('/')) {
    res.setHeader('Content-Type','text/html'); res.end('<!doctype html><title>Worker test</title>');
  } else res.end('network:' + u.pathname);
});
(async () => {
  await new Promise(r => server.listen(0,'127.0.0.1',r));
  const b = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
  try {
    const ctx = await b.newContext(), page = await ctx.newPage();
    const base = 'http://127.0.0.1:' + server.address().port + '/repo/melbourne3d/';
    await page.goto(base);
    async function worker(v) {
      version=Number(v);
      await page.evaluate(async () => {
        const changed = new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));
        const reg = await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
        await reg.update();
        await changed;
      });
    }
    await worker(V - 1);
    await page.evaluate(async ([before, older]) => {
      const c = await caches.open(before);
      for (const p of ['assets/people/person.glb','../models/custom/train.json','js/main.js','../data/character-voices.json','assets/audio/radio/song.mp3']) {
        await c.put(new URL(p,location.href).href,new Response('old:'+p));
      }
      await caches.open(older);
      await caches.open('other-site-cache');
    }, [name(-1), name(-3)]);
    await worker(V);
    const check = async (p, expected) => {
      const result = await page.evaluate(p => fetch(p).then(r=>r.text()),p);
      assert.equal(result, expected); console.log('PASS',p,result);
    };
    await check('assets/people/person.glb','old:assets/people/person.glb');
    await check('../models/custom/train.json','old:../models/custom/train.json');
    await check('js/main.js','network:/repo/melbourne3d/js/main.js');
    await check('../data/character-voices.json','network:/repo/data/character-voices.json');
    await check('assets/audio/radio/song.mp3','network:/repo/melbourne3d/assets/audio/radio/song.mp3');
    assert.equal(requests.filter(p=>p.endsWith('/person.glb')).length,0);
    assert.equal(requests.filter(p=>p.endsWith('/train.json')).length,0);
    const moved = async () => page.evaluate(async([now, before, older])=>{
      const url=new URL('assets/people/person.glb',location.href).href;
      const cached=await caches.match(url,{cacheName:now});
      const old=await caches.match(url,{cacheName:before});
      return !!cached&&!old&&!(await caches.keys()).includes(older);
    }, [name(0), name(-1), name(-3)]);
    for(let i=0;i<30&&!(await moved());i++) await page.waitForTimeout(100);
    assert(await moved(),'asset migrated without retaining a second copy');
    const keys = await page.evaluate(()=>caches.keys());
    assert(keys.includes(name(-1)));assert(!keys.includes(name(-3))); assert(keys.includes('other-site-cache'));
    await worker(V + 1);
    await check('assets/people/person.glb','network:/repo/melbourne3d/assets/people/person.glb');
    for(let i=0;i<30&&(await page.evaluate(()=>caches.keys())).includes(name(0));i++) await page.waitForTimeout(100);
    const after = await page.evaluate(()=>caches.keys());
    assert(!after.includes(name(-1)));assert(!after.includes(name(0)));
    console.log('PASS: no stale code/data, no asset redownload on this release, unverified future releases invalidate safely');
  } finally { await b.close();server.close(); }
})().catch(e=>{console.error(e);server.close();process.exit(1)});

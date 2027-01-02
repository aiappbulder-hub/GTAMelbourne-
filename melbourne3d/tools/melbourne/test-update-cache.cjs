// Real Chromium service worker upgrade test. No city renderer or real assets needed.
// NODE_PATH=<playwright modules> CHROMIUM_PATH=<optional> node melbourne3d/tools/melbourne/test-update-cache.cjs
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), assert = require('assert/strict'), path = require('path');
const next = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');
const first = next.replace("const VERSION = 'v222'", "const VERSION = 'v221'");
let requests = [], version = 221;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  requests.push(u.pathname);
  res.setHeader('Cache-Control', 'no-store');
  if (u.pathname.endsWith('/sw.js')) {
    res.setHeader('Content-Type','application/javascript');
    res.end(version === 223 ? next.replace("const VERSION = 'v222'", "const VERSION = 'v223'") : version === 222 ? next : first);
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
    await worker('221');
    await page.evaluate(async () => {
      const c = await caches.open('gta-melb-v221-callum');
      for (const p of ['assets/people/person.glb','../models/custom/train.json','js/main.js','../data/character-voices.json','assets/audio/radio/song.mp3']) {
        await c.put(new URL(p,location.href).href,new Response('old:'+p));
      }
      await caches.open('gta-melb-v219-callum');
      await caches.open('other-site-cache');
    });
    await worker('222');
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
    const moved = async () => page.evaluate(async()=>{
      const url=new URL('assets/people/person.glb',location.href).href;
      const cached=await caches.match(url,{cacheName:'gta-melb-v222-callum'});
      const old=await caches.match(url,{cacheName:'gta-melb-v221-callum'});
      return !!cached&&!old&&!(await caches.keys()).includes('gta-melb-v219-callum');
    });
    for(let i=0;i<30&&!(await moved());i++) await page.waitForTimeout(100);
    assert(await moved(),'asset migrated without retaining a second copy');
    const keys = await page.evaluate(()=>caches.keys());
    assert(keys.includes('gta-melb-v221-callum'));assert(!keys.includes('gta-melb-v219-callum')); assert(keys.includes('other-site-cache'));
    await worker('223');
    await check('assets/people/person.glb','network:/repo/melbourne3d/assets/people/person.glb');
    for(let i=0;i<30&&(await page.evaluate(()=>caches.keys())).includes('gta-melb-v222-callum');i++) await page.waitForTimeout(100);
    const after = await page.evaluate(()=>caches.keys());
    assert(!after.includes('gta-melb-v221-callum'));assert(!after.includes('gta-melb-v222-callum'));
    console.log('PASS: no stale code/data, no asset redownload on v222, unverified future releases invalidate safely');
  } finally { await b.close();server.close(); }
})().catch(e=>{console.error(e);server.close();process.exit(1)});

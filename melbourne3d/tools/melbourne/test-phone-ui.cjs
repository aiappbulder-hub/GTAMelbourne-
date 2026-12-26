// Phone layout check: at 390x844 and 844x390 (touch), every visible toolbar button and every menu it opens lies inside
// the screen, buttons are at least 44 px (40 on phones under 760 px sideways), menus scroll to their last control, and the
// map's pins never run under its header.
// Serve the repo root, then: node melbourne3d/tools/melbourne/test-phone-ui.cjs [port] [port|land] [shots-dir]
const { chromium } = require('playwright');
const PORT = process.argv[2] || process.env.PORT || 8765, ONLY = process.argv[3] || '', SHOTS = process.argv[4] || '';
const SIZES = { port: [390, 844], land: [844, 390] };
const URL = `http://localhost:${PORT}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`;
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; console.log('  FAIL', what); } };

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [tag, [w, h]] of Object.entries(SIZES)) {
    if (ONLY && ONLY !== tag) continue;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    await p.goto(URL, { timeout: 300000 });
    await p.waitForFunction(() => window.__city && __city.gameplay && document.getElementById('btn-new-game') && document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.tagName === 'CANVAS', null, { timeout: 300000, polling: 1000 });
    await p.waitForTimeout(4000);
    const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${tag}_${n}.png`, timeout: 60000 }); };
    await shot('hud');
    const bar = await p.evaluate(() => [...document.querySelectorAll('#hud-toolbar button')].filter((e) => e.offsetParent).map((e) => {
      const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { id: e.id, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, hit: !!at && e.contains(at) };
    }));
    console.log(tag, 'toolbar:', bar.map((x) => x.id).join(' '));
    check(bar.length >= 8, `${tag} only ${bar.length} toolbar buttons`);
    for (const x of bar) {
      check(x.l >= 0 && x.t >= 0 && x.r <= w && x.b <= h, `${tag} ${x.id} off screen ${JSON.stringify(x)}`);
      check(x.w >= 40 && x.h >= 43.5, `${tag} ${x.id} too small ${Math.round(x.w)}x${Math.round(x.h)}`);
      check(x.hit, `${tag} ${x.id} is covered`);
    }
    // the pop-ups, the vehicle window, the book and the map
    const MENUS = [['btn-teleport', '#teleport-popover'], ['btn-weather', '#weather-popover'], ['btn-multiplayer', '#mp-popover'],
      ['btn-quality', '#quality-popover'], ['cam-menu-btn', '#camera-popover'], ['btn-car-cycle', '.vp-panel'], ['btn-open-map', '#fullmap-modal']];
    for (const [id, sel] of MENUS) {
      await p.evaluate((i) => document.getElementById(i).click(), id);
      await p.waitForTimeout(900);
      await p.evaluate((q) => document.querySelectorAll(q + ' details').forEach((d) => { d.open = true; }), sel);
      const m = await p.evaluate((s) => {
        const e = document.querySelector(s);
        if (!e || !e.getBoundingClientRect().width) return null;
        const box = (x) => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
        const out = { box: box(e) };
        const inner = [...e.querySelectorAll('button, input')].filter((x) => x.offsetParent || x.getClientRects().length);
        const last = inner[inner.length - 1];
        if (last && s !== '#fullmap-modal') { last.scrollIntoView({ block: 'nearest' }); out.last = box(last); }
        if (s === '#fullmap-modal') {
          out.header = [...e.querySelectorAll('.fullmap-header > *')].map(box);
          out.canvas = box(document.getElementById('fullmap-canvas'));
        }
        return out;
      }, sel);
      check(m, `${tag} ${id} opened nothing`);
      if (!m) continue;
      const inside = (r) => r.l >= -0.5 && r.t >= -0.5 && r.r <= w + 0.5 && r.b <= h + 0.5;
      check(inside(m.box), `${tag} ${sel} off screen ${JSON.stringify(m.box)}`);
      if (m.last) check(inside(m.last), `${tag} ${sel}: last control cannot be scrolled into view ${JSON.stringify(m.last)}`);
      for (const r of m.header || []) { check(inside(r), `${tag} map header off screen`); check(r.b <= m.canvas.t + 0.5, `${tag} map header over the map ${JSON.stringify([r, m.canvas])}`); }
      await shot(id);
      await p.evaluate(() => {
        document.querySelectorAll(':popover-open').forEach((e) => e.hidePopover());
        document.querySelector('.vp-backdrop:not([hidden]) .vp-close')?.click();
        document.querySelector('.bk.on .bk-head button')?.click();
        if (!document.getElementById('fullmap-modal').classList.contains('hidden')) document.getElementById('close-fullmap-btn').click();
      });
      await p.waitForTimeout(600);
    }
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message.slice(0, 300)); process.exit(1); });

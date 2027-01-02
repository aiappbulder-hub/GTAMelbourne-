// Brayden's two lines in the casino commotion: both clips play in the game's own voice player, in order with a pause, each with
// its subtitle, the film waits for them, and a skip stops the voice. Serve the repo root on PORT first. SCREENSHOTS=<folder> keeps pictures.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const LINES = [`It's a list, mate! I'm allowed a list!`, `This is why I don't go out.`];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await b.newPage({ viewport: { width: 900, height: 580 } }), errors = [], fetched = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (/brayden_n12[89]/.test(r.url())) fetched.push([r.url().split('/').pop(), r.status()]); });
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8102}/melbourne3d/tools/melbourne/casino-film-preview.html?quality=low&voices`);
    await p.waitForFunction(() => !!window.probe, null, { timeout: 90000 });
    await p.evaluate(() => { window.__city.cast.preload(['Business_Male_02']); window.testRoom = probe.prepMeet(); });
    await p.waitForFunction(() => __city.cast.isLoaded('Business_Male_02'), null, { timeout: 30000 });
    await p.addStyleTag({ content: '.gm-cut.shot-line{display:block!important}' });
    // real time (sound runs on the clock), no drawing
    const play = (stopAt) => p.evaluate((stopAt) => new Promise((done) => {
      const log = []; let was = '', t0 = 0;
      probe.show(probe.find('At the bar.')); probe.shots.jump(2); probe.last = 0; t0 = performance.now();
      const id = setInterval(() => {
        probe.tick();
        const t = (performance.now() - t0) / 1000, el = document.querySelector('.shot-line'), u = probe.voices.utterance;
        const now = [el && !el.hidden ? el.querySelector('span')?.textContent : '', !!u, probe.shots.people.includes('Brayden')].join('|');
        if (now !== was) { was = now; log.push([+t.toFixed(2), ...now.split('|')]); }
        if (t > stopAt || !probe.shots.people.includes('Brayden')) { clearInterval(id); done(log); }
      }, 16);
    }), stopAt);
    const log = await play(15);
    console.log(log, fetched);
    const starts = LINES.map((l) => log.find((r) => r[1] === l && r[2] === 'true')?.[0]);
    assert(starts.every(Number.isFinite), 'both lines spoken with their subtitle');
    assert(starts[1] - starts[0] > 2.64 + 0.4, 'a pause between them');
    const end = log.at(-1)[0];
    assert(end > starts[1] + 1.83 && end < 8, `the shot ends after the second line (${end})`);
    assert(fetched.length >= 2 && fetched.every((f) => f[1] === 200 || f[1] === 206 || f[1] === 304));
    await play(1.6); // skip in the middle of the first line
    assert(await p.evaluate(() => !!probe.voices.utterance), 'speaking before the skip');
    await p.evaluate(() => probe.stop());
    await p.waitForTimeout(300);
    assert.deepEqual(await p.evaluate(() => { probe.voices.update(0.016); return [!!probe.voices.utterance, testRoom.visible]; }), [false, false], 'the skip stops the voice and hides the room');
    if (process.env.SCREENSHOTS) for (const s of [0.5, 1.5, 2.6, 4.7]) {
      await play(s); await p.evaluate(() => probe.shot()); await p.screenshot({ path: `${process.env.SCREENSHOTS}/brayden-${s}.png` }); await p.evaluate(() => probe.stop());
    }
    assert.deepEqual(errors, []);
    console.log('PASS: both lines play in order with subtitles, the film waits, skipping stops the voice; no page errors');
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exit(1); });

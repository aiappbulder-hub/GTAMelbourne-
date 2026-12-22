// tools/melbourne/test-lipsync.cjs: mouths that say the words (js/lipsync.js, js/face-acting.js) and hands (js/hand-poses.js).
// First without a browser: words to sounds, the sounds laid over real recordings (needs ffmpeg). Then in the game: a blend-shape face
// and a bone face say a line, lips shut on p/b/m and in silence, and the vape at Little G's lips.
// Serve the repo root. PORT=8777, OUT=/dir for screenshots, PART=text for the first half only.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const OUT = process.env.OUT || '/tmp', ROOT = path.join(__dirname, '../../..');
const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
(async () => {
  const L = await import(path.join(ROOT, 'melbourne3d/js/lipsync.js'));
  const WANT = { phone: 'F', bob: 'B', mum: 'M', food: 'UW', see: 'IY', shoes: 'SH', the: 'DH', five: 'V', knife: 'N', what: 'W', think: 'TH', move: 'UW' };
  for (const [w, s] of Object.entries(WANT)) { const p = L.wordSounds(w).map((x) => x.p || x).join(' '); ok(p.split(/[ \d]+/).includes(s), `"${w}": ${p}`); }
  // every b, p, m shuts the lips and every f, v tucks one, in the middle of the sound, at speaking speed
  const tr = L.buildTrack("Bob, my mum put five brown paper bags of food above the van."), M = L.newMouth();
  let bad = [];
  for (const s of tr.sounds) { L.sample(tr, s.t + s.d / 2, M); if (/^[BPM]$/.test(s.p) && (M.close < 0.8 || M.jaw > 0.12)) bad.push([s.p, s.word, M.close, M.jaw]); if (/^[FV]$/.test(s.p) && M.tuck < 0.6) bad.push([s.p, s.word, M.tuck]); }
  ok(!bad.length, 'lips shut on b/p/m, under the teeth on f/v ' + JSON.stringify(bad));
  let jump = 0, last = null; // (round runs from -1 to 1)
  for (let t = 0; t < tr.dur; t += 1 / 60) { L.sample(tr, t, M); if (last) jump = Math.max(jump, Math.abs(M.jaw - last.jaw), Math.abs(M.round - last.round) / 2); last = { jaw: M.jaw, round: M.round }; }
  ok(jump < 0.25, `no snapping between sounds: at most ${jump.toFixed(2)} of the range in a 60th`);
  // recordings: the whole clip used, in order, and the mouth shut where the clip is silent
  const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/character-voices.json'))).lines.filter((l) => l.file && fs.existsSync(path.join(ROOT, 'assets/audio', l.file)));
  let n = 0, quiet = 0, open = 0, order = true, ends = [], slow = 0;
  for (let i = 0; i < lines.length; i += Math.max(1, Math.floor(lines.length / 24))) {
    let b;
    try { b = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ROOT, 'assets/audio', lines[i].file), '-ac', '1', '-ar', '24000', '-f', 'f32le', '-'], { maxBuffer: 1e9 }); } catch { continue; }
    const d = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))), t0 = performance.now(), A = L.analyse(d, 24000), T = L.align(L.buildTrack(lines[i].text), A);
    slow = Math.max(slow, performance.now() - t0); n++;
    for (let k = 1; k < T.sounds.length; k++) if (T.sounds[k].t < T.sounds[k - 1].t - 1e-6) order = false;
    const said = T.sounds.filter((s) => s.p !== '_'), e = said[said.length - 1]; ends.push((A.dur - e.t - e.d).toFixed(2));
    if (e.t + e.d > A.dur + 0.05) order = false;
    for (let k = 20; k < A.loud.length - 20; k++) { let peak = 0; for (let q = k - 14; q <= k + 14; q++) peak = Math.max(peak, A.loud[q]); if (peak > 0.03) continue; quiet++; L.sample(T, k * A.hop, M); if (M.jaw > 0.15) open++; }
  }
  ok(n > 10 && order, `${n} recordings: sounds in order and inside the clip (slowest ${slow.toFixed(0)} ms); left after the last sound, s: ${ends.join(' ')}`);
  ok(open <= quiet * 0.05, `mouth shut in the recordings' silences: open in ${open} of ${quiet} silent frames`);
  if (process.env.PART === 'text') return;

  const { chromium } = require('playwright');
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 720, height: 405 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/index.html?webgl&quality=low&nogovern&nointro&nofilm&nopolice`);
  await p.waitForFunction(() => window.__city && __city.gameplay && __city.cast?.ready && document.elementFromPoint(360, 200)?.tagName === 'CANVAS', null, { timeout: 300000 });
  const r = await p.evaluate(async () => {
    const L = await import('./js/lipsync.js'), C = __city.cast, ids = { ara: 'ara:kaz', bones: 'Male_Adult_07#curls' }, out = {};
    C.preload(Object.values(ids));
    for (let i = 0; i < 600 && !Object.values(ids).every((x) => C.isLoaded(x)); i++) await new Promise((q) => setTimeout(q, 100));
    const at = __city.controllerManager.entities.person.position;
    for (const [k, id] of Object.entries(ids)) {
      const u = { text: 'Bob put my food above the sofa.', who: 'T' + k, track: L.buildTrack('Bob put my food above the sofa.'), done: false, T: -1, time() { return this.T; } }, key = 'cut_T' + k;
      const step = () => { C.setActor(key, id, { x: at.x + 1, y: at.y, z: at.z + 1, heading: 0 }, 'talk'); C.setUtterance(u, null); C.tick(1 / 60); };
      for (let i = 0; i < 20; i++) step();
      const a = C.actor(key), R = [], jaw = () => k === 'ara' ? a.faceRig.v[0] : a.faceRig.bones.MJaw.b.quaternion.angleTo(a.faceRig.bones.MJaw.q);
      const rest = jaw();
      for (const s of u.track.sounds) { while (u.T < s.t + s.d / 2) { u.T += 1 / 60; step(); } R.push([s.p, +jaw().toFixed(3), +a.fx.M.close.toFixed(2)]); }
      while (u.T < u.track.dur + 0.5) { u.T += 1 / 60; step(); }
      u.done = true; for (let i = 0; i < 30; i++) step();
      out[k] = { R, rest, end: jaw() };
      C.setActor(key, null, null); C.setUtterance(null);
    }
    return out;
  });
  for (const [k, q] of Object.entries(r)) {
    console.log(k, JSON.stringify(q.R));
    ok(q.R.filter((s) => /^[BPM]$/.test(s[0])).every((s) => s[2] > 0.75), `${k}: lips shut on b/p/m`);
    ok(Math.max(...q.R.filter((s) => /^(AO|AA|AH)$/.test(s[0])).map((s) => s[1])) > 0.05 + Math.abs(q.rest) && Math.abs(q.end - q.rest) < 0.02, `${k}: the jaw opens on vowels and is shut again at the end`);
  }
  ok(await p.evaluate(() => { __city.voices.sayText('Testing one two.', { subtitle: false, who: 'You' }); const u = __city.voices.utterance; return !!u && u.who === 'You' && u.track.words.length === 3; }), 'a spoken line hands its words to the lips');
  // the drive: the mouthpiece at his lips on a drag
  const drive = await p.evaluate(async () => {
    const W = __city.westgate, C = __city.cast; await W.prepare(); W.begin();
    const line = ['Little G', 'Mate.'];
    for (let i = 0; i < 600 && !C.actor('cut_Little G'); i++) { W.camera(0, line, 0.03); await new Promise((q) => setTimeout(q, 100)); }
    for (let i = 0; i < 30; i++) { W.camera(0, line, 1 / 30); C.tick(1 / 30); }
    for (let i = 0; i < 36; i++) { W.camera(1, line, 1 / 30); C.tick(1 / 30); }
    const m = C.mouthAt('cut_Little G', __city.controllerManager.entities.person.position.clone()), v = C.actor('cut_Little G').handPose.R.prop;
    v.updateMatrixWorld(true); const tip = v.localToWorld(m.clone().set(0, 0.071, 0));
    window.__freeze = [W, line]; return { gap: tip.distanceTo(m), held: v.visible };
  });
  ok(drive.held && drive.gap < 0.02, `the vape's mouthpiece is ${(drive.gap * 1000).toFixed(0)} mm from his lips on a drag`);
  await p.evaluate(() => __city.westgate.end());
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await b.close();
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

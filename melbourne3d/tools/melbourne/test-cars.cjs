// tools/melbourne/test-cars.cjs: see-through cars (js/car-cabins.js), checked in the car gallery (no city, a few seconds a page): the
// street bodies' windows are cut and show a cabin and a driver, the mission / race models are furnished, every light Earth Online car
// has a seat, real wheels and a cabin inside its body, and the pool keeps to its limit. Serve the repo root; PORT=.
const { chromium } = require('playwright');
const ok = (c, w) => { console.log(c ? 'PASS' : 'FAIL', w); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 480, height: 270 } }), errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const open = async (q) => { await p.goto(`http://localhost:${process.env.PORT || 8765}/melbourne3d/tools/melbourne/car-gallery.html?quality=low&${q}`, { timeout: 60000 }); await p.waitForFunction(() => window.__gallery, null, { timeout: 60000 }); };
  // the picture with the windows cut differs from the same car with them shut, and only there (a cabin, not a hole in the car)
  await open('per=1&d=6&row=1&shut=1'); const shut = await p.screenshot();
  await open('per=1&d=6&row=1'); const cut = await p.screenshot();
  const diff = await p.evaluate(async ([a, c]) => { const px = async (s) => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), k = new OffscreenCanvas(480, 270).getContext('2d'); k.drawImage(i, 0, 0); return k.getImageData(0, 0, 480, 270).data; };
    const x = await px(a), y = await px(c); let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 24) n++; return n / (480 * 270); }, [shut.toString('base64'), cut.toString('base64')]);
  ok(diff > 0.004 && diff < 0.06, `the SUV's windows show its cabin (${(diff * 100).toFixed(1)}% of the picture changes)`);
  const R = await p.evaluate(async () => {
    const { K, C, THREE } = __gallery, bad = [], tris = [];
    for (const kind of Object.keys(C.BODY_SPECS)) {
      const g = K.cabinGeometry(kind), spec = C.BODY_SPECS[kind], s = K.seatOf(kind); g.computeBoundingBox(); const q = g.boundingBox;
      tris.push(g.index.count / 3);
      if (q.min.y < 0.2 || q.max.x > 1.02 || q.min.z < spec.zRear || q.max.z > spec.zFront || s.x > -0.2 || s.y < 0.95 || s.y > q.max.y - 0.1) bad.push([kind, q.min.toArray(), q.max.toArray(), s]);
    }
    const parent = new THREE.Group(), pool = K.createCarCabins({ parent, kinds: ['sedan', 'suv'], max: 4 }), M = new THREE.Matrix4(); let taken = 0;
    for (let f = 0; f < 4; f++) { pool.begin(0, 0, 0); taken = 0; for (let i = 0; i < 9; i++) if (pool.add(i % 2 ? 'suv' : 'sedan', i, M, { x: 30 - i * 3, y: 0, z: 0 }, 2)) taken++; pool.end(); }
    const near = pool.add('sedan', 1, M, { x: 60, y: 0, z: 0 });
    return { bad, max: Math.max(...tris), taken, near, stats: pool.stats };
  });
  ok(!R.bad.length, `every cabin fits its body, with the driver on the right ${JSON.stringify(R.bad).slice(0, 300)}`);
  ok(R.max < 1300, `at most ${R.max} triangles a cabin`);
  ok(R.taken === 4 && !R.near && R.stats.draws <= 4, `9 cars near, 4 cabins (the nearest), none past 40 m, ${R.stats.draws} draw calls`);
  await open('set=own&per=5&row=0'); await open('set=own&per=10&row=0');
  const own = await p.evaluate(async () => { const O = await import('../../js/occupants.js'), { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'), out = [];
    for (const f of ['comodo', 'clubbie', 'oldcar', 'barrina', 'strainger', 'territorial', 'taxi']) { const g = (await new GLTFLoader().loadAsync(new URL(`../../../models/custom/${f}.json`, location.href).href)).scene; const s = O.furnish(g); out.push([f, !!g.getObjectByName('FittedCabin'), s && s.y > 0.9 && s.y < 1.8]); } return out; });
  ok(own.every((q) => q[1] && q[2]), `mission and race cars have a cabin ${JSON.stringify(own.filter((q) => !q[1] || !q[2]))}`);
  const eo = await p.evaluate(async () => { const E = await import('../../js/eo-cars.js'), out = []; for (const id of Object.keys(E.EO_TRAFFIC)) { const c = await E.spawnEoTraffic(id, 1); out.push([id, !!c.seat, Object.keys(c.wheelSizes || {}).length, Object.values(c.wheelSizes || {}).every((w) => w.r > 0.25 && w.r < 0.6)]); } return out; });
  ok(eo.length >= 20 && eo.every((q) => q[1] && q[2] === 4 && q[3]), `${eo.length} street models with a seat and four wheels ${JSON.stringify(eo.filter((q) => !q[1] || q[2] !== 4 || !q[3]))}`);
  ok(!errs.length, `no page errors ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });

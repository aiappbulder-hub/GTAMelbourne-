// Split start-up shader compile (technique adapted from Threejs-Punk's src/runtime/warmup.js, MIT, Anderson Mancini
// and Sunag, see CREDITS.md): the loading screen only waits for the pipelines the first frame needs (the city around
// the spawn point, the ground, roads, sky, the player and their car); everything else ("deferred": people, traffic
// and other car models, trams, boats, weather, interiors, far landmarks, street furniture, effects, ...) compiles
// after the game loop has started, a few batches at a time in idle time, and stays hidden until its own pipelines
// are ready, so nothing stalls the frame by compiling on its first draw.
//
// Hiding uses render layers, not `visible`: many systems drive `visible` every frame (the chunk culling, traffic,
// the cast), while nothing in the game changes a mesh's layers at run time. A held mesh's layer mask is swapped for
// DEFER_MASK, which no camera (scene or shadow) has enabled; its own mask comes back once its batch has compiled.
// Clones taken while held copy DEFER_MASK: the final sweep gives those layer 0 back.
//
// Usage (js/main.js):
//   const deferred = createDeferredCompile({ renderer, scene, camera, radius: 600, critical: [playerCar] });
//   deferred.hold([player.position]);                        // before the critical compile: held meshes are skipped by it
//   ... compile the critical set, render the first frame ...
//   deferred.start({ target, mrt });         // after the first frame: compiles and reveals the rest
//   deferred.status                          // { held, batches, compiled, done, ms }
//
// Not thread-safe (nothing in the browser main thread is): call from the main thread only.

const DEFER_LAYER = 31;
const DEFER_MASK = 1 << DEFER_LAYER;

// Scene roots (by object name, anywhere up the parent chain) that never block the loading screen, wherever they are
const DEFERRED_ROOTS = new Set([
  'ManhattanTrafficAndPedestrians', 'HighwayTraffic', 'Trams', 'RiverBoats', 'PlayerHelicopter', 'PlayerCyclist',
  'Bikies', 'Dogs', 'DeliveryScooters', 'CityEvents', 'hot-air-balloons', 'CitylinkRave', 'ArboryAfloat', 'Heliport',
  'Interiors', 'CafeProps', 'ShortBlackCafe', 'StreetFurniture', 'PowerLines', 'Rain', 'StreetArt', 'DamageOverlay',
  'RccPolice', 'LightBar', 'Police', 'Cast', 'People', 'ParkedTaxi', 'MelbNight', 'BotanicGardens', 'PillarsOfWisdom'
]);
// Name prefixes of deferred roots (the car models other than the player's)
const DEFERRED_PREFIXES = ['EoCar_', 'Rcc'];

const isDrawable = (o) => o.isMesh || o.isLine || o.isPoints || o.isSprite;
const nextIdle = () => new Promise((resolve) => {
  if (globalThis.requestIdleCallback) requestIdleCallback(() => resolve(), { timeout: 120 });
  else setTimeout(resolve, 16);
});
const nextTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0)));

/**
 * @param {object} o
 * @param {THREE.WebGPURenderer} o.renderer
 * @param {THREE.Scene} o.scene
 * @param {THREE.Camera} o.camera - the scene camera (its layers decide what the compile sees)
 * @param {number} o.radius - meshes reaching within this distance (m) of a spawn point are critical
 * @param {THREE.Object3D[]} [o.critical] - subtrees always compiled up front (the player's entities)
 * @param {number} [o.pool] - batches compiling at once after the loop has started
 */
export function createDeferredCompile({ renderer, scene, camera, radius, critical = [], pool = 3 }) {
  let spawnPoints = [];
  const held = []; // [object, its own layer mask]
  const savedMask = new Map();
  const status = { held: 0, batches: 0, compiled: 0, done: false, ms: 0 };
  const criticalRoots = new Set(critical.filter(Boolean));
  const radiusSq = radius * radius;
  const sphere = { x: 0, y: 0, z: 0, r: 0 };

  function forcedDeferred(o) {
    for (let a = o; a && a !== scene; a = a.parent) {
      if (criticalRoots.has(a)) return false;
      const n = a.name;
      if (!n) continue;
      if (DEFERRED_ROOTS.has(n)) return true;
      for (const p of DEFERRED_PREFIXES) if (n.startsWith(p)) return true;
    }
    return false;
  }
  function inCritical(o) {
    for (let a = o; a && a !== scene; a = a.parent) if (criticalRoots.has(a)) return true;
    return false;
  }
  // World bounding sphere of a drawable (null when it has none: kept critical)
  function worldSphere(o) {
    let s = o.boundingSphere; // instanced / batched meshes
    if (!s && o.isInstancedMesh) { o.computeBoundingSphere(); s = o.boundingSphere; }
    if (!s) {
      const g = o.geometry;
      if (!g || !g.attributes?.position) return null;
      if (!g.boundingSphere) g.computeBoundingSphere();
      s = g.boundingSphere;
    }
    if (!s || !Number.isFinite(s.radius)) return null;
    const e = o.matrixWorld.elements;
    sphere.x = e[0] * s.center.x + e[4] * s.center.y + e[8] * s.center.z + e[12];
    sphere.y = e[1] * s.center.x + e[5] * s.center.y + e[9] * s.center.z + e[13];
    sphere.z = e[2] * s.center.x + e[6] * s.center.y + e[10] * s.center.z + e[14];
    sphere.r = s.radius * o.matrixWorld.getMaxScaleOnAxis();
    return sphere;
  }
  // Distance (m, horizontal) from the nearest spawn point to the mesh's bounds
  function spawnDistance(o) {
    const s = worldSphere(o);
    if (!s) return 0;
    let best = Infinity;
    for (const p of spawnPoints) {
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      best = Math.min(best, Math.sqrt(dx * dx + dz * dz) - s.r);
    }
    return Math.max(0, best);
  }

  /**
   * Hides (layer mask) every mesh that is not needed for the first frame. Call once, before the critical compile.
   * @param {{x:number,z:number}[]} points - where the first frame may be looked at from
   */
  function hold(points) {
    spawnPoints = points;
    const t0 = performance.now();
    scene.traverse((o) => {
      if (!isDrawable(o) || o.userData.shadowProxy) return;
      if (!o.layers.test(camera.layers)) return; // never drawn by the scene camera (shadow-only etc.): leave it
      if (inCritical(o)) return;
      let defer = forcedDeferred(o);
      let dist = 0;
      if (!defer) {
        dist = spawnDistance(o);
        defer = dist * dist > radiusSq;
      }
      if (!defer) return;
      held.push([o, o.layers.mask, dist]);
      savedMask.set(o, o.layers.mask);
      o.layers.mask = DEFER_MASK;
    });
    status.held = held.length;
    console.log(`[defer] holding ${held.length} meshes for after the first frame (${Math.round(performance.now() - t0)}ms)`);
  }

  function reveal(o) {
    const m = savedMask.get(o);
    if (m === undefined) return;
    if (o.layers.mask === DEFER_MASK) o.layers.mask = m;
    savedMask.delete(o);
  }

  // Compiles one object for the scene camera: it is made drawable only for compileAsync()'s synchronous projection
  // (the async rest of the compile works from the render objects queued there), so no frame draws it meanwhile
  async function compile(o, target, mrt) {
    await nextTask(); // one compileAsync() start per task (it keeps one precompilation state on the renderer)
    const mask = o.layers.mask, vis = o.visible, culled = o.frustumCulled;
    o.layers.mask = savedMask.get(o) ?? mask;
    o.visible = true;
    o.frustumCulled = false;
    renderer.setRenderTarget(target);
    renderer.setMRT(mrt);
    let p;
    try {
      p = renderer.compileAsync(o, camera, scene);
    } finally {
      renderer.setMRT(null);
      renderer.setRenderTarget(null);
      o.layers.mask = mask;
      o.visible = vis;
      o.frustumCulled = culled;
    }
    try { await p; } catch (e) { console.warn('[defer]', e); }
  }

  /** Compiles the held meshes in the background (nearest first), revealing each batch when it's ready. */
  async function start({ target = null, mrt = null } = {}) {
    const t0 = performance.now();
    // Batches like the critical compile's: meshes sharing a material share its shader (the first build serves the
    // rest, and chunks marked sharesPipelineWith need no build of their own); instanced meshes compile alone
    const jobs = new Map();
    for (const [o, , dist] of held) {
      const key = o.isInstancedMesh || Array.isArray(o.material) ? o : o.material;
      let job = jobs.get(key);
      if (!job) jobs.set(key, (job = { compile: [], reveal: [], dist }));
      job.dist = Math.min(job.dist, dist);
      job.reveal.push(o);
      if (!o.userData.sharesPipelineWith || job.compile.length === 0) job.compile.push(o);
    }
    const queue = [...jobs.values()].sort((a, b) => a.dist - b.dist);
    status.batches = queue.length;
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const job = queue[next++];
        await nextIdle();
        for (const o of job.compile) await compile(o, target, mrt);
        for (const o of job.reveal) reveal(o);
        status.compiled++;
      }
    };
    await Promise.all(Array.from({ length: pool }, worker));
    // Anything still held (and clones of held meshes, which copied the mask) comes back now
    for (const o of [...savedMask.keys()]) reveal(o);
    scene.traverse((o) => { if (o.layers.mask === DEFER_MASK) o.layers.mask = 1; });
    status.ms = Math.round(performance.now() - t0);
    status.done = true;
    console.log(`[defer] compiled ${status.compiled} deferred batches (${status.held} meshes) in ${status.ms}ms after the first frame`);
  }

  return { hold, start, status, isHeld: (o) => savedMask.has(o) };
}

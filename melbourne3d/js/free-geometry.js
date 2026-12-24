// Low and Potato: once the graphics chip has a copy of the city's fixed geometry, drop the page's own copy (hundreds of
// MB that nothing reads again). Positions and triangle lists stay where something still asks about them later: the ground
// lookup (js/ground-index.js, MelbourneCityGrid) and the line-of-sight ray (js/street-talk.js, buildings and landmarks).
import * as THREE from 'three/webgpu';

// root object -> true to keep positions and indices
const ROOTS = { MelbourneCityGrid: true, ManhattanCityBlocks: true, MelbourneLandmarks: true, RoadMarkings: false, RailOverpasses: false, Freeways: false };
const PREFIX = /^RailOverpasses/;
const WAIT = 8000, EVERY = 5000; // ms by the clock (a slow phone's game time crawls): js/low-cull.js cuts its meshes up first

export function createGeometryFree({ scene, renderer }) {
  const backend = renderer.backend, seen = new WeakSet();
  let next = 0, freed = 0;

  function release(attribute) {
    if (!attribute?.array?.length || attribute.isInterleavedBufferAttribute || attribute.isInstancedBufferAttribute ||
      attribute.usage !== THREE.StaticDrawUsage || !backend.has(attribute) || !backend.get(attribute).bufferGPU) return;
    freed += attribute.array.byteLength;
    attribute.array = new attribute.array.constructor(0); // (the same type: drawing still asks for its element size)
  }

  function sweep() {
    for (const root of scene.children) {
      const name = PREFIX.test(root.name) ? 'RailOverpasses' : root.name;
      if (!(name in ROOTS)) continue;
      const keep = ROOTS[name];
      root.traverse((o) => {
        const g = o.geometry;
        if (!o.isMesh || !g?.attributes.position || o.isSkinnedMesh || seen.has(o)) return;
        // (culling works from the bounds, so they are taken while the numbers are still here)
        if (g.attributes.position.array.length) {
          if (!g.boundingBox) g.computeBoundingBox();
          if (!g.boundingSphere) g.computeBoundingSphere();
        }
        for (const [key, a] of Object.entries(g.attributes)) if (!(keep && key === 'position')) release(a);
        if (!keep) release(g.index);
      });
    }
  }

  return {
    get freedMB() { return freed / 1048576; },
    update() {
      const now = performance.now();
      if (!next) next = now + WAIT;
      if (now < next) return;
      next = now + EVERY;
      sweep();
    }
  };
}

// Low and Potato: the city's fixed geometry in smaller number formats (run after the ground is draped and before
// js/scene-culling.js cuts it up, so the cut pieces are small too). Positions are left alone. Normals become four signed
// bytes, colours four bytes, uvs that stay within 0..1 two 16-bit numbers, and short triangle lists 16-bit. The shaders
// ask for the same vec3 / vec2 as before; getX() and friends still give the real values.
import * as THREE from 'three/webgpu';

// Smaller groups, some made after the big ones: packed just before the first compile (js/main.js)
export const LATE_GROUPS = ['Artworks', 'Trams', 'RailYards', 'YarraBridges', 'ParkLawns', 'ZooAnimals'];
const GROUPS = ['ManhattanCityBlocks', 'MelbourneCityGrid', 'RoadMarkings', 'MelbourneLandmarks', 'RailOverpasses', 'Freeways'];

export function compactGeometry(scene, groups = GROUPS) {
  const made = new Map(); // old attribute -> new (meshes share them)
  let saved = 0;

  function within(a, lo, hi) {
    for (let i = 0; i < a.length; i++) if (!(a[i] >= lo && a[i] <= hi)) return false;
    return true;
  }
  function smaller(name, a) {
    if (a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute || !(a.array instanceof Float32Array) || a.usage !== THREE.StaticDrawUsage) return a;
    if (made.has(a)) return made.get(a);
    let out = a;
    const src = a.array, n = a.count;
    if ((name === 'normal' || name === 'color') && a.itemSize === 3 && within(src, name === 'normal' ? -1.001 : 0, 1.001)) {
      const signed = name === 'normal', k = signed ? 127 : 255, arr = signed ? new Int8Array(n * 4) : new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) arr[i * 4 + c] = Math.max(-k, Math.min(k, Math.round(src[i * 3 + c] * k)));
        arr[i * 4 + 3] = k;
      }
      out = new THREE.BufferAttribute(arr, 4, true);
    } else if (name === 'uv' && a.itemSize === 2 && within(src, 0, 1)) {
      const arr = new Uint16Array(n * 2);
      for (let i = 0; i < n * 2; i++) arr[i] = Math.round(src[i] * 65535);
      out = new THREE.BufferAttribute(arr, 2, true);
    }
    if (out !== a) saved += src.byteLength - out.array.byteLength;
    made.set(a, out);
    return out;
  }

  for (const root of scene.children) {
    if (!groups.includes(root.name)) continue;
    root.traverse((o) => {
      const g = o.geometry;
      if (!o.isMesh || o.isSkinnedMesh || !g?.attributes.position) return;
      for (const name of ['normal', 'color', 'uv']) if (g.attributes[name]) g.setAttribute(name, smaller(name, g.attributes[name]));
      const idx = g.index;
      // (65535 itself would restart the strip in WebGL 2)
      if (idx && idx.array instanceof Uint32Array && g.attributes.position.count <= 65535) {
        if (!made.has(idx)) { made.set(idx, new THREE.BufferAttribute(new Uint16Array(idx.array), 1)); saved += idx.array.byteLength / 2; }
        g.setIndex(made.get(idx));
      }
    });
  }
  return saved / 1048576;
}

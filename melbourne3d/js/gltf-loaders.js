// One glTF loader setup for the whole game: GLTFLoader with the Meshopt decoder (EXT_meshopt_compression, the
// geometry/morph/animation compression the assets use) and a KTX2Loader (KHR_texture_basisu: GPU-compressed textures,
// transcoded in a worker to whatever the GPU takes: ASTC, BC7/DXT, ETC2, else plain RGBA).
// The Basis transcoder is vendored in libs/basis/ (from three r187's examples/jsm/libs/basis).
// Pattern after Threejs-Punk's createGltfLoaders.js (MIT).
//
// main.js calls initGltfLoaders(renderer) once the renderer is initialised (KTX2 needs it to pick the GPU format).
// A page that never does (a tool sheet) still loads: the textures are transcoded to uncompressed RGBA.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const ktx2 = new KTX2Loader().setTranscoderPath(new URL('../libs/basis/', import.meta.url).href);
let ready = false;

/** Call once after `await renderer.init()` (WebGPURenderer, either backend) */
export function initGltfLoaders(renderer) {
  if (ready) return;
  try {
    ktx2.detectSupport(renderer);
  } catch (e) {
    console.warn('[gltf] KTX2 support detection failed, textures will be uncompressed', e);
  }
  ready = true;
}

function ensureReady() {
  if (ready) return;
  if (!ktx2.workerConfig) {
    ktx2.workerConfig = { astcSupported: false, astcHDRSupported: false, etc1Supported: false, etc2Supported: false, dxtSupported: false, bptcSupported: false, pvrtcSupported: false };
  }
  ready = true;
}

/** A GLTFLoader with Meshopt and KTX2 set up (they share one transcoder worker pool) */
export function createGltfLoader(manager) {
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
  const load = loader.load.bind(loader);
  loader.load = (...args) => { ensureReady(); return load(...args); };
  return loader;
}

/** The shared loader, for one-off loads: `await gltfLoader.loadAsync(url)` */
export const gltfLoader = createGltfLoader();

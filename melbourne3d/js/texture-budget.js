// Texture memory on Low and Potato (old phones share about 400 MB between pictures and everything else). Pictures are
// scaled down in the browser just before they first go to the GPU; the files are untouched. High and Medium keep every
// pixel. Also frees the render buffers three r187 leaves behind when the drawing size changes (every level).
import { QUALITY, POTATO } from './quality.js';

const CAPPED = QUALITY === 'low';
// Longest side, in pixels
const CAP = POTATO
  ? { plain: 256, near: 512, canvas: 512 }
  : { plain: 448, near: 1024, canvas: 1024 }; // general maps use ~23% less area, faces and signs unchanged
// Seen close up, so they get the larger cap: faces and bodies, Flinders St Station, the street art, the player's car
const NEAR = /head|face|skin|body|hair|fss_|streetart|mustang\/(?!28|33)/i;

function capFor(texture, image, isCanvas) {
  // A texture can ask for more (lettering that must stay readable): texture.userData.minCap
  const min = texture.userData?.minCap || 0;
  // (and one with no fine detail for less: texture.userData.maxCap)
  if (isCanvas) return Math.max(min, Math.min(texture.userData?.maxCap || CAP.canvas, CAP.canvas));
  const id = `${texture.name} ${image.src || ''}`;
  return Math.max(min, NEAR.test(id) ? CAP.near : CAP.plain);
}

function draw(into, image) {
  const g = into.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.clearRect(0, 0, into.width, into.height);
  g.drawImage(image, 0, 0, into.width, into.height);
  return into;
}

const swapped = new WeakMap(); // the original picture -> its small copy
function smaller(texture, image) {
  const isCanvas = typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement;
  const isStill = (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) ||
    (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement);
  if (!isCanvas && !isStill) return null;
  let small = swapped.get(image);
  if (small && !isCanvas) return { small, isCanvas };
  const w = image.width, h = image.height, cap = capFor(texture, image, isCanvas);
  if (!w || !h || Math.max(w, h) <= cap) return null;
  const k = cap / Math.max(w, h);
  if (!small) {
    small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(w * k)); small.height = Math.max(1, Math.round(h * k));
    swapped.set(image, small);
  }
  draw(small, image); // (a canvas is drawn again each time: it may have been repainted)
  return { small, isCanvas };
}

/** Call once, after renderer.init() and before anything is drawn */
export function installTextureBudget(renderer) {
  const textures = renderer._textures, backend = renderer.backend;
  if (!textures) return;

  // A resized target is disposed and built again, which left its old multisampled buffers on the GPU
  const destroyRenderTarget = textures._destroyRenderTarget;
  textures._destroyRenderTarget = function (target) {
    backend.textureUtils?.deallocateRenderBuffers?.(target);
    return destroyRenderTarget.call(this, target);
  };
  const updateRenderTarget = textures.updateRenderTarget;
  textures.updateRenderTarget = function (target, ...rest) {
    const data = this.get(target);
    if (data.width !== undefined && (data.width !== target.width || data.height !== target.height)) {
      backend.textureUtils?.deallocateRenderBuffers?.(target);
    }
    return updateRenderTarget.call(this, target, ...rest);
  };

  if (!CAPPED) return;
  const updateTexture = textures.updateTexture;
  textures.updateTexture = function (texture, options) {
    const data = this.get(texture);
    const due = !(data.initialized === true && data.version === texture.version);
    const source = texture.source;
    if (!due || !source?.data || texture.isRenderTargetTexture || texture.isDepthTexture || texture.isFramebufferTexture ||
      texture.isDataTexture || texture.isCubeTexture || texture.isCompressedTexture || texture.isVideoTexture ||
      texture.mipmaps?.length) return updateTexture.call(this, texture, options);
    const image = source.data, s = smaller(texture, image);
    if (!s) return updateTexture.call(this, texture, options);
    source.data = s.small;
    try {
      return updateTexture.call(this, texture, options);
    } finally {
      // A canvas goes back (its owner repaints it); a loaded picture is not needed again, so its memory is freed
      if (s.isCanvas) source.data = image;
      else image.close?.();
    }
  };
}

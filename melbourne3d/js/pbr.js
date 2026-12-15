import * as THREE from 'three/webgpu';
import {
  float, uniform, vec2, vec3, vec4, texture, positionWorld, normalWorldGeometry, cameraViewMatrix,
  abs, step, mix, clamp, sign, normalize, length, smoothstep, cameraPosition
} from 'three/tsl';
import { QUALITY, HEAVY_FX } from './quality.js';
import { hvMix } from './post-processing.js';

// Photo-scanned PBR materials (CC0 ambientCG, see CREDITS.md) shared by the road, footpath, park and facade materials.
// Every layer is sampled in world space (so UVs never stretch on merged meshes), mipmapped and anisotropic, and is
// applied as a *detail* layer: colour as ratio-to-mean modulation of the existing procedural colour (so wet/stain/paint
// logic is kept), roughness as a ratio, normal as a perturbation added to the existing normal.
//   ?nopbr      disables everything (before/after comparisons)
//   quality low colour only (no normal / roughness maps)

export const PBR_ON = typeof location === 'undefined' || (HEAVY_FX && !new URLSearchParams(location.search).has('nopbr'));
export const PBR_FULL = PBR_ON && QUALITY !== 'low';

const BASE = new URL('../assets/pbr/', import.meta.url).href;
// Linear-space mean colour and mean roughness of each set
const MEAN = {
  asphalt: [[0.193, 0.193, 0.193], 0.524],
  paver: [[0.363, 0.336, 0.277], 0.527],
  cobble: [[0.105, 0.111, 0.111], 0.721],
  grass: [[0.125, 0.159, 0.035], 0.263],
  brick: [[0.253, 0.168, 0.105], 0.599],
  concrete: [[0.482, 0.482, 0.482], 0.516],
  render: [[0.682, 0.653, 0.627], 0.79],
  tiles: [[0.275, 0.106, 0.057], 0.677],
  corrugated: [[0.23, 0.228, 0.227], 0.474],
  sandstone: [[0.429, 0.376, 0.223], 0.647],
  bluestone: [[0.162, 0.153, 0.117], 0.729],
  panel: [[0.12, 0.109, 0.1], 0.698],
  paint: [[0.515, 0.521, 0.491], 0.514],
  glass: [[0.061, 0.074, 0.087], 0.055]
};

// Poly Haven CC0 ground detail (assets/textures/polyhaven/, see CREDITS.md): asphalt_02, cobblestone_pavement and
// concrete_pavement, blended into the road, footpath, kerb and laneway shaders as world-space detail that fades to the
// procedural look with distance. On every tier (colour only on low); ?notex turns it off (before/after comparisons).
export const PH_ON = typeof location === 'undefined' || !new URLSearchParams(location.search).has('notex');
const PH_FULL = PH_ON && QUALITY !== 'low';
const PH_BASE = new URL('../assets/textures/polyhaven/', import.meta.url).href;
// Runtime master strength of the Poly Haven layer (1 = on); window.__phMix.value = 0 turns it off live for before/after shots
const phMix = uniform(1);
if (typeof window !== 'undefined') window.__phMix = phMix;
const PH = {
  asphalt: ['asphalt_02', [0.112, 0.11, 0.098], 0.77],
  stone: ['cobblestone_pavement', [0.151, 0.126, 0.099], 0.944],
  concrete: ['concrete_pavement', [0.217, 0.178, 0.136], 0.862]
};

const _loader = new THREE.TextureLoader();
const _cache = new Map();
function loadTex(name, file, base = BASE) {
  const key = name + '/' + file;
  let t = _cache.get(base + key);
  if (!t) {
    t = _loader.load(base + key + '.jpg');
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = file === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    _cache.set(base + key, t);
  }
  return t;
}

export function pbrTexture(name, file) { return loadTex(name, file); }

function build(name, uvNode, deltaWorld, strength, normalK) {
  const [mc, mr] = MEAN[name];
  const c = texture(loadTex(name, 'color'), uvNode).rgb;
  const ratio = clamp(c.div(vec3(mc[0], mc[1], mc[2])), 0.25, 2.6);
  const out = { colorRatio: mix(vec3(1.0), ratio, strength), roughRatio: float(1.0), normalDelta: vec3(0.0), raw: c };
  if (PBR_FULL) {
    const r = texture(loadTex(name, 'rough'), uvNode).r;
    out.roughRatio = mix(float(1.0), clamp(r.div(mr), 0.4, 1.6), strength);
    const n = texture(loadTex(name, 'normal'), uvNode).rg.mul(2.0).sub(1.0).mul(normalK);
    out.normalDelta = cameraViewMatrix.mul(vec4(deltaWorld(n), 0.0)).xyz;
  }
  return out;
}

/** Up-facing ground layer in world xz, `metres` per texture repeat. */
export function pbrGround(name, metres, strength = 1.0, normalK = 0.8) {
  return build(name, positionWorld.xz.div(metres), (n) => vec3(n.x, 0.0, n.y), strength, normalK);
}

/** Wall layer: world xy or zy picked by facing, `metres` per repeat (u across, v up). */
export function pbrWall(name, metres, strength = 1.0, normalK = 0.8) {
  const ng = normalWorldGeometry;
  const alongX = step(abs(ng.x), abs(ng.z)); // 1 when the wall faces +-z (runs along x)
  const u = mix(positionWorld.z, positionWorld.x, alongX);
  const uvNode = vec2(u, positionWorld.y).div(Array.isArray(metres) ? vec2(metres[0], metres[1]) : metres); // metres or [across, up]
  const sg = mix(sign(ng.x), sign(ng.z), alongX);
  return build(name, uvNode, (n) => mix(vec3(0.0, n.y, n.x.mul(sg)), vec3(n.x.mul(sg), n.y, 0.0), alongX), strength, normalK);
}

/** Add a layer's normal perturbation to an existing view-space normal. */
export function pbrNormal(baseViewNormal, layer, amount = 1.0) {
  return normalize(baseViewNormal.add(layer.normalDelta.mul(amount)));
}

/**
 * Poly Haven detail layer on the ground (same shape as pbrGround). `metres` per repeat; the layer fades out between
 * `fadeNear` and `fadeFar` metres from the camera (ratios go to 1, normal to 0), so no tiling shows far away.
 * Low tier samples the colour map only.
 */
export function phGround(key, metres, strength = 0.8, normalK = 0.8, fadeNear = 25, fadeFar = 90) {
  const [slug, mc, mr] = PH[key];
  const uv = positionWorld.xz.div(metres);
  const fade = float(1.0).sub(smoothstep(fadeNear, fadeFar, length(positionWorld.sub(cameraPosition))));
  const k = fade.mul(strength).mul(phMix);
  const c = texture(loadTex(slug, 'color', PH_BASE), uv).rgb;
  const ratio = clamp(c.div(vec3(mc[0], mc[1], mc[2])), 0.3, 2.4);
  const out = { colorRatio: mix(vec3(1.0), ratio, k), roughRatio: float(1.0), normalDelta: vec3(0.0) };
  if (PH_FULL) {
    const r = texture(loadTex(slug, 'rough', PH_BASE), uv).r;
    out.roughRatio = mix(float(1.0), clamp(r.div(mr), 0.5, 1.5), k);
    const n = texture(loadTex(slug, 'normal', PH_BASE), uv).rg.mul(2.0).sub(1.0).mul(normalK).mul(fade).mul(phMix);
    out.normalDelta = cameraViewMatrix.mul(vec4(vec3(n.x, 0.0, n.y), 0.0)).xyz;
  }
  return out;
}

/** Multiply two detail layers together (either may be null); returns null when both are. */
export function combineLayers(a, b) {
  if (!a || !b) return a || b || null;
  return { colorRatio: a.colorRatio.mul(b.colorRatio), roughRatio: a.roughRatio.mul(b.roughRatio), normalDelta: a.normalDelta.add(b.normalDelta) };
}

// Highvale photo ground (assets/highvale/, from the owner's Highvale): asphalt, concrete and grass photos sampled in world
// space at two scales (the second, ~4x finer, hides the repeat), faded out with distance. Follows the Highvale look toggle
// (hvMix 0 = Classic = ratios 1, no normal). Low samples colour only. ?nohvtex switches it off.
export const HV_ON = PH_ON && !(typeof location !== 'undefined' && new URLSearchParams(location.search).has('nohvtex'));
const HV_BASE = new URL('../assets/highvale/', import.meta.url).href;
const HV = {
  asphalt: ['asphalt.webp', [0.076, 0.071, 0.065]],
  concrete: ['concrete.jpg', [0.183, 0.17, 0.126]],
  grass: ['grass.jpg', [0.316, 0.233, 0.104]]
};
const _hvCache = new Map();
function hvTex(file, srgb = true) {
  let t = _hvCache.get(file);
  if (!t) {
    t = _loader.load(HV_BASE + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = QUALITY === 'low' ? 2 : 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    _hvCache.set(file, t);
  }
  return t;
}
export function hvGround(key, metres, strength = 0.7, normalK = 0.5, fadeNear = 30, fadeFar = 120) {
  if (!HV_ON) return null;
  const [file, mc] = HV[key];
  const fade = float(1.0).sub(smoothstep(fadeNear, fadeFar, length(positionWorld.sub(cameraPosition))));
  const k = fade.mul(strength).mul(hvMix);
  const tex = hvTex(file);
  const mean = vec3(mc[0], mc[1], mc[2]);
  const uv1 = positionWorld.xz.div(metres);
  const uv2 = positionWorld.xz.div(metres * 0.23).add(vec2(0.37, 0.61));
  const r1 = clamp(texture(tex, uv1).rgb.div(mean), 0.3, 2.4);
  const r2 = clamp(texture(tex, uv2).rgb.div(mean), 0.3, 2.4);
  const out = { colorRatio: mix(vec3(1.0), r1, k).mul(mix(vec3(1.0), r2, k.mul(0.6))), roughRatio: float(1.0), normalDelta: vec3(0.0) };
  if (PH_FULL && key === 'asphalt') {
    // Highvale's tileable asphalt detail normal, at both scales
    const nt = hvTex('asphalt-detail-nor.jpg', false);
    const n = texture(nt, uv1.mul(1.7)).rg.add(texture(nt, uv2.mul(1.3)).rg).mul(1.0).sub(1.0).mul(normalK).mul(fade).mul(hvMix);
    out.normalDelta = cameraViewMatrix.mul(vec4(vec3(n.x, 0.0, n.y), 0.0)).xyz;
  }
  return out;
}

// Graphics quality: 'low', 'medium' or 'high': ?quality= or the player's saved choice (the Graphics menu in the
// toolbar), else by the GPU (phones and integrated laptop GPUs: Low, see detectGpu). Changing it reloads the page. The frame-rate governor (main.js) keeps it playable
// on weaker GPUs; Low and Medium are there to pick when it isn't enough.
//
//   low:    1 px per CSS px, 4x edge smoothing (MSAA; not on phones), no screen-space reflections, bloom or grade pass (direct render with
//           tone mapping), no sun shadows, short draw distance, simpler trees sooner, 100 cars and 190 people
//   medium: up to 1.5x, bloom and grade but no reflections, 1024 px shadow cascades, 130 cars and 240 people
//   high:   up to 2x device pixels, Slop New York's full pipeline
// Every level also scales its resolution down (and back up) by itself to hold a playable frame rate (main.js).

const LEVELS = ['low', 'medium', 'high'];
const KEY = 'gta-melbourne-quality';
const AUTO_KEY = 'gta-melbourne-quality-auto';

function detectGpu() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { name: '', level: 'low' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    let level = 'medium', lite = false;
    if (/NVIDIA|GeForce|Quadro|RTX|GTX|Radeon RX|Radeon Pro|Arc\b|Intel\(R\) Arc/i.test(name)) level = 'high';
    // Laptop integrated graphics (Intel UHD / Iris Xe, AMD Vega / Radeon Graphics APUs): Low-lite (see LITE below)
    else if (/Intel|HD Graphics|UHD|Iris|Radeon\(TM\) (Graphics|R[2-7]|Vega)|Radeon Graphics|Vega/i.test(name)) { level = 'low'; lite = true; }
    if (/Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Software|Microsoft Basic/i.test(name)) { level = 'low'; lite = false; }
    return { name, level, lite };
  } catch {
    return { name: '', level: 'low' };
  }
}

export const IS_MOBILE = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent || '') ||
  (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints || 0) > 1);

export const IS_SAFARI_IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent || '') ||
  (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent || '') && /Apple/.test(navigator.vendor || '')) ||
  (/Macintosh/.test(navigator.userAgent || '') && (navigator.maxTouchPoints || 0) > 1));

function choose() {
  const fromUrl = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('quality') : null;
  // 'potato' is Low with everything turned further down (see POTATO below), so it runs as level 'low'
  if (fromUrl === 'potato') return { level: 'low', source: 'url', gpu: '', potato: true };
  if (LEVELS.includes(fromUrl)) return { level: fromUrl, source: 'url', gpu: '' };
  let saved = null, auto = null;
  try { saved = localStorage.getItem(KEY); auto = localStorage.getItem(AUTO_KEY); } catch { /* storage unavailable */ }
  // A manual pick (the Graphics menu) wins and is never stepped down automatically
  if (saved === 'potato') return { level: 'low', source: 'saved', gpu: '', potato: true };
  if (LEVELS.includes(saved)) return { level: saved, source: 'saved', gpu: '' };
  // Result of an earlier automatic step-down that needed a rebuild (so it doesn't loop on every visit)
  if (LEVELS.includes(auto)) return { level: IS_MOBILE && auto === 'high' ? 'low' : auto, source: 'auto', gpu: '', lite: auto === 'low' && detectGpu().lite };
  // No choice yet: phones, tablets and touch devices start on Low; otherwise the GPU decides (weak or unknown: Low or
  // Medium, discrete: High). The auto step-down (main.js) lowers it further if the frame rate stays under 40.
  const gpu = detectGpu();
  return { level: IS_MOBILE ? 'low' : gpu.level, source: 'default', gpu: gpu.name, lite: !IS_MOBILE && gpu.lite };
}

const picked = choose();
export const QUALITY = picked.level;
export const QUALITY_SOURCE = picked.source;
export const GPU_NAME = picked.gpu;
/** Potato: the setting below Low for very old phones, only ever picked by hand. QUALITY stays 'low' */
export const POTATO = !!picked.potato;
/** Low-lite: the default on laptop integrated GPUs (Intel UHD / Iris Xe, AMD Vega), or ?lite with Low. Low (1 px per CSS
 *  px, no post FX, no shadows, light building shading) with a shorter view: fewer draw calls (budget ~300) and triangles. */
export const LITE = QUALITY === 'low' && (!!picked.lite || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('lite')));

const SETTINGS = {
  low: {
    pixelRatio: 1.0, minPixelRatio: 0.75, antialias: true, postFX: 'none', shadows: false, shadowTile: 0,
    cameraFar: 3500, fogScale: 2.6, cars: 100, buses: 5, peds: 190, treeLod: 0.45, treeDist: 0.35, cullScale: 0.5, viewDist: 1500
  },
  medium: {
    pixelRatio: 1.5, minPixelRatio: 0.75, antialias: true, postFX: 'bloom', shadows: true, shadowTile: 1024,
    cameraFar: 12000, fogScale: 1.7, cars: 130, buses: 8, peds: 240, treeLod: 0.75, treeDist: 0.65, cullScale: 0.8, viewDist: 2500
  },
  high: {
    pixelRatio: 2.0, minPixelRatio: 0.75, antialias: true, postFX: 'full', shadows: true, shadowTile: 2048,
    cameraFar: 60000, fogScale: 1.4, cars: 200, buses: 12, peds: 340, treeLod: 1.0, treeDist: 1.0, cullScale: 1.0, viewDist: Infinity
  }
};
// Phone profile (IS_MOBILE with Medium or High picked by hand or remembered): High at desktop settings froze phones at
// 1-5 fps (60 km view, 200 cars, 2048 shadows, MSAA, full post). So a phone gets a capped view (cameraFar matched), about
// 60% of the desktop traffic and people, 1024 shadow tiles, no MSAA/TRAA and the SSR, AO and bloom buffers smaller still
// (postScale: x0.75 on the 0.5 and 0.35 they already have). Desktop is unchanged. Ideas after Threejs-Punk's performanceProfile (MIT, see CREDITS.md).
const PHONE = {
  medium: { viewDist: 1800, cameraFar: 2200, cars: 78, buses: 5, peds: 144, shadowTile: 1024, antialias: false, postScale: 0.75 },
  high: { viewDist: 2500, cameraFar: 3000, cars: 120, buses: 7, peds: 204, shadowTile: 1024, antialias: false, postScale: 0.75 }
};
const LITE_OVERRIDES = { viewDist: 1200, cullScale: 0.4, treeDist: 0.3 };
export const Q = { ...SETTINGS[QUALITY], postScale: 1, density: 1, shadowReach: 1, ...(IS_MOBILE ? { antialias: false, ...PHONE[QUALITY] } : {}), ...(LITE ? LITE_OVERRIDES : {}) }; // density: live traffic/pedestrian multiplier (frame-rate governor)
// Phones: bloom (a 5-level blur chain plus the grade pass) is opt-in with ?bloom; without it a phone on Medium renders
// straight to the screen with tone mapping, like Low. (The post pass itself can't be timed under swiftshader.)
const PHONE_BLOOM = typeof location !== 'undefined' && new URLSearchParams(location.search).has('bloom');
if (IS_MOBILE && Q.postFX === 'bloom' && !PHONE_BLOOM) Q.postFX = 'none';
// Phones that draw straight to the screen do get 4x edge smoothing (a phone's GPU does it in its tile memory, for little): without it every
// building edge was a staircase. ?noaa turns it off. Not the Lite tier.
if (IS_MOBILE && Q.postFX === 'none' && !LITE && !new URLSearchParams(location.search).has('noaa')) Q.antialias = true;
// Render scale is relative to the device pixel ratio (sharp on retina/phone screens): the tier value is a cap
// (high 2, medium 1.5, low 1 = at least one pixel per CSS pixel); never below 0.75 CSS px, even when stepping down.
const DPR = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
// Phones render at 1.0 on every tier (the Medium/High 1.5-2.0 caps cost a phone 2-4x the pixels); the "Sharper (higher
// resolution)" option in the Graphics menu (or ?sharper, ?nosharper) allows up to 1.5. The frame-rate governor (main.js)
// only ever moves the scale between minPixelRatio and this cap, so the two don't fight.
const SHARPER_KEY = 'gta-melbourne-sharper';
export const SHARPER = (() => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  if (q.has('nosharper')) return false;
  if (q.has('sharper')) return true;
  try { return localStorage.getItem(SHARPER_KEY) === '1'; } catch { return false; }
})();
export function setSharper(on) {
  try { localStorage.setItem(SHARPER_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
  const url = new URL(location.href);
  url.searchParams.delete('sharper'); url.searchParams.delete('nosharper');
  location.href = url.toString();
}
function scaleFor(t) {
  let cap = Math.min(t.pixelRatio, 1.5); // never above 1.5 even on High (phones and laptops)
  if (IS_MOBILE) cap = SHARPER ? 1.6 : 1.3; // phones: 1.3 (1.0 looked blurry on a 3x screen), 1.6 with Sharper
  if (IS_SAFARI_IOS && cap > 1.25) cap = 1.25; // Safari / iOS: a static cap (Threejs-Punk: extra resolution freezes Safari)
  return { pixelRatio: cap === 1 ? 1 : Math.min(DPR, cap), minPixelRatio: IS_MOBILE ? 0.9 : t.minPixelRatio };
}
{ const r = scaleFor(LITE ? { ...SETTINGS[QUALITY], ...LITE_OVERRIDES } : SETTINGS[QUALITY]); Q.pixelRatio = Math.max(1, r.pixelRatio); Q.minPixelRatio = r.minPixelRatio; }
// Potato: fewer pixels, a short view with haze over its edge, few cars and people, thin trees and street things
if (POTATO) Object.assign(Q, { pixelRatio: 0.67, minPixelRatio: 0.55, antialias: false, viewDist: 600, cameraFar: 800, cullScale: 0.25,
  treeDist: 0.18, treeLod: 0.25, cars: 36, buses: 2, peds: 60 });
/** Fog density never goes under this (js/lighting.js), so the haze hides where Potato's view ends */
export const FOG_FLOOR = POTATO ? 0.0024 : 0;
// Today's heavy extras (PBR facades and roofs, HDRI lighting, new trees and water, GTAO) are High only
export const HEAVY_FX = QUALITY === 'high';

/** Manual pick (URL or the Graphics menu): never stepped down automatically */
export const MANUAL_QUALITY = QUALITY_SOURCE === 'url' || QUALITY_SOURCE === 'saved';
/** Distress: median fps under this for DISTRESS_SECS drops the tier (a manual pick too), see main.js */
export const DISTRESS_FPS = 20, DISTRESS_SECS = 4;
/** Sustained-low-fps threshold: 25 on phones, 40 elsewhere */
export const LOW_FPS = IS_MOBILE ? 25 : 40;

/** Remember an automatic step-down (kept apart from the player's own choice) */
export function rememberAutoQuality(level) {
  try { localStorage.setItem(AUTO_KEY, level); } catch { /* storage unavailable */ }
}
/** The next tier down from `level`, or null */
export function lowerTier(level) { const i = LEVELS.indexOf(level); return i > 0 ? LEVELS[i - 1] : null; }
/** The player's pick was too heavy: save the lower tier as their choice and reload (main.js shows the toast once) */
export function reloadLowered(level) {
  try { localStorage.setItem(KEY, level); sessionStorage.setItem('gta-melbourne-lowered', level); } catch { /* storage unavailable */ }
  const url = new URL(location.href);
  url.searchParams.delete('quality');
  location.href = url.toString();
}
/** The lowered-tier toast text to show after the reload (once), or '' */
export function takeLoweredNotice() {
  try {
    const l = sessionStorage.getItem('gta-melbourne-lowered');
    if (!l) return '';
    sessionStorage.removeItem('gta-melbourne-lowered');
    return `Too heavy for this device: lowered to ${l[0].toUpperCase()}${l.slice(1)}`;
  } catch { return ''; }
}
/** Reload with an automatic tier (only for what cannot be applied live: high -> medium) */
export function reloadWithAutoQuality(level) {
  rememberAutoQuality(level);
  const url = new URL(location.href);
  url.searchParams.delete('quality');
  location.href = url.toString();
}
/** Apply a tier's cheap settings live onto Q (view distance, fog, camera far, render scale, shadows flag) */
export function applyTierLive(level) {
  const t = SETTINGS[level];
  const ph = IS_MOBILE ? (PHONE[level] || {}) : {};
  Object.assign(Q, { viewDist: ph.viewDist ?? t.viewDist, fogScale: t.fogScale, cameraFar: ph.cameraFar ?? t.cameraFar, shadows: t.shadows, postFX: IS_MOBILE && t.postFX === 'bloom' && !PHONE_BLOOM ? 'none' : t.postFX, treeDist: t.treeDist, cullScale: t.cullScale });
  const r = scaleFor(t); Q.pixelRatio = Math.max(1, r.pixelRatio); Q.minPixelRatio = r.minPixelRatio;
}

/** Save a level and reload with it */
export function setQuality(level) {
  if (level !== 'potato' && !LEVELS.includes(level)) return;
  try { localStorage.setItem(KEY, level); } catch { /* storage unavailable */ }
  const url = new URL(location.href);
  url.searchParams.delete('quality');
  location.href = url.toString();
}
export const QUALITY_LEVELS = LEVELS;

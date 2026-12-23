import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  uniform,
  float,
  vec2,
  vec3,
  vec4,
  dot,
  mix,
  min,
  max,
  pow,
  smoothstep,
  length,
  screenUV,
  screenSize,
  clamp,
  exp,
  abs
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { Q } from './quality.js';
import { settings } from './settings.js';
import { setFilmLook } from './film-look.js';

// Scene-linear color grading and lens bloom, composed in the existing final render pass.

// Exposure and white balance belong to the camera, independently of the physical lighting presets.
// Keep exposure restrained for ACES; stronger bloom stays selective so midtones retain their contrast.
const LOOKS = {
  golden:   { exposure: 1.04, contrast: 1.12, saturation: 1.08, balance: [1.045, 1.00, 0.955], bloom: 0.26, threshold: 1.45 },
  midday:   { exposure: 1.00, contrast: 1.10, saturation: 1.06, balance: [1.015, 1.00, 0.985], bloom: 0.18, threshold: 1.35 },
  twilight: { exposure: 1.06, contrast: 1.10, saturation: 1.08, balance: [1.025, 0.995, 1.015], bloom: 0.28, threshold: 1.05 },
  midnight: { exposure: 1.04, contrast: 1.08, saturation: 1.06, balance: [0.985, 1.00, 1.035], bloom: 0.30, threshold: 1.00 }
};

// Highvale look (the owner's Highvale, tools/highvale-src/src/finish.js; default on, "Classic look" in the Graphics menu
// turns it off): its per-sky film grade (cool shadow / warm highlight split, saturation, a contrast with a toe that keeps
// deep shade readable, lifted blacks), its stronger lens falloff, GTAO contact shading on High, and the sun's halo and
// horizontal streak when the sun disc is in view. hvMix eases 0..1 so switching never pops.
// Rows: shadow tint, highlight tint, saturation, contrast, toe, lift, vignette, exposure (Highvale's skies:
// midday = Alpine sun, golden = Golden hour, twilight = between Golden and Blue hour, midnight = Blue hour)
const FILM = {
  midday:   [[0.94, 0.98, 1.06], [1.08, 1.03, 0.94], 1.04, 1.12, 0.60, 0.001, 0.10, 1.00],
  golden:   [[0.92, 0.97, 1.08], [1.10, 1.02, 0.88], 1.04, 1.16, 0.80, 0.0015, 0.18, 1.12],
  twilight: [[0.91, 0.975, 1.11], [1.07, 1.01, 0.91], 1.02, 1.14, 0.85, 0.003, 0.20, 1.08],
  midnight: [[0.90, 0.98, 1.14], [1.04, 1.00, 0.94], 1.00, 1.12, 0.95, 0.005, 0.22, 1.06]
};
const hvOn = () => settings.get('highvaleLook');
export const hvMix = uniform(hvOn() ? 1 : 0);

// GTAO contact shadows multiplied into the lit colour, then SMAA (medium) or TRAA (high, needs a velocity MRT target).
// ?ao switches GTAO on (off by default), ?noaa switches the anti-aliasing off. Returns the colour to feed the grade/bloom.
function createScreenEffects(scenePass, camera, tier) {
  const qs = new URLSearchParams(location.search);
  let color = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  // GTAO: on High with the Highvale look (its screen-space contact shading), or ?ao; ?nogtao turns it off. It costs a
  // half-res depth+normal pass with 8-12 taps per pixel, so Medium, Low and phones (postScale < 1) never build it.
  if (tier === 'full' && (qs.has('ao') || (hvOn() && Q.postScale === 1)) && !qs.has('nogtao')) {
    const normal = tier === 'full' ? scenePass.getTextureNode('normal') : null;
    const aoPass = ao(depth, normal, camera);
    aoPass.resolutionScale = 0.5 * Q.postScale; // phones: smaller still (js/quality.js)
    aoPass.radius.value = 1.1;
    aoPass.thickness.value = 1.2;
    aoPass.distanceExponent.value = 1.3;
    aoPass.distanceFallOff.value = 0.8;
    aoPass.scale.value = 1.15;
    aoPass.samples.value = Q.postScale < 1 ? 8 : tier === 'full' ? 12 : 8;
    // Mix toward white so AO deepens contact areas without crushing midtones.
    // Never on the sky: GTAO returns garbage at the far plane (either depth convention), which greyed the midday sky
    const notSky = depth.r.greaterThan(0.999999).or(depth.r.lessThan(0.000001)).select(float(0), float(1));
    const aoTerm = mix(float(1), aoPass.getTextureNode().r, (qs.has('ao') ? float(0.85) : hvMix.mul(0.75)).mul(notSky));
    color = vec4(color.rgb.mul(aoTerm), color.a);
  }
  if (!qs.has('noaa') && Q.postScale === 1) { // (phones: no MSAA, SMAA or TRAA)
    color = tier === 'full' ? traa(color, depth, scenePass.getTextureNode('velocity'), camera) : smaa(color);
  }
  color.hvDepth = depth; // (the Highvale sun glare checks the sky is open at the sun)
  return color;
}

function createPostProcessing(renderer, sceneColor, reflections) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Exposure is applied before bloom so its threshold follows the image's exposed brightness.
  // RenderPipeline performs ACES and the output color-space conversion exactly once, after this graph.
  renderer.toneMappingExposure = 1.0;

  const exposure = uniform(1.0);
  const contrast = uniform(1.0);
  const saturation = uniform(1.0);
  const balance = uniform(new THREE.Vector3(1, 1, 1));
  // Skyline look (the owner's Skyline Run, melbourne3d/skyline/src/graphics.js): uniforms driven by setLook() each frame.
  //   look: grade + vignette + anamorphic bloom (0..1); blur: radial speed blur; aberration: chromatic fringe; night: streak gain
  const look = uniform(0), blurAmt = uniform(0), caAmt = uniform(0), night = uniform(0);
  const full = Q.postFX === 'full';
  // Highvale film (see FILM): uniforms set per sky preset
  const hvDark = uniform(new THREE.Vector3(1, 1, 1)), hvLight = uniform(new THREE.Vector3(1, 1, 1));
  const hvEmulsion = uniform(new THREE.Vector4(1, 1, 0.5, 0)), hvVignette = uniform(0.3), hvExposure = uniform(1);
  const sunScreen = uniform(new THREE.Vector3(0.5, 0.5, 0)); // uv x, y and strength (0: off screen, night)
  const depthTex = sceneColor.hvDepth || null;
  const sceneTex = sceneColor.getTextureNode ? sceneColor.getTextureNode() : null;
  const BLUR_TAPS = full ? 6 : 4;
  // Radial motion blur from the screen centre (pixels move outwards when driving forwards), plus a tiny red/blue split.
  // The branch is on a uniform, so it is skipped entirely (no taps) when parked or walking.
  const lookColor = sceneTex ? Fn(() => {
    const base = sceneColor.rgb.toVar();
    const d = screenUV.sub(0.5);
    const edge = dot(d, d).mul(4.0); // 0 centre .. 2 corners
    If(blurAmt.greaterThan(0.004), () => {
      const acc = vec3(0).toVar();
      for (let i = 0; i < BLUR_TAPS; i++) {
        const t = (i + 0.5) / BLUR_TAPS;
        acc.addAssign(sceneTex.sample(vec2(0.5).add(d.mul(float(1).sub(blurAmt.mul(t).mul(0.5).mul(float(0.25).add(edge.mul(0.75))))))).level(0).rgb);
      }
      base.assign(mix(base, acc.div(BLUR_TAPS), clamp(blurAmt.mul(8.0), 0, 1)));
    });
    If(caAmt.greaterThan(0.0004), () => {
      const off = d.mul(caAmt.mul(edge));
      base.r.assign(mix(base.r, sceneTex.sample(screenUV.add(off)).level(0).r, 0.85));
      base.b.assign(mix(base.b, sceneTex.sample(screenUV.sub(off)).level(0).b, 0.85));
    });
    return base;
  })() : sceneColor.rgb;
  const exposed = max(lookColor.add(reflections.rgb), vec3(0)).mul(exposure.mul(mix(float(1), hvExposure, hvMix)).mul(float(1).add(look.mul(0.12)))).mul(balance);

  // Limit only bloom's peak radiance, scaling RGB together to retain neon and lamp colors.
  // The original HDR image keeps its full range for the tone mapper's highlight shoulder.
  const peak = max(max(exposed.r, exposed.g), exposed.b);
  const bloomInput = vec4(exposed.mul(float(8.0).div(max(peak, 8.0))), 1.0);
  const bloomPass = bloom(bloomInput, 0.24, 0.40, 1.20);
  bloomPass.smoothWidth.value = 0.30;
  bloomPass.setResolutionScale(0.35 * Q.postScale);

  // Anamorphic-ish streaks: the (blurred, low-res) bloom smeared sideways, blue-tinted, strongest on night lights.
  const bloomTex = bloomPass.getTextureNode();
  const streak = Fn(() => {
    const sum = vec3(0).toVar();
    const taps = [[0.012, 0.9], [0.03, 0.7], [0.06, 0.5], [0.10, 0.32], [0.15, 0.18]];
    for (const [o, w] of taps) {
      sum.addAssign(bloomTex.sample(screenUV.add(vec2(o, 0))).level(0).rgb.mul(w));
      sum.addAssign(bloomTex.sample(screenUV.sub(vec2(o, 0))).level(0).rgb.mul(w));
    }
    return sum.mul(vec3(0.75, 0.95, 1.35));
  });

  const outputNode = Fn(() => {
    const color = exposed.add(bloomPass.rgb.mul(float(1).add(look.mul(0.35)))).toVar();
    If(look.mul(night).greaterThan(0.01), () => {
      color.addAssign(streak().mul(look.mul(night).mul(0.30)));
    });
    // Highvale sun: a soft halo and a thin horizontal streak round the sun disc (finish.js), only while the sky at the
    // sun is open (five depth taps at the far plane, either depth convention) and the sun is on screen.
    if (depthTex) {
      If(sunScreen.z.mul(hvMix).greaterThan(0.001), () => {
        const sky = (o) => { const z = depthTex.sample(sunScreen.xy.add(o)).level(0).r; return z.greaterThan(0.999999).or(z.lessThan(0.000001)).select(float(1), float(0)); };
        const q = vec2(screenSize.y.div(screenSize.x), 1).mul(0.003);
        const open = sky(vec2(0)).mul(0.36).add(sky(q).add(sky(q.negate())).add(sky(vec2(q.x, q.y.negate()))).add(sky(vec2(q.x.negate(), q.y))).mul(0.16));
        const ray = screenUV.sub(sunScreen.xy).mul(vec2(screenSize.x.div(screenSize.y), 1));
        const core = dot(ray, ray);
        const halo = float(0.28).div(float(1).add(core.mul(290)));
        const streakS = exp(abs(ray.y).mul(-279).sub(abs(ray.x).mul(9))).mul(0.18);
        color.addAssign(vec3(1.0, 0.79, 0.54).mul(halo.add(streakS)).mul(open.mul(sunScreen.z).mul(hvMix)));
      });
    }
    const classic = color.toVar();
    const luma = dot(color, vec3(0.2126, 0.7152, 0.0722)).toVar();

    // Gentle cool shadow / warm highlight separation; multiply rather than lifting the black level.
    const shadows = mix(vec3(0.965, 1.005, 1.045), vec3(1), smoothstep(0.02, 0.60, luma));
    const highlights = mix(vec3(1), vec3(1.035, 1.005, 0.965), smoothstep(0.60, 3.0, luma));
    color.mulAssign(shadows.mul(highlights));
    // Skyline grade: cooler teal shadows, warmer highlights (its +/-.02 tints, as multipliers in linear light)
    color.mulAssign(mix(vec3(1), mix(vec3(0.972, 1.002, 1.028), vec3(1.014, 1.0, 0.99), smoothstep(0.05, 0.9, luma)), look));

    // Contrast pivots around middle gray and scales RGB together, avoiding per-channel gamma shifts.
    color.mulAssign(pow(max(luma, 0.0001).div(0.18), contrast.sub(1.0).add(look.mul(0.02))));
    const gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
    const chroma = max(max(color.r, color.g), color.b).sub(min(min(color.r, color.g), color.b));
    const vibrance = float(0.10).mul(float(1).sub(chroma.div(max(max(max(color.r, color.g), color.b), 0.0001))));
    color.assign(max(mix(vec3(gray), color, saturation.add(vibrance)), vec3(0)));

    // Highvale film (finish.js gradeScene): split tint, saturation, contrast about middle grey with a toe, black lift
    const hv = classic.toVar();
    const level = dot(hv, vec3(0.2126, 0.7152, 0.0722));
    hv.mulAssign(mix(hvDark, vec3(1), smoothstep(0.0, 0.30, level)).mul(mix(vec3(1), hvLight, smoothstep(0.35, 1.80, level))));
    hv.assign(max(mix(vec3(dot(hv, vec3(0.2126, 0.7152, 0.0722))), hv, hvEmulsion.x), vec3(0)));
    const grey = max(dot(hv, vec3(0.2126, 0.7152, 0.0722)), 0.0001);
    const toe = mix(float(1), smoothstep(0.004, 0.18, grey), hvEmulsion.z);
    hv.mulAssign(pow(grey.div(0.18), hvEmulsion.y.sub(1).mul(toe)));
    hv.addAssign(hvDark.mul(hvEmulsion.w).mul(float(1).sub(smoothstep(0.0, 0.1, grey))));
    // (the Skyline driving grade still rides on top)
    hv.mulAssign(mix(vec3(1), mix(vec3(0.972, 1.002, 1.028), vec3(1.014, 1.0, 0.99), smoothstep(0.05, 0.9, level)), look));
    color.assign(mix(color, hv, hvMix));

    // Normalize by the corner radius so the lens falloff remains subtle in portrait and landscape.
    const aspect = screenSize.x.div(screenSize.y);
    const radius = length(screenUV.sub(0.5).mul(vec2(aspect, 1))).div(length(vec2(aspect, 1).mul(0.5)));
    const skyV = radius.mul(radius).mul(radius).mul(radius).mul(0.14).mul(look); // Skyline: 1 - .052 * v^2 (corners about -21%)
    const classicV = float(1).sub(smoothstep(0.35, 1.0, radius).mul(0.12));
    const hvV = float(1).sub(smoothstep(0.62, 1.0, length(screenUV.sub(0.5)).mul(1.6)).mul(hvVignette)); // Highvale's optical falloff
    const vignette = mix(classicV, hvV, hvMix).sub(skyV);
    return vec4(color.mul(vignette), 1.0);
  })();

  function applyPreset(id) {
    setFilmLook(id); // (the last curve, shared with Low: js/film-look.js; what is here comes before it)
    const look = LOOKS[id] || LOOKS.golden;
    exposure.value = look.exposure;
    contrast.value = look.contrast;
    saturation.value = look.saturation;
    balance.value.set(...look.balance);
    bloomPass.strength.value = look.bloom;
    bloomPass.threshold.value = look.threshold;
    const [low, high, sat, con, toe, lift, edge, ev] = FILM[id] || FILM.golden;
    hvDark.value.set(...low); hvLight.value.set(...high);
    hvEmulsion.value.set(1 + (sat - 1) * 0.78, 1 + (con - 1) * 0.59, 0.43 + toe * 0.57, lift + 0.0013);
    hvVignette.value = 0.095 + edge * 0.89;
    hvExposure.value = ev;
    sunGain = id === 'golden' ? 1 : id === 'midday' ? 0.35 : 0;
  }
  let sunGain = 0;
  const _sv = new THREE.Vector3();
  /** Per frame: where the sun is on screen (sunDir: towards the sun, world space) and the Highvale/Classic blend */
  function setSun(dt, camera, sunDir) {
    const want = hvOn() ? 1 : 0;
    hvMix.value += (want - hvMix.value) * Math.min(1, dt * 4);
    if (Math.abs(want - hvMix.value) < 0.002) hvMix.value = want;
    const s = sunScreen.value;
    s.z = 0;
    if (!sunGain || !camera) return;
    _sv.copy(sunDir).transformDirection(camera.matrixWorldInverse);
    if (_sv.z >= -0.1) return;
    const e = camera.projectionMatrix.elements;
    s.x = 0.5 - 0.5 * e[0] * _sv.x / _sv.z;
    s.y = 0.5 + 0.5 * e[5] * _sv.y / _sv.z; // (screen uv: y down)
    const border = Math.min(s.x, 1 - s.x, s.y, 1 - s.y);
    s.z = THREE.MathUtils.smoothstep(border, 0.006, 0.09) * sunGain;
  }

  // Skyline look driver. enabled: the GFX toggle; active: driving a car; speed01 0..1 (of top speed), nitro 0..1.
  // Eases in and out so entering/leaving a car and nitro never pop. Low tier has no post pass at all (see main.js).
  let lookNow = 0, blurNow = 0, nightTarget = 0;
  function setLook(dt, enabled, active, speed01, nitro) {
    const k = 1 - Math.exp(-dt * 3);
    const lookT = enabled && active ? 1 : 0;
    lookNow += (lookT - lookNow) * k;
    const s = Math.min(1, Math.max(0, speed01));
    const blurT = lookT * (full ? 1 : 0.8) * (0.015 + 0.075 * s * s + 0.06 * nitro) * (s > 0.15 ? 1 : s / 0.15);
    blurNow += (blurT - blurNow) * (1 - Math.exp(-dt * 6));
    look.value = lookNow;
    blurAmt.value = blurNow * (sceneTex ? 1 : 0);
    caAmt.value = full ? lookNow * (0.002 + 0.006 * s + 0.004 * nitro) * (s > 0.2 ? 1 : 0) : 0;
    night.value = nightTarget;
  }

  applyPreset('golden');
  const baseApply = applyPreset;
  function applyPresetWithNight(id) { nightTarget = id === 'midnight' ? 1 : id === 'twilight' || id === 'dusk' ? 0.55 : 0; baseApply(id); night.value = nightTarget; }
  return { outputNode, applyPreset: applyPresetWithNight, setLook, setSun };
}

export { createPostProcessing, createScreenEffects };

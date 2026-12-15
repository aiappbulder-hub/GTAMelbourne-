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
  clamp
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { Q } from './quality.js';

// Scene-linear color grading and lens bloom, composed in the existing final render pass.

// Exposure and white balance belong to the camera, independently of the physical lighting presets.
// Keep exposure restrained for ACES; stronger bloom stays selective so midtones retain their contrast.
const LOOKS = {
  golden:   { exposure: 1.04, contrast: 1.12, saturation: 1.08, balance: [1.045, 1.00, 0.955], bloom: 0.24, threshold: 1.20 },
  midday:   { exposure: 1.00, contrast: 1.10, saturation: 1.06, balance: [1.015, 1.00, 0.985], bloom: 0.18, threshold: 1.35 },
  twilight: { exposure: 1.06, contrast: 1.10, saturation: 1.08, balance: [1.025, 0.995, 1.015], bloom: 0.28, threshold: 1.05 },
  midnight: { exposure: 1.04, contrast: 1.08, saturation: 1.06, balance: [0.985, 1.00, 1.035], bloom: 0.30, threshold: 1.00 }
};

// GTAO contact shadows multiplied into the lit colour, then SMAA (medium) or TRAA (high, needs a velocity MRT target).
// ?ao switches GTAO on (off by default), ?noaa switches the anti-aliasing off. Returns the colour to feed the grade/bloom.
function createScreenEffects(scenePass, camera, tier) {
  const qs = new URLSearchParams(location.search);
  let color = scenePass.getTextureNode('output');
  const depth = scenePass.getTextureNode('depth');
  if (tier === 'full' && qs.has('ao') && !qs.has('nogtao')) { // GTAO: off by default (it costs a depth+normal pass and 12 taps per pixel), ?ao turns it on (High only)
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
    const aoTerm = mix(float(1), aoPass.getTextureNode().r, 0.85);
    color = vec4(color.rgb.mul(aoTerm), color.a);
  }
  if (!qs.has('noaa') && Q.postScale === 1) { // (phones: no MSAA, SMAA or TRAA)
    color = tier === 'full' ? traa(color, depth, scenePass.getTextureNode('velocity'), camera) : smaa(color);
  }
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
  const exposed = max(lookColor.add(reflections.rgb), vec3(0)).mul(exposure.mul(float(1).add(look.mul(0.12)))).mul(balance);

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

    // Normalize by the corner radius so the lens falloff remains subtle in portrait and landscape.
    const aspect = screenSize.x.div(screenSize.y);
    const radius = length(screenUV.sub(0.5).mul(vec2(aspect, 1))).div(length(vec2(aspect, 1).mul(0.5)));
    const skyV = radius.mul(radius).mul(radius).mul(radius).mul(0.14).mul(look); // Skyline: 1 - .052 * v^2 (corners about -21%)
    const vignette = float(1).sub(smoothstep(0.35, 1.0, radius).mul(0.12)).sub(skyV);
    return vec4(color.mul(vignette), 1.0);
  })();

  function applyPreset(id) {
    const look = LOOKS[id] || LOOKS.golden;
    exposure.value = look.exposure;
    contrast.value = look.contrast;
    saturation.value = look.saturation;
    balance.value.set(...look.balance);
    bloomPass.strength.value = look.bloom;
    bloomPass.threshold.value = look.threshold;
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
  return { outputNode, applyPreset: applyPresetWithNight, setLook };
}

export { createPostProcessing, createScreenEffects };

// The street look: what every graphics setting's picture goes through last, in place of three's plain ACES curve (so Low, which has no
// post passes, gets it for free with the tone mapping it already does). After the GTA IV school: muted colour, soft contrast with shade
// you can still see into, blacks that are never quite black, warm dusty lights over cool shadows, a slight lens falloff and fine grain.
// `?rawlook` leaves the old picture, for comparing.
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec2, vec3, float, dot, mix, smoothstep, screenUV, screenCoordinate, fract, sin, time, floor, clamp, pow, max, acesFilmicToneMapping } from 'three/tsl';

//            saturation, shade opened, black lift, tint of the lights, tint of the shade, exposure
const LOOK = {
  golden:   [0.80, 0.86, 0.0060, [1.045, 1.000, 0.910], [0.985, 1.000, 1.030], 0.94],
  midday:   [0.80, 0.88, 0.0055, [1.025, 1.005, 0.940], [0.985, 1.000, 1.025], 0.66],
  twilight: [0.82, 0.86, 0.0050, [1.030, 0.995, 0.940], [0.970, 1.000, 1.050], 1.0],
  midnight: [0.80, 0.78, 0.0042, [1.040, 1.000, 0.910], [0.960, 1.000, 1.060], 1.08]
};
const uSat = uniform(1), uOpen = uniform(1), uLift = uniform(0), uHi = uniform(new THREE.Vector3(1, 1, 1)), uLo = uniform(new THREE.Vector3(1, 1, 1));
const uExp = uniform(1), uEdge = uniform(0.2), uGrain = uniform(0.028);
const RAW = typeof location !== 'undefined' && new URLSearchParams(location.search).has('rawlook');

const streetToneMapping = Fn(([color, exposure]) => {
  const c = clamp(acesFilmicToneMapping(color, exposure.mul(uExp)), 0, 1).toVar();
  const l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0001).toVar();
  // shade opens up (RGB scaled together, so no hue shift) and the top end stays where it was
  c.mulAssign(pow(l, uOpen.sub(1)).min(2.2));
  l.assign(dot(c, vec3(0.2126, 0.7152, 0.0722)));
  // strong colours give up more than quiet ones: brick, neon and grass stop shouting, skin and stone keep theirs
  const top = max(max(c.r, c.g), c.b), chroma = top.sub(c.r.min(c.g).min(c.b)).div(max(top, 0.0001));
  c.assign(mix(vec3(l), c, uSat.sub(chroma.mul(chroma).mul(0.12))));
  c.mulAssign(mix(uLo, uHi, smoothstep(0.02, 0.55, l)));
  const d = screenUV.sub(0.5);
  c.mulAssign(float(1).sub(smoothstep(0.12, 0.62, dot(d, d).mul(1.3)).mul(uEdge)));
  c.addAssign(uLo.mul(uLift).mul(float(1).sub(l)));
  // grain, in the mid tones
  const g = fract(sin(dot(floor(screenCoordinate.xy).add(floor(time.mul(18)).mul(vec2(7.3, 3.1)).mod(97)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  return max(c.mul(float(1).add(g.mul(uGrain).mul(2.2))), vec3(0));
});

export function setFilmLook(id) {
  const [sat, open, lift, hi, lo, ev] = LOOK[id] || LOOK.golden;
  uExp.value = ev; uSat.value = sat; uOpen.value = open; uLift.value = lift; uHi.value.set(...hi); uLo.value.set(...lo);
}
/** Put it in the renderer's tone-mapping slot: ACESFilmicToneMapping means this from now on */
export function installFilmLook(renderer) {
  if (RAW) return;
  setFilmLook('golden');
  renderer.library.toneMappingNodes.set(THREE.ACESFilmicToneMapping, streetToneMapping);
}

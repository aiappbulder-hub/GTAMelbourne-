import * as THREE from 'three/webgpu';
import { Q, FOG_FLOOR, HEAVY_FX, QUALITY, IS_MOBILE } from './quality.js';
import {
  Fn,
  float,
  vec3,
  vec4,
  uniform,
  mix,
  fog,
  pmremTexture,
  positionWorld,
  cameraPosition,
  length,
  normalize,
  max,
  exp,
  abs,
  select,
  dot,
  atan,
  asin,
  clamp,
  smoothstep,
  texture,
  vec2
} from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { cityUniforms } from './tsl-materials.js';
import { roadState } from './vehicle-specs.js';
import { hvMix } from './post-processing.js';

// Poly Haven CC0 HDRIs (assets/hdri/CREDITS.md) used as image-based lighting only; the procedural sky stays the backdrop.
// gain rescales each map's own brightness against the preset's envIntensity.
const HDRI_BY_PRESET = {
  golden: { file: 'industrial_sunset_02_puresky_1k.hdr', gain: 0.8 },
  midday: { file: 'kloofendal_48d_partly_cloudy_puresky_1k.hdr', gain: 0.9 },
  twilight: { file: 'industrial_sunset_02_puresky_1k.hdr', gain: 0.45 },
  midnight: { file: 'moonless_golf_1k.hdr', gain: 1.0 }
};
// Highvale photo sky (assets/highvale/, CC0 Poly Haven skies from the owner's Highvale): three 2:1 equirect skies stacked in one
// HDR (clear, overcast, dusk), the visible backdrop while the Highvale look is on. Phones and Low use the 512 px version.
// Each map's baked sun sits at its own azimuth (u); the map is turned so that sits under the real sun.
const PHOTO_SKY_FILE = (QUALITY === 'low' || IS_MOBILE) ? 'hv-sky-512.hdr' : 'hv-sky-1k.hdr';
const PHOTO_SUN_U = [0.589, 0.5815, 0.606];
const NO_PHOTO_SKY = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nophotosky');
const NO_IBL = !HEAVY_FX || typeof location !== 'undefined' && new URLSearchParams(location.search).has('noibl');

// Atmospheric sky, environment lighting, sunlight and time-of-day presets.

// Weather, laid over the time of day (Melbourne: four seasons in one day): how much of the sun gets through, cloud,
// fog (denser and greyer), wet roads, and rain falling round the camera
const WEATHER = {
  clear: { name: 'Clear', sun: 1, hemi: 1, cloud: 0, density: 0, fog: 1, grey: 0, wet: 0, env: 1, rain: false },
  overcast: { name: 'Overcast', sun: 0.32, hemi: 0.9, cloud: 0.92, density: 0.8, fog: 1.9, grey: 0.55, wet: 0.15, env: 0.8, rain: false },
  rain: { name: 'Rain', sun: 0.18, hemi: 0.78, cloud: 1, density: 0.95, fog: 2.8, grey: 0.72, wet: 1, env: 0.7, rain: true },
  fog: { name: 'Fog', sun: 0.4, hemi: 0.95, cloud: 0.6, density: 0.5, fog: 10, grey: 0.85, wet: 0.35, env: 0.85, rain: false }
};
export { TIME_PRESETS, WEATHER, FOG_GREY };
const WEATHER_ORDER = ['clear', 'overcast', 'rain', 'fog'];
const FOG_GREY = new THREE.Color(0xa9aeb4);
const LIGHTNING_TINT = new THREE.Color(0xdfe6ff);

const TIME_PRESETS = {
  golden: {
    id: 'golden',
    sunDir: new THREE.Vector3(-0.44, 0.58, -0.68).normalize(),
    sunColor: 0xffca92,
    sunIntensity: 5.8,
    hemiSky: 0x9abbe6,
    hemiGround: 0xc88a62, // Warm terracotta / limestone upward canyon bounce
    hemiIntensity: 1.48,
    skyTop: 0x2c568c,
    skyHorizon: 0xebd1b5,
    fogColor: 0xdcc5ae,
    fogDensity: 0.00024,
    interiorGlow: 0.48,
    roadWetness: 0.28,
    envIntensity: 0.54,
    canyonBounce: 0.52,
    turbidity: 8.0,
    rayleigh: 2.8,
    mieCoefficient: 0.008,
    mieDirectionalG: 0.88,
    cloudCoverage: 0.36,
    cloudDensity: 0.38,
    skyExposure: 0.148,
    nightFactor: 0.0
  },
  midday: {
    id: 'midday',
    sunDir: new THREE.Vector3(-0.34, 0.82, -0.46).normalize(),
    sunColor: 0xfff5e8,
    sunIntensity: 6.6,
    hemiSky: 0xaad2ff,
    hemiGround: 0xb89678, // Warm sunlit masonry & pavement bounce
    hemiIntensity: 1.58,
    skyTop: 0x225ea8,
    skyHorizon: 0xc8dff5,
    fogColor: 0xc6dcf2,
    fogDensity: 0.00018,
    interiorGlow: 0.24,
    roadWetness: 0.08,
    envIntensity: 0.58,
    canyonBounce: 0.58,
    turbidity: 6.5,
    rayleigh: 2.4,
    mieCoefficient: 0.006,
    mieDirectionalG: 0.86,
    cloudCoverage: 0.32,
    cloudDensity: 0.35,
    skyExposure: 0.142,
    nightFactor: 0.0
  },
  twilight: {
    id: 'twilight',
    sunDir: new THREE.Vector3(-0.52, 0.36, -0.77).normalize(),
    sunColor: 0xff9466,
    sunIntensity: 3.1,
    hemiSky: 0x4c6ca8,
    hemiGround: 0x6e5048,
    hemiIntensity: 0.85,
    skyTop: 0x102248,
    skyHorizon: 0xb86b6c,
    fogColor: 0x353c58,
    fogDensity: 0.00032,
    interiorGlow: 1.25,
    roadWetness: 0.55,
    envIntensity: 0.36,
    canyonBounce: 0.32,
    turbidity: 9.5,
    rayleigh: 3.4,
    mieCoefficient: 0.010,
    mieDirectionalG: 0.90,
    cloudCoverage: 0.40,
    cloudDensity: 0.42,
    skyExposure: 0.115,
    nightFactor: 0.28
  },
  midnight: {
    id: 'midnight',
    sunDir: new THREE.Vector3(0.42, 0.68, -0.60).normalize(),
    sunColor: 0x8cb0e8,
    sunIntensity: 1.45,
    hemiSky: 0x263a62,
    hemiGround: 0x382e36,
    hemiIntensity: 0.72,
    skyTop: 0x060c1a,
    skyHorizon: 0x182640,
    fogColor: 0x0c1424,
    fogDensity: 0.00036,
    interiorGlow: 1.55,
    roadWetness: 0.62,
    envIntensity: 0.30,
    canyonBounce: 0.18,
    turbidity: 4.0,
    rayleigh: 1.5,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.80,
    cloudCoverage: 0.22,
    cloudDensity: 0.25,
    skyExposure: 0.022,
    nightFactor: 0.86
  }
};

class LightingSystem {
  constructor(scene, renderer = null) {
    this.scene = scene;
    this.activePresetId = 'golden';

    SunLight.registerNode(SunLightNode);

    this.scene.fog = new THREE.FogExp2(0xdcc5ae, 0.00024);
    // Leave scene.background = null because SkyMesh renders the 360° sky dome, and setting
    // a THREE.Color on scene.background sets forceClear=true in WebGPURenderer's Background.update,
    // which would otherwise clear Cascade 0 when rendering Cascade 1 in SunShadowNode!
    this.scene.background = null;

    // Physical Preetham SkyMesh + Beer-Powder Clouds (from three/addons/objects/SkyMesh.js). Its unit box must contain
    // the camera wherever it flies over the 1:1 harbour (Manhattan alone is 13.6 km long; it renders at the far plane
    // whatever its size)
    this.sky = new SkyMesh();
    this.sky.scale.setScalar(200000);
    this.sky.turbidity.value = 8.0;
    this.sky.rayleigh.value = 2.8;
    this.sky.mieCoefficient.value = 0.008;
    this.sky.mieDirectionalG.value = 0.88;
    this.sky.cloudScale.value = 0.00018;
    this.sky.cloudSpeed.value = 0.000015;
    this.sky.cloudCoverage.value = 0.36;
    this.sky.cloudDensity.value = 0.38;
    this.sky.cloudElevation.value = 0.52;

    // Calibrate SkyMesh raw radiance (EE=1000 * 0.04) into standard exposure=1.0 HDR range
    this.uSkyExposure = uniform(0.148);
    this.uNightFactor = uniform(0.0);
    this.uNightSkyColor = uniform(new THREE.Color(0x0b1528));
    const rawSkyNode = this.sky.material.colorNode;
    // Photo sky (Highvale look): weights of the clear / overcast / dusk maps, the real sun's azimuth, and how much of the
    // photo replaces the procedural sky (0 until it has loaded, 0 with the Classic look)
    this.uPhotoW = uniform(new THREE.Vector3(1, 0, 0));
    this.uSunDirN = uniform(new THREE.Vector3(0, 1, 0));
    this.skyColorFn = (photoTex) => Fn(() => {
      const dayCol = rawSkyNode.rgb.mul(this.uSkyExposure);
      let day = dayCol;
      if (photoTex) {
        const dir = normalize(positionWorld.sub(cameraPosition));
        const sd = this.uSunDirN;
        const sunU = atan(sd.z, sd.x).mul(0.15915494).add(0.5);
        const u0 = atan(dir.z, dir.x).mul(0.15915494).add(0.5).sub(sunU);
        const v0 = asin(clamp(dir.y, -1.0, 1.0)).mul(0.31830989).add(0.5);
        // stacked maps: map k covers v in [(2-k)/3, (3-k)/3] (three flips the image: row 0 is the top)
        const sample = (k, bakedU) => texture(photoTex, vec2(u0.add(bakedU), v0.add(2 - k).div(3.0))).rgb;
        const w = this.uPhotoW;
        const photo = sample(0, PHOTO_SUN_U[0]).mul(w.x).add(sample(1, PHOTO_SUN_U[1]).mul(w.y)).add(sample(2, PHOTO_SUN_U[2]).mul(w.z));
        const disc = smoothstep(0.99985, 0.99997, dot(dir, sd)).mul(w.x.add(w.z)).mul(9.0);
        day = mix(dayCol, photo.add(vec3(disc, disc.mul(0.92), disc.mul(0.8))).mul(this.uSkyExposure).mul(5.0), hvMix.mul(0.92));
      }
      // Cool the HDR backdrop too. Low renders this directly without a grade.
      day = day.mul(cityUniforms.uSkyBalance);
      return vec4(mix(day, this.uNightSkyColor, this.uNightFactor), float(1.0));
    })();
    this.sky.material.colorNode = this.skyColorFn(null);
    if (!NO_PHOTO_SKY) this.loadPhotoSky();

    // In reversedDepthBuffer mode ([1..0]), camera.far is z = 0.0 (whereas SkyMesh defaults to z = w)
    if (renderer && renderer.reversedDepthBuffer) {
      const rawSkyVertexNode = this.sky.material.vertexNode;
      this.sky.material.vertexNode = Fn(() => {
        const pos = rawSkyVertexNode.toVar();
        pos.z.assign(0.0);
        return pos;
      })();
    }

    this.scene.add(this.sky);

    // Reuse the environment scene and PMREM generator when the lighting preset changes.
    this.pmremGenerator = renderer ? new THREE.PMREMGenerator(renderer) : null;
    this.envScene = new THREE.Scene();
    this.envRenderTarget = null;

    // Two-cascade sunlight points from its position toward the origin; no target object is needed.
    this.sunLight = new SunLight(0xffca92, 5.8);
    this.sunLight.position.copy(TIME_PRESETS.golden.sunDir);
    this.sunLight.castShadow = Q.shadows;
    // Two cascades share a 4096x2048 atlas (2048px tiles), cutting shadow-map texel fill by 56% vs 3072px tiles.
    // (Medium quality halves the tiles; low has no sun shadows: js/quality.js)
    const tile = Q.shadowTile || 1024;
    this.sunLight.shadow.mapSize.set(tile, tile);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 220;
    // Suppress shadow acne along the surface normal in world units
    // so short casters like cars, curbs, tree trunks, and pedestrians keep crisp contact shadows
    this.sunLight.shadow.normalBias = 0.05;
    this.scene.add(this.sunLight);

    // Subtle Hemisphere Sky + Warm Terracotta/Limestone Ground Bounce Fill
    // (Kept intentionally lower than sunLight so urban canyon shadows remain deep and crisp)
    this.hemiLight = new THREE.HemisphereLight(0x9abbe6, 0xc88a62, 1.05);
    this.hemiLight.position.set(0, 300, 0);
    this.scene.add(this.hemiLight);

    this.daySun = new THREE.Color(0xfffefd);
    this.dayGround = new THREE.Color(0xb4b2ac);
    this.dayBlue = new THREE.Color(0x4f8cc4);
    this.dayFill = new THREE.Color(0xd3dde6);
    this.dayHorizon = new THREE.Color(0xc6d8e4);
    this.applyPreset('golden');

    // Sky-matched aerial perspective (replaces the flat FogExp2 colour): distant surfaces fade into the baked sky
    // radiance just above the horizon in their view direction (sun glow included), through an exponential haze layer
    // so helicopter / observatory views stay clearer than the horizon.
    this.uFogDensity = uniform(TIME_PRESETS.golden.fogDensity);
    this.uFogHeight = uniform(900.0);
    if (this.envRenderTarget) this.scene.fogNode = this.createAerialFogNode();
  }

  loadPhotoSky() {
    new HDRLoader().load(new URL('../assets/highvale/' + PHOTO_SKY_FILE, import.meta.url).href, (tex) => {
      tex.mapping = THREE.UVMapping;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false; // (maps are stacked: mip levels would bleed one into the next)
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      this.photoTex = tex;
      this.sky.material.colorNode = this.skyColorFn(tex);
      this.sky.material.needsUpdate = true;
    }, undefined, (e) => console.warn('photo sky load failed', e));
  }

  /** Which photo sky shows: overcast with cloud cover, dusk when the sun is low, clear otherwise */
  setPhotoSky(sunDir, cloud) {
    if (!this.uPhotoW) return;
    const e = sunDir.y / (sunDir.length() || 1);
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const over = sm(0.4, 0.9, cloud);
    const dusk = 1 - sm(0.02, 0.22, e);
    this.uPhotoW.value.set((1 - over) * (1 - dusk), over, (1 - over) * dusk);
    this.uSunDirN.value.copy(sunDir).normalize();
  }

  createAerialFogNode() {
    const toFrag = positionWorld.sub(cameraPosition);
    const dist = length(toFrag);
    const dir = toFrag.div(max(dist, 0.001));
    const horizonDir = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
    const skyColor = pmremTexture(this.envRenderTarget.texture, horizonDir, float(0.0)).rgb;
    // Mean haze density exp(-y / H) along the ray between the fragment and the camera
    const H = this.uFogHeight;
    const ya = max(positionWorld.y, 0.0);
    const yb = max(cameraPosition.y, 0.0);
    const dy = yb.sub(ya);
    const ea = exp(ya.div(H).negate());
    const eb = exp(yb.div(H).negate());
    const meanDensity = select(abs(dy).greaterThan(1.0), ea.sub(eb).mul(H).div(dy), ea);
    const tau = this.uFogDensity.mul(dist).mul(meanDensity);
    // Classic: Gaussian (clear near, a wall far off). Highvale look: its exponential aerial haze, so the middle distance
    // already sits in the air (depth between blocks and along freeways), still reaching the same horizon.
    const classic = tau.mul(tau);
    const highvale = tau.mul(0.45).add(classic);
    return fog(skyColor, float(1.0).sub(exp(mix(classic, highvale, hvMix).negate())));
  }

  bakeEnvironmentMap() {
    if (!this.pmremGenerator) return;
    // Bake physical SkyMesh (without solar disc) into scene.environment for realistic canyon IBL.
    // Reuses a single RenderTarget so texture identity never changes.
    this.sky.showSunDisc.value = 0;
    this.envScene.add(this.sky);
    this.envRenderTarget = this.pmremGenerator.fromScene(this.envScene, 0, 0.1, 100, {
      renderTarget: this.envRenderTarget
    });
    this.scene.environment = this.envRenderTarget.texture;
    this.sky.showSunDisc.value = 1;
    this.scene.add(this.sky);
  }

  /** Swap scene.environment to the preset's HDRI (PMREM, cached); the procedural bake stays until it has loaded. */
  applyHdri(presetId) {
    if (NO_IBL || !this.pmremGenerator) return;
    const def = HDRI_BY_PRESET[presetId] || HDRI_BY_PRESET.golden;
    this.hdriGain = def.gain;
    this.hdriWanted = def.file;
    this.hdriTargets = this.hdriTargets || new Map();
    const done = this.hdriTargets.get(def.file);
    if (done) { this.useHdri(def.file); return; }
    if (this.hdriLoading?.has(def.file)) return;
    (this.hdriLoading = this.hdriLoading || new Set()).add(def.file);
    new HDRLoader().load(new URL('../assets/hdri/' + def.file, import.meta.url).href, (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      try {
        const rt = this.pmremGenerator.fromEquirectangular(tex);
        this.hdriTargets.set(def.file, rt);
        if (this.hdriWanted === def.file) this.useHdri(def.file);
      } catch (e) { console.warn('HDRI PMREM failed', e); }
      tex.dispose();
    }, undefined, (e) => console.warn('HDRI load failed', e));
  }

  useHdri(file) {
    const rt = this.hdriTargets.get(file);
    if (!rt) return;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = this.baseEnvIntensity * this.hdriGain;
  }

  // Both the time buttons and interpolated live weather use this path.
  // Fade out before golden hour and thick cloud. Authored shots keep their own light.
  daylight(dir, cloud, rain) {
    const smooth = THREE.MathUtils.smoothstep;
    const weight = window.__city?.missions?.onJob ? 0 :
      smooth(dir.y, 0.63, 0.81) * (1 - smooth(cloud, 0.42, 0.85)) *
      (1 - smooth(rain, 0, 0.2)) * (1 - this.uNightFactor.value);
    cityUniforms.uDay.value = weight;
    cityUniforms.uSkyBalance.value.set(1 - 0.26 * weight, 1 - 0.07 * weight, 1 + 0.08 * weight);
    if (!weight) return;
    this.sunLight.color.lerp(this.daySun, weight);
    this.hemiLight.groundColor.lerp(this.dayGround, weight);
    this.hemiLight.color.lerp(this.dayFill, weight); // (shade is a cool grey, not blue paint)
    this.sunLight.intensity *= 1 - 0.14 * weight; // (pale paving keeps its joints)
    cityUniforms.uSunColor.value.copy(this.sunLight.color);
    cityUniforms.uSkyTopColor.value.lerp(this.dayBlue, weight);
    cityUniforms.uSkyHorizonColor.value.lerp(this.dayHorizon, weight);
    cityUniforms.uCanyonBounce.value *= 1 - 0.78 * weight;
    this.sky.turbidity.value *= 1 - 0.38 * weight;
  }

  applyPreset(presetId, force = false) {
    // A weather preset (js/weather-presets.js) owns the sky while selected: re-applies (interiors, casino) restore its look
    if (this.weatherCtl?.owns) { this.weatherCtl.reapply(); return; }
    const p = TIME_PRESETS[presetId] || TIME_PRESETS.golden;
    if (!force && this.activePresetId === p.id && this.envRenderTarget !== null) {
      return;
    }
    this.activePresetId = p.id;

    const w = WEATHER[this.weather || 'clear'];
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity * w.sun;
    this.sunLight.position.copy(p.sunDir);
    this.sunLight.updateMatrixWorld();

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity * w.hemi;

    this.scene.fog.color.setHex(p.fogColor).lerp(FOG_GREY, w.grey * (1 - p.nightFactor * 0.7));
    // thicker on lower graphics quality, hiding the shorter draw distance (and in bad weather)
    this.scene.fog.density = Math.max(FOG_FLOOR, p.fogDensity * Q.fogScale * w.fog);
    if (this.uFogDensity) this.uFogDensity.value = Math.max(FOG_FLOOR, p.fogDensity * Q.fogScale * w.fog);

    // Update physical Preetham SkyMesh uniforms
    this.sky.turbidity.value = p.turbidity;
    this.sky.rayleigh.value = p.rayleigh;
    this.sky.mieCoefficient.value = p.mieCoefficient;
    this.sky.mieDirectionalG.value = p.mieDirectionalG;
    this.sky.cloudCoverage.value = Math.max(p.cloudCoverage, w.cloud);
    this.sky.cloudDensity.value = Math.max(p.cloudDensity, w.density);
    this.sky.sunPosition.value.copy(p.sunDir);
    this.uSkyExposure.value = p.skyExposure;
    this.uNightFactor.value = p.nightFactor;
    this.setPhotoSky(p.sunDir, Math.max(p.cloudCoverage, w.cloud));

    cityUniforms.uSunColor.value.setHex(p.sunColor);
    cityUniforms.uSkyTopColor.value.setHex(p.skyTop);
    cityUniforms.uSkyHorizonColor.value.setHex(p.skyHorizon);
    cityUniforms.uSkySunDir.value.copy(p.sunDir);
    cityUniforms.uInteriorGlow.value = p.interiorGlow;
    cityUniforms.uRoadWetness.value = Math.max(p.roadWetness, w.wet);
    roadState.wet = w.wet; // (the player's cars lose grip on wet roads, js/vehicle-specs.js)
    cityUniforms.uCanyonBounce.value = p.canyonBounce;

    this.daylight(p.sunDir, this.sky.cloudCoverage.value, w.rain ? 1 : 0);
    this.baseEnvIntensity = p.envIntensity * w.env;
    this.scene.environmentIntensity = this.baseEnvIntensity;
    if (this.rain) this.rain.visible = w.rain;
    this.bakeEnvironmentMap();
    this.applyHdri(p.id);
  }

  /** Apply one blended sky state (js/weather-presets.js): every field a plain number / Color / Vector3. No env bake. */
  applyState(s) {
    const f = s.flash || 0; // lightning: 0..1, brief brightening of sky, ambient and fog
    this.sunLight.color.copy(s.sunColor);
    this.sunLight.intensity = s.sunIntensity;
    this.sunLight.position.copy(s.sunDir);
    this.sunLight.updateMatrixWorld();
    this.hemiLight.color.copy(s.hemiSky);
    this.hemiLight.groundColor.copy(s.hemiGround);
    this.hemiLight.intensity = s.hemiIntensity + f * 3.2;
    this.scene.fog.color.copy(s.fogColor).lerp(LIGHTNING_TINT, f * 0.5);
    this.scene.fog.density = Math.max(FOG_FLOOR, s.fogDensity);
    if (this.uFogDensity) this.uFogDensity.value = Math.max(FOG_FLOOR, s.fogDensity);
    this.sky.turbidity.value = s.turbidity;
    this.sky.rayleigh.value = s.rayleigh;
    this.sky.mieCoefficient.value = s.mieCoefficient;
    this.sky.mieDirectionalG.value = s.mieDirectionalG;
    this.sky.cloudCoverage.value = s.cloudCoverage;
    this.sky.cloudDensity.value = s.cloudDensity;
    this.sky.sunPosition.value.copy(s.sunDir);
    this.uSkyExposure.value = s.skyExposure * (1 + f * 1.6);
    this.uNightFactor.value = s.nightFactor * (1 - f * 0.7);
    this.setPhotoSky(s.sunDir, s.cloudCoverage);
    cityUniforms.uSunColor.value.copy(s.sunColor);
    cityUniforms.uSkyTopColor.value.copy(s.skyTop);
    cityUniforms.uSkyHorizonColor.value.copy(s.skyHorizon);
    cityUniforms.uSkySunDir.value.copy(s.sunDir);
    cityUniforms.uInteriorGlow.value = s.interiorGlow;
    cityUniforms.uRoadWetness.value = s.wet; // (the one shared uniform behind every road, freeway and pavement sheen)
    roadState.wet = s.wet;
    cityUniforms.uCanyonBounce.value = s.canyonBounce;
    this.daylight(s.sunDir, s.cloudCoverage, s.rain);
    this.baseEnvIntensity = s.envIntensity;
    this.scene.environmentIntensity = s.envIntensity * (this.hdriGain && this.scene.environment !== this.envRenderTarget?.texture ? this.hdriGain : 1) * (1 + f * 1.2);
    this.setRainAmount(s.rain);
  }

  /** 0..1: how hard it rains (the number of streaks drawn and their opacity); 0 hides the rain */
  setRainAmount(a) {
    this.rainAmount = a;
    if (a > 0.01 && !this.rain) this.createRain();
    if (!this.rain) return;
    this.rain.visible = a > 0.01;
    const n = this._rainDrops.length / 3;
    this._rainCount = Math.max(1, Math.ceil(n * Math.min(1, a)));
    this.rain.geometry.setDrawRange(0, this._rainCount * 2);
    this.rain.material.opacity = 0.18 + 0.3 * Math.min(1, a);
  }

  /** Weather: 'clear', 'overcast', 'rain' or 'fog' */
  setWeather(id) {
    if (!WEATHER[id] || this.weatherCtl?.owns) return; // (random city events don't override a chosen weather preset)
    this.weather = id;
    if (WEATHER[id].rain && !this.rain) this.createRain();
    this.applyPreset(this.activePresetId || 'golden', true);
  }
  cycleWeather() {
    const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(this.weather || 'clear') + 1) % WEATHER_ORDER.length];
    this.setWeather(next);
    return WEATHER[next].name;
  }
  get weatherName() { return WEATHER[this.weather || 'clear'].name; }

  // Rain: streaks falling through a box that follows the camera
  createRain() {
    const n = Q.cars >= 200 ? 3200 : Q.cars >= 130 ? 2200 : 1200;
    const pos = new Float32Array(n * 6);
    this._rainDrops = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      this._rainDrops[i * 3] = (Math.random() - 0.5) * 70;
      this._rainDrops[i * 3 + 1] = Math.random() * 40;
      this._rainDrops[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(geo, new THREE.LineBasicNodeMaterial({ color: 0xc8d4e0, transparent: true, opacity: 0.45, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.name = 'Rain';
    this.scene.add(this.rain);
    this._rainLast = performance.now();
  }
  updateRain(focusPos) {
    if (!this.rain || !this.rain.visible || !focusPos) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._rainLast) / 1000);
    this._rainLast = now;
    const d = this._rainDrops, pos = this.rain.geometry.attributes.position.array;
    const n = this._rainCount || d.length / 3;
    for (let i = 0; i < n; i++) {
      let y = d[i * 3 + 1] - 19 * dt;
      if (y < 0) y += 40;
      d[i * 3 + 1] = y;
      // wrapped round the camera
      const x = focusPos.x + ((((d[i * 3] - focusPos.x) % 70) + 105) % 70) - 35;
      const z = focusPos.z + ((((d[i * 3 + 2] - focusPos.z) % 70) + 105) % 70) - 35;
      const by = focusPos.y - 12 + y;
      pos[i * 6] = x; pos[i * 6 + 1] = by; pos[i * 6 + 2] = z;
      pos[i * 6 + 3] = x + 0.12; pos[i * 6 + 4] = by + 0.9; pos[i * 6 + 5] = z + 0.06;
    }
    this.rain.geometry.attributes.position.needsUpdate = true;
  }

  update(focusPos) {
    const onJob = !!window.__city?.missions?.onJob;
    if (this.wasOnJob !== onJob) {
      this.wasOnJob = onJob;
      if (this.activePresetId === 'midday') this.applyPreset('midday', true);
    }
    this.updateRain(focusPos);
    if (this.weatherCtl?.owns) this.weatherCtl.update();
    // SunLightShadow automatically fits & texel-snaps its 2 cascades to the view camera frustum
    // every frame inside SunShadowNode.renderShadow(), splitting [near, far] halfway between a uniform and a
    // logarithmic split (the near cascade ends at ~far / 4). Keep far at 300 m at street level so the near cascade
    // stays sharp, and expand it with altitude (helicopter / observatory) so shadows reach all the way down to street level.
    const altitude = focusPos && Number.isFinite(focusPos.y) ? Math.max(0, focusPos.y) : 0;
    this.sunLight.shadow.camera.far = Math.max(220, Math.min(600, 200 + altitude * 1.5)) * Q.shadowReach; // (shadowReach < 1: the frame-rate governor)
  }
}

export { LightingSystem };

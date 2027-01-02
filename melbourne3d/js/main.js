import * as THREE from 'three/webgpu';
import { pass, mrt, output, velocity, normalView, positionView, metalness, roughness, vec2, vec4, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { installFilmLook, setFilmLook } from './film-look.js';
import { createPostProcessing, createScreenEffects, hvMix } from './post-processing.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { getLocationLabel, isTypingInField, ROADS, NYC_LANDMARKS, TELEPORT_LOCATIONS } from './city-config.js';
import { buildCityGrid, getStreetGroundHeight, parkTreeSites } from './city-grid.js';
import { createParkLawns } from './park-lawns.js';
import { plantZoo } from './zoo-plan.js';
import { createZooAnimals } from './zoo-animals.js';
import { createSurroundings, createOutskirts } from './outskirts.js';
import { IS_MELBOURNE } from './city.js';
import { initVehiclePicker } from './vehicle-picker.js';
import { installGpuLost } from './gpu-lost.js';
import { Q, QUALITY, LITE, QUALITY_SOURCE, GPU_NAME, QUALITY_LEVELS, setQuality, MANUAL_QUALITY, LOW_FPS, DISTRESS_FPS, DISTRESS_SECS, reloadLowered, takeLoweredNotice, IS_SAFARI_IOS, IS_MOBILE, SHARPER, setSharper, lowerTier, reloadWithAutoQuality, applyTierLive, rememberAutoQuality, POTATO } from './quality.js';
import { installTextureBudget } from './texture-budget.js';
import { buildCityBlocks } from './buildings.js';
import { buildStreetDetails } from './street-details.js';
import { createTrafficSystem, createHighwayTraffic } from './traffic.js';
import { buildRoadPaint } from './road-paint.js';
import { createRoadMiddle } from './road-middle.js';
import { ThirdPersonControllerManager } from './controllers.js';
import { DISPLAY_DIV } from './travel-scale.js';
import { TouchControls } from './touch-controls.js';
import { GamepadControls } from './gamepad-controls.js';
import { CameraSystem } from './cameras.js';
import { LightingSystem } from './lighting.js';
import { createWeatherController } from './weather-presets.js';
import { NYCMapSystem } from './nyc-map.js';
import { setupSceneCulling, updateSceneCulling, cullStats } from './scene-culling.js';
import { settings } from './settings.js';
import { RAT, RAT_JOBS } from './story/rat.js';
import { createStreetSounds } from './real-sounds.js';
import { CityAudioSystem } from './audio-system.js';
import { groundHooks, terrainHeight } from './terrain.js';
import { freewayClearance } from './freeway-footprint.js';
import { updateFormaLandmarks } from './forma-landmarks.js';
import { updateLandmarkKit } from './landmark-kit.js';
import { keepOutOfEureka } from './grand-entrances.js';
import { openTownHall, townHallGround } from './town-hall.js';

// Saved player positions, per city (the frames differ)
const PLAYER_STATE_KEY = IS_MELBOURNE ? 'melbourne-player-state' : 'nyc-player-state';

// A point (the player on foot, radius r) pushed out of any of the boxes { x, z, yaw, halfL, halfW } it's inside
function pushOutOfBoxes(p, r, boxes) {
  for (const b of boxes) {
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    const dx = p.x - b.x, dz = p.z - b.z;
    const a = dx * fx + dz * fz, s = dx * fz - dz * fx;
    const pa = b.halfL + r - Math.abs(a), ps = b.halfW + r - Math.abs(s);
    if (!(pa > 0 && ps > 0)) continue; // (and a box that isn't a number yet moves nobody)
    // out along the shallower side
    if (ps < pa) { const k = Math.sign(s || 1) * ps; p.x += fz * k; p.z -= fx * k; }
    else { const k = Math.sign(a || 1) * pa; p.x += fx * k; p.z += fz * k; }
  }
}

// Fetch (but do not execute) the modules that startup will need soon, while the CPU builds the city.
// This removes serial HTTP round trips without creating the scene earlier or changing its quality.
function preloadStartupModules(names) {
  if (!IS_MELBOURNE) return;
  for (const name of names) {
    const link = document.createElement('link');
    if (!link.relList?.supports?.('modulepreload')) return;
    link.rel = 'modulepreload';
    link.href = new URL('./' + name + '.js', import.meta.url).href;
    document.head.append(link);
  }
}

// Application setup, shader warm-up and frame loop.

async function initApp() {
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const loadingFill = document.getElementById('loading-progress');

  // One progress bar for the whole start-up. Each stage fills a share of it sized after its typical duration (the
  // "[init]" timings logged below, on an M1 MacBook Air; `data` is fetching the code and data before this runs, which
  // the stylesheet animates). The fill glides through a stage as a compositor transition, so it keeps moving while the
  // stage's synchronous work blocks the main thread, at the pace the earlier stages ran at on this machine.
  const STAGE_MS = {
    data: 1800, renderer: 50, lighting: 60, cityGrid: 1800, landmarks: 200, blocks: 2100,
    streetDetails: 2200, traffic: 860, roadPaint: 170, bridges: 650, rail: 850, controllers: 50, culling: 730, ui: 50, postFX: 60,
    compile: 3900, warmup: 1950, gpu: 300
  };
  const stageNames = Object.keys(STAGE_MS);
  const totalStageMs = stageNames.reduce((sum, name) => sum + STAGE_MS[name], 0);
  const loadingStartedAt = performance.now();
  let loadingStage = { from: 0, to: STAGE_MS.data / totalStageMs };

  const setLoadingProgress = (p, seconds = 0.3) => {
    if (!loadingFill) return;
    loadingFill.style.animation = 'none';
    loadingFill.style.transition = `transform ${seconds}s ${seconds > 0.3 ? 'linear' : 'ease'}`;
    loadingFill.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`;
  };
  // Progress through the current stage, for stages that can measure it
  const setStageProgress = (f) => setLoadingProgress(loadingStage.from + (loadingStage.to - loadingStage.from) * f);

  function beginLoadingStage(message, name, glide = true) {
    if (loadingStatus) loadingStatus.textContent = message;
    const index = stageNames.indexOf(name);
    const before = stageNames.slice(0, index).reduce((sum, n) => sum + STAGE_MS[n], 0);
    loadingStage = { from: before / totalStageMs, to: (before + STAGE_MS[name]) / totalStageMs };
    if (!glide) return setLoadingProgress(loadingStage.from);
    const ranMs = before - STAGE_MS.data;
    const pace = ranMs >= 1000 ? Math.min(4, Math.max(0.5, (performance.now() - loadingStartedAt) / ranMs)) : 1;
    setLoadingProgress(loadingStage.to, (STAGE_MS[name] * pace) / 1000);
  }

  async function showLoadingStage(message, name, glide) {
    await window.__memStage?.(message); // (memory measuring only: tools/melbourne/test-memory.cjs)
    beginLoadingStage(message, name, glide);
    if (document.hidden) return;
    // Let the label paint before synchronous work. The timeout also lets hidden tabs keep loading.
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 100);
      requestAnimationFrame(() => {
        clearTimeout(timeout);
        setTimeout(resolve, 0);
      });
    });
  }

  preloadStartupModules(['melbourne-landmarks', 'young-jackson', 'music-bowl', 'freeways', 'gps', 'trams',
    'street-furniture', 'bridges', 'landmark-bridges', 'crown-complex', 'rail-overpasses',
    'station-platforms', 'flinders-concourse', 'trains', 'city-clutter', 'artworks']);
  await showLoadingStage('Initializing graphics...', 'renderer');

  // 1. Initialize Three.js WebGPURenderer with 32-bit float reversedDepthBuffer.
  // Firefox WebGL2 incurs a heavy renderbufferStorageMultisample + blitFramebuffer stall
  // on multisampled floating-point MRT post-processing render targets, so disable MSAA on Firefox.
  const isFirefox = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent);
  const renderer = new THREE.WebGPURenderer({
    // ?webgl forces three's WebGL2 backend (for browsers whose WebGPU is missing or unstable, and for testing)
    // (?backend=webgl does the same; ?backend=webgpu, the default, keeps WebGPU: its clustered-light compute is native)
    forceWebGL: new URLSearchParams(location.search).has('webgl') || new URLSearchParams(location.search).get('backend') === 'webgl',
    antialias: !isFirefox && Q.antialias,
    powerPreference: 'high-performance',
    reversedDepthBuffer: true
  });
  // Render scale by graphics quality (js/quality.js); adapted to the frame rate as the game runs (see the loop)
  let pixelRatio = Q.pixelRatio;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = Q.shadows;
  installFilmLook(renderer);
  console.info(`[quality] ${QUALITY}${LITE ? '-lite' : ''} (${QUALITY_SOURCE}${GPU_NAME ? `: ${GPU_NAME}` : ''})`);
  renderer.lighting = new ClusteredLighting(256, 32, 28, 48);
  container.appendChild(renderer.domElement);

  // Start-up phase timings (logged once as "[init] ...") to keep load-time regressions traceable
  let initTimings = [];
  let initMark = performance.now();
  const markInit = (label) => {
    const now = performance.now();
    initTimings.push(`${label} ${Math.round(now - initMark)}ms`);
    initMark = now;
  };

  await renderer.init();
  let saveNow = null; // (savePlayerState, once there is a player)
  installGpuLost(renderer, () => saveNow); // (never left at a black screen: js/gpu-lost.js)
  installTextureBudget(renderer); // smaller textures on Low and Potato (js/texture-budget.js)
  markInit('renderer');

  // 2. Scene, atmosphere and lighting
  await showLoadingStage('Creating sky and environment lighting...', 'lighting');
  const scene = new THREE.Scene();
  const lightingSystem = new LightingSystem(scene, renderer);
  markInit('lighting');
  // Weather presets (js/weather-presets.js): Real time (default) leaves everything as it was
  const weather = createWeatherController({
    lighting: lightingSystem,
    getAudio: () => window.__city?.audio,
    onTimeChange: () => { colorGrade?.applyPreset(lightingSystem.activePresetId); }
  });
  lightingSystem.weatherCtl = weather;

  // 3. Build Manhattan Geography, Iconic Landmarks, Blocks, Street Details & Traffic
  await showLoadingStage('Building streets, parks and waterfronts...', 'cityGrid');
  const cityGrid = buildCityGrid(scene);
  markInit('cityGrid');
  await showLoadingStage('Building landmarks...', 'landmarks');
  // Melbourne: the old game's landmark models on their real sites (js/melbourne-landmarks.js)
  const { colliders: landmarkColliders } = await (await import('./melbourne-landmarks.js')).buildMelbourneLandmarks(scene);
  markInit('landmarks');
  // Young & Jackson Hotel (js/young-jackson.js): its collider stands in for the generic building on the footprint
  const youngJackson = (await import('./young-jackson.js')).buildYoungJackson(scene);
  landmarkColliders.push(...youngJackson.colliders);
  // Sidney Myer Music Bowl (js/music-bowl.js): its colliders stand in for the surveyed building on the site
  const musicBowl = (await import('./music-bowl.js')).buildMusicBowl(scene);
  landmarkColliders.push(...musicBowl.colliders);
  await showLoadingStage('Generating building footprints and facades...', 'blocks');
  const cityBlocks = buildCityBlocks(scene, landmarkColliders);
  markInit('blocks');
  // (packed at once rather than with the rest, so the float copies don't sit through the steps that follow)
  if (QUALITY === 'low') (await import('./compact.js')).compactGeometry(scene, ['ManhattanCityBlocks']);
  const allColliders = [...landmarkColliders, ...cityBlocks.colliders, ...(cityGrid.colliders || [])];

  // Grass on the parks that are otherwise paved (js/park-lawns.js; its trees join the city's), and the suburbs past the
  // surveyed map's edge (js/outskirts.js; ?nooutskirts)
  if (IS_MELBOURNE) plantZoo(parkTreeSites, QUALITY === 'low' ? 0.6 : 1);
  if (IS_MELBOURNE) createParkLawns({ scene, treeSites: parkTreeSites, quality: QUALITY === 'low' ? 0.6 : 1 });
  const surroundings = IS_MELBOURNE && !new URLSearchParams(location.search).has('nooutskirts') ? createSurroundings() : null;
  const outskirts = surroundings ? createOutskirts({ scene, surroundings, night: lightingSystem.uNightFactor, level: QUALITY }) : null;
  await showLoadingStage('Placing trees, streetlights and street furniture...', 'streetDetails');
  const streetDetails = buildStreetDetails(scene, allColliders);
  markInit('streetDetails');
  await showLoadingStage('Creating traffic and pedestrian routes...', 'traffic');
  // Buildings turned along non-grid streets have oriented colliders whose world bounds reach past their lots: they stay
  // inside the property line anyway, so the road network (lanes & sidewalks) doesn't need them.
  // Elevated building sections that clear even a bus don't obstruct ground traffic.
  const trafficSystem = createTrafficSystem(scene, cityGrid.sidewalks, [
    ...cityGrid.footprints,
    ...streetDetails.footprints,
    ...allColliders.filter((c) => !c.obb && (c.minY ?? 0) - (c.groundY ?? 0) < 3.5)
  ], streetDetails.signalIntersections);
  markInit('traffic');
  // Melbourne's freeways (js/freeways.js): viaducts, ramps, cuttings and the CityLink tunnels; their lanes carry the
  // ambient highway traffic, their colliders join the player's (below, after traffic took its obstacles)
  const freeways = IS_MELBOURNE ? (await import('./freeways.js')).createFreeways({ scene }) : null;
  if (freeways) (await import('./gps.js')).setFreeways(freeways.ways);
  markInit('freeways');
  const highwayTraffic = createHighwayTraffic(scene, [...cityGrid.highwayLanes, ...(freeways ? freeways.lanes : [])]);
  // Melbourne's trams on the real routes (js/trams.js)
  const tramSystem = IS_MELBOURNE ? await (await import('./trams.js')).createTramSystem(scene, trafficSystem.network) : null;
  markInit('trams');
  const streetFurniture = IS_MELBOURNE ? (await import('./street-furniture.js')).buildStreetFurniture(scene) : null; // tram stops, benches, bins (?nofurniture)
  // Melbourne visuals: station glow, laneways, Crown fire, (river boats: js/river-boats.js)
  let melbNight = null;
  let streetArt = null;
  await showLoadingStage('Adding road markings...', 'roadPaint');
  streetDetails.clearLanes?.(createRoadMiddle(trafficSystem.network), scene);
  buildRoadPaint(scene, trafficSystem.network, cityGrid.roadPaint);
  markInit('roadPaint');
  await showLoadingStage('Building bridges and riverside landmarks...', 'bridges');
  preloadStartupModules(['melb-night', 'street-art', 'people', 'stkilda', 'voice-manager', 'arbory-afloat',
    'river-boats', 'citylink-rave', 'balloons', 'river-path', 'river-path-line', 'bicycle', 'dogs',
    'wildlife', 'delivery-scooters', 'door-scene', 'interiors', 'pub', 'casino', 'penthouse',
    'westgate-scene', 'missions', 'stashes', 'empire', 'wanted', 'shops', 'gameplay']);
  // Melbourne: the Yarra's bridge decks (js/bridges.js). Their railings join the player's colliders (after traffic
  // has taken its obstacles, so AI lanes are unaffected) and their decks the ground height, below.
  const bridges = IS_MELBOURNE ? (await import('./bridges.js')).createBridges({ scene }) : null;
  markInit('bridges');
  if (bridges) allColliders.push(...bridges.colliders);
  // and the Bolte and West Gate Bridges, landmarks past the map's west edge over the lower Yarra (js/landmark-bridges.js)
  const landmarkBridges = IS_MELBOURNE ? (await import('./landmark-bridges.js')).createLandmarkBridges({ scene }) : null;
  if (landmarkBridges) allColliders.push(...landmarkBridges.colliders);
  // Crown Melbourne's facades, signs, drums and Crown Towers (js/crown-complex.js)
  const crownComplex = IS_MELBOURNE ? (await import('./crown-complex.js')).createCrownComplex({ scene }) : null;
  if (crownComplex) allColliders.push(...crownComplex.colliders);
  if (freeways) allColliders.push(...freeways.colliders);
  if (surroundings) allColliders.push(...surroundings.colliders);
  await showLoadingStage('Loading railway stations and trains...', 'rail');
  // the railway's bridges over the streets (js/rail-overpasses.js): kept clear of the buildings, solid for the player
  const railOverpasses = IS_MELBOURNE ? (await import('./rail-overpasses.js')).createRailOverpasses({ scene, colliders: allColliders }) : null;
  if (railOverpasses) allColliders.push(...railOverpasses.colliders);
  // Flinders Street Station's platforms between those trains' tracks (js/station-platforms.js)
  const stationPlatforms = IS_MELBOURNE ? (await import('./station-platforms.js')).createStationPlatforms({ scene }) : null;
  if (stationPlatforms) allColliders.push(...stationPlatforms.colliders);
  // and its hall under the dome, open to the street (js/flinders-concourse.js)
  const concourse = IS_MELBOURNE ? (await import('./flinders-concourse.js')).createFlindersConcourse({ scene, colliders: allColliders, platforms: stationPlatforms }) : null;
  openTownHall(allColliders); // the Town Hall's porch over the footpath, open to walk through (js/town-hall.js)
  // Melbourne's metro trains on the real rail lines (js/trains.js; ?notrains turns them off)
  const trainSystem = IS_MELBOURNE && !new URLSearchParams(location.search).has('notrains')
    ? await (await import('./trains.js')).createTrainSystem(scene, { railBedHeight: railOverpasses?.railBedHeight, colliders: allColliders,
      blocked: (x, z) => stationPlatforms?.groundHeight(x, z, 'person', 99) != null }) : null;
  if (trainSystem?.yards) allColliders.push(...trainSystem.yards.colliders); // gantry legs, stabled trains, the covered ends
  markInit('trains');
  // Sculta-made clutter (js/city-clutter.js): laneway skips and crates, coffee carts, e-scooters, bollards, roadworks (?nosculta). The skip and the carts are solid.
  const cityClutter = IS_MELBOURNE ? await (await import('./city-clutter.js')).createCityClutter({ colliders: allColliders, furnitureTaken: streetFurniture?.group.userData.taken || [] }) : null;
  if (cityClutter) allColliders.push(...cityClutter.colliders);
  // The City of Melbourne's real public artworks, fountains and monuments (js/artworks.js; ?noartworks). Statues, fountains and memorials are solid.
  const artworks = IS_MELBOURNE ? (await import('./artworks.js')).createArtworks({ scene, colliders: allColliders }) : null;

  // 4. Initialize Third-Person Controllers (Person, Car, Cyclist, Helicopter) & Multi-Camera System
  await showLoadingStage('Preparing player, vehicles and controls...', 'controllers');
  const controllerManager = new ThirdPersonControllerManager(scene, allColliders);
  if (IS_MELBOURNE) controllerManager.parkGroundHeight = getStreetGroundHeight; // people stand on the parks' walks and lawns
  if (cityClutter) cityClutter.commit(scene, (x, z) => controllerManager.getGroundHeight(x, z, 'person')).catch((e) => console.warn('city-clutter', e));
  if (bridges) (controllerManager.extraGround ||= []).push(bridges.groundHeight); // walk and drive on the bridge decks
  if (concourse) (controllerManager.extraGround ||= []).push(concourse.groundHeight);
  if (IS_MELBOURNE) (controllerManager.extraGround ||= []).push(townHallGround);
  if (stationPlatforms) (controllerManager.extraGround ||= []).push(stationPlatforms.groundHeight);
  if (railOverpasses?.viaduct) controllerManager.extraGround.push(railOverpasses.viaduct.groundHeight);
  if (trainSystem?.yards) controllerManager.extraGround.push((await import('./rail-yard-area.js')).makeYardGround((await import('./terrain.js')).terrainHeight)); // the yards' ballast
  if (freeways) {
    // the freeways first: a tunnel under a bridge is still a tunnel (js/freeways.js)
    (controllerManager.extraGround ||= []).unshift(freeways.groundHeight);
    controllerManager.layerHeight = (x, z, y) => freeways.surfaceAt(x, z, y);
    groundHooks.under = (x, z, y) => freeways.surfaceAt(x, z, y);
  }
  let gameplay = null; // js/gameplay.js (Melbourne), created once the HUD is up
  let helipad = null; // js/helipad.js
  let interiors = null; // js/interiors.js: the Quiet Room
  let shops = null; // js/shops.js: stores, gun shop, chop shop, respray
  let pub = null; // js/pub.js: Young & Jackson's front bar
  let casino = null; // js/casino.js: Crown Casino's gaming floor
  let penthouse = null; // js/penthouse.js: the Eureka Tower penthouse
  let race = null; // js/race.js, the Albert Park Grand Prix
  let streetRace = null; // js/street-race.js, night street races in traffic
  // Reuse teleport placement so saved players return at rest, close to their last positions.
  let freshPlayer = true; // no saved player: free roam spawns the taxi on Flinders St
  try {
    const saved = JSON.parse(localStorage.getItem(PLAYER_STATE_KEY));
    if (saved?.version === 1) {
      freshPlayer = false;
      for (const mode of Object.keys(controllerManager.entities)) {
        const p = saved.entities?.[mode];
        if (!p || ![p.x, p.y, p.z, p.heading].every(Number.isFinite)) continue;
        controllerManager.setMode(mode);
        controllerManager.teleportActiveTo(p.x, p.z, p.heading, p.y);
      }
      controllerManager.setMode(Object.hasOwn(controllerManager.entities, saved.activeMode) ? saved.activeMode : 'car');
    }
  } catch { /* Missing or unavailable storage does not prevent playing. */ }

  function savePlayerState() {
    if (controllerManager.beast || controllerManager.water?.active) return; // (a kangaroo, or the water, is not a place to be saved at)
    try {
      const entities = Object.fromEntries(Object.entries(controllerManager.entities).map(([mode, entity]) => [mode, (shops?.inside || interiors?.inside || casino?.inside || penthouse?.inside) && mode === 'person' ? (shops?.inside ? shops.exitSpot : penthouse?.inside ? penthouse.exitSpot : casino?.inside ? casino.exitSpot : interiors.exitSpot) : {
        x: entity.position.x, y: entity.position.y, z: entity.position.z, heading: entity.heading
      }])); // (saved inside the Quiet Room: back at its street door)
      localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify({ version: 1, activeMode: controllerManager.activeMode, entities }));
    } catch { /* Storage may be disabled or full. */ }
  }

  saveNow = savePlayerState;
  const cameraSystem = new CameraSystem(renderer.domElement, controllerManager);
  if (new URLSearchParams(location.search).has('power')) import('./power-lines.js').then((m) => { window.__power = m.createPowerLines(scene, cameraSystem); }); // suburban power poles and wires (?nopower skips)
  const touchControls = new TouchControls(controllerManager);
  const soundButton = document.getElementById('btn-sound');
  const audioSystem = new CityAudioSystem({ controllerManager, trafficSystem, highwayTraffic, streetDetails }, {
    onStateChange: updateSoundButton
  });
  const streetSounds = createStreetSounds({ audioSystem, camera: cameraSystem.camera, trams: tramSystem ? (x, z, r) => tramSystem.footprints(x, z, r) : null }); // (js/real-sounds.js)
  function updateSoundButton() {
    if (!soundButton) return;
    soundButton.disabled = !audioSystem.supported;
    soundButton.setAttribute('aria-pressed', String(audioSystem.enabled));
    soundButton.setAttribute('aria-label', audioSystem.enabled ? 'Mute sound' : 'Enable sound');
    soundButton.title = audioSystem.supported ? `${audioSystem.enabled ? 'Mute' : 'Enable'} sound [N]` : 'Web Audio is unavailable';
    soundButton.querySelector('use').setAttribute('href', audioSystem.enabled ? '#i-sound' : '#i-sound-off');
  }
  soundButton?.addEventListener('click', () => audioSystem.setEnabled(!audioSystem.enabled));
  updateSoundButton();
  // pagehide also covers navigation away on mobile; preserve the context across back-forward cache restores.
  window.addEventListener('pagehide', (event) => {
    savePlayerState();
    if (!event.persisted) audioSystem.dispose();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePlayerState(); });
  markInit('controllers');

  // Island-wide static geometry: chunk & distance-cull the small props, shadow stand-ins for the big casters
  // (scene-culling.js)
  await showLoadingStage('Preparing scene visibility and shadows...', 'culling');
  if (cityGrid.draped) { await cityGrid.draped; markInit('drapeWait'); } // (the ground's draping workers, js/terrain.js)
  const cullingRoots = ['ManhattanCityGrid', 'MelbourneCityGrid', 'ManhattanCityBlocks', 'ManhattanStreetDetails', 'ManhattanLandmarks', 'Boroughs', 'RoadMarkings']
    .map((name) => scene.getObjectByName(name))
    .filter(Boolean);
  if (QUALITY === 'low') console.info(`[compact] saved ${(await import('./compact.js')).compactGeometry(scene).toFixed(0)} MB of geometry`);
  setupSceneCulling(scene, cullingRoots, lightingSystem.sunLight.shadow, ['Trams', 'Trains'].map((n) => scene.getObjectByName(n)).filter(Boolean));
  if (tramSystem) { const raised = tramSystem.settleRails(); markInit(`railsSettled(${raised})`); } // the rails onto the rendered ground (js/trams.js)

  // Initialize static world matrices once, including the chunks and shadow proxies created above.
  // Crowd, tree and building-detail animation changes instance/pose buffers, not Object3D transforms.
  const dynamicRoots = [
    trafficSystem.group,
    ...(tramSystem ? [tramSystem.group] : []),
    ...(trainSystem ? [trainSystem.group] : []),
    highwayTraffic.group,
    scene.getObjectByName('StoreClusteredLights'),
    scene.getObjectByName('StreetClusteredLights'),
    ...Object.values(controllerManager.entities).map((entity) => entity.mesh),
    controllerManager.entities.cyclist.helmet
  ];
  if (IS_MELBOURNE) {
    melbNight = (await import('./melb-night.js')).createMelbNight({ scene, lightingSystem });
    window.__melbNight = melbNight;
    streetArt = (await import('./street-art.js')).createStreetArt({ scene, night: lightingSystem.uNightFactor }); // real Melbourne street art decals
  }
  scene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
  // Everything added to the scene after this (mission markers, gunfire effects, the people, ...) moves: keep its
  // world matrices up to date every frame too
  const staticChildren = new Set(scene.children);
  markInit('culling');

  // 5. TSL RenderPipeline with Half-Res Screen Space Reflections (SSRNode), Bloom & Filmic Toning
  //    Fade out distant and matte surfaces so SSR spends its rays on visible glossy reflections.
  await showLoadingStage('Setting up visual effects, map and interface...', 'ui');
  // Low quality renders straight to the screen (tone mapping only); medium adds bloom and the grade; high also has the
  // screen-space reflections
  let colorGrade, renderPipeline;
  let compileTarget = null, compileMRT = null; // what precompileShaders() renders into (the scene pass, if any)
  if (Q.postFX === 'none') {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    colorGrade = { applyPreset: setFilmLook };
    renderPipeline = { render: () => renderer.render(scene, cameraSystem.camera) };
  } else if (Q.postFX === 'bloom') {
    const scenePass = pass(scene, cameraSystem.camera);
    scenePass.renderTarget.storeMultisampledColorBuffer = false;
    colorGrade = createPostProcessing(renderer, createScreenEffects(scenePass, cameraSystem.camera, 'bloom'), vec4(0));
    compileTarget = scenePass.renderTarget;
    renderPipeline = new THREE.RenderPipeline(renderer, colorGrade.outputNode);
  } else {
    const scenePass = pass(scene, cameraSystem.camera);
    // The multisampled colour attachments (output, normal, metalRough) only need resolving, never storing: discarding
    // them spares the GPU writing 3 x 4 samples per pixel to memory every frame (transient, memoryless attachments where
    // the browser supports them). The multisampled depth stays stored: SSR reads it.
    scenePass.renderTarget.storeMultisampledColorBuffer = false;
    const ssrFade = smoothstep(360.0, 180.0, positionView.z.negate());
    const maxSSRRoughness = 0.75;
    const sceneMRT = mrt({
      output: output,
      normal: normalView,
      ...(Q.postScale === 1 ? { velocity } : {}), // (phones skip TRAA, so no velocity target)
      metalRough: vec2(roughness.lessThan(maxSSRRoughness).select(metalness.mul(ssrFade), 0), roughness)
    });
    sceneMRT.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
    sceneMRT.setBlendMode('metalRough', new THREE.BlendMode(THREE.MaterialBlending));
    scenePass.setMRT(sceneMRT);

    const scenePassColor = scenePass.getTextureNode('output');
    const scenePassDepth = scenePass.getTextureNode('depth');
    const scenePassNormal = scenePass.getTextureNode('normal');
    const scenePassMetalRough = scenePass.getTextureNode('metalRough');

    const ssrPass = ssr(scenePassColor, scenePassDepth, scenePassNormal, {
      metalnessNode: scenePassMetalRough.r,
      roughnessNode: scenePassMetalRough.g,
      camera: cameraSystem.camera
    });
    ssrPass.resolutionScale = 0.5 * Q.postScale; // half resolution (x0.75 more on phones)
    ssrPass.blurQuality = 1;
    ssrPass.maxDistance.value = 42;
    ssrPass.thickness.value = 0.85;
    // Fewer coarse steps, then refine detected hits to keep reflection edges precise.
    ssrPass.quality.value = 0.25;
    ssrPass.binaryRefine = true;
    ssrPass.intensity.value = 0.50;
    ssrPass.screenEdgeFadeBlack = true;

    // Roughness mip blur must not spread reflections back onto matte or nonreflective surfaces.
    const reflectionMask = scenePassMetalRough.r.greaterThan(0).select(smoothstep(maxSSRRoughness, 0.55, scenePassMetalRough.g), 0);
    const reflections = ssrPass.mul(reflectionMask);
    colorGrade = createPostProcessing(renderer, createScreenEffects(scenePass, cameraSystem.camera, 'full'), reflections);
    compileTarget = scenePass.renderTarget;
    compileMRT = sceneMRT;
    renderPipeline = new THREE.RenderPipeline(renderer, colorGrade.outputNode);
  }


  // Melbourne's teleport destinations replace the New York ones in the popover
  if (IS_MELBOURNE) {
    const pop = document.getElementById('teleport-popover');
    for (const b of pop.querySelectorAll('[data-teleport]')) b.remove();
    for (const [key, loc] of Object.entries(TELEPORT_LOCATIONS)) {
      const b = document.createElement('button');
      b.className = 'pop-item tp-btn';
      b.type = 'button';
      b.dataset.teleport = key;
      const n = document.createElement('span');
      n.className = 'pop-name';
      n.textContent = loc.name;
      const sub = document.createElement('span');
      sub.className = 'pop-sub';
      sub.textContent = loc.sub;
      b.append(n, sub);
      pop.append(b);
    }
  }

  // 6. Wire UI Controls (Strictly using safe DOM APIs: textContent, classList, addEventListener)
  const modeButtons = document.querySelectorAll('[data-mode]');
  const cameraButtons = document.querySelectorAll('[data-camera]');
  const timeButtons = document.querySelectorAll('[data-time]');
  const teleportButtons = document.querySelectorAll('[data-teleport]');
  const hudToggleBtn = document.getElementById('btn-toggle-hud');
  
  // The car and weather buttons: one press, the next one (also X and Y)
  const carCycleBtn = document.getElementById('btn-car-cycle');
  const weatherBtn = document.getElementById('btn-weather');
  const weatherLabel = document.getElementById('weather-label');
  if (!IS_MELBOURNE) { if (carCycleBtn) carCycleBtn.hidden = true; }
  let vehiclePicker = null;
  if (carCycleBtn) carCycleBtn.addEventListener('click', () => vehiclePicker?.toggle());
  window.addEventListener('keydown', (e) => {
    if (isTypingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    // (Y no longer changes the weather: weather switching is off)
    else if (e.code === 'KeyX' && vehiclePicker) vehiclePicker.toggle();
  });

  // Graphics menu: High / Medium / Low, the current one ticked; picking another saves it and reloads (js/quality.js)
  {
    const label = document.getElementById('quality-label');
    const names = { low: 'GFX Low', medium: 'GFX Med', high: 'GFX High' };
    const picked = POTATO ? 'potato' : QUALITY;
    if (label) label.textContent = POTATO ? 'GFX Potato' : names[QUALITY];
    const note = document.getElementById('quality-note');
    if (note) note.textContent = GPU_NAME ? `Graphics card: ${GPU_NAME}` : '';
    const sharperBtn = document.getElementById('btn-sharper');
    if (sharperBtn && IS_MOBILE) {
      sharperBtn.hidden = false;
      sharperBtn.classList.toggle('active', SHARPER);
      sharperBtn.setAttribute('aria-pressed', String(SHARPER));
      sharperBtn.addEventListener('click', () => setSharper(!SHARPER));
    }
    for (const b of document.querySelectorAll('[data-quality]')) {
      const level = b.dataset.quality;
      b.classList.toggle('active', level === picked);
      b.setAttribute('aria-pressed', String(level === picked));
      b.addEventListener('click', () => {
        if (level === picked) { closePopovers(); return; }
        setQuality(level);
      });
    }
  }
  // Auto step-down (auto mode only): applied live where possible, a reload only for what needs a rebuild
  let curTier = QUALITY, slowToasted = false;
  const qToast = (text) => {
    if (window.__city?.missions?.titling) return void setTimeout(() => qToast(text), 800); // (?rat: not over a job's title)
    const t = document.createElement('div');
    t.textContent = text; t.setAttribute('role', 'status');
    t.style.cssText = 'position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:120;font:600 13px system-ui,sans-serif;color:#fff;background:#000c;border:1px solid #f5c518;padding:8px 14px;border-radius:8px;pointer-events:none';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 5000);
  };
  const autoStepDown = () => {
    if (MANUAL_QUALITY) { if (!slowToasted && curTier !== 'low') { slowToasted = true; qToast('Running slow \u2014 try Low'); } return false; }
    const next = lowerTier(curTier);
    if (!next) return false;
    // High -> Medium needs the effects pipeline and materials rebuilt (reload, remembered); Medium -> Low is live
    if (curTier === 'high') { rememberAutoQuality(next); return false; } // (no reload mid-game: from the next visit; the governor steps down live now)
    applyTierLive(next);
    curTier = next;
    renderer.shadowMap.enabled = Q.shadows;
    lightingSystem.sunLight.castShadow = Q.shadows;
    cameraSystem.camera.far = Q.cameraFar; cameraSystem.camera.updateProjectionMatrix();
    pixelRatio = Q.pixelRatio; scaleDue = true;
    if (next === 'low') {
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
      colorGrade = { applyPreset: setFilmLook };
      renderPipeline = { render: () => renderer.render(scene, cameraSystem.camera) };
    }
    const lbl = document.getElementById('quality-label');
    if (lbl) lbl.textContent = { low: 'GFX Low', medium: 'GFX Med', high: 'GFX High' }[next];
    rememberAutoQuality(next);
    return true;
  };

  // --- Frame-rate governor (no reloads) -------------------------------------------------------------------------------
  // After a 10 s warm-up, the median frame time over 2 s windows: under 45 fps steps one notch down, over 57 fps for
  // three windows in a row steps one back up (never above the chosen tier). A step down soon after a step up doubles the
  // wait for the next step up, so it doesn't oscillate. Order: post FX, shadows (smaller, then off), view distance,
  // traffic/pedestrian density, then the render scale down to its floor. A manual GFX choice only gets the render scale.
  const baseFx = { pipeline: renderPipeline, grade: colorGrade, tm: renderer.toneMapping, exposure: renderer.toneMappingExposure };
  const stashedMrt = [];
  const baseView = { viewDist: Q.viewDist, cullScale: Q.cullScale, shadowReach: Q.shadowReach };
  const NOTCH_NAMES = ['full', 'no post FX', 'shadows small', 'no shadows', 'short view', 'scaled'];
  const govSteps = [
    { // post FX off: render straight to the screen with tone mapping
      down() {
        if (Q.postFX === 'none') return;
        baseFx.pipeline = renderPipeline; baseFx.grade = colorGrade; baseFx.tm = renderer.toneMapping; baseFx.exposure = renderer.toneMappingExposure;
        renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
        colorGrade = { applyPreset: setFilmLook };
        renderPipeline = { render: () => renderer.render(scene, cameraSystem.camera) };
        if (Q.postFX === 'full') scene.traverse((o) => {
          const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
          for (const m of ms) if (m.mrtNode && !stashedMrt.some((e) => e.m === m)) { stashedMrt.push({ m, mrt: m.mrtNode }); m.mrtNode = null; m.needsUpdate = true; }
        });
      },
      up() {
        if (Q.postFX === 'none') return;
        renderPipeline = baseFx.pipeline; colorGrade = baseFx.grade;
        renderer.toneMapping = baseFx.tm; renderer.toneMappingExposure = baseFx.exposure;
        for (const e of stashedMrt) { e.m.mrtNode = e.mrt; e.m.needsUpdate = true; }
        stashedMrt.length = 0;
        colorGrade.applyPreset(lightingSystem.activePresetId);
      }
    },
    { down() { Q.shadowReach = baseView.shadowReach * 0.5; }, up() { Q.shadowReach = baseView.shadowReach; } },
    { down() { if (Q.shadows) { renderer.shadowMap.enabled = false; lightingSystem.sunLight.castShadow = false; } },
      up() { if (Q.shadows) { renderer.shadowMap.enabled = true; lightingSystem.sunLight.castShadow = true; } } },
    { down() { Q.viewDist = Math.min(Q.viewDist, 1200); Q.cullScale = baseView.cullScale * 0.7; },
      up() { Q.viewDist = baseView.viewDist; Q.cullScale = baseView.cullScale; } }
  ]; // (the governor no longer thins the traffic and people: empty streets were worse than a lower resolution)
  let notch = 0; // steps applied: 0 = the tier as chosen
  const govMax = govSteps.length + 1; // the last notch is the render scale (stepped continuously down to its floor)
  const manualOnlyScale = false; // a forced tier is only a ceiling: the governor still steps down from it
  // Target ~50 fps: under 45 steps down, over 57 (a 60 Hz display with room to spare) for a few windows steps back up
  const GOV_DOWN_FPS = 45, GOV_UP_FPS = 57;
  const govFrames = [];
  let govClock = 0, govWindowT = 0, goodWindows = 0, upNeed = 3, lastUpAt = -1e9, govLastFps = 0;
  // Resizing the canvas wipes it. The governor runs after the frame is drawn, so a new scale waits for the next frame's draw:
  // set on the spot, the screen showed one blank (black) frame at every step up or down.
  let scaleDue = false;
  const applyScale = () => { if (scaleDue) { scaleDue = false; renderer.setPixelRatio(pixelRatio); } };
  const median = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
  const stepDown = () => {
    if (manualOnlyScale || notch >= govMax) {
      if (pixelRatio > Q.minPixelRatio + 0.01) { pixelRatio = Math.max(Q.minPixelRatio, pixelRatio * 0.85); scaleDue = true; return true; }
      return false;
    }
    if (notch < govSteps.length) {
      govSteps[notch].down(); notch++;
      if (notch >= govSteps.length) { try { localStorage.setItem('gta-melbourne-light-buildings', '1'); } catch { /* storage unavailable */ } } // next load: light building shading
      return true;
    }
    notch = govMax; // render scale, from the next window on
    if (pixelRatio > Q.minPixelRatio + 0.01) { pixelRatio = Math.max(Q.minPixelRatio, pixelRatio * 0.85); scaleDue = true; }
    return true;
  };
  const stepUp = () => {
    if (pixelRatio < Q.pixelRatio - 0.01) { pixelRatio = Math.min(Q.pixelRatio, pixelRatio * 1.1); scaleDue = true; return true; }
    if (manualOnlyScale || notch === 0) return false;
    if (notch === govMax) notch = govSteps.length;
    else { notch--; govSteps[notch].up(); }
    return true;
  };
  // Distress: the notches above need 10 s of normal frames and ignore stalls over 1 s, so a phone at 1-5 fps (and a manual
  // High pick, which never changed tier) stayed stuck. Here every frame counts (up to 5 s each): once ~4 s of frames after
  // an 8 s grace average under DISTRESS_FPS, drop one tier (reload, so effects and materials are rebuilt) and toast it
  // after the reload. Manual picks are lowered too (saved as the player's choice); only automatic picks step back up.
  const noGovern = new URLSearchParams(location.search).has('nogovern');
  let distressClock = 0, distressT = 0, distressN = 0, lowered = false;
  const distressFrame = (rawDt) => {
    if (noGovern || lowered || rawDt <= 0 || !warmedUp) return;
    distressClock += Math.min(rawDt, 5);
    if (distressClock < 8) return;
    distressT += Math.min(rawDt, 5); distressN++;
    if (distressT < DISTRESS_SECS) return;
    const fps = distressN / distressT;
    distressT = 0; distressN = 0;
    if (fps >= DISTRESS_FPS) return;
    const next = lowerTier(curTier);
    if (!next) return;
    lowered = true;
    // No reload (players saw the game restart over and over): every live notch at once, and the lower tier from the
    // next visit for an automatic pick
    while (notch < govSteps.length) stepDown();
    if (!MANUAL_QUALITY) rememberAutoQuality(next);
    qToast('Running slow \u2014 effects turned down');
  };
  { const n = takeLoweredNotice(); if (n) setTimeout(() => qToast(n), 9000); }
  // On Low and still under 20 fps for 15 s: point at Potato once ever (never switched by itself)
  let hintClock = 0, hintSlow = 0, hintDone = POTATO;
  try { hintDone = hintDone || !!localStorage.getItem('gta-melbourne-potato-hint'); } catch { /* storage unavailable */ }
  const potatoHintFrame = (rawDt) => {
    if (hintDone || curTier !== 'low' || !warmedUp || rawDt <= 0 || rawDt > 5 || document.hidden) return;
    if ((hintClock += rawDt) < 8) return; // (the first seconds are still loading things)
    hintSlow = rawDt > 1 / 20 ? hintSlow + rawDt : Math.max(0, hintSlow - rawDt * 2);
    if (hintSlow < 15) return;
    hintDone = true;
    try { localStorage.setItem('gta-melbourne-potato-hint', '1'); } catch { /* storage unavailable */ }
    const hint = document.createElement('button');
    hint.type = 'button'; hint.id = 'potato-hint';
    hint.textContent = 'Running slow? Try GFX Potato  \u2715';
    hint.style.cssText = 'position:fixed;left:calc(8px + env(safe-area-inset-left));z-index:40;min-height:32px;max-width:60vw;font:600 11px system-ui,sans-serif;color:#fff;background:#000c;border:1px solid #f5c518;padding:4px 8px;border-radius:8px;cursor:pointer';
    // upright, the toolbar is two rows with the map under it: the note goes below them, and moves when the phone is turned
    const place = () => { hint.style.top = `calc(${innerHeight > innerWidth ? 236 : 64}px + env(safe-area-inset-top))`; };
    place(); addEventListener('resize', place);
    hint.addEventListener('click', () => { hint.remove(); removeEventListener('resize', place); });
    document.body.appendChild(hint);
    setTimeout(() => { hint.remove(); removeEventListener('resize', place); }, 12000); // (said once, then out of the way)
  };
  /** Called every frame with the real frame time */
  const governorFrame = (rawDt) => {
    distressFrame(rawDt);
    if (rawDt <= 0 || rawDt > 1) return; // a stall (tab switch, shader compile) says nothing about the steady rate
    govClock += rawDt;
    if (govClock < 10) return; // warm-up
    govFrames.push(rawDt); govWindowT += rawDt;
    if (govWindowT < 2) return;
    const fps = 1 / median(govFrames);
    govFrames.length = 0; govWindowT = 0; govLastFps = fps;
    if (fps < GOV_DOWN_FPS) {
      goodWindows = 0;
      if (govClock - lastUpAt < 30) upNeed = Math.min(150, upNeed * 4); // (a step up that didn't hold: 24 s, 96 s, then 5 min before trying again)
      stepDown();
    } else if (fps > GOV_UP_FPS) {
      if (++goodWindows >= upNeed) { goodWindows = 0; if (stepUp()) lastUpAt = govClock; }
    } else goodWindows = 0;
  };
  const elFps = document.getElementById('hud-fps');
  const fpsWindow = [];
  let lowRun = 0;
  // F3 toggles a stats overlay: fps, tier, render scale, draw calls, triangles
  const statEl = document.createElement('div');
  statEl.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99;font:11px monospace;color:#9f9;background:#0009;padding:3px 6px;display:none;pointer-events:none;white-space:pre';
  document.body.appendChild(statEl);
  const toggleStats = () => { statEl.style.display = statEl.style.display === 'none' ? 'block' : 'none'; };
  window.addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); toggleStats(); } });
  // phones have no F3: ?stats opens it at load, and a tap on the fps number in the title bar toggles it
  if (new URLSearchParams(location.search).has('stats')) statEl.style.display = 'block';
  if (elFps) { elFps.style.pointerEvents = 'auto'; elFps.addEventListener('click', toggleStats); }
  const frameTimes = []; // [wall time ms, frame ms] of the last second, for the overlay's mean and worst

  const elMode = document.getElementById('hud-active-mode');
  const elCamera = document.getElementById('hud-active-camera');
  const elSpeed = document.getElementById('hud-speed');
  const elSpeedMeter = document.getElementById('hud-speed-meter');
  const elNitro = document.getElementById('hud-nitro'), elNitroFill = document.getElementById('hud-nitro-fill');
  const elAltitude = document.getElementById('hud-altitude');
  const elLocation = document.getElementById('hud-location');
  const elControlsHint = document.getElementById('hud-controls-hint');
  const gamepadControls = new GamepadControls(controllerManager, cameraSystem, {
    onCycleMode: (step) => {
      const modes = ['person', 'car', 'cyclist', 'helicopter'];
      selectMode(modes[(modes.indexOf(controllerManager.activeMode) + step + modes.length) % modes.length]);
    },
    onToggleMap: () => mapSystem.toggleFullMap(!mapSystem.isFullMapOpen),
    onCloseMap: () => mapSystem.toggleFullMap(false)
  });

  // Keyboard guide for each mode: [keys, action]
  const controlHints = {
    person: IS_MELBOURNE
      ? [[['WASD'], 'Move'], [['Shift'], 'Sprint'], [['F'], 'Get in'], [['Shift', '1-4'], 'Mode'], [['Click'], 'Take the mouse, shoot'], [['RMB', 'Q'], 'Aim / scope'], [['R'], 'Reload'], [['T'], 'Talk']]
      : [[['W', 'S'], 'Walk / Run'], [['A', 'D'], 'Turn'], [['Space'], 'Jump'], [['Drag'], 'Orbit']],
    car: IS_MELBOURNE
      ? [[['W', 'S'], 'Drive / Reverse'], [['A', 'D'], 'Steer'], [['Space'], 'Handbrake'], [['Shift'], 'Nitrous (N₂O)'], [['F'], 'Get out'], [['B'], 'Horn'], [['P'], 'Rideshare shift']]
      : [[['W', 'S'], 'Drive / Reverse'], [['A', 'D'], 'Steer'], [['B'], 'Horn'], [['Drag'], 'Orbit']],
    cyclist: [[['W', 'S'], 'Pedal / Brake'], [['A', 'D'], 'Lean & Turn'], [['Shift'], 'Sprint'], [['F'], 'Get off'], [['Drag'], 'Orbit']],
    jetski: [[['W', 'S'], 'Throttle / Reverse'], [['A', 'D'], 'Lean & Turn'], [['F'], 'Get off'], [['Drag'], 'Orbit']],
    helicopter: [[['W', 'S'], 'Pitch'], [['A', 'D'], 'Yaw'], [['Space', 'E'], 'Ascend'], [['Q', 'C'], 'Descend']]
  };
  // Top speeds in mph (controllers.js caps them at 8.2, 36, 19 & 52 m/s): full scale of the speed meter
  // (km/h in Melbourne)
  const topSpeedMph = { person: 30, car: 130, cyclist: 40, helicopter: 187, jetski: 120 };

  function renderControlHints(mode) {
    if (!elControlsHint) return;
    const items = (controlHints[mode] || []).map(([keys, action]) => {
      const item = document.createElement('span');
      item.className = 'hint';
      for (const key of keys) {
        const kbd = document.createElement('kbd');
        kbd.textContent = key;
        item.appendChild(kbd);
      }
      const label = document.createElement('span');
      label.className = 'hint-label';
      label.textContent = action;
      item.appendChild(label);
      return item;
    });
    elControlsHint.replaceChildren(...items);
  }

  function selectMode(mode) {
    // Melbourne: getting into and out of cars goes through js/gameplay.js, which keeps taken and parked cars straight
    if (window.__city?.balloonRide?.holds(mode)) return; // (no stepping out of a balloon in the air)
    if (gameplay && !gameplay.beforeMode(mode)) return;
    controllerManager.setMode(mode);
    touchControls.setMode(controllerManager.activeMode);
    gamepadControls.reset();
    modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
    });
    document.body.dataset.mode = mode;
    const ent = controllerManager.getActiveEntity();
    if (elMode) elMode.textContent = ent.label;
    renderControlHints(mode);

    // If currently on a static scenic camera, switch to 3rd-Person Chase so user sees their selected character/vehicle
    const currentCam = cameraSystem.getActivePreset();
    if (currentCam.category !== 'follow') {
      selectCamera('chase', false);
    }
  }

  // (one camera to play with: behind the player. The other presets in js/cameras.js are for films and scripted pictures)
  function selectCamera(camId, snap = false) {
    cameraSystem.setCameraPreset(camId, snap);
    cameraButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-camera') === camId);
    });
    const preset = cameraSystem.getActivePreset();
    if (elCamera) elCamera.textContent = preset.name;
  }

  function selectTime(timeId) {
    lightingSystem.applyPreset(timeId);
    colorGrade.applyPreset(lightingSystem.activePresetId);
    timeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-time') === timeId);
    });
  }

  // Popovers (native [popover]: light dismiss & Esc for free) open against the control that toggles them: data-anchor
  // names the element they sit above / below, data-align the one whose right edge they line up with
  const popovers = document.querySelectorAll('.popover[popover]');
  const supportsPopover = typeof HTMLElement.prototype.togglePopover === 'function';
  function closePopovers() {
    if (!supportsPopover) return;
    popovers.forEach((pop) => {
      if (pop.matches(':popover-open')) pop.hidePopover();
    });
  }
  popovers.forEach((pop) => {
    const invoker = document.querySelector(`[popovertarget="${pop.id}"]`);
    pop.addEventListener('beforetoggle', (e) => {
      const open = e.newState === 'open';
      if (invoker) invoker.classList.toggle('is-open', open);
      if (!open) return;
      const anchor = document.getElementById(pop.dataset.anchor) || invoker;
      const align = document.getElementById(pop.dataset.align) || invoker;
      if (!anchor || !align) return;
      const r = anchor.getBoundingClientRect();
      const spaceAbove = Math.max(0, r.top - 20);
      const spaceBelow = Math.max(0, window.innerHeight - r.bottom - 20);
      let above = pop.dataset.side === 'above';
      // The camera control moves to the top on touch screens; open toward the available space.
      if ((above ? spaceAbove : spaceBelow) < 160) above = spaceAbove > spaceBelow;
      pop.style.right = `${Math.max(8, window.innerWidth - align.getBoundingClientRect().right)}px`;
      if (above) {
        pop.style.top = 'auto';
        pop.style.bottom = `${window.innerHeight - r.top + 8}px`;
        pop.style.maxHeight = `${spaceAbove}px`;
      } else {
        pop.style.bottom = 'auto';
        pop.style.top = `${r.bottom + 8}px`;
        pop.style.maxHeight = `${spaceBelow}px`;
      }
    });
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectMode(btn.getAttribute('data-mode'));
    });
  });

  cameraButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCamera(btn.getAttribute('data-camera'), true);
      closePopovers();
    });
  });



  timeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      closePopovers();
      if (weather.mode === 'live') { weather.withTime(() => selectTime(btn.getAttribute('data-time'))); return; } // Live Melbourne keeps its weather over the new time
      if (weather.owns) weather.set('realtime'); // picking a time of day by hand goes back to Real time
      selectTime(btn.getAttribute('data-time'));
    });
  });

  // A mouse click mustn't leave the focus on a HUD button, or Space (jump / ascend) and Enter would press it again
  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button') : null;
    if (btn && e.detail > 0) btn.blur();
  });

  // Where you are: the place's name over its street corner, drawn as a pair of NYC street-name signs
  const roadNames = new Set(ROADS.map((r) => r.name));
  const placeNames = new Set(NYC_LANDMARKS.map((l) => l.name));
  let locationText = '';
  function renderLocation(label) {
    if (casino?.inside) label = 'The Casino';
    if (!elLocation || label === locationText) return;
    locationText = label;
    let place = '';
    let streets = label;
    const split = label.indexOf(' · ');
    if (split >= 0) {
      place = label.slice(0, split);
      streets = label.slice(split + 3);
    } else if (placeNames.has(label) || (!label.includes(' & ') && !roadNames.has(label))) {
      place = label;
      streets = '';
    }
    const nodes = [];
    if (place) {
      const el = document.createElement('div');
      el.className = 'location-place';
      el.textContent = place;
      nodes.push(el);
    }
    if (streets) {
      const row = document.createElement('div');
      row.className = 'location-signs';
      if (streets.startsWith('near ')) {
        streets = streets.slice(5);
        const near = document.createElement('span');
        near.className = 'location-near';
        near.textContent = 'near';
        row.appendChild(near);
      }
      for (const name of streets.split(' & ')) {
        const sign = document.createElement('span');
        sign.className = 'street-sign';
        sign.textContent = name;
        row.appendChild(sign);
      }
      nodes.push(row);
    }
    elLocation.replaceChildren(...nodes);
  }

  // Flinders St just west of Swanston St, facing east along it (the station on the right)
  const FREE_START = { x: TELEPORT_LOCATIONS.flinders.x - 70, z: TELEPORT_LOCATIONS.flinders.z + 36.5, heading: Math.PI / 2 };
  function teleportTo(x, z, heading = Math.PI) {
    window.__city?.balloonRide?.abandon();
    const destination = controllerManager.teleportActiveTo(x, z, heading);
    touchControls.reset();
    gamepadControls.reset();
    cameraSystem.resetForTeleport();
    selectCamera('chase', true);
    // (a job's objective stays the waypoint after a teleport, so the GPS route to it starts from the new spot)
    return destination;
  }
  // Safety net for the freeways (js/freeways.js): a car that is stuck down a tunnel or a cutting (under 1 m/s for 4 s with
  // the throttle held) or has fallen through every ground layer (half a second 3 m under the ground with no tunnel floor
  // under it) is put back on the nearest street that has no freeway over it or a cutting under it
  let rescueStuck = 0, rescueFall = 0;
  function nearestStreet(x, z) {
    let best = null, bd = Infinity;
    for (const r of ROADS) {
      if (r.highway || !r.pts || /CITYLINK|FREEWAY|TUNNEL|RAMP/i.test(r.raw || r.name || '')) continue;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], c = r.pts[i + 1], dx = c.x - a.x, dz = c.z - a.z, L2 = dx * dx + dz * dz;
        if (L2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)), px = a.x + dx * t, pz = a.z + dz * t;
        const d = Math.hypot(px - x, pz - z);
        if (d >= bd || freewayClearance(px, pz, 4) < 6) continue;
        bd = d; best = { x: px, z: pz, h: Math.atan2(dx, dz) };
      }
    }
    return best;
  }
  function freewayRescue(dt) {
    if (controllerManager.activeMode !== 'car') { rescueStuck = rescueFall = 0; return; }
    const c = controllerManager.getActiveEntity(), p = c.position, k = controllerManager.keys;
    const kind = freeways.layerKind(p.x, p.z, p.y);
    const held = !!(k.forward || k.backward);
    rescueStuck = (kind === 'tunnel' || kind === 'cutting') && held && Math.abs(c.speed) < 1 ? rescueStuck + dt : 0;
    rescueFall = kind === null && p.y < terrainHeight(p.x, p.z) - 3 ? rescueFall + dt : 0;
    if (rescueStuck < 4 && rescueFall < 0.5) return;
    console.info(`[freeways] car ${rescueStuck >= 4 ? 'stuck in a ' + kind : 'below the ground'} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: back to the nearest street`);
    rescueStuck = rescueFall = 0;
    const s = nearestStreet(p.x, p.z);
    if (s) teleportTo(s.x, s.z, s.h);
  }

  // Hooks for scripted checks (tools and the browser console): teleport, switch modes and cameras
  window.__city = { outskirts, cityClutter, streetDetails, weather, scene, renderer, controllerManager, cameraSystem, trafficSystem, teleportTo, bridges, railOverpasses, stationPlatforms, concourse, freeways, highwayTraffic, get map() { return mapSystem; }, selectCamera: (id) => selectCamera(id, true), selectMode: (m) => selectMode(m) };

  const mapSystem = new NYCMapSystem({
    controllerManager,
    cameraSystem,
    trafficSystem,
    allBlocks: cityBlocks.allBlocks,
    onToggle: (open) => {
      controllerManager.resetInput();
      touchControls.setEnabled(!open);
      gamepadControls.setEnabled(!open);
      mapSystem?.onOpenChange?.(open);
      const mapHint = document.getElementById('fullmap-hover-info');
      if (open && touchControls.available && mapHint) {
        mapHint.textContent = 'Tap to set your waypoint · Drag to pan · Use + / − to zoom';
      }
    },
    onTeleport: teleportTo
  });

  // GTA Melbourne's story missions (js/missions.js), and a Jobs list in the teleport menu that takes you to any job
  // The cast (js/people.js): the player's character, the nearest pedestrians as realistic Rocketbox people
  // (MIT), and Vince and Kaz at their jobs
  const cast = IS_MELBOURNE ? (await import('./people.js')) : null;
  const castSystem = cast ? cast.createCast({ scene, controllerManager, night: lightingSystem.uNightFactor }) : null;
  if (cast) cast.castHook.cast = castSystem;
  window.__city.cast = castSystem;
  markInit('cast');
  // St Kilda: the café on Acland Street and St Kilda Pier (js/stkilda.js)
  const stkilda = IS_MELBOURNE ? (await import('./stkilda.js')).createStKilda({ scene, cast: castSystem, controllerManager }) : null;
  // Recorded Australian voices for the characters, pedestrians and police (js/voice-manager.js, data/character-voices.json)
  const voices = IS_MELBOURNE ? await (await import('./voice-manager.js')).createVoiceManager({
    audioSystem, cameraSystem, trafficSystem, controllerManager, isCinematic: () => document.body.classList.contains('cinematic')
  }).catch((e) => { console.warn('[voices]', e); return null; }) : null;
  window.__city.voices = voices;
  markInit('voices');
  if (freeways) window.__city.freewayRescue = freewayRescue; // (scripted checks step the safety net directly)
  window.__city.stkilda = stkilda;
  window.__city.artworks = artworks;
  markInit('stkilda');
  // Arbory Afloat, the floating bar on the Yarra below Flinders Street Station (js/arbory-afloat.js)
  const arbory = IS_MELBOURNE ? (await import('./arbory-afloat.js')).createArboryAfloat({ scene, controllerManager, cast: castSystem, lightingSystem }) : null;
  window.__city.arbory = arbory;
  // The Yarra's boats: cruise ferries, a water taxi, launch, tinnies and rowing eights (js/river-boats.js)
  const riverBoats = IS_MELBOURNE && !POTATO ? (await import('./river-boats.js')).createRiverBoats({ scene, lightingSystem }) : null;
  window.__city.riverBoats = riverBoats;
  markInit('arbory');
  // The CityLink rave under the viaduct at Punt Rd (js/citylink-rave.js)
  const rave = IS_MELBOURNE ? (await import('./citylink-rave.js')).createCitylinkRave({ scene, cast: castSystem, lightingSystem }) : null;
  window.__city.rave = rave;
  markInit('rave');
  // Hot air balloons over the city by day (js/balloons.js)
  const balloons = IS_MELBOURNE && !POTATO ? (await import('./balloons.js')).createBalloons({ scene, lightingSystem }) : null;
  window.__city.balloons = balloons;
  markInit('balloons');
  // Simulated air traffic on the real YMML approach paths, high overflights with contrails, light planes (js/planes.js; ?noplanes skips)
  if (IS_MELBOURNE && !POTATO && !new URLSearchParams(location.search).has('noplanes')) {
    try { window.__city.planes = await (await import('./planes.js')).createPlanes({ scene, lightingSystem, lite: QUALITY === 'low' }); } catch (err) { console.warn('[planes]', err); }
  }
  // The Yarra's bike and foot path with cyclists on it (js/river-path.js)
  const riverPath = IS_MELBOURNE ? (await import('./river-path.js')).createRiverPath({ scene, controllerManager, cast: castSystem }) : null;
  window.__city.riverPath = riverPath;
  // The player's bicycle: the ones standing about the city, F to get on and off (js/bicycle.js)
  const bicycles = IS_MELBOURNE ? (await import('./bicycle.js')).createBicycles({ scene, controllerManager, selectMode, getGameplay: () => gameplay,
    riverLine: (await import('./river-path-line.js')).buildPathLine }) : null;
  window.__city.bicycles = bicycles;
  markInit('riverPath');
  // Dogs: the off-leash park in Fawkner Park and dogs on leads beside pedestrians (js/dogs.js)
  const zooAnimals = IS_MELBOURNE ? createZooAnimals({ scene }) : null; // js/zoo-animals.js
  if (zooAnimals) window.__city.zooAnimals = zooAnimals;
  const dogs = IS_MELBOURNE ? (await import('./dogs.js')).createDogs({ scene, controllerManager, cast: castSystem, getAudio: () => window.__city.audio, getPeds: () => trafficSystem.peds, getCars: () => trafficSystem.cars, getMissions: () => missionSystem }) : null;
  window.__city.dogs = dogs;
  markInit('dogs');
  // Wildlife: gulls, pelicans, ducks, pigeons, magpies, lapwings, lorikeets, possums, flying foxes, butterflies (js/wildlife.js; ?nowildlife turns it off)
  let wildlife = null;
  if (IS_MELBOURNE && !POTATO && !new URLSearchParams(location.search).has('nowildlife')) {
    try { wildlife = (await import('./wildlife.js')).createWildlife({ scene, controllerManager, cameraSystem, lightingSystem, getAudio: () => window.__city.audio, getCars: () => trafficSystem.cars }); } catch (err) { console.warn('[wildlife]', err); }
  }
  window.__city.wildlife = wildlife;
  // Food-delivery scooters riding the CBD's roads (js/delivery-scooters.js)
  const deliveryScooters = IS_MELBOURNE ? (await import('./delivery-scooters.js')).createDeliveryScooters({ scene, trafficSystem, controllerManager, cast: castSystem }) : null;
  window.__city.deliveryScooters = deliveryScooters;
  markInit('deliveryScooters');
  window.__city.audio = audioSystem;
  if (freeways) audioSystem.inTunnel = (q) => q.y < 14 && freeways.layerKind(q.x, q.z, q.y) === 'tunnel';
  // The Quiet Room, Gus's bar (js/interiors.js): a sealed room the player goes into through its door
  // walking in through a door: a short cut scene (js/door-scene.js), shared by the Quiet Room, the casino and the penthouse
  const doorScene = IS_MELBOURNE ? (await import('./door-scene.js')).createDoorScene({ cm: controllerManager, cameraSystem, cast: castSystem }) : null;
  window.__city.doorScene = doorScene;
  interiors = IS_MELBOURNE ? (await import('./interiors.js')).createInteriors({ scene, controllerManager, cameraSystem, lightingSystem, cast: castSystem, voices, doorScene }) : null;
  window.__city.interiors = interiors;
  markInit('interiors');
  // Young & Jackson's front bar (js/pub.js): walk in through the corner doors
  pub = IS_MELBOURNE ? (await import('./pub.js')).createPub({ scene, yj: youngJackson, controllerManager, audioSystem }) : null;
  window.__city.pub = pub;
  // Crown Casino (js/casino.js): walk in from the Southbank promenade; the tables and pokies can be played
  casino = IS_MELBOURNE ? (await import('./casino.js')).createCasino({ scene, controllerManager, cameraSystem, lightingSystem, cast: castSystem, doorScene }) : null;
  window.__city.casino = casino;
  markInit('casino');
  // The Eureka penthouse (js/penthouse.js): the lift from the lobby on Riverside Quay to the top of the tower
  penthouse = IS_MELBOURNE ? (await import('./penthouse.js')).createPenthouse({ scene, controllerManager, cameraSystem, lightingSystem, doorScene }) : null;
  window.__city.penthouse = penthouse;
  // Little G's drive on the West Gate Freeway: the opening of a job, filmed in the car (js/westgate-scene.js)
  const westgate = IS_MELBOURNE && freeways && castSystem ? (await import('./westgate-scene.js')).createWestgateScene({ scene, cast: castSystem, cameraSystem, freeways, highwayTraffic, lightingSystem, selectTime, castIds: { G: (await import('./people.js')).STORY_CAST['Little G'] } }) : null;
  window.__city.westgate = westgate;
  window.__city.selectTime = selectTime; // (a filmed scene at night: js/story/shots.js)
  window.__city.timeId = () => lightingSystem.activePresetId;
  const missionSystem = IS_MELBOURNE ? (await import('./missions.js')).createMissionSystem({ scene, controllerManager, mapSystem, cameraSystem, voices, cast: castSystem, stkilda, interiors, casino, westgate }) : null;
  // The Book: territories, people and the daily take that Act I's choices bought (js/empire.js)
  const stashes = missionSystem && artworks ? (await import('./stashes.js')).createStashes({ scene, artworks, missionSystem, controllerManager, colliders: allColliders, trees: (await import('./city-trees.js')).REAL_TREES }) : null;
  window.__city.stashes = stashes;
  const empire = missionSystem ? (await import('./empire.js')).createEmpire({ missionSystem, controllerManager, interiors }) : null;
  window.__city.empire = empire;
  markInit('empire');
  // The wanted level and the police (js/wanted.js)
  const wanted = IS_MELBOURNE ? (await import('./wanted.js')).createWanted({ scene, controllerManager, trafficSystem, voices, missionSystem, audioSystem }) : null;
  window.__city.wanted = wanted;
  markInit('wanted');
  interiors?.attach({ missionSystem, wanted, empire });
  casino?.attach({ missionSystem, wanted });
  penthouse?.attach({ missionSystem, wanted });
  // Robbable stores, the gun shop, the chop shop and the respray (js/shops.js). Made before gameplay.js so its panel's keys
  // (the digits) are heard before the weapon keys are
  shops = wanted ? (await import('./shops.js')).createShops({ scene, controllerManager, cameraSystem, cast: castSystem, mapSystem, lightingSystem, voices }) : null;
  if (shops) window.__city.shops = shops;
  markInit('shops');
  // Taking cars, guns and talking to people (js/gameplay.js)
  gameplay = IS_MELBOURNE ? (await import('./gameplay.js')).createGameplay({
    scene, renderer, controllerManager, cameraSystem, trafficSystem, missionSystem, selectMode, voices, cast: castSystem, audioSystem, wanted, highwayTraffic, lightingSystem
  }) : null;
  window.__city.gameplay = gameplay;
  if (gameplay) gameplay.bicycles = window.__city.bicycles;
  // Swimming, cars that go in the water, and jetskis (js/swim.js, js/jetski.js)
  const swim = IS_MELBOURNE ? (await import('./swim.js')).createSwim({ scene, controllerManager, cameraSystem, getGameplay: () => gameplay, getMissions: () => missionSystem, night: lightingSystem.uNightFactor, getAudio: () => audioSystem }) : null;
  const jetskis = swim ? (await import('./jetski.js')).createJetskis({ scene, controllerManager, swim, selectMode, mapSystem, getGameplay: () => gameplay, getBoats: () => riverBoats?.boats, getAudio: () => audioSystem }) : null;
  window.__city.swim = swim; window.__city.jetskis = jetskis;
  // the story's built places, made only when somebody is near or a mission asks (ensure()): Pentridge Prison (js/pentridge.js)
  const pentridge = IS_MELBOURNE ? (await import('./pentridge.js')).createPentridge({ scene, controllerManager, night: lightingSystem.uNightFactor }) : null;
  window.__city.pentridge = pentridge;
  // Vince's yacht at Docklands (js/yacht.js)
  const yacht = IS_MELBOURNE ? (await import('./yacht.js')).createYacht({ scene, controllerManager, night: lightingSystem.uNightFactor }) : null;
  window.__city.yacht = yacht;
  window.__city.lightingSystem = lightingSystem;
  if (gameplay) gameplay.jetskis = jetskis;
  if (gameplay) { vehiclePicker = initVehiclePicker({ gameplay, selectMode, controllerManager, missionSystem }); window.__city.vehiclePicker = vehiclePicker; }
  window.__city.carjack = gameplay?.carjack; // (debugNpcJack(), victims, the NPC carjacker's state)
  shops?.attach({ missionSystem, wanted, gameplay });
  pub?.attach({ missionSystem, wanted, gameplay });
  casino?.attach({ gameplay }); // (the Lucky Wheel's rare car)
  markInit('gameplay');
  // Victoria Police up close: light bars, the siren, officers on foot (js/police.js)
  const police = wanted && gameplay ? (await import('./police.js')).createPolice({ scene, controllerManager, wanted, gameplay, missionSystem, lightingSystem, audioSystem, cast: castSystem }) : null;
  if (police) { wanted.attachPolice(police); window.__city.police = police; }
  // The arrest cut scene (js/bust-scene.js): cuffs, the police car, the station
  const rooPlayer = missionSystem ? (await import('./kangaroo-player.js')).createKangarooPlayer({ scene, controllerManager, cameraSystem, trafficSystem, missionSystem, wanted, knockdown: { kick: (...a) => window.__city.knockdown?.kick(...a), near: (...a) => window.__city.knockdown?.near(...a) }, cast: castSystem, voices, mapSystem, teleportTo, getAudio: () => window.__city?.audio }) : null;
  window.__city.rooPlayer = rooPlayer;
  if (rooPlayer && gameplay) gameplay.beast = { get active() { return rooPlayer.active; }, offer: rooPlayer.offer, run: rooPlayer.eat };
  const bustScene = wanted && castSystem ? (await import('./bust-scene.js')).createBustScene({ scene, cm: controllerManager, cameraSystem, cast: castSystem, voices, selectMode: (m) => selectMode(m) }) : null;
  // Officers on foot keep out of cars (police cars, traffic, buses, trams, the player's own car): the footprints the player
  // is kept out of on foot (the frame loop below), near (x, z)
  if (police && gameplay?.combat?.setCarBoxes) gameplay.combat.setCarBoxes((x, z, r) => {
    const boxes = [];
    for (const v of [...trafficSystem.cars, ...(trafficSystem.buses || [])]) {
      if (v.driven || !(v.edge || v.parked) || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
      boxes.push({ x: v.x, z: v.z, yaw: (v.parked ? v.yaw : Math.atan2(v.tx, v.tz)) + (v.yawOffset || 0), halfL: v.halfL || v.half, halfW: v.halfWidth });
    }
    if (tramSystem) boxes.push(...tramSystem.footprints(x, z, r + 3));
    const own = controllerManager.entities.car;
    if (own && own.mesh && own.mesh.visible && Math.abs(own.position.x - x) < r && Math.abs(own.position.z - z) < r) boxes.push({ x: own.position.x, z: own.position.z, yaw: own.heading, halfL: 2.25, halfW: 0.92 });
    for (const b of wanted.boxes()) if (Math.abs(b.x - x) < r + 3 && Math.abs(b.z - z) < r + 3) boxes.push({ x: b.x, z: b.z, yaw: b.yaw, halfL: b.halfL, halfW: b.halfW });
    // the cars left standing for the player (a job's car at the kerb) and the mission's own cars: story walkers and cut scene places keep out of them too (js/staging.js)
    for (const b of [...(gameplay.sportsBoxes?.() || []), ...(missionSystem?.carBoxes?.() || [])]) if (Math.abs(b.x - x) < r + 3 && Math.abs(b.z - z) < r + 3) boxes.push(b);
    return boxes;
  });
  wanted?.setExtraCars?.((x, z) => [...(tramSystem ? tramSystem.footprints(x, z, 16) : []), ...(gameplay?.sportsBoxes?.() || [])]);
  if (bustScene) { wanted.attachBustScene(bustScene); window.__city.bustScene = bustScene; }
  // Roadblocks with spike strips at three stars and up (js/roadblock.js)
  const roadblocks = police ? (await import('./roadblock.js')).createRoadblocks({ scene, controllerManager, trafficSystem, wanted, police, missionSystem }) : null;
  if (roadblocks) { wanted.attachRoadblocks(roadblocks); window.__city.roadblocks = roadblocks; }
  // The police helicopter at four stars and up (js/police-heli.js)
  const policeHeli = roadblocks ? (await import('./police-heli.js')).createPoliceHeli({ scene, controllerManager, wanted, lightingSystem, audioSystem }) : null;
  if (policeHeli) { wanted.attachHeli(policeHeli); window.__city.policeHeli = policeHeli; }
  // the SWAT team that ropes down from it (js/swat.js)
  const swat = policeHeli && gameplay ? (await import('./swat.js')).createSwat({ scene, controllerManager, wanted, gameplay, heli: policeHeli, missionSystem, cast: castSystem }) : null;
  if (swat) window.__city.swat = swat;
  // The police cars on the radar and the full map (flashing red and blue, kept on the radar's rim when off it)
  if (wanted) mapSystem.addBlipSource(() => { const c = wanted.searchCircle(); return c ? [{ x: c.x, z: c.z, kind: 'search', radius: c.r }] : []; });
  if (wanted) mapSystem.addBlipSource(() => (window.__city.policeHeli?.present ? [{ x: window.__city.policeHeli.position.x, z: window.__city.policeHeli.position.z, kind: 'police', edge: true }] : []));
  if (wanted) mapSystem.addBlipSource(() => wanted.units.filter((u) => u.p && u.p.active && u.p.position).map((u) => ({ x: u.p.position.x, z: u.p.position.z, kind: 'police', edge: true })));
  // The Red Clay Chase convertible joins the player's cars (js/rcc-cars.js; the car button cycles to it)
  if (gameplay) {
    const rcc = (await import('./rcc-cars.js')).buildConvertible();
    gameplay.addCar({ id: 'rcc-roadster', name: 'Red Clay Roadster', root: rcc.root, wheels: rcc.wheels, handling: [60, 7.4, 13], wheelbase: rcc.wheelbase, line: 'The Red Clay Roadster. Hold on to your hood.' });
    // The motorbike (js/motorbike.js): the bikies' chopper as one of the player's vehicles (vehicle picker 'Motorbike')
    { const mb = await import('./motorbike.js'); const b = mb.buildMotorbike(); gameplay.addCar({ ...mb.MOTORBIKE, root: b.root, wheels: b.wheels }); }
    // Earth Online's cars (MIT, js/eo-cars.js): the GLBs load the first time the car button reaches them. addCar inserts after the
    // first car, so they go in last to first to cycle in list order.
    const eo = await import('./eo-cars.js');
    for (const d of [...eo.EO_CARS].reverse()) gameplay.addCar({ id: d.id, name: d.name, load: () => eo.loadEoCar(d), handling: d.handling, wheelbase: d.wheelbase, line: d.line });
    // I: the emergency vehicles' (police, ambulance, fire) light bars on / off, for the one being driven
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyI' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target?.tagName || '')) return;
      const info = gameplay.carInfo?.();
      if (!info || !info.own || !eo.hasLights(info.id)) return;
      missionSystem?.sub?.(eo.toggleLights(info.id) ? 'Lights on' : 'Lights off', 1.2);
    });
    // the same cars in the street traffic (civilians, and an ambulance, fire truck or police ute now and then): traffic.js asks for the models
    trafficSystem.setSpecialModels?.(eo);
    // Skyline Run's Ford Mustang GT-R (js/skyline-mustang.js): next after the Clubbie on the car button, and parked on
    // Flinders St just ahead of the free-roam start (loaded in the background, without holding up the start)
    const sm = await import('./skyline-mustang.js');
    gameplay.addCar({ ...sm.MUSTANG, load: () => sm.buildMustang({ night: lightingSystem.uNightFactor }) });
    window.__city.spawnMustang = () => gameplay.summon(sm.MUSTANG.id);
    window.__city.mustangSpot = { x: FREE_START.x + 16, z: FREE_START.z - 3.2, heading: FREE_START.heading };
    setTimeout(() => gameplay.showcase(sm.MUSTANG.id, __city.mustangSpot.x, __city.mustangSpot.z, __city.mustangSpot.heading)
      .catch((e) => console.warn('[mustang] failed to load', e)), 4000);
    // Skyline Run's traffic cars, drivable (js/skyline-cars.js): after the Mustang on the car button, and parked in a row
    // behind it on Flinders St as the "Skyline garage" (walk up and press F). __city.spawnCar(id) brings any player car round.
    const sc = await import('./skyline-cars.js');
    let after = sm.MUSTANG.id;
    for (const d of sc.SKYLINE_CARS) {
      gameplay.addCar({ id: d.id, hidden: d.hidden, name: d.name, wheelbase: d.wheelbase, line: d.line, load: () => sc.buildSkylineCar(d.id, { night: lightingSystem.uNightFactor }) }, after);
      if (!d.hidden) after = d.id;
    }
    window.__city.spawnCar = (id) => gameplay.summon(id);
    const ms = __city.mustangSpot, fx = Math.sin(ms.heading), fz = Math.cos(ms.heading);
    let back = 2.4; // (the Mustang's tail; then each car's own length plus a 1.4 m gap)
    window.__city.skylineGarage = sc.SKYLINE_CARS.filter((d) => !d.hidden).map((d) => {
      back += 1.4 + d.len / 2;
      const g = { id: d.id, x: ms.x - fx * back, z: ms.z - fz * back, heading: ms.heading };
      back += d.len / 2;
      return g;
    });
    setTimeout(async () => {
      for (const g of __city.skylineGarage) await gameplay.showcase(g.id, g.x, g.z, g.heading).catch((e) => console.warn('[skyline garage]', g.id, e));
    }, 6000);
  }
  // Car damage: hood and doors come off (js/car-damage.js). It listens to the same crash events as the audio.
  const carDamage = IS_MELBOURNE && gameplay ? (await import('./car-damage.js')).createCarDamage({
    scene, controllerManager, getPlayerBody: () => gameplay.activeBody(), getPursuers: () => (wanted ? wanted.units.map((u) => u.p) : []),
    getGround: (x, z) => controllerManager.getGroundHeight(x, z, 'car')
  }) : null;
  if (carDamage) {
    const chained = (ev) => { carDamage.onImpact(ev); audioSystem.onCollision(ev); gameplay?.fxCollision?.(ev); };
    controllerManager.setCollisionListener(chained);
    trafficSystem.setCollisionListener?.(chained);
    window.__city.carDamage = carDamage;
    gameplay.carHit = (o) => carDamage.bulletHit(o); // (shots at cars: chips, panels, smoke)
  }
  // A pack of bikies on motorbikes, free roam and a job's call (js/bikies.js)
  const bikies = gameplay ? (await import('./bikies.js')).createBikies({ scene, trafficSystem, controllerManager, gameplay, missionSystem, cameraSystem, audioSystem, cast: castSystem }) : null;
  if (bikies) { gameplay.bikies = bikies; window.__city.bikies = bikies; scene.add(bikies.group); }
  // Snake, a rival crew's driver who now and then comes after you in free roam (js/rival.js)
  const rival = gameplay ? (await import('./rival.js')).createRival({ scene, controllerManager, trafficSystem, gameplay, missionSystem, wanted, mapSystem, audioSystem, night: lightingSystem.uNightFactor }) : null;
  window.__city.rival = rival;
  if (missionSystem && gameplay) missionSystem.attach(gameplay, trafficSystem);
  // The heliport by Crown, with the player's helicopter parked on it (js/helipad.js)
  helipad = IS_MELBOURNE ? (await import('./helipad.js')).createHelipad({ scene, controllerManager, mapSystem, selectMode }) : null;
  window.__city.helipad = helipad;
  // Melbourne Airport, its planes and the one you can fly (js/airport.js; ?noairport skips)
  const airport = IS_MELBOURNE && !new URLSearchParams(location.search).has('noairport') ? (await import('./airport.js')).createAirport({ scene, controllerManager, mapSystem, selectMode, uNight: lightingSystem.uNightFactor, gameplay: () => gameplay, missionSystem: () => missionSystem }) : null;
  window.__city.airport = airport;
  // the hot air balloon you can ride, from its park by the Yarra (js/balloon-ride.js)
  window.__city.balloonRide = IS_MELBOURNE ? (await import('./balloon-ride.js')).createBalloonRide({ scene, controllerManager, mapSystem, selectMode, missionSystem: () => missionSystem }) : null;
  markInit('helipad');
  // the Albert Park Grand Prix
  race = IS_MELBOURNE ? (await import('./race.js')).createRace({ scene, controllerManager, missionSystem, teleportTo, selectMode }) : null;
  window.__city.race = race;
  // FREEWAY RUN (js/freeway-run.js): an arcade score run through the freeway traffic at night
  const freewayRun = IS_MELBOURNE && freeways ? (await import('./freeway-run.js')).createFreewayRun({ scene, controllerManager, cameraSystem, freeways, highwayTraffic, missionSystem, teleportTo, selectMode, selectTime, lightingSystem }) : null;
  window.__city.freewayRun = freewayRun;
  streetRace = IS_MELBOURNE ? (await import('./street-race.js')).createStreetRace({ scene, controllerManager, missionSystem, teleportTo, selectMode, trafficSystem, mapSystem, wanted, getGround: (x, z) => controllerManager.getGroundHeight(x, z, 'car') }) : null;
  window.__city.streetRace = streetRace;
  markInit('race');
  // Multiplayer (js/multiplayer.js): optional; the game runs the same if it fails to load. Trystero is only fetched when a room is opened.
  let multiplayer = null;
  import('./multiplayer.js').then((m) => {
    multiplayer = m.createMultiplayer({ scene, controllerManager, gameplay, cast: castSystem, mapSystem, cameraSystem });
    window.__city.multiplayer = multiplayer;
  }).catch((err) => { console.warn('[multiplayer] unavailable', err); document.getElementById('btn-multiplayer')?.setAttribute('hidden', ''); });
  // trams, police units and mission cars are solid to the player's car or bike (js/vehicle-solids.js)
  const solidsMod = IS_MELBOURNE ? await import('./vehicle-solids.js') : null;
  const SOLID_CAR_MASS = solidsMod?.SOLID_MASS.car ?? 1600;
  const solids = solidsMod ? solidsMod.createVehicleSolids(controllerManager) : null;
  if (solids) {
    if (tramSystem) solids.addProvider((x, z, r, out) => { for (const f of tramSystem.footprints(x, z, r)) out.push(f); });
    if (trainSystem) solids.addProvider((x, z, r, out) => { for (const f of trainSystem.footprints(x, z, r)) out.push(f); });
    solids.addProvider((x, z, r, out) => {
      if (missionSystem?.carBoxes) out.push(...missionSystem.carBoxes());
      if (gameplay?.sportsBoxes) out.push(...gameplay.sportsBoxes()); // (the player's own cars left standing: a job's car at the kerb)
      if (wanted) for (const bx of wanted.boxes()) if (bx.key) out.push(bx);
      const rb = window.__city.rival?.box(); if (rb) out.push(rb);
    });
    // the freeway / highway traffic (js/traffic.js createHighwayTraffic): solid at its own height, so a car up on the
    // CityLink deck is hit from the deck and not from the street under it; a hit slows the car it hits
    const hwBodies = new Map();
    solids.addProvider((x, z, r, out) => {
      const cars = highwayTraffic.cars;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c.placed || Math.abs(c.x - x) > r || Math.abs(c.z - z) > r) continue;
        let o = hwBodies.get(c);
        if (!o) { o = { key: 'hw' + i, kind: 'traffic', halfW: 0.95, mass: SOLID_CAR_MASS, knock: (vx, vz, w, closing) => highwayTraffic.knock(c, vx, vz, w, closing) }; hwBodies.set(c, o); } // (knock: it spins out, Skyline style)
        o.x = c.x; o.y = c.y; o.z = c.z; o.yaw = c.yaw; o.speed = c.v; o.halfL = (c.len || 4.6) / 2;
        out.push(o);
      }
    });
    window.__city.solids = solids;
    window.__city.tramSystem = tramSystem;
    window.__city.trams = tramSystem;
    window.__city.streetSounds = streetSounds;
    window.__city.trains = trainSystem;
  }
  // what the player can vault, climb or stand on besides the static colliders (js/parkour.js): stopped traffic cars and buses and the
  // player's own parked car, as boxes with a height
  {
    const HEIGHT = { taxi: 1.45, sedan: 1.45, suv: 1.75, minivan: 1.8, pickup: 1.8, van: 2.1 };
    const pool = [];
    controllerManager.obstacleProvider = (x, z, r, out) => {
      let n = 0;
      const put = (bx, bz, yaw, hl, hw, h) => {
        const o = pool[n] || (pool[n] = {});
        n++;
        o.x = bx; o.z = bz; o.yaw = yaw; o.halfL = hl; o.halfW = hw; o.h = h; o.base = 0;
        out.push(o);
      };
      for (const list of [trafficSystem.cars, trafficSystem.buses || []]) {
        for (const v of list) {
          if (v.driven || !(v.edge || v.parked) || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r || Math.abs(v.speed) > 2.5 || n > 30) continue;
          put(v.x, v.z, Math.atan2(v.tx, v.tz) + (v.yawOffset || 0), v.halfL || v.half, v.halfWidth, v.bus ? 3.1 : (HEIGHT[v.kind] ?? (String(v.kind).startsWith('sky-') ? 1.3 : 1.5)));
        }
      }
      const own = controllerManager.entities.car;
      if (own && own.mesh && own.mesh.visible && controllerManager.activeMode !== 'car' && Math.abs(own.position.x - x) < r && Math.abs(own.position.z - z) < r) put(own.position.x, own.position.z, own.heading, 2.25, 0.92, 1.45);
    };
  }
  // The opening cut scene (js/intro.js): golden-hour wide shots and the story's set-up
  const intro = IS_MELBOURNE ? (await import('./intro.js')).createIntro({
    cameraSystem, controllerManager, lightingSystem, selectTime, selectMode, missionSystem, teleportTo, voices, gameplay, cast: castSystem
  }) : null;
  window.__city.intro = intro;
  markInit('intro');
  // Car radio and background music, all synthesised (js/music.js)
  if (IS_MELBOURNE) window.__city.music = (await import('./music.js')).createMusic({ audioSystem, controllerManager, voices, missionSystem, wanted, gameplay });
  // Ambient city events (js/city-events.js)
  const cityEvents = IS_MELBOURNE ? (await import('./city-events.js')).createCityEvents({ scene, controllerManager, cameraSystem, lightingSystem, trafficSystem, voices }) : null;
  window.__city.events = cityEvents;
  const pedBrains = IS_MELBOURNE ? (await import('./ped-brains.js')).createPedBrains({ trafficSystem, controllerManager, gameplay, wanted, lightingSystem }) : null;
  window.__city.pedBrains = pedBrains;
  const laneway = IS_MELBOURNE && gameplay && !settings.get('kidsMode') ? (await import('./laneway-life.js')).createLanewayLife({ scene, cm: controllerManager, cameraSystem, trafficSystem, missions: missionSystem, gameplay, wanted, cast: castSystem, clutter: window.__city.cityClutter, night: lightingSystem.uNightFactor }) : null;
  if (laneway) { gameplay.laneway = laneway; window.__city.laneway = laneway; }
  // St Kilda beach: the sand, swimmers and sunbathers, the lifesavers and the ice cream van (js/beach-life.js)
  const beach = IS_MELBOURNE ? (await import('./beach-life.js')).createBeachLife({ scene, cm: controllerManager, trafficSystem, gameplay, night: lightingSystem.uNightFactor, getAudio: () => window.__city.audio }) : null;
  window.__city.beach = beach;
  // a chat the player stands close to: its line shows as an overheard toast (only with the Voices/chatter option on)
  if (cityEvents) trafficSystem.setOverheardListener((line) => { if (settings.get('voices')) cityEvents.overhear(line); });
  markInit('events');
  // Straight to being the giant kangaroo (js/kangaroo-player.js), in the middle of the city, from the Jobs list or a ?kangaroo link
  function beKangaroo() {
    if (missionSystem?.onJob) missionSystem.jumpTo(missionSystem.missions.findIndex((m) => m.id === 'Z1')); // (walks off the job)
    let n = 0;
    selectMode('person'); teleportTo(13, 264.5, Math.PI);
    const t = setInterval(() => { if (rooPlayer?.active || rooPlayer?.begin() || ++n > 80) clearInterval(t); }, 150);
  }
  // ?rat=6: straight into that part of the new story (js/story/rat.js), at its start
  const ratPart = new URLSearchParams(location.search).get('rat');
  const ratJob = ratPart && missionSystem ? missionSystem.missions.findIndex((m) => m.id === `R${ratPart}`) : -1;
  function playRat() {
    const at = missionSystem.jumpTo(ratJob);
    selectMode('person'); teleportTo(at.x, at.z, at.heading ?? 0);
    missionSystem.startNow(ratJob);
  }
  // A browser plays no sound until the page has been touched. A part of the story opens on a film straight after loading (the
  // prison's phone call), so its first voices were silent: one tap first. Not needed once the page has been touched
  function tapFirst(go) {
    const q = new URLSearchParams(location.search);
    if (!q.has('taptest') && (q.has('nointro') || q.has('autoplay') || !audioSystem.enabled || !navigator.userActivation || navigator.userActivation.hasBeenActive)) return go(); // (?taptest: always, for scripted checks, which count as a touch)
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tap-first';
    b.style.cssText = 'position:fixed;inset:0;z-index:130;width:100%;border:0;background:rgba(6,8,12,.72);color:#fff;cursor:pointer;touch-action:manipulation;font:800 clamp(24px,6vw,44px)/1.3 Inter,system-ui,sans-serif;letter-spacing:.06em';
    b.innerHTML = 'TAP TO PLAY<br><small style="font:600 14px Inter,system-ui,sans-serif;letter-spacing:.02em;opacity:.8">Turns the sound and voices on</small>';
    document.body.classList.add('tap-first-up');
    const done = () => { if (!b.isConnected) return; b.remove(); window.removeEventListener('keydown', key, true); document.body.classList.remove('tap-first-up'); audioSystem.unlock(); go(); };
    const key = (e) => { if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) done(); };
    b.addEventListener('click', (e) => { e.stopPropagation(); done(); });
    window.addEventListener('keydown', key, true);
    document.body.append(b);
  }
  // Kids mode (js/kids-mode.js): the card that goes straight to being Big Kev
  const kids = missionSystem ? (await import('./kids-mode.js')).createKidsMode({ kangaroo: beKangaroo }) : null;
  window.__city.kids = kids;
  // Free roam (the default): the Clubbie on Flinders St by the station at early dusk; no title film, intro or phone call
  function freeRoamStart() {
    if (new URLSearchParams(location.search).has('nointro')) return;
    selectMode('car');
    if (freshPlayer) teleportTo(FREE_START.x, FREE_START.z, FREE_START.heading);
    startInClubbie();
  }
  // The game starts behind the wheel of the HSB Clubbie R8, not the taxi, however it starts (free roam, a story game
  // carried on, a save made in a car); the car button still cycles to the taxi. On foot, the car button brings the Clubbie.
  function startInClubbie() {
    // (the owner's main car now: the Ford Mustang GT-R, 'skyline-mustang'; the Car button cycles on from it)
    const c = controllerManager.entities.car;
    if (controllerManager.activeMode === 'car' && (c?.label === 'Melbourne Taxi' || c?.label === 'HSB Clubbie R8')) gameplay?.cycleCar('skyline-mustang');
  }
  const areaCards = IS_MELBOURNE ? (await import('./area-cards.js')).createAreaCards({ controllerManager }) : null;
  window.__city.areaCards = areaCards;
  markInit('areaCards');
  const rideshare = IS_MELBOURNE && missionSystem ? (await import('./rideshare.js')).createRideshare({ controllerManager, missionSystem, mapSystem, scene }) : null;
  window.__city.rideshare = rideshare;
  markInit('rideshare');
  // Food delivery side job, L (js/delivery-job.js)
  const deliveryJob = IS_MELBOURNE && missionSystem ? (await import('./delivery-job.js')).createDeliveryJob({ controllerManager, missionSystem, mapSystem, scene }) : null;
  window.__city.deliveryJob = deliveryJob;
  markInit('deliveryJob');
  if (intro) {
    const pop = document.getElementById('teleport-popover');
    const b = document.createElement('button');
    b.className = 'pop-item tp-btn';
    b.type = 'button';
    const n = document.createElement('span');
    n.className = 'pop-name';
    n.textContent = 'Watch the intro';
    const sub = document.createElement('span');
    sub.className = 'pop-sub';
    sub.textContent = 'Tonight, and 2004 as he remembers it';
    b.append(n, sub);
    b.addEventListener('click', () => { closePopovers(); intro.play(); });
    pop.prepend(b);
    // (the BeamNG car-mod loader was removed: forget any mods a browser kept from it)
    try { indexedDB.deleteDatabase('gta-melbourne-car-mods'); } catch { /* no storage */ }
    // the sports car, brought round beside the player
    const sc = document.createElement('button');
    sc.className = 'pop-item tp-btn';
    sc.type = 'button';
    const sn = document.createElement('span');
    sn.className = 'pop-name';
    sn.textContent = 'Get the sports car';
    const ss = document.createElement('span');
    ss.className = 'pop-sub';
    ss.textContent = 'HSB Clubbie R8 · 280 km/h';
    sc.append(sn, ss);
    sc.addEventListener('click', () => { closePopovers(); gameplay?.summonSports(); });
    b.after(sc);
  }
  if (missionSystem) {
    window.__city.missions = missionSystem;
    const pop = document.getElementById('teleport-popover');
    const title = document.createElement('div');
    title.className = 'pop-title';
    title.textContent = 'Jobs';
    pop.append(title);
    // the Albert Park Grand Prix (js/race.js): a race against five AI cars, any time
    if (race) {
      const rb = document.createElement('button');
      rb.className = 'pop-item tp-btn';
      rb.type = 'button';
      const rn = document.createElement('span');
      rn.className = 'pop-name';
      rn.textContent = 'Race: Albert Park Grand Prix';
      const rs = document.createElement('span');
      rs.className = 'pop-sub';
      rs.textContent = 'Two laps against five cars · $5,000 to win';
      rb.append(rn, rs);
      rb.addEventListener('click', () => { closePopovers(); race.start(); });
      pop.append(rb);
    }
    // FREEWAY RUN (js/freeway-run.js): an arcade score run through the freeway traffic
    if (freewayRun) {
      const fb = document.createElement('button');
      fb.className = 'pop-item tp-btn';
      fb.type = 'button';
      const fn = document.createElement('span');
      fn.className = 'pop-name';
      fn.textContent = 'Freeway Run';
      const fs = document.createElement('span');
      fs.className = 'pop-sub';
      fs.textContent = 'Score run through the freeway traffic at night · overtakes, near misses, drifts';
      fb.append(fn, fs);
      fb.addEventListener('click', () => { closePopovers(); freewayRun.start(); });
      pop.append(fb);
    }
    // street races through the city's streets and traffic (js/street-race.js)
    if (streetRace) {
      streetRace.routes.forEach((rt, i) => {
        const sb = document.createElement('button');
        sb.className = 'pop-item tp-btn';
        sb.type = 'button';
        const sn = document.createElement('span');
        sn.className = 'pop-name';
        sn.textContent = `Street race: ${rt.name}`;
        const ss = document.createElement('span');
        ss.className = 'pop-sub';
        ss.textContent = `${rt.sub} · four racers, live traffic`;
        sb.append(sn, ss);
        sb.addEventListener('click', () => { closePopovers(); streetRace.start(i); });
        pop.append(sb);
      });
    }
    // where the story is up to: a line, and each job done, next (the pink marker) or locked until the one before it is done
    const prog = document.createElement('div');
    prog.className = 'pop-sub job-progress';
    title.after(prog);
    const clues = document.createElement('div'); // the main story's thread (js/finale.js), once there is something to show
    clues.className = 'pop-sub job-clues';
    prog.after(clues);
    const storyBtn = document.createElement('button');
    storyBtn.className = 'pop-item tp-btn';
    storyBtn.type = 'button';
    const sn = document.createElement('span'); sn.className = 'pop-name';
    const ss = document.createElement('span'); ss.className = 'pop-sub';
    storyBtn.append(sn, ss);
    const paintStory = () => {
      sn.textContent = `Story mode: ${missionSystem.storyMode ? 'ON' : 'OFF'}`;
      ss.textContent = missionSystem.storyMode ? 'The phone rings and the pink marker shows. Tap to go back to free roam' : 'Free roam. Tap to bring back the phone calls and the pink marker';
    };
    paintStory();
    storyBtn.addEventListener('click', () => {
      missionSystem.storyMode = !missionSystem.storyMode;
      paintStory();
      if (missionSystem.storyMode) { const p = missionSystem.jumpTo(Math.min(missionSystem.progress, missionSystem.missions.filter((m) => !m.retired).length - 1)); teleportTo(p.x + 3, p.z + 3, Math.atan2(-3, -3)); }
      closePopovers();
    });
    prog.after(storyBtn);
    // Skip mission: the job under way (or the one just failed twice), paid half (all after two fails); tap twice
    const skipBtn = document.createElement('button');
    skipBtn.className = 'pop-item tp-btn'; skipBtn.type = 'button'; skipBtn.dataset.skipMission = '1';
    const skn = document.createElement('span'); skn.className = 'pop-name';
    const sks = document.createElement('span'); sks.className = 'pop-sub';
    skipBtn.append(skn, sks);
    let skipArm = 0;
    const paintSkip = () => {
      const i = missionSystem.skippable;
      skipBtn.hidden = i < 0;
      if (i < 0) { skipArm = 0; return; }
      skn.textContent = skipArm ? 'Tap again: skip this mission' : 'Skip mission';
      sks.textContent = `${missionSystem.missions[i].name}: completes it, pays ${missionSystem.failCounts[i] >= 2 ? 'the full' : 'half the'} reward and moves the story on`;
    };
    skipBtn.addEventListener('click', () => {
      if (!skipArm) { skipArm = 1; paintSkip(); setTimeout(() => { skipArm = 0; paintSkip(); }, 4000); return; }
      skipArm = 0;
      missionSystem.skipMission();
      closePopovers();
    });
    storyBtn.after(skipBtn);
    paintSkip();
    setInterval(paintSkip, 400);
    // options (js/settings.js): Police on/off and the sound layers, each saved in localStorage
    const optRows = [];
    const optBtn = (key, label, onSub, offSub) => {
      const b = document.createElement('button');
      b.className = 'pop-item tp-btn'; b.type = 'button'; b.dataset.opt = key;
      const n = document.createElement('span'); n.className = 'pop-name';
      const sb = document.createElement('span'); sb.className = 'pop-sub';
      b.append(n, sb);
      const paint = () => { const on = settings.get(key); n.textContent = `${label}: ${on ? 'ON' : 'OFF'}`; sb.textContent = on ? onSub : offSub; };
      paint();
      b.addEventListener('click', () => { settings.toggle(key); paint(); });
      optRows.push(b);
      return b;
    };
    const kidsBtn = optBtn('kidsMode', 'Kids mode', 'No swearing, no Little G. Tap to turn off (the game reloads)', 'Tap for no swearing and no Little G (the game reloads)');
    kidsBtn.addEventListener('click', () => { const u = new URL(location.href); u.searchParams.delete('kids'); if (u.href === location.href) location.reload(); else location.replace(u.href); });
    const soundHead = document.createElement('div');
    soundHead.className = 'pop-sub job-progress'; soundHead.dataset.optHead = '1';
    soundHead.textContent = 'Sounds (the radio is separate)';
    optRows.push(
      optBtn('police', 'Police', 'Crimes give a wanted level and police come', 'No wanted level, no police cars, sirens or barks'),
      optBtn('storyChoices', 'Story choices', 'You pick the answers in the story', 'Off: the story plays on by itself'),
      optBtn('roadLine', 'Road line', 'A racing line on the road to the waypoint', 'Off: the route is on the map only'),
      soundHead,
      optBtn('engine', 'Sound: Engine', 'Your own vehicle', 'Your own vehicle is silent'),
      optBtn('ambience', 'Sound: City ambience', 'Wind, other traffic, crossing ticks, bikes', 'Off: no wind, traffic drone or ticks'),
      optBtn('computerVoice', 'Computer voice', 'Lines with no recording are read by the browser', 'Off: lines with no recording are subtitles only'),
      optBtn('voices', 'Sound: Voices/chatter', 'Overheard people and passers-by', 'Off: no overheard chatter (story lines still play)'),
      optBtn('sirens', 'Sound: Sirens', 'Police sirens when police are on', 'Off'),
      optBtn('street', 'Sound: Street', 'Distant traffic and tram bells', 'Off: no street background'),
      optBtn('footsteps', 'Sound: Footsteps', 'On', 'Off'),
      optBtn('horns', 'Sound: Horns/crashes', 'On', 'Off')
    );
    // mouse aim sensitivity (js/settings.js 'aimSens'): a slider, saved as it moves
    const sensRow = document.createElement('label');
    sensRow.className = 'pop-item tp-btn';
    const sensName = document.createElement('span'); sensName.className = 'pop-name';
    const sensSub = document.createElement('span'); sensSub.className = 'pop-sub';
    const [sensDef, sensLo, sensHi] = settings.numRange('aimSens');
    const sens = document.createElement('input');
    Object.assign(sens, { type: 'range', min: String(sensLo), max: String(sensHi), step: '0.0001', value: String(settings.num('aimSens')) });
    sens.style.width = '100%';
    const paintSens = () => { sensName.textContent = `Mouse speed: ${Math.round((settings.num('aimSens') / sensDef) * 100)}%`; sensSub.textContent = 'How far the view turns for each move of the mouse'; };
    sens.addEventListener('input', () => { settings.setNum('aimSens', sens.value); paintSens(); });
    paintSens();
    sensRow.append(sensName, sens, sensSub);
    optRows.splice(1, 0, sensRow);
    storyBtn.after(...optRows);
    const rooBtn = document.createElement('button'); rooBtn.className = 'pop-item tp-btn'; rooBtn.type = 'button'; rooBtn.dataset.roo = '1';
    { const n = document.createElement('span'), d = document.createElement('span'); n.className = 'pop-name'; d.className = 'pop-sub'; n.textContent = 'Big Kev'; d.textContent = 'Be a giant kangaroo: kick cars, grab the roll, get away'; rooBtn.append(n, d); }
    rooBtn.addEventListener('click', () => { closePopovers(); beKangaroo(); });
    storyBtn.before(rooBtn);
    // the new story (js/story/rat.js), part by part, above everything else; it runs on a save of its own, so choosing one reloads the page into it
    if (!kids) {
      const row = (name, sub, part) => {
        const b = document.createElement('button'), n = document.createElement('span'), d = document.createElement('span');
        b.className = 'pop-item tp-btn'; b.type = 'button'; b.dataset.rat = part ?? '';
        n.className = 'pop-name'; d.className = 'pop-sub'; n.textContent = name; d.textContent = sub; b.append(n, d);
        b.addEventListener('click', () => { const u = new URL(location.href); if (part) { u.searchParams.set('rat', part); u.searchParams.delete('old'); } else { u.searchParams.delete('rat'); u.searchParams.set('old', ''); } if (u.href === location.href) location.reload(); else location.href = u.href; });
        return b;
      };
      const lazy = { R3: 'The Tip', R4: 'The Casino' }; // (these two are only filled in when the new story is on)
      const parts = RAT_JOBS.map((j) => { const k = j.id.slice(1); return row(`${k}. ${j.name || lazy[j.id]}`, `${j.act || '2016'} \u00B7 play the story from here`, k); });
      rooBtn.before(...parts);
      if (RAT) queueMicrotask(() => storyBtn.parentElement.append(row('The old game', 'The Ferryman story and its jobs, on its own save', null)));
    }
    if (RAT) { // Autoplay (js/autoplay.js): on and off, above the story's parts
      const ap = document.createElement('button'), n = document.createElement('span'), d = document.createElement('span');
      ap.className = 'pop-item tp-btn'; ap.type = 'button'; n.className = 'pop-name'; d.className = 'pop-sub'; ap.append(n, d);
      const paint = () => { const on = !!window.__city.autoplay?.on; n.textContent = `Autoplay: ${on ? 'ON' : 'OFF'}`; d.textContent = on ? 'Tap to take the wheel back' : 'Watch it play itself'; };
      paint();
      ap.addEventListener('click', () => { const a = window.__city.autoplay; if (!a) return; closePopovers(); if (a.on) a.stop(); else a.start(); paint(); });
      pop.addEventListener('toggle', paint);
      (rooBtn.parentElement.querySelector('[data-rat]') || rooBtn).before(ap); // (above the story's parts; in kids mode too)
    }
    const rows = [];
    missionSystem.missions.forEach((m, i) => {
      if (m.retired || RAT) return; // (the story's nine parts have their own rows above; the old story's jobs are another game: ?old) (Big Kev's old chase: the kangaroo row above is Big Kev now)
      const b = document.createElement('button');
      b.className = 'pop-item tp-btn job-row';
      b.type = 'button';
      const n = document.createElement('span');
      n.className = 'pop-name';
      const sub = document.createElement('span');
      sub.className = 'pop-sub';
      b.append(n, sub);
      b.addEventListener('click', () => {
        if (i > missionSystem.progress && !m.open || missionSystem.openState(i) === 'locked') return; // locked
        // go to the job and start it straight away
        const p = missionSystem.jumpTo(i);
        teleportTo(p.x + 3, p.z + 3, Math.atan2(-3, -3));
        closePopovers();
        missionSystem.startNow(i);
      });
      pop.append(b);
      rows.push({ b, n, sub, m, i });
    });
    const refreshJobs = () => {
      const pr = missionSystem.progress, total = rows.length;
      const isDone = (i) => i < pr || missionSystem.openState(i) === 'done'; // (side stories count too, whenever they are played)
      const done = rows.filter((r) => isDone(r.i)).length;
      const next = pr < total && !isDone(pr) ? rows[pr] : rows.find((r) => !isDone(r.i) && missionSystem.openState(r.i) !== 'locked');
      const line = RAT ? (pr >= RAT_JOBS.length ? 'Story finished' : `Part ${pr + 1} of ${RAT_JOBS.length}`) : done >= total ? `All ${total} jobs done` : `${done} of ${total} jobs done.${next ? ` Next: ${next.m.name}` : ''}`;
      if (prog.textContent !== line) prog.textContent = line;
      const found = missionSystem.clues();
      clues.hidden = !found.length;
      const said = found.join('\n');
      if (clues.dataset.said !== said) {
        clues.dataset.said = said;
        clues.innerHTML = '';
        const h = document.createElement('b'); h.textContent = 'Who sold you out?';
        clues.append(h, ...found.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
      }
      for (const { b, n, sub, m, i } of rows) {
        const side = missionSystem.openState(i);
        const state = side === 'locked' ? 'locked' : i < pr || side === 'done' ? 'done' : i === pr ? 'next' : m.open ? 'open' : 'locked';
        const nm = `${state === 'done' ? '\u2713 ' : state === 'locked' ? '\u{1F512} ' : '\u25B6 '}${i + 1}. ${m.name}`;
        const sb = state === 'done' ? `Done \u00B7 tap to play it again \u00B7 ${m.giver} \u00B7 ${m.crew}`
          : state === 'next' ? `NEXT \u00B7 ${m.giver} \u00B7 ${m.crew} \u00B7 $${m.reward.toLocaleString('en-AU')}`
          : state === 'open' ? `Side story \u00B7 play it any time \u00B7 ${m.giver} \u00B7 $${m.reward.toLocaleString('en-AU')}`
          : `Locked \u00B7 finish ${m.needs ? rows.find((r) => r.m.id === m.needs).m.name : `${i}. ${rows[i - 1].m.name}`} first`;
        if (n.textContent !== nm) n.textContent = nm;
        if (sub.textContent !== sb) sub.textContent = sb;
        b.classList.toggle('job-done', state === 'done');
        b.classList.toggle('job-next', state === 'next');
        b.classList.toggle('job-locked', state === 'locked');
        b.disabled = state === 'locked';
      }
    };
    refreshJobs();
    setInterval(refreshJobs, 700);
    window.__city.refreshJobs = refreshJobs;
  }

  // The menu, in order: things to play, then two folded lists, the options and the places to jump to
  {
    const pop = document.getElementById('teleport-popover');
    const fold = (label, items) => {
      const d = document.createElement('details'), s = document.createElement('summary');
      d.className = 'pop-fold'; s.className = 'pop-item'; s.textContent = label;
      d.append(s, ...items);
      pop.append(d);
      return d;
    };
    const opts = [...pop.children].filter((e) => e.matches('[data-opt]') || e.querySelector('input[type=range]') || e.dataset.optHead);
    pop.querySelector('.pop-title')?.remove(); // (the places' own heading)
    fold('Options', opts).dataset.fold = 'options';
    fold('Go to a place', [...teleportButtons].filter((e) => pop.contains(e))).dataset.fold = 'places';
  }
  teleportButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-teleport');
      const loc = TELEPORT_LOCATIONS[key];
      if (loc) {
        window.__city.balloonRide?.abandon();
        if (key === 'balloon') window.__city.balloonRide?.park(); // (it is there when you arrive)
        // (a place with something to walk up to puts you there on foot: the airport's plane)
        if (loc.foot && controllerManager.activeMode !== 'person') selectMode('person');
        const at = loc.foot && controllerManager.activeMode === 'person' ? loc.foot : loc;
        teleportTo(at.x, at.z, at.heading);
      }
      closePopovers();
    });
  });

  const openMapBtn = document.getElementById('btn-open-map');
  if (openMapBtn) openMapBtn.addEventListener('click', () => mapSystem.toggleFullMap(true));

  if (hudToggleBtn) {
    hudToggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('hud-minimized');
      const isMin = document.body.classList.contains('hud-minimized');
      hudToggleBtn.setAttribute('aria-pressed', String(isMin));
      hudToggleBtn.setAttribute('aria-label', isMin ? 'Show HUD' : 'Hide HUD');
      hudToggleBtn.title = isMin ? 'Show the HUD [H]' : 'Clean view: hide the HUD [H]';
      if (isMin) closePopovers();
    });
  }

  // Global keyboard shortcuts for modes (1-4; Shift+1-4 on foot, where 1-6 are weapons), and HUD (H). One camera only, behind the player (owner's rule)
  window.addEventListener('keydown', (e) => {
    if (isTypingInField(e)) return;
    switch (e.code) {
      case 'Digit1':
        selectMode('person');
        break;
      case 'Digit2':
        selectMode('car');
        break;
      case 'Digit3':
        selectMode('cyclist');
        break;
      case 'Digit4':
        selectMode('helicopter');
        break;
      case 'KeyH':
        if (hudToggleBtn) hudToggleBtn.click();
        break;
      case 'KeyN':
        if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) audioSystem.setEnabled(!audioSystem.enabled);
        break;
      // (B is the horn: js/gameplay.js, held, with js/car-sounds.js)
    }
  });

  window.addEventListener('resize', () => {
    cameraSystem.onResize(window.innerWidth, window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (mapSystem.isFullMapOpen) {
      mapSystem.resizeFullCanvas();
      mapSystem.renderFullMap();
    }
  });

  // Initialize the UI and chase camera around the restored player, or the default taxi on a first visit.
  selectMode(controllerManager.activeMode);
  selectCamera('chase', true);
  selectTime(missionSystem && !missionSystem.storyMode ? 'twilight' : 'golden'); // free roam starts at early dusk
  weather.restore(); // a saved weather preset (Graphics menu); Real time does nothing
  {
    const ch = document.getElementById('btn-classic-handling');
    if (ch) { // Classic handling: the old driving model instead of Highvale's (js/highvale-handling.js)
      const paintCh = () => { const on = settings.get('classicHandling'); ch.classList.toggle('active', on); ch.setAttribute('aria-pressed', String(on)); };
      ch.addEventListener('click', () => settings.toggle('classicHandling'));
      settings.onChange((k) => { if (k === 'classicHandling') paintCh(); });
      paintCh();
    }
    const lb = document.getElementById('btn-skyline-look');
    if (lb) {
      const paint = () => { const on = settings.get('skylineLook'); lb.classList.toggle('active', on); lb.setAttribute('aria-pressed', String(on)); };
      paint();
      lb.addEventListener('click', () => settings.toggle('skylineLook'));
      settings.onChange((k) => { if (k === 'skylineLook') paint(); });
    }
  }
  { // Classic look: pressed = the old look; the Highvale look (the default) is off while it is
    const cb = document.getElementById('btn-classic-look');
    if (cb) {
      const paint = () => { const on = !settings.get('highvaleLook'); cb.classList.toggle('active', on); cb.setAttribute('aria-pressed', String(on)); };
      paint();
      cb.addEventListener('click', () => settings.toggle('highvaleLook'));
      settings.onChange((k) => { if (k === 'highvaleLook') paint(); });
    }
  }
  { // the Weather chooser: Live Melbourne, the presets and the times of day (the time buttons are wired with timeButtons above)
    const list = document.getElementById('wx-list');
    if (list) {
      const btns = new Map();
      for (const [id, name] of weather.choices) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'pop-item wx-btn'; b.dataset.weather = id; b.id = `wx-${id}`;
        const n = document.createElement('span'); n.className = 'pop-name'; n.textContent = name; b.append(n);
        b.addEventListener('click', () => { weather.set(id); closePopovers(); });
        list.append(b); btns.set(id, b);
      }
      const paint = () => { const cur = settings.str('weather'); for (const [id, b] of btns) b.classList.toggle('active', id === cur); };
      paint();
      settings.onChange((k) => { if (k === 'weather') paint(); });
    }
  }
  markInit('ui');

  // Compile shaders behind the loading screen. Overlapping compileAsync() jobs keep compilation moving
  // while individual jobs yield to the browser.
  const COMPILE_LOG = /[?&]compilelog/.test(location.search) ? (window.__compileLog = []) : null; // (timing per job, in turn)
  const COMPILE_POOL = COMPILE_LOG ? 1 : 16;
  const nextTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0)));
  async function precompileShaders() {
    if (QUALITY === 'low') { // (before anything is uploaded)
      const { compactGeometry, LATE_GROUPS } = await import('./compact.js');
      console.info(`[compact] saved ${compactGeometry(scene, LATE_GROUPS).toFixed(0)} MB more`);
    }
    (await import('./building-collision.js')).dropEdgeGrids(); // (the city is built: its outline grids go)
    await showLoadingStage('Preparing reflections and bloom...', 'postFX');
    // An empty frame first: it sets up the post-processing chain, which configures the scene pass's render target
    // (MSAA samples, depth format), so the pipelines compiled below are the very ones the scene pass asks for
    scene.visible = false;
    renderPipeline.render();
    scene.visible = true;
    markInit('postFX');

    // Every visible object with frustum culling off (like the warm-up frame, see the loop). Plain meshes that share
    // a material share its shader, so one job compiles them in turn (the first build serves the rest); every
    // instanced mesh gets a build of its own unless its chunks share a pipeline
    const culled = [];
    const jobs = [];
    const jobByMaterial = new Map();
    const pipelines = new Set();
    const signatures = new Set();
    const FULL_JOBS = /[?&]fullcompilejobs/.test(location.search);
    const shaderSignature = (o) => {
      const g = o.geometry, parts = [o.type, o.isInstancedMesh ? (o.instanceColor ? 'ic' : 'i') : '', o.receiveShadow ? 'r' : '', o.castShadow ? 'c' : '',
        [].concat(o.material).map((m) => m && m.uuid).join(',')];
      if (g) {
        for (const [n, a] of Object.entries(g.attributes)) parts.push(n + a.itemSize + (a.normalized ? 'n' : '') + (a.array?.constructor?.name || '') + (a.isInstancedBufferAttribute ? 'I' : ''));
        for (const n of Object.keys(g.morphAttributes || {})) parts.push('m' + n + g.morphAttributes[n].length);
        if (Array.isArray(o.material)) parts.push(g.groups.map((gr) => gr.materialIndex).join('.'));
      }
      if (o.isSkinnedMesh) parts.push('bones' + (o.skeleton?.bones.length || 0));
      return parts.join('|');
    };
    scene.traverseVisible((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
      // Use the first visible chunk: the original representative may be in an inactive tree cell. Shadow stand-ins
      // only draw in the shadow maps (the warm-up frame compiles those).
      if (o.userData.shadowProxy) return;
      const pipeline = o.userData.sharesPipelineWith || o;
      if (pipelines.has(pipeline)) return;
      pipelines.add(pipeline);
      // Objects whose material(s), kind and vertex layout all match build the same shaders: one of them compiles them
      // for all (the old way compiled every object, 1659 jobs for 89 pipelines; ?fullcompilejobs for it). Anything
      // this misses is compiled by the warm-up frame anyway
      if (!FULL_JOBS) {
        const key = shaderSignature(o);
        if (signatures.has(key)) return;
        signatures.add(key);
      }
      if (o.isInstancedMesh || Array.isArray(o.material)) {
        jobs.push([o]);
        return;
      }
      let job = jobByMaterial.get(o.material);
      if (!job) {
        job = [];
        jobByMaterial.set(o.material, job);
        jobs.push(job);
      }
      job.push(o);
    });

    await showLoadingStage(`Compiling scene shaders... 0 / ${jobs.length} batches`, 'compile', false);
    renderer.setRenderTarget(compileTarget);
    renderer.setMRT(compileMRT);
    const compile = async (object) => {
      // Each compile starts in a task of its own: compileAsync() keeps one precompilation state on the renderer,
      // which must not be mid-step for two of them in the same microtask checkpoint
      await nextTask();
      try {
        const t0 = performance.now(), p0 = renderer._pipelines?.caches?.size || 0;
        await renderer.compileAsync(object, cameraSystem.camera, scene);
        if (COMPILE_LOG) { let path = object.name || object.type; for (let o = object.parent; o && o !== scene; o = o.parent) path = (o.name || o.type) + '/' + path; COMPILE_LOG.push([Math.round(performance.now() - t0), (renderer._pipelines?.caches?.size || 0) - p0, path, [].concat(object.material).map((m) => m && (m.name || m.type)).join(',')]); }
      } catch (e) {
        console.warn('[compile]', e); // the warm-up frame compiles it instead
      }
    };
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        for (const object of job) await compile(object);
        done++;
        if (loadingStatus) loadingStatus.textContent = `Compiling scene shaders... ${done} / ${jobs.length} batches`;
        setStageProgress(done / jobs.length);
      }
    };
    await Promise.all(Array.from({ length: COMPILE_POOL }, worker));
    renderer.setMRT(null);
    renderer.setRenderTarget(null);
    for (const o of culled) o.frustumCulled = true;
  }

  await precompileShaders();
  markInit('compile');
  await showLoadingStage('Preparing shadows and the first frame...', 'warmup');

  // 6. Animation Loop
  let lastTime = performance.now();
  let elapsed = 0;
  let frameCount = 0;
  let fpsTimer = 0;
  // Live counts for the F3 overlay and tools/melbourne/profile-drive.cjs: vehicles in play (traffic + buses + pursuit +
  // the player's car) and people on the street
  // Standing about: the city from the air, until you move (js/idle-view.js). Off for scripted browsers unless ?idle is given
  const idleOff = navigator.webdriver && !new URLSearchParams(location.search).has('idle');
  const idleView = (await import('./idle-view.js')).createIdleView({ cameraSystem, controllerManager, canvas: renderer.domElement, busy: () => {
    const c = document.body.classList;
    if (c.contains('cinematic') || c.contains('cutscene') || c.contains('in-room')) return 'now';
    if (idleOff || window.__city.autoplay?.on || !gameplay || intro?.active || missionSystem?.onJob || missionSystem?.busy || wanted?.stars > 0 || controllerManager.ads) return true;
    if (!['chase', 'pov'].includes(cameraSystem.activePresetId) || gameplay.health <= 0) return true;
    if (gameplay.combat?.list.some((g) => !g.dead)) return true;
    return !!document.querySelector('.fullmap-modal:not(.hidden), [aria-expanded="true"], dialog[open], .gm-card.on');
  } });
  window.__city.idleView = idleView;
  function liveCounts() {
    let veh = 0, ppl = 0;
    for (const v of trafficSystem.cars) if (v.placed) veh++;
    for (const v of trafficSystem.buses || []) if (v.placed !== false) veh++;
    if (wanted?.units) veh += wanted.units.length;
    if (controllerManager.activeMode === 'car') veh++;
    for (const p of trafficSystem.peds) if (p.placed && !p.dead) ppl++;
    return { veh, ppl, chunks: cullStats() };
  }
  window.__perfCounts = liveCounts;
  let perfUpdateMs = 0, perfRenderMs = 0; // CPU ms of the JS update and of the render submit, last frame
  let nextPlayerSave = 0;
  let warmedUp = false; // see the first frame below
  const pooledLights = []; let nextLightScan = 0; // unlit lamps leave the clustered lighting (see the loop)

  // Auto drive to the waypoint with film cameras, or skip the drive
  // light poles, bins and small street things the player's car knocks over (js/knockdown.js)
  const knockdown = (await import('./knockdown.js')).createKnockdown({ scene, lamps: streetDetails.lampRecords, posts: freeways?.posts, cm: controllerManager, ground: (x, z) => controllerManager.getGroundHeight(x, z, 'person') });
  window.__city.knockdown = knockdown;
  const lowShadows = (await import('./low-shadows.js')).createLowShadows({ scene, sun: lightingSystem.sunLight, cm: controllerManager, traffic: trafficSystem, trees: streetDetails.treeField?.sites, lamps: streetDetails.lampRecords });
  window.__city.lowShadows = lowShadows;
  const lowCull = QUALITY === 'low' ? (await import('./low-cull.js')).createLowCull({ scene }) : null;
  window.__city.lowCull = lowCull;
  const geometryFree = QUALITY === 'low' ? (await import('./free-geometry.js')).createGeometryFree({ scene, renderer }) : null;
  window.__city.geometryFree = geometryFree;
  const potato = POTATO ? (await import('./potato.js')).createPotato({ scene }) : null;
  const autoDrive = (await import('./auto-drive.js')).createAutoDrive({ cm: controllerManager, cameraSystem, mapSystem, trafficSystem, gameplay: () => gameplay, missions: () => missionSystem, teleportTo, trees: streetDetails.treeField?.sites, props: knockdown, freeways, highway: highwayTraffic });
  // the GPS may take the freeways (js/freeway-gps.js) for a car on a long trip, or one already up on them
  if (freeways) mapSystem.playerDeck = { y: () => controllerManager.getActiveEntity().position.y, layer: (x, z, y) => (controllerManager.activeMode !== 'person' ? freeways.layerKind(x, z, y) : null) };
  window.__city.autoDrive = autoDrive; window.__city.mapSystem = mapSystem;
  // Autoplay (js/autoplay.js): the game plays its story itself; the menu's row, or &autoplay
  const autoplay = missionSystem && gameplay ? (await import('./autoplay.js')).createAutoplay({ cm: controllerManager, cameraSystem, mapSystem, trafficSystem, autoDrive, phone: window.__city.phone, cast: castSystem, gameplay: () => gameplay, missions: () => missionSystem }) : null;
  window.__city.autoplay = autoplay;
  const roadLine = (await import('./road-line.js')).createRoadLine({ scene, cm: controllerManager, mapSystem, autoDrive, missions: () => missionSystem });
  window.__city.roadLine = roadLine;
  // the boards where a freeway turns back or closes short of the map's edge (js/freeway-ends.js)
  const freewayEnds = freeways ? (await import('./freeway-ends.js')).createFreewayEnds({ scene, controllerManager }) : null;
  window.__city.freewayEnds = freewayEnds;

  if (elFps) elFps.textContent = '60';

  const peopleSolid = IS_MELBOURNE ? (await import('./people-solid.js')).createPeopleSolid({ knockdown: () => window.__city.knockdown, cm: controllerManager, traffic: trafficSystem, cast: castSystem, events: cityEvents }) : null;
  window.__city.peopleSolid = peopleSolid;

  renderer.setAnimationLoop((now) => {
    const tFrame0 = performance.now();
    const rawDt = window.__fixedDt || (now - lastTime) * 0.001; // (__fixedDt: the profiling harness, tools/melbourne/profile-drive.cjs)
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    elapsed += dt;

    // Update 3rd-person controllers, camera, signals, traffic & vehicle collisions, building LODs, and dynamic shadow focus
    gamepadControls.update(dt);
    gameplay?.preUpdate?.(dt); // (where the player looks and aims this frame)
    // the follow camera's yaw: on foot the movement keys are relative to it (controllers.js)
    if (cameraSystem.initialized) {
      controllerManager.cameraYaw = Math.atan2(cameraSystem.currentLookAt.x - cameraSystem.currentPos.x, cameraSystem.currentLookAt.z - cameraSystem.currentPos.z);
    }
    window.__city.laneway?.preUpdate();
    autoplay?.update(dt);
    autoDrive?.preUpdate(dt);
    controllerManager.update(dt, elapsed, cameraSystem.initialized ? cameraSystem.currentPos : null);
    autoDrive?.postUpdate(dt);
    autoplay?.postUpdate();
    window.__city.laneway?.postUpdate();
    // on foot, nobody walks through a car, a bus or a tram: pushed out of its footprint
    if (IS_MELBOURNE && controllerManager.activeMode === 'person' && !interiors?.inside && !casino?.inside && !penthouse?.inside) {
      const pp = controllerManager.entities.person.position;
      const boxes = [];
      for (const v of [...trafficSystem.cars, ...(trafficSystem.buses || [])]) {
        if (v.driven || !(v.edge || v.parked) || Math.abs(v.x - pp.x) > 9 || Math.abs(v.z - pp.z) > 9) continue;
        boxes.push({ x: v.x, z: v.z, yaw: Math.atan2(v.tx, v.tz) + (v.yawOffset || 0), halfL: v.halfL || v.half, halfW: v.halfWidth });
      }
      if (tramSystem) boxes.push(...tramSystem.footprints(pp.x, pp.z, 12));
      if (trainSystem) boxes.push(...trainSystem.footprints(pp.x, pp.z, 16));
      // the player's own car where they left it, and the race's cars
      const own = controllerManager.entities.car;
      if (own && own.mesh && own.mesh.visible && Math.abs(own.position.x - pp.x) < 9 && Math.abs(own.position.z - pp.z) < 9) {
        boxes.push({ x: own.position.x, z: own.position.z, yaw: own.heading, halfL: 2.25, halfW: 0.92 });
      }
      if (race) boxes.push(...race.boxes());
      if (streetRace) boxes.push(...streetRace.boxes());
      if (missionSystem?.carBoxes) boxes.push(...missionSystem.carBoxes());
      if (wanted) boxes.push(...wanted.boxes());
      { const rb = rival?.box(); if (rb) boxes.push(rb); }
      // a sports car of the player's own, parked
      if (gameplay?.sportsBoxes) boxes.push(...gameplay.sportsBoxes());
      if (!controllerManager.entities.person.ghost) pushOutOfBoxes(pp, 0.4, boxes); // (not while vaulting over a car or standing on it)
    }
    peopleSolid?.update(dt); // (nor through people)
    if (castSystem && voices) castSystem.setUtterance(voices.utterance, cameraSystem.camera?.position); // (js/lipsync.js)
    try { multiplayer?.update(dt); } catch (e) { if (!multiplayer.failed) { multiplayer.failed = true; console.warn('[multiplayer]', e); } }
    castSystem?.tick(dt);
    doorScene?.update(dt); // (a walk through a door: where the player is, before the cast poses them)
    bustScene?.update(dt); // (the arrest scene poses the player and the officers the same way)
    // R4's marked free-roam escape beats visibly carry a duffel; films manage their own props.
    castSystem?.setPlayerCargo?.(!!missionSystem?.step?.carryCash && !missionSystem?.busy);
    castSystem?.posePlayer(dt);
    if (gameplay) gameplay.update(dt);
    cameraSystem.update(dt, elapsed);
    idleView.update(dt);
    try { multiplayer?.updateLabels(); } catch (e) { /* tags are cosmetic */ }
    gameplay?.postCamera?.(dt);
    if (intro) intro.apply(dt);
    areaCards?.update(dt);
    cityEvents?.update(dt, elapsed);
    pedBrains?.update(dt);
    rideshare?.update(dt);
    autoDrive?.applyCamera(dt); // (js/auto-drive.js: the film cameras of a drive to the waypoint)
    missionSystem?.applyCamera(dt); // a job's cut scene takes the camera
    window.__city.laneway?.applyCamera();
    gameplay?.streetTalkCamera?.(dt); // and so does a chat on the street (js/street-talk.js)
    doorScene?.applyCamera();
    bustScene?.applyCamera();
    shops?.applyCamera(dt); // (a hold-up's shots, js/holdup.js)
    interiors?.postCamera(cameraSystem.camera); // (and in the bar, the camera stays inside it)
    casino?.postCamera(cameraSystem.camera);
    penthouse?.postCamera(cameraSystem.camera);
    if (cameraSystem.getActivePreset().category === 'follow') pub?.postCamera(cameraSystem.camera, cameraSystem.currentLookAt);
    rooPlayer?.applyCamera();
    if (IS_MELBOURNE && cameraSystem.getActivePreset().category === 'follow') keepOutOfEureka(cameraSystem.camera, cameraSystem.currentLookAt);
    if (cameraSystem.getActivePreset().category === 'follow' && controllerManager.activeMode === 'person') concourse?.postCamera(cameraSystem.camera, controllerManager.entities.person.position, cameraSystem.currentLookAt);
    streetDetails.signalClock.value = elapsed;
    trafficSystem.update(
      dt,
      elapsed,
      cameraSystem.currentPos,
      controllerManager.getActiveEntity(),
      controllerManager.activeMode,
      cameraSystem.camera
    );
    highwayTraffic.update(dt, cameraSystem.camera, controllerManager.getActiveEntity(), controllerManager.activeMode);
    streetFurniture?.update(cameraSystem.camera.position, dt);
    cityClutter?.update(cameraSystem.camera.position, dt);
    // trams stop for people, cars and the player on the track ahead
    if (tramSystem) tramSystem.update(dt, () => ({ peds: trafficSystem.peds, cars: trafficSystem.cars, player: controllerManager.getActiveEntity().position }), cameraSystem.camera.position);
    if (trainSystem) trainSystem.update(dt, () => ({ peds: trafficSystem.peds, cars: trafficSystem.cars, player: controllerManager.getActiveEntity().position }), cameraSystem.camera);
    // the traffic slows and stops behind trams in its lane
    if (tramSystem && trafficSystem.setExternals) {
      const f = controllerManager.getActiveEntity().position;
      const ext = tramSystem.footprints(f.x, f.z, 500);
      if (trainSystem) ext.push(...trainSystem.footprints(f.x, f.z, 500), ...trainSystem.crossingBoxes(f.x, f.z, 500)); // (level crossings: traffic waits for a train)
      if (missionSystem?.carBoxes) ext.push(...missionSystem.carBoxes()); // (and behind police and mission cars, which the knocked traffic can't pass through)
      if (gameplay?.sportsBoxes) ext.push(...gameplay.sportsBoxes()); // (the player's cars left standing: it goes round them)
      if (wanted) for (const bx of wanted.boxes()) if (bx.key) ext.push(bx);
      { const rb = rival?.box(); if (rb) ext.push(rb); }
      if (streetRace?.racing) ext.push(...streetRace.boxes()); // (street racers: the traffic stops for them)
      deliveryScooters?.footprints(ext); bikies?.footprints(ext); // (the cars brake for bikes too)
      trafficSystem.setExternals(ext);
    }
    if (!document.hidden && now >= nextPlayerSave) {
      savePlayerState();
      nextPlayerSave = now + 5000;
    }
    cityBlocks.update(cameraSystem.currentPos.x, cameraSystem.currentPos.z);
    outskirts?.update(cameraSystem.currentPos.x, cameraSystem.currentPos.z);
    if (cityBlocks.updateLights) cityBlocks.updateLights(cameraSystem.camera);
    if (streetDetails.update) streetDetails.update(cameraSystem.camera);
    knockdown.update(dt);
    roadLine.update(dt);
    freewayEnds?.update(dt);
    lowShadows.update(dt, cameraSystem.camera);
    lowCull?.update(dt); // (after the shadows, which read the tram poles first)
    if (warmedUp) geometryFree?.update();
    potato?.update(dt, cameraSystem.camera);
    lightingSystem.update(cameraSystem.currentPos);
    melbNight?.update(dt, cameraSystem.currentPos);
    streetArt?.update(cameraSystem.currentPos);
    artworks?.update(controllerManager.entities.person?.position, dt);
    stashes?.update(dt);
    musicBowl.update(dt, { night: lightingSystem.uNightFactor.value });
    concourse?.update(dt, cameraSystem.camera.position);
    window.__city.laneway?.update(dt, cameraSystem.camera.position);
    beach?.update(dt, cameraSystem.camera.position);
    pub?.update(dt, cameraSystem.camera.position);
    youngJackson.update(dt, { cam: cameraSystem.camera.position, night: lightingSystem.uNightFactor.value, onFoot: controllerManager.activeMode === 'person', pos: controllerManager.entities.person?.position });
    mapSystem.update();
    helipad?.update(dt);
    if (missionSystem) missionSystem.update(dt, elapsed);
    rooPlayer?.update(dt);
    balloons?.update(dt, cameraSystem.currentPos);
    window.__city.planes?.update(dt, cameraSystem.currentPos);
    window.__city.airport?.update(dt, cameraSystem.currentPos);
    window.__city.balloonRide?.update(dt, cameraSystem.currentPos);
    riverPath?.update(dt);
    bicycles?.update(dt);
    swim?.update(dt); jetskis?.update(dt);
    pentridge?.update(dt, { cam: cameraSystem.camera.position, pos: controllerManager.entities.person?.position });
    yacht?.update(dt, { cam: cameraSystem.camera.position, pos: controllerManager.entities.person?.position });
    dogs?.update(dt);
    wildlife?.update(dt);
    deliveryScooters?.update(dt);
    deliveryJob?.update(dt);
    riverBoats?.update(dt, cameraSystem.currentPos);
    arbory?.update(dt, { camPos: cameraSystem.currentPos, player: controllerManager.getActiveEntity().position, music: window.__city.music });
    rave?.update(dt, { camPos: cameraSystem.currentPos, player: controllerManager.getActiveEntity().position, music: window.__city.music, job: missionSystem?.jobName ?? null });
    if (empire) empire.update(dt);
    interiors?.update(dt, elapsed);
    casino?.update(dt);
    shops?.update(dt);
    penthouse?.update(dt);
    if (IS_MELBOURNE) updateFormaLandmarks(elapsed, lightingSystem.uNightFactor.value);
    zooAnimals?.update(dt, cameraSystem.currentPos);
    updateLandmarkKit(lightingSystem.uNightFactor.value); // the MCG, Federation Square and the landmarks' fronts (js/landmark-kit.js)
    if (wanted) wanted.update(dt);
    if (police) police.update(dt);
    window.__city.swat?.update(dt);
    if (roadblocks) roadblocks.update(dt);
    if (policeHeli) policeHeli.update(dt);
    carDamage?.update(dt);
    bikies?.update(dt);
    rival?.update(dt);
    race?.update(dt);
    freewayRun?.update(dt);
    if (colorGrade.setLook) { // Skyline look: speed blur and friends only while driving a car
      const car = controllerManager.entities.car;
      const inCar = controllerManager.activeMode === 'car' && !interiors?.inside && !casino?.inside && !penthouse?.inside;
      const top = ((car?.drive && car.drive.speed) || 50) * (car?.nitroActive ? 1.2 : 1);
      const lookTest = /[?&]looktest/.test(location.search); // debug: show the full-speed look while parked
      colorGrade.setLook(Math.min(dt, 0.1), settings.get('skylineLook'), inCar, lookTest ? 1 : inCar ? (Math.abs(car.speed) / top - 0.3) / 0.6 : 0, lookTest || car?.nitroActive ? 1 : 0);
    }
    colorGrade.setSun?.(Math.min(dt, 0.1), cameraSystem.camera, lightingSystem.sunLight.position); // Highvale look: sun glare, Classic blend
    if (!colorGrade.setSun) hvMix.value = settings.get('highvaleLook') ? 1 : 0; // (Low: no post pass, only the haze)
    streetRace?.update(dt);
    if (!interiors?.inside && !casino?.inside && !penthouse?.inside) solids?.update(dt);
    audioSystem.update(dt, elapsed, cameraSystem.camera, lightingSystem.activePresetId === 'midnight');
    streetSounds.update(dt, controllerManager.activeMode === 'car' || pub?.inside);
    voices?.update(dt);
    if (warmedUp) updateSceneCulling(cameraSystem.camera.position); // the warm-up frame draws every chunk
    if (warmedUp && freeways) freeways.update(cameraSystem.camera.position, dt);
    if (warmedUp && freeways) freewayRescue(dt);
    // Unlit lamps (intensity 0: daytime, or beyond the lamp pools' reach) leave the clustered light lists, so the light
    // grid compute and every lit pixel's cluster loop skip them (~220 of 250 by day). Hidden here, shown again when lit.
    if (warmedUp) {
      if (now >= nextLightScan) {
        nextLightScan = now + 4000; pooledLights.length = 0;
        scene.traverse((o) => { if ((o.isPointLight || o.isSpotLight) && !o.castShadow) pooledLights.push(o); });
      }
      for (const l of pooledLights) {
        if (l.intensity <= 0) { if (l.visible) { l.visible = false; l.userData.unlitHidden = true; } }
        else if (l.userData.unlitHidden) { l.visible = true; l.userData.unlitHidden = false; }
      }
    }
    // Traffic collisions can move the player after controller updates; finalize moving hierarchies here.
    for (const root of dynamicRoots) root.updateMatrixWorld();
    for (const child of scene.children) if (!staticChildren.has(child) && child.visible) child.updateMatrixWorld();

    // Render frame via TSL RenderPipeline (SSR + Bloom)
    if (!warmedUp) {
      // First frame = pipeline warm-up behind the loading screen, for what precompileShaders() can't reach (the shadow
      // map passes): with frustum culling off, every visible material's pipelines compile now instead of stalling the
      // first time the camera turns towards it (one chunk / shadow stand-in per shared pipeline is enough)
      const culled = [];
      const pipelines = new Set();
      scene.traverseVisible((o) => {
        const pipeline = o.userData.sharesPipelineWith || o;
        if (pipelines.has(pipeline)) return;
        pipelines.add(pipeline);
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      renderPipeline.render();
      for (const o of culled) o.frustumCulled = true;
      markInit('warmup');
    }
    const tRender0 = performance.now();
    applyScale();
    renderPipeline.render();
    perfUpdateMs = tRender0 - tFrame0; perfRenderMs = performance.now() - tRender0;
    if (window.__perfHook) window.__perfHook(perfUpdateMs, perfRenderMs);
    if (!warmedUp) {
      warmedUp = true;
      markInit('firstFrame');
      // The loading screen stays up until the GPU has got through the first frame (and the pipelines its warm-up
      // compiled), i.e. until the city is actually on screen
      const device = renderer.backend.device;
      beginLoadingStage('Waiting for graphics to finish the first frame...', 'gpu');
      Promise.resolve(device && device.queue.onSubmittedWorkDone()).catch(() => {}).then(() => {
        markInit('gpu');
        console.log(`[init] ${initTimings.join(', ')}`);
        initTimings = null;
        setLoadingProgress(1);
        if (loadingOverlay) loadingOverlay.classList.add('hidden');
        window.__loaderDoneResolve?.(); // (js/people.js: the story cast and clips download after this)
        if (new URLSearchParams(location.search).has('autoplay')) setTimeout(() => window.__city.autoplay?.start(), 1200); // (&autoplay: js/autoplay.js)
        if (ratJob < 0 && !kids && missionSystem?.opening) tapFirst(() => {}); // (starting or carrying on with the story: js/missions.js waits for .tap-first-up)
        if (ratJob >= 0) setTimeout(() => tapFirst(playRat), 600);
        else if (kids) {
          if (intro) freeRoamStart(); // (not intro.skip(): that starts the first story job)
          if (new URLSearchParams(location.search).has('kangaroo')) beKangaroo(); else kids.show();
        } else if (intro) {
          if (intro.shouldAutoplay) intro.prompt();
          else if (missionSystem && !missionSystem.storyMode) freeRoamStart();
          else { intro.skip(); startInClubbie(); }
        }
        audioSystem.ready = true;
      });
    }

    // Telemetry uses wall time, not the clamped simulation step, so slow frames and high-refresh displays report
    // their actual frame rate (updates DOM every 250ms).
    governorFrame(rawDt);
    potatoHintFrame(rawDt);
    frameTimes.push(performance.now(), rawDt * 1000);
    frameCount++;
    fpsTimer += Math.max(0, rawDt);
    if (fpsTimer >= 0.25) {
      const currentFps = Math.round(frameCount / fpsTimer);
      frameCount = 0;
      fpsTimer = 0;
      const activeEnt = controllerManager.getActiveEntity();
      const mode = controllerManager.activeMode;
      const mph = Math.round(Math.abs(activeEnt.speed) * 3.6 / (mode === 'car' ? DISPLAY_DIV : 1)); // km/h (a car's shown speed: js/travel-scale.js)
      const altFt = Math.max(0, Math.round(activeEnt.position.y * 3.281));

      if (statEl.style.display !== 'none') {
        const ri = renderer.info.render;
        // frame time = wall time between frames; mean and worst over the last second
        const cutoff = performance.now() - 1000;
        while (frameTimes.length && frameTimes[0] < cutoff) frameTimes.splice(0, 2);
        let fMean = 0, fWorst = 0;
        for (let i = 1; i < frameTimes.length; i += 2) { fMean += frameTimes[i]; fWorst = Math.max(fWorst, frameTimes[i]); }
        fMean = frameTimes.length ? fMean / (frameTimes.length / 2) : 0;
        const lc = liveCounts();
        statEl.textContent = `${currentFps} fps  frame ${fMean.toFixed(1)} ms mean  worst ${fWorst.toFixed(1)} ms (js ${perfUpdateMs.toFixed(1)}+render ${perfRenderMs.toFixed(1)})\nchunks ${lc.chunks.visible}/${lc.chunks.total}  vehicles ${lc.veh}  people ${lc.ppl}\n${curTier}${MANUAL_QUALITY ? ' (manual)' : ' (auto)'}  scale ${pixelRatio.toFixed(2)}\nnotch ${notch > govSteps.length ? govSteps.length + 1 : notch}/${govSteps.length + 1} ${NOTCH_NAMES[Math.min(notch > govSteps.length ? govSteps.length + 1 : notch, NOTCH_NAMES.length - 1)]}${manualOnlyScale ? ' (manual: scale only)' : ''}  gov ${govLastFps.toFixed(0)} fps\ncalls ${ri.drawCalls}  tris ${ri.triangles}`;
      }
      if (elFps) {
        elFps.textContent = String(currentFps);
        elFps.className = currentFps >= 50 ? 'fps-ok' : currentFps >= 30 ? 'fps-warn' : 'fps-bad';
      }
      if (elSpeed) elSpeed.textContent = String(mph);
      if (elNitro) { // the N2O bar, only in a car
        elNitro.hidden = mode !== 'car';
        if (mode === 'car') {
          const car = controllerManager.entities.car;
          elNitroFill.style.transform = `scaleX(${car.nitro ?? 1})`;
          elNitro.classList.toggle('on', !!car.nitroActive);
        }
      }
      const topSpeed = mode === 'car' && gameplay && gameplay.topSpeedKmh ? gameplay.topSpeedKmh : topSpeedMph[mode] || 80; // the car's own scale
      if (elSpeedMeter) elSpeedMeter.style.transform = `scaleX(${Math.min(1, mph / topSpeed)})`;
      if (elAltitude) elAltitude.textContent = altFt.toLocaleString('en-US');
      // The street corner of the player on the follow cameras, of the camera itself on the scenic ones
      const where = cameraSystem.getActivePreset().category === 'follow' ? activeEnt.position : cameraSystem.currentPos;
      renderLocation(getLocationLabel(where.x, where.z));
    }
  });
}

// Loading that fails or stops says so, with a way out. A file the network lost is got again by a reload (twice at most, by itself).
const RETRIES = 'gta-melb-load-retries';
const retries = (v) => { try { if (v === undefined) return +sessionStorage.getItem(RETRIES) || 0; sessionStorage.setItem(RETRIES, v); } catch { /* storage unavailable */ } return 9; };
const stillLoading = () => { const o = document.getElementById('loading-overlay'); return !!o && !o.classList.contains('hidden'); };
function offerRetry(text) {
  const status = document.getElementById('loading-status');
  if (!status || !stillLoading()) return;
  if (text) status.textContent = text;
  if (document.getElementById('loading-retry')) return;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.id = 'loading-retry';
  retry.textContent = 'Retry loading';
  retry.style.cssText = 'display:block;margin:12px auto;padding:10px 18px;background:#f5c518;color:#111;border:0;border-radius:6px;font-weight:bold;cursor:pointer;pointer-events:auto';
  retry.addEventListener('click', () => { retries(0); location.reload(); }, { once: true });
  status.after(retry);
}
window.__loadWatched = true; // (index.html watches until here)
{ // the same stage for 45 s: it may only be slow, so it carries on, with the button under it
  let was = '', since = performance.now(), seen = since;
  const watch = setInterval(() => {
    if (!stillLoading()) { clearInterval(watch); retries(0); return; }
    const now = performance.now(), text = document.getElementById('loading-status')?.textContent;
    if (now - seen > 8000) since += now - seen; // (the page was busy or in the background: not time spent waiting)
    seen = now;
    if (text !== was) { was = text; since = now; document.getElementById('loading-retry')?.remove(); } else if (now - since > 45000) offerRetry();
  }, 2000);
}
initApp().catch((error) => {
  console.error('[startup]', error);
  if (!stillLoading()) return;
  const lost = /dynamically imported module|importing a module script|failed to fetch|load failed|networkerror/i.test(String(error?.message || error));
  if (lost && retries() < 2) { const n = retries() + 1; retries(n); setTimeout(() => location.reload(), 1200 * n); return; }
  offerRetry('Loading failed. Tap to retry.');
});

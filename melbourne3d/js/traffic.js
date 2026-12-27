import * as THREE from 'three/webgpu';
import { Q, QUALITY, LITE } from './quality.js';
import { buildRoadNetwork } from './road-network.js';
import { createPedestrianSystem } from './pedestrian-system.js';
import { vehicleContact, resolveVehicleContact, resolveSkylineHit, sweptVehicleContact } from './vehicle-physics.js';
import { signalPhase, walkSignal, districtAt } from './city-config.js';
import { IS_MELBOURNE } from './city.js';
// The turn across oncoming traffic, which gives way to it: left where traffic keeps right (New York), right where it
// keeps left (Melbourne)
const ACROSS = IS_MELBOURNE ? 'R' : 'L';
import { cityUniforms, createContactShadowMaterial, createCarFlareMaterial } from './tsl-materials.js';
import { loadSkylineFleet } from './skyline-fleet.js';
import { HEADLIGHTS, createVehicleHeadlight, placeVehicleHeadlight } from './vehicle-lights.js';
import { terrainHeight } from './terrain.js';
import {
  BODY_SPECS,
  buildCarGeometry,
  buildCarProxyGeometry,
  buildSteerableWheelGeo,
  createCarWheelMaterial,
  createLoftedCarMaterial,
  carStyleCode,
  buildLightbarGeometry,
  createLightbarMaterial
} from './cars.js';
import { wireRamps } from './freeway-merge.js';
import { createCarCabins } from './car-cabins.js';
import { charMaterial, blowWheels, putWheelsBack, isBody } from './car-wreck.js';
import { EO_TRAFFIC, EO_CIVILIAN_MIX, EO_EMERGENCY_MIX, eoSize } from './eo-cars.js';
import {
  BUS_SPEC,
  buildLoftedBusBodyGeometry,
  buildBusSignGeometry,
  buildBusWheelGeo,
  createBusWheelMaterial,
  createLoftedBusMaterial
} from './bus.js';

// Cars and buses follow the road graph, obey signals, yield at crossings and react to collisions.
// Vehicles replenish around the player; pedestrian-system.js manages the nearby walking population.

const NUM_CARS = Q.cars; // 200 on high quality (js/quality.js)
const NUM_BUSES = Q.buses;

// Intelligent Driver Model: max acceleration, comfortable braking, time headway, standstill gap; the sideways
// acceleration drivers accept in bends, which sets how fast they take each turn or lane shift; and how hard they brake
// in an emergency. At the wheel (see steer): the sideways acceleration the tyres grip up to, how far the front wheels
// turn (radians), and how fast the driver turns them at speed (rad/s, ~250°/s at the steering wheel; up to three times
// as fast at walking pace, 2.5 times as fast in a panic).
const CAR_DRIVER = { a: 2.0, b: 3.0, T: 1.2, s0: 2.0, aLat: 3.5, bMax: 8, grip: 8, lock: 0.6, steerRate: 0.3 };
const BUS_DRIVER = { a: 1.1, b: 2.5, T: 1.5, s0: 2.5, aLat: 2.0, bMax: 6, grip: 5, lock: 0.9, steerRate: 0.3 };
const LOOKAHEAD = 70; // metres a driver looks ahead for vehicles, stop lines and signals
// Dodging the player (see react): seconds before the player would hit it that a driver notices, and the least it keeps
// up its manoeuvre once it reacts
const AVOID_NOTICE = 1.8;
const AVOID_HOLD = 1.2;

// Car body kinds (BODY_SPECS keys) in street & highway traffic: half-length for spacing, half-width & axle for the
// path, collision half-length & mass, and the engine voice (audio-sources.js)
const CAR_KINDS = {
  taxi: { half: 2.25, halfWidth: 0.86, axle: 1.38, halfL: 2.18, mass: 1600, engine: 'sedan' },
  sedan: { half: 2.25, halfWidth: 0.86, axle: 1.38, halfL: 2.18, mass: 1600, engine: 'sedan' },
  suv: { half: 2.3, halfWidth: 0.92, axle: 1.4, halfL: 2.22, mass: 2100, engine: 'suv' },
  minivan: { half: 2.6, halfWidth: 0.92, axle: 1.52, halfL: 2.52, mass: 2000, engine: 'sedan' },
  pickup: { half: 2.86, halfWidth: 0.96, axle: 1.92, halfL: 2.78, mass: 2400, engine: 'suv' },
  van: { half: 2.96, halfWidth: 0.95, axle: 1.8, halfL: 2.88, mass: 2700, engine: 'suv' }
};
// Red Clay Chase's body shapes (js/rcc-cars.js) in the street traffic, on the same footprint as the body they borrow
CAR_KINDS.rccsedan = { ...CAR_KINDS.sedan };
CAR_KINDS.rccpickup = { ...CAR_KINDS.pickup };
CAR_KINDS.rccvan = { ...CAR_KINDS.van };

// Retire distant actors even when looking their way: keeping them indefinitely starves upcoming streets.
// Replacements may enter the far view, but nearby visible roads and sidewalks are protected from pop-in.
// (the same cars spread over a wide area, so streets stay drivable and no part of the map is packed)
const VEHICLE_RADIUS = 330;
const NEAR_RADIUS = 390;
// One moving car and one pedestrian to a city block (a road piece between two junctions, both directions together,
// BLOCK_MIN m or longer) within DENSITY_RADIUS of the player: cars spawn on empty blocks out of view (ahead when moving)
// and are taken off beyond VEHICLE_RADIUS behind; the fleet size, the frame-rate governor (Q.density) and
// MAX_CARS_OUT cap it.
const DENSITY_RADIUS = 280;
const BLOCK_MIN = 40;
const VEHICLE_SPAWN_DISTANCE = 200;

// 8-row LED destination sign atlas (route badge + destination) aligned with the 4-slot bus livery cycle
// (slots 0/2 = Current MTA Blue/Gold, slot 1 = Select Bus Service, slot 3 = Classic White/Blue)
function createBusDestinationTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 512, 512);
  const routes = [
    ['M101', '3 AV / HARLEM', '#0058b8', '#ff9d1c'],
    ['M15', '+SELECT BUS / SOUTH FERRY', '#009ad6', '#46d8ff'],
    ['M42', '42 ST PIER / UN', '#0058b8', '#ff9d1c'],
    ['M1', '5 AV / HARLEM', '#0058b8', '#ff9d1c'],
    ['M7', 'COLUMBUS AV / 14 ST', '#0058b8', '#ff9d1c'],
    ['M60', '+SBS / LAGUARDIA', '#009ad6', '#46d8ff'],
    ['M4', 'MADISON AV / CLOISTERS', '#0058b8', '#ff9d1c'],
    ['M104', 'BROADWAY / TIMES SQ', '#0058b8', '#ff9d1c']
  ];
  routes.forEach(([route, dest, badgeBg, textCol], idx) => {
    const y0 = idx * 64;
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(6, y0 + 8, 500, 48);
    ctx.fillStyle = badgeBg;
    ctx.fillRect(12, y0 + 11, 126, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(route, 75, y0 + 33);
    ctx.fillStyle = textCol;
    ctx.font = '800 25px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(dest, 152, y0 + 33);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function createTrafficSystem(scene, sidewalks, obstacles, signalIntersections) {
  const group = new THREE.Group();
  group.name = 'ManhattanTrafficAndPedestrians';
  let collisionListener = null;
  const collisionEvent = { a: null, b: null, kind: 'vehicle', x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, speed: 0 };

  function setCollisionListener(listener) {
    collisionListener = typeof listener === 'function' ? listener : null;
  }

  // Synchronous notification: listeners must copy any fields they retain. Normal points from b toward a.
  function reportCollision(a, b, x, y, z, nx, nz, speed) {
    if (!collisionListener || speed <= 0.5) return;
    collisionEvent.a = a; collisionEvent.b = b;
    collisionEvent.x = x; collisionEvent.y = y; collisionEvent.z = z;
    collisionEvent.nx = nx; collisionEvent.nz = nz; collisionEvent.speed = speed;
    collisionListener(collisionEvent);
  }

  const dummy = new THREE.Object3D();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const unitPlane = new THREE.PlaneGeometry(1, 1);
  unitPlane.rotateX(-Math.PI * 0.5);
  const contactShadowMat = createContactShadowMaterial();

  // =========================================================================
  // 0. ROAD NETWORK
  // =========================================================================
  const network = buildRoadNetwork(sidewalks, obstacles, signalIntersections);
  const { nodes, edges, connector, curvePoint } = network;

  // Sides of an intersection (road-network.js step 9): a grid intersection's are 0 east, 1 west, 2 south, 3 north;
  // centreline junctions number their arms from 4. Where lane i of edge e meets a crosswalk, measured along the
  // crosswalk: along its road's lateral axis (x across north-south roads, z across east-west ones)
  const laneCoord = (e, i) => (e.sx + e.rx * e.lanes[i]) * e.clx + (e.sz + e.rz * e.lanes[i]) * e.clz;

  for (const n of nodes) {
    n.box = new Array(n.groupCount).fill(0); // vehicles crossing it from each road (group: on the grid avenue 0, street 1)
    n.crossing = new Array(n.sideCount).fill(0); // vehicles crossing (or about to cross) the crosswalk on each side
    n.approach = new Array(n.sideCount).fill(null); // the edge arriving over each side's crosswalk
    n.road = new Array(n.sideCount).fill(null); // an edge arriving or leaving over each side's crosswalk: the road it spans
  }
  for (const e of edges) {
    e.occ = e.lanes.map(() => []); // vehicles in each lane, sorted by position
    // e.inSide / e.outSide: the crosswalks crossed on the way into e.to / out of e.from; e.axisIndex: its group at e.to;
    // e.opposite: the oncoming edge of its road there (road-network.js)
    e.to.approach[e.inSide] = e;
    e.to.road[e.inSide] = e.from.road[e.outSide] = e;
    e.through = 0; // vehicles from e crossing e.to straight on or to the right
    e.lefts = 0; // and to the left
  }
  // its block: the road piece both ways (the oncoming edge between the same two junctions)
  for (const e of edges) {
    const o = e.opposite;
    e.twin = o && o !== e && o.from === e.to && o.to === e.from ? o : null;
  }
  // Is the intersection box held by vehicles of any road but group g's?
  const boxBusy = (n, g) => {
    for (let k = 0; k < n.box.length; k++) if (k !== g && n.box[k] > 0) return true;
    return false;
  };

  // =========================================================================
  // 1. 3D LOFTED VICTORIAN TAXIS, SEDANS, SUVS & NYPD CRUISERS (200 VEHICLES)
  // =========================================================================
  function createVehicle(bus, half, halfWidth, axle, driver, v0) {
    return {
      bus, half, halfWidth, axle, driver, v0,
      edge: null, lane: 0, s: 0, speed: 0, acc: 0, gap: Infinity, leaderSpeed: 0,
      move: null, out: 0, conn: null, cs: 0, trail: null, commit: null, claimed: false, yielding: false, yieldAt: 0,
      wait: 0, laneTimer: Math.random() * 0.5,
      dl: 0, dlv: 0, blink: 0, blinkPhase: Math.random() * 0.8,
      evade: 0, alarm: 0, panicUntil: 0, panicAcc: 0, reaction: 0.6 + Math.random() * 0.4,
      x: 0, z: 0, prevX: 0, prevZ: 0, tx: 0, tz: 1, nose: 0, yaw: 0, yawRate: 0, steer: 0, delta: 0,
      pitch: 0, roll: 0, pitchVel: 0, rollVel: 0, vx: 0, vz: 0, yawOffset: 0, yawVel: 0, impactTime: 0,
      pAhead: Infinity, pRight: 0, pSpeed: 0, wheelSpin: Math.random() * Math.PI * 2
    };
  }

  // Every body kind shares one 3D wheel model, instanced separately and scaled to the kind's wheel radius
  const carWheelLeftGeo = buildSteerableWheelGeo(BODY_SPECS.sedan, -1);
  const carWheelRightGeo = buildSteerableWheelGeo(BODY_SPECS.sedan, 1);
  const carWheelStyles = new THREE.InstancedBufferAttribute(new Float32Array(NUM_CARS * 2), 1);
  carWheelLeftGeo.setAttribute('wheelStyle', carWheelStyles);
  carWheelRightGeo.setAttribute('wheelStyle', carWheelStyles);
  const carWheelMat = createCarWheelMaterial({ instanced: true });

  const taxiYellow = new THREE.Color(0xffbe14);
  const taxiWhite = new THREE.Color(0xf0f2f3);
  const taxiSilver = new THREE.Color(0xb9bec4);
  const boroGreen = new THREE.Color(0x5cae3e);
  const policeWhite = new THREE.Color(0xf6f9fc);
  // NYC street fleet palettes: white/black/grey/silver dominate with TLC black cars, blue/red/green accents,
  // metallic vs solid clearcoat, chrome/blackout trim & multi-spoke wheel styles encoded in carState.w.
  const fleetStyles = {
    sedan: [
      { col: new THREE.Color(0x12151a), style: carStyleCode({ livery: 3, metallic: 0, trim: 1, wheel: 1 }) }, // TLC / Uber Black Car
      { col: new THREE.Color(0x161a20), style: carStyleCode({ livery: 3, metallic: 1, trim: 2, wheel: 2 }) }, // TLC Obsidian Blackout
      { col: new THREE.Color(0xf2f4f7), style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 0 }) }, // Alpine White Sedan
      { col: new THREE.Color(0xe6eaef), style: carStyleCode({ livery: 4, metallic: 1, trim: 2, wheel: 2 }) }, // Pearl White Sport (black roof)
      { col: new THREE.Color(0xc8d0d8), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Liquid Silver Metallic
      { col: new THREE.Color(0x9aa2ac), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 1 }) }, // Tungsten Silver Metallic
      { col: new THREE.Color(0x52575e), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) }, // Graphite Grey Metallic
      { col: new THREE.Color(0x363b42), style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) }, // Charcoal Dark Grey
      { col: new THREE.Color(0x1c2026), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Jet Black Metallic
      { col: new THREE.Color(0x1d3b6c), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) }, // Deep Navy Metallic
      { col: new THREE.Color(0x285086), style: carStyleCode({ livery: 4, metallic: 1, trim: 2, wheel: 2 }) }, // Atlantic Blue Sport (black roof)
      { col: new THREE.Color(0x741d22), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }  // Crimson Red Metallic
    ],
    suv: [
      { col: new THREE.Color(0x101318), style: carStyleCode({ livery: 3, metallic: 0, trim: 1, wheel: 1 }) }, // Executive Black Escalade / Suburban TLC
      { col: new THREE.Color(0x171b22), style: carStyleCode({ livery: 3, metallic: 1, trim: 2, wheel: 3 }) }, // Uber Black SUV (blackout)
      { col: new THREE.Color(0xf0f3f7), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Pearl White Luxury SUV
      { col: new THREE.Color(0xe4e8ed), style: carStyleCode({ livery: 4, metallic: 0, trim: 2, wheel: 2 }) }, // Glacier White SUV (black roof)
      { col: new THREE.Color(0x3a434d), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) }, // Slate Grey Metallic SUV
      { col: new THREE.Color(0x5c636b), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) }, // Gunmetal Grey SUV
      { col: new THREE.Color(0xbec6cf), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Silver Metallic Crossover
      { col: new THREE.Color(0x181c22), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 3 }) }, // Onyx Black SUV
      { col: new THREE.Color(0x20385c), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) }, // Midnight Blue SUV
      { col: new THREE.Color(0x28382e), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 0 }) }, // Forest Green Metallic SUV
      { col: new THREE.Color(0x682024), style: carStyleCode({ livery: 4, metallic: 1, trim: 2, wheel: 2 }) }, // Burgundy Crossover (black roof)
      { col: new THREE.Color(0x787670), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }  // Urban Putty Grey Crossover
    ],
    // Minivans: family colours plus TLC / Uber XL black
    minivan: [
      { col: new THREE.Color(0x111419), style: carStyleCode({ livery: 3, metallic: 1, trim: 1, wheel: 1 }) }, // TLC / Uber XL Black
      { col: new THREE.Color(0xf0f2f5), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Blizzard Pearl
      { col: new THREE.Color(0xaab2bb), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 1 }) }, // Celestial Silver
      { col: new THREE.Color(0x4a5058), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) }, // Modern Steel Grey
      { col: new THREE.Color(0x1a1d22), style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) }, // Midnight Black
      { col: new THREE.Color(0x26354f), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }, // Obsidian Blue
      { col: new THREE.Color(0xe9ecef), style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 1 }) }, // Super White
      { col: new THREE.Color(0x5a1f24), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }  // Velvet Red
    ],
    // Pickups: black, white & silver with chrome or blackout grilles
    pickup: [
      { col: new THREE.Color(0x14171b), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) }, // Agate Black (chrome)
      { col: new THREE.Color(0xf2f3f5), style: carStyleCode({ livery: 0, metallic: 0, trim: 1, wheel: 0 }) }, // Oxford White (chrome)
      { col: new THREE.Color(0x9da4ab), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) }, // Iconic Silver
      { col: new THREE.Color(0x3d434a), style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) }, // Carbonized Grey (blackout)
      { col: new THREE.Color(0x1e2f4f), style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) }, // Antimatter Blue
      { col: new THREE.Color(0x8f1a1d), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }, // Race Red (blackout)
      { col: new THREE.Color(0xf2f3f5), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }, // Oxford White (blackout)
      { col: new THREE.Color(0x2c3a30), style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 0 }) }  // Forest Green
    ],
    // Delivery vans: mostly fleet white, black plastic trim; never two-tone, whose black roof would cover the van's
    // cargo box (part of its glasshouse loft)
    van: [
      { col: new THREE.Color(0xf4f5f6), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 0 }) }, // Fleet White
      { col: new THREE.Color(0xeef0f2), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }, // Arctic White (dark wheels)
      { col: new THREE.Color(0xb9c0c7), style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 0 }) }, // Brilliant Silver
      { col: new THREE.Color(0xf4f5f6), style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 1 }) }, // Fleet White
      { col: new THREE.Color(0x8e959c), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }, // Pebble Grey
      { col: new THREE.Color(0xf0f1f2), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }, // Fleet White (dark wheels)
      { col: new THREE.Color(0x15181c), style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) }, // Obsidian Black
      { col: new THREE.Color(0xf4f5f6), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 0 }) }, // Fleet White
      { col: new THREE.Color(0x1f3354), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 0 }) }, // Navy Blue
      { col: new THREE.Color(0xf4f5f6), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 1 }) }, // Fleet White
      { col: new THREE.Color(0x9b1c1f), style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 0 }) }  // Flame Red
    ]
  };
  // Of every 20 cars: 4 yellow cabs, 5 sedans, 6 SUVs, 2 delivery vans, 2 minivans & a pickup. NYPD cruisers are sedans
  // or Interceptor SUVs, green Boro cabs sedans or SUVs.
  // (Melbourne: one taxi in twenty rather than one in five, more utes, and Commodores everywhere: 8 sedans in 20, drawn
  // as the Holdan Comodo near the camera)
  const FLEET_MIX = IS_MELBOURNE
    ? ['sedan', 'suv', 'van', 'rccsedan', 'sedan', 'rccpickup', 'suv', 'minivan', 'sedan', 'pickup',
      'taxi', 'rccsedan', 'suv', 'sedan', 'suv', 'sedan', 'minivan', 'sedan', 'pickup', 'rccvan']
    : ['taxi', 'sedan', 'van', 'sedan', 'suv', 'taxi', 'suv', 'minivan', 'suv', 'pickup',
      'taxi', 'sedan', 'suv', 'van', 'suv', 'taxi', 'minivan', 'sedan', 'suv', 'sedan'];

  fleetStyles.rccsedan = fleetStyles.sedan;
  fleetStyles.rccpickup = fleetStyles.pickup;
  fleetStyles.rccvan = fleetStyles.van;
  const cars = [];
  const counts = Object.fromEntries(Object.keys(CAR_KINDS).map((kind) => [kind, 0]));
  const policeCounts = { sedan: 0, suv: 0 };
  let specials = 0;

  for (let i = 0; i < NUM_CARS; i++) {
    const isPolice = (i % 25) === 6 || (i % 100) === 56; // (twice the police on the street: a patrol is never far)
    const isBoroTaxi = !isPolice && (i % 25) === 3;
    let bodyType = FLEET_MIX[i % FLEET_MIX.length];
    if (isPolice) bodyType = (i % 100) === 56 ? 'suv' : 'sedan';
    else if (isBoroTaxi) bodyType = i % 2 === 0 ? 'suv' : 'sedan';
    // Earth Online's cars (js/eo-cars.js): one car in three, drawn as its own model near the camera (setSpecialModels), on the footprint of the
    // body kind it stands in for; every sixtieth is an ambulance, fire truck or police ute with its lights flashing
    let spKind = null;
    if (!isPolice && !isBoroTaxi && bodyType !== 'taxi') {
      if (i % 60 === 29) spKind = EO_EMERGENCY_MIX[Math.floor(i / 60) % EO_EMERGENCY_MIX.length];
      else if (i % 3 === 2) spKind = EO_CIVILIAN_MIX[specials++ % EO_CIVILIAN_MIX.length];
      if (spKind) bodyType = EO_TRAFFIC[spKind];
    }

    let col;
    let style;
    if (bodyType === 'taxi') {
      col = i % 3 === 0 ? taxiYellow : (i % 3 === 1 ? taxiWhite : taxiSilver);
      style = carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: i % 2 });
    } else if (isPolice) {
      col = policeWhite;
      style = carStyleCode({ livery: 1, metallic: 0, trim: 2, wheel: 3 });
      policeCounts[bodyType]++;
    } else if (isBoroTaxi) {
      col = boroGreen;
      style = carStyleCode({ livery: 2, metallic: 0, trim: 0, wheel: 0 });
    } else {
      const palette = fleetStyles[bodyType];
      ({ col, style } = palette[counts[bodyType] % palette.length]);
    }
    const typeSlot = counts[bodyType]++; // (its own instance slot in its body type's meshes, for good)

    const kind = CAR_KINDS[bodyType];
    // (an own model has its own length and width: a hatch queues closer than a box truck)
    const size = spKind ? eoSize(spKind) : null;
    const car = createVehicle(false, size ? size.len / 2 + 0.08 : kind.half, size ? size.halfWidth : kind.halfWidth, size ? size.axle : kind.axle, CAR_DRIVER, 10 + (i % 5) * 0.9);
    // paint as float32 values, so renderCar() can tell whether an instance slot's paint changes by comparing
    const paint = [Math.fround(col.r), Math.fround(col.g), Math.fround(col.b)];
    Object.assign(car, { spKind, isPolice, bodyType, typeSlot, ci: cars.length, paint, style, halfL: size ? size.len / 2 : kind.halfL, mass: kind.mass, engine: kind.engine });
    cars.push(car);
  }

  // Per body kind: the full model (with separately instanced spinning wheels near the camera) and, beyond
  // CAR_PROXY_DISTANCE, the ~250-triangle stand-in, plus the contact shadow's footprint (width, length, centre z).
  // Instance slots are handed out every frame to the cars the camera can see (or whose shadow it may see), see
  // renderCar(). Per-instance paint & lamp / livery state the car material reads: brake lights, left (+x) & right (-x)
  // turn signals, livery (1 = NYPD).
  const bodies = {};
  for (const kind of Object.keys(CAR_KINDS)) {
    const spec = BODY_SPECS[kind];
    const n = Math.max(1, counts[kind]);
    const mat = createLoftedCarMaterial(spec);
    const lodMesh = (g) => {
      g.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
      return new THREE.InstancedMesh(g, mat, n);
    };
    const halfWidth = Math.max(...spec.halfWidth.map((p) => p[1])) + spec.archFlare;
    bodies[kind] = {
      near: lodMesh(buildCarGeometry(spec, false)),
      far: lodMesh(buildCarProxyGeometry(spec)),
      shadow: [2 * halfWidth + 0.33, spec.zFront - spec.zRear + 0.55, (spec.zFront + spec.zRear) / 2]
    };
  }
  const bodyMeshes = Object.values(bodies).flatMap((b) => [b.near, b.far]);
  for (const m of bodyMeshes) m.userData.used = new Uint8Array(m.instanceMatrix.count);
  const cabins = createCarCabins({ parent: group, kinds: Object.keys(CAR_KINDS), max: QUALITY === 'low' ? 8 : 14 }); // (see-through windows near the camera)

  const carWheelLeftInst = new THREE.InstancedMesh(carWheelLeftGeo, carWheelMat, NUM_CARS * 2);
  const carWheelRightInst = new THREE.InstancedMesh(carWheelRightGeo, carWheelMat, NUM_CARS * 2);
  carWheelRightInst.userData.sharesPipelineWith = carWheelLeftInst;

  // 3D Collision Spark & Debris Particle Pool
  const MAX_SPARKS = 120;
  const sparkGeo = new THREE.BoxGeometry(0.038, 0.038, 0.26);
  const sparkMat = new THREE.MeshBasicNodeMaterial({ color: 0xffc438 });
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  const sparks = [];
  let sparkCursor = 0;
  for (let s = 0; s < MAX_SPARKS; s++) {
    sparks.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
  }
  function spawnCollisionSparks(x, y, z, nx, nz, impactSpeed) {
    const count = Math.min(24, Math.max(8, Math.floor(impactSpeed * 1.4)));
    const tx = -nz;
    const tz = nx;
    for (let k = 0; k < count; k++) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const spread = (Math.random() - 0.5) * 2.2;
      const outBoost = (0.3 + Math.random() * 0.9) * Math.min(14.0, impactSpeed * 0.65);
      const tanBoost = spread * Math.min(12.0, impactSpeed * 0.55);
      sp.x = x + (Math.random() - 0.5) * 0.35;
      sp.y = y + (Math.random() - 0.5) * 0.18;
      sp.z = z + (Math.random() - 0.5) * 0.35;
      sp.vx = nx * outBoost + tx * tanBoost;
      sp.vy = 2.4 + Math.random() * 5.4;
      sp.vz = nz * outBoost + tz * tanBoost;
      sp.maxLife = 0.28 + Math.random() * 0.24;
      sp.life = sp.maxLife;
    }
  }

  // NYPD roof light bars per police-capable body kind (sedan & Interceptor SUV have different roof heights)
  const lightbarMat = createLightbarMaterial();
  const policeLightbars = {
    sedan: new THREE.InstancedMesh(buildLightbarGeometry(BODY_SPECS.sedan), lightbarMat, Math.max(1, policeCounts.sedan)),
    suv: new THREE.InstancedMesh(buildLightbarGeometry(BODY_SPECS.suv), lightbarMat, Math.max(1, policeCounts.suv))
  };
  const policeLightbarMeshes = [policeLightbars.sedan, policeLightbars.suv];
  const carShadowInst = new THREE.InstancedMesh(unitPlane, contactShadowMat, NUM_CARS);
  carShadowInst.renderOrder = 998;
  carShadowInst.name = 'CarShadows';

  // Sun-shadow casters (Medium and up): the near-LOD bodies only. The far-LOD stand-ins (beyond CAR_PROXY_DISTANCE) and the
  // wheels (their shadow is lost under the body's) stay out of the shadow cascades; the contact blob under every car
  // (carShadowInst) is one draw call. ?fullcarshadows restores the old behaviour.
  const FULL_CAR_SHADOWS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fullcarshadows');
  for (const m of bodyMeshes) m.castShadow = m.receiveShadow = true;
  if (!FULL_CAR_SHADOWS) for (const b of Object.values(bodies)) b.far.castShadow = false;
  for (const m of policeLightbarMeshes) m.castShadow = true;
  carWheelLeftInst.castShadow = carWheelLeftInst.receiveShadow = FULL_CAR_SHADOWS || false;
  carWheelRightInst.castShadow = carWheelRightInst.receiveShadow = FULL_CAR_SHADOWS || false;
  carWheelLeftInst.receiveShadow = carWheelRightInst.receiveShadow = true;

  group.add(
    ...bodyMeshes,
    carWheelLeftInst,
    carWheelRightInst,
    sparkInst,
    ...policeLightbarMeshes
  );

  // =========================================================================
  // 2. CITY BUSES
  // =========================================================================
  const busBodyGeo = buildLoftedBusBodyGeometry();
  // Per-instance lamp & variant state the bus material and sign atlas read: brake, left (+x) & right (-x) turn, variant+1
  const busStates = new THREE.InstancedBufferAttribute(new Float32Array(NUM_BUSES * 4), 4);
  busBodyGeo.setAttribute('busState', busStates);
  // Destination signs above the windshield, by the front door & on the upper-right rear cap
  const busHeaderGeo = buildBusSignGeometry();
  busHeaderGeo.setAttribute('busState', busStates);

  const busBodyMat = createLoftedBusMaterial();
  const busDestTex = createBusDestinationTexture();
  const busDestMat = new THREE.MeshBasicNodeMaterial();
  {
    const { attribute, float, floor, max, mod, texture, uv, varying, vec2, vertexStage } = THREE.TSL;
    const state = attribute('busState', 'vec4');
    const vRow = varying(vertexStage(mod(floor(max(float(0.0), state.w.sub(1.0)).add(0.5)), 8.0)));
    const signUV = vec2(uv().x, uv().y.mul(0.095).add(0.015).add(float(7.0).sub(vRow).mul(0.125)));
    busDestMat.colorNode = texture(busDestTex, signUV).rgb.mul(1.25);
  }

  const busWheelMat = createBusWheelMaterial();
  const busBodyInst = new THREE.InstancedMesh(busBodyGeo, busBodyMat, NUM_BUSES);
  const busHeaderInst = new THREE.InstancedMesh(busHeaderGeo, busDestMat, NUM_BUSES);
  const BUS_CLEAN = new THREE.Color(1, 1, 1), BUS_CHAR = new THREE.Color(0.08, 0.07, 0.065);
  for (let i = 0; i < NUM_BUSES; i++) busBodyInst.setColorAt(i, BUS_CLEAN); // (there from the first compile)
  const busWheelLeftInst = new THREE.InstancedMesh(buildBusWheelGeo(-1), busWheelMat, NUM_BUSES * 2);
  const busWheelRightInst = new THREE.InstancedMesh(buildBusWheelGeo(1), busWheelMat, NUM_BUSES * 2);
  const busShadowInst = new THREE.InstancedMesh(unitPlane, contactShadowMat, NUM_BUSES);
  busShadowInst.renderOrder = 998;
  busShadowInst.name = 'BusShadows';

  busBodyInst.castShadow = busBodyInst.receiveShadow = true;
  busWheelLeftInst.castShadow = busWheelRightInst.castShadow = FULL_CAR_SHADOWS;
  busWheelLeftInst.receiveShadow = busWheelRightInst.receiveShadow = true;

  const buses = [];
  for (let i = 0; i < NUM_BUSES; i++) {
    const b = createVehicle(true, 6.1, 1.3, 3.6, BUS_DRIVER, 8 + (i % 3));
    Object.assign(b, { variant: i, halfL: 5.72, mass: 12000 });
    buses.push(b);
  }
  const vehicles = [...cars, ...buses];
  group.add(busBodyInst, busHeaderInst, busWheelLeftInst, busWheelRightInst);

  // =========================================================================
  // 3. PEDESTRIAN SYSTEM
  // =========================================================================
  const player = { active: false, entity: null, x: 0, z: 0, vx: 0, vz: 0, fx: 0, fz: 1,
    halfW: 0.86, halfL: 2.18 };
  const nearEdges = [];
  // The Hoddle Grid is kept to a lighter flow than the suburbs: its streets are narrow and the player drives them
  const inCbd = IS_MELBOURNE ? (x, z) => districtAt(x, z) === 'cbd' : () => false;
  // Light traffic: a quarter of the fleet at most is out at once (one or two cars to a street block, a bus now and
  // then), and only on the main roads: narrow streets and laneways stay empty.
  // (it was 22% of the fleet over the whole 390 m disc: two or three cars in sight in the grid, none in the suburbs)
  const MAX_CARS_OUT = Math.min(80, Math.max(16, Math.round(NUM_CARS * 0.75)));
  const MAX_BUSES_OUT = Math.min(2, NUM_BUSES);
  const MAX_PER_SEGMENT = 2; // (a driver at a junction favours a block without a car: one car to a block)
  // (the suburbs' roads are mostly single-lane collectors of half-width 4-6 m: only the narrowest ones (laneways, 2.4-2.6 m) are left out)
  const mainRoad = (e) => e.axis === 'ave' || e.lanes.length >= 2 || e.half >= 4;
  let carCap = MAX_CARS_OUT;
  const segmentLoad = (e) => {
    let n = 0;
    for (const l of e.occ) n += l.length;
    if (e.twin) for (const l of e.twin.occ) n += l.length;
    return n;
  };
  const nearBlocks = []; // one edge of each main-road block within DENSITY_RADIUS (spawn spots: one car to a block)
  const density = { stamp: 0, carBlocks: 0, pedBlocks: 0 }; // (shared with the pedestrians)
  let carsOut = 0;
  let busesOut = 0;
  const CBD_CARS = Math.max(12, Math.round(NUM_CARS * 0.8)); // at most this many vehicles in the grid at once
  let cbdCount = 0;
  const nearCum = []; // running total of lane metres over nearEdges: spawn points are drawn in proportion to road length
  const nearSignals = [];
  const pedestrianSystem = createPedestrianSystem(network, {
    player, nearEdges, nearSignals, mayCross, walkOn, visible, nearView, density
  });
  group.add(...pedestrianSystem.meshes);

  // Add vehicle contact shadows last + pre-allocated Clustered SpotLight / PointLight pools
  group.add(carShadowInst, busShadowInst);

  const HEADLIGHT_POOL_SIZE = 96;
  const POLICE_LIGHT_POOL_SIZE = 6;
  const MAX_LIGHT_DIST = 115;
  const MAX_LIGHT_DIST_SQ = MAX_LIGHT_DIST * MAX_LIGHT_DIST;

  const trafficLightsGroup = new THREE.Group();
  trafficLightsGroup.name = 'TrafficClusteredLights';
  group.add(trafficLightsGroup);

  const headlightPool = [];
  for (let i = 0; i < HEADLIGHT_POOL_SIZE; i++) {
    const spot = createVehicleHeadlight();
    spot.position.set(0, -1000, 0);
    spot.target.position.set(0, -1001, 0);
    trafficLightsGroup.add(spot, spot.target);
    headlightPool.push(spot);
  }

  const policeLightPool = [];
  for (let i = 0; i < POLICE_LIGHT_POOL_SIZE; i++) {
    const pt = new THREE.PointLight(0xff1828, 0, 12.0, 1.25);
    pt.position.set(0, -1000, 0);
    trafficLightsGroup.add(pt);
    policeLightPool.push(pt);
  }

  // Nothing shows until it has been placed
  const carInstances = [...bodyMeshes, carWheelLeftInst, carWheelRightInst, ...policeLightbarMeshes, carShadowInst];
  const busInstances = [busBodyInst, busHeaderInst, busWheelLeftInst, busWheelRightInst, busShadowInst];
  for (const inst of [...carInstances, ...busInstances, sparkInst]) {
    inst.frustumCulled = false;
    for (let i = 0; i < inst.count; i++) inst.setMatrixAt(i, zero);
  }

  scene.add(group);

  // =========================================================================
  // 4. WHO IS WHERE: LANE OCCUPANCY, INTERSECTIONS, VIEW, PLAYER
  // =========================================================================
  let clock = 0;
  let avePhase = 'green';
  let stPhase = 'red';
  let aveWalk = true;
  let stWalk = false;
  const phaseOf = (e) => (e.axisIndex === 0 ? avePhase : stPhase);
  let focusX = 0;
  let focusVX = 0; // how the focus (the camera) is moving, smoothed
  let focusVZ = 0;
  let focusSpeed = 0;
  let focusZ = 140;

  // Lane lists hold pooled { v, s } entries sorted by position s along the lane, rebuilt every frame
  const pool = [];
  let poolUsed = 0;
  const filled = [];
  function occupy(list, v, s) {
    let o = pool[poolUsed++];
    if (!o) pool.push((o = { v: null, s: 0 }));
    o.v = v;
    o.s = s;
    if (!list.length) filled.push(list);
    list.push(o);
    for (let k = list.length - 1; k > 0 && list[k - 1].s > s; k--) {
      list[k] = list[k - 1];
      list[k - 1] = o;
    }
  }

  // Half way through a lane change a vehicle still occupies the lane it is leaving (-1 left, 1 right)
  function straddle(v) {
    if (v.conn) return 0;
    if (v.dl > 0.5 && v.lane + 1 < v.edge.lanes.length) return 1;
    if (v.dl < -0.5 && v.lane > 0) return -1;
    return 0;
  }

  // A vehicle crossing an intersection, or committed to crossing it, holds it against crossing traffic and
  // pedestrians on the crosswalks it passes, and its place in the lane it heads for. The counters it raises are reset
  // next frame for just the nodes and edges touched (a few hundred out of thousands)
  const touchedNodes = [];
  const touchedEdges = [];
  const touchNode = (n) => {
    if (!n.touched) {
      n.touched = true;
      touchedNodes.push(n);
    }
    return n;
  };
  const touchEdge = (e) => {
    if (!e.touched) {
      e.touched = true;
      touchedEdges.push(e);
    }
    return e;
  };
  function claim(v) {
    if (v.claimed) return;
    v.claimed = true;
    const e = v.edge;
    const f = v.move.to;
    touchNode(e.to).box[e.axisIndex]++;
    if (!v.conn || v.cs < v.half + 2.5) e.to.crossing[e.inSide]++; // until its tail is past the crosswalk on its way in
    if (v.move.turn !== ACROSS) touchEdge(e).through++;
    if (!v.yielding) cross(v);
    occupy(f.occ[v.out], v, v.conn ? v.cs - v.conn.len : v.s - e.len - connector(e, v.lane, f, v.out).len);
  }

  // ...and, unless still waiting inside to turn left, the oncoming lanes and the crosswalk on its way out
  function cross(v) {
    const e = v.edge;
    if (v.move.turn === ACROSS) touchEdge(e).lefts++;
    touchNode(e.to).crossing[v.move.to.outSide]++;
    v.yielding = false;
  }

  function buildOccupancy() {
    for (const list of filled) list.length = 0;
    filled.length = 0;
    poolUsed = 0;
    for (const n of touchedNodes) {
      n.box.fill(0);
      n.crossing.fill(0);
      n.touched = false;
    }
    touchedNodes.length = 0;
    for (const e of touchedEdges) {
      e.through = e.lefts = 0;
      e.touched = false;
    }
    touchedEdges.length = 0;
    for (const v of vehicles) v.claimed = false;
    for (const v of vehicles) {
      const e = v.edge;
      if (!e) continue;
      if (!v.conn) {
        occupy(e.occ[v.lane], v, v.s);
        const side = straddle(v);
        if (side) occupy(e.occ[v.lane + side], v, v.s);
        if (v.commit === e.to) claim(v);
        if (v.s < v.half) touchNode(e.from).crossing[e.outSide]++; // its tail still over the crosswalk behind it
      } else {
        claim(v);
        occupy(e.occ[v.lane], v, e.len + v.cs); // until it is out of the intersection, still ahead of those behind it
      }
    }
  }

  // The camera's view, for drawing and protecting nearby spawn locations
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  let hasView = false;
  let camX = 0;
  let camY = 10;
  let camZ = 140;
  let camFwdX = 0;
  let camFwdZ = 1;
  function updateView(camera) {
    hasView = !!camera;
    if (!camera) return;
    camera.updateMatrixWorld();
    camX = camera.position.x;
    camY = camera.position.y;
    camZ = camera.position.z;
    const me = camera.matrixWorld.elements;
    camFwdX = -me[8];
    camFwdZ = -me[10];
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
  }
  // Could the camera see a sphere of radius r around ground point (x, z)? Side planes only: the near and far
  // planes depend on depth conventions, and the side planes alone already rule out everything behind the camera.
  function visible(x, z, r) {
    if (!hasView) return false;
    for (let k = 0; k < 4; k++) {
      const { normal, constant } = frustum.planes[k];
      if (normal.x * x + normal.y * (terrainHeight(x, z) + 1) + normal.z * z + constant < -r) return false;
    }
    return true;
  }

  function nearView(x, z, radius, distance) {
    return hasView && Math.hypot(x - camX, camY, z - camZ) < distance && visible(x, z, radius);
  }

  // Edges and signalized intersections around the focus, to place vehicles and pedestrians on
  let nearX = Infinity;
  let nearZ = Infinity;
  function refreshNear() {
    if (Math.hypot(focusX - nearX, focusZ - nearZ) < 40) return;
    nearX = focusX;
    nearZ = focusZ;
    nearEdges.length = 0;
    nearCum.length = 0;
    nearSignals.length = 0;
    nearBlocks.length = 0;
    let cum = 0, pedBlocks = 0;
    for (const e of edges) {
      const s = clamp((focusX - e.sx) * e.dx + (focusZ - e.sz) * e.dz, 0, e.len);
      const dx = e.sx + e.dx * s - focusX, dz = e.sz + e.dz * s - focusZ;
      if (dx * dx + dz * dz < NEAR_RADIUS * NEAR_RADIUS) {
        nearEdges.push(e);
        cum += (mainRoad(e) ? 1 : 0) * Math.min(e.len, 2 * NEAR_RADIUS) * e.lanes.length * (inCbd(e.sx + e.dx * e.len / 2, e.sz + e.dz * e.len / 2) ? 0.85 : 1);
        nearCum.push(cum);
        // a block counts once (its lower-numbered direction), if its middle is within the density disc
        if (e.len >= BLOCK_MIN && !(e.twin && e.twin.id < e.id)) {
          const mx = e.sx + e.dx * e.len / 2 - focusX, mz = e.sz + e.dz * e.len / 2 - focusZ;
          if (mx * mx + mz * mz < DENSITY_RADIUS * DENSITY_RADIUS) {
            pedBlocks++;
            if (mainRoad(e)) nearBlocks.push(e);
          }
        }
      }
    }
    for (const n of nodes) {
      const dx = n.x - focusX, dz = n.z - focusZ;
      if (n.signal && dx * dx + dz * dz < NEAR_RADIUS * NEAR_RADIUS) nearSignals.push(n);
    }
    // where the network is sparse (the suburbs' few joined roads) fewer cars are out: about one to 400 lane metres, so they
    // are never packed onto a handful of streets
    // one car to a block (Q.density: the frame-rate governor)
    carCap = clamp(nearBlocks.length * 2, 3, Math.max(3, Math.round(MAX_CARS_OUT * Q.density)));
    density.stamp++;
    density.carBlocks = nearBlocks.length;
    density.pedBlocks = pedBlocks;
  }

  // Where the player is relative to v: metres ahead, metres to the right, and how fast it moves v's way
  function relateToPlayer(v) {
    v.pAhead = Infinity;
    if (!player.active) return;
    const dx = player.x - v.x;
    const dz = player.z - v.z;
    if (Math.abs(dx) > LOOKAHEAD + 10 || Math.abs(dz) > LOOKAHEAD + 10) return;
    const fx = Math.sin(v.yaw);
    const fz = Math.cos(v.yaw);
    v.pAhead = dx * fx + dz * fz;
    v.pRight = dz * fx - dx * fz;
    v.pSpeed = Math.max(0, player.vx * fx + player.vz * fz);
  }

  // Gap to the player if it is ahead in the lane whose centre is `off` metres to the right of v (or to a tram there:
  // the trams aren't part of the traffic, so they're handed in each frame, setExternals())
  // Standing cars (blown up, stalled, left by someone: `parked`) aren't in the lane lists either: `standing`, gathered each frame.
  // gapSpeed / gapBox: how fast whatever sets the gap moves, and its box when it is one of these.
  let gapSpeed = 0, gapBox = null;
  const standing = [];
  function gatherStanding() {
    standing.length = 0;
    for (const v of vehicles) if (v.parked && !v.driven) standing.push({ x: v.x, z: v.z, yaw: v.yaw + (v.yawOffset || 0), halfL: v.halfL ?? v.half, halfW: v.halfWidth, speed: 0, still: true });
  }
  function playerGap(v, off) {
    let gap = Infinity;
    gapSpeed = v.pSpeed || 0; gapBox = null;
    if (v.pAhead >= 0 && v.pAhead <= LOOKAHEAD && Math.abs(v.pRight - off) <= v.halfWidth + player.halfW + 0.4) gap = v.pAhead - v.half - player.halfL;
    if (externals.length || standing.length) {
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      for (let i = 0; i < externals.length + standing.length; i++) {
        const o = i < externals.length ? externals[i] : standing[i - externals.length];
        const dx = o.x - v.x, dz = o.z - v.z;
        if (Math.abs(dx) > LOOKAHEAD + 10 || Math.abs(dz) > LOOKAHEAD + 10) continue;
        const ahead = dx * fx + dz * fz, right = dz * fx - dx * fz;
        // its length counts the way it lies to v (a tram across the street is wide to a car crossing its tracks)
        const ofx = Math.sin(o.yaw), ofz = Math.cos(o.yaw);
        const along = Math.abs(ofx * fx + ofz * fz), across = Math.sqrt(Math.max(0, 1 - along * along));
        const halfLen = o.halfL * along + o.halfW * across, halfWid = o.halfW * along + o.halfL * across;
        if (ahead + halfLen < 0 || ahead - halfLen > LOOKAHEAD) continue;
        if (Math.abs(right - off) > v.halfWidth + halfWid + 0.4) continue;
        // (touching it already, or in it: still something to stop for, as long as it is in front)
        let g = ahead - v.half - halfLen;
        if (g < 0.05) { if (ahead < v.half * 0.6) continue; g = 0.05; }
        if (g < gap) { gap = g; gapBox = o; gapSpeed = Math.max(0, (o.speed || 0) * (ofx * fx + ofz * fz)); }
      }
    }
    return gap;
  }
  let externals = [];
  function setExternals(list) { externals = list || []; }

  // =========================================================================
  // 5. DRIVING
  // =========================================================================
  // The lane nearest to `lane` that move m can be made from (m.out[i] is the lane lane i leads to, or -1)
  function nearestLane(m, lane) {
    let best = -1;
    for (let i = 0; i < m.out.length; i++) {
      if (m.out[i] >= 0 && (best < 0 || Math.abs(i - lane) < Math.abs(best - lane))) best = i;
    }
    return best;
  }

  // First vehicle ahead of position s in a lane list
  function ahead(list, s, v) {
    for (const o of list) if (o.s > s && o.v !== v) return o;
    return null;
  }

  // The front-most vehicle still approaching the end of a lane: not crossing at its end yet, though maybe still coming
  // out of the intersection at its start (at s < 0)
  function leadOf(list) {
    for (let k = list.length - 1; k >= 0; k--) if (!list[k].v.conn || list[k].s < 0) return list[k];
    return null;
  }

  // Intelligent Driver Model: acceleration on a free road, and the braking term for an obstacle `gap` metres
  // (bumper to bumper) ahead moving at `speed`
  const freeAcc = (v) => v.driver.a * (1 - (v.speed / v.v0) ** 4);
  function brake(v, gap, speed, s0 = v.driver.s0, T = v.driver.T) {
    const { a, b } = v.driver;
    const desired = s0 + Math.max(0, v.speed * T + (v.speed * (v.speed - speed)) / (2 * Math.sqrt(a * b)));
    return -a * (desired / Math.max(gap, 0.1)) ** 2;
  }
  // ...and for a line d metres ahead to stop s0 short of: no time gap to keep to a line
  const stopAt = (v, d, s0 = 1) => brake(v, d, 0, s0, 0);

  // Braking for the vehicle ahead of position s in a lane list; remembers the nearest one
  function follow(v, list, s) {
    const o = ahead(list, s, v);
    if (!o) return 0;
    const gap = o.s - o.v.half - s - v.half;
    if (gap > LOOKAHEAD) return 0;
    if (gap < v.gap) {
      v.gap = gap;
      v.leaderSpeed = o.v.speed;
    }
    return brake(v, gap, o.v.speed);
  }

  // Can v, d metres before a line, still stop at it braking no harder than its driver comfortably does?
  const canStopBefore = (v, d) => freeAcc(v) + stopAt(v, d) > -v.driver.b;

  // Braking for a red (or an amber with room to stop) at the end of edge f, `d` metres ahead
  function signalAhead(v, f, d) {
    if (v.isPolice || !f.to.signal || d > LOOKAHEAD) return 0;
    const phase = phaseOf(f);
    if (phase === 'green' || (phase === 'amber' && !canStopBefore(v, d))) return 0;
    return stopAt(v, d);
  }

  // Mostly straight on, sometimes a turn (buses keep to wide roads). Routes don't follow the camera;
  // distant vehicles are recycled instead. With `fromLane`, only moves the current lane allows.
  const weights = [];
  function chooseMove(v, fromLane) {
    const e = v.edge;
    let total = 0;
    for (let k = 0; k < e.moves.length; k++) {
      const m = e.moves[k];
      let w = m.turn === 'S' ? (v.bus ? 8 : 3) : 1;
      if (v.bus && m.turn !== 'S' && m.to.lanes.length < 2) w *= 0.05;
      // (drivers favour the emptier road, so cars fan out instead of piling down the same few streets)
      let load = 0;
      for (const l of m.to.occ) load += l.length;
      if (!mainRoad(m.to) || load >= MAX_PER_SEGMENT) w *= 0.02;
      w /= 1 + (load * 60) / (Math.max(m.to.len, 40) * m.to.lanes.length);
      if (fromLane) {
        if (m.out[v.lane] < 0) w = 0;
      } else if (Math.abs(nearestLane(m, v.lane) - v.lane) * 22 > e.len - v.s) {
        w *= 0.02; // too little road left to change lanes for it
      }
      weights[k] = w;
      total += w;
    }
    let r = Math.random() * total;
    let pick = null;
    for (let k = 0; k < e.moves.length; k++) {
      if (weights[k] <= 0) continue;
      pick = e.moves[k];
      r -= weights[k];
      if (r < 0) break;
    }
    // No move from this lane (a lane the road graph couldn't lead anywhere): take any move, changing lanes for it
    if (!pick && fromLane) return chooseMove(v, false);
    return pick || e.moves[0] || null;
  }

  // Could the vehicle of lane entry o, approaching the end of edge a, still stop easily before its line? Vehicles
  // already standing can; drivers who have been waiting a while accept any gap it can still stop for comfortably.
  function canStop(o, a, impatient) {
    const sp = o.v.speed;
    if (sp < 0.5) return true;
    const d = a.len - o.s - o.v.half;
    return impatient ? canStopBefore(o.v, d) : d > (sp * sp) / 5 + sp + 3;
  }

  // A left turn waits for oncoming traffic going straight or right (approach o); vehicles not on o yet haven't picked
  // their way on, and at a red, only police and those already committed to crossing still come. Waiting at the line, v
  // also takes turns with those waiting at theirs: whoever has waited longer goes first, if it has room to go.
  function yieldOncoming(o, impatient, v = null) {
    if (!o) return false;
    if (o.through > 0) return true;
    const red = o.to.signal && phaseOf(o) === 'red';
    for (const list of o.occ) {
      const lead = leadOf(list);
      if (!lead || (lead.v.edge === o && lead.v.move.turn === ACROSS)) continue;
      if (red && !lead.v.isPolice) continue;
      if (!canStop(lead, o, impatient)) return true;
      const u = lead.v;
      const j = u.edge === o ? u.move.out[u.lane] : -1;
      if (v && v.wait > 0 && u.wait > v.wait && j >= 0 && o.len - lead.s - u.half < 2 && room(u.move.to, j, u)) return true;
    }
    return false;
  }

  // How far along curve c, out of two-way edge e, v can pull forward before its front corner reaches the
  // oncoming lanes (left of the centre line): where it waits for a gap to turn left
  const corner = { x: 0, z: 0, dx: 0, dz: 1 };
  function yieldPoint(v, c, e) {
    let cs = 0;
    for (; cs < c.len; cs += 0.5) {
      curvePoint(c, cs + v.half, corner);
      const x = corner.x + corner.dz * v.halfWidth;
      const z = corner.z - corner.dx * v.halfWidth;
      if ((x - e.x0) * e.rx + (z - e.z0) * e.rz < 0.3) break;
    }
    return cs - 0.5;
  }

  // At unsignalized corners, give way to the main road. Police passing a non-green signal yield to approaching
  // cross traffic as well as vehicles already in the intersection, instead of treating the light as a clear road.
  function yieldToCrossTraffic(v, n) {
    for (const a of n.in) {
      if (n.signal ? a.axisIndex === v.edge.axisIndex : a.axisIndex !== 0) continue;
      for (const list of a.occ) {
        const lead = leadOf(list);
        if (lead && !canStop(lead, a, !n.signal && v.wait > 8)) return true;
      }
    }
    return false;
  }

  // Seconds v takes to cover dist metres from now, speeding up from rest if it has to
  const timeTo = (v, dist) => dist / Math.max(v.speed, Math.sqrt((v.driver.a * dist) / 2), 0.1);

  // Do people on crosswalk `side` have the WALK? Across the avenue with the cross street's traffic, across the street
  // with the avenue's.
  function walkOn(side) {
    return side >= 2 ? stWalk : aveWalk;
  }

  // May p step off the curb onto its crosswalk? On the WALK (early in the parallel traffic's green, so red for the
  // traffic arriving over it), once no vehicle is crossing it or committed to, and none is too close to stop
  function mayCross(p) {
    const n = p.node;
    if (!walkOn(p.side) || n.crossing[p.side] > 0) return false;
    const e = n.approach[p.side];
    if (!e) return true;
    for (const list of e.occ) {
      const lead = leadOf(list);
      if (lead && !canStop(lead, e, true)) return false;
    }
    return true;
  }

  // Will anyone on crosswalk `side` of n be within reach of the lane meeting it at `coord` between t0 and t1
  // seconds from now? Unless `onIt`, so is anyone waiting at the curb to step off, however far away: on the WALK, they
  // only wait for the vehicles already holding the crosswalk.
  function pedestrianOn(n, side, coord, t0, t1, onIt = false) {
    for (const p of n.walkers) {
      if (p.side !== side || (onIt && p.waiting)) continue;
      const toGo = (coord - p.coord) * p.dir; // metres p still has to walk to get there
      const avoiding = clock < p.avoidUntil;
      // Runners may enter a lane sooner, then slow or stop before clearing it.
      const fast = Math.max(p.speed, p.v, avoiding ? p.avoidSpeed : 0);
      const slow = Math.max(0.1, avoiding ? Math.min(p.speed, p.v, p.avoidSpeed) : p.speed);
      if (p.waiting || ((toGo + 2.6) / slow > t0 && (toGo - 2.6) / fast < t1)) return true;
    }
    return false;
  }

  // ...on the crosswalk v leaves the intersection over, while v, its front bumper d metres before it, passes? Once v
  // holds that crosswalk (it isn't waiting inside to turn), people at the curb wait for it.
  const pedsOut = (v, d) => d > 0 && pedestrianOn(v.edge.to, v.move.to.outSide, laneCoord(v.move.to, v.out), timeTo(v, d), timeTo(v, d + 3 + 2 * v.half), !v.yielding);

  // Must v, pulled into the intersection to turn, wait there: for people crossing its way out (`peds`) or, turning
  // left, for oncoming traffic?
  const holdsOn = (v, peds) => peds || (v.move.turn === ACROSS && yieldOncoming(v.edge.opposite, false));

  // Of two vehicles on the same road headed for the same lane, the one whose front is nearer the line goes first (by
  // the front: a bus waiting at the line goes before the cars that pull up beside it)
  const precedence = (u, s) => s + u.half;

  // Would there be room for v in lane j of edge f if everyone headed there queued bumper to bumper behind its far
  // stop line? (An empty lane always has room, however short.) Vehicles take turns for it: whoever has waited longer
  // to go there from another side, or goes first from v's own road, counts as already in.
  function room(f, j, v) {
    let free = f.len - 1;
    for (const o of f.occ[j]) if (o.v !== v && o.s - o.v.half < f.len) free -= 2 * o.v.half + o.v.driver.s0;
    for (const a of f.from.in) {
      for (const list of a.occ) {
        const o = leadOf(list);
        if (!o || o.v.claimed || !o.v.move || o.v.move.to !== f || o.v.move.out[o.v.lane] !== j) continue;
        if (a === v.edge ? precedence(o.v, o.s) > precedence(v, v.s) : o.v.wait > v.wait) free -= 2 * o.v.half + o.v.driver.s0;
      }
    }
    return free >= Math.min(2 * v.half + 0.5, f.len - 1);
  }

  // Would v, crossing into lane j of f to arrive at position vs, come alongside another vehicle headed there, cut in
  // ahead of one closing in on it, or close in on one ahead in a lane beside (which it doesn't follow)? Turning buses
  // swing wide, so where a bus turns, the lanes either side count too, and for one turning beside v from v's road, so
  // does how far apart they start turning (the outer one has further to go: side by side on f may be one behind the
  // other at the line, and the other way round).
  function alongside(f, j, v, vs, turn) {
    for (let k = Math.max(0, j - 1); k <= Math.min(f.lanes.length - 1, j + 1); k++) {
      for (const o of f.occ[k]) {
        const swing = turn && (v.bus || o.v.bus);
        if (o.v === v || (k !== j && !swing)) continue;
        let lo = o.s - vs; // how far ahead of v o is
        let hi = lo;
        if (swing && o.v.edge === v.edge) {
          const atLine = (o.v.conn ? v.edge.len + o.v.cs : o.v.s) - v.s;
          lo = Math.min(lo, atLine);
          hi = Math.max(hi, atLine);
        }
        const closing = hi < 0 ? o.v.speed - v.speed : lo > 0 && k !== j ? v.speed - o.v.speed : 0;
        const w = o.v.half + v.half + 1 + 2 * Math.max(0, closing);
        if (lo < w && hi > -w) return true;
      }
    }
    return false;
  }

  // Is a bus at the line in the lane on the outside of v's turn? A bus starting to turn swings its tail out over it.
  function besideTail(v) {
    const e = v.edge;
    const k = v.lane + (v.move.turn === 'R' ? -1 : 1);
    const o = v.move.turn !== 'S' && k >= 0 && k < e.lanes.length ? leadOf(e.occ[k]) : null;
    return !!o && o.v.bus && o.v !== v && e.len - o.s - o.v.half < 2;
  }

  // The lead of another of v's lanes that goes first into lane j of f or, turning where a bus is involved, into a lane
  // beside it (turning buses swing wide): v falls in behind it. As an entry { v, s } of f's lane: where it would be on
  // f now.
  const merger = { v: null, s: 0 };
  function mergingAhead(v, f, j) {
    const e = v.edge;
    merger.v = null;
    for (let i = 0; i < e.lanes.length; i++) {
      const o = i === v.lane ? null : leadOf(e.occ[i]);
      if (!o || o.v === v || o.v.claimed || o.v.move.to !== f || precedence(o.v, o.s) <= precedence(v, v.s)) continue;
      if (o.v.bus && besideTail(o.v)) continue; // it waits for the bus beside its tail
      const oj = o.v.move.out[o.v.lane];
      if (oj < 0 || (oj !== j && !(Math.abs(oj - j) === 1 && v.move.turn !== 'S' && (v.bus || o.v.bus)))) continue;
      const s = o.s - e.len - connector(e, o.v.lane, f, oj).len;
      if (!merger.v || s < merger.s) {
        merger.v = o.v;
        merger.s = s;
      }
    }
    return merger.v ? merger : null;
  }

  // May v, its front bumper d metres before the stop line, enter the intersection now? Sets the exit lane.
  // Once too close to stop, v is committed: it goes, and holds the intersection from then on.
  function mayEnter(v, d) {
    const e = v.edge;
    const n = e.to;
    const phase = n.signal ? phaseOf(e) : 'green';
    // Could it still stop? For a light that isn't green, also by crawling up to it, closer than it stops for lines
    const stoppable = canStopBefore(v, d) || (phase !== 'green' && v.speed * v.speed < 2 * v.driver.b * d);
    if (stoppable) v.commit = null; // could stop after all: decide afresh
    if (v.commit === n) return true;
    if (v.move.out[v.lane] < 0) {
      // missed the lane for the planned move: go wherever this lane goes instead
      if (d > 12) return false;
      v.move = chooseMove(v, true);
    }
    const m = v.move;
    const f = m.to;
    const j = m.out[v.lane];
    if (!(j >= 0 && j < f.lanes.length)) {
      if (!mayEnter.warned) {
        mayEnter.warned = true;
        console.warn('[traffic] lane leads nowhere', { lane: v.lane, lanes: e.lanes.length, out: m.out.slice(), moves: e.moves.length, x: Math.round(v.x), z: Math.round(v.z) });
      }
      return false;
    }
    if (!v.isPolice && (phase === 'red' || (phase === 'amber' && stoppable))) return false;
    if (boxBusy(n, e.axisIndex)) return false; // crossing traffic inside
    const lead = ahead(e.occ[v.lane], v.s, v);
    if (lead && lead.v.yielding) return false; // the vehicle ahead waits inside to turn: wait behind the line
    if (v.bus && besideTail(v)) return false; // its tail would swing out over that bus as it starts to turn
    // At a signal, the first in line to turn pulls into the intersection to wait there for the people crossing the
    // road it turns into (they walk on the same green): short of their crosswalk or, turning left across oncoming
    // traffic, short of the oncoming lanes until there is a gap. The light changing stops both for it at the latest.
    const c = connector(e, v.lane, f, j);
    const first = n.signal && (!v.isPolice || phase === 'green') && m.turn !== 'S' && !lead;
    const across = m.turn === ACROSS && !!e.opposite;
    const wait = first ? (across ? yieldPoint(v, c, e) : c.len - 3 - v.half) : -1; // < 0: no room inside to wait
    if (m.turn === ACROSS ? across && wait < 0 && yieldOncoming(e.opposite, v.wait > 8, v) : e.opposite && e.opposite.lefts > 0) return false;
    if ((n.signal ? v.isPolice && phase !== 'green' : e.axisIndex !== 0) && yieldToCrossTraffic(v, n)) return false;
    // nobody on the crosswalks while it passes over them, on the way in and on the way out, and a free place to
    // clear the intersection to, taking turns with lanes merging into it
    if (pedestrianOn(n, e.inSide, laneCoord(e, v.lane), 0, timeTo(v, d + 2.5 + 2 * v.half))) return false;
    if (wait < 0 && pedestrianOn(n, f.outSide, laneCoord(f, j), timeTo(v, d + c.len - 3), timeTo(v, d + c.len + 2 * v.half))) return false;
    const vs = v.s - e.len - c.len; // where on f it would be now
    if (!room(f, j, v) || alongside(f, j, v, vs, m.turn !== 'S') || mergingAhead(v, f, j)) return false;
    v.out = j;
    v.yielding = wait >= 0;
    v.yieldAt = wait;
    if (!stoppable) {
      v.commit = n;
      claim(v); // at once, so vehicles and pedestrians deciding later this frame know
    }
    return true;
  }

  // Overtake into an adjacent lane when it is clearly quicker (MOBIL), or work towards a lane the planned turn
  // can be made from; either only if neither v nor its new follower has to brake hard for it. Not while still
  // pulling out of an intersection or dodging the player, nor in the last 12 m before the next.
  function changeLanes(v) {
    const e = v.edge;
    if (v.conn || v.commit || clock < v.panicUntil) return;
    if (Math.abs(v.dl) > 0.5 || v.s < v.half || e.len - v.s - v.half < 12) return;
    let target = -1;
    if (v.move.out[v.lane] < 0) {
      const t = v.lane + Math.sign(nearestLane(v.move, v.lane) - v.lane);
      if (laneSafe(v, t, -4)) target = t;
    } else if (v.speed > 2) {
      let best = laneAcc(v, v.lane) + 0.6;
      for (let t = v.lane - 1; t <= v.lane + 1; t += 2) {
        if (t < 0 || t >= e.lanes.length || v.move.out[t] < 0 || !laneSafe(v, t, -3)) continue;
        const acc = laneAcc(v, t);
        if (acc > best) {
          best = acc;
          target = t;
        }
      }
    }
    if (target < 0) return;
    v.dl += e.lanes[v.lane] - e.lanes[target]; // same spot, now measured from the new lane's centre
    v.lane = target;
    v.trail = null;
  }

  // Can v move into lane t leaving itself and its new follower at least bSafe (negative) acceleration?
  function laneSafe(v, t, bSafe) {
    let lead = null;
    let back = null;
    for (const o of v.edge.occ[t]) {
      if (o.v === v) continue;
      if (o.s > v.s) {
        lead = o;
        break;
      }
      back = o;
    }
    if (lead) {
      const gap = lead.s - lead.v.half - v.s - v.half;
      if (gap < 1.5 || freeAcc(v) + brake(v, gap, lead.v.speed) < bSafe) return false;
    }
    if (back) {
      const f = back.v;
      const gap = v.s - v.half - back.s - f.half;
      if (gap < 1.5 || freeAcc(f) + brake(f, gap, v.speed) < bSafe) return false;
    }
    const off = v.edge.lanes[t] - v.edge.lanes[v.lane] - v.dl;
    const reach = v.half + player.halfL + 6;
    return !(Math.abs(v.pRight - off) < v.halfWidth + player.halfW + 0.4 && v.pAhead > -reach && v.pAhead < reach);
  }

  // Acceleration v would have in lane t behind the vehicle (or player) ahead there
  function laneAcc(v, t) {
    const o = ahead(v.edge.occ[t], v.s, v);
    let worst = o ? brake(v, o.s - o.v.half - v.s - v.half, o.v.speed) : 0;
    const pg = playerGap(v, v.edge.lanes[t] - v.edge.lanes[v.lane] - v.dl);
    if (pg < LOOKAHEAD) worst = Math.min(worst, brake(v, pg, gapSpeed));
    return freeAcc(v) + worst;
  }

  // Fastest v can take curve c at without exceeding the sideways acceleration its driver accepts
  const bendSpeed = (v, c) => Math.sqrt(v.driver.aLat / Math.max(c.curv, 1e-3));

  // IDM acceleration for vehicles ahead in the lane (and, through the intersection, in the lane it leads to),
  // the stop line while v may not go, a red beyond, the player, and slowing down for turns and give-way lines
  function accelerate(v) {
    const e = v.edge;
    let worst = 0;
    let cap = Infinity;
    v.gap = Infinity;
    if (!v.conn) {
      worst = follow(v, e.occ[v.lane], v.s);
      const side = straddle(v);
      if (side) worst = Math.min(worst, follow(v, e.occ[v.lane + side], v.s));
      const d = e.len - v.s - v.half;
      if (d < LOOKAHEAD) {
        const go = mayEnter(v, d);
        const f = v.move.to;
        const j = v.move.out[v.lane];
        const c = j < 0 ? null : connector(e, v.lane, f, j);
        const vs = c ? v.s - e.len - c.len : 0; // position on f, measured from its start
        if (!go) {
          worst = Math.min(worst, stopAt(v, d));
        } else {
          worst = Math.min(worst, follow(v, f.occ[j], vs), signalAhead(v, f, f.len - vs - v.half));
          // pulling in to wait inside: slow down for that spot already if it will have to wait there
          if (v.yielding && holdsOn(v, pedsOut(v, d + c.len - 3))) worst = Math.min(worst, stopAt(v, d + v.half + v.yieldAt, 0.5));
        }
        // easing off to fall in behind a vehicle from another lane merging ahead into the same lane (unless committed:
        // then the others wait for v)
        const o = c && !v.claimed && mergingAhead(v, f, j);
        if (o) worst = Math.min(worst, Math.max(-v.driver.b, brake(v, o.s - o.v.half - vs - v.half, o.v.speed)));
        let vt = c ? bendSpeed(v, c) : Infinity;
        const cautious = e.to.signal ? v.isPolice && phaseOf(e) !== 'green' : e.axisIndex !== 0;
        if (cautious) vt = Math.min(vt, 5);
        cap = Math.sqrt(vt * vt + 5 * Math.max(0, d));
      }
    } else {
      const f = v.move.to;
      const vs = v.cs - v.conn.len;
      worst = Math.min(follow(v, f.occ[v.out], vs), follow(v, e.occ[v.lane], e.len + v.cs), signalAhead(v, f, f.len - vs - v.half));
      // someone crossing the way out: wait for them inside the intersection, short of the 2.5 m crosswalk
      const d = v.conn.len - 3 - v.cs - v.half;
      const peds = pedsOut(v, d);
      if (v.yielding && v.cs < v.yieldAt && holdsOn(v, peds)) {
        worst = Math.min(worst, stopAt(v, v.yieldAt - v.cs, 0.5)); // waiting inside to turn
      } else {
        if (v.yielding) cross(v);
        if (peds) worst = Math.min(worst, stopAt(v, d, 0.5));
      }
      cap = bendSpeed(v, v.conn);
    }
    const pg = playerGap(v, v.around ? v.around - v.dl : 0);
    v.stoodBy = gapBox && gapBox.still && pg < 12 ? gapBox : null;
    if (v.around) cap = Math.min(cap, 4);
    if (pg > 0 && pg < LOOKAHEAD) { // (a player alongside, not yet clear ahead, isn't one to follow)
      // (well short of a standing car, with room to pull out round it)
      worst = Math.min(worst, gapBox?.still ? brake(v, pg, 0, STAND_OFF) : brake(v, pg, gapSpeed));
      if (pg < v.gap) {
        v.gap = pg;
        v.leaderSpeed = gapSpeed;
      }
    }
    const acc = Math.min(freeAcc(v) + worst, (cap - v.speed) * 2);
    v.acc = clamp(acc, -9, v.driver.a);
    // dodging the player: braking (as hard as it can, unless that would stop it before it has swerved out of the way),
    // or flooring it (unless it must brake for something ahead)
    if (clock < v.panicUntil) {
      if (v.panicAcc < 0) v.acc = Math.min(v.acc, v.evade ? -v.driver.b : -v.driver.bMax);
      else if (v.acc > -v.driver.b && v.speed < 1.5 * v.v0) v.acc = Math.max(v.acc, 1.5 * v.driver.a);
    }
  }

  // Dodging the player, as people do: late, and without second thoughts. A driver who sees the player about to hit it
  // (within AVOID_NOTICE seconds, both keeping on as they go) reacts only once that has lasted its reaction time, by
  // when it is almost too late. Then it commits to one manoeuvre: braking if the player would hit its front half (hard,
  // unless it swerves too: a car that stops can't get out of the way), flooring it if its rear half (braking would only
  // make that worse), and swerving to one side if the road is clear
  // there: away from the player (behind a player crossing its way, to the right if the player comes straight at it),
  // unless there is more room the other way.
  // It keeps that up for AVOID_HOLD seconds at least, and for as long as the player is still about to hit it.
  function react(v, dt) {
    const t = player.active && v.impactTime === 0 ? threatTime(v) : Infinity;
    if (v.impactTime > 0 || (v.panicUntil && clock >= v.panicUntil)) {
      v.evade = v.panicUntil = v.panicAcc = v.alarm = 0; // hit after all, or over
    }
    if (v.panicUntil) {
      if (t < AVOID_NOTICE) v.panicUntil = Math.max(v.panicUntil, clock + 0.5);
      return;
    }
    if (t >= AVOID_NOTICE) {
      v.alarm = 0;
      return;
    }
    v.alarm += dt;
    if (v.alarm < v.reaction) return;
    v.panicUntil = clock + AVOID_HOLD;
    v.panicAcc = threat.ahead < 0 ? 1 : -1;
    if (v.speed < 2) return;
    // where the player will be across v's way a moment after it would hit: v swerves away from there, or the other way
    // if there is more room on that side
    const later = threat.aside + threat.across * 0.5;
    const side = Math.abs(later) < 0.3 ? 1 : -Math.sign(later);
    const room = swerveRoom(v, side);
    const other = swerveRoom(v, -side);
    v.evade = other > room ? -side * other : side * room;
  }

  // Seconds until the player would hit v (with a little margin), both keeping on straight as they go; Infinity if not
  // within AVOID_NOTICE. Where it would hit goes in `threat`: the player's position ahead of v and to its right then,
  // and its speed across v's heading.
  const threat = { ahead: 0, aside: 0, across: 0 };
  function threatTime(v) {
    const dx = player.x - v.x;
    const dz = player.z - v.z;
    if (Math.abs(dx) > 90 || Math.abs(dz) > 90) return Infinity;
    const hx = Math.sin(v.yaw);
    const hz = Math.cos(v.yaw);
    const ahead = dx * hx + dz * hz;
    const aside = dz * hx - dx * hz;
    const along = player.vx * hx + player.vz * hz - v.speed;
    const across = player.vz * hx - player.vx * hz;
    // the player's half extents along and across v's heading, as it is turned
    const c = Math.abs(player.fx * hx + player.fz * hz);
    const s = Math.abs(player.fz * hx - player.fx * hz);
    const reachAhead = v.halfL + player.halfL * c + player.halfW * s + 0.3;
    const reachAside = v.halfWidth + player.halfL * s + player.halfW * c + 0.3;
    let enter = 0;
    let exit = AVOID_NOTICE;
    for (let k = 0; k < 2; k++) {
      const p = k ? aside : ahead;
      const m = k ? across : along;
      const r = k ? reachAside : reachAhead;
      if (Math.abs(m) < 1e-6) {
        if (Math.abs(p) >= r) return Infinity;
        continue;
      }
      const t0 = (-r - p) / m;
      const t1 = (r - p) / m;
      enter = Math.max(enter, Math.min(t0, t1));
      exit = Math.min(exit, Math.max(t0, t1));
    }
    if (enter >= exit) return Infinity;
    threat.ahead = ahead + along * enter;
    threat.aside = aside + across * enter;
    threat.across = across;
    return enter;
  }

  // How far right (side 1) or left (-1) of its lane centre v can swerve: well over, a little, or not at all, as far as
  // the road is clear beside it there and a little way ahead
  function swerveRoom(v, side) {
    const rx = -v.tz;
    const rz = v.tx;
    for (const r of [2.2, 1.2]) {
      const off = side * (r + v.halfWidth) - v.dl;
      let clear = true;
      for (const a of [0, v.half + v.speed * 0.6]) {
        if (!network.isRoadClear(v.x + rx * off + v.tx * a, v.z + rz * off + v.tz * a, 0.2)) clear = false;
      }
      if (clear) return r;
    }
    return 0;
  }

  // Round a standing car: a driver held up by one for a couple of seconds backs off if too close, then pulls out round it at a crawl,
  // on whichever side is clear (the road, and everybody on it, for 35 m ahead), and back into the lane once past
  const STAND_OFF = 6;
  function sideClear(v, target, box) {
    const rx = -v.tz, rz = v.tx, shift = target - v.dl;
    for (let a = 0; a <= 16; a += 4) if (!network.isRoadClear(v.x + rx * shift + v.tx * a, v.z + rz * shift + v.tz * a, 0.2)) return false;
    const hits = (o, hl, hw) => {
      const dx = o.x - v.x, dz = o.z - v.z, a = dx * v.tx + dz * v.tz, b = dx * rx + dz * rz;
      if (a < -v.half - hl - 4 || a > 35 + hl) return false;
      const c = Math.abs(Math.cos(o.yaw - Math.atan2(v.tx, v.tz))), q = Math.sqrt(Math.max(0, 1 - c * c));
      return Math.abs(b - shift) < v.halfWidth + hw * c + hl * q + 0.35;
    };
    for (const o of vehicles) if (o !== v && o.edge && !o.driven && hits(o, o.half, o.halfWidth)) return false;
    for (const o of standing) if (o !== box && hits(o, o.halfL, o.halfW)) return false;
    for (const o of externals) if (o !== box && !(box && o.key && o.key === box.key) && hits(o, o.halfL, o.halfW)) return false;
    return !(player.active && hits({ x: player.x, z: player.z, yaw: 0 }, player.halfL, player.halfW));
  }
  function goRound(v, dt) {
    if (v.conn || v.wreck) { v.around = 0; return; }
    if (v.around) {
      const o = v.aroundBox, a = (o.x - v.x) * v.tx + (o.z - v.z) * v.tz;
      v.aroundT += dt;
      if (a < -v.half - o.halfL - 0.8 || v.aroundT > 25) { v.around = 0; v.aroundBox = null; }
      return;
    }
    const o = v.stoodBy;
    if (!o || v.wait < 2 || v.bus) return;
    const rx = -v.tz, rz = v.tx, dx = o.x - v.x, dz = o.z - v.z, right = dx * rx + dz * rz, ahead = dx * v.tx + dz * v.tz;
    const c = Math.abs(Math.sin(o.yaw) * v.tx + Math.cos(o.yaw) * v.tz), q = Math.sqrt(Math.max(0, 1 - c * c));
    const need = v.halfWidth + o.halfW * c + o.halfL * q + 0.6, room = ahead - v.half - o.halfL * c - o.halfW * q;
    v.tryT = (v.tryT || 0) - dt;
    if (v.tryT > 0 && room >= STAND_OFF - 1) return;
    if (room < STAND_OFF - 1) { // too close to swing out: back up, if there's nobody behind
      const back = v.edge.occ[v.lane].some((k) => k.v !== v && k.s < v.s && v.s - v.half - k.s - k.v.half < 1.5);
      if (!back && v.s > v.half + 1) v.s -= 1.2 * dt;
      return;
    }
    v.tryT = 0.5;
    for (const side of right > 0 ? [-1, 1] : [1, -1]) {
      const target = v.dl + right + side * need;
      if (Math.abs(target) > 3.8 || !sideClear(v, target, o)) continue;
      v.around = target; v.aroundBox = o; v.aroundT = 0;
      return;
    }
  }

  // Front bumper at the stop line: cross if allowed, or if going too fast to stop; otherwise wait there
  function enter(v) {
    const e = v.edge;
    if (!mayEnter(v, 0)) {
      const j = v.move.out[v.lane];
      if (v.speed < 4 || j < 0) {
        v.s = e.len - v.half;
        v.speed = 0;
        return;
      }
      v.out = j;
      v.yielding = false;
    }
    v.cs = v.s - e.len;
    v.conn = connector(e, v.lane, v.move.to, v.out);
    claim(v); // at once, so vehicles deciding later this frame know
  }

  function leave(v) {
    v.s = v.cs - v.conn.len;
    v.edge = v.move.to;
    v.lane = v.out;
    v.trail = v.conn; // the rear axle is still on it
    v.conn = null;
    v.commit = null;
    v.move = chooseMove(v, false);
  }

  function drive(v, dt) {
    if (v.aside || v.yieldT > 0) {
      v.yieldT = Math.max(0, (v.yieldT || 0) - dt);
      const to = v.yieldT > 0 ? v.yieldTo : 0, a = v.aside || 0;
      v.aside = a + Math.max(-3 * dt, Math.min(3 * dt, to - a));
    }
    v.laneTimer -= dt;
    if (v.laneTimer <= 0) {
      v.laneTimer = 0.4 + Math.random() * 0.3;
      changeLanes(v);
    }
    accelerate(v);
    goRound(v, dt);
    if (v.flat) { // on the rim: down to a crawl, and after a while it gives up
      v.flatT += dt;
      v.acc = Math.min(v.acc, (v.flatT < 14 ? Math.max(1.5, 6 - v.flatT * 0.25) : 0) - v.speed);
      if (v.flatT > 14 && v.speed < 0.3 && !v.bus) v.givesUp = true; // (stalled once every car has moved: the others still see it in its lane)
    }
    // Give the driver a moment to recover after an impact before accelerating again.
    v.impactTime = Math.max(0, v.impactTime - dt);
    if (v.impactTime > 0) v.acc = Math.min(0, v.acc);
    if (v.wreck) { v.wreckT += dt; v.acc = v.speed > 0 ? -16 : 0; v.impactTime = Math.max(v.impactTime, 0.3); v.laneTimer = 9; }
    const speed = v.speed;
    v.speed = Math.max(0, v.speed + v.acc * dt);
    let ds = v.speed * (v.wreck ? 1 : Math.cos(v.nose)) * dt; // (along its path, heading off it as it may be)
    if (v.impactTime === 0 && ds > v.gap - 0.3) {
      // never into the vehicle ahead
      ds = Math.max(0, v.gap - 0.3);
      v.speed = Math.min(v.speed, v.leaderSpeed);
    }
    v.acc = Math.max(-9, (v.speed - speed) / dt); // as driven, for the body to pitch with: none standing still
    v.wait = v.speed < 0.5 ? v.wait + dt : 0;
    if (!v.conn) {
      v.s += ds;
      if (v.s + v.half >= v.edge.len) enter(v);
    } else {
      v.cs += ds;
      if (v.cs >= v.conn.len) leave(v);
    }
    steer(v, dt);
  }

  // The driver at the wheel. It steers for the bend in its path a moment ahead (on through the intersection ahead the
  // way it plans to cross it), to head along its path, and back onto it: onto its lane centre after lane changes and
  // knocks, or right of it by however far it swerves out of the player's way (Stanley steering). It turns the front
  // wheels no faster than a person does and no further than it is comfortable with (or, in a panic, than the tyres
  // grip). The car turns only as fast as its front wheels turn it, the tyres sliding at their grip; a knock's spin
  // turns it too, the tyres scrubbing that off. Heading off its path, it drifts across it.
  const bendA = { x: 0, z: 0, dx: 0, dz: 1 };
  const bendB = { x: 0, z: 0, dx: 0, dz: 1 };
  function steer(v, dt) {
    const panic = !!v.evade;
    const wheelbase = 2 * v.axle;
    const c = v.conn ? v.cs : v.s;
    // the bend a moment ahead, as the wheel takes a while to turn: its curvature (to the left) over 2 m
    const ahead = v.axle + 0.5 * v.speed;
    previewPoint(v, c + ahead, bendA);
    previewPoint(v, c + ahead + 2, bendB);
    let bend = Math.atan2(bendB.dx, bendB.dz) - Math.atan2(bendA.dx, bendA.dz);
    bend -= Math.round(bend / (Math.PI * 2)) * Math.PI * 2;
    // ...plus how far right of its path it heads, and how far right of where it should be it is (nose and dl - evade)
    const off = v.dl - (v.evade || 0) - (v.around || 0) - (v.pull || 0);
    const want = Math.atan((wheelbase * bend) / 2) + v.nose + Math.atan(((panic ? 3 : 1.2) * off) / (1 + v.speed));
    const lateral = panic ? v.driver.grip : 1.3 * v.driver.aLat; // the sideways acceleration it steers up to
    const most = Math.min(v.driver.lock, Math.atan((lateral * wheelbase) / Math.max(v.speed * v.speed, 1e-3)));
    const rate = v.driver.steerRate * (panic ? 2.5 : clamp(8 / Math.max(v.speed, 1), 1, 3)) * dt;
    v.delta += clamp(clamp(want, -most, most) - v.delta, -rate, rate);
    const slide = v.driver.grip / Math.max(v.speed, 0.1);
    v.yawRate = clamp((v.speed * Math.tan(v.delta)) / wheelbase, -slide, slide);
    if (v.wreck) v.yawRate = 0; // (spun out: no driver at the wheel until it is recycled)
    v.yaw += (v.yawRate + v.yawVel) * dt;
    v.yaw -= Math.round(v.yaw / (Math.PI * 2)) * Math.PI * 2;
    v.yawVel *= Math.exp(-(v.wreck ? 1.2 : 4) * dt);
    if (Math.abs(v.yawVel) < 1e-3) v.yawVel = 0;
    // across its path, heading off it (nose: how far right of its path it heads)
    let nose = Math.atan2(v.tx, v.tz) - v.yaw;
    nose -= Math.round(nose / (Math.PI * 2)) * Math.PI * 2;
    v.dlv = v.speed * Math.sin(nose);
    v.dl += v.dlv * dt;
  }

  // Point and direction c metres along v's path, as pathPoint, but on through the intersection ahead the way v plans
  // to cross it
  function previewPoint(v, c, out) {
    const e = v.edge;
    const j = v.conn || c <= e.len ? -1 : v.move.out[v.lane];
    if (!(j >= 0)) return pathPoint(v, c, out);
    const k = connector(e, v.lane, v.move.to, j);
    if (c - e.len <= k.len) return curvePoint(k, c - e.len, out);
    return lanePoint(v.move.to, j, c - e.len - k.len, out);
  }

  // Point and direction at distance c along v's path: its lane, the curve through the intersection, and the
  // lane after it (or, just out of an intersection, the curve it came along)
  function lanePoint(e, i, s, out) {
    out.x = e.sx + e.dx * s + e.rx * e.lanes[i];
    out.z = e.sz + e.dz * s + e.rz * e.lanes[i];
    out.dx = e.dx;
    out.dz = e.dz;
    return out;
  }
  function pathPoint(v, c, out) {
    const e = v.edge;
    if (v.conn) {
      if (c < 0) return lanePoint(e, v.lane, e.len + c, out);
      if (c > v.conn.len) return lanePoint(v.move.to, v.out, c - v.conn.len, out);
      return curvePoint(v.conn, c, out);
    }
    if (c < 0 && v.trail) return curvePoint(v.trail, v.trail.len + c, out);
    return lanePoint(e, v.lane, c, out);
  }

  // World position from where v is along its path (dl to the right of it), the path's direction there, and how far
  // right of it v heads (nose)
  const at = { x: 0, z: 0, dx: 0, dz: 0 };
  function locate(v) {
    pathPoint(v, v.conn ? v.cs : v.s, at);
    v.tx = at.dx;
    v.tz = at.dz;
    const side = v.dl + (v.aside || 0); // (aside: pulled over to let a driver in a hurry by, js/auto-drive.js)
    v.x = at.x - at.dz * side;
    v.z = at.z + at.dx * side;
    const nose = Math.atan2(at.dx, at.dz) - v.yaw;
    v.nose = nose - Math.round(nose / (Math.PI * 2)) * Math.PI * 2;
  }

  // Move v along and across its path by (dx, dz), as far as the road allows
  function shove(v, dx, dz) {
    if (!v.edge) { // off the lanes (parked, or knocked out of the traffic): it just slides, up to a wall
      const free = (x, z) => network.isOpen(x, z) || !network.isOpen(v.x, v.z);
      const x0 = v.x, z0 = v.z;
      if (free(v.x + dx, v.z)) v.x += dx; else v.vx = 0;
      if (free(v.x, v.z + dz)) v.z += dz; else v.vz = 0;
      if (v.y !== undefined) v.y += terrainHeight(v.x, v.z) - terrainHeight(x0, z0);
      return;
    }
    const along = dx * v.tx + dz * v.tz;
    if (v.conn) v.cs = clamp(v.cs + along, -v.half, v.conn.len - 0.01);
    else v.s = clamp(v.s + along, 0, v.edge.len - v.half);
    v.dl = clamp(v.dl + dz * v.tx - dx * v.tz, -2.5, 2.5);
    locate(v);
  }

  // Steering shown on the front wheels, turn signals, and body pitch & roll from acceleration & turning (the heading
  // itself is the driver's doing, see steer)
  function pose(v, dt) {
    v.steer = v.delta;

    const turn = v.move.turn;
    if (v.evade) v.blink = 0; // no time to signal a swerve
    else if (Math.abs(v.dl) > 0.3 && Math.abs(v.dlv) > 0.05) v.blink = v.dl > 0 ? -1 : 1;
    else if (turn !== 'S' && (v.conn || v.edge.len - v.s < 35)) v.blink = turn === 'R' ? 1 : -1;
    else v.blink = 0;

    v.pitchVel += ((-0.008 * v.acc - v.pitch) * 68.0 - v.pitchVel * 10.8) * dt;
    v.pitch = clamp(v.pitch + v.pitchVel * dt, -0.22, 0.22);
    v.rollVel += ((0.01 * v.speed * v.yawRate - v.roll) * 68.0 - v.rollVel * 10.8) * dt;
    v.roll = clamp(v.roll + v.rollVel * dt, -0.26, 0.26);
  }

  // Knock velocity from collisions carries v along and across its path, and dies down
  function knock(v, dt) {
    if (v.vx === 0 && v.vz === 0) return;
    shove(v, v.vx * dt, v.vz * dt);
    const damp = Math.exp(-(v.wreck ? 2.6 : 3.5) * dt);
    v.vx *= damp;
    v.vz *= damp;
    if (v.vx * v.vx + v.vz * v.vz < 1e-4) v.vx = v.vz = 0;
  }

  // The player's car knocked v out of the traffic: a loose body with no lane to hold it, free to slide out of the way. The
  // traffic goes round it (gatherStanding), and once it is out of sight it is moved on.
  function comeLoose(v) {
    v.edge = v.move = v.conn = v.trail = v.commit = null;
    v.claimed = v.yielding = false;
    v.around = v.evade = v.panicUntil = v.alarm = 0;
    v.parked = v.loose = true;
    v.hasDriver = true;
    v.looseT = 0;
    v.y = undefined;
  }

  // A standing car that was hit slides to a stop, turning
  function slide(v, dt) {
    v.prevX = v.x; v.prevZ = v.z;
    const h = v.yaw + v.yawOffset;
    v.vx += Math.sin(h) * v.speed; v.vz += Math.cos(h) * v.speed;
    v.speed = v.yawRate = v.acc = 0;
    if (v.loose) v.looseT += dt;
    v.impactTime = Math.max(0, v.impactTime - dt);
    const sp = Math.hypot(v.vx, v.vz);
    if (sp < 0.05 && Math.abs(v.yawVel) < 0.02) { v.vx = v.vz = v.yawVel = 0; } else {
      shove(v, v.vx * dt, v.vz * dt);
      // spun out by the player: a moment to be thrown clear of the bumper, then it stops hard and is left behind
      if (v.thrown > 0) v.thrown -= dt;
      if (v.runaway > 0) { // (no one steering: the way it goes swings round as it rolls)
        v.runaway -= dt; v.impactTime = Math.max(v.impactTime, 0.1);
        const k = v.turn * dt, c = Math.cos(k), s = Math.sin(k), vx = v.vx;
        v.vx = vx * c + v.vz * s; v.vz = v.vz * c - vx * s; v.yaw += k;
      }
      const keep = Math.max(0, 1 - ((v.runaway > 0 ? 1.8 : v.loose && !(v.thrown > 0) ? 19 : 5) * dt) / Math.max(sp, 1e-3));
      v.vx *= keep; v.vz *= keep;
      v.yaw += v.yawVel * dt;
      v.yawVel *= Math.exp(-2 * dt);
    }
    v.pitchVel += (-v.pitch * 68 - v.pitchVel * 10.8) * dt; v.pitch = clamp(v.pitch + v.pitchVel * dt, -0.22, 0.22);
    v.rollVel += (-v.roll * 68 - v.rollVel * 10.8) * dt; v.roll = clamp(v.roll + v.rollVel * dt, -0.26, 0.26);
  }

  const contactA = {}, contactB = {}, vehicleHit = {};
  const impacted = [];
  let collisionStep = 0;

  function readTrafficBody(v, body) {
    const heading = v.yaw + v.yawOffset;
    body.x = v.x; body.z = v.z;
    body.prevX = v.prevX; body.prevZ = v.prevZ;
    body.sin = Math.sin(heading); body.cos = Math.cos(heading);
    body.halfW = v.halfWidth;
    // Vehicles without their own collision size & mass count as sedans
    body.halfL = v.halfL ?? 2.18;
    body.mass = v.mass ?? 1600;
    body.vx = body.sin * v.speed + v.vx;
    body.vz = body.cos * v.speed + v.vz;
    body.angularVel = v.yawRate + v.yawVel;
  }

  function writeTrafficVelocity(v, body) {
    // Keep longitudinal momentum in the driving speed, so it does not disappear
    // with the short-lived tire slip. Traffic can be knocked backwards too.
    const hx = Math.sin(v.yaw + v.yawOffset);
    const hz = Math.cos(v.yaw + v.yawOffset);
    v.speed = Math.max(0, body.vx * hx + body.vz * hz);
    v.vx = body.vx - hx * v.speed;
    v.vz = body.vz - hz * v.speed;
    // the spin turns its heading (see steer)
    v.yawVel = body.angularVel - v.yawRate;
  }

  function impactSuspension(v, nx, nz, speed) {
    const along = nx * v.tx + nz * v.tz;
    const across = nx * v.tz - nz * v.tx;
    const kick = Math.min(10, speed);
    v.pitchVel += along * kick * 0.12;
    v.rollVel -= across * kick * 0.16;
    v.impactTime = Math.max(v.impactTime, 0.8);
  }

  function collideWithPlayer(v) {
    const pe = player.entity;
    const reach = v.half + player.halfL + player.halfW;
    const prevX = pe.prevX ?? pe.position.x, prevZ = pe.prevZ ?? pe.position.z;
    const dx = pe.position.x - prevX - v.x + v.prevX;
    const dz = pe.position.z - prevZ - v.z + v.prevZ;
    if (Math.abs(pe.position.x - v.x) > reach + Math.abs(dx)
      || Math.abs(pe.position.z - v.z) > reach + Math.abs(dz)) return;
    const a = contactA, b = contactB, hit = vehicleHit;
    const heading = pe.heading || 0;
    a.x = pe.position.x; a.z = pe.position.z;
    a.prevX = prevX; a.prevZ = prevZ;
    a.sin = Math.sin(heading); a.cos = Math.cos(heading);
    a.halfW = player.halfW; a.halfL = player.halfL;
    a.mass = pe.type === 'car' ? 1700 : pe.type === 'cyclist' ? 95 : 80;
    a.vx = a.sin * (pe.speed || 0) + (pe.vx || 0);
    a.vz = a.cos * (pe.speed || 0) + (pe.vz || 0);
    a.angularVel = pe.type === 'car' ? pe.angularVel || 0 : 0;
    readTrafficBody(v, b);
    if (!sweptVehicleContact(a, b, hit) && !vehicleContact(a, b, hit)) return;
    // Skyline Run style (resolveSkylineHit): a car hit by the player's car spins out and the player loses only a little speed
    const skyline = pe.type === 'car';
    if (skyline) {
      // slide it to the side it is on, unless there's a wall there
      const rx = -a.cos, rz = a.sin, on = (v.x - a.x) * rx + (v.z - a.z) * rz >= 0 ? 1 : -1;
      const room = (s) => network.isOpen(v.x + rx * s * 2.5, v.z + rz * s * 2.5);
      hit.side = room(on) || !room(-on) ? on : -on;
    }
    const speed = skyline ? resolveSkylineHit(a, b, hit) : resolveVehicleContact(a, b, hit);
    const pShare = skyline ? 0.2 : b.mass / (a.mass + b.mass);
    pe.position.x = hit.ax + hit.nx * hit.depth * pShare;
    pe.position.z = hit.az + hit.nz * hit.depth * pShare;
    shove(v, hit.bx - v.x - hit.nx * hit.depth * (1 - pShare), hit.bz - v.z - hit.nz * hit.depth * (1 - pShare));
    // A route boundary can prevent traffic taking its full share of the correction.
    const remainder = Math.max(0, hit.depth * (1 - pShare) + (v.x - hit.bx) * hit.nx + (v.z - hit.bz) * hit.nz);
    pe.position.x += hit.nx * remainder;
    pe.position.z += hit.nz * remainder;
    if (pe.mesh) pe.mesh.position.copy(pe.position);
    if (speed <= 0) return;

    writeTrafficVelocity(v, b);
    if (skyline && v.edge) {
      // a tap: the driver gathers themselves and drives on. A real hit, or leaning on it: it comes loose
      v.pushT = clock - (v.pushAt ?? -9) < 0.5 ? (v.pushT || 0) + clock - v.pushAt : 0;
      v.pushAt = clock;
      v.evade = v.panicUntil = 0;
      if (speed > 4) v.thrown = 0.28;
      if (v.bus) { v.wreck = 1; v.wreckT = 0; } else if (speed > 4 || v.pushT > 0.4) comeLoose(v);
    }
    pe.speed = a.vx * a.sin + a.vz * a.cos;
    if (pe.type === 'car') {
      pe.vx = a.vx - a.sin * pe.speed;
      pe.vz = a.vz - a.cos * pe.speed;
      pe.angularVel = a.angularVel;
      const kick = Math.min(12, hit.impulse / a.mass);
      pe.pitchVel += (hit.nx * a.sin + hit.nz * a.cos) * kick * 0.16;
      pe.rollVel -= (hit.nx * a.cos - hit.nz * a.sin) * kick * 0.2;
      pe.heaveVel += Math.min(0.7, kick * 0.06);
    }
    impactSuspension(v, -hit.nx, -hit.nz, hit.impulse / b.mass);
    if (pe.type !== 'person') reportCollision(pe, v, hit.x, 0.58, hit.z, hit.nx, hit.nz, speed);
    if (speed > 2.2) spawnCollisionSparks(hit.x, 0.58, hit.z, hit.nx, hit.nz, speed);
  }

  // Only disturbed traffic needs pair contacts. Newly struck cars join the same
  // queue, and each pair is visited once before any instance matrices are written.
  function collideTraffic() {
    collisionStep++;
    impacted.length = 0;
    for (const v of vehicles) {
      if ((v.edge || (v.parked && !v.driven)) && (v.impactTime > 0 || Math.abs(v.yawVel) > 0.05 || v.vx * v.vx + v.vz * v.vz > 0.04)) {
        v.contactStep = collisionStep;
        impacted.push(v);
      }
    }
    for (let i = 0; i < impacted.length; i++) {
      const v = impacted[i];
      for (const o of vehicles) {
        if (o === v || !(o.edge || (o.parked && !o.driven)) || o.contactDone === collisionStep) continue;
        const reach = v.half + o.half + 0.5;
        const dx = v.x - o.x, dz = v.z - o.z;
        if (Math.abs(dx) > reach + Math.abs(dx - v.prevX + o.prevX)
          || Math.abs(dz) > reach + Math.abs(dz - v.prevZ + o.prevZ)) continue;
        readTrafficBody(v, contactA);
        readTrafficBody(o, contactB);
        const hit = vehicleHit;
        if (!sweptVehicleContact(contactA, contactB, hit) && !vehicleContact(contactA, contactB, hit)) continue;
        const speed = resolveVehicleContact(contactA, contactB, hit);
        const share = contactB.mass / (contactA.mass + contactB.mass);
        shove(v, hit.ax - v.x + hit.nx * hit.depth * share, hit.az - v.z + hit.nz * hit.depth * share);
        shove(o, hit.bx - o.x - hit.nx * hit.depth * (1 - share), hit.bz - o.z - hit.nz * hit.depth * (1 - share));
        if (speed <= 0) continue;
        writeTrafficVelocity(v, contactA);
        writeTrafficVelocity(o, contactB);
        impactSuspension(v, hit.nx, hit.nz, hit.impulse / contactA.mass);
        impactSuspension(o, -hit.nx, -hit.nz, hit.impulse / contactB.mass);
        reportCollision(v, o, hit.x, 0.56, hit.z, hit.nx, hit.nz, speed);
        if (speed > 2.2) spawnCollisionSparks(hit.x, 0.56, hit.z, hit.nx, hit.nz, speed);
        if (o.contactStep !== collisionStep) {
          o.contactStep = collisionStep;
          impacted.push(o);
        }
      }
      // a knocked car against a tram, a police unit or a mission car (setExternals): those don't give way
      for (const o of externals) {
        const reach = v.half + o.halfL + o.halfW + 0.5;
        if (Math.abs(v.x - o.x) > reach + Math.abs(v.x - v.prevX) || Math.abs(v.z - o.z) > reach + Math.abs(v.z - v.prevZ)) continue;
        readTrafficBody(v, contactA);
        const b = contactB;
        b.x = b.prevX = o.x; b.z = b.prevZ = o.z;
        b.sin = Math.sin(o.yaw); b.cos = Math.cos(o.yaw);
        b.halfW = o.halfW; b.halfL = o.halfL; b.mass = 0;
        b.vx = b.sin * (o.speed || 0); b.vz = b.cos * (o.speed || 0); b.angularVel = 0;
        const hit = vehicleHit;
        if (!sweptVehicleContact(contactA, b, hit) && !vehicleContact(contactA, b, hit)) continue;
        const speed = resolveVehicleContact(contactA, b, hit);
        shove(v, hit.ax - v.x + hit.nx * hit.depth, hit.az - v.z + hit.nz * hit.depth);
        if (speed <= 0) continue;
        writeTrafficVelocity(v, contactA);
        impactSuspension(v, hit.nx, hit.nz, hit.impulse / contactA.mass);
        if (speed > 2.2) spawnCollisionSparks(hit.x, 0.56, hit.z, hit.nx, hit.nz, speed);
      }
      v.contactDone = collisionStep;
    }
  }

  // =========================================================================
  // 6. PLACING VEHICLES
  // =========================================================================
  // Room at s in a lane list: margin metres to the vehicles either side, and two seconds more for the one behind
  function laneClear(list, s, margin) {
    for (const o of list) if (Math.abs(o.s - s) < o.v.half + margin + (o.s < s ? 2 * o.v.speed : 0)) return false;
    return true;
  }

  function place(v, e, lane, s) {
    v.edge = e;
    v.lane = lane;
    v.s = s;
    v.conn = null;
    v.trail = null;
    v.commit = null;
    v.yielding = false;
    v.wait = 0;
    mend(v);
    v.speed = v.v0 * 0.5;
    v.acc = 0;
    v.impactTime = 0;
    v.wreck = 0; v.wreckT = 0;
    // a car back in the traffic is whole again (js/gameplay.js car health: a burnt-out hulk is blackened and hidden from the sp model)
    v.carGen = (v.carGen || 0) + 1;
    v.blast = null;
    if (v.burnt) { v.burnt = false; if (v.paint0) { v.paint = v.paint0; v.paint0 = null; } }
    v.dl = v.dlv = 0;
    v.evade = v.alarm = v.panicUntil = v.panicAcc = 0;
    v.around = 0; v.aroundBox = v.stoodBy = null;
    v.vx = v.vz = v.yawOffset = v.yawVel = v.pitch = v.pitchVel = v.roll = v.rollVel = 0;
    locate(v);
    v.prevX = v.x;
    v.prevZ = v.z;
    v.yaw = Math.atan2(v.tx, v.tz); // (placed heading down its lane)
    v.nose = v.yawRate = v.steer = v.delta = 0;
    v.move = chooseMove(v, false);
    occupy(e.occ[lane], v, s);
  }

  // --- Cars the player takes (js/gameplay.js) ----------------------------------------------------------------------
  // A taken car leaves the traffic and is drawn where the player's car physics puts it (`driven`); left behind, it
  // stays where it was left (`parked`) until the player is far away, then rejoins the traffic elsewhere.
  function nearestCar(x, z, r) {
    let best = null, bd = r;
    for (const v of cars) {
      if (v.driven || !(v.edge || v.parked)) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  function takeCar(v) {
    v.edge = null;
    v.move = null;
    v.conn = null;
    v.trail = null;
    v.commit = null;
    v.claimed = false;
    v.speed = 0;
    v.driven = true;
    v.loose = false;
    v.parked = false;
    v.hits = 0;
    mend(v);
  }
  function parkCar(v) {
    v.driven = false;
    v.parked = true;
    v.speed = 0;
    v.acc = 0;
  }
  // ---- what a bullet does to who is in it and what it runs on (js/gameplay.js) -------------------------------------
  // flat: bits of burst tyres (0 front right, 1 front left, 2 rear right, 3 rear left); slumped: the driver is shot;
  // sat: stopped with somebody still in the seat; mateDown / mateGone: the passenger
  function mend(v) { if (v.bus) { v.burnt = false; v.shotDmg = v.fled = 0; } v.flat = v.flatT = v.runaway = v.turn = v.pull = 0; v.slumped = v.sat = v.mateDown = v.mateGone = false; }
  /** The driver is shot: nobody at the wheel, it veers and rolls to a stop (a bus runs on a way, then stands) */
  function driverShot(v) {
    if (v.slumped) return;
    v.slumped = v.sat = true;
    const turn = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3);
    if (v.bus) { v.wreck = 1; v.wreckT = 0; v.yawVel += turn * 0.5; return; }
    if (v.edge) { v.speed = v.speed > 1 ? Math.max(v.speed, 5) : 0; comeLoose(v); }
    v.hasDriver = false;
    v.runaway = 4; v.turn = turn; v.impactTime = 4;
  }
  /** Tyre `wheel` bursts: it sits down on that corner, slows, pulls that way and stops after a while */
  function blowTyre(v, wheel) {
    if (v.flat & (1 << wheel)) return false;
    v.flat |= 1 << wheel;
    v.flatT ||= 1e-3;
    v.pull = wheel & 1 ? -0.55 : 0.55;
    v.rollVel += wheel & 1 ? -0.5 : 0.5;
    return true;
  }
  /** Stop it where it is (its driver, if any, still in the seat) */
  function stall(v) {
    if (!v.edge) return;
    v.sat = true;
    if (v.bus) { v.wreck = 1; v.wreckT = 0; return; }
    v.edge = v.move = v.conn = v.trail = v.commit = null;
    v.parked = true; v.speed = v.acc = 0; v.y = undefined;
  }

  // A shot traffic car: its driver floors it to get away; enough hits and it stalls where it is
  function shootCar(v) {
    v.hits = (v.hits || 0) + 1;
    v.panicUntil = clock + 6;
    v.panicAcc = 3.5;
    if (v.hits >= 8 && v.edge) {
      v.edge = v.move = v.conn = v.trail = v.commit = null; // (all of it: it may be half way round a corner)
      v.claimed = v.yielding = false;
      v.parked = true;
      v.speed = 0;
      v.acc = 0;
    }
  }

  // A car out of the player's sight that has stood a while with others bunched around it (a queue or jam nobody
  // is looking at), or has stood half a minute alone: it is moved on to where the roads are empty.
  function stuckAway(v) {
    if (v.wait < 8 || v.driven || !v.edge || visible(v.x, v.z, v.half + 4)) return false;
    if (v.wait > 30) return true;
    if (v.wait < 12) return false;
    let near = 0;
    for (const o of vehicles) {
      if (o === v || !o.edge) continue;
      const ex = o.x - v.x, ez = o.z - v.z;
      if (ex * ex + ez * ez < 400 && ++near >= 2) return true;
    }
    return false;
  }

  // Put v in a free lane around the focus. Normal replenishment protects the near view; teleports can fill it.
  // The spot is drawn in proportion to lane length (not per road piece), and of several candidates the one farthest from
  // every other vehicle wins, so cars end up evenly spaced over all the roads around, with none spawning in a bunch.
  const SPAWN_GAP = 18; // least distance to any other vehicle at spawn
  const SPAWN_LANE_GAP = 28; // least gap to the car ahead or behind in the same lane (about 30 m bumper to bumper)
  const SPAWN_EVERY = 0.5; // seconds between two spawns: cars never appear together
  let lastSpawnAt = -99, trafficClock = 0, jumping = false;
  function spawnVehicle(v, rMin, rMax, protectView) {
    const total = nearCum.length ? nearCum[nearCum.length - 1] : 0;
    if (total <= 0) return false;
    if (v.bus ? busesOut >= MAX_BUSES_OUT : carsOut >= carCap) return false;
    if (!jumping && trafficClock - lastSpawnAt < SPAWN_EVERY) return false;
    let best = null, bestScore = SPAWN_GAP, be = null, bl = 0, bs = 0;
    for (let attempt = 0; attempt < 16; attempt++) {
      // one car to a block: a block is drawn evenly from the main-road blocks around (either direction), not by length
      let e;
      if (nearBlocks.length) {
        e = nearBlocks[Math.floor(Math.random() * nearBlocks.length)];
        if (e.twin && Math.random() < 0.5) e = e.twin;
      } else {
        const pick = Math.random() * total;
        let lo = 0, hi = nearCum.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (nearCum[mid] < pick) lo = mid + 1; else hi = mid;
        }
        e = nearEdges[lo];
      }
      if (!e || (v.bus && e.axis !== 'ave') || e.len < 2 * v.half + 10) continue;
      const lane = Math.floor(Math.random() * e.lanes.length);
      const along = (focusX - e.sx) * e.dx + (focusZ - e.sz) * e.dz;
      const minS = Math.max(v.half + 5, along - rMax);
      const maxS = Math.min(e.len - v.half - 5, along + rMax);
      if (minS > maxS) continue;
      const s = minS + Math.random() * (maxS - minS);
      const x = e.sx + e.dx * s + e.rx * e.lanes[lane];
      const z = e.sz + e.dz * s + e.rz * e.lanes[lane];
      const d = Math.hypot(x - focusX, z - focusZ);
      if (d < rMin || d > rMax || (protectView && nearView(x, z, v.half + 4, VEHICLE_SPAWN_DISTANCE))) continue;
      if (player.active && Math.hypot(x - player.x, z - player.z) < 25) continue;
      // moving fast, the streets ahead are the ones about to be seen: fewer cars are put behind
      if (focusSpeed > 8 && ((x - focusX) * focusVX + (z - focusZ) * focusVZ) < 0 && Math.random() < Math.min(0.85, focusSpeed / 40)) continue;
      if (!laneClear(e.occ[lane], s, v.half + SPAWN_LANE_GAP)) continue;
      if (cbdCount >= CBD_CARS && inCbd(x, z)) continue;
      if (!mainRoad(e) || segmentLoad(e) >= MAX_PER_SEGMENT) continue; // (a block that has its cars)
      // distance to the nearest other vehicle in any lane or street: the farther the better
      let nn = 1e9;
      for (const o of vehicles) {
        if (o === v || !(o.edge || o.parked)) continue;
        const ex = o.x - x, ez = o.z - z;
        const q = ex * ex + ez * ez;
        if (q < nn) nn = q;
      }
      nn = Math.sqrt(nn);
      if (nn > bestScore) {
        bestScore = nn; be = e; bl = lane; bs = s; best = true;
      }
    }
    if (!best) return false;
    place(v, be, bl, bs);
    lastSpawnAt = trafficClock;
    if (v.bus) busesOut++; else carsOut++;
    if (inCbd(v.x, v.z)) cbdCount++;
    return true;
  }

  // =========================================================================
  // 7. RENDERING
  // =========================================================================
  // Beyond CAR_PROXY_DISTANCE, cars use the ~250-triangle stand-in with built-in wheels instead of the full lofted
  // body + 4 separate wheel instances; vehicles outside the view frustum (with a margin for cast shadows and headlight
  // cones) are skipped altogether.
  const CAR_PROXY_DISTANCE = 90;
  const dirtyPaint = new Set();
  const dirtyState = new Set();
  let dirtyWheelStyles = false;
  const litVehicles = [];
  let litVehicleCount = 0;
  let wheelCars = 0;
  let visibleCars = 0; // (the contact shadows' instance count: the highest drawn car's slot + 1)
  const shadowUsed = new Uint8Array(NUM_CARS + 1);
  // slots below the count that nothing was drawn in this frame: zero scale where they last stood
  const hideUnused = (inst, used, n) => {
    const a = inst.instanceMatrix.array;
    for (let k = 0; k < n; k++) {
      if (used[k]) { used[k] = 0; continue; }
      const o = k * 16;
      for (let j = 0; j < 12; j++) a[o + j] = 0;
      a[o + 15] = 1;
    }
  };
  const policeDrawn = { sedan: 0, suv: 0 };
  let visibleBuses = 0;
  let updates = 0;

  function flagRange(attr, n) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
  }

  // 3D spinning alloy wheels & tires (left & right, front & rear), exact 1:1 ground rolling, steering front wheels.
  // The wheel geometry is modelled at baseRadius (the sedan's 0.35 m car wheel), scaled to the vehicle's radius
  // (v.gy: the ground under the vehicle, set when its body is placed; v.slope: its pitch on the hill)
  function placeWheels(v, i, rotY, roll, radius, halfTrack, halfBase, leftInst, rightInst, baseRadius = 0.35) {
    const sinY = Math.sin(rotY);
    const cosY = Math.cos(rotY);
    const sp = Math.sin(v.slope || 0);
    const scale = radius / baseRadius;
    dummy.scale.set(scale, scale, scale);
    for (let w = 0; w < 2; w++) {
      const wz = w === 0 ? halfBase : -halfBase;
      dummy.rotation.set(v.wheelSpin + w * 0.55, rotY + (w === 0 ? v.steer : 0), roll, 'YXZ');
      const flat = (v.flat || 0) >> (w * 2);
      dummy.position.set(v.x - halfTrack * cosY + wz * sinY, radius + v.gy - wz * sp - (flat & 1 ? 0.11 : 0), v.z + halfTrack * sinY + wz * cosY);
      dummy.updateMatrix();
      leftInst.setMatrixAt(i * 2 + w, dummy.matrix);

      dummy.position.set(v.x + halfTrack * cosY + wz * sinY, radius + v.gy - wz * sp - (flat & 2 ? 0.11 : 0), v.z - halfTrack * sinY + wz * cosY);
      dummy.updateMatrix();
      rightInst.setMatrixAt(i * 2 + w, dummy.matrix);
    }
  }

  // The same for a car with its own axles (js/eo-cars.js), or one kicked or blown into the air: there the wheels go with the body
  const wheelM = new THREE.Matrix4(), bodyM = new THREE.Matrix4(), wheelE = new THREE.Euler(0, 0, 0, 'YXZ'), wheelQ = new THREE.Quaternion(), wheelP = new THREE.Vector3(), wheelS = new THREE.Vector3(), WHEEL_IDS = [['FL', 0, 1], ['RL', 1, 1], ['FR', 0, -1], ['RR', 1, -1]];
  function wheelsOnBody(c, i, own, spec, rotY, flung) {
    bodyM.compose(wheelP.set(c.x, c.gy, c.z), wheelQ.setFromEuler(wheelE.set((flung ? c.pitch : 0) + c.slope, rotY, flung ? c.roll + (c.tumble || 0) : 0)), wheelS.set(1, 1, 1));
    for (const [id, w, side] of WHEEL_IDS) {
      const o = own ? own[id] : null, r = o ? o.r : spec.wheelRadius;
      wheelQ.setFromEuler(wheelE.set(c.wheelSpin + w * 0.55, w ? 0 : c.steer || 0, 0));
      wheelM.compose(o ? wheelP.set(o.x, o.y, o.z) : wheelP.set(side * spec.wheelX, r, w ? -spec.wheelZ : spec.wheelZ), wheelQ, wheelS.setScalar(r / 0.35));
      (side > 0 ? carWheelRightInst : carWheelLeftInst).setMatrixAt(i * 2 + w, wheelM.premultiply(bodyM));
    }
  }

  // Lamp state for the car & bus materials: brake lights while slowing down or standing, the turn signal on the side
  // v is heading for (left = +x)
  function writeLampState(v, array, o) {
    const blinkOn = v.blink !== 0 && (clock + v.blinkPhase) % 0.8 <= 0.4;
    array[o] = v.acc < -0.8 || v.speed < 0.3 ? 1 : 0;
    array[o + 1] = blinkOn && v.blink < 0 ? 1 : 0;
    array[o + 2] = blinkOn && v.blink > 0 ? 1 : 0;
  }

  // The ground under a vehicle and its pitch on the slope (js/terrain.js). The player's own car (driven) and cars it has
  // left carry the absolute height they had; every other vehicle rides the terrain.
  function seat(v, rotY, length) {
    const own = (v.driven || v.parked) && v.y !== undefined;
    v.gy = (own ? v.y : terrainHeight(v.x, v.z)) + (v.air || 0); // (air, tumble: a kicked car, js/kangaroo-player.js)
    const sx = Math.sin(rotY) * length * 0.5, sz = Math.cos(rotY) * length * 0.5;
    v.slope = v.driven ? 0 : -Math.atan2(terrainHeight(v.x + sx, v.z + sz) - terrainHeight(v.x - sx, v.z - sz), length);
    if (!own && !v.driven) v.gy = (terrainHeight(v.x + sx, v.z + sz) + terrainHeight(v.x - sx, v.z - sz)) / 2 + (v.air || 0);
  }

  // a burnt-out car: the whole model in matt char, glass, lamps, rims and all (and back again when it is recycled)
  const charMat = charMaterial();
  function char(sp, on) {
    sp.charred = on;
    sp.root.traverse((o) => { if (!isBody(o)) return; if (on) { o.userData.mat0 = o.material; o.material = charMat; } else if (o.userData.mat0) o.material = o.userData.mat0; });
    if (on) blowWheels(sp.root); else putWheelsBack(sp.root);
  }
  // (the cars drawn as instances can't change material one by one: burnt out, one is shown as a charred copy of a model that can)
  function burntShell() {
    const from = cars.find((c) => c.sp && !/bus|truck/i.test(c.spKind || ''));
    if (!from) return null;
    const root = from.sp.root.clone(true);
    root.traverse((o) => { if (isBody(o)) o.material = charMat; });
    putWheelsBack(root); blowWheels(root);
    root.rotation.order = 'YXZ';
    group.add(root);
    return { root };
  }
  function renderCar(c) {
    if (c.sceneHidden) { if (c.sp) c.sp.root.visible = false; return; } // (kept out of a filmed scene's picture: js/story/clear-set.js)
    const rotY = c.yaw + c.yawOffset;
    const sinY = Math.sin(rotY);
    const cosY = Math.cos(rotY);
    const spec = BODY_SPECS[c.bodyType];
    const forwardDist = (c.x - c.prevX) * sinY + (c.z - c.prevZ) * cosY;
    const rawStep = forwardDist / spec.wheelRadius;
    c.wheelSpin = (c.wheelSpin + Math.sign(rawStep) * Math.min(Math.abs(rawStep), 0.48)) % (Math.PI * 2);
    // A car out of view is still placed (off screen the GPU clips it): every active car keeps its instance slot from
    // frame to frame. Handing out slots to the visible cars only moved every car after one that left the view into
    // another slot, and the High preset's TRAA pairs each slot with last frame's matrix in that slot (three's
    // InstanceNode motion vectors): those cars got another car's motion for a frame and flickered.
    const seen = !hasView || visible(c.x, c.z, 18);

    seat(c, rotY, 4.2);
    const near = Math.hypot(c.x - focusX, c.z - focusZ) < CAR_PROXY_DISTANCE;
    const bodyInst = near ? bodies[c.bodyType].near : bodies[c.bodyType].far;
    // Each car keeps one slot in its type's near and far meshes (the other mesh's slot is hidden in place): handing out
    // slots in turn moved every later car into another slot whenever one crossed the near/far distance, and TRAA pairs
    // a slot with last frame's matrix in that slot, so those cars flickered for a frame (as the trams and building
    // details did)
    const slot = c.typeSlot;
    // a car of Earth Online's models close to the camera is drawn as that model (its instance slot is left to be hidden)
    if (c.burnt && !c.sp && !c.hulk) c.hulk = burntShell();
    if (c.hulk && !c.burnt) { c.hulk.root.removeFromParent(); c.hulk = null; }
    const glb = near ? (c.sp || c.hulk)?.root || null : null;
    if (c.hulk) c.hulk.root.visible = !!glb && seen;
    if (c.sp && !!c.sp.charred !== !!c.burnt) char(c.sp, !!c.burnt);
    if (c.sp) c.sp.root.visible = !!glb && seen;
    if (!glb) bodyInst.userData.used[slot] = 1;
    if (bodyInst.count <= slot) bodyInst.count = slot + 1;
    if (glb) {
      glb.position.set(c.x, c.gy, c.z);
      glb.rotation.set(c.pitch + c.slope, rotY, c.roll + (c.tumble || 0), 'YXZ');
      if (c.blast) c.blast.pose(glb); // (blown up: js/car-wreck.js)
      const w = c.sp ? c.sp.wheels : {};
      for (const k of ['wheel-front-left', 'wheel-front-right']) if (w[k]) { w[k].rotation.x = c.wheelSpin; w[k].rotation.y = c.steer || 0; }
      for (const k of ['wheel-back-left', 'wheel-back-right']) if (w[k]) w[k].rotation.x = c.wheelSpin;
    }

    // (the player's car, or one it left, may stand up on a footpath)
    dummy.position.set(c.x, c.gy, c.z);
    dummy.rotation.set(c.pitch + c.slope, rotY, c.roll + (c.tumble || 0), 'YXZ');
    dummy.scale.set(1, 1, 1);
    if (c.flat) { // (down on the burst corner)
      const f = c.flat, side = ((f & 10) ? 1 : 0) - ((f & 5) ? 1 : 0), end = ((f & 3) ? 1 : 0) - ((f & 12) ? 1 : 0);
      dummy.position.y -= 0.045; dummy.rotation.x += end * 0.025; dummy.rotation.z -= side * 0.055;
      if (glb) { glb.position.y -= 0.045; glb.rotation.x += end * 0.025; glb.rotation.z -= side * 0.055; }
    }
    if (c.blast) c.blast.pose(dummy);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(slot, dummy.matrix);
    // near the camera: windows to look through, a cabin and the people in it (js/car-cabins.js); nobody in a parked car
    let cut = 0;
    if (near && seen && hasView && !c.burnt) {
      const people = c.parked && !c.driven && !c.sat ? 0 : c.ci % 3 === 1 && !c.mateGone ? 2 : 1;
      if (!glb) cut = cabins.add(c.bodyType, c.isPolice && !c.driven ? -1 - c.ci : c.ci, dummy.matrix, dummy.position, people, c.slumped, c.mateDown) ? 2 : 0;
      else if (people && c.sp?.seat) cabins.sit(c.ci, dummy.matrix, dummy.position, c.sp.seat);
    }
    if (c.isPolice) {
      const lb = policeLightbars[c.bodyType];
      if (lb) lb.setMatrixAt(policeDrawn[c.bodyType]++, dummy.matrix);
    }

    const attrs = bodyInst.geometry.attributes;
    const paint = attrs.paintColor.array;
    const o3 = slot * 3;
    if (paint[o3] !== c.paint[0] || paint[o3 + 1] !== c.paint[1] || paint[o3 + 2] !== c.paint[2]) {
      paint[o3] = c.paint[0];
      paint[o3 + 1] = c.paint[1];
      paint[o3 + 2] = c.paint[2];
      dirtyPaint.add(bodyInst);
    }
    const state = attrs.carState.array;
    const o4 = slot * 4;
    const blinkOn = c.blink !== 0 && (clock + c.blinkPhase) % 0.8 <= 0.4;
    const b0 = c.acc < -0.8 || c.speed < 0.3 ? 1 : 0;
    const b1 = blinkOn && c.blink < 0 ? 1 : 0;
    const b2 = blinkOn && c.blink > 0 ? 1 : 0;
    const b3 = c.style;
    if (state[o4] !== b0 + cut || state[o4 + 1] !== b1 || state[o4 + 2] !== b2 || state[o4 + 3] !== b3) {
      state[o4] = b0 + cut;
      state[o4 + 1] = b1;
      state[o4 + 2] = b2;
      state[o4 + 3] = b3;
      dirtyState.add(bodyInst);
    }

    // Soft Under-Car Contact Shadow (AO) stays flat on the asphalt, sized to the body kind
    const visIdx = c.ci; // (its own slot, as the bodies)
    shadowUsed[visIdx] = 1;
    if (visibleCars <= visIdx) visibleCars = visIdx + 1;
    const [shadowW, shadowL, shadowZ] = bodies[c.bodyType].shadow;
    dummy.rotation.set(0, rotY, 0, 'YXZ');
    dummy.position.set(c.x + sinY * shadowZ, c.gy + 0.018, c.z + cosY * shadowZ);
    dummy.rotation.set(c.slope, rotY, 0, 'YXZ');
    const lenK = c.spKind ? (2 * c.halfL + 0.55) / shadowL : 1;
    dummy.scale.set(shadowW, 1.0, shadowL * lenK);
    dummy.updateMatrix();
    carShadowInst.setMatrixAt(visIdx, dummy.matrix);

    const dxCam = c.x - camX;
    const dzCam = c.z - camZ;
    const distSq = dxCam * dxCam + dzCam * dzCam + camY * camY;
    if (seen && !c.burnt && distSq < MAX_LIGHT_DIST_SQ) {
      const d = Math.sqrt(distSq);
      const forwardDot = dxCam * camFwdX + dzCam * camFwdZ;
      const effDist = d + Math.max(0, 5.0 - forwardDot) * 3.2;
      if (effDist < MAX_LIGHT_DIST) {
        c._camDistSq = distSq;
        c._effDist = effDist;
        c._sinY = sinY;
        c._cosY = cosY;
        c._braking = b0;
        litVehicles[litVehicleCount++] = c;
      }
    }

    if (near && (!glb || c.sp?.wheelSizes) && !c.blast) { // (a wreck's wheels came off with the blast)
      const wi = wheelCars * 2;
      const ws = carWheelStyles.array;
      if (ws[wi] !== c.style || ws[wi + 1] !== c.style) {
        ws[wi] = ws[wi + 1] = c.style;
        dirtyWheelStyles = true;
      }
      const own = glb && c.sp?.wheelSizes, flung = Math.abs(c.tumble || 0) > 0.05 || (c.air || 0) > 0.05;
      if (own || flung) wheelsOnBody(c, wheelCars++, own, spec, rotY, flung);
      else placeWheels(c, wheelCars++, rotY, c.roll, spec.wheelRadius, spec.wheelX, spec.wheelZ, carWheelLeftInst, carWheelRightInst);
    }
  }

  function renderBus(b) {
    const rotY = b.yaw + b.yawOffset;
    const sinY = Math.sin(rotY);
    const cosY = Math.cos(rotY);
    const forwardDist = (b.x - b.prevX) * sinY + (b.z - b.prevZ) * cosY;
    const rawStep = forwardDist / BUS_SPEC.wheelRadius;
    b.wheelSpin = (b.wheelSpin + Math.sign(rawStep) * Math.min(Math.abs(rawStep), 0.48)) % (Math.PI * 2);
    if (hasView && !visible(b.x, b.z, 22)) return;

    const i = visibleBuses++;
    seat(b, rotY, 11);
    dummy.position.set(b.x, b.gy + 0.018, b.z);
    dummy.rotation.set(b.slope, rotY, 0, 'YXZ');
    dummy.scale.set(2.92, 1.0, 12.4);
    dummy.updateMatrix();
    busShadowInst.setMatrixAt(i, dummy.matrix);

    // Lofted Bus Body is defined in ground-relative Y (0.35m skirt to 3.23m roof fairing crown)
    dummy.position.set(b.x, b.gy, b.z);
    dummy.rotation.set(b.pitch + b.slope, rotY, b.roll - (b.flat ? (b.flat & 10 ? 0.035 : -0.035) : 0), 'YXZ');
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    busBodyInst.setMatrixAt(i, dummy.matrix);
    busHeaderInst.setMatrixAt(i, dummy.matrix);
    busBodyInst.setColorAt(i, b.burnt ? BUS_CHAR : BUS_CLEAN); busBodyInst.instanceColor.needsUpdate = true;
    writeLampState(b, busStates.array, i * 4);
    busStates.array[i * 4 + 3] = (b.variant ?? i) + 1;

    const dxCam = b.x - camX;
    const dzCam = b.z - camZ;
    const distSq = dxCam * dxCam + dzCam * dzCam + camY * camY;
    if (distSq < MAX_LIGHT_DIST_SQ) {
      const d = Math.sqrt(distSq);
      const forwardDot = dxCam * camFwdX + dzCam * camFwdZ;
      const effDist = d + Math.max(0, 5.0 - forwardDot) * 3.2;
      if (effDist < MAX_LIGHT_DIST) {
        b._camDistSq = distSq;
        b._effDist = effDist;
        b._sinY = sinY;
        b._cosY = cosY;
        b._braking = b.acc < -0.8 || b.speed < 0.3 ? 1 : 0;
        litVehicles[litVehicleCount++] = b;
      }
    }

    placeWheels(b, i, rotY, 0, BUS_SPEC.wheelRadius, BUS_SPEC.wheelX, BUS_SPEC.wheelZ, busWheelLeftInst, busWheelRightInst, BUS_SPEC.wheelRadius);
  }

  function smoothDistFade(d, start, end) {
    const t = clamp((end - d) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function updateTrafficLights() {
    litVehicles.length = litVehicleCount;
    if (litVehicleCount > 1) {
      litVehicles.sort((a, b) => a._effDist - b._effDist);
    }

    const glow = cityUniforms && cityUniforms.uInteriorGlow ? cityUniforms.uInteriorGlow.value : 0.48;
    // Front headlights are off during Midday (0.24) & Golden Hour (0.48); fade in smoothly for Dusk (1.25) & Night (1.55)
    const beamScale = clamp((glow - 0.60) * 1.45, 0.0, 1.28);
    const tailScale = clamp(0.18 + glow * 0.66, 0.24, 1.22);

    const maxDualVehicles = HEADLIGHT_POOL_SIZE >> 1;
    const vehCutoff = litVehicleCount > maxDualVehicles
      ? Math.min(MAX_LIGHT_DIST, litVehicles[maxDualVehicles]._effDist)
      : MAX_LIGHT_DIST;
    let spotUsed = 0;
    if (beamScale > 0.001) {
      for (let i = 0; i < litVehicleCount && spotUsed + 2 <= HEADLIGHT_POOL_SIZE; i++) {
        const v = litVehicles[i];
        const fade = smoothDistFade(v._effDist, vehCutoff * 0.62, vehCutoff);
        if (fade <= 0.001) continue;
        const spec = v.bus ? BUS_SPEC : BODY_SPECS[v.bodyType];
        const fullReach = HEADLIGHTS.distance;
        let maxReach = fullReach;
        if (player.active && v.pAhead > 0 && v.pAhead < 30) {
          const latWeight = smoothDistFade(Math.abs(v.pRight), 2.2, 5.5);
          const clampedReach = Math.max(4.5, v.pAhead - player.halfL - 1.5);
          maxReach = fullReach + (clampedReach - fullReach) * latWeight;
        }

        const baseInt = (v.bus ? HEADLIGHTS.busIntensity : HEADLIGHTS.intensity) * beamScale * fade;
        // Match the body instance, including suspension and impact rotation.
        dummy.position.set(v.x, v.gy || 0, v.z);
        dummy.rotation.set(v.pitch + (v.slope || 0), v.yaw + v.yawOffset, v.roll + (v.tumble || 0), 'YXZ');
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        for (let side = -1; side <= 1; side += 2) {
          const spot = headlightPool[spotUsed++];
          placeVehicleHeadlight(spot, spec, side, dummy.matrix);
          spot.distance = maxReach;
          spot.intensity = baseInt;
        }
      }
    }
    for (let i = spotUsed; i < HEADLIGHT_POOL_SIZE; i++) {
      const spot = headlightPool[i];
      spot.intensity = 0;
      spot.position.set(0, -1000, 0);
    }

    // 1. NYPD emergency roof lightbar flashes (smoothly pulsing red/blue 360° PointLights on nearby patrol cruisers)
    let policeLightsUsed = 0;
    for (let i = 0; i < litVehicleCount && policeLightsUsed < POLICE_LIGHT_POOL_SIZE; i++) {
      const v = litVehicles[i];
      if (!v.isPolice || v._effDist >= 88) continue;
      const fade = smoothDistFade(v._effDist, 52, 88);
      if (fade <= 0.001) continue;
      const wave = Math.sin((clock + v.blinkPhase) * Math.PI * 6.0);
      const redPhase = wave >= 0;
      const pulse = 0.35 + 0.65 * Math.abs(wave);
      const side = redPhase ? -0.36 : 0.36;
      const pt = policeLightPool[policeLightsUsed++];
      pt.color.setHex(redPhase ? 0xff1828 : 0x1868ff);
      pt.position.set(v.x + side * v._cosY - 0.25 * v._sinY, (v.gy || 0) + (v.bodyType === 'suv' ? 2.05 : 1.85), v.z - side * v._sinY - 0.25 * v._cosY);
      pt.distance = 12.0;
      pt.intensity = 42.0 * tailScale * fade * pulse;
    }
    for (let i = policeLightsUsed; i < POLICE_LIGHT_POOL_SIZE; i++) {
      const pt = policeLightPool[i];
      pt.intensity = 0;
      pt.position.set(0, -1000, 0);
    }
  }

  function updateSparks(dt) {
    let count = 0;
    for (let s = 0; s < MAX_SPARKS; s++) {
      const sp = sparks[s];
      if (sp.life > 0) {
        sp.life -= dt;
        sp.vy -= 22.0 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        const floorY = terrainHeight(sp.x, sp.z) + 0.03;
        if (sp.y < floorY) {
          sp.y = floorY;
          sp.vy = Math.abs(sp.vy) * 0.45;
          sp.vx *= 0.78;
          sp.vz *= 0.78;
        }
        const tLife = Math.max(0, sp.life / sp.maxLife);
        const spdXZ = Math.hypot(sp.vx, sp.vz) || 0.001;
        const yawSp = Math.atan2(sp.vx, sp.vz);
        const pitchSp = -Math.atan2(sp.vy, spdXZ);
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(pitchSp, yawSp, 0, 'YXZ');
        dummy.scale.set(tLife, tLife, Math.max(0.4, Math.min(2.2, spdXZ * 0.16)) * tLife);
        dummy.updateMatrix();
        sparkInst.setMatrixAt(count++, dummy.matrix);
      }
    }
    // Keep one degenerate instance for shader warm-up, then hide the empty pool and stop uploading it.
    sparkInst.visible = count > 0 || updates <= 2;
    if (count === 0 && updates <= 2) sparkInst.setMatrixAt(count++, zero);
    sparkInst.count = count;
    if (count > 0) flagRange(sparkInst.instanceMatrix, count);
  }

  // =========================================================================
  // 8. UPDATE
  // =========================================================================
  let lastFocusX = Infinity;
  let lastFocusZ = Infinity;
  let vehicleCursor = 0;

  function update(dt, elapsed, focusPos = null, playerEntity = null, activeMode = 'car', camera = null) {
    clock = elapsed;
    avePhase = signalPhase(elapsed, true);
    stPhase = signalPhase(elapsed, false);
    aveWalk = walkSignal(elapsed, true);
    stWalk = walkSignal(elapsed, false);
    focusX = focusPos ? focusPos.x : 0;
    focusZ = focusPos ? focusPos.z : 140;
    // a jump of the camera (teleport, first frame): everything far away can be placed anywhere around it
    const jump = Math.hypot(focusX - lastFocusX, focusZ - lastFocusZ) > 140;
    if (dt > 0 && !jump) {
      const k = Math.min(1, dt * 2);
      focusVX += ((focusX - lastFocusX) / dt - focusVX) * k;
      focusVZ += ((focusZ - lastFocusZ) / dt - focusVZ) * k;
      focusSpeed = Math.hypot(focusVX, focusVZ);
    } else if (jump) {
      focusVX = focusVZ = focusSpeed = 0;
    }
    lastFocusX = focusX;
    lastFocusZ = focusZ;
    refreshNear();
    updateView(camera);

    player.active = Boolean(playerEntity && activeMode !== 'helicopter' && !playerEntity.ghost && playerEntity.position.y - terrainHeight(playerEntity.position.x, playerEntity.position.z) < 2.6);
    if (playerEntity) {
      const heading = playerEntity.heading || 0;
      const speed = playerEntity.speed || 0;
      player.entity = playerEntity;
      player.x = playerEntity.position.x;
      player.z = playerEntity.position.z;
      player.fx = Math.sin(heading);
      player.fz = Math.cos(heading);
      player.vx = player.fx * speed + (playerEntity.vx || 0);
      player.vz = player.fz * speed + (playerEntity.vz || 0);
    }
    player.halfW = activeMode === 'cyclist' ? 0.35 : activeMode === 'person' ? 0.32 : 0.86;
    player.halfL = activeMode === 'cyclist' ? 0.85 : activeMode === 'person' ? 0.32 : 2.18;

    // 1. Cars & buses
    // Limit attempted placements, not just successes, and rotate through the pool so an awkward location
    // cannot monopolize a frame. Previous-frame lane lists protect spawn spacing; rebuild before driving.
    trafficClock = elapsed; jumping = jump;
    cbdCount = 0;
    carsOut = busesOut = 0;
    for (const v of vehicles) if (v.edge && !v.driven) { if (inCbd(v.x, v.z)) cbdCount++; if (v.bus) busesOut++; else carsOut++; }
    // one car to a block round the player, and fewer when the frame-rate governor turns Q.density down
    carCap = clamp(nearBlocks.length * 2 || carCap, 3, Math.max(3, Math.round(MAX_CARS_OUT * Q.density)));
    let budget = jump ? vehicles.length : 4;
    for (let scanned = 0; scanned < vehicles.length && budget > 0; scanned++) {
      const v = vehicles[vehicleCursor];
      vehicleCursor = (vehicleCursor + 1) % vehicles.length;
      if (v.driven) continue;
      if (v.parked) {
        const far = Math.hypot(v.x - focusX, v.z - focusZ);
        if (far < VEHICLE_RADIUS + 60 && !(v.loose && v.looseT > 15 && far > 45 && !visible(v.x, v.z, v.half + 4))) continue;
        v.parked = false; // far behind: back into the traffic
        if (v.loose) v.loose = v.hasDriver = false;
      }
      const d = v.edge ? Math.hypot(v.x - focusX, v.z - focusZ) : Infinity;
      // (a car that has sat still for half a minute, out of the player's way, is moved on: no standing jams)
      // (and over the grid's share, one that nobody sees is moved out to the roads beyond it)
      // over the light-traffic limit: one out of sight is simply taken off the road (it comes back when room opens)
      if (v.edge && !jump && (v.bus ? busesOut > MAX_BUSES_OUT : carsOut > carCap) && d > 45 && !visible(v.x, v.z, v.half + 4)) {
        if (v.bus) busesOut--; else carsOut--;
        v.edge = null; v.move = null; v.conn = null; v.trail = null; v.commit = null; v.claimed = false; v.speed = 0;
        continue;
      }
      const crowded = cbdCount > CBD_CARS && d > 60 && !jump && inCbd(v.x, v.z) && !visible(v.x, v.z, v.half + 4);
      if (d <= (jump ? DENSITY_RADIUS + 20 : VEHICLE_RADIUS) && !(d > 45 && !jump && stuckAway(v)) && !crowded) continue;
      if (crowded) cbdCount--;
      budget--;
      // a car left far behind gives up its place in the fleet count before it is re-spawned near the player: otherwise
      // the cars out beyond the disc held every slot and nothing ever spawned where the player was (no traffic after a
      // long drive or a teleport)
      if (v.edge) {
        if (v.bus) busesOut--; else carsOut--;
        v.edge = null; v.move = null; v.conn = null; v.trail = null; v.commit = null; v.claimed = false; v.speed = 0;
      }
      spawnVehicle(v, jump ? 0 : 70, DENSITY_RADIUS, !jump);
    }
    buildOccupancy();
    gatherStanding();
    for (const m of bodyMeshes) m.count = 0;
    dirtyWheelStyles = false;
    litVehicleCount = 0;
    wheelCars = 0;
    visibleCars = 0;
    policeDrawn.sedan = 0;
    policeDrawn.suv = 0;
    visibleBuses = 0;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v.edge) continue;

      v.prevX = v.x;
      v.prevZ = v.z;
      relateToPlayer(v);
      react(v, dt);
      drive(v, dt);
      locate(v);
      knock(v, dt);
      pose(v, dt);
    }
    for (const v of cars) if (v.givesUp) { v.givesUp = false; if (v.flat) stall(v); }
    for (const v of cars) if (v.parked && !v.driven) slide(v, dt);
    if (player.active) {
      for (const v of vehicles) if (v.edge || v.parked) collideWithPlayer(v);
    }
    collideTraffic();
    // the car the player drives, where the player's car physics left it after this frame's collisions
    for (const v of cars) {
      if (!v.driven || !player.entity) continue;
      const pe = player.entity;
      v.prevX = v.x;
      v.prevZ = v.z;
      v.acc = dt > 0 ? ((pe.speed || 0) - v.speed) / dt : 0;
      v.speed = pe.speed || 0;
      v.x = pe.position.x;
      v.z = pe.position.z;
      v.yaw = pe.heading;
      v.yawOffset = 0;
      v.pitch = (pe.chassisPivot ? pe.chassisPivot.rotation.x : 0) + (pe.kerbPitch || 0);
      v.roll = (pe.chassisPivot ? pe.chassisPivot.rotation.z : 0) + (pe.kerbRoll || 0);
      v.y = pe.position.y + (pe.heaveY || 0); // up on the footpath
    }
    // a moving car that reaches a pedestrian knocks them down (pedestrian-system.js carContact)
    for (const v of vehicles) if ((v.edge || v.driven) && !v.parked && (v.speed > 3 || v.speed < -3)) pedestrianSystem.carContact(v.x, v.z, v.yaw + (v.yawOffset || 0), v.speed, v.halfWidth, v.halfL ?? v.half, dt, !!v.driven);
    // the player's own car (the taxi, the sports car, a mod car) isn't one of the vehicles: it hits people too
    if (activeMode === 'car' && playerEntity && Math.abs(playerEntity.speed || 0) > 3 && !cars.some((v) => v.driven)) {
      pedestrianSystem.carContact(playerEntity.position.x, playerEntity.position.z, playerEntity.heading || 0, playerEntity.speed, player.halfW, player.halfL, dt, true);
    }
    cabins.begin(camX, camY, camZ);
    for (const v of vehicles) {
      if (!v.edge && !v.driven && !v.parked) continue;
      if (v.bus) renderBus(v);
      else renderCar(v);
    }
    cabins.end();
    const hideEmpty = ++updates > 2;
    for (const m of bodyMeshes) {
      const n = m.count;
      m.visible = n > 0 || !hideEmpty;
      if (n === 0) {
        if (!hideEmpty) {
          m.setMatrixAt(0, zero);
          m.count = 1;
          flagRange(m.instanceMatrix, 1);
        }
        continue;
      }
      hideUnused(m, m.userData.used, n);
      flagRange(m.instanceMatrix, n);
      if (dirtyPaint.has(m)) flagRange(m.geometry.attributes.paintColor, n);
      if (dirtyState.has(m)) flagRange(m.geometry.attributes.carState, n);
    }
    dirtyPaint.clear();
    dirtyState.clear();
    const syncInst = (inst, n) => {
      inst.visible = n > 0 || !hideEmpty;
      if (n === 0) {
        if (!hideEmpty) {
          inst.setMatrixAt(0, zero);
          inst.count = 1;
          flagRange(inst.instanceMatrix, 1);
        } else {
          inst.count = 0;
        }
        return;
      }
      inst.count = n;
      flagRange(inst.instanceMatrix, n);
    };
    syncInst(carWheelLeftInst, wheelCars * 2);
    syncInst(carWheelRightInst, wheelCars * 2);
    if (dirtyWheelStyles && wheelCars > 0) flagRange(carWheelStyles, wheelCars * 2);
    syncInst(policeLightbars.sedan, policeDrawn.sedan);
    syncInst(policeLightbars.suv, policeDrawn.suv);
    hideUnused(carShadowInst, shadowUsed, visibleCars);
    syncInst(carShadowInst, visibleCars);
    syncInst(busBodyInst, visibleBuses);
    syncInst(busHeaderInst, visibleBuses);
    syncInst(busWheelLeftInst, visibleBuses * 2);
    syncInst(busWheelRightInst, visibleBuses * 2);
    syncInst(busShadowInst, visibleBuses);
    // buses cast sun shadows only while one is within 60 m of the view focus (they are few but huge, and one instanced
    // mesh can't cull per instance); otherwise just the contact blob
    if (!FULL_CAR_SHADOWS) {
      let nearBus = false;
      for (let i = 0; i < buses.length && !nearBus; i++) { const b = buses[i]; if (b.placed !== false && Math.hypot(b.x - focusX, b.z - focusZ) < 60) nearBus = true; }
      busBodyInst.castShadow = nearBus;
    }
    if (visibleBuses > 0) flagRange(busStates, visibleBuses);
    updateTrafficLights();

    // 2. Pedestrians
    pedestrianSystem.update(dt, elapsed, focusX, focusZ, jump, hasView, activeMode);

    // 3. Collision sparks, including the player's own impacts against buildings
    if (playerEntity && playerEntity.lastCollisionSpark) {
      const bs = playerEntity.lastCollisionSpark;
      spawnCollisionSparks(bs.x, bs.y, bs.z, bs.nx, bs.nz, bs.speed);
      playerEntity.lastCollisionSpark = null;
    }
    updateSparks(dt);
  }

  /** js/main.js: hand over js/eo-cars.js; every car marked with a spKind gets its model (they join the group as they load) */
  function setSpecialModels(eo) {
    for (const c of cars) {
      if (!c.spKind || c.sp || c.spLoading) continue;
      c.spLoading = true;
      eo.spawnEoTraffic(c.spKind, c.ci).then((m) => { if (!m) return; m.root.visible = false; m.root.rotation.order = 'YXZ'; group.add(m.root); c.sp = m; })
        .catch((e) => console.warn('[traffic] a special car failed to load', c.spKind, e));
    }
  }
  return {
    group,
    update,
    setSpecialModels,
    cabins,
    setCollisionListener,
    cars,
    buses,
    peds: pedestrianSystem.peds,
    killPed: pedestrianSystem.kill,
    floorPed: pedestrianSystem.floorPed,
    /** Car v is burnt out: blackened, off the road. Returns the model it is drawn as (null: a plain instanced body) */
    burnCar(v) {
      v.burnt = true; v.paint0 ||= v.paint; v.paint = [0.015, 0.015, 0.016];
      v.edge = v.move = v.conn = v.trail = v.commit = null; v.driven = v.loose = v.hasDriver = false; v.parked = true; v.speed = v.acc = 0; v.blink = 0;
      if (v.sp) { if (!v.sp.charred) char(v.sp, true); } else if (!v.hulk) v.hulk = burntShell();
      return (v.sp || v.hulk)?.root || null;
    },
    scarePeds: pedestrianSystem.scare,
    setPedSpawnListener: pedestrianSystem.setSpawnListener,
    pedClock: () => pedestrianSystem.clock,
    talkToPed: pedestrianSystem.talk,
    /** fn(ped, byPlayersCar, speed) is called when a car knocks a pedestrian down */
    setPedHitListener: pedestrianSystem.setHitListener,
    /** fn(line, ped): a chat near the player has a line to overhear (js/pedestrian-system.js) */
    setOverheardListener: pedestrianSystem.setOverheardListener,
    pedSocialDebug: pedestrianSystem.debug,
    nearestCar,
    setExternals,
    get externals() { return externals; },
    /** A mission car forces its way through a jam: car v is shoved aside at (vx, vz) m/s and left standing there */
    barge(v, vx, vz, spin = 0.6) { if (v.bus || v.driven) return false; if (v.edge) comeLoose(v); v.vx = vx; v.vz = vz; v.yawVel = spin; v.impactTime = 0.5; return true; },
    /** Blocks round the player (one car and one pedestrian to each): { carBlocks, pedBlocks } */
    density,
    takeCar,
    parkCar,
    shootCar,
    driverShot,
    blowTyre,
    stall,
    network
  };
}

// ============================================================================
// AMBIENT SHORE-HIGHWAY TRAFFIC (West Side Highway, Henry Hudson Parkway, FDR Drive)
// ============================================================================
// The shore highways city-grid.js lays along both rivers are not part of the road graph, so a lighter model fills
// them: cars follow each lane's centre line and keep their distance with the IDM. Nobody changes lanes, so the order
// in a lane never changes and every car's leader is simply the next one (cyclically: cars dip below the deck at the
// end of a lane as if into an underpass and come back up at its start; West St and the FDR's lanes are joined through
// the Battery Park Underpass, lane points well below ground). Cars queue behind the player standing or
// driving in their lane. Within HWY_NEAR_LOD m of the camera they use the full model with wheels and cast shadows,
// up to HWY_MID_LOD m a wheel-less body, further out a coarse ~250-triangle lofted proxy; beyond HWY_FAR_CULL m (or well behind
// the camera) they aren't drawn.
// (a 1.8 s time gap and 8 m at a standstill: at freeway speed a car keeps 40 m or more behind the one ahead)
const HWY_DRIVER = { a: 1.6, b: 2.8, T: 1.8, s0: 8.0 };
// Cars per metre of lane by quality tier (a car every ~100 m on High, ~160 m on Low-lite), and a cap on the whole fleet
const HWY_SPACING = { high: [70, 60], medium: [80, 70], low: [95, 80], lite: [120, 90] }; // [least, plus up to]
const HWY_CAP = { high: 450, medium: 360, low: 300, lite: 180 };
const HWY_STALL = 5; // s under 2 m/s with nothing in the way: the car is recycled to a gap out of view
const HWY_CAR_LEN = 4.6;
const HWY_NEAR_LOD = 170;
const HWY_MID_LOD = 450;
const HWY_FAR_CULL = 1600;
const HWY_RAMP = 32; // the dip at the lane ends: 2.4 m down over this many metres
const HWY_BOX_RUN = 16; // lane segments per bounding box of the player test

function createHighwayTraffic(scene, lanes) {
  const group = new THREE.Group();
  group.name = 'HighwayTraffic';
  scene.add(group);
  const KINDS = Object.keys(CAR_KINDS).filter((k) => !k.startsWith('rcc')); // (the highway uses the plain bodies)
  const PALETTES = {
    taxi: [
      { hex: 0xffbe14, style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 0 }) },
      { hex: 0xffbe14, style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 1 }) }
    ],
    sedan: [
      { hex: 0x12151a, style: carStyleCode({ livery: 3, metallic: 0, trim: 1, wheel: 1 }) },
      { hex: 0x161a20, style: carStyleCode({ livery: 3, metallic: 1, trim: 2, wheel: 2 }) },
      { hex: 0xf2f4f7, style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 0 }) },
      { hex: 0xe6eaef, style: carStyleCode({ livery: 4, metallic: 1, trim: 2, wheel: 2 }) },
      { hex: 0xcfd6de, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0x8a8f96, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 1 }) },
      { hex: 0x52575e, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) },
      { hex: 0x1c2026, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 3 }) },
      { hex: 0x1d3b6c, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) },
      { hex: 0x6e1f24, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0x5cae3e, style: carStyleCode({ livery: 2, metallic: 0, trim: 0, wheel: 0 }) }
    ],
    suv: [
      { hex: 0x101318, style: carStyleCode({ livery: 3, metallic: 0, trim: 1, wheel: 1 }) },
      { hex: 0x16191e, style: carStyleCode({ livery: 3, metallic: 1, trim: 2, wheel: 3 }) },
      { hex: 0xf0f3f7, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0xe4e8ed, style: carStyleCode({ livery: 4, metallic: 0, trim: 2, wheel: 2 }) },
      { hex: 0x3a434d, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) },
      { hex: 0xbec6cf, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0x28382e, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 1 }) },
      { hex: 0x20385c, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) },
      { hex: 0x5b2a2a, style: carStyleCode({ livery: 4, metallic: 1, trim: 2, wheel: 2 }) },
      { hex: 0x5cae3e, style: carStyleCode({ livery: 2, metallic: 0, trim: 0, wheel: 0 }) }
    ],
    minivan: [
      { hex: 0x111419, style: carStyleCode({ livery: 3, metallic: 1, trim: 1, wheel: 1 }) },
      { hex: 0xf0f2f5, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0xaab2bb, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 1 }) },
      { hex: 0x4a5058, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) },
      { hex: 0x26354f, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) },
      { hex: 0x5a1f24, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 0 }) }
    ],
    pickup: [
      { hex: 0x14171b, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) },
      { hex: 0xf2f3f5, style: carStyleCode({ livery: 0, metallic: 0, trim: 1, wheel: 0 }) },
      { hex: 0x9da4ab, style: carStyleCode({ livery: 0, metallic: 1, trim: 0, wheel: 2 }) },
      { hex: 0x3d434a, style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) },
      { hex: 0x1e2f4f, style: carStyleCode({ livery: 0, metallic: 1, trim: 1, wheel: 1 }) },
      { hex: 0x8f1a1d, style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) }
    ],
    // Vans: fleet white, silver, grey & black, black plastic trim; never two-tone (see the street palettes)
    van: [
      { hex: 0xf4f5f6, style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 0 }) },
      { hex: 0xf0f1f2, style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) },
      { hex: 0xf4f5f6, style: carStyleCode({ livery: 0, metallic: 0, trim: 0, wheel: 1 }) },
      { hex: 0xb9c0c7, style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 0 }) },
      { hex: 0x8e959c, style: carStyleCode({ livery: 0, metallic: 0, trim: 2, wheel: 3 }) },
      { hex: 0x15181c, style: carStyleCode({ livery: 0, metallic: 1, trim: 2, wheel: 3 }) }
    ]
  };
  let seed = 20240917;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Lanes: arc length and heading at every centre-line vertex, bounds for the player test, cars spread out by the
  // quality tier (HWY_SPACING), the fleet capped (HWY_CAP)
  const tier = LITE ? 'lite' : HWY_SPACING[QUALITY] ? QUALITY : 'low';
  const totalLen = lanes.reduce((t, l) => { let s = 0; for (let i = 1; i < l.pts.length; i++) s += l.pts[i].distanceTo(l.pts[i - 1]); return t + s; }, 0);
  const [least, extra] = HWY_SPACING[tier];
  const stretch = Math.max(1, totalLen / (least + extra / 2) / HWY_CAP[tier]);
  const cars = [];
  const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  for (const lane of lanes) {
    const P = lane.pts;
    lane.cum = [0];
    for (let i = 1; i < P.length; i++) lane.cum.push(lane.cum[i - 1] + P[i].distanceTo(P[i - 1]));
    lane.len = lane.cum[P.length - 1];
    lane.yaw = P.map((p, i) => {
      const a = P[Math.max(0, i - 1)];
      const b = P[Math.min(P.length - 1, i + 1)];
      return Math.atan2(b.x - a.x, b.z - a.z);
    });
    // Bounds of every run of HWY_BOX_RUN segments ([x0, x1, z0, z1] after one another): the shore lanes, joined
    // through the Battery Park Underpass, span the whole island, so the player test visits just the runs nearby
    lane.box = [];
    for (let s = 0; s + 1 < P.length; s += HWY_BOX_RUN) {
      const run = P.slice(s, Math.min(P.length, s + HWY_BOX_RUN + 1));
      lane.box.push(Math.min(...run.map((p) => p.x)), Math.max(...run.map((p) => p.x)), Math.min(...run.map((p) => p.z)), Math.max(...run.map((p) => p.z)));
    }
    lane.cars = [];
    for (let u = rand() * least; u < lane.len - 12; u += (least + rand() * extra) * stretch) {
      const h = rand();
      // Fewer vans than in town: commercial vehicles are barred from the parkways
      const kind = h < (IS_MELBOURNE ? 0.05 : 0.2) ? 'taxi' : h < 0.56 ? 'sedan' : h < 0.82 ? 'suv' : h < 0.89 ? 'minivan' : h < 0.95 ? 'pickup' : 'van';
      const entry = PALETTES[kind][Math.floor(rand() * PALETTES[kind].length)];
      const col = new THREE.Color(entry.hex);
      const spec = BODY_SPECS[kind];
      // (float32 values, so update() can tell whether an instance slot's paint changes by comparing with the buffer)
      const car = {
        // (each driver's own cruising speed: 94-106% of the lane's, so the traffic isn't one block, yet nobody crawls)
        lane, kind, u, v: lane.speed, v0: lane.speed * (0.94 + rand() * 0.12), acc: 0, seg: 0, stall: 0, hold: 0, seen: false,
        placed: false, x: 0, y: -1000, z: 0, yaw: 0, wreck: null,
        len: spec.zFront - spec.zRear, engine: CAR_KINDS[kind].engine,
        col: [Math.fround(col.r), Math.fround(col.g), Math.fround(col.b)],
        style: entry.style
      };
      lane.cars.push(car);
      cars.push(car);
      counts[kind]++;
    }
  }

  // A lane's siblings: the other lanes of the same carriageway (same centre line, offset), for overtaking and getting
  // round a stalled car or the player
  for (const lane of lanes) lane.sibs = lanes.filter((o) => o !== lane && o.pts.length === lane.pts.length
    && o.pts[0].distanceTo(lane.pts[0]) < 9 && o.pts[o.pts.length - 1].distanceTo(lane.pts[lane.pts.length - 1]) < 9);

  const merge = wireRamps(lanes); // (the freeways' ramps: js/freeway-merge.js)

  // Per body type: [near (with wheels, casts shadows), mid (wheel-less), far (lofted proxy)] instanced meshes sharing
  // the traffic's cached car material (per-instance paintColor & carState)
  const meshes = {};
  for (const kind of KINDS) {
    const spec = BODY_SPECS[kind];
    const n = Math.max(1, counts[kind]);
    meshes[kind] = [0, 1, 2].map((lod) => {
      const geo = lod === 2 ? buildCarProxyGeometry(spec) : buildCarGeometry(spec, lod === 0);
      geo.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
      const mesh = new THREE.InstancedMesh(geo, createLoftedCarMaterial(spec), n);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = lod === 0;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    });
  }

  const cabins = createCarCabins({ parent: group, kinds: KINDS.slice(), max: QUALITY === 'low' ? 5 : 8 }); // (see-through windows and drivers near the camera, as in the streets)

  // Skyline Run's cars (js/skyline-fleet.js): once its models have loaded, half of the sedans, SUVs and minivans on the
  // freeways change into them (the cars keep their lane, speed and paint). A failed load leaves the procedural cars.
  const skySpecs = {}; // (model key -> the BODY_SPECS-like record for flares & headlights)
  let skyReady = false;
  loadSkylineFleet().then((fleet) => {
    const swappable = cars.filter((c, i) => (c.kind === 'sedan' || c.kind === 'suv' || c.kind === 'minivan') && ((i * 2654435761) >>> 0) % 100 < 50);
    const pickFrom = (list, h) => {
      let total = 0;
      for (const m of list) total += m.weight;
      let t = h * total;
      for (const m of list) { t -= m.weight; if (t < 0) return m; }
      return list[list.length - 1];
    };
    const sedans = fleet.models.filter((m) => !m.suvLike);
    const suvs = fleet.models.filter((m) => m.suvLike);
    const mpv = fleet.models.filter((m) => m.key === 'mpv');
    const chosen = swappable.map((c, i) => {
      const h = (((i + 1) * 40503) % 1009) / 1009;
      return pickFrom(c.kind === 'sedan' ? sedans : c.kind === 'suv' ? suvs : mpv, h);
    });
    const used = new Map();
    chosen.forEach((m) => used.set(m, (used.get(m) || 0) + 1));
    for (const [m, n] of used) {
      const kind = 'sky-' + m.key;
      skySpecs[kind] = m.spec;
      KINDS.push(kind);
      meshes[kind] = m.geometries.map((geo, lod) => {
        geo.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
        geo.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
        const mesh = new THREE.InstancedMesh(geo, m.material, n);
        mesh.name = 'SkylineTraffic ' + m.key + ' ' + lod;
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = lod === 0;
        mesh.receiveShadow = true;
        group.add(mesh);
        return mesh;
      });
    }
    swappable.forEach((c, i) => {
      const m = chosen[i];
      const kind = 'sky-' + m.key;
      c.kind = kind;
      c.len = m.spec.len;
      c.engine = m.spec.engine;
      // (sports cars keep their own livery colours about 60% of the time)
      if (m.paints && (i * 7) % 10 < 6) {
        const col = new THREE.Color(m.paints[i % m.paints.length]);
        c.col = [Math.fround(col.r), Math.fround(col.g), Math.fround(col.b)];
      }
    });
    skyReady = true;
  }).catch((e) => console.warn('Skyline traffic cars unavailable:', e && e.message));

  // Night lamp flares: a soft glow on every head- and tail-lamp, at least a couple of pixels wide, so the highways read
  // as streams of white and red lights from across the river once the lamp geometry shrinks below a pixel.
  // (flareCol is rgb + an unused w: 3-component attributes get re-padded to 4 on every upload)
  const flarePos = new Float32Array(cars.length * 4 * 4); // x, y, z, size
  const flareCol = new Float32Array(cars.length * 4 * 4); // r, g, b, -
  const flareGeo = new THREE.PlaneGeometry(1, 1);
  flareGeo.setAttribute('flarePos', new THREE.InstancedBufferAttribute(flarePos, 4));
  flareGeo.setAttribute('flareCol', new THREE.InstancedBufferAttribute(flareCol, 4));
  const flares = new THREE.Mesh(flareGeo, createCarFlareMaterial());
  flares.name = 'HighwayLampFlares';
  flares.frustumCulled = false;
  flares.visible = false;
  flares.renderOrder = 2;
  group.add(flares);
  let flareCount = 0;

  // Clustered SpotLight pool for nearby highway cars (within 105 m)
  const HWY_SPOT_POOL = 28;
  const HWY_LIGHT_DIST = 105;
  const HWY_LIGHT_DIST_SQ = HWY_LIGHT_DIST * HWY_LIGHT_DIST;
  const hwyLightsGroup = new THREE.Group();
  hwyLightsGroup.name = 'HighwayClusteredLights';
  group.add(hwyLightsGroup);

  const hwySpotPool = [];
  for (let i = 0; i < HWY_SPOT_POOL; i++) {
    const spot = createVehicleHeadlight();
    spot.position.set(0, -1000, 0);
    spot.target.position.set(0, -1001, 0);
    hwyLightsGroup.add(spot, spot.target);
    hwySpotPool.push(spot);
  }
  const hwyLitCars = [];
  let hwyLitCount = 0;
  function addFlare(px, py, pz, size, r, g, b) {
    const o = flareCount * 4;
    flarePos[o] = px;
    flarePos[o + 1] = py;
    flarePos[o + 2] = pz;
    flarePos[o + 3] = size;
    const k = flareCount * 4;
    flareCol[k] = r;
    flareCol[k + 1] = g;
    flareCol[k + 2] = b;
    flareCount++;
  }
  const flareFacing = (f) => { const t = Math.min(1, Math.max(0, (f + 0.3) / 0.9)); return t * t * (3 - 2 * t); };

  const D = HWY_DRIVER;
  const brakeTerm = 2 * Math.sqrt(D.a * D.b);
  const ease = (x) => { const t = Math.min(1, Math.max(0, x / HWY_RAMP)); return t * t * (3 - 2 * t); };
  const easeSlope = (x) => { if (x <= 0 || x >= HWY_RAMP) return 0; const t = x / HWY_RAMP; return (6 * t * (1 - t)) / HWY_RAMP; };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3();
  const ONE = new THREE.Vector3(1, 1, 1);
  const fwd = new THREE.Vector3();
  const dirtyPaint = new Set();
  const dirtyState = new Set();
  let updates = 0;
  // Flags the first n items of an attribute for upload (static usage: once per frame, not once per render pass)
  function flagRange(attr, n) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
  }

  // The player's arc position and speed along `lane` if they are in it (within 2 m of the centre line and near
  // its road height, not on its underground stretches), else null
  function playerInLane(lane, pl) {
    const B = lane.box;
    const P = lane.pts;
    for (let r = 0; r < B.length; r += 4) {
      if (pl.x < B[r] - 3 || pl.x > B[r + 1] + 3 || pl.z < B[r + 2] - 3 || pl.z > B[r + 3] + 3) continue;
      const end = Math.min(P.length - 1, (r / 4 + 1) * HWY_BOX_RUN);
      for (let i = (r / 4) * HWY_BOX_RUN; i < end; i++) {
        if (P[i].y < -1 && P[i + 1].y < -1) continue;
        const ax = P[i].x, az = P[i].z;
        const sx = P[i + 1].x - ax, sz = P[i + 1].z - az;
        const horizontalLengthSq = sx * sx + sz * sz;
        if (horizontalLengthSq === 0) continue;
        const L = lane.cum[i + 1] - lane.cum[i];
        const t = ((pl.x - ax) * sx + (pl.z - az) * sz) / horizontalLengthSq;
        if (t < 0 || t > 1) continue;
        const y = P[i].y + (P[i + 1].y - P[i].y) * t;
        if (Math.abs(pl.y - y) >= 2.6) continue;
        if (Math.abs((pl.z - az) * sx - (pl.x - ax) * sz) / Math.sqrt(horizontalLengthSq) < 2.0) {
          // Convert horizontal progress to distance along the sloped lane, as with u above.
          return { u: lane.cum[i] + t * L, v: Math.max(0, ((pl.vx * sx + pl.vz * sz) / horizontalLengthSq) * L) };
        }
      }
    }
    return null;
  }

  const NCELL = 16;
  const near = new Map();
  const nkey = (x, z) => Math.floor(x / NCELL) * 65536 + Math.floor(z / NCELL);
  const fwdPrev = new THREE.Vector3(0, 0, 1);
  let recycled = 0;
  const swaps = [];
  // (x, z) at arc position u along a lane
  function lanePoint(lane, u) {
    const cum = lane.cum;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= u) lo = m; else hi = m; }
    const t = Math.min(1, Math.max(0, (u - cum[lo]) / ((cum[hi] - cum[lo]) || 1)));
    return { x: lane.pts[lo].x + (lane.pts[hi].x - lane.pts[lo].x) * t, z: lane.pts[lo].z + (lane.pts[hi].z - lane.pts[lo].z) * t };
  }

  function update(dt, camera, entity, mode) {
    // 1. Car following (IDM) in every lane, the player counting as a leader
    const pl = entity && mode !== 'helicopter' ? {
      x: entity.position.x, y: entity.position.y, z: entity.position.z,
      vx: Math.sin(entity.heading || 0) * (entity.speed || 0) + (entity.vx || 0),
      vz: Math.cos(entity.heading || 0) * (entity.speed || 0) + (entity.vz || 0)
    } : null;
    // (cars of other lanes just ahead, from last frame's poses: where two lanes merge or cross, a car yields to the one
    // in front of it instead of driving through it)
    near.clear();
    for (const c of cars) if (c.placed && !c.hidden) { const k = nkey(c.x, c.z); (near.get(k) || near.set(k, []).get(k)).push(c); }
    for (const lane of lanes) {
      // (in order along the lane: each car's leader is the next one, the last one's the first, round the loop)
      const list = lane.cars;
      list.sort((a, b) => a.u - b.u);
      const n = list.length;
      const pIn = pl ? playerInLane(lane, pl) : null;
      for (let k = 0; k < n; k++) {
        const c = list[k];
        let gap = Infinity;
        let dv = 0;
        let lead = null;
        if (n > 1) {
          lead = list[(k + 1) % n];
          gap = lead.u - c.u;
          if (gap < 0) gap += lane.len;
          gap -= (c.len + lead.len) / 2;
          dv = c.v - lead.v;
        }
        // The player's car counts as HWY_CAR_LEN long
        let byPlayer = false;
        if (pIn && pIn.u > c.u) {
          const playerGap = pIn.u - c.u - (c.len + HWY_CAR_LEN) / 2;
          if (playerGap < gap) {
            gap = playerGap;
            dv = c.v - pIn.v;
            byPlayer = true;
            lead = null;
          }
        }
        // another lane's car just ahead and in the way (a merge)
        if (c.placed) {
          const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
          for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
            for (const o of near.get(nkey(c.x + gx * NCELL, c.z + gz * NCELL)) || []) {
              if (o.lane === lane || Math.abs(o.y - c.y) > 2.5) continue;
              const ox = o.x - c.x, oz = o.z - c.z, ahead = ox * sy + oz * cy, side = Math.abs(ox * cy - oz * sy);
              if (ahead < 1.5 || ahead > 30 || side > 2.6 || Math.sin(o.yaw) * sy + Math.cos(o.yaw) * cy < 0.5) continue;
              const g = ahead - (c.len + o.len) / 2;
              if (g < gap) { gap = g; dv = c.v - o.v; lead = null; }
            }
          }
        }
        const sStar = D.s0 + Math.max(0, c.v * D.T + (c.v * dv) / brakeTerm);
        c.acc = Math.max(-9, D.a * (1 - (c.v / c.v0) ** 4 - (sStar / Math.max(gap, 0.1)) ** 2));
        if (c.wreck) c.acc = c.v > 0 ? (c.wreck.t < 0.28 ? -5 : -19) : 0; // (spun out by the player: thrown aside, then left behind)
        // Held up (by a slower car, a stalled one or the player): over to a sibling lane where there's room, 30 m ahead
        // and 25 m behind (scaled to the speeds), so the traffic flows round instead of piling up
        c.hold = gap < sStar * 0.9 && (dv > 0.5 || c.v < c.v0 * 0.6) ? c.hold + dt : 0;
        if (c.hold > 0.8 && lane.sibs.length && !c.moved && !c.wreck) {
          for (const sib of lane.sibs) {
            const u = (c.u / lane.len) * sib.len;
            if (u < 40 || u > sib.len - 40) continue;
            const pS = pl ? playerInLane(sib, pl) : null;
            if (pS && pS.u > u - 15 && pS.u < u + 45) continue;
            let ok = true;
            for (const o of sib.cars) {
              const d = o.u - u;
              if (d > -(25 + Math.max(0, o.v - c.v) * 2) && d < 30 + c.v) { ok = false; break; }
            }
            if (!ok) continue;
            swaps.push(c, sib, u);
            c.moved = true;
            break;
          }
        }
        // stalled with nothing in the way but stalled cars (not right behind the player): recycled when out of view
        c.stall = c.v < 2 && !(byPlayer && gap < 15) ? c.stall + dt : 0;
      }
    }
    for (let i = 0; i < swaps.length; i += 3) {
      const c = swaps[i], sib = swaps[i + 1];
      c.lane.cars.splice(c.lane.cars.indexOf(c), 1);
      c.lane = sib; c.u = swaps[i + 2]; c.seg = 0; c.hold = 0;
      sib.cars.push(c);
    }
    swaps.length = 0;
    for (const lane of lanes) {
      for (const c of lane.cars) {
        c.moved = false;
        const w = c.wreck;
        if (w) { // the spin-out: slides across the lane, turns, both dying away (the car then stands until it is recycled)
          w.t += dt;
          w.off = Math.max(-3.4, Math.min(3.4, w.off + w.lat * dt));
          w.lat *= Math.exp(-1.4 * dt);
          w.yaw += w.spin * dt;
          w.spin *= Math.exp(-1.2 * dt);
        }
        c.v = Math.max(0, c.v + c.acc * dt);
        const before = c.u;
        c.u += c.v * dt;
        if (c.jx || c.jz) { const k = Math.exp(-1.1 * dt); c.jx *= k; c.jz *= k; }
        const to = merge.step(c, lane, before);
        if (to) { // (on to or off a ramp, sliding across to its new lane)
          const p = lanePoint(lane, Math.min(before, lane.len)), q = lanePoint(to[0], to[1]), near = to[1] > 0;
          c.jx = near ? p.x - q.x : 0; c.jz = near ? p.z - q.z : 0;
          if (Math.hypot(c.jx, c.jz) > 8) c.jx = c.jz = 0;
          swaps.push(c, to[0], to[1]);
        } else if (c.u >= lane.len) {
          c.u -= lane.len;
          c.seg = 0;
        }
      }
    }
    for (let i = 0; i < swaps.length; i += 3) {
      const c = swaps[i], l = swaps[i + 1];
      c.lane.cars.splice(c.lane.cars.indexOf(c), 1);
      c.lane = l; c.u = Math.min(swaps[i + 2], l.len - 0.1); c.seg = 0; c.hold = 0; c.v0 = Math.min(c.v0, l.speed * 1.06); if (l.speed > c.v0 * 1.2) c.v0 = l.speed;
      l.cars.push(c);
    }
    swaps.length = 0;
    // A car stalled HWY_STALL s with no reason, off screen: back into the middle of its lane's biggest gap, also out of
    // view, at its cruising speed (a queue left behind the player dissolves once they move on or look away)
    for (const lane of lanes) {
      const list = lane.cars;
      for (const c of list) {
        if (c.stall < HWY_STALL || c.seen || list.length < 2) continue;
        list.sort((a, b) => a.u - b.u);
        let best = -1, bestGap = 0;
        for (let k = 0; k < list.length; k++) {
          const a = list[k], b = list[(k + 1) % list.length];
          if (a === c || b === c) continue;
          let g = b.u - a.u; if (g <= 0) g += lane.len;
          if (g > bestGap) { bestGap = g; best = k; }
        }
        if (best < 0 || bestGap < 120) continue;
        let u = list[best].u + bestGap / 2; if (u >= lane.len) u -= lane.len;
        const p = lanePoint(lane, u);
        const dx = p.x - camera.position.x, dz = p.z - camera.position.z;
        if (dx * dx + dz * dz < 300 * 300 && dx * fwdPrev.x + dz * fwdPrev.z > 0) continue; // (that spot is in view too)
        if (pl && Math.hypot(p.x - pl.x, p.z - pl.z) < 60) continue;
        c.u = u; c.seg = 0; c.v = c.v0 * 0.9; c.stall = 0; c.wreck = null;
        if (c.col0) { c.col = c.col0; c.col0 = null; } // (shot up or burnt out, js/gameplay.js: a fresh car again)
        c.shot = c.flat = c.slumped = false; c.shotDmg = 0;
        recycled++;
      }
    }

    // 2. Instances: LOD by distance, far cars well behind the camera skipped; lamp flares at dusk & night
    const cam = camera.position;
    camera.getWorldDirection(fwd);
    fwdPrev.copy(fwd);
    for (const kind of KINDS) for (const mesh of meshes[kind]) mesh.count = 0;
    cabins.begin(cam.x, cam.y, cam.z);
    const flaresOn = cityUniforms.uInteriorGlow.value > 0.65;
    const pxAt1m = (2 * Math.tan(((camera.fov || 55) * Math.PI) / 360)) / Math.max(360, window.innerHeight || 800);
    flareCount = 0;
    hwyLitCount = 0;
    for (const c of cars) {
      const lane = c.lane;
      const cum = lane.cum;
      while (c.seg < cum.length - 2 && cum[c.seg + 1] < c.u) c.seg++;
      const i = c.seg;
      const segLen = cum[i + 1] - cum[i];
      const t = Math.min(1, Math.max(0, (c.u - cum[i]) / segLen));
      const a = lane.pts[i];
      const b = lane.pts[i + 1];
      const x = a.x + (b.x - a.x) * t + (c.jx || 0);
      const z = a.z + (b.z - a.z) * t + (c.jz || 0);
      const toEnd = lane.len - c.u;
      const dip = c.u < toEnd ? c.u : toEnd;
      // (a freeway lane, js/freeways.js, keeps its height to the ends: a car is just not drawn in its last 30 m)
      const y = a.y + (b.y - a.y) * t - (lane.noDip ? 0 : 2.4 * (1 - ease(dip)));
      let dYaw = lane.yaw[i + 1] - lane.yaw[i];
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      else if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const yaw = lane.yaw[i] + dYaw * t;
      // Keep the current world pose available to audio, including cars behind the camera.
      c.x = x;
      c.y = y;
      c.z = z;
      c.yaw = yaw;
      if (c.wreck) { // (lane position + the spin-out's slide and turn)
        c.x = x + Math.cos(yaw) * c.wreck.off; c.z = z - Math.sin(yaw) * c.wreck.off;
        c.yaw = yaw + c.wreck.yaw;
      }
      c.placed = true;
      c.seen = false;
      const dx = x - cam.x;
      const dz = z - cam.z;
      const dy = y - cam.y;
      const d2 = dx * dx + dy * dy + dz * dz;
      // (no further than half the tier's view distance: 600 m on Low-lite)
      const far = Math.min(HWY_FAR_CULL, Q.viewDist * 0.5);
      if (d2 > far * far) continue;
      if (lane.noDip && dip < 30 && !(c.u < toEnd ? lane.fed : lane.join)) continue;
      const lod = d2 < HWY_NEAR_LOD * HWY_NEAR_LOD ? 0 : d2 < HWY_MID_LOD * HWY_MID_LOD ? 1 : 2;
      if (lod > 0 && dx * fwd.x + dz * fwd.z < -40) continue;
      c.seen = dx * fwd.x + dz * fwd.z > -10 || d2 < 900; // (in front of the camera, or right beside it)
      if (y < -3.6 && !lane.noDip) continue; // in the Battery Park Underpass, out of sight behind the portals' screens
      const slope = (b.y - a.y) / segLen + (lane.noDip ? 0 : 2.4 * easeSlope(dip) * (c.u < toEnd ? 1 : -1));
      euler.set(-Math.atan(slope), c.yaw, 0);
      q.setFromEuler(euler);
      m4.compose(pos.set(c.x, y, c.z), q, ONE);
      const mesh = meshes[c.kind][lod];
      const slot = mesh.count++;
      m4.toArray(mesh.instanceMatrix.array, slot * 16);
      // Paint & brake lights change only when a slot changes hands or a car brakes: flagged for upload just then
      const attrs = mesh.geometry.attributes;
      const paint = attrs.paintColor.array;
      const o3 = slot * 3;
      if (paint[o3] !== c.col[0] || paint[o3 + 1] !== c.col[1] || paint[o3 + 2] !== c.col[2]) {
        paint.set(c.col, o3);
        dirtyPaint.add(mesh);
      }
      const brake = c.acc < -1.2 ? 1 : 0; // brake lights
      const state = attrs.carState.array;
      const o4 = slot * 4;
      const x0 = brake + (lod === 0 && c.seen && !c.wreck && cabins.add(c.kind, 1000 + Math.round(c.v0 * 1e4) % 9973, m4, pos, 1) ? 2 : 0); // (+ 2: windows cut)
      if (state[o4] !== x0 || state[o4 + 3] !== c.style) {
        state[o4] = x0;
        state[o4 + 3] = c.style;
        dirtyState.add(mesh);
      }

      if (d2 < HWY_LIGHT_DIST_SQ && dip > 1) {
        const d = Math.sqrt(d2);
        const forwardDot = dx * fwd.x + dz * fwd.z;
        const effDist = d + Math.max(0, 5.0 - forwardDot) * 3.2;
        if (effDist < HWY_LIGHT_DIST) {
          c._d2 = d2;
          c._effDist = effDist;
          c._mesh = mesh;
          c._slot = slot;
          c._brake = brake;
          hwyLitCars[hwyLitCount++] = c;
        }
      }

      // Flares (from 40 m out, full by 120 m): sprites just off the lamp faces, white at the front and red at the back,
      // brightest seen head-on / from behind, dimmed by haze
      if (!flaresOn || d2 < 1600 || dip < 1) continue;
      const d = Math.sqrt(d2);
      const sy = Math.sin(c.yaw);
      const cy = Math.cos(c.yaw);
      const facing = -(dx * sy + dz * cy) / d;
      const k = (Math.min(1, (d - 40) / 80) / (1 + (d / 2000) ** 2)) * ease(dip);
      const size = Math.max(0.6, d * pxAt1m * 3);
      const spec = skySpecs[c.kind] || BODY_SPECS[c.kind];
      for (let e = 0; e < 2; e++) {
        const front = e === 0;
        const w = k * (0.3 + 0.7 * flareFacing(front ? facing : -facing));
        const lz = front ? spec.zFront + 0.3 : spec.zRear - 0.3;
        const ly = y + (front ? spec.lamps[0] : spec.lamps[1]);
        for (let s = -1; s <= 1; s += 2) {
          const lx = s * spec.lampX[front ? 0 : 1];
          if (front) addFlare(c.x + lx * cy + lz * sy, ly, c.z - lx * sy + lz * cy, size, 4.4 * w, 4.1 * w, 3.6 * w);
          else addFlare(c.x + lx * cy + lz * sy, ly, c.z - lx * sy + lz * cy, size, 3.4 * w, 0.16 * w, 0.1 * w);
        }
      }
    }
    cabins.end();
    // Upload just the instances in use (the buffers hold every car of the kind), and nothing for empty meshes, which
    // are hidden too (an empty instanced mesh still costs a render object update in every pass). They stay visible
    // for the first couple of frames so that the shader precompile & warm-up frame (main.js) see all of them.
    const hideEmpty = ++updates > 2;
    for (const kind of KINDS) {
      for (const mesh of meshes[kind]) {
        const n = mesh.count;
        mesh.visible = n > 0 || !hideEmpty;
        if (n === 0) continue;
        flagRange(mesh.instanceMatrix, n);
        if (dirtyPaint.has(mesh)) flagRange(mesh.geometry.attributes.paintColor, n);
        if (dirtyState.has(mesh)) flagRange(mesh.geometry.attributes.carState, n);
      }
    }
    dirtyPaint.clear();
    dirtyState.clear();
    flares.visible = flareCount > 0;
    flares.count = flareCount;
    if (flareCount > 0) {
      flagRange(flareGeo.attributes.flarePos, flareCount);
      flagRange(flareGeo.attributes.flareCol, flareCount);
    }

    // Update clustered highway SpotLights (dual left/right beams for nearby cars)
    hwyLitCars.length = hwyLitCount;
    if (hwyLitCount > 1) {
      hwyLitCars.sort((a, b) => a._effDist - b._effDist);
    }
    const glow = cityUniforms && cityUniforms.uInteriorGlow ? cityUniforms.uInteriorGlow.value : 0.48;
    const beamScale = clamp((glow - 0.60) * 1.45, 0.0, 1.28);
    const maxHwyVeh = HWY_SPOT_POOL >> 1;
    const hwyCutoff = hwyLitCount > maxHwyVeh
      ? Math.min(HWY_LIGHT_DIST, hwyLitCars[maxHwyVeh]._effDist)
      : HWY_LIGHT_DIST;
    let spotUsed = 0;
    if (beamScale > 0.001) {
      for (let i = 0; i < hwyLitCount && spotUsed + 2 <= HWY_SPOT_POOL; i++) {
        const c = hwyLitCars[i];
        const t = clamp((hwyCutoff - c._effDist) / Math.max(1, hwyCutoff * 0.38), 0, 1);
        const fade = (t * t * (3 - 2 * t)) * ease(Math.min(c.u, c.lane.len - c.u));
        if (fade <= 0.001) continue;
        const spec = skySpecs[c.kind] || BODY_SPECS[c.kind];
        const baseInt = HEADLIGHTS.intensity * beamScale * fade;
        // Reuse the exact rendered transform, including the road slope and underpass dip.
        c._mesh.getMatrixAt(c._slot, m4);
        for (let side = -1; side <= 1; side += 2) {
          const spot = hwySpotPool[spotUsed++];
          placeVehicleHeadlight(spot, spec, side, m4);
          spot.intensity = baseInt;
        }
      }
    }
    for (let i = spotUsed; i < HWY_SPOT_POOL; i++) {
      const spot = hwySpotPool[i];
      spot.intensity = 0;
      spot.position.set(0, -1000, 0);
    }
  }

  // The player's car hit `c` (js/vehicle-solids.js, via js/main.js): it takes the push the contact gave it (vx, vz world m/s,
  // spin rad/s), keeps its forward share on the lane and slides the sideways share across it while it turns, then stands.
  // `closing` (m/s) is kept for Freeway Run's takedown test.
  function knock(c, vx, vz, spin, closing) {
    const ly = c.yaw - (c.wreck ? c.wreck.yaw : 0), sy = Math.sin(ly), cy = Math.cos(ly);
    const w = c.wreck || (c.wreck = { t: 0, off: 0, yaw: 0, lat: 0, spin: 0, closing: 0 });
    c.v = Math.max(0, vx * sy + vz * cy);
    w.lat = vx * cy - vz * sy; w.spin = spin; w.t = 0; w.closing = Math.max(w.closing, closing || 0);
  }
  return { group, update, cars, lanes, knock, get recycled() { return recycled; } };
}

export { createTrafficSystem, createHighwayTraffic };

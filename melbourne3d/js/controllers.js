import * as THREE from 'three/webgpu';
import {
  ISLAND_BOUNDS,
  CENTRAL_PARK_BOUNDS,
  getIslandBoundsAtZ,
  isTypingInField,
  blockAt,
  streetZ,
  SPAWN
} from './city-config.js';
import { cityUniforms, createCarPaintMaterial, createContactShadowMaterial } from './tsl-materials.js';
import {
  BODY_SPECS,
  buildCarGeometry,
  buildCarSidePatch,
  buildSteerableWheelGeo,
  carTipZ,
  createCarWheelMaterial,
  createLoftedCarMaterial
} from './cars.js';
import {
  buildHelicopterBodyGeometry,
  buildHelicopterMainRotorGeometry,
  buildHelicopterTailRotorGeometry,
  createLoftedHelicopterMaterial
} from './helicopter.js';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { RIDER_PROFILES, advanceBreathing, advanceTurnLean, blendProfile, createMotionFrame, evaluateRiderMotion } from './procedural-rider.js';
import { HEADLIGHTS, createVehicleHeadlight, placeVehicleHeadlight } from './vehicle-lights.js';
import { createHeadlampSpill } from './headlamp-spill.js';
import { polygonContact } from './building-collision.js';
import { initNitro, stepNitro, nitroDrive, createNitroFlames } from './nitro.js';
import { stepSkyline } from './skyline-handling.js';
import { stepHighvale } from './highvale-handling.js';
import { settings } from './settings.js';
import { trackHeight, ALBERT_PARK } from './race-track.js';
import { terrainHeight } from './terrain.js';
import { PARKOUR, floorUnder, setContactFn, probe, bodyAhead, startMove, stepMove } from './parkour.js';

// Player models, animation and movement for walking, driving, cycling and flying.

// Spawn on 5th Ave at 37th St, facing south down the avenue toward the Empire State Building (34th St)
const SPAWN_Z = SPAWN.z;
const SPAWN_X = SPAWN.x;
const groundCollider = { type: 'ground' };

import { travelDrive, DISPLAY_DIV } from './travel-scale.js';
import { specDrive, wetGrip, wetBrake } from './vehicle-specs.js';

// (the taxi's handling is the 'taxi' spec in js/vehicle-specs.js; these figures are the fallback)
const CAR_DRIVE = specDrive('taxi') || travelDrive({
  speed: 50, reverseSpeed: 11.5, acceleration: 6.5, // (v36: 36 m/s and 4.5; about +40% so crossing the CBD is quick)
  powerSpeed: 20, // Above 72 km/h, engine power limits acceleration.
  rolling: 0.18, drag: 0.0012, coast: 0.6, brake: 9,
  wheelbase: 2.76, grip: 15, cornering: 17 // Wheelbase (m), tire and steering acceleration limits (m/s²).
}); // (scaled by TRAVEL_SCALE, js/travel-scale.js)
// The sports car (the HSB Clubbie R8, js/gameplay.js): about 280 km/h shown (136 m/s real), twice the pull, harder brakes, more grip
export const SPORTS_DRIVE = specDrive('clubbie') || travelDrive({
  speed: 105, reverseSpeed: 13, acceleration: 13, // (v36: 78 m/s and 9.5)
  powerSpeed: 40, // power-limited above ~144 km/h
  rolling: 0.15, drag: 0.0005, coast: 0.5, brake: 15,
  wheelbase: 2.7, grip: 26, cornering: 27
});
// Highvale's model reads its per-car figures from the drive's `hv` (js/vehicle-specs.js specDrive); a drive without a spec
// (an added car's fallback figures) gets them estimated from its classic handling, once
const hvInfoCache = new WeakMap();
function highvaleInfo(D) {
  if (D.hv) return D.hv;
  let info = hvInfoCache.get(D);
  if (!info) {
    const top = D.speed * 3.6 / DISPLAY_DIV;
    info = { id: 'car', top, zeroTo100: Math.min(16, Math.max(3, 50 / Math.max(1, D.acceleration) * 1.15)),
      brake100: Math.min(50, Math.max(32, 38 * 9.5 / Math.max(1, D.brake))), lat: Math.min(1.8, Math.max(1, D.grip * 1.07 / 9.81)),
      wheelbase: D.wheelbase || 2.76 };
    hvInfoCache.set(D, info);
  }
  return info;
}
const BICYCLE_DRIVE = {
  speed: 19, reverseSpeed: 4.5, acceleration: 9,
  rolling: 0.08, drag: 0.004, coast: 0.2, brake: 7.5 // Backward input is scaled to 0.6, giving 4.5 m/s² braking.
};

function driveSpeed(speed, throttle, dt, drive) {
  // Turning can project tiny sideways motion back into speed after braking to zero.
  // Treat a crawl as stopped when changing direction, so this cannot hold the brakes forever.
  if (speed * throttle < 0 && Math.abs(speed) < 0.05) speed = 0;
  const braking = speed * throttle < 0;
  const magnitude = Math.abs(speed);
  // Extra resistance on release gives a stronger slowdown while coasting.
  const deceleration = drive.rolling + (!throttle ? drive.coast : braking ? Math.abs(throttle) * drive.brake : 0);
  // Constant rolling resistance and quadratic air drag, without crossing zero or large-dt instability.
  const coasting = Math.max(0, magnitude - deceleration * dt) / (1 + drive.drag * magnitude * dt);
  if (!throttle || braking) return Math.sign(speed) * coasting;

  const limit = throttle < 0 ? drive.reverseSpeed : drive.speed;
  let acceleration = drive.acceleration;
  if (drive.powerSpeed) acceleration *= drive.powerSpeed / Math.max(drive.powerSpeed, magnitude);
  // Collision momentum above the powered limit decays naturally instead of being clamped.
  return Math.sign(throttle) * Math.min(Math.max(limit, coasting), coasting + Math.abs(throttle) * acceleration * dt);
}

// Walking surface for the player's pedestrian (its rig samples it around its feet)
const personGround = (controllers, x, z) => controllers.getGroundHeight(x, z, 'person');

export function collisionBody(mode, radius, heading, margin = 0) {
  const car = mode === 'car';
  const sin = Math.sin(heading), cos = Math.cos(heading);
  const hx = 0.86 + margin, hz = 2.18 + margin;
  return {
    car, sin, cos, hx, hz, radius: radius + margin,
    extX: car ? Math.abs(cos) * hx + Math.abs(sin) * hz : radius + margin,
    extZ: car ? Math.abs(sin) * hx + Math.abs(cos) * hz : radius + margin,
    bottom: mode === 'helicopter' ? -0.25 : 0,
    top: mode === 'helicopter' ? 3.2 : car ? 1.8 : 1.9
  };
}

// Movement and teleports share exact footprint checks after rejecting distant bounds.
// Walking/cycling/flying use circles; cars use oriented rectangles.
export function buildingContact(c, x, y, z, body, contact) {
  if (y + body.bottom >= c.maxY || y + body.top <= (c.minY ?? 0)) return false;
  if (x + body.extX <= c.minX || x - body.extX >= c.maxX || z + body.extZ <= c.minZ || z - body.extZ >= c.maxZ) return false;
  if (c.polygon) return polygonContact(c.polygon, x, z, body, contact);
  const o = c.obb;
  const cs = o ? o.cs : 1, sn = o ? o.sn : 0;
  const hx = o ? o.hx : (c.maxX - c.minX) * 0.5;
  const hz = o ? o.hz : (c.maxZ - c.minZ) * 0.5;
  const dx = x - (o ? o.cx : (c.minX + c.maxX) * 0.5);
  const dz = z - (o ? o.cz : (c.minZ + c.maxZ) * 0.5);
  const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  let nx = 0, nz = 0, depth = Infinity;
  if (body.car) {
    const ls = body.sin * cs - body.cos * sn, lc = body.sin * sn + body.cos * cs;
    for (let axis = 0; axis < 4; axis++) {
      const ax = axis === 0 ? 1 : axis === 1 ? 0 : axis === 2 ? lc : ls;
      const az = axis === 0 ? 0 : axis === 1 ? 1 : axis === 2 ? -ls : lc;
      const distance = lx * ax + lz * az;
      const overlap = hx * Math.abs(ax) + hz * Math.abs(az)
        + body.hx * Math.abs(ax * lc - az * ls) + body.hz * Math.abs(ax * ls + az * lc) - Math.abs(distance);
      if (overlap <= 0) return false;
      if (overlap < depth) {
        depth = overlap;
        const sign = distance <= 0 ? -1 : 1;
        nx = ax * sign; nz = az * sign;
      }
    }
  } else {
    const qx = lx - Math.max(-hx, Math.min(hx, lx));
    const qz = lz - Math.max(-hz, Math.min(hz, lz));
    const distance = Math.hypot(qx, qz);
    if (distance >= body.radius) return false;
    if (distance > 0) {
      nx = qx / distance; nz = qz / distance;
      depth = body.radius - distance;
    } else if (hx - Math.abs(lx) <= hz - Math.abs(lz)) {
      nx = lx <= 0 ? -1 : 1;
      depth = hx - Math.abs(lx) + body.radius;
    } else {
      nz = lz <= 0 ? -1 : 1;
      depth = hz - Math.abs(lz) + body.radius;
    }
  }
  if (contact) {
    contact.nx = nx * cs + nz * sn;
    contact.nz = -nx * sn + nz * cs;
    contact.depth = depth;
  }
  return true;
}

function createTaxiDoorDecalTexture() {
  // Victorian taxi door panel: white body, teal band, generic fleet number, small TAXI (no company branding)
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2f4f5';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#0a7d86';
  ctx.fillRect(0, 100, 256, 28);
  ctx.fillStyle = '#10264f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 30px Inter, Arial, sans-serif';
  ctx.fillText('TAXI', 128, 26);
  ctx.font = '800 38px JetBrains Mono, monospace';
  ctx.fillText('VIC 1234', 128, 66);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 14px Inter, Arial, sans-serif';
  ctx.fillText('T 0482', 128, 114);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function createVicLicensePlateTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4f4ef'; // Victorian plate: white, navy lettering
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#0d2244';
  ctx.fillRect(6, 6, 244, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('VICTORIA', 128, 23);
  ctx.fillStyle = '#0d2244';
  ctx.font = '900 48px JetBrains Mono, monospace';
  ctx.fillText('T4821', 128, 82);
  ctx.font = '700 13px Inter, Arial, sans-serif';
  ctx.fillText('TAXI', 128, 114);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

setContactFn((...a) => buildingContact(...a));

class ThirdPersonControllerManager {
  constructor(scene, colliders = []) {
    this.scene = scene;
    this.colliders = colliders;
    this._colliderCells = null; // built on first use, see nearColliders()
    this.activeMode = 'car'; // 'person' | 'car' | 'cyclist' | 'helicopter'

    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      up: false,
      jump: false, // on foot: Space, gamepad A, the touch JUMP button (Space stays the handbrake in a car and up when flying)
      down: false,
      sprint: false,
      nitro: false // N2O in a car: Shift (the same key as sprint on foot), the touch N2O button, a gamepad button
    };
    // The follow camera's yaw (main.js sets it every frame): on foot, movement keys are relative to it
    this.cameraYaw = null;
    // Gun drawn (js/gameplay.js): the player faces the aim and walks while aiming
    this.aiming = false; // (the gun is up: the body faces aimYaw and steps any way)
    this.ads = false; // (down the sights)
    this.aimSpeed = 2;
    this.look = null; // the view on foot: js/gun-aim.js
    this.aimYaw = 0;

    this.entities = {
      person: this.createPersonEntity(),
      car: this.createCarEntity(),
      cyclist: this.createCyclistEntity(),
      helicopter: this.createHelicopterEntity()
    };

    Object.values(this.entities).forEach((ent) => {
      if (ent.mesh) {
        ent.mesh.traverse((child) => {
          if (
            child.isMesh &&
            !child.material?.isMeshBasicNodeMaterial &&
            child.material?.type !== 'MeshBasicNodeMaterial' &&
            !child.material?.transparent
          ) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
      }
    });

    this.bindKeyboard();
  }

  setCollisionListener(listener) {
    this._collisionListener = typeof listener === 'function' ? listener : null;
    this._collisionEvent ??= { a: null, b: null, kind: '', x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, speed: 0 };
  }

  // Reuse one synchronous event; consumers must copy retained fields. Normal points from b toward a.
  reportCollision(a, b, kind, x, y, z, nx, ny, nz, speed) {
    if (!this._collisionListener || speed <= 0.5) return;
    const event = this._collisionEvent;
    event.a = a; event.b = b; event.kind = kind;
    event.x = x; event.y = y; event.z = z;
    event.nx = nx; event.ny = ny; event.nz = nz; event.speed = speed;
    this._collisionListener(event);
  }

  bindKeyboard() {
    const bindings = {
      forward: ['KeyW', 'ArrowUp'],
      backward: ['KeyS', 'ArrowDown'],
      left: ['KeyA', 'ArrowLeft'],
      right: ['KeyD', 'ArrowRight'],
      up: ['Space', 'KeyE'],
      down: ['KeyQ', 'KeyC'],
      sprint: ['ShiftLeft', 'ShiftRight'],
      jump: ['Space']
    };
    const actionsByCode = new Map();
    for (const [action, codes] of Object.entries(bindings)) for (const code of codes) actionsByCode.set(code, [...(actionsByCode.get(code) || []), action]);
    this._pressedCodes = new Set();
    this._keyboardKeys = {};
    this._touchKeys = {};
    this._gamepadKeys = {};

    const onKey = (e, isDown) => {
      const actions = actionsByCode.get(e.code);
      if (!actions || (isDown && isTypingInField(e))) return;
      if (isDown) this._pressedCodes.add(e.code);
      else this._pressedCodes.delete(e.code);
      // Releasing one binding must not cancel another key held for the same action.
      for (const action of actions) {
        this._keyboardKeys[action] = bindings[action].some((code) => this._pressedCodes.has(code));
        this._blendInput(action);
      }
    };

    window.addEventListener('keydown', (e) => onKey(e, true));
    window.addEventListener('keyup', (e) => onKey(e, false));
    window.addEventListener('blur', () => this.resetInput());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetInput();
    });
  }

  _blendInput(action) {
    const keyboard = this._keyboardKeys[action] || false;
    const touch = this._touchKeys[action] || false;
    const gamepad = this._gamepadKeys[action] || false;
    const strength = Math.max(keyboard, touch, gamepad);
    // Preserve digital button values while allowing either analog source to be strongest.
    this.keys[action] = keyboard === true || touch === true || gamepad === true ? true : strength || false;
  }

  _setAnalogInput(source, action, value) {
    if (!Object.hasOwn(this.keys, action)) return;
    const strength = Number(value);
    source[action] = typeof value === 'boolean' ? value : Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : 0;
    this._blendInput(action);
  }

  setTouchInput(action, value) {
    this._setAnalogInput(this._touchKeys, action, value);
  }

  setGamepadInput(action, value) {
    this._setAnalogInput(this._gamepadKeys, action, value);
  }

  clearTouchInput() {
    this._touchKeys = {};
    for (const action of Object.keys(this.keys)) this._blendInput(action);
  }

  clearGamepadInput() {
    this._gamepadKeys = {};
    for (const action of Object.keys(this.keys)) this._blendInput(action);
  }

  resetInput() {
    this._pressedCodes.clear();
    this._keyboardKeys = {};
    this._touchKeys = {};
    this._gamepadKeys = {};
    for (const action of Object.keys(this.keys)) this.keys[action] = false;
  }

  setMode(mode) {
    if (!this.entities[mode]) return;
    this.activeMode = mode;
    const active = this.entities[mode];
    if (active.mesh) active.mesh.visible = true;
    if (active.helmet) active.helmet.visible = true;
    if (mode === 'person') active._charHidden = false;
    else if (mode === 'cyclist') {
      active._riderHidden = false;
      active._posedX = NaN;
    }
    const car = this.entities.car;
    if (mode !== 'car' && car?.carState) car.carState.value.x = car.carState.value.w = 0;
  }

  getActiveEntity() {
    return this.entities[this.activeMode];
  }

  teleportActiveTo(x, z, heading = Math.PI, savedAltitude = null) {
    const ent = this.getActiveEntity();
    this.resetInput();
    if (!Number.isFinite(heading)) heading = ent.heading;
    const heli = this.activeMode === 'helicopter';
    const altitude = heli ? Math.max(0.25, Math.min(380 + 40, savedAltitude ?? Math.max(92, ent.position.y))) : 0;
    const destination = this.findTeleportPosition(x, z, heading, altitude);
    if (destination) {
      ent.position.x = destination.x;
      ent.position.z = destination.z;
      ent.heading = heading;
      ent.position.y = heli ? altitude : this.getGroundHeight(destination.x, destination.z, this.activeMode);
    }
    ent.speed = 0;
    if (this.activeMode === 'person') {
      ent.verticalVel = 0;
      ent._charHidden = false;
      if (ent.mesh) ent.mesh.visible = true;
      ent.rig.reset(ent.position.x, ent.position.z, ent.heading, personGround, this);
      ent.crowd.begin();
      ent.crowd.add(ent.rig, 0);
      ent.crowd.end();
    } else if (this.activeMode === 'car') {
      ent.prevX = ent.position.x;
      ent.prevZ = ent.position.z;
      ent.vx = ent.vz = ent.angularVel = ent.steerAngle = 0;
      ent.pitchVel = ent.rollVel = ent.heaveY = ent.heaveVel = 0;
      ent.chassisPivot.rotation.x = ent.chassisPivot.rotation.z = 0;
      ent.chassisPivot.position.y = 0;
      ent.lastCollisionSpark = null;
      for (const wheel of ent.wheels) if (wheel.isFront) wheel.steerPivot.rotation.y = 0;
      if (ent.carState) ent.carState.value.x = ent.carState.value.w = 0;
    } else if (this.activeMode === 'cyclist') {
      ent.leanAngle = ent.leanPivot.rotation.z = 0;
      ent._riderHidden = false;
      ent._posedX = NaN;
      if (ent.helmet) ent.helmet.visible = true;
    } else if (heli) {
      ent.verticalSpeed = ent.pitchAngle = ent.rollAngle = 0;
      ent.tiltPivot.rotation.x = ent.tiltPivot.rotation.z = 0;
      ent.tiltPivot.position.y = 0;
    }
    ent.mesh.position.copy(ent.position);
    ent.mesh.rotation.y = ent.heading;
    return { x: ent.position.x, z: ent.position.z };
  }

  // The player, on foot, put at an exact spot (an interior: js/interiors.js, whose rooms the city's colliders don't reach)
  placePerson(x, y, z, heading) {
    const ent = this.entities.person;
    this.setMode('person');
    this.resetInput();
    ent.position.set(x, y, z);
    ent.heading = heading;
    ent.speed = 0;
    ent.verticalVel = 0;
    ent._charHidden = false;
    if (ent.mesh) { ent.mesh.visible = true; ent.mesh.position.copy(ent.position); ent.mesh.rotation.y = heading; }
    ent.rig.reset(x, z, heading, personGround, this);
    ent.crowd.begin();
    ent.crowd.add(ent.rig, 0);
    ent.crowd.end();
  }

  // Find a fully clear arrival before moving the player. Sequential collision pushes can leave a player trapped
  // between overlapping buildings, so test whole candidate footprints instead; retain the old position if none fits.
  findTeleportPosition(x, z, heading, altitude) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const heli = this.activeMode === 'helicopter';
    const radius = heli ? 4.5 : this.activeMode === 'person' ? 0.48 : 0.65;
    const sinH = Math.sin(heading), cosH = Math.cos(heading);
    const shape = collisionBody(this.activeMode, radius, heading, 0.1);
    const reach = Math.max(shape.extX, shape.extZ);
    const margin = heli ? 6000 : 0;
    const entity = this.getActiveEntity();
    // Conservative body cylinders, including the taxi's corners, bicycle wheels and helicopter tail/rotor.
    const body = { person: [0.48, 1.9], car: [2.4, 1.9], cyclist: [1.0, 1.9], helicopter: [6.2, 3.2] };
    const others = Object.values(this.entities).filter(e => e !== entity).map(e => ({
      x: e.position.x, z: e.position.z, radius: body[e.type][0],
      bottom: e.position.y - (e.type === 'helicopter' ? 0.7 : 0), top: e.position.y + body[e.type][1]
    }));
    const cameraBack = Math.cos(0.09) * entity.chaseDistance;
    const cameraUp = entity.chaseHeight + Math.sin(0.09) * entity.chaseDistance * 0.85;
    const clampPoint = (px, pz) => {
      pz = Math.max(ISLAND_BOUNDS.minZ + (heli ? -6000 : 30), Math.min(ISLAND_BOUNDS.maxZ + margin, pz));
      px = Math.max(ISLAND_BOUNDS.minX - margin, Math.min(ISLAND_BOUNDS.maxX + margin, px));
      if (!heli && getIslandBoundsAtZ) {
        const shore = getIslandBoundsAtZ(pz);
        const west = shore.westX + 8, east = shore.eastX - 8;
        if (west > east) return null;
        px = Math.max(west, Math.min(east, px));
      }
      return { x: px, z: pz };
    };
    const clear = (p) => {
      if (!p) return false;
      const baseY = heli ? altitude : this.getGroundHeight(p.x, p.z, this.activeMode);
      // Keep other player models out of both the arrival and its default chase view. A corridor also prevents a
      // parked car between camera and character from hiding the character even when the camera itself is outside it.
      const viewTop = baseY + Math.max(body[entity.type][1], cameraUp);
      for (const other of others) {
        if (other.bottom > viewTop + 0.3 || other.top < baseY - (heli ? 0.7 : 0) - 0.3) continue;
        const dx = other.x - p.x, dz = other.z - p.z;
        const back = Math.max(0, Math.min(cameraBack, -dx * sinH - dz * cosH));
        if (Math.hypot(dx + sinH * back, dz + cosH * back) < other.radius + Math.max(body[entity.type][0], 0.5) + 0.1) return false;
      }
      for (const c of this.nearColliders(p.x, p.z, reach)) {
        if (buildingContact(c, p.x, baseY, p.z, shape)) return false;
      }
      return true;
    };
    const origin = clampPoint(x, z);
    if (clear(origin)) return origin;
    // Four-metre rings cover nearby streets and courtyards, with bounded work even for a click inside a large block.
    const cx = origin ? origin.x : Math.max(ISLAND_BOUNDS.minX, Math.min(ISLAND_BOUNDS.maxX, x));
    const cz = origin ? origin.z : Math.max(ISLAND_BOUNDS.minZ + 30, Math.min(ISLAND_BOUNDS.maxZ, z));
    for (let distance = 4; distance <= 256; distance += 4) {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const p = clampPoint(cx + Math.cos(angle) * distance, cz + Math.sin(angle) * distance);
        if (clear(p)) return p;
      }
    }
    return null;
  }

  // =========================================================================
  // 1. PERSON (SKINNED NYC PEDESTRIAN WITH PLANTED-FOOTSTEP IK GAIT, see pedestrians.js)
  // =========================================================================
  createPersonEntity() {
    const root = new THREE.Group();
    root.name = 'PlayerPerson';

    // One skinned person, posed in world space every frame by its rig (walk, run, turn, jump)
    const crowd = new PersonCrowd(1, { farDistance: Infinity });
    crowd.meshes.forEach((m) => this.scene.add(m));
    const rig = new PersonRig({ seed: 4.2, scale: 1.0, girth: 1.02, hair: 0.18, armSwing: 1.0 });

    // Soft Under-Foot Contact Shadow (AO)
    const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const pedShadow = new THREE.Mesh(shadowGeo, createContactShadowMaterial());
    pedShadow.position.y = 0.02;
    pedShadow.renderOrder = 998;
    root.add(pedShadow);

    this.scene.add(root);

    return {
      type: 'person',
      label: 'Pedestrian',
      mesh: root,
      crowd,
      rig,
      position: new THREE.Vector3(SPAWN_X - 11.6, ISLAND_BOUNDS.sidewalkHeight, SPAWN_Z + 12),
      heading: 0,
      speed: 0,
      verticalVel: 0,
      cameraTargetOffset: new THREE.Vector3(0, 1.55, 0),
      chaseDistance: 4.3,
      chaseHeight: 1.95
    };
  }

  // =========================================================================
  // 2. CAR (3D LOFTED SCULPTED VICTORIAN WHITE TAXI SEDAN)
  // =========================================================================
  createCarEntity() {
    const root = new THREE.Group();
    root.name = 'PlayerTaxiCar';

    const chassisPivot = new THREE.Group();
    root.add(chassisPivot);

    const spec = BODY_SPECS.taxi;
    const taxiLoftMat = createLoftedCarMaterial(spec, 0xf2f4f5);

    // 1. 3D Lofted Taxi Body + Curved Windscreens + Crowned Roof + Side Mirrors + Roof Sign
    const carBodyGeo = buildCarGeometry(spec, false);
    const carBodyMesh = new THREE.Mesh(carBodyGeo, taxiLoftMat);
    carBodyMesh.castShadow = true;
    carBodyMesh.receiveShadow = true;
    chassisPivot.add(carBodyMesh);

    // 2. Victorian taxi side door fleet-number decals, hugging the curved front doors
    const doorDecalTex = createTaxiDoorDecalTexture();
    const doorDecalMat = new THREE.MeshStandardNodeMaterial({
      map: doorDecalTex,
      roughness: 0.24,
      metalness: 0.34,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const doorMid = (spec.doors[0] + spec.doors[1]) / 2;
    for (const side of [-1, 1]) {
      const decal = new THREE.Mesh(buildCarSidePatch(spec, side, doorMid - 0.36, doorMid + 0.36, 0.53, 0.81, 0.003), doorDecalMat);
      chassisPivot.add(decal);
    }

    // 3. High-Detail Victorian licence plates on the raked bumpers, tilted to follow the fascias
    const vicPlateTex = createVicLicensePlateTexture();
    const vicPlateMat = new THREE.MeshStandardNodeMaterial({ map: vicPlateTex, roughness: 0.28 });
    for (const front of [true, false]) {
      const y = spec.plates[front ? 0 : 1];
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.008), vicPlateMat);
      plate.position.set(0, y, carTipZ(spec, y, front) + (front ? 0.003 : -0.003));
      plate.rotation.x = Math.atan((carTipZ(spec, y + 0.07, front) - carTipZ(spec, y - 0.07, front)) / 0.14);
      chassisPivot.add(plate);
    }

    // 3b. Brake, reverse & turn lights are lit by the taxi material from its carState uniform (see updateCar)
    const carState = taxiLoftMat.userData.carState;

    // 4. Steerable & Spinning 3D LatheGeometry Tyres + Recessed 5-Spoke Alloy Wheels
    const leftWheelGeo = buildSteerableWheelGeo(spec, -1);
    const rightWheelGeo = buildSteerableWheelGeo(spec, 1);
    const taxiWheelMat = createCarWheelMaterial({ wheelRadius: spec.wheelRadius });

    const wheels = [];
    const wheelCoords = [
      { side: -1, z: spec.wheelZ, isFront: true },
      { side: 1, z: spec.wheelZ, isFront: true },
      { side: -1, z: -spec.wheelZ, isFront: false },
      { side: 1, z: -spec.wheelZ, isFront: false }
    ];
    for (const wc of wheelCoords) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wc.side * spec.wheelX, spec.wheelRadius, wc.z);
      const tire = new THREE.Mesh(wc.side < 0 ? leftWheelGeo : rightWheelGeo, taxiWheelMat);
      tire.castShadow = true;
      tire.receiveShadow = true;
      steerPivot.add(tire);
      root.add(steerPivot);
      wheels.push({ steerPivot, tire, isFront: wc.isFront });
    }

    // 5. Ground contact shadow and paired headlight spotlights
    const carShadowGeo = new THREE.PlaneGeometry(2.22, 5.05);
    carShadowGeo.rotateX(-Math.PI * 0.5);
    const carShadow = new THREE.Mesh(carShadowGeo, createContactShadowMaterial());
    carShadow.position.set(0, 0.02, 0.0);
    carShadow.renderOrder = 998;
    root.add(carShadow);

    const headLights = [];
    for (const side of [-1, 1]) {
      const spot = createVehicleHeadlight();
      placeVehicleHeadlight(spot, spec, side);
      chassisPivot.add(spot, spot.target);
      headLights.push(spot);
    }
    const headSpill = createHeadlampSpill(chassisPivot, spec.zFront, spec.headlight[0]);

    this.scene.add(root);

    const carEntity = {
      type: 'car',
      label: 'Melbourne Taxi',
      mesh: root,
      chassisPivot,
      carState,
      headLights,
      headSpill,
      wheels,
      position: new THREE.Vector3(SPAWN_X + 3.6, 0.0, SPAWN_Z + 12),
      prevX: 3.6,
      prevZ: SPAWN_Z + 12,
      heading: 0,
      speed: 0,
      vx: 0,
      vz: 0,
      angularVel: 0,
      pitchVel: 0,
      rollVel: 0,
      heaveY: 0,
      heaveVel: 0,
      lastCollisionSpark: null,
      steerAngle: 0,
      wheelSpin: 0,
      cameraTargetOffset: new THREE.Vector3(0, 0.96, 0),
      chaseDistance: 6.9,
      chaseHeight: 2.12
    };
    initNitro(carEntity); // nitro (0..1), nitroActive and addNitro(amount), see js/nitro.js
    return carEntity;
  }

  // =========================================================================
  // 3. CYCLIST (3D LOFTED RIDER + ROAD/CITI BICYCLE)
  // =========================================================================
  createCyclistEntity() {
    const root = new THREE.Group();
    root.name = 'PlayerCyclist';

    const leanPivot = new THREE.Group();
    root.add(leanPivot);

    const frameMat = createCarPaintMaterial(0x0078e8);
    const tireMat = new THREE.MeshStandardNodeMaterial({
      color: 0x181a1e,
      roughness: 0.60
    });
    const chromeMat = new THREE.MeshStandardNodeMaterial({
      color: 0xe0e8f0,
      roughness: 0.16,
      metalness: 0.78
    });
    const shortsMat = new THREE.MeshStandardNodeMaterial({
      color: 0x1c2028,
      roughness: 0.55
    });
    const helmetMat = new THREE.MeshStandardNodeMaterial({
      color: 0xf4f7fb,
      emissive: 0x181c22,
      roughness: 0.22,
      metalness: 0.25
    });

    const wheelTorusGeo = new THREE.TorusGeometry(0.35, 0.038, 12, 24);
    wheelTorusGeo.rotateY(Math.PI * 0.5);
    const rimTorusGeo = new THREE.TorusGeometry(0.31, 0.018, 8, 24);
    rimTorusGeo.rotateY(Math.PI * 0.5);

    const frontWheel = new THREE.Mesh(wheelTorusGeo, tireMat);
    frontWheel.add(new THREE.Mesh(rimTorusGeo, chromeMat));
    frontWheel.position.set(0, 0.38, 0.58);
    leanPivot.add(frontWheel);

    const rearWheel = new THREE.Mesh(wheelTorusGeo, tireMat);
    rearWheel.add(new THREE.Mesh(rimTorusGeo, chromeMat));
    rearWheel.position.set(0, 0.38, -0.58);
    leanPivot.add(rearWheel);

    // Rear red LED safety strobe on seatpost
    const tailLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 8, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0xff1e26 })
    );
    tailLed.position.set(0, 0.86, -0.32);
    leanPivot.add(tailLed);

    const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 10), frameMat);
    topTube.rotation.x = Math.PI * 0.46;
    topTube.position.set(0, 0.78, 0.04);
    leanPivot.add(topTube);

    const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 10), frameMat);
    downTube.rotation.x = Math.PI * 0.28;
    downTube.position.set(0, 0.58, 0.16);
    leanPivot.add(downTube);

    const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.64, 10), frameMat);
    seatTube.rotation.x = -0.22;
    seatTube.position.set(0, 0.66, -0.22);
    leanPivot.add(seatTube);

    const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.16, 8, 10), shortsMat);
    saddle.rotation.x = Math.PI * 0.5;
    saddle.scale.set(1.15, 1.0, 0.55);
    saddle.position.set(0, 0.96, -0.28);
    leanPivot.add(saddle);

    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.68, 10), chromeMat);
    fork.rotation.x = -0.24;
    fork.position.set(0, 0.68, 0.48);
    leanPivot.add(fork);

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 10), chromeMat);
    handlebar.rotation.z = Math.PI * 0.5;
    handlebar.position.set(0, 0.98, 0.40);
    leanPivot.add(handlebar);

    // Pedal cranks at the bottom bracket (they turn with the pedal phase, the pedals stay level)
    const bikeFrame = {
      seat: new THREE.Vector3(0, 0.98, -0.28),
      bars: new THREE.Vector3(0, 0.98, 0.4),
      gripHalf: 0.22,
      bracket: new THREE.Vector3(0, 0.34, -0.145),
      crankLength: 0.17
    };
    const crankPivot = new THREE.Group();
    crankPivot.position.copy(bikeFrame.bracket);
    const crankGeo = new THREE.BoxGeometry(0.016, bikeFrame.crankLength, 0.03).translate(0, -bikeFrame.crankLength / 2, 0);
    const pedalGeo = new THREE.BoxGeometry(0.09, 0.018, 0.07);
    const pedals = [];
    for (const side of [1, -1]) {
      const arm = new THREE.Group();
      arm.rotation.x = side > 0 ? 0 : Math.PI;
      const crank = new THREE.Mesh(crankGeo, chromeMat);
      crank.position.x = side * 0.065;
      const pedal = new THREE.Mesh(pedalGeo, tireMat);
      pedal.position.set(side * 0.1, -bikeFrame.crankLength, 0);
      arm.add(crank, pedal);
      crankPivot.add(arm);
      pedals.push(pedal);
    }
    leanPivot.add(crankPivot);

    // Skinned rider (see pedestrians.js), posed every frame with its hands on the grips and feet on the pedals; the
    // helmet rides on its head
    const riderCrowd = new PersonCrowd(1, { farDistance: Infinity });
    riderCrowd.meshes.forEach((m) => this.scene.add(m));
    const riderRig = new PersonRig({ seed: 12.8, scale: 1.0, girth: 0.97, hair: 0.1 });
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), helmetMat);
    helmet.scale.set(0.95, 0.68, 1.28);
    this.scene.add(helmet);

    const bikeShadowGeo = new THREE.PlaneGeometry(0.85, 2.25);
    bikeShadowGeo.rotateX(-Math.PI * 0.5);
    const bikeShadow = new THREE.Mesh(bikeShadowGeo, createContactShadowMaterial());
    bikeShadow.position.set(0, 0.02, 0.0);
    bikeShadow.renderOrder = 998;
    root.add(bikeShadow);

    const headLight = new THREE.SpotLight(0xf2f7ff, 0, 20, 0.34, 0.76, 1.25);
    headLight.position.set(0, 1.32, 0.62);
    headLight.target.position.set(0, 0.0, 7.6);
    leanPivot.add(headLight, headLight.target);

    this.scene.add(root);

    return {
      type: 'cyclist',
      label: 'Cyclist',
      mesh: root,
      leanPivot,
      frontWheel,
      rearWheel,
      crankPivot,
      pedals,
      bikeFrame,
      riderCrowd,
      riderRig,
      helmet,
      headLight,
      position: new THREE.Vector3(SPAWN_X + 5.2, 0.0, SPAWN_Z - 8),
      heading: 0,
      speed: 0,
      leanAngle: 0,
      pedalPhase: 0,
      cameraTargetOffset: new THREE.Vector3(0, 1.35, 0),
      chaseDistance: 4.8,
      chaseHeight: 2.05
    };
  }

  // =========================================================================
  // 4. HELICOPTER (3D LOFTED MANHATTAN SIGHTSEEING TWIN-TURBINE CHOPPER)
  // =========================================================================
  createHelicopterEntity() {
    const root = new THREE.Group();
    root.name = 'PlayerHelicopter';

    const tiltPivot = new THREE.Group();
    root.add(tiltPivot);

    const heliLoftMat = createLoftedHelicopterMaterial();
    const blurDiscMat = new THREE.MeshBasicNodeMaterial({
      color: 0xc8d8e8,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    // 1. 3D Lofted Monocoque Fuselage + Tailboom + Twin-Turbine Cowling + Swept Fin + Stabilizers + Tubular Skids
    const heliBodyGeo = buildHelicopterBodyGeometry();
    const heliBodyMesh = new THREE.Mesh(heliBodyGeo, heliLoftMat);
    heliBodyMesh.castShadow = true;
    heliBodyMesh.receiveShadow = true;
    tiltPivot.add(heliBodyMesh);

    // 2. 4-Blade Main Rotor Assembly with Swashplate, Hub Dome & Yellow Safety Blade Tips
    const mainRotorPivot = new THREE.Group();
    mainRotorPivot.position.set(0, 2.66, -0.35);
    const mainRotorGeo = buildHelicopterMainRotorGeometry();
    const mainRotorMesh = new THREE.Mesh(mainRotorGeo, heliLoftMat);
    mainRotorMesh.castShadow = true;
    mainRotorPivot.add(mainRotorMesh);

    const blurDisc = new THREE.Mesh(new THREE.CylinderGeometry(4.85, 4.85, 0.015, 32), blurDiscMat);
    mainRotorPivot.add(blurDisc);
    tiltPivot.add(mainRotorPivot);

    // 3. 4-Blade Tail Rotor Assembly on Swept Vertical Fin
    const tailRotorPivot = new THREE.Group();
    tailRotorPivot.position.set(0.18, 2.02, -5.62);
    const tailRotorGeo = buildHelicopterTailRotorGeometry();
    const tailRotorMesh = new THREE.Mesh(tailRotorGeo, heliLoftMat);
    tailRotorPivot.add(tailRotorMesh);
    tiltPivot.add(tailRotorPivot);

    // 4. FAA Port (Red), Starboard (Green) & Anti-Collision Fin Beacon (Red) Navigation Strobes
    const navRed = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 8, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0xff2b2b })
    );
    navRed.position.set(-1.09, 1.54, -4.35);
    const navGreen = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 8, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0x22ff66 })
    );
    navGreen.position.set(1.09, 1.54, -4.35);
    const navTail = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, 8, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0xff3b2b })
    );
    navTail.position.set(0, 2.84, -6.04);
    tiltPivot.add(navRed, navGreen, navTail);

    this.scene.add(root);

    return {
      type: 'helicopter',
      label: 'Sightseeing Helicopter',
      mesh: root,
      tiltPivot,
      mainRotorPivot,
      tailRotorPivot,
      position: new THREE.Vector3(SPAWN_X - 110, 96, SPAWN_Z - 60),
      heading: 0.62,
      speed: 0,
      verticalSpeed: 0,
      pitchAngle: 0,
      rollAngle: 0,
      cameraTargetOffset: new THREE.Vector3(0, 1.55, 0),
      chaseDistance: 11.4,
      chaseHeight: 3.3
    };
  }

  // On a raised curb island (city-config.js BLOCKS: the real blocks, malls & plazas), not in a park
  isPointOnSidewalk(x, z) {
    const b = blockAt(x, z);
    return !!b && !(b.park > 0.6 && !b.median);
  }

  getGroundHeight(x, z, mode = 'person', y = undefined) {
    // extra surfaces other modules lay down (St Kilda Pier's deck, js/stkilda.js; the Yarra's bridges, js/bridges.js,
    // whose footpaths are raised for people only, hence the mode; the freeways' decks and tunnels, js/freeways.js, which
    // are layered and need the height `y` of whoever asks: without it they leave it to the ground)
    if (this.extraGround) for (const f of this.extraGround) { const h = f(x, z, mode, y); if (h !== null) return h; }
    // Inside Central Park (5th Ave to Central Park West, 59th St to 110th St)
    const cp = CENTRAL_PARK_BOUNDS;
    // (everything below sits on the terrain, js/terrain.js: `?flat` makes it 0 again)
    const t = terrainHeight(x, z);
    if (x > cp.minX && x < cp.maxX && z > cp.minZ && z < cp.maxZ) {
      return t + 1.24;
    }
    if (mode === 'person') {
      const b = blockAt(x, z);
      if (!b) return t;
      if (!(b.park > 0.6 && !b.median)) return t + ISLAND_BOUNDS.sidewalkHeight;
      // a park: on its paved walk (0.26 m) or up on the lawn bed (0.41 m), not down at road level inside the grass
      // (js/city-grid.js section 4 lays them; Albert Park's open grass is level with its roads)
      if (b.area > 250 && this.parkGroundHeight && !(x > ALBERT_PARK.minX && x < ALBERT_PARK.maxX && z > ALBERT_PARK.minZ && z < ALBERT_PARK.maxZ)) return t + this.parkGroundHeight(x, z);
      return t;
    }
    return t;
  }

  // Static colliders within `r` of (x, z), kept in their original order and indexed once into 48 m cells.
  nearColliders(x, z, r) {
    const CELL = 48;
    const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);
    if (!this._colliderCells) {
      this._colliderCells = new Map();
      this.colliders.forEach((c, i) => {
        c._order = i;
        for (let ix = Math.floor(c.minX / CELL); ix <= Math.floor(c.maxX / CELL); ix++) {
          for (let iz = Math.floor(c.minZ / CELL); iz <= Math.floor(c.maxZ / CELL); iz++) {
            const k = key(ix, iz);
            let list = this._colliderCells.get(k);
            if (!list) this._colliderCells.set(k, (list = []));
            list.push(c);
          }
        }
      });
      this._nearList = [];
      this._nearStamp = 0;
    }
    const out = this._nearList;
    out.length = 0;
    const stamp = ++this._nearStamp;
    for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
      for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
        const list = this._colliderCells.get(key(ix, iz));
        if (!list) continue;
        for (const c of list) {
          if (c._seen === stamp) continue;
          c._seen = stamp;
          out.push(c);
        }
      }
    }
    if (out.length > 1) out.sort((a, b) => a._order - b._order);
    return out;
  }

  resolveHorizontalCollision(pos, radius, carEntity = null, entity = carEntity) {
    // The detailed island (the helicopter may roam out over the harbour & the boroughs)
    const heli = this.activeMode === 'helicopter';
    const m = heli ? 6000 : 0;
    pos.x = Math.max(ISLAND_BOUNDS.minX - m, Math.min(ISLAND_BOUNDS.maxX + m, pos.x));
    pos.z = Math.max(ISLAND_BOUNDS.minZ + (heli ? -6000 : 30), Math.min(ISLAND_BOUNDS.maxZ + m, pos.z));
    if (this.activeMode !== 'helicopter' && getIslandBoundsAtZ) {
      const shore = getIslandBoundsAtZ(pos.z);
      const minShoreX = shore.westX + 8.0;
      const maxShoreX = shore.eastX - 8.0;
      if (pos.x < minShoreX) {
        pos.x = minShoreX;
        if (carEntity && carEntity.speed) carEntity.speed *= 0.4;
      } else if (pos.x > maxShoreX) {
        pos.x = maxShoreX;
        if (carEntity && carEntity.speed) carEntity.speed *= 0.4;
      }
    }

    const body = collisionBody(this.activeMode, radius, carEntity ? carEntity.heading : 0);
    const { sin: sinH, cos: cosH, extX, extZ } = body;
    const contact = this._buildingContact ??= { nx: 0, nz: 0, depth: 0 };

    const reach = Math.max(extX, extZ) + 6;
    let gx = pos.x;
    let gz = pos.z;
    let near = this.nearColliders(gx, gz, reach);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (buildingContact(c, pos.x, pos.y, pos.z, body, contact)) {
        const { nx, nz, depth } = contact;
        pos.x += nx * depth;
        pos.z += nz * depth;

        if (this._collisionListener && entity && entity.type !== 'person') {
          const sin = carEntity ? sinH : Math.sin(entity.heading);
          const cos = carEntity ? cosH : Math.cos(entity.heading);
          const approachSpeed = -((sin * entity.speed + (entity.vx || 0)) * nx + (cos * entity.speed + (entity.vz || 0)) * nz);
          const support = carEntity ? Math.abs(nx * cos - nz * sin) * 0.86 + Math.abs(nx * sin + nz * cos) * 2.18 : radius;
          this.reportCollision(entity, c, 'building', pos.x - nx * support, pos.y + (heli ? 1.1 : 0.56), pos.z - nz * support,
            nx, 0, nz, approachSpeed);
        }

        if (carEntity) {
          const totalVx = sinH * carEntity.speed + (carEntity.vx || 0);
          const totalVz = cosH * carEntity.speed + (carEntity.vz || 0);
          const vn = -(totalVx * nx + totalVz * nz);
          if (vn > 0.5) {
            const headOn = Math.abs(sinH * nx + cosH * nz);
            const sideDot = cosH * nx - sinH * nz;
            if (headOn > 0.72) {
              // head on: the car stops dead with a small knock back (at most 1.5 m/s, whatever the speed: it used to
              // bounce back at a quarter of its speed plus a push off the wall, and coast backwards for many seconds)
              const slipN = (carEntity.vx || 0) * nx + (carEntity.vz || 0) * nz;
              if (slipN < 0) { carEntity.vx -= nx * slipN; carEntity.vz -= nz * slipN; } // (no slip into the wall)
              carEntity.speed = -Math.sign(carEntity.speed) * Math.min(1.5, Math.abs(carEntity.speed) * 0.08);
            } else {
              carEntity.vx = (carEntity.vx || 0) + nx * vn * 0.42;
              carEntity.vz = (carEntity.vz || 0) + nz * vn * 0.42;
              carEntity.speed *= (1.0 - 0.62 * headOn);
              carEntity.angularVel = (carEntity.angularVel || 0) + sideDot * (sinH * nx + cosH * nz >= 0 ? -1 : 1) * Math.min(3.2, vn * 0.22);
            }
            carEntity.pitchVel = (carEntity.pitchVel || 0) + (sinH * nx + cosH * nz) * Math.min(14.0, vn) * 0.16;
            carEntity.rollVel = (carEntity.rollVel || 0) - sideDot * Math.min(14.0, vn) * 0.22;
            carEntity.heaveVel = (carEntity.heaveVel || 0) + Math.min(1.4, vn * 0.11);
            if (vn > 2.2) {
              carEntity.lastCollisionSpark = {
                x: pos.x - nx * extX * 0.92,
                y: 0.56,
                z: pos.z - nz * extZ * 0.92,
                nx,
                nz,
                speed: vn
              };
            }
          }
        }

        // A push that carried it far from where the candidates were gathered (dropped inside a building): gather
        // them again around where it is now, carrying on in the same order
        if (Math.abs(pos.x - gx) > 5 || Math.abs(pos.z - gz) > 5) {
          gx = pos.x;
          gz = pos.z;
          const order = c._order;
          near = this.nearColliders(gx, gz, reach);
          i = -1;
          while (i + 1 < near.length && near[i + 1]._order <= order) i++;
        }
      }
    }
  }

  // Pose the skinned characters once every entity has moved: the pedestrian's rig walks (or runs, turns, jumps) it to
  // where it now is, planting its feet on the ground; the cyclist sits on the bike, hands on the grips, feet on the
  // pedals, helmet on its head
  poseCharacters(dt, focusPos = null) {
    const focus = focusPos || this.getActiveEntity()?.position;
    const maxDistSq = 320 * 320;

    const p = this.entities.person;
    if (p) {
      const dx = focus ? p.position.x - focus.x : 0;
      const dz = focus ? p.position.z - focus.z : 0;
      if (this.activeMode === 'person' && p.castModel) {
        // the player's own character plays them (js/people.js): the procedural stand-in draws nothing
        p._charHidden = false;
        if (p.mesh) p.mesh.visible = true;
        p.rig.placed = false;
        p.crowd.begin();
        p.crowd.end();
      } else if (this.activeMode === 'person') {
        p._charHidden = false;
        if (p.mesh) p.mesh.visible = true;
        const air = p.position.y - this.getGroundHeight(p.position.x, p.position.z, 'person', p.position.y);
        p.rig.aim += ((this.aiming ? 1 : 0) - p.rig.aim) * Math.min(1, dt * 12);
        p.rig.update(dt, p.position.x, p.position.z, p.heading, personGround, this, air > 0.02 ? air : 0);
        p.crowd.begin();
        p.crowd.add(p.rig, 0);
        p.crowd.end();
      } else if (!p._charHidden) {
        p.rig.placed = false;
        p.crowd.begin();
        p.crowd.end();
        if (p.crowd.updates > 2) {
          if (p.mesh) p.mesh.visible = false;
          p._charHidden = true;
        }
      }
    }

    const b = this.entities.cyclist;
    if (b) {
      const dx = focus ? b.position.x - focus.x : 0;
      const dz = focus ? b.position.z - focus.z : 0;
      if (this.activeMode === 'cyclist' && b.castModel) {
        // the player's own character rides (js/people.js poses it on the saddle and moves the helmet): no stand-in
        b.riderCrowd.begin();
        b.riderCrowd.end();
        b._riderHidden = false;
        b._posedX = NaN;
      } else if (this.activeMode === 'cyclist' || dx * dx + dz * dz <= maxDistSq) {
        if (b.helmet) b.helmet.visible = true;
        const moved =
          this.activeMode === 'cyclist' ||
          b._riderHidden ||
          b._posedX !== b.position.x ||
          b._posedY !== b.position.y ||
          b._posedZ !== b.position.z ||
          b._posedH !== b.heading ||
          b._posedLean !== b.leanAngle ||
          b._posedPedal !== b.pedalPhase;
        b._riderHidden = false;
        if (moved) {
          b.riderRig.ride(b.leanPivot, b.pedalPhase, b.bikeFrame, b.riderMotion || null, b.riderStanding || 0, b.footDown || 0);
          b.riderCrowd.begin();
          b.riderCrowd.add(b.riderRig, 0);
          b.riderCrowd.end();
          b.helmet.quaternion.copy(b.riderRig.headQuaternion);
          b.helmet.position.set(0, 0.175, -0.012).applyQuaternion(b.helmet.quaternion).add(b.riderRig.headPosition);
          b._posedX = b.position.x;
          b._posedY = b.position.y;
          b._posedZ = b.position.z;
          b._posedH = b.heading;
          b._posedLean = b.leanAngle;
          b._posedPedal = b.pedalPhase;
        }
      } else if (!b._riderHidden) {
        b.riderCrowd.begin();
        b.riderCrowd.end();
        if (b.riderCrowd.updates > 2) {
          if (b.helmet) b.helmet.visible = false;
          b._riderHidden = true;
          b._posedX = NaN;
        }
      }
    }
  }

  update(dt, elapsed, focusPos = null) {
    const heli = this.entities.helicopter;
    heli.mainRotorPivot.rotation.y += dt * 24.0;
    heli.tailRotorPivot.rotation.x += dt * 32.0;

    if (this.activeMode === 'person') {
      this.updatePerson(dt, elapsed);
    } else {
      // In a vehicle the player rides along inside it (hidden, see poseCharacters)
      const p = this.entities.person;
      const v = this.getActiveEntity();
      p.position.set(v.position.x, Math.max(terrainHeight(v.position.x, v.position.z), v.position.y), v.position.z);
      p.heading = v.heading;
      p.speed = 0;
      p.verticalVel = 0;
    }

    if (this.activeMode === 'car') {
      this.updateCar(dt, elapsed);
    } else if (this.activeMode === 'cyclist') {
      this.updateCyclist(dt, elapsed);
    } else if (this.activeMode === 'helicopter') {
      this.updateHelicopter(dt, elapsed);
    }
    if (this.activeMode !== 'car' && this._nitroFx) { // out of the car: the boost stops and its flames fade
      const nc = this.entities.car;
      nc.nitroActive = false;
      this._nitroFx.update(nc, dt, this._nitroTime);
    }

    for (const key of Object.keys(this.entities)) {
      const e = this.entities[key];
      e.mesh.position.copy(e.position);
      e.mesh.rotation.y = e.heading;
    }
    // the car's tilt over kerbs (heading first, then the tilt in its own frame)
    const carEnt = this.entities.car;
    carEnt.mesh.rotation.order = 'YXZ';
    carEnt.mesh.rotation.x = carEnt.kerbPitch || 0;
    carEnt.mesh.rotation.z = carEnt.kerbRoll || 0;

    // Modulate clustered vehicle & bike lights by time of day (off during Midday & Golden Hour; fade in at Dusk & Night)
    const glow = cityUniforms && cityUniforms.uInteriorGlow ? cityUniforms.uInteriorGlow.value : 0.48;
    const beamScale = Math.min(1.28, Math.max(0.0, (glow - 0.60) * 1.45));
    const car = this.entities.car;
    if (car.headLights) {
      for (const spot of car.headLights) {
        // Accelerating does not change the headlamp output or range.
        spot.intensity = HEADLIGHTS.intensity * beamScale;
      }
    }
    car.headSpill?.(car.headLights?.[0]?.visible === false ? 0 : beamScale);
    const bike = this.entities.cyclist;
    if (bike.headLight) {
      const bikeActive = this.activeMode === 'cyclist';
      bike.headLight.intensity = bikeActive ? 115 * beamScale : 0;
    }

    this.poseCharacters(dt, focusPos);
  }

  // On foot, as in GTA: the movement keys (or the stick) go where the camera looks, jogging; Shift sprints and a light
  // touch of the stick walks. The body turns smoothly into the direction of travel (quicker when slow), eases up to
  // speed and slows into stops and sharp turns; with a gun drawn it faces the aim and moves at a walk.
  updatePerson(dt) {
    const p = this.entities.person;
    if (p.move) { stepMove(this, p, dt); return; } // a vault or a climb in progress (js/parkour.js): scripted
    if (p.stumble > 0) p.stumble = Math.max(0, p.stumble - dt);
    const WALK = 1.7, JOG = 5.4, SPRINT = 9.2; // (a quick jog and a real sprint: the city's blocks are long on foot)
    const fwd = (this.keys.forward || 0) - (this.keys.backward || 0);
    const side = (this.keys.right || 0) - (this.keys.left || 0);
    const mag = Math.min(1, Math.hypot(fwd, side));
    const camYaw = this.cameraYaw ?? p.heading;
    let targetSpeed = 0;
    if (mag > 0.05) {
      // camera-relative direction: forward (sin y, cos y), right (-cos y, sin y) in this frame (z points south)
      const mx = Math.sin(camYaw) * fwd - Math.cos(camYaw) * side;
      const mz = Math.cos(camYaw) * fwd + Math.sin(camYaw) * side;
      const moveYaw = Math.atan2(mx, mz);
      const gait = this.aiming ? this.aimSpeed : mag < 0.55 ? WALK : this.keys.sprint ? SPRINT : JOG;
      targetSpeed = gait * Math.max(mag, 0.35);
      if (this.aiming) {
        // strafing: face the aim, move any way (the speed is signed along the facing, sideways steps slide)
        p._strafeX = mx / (Math.hypot(mx, mz) || 1);
        p._strafeZ = mz / (Math.hypot(mx, mz) || 1);
      } else {
        let d = moveYaw - p.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const sp = Math.abs(p.speed);
        // momentum: the faster you go the wider you turn (10 rad/s from a stand, 3 at a sprint: a ~3 m arc)
        let turnRate = p.airborne ? PARKOUR.airTurn : 10 - 7 * Math.min(1, sp / SPRINT); // rad/s (a little air control)
        // a sharp reverse at a run: plant the feet and brake (skid), then pivot round once slow, rather than spinning on the spot
        if (Math.abs(d) > 2.0 && sp > 3.2 && !p.airborne) p._skid = true;
        if (p._skid && (sp < 1.4 || Math.abs(d) < 1.2)) p._skid = false;
        if (p._skid) { turnRate = 0.6; targetSpeed = 0; }
        else if (sp < 2) turnRate = 12; // (the pivot: slow, the body swings round quickly)
        p.heading += Math.sign(d) * Math.min(Math.abs(d), turnRate * dt);
        // slow into a sharp turn rather than skating round it
        if (!p._skid && Math.abs(d) > 1.6) targetSpeed *= 0.35;
      }
    } else p._skid = false;
    if (p.airborne && mag <= 0.05) targetSpeed = Math.abs(p.speed); // (no input in the air: the momentum carries on)
    if (this.aiming) {
      let d = this.aimYaw - p.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      p.heading += d * (1 - Math.exp(-dt * 32)); // (with the view, not after it)
    }
    const cur = Math.abs(p.speed);
    const speedUp = targetSpeed > cur;
    // Weight: a quick first step (7 m/s/s), then the push fades as the legs come up to speed (about 1 s to a jog, 2 to a full
    // sprint); stopping takes a couple of slowing steps (10 m/s/s, a sprint stops in ~4 m), a skid bites harder. Aiming stays snappy
    const rate = p.airborne ? PARKOUR.airAccel : this.aiming ? (speedUp ? 24 : 30) : speedUp ? 7 - 4.2 * Math.min(1, cur / SPRINT) : p._skid ? 15 : 10;
    const next = cur + Math.max(-rate * dt, Math.min(rate * dt, targetSpeed - cur));
    p.speed = next;
    let dirX = Math.sin(p.heading), dirZ = Math.cos(p.heading);
    if (this.aiming && p._strafeX !== undefined && (mag > 0.05 || cur > 0.05)) { dirX = p._strafeX; dirZ = p._strafeZ; } // (stopping, it slides on the way it was going)
    if (!this.aiming) { p._strafeX = dirX; p._strafeZ = dirZ; }
    p.position.x += dirX * p.speed * dt;
    p.position.z += dirZ * p.speed * dt;
    const bx = p.position.x, bz = p.position.z;
    this.resolveHorizontalCollision(p.position, 0.42);
    // vault / climb: a jump pressed at something, or running into it (probes run only then)
    if (!p.airborne && !this.ads && !this.jumpBlocked()) {
      const pressed = !!this.keys.jump && !p._jumpHeld;
      const hx = Math.sin(p.heading), hz = Math.cos(p.heading);
      let plan = null;
      if (pressed) plan = probe(this, p, hx, hz, mag > 0.05);
      else if (PARKOUR.autoVault && !this.aiming && mag > 0.05 && Math.abs(p.speed) >= PARKOUR.vaultMinSpeed && !p._skid &&
        (Math.hypot(p.position.x - bx, p.position.z - bz) > 1e-3 || bodyAhead(this, p, hx, hz))) plan = probe(this, p, hx, hz, false);
      if (plan) { startMove(p, plan); p._jumpHeld = !!this.keys.jump; p._jumpBuf = 0; return; }
    }

    this.updatePersonVertical(dt);
  }

  // Jump / gravity / landing (jump, vault and climb: js/parkour.js). Tunables live in PARKOUR (js/parkour.js).
  updatePersonVertical(dt) {
    const p = this.entities.person;
    const groundY = this.getGroundHeight(p.position.x, p.position.z, 'person', p.position.y);
    const floor = floorUnder(this, p, groundY);
    if (p.stumble > 0 && !p.airborne) p.speed *= Math.max(0, 1 - 2 * dt);
    const onGround = p.position.y <= floor + 0.02 && p.verticalVel <= 0.01;
    const jumpHeld = !!this.keys.jump;
    const pressed = jumpHeld && !p._jumpHeld;
    p._jumpHeld = jumpHeld;
    if (pressed) p._jumpBuf = PARKOUR.jumpBuffer;
    else p._jumpBuf = Math.max(0, (p._jumpBuf || 0) - dt);
    if (p._jumpBuf > 0 && onGround && !this.ads && !this.jumpBlocked()) {
      p.verticalVel = Math.sqrt(2 * PARKOUR.gravity * PARKOUR.jumpHeight);
      p._jumpBuf = 0;
    }
    // exact ballistic step, so the apex is the configured height at any frame rate
    const v0 = p.verticalVel;
    p.verticalVel = v0 - PARKOUR.gravity * dt;
    p.position.y += v0 * dt - 0.5 * PARKOUR.gravity * dt * dt;
    if (p.position.y < floor) {
      const impact = -p.verticalVel;
      p.position.y = floor;
      p.verticalVel = 0;
      if (impact > 1) this.onPersonLanded(impact);
    }
    // walking down a kerb or a stair the feet stay on it; only a real drop is a fall
    if (!p.airborne && v0 <= 0 && p.position.y > floor && p.position.y - floor < 0.26) { p.position.y = floor; p.verticalVel = 0; }
    p.airborne = p.position.y > floor + 0.05;
  }

  // No jumping in cut scenes, rooms' scripted walks, or while a sequence holds the player (seated, getting in)
  jumpBlocked() {
    if (this.noJump) return true;
    const cl = document.body.classList;
    return cl.contains('cinematic') || cl.contains('in-room') || !!this.jumpGate?.() || !!this.entities.person.move;
  }

  // A landing: `impact` m/s downward. Falls over ~4 m stumble, over ~8 m hurt (never fatal: 5 hp at least left)
  onPersonLanded(impact) {
    const p = this.entities.person;
    const drop = impact * impact / (2 * PARKOUR.gravity);
    p.landImpact = impact;
    if (drop > PARKOUR.stumbleDrop) {
      p.stumble = PARKOUR.stumbleTime;
      p.speed *= 0.4;
    }
    if (drop > PARKOUR.hurtDrop) this._fallListener?.(Math.min(PARKOUR.maxFallDamage, (drop - PARKOUR.hurtDrop) * PARKOUR.damagePerMetre), drop);
  }
  setFallListener(fn) { this._fallListener = fn; }

  updateCar(dt) {
    // the car's handling: its own (the sports car, js/gameplay.js) or the standard set
    const D0 = this.entities.car.drive || CAR_DRIVE;
    // wet roads (js/vehicle-specs.js): less grip, and the brakes bite less
    const wg = wetGrip(), wb = wetBrake();
    let D = wg < 1 ? { ...D0, brake: D0.brake * wb, grip: D0.grip * wg, cornering: D0.cornering * wg } : D0;
    if (dt <= 0) return;
    const c = this.entities.car;
    // Spike strip (js/roadblock.js sets c.flat = { t: seconds left }): the tyres are shredded. Half the top speed, half the
    // grip, weaker brakes, and the car shimmies about as it limps along
    if (c.flat && c.flat.t > 0) {
      c.flat.t -= dt;
      c.flat.ph = (c.flat.ph || 0) + dt * 11;
      D = { ...D, speed: D.speed * 0.45, grip: D.grip * 0.5, cornering: D.cornering * 0.55, brake: D.brake * 0.75 };
      const k = Math.min(1, Math.abs(c.speed) / 14);
      c.heading += Math.sin(c.flat.ph) * 0.22 * k * dt;
      c.rollVel = (c.rollVel || 0) + Math.sin(c.flat.ph * 1.3) * 0.9 * k * dt * 10;
      c.heaveVel = (c.heaveVel || 0) + Math.abs(Math.sin(c.flat.ph)) * 0.5 * k * dt * 10;
      if (Math.abs(c.speed) > D.speed) c.speed *= Math.max(0, 1 - dt * 0.9);
    } else if (c.flat) c.flat = null;

    let throttle = 0;
    if (this.keys.forward) throttle = this.keys.forward;
    else if (this.keys.backward) throttle = -this.keys.backward;

    let braking = c.speed * throttle < 0;

    // The handling model: Highvale's (js/highvale-handling.js, every player car by default), Skyline Run's
    // (js/skyline-handling.js, handling: 'skyline') or, with the GFX "Classic handling" setting, the old tyre loop below
    // (or the spec's classicHandling: the Mustang goes back to Skyline's). Highvale and Skyline replace the loop; the
    // kerbs, ground, lamps and wheels after it are shared.
    const mode = c.handlingMode = settings.get('classicHandling') ? (D0.classicHandling || 'classic') : (D0.handling || 'highvale');
    const skyline = mode === 'skyline' || mode === 'highvale';
    if (skyline) {
      c.prevX = c.position.x; c.prevZ = c.position.z;
      const collide = (e) => this.resolveHorizontalCollision(e.position, 1.35, e);
      const r = mode === 'highvale' ? stepHighvale(c, this.keys, dt, collide, highvaleInfo(D0)) : stepSkyline(c, this.keys, dt, collide);
      braking = r.braking;
      if (r.nitroOn || this._nitroFx) (this._nitroFx ||= createNitroFlames(this.scene)).update(c, dt, this._nitroTime = (this._nitroTime || 0) + dt);
    }

    // Nitrous (js/nitro.js): Shift / touch N2O / gamepad X with the throttle down. More thrust and a higher top speed.
    const nitroOn = !skyline && stepNitro(c, dt, !!(this.keys.nitro || this.keys.sprint), throttle, Math.abs(c.speed) / Math.max(1, D.speed));
    const DN = nitroOn ? nitroDrive(D, c._nitroDrive ||= {}) : D;
    if (!skyline && (nitroOn || this._nitroFx)) (this._nitroFx ||= createNitroFlames(this.scene)).update(c, dt, this._nitroTime = (this._nitroTime || 0) + dt);

    let steerInput = 0;
    if (this.keys.left) steerInput = this.keys.left;
    if (this.keys.right) steerInput = -this.keys.right;

    const prevX = skyline ? c.prevX : c.position.x;
    const prevZ = skyline ? c.prevZ : c.position.z;
    c.prevX = prevX;
    c.prevZ = prevZ;
    // Short steps keep grip, impacts and suspension consistent at different display rates.
    // (more sub-steps the faster it goes, so a fast car cannot step through a thin wall: under ~0.3 m per step)
    const steps = skyline ? 0 : Math.ceil(dt * Math.max(120, Math.abs(c.speed) * 3.5));
    const step = dt / steps;
    const steerResponse = 1 - Math.exp(-10 * step);
    const yawResponse = 1 - Math.exp(-8 * step);
    const tireResponse = 1 - Math.exp(-9 * step); // (the tyres kill sideways slip in ~0.1 s: was 0.25 s, too drifty)
    for (let i = 0; i < steps; i++) {
      const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
      const vx = sin * c.speed + c.vx, vz = cos * c.speed + c.vz;
      const forward = vx * sin + vz * cos;
      const sideways = vx * cos - vz * sin;
      // Space is the handbrake: the wheels lock, the car scrubs off speed hard (and the tail steps out in a corner)
      const pulling = !!this.keys.up;
      let speed = driveSpeed(forward, pulling ? 0 : throttle, step, DN);
      if (pulling) speed = Math.sign(speed) * Math.max(0, Math.abs(speed) - D.brake * 1.15 * step);
      const acceleration = (speed - forward) / step;
      // Braking and cornering share tire grip; air resistance does not use it.
      const tireAcceleration = acceleration + D.drag * forward * Math.abs(forward);
      // Grass: a little less grip than asphalt (0.8 at full grass), eased in and out by grassMix so a kerb crossing
      // doesn't jerk. Downforce: up to +30% grip as the car nears its top speed, so fast cars stay planted.
      const gm = c.grassMix || 0;
      const gripMax = D.grip * (1 - 0.2 * gm) * (1 + 0.3 * Math.min(1, Math.abs(forward) / D.speed));
      const grip = Math.sqrt(Math.max(0, gripMax ** 2 - tireAcceleration ** 2));
      // A handbrake slide preserves steering while reducing lateral grip; fade it out at low speed.
      // (the footbrake loosens the rear only a little: it used to count as a full handbrake and slid the car about)
      const handbrake = Math.max(forward * throttle < 0 ? 0.25 * Math.abs(throttle) * Math.min(1, Math.abs(forward) / 5) : 0,
        pulling ? Math.min(1, Math.abs(forward) / 6) : 0);
      const lateralGrip = grip * (1 - 0.7 * handbrake);
      const steeringGrip = grip + (gripMax - grip) * handbrake;

      // Full lock at parking speeds, progressively less steering at road speeds.
      // (the lock falls off with speed more gently than 1/v², so a fast car still turns into a corner)
      const turn = D.wheelbase * D.cornering;
      const v2 = Math.abs(speed) ** 1.75 * 1.6;
      const maxSteer = Math.atan(turn / Math.max(v2, turn / Math.tan(0.62)));
      c.steerAngle += (steerInput * maxSteer - c.steerAngle) * steerResponse;
      const yawLimit = steeringGrip / Math.max(2, Math.abs(speed));
      const targetYaw = Math.max(-yawLimit, Math.min(yawLimit, speed * Math.tan(c.steerAngle) / D.wheelbase));
      // Collision spin remains part of the yaw velocity; the tires gradually regain control.
      const yawStep = steeringGrip * 0.9 * step;
      c.angularVel += Math.max(-yawStep, Math.min(yawStep, (targetYaw - c.angularVel) * yawResponse));
      c.heading += c.angularVel * step;

      // Turning the chassis must not instantly rotate its momentum. Tires remove sideways slip
      // with a bounded force; longitudinal momentum, including impacts, stays in speed.
      const nextSin = Math.sin(c.heading), nextCos = Math.cos(c.heading);
      const worldX = sin * speed + cos * sideways;
      const worldZ = cos * speed - sin * sideways;
      c.speed = worldX * nextSin + worldZ * nextCos;
      const slip = worldX * nextCos - worldZ * nextSin;
      // (the turf bites sideways: the slide dies faster on grass, so there's no ice-like drift)
      const correction = Math.max(-lateralGrip * step, Math.min(lateralGrip * step, -slip * Math.min(1, tireResponse * (1 + 1.2 * gm))));
      c.vx = nextCos * (slip + correction);
      c.vz = -nextSin * (slip + correction);
      c.position.x += (nextSin * c.speed + c.vx) * step;
      c.position.z += (nextCos * c.speed + c.vz) * step;
      this.resolveHorizontalCollision(c.position, 1.35, c);

      // Weight transfer: the nose dips under braking and the tail squats on the throttle (D.pitch, radians at full
      // acceleration); the body rolls out of a corner with the lateral acceleration (D.roll, radians per g)
      const targetPitch = -Math.max(-1, Math.min(1, acceleration / D.acceleration)) * (D.pitch ?? 0.026);
      const targetRoll = Math.max(-0.12, Math.min(0.12, c.speed * c.angularVel / 9.81 * (D.roll ?? 0.04)));
      c.pitchVel += ((targetPitch - c.chassisPivot.rotation.x) * 68 - c.pitchVel * 11.2) * step;
      c.rollVel += ((targetRoll - c.chassisPivot.rotation.z) * 68 - c.rollVel * 11.2) * step;
      c.chassisPivot.rotation.x = Math.max(-0.22, Math.min(0.22, c.chassisPivot.rotation.x + c.pitchVel * step));
      c.chassisPivot.rotation.z = Math.max(-0.26, Math.min(0.26, c.chassisPivot.rotation.z + c.rollVel * step));
      c.heaveVel += (-c.heaveY * 85 - c.heaveVel * 12) * step;
      c.heaveY = Math.max(-0.08, Math.min(0.14, c.heaveY + c.heaveVel * step));
    }
    // Kerbs: each wheel stands on the road or up on the raised footpath (or a kerb island); the body rides at their
    // mean height and tilts with the difference front to back and side to side, so the car climbs onto the pavement
    // and drops off it again, with a jolt (and a little lost speed) as a wheel goes over the kerb
    {
      const SW = ISLAND_BOUNDS.sidewalkHeight;
      const fx = Math.sin(c.heading), fz = Math.cos(c.heading), lx = Math.cos(c.heading), lz = -Math.sin(c.heading);
      // grass (a park's lawn): the wheels sink into the turf (lawn top 0.41 m, 0.1 m down into it)
      let grass = 0;
      // on a freeway's deck, ramp or tunnel floor (js/freeways.js): no kerbs or grass, its own height under each wheel
      const layer = this.layerHeight ? this.layerHeight(c.position.x, c.position.z, c.position.y) : null;
      const at = (along, side) => {
        if (layer !== null) return 0;
        const wx = c.position.x + fx * along + lx * side, wz = c.position.z + fz * along + lz * side;
        // the Albert Park race track: asphalt, at its own height (over the grass where it leaves the roads)
        const track = trackHeight(wx, wz, 1.3);
        const b = blockAt(wx, wz);
        // (where the real road is narrower than the track, its edge wheels ride up on the kerb, but never count as grass)
        const openPark = wx > ALBERT_PARK.minX && wx < ALBERT_PARK.maxX && wz > ALBERT_PARK.minZ && wz < ALBERT_PARK.maxZ;
        if (track !== null) return Math.max(track, !b ? 0 : b.park > 0.6 && !b.median ? (openPark ? 0 : 0.31) : SW);
        if (!b) return 0;
        if (b.park > 0.6 && !b.median) { grass++; return openPark ? 0 : 0.31; } // Albert Park's grass is level with the road
        return SW;
      };
      const fl = at(1.3, 0.78), fr = at(1.3, -0.78), bl = at(-1.3, 0.78), br = at(-1.3, -0.78);
      // the terrain under each wheel: the body rides at its mean and pitches and rolls with the slope
      const th = (along, side) => {
        const wx = c.position.x + fx * along + lx * side, wz = c.position.z + fz * along + lz * side;
        if (layer === null) return terrainHeight(wx, wz);
        const h = this.layerHeight(wx, wz, c.position.y);
        return h === null ? layer : h;
      };
      const tfl = th(1.3, 0.78), tfr = th(1.3, -0.78), tbl = th(-1.3, 0.78), tbr = th(-1.3, -0.78);
      // On the grass the car digs in: it loses speed (more the faster it goes), grip drops and it bounces about
      c.onGrass = grass >= 2;
      // grassMix eases to 1 on the turf and back to 0 on the road (~0.15 s), so grip and drag blend across the kerb
      const gmTarget = grass / 4;
      c.grassMix = (c.grassMix || 0) + (gmTarget - (c.grassMix || 0)) * Math.min(1, dt * 9);
      if (c.grassMix > 0.01) {
        // a little drag always; lifting off the throttle on grass settles the car in about a second
        const lifted = !(this.keys.forward || this.keys.backward);
        const gm = c.grassMix;
        c.speed *= Math.max(0, 1 - dt * gm * (0.35 + 0.012 * Math.abs(c.speed) + (lifted ? 1.1 : 0)));
        const lat = Math.exp(-dt * gm * 2.5);
        c.vx *= lat; c.vz *= lat;
      }
      if (c.onGrass && Math.abs(c.speed) > 0.5) {
        c.heaveVel += (Math.random() - 0.5) * Math.min(1.2, Math.abs(c.speed) * 0.05);
        c.rollVel += (Math.random() - 0.5) * Math.min(0.8, Math.abs(c.speed) * 0.03);
      }
      const wheelsUp = (fl > 0) + (fr > 0) + (bl > 0) + (br > 0);
      if (c._wheelsUp !== undefined && wheelsUp !== c._wheelsUp && Math.abs(c.speed) > 1) {
        const hit = Math.min(1.8, Math.abs(c.speed) * 0.09);
        c.heaveVel += hit;
        c.pitchVel += (wheelsUp > c._wheelsUp ? -1 : 1) * Math.sign(c.speed) * hit * 0.6;
        c.speed *= 0.97;
      }
      c._wheelsUp = wheelsUp;
      const k = Math.min(1, dt * 18);
      // The road itself is followed exactly (it is smooth: js/terrain.js, js/freeway-smooth.js), so the wheels neither hang
      // over it downhill nor sink into it; only a kerb, or a step no road's slope explains, is eased over (~0.1 s)
      const kerbs = (fl + fr + bl + br) / 4, road = (tfl + tfr + tbl + tbr) / 4;
      c.kerbY = (c.kerbY ?? kerbs) + (kerbs - (c.kerbY ?? kerbs)) * k;
      const rise = road - (c._roadY ?? road);
      if (Math.abs(rise) > 0.02 + 0.2 * Math.hypot(c.position.x - (c._roadX ?? prevX), c.position.z - (c._roadZ ?? prevZ))) c._roadStep = Math.max(-1, Math.min(1, (c._roadStep || 0) - rise));
      c._roadStep = (c._roadStep || 0) * (1 - k);
      c._roadY = road; c._roadX = c.position.x; c._roadZ = c.position.z;
      c.rideY = road + c.kerbY + c._roadStep;
      // front up = nose up (negative x rotation); left (+x in the car's frame) up = positive z rotation
      c.kerbPitch = (c.kerbPitch || 0) + (-Math.atan2((fl + tfl + fr + tfr - bl - tbl - br - tbr) / 2, 2.6) - (c.kerbPitch || 0)) * k;
      c.kerbRoll = (c.kerbRoll || 0) + (Math.atan2((fl + tfl + bl + tbl - fr - tfr - br - tbr) / 2, 1.56) - (c.kerbRoll || 0)) * k;
    }
    c.position.y = Math.max(this.getGroundHeight(c.position.x, c.position.z, 'car', c.position.y) + Math.min(0, c._roadStep), c.rideY);
    c.chassisPivot.position.y = c.heaveY;

    if (c.carState) {
      c.carState.value.x = braking ? 1 : 0;
      c.carState.value.w = c.speed < -0.2 ? 1 : 0;
    }

    const forwardDist = (c.position.x - prevX) * Math.sin(c.heading) + (c.position.z - prevZ) * Math.cos(c.heading);
    const rawWheelStep = forwardDist / 0.35;
    const wheelStep = Math.sign(rawWheelStep) * Math.min(Math.abs(rawWheelStep), 0.48);
    c.wheelSpin = (c.wheelSpin + wheelStep) % (Math.PI * 2);
    for (const w of c.wheels) {
      w.tire.rotation.x = c.wheelSpin + (w.isFront ? 0.0 : 0.55);
      if (w.isFront) {
        w.steerPivot.rotation.y = c.steerAngle;
      }
    }
  }

  updateCyclist(dt) {
    const b = this.entities.cyclist;

    let throttle = 0;
    if (this.keys.forward) throttle = this.keys.forward;
    else if (this.keys.backward) throttle = -0.6 * this.keys.backward;

    b.speed = driveSpeed(b.speed, throttle, dt, BICYCLE_DRIVE);

    let turnInput = 0;
    if (this.keys.left) turnInput = this.keys.left;
    if (this.keys.right) turnInput = -this.keys.right;

    if (Math.abs(b.speed) > 0.15) {
      const dirSign = b.speed >= 0 ? 1 : -1;
      b.heading += turnInput * 2.15 * dirSign * dt;
    }

    b.position.x += Math.sin(b.heading) * b.speed * dt;
    b.position.z += Math.cos(b.heading) * b.speed * dt;
    this.resolveHorizontalCollision(b.position, 0.65, null, b);
    b.position.y = this.getGroundHeight(b.position.x, b.position.z, 'cyclist');

    // Lean into the turn from the lateral acceleration (rezvivo RiderDynamics roll target, procedural-rider.js)
    const lateralAccel = turnInput * 2.15 * b.speed * (b.speed >= 0 ? 1 : -1);
    const turnLean = advanceTurnLean(b.turnLean || (b.turnLean = { lean: 0, vel: 0 }), dt, lateralAccel, 0, b.riderStanding || 0);
    b._turnLean = -Math.max(-0.5, Math.min(0.5, turnLean * 0.8)); // roll ~ v^2 * curvature (lateral accel), clamped

    const wheelDelta = (b.speed / 0.35) * dt;
    b.frontWheel.rotation.x += wheelDelta;
    b.rearWheel.rotation.x += wheelDelta;

    // The cranks turn with the rear wheel through the gears while pedalling (~110 rpm at cruising speed) and
    // freewheel otherwise; the rider's feet follow the pedals (see poseCharacters)
    if (throttle > 0 && wheelDelta > 0) b.pedalPhase += wheelDelta / 3.2;

    // Rider motion layer (rezvivo RiderMotion): out of the saddle on a climb or a hard sprint, seated otherwise,
    // sway and spine twist with each pedal stroke, and breathing that follows the effort
    const slope = b._lastGroundY === undefined || dt <= 0 ? 0 : (b.position.y - b._lastGroundY) / Math.max(0.05, Math.abs(b.speed) * dt);
    b._lastGroundY = b.position.y;
    b._slope = (b._slope || 0) + (slope - (b._slope || 0)) * Math.min(1, dt * 3);
    const pedalling = throttle > 0 && b.speed > 0.5;
    const climb = pedalling ? Math.max(0, Math.min(1, (b._slope - 0.05) / 0.05)) : 0;
    const sprintAmt = pedalling ? Math.max(0, Math.min(1, (b.speed - 9) / 3)) : 0;
    const standTarget = Math.max(climb, sprintAmt);
    b.riderStanding = (b.riderStanding || 0) + (standTarget - (b.riderStanding || 0)) * Math.min(1, dt * 2.5);
    const cadenceRpm = pedalling && dt > 0 ? (wheelDelta / 3.2 / dt) * 60 / (2 * Math.PI) : 0;
    const effort = pedalling ? Math.min(2, 0.5 + climb + sprintAmt * 0.8 + (b.speed / 19) * 0.3) : 0.2;
    advanceBreathing(b.breath || (b.breath = { load: 0.2, phase: 0 }), dt, effort);
    const profile = blendProfile(RIDER_PROFILES.seated, sprintAmt > climb ? RIDER_PROFILES.sprint : RIDER_PROFILES.climb, b.riderStanding, b._profile || (b._profile = {}));
    b.riderMotion = evaluateRiderMotion(profile, b.pedalPhase / (2 * Math.PI), b.breath.phase, cadenceRpm, effort, 0.07, 0.045, b.riderMotion || createMotionFrame());
    // Standing hard on the pedals rocks the bike side to side (RiderMotion bikeLean); a stop puts a foot down
    const footTarget = b.speed < 0.4 && throttle <= 0 ? 1 : 0;
    b.footDown = (b.footDown || 0) + (footTarget - (b.footDown || 0)) * Math.min(1, dt * 4);
    b.leanAngle = b._turnLean + b.riderMotion.bikeLean * (1 + 2.5 * b.riderStanding) - 0.07 * b.footDown;
    b.leanPivot.rotation.z = b.leanAngle;
    b.crankPivot.rotation.x = b.pedalPhase;
    for (const pedal of b.pedals) pedal.rotation.x = -b.pedalPhase;
  }

  updateHelicopter(dt, elapsed) {
    const h = this.entities.helicopter;
    const maxHorizSpeed = 140.0;
    const maxVertSpeed = 34.0;

    let fwdInput = 0;
    if (this.keys.forward) fwdInput = this.keys.forward;
    else if (this.keys.backward) fwdInput = -this.keys.backward;

    let yawInput = 0;
    if (this.keys.left) yawInput = this.keys.left;
    if (this.keys.right) yawInput = -this.keys.right;

    let vertInput = 0;
    if (this.keys.up) vertInput = this.keys.up;
    else if (this.keys.down) vertInput = -this.keys.down;

    if (fwdInput !== 0) {
      h.speed += fwdInput * 75.0 * dt;
      h.speed = Math.max(-maxHorizSpeed * 0.6, Math.min(maxHorizSpeed, h.speed));
    } else {
      h.speed *= Math.max(0, 1 - dt * 1.8);
    }

    if (vertInput !== 0) {
      h.verticalSpeed += vertInput * 48.0 * dt;
      h.verticalSpeed = Math.max(-maxVertSpeed, Math.min(maxVertSpeed, h.verticalSpeed));
    } else {
      h.verticalSpeed *= Math.max(0, 1 - dt * 3.5);
    }

    h.heading += yawInput * 1.45 * dt;

    h.position.x += Math.sin(h.heading) * h.speed * dt;
    h.position.z += Math.cos(h.heading) * h.speed * dt;
    h.position.y += h.verticalSpeed * dt;

    const heliFloor = this.getGroundHeight(h.position.x, h.position.z, 'car') + 0.25; // (terrain, or a pad's deck)
    if (h.position.y < heliFloor) {
      this.reportCollision(h, groundCollider, 'ground', h.position.x, heliFloor, h.position.z, 0, 1, 0, -h.verticalSpeed);
    }
    h.position.y = Math.max(heliFloor, Math.min(380 + heliFloor, h.position.y));
    this.resolveHorizontalCollision(h.position, 4.5, null, h);

    const targetPitch = (h.speed / maxHorizSpeed) * 0.24;
    const targetRoll = -yawInput * 0.28;
    h.pitchAngle += (targetPitch - h.pitchAngle) * Math.min(1, dt * 5);
    h.rollAngle += (targetRoll - h.rollAngle) * Math.min(1, dt * 5);

    h.tiltPivot.rotation.x = h.pitchAngle;
    h.tiltPivot.rotation.z = h.rollAngle;
    h.tiltPivot.position.y = Math.sin(elapsed * 2.6) * 0.18;
  }
}

export { ThirdPersonControllerManager };

import * as THREE from 'three/webgpu';
// Nitrous (N2O) for the player's car. Hold Shift (touch: the N2O button, gamepad: X / Square) with the throttle down.
//  - `charge` 0..1 (vehicle.nitro) drains in NITRO.drainTime seconds while active (vehicle.nitroActive); it can only start
//    above NITRO.startMin and ends when the throttle or the button is released or the charge runs out.
//  - Active: +45% engine thrust and +20% top speed (nitroDrive).
//  - Recharge while not active: a slow base rate, more at speed and more again while the car is sliding (drifting).
//  - vehicle.addNitro(amount) adds charge (a score mode calls it on a near miss); it also works with the nitro running.
// All the numbers are in NITRO so they can be tuned in one place.
export const NITRO = {
  drainTime: 5.5,     // seconds from full to empty
  startMin: 0.09,     // charge needed to start
  thrust: 1.45,       // engine force multiplier
  topSpeed: 1.2,      // top speed multiplier
  rechargeBase: 0.012,  // per second, just driving (about 80 s from empty)
  rechargeSpeed: 0.03,  // extra per second at top speed
  rechargeDrift: 0.09,  // extra per second in a full slide
  nearMiss: 0.25,     // default charge for a near miss, for callers of addNitro()
  fovKick: 9,         // degrees (js/cameras.js)
  shake: 0.035        // metres of camera shake at full boost (js/cameras.js)
};

/** Adds charge (clamped to 0..1). Safe to call at any time, on or off the nitro. */
export function addNitro(vehicle, amount) {
  if (!(amount > 0)) return vehicle.nitro;
  vehicle.nitro = Math.min(1, (vehicle.nitro ?? 1) + amount);
  return vehicle.nitro;
}

/** Gives the vehicle its nitro state: charge, active flag and `addNitro`. */
export function initNitro(vehicle) {
  vehicle.nitro = 1;
  vehicle.nitroActive = false;
  vehicle.addNitro = (amount) => addNitro(vehicle, amount);
}

/**
 * One frame of nitro state. `wanted`: the nitro input is held; `throttle`: forward input 0..1; `speedRatio`: |speed| / top
 * speed of the car. Returns whether the boost is on.
 */
export function stepNitro(c, dt, wanted, throttle, speedRatio) {
  if (c.nitro === undefined) initNitro(c);
  const want = wanted && throttle > 0.2;
  if (c.nitroActive) {
    if (!want || c.nitro <= 0) c.nitroActive = false;
  } else if (want && c.nitro > NITRO.startMin) c.nitroActive = true;
  if (c.nitroActive) {
    c.nitro = Math.max(0, c.nitro - dt / NITRO.drainTime);
    if (c.nitro <= 0) c.nitroActive = false;
  } else if (c.nitro < 1) {
    const slide = Math.min(1, Math.hypot(c.vx || 0, c.vz || 0) / 4);
    const rate = NITRO.rechargeBase + NITRO.rechargeSpeed * Math.min(1, speedRatio) + NITRO.rechargeDrift * slide;
    c.nitro = Math.min(1, c.nitro + rate * dt);
  }
  return c.nitroActive;
}

/** The car's handling with the nitro on, written into `out` (no allocation): more thrust, a higher top speed. */
export function nitroDrive(D, out) {
  Object.assign(out, D);
  out.acceleration = D.acceleration * NITRO.thrust;
  out.speed = D.speed * NITRO.topSpeed;
  if (D.powerSpeed) out.powerSpeed = D.powerSpeed * NITRO.topSpeed;
  return out;
}

/**
 * Blue exhaust flames behind the player's car: two pairs of additive cones (a wide blue one and a bright core), built on
 * the first use and only visible while the nitro is on. Not a child of the car's model, so it follows every car the player
 * drives. Call `update(car, dt, time)` each frame the car is driven.
 */
export function createNitroFlames(scene) {
  const group = new THREE.Group();
  group.visible = false;
  group.name = 'NitroFlames';
  const outerMat = new THREE.MeshBasicNodeMaterial({ color: 0x2f7dff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const coreMat = new THREE.MeshBasicNodeMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  // cones: base at the origin, tip along +Y, turned so the tip trails behind the car (-Z)
  const outerGeo = new THREE.ConeGeometry(0.2, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
  const coreGeo = new THREE.ConeGeometry(0.09, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
  const flames = [];
  for (const side of [-0.5, 0.5]) {
    for (const [geo, mat, len] of [[outerGeo, outerMat, 1], [coreGeo, coreMat, 0.6]]) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(side, 0, 0);
      m.frustumCulled = false;
      m.userData.len = len;
      group.add(m);
      flames.push(m);
    }
  }
  scene.add(group);
  let level = 0;
  return {
    group,
    replaced: false, // set by js/gameplay.js: the nitro flame is drawn by js/skyline-fx.js, so these cones stay hidden
    update(car, dt, time) {
      const on = !!car.nitroActive;
      level += ((on ? 1 : 0) - level) * Math.min(1, dt * (on ? 18 : 10));
      group.visible = level > 0.02 && !this.replaced;
      if (!group.visible) return;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      const tail = car.nitroTail ?? 2.3;
      group.position.set(car.position.x - sin * tail, car.position.y + 0.42, car.position.z - cos * tail);
      group.rotation.y = car.heading;
      const speedStretch = 1 + Math.min(0.6, Math.abs(car.speed) / 120);
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        const flicker = 0.8 + 0.2 * Math.sin(time * 61 + i * 2.1) + 0.12 * Math.sin(time * 97 + i * 5.3);
        f.scale.set(1, 1, f.userData.len * (1.6 + 0.6 * flicker) * speedStretch * level);
      }
    }
  };
}

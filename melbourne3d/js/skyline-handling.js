// Skyline Run's driving model (skyline/src/drive.js: step() and steer()), ported onto the free-roaming car entity for any
// car whose spec has `handling: 'skyline'` (js/vehicle-specs.js; the Mustang GT-R). js/controllers.js updateCar calls
// stepSkyline() in place of its own tyre loop; its collisions, kerbs, ground following and brake lights are unchanged.
//
// How the road-frame model maps onto an open city:
//  - Skyline simulates in a frame that follows its curved road (s along it, x across it, yaw relative to its tangent).
//    Here the frame follows the car's own path instead: psi is the direction of travel, `yaw` the body's angle to it
//    (the slip angle) and `yawV` its rate. The tyres' lateral force turns the path (psi' = lat / v), the body is carried
//    round with it, so the car can turn without limit. Skyline's pull back to the road's lanes (its `damping * vx` and
//    `bend` terms) has no counterpart: there is no road frame to return to.
//  - Units: the maths runs in Skyline's own m/s; world speed = Skyline speed x DISPLAY_DIV, so the speedo (world / DISPLAY_DIV)
//    reads Skyline's km/h and every time (0-100, shifts, how long a slide lasts) is Skyline's. Angles and rates are unscaled.
//  - Longitudinal: Skyline's 7-speed box, rpm, torque curve, tyre-limited traction, drag and brakes, word for word,
//    with the drag term set so it tops out at ~300 km/h (SKY.drag) and the wet road from roadState.
//  - Drift: Space (handbrake) cuts rear grip and the stability assist and swings the tail out (.47 rad x steer), so
//    handbrake + steer holds a 20-30 degree slide; once the slide is set, countersteer holds it (SKY.holdSlide) instead
//    of flipping it, and releasing the handbrake ends it (hand eases back at 11 Hz, as in Skyline).
//  - Nitro: Skyline's own rules (needs throttle > .55, no handbrake; drains in ~5.4 s; recharges with speed and
//    sliding) written into the shared vehicle.nitro / nitroActive, so the HUD bar, flames, camera kick and addNitro work.
//  - Reverse (Skyline has none): below a crawl with the brake held the car backs up, steering like a bicycle.
// No allocation per frame; state lives on the entity (c._sky). Main thread only.
import { DISPLAY_DIV } from './travel-scale.js';
import { initNitro } from './nitro.js';
import { wetGrip, wetBrake } from './vehicle-specs.js';

/** Tunables (Skyline Run's figures unless noted) */
export const SKY = {
  scale: DISPLAY_DIV,       // world m/s per Skyline m/s
  drag: 0.00052,            // quadratic drag (Skyline .000345 tops out at 353 km/h; this gives ~300, the spec's top)
  wheelbase: 2.72,
  lock: 34 * Math.PI / 180,
  handGripLoss: 0.66,       // rear grip lost with the handbrake fully on
  slideCarve: 2.2,          // (port) in a handbrake slide the sliding tyres pull the path round toward the nose, per m/s per rad
  holdSlide: 0.7,           // (port) share of the tail-out angle kept with the wheel straight or countersteered
  reverseSpeed: 7,          // Skyline m/s (~25 km/h on the speedo)
  reverseAccel: 4
};
const gearLimit = [0, 86, 125, 166, 207, 251, 301, 367]; // km/h at 9250 rpm
const tractiveScale = [0, 1100, 1180, 1240, 1310, 1530, 1610, 1360];
const G = 9.81, DEG = Math.PI / 180;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const follow = (value, target, hz, dt) => value + (target - value) * (-Math.expm1(-hz * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function state(c) {
  if (!c._sky) c._sky = { rpm: 950, gear: 1, shift: 0, steer: 0, steerInput: 0, accel: 0, lateralAcc: 0, slip: 0, brake: 0,
    throttle: 0, hand: 0, boost: 0, abs: 0, pathRate: 0, drift: 0, time: 0 };
  if (c.nitro === undefined) initNitro(c);
  return c._sky;
}

/** Skyline's rack (drive.js rackAngle) on a straight frame: the wheel countersteers by itself once the rear breaks loose */
function rackAngle(s, v, yaw, yawV) {
  if (v <= 2) return s.steer;
  const lateral = -v * Math.sin(yaw), forward = Math.max(0.5, v * Math.cos(yaw));
  const rearSlip = Math.atan2(lateral - yawV * 1.42, forward);
  const frontSlip = Math.atan2(lateral + yawV * (SKY.wheelbase - 1.42), forward);
  const correction = 0.8 * frontSlip * clamp((Math.abs(rearSlip) - 0.06) / 0.18);
  return clamp(s.steer + correction * clamp((v - 2) / 4), -SKY.lock, SKY.lock);
}

/**
 * One frame of Skyline handling for car entity `c`. keys: the controller's keys (forward/backward/left/right 0..1,
 * up = handbrake, nitro/sprint = nitro). `collide(c)` resolves the car against the world after each sub-step.
 * Returns { braking, nitroOn } for the brake lamps and the flames.
 */
export function stepSkyline(c, keys, dt, collide) {
  const s = state(c);
  const k = SKY.scale;
  const command = keys.left ? +keys.left : keys.right ? -keys.right : 0;
  const fwdKey = keys.forward ? +keys.forward : 0, backKey = keys.backward ? +keys.backward : 0;
  const handKey = keys.up ? 1 : 0, nitroKey = !!(keys.nitro || keys.sprint);
  const analog = command !== 0 && Math.abs(command) !== 1;
  const wg = wetGrip(), wb = wetBrake();
  // per-car tuning (js/vehicle-specs.js `sky`: { power, drag }): engine pull and top speed; the Mustang's are Skyline's own
  const D = c.drive || {}, power = D.skyPower ?? 1, dragK = D.skyDrag ?? SKY.drag;
  // (more sub-steps the faster it goes, so it cannot step through a thin wall: under ~0.3 m and 1/120 s a step)
  const steps = Math.ceil(dt * Math.max(120, Math.abs(c.speed) * 3.5));
  const h = dt / steps;
  let braking = false, accelOut = 0;
  for (let i = 0; i < steps; i++) {
    s.time += h;
    // the entity's state, as the collisions last left it: world velocity, its direction (psi) and the body's slip angle
    const H = c.heading, sinH = Math.sin(H), cosH = Math.cos(H);
    const Vx = sinH * c.speed + (c.vx || 0), Vz = cosH * c.speed + (c.vz || 0);
    const forwardW = Vx * sinH + Vz * cosH;
    const Vw = Math.hypot(Vx, Vz);
    let v = Vw / k;
    let psi = Vw > 0.3 * k ? Math.atan2(Vx, Vz) : H;
    let yaw = wrap(H - psi);
    let yawV = (c.angularVel || 0) - s.pathRate;

    // Reverse, or rolling backwards after a crash: a plain bicycle model (Skyline never reverses)
    if (forwardW < -0.05 || (v < 0.4 && backKey > 0 && fwdKey === 0)) {
      let sp = forwardW / k;
      if (backKey > 0) sp = Math.max(-SKY.reverseSpeed, sp - SKY.reverseAccel * backKey * h);
      else sp = Math.min(0, sp + (fwdKey > 0 ? 12 * wb : 3) * h);
      s.steerInput = follow(s.steerInput, command, 6, h);
      s.steer = SKY.lock * s.steerInput;
      s.gear = 1; s.shift = 0; s.hand = follow(s.hand, handKey, 11, h); s.throttle = 0; s.boost = 0; s.slip = follow(s.slip, 0, 8, h);
      s.rpm = follow(s.rpm, 940 + 2250 * backKey, 20, h);
      s.pathRate = 0;
      c.angularVel = sp * k * Math.tan(s.steer) / (SKY.wheelbase * k);
      c.heading = H + c.angularVel * h;
      c.speed = sp * k; c.vx = c.vz = 0;
      c.steerAngle = s.steer;
      c.nitroActive = false;
      braking = fwdKey > 0;
      const ns = Math.sin(c.heading), nc = Math.cos(c.heading);
      c.position.x += ns * c.speed * h; c.position.z += nc * c.speed * h;
      collide(c);
      continue;
    }
    // A spin past ~60 degrees (a crash): the tyres scrub the excess sideways speed off at once
    if (Math.abs(yaw) > 1.05) {
      const keep = Math.cos(Math.abs(yaw) - 1.05);
      v *= keep;
      psi = H - Math.sign(yaw) * 1.05;
      yaw = Math.sign(yaw) * 1.05;
    }

    // --- Skyline drive.js step(): pedals, nitro, gearbox, engine, drag, tyres, brakes ---------------------------------
    const oldV = v;
    const brakeIn = backKey;
    s.brake = follow(s.brake, brakeIn, brakeIn > 0 ? 19 : 13, h);
    s.hand = follow(s.hand, handKey, 11, h);
    s.throttle = follow(s.throttle, fwdKey * (1 - clamp((s.brake + s.hand) * 1.4)), 14, h);
    braking = s.brake > 0.1;
    c.nitroActive = nitroKey && c.nitro > (c.nitroActive ? 0.001 : 0.09) && s.throttle > 0.55 && s.hand < 0.05 && oldV > 2;
    c.nitro = clamp(c.nitro + (c.nitroActive ? -0.185 : nitroKey ? 0 : 0.019 + 0.022 * clamp(oldV / 43) + 0.042 * s.slip) * h);
    s.boost = follow(s.boost, Number(c.nitroActive), 6, h);
    const kmh = oldV * 3.6;
    // after a teleport or a crash, start from the gear that suits the speed
    if (kmh < gearLimit[s.gear - 1] * 0.35 || kmh > gearLimit[s.gear] * 1.02) {
      s.gear = 1;
      while (s.gear < 7 && kmh > gearLimit[s.gear] * 0.9) s.gear++;
    }
    s.shift = Math.max(0, s.shift - h);
    const revs = kmh / gearLimit[s.gear];
    if (!s.shift) {
      if (s.gear < 7 && revs > 0.73 + 0.242 * s.throttle && s.throttle > 0.08) { s.gear++; s.shift = 0.103; }
      else if (s.gear > 1 && kmh / gearLimit[s.gear - 1] < 0.59 + s.throttle * 0.285 + s.brake * 0.13) { s.gear--; s.shift = 0.128; }
    }
    s.rpm = follow(s.rpm, clamp(Math.max(940 + 2250 * s.throttle, kmh * 9250 / gearLimit[s.gear]), 940, 9350), s.shift ? 20 : 32, h);
    const band = s.rpm / 9250;
    const torque = 0.73 + 0.32 * Math.sin(Math.PI * clamp((band - 0.22) * 1.03));
    const drive = torque * tractiveScale[s.gear] / gearLimit[s.gear] * power * s.throttle * (s.shift > 0.045 ? 0.13 : 1) * (s.rpm > 9270 ? 0.05 : 1);
    const drag = 0.145 + dragK * oldV * oldV + 0.8 * band * (1 - s.throttle);
    // grass costs a little grip (as for the other cars)
    const tyre = (12.4 + 0.00049 * oldV * oldV) * wg * (1 - 0.2 * (c.grassMix || 0));
    const brakeForce = tyre * clamp(s.brake * 1.075 * wb + s.hand * 0.55);
    const newV = clamp(oldV + (Math.min(tyre + 3 * s.boost, drive + 5.9 * s.boost * s.throttle) - drag - brakeForce) * h, 0, 102);
    s.accel = follow(s.accel, (newV - oldV) / h, 17, h);
    accelOut = (newV - oldV) / h;
    s.abs = clamp((s.brake - 0.89) * 10) * clamp((newV - 5) / 6);
    v = newV;

    // --- Skyline drive.js steer(): rack, stability assist, tyre force and the body's yaw ------------------------------
    const speedBlend = clamp(oldV / 38);
    const press = 4.6 - 1.8 * speedBlend, release = 6.5 - 1.5 * speedBlend;
    const rate = analog ? 9 : command === 0 ? release : command * s.steerInput < 0 ? press + release : press;
    const delta = command - s.steerInput;
    const u = s.steerInput = Math.abs(delta) <= rate * h ? command : s.steerInput + Math.sign(delta) * rate * h;
    const allowance = (5.5 - 4.7 * clamp((v - 20) / 25)) * DEG;
    const cap = Math.min(SKY.lock, 0.9 * G * SKY.wheelbase / Math.max(v * v, 1) + allowance);
    s.steer = cap * u;
    let lat = 0;
    if (v < 0.05) {
      yaw = 0; yawV = 0; s.lateralAcc = 0; s.slip = 0; s.pathRate = 0; s.drift = 0;
    } else {
      const assist = clamp((v - 8) / 12) * (1 - s.hand);
      const targetRate = u * Math.min(v * Math.tan(SKY.lock) / SKY.wheelbase, 2.3 * G / v);
      const yawAccel = assist * clamp(7 * (targetRate - yawV), -6, 6);
      const sideSpeed = -v * Math.sin(yaw); // (the body's sideways speed; the path frame has no vx of its own)
      const sideCorrection = assist * clamp(-4.5 * sideSpeed, -1.3 * G, 1.3 * G);
      const grip = tyre * (1 - SKY.handGripLoss * s.hand) * Math.sqrt(1 - 0.75 * clamp((v - oldV) / h / tyre, -1, 1) ** 2);
      const demand = u * Math.min(v * v * Math.tan(cap) / SKY.wheelbase, 1.36 * G);
      // (port) in a slide the sliding tyres drag the path round toward the nose
      const carve = s.hand * clamp(-SKY.slideCarve * sideSpeed, -grip, grip);
      const request = demand + sideCorrection + carve;
      lat = clamp(request, -grip, grip);
      s.lateralAcc = follow(s.lateralAcc, lat, 13, h);
      s.slip = follow(s.slip, clamp(Math.abs(request - lat) / 7 + 0.9 * s.hand + 0.16 * s.abs) * clamp(v / 10), 8, h);
      // The tail-out angle: Skyline's .47 x handbrake x steer. Once a slide is set its side is kept, so steering
      // straight or against it holds the slide rather than flipping the car the other way.
      if (s.hand > 0.3 && Math.abs(yaw) > 8 * DEG && v > 6) s.drift = Math.sign(yaw);
      else if (s.hand < 0.1 || v < 4) s.drift = 0;
      const tail = s.drift && u * s.drift < SKY.holdSlide ? s.drift * SKY.holdSlide : u;
      const yawGoal = (0.11 * (s.slip > 0.16 ? rackAngle(s, v, yaw, yawV) : s.steer) + 0.47 * s.hand * tail) * clamp(v / 6);
      yawV += h * (110 * (yawGoal - yaw) - 17 * yawV + yawAccel);
      yaw += h * yawV;
      s.pathRate = lat / Math.max(v, 0.5);
      psi += s.pathRate * h;
    }

    // --- back onto the entity: speed along the body, the rest as sideways slide, the body's turn rate -----------------
    const Hn = psi + yaw, sn = Math.sin(Hn), cn = Math.cos(Hn);
    const W = v * k, wx = Math.sin(psi) * W, wz = Math.cos(psi) * W;
    c.heading = Hn;
    c.speed = wx * sn + wz * cn;
    const side = wx * cn - wz * sn;
    c.vx = cn * side; c.vz = -sn * side;
    c.angularVel = s.pathRate + yawV;
    c.steerAngle = v > 2 ? rackAngle(s, v, yaw, yawV) : s.steer;
    c.position.x += wx * h;
    c.position.z += wz * h;
    collide(c);
    suspension(c, accelOut * k, h);
  }
  // for the camera (js/cameras.js) and the HUD: Skyline's live figures
  c.skyline = s;
  return { braking, nitroOn: !!c.nitroActive };
}

// Weight transfer, as in controllers.js: the nose dips under braking, the tail squats on the throttle, the body rolls
function suspension(c, acceleration, step) {
  const D = c.drive || {};
  const targetPitch = -clamp(acceleration / ((D.acceleration || 14)), -1, 1) * (D.pitch ?? 0.026);
  const targetRoll = clamp(c.speed * c.angularVel / 9.81 * (D.roll ?? 0.04), -0.12, 0.12);
  const p = c.chassisPivot;
  if (!p) return;
  c.pitchVel += ((targetPitch - p.rotation.x) * 68 - c.pitchVel * 11.2) * step;
  c.rollVel += ((targetRoll - p.rotation.z) * 68 - c.rollVel * 11.2) * step;
  p.rotation.x = clamp(p.rotation.x + c.pitchVel * step, -0.22, 0.22);
  p.rotation.z = clamp(p.rotation.z + c.rollVel * step, -0.26, 0.26);
  c.heaveVel += (-c.heaveY * 85 - c.heaveVel * 12) * step;
  c.heaveY = clamp(c.heaveY + c.heaveVel * step, -0.08, 0.14);
}

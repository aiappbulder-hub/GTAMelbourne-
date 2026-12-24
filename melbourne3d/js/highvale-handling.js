// Highvale's driving model (the owner's own game, source kept in tools/highvale-src/src: drive.js, drivingTyres.js,
// drivingProfiles.js, bodyMotion.js; Highvale calls it "UltraDrive"), ported onto the free-roaming car entity. It is the
// handling of every player-driven car (`handling: 'highvale'`, the default in js/vehicle-specs.js); js/controllers.js
// updateCar calls stepHighvale() in place of its own tyre loop, so our collisions, kerbs, ground following (decks,
// terrain), damage, nitro HUD/flames, skid marks and audio hooks keep working. Police, AI and traffic cars are not
// touched (they never go through updateCar). The GFX "Classic handling" toggle (js/settings.js) brings back the old model.
//
// What Highvale's model is (and how it differs from Skyline Run's, js/skyline-handling.js, which it grew out of):
//  - Same steering rack (press / release rates, the speed-sensitive lock, the self-countersteer once the rear lets go)
//    and the same handbrake drift idea, but the tyres are a real two-axle model: a Pacejka-style curve per axle with
//    load transfer (CoM height), load sensitivity, combined slip (braking and cornering share one friction circle),
//    tyre relaxation lag and an ESC that brakes the outside front wheel. Skyline has one clamped lateral force.
//  - A drift is a state: handbrake + steer above ~43 km/h kicks the tail out; it is held by throttle and steer, flips
//    with a firm opposite lock, and closes itself when the slip angle settles. Highvale's drift targets (30-48 degrees).
//  - A gearbox with a torque curve, launch control (handbrake + throttle at a standstill, then nitro to time the needle),
//    reverse by holding the brake at a stop, and nitro that charges from drifting and fast driving.
// Our side of the port:
//  - Units: the maths is Highvale's own m/s; the world runs DISPLAY_DIV x faster (as Skyline's port does), so the speedo
//    (world / DISPLAY_DIV) reads Highvale's km/h and every time (0-100, shifts, how long a slide lasts) is Highvale's.
//  - Highvale's frame is -Z forward with yaw to the left; ours is +Z forward. Its yaw = our heading + PI, its slip angle
//    and yaw rate carry over unchanged (velocity direction = heading - slip).
//  - Per-car tuning: Highvale's garage cars have hand-made profiles (TUNING); its commuter cars are derived from a few
//    numbers. Ours are derived the same way from each spec (top speed, 0-100, 100-0, lateral g, wheelbase, mass); a spec
//    with `highvale: '<profile>'` (the Mustang: 'gtr', Highvale's own Mustang) uses that profile verbatim.
//  - Wet roads: our wetGrip() / wetBrake() replace Highvale's 10% wet loss; grass costs grip (c.grassMix).
// No allocation per frame after the first; state lives on the entity (c._hv). Main thread only.
import { DISPLAY_DIV } from './travel-scale.js';
import { initNitro } from './nitro.js';
import { wetGrip, wetBrake } from './vehicle-specs.js';

const { PI, sin, cos, abs, min, max } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const mix = (a, b, f) => a + (b - a) * f;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const drift = (x, y, t, dt) => mix(x, y, 1 - Math.exp(-dt * t));
const wrap = (a) => Math.atan2(sin(a), cos(a));
const approach = (a, b, rate, h) => a + clamp(b - a, -rate * h, rate * h);
const deg = PI / 180, G = 9.81;

/** World m/s per Highvale m/s, and the knobs of the port (not Highvale's) */
export const HV = {
  scale: DISPLAY_DIV,
  minSteps: 120          // physics sub-steps a second (Highvale's fixed 1/120 s), more at speed so walls can't be skipped
};

// The owner's calmer steering ("don't make it over steer"), for hands on the controls only: auto-drive (keys.auto)
// keeps Highvale's own response. Speeds are Highvale m/s (x 3.6 = the speedo's km/h). None of it acts with the wheel
// straight, so 0-100, top speed and braking are as they were; a handbrake slide gets the full wheel and Highvale's tyres.
export const CALM = {
  from: 13, to: 34,       // the wheel's authority eases between these speeds ...
  authority: 0.6,         // ... down to this share of it
  rise: [4.2, 2.3],       // wheel turn-in per second: parking speeds, road speeds
  release: [7, 6],        // self-centring per second: the same
  touch: [4, 7],          // a stick or thumb: turn-in, return
  rearGrip: 0.14,         // extra rear tyre grip at full lock (no power or lift-off step-out)
  liftOff: 0.8,           // m/s a second the cornering limit follows a coasting car's falling speed (no tuck-in)
  slipDamp: 3             // how fast the car's path is pulled back under its nose (1/s): yaw / slip damping
};

// Highvale drivingProfiles.js: UltraDrive's factory tunings (angles in radians, torque in Nm, top in km/h)
export const TUNING = {
  raijin: { mass: 1420, grip: 1.29, idle: 850, redline: 7000, limit: 7300, torque: [[800, 330], [1500, 520], [2000, 620], [2500, 650], [3000, 660], [3500, 660], [4000, 660], [4500, 655], [5000, 640], [5500, 615], [6000, 580], [6500, 540], [7000, 490], [7500, 430]], ratios: [3.2, 2.2, 1.66, 1.32, 1.08, 0.86], reverse: 3.1, final: 3.82, shift: 0.14, up: 6900, down: 2200, kick: 4600, maxTorque: 8700, brakeAssist: 7, drag: 0.72, wing: 0.72, turnG: 2.4, yawGain: 7, lock: 0.5934119456780721, drift: 0.5235987755982988, maxDrift: 0.8377580409572781, driftG: 1.7, maxDriftG: 2.8, kickYaw: 1, top: 318, forwardLimit: 77.22222222222221, accel: 4.166666666666667, boost: 7.142857142857143 },
  mclaren: { mass: 1250, grip: 1.475, idle: 1000, redline: 7300, limit: 7500, torque: [[800, 280], [1500, 380], [2000, 440], [2500, 500], [3000, 545], [3500, 585], [4000, 615], [4500, 640], [5000, 650], [5500, 650], [6000, 640], [6500, 620], [7000, 585], [7500, 530]], ratios: [2.9, 2.1, 1.65, 1.36, 1.15, 0.98], reverse: 3.1, final: 3.44, shift: 0.07, up: 7200, down: 3000, kick: 5200, maxTorque: 9500, brakeAssist: 7.5, drag: 0.9, wing: 1.58, turnG: 2.55, yawGain: 7.8, lock: 0.5410520681182421, drift: 0.5235987755982988, maxDrift: 0.8377580409572781, driftG: 1.7, maxDriftG: 2.8, kickYaw: 1, top: 309, forwardLimit: 74.72222222222221, accel: 4.3076923076923075, boost: 7.384615384615385 },
  strix: { mass: 1470, grip: 1.3399999999999999, idle: 900, redline: 7200, limit: 7400, torque: [[800, 300], [1500, 520], [2000, 700], [2500, 760], [3500, 770], [5000, 760], [6000, 720], [7000, 640], [7500, 570]], ratios: [3.15, 2.15, 1.62, 1.3, 1.07, 0.82], reverse: 3.1, final: 3.75, shift: 0.1, up: 7150, down: 2400, kick: 4800, maxTorque: 9000, brakeAssist: 7.5, drag: 0.74, wing: 0.96, turnG: 2.45, yawGain: 7.8, lock: 0.5759586531581288, drift: 0.5235987755982988, maxDrift: 0.8377580409572781, driftG: 1.7, maxDriftG: 2.8, kickYaw: 1, top: 326, forwardLimit: 79.44444444444444, accel: 4.62046204620462, boost: 7.920792079207922 },
  veneno: { mass: 1490, grip: 1.475, idle: 1000, redline: 7300, limit: 7500, torque: [[800, 297], [1500, 403], [2000, 467], [2500, 531], [3000, 579], [3500, 621], [4000, 653], [4500, 679], [5000, 690], [5500, 690], [6000, 679], [6500, 658], [7000, 621], [7500, 563]], ratios: [2.9, 2.1, 1.65, 1.36, 1.15, 0.98], reverse: 3.1, final: 3.44, shift: 0.07, up: 7200, down: 3000, kick: 5200, maxTorque: 9500, brakeAssist: 7.5, drag: 0.9, wing: 1.58, turnG: 2.55, yawGain: 7.8, lock: 0.5410520681182421, drift: 0.5235987755982988, maxDrift: 0.8377580409572781, driftG: 1.7, maxDriftG: 2.8, kickYaw: 1, top: 345, forwardLimit: 84.72222222222221, accel: 5, boost: 8.571428571428571 },
  gtr: { mass: 1120, grip: 1.475, idle: 1000, redline: 7300, limit: 7500, torque: [[800, 207], [1500, 281], [2000, 325], [2500, 369], [3000, 402], [3500, 432], [4000, 454], [4500, 473], [5000, 480], [5500, 480], [6000, 473], [6500, 458], [7000, 432], [7500, 391]], ratios: [3.564, 1.782, 1.188, 0.891, 0.713], reverse: 3.2552, final: 4, shift: 0.15, up: 7200, down: 3000, kick: 5200, maxTorque: 9500, brakeAssist: 7.5, drag: 0.9, wing: 1.58, turnG: 2.55, yawGain: 7.8, lock: 0.5410520681182421, drift: 0.5235987755982988, maxDrift: 0.8377580409572781, driftG: 1.7, maxDriftG: 2.8, kickYaw: 1, top: 350, forwardLimit: 97.22222222222221, accel: 4.11764705882353, boost: 7.0588235294117645 }
};
// drivingTyres.js factory overrides: CoM height, CoM offset, yaw inertia, front/rear mu, peak angles (deg), front brake
// bias, front downforce area. (Highvale's Mustang 'gtr' and the 'veneno' have none and so take the McLaren's.)
const FACTORY = {
  mclaren: [0.43, -0.19, 2000, 1.45, 1.5, 6.5, 7, 0.60, 0.60],
  strix: [0.45, -0.29, 1900, 1.30, 1.38, 6.5, 7.5, 0.62, 0.34],
  raijin: [0.52, 0, 2150, 1.28, 1.30, 7, 7.5, 0.62, 0.26]
};

/**
 * Highvale tuning for one of our specs, the way Highvale's drivingProfiles/drive.js profile() makes its commuter cars:
 * Raijin's gearbox and curve, the torque scaled for the spec's 0-100, the mass, top speed, grip from its lateral g and
 * a brake assist that meets its 100-0 distance. info: { factory?, top (km/h), zeroTo100 (s), brake100 (m), lat (g),
 * wheelbase (m), mass (kg), height (m) }.
 */
export function highvaleTune(info = {}) {
  if (info.factory && TUNING[info.factory]) return TUNING[info.factory];
  const src = TUNING.raijin;
  const mass = info.mass || 1500, top = info.top || 200, lat = info.lat || 1.4;
  const accel = 14 / (info.zeroTo100 || 8);
  // shorter final drive for slower cars, so the revs sit in the band at their speeds
  const fd = clamp((260 / top) ** 0.6, 1, 1.8);
  const scale = (accel / src.accel) * (mass / src.mass) / fd;
  const grip = 1.08 * lat / 1.4;
  // Highvale stops from the tyres (about mu x g) plus a flat brake assist: size the assist for the spec's 100-0
  const need = (100 / 3.6) ** 2 / (2 * (info.brake100 || 40));
  // tyre-limited braking (drivingTyres.js load sensitivity at a quarter of the weight per tyre); where the tyres alone
  // would out-brake the spec the brake torque is cut to meet it, else the flat assist makes up the rest
  const sens = clamp(1 - 0.16 * (mass * G / 4 - 3800) / 3800, 0.65, 1.25);
  const tyreStop = grip * G * sens;
  const radius = info.radius || 0.34;
  const maxTorque = need < tyreStop + 0.3 ? max(0.4, need - 0.3) * mass * radius : src.maxTorque * mass / src.mass;
  return { ...src, mass, top, forwardLimit: (top - 18) / 3.6, accel, boost: 1.7 * accel, final: src.final * fd,
    turnG: clamp(1.63 * lat / 1.4, 1, 2.45), grip, drag: info.drag ?? 0.84, wing: info.wing ?? 0.3,
    maxTorque, brakeAssist: max(0.3, need - tyreStop),
    torque: src.torque.map(([rpm, n]) => [rpm, n * scale]) };
}

// --- drivingTyres.js ------------------------------------------------------------------------------------------------
function tyreCurve(stiffness, falloff) {
  const C = 2 - 2 / PI * Math.asin(clamp(falloff, 0.3, 0.99)), B = stiffness / C;
  const E = min(0.97, (B - Math.tan(PI / (2 * C))) / (B - Math.atan(B)));
  return (slip) => { const x = B * slip; return sin(C * Math.atan(x - E * (x - Math.atan(x)))); };
}
const longCurve = tyreCurve(3, 0.72), frontCurve = tyreCurve(2.6, 0.84), rearCurve = tyreCurve(2.8, 0.80);
const inverse = new Float32Array(257);
for (let i = 1; i < 256; i++) {
  let a = 0, b = 1;
  for (let j = 0; j < 16; j++) { const m = (a + b) * 0.5; if (longCurve(m) < i / 256) a = m; else b = m; }
  inverse[i] = (a + b) * 0.5;
}
inverse[256] = 1;

function axle(mu, peak, front, radius) {
  return { mu, peak: Math.tan(peak * deg), radius, curve: front ? frontCurve : rearCurve,
    relaxation: front ? 0.28 : 0.30, kappa: 0, tanAlpha: 0, combined: 0, fx: 0, fy: 0, load: 0 };
}
function configureTyres(c, factoryId) {
  const t = c.tune;
  const f = factoryId ? FACTORY[factoryId] || FACTORY.mclaren : null;
  const commuter = !f;
  const [height, offset, inertia, muF, muR, peakF, peakR, bias, area] = f || FACTORY.mclaren;
  c.cgHeight = commuter ? clamp(c.height * 0.34, 0.46, 0.96) : height;
  c.yawInertia = commuter ? t.mass * (c.length * c.length + c.width * c.width) / 12 : inertia;
  c.toRear = clamp(c.zAxles[1] - (commuter ? 0 : offset), 0.36 * c.base, 0.65 * c.base);
  c.toFront = c.base - c.toRear;
  c.brakeBias = commuter ? 0.62 : bias;
  c.frontArea = commuter ? t.wing * 0.4 : area;
  c.frontAxle = axle(commuter ? t.grip : muF, peakF, true, c.radius);
  c.rearAxle = axle(commuter ? t.grip : muR, peakR, false, c.radius);
}
function resetTyres(c) {
  for (const tyre of [c.frontAxle, c.rearAxle]) tyre.kappa = tyre.tanAlpha = tyre.combined = tyre.fx = tyre.fy = tyre.load = 0;
  c.steeringCommand = 0;
  c.aimSpeed = 0;
  c.escActive = false;
}
function steer(c, u, side, forward) {
  const lock = c.tune.lock, input = c.steeringCommand;
  if (c.drifting) return clamp(-0.85 * c.slip + input * lock * 0.2, -lock, lock);
  if (!c.assists || u <= 1) return input * lock;
  const allowance = mix(5.5, 0.8, clamp((u - 20) / 25)) * deg;
  const limit = min(lock, 0.9 * G * c.base / (u * u) + allowance);
  const v = max(0.5, abs(forward));
  const rearSlip = Math.atan2(side - c.yawRate * c.toRear, v);
  const frontSlip = Math.atan2(side + c.yawRate * c.toFront, v);
  const counter = u > 2 ? 0.8 * frontSlip * clamp((abs(rearSlip) - 0.06) / 0.18) : 0;
  return clamp(input * limit + counter, -lock, lock);
}
function contact(a, h, load, surface, forward, side, request, lateralScale, locked) {
  a.load = load;
  const mu = a.mu * surface * clamp(1 - 0.16 * (load * 0.5 - 3800) / 3800, 0.65, 1.25);
  const limit = mu * load;
  const demand = clamp(abs(request) / max(1, limit * 1.04)) * 256;
  const i = min(255, demand | 0);
  const target = locked ? -Math.sign(forward) : 0.10 * Math.sign(request) * mix(inverse[i], inverse[i + 1], demand - i);
  const v = max(abs(forward), 1), relax = v / clamp(1 - a.combined * a.combined, 0.06, 1);
  a.kappa = drift(a.kappa, target, relax / 0.12, h);
  a.tanAlpha = drift(a.tanAlpha, clamp(-side / v, -6, 6), relax / a.relaxation, h);
  const x = a.kappa / 0.1, y = a.tanAlpha * lateralScale / a.peak;
  const combined = a.combined = Math.sqrt(x * x + y * y);
  if (combined < 1e-7) { a.fx = a.fy = 0; return; }
  const px = x / combined, py = y / combined;
  const force = limit * (longCurve(combined) * px * px + a.curve(combined) * py * py);
  a.fx = force * px * 1.04;
  a.fy = force * py * lateralScale;
}
function stability(c, forward) {
  if (!c.assists || c.drifting || c.grip < 0.95 || forward < 5) return 0;
  const t = c.tune;
  const turn = c.steeringCommand * min(forward * Math.tan(t.lock) / c.base, t.turnG * G / forward);
  const limit = 0.9 * c.rearAxle.mu * G / forward;
  let target = clamp(forward * Math.tan(c.steer) / c.base / (1 + (forward / 24) ** 2), -limit, limit);
  if (forward > 8 && abs(turn) > abs(target)) target = turn;
  let excess = abs(c.yawRate);
  if (c.yawRate * target > 0 && abs(target) > 0.02) excess -= abs(target);
  if (c.slip * c.yawRate > 0) excess += max(0, abs(c.slip) - 3.5 * deg) * 2.5;
  return max(0, excess - 0.14 * clamp(20 / forward, 0.4, 1));
}
// grip: the surface's friction factor (1 on a dry road; ours folds in the rain and the grass)
function tyreForces(c, h, grip, air, traction) {
  const t = c.tune, u = abs(c.speed), front = c.frontAxle, rear = c.rearAxle;
  const forward = c.speed * cos(c.slip), side = -c.speed * sin(c.slip);
  const angle = c.steer = steer(c, u, side, forward);
  const cs = cos(angle), sn = sin(angle), frontSide = side + c.yawRate * c.toFront;
  const rearSide = side - c.yawRate * c.toRear;
  const normal = t.mass * G * cos(c.gradeAngle);
  const frontWeight = normal * clamp((c.toRear - c.longitudinalG * c.cgHeight) / c.base, 0.12, 0.88);
  const frontLoad = frontWeight + air * t.mass * c.frontArea;
  const rearLoad = normal - frontWeight + air * t.mass * (t.wing - c.frontArea);
  const brake = c.pedal * t.maxTorque * (c.brakeScale ?? 1) * Math.sign(c.speed); // (port: the brakes bite less in the wet)
  const excess = stability(c, forward);
  const correction = min(2400, excess * 4500 * 0.8) / front.radius;
  c.escActive = excess > 0;
  const locked = c.handbrake && !c.drifting;
  contact(front, h, frontLoad, grip, forward * cs + frontSide * sn, frontSide * cs - forward * sn,
    -brake * c.brakeBias / front.radius - correction, c.grip, false);
  const planted = c.calm && !c.drifting && !c.handbrake ? 1 + CALM.rearGrip * abs(c.steeringCommand) : 1;
  contact(rear, h, rearLoad, grip * planted, forward, rearSide,
    traction * t.mass - brake * (1 - c.brakeBias) * (1 - 0.8 * clamp(excess / 0.3, 0, 0.75)) / rear.radius, c.grip, locked);
  c.sideForce = (front.fy * cs + front.fx * sn + rear.fy) / t.mass;
  const moment = correction * c.track[0] * Math.sign(c.yawRate);
  c.yawAccel = ((front.fy * cs + front.fx * sn) * c.toFront - rear.fy * c.toRear - moment) / c.yawInertia;
  const fx = (rear.fx + front.fx * cs - front.fy * sn) / t.mass;
  const staticForce = traction - Math.sign(c.speed) * (locked ? 6.4 : c.pedal * min(t.maxTorque / (c.radius * t.mass), G * t.grip * grip));
  return mix(staticForce, fx, smooth(1, 5, u));
}

// --- drive.js -------------------------------------------------------------------------------------------------------
function configureDrive(c, info) {
  c.model = info.factory || info.id || 'car';
  c.tune = highvaleTune(info);
  c.base = info.wheelbase || 2.76;
  c.width = info.width || 1.86; c.length = info.length || c.base + 1.9; c.height = info.height || 1.45;
  c.zAxles = [-c.base * 0.51, c.base * 0.49]; c.track = [0.8, 0.8];
  c.radius = info.radius || 0.34;
  configureTyres(c, info.factory ? (FACTORY[info.factory] ? info.factory : 'mclaren') : null);
  // Highvale's launch target: 14 / accel is the 0-100 time (compensating pedal rise, shift, rolling and aero losses)
  const t = c.tune, goal = 100 / 3.6, meanArcade = t.accel * (1 - goal * 0.5 / t.forwardLimit);
  const losses = 0.012 * G + 1.225 * goal * goal * t.drag / (6 * t.mass);
  c.wheelLimit = goal / (14 / t.accel - 0.1 - 0.55 * t.shift) - meanArcade + losses;
}
function resetDrive(c) {
  resetTyres(c);
  Object.assign(c, { input: 0, gas: 0, throttleInput: 0, brakeInput: 0, pedal: 0, brakeLoad: 0, handbrake: false,
    steer: 0, braking: false, rpm: c.tune.idle, gear: 1, shift: 0, speed: 0,
    slip: 0, yawRate: 0, drifting: false, driftDir: 0, slideTime: 0, flip: 0, closed: 0, grip: 1,
    nitro: 1, nitroActive: 0, boosting: false, lateralG: 0, longitudinalG: 0, sideForce: 0, yawAccel: 0,
    reverseTimer: 0, automatic: true, assists: true, gradeAngle: 0,
    launch: 'off', needle: 0, sweep: 1, grade: '', launchTime: 0, releaseHand: false, push: 0 });
}
function transmission(c, h) {
  const t = c.tune;
  c.shift = max(0, c.shift - h / t.shift);
  if (c.shift < 1e-9) c.shift = 0;
  if (!c.shift) {
    const request = c.gear > 0 ? c.speed < 0.35 && c.brakeInput > 0.1 && c.throttleInput < 0.05
      : c.speed > -0.6 && c.throttleInput > 0.1 && c.brakeInput < 0.05;
    c.reverseTimer = request ? c.reverseTimer + h : 0;
    if (c.reverseTimer > (c.gear > 0 ? 0.3 : 0.18)) { c.gear = c.gear > 0 ? -1 : 1; c.reverseTimer = 0; c.shift = 1; }
  }
  c.gas = c.gear > 0 ? c.throttleInput : c.brakeInput;
  c.pedal = c.gear > 0 ? c.brakeInput : c.throttleInput;
  if (!c.automatic || c.gear < 1 || c.shift) return;
  const shaft = abs(c.speed) * 30 / (PI * c.radius) * t.final;
  const rev = min(c.rpm, shaft * t.ratios[c.gear - 1] * 1.06 + 200);
  const up = c.gas < 0.05 ? t.up : mix(3600, t.up, clamp(c.gas * 1.25));
  const down = c.gas < 0.05 ? 3300 : mix(t.down, t.kick, clamp((c.gas - 0.6) / 0.4));
  if (c.gear < t.ratios.length && rev > up && c.speed > 1) { c.gear++; c.shift = 1; }
  else if (c.gear > 1 && rev < down && shaft * t.ratios[c.gear - 2] < t.up * 0.93) { c.gear--; c.shift = 1; }
}
function engine(c, h, u) {
  const t = c.tune, reverse = c.gear < 0;
  const ratio = (reverse ? t.reverse : t.ratios[c.gear - 1]) * t.final;
  const shaft = u * ratio * 30 / (PI * c.radius);
  const launchRpm = c.launch === 'timing' ? 2600 + 4800 * c.needle : c.launch === 'armed' ? 3800 : 0;
  const coupling = clamp(1 - shaft / 5000);
  const rev = launchRpm || max(t.idle, shaft + (c.push ? 5200 : 3300) * coupling * c.gas);
  c.rpm = drift(c.rpm, clamp(rev, t.idle, t.limit), c.shift ? 22 : 13, h);
  const curve = t.torque;
  let i = 1;
  while (i < curve.length - 1 && curve[i][0] < c.rpm) i++;
  const [a, lo] = curve[i - 1], [b, hi] = curve[i];
  const torque = mix(lo, hi, clamp((c.rpm - a) / (b - a)));
  const thrust = torque * ratio * 0.9 / (c.radius * t.mass);
  const clutch = clamp((0.5 - c.shift) * 2.4);
  if (reverse) return -7 * clamp((17 - u) / 5) * clutch;
  return min(c.wheelLimit, thrust) * clutch;
}
function launch(c, h, hand, nitro) {
  if (!hand) c.releaseHand = false;
  const ready = abs(c.speed) < 1 && c.gear > 0 && c.pedal < 0.1 && c.gas > 0.5 && hand && !c.releaseHand;
  if (c.launch === 'off' || c.launch === 'blocked') {
    c.launch = ready ? (c.nitro >= 0.999 ? 'armed' : 'blocked') : 'off';
  } else if (c.launch === 'armed') {
    if (!ready) c.launch = 'off';
    else if (nitro) { c.launch = 'timing'; c.needle = 0; c.sweep = 1; }
  } else if (c.launch === 'timing') {
    if (c.gas <= 0.5 || c.pedal > 0.1 || c.gear < 1) c.launch = 'off';
    else if (!hand || !nitro) {
      const n = c.needle;
      c.grade = n >= 0.7 && n <= 0.84 ? 'rocket' : n >= 0.62 && n <= 0.92 ? 'good' : n < 0.7 ? 'bog' : 'spin';
      c.launch = 'launch'; c.launchTime = 0; c.releaseHand = hand;
    } else {
      c.needle += c.sweep * h / 0.75;
      if (c.needle >= 1) { c.needle = 2 - c.needle; c.sweep = -1; }
      else if (c.needle <= 0) { c.needle = -c.needle; c.sweep = 1; }
    }
  } else {
    c.launchTime += h;
    const miss = c.grade === 'spin' || c.grade === 'bog';
    if (c.launchTime > (miss ? 1.2 : 3.5) || c.speed > 45 || c.pedal > 0.1 || c.gas < 0.3) c.launch = 'off';
  }
  c.push = c.launch === 'launch' ? (c.grade === 'rocket' ? 5 : c.grade === 'good' ? 2 : 0) * clamp((45 - c.speed) / 10) : 0;
}
function driftState(c, h, hand, u) {
  const input = c.steeringCommand;
  if (!c.drifting) {
    if (hand && c.speed > 12 && (abs(input) > 0.15 || abs(c.slip) > 0.1)) {
      c.drifting = true; c.driftDir = Math.sign(abs(input) > 0.15 ? input : c.slip);
      c.slideTime = c.closed = c.flip = 0; c.yawRate += c.driftDir * c.tune.kickYaw;
    }
  } else {
    c.slideTime += h;
    c.flip = -input * c.driftDir > 0.85 && c.gas > 0.5 ? c.flip + h : 0;
    if (c.flip >= 0.22) { c.driftDir *= -1; c.slideTime = c.closed = c.flip = 0; }
    c.closed = !hand && c.slideTime > 0.5 && abs(c.slip) < 10 * deg ? c.closed + h : 0;
    if (u < 6 || c.speed <= 0 || c.closed >= 0.15) { c.drifting = false; c.driftDir = 0; }
  }
  const hold = hand ? 1 : max(0, input * c.driftDir);
  c.grip += ((c.drifting ? 0.2 + 0.4 * (1 - hold) : 1) - c.grip) * min(1, h * (c.drifting ? 25 : 3 / 0.55));
}
function handling(c, h, u, hand, thrust) {
  const t = c.tune, input = c.steeringCommand, forward = u * cos(c.slip);
  const path = (c.sideForce * cos(c.slip) + thrust * sin(c.slip)) / max(u, 1);
  let pathRate = path;
  if (c.drifting) {
    const into = max(0, input * c.driftDir), counter = max(0, -input * c.driftDir);
    const held = hand ? 1 : into, drive = hand ? 1 : c.gas * into;
    const target = ((mix(6 * deg, t.drift, drive) * held + (t.maxDrift - t.drift) * into) * (1 - counter) + (hand ? 8 * deg : 0));
    const g = mix(0.4, mix(mix(0.9, t.driftG, c.gas), t.maxDriftG, into), held * (1 - counter));
    const curve = c.driftDir * g * G / max(10, u);
    pathRate += curve;
    c.yawRate += h * (c.yawAccel + clamp(26 * (c.driftDir * target - c.slip) + 8 * (curve - c.yawRate), -12, 12));
  } else {
    const recovery = clamp((c.grip - 0.2) / 0.8);
    const assist = c.assists ? clamp((forward - 8) / 12) * recovery : 0;
    const geometric = c.speed * Math.tan(c.steer) / c.base;
    // (port: the assist's corner target falls with the road's grip, so rain and grass cut the cornering too)
    const cornerG = mix(t.grip * 0.88, t.turnG, assist) * (c.surface ?? 1);
    // (calm: a lifted throttle must not tighten the line, so the limit lags the falling speed; braking turns in as ever)
    c.aimSpeed = c.calm && c.pedal <= 0.05 && !hand ? max(forward, min(c.aimSpeed - CALM.liftOff * h, forward * 1.3)) : forward;
    const aim = input * min(forward * Math.tan(t.lock) / c.base, cornerG * G / max(1, c.aimSpeed));
    const torque = clamp((aim - c.yawRate) * t.yawGain, -6, 6);
    const align = clamp(sin(c.slip) * 4.5, -1.3 * G / max(u, 1), 1.3 * G / max(u, 1));
    const dynamic = smooth(3, 8, c.speed);
    const oversteer = c.assists ? smooth(0.06, 0.24, abs(c.slip)) * recovery : 0;
    const restore = clamp((path - c.yawRate) * 8 - 12 * c.slip, -6, 6) * oversteer;
    c.yawRate += h * mix((geometric - c.yawRate) * 12, c.yawAccel + torque * assist + restore, dynamic);
    pathRate = mix(c.yawRate + c.slip * 9, path + align * assist + c.slip * (1 - recovery) / 0.35 + (c.calm ? c.slip * CALM.slipDamp * recovery * smooth(4, 16, forward) : 0), dynamic);
  }
  c.slip = clamp(c.slip + h * (c.yawRate - pathRate), -1.2, 1.2);
  c.lateralG = drift(c.lateralG, pathRate * c.speed / G, 8, h);
}
function nitrous(c, h, held, onRoad) {
  const speed = c.speed, t = c.tune;
  const canBoost = onRoad && c.gear > 0 && !c.braking && speed >= 0 && speed < t.top / 3.6 && c.gas > 0.05 && c.nitro > 0;
  c.boosting = canBoost && (held && c.launch === 'off' || c.push > 0);
  c.nitroActive = drift(c.nitroActive, +c.boosting, c.boosting ? 10 : 7, h);
  if (c.nitroActive < 0.001) c.nitroActive = 0;
  if (!c.boosting) return 0;
  const burn = min(c.nitro, 0.22 * h);
  c.nitro = max(0, c.nitro - burn);
  return t.boost * (burn / (0.22 * h)) * clamp((t.top / 3.6 - speed * cos(c.slip)) / 15);
}
function recharge(c, h, held, acceleration) {
  if (c.boosting || held || c.pedal > 0.1 || c.gear < 1 || c.nitro >= 1) return;
  const kmh = c.speed * 3.6;
  const driftGain = c.drifting && abs(c.slip) >= 0.1 && abs(c.slip) <= 0.95 && kmh >= 30 ? 1.4 : 0;
  const driveGain = c.gas > 0.2 && acceleration > 0.35 && c.speed > 0 ? c.gas * 0.85 : 0;
  c.nitro = min(1, c.nitro + 0.07 * h * max(driftGain, driveGain, 0.7 * clamp((kmh - 90) / 75)));
}
// Highvale's stepDrive(); surfaceGrip and brakeScale stand in for its road/gravel/grass surfaces and wet loss
function stepDrive(c, h, turn, gas, back, hand, surfaceGrip, brakeScale, rough, nitro, grade, analog) {
  const u = abs(c.speed), fast = clamp(u / 38), t = c.tune;
  const rise = 4.6 - 1.8 * fast, release = 6.5 - 1.5 * fast;
  c.input = approach(c.input, turn, analog ? 9 : !turn ? release : turn * c.input < 0 ? release + rise : rise, h);
  let target = analog ? Math.sign(turn) * abs(turn) ** 1.6 : turn;
  let rate = analog ? 9 : !turn ? release : turn * c.steeringCommand < 0 ? release + rise : rise;
  if (c.calm) {
    const road = smooth(5, 30, u);
    const up = mix(CALM.rise[0], CALM.rise[1], road), down = mix(CALM.release[0], CALM.release[1], road);
    const back = !turn || (turn * c.steeringCommand >= 0 && abs(target) < abs(c.steeringCommand));
    if (!hand && !c.drifting) target *= mix(1, CALM.authority, smooth(CALM.from, CALM.to, max(u, c.aimSpeed)));
    rate = turn * c.steeringCommand < 0 ? up + down : analog ? CALM.touch[+back] : back ? down : up;
  }
  c.steeringCommand = approach(c.steeringCommand, target, rate, h);
  c.throttleInput = approach(c.throttleInput, +gas, analog ? 12 : gas ? 5 : 9, h);
  c.brakeInput = approach(c.brakeInput, +back, analog ? 14 : 12, h);
  transmission(c, h);
  launch(c, h, hand, nitro);
  hand = hand && !c.releaseHand;
  c.braking = !!(hand || c.pedal > 0.05);
  c.handbrake = !!hand; c.brakeLoad = hand ? 0 : c.pedal;
  driftState(c, h, hand, u);
  const power = engine(c, h, u);
  const air = 0.5 * 1.225 * u * u / t.mass;
  const drag = air * t.drag + 0.012 * G * (1 + 1.2 * rough);
  const coast = (c.gas < 0.05 && c.pedal < 0.05 && u > 0.3 ? 1 : 0) * clamp(u / 4);
  const slide = c.drifting ? 6 * abs(sin(c.slip)) + (hand ? 1.5 : 0) : 0;
  const brake = c.pedal * t.brakeAssist * brakeScale * clamp(u / 4);
  const extra = nitrous(c, h, nitro, rough < 0.5);
  const terminal = c.model === 'gtr' ? smooth(45, 57, c.speed) * c.gas * (air * t.drag + 0.24 + min(2.1, max(0, t.top / 3.6 - c.speed) * 0.21)) : 0;
  const before = c.speed;
  c.gradeAngle = grade;
  const hill = -G * sin(grade) * (c.gas > 0 ? 1 : clamp(u));
  const limiter = c.gear > 0 && c.gear < t.ratios.length && c.rpm > t.limit - 1;
  const driving = c.pedal <= 0.05 && (!hand || c.drifting) && !limiter;
  c.surface = surfaceGrip; c.brakeScale = brakeScale;
  const tyres = tyreForces(c, h, surfaceGrip, air, driving ? power * c.gas : 0);
  const assist = c.gear > 0 ? t.accel * c.gas * clamp(1 - before * cos(c.slip) / t.forwardLimit) : 0;
  const thrust = tyres + (driving ? assist + extra + terminal + c.push : 0);
  const speed = before + (thrust * cos(c.slip) - c.sideForce * sin(c.slip) + hill) * h;
  const crossing = c.braking && speed * before <= 0;
  c.speed = crossing ? 0 : Math.sign(speed) * min(t.top / 3.6, max(0, abs(speed) - (drag + coast + slide + brake) * h));
  const acceleration = (c.speed - before) / h;
  c.longitudinalG = drift(c.longitudinalG, clamp(acceleration / G, -2, 1.3), 9, h);
  handling(c, h, u, hand, thrust);
  recharge(c, h, nitro, acceleration);
}

// --- bodyMotion.js: the sprung body on four springs, dampers and anti-roll bars -------------------------------------
const TOURING = [42000, 2400, 4300, 12500, 46000, 2600, 4600, 6500];
const SPORT = [56000, 3000, 5200, 15000, 61000, 3200, 5500, 9000];
function sprungBody(s, dt) {
  const travel = s.travel, speed = s.travelV;
  const rate = s.tune.mass < 1400 || s.factory ? SPORT : TOURING;
  const mass = s.tune.mass, scale = max(0.8, mass / 1550);
  const accel = clamp(s.longitudinalG, -1.9, 1.9), turn = clamp(s.lateralG, -1.8, 1.8);
  const gravity = mass * G;
  const transfer = gravity * s.cgHeight * accel / s.base;
  const rollMoment = gravity * (s.cgHeight - 0.1) * turn;
  const steps = Math.ceil(dt * 120), h = dt / steps;
  for (let ax = 0; ax < 2; ax++) {
    const k = ax * 4, j = ax * 2;
    const longitudinal = (ax ? -1 : 1) * transfer * 0.5;
    const fraction = (ax ? s.toFront : s.toRear) / s.base;
    const side = rollMoment * fraction / (2 * s.track[ax]);
    for (let step = 0; step < steps; step++) {
      const bar = rate[k + 3] * (travel[j] - travel[j + 1]) * scale;
      for (let i = j; i <= j + 1; i++) {
        const load = longitudinal + (i === j ? 1 : -1) * (side - bar);
        const damp = rate[k + (speed[i] < 0 ? 1 : 2)];
        const f = load - (rate[k] * travel[i] + damp * speed[i]) * scale;
        speed[i] += f * h / (mass * 0.25);
        travel[i] = clamp(travel[i] + speed[i] * h, -0.065, 0.065);
      }
    }
  }
  const front = (travel[0] + travel[1]) * 0.5, rear = (travel[2] + travel[3]) * 0.5;
  const roll = (travel[1] - travel[0] + travel[3] - travel[2]) * 0.25;
  // (Highvale's -Z-forward frame to ours: both rotations change sign)
  s.bodyY = (front + rear) * 0.5;
  s.bodyPitch = -clamp((front - rear) / s.base, -0.028, 0.028);
  s.bodyRoll = -clamp(roll / s.track[0], -0.042, 0.042);
}

// --- the port: Highvale's car on our entity -------------------------------------------------------------------------
function state(c, info) {
  let s = c._hv;
  if (!s || s.info !== info) {
    const nitro = c.nitro;
    s = c._hv = { info, factory: info.factory || null, travel: new Float64Array(4), travelV: new Float64Array(4),
      bodyY: 0, bodyPitch: 0, bodyRoll: 0, jp: 0, jr: 0, lastAng: 0, time: 0 };
    configureDrive(s, info);
    resetDrive(s);
    if (c.nitro === undefined) initNitro(c);
    s.nitro = nitro ?? c.nitro;
  }
  if (c.nitro === undefined) initNitro(c);
  return s;
}

/**
 * One frame of Highvale handling for car entity `c` with handling info `info` (the drive's `hv`, js/vehicle-specs.js).
 * keys: the controller's keys (forward/backward/left/right 0..1, up = handbrake, nitro/sprint = nitro).
 * `collide(c)` resolves the car against the world after each sub-step. Returns { braking, nitroOn }.
 */
export function stepHighvale(c, keys, dt, collide, info) {
  const s = state(c, info);
  const k = HV.scale;
  const turn = keys.left ? +keys.left : keys.right ? -keys.right : 0;
  const nitro = !!(keys.nitro || keys.sprint);
  const back = keys.backward ? +keys.backward : 0, hand = !!keys.up;
  const gas = max(keys.forward ? +keys.forward : 0, nitro && !back && !hand ? 1 : 0);
  const analog = (turn !== 0 && abs(turn) !== 1) || (gas > 0 && gas < 1) || (back > 0 && back < 1);
  const gm = c.grassMix || 0;
  const surfaceGrip = wetGrip() * (1 - 0.35 * gm), brakeScale = wetBrake();
  // the slope under the car (js/controllers.js kerbPitch: negative is nose up), Highvale's grade is positive uphill
  const grade = clamp(-(c.kerbPitch || 0), -0.3, 0.3);
  const steps = Math.ceil(dt * max(HV.minSteps, abs(c.speed) * 3.5 + Math.hypot(c.vx || 0, c.vz || 0) * 3.5));
  const h = dt / steps;
  s.nitro = c.nitro;
  s.calm = !keys.auto;
  for (let i = 0; i < steps; i++) {
    s.time += h;
    // the entity as the collisions last left it: world velocity, and from it Highvale's speed and slip angle
    const H = c.heading, sinH = sin(H), cosH = cos(H);
    const Vx = sinH * c.speed + (c.vx || 0), Vz = cosH * c.speed + (c.vz || 0);
    const along = Vx * sinH + Vz * cosH, Vw = Math.hypot(Vx, Vz);
    if (Vw > 0.05 * k) {
      const sign = along >= 0 ? 1 : -1;
      let slip = wrap(H - Math.atan2(sign * Vx, sign * Vz));
      let mag = Vw / k;
      // knocked past Highvale's 69 degree slip limit (a crash): the tyres scrub the excess off
      if (abs(slip) > 1.2) { mag *= max(0, cos(abs(slip) - 1.2)); slip = Math.sign(slip) * 1.2; }
      s.speed = sign * mag; s.slip = slip;
    } else { s.speed = along / k; }
    if (s.gear < 0 && s.speed > 0.5) s.gear = 1;
    // a collision changed the spin: take it
    if (abs((c.angularVel || 0) - s.lastAng) > 1e-6) s.yawRate = c.angularVel || 0;

    stepDrive(s, h, turn, gas, back, hand, surfaceGrip, brakeScale, gm, nitro, grade, analog);

    const u = abs(s.speed);
    const yawStep = s.yawRate * clamp(u * 3);
    const Hn = H + yawStep * h, psi = Hn - s.slip;
    const W = s.speed * k, wx = sin(psi) * W, wz = cos(psi) * W;
    const sn = sin(Hn), cn = cos(Hn);
    c.heading = Hn;
    c.speed = wx * sn + wz * cn;
    const side = wx * cn - wz * sn;
    c.vx = cn * side; c.vz = -sn * side;
    c.angularVel = s.lastAng = yawStep;
    c.steerAngle = s.steer;
    c.position.x += wx * h;
    c.position.z += wz * h;
    collide(c);
  }
  c.nitro = s.nitro;
  c.nitroActive = !!s.boosting;
  // the sprung body (Highvale bodyMotion.js) plus our kerb jolts (controllers.js kicks pitchVel / rollVel / heaveVel)
  if (dt > 0 && dt <= 0.15) sprungBody(s, dt);
  const p = c.chassisPivot;
  if (p) {
    const n = Math.ceil(dt * 120), h = dt / n;
    for (let i = 0; i < n; i++) {
      c.pitchVel = (c.pitchVel || 0) + (-s.jp * 68 - (c.pitchVel || 0) * 11.2) * h;
      c.rollVel = (c.rollVel || 0) + (-s.jr * 68 - (c.rollVel || 0) * 11.2) * h;
      s.jp = clamp(s.jp + c.pitchVel * h, -0.2, 0.2);
      s.jr = clamp(s.jr + c.rollVel * h, -0.2, 0.2);
      c.heaveVel = (c.heaveVel || 0) + (-(c.heaveY || 0) * 85 - (c.heaveVel || 0) * 12) * h;
      c.heaveY = clamp((c.heaveY || 0) + c.heaveVel * h, -0.08, 0.14);
    }
    p.rotation.x = s.jp + s.bodyPitch;
    p.rotation.z = s.jr + s.bodyRoll;
  }
  // for the camera (js/cameras.js), HUD and tests: Highvale's live state
  c.highvale = s;
  return { braking: s.braking, nitroOn: !!s.boosting };
}

// Handling specs for the player's cars, each modelled on a comparable real car's published road-test figures, and
// the road-surface state (wet roads in the rain). Look a car up by its id; js/controllers.js (the taxi) and
// js/gameplay.js (CUSTOM_CARS and addCar) read it. Checked by tools/melbourne/test-handling.cjs.
//
// How the figures map onto the game (this is an arcade game, so the scale is deliberately not 1:1):
//  - Every km/h the player sees on the speedo is the physics speed / DISPLAY_DIV (js/travel-scale.js), so "0-100" below
//    is 0-100 on the SPEEDO (50 m/s of physics speed) and the time is the real car's 0-100 km/h time.
//  - Braking: a real car stops from 100 km/h in about 36-42 m, a deceleration of ~1 g. In the game the car is going
//    DISPLAY_DIV times faster at 100 on the speedo, so the same ~1 g stops it in the real distance x DISPLAY_DIV^2.
//  - Lateral grip (a steady circle at 50 on the speedo) is about 1.7x the real skidpad figure: grippy and forgiving,
//    where a sim would be twitchy.
// Real figures are approximate, rounded from magazine tests (Car and Driver, MotorTrend, Wheels, CarAdvice/Drive.com.au).
import { travelDrive, DISPLAY_DIV } from './travel-scale.js';

/** Road state shared with the physics: wet runs 0 (dry) to 1 (rain), set by js/lighting.js with the weather */
export const roadState = { wet: 0 };
/** Tyre grip on the wet: -30% in full rain, and the brakes bite 35% less */
export const wetGrip = () => 1 - 0.3 * roadState.wet;
export const wetBrake = () => 1 - 0.35 * roadState.wet;

const base = { reverseSpeed: 11.5, rolling: 0.17, coast: 0.6, wheelbase: 2.76 };
// real: { model, zeroTo100 (s), brake100 (m) }; the rest is the raw handling that travelDrive scales (see drive() in gameplay.js)
// top: speedo km/h, accel: m/s2, power: power-limit speed, brake: m/s2, lat: lateral g in the circle test
// pitch / roll: body lean (radians per full acceleration, radians per g of cornering), soft cars lean more
export const SPECS = {
  taxi: { real: { model: 'Toyota Camry 2.5 (taxi spec)', zeroTo100: 9.0, brake100: 39 },
    top: 130, accel: 7.38, power: 15, brake: 7.06, lat: 1.36, pitch: 0.04, roll: 0.06 },
  barrina: { real: { model: 'VW Golf GTI Mk7 (hot hatch)', zeroTo100: 6.4, brake100: 36 },
    top: 190, accel: 9.02, power: 17, brake: 7.69, lat: 1.6, pitch: 0.035, roll: 0.05, wheelbase: 2.55 },
  comodo: { real: { model: 'Holden Commodore SS (VF)', zeroTo100: 5.2, brake100: 37 },
    top: 210, accel: 10.89, power: 17, brake: 7.47, lat: 1.5, pitch: 0.04, roll: 0.055 },
  police: { real: { model: 'Ford Falcon XR6 Turbo (pursuit)', zeroTo100: 6.0, brake100: 38 },
    top: 210, accel: 9.56, power: 17, brake: 7.26, lat: 1.5, pitch: 0.04, roll: 0.055 },
  strainger: { real: { model: 'Ford Ranger 3.2 diesel (ute)', zeroTo100: 10.0, brake100: 42 },
    top: 150, accel: 6.13, power: 17, brake: 6.52, lat: 1.25, pitch: 0.05, roll: 0.075, wheelbase: 3.2 },
  territorial: { real: { model: 'Kia Carnival (van / people mover)', zeroTo100: 9.5, brake100: 41 },
    top: 150, accel: 6.39, power: 17, brake: 6.69, lat: 1.2, pitch: 0.05, roll: 0.08 },
  'rcc-roadster': { real: { model: 'BMW Z4 sDrive30i (convertible)', zeroTo100: 5.5, brake100: 36 },
    top: 230, accel: 10.35, power: 17, brake: 7.69, lat: 1.6, pitch: 0.035, roll: 0.045, wheelbase: 2.7 },
  clubbie: { real: { model: 'Audi R8 V10 (supercar)', zeroTo100: 3.8, brake100: 33 },
    top: 273, accel: 10.79, power: 30, brake: 8.57, lat: 1.8, pitch: 0.03, roll: 0.035, wheelbase: 2.7, drag: 0.0005 }
};
// the braking distance the game car should manage from 100 on the speedo (see the note at the top)
for (const s of Object.values(SPECS)) s.real.brakeGame = Math.round(s.real.brake100 * DISPLAY_DIV ** 2);

const G = 9.81, K = 1.3; // K: TRAVEL_SCALE
/** The handling object (as controllers.js reads it) for a car id, or null when it has no spec */
export function specDrive(id, extra = {}) {
  const s = SPECS[id];
  if (!s) return null;
  // the downforce term in controllers.js adds ~7% grip at the circle test's speed
  const grip = s.lat * G / K / 1.07;
  return travelDrive({ ...base, wheelbase: s.wheelbase || base.wheelbase, speed: s.top * DISPLAY_DIV / 3.6 / K,
    acceleration: s.accel, powerSpeed: s.power, brake: s.brake, drag: s.drag ?? 0.00074,
    grip, cornering: grip * 1.05, pitch: s.pitch, roll: s.roll, ...extra });
}

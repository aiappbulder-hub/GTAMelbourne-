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
// handling: every player car drives on Highvale's model (js/highvale-handling.js, `handling: 'highvale'`, the default):
// its tuning is derived from top / real.zeroTo100 / real.brake100 / lat / wheelbase / mass (/ height), or a spec names one
// of Highvale's own profiles with `highvale: '<id>'`. `handling: 'skyline'` uses Skyline Run's model instead
// (js/skyline-handling.js). The GFX "Classic handling" setting brings back the old model: the figures below
// (accel / power / brake / lat through controllers.js), or the spec's `classicHandling` (the Mustang: 'skyline').
// mass (kg) and height (m) only feed Highvale's model (weight transfer, yaw inertia, body roll).
// audio: 'skyline' gives the car Skyline Run's engine, turbo, squeal and pass-by sound (js/skyline-audio.js); any spec can set it.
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
    top: 130, accel: 6.75, power: 15, brake: 7.36, lat: 1.36, mass: 1500, pitch: 0.04, roll: 0.06 },
  barrina: { real: { model: 'VW Golf GTI Mk7 (hot hatch)', zeroTo100: 6.4, brake100: 36 },
    top: 190, accel: 8.51, power: 17, brake: 7.99, lat: 1.6, mass: 1350, pitch: 0.035, roll: 0.05, wheelbase: 2.55 },
  comodo: { real: { model: 'Holden Commodore SS (VF)', zeroTo100: 5.2, brake100: 37 },
    top: 210, accel: 10.38, power: 17, brake: 7.77, lat: 1.5, mass: 1750, pitch: 0.04, roll: 0.055 },
  police: { real: { model: 'Ford Falcon XR6 Turbo (pursuit)', zeroTo100: 6.0, brake100: 38 },
    top: 210, accel: 9.05, power: 17, brake: 7.56, lat: 1.5, mass: 1750, pitch: 0.04, roll: 0.055 },
  strainger: { real: { model: 'Ford Ranger 3.2 diesel (ute)', zeroTo100: 10.0, brake100: 42 },
    top: 150, accel: 5.58, power: 17, brake: 6.82, lat: 1.25, mass: 2100, height: 1.85, pitch: 0.05, roll: 0.075, wheelbase: 3.2 },
  territorial: { real: { model: 'Kia Carnival (van / people mover)', zeroTo100: 9.5, brake100: 41 },
    top: 150, accel: 5.85, power: 17, brake: 6.99, lat: 1.2, mass: 2100, height: 1.75, pitch: 0.05, roll: 0.08 },
  // Earth Online cars (js/eo-cars.js): US body styles, so each is rated by a comparable common car
  'eo-compactHatch': { real: { model: 'Mazda2 (light hatch)', zeroTo100: 10.5, brake100: 40 },
    top: 180, accel: 5.4, power: 16, brake: 7.2, lat: 1.35, mass: 1100, pitch: 0.045, roll: 0.065, wheelbase: 2.56 },
  'eo-sedan': { real: { model: 'Toyota Camry 2.5 (mid-size sedan)', zeroTo100: 9.0, brake100: 39 },
    top: 200, accel: 6.3, power: 16, brake: 7.4, lat: 1.4, mass: 1500, pitch: 0.04, roll: 0.06, wheelbase: 2.82 },
  'eo-wagon': { real: { model: 'Subaru Outback (wagon)', zeroTo100: 8.5, brake100: 40 },
    top: 200, accel: 6.6, power: 16, brake: 7.2, lat: 1.3, mass: 1600, height: 1.6, pitch: 0.045, roll: 0.07, wheelbase: 2.79 },
  'eo-compactSuv': { real: { model: 'Mazda CX-5 (compact SUV)', zeroTo100: 9.2, brake100: 41 },
    top: 190, accel: 6.1, power: 16, brake: 7.0, lat: 1.25, mass: 1600, height: 1.7, pitch: 0.05, roll: 0.08, wheelbase: 2.68 },
  'eo-pickup': { real: { model: 'Ford F-150 (full-size pickup)', zeroTo100: 7.8, brake100: 44 },
    top: 170, accel: 7.0, power: 17, brake: 6.6, lat: 1.1, mass: 2300, height: 1.95, pitch: 0.055, roll: 0.09, wheelbase: 3.68 },
  'eo-deliveryVan': { real: { model: 'Mercedes Sprinter (delivery van)', zeroTo100: 13, brake100: 45 },
    top: 150, accel: 4.3, power: 15, brake: 6.3, lat: 1.0, mass: 2400, height: 2.5, pitch: 0.06, roll: 0.1, wheelbase: 3.3 },
  'eo-boxTruck': { real: { model: 'Isuzu NPR (light box truck)', zeroTo100: 16, brake100: 50 },
    top: 110, accel: 4.2, power: 14, brake: 5.8, lat: 0.85, mass: 4000, height: 3.0, pitch: 0.065, roll: 0.115, wheelbase: 4.32 },
  'eo-patrolSedan': { real: { model: 'Dodge Charger Pursuit', zeroTo100: 6.5, brake100: 38 },
    top: 210, accel: 8.6, power: 17, brake: 7.5, lat: 1.5, mass: 1900, pitch: 0.04, roll: 0.055, wheelbase: 3.05 },
  'rcc-roadster': { real: { model: 'BMW Z4 sDrive30i (convertible)', zeroTo100: 5.5, brake100: 36 },
    top: 230, accel: 9.84, power: 17, brake: 7.99, lat: 1.6, mass: 1500, height: 1.3, pitch: 0.035, roll: 0.045, wheelbase: 2.7, audio: 'skyline' },
  clubbie: { real: { model: 'Audi R8 V10 (supercar)', zeroTo100: 3.8, brake100: 33 },
    top: 273, accel: 10.65, power: 30, brake: 8.74, lat: 1.8, mass: 1600, height: 1.24, pitch: 0.03, roll: 0.035, wheelbase: 2.7, audio: 'skyline' },
  // The player's motorbike (js/motorbike.js): the bikies' chopper. Light and very quick; the bike leans itself, so no body roll here
  motorbike: { real: { model: 'Ducati Monster 1200 (naked bike)', zeroTo100: 3.2, brake100: 33 },
    top: 240, accel: 11, power: 28, brake: 8.5, lat: 1.7, mass: 420, height: 1.1, pitch: 0.0, roll: 0.0, wheelbase: 1.95 },
  // Skyline Run's car (js/skyline-mustang.js): a RWD muscle car, quick and loose, less grip than the R8 so it drifts
  // Highvale's own Mustang profile ('gtr' in Highvale's drivingProfiles.js: 0-100 in 3.4 s, 350 km/h); with Classic
  // handling on it goes back to Skyline Run's model (classicHandling: 'skyline', 0-100 in 2.6 s, ~300 km/h)
  'skyline-mustang': { real: { model: 'Highvale Mustang GT-R (Highvale gtr profile)', zeroTo100: 3.4, brake100: 19 },
    top: 350, accel: 10.9, power: 32, brake: 8.5, lat: 1.62, mass: 1120, pitch: 0.04, roll: 0.045, wheelbase: 2.72, audio: 'skyline',
    highvale: 'gtr', classicHandling: 'skyline' },
  // Skyline Run's traffic cars, drivable (js/skyline-cars.js). The supercars drive on Highvale's own profiles for them
  // (Highvale drivingProfiles.js shares: centenario / katana -> veneno, turbo -> strix, rosso -> mclaren; real figures
  // are those profiles'); with Classic handling they go back to Skyline handling with their own pull and drag
  // (sky: { power: x the Mustang's engine, drag: Skyline's quadratic drag }). The everyday cars derive Highvale tunings
  // from their figures like the other road cars
  'skyline-centenario': { real: { model: 'Lamborghini Centenario (Highvale handling)', zeroTo100: 2.8, brake100: 19 },
    top: 345, accel: 10.9, power: 32, brake: 8.5, lat: 1.7, pitch: 0.03, roll: 0.035, wheelbase: 2.69, audio: 'skyline',
    handling: 'highvale', highvale: 'veneno', classicHandling: 'skyline', sky: { power: 0.92, drag: 0.00033 } },
  'skyline-katana': { real: { model: 'Lamborghini Aventador SVJ (Highvale handling)', zeroTo100: 2.8, brake100: 19 },
    top: 345, accel: 10.9, power: 32, brake: 8.5, lat: 1.7, pitch: 0.03, roll: 0.035, wheelbase: 2.57, audio: 'skyline',
    handling: 'highvale', highvale: 'veneno', classicHandling: 'skyline', sky: { power: 0.9, drag: 0.00032 } },
  'skyline-turbo': { real: { model: 'Porsche 911 Turbo S (Highvale handling)', zeroTo100: 3.03, brake100: 19 },
    top: 326, accel: 10.9, power: 32, brake: 8.5, lat: 1.7, pitch: 0.035, roll: 0.04, wheelbase: 2.45, audio: 'skyline',
    handling: 'highvale', highvale: 'strix', classicHandling: 'skyline', sky: { power: 0.96, drag: 0.0004 } },
  'skyline-rosso': { real: { model: 'Ferrari LaFerrari (Highvale handling)', zeroTo100: 3.25, brake100: 19 },
    top: 309, accel: 10.9, power: 32, brake: 8.5, lat: 1.7, pitch: 0.03, roll: 0.035, wheelbase: 2.66, audio: 'skyline',
    handling: 'highvale', highvale: 'mclaren', classicHandling: 'skyline', sky: { power: 0.88, drag: 0.00031 } },
  'skyline-zhiguli': { real: { model: 'Lada 2107 1.5 (Zhiguli)', zeroTo100: 16, brake100: 46 },
    top: 145, accel: 4.3, power: 14, brake: 6.2, lat: 1.0, mass: 1060, pitch: 0.065, roll: 0.11, wheelbase: 2.47 },
  'skyline-altezza': { real: { model: 'Toyota Altezza RS200 (Lexus IS200)', zeroTo100: 7.5, brake100: 38 },
    top: 230, accel: 7.4, power: 16, brake: 7.6, lat: 1.5, mass: 1360, pitch: 0.04, roll: 0.055, wheelbase: 2.67 },
  'skyline-mpv': { real: { model: 'Toyota Estima (MPV)', zeroTo100: 11, brake100: 42 },
    top: 175, accel: 5.2, power: 16, brake: 6.9, lat: 1.15, mass: 1750, height: 1.75, pitch: 0.05, roll: 0.085, wheelbase: 2.69 },
  'skyline-suv': { real: { model: 'Toyota Land Cruiser Prado (SUV)', zeroTo100: 10, brake100: 43 },
    top: 175, accel: 5.6, power: 16, brake: 6.8, lat: 1.15, mass: 2100, height: 1.85, pitch: 0.055, roll: 0.09, wheelbase: 2.7 },
  // Highvale's procedural cab-over box truck (js/skyline-cars.js)
  'skyline-delivery': { real: { model: 'Isuzu NPR (cab-over box truck)', zeroTo100: 16, brake100: 50 },
    top: 110, accel: 4.2, power: 14, brake: 5.8, lat: 0.85, mass: 4000, height: 3.0, pitch: 0.065, roll: 0.115, wheelbase: 4.2 }
};
// Snake's black Aventador SVJ (js/rival.js): the Katana's own spec, so it drives (and sounds) the same once it is yours
SPECS['skyline-snake'] = { ...SPECS['skyline-katana'], real: { ...SPECS['skyline-katana'].real, model: 'Lamborghini Aventador SVJ, black (Snake\'s; Highvale handling)' } };
// the braking distance the game car should manage from 100 on the speedo (see the note at the top)
// (Highvale and Skyline handling keep the real times at DISPLAY_DIV x the speed, so their distances are DISPLAY_DIV x, not
// squared; brakeClassic is the classic model's)
for (const s of Object.values(SPECS)) {
  s.real.brakeGame = Math.round(s.real.brake100 * DISPLAY_DIV);
  s.real.brakeClassic = Math.round(s.real.brake100 * DISPLAY_DIV ** 2);
}

const G = 9.81, K = 1.3; // K: TRAVEL_SCALE
/** The handling object (as controllers.js reads it) for a car id, or null when it has no spec */
export function specDrive(id, extra = {}) {
  const s = SPECS[id];
  if (!s) return null;
  // the downforce term in controllers.js adds ~7% grip at the circle test's speed
  const grip = s.lat * G / K / 1.07;
  return travelDrive({ ...base, wheelbase: s.wheelbase || base.wheelbase, speed: s.top * DISPLAY_DIV / 3.6 / K,
    acceleration: s.accel, powerSpeed: s.power, brake: s.brake, drag: s.drag ?? 0.0002,
    grip, cornering: grip * 1.05, pitch: s.pitch, roll: s.roll, handling: s.handling || 'highvale',
    ...(s.classicHandling ? { classicHandling: s.classicHandling } : {}),
    // Highvale's model (js/highvale-handling.js) builds its tuning from these
    hv: { id, factory: s.highvale || null, top: s.top, zeroTo100: s.real.zeroTo100, brake100: s.real.brake100, lat: s.lat,
      wheelbase: s.wheelbase || base.wheelbase, mass: s.mass, height: s.height },
    ...(s.sky ? { skyPower: s.sky.power, skyDrag: s.sky.drag } : {}), ...extra });
}

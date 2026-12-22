// Shops and money: the tuning table for js/shops.js (every number here is a designer's knob).
// Ported in idea from Leonida (MIT, BridgeMind): its 24/7 stores, Bullet Barn, chop shop and Pay 'n' Spray. All names are fictional.
// Coordinates are world metres (x = east, z = south). A store stands on the footpath in front of its door (door: the foot of a
// real building's wall; h: the way out from that wall).

export const SHOP_TUNING = {
  // hold-ups (js/holdup.js), by the store's risk 1..3
  robSeconds: [9, 11, 13],    // gun on the shopkeeper this long to empty the till
  robCash: [[300, 700], [600, 1400], [1100, 2600]], // a full bag (rounded to $10)
  robStars: [2, 2, 3],        // on the way out (one more if the silent alarm went)
  robCooldown: [240, 330, 420], // s before the same store has cash again
  chopStopSpeed: 3,           // m/s: slow enough to count as "driven in"
  chopHold: 1.2,              // s stopped in the marker before the crew takes the car
  chopShare: 0.4,             // of the car's value
  chopRange: [150, 3000],     // clamp on the payout
  chopPoliceCash: 150, chopPoliceStars: 2, // a police car: scrap price and the heat
  sprayBase: 100, sprayPerStar: 80, // $100 at one star ... $420 at five (max $500)
  spraySeconds: 3.5, sprayCopRange: 40, // a cop within this many metres sees you: refused
  markerRange: 220            // markers are drawn only this close
};

// kind: 'store' | 'gun' | 'chop' | 'spray'; r: marker radius; model: the clerk (js/people.js id); style: 'milkbar' | 'servo'
export const SHOPS = [
  { id: 'owl_lygon', kind: 'store', name: 'Night Owl Convenience, Lygon St', x: 351.43, z: -1140.25, r: 3, door: { x: 352.04, z: -1141.73 }, h: 5.89, style: 'milkbar', risk: 1, model: 'Male_Adult_07' },
  { id: 'servo_cityrd', kind: 'store', name: 'Southbank Servo, City Rd', x: -849.32, z: 906.55, r: 3, door: { x: -847.84, z: 905.94 }, h: 5.105, style: 'servo', risk: 2, model: 'Female_Adult_06' },
  { id: 'owl_smith', kind: 'store', name: 'Night Owl Convenience, Smith St', x: 1702.48, z: -466.12, r: 3, door: { x: 1703.96, z: -465.51 }, h: 4.32, style: 'milkbar', risk: 3, model: 'Male_Adult_12' },
  { id: 'servo_swan', kind: 'store', name: 'Swan St Servo', x: 1559.60, z: 1561.93, r: 3, door: { x: 1560.73, z: 1560.80 }, h: 5.498, style: 'servo', risk: 3, model: 'Female_Adult_09' },
  { id: 'owl_sturt', kind: 'store', name: 'Night Owl Convenience, Southbank Blvd', x: -252.59, z: 878.67, r: 3, door: { x: -254.07, z: 879.28 }, h: 1.963, style: 'milkbar', risk: 2, model: 'Male_Adult_04' },
  { id: 'owl_errol', kind: 'store', name: 'Night Owl Convenience, Errol St', x: -957.65, z: -1814.82, r: 3, door: { x: -959.13, z: -1815.43 }, h: 1.178, style: 'milkbar', risk: 1, model: 'Male_Adult_17' },
  { id: 'gunshop', kind: 'gun', name: 'Southern Cross Firearms', x: -1276, z: -1356, r: 5, model: 'Male_Adult_10', h: 1.5 },
  { id: 'chop', kind: 'chop', name: 'West Melbourne Wreckers (chop shop)', x: -1834, z: -955, r: 8 },
  { id: 'spray', kind: 'spray', name: 'Gipps St Panel & Paint', x: 2058, z: -585, r: 8 }
];

// The gun shop's stock: only weapons that exist in js/weapons.js. A purchase gives a full magazine (reserve ammo is unlimited in this game)
export const GUN_PRICES = { pistol: 150, uzi: 650, shotgun: 800, m4: 1500, sniper: 2500, rocket: 4000 };

// What a traffic car is worth by body type (an own car is valued from js/vehicle-specs.js instead)
export const TRAFFIC_VALUE = { sedan: 1200, hatch: 900, suv: 1800, pickup: 1500, taxi: 1000, van: 1400, ute: 1500, wagon: 1300 };

// Respray colours
export const SPRAY_COLOURS = [0xc0392b, 0x1f4e9a, 0x1c1c1e, 0xe8e8e8, 0x2e7d32, 0xf2b01e, 0x6a1b9a, 0xff6f00];

/** A car's street value from its handling spec: top speed and 0-100 time (a Camry-class sedan ~ $1,400; a supercar ~ $3,500) */
export function valueFromSpec(spec) {
  if (!spec) return 1000;
  return Math.max(400, Math.round((300 + spec.top * 6 + (12 - spec.real.zeroTo100) * 120) / 10) * 10);
}

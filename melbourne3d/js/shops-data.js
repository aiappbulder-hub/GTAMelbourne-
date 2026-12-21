// Shops and money: the tuning table for js/shops.js (every number here is a designer's knob).
// Ported in idea from Leonida (MIT, BridgeMind): its 24/7 stores, Bullet Barn, chop shop and Pay 'n' Spray. All names are fictional.
// Coordinates are world metres (x = east, z = south) at footpaths / kerbs the story's places table already checks (js/story/places.js).

export const SHOP_TUNING = {
  robSeconds: 4.5,            // aim at the clerk this long and the bag is full (lowering the gun drains it)
  robCash: [300, 1200],       // what is in the bag (rounded to $10)
  robStars: 2,                // the silent alarm: at least this many stars the moment the clerk starts bagging
  robCooldown: 300,           // s before the same store has cash again
  chopStopSpeed: 3,           // m/s: slow enough to count as "driven in"
  chopHold: 1.2,              // s stopped in the marker before the crew takes the car
  chopShare: 0.4,             // of the car's value
  chopRange: [150, 3000],     // clamp on the payout
  chopPoliceCash: 150, chopPoliceStars: 2, // a police car: scrap price and the heat
  sprayBase: 100, sprayPerStar: 80, // $100 at one star ... $420 at five (max $500)
  spraySeconds: 3.5, sprayCopRange: 40, // a cop within this many metres sees you: refused
  markerRange: 220            // markers are drawn only this close
};

// kind: 'store' | 'gun' | 'chop' | 'spray'; r: marker radius; model: the clerk (js/people.js id); h: the clerk's heading
export const SHOPS = [
  { id: 'owl_lygon', kind: 'store', name: 'Night Owl Convenience, Lygon St', x: 356, z: -1128, r: 6, model: 'Male_Adult_07', h: 0.6 },
  { id: 'servo_cityrd', kind: 'store', name: 'Southbank Servo, City Rd', x: -880, z: 896, r: 6, model: 'Female_Adult_06', h: 2.4 },
  { id: 'owl_smith', kind: 'store', name: 'Night Owl Convenience, Smith St', x: 1701, z: -481, r: 6, model: 'Male_Adult_12', h: -1.2 },
  { id: 'servo_swan', kind: 'store', name: 'Swan St Servo', x: 1514, z: 1591, r: 6, model: 'Female_Adult_09', h: 1.0 },
  { id: 'owl_sturt', kind: 'store', name: 'Night Owl Convenience, Southbank Blvd', x: -226, z: 858, r: 6, model: 'Male_Adult_04', h: 0 },
  { id: 'owl_errol', kind: 'store', name: 'Night Owl Convenience, Errol St', x: -960, z: -1805, r: 6, model: 'Male_Adult_17', h: 3.0 },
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

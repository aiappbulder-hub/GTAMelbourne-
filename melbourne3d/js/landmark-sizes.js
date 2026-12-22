// The landmarks' sizes (js/melbourne-landmarks.js builds them; tools/melbourne/check-places.mjs keeps story places out of
// their colliders). No three.js here, so node can read it.

export const LANDMARKS = [
  // id, OSM site, long x short (m), height (m), long side along ('x' = the grid's east-west, 'z' = north-south)
  ['eureka', 'Eureka Tower', 50, 42, 297, 'x'],
  // (St Paul's: its OSM footprint is 31 m across Swanston St's side by 83 m along it, Flinders Lane to Flinders St; a box
  // turned the other way used to stand 25 m across Rutledge and Hosier Lanes)
  ['stpauls', "St Paul's Cathedral", 82, 31, 98, 'z'],
  ['mcg', 'Melbourne Cricket Ground', 268, 240, 75, 'x'],
  ['parliament', 'Parliament House', 115, 80, 32, 'z'],
  ['reb', 'Royal Exhibition Building', 155, 92, 68, 'x'],
  ['shrine', 'Shrine of Remembrance', 82, 80, 30, 'x'],
  ['arts', 'Arts Centre Melbourne', 30, 30, 162, 'x'],
  ['rialto', 'Rialto', 46, 44, 251, 'x'],
  ['fedsq', 'Federation Square', 150, 110, 26, 'x']
];

// built in code instead of loaded (js/mcg.js, js/fed-square.js, js/st-pauls.js); their boxes above are for tools/melbourne/check-places.mjs
export const IN_CODE = new Set(['mcg', 'fedsq', 'stpauls']);

// where a landmark stands: its OSM site, except Parliament, whose site centre is pulled east by the gardens behind; its
// front steps stand on Spring St (x 691.9) instead (Spring St's half-width + footpath + a 2 m forecourt + half its 80 m depth)
export function landmarkSite(id, s0) {
  return id === 'parliament' ? { ...s0, x: 691.9 + 10.05 + 4.6 + 2 + 40 } : s0;
}

// the solid box a landmark's collider fills (x/z), centred on its site
export function landmarkBox([id, , long, short, , axis], s0) {
  const s = landmarkSite(id, s0);
  const hx = (axis === 'x' ? long : short) / 2, hz = (axis === 'x' ? short : long) / 2;
  return { minX: s.x - hx, maxX: s.x + hx, minZ: s.z - hz, maxZ: s.z + hz };
}

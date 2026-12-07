// The two big bridges over the lower Yarra, as the freeways (js/freeways.js) and their landmark structure
// (js/landmark-bridges.js) both need them: the middle of the main span (real longitude and latitude), the deck's height
// there, and the reach either side that the bridge's own piers carry (no freeway pillars in it). The deck's profile
// itself is set when the freeway data is built (tools/melbourne/build-freeways.mjs BIG_BRIDGES, the same numbers).
export const BIG_BRIDGES = {
  westGate: { name: 'West Gate Bridge', lon: 144.8975, lat: -37.8294, top: 58, main: 336, side: 144, clear: 318 },
  bolte: { name: 'Bolte Bridge', lon: 144.9319, lat: -37.8203, top: 27, main: 173, side: 158, clear: 240 }
};

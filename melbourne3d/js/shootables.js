// People who belong to a place (not the street crowd) who can be shot, blown over and punched: the placed groups
// (js/placed-people.js), the beach (js/beach-life.js) and the laneways (js/laneway-life.js). js/gameplay.js asks only when a
// shot, punch or blast happens. A source: each(cb) calls cb(o, x, y, z, low) for everyone still up (y: their feet; low: m
// their body sits below a standing one, for the seated and the lying), hit(o, fromX, fromZ) puts them down,
// scare(x, z) (optional) makes those near duck or run.
export const peopleSources = new Set();
export const scarePeople = (x, z) => { for (const s of peopleSources) s.scare?.(x, z); };

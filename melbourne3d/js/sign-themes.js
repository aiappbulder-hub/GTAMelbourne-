// Which shop sign each awning carries (js/buildings.js): never the same name as a neighbour's where another is free.
/** Sets a.theme (0..count-1) on every awning {x, z, colorIdx}: its own colour's theme unless one within `reach` m has it. */
export function spreadSignThemes(awnings, count, reach = 45) {
  const cell = reach, grid = new Map();
  const at = (i, j) => grid.get(i * 100000 + j) || [];
  for (const a of awnings) {
    const i = Math.floor(a.x / cell), j = Math.floor(a.z / cell);
    const near = new Array(count).fill(Infinity); // the closest neighbour using each theme
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const o of at(i + di, j + dj)) near[o.theme] = Math.min(near[o.theme], Math.hypot(o.x - a.x, o.z - a.z));
    }
    let best = a.colorIdx % count;
    for (let k = 0; k < count && near[best] < reach; k++) {
      const t = (a.colorIdx + k) % count;
      if (near[t] >= reach || near[t] > near[best]) best = t;
    }
    a.theme = best;
    (grid.get(i * 100000 + j) || grid.set(i * 100000 + j, []).get(i * 100000 + j)).push(a);
  }
  return awnings;
}

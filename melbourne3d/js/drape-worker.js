// Web Worker: drapes geometries over the terrain off the main thread (js/drape-core.js; used by js/terrain.js
// drapeGroupAsync). Message in: { terrain } once, then { id, attrs, index, opts }; out: { id, attrs, index, stats }.
import { drapeArrays, makeTerrainSampler } from './drape-core.js';

let S = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.terrain) { S = makeTerrainSampler(m.terrain); return; }
  try {
    const r = drapeArrays(m.attrs, m.index, m.opts, S);
    self.postMessage({ id: m.id, ...r }, [...r.attrs.map((a) => a.array.buffer), r.index.buffer]);
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.stack || err) });
  }
};

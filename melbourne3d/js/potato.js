// GFX Potato (js/quality.js): on top of Low, small street things are left out and the fixed city is drawn only near the
// camera (the haze, FOG_FLOOR, covers the edge). Meshes are taken out with their layer mask, so the systems that own their
// `visible` flag carry on as before. Only the fixed scenery listed here is ever touched: people, cars, trams, the player
// and everything a job places are always drawn.
const GONE = /wildlife|ParkGreenery|CafeProps|ParkLawnPatches|StabledTrains|TrainCabs|RoadWear|RiverBoats|balloon|aircraft|PowerLines|ParkLamp/i;
// [group path, m from the camera past which a piece is left out]
const NEAR = [[/^(ManhattanStreetDetails|RoadMarkings|Trams\/(TramRails|TramPoles)|Dogs\/FawknerPaths|BotanicGardens\/BotanicFencePosts)/, 120], [/^(ParkLawns|StKilda|RailYards)/, 260],
  [/^(MelbourneCityGrid|ManhattanCityBlocks|MelbourneLandmarks|RailOverpasses|Bridges)/, 300]];

export function createPotato({ scene }) {
  const info = new Map(); // mesh -> { mask, gone, far, sphere }
  function classify(o) {
    let path = '';
    for (let a = o; a && a !== scene; a = a.parent) if (a.name) path = path ? `${a.name}/${path}` : a.name;
    const rec = { mask: o.layers.mask || 1, gone: GONE.test(path), far: 0, sphere: null };
    const near = NEAR.find(([re]) => re.test(path));
    if (near && !rec.gone) {
      if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); } else if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      o.updateWorldMatrix(true, false);
      rec.sphere = (o.isInstancedMesh ? o.boundingSphere : o.geometry.boundingSphere).clone().applyMatrix4(o.matrixWorld);
      rec.far = near[1];
    }
    return rec;
  }
  let timer = 0, lx = Infinity, lz = Infinity, list = [];
  return {
    update(dt, camera) {
      const p = camera.position;
      const rescan = (timer -= dt) <= 0; // (things keep arriving as the city loads)
      if (!rescan && (p.x - lx) ** 2 + (p.z - lz) ** 2 < 100) return;
      if (rescan) {
        timer = 3; list = [];
        scene.traverse((o) => {
          if (!(o.isMesh || o.isLine || o.isPoints) || !o.geometry?.attributes.position) return;
          let rec = info.get(o);
          if (!rec) info.set(o, rec = classify(o));
          if (rec.gone || rec.far) list.push([o, rec]);
        });
      }
      lx = p.x; lz = p.z;
      for (const [o, r] of list) {
        const off = r.gone || Math.hypot(r.sphere.center.x - p.x, r.sphere.center.z - p.z) - r.sphere.radius > r.far;
        o.layers.mask = off ? 0 : r.mask;
      }
    }
  };
}

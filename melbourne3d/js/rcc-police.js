// Victoria Police cruiser, built on Red Clay Chase's police cruiser (js/game.js mkCop: sedan body, roof light bar with red
// and blue halos, push bar, door text) and its lofted sedan (js/rcc-cars.js).
//   Red Clay Chase, https://github.com/noclipepe/red-clay-chase, MIT License, Copyright (c) 2026 noclipepe
// Changes: Victoria Police livery instead of black and white: white body, a blue-and-white chequered (Sillitoe tartan)
// band along both sides, "POLICE" on the doors, blue and red light bar (the bar itself and its flashing are js/police.js's,
// `dress`; the halos here are two sprites sharing two materials that js/police.js fades with the flash). Geometry merged per
// material and shared between cars: a cruiser is the body, the band, the text, the push bar and four wheels (8 draw calls).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildRccTrafficGeometry, wheelGeometry } from './rcc-cars.js';

const AXLE_Z = 1.4, WR = 0.35, WX = 0.82;
let shared = null;

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function build() {
  const body = buildRccTrafficGeometry('sedan', AXLE_Z, WR), n = body.attributes.position.count, pid = body.attributes.partId, col = new Float32Array(n * 3);
  const white = new THREE.Color(0xf2f4f6), glass = new THREE.Color(0x141c22), trim = new THREE.Color(0x0c0c0e);
  for (let i = 0; i < n; i++) { const c = pid.getX(i) === 1 ? glass : pid.getX(i) === 4 ? trim : white; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  body.setAttribute('color', new THREE.BufferAttribute(col, 3));
  body.deleteAttribute('partId');
  const plane = (w, h, x, y, z, sx) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(sx * Math.PI / 2); g.translate(x, y, z); return g; };
  const bandLen = 3.2, bandH = 0.15;
  const band = mergeGeometries([plane(bandLen, bandH, 0.936, 0.5, 0.0, 1), plane(bandLen, bandH, -0.936, 0.5, 0.0, -1)]);
  const text = mergeGeometries([plane(1.0, 0.25, 0.94, 0.78, -0.3, 1), plane(1.0, 0.25, -0.94, 0.78, -0.3, -1)]);
  const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  const push = mergeGeometries([bx(1.36, 0.07, 0.07, 0, 0.62, 2.3), bx(1.36, 0.07, 0.07, 0, 0.38, 2.3), bx(0.07, 0.42, 0.07, 0.45, 0.5, 2.3), bx(0.07, 0.42, 0.07, -0.45, 0.5, 2.3)]);
  // Sillitoe tartan: two rows of blue and white squares (the band is 3.2 x 0.15 m: 40 x 2 squares of 0.08 m)
  const tartan = canvasTex(256, 16, (g, w, h) => { for (let r = 0; r < 2; r++) for (let k = 0; k < 32; k++) { g.fillStyle = (k + r) % 2 ? '#ffffff' : '#12399c'; g.fillRect(k * 8, r * 8, 8, 8); } }, false);
  tartan.magFilter = THREE.NearestFilter;
  const lettering = canvasTex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#12399c'; g.font = '900 52px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICE', 128, 34, 240); });
  const mat = (o) => new THREE.MeshStandardNodeMaterial(o);
  const halo = (hex) => {
    const t = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    const m = new THREE.SpriteNodeMaterial({ map: t, color: hex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    m.fog = false;
    return m;
  };
  return {
    body, band, text, push, wheel: wheelGeometry(),
    bodyM: mat({ vertexColors: true, roughness: 0.34, metalness: 0.3 }),
    bandM: mat({ map: tartan, roughness: 0.4, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2 }),
    textM: mat({ map: lettering, transparent: true, alphaTest: 0.4, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
    pushM: mat({ color: 0x0c0c0d, roughness: 0.5, metalness: 0.4 }),
    wheelM: mat({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.4 }),
    halos: { red: halo(0xff1a10), blue: halo(0x2a60ff) }
  };
}
/** Fades the two halos (0..1) with the light bar's flashing; shared by every cruiser */
export function setPoliceHalos(red, blue) { if (!shared) return; shared.halos.red.opacity = red; shared.halos.blue.opacity = blue; }

/** { root, wheels }: +z forward, +x left, wheels as four groups to spin about x. root.userData.policeRoof is where the bar goes. */
export function buildPoliceCruiser() {
  const s = shared || (shared = build());
  const root = new THREE.Group(); root.name = 'RccPolice'; root.rotation.order = 'YXZ';
  const add = (g, m, shadow = true) => { const ms = new THREE.Mesh(g, m); ms.castShadow = shadow; ms.receiveShadow = true; root.add(ms); return ms; };
  add(s.body, s.bodyM).name = 'body'; add(s.band, s.bandM, false).name = 'check-band-tartan'; add(s.text, s.textM, false).name = 'POLICE-text'; add(s.push, s.pushM).name = 'pushbar';
  const wheels = [];
  for (const [sx, z] of [[1, AXLE_Z], [-1, AXLE_Z], [1, -AXLE_Z], [-1, -AXLE_Z]]) {
    const g = new THREE.Group(); g.position.set(sx * WX, WR, z); root.add(g);
    const flip = new THREE.Group(); flip.scale.x = sx; g.add(flip);
    const m = new THREE.Mesh(s.wheel, s.wheelM); m.castShadow = true; flip.add(m);
    wheels.push(g);
  }
  root.userData.policeRoof = { y: 1.45, z: -0.36 };
  root.userData.halos = s.halos;
  return { root, wheels };
}

import { crownEntrance } from './grand-entrances.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signTexture } from './interiors.js';
import { makeSwingDoor, doorwayTexture } from './door-scene.js';
import { buildLook, extraSolids, EXTRA } from './casino-look.js';
import { buildLife } from './casino-life.js';
import { POTATO, Q } from './quality.js';
import { Blackjack, Shoe, SUIT_SYMBOL, RANKS, SUITS, isRed, handValue, RED_NUMBERS, QUICK_BETS, WHEEL_SEGMENTS, WHEEL_SEGMENT_COUNT, LuckyWheel, wheelRestAngle, settleRoulette, describeBet, pocketColor, spinPocket } from './casino-rules.js';

// Crown Casino: a gaming floor you walk into from the Southbank promenade, with blackjack, roulette and baccarat
// tables, banks of pokies and a cashier's cage. Every table and machine can be played for the player's own cash.
//
// A sealed room made in code, hung high above Crown's own footprint, so nothing of the city is ever in view. How it looks is
// js/casino-look.js, its people and sound js/casino-life.js; both are built when the player comes near and freed after. The street door is on the casino's river face (the
// promenade). F at either door fades to black and moves the player through, on foot only.
//
//  - Ground: controllerManager.extraGround, only while the player is inside.
//  - Walls, tables, machines and pillars: AABB colliders at the room's height, joined to controllerManager.colliders.
//  - Camera: main.js calls postCamera() after the follow camera, which keeps it inside the room.
//  - While inside: the sun is off and the light warm, the minimap hidden, the police called off, no guns, no cars
//    (body.in-room, as in the Quiet Room).
//  - Games: F beside a table or machine opens its panel (bet with the arrow keys, play with the keys shown, Esc to
//    stand up). Money goes through missionSystem.addMoney, so it is saved with the rest of the game.

export const CASINO = { y: 1600, x0: -1000, x1: -944, z0: 560, z1: 596, h: 6.5 };
const { y: Y, x0, x1, z0, z1, h: H } = CASINO;

// the street door: on the riverside face of Crown's footprint, between (-912, 513) and (-829, 493)
const FA = { x: -912, z: 513 }, FB = { x: -829, z: 493 };
const FM = { x: (FA.x + FB.x) / 2, z: (FA.z + FB.z) / 2 };
const FL = Math.hypot(FB.x - FA.x, FB.z - FA.z);
const FN = { x: (FB.z - FA.z) / FL, z: -(FB.x - FA.x) / FL }; // the outward normal (towards the river, -z)
const OUT = 0.8; // the facade drawn stands this far out from the footprint's line
const STAND_OUT = { x: FM.x + FN.x * (OUT + 2.4), z: FM.z + FN.z * (OUT + 2.4), heading: Math.atan2(FN.x, FN.z) };
const DOOR_X = -972;
// the story's places here (js/missions.js): the street door, the promenade beside it, and, on the casino's own floor
// (y = the room's height), the baccarat table, behind the cashier's cage, and the front doors from inside
export const CASINO_PLACES = {
  CZ_DOOR: { x: STAND_OUT.x, z: STAND_OUT.z, label: 'Crown Casino, the doors on the Southbank promenade', territory: 'SBANK' },
  CZ_MEET: { x: STAND_OUT.x + FN.x * 7 + (FB.x - FA.x) / FL * 6, z: STAND_OUT.z + FN.z * 7 + (FB.z - FA.z) / FL * 6, label: 'Southbank promenade, outside Crown Casino', territory: 'SBANK' },
  CZ_BACC: { x: -972, z: 575.7, y: Y, label: 'Crown Casino, the baccarat table by the pillars (inside)', territory: 'SBANK' },
  CZ_CAGE: { x: -965.5, z: 594.6, y: Y, label: "Crown Casino, behind the cashier's cage (inside)", territory: 'SBANK' },
  CZ_EXIT: { x: DOOR_X, z: z0 + 1.4, y: Y, label: 'Crown Casino, the front doors from inside', territory: 'SBANK' },
  CZ_CAGEDOOR: { x: -960.9, z: 594.3, y: Y, label: 'Crown Casino, the cage door that never shuts (inside)', territory: 'SBANK' },
  CZ_CORRIDOR: { x: -983.5, z: 594.3, y: Y, label: 'Crown Casino, the staff corridor (inside)', territory: 'SBANK' },
  CZ_FRIDGE: { x: -990, z: 593.4, y: Y, label: 'Crown Casino, the staff fridge (inside)', territory: 'SBANK' },
  CZ_BAR: { x: -952.5, z: 564.8, y: Y, label: 'Crown Casino, the bar (inside)', territory: 'SBANK' },
  CZ_VIP: { x: -989.5, z: 562.7, y: Y, label: "Crown Casino, the high rollers' corner (inside)", territory: 'SBANK' }
};
const DOOR_IN = { x: DOOR_X, z: z0 };
const ARRIVE = { x: DOOR_X, z: z0 + 2.4, heading: 0 };
const REACH_OUT = 3.0, REACH_IN = 2.2, REACH_TABLE = 2.9, REACH_POKIE = 1.35;
const FADE = 0.32;

const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

// ---- the floor plan -------------------------------------------------------------------------------------------------
// tables: a 3 x 3 grid in the middle of the floor; the dealer stands on the south side, the players come from the north
const TX = [-981, -972, -963], TZ = [570, 578, 586];
const TABLES = [
  { kind: 'blackjack', x: TX[0], z: TZ[0] }, { kind: 'blackjack', x: TX[1], z: TZ[0] }, { kind: 'blackjack', x: TX[2], z: TZ[0] },
  { kind: 'roulette', x: TX[0], z: TZ[1] }, { kind: 'baccarat', x: TX[1], z: TZ[1] }, { kind: 'roulette', x: TX[2], z: TZ[1] },
  { kind: 'blackjack', x: TX[0], z: TZ[2] }, { kind: 'baccarat', x: TX[1], z: TZ[2] }, { kind: 'blackjack', x: TX[2], z: TZ[2] }
];
// pokies: rows along the west and east walls, and a back-to-back island on each side of the tables
const POKIES = []; // { x, z, face: +1 (screen towards +x) | -1 }
for (let z = 565.5; z <= 590.5; z += 1.0) {
  POKIES.push({ x: x0 + 0.45, z, face: 1 }, { x: x1 - 0.45, z, face: -1 });
}
for (let z = 568; z <= 588; z += 1.0) {
  POKIES.push({ x: -991.1, z, face: -1 }, { x: -990.3, z, face: 1 }, { x: -953.7, z, face: -1 }, { x: -952.9, z, face: 1 });
}
const PILLARS = [[-976.5, 574], [-967.5, 574], [-976.5, 582], [-967.5, 582], [-986, 563.5], [-958, 563.5], [-986, 592], [-958, 592]];
// the Lucky Wheel: a big upright wheel on a stand against the south wall, east of the cashier's cage
const WHEEL = { x: -953.5, z: 593.9, y: 2.35, r: 1.45 };
const CAGE = { x0: -982, x1: -962, z0: 592.2, z1: z1 }; // the cashier's cage on the south wall

// ---- cards ---------------------------------------------------------------------------------------------------------
// (baccarat's eight decks are near enough to a fresh random card each time; blackjack has a real shoe: js/casino-rules.js)
const draw = () => ({ rank: RANKS[Math.floor(Math.random() * 13)], suit: SUITS[Math.floor(Math.random() * 4)] });
const RED_NUMS = RED_NUMBERS;
const bacValue = (hand) => hand.reduce((v, c) => v + (c.rank === 'A' ? 1 : ['10', 'J', 'Q', 'K'].includes(c.rank) ? 0 : +c.rank), 0) % 10;
const cardHtml = (c) => `<span class="cz-card${isRed(c) ? ' red' : ''}">${c.rank}${SUIT_SYMBOL[c.suit]}</span>`;
const BETS = [10, 25, 50, 100, 250, 500, 1000, 5000];
const POKIE_SYMS = [['🍒', 0.3, 4], ['🍋', 0.25, 8], ['🔔', 0.18, 14], ['⭐', 0.14, 25], ['7', 0.08, 60], ['💎', 0.05, 150]];
const spinSym = () => { let r = Math.random(); for (const s of POKIE_SYMS) { if ((r -= s[1]) < 0) return s; } return POKIE_SYMS[0]; };

// a door leaf's little boxes (js/door-scene.js) as one mesh, its colours in the vertices (the glass stays its own)
function onePiece(door) {
  const pivot = door.root.children[0], geos = [];
  for (const m of [...pivot.children]) {
    if (!m.isMesh || m.material.transparent) continue;
    m.updateMatrix();
    const g = m.geometry.clone().applyMatrix4(m.matrix), n = g.attributes.position.count, c = m.material.color;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    geos.push(g);
    pivot.remove(m);
  }
  pivot.add(new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 })));
}

export function createCasino({ scene, controllerManager, cameraSystem, lightingSystem = null, cast = null, doorScene = null }) {
  const cm = controllerManager;
  const ref = { missionSystem: null, wanted: null, gameplay: null };
  let inside = false;

  // ---- solids (mesh shading under them, colliders) -------------------------------------------------------------
  const solids = [];
  const solid = (ax, az, bx, bz, hh) => { solids.push({ x0: ax, z0: az, x1: bx, z1: bz, h: hh }); };
  for (const t of TABLES) {
    if (t.kind === 'blackjack') solid(t.x - 1.3, t.z - 1.0, t.x + 1.3, t.z + 0.36, 1.0);
    else if (t.kind === 'roulette') solid(t.x - 1.7, t.z - 0.85, t.x + 1.7, t.z + 0.85, 1.0);
    else solid(t.x - 1.75, t.z - 0.95, t.x + 1.75, t.z + 0.95, 1.0);
  }
  for (const p of POKIES) solid(p.x - 0.4, p.z - 0.45, p.x + 0.4, p.z + 0.45, 1.9);
  for (const [px, pz] of PILLARS) solid(px - 0.6, pz - 0.6, px + 0.6, pz + 0.6, H);
  solid(CAGE.x0, CAGE.z0, CAGE.x1, CAGE.z0 + 0.8, 1.2);
  solid(WHEEL.x - 1.4, WHEEL.z - 0.7, WHEEL.x + 1.4, z1 - 0.1, 1.2); // the wheel's stand
  for (const s of extraSolids()) solid(...s);

  // ---- the room: built when the player comes near (or goes in), freed when they are far away ---------------------
  const PLAN = { room: CASINO, tables: TABLES, pokies: POKIES, pillars: PILLARS, wheel: WHEEL, cage: CAGE, doorX: DOOR_X };
  const LEVEL = POTATO || Q.peds < 200 ? 0 : Q.peds < 300 ? 1 : 2; // (how many people on the floor: 0 Low and Potato)
  let look = null, life = null, taken = new Set(), builtMs = 0;
  let ready; const propsReady = new Promise((r) => { ready = r; });
  function build() {
    if (look) return;
    const t = performance.now();
    look = buildLook(PLAN, { low: LEVEL === 0 });
    life = buildLife(PLAN, { level: LEVEL });
    room.add(look.group, life.group);
    look.setAlarm(alarm); life.setAlarm(alarm);
    taken = new Set(life.people.filter((f) => f.pokie !== undefined).map((f) => f.pokie)); // (someone's on it)
    builtMs = Math.round(performance.now() - t);
    ready();
  }
  function free() {
    if (!look) return;
    look.dispose(); life.dispose();
    look = life = null;
  }

  // ---- outside: the entrance on the promenade ---------------------------------------------------------------------
  const groundY = cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? 0.22;
  const outside = new THREE.Group();
  outside.name = 'CrownCasinoDoor';
  {
    // built in a local frame: the facade is z = 0, the promenade towards -z; then turned onto the real facade (js/grand-entrances.js)
    const sTex = signTexture('CROWN CASINO', { fg: '#ffd27a', bg: '#120c06', glow: 10, font: '700 96px "Playfair Display", Georgia, serif', w: 1024, h: 170 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 1.56), new THREE.MeshBasicNodeMaterial({ map: sTex, fog: false }));
    sign.position.set(0, 6.45, -3.25); sign.rotation.y = Math.PI; // faces the promenade (-z)
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(9.7, 1.8, 0.2), new THREE.MeshBasicNodeMaterial({ color: 0x120c06, fog: false }));
    signBack.position.set(0, 6.45, -3.12);
    for (const x of [-3.5, 3.5]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.9, 0.15), new THREE.MeshBasicNodeMaterial({ color: 0xc9a24a, fog: false })); post.position.set(x, 5.7, -3.1); outside.add(post); }
    outside.add(crownEntrance(), sign, signBack);
    // CROWN in gold on the roof's river edge (the building is 28 m tall), so the casino can be found from across the river
    const roofTex = signTexture('CROWN', { fg: '#ffd27a', bg: '#120c06', glow: 26, font: '700 150px "Playfair Display", Georgia, serif', w: 1024, h: 200 });
    const roofSign = new THREE.Mesh(new THREE.PlaneGeometry(34, 6.6), new THREE.MeshBasicNodeMaterial({ map: roofTex, fog: false }));
    roofSign.position.set(0, 32.4, -1.4); roofSign.rotation.y = Math.PI;
    const roofBack = new THREE.Mesh(new THREE.BoxGeometry(34.6, 7.2, 0.5), new THREE.MeshBasicNodeMaterial({ color: 0x120c06, fog: false }));
    roofBack.position.set(0, 32.4, -1.1);
    outside.add(roofSign, roofBack);
    for (const x of [-14, 0, 14]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.2, 0.4), new THREE.MeshBasicNodeMaterial({ color: 0x2a2520, fog: false })); leg.position.set(x, 27.4, -0.9); outside.add(leg); }
  }
  const gc = document.createElement('canvas');
  gc.width = gc.height = 128;
  { const g = gc.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,215,120,0.95)'); gr.addColorStop(0.55, 'rgba(255,180,70,0.4)'); gr.addColorStop(1, 'rgba(255,160,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  glow.position.set(0, 0.06, -2.4); glow.renderOrder = 3;
  outside.add(glow);
  outside.position.set(FM.x + FN.x * OUT, groundY, FM.z + FN.z * OUT);
  outside.rotation.y = Math.atan2(-FN.x, -FN.z); // local -z onto the outward normal

  const group = new THREE.Group();
  group.name = 'CrownCasino';
  const room = new THREE.Group();
  room.visible = false;
  group.add(room, outside);
  scene.add(group);
  group.updateMatrixWorld(true);

  // ---- the doors (js/door-scene.js): glass leaves pulled open from the promenade, and into the room from inside -----------
  const GLASS = { frame: 0xc9a24a, panel: 0xc9a24a, glass: 0x1c140c, glassOpacity: 0.4, glassFrom: 0.22, glassTo: 2.9, handle: 0xf0d58a, thick: 0.05 };
  const inDoors = [1, -1].map((s) => makeSwingDoor({ hinge: { x: DOOR_X + s * 1.6, y: Y, z: z0 + 0.06 }, t: { x: -s, z: 0 }, n: { x: 0, z: 1 }, w: 1.6, h: 3.4,
    style: { ...GLASS, glass: 0x34507a, glassOpacity: 0, glassTo: 3.3 } }));
  const inView = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.4), new THREE.MeshBasicNodeMaterial({ map: doorwayTexture('#a8bce0', '#16202e'), fog: false }));
  inView.position.set(DOOR_X, Y + 1.7, z0 + 0.012);
  room.add(inView, ...inDoors.map((d) => d.root));
  for (const d of inDoors) onePiece(d);
  const _lw = (x, z) => outside.localToWorld(new THREE.Vector3(x, 0, z));
  const outDoors = [1, -1].map((s) => {
    const hp = _lw(s * 1.15, -0.24), fp = _lw(0, -0.24), np = _lw(0, -1.24);
    const t = { x: (fp.x - hp.x) / 1.15, z: (fp.z - hp.z) / 1.15 }, n = { x: np.x - fp.x, z: np.z - fp.z };
    return makeSwingDoor({ hinge: { x: hp.x, y: groundY, z: hp.z }, t, n, w: 1.15, h: 3.0, style: GLASS });
  });
  group.add(...outDoors.map((d) => d.root));
  for (const d of outDoors) onePiece(d);
  const watchOut = {}, watchIn = {};

  // ---- colliders and ground -----------------------------------------------------------------------------------------
  const walls = [[x0 - 1, z0 - 1, x0, z1 + 1], [x1, z0 - 1, x1 + 1, z1 + 1], [x0, z0 - 1, x1, z0], [x0, z1, x1, z1 + 1]]
    .map(([ax, az, bx, bz]) => ({ minX: ax, minZ: az, maxX: bx, maxZ: bz, minY: Y - 1, maxY: Y + H + 1, room: true }));
  const furniture = solids.map((s) => ({ minX: s.x0, minZ: s.z0, maxX: s.x1, maxZ: s.z1, minY: Y - 0.5, maxY: Y + s.h, room: true }));
  cm.colliders.push(...walls, ...furniture);
  cm._colliderCells = null;
  const V = EXTRA.vip; // (the high rollers' corner is a step up)
  (cm.extraGround ||= []).push((x, z) => (inside && x > x0 - 1 && x < x1 + 1 && z > z0 - 1 && z < z1 + 1 ? Y + (x < V.x1 && z < V.z1 ? V.h : 0) : null));

  // ---- the UI -------------------------------------------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `
.cz-panel { position: fixed; left: 50%; bottom: 150px; transform: translateX(-50%); z-index: 62; width: min(92vw, 420px); padding: 14px 16px 12px;
  border-radius: 14px; background: rgba(14,8,6,.92); border: 1px solid #c9a24a; color: #f4ead2; font: 500 14px/1.35 Inter, system-ui, sans-serif;
  box-shadow: 0 10px 40px rgba(0,0,0,.5); pointer-events: auto; }
.cz-panel[hidden] { display: none; }
.cz-panel h3 { margin: 0 0 6px; font: 700 17px/1.2 "Playfair Display", Georgia, serif; color: #ffd27a; letter-spacing: .04em; }
.cz-panel .cz-row { margin: 6px 0; min-height: 22px; }
.cz-panel .cz-msg { color: #ffe6a8; font-weight: 600; }
.cz-panel .cz-bet { color: #bfae86; font-size: 12px; }
.cz-card { display: inline-block; min-width: 26px; margin: 0 3px 0 0; padding: 2px 4px; border-radius: 4px; background: #fbf8f0; color: #111; font: 700 15px/1.2 Georgia, serif; text-align: center; }
.cz-card.red { color: #c0141c; }
.cz-nums { display: grid; grid-template-columns: repeat(13, 1fr); gap: 2px; }
.cz-nums button { padding: 4px 0; border: 0; border-radius: 3px; color: #fff; font: 700 11px/1 Inter, sans-serif; cursor: pointer; }
.cz-reels { font: 700 34px/1.1 "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",Inter,sans-serif; letter-spacing: 8px; text-align: center; }
.cz-btns { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cz-btns button { flex: 1 1 auto; padding: 7px 10px; border-radius: 8px; border: 0; background: #2a1d10; color: #f4ead2; font: 600 13px/1 Inter, sans-serif; cursor: pointer; }
.cz-btns button:hover { background: #3a2814; }
.cz-btns kbd { display: inline-block; min-width: 14px; margin-right: 5px; padding: 1px 4px; border-radius: 4px; background: #ffd23f; color: #111; font: 800 11px/1.2 Inter, sans-serif; }
`;
  document.head.append(style);
  const elPrompt = document.createElement('button');
  elPrompt.type = 'button'; elPrompt.className = 'in-prompt'; elPrompt.hidden = true;
  document.body.append(elPrompt);
  const elFade = document.createElement('div');
  elFade.className = 'in-fade';
  elFade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:70';
  document.body.append(elFade);
  const elPanel = document.createElement('div');
  elPanel.className = 'cz-panel'; elPanel.hidden = true;
  document.body.append(elPanel);

  // ---- state ----------------------------------------------------------------------------------------------------------
  let fade = null, promptFor = '', clock = 0, spinBoost = 0, away = 0;
  let game = null; // { kind, phase, bet, ... }
  let alarm = false; // a job's alarm: the room's light pulses red until you are out
  let betIx = 3;
  const saved = { on: false };
  const person = () => cm.entities.person;
  const ms = () => ref.missionSystem;
  const cinematic = () => document.body.classList.contains('cinematic') || document.body.classList.contains('cutscene');
  const money = () => ms()?.money ?? 0;
  const pay = (n) => ms()?.addMoney?.(n);

  function mayEnter() {
    if (cm.activeMode !== 'person' || cinematic() || ms()?.busy || fade) return false;
    if (ref.wanted && ref.wanted.stars > 0) return false;
    return true;
  }
  const mayLeave = () => cm.activeMode === 'person' && !cinematic() && !fade && !game;

  function applyIndoorLight(on) {
    const L = lightingSystem;
    if (!L) return;
    if (on) {
      if (!saved.on) {
        Object.assign(saved, { on: true, sun: L.sunLight.intensity, hemi: L.hemiLight.intensity, sky: L.hemiLight.color.getHex(), ground: L.hemiLight.groundColor.getHex(), env: scene.environmentIntensity, rain: !!L.rain?.visible, preset: L.activePresetId });
      }
      L.sunLight.intensity = 0;
      L.hemiLight.color.setHex(0xffe0b0); L.hemiLight.groundColor.setHex(0x8a4a3a); L.hemiLight.intensity = 3.2;
      scene.environmentIntensity = 0.6;
      if (L.rain) L.rain.visible = false;
    } else if (saved.on) {
      saved.on = false;
      if (L.activePresetId !== saved.preset) L.applyPreset(L.activePresetId, true);
      else {
        L.sunLight.intensity = saved.sun; L.hemiLight.intensity = saved.hemi;
        L.hemiLight.color.setHex(saved.sky); L.hemiLight.groundColor.setHex(saved.ground);
        scene.environmentIntensity = saved.env;
        if (L.rain) L.rain.visible = saved.rain;
      }
    }
  }

  function clearInside() {
    inside = false;
    if (alarm) setAlarm(false);
    life?.sound.stop();
    room.visible = false;
    document.body.classList.remove('in-room');
    applyIndoorLight(false);
    closeGame(true);
  }
  function setInside(v) {
    if (v) {
      inside = true;
      build();
      room.visible = true;
      document.body.classList.add('in-room');
      cm.placePerson(ARRIVE.x, Y, ARRIVE.z, ARRIVE.heading);
      ref.wanted?.reset?.();
    } else {
      clearInside();
      cm.placePerson(STAND_OUT.x, cm.getGroundHeight(STAND_OUT.x, STAND_OUT.z, 'person') ?? groundY, STAND_OUT.z, STAND_OUT.heading);
    }
    cameraSystem?.resetForTeleport?.();
  }
  function go(to) {
    if (fade || doorScene?.active) return false;
    if (to === 'in' ? !mayEnter() || inside : !inside || !mayLeave()) return false;
    if (doorScene) {
      const into = to === 'in';
      return doorScene.play({
        a: into ? { door: outDoors[0], y: groundY } : { door: inDoors[0], y: Y },
        swap: () => setInside(into),
        b: into ? { door: inDoors[0], y: Y, to: ARRIVE, heading: ARRIVE.heading } : { door: outDoors[0], y: groundY, to: STAND_OUT, heading: STAND_OUT.heading + 1.3 } // (turned along the promenade: the camera behind stays out of the building)
      });
    }
    fade = { to, t: 0, moved: false };
    cm.resetInput();
    return true;
  }

  function doorNear() {
    if (fade) return null;
    const p = person().position;
    if (!inside) return Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < REACH_OUT && p.y < Y - 50 && mayEnter() ? 'in' : null;
    return Math.hypot(p.x - DOOR_IN.x, p.z - (DOOR_IN.z + 1)) < REACH_IN && mayLeave() ? 'out' : null;
  }
  // the table or machine the player is at (inside, on foot, no game open)
  function gameNear() {
    if (!inside || fade || game || cm.activeMode !== 'person') return null;
    const p = person().position;
    let best = null, bd = Infinity;
    for (const t of TABLES) {
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      if (d < REACH_TABLE && p.z < t.z + 0.6 && d < bd) { best = t; bd = d; } // (from the players' side)
    }
    if (best) return best;
    { const d = Math.hypot(p.x - WHEEL.x, p.z - 592.0); if (d < 2.5 && p.z < 593.0 && d < bd) { best = { kind: 'wheel', x: WHEEL.x, z: 592.0 }; bd = d; } }
    for (const [i, m] of POKIES.entries()) {
      if (taken.has(i)) continue;
      const fx = m.x + m.face * 0.9, d = Math.hypot(p.x - fx, p.z - m.z);
      if (d < REACH_POKIE && d < bd) { best = { kind: 'pokies', x: m.x, z: m.z }; bd = d; }
    }
    return best;
  }

  // ---- the games ----------------------------------------------------------------------------------------------------
  const TITLES = { blackjack: 'Blackjack', roulette: 'Roulette', baccarat: 'Baccarat', pokies: 'Pokies', wheel: 'Lucky Wheel' };
  const fmt = (n) => '$' + Math.round(n).toLocaleString();
  function openGame(t) {
    game = { kind: t.kind, phase: 'bet', msg: '', table: t };
    if (t.kind === 'pokies' && BETS[betIx] > 100) betIx = 1;
    cm.resetInput();
    render();
  }
  function closeGame(force = false) {
    if (!game) return;
    if (game.kind === 'wheel' && wheelSpinState.active) { if (!force) return; wheelAward(wheelSpinState.pending); }
    if (game.kind === 'blackjack' && game.phase === 'play') bj.reset(); // (walking away from a hand forfeits it)
    game = null;
    elPanel.hidden = true;
  }
  const bet = () => BETS[betIx];
  function takeBet() {
    if (money() < bet()) { game.msg = `Not enough cash for a ${fmt(bet())} bet.`; render(); return false; }
    pay(-bet());
    return true;
  }
  function settle(win, text) {
    if (win > 0) pay(win);
    game.msg = text + (win > bet() ? `  +${fmt(win - bet())}` : win === bet() ? '  (bet back)' : `  -${fmt(bet())}`);
    game.phase = 'done';
    render();
  }

  // blackjack: the rules are js/casino-rules.js (one 6-deck shoe for every table, reshuffled at 25% penetration); this moves the
  // money and the panel. The deal takes the bet; a double or a split takes the same again.
  const BJ_LIMITS = { min: BETS[0], max: BETS[BETS.length - 1] };
  const shoe = new Shoe(6, Math.random, 0.25);
  const bj = new Blackjack(BJ_LIMITS, Math.random, shoe);
  function bjDeal() {
    if (!takeBet()) return;
    if (bj.state.phase !== 'betting') bj.reset();
    const r = bj.deal(bet());
    game.phase = 'play'; game.msg = r.shuffled ? 'The shoe is shuffled.' : '';
    if (bj.state.phase === 'settled') return bjSettle();
    render();
  }
  function bjAct(fn) { fn(); if (bj.state.phase === 'settled') bjSettle(); else render(); }
  function bjHit() { if (bj.canHit()) bjAct(() => bj.hit()); }
  function bjStand() { if (bj.canStand()) bjAct(() => bj.stand()); }
  function bjDouble() {
    if (!bj.canDouble()) return;
    const extra = bj.activeHand.bet;
    if (money() < extra) { game.msg = 'Not enough cash to double.'; return render(); }
    pay(-extra); game.msg = '';
    bjAct(() => bj.double());
  }
  function bjSplit() {
    if (!bj.canSplit()) return;
    const extra = bj.activeHand.bet;
    if (money() < extra) { game.msg = 'Not enough cash to split.'; return render(); }
    pay(-extra); game.msg = '';
    bjAct(() => bj.split());
  }
  const OUTCOME_WORD = { blackjack: 'Blackjack, pays 3 to 2', win: 'win', push: 'push', lose: 'lose', bust: 'bust' };
  function bjSettle() {
    const r = bj.resolve(), total = r.hands.reduce((n, h) => n + h.payout, 0), wagered = bj.wagered;
    if (total > 0) pay(total);
    const dealer = bj.state.dealer.length === 2 && r.dealerTotal === 21 ? 'Dealer blackjack' : `Dealer ${r.dealerTotal > 21 ? 'busts with ' : ''}${r.dealerTotal}`;
    const parts = r.hands.map((h, i) => `${r.hands.length > 1 ? `Hand ${i + 1}: ` : ''}${h.total} ${OUTCOME_WORD[h.outcome]}`);
    const net = total - wagered;
    game.msg = `${dealer}. ${parts.join('; ')}.  ${net > 0 ? '+' + fmt(net) : net === 0 ? '(bet back)' : '-' + fmt(-net)}`;
    game.phase = 'done';
    render();
  }

  // roulette: a single-zero wheel; the bets and payouts are js/casino-rules.js (red/black/odd/even/1-18/19-36 pay 1:1, dozens
  // and columns 2:1, a straight-up number 35:1). One bet per spin.
  function rouletteSpin(pick) {
    if (game.phase === 'spin' || !takeBet()) return;
    game.phase = 'spin'; game.pick = { ...pick, amount: bet() }; game.t = 0; game.msg = ''; game.entering = false;
    game.result = rig.pocket ?? spinPocket(Math.random); rig.pocket = undefined;
    spinBoost = 1;
    render();
  }
  const straight = (n) => ({ kind: 'straight', pockets: [n] });
  function rouletteEnter() {
    const n = Number(game.numStr);
    if (game.numStr === '' || !(n >= 0 && n <= 36)) { game.msg = 'Type a number from 0 to 36.'; return render(); }
    rouletteSpin(straight(n));
  }
  function rouletteSettle() {
    const n = game.result, bt = game.pick;
    const r = settleRoulette([bt], n);
    settle(r.returned, `The ball lands on ${n} ${pocketColor(n)}. ${describeBet(bt)} ${r.returned > 0 ? 'wins' : 'loses'}.`);
  }

  function baccaratPlay(pick) {
    if (!takeBet()) return;
    const P = [draw(), draw()], Bk = [draw(), draw()];
    let p = bacValue(P), b = bacValue(Bk);
    if (p < 8 && b < 8) {
      let p3 = null;
      if (p <= 5) { const c = draw(); P.push(c); p3 = bacValue([c]); p = bacValue(P); }
      const drawB = p3 === null ? b <= 5 : b <= 2 || (b === 3 && p3 !== 8) || (b === 4 && p3 >= 2 && p3 <= 7) || (b === 5 && p3 >= 4 && p3 <= 7) || (b === 6 && p3 >= 6 && p3 <= 7);
      if (drawB) { Bk.push(draw()); b = bacValue(Bk); }
    }
    game.player = P; game.banker = Bk;
    const out = p > b ? 'player' : b > p ? 'banker' : 'tie';
    let win = 0;
    if (out === 'tie') win = pick === 'tie' ? bet() * 9 : bet(); // (player and banker bets push on a tie)
    else if (pick === out) win = out === 'banker' ? bet() * 1.95 : bet() * 2;
    const word = out === 'tie' ? `Tie, ${p} all.` : `${out === 'player' ? 'Player' : 'Banker'} wins, ${Math.max(p, b)} to ${Math.min(p, b)}.`;
    settle(win, word);
  }

  function pokieSpin() {
    if (game.phase === 'spin' || !takeBet()) return;
    game.phase = 'spin'; game.t = 0; game.msg = '';
    game.reels = [spinSym(), spinSym(), spinSym()];
    render();
  }
  function pokieSettle() {
    const [a, b, c] = game.reels;
    let win = 0;
    if (a === b && b === c) win = bet() * a[2];
    else { const ch = game.reels.filter((s) => s[0] === '🍒').length; if (ch === 2) win = bet() * 2; }
    game.phase = 'done';
    settle(win, win > 0 ? (a === b && b === c ? `Three ${a[0]}! Pays ${a[2]}x.` : 'Two cherries: pays 2x.') : 'No win.');
  }

  // the Lucky Wheel: one spin a day (the saved flag lucky_wheel_day, in the story save); a day is the calendar day, which is also the
  // game's day while the sky is on Real time. The prize is chosen first, then the disc turns so the pointer ends on its segment.
  const dayNow = () => (testDay !== null ? testDay : Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000));
  let testDay = null;
  const luckyWheel = new LuckyWheel(Math.random);
  const wheelSpinState = { active: false, t: 0, dur: 5.5, from: 0, to: 0, index: 0, pending: null };
  let wheelAngle = 0; // how far the disc has turned clockwise
  const wheelCanSpin = () => (ms()?.flags?.lucky_wheel_day ?? 0) !== dayNow();
  function wheelSpin() {
    if (wheelSpinState.active || game.phase === 'spin') return;
    if (!wheelCanSpin()) { game.msg = 'You have already spun today. Come back tomorrow.'; return render(); }
    luckyWheel.lastSpinDay = ms()?.flags?.lucky_wheel_day ?? 0;
    const r = luckyWheel.spin(dayNow(), rig.wheelIndex);
    rig.wheelIndex = undefined;
    if (!r) return;
    ms()?.setFlag?.('lucky_wheel_day', dayNow()); // (used up at once: leaving mid-spin does not give it back)
    const turns = 4 + Math.floor(Math.random() * 3), off = (Math.random() - 0.5) * 0.7;
    Object.assign(wheelSpinState, { active: true, t: 0, from: wheelAngle % (Math.PI * 2), to: wheelRestAngle(r.index, turns, off), index: r.index, pending: r.segment });
    game.phase = 'spin'; game.msg = ''; game.shown = null;
    render();
  }
  function wheelAward(seg) {
    const pz = ref.gameplay;
    let text;
    if (seg.prize.kind === 'cash') { pay(seg.prize.amount); text = `${seg.label}! The cashier counts it out.`; }
    else if (pz?.showcase) {
      pz.showcase(CAR_PRIZE.id, CAR_PRIZE.x, CAR_PRIZE.z, CAR_PRIZE.heading).catch(() => {});
      ms()?.setFlag?.('lucky_wheel_car', true);
      text = 'The rare car! The Lamborghini Centenario is parked outside on the promenade. F to get in.';
    } else { pay(15000); text = 'The rare car! (no garage here: paid out as $15,000)'; }
    wheelSpinState.pending = null; wheelSpinState.active = false;
    if (game && game.kind === 'wheel') { game.msg = text; game.phase = 'done'; render(); }
  }
  // the prize car: the Centenario (Skyline Run), parked on the promenade just outside Crown's doors
  const CAR_PRIZE = { id: 'skyline-centenario', x: STAND_OUT.x + FN.x * 5 - (FB.x - FA.x) / FL * 6, z: STAND_OUT.z + FN.z * 5 - (FB.z - FA.z) / FL * 6, heading: STAND_OUT.heading + Math.PI / 2 };
  const rig = {}; // test hooks: wheelIndex forces the next wheel prize, pocket the next roulette number

  // the panel's buttons for the state it's in: [key, label, action]
  function actions() {
    const k = game.kind, ph = game.phase;
    if (k === 'blackjack') {
      if (ph === 'play') return [['F', 'Hit', bjHit], ['G', 'Stand', bjStand], ...(bj.canDouble() ? [['D', 'Double', bjDouble]] : []), ...(bj.canSplit() ? [['S', 'Split', bjSplit]] : [])];
      return [['F', ph === 'done' ? 'Deal again' : 'Deal', bjDeal]];
    }
    if (k === 'roulette') {
      if (ph === 'spin') return [];
      if (game.entering) return [['\u21B5', game.numStr === '' ? 'Type a number' : `Bet on ${game.numStr}`, rouletteEnter], ['N', 'Back', () => { game.entering = false; render(); }]];
      return [...QUICK_BETS.map(([k, label, b]) => [k, label, () => rouletteSpin(b)]), ['N', 'Number 35:1', () => { game.entering = true; game.numStr = ''; render(); }]];
    }
    if (k === 'wheel') return ph === 'spin' ? [] : [['F', wheelCanSpin() ? 'Spin' : 'Spun today', wheelSpin]];
    if (k === 'baccarat') return [['1', 'Player', () => baccaratPlay('player')], ['2', 'Banker', () => baccaratPlay('banker')], ['3', 'Tie 8:1', () => baccaratPlay('tie')]];
    if (ph === 'spin') return [];
    return [['F', 'Spin', pokieSpin]];
  }
  function render() {
    if (!game) return;
    const k = game.kind;
    let body = '';
    if (k === 'blackjack' && game.phase !== 'bet') {
      const st = bj.state, hide = st.holeHidden && game.phase === 'play';
      const dealer = hide ? cardHtml(st.dealer[0]) + '<span class="cz-card">?</span>' : st.dealer.map(cardHtml).join('') + ` <b>${handValue(st.dealer).total}</b>`;
      const res = game.phase === 'done' ? bj.resolve().hands : null;
      const hands = st.hands.map((h, i) => `<div class="cz-row">${st.hands.length > 1 ? `<span class="cz-bet">${game.phase === 'play' && i === st.active ? '&#9654; ' : ''}Hand ${i + 1} (${fmt(h.bet)})</span> ` : 'You: '}${h.cards.map(cardHtml).join('')} <b>${handValue(h.cards).total}</b>${res ? ` <span class="cz-bet">${OUTCOME_WORD[res[i].outcome]}</span>` : ''}</div>`).join('');
      body = `<div class="cz-row">Dealer: ${dealer}</div>${hands}`;
    } else if (k === 'baccarat' && game.player) {
      body = `<div class="cz-row">Player: ${game.player.map(cardHtml).join('')} <b>${bacValue(game.player)}</b></div><div class="cz-row">Banker: ${game.banker.map(cardHtml).join('')} <b>${bacValue(game.banker)}</b></div>`;
    } else if (k === 'roulette') {
      const n = game.phase === 'spin' ? game.shown ?? 0 : game.result;
      const grid = game.entering ? `<div class="cz-row">Number: <b>${game.numStr || '_'}</b> (type it, Enter to spin, or pick)</div><div class="cz-nums">${Array.from({ length: 37 }, (_, i) => `<button type="button" data-n="${i}" style="background:${i === 0 ? '#1f8a4c' : RED_NUMS.has(i) ? '#8f1218' : '#111'}">${i}</button>`).join('')}</div>` : '';
      body = game.entering ? grid : n === undefined ? '<div class="cz-row">Pick one bet: red, black, odd, even, 1-18, 19-36 pay evens; dozens and columns 2 to 1; a number (N) or zero 35 to 1.</div>' : `<div class="cz-row cz-reels"><span class="cz-card${n !== 0 && RED_NUMS.has(n) ? ' red' : ''}" style="${n === 0 ? 'color:#1f8a4c' : ''}">${n}</span></div>`;
    } else if (k === 'wheel') {
      body = `<div class="cz-row">${wheelCanSpin() ? 'One free spin a day. Cash from $250 to $10,000, and a rare car on one segment in 133.' : 'You have spun today. Come back tomorrow.'}</div>`;
    } else if (k === 'pokies') {
      const r = game.phase === 'spin' ? (game.shown || game.reels) : game.reels;
      body = r ? `<div class="cz-row cz-reels">${r.map((s) => s[0]).join(' ')}</div>` : '<div class="cz-row">Three of a kind pays up to 150x. Two cherries pay 2x.</div>';
    } else if (k === 'blackjack') body = '<div class="cz-row">Blackjack pays 3 to 2. The dealer stands on 17. Double on two cards, split a pair once (S).</div>';
    else body = '<div class="cz-row">Bet on the Player (evens), the Banker (95 cents in the dollar) or a Tie (8 to 1).</div>';
    elPanel.innerHTML = `<h3>${TITLES[k]}</h3>${body}<div class="cz-row cz-msg">${game.msg || ''}</div>
      <div class="cz-bet">${k === 'wheel' ? '' : `Bet ${fmt(bet())} · `}cash ${fmt(money())}${k === 'wheel' ? '' : ' · ↑/↓ changes the bet'} · Esc to leave</div><div class="cz-btns"></div>`;
    for (const nb of elPanel.querySelectorAll('.cz-nums button')) nb.addEventListener('click', (e) => { e.stopPropagation(); rouletteSpin(straight(+nb.dataset.n)); });
    const row = elPanel.querySelector('.cz-btns');
    for (const [key, label, fn] of actions()) {
      const b = document.createElement('button'); b.type = 'button';
      const kb = document.createElement('kbd'); kb.textContent = key;
      b.append(kb, document.createTextNode(label));
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      row.append(b);
    }
    const x = document.createElement('button'); x.type = 'button';
    const kb = document.createElement('kbd'); kb.textContent = 'Esc'; x.append(kb, document.createTextNode('Leave'));
    x.addEventListener('click', (e) => { e.stopPropagation(); closeGame(); });
    row.append(x);
    elPanel.hidden = false;
  }
  function changeBet(d) {
    if (!game || game.phase === 'spin' || game.phase === 'play') return;
    betIx = Math.max(0, Math.min(BETS.length - 1, betIx + d));
    render();
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (game) { // the panel is modal: nothing reaches the walk, the guns or the menus while it's up
      e.stopImmediatePropagation(); e.preventDefault();
      if (e.repeat) return;
      if (game.kind === 'roulette' && game.entering && game.phase !== 'spin') {
        if (e.code === 'Escape' || e.code === 'KeyN') { game.entering = false; return render(); }
        if (e.code === 'Enter' || e.code === 'NumpadEnter') return rouletteEnter();
        if (e.code === 'Backspace') { game.numStr = game.numStr.slice(0, -1); return render(); }
        const dm = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
        if (dm) { const t = game.numStr + dm[1]; if (+t <= 36 && t.length <= 2) game.numStr = t; return render(); }
        if (e.code === 'ArrowUp') return changeBet(1);
        if (e.code === 'ArrowDown') return changeBet(-1);
        return;
      }
      if (e.code === 'Escape') return closeGame();
      if (e.code === 'ArrowUp') return changeBet(1);
      if (e.code === 'ArrowDown') return changeBet(-1);
      const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.code;
      const a = actions().find(([k]) => k === key);
      if (a) a[2]();
      return;
    }
    if (e.code !== 'KeyF' || e.repeat) return;
    const k = doorNear();
    if (k) { e.stopImmediatePropagation(); go(k); return; }
    const t = gameNear();
    if (t) { e.stopImmediatePropagation(); openGame(t); }
  }, true);
  elPrompt.addEventListener('click', (e) => {
    e.stopPropagation();
    const k = doorNear();
    if (k) return go(k);
    const t = gameNear();
    if (t) openGame(t);
  });

  function update(dt) {
    clock += dt;
    const p = person().position;
    if (inside && !fade && (p.y < Y - 50 || cm.activeMode !== 'person')) clearInside(); // teleported away
    if (fade) {
      fade.t += dt;
      if (!fade.moved) elFade.style.opacity = String(Math.min(1, fade.t / FADE));
      else elFade.style.opacity = String(1 - Math.min(1, (fade.t - fade.hold) / FADE));
      if (!fade.moved && fade.t >= FADE) { fade.moved = true; fade.hold = fade.t + 0.12; setInside(fade.to === 'in'); elFade.style.opacity = '1'; }
      if (fade.moved && fade.t >= fade.hold + FADE) { fade = null; elFade.style.opacity = '0'; }
    }
    if (inside) {
      if (!fade || fade.moved) applyIndoorLight(true);
      if (ref.wanted && (ref.wanted.stars > 0 || ref.wanted.heat > 0)) ref.wanted.reset();
      if (p.x < x0 + 0.3 || p.x > x1 - 0.3 || p.z < z0 + 0.3 || p.z > z1 - 0.3) { p.x = Math.min(x1 - 0.5, Math.max(x0 + 0.5, p.x)); p.z = Math.min(z1 - 0.5, Math.max(z0 + 0.5, p.z)); }
      build();
      life.update(dt);
      life.sound.tick(alarm);
      look.update(dt, clock, { player: p, jackpot: life.jackpot, spinBoost });
      // the wheels turn; faster while your ball is in
      spinBoost = Math.max(0, spinBoost - dt * 0.35);
      if (wheelSpinState.active) {
        const w = wheelSpinState;
        w.t += dt;
        const k = Math.min(1, w.t / w.dur), e = 1 - Math.pow(1 - k, 3);
        wheelAngle = w.from + (w.to - w.from) * e;
        if (k >= 1 && wheelSpinState.pending) wheelAward(wheelSpinState.pending);
      }
      look.wheel.rotation.z = -wheelAngle;
      // the games' timed parts
      if (game && game.phase === 'spin') {
        game.t += dt;
        if (game.kind === 'roulette') {
          game.shown = Math.floor(clock * 14) % 37;
          if (game.t > 2.2) rouletteSettle(); else if (Math.floor(game.t * 14) !== Math.floor((game.t - dt) * 14)) render();
        } else if (game.kind === 'pokies') {
          game.shown = [spinSym(), spinSym(), spinSym()].map((s, i) => (game.t > 0.6 + i * 0.35 ? game.reels[i] : s));
          if (game.t > 1.4) pokieSettle(); else render();
        }
      }
      // walked away from the table
      if (game && game.table && Math.hypot(p.x - game.table.x, p.z - game.table.z) > (game.kind === 'pokies' ? 2.2 : 3.6)) closeGame();
      if (game) cm.resetInput();
    }
    // walking into the doors takes you through (a cut scene: js/door-scene.js)
    if (doorScene && !fade) {
      if (!inside && doorScene.watch(watchOut, outDoors[0], { u0: -1.4, u1: 2.6, v: 2.6 }, dt, p.y < Y - 50 && mayEnter() && doorScene.calm())) go('in');
      if (inside && doorScene.watch(watchIn, inDoors[0], { u0: -1.8, u1: 3.4, v: 1.6 }, dt, mayLeave())) go('out');
    }
    // the prompt (the doors need none: walk into them; F still works there)
    let label = '';
    if (!fade && !game && !doorScene?.active) {
      const k = doorNear();
      if (k && !doorScene) label = k === 'in' ? 'Enter Crown Casino' : 'Leave the casino';
      else if (!k) { const t = gameNear(); if (t) label = `Play ${TITLES[t.kind]}`; }
    }
    if (label !== promptFor) {
      promptFor = label;
      elPrompt.hidden = !label;
      elPrompt.replaceChildren();
      if (label) { const kb = document.createElement('kbd'); kb.textContent = 'F'; elPrompt.append(kb, document.createTextNode(label)); }
    }
    // far from the door and outside: give the room back (near it, have it ready)
    if (!inside) {
      const d = Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z);
      if (d < 45 && p.y < Y - 50) build();
      away = d > 140 && p.y < Y - 50 ? away + dt : 0;
      if (away > 4) free();
    }
    glow.material.opacity = 0.55 + Math.sin(clock * 2.2) * 0.2;
    const want = !inside && cm.activeMode === 'person' && Math.hypot(p.x - STAND_OUT.x, p.z - STAND_OUT.z) < 120;
    if (glow.visible !== want) glow.visible = want;
  }

  const _head = new THREE.Vector3();
  const TALL = [...extraSolids().filter((s) => s[4] >= 2.5), [-962.1, 593.3, -961.9, 595.55, 2.85]];
  function postCamera(camera) {
    if (!inside || document.body.classList.contains('film-free')) return; // (a story's film places its own camera: js/story/rat4.js)
    const q = person().position;
    _head.set(q.x, q.y + 1.5, q.z);
    const c = camera.position;
    let t = 1;
    const lim = [[x0 + 0.3, x1 - 0.3], [Y + 0.3, Y + H - 0.4], [z0 + 0.3, z1 - 0.3]];
    const hv = [_head.x, _head.y, _head.z], cv = [c.x, c.y, c.z];
    for (let a = 0; a < 3; a++) {
      const d = cv[a] - hv[a];
      if (cv[a] > lim[a][1] && d > 1e-6) t = Math.min(t, (lim[a][1] - hv[a]) / d);
      else if (cv[a] < lim[a][0] && d < -1e-6) t = Math.min(t, (lim[a][0] - hv[a]) / d);
    }
    // the staff walls and the cage's doorway are taller than a person: the camera comes in front of them
    for (const [ax, az, bx, bz, hh] of TALL) {
      let lo = 0, hi = 1;
      for (const [o, d, a, b] of [[hv[0], cv[0] - hv[0], ax, bx], [hv[1], cv[1] - hv[1], Y, Y + hh], [hv[2], cv[2] - hv[2], az, bz]]) {
        if (Math.abs(d) < 1e-6) { if (o < a || o > b) hi = -1; continue; }
        const p0 = (a - o) / d, p1 = (b - o) / d;
        lo = Math.max(lo, Math.min(p0, p1)); hi = Math.min(hi, Math.max(p0, p1));
      }
      if (lo <= hi) t = Math.min(t, lo - 0.04);
    }
    if (t < 1) {
      t = Math.max(0.12, t);
      c.set(hv[0] + (cv[0] - hv[0]) * t, hv[1] + (cv[1] - hv[1]) * t, hv[2] + (cv[2] - hv[2]) * t);
      camera.lookAt(cameraSystem.currentLookAt);
      camera.updateMatrixWorld();
    }
  }

  function setAlarm(on) { alarm = !!on; look?.setAlarm(alarm); life?.setAlarm(alarm); }

  return {
    update,
    postCamera,
    CASINO,
    attach(o) {
      Object.assign(ref, o);
      // a won car is parked outside again after a reload (after the Skyline garage is put out)
      if (o.gameplay && ms()?.flags?.lucky_wheel_car) setTimeout(() => o.gameplay.showcase(CAR_PRIZE.id, CAR_PRIZE.x, CAR_PRIZE.z, CAR_PRIZE.heading).catch(() => {}), 9000);
    },
    /** A job's alarm: the floor's light pulses red until the player is outside */
    setAlarm,
    get alarm() { return alarm; },
    get inside() { return inside; },
    /** resolves once the room has been built (it is built on coming near) */
    propsReady,
    get built() { return !!look; },
    get look() { return look; },
    get life() { return life; },
    get fading() { return !!fade || !!doorScene?.active; },
    get game() { return game ? { kind: game.kind, phase: game.phase, msg: game.msg, hands: game.kind === 'blackjack' ? bj.state.hands.length : undefined } : null; },
    /** The one blackjack shoe (a test queues cards with shoe.force([...])) and the table state */
    shoe, rig, get blackjack() { return bj.state; },
    /** Lucky Wheel test hooks: the day (null = today), the next prize index, the day's last spin and whether it can spin */
    wheel: { setDay(d) { testDay = d; }, force(i) { rig.wheelIndex = i; }, get canSpin() { return wheelCanSpin(); }, get lastDay() { return ms()?.flags?.lucky_wheel_day ?? 0; }, get spinning() { return wheelSpinState.active; }, get angle() { return wheelAngle; }, get segments() { return WHEEL_SEGMENTS; }, carSpot: CAR_PRIZE },
    /** Where a saved game puts the player when it is saved in here: the street door */
    get exitSpot() { return { x: STAND_OUT.x, y: groundY, z: STAND_OUT.z, heading: STAND_OUT.heading }; },
    get door() { return { ...STAND_OUT, y: groundY }; },
    /** A few steps in from the front doors, facing them (for scripted checks) */
    exitApproach: { x: DOOR_X + 0.8, y: Y, z: z0 + 2.8, heading: Math.PI },
    tables: TABLES,
    enter() { if (!inside) { setInside(true); fade = null; elFade.style.opacity = '0'; } },
    leave() { if (inside) { setInside(false); fade = null; elFade.style.opacity = '0'; } },
    use() { const k = doorNear(); if (k) return go(k); const t = gameNear(); if (t) { openGame(t); return true; } return false; },
    debug() { return { inside, lit: !!saved.on, fade: fade ? fade.to : null, prompt: promptFor, door: doorNear(), near: gameNear()?.kind ?? null, game: game?.kind ?? null, built: !!look, builtMs, people: life?.people.length ?? 0 }; }
  };
}

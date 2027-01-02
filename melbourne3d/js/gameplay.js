import { sharedAudioContext } from './audio-context.js';
import { furnishPlayerCar, fitCallum, closedDriverPose } from './occupants.js';
import { createCarFire } from './car-fire.js';
import { createWrecks } from './car-wreck.js';
import { kidsMode } from './kids-mode.js';
const BODY_KINDS = new Set(['taxi', 'sedan', 'suv', 'minivan', 'pickup', 'van']);
import { peopleSources, scarePeople } from './shootables.js';
import { carPart, createShotMarks } from './car-shots.js';
import { QUALITY, IS_MOBILE } from './quality.js';
import { LIGHT_AUDIO } from './audio-context.js';
import * as THREE from 'three/webgpu';
import { ALBERT_PARK, OPEN_PARK_LAWN_Y } from './race-track.js';
import { createCarSounds } from './car-sounds.js';
import { playReal } from './real-sounds.js';
import { SPORTS_DRIVE } from './controllers.js';
import { travelDrive, DISPLAY_DIV } from './travel-scale.js';
import { specDrive as carSpecDrive, SPECS, roadState } from './vehicle-specs.js';
import { createSkidMarks } from './skid-marks.js';
import { createSkylineFx } from './skyline-fx.js';
import { createSkylineAudio } from './skyline-audio.js';
import { WEAPONS, WEAPON_BY_ID, weaponIconSVG } from './weapons.js';
import { createCombat } from './combat.js';
import { createGunAim } from './gun-aim.js';
import { createViewmodel } from './viewmodel.js';
import { createReloadCue } from './reload-cue.js';
import { createNavigation } from './navmesh.js';
import { terrainHeight } from './terrain.js';
import { settings } from './settings.js';
const inAlbertPark = (x, z) => x > ALBERT_PARK.minX && x < ALBERT_PARK.maxX && z > ALBERT_PARK.minZ && z < ALBERT_PARK.maxZ;

// The player's own cars (the car button cycles: the taxi, then these). Handling as controllers.js reads it.
// (v36: every car about 40% quicker in top speed and pull, with 15% more grip to keep it stable)
const SPEED_K = 1.4, GRIP_K = 1.15;
const drive = (speed0, acceleration0, grip0, extra = {}) => {
  const speed = speed0 * SPEED_K, acceleration = acceleration0 * SPEED_K, grip = grip0 * GRIP_K;
  return travelDrive({
    speed, reverseSpeed: 11.5, acceleration, powerSpeed: 16 + acceleration * 1.6,
    rolling: 0.17, drag: 0.0011 - acceleration0 * 0.00006, coast: 0.6, brake: 9 + grip * 0.25,
    wheelbase: 2.76, grip, cornering: grip * 1.05, ...extra
  });
};
// the player's own police car: the same cruiser that chases him (js/rcc-police.js), with its light bar (js/police.js)
async function loadCruiser() {
  const { root, wheels } = (await import('./rcc-police.js')).buildPoliceCruiser();
  window.__city?.police?.dress({ root });
  { const { makeCabin, seatOf } = await import('./car-cabins.js'); root.userData.setWindows(true); root.add(makeCabin('sedan')); root.userData.seat = seatOf('sedan'); }
  return { root, wheels: Object.fromEntries(['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right'].map((n, i) => [n, wheels[i]])) };
}
const CUSTOM_CARS = [
  { id: 'clubbie', file: 'clubbie', name: 'HSB Clubbie R8', color: 0xd8221d, drive: SPORTS_DRIVE, line: 'HSB Clubbie R8. Try not to wrap it round a tram.' },
  { id: 'comodo', file: 'comodo', name: 'Holdan Comodo SS', drive: drive(52, 6.5, 11), line: 'The Comodo SS. Every dad in Melbourne wants one.' },
  { id: 'police', load: loadCruiser, name: 'Victoria Police pursuit car', drive: drive(62, 7.8, 12.5), line: 'A pursuit car. Bold.' },
  { id: 'strainger', file: 'strainger', name: 'Fjord Strainger ute', drive: drive(46, 5.2, 9.5, { wheelbase: 3.2 }), line: 'The Strainger. Tradie royalty.' },
  { id: 'barrina', file: 'barrina', name: 'Barrina hatch', drive: drive(47, 5.6, 11.5, { wheelbase: 2.55 }), line: 'The Barrina. Zippy enough.' },
  { id: 'territorial', file: 'territorial', name: 'Fjord Territorial', drive: drive(45, 5, 9.5), line: 'The Territorial. A school-run tank.' }
];

// Handling from the real-car specs in js/vehicle-specs.js (0-100, braking and grip tuned to comparable road-test figures)
for (const d of CUSTOM_CARS) { const sd = carSpecDrive(d.id); if (sd) d.drive = sd; }

// The player's game on foot and behind the wheel (Melbourne):
// - Cars: F (or the touch CAR prompt) gets in the player's own taxi or any car in the traffic, and out again. From a
//   few metres away the player walks to the driver's door first (the right-hand side: cars here are right-hand
//   drive). A car taken from the traffic keeps its own body and paint (traffic.js draws it where the player's car
//   physics puts it) and stays parked where it's left.
// - Guns (js/weapons.js the table, js/gun-aim.js the mouse, the aim and the recoil, js/viewmodel.js first person): a click takes
//   the mouse, and from then on it always turns the view; left click (J, FIRE) shoots where the crosshair is, the right button (Q,
//   AIM) aims down the sights or through the scope. Shots hit people, cars and walls; people nearby run.
// - People: T talks to the person in front of you (they stop and turn to you); T with a gun drawn robs them.

const WALK_REACH = 9; // metres: walk to the door first
// Getting in (seconds of game time): turn to the car, open the door, get in; with a driver in it, they're dragged out
// first. Getting out: a short climb out of the seat (not for a mission's leaveCarNow, which is instant)
const BOARD_TIME = 1.25;
const BOARD_STEPS = { turn: 0.3, pull: 0.75, sink: 1.25 };
// (a carjack, js/carjack.js: about 1.8 s, the driver hauled out sideways and flung to the road)
const STEP_OUT_TIME = 0.6;
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, k) => a + wrapAngle(b - a) * k;
const TALK_REACH = 3.6;
const CROSS_Y = 0.5; // the crosshair's height on screen (fraction from the top), see .gp-cross

import { MELBOURNE_LINES } from './melbourne-lines.js';
import { createCarjack, jackPose, JACK_STEPS, JACK_TIME } from './carjack.js';
import { createStreetTalk } from './street-talk.js';
const LINES = [
  "Flinders Street's that way, mate. Under the clocks.",
  'You going to the footy Saturday? Carn the Pies!',
  "Bloody trams. The 86 never comes when you want it.",
  'Grab a coffee on Degraves. Best in town, I reckon.',
  "Four seasons in one day, this city. Brought the wrong jacket again.",
  "Watch yourself round here. The Broadmeadows lot have been about.",
  "Heard Taskforce Kestrel's cracking down. Keep your head down.",
  "Reckon it'll rain later. Always does.",
  "Sorry mate, no change. Ask at the 7-Eleven.",
  "Have you been to the Queen Vic Market? The doughnut van, mate.",
  'Lygon Street for a parma, that\'s my tip.',
  "You lost? Swanston's the one with all the trams.",
  "Don't touch me, ya weirdo.",
  "No worries. Have a good one.",
  "Can't stop, I'm late for work. Again.",
  "MCG's that way. Follow the scarves.",
  "Is it me or are there more cranes than people in this town?",
  "My cousin knows a bloke who knows Vince. Small world, eh."
];
LINES.push(...MELBOURNE_LINES);
const GREETINGS = ["G'day.", 'Excuse me, mate.', "How ya going?", 'Oi, got a sec?', 'Hey there.'];

const CSS = `
.gp-prompt { position: fixed; left: 50%; bottom: 160px; transform: translateX(-50%); z-index: 30; padding: 7px 14px; border-radius: 999px;
  background: rgba(10,12,16,.78); color: #fff; font: 600 14px/1 Inter, system-ui, sans-serif; pointer-events: auto; cursor: pointer; white-space: nowrap; }
.gp-prompt:empty { display: none; }
.gp-prompt kbd { display: inline-block; min-width: 18px; margin-right: 6px; padding: 2px 5px; border-radius: 5px; background: #ffd23f; color: #111; font: 800 12px/1.2 Inter, sans-serif; text-align: center; }
.gp-weapon { position: fixed; left: 14px; top: 84px; z-index: 30; display: flex; align-items: center; gap: 8px; padding: 4px 10px 4px 8px; border-radius: 10px; background: rgba(10,12,16,.72);
  color: #fff; font: 700 12px/1.15 Inter, system-ui, sans-serif; pointer-events: none; }
.gp-weapon .gp-icon { width: 42px; height: 20px; color: #ffd23f; flex: none; }
.gp-weapon .gp-icon svg { width: 100%; height: 100%; }
.gp-weapon .gp-name { text-align: left; white-space: nowrap; }
.gp-weapon b { display: block; font: 800 15px/1.1 'JetBrains Mono', monospace; color: #ffd23f; }
.gp-weapon b small { font-size: 11px; opacity: .7; font-weight: 700; }
.gp-weapon[hidden] { display: none; }
.gp-strip { position: fixed; left: 14px; top: 126px; z-index: 31; display: flex; gap: 4px; padding: 5px; border-radius: 10px; background: rgba(10,12,16,.8);
  opacity: 0; pointer-events: none; transition: opacity .25s; }
.gp-strip.show { opacity: 1; pointer-events: auto; }
body.cinematic .gp-strip { visibility: hidden; }
body.touch-enabled .gp-strip { left: 10px; top: auto; bottom: 380px; }
body.touch-enabled .gp-weapon { display: none; }
.gp-slot { position: relative; width: 44px; height: 30px; padding: 2px 3px; border: 1px solid rgba(255,255,255,.18); border-radius: 7px; background: rgba(255,255,255,.06);
  color: rgba(255,255,255,.55); cursor: pointer; }
.gp-slot svg { width: 100%; height: 100%; }
.gp-slot i { position: absolute; left: 3px; top: 1px; font: 800 9px/1 'JetBrains Mono', monospace; font-style: normal; color: rgba(255,255,255,.7); }
.gp-slot.on { border-color: #ffd23f; background: rgba(255,210,63,.18); color: #ffd23f; }
.gp-gun .gp-icon { width: 100%; height: 20px; color: #ffd23f; }
.gp-gun .gp-icon svg { width: 100%; height: 100%; }
.gp-gun small { display: block; font: 800 12px/1.1 'JetBrains Mono', monospace; color: #fff; }
.gp-hp { position: fixed; left: 50%; bottom: 76px; transform: translateX(-50%); width: min(220px, 70vw); height: 14px; z-index: 30; border-radius: 7px; background: rgba(10,12,16,.72); border: 1px solid rgba(255,255,255,.25); overflow: hidden; pointer-events: none; }
.gp-hp i { position: absolute; left: 0; top: 0; bottom: 0; width: 100%; background: linear-gradient(#e5483b, #b4231a); transition: width .12s; }
.gp-hp span { position: absolute; left: 6px; top: 0; font: 800 9px/14px Inter, sans-serif; letter-spacing: .12em; color: #fff; text-shadow: 0 1px 2px #000; }
.gp-hp.low i { background: linear-gradient(#ff2a1a, #a00); }
.gp-hp[hidden] { display: none; }
/* the shield: a blue bar just above the health bar (blue, as GASShooter's shield) */
.gp-shield { position: fixed; left: 50%; bottom: 94px; transform: translateX(-50%); width: min(220px, 70vw); height: 8px; z-index: 30; border-radius: 4px; background: rgba(10,12,16,.72); border: 1px solid rgba(255,255,255,.25); overflow: hidden; pointer-events: none; }
.gp-shield i { position: absolute; left: 0; top: 0; bottom: 0; width: 100%; background: linear-gradient(#5ab4ff, #1f6fd1); transition: width .12s; }
.gp-shield[hidden] { display: none; }
.gp-headshot { position: fixed; left: 50%; top: 40%; transform: translate(-50%, 0); z-index: 31; font: 900 15px/1 Inter, sans-serif; letter-spacing: .2em; color: #ff2a1a; text-shadow: 0 1px 3px #000; pointer-events: none; opacity: 0; transition: opacity .15s; }
.gp-headshot.on { opacity: 1; }
.gp-hurt { position: fixed; inset: 0; z-index: 28; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(180,0,0,0) 45%, rgba(180,0,0,.75) 100%); }
.gp-wasted { position: fixed; inset: 0; z-index: 60; pointer-events: none; opacity: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  background: radial-gradient(ellipse at center, rgba(40,0,0,.55), rgba(0,0,0,.92)); }
.gp-wasted b { font: 900 clamp(48px, 12vw, 120px)/1 Inter, system-ui, sans-serif; letter-spacing: .08em; color: #c8201a; text-shadow: 0 3px 20px #000; }
.gp-wasted small { font: 700 16px Inter, sans-serif; color: #ddd; letter-spacing: .1em; text-transform: uppercase; }
.gp-wasted[hidden] { display: none; }
.gp-gun { position: fixed; right: 20px; bottom: 296px; z-index: 31; width: 92px; height: 50px; padding: 2px 4px; border-radius: 14px; border: 0; display: none; touch-action: none;
  background: rgba(10,12,16,.7); color: #ffd23f; font: 800 13px/1 Inter, sans-serif; border: 2px solid rgba(255,255,255,.5); }
body.touch-enabled .gp-gun.on { display: block; }
/* the crosshair: four lines whose gap is the real cone of fire, a dot, and an X for a hit */
.gp-cross { position: fixed; left: 50%; top: 50%; width: 2px; height: 2px; margin: -1px 0 0 -1px; z-index: 29; pointer-events: none; --g: 6px; background: #d8ffd0; box-shadow: 0 0 0 1px rgba(0,0,0,.55); }
.gp-cross i { position: absolute; background: #d8ffd0; box-shadow: 0 0 0 1px rgba(0,0,0,.55); }
.gp-cross i:nth-child(1), .gp-cross i:nth-child(2) { width: 9px; height: 2px; top: 0; }
.gp-cross i:nth-child(3), .gp-cross i:nth-child(4) { width: 2px; height: 9px; left: 0; }
.gp-cross i:nth-child(1) { right: calc(100% + var(--g)); } .gp-cross i:nth-child(2) { left: calc(100% + var(--g)); }
.gp-cross i:nth-child(3) { bottom: calc(100% + var(--g)); } .gp-cross i:nth-child(4) { top: calc(100% + var(--g)); }
.gp-cross.ads i { opacity: .55; }
body.first-person .gp-cross.ads { background: #ff3b2a; } body.first-person .gp-cross.ads i { display: none; }
body.first-person #hud-cluster { visibility: hidden; } /* (the gun is there) */
body.scoped .hud, body.scoped .gm-objective, body.scoped #hud-cluster, body.scoped #minimap-card, body.scoped .gp-prompt { visibility: hidden; }
/* how to get the mouse back for the menus, and how to go on playing */
.gp-mouse { position: fixed; left: 50%; bottom: 10px; transform: translateX(-50%); z-index: 31; pointer-events: none; padding: 5px 11px; border-radius: 999px; background: rgba(10,12,16,.62); color: rgba(255,255,255,.88); font: 600 12px/1.2 Inter, system-ui, sans-serif; white-space: nowrap; }
.gp-mouse b { color: #ffd23f; } .gp-mouse[hidden], body.cinematic .gp-mouse, body.touch-enabled .gp-mouse { display: none; }
.gp-hit { position: fixed; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px 0 0 -15px; z-index: 32; pointer-events: none; opacity: 0; color: #fff; }
.gp-hit.on { opacity: 1; } .gp-hit.head { color: #ffd23f; transform: scale(1.35); } .gp-hit.kill { color: #ff4a3d; }
.gp-hit svg { width: 100%; height: 100%; filter: drop-shadow(0 0 1px #000); }
/* the telescopic sight: black round a circle, fine lines, a red dot in the middle */
.gp-scope { position: fixed; inset: 0; z-index: 28; pointer-events: none; background: radial-gradient(circle at center, transparent 0, transparent 40vmin, rgba(0,0,0,.55) 43.5vmin, #000 45vmin); }
.gp-scope svg { position: absolute; left: 50%; top: 50%; width: 90vmin; height: 90vmin; transform: translate(-50%, -50%); }
.gp-scope b { position: absolute; left: calc(50% + 26vmin); top: calc(50% + 24vmin); font: 700 13px 'JetBrains Mono', monospace; color: #ff5a4a; text-shadow: 0 0 3px #000; }
.gp-scope[hidden] { display: none; }
.gp-cross[hidden] { display: none; }
.gp-horn { position: fixed; right: 20px; bottom: 214px; z-index: 31; width: 74px; height: 74px; border-radius: 50%; border: 0; display: none; touch-action: none;
  background: rgba(255,210,63,.86); color: #111; font: 800 15px/1 Inter, system-ui, sans-serif; box-shadow: 0 6px 20px rgba(0,0,0,.45); }
body.touch-enabled .gp-horn.on { display: block; }
.gp-fire { position: fixed; right: 26px; bottom: 210px; z-index: 31; width: 74px; height: 74px; border-radius: 50%; border: 0;
  background: rgba(220, 40, 40, .82); color: #fff; font: 800 14px/1 Inter, sans-serif; display: none; }
body.touch-enabled .gp-fire.on { display: block; }
.gp-aim { position: fixed; right: 108px; bottom: 150px; z-index: 31; width: 74px; height: 74px; border-radius: 50%; display: none;
  border: 2px solid rgba(255,255,255,.6); background: rgba(10,12,16,.6); color: #fff; font: 800 15px Inter, sans-serif; touch-action: none; }
.gp-aim.on { display: block; }
.gp-aim.held { background: rgba(255,59,48,.75); }
.gp-speedo { position: fixed; right: 18px; top: 200px; z-index: 30; width: 150px; height: 150px; pointer-events: none; display: none; }
.gp-speedo.on { display: block; }
.gp-speedo svg { width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 4px 14px rgba(0,0,0,.45)); }
.gp-speedo .num { font: 800 30px 'JetBrains Mono', monospace; fill: #fff; }
.gp-speedo .unit { font: 700 11px Inter, sans-serif; fill: rgba(255,255,255,.7); letter-spacing: .1em; }
.gp-speedo .tick { font: 600 9px Inter, sans-serif; fill: rgba(255,255,255,.75); }
@media (max-height: 560px) { .gp-speedo.on { display: none; } } /* (no room for the dial over the panel, which shows the speed too) */
@media (max-width: 700px) { .gp-speedo { width: 112px; height: 112px; top: auto; bottom: 150px; right: 10px; } }
.gp-say { position: fixed; z-index: 30; max-width: 260px; padding: 8px 12px; border-radius: 12px; background: rgba(255,255,255,.95); color: #111;
  font: 600 14px/1.35 Inter, system-ui, sans-serif; transform: translate(-50%, -100%); pointer-events: none; box-shadow: 0 6px 20px rgba(0,0,0,.3); }
.gp-say::after { content: ''; position: absolute; left: 50%; bottom: -7px; margin-left: -7px; border: 7px solid transparent; border-bottom: 0; border-top-color: rgba(255,255,255,.95); }
.gp-say small { display: block; color: #a0336b; font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
`;

export function createGameplay({ scene, renderer, controllerManager, cameraSystem, trafficSystem, missionSystem, selectMode, voices = null, cast = null, audioSystem = null, wanted = null, highwayTraffic = null, lightingSystem = null }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const div = (cls) => { const e = document.createElement('div'); e.className = cls; document.body.append(e); return e; };
  const elPrompt = div('gp-prompt');
  const elWeapon = div('gp-weapon');
  const reloadCue = createReloadCue();
  const elCross = div('gp-cross');
  elCross.hidden = true;
  elCross.innerHTML = '<i></i><i></i><i></i><i></i>';
  const elMouse = div('gp-mouse');
  elMouse.hidden = true;
  const elHit = div('gp-hit');
  elHit.innerHTML = '<svg viewBox="0 0 30 30"><path d="M4 4l7 7M26 4l-7 7M4 26l7-7M26 26l-7-7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const elScope = div('gp-scope');
  elScope.hidden = true;
  elScope.innerHTML = `<svg viewBox="-100 -100 200 200" stroke="#000" fill="none"><path d="M-100 0H-3M3 0H100M0 -100V-3M0 3V100" stroke-width=".5"/><path d="M-100 0H-45M45 0H100M0 45V100" stroke-width="2.2"/><path d="${[-30, -20, -10, 10, 20, 30].map((n) => `M${n} -2V2M-2 ${n}H2`).join('')}" stroke-width=".5"/><circle r=".9" fill="#ff2a1a" stroke="none"/></svg><b></b>`;
  const elSay = div('gp-say');
  elSay.hidden = true;
  // The speedo: a dial with a needle and the speed in km/h, while driving (its scale from the car's top speed)
  const speedo = div('gp-speedo');
  const SVG = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs, parent) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent.append(e);
    return e;
  };
  const svg = svgEl('svg', { viewBox: '-75 -75 150 150' }, speedo);
  svgEl('circle', { r: 70, fill: 'rgba(10,12,16,.82)', stroke: 'rgba(255,255,255,.18)', 'stroke-width': 2 }, svg);
  const A0 = -225, A1 = 45; // degrees: the dial sweeps 270 from bottom left round to bottom right
  const arcPt = (deg, r) => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
  const ticks = svgEl('g', {}, svg);
  let ticksFor = 0;
  function drawTicks(top) {
    if (ticksFor === top) return;
    ticksFor = top;
    ticks.replaceChildren();
    const step = top > 200 ? 50 : 20;
    for (let v = 0; v <= top; v += step / 2) {
      const a = A0 + ((A1 - A0) * v) / top;
      const major = v % step === 0;
      const [x0, y0] = arcPt(a, major ? 54 : 58), [x1, y1] = arcPt(a, 63);
      svgEl('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: v > top * 0.8 ? '#ff4d4d' : 'rgba(255,255,255,.8)', 'stroke-width': major ? 2.2 : 1 }, ticks);
      if (major) {
        const [tx, ty] = arcPt(a, 44);
        const t = svgEl('text', { x: tx, y: ty + 3, 'text-anchor': 'middle', class: 'tick' }, ticks);
        t.textContent = String(v);
      }
    }
  }
  const needle = svgEl('line', { x1: 0, y1: 0, x2: 0, y2: -56, stroke: '#ff3b30', 'stroke-width': 3, 'stroke-linecap': 'round' }, svg);
  svgEl('circle', { r: 5, fill: '#ff3b30' }, svg);
  const num = svgEl('text', { x: 0, y: 34, 'text-anchor': 'middle', class: 'num' }, svg);
  const unit = svgEl('text', { x: 0, y: 48, 'text-anchor': 'middle', class: 'unit' }, svg);
  unit.textContent = 'KM/H';

  // Ruts: dark marks the wheels leave in the grass (a ring of instanced strips)
  const RUTS = 1400;
  const rutMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.32, 0.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({ color: 0x3a2a18, transparent: true, opacity: 0.72, depthWrite: false }), RUTS);
  rutMesh.count = 0;
  rutMesh.frustumCulled = false;
  rutMesh.renderOrder = 2;
  scene.add(rutMesh);
  let rutNext = 0, rutLastX = 0, rutLastZ = 0;
  const rutM = new THREE.Matrix4(), rutQ = new THREE.Quaternion(), rutP = new THREE.Vector3(), rutS = new THREE.Vector3(1, 1, 1), UPV = new THREE.Vector3(0, 1, 0);

  const fireBtn = document.createElement('button');
  fireBtn.className = 'gp-fire';
  fireBtn.type = 'button';
  fireBtn.textContent = 'FIRE';
  document.body.append(fireBtn);
  const hornBtn = document.createElement('button');
  hornBtn.className = 'gp-horn';
  hornBtn.type = 'button';
  hornBtn.textContent = 'HORN';
  document.body.append(hornBtn);
  const gunBtn = document.createElement('button');
  gunBtn.className = 'gp-gun';
  gunBtn.type = 'button';
  gunBtn.textContent = 'GUN';
  document.body.append(gunBtn);
  // The weapon panel: the six slots (tap or click one), then the weapon in hand: its icon, name and ammo
  const elSlots = div('gp-strip'); // the weapon strip: shown only while switching
  const slotBtns = WEAPONS.map((w, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gp-slot';
    b.title = `${w.slot}: ${w.name}`;
    b.innerHTML = `<i>${w.slot}</i>${weaponIconSVG(w.id)}`;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); selectSlot(i); });
    elSlots.append(b);
    return b;
  });
  const elIcon = document.createElement('div');
  elIcon.className = 'gp-icon';
  const elNameBox = document.createElement('div');
  elNameBox.className = 'gp-name';
  const elAmmo = document.createElement('b');
  const elName = document.createElement('span');
  elNameBox.append(elName, elAmmo);
  elWeapon.append(elIcon, elNameBox);
  elWeapon.title = '1-8, Tab or the wheel: change weapon. Left click or J: fire (hold it to aim as well). Right click or Q: aim. R: reload. G: holster. V: first person';
  let stripT = 0;
  function showStrip(hold = false) {
    elSlots.classList.add('show');
    clearTimeout(stripT);
    if (!hold) stripT = setTimeout(() => elSlots.classList.remove('show'), 1500);
  }
  let hudKey = '', hudIcon = '';
  function drawHud() {
    const w = WEAPONS[wi];
    const ammoText = !armed ? 'Holstered' : w.melee ? '\u2014' : reloading > 0 ? 'Reloading' : `${ammo[wi]} / \u221E`;
    const key = `${armed ? wi : -1}|${ammoText}`;
    if (key === hudKey) return;
    hudKey = key;
    slotBtns.forEach((b, i) => b.classList.toggle('on', armed && i === wi));
    const iconId = armed ? w.id : '';
    if (iconId !== hudIcon) { hudIcon = iconId; elIcon.innerHTML = iconId ? weaponIconSVG(iconId) : ''; }
    gunBtn.innerHTML = `<span class="gp-icon">${armed ? weaponIconSVG(w.id) : ''}</span><small>${armed ? (w.melee ? w.name : ammoText.replace(' / \u221E', ' / \u221E')) : 'GUN'}</small>`;
    elAmmo.innerHTML = ammoText.replace(/ \/ (.*)$/, ' <small>/ $1</small>');
    elName.textContent = armed ? w.name : 'G to draw';
  }
  const sounds = createCarSounds({ audioSystem });
  // Skyline Run's engine, squeal and pass-by sound (js/skyline-audio.js) for cars whose spec says audio: 'skyline'
  const skyAudio = audioSystem ? createSkylineAudio({ audioSystem, settings, getTraffic: () => (highwayTraffic ? [trafficSystem.cars, highwayTraffic.cars] : [trafficSystem.cars]) }) : null;
  const skids = createSkidMarks(scene);
  const skyFx = createSkylineFx(scene); // tyre smoke, rain spray, sparks, backfire and nitro flames (js/skyline-fx.js)
  const skyCarOn = () => cm.activeMode === 'car' && riding === 'sports' && (sports.def.audio ?? SPECS[sports.def.id]?.audio) === 'skyline';
  let hornHinted = false, drivingFor = 0, hornHint = '';

  const cm = controllerManager;
  // mode changes made here skip beforeMode() (main.js routes the HUD's mode buttons through it)
  let internal = false;
  const go = (mode) => { internal = true; try { selectMode(mode); } finally { internal = false; } };
  const person = cm.entities.person;
  const car = cm.entities.car;
  const carMesh = car.mesh;
  let clock = 0;

  // ------------------------------------------------------------------------------------------------------------------
  // Cars
  // ------------------------------------------------------------------------------------------------------------------
  // The car entity (controllers.js) is the physics of whatever the player drives: the taxi (its own body), a car taken
  // from the traffic (drawn by traffic.js) or the sports car (the HSB Clubbie R8, drawn here). Whatever is left behind
  // stays parked: the taxi as a copy of its body, a taken car in the traffic's hands, the sports car where it stopped.
  let riding = 'taxi'; // what the car entity is: 'taxi', 'sports' or a traffic vehicle
  let lastRide = 'taxi'; // the last thing driven (the HUD's car button goes back to it)
  let taxiClone = null; // the player's taxi left parked while something else is driven
  const driving = () => (typeof riding === 'object' ? riding : null);
  const ownTaxiParked = () => !(cm.activeMode === 'car' && riding === 'taxi');
  const TAXI_LABEL = car.label;

  // --- The player's own cars: the old game's Blender models (models/custom/*.json), each with its own handling. One of
  // them is out at a time ('sports' in `riding`, `sports.def` which): the HSB Clubbie R8 to start with, the car
  // button (cycleCar) swaps through the rest. Models load the first time they're wanted and are kept.
  const sports = { mesh: null, wheels: {}, x: -237, z: 160, heading: 0, y: 0, pitch: 0, roll: 0, ready: false, def: CUSTOM_CARS[0] };
  const modelCache = new Map();
  async function loadCarModel(def) {
    if (modelCache.has(def.id)) return modelCache.get(def.id);
    if (def.load && !def.root) { const built = await def.load(); def = { ...def, root: built.root, wheels: built.wheels }; } // (a model fetched on first use: js/eo-cars.js)
    if (def.root) {
      // a car built elsewhere: its body as it is, no wheels to turn
      const root = new THREE.Group();
      root.name = 'PlayerCar_' + def.id;
      root.rotation.order = 'YXZ';
      root.add(def.root);
      root.userData.driver = def.root.userData.driver || null; // (an open car: the player is drawn at its wheel)
      root.userData.panels = def.root.userData.panels || null; // (js/car-damage.js uses a car's own hood and door groups)
      root.userData.drive = def.root.userData.drive || null; // (js/skyline-mustang.js: brake lamps)
      root.userData.ride = def.root.userData.ride || null; // (js/motorbike.js: lean and wheelie)
      furnishPlayerCar(root, def.root);
      const entry = { root, wheels: def.wheels || {} };
      modelCache.set(def.id, entry);
      return entry;
    }
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(new URL(`../../models/custom/${def.file}.json`, import.meta.url).href);
    const root = new THREE.Group();
    root.name = 'PlayerCar_' + def.id;
    root.rotation.order = 'YXZ';
    gltf.scene.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      if (def.color && o.material && o.material.name === 'Body') o.material.color.setHex(def.color);
    });
    root.add(gltf.scene);
    furnishPlayerCar(root, gltf.scene);
    const wheels = {};
    for (const n of ['wheel-front-left', 'wheel-front-right', 'wheel-back-left', 'wheel-back-right']) {
      const w = gltf.scene.getObjectByName(n);
      if (w) { w.rotation.order = 'YXZ'; wheels[n] = w; }
    }
    const entry = { root, wheels };
    modelCache.set(def.id, entry);
    return entry;
  }
  // More of the player's cars parked at fixed spots (showcase(): the Skyline Mustang and the Skyline garage by the start)
  // while another is out. Getting in swaps them: the car in the slot until now stays parked where it was left, as a showcase.
  const shownCars = []; // [{ def, x, z, heading, y, pitch, roll, root }]
  const dropShown = (root) => { const i = shownCars.findIndex((c) => c.root === root); if (i >= 0) shownCars.splice(i, 1); };
  function placeShown(s) {
    if (!s?.root) return;
    s.root.position.set(s.x, s.y, s.z);
    s.root.rotation.set(s.pitch || 0, s.heading, s.roll || 0);
    s.root.userData.drive?.({});
    if (!s.root.parent) scene.add(s.root);
    s.root.updateMatrixWorld(true);
  }
  /** Park one of the player's cars (by id) at (x, z) facing `heading`, alongside the car in the slot */
  async function showcase(id, x, z, heading) {
    const def = CUSTOM_CARS.find((d) => d.id === id);
    if (!def) return null;
    const entry = await loadCarModel(def);
    if (sports.def.id === id && sports.mesh === entry.root) return def; // (it's the car out already)
    dropShown(entry.root);
    const s = { def, x, z, heading, y: cm.getGroundHeight(x, z, 'car'), pitch: 0, roll: 0, root: entry.root };
    shownCars.push(s);
    placeShown(s);
    return def;
  }
  /** Into a showcased car: it takes the slot, the car out until now is left parked where it stands as a showcase */
  async function enterShown(s) {
    if (!s || !shownCars.includes(s)) return;
    if (riding === 'sports') parkCurrent(); // (the car being driven, left where it stands)
    const prev = sports.ready && sports.mesh && sports.mesh.parent ? { def: sports.def, x: sports.x, z: sports.z, heading: sports.heading, y: sports.y, pitch: sports.pitch, roll: sports.roll } : null;
    dropShown(s.root);
    if (s.def.id === 'skyline-snake') missionSystem?.setFlag?.('ownSnakeCar', true); // taken from the dead Snake: his car is the player's for good (vehicle picker)
    sports.x = s.x; sports.z = s.z; sports.heading = s.heading; sports.y = s.y; sports.pitch = sports.roll = 0;
    await useCarModel(s.def);
    if (prev && prev.def.id !== s.def.id) {
      const e = await loadCarModel(prev.def);
      const ps = { ...prev, root: e.root };
      dropShown(e.root);
      shownCars.push(ps);
      placeShown(ps);
    }
    enterSports();
  }
  /** Make `def` the player's own car (its model in the scene in place of the last one) */
  async function useCarModel(def) {
    const entry = await loadCarModel(def);
    dropShown(entry.root); // (a showcased car brought out: it isn't parked there any more)
    if (sports.mesh && sports.mesh !== entry.root) scene.remove(sports.mesh);
    sports.def = def;
    sports.mesh = entry.root;
    sports.wheels = entry.wheels;
    if (!sports.mesh.parent) scene.add(sports.mesh);
    sports.ready = true;
    placeSports();
  }
  useCarModel(CUSTOM_CARS[0]).catch((e) => console.warn('[gameplay] the sports car failed to load', e));
  function placeSports() {
    const m = sports.mesh;
    if (!m) return;
    m.position.set(sports.x, sports.y, sports.z);
    m.rotation.set(sports.pitch, sports.heading, sports.roll);
    m.updateMatrixWorld(true);
  }

  function parkTaxiCopy() {
    if (taxiClone) return;
    if (driverShown) { cast?.setRider('player-car', null, null); driverShown = false; }
    taxiClone = carMesh.clone(true);
    { const d = taxiClone.getObjectByName('CabinDriver'); if (d) d.visible = false; } // (nobody in it)
    taxiClone.traverse((o) => { if (o.isLight) o.visible = false; });
    taxiClone.position.copy(car.position);
    taxiClone.rotation.order = 'YXZ';
    taxiClone.rotation.set(car.kerbPitch || 0, car.heading, car.kerbRoll || 0);
    taxiClone.name = 'ParkedTaxi';
    scene.add(taxiClone);
    taxiClone.updateMatrixWorld(true);
  }
  function placeCarEntity(x, z, heading) {
    car.position.set(x, cm.getGroundHeight(x, z, 'car'), z);
    car.heading = heading;
    car.speed = 0;
    car.vx = 0;
    car.vz = 0;
    if ('angularVel' in car) car.angularVel = 0;
    car.prevX = x;
    car.prevZ = z;
  }
  // the right-hand (driver's) side door of a car at (x, z) facing heading
  const doorOf = (x, z, heading, out = 1.45) => ({ x: x - Math.cos(heading) * out, z: z + Math.sin(heading) * out });
  // a point by car c ({ x, z, h }): `along` metres forward of its middle, `out` metres out on the driver's side
  const besideCar = (c, along, out) => ({ x: c.x + Math.sin(c.h) * along - Math.cos(c.h) * out, z: c.z + Math.cos(c.h) * along + Math.sin(c.h) * out });
  let seq = null; // getting in: turning to the car, opening the door, (dragging the driver out,) sitting down
  let passenger = null, passengerShown = false; // (setPassenger)
  let crew = null, crewShown = 0; // (setCrew: a whole carload, the driver too, js/story/heat.js)
  // where a passenger's hips go: Kirra's ute sits high; a sedan's seat is half that height (with the ute's, they stood out of the roof)
  const PASSENGER_SEAT = { strainger: { x: 0.42, y: 0.92, z: 0.15 }, sedan: { x: 0.4, y: 0.45, z: 0.12 } };
  let driverShown = false; // the player's rig drawn at the wheel of an open car
  let stepOut = null; // getting out: climbing out of the seat
  let halted = null; // { v, s }: a car in the traffic the player is going for, braking to a stop (s m/s)
  let jacked = null; // the driver the player dragged out (js/carjack.js owns them: on the ground, then running off)
  let carjack = null; // js/carjack.js: victims and the NPC carjackers (made below, once driverModel is defined)

  // Leave what the car entity is now where it stands
  function parkCurrent() {
    if (!riding) return; // already parked (on foot)
    if (riding === 'taxi') { parkTaxiCopy(); }
    else if (riding === 'sports') {
      sports.x = car.position.x; sports.z = car.position.z; sports.heading = car.heading; sports.y = car.position.y;
      sports.pitch = car.kerbPitch || 0; sports.roll = car.kerbRoll || 0;
      placeSports();
    } else if (riding) trafficSystem.parkCar(riding);
    lastRide = riding;
    riding = null;
  }
  function enterOwnTaxi() {
    if (riding !== 'taxi') parkCurrent();
    if (taxiClone) {
      placeCarEntity(taxiClone.position.x, taxiClone.position.z, taxiClone.rotation.y);
      scene.remove(taxiClone);
      taxiClone = null;
    }
    riding = lastRide = 'taxi';
    car.drive = null;
    car.label = TAXI_LABEL;
    go('car');
    carMesh.visible = true;
  }
  function enterSports() {
    if (!sports.ready) return;
    if (riding !== 'sports') parkCurrent();
    placeCarEntity(sports.x, sports.z, sports.heading);
    riding = lastRide = 'sports';
    car.drive = sports.def.drive;
    car.label = sports.def.name;
    go('car');
    carMesh.visible = false;
    (missionSystem?.note || missionSystem?.sub)?.(sports.def.line, 2.5);
  }
  // jack: the getting-in sequence has already reported the crime ({ dragged: whether a driver was pulled out });
  // without it (the HUD's car button going back to the last car taken) it's reported here
  function enterTrafficCar(v, jack = null) {
    const wasMoving = jack ? jack.dragged : v.edge && v.speed > 0.5;
    if (!jack) {
      if (!missionSystem?.onJob) voices?.event('carjack', v); // (no police chatter on a job)
      wanted?.crime(wasMoving ? 'carjack' : 'theft', v.x, v.z);
    }
    v.hasDriver = false; // (nobody at the wheel of it now but the player)
    if (riding !== v) parkCurrent();
    trafficSystem.takeCar(v);
    riding = lastRide = v;
    placeCarEntity(v.x, v.z, v.yaw);
    car.drive = null;
    car.label = v.spKind ? (v.sp ? v.spKind.replace(/^eo-/, '').replace(/([A-Z])/g, ' $1').toLowerCase() : 'car') : `Stolen ${/pickup/.test(v.bodyType) ? 'ute' : v.bodyType.replace(/^rcc/, '')}`;
    go('car');
    // (setMode shows the active vehicle's own body: here the taken car is drawn by the traffic instead)
    carMesh.visible = false;
    if (wasMoving || v.edge === null) trafficSystem.scarePeds(v.x, v.z, 18, 6);
    missionSystem?.sub?.(wasMoving ? 'You dragged the driver out and took the car.' : 'You took the car.', 2.5);
  }
  // instant: straight out on to the footpath (a mission taking over); otherwise the player is shown climbing out of the
  // seat (the mode changes at once all the same: only the drawing catches up)
  function exitCar(instant = false) {
    if (!instant && cm.water?.bail()) return; // (out of a car going under: js/swim.js)
    const burning = [...carSubs.values()].some((c) => c.stage === 2 && playerInside(c));
    if (Math.abs(car.speed) > 9 && !burning) { missionSystem?.sub?.('Slow down before you get out.', 1.5); return; }
    if (burning) car.speed = 0;
    const d = doorOf(car.position.x, car.position.z, car.heading, 1.6);
    const h = car.heading, seat = besideCar({ x: car.position.x, z: car.position.z, h }, 0.05, 0.38);
    if (riding !== 'taxi') {
      parkCurrent();
      // the car entity is nobody's now: keep the taxi's body hidden where it stood
      carMesh.visible = false;
    } else {
      lastRide = 'taxi';
    }
    go('person');
    if (riding === null && lastRide !== 'taxi') carMesh.visible = false;
    person.position.set(d.x, cm.getGroundHeight(d.x, d.z, 'person'), d.z);
    person.speed = 0;
    if (instant || !cast) { person.heading = car.heading + Math.PI / 2; return; }
    // out of the seat and up beside the door, facing the way the car faces
    person.heading = h;
    stepOut = { t: 0, seat, door: { x: d.x, z: d.z }, h };
    sounds.door(true); sounds.door(false, 0.75);
  }
  /** One of the player's cars, brought round to the kerb beside the player ('taxi' or a CUSTOM_CARS id) */
  async function summon(id = 'clubbie') {
    const p = cm.activeMode === 'person' ? person.position : car.position;
    const h = cm.activeMode === 'person' ? person.heading : car.heading;
    // 3.5 m to the player's left, facing the same way
    const x = p.x + Math.cos(h) * 3.5, z = p.z - Math.sin(h) * 3.5;
    if (id === 'taxi') {
      if (cm.activeMode === 'car' && riding === 'taxi') return;
      if (taxiClone) { taxiClone.position.set(x, cm.getGroundHeight(x, z, 'car'), z); taxiClone.rotation.set(0, h, 0); taxiClone.updateMatrixWorld(true); }
      else if (riding === 'taxi' || lastRide === 'taxi') { placeCarEntity(x, z, h); carMesh.visible = true; }
      missionSystem?.sub?.('Your taxi is waiting. Walk up and press F.', 3);
      return;
    }
    if (riding === 'sports' && cm.activeMode === 'car') return;
    const def = await placeCar(id, x, z, h);
    missionSystem?.sub?.(`Your ${def.name} is waiting. Walk up and press F.`, 3);
  }
  /** One of the player's own cars, parked at (x, z) facing `heading` (a mission's car waiting at the kerb) */
  async function placeCar(id, x, z, heading) {
    const def = CUSTOM_CARS.find((d) => d.id === id) || CUSTOM_CARS[0];
    await useCarModel(def);
    sports.x = x;
    sports.z = z;
    sports.heading = heading;
    sports.y = cm.getGroundHeight(x, z, 'car');
    sports.pitch = sports.roll = 0;
    placeSports();
    return def;
  }
  /** Out of the car at once, wherever it is (a mission taking over): it stops where it stands */
  function leaveCarNow() {
    if (cm.activeMode === 'jetski') api.jetskis?.dismount(true);
    if (cm.activeMode === 'cyclist') api.bicycles?.dismount(true); // (off the bicycle just the same)
    if (cm.activeMode !== 'car') return;
    car.speed = 0;
    car.vx = car.vz = 0;
    exitCar(true);
  }
  const summonSports = () => summon('clubbie');

  /** The car button: the next of the player's cars. In a car it's a swap on the spot (keeping the speed); on foot the
   *  next car is brought round beside the player. A car taken from the traffic goes back to the traffic. */
  let cycling = false;
  async function cycleCar(forceId = null) {
    if (cycling) return;
    cycling = true;
    try {
      const order = ['taxi', ...CUSTOM_CARS.filter((d) => !d.hidden || d.id === forceId).map((d) => d.id)];
      const current = riding === 'sports' ? sports.def.id : riding === 'taxi' ? 'taxi' : lastRide === 'sports' ? sports.def.id : 'taxi';
      const next = forceId && order.includes(forceId) ? forceId : order[(order.indexOf(current) + 1) % order.length];
      if (cm.activeMode !== 'car') { await summon(next); return; }
      const speed = car.speed;
      // what's being driven now gives way
      if (typeof riding === 'object' && riding) { trafficSystem.parkCar(riding); riding.parked = false; } // back into the traffic
      if (next === 'taxi') {
        if (sports.mesh) scene.remove(sports.mesh);
        sports.ready = false;
        if (taxiClone) { scene.remove(taxiClone); taxiClone = null; }
        riding = lastRide = 'taxi';
        car.drive = null;
        car.label = TAXI_LABEL;
        carMesh.visible = true;
      } else {
        const def = CUSTOM_CARS.find((d) => d.id === next);
        if (riding === 'taxi' && taxiClone) { scene.remove(taxiClone); taxiClone = null; }
        await useCarModel(def);
        riding = lastRide = 'sports';
        car.drive = def.drive;
        car.label = def.name;
        carMesh.visible = false;
      }
      car.speed = speed;
      const elMode = document.getElementById('hud-active-mode');
      if (elMode) elMode.textContent = car.label;
      missionSystem?.sub?.(car.label, 1.5);
    } finally {
      cycling = false;
    }
  }

  /** The vehicle window's car: brought round beside the player and boarded at once (in a car already: swapped on the spot) */
  async function pickCar(id) {
    if (missionSystem?.busy || document.body.classList.contains('in-room')) return false;
    if (!CUSTOM_CARS.some((d) => d.id === id)) return false;
    if (cm.activeMode === 'car') { await cycleCar(id); return true; }
    if (cm.activeMode !== 'person') return false;
    const p = person.position, h = person.heading;
    await placeCar(id, p.x + Math.cos(h) * 3.5, p.z - Math.sin(h) * 3.5, h);
    enterSports();
    return true;
  }

  // the nearest car to get into: [kind, target, distance to its driver's door]
  function nearestRide() {
    const p = person.position;
    let best = null;
    // (a car of the player's own, or one a job has left for them, wins over a passing car that is only a little
    // nearer: F beside Davo's car must not carjack whoever is driving by)
    const rank = (r) => r.dist + (r.kind === 'traffic' ? 3.5 : 0);
    const consider = (r) => { if (!best || rank(r) < rank(best)) best = r; };
    if (ownTaxiParked() && !taxiWreck) {
      const t = taxiClone || car;
      const h = taxiClone ? taxiClone.rotation.y : car.heading;
      const d = doorOf(t.position.x, t.position.z, h);
      if (taxiClone || riding === 'taxi' || lastRide === 'taxi') consider({ kind: 'taxi', door: d, dist: Math.hypot(d.x - p.x, d.z - p.z) });
    }
    if (sports.ready && !(riding === 'sports' && cm.activeMode === 'car')) {
      const d = doorOf(sports.x, sports.z, sports.heading);
      consider({ kind: 'sports', door: d, dist: Math.hypot(d.x - p.x, d.z - p.z) });
    }
    for (const s of shownCars) {
      if (!s.root?.parent) continue;
      const d = doorOf(s.x, s.z, s.heading);
      consider({ kind: 'shown', s, door: d, dist: Math.hypot(d.x - p.x, d.z - p.z) });
    }
    const bc = api.bicycles?.near(p.x, p.z); // (a bicycle standing by: js/bicycle.js)
    if (bc) consider({ kind: 'bicycle', bc, door: { x: bc.x, z: bc.z }, dist: bc.dist });
    const js = api.jetskis?.near(p.x, p.z); // (a jetski at its mooring, or alongside: js/jetski.js)
    if (js) consider({ kind: 'jetski', js, door: { x: js.x, z: js.z }, dist: js.dist });
    const bk = api.bikeSource?.near(p.x, p.z, WALK_REACH);
    if (bk) consider({ kind: 'bikie', bk, door: { x: bk.x, z: bk.z }, dist: Math.hypot(bk.x - p.x, bk.z - p.z) });
    for (const q of wanted?.allCars?.() || []) { // a police car standing still (its officers out, dead, or still in it)
      if (q.speed > 1.5 || q.leaving || missionSystem?.onJob) continue;
      const d = doorOf(q.position.x, q.position.z, q.heading), dist = Math.hypot(d.x - p.x, d.z - p.z);
      if (dist < WALK_REACH) consider({ kind: 'police', p: q, door: d, dist });
    }
    const v = trafficSystem.nearestCar(p.x, p.z, WALK_REACH + 3);
    if (v && !v.burnt) {
      const d = doorOf(v.x, v.z, v.yaw);
      consider({ kind: 'traffic', v, door: d, dist: Math.hypot(d.x - p.x, d.z - p.z) });
    }
    return best && best.dist < WALK_REACH ? best : null;
  }

  // A bikie's empty bike: taken at once (the bike is theirs, so it is a theft) and ridden as the player's Motorbike
  async function stealBike(bk) {
    if (!CUSTOM_CARS.some((d) => d.id === 'motorbike')) return;
    api.bikeSource.take(bk);
    wanted?.crime('theft', bk.x, bk.z);
    await placeCar('motorbike', bk.x, bk.z, bk.heading);
    enterSports();
  }
  // A police car: its pursuit car goes and the player's own cruiser (the same model) stands in its place, driven off at once.
  // The car he had out until then is left where it is (enterShown)
  async function takePoliceCar(p) {
    if (!p.active) return;
    const s = { def: CUSTOM_CARS.find((d) => d.id === 'police'), root: new THREE.Group(), x: p.position.x, z: p.position.z, y: p.position.y, heading: p.heading };
    await loadCarModel(s.def);
    if (sports.ready && sports.def.id === 'police' && riding !== 'sports') { sports.x = s.x; sports.z = s.z; sports.heading = s.heading; sports.y = s.y; placeSports(); window.__city?.police?.take(p); enterSports(); }
    else { shownCars.push(s); window.__city?.police?.take(p); await enterShown(s); }
    wanted?.alarm?.(2);
  }
  let approach = null; // walking to a car's door: { ride, t, way: points on the way there, slide: sliding over the bonnet }
  // A car's size for getting round it: { halfL, halfW, top: its bonnet's height, or null when it's too tall to slide over }
  function shapeOf(r) {
    const id = r.kind === 'sports' ? sports.def.id : r.kind === 'shown' ? r.s.def?.id || '' : r.kind === 'traffic' ? r.v.spKind || r.v.bodyType || '' : 'taxi';
    if (/bike|cycle|scooter/i.test(id)) return null; // (nothing to go round)
    if (/bus/i.test(id)) return { halfL: 6.1, halfW: 1.3, top: null };
    if (/boxTruck|fireTruck/i.test(id)) return { halfL: 3.7, halfW: 1.15, top: null };
    const halfL = (r.kind === 'traffic' && r.v.halfL) || (/van|ambulance|ute|pickup|strainger/i.test(id) ? 2.8 : 2.25);
    if (/van|ambulance/i.test(id)) return { halfL, halfW: 0.97, top: null };
    return { halfL, halfW: 0.93, top: /suv|pickup|ute|strainger|territorial|patrolSuv/i.test(id) ? 1.12 : 0.96 };
  }
  // The way to the driver's door from where the player stands. Beside the passenger's side: over the bonnet (a van, a truck or a
  // bus: round the nearer end). Off one end: round that corner. Points are { along, out }: metres forward of the car's middle, and
  // out on the driver's side
  function wayTo(r) {
    const sh = shapeOf(r);
    if (!sh) return [];
    const c = carPose(r), dx = person.position.x - c.x, dz = person.position.z - c.z;
    const along = dx * Math.sin(c.h) + dz * Math.cos(c.h), out = -dx * Math.cos(c.h) + dz * Math.sin(c.h);
    if (out > 0.3) return [];
    const end = (along >= 0 ? 1 : -1) * (sh.halfL + 0.8), far = { along: end, out: sh.halfW + 0.75 };
    if (Math.abs(along) > sh.halfL + 0.15) return [far];
    if (sh.top === null) return [{ along: end, out: -(sh.halfW + 0.65) }, far];
    return [{ along: sh.halfL * 0.55, out: -(sh.halfW + 0.5), slide: { from: -(sh.halfW + 0.5), to: sh.halfW + 0.55, top: sh.top } }];
  }
  const SLIDE_TIME = 0.8;
  // One frame of the slide: a hand on the bonnet, hips over it, down on the driver's side. true while it lasts
  function stepSlide(dt) {
    const s = approach.slide, c = carPose(approach.ride);
    s.t += dt;
    const k = Math.min(1, s.t / SLIDE_TIME), q = besideCar(c, s.along, lerp(s.from, s.to, k * 0.55 + smooth(k) * 0.45));
    const h = c.h - Math.PI / 2, y = person.position.y;
    person.position.x = q.x; person.position.z = q.z;
    person.heading = h; person.speed = 0; person.ghost = true; // (not pushed back out of the car's footprint meanwhile)
    if (k >= 1) { cast?.setPlayerPose(null); approach.slide = null; approach.t = 0; return false; }
    const lift = (s.top - 0.36) * Math.min(1, smooth(k / 0.3)) * (1 - smooth((k - 0.68) / 0.32));
    const hand = besideCar(c, s.along - 0.3, -0.15), w = Math.max(0, smooth(k / 0.2) * (1 - smooth((k - 0.45) / 0.25)));
    cast?.setPlayerPose({ x: q.x, y: y + lift, z: q.z, heading: h, anim: 'idle', fade: 0.12, mantle: { kind: 'vault', t: k }, reach: w > 0.02 ? [{ x: hand.x, y: y + s.top + 0.04, z: hand.z, w, left: false }] : null });
    return true;
  }
  function tryEnter() {
    if (approach?.slide) return; // (halfway over a bonnet)
    if (missionSystem?.busy || document.body.classList.contains('in-room')) return; // not during a cut scene or with a choice up, nor indoors
    // already getting in: F again skips the rest of a carjack once the driver is out (it's over, in the car)
    if (seq) { if (seq.jack && seq.t > JACK_STEPS.yank) seq.t = Math.max(seq.t, JACK_TIME); return; }
    const r = nearestRide();
    if (!r) return;
    if (r.kind === 'jetski') { api.jetskis.mount(r.js); return; }
    if (cm.water?.active) return; // (nothing else can be got into from the water)
    if (r.kind === 'bicycle') { api.bicycles.mount(r.bc.spot); return; }
    if (r.kind === 'bikie') { stealBike(r.bk); return; }
    if (r.kind === 'police') { if (!window.__city?.police?.isEmpty(r.p)) window.__city?.police?.dismount(r.p); r.p.park(); } // (whoever is in it gets out, and is not happy)
    if (r.kind === 'traffic') {
      // someone at the wheel (a car in the traffic, or one stopped for the player before): they brake and stop where
      // they are, and get dragged out
      const v = r.v;
      r.occupied = !!v.edge || !!v.hasDriver;
      if (r.occupied) {
        haltCar(v);
        cast?.preload([driverModel(v)]);
      }
    }
    // (always to the door first, however close: the sequence starts there)
    if (r.dist <= 0.7 && !(halted && halted.v === r.v)) return board(r);
    approach = { ride: r, t: 0, way: wayTo(r), slide: null };
  }
  function board(r) {
    approach = null;
    startSeq(r);
  }
  // at the end of the sequence: in, and driving
  function boardNow(r, s) {
    if (r.kind === 'taxi') enterOwnTaxi();
    else if (r.kind === 'sports') enterSports();
    else if (r.kind === 'shown') enterShown(r.s);
    else if (r.kind === 'police') takePoliceCar(r.p);
    else enterTrafficCar(r.v, { dragged: s.jack });
  }
  /** A car in the traffic out of it, coming to a stop where it is (it stays there as a parked car until taken) */
  function haltCar(v) {
    if (!v.edge) return;
    const s = Math.max(0, v.speed || 0);
    trafficSystem.takeCar(v); // (off its lane)
    trafficSystem.parkCar(v); // (left standing: the traffic draws it where it is)
    v.hasDriver = true;
    halted = s > 0.05 ? { v, s } : null;
  }
  /** Who drives car v (a model the game's crowd and cast use already): a police officer in a police car */
  function driverModel(v) {
    const act = cast?.active;
    if (!act) return null;
    if (v.isPolice && act.police?.length) return act.police[0];
    const i = Math.max(0, trafficSystem.cars.indexOf(v));
    const pool = i % 3 === 1 && act.female?.length ? act.female : act.male?.length ? act.male : null;
    return pool ? pool[i % pool.length] : 'Male_Adult_01';
  }
  // The car being got into, where it stands: { x, z, h }
  function carPose(r) {
    if (r.kind === 'taxi') return taxiClone ? { x: taxiClone.position.x, z: taxiClone.position.z, h: taxiClone.rotation.y } : { x: car.position.x, z: car.position.z, h: car.heading };
    if (r.kind === 'sports') return { x: sports.x, z: sports.z, h: sports.heading };
    if (r.kind === 'shown') return { x: r.s.x, z: r.s.z, h: r.s.heading };
    if (r.kind === 'police') return { x: r.p.position.x, z: r.p.position.z, h: r.p.heading };
    return { x: r.v.x, z: r.v.z, h: r.v.yaw };
  }
  function startSeq(r) {
    stepOut = null;
    const jack = r.kind === 'traffic' && !!r.occupied;
    seq = { r, t: 0, c: carPose(r), jack, total: jack ? JACK_TIME : BOARD_TIME, steps: jack ? JACK_STEPS : BOARD_STEPS, y0: person.position.y,
      x0: person.position.x, z0: person.position.z, h0: person.heading, px: person.position.x, pz: person.position.z, reported: false };
    sounds.door(true, jack ? JACK_STEPS.door * 0.7 : BOARD_STEPS.turn); sounds.door(false, seq.total * 0.96);
  }
  function endSeq() {
    seq = null;
    cast?.setPlayerPose(null);
  }
  // The crime, once, as the door comes open (a car in the traffic): the driver is dragged out at the same moment
  function reportTheft(s) {
    if (s.reported || s.r.kind !== 'traffic') return;
    s.reported = true;
    const v = s.r.v;
    if (!missionSystem?.onJob) voices?.event('carjack', v); // (no police chatter on a job)
    wanted?.crime(s.jack ? 'carjack' : 'theft', v.x, v.z);
    if (s.jack) {
      jacked = carjack.spawnVictim(v, s.c, { key: 'carjack:player' });
      trafficSystem.scarePeds(v.x, v.z, 18, 6);
    }
  }
  // One frame of getting in. The player is drawn by the sequence (cast.setPlayerPose) and held where it puts them;
  // the movement keys do nothing meanwhile, and at the end of the timer they're in the car
  function stepSeq(dt) {
    const s = seq, c = s.c, T = s.steps;
    s.t += dt;
    const t = s.t;
    if (s.jack) {
      // a carjack (js/carjack.js): the door hauled open, both hands on the driver, a yank, the door shut, in
      if (t >= JACK_STEPS.door) reportTheft(s);
      const p = jackPose(t, c, { x0: s.x0, z0: s.z0, h0: s.h0, y: person.position.y, victim: jacked?.at || null, jack: true });
      if (p.done) {
        const r = s.r;
        reportTheft(s);
        endSeq();
        boardNow(r, s);
        return;
      }
      const stand = besideCar(c, -0.3, 1.45);
      person.position.x = s.px = p.inside ? stand.x : p.x;
      person.position.z = s.pz = p.inside ? stand.z : p.z;
      person.heading = p.heading;
      person.speed = 0;
      cast?.setPlayerPose({ x: p.x, y: person.position.y, z: p.z, heading: p.heading, anim: p.anim, timeScale: p.timeScale, reach: p.reach });
      return;
    }
    const face = c.h + Math.PI / 2; // facing the car's side
    const stand = besideCar(c, -0.3, 1.45), seat = besideCar(c, 0.05, 0.38);
    const handle = besideCar(c, -0.2, 0.95), open = besideCar(c, 0.25, 1.35); // (the door hinges at its front edge)
    const handY = person.position.y + 0.95;
    let x = stand.x, z = stand.z, heading = face, anim = 'idle', timeScale = 1, reach = null, inside = false;
    if (t < T.turn) {
      // round to the door, turning to face the car
      const k = smooth(t / T.turn), dh = wrapAngle(face - s.h0);
      x = lerp(s.x0, stand.x, k);
      z = lerp(s.z0, stand.z, k);
      heading = lerpAngle(s.h0, face, k);
      if (Math.abs(dh) > 0.6) anim = dh > 0 ? 'turn_left' : 'turn_right';
    } else if (t < T.pull) {
      // the right hand to the handle, then the door pulled open (out and towards the front)
      const k = (t - T.turn) / (T.pull - T.turn), kk = smooth((k - 0.5) / 0.5);
      reach = { x: lerp(handle.x, open.x, kk), y: handY, z: lerp(handle.z, open.z, kk), w: Math.min(1, k / 0.45) };
      if (k > 0.6) reportTheft(s);
    } else if (s.jack && t < T.back) {
      // a step back along the car while the driver is hauled out past, a hand on them, and back to the door
      reportTheft(s);
      const aside = besideCar(c, -1.0, 1.55);
      const first = t < T.aside, k = first ? smooth((t - T.pull) / (T.aside - T.pull)) : smooth((t - T.aside) / (T.back - T.aside));
      x = first ? lerp(stand.x, aside.x, k) : lerp(aside.x, stand.x, k);
      z = first ? lerp(stand.z, aside.z, k) : lerp(aside.z, stand.z, k);
      anim = first ? 'strafe_left' : 'strafe_right';
      timeScale = 1.2;
      if (jacked && jacked.at) reach = { x: jacked.at.x, y: person.position.y + 1.15, z: jacked.at.z, w: first ? 1 : 1 - k };
    } else if (t < T.sink) {
      // in: into the seat, turning to face the front, sitting down; the door let go of
      reportTheft(s);
      const t0 = s.jack ? T.back : T.pull, k = smooth((t - t0) / (T.sink - t0));
      const km = smooth(((t - t0) / (T.sink - t0) - 0.35) / 0.65); // (down into the sitting pose beside the door first, then across: never standing in the body)
      x = lerp(stand.x, seat.x, km);
      z = lerp(stand.z, seat.z, km);
      heading = lerpAngle(face, c.h, k);
      anim = 'sit';
      inside = true;
      if (!s.jack) reach = { x: open.x, y: handY, z: open.z, w: 1 - Math.min(1, k * 2.5) };
    } else {
      const r = s.r;
      reportTheft(s);
      endSeq();
      boardNow(r, s);
      return;
    }
    // the player's own position stays outside the car (the camera follows it; nothing pushes it out of the body)
    const px = inside ? stand.x : x, pz = inside ? stand.z : z;
    person.position.x = s.px = px;
    person.position.z = s.pz = pz;
    person.heading = heading;
    person.speed = 0;
    cast?.setPlayerPose({ x, y: person.position.y, z, heading, anim, timeScale, reach });
  }

  // The carjack's victims and NPC carjackers (js/carjack.js), stepped from the frame loop
  carjack = createCarjack({
    cast, trafficSystem,
    groundY: (x, z) => cm.getGroundHeight(x, z, 'person'),
    pickModel: driverModel,
    pickThief: (not) => { const act = cast?.active; const pool = [...(act?.male || []), ...(act?.female || [])].filter((m) => m !== not); return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null; },
    playerPos: () => (cm.getActiveEntity?.()?.position || person.position),
    // (no NPC jacks on a job, in a cut scene or a room, or while the player is getting into a car)
    blocked: () => !!(missionSystem?.onJob || missionSystem?.busy || document.body.classList.contains('in-room') || document.body.classList.contains('cinematic') || seq || approach || halted),
    reserved: (v) => (approach?.ride?.v === v) || (seq?.r?.v === v) || (halted?.v === v) || riding === v
  });

  // ------------------------------------------------------------------------------------------------------------------
  // Guns
  // ------------------------------------------------------------------------------------------------------------------
  let armed = true;
  let wi = 0;
  const ammo = WEAPONS.map((w) => w.mag);
  // Spread bloom (weapons.js `bloom`, `aimMod`): `bloom` is the extra spread (radians) built up by shots in a row; it fades
  // back to 0 in BLOOM_FADE s once the player has stopped firing for 1.5 shots' time. Headshots: a player's bullet through
  // a hostile's head does HEADSHOT_MULT x (GASShooter's GSDamageExecutionCalc). Both after tranek/GASShooter (MIT).
  const BLOOM_FADE = 0.4; // (a head hit kills outright: see the 'gunman' hit)
  let bloom = 0, headshots = 0, headshotT = 0;
  let lastShot = null, hitMarkT = 0, cooldown = 0, reloading = 0, triggerHeld = false, raisedT = 0;
  let lastFireT = -9, queued = false, firedNow = false, assistCone = 0, lookDone = false; // (aim assist: never with a mouse, gentle on touch)
  const canvasEl = renderer.domElement;
  const body = document.body.classList;
  const SOFT_AIM = 3; // seconds the view stays over the shoulder after a shot with J or FIRE, or a finger's drag
  let touchDrag = null;
  // the player may look and shoot: on foot, nothing else going on (a cut scene, a choice, a menu, getting into a car)
  const freeOnFoot = () => cm.activeMode === 'person' && !seq && !dying && !stepOut && !missionSystem?.busy && !streetTalk?.active &&
    !body.contains('cutscene') && !body.contains('cinematic') && (!body.contains('in-room') || body.contains('in-pub'));
  const menuUp = () => body.contains('vehicle-picker-open') || !!document.querySelector('.popover:popover-open, .fullmap-modal:not(.hidden), .sh-panel:not([hidden])');
  const looking = () => freeOnFoot() && (cameraSystem.activePresetId === 'chase' || cameraSystem.activePresetId === 'pov');
  const gun = createGunAim({
    canvas: canvasEl, cameraSystem,
    onFoot: () => looking(),
    canCapture: () => !menuUp(),
    onTrigger: (on) => { if (on) { assistCone = 0; pull(); } else triggerHeld = false; },
    onZoom: () => bang('click')
  });
  cm.look = gun.view;
  const viewmodel = createViewmodel({ scene, camera: cameraSystem.camera });
  // the walls behind the view (js/cameras.js updateLook): how far along the ray the first one is
  cameraSystem.wallRay = (ox, oy, oz, dx, dy, dz, len) => {
    let best = len;
    for (const c of cm.nearColliders(ox + dx * len * 0.5, oz + dz * len * 0.5, len)) { const t = rayCollider(c, ox, oy, oz, dx, dy, dz, 0, best); if (t !== null) best = Math.max(0, t); }
    return best;
  };
  // on touch screens, a button that puts the sights up and down
  const elAim = document.createElement('button');
  elAim.className = 'gp-aim';
  elAim.type = 'button';
  elAim.textContent = 'AIM';
  document.body.append(elAim);
  elAim.addEventListener('pointerdown', (e) => { e.preventDefault(); gun.held.button = !gun.held.button; assistCone = 0.06; gun.nudge(SOFT_AIM); });

  // tracers and muzzle flashes, pooled
  // (a tracer is a short bright streak that flies from the muzzle to where the shot lands)
  const tracerMat = new THREE.LineBasicNodeMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const TRACER_SPEED = 420, TRACER_LEN = 7;
  const tracers = Array.from({ length: 20 }, () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    const l = new THREE.LineSegments(g, tracerMat);
    l.frustumCulled = false;
    l.visible = false;
    Object.assign(l.userData, { a: new THREE.Vector3(), d: new THREE.Vector3(), len: 0, s: 0 });
    scene.add(l);
    return l;
  });
  function drawTracer(tr) {
    const u = tr.userData, pos = tr.geometry.attributes.position, s0 = Math.max(0, u.s - TRACER_LEN), s1 = Math.min(u.len, u.s);
    pos.setXYZ(0, u.a.x + u.d.x * s0, u.a.y + u.d.y * s0, u.a.z + u.d.z * s0);
    pos.setXYZ(1, u.a.x + u.d.x * s1, u.a.y + u.d.y * s1, u.a.z + u.d.z * s1);
    pos.needsUpdate = true;
  }
  let tracerNext = 0;
  // the muzzle flash: a jagged star, turned a new way every shot
  const flashTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.translate(64, 64);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 62);
    glow.addColorStop(0, 'rgba(255,240,190,1)'); glow.addColorStop(0.18, 'rgba(255,205,110,.8)'); glow.addColorStop(0.5, 'rgba(255,130,40,.2)'); glow.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = glow; g.fillRect(-64, -64, 128, 128);
    for (let i = 0; i < 7; i++) {
      g.rotate((Math.PI * 2) / 7);
      const L = i % 2 ? 40 : 60, sp = g.createLinearGradient(0, 0, L, 0);
      sp.addColorStop(0, 'rgba(255,250,225,1)'); sp.addColorStop(1, 'rgba(255,170,60,0)');
      g.fillStyle = sp; g.beginPath(); g.moveTo(0, -7); g.lineTo(L, 0); g.lineTo(0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const flashes = Array.from({ length: 6 }, () => {
    const m = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.visible = false;
    m.userData.t = 0;
    scene.add(m);
    return m;
  });
  let flashNext = 0;
  const sparkMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const sparks = Array.from({ length: 10 }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), sparkMat);
    m.visible = false;
    m.userData.t = 0;
    scene.add(m);
    return m;
  });
  let sparkNext = 0;

  // gunshots: recorded (sound: [recording, loudness, pitch]), or synthesised with Web Audio (a filtered noise burst and a thump)
  const SHOTS = { pistol: ['pistol', 0.5, 1], uzi: ['pistol', 0.42, 1.18], m4: ['m4', 0.5, 1], shotgun: ['shotgun', 0.62, 1], sniper: ['sniper', 0.75, 1] };
  let audio = null, burst = null;
  let boomT = -9;
  // a short slap off the buildings under the gunfire (js/story/heat.js): dry, plus one damped delay feeding back a little
  let echoOn = false, echoIn = null;
  function outlet() {
    if (!echoOn) return audio.destination;
    if (!echoIn) {
      echoIn = audio.createGain();
      const d = audio.createDelay(0.5), fb = audio.createGain(), lp = audio.createBiquadFilter(), wet = audio.createGain();
      d.delayTime.value = 0.15; fb.gain.value = 0.28; lp.type = 'lowpass'; lp.frequency.value = 2400; wet.gain.value = 0.45;
      echoIn.connect(audio.destination); echoIn.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); wet.connect(audio.destination);
    }
    return echoIn;
  }
  function bang(kind, dist = 0, k = 1) {
    try {
      audio = sharedAudioContext(); // (the game's one context; null until the first gesture)
      if (!audio) return;
      const t = audio.currentTime;
      const att = 1 / (1 + dist / 25);
      // a burst of noise through a filter, fading out
      const noise = (len, freq, gain, power, type = 'lowpass', at = 0) => {
        const buf = audio.createBuffer(1, Math.floor(audio.sampleRate * len), audio.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, power);
        const src = audio.createBufferSource();
        src.buffer = buf;
        const filter = audio.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = freq;
        const g = audio.createGain();
        g.gain.setValueAtTime(gain, t);
        src.connect(filter).connect(g).connect(outlet());
        src.start(t + at);
      };
      // a falling tone (the thump of the shot)
      const thump = (f0, f1, len, gain, at = 0, wave = 'sine') => {
        const osc = audio.createOscillator();
        const og = audio.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(f0, t + at);
        osc.frequency.exponentialRampToValueAtTime(f1, t + at + len);
        og.gain.setValueAtTime(gain, t + at);
        og.gain.exponentialRampToValueAtTime(0.001, t + at + len + 0.03);
        osc.connect(og).connect(outlet());
        osc.start(t + at);
        osc.stop(t + at + len + 0.05);
      };
      const far = 1 + dist / 60;
      // recorded guns (js/real-sounds.js), duller and quieter with distance; the synthesised ones below play if they aren't loaded
      const out = outlet(), dull = dist > 12 ? Math.max(700, 14000 / (1 + dist / 18)) : 0, vary = 0.97 + Math.random() * 0.06;
      if (kind === 'carland') { playReal(audio, out, 'crash', { gain: 0.55 * k * att, rate: 0.72 + Math.random() * 0.12, lowpass: dull || 5200 }); thump(95, 34, 0.22, 0.45 * k * att); return; } // (a wreck comes down on the road)
      if (kind === 'boom') {
        if (t - boomT < (LIGHT_AUDIO ? 0.3 : 0.12)) return; // (a street going up at once is one bang, not ten)
        boomT = t;
        if (!LIGHT_AUDIO) { // the rumble rolling away down the street, and glass coming down
          noise(2.4, 190, 0.75 * Math.max(0.15, att), 1.8);
          if (dist < 45) noise(0.9, 5200, 0.09 * att, 1.4, 'highpass', 0.45);
        }
      }
      if (kind === 'boom') { if (playReal(audio, out, 'boom', { gain: 0.85 * Math.max(0.25, Math.min(1, att * 1.4)), rate: 0.9 + Math.random() * 0.15, lowpass: dull })) { thump(70, 24, 0.7, 0.5 * Math.max(0.25, att * 1.4)); return; } }
      else if (kind === 'draw') { if (playReal(audio, out, 'cock', { gain: 0.2 })) return; }
      else if (kind === 'reload') { if (playReal(audio, out, 'reload', { gain: 0.28 })) { playReal(audio, out, 'reload', { gain: 0.3, at: dist * 0.5 }); playReal(audio, out, 'cock', { gain: 0.26, at: Math.max(0.3, dist * 0.8) }); return; } }
      else if (SHOTS[kind] || kind === undefined || kind === 'pistol') {
        const [name, gain, rate] = SHOTS[kind] || SHOTS.pistol;
        const shot = playReal(audio, out, dist > 70 ? 'shot-far' : name, { gain: gain * att, rate: rate * vary, lowpass: dull });
        if (shot) {
          // (held fire: each shot cuts the tail of the one before, so they don't pile up into a roar)
          if (!dist && (kind === 'm4' || kind === 'uzi')) { burst?.gain.gain.setTargetAtTime(0, t + 0.01, 0.05); burst = shot; }
          return;
        }
      }
      switch (kind) {
        case 'draw': // a metal click-clack
          thump(1900, 900, 0.025, 0.12, 0, 'square');
          thump(1300, 600, 0.03, 0.1, 0.07, 'square');
          return;
        case 'click': // a dry trigger, a scope's ring
          thump(2300, 1500, 0.015, 0.1, 0, 'square');
          return;
        case 'reload': // the magazine out, in, and the slide
          thump(700, 300, 0.05, 0.12, 0, 'square');
          thump(900, 380, 0.05, 0.14, dist * 0.55, 'square');
          thump(1800, 800, 0.03, 0.12, dist * 0.82, 'square');
          thump(1300, 500, 0.04, 0.12, dist * 0.88, 'square');
          return;
        case 'hit':
          thump(1500, 1100, 0.03, 0.09, 0, 'triangle');
          return;
        case 'headshot':
          thump(2700, 2200, 0.16, 0.14, 0, 'triangle');
          thump(4100, 3600, 0.1, 0.05, 0, 'sine');
          return;
        case 'dart': // gas, and the thwip of it leaving
          noise(0.13, 1500, 0.5 * att, 2.2, 'bandpass');
          thump(520, 150, 0.07, 0.3 * att, 0, 'triangle');
          if (!dist) { thump(1200, 500, 0.04, 0.09, 0.42, 'square'); thump(1500, 700, 0.03, 0.09, 0.56, 'square'); }
          return;
        case 'sniper':
          noise(0.06, 2600, 0.7 * att, 1.5, 'highpass');
          noise(1.1, 1500 / far, 0.95 * att, 3);
          thump(110, 32, 0.28, 0.8 * att);
          if (!dist) { thump(1400, 600, 0.04, 0.1, 0.5, 'square'); thump(900, 1500, 0.05, 0.08, 0.68, 'square'); thump(1500, 500, 0.04, 0.1, 0.92, 'square'); } // (the bolt)
          return;
        case 'hurt':
          thump(150, 55, 0.14, 0.4);
          noise(0.1, 700, 0.25, 2);
          return;
        case 'glass':
          noise(0.18, 6000, 0.3 * att, 2, 'highpass');
          thump(3200, 2100, 0.09, 0.07 * att, 0.02, 'triangle');
          return;
        case 'tyre':
          noise(0.09, 1400, 0.9 * att, 1.6);
          noise(0.7, 3200, 0.22 * att, 1.4, 'highpass', 0.06);
          return;
        case 'horn': // (the driver is slumped on it)
          for (const f of [392, 494]) {
            const o = audio.createOscillator(), g = audio.createGain();
            o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.09 * att, t); g.gain.setValueAtTime(0.09 * att, t + 3); g.gain.linearRampToValueAtTime(0.0001, t + 3.2);
            o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 3.25);
          }
          return;
        case 'tram': // (the gong, again and again)
          for (let i = 0; i < 6; i++) for (const [f, v] of [[1180, 0.2], [1770, 0.09]]) thump(f, f * 0.98, 0.3, v * att, i * 0.42, 'triangle');
          return;
        case 'punch':
          noise(0.08, 900, 0.35, 2.5);
          thump(120, 55, 0.09, 0.4);
          return;
        case 'boom':
          noise(1.3, 520 / far, 1.0 * Math.max(0.25, att * 1.4), 1.6);
          thump(70, 24, 0.7, 0.9 * Math.max(0.25, att * 1.4));
          return;
        case 'rocket':
          noise(0.7, 900, 0.5, 1.2, 'bandpass');
          thump(90, 40, 0.3, 0.5);
          return;
        case 'm4':
          noise(0.03, 2500, 0.45 * att, 1.5, 'highpass');
          noise(0.3, 2600 / far, 0.6 * att, 4);
          thump(130, 45, 0.11, 0.5 * att);
          return;
        case 'shotgun':
          noise(0.5, 2400 / far, 0.9 * att, 2.2);
          thump(90, 40, 0.12, 0.5 * att);
          return;
        case 'uzi':
          noise(0.025, 3000, 0.35 * att, 1.5, 'highpass');
          noise(0.16, 3000 / far, 0.5 * att, 3.5);
          thump(140, 40, 0.12, 0.5 * att);
          return;
        default: // pistol
          noise(0.035, 2600, 0.45 * att, 1.5, 'highpass');
          noise(0.32, 2800 / far, 0.55 * att, 4);
          thump(140, 40, 0.12, 0.5 * att);
      }
    } catch { /* no audio */ }
  }

  // Where a shot from (ox, oy, oz) along the unit vector (dx, dy, dz) stops: the first person, car, wall or the ground
  // within range, in 3D (so a shot can pass over a head or a car roof, or go into the road). Starts `s0` m along.
  // `solid`: walls, cars and the ground only (the hostiles' line-of-sight checks and their shots, js/combat.js).
  // Exact tests, not steps along the ray:
  // - people: three capsules on their current spot (legs, torso, head), see BODY
  // - cars: a box their own length, width and height, turned with them
  // - buildings: their footprint (box or polygon) between floor and roof
  // - the ground: sampled every 0.5 m, then refined
  // The nearest hit wins, and a shot hits one thing.
  function trace(ox, oy, oz, dx, dy, dz, range, s0 = 0.3, solid = false) {
    let best = range, hit = null;
    // buildings: the colliders along the ray (gathered in 40 m stretches)
    const seen = new Set();
    for (let s = s0; s < best + 20; s += 40) {
      const m = s + 20;
      for (const c of cm.nearColliders(ox + dx * m, oz + dz * m, 22)) seen.add(c);
    }
    for (const c of seen) {
      const t = rayCollider(c, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'wall' }; }
    }
    // people and cars (a quick reject first: how far they stand from the ray's line on the map)
    const hl2 = Math.hypot(dx, dz), hx = hl2 > 1e-4 ? dx / hl2 : 0, hz = hl2 > 1e-4 ? dz / hl2 : 0;
    const near = (x, z, r) => {
      const vx = x - ox, vz = z - oz;
      if (hl2 <= 1e-4) return vx * vx + vz * vz < r * r;
      const a = vx * hx + vz * hz;
      return a > s0 * hl2 - r && a < best * hl2 + r && Math.abs(vx * hz - vz * hx) < r;
    };
    if (!solid) {
      for (const p of trafficSystem.peds) {
        if (!p.placed || p.dead || !near(p.x, p.z, 0.6)) continue;
        const b = rayBody(p.x, cm.getGroundHeight(p.x, p.z, 'person') ?? 0, p.z, ox, oy, oz, dx, dy, dz, s0, best);
        if (b) { best = b.t; hit = { kind: 'ped', p, part: b.part }; }
      }
      for (const g of combat.list) {
        if (g.dead || !near(g.x, g.z, 0.6)) continue;
        const b = rayBody(g.x, g.y, g.z, ox, oy, oz, dx, dy, dz, s0, best);
        if (b) { best = b.t; hit = { kind: 'gunman', g, part: b.part }; }
      }
      // people who belong to a place (js/shootables.js): the pub, the beach, the laneways, the airport
      for (const src of peopleSources) src.each((o, x, y, z, low = 0) => {
        if (!near(x, z, 0.7)) return;
        const b = rayBody(x, y - low, z, ox, oy, oz, dx, dy, dz, s0, best);
        if (b) { best = b.t; hit = { kind: 'local', src, o, part: b.part }; }
      });
      // the kangaroo on the loose (js/zoo-escape.js)
      const beast = missionSystem?.beast?.rayHit({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, best);
      if (beast && beast.t > s0 && beast.t < best) { best = beast.t; hit = { kind: 'beast' }; }
      // friends in the same room (js/multiplayer.js), on foot
      for (const f of api.friends?.() || []) {
        if (!near(f.sx, f.sz, 0.6)) continue;
        const b = rayBody(f.sx, f.sy, f.sz, ox, oy, oz, dx, dy, dz, s0, best);
        if (b) { best = b.t; hit = { kind: 'player', f, part: b.part }; }
      }
    }
    for (const v of trafficSystem.cars) {
      if (v.driven || !(v.edge || v.parked)) continue;
      const hl = v.halfL ?? 2.2, hw = (v.halfWidth ?? 0.9) + 0.05;
      if (!near(v.x, v.z, hl + hw)) continue;
      const t = rayCar(v, cm.getGroundHeight(v.x, v.z, 'person') ?? 0, hl, hw, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'car', v }; }
    }
    // the buses, and the trams (js/trams.js)
    const big = { x: 0, z: 0, yaw: 0, bodyType: 'bus' };
    for (const v of trafficSystem.buses || []) {
      if (!(v.edge || v.parked) || !near(v.x, v.z, 7)) continue;
      big.x = v.x; big.z = v.z; big.yaw = v.yaw + (v.yawOffset || 0);
      const t = rayCar(big, cm.getGroundHeight(v.x, v.z, 'person') ?? 0, 5.72, 1.3, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'bus', v }; }
    }
    big.bodyType = 'tram';
    for (const f of window.__city?.trams?.footprints?.(ox, oz, range + 20) || []) { // (a box a section: they bend)
      if (!near(f.x, f.z, f.halfL + f.halfW)) continue;
      big.x = f.x; big.z = f.z; big.yaw = f.yaw;
      const t = rayCar(big, f.key.y, f.halfL, f.halfW + 0.03, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'tram', v: f.tram, part: f.key }; }
    }
    const pseudo = { x: 0, z: 0, yaw: 0, bodyType: 'sedan' };
    // the freeways' cars (js/traffic.js createHighwayTraffic)
    for (const v of highwayTraffic?.cars || []) {
      const hl = (v.len || 4.6) / 2;
      if (!v.placed || !near(v.x, v.z, hl + 1)) continue;
      pseudo.x = v.x; pseudo.z = v.z; pseudo.yaw = v.yaw;
      const t = rayCar(pseudo, v.y, hl, 0.95, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'hwy', v }; }
    }
    // the police helicopter (js/police-heli.js)
    if (!solid) {
      const ht = window.__city?.policeHeli?.rayHit(ox, oy, oz, dx, dy, dz, best);
      if (ht != null && ht > s0) { best = ht; hit = { kind: 'heli' }; }
    }
    // the police pursuit cars and the player's parked car (the traffic's cars are above)
    for (const q of [...(wanted ? wanted.allCars() : []), ...(missionSystem?.pursuitCars?.() || [])]) {
      if (!q.active || !q.root || !q.root.visible || !near(q.position.x, q.position.z, 3.5)) continue;
      pseudo.x = q.position.x; pseudo.z = q.position.z; pseudo.yaw = q.heading; pseudo.bodyType = q.cover ? 'cover' : 'sedan'; // (a car used as cover: fired over)
      const t = rayCar(pseudo, q.position.y, 2.35, 1.0, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'pcar', p: q }; }
    }
    const sb = api.sportsBox();
    if (sb && near(sb.x, sb.z, 3.5)) {
      pseudo.x = sb.x; pseudo.z = sb.z; pseudo.yaw = sb.yaw;
      pseudo.bodyType = 'sedan';
      const t = rayCar(pseudo, cm.getGroundHeight(sb.x, sb.z, 'person') ?? 0, sb.halfL, sb.halfW, ox, oy, oz, dx, dy, dz, s0, best);
      if (t !== null) { best = t; hit = { kind: 'owncar', sb }; }
    }
    // the ground, up to the nearest hit so far
    let prev = s0;
    for (let s = s0; s <= best + 1e-6; s += 0.5) {
      const t = Math.min(s, best);
      const px = ox + dx * t, pz = oz + dz * t;
      if (oy + dy * t < (cm.getGroundHeight(px, pz, 'person') ?? 0)) {
        let lo = prev, hi = t;
        for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (oy + dy * mid < (cm.getGroundHeight(ox + dx * mid, oz + dz * mid, 'person') ?? 0)) hi = mid; else lo = mid; }
        best = hi; hit = { kind: 'ground' };
        break;
      }
      prev = t;
      if (t >= best) break;
    }
    const x = ox + dx * best, y = oy + dy * best, z = oz + dz * best;
    if (!hit) return { kind: 'none', x, y, z, dist: best };
    if (hit.kind === 'ground') return { kind: 'ground', x, y: cm.getGroundHeight(x, z, 'person') ?? y, z, dist: best };
    return Object.assign(hit, { x, y, z, dx, dy, dz, dist: best });
  }
  // A person's hit shape, above their feet (m): the legs, the torso and the head as upright capsules [bottom, top, radius],
  // sized to the cast's figures (about 1.75 m tall, 0.5 m across the shoulders)
  const BODY = [['legs', 0.1, 0.84, 0.17], ['torso', 0.92, 1.38, 0.23], ['head', 1.54, 1.7, 0.12]];
  function rayBody(x, y, z, ox, oy, oz, dx, dy, dz, t0, t1) {
    let out = null;
    for (const [part, a, b, r] of BODY) {
      const t = rayCapsule(ox - x, oy - (y + a), oz - z, dx, dy, dz, b - a, r);
      if (t !== null && t >= t0 && t < t1) { t1 = t; out = { t, part }; }
    }
    return out;
  }
  // A ray from o (relative to the capsule's bottom point) against an upright capsule of length L and radius r: the
  // distance to where it enters, or null
  function rayCapsule(ox, oy, oz, dx, dy, dz, L, r) {
    let best = null;
    const a = dx * dx + dz * dz;
    if (a > 1e-9) {
      const b = ox * dx + oz * dz, c = ox * ox + oz * oz - r * r, h = b * b - a * c;
      if (h < 0) return null; // misses the infinite upright cylinder, so the caps too
      const t = (-b - Math.sqrt(h)) / a, y = oy + dy * t;
      if (y >= 0 && y <= L) return t;
    }
    for (const cy of [0, L]) { // the end caps (spheres)
      const qx = ox, qy = oy - cy, qz = oz;
      const b = qx * dx + qy * dy + qz * dz, c = qx * qx + qy * qy + qz * qz - r * r, h = b * b - c;
      if (h < 0) continue;
      const t = -b - Math.sqrt(h);
      if (best === null || t < best) best = t;
    }
    return best;
  }
  // a ray through the slab lo..hi along one axis: narrows [t0, t1], or returns false when it misses
  function slab(o, d, lo, hi, r) {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / d, b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    if (a > r[0]) r[0] = a;
    if (b < r[1]) r[1] = b;
    return r[0] <= r[1];
  }
  const _sr = [0, 0];
  // the ray against a car: a box turned with it, from just over the road to its roof
  const CAR_TOP = { cover: 1.2, bus: 3.25, tram: 3.6, taxi: 1.5, sedan: 1.45, suv: 1.72, minivan: 1.75, pickup: 1.85, van: 2.1 };
  function rayCar(v, fy, hl, hw, ox, oy, oz, dx, dy, dz, t0, t1) {
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = ox - v.x, rz = oz - v.z;
    const oa = rx * fx + rz * fz, oc = rx * fz - rz * fx, da = dx * fx + dz * fz, dc = dx * fz - dz * fx;
    _sr[0] = t0; _sr[1] = t1;
    if (!slab(oa, da, -hl, hl, _sr) || !slab(oc, dc, -hw, hw, _sr) || !slab(oy, dy, fy + 0.15, fy + (CAR_TOP[String(v.bodyType).replace(/^rcc/, '')] ?? 1.55), _sr)) return null;
    return _sr[0] < t1 ? _sr[0] : null;
  }
  // the ray against a building: its box between floor and roof, then (a polygon footprint) the first point in the polygon
  function rayCollider(c, ox, oy, oz, dx, dy, dz, t0, t1) {
    _sr[0] = t0; _sr[1] = t1;
    if (!slab(ox, dx, c.minX, c.maxX, _sr) || !slab(oz, dz, c.minZ, c.maxZ, _sr) || !slab(oy, dy, c.minY ?? 0, c.maxY ?? Infinity, _sr)) return null;
    const a = _sr[0], b = _sr[1];
    if (a >= t1) return null;
    if (!c.polygon) return a;
    if (insidePoly(c.polygon.outer, ox + dx * a, oz + dz * a)) return a;
    // the nearest crossing of the footprint's edge within [a, b]
    const poly = c.polygon.outer;
    let best = null;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const p = poly[j], q = poly[i];
      const ex = q.x - p.x, ez = q.z - p.z, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue;
      const wx = p.x - ox, wz = p.z - oz;
      const t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
      if (u >= 0 && u <= 1 && t >= a && t <= b && (best === null || t < best)) best = t;
    }
    return best;
  }
  function insidePoly(poly, x, z) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }

  // ---- The crosshair and the aim: one source for the crosshair drawn, the shot, the arms and the facing ----
  const _co = new THREE.Vector3(), _cd = new THREE.Vector3(), _cn = { x: 0, y: 1 - 2 * CROSS_Y };
  // Where the crosshair is (the middle of the window), in the canvas's normalised device coordinates
  function crossNDC() {
    const r = canvasEl.getBoundingClientRect();
    const cx = window.innerWidth / 2, cy = window.innerHeight * CROSS_Y;
    if (r.width > 0 && r.height > 0) { _cn.x = ((cx - r.left) / r.width) * 2 - 1; _cn.y = 1 - ((cy - r.top) / r.height) * 2; }
    return _cn;
  }
  // The crosshair's ray, into o (origin) and d (unit direction): from the camera as last drawn, with that frame's matrices, so
  // what the player saw under the crosshair is what they hit
  function crosshairRay(o, d) {
    const cam = cameraSystem.camera;
    cam.updateMatrixWorld();
    cam.getWorldPosition(o);
    const n = crossNDC();
    d.set(n.x, n.y, 0.5).unproject(cam).sub(o).normalize();
  }
  // Aim assist (touch only): the person, within assistCone of the crosshair's ray as seen from the camera, whose chest the
  // camera can see (the ray to it meets them first). The aim goes to their chest; the camera itself never moves.
  function assistTarget(o, d, from, range) {
    let best = null, bestA = assistCone;
    const consider = (obj, x, y, z, kind) => {
      const vx = x - o.x, vy = y - o.y, vz = z - o.z, L = Math.hypot(vx, vy, vz);
      if (L < from + 0.5 || L > range) return;
      const ang = Math.acos(Math.min(1, (vx * d.x + vy * d.y + vz * d.z) / L));
      if (ang >= bestA) return;
      const h = trace(o.x, o.y, o.z, vx / L, vy / L, vz / L, L + 0.5, from);
      if ((h.kind === 'ped' && h.p === obj) || (h.kind === 'gunman' && h.g === obj)) {
        bestA = ang;
        best = { kind: 'ped', hit: kind, q: obj, point: new THREE.Vector3(x, y, z), get x() { return obj.x; }, get z() { return obj.z; } };
      }
    };
    for (const g of combat.list) if (!g.dead) consider(g, g.x, g.y + 1.15, g.z, 'gunman');
    for (const p of trafficSystem.peds) if (p.placed && !p.dead) consider(p, p.x, (cm.getGroundHeight(p.x, p.z, 'person') ?? 0) + 1.15, p.z, 'ped');
    return best;
  }

  // The tranquilliser rifle's darts: a steel needle with a pink tail that flies to where the shot fell and sticks there a while
  // (in the kangaroo it stays with him)
  const darts = (() => {
    const pool = [], flying = [], up = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3();
    const make = () => {
      const g = new THREE.Group(), steel = new THREE.MeshStandardNodeMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 }), tail = new THREE.MeshStandardNodeMaterial({ color: 0xff3f8a, roughness: 0.7 });
      const tube = (r0, r1, l, z, m) => g.add(new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, l, 8).rotateX(Math.PI / 2).translate(0, 0, z), m));
      tube(0.003, 0.003, 0.06, 0, steel); tube(0.011, 0.011, 0.09, -0.07, steel); tube(0.013, 0.026, 0.07, -0.145, tail);
      g.name = 'Dart'; g.visible = false;
      return g;
    };
    return {
      fly(x, y, z, hit) {
        let d = pool.length < 6 ? make() : pool.shift();
        const i = flying.findIndex((f) => f.g === d); if (i >= 0) flying.splice(i, 1);
        pool.push(d); scene.add(d);
        d.scale.setScalar(1.6); d.position.set(x, y, z); d.visible = true;
        dir.set(hit.x - x, hit.y - y, hit.z - z);
        const len = dir.length() || 1; dir.divideScalar(len);
        d.quaternion.setFromUnitVectors(up, dir);
        flying.push({ g: d, dir: dir.clone(), len, s: 0, life: hit.kind === 'none' || hit.kind === 'ped' || hit.kind === 'gunman' || hit.kind === 'player' ? 0 : 14, on: hit.kind === 'beast' ? missionSystem?.beastBody : null });
      },
      update(dt) {
        for (let i = flying.length - 1; i >= 0; i--) {
          const f = flying[i];
          if (f.s < f.len) {
            const m = Math.min(f.len - f.s, 95 * dt); f.s += m; f.g.position.addScaledVector(f.dir, m);
            if (f.s >= f.len && f.on) f.on.attach(f.g);
          } else if ((f.life -= dt) <= 0) { f.g.removeFromParent(); f.g.visible = false; flying.splice(i, 1); }
        }
      },
      get count() { return flying.length; }
    };
  })();

  // Shots and blasts, drawn for anyone: the player's own and the hostiles' (js/combat.js)
  const fx = {
    tracer(ax, ay, az, bx, by, bz) {
      const tr = tracers[tracerNext++ % tracers.length], u = tr.userData;
      u.a.set(ax, ay, az); u.d.set(bx - ax, by - ay, bz - az); u.len = u.d.length();
      if (u.len < 2) return;
      u.d.divideScalar(u.len); u.s = Math.min(u.len, TRACER_LEN);
      drawTracer(tr);
      tr.visible = true;
    },
    flash(x, y, z, size = 0.55) {
      const f = flashes[flashNext++ % flashes.length];
      f.position.set(x, y, z);
      f.scale.setScalar(size * (0.8 + Math.random() * 0.4));
      f.material.rotation = Math.random() * Math.PI * 2;
      f.visible = true;
      f.userData.t = 0.045;
    },
    spark(x, y, z) {
      const sp = sparks[sparkNext++ % sparks.length];
      sp.position.set(x, y, z);
      sp.visible = true;
      sp.userData.t = 0.08;
    },
    bang: (kind, dist = 0) => bang(kind, dist)
  };

  // a hit: the X over the crosshair (gold for a head, red for a kill)
  function hitMark(kind) {
    hitMarkT = kind === 'hit' ? 0.14 : 0.24;
    elHit.className = `gp-hit on ${kind === 'hit' ? '' : kind}`;
    bang(kind === 'head' ? 'headshot' : 'hit');
  }
  function headshot() {
    headshots++;
    headshotT = 0.6;
    elHeadshot.classList.add('on');
  }
  // The cone a shot falls in now (half-angle, radians): the weapon's own, wider on the move and in the air, plus the bloom of
  // the shots just fired; tighter down the sights. The crosshair's gap is drawn from it
  function spreadNow() {
    const w = WEAPONS[wi];
    if (w.melee) return 0.02;
    const k = gun.view.k, mod = 1 + ((w.aimMod ?? 1) - 1) * k;
    const move = Math.min(1, Math.abs(person.speed) / 4.4) * (w.move || 0) * (1 - k * 0.7) + (person.airborne ? 0.05 : 0);
    return (w.spread + bloom) * mod + move;
  }
  /** The trigger goes down: a shot now, or as soon as the gun is ready for one if that's only a moment away */
  function pull() {
    if (api.beast?.active || cm.water?.active) return; // (no guns in the water)
    triggerHeld = true;
    if (cooldown > 0 && cooldown < 0.14 && reloading <= 0) queued = true; else fire();
  }
  const _so = new THREE.Vector3(), _sd = new THREE.Vector3(), _su = new THREE.Vector3(), _sr2 = new THREE.Vector3(), _pd = new THREE.Vector3();
  function fire() {
    queued = false;
    if (!freeOnFoot()) return; // no shooting in a cut scene, the intro, with a choice up, or getting into a car
    if (!armed || reloading > 0 || cooldown > 0 || cm.water?.active) return;
    const w = WEAPONS[wi];
    if (w.melee) return punch(w);
    if (ammo[wi] <= 0) { startReload(); return; }
    ammo[wi]--;
    window.dispatchEvent(new Event('mp-shot')); // (js/multiplayer.js: friends hear and see the shot)
    cooldown = Math.max(cooldown, -0.03) + w.rate; // (what the last frame ran over by is taken off: the rate holds at any frame rate)
    const pp = person.position, fresh = !gun.view.on;
    // The shot goes along the crosshair's own ray, from the camera as drawn, off it by the spread. It starts level with the
    // player, so nothing between the camera and them is hit; then, from the shoulder, the way to that point must be clear too
    // (round a corner the camera sees past the wall, the gun doesn't)
    crosshairRay(_so, _sd);
    if (fresh) { gun.nudge(SOFT_AIM); _sd.set(Math.sin(person.heading), 0, Math.cos(person.heading)); _so.set(pp.x, pp.y + 1.45, pp.z); } // (from the hip with the view behind: straight ahead)
    if (gun.view.on && !gun.locked) gun.nudge(SOFT_AIM);
    const eyes = gun.view.first || gun.view.scoped || fresh;
    const from = eyes ? 0.1 : Math.max(0.2, (pp.x - _so.x) * _sd.x + (pp.y + 1.45 - _so.y) * _sd.y + (pp.z - _so.z) * _sd.z + 0.25);
    let assist = null;
    if (assistCone > 0) {
      const h = trace(_so.x, _so.y, _so.z, _sd.x, _sd.y, _sd.z, w.range + from, from);
      if (h.kind !== 'ped' && h.kind !== 'gunman' && h.kind !== 'player' && h.kind !== 'local' && (assist = assistTarget(_so, _sd, from, w.range + from))) _sd.subVectors(assist.point, _so).normalize();
    }
    const spread = w.id === 'rocket' ? 0 : spreadNow();
    if (w.bloom) bloom = Math.min(w.bloom.max, bloom + w.bloom.inc); // (this shot's bloom shows in the next one)
    lastFireT = clock;
    raisedT = 1.4; // the gun comes up to fire, and stays up a moment
    kickNow = firedNow = true;
    gun.recoil(w, 1 - gun.view.k * 0.25);
    const mz0 = viewmodel.visible ? viewmodel.muzzle : cast?.muzzle();
    const hy = Math.atan2(_sd.x, _sd.z);
    const mx = mz0 ? mz0.x : pp.x + Math.sin(hy) * 0.55, my = mz0 ? mz0.y : pp.y + 1.38, mz = mz0 ? mz0.z : pp.z + Math.cos(hy) * 0.55;
    if (!gun.view.scoped && !w.dart) fx.flash(mx, my, mz, viewmodel.visible ? 0.13 : w.id === 'shotgun' || w.id === 'sniper' ? 0.8 : 0.5);
    bang(w.sound);
    if (!w.dart) { // (a dart is next to silent: nobody calls it in)
      if (!missionSystem?.onJob) voices?.event('gunfire', pp); // (no police chatter on a job)
      missionSystem?.onGunfire?.();
      wanted?.crime('shot', pp.x, pp.z);
    }
    // the shoulder the way is checked from
    const sx = pp.x - Math.cos(hy) * 0.18, sy = pp.y + 1.45, sz = pp.z + Math.sin(hy) * 0.18;
    _sr2.set(-_sd.z, 0, _sd.x).normalize(); _su.crossVectors(_sr2, _sd);
    const shot = (off, ang) => {
      _pd.copy(_sd).addScaledVector(_sr2, Math.cos(ang) * Math.tan(off)).addScaledVector(_su, Math.sin(ang) * Math.tan(off)).normalize();
      const h = trace(_so.x, _so.y, _so.z, _pd.x, _pd.y, _pd.z, w.range + from, from);
      if (eyes) return h;
      const vx = h.x - sx, vy = h.y - sy, vz = h.z - sz, L = Math.hypot(vx, vy, vz);
      if (L < 0.6) return h;
      const b = trace(sx, sy, sz, vx / L, vy / L, vz / L, L - 0.4, 0.05);
      return b.kind === 'none' ? h : b;
    };
    if (w.id === 'rocket') {
      const h = shot(0, 0), dir = new THREE.Vector3(h.x - mx, h.y - my, h.z - mz);
      if (dir.lengthSq() < 1) dir.copy(_sd);
      lastShot = { kind: 'rocket', x: h.x, y: h.y, z: h.z, from: [mx, my, mz], weapon: w.id };
      launchRocket(mx, my, mz, dir.normalize(), w);
      if (ammo[wi] <= 0) startReload();
      return;
    }
    const tally = { hitKind: null, killed: false, headHit: false, shotAt: new Set(), friendHits: new Map() };
    for (let k = 0; k < w.pellets; k++) {
      // (one bullet falls nearer the middle more often than not; a shotgun's pattern fills its circle)
      const hit = shot(spread * (w.pellets > 1 ? Math.sqrt((k + Math.random()) / w.pellets) : Math.random()), w.pellets > 1 ? k * 2.4 + Math.random() : Math.random() * Math.PI * 2);
      if (k === 0) lastShot = { kind: hit.kind, part: hit.part, x: hit.x, y: hit.y, z: hit.z, aim: [_so.x + _sd.x * hit.dist, _so.y + _sd.y * hit.dist, _so.z + _sd.z * hit.dist], from: [mx, my, mz], weapon: w.id, spread,
        cross: { kind: hit.kind, o: _so.toArray(), d: _sd.toArray(), assist } };
      if (w.dart) darts.fly(mx, my, mz, hit);
      else if (w.pellets === 1 || k % 2 === 0) fx.tracer(mx, my, mz, hit.x, hit.y, hit.z);
      if (hit.kind === 'wall' || hit.kind === 'ground') { const pf = puffs[puffNext++ % puffs.length]; pf.position.set(hit.x - _sd.x * 0.05, hit.y - _sd.y * 0.05, hit.z - _sd.z * 0.05); pf.visible = true; pf.scale.setScalar(0.5); pf.userData.t = 0.3; } // (dust)
      if (hit.kind !== 'none' && !w.dart) fx.spark(hit.x, hit.y, hit.z);
      applyHit(hit, w, pp, tally);
    }
    for (const [f, dmg] of tally.friendHits) api.hitFriend?.(f, dmg);
    if (tally.hitKind) hitMark(tally.headHit ? 'head' : tally.killed ? 'kill' : 'hit');
    if (!w.dart) { trafficSystem.scarePeds(pp.x, pp.z, 40, 10); scarePeople(pp.x, pp.z); }
    if (ammo[wi] <= 0) startReload();
  }
  // What one bullet does where it stops (fire() above; testShot for checks). t: what the whole shot has hit so far
  function applyHit(hit, w, pp, t) {
    if (hit.kind === 'ped') {
      t.hitKind = 'ped';
      if (!hit.p.dead) { trafficSystem.killPed(hit.p, pp.x, pp.z); wanted?.crime(w.dart ? 'hit' : 'kill', hit.p.x, hit.p.z); }
      t.killed = true;
      if (hit.part === 'head') { headshot(); t.headHit = true; }
    } else if (hit.kind === 'local') {
      t.hitKind = 'ped';
      if (!t.shotAt.has(hit.o)) { t.shotAt.add(hit.o); hit.src.hit(hit.o, pp.x, pp.z); wanted?.crime(w.dart ? 'hit' : 'kill', hit.x, hit.z); }
      t.killed = true;
      if (hit.part === 'head') { headshot(); t.headHit = true; }
    } else if (hit.kind === 'gunman') {
      t.hitKind = 'ped';
      const head = hit.part === 'head';
      // a head hit is lethal with every gun, unless the story marks the gunman noHeadKill (a boss that must live by script)
      combat.hurt(hit.g, head && !hit.g.noHeadKill ? Math.max(w.dmg, hit.g.hp + 1) : w.dmg * (hit.part === 'legs' ? 0.75 : 1), pp.x, pp.z);
      if (hit.g.dead || hit.g.hp <= 0) t.killed = true;
      if (head) { headshot(); t.headHit = true; }
    } else if (hit.kind === 'beast') {
      if (missionSystem.beast?.hit(w.id)) t.hitKind = 'ped';
    } else if (hit.kind === 'player') {
      // (their own game takes the damage off them and says if it killed them)
      t.hitKind = 'ped';
      const head = hit.part === 'head';
      t.friendHits.set(hit.f, Math.max(t.friendHits.get(hit.f) || 0, 0) + (head ? 200 : w.dmg * (hit.part === 'legs' ? 0.75 : 1)));
      if (head) { headshot(); t.headHit = true; }
    } else if (w.dart) { // (a dart does nothing to a car)
    } else if (hit.kind === 'bus') {
      t.hitKind = t.hitKind || 'car';
      shootBus(hit, w, t);
    } else if (hit.kind === 'tram') {
      t.hitKind = t.hitKind || 'car';
      shootTram(hit);
    } else if (hit.kind === 'car') {
      t.hitKind = t.hitKind || 'car';
      if (w.pellets === 1 || !t.shotAt.has(hit.v)) trafficSystem.shootCar(hit.v);
      t.shotAt.add(hit.v);
      shootVehicle(hit, w, t);
      api.carHit?.({ v: hit.v, x: hit.x, y: hit.y, z: hit.z });
    } else if (hit.kind === 'hwy') {
      t.hitKind = t.hitKind || 'car';
      shootHighway(hit, w, t);
    } else if (hit.kind === 'heli') {
      t.hitKind = t.hitKind || 'car';
      const h = window.__city.policeHeli;
      fx.spark(hit.x, hit.y, hit.z);
      wanted?.crime('hit', pp.x, pp.z);
      if (h.damage(w.dmg)) { cfx.burst(hit.x, hit.y, hit.z, 9, null); bang('boom', earshot(hit.x, hit.z)); missionSystem?.sub?.('The police helicopter is hit: it breaks off!', 3); }
    } else if (hit.kind === 'pcar') {
      t.hitKind = t.hitKind || 'car';
      shootPursuer(hit, w, t);
      api.carHit?.({ root: hit.p.root, pos: hit.p.position, heading: hit.p.heading, p: hit.p, x: hit.x, y: hit.y, z: hit.z });
    } else if (hit.kind === 'owncar') {
      t.hitKind = t.hitKind || 'car';
      const src = hit.sb.src;
      if (src === 'sports') hurtCar('own', sports, w.dmg, false, 0, true); else if (src === 'taxi') hurtCar('own', taxiKey, w.dmg, false, 0, true); else if (src) hurtCar('shown', src, w.dmg, false, 0, true);
      const root = sports.mesh && sports.mesh.parent && sports.mesh.visible ? sports.mesh : taxiClone;
      if (root) api.carHit?.({ root, pos: { x: hit.sb.x, z: hit.sb.z }, heading: hit.sb.yaw, own: true, x: hit.x, y: hit.y, z: hit.z });
    }
  }
  // ---- shots into vehicles (js/car-shots.js says what was hit) --------------------------------------------------------
  const marks = createShotMarks(scene);
  const gyOf = (v) => v.gy ?? cm.getGroundHeight(v.x, v.z, 'person') ?? 0;
  const shotPose = (v, out) => { if (v.burnt || !(v.edge || v.parked || v.driven)) return false; out.x = v.x; out.y = gyOf(v); out.z = v.z; out.yaw = v.yaw + (v.yawOffset || 0); return true; };
  const pose = { x: 0, z: 0, yaw: 0, gy: 0, halfL: 0, bodyType: 'sedan' };
  const earshot = (x, z) => { const at = cm.getActiveEntity().position; return Math.hypot(at.x - x, at.z - z); };
  function glass(hit, owner, poseOf, crack = true) {
    marks.add(owner, poseOf, hit, hit.dx, hit.dz, crack);
    if (crack) { bang('glass', earshot(hit.x, hit.z)); fx.spark(hit.x - hit.dx * 0.1, hit.y + 0.08, hit.z - hit.dz * 0.1); }
  }
  function tyreBang(hit) { // a tyre: the bang and a puff
    bang('tyre', earshot(hit.x, hit.z));
    const pf = puffs[puffNext++ % puffs.length]; pf.position.set(hit.x - hit.dx * 0.2, hit.y, hit.z - hit.dz * 0.2); pf.visible = true; pf.scale.setScalar(1); pf.userData.t = 0.6;
  }
  function flee(v, key) { try { carjack.spawnVictim(v, { x: v.x, z: v.z, h: v.yaw }, { key: key + ':' + (++bailN) }); } catch { /* no cast */ } }
  function shootVehicle(hit, w, t) {
    const v = hit.v;
    pose.x = v.x; pose.z = v.z; pose.yaw = v.yaw + (v.yawOffset || 0); pose.gy = gyOf(v); pose.halfL = v.halfL; pose.bodyType = v.bodyType;
    const manned = !v.burnt && !!(v.edge || v.sat), driver = manned && !v.slumped, mate = manned && v.ci % 3 === 1 && !v.mateGone && !v.mateDown;
    const r = carPart(pose, hit, driver, mate);
    if (r.part === 'tyre') {
      if (trafficSystem.blowTyre(v, r.wheel)) tyreBang(hit);
      hurtCar('traffic', v, w.dmg * 0.25, false, 0, true);
      return;
    }
    if (r.part === 'window') glass(hit, v, shotPose); else marks.add(v, shotPose, hit, hit.dx, hit.dz);
    hurtCar('traffic', v, w.dmg, false, 0, true);
    if (!r.who) return;
    const kids = kidsMode(); // (in Kids mode nobody in a car is hurt: they get out and run, as when one is blown up)
    if (r.who === 'driver') {
      if (kids) { trafficSystem.stall(v); v.sat = false; flee(v, 'bail'); if (mate) { v.mateGone = true; flee(v, 'mate'); } return; }
      trafficSystem.driverShot(v);
      bang('horn', earshot(v.x, v.z));
      if (mate) { v.mateGone = true; flee(v, 'mate'); }
    } else if (kids) { v.mateGone = true; flee(v, 'mate'); return; }
    else v.mateDown = true;
    t.hitKind = 'ped'; t.killed = true;
    wanted?.crime('kill', v.x, v.z);
    trafficSystem.scarePeds(v.x, v.z, 30, 10);
  }
  // A freeway car: holes and glass, a tyre or the driver spins it out to a stop, enough damage blows it up (charred until
  // the traffic recycles it out of sight)
  const hwyPose = (v, out) => { if (!v.shot || !v.placed) return false; out.x = v.x; out.y = v.y; out.z = v.z; out.yaw = v.yaw; return true; };
  const spinOut = (v) => highwayTraffic.knock(v, Math.sin(v.yaw) * v.v * 0.6, Math.cos(v.yaw) * v.v * 0.6, (Math.random() - 0.5) * 1.6, 0);
  function shootHighway(hit, w, t) {
    const v = hit.v;
    v.shot = true;
    pose.x = v.x; pose.z = v.z; pose.yaw = v.yaw; pose.gy = v.y; pose.halfL = v.len / 2; pose.bodyType = BODY_KINDS.has(v.kind) ? v.kind : 'sedan';
    const r = carPart(pose, hit, !v.slumped, false);
    if (r.part === 'tyre') { if (!v.flat) { v.flat = true; tyreBang(hit); spinOut(v); } return; }
    if (r.part === 'window') glass(hit, v, hwyPose); else marks.add(v, hwyPose, hit, hit.dx, hit.dz);
    if (v.col0) return; // (burnt out)
    if (!v.shotDmg) wanted?.crime('hit', v.x, v.z);
    v.shotDmg = (v.shotDmg || 0) + w.dmg;
    if (r.who === 'driver') {
      v.slumped = true; spinOut(v);
      if (!kidsMode()) { bang('horn', earshot(v.x, v.z)); t.hitKind = 'ped'; t.killed = true; wanted?.crime('kill', v.x, v.z); }
    }
    if (v.shotDmg >= CAR_HP) { v.col0 = v.col; v.col = [0.03, 0.03, 0.03]; spinOut(v); explode(v.x, v.y + 0.6, v.z, CAR_BLAST); }
  }
  const pursuerPose = (q, out) => { if (!q.active || !q.root?.visible) return false; out.x = q.root.position.x; out.y = q.root.position.y; out.z = q.root.position.z; out.yaw = q.heading; return true; };
  function shootPursuer(hit, w, t) {
    const q = hit.p, manned = !q.parked && !!q.people?.visible;
    pursuerPose(q, pose); pose.gy = pose.y; pose.halfL = 2.35; pose.bodyType = 'sedan';
    const r = carPart(pose, hit, manned, manned);
    if (r.part === 'tyre') { if (q.blowTyre?.(r.wheel)) tyreBang(hit); hurtCar('police', q, w.dmg * 0.25, false, 0, true); return; }
    if (r.part === 'window') glass(hit, q, pursuerPose); else marks.add(q, pursuerPose, hit, hit.dx, hit.dz);
    hurtCar('police', q, w.dmg, false, 0, true);
    if (r.who !== 'driver' || kidsMode() || !q.driverShot) return;
    q.driverShot();
    bang('horn', earshot(q.position.x, q.position.z));
    t.hitKind = 'ped'; t.killed = true;
    wanted?.crime('cop', q.position.x, q.position.z);
  }
  // Buses: windows and holes, passengers panic, a tyre or the driver stops it, enough damage blows it up. Trams take marks
  // and stand with their bell going.
  const busPose = (b, out) => { if (!(b.edge || b.parked)) return false; out.x = b.x; out.y = gyOf(b); out.z = b.z; out.yaw = b.yaw + (b.yawOffset || 0); return true; };
  const tramPose = (q, out) => { if (!q.tram.active) return false; out.x = q.x; out.y = q.y; out.z = q.z; out.yaw = q.yaw; return true; }; // (q: a tram's section)
  const BUS_HP = 650;
  function shootBus(hit, w, t) {
    const b = hit.v, p = { x: 0, y: 0, z: 0, yaw: 0 };
    if (!busPose(b, p)) return;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = hit.x - p.x, rz = hit.z - p.z, a = rx * fx + rz * fz, c = rx * fz - rz * fx, h = hit.y - p.y;
    const burnt = !!b.burnt;
    if (h < 1.05 && Math.abs(Math.abs(a) - 3.4) < 1.1 && Math.abs(c) > 0.7) { if (trafficSystem.blowTyre(b, (a > 0 ? 0 : 2) + (c > 0 ? 1 : 0))) tyreBang(hit); return; }
    if (h > 1.3) glass(hit, b, busPose); else marks.add(b, busPose, hit, hit.dx, hit.dz);
    if (burnt) return;
    if (!b.fled) { b.fled = 1; flee(b, 'bus'); }
    trafficSystem.scarePeds(b.x, b.z, 30, 10);
    if (!b.shotDmg) wanted?.crime('hit', b.x, b.z);
    b.shotDmg = (b.shotDmg || 0) + w.dmg;
    if (a > 3.6 && c < 0.2 && h > 1.3 && h < 2.7 && !b.slumped) { // (the driver sits at the front, on the right)
      if (kidsMode()) trafficSystem.stall(b);
      else { trafficSystem.driverShot(b); bang('horn', earshot(b.x, b.z)); t.hitKind = 'ped'; t.killed = true; wanted?.crime('kill', b.x, b.z); }
    }
    if (b.shotDmg >= BUS_HP) wreckBus(b);
  }
  function wreckBus(b) {
    if (b.burnt) return;
    b.burnt = true; b.shotDmg = BUS_HP;
    trafficSystem.stall(b);
    explode(b.x, gyOf(b) + 1.4, b.z, CAR_BLAST, { o: b, paint: null });
  }
  function shootTram(hit) {
    const v = hit.v;
    if (hit.y - hit.part.y > 1.2) glass(hit, hit.part, tramPose); else marks.add(hit.part, tramPose, hit, hit.dx, hit.dz);
    if (!(v.shotUntil > clock)) { bang('tram', earshot(v.cx, v.cz)); wanted?.crime('hit', v.cx, v.cz); }
    v.shotUntil = clock + 8;
    v.v = 0; v.dwell = Math.max(v.dwell, 20);
    trafficSystem.scarePeds(v.cx, v.cz, 30, 10);
  }
  // checks only: one bullet of `id` from a point to a point, as if the player had fired it from there
  function testShot(o, at, id = 'pistol') {
    const w = WEAPON_BY_ID[id], d = new THREE.Vector3(at[0] - o[0], at[1] - o[1], at[2] - o[2]).normalize();
    const hit = trace(o[0], o[1], o[2], d.x, d.y, d.z, w.range, 0.05), t = { hitKind: null, killed: false, headHit: false, shotAt: new Set(), friendHits: new Map() };
    lastShot = { kind: hit.kind, part: hit.part, x: hit.x, y: hit.y, z: hit.z, from: [o[0], o[1], o[2]], weapon: id };
    applyHit(hit, w, { x: o[0], y: o[1], z: o[2] }, t);
    if (t.hitKind) hitMark(t.headHit ? 'head' : t.killed ? 'kill' : 'hit');
    trafficSystem.scarePeds(o[0], o[2], 40, 10); scarePeople(o[0], o[2]);
    return { kind: hit.kind, part: hit.part, x: hit.x, y: hit.y, z: hit.z, mark: t.headHit ? 'head' : t.killed ? 'kill' : t.hitKind ? 'hit' : null };
  }
  function startReload() {
    const w = WEAPONS[wi];
    if (reloading > 0 || w.melee || dying || ammo[wi] >= w.mag) return;
    reloading = w.reload;
    bang('reload', w.reload);
  }
  // A punch: the swing takes 0.3 s and lands a moment in; whoever is nearest in front (a person, a hostile) takes it
  let punchT = 0, punchLeft = false, punchPending = 0, kickNow = false;
  function punch(w) {
    cooldown = w.rate;
    punchT = 0.3;
    punchLeft = !punchLeft;
    punchPending = 0.12;
    bang('punch');
  }
  function punchLands() {
    const w = WEAPON_BY_ID.fists, p = person.position;
    let best = null, bd = w.range;
    const consider = (o, kind) => {
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
      if (d > bd) return;
      let a = Math.atan2(dx, dz) - person.heading;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) > 0.95) return;
      bd = d; best = { o, kind };
    };
    for (const q of trafficSystem.peds) if (q.placed && !q.dead) consider(q, 'ped');
    for (const g of combat.list) if (!g.dead) consider(g, 'gunman');
    for (const f of api.friends?.() || []) consider({ x: f.sx, z: f.sz, f }, 'player');
    for (const src of peopleSources) src.each((o, x, y, z) => { if (Math.abs(y - p.y) < 1.6) consider({ x, z, o, src }, 'local'); });
    wanted?.crime('hit', p.x, p.z);
    if (!best) return;
    hitMark('hit');
    lastShot = { kind: best.kind === 'gunman' ? 'gunman' : best.kind === 'local' ? 'local' : 'ped', x: best.o.x, y: p.y + 1.2, z: best.o.z, aim: null, from: [p.x, p.y + 1.2, p.z], weapon: 'fists' };
    if (best.kind === 'gunman') combat.hurt(best.o, w.dmg, p.x, p.z);
    else if (best.kind === 'player') api.hitFriend?.(best.o.f, w.dmg);
    else if (best.kind === 'local') { // (two punches, as for the street crowd)
      const { o, src, x, z } = best.o;
      o.punches = (o.punches || 0) + 1;
      if (o.punches >= 2) { src.hit(o, p.x, p.z); wanted?.crime('kill', x, z); }
      scarePeople(x, z);
    } else {
      best.o.punches = (best.o.punches || 0) + 1;
      if (best.o.punches >= 2) { trafficSystem.killPed(best.o, p.x, p.z); wanted?.crime('kill', best.o.x, best.o.z); }
      else trafficSystem.scarePeds(best.o.x, best.o.z, 12, 10);
    }
  }

  // Rockets: a slow projectile that explodes where it first meets a person, car, wall or the ground, or after 5 s
  const rockets = [];
  const rocketBody = new THREE.MeshStandardNodeMaterial({ color: 0x4a5a3a, roughness: 0.6, metalness: 0.3 });
  const glowMat = new THREE.MeshBasicNodeMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const smokeMat = new THREE.MeshBasicNodeMaterial({ color: 0xb8b8b8, transparent: true, opacity: 0.55, depthWrite: false });
  const puffs = Array.from({ length: 28 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 4), smokeMat); m.visible = false; m.userData.t = 0; scene.add(m); return m; });
  let puffNext = 0;
  function launchRocket(mx, my, mz, dir, w) {
    const m = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), rocketBody);
    body.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 8), rocketBody);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.35;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), glowMat);
    glow.position.z = -0.34;
    m.add(body, tip, glow);
    m.position.set(mx, my, mz);
    m.lookAt(mx + dir.x, my + dir.y, mz + dir.z);
    scene.add(m);
    rockets.push({ m, x: mx, y: my, z: mz, dx: dir.x, dy: dir.y, dz: dir.z, v: w.speed, t: 0, puffT: 0, w });
    bang('rocket');
  }
  function stepRockets(dt) {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.t += dt;
      const step = r.v * dt;
      const h = trace(r.x, r.y, r.z, r.dx, r.dy, r.dz, step + 0.3, 0.0);
      if ((h.kind !== 'none' && h.dist <= step + 0.3) || r.t > 5) {
        const at = h.kind !== 'none' ? h : { x: r.x, y: r.y, z: r.z };
        scene.remove(r.m);
        rockets.splice(i, 1);
        explode(at.x, at.y, at.z, r.w.blast);
        continue;
      }
      r.x += r.dx * step; r.y += r.dy * step; r.z += r.dz * step;
      r.m.position.set(r.x, r.y, r.z);
      r.puffT -= dt;
      if (r.puffT <= 0) {
        r.puffT = 0.035;
        const pf = puffs[puffNext++ % puffs.length];
        pf.position.set(r.x - r.dx * 0.4, r.y - r.dy * 0.4, r.z - r.dz * 0.4);
        pf.scale.setScalar(1);
        pf.visible = true;
        pf.userData.t = 0.8;
      }
    }
    for (const pf of puffs) if (pf.visible) { pf.userData.t -= dt; pf.scale.setScalar(Math.max(0.05, pf.userData.t / 0.8) * 1.6); if (pf.userData.t <= 0) pf.visible = false; }
  }
  // The blast: a fireball and a scorch mark, the boom, and damage to everyone and everything inside the radius
  const blastLog = []; // for checks: the blasts so far
  function explode(x, y, z, b, src = null) {
    const kids = kidsMode(); // (in Kids mode nobody is hurt: they run)
    cfx.burst(x, y + 0.3, z, b.r, src ? src.paint : null); // (fireball, flash, sparks, flying doors and wheels, smoke, the ring and the scorch: js/car-fire.js, js/blast-fx.js)
    const at = cm.getActiveEntity().position, near = Math.hypot(at.x - x, at.z - z);
    bang('boom', near);
    shakeAmt = Math.max(shakeAmt, 1.7 * Math.max(0, 1 - near / 75) ** 1.4);
    const R = b.r;
    let kills = 0;
    for (const q of trafficSystem.peds) {
      if (!q.placed || q.dead || kids) continue;
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < R * (src ? 0.65 : 0.85)) { trafficSystem.killPed(q, x, z); kills++; }
      else if (d < R * 1.45) trafficSystem.floorPed(q, x, z, 2.2 + Math.random() * 2.5); // (thrown over; up again, and off)
    }
    if (!kids) for (const s of peopleSources) s.each((o, px, py, pz) => {
      if (Math.hypot(px - x, pz - z) < R * 1.1 && Math.abs(py - y) < 4) { s.hit(o, x, z); kills++; }
    });
    scarePeople(x, z);
    for (const v of trafficSystem.buses || []) if (v !== src?.o && (v.edge || v.parked) && !v.burnt && Math.hypot(v.x - x, v.z - z) < R + 3) { v.shotDmg = (v.shotDmg || 0) + (src ? 300 : 700); if (v.shotDmg >= BUS_HP) wreckBus(v); }
    let cars = blastCars(x, z, R, src);
    if (!kids) combat.blast(x, y, z, R, Math.max(b.dmg, 340));
    for (const f of api.friends?.() || []) { const d = Math.hypot(f.sx - x, f.sz - z, f.sy + 1 - y); if (d < R) api.hitFriend?.(f, Math.max(b.dmg * 1.4, 300) * (1 - d / R)); }
    const pd = Math.hypot(person.position.x - x, person.position.z - z);
    if (cm.activeMode === 'person' && pd < R * 0.75) { const dmg = (src ? 340 : b.dmg * 0.55) * (1 - pd / (R * 0.75)); hurtPlayer(kids ? Math.min(dmg, Math.max(0, hp + shield - 15)) : dmg, x, z); }
    if (cm.activeMode === 'person' && pd < R * 1.3) person.stumble = Math.max(person.stumble || 0, 0.9);
    // bins, cones and light poles go over, away from it (js/knockdown.js)
    const kd = window.__city?.knockdown;
    if (kd) for (const q of kd.near(x, z, 7.5).slice(0, 7)) { const d = Math.hypot(q.x - x, q.z - z) || 1; if (q.lamp && d > 4.5) continue; const s = 15 - d; kd.kick(q.x, q.z, 0.05, ((q.x - x) / d) * s, ((q.z - z) / d) * s); }
    trafficSystem.scarePeds(x, z, 60, 10);
    if (kills) wanted?.crime('kill', x, z);
    wanted?.crime('shot', x, z);
    missionSystem?.onGunfire?.();
    blastLog.push({ x, y, z, r: R, kills, cars });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Car health: bullets and blasts wear every car down (traffic, parked, police, showcase, the player's own). At 50% it smokes from
  // the bonnet; at 20% it is on fire and burns for BURN_TIME s, then it explodes (explode(): blast, fireball, boom, shake) and leaves a
  // charred hulk for HULK_LIFE s. A blast near other cars hurts them hard enough to set them off in turn. Rockets destroy at once.
  // Whoever is in a car that blows up dies: the player has the burn time to get out (F). A traffic driver may bail out at the fire stage.
  // Smoke and flames are pooled meshes (js/car-fire.js). The reward car (Snake's) can't be destroyed while it waits for the player.
  // ------------------------------------------------------------------------------------------------------------------
  const cfx = createCarFire({ scene, camera: () => cameraSystem.camera, ground: (x, z, y) => cm.getGroundHeight(x, z, 'person', y) ?? 0 });
  // the wreck of each: thrown up, rolling, coming to rest, smouldering, towed off (js/car-wreck.js)
  const wrecks = createWrecks({ scene, cm, trafficSystem, cfx, camera: () => cameraSystem.camera, gentle: kidsMode, sound: (kind, dist, k) => bang(kind, dist, k),
    hurt: (v, dmg) => hurtCar('traffic', v, dmg), player: () => { const e = cm.getActiveEntity().position; return { x: e.x, y: e.y, z: e.z, onFoot: cm.activeMode === 'person' }; },
    hitPlayer: (dmg, x, z) => { hurtPlayer(kidsMode() ? Math.min(dmg, Math.max(0, hp + shield - 15)) : dmg, x, z); person.stumble = 0.9; } });
  const MAX_BURNING = QUALITY === 'low' ? 3 : 5; // (cars on fire at once: beyond it a blast leaves the next ones smoking)
  const CAR_HP = 220, SMOKE_AT = 0.5, FIRE_AT = 0.2, BURN_TIME = 4, HULK_LIFE = 60;
  const CAR_BLAST = { r: 10, dmg: 340 }; // (deadly to anyone within about 7 m, hurts out to 10)
  const carSubs = new Map(); // car object -> { kind, o, hp, stage (0 fine, 1 smoking, 2 burning, 3 wrecked), burnT, hulkT }
  const taxiKey = {};
  let taxiWreck = 0, bailN = 0, shakeAmt = 0;
  const blastQ = []; // explosions waiting their turn (a chain reaction goes off car by car)
  const ownDriven = (o) => cm.activeMode === 'car' && ((o === sports && riding === 'sports') || (o === taxiKey && riding === 'taxi'));
  function subOf(kind, o) {
    let s = carSubs.get(o);
    if (!s) { s = { kind, o, hp: CAR_HP, stage: 0, burnT: 0, hulkT: 0, gen: o.carGen || 0, queued: false, hit: false, puffT: 0, flameT: 0, bailed: false, x: 0, y: 0, z: 0, yaw: 0 }; carSubs.set(o, s); }
    return s;
  }
  function subPos(s) {
    const o = s.o;
    if (s.kind === 'traffic') { s.x = o.x; s.z = o.z; s.y = o.gy ?? o.y ?? 0; s.yaw = o.yaw + (o.yawOffset || 0); }
    else if (s.kind === 'police') { s.x = o.position.x; s.z = o.position.z; s.y = o.position.y; s.yaw = o.heading; }
    else if (s.kind === 'shown') { s.x = o.x; s.z = o.z; s.y = o.y; s.yaw = o.heading; }
    else if (ownDriven(o)) { s.x = car.position.x; s.z = car.position.z; s.y = car.position.y; s.yaw = car.heading; }
    else if (o === sports) { s.x = sports.x; s.z = sports.z; s.y = sports.y; s.yaw = sports.heading; }
    else if (taxiClone) { s.x = taxiClone.position.x; s.z = taxiClone.position.z; s.y = taxiClone.position.y; s.yaw = taxiClone.rotation.y; }
    else { s.x = car.position.x; s.z = car.position.z; s.y = car.position.y; s.yaw = car.heading; }
  }
  const playerInside = (s) => cm.activeMode === 'car' && (s.kind === 'traffic' ? (s.o.driven || riding === s.o) : s.kind === 'own' && ownDriven(s.o));
  /** Damage a car. instant: destroyed (after `delay` s); byPlayer: the player did it (a crime, once per car) */
  function hurtCar(kind, o, dmg, instant = false, delay = 0, byPlayer = false, from = null) {
    if (!o) return;
    if (kind === 'shown' && o.def?.id === 'skyline-snake') return; // (the reward is safe until it is taken)
    if (kind === 'traffic' && o.burnt) return;
    const s = subOf(kind, o);
    if (s.stage >= 3 || s.queued) return;
    subPos(s);
    if (!s.hit && byPlayer && kind !== 'police') { s.hit = true; wanted?.crime('hit', s.x, s.z); } // (shooting someone's car: a crime)
    s.hp -= dmg;
    if (from) s.from = { x: from.x, z: from.z };
    if (from && !instant && s.stage < 2 && s.hp < CAR_HP * FIRE_AT + 6 && burningNow() >= MAX_BURNING) s.hp = CAR_HP * FIRE_AT + 6;
    if (instant) { s.hp = -1; if (delay <= 0) { detonate(s); } else { s.queued = true; blastQ.push({ t: delay, s }); } return; }
    const f = s.hp / CAR_HP;
    if (s.stage < 1 && f <= SMOKE_AT) s.stage = 1;
    if (s.stage < 2 && (f <= FIRE_AT || s.hp <= 0)) ignite(s);
  }
  const burningNow = () => { let n = 0; for (const c of carSubs.values()) if (c.stage === 2 || c.queued) n++; return n; };
  function ignite(s) {
    s.stage = 2; s.burnT = s.from ? -Math.random() * 2.4 + 0.8 : 0; // (set off by a blast: they don't all go up on the same beat)
    const o = s.o;
    if (s.kind === 'traffic' && !o.driven) {
      if ((o.edge || o.hasDriver) && !s.bailed) { // the driver bails out
        s.bailed = true;
        try { carjack.spawnVictim(o, { x: o.x, z: o.z, h: o.yaw }, { key: 'bail:' + (++bailN) }); } catch { /* no cast */ }
      }
      o.hits = 7; trafficSystem.shootCar(o); // (stalls where it stands)
      o.edge = o.move = o.conn = o.trail = o.commit = null; o.claimed = false; o.parked = true; o.speed = 0; o.acc = 0;
    }
    if (playerInside(s)) missionSystem?.sub?.('The car is on fire! Get out (F)!', 3);
  }
  const BODY_PAINT = [0.18, 0.19, 0.2];
  function detonate(s) {
    if (s.stage >= 3 && s.done) return;
    subPos(s);
    s.stage = 3; s.queued = false; s.done = true;
    const o = s.o, inside = playerInside(s), kids = kidsMode(), manned = s.kind === 'traffic' && !o.driven && !s.bailed && (o.edge || o.hasDriver);
    if (kids && manned) { s.bailed = true; try { carjack.spawnVictim(o, { x: o.x, z: o.z, h: o.yaw }, { key: 'bail:' + (++bailN) }); } catch { /* no cast */ } }
    s.paint = (s.kind === 'traffic' && (o.paint0 || o.paint)) || BODY_PAINT;
    const from = s.from; // (what set it off: it is thrown away from that)
    let away = from ? [s.x - from.x, s.z - from.z] : null;
    if (inside) away = [Math.cos(s.yaw + Math.PI), -Math.sin(s.yaw + Math.PI)]; // (the player goes out one side, the car the other)
    explode(s.x, s.y + 0.6, s.z, CAR_BLAST, s);
    const crash = () => {
      if (!inside) return;
      if (kids) { leaveCarNow(); hurtPlayer(Math.max(0, hp + shield - 25), s.x, s.z); } else hurtPlayer(1e4, s.x, s.z);
      const h = s.yaw, x = s.x + Math.cos(h) * 5.5, z = s.z - Math.sin(h) * 5.5; // (thrown clear, unless there's a wall there)
      if (cm.activeMode !== 'person' || !combat.free(x, z, 0.6)) return;
      person.position.set(x, cm.getGroundHeight(x, z, 'person', s.y + 1) ?? s.y, z);
      if (dying) { dying.x = x; dying.y = person.position.y; dying.z = z; } else person.stumble = 0.9;
    };
    const lie = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, away };
    if (s.kind === 'traffic') {
      crash();
      o.blastRoot = trafficSystem.burnCar(o);
      wrecks.add({ ...lie, v: o, halfL: o.halfL, halfW: o.halfWidth });
      o.blastRoot = null;
      if (!s.bailed && !inside) wanted?.crime('kill', s.x, s.z); // (someone died in it)
      return;
    }
    const root = s.kind === 'police' || s.kind === 'shown' ? o.root : o === sports ? sports.mesh : taxiClone || carMesh;
    const hulk = root ? cfx.hulk(root) : null;
    if (s.kind === 'police') {
      const empty = window.__city?.police?.isEmpty(o);
      o.stop?.();
      if (!empty) wanted?.crime('cop', s.x, s.z); // (its officers were in it)
    } else if (s.kind === 'shown') {
      dropShown(o.root);
      if (o.root.parent) o.root.parent.remove(o.root);
    } else if (o === sports) {
      crash();
      if (sports.mesh) scene.remove(sports.mesh);
      sports.ready = false;
    } else {
      crash();
      if (taxiClone) { scene.remove(taxiClone); taxiClone = null; }
      carMesh.visible = false;
      taxiWreck = HULK_LIFE;
    }
    if (hulk) wrecks.add({ ...lie, root: hulk });
    carSubs.delete(o);
  }
  // the player's own car, shot at (js/combat.js playerCarShot)
  function hurtPlayersCar(dmg) {
    if (cm.activeMode !== 'car') return;
    if (riding === 'sports') hurtCar('own', sports, dmg);
    else if (riding === 'taxi') hurtCar('own', taxiKey, dmg);
    else if (riding) hurtCar('traffic', riding, dmg);
  }
  // A blast at (x, z): every car inside it. A rocket destroys those close to it at once; the rest, and a car's own blast, hurt
  // hard enough that the cars alongside catch fire (and go up in their turn)
  function blastCars(x, z, R, src) {
    let n = 0;
    const from = { x, z };
    const one = (kind, o, cx, cz) => {
      if (src && src.o === o) return;
      const d = Math.hypot(cx - x, cz - z);
      if (d >= R) return;
      n++;
      if (!src && d < R * 0.45) hurtCar(kind, o, 0, true, d * 0.04, false, from);
      else hurtCar(kind, o, (src ? 400 : 300) * (1 - d / R), false, 0, !src, from);
      // and it is shoved away, rocking on its springs
      if (kind === 'traffic' && !o.driven && d > 0.5) {
        const k = 11 * (1 - d / R); if (k > 1.5) trafficSystem.barge(o, ((cx - x) / d) * k, ((cz - z) / d) * k, (Math.random() - 0.5) * k * 0.35);
        o.rollVel += (Math.random() < 0.5 ? -1 : 1) * k * 0.28; o.pitchVel += (Math.random() - 0.5) * k * 0.2;
      } else if (kind === 'own' && ownDriven(o) && d > 0.5) { const k = 6 * (1 - d / R); car.vx = (car.vx || 0) + ((cx - x) / d) * k; car.vz = (car.vz || 0) + ((cz - z) / d) * k; car.rollVel = (car.rollVel || 0) + k * 0.3; }
    };
    for (const v of trafficSystem.cars) if (!v.burnt && (v.driven || v.edge || v.parked)) one('traffic', v, v.x, v.z);
    for (const p of wanted ? wanted.allCars() : []) one('police', p, p.position.x, p.position.z);
    for (const sh of shownCars) one('shown', sh, sh.x, sh.z);
    if (sports.ready && sports.mesh?.parent) { const dr = ownDriven(sports); one('own', sports, dr ? car.position.x : sports.x, dr ? car.position.z : sports.z); }
    if (!taxiWreck && (taxiClone || riding === 'taxi' || lastRide === 'taxi')) one('own', taxiKey, taxiClone ? taxiClone.position.x : car.position.x, taxiClone ? taxiClone.position.z : car.position.z);
    return n;
  }
  function stepCars(dt) {
    for (let i = blastQ.length - 1; i >= 0; i--) { const q = blastQ[i]; q.t -= dt; if (q.t <= 0) { blastQ.splice(i, 1); detonate(q.s); } }
    let fireNear = null;
    for (const s of carSubs.values()) {
      const o = s.o;
      if (s.kind === 'traffic' && (o.carGen || 0) !== s.gen) { carSubs.delete(o); continue; } // (recycled into the traffic: whole again)
      if (s.stage === 3) { if (!wrecks.has(o)) carSubs.delete(o); continue; } // (js/car-wreck.js has it)
      if (s.stage < 1) continue;
      subPos(s);
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), bx = s.x + fx * 1.3, bz = s.z + fz * 1.3, by = s.y + 0.95;
      s.puffT -= dt;
      if (s.puffT <= 0) { s.puffT = (s.stage === 2 ? 0.1 : 0.2) * (cfx.fx.low ? 1.4 : 1) * Math.max(1, burningNow() / 2); cfx.puff(bx, by, bz, s.stage === 2 ? 1.3 : 0.8, s.stage === 2 ? 0.9 : 0.4, s.stage === 2 ? 2.4 : 1.8); }
      if (s.stage === 2) {
        s.flameT -= dt;
        if (s.flameT <= 0) { // tongues over the bonnet, the cabin and the boot
          s.flameT = 0.06;
          const a = Math.random() < 0.5 ? 1.4 : Math.random() < 0.6 ? 0.1 : -1.1;
          cfx.flame(s.x + fx * a, s.y + 1.0 + Math.random() * 0.8, s.z + fz * a, 3.4);
        }
        fireNear = s;
        s.burnT += dt;
        if (s.burnT >= BURN_TIME && !s.queued) detonate(s);
      }
    }
    wrecks.update(dt);
    const embers = fireNear ? null : wrecks.burning; if (embers) fireNear = { x: embers.b.p[0], y: embers.b.floor, z: embers.b.p[2] };
    if (fireNear) cfx.setFire(fireNear.x, fireNear.y, fireNear.z); else cfx.setFire(null);
    if (taxiWreck > 0) {
      taxiWreck -= dt;
      if (taxiWreck <= 0) { taxiWreck = 0; if (riding === 'taxi' || lastRide === 'taxi') carMesh.visible = true; } // (the taxi is back, whole)
    }
    cfx.update(dt);
    shakeAmt = Math.max(0, shakeAmt - dt * 1.6);
  }
  function switchTo(i) {
    if (i === wi && armed) return;
    wi = i;
    armed = true;
    reloading = 0; queued = false;
    gun.resetScope();
    bloom = 0; // (a fresh weapon: no bloom)
    cooldown = Math.max(cooldown, 0.3); // (the draw)
    bang('draw');
    drawHud();
    showStrip();
  }
  function switchWeapon(d) {
    switchTo((wi + d + WEAPONS.length) % WEAPONS.length);
  }
  const selectSlot = (i) => { if (i >= 0 && i < WEAPONS.length) switchTo(i); };

  // ------------------------------------------------------------------------------------------------------------------
  // Health, the hostiles (js/combat.js) and dying
  // ------------------------------------------------------------------------------------------------------------------
  // 100 health; a hit takes 4-14 (what the hostile's gun does: js/weapons.js `npc.dmg`); 6 s without a hit and it comes
  // back at 5 a second. At 0: WASTED. On a job that fails it and puts you back at the job's start marker; otherwise you
  // wake where you fell, a little poorer, with the police off you.
  const HP_MAX = 100;
  let hp = HP_MAX, lastHurt = -99, hurtGlow = 0, dying = null, hpShown = -1;
  const elHp = div('gp-hp');
  elHp.innerHTML = '<i></i><span>HEALTH</span>';
  const elHpFill = elHp.firstChild;
  // The shield (GASShooter's Shield / MaxShield / ShieldRegenRate): hits spend it before health; SHIELD_DELAY s after the
  // last hit it refills at SHIELD_REGEN a second. Refilled with health on respawn.
  const SHIELD_MAX = 50, SHIELD_DELAY = 4, SHIELD_REGEN = 10;
  let shield = SHIELD_MAX, shieldShown = -1;
  const elShield = div('gp-shield');
  elShield.innerHTML = '<i></i>';
  const elShieldFill = elShield.firstChild;
  const elHeadshot = div('gp-headshot');
  elHeadshot.textContent = 'HEADSHOT';
  const elHurt = div('gp-hurt');
  const elWasted = div('gp-wasted');
  elWasted.innerHTML = '<b>WASTED</b><small></small>';
  const document_ = document.body.classList;
  function hurtPlayer(dmg, fromX, fromZ) {
    if (dying || dmg <= 0 || missionSystem?.combatGrace > 0 || document_.contains('cinematic') || document_.contains('in-room')) return;
    const soak = Math.min(shield, dmg);
    shield -= soak;
    hp = Math.max(0, hp - (dmg - soak));
    lastHurt = clock;
    hurtGlow = Math.min(1, hurtGlow + 0.45);
    bang('hurt');
    if (fromX !== undefined) cast?.flinch?.(Math.sign(Math.sin(Math.atan2(fromX - person.position.x, fromZ - person.position.z) - person.heading)) || 1);
    else cast?.flinch?.();
    if (hp <= 0) die();
  }
  // a long fall hurts (js/parkour.js: nothing under 8 m) but never kills: it leaves at least 5 hp
  cm.setFallListener?.((dmg) => hurtPlayer(Math.min(dmg, Math.max(0, hp + shield - 5))));
  // no jumping or climbing while a sequence holds the player (getting into a car, dying)
  cm.jumpGate = () => !!(seq || approach || halted || dying);
  function die() {
    const onJob = !!missionSystem?.onJob;
    if (cm.activeMode === 'car' || cm.activeMode === 'cyclist') leaveCarNow();
    triggerHeld = false;
    gun.dropAim();
    dying = { t: 0, x: person.position.x, y: person.position.y, z: person.position.z, h: person.heading, onJob };
    elWasted.querySelector('small').textContent = onJob ? 'The job is lost' : '';
  }
  function respawn() {
    const d = dying;
    dying = null;
    cast?.setPlayerPose(null);
    combat.clear();
    for (const r of rockets.splice(0)) scene.remove(r.m);
    let spot = { x: d.x, z: d.z, h: d.h };
    if (d.onJob) {
      const s = missionSystem.respawnSpot?.();
      if (s) spot = { x: s.x, z: s.z, h: d.h };
      missionSystem.failJob?.('You were shot.');
    } else {
      const money = missionSystem?.money ?? 0;
      const fee = Math.min(500, Math.round((money * 0.08) / 10) * 10);
      if (fee > 0) missionSystem.addMoney(-fee);
      wanted?.reset?.();
    }
    const out = cm.teleportActiveTo(spot.x, spot.z, spot.h);
    cameraSystem.resetForTeleport?.();
    hp = HP_MAX;
    shield = SHIELD_MAX;
    lastHurt = -99;
    ammo.forEach((_, i) => { ammo[i] = WEAPONS[i].mag; });
    reloading = 0;
    return out;
  }
  function stepHealth(dt) {
    hurtGlow = Math.max(0, hurtGlow - dt * 0.9);
    elHurt.style.opacity = String(Math.min(0.85, hurtGlow + (hp < 30 ? 0.18 + 0.08 * Math.sin(clock * 6) : 0)));
    if (dying) {
      dying.t += dt;
      person.position.set(dying.x, dying.y, dying.z);
      person.speed = 0;
      cast?.setPlayerPose({ x: dying.x, y: dying.y, z: dying.z, heading: dying.h, anim: 'die', timeScale: 1, fade: 0.12, fall: smooth(dying.t / 0.55) });
      const k = Math.min(1, Math.max(0, (dying.t - 0.5) / 1.5));
      elWasted.style.opacity = String(k);
      elWasted.hidden = false;
      if (dying.t > 3.6) respawn();
      return;
    }
    if (!elWasted.hidden) {
      elWasted.style.opacity = String(Math.max(0, +elWasted.style.opacity - dt * 1.5));
      if (+elWasted.style.opacity <= 0) elWasted.hidden = true;
    }
    if (clock - lastHurt > 6 && hp < HP_MAX) hp = Math.min(HP_MAX, hp + 5 * dt);
    if (clock - lastHurt > SHIELD_DELAY && shield < SHIELD_MAX) shield = Math.min(SHIELD_MAX, shield + SHIELD_REGEN * dt);
    const sh = Math.round(shield);
    if (sh !== shieldShown) { shieldShown = sh; elShieldFill.style.width = `${(sh / SHIELD_MAX) * 100}%`; }
    const shown = Math.round(hp);
    if (shown !== hpShown) {
      hpShown = shown;
      elHpFill.style.width = `${shown}%`;
      elHp.classList.toggle('low', shown < 30);
    }
    elHp.hidden = !(cm.activeMode === 'person' || cm.activeMode === 'car') || (hp >= HP_MAX && shield >= SHIELD_MAX && clock - lastHurt > 4 && !combat.alive);
    elShield.hidden = elHp.hidden;
  }
  // the aim accuracy test (js/aim-test.js): `calm` holds the hostiles' fire, `pre(dt)` runs at the top of each frame
  const testHooks = { calm: false, pre: null, crossNDC };
  const world = {
    player() {
      const inCar = cm.activeMode === 'car';
      const e = inCar ? car : person;
      return { x: e.position.x, y: e.position.y, z: e.position.z, speed: Math.abs(e.speed || 0), inCar, dead: !!dying };
    },
    // no shooting at you in a cut scene or with a choice up, in the intro, or indoors
    holdFire: () => !!missionSystem?.busy || missionSystem?.combatGrace > 0 || document_.contains('cutscene') || document_.contains('cinematic') || document_.contains('in-room') || !!dying || testHooks.calm,
    hurtPlayer,
    // a hostile's bullet that hit the player's car (js/combat.js): the car takes it
    playerCarShot(h) { hurtPlayersCar(8); const root = api.activeBody?.(); if (root) api.carHit?.({ root, pos: car.position, heading: car.heading, x: h.x, y: h.y, z: h.z }); }
  };
  // the on-foot AI's paths round buildings (js/navmesh.js: Recast, built lazily round the fight)
  const nav = createNavigation({ cm, scene });
  const combat = createCombat({ cm, cast, trafficSystem, trace, fx, world, nav });

  // ------------------------------------------------------------------------------------------------------------------
  // Talking
  // ------------------------------------------------------------------------------------------------------------------
  let chat = null; // { p, lines: [[who, text], ...], k, t }
  // the film-style scene when you talk to someone (js/street-talk.js); the speech bubbles are kept for when their model isn't in yet
  const streetTalk = cast ? createStreetTalk({ scene, cm, cameraSystem, cast, trafficSystem, voices, missionSystem }) : null;
  function nearestPed(maxDist) {
    const p = person.position;
    let best = null, bd = maxDist;
    for (const q of trafficSystem.peds) {
      if (!q.placed || q.dead) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  function talk() {
    if (missionSystem?.busy || document.body.classList.contains('in-room')) return; // not during a cut scene or with a choice up, nor indoors
    if (cm.activeMode !== 'person' || seq || streetTalk?.active) return;
    if (api.laneway?.interact()) return; // (js/laneway-life.js)
    const q = nearestPed(TALK_REACH);
    if (!q) return;
    person.heading = Math.atan2(q.x - person.position.x, q.z - person.position.z);
    if (armed && cm.ads) {
      // a hold-up
      const cash = 20 + Math.floor(Math.random() * 10) * 10;
      if (streetTalk?.start(q, { mug: true, cash, defy: Math.random() < 0.25 })) {
        missionSystem?.onTalk?.(true);
        wanted?.crime('robbery', q.x, q.z);
        return;
      }
      trafficSystem.talkToPed(q, person.position.x, person.position.z, 1.5);
      const plea = voices?.localLine(q, 'plead');
      chat = { p: q, lines: [['You', 'Wallet. Now.'], ['Local', plea ? plea.text : `Alright, alright! Take it, $${cash}, just don't shoot!`, plea && Math.max(2.6, plea.duration + 0.6), plea && plea.play]], k: 0, t: 0 };
      missionSystem?.addMoney?.(cash);
      missionSystem?.onTalk?.(true);
      wanted?.crime('robbery', q.x, q.z);
      setTimeout(() => trafficSystem.scarePeds(q.x, q.z, 6, 10), 2600);
      return;
    }
    if (streetTalk?.start(q, { greeting: GREETINGS[Math.floor(Math.random() * GREETINGS.length)], line: LINES[Math.floor(Math.random() * LINES.length)] })) {
      missionSystem?.onTalk?.(false);
      return;
    }
    trafficSystem.talkToPed(q, person.position.x, person.position.z, 7);
    missionSystem?.onTalk?.(false);
    // a recorded line in their voice when there is one (its length sets the bubble's), else a written one
    const voiced = voices?.talkLine(q);
    const line = voiced ? voiced.text : LINES[Math.floor(Math.random() * LINES.length)];
    chat = { p: q, lines: [['You', GREETINGS[Math.floor(Math.random() * GREETINGS.length)]], ['Local', line, voiced && Math.max(2.6, voiced.duration + 0.6), voiced && voiced.play]], k: 0, t: 0 };
  }
  const _v3 = new THREE.Vector3();
  function placeBubble(x, y, z) {
    _v3.set(x, y, z).project(cameraSystem.camera);
    if (_v3.z > 1 || Math.abs(_v3.x) > 1.2 || Math.abs(_v3.y) > 1.2) { elSay.hidden = true; return; }
    elSay.style.left = `${((_v3.x + 1) / 2) * window.innerWidth}px`;
    elSay.style.top = `${((1 - _v3.y) / 2) * window.innerHeight - 8}px`;
    elSay.hidden = false;
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Input
  // ------------------------------------------------------------------------------------------------------------------
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');
  window.addEventListener('keydown', (e) => {
    if (typing(e) || e.repeat || api.beast?.active) return;
    switch (e.code) {
      case 'KeyF':
        if (cm.activeMode === 'car') exitCar();
        else if (api.beast?.active) return;
        else if (api.beast?.offer()) api.beast.run();
        else if (cm.activeMode === 'person') tryEnter();
        else if (cm.activeMode === 'cyclist') api.bicycles?.dismount();
        else if (cm.activeMode === 'jetski') api.jetskis?.dismount();
        break;
      case 'KeyT':
        talk();
        break;
      case 'KeyB':
        honk(true);
        break;
      case 'KeyJ':
        pull();
        break;
      case 'Tab':
        e.preventDefault();
        switchWeapon(e.shiftKey ? -1 : 1);
        break;
      case 'KeyG':
        armed = !armed;
        drawHud();
        break;
      case 'KeyR':
        startReload();
        break;
    }
  });
  // 1-8 pick a weapon on foot (Shift+1-6 stay the mode and camera keys; before main.js's mode and camera keys see them; with a choice up they pick the answer)
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || typing(e) || cm.activeMode !== 'person' || document.body.classList.contains('vehicle-picker-open') || missionSystem?.busy || document.body.classList.contains('cinematic')) return;
    const m = /^Digit([1-8])$/.exec(e.code);
    if (!m) return;
    e.stopImmediatePropagation();
    if (!dying) selectSlot(+m[1] - 1);
  }, true);
  // the GUN button: a tap cycles the weapon, a long press holds the strip open to pick one (it fades 1.5 s after you let go)
  let gunHold = 0, gunLong = false;
  gunBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    gunLong = false;
    clearTimeout(gunHold);
    gunHold = setTimeout(() => { gunLong = true; showStrip(true); }, 450);
  });
  const gunUp = () => {
    if (!gunHold) return;
    clearTimeout(gunHold); gunHold = 0;
    if (gunLong) showStrip(); else switchWeapon(1);
    gunLong = false;
  };
  gunBtn.addEventListener('pointerup', gunUp);
  gunBtn.addEventListener('pointercancel', () => { clearTimeout(gunHold); gunHold = 0; if (gunLong) showStrip(); gunLong = false; });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyJ') triggerHeld = false; if (e.code === 'KeyB') honk(false); });
  // the horn: B (held) in a car, or the HORN button on touch screens; people just ahead of a moving car take the hint
  function honk(on) {
    if (on && cm.activeMode !== 'car') return;
    if (on) window.dispatchEvent(new Event('mp-horn')); // (js/multiplayer.js)
    sounds.horn(on);
  }
  window.addEventListener('blur', () => honk(false));
  hornBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); honk(true); });
  hornBtn.addEventListener('pointerup', () => honk(false));
  hornBtn.addEventListener('pointercancel', () => honk(false));
  const canvas = renderer.domElement;
  // (the mouse itself, aiming and firing with it: js/gun-aim.js)
  // Touch: drag anywhere on the view (not on a button or the stick) to look and aim; the FIRE button shoots
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !looking() || touchDrag || !armed) return;
    touchDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    assistCone = 0.06; // a finger is rough: a gentle magnet (about 3 degrees), only when nobody is under the crosshair
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!touchDrag || e.pointerId !== touchDrag.id) return;
    const dx = e.clientX - touchDrag.x, dy = e.clientY - touchDrag.y;
    touchDrag.x = e.clientX; touchDrag.y = e.clientY;
    if (looking()) gun.turnTouch(dx, dy);
  });
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, (e) => { if (touchDrag && e.pointerId === touchDrag.id) touchDrag = null; });
  // Q holds the sights up, as the right mouse button does
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyQ' && !typing(e) && looking()) gun.held.key = true; });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyQ') gun.held.key = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // the mouse wheel changes weapon on foot (one step per notch; a trackpad's stream of small deltas is collected first)
  let wheelAcc = 0, wheelT = 0;
  // (in a car the same wheel steps the radio station instead: js/music.js)
  canvas.addEventListener('wheel', (e) => {
    const mode = cm.activeMode;
    if (mode !== 'person' && mode !== 'car') return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelT > 250) wheelAcc = 0;
    wheelT = now; wheelAcc += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(wheelAcc) >= 60) {
      if (mode === 'person' && gun.wheel(Math.sign(wheelAcc), WEAPONS[wi])) { wheelAcc = 0; return; } // (through a scope: its power)
      if (mode === 'car') window.__city?.music?.nextStation?.(Math.sign(wheelAcc)); else switchWeapon(Math.sign(wheelAcc));
      wheelAcc = 0; wheelT = now + 120;
    }
  }, { passive: false });
  fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); assistCone = 0.06; pull(); });
  fireBtn.addEventListener('pointerup', () => { triggerHeld = false; });
  fireBtn.addEventListener('pointercancel', () => { triggerHeld = false; });
  fireBtn.addEventListener('pointerleave', () => { triggerHeld = false; });
  elPrompt.addEventListener('click', () => {
    if (elPrompt.dataset.act === 'roll') api.beast?.run();
    else if (elPrompt.dataset.act === 'enter') tryEnter();
    else if (elPrompt.dataset.act === 'exit') { if (cm.activeMode === 'cyclist') api.bicycles?.dismount(); else if (cm.activeMode === 'jetski') api.jetskis?.dismount(); else exitCar(); }
    else if (elPrompt.dataset.act === 'talk') talk();
  });

  // ------------------------------------------------------------------------------------------------------------------
  // Frame
  // ------------------------------------------------------------------------------------------------------------------
  let skyDt = 0.016;
  // First thing in a frame (js/main.js, before the player moves and is posed): where the view and the gun point, and any
  // shots of held fire. Everything after it, the body, the arms and the camera, uses this frame's aim
  function preUpdate(dt) {
    lookDone = true;
    const w = WEAPONS[wi], first = false, can = looking(), menu = can && menuUp();
    // a menu, a car or a cut scene gets the mouse; it's taken back afterwards if the player hadn't let go of it with Esc
    if (gun.locked && (!can || menu)) gun.release();
    else if (can && !menu && !gun.locked && gun.wantsMouse) gun.recapture();
    const ready = reloading <= 0 && !person.airborne && !person.move && !cm.water?.active;
    const ads = gun.update(dt, { allowed: can, armed: armed && !cm.water?.active, weapon: w, ready, first, touch: !!touchDrag });
    const V = gun.view;
    raisedT = Math.max(0, raisedT - dt);
    cm.ads = ads;
    cm.aiming = V.on && !person.move && !cm.water?.active && (ads || V.first || (armed && !w.melee && raisedT > 0)); // (the body faces the view and steps any way)
    cm.aimYaw = V.yaw;
    cm.aimPitch = V.on ? V.pitch : 0;
    cm.aimSpeed = ads ? w.adsSpeed ?? 2.4 : cm.keys.sprint && raisedT <= 0 ? 6.6 : 4.2;
    if ((triggerHeld && w.auto) || queued) fire();
    const up = V.on && armed && (ads || raisedT > 0 || V.first);
    // the gun in the player's hands (js/people.js): up while aiming or just after a shot, at their side otherwise
    const talking = document_.contains('cinematic') && !document_.contains('holdup') && !streetTalk?.aiming; // (nobody holds a gun through a chat)
    cast?.setPlayerWeapon({ id: w.id, armed: armed && !talking && cm.activeMode === 'person' && !seq && !stepOut && !dying, aiming: up || !!streetTalk?.aiming,
      yaw: up ? V.yaw : person.heading, pitch: up ? V.pitch : 0,
      punch: punchT > 0 ? 1 - punchT / 0.3 : 0, punchLeft, kick: kickNow, reload: reloading > 0 && w.reload > 0 ? 1 - reloading / w.reload : 0 });
    cast?.hidePlayer?.(V.on && (V.first || V.scoped));
    kickNow = false;
  }
  // After the camera is placed: the gun in first person, a blast's shake, the crosshair and the scope
  let shakeT = 0, tipShown = null;
  function postCamera(dt) {
    const V = gun.view, w = WEAPONS[wi], cam = cameraSystem.camera;
    if (shakeAmt > 0.02 && !V.scoped) {
      // (a blast: a few smooth swings that die away, not a new place every frame)
      shakeT += dt;
      const a = Math.min(1.6, shakeAmt) * 0.13;
      cam.position.x += Math.sin(shakeT * 31) * a; cam.position.y += Math.sin(shakeT * 37 + 1) * a; cam.position.z += Math.sin(shakeT * 29 + 2) * a;
    } else shakeT = 0;
    viewmodel.update(dt, { on: V.on && V.first && !V.scoped && armed && !w.melee && looking(), id: w.id, k: V.k, yaw: V.yaw, pitch: V.pitch, speed: Math.abs(person.speed), sprint: !!cm.keys.sprint && Math.abs(person.speed) > 5 && raisedT <= 0,
      air: !!person.airborne, reload: reloading > 0 && w.reload > 0 ? 1 - reloading / w.reload : 0, fired: firedNow });
    // Read-only presentation of the existing reload timer (no new input or gameplay).
    reloadCue.update(freeOnFoot() && !menuUp() && armed && !w.melee && w.reload > 0,
      reloading > 0 && w.reload > 0 ? 1 - reloading / w.reload : null);
    firedNow = false;
    const cross = V.on && armed && looking() && !V.scoped;
    const tip = !looking() ? '' : gun.locked ? 'Press <b>Esc</b> for the menus' : menuUp() ? '' : 'Click the game to play. The menus are at the top';
    if (tip !== tipShown) { tipShown = tip; elMouse.innerHTML = tip; elMouse.hidden = !tip; }
    if (elCross.hidden === cross) elCross.hidden = !cross;
    if (elScope.hidden === V.scoped) elScope.hidden = !V.scoped;
    body.toggle('scoped', V.scoped); body.toggle('first-person', V.on && V.first);
    if (V.scoped) { const t = `${(Math.tan((58 * Math.PI) / 360) / Math.tan((V.fov * Math.PI) / 360)).toFixed(0)}x`; if (elScope.lastChild.textContent !== t) elScope.lastChild.textContent = t; }
    if (cross) {
      const px = (Math.tan(spreadNow()) / Math.tan((cam.fov * Math.PI) / 360)) * window.innerHeight * 0.5;
      elCross.style.setProperty('--g', `${Math.max(3, Math.min(window.innerHeight * 0.3, px)).toFixed(1)}px`);
      elCross.classList.toggle('ads', V.k > 0.5);
    }
  }
  function update(dt) {
    if (!lookDone) preUpdate(dt); // (scripted checks step this alone)
    lookDone = false;
    clock += dt;
    skyDt = dt;
    streetTalk?.update(dt);
    testHooks.pre?.(dt);
    cooldown = Math.max(-0.03, cooldown - dt);
    stepRockets(dt);
    marks.update();
    stepCars(dt);
    if (punchT > 0) punchT = Math.max(0, punchT - dt);
    if (punchPending > 0 && (punchPending -= dt) <= 0) punchLands();
    stepHealth(dt);
    combat.update(dt);
    if (reloading > 0) {
      reloading -= dt;
      if (reloading <= 0) ammo[wi] = WEAPONS[wi].mag;
    }
    const onFoot = cm.activeMode === 'person' && !api.beast?.active;
    elAim.classList.toggle('on', onFoot && armed && document.body.classList.contains('touch-enabled'));
    elAim.classList.toggle('held', gun.held.button);
    if (hitMarkT > 0 && (hitMarkT -= dt) <= 0) elHit.className = 'gp-hit';
    if (headshotT > 0 && (headshotT -= dt) <= 0) elHeadshot.classList.remove('on');
    // the bloom fades once the trigger has been let go for 1.5 shots
    darts.update(dt);
    if (bloom > 0 && clock - lastFireT > WEAPONS[wi].rate * 1.5) bloom = Math.max(0, bloom - (WEAPONS[wi].bloom?.max || bloom) / BLOOM_FADE * dt);
    gunBtn.classList.toggle('on', onFoot);

    // a car in the traffic the player is going for, braking to a stop
    if (halted) {
      const v = halted.v;
      if (!v.parked || v.driven) halted = null;
      else {
        halted.s = Math.max(0, halted.s - 8 * dt);
        const yaw = v.yaw + (v.yawOffset || 0);
        v.x += Math.sin(yaw) * halted.s * dt;
        v.z += Math.cos(yaw) * halted.s * dt;
        if (halted.s <= 0) halted = null;
      }
    }
    // walking to a car's door, then in
    if (approach) {
      const anyKey = cm.keys.forward || cm.keys.backward || cm.keys.left || cm.keys.right;
      if (!onFoot || (anyKey && !approach.slide)) { if (approach.slide) cast?.setPlayerPose(null); approach = null; }
      else if (approach.slide) stepSlide(dt);
      else {
        const r = approach.ride, wp = approach.way[0], still = !(halted && halted.v === r.v);
        // the target moves if it's a car in traffic: follow its door
        if (r.kind === 'traffic') Object.assign(r.door, doorOf(r.v.x, r.v.z, r.v.yaw));
        const to = wp ? besideCar(carPose(r), wp.along, wp.out) : r.door;
        const dx = to.x - person.position.x, dz = to.z - person.position.z, d = Math.hypot(dx, dz);
        approach.t += dt;
        // (at the door once the car has stopped; or, if something's in the way, after a few seconds whatever)
        if (wp && (d < 0.45 || approach.t > 4)) {
          if (!wp.slide) { approach.way.shift(); approach.t = 0; }
          else if (still) { approach.way.shift(); approach.slide = { ...wp.slide, along: wp.along, t: 0 }; }
          else { person.speed = 0; person.heading = carPose(r).h - Math.PI / 2; }
        } else if (!wp && ((d < 0.7 && still) || approach.t > 4)) board(r);
        else if (!wp && d < 0.7) { person.speed = 0; person.heading = Math.atan2(dx, dz); }
        else {
          person.heading = Math.atan2(dx, dz);
          const sp = Math.min(4.3, d * 3);
          person.speed = sp;
          person.position.x += (dx / d) * sp * dt;
          person.position.z += (dz / d) * sp * dt;
        }
      }
    }
    // getting in: on a timer, so it always ends. Something else moving the player (a teleport, a mission) or changing
    // the mode calls it off
    if (seq) {
      const r = seq.r;
      const moved = Math.hypot(person.position.x - seq.px, person.position.z - seq.pz) > 2.5;
      const carGone = r.kind === 'traffic' && (r.v.driven || r.v.edge || !r.v.parked);
      if (!onFoot || moved || carGone) endSeq();
      else stepSeq(dt);
    }
    // getting out: up out of the seat to beside the door (a key, or anything moving the player, ends it at once)
    if (stepOut) {
      const so = stepOut;
      so.t += dt;
      const anyKey = cm.keys.forward || cm.keys.backward || cm.keys.left || cm.keys.right;
      if (!onFoot || anyKey || so.t >= STEP_OUT_TIME || Math.hypot(person.position.x - so.door.x, person.position.z - so.door.z) > 1) {
        stepOut = null;
        cast?.setPlayerPose(null);
      } else {
        const k = smooth((so.t - 0.15) / (STEP_OUT_TIME - 0.15));
        cast?.setPlayerPose({ x: lerp(so.seat.x, so.door.x, k), y: person.position.y, z: lerp(so.seat.z, so.door.z, k), heading: so.h, anim: k < 0.7 ? 'sit' : 'idle' }); // (up only once clear of the body)
      }
    }
    carjack.step(dt);
    if (jacked && !carjack.victims.includes(jacked)) jacked = null;

    // the sports car, driven: where the car physics puts it, tilting over kerbs and with the chassis, wheels turning
    if (riding === 'sports' && cm.activeMode === 'car' && sports.mesh) {
      const m = sports.mesh;
      m.position.set(car.position.x, car.position.y + (car.heaveY || 0), car.position.z);
      m.rotation.set((car.kerbPitch || 0) + (car.chassisPivot ? car.chassisPivot.rotation.x : 0), car.heading,
        (car.kerbRoll || 0) + (car.chassisPivot ? car.chassisPivot.rotation.z : 0));
      m.updateMatrixWorld(true);
      for (const [n, w] of Object.entries(sports.wheels)) {
        if (!n.startsWith('steer')) w.rotation.x = car.wheelSpin || 0; // ('steer*': a bike's bars and fork turn only)
        if (n.startsWith('wheel-front') || n.startsWith('steer')) w.rotation.y = car.steerAngle || 0;
      }
      m.userData.ride?.(car, dt, cm.keys);
      // a car with its own lamps (js/skyline-mustang.js): brake lights on the footbrake or the handbrake
      m.userData.drive?.({ brake: Math.max((car.carState?.value.x || 0) % 2, cm.keys.up ? 1 : 0), reverse: car.speed < -0.2 ? 1 : 0 });
      sports.x = car.position.x; sports.z = car.position.z; sports.heading = car.heading;
    }
    // an open-topped car (js/rcc-cars.js: root.userData.driver) shows the player's own rig at the wheel, hands on it
    const me = sports.mesh?.userData.atWheel;
    if (me) {
      me.visible = riding === 'sports' && cm.activeMode === 'car' && !seq;
      if (me.visible && !me.userData.fitted && cast?.driverSource) {
        fitCallum(me, cast.driverSource);
        me.userData.fitted = true;
      }
    }
    const dv = riding === 'sports' && cm.activeMode === 'car' && sports.mesh && !seq && sports.mesh.userData.driver;
    const taxiDriver = carMesh.getObjectByName('CabinDriver');
    if (taxiDriver) taxiDriver.visible = riding === 'taxi' && cm.activeMode === 'car' && !seq;
    const closed = !dv && cm.activeMode === 'car' && !seq && (riding === 'sports' ? me : riding === 'taxi' ? taxiDriver : null);
    const crewActive = !!(crew && riding === 'sports' && sports.def.id === crew.car && cm.activeMode === 'car' && sports.mesh && cast?.setRider);
    if (dv && cast?.setRider) {
      dv.spin.rotation.z = -(car.steerAngle || 0) * 4;
      sports.mesh.updateMatrixWorld(true);
      cast.setRider('player-car', cast.playerModel, { parent: dv.seat, seat: dv.hip, grips: dv.grips, dt, plain: true });
      driverShown = true;
    } else if (closed && QUALITY !== 'low' && !IS_MOBILE && cast?.setRider) {
      const pose = closedDriverPose(closed, dt);
      const fitted = !!(pose && cast.setRider('player-car', cast.playerModel, pose));
      if (!fitted && driverShown) cast.setRider('player-car', null, null);
      driverShown = fitted;
      // Leave the cheap occupant in place until the actual rig is available.
      if (driverShown) closed.visible = false;
    } else if (driverShown) { cast?.setRider('player-car', null, null); driverShown = false; }
    // a mission's passenger, in the left seat
    if (!crewActive && passenger && riding === 'sports' && sports.def.id === passenger.car && cm.activeMode === 'car' && sports.mesh && cast?.setRider) {
      sports.mesh.updateMatrixWorld(true);
      cast.setRider('passenger', passenger.id, { parent: sports.mesh, seat: PASSENGER_SEAT[passenger.car] || PASSENGER_SEAT.sedan, inCar: passenger.car !== 'strainger', dt, plain: true });
      passengerShown = true;
    } else if (passengerShown) { cast?.setRider('passenger', null, null); passengerShown = false; }

    if (crewActive) {
      sports.mesh.updateMatrixWorld(true);
      crew.list.forEach((q, i) => {
        const key = `crew${i}`, isDriver = q.id === cast.playerModel;
        // There is only one Callum: use the fitted wheel rig if ready, else the crew's seated actor.
        if (isDriver && driverShown) { cast.setRider(key, null, null); return; }
        const ready = cast.setRider(key, q.id, { parent: sports.mesh, seat: q.seat, inCar: true, dt, plain: true });
        if (isDriver && ready && me) me.visible = false;
      });
      crewShown = crew.list.length;
    } else if (crewShown) { for (let i = 0; i < crewShown; i++) cast?.setRider(`crew${i}`, null, null); crewShown = 0; }

    // the speedo, while driving
    const drivingNow = cm.activeMode === 'car';
    speedo.classList.toggle('on', drivingNow);
    if (drivingNow) {
      const top = Math.round((((car.drive && car.drive.speed) || 50) * 3.6 / DISPLAY_DIV) / 20) * 20 + 20;
      drawTicks(top);
      const kmh = Math.abs(car.speed) * 3.6 / DISPLAY_DIV;
      const a = A0 + ((A1 - A0) * Math.min(kmh, top)) / top;
      needle.setAttribute('transform', `rotate(${a + 90})`);
      num.textContent = String(Math.round(kmh));
    }
    // ruts in the grass behind the rear wheels, every 0.6 m
    if (drivingNow && car.onGrass && Math.hypot(car.position.x - rutLastX, car.position.z - rutLastZ) > 0.6) {
      rutLastX = car.position.x;
      rutLastZ = car.position.z;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading), lx = Math.cos(car.heading), lz = -Math.sin(car.heading);
      rutQ.setFromAxisAngle(UPV, car.heading);
      for (const side of [0.78, -0.78]) {
        const rx = car.position.x - fx * 1.3 + lx * side, rz = car.position.z - fz * 1.3 + lz * side;
        rutP.set(rx, terrainHeight(rx, rz) + (inAlbertPark(rx, rz) ? OPEN_PARK_LAWN_Y + 0.012 : 0.418), rz); // on the grass (over the hill under it): level ground in Albert Park, a raised lawn elsewhere
        rutMesh.setMatrixAt(rutNext, rutM.compose(rutP, rutQ, rutS));
        rutNext = (rutNext + 1) % RUTS;
        rutMesh.count = Math.min(RUTS, rutMesh.count + 1);
      }
      rutMesh.instanceMatrix.needsUpdate = true;
    }

    // effects
    for (const f of flashes) if (f.visible) { f.userData.t -= dt; if (f.userData.t <= 0) f.visible = false; }
    for (const tr of tracers) if (tr.visible) { const u = tr.userData; if (u.s - TRACER_LEN >= u.len) tr.visible = false; else { u.s += TRACER_SPEED * dt; drawTracer(tr); } }
    for (const sp of sparks) if (sp.visible) { sp.userData.t -= dt; if (sp.userData.t <= 0) sp.visible = false; }

    // chat bubbles over the speaker
    if (chat) {
      chat.t += dt;
      if (chat.t > (chat.lines[chat.k]?.[2] || 2.6)) { chat.k++; chat.t = 0; }
      if (chat.k !== chat.spoken && chat.k < chat.lines.length) { chat.spoken = chat.k; chat.lines[chat.k][3]?.(); }
      if (chat.k >= chat.lines.length) { chat = null; elSay.hidden = true; }
      else {
        const [who, text] = chat.lines[chat.k];
        elSay.innerHTML = '';
        const sm = document.createElement('small');
        sm.textContent = who;
        elSay.append(sm, document.createTextNode(text));
        const at = who === 'You' ? person.position : chat.p;
        placeBubble(at.x, (at.y ?? 0.2) + 2.1, at.z);
      }
    }

    // context prompt
    let act = '', label = '';
    const roll = api.beast?.offer();
    if (roll) { act = 'roll'; label = roll.label; }
    else if (onFoot && !approach && !seq && !document.body.classList.contains('in-room')) {
      const r = nearestRide();
      if (r && r.kind === 'traffic' && r.dist < 5 && cast) cast.preload([driverModel(r.v)]); // (whoever's driving, ready to be dragged out)
      const q = nearestPed(TALK_REACH);
      const lane = api.laneway?.offer();
      if (lane && !(r && r.dist < 2.5)) { act = 'talk'; label = lane; }
      else if (r && r.dist < 5 && (r.kind === 'jetski' || !cm.water?.active)) { act = 'enter'; label = r.kind === 'taxi' ? 'Get in your taxi' : r.kind === 'sports' ? `Drive the ${sports.def.name}` : r.kind === 'shown' ? `Drive the ${r.s.def.name}` : r.kind === 'bikie' ? 'Take the bike' : r.kind === 'bicycle' ? 'Get on the bicycle' : r.kind === 'jetski' ? 'Ride the jetski' : r.kind === 'police' ? 'Take the police car' : 'Take this car'; }
      else if (q && !chat && !streetTalk?.active && !cm.water?.active) { act = 'talk'; label = armed && cm.ads ? 'Rob them' : 'Talk'; if (q.castId) cast?.preload([q.castId]); }
    } else if (cm.activeMode === 'car' && Math.abs(car.speed) < 3) { act = 'exit'; label = 'Get out'; }
    else if (cm.activeMode === 'cyclist' && Math.abs(cm.entities.cyclist.speed) < 3 && !missionSystem?.busy) { act = 'exit'; label = 'Get off'; }
    else if (cm.activeMode === 'jetski' && Math.abs(cm.entities.jetski.speed) < 4) { act = 'exit'; label = 'Get off'; }
    if (elPrompt.dataset.act !== act) {
      elPrompt.dataset.act = act;
      elPrompt.innerHTML = '';
      if (act) {
        const k = document.createElement('kbd');
        k.textContent = act === 'talk' ? 'T' : 'F';
        elPrompt.append(k, document.createTextNode(label));
      }
    } else if (act && elPrompt.lastChild && elPrompt.lastChild.textContent !== label) elPrompt.lastChild.textContent = label;

    // weapon panel
    elWeapon.hidden = !onFoot || !!cm.water?.active;
    if (!onFoot) elSlots.classList.remove('show');
    fireBtn.classList.toggle('on', onFoot && armed && !cm.water?.active);
    hornBtn.classList.toggle('on', cm.activeMode === 'car');
    // the horn tip: once, after a second of real driving (not while parked at the start or in a cut scene); gone on getting out
    drivingFor = cm.activeMode === 'car' && Math.abs(car.speed) > 4 && !document.body.classList.contains('cinematic') ? drivingFor + skyDt : 0;
    if (!hornHinted && drivingFor > 1) {
      hornHinted = true;
      hornHint = document.body.classList.contains('touch-enabled') ? 'Hold the HORN button to sound the horn.' : 'Hold B to sound the horn.';
      missionSystem?.sub?.(hornHint, 3.5);
    }
    if (cm.activeMode !== 'car' && hornHint) { missionSystem?.clearSub?.(hornHint); hornHint = ''; }
    if (cm.activeMode !== 'car' && sounds.hornOn) sounds.horn(false);
    // tyres: sliding sideways, the handbrake, or hard on the brakes (Skyline Run's cars have a squeal of their own)
    if (cm.activeMode === 'car' && !skyCarOn()) {
      const slip = Math.abs((car.vx || 0) * Math.cos(car.heading) - (car.vz || 0) * Math.sin(car.heading)), v = Math.abs(car.speed);
      const lock = v > 7 && cm.keys.up ? 0.6 : car.speed > 11 && cm.keys.backward ? 0.45 : 0;
      sounds.tyres(car.airborne ? 0 : Math.max((slip - 2.2) / 6, lock) * (1 - 0.6 * (roadState.wet || 0)));
    } else if (sounds.squealing) sounds.tyres(0);
    if (car.nitroActive || sounds.nitroOn) sounds.nitro(car.nitroActive && cm.activeMode === 'car' ? 1 : 0, Math.abs(car.speed) / Math.max(1, (car.drive?.speed) || 50)); // N2O hiss (js/nitro.js)
    if (cm.activeMode === 'car') {
      const kk = cm.keys, hd = car.heading;
      skids.update(skyDt, { x: car.position.x, y: car.position.y, z: car.position.z, heading: hd, speed: car.speed,
        slipSpeed: (car.vx || 0) * Math.cos(hd) - (car.vz || 0) * Math.sin(hd), hand: !!kk.up,
        brake: car.speed > 1 ? !!kk.backward : car.speed < -1 ? !!kk.forward : false, wet: roadState.wet });
      skyFx.update(skyDt, { x: car.position.x, y: car.position.y, z: car.position.z, heading: hd, vx: car.vx || 0, vz: car.vz || 0, speed: car.speed,
        slipSpeed: (car.vx || 0) * Math.cos(hd) - (car.vz || 0) * Math.sin(hd), hand: !!kk.up, throttle: kk.forward ? 1 : 0,
        brake: car.speed > 1 ? !!kk.backward : false, wet: roadState.wet, night: lightingSystem?.uNightFactor?.value ?? 0, nitro: !!car.nitroActive,
        gear: skyAudio?.gear?.gear || 0, exhaust: skyCarOn() });
      if (cm._nitroFx) cm._nitroFx.replaced = true; // (the flames come from fx now, not the plain cones)
    } else { skids.update(skyDt, { speed: 0 }); skyFx.update(skyDt, null); }
    if (skyAudio) {
      const on = skyCarOn();
      car.skylineVoice = on && !skyAudio.failed; // (the generic engine voice stays quiet while this one plays)
      if (on) {
        const k = cm.keys, h = car.heading, sn = Math.sin(h), cs = Math.cos(h);
        const sideways = (car.vx || 0) * cs - (car.vz || 0) * sn;
        const thr = k.forward ? 1 : 0, back = k.backward ? 1 : 0;
        skyAudio.update(skyDt, { speed: car.speed, top: ((car.drive && car.drive.speed) || 50) * (car.nitroActive ? 1.2 : 1), heading: h, x: car.position.x, z: car.position.z,
          vx: car.vx || 0, vz: car.vz || 0, throttle: Math.max(thr, back * 0.4), brake: car.speed > 1 ? back : thr * (car.speed < -1 ? 1 : 0), hand: k.up ? 1 : 0,
          slipSpeed: sideways, nitro: !!car.nitroActive, wet: roadState.wet, rain: roadState.wet });
      } else skyAudio.stop(skyDt);
    }
    if (onFoot) drawHud();
  }

  /** When the HUD's mode buttons change mode: keep the cars consistent (main.js calls this first) */
  function beforeMode(mode) {
    if (internal || mode === cm.activeMode) return true;
    if (cm.activeMode === 'car' && mode !== 'car' && riding !== 'taxi') {
      parkCurrent();
      carMesh.visible = false;
    }
    if (mode === 'car') {
      // the car button goes back to the last car driven
      if (lastRide === 'sports' && sports.ready) { enterSports(); return false; }
      if (lastRide && typeof lastRide === 'object' && lastRide.parked && Math.hypot(lastRide.x - person.position.x, lastRide.z - person.position.z) < 300) {
        enterTrafficCar(lastRide);
        return false;
      }
      enterOwnTaxi();
      return false;
    }
    return true;
  }

  const api = {
    /** What the prompt on screen offers (gamepad B): the same as pressing F */
    useAct() { if (elPrompt.dataset.act) elPrompt.click(); },
    update, preUpdate, postCamera, gun, viewmodel, beforeMode,
    sayHint: (t) => missionSystem?.sub?.(t, 1.5),
    hurtCar, // (kind, car, damage, at once): for scripted checks
    tracer: (...a) => fx.tracer(...a), // (a friend's shot, js/multiplayer.js)
    /** Over the shoulder or through the eyes, on foot (V); remembered */
    weapons: WEAPONS,
    /** The street conversation's camera (main.js, after the follow camera) and its state (tests) */
    streetTalkCamera: (dt) => streetTalk?.applyCamera(dt) || false,
    streetTalk,
    get driving() { return driving(); },
    /** Every player car's handling by id ('taxi' is the controllers.js default, null here), for scripted handling checks */
    carDrives() { const o = { taxi: null }; for (const d of CUSTOM_CARS) o[d.id] = d.drive; return o; },
    get inSports() { return riding === 'sports' && cm.activeMode === 'car'; },
    /** The speedo's full scale for the car being driven (km/h) */
    skyAudio, skids, skyFx, bang,
    /** A collision event from the controller or traffic (js/main.js chains it): sparks if it involves the player's car */
    fxCollision(ev) { if (cm.activeMode === 'car' && (ev.a === car || ev.b === car)) skyFx.collision(ev, car); },
    get topSpeedKmh() { return cm.activeMode === 'car' ? Math.round(((car.drive && car.drive.speed) || 50) * 3.6 / DISPLAY_DIV / 10) * 10 + 20 : 0; },
    setEcho(on) { echoOn = !!on; },
    /** Everyone in car `car` while the player drives it: [{ id, seat: { x, y, z } }] (seats in the car's frame); null: as usual.
     *  Its tinted glass is thinned while they are aboard, so they are seen */
    setCrew(list, car) {
      for (const [m, was] of crew?.glass || []) m.material = was;
      crew = list ? { list, car, glass: [] } : null;
      if (!crew) return;
      cast?.preload?.(crew.list.map(q => q.id));
      const thin = () => {
        if (!crew) return;
        if (sports.def?.id !== crew.car || !sports.mesh) return void setTimeout(thin, 300); // (still loading)
        sports.mesh.traverse((o) => { if (o.isMesh && o.material?.name === 'Glass') { crew.glass.push([o, o.material]); o.material = o.material.clone(); o.material.opacity = 0.25; } });
      };
      thin();
    },
    /** A shot by somebody on the player's side (js/story/heat.js): tracer, flash, sound, marks on a police car; no damage.
     *  from the muzzle towards `to`; returns what it met */
    npcShot(from, to, sound = 'm4', dist = 0) {
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, L = Math.hypot(dx, dy, dz) || 1;
      const h = trace(from.x, from.y, from.z, dx / L, dy / L, dz / L, L, 0.4, true);
      fx.tracer(from.x, from.y, from.z, h.x, h.y, h.z); fx.flash(from.x, from.y, from.z); bang(sound, Math.max(4, dist));
      if (h.kind === 'pcar') glass(h, h.p, pursuerPose, h.y - h.p.position.y > 0.95);
      if (h.kind !== 'none') fx.spark(h.x, h.y, h.z);
      return h.kind === 'none';
    },
    summonSports, summon, cycleCar, pickCar, placeCar, leaveCarNow, showcase,
    // A scripted replacement belongs to the new scene, not the damaged car previously in the shared sports slot.
    async placeMissionCar(id, x, z, heading) {
      carSubs.delete(sports);
      for (let i = blastQ.length - 1; i >= 0; i--) if (blastQ[i].s.o === sports) blastQ.splice(i, 1);
      const def = await placeCar(id, x, z, heading);
      if (sports.mesh) sports.mesh.visible = true;
      return def;
    },
    /** Which of the player's own cars is being driven (CUSTOM_CARS id), or null */
    get sportsId() { return riding === 'sports' && cm.activeMode === 'car' ? sports.def.id : null; },
    /** Someone (a person id, js/people.js) in the passenger seat of the car `car` while the player drives it; null: nobody */
    setPassenger(id, carId = 'strainger') { passenger = id ? { id, car: carId } : null; if (id) cast?.preload?.([id]); },
    /** Straight into the driver's seat of one of the player's cars, put at (x, z) */
    async boardCar(id, x, z, heading) { leaveCarNow(); await placeCar(id, x, z, heading); enterSports(); },
    /** Every one of the player's parked cars as a box (sportsBox and each showcased car), for the player on foot */
    sportsBoxes() {
      const out = [];
      // (key, y, mass...: solid to cars too, js/vehicle-solids.js, and the traffic goes round them)
      const box = (key, x, y, z, yaw, halfL, halfW) => out.push({ key, kind: 'parked', x, y, z, yaw, halfL, halfW, speed: 0, mass: 1600, still: true });
      if (riding !== 'sports' && sports.mesh && sports.mesh.visible && sports.mesh.parent) box(sports, sports.x, sports.y, sports.z, sports.heading, 2.3, 0.95);
      for (const s of shownCars) if (s.root?.parent) box(s, s.x, s.y, s.z, s.heading, 2.4, 0.98);
      if (taxiClone && taxiClone.visible && taxiClone.parent) box(taxiClone, taxiClone.position.x, taxiClone.position.y, taxiClone.position.z, taxiClone.rotation.y, 2.25, 0.92);
      else if (cm.activeMode !== 'car' && !taxiClone && carMesh.visible) box(carMesh, car.position.x, car.position.y, car.position.z, car.heading, 2.25, 0.92); // (the taxi itself, left standing)
      out.push(...wrecks.boxes()); // (burnt-out police cars and cars of theirs)
      return out;
    },
    /** One of sportsBoxes(), stood somewhere else (a filmed scene wants its spot: js/story/clear-set.js). False: not one that moves */
    moveParked(box, x, z, heading) {
      const k = box.key, y = cm.getGroundHeight(x, z, 'car');
      if (k === sports) { Object.assign(sports, { x, y, z, heading, pitch: 0, roll: 0 }); placeSports(); }
      else if (shownCars.includes(k)) { Object.assign(k, { x, y, z, heading, pitch: 0, roll: 0 }); placeShown(k); }
      else if (k && k === taxiClone) { k.position.set(x, y, z); k.rotation.set(0, heading, 0); k.updateMatrixWorld(true); }
      else if (k === carMesh) { placeCarEntity(x, z, heading); carMesh.position.copy(car.position); carMesh.rotation.set(0, heading, 0); carMesh.updateMatrixWorld(true); }
      else return false;
      return true;
    },
    /** The body root drawn for the car being driven (js/car-damage.js hangs its panels on it); null for a car taken from the traffic */
    /** Shops (js/shops.js): what the player is driving { id, own, bodyType, isPolice, v } or null on foot */
    carInfo() {
      if (cm.activeMode !== 'car') return null;
      if (riding === 'taxi') return { id: 'taxi', own: true, isPolice: false };
      if (riding === 'sports') return { id: sports.def.id, own: true, isPolice: false };
      if (riding && typeof riding === 'object') return { id: null, own: false, bodyType: riding.bodyType, isPolice: !!riding.isPolice, v: riding };
      return null;
    },
    /** Chop shop: out of the car at once and the car is gone (an own car is far away until it is summoned again; a traffic car is moved off and recycled) */
    chopCar() {
      const info = api.carInfo();
      if (!info) return null;
      const v = typeof riding === 'object' ? riding : null;
      leaveCarNow();
      if (v) { v.x += 6000; v.parked = true; v.driven = false; }
      else if (info.id === 'taxi') { if (taxiClone) taxiClone.position.x += 6000; else { car.position.x += 6000; carMesh.position.x += 6000; } }
      else { sports.x += 6000; placeSports(); }
      return info;
    },
    /** Respray shop: the car being driven is painted hex (the 'Body' material, or a traffic car's per-instance paint) */
    resprayCar(hex) {
      const info = api.carInfo();
      if (!info) return false;
      if (info.v) { const c = new THREE.Color(hex); info.v.paint = [Math.fround(c.r), Math.fround(c.g), Math.fround(c.b)]; if (info.v.col) info.v.col = info.v.paint.slice(); return true; }
      const root = riding === 'sports' ? sports.mesh : carMesh;
      let n = 0;
      root?.traverse((o) => { for (const m of [].concat(o.material || [])) if (m && m.name === 'Body') { m.color.setHex(hex); n++; } });
      return n > 0 || !!root;
    },
    /** Put weapon id in the player's hands, loaded (a job hands one over) */
    equip(id) {
      const i = WEAPONS.findIndex((w) => w.id === id);
      if (i < 0) return false;
      ammo[i] = WEAPONS[i].mag; switchTo(i);
      return true;
    },
    /** Gun shop: a full magazine of weapon id (reserve ammo is unlimited in this game) */
    giveAmmo(id) {
      const i = WEAPONS.findIndex((w) => w.id === id);
      if (i < 0) return false;
      ammo[i] = WEAPONS[i].mag;
      if (i === wi) reloading = 0;
      return true;
    },
    activeBody() { return riding === 'sports' ? sports.mesh : riding === 'taxi' ? carMesh : null; },
    /** One more of the player's cars ({ id, name, root, line, wheelbase }): in the car button's cycle from now on */
    addCar(def, after = null) {
      const at = after && CUSTOM_CARS.some((d) => d.id === after) ? CUSTOM_CARS.findIndex((d) => d.id === after) + 1 : Math.min(1, CUSTOM_CARS.length);
      CUSTOM_CARS.splice(at, 0, { id: def.id, hidden: !!def.hidden, name: def.name, root: def.root, load: def.load, drive: carSpecDrive(def.id, def.wheelbase ? { wheelbase: def.wheelbase } : {}) || (def.handling ? drive(...def.handling, { wheelbase: def.wheelbase || 2.8 }) : drive(54, 6.6, 11.5, { wheelbase: def.wheelbase || 2.8 })), wheels: def.wheels, line: def.line || `Your ${def.name}.` });
    },
    /** A car of the player's parked at a spot and gettable with F (Snake's car): same as showcase() */
    showcase,
    /** Is this car (by id) parked as a showcase right now? */
    isShown(id) { return shownCars.some((s) => s.def.id === id); },
    /** Take a showcased car away again (it is no longer parked there); true if it was */
    unshow(id) {
      const s = shownCars.find((q) => q.def.id === id);
      if (!s) return false;
      dropShown(s.root);
      if (s.root.parent) s.root.parent.remove(s.root);
      return true;
    },
    /** The player's parked sports car (or the parked taxi), for the player on foot to bump into */
    sportsBox() {
      if (riding !== 'sports' && sports.mesh && sports.mesh.visible && sports.mesh.parent) return { x: sports.x, z: sports.z, yaw: sports.heading, halfL: 2.3, halfW: 0.95, src: 'sports' };
      const p = person.position;
      let near = null, nd = Infinity;
      for (const s of shownCars) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (s.root?.parent && d < nd) { nd = d; near = s; } }
      if (near) return { x: near.x, z: near.z, yaw: near.heading, halfL: 2.4, halfW: 0.98, src: near };
      if (taxiClone && taxiClone.visible && taxiClone.parent) return { x: taxiClone.position.x, z: taxiClone.position.z, yaw: taxiClone.rotation.y, halfL: 2.25, halfW: 0.92, src: 'taxi' };
      return null;
    },
    // for scripted checks
    carjack,
    get aimSens() { return gun.sens; },
    wrecks,
    carFire: { hurt: hurtCar, wrecks, hurtPlayersCar, subs: carSubs, cfx, CAR_HP, BURN_TIME, stage: (o) => carSubs.get(o)?.stage ?? 0, hp: (o) => carSubs.get(o)?.hp ?? CAR_HP },
    /** A friend shot in multiplayer went down (js/multiplayer.js) */
    killMark() { hitMark('kill'); },
    trigger(on) { if (on) pull(); else triggerHeld = false; },
    /** A finger's drag of the view, in pixels (js/autoplay.js aims with it) */
    look(dx, dy) { if (looking()) gun.turnTouch(dx, dy); },
    reload: startReload,
    get dead() { return !!dying; },
    fire, testShot, get shotMarks() { return marks.count; }, switchWeapon, selectSlot, talk, tryEnter, exitCar, combat, hurtPlayer, explode, blastLog,
    get health() { return hp; },
    set health(v) { hp = v; },
    get shield() { return shield; },
    set shield(v) { shield = v; },
    get state() {
      return { approach: approach ? { way: approach.way.length, slide: approach.slide ? approach.slide.t : null } : null, lastShot, armed, wi, weapon: WEAPONS[wi].id, hp, dying: !!dying, rockets: rockets.length, ammo: ammo[wi], cooldown, reloading, shield, bloom, spread: spreadNow(), headshots, mode: cm.activeMode, approaching: !!approach, boarding: seq ? { t: seq.t, jack: seq.jack, kind: seq.r.kind } : null,
        carjack: carjack.npc ? { state: carjack.npc.state } : null, aimYaw: gun.view.on ? gun.view.yaw : null, aimPitch: gun.view.pitch, aimHeld: !!cm.ads, scoped: gun.view.scoped, firstPerson: gun.view.first, mouse: gun.locked, steppingOut: !!stepOut, jacked: jacked ? { id: jacked.id, t: jacked.t, at: jacked.at } : null };
    }
  };
  api.aimTest = (o) => import('./aim-test.js').then((m) => m.runAimTest({ cm, cameraSystem, trafficSystem, combat, canvas: renderer.domElement, api, hooks: testHooks }, o));
  if (/[?&]aimtest\b/.test(location.search)) setTimeout(() => api.aimTest().then((r) => console.log('[aimtest]', JSON.stringify(r))), 8000);
  return api;
}

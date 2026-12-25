// The SWAT team. At four stars the police helicopter (js/police-heli.js) comes down to hover over open ground near you
// (not over a building or water) and four officers slide down two ropes, one after another; on the ground they are armed
// hostiles of js/combat.js, like the officers on foot (js/police.js, `g.cop`), only tougher: black, helmet, vest marked
// POLICE, rifles (dressed in js/people.js). One team at a time; a fresh one a minute after the last has gone down. All of
// them are gone when the stars are, when you die, on a job, in a cut scene, in Kids mode or as the kangaroo.
import * as THREE from 'three/webgpu';
import { waterAt } from './waterways.js';
import { kidsMode } from './kids-mode.js';
import { settings } from './settings.js';

export const SWAT_TUNING = {
  stars: 4, // (five is hard to hold: the heat drains)
  size: 4,
  hp: 150, // a police officer has 70
  damage: 0.6, // of a rifle's usual bite (four of them at once)
  again: 60, // seconds after a team is down before the next comes
  gap: 1.1, // seconds between officers on the ropes
  slide: 6, // m/s down the rope
  height: 15, // the helicopter's hover over the ground
  ring: [13, 24] // how far from you the drop is
};
const MODEL = 'ara:sgt';

export function createSwat({ scene, controllerManager: cm, wanted, gameplay, heli, missionSystem = null, cast = null }) {
  const T = { ...SWAT_TUNING };
  const combat = gameplay.combat;
  cast?.preload?.([MODEL]);
  const ropeMat = new THREE.MeshBasicNodeMaterial({ color: 0x15150f });
  const ropeGeo = new THREE.BoxGeometry(0.07, 1, 0.07).translate(0, -0.5, 0); // (hangs from its origin)
  const ropes = [-1, 1].map(() => { const m = new THREE.Mesh(ropeGeo, ropeMat); m.visible = false; m.frustumCulled = false; scene.add(m); return m; });

  let team = [], drop = null, wait = 0, look = 0, waves = 0; // drop: { x, z, y, next, t }

  const barred = () => {
    const c = document.body.classList;
    return kidsMode() || !settings.get('police') || !!missionSystem?.onJob || c.contains('cinematic') || c.contains('cutscene') || !!cm.beast || !!gameplay.beast?.active || !!cm.water?.active || !!gameplay.dead;
  };
  const ground = (x, z) => cm.getGroundHeight(x, z, 'person') ?? 0;
  const clearAt = (x, z, y) => combat.free(x, z, 1.2) && waterAt(x, z) === null && Math.abs(ground(x, z) - y) < 2.5;

  // Open ground near the player: clear of walls (with room round it for both ropes), dry and about level with you
  function findSpot(P) {
    const start = Math.random() * Math.PI * 2;
    for (let i = 0; i < 24; i++) {
      const a = start + i * 2.4, r = T.ring[0] + (T.ring[1] - T.ring[0]) * ((i % 6) / 5);
      const x = P.x + Math.sin(a) * r, z = P.z + Math.cos(a) * r;
      if (clearAt(x, z, P.y) && clearAt(x + 2.5, z, P.y) && clearAt(x - 2.5, z, P.y) && clearAt(x, z + 2.5, P.y) && clearAt(x, z - 2.5, P.y)) return { x, z, y: ground(x, z) };
    }
    return null;
  }
  function deploy(P) {
    const i = team.length, side = i % 2 ? 1 : -1, h = heli.heading;
    const x = drop.x + Math.cos(h) * side * 1.3, z = drop.z - Math.sin(h) * side * 1.3;
    const g = combat.spawn({ x, z, weapon: 'm4', model: MODEL, hp: T.hp, heading: Math.atan2(P.x - x, P.z - z), sight: 55 });
    g.key = `swat${i}`; // (the same four bodies every time)
    g.swat = true;
    g.dmgScale = T.damage;
    g.rope = true;
    g.y = heli.position.y - 1.6;
    g.cop = { fire: false, move: 0, face: g.heading };
    team.push(g);
  }
  function endDrop() {
    drop = null;
    heli.hover = null;
    ropes[0].visible = ropes[1].visible = false;
  }
  function clear() {
    for (const g of team) { combat.remove(g); cast?.setGunman?.(g.key, g.model, null); }
    team = [];
    endDrop();
  }

  function update(dt) {
    dt = Math.min(dt, 0.1);
    const stars = wanted.stars;
    if (barred() || !stars) { if (team.length || drop) clear(); wait = 0; return; }
    const e = cm.getActiveEntity(), P = e.position;
    for (const g of team) if (g.dead && !g.reported) { g.reported = true; wanted.crime('cop', g.x, g.z); }
    wait = Math.max(0, wait - dt);
    if (drop) {
      if (!heli.present || heli.leaving) { // (shot down or called off: those still on the ropes let go)
        endDrop();
      } else {
        drop.t += dt;
        const p = heli.position;
        const there = Math.hypot(p.x - drop.x, p.z - drop.z) < 2.5 && Math.abs(p.y - (drop.y + T.height)) < 2.5;
        if (there) drop.on = true;
        if (drop.on) {
          drop.next -= dt;
          if (team.length < T.size && drop.next <= 0) { deploy(P); drop.next = T.gap; }
          for (let k = 0; k < 2; k++) {
            const side = k ? 1 : -1, r = ropes[k];
            r.position.set(drop.x + Math.cos(heli.heading) * side * 1.3, p.y - 0.8, drop.z - Math.sin(heli.heading) * side * 1.3);
            r.scale.y = p.y - 0.8 - drop.y;
            r.visible = true;
          }
          if (team.length >= T.size && team.every((g) => !g.rope)) { endDrop(); wait = T.again; }
        } else if (drop.t > 25) { endDrop(); wait = 8; } // (couldn't get there: you drove off)
        if (drop && Math.hypot(P.x - drop.x, P.z - drop.z) > 90 && !team.length) endDrop();
      }
    }
    for (const g of team) {
      if (g.rope) {
        g.y -= T.slide * dt;
        const floor = ground(g.x, g.z);
        if (g.y <= floor || !drop || g.dead) { g.y = floor; g.rope = false; }
        continue;
      }
      if (g.dead) continue;
      g.cop.fire = !P.dead;
      g.cop.face = Math.atan2(P.x - g.x, P.z - g.z);
      g.cop.goal = P;
      g.cop.move = Math.hypot(P.x - g.x, P.z - g.z) > 20 ? 5 : 0;
    }
    // the next team: none of the last still in the fight (the dead, and any left far behind, are cleared first)
    look -= dt;
    if (!drop && wait <= 0 && look <= 0 && stars >= T.stars && heli.present && !heli.leaving) {
      look = 1;
      const near = team.some((g) => !g.dead && Math.hypot(P.x - g.x, P.z - g.z) < 120);
      if (!near && Math.abs(e.speed || 0) < 8) {
        const s = findSpot(P);
        if (s) {
          for (const g of team) { combat.remove(g); cast?.setGunman?.(g.key, g.model, null); }
          team = [];
          drop = { ...s, next: 0, t: 0, on: false };
          heli.hover = { x: s.x, y: s.y + T.height, z: s.z };
          waves++;
          missionSystem?.sub?.('SWAT team coming down the ropes!', 3);
        }
      }
    }
  }

  return {
    update,
    clear,
    tuning: T,
    get team() { return team; },
    get dropping() { return !!drop; },
    debug() {
      return { drop: drop && { x: drop.x, y: drop.y, z: drop.z, on: drop.on }, waves, wait: +wait.toFixed(1), ropes: ropes[0].visible,
        team: team.map((g) => ({ x: +g.x.toFixed(1), y: +g.y.toFixed(1), z: +g.z.toFixed(1), floor: +ground(g.x, g.z).toFixed(1), rope: !!g.rope, dead: g.dead, hp: g.hp, shots: g.shotsFired, visible: g.visible })) };
    }
  };
}

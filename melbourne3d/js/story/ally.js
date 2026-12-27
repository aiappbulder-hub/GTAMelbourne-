// js/story/ally.js: somebody fighting beside the player for a step (`ally: 'Tess'`): she stays at your side, faces the nearest
// of the step's gunmen and shoots him. She can't be hurt. (Part 8 of the main story, docs/story/SCRIPT_2026.md.)
import { STORY_CAST } from '../people.js';

export function createAlly({ controllerManager, cast, gameplay }) {
  let a = null;
  function stop() { if (a) { cast?.setGunman('rat_ally', STORY_CAST[a.who], null); a = null; } }
  function update(dt, who, targets, keepOut) { // keepOut(a): a step's solid things she is moved out of
    if (!who || !cast) return stop();
    const G = gameplay(), p = controllerManager.entities.person.position, h = controllerManager.entities.person.heading || 0;
    if (!a || a.who !== who) a = { who, x: p.x + Math.cos(h) * 1.6, z: p.z - Math.sin(h) * 1.6, cool: 1.5 };
    let speed = 0, heading = h;
    const far = Math.hypot(p.x - a.x, p.z - a.z);
    if (far > 4) { speed = 3; const k = Math.min(1, (speed * dt) / far); a.x += (p.x - a.x) * k; a.z += (p.z - a.z) * k; heading = Math.atan2(p.x - a.x, p.z - a.z); }
    keepOut?.(a);
    const gap = (q) => Math.hypot(q.x - a.x, q.z - a.z);
    const t = (targets || []).filter((q) => !q.dead).sort((x, y) => gap(x) - gap(y))[0];
    if (t && !speed) heading = Math.atan2(t.x - a.x, t.z - a.z);
    a.cool -= dt;
    const fire = !!t && !speed && a.cool <= 0 && gap(t) < 45;
    if (fire) { a.cool = 2.6 + Math.random() * 1.2; G?.combat?.hurt(t, 34, a.x, a.z); }
    cast.setGunman('rat_ally', STORY_CAST[who], { x: a.x, y: controllerManager.getGroundHeight(a.x, a.z, 'person'), z: a.z, heading, speed, weapon: 'pistol', armed: true, aiming: !!t && !speed, fire, dt });
  }
  return { update, stop };
}

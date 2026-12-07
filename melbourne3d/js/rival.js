// The rival: Snake, a driver for a rival crew, who now and then comes after the player in free roam. One car and one
// gunman at most, so it costs about what one more traffic car does.
//
//  hunt   he turns up well back on the road the player drove (as the police do: js/pursuit.js follows that route, so
//         he never cuts through buildings), in a black sedan, and runs the player down: tails close and rams
//  fight  once he is close and the player is on foot or stopped, he pulls up and gets out with a gun (js/combat.js:
//         a gunman, aggressive from the start, who fights as the story's hostiles do)
//  end    dead: cash off him; or lost: stay 280 m clear for 12 s; a job, a cut scene, the police or the player's death
//         call him off quietly
//
// Free roam only. First visit 100-160 s into the game, then every 3-5 minutes after the last ends. ?norival turns it
// off; window.__city.rival.spawnNow() brings him at once (for checks).
import { createPursuer } from './pursuit.js';

const NAME = 'Snake';
const REWARD = 400;
const CSS = `
.gm-rival { position: fixed; right: 18px; top: 196px; z-index: 30; pointer-events: none; display: none; text-align: right;
  font: 800 13px/1.3 Inter, system-ui, sans-serif; letter-spacing: .16em; color: #ff5b4a; text-shadow: 0 2px 6px rgba(0,0,0,.8); }
.gm-rival.on { display: block; }
.gm-rival b { color: #fff; letter-spacing: .08em; }
`;

export function createRival({ scene, controllerManager: cm, trafficSystem, gameplay, missionSystem, wanted = null }) {
  const off = typeof location !== 'undefined' && /[?&]norival\b/.test(location.search);
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const hud = document.createElement('div');
  hud.className = 'gm-rival';
  document.body.append(hud);

  const combat = gameplay.combat;
  const player = () => cm.getActiveEntity();
  const flag = (c) => document.body.classList.contains(c);
  const say = (t, s = 4) => missionSystem?.sub?.(t, s);

  let phase = 'wait', nextAt = 100 + Math.random() * 60, t = 0, farT = 0, stillT = 0, pursuer = null, gunman = null, encounters = 0;
  // the route the player drove (he follows it): a point every 4 m, newest last
  const history = [];
  function record() {
    const p = player().position, last = history[history.length - 1];
    if (!last) { history.push({ x: p.x, y: p.y, z: p.z }); return; }
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    if (d > 80) { history.length = 0; history.push({ x: p.x, y: p.y, z: p.z }); return; }
    if (d >= 4) history.push({ x: p.x, y: p.y, z: p.z });
    if (history.length > 150) history.shift();
  }
  function routeFrom(x, z) {
    let bi = -1, bd = 30;
    for (let i = 0; i < history.length; i++) { const d = Math.hypot(history[i].x - x, history[i].z - z); if (d < bd) { bd = d; bi = i; } }
    return bi >= 0 && bi < history.length - 2 ? history.slice(bi + 1).map((q) => ({ ...q })) : null;
  }
  // where to appear: about `back` metres behind the player along the route
  function seedBack(back) {
    let along = 0;
    for (let i = history.length - 1; i > 0; i--) {
      along += Math.hypot(history[i].x - history[i - 1].x, history[i].z - history[i - 1].z);
      if (along >= back) return history.slice(i - 1);
    }
    return null;
  }

  function spawn() {
    const seed = seedBack(120 + Math.random() * 50);
    if (!seed || seed.length < 3) return false;
    pursuer = createPursuer({ scene, controllerManager: cm, traffic: () => trafficSystem, routeFrom, overtake: true });
    pursuer.start({ x: seed[0].x, z: seed[0].z, file: 'comodo', color: 0x0d0e10, speed: 33, stopGap: 4, seed: seed.slice(1) });
    pursuer.setRole('tail', 1, 1);
    phase = 'hunt'; t = 0; farT = 0; stillT = 0; encounters++;
    say(`${NAME}'s crew are onto you: a black Comodo, coming up behind. Lose him, or deal with him.`, 6);
    return true;
  }
  function end(why) {
    if (pursuer) pursuer.stop();
    pursuer = null;
    if (gunman) { const i = combat.list.indexOf(gunman); if (i >= 0 && !gunman.dead) combat.list.splice(i, 1); }
    gunman = null;
    phase = 'wait';
    nextAt = 180 + Math.random() * 120;
    if (why === 'lost') say(`You shook ${NAME} off.`, 3.5);
  }
  function getOut() {
    pursuer.park();
    const p = pursuer.position, h = pursuer.heading;
    // out of the driver's door (the car's left), facing the player
    const x = p.x + Math.cos(h) * 1.6, z = p.z - Math.sin(h) * 1.6, pp = player().position;
    gunman = combat.spawn({ x, z, weapon: encounters % 2 ? 'pistol' : 'uzi', hp: 150, aggro: true, heading: Math.atan2(pp.x - x, pp.z - z), sight: 60 });
    phase = 'fight'; t = 0;
    say(`${NAME}: "You've been making a name for yourself. Not any more."`, 4);
  }

  function update(dt) {
    if (off) return;
    dt = Math.min(dt, 0.1);
    const busy = flag('cinematic') || flag('cutscene') || flag('in-room') || !!missionSystem?.busy || !!missionSystem?.onJob || !!gameplay.state?.dying;
    const heat = (wanted?.stars || 0) > 0;
    if (phase === 'wait') {
      hud.classList.remove('on');
      if (busy || heat || cm.activeMode === 'heli') return;
      record();
      nextAt -= dt;
      if (nextAt <= 0 && !spawn()) nextAt = 5; // (no route yet: try again shortly)
      return;
    }
    // called off: a job, a cut scene, the police on you, a helicopter
    if (busy || (heat && phase === 'hunt') || cm.activeMode === 'heli') { end('off'); hud.classList.remove('on'); return; }
    record();
    t += dt;
    const e = player();
    if (phase === 'hunt') {
      pursuer.update(dt);
      const d = pursuer.distance();
      const onFoot = cm.activeMode === 'person';
      stillT = (onFoot || Math.abs(e.speed || 0) < 3) && d < 22 ? stillT + dt : 0;
      if (stillT > (onFoot ? 0.4 : 1.5) || (d < 14 && t > 4 && Math.abs(e.speed || 0) < 6)) getOut();
      farT = d > 280 ? farT + dt : 0;
      if (farT > 12 || t > 240) { end('lost'); return; }
      hud.innerHTML = `RIVAL <b>${NAME.toUpperCase()}</b><br>${Math.round(d)} M`;
      hud.classList.add('on');
    } else if (phase === 'fight') {
      pursuer.update(dt);
      if (!gunman || !combat.list.includes(gunman)) { end('off'); return; }
      if (gunman.dead) {
        missionSystem?.addMoney?.(REWARD);
        say(`${NAME} is down. $${REWARD} off him.`, 4);
        phase = 'after'; t = 0;
      } else {
        const d = Math.hypot(e.position.x - gunman.x, e.position.z - gunman.z);
        farT = d > 220 ? farT + dt : 0;
        if (farT > 10) { end('lost'); return; }
        hud.innerHTML = `RIVAL <b>${NAME.toUpperCase()}</b><br>ON FOOT`;
        hud.classList.add('on');
      }
    } else if (phase === 'after') {
      hud.classList.remove('on');
      // his car stays a while where he left it, then goes with the body
      if (t > 25 || pursuer.distance() > 150) end('done');
    }
  }

  return {
    update,
    /** His car's footprint, solid for the player and the traffic */
    box() { return pursuer && pursuer.active ? pursuer.box() : null; },
    spawnNow() { if (phase !== 'wait') end('off'); for (let i = 0; i < 3 && history.length < 50; i++) record(); return spawn(); },
    get phase() { return phase; },
    debug() { return { phase, t: +t.toFixed(1), nextAt: +nextAt.toFixed(1), history: history.length, dist: pursuer ? +pursuer.distance().toFixed(1) : null, pos: pursuer ? [Math.round(pursuer.position.x), Math.round(pursuer.position.z)] : null, speed: pursuer ? +pursuer.speed.toFixed(1) : null, gunman: gunman ? { hp: gunman.hp, dead: gunman.dead, phase: gunman.phase } : null, drive: pursuer?.info ?? null }; }
  };
}

import * as THREE from 'three/webgpu';
import { WEAPON_BY_ID } from './weapons.js';
import { SPECS } from './vehicle-specs.js';
import { SHOP_TUNING as T, SHOPS, GUN_PRICES, TRAFFIC_VALUE, SPRAY_COLOURS, valueFromSpec } from './shops-data.js';
import { createHoldup } from './holdup.js';
import { makeFront, FRONT_OUT } from './holdup-room.js';

// Shops and money (docs/LEONIDA-REVIEW.md step 1; ideas from Leonida, MIT, see CREDITS.md). Four kinds of place, each a
// marker on the street with a blip on the radar and the full map (js/shops-data.js is the table):
//  - store  a shopfront with a marker: F holds the place up: a cut scene, then the till (js/holdup.js)
//  - gun     Southern Cross Firearms: F in the marker opens a panel; buying deducts cash and fills that weapon's magazine
//  - chop    drive in and stop: the crew takes the car and pays by its value (spec-derived); a police car is scrap and heat
//  - spray   drive in with stars, stop, pay: a short respray repaints the car and clears the wanted level. Refused while
//            a police car is within sprayCopRange metres.
// Money goes through missionSystem.addMoney (so it is saved with the game). Cooldowns live for the session.
export function createShops({ scene, controllerManager: cm, cameraSystem, cast, mapSystem, lightingSystem = null, voices = null }) {
  const ref = { missionSystem: null, wanted: null, gameplay: null };
  const style = document.createElement('style');
  style.textContent = `
.sh-bar { position: fixed; left: 50%; bottom: 250px; transform: translateX(-50%); z-index: 40; width: min(70vw, 260px); padding: 6px 8px; border-radius: 10px; background: rgba(10,12,16,.8); color: #f4f4f4; font: 700 12px/1.2 Inter, system-ui, sans-serif; text-align: center; }
.sh-bar[hidden], .sh-panel[hidden] { display: none; }
.sh-bar i { display: block; height: 8px; margin-top: 5px; border-radius: 4px; background: #333; overflow: hidden; }
.sh-bar b { display: block; height: 100%; width: 0; background: #8ee07a; }
body.sh-here .gp-prompt { display: none; }
.sh-panel { position: fixed; left: 50%; bottom: 150px; transform: translateX(-50%); z-index: 62; width: min(92vw, 420px); padding: 14px 16px 12px; border-radius: 14px; background: rgba(12,14,18,.94); border: 1px solid #d9a441; color: #f2efe6; font: 500 14px/1.35 Inter, system-ui, sans-serif; box-shadow: 0 10px 40px rgba(0,0,0,.5); pointer-events: auto; }
.sh-panel h3 { margin: 0 0 6px; font: 800 17px/1.2 Inter, sans-serif; color: #ffd27a; }
.sh-panel .sh-cash { color: #8ee07a; font-weight: 700; margin-bottom: 6px; }
.sh-panel .sh-msg { min-height: 18px; color: #ffe6a8; font-weight: 600; }
.sh-panel button.sh-row { display: flex; width: 100%; margin: 4px 0; padding: 7px 10px; align-items: center; gap: 8px; border-radius: 8px; border: 0; background: #23262d; color: #f2efe6; font: 600 13px/1 Inter, sans-serif; cursor: pointer; text-align: left; }
.sh-panel button.sh-row:hover { background: #31353e; }
.sh-panel button.sh-row span { flex: 1; } .sh-panel button.sh-row small { color: #aab; }
.sh-panel kbd { display: inline-block; min-width: 14px; padding: 1px 4px; border-radius: 4px; background: #ffd23f; color: #111; font: 800 11px/1.2 Inter, sans-serif; text-align: center; }
`;
  document.head.append(style);
  const elBar = document.createElement('div'); elBar.className = 'sh-bar'; elBar.hidden = true; document.body.append(elBar);
  const elPrompt = document.createElement('button'); elPrompt.type = 'button'; elPrompt.className = 'in-prompt'; elPrompt.hidden = true; document.body.append(elPrompt);
  const elPanel = document.createElement('div'); elPanel.className = 'sh-panel'; elPanel.hidden = true; document.body.append(elPanel);

  const KIND = { store: { color: 0x59d65c, icon: '$' }, gun: { color: 0xe0503a, icon: 'G' }, chop: { color: 0xff8f1f, icon: 'C' }, spray: { color: 0x3aa0ff, icon: 'R' } };
  const person = cm.entities.person, car = cm.entities.car;
  const shops = SHOPS.map((d) => ({ ...d, cool: 0, prog: 0, hold: 0, ring: null, front: null, clerkOn: false, cy: 0, cyT: -9, cx: d.x + Math.sin(d.h || 0) * 1.3, cz: d.z + Math.cos(d.h || 0) * 1.3 }));
  let clock = 0, panel = null, promptFor = '', barFor = null, padWas = false;
  const msg = (t, s = 3.5) => ref.missionSystem?.sub?.(t, s);
  const money = () => ref.missionSystem?.money ?? 0;
  const dollars = (n) => `$${n.toLocaleString('en-AU')}`;

  // --- the markers: a flat ring and a faint beam, made once the player is near (the ground height needs the terrain) -------
  const ringGeo = (r) => new THREE.RingGeometry(r - 0.5, r, 40).rotateX(-Math.PI / 2);
  function makeRing(s) {
    const c = KIND[s.kind].color;
    const g = new THREE.Group(); g.name = `Shop_${s.id}`;
    const ring = new THREE.Mesh(ringGeo(s.r), new THREE.MeshBasicNodeMaterial({ color: c, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 7, 10, 1, true), new THREE.MeshBasicNodeMaterial({ color: c, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 3.5;
    g.add(ring, beam);
    g.userData.ring = ring; g.userData.beam = beam;
    scene.add(g);
    return g;
  }
  const groundAt = (x, z, mode) => cm.getGroundHeight(x, z, mode) ?? 0;

  // blips on the radar and the full map
  mapSystem?.addBlipSource?.(() => shops.map((s) => ({ x: s.x, z: s.z, kind: 'pickup', color: KIND[s.kind].color, icon: KIND[s.kind].icon, label: s.name, size: 5, ...(s.kind === 'store' && s.cool > 0 ? { color: 0x8a8a8a, icon: '✓', label: `${s.name} (just robbed)` } : null) })));

  // --- state helpers -------------------------------------------------------------------------------------------------------
  const onFoot = () => cm.activeMode === 'person';
  const inCar = () => cm.activeMode === 'car';
  const dist = (e, x, z) => Math.hypot(e.position.x - x, e.position.z - z);
  const copNear = (range) => {
    const w = ref.wanted; if (!w) return false;
    const e = inCar() ? car : person;
    for (const u of w.units) if (u.p?.active && u.p.position && !u.p.parked && Math.hypot(u.p.position.x - e.position.x, u.p.position.z - e.position.z) < range) return true;
    return false;
  };

  /** A car's street value: an own car from its handling spec, a traffic car by body type */
  function carValue(info) {
    if (info.isPolice) return 0;
    if (info.id) return valueFromSpec(SPECS[info.id] ?? SPECS[info.id?.replace(/^.*?-/, '')] ?? null);
    return TRAFFIC_VALUE[info.bodyType] ?? 1000;
  }
  const chopPay = (info) => info.isPolice ? T.chopPoliceCash : Math.round(Math.min(T.chopRange[1], Math.max(T.chopRange[0], carValue(info) * T.chopShare)) / 10) * 10;

  // --- the four jobs --------------------------------------------------------------------------------------------------------
  function chop(info = ref.gameplay?.carInfo?.(), real = true) {
    if (!info) return null;
    const pay = chopPay(info);
    if (real) ref.gameplay.chopCar();
    ref.missionSystem?.addMoney?.(pay);
    if (info.isPolice) { ref.wanted?.alarm?.(T.chopPoliceStars); msg(`A police car? We'll take it for scrap: ${dollars(pay)}. The cops will hear about it.`, 4.5); }
    else msg(`Chopped. ${dollars(pay)} for the ${info.id ?? info.bodyType ?? 'car'}.`, 4);
    return pay;
  }
  const sprayPrice = () => Math.min(500, T.sprayBase + T.sprayPerStar * Math.max(0, (ref.wanted?.stars ?? 0) - 1));
  function sprayDone(s) {
    const price = sprayPrice();
    ref.missionSystem?.addMoney?.(-price);
    const col = SPRAY_COLOURS[Math.floor(Math.random() * SPRAY_COLOURS.length)];
    ref.gameplay?.resprayCar?.(col);
    ref.wanted?.reset?.();
    s.prog = 0;
    msg(`Respray done: ${dollars(price)}. The heat is off.`, 4);
    return { price, col };
  }

  // --- hold-ups -----------------------------------------------------------------------------------------------------------
  const stores = shops.filter((s) => s.kind === 'store');
  const holdup = createHoldup({ scene, cm, cameraSystem, cast, lightingSystem, voices, ref, stores, groundAt });
  const robbable = () => onFoot() && !document.body.classList.contains('in-room') && !document.body.classList.contains('cinematic') && here(['store']);
  function rob() {
    const s = robbable();
    return s ? holdup.start(s) : false;
  }

  // --- gun shop panel -------------------------------------------------------------------------------------------------------
  const stock = Object.entries(GUN_PRICES).filter(([id]) => WEAPON_BY_ID[id]).map(([id, price]) => ({ id, price, w: WEAPON_BY_ID[id] }));
  function openPanel(s) { panel = { s, msg: '' }; renderPanel(); }
  function closePanel() { panel = null; elPanel.hidden = true; }
  function renderPanel() {
    if (!panel) return;
    elPanel.hidden = false;
    elPanel.replaceChildren();
    const h = document.createElement('h3'); h.textContent = panel.s.name;
    const c = document.createElement('div'); c.className = 'sh-cash'; c.textContent = `Cash ${dollars(money())}`;
    elPanel.append(h, c);
    stock.forEach((it, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sh-row';
      const k = document.createElement('kbd'); k.textContent = String(i + 1);
      const n = document.createElement('span'); n.textContent = it.w.name;
      const a = document.createElement('small'); a.textContent = `${it.w.mag} rounds`;
      const p = document.createElement('b'); p.textContent = dollars(it.price);
      b.append(k, n, a, p);
      b.addEventListener('click', (e) => { e.stopPropagation(); buy(i); });
      elPanel.append(b);
    });
    const m = document.createElement('div'); m.className = 'sh-msg'; m.textContent = panel.msg || 'Esc to leave.';
    elPanel.append(m);
  }
  function buy(i) {
    const it = stock[i];
    if (!it || !panel) return false;
    if (money() < it.price) { panel.msg = `You need ${dollars(it.price)} for the ${it.w.name}.`; renderPanel(); return false; }
    ref.missionSystem.addMoney(-it.price);
    ref.gameplay?.giveAmmo?.(it.id);
    panel.msg = `Bought: ${it.w.name}, ${it.w.mag} rounds loaded.`;
    renderPanel();
    return true;
  }

  const here = (kinds, e = person) => shops.find((s) => kinds.includes(s.kind) && dist(e, s.x, s.z) < s.r);
  window.addEventListener('keydown', (e) => {
    if (holdup.active) return; // (js/holdup.js hears the keys)
    if (panel) {
      if (e.code === 'Escape') { e.stopImmediatePropagation(); closePanel(); return; }
      if (/^Digit[1-9]$/.test(e.code)) { buy(Number(e.code.slice(5)) - 1); }
      e.stopImmediatePropagation();
      return;
    }
    if (e.code === 'KeyF' && !e.repeat && onFoot()) {
      const s = here(['gun']);
      if (s && !document.body.classList.contains('in-room')) { e.stopImmediatePropagation(); openPanel(s); }
      else if (robbable()) { e.stopImmediatePropagation(); rob(); }
    }
  }, true);
  elPrompt.addEventListener('click', (e) => { e.stopPropagation(); const s = here(['gun']); if (s && onFoot()) openPanel(s); else rob(); });

  // --- per frame ------------------------------------------------------------------------------------------------------------
  function setBar(label, frac) {
    if (label === null) { if (barFor !== null) { elBar.hidden = true; barFor = null; } return; }
    barFor = label;
    elBar.hidden = false;
    elBar.innerHTML = `${label}<i><b style="width:${Math.round(frac * 100)}%"></b></i>`;
  }
  function update(dt) {
    clock += dt;
    if (!ref.missionSystem) return;
    for (const s of shops) s.cool = Math.max(0, s.cool - dt);
    holdup.update(dt);
    if (holdup.active) { setBar(null); if (promptFor) { promptFor = ''; elPrompt.hidden = true; } document.body.classList.remove('sh-here'); return; }
    const e = inCar() ? car : person;
    let bar = null, label = '';
    for (const s of shops) {
      const d = dist(e, s.x, s.z);
      // the marker, the shopfront and the clerk exist only near the player
      const near = d < T.markerRange;
      if (near && !s.ring) s.ring = makeRing(s);
      if (s.ring) {
        if (clock - s.cyT > 2) { s.cyT = clock; s.cy = groundAt(s.x, s.z, 'person'); s.ring.position.set(s.x, s.cy + 0.15, s.z); }
        s.ring.visible = near;
        s.ring.userData.beam.visible = d > s.r + 2; // no beam in the player's face while inside the marker
        s.ring.userData.ring.material.opacity = 0.55 + Math.sin(clock * 3) * 0.2;
        if (s.kind === 'store') { const c = s.cool > 0 ? 0x8a8a8a : KIND.store.color; s.ring.userData.ring.material.color.setHex(c); s.ring.userData.beam.material.color.setHex(c); }
      }
      if (s.door) {
        if (near && !s.front) { s.front = makeFront(s); s.front.position.set(s.door.x + Math.sin(s.h) * FRONT_OUT, groundAt(s.x, s.z, 'person'), s.door.z + Math.cos(s.h) * FRONT_OUT); s.front.rotation.y = s.h; scene.add(s.front); }
        if (s.front) s.front.visible = near;
        if (d < 40) cast?.preload([s.model]);
      }
      if (s.model && cast && s.kind !== 'store') {
        const want = d < 130;
        if (want) cast.setActor(`shop_${s.id}`, s.model, { x: s.cx, y: groundAt(s.cx, s.cz, 'person'), z: s.cz, heading: s.h + Math.PI }, 'idle');
        else if (s.clerkOn) cast.setActor(`shop_${s.id}`, null, null);
        s.clerkOn = want;
      }
      if (d >= s.r) { s.hold = 0; s.prog = 0; }
      if (s.kind === 'store') {
        if (onFoot() && d < s.r && !document.body.classList.contains('in-room')) label = s.cool > 0 ? `Till's empty (${Math.ceil(s.cool / 60)} min)` : `Hold up ${s.name.split(',')[0]}`;
      } else if (s.kind === 'chop' && inCar() && d < s.r) {
        const info = ref.gameplay?.carInfo?.();
        if (info && Math.abs(car.speed) < T.chopStopSpeed) { s.hold += dt; bar = [`${s.name}: stay put`, Math.min(1, s.hold / T.chopHold)]; if (s.hold >= T.chopHold) { s.hold = 0; chop(info); } }
        else s.hold = 0;
      } else if (s.kind === 'spray' && inCar() && d < s.r) {
        if (Math.abs(car.speed) < T.chopStopSpeed) {
          const stars = ref.wanted?.stars ?? 0;
          if (s.prog === 0 && s.hold === 0) {
            if (!stars) { if (clock - (s.noteT ?? -99) > 6) { s.noteT = clock; msg('Nobody is after you. Come back with some heat on.', 3); } }
            else if (copNear(T.sprayCopRange)) { if (clock - (s.noteT ?? -99) > 6) { s.noteT = clock; msg('A cop can see you. We are not doing this with them watching.', 3.5); } }
            else if (money() < sprayPrice()) { if (clock - (s.noteT ?? -99) > 6) { s.noteT = clock; msg(`The respray is ${dollars(sprayPrice())}. You are short.`, 3.5); } }
            else s.hold = 1; // (paid for on completion)
          }
          if (s.hold === 1) {
            if (copNear(T.sprayCopRange)) { s.hold = 0; s.prog = 0; msg('A cop is onto you. Job cancelled.', 3); }
            else { s.prog = Math.min(1, s.prog + dt / T.spraySeconds); bar = [`${s.name}: respraying`, s.prog]; if (s.prog >= 1) { s.hold = 0; sprayDone(s); } }
          }
        } else { s.hold = 0; s.prog = 0; }
      }
      if (s.kind === 'gun' && onFoot() && d < s.r && !panel) label = 'Browse guns';
      if (s.kind === 'gun' && panel && panel.s === s && (d >= s.r + 3 || !onFoot())) closePanel();
      if (s.kind === 'spray' && s.hold !== 1 && s.prog > 0 && d >= s.r) s.prog = 0;
    }
    document.body.classList.toggle('sh-here', !!here(['store']) && onFoot());
    // a controller: D-pad right holds the place up
    const pad = !!navigator.getGamepads?.().find((g) => g)?.buttons?.[15]?.pressed;
    if (pad && !padWas) rob();
    padWas = pad;
    setBar(bar ? bar[0] : null, bar ? bar[1] : 0);
    if (panel) label = '';
    if (label !== promptFor) {
      promptFor = label; elPrompt.hidden = !label; elPrompt.replaceChildren();
      if (label) { const kb = document.createElement('kbd'); kb.textContent = navigator.getGamepads?.().some((g) => g) ? 'D-pad ▶' : 'F'; elPrompt.append(kb, document.createTextNode(label)); }
    }
    if (panel) { const c = elPanel.querySelector('.sh-cash'); if (c) c.textContent = `Cash ${dollars(money())}`; }
  }

  return {
    update,
    attach(o) { Object.assign(ref, o); o.wanted?.onBust?.(() => holdup.caught('busted')); },
    rob, holdup,
    applyCamera: (dt) => holdup.applyCamera(dt),
    get inside() { return holdup.inside; },
    get exitSpot() { return holdup.exitSpot; },
    get list() { return shops; },
    shop: (id) => shops.find((s) => s.id === id),
    chop, chopPay, carValue, sprayPrice, buy, openPanel, closePanel, stock,
    debug() { return { panel: panel ? panel.s.id : null, shops: shops.map((s) => ({ id: s.id, prog: +s.prog.toFixed(2), cool: Math.round(s.cool), hold: +s.hold.toFixed(2) })), prompt: promptFor, bar: barFor }; }
  };
}

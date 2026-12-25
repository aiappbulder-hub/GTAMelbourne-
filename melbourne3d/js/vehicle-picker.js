// The vehicle window (button "Vehicles" on the toolbar, or X): the fast cars, the helicopter and the bike. Picking one puts the
// player in it (a car is brought round beside them, then boarded at once). The slow cars, buses and emergency vehicles are left
// out here: they stay in the traffic and can still be taken with F. Styled with the game's panel / pop-item classes (css/style.css).
const PICKS = [
  { id: 'clubbie', name: 'HSB Clubbie R8', desc: 'Supercar. Quick off the line, loves a corner.', icon: 'i-car' },
  { id: 'eo-exoticCoupe', name: 'HSB Redback V12', desc: 'The exotic. Venomous. Mind the trams.', icon: 'i-car' },
  { id: 'skyline-mustang', name: 'Ford Mustang GT-R', desc: 'Drift machine with a nitro button.', icon: 'i-car' },
  { id: 'eo-coupe', name: 'Fjord Falcor GT', desc: 'Two doors, one bad idea.', icon: 'i-car' },
  { id: 'eo-sedanSport', name: 'Holdan Comodo SSV Redline', desc: 'The sports sedan. Properly quick.', icon: 'i-car' },
  { id: 'comodo', name: 'Holdan Comodo SS', desc: 'Every dad in Melbourne wants one.', icon: 'i-car' },
  { id: 'police', name: 'Victoria Police pursuit car', desc: 'A pursuit car. Bold.', icon: 'i-car' },
  { id: 'motorbike', name: 'Motorbike', desc: 'Fast. Leans into the turns. Hold on.', icon: 'i-bike' },
  // Snake's black Aventador: only once the player has killed him and taken it (save flag 'ownSnakeCar', set by gameplay.js)
  { id: 'skyline-snake', name: "Snake's Aventador SVJ", desc: "Earned. He won't need it", icon: 'i-car', flag: 'ownSnakeCar' },
  { id: 'heli', name: 'Helicopter', desc: 'Take to the sky over the city.', icon: 'i-heli', mode: 'helicopter' },
  { id: 'bike', name: 'Bike', desc: 'Pedal the laneways and the bike paths.', icon: 'i-bike', mode: 'cyclist' }
];

export function initVehiclePicker({ gameplay, selectMode, controllerManager, missionSystem }) {
  const root = document.createElement('div');
  root.id = 'vehicle-picker';
  root.className = 'vp-backdrop';
  root.hidden = true;
  const panel = document.createElement('section');
  panel.className = 'panel vp-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Choose a vehicle');
  const head = document.createElement('div');
  head.className = 'vp-head';
  const h = document.createElement('h2');
  h.textContent = 'Vehicles';
  const hint = document.createElement('span');
  hint.textContent = 'Pick one to jump in';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tool-btn vp-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = 'Close';
  const esc = document.createElement('kbd');
  esc.textContent = 'Esc';
  close.append(esc);
  head.append(h, hint, close);
  const grid = document.createElement('div');
  grid.className = 'vp-grid';
  panel.append(head, grid);
  root.append(panel);
  document.body.append(root);

  let isOpen = false;
  const available = () => {
    const have = gameplay?.carDrives ? gameplay.carDrives() : {};
    return PICKS.filter((p) => (p.mode || p.id in have) && (!p.flag || missionSystem?.flags?.[p.flag]));
  };
  function render() {
    grid.textContent = '';
    available().forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pop-item vp-card';
      b.dataset.vehicle = p.id;
      const ico = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ico.setAttribute('class', 'icon vp-icon');
      ico.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#' + p.icon);
      ico.append(use);
      const txt = document.createElement('span');
      txt.className = 'vp-text';
      const n = document.createElement('b');
      n.textContent = p.name;
      const d = document.createElement('small');
      d.textContent = p.desc;
      txt.append(n, d);
      const k = document.createElement('kbd');
      k.textContent = String(i + 1);
      b.append(ico, txt, k);
      b.addEventListener('click', () => pick(p));
      grid.append(b);
    });
  }
  function open(show = !isOpen) {
    if (show === isOpen) return;
    if (show && (missionSystem?.busy || document.body.classList.contains('cutscene') || document.body.classList.contains('in-room'))) return;
    isOpen = show;
    root.hidden = !show;
    document.body.classList.toggle('vehicle-picker-open', show);
    if (show) { render(); grid.querySelector('button')?.focus(); }
  }
  async function pick(p) {
    open(false);
    try {
      if (p.mode) { selectMode(p.mode); return; }
      const m = controllerManager.activeMode;
      if (m === 'cyclist' || m === 'helicopter' || m === 'jetski') selectMode('person');
      await gameplay.pickCar(p.id);
    } catch (e) { console.warn('[vehicle-picker]', e); }
  }
  close.addEventListener('click', () => open(false));
  root.addEventListener('click', (e) => { if (e.target === root) open(false); });
  // While the window is up it takes the keys first: nothing reaches the game underneath (key-ups still do, so nothing sticks)
  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.code === 'Escape' || e.code === 'KeyX') { e.preventDefault(); e.stopImmediatePropagation(); open(false); return; }
    e.stopImmediatePropagation();
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) { e.preventDefault(); grid.children[+m[1] - 1]?.click(); return; }
    if (e.code.startsWith('Arrow')) {
      e.preventDefault();
      const cards = [...grid.children], i = cards.indexOf(document.activeElement);
      const step = e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1;
      cards[(i + step + cards.length) % cards.length]?.focus();
    }
  }, true);
  return { open, get isOpen() { return isOpen; }, toggle: () => open(), entries: () => available().map((p) => p.id) };
}

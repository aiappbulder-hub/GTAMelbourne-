// A tiny display-only progress cue at the edge of the gameplay view, visible on touch
// and desktop. The gameplay owns the timer; this module never starts or ends an action.
export function createReloadCue() {
  const style = document.createElement('style');
  style.textContent = `
    .gp-reload-cue { position: fixed; left: 50%; top: calc(50% + 42px); transform: translateX(-50%); z-index: 30;
      width: 108px; box-sizing: border-box; display: grid; gap: 4px; padding: 6px 9px; border-radius: 7px; color: #fff;
      background: rgba(12,15,19,.75); text-align: center; font: 800 11px/1.2 Inter,system-ui,sans-serif;
      pointer-events: none; letter-spacing: .045em; }
    .gp-reload-cue[hidden] { display: none; }
    .gp-reload-track { overflow: hidden; height: 3px; border-radius: 2px; background: rgba(255,255,255,.24); }
    .gp-reload-fill { height: 100%; background: #ffd23f; transform: scaleX(var(--reload-progress,0)); transform-origin: left center; }
  `;
  document.head.append(style);
  const el = document.createElement('div'); el.className = 'gp-reload-cue'; el.hidden = true;
  el.innerHTML = '<span>RELOADING</span><div class="gp-reload-track"><div class="gp-reload-fill"></div></div>';
  el.setAttribute('aria-hidden','true');
  document.body.append(el);
  return { update(visible, progress) {
    const show = visible && progress !== null;
    if (el.hidden === show) el.hidden = !show;
    if (show) el.style.setProperty('--reload-progress', String(Math.max(0, Math.min(1, progress))));
  } };
}

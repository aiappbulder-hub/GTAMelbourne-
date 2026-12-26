// js/gpu-lost.js: when the browser takes the graphics away (a phone out of graphics memory, a driver reset), three.js stops
// drawing for good and the screen stays black. Say so, save where the player is, and load again one setting lower.
import { QUALITY, POTATO, reloadLowered, lowerTier } from './quality.js';

const KEY = 'gta-melbourne-gpu-lost';

/** Call once after renderer.init(). `save` keeps the player's place (may be undefined while still loading) */
export function installGpuLost(renderer, save) {
  let done = false;
  renderer.onDeviceLost = (info) => {
    if (done || info?.reason === 'destroyed') return;
    done = true;
    console.error('[gpu] graphics lost', info?.message || '');
    try { save()?.(); } catch { /* still loading */ }
    // the times it has happened lately: after a third, wait for a tap instead of loading round and round
    let times = [];
    try { times = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { /* storage unavailable */ }
    const now = Date.now(), hidden = document.hidden;
    times = [...times.filter((t) => now - t < 300000), now];
    try { sessionStorage.setItem(KEY, JSON.stringify(times)); } catch { /* storage unavailable */ }
    const next = QUALITY === 'low' ? 'potato' : lowerTier(QUALITY);
    const again = () => (hidden || POTATO || !next ? location.reload() : reloadLowered(next)); // (lost in the background: not too heavy, just put away)
    const el = document.createElement('div');
    el.id = 'gpu-lost';
    el.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;background:#0b0d12;color:#fff;font:600 17px/1.5 Inter,system-ui,sans-serif;text-align:center;padding:24px';
    const p = document.createElement('div');
    p.textContent = "Your device ran out of graphics memory. Your place is saved.";
    const b = document.createElement('button');
    b.textContent = 'Keep playing';
    b.style.cssText = 'border:0;border-radius:999px;padding:14px 28px;background:#ff4f9a;color:#fff;font:700 17px Inter,system-ui,sans-serif';
    b.addEventListener('click', again);
    el.append(p, b);
    document.body.append(el);
    if (times.length < 3) {
      p.textContent += ' Starting again…';
      const go = () => setTimeout(again, 1800);
      if (!document.hidden) go(); else document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); }, { once: true });
    }
  };
}

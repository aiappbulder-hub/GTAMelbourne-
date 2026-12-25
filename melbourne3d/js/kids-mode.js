// js/kids-mode.js: Kids mode, for showing the game to family. On from the options list ("Kids mode") or a link ending ?kids (?kids=0
// turns it off); remembered (js/settings.js 'kidsMode'). While it is on:
//   - Little G and Brayden make no sound, they don't ring, and their jobs don't start (js/voice-manager.js, little-g-calls.js, missions.js)
//   - no line with swearing in it is said by anyone, and swear words never reach the screen (the text is changed before it is drawn)
//   - the laneway people and their dealer aren't there (js/main.js)
//   - a start card goes straight to the kangaroos; a link ending ?kangaroo skips even that and starts as the kangaroo
import { settings } from './settings.js';

try {
  const q = new URLSearchParams(location.search);
  if (q.has('kangaroo') && !q.has('kids')) settings.set('kidsMode', true);
  if (q.has('kids')) settings.set('kidsMode', q.get('kids') !== '0');
} catch { /* no url */ }

export const kidsMode = () => settings.get('kidsMode');
const QUIET = new Set(['Little G', 'Brayden']);
const SWAP = [[/\b(mother)?fuck(ing|in'|in)\b/gi, 'flipping'], [/\b(mother)?fuck(er|ers|ed|s|wit|wits|head|heads)?\b/gi, 'flip'], [/\bbullshit\b/gi, 'rubbish'], [/\bshit(ty|s|house)?\b/gi, 'rubbish'],
  [/\bcunts?\b/gi, 'mate'], [/\b(dickhead|prick|bastard|wanker|arsehole|asshole|bitch|dick)s?\b/gi, 'clown'], [/\bpiss(ed|ing)?( off)?\b/gi, 'cranky'], [/\barse\b/gi, 'bum'],
  [/\bbloody\b/gi, 'blooming'], [/\b(weed|junkies?|cocaine|heroin)\b/gi, 'lollies']];
const caseOf = (from, to) => (from.length > 1 && from === from.toUpperCase() ? to.toUpperCase() : from[0] === from[0].toUpperCase() && from[0] !== from[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to);
/** The text with its swear words swapped for harmless ones */
export function clean(text) {
  let s = String(text);
  for (const [re, to] of SWAP) s = s.replace(re, (m) => caseOf(m, to));
  return s;
}
/** Kids mode is on, and this line may not be heard */
export const hushed = (text, who = '') => kidsMode() && (QUIET.has(who) || clean(text || '') !== String(text || ''));
/** Kids mode is on, and this is one of Little G's jobs */
export const barredJob = (def) => kidsMode() && (QUIET.has(def?.giver) || (def?.with || []).some((w) => QUIET.has(w)));

const scrub = (node) => {
  if (node.nodeType === 3) { const t = node.data, c = clean(t); if (c !== t) node.data = c; } else if (node.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(node.tagName)) for (const n of node.childNodes) scrub(n);
};
/** Every text the page shows, before it is drawn (a MutationObserver runs before the paint) */
function watchText() {
  scrub(document.body);
  new MutationObserver((list) => {
    for (const m of list) { if (m.type === 'characterData') scrub(m.target); else for (const n of m.addedNodes) scrub(n); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

const CSS = `
.kids-card { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px; background: rgba(8,14,22,.72); color: #fff; font: 600 16px/1.3 Inter, system-ui, sans-serif; text-align: center; }
.kids-card[hidden] { display: none; }
.kids-card h2 { margin: 0 0 4px; font-size: 24px; }
.kids-card button { width: min(340px, 86vw); min-height: 56px; border: 0; border-radius: 14px; background: #ffcf4a; color: #1b1300; font: 700 18px/1.2 Inter, system-ui, sans-serif; cursor: pointer; }
.kids-card button.plain { background: rgba(255,255,255,.16); color: #fff; min-height: 44px; font-size: 15px; }
.kids-card p { margin: 0; font-weight: 500; font-size: 14px; opacity: .85; }
@media (max-height: 420px) { .kids-card { gap: 8px; } .kids-card h2 { font-size: 19px; } .kids-card button { min-height: 44px; font-size: 16px; } }`;

/** The start card. go: { mission(), kangaroo() } */
export function createKidsMode(go) {
  if (!kidsMode()) return null;
  watchText();
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const card = document.createElement('div'); card.className = 'kids-card'; card.hidden = true;
  const h = document.createElement('h2'); h.textContent = 'Kangaroo time!'; card.append(h);
  const btn = (text, run, plain) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (plain) b.className = 'plain'; b.addEventListener('click', () => { card.hidden = true; run?.(); }); card.append(b); return b; };
  btn('Be a giant kangaroo', go.kangaroo).dataset.kids = 'kangaroo';
  btn('Chase Big Kev (a long mission)', go.mission, true).dataset.kids = 'mission';
  btn('Just drive around', null, true).dataset.kids = 'drive';
  const p = document.createElement('p'); p.textContent = 'Kids mode is on: no swearing.'; card.append(p);
  document.body.append(card);
  return { show() { card.hidden = false; }, hide() { card.hidden = true; }, get open() { return !card.hidden; } };
}

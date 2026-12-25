// Lets plain node import the game's modules (js/freeways.js and what it needs) for the freeway checks: three comes from
// THREE_DIR (an unpacked three@0.187 npm package) and the few browser globals they touch at load are stubbed.
//   THREE_DIR=/path/to/three node tools/melbourne/check-ramps.mjs
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
const P = pathToFileURL((process.env.THREE_DIR || 'node_modules/three').replace(/\/?$/, '/')).href;
register('data:text/javascript,' + encodeURIComponent(`const P=${JSON.stringify(P)};
export async function resolve(s,c,n){
 if(s==='three'||s==='three/webgpu')return{url:P+'build/three.webgpu.js',shortCircuit:true};
 if(s==='three/tsl')return{url:P+'build/three.tsl.js',shortCircuit:true};
 if(s.startsWith('three/addons/'))return{url:P+'examples/jsm/'+s.slice(13),shortCircuit:true};
 return n(s,c);}
export async function load(u,c,n){return u.startsWith('file:')&&u.endsWith('.js')&&u.includes('/js/')?n(u,{...c,format:'module'}):n(u,c);}`));
const G = globalThis, no = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : /Gradient$/.test(k) ? () => ({ addColorStop: no }) : k === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : no), set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener: no, removeEventListener: no, append: no, setAttribute: no, width: 1, height: 1, classList: { add: no, contains: () => false } });
G.document = { createElement: el, createElementNS: el, addEventListener: no, body: el(), documentElement: el(), head: el(), getElementById: () => null, querySelector: () => null };
G.window = G.self = G; G.location = { search: '?webgl&quality=low', href: 'http://localhost/', hostname: 'localhost', pathname: '/' };
G.addEventListener = no; G.matchMedia = () => ({ matches: false, addEventListener: no }); G.localStorage = { getItem: () => null, setItem: no };
G.screen = { width: 1000, height: 700 }; G.innerWidth = 1000; G.innerHeight = 700;
export const JS = new URL('../../js/', import.meta.url).pathname;
export const imp = (f) => import(pathToFileURL(JS + f).href);

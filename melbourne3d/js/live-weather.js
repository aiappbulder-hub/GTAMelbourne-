// Live Melbourne weather: the current conditions from Open-Meteo (https://open-meteo.com, data CC BY 4.0, free, no key, CORS ok),
// mapped onto the weather state js/weather-presets.js already cross-fades between (cloud, fog, rain amount, road wetness).
// It only ever changes the weather, never the time of day. Fetched on load and every 15 minutes; the last result is cached in
// localStorage for up to an hour so a reload does not refetch; any failure (offline, bad reply) is silent: the caller keeps
// whatever it had (the Real time look). `?wx=<WMO code>` forces a code for testing (no fetch at all).
// WMO codes: 0 clear, 1 mainly clear, 2 partly cloudy, 3 overcast, 45/48 fog, 51-57 drizzle, 61-67 rain, 71-77 snow,
// 80-82 showers, 85/86 snow showers, 95-99 thunderstorm.

export const LIVE_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-37.8136&longitude=144.9631' +
  '&current=weather_code,cloud_cover,precipitation,rain,wind_speed_10m,is_day&timezone=Australia%2FMelbourne';
const REFRESH_MS = 15 * 60 * 1000;
const CACHE_MS = 60 * 60 * 1000;
const CACHE_KEY = 'gta-melbourne3d-live-wx';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// kind -> [default cloud, base rain amount]
const KINDS = { clear: [0.05, 0], partly: [0.45, 0], overcast: [0.92, 0], fog: [0.65, 0], drizzle: [0.85, 0.25], rain: [0.95, 0.55], heavy: [1, 0.9], storm: [1, 1] };

export function kindOf(code) {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code === 65 || code === 67 || code === 82) return 'heavy';
  if (code >= 61 && code <= 67 || code === 80 || code === 81) return 'rain';
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return 'drizzle'; // (no snow here: cold drizzle)
  if (code >= 95) return 'storm';
  return 'overcast';
}

/** Raw Open-Meteo `current` values -> { kind, cloud, fog, rain, wet, lightning } (cloud and rain 0..1, fog a density multiplier) */
export function mapWeather(cur) {
  const code = Math.round(+cur.weather_code);
  const kind = kindOf(Number.isFinite(code) ? code : 3);
  const [dCloud, baseRain] = KINDS[kind];
  let cloud = Number.isFinite(+cur.cloud_cover) && cur.cloud_cover !== null && cur.cloud_cover !== undefined ? clamp(cur.cloud_cover / 100) : dCloud;
  if (kind === 'clear') cloud = Math.min(cloud, 0.35);
  else if (kind === 'partly') cloud = clamp(cloud, 0.25, 0.75);
  else cloud = Math.max(cloud, dCloud * 0.85);
  let rain = baseRain;
  const pr = Number.isFinite(+cur.precipitation) && cur.precipitation !== null ? +cur.precipitation : null;
  if (baseRain > 0 && pr !== null) rain = clamp(0.75 * baseRain + 0.25 * Math.min(1, pr / 4));
  const fog = kind === 'fog' ? 8 : kind === 'clear' ? 1 : 1 + 0.9 * cloud + 1.4 * rain;
  const wet = rain > 0 ? 0.55 + 0.45 * rain : kind === 'fog' ? 0.35 : kind === 'overcast' ? 0.2 : kind === 'partly' ? 0.1 : 0.05;
  const wind = Number.isFinite(+cur.wind_speed_10m) && cur.wind_speed_10m !== null ? +cur.wind_speed_10m : null; // km/h
  return { kind, code, cloud, fog, rain, wet, wind, lightning: kind === 'storm' };
}

export function createLiveWeather({ onUpdate = () => {}, fetchFn = (...a) => fetch(...a) } = {}) {
  const live = { enabled: false, forced: null, raw: null, mapped: null, fetchedAt: 0, lastError: null, fetches: 0, source: null };
  let timer = 0;
  try { const q = new URLSearchParams(location.search).get('wx'); if (q !== null && q !== '' && Number.isFinite(+q)) live.forced = Math.round(+q); } catch (e) { /* no url */ }

  function accept(raw, source, at) {
    live.raw = raw; live.mapped = mapWeather(raw); live.fetchedAt = at; live.source = source;
    try { onUpdate(live.mapped); } catch (e) { console.error(e); }
  }
  function loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (c && c.raw && Date.now() - c.t < CACHE_MS && Date.now() >= c.t - 60000) { accept(c.raw, 'cache', c.t); return true; }
    } catch (e) { /* none */ }
    return false;
  }
  async function fetchNow() {
    live.fetches++;
    try {
      const r = await fetchFn(LIVE_URL, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const cur = j && j.current;
      if (!cur || !Number.isFinite(+cur.weather_code)) throw new Error('no current weather');
      const t = Date.now();
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t, raw: cur })); } catch (e) { /* storage blocked */ }
      live.lastError = null;
      accept(cur, 'network', t);
    } catch (e) { live.lastError = String(e && e.message || e); } // silent: the caller keeps what it had
  }
  /** Force a WMO code (debug); optional extra raw values */
  live.force = (code, extra = {}) => { live.forced = Math.round(+code); accept({ weather_code: live.forced, ...extra }, 'forced', Date.now()); };
  /** Begin: forced code, else a fresh cache, else a fetch; then every 15 minutes */
  live.start = () => {
    if (live.enabled) return;
    live.enabled = true;
    if (live.forced !== null) { accept({ weather_code: live.forced }, 'forced', Date.now()); return; }
    if (!loadCache()) fetchNow();
    timer = setInterval(fetchNow, REFRESH_MS);
  };
  live.stop = () => { live.enabled = false; clearInterval(timer); timer = 0; };
  live.refresh = fetchNow;
  live.debug = () => ({ enabled: live.enabled, source: live.source, code: live.mapped?.code ?? null, mapped: live.mapped, raw: live.raw,
    fetchedAt: live.fetchedAt ? new Date(live.fetchedAt).toISOString() : null, fetches: live.fetches, lastError: live.lastError, forced: live.forced });
  return live;
}

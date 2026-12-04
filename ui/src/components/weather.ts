import { signal } from '@preact/signals';
import { bridge, pageHidden } from '../bridge';
import type { Weather } from './Scene';

// The weather outside, so the scenes can show it: the sky at the real sunrise and sunset, rain
// when it rains where you are, trees that bend with the real wind, ground that dries out after
// a dry week and holds puddles after rain.
//
// Location, in order: a place the user picked (pref 'weatherLoc'), the device's own position
// (coarse is plenty), or an approximate one from the IP address. Forecasts come from
// Open-Meteo (free, no key). Only rounded coordinates leave the device, and nothing about the
// user's usage does. Every failure just leaves `live` empty and the scenes fall back to the
// week's own weather.

export type Place = { lat: number; lon: number; name: string };
export type Live = {
  weather: Weather; code: number; temp: number; wind: number; isDay: boolean;
  /** 0 lush … 1 parched: a run of dry, hot days. */
  dryness: number;
  /** 0 … 1: recent rain, for puddles and a greener ground. */
  wet: number;
  sunrise: number; sunset: number; place: string; at: number;
};

export const live = signal<Live | null>(null);
export const livePlace = signal<string>('');

const CACHE = 'weatherCache';
const FRESH_MS = 20 * 60 * 1000;

function codeToWeather(code: number, wind: number): Weather {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code === 45 || code === 48) return 'fog';
  if (wind >= 28) return 'windy';
  if (code === 3 || code === 2) return 'cloudy';
  return 'clear';
}

export function savedPlace(): Place | 'off' | null {
  const v = bridge.pref('weatherLoc');
  if (!v) return null;
  if (v === 'off') return 'off';
  try {
    return JSON.parse(v) as Place;
  } catch {
    return null;
  }
}

export function setPlace(p: Place | 'off' | null) {
  bridge.pref('weatherLoc', p === null ? '' : p === 'off' ? 'off' : JSON.stringify(p));
  bridge.pref(CACHE, '');
  if (p === 'off') live.value = null;
  void loadLive(true);
}

function fromDevice(): Promise<Place | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const t = setTimeout(() => resolve(null), 9000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); resolve({ lat: p.coords.latitude, lon: p.coords.longitude, name: '' }); },
      () => { clearTimeout(t); resolve(null); },
      { enableHighAccuracy: false, maximumAge: 6 * 3600 * 1000, timeout: 8000 },
    );
  });
}

/** An approximate place from the IP address. Two services, because a free one rate-limits
 *  or goes down now and then, and on Windows the IP is usually the only position there is. */
async function fromIp(): Promise<Place | null> {
  const tries: [string, (j: any) => Place | null][] = [
    ['https://ipapi.co/json/', (j) => (typeof j.latitude === 'number' ? { lat: j.latitude, lon: j.longitude, name: j.city || '' } : null)],
    ['https://ipwho.is/', (j) => (j.success !== false && typeof j.latitude === 'number' ? { lat: j.latitude, lon: j.longitude, name: j.city || '' } : null)],
  ];
  for (const [url, read] of tries) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(url, { signal: ctl.signal });
      clearTimeout(t);
      const p = read(await r.json());
      if (p) return p;
    } catch {}
  }
  return null;
}

export async function searchPlaces(q: string): Promise<Place[]> {
  if (q.trim().length < 2) return [];
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&name=${encodeURIComponent(q.trim())}`);
    const j = await r.json();
    return (j.results ?? []).map((x: any) => ({ lat: x.latitude, lon: x.longitude, name: [x.name, x.admin1, x.country_code].filter(Boolean).join(', ') }));
  } catch {
    return [];
  }
}

let loading: Promise<void> | null = null;

export function loadLive(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    const saved = savedPlace();
    if (saved === 'off') return;
    if (!force) {
      try {
        const c = JSON.parse(bridge.pref(CACHE) || 'null') as Live | null;
        if (c && Date.now() - c.at < FRESH_MS) {
          live.value = c;
          livePlace.value = c.place;
          return;
        }
      } catch {}
    }
    // The desktop webviews rarely have a position source (and WebView2 can sit on a prompt),
    // so computers go straight to the IP; phones and browsers ask the device first.
    const place = saved ?? (bridge.kind === 'desktop' ? null : await fromDevice()) ?? (await fromIp());
    if (!place) return;
    const lat = place.lat.toFixed(2), lon = place.lon.toFixed(2);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,weather_code,wind_speed_10m,is_day&daily=precipitation_sum,temperature_2m_max,sunrise,sunset&past_days=10&forecast_days=1&timezone=auto`);
      const j = await r.json();
      const c = j.current;
      const rain: number[] = j.daily.precipitation_sum ?? [];
      const tmax: number[] = j.daily.temperature_2m_max ?? [];
      let dryDays = 0;
      for (let i = rain.length - 1; i >= 0 && (rain[i] ?? 0) < 0.5; i--) dryDays++;
      const heat = Math.max(0, Math.min(1, ((tmax[tmax.length - 1] ?? 25) - 28) / 12));
      const recent = rain.slice(-3).reduce((s, v) => s + (v || 0), 0);
      const name = place.name || (await reverseName(place)) || '';
      const l: Live = {
        weather: codeToWeather(c.weather_code, c.wind_speed_10m),
        code: c.weather_code,
        temp: Math.round(c.temperature_2m),
        wind: c.wind_speed_10m,
        isDay: c.is_day === 1,
        dryness: recent > 2 ? 0 : Math.min(1, dryDays / 12 + heat * 0.35),
        wet: Math.min(1, recent / 15 + (c.precipitation > 0 ? 0.4 : 0)),
        sunrise: Date.parse(j.daily.sunrise?.[j.daily.sunrise.length - 1] ?? '') || 0,
        sunset: Date.parse(j.daily.sunset?.[j.daily.sunset.length - 1] ?? '') || 0,
        place: name,
        at: Date.now(),
      };
      live.value = l;
      livePlace.value = name;
      bridge.pref(CACHE, JSON.stringify(l));
    } catch {}
  })().finally(() => { loading = null; });
  return loading;
}

async function reverseName(p: Place): Promise<string> {
  try {
    const r = await fetch(`https://ipapi.co/json/`);
    const j = await r.json();
    // Only trust the IP's city when it's near the device's position.
    if (typeof j.latitude === 'number' && Math.abs(j.latitude - p.lat) < 0.6 && Math.abs(j.longitude - p.lon) < 0.6) return j.city || '';
  } catch {}
  return '';
}

/** Kept fresh while the app is in front; nothing runs in the background. */
export function startLiveWeather() {
  void loadLive();
  setInterval(() => !pageHidden() && void loadLive(), FRESH_MS);
  document.addEventListener('visibilitychange', () => !pageHidden() && void loadLive());
}

export const WEATHER_LABEL: Record<Weather, string> = {
  clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', fog: 'Fog',
  windy: 'Windy', drizzle: 'Drizzle', golden: 'Sunny', aurora: 'Clear night',
};

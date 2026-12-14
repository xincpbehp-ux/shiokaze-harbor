/**
 * Time-of-day + weather model.
 *
 * `computeEnv(time, weather, out)` produces a complete, flat Environment snapshot
 * (colours are THREE.Color in linear working space). The main loop smoothly damps a
 * `current` Environment toward a freshly computed target, then hands `current` to
 * every world module. Modules should only READ env and update their own uniforms /
 * materials; never mutate env.
 *
 * Time is continuous hours [0, 24). Sun rises in the east (+X, screen right) and
 * sets over the sea to the west (-X, screen left). Moon mirrors the arc at night.
 */
import * as THREE from 'three';
import { clamp, lerp, smoothstep, TAU } from './utils';

export type WeatherKey = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog';

export interface WeatherPreset {
  key: WeatherKey;
  label: string;
  labelEn: string;
  cloud: number; // 0..1 sky coverage
  rain: number; // 0..1
  snow: number; // 0..1
  fog: number; // 0..1 extra mist
  wind: number; // 0..1
  tempOffset: number; // °C
}

export const WEATHER_PRESETS: Record<WeatherKey, WeatherPreset> = {
  clear: { key: 'clear', label: '晴れ', labelEn: 'Clear', cloud: 0.16, rain: 0, snow: 0, fog: 0.04, wind: 0.28, tempOffset: 0 },
  cloudy: { key: 'cloudy', label: '曇り', labelEn: 'Cloudy', cloud: 0.86, rain: 0, snow: 0, fog: 0.1, wind: 0.42, tempOffset: -1.5 },
  rain: { key: 'rain', label: '雨', labelEn: 'Rain', cloud: 0.97, rain: 1, snow: 0, fog: 0.42, wind: 0.8, tempOffset: -4 },
  snow: { key: 'snow', label: '雪', labelEn: 'Snow', cloud: 0.9, rain: 0, snow: 1, fog: 0.36, wind: 0.42, tempOffset: -8 },
  fog: { key: 'fog', label: '霧', labelEn: 'Fog', cloud: 0.62, rain: 0, snow: 0, fog: 1, wind: 0.14, tempOffset: -2 },
};

export const WEATHER_ORDER: WeatherKey[] = ['clear', 'cloudy', 'rain', 'snow', 'fog'];

/** Smoothable weather amounts (rain.fog etc. are blended by the main loop). */
export interface WeatherState {
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  wind: number;
  tempOffset: number;
  /** key of the dominant target preset, for labels */
  key: WeatherKey;
}

export function weatherStateFromPreset(key: WeatherKey): WeatherState {
  const p = WEATHER_PRESETS[key];
  return { cloud: p.cloud, rain: p.rain, snow: p.snow, fog: p.fog, wind: p.wind, tempOffset: p.tempOffset, key };
}

export interface Environment {
  // time / celestial
  time: number;
  night: number; // 0 day .. 1 deep night
  daylight: number;
  sunDir: THREE.Vector3; // unit vector pointing from scene toward the sun
  moonDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  moonColor: THREE.Color;
  moonIntensity: number;
  sunDisk: THREE.Color;
  moonDisk: THREE.Color;
  starAlpha: number;
  // sky
  zenith: THREE.Color;
  horizon: THREE.Color;
  haze: THREE.Color;
  cloudLit: THREE.Color;
  cloudShade: THREE.Color;
  cloudAmount: number; // 0..1 coverage
  // ambient rig
  ambientColor: THREE.Color;
  ambientIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  // fog
  fogColor: THREE.Color;
  fogDensity: number; // exp2 density
  // sea
  seaDeep: THREE.Color;
  seaShallow: THREE.Color;
  seaFoam: THREE.Color;
  glintColor: THREE.Color;
  glintStrength: number;
  waveAmp: number; // 0.4 calm .. 1.6 stormy
  // artificial lights
  lampGlow: number; // 0..1 (street lamps, lanterns)
  windowGlow: number; // 0..1
  beamAlpha: number; // lighthouse beam strength (can exceed 1 for bloom)
  // weather state (smoothed)
  rain: number;
  snow: number;
  fogAmount: number;
  wind: number;
  cloud: number;
  wetness: number;
  snowCover: number;
  lightning: number;
  // post
  exposure: number;
  // UI helpers
  temperature: number;
  phaseLabel: string;
  phaseEn: string;
  weatherLabel: string;
  weatherLabelEn: string;
}

/* ------------------------------------------------------------------ */
/* Keyframes                                                           */
/* ------------------------------------------------------------------ */

interface Keyframe {
  t: number;
  zenith: string;
  horizon: string;
  haze: string;
  sun: string;
  sunI: number;
  ambient: string;
  ambientI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  sunDisk: string;
  moonDisk: string;
  cloudLit: string;
  cloudShade: string;
  seaDeep: string;
  seaShallow: string;
  seaFoam: string;
  glint: string;
  glintI: number;
  fog: string;
  fogDensity: number;
  exposure: number;
  night: number;
  lamps: number;
  beam: number;
  star: number;
  moonI: number;
}

const KEYS: Keyframe[] = [
  {
    t: 0,
    zenith: '#0a1030', horizon: '#23345e', haze: '#1a264a',
    sun: '#ffe6c0', sunI: 0,
    ambient: '#5a6fa8', ambientI: 0.36,
    hemiSky: '#33477f', hemiGround: '#141a2a', hemiI: 0.46,
    sunDisk: '#ffd9a0', moonDisk: '#eaf1ff',
    cloudLit: '#5c688e', cloudShade: '#283250',
    seaDeep: '#0a1d3a', seaShallow: '#173b5c', seaFoam: '#a9bcd8', glint: '#c9d8ff', glintI: 0.7,
    fog: '#1a264a', fogDensity: 0.0036, exposure: 1.0,
    night: 1, lamps: 1, beam: 1, star: 1, moonI: 1.15,
  },
  {
    t: 4.4,
    zenith: '#131b44', horizon: '#3b4268', haze: '#2c3358',
    sun: '#ffd9b0', sunI: 0,
    ambient: '#5f6f9e', ambientI: 0.37,
    hemiSky: '#3f4f86', hemiGround: '#1a1c2c', hemiI: 0.48,
    sunDisk: '#ffcf9a', moonDisk: '#eaf1ff',
    cloudLit: '#6b6a94', cloudShade: '#2c3054',
    seaDeep: '#0d2444', seaShallow: '#1d4364', seaFoam: '#b4c6de', glint: '#d6d6ff', glintI: 0.62,
    fog: '#2c3358', fogDensity: 0.0034, exposure: 1.0,
    night: 0.88, lamps: 0.96, beam: 0.92, star: 0.75, moonI: 1.05,
  },
  {
    t: 5.5,
    zenith: '#2a3a72', horizon: '#a06f86', haze: '#7e5f7e',
    sun: '#ffb27a', sunI: 0.65,
    ambient: '#7b7fae', ambientI: 0.42,
    hemiSky: '#8f7fa8', hemiGround: '#3a3a4e', hemiI: 0.56,
    sunDisk: '#ffc58a', moonDisk: '#eaf1ff',
    cloudLit: '#e8a9a0', cloudShade: '#6b5a7c',
    seaDeep: '#14365a', seaShallow: '#2c6280', seaFoam: '#d8d2e0', glint: '#ffc79a', glintI: 0.9,
    fog: '#7e5f7e', fogDensity: 0.0033, exposure: 1.02,
    night: 0.48, lamps: 0.82, beam: 0.62, star: 0.28, moonI: 0.55,
  },
  {
    t: 6.4,
    zenith: '#3f64a8', horizon: '#ffba8a', haze: '#e89a7a',
    sun: '#ffc890', sunI: 1.85,
    ambient: '#8b93c2', ambientI: 0.5,
    hemiSky: '#c9b8d0', hemiGround: '#6e5c54', hemiI: 0.68,
    sunDisk: '#ffe0a8', moonDisk: '#eaf1ff',
    cloudLit: '#ffd0b0', cloudShade: '#8a7a9e',
    seaDeep: '#1d4a80', seaShallow: '#3a8aa8', seaFoam: '#f0e8e8', glint: '#ffd9a0', glintI: 1.2,
    fog: '#e8a98a', fogDensity: 0.003, exposure: 1.0,
    night: 0.1, lamps: 0.36, beam: 0.14, star: 0, moonI: 0.15,
  },
  {
    t: 7.6,
    zenith: '#3a80cc', horizon: '#ffd9b8', haze: '#f2c9a5',
    sun: '#fff0cf', sunI: 2.3,
    ambient: '#9aa6d6', ambientI: 0.52,
    hemiSky: '#c9e3ff', hemiGround: '#8a7a68', hemiI: 0.75,
    sunDisk: '#fff2cc', moonDisk: '#eaf1ff',
    cloudLit: '#fff4e0', cloudShade: '#b9b3c8',
    seaDeep: '#1d5a98', seaShallow: '#3f9fb8', seaFoam: '#f6f4ec', glint: '#ffe7b0', glintI: 1.1,
    fog: '#f2d9bc', fogDensity: 0.0026, exposure: 1.0,
    night: 0, lamps: 0.12, beam: 0, star: 0, moonI: 0,
  },
  {
    t: 12,
    zenith: '#2c7ad6', horizon: '#bfe4f5', haze: '#d6eef8',
    sun: '#fff7e6', sunI: 2.65,
    ambient: '#a9b6e0', ambientI: 0.55,
    hemiSky: '#cfe8ff', hemiGround: '#9a8a76', hemiI: 0.82,
    sunDisk: '#fffbe8', moonDisk: '#eaf1ff',
    cloudLit: '#ffffff', cloudShade: '#c2c8dc',
    seaDeep: '#1a5fa8', seaShallow: '#3fb2c8', seaFoam: '#f8fcff', glint: '#fff4d0', glintI: 1.2,
    fog: '#cfe9f4', fogDensity: 0.0022, exposure: 1.0,
    night: 0, lamps: 0.06, beam: 0, star: 0, moonI: 0,
  },
  {
    t: 16,
    zenith: '#3279cc', horizon: '#d8e4e2', haze: '#ecd9b8',
    sun: '#fff0d0', sunI: 2.5,
    ambient: '#a6b0d8', ambientI: 0.53,
    hemiSky: '#cfe4ff', hemiGround: '#9a8672', hemiI: 0.8,
    sunDisk: '#ffefc0', moonDisk: '#eaf1ff',
    cloudLit: '#fff6e2', cloudShade: '#b9bcd4',
    seaDeep: '#1c5c9e', seaShallow: '#42aec2', seaFoam: '#f6fbff', glint: '#ffedb8', glintI: 1.15,
    fog: '#e8dcc4', fogDensity: 0.0024, exposure: 1.0,
    night: 0, lamps: 0.1, beam: 0, star: 0, moonI: 0,
  },
  {
    t: 17.6,
    zenith: '#4a6fb8', horizon: '#ffd08a', haze: '#ffc98a',
    sun: '#ffcf88', sunI: 2.45,
    ambient: '#b09cc0', ambientI: 0.5,
    hemiSky: '#ffd9b0', hemiGround: '#7a6258', hemiI: 0.78,
    sunDisk: '#ffe0a0', moonDisk: '#eaf1ff',
    cloudLit: '#ffe0b0', cloudShade: '#8a7898',
    seaDeep: '#1b4a80', seaShallow: '#3d8a9e', seaFoam: '#f6ead8', glint: '#ffd98a', glintI: 1.5,
    fog: '#ffd0a0', fogDensity: 0.0028, exposure: 1.02,
    night: 0.05, lamps: 0.3, beam: 0.06, star: 0, moonI: 0,
  },
  {
    t: 18.45,
    zenith: '#4f4a92', horizon: '#ff9a6a', haze: '#ff9e78',
    sun: '#ff9e5c', sunI: 2.2,
    ambient: '#a585b4', ambientI: 0.48,
    hemiSky: '#ffb088', hemiGround: '#5e4858', hemiI: 0.72,
    sunDisk: '#ffb060', moonDisk: '#eaf1ff',
    cloudLit: '#ffb078', cloudShade: '#6c5a86',
    seaDeep: '#1d3d72', seaShallow: '#3a6f8a', seaFoam: '#f2d8c8', glint: '#ffb060', glintI: 1.7,
    fog: '#ff9a78', fogDensity: 0.003, exposure: 1.04,
    night: 0.3, lamps: 0.75, beam: 0.36, star: 0.06, moonI: 0.1,
  },
  {
    t: 19.3,
    zenith: '#202c62', horizon: '#a05e70', haze: '#6a4a68',
    sun: '#ff9a6a', sunI: 0.32,
    ambient: '#7472ac', ambientI: 0.42,
    hemiSky: '#7a6a9a', hemiGround: '#2a2438', hemiI: 0.56,
    sunDisk: '#ffb070', moonDisk: '#eaf1ff',
    cloudLit: '#a07490', cloudShade: '#3f3a62',
    seaDeep: '#102a52', seaShallow: '#244a6e', seaFoam: '#b8b4d0', glint: '#ffb080', glintI: 1.1,
    fog: '#6a4a68', fogDensity: 0.0032, exposure: 1.02,
    night: 0.74, lamps: 1, beam: 0.9, star: 0.52, moonI: 0.6,
  },
  {
    t: 20.6,
    zenith: '#0c1434', horizon: '#263a66', haze: '#1d2a50',
    sun: '#ffe6c0', sunI: 0,
    ambient: '#5a6fa8', ambientI: 0.36,
    hemiSky: '#34487f', hemiGround: '#141a2a', hemiI: 0.46,
    sunDisk: '#ffd9a0', moonDisk: '#eaf1ff',
    cloudLit: '#5c688e', cloudShade: '#283250',
    seaDeep: '#0a1d3a', seaShallow: '#173b5c', seaFoam: '#a9bcd8', glint: '#c9d8ff', glintI: 0.7,
    fog: '#1d2a50', fogDensity: 0.0036, exposure: 1.0,
    night: 1, lamps: 1, beam: 1, star: 0.95, moonI: 1.15,
  },
  {
    t: 24,
    zenith: '#0a1030', horizon: '#23345e', haze: '#1a264a',
    sun: '#ffe6c0', sunI: 0,
    ambient: '#5a6fa8', ambientI: 0.36,
    hemiSky: '#33477f', hemiGround: '#141a2a', hemiI: 0.46,
    sunDisk: '#ffd9a0', moonDisk: '#eaf1ff',
    cloudLit: '#5c688e', cloudShade: '#283250',
    seaDeep: '#0a1d3a', seaShallow: '#173b5c', seaFoam: '#a9bcd8', glint: '#c9d8ff', glintI: 0.7,
    fog: '#1a264a', fogDensity: 0.0036, exposure: 1.0,
    night: 1, lamps: 1, beam: 1, star: 1, moonI: 1.15,
  },
];

/* Pre-convert keyframe colours to linear THREE.Color once. */
type ColorField =
  | 'zenith' | 'horizon' | 'haze' | 'sun' | 'ambient' | 'hemiSky' | 'hemiGround'
  | 'sunDisk' | 'moonDisk' | 'cloudLit' | 'cloudShade' | 'seaDeep' | 'seaShallow'
  | 'seaFoam' | 'glint' | 'fog';
const COLOR_FIELDS: ColorField[] = [
  'zenith', 'horizon', 'haze', 'sun', 'ambient', 'hemiSky', 'hemiGround', 'sunDisk',
  'moonDisk', 'cloudLit', 'cloudShade', 'seaDeep', 'seaShallow', 'seaFoam', 'glint', 'fog',
];
const keyColors: Record<ColorField, THREE.Color>[] = KEYS.map((k) => {
  const out = {} as Record<ColorField, THREE.Color>;
  for (const f of COLOR_FIELDS) out[f] = new THREE.Color(k[f] as string);
  return out;
});

/* ------------------------------------------------------------------ */
/* Creation & smoothing                                                */
/* ------------------------------------------------------------------ */

export function createEnv(): Environment {
  const black = () => new THREE.Color(0, 0, 0);
  return {
    time: 12,
    night: 0,
    daylight: 1,
    sunDir: new THREE.Vector3(0, 1, 0.4).normalize(),
    moonDir: new THREE.Vector3(0, 1, 0.4).normalize(),
    sunColor: new THREE.Color('#fff7e6'),
    sunIntensity: 2.6,
    moonColor: new THREE.Color('#9fb8ff'),
    moonIntensity: 0,
    sunDisk: new THREE.Color('#fffbe8'),
    moonDisk: new THREE.Color('#eaf1ff'),
    starAlpha: 0,
    zenith: new THREE.Color('#2c7ad6'),
    horizon: new THREE.Color('#bfe4f5'),
    haze: new THREE.Color('#d6eef8'),
    cloudLit: new THREE.Color('#ffffff'),
    cloudShade: new THREE.Color('#c2c8dc'),
    cloudAmount: 0.2,
    ambientColor: new THREE.Color('#a9b6e0'),
    ambientIntensity: 0.55,
    hemiSky: new THREE.Color('#cfe8ff'),
    hemiGround: new THREE.Color('#9a8a76'),
    hemiIntensity: 0.82,
    fogColor: new THREE.Color('#cfe9f4'),
    fogDensity: 0.0022,
    seaDeep: new THREE.Color('#1a5fa8'),
    seaShallow: new THREE.Color('#3fb2c8'),
    seaFoam: new THREE.Color('#f8fcff'),
    glintColor: new THREE.Color('#fff4d0'),
    glintStrength: 1.2,
    waveAmp: 1,
    lampGlow: 0,
    windowGlow: 0,
    beamAlpha: 0,
    rain: 0,
    snow: 0,
    fogAmount: 0,
    wind: 0.28,
    cloud: 0.16,
    wetness: 0,
    snowCover: 0,
    lightning: 0,
    exposure: 1,
    temperature: 22,
    phaseLabel: '真昼',
    phaseEn: 'Midday',
    weatherLabel: '晴れ',
    weatherLabelEn: 'Clear',
  };
}

export function cloneEnv(src: Environment, dst: Environment = createEnv()): Environment {
  dst.time = src.time;
  dst.night = src.night;
  dst.daylight = src.daylight;
  dst.sunDir.copy(src.sunDir);
  dst.moonDir.copy(src.moonDir);
  dst.sunColor.copy(src.sunColor);
  dst.sunIntensity = src.sunIntensity;
  dst.moonColor.copy(src.moonColor);
  dst.moonIntensity = src.moonIntensity;
  dst.sunDisk.copy(src.sunDisk);
  dst.moonDisk.copy(src.moonDisk);
  dst.starAlpha = src.starAlpha;
  dst.zenith.copy(src.zenith);
  dst.horizon.copy(src.horizon);
  dst.haze.copy(src.haze);
  dst.cloudLit.copy(src.cloudLit);
  dst.cloudShade.copy(src.cloudShade);
  dst.cloudAmount = src.cloudAmount;
  dst.ambientColor.copy(src.ambientColor);
  dst.ambientIntensity = src.ambientIntensity;
  dst.hemiSky.copy(src.hemiSky);
  dst.hemiGround.copy(src.hemiGround);
  dst.hemiIntensity = src.hemiIntensity;
  dst.fogColor.copy(src.fogColor);
  dst.fogDensity = src.fogDensity;
  dst.seaDeep.copy(src.seaDeep);
  dst.seaShallow.copy(src.seaShallow);
  dst.seaFoam.copy(src.seaFoam);
  dst.glintColor.copy(src.glintColor);
  dst.glintStrength = src.glintStrength;
  dst.waveAmp = src.waveAmp;
  dst.lampGlow = src.lampGlow;
  dst.windowGlow = src.windowGlow;
  dst.beamAlpha = src.beamAlpha;
  dst.rain = src.rain;
  dst.snow = src.snow;
  dst.fogAmount = src.fogAmount;
  dst.wind = src.wind;
  dst.cloud = src.cloud;
  dst.wetness = src.wetness;
  dst.snowCover = src.snowCover;
  dst.lightning = src.lightning;
  dst.exposure = src.exposure;
  dst.temperature = src.temperature;
  dst.phaseLabel = src.phaseLabel;
  dst.phaseEn = src.phaseEn;
  dst.weatherLabel = src.weatherLabel;
  dst.weatherLabelEn = src.weatherLabelEn;
  return dst;
}

const COLOR_KEYS: (keyof Environment)[] = [
  'sunColor', 'moonColor', 'sunDisk', 'moonDisk', 'zenith', 'horizon', 'haze', 'cloudLit',
  'cloudShade', 'ambientColor', 'hemiSky', 'hemiGround', 'fogColor', 'seaDeep', 'seaShallow',
  'seaFoam', 'glintColor',
];
const NUMBER_KEYS: (keyof Environment)[] = [
  'night', 'daylight', 'sunIntensity', 'moonIntensity', 'starAlpha', 'cloudAmount',
  'ambientIntensity', 'hemiIntensity', 'fogDensity', 'glintStrength', 'waveAmp', 'lampGlow',
  'windowGlow', 'beamAlpha', 'rain', 'snow', 'fogAmount', 'wind', 'cloud', 'wetness',
  'snowCover', 'exposure', 'temperature',
];

/** Smooth every numeric/environment field of `current` toward `target`. */
export function dampEnv(current: Environment, target: Environment, lambda: number, dt: number): void {
  const k = 1 - Math.exp(-lambda * dt);
  for (const key of NUMBER_KEYS) {
    const a = current[key] as unknown as number;
    const b = target[key] as unknown as number;
    (current[key] as unknown as number) = a + (b - a) * k;
  }
  for (const key of COLOR_KEYS) {
    (current[key] as THREE.Color).lerp(target[key] as THREE.Color, k);
  }
  current.sunDir.lerp(target.sunDir, k).normalize();
  current.moonDir.lerp(target.moonDir, k).normalize();
  // labels follow target immediately
  current.time = target.time;
  current.phaseLabel = target.phaseLabel;
  current.phaseEn = target.phaseEn;
  current.weatherLabel = target.weatherLabel;
  current.weatherLabelEn = target.weatherLabelEn;
  // lightning is transient: copy
  current.lightning = target.lightning;
}

/* ------------------------------------------------------------------ */
/* Celestial helpers                                                   */
/* ------------------------------------------------------------------ */

export function sunDirectionAt(time: number, out: THREE.Vector3): THREE.Vector3 {
  // Sunrise 05:48, sunset 18:48 — keeps the sun just above the horizon through the 18:45 sunset keyframe.
  const a = ((time - 5.8) / 13.0) * Math.PI; // 0 at sunrise, π/2 noon, π at sunset
  const x = Math.cos(a);
  const y = Math.sin(a) * 0.94;
  const z = 0.4 + 0.24 * Math.sin(clamp(a, 0, Math.PI));
  return out.set(x, y, z).normalize();
}

export function moonDirectionAt(time: number, out: THREE.Vector3): THREE.Vector3 {
  // A low, storybook moon hanging over the town roofs in the western sky through the night.
  const h = ((time % 24) + 24) % 24;
  const n = h >= 18 ? (h - 18) / 12 : (h + 6) / 12; // 0 at dusk → 1 at dawn
  const az = ((-46 + 26 * n) * Math.PI) / 180;
  const el = ((3.2 + 2.2 * Math.sin(Math.PI * n)) * Math.PI) / 180;
  const ce = Math.cos(el);
  return out.set(Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce).normalize();
}

export function getPhase(time: number): { label: string; en: string } {
  const h = ((time % 24) + 24) % 24;
  if (h < 4.5) return { label: '深夜', en: 'Midnight' };
  if (h < 6.0) return { label: '夜明け', en: 'Dawn' };
  if (h < 8.5) return { label: '朝', en: 'Morning' };
  if (h < 11.5) return { label: '午前', en: 'Late Morning' };
  if (h < 14.0) return { label: '真昼', en: 'Midday' };
  if (h < 16.5) return { label: '午後', en: 'Afternoon' };
  if (h < 18.0) return { label: '夕方', en: 'Golden Hour' };
  if (h < 19.1) return { label: '夕焼け', en: 'Sunset' };
  if (h < 20.5) return { label: '宵の口', en: 'Dusk' };
  return { label: '夜', en: 'Night' };
}

/* ------------------------------------------------------------------ */
/* Overcast helpers                                                    */
/* ------------------------------------------------------------------ */

const _gray = new THREE.Color();
const _tmp = new THREE.Color();

/** Mix a colour toward a bluish-gray of the same luminance. */
function toOvercast(c: THREE.Color, amount: number, keepHue = 0.16): void {
  if (amount <= 0.0001) return;
  const lum = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  _gray.setRGB(lum * 0.92 + 0.012, lum * 0.97 + 0.016, lum * 1.06 + 0.022);
  _gray.lerp(c, keepHue);
  c.lerp(_gray, amount);
}

/* ------------------------------------------------------------------ */
/* computeEnv                                                          */
/* ------------------------------------------------------------------ */

const _sun = new THREE.Vector3();
const _moon = new THREE.Vector3();

/**
 * Compute the target environment for a given time and smoothed weather state.
 * Writes into `out` (reuse one Environment per call site to avoid GC).
 */
export function computeEnv(time: number, weather: WeatherState, out: Environment): Environment {
  const h = ((time % 24) + 24) % 24;
  // ---- interpolate keyframes ----
  let i = 0;
  while (i < KEYS.length - 2 && h > KEYS[i + 1].t) i++;
  const k0 = KEYS[i];
  const k1 = KEYS[i + 1];
  const span = k1.t - k0.t;
  const f = span > 0 ? clamp((h - k0.t) / span) : 0;
  const c0 = keyColors[i];
  const c1 = keyColors[i + 1];
  const num = (a: number, b: number) => lerp(a, b, f);

  out.time = h;
  out.zenith.lerpColors(c0.zenith, c1.zenith, f);
  out.horizon.lerpColors(c0.horizon, c1.horizon, f);
  out.haze.lerpColors(c0.haze, c1.haze, f);
  out.sunColor.lerpColors(c0.sun, c1.sun, f);
  out.sunIntensity = num(k0.sunI, k1.sunI);
  out.ambientColor.lerpColors(c0.ambient, c1.ambient, f);
  out.ambientIntensity = num(k0.ambientI, k1.ambientI);
  out.hemiSky.lerpColors(c0.hemiSky, c1.hemiSky, f);
  out.hemiGround.lerpColors(c0.hemiGround, c1.hemiGround, f);
  out.hemiIntensity = num(k0.hemiI, k1.hemiI);
  out.sunDisk.lerpColors(c0.sunDisk, c1.sunDisk, f);
  out.moonDisk.lerpColors(c0.moonDisk, c1.moonDisk, f);
  out.cloudLit.lerpColors(c0.cloudLit, c1.cloudLit, f);
  out.cloudShade.lerpColors(c0.cloudShade, c1.cloudShade, f);
  out.seaDeep.lerpColors(c0.seaDeep, c1.seaDeep, f);
  out.seaShallow.lerpColors(c0.seaShallow, c1.seaShallow, f);
  out.seaFoam.lerpColors(c0.seaFoam, c1.seaFoam, f);
  out.glintColor.lerpColors(c0.glint, c1.glint, f);
  out.glintStrength = num(k0.glintI, k1.glintI);
  out.fogColor.lerpColors(c0.fog, c1.fog, f);
  out.fogDensity = num(k0.fogDensity, k1.fogDensity);
  out.exposure = num(k0.exposure, k1.exposure);
  out.night = num(k0.night, k1.night);
  out.moonIntensity = num(k0.moonI, k1.moonI);
  out.starAlpha = num(k0.star, k1.star);
  out.lampGlow = num(k0.lamps, k1.lamps);
  out.beamAlpha = num(k0.beam, k1.beam);

  // ---- celestial directions ----
  sunDirectionAt(h, _sun);
  moonDirectionAt(h, _moon);
  out.sunDir.copy(_sun);
  out.moonDir.copy(_moon);
  out.daylight = clamp(1 - out.night);
  out.sunColor.copy(c0.sun).lerp(c1.sun, f);

  // ---- weather blending ----
  const w = weather;
  const overcast = clamp(0.92 * w.cloud + 0.22 * w.rain + 0.18 * w.snow + 0.2 * w.fog + 0.1 * w.snow);
  out.cloud = w.cloud;
  out.rain = w.rain;
  out.snow = w.snow;
  out.fogAmount = w.fog;
  out.wind = w.wind;
  out.cloudAmount = clamp(w.cloud + 0.1 * w.fog);
  out.wetness = clamp(w.rain * 0.95 + w.snow * 0.25);
  out.snowCover = clamp(w.snow * 0.9);

  // sun/moon dim under cloud
  out.sunIntensity *= 1 - 0.8 * overcast;
  out.moonIntensity *= 1 - 0.74 * overcast;

  // overcast lifts ambient + hemi slightly, flattens the light
  out.ambientIntensity *= 1 + 0.28 * overcast;
  out.hemiIntensity *= 1 + 0.26 * overcast;

  // sky, clouds, fog gray-out
  toOvercast(out.zenith, overcast * 0.88);
  toOvercast(out.horizon, overcast * 0.86, 0.2);
  toOvercast(out.haze, overcast * 0.86, 0.2);
  toOvercast(out.cloudLit, overcast * 0.5, 0.05);
  toOvercast(out.cloudShade, overcast * 0.55, 0.08);
  // overcast day clouds are bright; push cloudLit up a bit
  out.cloudLit.lerp(_tmp.copy(out.horizon).multiplyScalar(1.03), 0.42 * overcast);
  toOvercast(out.fogColor, overcast * 0.8, 0.22);
  // rain: deeper, moodier overcast so lit windows & lanterns carry the scene
  if (w.rain > 0.001) {
    out.zenith.multiplyScalar(1 - 0.16 * w.rain);
    out.horizon.multiplyScalar(1 - 0.12 * w.rain);
    out.haze.multiplyScalar(1 - 0.12 * w.rain);
    out.cloudLit.multiplyScalar(1 - 0.12 * w.rain);
    out.fogColor.multiplyScalar(1 - 0.08 * w.rain);
  }
  // snow: cooler, slightly deeper overcast light so white roofs don't vanish into the sky
  if (w.snow > 0.001) {
    out.zenith.multiplyScalar(1 - 0.15 * w.snow);
    out.horizon.multiplyScalar(1 - 0.1 * w.snow);
    out.haze.multiplyScalar(1 - 0.08 * w.snow);
    out.cloudLit.multiplyScalar(1 - 0.08 * w.snow);
    out.ambientIntensity *= 1 - 0.12 * w.snow;
    out.hemiIntensity *= 1 - 0.1 * w.snow;
  }

  // fog / haze
  out.fogColor.lerp(out.horizon, 0.35 * w.fog + 0.12 * overcast);
  out.fogDensity += w.fog * 0.0062 + w.rain * 0.0012 + w.snow * 0.0018;
  out.fogDensity *= 1 + 0.18 * overcast;

  // sea: flat, gray, cold under overcast; foam bright
  toOvercast(out.seaDeep, overcast * 0.72, 0.18);
  toOvercast(out.seaShallow, overcast * 0.72, 0.18);
  toOvercast(out.seaFoam, overcast * 0.45, 0.1);
  out.glintStrength *= clamp(1 - 0.9 * w.rain - 0.6 * w.snow - 0.55 * w.fog - 0.55 * overcast, 0.08, 1);
  out.waveAmp = 0.62 + w.wind * 0.95 + w.rain * 0.28 + w.snow * 0.08;
  // hard wind raises foam; rain darkens the sea slightly
  out.seaDeep.multiplyScalar(1 - 0.14 * w.rain);
  out.seaShallow.multiplyScalar(1 - 0.1 * w.rain);

  // artificial lights come on with darkness, a touch more under heavy cloud
  out.lampGlow = clamp(out.lampGlow + 0.16 * overcast);
  out.windowGlow = clamp(out.lampGlow * 1.05);
  out.beamAlpha = clamp(out.beamAlpha * (1 + 0.55 * w.fog + 0.3 * w.rain + 0.35 * w.snow), 0, 1.5);

  // stars vanish behind cloud/fog
  out.starAlpha *= clamp(1 - 0.95 * overcast - 0.8 * w.fog - 0.5 * w.snow, 0, 1);

  // temperature
  out.temperature = 18 + 8 * Math.sin(((h - 9) / 24) * TAU) + w.tempOffset;

  // labels
  const phase = getPhase(h);
  out.phaseLabel = phase.label;
  out.phaseEn = phase.en;
  const preset = WEATHER_PRESETS[w.key] ?? WEATHER_PRESETS.clear;
  out.weatherLabel = preset.label;
  out.weatherLabelEn = preset.labelEn;

  out.lightning = 0;
  return out;
}

/** Convenience for modules that only need a quick "is it dark" value. */
export function isNight(env: Environment): boolean {
  return env.night > 0.5;
}

export { smoothstep };

/**
 * 潮風小港 · SHIOKAZE HARBOR — entry point.
 *
 * Wires the cel-shaded harbor together:
 *   renderer (HDR pipeline) → environment (time + weather) → world systems → camera → UI.
 *
 * URL parameters (also used by scripts/shot.mjs):
 *   time=17.8  weather=clear  cam=overview  ui=0  instant=1  auto=0  autoWeather=0  only=sky,sea,...
 */
import '@fontsource/shippori-mincho/500.css';
import '@fontsource/shippori-mincho/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import '@fontsource/zen-kaku-gothic-new/400.css';
import '@fontsource/zen-kaku-gothic-new/500.css';
import '@fontsource/zen-kaku-gothic-new/700.css';
import './styles.css';

import * as THREE from 'three';
import {
  cloneEnv,
  computeEnv,
  createEnv,
  dampEnv,
  weatherStateFromPreset,
  WEATHER_PRESETS,
  WEATHER_ORDER,
  type Environment,
  type WeatherKey,
  type WeatherState,
} from './core/env';
import { CAM_ORDER, CAM_PRESETS, CameraRig, type CamKey } from './core/camera';
import { setOutlineAtmosphere } from './core/toon';
import { clamp, damp, lerp } from './core/utils';
import { PostFX } from './world/postfx';
import { SkySystem } from './world/sky';
import { SeaSystem } from './world/sea';
import { TerrainSystem } from './world/terrain';
import { TownSystem } from './world/town';
import { PierSystem } from './world/pier';
import { LighthouseSystem } from './world/lighthouse';
import { BoatsSystem } from './world/boats';
import { PropsSystem } from './world/props';
import { CatSystem } from './world/cat';
import { WeatherSystem } from './world/weather';
import { HarborUI, weatherKeyFromEvent, type UiState } from './ui/ui';

/* ------------------------------------------------------------------ */
/* URL params                                                          */
/* ------------------------------------------------------------------ */
const params = new URLSearchParams(location.search);
const paramNum = (key: string): number | null => {
  const v = params.get(key);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const instantMode = params.get('instant') === '1' || params.get('anim') === '0';
const startHour = paramNum('time') ?? 17.5;
const startCam: CamKey = CAM_ORDER.includes(params.get('cam') as CamKey) ? (params.get('cam') as CamKey) : 'overview';
const startWeather: WeatherKey = WEATHER_ORDER.includes(params.get('weather') as WeatherKey)
  ? (params.get('weather') as WeatherKey)
  : 'clear';
const wantUI = params.get('ui') !== '0';
const onlyParam = params.get('only');
const onlySet = onlyParam ? new Set(onlyParam.split(',').map((s) => s.trim())) : null;
const onlyOn = (name: string): boolean => !onlySet || onlySet.has(name);

const TIME_SPEED = 0.036; // in-world hours per real second (≈ 11 min per full day)
const AUTO_WEATHER_HOLD: Record<WeatherKey, number> = { clear: 28, cloudy: 22, rain: 26, fog: 18, snow: 24 };
const AUTO_WEATHER_START = 37;

/* ------------------------------------------------------------------ */
/* DOM + renderer                                                      */
/* ------------------------------------------------------------------ */
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const loader = document.getElementById('loader');
const loaderNote = loader?.querySelector('.loader-note') as HTMLElement | null;

function fail(message: string): void {
  console.error('[harbor]', message);
  if (loaderNote) {
    loaderNote.textContent = message;
    loaderNote.style.color = '#b7352e';
  }
  window.__HARBOR_ERROR__ = message;
}

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
} catch (err) {
  fail('WebGL 无法启动，请换用支持 WebGL2 的浏览器。');
  throw err;
}

const dprParam = paramNum('dpr');
const targetDpr = dprParam ?? Math.min(window.devicePixelRatio || 1, 1.5);
let pixelRatio = targetDpr;
let W = window.innerWidth;
let H = window.innerHeight;

renderer.setPixelRatio(pixelRatio);
renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = false;
renderer.setClearColor(0x111827, 1);

const scene = new THREE.Scene();
const fog = new THREE.FogExp2(0xcfe9f4, 0.0025);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(CAM_PRESETS[startCam].fov, W / H, 0.1, 620);
camera.position.set(...CAM_PRESETS[startCam].pos);
camera.lookAt(new THREE.Vector3(...CAM_PRESETS[startCam].target));

const rig = new CameraRig(camera, canvas);

/* ------------------------------------------------------------------ */
/* Lights                                                              */
/* ------------------------------------------------------------------ */
const KEY_TARGET = new THREE.Vector3(0, 1.2, -6);
const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -54;
keyLight.shadow.camera.right = 54;
keyLight.shadow.camera.top = 46;
keyLight.shadow.camera.bottom = -46;
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 190;
keyLight.shadow.bias = -0.0007;
keyLight.shadow.normalBias = 0.045;
keyLight.shadow.radius = 2.4;
keyLight.target.position.copy(KEY_TARGET);
scene.add(keyLight);
scene.add(keyLight.target);

const fillLight = new THREE.DirectionalLight(0xa9c2ff, 0.32);
fillLight.position.set(26, 20, 38);
fillLight.target.position.set(0, 2, -6);
scene.add(fillLight);
scene.add(fillLight.target);

const ambient = new THREE.AmbientLight(0xbfd0ff, 0.55);
scene.add(ambient);

const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x8a7a68, 0.82);
scene.add(hemi);

/* ------------------------------------------------------------------ */
/* World systems                                                       */
/* ------------------------------------------------------------------ */
const errors: string[] = [];
function mount<T extends { group: THREE.Group }>(name: string, factory: () => T): T | null {
  if (!onlyOn(name)) return null;
  try {
    const sys = factory();
    sys.group.name = name;
    scene.add(sys.group);
    return sys;
  } catch (err) {
    console.error(`[harbor] system "${name}" failed to build:`, err);
    errors.push(`${name}: ${(err as Error)?.message ?? String(err)}`);
    return null;
  }
}

const sky = mount('sky', () => new SkySystem());
const sea = mount('sea', () => new SeaSystem());
const terrain = mount('terrain', () => new TerrainSystem());
const town = mount('town', () => new TownSystem());
const pier = mount('pier', () => new PierSystem());
const lighthouse = mount('lighthouse', () => new LighthouseSystem());
const boats = mount('boats', () => new BoatsSystem());
const props = mount('props', () => new PropsSystem());
const cat = mount('cat', () => new CatSystem());
const weather = mount('weather', () => new WeatherSystem());

type UpdateFn = (env: Environment, time: number, dt: number, camera: THREE.Camera, pointer: THREE.Vector2) => void;
const updaters: Array<{ name: string; fn: UpdateFn; dead: boolean }> = [];
function addUpdater(name: string, obj: unknown): void {
  if (!obj) return;
  const o = obj as { update?: (...args: any[]) => void };
  if (typeof o.update !== 'function') return;
  updaters.push({
    name,
    dead: false,
    fn: (env, time, dt, cam, pointer) => {
      if (name === 'cat') o.update!(env, time, dt, cam, pointer);
      else if (name === 'sky') o.update!(env, time, dt, cam);
      else if (name === 'sea') o.update!(env, time, cam);
      else if (name === 'terrain') o.update!(env, time, dt);
      else if (name === 'weather') o.update!(env, time, dt, cam);
      else o.update!(env, time, dt, cam);
    },
  });
}
// Order matters: sky/sea/terrain first, then landmarks, then life & weather.
addUpdater('terrain', terrain);
addUpdater('sky', sky);
addUpdater('sea', sea);
addUpdater('town', town);
addUpdater('pier', pier);
addUpdater('lighthouse', lighthouse);
addUpdater('boats', boats);
addUpdater('props', props);
addUpdater('cat', cat);

/* ------------------------------------------------------------------ */
/* Post FX                                                             */
/* ------------------------------------------------------------------ */
const postfx = new PostFX(renderer, scene, camera, Math.floor(W * pixelRatio), Math.floor(H * pixelRatio));

/* ------------------------------------------------------------------ */
/* Environment state                                                   */
/* ------------------------------------------------------------------ */
let timeHours = ((startHour % 24) + 24) % 24;
let weatherKey: WeatherKey = startWeather;
let autoTime = !instantMode && params.get('auto') !== '0';
let autoWeather = !instantMode && params.get('autoWeather') !== '0';
let weatherTimer = AUTO_WEATHER_START;
let weatherIndex = WEATHER_ORDER.indexOf(weatherKey);
const weatherState: WeatherState = weatherStateFromPreset(weatherKey);
const targetEnv: Environment = createEnv();
const currentEnv: Environment = createEnv();
computeEnv(timeHours, weatherState, targetEnv);
cloneEnv(targetEnv, currentEnv);

let flash = 0;
let elapsed = 0;
let lastFrame = performance.now();
let fps = 60;
let activeCam: CamKey | null = startCam;
let uiHiddenByParam = !wantUI;

const pointerNdc = new THREE.Vector2(0, 0);

/* ------------------------------------------------------------------ */
/* Resolution                                                          */
/* ------------------------------------------------------------------ */
function resize(): void {
  W = window.innerWidth;
  H = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  postfx.setSize(W, H, pixelRatio);
}
window.addEventListener('resize', resize);
resize();

/* ------------------------------------------------------------------ */
/* UI                                                                  */
/* ------------------------------------------------------------------ */
function snapEnv(): void {
  computeEnv(timeHours, weatherState, targetEnv);
  cloneEnv(targetEnv, currentEnv);
  currentEnv.lightning = 0;
  flash = 0;
}

function applyWeatherStateImmediate(key: WeatherKey): void {
  Object.assign(weatherState, weatherStateFromPreset(key));
  weatherState.key = key;
}

function setTime(hours: number, opts: { pauseAuto?: boolean; instant?: boolean; silent?: boolean } = {}): void {
  const h = ((hours % 24) + 24) % 24;
  timeHours = h;
  if (opts.pauseAuto !== false) autoTime = false;
  if (opts.instant) {
    snapEnv();
  }
}

function setWeather(key: WeatherKey, opts: { instant?: boolean; fromAuto?: boolean; silent?: boolean } = {}): void {
  if (!WEATHER_ORDER.includes(key)) return;
  weatherKey = key;
  weatherIndex = WEATHER_ORDER.indexOf(key);
  weatherTimer = AUTO_WEATHER_HOLD[key];
  if (!opts.fromAuto) autoWeather = false;
  if (opts.instant) {
    applyWeatherStateImmediate(key);
    snapEnv();
  }
  if (!opts.silent) ui?.toastWeather(key);
}

function setCam(key: CamKey, instant = false): void {
  if (!CAM_ORDER.includes(key)) return;
  activeCam = key;
  rig.flyTo(key, instant || instantMode);
}

function toggleAuto(): void {
  autoTime = !autoTime;
}

function toggleAutoWeather(): void {
  autoWeather = !autoWeather;
  if (autoWeather) {
    weatherTimer = 9;
    weatherIndex = WEATHER_ORDER.indexOf(weatherKey);
  }
}

function triggerLightning(delay = 0): void {
  (weather as unknown as { triggerLightning?: (d?: number) => void } | null)?.triggerLightning?.(delay);
}

function petCat(who: 'hero' | 'tabby' = 'hero'): void {
  (cat as unknown as { pet?: (w?: 'hero' | 'tabby') => void } | null)?.pet?.(who);
}

const ui = new HarborUI({
  setTime: (h, opts) => setTime(h, { pauseAuto: opts?.pauseAuto }),
  setWeather: (k) => setWeather(k),
  toggleAuto,
  toggleAutoWeather,
  setCam: (k) => setCam(k),
  triggerLightning: () => triggerLightning(0),
});
if (!wantUI) ui.setClean(true);

rig.onUserTakeover = () => {
  activeCam = null;
};
rig.flyTo(startCam, true);

/* ------------------------------------------------------------------ */
/* Keyboard                                                            */
/* ------------------------------------------------------------------ */
window.addEventListener('keydown', (ev) => {
  const tag = (ev.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ui.isHelpOpen()) return;
  const k = ev.key;
  if (k >= '1' && k <= '7') {
    const idx = Number(k) - 1;
    const key = CAM_ORDER[idx];
    if (key) setCam(key);
    return;
  }
  if (k === ' ') {
    ev.preventDefault();
    toggleAuto();
    return;
  }
  if (k === 'f' || k === 'F') {
    triggerLightning(0);
    ui.toastLightning();
    return;
  }
  if (k === 'a' || k === 'A') {
    toggleAutoWeather();
    ui.toastAutoWeather(autoWeather);
    return;
  }
  const wk = weatherKeyFromEvent(k);
  if (wk) {
    setWeather(wk);
  }
});

window.addEventListener('pointermove', (ev) => {
  pointerNdc.set((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1);
});

/* ------------------------------------------------------------------ */
/* Debug / automation API                                              */
/* ------------------------------------------------------------------ */
interface HarborApi {
  ready: boolean;
  env: Environment;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: CameraRig['controls'];
  weather: unknown;
  cat: unknown;
  ui: HarborUI;
  setTime: (h: number, instant?: boolean) => void;
  setWeather: (k: WeatherKey, instant?: boolean) => void;
  setCam: (k: CamKey, instant?: boolean) => void;
  setVehicle?: never;
  setCamera: (pos: [number, number, number], target: [number, number, number], fov?: number) => void;
  setView: (opts: { time?: number; weather?: WeatherKey; cam?: CamKey; instant?: boolean }) => void;
  pet: (who?: 'hero' | 'tabby') => void;
  triggerLightning: (delay?: number) => void;
  getInfo: () => Record<string, unknown>;
}

const api: HarborApi = {
  ready: false,
  env: currentEnv,
  scene,
  camera,
  renderer,
  controls: rig.controls,
  weather,
  cat,
  ui,
  setTime: (h, instant = true) => {
    setTime(h, { pauseAuto: true, instant });
  },
  setWeather: (k, instant = true) => {
    setWeather(k, { instant, silent: true });
  },
  setCam: (k, instant = true) => {
    setCam(k, instant);
  },
  setCamera: (pos, target, fov) => {
    activeCam = null;
    rig.setView(pos, target, fov);
  },
  setView: (opts) => {
    const instant = opts.instant !== false;
    if (opts.weather) {
      weatherKey = opts.weather;
      weatherIndex = WEATHER_ORDER.indexOf(opts.weather);
      autoWeather = false;
    }
    if (opts.time !== undefined) {
      timeHours = ((opts.time % 24) + 24) % 24;
      autoTime = false;
    }
    if (opts.weather) applyWeatherStateImmediate(opts.weather);
    if (instant) snapEnv();
    if (opts.cam) {
      activeCam = opts.cam;
      rig.flyTo(opts.cam, true);
    }
    weatherTimer = AUTO_WEATHER_HOLD[weatherKey];
  },
  pet: (who = 'hero') => petCat(who),
  triggerLightning: (delay = 0) => triggerLightning(delay),
  getInfo: () => ({
    time: Number(timeHours.toFixed(2)),
    clock: formatClock(timeHours),
    weather: weatherKey,
    cam: activeCam,
    autoTime,
    autoWeather,
    fps: Math.round(fps * 10) / 10,
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    size: `${W}x${H}@${pixelRatio}`,
    systems: {
      sky: !!sky,
      sea: !!sea,
      terrain: !!terrain,
      town: !!town,
      pier: !!pier,
      lighthouse: !!lighthouse,
      boats: !!boats,
      props: !!props,
      cat: !!cat,
      weather: !!weather,
    },
    errors,
  }),
};
(window as unknown as { __harbor: HarborApi }).__harbor = api;

function formatClock(h: number): string {
  const t = ((h % 24) + 24) % 24;
  const hh = Math.floor(t);
  const mm = Math.floor((t - hh) * 60 + 1e-6);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Frame loop                                                          */
/* ------------------------------------------------------------------ */
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();
const _v1 = new THREE.Vector3();
let frames = 0;
let readyAnnounced = false;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = (now - lastFrame) / 1000;
  lastFrame = now;
  const dt = clamp(rawDt, 0.0001, 0.05);
  elapsed += dt;
  frames++;
  fps = damp(fps, rawDt > 0.0001 ? 1 / rawDt : 60, 3, dt);
  renderer.info.reset();

  // ---- 1. time & weather targets ----
  if (autoTime) {
    timeHours = (timeHours + dt * TIME_SPEED) % 24;
  }
  if (autoWeather) {
    weatherTimer -= dt;
    if (weatherTimer <= 0) {
      weatherIndex = (weatherIndex + 1) % WEATHER_ORDER.length;
      const nextKey = WEATHER_ORDER[weatherIndex];
      weatherTimer = AUTO_WEATHER_HOLD[nextKey];
      setWeather(nextKey, { fromAuto: true });
    }
  }
  const wTarget = weatherStateFromPreset(weatherKey);
  const wLam = 2.0;
  weatherState.cloud = damp(weatherState.cloud, wTarget.cloud, wLam, dt);
  weatherState.rain = damp(weatherState.rain, wTarget.rain, wLam, dt);
  weatherState.snow = damp(weatherState.snow, wTarget.snow, wLam, dt);
  weatherState.fog = damp(weatherState.fog, wTarget.fog, wLam, dt);
  weatherState.wind = damp(weatherState.wind, wTarget.wind, wLam, dt);
  weatherState.tempOffset = damp(weatherState.tempOffset, wTarget.tempOffset, wLam, dt);
  weatherState.key = wTarget.key;

  computeEnv(timeHours, weatherState, targetEnv);
  dampEnv(currentEnv, targetEnv, 2.6, dt);

  // ---- 2. camera ----
  rig.update(dt);

  // ---- 3. weather particles / flash ----
  if (weather) {
    try {
      weather.update(currentEnv, elapsed, dt, camera);
      flash = clamp(weather.flash ?? 0, 0, 1);
    } catch (err) {
      console.error('[harbor] weather update failed:', err);
    }
  } else {
    flash = 0;
  }
  currentEnv.lightning = flash;

  // ---- 4. lights + fog ----
  const env = currentEnv;
  const sunUp = env.sunIntensity >= env.moonIntensity;
  _v1.copy(sunUp ? env.sunDir : env.moonDir);
  keyLight.position.copy(KEY_TARGET).addScaledVector(_v1, 85);
  _c1.copy(sunUp ? env.sunColor : env.moonColor);
  keyLight.color.copy(_c1);
  keyLight.intensity = Math.max(env.sunIntensity, env.moonIntensity) + flash * 1.9;
  keyLight.target.position.copy(KEY_TARGET);
  keyLight.target.updateMatrixWorld();

  ambient.color.copy(env.ambientColor);
  ambient.intensity = env.ambientIntensity + flash * 0.8;
  hemi.color.copy(env.hemiSky);
  hemi.groundColor.copy(env.hemiGround);
  hemi.intensity = env.hemiIntensity + flash * 0.5;
  fillLight.color.copy(env.hemiSky);
  fillLight.intensity = 0.22 + env.night * 0.16;
  fog.color.copy(env.fogColor);
  fog.density = env.fogDensity;
  renderer.setClearColor(_c2.copy(env.fogColor).multiplyScalar(0.38), 1);

  // ---- 5. world systems ----
  for (const u of updaters) {
    if (u.dead) continue;
    try {
      u.fn(env, elapsed, dt, camera, pointerNdc);
    } catch (err) {
      u.dead = true;
      console.error(`[harbor] updater "${u.name}" failed (disabled):`, err);
      errors.push(`${u.name} update: ${(err as Error)?.message ?? String(err)}`);
    }
  }

  // ---- 6. post processing + atmosphere-aware ink ----
  const flashNow = env.lightning;
  const outlineFog = clamp((env.fogDensity - 0.0036) * 42 + env.fogAmount * 0.26 + env.rain * 0.1 + env.snow * 0.16, 0, 0.86);
  setOutlineAtmosphere(env.fogColor, outlineFog);
  const bloomStrength = lerp(0.16, 0.32, env.night) + env.fogAmount * 0.06 + env.rain * 0.04 + flashNow * 0.16;
  const bloomThreshold = lerp(0.93, 0.84, env.night);
  postfx.setBloom(bloomStrength, bloomThreshold, 0.52);
  const warmth = clamp((env.horizon.r - env.horizon.b) * 1.9, 0, 1) * (1 - env.night * 0.3);
  postfx.update({
    exposure: env.exposure * 1.1,
    flash: flashNow,
    time: elapsed,
    warmth,
    saturation: 1.07 + env.snow * 0.015 - env.fogAmount * 0.02,
    contrast: 1.045 + env.snow * 0.05 + env.rain * 0.02,
  });
  postfx.render(dt);

  // ---- 7. UI ----
  if (readyAnnounced) {
    const uiState: UiState = {
      time: timeHours,
      env,
      weather: weatherKey,
      autoTime,
      autoWeather,
      cam: activeCam,
    };
    ui.update(uiState);
  }

  // ---- 8. first-frame ready ----
  if (!readyAnnounced && frames >= 2) {
    readyAnnounced = true;
    api.ready = true;
    ui.setReady();
    window.__HARBOR_READY__ = true;
    if (uiHiddenByParam) ui.setClean(true);
  }
}

// expose the flag type for TS
declare global {
  interface Window {
    __HARBOR_READY__?: boolean;
    __HARBOR_ERROR__?: string;
    __harbor?: unknown;
  }
}

requestAnimationFrame((t) => {
  lastFrame = t;
  requestAnimationFrame(frame);
});

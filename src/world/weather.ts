/**
 * Weather VFX — the headline "living weather" layer.
 *
 *  - RAIN   : 3200 wind-slanted line streaks in one LineSegments draw call. Drops live in a
 *             wrapping box that follows the camera (camera-relative wrap, world-anchored
 *             while inside), so the same density surrounds every camera preset.
 *  - SNOW   : 1700 soft round flakes in one Points draw call (two size populations mixed
 *             in one buffer) with wind drift + sinusoidal sway.
 *  - WISPS  : 12 low, camera-facing soft fog billboards in one draw call; appears when
 *             env.fogAmount > 0.14 and reacts to wind / lightning.
 *  - FIREFLY: 64 tiny additive warm points at night in clear weather (bonus, one draw call).
 *  - LIGHTNING: during heavy rain (env.rain > 0.55) random strikes every 4–10 s, each a
 *             cluster of 2–3 rapid pulses. `flash` (0..1) is reset at the start of update()
 *             and set by it; main applies it to exposure / lights / sky. Never mutates env.
 *
 * All geometry, textures and materials are built synchronously in the constructor.
 * No per-frame allocations. Draw calls added: 4 (rain, snow, wisps, fireflies).
 *
 * Optional debug hook for screenshots: `triggerLightning(delay = 0)` forces the next
 * strike after `delay` seconds. It respects the heavy-rain gate (flash stays 0 otherwise).
 */
import * as THREE from 'three';
import type { Environment } from '../core/env';
import { clamp, makeCanvasTexture, mulberry32 } from '../core/utils';

/* ------------------------------------------------------------------ */
/* Tunables                                                            */
/* ------------------------------------------------------------------ */

const RAIN_COUNT = 3200;
const SNOW_COUNT = 1700;
const WISP_COUNT = 12;
const FIREFLY_COUNT = 64;

/** Horizontal wrap box sizes (m). Both follow the camera horizontally. */
const RAIN_BOX_XZ = 42;
const SNOW_BOX_XZ = 36;
/** Push the wrap box a bit ahead of the camera so the viewed scene is covered. */
const BOX_LOOKAHEAD = 4;

/** Pleasing diagonal wind: blowing toward +X / +Z (toward the viewer's right / sea). */
const WIND_X = 0.82;
const WIND_Z = 0.38;
const WIND_LEN = Math.hypot(WIND_X, WIND_Z);
const WIND_DIR_X = WIND_X / WIND_LEN;
const WIND_DIR_Z = WIND_Z / WIND_LEN;

/** Linear-space palette (THREE.Color(hex) converts sRGB → linear working space). */
const RAIN_DAY = new THREE.Color('#e7f0ff');
const RAIN_NIGHT = new THREE.Color('#b4c5ec');
const SNOW_COLOR = new THREE.Color('#f7faff');
const WISP_TINT = new THREE.Color('#d9e0e6');
const FIREFLY_COLOR = new THREE.Color('#ffe2a0');

const RAIN_OPACITY = 0.68;
const SNOW_OPACITY = 0.96;
const WISP_OPACITY = 0.24;

/** Coerce an unknown/missing numeric env field to a finite number (NaN-safe clamp input). */
function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/* ------------------------------------------------------------------ */
/* Shaders — rain                                                      */
/* ------------------------------------------------------------------ */

const RAIN_VERT = /* glsl */ `
  attribute float aEnd;
  attribute vec4 aSeed; // x speed, y length, z alpha, w wind mix

  uniform float uTime;
  uniform float uWind;
  uniform float uOpacity;
  uniform vec3 uBox;
  uniform vec3 uOrigin;
  uniform vec2 uWindDir;

  varying float vAlpha;
  varying float vGlow;

  void main() {
    float speed = mix(19.0, 28.0, aSeed.x) * (0.9 + 0.14 * uWind);
    float wx = mix(8.0, 14.0, fract(aSeed.w * 1.618 + 0.21)) * (0.26 + 0.88 * uWind);
    float wz = mix(3.5, 6.5, fract(aSeed.w * 2.414 + 0.63)) * (0.26 + 0.88 * uWind);
    vec3 vel = vec3(uWindDir.x * wx, -speed, uWindDir.y * wz);

    // Wrap in a camera-following box. Inside the box this equals base*box + vel*t
    // (world-anchored); particles recycle to the far side when the box moves past them.
    vec3 p = position * uBox + vel * uTime;
    p = mod(p, uBox) + uOrigin;

    float len = mix(0.6, 1.2, aSeed.y);
    vec3 dir = normalize(vel);
    vec3 wp = p - dir * (len * aEnd); // aEnd = 1 is the tail, up-wind / above

    vec4 mv = viewMatrix * vec4(wp, 1.0);
    float dist = length(mv.xyz);
    // keep close-up cameras (cat) clean: no giant streaks across the lens
    float nearFade = smoothstep(1.4, 4.6, dist);
    float farFade = 1.0 - smoothstep(26.0, 40.0, dist);
    vAlpha = uOpacity * mix(0.3, 1.0, aSeed.z * aSeed.z) * nearFade * farFade;
    vGlow = mix(0.78, 1.0, fract(aSeed.y * 3.37));
    gl_Position = projectionMatrix * mv;
  }
`;

const RAIN_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform float uFlash;

  varying float vAlpha;
  varying float vGlow;

  void main() {
    vec3 col = uColor * vGlow + vec3(0.55, 0.68, 0.95) * uFlash * 0.9;
    float a = clamp(vAlpha * (1.0 + uFlash * 1.4), 0.0, 1.0);
    gl_FragColor = vec4(col, a);
  }
`;

/* ------------------------------------------------------------------ */
/* Shaders — snow                                                      */
/* ------------------------------------------------------------------ */

const SNOW_VERT = /* glsl */ `
  attribute vec4 aRand; // x speed, y size, z phase, w kind

  uniform float uTime;
  uniform float uWind;
  uniform float uOpacity;
  uniform float uPointScale;
  uniform float uPointMin;
  uniform float uPointMax;
  uniform vec3 uBox;
  uniform vec3 uOrigin;
  uniform vec2 uWindDir;

  varying float vAlpha;

  void main() {
    float nearKind = step(aRand.w, 0.34); // 1 = large near flake, 0 = small far flake
    float fall = mix(0.8, 1.85, aRand.x) * (0.9 + 0.16 * uWind);
    float drift = (0.3 + 1.3 * uWind) * mix(0.55, 1.0, fract(aRand.w * 2.3 + 0.17));
    vec3 vel = vec3(uWindDir.x * drift, -fall, uWindDir.y * drift);

    vec3 p = position * uBox + vel * uTime;
    p = mod(p, uBox) + uOrigin;

    // gentle swirling fall
    float ph = aRand.z * 6.2831853;
    p.x += sin(uTime * 0.58 + ph) * 0.42 + sin(uTime * 0.21 + ph * 2.3) * 0.28;
    p.z += cos(uTime * 0.44 + ph * 1.37) * 0.34;
    p.y += sin(uTime * 0.83 + ph * 3.1) * 0.09;

    vec4 mv = viewMatrix * vec4(p, 1.0);
    float dist = max(-mv.z, 0.2);
    float worldSize = mix(mix(0.06, 0.115, aRand.y), mix(0.13, 0.225, aRand.y), nearKind);
    gl_PointSize = clamp(worldSize * uPointScale / dist, uPointMin, uPointMax);
    float nearFade = smoothstep(1.25, 3.4, dist);
    vAlpha = uOpacity * nearFade * mix(0.55, 1.0, fract(aRand.y * 3.7 + aRand.x));
    gl_Position = projectionMatrix * mv;
  }
`;

const SNOW_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uFlash;

  varying float vAlpha;

  void main() {
    float tex = texture2D(uMap, gl_PointCoord).a;
    float a = tex * vAlpha;
    if (a < 0.004) discard;
    vec3 col = uColor * (1.0 + 0.2 * uFlash) + vec3(0.7, 0.8, 1.0) * uFlash * 0.4;
    gl_FragColor = vec4(col, a);
  }
`;

/* ------------------------------------------------------------------ */
/* Shaders — fog wisps                                                 */
/* ------------------------------------------------------------------ */

const WISP_VERT = /* glsl */ `
  attribute vec3 aAnchor;
  attribute vec2 aSize;
  attribute vec2 aParams; // x phase, y alpha variation

  uniform float uTime;
  uniform float uWind;
  uniform vec2 uWindDir;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    vUv = uv;
    float ph = aParams.x * 6.2831853;
    vec3 c = aAnchor;
    // slow wind-driven drift, no wrap seam
    float drift = sin(uTime * 0.075 + ph) * 2.2 + sin(uTime * 0.041 + ph * 2.7) * 1.4;
    c.xz += uWindDir * (drift * (0.5 + 1.4 * uWind));
    c.x += sin(uTime * 0.13 + ph * 1.9) * 1.3;
    c.z += cos(uTime * 0.11 + ph * 1.3) * 1.0;
    c.y += sin(uTime * 0.21 + ph * 2.3) * 0.28;

    float breath = 0.86 + 0.14 * sin(uTime * 0.26 + ph * 3.1);
    vec4 mv = viewMatrix * vec4(c, 1.0);
    mv.xy += position.xy * aSize * breath;
    float dist = length(mv.xyz);
    vAlpha = mix(0.55, 1.0, aParams.y)
           * smoothstep(3.0, 10.0, dist)
           * (1.0 - smoothstep(85.0, 130.0, dist));
    gl_Position = projectionMatrix * mv;
  }
`;

const WISP_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFlash;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    float a = texture2D(uMap, vUv).a;
    a = a * a * (3.0 - 2.0 * a);
    float alpha = a * vAlpha * uOpacity;
    if (alpha < 0.002) discard;
    vec3 col = uColor * (1.0 + 0.55 * uFlash);
    gl_FragColor = vec4(col, alpha);
  }
`;

/* ------------------------------------------------------------------ */
/* Shaders — night fireflies (bonus)                                   */
/* ------------------------------------------------------------------ */

const FIREFLY_VERT = /* glsl */ `
  attribute vec4 aRand; // x phase, y drift radius, z blink speed, w size

  uniform float uTime;
  uniform float uOpacity;
  uniform float uPointScale;
  uniform float uPointMin;
  uniform float uPointMax;

  varying float vAlpha;

  void main() {
    vec3 p = position;
    float ph = aRand.x * 6.2831853;
    float t = uTime;
    p.x += sin(t * 0.29 + ph) * aRand.y * 1.5 + sin(t * 0.11 + ph * 2.2) * 0.7;
    p.y += sin(t * 0.52 + ph * 1.7) * aRand.y * 0.42 + 0.18;
    p.z += cos(t * 0.24 + ph * 0.8) * aRand.y * 1.2;

    vec4 mv = viewMatrix * vec4(p, 1.0);
    float dist = max(-mv.z, 0.5);
    gl_PointSize = clamp(mix(0.045, 0.08, aRand.w) * uPointScale / dist, uPointMin, uPointMax);
    float blink = pow(0.5 + 0.5 * sin(t * (0.85 + aRand.z * 1.3) + ph * 3.0), 3.0);
    vAlpha = uOpacity * (0.12 + 0.88 * blink) * smoothstep(0.8, 2.8, dist);
    gl_Position = projectionMatrix * mv;
  }
`;

const FIREFLY_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec3 uColor;

  varying float vAlpha;

  void main() {
    float a = texture2D(uMap, gl_PointCoord).a;
    a = smoothstep(0.05, 0.9, a);
    gl_FragColor = vec4(uColor, a * vAlpha);
  }
`;

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

/** Soft round snow flake: white core with a gentle halo. Only alpha is sampled. */
function makeSnowTexture(): THREE.Texture {
  return makeCanvasTexture(
    64,
    64,
    (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.98)');
      g.addColorStop(0.56, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.82, 'rgba(255,255,255,0.14)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { colorSpace: THREE.NoColorSpace, wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Cloudy wisp blob: several overlapping soft lobes masked to a soft oval. Only alpha is sampled. */
function makeWispTexture(): THREE.Texture {
  const r = mulberry32(0x77aa11);
  const blobs: [number, number, number, number][] = [
    [0.5, 0.52, 0.36, 0.9],
    [0.31, 0.55, 0.27, 0.66],
    [0.69, 0.5, 0.28, 0.66],
    [0.41, 0.4, 0.22, 0.5],
    [0.61, 0.64, 0.23, 0.48],
    [0.78, 0.46, 0.18, 0.42],
    [0.2, 0.44, 0.17, 0.38],
  ];
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (const [bx, by, br, ba] of blobs) {
        const cx = bx * w + (r() - 0.5) * 14;
        const cy = by * h + (r() - 0.5) * 10;
        const rad = br * w;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, `rgba(255,255,255,${ba})`);
        g.addColorStop(0.45, `rgba(255,255,255,${ba * 0.62})`);
        g.addColorStop(0.78, `rgba(255,255,255,${ba * 0.2})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      // fade the whole blob to zero at the edges so quad borders never show
      ctx.globalCompositeOperation = 'destination-in';
      const mask = ctx.createRadialGradient(w / 2, h / 2, w * 0.06, w / 2, h / 2, w * 0.5);
      mask.addColorStop(0, 'rgba(255,255,255,1)');
      mask.addColorStop(0.52, 'rgba(255,255,255,0.88)');
      mask.addColorStop(0.82, 'rgba(255,255,255,0.36)');
      mask.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    },
    { colorSpace: THREE.NoColorSpace, wrap: THREE.ClampToEdgeWrapping },
  );
}

/* ------------------------------------------------------------------ */
/* Fog wisp anchors (world space, low over the harbor / quay)          */
/* ------------------------------------------------------------------ */

const WISP_DEFS: { x: number; y: number; z: number; w: number; h: number }[] = [
  { x: -11, y: 2.3, z: 7, w: 20, h: 8 },
  { x: 5, y: 2.9, z: 1, w: 22, h: 9 },
  { x: 18, y: 2.5, z: -5, w: 19, h: 8 },
  { x: -23, y: 2.8, z: 3, w: 21, h: 9 },
  { x: 29, y: 2.8, z: 8, w: 17, h: 8 },
  { x: -5, y: 2.1, z: 14, w: 19, h: 8 },
  { x: 12, y: 2.2, z: 16, w: 20, h: 8 },
  { x: -32, y: 3.4, z: -7, w: 18, h: 8 },
  { x: 24, y: 2.0, z: 19, w: 18, h: 8 },
  { x: -19, y: 2.0, z: 19, w: 19, h: 8 },
  { x: 9, y: 5.0, z: -7, w: 24, h: 9 },
  { x: 36, y: 2.6, z: 1, w: 17, h: 8 },
];

interface Pulse {
  t: number;
  amp: number;
  tau: number;
}

/* ------------------------------------------------------------------ */
/* WeatherSystem                                                       */
/* ------------------------------------------------------------------ */

export class WeatherSystem {
  readonly group: THREE.Group;

  /** 0..1 lightning flash for the current frame (reset at the start of update). */
  flash = 0;

  private readonly rng: () => number = mulberry32(0x5eed1a);

  private readonly rain: THREE.LineSegments;
  private readonly snow: THREE.Points;
  private readonly wisps: THREE.Mesh;
  private readonly fireflies: THREE.Points;

  private readonly rainMat: THREE.ShaderMaterial;
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly wispMat: THREE.ShaderMaterial;
  private readonly fireflyMat: THREE.ShaderMaterial;

  private readonly snowTex: THREE.Texture;
  private readonly wispTex: THREE.Texture;

  // scratch (no per-frame allocation)
  private readonly _camPos = new THREE.Vector3(0, 6, 26);
  private readonly _camDir = new THREE.Vector3(0, 0, -1);
  private readonly _origin = new THREE.Vector3();
  private readonly _box = new THREE.Vector3();
  private readonly _color = new THREE.Color();
  private readonly _windDir = new THREE.Vector2(WIND_DIR_X, WIND_DIR_Z);

  // lightning state
  private _stormArmed = false;
  private _stormClock = 0;
  private _nextStrikeAt = 0;
  private _strikeAge = -1;
  private _pulseCount = 0;
  private readonly _pulses: Pulse[] = [
    { t: 0, amp: 0, tau: 0.08 },
    { t: 0, amp: 0, tau: 0.08 },
    { t: 0, amp: 0, tau: 0.08 },
  ];
  private _pendingTrigger = -1;

  /** Cached render canvas, used only to calibrate point sizes against the real drawing buffer. */
  private _canvas: HTMLCanvasElement | null = null;

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'weather';

    this.snowTex = makeSnowTexture();
    this.wispTex = makeWispTexture();

    /* ---------------- rain geometry ---------------- */
    {
      const N = RAIN_COUNT;
      const base = new Float32Array(N * 2 * 3);
      const ends = new Float32Array(N * 2);
      const seeds = new Float32Array(N * 2 * 4);
      const r = this.rng;
      for (let i = 0; i < N; i++) {
        const bx = r();
        const by = r();
        const bz = r();
        const sx = r();
        const sy = r();
        const sz = r();
        const sw = r();
        for (let e = 0; e < 2; e++) {
          const k = i * 2 + e;
          base[k * 3] = bx;
          base[k * 3 + 1] = by;
          base[k * 3 + 2] = bz;
          ends[k] = e;
          seeds[k * 4] = sx;
          seeds[k * 4 + 1] = sy;
          seeds[k * 4 + 2] = sz;
          seeds[k * 4 + 3] = sw;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
      geo.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

      this.rainMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uWind: { value: 0.5 },
          uOpacity: { value: 0 },
          uFlash: { value: 0 },
          uColor: { value: new THREE.Color(RAIN_DAY) },
          uBox: { value: new THREE.Vector3(RAIN_BOX_XZ, 22, RAIN_BOX_XZ) },
          uOrigin: { value: new THREE.Vector3() },
          uWindDir: { value: new THREE.Vector2(WIND_DIR_X, WIND_DIR_Z) },
        },
        vertexShader: RAIN_VERT,
        fragmentShader: RAIN_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
        fog: false,
        toneMapped: false,
      });
      this.rain = new THREE.LineSegments(geo, this.rainMat);
      this.rain.name = 'weather-rain';
      this.rain.frustumCulled = false;
      this.rain.renderOrder = 10;
      this.rain.visible = false;
      this.rain.userData.noOutline = true;
      this.rain.castShadow = false;
      this.rain.receiveShadow = false;
      this.group.add(this.rain);
    }

    /* ---------------- snow geometry ---------------- */
    {
      const N = SNOW_COUNT;
      const base = new Float32Array(N * 3);
      const rand = new Float32Array(N * 4);
      const r = this.rng;
      for (let i = 0; i < N; i++) {
        base[i * 3] = r();
        base[i * 3 + 1] = r();
        base[i * 3 + 2] = r();
        rand[i * 4] = r(); // speed
        rand[i * 4 + 1] = r(); // size
        rand[i * 4 + 2] = r(); // phase
        rand[i * 4 + 3] = r(); // kind
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
      geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));

      this.snowMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uWind: { value: 0.4 },
          uOpacity: { value: 0 },
          uFlash: { value: 0 },
          uColor: { value: new THREE.Color(SNOW_COLOR) },
          uMap: { value: this.snowTex },
          uBox: { value: new THREE.Vector3(SNOW_BOX_XZ, 16, SNOW_BOX_XZ) },
          uOrigin: { value: new THREE.Vector3() },
          uWindDir: { value: new THREE.Vector2(WIND_DIR_X, WIND_DIR_Z) },
          uPointScale: { value: 1200 },
          uPointMin: { value: 1.6 },
          uPointMax: { value: 26 },
        },
        vertexShader: SNOW_VERT,
        fragmentShader: SNOW_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
        fog: false,
        toneMapped: false,
      });
      this.snow = new THREE.Points(geo, this.snowMat);
      this.snow.name = 'weather-snow';
      this.snow.frustumCulled = false;
      this.snow.renderOrder = 10;
      this.snow.visible = false;
      this.snow.userData.noOutline = true;
      this.snow.castShadow = false;
      this.snow.receiveShadow = false;
      this.group.add(this.snow);
    }

    /* ---------------- fog wisp quads ---------------- */
    {
      const N = WISP_COUNT;
      const quadPos = new Float32Array(N * 4 * 3);
      const quadUv = new Float32Array(N * 4 * 2);
      const anchors = new Float32Array(N * 4 * 3);
      const sizes = new Float32Array(N * 4 * 2);
      const params = new Float32Array(N * 4 * 2);
      const index = new Uint16Array(N * 6);
      const corners: [number, number][] = [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ];
      const r = this.rng;
      for (let i = 0; i < N; i++) {
        const d = WISP_DEFS[i % WISP_DEFS.length];
        const phase = r();
        const alpha = r();
        for (let c = 0; c < 4; c++) {
          const k = i * 4 + c;
          quadPos[k * 3] = corners[c][0];
          quadPos[k * 3 + 1] = corners[c][1];
          quadPos[k * 3 + 2] = 0;
          quadUv[k * 2] = corners[c][0] + 0.5;
          quadUv[k * 2 + 1] = corners[c][1] + 0.5;
          anchors[k * 3] = d.x;
          anchors[k * 3 + 1] = d.y;
          anchors[k * 3 + 2] = d.z;
          sizes[k * 2] = d.w;
          sizes[k * 2 + 1] = d.h;
          params[k * 2] = phase;
          params[k * 2 + 1] = alpha;
        }
        index[i * 6] = i * 4;
        index[i * 6 + 1] = i * 4 + 1;
        index[i * 6 + 2] = i * 4 + 2;
        index[i * 6 + 3] = i * 4 + 2;
        index[i * 6 + 4] = i * 4 + 1;
        index[i * 6 + 5] = i * 4 + 3;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(quadPos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(quadUv, 2));
      geo.setAttribute('aAnchor', new THREE.BufferAttribute(anchors, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 2));
      geo.setAttribute('aParams', new THREE.BufferAttribute(params, 2));
      geo.setIndex(new THREE.BufferAttribute(index, 1));

      this.wispMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uWind: { value: 0.4 },
          uOpacity: { value: 0 },
          uFlash: { value: 0 },
          uColor: { value: new THREE.Color('#d0d8de') },
          uMap: { value: this.wispTex },
          uWindDir: { value: new THREE.Vector2(WIND_DIR_X, WIND_DIR_Z) },
        },
        vertexShader: WISP_VERT,
        fragmentShader: WISP_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
        fog: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      this.wisps = new THREE.Mesh(geo, this.wispMat);
      this.wisps.name = 'weather-wisps';
      this.wisps.frustumCulled = false;
      this.wisps.renderOrder = 4;
      this.wisps.visible = false;
      this.wisps.userData.noOutline = true;
      this.wisps.castShadow = false;
      this.wisps.receiveShadow = false;
      this.group.add(this.wisps);
    }

    /* ---------------- night fireflies (bonus) ---------------- */
    {
      const N = FIREFLY_COUNT;
      const pos = new Float32Array(N * 3);
      const rand = new Float32Array(N * 4);
      const r = this.rng;
      for (let i = 0; i < N; i++) {
        const zone = r();
        let x: number;
        let y: number;
        let z: number;
        if (zone < 0.62) {
          // promenade / townfront greenery
          x = -29 + r() * 63;
          z = -10.2 + r() * 2.7;
          y = 1.25 + r() * 2.1;
        } else if (zone < 0.84) {
          // pier root and along the pier (over deck / water edge)
          x = -13 + r() * 17;
          z = -7.5 + r() * 16;
          y = 1.7 + r() * 1.7;
        } else {
          // headland / shrine side
          x = -45 + r() * 15;
          z = -8 + r() * 12;
          y = 1.5 + r() * 2.6;
        }
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
        rand[i * 4] = r(); // phase
        rand[i * 4 + 1] = 0.45 + r() * 1.1; // drift radius
        rand[i * 4 + 2] = r(); // blink speed
        rand[i * 4 + 3] = r(); // size
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));

      this.fireflyMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(FIREFLY_COLOR) },
          uMap: { value: this.snowTex },
          uPointScale: { value: 1200 },
          uPointMin: { value: 1.6 },
          uPointMax: { value: 8 },
        },
        vertexShader: FIREFLY_VERT,
        fragmentShader: FIREFLY_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        fog: false,
        toneMapped: false,
      });
      this.fireflies = new THREE.Points(geo, this.fireflyMat);
      this.fireflies.name = 'weather-fireflies';
      this.fireflies.frustumCulled = false;
      this.fireflies.renderOrder = 11;
      this.fireflies.visible = false;
      this.fireflies.userData.noOutline = true;
      this.fireflies.castShadow = false;
      this.fireflies.receiveShadow = false;
      this.group.add(this.fireflies);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public debug helper                                                 */
  /* ------------------------------------------------------------------ */

  /**
   * Force a lightning strike after `delay` seconds (screenshot helper).
   * Respects the heavy-rain gate: if env.rain <= 0.55 when the delay elapses the
   * request waits until the gate opens, so non-rain weather still never flashes.
   */
  triggerLightning(delay = 0): void {
    this._pendingTrigger = Math.max(0, delay);
  }

  /* ------------------------------------------------------------------ */
  /* Lightning schedule                                                  */
  /* ------------------------------------------------------------------ */

  private startStrike(): void {
    const r = this.rng;
    const scale = 0.84 + 0.16 * r();
    const p = this._pulses;
    p[0].t = 0;
    p[0].amp = scale;
    p[0].tau = 0.065 + 0.025 * r();
    if (r() < 0.72) {
      // classic "flicker → main return stroke" cluster
      p[1].t = 0.085 + 0.035 * r();
      p[1].amp = 0.48 + 0.12 * r();
      p[1].tau = 0.055 + 0.02 * r();
      p[2].t = 0.19 + 0.06 * r();
      p[2].amp = 0.72 + 0.16 * r();
      p[2].tau = 0.08 + 0.035 * r();
      this._pulseCount = 3;
    } else {
      p[1].t = 0.16 + 0.06 * r();
      p[1].amp = 0.74 + 0.16 * r();
      p[1].tau = 0.075 + 0.03 * r();
      this._pulseCount = 2;
    }
    this._strikeAge = 0;
    // next scheduled strike in 4–10 s of storm time (from now)
    this._nextStrikeAt = this._stormClock + 4.0 + r() * 6.0;
  }

  private updateLightning(rain: number, dt: number): void {
    const gate = rain > 0.55;
    if (gate) {
      if (!this._stormArmed) {
        this._stormArmed = true;
        this._stormClock = 0;
        // first strike within ~2.4–4.2 s of rain becoming heavy, so screenshots can catch one
        this._nextStrikeAt = 2.4 + this.rng() * 1.8;
      }
      this._stormClock += dt;
      if (this._stormClock >= this._nextStrikeAt && this._strikeAge < 0) {
        this.startStrike();
      }
    } else {
      this._stormArmed = false;
      this._stormClock = 0;
      if (rain < 0.35) this._pendingTrigger = -1;
    }

    // forced debug strike
    if (this._pendingTrigger >= 0) {
      this._pendingTrigger -= dt;
      if (this._pendingTrigger <= 0 && gate) {
        this._pendingTrigger = -1;
        this.startStrike();
      }
    }

    let f = 0;
    if (this._strikeAge >= 0) {
      this._strikeAge += dt;
      for (let i = 0; i < this._pulseCount; i++) {
        const p = this._pulses[i];
        const e = this._strikeAge - p.t;
        if (e >= 0) {
          const v = p.amp * Math.exp(-e / p.tau);
          if (v > f) f = v;
        }
      }
      // faint afterglow so the sky keeps a touch of lift after the pulses
      const glow = 0.09 * Math.exp(-this._strikeAge / 0.34);
      if (glow > f) f = glow;
      if (this._strikeAge > 1.2) {
        this._strikeAge = -1;
        this._pulseCount = 0;
      }
    }
    this.flash = gate ? clamp(f, 0, 1) : 0;
  }

  /* ------------------------------------------------------------------ */
  /* Point-size calibration (drawing-buffer px per metre at 1 m)         */
  /* ------------------------------------------------------------------ */

  private updatePointScale(camera: THREE.Camera | undefined): void {
    let hCss = 900;
    let ratio = 1;
    if (typeof document !== 'undefined') {
      let canvas = this._canvas;
      if (!canvas || !canvas.isConnected) {
        canvas = document.querySelector('canvas');
        this._canvas = canvas;
      }
      if (canvas && canvas.clientHeight > 0 && canvas.height > 0) {
        hCss = canvas.clientHeight;
        ratio = canvas.height / canvas.clientHeight;
      }
    }
    if (hCss <= 0 || !Number.isFinite(hCss)) {
      hCss = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 900;
    }
    if (!Number.isFinite(ratio) || ratio <= 0) ratio = 1;
    if (ratio === 1 && hCss === 900 && typeof window !== 'undefined') {
      // no canvas found (or fallback): approximate the usual full-window render
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (window.innerHeight) hCss = window.innerHeight;
    }

    let f = 1.4;
    const persp = camera as THREE.PerspectiveCamera | undefined;
    if (persp && persp.isPerspectiveCamera) {
      const m = persp.projectionMatrix.elements[5];
      if (Number.isFinite(m) && m > 0) f = m;
    }
    const pxScale = hCss * 0.5 * f * ratio;

    const su = this.snowMat.uniforms;
    su.uPointScale.value = pxScale;
    su.uPointMin.value = 1.6 * ratio;
    su.uPointMax.value = 26.0 * ratio;

    const fu = this.fireflyMat.uniforms;
    fu.uPointScale.value = pxScale;
    fu.uPointMin.value = 1.5 * ratio;
    fu.uPointMax.value = 7.5 * ratio;
  }

  /* ------------------------------------------------------------------ */
  /* Frame update                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * @param env    read-only environment snapshot (never mutated)
   * @param time   seconds since start (continuous)
   * @param dt     frame delta seconds
   * @param camera current camera; used to centre the wrapping particle boxes
   */
  update(env: Environment, time: number, dt: number, camera: THREE.Camera): void {
    // --- contract: flash is reset at the start of every update ---
    this.flash = 0;

    // defensive: never throw if main calls us before the env snapshot exists
    if (!env) {
      this.rain.visible = false;
      this.snow.visible = false;
      this.wisps.visible = false;
      this.fireflies.visible = false;
      return;
    }

    const t = Number.isFinite(time) ? time : 0;
    const d = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const rainAmt = clamp(finite(env.rain, 0), 0, 1);
    const snowAmt = clamp(finite(env.snow, 0), 0, 1);
    const fogAmt = clamp(finite(env.fogAmount, 0), 0, 1);
    const wind = clamp(finite(env.wind, 0.4), 0, 1.5);
    const night = clamp(finite(env.night, 0), 0, 1);
    const daylight = clamp(finite(env.daylight, 1), 0, 1);

    // --- camera snapshot (robust when camera is missing / not yet positioned) ---
    if (camera && (camera as THREE.Camera).isCamera) {
      camera.getWorldPosition(this._camPos);
      camera.getWorldDirection(this._camDir);
      if (!Number.isFinite(this._camPos.x) || !Number.isFinite(this._camPos.y)) {
        this._camPos.set(0, 6, 26);
      }
    }
    let fx = this._camDir.x;
    let fz = this._camDir.z;
    const fl = Math.hypot(fx, fz);
    if (fl > 1e-4) {
      fx /= fl;
      fz /= fl;
    } else {
      fx = 0;
      fz = -1;
    }
    const cx = this._camPos.x + fx * BOX_LOOKAHEAD;
    const cz = this._camPos.z + fz * BOX_LOOKAHEAD;
    const cy = this._camPos.y;

    // --- lightning first so all shaders can pick up this frame's flash ---
    this.updateLightning(rainAmt, d);

    // --- point size calibration for snow + fireflies ---
    this.updatePointScale(camera);

    /* ---------------- RAIN ---------------- */
    const rainOn = rainAmt > 0.01;
    this.rain.visible = rainOn;
    if (rainOn) {
      const rYMin = Math.max(0.3, cy - 10);
      const rYMax = Math.max(cy + 9, 14);
      const rH = Math.max(10, rYMax - rYMin);
      this._origin.set(cx - RAIN_BOX_XZ / 2, rYMin, cz - RAIN_BOX_XZ / 2);
      this._box.set(RAIN_BOX_XZ, rH, RAIN_BOX_XZ);
      this._color.copy(RAIN_DAY).lerp(RAIN_NIGHT, night);

      const u = this.rainMat.uniforms;
      u.uTime.value = t;
      u.uWind.value = wind;
      u.uOpacity.value = rainAmt * RAIN_OPACITY;
      u.uFlash.value = this.flash;
      u.uColor.value.copy(this._color);
      (u.uBox.value as THREE.Vector3).copy(this._box);
      (u.uOrigin.value as THREE.Vector3).copy(this._origin);
      (u.uWindDir.value as THREE.Vector2).set(WIND_DIR_X, WIND_DIR_Z);
    }

    /* ---------------- SNOW ---------------- */
    const snowOn = snowAmt > 0.01;
    this.snow.visible = snowOn;
    if (snowOn) {
      const sYMin = Math.max(0.3, cy - 8);
      const sYMax = Math.max(cy + 8, 12.5);
      const sH = Math.max(9, sYMax - sYMin);
      this._origin.set(cx - SNOW_BOX_XZ / 2, sYMin, cz - SNOW_BOX_XZ / 2);
      this._box.set(SNOW_BOX_XZ, sH, SNOW_BOX_XZ);

      const u = this.snowMat.uniforms;
      u.uTime.value = t;
      u.uWind.value = wind;
      u.uOpacity.value = snowAmt * SNOW_OPACITY;
      u.uFlash.value = this.flash;
      u.uColor.value.copy(SNOW_COLOR);
      (u.uBox.value as THREE.Vector3).copy(this._box);
      (u.uOrigin.value as THREE.Vector3).copy(this._origin);
      (u.uWindDir.value as THREE.Vector2).set(WIND_DIR_X, WIND_DIR_Z);
    }

    /* ---------------- FOG WISPS ---------------- */
    const wispOn = fogAmt > 0.14;
    this.wisps.visible = wispOn;
    if (wispOn) {
      // fog-coloured wisps with a gentle light-gray lift; stays soft at night
      const lift = 0.36 + 0.1 * daylight;
      if (env.fogColor && env.fogColor.isColor) this._color.copy(env.fogColor).lerp(WISP_TINT, lift);
      else this._color.copy(WISP_TINT);
      const u = this.wispMat.uniforms;
      u.uTime.value = t;
      u.uWind.value = wind;
      u.uOpacity.value = fogAmt * WISP_OPACITY;
      u.uFlash.value = this.flash;
      u.uColor.value.copy(this._color);
      (u.uWindDir.value as THREE.Vector2).set(WIND_DIR_X, WIND_DIR_Z);
    }

    /* ---------------- FIREFLIES (night, clear) ---------------- */
    const wet = Math.max(rainAmt, snowAmt);
    const fireGlow =
      clamp((night - 0.42) / 0.35, 0, 1) *
      clamp(1 - wet * 6, 0, 1) *
      clamp(1 - Math.max(0, fogAmt - 0.2) * 1.8, 0, 1);
    const fireOn = fireGlow > 0.02;
    this.fireflies.visible = fireOn;
    if (fireOn) {
      const u = this.fireflyMat.uniforms;
      u.uTime.value = t;
      u.uOpacity.value = 0.82 * fireGlow;
      (u.uColor.value as THREE.Color).copy(FIREFLY_COLOR);
    }
  }
}

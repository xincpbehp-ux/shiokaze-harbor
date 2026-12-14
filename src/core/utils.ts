/** Small math + canvas helpers shared by every world module. */
import * as THREE from 'three';

export const TAU = Math.PI * 2;

export function clamp(v: number, a = 0, b = 1): number {
  return Math.min(b, Math.max(a, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Frame-rate independent exponential smoothing. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Deterministic seeded RNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm2(x: number, y: number, octaves = 4): number {
  let v = 0;
  let amp = 0.5;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    v += amp * vnoise(fx, fy);
    fx *= 2.03;
    fy *= 2.01;
    amp *= 0.5;
  }
  return v;
}

export interface CanvasTextureOptions {
  colorSpace?: THREE.ColorSpace;
  anisotropy?: number;
  repeat?: [number, number];
  wrap?: THREE.Wrapping;
  filter?: THREE.MagnificationTextureFilter;
  flipY?: boolean;
  premultiplyAlpha?: boolean;
}

/** Draw on a 2D canvas and return a Three texture. Defaults to sRGB, clamped, mipmapped. */
export function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: CanvasTextureOptions = {},
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.colorSpace ?? THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 8;
  if (opts.repeat) {
    tex.wrapS = opts.wrap ?? THREE.RepeatWrapping;
    tex.wrapT = opts.wrap ?? THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  if (opts.wrap) tex.wrapS = tex.wrapT = opts.wrap;
  if (opts.filter) tex.magFilter = opts.filter;
  if (opts.flipY !== undefined) tex.flipY = opts.flipY;
  if (opts.premultiplyAlpha) tex.premultiplyAlpha = true;
  tex.needsUpdate = true;
  return tex;
}

/** Rounded rect path for canvas 2D. */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Japanese-friendly display fonts available on macOS (with sensible fallbacks). */
export const JP_SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Songti SC", "Noto Serif JP", serif';
export const JP_SANS = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "PingFang SC", sans-serif';
export const JP_ROUND = '"Hiragino Maru Gothic ProN", "Yu Gothic", "PingFang SC", sans-serif';

export function setShadow(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if ((m as unknown as { isMesh?: boolean }).isMesh) {
      m.castShadow = cast;
      m.receiveShadow = receive;
    }
  });
}

const glowTextures = new Map<string, THREE.Texture>();

/** Soft radial glow texture (white, alpha falloff). */
export function getGlowTexture(softness = 0.65): THREE.Texture {
  const key = softness.toFixed(2);
  const hit = glowTextures.get(key);
  if (hit) return hit;
  const tex = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(softness * 0.45, 'rgba(255,255,255,0.82)');
      g.addColorStop(softness, 'rgba(255,255,255,0.3)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { colorSpace: THREE.SRGBColorSpace, wrap: THREE.ClampToEdgeWrapping },
  );
  glowTextures.set(key, tex);
  return tex;
}

/** Additive billboard glow, e.g. lantern halos, lighthouse lamp, window spill. */
export function makeGlowSprite(
  color: THREE.ColorRepresentation,
  size: number,
  opacity = 0.8,
  softness = 0.65,
): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getGlowTexture(softness),
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.setScalar(size);
  sprite.renderOrder = 6;
  return sprite;
}

/** A simple rounded-box geometry wrapper (keeps import sites tidy). */
export { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Create a softly billowing flag/banner geometry with enough segments to wave via vertex shader. */
export function makeFlagGeometry(width: number, height: number, segX = 12, segY = 6): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  geo.translate(width / 2, 0, 0);
  return geo;
}

/** Dispose helper for scene rebuilds / HMR. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

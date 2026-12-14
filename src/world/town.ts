/**
 * TOWN — the cel-shaded Japanese fishing-port backdrop.
 *
 * Everything the camera sees behind the quay: the hero diner 「海猫食堂」 directly
 * behind the pier root, the open-front fish market 「魚市場」, a dense row of
 * shops and houses, the 海猫神社 shrine with its vermilion torii, the tall
 * wooden fire-watch tower, a back row of roofs, utility poles with sagging
 * wires, and all the lived-in details (noren, lanterns, potted plants, fish
 * trays, snow on the roofs, warm windows at night).
 *
 * Layout coordinates are world-space (ground plane y = 1.0, facades face +Z).
 * Geometry is collected into material "bins" and merged once at the end, so the
 * whole town costs only a few dozen draw calls. Everything is deterministic.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT, PALETTE } from '../core/config';
import type { Environment } from '../core/env';
import { addOutline, basicMat, toonMat } from '../core/toon';
import {
  JP_SANS,
  JP_SERIF,
  clamp,
  lerp,
  makeCanvasTexture,
  makeGlowSprite,
  mulberry32,
  roundRect,
} from '../core/utils';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const Y = LAYOUT.landY; // 1.0 — ground at town
const SNOW = new THREE.Color('#eef2fb');
const UP = new THREE.Vector3(0, 1, 0);

type MatKind = 'solid' | 'plain' | 'unlit';
interface MatSpec {
  kind: MatKind;
  color: string;
  /** snow lerp strength (0 = unaffected) */
  snow?: number;
}

/**
 * Material table. `solid` bins get ink outlines + cast/receive shadows,
 * `plain` bins are merged detail (no outline), `unlit` bins are basic
 * materials for glass, wires and small lights.
 */
const MATSPEC: Record<string, MatSpec> = {
  /* walls / plaster */
  plaster: { kind: 'solid', color: '#f0e5d1' },
  plasterWarm: { kind: 'solid', color: '#ecd6b4' },
  plasterWhite: { kind: 'solid', color: '#f6f1e7' },
  plasterPink: { kind: 'solid', color: '#e9c3b1' },
  plasterBlue: { kind: 'solid', color: '#c5d9df' },
  plasterYellow: { kind: 'solid', color: '#f0dfae' },
  plasterMint: { kind: 'solid', color: '#cfdfcf' },
  plasterGrey: { kind: 'solid', color: '#d8d3c8' },
  /* timber */
  wood: { kind: 'solid', color: '#b98a5e' },
  woodLight: { kind: 'solid', color: '#d6ac7c' },
  woodDark: { kind: 'solid', color: '#7e5a3c' },
  woodDeep: { kind: 'solid', color: '#5a4030' },
  woodRed: { kind: 'solid', color: '#8a4a34' },
  /* masonry / metal */
  stone: { kind: 'solid', color: '#9b9a94' },
  stoneLight: { kind: 'solid', color: '#c8c4b8' },
  stoneDark: { kind: 'solid', color: '#5e5f63' },
  vermilion: { kind: 'solid', color: '#e0503a' },
  vermilionDark: { kind: 'solid', color: '#b63a2c' },
  black: { kind: 'solid', color: '#2f2d36' },
  metal: { kind: 'solid', color: '#8a929c' },
  metalDark: { kind: 'solid', color: '#4c545e' },
  teal: { kind: 'solid', color: '#2e7f86' },
  tealDeep: { kind: 'solid', color: '#205a63' },
  indigo: { kind: 'solid', color: '#2e4a6b' },
  indigoDeep: { kind: 'solid', color: '#1f3550' },
  /* roofs (snow-able) */
  roofSlate: { kind: 'solid', color: '#3b4658', snow: 0.93 },
  roofIndigo: { kind: 'solid', color: '#2b394f', snow: 0.93 },
  roofRed: { kind: 'solid', color: '#92463a', snow: 0.9 },
  roofBrown: { kind: 'solid', color: '#634536', snow: 0.9 },
  roofTeal: { kind: 'solid', color: '#2f5459', snow: 0.9 },
  roofGreen: { kind: 'solid', color: '#3c594a', snow: 0.9 },
  /* awnings (geometry stripes, snow-able) */
  awnBlue: { kind: 'plain', color: '#3e6fa8', snow: 0.92 },
  awnCream: { kind: 'plain', color: '#f4eee0', snow: 0.85 },
  awnRed: { kind: 'plain', color: '#b84a3a', snow: 0.92 },
  awnGreen: { kind: 'plain', color: '#3e6b52', snow: 0.92 },
  awnYellow: { kind: 'plain', color: '#e3b04a', snow: 0.9 },
  /* merged detail — no outline */
  trimWood: { kind: 'plain', color: '#6d4c32' },
  trimWoodLight: { kind: 'plain', color: '#a67a4e' },
  trimDark: { kind: 'plain', color: '#3a302b' },
  trimWhite: { kind: 'plain', color: '#f3ecde' },
  trimStone: { kind: 'plain', color: '#b5b0a4' },
  ribDark: { kind: 'plain', color: '#242c38' },
  ribRed: { kind: 'plain', color: '#4d2a24' },
  ribBrown: { kind: 'plain', color: '#37271f' },
  ribTeal: { kind: 'plain', color: '#1b3437' },
  ribGreen: { kind: 'plain', color: '#23382d' },
  leaf: { kind: 'plain', color: '#4f8a5b' },
  leafDark: { kind: 'plain', color: '#2f5c43' },
  leafLight: { kind: 'plain', color: '#86b56a' },
  leafPine: { kind: 'plain', color: '#2f5d4a' },
  leafPineLight: { kind: 'plain', color: '#41775f' },
  flowerPink: { kind: 'plain', color: '#f2a7b8' },
  flowerYellow: { kind: 'plain', color: '#f2c84b' },
  flowerRed: { kind: 'plain', color: '#f07a56' },
  flowerWhite: { kind: 'plain', color: '#f7f2e8' },
  terracotta: { kind: 'plain', color: '#b96545' },
  ice: { kind: 'plain', color: '#e6f2f6' },
  fishSilver: { kind: 'plain', color: '#b9c7cf' },
  fishBlue: { kind: 'plain', color: '#527c9a' },
  fishPink: { kind: 'plain', color: '#e28b78' },
  fishRed: { kind: 'plain', color: '#cf4b3c' },
  fishDark: { kind: 'plain', color: '#46525e' },
  namako: { kind: 'plain', color: '#465465' },
  rope: { kind: 'plain', color: '#c9a97a' },
  ropeDark: { kind: 'plain', color: '#9a7c55' },
  gold: { kind: 'plain', color: '#e8b54a' },
  bellBronze: { kind: 'plain', color: '#7c6a45' },
  crateBlue: { kind: 'plain', color: '#3f6e95' },
  crateCream: { kind: 'plain', color: '#e8dcc0' },
  acWhite: { kind: 'plain', color: '#e9e6dc' },
  acDark: { kind: 'plain', color: '#59616b' },
  clothCream: { kind: 'plain', color: '#f6f0e2' },
  clothRed: { kind: 'plain', color: '#c9483a' },
  clothIndigo: { kind: 'plain', color: '#2c4462' },
  /* unlit glass (driven in update) */
  glassWarmA: { kind: 'unlit', color: '#ffd07c' },
  glassWarmB: { kind: 'unlit', color: '#ffbf66' },
  glassWarmC: { kind: 'unlit', color: '#ffe1a6' },
  glassDark: { kind: 'unlit', color: '#4f6774' },
  bulb: { kind: 'unlit', color: '#fff0c8' },
  wire: { kind: 'unlit', color: '#262230' },
  tankWater: { kind: 'unlit', color: '#59aebd' },
  tankDark: { kind: 'unlit', color: '#2e5c68' },
  pole: { kind: 'plain', color: '#8d8b84' },
};

/* ------------------------------------------------------------------ */
/* Small geometry helpers                                              */
/* ------------------------------------------------------------------ */

function nonIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = g;
  if (out.index) out = out.toNonIndexed();
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') out.deleteAttribute(name);
  }
  out.clearGroups();
  return out;
}

/** Axis-aligned (optionally rotated) box geometry placed in world space. */
function boxGeo(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function planeGeo(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  ry = 0,
  rx = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/** Box beam between two world points (used for braces, legs, rails, wires). */
function beamGeo(
  p0: [number, number, number],
  p1: [number, number, number],
  w: number,
  d = w,
): THREE.BufferGeometry {
  const a = new THREE.Vector3(p0[0], p0[1], p0[2]);
  const b = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, len, d);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  const m = new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

/** Hip-roof shell: eave rectangle (w × d) at y=0, short ridge along X at y=rise. */
function hipRoofGeo(w: number, d: number, rise: number, ridgeLen: number): THREE.BufferGeometry {
  const W = w / 2;
  const D = d / 2;
  const R = Math.max(0.05, ridgeLen) / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  const tri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  };
  const quad = (a: number[], b: number[], c: number[], e: number[], u0: number[], u1: number[], u2: number[], u3: number[]): void => {
    tri(a, b, c, u0, u1, u2);
    tri(a, c, e, u0, u2, u3);
  };
  // front (+Z) slope
  quad([-W, 0, D], [W, 0, D], [R, rise, 0], [-R, rise, 0], [0, 0], [1, 0], [0.8, 1], [0.2, 1]);
  // back (-Z) slope
  quad([W, 0, -D], [-W, 0, -D], [-R, rise, 0], [R, rise, 0], [0, 0], [1, 0], [0.8, 1], [0.2, 1]);
  // right (+X) hip
  tri([W, 0, D], [W, 0, -D], [R, rise, 0], [0, 0], [1, 0], [0.5, 1]);
  // left (-X) hip
  tri([-W, 0, -D], [-W, 0, D], [-R, rise, 0], [0, 0], [1, 0], [0.5, 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Gable-end triangle prism in the YZ plane, centred on x, thickness along X. */
function gablePrismGeo(x: number, yBase: number, zMid: number, halfD: number, rise: number, thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-halfD, 0);
  shape.lineTo(halfD, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
  g.rotateY(-Math.PI / 2); // shape X -> world Z, extrude -> world -X
  g.translate(x + thick / 2, yBase, zMid);
  return g;
}

/* ------------------------------------------------------------------ */
/* Canvas text helpers                                                 */
/* ------------------------------------------------------------------ */

function drawSpaced(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  size: number,
  color: string,
  opts: { spacing?: number; font?: string; weight?: number; stroke?: string; strokeW?: number; shadow?: boolean } = {},
): void {
  const chars = [...text];
  const font = opts.font ?? JP_SERIF;
  const weight = opts.weight ?? 800;
  const spacing = opts.spacing ?? 0;
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = cx - total / 2;
  for (let i = 0; i < chars.length; i++) {
    const px = x + widths[i] / 2;
    if (opts.shadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillText(chars[i], px + size * 0.035, cy + size * 0.04);
    }
    if (opts.stroke && opts.strokeW) {
      ctx.lineWidth = opts.strokeW;
      ctx.strokeStyle = opts.stroke;
      ctx.lineJoin = 'round';
      ctx.strokeText(chars[i], px, cy);
    }
    ctx.fillStyle = color;
    ctx.fillText(chars[i], px, cy);
    x += widths[i] + spacing;
  }
  ctx.restore();
}

function drawVertical(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  top: number,
  step: number,
  size: number,
  color: string,
  opts: { font?: string; weight?: number; stroke?: string; strokeW?: number } = {},
): void {
  const chars = [...text];
  ctx.save();
  ctx.font = `${opts.weight ?? 800} ${size}px ${opts.font ?? JP_SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i++) {
    if (opts.stroke && opts.strokeW) {
      ctx.lineWidth = opts.strokeW;
      ctx.strokeStyle = opts.stroke;
      ctx.lineJoin = 'round';
      ctx.strokeText(chars[i], cx, top + i * step);
    }
    ctx.fillStyle = color;
    ctx.fillText(chars[i], cx, top + i * step);
  }
  ctx.restore();
}

function woodBG(ctx: CanvasRenderingContext2D, w: number, h: number, bg = '#2a211d', seed = 3): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const r = mulberry32(seed);
  for (let i = 0; i < 26; i++) {
    const x = r() * w;
    ctx.strokeStyle = `rgba(${r() > 0.45 ? '255,240,210' : '0,0,0'},${(0.025 + r() * 0.045).toFixed(3)})`;
    ctx.lineWidth = 1 + r() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (r() - 0.5) * 14, h);
    ctx.stroke();
  }
}

function border(ctx: CanvasRenderingContext2D, w: number, h: number, color = '#e6bd76', inset = 10, lw = 7): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.lineWidth = Math.max(1.5, lw * 0.3);
  ctx.strokeStyle = 'rgba(255,238,200,0.55)';
  ctx.strokeRect(inset + 13, inset + 13, w - (inset + 13) * 2, h - (inset + 13) * 2);
}

function seal(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, ch: string, color = '#c9402f'): void {
  ctx.save();
  roundRect(ctx, cx - size / 2, cy - size / 2, size, size, size * 0.15);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#fff3da';
  ctx.font = `700 ${Math.round(size * 0.62)}px ${JP_SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, cx, cy + size * 0.05);
  ctx.restore();
}

/** Indigo noren with one big white brush character per panel. */
function makeNoren(panels: string[], bg = '#1f3550', fg = '#f7f2e6', seed = 5): THREE.CanvasTexture {
  return makeCanvasTexture(
    1024,
    512,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const n = panels.length;
      const gap = 14;
      const pad = 10;
      const top = 16;
      const bottom = h - 10;
      const pw = (w - pad * 2 - gap * (n - 1)) / n;
      panels.forEach((ch, i) => {
        const x = pad + i * (pw + gap);
        const grd = ctx.createLinearGradient(0, top, 0, bottom);
        grd.addColorStop(0, bg);
        grd.addColorStop(0.55, bg);
        grd.addColorStop(1, '#16283e');
        ctx.fillStyle = grd;
        ctx.beginPath();
        const rr = 12;
        ctx.moveTo(x, top);
        ctx.lineTo(x + pw, top);
        ctx.lineTo(x + pw, bottom - rr);
        ctx.quadraticCurveTo(x + pw, bottom, x + pw - rr, bottom);
        ctx.lineTo(x + rr, bottom);
        ctx.quadraticCurveTo(x, bottom, x, bottom - rr);
        ctx.closePath();
        ctx.fill();
        // cloth fold shading
        const sh = ctx.createLinearGradient(x, 0, x + pw, 0);
        sh.addColorStop(0, 'rgba(0,0,0,0.22)');
        sh.addColorStop(0.25, 'rgba(255,255,255,0.07)');
        sh.addColorStop(0.6, 'rgba(0,0,0,0.0)');
        sh.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = sh;
        ctx.fillRect(x, top, pw, bottom - top);
        // stitched top band
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(x + 8, top + 16, pw - 16, 4);
        drawSpaced(ctx, ch, x + pw / 2, top + (bottom - top) * 0.53, Math.min(pw * 0.74, 200), fg, {
          font: JP_SERIF,
          weight: 800,
          shadow: true,
        });
      });
      void seed;
    },
    { anisotropy: 8 },
  );
}

/** Wooden sign board with horizontal brush text. */
function makeBoard(text: string, opts: { w?: number; h?: number; bg?: string; fg?: string; size?: number; seed?: number; sealCh?: string; borderColor?: string; sub?: string } = {}): THREE.CanvasTexture {
  const w = opts.w ?? 1024;
  const h = opts.h ?? 240;
  return makeCanvasTexture(
    w,
    h,
    (ctx) => {
      woodBG(ctx, w, h, opts.bg ?? '#2a211d', opts.seed ?? 7);
      border(ctx, w, h, opts.borderColor ?? '#e6bd76', Math.round(h * 0.045), Math.round(h * 0.03));
      const hasSeal = !!opts.sealCh;
      const cx = hasSeal ? w * 0.46 : w * 0.5;
      drawSpaced(ctx, text, cx, h * 0.52 + (opts.sub ? -h * 0.03 : 0), opts.size ?? Math.round(h * 0.62), opts.fg ?? '#f8eed6', {
        spacing: Math.round(h * 0.07),
        weight: 800,
        shadow: true,
      });
      if (opts.sub) {
        drawSpaced(ctx, opts.sub, cx, h * 0.845, Math.round(h * 0.115), 'rgba(248,238,214,0.72)', { font: JP_SANS, weight: 600, spacing: 4 });
      }
      if (hasSeal) seal(ctx, w * 0.885, h * 0.5, Math.round(h * 0.32), opts.sealCh!, '#c9402f');
    },
    { anisotropy: 8 },
  );
}

/** Light plaster / paper board with dark brush text (cafe, shrine, etc). */
function makeLightBoard(text: string, opts: { w?: number; h?: number; bg?: string; fg?: string; size?: number; sealCh?: string; borderColor?: string; sub?: string; icon?: boolean } = {}): THREE.CanvasTexture {
  const w = opts.w ?? 768;
  const h = opts.h ?? 256;
  return makeCanvasTexture(
    w,
    h,
    (ctx) => {
      ctx.fillStyle = opts.bg ?? '#f3ead6';
      ctx.fillRect(0, 0, w, h);
      // faint paper grain
      const r = mulberry32(11);
      for (let i = 0; i < 320; i++) {
        ctx.fillStyle = `rgba(120,90,50,${(0.015 + r() * 0.03).toFixed(3)})`;
        ctx.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2);
      }
      ctx.strokeStyle = opts.borderColor ?? '#3a2b24';
      ctx.lineWidth = Math.max(6, h * 0.035);
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.lineWidth = 2;
      ctx.strokeRect(22, 22, w - 44, h - 44);
      const hasSeal = !!opts.sealCh;
      const cx = hasSeal ? w * 0.47 : w * 0.5;
      drawSpaced(ctx, text, cx + (opts.icon ? w * 0.055 : 0), h * 0.51, opts.size ?? Math.round(h * 0.56), opts.fg ?? '#2f2620', {
        spacing: Math.round(h * 0.075),
        weight: 800,
      });
      if (opts.icon) {
        // little hanging-lamp icon on the left
        ctx.save();
        const lx = w * 0.115;
        const ly = h * 0.46;
        ctx.strokeStyle = opts.fg ?? '#2f2620';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(lx, 26);
        ctx.lineTo(lx, ly - 46);
        ctx.stroke();
        ctx.fillStyle = '#e8a53a';
        ctx.beginPath();
        ctx.ellipse(lx, ly, 32, 42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = opts.fg ?? '#2f2620';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = opts.fg ?? '#2f2620';
        ctx.fillRect(lx - 20, ly - 52, 40, 10);
        ctx.fillRect(lx - 16, ly + 40, 32, 8);
        ctx.restore();
      }
      if (hasSeal) seal(ctx, w * 0.885, h * 0.5, Math.round(h * 0.34), opts.sealCh!, '#c9402f');
      if (opts.sub) drawSpaced(ctx, opts.sub, cx, h * 0.86, Math.round(h * 0.12), 'rgba(50,40,30,0.7)', { font: JP_SANS, weight: 600 });
    },
    { anisotropy: 8 },
  );
}

/** Warm lit interior seen through a big shop window. */
function makeInterior(warm: string, mid: string, accent: string, seed: number, variant: 'diner' | 'cafe'): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    320,
    (ctx, w, h) => {
      const r = mulberry32(seed);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, mid);
      g.addColorStop(0.45, warm);
      g.addColorStop(1, '#f7b25a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // back wall shelf
      ctx.fillStyle = 'rgba(92,48,24,0.5)';
      ctx.fillRect(0, h * 0.28, w, 8);
      ctx.fillRect(0, h * 0.52, w, 8);
      // bottles & jars on the shelves
      for (let i = 0; i < 22; i++) {
        const x = 20 + r() * (w - 40);
        const shelfY = r() > 0.5 ? h * 0.28 : h * 0.52;
        const bh = 18 + r() * 22;
        ctx.fillStyle = ['#5a3a22', '#7a4a24', '#3e2c20', '#8a5a2c', '#6a2f24'][Math.floor(r() * 5)];
        ctx.globalAlpha = 0.62;
        roundRect(ctx, x, shelfY - bh, 9 + r() * 6, bh, 3);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // hanging pendant lamps
      const lampX = variant === 'diner' ? [w * 0.2, w * 0.52, w * 0.82] : [w * 0.26, w * 0.68];
      for (const lx of lampX) {
        ctx.strokeStyle = 'rgba(60,32,18,0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lx, 0);
        ctx.lineTo(lx, h * 0.22);
        ctx.stroke();
        const lg = ctx.createRadialGradient(lx, h * 0.3, 2, lx, h * 0.3, 54);
        lg.addColorStop(0, 'rgba(255,252,224,1)');
        lg.addColorStop(0.28, 'rgba(255,232,160,0.95)');
        lg.addColorStop(1, 'rgba(255,190,90,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(lx, h * 0.3, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5a3220';
        ctx.beginPath();
        ctx.ellipse(lx, h * 0.235, 22, 11, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // counter silhouette with bowls
      ctx.fillStyle = 'rgba(74,36,20,0.86)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.8);
      ctx.lineTo(w, h * 0.8);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        const bx = 46 + i * 96 + r() * 20;
        ctx.fillStyle = '#fde3ae';
        ctx.beginPath();
        ctx.ellipse(bx, h * 0.775, 26, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c23e2a';
        ctx.beginPath();
        ctx.ellipse(bx, h * 0.765, 18, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // a few dark seated silhouettes
      if (variant === 'diner') {
        for (const px of [w * 0.3, w * 0.72]) {
          ctx.fillStyle = 'rgba(48,28,22,0.82)';
          ctx.beginPath();
          ctx.arc(px, h * 0.6, 21, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(px, h * 0.78, 34, 42, 0, Math.PI, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // cafe: plant + round table
        ctx.fillStyle = 'rgba(38,62,40,0.8)';
        ctx.beginPath();
        ctx.ellipse(w * 0.83, h * 0.63, 30, 46, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(58,34,22,0.86)';
        ctx.fillRect(w * 0.24, h * 0.68, 130, 10);
        ctx.fillRect(w * 0.28, h * 0.68, 10, h * 0.32);
        ctx.fillRect(w * 0.37, h * 0.68, 10, h * 0.32);
      }
      // top valance + warm vignette
      const vg = ctx.createLinearGradient(0, 0, 0, 34);
      vg.addColorStop(0, 'rgba(30,26,30,0.55)');
      vg.addColorStop(1, 'rgba(30,26,30,0)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, 34);
      const rg = ctx.createRadialGradient(w * 0.5, h * 0.55, w * 0.15, w * 0.5, h * 0.55, w * 0.72);
      rg.addColorStop(0, 'rgba(255,240,200,0.16)');
      rg.addColorStop(1, 'rgba(70,28,10,0.32)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
      void accent;
    },
    { anisotropy: 8 },
  );
}

/** Paper lantern wrap: four grid cells of brush kanji on tinted paper. */
function makeLantern(chars: string[], bgTop: string, bgBot: string, fg: string, band: string): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, bgTop);
      g.addColorStop(0.5, bgBot);
      g.addColorStop(1, bgTop);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // ribs
      ctx.strokeStyle = 'rgba(80,30,15,0.22)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.ellipse(w / 2, h / 2, w * 0.56, h * (0.14 + i * 0.12), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = band;
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 14, w, 14);
      for (let i = 0; i < 4; i++) {
        const cx = 64 + (i % 2) * 128;
        const cy = 80 + Math.floor(i / 2) * 96;
        drawSpaced(ctx, chars[i % chars.length], cx, cy, 78, fg, { font: JP_SERIF, weight: 800 });
      }
    },
    { anisotropy: 8 },
  );
}

/** Blue-and-white tiles for the market counter front. */
function makeTilePanel(): THREE.CanvasTexture {
  return makeCanvasTexture(
    1024,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#f2f5f1';
      ctx.fillRect(0, 0, w, h);
      const n = 16;
      const tw = w / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#2f6f9c' : '#e9f1f3';
        ctx.fillRect(i * tw + 3, 9, tw - 6, h - 18);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(47,111,156,0.22)';
        ctx.fillRect(i * tw + 3, 9, tw - 6, 14);
        ctx.strokeStyle = '#1f4c6b';
        ctx.lineWidth = 3;
        ctx.strokeRect(i * tw + 3, 9, tw - 6, h - 18);
      }
      ctx.fillStyle = '#1f4c6b';
      ctx.fillRect(0, 0, w, 9);
      ctx.fillRect(0, h - 9, w, 9);
    },
    { anisotropy: 8 },
  );
}

/** Snow-white shide zigzag paper strip (transparent). */
function makeShide(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    256,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#fbf8ee';
      ctx.strokeStyle = 'rgba(120,110,95,0.55)';
      ctx.lineWidth = 3;
      const pts: [number, number][] = [
        [64, 4],
        [104, 34],
        [60, 62],
        [100, 92],
        [56, 120],
        [96, 150],
        [52, 180],
        [90, 210],
        [56, 240],
        [40, 240],
        [40, 232],
        [62, 204],
        [30, 176],
        [70, 148],
        [30, 120],
        [74, 90],
        [36, 62],
        [80, 34],
        [40, 4],
      ];
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    },
    { anisotropy: 4 },
  );
}

/* ------------------------------------------------------------------ */
/* Town textures                                                       */
/* ------------------------------------------------------------------ */

interface TownTextures {
  heroBoard: THREE.CanvasTexture;
  heroVert: THREE.CanvasTexture;
  heroNoren: THREE.CanvasTexture;
  heroMenu: THREE.CanvasTexture;
  openSign: THREE.CanvasTexture;
  kouBoard: THREE.CanvasTexture;
  kouNoren: THREE.CanvasTexture;
  sakeBoard: THREE.CanvasTexture;
  miyageBoard: THREE.CanvasTexture;
  innVert: THREE.CanvasTexture;
  innNoren: THREE.CanvasTexture;
  cafeBoard: THREE.CanvasTexture;
  amimotoBoard: THREE.CanvasTexture;
  kaisendonBoard: THREE.CanvasTexture;
  koriBoard: THREE.CanvasTexture;
  koriBanner: THREE.CanvasTexture;
  ichibaBoard: THREE.CanvasTexture;
  ichibaBanner: THREE.CanvasTexture;
  fishSign: THREE.CanvasTexture;
  priceStrip: THREE.CanvasTexture;
  toriiPlaque: THREE.CanvasTexture;
  shrineBoard: THREE.CanvasTexture;
  shide: THREE.CanvasTexture;
  fireFlag: THREE.CanvasTexture;
  interiorDiner: THREE.CanvasTexture;
  interiorCafe: THREE.CanvasTexture;
  lanternRed: THREE.CanvasTexture;
  lanternWhite: THREE.CanvasTexture;
  tilePanel: THREE.CanvasTexture;
  namakoPanel: THREE.CanvasTexture;
}

function createTownTextures(): TownTextures {
  const heroBoard = makeBoard('海猫食堂', { bg: '#2a211d', size: 160, sealCh: '汐', seed: 3 });
  const heroVert = makeCanvasTexture(
    256,
    1024,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#2a211d', 9);
      border(ctx, w, h, '#e6bd76', 10, 7);
      drawVertical(ctx, '海猫食堂', w / 2, 126, 206, 154, '#f8eed6', { weight: 800 });
      seal(ctx, w / 2, h - 70, 62, '汐');
    },
    { anisotropy: 8 },
  );
  const heroNoren = makeNoren(['海', '猫', '食', '堂'], '#1f3550');
  const heroMenu = makeCanvasTexture(
    512,
    640,
    (ctx, w, h) => {
      ctx.fillStyle = '#243c36';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#c9a36a';
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.lineWidth = 3;
      ctx.strokeRect(30, 30, w - 60, h - 60);
      drawSpaced(ctx, '本日のおすすめ', w / 2, 92, 50, '#f4e6c4', { font: JP_SERIF, weight: 700, spacing: 2 });
      ctx.strokeStyle = 'rgba(244,230,196,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(70, 136);
      ctx.lineTo(w - 70, 136);
      ctx.stroke();
      drawVertical(ctx, '海鮮定食', w / 2, 205, 88, 76, '#f7efd8', { weight: 800 });
      drawSpaced(ctx, '海猫定食', w / 2, 566, 62, '#f2c96a', { weight: 800, spacing: 4 });
      seal(ctx, w - 92, h - 80, 52, '猫');
    },
    { anisotropy: 8 },
  );
  const openSign = makeCanvasTexture(
    384,
    160,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#3a2a20', 13);
      border(ctx, w, h, '#d8b070', 7, 5);
      drawSpaced(ctx, '営業中', w / 2, h / 2 + 4, 86, '#f8eed6', { spacing: 14, weight: 800 });
    },
    { anisotropy: 8 },
  );
  const kouBoard = makeBoard('港商店', { bg: '#1d3550', size: 152, borderColor: '#e6d3a8', seed: 21, sub: 'MINATO SHOTEN' });
  const kouNoren = makeNoren(['港', '商', '店'], '#1f3550');
  const sakeBoard = makeCanvasTexture(
    384,
    384,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#3a1e1b', 17);
      border(ctx, w, h, '#e8b54a', 12, 9);
      drawSpaced(ctx, '酒', w / 2, h / 2 + 8, 250, '#f8eed6', { weight: 800, shadow: true });
      seal(ctx, w * 0.22, h * 0.24, 50, '地');
      seal(ctx, w * 0.78, h * 0.76, 50, '酒');
    },
    { anisotropy: 8 },
  );
  const miyageBoard = makeBoard('土産', { bg: '#1f4f55', size: 150, borderColor: '#f0dba8', seed: 33, sub: 'OMIYAGE' });
  const innVert = makeCanvasTexture(
    256,
    1024,
    (ctx, w, h) => {
      ctx.fillStyle = '#f4ecd9';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#26364c';
      ctx.lineWidth = 12;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      drawVertical(ctx, '民宿', w / 2, 125, 122, 94, '#b63a2c', { weight: 800 });
      ctx.strokeStyle = '#26364c';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(66, 245);
      ctx.lineTo(w - 66, 245);
      ctx.stroke();
      drawVertical(ctx, '潮風', w / 2, 388, 220, 168, '#1f3550', { weight: 800 });
      seal(ctx, w / 2, h - 94, 62, '宿');
    },
    { anisotropy: 8 },
  );
  const innNoren = makeNoren(['潮', '風'], '#233c58');
  const cafeBoard = makeLightBoard('喫茶 灯', { bg: '#f3e8d2', fg: '#3a2a22', size: 142, borderColor: '#4a3428', sealCh: '灯', icon: true });
  const amimotoBoard = makeBoard('網元', { bg: '#1d3f45', size: 158, borderColor: '#f0dba8', seed: 41, sub: 'AMIMOTO' });
  const kaisendonBoard = makeBoard('海鮮丼', { bg: '#a8382a', fg: '#fbf0d8', size: 166, borderColor: '#f3d9a4', seed: 51, sealCh: '鮮' });
  const koriBoard = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#f6f2e6';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#245a8c';
      ctx.lineWidth = 26;
      ctx.strokeRect(18, 18, w - 36, h - 36);
      ctx.lineWidth = 5;
      ctx.strokeRect(48, 48, w - 96, h - 96);
      drawSpaced(ctx, '氷', w / 2, h / 2 + 12, 330, '#245a8c', { weight: 800 });
      seal(ctx, w - 92, h - 92, 58, '冷');
    },
    { anisotropy: 8 },
  );
  const koriBanner = makeCanvasTexture(
    256,
    768,
    (ctx, w, h) => {
      ctx.fillStyle = '#2d5f93';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f4f0e4';
      ctx.fillRect(0, 0, w, 26);
      ctx.fillRect(0, h - 26, w, 26);
      drawVertical(ctx, '氷', w / 2, 270, 230, 190, '#f7f3e8', { weight: 800 });
      drawSpaced(ctx, 'KORI', w / 2, h - 74, 42, 'rgba(247,243,232,0.8)', { font: JP_SANS, weight: 700, spacing: 8 });
    },
    { anisotropy: 8 },
  );
  const ichibaBoard = makeCanvasTexture(
    1024,
    256,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#1b3248', 27);
      border(ctx, w, h, '#f0d69e', 10, 8);
      drawSpaced(ctx, '魚市場', w * 0.46, h * 0.53, 170, '#fbf0d6', { spacing: 40, weight: 800, shadow: true });
      seal(ctx, w * 0.888, h * 0.5, 74, '鮮');
      // small wave motif bottom-left
      ctx.strokeStyle = 'rgba(240,214,158,0.7)';
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(70 + i * 30, h - 44, 14, Math.PI, 0);
        ctx.stroke();
      }
    },
    { anisotropy: 8 },
  );
  const ichibaBanner = makeCanvasTexture(
    256,
    768,
    (ctx, w, h) => {
      ctx.fillStyle = '#1d3856';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2ead4';
      ctx.fillRect(0, 0, w, 20);
      ctx.fillRect(0, h - 20, w, 20);
      drawVertical(ctx, '魚市場', w / 2, 140, 200, 160, '#f8f0da', { weight: 800 });
      seal(ctx, w / 2, h - 68, 56, '鮮');
    },
    { anisotropy: 8 },
  );
  const fishSign = makeLightBoard('鮮魚', { w: 512, h: 256, bg: '#f3e8d2', fg: '#a8382a', size: 160, borderColor: '#3a2b24' });
  const priceStrip = makeCanvasTexture(
    768,
    192,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cards = [
        { t: '鯛', p: '680円' },
        { t: 'あじ', p: '480円' },
        { t: 'いか', p: '500円' },
      ];
      cards.forEach((c, i) => {
        const cw = 236;
        const x = 10 + i * 258;
        roundRect(ctx, x, 8, cw, h - 16, 10);
        ctx.fillStyle = '#fbf7ea';
        ctx.fill();
        ctx.strokeStyle = '#3a2b24';
        ctx.lineWidth = 5;
        ctx.stroke();
        drawSpaced(ctx, c.t, x + cw / 2, 66, 72, '#2b2b33', { font: JP_SERIF, weight: 800 });
        drawSpaced(ctx, c.p, x + cw / 2, 134, 48, '#c23a2a', { font: JP_SANS, weight: 800 });
      });
    },
    { anisotropy: 8 },
  );
  const toriiPlaque = makeCanvasTexture(
    384,
    512,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#2c211d', 61);
      border(ctx, w, h, '#e8b54a', 10, 9);
      drawVertical(ctx, '海猫神社', w / 2, 88, 108, 86, '#f6e8c4', { weight: 800 });
    },
    { anisotropy: 8 },
  );
  const shrineBoard = makeCanvasTexture(
    768,
    224,
    (ctx, w, h) => {
      woodBG(ctx, w, h, '#3a2a20', 67);
      border(ctx, w, h, '#e8b54a', 8, 6);
      drawSpaced(ctx, '海猫神社', w / 2, h * 0.53, 126, '#f6e8c4', { spacing: 26, weight: 800 });
      seal(ctx, 86, h / 2, 54, '奉');
    },
    { anisotropy: 8 },
  );
  const shide = makeShide();
  const fireFlag = makeCanvasTexture(
    512,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#e06a35';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fbf2de';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 14, w, 14);
      drawSpaced(ctx, '火の見', w / 2, h * 0.52, 124, '#fbf2de', { spacing: 14, weight: 800 });
      // little flame mark
      ctx.fillStyle = '#f6c64e';
      ctx.beginPath();
      ctx.moveTo(50, 128);
      ctx.quadraticCurveTo(78, 78, 70, 44);
      ctx.quadraticCurveTo(104, 82, 88, 128);
      ctx.closePath();
      ctx.fill();
    },
    { anisotropy: 8 },
  );
  const interiorDiner = makeInterior('#ffd27a', '#e89a52', '#c23e2a', 71, 'diner');
  const interiorCafe = makeInterior('#ffd9a0', '#c98a54', '#3e6b52', 73, 'cafe');
  const lanternRed = makeLantern(['海', '猫'], '#e8573a', '#f0704a', '#fff0d0', '#8f2f22');
  const lanternWhite = makeLantern(['魚', '市'], '#f6efdc', '#fbf5e8', '#c0392b', '#b63a2c');
  const tilePanel = makeTilePanel();
  const namakoPanel = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#f4efe3';
      ctx.fillRect(0, 0, w, h);
      // dark namako tiles in the lower two-thirds
      const top = h * 0.34;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, w, h - top);
      ctx.clip();
      ctx.translate(w / 2, top + (h - top) / 2);
      ctx.rotate(Math.PI / 4);
      const s = 46;
      for (let i = -14; i <= 14; i++) {
        for (let j = -14; j <= 14; j++) {
          ctx.fillStyle = (i + j) % 2 === 0 ? '#3e4a59' : '#35404d';
          ctx.fillRect(i * s, j * s, s - 5, s - 5);
          ctx.strokeStyle = 'rgba(245,240,230,0.55)';
          ctx.lineWidth = 3;
          ctx.strokeRect(i * s, j * s, s - 5, s - 5);
        }
      }
      ctx.restore();
      // little white plaster stripes above the namako
      ctx.fillStyle = '#e3dccb';
      ctx.fillRect(0, top - 8, w, 12);
    },
    { anisotropy: 8 },
  );
  return {
    heroBoard,
    heroVert,
    heroNoren,
    heroMenu,
    openSign,
    kouBoard,
    kouNoren,
    sakeBoard,
    miyageBoard,
    innVert,
    innNoren,
    cafeBoard,
    amimotoBoard,
    kaisendonBoard,
    koriBoard,
    koriBanner,
    ichibaBoard,
    ichibaBanner,
    fishSign,
    priceStrip,
    toriiPlaque,
    shrineBoard,
    shide,
    fireFlag,
    interiorDiner,
    interiorCafe,
    lanternRed,
    lanternWhite,
    tilePanel,
    namakoPanel,
  };
}

/** Gable-end triangle in the XY plane, extruded from zBack toward +Z. */
function gableFrontGeo(cx: number, yBase: number, zBack: number, halfW: number, rise: number, thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
  g.translate(cx, yBase, zBack);
  return g;
}

/* ------------------------------------------------------------------ */
/* Builder state types                                                 */
/* ------------------------------------------------------------------ */

interface Bin {
  mat: THREE.Material;
  geos: THREE.BufferGeometry[];
  outline: boolean;
  cast: boolean;
  receive: boolean;
}

type LitKind = 'win' | 'sign' | 'interior' | 'lamp' | 'dark' | 'bulb';
interface LitEntry {
  mat: THREE.MeshBasicMaterial;
  base: THREE.Color;
  kind: LitKind;
}
interface SnowEntry {
  mat: THREE.MeshToonMaterial;
  base: THREE.Color;
  amt: number;
}
interface GlowEntry {
  spr: THREE.Sprite;
  base: number;
  phase: number;
}
interface SwayEntry {
  obj: THREE.Object3D;
  amp: number;
  speed: number;
  phase: number;
}

interface FacadeOpts {
  ry?: number;
  rx?: number;
  rz?: number;
  alphaTest?: number;
  double?: boolean;
  opacity?: number;
}

const WARM_KIND: Record<string, 'warmA' | 'warmB' | 'warmC' | 'dark'> = {
  warmA: 'warmA',
  warmB: 'warmB',
  warmC: 'warmC',
  dark: 'dark',
};
const GLASS_KEY: Record<string, string> = {
  warmA: 'glassWarmA',
  warmB: 'glassWarmB',
  warmC: 'glassWarmC',
  dark: 'glassDark',
};

/* ------------------------------------------------------------------ */
/* TownSystem                                                          */
/* ------------------------------------------------------------------ */

export class TownSystem {
  readonly group: THREE.Group = new THREE.Group();

  private tex: TownTextures;
  private bins = new Map<string, Bin>();
  private lit: LitEntry[] = [];
  private snowMats: SnowEntry[] = [];
  private glows: GlowEntry[] = [];
  private swayers: SwayEntry[] = [];
  private rng = mulberry32(0x5ea51de);
  private matNamako!: THREE.MeshToonMaterial;
  private matTile!: THREE.MeshToonMaterial;
  private built = false;

  constructor() {
    this.group.name = 'town';
    this.tex = createTownTextures();
    this.build();
  }

  /* ---------------- material bins ---------------- */

  private bin(key: string): Bin {
    let b = this.bins.get(key);
    if (!b) {
      const spec = MATSPEC[key];
      if (!spec) throw new Error('town: unknown material bin "' + key + '"');
      let mat: THREE.Material;
      if (spec.kind === 'unlit') {
        mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(spec.color), toneMapped: false, fog: true });
      } else {
        mat = toonMat(new THREE.Color(spec.color));
      }
      b = {
        mat,
        geos: [],
        outline: spec.kind === 'solid',
        cast: spec.kind === 'solid',
        receive: spec.kind !== 'unlit',
      };
      this.bins.set(key, b);
      if (spec.kind !== 'unlit' && spec.snow) {
        this.snowMats.push({ mat: mat as THREE.MeshToonMaterial, base: new THREE.Color(spec.color), amt: spec.snow });
      }
    }
    return b;
  }

  private add(key: string, geo: THREE.BufferGeometry): void {
    this.bin(key).geos.push(geo);
  }

  private bx(key: string, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0): void {
    this.add(key, boxGeo(x, y, z, w, h, d, rx, ry, rz));
  }

  private pl(key: string, x: number, y: number, z: number, w: number, h: number, ry = 0, rx = 0, rz = 0): void {
    this.add(key, planeGeo(x, y, z, w, h, ry, rx, rz));
  }

  /* ---------------- lit textures / signs / cloth ---------------- */

  private signMat(tex: THREE.Texture, kind: LitKind, o: FacadeOpts = {}): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0xffffff,
      toneMapped: false,
      transparent: o.opacity !== undefined,
      alphaTest: o.alphaTest ?? 0,
      side: o.double ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: true,
      fog: true,
    });
    if (o.opacity !== undefined) mat.opacity = o.opacity;
    this.lit.push({ mat, base: new THREE.Color('#ffffff'), kind });
    return mat;
  }

  private sign(tex: THREE.Texture, kind: LitKind, w: number, h: number, x: number, y: number, z: number, o: FacadeOpts = {}): THREE.Mesh {
    const mat = this.signMat(tex, kind, o);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    if (o.rx) mesh.rotation.x = o.rx;
    if (o.rz) mesh.rotation.z = o.rz;
    if (o.ry) mesh.rotation.y = o.ry;
    mesh.position.set(x, y, z);
    mesh.name = 'town-sign';
    this.group.add(mesh);
    return mesh;
  }

  /** Textured toon plane (namako wall, blue tile counter front). */
  private texPlane(kind: 'namako' | 'tile', w: number, h: number, x: number, y: number, z: number): THREE.Mesh {
    const mat = kind === 'namako' ? this.matNamako : this.matTile;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    mesh.name = 'town-texplane';
    this.group.add(mesh);
    return mesh;
  }

  /** Noren: one swaying pivot per cloth panel, UVs cropped from a shared strip texture. */
  private noren(tex: THREE.Texture, panels: number, totalW: number, h: number, cx: number, yTop: number, z: number, amp = 0.055): void {
    const pw = totalW / panels;
    const mat = this.signMat(tex, 'sign', { alphaTest: 0.28, double: true });
    for (let i = 0; i < panels; i++) {
      const geo = new THREE.PlaneGeometry(pw - 0.012, h);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let j = 0; j < uv.count; j++) uv.setX(j, (i + uv.getX(j)) / panels);
      uv.needsUpdate = true;
      geo.translate(0, -h / 2, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'town-noren';
      const pivot = new THREE.Group();
      pivot.position.set(cx - totalW / 2 + pw * (i + 0.5), yTop, z);
      pivot.add(mesh);
      this.group.add(pivot);
      this.swayers.push({ obj: pivot, amp, speed: 1.35 + i * 0.17, phase: i * 1.7 + cx * 0.3 });
    }
  }

  /** Hanging cloth banner / flag with a top pivot. */
  private banner(tex: THREE.Texture, w: number, h: number, x: number, yTop: number, z: number, o: { amp?: number; speed?: number; phase?: number; ry?: number; rx?: number } = {}): void {
    const mat = this.signMat(tex, 'sign', { alphaTest: 0.25, double: true });
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, -h / 2, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'town-banner';
    const pivot = new THREE.Group();
    pivot.position.set(x, yTop, z);
    if (o.ry) pivot.rotation.y = o.ry;
    if (o.rx) pivot.rotation.x = o.rx;
    pivot.add(mesh);
    this.group.add(pivot);
    this.swayers.push({ obj: pivot, amp: o.amp ?? 0.09, speed: o.speed ?? 1.8, phase: o.phase ?? 0, });
  }

  private addGlow(x: number, y: number, z: number, size: number, color = '#ffb45a', base = 0.55, softness = 0.65): void {
    const spr = makeGlowSprite(color, size, base, softness);
    spr.position.set(x, y, z);
    this.group.add(spr);
    this.glows.push({ spr, base, phase: this.glows.length * 1.37 });
  }

  /* ---------------- facade micro-helpers ---------------- */

  /** Ink-free timber window frame around a rectangle on a +Z facade at depth z. */
  private frameRect(x0: number, x1: number, y0: number, y1: number, z: number, key = 'trimWood', t = 0.085, depth = 0.075): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const w = x1 - x0;
    const h = y1 - y0;
    this.bx(key, cx, y1 - t / 2, z + depth / 2, w + t, t, depth);
    this.bx(key, cx, y0 + t / 2, z + depth / 2, w + t, t, depth);
    this.bx(key, x0 + t / 2, cy, z + depth / 2, t, h, depth);
    this.bx(key, x1 - t / 2, cy, z + depth / 2, t, h, depth);
  }

  /** Lit or dark glazed window (toon-less glass plane folded into the glass bins). */
  private addWindow(x0: number, x1: number, y0: number, y1: number, z: number, kind: 'warmA' | 'warmB' | 'warmC' | 'dark', o: { frame?: string; vbar?: number; hbar?: number; sill?: boolean; t?: number } = {}): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.pl(GLASS_KEY[kind] ?? 'glassDark', cx, cy, z + 0.014, x1 - x0 - 0.04, y1 - y0 - 0.04);
    const f = o.frame ?? 'trimWood';
    const t = o.t ?? 0.09;
    this.frameRect(x0, x1, y0, y1, z, f, t);
    const vb = o.vbar ?? 0;
    for (let i = 1; i <= vb; i++) this.bx(f, x0 + ((x1 - x0) * i) / (vb + 1), cy, z + 0.035, 0.055, y1 - y0, 0.055);
    const hb = o.hbar ?? 0;
    for (let i = 1; i <= hb; i++) this.bx(f, cx, y0 + ((y1 - y0) * i) / (hb + 1), z + 0.035, x1 - x0, 0.055, 0.055);
    if (o.sill !== false) this.bx('trimWoodLight', cx, y0 - 0.065, z + 0.08, x1 - x0 + 0.34, 0.075, 0.17);
  }

  /** Big shop window showing a warm painted interior; registered as 'interior' so it glows at night. */
  private shopWindow(x0: number, x1: number, y0: number, y1: number, z: number, tex: THREE.Texture, o: { frame?: string; vbar?: number; hbar?: number; t?: number } = {}): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    this.sign(tex, 'interior', x1 - x0 - 0.02, y1 - y0 - 0.02, cx, cy, z + 0.022);
    const f = o.frame ?? 'trimWood';
    const t = o.t ?? 0.095;
    this.frameRect(x0, x1, y0, y1, z, f, t);
    const vb = o.vbar ?? 0;
    for (let i = 1; i <= vb; i++) this.bx(f, x0 + ((x1 - x0) * i) / (vb + 1), cy, z + 0.05, 0.06, y1 - y0, 0.06);
    const hb = o.hbar ?? 0;
    for (let i = 1; i <= hb; i++) this.bx(f, cx, y0 + ((y1 - y0) * i) / (hb + 1), z + 0.05, x1 - x0, 0.06, 0.06);
    this.bx('trimWoodLight', cx, y0 - 0.075, z + 0.11, x1 - x0 + 0.36, 0.085, 0.24);
  }

  /** Simple paper-lantern (chochin) with caps, hanger and warm glow sprite. */
  private lantern(kind: 'red' | 'white', x: number, y: number, z: number, s = 1, glow = 1): void {
    const tex = kind === 'red' ? this.tex.lanternRed : this.tex.lanternWhite;
    const mat = this.signMat(tex, 'lamp', {});
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.225 * s, 0.225 * s, 0.58 * s, 14, 1, true), mat);
    body.rotation.y = -Math.PI / 4;
    body.position.set(x, y, z);
    body.name = 'town-lantern';
    this.group.add(body);
    this.bx('trimDark', x, y + 0.315 * s, z, 0.34 * s, 0.055 * s, 0.34 * s);
    this.bx('trimDark', x, y - 0.315 * s, z, 0.34 * s, 0.055 * s, 0.34 * s);
    this.bx('trimDark', x, y, z, 0.06 * s, 0.06 * s, 0.06 * s);
    // hanger rod back to wall / beam
    this.bx('trimDark', x, y + 0.42 * s, z, 0.025, 0.2 * s, 0.025);
    if (glow > 0) this.addGlow(x, y, z + 0.12, 2.3 * s * glow, '#ffb058', 0.5, 0.7);
  }

  /** Small wall-mounted lamp (bracket + warm bulb + glow). */
  private wallLamp(x: number, y: number, z: number, glow = 1): void {
    this.bx('trimDark', x, y - 0.02, z + 0.13, 0.04, 0.04, 0.26);
    this.bx('trimDark', x, y + 0.05, z + 0.25, 0.1, 0.08, 0.1);
    this.bx('bulb', x, y - 0.05, z + 0.25, 0.11, 0.14, 0.11);
    this.addGlow(x, y - 0.03, z + 0.3, 1.25 * glow, '#ffc070', 0.55, 0.6);
  }

  /** Potted plant: terracotta pot + leafy ball(s) + a few blossoms. */
  private pot(x: number, y: number, z: number, s = 1, flower?: 'pink' | 'yellow' | 'red' | 'white'): void {
    this.add('terracotta', new THREE.CylinderGeometry(0.13 * s, 0.1 * s, 0.24 * s, 8).translate(x, y + 0.12 * s, z));
    this.add('trimDark', new THREE.CylinderGeometry(0.145 * s, 0.145 * s, 0.045 * s, 8).translate(x, y + 0.24 * s, z));
    const r = this.rng;
    for (let i = 0; i < 3; i++) {
      const g = new THREE.IcosahedronGeometry((0.15 + r() * 0.06) * s, 0);
      g.translate(x + (r() - 0.5) * 0.18 * s, y + 0.36 * s + r() * 0.14 * s, z + (r() - 0.5) * 0.12 * s);
      this.add(r() > 0.5 ? 'leaf' : 'leafDark', g);
    }
    if (flower) {
      const key = flower === 'pink' ? 'flowerPink' : flower === 'yellow' ? 'flowerYellow' : flower === 'red' ? 'flowerRed' : 'flowerWhite';
      for (let i = 0; i < 4; i++) {
        const g = new THREE.IcosahedronGeometry(0.05 * s, 0);
        g.translate(x + (r() - 0.5) * 0.3 * s, y + 0.42 * s + r() * 0.16 * s, z + (r() - 0.3) * 0.16 * s);
        this.add(key, g);
      }
    }
  }

  /* ---------------- roofs ---------------- */

  private gableRoof(
    cx: number,
    cz: number,
    eaveY: number,
    eaveW: number,
    eaveD: number,
    rise: number,
    matKey: string,
    ribKey: string,
    o: {
      orient?: 'x' | 'z';
      ribStep?: number;
      thick?: number;
      gableMat?: string;
      gableHalf?: number;
      gableA?: number;
      gableB?: number;
      bargeKey?: string;
      orn?: boolean;
      noGable?: boolean;
      thickEave?: boolean;
    } = {},
  ): void {
    const orient = o.orient ?? 'x';
    const thick = o.thick ?? 0.22;
    const ribStep = o.ribStep ?? 0.34;
    const barge = o.bargeKey ?? 'trimDark';
    const orn = o.orn !== false;
    if (orient === 'x') {
      const D = eaveD / 2;
      const ang = Math.atan2(rise, D);
      const len = Math.hypot(rise, D);
      for (const s of [1, -1]) {
        const g = new THREE.BoxGeometry(eaveW, thick, len + 0.08);
        g.rotateX(s * ang);
        g.translate(cx, eaveY + rise / 2 - thick * 0.2, cz + (s * D) / 2);
        this.add(matKey, g);
      }
      for (const s of [1, -1]) {
        const n = Math.max(2, Math.round(eaveW / ribStep));
        for (let i = 0; i <= n; i++) {
          const x = cx - eaveW / 2 + 0.16 + ((eaveW - 0.32) * i) / n;
          const g = new THREE.BoxGeometry(0.085, 0.075, len * 0.985);
          g.rotateX(s * ang);
          const off = thick * 0.3 + 0.03;
          g.translate(x, eaveY + rise / 2 + off * Math.cos(ang), cz + s * (D / 2 + off * Math.sin(ang)));
          this.add(ribKey, g);
        }
        this.bx(barge, cx, eaveY - 0.02, cz + s * (D + 0.01), eaveW + 0.05, 0.14, 0.12);
      }
      if (orn) {
        this.bx(matKey, cx, eaveY + rise + 0.13, cz, eaveW * 0.95, 0.3, 0.4);
        this.bx(ribKey, cx, eaveY + rise + 0.32, cz, eaveW * 0.95, 0.09, 0.2);
        const ox = eaveW * 0.475;
        for (const s of [1, -1]) {
          this.bx(ribKey, cx + s * ox, eaveY + rise + 0.3, cz, 0.36, 0.58, 0.46);
          this.bx(ribKey, cx + s * (ox + 0.15), eaveY + rise + 0.58, cz, 0.12, 0.32, 0.3, 0, 0, s * 0.5);
        }
      }
      if (!o.noGable) {
        const gm = o.gableMat ?? matKey;
        const gh = o.gableHalf ?? D - 0.32;
        const gl = o.gableA ?? cx - eaveW / 2 + 0.42;
        const gr = o.gableB ?? cx + eaveW / 2 - 0.42;
        this.add(gm, gablePrismGeo(gl - 0.2, eaveY - 0.02, cz, gh, rise - 0.16, 0.2));
        this.add(gm, gablePrismGeo(gr, eaveY - 0.02, cz, gh, rise - 0.16, 0.2));
        for (const gx of [gl - 0.1, gr + 0.1]) {
          for (const s of [1, -1]) {
            const g = new THREE.BoxGeometry(0.17, 0.27, len + 0.05);
            g.rotateX(s * ang);
            g.translate(gx, eaveY + rise / 2 + 0.2, cz + (s * D) / 2);
            this.add(barge, g);
          }
        }
      }
    } else {
      // ridge runs along Z; gable triangles face the street (+Z) and the hills (-Z)
      const W = eaveW / 2;
      const ang = Math.atan2(rise, W);
      const len = Math.hypot(rise, W);
      for (const s of [1, -1]) {
        const g = new THREE.BoxGeometry(len + 0.08, thick, eaveD);
        g.rotateZ(-s * ang);
        g.translate(cx + (s * W) / 2, eaveY + rise / 2 - thick * 0.2, cz);
        this.add(matKey, g);
      }
      for (const s of [1, -1]) {
        const n = Math.max(2, Math.round(eaveD / ribStep));
        for (let i = 0; i <= n; i++) {
          const z = cz - eaveD / 2 + 0.16 + ((eaveD - 0.32) * i) / n;
          const g = new THREE.BoxGeometry(len * 0.985, 0.075, 0.085);
          g.rotateZ(-s * ang);
          const off = thick * 0.3 + 0.03;
          g.translate(cx + s * (W / 2 + off * Math.sin(ang)), eaveY + rise / 2 + off * Math.cos(ang), z);
          this.add(ribKey, g);
        }
        this.bx(barge, cx + s * (W + 0.01), eaveY - 0.02, cz, 0.12, 0.14, eaveD + 0.05);
      }
      if (orn) {
        this.bx(matKey, cx, eaveY + rise + 0.13, cz, 0.4, 0.3, eaveD * 0.95);
        this.bx(ribKey, cx, eaveY + rise + 0.32, cz, 0.2, 0.09, eaveD * 0.95);
        const oz = eaveD * 0.475;
        for (const s of [1, -1]) {
          this.bx(ribKey, cx, eaveY + rise + 0.3, cz + s * oz, 0.46, 0.58, 0.36);
          this.bx(ribKey, cx, eaveY + rise + 0.58, cz + s * (oz + 0.15), 0.3, 0.32, 0.12, 0, 0, 0);
        }
      }
      if (!o.noGable) {
        const gm = o.gableMat ?? matKey;
        const gw = o.gableHalf ?? W - 0.32;
        const gb = o.gableA ?? cz - eaveD / 2 + 0.42;
        const gf = o.gableB ?? cz + eaveD / 2 - 0.42;
        this.add(gm, gableFrontGeo(cx, eaveY - 0.02, gb, gw, rise - 0.16, 0.2));
        this.add(gm, gableFrontGeo(cx, eaveY - 0.02, gf - 0.2, gw, rise - 0.16, 0.2));
        for (const gz of [gb - 0.06, gf + 0.06]) {
          for (const s of [1, -1]) {
            const g = new THREE.BoxGeometry(len + 0.05, 0.27, 0.17);
            g.rotateZ(-s * ang);
            g.translate(cx + (s * W) / 2, eaveY + rise / 2 + 0.2, gz);
            this.add(barge, g);
          }
        }
      }
    }
  }

  private hipRoof(
    cx: number,
    cz: number,
    eaveY: number,
    eaveW: number,
    eaveD: number,
    rise: number,
    ridgeLen: number,
    matKey: string,
    ribKey: string,
    o: { ribStep?: number; orn?: boolean; thick?: number } = {},
  ): void {
    const W = eaveW / 2;
    const D = eaveD / 2;
    const R = Math.max(0.3, ridgeLen) / 2;
    const thick = o.thick ?? 0.24;
    const base = hipRoofGeo(eaveW, eaveD, rise, ridgeLen);
    base.translate(cx, eaveY, cz);
    this.add(matKey, base);
    const ang = Math.atan2(rise, D);
    const len = Math.hypot(rise, D);
    const step = o.ribStep ?? 0.36;
    const n = Math.max(2, Math.round(eaveW / step));
    for (const s of [1, -1]) {
      for (let i = 0; i <= n; i++) {
        const xr = -W + 0.2 + ((eaveW - 0.4) * i) / n;
        let t = 1;
        if (Math.abs(xr) > R) t = Math.max(0.08, (W - Math.abs(xr)) / (W - R));
        const l = len * t * 0.985;
        const rg = new THREE.BoxGeometry(0.085, 0.07, l);
        rg.rotateX(s * ang);
        const off = thick * 0.28 + 0.035;
        rg.translate(
          cx + xr,
          eaveY + Math.sin(ang) * (l / 2) + Math.cos(ang) * off,
          cz + s * (D - Math.cos(ang) * (l / 2) + Math.sin(ang) * off),
        );
        this.add(ribKey, rg);
      }
      this.bx('trimDark', cx, eaveY - 0.02, cz + s * (D + 0.01), eaveW + 0.05, 0.14, 0.12);
    }
    // hip ridges (four diagonals)
    const ridgeY = eaveY + rise + 0.05;
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      this.add(ribKey, beamGeo([cx + sx * R, ridgeY + 0.12, cz], [cx + sx * (W - 0.06), eaveY + 0.04, cz + sz * (D - 0.06)], 0.15, 0.13));
    }
    for (const sx of [1, -1]) this.bx('trimDark', cx + sx * (W + 0.01), eaveY - 0.02, cz, 0.12, 0.14, eaveD + 0.05);
    if (o.orn !== false) {
      this.bx(matKey, cx, eaveY + rise + 0.13, cz, ridgeLen + 0.5, 0.3, 0.42);
      for (const sx of [1, -1]) {
        this.bx(ribKey, cx + sx * (ridgeLen / 2 + 0.26), eaveY + rise + 0.26, cz, 0.34, 0.52, 0.44);
        this.bx(ribKey, cx + sx * (ridgeLen / 2 + 0.38), eaveY + rise + 0.52, cz, 0.12, 0.28, 0.3, 0, 0, sx * 0.45);
      }
    }
  }

  /* ---------------- assembly ---------------- */

  private build(): void {
    if (this.built) return;
    this.built = true;
    this.matNamako = toonMat('#ffffff', { map: this.tex.namakoPanel });
    this.matTile = toonMat('#ffffff', { map: this.tex.tilePanel });
    this.buildHero();
    this.buildMarket();
    this.buildShops();
    this.buildBackRow();
    this.buildShrine();
    this.buildTower();
    this.buildPoles();
    this.buildAlley();
    this.finalize();
  }

  /* ---------------- 1. hero: 海猫食堂 ---------------- */

  private buildHero(): void {
    const x0 = -9.2;
    const x1 = -1.6;
    const cx = -5.4;
    const zf = -10.5;
    const zc = -13.5;
    const T = this.tex;

    // core shell
    this.bx('plasterWarm', cx, 3.76, zc, 7.6, 5.52, 6.0);
    // stone plinth
    this.bx('stone', cx, 1.08, zf - 0.04, 7.72, 0.18, 0.16);

    // ---- 1F facade: timber posts, wainscot, beam ----
    this.bx('woodDark', cx, 1.24, zf - 0.03, 7.62, 0.46, 0.16);
    for (const px of [-9.05, -6.9, -3.9, -1.75]) {
      this.bx('woodDark', px, 2.56, zf - 0.02, 0.2, 3.1, 0.15);
    }
    this.bx('woodDark', cx, 3.99, zf - 0.01, 7.68, 0.2, 0.18);

    // big shop windows with warm painted interiors
    this.shopWindow(-8.88, -7.02, 1.6, 3.16, zf, T.interiorDiner, { vbar: 1, hbar: 1, frame: 'woodDark' });
    this.shopWindow(-3.78, -1.84, 1.6, 3.16, zf, T.interiorDiner, { vbar: 1, hbar: 1, frame: 'woodDark' });

    // wide sliding entrance (4 panes, warm interior behind)
    this.sign(T.interiorDiner, 'interior', 2.58, 1.5, cx, 1.85, zf + 0.03);
    this.frameRect(-6.78, -4.02, 1.02, 2.66, zf, 'woodDeep', 0.13, 0.11);
    for (const mx of [-6.09, -5.4, -4.71]) this.bx('woodDeep', mx, 1.86, zf + 0.065, 0.075, 1.5, 0.1);
    this.bx('woodDeep', cx, 1.17, zf + 0.075, 2.56, 0.26, 0.08);
    this.bx('woodDeep', cx, 2.56, zf + 0.07, 2.56, 0.1, 0.09);
    // threshold stone
    this.bx('stoneLight', cx, 1.045, -10.27, 3.05, 0.09, 0.46);

    // noren + bamboo pole
    this.noren(T.heroNoren, 4, 2.42, 0.9, cx, 2.72, -10.22);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.036, 0.036, 2.86, 8).rotateZ(Math.PI / 2).translate(cx, 2.77, -10.235));
    for (const bx0 of [-6.8, -4.0]) this.bx('trimDark', bx0, 2.8, -10.3, 0.05, 0.09, 0.2);

    // lower tiled eave (hisashi) across the whole shopfront
    {
      const drop = 0.42;
      const out = 1.3;
      const ang = Math.atan2(drop, out);
      const len = Math.hypot(drop, out);
      const top = 4.08;
      const g = new THREE.BoxGeometry(8.24, 0.15, len + 0.06);
      g.rotateX(ang);
      g.translate(cx, top - drop / 2, zf + out / 2);
      this.add('roofSlate', g);
      for (let i = 0; i <= 24; i++) {
        const x = x0 - 0.32 + 0.16 + ((8.24 - 0.32) * i) / 24;
        const rg = new THREE.BoxGeometry(0.075, 0.06, len * 0.97);
        rg.rotateX(ang);
        rg.translate(x, top - drop / 2 + 0.1 * Math.cos(ang), zf + out / 2 + 0.1 * Math.sin(ang));
        this.add('ribDark', rg);
      }
      this.bx('trimDark', cx, top - drop - 0.02, zf + out + 0.02, 8.3, 0.13, 0.11);
      // little support brackets under the eave
      for (const wx of [-8.9, -6.9, -3.9, -1.9]) {
        this.bx('woodDark', wx, 3.92, zf + 0.5, 0.11, 0.13, 1.0);
        this.add('woodDark', beamGeo([wx, 3.5, zf + 0.04], [wx, 3.9, zf + 0.86], 0.09, 0.09));
      }
    }

    // ---- 2F ----
    for (const px of [-9.08, -1.72]) this.bx('woodDark', px, 5.3, zf - 0.02, 0.2, 2.44, 0.13);
    this.bx('woodDark', cx, 6.34, zf - 0.03, 7.66, 0.18, 0.12);
    this.bx('woodDark', cx, 4.14, zf - 0.03, 7.66, 0.14, 0.1);

    this.addWindow(-8.45, -6.85, 5.14, 6.12, zf, 'warmA', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.addWindow(-4.15, -2.55, 5.14, 6.12, zf, 'warmB', { vbar: 1, hbar: 1, frame: 'trimWood' });
    // round marumado window with timber ring
    this.add('glassWarmC', new THREE.CircleGeometry(0.42, 20).translate(cx, 5.66, zf + 0.02));
    this.add('trimWood', new THREE.TorusGeometry(0.445, 0.075, 8, 22).translate(cx, 5.66, zf + 0.06));
    this.bx('trimWood', cx, 5.66, zf + 0.055, 0.84, 0.055, 0.06);
    this.bx('trimWood', cx, 5.66, zf + 0.055, 0.055, 0.84, 0.06);

    // big horizontal board + backing
    this.bx('trimDark', cx, 4.67, zf - 0.005, 4.54, 1.08, 0.1);
    this.sign(T.heroBoard, 'sign', 4.34, 0.965, cx, 4.67, zf + 0.055);
    // vertical board at the left edge of the 2F
    this.bx('trimWoodLight', -8.86, 5.32, zf - 0.005, 0.68, 2.34, 0.07);
    this.sign(T.heroVert, 'sign', 0.56, 2.2, -8.86, 5.32, zf + 0.04);

    // wall-mounted AC unit on 2F (right edge)
    this.bx('acWhite', -2.19, 5.56, zf + 0.16, 0.5, 0.42, 0.28);
    for (let i = 0; i < 3; i++) this.bx('acDark', -2.19, 5.46 + i * 0.085, zf + 0.305, 0.4, 0.03, 0.02);
    this.bx('metalDark', -2.19, 5.32, zf + 0.12, 0.56, 0.05, 0.24);

    // main roof
    this.gableRoof(cx, zc, 6.52, 9.05, 7.7, 1.95, 'roofSlate', 'ribDark', {
      gableMat: 'plasterWarm',
      gableHalf: 3.42,
      gableA: -9.16,
      gableB: -1.76,
      ribStep: 0.33,
    });
    // chimney on the roof
    this.bx('plasterGrey', -2.7, 8.28, -15.2, 0.5, 1.9, 0.5);
    this.bx('stoneDark', -2.7, 9.28, -15.2, 0.68, 0.12, 0.68);
    this.bx('stoneDark', -2.82, 9.42, -15.2, 0.18, 0.2, 0.18);
    this.bx('stoneDark', -2.58, 9.42, -15.2, 0.18, 0.2, 0.18);

    // door-side details: paper lanterns, hanging rods, glow
    for (const lx of [-6.96, -3.84]) {
      this.lantern('red', lx, 2.96, -10.07, 1.06, 1);
      this.bx('trimDark', lx, 3.66, -10.07, 0.028, 0.76, 0.028);
    }
    this.addGlow(-7.95, 2.35, -10.22, 3.4, '#ffb060', 0.2, 0.82);
    this.addGlow(-2.82, 2.35, -10.22, 3.4, '#ffb060', 0.2, 0.82);
    this.addGlow(cx, 1.95, -10.08, 3.2, '#ffb060', 0.16, 0.82);
    this.wallLamp(-9.02, 3.62, zf, 0.9);
    this.wallLamp(-1.78, 3.62, zf, 0.9);

    // open sign stuck inside the right shop window
    this.sign(T.openSign, 'sign', 0.62, 0.26, -3.3, 2.05, zf + 0.052);

    // bench under the left window
    this.bx('woodLight', -8.22, 1.47, -10.3, 1.26, 0.08, 0.4);
    for (const lx of [-8.76, -7.68]) this.bx('woodDark', lx, 1.25, -10.28, 0.08, 0.42, 0.34);
    for (const ly of [1.7, 1.9]) this.bx('woodLight', -8.22, ly, -10.455, 1.26, 0.1, 0.05);
    for (const lx of [-8.82, -7.62]) this.bx('woodDark', lx, 1.74, -10.455, 0.07, 0.58, 0.06);
    this.bx('clothRed', -8.1, 1.56, -10.27, 0.46, 0.07, 0.3);
    this.add('terracotta', new THREE.CylinderGeometry(0.12, 0.095, 0.2, 8).translate(-8.56, 1.61, -10.3));
    this.add('leaf', new THREE.IcosahedronGeometry(0.11, 0).translate(-8.56, 1.76, -10.3));

    // A-frame menu board by the door
    this.bx('trimDark', -6.96, 1.36, -10.32, 0.56, 0.72, 0.05, -0.15);
    this.sign(T.heroMenu, 'sign', 0.5, 0.64, -6.96, 1.36, -10.285, { rx: -0.15 });
    this.bx('trimDark', -6.96, 1.2, -10.16, 0.5, 0.05, 0.28);

    // potted plants
    this.pot(-9.03, 1.0, -10.34, 1.0, 'pink');
    this.pot(-1.93, 1.0, -10.34, 1.08, 'yellow');
    this.pot(-3.95, 1.0, -10.36, 0.82, 'red');

    // downpipe
    this.add('metalDark', new THREE.CylinderGeometry(0.05, 0.05, 5.45, 6).translate(-1.62, 3.72, -10.43));
    this.bx('metalDark', -1.62, 6.44, -10.43, 0.16, 0.1, 0.14);

    void x0;
    void x1;
  }

  /* ---------------- 2. fish market: 魚市場 ---------------- */

  private fish(x: number, y: number, z: number, len: number, key: string, ry = 0, tilt = 0): void {
    const body = new THREE.SphereGeometry(1, 8, 6);
    body.scale(len * 0.42, len * 0.17, len * 0.125);
    body.rotateZ(tilt);
    body.rotateY(ry);
    body.translate(x, y, z);
    this.add(key, body);
    const tail = new THREE.ConeGeometry(len * 0.17, len * 0.27, 4);
    tail.scale(1, 1, 0.28);
    tail.rotateZ(Math.PI / 2);
    tail.translate(-len * 0.45, 0, 0);
    tail.rotateZ(tilt);
    tail.rotateY(ry);
    tail.translate(x, y, z);
    this.add(key, tail);
  }

  private buildMarket(): void {
    const x0 = 0.3;
    const x1 = 8.6;
    const cx = 4.45;
    const zf = -10.3;
    const zc = -12.9;
    const T = this.tex;

    // floor + back / side walls
    this.bx('stoneLight', cx, 1.035, zc, 8.3, 0.07, 5.2);
    this.bx('woodDark', cx, 2.4, -15.44, 8.3, 2.8, 0.14);
    this.bx('tealDeep', cx, 2.62, -15.36, 7.8, 2.3, 0.06);
    this.bx('trimWhite', cx, 1.34, -15.35, 7.8, 0.56, 0.07);
    this.bx('wood', x0 + 0.07, 2.4, zc, 0.14, 2.8, 5.2);
    this.bx('wood', x1 - 0.07, 2.4, zc, 0.14, 2.8, 5.2);
    // corner posts + front posts
    for (const px of [0.42, 2.98, 5.92, 8.48]) {
      this.bx('woodDark', px, 2.48, -10.4, 0.2, 3.06, 0.2);
    }
    this.bx('woodDark', cx, 3.95, -10.32, 8.5, 0.24, 0.22);
    // top plate beams along the sides
    this.bx('woodDark', 0.42, 3.94, zc, 0.22, 0.22, 5.1);
    this.bx('woodDark', 8.48, 3.94, zc, 0.22, 0.22, 5.1);

    // roof
    this.gableRoof(cx, zc, 4.06, 9.3, 6.9, 1.9, 'roofIndigo', 'ribDark', {
      gableMat: 'plasterWarm',
      gableHalf: 2.62,
      gableA: 0.5,
      gableB: 8.4,
      ribStep: 0.34,
    });

    // blue / white striped awning with scalloped valance
    {
      const stripes = 12;
      const sw = 8.4 / stripes;
      const drop = 0.66;
      const out = 0.96;
      const ang = Math.atan2(drop, out);
      const len = Math.hypot(drop, out);
      const topY = 3.82;
      const topZ = -10.3;
      for (let i = 0; i < stripes; i++) {
        const sx = 0.25 + sw * (i + 0.5);
        const key = i % 2 === 0 ? 'awnBlue' : 'awnCream';
        const g = new THREE.BoxGeometry(sw + 0.01, 0.035, len + 0.02);
        g.rotateX(ang);
        g.translate(sx, topY - drop / 2, topZ + out / 2);
        this.add(key, g);
        // hanging valance strip
        this.bx(key, sx, topY - drop - 0.14, topZ + out - 0.01, sw + 0.01, 0.3, 0.035);
      }
      // awning edge rod + support rods
      this.add('metalDark', new THREE.CylinderGeometry(0.025, 0.025, 8.5, 6).rotateZ(Math.PI / 2).translate(cx, topY - drop + 0.01, topZ + out));
      this.add('trimWood', beamGeo([0.44, 3.86, -10.34], [0.44, topY - drop + 0.02, topZ + out - 0.04], 0.055, 0.055));
      this.add('trimWood', beamGeo([8.46, 3.86, -10.34], [8.46, topY - drop + 0.02, topZ + out - 0.04], 0.055, 0.055));
    }

    // big 魚市場 sign above the awning, standing on the roof edge
    this.bx('trimDark', cx, 4.7, -9.87, 3.86, 1.08, 0.08);
    this.sign(T.ichibaBoard, 'sign', 3.66, 0.92, cx, 4.7, -9.82);
    for (const sx of [2.9, 6.0]) this.bx('trimDark', sx, 4.3, -9.86, 0.08, 0.5, 0.08);

    // vertical banners at the roof edges
    for (const [bx0, zz] of [[-0.02, -9.62], [8.93, -9.62]] as [number, number][]) {
      this.add('trimWood', new THREE.CylinderGeometry(0.035, 0.03, 2.5, 6).translate(bx0, 4.4, zz));
      this.banner(T.ichibaBanner, 0.5, 1.5, bx0 + 0.28, 5.3, zz, { amp: 0.08, phase: bx0 });
    }

    // ---- counter ----
    this.bx('woodDark', cx, 1.47, -10.67, 7.7, 0.94, 0.68);
    this.texPlane('tile', 7.6, 0.8, cx, 1.44, -10.326);
    this.bx('trimDark', cx, 1.04, -10.31, 7.7, 0.1, 0.07);
    this.bx('woodLight', cx, 1.955, -10.67, 7.94, 0.09, 0.86);
    this.bx('trimWoodLight', cx, 1.9, -10.25, 7.94, 0.07, 0.06);

    // ice trays + fish on the counter
    const trayX = [2.06, 2.93, 3.8, 5.16, 6.03, 6.9];
    const trayFish: string[][] = [
      ['fishPink', 'fishRed', 'fishPink'],
      ['fishBlue', 'fishSilver', 'fishBlue'],
      ['fishSilver', 'fishPink', 'fishRed'],
      ['fishRed', 'fishPink', 'fishSilver'],
      [],
      ['fishPink', 'fishBlue', 'fishRed'],
    ];
    trayX.forEach((tx, i) => {
      this.bx('ice', tx, 2.045, -10.7, 0.84, 0.08, 0.56);
      this.bx('trimWhite', tx, 2.09, -10.99, 0.88, 0.07, 0.045);
      this.bx('trimWhite', tx, 2.09, -10.41, 0.88, 0.07, 0.045);
      this.bx('trimWhite', tx - 0.43, 2.09, -10.7, 0.045, 0.07, 0.6);
      this.bx('trimWhite', tx + 0.43, 2.09, -10.7, 0.045, 0.07, 0.6);
      const r = this.rng;
      if (i === 4) {
        // big tuna with a pink fillet beside it
        this.fish(tx - 0.04, 2.2, -10.76, 0.84, 'fishDark', 0.16, 0);
        this.fish(tx + 0.06, 2.17, -10.5, 0.42, 'fishPink', -0.42, 0);
        this.fish(tx - 0.28, 2.16, -10.48, 0.3, 'fishRed', 0.3, 0);
      } else {
        const ks = trayFish[i];
        for (let j = 0; j < ks.length; j++) {
          this.fish(
            tx + (r() - 0.5) * 0.22,
            2.155 + (j === 1 ? 0.055 : 0),
            -10.85 + j * 0.155 + (r() - 0.5) * 0.04,
            0.42 + r() * 0.1,
            ks[j],
            (r() - 0.5) * 0.45,
            (r() - 0.5) * 0.14,
          );
        }
      }
    });

    // glass tanks with live fish at both counter ends
    for (const tx of [1.16, 7.86]) {
      this.bx('tankWater', tx, 2.26, -10.68, 0.72, 0.5, 0.46);
      this.bx('metalDark', tx, 2.53, -10.68, 0.8, 0.07, 0.54);
      this.bx('metalDark', tx, 2.0, -10.68, 0.8, 0.06, 0.54);
      for (const sx of [-0.38, 0.38]) this.bx('metalDark', tx + sx, 2.26, -10.68, 0.055, 0.52, 0.52);
      this.bx('tankDark', tx, 2.02, -10.68, 0.7, 0.16, 0.44);
      this.fish(tx - 0.08, 2.28, -10.43, 0.28, 'fishDark', 0.3, 0);
      this.fish(tx + 0.12, 2.31, -10.425, 0.24, 'fishRed', -0.5, 0);
      this.fish(tx + 0.02, 2.19, -10.428, 0.2, 'fishPink', 0.15, 0);
      this.bx('trimDark', tx, 2.9, -10.68, 0.03, 0.5, 0.03);
    }

    // hanging price cards under the awning
    this.sign(T.priceStrip, 'sign', 1.74, 0.43, 4.5, 2.64, -10.2);
    for (const hx of [3.85, 5.15]) this.bx('trimDark', hx, 2.94, -10.2, 0.022, 0.4, 0.022);
    this.sign(T.fishSign, 'sign', 0.84, 0.42, 0.94, 2.72, -10.22);
    this.bx('trimDark', 0.94, 3.05, -10.22, 0.022, 0.34, 0.022);

    // paper lanterns (白) hanging along the front beam
    for (const lx of [1.35, 4.45, 7.55]) {
      this.lantern('white', lx, 3.0, -10.12, 0.88, 0.8);
      this.bx('trimDark', lx, 3.5, -10.12, 0.026, 0.56, 0.026);
    }

    // warm bulbs inside the hall + glows
    for (const bx0 of [2.2, 4.45, 6.7]) {
      this.bx('trimDark', bx0, 3.62, -13.6, 0.02, 0.5, 0.02);
      this.add('bulb', new THREE.IcosahedronGeometry(0.1, 1).translate(bx0, 3.34, -13.6));
      this.addGlow(bx0, 3.32, -13.4, 2.4, '#ffcf80', 0.4, 0.75);
    }
    this.addGlow(1.18, 2.3, -10.4, 2.0, '#7fd4e0', 0.14, 0.8);
    this.addGlow(7.84, 2.3, -10.4, 2.0, '#7fd4e0', 0.14, 0.8);

    // back-wall shelves with crates, bottles, boxes and the 鮮魚 board
    this.bx('trimWoodLight', cx, 2.66, -15.26, 7.5, 0.08, 0.3);
    this.bx('trimWoodLight', cx, 3.3, -15.26, 7.5, 0.08, 0.3);
    this.sign(T.fishSign, 'sign', 1.72, 0.86, cx, 3.75, -15.12);
    {
      const r = this.rng;
      for (let i = 0; i < 8; i++) {
        const bx0 = 1.15 + i * 0.86;
        const bw = 0.5 + r() * 0.18;
        const bh = 0.28 + r() * 0.14;
        const key = ['crateBlue', 'crateCream', 'crateBlue', 'crateCream'][i % 4];
        this.bx(key, bx0, 2.72 + bh / 2, -15.24, bw, bh, 0.28);
      }
      for (let i = 0; i < 9; i++) {
        const bx0 = 1.2 + i * 0.74;
        const key = i % 3 === 0 ? 'teal' : i % 3 === 1 ? 'crateCream' : 'woodLight';
        this.bx(key, bx0, 3.52, -15.24, 0.36, 0.36, 0.26);
      }
      // hanging dried fish line across the hall
      for (let i = 0; i < 5; i++) {
        const fx = 1.6 + i * 0.7;
        this.bx('trimDark', fx, 3.84, -12.2, 0.018, 0.26, 0.018);
        this.fish(fx, 3.66, -12.2, 0.3, i % 2 ? 'fishSilver' : 'fishBlue', 0.15, 0.1);
      }
    }

    // crates + cooler box at the counter ends
    this.bx('crateBlue', 0.56, 1.18, -10.62, 0.5, 0.34, 0.55);
    this.bx('crateBlue', 0.56, 1.52, -10.66, 0.48, 0.32, 0.5);
    this.bx('crateCream', 8.34, 1.2, -10.68, 0.46, 0.38, 0.5);
    this.bx('trimWhite', 8.34, 1.42, -10.68, 0.5, 0.06, 0.54);
    // maneki-neko on the counter
    this.add('trimWhite', new THREE.SphereGeometry(0.085, 8, 6).translate(4.53, 2.09, -10.48));
    this.add('trimWhite', new THREE.SphereGeometry(0.075, 8, 6).translate(4.53, 2.21, -10.46));
    this.add('trimWhite', new THREE.ConeGeometry(0.03, 0.07, 4).translate(4.49, 2.285, -10.46));
    this.add('trimWhite', new THREE.ConeGeometry(0.03, 0.07, 4).translate(4.57, 2.285, -10.46));
    this.bx('clothRed', 4.53, 2.14, -10.48, 0.14, 0.03, 0.14);
    this.add('gold', new THREE.SphereGeometry(0.028, 6, 5).translate(4.53, 2.2, -10.38));

    // hanging bulbs under the awning
    this.addGlow(cx, 2.6, -10.45, 3.8, '#ffbf70', 0.16, 0.85);
    this.add('bulb', new THREE.IcosahedronGeometry(0.06, 1).translate(cx, 3.05, -10.22));
  }

  /** Small tiled eave projecting from a facade at zf (toward +Z). */
  private eave(cx: number, zf: number, topY: number, width: number, out: number, drop: number, mat: string, rib: string): void {
    const ang = Math.atan2(drop, out);
    const len = Math.hypot(drop, out);
    const g = new THREE.BoxGeometry(width, 0.12, len + 0.05);
    g.rotateX(ang);
    g.translate(cx, topY - drop / 2, zf + out / 2);
    this.add(mat, g);
    const n = Math.max(4, Math.round(width / 0.31));
    for (let i = 0; i <= n; i++) {
      const x = cx - width / 2 + 0.12 + ((width - 0.24) * i) / n;
      const rg = new THREE.BoxGeometry(0.07, 0.055, len * 0.97);
      rg.rotateX(ang);
      rg.translate(x, topY - drop / 2 + 0.085 * Math.cos(ang), zf + out / 2 + 0.085 * Math.sin(ang));
      this.add(rib, rg);
    }
    this.bx('trimDark', cx, topY - drop - 0.015, zf + out + 0.02, width + 0.06, 0.1, 0.09);
  }

  /* ---------------- 3. front-row shops ---------------- */

  private buildShops(): void {
    this.buildKou();
    this.buildSake();
    this.buildMiyage();
    this.buildInn();
    this.buildCafe();
    this.buildAmimoto();
    this.buildKaisendon();
    this.buildKura();
  }

  /** 港商店 — general store, gable facing the street. x -20.0..-16.4 */
  private buildKou(): void {
    const x0 = -20.0;
    const x1 = -16.4;
    const cx = -18.2;
    const zf = -11.1;
    const zb = -16.8;
    const zc = -13.95;
    const T = this.tex;

    this.bx('plaster', cx, 3.7, zc, 3.6, 5.4, 5.7);
    this.bx('stone', cx, 1.08, zf - 0.03, 3.68, 0.18, 0.14);

    // 1F shopfront
    this.shopWindow(-19.82, -18.32, 1.58, 3.08, zf, T.interiorCafe, { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.sign(T.interiorCafe, 'interior', 1.04, 1.42, -17.4, 1.82, zf + 0.03);
    this.frameRect(-18.02, -16.78, 1.02, 2.62, zf, 'woodDark', 0.11, 0.1);
    this.bx('woodDark', -17.4, 1.83, zf + 0.07, 0.07, 1.46, 0.09);
    this.bx('woodDark', -17.4, 1.16, zf + 0.07, 1.06, 0.22, 0.07);
    this.bx('stoneLight', -17.4, 1.04, -10.9, 1.3, 0.08, 0.36);
    this.noren(T.kouNoren, 3, 1.44, 0.8, -17.4, 2.68, -10.79);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.034, 0.034, 1.66, 8).rotateZ(Math.PI / 2).translate(-17.4, 2.73, -10.8));
    // board
    this.bx('trimDark', cx, 3.5, zf + 0.005, 2.52, 0.82, 0.07);
    this.sign(T.kouBoard, 'sign', 2.4, 0.72, cx, 3.5, zf + 0.075);
    // striped green awning over the window
    for (let i = 0; i < 6; i++) {
      const sx = -19.9 + 0.27 * (i + 0.5);
      const key = i % 2 === 0 ? 'awnGreen' : 'awnCream';
      const a = Math.atan2(0.27, 0.68);
      const g = new THREE.BoxGeometry(0.29, 0.03, 0.74);
      g.rotateX(a);
      g.translate(sx, 3.22 - 0.135, zf + 0.34);
      this.add(key, g);
      this.bx(key, sx, 3.22 - 0.27 - 0.11, zf + 0.67, 0.29, 0.24, 0.03);
    }

    // 2F
    this.bx('woodDark', cx, 4.02, zf - 0.02, 3.64, 0.22, 0.12);
    this.bx('woodDark', cx, 6.38, zf - 0.02, 3.64, 0.16, 0.1);
    for (const px of [-19.93, -16.47]) this.bx('woodDark', px, 5.22, zf - 0.02, 0.16, 2.34, 0.12);
    this.addWindow(-19.55, -18.35, 5.0, 6.0, zf, 'warmA', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.addWindow(-18.05, -16.85, 5.0, 6.0, zf, 'dark', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.add('glassWarmB', new THREE.CircleGeometry(0.24, 16).translate(cx, 7.04, zf + 0.02));
    this.add('trimWood', new THREE.TorusGeometry(0.26, 0.06, 8, 18).translate(cx, 7.04, zf + 0.06));
    // laundry line under the 2F windows
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.028, 0.028, 2.9, 6).rotateZ(Math.PI / 2).translate(cx, 4.63, -10.86));
    for (const px of [-19.7, -16.7]) this.bx('trimDark', px, 4.63, -10.9, 0.05, 0.05, 0.25);
    this.bx('clothCream', -19.1, 4.34, -10.86, 0.44, 0.56, 0.03);
    this.bx('clothRed', -18.55, 4.36, -10.86, 0.4, 0.52, 0.03);
    this.bx('clothIndigo', -18.04, 4.33, -10.86, 0.46, 0.58, 0.03);

    this.gableRoof(cx, zc, 6.4, 4.75, 6.9, 1.85, 'roofIndigo', 'ribDark', {
      orient: 'z',
      gableMat: 'plaster',
      gableHalf: 1.76,
      gableA: zb,
      gableB: zf,
      ribStep: 0.33,
    });
    // 1F side posts
    for (const px of [-19.94, -16.46]) this.bx('woodDark', px, 2.5, zf + 0.03, 0.14, 3.0, 0.1);
    this.bx('woodDark', cx, 3.93, zf + 0.03, 3.62, 0.14, 0.12);

    // details
    this.pot(-19.86, 1.0, -10.88, 0.9, 'pink');
    this.bx('crateCream', -16.64, 1.21, -10.84, 0.46, 0.4, 0.46);
    this.bx('crateBlue', -16.64, 1.55, -10.85, 0.42, 0.3, 0.42);
    this.wallLamp(-16.66, 3.24, zf, 0.85);
    this.add('metalDark', new THREE.CylinderGeometry(0.05, 0.05, 5.4, 6).translate(-19.94, 3.72, -11.03));
    void x0;
    void x1;
  }

  /** 酒 — low traditional sake shop with barrels. x -16.1..-13.5 */
  private buildSake(): void {
    const cx = -14.8;
    const zf = -10.95;
    const zc = -13.575;
    const T = this.tex;

    this.bx('plasterWarm', cx, 2.52, zc, 2.6, 3.04, 5.25);
    this.bx('wood', cx, 2.02, zf - 0.02, 2.58, 2.02, 0.14);
    this.bx('stone', cx, 1.08, zf - 0.02, 2.68, 0.18, 0.13);
    // vertical battens either side of the openings
    for (const px of [-16.0, -15.93, -14.55, -14.46]) this.bx('woodDark', px, 2.02, zf + 0.075, 0.06, 2.0, 0.04);

    // sliding timber door with a warm lattice pane
    this.bx('woodDeep', -15.25, 1.82, zf + 0.04, 1.0, 1.54, 0.08);
    this.frameRect(-15.8, -14.7, 1.02, 2.6, zf + 0.02, 'trimDark', 0.11, 0.1);
    this.pl('glassWarmC', -15.25, 2.06, zf + 0.09, 0.6, 0.62);
    for (const px of [-15.45, -15.25, -15.05]) this.bx('trimDark', px, 2.06, zf + 0.1, 0.04, 0.62, 0.035);
    for (const py of [1.86, 2.26]) this.bx('trimDark', -15.25, py, zf + 0.1, 0.6, 0.04, 0.035);
    this.bx('trimDark', -15.25, 1.3, zf + 0.1, 0.95, 0.12, 0.035);
    this.addWindow(-14.34, -13.62, 1.6, 2.56, zf, 'warmB', { vbar: 2, hbar: 2, frame: 'trimDark' });

    const norenTex = makeNoren(['酒', '酒', '酒'], '#1f3550');
    this.noren(norenTex, 3, 1.3, 0.68, -15.25, 2.62, zf + 0.29);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.032, 0.032, 1.52, 8).rotateZ(Math.PI / 2).translate(-15.25, 2.67, -10.67));

    // big 酒 board
    this.bx('trimWoodLight', -14.85, 3.5, zf + 0.03, 1.12, 1.12, 0.08);
    this.sign(T.sakeBoard, 'sign', 1.02, 1.02, -14.85, 3.5, zf + 0.085);

    this.gableRoof(cx, zc, 4.02, 3.3, 6.2, 1.7, 'roofBrown', 'ribBrown', {
      gableMat: 'plasterWarm',
      gableHalf: 2.42,
      gableA: -16.1,
      gableB: -13.5,
      ribStep: 0.34,
    });

    // sake barrels (菰樽) by the door
    const barrel = (bx0: number, by: number, bz: number, r: number, h: number): void => {
      this.add('woodLight', new THREE.CylinderGeometry(r * 0.92, r * 0.94, h, 12).translate(bx0, by, bz));
      this.add('trimWhite', new THREE.CylinderGeometry(r * 0.96, r * 0.96, h * 0.42, 12).translate(bx0, by, bz));
      this.bx('clothRed', bx0 + r * 0.62, by, bz + r * 0.78, r * 0.8, h * 0.3, 0.03);
      this.add('trimDark', new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.05, 12).translate(bx0, by + h / 2, bz));
    };
    barrel(-15.92, 1.3, -10.65, 0.29, 0.58);
    barrel(-13.75, 1.26, -10.62, 0.25, 0.5);

    this.lantern('red', -14.6, 2.88, -10.66, 0.82, 0.9);
    this.bx('trimDark', -14.6, 3.5, -10.66, 0.024, 0.62, 0.024);
    this.wallLamp(-13.68, 3.1, zf, 0.8);
    this.bx('crateCream', -14.55, 1.18, -10.68, 0.4, 0.34, 0.4);
    this.addGlow(-15.25, 2.1, -10.6, 2.6, '#ffb060', 0.16, 0.82);
  }

  /** 土産 — narrow 2-storey souvenir shop with teal hip roof. x -13.2..-10.7 */
  private buildMiyage(): void {
    const cx = -11.95;
    const zf = -10.7;
    const zc = -13.8;
    const T = this.tex;

    this.bx('plasterWhite', cx, 3.6, zc, 2.5, 5.2, 6.2);
    this.bx('stone', cx, 1.07, zf - 0.03, 2.62, 0.16, 0.14);
    this.bx('tealDeep', cx, 1.22, zf + 0.045, 2.5, 0.42, 0.09);

    this.shopWindow(-13.08, -12.14, 1.56, 2.9, zf, T.interiorCafe, { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.sign(T.interiorCafe, 'interior', 0.84, 1.4, -11.44, 1.8, zf + 0.03);
    this.frameRect(-11.94, -10.94, 1.02, 2.58, zf, 'woodDark', 0.11, 0.1);
    this.bx('woodDark', -11.44, 1.82, zf + 0.07, 0.07, 1.44, 0.09);
    this.bx('woodDark', -11.44, 1.16, zf + 0.07, 0.9, 0.22, 0.07);
    this.bx('stoneLight', -11.44, 1.04, -10.5, 1.1, 0.08, 0.36);

    const norenTex = makeNoren(['土', '産'], '#2e7f86', '#f7f2e6');
    this.noren(norenTex, 2, 1.12, 0.72, -11.44, 2.62, zf + 0.3);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.032, 0.032, 1.3, 8).rotateZ(Math.PI / 2).translate(-11.44, 2.67, -10.4 + 0.01));

    this.bx('trimDark', cx, 3.42, zf + 0.005, 2.28, 0.74, 0.07);
    this.sign(T.miyageBoard, 'sign', 2.16, 0.65, cx, 3.42, zf + 0.075);

    // red / cream striped awning over the window
    {
      const a = Math.atan2(0.24, 0.6);
      for (let i = 0; i < 5; i++) {
        const sx = -13.16 + 0.24 * (i + 0.5);
        const key = i % 2 === 0 ? 'awnRed' : 'awnCream';
        const g = new THREE.BoxGeometry(0.26, 0.03, 0.66);
        g.rotateX(a);
        g.translate(sx, 2.98 - 0.12, zf + 0.3);
        this.add(key, g);
        this.bx(key, sx, 2.98 - 0.24 - 0.1, zf + 0.6, 0.26, 0.22, 0.03);
      }
    }

    // 2F window + flower box
    this.addWindow(-12.95, -11.45, 4.5, 5.6, zf, 'warmB', { vbar: 2, hbar: 1, frame: 'trimWood' });
    this.bx('trimWood', -12.2, 4.36, zf + 0.2, 1.56, 0.11, 0.34);
    for (let i = 0; i < 7; i++) {
      const fx = -12.86 + i * 0.22;
      this.add(i % 2 ? 'flowerPink' : 'flowerWhite', new THREE.IcosahedronGeometry(0.055, 0).translate(fx, 4.5 + (i % 3) * 0.02, zf + 0.24));
      this.add('leaf', new THREE.IcosahedronGeometry(0.075, 0).translate(fx + 0.05, 4.46, zf + 0.21));
    }
    // little display shelf in front of the window
    for (const sx of [-12.98, -12.4]) this.bx('trimWood', sx, 1.36, -10.54, 0.05, 0.72, 0.26);
    this.bx('woodLight', -12.69, 1.7, -10.54, 0.66, 0.06, 0.28);
    this.bx('woodLight', -12.69, 1.28, -10.54, 0.66, 0.06, 0.28);
    for (let i = 0; i < 4; i++) {
      const key = ['flowerRed', 'gold', 'teal', 'flowerPink'][i];
      this.bx(key, -12.94 + i * 0.16, 1.83, -10.54, 0.11, 0.16, 0.12);
    }
    this.bx('crateCream', -12.56, 1.39, -10.54, 0.2, 0.16, 0.14);

    this.hipRoof(cx, zc, 6.18, 3.3, 6.9, 1.35, 1.3, 'roofTeal', 'ribTeal', { ribStep: 0.34 });
    this.bx('woodDark', cx, 6.2, zf - 0.02, 2.54, 0.18, 0.1);
    this.bx('woodDark', cx, 4.02, zf - 0.02, 2.54, 0.14, 0.09);

    this.pot(-13.1, 1.0, -10.56, 0.82, 'pink');
    this.pot(-10.92, 1.0, -10.54, 0.88, 'white');
    this.wallLamp(-10.86, 3.2, zf, 0.85);
    this.add('metalDark', new THREE.CylinderGeometry(0.045, 0.045, 5.2, 6).translate(-13.12, 3.6, -10.66));
  }

  /** 民宿 潮風 — inn with balcony, laundry and shoji-like windows. x 9.8..15.4 */
  private buildInn(): void {
    const cx = 12.6;
    const zf = -11.0;
    const zc = -14.1;
    const T = this.tex;
    const innBoard = makeLightBoard('民宿 潮風', { bg: '#f4ecd9', fg: '#1f3550', size: 108, borderColor: '#1f3550', sealCh: '宿' });

    this.bx('plasterWhite', cx, 3.7, zc, 5.6, 5.4, 6.2);
    this.bx('stone', cx, 1.08, zf - 0.03, 5.68, 0.18, 0.14);
    this.bx('wood', cx, 1.29, zf + 0.035, 5.6, 0.42, 0.09);

    this.sign(T.interiorDiner, 'interior', 1.18, 1.46, 11.6, 1.83, zf + 0.03);
    this.frameRect(10.95, 12.25, 1.02, 2.62, zf, 'woodDark', 0.12, 0.1);
    this.bx('woodDark', 11.6, 1.84, zf + 0.07, 0.08, 1.46, 0.09);
    this.bx('woodDark', 11.6, 1.16, zf + 0.07, 1.18, 0.22, 0.07);
    this.bx('stoneLight', 11.6, 1.04, -10.8, 1.5, 0.08, 0.4);
    this.noren(T.innNoren, 2, 1.5, 0.85, 11.6, 2.66, -10.69);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.034, 0.034, 1.74, 8).rotateZ(Math.PI / 2).translate(11.6, 2.71, -10.7));

    this.addWindow(13.05, 14.65, 1.6, 3.08, zf, 'warmA', { vbar: 3, hbar: 2, frame: 'trimWood' });
    this.addWindow(10.05, 10.68, 1.66, 2.9, zf, 'warmC', { vbar: 1, hbar: 1, frame: 'trimWood' });

    this.bx('trimDark', 12.55, 3.42, zf + 0.02, 2.84, 0.76, 0.06);
    this.sign(innBoard, 'sign', 2.7, 0.66, 12.55, 3.42, zf + 0.075);

    // vertical 民宿 潮風 sign at the right edge
    this.bx('trimWoodLight', 15.04, 5.16, zf + 0.01, 0.68, 2.4, 0.07);
    this.sign(T.innVert, 'sign', 0.58, 2.3, 15.04, 5.16, zf + 0.065);

    // 2F windows
    this.addWindow(10.95, 12.15, 5.22, 6.15, zf, 'warmA', { vbar: 2, hbar: 1, frame: 'trimWood' });
    this.addWindow(12.55, 13.15, 5.22, 6.15, zf, 'dark', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.addWindow(13.55, 14.55, 5.22, 6.15, zf, 'warmB', { vbar: 2, hbar: 1, frame: 'trimWood' });

    // balcony
    this.bx('wood', 12.5, 4.37, -10.72, 3.7, 0.1, 0.62);
    this.bx('woodLight', 12.5, 5.08, -10.43, 3.8, 0.08, 0.09);
    for (let i = 0; i < 9; i++) this.bx('woodLight', 10.74 + i * 0.44, 4.76, -10.43, 0.045, 0.62, 0.045);
    for (const px of [10.62, 14.38]) {
      this.bx('woodDark', px, 4.72, -10.43, 0.09, 0.74, 0.09);
      this.bx('woodLight', px, 5.08, -10.72, 0.07, 0.08, 0.62);
    }
    this.add('woodDark', beamGeo([10.78, 3.6, zf + 0.02], [10.78, 4.32, -10.45], 0.075, 0.075));
    this.add('woodDark', beamGeo([14.22, 3.6, zf + 0.02], [14.22, 4.32, -10.45], 0.075, 0.075));
    // laundry over the railing
    this.bx('clothCream', 11.25, 4.86, -10.4, 0.44, 0.5, 0.045);
    this.bx('clothRed', 12.42, 4.88, -10.4, 0.38, 0.44, 0.045);
    this.bx('clothCream', 13.58, 4.86, -10.4, 0.46, 0.5, 0.045);
    this.bx('clothIndigo', 14.02, 4.9, -10.4, 0.3, 0.4, 0.045);
    this.pot(10.82, 4.43, -10.6, 0.62, 'pink');
    this.pot(14.22, 4.43, -10.62, 0.58);

    this.gableRoof(cx, zc, 6.4, 6.55, 7.7, 1.78, 'roofRed', 'ribRed', {
      gableMat: 'plasterWhite',
      gableHalf: 3.3,
      gableA: 9.86,
      gableB: 15.34,
      ribStep: 0.33,
    });
    this.bx('stone', 13.65, 8.02, -15.3, 0.46, 1.5, 0.46);
    this.bx('trimDark', 13.65, 8.82, -15.3, 0.62, 0.12, 0.62);

    this.pot(12.65, 1.0, -10.78, 0.88, 'white');
    this.pot(14.86, 1.0, -10.78, 0.88, 'pink');
    this.wallLamp(10.82, 3.24, zf, 0.9);
    this.wallLamp(14.8, 3.24, zf, 0.8);
    this.add('metalDark', new THREE.CylinderGeometry(0.05, 0.05, 5.4, 6).translate(15.36, 3.72, zf - 0.05));
    this.addGlow(11.6, 2.2, -10.62, 2.8, '#ffb060', 0.16, 0.82);
    this.addGlow(13.85, 2.35, -10.72, 2.2, '#ffb060', 0.1, 0.82);
  }

  /** 喫茶 灯 — cosy cafe with green hip roof. x 15.85..20.05 */
  private buildCafe(): void {
    const cx = 17.95;
    const zf = -10.7;
    const zc = -13.65;
    const T = this.tex;

    this.bx('plasterWarm', cx, 2.42, zc, 4.2, 2.86, 5.9);
    this.bx('plaster', cx, 5.0, zc, 4.2, 2.3, 5.9);
    this.bx('stone', cx, 1.07, zf - 0.03, 4.28, 0.16, 0.14);
    this.bx('woodDark', cx, 1.2, zf + 0.03, 4.2, 0.38, 0.09);

    this.shopWindow(16.42, 18.2, 1.55, 3.05, zf, T.interiorCafe, { vbar: 1, hbar: 1, frame: 'woodDark' });
    this.sign(T.interiorCafe, 'interior', 0.82, 1.44, 19.025, 1.82, zf + 0.03);
    this.frameRect(18.55, 19.5, 1.02, 2.6, zf, 'woodDark', 0.11, 0.1);
    this.bx('woodDark', 19.025, 1.84, zf + 0.07, 0.07, 1.44, 0.09);
    this.bx('woodDark', 19.025, 1.16, zf + 0.07, 0.84, 0.22, 0.07);
    this.bx('stoneLight', 19.025, 1.04, -10.48, 1.1, 0.08, 0.36);

    // green / cream striped awning over the big window
    {
      const a = Math.atan2(0.3, 0.72);
      for (let i = 0; i < 8; i++) {
        const sx = 16.17 + 0.29 * (i + 0.5);
        const key = i % 2 === 0 ? 'awnGreen' : 'awnCream';
        const g = new THREE.BoxGeometry(0.3, 0.03, 0.78);
        g.rotateX(a);
        g.translate(sx, 3.07 - 0.15, zf + 0.36);
        this.add(key, g);
        this.bx(key, sx, 3.07 - 0.3 - 0.11, zf + 0.71, 0.3, 0.24, 0.03);
      }
    }
    this.bx('trimDark', cx, 3.54, zf + 0.02, 2.3, 0.82, 0.07);
    this.sign(T.cafeBoard, 'sign', 2.2, 0.733, cx, 3.54, zf + 0.08);

    this.addWindow(16.35, 17.55, 4.65, 5.68, zf, 'warmC', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.addWindow(18.35, 19.5, 4.65, 5.68, zf, 'dark', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.bx('trimWood', 16.95, 4.5, zf + 0.2, 1.34, 0.12, 0.34);
    for (let i = 0; i < 7; i++) {
      const fx = 16.42 + i * 0.18;
      this.add(i % 3 === 0 ? 'flowerPink' : i % 3 === 1 ? 'flowerWhite' : 'flowerYellow', new THREE.IcosahedronGeometry(0.052, 0).translate(fx, 4.6 + (i % 2) * 0.03, zf + 0.24));
      this.add('leaf', new THREE.IcosahedronGeometry(0.07, 0).translate(fx + 0.04, 4.55, zf + 0.21));
    }
    this.bx('woodDark', cx, 3.93, zf - 0.02, 4.24, 0.15, 0.09);

    this.hipRoof(cx, zc, 6.15, 4.72, 7.3, 1.5, 2.0, 'roofGreen', 'ribGreen', { ribStep: 0.35 });

    this.wallLamp(18.37, 2.98, zf, 1.0);
    this.wallLamp(19.78, 2.98, zf, 0.8);
    this.addGlow(17.3, 2.35, -10.55, 2.8, '#ffc070', 0.16, 0.82);

    // chalk A-frame
    const chalk = makeCanvasTexture(256, 320, (c2, w, h) => {
      c2.fillStyle = '#22302c';
      c2.fillRect(0, 0, w, h);
      c2.strokeStyle = '#c9a36a';
      c2.lineWidth = 8;
      c2.strokeRect(8, 8, w - 16, h - 16);
      drawSpaced(c2, '本日の', w / 2, 68, 40, '#f2e6c8', { weight: 700 });
      drawSpaced(c2, '珈琲', w / 2, 150, 78, '#f2e6c8', { weight: 800 });
      drawSpaced(c2, '¥450', w / 2, 244, 48, '#f2c96a', { font: JP_SANS, weight: 700 });
    });
    this.bx('trimDark', 19.78, 1.37, -10.45, 0.46, 0.58, 0.05, -0.15);
    this.sign(chalk, 'sign', 0.42, 0.52, 19.78, 1.37, -10.415, { rx: -0.15 });
    this.bx('trimDark', 19.78, 1.2, -10.36, 0.42, 0.05, 0.24);

    this.pot(16.12, 1.0, -10.52, 0.95, 'pink');
    this.pot(20.0, 1.0, -10.52, 0.85, 'yellow');
    this.add('metalDark', new THREE.CylinderGeometry(0.045, 0.045, 5.2, 6).translate(20.01, 3.6, zf - 0.04));
  }

  /** 網元 — fisherman's cooperative: wood 1F, slatted 2F, buoys and laundry. x 20.8..26.3 */
  private buildAmimoto(): void {
    const cx = 23.55;
    const zf = -10.9;
    const zc = -14.1;
    const T = this.tex;

    this.bx('wood', cx, 2.48, zc, 5.5, 2.96, 6.4);
    this.bx('plasterWarm', cx, 5.2, zc, 5.5, 2.5, 6.4);
    this.bx('stone', cx, 1.07, zf - 0.03, 5.6, 0.16, 0.14);

    // 2F vertical timber slats, skipped across the windows
    for (let x = 20.93; x <= 26.2; x += 0.21) {
      if ((x > 21.7 && x < 24.6) || (x > 24.85 && x < 25.95)) continue;
      this.bx('wood', x, 5.27, zf + 0.02, 0.1, 2.16, 0.08);
    }
    this.bx('woodDark', cx, 4.2, zf - 0.02, 5.56, 0.16, 0.1);
    this.bx('woodDark', cx, 6.37, zf - 0.02, 5.56, 0.16, 0.1);
    this.bx('woodDark', cx, 3.98, zf - 0.02, 5.56, 0.2, 0.12);

    // 1F shopfront
    this.shopWindow(21.05, 22.25, 1.56, 3.05, zf, T.interiorDiner, { vbar: 1, hbar: 1, frame: 'woodDark' });
    this.addWindow(24.55, 25.9, 1.6, 2.92, zf, 'warmB', { vbar: 1, hbar: 1, frame: 'woodDark' });

    // wide sliding door with two warm panes
    this.frameRect(22.55, 24.15, 1.02, 2.68, zf, 'trimDark', 0.13, 0.12);
    this.bx('woodDark', 23.35, 1.86, zf + 0.03, 1.46, 1.5, 0.07);
    this.pl('glassWarmC', 22.955, 2.02, zf + 0.078, 0.48, 0.68);
    this.pl('glassWarmC', 23.745, 2.02, zf + 0.078, 0.48, 0.68);
    this.bx('trimDark', 23.35, 1.86, zf + 0.08, 0.09, 1.5, 0.05);
    this.bx('trimDark', 23.35, 1.21, zf + 0.085, 1.46, 0.3, 0.05);
    this.bx('trimDark', 23.35, 2.55, zf + 0.085, 1.46, 0.09, 0.05);
    this.bx('gold', 23.27, 1.85, zf + 0.11, 0.05, 0.12, 0.04);
    this.bx('gold', 23.43, 1.85, zf + 0.11, 0.05, 0.12, 0.04);
    this.bx('stoneLight', 23.35, 1.04, -10.66, 1.72, 0.08, 0.42);

    this.eave(cx, zf, 4.02, 5.9, 1.0, 0.34, 'roofSlate', 'ribDark');

    // 2F: board, windows, laundry
    this.bx('trimDark', cx, 4.62, zf + 0.04, 2.44, 0.74, 0.07);
    this.sign(T.amimotoBoard, 'sign', 2.3, 0.62, cx, 4.62, zf + 0.1);
    this.addWindow(21.85, 24.45, 5.15, 6.2, zf, 'warmA', { vbar: 3, hbar: 1, frame: 'woodDark' });
    this.addWindow(24.95, 25.85, 5.2, 6.12, zf, 'warmC', { vbar: 1, hbar: 1, frame: 'trimWood' });

    this.add('trimWoodLight', new THREE.CylinderGeometry(0.026, 0.026, 1.6, 6).rotateZ(Math.PI / 2).translate(21.5, 5.0, zf + 0.24));
    for (const px of [20.92, 22.12]) this.bx('trimDark', px, 5.0, zf + 0.2, 0.05, 0.05, 0.24);
    this.bx('clothCream', 21.0, 4.7, zf + 0.24, 0.42, 0.56, 0.03);
    this.bx('clothRed', 21.5, 4.72, zf + 0.24, 0.38, 0.52, 0.03);
    this.bx('clothIndigo', 21.98, 4.69, zf + 0.24, 0.4, 0.58, 0.03);

    // fishing buoys hanging over the right window
    this.bx('trimDark', 25.4, 3.66, zf + 0.14, 1.24, 0.06, 0.06);
    const buoyKeys = ['flowerRed', 'gold', 'teal'];
    for (let i = 0; i < 3; i++) {
      const bx0 = 24.92 + i * 0.46;
      this.bx('rope', bx0, 3.52, zf + 0.14, 0.024, 0.26, 0.024);
      this.add(buoyKeys[i], new THREE.SphereGeometry(0.16 + (i === 1 ? 0.02 : 0), 10, 8).translate(bx0, 3.3, zf + 0.15));
      this.add('trimWhite', new THREE.CylinderGeometry(0.055, 0.055, 0.05, 8).translate(bx0, 3.48, zf + 0.15));
    }

    this.gableRoof(cx, zc, 6.45, 6.1, 8.2, 1.8, 'roofIndigo', 'ribDark', {
      gableMat: 'plasterWarm',
      gableHalf: 3.3,
      gableA: 20.86,
      gableB: 26.24,
      ribStep: 0.33,
    });

    this.pot(20.96, 1.0, -10.66, 0.9, 'red');
    this.bx('crateBlue', 26.05, 1.19, -10.62, 0.44, 0.36, 0.46);
    this.bx('crateBlue', 26.05, 1.52, -10.64, 0.42, 0.32, 0.42);
    this.wallLamp(22.42, 3.24, zf, 0.9);
    this.wallLamp(24.38, 3.24, zf, 0.85);
    this.add('metalDark', new THREE.CylinderGeometry(0.05, 0.05, 5.4, 6).translate(20.87, 3.72, zf - 0.05));
    this.addGlow(23.35, 2.15, -10.62, 2.8, '#ffb060', 0.15, 0.82);
  }

  /** 海鮮丼 — tall narrow 3-storey seafood-bowl shop. x 26.85..30.85 */
  private buildKaisendon(): void {
    const cx = 28.85;
    const zf = -10.65;
    const zc = -13.475;
    const T = this.tex;

    this.bx('plasterWarm', cx, 2.36, zc, 4.0, 2.72, 5.65);
    this.bx('plaster', cx, 4.8, zc, 4.0, 2.2, 5.65);
    this.bx('wood', cx, 6.85, zc, 4.0, 1.9, 5.65);
    this.bx('stone', cx, 1.07, zf - 0.02, 4.1, 0.16, 0.14);
    this.bx('woodRed', cx, 1.21, zf + 0.03, 4.0, 0.4, 0.09);

    this.shopWindow(27.14, 28.72, 1.56, 2.96, zf, T.interiorDiner, { vbar: 1, hbar: 1, frame: 'woodDark' });
    this.sign(T.interiorDiner, 'interior', 0.8, 1.42, 29.57, 1.82, zf + 0.03);
    this.frameRect(29.12, 30.02, 1.02, 2.6, zf, 'woodDark', 0.11, 0.1);
    this.bx('woodDark', 29.57, 1.83, zf + 0.07, 0.07, 1.44, 0.09);
    this.bx('woodDark', 29.57, 1.16, zf + 0.07, 0.82, 0.22, 0.07);
    this.bx('stoneLight', 29.57, 1.04, -10.44, 1.1, 0.08, 0.36);

    const norenTex = makeNoren(['海', '鮮'], '#a8382a', '#fbf0d8');
    this.noren(norenTex, 2, 1.06, 0.66, 29.57, 2.64, zf + 0.31);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.032, 0.032, 1.24, 8).rotateZ(Math.PI / 2).translate(29.57, 2.69, zf + 0.3));

    this.bx('trimDark', cx, 3.52, zf + 0.02, 3.12, 0.8, 0.07);
    this.sign(T.kaisendonBoard, 'sign', 3.0, 0.72, cx, 3.52, zf + 0.085);

    this.addWindow(27.28, 28.32, 4.32, 5.38, zf, 'warmA', { vbar: 1, hbar: 1, frame: 'trimDark' });
    this.addWindow(29.34, 30.38, 4.32, 5.38, zf, 'dark', { vbar: 1, hbar: 1, frame: 'trimDark' });
    this.bx('trimWood', 27.8, 4.2, zf + 0.19, 1.16, 0.1, 0.3);
    for (let i = 0; i < 6; i++) {
      const fx = 27.4 + i * 0.16;
      this.add(i % 2 ? 'flowerRed' : 'flowerYellow', new THREE.IcosahedronGeometry(0.05, 0).translate(fx, 4.31, zf + 0.23));
      this.add('leaf', new THREE.IcosahedronGeometry(0.065, 0).translate(fx + 0.04, 4.26, zf + 0.2));
    }

    // 3F: timber slats + wide window, small eave in between
    for (let x = 26.98; x <= 30.76; x += 0.26) {
      if (x > 27.45 && x < 30.25) continue;
      this.bx('woodDark', x, 6.85, zf + 0.02, 0.075, 1.86, 0.07);
    }
    this.addWindow(27.55, 30.15, 6.36, 7.3, zf, 'warmB', { vbar: 3, hbar: 1, frame: 'trimWood' });
    this.eave(cx, zf, 6.04, 4.36, 0.82, 0.28, 'roofBrown', 'ribBrown');
    this.bx('woodDark', cx, 5.96, zf - 0.02, 4.04, 0.16, 0.1);
    this.hipRoof(cx, zc, 7.8, 4.4, 6.4, 1.05, 1.2, 'roofBrown', 'ribBrown', { ribStep: 0.34 });

    this.lantern('red', 30.42, 2.86, -10.38, 0.8, 0.9);
    this.bx('trimDark', 30.42, 3.44, -10.38, 0.024, 0.56, 0.024);
    this.wallLamp(27.02, 3.22, zf, 0.85);
    this.bx('acWhite', 30.62, 5.05, zf + 0.16, 0.36, 0.36, 0.24);
    this.bx('acDark', 30.62, 4.99, zf + 0.285, 0.28, 0.03, 0.02);
    this.bx('acDark', 30.62, 5.07, zf + 0.285, 0.28, 0.03, 0.02);
    this.pot(27.02, 1.0, -10.46, 0.82, 'pink');
    this.add('metalDark', new THREE.CylinderGeometry(0.045, 0.045, 6.6, 6).translate(30.77, 4.1, zf - 0.05));
    this.addGlow(29.57, 2.1, -10.5, 2.4, '#ffb060', 0.14, 0.82);
  }

  /** 氷 — white namako kura (ice storehouse). x 31.25..35.9 */
  private buildKura(): void {
    const cx = 33.575;
    const zf = -11.4;
    const zc = -14.15;
    const T = this.tex;

    this.bx('plasterWhite', cx, 3.75, zc, 4.65, 5.5, 5.5);
    this.bx('stone', cx, 1.07, zf - 0.04, 4.76, 0.16, 0.15);
    this.texPlane('namako', 4.65, 2.9, cx, 2.45, zf + 0.022);
    this.bx('trimWhite', cx, 3.92, zf + 0.02, 4.68, 0.1, 0.08);

    // heavy timber door with iron bands
    this.frameRect(33.08, 34.28, 1.02, 2.72, zf + 0.02, 'trimDark', 0.13, 0.13);
    this.bx('woodDark', 33.68, 1.86, zf + 0.05, 1.16, 1.66, 0.1);
    for (const px of [33.38, 33.68, 33.98]) this.bx('woodDeep', px, 1.86, zf + 0.105, 0.045, 1.64, 0.03);
    for (const py of [1.4, 2.32]) this.bx('metalDark', 33.68, py, zf + 0.115, 1.16, 0.09, 0.03);
    this.bx('gold', 33.6, 1.86, zf + 0.13, 0.05, 0.14, 0.04);
    this.bx('gold', 33.76, 1.86, zf + 0.13, 0.05, 0.14, 0.04);
    this.bx('stoneLight', 33.68, 1.04, -11.18, 1.6, 0.08, 0.46);

    const norenTex = makeNoren(['氷', '氷'], '#2d5f93', '#f7f3e8');
    this.noren(norenTex, 2, 1.3, 0.7, 33.68, 2.68, zf + 0.35);
    this.add('trimWoodLight', new THREE.CylinderGeometry(0.032, 0.032, 1.5, 8).rotateZ(Math.PI / 2).translate(33.68, 2.73, zf + 0.34));

    // small 1F windows either side of the door
    this.addWindow(31.65, 32.35, 1.62, 2.36, zf + 0.02, 'dark', { vbar: 1, hbar: 1, frame: 'trimDark' });
    this.addWindow(34.75, 35.45, 1.62, 2.36, zf + 0.02, 'warmC', { vbar: 1, hbar: 1, frame: 'trimDark' });

    // 2F: big 氷 board + two windows
    this.addWindow(31.75, 32.6, 4.7, 5.65, zf + 0.02, 'dark', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.addWindow(34.55, 35.5, 4.7, 5.65, zf + 0.02, 'warmA', { vbar: 1, hbar: 1, frame: 'trimWood' });
    this.bx('trimWoodLight', cx, 4.92, zf + 0.03, 1.42, 1.42, 0.07);
    this.sign(T.koriBoard, 'sign', 1.3, 1.3, cx, 4.92, zf + 0.095);

    // blue 氷 banner on a pole at the left corner
    this.add('trimWood', new THREE.CylinderGeometry(0.035, 0.03, 2.5, 6).translate(31.32, 4.7, -11.12));
    this.banner(T.koriBanner, 0.44, 1.3, 31.58, 5.9, -11.12, { amp: 0.07, phase: 1.2 });

    this.gableRoof(cx, zc, 6.5, 5.2, 6.9, 1.9, 'roofIndigo', 'ribDark', {
      gableMat: 'plasterWhite',
      gableHalf: 3.05,
      gableA: 31.3,
      gableB: 35.85,
      ribStep: 0.33,
    });
    this.bx('plasterGrey', 34.55, 8.12, -15.4, 0.46, 1.5, 0.46);
    this.bx('trimDark', 34.55, 8.92, -15.4, 0.62, 0.12, 0.62);

    // ice boxes + pot by the door
    this.bx('crateCream', 32.38, 1.19, -11.15, 0.64, 0.38, 0.5);
    this.bx('trimWhite', 32.38, 1.42, -11.15, 0.68, 0.08, 0.54);
    this.bx('crateBlue', 32.38, 1.62, -11.15, 0.52, 0.3, 0.44);
    this.pot(35.62, 1.0, -11.16, 0.9, 'white');
    this.wallLamp(34.42, 3.16, zf + 0.02, 0.9);
    this.addGlow(33.68, 2.2, -11.05, 2.4, '#ffb060', 0.14, 0.82);
    this.add('metalDark', new THREE.CylinderGeometry(0.045, 0.045, 5.4, 6).translate(31.34, 3.72, zf - 0.05));
  }

  /* ---------------- alleys, fences, back boundary ---------------- */

  private buildAlley(): void {
    const T = this.tex;
    // dark back fence that closes the gaps between front and back rows
    this.bx('woodDeep', 3.2, 2.2, -18.55, 59, 2.4, 0.26);
    for (let x = -25.6; x < 32.4; x += 1.4) {
      this.bx('woodDark', x, 2.2, -18.4, 0.12, 2.5, 0.1);
    }

    // --- hero-left alley (x -10.7..-9.2) ---
    {
      const cx = -9.95;
      // small roofed back-alley gate
      for (const px of [-10.62, -9.28]) this.bx('woodDark', px, 1.95, -11.55, 0.13, 1.9, 0.13);
      this.bx('wood', cx, 2.86, -11.55, 1.52, 0.13, 0.13);
      this.eave(cx, -11.62, 3.06, 1.68, 0.56, 0.22, 'roofSlate', 'ribDark');
      // lattice infill
      for (let i = 0; i < 6; i++) this.bx('woodLight', -10.48 + i * 0.215, 2.26, -11.55, 0.06, 0.96, 0.05);
      this.bx('woodLight', cx, 2.37, -11.55, 1.28, 0.07, 0.05);
      // plank fence at the back
      for (let i = 0; i < 8; i++) this.bx(i % 3 === 1 ? 'wood' : 'woodDark', -10.58 + i * 0.18, 1.85, -14.7, 0.17, 1.72, 0.06);
      this.bx('woodDark', cx, 2.62, -14.68, 1.48, 0.11, 0.09);
      this.bx('crateBlue', -10.36, 1.2, -10.62, 0.46, 0.38, 0.45);
      this.pot(-9.36, 1.0, -10.62, 0.8, 'pink');
      this.addGlow(-9.95, 2.6, -11.6, 1.3, '#ffc070', 0.3, 0.7);
    }

    // --- hero-market alley (x -1.6..0.3) ---
    {
      const cx = -0.65;
      // wooden alley gate
      for (const px of [-1.52, 0.22]) this.bx('woodDark', px, 1.8, -12.2, 0.15, 1.66, 0.15);
      this.bx('wood', cx, 2.64, -12.2, 1.9, 0.14, 0.15);
      for (let i = 0; i < 9; i++) this.bx('woodLight', -1.35 + i * 0.175, 1.86, -12.2, 0.06, 1.5, 0.05);
      this.bx('woodLight', cx, 2.42, -12.2, 1.68, 0.08, 0.055);
      this.bx('woodLight', cx, 1.26, -12.2, 1.68, 0.08, 0.055);
      // dark back fence
      for (let i = 0; i < 9; i++) this.bx(i % 2 ? 'woodDark' : 'wood', -1.54 + i * 0.21, 1.82, -14.3, 0.19, 1.66, 0.06);
      this.bx('woodDark', cx, 2.58, -14.28, 1.82, 0.11, 0.09);
      // crates + pot
      this.bx('crateCream', 0.0, 1.18, -10.72, 0.46, 0.36, 0.44);
      this.bx('crateBlue', 0.0, 1.5, -10.74, 0.42, 0.3, 0.4);
      this.pot(-1.33, 1.0, -10.64, 0.86, 'yellow');
    }

    // --- market / inn gap (x 8.6..9.8) ---
    {
      for (let i = 0; i < 7; i++) this.bx(i % 3 === 2 ? 'wood' : 'woodDark', 8.7 + i * 0.165, 1.86, -13.74, 0.15, 1.72, 0.06);
      this.bx('woodDark', 9.2, 2.64, -13.72, 1.2, 0.11, 0.09);
      this.bx('woodDark', 8.66, 1.85, -13.7, 0.13, 1.7, 0.13);
      this.bx('woodDark', 9.72, 1.85, -13.7, 0.13, 1.7, 0.13);
      this.bx('crateCream', 8.9, 1.18, -10.72, 0.44, 0.36, 0.42);
      this.pot(9.42, 1.0, -10.66, 0.84, 'red');
    }

    // narrow gaps: simple timber screens
    this.bx('woodDark', 15.63, 1.9, -13.6, 0.4, 1.8, 0.1);
    this.bx('woodLight', 15.63, 2.4, -13.56, 0.44, 0.08, 0.05);
    this.bx('woodDark', 20.42, 1.86, -13.9, 0.7, 1.72, 0.1);
    for (let i = 0; i < 4; i++) this.bx('woodLight', 20.14 + i * 0.18, 1.9, -13.84, 0.05, 1.6, 0.05);
    this.bx('woodDark', 26.57, 1.82, -13.8, 0.5, 1.64, 0.1);
    this.bx('woodDark', 31.05, 1.82, -13.6, 0.36, 1.64, 0.1);
    this.pot(20.44, 1.0, -10.62, 0.76, 'yellow');
    this.pot(26.56, 1.0, -10.6, 0.7, 'white');

    void T;
  }

  /* ---------------- 4. back row — roofscape behind the street ---------------- */

  private buildBackRow(): void {
    const winRow = (
      x0: number,
      x1: number,
      y: number,
      z: number,
      kinds: Array<'warmA' | 'warmB' | 'warmC' | 'dark'>,
      h = 1.15,
      gap = 0.75,
      frame = 'trimWood',
    ): void => {
      const n = kinds.length;
      const ww = (x1 - x0 - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const wx0 = x0 + i * (ww + gap);
        this.addWindow(wx0, wx0 + ww, y, y + h, z, kinds[i], { frame, vbar: 1, hbar: 1 });
      }
    };

    // B1 — gabled plaster house behind the shrine grove
    {
      const cx = -23.6;
      const zc = -23.35;
      const zf = -19.3;
      this.bx('plasterWarm', cx, 5.0, zc, 6.4, 8.0, 8.1);
      this.bx('woodDark', cx, 4.78, zf - 0.01, 6.44, 0.2, 0.1);
      winRow(-25.9, -21.3, 5.72, zf, ['warmA', 'dark', 'warmB'], 1.2);
      winRow(-25.4, -21.8, 7.55, zf, ['dark', 'warmC'], 0.95);
      this.bx('wood', cx, 5.5, zf + 0.3, 5.4, 0.11, 0.6);
      this.bx('woodDark', cx, 6.19, zf + 0.58, 5.44, 0.085, 0.075);
      for (let i = 0; i < 12; i++) this.bx('woodLight', -25.65 + i * 0.36, 5.86, zf + 0.58, 0.05, 0.58, 0.05);
      for (const px of [-26.1, -21.1]) this.bx('woodDark', px, 5.52, zf + 0.3, 0.1, 1.05, 0.6);
      this.gableRoof(cx, zc, 9.0, 7.2, 9.0, 2.4, 'roofSlate', 'ribDark', {
        gableMat: 'plasterWarm',
        gableHalf: 2.85,
        gableA: -26.76,
        gableB: -20.44,
        ribStep: 0.36,
      });
      this.bx('stone', -21.2, 11.35, -24.2, 0.5, 1.7, 0.5);
      this.bx('trimDark', -21.2, 12.26, -24.2, 0.66, 0.12, 0.66);
      this.bx('acWhite', -21.4, 8.1, zf + 0.2, 0.62, 0.46, 0.32);
      this.bx('acDark', -21.4, 8.04, zf + 0.37, 0.5, 0.035, 0.02);
      this.bx('acDark', -21.4, 8.14, zf + 0.37, 0.5, 0.035, 0.02);
      this.bx('acDark', -21.4, 8.24, zf + 0.37, 0.5, 0.035, 0.02);
    }

    // B2 — tall white house with a red hip roof
    {
      const cx = -16.3;
      const zc = -22.8;
      const zf = -19.0;
      this.bx('plasterWhite', cx, 5.5, zc, 6.6, 9.0, 7.6);
      this.bx('woodDark', cx, 5.74, zf + 0.02, 6.62, 0.18, 0.1);
      winRow(-18.7, -13.9, 6.1, zf, ['warmB', 'dark', 'warmA'], 1.15);
      winRow(-17.7, -14.9, 8.15, zf, ['warmC', 'dark'], 0.9);
      this.bx('wood', cx, 5.86, zf + 0.28, 4.2, 0.1, 0.56);
      this.bx('woodDark', cx, 6.53, zf + 0.52, 4.24, 0.08, 0.07);
      for (let i = 0; i < 9; i++) this.bx('woodLight', -18.1 + i * 0.46, 6.22, zf + 0.52, 0.05, 0.58, 0.05);
      this.hipRoof(cx, zc, 10.0, 7.3, 8.4, 2.2, 2.2, 'roofRed', 'ribRed', { ribStep: 0.36 });
      this.bx('stone', -18.6, 11.55, -23.7, 0.5, 1.7, 0.5);
      this.bx('trimDark', -18.6, 12.46, -23.7, 0.66, 0.12, 0.66);
      this.bx('acWhite', -13.42, 6.75, zf + 0.2, 0.58, 0.44, 0.3);
      this.bx('acDark', -13.42, 6.68, zf + 0.36, 0.46, 0.035, 0.02);
      this.bx('acDark', -13.42, 6.78, zf + 0.36, 0.46, 0.035, 0.02);
    }

    // B3 — large gable-fronted inn building behind the diner
    {
      const cx = -8.4;
      const zc = -23.25;
      const zf = -19.5;
      this.bx('plaster', cx, 5.35, zc, 8.0, 8.7, 7.5);
      this.bx('woodDark', cx, 4.2, zf + 0.02, 8.02, 0.22, 0.1);
      this.bx('woodDark', cx, 8.98, zf + 0.02, 8.02, 0.16, 0.09);
      winRow(-11.7, -5.1, 5.6, zf, ['warmA', 'dark', 'warmA', 'warmC'], 1.2, 0.72);
      winRow(-11.4, -5.4, 7.42, zf, ['dark', 'warmB', 'dark'], 1.0, 0.9);
      this.addWindow(-9.15, -7.65, 9.86, 10.86, zf, 'warmB', { vbar: 1, hbar: 1, frame: 'trimWood' });
      this.bx('wood', cx, 5.45, zf + 0.3, 6.7, 0.11, 0.6);
      this.bx('woodDark', cx, 6.14, zf + 0.58, 6.74, 0.085, 0.075);
      for (let i = 0; i < 14; i++) this.bx('woodLight', -11.56 + i * 0.485, 5.81, zf + 0.58, 0.05, 0.58, 0.05);
      for (const px of [-11.9, -4.9]) this.bx('woodDark', px, 5.47, zf + 0.3, 0.1, 1.05, 0.6);
      this.gableRoof(cx, zc, 9.7, 9.0, 8.7, 2.6, 'roofIndigo', 'ribDark', {
        orient: 'z',
        gableMat: 'plaster',
        gableHalf: 3.56,
        gableA: -27.0,
        gableB: -19.5,
        ribStep: 0.36,
      });
      this.bx('stone', -11.6, 11.5, -24.0, 0.5, 1.7, 0.5);
      this.bx('trimDark', -11.6, 12.41, -24.0, 0.66, 0.12, 0.66);
    }

    // B4 — yellow-plastered storehouse behind the fish market (long balcony + laundry)
    {
      const cx = 5.2;
      const zc = -23.6;
      const zf = -19.7;
      this.bx('plasterYellow', cx, 5.0, zc, 8.6, 8.0, 7.8);
      this.bx('wood', cx, 4.62, zf - 0.01, 8.64, 0.22, 0.1);
      winRow(1.5, 8.9, 5.52, zf, ['dark', 'warmA', 'warmA', 'dark'], 1.2, 0.8);
      winRow(2.2, 8.2, 7.48, zf, ['warmC', 'dark', 'warmB'], 0.9, 0.9);
      this.bx('wood', cx, 5.32, zf + 0.3, 5.9, 0.11, 0.62);
      this.bx('woodDark', cx, 6.0, zf + 0.6, 5.94, 0.085, 0.075);
      for (let i = 0; i < 13; i++) this.bx('woodLight', 2.42 + i * 0.46, 5.67, zf + 0.6, 0.05, 0.58, 0.05);
      for (const px of [2.25, 8.15]) this.bx('woodDark', px, 5.34, zf + 0.3, 0.1, 1.05, 0.62);
      this.bx('clothCream', 3.4, 5.68, zf + 0.63, 0.44, 0.52, 0.04);
      this.bx('clothRed', 4.6, 5.7, zf + 0.63, 0.4, 0.48, 0.04);
      this.bx('clothIndigo', 6.4, 5.67, zf + 0.63, 0.42, 0.54, 0.04);
      this.gableRoof(cx, zc, 9.0, 9.4, 8.8, 2.4, 'roofBrown', 'ribBrown', {
        gableMat: 'plasterYellow',
        gableHalf: 3.75,
        gableA: 0.96,
        gableB: 9.44,
        ribStep: 0.36,
      });
      this.bx('stone', 8.5, 11.0, -24.4, 0.5, 1.7, 0.5);
      this.bx('trimDark', 8.5, 11.91, -24.4, 0.66, 0.12, 0.66);
    }

    // B5 — teal hip-roofed house right of the fire tower
    {
      const cx = 23.25;
      const zc = -23.05;
      const zf = -19.5;
      this.bx('plasterWhite', cx, 5.35, zc, 6.7, 8.7, 7.1);
      this.bx('woodDark', cx, 5.62, zf + 0.02, 6.72, 0.2, 0.1);
      winRow(20.6, 25.9, 5.72, zf, ['warmB', 'dark', 'warmA', 'dark'], 1.2, 0.75);
      winRow(21.2, 25.3, 7.72, zf, ['dark', 'warmC'], 1.0, 1.0);
      this.bx('wood', cx, 5.5, zf + 0.28, 4.8, 0.1, 0.56);
      this.bx('woodDark', cx, 6.16, zf + 0.54, 4.84, 0.08, 0.07);
      for (let i = 0; i < 11; i++) this.bx('woodLight', 20.95 + i * 0.45, 5.83, zf + 0.54, 0.05, 0.58, 0.05);
      this.hipRoof(cx, zc, 9.7, 7.5, 8.5, 2.3, 2.4, 'roofSlate', 'ribDark', { ribStep: 0.36 });
      this.bx('acWhite', 26.24, 6.75, zf + 0.2, 0.5, 0.42, 0.3);
      this.bx('acDark', 26.24, 6.68, zf + 0.36, 0.4, 0.035, 0.02);
      this.bx('acDark', 26.24, 6.78, zf + 0.36, 0.4, 0.035, 0.02);
      this.bx('stone', 20.6, 10.55, -24.3, 0.5, 1.7, 0.5);
      this.bx('trimDark', 20.6, 11.46, -24.3, 0.66, 0.12, 0.66);
    }

    // B6 — tall 3-storey red-roofed building at the right end
    {
      const cx = 30.85;
      const zc = -23.35;
      const zf = -19.3;
      this.bx('plaster', cx, 5.8, zc, 7.1, 9.6, 8.1);
      this.bx('woodDark', cx, 6.86, zf + 0.02, 7.12, 0.18, 0.1);
      winRow(28.0, 33.7, 5.5, zf, ['warmA', 'dark', 'warmB', 'dark'], 1.2, 0.75);
      winRow(28.4, 33.3, 7.72, zf, ['dark', 'warmC', 'warmA'], 1.15, 0.9);
      winRow(29.4, 32.4, 9.52, zf, ['warmB', 'dark'], 0.9, 0.9);
      this.bx('wood', cx, 5.4, zf + 0.26, 5.0, 0.1, 0.52);
      this.bx('woodDark', cx, 6.05, zf + 0.5, 5.04, 0.08, 0.07);
      for (let i = 0; i < 12; i++) this.bx('woodLight', 28.58 + i * 0.44, 5.73, zf + 0.5, 0.05, 0.56, 0.05);
      this.gableRoof(cx, zc, 10.6, 7.9, 9.0, 2.4, 'roofRed', 'ribRed', {
        gableMat: 'plaster',
        gableHalf: 3.15,
        gableA: 27.36,
        gableB: 34.34,
        ribStep: 0.36,
      });
    }

    // low warehouse behind the fire tower (fills the gap in the back row)
    {
      const cx = 13.1;
      const zc = -29.4;
      const zf = -27.8;
      this.bx('plasterWarm', cx, 3.1, zc, 4.6, 4.2, 3.2);
      this.addWindow(12.25, 13.25, 3.35, 4.35, zf, 'warmC', { vbar: 1, hbar: 1, frame: 'trimWood' });
      this.addWindow(13.85, 14.5, 3.35, 4.35, zf, 'dark', { vbar: 1, hbar: 1, frame: 'trimWood' });
      this.gableRoof(cx, zc, 5.2, 5.3, 4.2, 1.5, 'roofSlate', 'ribDark', {
        gableMat: 'plasterWarm',
        gableHalf: 1.45,
        gableA: 10.86,
        gableB: 15.34,
        ribStep: 0.34,
      });
    }
  }

  /* ---------------- 5. shrine 海猫神社 ---------------- */

  /** Stylised layered tree (camphor by default, pine when `pine` is true). */
  private tree(x: number, z: number, h: number, r: number, pine = false): void {
    const rnd = this.rng;
    this.add('woodDark', new THREE.CylinderGeometry(0.15, 0.34, h * 0.62, 8).translate(x, Y + h * 0.31, z));
    this.add('woodDark', beamGeo([x, Y + h * 0.44, z], [x + r * 0.36, Y + h * 0.68, z - r * 0.14], 0.13, 0.13));
    this.add('woodDark', beamGeo([x, Y + h * 0.52, z], [x - r * 0.42, Y + h * 0.72, z + r * 0.12], 0.11, 0.11));
    const keys = pine ? ['leafPine', 'leafPine', 'leafPineLight'] : ['leaf', 'leafDark', 'leafLight'];
    for (let l = 0; l < 4; l++) {
      const ly = Y + h * (0.53 + l * 0.125);
      const lr = r * (1 - l * 0.19);
      const n = l === 0 ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + l * 0.75 + rnd() * 0.4;
        const rr = lr * (0.6 + rnd() * 0.22);
        const g = new THREE.IcosahedronGeometry(rr, 1);
        g.scale(1, 0.62, 1);
        g.translate(x + Math.cos(a) * lr * 0.56, ly + (rnd() - 0.5) * r * 0.32, z + Math.sin(a) * lr * 0.5);
        this.add(rnd() < 0.2 ? keys[2] : rnd() < 0.55 ? keys[1] : keys[0], g);
      }
    }
    const top = new THREE.IcosahedronGeometry(r * 0.7, 1);
    top.scale(1, 0.66, 1);
    top.translate(x, Y + h * 0.97, z);
    this.add(keys[0], top);
  }

  /** Stone garden lantern (灯籠) with a warm lit firebox. */
  private toro(x: number, z: number, yBase = Y): void {
    this.bx('stone', x, yBase + 0.1, z, 0.56, 0.2, 0.56);
    this.add('stone', new THREE.CylinderGeometry(0.11, 0.145, 0.86, 8).translate(x, yBase + 0.63, z));
    this.bx('stone', x, yBase + 1.1, z, 0.48, 0.1, 0.48);
    this.bx('stone', x, yBase + 1.34, z, 0.34, 0.4, 0.34);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.bx('stone', x + sx * 0.17, yBase + 1.34, z + sz * 0.17, 0.075, 0.44, 0.075);
    }
    this.pl('glassWarmC', x, yBase + 1.34, z + 0.18, 0.19, 0.24);
    this.add('glassWarmC', planeGeo(x, yBase + 1.34, z - 0.18, 0.19, 0.24, Math.PI));
    this.add('glassWarmC', planeGeo(x + 0.18, yBase + 1.34, z, 0.19, 0.24, Math.PI / 2));
    this.add('glassWarmC', planeGeo(x - 0.18, yBase + 1.34, z, 0.19, 0.24, -Math.PI / 2));
    this.hipRoof(x, z, yBase + 1.56, 0.84, 0.84, 0.34, 0.14, 'stone', 'stoneDark', { ribStep: 0.28, orn: false, thick: 0.14 });
    this.add('stone', new THREE.SphereGeometry(0.085, 8, 6).translate(x, yBase + 1.97, z));
    this.add('stone', new THREE.ConeGeometry(0.05, 0.16, 6).translate(x, yBase + 2.09, z));
    this.addGlow(x, yBase + 1.34, z + 0.2, 1.5, '#ffc070', 0.45, 0.65);
  }

  /** Small seated stone fox (kitsune) with a red bib. */
  private kitsune(x: number, z: number, yBase: number): void {
    this.bx('stone', x, yBase + 0.22, z, 0.44, 0.4, 0.44);
    this.bx('stoneLight', x, yBase + 0.46, z, 0.54, 0.08, 0.54);
    const y = yBase + 0.5;
    const body = new THREE.SphereGeometry(0.16, 8, 6);
    body.scale(0.85, 1.4, 0.9);
    body.translate(x, y + 0.25, z - 0.02);
    this.add('trimWhite', body);
    const head = new THREE.SphereGeometry(0.125, 8, 6);
    head.scale(1, 0.95, 1);
    head.translate(x, y + 0.5, z + 0.06);
    this.add('trimWhite', head);
    for (const s of [-1, 1]) {
      this.add('trimWhite', new THREE.ConeGeometry(0.045, 0.15, 5).translate(x + s * 0.075, y + 0.62, z + 0.05));
    }
    const snout = new THREE.ConeGeometry(0.06, 0.16, 5);
    snout.rotateX(Math.PI / 2);
    snout.translate(x, y + 0.47, z + 0.19);
    this.add('trimWhite', snout);
    this.add('trimWhite', new THREE.SphereGeometry(0.075, 7, 5).translate(x + 0.05, y + 0.31, z - 0.2));
    this.add('trimWhite', new THREE.SphereGeometry(0.07, 7, 5).translate(x + 0.07, y + 0.49, z - 0.26));
    this.add('trimWhite', new THREE.SphereGeometry(0.05, 7, 5).translate(x + 0.08, y + 0.65, z - 0.25));
    this.bx('clothRed', x, y + 0.39, z + 0.14, 0.22, 0.16, 0.05);
    for (const s of [-1, 1]) this.add('trimDark', new THREE.SphereGeometry(0.018, 5, 4).translate(x + s * 0.05, y + 0.54, z + 0.17));
    this.add('trimDark', new THREE.SphereGeometry(0.022, 5, 4).translate(x, y + 0.46, z + 0.27));
  }

  private buildShrine(): void {
    const T = this.tex;
    const sx = LAYOUT.shrine.x; // -28.5
    const sz = LAYOUT.shrine.z; // -13.5

    // ---- stone precinct + steps ----
    this.bx('stoneLight', sx, 1.11, -13.85, 4.3, 0.22, 3.2); // platform top 1.22
    this.bx('stone', sx, 1.14, -12.3, 4.36, 0.1, 0.24);
    this.bx('stone', sx, 1.07, -11.98, 3.3, 0.14, 0.56); // step 1 top 1.14
    this.bx('stone', sx, 1.04, -11.64, 2.9, 0.08, 0.44); // step 2 top 1.08
    this.bx('stoneLight', sx, 1.03, -11.1, 1.9, 0.06, 1.1); // approach paving

    // ---- vermilion torii (facing the promenade / sea) ----
    {
      const tz = -10.8;
      const px = 1.5;
      for (const s of [-1, 1]) {
        const x = sx + s * px;
        this.add('stoneDark', new THREE.BoxGeometry(0.64, 0.22, 0.64).translate(x, 1.11, tz));
        this.add('stoneDark', new THREE.CylinderGeometry(0.3, 0.38, 0.26, 10).translate(x, 1.28, tz));
        this.add('vermilion', new THREE.CylinderGeometry(0.155, 0.19, 3.74, 14).translate(x, 2.87, tz));
        this.add('black', new THREE.CylinderGeometry(0.2, 0.21, 0.16, 14).translate(x, 1.48, tz));
        this.add('vermilionDark', new THREE.CylinderGeometry(0.2, 0.205, 0.08, 14).translate(x, 4.22, tz));
      }
      // nuki tie beam + wedges
      this.bx('vermilion', sx, 3.86, tz, 4.36, 0.24, 0.22);
      for (const s of [-1, 1]) this.bx('vermilionDark', sx + s * px, 4.03, tz, 0.3, 0.16, 0.26);
      // centre strut + name plaque
      this.bx('vermilion', sx, 4.17, tz, 0.16, 0.44, 0.2);
      this.bx('trimDark', sx, 4.17, tz + 0.19, 0.56, 0.74, 0.07);
      this.sign(T.toriiPlaque, 'sign', 0.48, 0.64, sx, 4.17, tz + 0.235);
      // shimaki + curved kasagi with a black cap
      this.bx('vermilion', sx, 4.48, tz, 4.7, 0.22, 0.3);
      this.bx('vermilion', sx, 4.74, tz, 3.5, 0.22, 0.42);
      this.bx('black', sx, 4.885, tz, 3.56, 0.14, 0.5);
      for (const s of [-1, 1]) {
        const ex = sx + s * 1.96;
        this.bx('vermilion', ex, 4.81, tz, 0.9, 0.22, 0.42, 0, 0, s * 0.18);
        this.bx('black', ex, 4.965, tz, 0.94, 0.14, 0.5, 0, 0, s * 0.18);
      }
      // shimenawa rope with shide paper streamers
      const ropePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        ropePts.push(new THREE.Vector3(sx - 1.38 + 2.76 * t, 3.46 - 4 * 0.3 * t * (1 - t), tz + 0.24));
      }
      this.add('rope', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 22, 0.065, 6, false));
      for (const xx of [-0.98, -0.33, 0.33, 0.98]) {
        const t = (xx + 1.38) / 2.76;
        const yy = 3.46 - 4 * 0.3 * t * (1 - t) - 0.02;
        this.banner(T.shide, 0.17, 0.44, sx + xx, yy, tz + 0.3, { amp: 0.065, speed: 1.6, phase: xx * 2.1 });
      }
      for (const xx of [-0.66, 0.66]) {
        const t = (xx + 1.38) / 2.76;
        const yy = 3.46 - 4 * 0.3 * t * (1 - t);
        this.add('ropeDark', new THREE.CylinderGeometry(0.045, 0.03, 0.3, 6).translate(sx + xx, yy - 0.16, tz + 0.27));
      }
    }

    // ---- stone lanterns + fox guardians ----
    this.toro(sx - 1.56, -11.72);
    this.toro(sx + 1.56, -11.72);
    this.kitsune(sx - 1.42, -12.62, 1.22);
    this.kitsune(sx + 1.42, -12.62, 1.22);

    // ---- small wooden shrine (honden) ----
    {
      const hz = -14.55;
      this.bx('stone', sx, 1.34, hz, 2.6, 0.24, 1.8); // plinth 1.22..1.46
      this.bx('stoneLight', sx, 1.4, -13.45, 1.34, 0.12, 0.4);
      this.bx('stoneLight', sx, 1.31, -13.15, 1.56, 0.12, 0.28);
      this.bx('woodDark', sx, 2.33, hz, 1.9, 1.76, 1.45); // body 1.45..3.21
      // vermilion posts
      for (const s of [-1, 1]) {
        for (const zz of [hz - 0.69, hz + 0.69]) this.bx('vermilion', sx + s * 0.92, 2.36, zz, 0.14, 1.84, 0.14);
        this.bx('vermilion', sx + s * 0.31, 2.36, hz + 0.69, 0.11, 1.84, 0.11);
      }
      this.bx('vermilion', sx, 3.16, hz + 0.69, 1.96, 0.16, 0.16);
      this.bx('vermilion', sx, 1.5, hz + 0.69, 1.96, 0.14, 0.16);
      // glowing lattice door
      this.pl('glassWarmC', sx, 2.3, hz + 0.735, 0.86, 1.08);
      this.frameRect(sx - 0.5, sx + 0.5, 1.64, 2.87, hz + 0.69, 'vermilionDark', 0.085, 0.07);
      for (let i = 0; i < 4; i++) this.bx('trimWoodLight', sx - 0.3 + i * 0.2, 2.3, hz + 0.77, 0.045, 1.08, 0.045);
      for (let i = 0; i < 3; i++) this.bx('trimWoodLight', sx, 1.86 + i * 0.35, hz + 0.77, 0.86, 0.045, 0.045);
      // offering box with slanted slats
      this.bx('woodDark', sx, 1.43, -12.95, 1.04, 0.44, 0.46);
      this.bx('woodLight', sx, 1.68, -12.95, 0.98, 0.055, 0.44, -0.14);
      for (let i = 0; i < 5; i++) this.bx('trimDark', sx - 0.34 + i * 0.17, 1.71, -12.95, 0.04, 0.03, 0.38, -0.14);
      this.bx('gold', sx, 1.53, -12.715, 0.34, 0.09, 0.03);
      // bell rope
      this.add('rope', new THREE.CylinderGeometry(0.035, 0.045, 0.9, 6).translate(sx, 2.5, -13.72));
      this.add('gold', new THREE.SphereGeometry(0.085, 8, 6).translate(sx, 2.06, -13.72));
      this.bx('woodLight', sx, 1.88, -13.72, 0.2, 0.06, 0.06);
      // roof
      this.gableRoof(sx, hz, 3.21, 2.95, 2.5, 0.85, 'roofTeal', 'ribTeal', {
        gableMat: 'vermilion',
        gableHalf: 0.95,
        gableA: sx - 0.95,
        gableB: sx + 0.95,
        ribStep: 0.26,
      });
      // chigi (crossed gable finials) + katsuogi (ridge logs)
      for (const s of [-1, 1]) {
        const gx = sx + s * 0.99;
        this.add('woodDeep', beamGeo([gx, 3.78, hz - 0.52], [gx, 4.72, hz + 0.08], 0.085, 0.15));
        this.add('woodDeep', beamGeo([gx, 3.78, hz + 0.52], [gx, 4.72, hz - 0.08], 0.085, 0.15));
      }
      for (const dx of [-0.52, 0, 0.52]) {
        this.add('woodLight', new THREE.CylinderGeometry(0.075, 0.075, 0.56, 8).rotateZ(Math.PI / 2).translate(sx + dx, 4.1, hz));
        this.add('gold', new THREE.CylinderGeometry(0.05, 0.05, 0.07, 8).rotateZ(Math.PI / 2).translate(sx + dx - 0.3, 4.1, hz));
        this.add('gold', new THREE.CylinderGeometry(0.05, 0.05, 0.07, 8).rotateZ(Math.PI / 2).translate(sx + dx + 0.3, 4.1, hz));
      }
      // hanging name plaque under the eave
      this.bx('trimDark', sx, 3.12, hz + 0.96, 1.22, 0.4, 0.07);
      this.sign(T.shrineBoard, 'sign', 1.14, 0.33, sx, 3.12, hz + 1.0);
      this.addGlow(sx, 2.3, hz + 1.0, 2.4, '#ffb866', 0.32, 0.75);
    }

    // ---- stone name post on the right edge of the precinct ----
    this.bx('stoneLight', -26.3, 1.43, -11.0, 0.4, 0.88, 0.28);
    this.bx('stone', -26.3, 1.9, -11.0, 0.52, 0.1, 0.38);
    this.bx('stoneDark', -26.3, 1.04, -11.0, 0.52, 0.12, 0.4);
    this.sign(T.toriiPlaque, 'sign', 0.3, 0.42, -26.3, 1.44, -10.855);

    // ---- shrine grove: stone-kerbed camphor bed, moss and pines ----
    this.bx('woodDeep', -23.2, 1.05, -17.05, 2.9, 0.1, 2.5);
    for (const s of [-1, 1]) {
      this.bx('stone', -23.2, 1.12, -17.05 + s * 1.32, 3.16, 0.2, 0.18);
      this.bx('stone', -23.2 + s * 1.52, 1.12, -17.05, 0.18, 0.2, 2.5);
    }
    for (const [mx, mz, mr] of [[-24.1, -17.5, 0.5], [-22.3, -16.6, 0.42], [-23.2, -17.8, 0.4]] as [number, number, number][]) {
      const g = new THREE.IcosahedronGeometry(mr, 1);
      g.scale(1.2, 0.24, 1.0);
      g.translate(mx, 1.14, mz);
      this.add('leafDark', g);
    }
    this.tree(-23.2, -17.05, 9.8, 3.25, false);
    this.tree(-27.9, -17.9, 8.4, 2.4, false);
    this.tree(-30.4, -16.3, 7.0, 2.3, true);
  }

  /* ---------------- 6. fire-watch tower 火の見櫓 ---------------- */

  private buildTower(): void {
    const cx = 15.5;
    const cz = -25.5;
    const y0 = Y;
    const hb = (y: number): number => 1.45 + (0.62 - 1.45) * ((y - y0) / 10.2);

    // stone footings + four tapered legs
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = cx + sx * 1.45;
      const pz = cz + sz * 1.45;
      this.bx('stone', px, y0 + 0.12, pz, 0.62, 0.24, 0.62);
      this.add('woodDark', beamGeo([px, y0 + 0.2, pz], [cx + sx * 0.62, y0 + 10.2, cz + sz * 0.62], 0.2, 0.2));
    }

    // horizontal girts + X braces between the legs
    const levels = [y0 + 1.2, y0 + 3.8, y0 + 6.5, y0 + 9.2, y0 + 10.2];
    for (let li = 0; li < levels.length; li++) {
      const y = levels[li];
      const h = hb(y);
      if (li > 0) {
        for (const s of [-1, 1]) {
          this.add('woodDark', beamGeo([cx - h, y, cz + s * h], [cx + h, y, cz + s * h], 0.13, 0.13));
          this.add('woodDark', beamGeo([cx + s * h, y, cz - h], [cx + s * h, y, cz + h], 0.13, 0.13));
        }
      }
      if (li < levels.length - 1) {
        const y2 = levels[li + 1];
        const h2 = hb(y2);
        for (const s of [-1, 1]) {
          this.add('wood', beamGeo([cx - h, y + 0.1, cz + s * h], [cx + h2, y2 - 0.1, cz + s * h2], 0.075, 0.075));
          this.add('wood', beamGeo([cx + h, y + 0.1, cz + s * h], [cx - h2, y2 - 0.1, cz + s * h2], 0.075, 0.075));
          this.add('wood', beamGeo([cx + s * h, y + 0.1, cz - h], [cx + s * h2, y2 - 0.1, cz + h2], 0.075, 0.075));
          this.add('wood', beamGeo([cx + s * h, y + 0.1, cz + h], [cx + s * h2, y2 - 0.1, cz - h2], 0.075, 0.075));
        }
      }
    }

    // ladder up the front (+Z) face
    for (const sx of [-1, 1]) {
      this.add(
        'woodLight',
        beamGeo(
          [cx + sx * 0.27, y0 + 0.25, cz + hb(y0 + 0.25) + 0.16],
          [cx + sx * 0.27, y0 + 10.1, cz + hb(y0 + 10.1) + 0.16],
          0.055,
          0.055,
        ),
      );
    }
    for (let y = y0 + 0.62; y < y0 + 10.1; y += 0.33) {
      this.bx('woodLight', cx, y, cz + hb(y) + 0.16, 0.62, 0.045, 0.05);
    }

    // platform deck + diagonal brackets
    this.bx('woodDark', cx, y0 + 10.42, cz, 2.7, 0.18, 2.7);
    this.bx('wood', cx, y0 + 10.28, cz, 2.86, 0.12, 2.86);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.add('woodDark', beamGeo([cx + sx * 0.7, y0 + 9.7, cz + sz * 0.7], [cx + sx * 1.28, y0 + 10.35, cz + sz * 1.28], 0.11, 0.11));
    }

    // railing around the platform
    for (const s of [-1, 1]) {
      for (const px of [-1.28, -0.44, 0.44, 1.28]) this.bx('woodDark', cx + px, y0 + 10.92, cz + s * 1.28, 0.08, 0.96, 0.08);
      this.bx('woodLight', cx, y0 + 11.38, cz + s * 1.28, 2.68, 0.085, 0.09);
      this.bx('trimWoodLight', cx, y0 + 10.84, cz + s * 1.28, 2.6, 0.06, 0.07);
      for (const pz of [-0.44, 0.44]) this.bx('woodDark', cx + s * 1.28, y0 + 10.92, cz + pz, 0.08, 0.96, 0.08);
      this.bx('woodLight', cx + s * 1.28, y0 + 11.38, cz, 0.09, 0.085, 2.68);
      this.bx('trimWoodLight', cx + s * 1.28, y0 + 10.84, cz, 0.07, 0.06, 2.6);
    }

    // bell frame + swinging bronze bell
    for (const sx of [-1, 1]) this.bx('woodDark', cx + sx * 0.46, y0 + 11.08, cz, 0.1, 1.34, 0.1);
    this.bx('woodDark', cx, y0 + 11.72, cz, 1.22, 0.12, 0.14);
    {
      const bg = new THREE.Group();
      bg.position.set(cx, y0 + 11.68, cz);
      const bmat = toonMat(new THREE.Color('#b98a3e'));
      const bmat2 = toonMat(new THREE.Color('#6b5a3c'));
      const rmat = toonMat(new THREE.Color('#c9a97a'));
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.26, 0.44, 12), bmat);
      bell.position.y = -0.3;
      bell.castShadow = true;
      const bellTop = new THREE.Mesh(new THREE.SphereGeometry(0.125, 8, 6), bmat);
      bellTop.position.y = -0.07;
      const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), bmat2);
      clapper.position.y = -0.57;
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.84, 6), rmat);
      rope.position.y = -1.03;
      bg.add(bell, bellTop, clapper, rope);
      this.group.add(bg);
      this.swayers.push({ obj: bg, amp: 0.07, speed: 0.85, phase: 0.7 });
    }

    // roof posts + small pyramidal tiled roof
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.bx('woodDark', cx + sx * 0.84, 12.45, cz + sz * 0.84, 0.11, 2.3, 0.11);
    this.hipRoof(cx, cz, y0 + 11.78, 3.7, 3.7, 1.32, 0.32, 'roofSlate', 'ribDark', { ribStep: 0.36, orn: true });

    // flagpole with 火の見 flag
    this.add('trimDark', new THREE.CylinderGeometry(0.045, 0.035, 1.85, 6).translate(cx, 15.0, cz));
    this.add('gold', new THREE.SphereGeometry(0.07, 8, 6).translate(cx, 15.95, cz));
    this.banner(this.tex.fireFlag, 0.9, 0.45, cx + 0.045, 15.83, cz, { amp: 0.12, speed: 2.3, phase: 0.4 });

    // small lock-up shed beside the tower base with a 火の見 sign
    {
      const sxc = 18.25;
      const szc = -25.35;
      this.bx('plasterWarm', sxc, 2.05, szc, 1.6, 2.1, 1.7);
      this.bx('stone', sxc, 1.07, -24.48, 1.66, 0.14, 0.12);
      this.bx('trimDark', sxc, 1.84, -24.485, 0.78, 1.6, 0.08);
      for (const px of [sxc - 0.2, sxc + 0.2]) this.bx('trimWoodLight', px, 1.86, -24.44, 0.04, 1.5, 0.03);
      this.bx('gold', sxc + 0.27, 1.82, -24.4, 0.045, 0.1, 0.04);
      this.pl('glassWarmC', sxc + 0.55, 2.32, -24.49, 0.3, 0.42);
      this.frameRect(sxc + 0.37, sxc + 0.73, 2.08, 2.56, -24.5, 'trimWood', 0.055, 0.06);
      this.gableRoof(sxc, szc, 3.12, 2.05, 2.2, 0.6, 'roofSlate', 'ribDark', {
        gableMat: 'plasterWarm',
        gableHalf: 0.72,
        gableA: 17.47,
        gableB: 19.03,
        ribStep: 0.3,
        orn: false,
      });
      const fireSign = makeLightBoard('火の見', { w: 384, h: 128, size: 76, bg: '#f3ead6', fg: '#3a2a22', borderColor: '#3a2a22' });
      this.sign(fireSign, 'sign', 0.86, 0.29, sxc, 2.86, -24.44);
      this.wallLamp(sxc + 0.64, 2.5, -24.5, 0.85);
      this.bx('crateBlue', 17.5, 1.2, -24.16, 0.5, 0.4, 0.5);
      this.bx('crateBlue', 17.5, 1.54, -24.18, 0.46, 0.34, 0.44);
      this.bx('crateCream', 17.98, 1.19, -24.14, 0.44, 0.36, 0.44);
    }

    // pines around the tower base
    this.tree(11.2, -27.0, 8.4, 2.6, true);
    this.tree(19.0, -26.9, 9.6, 3.2, true);
    this.tree(17.35, -22.55, 6.2, 2.0, true);
  }

  /* ---------------- 7. utility poles + sagging wires ---------------- */

  private buildPoles(): void {
    const poles: number[] = [-22.4, -0.55, 20.23, 26.8, 36.45];
    const pz = -10.95;
    const wireTopY = 9.52;
    const wireLowY = 8.9;

    for (const x of poles) {
      this.bx('stone', x, 1.12, pz, 0.46, 0.24, 0.46);
      this.add('pole', new THREE.CylinderGeometry(0.09, 0.15, 8.5, 8).translate(x, 5.25, pz));
      // crossarms + braces + insulators
      this.bx('trimDark', x, 9.36, pz, 1.92, 0.12, 0.14);
      this.bx('trimDark', x, 8.74, pz, 1.5, 0.1, 0.12);
      this.add('trimDark', beamGeo([x, 8.84, pz], [x - 0.62, 9.31, pz], 0.045, 0.045));
      this.add('trimDark', beamGeo([x, 8.84, pz], [x + 0.62, 9.31, pz], 0.045, 0.045));
      for (const ox of [-0.68, -0.32, 0.32, 0.68]) {
        this.add('trimWhite', new THREE.CylinderGeometry(0.04, 0.055, 0.13, 6).translate(x + ox, 9.48, pz));
        this.add('trimWhite', new THREE.SphereGeometry(0.045, 6, 5).translate(x + ox, 9.56, pz));
      }
      for (const ox of [-0.52, 0.52]) {
        this.add('trimWhite', new THREE.CylinderGeometry(0.038, 0.05, 0.12, 6).translate(x + ox, 8.85, pz));
        this.add('trimWhite', new THREE.SphereGeometry(0.042, 6, 5).translate(x + ox, 8.93, pz));
      }
      // pole bands
      this.bx('metalDark', x, 7.0, pz, 0.31, 0.07, 0.31);
      this.bx('metalDark', x, 5.2, pz, 0.33, 0.07, 0.33);
    }

    // transformer cans on three poles
    for (const x of [-22.4, -0.55, 20.23]) {
      this.bx('metalDark', x + 0.34, 8.08, pz, 0.62, 0.08, 0.08);
      this.add('metal', new THREE.CylinderGeometry(0.21, 0.21, 0.62, 10).translate(x + 0.44, 7.68, pz));
      this.add('metalDark', new THREE.CylinderGeometry(0.23, 0.23, 0.08, 10).translate(x + 0.44, 7.99, pz));
      this.add('metalDark', new THREE.CylinderGeometry(0.05, 0.05, 0.16, 6).translate(x + 0.44, 8.08, pz));
      this.add('metalDark', new THREE.CylinderGeometry(0.04, 0.04, 0.34, 6).translate(x + 0.2, 7.92, pz));
    }

    // sagging wires (tube polylines)
    const wire = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      yA: number,
      yB: number,
      off: number,
      sag: number,
      r: number,
    ): void => {
      const pts: THREE.Vector3[] = [];
      const n = 18;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = ax + off + (bx - ax) * t;
        const y = yA + (yB - yA) * t - 4 * sag * t * (1 - t);
        const z = az + (bz - az) * t;
        pts.push(new THREE.Vector3(x, y, z));
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 26, r, 4, false);
      this.add('wire', g);
    };

    for (let i = 0; i < poles.length - 1; i++) {
      const ax = poles[i];
      const bx = poles[i + 1];
      const span = bx - ax;
      const sag = 0.28 + span * 0.032;
      for (const off of [-0.68, -0.32, 0.32, 0.68]) wire(ax, pz, bx, pz, wireTopY, wireTopY, off, sag, 0.032);
      for (const off of [-0.52, 0.52]) wire(ax, pz, bx, pz, wireLowY, wireLowY, off, sag * 0.82, 0.026);
    }

    // service drops to the eaves / facades
    wire(-22.4, pz, -19.98, -11.08, 9.0, 6.42, 0, 0.2, 0.018);
    wire(-0.55, pz, -1.94, -10.56, 8.95, 6.72, 0, 0.16, 0.018);
    wire(20.23, pz, 21.7, -10.88, 9.0, 6.36, 0, 0.14, 0.018);
    wire(20.23, pz, 20.0, -10.55, 9.0, 7.15, 0, 0.12, 0.016);
    wire(26.8, pz, 27.55, -10.68, 9.0, 6.2, 0, 0.13, 0.018);
  }

  /* ---------------- 8. merge bins, register lit states ---------------- */

  private finalize(): void {
    for (const [key, b] of this.bins) {
      if (!b.geos.length) continue;
      const merged = mergeGeometries(b.geos.map(nonIndexed), false);
      if (!merged) {
        console.warn('town: failed to merge bin', key);
        continue;
      }
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.name = 'town-' + key;
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      if (b.outline) addOutline(mesh, 0.064, PALETTE.ink);
      b.geos.length = 0;
    }

    const litBin = (key: string, kind: LitKind): void => {
      const b = this.bins.get(key);
      if (!b) return;
      this.lit.push({ mat: b.mat as THREE.MeshBasicMaterial, base: new THREE.Color(MATSPEC[key].color), kind });
    };
    litBin('glassWarmA', 'win');
    litBin('glassWarmB', 'win');
    litBin('glassWarmC', 'win');
    litBin('glassDark', 'dark');
    litBin('bulb', 'bulb');

    // safe day-time defaults before the first update() call
    for (const l of this.lit) {
      const f = l.kind === 'win' ? 0.16 : l.kind === 'interior' ? 0.2 : l.kind === 'sign' ? 0.82 : l.kind === 'lamp' ? 0.85 : l.kind === 'bulb' ? 0.5 : 1.1;
      l.mat.color.copy(l.base).multiplyScalar(f);
    }
    for (const g of this.glows) (g.spr.material as THREE.SpriteMaterial).opacity = 0;
  }

  /* ---------------- 9. per-frame state (lights, snow, sway) ---------------- */

  update(env: Environment, time: number, dt: number, camera?: THREE.Camera): void {
    void dt;
    void camera;
    const wg = clamp(env.windowGlow, 0, 1.5);
    const lg = clamp(env.lampGlow, 0, 1.5);
    const dg = clamp(env.daylight, 0, 1);

    // lit glass, glowing interiors, self-lit signs / lanterns
    for (const l of this.lit) {
      let f: number;
      switch (l.kind) {
        case 'win':
          f = 0.16 + wg * 1.25;
          break;
        case 'interior':
          f = 0.2 + wg * 1.18;
          break;
        case 'sign':
          f = 0.82 + lg * 0.36;
          break;
        case 'lamp':
          f = 0.85 + lg * 0.45;
          break;
        case 'bulb':
          f = 0.5 + lg * 0.8;
          break;
        default:
          f = 0.45 + dg * 0.65;
          break;
      }
      l.mat.color.copy(l.base).multiplyScalar(f);
    }

    // snow settles on tiled roofs and cloth awnings (ribs stay dark)
    const sc = clamp(env.snowCover, 0, 1);
    for (const s of this.snowMats) {
      s.mat.color.copy(s.base).lerp(SNOW, clamp(sc * s.amt, 0, 1));
    }

    // additive halos breathe a little with the lamps
    for (const g of this.glows) {
      const m = g.spr.material as THREE.SpriteMaterial;
      m.opacity = g.base * lg * (0.88 + 0.12 * Math.sin(time * 2.1 + g.phase));
    }

    // noren, banners, flags and the bell sway in the sea breeze
    const wind = clamp(0.4 + 0.7 * env.wind, 0.25, 1.5);
    for (const s of this.swayers) {
      s.obj.rotation.x = Math.sin(time * s.speed + s.phase) * s.amp * wind;
    }
  }
}

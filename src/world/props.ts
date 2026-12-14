/**
 * PropsSystem — the lived-in layer of 潮風漁港 (Shiokaze Fishing Port).
 *
 * Loose harbor life: Showa-style gooseneck street lamps along the quay, kanji
 * paper lanterns along the pier, wooden crates & styrofoam fish boxes, barrels,
 * baskets, buoys, rope coils, a net-drying rack, a fish barrow, a retro vending
 * machine, post box, bicycle, traffic cones, freestanding wooden signs, potted
 * plants, a life-ring post, benches — and seagulls wheeling over the harbor.
 *
 * Everything is built synchronously from merged, vertex-coloured toon geometry
 * (deterministic seed), grounded on the quay (y=1.0) or pier deck (y=1.35).
 * Night lighting + weather response happens in update(): lantern glass / paper,
 * glow sprites, 4 point lights (3 quay lamps + 1 pier lantern), vending panel,
 * snow caps, wind sway and the gull animation. No per-frame allocations.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment } from '../core/env';
import { toonMat, basicMat, addOutline } from '../core/toon';
import {
  makeCanvasTexture,
  makeGlowSprite,
  mulberry32,
  roundRect,
  TAU,
  JP_SERIF,
  JP_SANS,
  JP_ROUND,
} from '../core/utils';

/* ------------------------------------------------------------------ */
/* Ground heights + palette shortcuts                                  */
/* ------------------------------------------------------------------ */

const QY = 1.0; // quay promenade top
const PY = 1.35; // pier deck top

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const COL = {
  ink: '#2b2438',
  teal: '#27464c',
  tealD: '#1c343a',
  tealL: '#39626a',
  brass: '#c9a259',
  stone: '#8c8b83',
  stoneL: '#bdb8aa',
  stoneD: '#6c6d6e',
  wood: '#b48558',
  woodL: '#cfa271',
  woodLL: '#ddb98a',
  woodD: '#7c5838',
  woodDeep: '#5b3f2c',
  woodRed: '#a2673f',
  metal: '#5a6470',
  metalD: '#3a434d',
  metalL: '#aab2ba',
  red: '#d9433a',
  redD: '#a8362e',
  orange: '#f08a3c',
  yellow: '#f2c84b',
  cream: '#f2e9d8',
  white: '#f5f1e8',
  foam: '#e8eef0',
  foamBlue: '#7fb5cc',
  foamBlueD: '#2e7096',
  rope: '#c0a070',
  ropeD: '#9d7e52',
  ropeLL: '#d8bd8c',
  net: '#28565b',
  netD: '#1a3d42',
  green: '#4f8a5b',
  greenL: '#7fb16a',
  greenD: '#2f5c43',
  pine: '#2f5d4a',
  terracotta: '#b9694a',
  terracottaD: '#96543a',
  ceramic: '#3c6f86',
  ceramicD: '#2c5568',
  soil: '#3b2c22',
  pink: '#f2a7b8',
  fishSilver: '#a9c4d2',
  fishBlue: '#7fa8bf',
  fishCoral: '#ef8f6d',
  ice: '#dff1f9',
  dark: '#23262c',
  glowWarm: '#ffb45c',
  glowHot: '#fff0cc',
} as const;

/* ------------------------------------------------------------------ */
/* Tiny geometry helpers                                               */
/* ------------------------------------------------------------------ */

type Vec3 = [number, number, number];
type ColorSpec = THREE.ColorRepresentation | ((x: number, y: number, z: number) => THREE.ColorRepresentation);

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);

function composeMatrix(p: Vec3, r: Vec3 = [0, 0, 0], s: Vec3 | number = 1): THREE.Matrix4 {
  _e.set(r[0], r[1], r[2], 'XYZ');
  _q.setFromEuler(_e);
  const sv = typeof s === 'number' ? _vA.set(s, s, s) : _vA.set(s[0], s[1], s[2]);
  return new THREE.Matrix4().compose(_vB.set(p[0], p[1], p[2]), _q, sv);
}

/**
 * Accumulates many primitive geometries into one vertex-coloured BufferGeometry.
 * All pieces get `position / normal / uv / color` so they merge cleanly.
 */
class GeoBatch {
  private parts: THREE.BufferGeometry[] = [];

  addMatrix(geo: THREE.BufferGeometry, color: ColorSpec, m: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    g.clearGroups();
    const pos = g.attributes.position;
    const n = pos.count;
    const cols = new Float32Array(n * 3);
    if (typeof color === 'function') {
      for (let i = 0; i < n; i++) {
        const c = new THREE.Color(color(pos.getX(i), pos.getY(i), pos.getZ(i)));
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
    } else {
      const c = new THREE.Color(color);
      for (let i = 0; i < n; i++) {
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.parts.push(g);
    return this;
  }

  add(geo: THREE.BufferGeometry, color: ColorSpec, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0], s: Vec3 | number = 1): this {
    return this.addMatrix(geo, color, composeMatrix(p, r, s));
  }

  box(w: number, h: number, d: number, color: ColorSpec, p: Vec3, r: Vec3 = [0, 0, 0]): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, p, r);
  }

  cyl(rt: number, rb: number, h: number, seg: number, color: ColorSpec, p: Vec3, r: Vec3 = [0, 0, 0]): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, p, r);
  }

  sphere(r: number, color: ColorSpec, p: Vec3, s: Vec3 | number = 1, seg = 10): this {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.72))), color, p, [0, 0, 0], s);
  }

  torus(R: number, tube: number, color: ColorSpec, p: Vec3, r: Vec3 = [0, 0, 0], radial = 6, tubular = 16, arc = TAU): this {
    return this.add(new THREE.TorusGeometry(R, tube, radial, tubular, arc), color, p, r);
  }

  /** Cylinder bar between two points (frame tubes, braces, ropes). */
  bar(a: Vec3, b: Vec3, radius: number, color: ColorSpec, seg = 6): this {
    _vA.set(a[0], a[1], a[2]);
    _vB.set(b[0], b[1], b[2]);
    const dir = new THREE.Vector3().subVectors(_vB, _vA);
    const len = dir.length();
    if (len < 1e-5) return this;
    const geo = new THREE.CylinderGeometry(radius, radius, len, seg, 1);
    _q.setFromUnitVectors(_up, dir.normalize());
    const mid = new THREE.Vector3().addVectors(_vA, _vB).multiplyScalar(0.5);
    const m = new THREE.Matrix4().compose(mid, _q, new THREE.Vector3(1, 1, 1));
    return this.addMatrix(geo, color, m);
  }

  build(): THREE.BufferGeometry {
    if (this.parts.length === 0) throw new Error('GeoBatch: nothing to build');
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (!merged) throw new Error('GeoBatch: mergeGeometries failed');
    return merged;
  }
}

interface MeshOpts {
  outline?: number;
  outlineColor?: THREE.ColorRepresentation;
  cast?: boolean;
  receive?: boolean;
  noOutline?: boolean;
}

function meshOf(batch: GeoBatch, mat: THREE.Material, opts: MeshOpts = {}): THREE.Mesh {
  const geo = batch.build();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  if (opts.noOutline) mesh.userData.noOutline = true;
  else if (opts.outline) addOutline(mesh, opts.outline, opts.outlineColor ?? COL.ink);
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Canvas textures                                                     */
/* ------------------------------------------------------------------ */

function texOf(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  wrap: THREE.Wrapping = THREE.ClampToEdgeWrapping,
): THREE.CanvasTexture {
  return makeCanvasTexture(w, h, draw, { anisotropy: 8, wrap });
}

/** Draw Japanese characters one by one so we don't depend on ctx.letterSpacing. */
function drawSpaced(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  font: string,
  color: string,
  spacing: number,
  sx = 1,
): void {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const n = text.length;
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(cx + (i - (n - 1) / 2) * spacing, cy);
    ctx.scale(sx, 1);
    ctx.fillText(text[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** Wood-board background with grain + border. */
function drawBoard(ctx: CanvasRenderingContext2D, w: number, h: number, light = '#eddfbf', dark = '#d9c69e', border = 12): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, light);
  g.addColorStop(0.55, light);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  for (let i = 0; i < 22; i++) {
    const y = (i * 41 + 13) % h;
    ctx.strokeStyle = `rgba(112,78,42,${0.05 + (i % 3) * 0.03})`;
    ctx.lineWidth = 1 + (i % 2);
    ctx.beginPath();
    for (let x = 0; x <= w; x += 48) {
      const yy = y + Math.sin(x * 0.012 + i * 1.7) * 3.6;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
  if (border > 0) {
    ctx.strokeStyle = COL.ink;
    ctx.lineWidth = border;
    ctx.strokeRect(border / 2, border / 2, w - border, h - border);
  }
}

function makeHarborSignTexture(): THREE.CanvasTexture {
  return texOf(1024, 256, (ctx, w, h) => {
    drawBoard(ctx, w, h, '#f4e8ca', '#e2cfa6', 14);
    ctx.strokeStyle = COL.redD;
    ctx.lineWidth = 4;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    // wave curls at the left
    ctx.strokeStyle = '#2e7f86';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let x = 52; x <= 132; x += 4) {
        const y = 96 + k * 28 + Math.sin(x * 0.19 + k) * 9;
        if (x === 52) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(112, 168, 12, 0, Math.PI * 1.4);
    ctx.stroke();
    // main title
    drawSpaced(ctx, '潮風漁港', w / 2 + 26, h / 2 - 22, `900 140px ${JP_SERIF}`, COL.ink, 176);
    // english subtitle
    ctx.font = `700 27px ${JP_SANS}`;
    ctx.fillStyle = '#3a3348';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S H I O K A Z E   F I S H I N G   P O R T', w / 2 + 24, h - 62);
    // red seal
    ctx.fillStyle = '#c8462f';
    roundRect(ctx, 884, 68, 78, 78, 12);
    ctx.fill();
    ctx.fillStyle = '#fbf4e6';
    ctx.font = `900 54px ${JP_SERIF}`;
    ctx.fillText('港', 923, 108);
  });
}

function makePierSignTexture(): THREE.CanvasTexture {
  return texOf(256, 768, (ctx, w, h) => {
    drawBoard(ctx, w, h, '#f0e2c2', '#dcc79c', 12);
    ctx.strokeStyle = COL.redD;
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    drawSpaced(ctx, '潮', 128, 96, `900 128px ${JP_SERIF}`, COL.ink, 0);
    drawSpaced(ctx, '風', 128, 234, `900 128px ${JP_SERIF}`, COL.ink, 0);
    drawSpaced(ctx, '桟', 128, 372, `900 128px ${JP_SERIF}`, COL.ink, 0);
    drawSpaced(ctx, '橋', 128, 510, `900 128px ${JP_SERIF}`, COL.ink, 0);
    // seal
    ctx.fillStyle = '#c8462f';
    roundRect(ctx, 92, 606, 72, 72, 10);
    ctx.fill();
    ctx.fillStyle = '#fbf4e6';
    ctx.font = `900 48px ${JP_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('汐', 128, 643);
    ctx.fillStyle = '#3a3348';
    ctx.font = `700 19px ${JP_SANS}`;
    ctx.fillText('S H I O K A Z E   P I E R', 128, 722);
  });
}

function makeArrowBoardTexture(): THREE.CanvasTexture {
  return texOf(512, 160, (ctx, w, h) => {
    drawBoard(ctx, w, h, '#f0e2c2', '#dcc79c', 10);
    drawSpaced(ctx, '遊歩道', 196, h / 2 - 2, `900 76px ${JP_SERIF}`, COL.ink, 82);
    // hand-drawn arrow →
    ctx.strokeStyle = COL.ink;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(368, h / 2);
    ctx.lineTo(456, h / 2);
    ctx.moveTo(424, h / 2 - 28);
    ctx.lineTo(456, h / 2);
    ctx.lineTo(424, h / 2 + 28);
    ctx.stroke();
  });
}

/** Warm washi paper lantern with a single big kanji + ribs. */
function makeLanternTexture(kanji: string, inkColor: string): THREE.CanvasTexture {
  return texOf(384, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f2d59c');
    g.addColorStop(0.35, '#fbe9c0');
    g.addColorStop(0.68, '#f8e2b2');
    g.addColorStop(1, '#eccb90');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // paper ribs
    for (let y = 14; y < h; y += 17) {
      ctx.strokeStyle = 'rgba(128, 86, 44, 0.26)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // top & bottom lacquer bands
    ctx.fillStyle = '#7c2f27';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
    ctx.fillStyle = 'rgba(255,230,180,0.5)';
    ctx.fillRect(0, 12, w, 3);
    ctx.fillRect(0, h - 15, w, 3);
    // kanji — compressed horizontally so it reads square on the lathe
    ctx.save();
    ctx.translate(w / 2, h / 2 - 4);
    ctx.scale(0.62, 1);
    ctx.font = `900 150px ${JP_SERIF}`;
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kanji, 0, 0);
    ctx.restore();
    // small red seal
    ctx.fillStyle = '#b83b2d';
    roundRect(ctx, w - 70, h - 66, 32, 32, 5);
    ctx.fill();
    ctx.fillStyle = '#f8e9c8';
    ctx.font = `700 22px ${JP_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('汐', w - 54, h - 49);
  });
}

function makeFishLabelTexture(text: string, sub: string, bg = '#2a6690'): THREE.CanvasTexture {
  return texOf(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = bg;
    roundRect(ctx, 8, 26, w - 16, h - 52, 34);
    ctx.fill();
    ctx.strokeStyle = '#eaf4f9';
    ctx.lineWidth = 7;
    roundRect(ctx, 22, 40, w - 44, h - 80, 26);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f7fbfd';
    ctx.font = `900 ${text.length > 2 ? 104 : 122}px ${JP_SANS}`;
    ctx.fillText(text, w / 2, h / 2 - 16);
    ctx.font = `700 28px ${JP_SANS}`;
    ctx.fillStyle = '#b6d9ea';
    ctx.fillText(sub, w / 2, h - 62);
  });
}

/** Fine dark-teal fishing net over transparency (for the drying rack). */
function makeNetTexture(): THREE.CanvasTexture {
  return texOf(
    512,
    256,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const step = 26;
      ctx.lineCap = 'round';
      // diagonal netting
      ctx.strokeStyle = '#1e4b51';
      ctx.lineWidth = 4.2;
      for (let k = -h; k < w + h; k += step) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + h, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(k, h);
        ctx.lineTo(k + h, 0);
        ctx.stroke();
      }
      // knots
      ctx.fillStyle = '#2f6a6d';
      for (let y = 0; y <= h; y += step) {
        for (let x = ((y / step) % 2 === 0 ? 0 : step / 2); x <= w; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 3.4, 0, TAU);
          ctx.fill();
        }
      }
      // thicker border rope
      ctx.strokeStyle = '#183c41';
      ctx.lineWidth = 12;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      // a couple of tan repair patches
      ctx.fillStyle = 'rgba(190, 150, 96, 0.85)';
      roundRect(ctx, 318, 112, 46, 38, 6);
      ctx.fill();
      roundRect(ctx, 86, 60, 38, 30, 6);
      ctx.fill();
    },
    THREE.RepeatWrapping,
  );
}

/** Vending machine front: brand header + 3 shelves of drinks + price tags. */
function makeVendingTexture(): THREE.CanvasTexture {
  return texOf(512, 776, (ctx, w, h) => {
    // body background
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#dcecf5');
    bg.addColorStop(1, '#eef6fa');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // header
    ctx.fillStyle = '#235a78';
    ctx.fillRect(0, 0, w, 120);
    ctx.fillStyle = '#e0503a';
    ctx.fillRect(0, 112, w, 8);
    // logo roundel
    ctx.fillStyle = '#f6f1e4';
    ctx.beginPath();
    ctx.arc(58, 58, 36, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#e0503a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(58, 66, 21, Math.PI * 0.15, Math.PI * 1.05);
    ctx.stroke();
    ctx.fillStyle = '#235a78';
    ctx.beginPath();
    ctx.arc(64, 48, 8, 0, TAU);
    ctx.fill();
    // brand title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fbf4e6';
    ctx.font = `900 56px ${JP_SERIF}`;
    ctx.fillText('潮風飲料', 278, 50);
    ctx.font = `700 19px ${JP_SANS}`;
    ctx.fillStyle = '#a9d2e4';
    ctx.fillText('S H I O K A Z E   D R I N K', 278, 94);

    const rows: { colors: string[]; labels: string[]; hot: boolean[] }[] = [
      {
        colors: ['#f29a3c', '#8fbf4f', '#b98a55', '#e0503a', '#4aa6d8', '#6b4a3a'],
        labels: ['みかん', '緑茶', '麦茶', 'コーラ', '水', '珈琲'],
        hot: [false, false, false, false, false, true],
      },
      {
        colors: ['#4aa6d8', '#7fcbe8', '#f08a3c', '#e0503a', '#f2c84b', '#7fbf6a'],
        labels: ['水', 'ソーダ', 'オレンジ', 'コーラ', 'レモン', '緑茶'],
        hot: [false, false, false, false, false, true],
      },
      {
        colors: ['#f2e6cc', '#c96a4a', '#6a9fd0', '#f2c84b', '#9ac86a', '#d9433a'],
        labels: ['ミルク', '紅茶', 'サイダー', 'はちみつ', 'メロン', 'いちご'],
        hot: [true, true, false, false, false, false],
      },
    ];

    const rowTop = 140;
    const rowH = 154;
    for (let r = 0; r < 3; r++) {
      const y0 = rowTop + r * rowH;
      // shelf interior
      ctx.fillStyle = r % 2 === 0 ? '#f6fbfd' : '#eaf4f9';
      roundRect(ctx, 16, y0, w - 32, rowH - 10, 12);
      ctx.fill();
      ctx.strokeStyle = '#b9d4e2';
      ctx.lineWidth = 3;
      roundRect(ctx, 16, y0, w - 32, rowH - 10, 12);
      ctx.stroke();

      for (let i = 0; i < 6; i++) {
        const cx = 56 + i * 80;
        const col = rows[r].colors[i];
        const label = rows[r].labels[i];
        const hot = rows[r].hot[i];
        const bt = y0 + 14;
        const bh = 88;
        // bottle vs can silhouette
        if (i % 2 === 1 && r !== 1) {
          // bottle
          ctx.fillStyle = col;
          roundRect(ctx, cx - 17, bt + 24, 34, bh - 24, 9);
          ctx.fill();
          roundRect(ctx, cx - 12, bt + 6, 24, 24, 6);
          ctx.fill();
          ctx.fillStyle = '#f6f1e4';
          ctx.fillRect(cx - 10, bt, 20, 8);
        } else {
          // can
          const g = ctx.createLinearGradient(cx - 23, 0, cx + 23, 0);
          g.addColorStop(0, col);
          g.addColorStop(0.32, '#ffffff');
          g.addColorStop(0.45, col);
          g.addColorStop(1, col);
          ctx.fillStyle = g;
          roundRect(ctx, cx - 23, bt, 46, bh, 10);
          ctx.fill();
          ctx.fillStyle = '#d7dee4';
          roundRect(ctx, cx - 21, bt - 1, 42, 8, 4);
          ctx.fill();
        }
        // label band
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        roundRect(ctx, cx - 19, bt + 36, 38, 30, 6);
        ctx.fill();
        ctx.fillStyle = '#2b3a44';
        ctx.font = `700 ${label.length > 3 ? 13 : 16}px ${JP_SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, bt + 52);

        // price
        ctx.fillStyle = '#ffffff';
        roundRect(ctx, cx - 26, y0 + 110, 52, 17, 5);
        ctx.fill();
        ctx.fillStyle = '#235a78';
        ctx.font = `700 13px ${JP_SANS}`;
        ctx.fillText('¥130', cx, y0 + 119);
        // hot / cold button
        ctx.fillStyle = hot ? '#e0503a' : '#2f86b8';
        roundRect(ctx, cx - 17, y0 + 131, 34, 10, 5);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 9px ${JP_SANS}`;
        ctx.fillText(hot ? 'HOT' : 'COLD', cx, y0 + 136.5);
      }
    }

    // footer panel: coins / notes / pickup hints
    const fy = rowTop + 3 * rowH + 4;
    ctx.fillStyle = '#235a78';
    roundRect(ctx, 16, fy + 2, w - 32, h - fy - 18, 14);
    ctx.fill();
    ctx.fillStyle = '#fbf4e6';
    ctx.font = `900 28px ${JP_ROUND}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('つめた〜い', 36, fy + 38);
    ctx.fillStyle = '#ffcf6a';
    ctx.fillText('あったか〜い', 218, fy + 38);
    ctx.fillStyle = '#a9d2e4';
    ctx.font = `700 16px ${JP_SANS}`;
    ctx.fillText('COIN  ¥10  ¥50  ¥100  ¥500  /  BILL', 36, fy + 76);
    ctx.fillStyle = '#e0503a';
    roundRect(ctx, 36, fy + 92, 70, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#fbf4e6';
    ctx.font = `700 13px ${JP_SANS}`;
    ctx.fillText('¥130', 52, fy + 103);
    // coin slot
    ctx.fillStyle = '#162c3a';
    roundRect(ctx, w - 92, fy + 22, 52, 86, 10);
    ctx.fill();
    ctx.fillStyle = '#d7dee4';
    roundRect(ctx, w - 80, fy + 34, 28, 6, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w - 66, fy + 62, 9, 0, TAU);
    ctx.fillStyle = '#f2c84b';
    ctx.fill();
    ctx.fillRect(w - 72, fy + 80, 12, 18);
  });
}

function makePostPlateTexture(): THREE.CanvasTexture {
  return texOf(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f7f2e4';
    roundRect(ctx, 4, 4, w - 8, h - 8, 26);
    ctx.fill();
    ctx.strokeStyle = '#c8462f';
    ctx.lineWidth = 10;
    roundRect(ctx, 14, 14, w - 28, h - 28, 20);
    ctx.stroke();
    ctx.fillStyle = '#b83b2d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 118px ${JP_SERIF}`;
    ctx.fillText('郵便', w / 2, h / 2 - 14);
    ctx.fillStyle = '#3a3348';
    ctx.font = `700 24px ${JP_SANS}`;
    ctx.fillText('P O S T', w / 2, h - 46);
  });
}

function makePostTimesTexture(): THREE.CanvasTexture {
  return texOf(320, 200, (ctx, w, h) => {
    ctx.fillStyle = '#f7f2e4';
    roundRect(ctx, 3, 3, w - 6, h - 6, 14);
    ctx.fill();
    ctx.strokeStyle = '#3a3348';
    ctx.lineWidth = 5;
    roundRect(ctx, 9, 9, w - 18, h - 18, 10);
    ctx.stroke();
    ctx.fillStyle = '#3a3348';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 30px ${JP_SANS}`;
    ctx.fillText('取 集 時 間', w / 2, 46);
    ctx.fillStyle = '#b83b2d';
    ctx.font = `900 52px ${JP_SANS}`;
    ctx.fillText('10時 ・ 16時', w / 2, 108);
    ctx.fillStyle = '#3a3348';
    ctx.font = `700 20px ${JP_SANS}`;
    ctx.fillText('潮風漁港 郵便局', w / 2, 162);
  });
}

/** Simple flat wing: swept, tapered, grey → dark tip, lying in the XZ plane. */
function makeWingGeometry(): THREE.BufferGeometry {
  const sec: { x: number; lead: number; trail: number; color: string }[] = [
    { x: 0.0, lead: 0.17, trail: -0.19, color: '#d5dbe1' },
    { x: 0.24, lead: 0.17, trail: -0.17, color: '#bcc5cf' },
    { x: 0.52, lead: 0.07, trail: -0.15, color: '#8e9aaa' },
    { x: 0.8, lead: -0.02, trail: -0.13, color: '#4d5868' },
    { x: 1.0, lead: -0.08, trail: -0.14, color: '#2a313c' },
  ];
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const push = (x: number, z: number, color: string) => {
    pos.push(x, 0, z);
    nrm.push(0, 1, 0);
    uv.push(x, z);
    c.set(color);
    col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < sec.length - 1; i++) {
    const a = sec[i];
    const b = sec[i + 1];
    // two triangles per quad (top + bottom share the same geometry; material is DoubleSide)
    push(a.x, a.lead, a.color);
    push(b.x, b.lead, b.color);
    push(a.x, a.trail, a.color);
    push(b.x, b.lead, b.color);
    push(b.x, b.trail, b.color);
    push(a.x, a.trail, a.color);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/* ------------------------------------------------------------------ */
/* Bookkeeping                                                         */
/* ------------------------------------------------------------------ */

interface GlowEntry {
  sprite: THREE.Sprite;
  base: number;
  kind: 'lamp' | 'vending';
}
interface LightEntry {
  light: THREE.PointLight;
  base: number;
}
interface SwayEntry {
  obj: THREE.Object3D;
  amp: number;
  speed: number;
  phase: number;
  windK: number;
}
interface FlyGull {
  root: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  h: number;
  speed: number;
  phase: number;
  bob: number;
  flapSpeed: number;
  flapAmp: number;
}
interface PerchGull {
  root: THREE.Group;
  head: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  baseY: number;
  baseYaw: number;
  phase: number;
}
interface TintEntry {
  mat: THREE.MeshBasicMaterial;
  day: number;
  night: number;
}

type CrateTone = 'warm' | 'pale' | 'dark';

/* ------------------------------------------------------------------ */
/* PropsSystem                                                         */
/* ------------------------------------------------------------------ */

export class PropsSystem {
  readonly group = new THREE.Group();

  private rng = mulberry32(0x51a0cafe);

  // shared materials
  private readonly matFlat = toonMat('#ffffff', { vertexColors: true, flatShading: true });
  private readonly matSmooth = toonMat('#ffffff', { vertexColors: true });
  private readonly wingMat = toonMat('#ffffff', { vertexColors: true, side: THREE.DoubleSide });
  private readonly matSnow = toonMat('#f7f9fc', { transparent: true, opacity: 0 });
  private readonly quayGlassMat = basicMat('#d6cdb4');
  private readonly vendingMat = basicMat('#ffffff', { map: makeVendingTexture() });
  private readonly paperMats: THREE.MeshBasicMaterial[] = [];
  private readonly labelMats: Record<string, THREE.MeshBasicMaterial> = {};
  private readonly signMats: THREE.MeshBasicMaterial[] = [];

  // dynamic registries
  private readonly glows: GlowEntry[] = [];
  private readonly lights: LightEntry[] = [];
  private readonly sways: SwayEntry[] = [];
  private readonly flyers: FlyGull[] = [];
  private readonly perchers: PerchGull[] = [];
  private readonly tintMats: TintEntry[] = [];

  // shared geometry
  private readonly quayGlassGeo: THREE.CylinderGeometry;
  private readonly wingGeo: THREE.BufferGeometry;
  private readonly paperGeo: THREE.BufferGeometry;

  // snow overlay (one merged mesh in world coords)
  private readonly snowBatch = new GeoBatch();
  private snowMesh: THREE.Mesh | null = null;

  // palette lerp targets
  private readonly glassDay = new THREE.Color('#d6cdb4');
  private readonly glassNight = new THREE.Color('#ffe0a2').multiplyScalar(1.55);
  private readonly paperDay = new THREE.Color(0.82, 0.8, 0.76);
  private readonly paperNight = new THREE.Color('#ffe7b4').multiplyScalar(1.38);

  constructor() {
    this.group.name = 'props';

    this.quayGlassGeo = new THREE.CylinderGeometry(0.166, 0.186, 0.4, 6);
    this.wingGeo = makeWingGeometry();
    // chochin lathe: rounded paper body, 0..0.46 high
    const prof: THREE.Vector2[] = [
      new THREE.Vector2(0.085, 0.0),
      new THREE.Vector2(0.145, 0.02),
      new THREE.Vector2(0.185, 0.08),
      new THREE.Vector2(0.205, 0.17),
      new THREE.Vector2(0.21, 0.23),
      new THREE.Vector2(0.205, 0.29),
      new THREE.Vector2(0.185, 0.38),
      new THREE.Vector2(0.145, 0.44),
      new THREE.Vector2(0.085, 0.46),
    ];
    this.paperGeo = new THREE.LatheGeometry(prof, 16);

    // paper lantern materials (kanji 漁 / 港 / 灯)
    const kanji: [string, string][] = [
      ['漁', '#2b2438'],
      ['港', '#2b2438'],
      ['灯', '#b83b2d'],
    ];
    for (const [k, ink] of kanji) {
      const m = basicMat('#ffffff', { map: makeLanternTexture(k, ink) });
      m.color.copy(this.paperDay);
      m.side = THREE.FrontSide;
      this.paperMats.push(m);
    }

    this.labelMats['鮮魚'] = basicMat('#ffffff', { map: makeFishLabelTexture('鮮魚', 'FRESH FISH ・ 潮風港'), transparent: true, alphaTest: 0.2 });
    this.labelMats['潮風港'] = basicMat('#ffffff', { map: makeFishLabelTexture('潮風港', 'SHIOKAZE FISHING PORT'), transparent: true, alphaTest: 0.2 });
    for (const m of Object.values(this.labelMats)) this.tintMats.push({ mat: m, day: 1.0, night: 0.82 });

    this.vendingMat.color.setRGB(0.86, 0.87, 0.88);

    this.buildLamps();
    this.buildPierLanterns();
    this.buildClutter();
    this.buildNetRack();
    this.buildBenches();
    this.buildCart();
    this.buildVending();
    this.buildPostbox();
    this.buildBicycle();
    this.buildCones();
    this.buildSigns();
    this.buildPlants();
    this.buildLifeRing();
    this.buildGulls();
    this.finalizeSnow();
  }

  /* ------------------------------------------------------------------ */
  /* Small registration helpers                                          */
  /* ------------------------------------------------------------------ */

  private addGlow(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    size: number,
    base: number,
    softness = 0.7,
    kind: 'lamp' | 'vending' = 'lamp',
  ): THREE.Sprite {
    const s = makeGlowSprite(color, size, 0, softness);
    s.position.set(x, y, z);
    parent.add(s);
    this.glows.push({ sprite: s, base, kind });
    return s;
  }

  private addPointLight(x: number, y: number, z: number, color: THREE.ColorRepresentation, base: number, distance: number): void {
    const light = new THREE.PointLight(color, 0, distance, 2);
    light.position.set(x, y, z);
    light.castShadow = false;
    light.name = 'props-point-light';
    this.group.add(light);
    this.lights.push({ light, base });
  }

  // snow caps (world coords; merged once into a single snow material mesh)
  private snowCap(x: number, yTop: number, z: number, w: number, d: number, rotY = 0, h = 0.05): void {
    this.snowBatch.add(new THREE.BoxGeometry(w, h, d), '#ffffff', [x, yTop + h * 0.35, z], [0, rotY, 0]);
  }
  private snowDisc(x: number, yTop: number, z: number, r: number, h = 0.05): void {
    this.snowBatch.add(new THREE.CylinderGeometry(r * 0.86, r, h, 12), '#ffffff', [x, yTop + h * 0.35, z]);
  }
  private snowBall(x: number, yTop: number, z: number, r: number): void {
    this.snowBatch.add(new THREE.SphereGeometry(r, 10, 6), '#ffffff', [x, yTop + r * 0.12, z], [0, 0, 0], [1, 0.42, 1]);
  }

  private finalizeSnow(): void {
    const geo = this.snowBatch.build();
    const mesh = new THREE.Mesh(geo, this.matSnow);
    mesh.name = 'snow-caps';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.userData.noOutline = true;
    mesh.renderOrder = 2;
    this.snowMesh = mesh;
    this.group.add(mesh);
  }

  /* ------------------------------------------------------------------ */
  /* 1. Quay street lamps (Showa gooseneck + hex glass lantern)          */
  /* ------------------------------------------------------------------ */

  private makeQuayLamp(): THREE.Group {
    const g = new THREE.Group();
    const b = new GeoBatch();
    // stone footing
    b.add(new THREE.CylinderGeometry(0.27, 0.36, 0.2, 8), COL.stone, [0, 0.1, 0]);
    b.add(new THREE.CylinderGeometry(0.2, 0.27, 0.14, 8), COL.stoneL, [0, 0.27, 0]);
    b.add(new THREE.CylinderGeometry(0.1, 0.15, 0.09, 8), COL.tealD, [0, 0.385, 0]);
    // pole 0.43 → 3.13
    b.add(new THREE.CylinderGeometry(0.05, 0.078, 2.7, 8), COL.teal, [0, 1.78, 0]);
    for (const yy of [0.56, 1.62, 3.0]) b.add(new THREE.CylinderGeometry(0.095, 0.095, 0.055, 8), COL.brass, [0, yy, 0]);
    // gooseneck arm curving out toward the sea (+Z)
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 2.9, 0),
      new THREE.Vector3(0, 3.3, 0.02),
      new THREE.Vector3(0, 3.44, 0.16),
      new THREE.Vector3(0, 3.4, 0.4),
      new THREE.Vector3(0, 3.27, 0.54),
    ]);
    b.add(new THREE.TubeGeometry(curve, 16, 0.034, 6, false), COL.teal, [0, 0, 0]);
    // little scroll bracket under the arm
    b.add(new THREE.TorusGeometry(0.13, 0.022, 5, 12, Math.PI * 1.35), COL.brass, [0, 3.04, 0.15], [Math.PI / 2, 0.25, 0.55]);
    // pole finial
    b.add(new THREE.SphereGeometry(0.072, 8, 6), COL.brass, [0, 3.16, 0]);
    b.add(new THREE.ConeGeometry(0.045, 0.16, 6), COL.brass, [0, 3.27, 0]);

    const LX = 0;
    const LZ = 0.54;
    const LY = 2.82;
    // hanger + hex roof + top cap into the frame batch
    b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 6), COL.tealD, [LX, 3.23, LZ]);
    b.add(new THREE.SphereGeometry(0.048, 8, 6), COL.brass, [LX, 3.21, LZ]);
    b.add(new THREE.CylinderGeometry(0.036, 0.255, 0.14, 6), COL.tealD, [LX, 3.13, LZ]);
    b.add(new THREE.CylinderGeometry(0.19, 0.152, 0.08, 6), COL.tealD, [LX, 3.05, LZ]);
    b.add(new THREE.CylinderGeometry(0.105, 0.07, 0.07, 6), COL.tealD, [LX, 2.585, LZ]);
    b.add(new THREE.SphereGeometry(0.045, 7, 5), COL.brass, [LX, 2.525, LZ]);
    // mid band + corner mullions around the hex glass
    b.add(new THREE.CylinderGeometry(0.197, 0.197, 0.024, 6), COL.tealD, [LX, LY, LZ]);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      b.add(new THREE.BoxGeometry(0.023, 0.4, 0.023), COL.tealD, [LX + Math.sin(a) * 0.186, LY, LZ + Math.cos(a) * 0.186], [0, a, 0]);
    }
    const frame = meshOf(b, this.matFlat, { outline: 0.062 });
    frame.name = 'quay-lamp-frame';
    g.add(frame);

    const glass = new THREE.Mesh(this.quayGlassGeo, this.quayGlassMat);
    glass.position.set(LX, LY, LZ);
    glass.castShadow = false;
    glass.receiveShadow = false;
    glass.userData.noOutline = true;
    glass.name = 'quay-lamp-glass';
    g.add(glass);

    // warm halo + hot core
    this.addGlow(g, LX, LY + 0.03, LZ, COL.glowWarm, 2.95, 0.58, 0.68);
    this.addGlow(g, LX, LY + 0.03, LZ, COL.glowHot, 0.66, 0.95, 0.42);
    return g;
  }

  private buildLamps(): void {
    const lampX = [-20.0, -12.2, -0.55, 10.8, 20.2, 29.3];
    for (const x of lampX) {
      const g = this.makeQuayLamp();
      g.position.set(x, QY, -8.55);
      g.name = 'quay-lamp';
      this.group.add(g);
      // light dusting of snow on the lantern roof & pedestal
      this.snowDisc(x, QY + 3.205, -8.55 + 0.54, 0.15);
      this.snowDisc(x, QY + 0.345, -8.55, 0.25, 0.04);
    }
    // 3 warm pools on the quay: pier root left / pier root right + fish market / fish market right
    this.addPointLight(-12.2, QY + 2.72, -8.0, COL.glowWarm, 15, 15);
    this.addPointLight(-0.55, QY + 2.72, -8.0, COL.glowWarm, 17, 15);
    this.addPointLight(10.8, QY + 2.72, -8.0, COL.glowWarm, 14, 15);
  }

  /* ------------------------------------------------------------------ */
  /* 2. Pier lantern posts (wooden post + crossarm + chochin)            */
  /* ------------------------------------------------------------------ */

  private makePierLantern(side: number, texIdx: number, faceYaw: number): THREE.Group {
    const g = new THREE.Group();
    const b = new GeoBatch();
    // stone footing
    b.add(new THREE.BoxGeometry(0.38, 0.12, 0.38), COL.stone, [0, 0.06, 0]);
    b.add(new THREE.BoxGeometry(0.3, 0.08, 0.3), COL.stoneL, [0, 0.16, 0]);
    // wooden post 0.2 → 2.02
    b.add(new THREE.BoxGeometry(0.1, 1.82, 0.1), COL.woodD, [0, 1.11, 0]);
    for (const yy of [0.42, 1.28]) b.add(new THREE.BoxGeometry(0.128, 0.055, 0.128), COL.metalD, [0, yy, 0]);
    // little pitched cap
    b.add(new THREE.BoxGeometry(0.2, 0.045, 0.2), COL.tealD, [0, 2.04, 0]);
    b.add(new THREE.BoxGeometry(0.13, 0.055, 0.13), COL.tealD, [0, 2.085, 0]);
    b.add(new THREE.SphereGeometry(0.046, 7, 5), COL.brass, [0, 2.15, 0]);
    // crossarm toward the walkway
    const armY = 1.95;
    b.add(new THREE.BoxGeometry(0.72, 0.065, 0.07), COL.tealD, [side * 0.33, armY, 0]);
    b.add(new THREE.SphereGeometry(0.052, 7, 5), COL.brass, [side * 0.7, armY + 0.015, 0]);
    // diagonal brace
    b.bar([0, armY - 0.36, 0], [side * 0.35, armY - 0.035, 0], 0.022, COL.tealD, 5);
    const frame = meshOf(b, this.matFlat, { outline: 0.058 });
    frame.name = 'pier-lantern-post';
    g.add(frame);

    // hanging lantern (pivot at the arm hook so it can sway)
    const hang = new THREE.Group();
    hang.position.set(side * 0.59, armY - 0.03, 0);
    g.add(hang);

    const hb = new GeoBatch();
    hb.add(new THREE.CylinderGeometry(0.013, 0.013, 0.1, 5), COL.metalD, [0, -0.055, 0]);
    hb.add(new THREE.CylinderGeometry(0.1, 0.135, 0.05, 10), COL.ink, [0, -0.105, 0]);
    hb.add(new THREE.CylinderGeometry(0.13, 0.085, 0.045, 10), COL.ink, [0, -0.6, 0]);
    hb.add(new THREE.SphereGeometry(0.032, 6, 5), COL.brass, [0, -0.632, 0]);
    const caps = meshOf(hb, this.matFlat, { outline: 0.045, cast: false });
    caps.userData.noOutline = false;
    hang.add(caps);

    const paper = new THREE.Mesh(this.paperGeo, this.paperMats[texIdx]);
    paper.position.y = -0.57;
    paper.rotation.y = faceYaw;
    paper.castShadow = false;
    paper.receiveShadow = false;
    paper.userData.noOutline = true;
    paper.name = 'paper-lantern';
    hang.add(paper);

    // glows
    this.addGlow(hang, 0, -0.33, 0, COL.glowWarm, 1.9, 0.56, 0.68);
    this.addGlow(hang, 0, -0.33, 0, COL.glowHot, 0.52, 0.82, 0.42);

    this.sways.push({
      obj: hang,
      amp: 0.055,
      speed: 1.05 + this.rng() * 0.3,
      phase: this.rng() * TAU,
      windK: 1.0,
    });
    return g;
  }

  private buildPierLanterns(): void {
    const defs: { x: number; z: number; side: number; tex: number; face: number }[] = [
      { x: -9.25, z: 0.6, side: 1, tex: 0, face: -Math.PI / 2 }, // 漁 → faces +X (walkway)
      { x: -9.25, z: 8.8, side: 1, tex: 1, face: -Math.PI / 2 }, // 港
      { x: -9.25, z: 17.0, side: 1, tex: 2, face: -Math.PI / 2 }, // 灯
      { x: -13.25, z: 21.9, side: 1, tex: 0, face: -2.05 }, // 漁 → toward T-head centre
      { x: 2.25, z: 21.9, side: -1, tex: 1, face: 2.05 }, // 港 → toward T-head centre
    ];
    for (const d of defs) {
      const g = this.makePierLantern(d.side, d.tex, d.face);
      g.position.set(d.x, PY, d.z);
      g.name = 'pier-lantern';
      this.group.add(g);
      // snow: post cap + a strip on the arm
      this.snowCap(d.x, PY + 2.115, d.z, 0.16, 0.16);
      this.snowCap(d.x + d.side * 0.33, PY + 1.985, d.z, 0.55, 0.058);
    }
    // one cosy warm pool along the left pier edge, just short of the hero cat (−2.2, 12.2)
    this.addPointLight(-8.35, 2.95, 11.3, COL.glowWarm, 12, 11);
  }

  /* ------------------------------------------------------------------ */
  /* 3. Harbor clutter: crates, fish boxes, barrels, baskets, buoys, rope */
  /* ------------------------------------------------------------------ */

  private makeCrate(w: number, h: number, d: number, tone: CrateTone = 'warm'): THREE.Mesh {
    const tones = {
      warm: { body: COL.wood, slat: COL.woodL, frame: COL.woodD },
      pale: { body: COL.woodLL, slat: '#e8cba0', frame: '#8b6644' },
      dark: { body: '#95683f', slat: '#ab7c50', frame: COL.woodDeep },
    }[tone];
    const b = new GeoBatch();
    const bw = w - 0.075;
    const bh = h - 0.06;
    const bd = d - 0.075;
    b.box(bw, bh, bd, tones.body, [0, h / 2, 0]);
    // top planks
    const nTop = 3;
    const gap = 0.014;
    const plankD = (d - gap * (nTop - 1)) / nTop;
    for (let i = 0; i < nTop; i++) {
      const z = -d / 2 + plankD / 2 + i * (plankD + gap);
      b.box(w - 0.018, 0.034, plankD, i % 2 ? tones.slat : tones.body, [0, h - 0.017, z]);
    }
    // horizontal side slats front/back
    const ys = [0.14, h * 0.5, h - 0.14];
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        b.box(w - 0.05, 0.1, 0.028, i === 1 ? tones.slat : tones.body, [0, ys[i], sz * (d / 2 - 0.004)]);
      }
    }
    // side slats left/right
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        b.box(0.028, 0.1, d - 0.055, i === 1 ? tones.slat : tones.body, [sx * (w / 2 - 0.004), ys[i], 0]);
      }
    }
    // corner posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.box(0.07, h - 0.01, 0.07, tones.frame, [sx * (w / 2 - 0.035), (h - 0.01) / 2, sz * (d / 2 - 0.035)]);
      }
    }
    // top rim
    for (const sz of [-1, 1]) b.box(w, 0.05, 0.062, tones.frame, [0, h - 0.028, sz * (d / 2 - 0.03)]);
    for (const sx of [-1, 1]) b.box(0.062, 0.05, d - 0.12, tones.frame, [sx * (w / 2 - 0.03), h - 0.028, 0]);
    // bottom skids
    for (const sz of [-1, 1]) b.box(w * 0.92, 0.05, 0.07, tones.frame, [0, 0.025, sz * (d / 2 - 0.09)]);
    // diagonal braces front/back
    const dx = w - 0.3;
    const dy = h - 0.32;
    const dl = Math.hypot(dx, dy);
    for (const sz of [-1, 1]) {
      b.box(dl, 0.052, 0.022, tones.frame, [0, h / 2, sz * (d / 2 + 0.012)], [0, 0, Math.atan2(dy, dx) * -sz]);
    }
    const m = meshOf(b, this.matFlat, { outline: 0.058 });
    m.name = 'crate';
    return m;
  }

  private makeFishBox(opt: {
    w?: number;
    h?: number;
    d?: number;
    blue?: boolean;
    open?: boolean;
    label?: string | null;
  }): THREE.Mesh {
    const w = opt.w ?? 0.68;
    const h = opt.h ?? 0.34;
    const d = opt.d ?? 0.46;
    const base = opt.blue ? COL.foamBlue : COL.foam;
    const band = opt.blue ? '#e9eef0' : COL.foamBlueD;
    const b = new GeoBatch();
    if (opt.open) {
      // open box: floor, walls, rim, ice + fish on top
      b.box(w, 0.06, d, base, [0, 0.03, 0]);
      b.box(w, h, 0.045, base, [0, h / 2, d / 2 - 0.0225]);
      b.box(w, h, 0.045, base, [0, h / 2, -d / 2 + 0.0225]);
      b.box(0.045, h, d - 0.09, base, [-w / 2 + 0.0225, h / 2, 0]);
      b.box(0.045, h, d - 0.09, base, [w / 2 - 0.0225, h / 2, 0]);
      // rim band (slightly proud)
      b.box(w + 0.02, 0.05, 0.03, band, [0, h - 0.025, d / 2 - 0.006]);
      b.box(w + 0.02, 0.05, 0.03, band, [0, h - 0.025, -d / 2 + 0.006]);
      b.box(0.03, 0.05, d + 0.02, band, [-w / 2 + 0.006, h - 0.025, 0]);
      b.box(0.03, 0.05, d + 0.02, band, [w / 2 - 0.006, h - 0.025, 0]);
      // corner straps on the front
      for (const sx of [-1, 1]) b.box(0.05, h - 0.01, 0.014, band, [sx * (w / 2 - 0.055), h / 2, d / 2 + 0.004]);
      // ice bed
      const iy = h * 0.66;
      b.box(w - 0.11, 0.045, d - 0.11, COL.ice, [0, iy, 0]);
      for (let i = 0; i < 5; i++) {
        b.sphere(0.034 + this.rng() * 0.014, '#ffffff', [(this.rng() - 0.5) * (w - 0.22), iy + 0.036, (this.rng() - 0.5) * (d - 0.2)], [1, 0.6, 1], 6);
      }
      const fishCols = [COL.fishSilver, COL.fishBlue, COL.fishCoral, COL.fishSilver];
      for (let i = 0; i < Math.min(4, Math.floor((w - 0.16) / 0.125)); i++) {
        const fx = -w / 2 + 0.21 + i * 0.125 + (this.rng() - 0.5) * 0.02;
        const fz = (i % 2 ? 0.07 : -0.055) + (this.rng() - 0.5) * 0.03;
        const fy = iy + 0.075;
        const s = 0.82 + this.rng() * 0.22;
        b.sphere(0.1, fishCols[i], [fx, fy, fz], [1.32 * s, 0.42 * s, 0.5 * s], 8);
        b.box(0.07, 0.012, 0.085, fishCols[i], [fx - 0.122 * s, fy, fz], [0, 0.2, 0.32]);
        b.sphere(0.011, COL.dark, [fx + 0.075 * s, fy + 0.02, fz + 0.028 * s], [1, 1, 1], 5);
      }
    } else {
      // closed styrofoam box with rim band, raised lid & two straps
      b.box(w - 0.04, h - 0.075, d - 0.04, base, [0, (h - 0.075) / 2 + 0.01, 0]);
      b.box(w, 0.072, d, band, [0, h - 0.036, 0]);
      b.box(w * 0.985, 0.042, d * 0.985, band, [0, 0.021, 0]);
      b.box(w - 0.1, 0.035, d - 0.1, base, [0, h + 0.014, 0]);
      for (const sx of [-1, 1]) {
        b.box(0.07, 0.018, d + 0.004, band, [sx * w * 0.24, h + 0.034, 0]);
        b.box(0.07, h - 0.06, 0.018, band, [sx * w * 0.24, h / 2 - 0.01, d / 2 + 0.004]);
        b.box(0.07, h - 0.06, 0.018, band, [sx * w * 0.24, h / 2 - 0.01, -d / 2 - 0.004]);
      }
    }
    const mesh = meshOf(b, this.matFlat, { outline: 0.055 });
    mesh.name = opt.open ? 'fishbox-open' : 'fishbox';
    if (opt.label && this.labelMats[opt.label]) {
      const lw = Math.min(0.46, w * 0.66);
      const lm = new THREE.Mesh(new THREE.PlaneGeometry(lw, lw * 0.5), this.labelMats[opt.label]);
      lm.position.set(0, opt.open ? h * 0.46 : h * 0.48, opt.open ? d / 2 + 0.006 : d / 2 - 0.014);
      lm.castShadow = false;
      lm.receiveShadow = false;
      lm.userData.noOutline = true;
      lm.name = 'fishbox-label';
      mesh.add(lm);
    }
    return mesh;
  }

  private makeBasket(contents: 'fish' | 'mikan' | 'empty'): THREE.Mesh {
    const b = new GeoBatch();
    const prof = [
      [0.145, 0],
      [0.18, 0.02],
      [0.215, 0.1],
      [0.242, 0.22],
      [0.258, 0.3],
      [0.272, 0.34],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    b.add(new THREE.LatheGeometry(prof, 12), '#bb8c51', [0, 0, 0]);
    b.torus(0.19, 0.02, '#85623a', [0, 0.085, 0], [Math.PI / 2, 0, 0], 5, 14);
    b.torus(0.247, 0.022, '#8f6a3e', [0, 0.245, 0], [Math.PI / 2, 0, 0], 5, 14);
    b.torus(0.27, 0.024, '#755430', [0, 0.338, 0], [Math.PI / 2, 0, 0], 5, 14);
    // handle arch (XY plane)
    b.torus(0.252, 0.022, '#7d5b36', [0, 0.33, 0], [0, 0, 0], 5, 12, Math.PI);
    // dark interior
    b.cyl(0.235, 0.2, 0.04, 12, '#403022', [0, 0.25, 0]);
    if (contents === 'mikan') {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3 + 0.3;
        const rr = i === 0 ? 0 : 0.105;
        b.sphere(0.062, i % 2 ? '#f2913c' : '#f2a24a', [Math.cos(a) * rr, 0.305 + (i === 0 ? 0.06 : 0), Math.sin(a) * rr], [1, 0.92, 1], 9);
      }
      b.box(0.05, 0.012, 0.028, COL.greenD, [0.02, 0.36, 0.02], [0, 0.3, 0.3]);
    } else if (contents === 'fish') {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + 0.4;
        const rr = i === 0 ? 0 : 0.1;
        const fx = Math.cos(a) * rr;
        const fz = Math.sin(a) * rr;
        const c = [COL.fishSilver, COL.fishBlue, COL.fishCoral][i];
        b.sphere(0.085, c, [fx, 0.3 + i * 0.015, fz], [0.62, 0.4, 1.25], 8);
        b.box(0.055, 0.012, 0.07, c, [fx, 0.3 + i * 0.015, fz + 0.12], [0.3, 0, 0]);
      }
    }
    const m = meshOf(b, this.matSmooth, { outline: 0.052 });
    m.name = 'basket';
    return m;
  }

  private makeBarrel(r = 0.27, h = 0.74, tone: 'warm' | 'dark' = 'warm'): THREE.Mesh {
    const b = new GeoBatch();
    const body = tone === 'dark' ? '#7f5836' : '#a47147';
    const bodyD = tone === 'dark' ? '#654529' : '#8a5d3c';
    const pts: THREE.Vector2[] = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(r * 0.8, 0),
      new THREE.Vector2(r * 0.92, 0.06),
      new THREE.Vector2(r * 1.0, 0.2),
      new THREE.Vector2(r * 1.03, 0.37),
      new THREE.Vector2(r * 1.0, 0.54),
      new THREE.Vector2(r * 0.92, 0.67),
      new THREE.Vector2(r * 0.82, h - 0.02),
      new THREE.Vector2(r * 0.8, h),
      new THREE.Vector2(0, h),
    ];
    b.add(new THREE.LatheGeometry(pts, 14), body, [0, 0, 0]);
    b.torus(r * 0.94, 0.022, COL.metalD, [0, 0.12, 0], [Math.PI / 2, 0, 0], 5, 16);
    b.torus(r * 1.02, 0.024, COL.metalD, [0, 0.37, 0], [Math.PI / 2, 0, 0], 5, 16);
    b.torus(r * 0.94, 0.022, COL.metalD, [0, 0.63, 0], [Math.PI / 2, 0, 0], 5, 16);
    b.cyl(r * 0.74, r * 0.74, 0.025, 14, bodyD, [0, h - 0.012, 0]);
    b.cyl(0.035, 0.042, 0.03, 8, COL.metalD, [r * 0.35, h + 0.006, 0.05]);
    const m = meshOf(b, this.matFlat, { outline: 0.06 });
    m.name = 'barrel';
    return m;
  }

  private makeBuoy(colA: string, colB: string, r = 0.24): THREE.Mesh {
    const b = new GeoBatch();
    b.sphere(r, colA, [0, r, 0], [1, 0.95, 1], 14);
    b.torus(r * 0.995, r * 0.19, colB, [0, r, 0], [Math.PI / 2, 0, 0], 6, 18);
    b.torus(r * 0.82, r * 0.13, colB, [0, r * 0.56, 0], [Math.PI / 2, 0, 0], 5, 16);
    b.cyl(0.07, 0.09, 0.08, 8, COL.metalD, [0, r * 1.95, 0]);
    b.torus(0.065, 0.02, COL.metalD, [0, r * 1.95 + 0.105, 0], [0, 0, 0], 5, 10);
    const m = meshOf(b, this.matSmooth, { outline: 0.052 });
    m.name = 'buoy';
    return m;
  }

  private makeRopeCoil(scale = 1): THREE.Mesh {
    const b = new GeoBatch();
    const r = 0.26 * scale;
    const tones = [COL.rope, COL.ropeD, COL.ropeLL];
    for (let i = 0; i < 3; i++) {
      const rr = (r - i * 0.04 * scale) * (1 + (this.rng() - 0.5) * 0.05);
      b.torus(
        rr,
        0.048 * scale,
        tones[i],
        [(this.rng() - 0.5) * 0.03, 0.05 * scale + i * 0.078 * scale, (this.rng() - 0.5) * 0.03],
        [Math.PI / 2, 0, (this.rng() - 0.5) * 0.25],
        6,
        18,
      );
    }
    // loose tail
    b.bar([r * 0.9, 0.06 * scale, 0.08], [r * 1.55, 0.045 * scale, 0.3], 0.042 * scale, COL.ropeD, 6);
    b.bar([r * 1.55, 0.045 * scale, 0.3], [r * 1.85, 0.045 * scale, 0.1], 0.042 * scale, COL.rope, 6);
    const m = meshOf(b, this.matSmooth, { noOutline: true });
    m.name = 'rope-coil';
    return m;
  }

  private makeNetPile(r = 0.4): THREE.Mesh {
    const b = new GeoBatch();
    b.sphere(r, COL.net, [0, 0.1, 0], [1.0, 0.3, 0.85], 12);
    b.sphere(r * 0.62, COL.netD, [r * 0.35, 0.17, r * 0.2], [1, 0.5, 0.9], 10);
    b.sphere(r * 0.5, COL.tealL, [-r * 0.35, 0.16, -r * 0.18], [1, 0.5, 0.9], 10);
    const fl: [number, number, string][] = [
      [0.3, 0.25, COL.orange],
      [-0.22, 0.32, COL.cream],
      [0.05, -0.3, COL.red],
      [-0.42, 0.1, COL.orange],
    ];
    for (const [fx, fz, c] of fl) b.sphere(0.065, c, [fx, 0.26, fz], [1, 0.7, 1], 8);
    const m = meshOf(b, this.matSmooth, { outline: 0.045 });
    m.name = 'net-pile';
    return m;
  }

  private buildClutter(): void {
    const crateAt = (x: number, z: number, w: number, h: number, d: number, rot: number, tone: CrateTone, y = QY, snow = true): THREE.Mesh => {
      const m = this.makeCrate(w, h, d, tone);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      this.group.add(m);
      if (snow) this.snowCap(x, y + h, z, w - 0.07, d - 0.07, rot);
      return m;
    };
    const foamAt = (
      x: number,
      z: number,
      w: number,
      h: number,
      d: number,
      rot: number,
      opt: { blue?: boolean; open?: boolean; label?: string | null },
      y = QY,
      snow = true,
    ): THREE.Mesh => {
      const m = this.makeFishBox({ w, h, d, ...opt });
      m.position.set(x, y, z);
      m.rotation.y = rot;
      this.group.add(m);
      if (snow && !opt.open) this.snowCap(x, y + h + 0.02, z, w - 0.1, d - 0.1, rot, 0.04);
      return m;
    };
    const barrelAt = (x: number, z: number, r: number, h: number, tone: 'warm' | 'dark', y = QY, snow = true): THREE.Mesh => {
      const m = this.makeBarrel(r, h, tone);
      m.position.set(x, y, z);
      m.rotation.y = this.rng() * TAU;
      this.group.add(m);
      if (snow) this.snowDisc(x, y + h - 0.03, z, r * 0.78, 0.055);
      return m;
    };
    const basketAt = (x: number, z: number, contents: 'fish' | 'mikan' | 'empty', y = QY, rot = 0): THREE.Mesh => {
      const m = this.makeBasket(contents);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      this.group.add(m);
      return m;
    };
    const coilAt = (x: number, z: number, scale = 1, y = QY, rot = 0): THREE.Mesh => {
      const m = this.makeRopeCoil(scale);
      m.position.set(x, y, z);
      m.rotation.y = rot;
      this.group.add(m);
      return m;
    };
    const buoyAt = (x: number, z: number, ca: string, cb: string, rotZ: number, rotX = 0, y = QY, snow = false): THREE.Mesh => {
      const m = this.makeBuoy(ca, cb);
      m.position.set(x, y + 0.02, z);
      m.rotation.set(rotX, this.rng() * TAU, rotZ);
      this.group.add(m);
      if (snow) this.snowBall(x, y + 0.47, z, 0.13);
      return m;
    };

    /* ---------- A · pier root, seaward left of the gate (quay) ---------- */
    crateAt(-9.46, -9.68, 0.64, 0.52, 0.58, 0.12, 'warm');
    crateAt(-9.43, -9.66, 0.56, 0.46, 0.5, -0.17, 'pale', QY + 0.52);
    barrelAt(-9.28, -9.02, 0.26, 0.72, 'warm');
    foamAt(-8.58, -9.62, 0.68, 0.34, 0.46, 0.2, { blue: true, label: '鮮魚' });
    foamAt(-8.6, -9.08, 0.62, 0.3, 0.44, -0.12, { label: '潮風港' });
    buoyAt(-8.14, -8.96, COL.orange, COL.cream, -0.3, 0.1);
    coilAt(-8.0, -9.66, 0.92, QY, 0.3);

    /* ---------- B · left of the fish market front (quay) ---------- */
    crateAt(8.62, -9.72, 0.62, 0.5, 0.56, 0.08, 'warm');
    crateAt(8.66, -9.7, 0.52, 0.42, 0.48, -0.2, 'pale', QY + 0.5);
    barrelAt(9.3, -9.8, 0.27, 0.74, 'dark');
    foamAt(8.6, -9.03, 0.68, 0.34, 0.46, 0.12, { open: true, label: '鮮魚' });
    foamAt(9.42, -9.14, 0.68, 0.34, 0.46, -0.08, { blue: true, label: '潮風港' });
    basketAt(10.0, -9.55, 'mikan', QY, 0.4);
    coilAt(10.44, -10.12, 0.95, QY, -0.2);

    /* ---------- D · right of the net rack, by the post box (quay) ---------- */
    crateAt(18.24, -10.14, 0.6, 0.5, 0.56, 0.1, 'pale');
    crateAt(18.28, -10.12, 0.5, 0.42, 0.46, -0.22, 'warm', QY + 0.5);
    barrelAt(18.22, -9.6, 0.26, 0.74, 'dark');
    foamAt(18.98, -9.98, 0.66, 0.32, 0.44, 0.15, { label: '鮮魚' });
    coilAt(19.42, -9.42, 0.9, QY, 0.7);

    /* ---------- E · right end of the promenade, by the breakwater lamp --- */
    crateAt(29.96, -9.74, 0.62, 0.52, 0.58, 0.2, 'warm');
    crateAt(30.0, -9.72, 0.5, 0.42, 0.46, -0.15, 'pale', QY + 0.52);
    barrelAt(30.58, -9.86, 0.27, 0.75, 'dark');
    foamAt(30.56, -9.22, 0.68, 0.34, 0.46, 0.1, { blue: true, label: '潮風港' });
    buoyAt(29.05, -9.28, COL.cream, COL.orange, 0.3, -0.08);
    coilAt(29.88, -9.05, 0.9, QY, 0.5);

    /* ---------- F · T-head left corner (pier) ---------- */
    crateAt(-12.62, 19.42, 0.62, 0.5, 0.56, 0.1, 'warm', PY);
    crateAt(-12.6, 19.44, 0.52, 0.42, 0.48, -0.2, 'pale', PY + 0.5);
    foamAt(-12.96, 20.26, 0.68, 0.34, 0.46, 0.15, { blue: true, label: '鮮魚' }, PY);
    barrelAt(-12.32, 21.25, 0.26, 0.72, 'dark', PY);
    crateAt(-12.88, 22.36, 0.52, 0.46, 0.5, 0.3, 'warm', PY);
    basketAt(-12.0, 20.02, 'fish', PY, 0.3);
    coilAt(-11.6, 22.15, 0.9, PY, 0.4);
    buoyAt(-11.78, 19.28, COL.orange, COL.white, 0.26, 0.06, PY);

    /* ---------- G · T-head right corner (pier) ---------- */
    crateAt(1.55, 19.62, 0.6, 0.5, 0.56, -0.12, 'warm', PY);
    crateAt(1.58, 19.64, 0.52, 0.44, 0.48, 0.18, 'pale', PY + 0.5);
    foamAt(1.28, 20.42, 0.68, 0.34, 0.46, -0.25, { open: true, label: '鮮魚' }, PY);
    basketAt(1.92, 20.32, 'fish', PY, -0.2);
    foamAt(1.46, 21.15, 0.66, 0.32, 0.44, 0.12, { label: '潮風港' }, PY);
    coilAt(0.72, 21.18, 0.95, PY, 0.6);
    barrelAt(1.82, 22.42, 0.26, 0.72, 'warm', PY);
    crateAt(0.95, 22.25, 0.5, 0.44, 0.48, 0.2, 'dark', PY);

    /* ---------- P · along the pier's left edge (pier) ---------- */
    crateAt(-9.32, 5.0, 0.58, 0.48, 0.54, 0.12, 'warm', PY);
    crateAt(-9.3, 5.02, 0.5, 0.42, 0.46, -0.15, 'pale', PY + 0.48);
    foamAt(-9.38, 5.56, 0.64, 0.32, 0.44, 0.2, { label: '潮風港' }, PY);
    crateAt(-9.3, 14.55, 0.6, 0.5, 0.56, -0.1, 'warm', PY);
    crateAt(-9.3, 14.57, 0.5, 0.42, 0.46, 0.15, 'pale', PY + 0.5);
    foamAt(-9.38, 15.14, 0.68, 0.34, 0.46, 0.1, { open: true, label: '鮮魚' }, PY);
    coilAt(-9.35, 12.1, 0.95, PY, 0.2);
    buoyAt(-9.36, 13.15, COL.orange, COL.white, -0.24, 0.08, PY);

    // net pile tucked between the cart and the drying rack
    const pile = this.makeNetPile(0.4);
    pile.position.set(14.62, QY, -9.0);
    pile.rotation.y = 0.5;
    this.group.add(pile);
  }

  /* ------------------------------------------------------------------ */
  /* 4. Net-drying rack on the quay                                      */
  /* ------------------------------------------------------------------ */

  private buildNetRack(): void {
    const X = 15.95;
    const Z = -9.95;
    const b = new GeoBatch();
    for (const px of [-1.62, 1.62]) {
      b.box(0.11, 2.08, 0.11, COL.woodD, [px, 1.04, 0]);
      b.box(0.52, 0.08, 0.115, COL.woodDeep, [px, 0.04, 0]);
      b.box(0.115, 0.08, 0.74, COL.woodDeep, [px, 0.04, 0]);
      b.bar([px, 0.98, 0], [px, 0.08, 0.32], 0.03, COL.woodDeep, 5);
      b.bar([px, 0.98, 0], [px, 0.08, -0.32], 0.03, COL.woodDeep, 5);
    }
    // top beam + end knobs
    b.box(3.62, 0.11, 0.11, COL.woodD, [0, 2.075, 0]);
    b.box(0.14, 0.17, 0.14, COL.woodDeep, [-1.87, 2.09, 0]);
    b.box(0.14, 0.17, 0.14, COL.woodDeep, [1.87, 2.09, 0]);
    b.box(3.24, 0.07, 0.07, COL.woodDeep, [0, 1.02, 0]);
    // pegs along the top beam
    for (const px of [-1.3, -0.65, 0, 0.65, 1.3]) b.cyl(0.018, 0.018, 0.12, 5, COL.woodDeep, [px, 2.14, 0]);
    const frame = meshOf(b, this.matFlat, { outline: 0.062 });
    frame.position.set(X, QY, Z);
    frame.name = 'net-rack-frame';
    this.group.add(frame);
    this.snowCap(X, QY + 2.135, Z, 3.55, 0.11);

    // hanging net (pivots at the top beam front edge so it can sway)
    const netGroup = new THREE.Group();
    netGroup.position.set(X, QY + 2.06, Z + 0.085);
    netGroup.name = 'net-rack-net';
    this.group.add(netGroup);

    const netMat = toonMat('#ffffff', { map: makeNetTexture(), side: THREE.DoubleSide, alphaTest: 0.3 });
    const geo = new THREE.PlaneGeometry(3.2, 1.46, 1, 1);
    geo.translate(0, -0.73, 0);
    const net = new THREE.Mesh(geo, netMat);
    net.castShadow = false;
    net.receiveShadow = true;
    net.userData.noOutline = true;
    net.name = 'drying-net';
    netGroup.add(net);

    // floats along the hem + two small floats hanging from the beam ends
    const fb = new GeoBatch();
    for (let i = 0; i < 9; i++) {
      const fx = -1.42 + i * 0.355;
      fb.sphere(0.058, i % 2 === 0 ? COL.orange : COL.cream, [fx, -1.45 + (i % 3 === 0 ? 0.02 : -0.015), 0.03], [1, 1.15, 1], 8);
    }
    fb.bar([-1.5, -0.05, 0], [-1.5, -0.35, 0.02], 0.016, COL.ropeD, 5);
    fb.bar([1.5, -0.05, 0], [1.5, -0.35, 0.02], 0.016, COL.ropeD, 5);
    for (const sx of [-1, 1]) {
      fb.bar([sx * 1.74, 0.03, 0], [sx * 1.74, -0.28, 0], 0.014, COL.ropeD, 5);
      fb.sphere(0.105, sx < 0 ? COL.orange : '#5f9ab0', [sx * 1.74, -0.39, 0], [1, 1.08, 1], 10);
      fb.cyl(0.032, 0.045, 0.05, 6, COL.woodDeep, [sx * 1.74, -0.5, 0]);
    }
    const floats = meshOf(fb, this.matSmooth, { noOutline: true, cast: false });
    netGroup.add(floats);

    this.sways.push({ obj: netGroup, amp: 0.052, speed: 1.2, phase: this.rng() * TAU, windK: 1.0 });
  }

  /* ------------------------------------------------------------------ */
  /* 5. Benches facing the sea                                           */
  /* ------------------------------------------------------------------ */

  private makeBench(): THREE.Mesh {
    const b = new GeoBatch();
    const tilt = -0.08;
    for (const sx of [-1, 1]) {
      const x = sx * 0.64;
      // front leg + back upright (slightly raked)
      b.box(0.055, 0.46, 0.06, COL.metalD, [x, 0.23, 0.19]);
      b.bar([x, 0.0, -0.25], [x, 1.0, -0.33], 0.03, COL.metalD, 6);
      // armrest
      b.box(0.07, 0.045, 0.54, COL.woodD, [x, 0.67, -0.005]);
      b.box(0.05, 0.2, 0.05, COL.metalD, [x, 0.56, 0.2]);
      // foot pads
      b.box(0.09, 0.035, 0.1, COL.metalD, [x, 0.018, 0.19]);
      b.box(0.09, 0.035, 0.1, COL.metalD, [x, 0.018, -0.25]);
      // side stretcher
      b.bar([x, 0.32, 0.19], [x, 0.32, -0.25], 0.022, COL.metalD, 5);
    }
    // seat slats
    const seatCols = [COL.woodL, COL.wood, COL.woodL, COL.wood];
    for (let i = 0; i < 4; i++) {
      b.box(1.58, 0.045, 0.105, seatCols[i], [0, 0.475, -0.19 + i * 0.125]);
    }
    // front apron
    b.box(1.52, 0.09, 0.04, COL.woodD, [0, 0.405, 0.215]);
    // back slats
    for (let i = 0; i < 3; i++) {
      const y = 0.62 + i * 0.135;
      b.box(1.58, 0.1, 0.038, i === 1 ? COL.woodL : COL.wood, [0, y, -0.25 - 0.08 * y + 0.045], [tilt, 0, 0]);
    }
    // top cap rail
    b.box(1.62, 0.055, 0.085, COL.woodD, [0, 1.02, -0.25 - 0.08 * 1.02 + 0.045], [tilt, 0, 0]);
    const m = meshOf(b, this.matFlat, { outline: 0.06 });
    m.name = 'bench';
    return m;
  }

  private buildBenches(): void {
    const b1 = this.makeBench();
    b1.position.set(11.3, QY, -9.25);
    this.group.add(b1);
    this.snowCap(11.3, QY + 0.498, -9.25, 1.48, 0.44, 0, 0.045);
    this.snowCap(11.3, QY + 1.052, -9.25 - 0.285, 1.58, 0.09, 0, 0.04);

    const b2 = this.makeBench();
    b2.position.set(-5.6, PY, 22.62);
    this.group.add(b2);
    this.snowCap(-5.6, PY + 0.498, 22.62, 1.48, 0.44, 0, 0.045);
    this.snowCap(-5.6, PY + 1.052, 22.62 - 0.285, 1.58, 0.09, 0, 0.04);
  }

  /* ------------------------------------------------------------------ */
  /* 6. Wooden fish barrow (handcart) with cargo                         */
  /* ------------------------------------------------------------------ */

  private makeHandcart(): THREE.Group {
    const g = new THREE.Group();
    const b = new GeoBatch();
    // spoked wheels
    for (const sz of [-1, 1]) {
      const z = sz * 0.46;
      b.torus(0.3, 0.045, '#2b2f35', [0, 0.34, z], [0, 0, 0], 6, 18);
      b.torus(0.255, 0.018, '#d7c9a8', [0, 0.34, z], [0, 0, 0], 5, 16);
      b.cyl(0.05, 0.05, 0.13, 8, COL.woodDeep, [0, 0.34, z], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + 0.26;
        b.bar([0, 0.34, z + sz * 0.035], [Math.cos(a) * 0.272, 0.34 + Math.sin(a) * 0.272, z + sz * 0.035], 0.012, COL.woodL, 4);
      }
    }
    // axle
    b.bar([0, 0.34, -0.54], [0, 0.34, 0.54], 0.032, COL.metalD, 6);
    // bed: 4 planks along X
    const plankCols = [COL.wood, COL.woodL, COL.wood, '#c08f62'];
    for (let i = 0; i < 4; i++) b.box(1.3, 0.06, 0.19, plankCols[i], [0, 0.64, -0.3 + i * 0.2]);
    // beams under the bed
    for (const sz of [-1, 1]) b.box(1.3, 0.07, 0.05, COL.woodDeep, [0, 0.575, sz * 0.3]);
    // side rails + end boards
    for (const sz of [-1, 1]) b.box(1.3, 0.11, 0.045, COL.woodD, [0, 0.735, sz * 0.4]);
    for (const sx of [-1, 1]) b.box(0.045, 0.16, 0.8, COL.woodD, [sx * 0.635, 0.74, 0]);
    // handles
    for (const sz of [-1, 1]) b.bar([0.62, 0.68, sz * 0.3], [1.14, 0.97, sz * 0.3], 0.036, COL.woodD, 6);
    b.bar([1.14, 0.97, -0.3], [1.14, 0.97, 0.3], 0.03, COL.woodD, 6);
    // rear legs + foot bar
    for (const sz of [-1, 1]) b.bar([-0.5, 0.6, sz * 0.27], [-0.55, 0.03, sz * 0.27], 0.028, COL.woodDeep, 5);
    b.bar([-0.55, 0.03, -0.32], [-0.55, 0.03, 0.32], 0.028, COL.woodDeep, 5);
    const frame = meshOf(b, this.matFlat, { outline: 0.058 });
    frame.name = 'handcart-frame';
    g.add(frame);

    // cargo on the bed: crate + blue fish box
    const cr = this.makeCrate(0.52, 0.44, 0.46, 'pale');
    cr.position.set(-0.34, 0.67, 0.0);
    cr.rotation.y = 0.1;
    g.add(cr);
    const fb = this.makeFishBox({ w: 0.64, h: 0.32, d: 0.42, blue: true, label: '鮮魚' });
    fb.position.set(0.3, 0.67, 0.02);
    fb.rotation.y = -0.1;
    g.add(fb);
    return g;
  }

  private buildCart(): void {
    const X = 12.8;
    const Z = -9.6;
    const rot = 0.07;
    const g = this.makeHandcart();
    g.position.set(X, QY, Z);
    g.rotation.y = rot;
    g.name = 'handcart';
    this.group.add(g);
    // snow on the two cargo tops (local → world, cart rotation is tiny)
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const w1x = X + -0.34 * c + 0.0 * s;
    const w1z = Z - -0.34 * s + 0.0 * c;
    this.snowCap(w1x, QY + 0.67 + 0.44, w1z, 0.46, 0.4, rot + 0.1, 0.045);
    const w2x = X + 0.3 * c + 0.02 * s;
    const w2z = Z - 0.3 * s + 0.02 * c;
    this.snowCap(w2x, QY + 0.67 + 0.32 + 0.02, w2z, 0.54, 0.34, rot - 0.1, 0.04);
  }

  /* ------------------------------------------------------------------ */
  /* 7. Retro vending machine with glowing front                        */
  /* ------------------------------------------------------------------ */

  private buildVending(): void {
    const X = 25.45;
    const Z = -10.02;
    const g = new THREE.Group();
    g.position.set(X, QY, Z);
    g.name = 'vending-machine';
    const b = new GeoBatch();
    const W = 0.96;
    const H = 1.86;
    const D = 0.68;
    // plinth, cabinet, top cap
    b.box(1.02, 0.1, 0.76, '#3b3f46', [0, 0.05, 0]);
    b.box(W, H, D, '#e6ebe8', [0, 0.09 + H / 2, 0]);
    b.box(W + 0.05, 0.07, D + 0.05, '#2b5f86', [0, 0.09 + H + 0.03, 0]);
    // side blue panels
    for (const sx of [-1, 1]) b.box(0.02, 0.62, 0.5, '#3f88b0', [sx * (W / 2 + 0.006), 1.38, 0]);
    // red trim under the header
    b.box(W - 0.05, 0.04, 0.02, COL.red, [0, 1.835, D / 2 + 0.008]);
    // dispenser opening + flap
    b.box(0.56, 0.22, 0.06, '#18262f', [-0.1, 0.27, D / 2 + 0.005]);
    b.box(0.52, 0.17, 0.025, '#2c3d47', [-0.1, 0.275, D / 2 + 0.04], [-0.18, 0, 0]);
    // little coin-return cup at the right
    b.box(0.16, 0.1, 0.05, '#2c3d47', [0.345, 0.28, D / 2 + 0.01]);
    b.box(0.12, 0.05, 0.02, '#0d171d', [0.345, 0.29, D / 2 + 0.04]);
    // corner bolts
    for (const sx of [-1, 1]) for (const yy of [0.14, 1.94]) b.sphere(0.022, COL.metalD, [sx * (W / 2 - 0.03), yy, D / 2 + 0.006], 1, 5);
    const frame = meshOf(b, this.matFlat, { outline: 0.068 });
    g.add(frame);

    // glowing front panel
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.4), this.vendingMat);
    panel.position.set(0, 1.085, D / 2 + 0.013);
    panel.userData.noOutline = true;
    panel.castShadow = false;
    panel.receiveShadow = false;
    panel.name = 'vending-panel';
    g.add(panel);

    // cool white spill in front
    const s = makeGlowSprite('#cfe9ff', 2.7, 0, 0.72);
    s.position.set(0, 1.15, D / 2 + 0.55);
    g.add(s);
    this.glows.push({ sprite: s, base: 0.36, kind: 'vending' });

    this.group.add(g);
    this.snowCap(X, QY + 2.03, Z, 0.94, 0.62, 0, 0.05);
  }

  /* ------------------------------------------------------------------ */
  /* 8. Red round post box                                               */
  /* ------------------------------------------------------------------ */

  private buildPostbox(): void {
    const X = 20.08;
    const Z = -9.97;
    const g = new THREE.Group();
    g.position.set(X, QY, Z);
    g.name = 'postbox';
    const b = new GeoBatch();
    // stone base
    b.box(0.54, 0.14, 0.54, COL.stone, [0, 0.07, 0]);
    b.box(0.46, 0.055, 0.46, COL.stoneL, [0, 0.165, 0]);
    // pedestal
    b.cyl(0.19, 0.24, 0.34, 12, '#7d2a25', [0, 0.36, 0]);
    b.cyl(0.285, 0.285, 0.05, 16, '#a52f2a', [0, 0.545, 0]);
    // body 0.56..1.32
    b.cyl(0.27, 0.27, 0.76, 18, COL.red, [0, 0.94, 0]);
    // dome
    b.add(new THREE.SphereGeometry(0.28, 16, 8, 0, TAU, 0, Math.PI / 2), '#cf3e34', [0, 1.32, 0]);
    b.torus(0.275, 0.03, '#a52f2a', [0, 1.32, 0], [Math.PI / 2, 0, 0], 6, 18);
    // slot hood
    b.box(0.28, 0.08, 0.09, '#a52f2a', [0, 1.15, 0.25]);
    b.box(0.24, 0.05, 0.07, '#1c1a20', [0, 1.105, 0.26]);
    // base ring
    b.torus(0.273, 0.025, '#a52f2a', [0, 0.585, 0], [Math.PI / 2, 0, 0], 6, 18);
    // finial
    b.sphere(0.05, COL.brass, [0, 1.615, 0], [1, 0.8, 1], 8);
    const frame = meshOf(b, this.matFlat, { outline: 0.06 });
    g.add(frame);
    // plates
    const plateMat = basicMat('#ffffff', { map: makePostPlateTexture() });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), plateMat);
    plate.position.set(0, 0.99, 0.276);
    plate.userData.noOutline = true;
    plate.castShadow = false;
    g.add(plate);
    const timesMat = basicMat('#ffffff', { map: makePostTimesTexture() });
    const times = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.15), timesMat);
    times.position.set(0, 0.72, 0.272);
    times.userData.noOutline = true;
    times.castShadow = false;
    g.add(times);
    this.tintMats.push({ mat: plateMat, day: 1.0, night: 0.8 });
    this.tintMats.push({ mat: timesMat, day: 1.0, night: 0.8 });
    this.group.add(g);
    this.snowBall(X, QY + 1.61, Z, 0.2);
    this.snowDisc(X, QY + 0.195, Z, 0.22, 0.035);
  }

  /* ------------------------------------------------------------------ */
  /* 9. Bicycle leaning on the shopfront, basket of flowers              */
  /* ------------------------------------------------------------------ */

  private makeBicycle(): THREE.Group {
    const g = new THREE.Group();
    const b = new GeoBatch();
    const frameC = '#2f7d86';
    const creamC = '#e8dcc4';
    const tire = '#272b31';
    const rim = '#cfc8b6';
    // wheels
    for (const cx of [-0.52, 0.52]) {
      b.torus(0.315, 0.032, tire, [cx, 0.34, 0], [0, 0, 0], 6, 20);
      b.torus(0.283, 0.012, rim, [cx, 0.34, 0], [0, 0, 0], 5, 18);
      b.cyl(0.036, 0.036, 0.1, 8, COL.metalD, [cx, 0.34, 0], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 6 + 0.2;
        b.bar([cx, 0.34, 0], [cx + Math.cos(a) * 0.275, 0.34 + Math.sin(a) * 0.275, 0], 0.006, rim, 4);
        b.bar([cx, 0.34, 0], [cx - Math.cos(a) * 0.275, 0.34 - Math.sin(a) * 0.275, 0], 0.006, rim, 4);
      }
    }
    // frame anchor points
    const BB: Vec3 = [-0.06, 0.33, 0];
    const seatTop: Vec3 = [-0.25, 0.86, 0];
    const headTop: Vec3 = [0.35, 0.9, 0];
    const headBot: Vec3 = [0.4, 0.7, 0];
    const rearHub: Vec3 = [-0.52, 0.34, 0];
    const frontHub: Vec3 = [0.52, 0.34, 0];
    b.bar(BB, seatTop, 0.022, frameC, 6);
    b.bar([-0.235, 0.83, 0], [0.34, 0.86, 0], 0.022, frameC, 6);
    b.bar(BB, headBot, 0.024, frameC, 6);
    b.bar([0.385, 0.68, 0], [0.36, 0.94, 0], 0.028, creamC, 6);
    b.bar(headBot, frontHub, 0.02, creamC, 6);
    for (const sz of [-1, 1]) {
      b.bar([BB[0], BB[1], sz * 0.035], [rearHub[0], rearHub[1], sz * 0.045], 0.013, frameC, 5);
      b.bar([-0.245, 0.82, sz * 0.028], [rearHub[0], rearHub[1], sz * 0.045], 0.012, frameC, 5);
    }
    // seat post + saddle
    b.bar([-0.25, 0.86, 0], [-0.275, 1.0, 0], 0.018, COL.metalL, 6);
    b.sphere(0.1, '#3a2c24', [-0.285, 1.02, 0], [1.25, 0.38, 0.62], 10);
    b.box(0.18, 0.035, 0.095, '#3a2c24', [-0.13, 1.03, 0]);
    // stem + handlebar + grips
    b.bar([0.36, 0.93, 0], [0.35, 1.07, 0], 0.018, COL.metalL, 6);
    b.bar([0.35, 1.07, -0.27], [0.35, 1.07, 0.27], 0.017, COL.metalL, 6);
    for (const sz of [-1, 1]) {
      b.cyl(0.027, 0.027, 0.11, 8, '#2b2438', [0.35, 1.07, sz * 0.255], [Math.PI / 2, 0, 0]);
    }
    // fenders
    b.add(new THREE.TorusGeometry(0.345, 0.02, 5, 14, Math.PI * 0.9), creamC, [-0.52, 0.34, 0], [0, 0, 0.25]);
    b.add(new THREE.TorusGeometry(0.345, 0.02, 5, 14, Math.PI * 0.85), creamC, [0.52, 0.34, 0], [0, 0, 0.3]);
    // rear rack
    b.box(0.36, 0.028, 0.19, COL.metalD, [-0.56, 0.72, 0]);
    for (const sz of [-1, 1]) b.bar([-0.7, 0.71, sz * 0.085], [rearHub[0], rearHub[1] + 0.02, sz * 0.045], 0.011, COL.metalD, 5);
    // chain guard + chainring
    b.box(0.36, 0.075, 0.016, creamC, [-0.22, 0.39, 0.055]);
    b.cyl(0.075, 0.075, 0.02, 12, COL.metalD, [BB[0], BB[1], 0.068], [Math.PI / 2, 0, 0]);
    // kickstand
    b.bar([-0.12, 0.32, 0.06], [-0.2, 0.015, 0.22], 0.013, COL.metalD, 5);
    // front basket
    const bx = 0.6;
    const by = 0.86;
    b.box(0.3, 0.018, 0.32, '#c9a06a', [bx, by - 0.1, 0]);
    b.box(0.018, 0.24, 0.32, '#c9a06a', [bx + 0.15, by + 0.02, 0]);
    b.box(0.018, 0.24, 0.32, '#c9a06a', [bx - 0.15, by + 0.02, 0]);
    b.box(0.3, 0.24, 0.018, '#b98a5e', [bx, by + 0.02, 0.16]);
    b.box(0.3, 0.24, 0.018, '#b98a5e', [bx, by + 0.02, -0.16]);
    b.box(0.34, 0.026, 0.02, '#8a6a48', [bx, by + 0.145, 0.165]);
    b.box(0.34, 0.026, 0.02, '#8a6a48', [bx, by + 0.145, -0.165]);
    b.box(0.02, 0.026, 0.35, '#8a6a48', [bx + 0.165, by + 0.145, 0]);
    b.box(0.02, 0.026, 0.35, '#8a6a48', [bx - 0.165, by + 0.145, 0]);
    b.bar([0.4, 0.93, 0], [0.52, 0.9, 0.08], 0.012, COL.metalD, 5);
    b.bar([0.4, 0.93, 0], [0.52, 0.9, -0.08], 0.012, COL.metalD, 5);
    // flowers / greens in the basket
    b.sphere(0.11, COL.green, [0.58, 1.01, 0.03], [1.0, 0.8, 1.0], 8);
    b.sphere(0.1, COL.greenL, [0.68, 1.03, -0.04], [1.0, 0.85, 1.0], 8);
    b.sphere(0.085, COL.green, [0.52, 1.02, -0.07], [1, 0.8, 1], 8);
    b.sphere(0.045, '#f2a7b8', [0.62, 1.11, 0.06], 1, 7);
    b.sphere(0.04, '#f7e3a1', [0.7, 1.1, -0.02], 1, 7);
    b.sphere(0.04, '#f2a7b8', [0.52, 1.1, -0.03], 1, 7);
    // pedals / cranks
    b.cyl(0.045, 0.045, 0.05, 8, COL.metalD, [BB[0] - 0.02, BB[1], 0.075], [Math.PI / 2, 0, 0]);
    b.bar([BB[0] - 0.02, BB[1], 0.075], [BB[0] + 0.1, BB[1] - 0.12, 0.09], 0.014, COL.metalD, 5);
    b.box(0.1, 0.022, 0.07, '#2b2438', [BB[0] + 0.11, BB[1] - 0.13, 0.11]);

    const frame = meshOf(b, this.matFlat, { outline: 0.045 });
    frame.name = 'bicycle';
    g.add(frame);
    return g;
  }

  private buildBicycle(): void {
    const g = this.makeBicycle();
    g.position.set(23.88, QY, -10.07);
    g.rotation.set(-0.13, 0.05, 0);
    g.name = 'bicycle';
    this.group.add(g);
  }

  /* ------------------------------------------------------------------ */
  /* 10. Traffic cones                                                   */
  /* ------------------------------------------------------------------ */

  private makeCone(): THREE.Mesh {
    const b = new GeoBatch();
    b.box(0.36, 0.04, 0.36, '#3a3a3e', [0, 0.02, 0]);
    b.cyl(0.04, 0.15, 0.52, 12, COL.orange, [0, 0.3, 0]);
    b.cyl(0.072, 0.094, 0.115, 12, '#f5f1e8', [0, 0.385, 0]);
    b.cyl(0.038, 0.046, 0.03, 10, COL.orange, [0, 0.565, 0]);
    const m = meshOf(b, this.matSmooth, { outline: 0.05 });
    m.name = 'traffic-cone';
    return m;
  }

  private buildCones(): void {
    const defs: [number, number, number][] = [
      [22.62, -9.22, 0.3],
      [23.22, -9.0, -0.4],
    ];
    for (const [x, z, rot] of defs) {
      const c = this.makeCone();
      c.position.set(x, QY, z);
      c.rotation.y = rot;
      this.group.add(c);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 11. Freestanding signs: 潮風漁港 board + pier signpost              */
  /* ------------------------------------------------------------------ */

  private buildSigns(): void {
    // --- harbor name sign: 潮風漁港 ---
    {
      const g = new THREE.Group();
      const X = -13.65;
      const Z = -9.55;
      g.position.set(X, QY, Z);
      g.name = 'harbor-sign';
      const b = new GeoBatch();
      for (const sx of [-1, 1]) {
        b.box(0.14, 2.26, 0.14, COL.woodD, [sx * 0.98, 1.13, 0]);
        b.box(0.3, 0.15, 0.3, COL.stone, [sx * 0.98, 0.075, 0]);
        b.box(0.2, 0.06, 0.2, COL.stoneL, [sx * 0.98, 0.175, 0]);
        b.box(0.2, 0.05, 0.2, COL.tealD, [sx * 0.98, 2.285, 0]);
        b.sphere(0.055, COL.brass, [sx * 0.98, 2.345, 0], [1, 1.1, 1], 8);
        b.bar([sx * 0.98, 1.15, 0], [sx * 0.62, 1.5, 0], 0.034, COL.woodDeep, 6);
      }
      // backing board + little roof
      b.box(2.5, 0.74, 0.09, COL.teal, [0, 1.85, 0]);
      b.box(2.66, 0.07, 0.3, COL.tealD, [0, 2.265, 0.03]);
      b.box(2.56, 0.05, 0.2, COL.tealD, [0, 2.312, 0.03]);
      b.box(2.2, 0.06, 0.07, COL.woodDeep, [0, 1.44, 0]);
      // little hanging rope tassels at the board corners
      for (const sx of [-1, 1]) {
        b.bar([sx * 1.12, 1.48, 0.06], [sx * 1.12, 1.33, 0.06], 0.02, COL.rope, 5);
        b.sphere(0.045, COL.rope, [sx * 1.12, 1.3, 0.06], [1, 1.2, 1], 6);
      }
      const frame = meshOf(b, this.matFlat, { outline: 0.07 });
      g.add(frame);
      const faceMat = basicMat('#ffffff', { map: makeHarborSignTexture() });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 0.6), faceMat);
      face.position.set(0, 1.85, 0.052);
      face.userData.noOutline = true;
      face.castShadow = false;
      face.receiveShadow = false;
      g.add(face);
      this.tintMats.push({ mat: faceMat, day: 1.0, night: 0.78 });
      this.group.add(g);
      this.snowCap(X, QY + 2.34, Z + 0.03, 2.54, 0.2, 0, 0.05);
      this.snowCap(X - 0.98, QY + 2.37, Z, 0.17, 0.17, 0, 0.04);
      this.snowCap(X + 0.98, QY + 2.37, Z, 0.17, 0.17, 0, 0.04);
    }

    // --- pier signpost: 潮風桟橋 + 遊歩道 → ---
    {
      const g = new THREE.Group();
      const X = 0.52;
      const Z = -9.22;
      g.position.set(X, QY, Z);
      g.rotation.y = 0.08;
      g.name = 'pier-signpost';
      const b = new GeoBatch();
      b.box(0.36, 0.12, 0.36, COL.stone, [0, 0.06, 0]);
      b.box(0.3, 0.06, 0.3, COL.stoneL, [0, 0.15, 0]);
      b.box(0.2, 0.16, 0.2, COL.woodD, [0, 0.24, 0]);
      b.box(0.1, 2.16, 0.1, COL.woodD, [0, 1.36, 0]); // 0.28..2.44
      b.box(0.17, 0.05, 0.17, COL.tealD, [0, 2.46, 0]);
      b.sphere(0.05, COL.brass, [0, 2.52, 0], [1, 1.1, 1], 8);
      // main vertical board backing + little hood
      b.box(0.5, 1.26, 0.055, COL.woodDeep, [0, 1.55, 0.085]);
      b.box(0.56, 0.05, 0.12, COL.tealD, [0, 2.215, 0.1]);
      // arrow board
      b.box(0.66, 0.24, 0.05, COL.woodDeep, [0, 0.76, 0.085]);
      // brackets
      for (const yy of [1.0, 2.08]) b.box(0.14, 0.04, 0.12, COL.metalD, [0, yy, 0.06]);
      const frame = meshOf(b, this.matFlat, { outline: 0.062 });
      g.add(frame);
      const faceMat = basicMat('#ffffff', { map: makePierSignTexture() });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.2), faceMat);
      face.position.set(0, 1.55, 0.116);
      face.userData.noOutline = true;
      face.castShadow = false;
      g.add(face);
      const arrowMat = basicMat('#ffffff', { map: makeArrowBoardTexture() });
      const arrow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.195), arrowMat);
      arrow.position.set(0, 0.76, 0.114);
      arrow.userData.noOutline = true;
      arrow.castShadow = false;
      g.add(arrow);
      this.tintMats.push({ mat: faceMat, day: 1.0, night: 0.78 });
      this.tintMats.push({ mat: arrowMat, day: 1.0, night: 0.78 });
      this.group.add(g);
      this.snowCap(X, QY + 2.24, Z + 0.1, 0.54, 0.12, 0.04, 0.04);
      this.snowCap(X, QY + 2.485, Z, 0.16, 0.16, 0.04, 0.04);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 12. Potted plants & flower boxes in front of the shops              */
  /* ------------------------------------------------------------------ */

  private makePottedPlant(pot: 'terracotta' | 'ceramic', accent: string): THREE.Group {
    const g = new THREE.Group();
    const pb = new GeoBatch();
    const potC = pot === 'terracotta' ? COL.terracotta : COL.ceramic;
    const potD = pot === 'terracotta' ? COL.terracottaD : COL.ceramicD;
    pb.cyl(0.17, 0.13, 0.06, 12, potD, [0, 0.03, 0]);
    pb.cyl(0.2, 0.145, 0.34, 12, potC, [0, 0.22, 0]);
    pb.cyl(0.225, 0.215, 0.075, 12, potD, [0, 0.385, 0]);
    pb.cyl(0.185, 0.185, 0.03, 12, COL.soil, [0, 0.41, 0]);
    const potMesh = meshOf(pb, this.matFlat, { outline: 0.055 });
    g.add(potMesh);

    const fb = new GeoBatch();
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.3;
      fb.bar([Math.cos(a) * 0.05, 0.42, Math.sin(a) * 0.05], [Math.cos(a) * 0.11, 0.72 + i * 0.07, Math.sin(a) * 0.11], 0.018, COL.greenD, 5);
    }
    const blobs: [number, number, number, number, string][] = [
      [0, 0.74, 0, 0.23, COL.green],
      [0.16, 0.66, 0.08, 0.18, COL.greenL],
      [-0.17, 0.68, -0.04, 0.17, COL.green],
      [0.04, 0.88, -0.08, 0.18, COL.greenL],
      [-0.08, 0.8, 0.14, 0.16, COL.pine],
      [0.1, 0.98, 0.05, 0.15, COL.green],
    ];
    for (const [x, y, z, r, c] of blobs) fb.sphere(r, c, [x, y, z], [1, 0.82, 1], 9);
    const flowerPos: [number, number, number][] = [
      [0.14, 0.82, 0.2],
      [-0.16, 0.8, 0.14],
      [0.24, 0.72, -0.06],
      [-0.05, 0.96, 0.16],
      [0.07, 0.9, -0.18],
      [-0.22, 0.66, -0.12],
    ];
    for (let i = 0; i < flowerPos.length; i++) {
      const [x, y, z] = flowerPos[i];
      fb.sphere(0.05, accent, [x, y, z], 1, 7);
      if (i % 2 === 0) fb.sphere(0.024, '#f7e3a1', [x + 0.01, y + 0.035, z + 0.02], 1, 6);
    }
    const foliage = meshOf(fb, this.matSmooth, { outline: 0.045 });
    g.add(foliage);
    return g;
  }

  private makeFlowerBox(accent: string): THREE.Group {
    const g = new THREE.Group();
    const b = new GeoBatch();
    b.box(0.9, 0.28, 0.3, '#8a6142', [0, 0.14, 0]);
    b.box(0.92, 0.04, 0.32, '#6f4c33', [0, 0.26, 0]);
    b.box(0.92, 0.04, 0.32, '#6f4c33', [0, 0.03, 0]);
    for (const sx of [-1, 1]) b.box(0.07, 0.3, 0.33, '#5f4230', [sx * 0.42, 0.15, 0]);
    for (const sx of [-1, 1]) b.box(0.14, 0.05, 0.28, '#5f4230', [sx * 0.3, 0.025, 0]);
    b.box(0.82, 0.035, 0.235, COL.soil, [0, 0.295, 0]);
    const box = meshOf(b, this.matFlat, { outline: 0.055 });
    g.add(box);
    const fb = new GeoBatch();
    for (let i = 0; i < 8; i++) {
      const x = -0.36 + i * 0.1;
      fb.sphere(0.12, i % 2 ? COL.green : COL.greenL, [x, 0.4 + (i % 3) * 0.025, i % 2 ? 0.03 : -0.02], [1.05, 0.8, 0.9], 9);
    }
    for (let i = 0; i < 7; i++) {
      const x = -0.33 + i * 0.11;
      const y = 0.52 + (i % 3) * 0.035;
      fb.sphere(0.052, accent, [x, y, 0.04 * Math.sin(i * 1.7)], 1, 7);
      fb.sphere(0.024, '#f7e3a1', [x + 0.012, y + 0.034, 0.03], 1, 6);
    }
    const foliage = meshOf(fb, this.matSmooth, { outline: 0.045 });
    g.add(foliage);
    return g;
  }

  private buildPlants(): void {
    const potDefs: [number, number, 'terracotta' | 'ceramic', string, number][] = [
      [-21.55, -10.24, 'terracotta', '#f2a7b8', 0.3],
      [-16.45, -10.24, 'ceramic', '#f7e3a1', -0.2],
      [22.95, -10.26, 'terracotta', '#f2a7b8', 0.2],
      [27.25, -10.26, 'ceramic', '#f6f1e8', -0.3],
      [31.05, -10.24, 'terracotta', '#f2a7b8', 0.15],
    ];
    for (const [x, z, pot, accent, rot] of potDefs) {
      const g = this.makePottedPlant(pot, accent);
      g.position.set(x, QY, z);
      g.rotation.y = rot;
      g.name = 'potted-plant';
      this.group.add(g);
    }
    const boxDefs: [number, string][] = [
      [21.42, '#f2a7b8'],
      [28.6, '#f7e3a1'],
    ];
    for (const [x, accent] of boxDefs) {
      const g = this.makeFlowerBox(accent);
      g.position.set(x, QY, -10.3);
      g.name = 'flower-box';
      this.group.add(g);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 13. Life-ring post near the right-end lamp                          */
  /* ------------------------------------------------------------------ */

  private buildLifeRing(): void {
    const X = 22.55;
    const Z = -8.5;
    const g = new THREE.Group();
    g.position.set(X, QY, Z);
    g.name = 'life-ring-post';
    const b = new GeoBatch();
    b.box(0.36, 0.12, 0.36, COL.stone, [0, 0.06, 0]);
    b.box(0.28, 0.07, 0.28, COL.stoneL, [0, 0.155, 0]);
    b.box(0.12, 1.36, 0.12, COL.woodD, [0, 0.19 + 0.68, 0]); // 0.19..1.55
    b.box(0.18, 0.05, 0.18, COL.tealD, [0, 1.575, 0]);
    // hook bar holding the ring
    b.box(0.5, 0.06, 0.12, COL.woodD, [0, 1.34, 0.07]);
    // life ring: orange torus with white bands, facing the sea (+Z)
    b.torus(0.3, 0.095, '#f48b2f', [0, 1.03, 0.13], [0, 0, 0], 8, 24);
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.32;
      b.add(new THREE.TorusGeometry(0.3, 0.1, 8, 4, 0.44), '#f7f2e6', [0, 1.03, 0.13], [0, 0, a]);
    }
    // little grab rope loops at the sides
    for (const sx of [-1, 1]) b.torus(0.07, 0.018, COL.rope, [sx * 0.44, 1.03, 0.13], [0, 0, 0], 5, 10);
    const m = meshOf(b, this.matSmooth, { outline: 0.055 });
    g.add(m);
    this.group.add(g);
    this.snowCap(X, QY + 1.6, Z, 0.17, 0.17, 0, 0.04);
  }

  /* ------------------------------------------------------------------ */
  /* 14. Seagulls — 4 wheelers + 2 perched                              */
  /* ------------------------------------------------------------------ */

  private makeFlyingGull(): { root: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh } {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.name = 'gull-flying';
    const b = new GeoBatch();
    // body (beak points +Z)
    b.sphere(1, '#f7f5ef', [0, 0, -0.02], [0.17, 0.155, 0.4], 12);
    // grey mantle over the back
    b.sphere(1, '#b9c2cc', [0, 0.06, -0.05], [0.16, 0.115, 0.33], 10);
    // neck + head
    b.sphere(0.115, '#f7f5ef', [0, 0.07, 0.27], 1, 10);
    b.sphere(0.128, '#f7f5ef', [0, 0.135, 0.37], 1, 12);
    // eyes
    for (const sx of [-1, 1]) b.sphere(0.021, '#23262c', [sx * 0.085, 0.165, 0.445], 1, 5);
    // yellow-orange beak (cone pointing +Z)
    b.add(new THREE.CylinderGeometry(0.004, 0.046, 0.19, 6), '#f2a83c', [0, 0.115, 0.555], [Math.PI / 2, 0, 0]);
    // tail
    b.sphere(0.1, '#e9ecec', [0, 0.015, -0.47], [0.9, 0.22, 1.7], 8);
    // tucked feet
    for (const sx of [-1, 1]) b.sphere(0.03, '#e8a13c', [sx * 0.06, -0.12, -0.28], [1, 0.7, 1.8], 6);
    const body = meshOf(b, this.matSmooth, { outline: 0.052 });
    body.name = 'gull-body';
    root.add(body);

    const wingR = new THREE.Mesh(this.wingGeo, this.wingMat);
    wingR.position.set(0.1, 0.075, 0.06);
    wingR.frustumCulled = false;
    root.add(wingR);
    const wingL = new THREE.Mesh(this.wingGeo, this.wingMat);
    wingL.position.set(-0.1, 0.075, 0.06);
    wingL.scale.x = -1;
    wingL.frustumCulled = false;
    root.add(wingL);
    return { root, wingL, wingR };
  }

  private makePerchedGull(): { root: THREE.Group; head: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh } {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.name = 'gull-perched';
    const b = new GeoBatch();
    // legs + webbed feet (feet at y≈0 so the bird sits on its perch)
    for (const sx of [-1, 1]) {
      b.bar([sx * 0.06, 0.15, 0.01], [sx * 0.07, 0.022, 0.03], 0.018, '#e8a13c', 5);
      b.box(0.075, 0.018, 0.13, '#e8a13c', [sx * 0.07, 0.012, 0.06]);
    }
    // upright body
    b.sphere(1, '#f7f5ef', [0, 0.27, -0.04], [0.175, 0.21, 0.33], 12);
    // grey back
    b.sphere(1, '#b9c2cc', [0, 0.31, -0.09], [0.168, 0.185, 0.27], 10);
    // tail
    b.sphere(0.1, '#e9ecec', [0, 0.13, -0.36], [0.85, 0.24, 1.6], 8);
    // neck fluff
    b.sphere(0.12, '#f7f5ef', [0, 0.42, 0.09], 1, 10);
    const body = meshOf(b, this.matSmooth, { outline: 0.052 });
    body.name = 'gull-body';
    root.add(body);

    // head group (turns and pecks)
    const head = new THREE.Group();
    head.position.set(0, 0.47, 0.13);
    root.add(head);
    const hb = new GeoBatch();
    hb.sphere(0.128, '#f7f5ef', [0, 0.08, 0.045], 1, 12);
    for (const sx of [-1, 1]) hb.sphere(0.022, '#23262c', [sx * 0.085, 0.11, 0.135], 1, 5);
    hb.add(new THREE.CylinderGeometry(0.004, 0.046, 0.19, 6), '#f2a83c', [0, 0.065, 0.225], [Math.PI / 2, 0, 0]);
    // tiny red bill spot
    hb.sphere(0.014, '#c7422f', [0, 0.04, 0.305], 1, 5);
    const headMesh = meshOf(hb, this.matSmooth, { outline: 0.046 });
    head.add(headMesh);

    // folded wings swept back along the flanks
    const wingR = new THREE.Mesh(this.wingGeo, this.wingMat);
    wingR.position.set(0.105, 0.345, 0.02);
    wingR.rotation.order = 'YXZ';
    wingR.rotation.set(-0.12, 1.32, -0.38);
    wingR.scale.setScalar(0.78);
    wingR.frustumCulled = false;
    root.add(wingR);
    const wingL = new THREE.Mesh(this.wingGeo, this.wingMat);
    wingL.position.set(-0.105, 0.345, 0.02);
    wingL.rotation.order = 'YXZ';
    wingL.rotation.set(-0.12, -1.32, 0.38);
    wingL.scale.set(-0.78, 0.78, 0.78);
    wingL.frustumCulled = false;
    root.add(wingL);
    return { root, head, wingL, wingR };
  }

  private buildGulls(): void {
    // wheelers: wide ellipses centred over the harbour, 9–17 m up
    const defs: { cx: number; cz: number; rx: number; rz: number; h: number; speed: number; phase: number; bob: number; flapSpeed: number; flapAmp: number; scale: number }[] = [
      { cx: -1, cz: 8, rx: 21, rz: 13, h: 12.6, speed: 0.15, phase: 0.4, bob: 0.5, flapSpeed: 5.2, flapAmp: 0.5, scale: 1.24 },
      { cx: 2, cz: 6, rx: 16, rz: 11, h: 15.2, speed: -0.2, phase: 2.6, bob: 0.45, flapSpeed: 5.8, flapAmp: 0.44, scale: 1.12 },
      { cx: -2, cz: 10, rx: 18, rz: 10, h: 9.2, speed: 0.18, phase: 4.3, bob: 0.35, flapSpeed: 4.9, flapAmp: 0.55, scale: 1.3 },
      { cx: 0, cz: 4, rx: 24, rz: 14, h: 16.8, speed: -0.12, phase: 1.2, bob: 0.6, flapSpeed: 5.5, flapAmp: 0.48, scale: 1.16 },
    ];
    for (const d of defs) {
      const { root, wingL, wingR } = this.makeFlyingGull();
      root.scale.setScalar(d.scale);
      this.group.add(root);
      this.flyers.push({
        root,
        wingL,
        wingR,
        cx: d.cx,
        cz: d.cz,
        rx: d.rx,
        rz: d.rz,
        h: d.h,
        speed: d.speed,
        phase: d.phase,
        bob: d.bob,
        flapSpeed: d.flapSpeed,
        flapAmp: d.flapAmp,
      });
    }

    // perched #1: on the T-head end rail, between the two posts (rail top y≈2.34)
    {
      const p = this.makePerchedGull();
      p.root.position.set(-6.72, 2.345, 23.42);
      p.root.scale.setScalar(1.05);
      this.group.add(p.root);
      this.perchers.push({ root: p.root, head: p.head, wingL: p.wingL, wingR: p.wingR, baseY: 2.345, baseYaw: 0.14, phase: 0.6 });
    }
    // perched #2: on top of the life-ring post at the right end of the promenade
    {
      const p = this.makePerchedGull();
      p.root.position.set(22.55, 2.6, -8.5);
      p.root.scale.setScalar(1.0);
      this.group.add(p.root);
      this.perchers.push({ root: p.root, head: p.head, wingL: p.wingL, wingR: p.wingR, baseY: 2.6, baseYaw: 0.12, phase: 2.2 });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Per-frame update: lighting, weather, sway, gulls                    */
  /* ------------------------------------------------------------------ */

  update(env: Environment, time: number, dt: number, camera?: THREE.Camera): void {
    void dt;
    void camera;
    const lamp = clamp(env.lampGlow, 0, 1);
    const night = clamp(env.night, 0, 1);
    const winGlow = clamp(env.windowGlow, 0, 1.2);
    const vg = clamp(0.08 + Math.max(lamp * 0.8, winGlow), 0, 1);

    // glow sprites
    for (const g of this.glows) {
      g.sprite.material.opacity = g.base * (g.kind === 'vending' ? vg : lamp);
      g.sprite.visible = g.kind === 'vending' ? vg > 0.12 : lamp > 0.02;
    }
    // point lights (0 at day)
    for (const l of this.lights) l.light.intensity = l.base * lamp;

    // glass, paper and vending panel brightness
    this.quayGlassMat.color.copy(this.glassDay).lerp(this.glassNight, lamp);
    for (const m of this.paperMats) m.color.copy(this.paperDay).lerp(this.paperNight, lamp);
    const vk = 0.8 + 0.55 * vg;
    this.vendingMat.color.setRGB(vk * 0.98, vk, vk * 1.03);
    for (const t of this.tintMats) t.mat.color.setScalar(t.day + (t.night - t.day) * night);

    // snow caps
    const snow = clamp((env.snowCover - 0.05) / 0.42, 0, 1);
    this.matSnow.opacity = snow * 0.96;
    if (this.snowMesh) this.snowMesh.visible = snow > 0.02;

    // wind sway (lanterns + drying net)
    const wf = 0.55 + clamp(env.wind, 0, 1.4) * 0.9;
    for (const s of this.sways) {
      const k = s.amp * wf * (1 + s.windK * 0.35);
      s.obj.rotation.x = Math.sin(time * s.speed + s.phase) * k * 1.35;
      s.obj.rotation.z = Math.sin(time * s.speed * 0.73 + s.phase * 1.7) * k * 0.75;
    }

    // flying gulls — elliptical orbits, face the tangent, flap with glide pauses
    for (const g of this.flyers) {
      const a = g.phase + time * g.speed;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.root.position.set(g.cx + ca * g.rx, g.h + Math.sin(time * 0.57 + g.phase * 1.9) * g.bob, g.cz + sa * g.rz);
      const vx = -sa * g.rx * g.speed;
      const vz = ca * g.rz * g.speed;
      g.root.rotation.y = Math.atan2(vx, vz);
      const glide = 0.6 + 0.4 * Math.sin(time * 0.5 + g.phase * 2.3);
      const flap = 0.12 + Math.sin(time * g.flapSpeed + g.phase * 3.1) * g.flapAmp * glide;
      g.wingR.rotation.z = flap;
      g.wingL.rotation.z = -flap;
      g.root.rotation.z = -Math.sign(g.speed) * 0.2 + Math.sin(time * 0.8 + g.phase) * 0.05;
      g.root.rotation.x = Math.sin(time * 0.9 + g.phase * 1.4) * 0.055;
    }

    // perched gulls — look around, bob, now and then peck; wing twitch
    for (const p of this.perchers) {
      const ph = p.phase;
      p.root.position.y = p.baseY + Math.abs(Math.sin(time * 1.15 + ph)) * 0.008;
      p.root.rotation.y = p.baseYaw + Math.sin(time * 0.33 + ph) * 0.16;
      const look = Math.sin(time * 0.55 + ph * 2.1) * 0.55 + Math.sin(time * 0.21 + ph) * 0.22;
      p.head.rotation.y = look;
      const peckWave = Math.sin(time * 0.62 + ph * 1.3);
      const peck = Math.pow(Math.max(0, peckWave), 10);
      p.head.rotation.x = 0.06 * Math.sin(time * 1.4 + ph) + peck * 0.62;
      p.head.position.y = 0.47 - peck * 0.05;
      const tw = Math.sin(time * 2.1 + ph * 3) * 0.03 + peck * 0.08;
      p.wingR.rotation.z = -0.38 - tw;
      p.wingL.rotation.z = 0.38 + tw;
    }
  }
}

/**
 * CatSystem — 看板猫 (the hero calico kitten on the pier) and a napping orange
 * tabby by the fish market. 100% procedural cel-shaded models, ink outlines,
 * a small nested-pivot animation rig and a click-to-pet reaction with a
 * speech bubble + heart/note particles.
 *
 * Public API:
 *   const cat = new CatSystem();
 *   scene.add(cat.group);
 *   cat.update(env, time, dt, camera, pointerNdc);   // every frame
 *   cat.pet('hero');  cat.pet('tabby');               // programmatic pet
 *
 * Hero world position: LAYOUT.cat = (-2.2, 1.35, 12.2), facing +Z rotated by
 * HERO_YAW = +0.30 rad (so it looks a little toward the `cat` close-up camera
 * at (-1.05, 2.28, 14.75) → target (-2.2, 1.93, 12.2), fov 32).
 * The tabby sits on a barrel at (2.0, 1.0, -9.0), facing +Z, yaw +0.16.
 */
import * as THREE from 'three';
import type { Environment } from '../core/env';
import { LAYOUT } from '../core/config';
import { toonMat, basicMat, addOutline } from '../core/toon';
import type { ToonMatOptions } from '../core/toon';
import {
  TAU,
  clamp,
  damp,
  smoothstep,
  easeOutCubic,
  mulberry32,
  makeCanvasTexture,
  makeGlowSprite,
  roundRect,
  RoundedBoxGeometry,
  JP_SERIF,
  JP_ROUND,
} from '../core/utils';

/* ================================================================== */
/*  Constants                                                          */
/* ================================================================== */

const INK = '#2b2438';

/** Stylised palette (warm anime harbour colours, matched to the scene). */
const C = {
  furWhite: '#fff6ea',
  furWhiteHi: '#fffdf8',
  cream: '#fff1da',
  ginger: '#f2933f',
  gingerDark: '#cf6e2f',
  gingerDeep: '#a94f26',
  soot: '#4d465a',
  sootLite: '#615a74',
  pink: '#f7a9b8',
  pinkHi: '#ffc7d0',
  nose: '#ee8799',
  collar: '#e0503a',
  collarDark: '#b63a2c',
  gold: '#f4c64e',
  wood: '#b98a5e',
  woodLight: '#d6ac7c',
  woodDark: '#7e5a3c',
  woodDeep: '#5a4030',
  indigo: '#2e4a6b',
  blue: '#3d7fa8',
  teal: '#2f8188',
  silver: '#a9c8d6',
  silverDark: '#5b8fa8',
  iron: '#4c5361',
  rope: '#c9a97a',
  yellow: '#f2c84b',
  paper: '#ffe0a0',
} as const;

/** Hero facing: a touch toward the close-up camera at (+X, +Z). */
const HERO_YAW = 0.30;
/** Tabby facing: mostly +Z (out to sea), a hair toward the promenade. */
const TABBY_YAW = 0.16;

/* Hero station (local to the cat's footing at LAYOUT.cat, y = deck top). */
const CRATE_BOTTOM = 0.006;
const CRATE_H = 0.36;
const CRATE_TOP = CRATE_BOTTOM + CRATE_H; // 0.366
const CUSHION_H = 0.052;
const CAT_ROOT_Y = CRATE_TOP + CUSHION_H - 0.002; // 0.416 (2 mm sink into the cushion)

/* Hero cat proportions (catRoot-local, +Z is forward). */
const HEAD_RX = 0.19;
const HEAD_RY = 0.17;
const HEAD_RZ = 0.16;
const NECK_Y = 0.325;
const HEAD_OFF_Y = 0.15;
const HEAD_OFF_Z = 0.035;
const HEAD_CENTER_Y = NECK_Y + HEAD_OFF_Y; // 0.475
const HEAD_CENTER_Z = 0.015 + HEAD_OFF_Z; // 0.05

/* Tabby station. */
const TABBY_ROOT_Y = 0.686;

/* Speech bubbles. */
const BUBBLE_W = 0.38;
const BUBBLE_H = BUBBLE_W * (300 / 384);

/* Light tuning (env.lampGlow is 0 by day, ~1 at night). */
const HERO_FILL_GAIN = 0.34;
const TABBY_FILL_GAIN = 0.2;

/* ================================================================== */
/*  Small math helpers                                                 */
/* ================================================================== */

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/* ================================================================== */
/*  Canvas textures — everything is drawn procedurally                 */
/* ================================================================== */

function drawHeartPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.6, y - s * 0.1, x - s * 0.95, y - s * 1.1, x, y - s * 0.32);
  ctx.bezierCurveTo(x + s * 0.95, y - s * 1.1, x + s * 1.6, y - s * 0.1, x, y + s * 0.9);
  ctx.closePath();
}

/** Big glossy amber cat eye (256×288 → mapped on a 0.108 × 0.124 m face patch). */
function texEye(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    288,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = 150;
      const eye = () => {
        ctx.beginPath();
        ctx.ellipse(cx, cy, 96, 120, 0, 0, TAU);
        ctx.closePath();
      };
      ctx.save();
      eye();
      ctx.fillStyle = '#fff8ec';
      ctx.fill();
      ctx.clip();
      // iris
      const ig = ctx.createLinearGradient(0, 26, 0, 278);
      ig.addColorStop(0, '#5a2c1a');
      ig.addColorStop(0.28, '#9c4f1c');
      ig.addColorStop(0.55, '#e08d28');
      ig.addColorStop(0.82, '#ffc552');
      ig.addColorStop(1, '#ffe28e');
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 4, 84, 112, 0, 0, TAU);
      ctx.fill();
      // heavy upper-lid shadow inside the iris
      const sg = ctx.createLinearGradient(0, 26, 0, 168);
      sg.addColorStop(0, 'rgba(36,18,16,0.86)');
      sg.addColorStop(0.72, 'rgba(36,18,16,0.28)');
      sg.addColorStop(1, 'rgba(36,18,16,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 84, 112, 0, 0, TAU);
      ctx.fill();
      // vertical pupil
      ctx.fillStyle = '#1f1723';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 6, 42, 70, 0, 0, TAU);
      ctx.fill();
      // warm under-glow in the iris
      ctx.fillStyle = 'rgba(255,228,148,0.9)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 88, 38, 17, 0, 0, TAU);
      ctx.fill();
      // highlights: big upper-left sparkle + two small kicks
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx - 34, cy - 54, 27, 31, -0.35, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 35, cy + 42, 11, 13, -0.2, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 32, cy - 58, 7, 8, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      // ink rim
      eye();
      ctx.lineWidth = 14;
      ctx.strokeStyle = INK;
      ctx.lineJoin = 'round';
      ctx.stroke();
      // thick upper lash
      ctx.lineWidth = 19;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 95, 119, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Happy squint «∩» — used for the hero and the tabby. */
function texHappyEye(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 27;
      ctx.beginPath();
      ctx.moveTo(36, 186);
      ctx.quadraticCurveTo(58, 64, 128, 66);
      ctx.quadraticCurveTo(198, 64, 220, 186);
      ctx.stroke();
      // little lash flicks at the corners
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(40, 184);
      ctx.lineTo(18, 206);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(216, 184);
      ctx.lineTo(238, 206);
      ctx.stroke();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Sleeping tabby eye: a soft closed «◡» with lashes (192×112). */
function texClosedEye(): THREE.CanvasTexture {
  return makeCanvasTexture(
    192,
    112,
    (ctx) => {
      ctx.clearRect(0, 0, 192, 112);
      ctx.strokeStyle = INK;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(28, 38);
      ctx.quadraticCurveTo(96, 112, 164, 38);
      ctx.stroke();
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(30, 44);
      ctx.lineTo(12, 28);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(162, 44);
      ctx.lineTo(180, 28);
      ctx.stroke();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Tiny rounded pink triangle nose (128×128). */
function texNose(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    128,
    (ctx) => {
      ctx.clearRect(0, 0, 128, 128);
      ctx.translate(64, 66);
      ctx.beginPath();
      ctx.moveTo(-36, -20);
      ctx.quadraticCurveTo(0, -31, 36, -20);
      ctx.quadraticCurveTo(37, -6, 0, 27);
      ctx.quadraticCurveTo(-37, -6, -36, -20);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -28, 0, 28);
      g.addColorStop(0, '#f79bab');
      g.addColorStop(1, '#e2788d');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#b95a6e';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.beginPath();
      ctx.ellipse(-12, -13, 9, 5, -0.3, 0, TAU);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Little «ω» mouth with a philtrum stroke (256×192). */
function texMouth(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    192,
    (ctx) => {
      ctx.clearRect(0, 0, 256, 192);
      ctx.strokeStyle = '#3b2b36';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(128, 4);
      ctx.lineTo(128, 46);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(38, 62);
      ctx.bezierCurveTo(44, 122, 92, 130, 112, 86);
      ctx.bezierCurveTo(120, 70, 126, 58, 128, 48);
      ctx.bezierCurveTo(130, 58, 136, 70, 144, 86);
      ctx.bezierCurveTo(164, 130, 212, 122, 218, 62);
      ctx.stroke();
      // tiny tongue shadow under the mouth — a hint of pink
      ctx.fillStyle = 'rgba(240,130,150,0.55)';
      ctx.beginPath();
      ctx.ellipse(128, 150, 26, 14, 0, 0, TAU);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Soft radial blush (64×64). */
function texBlush(): THREE.CanvasTexture {
  return makeCanvasTexture(
    64,
    64,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,128,150,0.92)');
      g.addColorStop(0.55, 'rgba(255,140,160,0.5)');
      g.addColorStop(1, 'rgba(255,150,170,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Cream muzzle blob for the tabby (transparent feathered edges). */
function texMuzzle(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,246,229,1)');
      g.addColorStop(0.62, 'rgba(255,246,229,0.98)');
      g.addColorStop(0.86, 'rgba(255,246,229,0.5)');
      g.addColorStop(1, 'rgba(255,246,229,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, 60, 44, 0, 0, TAU);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Weathered wooden crate planks with a faded fish stamp (256×256). */
function texCrate(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#b98a5e';
      ctx.fillRect(0, 0, w, h);
      const shades = ['#c69a6b', '#b98c5e', '#c19364', '#b48658'];
      const ph = h / 4;
      for (let i = 0; i < 4; i++) {
        const y = i * ph;
        ctx.fillStyle = shades[i];
        ctx.fillRect(0, y + 2, w, ph - 4);
        ctx.strokeStyle = 'rgba(112,78,48,0.42)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          const gy = y + 16 + k * 16 + ((i * 7) % 9);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(70, gy + 5, 150, gy - 6, w, gy + 3);
          ctx.stroke();
        }
        ctx.fillStyle = '#6e4c30';
        ctx.fillRect(0, y + ph - 3, w, 3);
        ctx.fillStyle = '#5a4030';
        for (const nx of [16, w - 16]) {
          ctx.beginPath();
          ctx.arc(nx, y + ph / 2 + 2, 4.5, 0, TAU);
          ctx.fill();
        }
      }
      // faded blue fish stamp in the middle
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.translate(w / 2, h / 2 + 4);
      ctx.fillStyle = '#2e4a6b';
      ctx.beginPath();
      ctx.ellipse(-8, 0, 42, 20, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(30, 0);
      ctx.lineTo(58, -20);
      ctx.lineTo(58, 20);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#c69a6b';
      ctx.beginPath();
      ctx.arc(-26, -4, 5, 0, TAU);
      ctx.fill();
      ctx.restore();
      // subtle edge darkening
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(60,38,20,0.28)');
      g.addColorStop(0.12, 'rgba(60,38,20,0)');
      g.addColorStop(0.88, 'rgba(60,38,20,0)');
      g.addColorStop(1, 'rgba(60,38,20,0.32)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { wrap: THREE.RepeatWrapping },
  );
}

/** Red/indigo zabuton cushion with a cream paw print (256×256). */
function texCushion(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#c8433a';
      ctx.fillRect(0, 0, w, h);
      // woven texture
      ctx.strokeStyle = 'rgba(120,30,26,0.35)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < w; i += 8) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, h);
        ctx.stroke();
      }
      for (let i = 0; i < h; i += 8) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(w, i);
        ctx.stroke();
      }
      // indigo border + cream stitches
      ctx.strokeStyle = '#2e4a6b';
      ctx.lineWidth = 20;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.strokeStyle = '#f2e2c0';
      ctx.lineWidth = 3;
      ctx.setLineDash([9, 8]);
      ctx.strokeRect(30, 30, w - 60, h - 60);
      ctx.setLineDash([]);
      // seigaiha corner arcs in indigo
      ctx.strokeStyle = 'rgba(46,74,107,0.75)';
      ctx.lineWidth = 4;
      for (const [ox, oy] of [
        [12, 12],
        [w - 12, 12],
        [12, h - 12],
        [w - 12, h - 12],
      ]) {
        for (let r = 20; r <= 44; r += 12) {
          ctx.beginPath();
          ctx.arc(ox, oy, r, 0, TAU);
          ctx.stroke();
        }
      }
      // big cream paw print
      ctx.fillStyle = '#f8e8c6';
      ctx.beginPath();
      ctx.ellipse(128, 148, 40, 33, 0, 0, TAU);
      ctx.fill();
      const toes: Array<[number, number, number, number, number]> = [
        [86, 102, 15, 20, -0.35],
        [114, 78, 16, 21, -0.12],
        [148, 78, 16, 21, 0.12],
        [174, 102, 15, 20, 0.35],
      ];
      for (const [tx, ty, rx, ry, rot] of toes) {
        ctx.beginPath();
        ctx.ellipse(tx, ty, rx, ry, rot, 0, TAU);
        ctx.fill();
      }
      // tiny heart above the paw
      ctx.fillStyle = '#f8e8c6';
      drawHeartPath(ctx, 128, 214, 9);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Hand-painted wooden sign 「看板猫」 (256×160). */
function texSign(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    160,
    (ctx, w, h) => {
      ctx.fillStyle = '#e3c08c';
      ctx.fillRect(0, 0, w, h);
      // wood grain
      ctx.strokeStyle = 'rgba(140,100,60,0.4)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 7; k++) {
        const gy = 12 + k * 22;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(70, gy + 4, 170, gy - 5, w, gy + 2);
        ctx.stroke();
      }
      // ink border
      ctx.strokeStyle = '#3a2c22';
      ctx.lineWidth = 6;
      roundRect(ctx, 9, 9, w - 18, h - 18, 10);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(58,44,34,0.55)';
      ctx.lineWidth = 2;
      roundRect(ctx, 18, 18, w - 36, h - 36, 6);
      ctx.stroke();
      // main text
      ctx.fillStyle = '#2b2438';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 62px ${JP_SERIF}`;
      ctx.fillText('看板猫', w / 2, 70);
      // small subtitle + paw
      ctx.font = `700 20px ${JP_SERIF}`;
      ctx.fillStyle = '#5a4030';
      ctx.fillText('— 海辺の看板猫 —', w / 2, 122);
      ctx.fillStyle = '#b63a2c';
      drawHeartPath(ctx, 36, 124, 7);
      ctx.fill();
      drawHeartPath(ctx, w - 36, 124, 7);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Ceramic fish bowl: cream with indigo wave band + red rim line (256×128, lathe v). */
function texBowl(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#f2efe3';
      ctx.fillRect(0, 0, w, h);
      // indigo wave band (u wraps around)
      ctx.fillStyle = '#34618c';
      ctx.fillRect(0, h * 0.36, w, h * 0.27);
      ctx.strokeStyle = '#f2efe3';
      ctx.lineWidth = 4;
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const y = h * (0.43 + k * 0.12) + Math.sin((x / w) * TAU * 3 + k * 1.6) * 5;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // red rim lines
      ctx.fillStyle = '#c8433a';
      ctx.fillRect(0, 0, w, h * 0.075);
      ctx.fillRect(0, h * 0.925, w, h * 0.075);
      // little paw stamps around the band
      ctx.fillStyle = '#f2efe3';
      for (const px of [32, w / 2 - 16, w - 48]) {
        ctx.beginPath();
        ctx.ellipse(px, h * 0.64, 9, 7, 0, 0, TAU);
        ctx.fill();
        for (const ax of [-8, 0, 8]) {
          ctx.beginPath();
          ctx.arc(px + ax, h * 0.64 - 11, 4, 0, TAU);
          ctx.fill();
        }
      }
    },
    { wrap: THREE.RepeatWrapping },
  );
}

/** Barrel staves seen from outside (256×256, u = around, v = bottom→top). */
function texBarrel(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const n = 12;
      const sw = w / n;
      const shades = ['#a67a4e', '#9c7046', '#b08252', '#966a42', '#ab7e50', '#a1744a'];
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = shades[i % shades.length];
        ctx.fillRect(i * sw, 0, sw + 1, h);
        ctx.fillStyle = 'rgba(60,40,24,0.55)';
        ctx.fillRect(i * sw, 0, 3, h);
        // grain
        ctx.strokeStyle = 'rgba(90,60,36,0.4)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 3; k++) {
          const gx = i * sw + 8 + k * 8;
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.bezierCurveTo(gx + 5, 80, gx - 4, 170, gx + 2, h);
          ctx.stroke();
        }
        // nails
        ctx.fillStyle = '#4f3a2a';
        for (const ny of [24, h - 26]) {
          ctx.beginPath();
          ctx.arc(i * sw + sw * 0.55, ny, 3.5, 0, TAU);
          ctx.fill();
        }
      }
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(50,30,16,0.35)');
      g.addColorStop(0.14, 'rgba(50,30,16,0)');
      g.addColorStop(0.86, 'rgba(50,30,16,0)');
      g.addColorStop(1, 'rgba(50,30,16,0.4)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { wrap: THREE.RepeatWrapping },
  );
}

/** Round straw mat top, red/indigo border rings (256×256, circle inscribed). */
function texStraw(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#d9b878';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      // concentric weave rings
      for (let r = 126; r > 4; r -= 7) {
        ctx.strokeStyle = r % 14 === 0 ? 'rgba(160,120,60,0.7)' : 'rgba(190,150,86,0.75)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }
      // radial weave spokes
      ctx.strokeStyle = 'rgba(150,110,56,0.38)';
      ctx.lineWidth = 2;
      for (let a = 0; a < 36; a++) {
        const ang = (a / 36) * TAU;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 14);
        ctx.lineTo(cx + Math.cos(ang) * 124, cy + Math.sin(ang) * 124);
        ctx.stroke();
      }
      // indigo + red border rings
      ctx.strokeStyle = '#2e4a6b';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.arc(cx, cy, 114, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#c8433a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 98, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#f2e2c0';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, 90, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      // paw stamp in the middle
      ctx.fillStyle = 'rgba(120,80,40,0.65)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, 16, 13, 0, 0, TAU);
      ctx.fill();
      for (const [ax, ay] of [
        [-18, -12],
        [-6, -21],
        [7, -21],
        [19, -12],
      ]) {
        ctx.beginPath();
        ctx.ellipse(cx + ax, cy + ay, 6, 8, 0, 0, TAU);
        ctx.fill();
      }
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Warm paper lantern with a red paw print (128×128, wraps the lathe). */
function texLantern(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#fff0c2');
      g.addColorStop(0.5, '#ffe3a6');
      g.addColorStop(1, '#ffd78c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // bamboo ribs
      ctx.strokeStyle = 'rgba(176,108,44,0.5)';
      ctx.lineWidth = 2;
      for (let y = 16; y < h - 8; y += 13) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      // red bands top & bottom
      ctx.fillStyle = '#c7442f';
      ctx.fillRect(0, 0, w, 13);
      ctx.fillRect(0, h - 13, w, 13);
      // red paw print
      ctx.fillStyle = '#c7442f';
      ctx.beginPath();
      ctx.ellipse(64, 72, 15, 12, 0, 0, TAU);
      ctx.fill();
      for (const [ax, ay, rx, ry, rot] of [
        [-17, 55, 5, 7, -0.35],
        [-6, 49, 5.5, 7.5, -0.1],
        [7, 49, 5.5, 7.5, 0.1],
        [18, 55, 5, 7, 0.35],
      ] as Array<[number, number, number, number, number]>) {
        ctx.beginPath();
        ctx.ellipse(64 + ax, ay, rx, ry, rot, 0, TAU);
        ctx.fill();
      }
    },
    { wrap: THREE.RepeatWrapping },
  );
}

/** Speech bubble with cream fill, ink rim, soft drop shadow and Japanese text (384×300). */
function texBubble(text: string): THREE.CanvasTexture {
  return makeCanvasTexture(
    384,
    300,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const bx = 30;
      const by = 16;
      const bw = w - 60;
      const bh = 208;
      // soft shadow
      ctx.save();
      ctx.shadowColor = 'rgba(28,20,34,0.45)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#fff6e2';
      roundRect(ctx, bx, by, bw, bh, 72);
      ctx.fill();
      ctx.restore();
      // tail
      ctx.fillStyle = '#fff6e2';
      ctx.beginPath();
      ctx.moveTo(112, by + bh - 6);
      ctx.quadraticCurveTo(104, by + bh + 34, 78, by + bh + 62);
      ctx.quadraticCurveTo(142, by + bh + 44, 186, by + bh - 4);
      ctx.closePath();
      ctx.fill();
      // ink rim over the whole bubble (draw outline by stroking shapes)
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      roundRect(ctx, bx, by, bw, bh, 72);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(112, by + bh - 2);
      ctx.quadraticCurveTo(104, by + bh + 34, 78, by + bh + 62);
      ctx.quadraticCurveTo(142, by + bh + 44, 186, by + bh - 2);
      ctx.stroke();
      // erase the line between bubble and tail
      ctx.fillStyle = '#fff6e2';
      ctx.fillRect(116, by + bh - 7, 68, 12);
      // inner highlight arc
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(w / 2, by + 78, 88, Math.PI * 1.12, Math.PI * 1.45);
      ctx.stroke();
      // text
      ctx.fillStyle = '#3a2b34';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 88px ${JP_ROUND}`;
      ctx.fillText(text, w / 2, by + bh / 2 + 8);
      // two tiny sparkles
      ctx.fillStyle = '#f4b23c';
      drawHeartPath(ctx, 66, 54, 7);
      ctx.fill();
      ctx.fillStyle = '#e0503a';
      drawHeartPath(ctx, w - 64, 58, 6);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Small soft heart sprite (128×128). */
function texHeart(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.shadowColor = 'rgba(40,20,30,0.45)';
      ctx.shadowBlur = 6;
      drawHeartPath(ctx, w / 2, 68, 36);
      ctx.fillStyle = '#ff8fa6';
      ctx.fill();
      ctx.restore();
      drawHeartPath(ctx, w / 2, 68, 36);
      ctx.lineWidth = 8;
      ctx.strokeStyle = INK;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(48, 50, 8, 11, -0.5, 0, TAU);
      ctx.fill();
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/** Music note sprite (128×128). */
function texNote(): THREE.CanvasTexture {
  return makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.font = `900 104px "Hiragino Sans", "Hiragino Maru Gothic ProN", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 12;
      ctx.strokeStyle = INK;
      ctx.strokeText('♪', w / 2, 68);
      ctx.fillStyle = '#ffd35c';
      ctx.fillText('♪', w / 2, 68);
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
}

/* ================================================================== */
/*  Geometry helpers                                                   */
/* ================================================================== */

/** Cheek-widening deform applied to the hero head ellipsoid and its face patches. */
function heroHeadDeform(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const low = Math.max(0, -y / HEAD_RY);
  const k = low * low * (3 - 2 * low) * 0.9;
  out.set(x * (1 + 0.13 * k), y, z * (1 + 0.035 * k) + 0.014 * k);
  return out;
}

function faceSurfPoint(
  rx: number,
  ry: number,
  rz: number,
  az: number,
  el: number,
  lift: number,
  deform: ((x: number, y: number, z: number, out: THREE.Vector3) => unknown) | undefined,
  out: THREE.Vector3,
): THREE.Vector3 {
  const ce = Math.cos(el);
  const x = Math.sin(az) * ce * rx;
  const y = Math.sin(el) * ry;
  const z = Math.cos(az) * ce * rz;
  if (deform) {
    deform(x, y, z, out);
    out.multiplyScalar(lift);
  } else {
    out.set(x * lift, y * lift, z * lift);
  }
  return out;
}

interface FacePatchOpts {
  rx: number;
  ry: number;
  rz: number;
  az: number;
  el: number;
  halfW: number;
  halfH: number;
  lift?: number;
  su?: number;
  sv?: number;
  deform?: (x: number, y: number, z: number, out: THREE.Vector3) => unknown;
}

interface FacePatch {
  geometry: THREE.BufferGeometry;
  center: THREE.Vector3;
}

/**
 * A small curved decal patch that hugs an ellipsoid head — used for eyes,
 * nose, mouth and blush so they never float off or sink into the face.
 * The geometry is re-centred on its middle so `mesh.scale.y` blinks around
 * the eye centre.
 */
function makeFacePatch(o: FacePatchOpts): FacePatch {
  const lift = o.lift ?? 1.02;
  const su = o.su ?? 12;
  const sv = o.sv ?? 10;
  const dir = new THREE.Vector3(Math.sin(o.az) * Math.cos(o.el), Math.sin(o.el), Math.cos(o.az) * Math.cos(o.el));
  const right = new THREE.Vector3(Math.cos(o.az), 0, -Math.sin(o.az));
  const up = new THREE.Vector3().crossVectors(dir, right).normalize();
  const surf = (a: number, b: number, out: THREE.Vector3): THREE.Vector3 => {
    const dx = dir.x + right.x * (a / 0.18) + up.x * (b / 0.17);
    const dy = dir.y + right.y * (a / 0.18) + up.y * (b / 0.17);
    const dz = dir.z + right.z * (a / 0.18) + up.z * (b / 0.17);
    const inv = 1 / Math.hypot(dx, dy, dz);
    return faceSurfPoint(o.rx, o.ry, o.rz, Math.atan2(dx * inv, dz * inv), Math.asin(clamp(dy * inv, -1, 1)), lift, o.deform, out);
  };
  const center = surf(0, 0, new THREE.Vector3());
  const count = (su + 1) * (sv + 1);
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const idx: number[] = [];
  const tmp = new THREE.Vector3();
  for (let j = 0; j <= sv; j++) {
    for (let i = 0; i <= su; i++) {
      const k = j * (su + 1) + i;
      surf((i / su - 0.5) * 2 * o.halfW, (j / sv - 0.5) * 2 * o.halfH, tmp);
      pos[k * 3] = tmp.x - center.x;
      pos[k * 3 + 1] = tmp.y - center.y;
      pos[k * 3 + 2] = tmp.z - center.z;
      uv[k * 2] = i / su;
      uv[k * 2 + 1] = j / sv;
    }
  }
  for (let j = 0; j < sv; j++) {
    for (let i = 0; i < su; i++) {
      const a = j * (su + 1) + i;
      const b = a + 1;
      const c = a + su + 1;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return { geometry, center };
}

/** Soft, rounded triangular cat ear (extruded, slight bevel). */
function makeEarGeo(halfW: number, height: number, depth: number, bevel: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-halfW, 0);
  s.quadraticCurveTo(-halfW * 0.94, height * 0.52, -0.014, height);
  s.quadraticCurveTo(0.0, height * 1.025, 0.014, height);
  s.quadraticCurveTo(halfW * 1.02, height * 0.5, halfW, 0.0);
  s.quadraticCurveTo(0, -height * 0.1, -halfW, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    steps: 1,
    curveSegments: 7,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

/* ---------------- hero kitten geometry (all catRoot-local) ---------- */

/** Sitting body: lathe pear shape, calico painted by vertex colour. */
function heroBodyGeo(): THREE.BufferGeometry {
  const raw: Array<[number, number]> = [
    [0.002, 0.0],
    [0.082, 0.006],
    [0.128, 0.033],
    [0.156, 0.078],
    [0.167, 0.122],
    [0.162, 0.17],
    [0.146, 0.212],
    [0.122, 0.255],
    [0.099, 0.292],
    [0.082, 0.32],
    [0.066, 0.338],
  ];
  const spline = new THREE.SplineCurve(raw.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = spline.getPoints(28);
  pts[0].x = 0.001;
  pts[pts.length - 1].x = 0.001;
  const geo = new THREE.LatheGeometry(pts, 30);
  geo.scale(1, 1, 0.92);
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const cw = new THREE.Color(C.furWhite);
  const cg = new THREE.Color(C.ginger);
  const cs = new THREE.Color(C.soot);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let c = cw;
    const wob = 0.022 * Math.sin(y * 44 + 1.1) + 0.012 * Math.sin(y * 73 + x * 24);
    const back = -z - 0.02 + 0.02 * Math.sin(y * 31 + x * 13);
    if (back > 0) {
      if (x < -0.03 + wob) c = cg;
      else if (x > 0.034 - wob) c = cs;
    } else if (x < -0.118 && y > 0.2) {
      c = cg; // ginger shoulder patch (cat's left / far side)
    } else if (x > 0.128 && y > 0.17 && y < 0.27) {
      c = cs; // soot flank patch on the camera side
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Hero head: deformed ellipsoid, calico base + ginger/soot eye patches. */
function heroHeadGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 48, 34);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const cw = new THREE.Color(C.furWhite);
  const cg = new THREE.Color(C.ginger);
  const cs = new THREE.Color(C.soot);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    heroHeadDeform(nx * HEAD_RX, ny * HEAD_RY, nz * HEAD_RZ, v);
    pos.setXYZ(i, v.x, v.y, v.z);
    const x = v.x;
    const y = v.y;
    const z = v.z;
    let c = cw;
    const wob = 0.02 * Math.sin(y * 46 + z * 30) + 0.011 * Math.sin(z * 55 - y * 21 + 1.2);
    const topness = y - (0.042 + 0.016 * Math.sin(x * 34));
    const backness = -z - 0.052;
    if (topness > 0 || backness > 0) {
      if (x < -0.04 + wob) c = cg;
      else if (x > 0.044 - wob) c = cs;
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Rounded haunch: left = ginger with stripes, right = soot, both white underneath. */
function heroHaunchGeo(side: 1 | -1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 24, 16);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const cw = new THREE.Color(C.furWhite);
  const cg = new THREE.Color(side < 0 ? C.ginger : C.soot);
  const cgd = new THREE.Color(C.gingerDark);
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    pos.setXYZ(i, nx * 0.103, ny * 0.098, nz * 0.108);
    let c = cw;
    const line = -0.26 + 0.14 * Math.sin(nz * 3.0 + nx * 2.2 + side * 0.8);
    if (ny > line) {
      c = cg;
      if (side < 0 && Math.sin(ny * 9 + nz * 4 + 0.5) > 0.32) c = cgd;
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function heroLegGeo(): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(0.043, 0.1, 6, 14);
  g.translate(0, -0.075, 0.025);
  return g;
}

function heroPawGeo(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.052, 18, 14);
  g.scale(1.05, 0.7, 1.16);
  g.translate(0, -0.153, 0.06);
  g.computeVertexNormals();
  return g;
}

function heroHindPawGeo(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.054, 16, 12);
  g.scale(1.0, 0.72, 1.3);
  g.computeVertexNormals();
  return g;
}

/* ---------------- tabby geometry ------------------------------------ */

function tabbyBodyGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 40, 26);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const cg = new THREE.Color(C.ginger);
  const cgd = new THREE.Color(C.gingerDark);
  const cc = new THREE.Color(C.cream);
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    pos.setXYZ(i, nx * 0.235, ny * 0.135, nz * 0.185);
    let c = cg;
    const stripe = Math.sin(nx * 22 + 0.9 * Math.sin(nz * 14 + 0.5));
    if (stripe > 0.22 && ny > -0.25) c = cgd;
    // cream chest / belly front
    if (nz > 0.58 && ny < 0.45) c = cc;
    if (ny < -0.62) c = cc;
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function tabbyHeadGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 36, 26);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const cg = new THREE.Color(C.ginger);
  const cgd = new THREE.Color(C.gingerDark);
  const cc = new THREE.Color(C.cream);
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    pos.setXYZ(i, nx * 0.145, ny * 0.132, nz * 0.125);
    let c = cg;
    // forehead "M" stripes
    const sf = Math.sin(nx * 9.2 + 0.6 * Math.sin(ny * 4.5));
    if (ny > 0.1 && nz > -0.2 && sf > 0.3 && Math.abs(nx) < 0.85) c = cgd;
    // cheek stripes
    if (ny < 0.08 && ny > -0.55 && Math.abs(nx) > 0.55 && Math.sin(ny * 10 + 1.0) > 0.3) c = cgd;
    // pale chin
    if (ny < -0.6) c = cc;
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/* ---------------- tail chain ---------------------------------------- */

interface TailSpec {
  root: THREE.Vector3;
  lengths: number[];
  radii: number[];
  /** cumulative world-yaw angles around the vertical axis (radians; 0 = +Z). */
  yaws: number[];
  pitches: number[];
  mats: THREE.Material[];
}

interface TailRig {
  pivots: THREE.Group[];
  /** local (relative) yaw for each pivot, used as animation rest pose. */
  yaws: number[];
  pitches: number[];
  lengths: number[];
}

function buildTail(parent: THREE.Object3D, spec: TailSpec, beadGeo: THREE.BufferGeometry, outline: number): TailRig {
  const pivots: THREE.Group[] = [];
  const localYaws: number[] = [];
  let prev: THREE.Object3D = parent;
  let prevYaw = 0;
  for (let i = 0; i < spec.lengths.length; i++) {
    const g = new THREE.Group();
    if (i === 0) g.position.copy(spec.root);
    else g.position.set(0, 0, spec.lengths[i - 1]);
    const ly = spec.yaws[i] - prevYaw;
    g.rotation.y = ly;
    g.rotation.x = spec.pitches[i] ?? 0;
    localYaws.push(ly);
    prev.add(g);
    prev = g;
    prevYaw = spec.yaws[i];
    const bead = new THREE.Mesh(beadGeo, spec.mats[i] ?? spec.mats[spec.mats.length - 1]);
    bead.position.set(0, 0, spec.lengths[i] * 0.5);
    bead.scale.set(spec.radii[i], spec.radii[i], spec.lengths[i] * 0.72);
    bead.castShadow = true;
    bead.receiveShadow = true;
    addOutline(bead, outline);
    g.add(bead);
    pivots.push(g);
  }
  return { pivots, yaws: localYaws, pitches: spec.pitches.slice(), lengths: spec.lengths.slice() };
}

/* ================================================================== */
/*  Materials                                                          */
/* ================================================================== */

function createMats() {
  const EM = '#ffe4c2';
  const nightMats: THREE.MeshToonMaterial[] = [];
  const fur = (color: string, opts: ToonMatOptions = {}): THREE.MeshToonMaterial => {
    const m = toonMat(color, { emissive: EM, emissiveIntensity: 0.07, ...opts });
    nightMats.push(m);
    return m;
  };
  const furVC = fur('#ffffff', { vertexColors: true });
  const furByColor: Record<string, THREE.MeshToonMaterial> = {
    [C.furWhite]: fur(C.furWhite),
    [C.furWhiteHi]: fur(C.furWhiteHi),
    [C.cream]: fur(C.cream),
    [C.ginger]: fur(C.ginger),
    [C.gingerDark]: fur(C.gingerDark),
    [C.gingerDeep]: fur(C.gingerDeep),
    [C.soot]: fur(C.soot),
    [C.sootLite]: fur(C.sootLite),
    [C.pink]: fur(C.pink),
    [C.pinkHi]: fur(C.pinkHi),
    [C.collar]: fur(C.collar),
  };

  const prop = (color: string, opts: ToonMatOptions = {}): THREE.MeshToonMaterial => {
    const m = toonMat(color, { emissive: EM, emissiveIntensity: 0.07, ...opts });
    nightMats.push(m);
    return m;
  };
  const textured = (map: THREE.Texture, opts: ToonMatOptions = {}): THREE.MeshToonMaterial => {
    const m = toonMat('#ffffff', { map, emissive: EM, emissiveIntensity: 0.07, ...opts });
    nightMats.push(m);
    return m;
  };

  const goldMat = toonMat(C.gold, { emissive: '#ffd25c', emissiveIntensity: 0.45 });
  const wood = prop(C.wood);
  const woodDark = prop(C.woodDark);
  const woodLight = prop(C.woodLight);
  const woodDeep = prop(C.woodDeep);
  const indigo = prop(C.indigo);
  const blue = prop(C.blue);
  const yellow = prop(C.yellow);
  const iron = prop(C.iron);
  const rope = prop(C.rope);

  const crateMat = textured(texCrate());
  const cushionMat = textured(texCushion());
  const signMat = textured(texSign());
  const bowlMat = textured(texBowl());
  const barrelMat = textured(texBarrel());
  const strawTopMat = textured(texStraw());
  const strawSideMat = prop(C.rope);
  const fishMat = prop(C.silver);
  const fishDarkMat = prop(C.silverDark);
  const fishEyeMat = basicMat('#241c2c');

  const lanternMat = basicMat('#ffffff', { map: texLantern() });
  const waterMat = basicMat('#74c6d8', { transparent: true, opacity: 0.84, depthWrite: false });
  const waterMat2 = basicMat('#5fb3c8', { transparent: true, opacity: 0.86, depthWrite: false });

  // face decals & unlit bits
  const eyeOpenMat = basicMat('#ffffff', { map: texEye(), transparent: true, alphaTest: 0.02, depthWrite: false, fog: false });
  const eyeHappyHeroMat = basicMat('#ffffff', { map: texHappyEye(), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const eyeHappyTabbyMat = basicMat('#ffffff', { map: texHappyEye(), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const eyeClosedMat = basicMat('#ffffff', { map: texClosedEye(), transparent: true, depthWrite: false, fog: false });
  const noseMat = basicMat('#ffffff', { map: texNose(), transparent: true, alphaTest: 0.02, depthWrite: false, fog: false });
  const mouthMat = basicMat('#ffffff', { map: texMouth(), transparent: true, alphaTest: 0.02, depthWrite: false, fog: false });
  const blushMat = basicMat('#ffffff', { map: texBlush(), transparent: true, opacity: 0.82, depthWrite: false, fog: false });
  const muzzleMat = basicMat('#ffffff', { map: texMuzzle(), transparent: true, depthWrite: false, fog: false });
  const whiskerMat = basicMat('#3c3346');
  const inkMat = basicMat(INK);
  const snowMat = toonMat('#ffffff', { emissive: '#dfe9ff', emissiveIntensity: 0.28 });

  return {
    furVC,
    furByColor,
    fur,
    nightMats,
    goldMat,
    wood,
    woodDark,
    woodLight,
    woodDeep,
    indigo,
    blue,
    yellow,
    iron,
    rope,
    crateMat,
    cushionMat,
    signMat,
    bowlMat,
    barrelMat,
    strawTopMat,
    strawSideMat,
    fishMat,
    fishDarkMat,
    fishEyeMat,
    lanternMat,
    waterMat,
    waterMat2,
    eyeOpenMat,
    eyeHappyHeroMat,
    eyeHappyTabbyMat,
    eyeClosedMat,
    noseMat,
    mouthMat,
    blushMat,
    muzzleMat,
    whiskerMat,
    inkMat,
    snowMat,
    bubbleHeroTex: texBubble('にゃー'),
    bubbleTabbyTex: texBubble('にゃん'),
    heartTex: texHeart(),
    noteTex: texNote(),
  };
}

type CatMats = ReturnType<typeof createMats>;

/* ================================================================== */
/*  Rig interfaces                                                     */
/* ================================================================== */

interface EyeRig {
  group: THREE.Group;
  open: THREE.Mesh;
  happy: THREE.Mesh;
}

interface SnowBit {
  mesh: THREE.Mesh;
  base: THREE.Vector3;
}

interface HeroRig {
  catRoot: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  earBase: { lx: number; ly: number; lz: number; rx: number; ry: number; rz: number };
  eyeL: EyeRig;
  eyeR: EyeRig;
  legL: THREE.Group;
  legR: THREE.Group;
  tail: TailRig;
  bubble: THREE.Sprite;
  bubbleBase: THREE.Vector3;
  snowBits: SnowBit[];
}

interface TabbyRig {
  catRoot: THREE.Group;
  body: THREE.Group;
  headPivot: THREE.Group;
  headBase: THREE.Vector3;
  earL: THREE.Group;
  earR: THREE.Group;
  earBase: { lx: number; ly: number; lz: number; rx: number; ry: number; rz: number };
  eyeClosed: THREE.Mesh[];
  eyeHappy: THREE.Mesh[];
  tail: TailRig;
  bubble: THREE.Sprite;
  bubbleBase: THREE.Vector3;
  snowBits: SnowBit[];
}

interface Particle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  drift: number;
  phase: number;
  size: number;
}

/* ================================================================== */
/*  CatSystem                                                          */
/* ================================================================== */

export class CatSystem {
  readonly group = new THREE.Group();

  private mats: CatMats;
  private rng = mulberry32(0x51c47);

  private hero!: HeroRig;
  private tabby!: TabbyRig;
  private heroStation!: THREE.Group;
  private tabbyStation!: THREE.Group;
  private heroLight!: THREE.PointLight;
  private tabbyLight!: THREE.PointLight;
  private heroBellGlow!: THREE.Sprite;
  private heroLanternGlow!: THREE.Sprite;
  private beadGeo!: THREE.SphereGeometry;

  private particles: Particle[] = [];
  private nextParticle = 0;

  /* World anchors used for look-at and click tests (constant). */
  private readonly heroHeadWorld = new THREE.Vector3(
    LAYOUT.cat.x + Math.sin(HERO_YAW) * HEAD_CENTER_Z,
    LAYOUT.cat.y + CAT_ROOT_Y + HEAD_CENTER_Y,
    LAYOUT.cat.z + Math.cos(HERO_YAW) * HEAD_CENTER_Z,
  );
  private readonly heroHitWorld = new THREE.Vector3(LAYOUT.cat.x, LAYOUT.cat.y + CAT_ROOT_Y + 0.36, LAYOUT.cat.z + 0.02);
  private readonly tabbyHeadWorld = new THREE.Vector3(2.14, 1.0 + TABBY_ROOT_Y + 0.195, -8.89);
  private readonly tabbyHitWorld = new THREE.Vector3(2.07, 1.0 + TABBY_ROOT_Y + 0.15, -8.95);

  /* Animation state. */
  private tailPhase = 0;
  private tailPhase2 = 0;
  private blinkTimer = 2.6;
  private blinkAnim = -1;
  private earTimerL = 3.4;
  private earTimerR = 5.8;
  private earAnimL = -1;
  private earAnimR = -1;
  private tabbyEarTimerL = 4.6;
  private tabbyEarTimerR = 7.3;
  private tabbyEarAnimL = -1;
  private tabbyEarAnimR = -1;
  private lookYaw = 0;
  private lookPitch = 0;
  private bodyYaw = 0;
  private perk = 0;
  private nearPtr = 0;
  private happyEye = 0;
  private ptrIdle = 99;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private heroHappy = 0;
  private tabbyHappy = 0;
  private tabbyEye = 0;
  private bounceY = 0;
  private bounceV = 0;
  private heroBubbleAge = -1;
  private tabbyBubbleAge = -1;
  private lastCamera: THREE.Camera | null = null;
  private ptrDown: { id: number; x: number; y: number; t: number } | null = null;

  /* Scratch objects — the update loop allocates nothing. */
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  private readonly dayPaper = new THREE.Color('#fff6e6');
  private readonly nightPaper = new THREE.Color('#ffb35c');

  constructor() {
    this.group.name = 'cat';
    this.mats = createMats();
    this.beadGeo = new THREE.SphereGeometry(1, 16, 12);
    this.buildHero();
    this.buildTabby();
    this.buildParticles();
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.onPointerCancel, { passive: true });
  }

  /** Remove the global pointer listeners (optional cleanup). */
  dispose(): void {
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
  }

  /* ---------------- pet interaction ---------------- */

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement | null;
    if (!t || t.tagName !== 'CANVAS') return;
    this.ptrDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const d = this.ptrDown;
    if (!d || d.id !== e.pointerId) return;
    this.ptrDown = null;
    const t = e.target as HTMLElement | null;
    if (!t || t.tagName !== 'CANVAS') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (moved > 6 || performance.now() - d.t > 350) return;
    const hit = this.hitTest(e.clientX, e.clientY);
    if (hit) this.pet(hit);
  };

  private onPointerCancel = (): void => {
    this.ptrDown = null;
  };

  /** Screen-space hit test against the two cats (a forgiving pixel radius). */
  private hitTest(clientX: number, clientY: number): 'hero' | 'tabby' | null {
    const cam = this.lastCamera;
    if (!cam || !(cam instanceof THREE.PerspectiveCamera)) return null;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const test = (pt: THREE.Vector3, radiusM: number, minPx: number): number => {
      this.tmpA.copy(pt).project(cam);
      if (this.tmpA.z < -1 || this.tmpA.z > 1) return -1;
      const px = (this.tmpA.x * 0.5 + 0.5) * w;
      const py = (-this.tmpA.y * 0.5 + 0.5) * h;
      const dist = this.tmpB.copy(pt).sub(cam.position).length();
      const ppr = h / (2 * Math.max(0.1, dist) * Math.tan((cam.fov * Math.PI) / 360));
      const r = Math.max(minPx, radiusM * ppr);
      const d = Math.hypot(clientX - px, clientY - py);
      return d <= r ? d : -1;
    };
    const a = test(this.heroHitWorld, 0.62, 48);
    const b = test(this.tabbyHitWorld, 0.44, 34);
    if (a >= 0 && (b < 0 || a <= b)) return 'hero';
    if (b >= 0) return 'tabby';
    return null;
  }

  /** Public: make a cat happy (also wired to clicks and `window.__harbor.pet`). */
  pet(which: 'hero' | 'tabby' = 'hero'): void {
    if (which === 'tabby') {
      this.tabbyHappy = 1.55;
      this.tabbyBubbleAge = 0;
      this.tabbyEarAnimL = 0;
      this.tabbyEarAnimR = 0;
      this.tabbyEarTimerL = 4.6 + this.rng() * 2.5;
      this.tabbyEarTimerR = 5.0 + this.rng() * 2.5;
      return;
    }
    this.heroHappy = 1.7;
    this.heroBubbleAge = 0;
    this.bounceV = Math.max(this.bounceV, 0.92);
    this.earAnimL = 0;
    this.earAnimR = 0;
    this.earTimerL = 4.2 + this.rng() * 2.6;
    this.earTimerR = 4.4 + this.rng() * 2.6;
    this.spawnParticles();
  }

  private buildParticles(): void {
    const m = this.mats;
    for (let i = 0; i < 6; i++) {
      const isHeart = i < 3;
      const mat = new THREE.SpriteMaterial({
        map: isHeart ? m.heartTex : m.noteTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.setScalar(0.12);
      sprite.visible = false;
      sprite.renderOrder = 24;
      this.hero.catRoot.add(sprite);
      this.particles.push({
        sprite,
        mat,
        active: false,
        age: 0,
        life: 1,
        x: 0,
        y: 0,
        z: 0,
        drift: 0,
        phase: 0,
        size: 0.12,
      });
    }
  }

  /** Spawn 4 hearts/notes from the pool that rise around the hero's head. */
  private spawnParticles(): void {
    for (let k = 0; k < 4; k++) {
      const p = this.particles[this.nextParticle % this.particles.length];
      this.nextParticle++;
      p.active = true;
      p.age = 0;
      p.life = 0.78 + this.rng() * 0.34;
      p.x = 0.02 + (this.rng() - 0.5) * 0.36;
      p.y = 0.66 + this.rng() * 0.2;
      p.z = 0.2 + this.rng() * 0.06;
      p.drift = (this.rng() - 0.5) * 0.18;
      p.phase = this.rng() * TAU;
      p.size = 0.115 + this.rng() * 0.045;
      p.mat.opacity = 0;
      p.sprite.position.set(p.x, p.y, p.z);
      p.sprite.visible = true;
    }
  }

  /* ---------------- generic little prop builders ---------------- */

  /** Ceramic fish bowl with water and a little silver-blue fish. */
  private buildBowl(parent: THREE.Object3D, x: number, y: number, z: number, scale: number): void {
    const m = this.mats;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    parent.add(g);

    const raw: Array<[number, number]> = [
      [0.002, 0.0],
      [0.055, 0.0],
      [0.07, 0.008],
      [0.086, 0.032],
      [0.104, 0.062],
      [0.119, 0.092],
      [0.126, 0.104],
    ];
    const pts = raw.map(([r, py]) => new THREE.Vector2(r, py));
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(pts, 26), m.bowlMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    addOutline(bowl, 0.05);
    g.add(bowl);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.009, 6, 24), m.indigo);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.104;
    rim.castShadow = true;
    g.add(rim);

    const water = new THREE.Mesh(new THREE.CircleGeometry(0.116, 24), m.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.101;
    water.renderOrder = 2;
    g.add(water);

    // fish
    const fish = new THREE.Group();
    fish.position.set(0.0, 0.114, 0.0);
    fish.rotation.set(0.0, 0.75, 0.06);
    g.add(fish);

    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), m.fishMat);
    body.scale.set(0.074, 0.03, 0.019);
    body.castShadow = true;
    addOutline(body, 0.035);
    fish.add(body);

    const tailGeo = new THREE.ConeGeometry(0.036, 0.075, 5, 1);
    tailGeo.translate(0, -0.0375, 0); // apex at origin, base at y = -0.075
    tailGeo.scale(1, 1, 0.24);
    const tail = new THREE.Mesh(tailGeo, m.fishDarkMat);
    tail.rotation.z = -Math.PI / 2; // apex at body, fan pointing -X
    tail.position.set(-0.062, 0, 0);
    tail.castShadow = true;
    addOutline(tail, 0.03);
    fish.add(tail);

    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.04, 4, 1), m.fishDarkMat);
    fin.scale.z = 0.3;
    fin.position.set(-0.005, 0.032, 0);
    fin.rotation.z = 0.35;
    fin.castShadow = true;
    fish.add(fin);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), m.fishEyeMat);
    eye.position.set(0.047, 0.009, 0.013);
    fish.add(eye);
  }

  /** Tiny blue bucket with water, a cream band and an iron handle. */
  private buildBucket(parent: THREE.Object3D, x: number, y: number, z: number, scale: number): void {
    const m = this.mats;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    parent.add(g);

    const bodyGeo = new THREE.CylinderGeometry(0.094, 0.076, 0.14, 18, 1, true);
    bodyGeo.translate(0, 0.07, 0);
    const body = new THREE.Mesh(bodyGeo, m.blue);
    body.castShadow = true;
    body.receiveShadow = true;
    addOutline(body, 0.05);
    g.add(body);

    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.078, 18), m.blue);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = 0.004;
    g.add(bottom);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.094, 0.009, 6, 22), m.blue);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.14;
    rim.castShadow = true;
    g.add(rim);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.085, 0.022, 18, 1, true), m.furByColor[C.cream]);
    band.position.y = 0.085;
    g.add(band);

    const water = new THREE.Mesh(new THREE.CircleGeometry(0.084, 18), m.waterMat2);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.118;
    water.renderOrder = 2;
    g.add(water);

    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.007, 5, 16, Math.PI), m.iron);
    handle.position.y = 0.142;
    handle.rotation.y = 0.55;
    handle.rotation.x = 0.06;
    handle.castShadow = true;
    g.add(handle);
  }

  /** Small warm paper lantern on a short wooden post (no big lamp post). */
  private buildLantern(parent: THREE.Object3D, x: number, y: number, z: number): void {
    const m = this.mats;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);

    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.024, 12), m.woodDark);
    plate.position.y = 0.012;
    plate.castShadow = true;
    plate.receiveShadow = true;
    addOutline(plate, 0.045);
    g.add(plate);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.023, 0.5, 8), m.woodDark);
    post.position.y = 0.262;
    post.castShadow = true;
    addOutline(post, 0.045);
    g.add(post);

    const lc = 0.624;
    const raw: Array<[number, number]> = [
      [0.03, -0.1],
      [0.06, -0.096],
      [0.084, -0.062],
      [0.092, -0.02],
      [0.094, 0.0],
      [0.092, 0.02],
      [0.084, 0.062],
      [0.06, 0.096],
      [0.03, 0.1],
    ];
    const pts = new THREE.SplineCurve(raw.map(([r, py]) => new THREE.Vector2(r, py))).getPoints(20);
    const lantern = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), m.lanternMat);
    lantern.position.y = lc;
    lantern.rotation.y = Math.PI;
    g.add(lantern);

    const capGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.022, 12);
    for (const cy of [lc - 0.108, lc + 0.108]) {
      const cap = new THREE.Mesh(capGeo, m.woodDark);
      cap.position.y = cy;
      cap.castShadow = true;
      addOutline(cap, 0.04);
      g.add(cap);
    }

    const glow = makeGlowSprite('#ffcf80', 0.62, 0.15, 0.65);
    glow.position.set(0, lc, 0);
    g.add(glow);
    this.heroLanternGlow = glow;
  }


  /* ---------------- hero station + calico kitten ---------------- */

  private buildHero(): void {
    const m = this.mats;
    const station = new THREE.Group();
    station.position.set(LAYOUT.cat.x, LAYOUT.cat.y, LAYOUT.cat.z);
    station.rotation.y = HERO_YAW;
    this.group.add(station);
    this.heroStation = station;

    /* ---- weathered wooden crate (bottom 6 mm above the deck) ---- */
    const crate = new THREE.Mesh(new RoundedBoxGeometry(0.5, CRATE_H, 0.44, 3, 0.028), m.crateMat);
    crate.position.set(0, CRATE_BOTTOM + CRATE_H / 2, 0);
    crate.castShadow = true;
    crate.receiveShadow = true;
    addOutline(crate, 0.065);
    station.add(crate);

    // dark-wood corner battens on the camera-facing front
    const battenGeo = new RoundedBoxGeometry(0.045, 0.34, 0.03, 2, 0.012);
    for (const bx of [-0.214, 0.214]) {
      const b = new THREE.Mesh(battenGeo, m.woodDark);
      b.position.set(bx, CRATE_BOTTOM + 0.17, 0.219);
      b.castShadow = true;
      b.receiveShadow = true;
      addOutline(b, 0.05);
      station.add(b);
    }

    /* ---- red / indigo zabuton cushion ---- */
    const cushion = new THREE.Mesh(new RoundedBoxGeometry(0.46, CUSHION_H, 0.4, 4, 0.024), m.cushionMat);
    cushion.position.set(0, CRATE_TOP + CUSHION_H / 2, 0);
    cushion.castShadow = true;
    cushion.receiveShadow = true;
    addOutline(cushion, 0.05);
    station.add(cushion);

    const tasselGeo = new THREE.SphereGeometry(0.017, 8, 6);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const t = new THREE.Mesh(tasselGeo, m.yellow);
        t.position.set(sx * 0.212, CRATE_TOP + 0.032, sz * 0.181);
        t.castShadow = true;
        addOutline(t, 0.035);
        station.add(t);
      }
    }

    /* ---- 「看板猫」 plaque on the crate front ---- */
    const signBack = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.19, 0.016, 2, 0.008), m.woodDark);
    signBack.position.set(0, 0.16, 0.225);
    signBack.castShadow = true;
    addOutline(signBack, 0.045);
    station.add(signBack);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.169), m.signMat);
    sign.position.set(0, 0.16, 0.2345);
    station.add(sign);

    /* ---- props around the crate ---- */
    this.buildBowl(station, 0.4, 0.006, 0.29, 1.0);
    this.buildBucket(station, -0.44, 0.006, 0.27, 1.0);
    this.buildLantern(station, -0.54, 0.006, 0.02);

    // warm fill light (lit only when lamps are on)
    const fill = new THREE.PointLight('#ffd9a6', 0, 3.2, 2);
    fill.position.set(0.34, 0.76, 0.52);
    station.add(fill);
    this.heroLight = fill;

    /* ===================== the calico kitten ===================== */
    const catRoot = new THREE.Group();
    catRoot.position.set(0, CAT_ROOT_Y, 0);
    station.add(catRoot);

    // torso group (breathing scales around the cushion)
    const torso = new THREE.Group();
    catRoot.add(torso);

    const body = new THREE.Mesh(heroBodyGeo(), m.furVC);
    body.castShadow = true;
    body.receiveShadow = true;
    addOutline(body, 0.058);
    torso.add(body);

    for (const side of [-1, 1] as const) {
      const h = new THREE.Mesh(heroHaunchGeo(side), m.furVC);
      h.position.set(side * 0.108, 0.085, -0.01);
      h.rotation.y = side * 0.12;
      h.castShadow = true;
      h.receiveShadow = true;
      addOutline(h, 0.055);
      torso.add(h);
    }

    // hind paws peeking out in front of the haunches
    const hindPawGeo = heroHindPawGeo();
    for (const side of [-1, 1] as const) {
      const p = new THREE.Mesh(hindPawGeo, m.furByColor[C.furWhiteHi]);
      p.position.set(side * 0.136, 0.036, 0.085);
      p.rotation.y = side * 0.28;
      p.castShadow = true;
      p.receiveShadow = true;
      addOutline(p, 0.05);
      torso.add(p);
    }

    // front legs as pivots (the camera-side one lifts and waves when petted)
    const legGeo = heroLegGeo();
    const pawGeo = heroPawGeo();
    const beanGeo = new THREE.SphereGeometry(0.0095, 8, 6);
    const makeLeg = (side: 1 | -1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * 0.06, 0.19, 0.105);
      g.rotation.z = -side * 0.07;
      const limb = new THREE.Mesh(legGeo, m.furByColor[C.furWhite]);
      limb.castShadow = true;
      limb.receiveShadow = true;
      addOutline(limb, 0.048);
      g.add(limb);
      const paw = new THREE.Mesh(pawGeo, m.furByColor[C.furWhiteHi]);
      paw.castShadow = true;
      paw.receiveShadow = true;
      addOutline(paw, 0.048);
      g.add(paw);
      if (side === 1) {
        // pink paw pad + toe beans on the underside of the raised paw
        const pad = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), m.furByColor[C.pinkHi]);
        pad.scale.set(1.15, 0.38, 1.3);
        pad.position.set(0, -0.186, 0.062);
        pad.castShadow = false;
        g.add(pad);
        const beans: Array<[number, number, number]> = [
          [-0.03, -0.172, 0.09],
          [0, -0.18, 0.1],
          [0.03, -0.172, 0.09],
        ];
        for (const [bx, by, bz] of beans) {
          const bean = new THREE.Mesh(beanGeo, m.furByColor[C.pinkHi]);
          bean.scale.set(1, 0.6, 1.1);
          bean.position.set(bx, by, bz);
          bean.castShadow = false;
          g.add(bean);
        }
      }
      torso.add(g);
      return g;
    };
    const legL = makeLeg(-1);
    const legR = makeLeg(1);

    // tail: 7 nested pivots curling around the cat's left (+X) side
    const tail = buildTail(
      catRoot,
      {
        root: new THREE.Vector3(0.02, 0.06, -0.13),
        lengths: [0.078, 0.078, 0.078, 0.076, 0.074, 0.07, 0.06],
        radii: [0.043, 0.046, 0.047, 0.046, 0.044, 0.04, 0.033],
        yaws: [2.55, 1.55, 0.8, 0.35, 0.0, -0.45, -0.9],
        pitches: [-0.1, -0.15, -0.12, -0.05, 0.0, 0.1, 0.14],
        mats: [C.ginger, C.gingerDark, C.ginger, C.gingerDark, C.ginger, C.cream, C.cream].map(
          (c) => m.furByColor[c],
        ),
      },
      this.beadGeo,
      0.05,
    );

    // collar + golden bell
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.018, 8, 26), m.furByColor[C.collar]);
    collar.rotation.x = Math.PI / 2;
    collar.rotation.z = 0.06;
    collar.position.set(0, 0.318, 0.02);
    collar.castShadow = true;
    collar.receiveShadow = true;
    addOutline(collar, 0.045);
    catRoot.add(collar);

    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.034, 16, 12), m.goldMat);
    bell.position.set(0, 0.292, 0.122);
    bell.castShadow = true;
    addOutline(bell, 0.04);
    catRoot.add(bell);
    const bellSlit = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.007, 0.012), m.inkMat);
    bellSlit.position.set(0, 0.283, 0.151);
    catRoot.add(bellSlit);
    const bellRing = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.004, 6, 12), m.goldMat);
    bellRing.position.set(0, 0.323, 0.123);
    catRoot.add(bellRing);
    const bellGlow = makeGlowSprite('#ffd88a', 0.26, 0.08, 0.7);
    bellGlow.position.set(0, 0.295, 0.146);
    bellGlow.renderOrder = 8;
    catRoot.add(bellGlow);
    this.heroBellGlow = bellGlow;

    // ---- neck pivot → head ----
    const neck = new THREE.Group();
    neck.position.set(0, NECK_Y, 0.015);
    catRoot.add(neck);
    const head = new THREE.Group();
    head.position.set(0, HEAD_OFF_Y, HEAD_OFF_Z);
    neck.add(head);

    const headMesh = new THREE.Mesh(heroHeadGeo(), m.furVC);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    addOutline(headMesh, 0.058);
    head.add(headMesh);

    // ears
    const earGeo = makeEarGeo(0.082, 0.175, 0.026, 0.014);
    const innerEarGeo = makeEarGeo(0.05, 0.112, 0.005, 0.003);
    const earInnerZ = 0.013 + 0.014 + 0.002;
    const snowBits: SnowBit[] = [];
    const snowEarGeo = new THREE.SphereGeometry(0.03, 12, 8);
    const makeEar = (side: 1 | -1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * 0.1, 0.112, 0.006);
      g.rotation.set(-0.1, side * 0.14, side === 1 ? -0.44 : 0.36);
      const outer = new THREE.Mesh(earGeo, m.furByColor[side < 0 ? C.ginger : C.soot]);
      outer.castShadow = true;
      outer.receiveShadow = true;
      addOutline(outer, 0.05);
      g.add(outer);
      const inner = new THREE.Mesh(innerEarGeo, m.furByColor[C.pink]);
      inner.position.set(0, 0.026, earInnerZ);
      inner.castShadow = false;
      g.add(inner);
      const sn = new THREE.Mesh(snowEarGeo, m.snowMat);
      sn.position.set(side * 0.004, 0.167, 0.006);
      sn.visible = false;
      g.add(sn);
      snowBits.push({ mesh: sn, base: new THREE.Vector3(1, 0.62, 0.8) });
      head.add(g);
      return g;
    };
    const earL = makeEar(-1);
    const earR = makeEar(1);

    const snowHeadGeo = new THREE.SphereGeometry(0.07, 14, 10);
    const snowHead = new THREE.Mesh(snowHeadGeo, m.snowMat);
    snowHead.position.set(0, 0.163, 0.02);
    snowHead.visible = false;
    head.add(snowHead);
    snowBits.push({ mesh: snowHead, base: new THREE.Vector3(1.0, 0.36, 0.82) });

    // eyes (curved patches; open + happy squint)
    const eyeBase: Omit<FacePatchOpts, 'az'> = {
      rx: HEAD_RX,
      ry: HEAD_RY,
      rz: HEAD_RZ,
      el: 0.05,
      halfW: 0.054,
      halfH: 0.06,
      lift: 1.022,
      su: 14,
      sv: 12,
      deform: heroHeadDeform,
    };
    const patchL = makeFacePatch({ ...eyeBase, az: -0.4 });
    const patchR = makeFacePatch({ ...eyeBase, az: 0.4 });
    const makeEye = (patch: FacePatch): EyeRig => {
      const group = new THREE.Group();
      group.position.copy(patch.center);
      const open = new THREE.Mesh(patch.geometry, m.eyeOpenMat);
      open.renderOrder = 8;
      open.castShadow = false;
      open.frustumCulled = false;
      const happy = new THREE.Mesh(patch.geometry, m.eyeHappyHeroMat);
      happy.renderOrder = 9;
      happy.castShadow = false;
      happy.frustumCulled = false;
      happy.visible = false;
      group.add(open, happy);
      head.add(group);
      return { group, open, happy };
    };
    const eyeL = makeEye(patchL);
    const eyeR = makeEye(patchR);

    // nose
    const noseP = makeFacePatch({
      rx: HEAD_RX, ry: HEAD_RY, rz: HEAD_RZ, az: 0, el: -0.165, halfW: 0.026, halfH: 0.021, lift: 1.028, su: 10, sv: 8, deform: heroHeadDeform,
    });
    const nose = new THREE.Mesh(noseP.geometry, m.noseMat);
    nose.position.copy(noseP.center);
    nose.renderOrder = 11;
    nose.frustumCulled = false;
    head.add(nose);

    // ω mouth
    const mouthP = makeFacePatch({
      rx: HEAD_RX, ry: HEAD_RY, rz: HEAD_RZ, az: 0, el: -0.36, halfW: 0.049, halfH: 0.034, lift: 1.02, su: 12, sv: 10, deform: heroHeadDeform,
    });
    const mouth = new THREE.Mesh(mouthP.geometry, m.mouthMat);
    mouth.position.copy(mouthP.center);
    mouth.renderOrder = 10;
    mouth.frustumCulled = false;
    head.add(mouth);

    // blush
    for (const side of [-1, 1] as const) {
      const bp = makeFacePatch({
        rx: HEAD_RX, ry: HEAD_RY, rz: HEAD_RZ, az: side * 0.86, el: -0.19, halfW: 0.036, halfH: 0.021, lift: 1.014, su: 8, sv: 6, deform: heroHeadDeform,
      });
      const blush = new THREE.Mesh(bp.geometry, m.blushMat);
      blush.position.copy(bp.center);
      blush.renderOrder = 6;
      blush.frustumCulled = false;
      head.add(blush);
    }

    // whiskers: 3 per side, thin dark tapered cylinders
    const whiskerGeo = new THREE.CylinderGeometry(0.0019, 0.0032, 1, 5);
    whiskerGeo.translate(0, 0.5, 0);
    const upV = new THREE.Vector3(0, 1, 0);
    const baseP = new THREE.Vector3();
    const wDir = new THREE.Vector3();
    const whiskerEls = [-0.005, -0.085, -0.165];
    const whiskerAngles = [0.3, 0.02, -0.26];
    const whiskerLens = [0.155, 0.185, 0.16];
    for (const side of [-1, 1] as const) {
      for (let k = 0; k < 3; k++) {
        faceSurfPoint(HEAD_RX, HEAD_RY, HEAD_RZ, side * 0.68, whiskerEls[k], 1.01, heroHeadDeform, baseP);
        wDir.set(side * Math.cos(whiskerAngles[k]) * 0.93, Math.sin(whiskerAngles[k]), 0.3).normalize();
        const w = new THREE.Mesh(whiskerGeo, m.whiskerMat);
        w.position.copy(baseP);
        w.quaternion.setFromUnitVectors(upV, wDir);
        w.scale.set(1, whiskerLens[k], 1);
        w.castShadow = false;
        w.frustumCulled = false;
        head.add(w);
      }
    }

    // speech bubble 「にゃー」 (child of catRoot so it hops with the cat)
    const bubbleBase = new THREE.Vector3(0.4, 0.6, 0.16);
    const bubbleMat = new THREE.SpriteMaterial({
      map: m.bubbleHeroTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const bubble = new THREE.Sprite(bubbleMat);
    bubble.position.copy(bubbleBase);
    bubble.scale.set(BUBBLE_W, BUBBLE_H, 1);
    bubble.renderOrder = 22;
    bubble.visible = false;
    catRoot.add(bubble);

    this.hero = {
      catRoot,
      torso,
      neck,
      head,
      earL,
      earR,
      earBase: { lx: -0.1, ly: -0.14, lz: 0.36, rx: -0.1, ry: 0.14, rz: -0.44 },
      eyeL,
      eyeR,
      legL,
      legR,
      tail,
      bubble,
      bubbleBase,
      snowBits,
    };
  }

  /* ---------------- fish-market barrel + orange tabby ---------------- */

  private buildTabby(): void {
    const m = this.mats;
    const station = new THREE.Group();
    station.position.set(2.0, 1.0, -9.0);
    station.rotation.y = TABBY_YAW;
    this.group.add(station);
    this.tabbyStation = station;

    /* ---- barrel ---- */
    const rawBarrel: Array<[number, number]> = [
      [0.001, 0.008], [0.24, 0.008], [0.272, 0.05], [0.302, 0.19], [0.313, 0.325],
      [0.305, 0.45], [0.278, 0.59], [0.258, 0.645], [0.252, 0.657], [0.21, 0.66], [0.001, 0.66],
    ];
    const barrelPts = rawBarrel.map(([r, py]) => new THREE.Vector2(r, py));
    const barrel = new THREE.Mesh(new THREE.LatheGeometry(barrelPts, 28), m.barrelMat);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    addOutline(barrel, 0.065);
    station.add(barrel);

    const hoopGeo = new THREE.TorusGeometry(1, 0.058, 6, 28);
    for (const [hy, hr] of [[0.125, 0.295], [0.525, 0.297]] as const) {
      const hoop = new THREE.Mesh(hoopGeo, m.iron);
      hoop.scale.set(hr, hr, hr);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      hoop.castShadow = true;
      addOutline(hoop, 0.045);
      station.add(hoop);
    }

    /* ---- round straw mat on top ---- */
    const matGeo = new THREE.CylinderGeometry(0.305, 0.305, 0.034, 30);
    const strawMat = new THREE.Mesh(matGeo, [m.strawSideMat, m.strawTopMat, m.strawSideMat]);
    strawMat.position.y = 0.675;
    strawMat.castShadow = true;
    strawMat.receiveShadow = true;
    addOutline(strawMat, 0.05);
    station.add(strawMat);

    /* ---- little crate + fish bowl + bucket beside the barrel ---- */
    const crate = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.24, 0.28, 3, 0.02), m.crateMat);
    crate.position.set(0.62, 0.006 + 0.12, 0.2);
    crate.castShadow = true;
    crate.receiveShadow = true;
    addOutline(crate, 0.055);
    station.add(crate);
    this.buildBowl(station, 0.62, 0.246, 0.2, 0.82);
    this.buildBucket(station, -0.62, 0.006, 0.22, 0.85);

    const fill = new THREE.PointLight('#ffd9a6', 0, 3.0, 2);
    fill.position.set(0.28, 1.02, 0.56);
    station.add(fill);
    this.tabbyLight = fill;

    /* ===================== the orange tabby ===================== */
    const catRoot = new THREE.Group();
    catRoot.position.set(0, TABBY_ROOT_Y, 0);
    station.add(catRoot);

    const bodyGroup = new THREE.Group();
    catRoot.add(bodyGroup);
    const body = new THREE.Mesh(tabbyBodyGeo(), m.furVC);
    body.position.set(0, 0.125, -0.02);
    body.castShadow = true;
    body.receiveShadow = true;
    addOutline(body, 0.058);
    bodyGroup.add(body);

    // tucked front paws under the chin
    const tpawGeo = new THREE.SphereGeometry(0.045, 16, 12);
    tpawGeo.scale(1.0, 0.72, 1.25);
    tpawGeo.computeVertexNormals();
    for (const [px, pz] of [[0.075, 0.205], [0.175, 0.197]] as const) {
      const paw = new THREE.Mesh(tpawGeo, m.furByColor[C.furWhiteHi]);
      paw.position.set(px, 0.033, pz);
      paw.rotation.y = 0.25;
      paw.castShadow = true;
      paw.receiveShadow = true;
      addOutline(paw, 0.045);
      catRoot.add(paw);
    }

    // head
    const headBase = new THREE.Vector3(0.125, 0.195, 0.13);
    const headPivot = new THREE.Group();
    headPivot.position.copy(headBase);
    headPivot.rotation.set(0.08, 0.16, -0.1);
    catRoot.add(headPivot);

    const headMesh = new THREE.Mesh(tabbyHeadGeo(), m.furVC);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    addOutline(headMesh, 0.055);
    headPivot.add(headMesh);

    // ears
    const tearGeo = makeEarGeo(0.062, 0.125, 0.02, 0.011);
    const tinnerGeo = makeEarGeo(0.036, 0.078, 0.004, 0.002);
    const tSnowEarGeo = new THREE.SphereGeometry(0.022, 10, 7);
    const snowBits: SnowBit[] = [];
    const makeTabbyEar = (side: 1 | -1): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * 0.085, 0.095, 0.0);
      g.rotation.set(-0.12, side * 0.16, side === 1 ? -0.36 : 0.32);
      const outer = new THREE.Mesh(tearGeo, m.furByColor[C.ginger]);
      outer.castShadow = true;
      outer.receiveShadow = true;
      addOutline(outer, 0.045);
      g.add(outer);
      const inner = new THREE.Mesh(tinnerGeo, m.furByColor[C.pink]);
      inner.position.set(0, 0.02, 0.01 + 0.011 + 0.002);
      inner.castShadow = false;
      g.add(inner);
      const sn = new THREE.Mesh(tSnowEarGeo, m.snowMat);
      sn.position.set(side * 0.004, 0.118, 0.005);
      sn.visible = false;
      g.add(sn);
      snowBits.push({ mesh: sn, base: new THREE.Vector3(1, 0.6, 0.8) });
      headPivot.add(g);
      return g;
    };
    const earL = makeTabbyEar(-1);
    const earR = makeTabbyEar(1);

    // sleeping closed eyes + happy arcs (crossfaded when petted)
    const eyeClosed: THREE.Mesh[] = [];
    const eyeHappy: THREE.Mesh[] = [];
    for (const side of [-1, 1] as const) {
      const cp = makeFacePatch({
        rx: 0.145, ry: 0.132, rz: 0.125, az: side * 0.4, el: 0.03, halfW: 0.04, halfH: 0.021, lift: 1.022, su: 12, sv: 6,
      });
      const cm = new THREE.Mesh(cp.geometry, m.eyeClosedMat);
      cm.position.copy(cp.center);
      cm.renderOrder = 8;
      cm.frustumCulled = false;
      cm.castShadow = false;
      headPivot.add(cm);
      eyeClosed.push(cm);

      const hp = makeFacePatch({
        rx: 0.145, ry: 0.132, rz: 0.125, az: side * 0.4, el: 0.055, halfW: 0.041, halfH: 0.037, lift: 1.022, su: 12, sv: 8,
      });
      const hm = new THREE.Mesh(hp.geometry, m.eyeHappyTabbyMat);
      hm.position.copy(hp.center);
      hm.renderOrder = 9;
      hm.frustumCulled = false;
      hm.castShadow = false;
      hm.visible = false;
      headPivot.add(hm);
      eyeHappy.push(hm);
    }

    // cream muzzle patch
    const muzzleP = makeFacePatch({
      rx: 0.145, ry: 0.132, rz: 0.125, az: 0, el: -0.27, halfW: 0.074, halfH: 0.052, lift: 1.008, su: 10, sv: 8,
    });
    const muzzle = new THREE.Mesh(muzzleP.geometry, m.muzzleMat);
    muzzle.position.copy(muzzleP.center);
    muzzle.renderOrder = 4;
    muzzle.frustumCulled = false;
    headPivot.add(muzzle);

    const tnoseP = makeFacePatch({
      rx: 0.145, ry: 0.132, rz: 0.125, az: 0, el: -0.16, halfW: 0.018, halfH: 0.014, lift: 1.028, su: 8, sv: 6,
    });
    const tnose = new THREE.Mesh(tnoseP.geometry, m.noseMat);
    tnose.position.copy(tnoseP.center);
    tnose.renderOrder = 11;
    tnose.frustumCulled = false;
    headPivot.add(tnose);

    const tmouthP = makeFacePatch({
      rx: 0.145, ry: 0.132, rz: 0.125, az: 0, el: -0.35, halfW: 0.032, halfH: 0.024, lift: 1.02, su: 8, sv: 6,
    });
    const tmouth = new THREE.Mesh(tmouthP.geometry, m.mouthMat);
    tmouth.position.copy(tmouthP.center);
    tmouth.renderOrder = 10;
    tmouth.frustumCulled = false;
    headPivot.add(tmouth);

    // a couple of whiskers each side
    const twGeo = new THREE.CylinderGeometry(0.0015, 0.0026, 1, 4);
    twGeo.translate(0, 0.5, 0);
    const upV = new THREE.Vector3(0, 1, 0);
    const bPos = new THREE.Vector3();
    const bDir = new THREE.Vector3();
    for (const side of [-1, 1] as const) {
      for (const [k, el] of [-0.02, -0.12].entries()) {
        faceSurfPoint(0.145, 0.132, 0.125, side * 0.66, el, 1.01, undefined, bPos);
        bDir.set(side * 0.93, k === 0 ? 0.2 : -0.18, 0.3).normalize();
        const w = new THREE.Mesh(twGeo, m.whiskerMat);
        w.position.copy(bPos);
        w.quaternion.setFromUnitVectors(upV, bDir);
        w.scale.set(1, k === 0 ? 0.115 : 0.13, 1);
        w.frustumCulled = false;
        headPivot.add(w);
      }
    }

    // snow on head + back
    const tSnowHead = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), m.snowMat);
    tSnowHead.position.set(0, 0.122, 0.01);
    tSnowHead.visible = false;
    headPivot.add(tSnowHead);
    snowBits.push({ mesh: tSnowHead, base: new THREE.Vector3(1, 0.34, 0.82) });

    const tSnowBody = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), m.snowMat);
    tSnowBody.position.set(0, 0.245, -0.02);
    tSnowBody.scale.set(1, 0.3, 0.82);
    tSnowBody.visible = false;
    catRoot.add(tSnowBody);
    snowBits.push({ mesh: tSnowBody, base: new THREE.Vector3(1, 0.3, 0.82) });

    // tail curled around the front-left of the body
    const tail = buildTail(
      catRoot,
      {
        root: new THREE.Vector3(-0.19, 0.065, -0.05),
        lengths: [0.085, 0.085, 0.08, 0.08, 0.075, 0.065],
        radii: [0.044, 0.046, 0.045, 0.043, 0.04, 0.034],
        yaws: [-0.95, -0.2, 0.45, 1.0, 1.45, 1.65],
        pitches: [0.05, 0.06, 0.04, 0.02, 0.0, 0.0],
        mats: [C.ginger, C.gingerDark, C.ginger, C.gingerDark, C.ginger, C.cream].map(
          (c) => m.furByColor[c],
        ),
      },
      this.beadGeo,
      0.05,
    );

    // speech bubble 「にゃん」
    const bubbleBase = new THREE.Vector3(0.33, 0.56, 0.24);
    const bubbleMat = new THREE.SpriteMaterial({
      map: m.bubbleTabbyTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const bubble = new THREE.Sprite(bubbleMat);
    bubble.position.copy(bubbleBase);
    bubble.scale.set(0.32, 0.32 * (300 / 384), 1);
    bubble.renderOrder = 22;
    bubble.visible = false;
    catRoot.add(bubble);

    this.tabby = {
      catRoot,
      body: bodyGroup,
      headPivot,
      headBase,
      earL,
      earR,
      earBase: { lx: -0.12, ly: -0.16, lz: 0.32, rx: -0.12, ry: 0.16, rz: -0.36 },
      eyeClosed,
      eyeHappy,
      tail,
      bubble,
      bubbleBase,
      snowBits,
    };
  }

  /* ---------------- per-frame update ---------------- */

  update(env: Environment, time: number, dt: number, camera?: THREE.Camera, pointer?: THREE.Vector2): void {
    const d = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
    if (camera) this.lastCamera = camera;
    const cam = camera ?? this.lastCamera;
    const m = this.mats;
    const hero = this.hero;
    const tb = this.tabby;

    /* -------- timers -------- */
    this.heroHappy = Math.max(0, this.heroHappy - d);
    this.tabbyHappy = Math.max(0, this.tabbyHappy - d);
    const happyE = smoothstep(0, 0.22, this.heroHappy);
    const tabbyE = smoothstep(0, 0.22, this.tabbyHappy);

    /* -------- hero look-at target -------- */
    const yawS = Math.sin(HERO_YAW);
    const yawC = Math.cos(HERO_YAW);
    let tYaw = 0;
    let tPitch = 0;
    let near = 0;
    if (cam) {
      cam.updateMatrixWorld();
      if (pointer) {
        const moved = Math.abs(pointer.x - this.lastPtrX) + Math.abs(pointer.y - this.lastPtrY);
        if (moved > 0.012) this.ptrIdle = 0;
        this.lastPtrX = pointer.x;
        this.lastPtrY = pointer.y;
        this.ptrIdle += d;
        // how close is the pointer to the kitten on screen? (ear perk)
        this.tmpA.copy(this.heroHeadWorld).project(cam);
        if (this.tmpA.z > -1 && this.tmpA.z < 1) {
          const aspect = (cam as THREE.PerspectiveCamera).aspect || 1.78;
          const dnx = (pointer.x - this.tmpA.x) * aspect;
          const dny = pointer.y - this.tmpA.y;
          near = clamp(1 - Math.hypot(dnx, dny) / 0.36, 0, 1);
        }
      } else {
        this.ptrIdle += d;
      }
      this.nearPtr = damp(this.nearPtr, near, 6, d);

      if (pointer && this.ptrIdle < 2.4) {
        // pointer ray → point at the cat's depth
        this.tmpA.set(pointer.x, pointer.y, 0.5).unproject(cam);
        this.tmpB.copy(this.tmpA).sub(cam.position).normalize();
        const camDist = this.tmpC.copy(this.heroHeadWorld).sub(cam.position).length();
        this.tmpA.copy(cam.position).addScaledVector(this.tmpB, camDist);
        const dx = this.tmpA.x - this.heroHeadWorld.x;
        const dy = this.tmpA.y - this.heroHeadWorld.y;
        const dz = this.tmpA.z - this.heroHeadWorld.z;
        const lx = dx * yawC - dz * yawS;
        const lz = dx * yawS + dz * yawC;
        tYaw = clamp(Math.atan2(lx, lz), -0.62, 0.62);
        tPitch = clamp(Math.atan2(dy, Math.hypot(lx, lz) + 1e-4), -0.34, 0.36);
      } else {
        // idle: softly look toward the camera, with slow curious glances
        const dx = cam.position.x - this.heroHeadWorld.x;
        const dy = cam.position.y - this.heroHeadWorld.y;
        const dz = cam.position.z - this.heroHeadWorld.z;
        const lx = dx * yawC - dz * yawS;
        const lz = dx * yawS + dz * yawC;
        const camYaw = clamp(Math.atan2(lx, lz), -0.6, 0.6);
        const camPitch = clamp(Math.atan2(dy, Math.hypot(lx, lz) + 1e-4), -0.3, 0.36);
        tYaw = camYaw * 0.55 + 0.17 * Math.sin(time * 0.33 + 0.5) + 0.07 * Math.sin(time * 0.79 + 2.0);
        tPitch = camPitch * 0.35 + 0.03 * Math.sin(time * 0.47 + 1.0);
      }
    } else {
      tYaw = 0.08 + 0.14 * Math.sin(time * 0.31 + 0.4);
      tPitch = 0.02 + 0.04 * Math.sin(time * 0.53);
    }
    this.lookYaw = damp(this.lookYaw, tYaw, 4.6, d);
    this.lookPitch = damp(this.lookPitch, tPitch, 4.6, d);
    this.bodyYaw = damp(this.bodyYaw, this.lookYaw * 0.22, 4.2, d);
    this.perk = damp(this.perk, Math.max(this.nearPtr, smoothstep(0.25, 0.9, this.heroHappy)), 7, d);

    /* -------- blink -------- */
    this.blinkTimer -= d;
    if (this.blinkAnim < 0 && this.blinkTimer <= 0 && this.happyEye < 0.35) {
      this.blinkAnim = 0;
      this.blinkTimer = 2.4 + this.rng() * 3.0;
    }
    let blinkOpen = 1;
    if (this.blinkAnim >= 0) {
      this.blinkAnim += d / 0.16;
      if (this.blinkAnim >= 1) {
        this.blinkAnim = -1;
        if (this.rng() < 0.28) this.blinkTimer = 0.28;
      } else {
        blinkOpen = 1 - 0.92 * Math.pow(Math.sin(Math.PI * this.blinkAnim), 1.25);
      }
    }

    /* -------- happy eye crossfade -------- */
    this.happyEye = damp(this.happyEye, this.heroHappy > 0.55 ? 1 : 0, 14, d);
    m.eyeOpenMat.opacity = clamp(1 - this.happyEye, 0, 1);
    m.eyeHappyHeroMat.opacity = clamp(this.happyEye, 0, 1);
    const openVis = this.happyEye < 0.985;
    const happyVis = this.happyEye > 0.02;
    hero.eyeL.open.visible = openVis;
    hero.eyeR.open.visible = openVis;
    hero.eyeL.happy.visible = happyVis;
    hero.eyeR.happy.visible = happyVis;
    const eyeScaleY = Math.max(0.07, blinkOpen);
    hero.eyeL.open.scale.y = eyeScaleY;
    hero.eyeR.open.scale.y = eyeScaleY;

    /* -------- ear twitch timers -------- */
    this.earTimerL -= d;
    if (this.earTimerL <= 0) {
      this.earTimerL = 3.2 + this.rng() * 4.6;
      if (this.heroHappy < 0.4) this.earAnimL = 0;
    }
    this.earTimerR -= d;
    if (this.earTimerR <= 0) {
      this.earTimerR = 3.6 + this.rng() * 4.4;
      if (this.heroHappy < 0.4) this.earAnimR = 0;
    }
    let twL = 0;
    let twR = 0;
    if (this.earAnimL >= 0) {
      this.earAnimL += d / 0.3;
      if (this.earAnimL >= 1) this.earAnimL = -1;
      else twL = Math.sin(Math.PI * this.earAnimL);
    }
    if (this.earAnimR >= 0) {
      this.earAnimR += d / 0.3;
      if (this.earAnimR >= 1) this.earAnimR = -1;
      else twR = Math.sin(Math.PI * this.earAnimR);
    }

    /* -------- hero breathing + bounce -------- */
    const breath = Math.sin(time * TAU * 0.35 + 0.4);
    this.bounceV += (-150 * this.bounceY - 11 * this.bounceV) * d;
    this.bounceY += this.bounceV * d;
    if (Math.abs(this.bounceY) < 0.0003 && Math.abs(this.bounceV) < 0.01) {
      this.bounceY = 0;
      this.bounceV = 0;
    }
    const sq = clamp(this.bounceV * 0.03, -0.045, 0.045);
    hero.catRoot.position.y = CAT_ROOT_Y + this.bounceY;
    hero.catRoot.scale.set(1 - 0.4 * sq, 1 + sq, 1 - 0.4 * sq);
    hero.catRoot.rotation.y = this.bodyYaw;

    hero.torso.scale.set(1 + 0.012 * breath, 1 + 0.022 * breath, 1 + 0.012 * breath);

    /* -------- head / neck / tilt -------- */
    hero.neck.position.y = NECK_Y + 0.006 * breath + 0.004 * happyE * Math.sin(time * 10.0);
    hero.neck.rotation.y = clamp(this.lookYaw - this.bodyYaw, -0.62, 0.62);
    hero.neck.rotation.x = -this.lookPitch;
    hero.head.rotation.z =
      0.07 + this.lookYaw * 0.2 - this.lookPitch * 0.1 + happyE * (0.05 + 0.045 * Math.sin(time * 10.5));
    hero.head.rotation.x =
      -0.04 - this.lookPitch * 0.55 + 0.018 * breath + happyE * 0.05 * Math.sin(time * 9.2 + 1.0);

    /* -------- ears -------- */
    const eb = hero.earBase;
    const ph = this.perk;
    hero.earL.rotation.set(eb.lx + ph * 0.24 + twL * 0.16, eb.ly, eb.lz - ph * 0.1 + twL * 0.26);
    hero.earR.rotation.set(eb.rx + ph * 0.24 + twR * 0.16, eb.ry, eb.rz + ph * 0.1 - twR * 0.26);

    /* -------- happy paw lift / wave (camera-side front paw) -------- */
    const lift =
      smoothstep(1.7, 1.45, this.heroHappy) * smoothstep(0.78, 1.06, this.heroHappy);
    hero.legR.rotation.x = -0.78 * lift;
    hero.legR.rotation.z = -0.07 + lift * (0.22 + 0.2 * Math.sin((1.7 - this.heroHappy) * 18));

    /* -------- hero tail (7 nested pivots) -------- */
    const wag = smoothstep(0, 0.22, this.heroHappy);
    this.tailPhase += d * TAU * (0.42 + 0.32 * wag) * (0.9 + 0.2 * env.wind);
    const ht = hero.tail;
    const hn = ht.pivots.length;
    const flick = Math.pow(Math.max(0, Math.sin(time * 0.71 + 1.1)), 8) * 0.22;
    for (let i = 0; i < hn; i++) {
      const k = i / (hn - 1);
      const p = ht.pivots[i];
      const sw = Math.sin(this.tailPhase - i * 0.62);
      p.rotation.y = ht.yaws[i] + sw * (0.1 + 0.2 * wag) * (0.35 + 0.65 * k) + (i >= hn - 2 ? flick : 0);
      p.rotation.x =
        ht.pitches[i] +
        Math.sin(this.tailPhase * 0.5 - i * 0.4 + 0.6) * 0.03 * (0.3 + k) +
        wag * Math.sin(this.tailPhase * 1.5 - i * 0.5) * 0.03 * k;
    }

    /* -------- hero speech bubble -------- */
    if (this.heroBubbleAge >= 0) {
      this.heroBubbleAge += d;
      const a = this.heroBubbleAge;
      if (a >= 1.35) {
        this.heroBubbleAge = -1;
        hero.bubble.visible = false;
      } else {
        hero.bubble.visible = true;
        const pop = easeOutBack(clamp(a / 0.2, 0, 1));
        const fade = 1 - smoothstep(0.98, 1.27, a);
        const sc = 0.4 + 0.6 * pop;
        hero.bubble.scale.set(BUBBLE_W * sc, BUBBLE_H * sc, 1);
        hero.bubble.position.set(
          hero.bubbleBase.x,
          hero.bubbleBase.y + 0.035 * easeOutCubic(clamp(a / 1.2, 0, 1)),
          hero.bubbleBase.z,
        );
        (hero.bubble.material as THREE.SpriteMaterial).opacity = fade;
      }
    }

    /* -------- rising hearts / notes -------- */
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += d;
      const t = p.age / p.life;
      if (t >= 1) {
        p.active = false;
        p.sprite.visible = false;
        p.mat.opacity = 0;
        continue;
      }
      const rise = easeOutCubic(Math.min(1, t * 1.15));
      p.sprite.position.set(
        p.x + p.drift * t + 0.03 * Math.sin(t * 5.5 + p.phase),
        p.y + 0.17 * rise,
        p.z + 0.04 * t,
      );
      const sc = p.size * (0.55 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.6)));
      p.sprite.scale.set(sc, sc, 1);
      p.mat.opacity = (t < 0.12 ? t / 0.12 : 1) * (1 - smoothstep(0.55, 1.0, t));
    }

    /* -------- snow dusting (hero) -------- */
    const snowAmt = smoothstep(0.18, 0.65, env.snowCover);
    const snowOn = snowAmt > 0.03;
    const snowS = 0.35 + 0.65 * snowAmt;
    for (const b of hero.snowBits) {
      b.mesh.visible = snowOn;
      if (snowOn) b.mesh.scale.set(b.base.x * snowS, b.base.y * snowS, b.base.z * snowS);
    }

    /* ================= tabby ================= */
    const breath2 = Math.sin(time * TAU * 0.27 + 1.1);
    tb.body.scale.set(1 + 0.015 * breath2, 1 + 0.032 * breath2, 1 + 0.015 * breath2);
    tb.headPivot.position.set(tb.headBase.x, tb.headBase.y + 0.012 * breath2 + 0.028 * tabbyE, tb.headBase.z);
    tb.headPivot.rotation.x = 0.08 - 0.14 * tabbyE + 0.03 * breath2;
    tb.headPivot.rotation.y = 0.16 + 0.05 * Math.sin(time * 0.21 + 1.0);
    tb.headPivot.rotation.z = -0.1 + 0.05 * tabbyE + 0.015 * Math.sin(time * 0.3);

    this.tabbyEye = damp(this.tabbyEye, this.tabbyHappy > 0.55 ? 1 : 0, 12, d);
    m.eyeClosedMat.opacity = clamp(1 - this.tabbyEye, 0, 1);
    m.eyeHappyTabbyMat.opacity = clamp(this.tabbyEye, 0, 1);
    const closedVis = this.tabbyEye < 0.985;
    const tabbyHappyVis = this.tabbyEye > 0.02;
    for (let i = 0; i < tb.eyeClosed.length; i++) tb.eyeClosed[i].visible = closedVis;
    for (let i = 0; i < tb.eyeHappy.length; i++) tb.eyeHappy[i].visible = tabbyHappyVis;

    // tabby ear twitches
    this.tabbyEarTimerL -= d;
    if (this.tabbyEarTimerL <= 0) {
      this.tabbyEarTimerL = 3.8 + this.rng() * 4.4;
      if (this.tabbyHappy < 0.4) this.tabbyEarAnimL = 0;
    }
    this.tabbyEarTimerR -= d;
    if (this.tabbyEarTimerR <= 0) {
      this.tabbyEarTimerR = 4.1 + this.rng() * 4.2;
      if (this.tabbyHappy < 0.4) this.tabbyEarAnimR = 0;
    }
    let twTL = 0;
    let twTR = 0;
    if (this.tabbyEarAnimL >= 0) {
      this.tabbyEarAnimL += d / 0.32;
      if (this.tabbyEarAnimL >= 1) this.tabbyEarAnimL = -1;
      else twTL = Math.sin(Math.PI * this.tabbyEarAnimL);
    }
    if (this.tabbyEarAnimR >= 0) {
      this.tabbyEarAnimR += d / 0.32;
      if (this.tabbyEarAnimR >= 1) this.tabbyEarAnimR = -1;
      else twTR = Math.sin(Math.PI * this.tabbyEarAnimR);
    }
    const perkT = smoothstep(0.2, 0.85, this.tabbyHappy);
    const teb = tb.earBase;
    tb.earL.rotation.set(teb.lx + perkT * 0.22 + twTL * 0.15, teb.ly, teb.lz - perkT * 0.08 + twTL * 0.24);
    tb.earR.rotation.set(teb.rx + perkT * 0.22 + twTR * 0.15, teb.ry, teb.rz + perkT * 0.08 - twTR * 0.24);

    // tabby tail
    const wagT = smoothstep(0, 0.22, this.tabbyHappy);
    this.tailPhase2 += d * TAU * (0.28 + 0.34 * wagT);
    const tt = tb.tail;
    const tn = tt.pivots.length;
    for (let i = 0; i < tn; i++) {
      const k = i / (tn - 1);
      const p = tt.pivots[i];
      p.rotation.y = tt.yaws[i] + Math.sin(this.tailPhase2 - i * 0.55) * (0.035 + 0.11 * wagT) * (0.4 + 0.6 * k);
      p.rotation.x = tt.pitches[i] + Math.sin(this.tailPhase2 * 0.6 - i * 0.4) * 0.02 * (0.4 + k);
    }

    // tabby speech bubble
    if (this.tabbyBubbleAge >= 0) {
      this.tabbyBubbleAge += d;
      const a = this.tabbyBubbleAge;
      if (a >= 1.35) {
        this.tabbyBubbleAge = -1;
        tb.bubble.visible = false;
      } else {
        tb.bubble.visible = true;
        const pop = easeOutBack(clamp(a / 0.2, 0, 1));
        const fade = 1 - smoothstep(0.98, 1.27, a);
        const sc = 0.4 + 0.6 * pop;
        tb.bubble.scale.set(0.32 * sc, 0.32 * (300 / 384) * sc, 1);
        tb.bubble.position.set(
          tb.bubbleBase.x,
          tb.bubbleBase.y + 0.03 * easeOutCubic(clamp(a / 1.2, 0, 1)),
          tb.bubbleBase.z,
        );
        (tb.bubble.material as THREE.SpriteMaterial).opacity = fade;
      }
    }

    // tabby snow
    for (const b of tb.snowBits) {
      b.mesh.visible = snowOn;
      if (snowOn) b.mesh.scale.set(b.base.x * snowS, b.base.y * snowS, b.base.z * snowS);
    }

    /* ================= environment-driven look ================= */
    const night = clamp(env.night, 0, 1);
    const lamp = clamp(env.lampGlow, 0, 1);
    for (const mat of m.nightMats) mat.emissiveIntensity = 0.03 + 0.1 * night;
    m.goldMat.emissiveIntensity = 0.35 + 0.55 * lamp;
    this.heroLight.intensity = lamp * HERO_FILL_GAIN;
    this.tabbyLight.intensity = lamp * TABBY_FILL_GAIN;
    (this.heroBellGlow.material as THREE.SpriteMaterial).opacity = 0.05 + 0.5 * lamp;
    (this.heroLanternGlow.material as THREE.SpriteMaterial).opacity = 0.06 + 0.62 * lamp;
    m.lanternMat.color.copy(this.dayPaper).lerp(this.nightPaper, lamp);
  }
}

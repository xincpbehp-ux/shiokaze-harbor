/**
 * Pier system — the handcrafted wooden main pier + T-head that the hero cat sits on,
 * plus the stone breakwater arm with its red beacon on the right of the harbor.
 *
 * Layout (see core/config.ts):
 *   main stem  : x ∈ [-10, -1],  z ∈ [-8, 18],  deck top y = 1.35
 *   T-head     : x ∈ [-14, 3],   z ∈ [18, 23.5], deck top y = 1.35
 *   breakwater : stone arm from the quay (≈ x 33, z -9) to a round tip platform at
 *                (≈ 39.85, 10.0); red beacon on the tip, top ≈ 5.1.
 *
 * Everything is merged into a handful of vertex-coloured meshes (deck planks, beams,
 * piles, railings, masonry, tetrapods …) and ink-outlined with the shared toon helpers.
 * The only per-frame work is the beacon glow pulse, snow / wetness tinting and a
 * handful of foam sprite opacities — no allocations.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT, INK } from '../core/config';
import type { Environment } from '../core/env';
import { toonMat, basicMat, additiveMat, addOutline } from '../core/toon';
import {
  makeGlowSprite,
  mulberry32,
  makeCanvasTexture,
  roundRect,
  clamp,
  lerp,
  smoothstep,
  TAU,
  JP_SERIF,
} from '../core/utils';

/* ------------------------------------------------------------------ */
/* Small geometry helpers                                              */
/* ------------------------------------------------------------------ */

type ColorSpec = THREE.ColorRepresentation | ((x: number, y: number, z: number) => THREE.Color);

const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

/** Compose a transform. Euler order YXZ so yaw is applied after local pitch/roll. */
function M(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  _euler.set(rx, ry, rz, 'YXZ');
  _quat.setFromEuler(_euler);
  return new THREE.Matrix4().compose(_pos.set(x, y, z), _quat, _one);
}

const _zAxis = new THREE.Vector3(0, 0, 1);

/**
 * Accumulates transformed, vertex-coloured primitive geometries and merges them into
 * one BufferGeometry. Keeps every mesh count low (and outlines cheap).
 */
class Bucket {
  private geos: THREE.BufferGeometry[] = [];

  add(
    geo: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
    color: ColorSpec,
    uvScale?: [number, number],
    flat = false,
  ): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    }
    if (uvScale) {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale[0], uv.getY(i) * uvScale[1]);
    }
    if (flat) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const n = pos.count;
    const cols = new Float32Array(n * 3);
    if (typeof color === 'function') {
      for (let i = 0; i < n; i++) {
        const c = color(pos.getX(i), pos.getY(i), pos.getZ(i));
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
    } else {
      _c0.set(color);
      for (let i = 0; i < n; i++) {
        cols[i * 3] = _c0.r;
        cols[i * 3 + 1] = _c0.g;
        cols[i * 3 + 2] = _c0.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.geos.push(g);
  }

  build(): THREE.BufferGeometry | null {
    if (this.geos.length === 0) return null;
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    return merged;
  }
}

const _c0 = new THREE.Color();

/** Add a box that spans from point a to point b (centre line), w wide / h tall in cross-section. */
function beamBox(
  a: THREE.Vector3,
  b: THREE.Vector3,
  w: number,
  h: number,
  bucket: Bucket,
  color: ColorSpec,
  uv?: [number, number],
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.001) return;
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(_zAxis, dir.normalize());
  const m = new THREE.Matrix4().compose(mid, q, _one);
  bucket.add(new THREE.BoxGeometry(w, h, len), m, color, uv);
}

function pick<T>(rnd: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

/** Tileable, light grayscale wood grain (multiplied by vertex colours). */
function makeWoodTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(0x51a7);
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#efefef';
      ctx.fillRect(0, 0, w, h);
      // Long wavy grain lines running along U (the plank's long axis).
      for (let i = 0; i < 110; i++) {
        const y = rnd() * h;
        const amp = 1.2 + rnd() * 5;
        const tone = 168 + Math.floor(rnd() * 62);
        ctx.strokeStyle = `rgba(${tone},${tone - 4},${tone - 8},${0.1 + rnd() * 0.26})`;
        ctx.lineWidth = 0.6 + rnd() * 2.4;
        ctx.beginPath();
        for (let x = -4; x <= w + 4; x += 8) {
          const yy = y + Math.sin(x * 0.032 + i * 1.7) * amp + Math.sin(x * 0.009 + i * 0.6) * amp * 0.9;
          if (x < 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      // A few knots and short seasoning cracks.
      for (let k = 0; k < 4; k++) {
        const x = rnd() * w;
        const y = rnd() * h;
        for (let r = 13; r > 1; r -= 2) {
          ctx.strokeStyle = `rgba(130, 110, 90, ${0.12 + (13 - r) * 0.024})`;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.ellipse(x, y, r * 1.9, r * 0.62, 0.18, 0, TAU);
          ctx.stroke();
        }
      }
      for (let i = 0; i < 14; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        ctx.strokeStyle = `rgba(250, 246, 238, ${0.18 + rnd() * 0.2})`;
        ctx.lineWidth = 0.8 + rnd();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 12 + rnd() * 34, y + (rnd() - 0.5) * 6);
        ctx.stroke();
      }
    },
    { wrap: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace },
  );
}

/** Tileable, light grayscale mottled stone (multiplied by vertex colours). */
function makeStoneTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(0x570e);
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 240; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const r = 3 + rnd() * 14;
        const g = 160 + Math.floor(rnd() * 72);
        ctx.fillStyle = `rgba(${g},${g},${g + (rnd() < 0.3 ? 8 : 0)},${0.05 + rnd() * 0.13})`;
        ctx.beginPath();
        ctx.ellipse(x, y, r * (1 + rnd()), r * (0.45 + rnd() * 0.6), rnd() * 3, 0, TAU);
        ctx.fill();
      }
      for (let i = 0; i < 480; i++) {
        const b = rnd() < 0.55 ? 140 : 250;
        ctx.fillStyle = `rgba(${b},${b},${b},0.32)`;
        ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.8, 1 + rnd() * 1.8);
      }
      // hairline cracks
      for (let i = 0; i < 8; i++) {
        let x = rnd() * w;
        let y = rnd() * h;
        ctx.strokeStyle = 'rgba(90, 92, 96, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let s = 0; s < 5; s++) {
          x += (rnd() - 0.5) * 28 + 8;
          y += (rnd() - 0.5) * 24;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // pale lichen flecks
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(255, 252, 240, ${0.25 + rnd() * 0.35})`;
        ctx.beginPath();
        ctx.arc(rnd() * w, rnd() * h, 1 + rnd() * 2.4, 0, TAU);
        ctx.fill();
      }
    },
    { wrap: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace },
  );
}

/** Entrance gate sign board: 「潮風桟橋」 on warm paper with a vermilion seal. */
function makeSignTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(1024, 264, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f7eed8');
    g.addColorStop(0.5, '#efe1c4');
    g.addColorStop(1, '#e2cfaa');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const rnd = mulberry32(0x51a66);
    for (let i = 0; i < 800; i++) {
      ctx.fillStyle = `rgba(110, 82, 48, ${0.02 + rnd() * 0.05})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 5, 1 + rnd() * 2);
    }
    ctx.strokeStyle = '#2a3550';
    ctx.lineWidth = 9;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = 'rgba(42, 53, 80, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    for (const [cx, cy] of [
      [44, 44],
      [w - 44, 44],
      [44, h - 44],
      [w - 44, h - 44],
    ]) {
      ctx.fillStyle = '#b63a2c';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#222a42';
    ctx.font = `bold 126px ${JP_SERIF}`;
    const chars = ['潮', '風', '桟', '橋'];
    const xs = [176, 318, 460, 602];
    for (let i = 0; i < chars.length; i++) ctx.fillText(chars[i], xs[i], 108);
    ctx.fillStyle = 'rgba(42, 53, 80, 0.82)';
    ctx.font = '600 24px Georgia, "Times New Roman", serif';
    ctx.fillText('S H I O K A Z E   S A N B A S H I', 392, 216);
    // vermilion seal
    ctx.fillStyle = '#c23d2e';
    roundRect(ctx, 786, 68, 112, 112, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.55)';
    ctx.lineWidth = 2;
    roundRect(ctx, 794, 76, 96, 96, 8);
    ctx.stroke();
    ctx.fillStyle = '#f8ecd6';
    ctx.font = `bold 70px ${JP_SERIF}`;
    ctx.fillText('汐', 842, 126);
    ctx.fillStyle = 'rgba(42, 53, 80, 0.78)';
    ctx.font = `bold 24px ${JP_SERIF}`;
    ctx.fillText('漁', 946, 86);
    ctx.fillText('港', 946, 122);
    ctx.fillText('第', 946, 158);
    ctx.fillText('一', 946, 194);
  });
}

/** Small enamel plate for the beacon pedestal. */
function makePlaqueTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(512, 248, (ctx, w, h) => {
    ctx.fillStyle = '#efe8d6';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#28344c';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.strokeStyle = 'rgba(40, 52, 76, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#243048';
    ctx.font = `bold 62px ${JP_SERIF}`;
    ctx.fillText('汐風漁港', 256, 76);
    ctx.font = `bold 44px ${JP_SERIF}`;
    ctx.fillText('東防波堤灯標', 256, 142);
    ctx.fillStyle = '#b63a2c';
    ctx.font = '600 22px Georgia, "Times New Roman", serif';
    ctx.fillText('SHIOKAZE EAST BREAKWATER LIGHT', 256, 198);
    // small red lamp dot
    ctx.fillStyle = '#d9433a';
    ctx.beginPath();
    ctx.arc(60, 76, 12, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f6e9cf';
    ctx.beginPath();
    ctx.arc(60, 76, 5, 0, TAU);
    ctx.fill();
  });
}

/* ------------------------------------------------------------------ */
/* PierSystem                                                          */
/* ------------------------------------------------------------------ */

export class PierSystem {
  readonly group = new THREE.Group();

  private woodTex!: THREE.CanvasTexture;
  private stoneTex!: THREE.CanvasTexture;
  private plankMat!: THREE.MeshToonMaterial;
  private woodMat!: THREE.MeshToonMaterial;
  private stoneMat!: THREE.MeshToonMaterial;
  private metalMat!: THREE.MeshToonMaterial;
  private darkMat!: THREE.MeshToonMaterial;
  private snowMat!: THREE.MeshToonMaterial;
  private signMat!: THREE.MeshToonMaterial;
  private beaconGlassMat!: THREE.MeshBasicMaterial;
  private beaconSpillMat!: THREE.MeshBasicMaterial;
  private beaconHalo!: THREE.Sprite;
  private beaconHaloWide!: THREE.Sprite;
  private beaconReflect!: THREE.Sprite;
  private foamSprites: { sprite: THREE.Sprite; base: number; phase: number; speed: number }[] = [];
  private readonly snowBucket = new Bucket();
  private snowMesh: THREE.Mesh | null = null;
  private snowAmt = -1;
  private wetAmt = -1;

  constructor() {
    this.group.name = 'pier';
    const rnd = mulberry32(20261214);

    this.woodTex = makeWoodTexture();
    this.stoneTex = makeStoneTexture();

    this.plankMat = toonMat(0xffffff, { vertexColors: true, map: this.woodTex });
    this.woodMat = toonMat(0xffffff, { vertexColors: true, map: this.woodTex });
    this.stoneMat = toonMat(0xffffff, { vertexColors: true, map: this.stoneTex });
    this.metalMat = toonMat(0xffffff, { vertexColors: true });
    this.darkMat = toonMat('#221e1c');
    this.snowMat = toonMat('#f4f7ff', { transparent: true, opacity: 0 });
    this.snowMat.depthWrite = true;
    this.signMat = toonMat('#ffffff', { map: makeSignTexture(), emissive: '#ffffff', emissiveIntensity: 0.14 });
    this.signMat.emissiveMap = this.signMat.map;
    this.signMat.needsUpdate = true;
    this.beaconGlassMat = basicMat('#ff6a42', { intensity: 1.0 });
    this.beaconSpillMat = additiveMat('#ff5a36', 0.0);
    this.beaconHalo = makeGlowSprite('#ff5536', 3.6, 0.8, 0.55);
    this.beaconHaloWide = makeGlowSprite('#ff4630', 9.0, 0.26, 0.78);
    this.beaconReflect = makeGlowSprite('#ff5a3a', 6.5, 0.2, 0.82);

    this.buildDeck(rnd);
    this.buildSubstructure(rnd);
    this.buildRailings(rnd);
    this.buildFittings(rnd);
    this.buildRampAndGate(rnd);
    this.buildBreakwater(rnd);

    // Snow dusting (opacity driven by env.snowCover in update).
    const snowGeo = this.snowBucket.build();
    if (snowGeo) {
      const mesh = new THREE.Mesh(snowGeo, this.snowMat);
      mesh.name = 'pier-snow';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      mesh.userData.noOutline = true;
      mesh.renderOrder = 2;
      this.snowMesh = mesh;
      this.group.add(mesh);
    }
  }

  /** Build a merged mesh from a bucket, optionally adding a single ink outline hull. */
  private addMerged(
    bucket: Bucket,
    name: string,
    mat: THREE.Material,
    opts: { outline?: number; cast?: boolean; receive?: boolean; renderOrder?: number } = {},
  ): THREE.Mesh | null {
    const geo = bucket.build();
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = opts.cast ?? true;
    mesh.receiveShadow = opts.receive ?? true;
    mesh.userData.noOutline = true;
    if (opts.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
    if (opts.outline) addOutline(mesh, opts.outline, INK);
    this.group.add(mesh);
    return mesh;
  }

  /* ================================================================ */
  /* 1. Deck: stem + T-head planks, trim, joists                       */
  /* ================================================================ */

  private buildDeck(rnd: () => number): void {
    const planks = new Bucket();
    const timber = new Bucket();
    const deckY = 1.35;
    const woodCols = ['#b98a5e', '#c49a68', '#a87b4d', '#8f6740', '#b48558', '#cfa271', '#a67a52', '#bd9062'];

    // stem planks (run across the 9m width, along z)
    let z = -9.06;
    let i = 0;
    while (z < 17.98) {
      const depth = 0.42 + (i % 4 === 0 ? 0.02 : 0);
      addBox(planks, 9.02, 0.07, depth, -5.5, deckY - 0.035, z + depth / 2, pick(rnd, woodCols), [3.4, 0.9]);
      z += depth + 0.032;
      i++;
    }
    // T-head planks (run across the 17m width)
    z = 18.08;
    i = 0;
    while (z < 23.44) {
      const depth = 0.42;
      addBox(planks, 17.02, 0.07, depth, -5.5, deckY - 0.035, z + depth / 2, pick(rnd, woodCols), [6.2, 0.9]);
      z += depth + 0.032;
      i++;
    }

    // edge fascia + trim beams
    const trim = '#8a623e';
    addBox(timber, 0.26, 0.26, 26.3, -10.06, deckY - 0.13, 5.0, trim, [10, 1]);
    addBox(timber, 0.26, 0.26, 26.3, -0.94, deckY - 0.13, 5.0, trim, [10, 1]);
    addBox(timber, 17.35, 0.26, 0.26, -5.5, deckY - 0.13, 18.12, trim, [7, 1]);
    addBox(timber, 17.35, 0.26, 0.26, -5.5, deckY - 0.13, 23.47, trim, [7, 1]);
    addBox(timber, 0.26, 0.26, 5.55, -13.98, deckY - 0.13, 20.8, trim, [2.2, 1]);
    addBox(timber, 0.26, 0.26, 5.55, 2.98, deckY - 0.13, 20.8, trim, [2.2, 1]);

    // cross joists under the deck (visible from the side / from low cameras)
    for (let jz = -7.4; jz < 17.8; jz += 2.3) {
      addBox(timber, 9.22, 0.2, 0.22, -5.5, deckY - 0.3, jz, '#755333', [3.2, 0.8]);
    }
    for (let jz = 18.5; jz < 23.5; jz += 2.3) {
      addBox(timber, 17.1, 0.2, 0.22, -5.5, deckY - 0.3, jz, '#755333', [5.5, 0.8]);
    }
    // long stringers along the stem
    addBox(timber, 0.24, 0.26, 25.6, -8.85, deckY - 0.32, 4.8, '#6b4a30', [9, 0.9]);
    addBox(timber, 0.24, 0.26, 25.6, -2.15, deckY - 0.32, 4.8, '#6b4a30', [9, 0.9]);

    this.addMerged(planks, 'pier-planks', this.plankMat, { outline: 0.032, cast: true, receive: true });
    this.addMerged(timber, 'pier-timber', this.woodMat, { outline: 0.05, cast: true, receive: true });
  }

  /* ================================================================ */
  /* 2. Substructure: piles, braces, fender tyres                      */
  /* ================================================================ */

  private buildSubstructure(rnd: () => number): void {
    const piles = new Bucket();
    const braces = new Bucket();
    const tires = new Bucket();
    const pileCols = ['#6d5138', '#7a5a3c', '#5e4632', '#836444', '#70543a'];

    const addPile = (x: number, z: number, top = 1.25, r = 0.2): void => {
      const bottom = -1.55;
      const h = top - bottom;
      addCyl(piles, r * 0.92, r * 1.14, h, 9, x, (top + bottom) / 2, z, pick(rnd, pileCols), [1, 2.2]);
      // wet waterline band
      addCyl(piles, r * 1.15, r * 1.17, 0.36, 9, x, 0.03, z, '#3b332b', [1, 0.5]);
      // rope wraps under the deck
      addCyl(piles, r * 1.22, r * 1.22, 0.17, 9, x, 1.02, z, '#c9a97a', [1, 0.4]);
      addCyl(piles, r * 1.21, r * 1.21, 0.1, 9, x, 0.89, z, '#b89362', [1, 0.4]);
    };

    for (let z = -7.0; z <= 17.4; z += 4.1) {
      addPile(-9.72, z);
      addPile(-1.28, z);
    }
    for (let x = -13.7; x <= 2.85; x += 4.13) {
      addPile(x, 18.32);
      addPile(x, 23.18);
    }
    addPile(-10.1, 20.7);
    addPile(-5.5, 20.7);
    addPile(-0.9, 20.7);

    // cross braces
    for (const z of [-2.9, 5.3, 13.6]) {
      beamBox(new THREE.Vector3(-9.7, 0.32, z), new THREE.Vector3(-1.3, 1.12, z), 0.1, 0.13, braces, '#5e4632');
      beamBox(new THREE.Vector3(-1.3, 0.32, z), new THREE.Vector3(-9.7, 1.12, z), 0.1, 0.13, braces, '#654a35');
    }
    beamBox(new THREE.Vector3(-13.6, 0.36, 19.0), new THREE.Vector3(-9.8, 1.12, 19.0), 0.1, 0.12, braces, '#5e4632');
    beamBox(new THREE.Vector3(-1.2, 0.36, 22.7), new THREE.Vector3(2.8, 1.12, 22.7), 0.1, 0.12, braces, '#654a35');
    beamBox(new THREE.Vector3(-13.6, 0.36, 22.7), new THREE.Vector3(-9.9, 1.12, 22.7), 0.1, 0.12, braces, '#5e4632');

    // old fender tyres hanging on the seaward faces
    const tireGeo = new THREE.TorusGeometry(0.27, 0.115, 7, 14);
    const tireAt = (x: number, y: number, z: number, ry: number): void => {
      tires.add(tireGeo, M(x, y, z, 0.1, ry, 0.16), '#2d2b30', undefined, true);
    };
    tireAt(-0.84, 0.86, 9.25, Math.PI / 2);
    tireAt(-0.84, 0.84, 11.75, Math.PI / 2);
    tireAt(-0.84, 0.86, 5.15, Math.PI / 2);
    tireAt(-0.84, 0.84, 15.65, Math.PI / 2);
    tireAt(-8.6, 0.86, 23.62, 0);
    tireAt(-3.8, 0.86, 23.62, 0);
    tireAt(1.7, 0.84, 23.62, 0);

    this.addMerged(piles, 'pier-piles', this.woodMat, { outline: 0.052, cast: true, receive: true });
    this.addMerged(braces, 'pier-braces', this.woodMat, { outline: 0.042, cast: true, receive: true });
    this.addMerged(tires, 'pier-fenders', this.darkMat, { outline: 0.036, cast: true, receive: false });
  }

  /* ================================================================ */
  /* 3. Railings, ladders, lifebuoys                                   */
  /* ================================================================ */

  private railRun(bucket: Bucket, snow: Bucket, x1: number, z1: number, x2: number, z2: number, spacing = 1.72): void {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return;
    const n = Math.max(1, Math.round(len / spacing));
    const deckY = 1.35;
    const postH = 1.02;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x1 + dx * t;
      const z = z1 + dz * t;
      addBox(bucket, 0.115, postH, 0.115, x, deckY + postH / 2, z, '#89623f', [0.5, 1.3]);
      addBox(bucket, 0.17, 0.075, 0.17, x, deckY + postH + 0.037, z, '#d0ad7a', [0.4, 0.4]);
      addBox(snow, 0.17, 0.05, 0.17, x, deckY + postH + 0.1, z, '#ffffff');
    }
    const topY = deckY + postH - 0.12;
    beamBox(new THREE.Vector3(x1, topY, z1), new THREE.Vector3(x2, topY, z2), 0.13, 0.095, bucket, '#a67a50', [len / 1.4, 0.8]);
    beamBox(new THREE.Vector3(x1, topY + 0.075, z1), new THREE.Vector3(x2, topY + 0.075, z2), 0.155, 0.055, snow, '#ffffff');
    beamBox(new THREE.Vector3(x1, deckY + postH * 0.48, z1), new THREE.Vector3(x2, deckY + postH * 0.48, z2), 0.075, 0.07, bucket, '#96704a', [len / 1.4, 0.6]);
  }

  private lifebuoy(bucket: Bucket, x: number, y: number, z: number, ry: number): void {
    const ring = new THREE.TorusGeometry(0.27, 0.085, 7, 18);
    bucket.add(ring, M(x, y, z, 0, ry, 0), '#f6f0e2', undefined, true);
    // four vermilion bands around the ring
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + Math.PI / 4;
      const lx = Math.cos(a) * 0.27;
      const ly = Math.sin(a) * 0.27;
      const band = new THREE.BoxGeometry(0.2, 0.115, 0.19);
      const local = new THREE.Matrix4().makeRotationZ(a + Math.PI / 2);
      local.setPosition(lx, ly, 0);
      const world = new THREE.Matrix4().makeRotationY(ry);
      world.setPosition(x, y, z);
      band.applyMatrix4(local);
      bucket.add(band, world, '#d9433a', undefined, true);
    }
    // a short rope loop on top
    const rope = new THREE.TorusGeometry(0.09, 0.022, 5, 10, Math.PI);
    bucket.add(rope, M(x, y + 0.33, z, 0, ry, 0), '#c9a97a');
  }

  private buildRailings(rnd: () => number): void {
    void rnd;
    const rail = new Bucket();
    const snow = this.snowBucket;
    // left edge (full), right edge with the open view corridor z 6.7–14.2, T-head perimeter
    this.railRun(rail, snow, -9.94, -7.72, -9.94, 17.95);
    this.railRun(rail, snow, -1.06, -7.72, -1.06, 6.64);
    this.railRun(rail, snow, -1.06, 14.24, -1.06, 18.04);
    this.railRun(rail, snow, -13.94, 18.06, -13.94, 23.42);
    this.railRun(rail, snow, 2.94, 18.06, 2.94, 23.42);
    this.railRun(rail, snow, -13.94, 23.42, -6.42, 23.42);
    this.railRun(rail, snow, -3.28, 23.42, 2.94, 23.42);

    // hanging ladder on the right edge near the cat view corridor
    for (const lz of [6.98, 7.62]) {
      addBox(rail, 0.075, 1.62, 0.085, -1.15, 0.59, lz, '#7a5a3c', [0.4, 1.4]);
    }
    for (const ly of [1.22, 0.88, 0.54, 0.2]) {
      addBox(rail, 0.075, 0.065, 0.74, -1.15, ly, 7.3, '#97724a', [0.4, 0.5]);
    }
    // ladder at the seaward end of the T-head
    for (const lx of [-5.92, -4.68]) {
      addBox(rail, 0.085, 1.58, 0.075, lx, 0.62, 23.62, '#7a5a3c', [0.4, 1.4]);
    }
    for (const ly of [1.22, 0.88, 0.54, 0.2]) {
      addBox(rail, 1.34, 0.065, 0.075, -5.3, ly, 23.62, '#97724a', [0.7, 0.4]);
    }

    // lifebuoys
    this.lifebuoy(rail, -0.9, 2.02, 15.45, Math.PI / 2);
    this.lifebuoy(rail, -13.78, 2.02, 20.6, Math.PI / 2);
    this.lifebuoy(rail, -9.78, 2.02, 3.6, Math.PI / 2);

    this.addMerged(rail, 'pier-railings', this.woodMat, { outline: 0.05, cast: true, receive: true });
  }

  /* ================================================================ */
  /* 4. Fittings: bollards, cleats, hatch                              */
  /* ================================================================ */

  private bollard(woodB: Bucket, snowB: Bucket, x: number, z: number, rnd: () => number): void {
    const y = 1.35;
    addBox(woodB, 0.64, 0.1, 0.64, x, y + 0.05, z, '#6b4a32', [1, 1]);
    addCyl(woodB, 0.19, 0.235, 0.54, 10, x, y + 0.37, z, pick(rnd, ['#8a613c', '#946b43', '#7c5836']), [1, 1.2]);
    addCyl(woodB, 0.255, 0.225, 0.085, 10, x, y + 0.68, z, '#d1b184', [1, 0.4]);
    for (let k = 0; k < 2; k++) {
      addCyl(woodB, 0.24, 0.24, 0.085, 10, x, y + 0.25 + k * 0.115, z, k ? '#c9a97a' : '#b89362', [1, 0.4]);
    }
    addCyl(snowB, 0.24, 0.26, 0.055, 10, x, y + 0.745, z, '#ffffff');
  }

  private buildFittings(rnd: () => number): void {
    const woodB = new Bucket();
    const metalB = new Bucket();
    const snow = this.snowBucket;

    const bollards: [number, number][] = [
      [-1.28, 8.6],
      [-1.28, 13.0],
      [-9.75, 9.8],
      [-1.28, 4.2],
      [-1.28, 16.8],
      [-13.55, 19.0],
      [-13.55, 22.8],
      [2.55, 22.8],
      [-9.78, 1.4],
    ];
    for (const [x, z] of bollards) this.bollard(woodB, snow, x, z, rnd);

    // low iron cleats on the open right edge (used by the hero boat too)
    const cleats: [number, number][] = [
      [-1.22, 11.0],
      [-1.22, 14.55],
      [-1.22, 6.95],
    ];
    for (const [x, z] of cleats) {
      addBox(metalB, 0.34, 0.055, 0.22, x, 1.378, z, '#4a525c', [0.5, 0.5]);
      addBox(metalB, 0.09, 0.17, 0.1, x, 1.45, z, '#4a525c');
      addBox(metalB, 0.44, 0.075, 0.12, x, 1.54, z, '#5d6672');
    }
    // small deck hatch on the T-head (closed, planked)
    addBox(woodB, 1.3, 0.09, 0.95, -8.5, 1.395, 19.35, '#8a6540', [1.2, 0.8]);
    addBox(woodB, 1.42, 0.06, 0.1, -8.5, 1.41, 18.82, '#5d4530', [1, 0.3]);
    addBox(woodB, 1.42, 0.06, 0.1, -8.5, 1.41, 19.88, '#5d4530', [1, 0.3]);
    addBox(metalB, 0.16, 0.05, 0.08, -8.5, 1.455, 19.35, '#4a525c');

    this.addMerged(woodB, 'pier-fittings-wood', this.woodMat, { outline: 0.052, cast: true, receive: true });
    this.addMerged(metalB, 'pier-fittings-metal', this.metalMat, { outline: 0.034, cast: true, receive: true });
  }

  /* ================================================================ */
  /* 5. Ramp from promenade + entrance gate with sign                  */
  /* ================================================================ */

  private buildRampAndGate(rnd: () => number): void {
    const planks = new Bucket();
    const timber = new Bucket();
    const snow = this.snowBucket;
    const theta = Math.atan2(0.35, 1.27);
    const slopeY = (z: number): number => 1.0 + ((z + 9.25) / 1.27) * 0.35;
    const rampCols = ['#b98a5e', '#a87b4d', '#c49a68', '#8f6740', '#bd9062'];

    for (let i = 0; i < 8; i++) {
      const z = -9.14 + i * 0.158;
      addBox(planks, 3.7, 0.065, 0.265, -5.5, slopeY(z) + 0.042, z, pick(rnd, rampCols), [1.8, 0.6], theta);
    }
    // side stringers + kerb at the promenade end
    beamBox(new THREE.Vector3(-7.38, 1.02, -9.25), new THREE.Vector3(-7.38, 1.35, -8.02), 0.13, 0.2, timber, '#7a5634', [2, 0.8]);
    beamBox(new THREE.Vector3(-3.62, 1.02, -9.25), new THREE.Vector3(-3.62, 1.35, -8.02), 0.13, 0.2, timber, '#7a5634', [2, 0.8]);
    addBox(timber, 3.95, 0.09, 0.16, -5.5, 1.03, -9.32, '#8f6a44', [2, 0.4]);
    // snow strips down the ramp sides
    for (const sx of [-7.22, -3.78]) {
      beamBox(new THREE.Vector3(sx, 1.09, -9.12), new THREE.Vector3(sx, 1.395, -8.06), 0.22, 0.045, snow, '#ffffff');
    }

    // entrance gate (timber posts + little eave + sign board 「潮風桟橋」)
    const gateCol = '#7d5a38';
    for (const gx of [-7.9, -3.1]) {
      addBox(timber, 0.17, 2.3, 0.17, gx, 1.35 + 1.15, -7.72, gateCol, [0.5, 2.0]);
      addBox(timber, 0.27, 0.1, 0.27, gx, 1.36 + 2.3 + 0.05, -7.72, '#c9a97a', [0.5, 0.5]);
      addBox(timber, 0.46, 0.12, 0.46, gx, 1.42, -7.72, '#8c7a62', [0.6, 0.6]);
      addBox(snow, 0.26, 0.055, 0.26, gx, 1.36 + 2.3 + 0.125, -7.72, '#ffffff');
      const dir = gx < -5.5 ? 1 : -1;
      beamBox(new THREE.Vector3(gx, 2.52, -7.72), new THREE.Vector3(gx + dir * 0.62, 3.2, -7.72), 0.085, 0.1, timber, gateCol);
    }
    addBox(timber, 4.96, 0.17, 0.19, -5.5, 3.36, -7.72, gateCol, [2.4, 0.8]);
    addBox(snow, 4.9, 0.055, 0.21, -5.5, 3.475, -7.72, '#ffffff');
    // little eave roof
    addBox(timber, 4.8, 0.075, 0.66, -5.5, 3.67, -7.72, '#3f4658', [2.6, 0.5], 0.22);
    addBox(timber, 4.8, 0.075, 0.66, -5.5, 3.67, -7.72, '#3f4658', [2.6, 0.5], -0.22);
    addBox(snow, 4.55, 0.05, 0.42, -5.5, 3.79, -7.78, '#ffffff', undefined, 0.22);
    // small hanging name plate on the left gate post (keeps the diner facade visible)
    addBox(timber, 0.44, 0.9, 0.07, -7.9, 2.7, -7.62, '#5a4030', [0.5, 0.6]);
    const plateTex = makeCanvasTexture(192, 384, (ctx, w, h) => {
      ctx.fillStyle = '#f3ead4';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#2a3550';
      ctx.lineWidth = 8;
      ctx.strokeRect(9, 9, w - 18, h - 18);
      ctx.fillStyle = '#243048';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `bold 92px ${JP_SERIF}`;
      const chars = ['潮', '風', '桟', '橋'];
      for (let i = 0; i < 4; i++) ctx.fillText(chars[i], w / 2, 58 + i * 90);
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.8), toonMat('#ffffff', { map: plateTex }));
    plate.position.set(-7.9, 2.7, -7.58);
    plate.userData.noOutline = true;
    this.group.add(plate);

    this.addMerged(planks, 'pier-ramp-planks', this.plankMat, { outline: 0.028, cast: true, receive: true });
    this.addMerged(timber, 'pier-gate-timber', this.woodMat, { outline: 0.052, cast: true, receive: true });
  }

  /* ================================================================ */
  /* 6. Right breakwater, tetrapods + red beacon                       */
  /* ================================================================ */

  private buildBreakwater(rnd: () => number): void {
    const stone = new Bucket();
    const concrete = new Bucket();
    const beacon = new Bucket();
    const snow = this.snowBucket;
    const stoneCols = ['#96958f', '#8a8b8a', '#a3a099', '#818486', '#9d9a90', '#8e8f8c'];
    const concreteCols = ['#aaa79e', '#9c9a92', '#b5b1a6', '#a29f96'];

    // stone steps from the promenade corner up to the breakwater walkway
    addBox(stone, 3.4, 0.72, 0.82, 34.3, 0.72, -9.52, pick(rnd, stoneCols), [1.8, 0.5]);
    addBox(stone, 3.4, 0.72, 0.82, 34.3, 0.9, -8.84, pick(rnd, stoneCols), [1.8, 0.5]);
    addBox(stone, 3.4, 0.84, 0.82, 34.3, 1.08, -8.16, pick(rnd, stoneCols), [1.8, 0.5]);
    addBox(stone, 0.44, 0.82, 2.25, 32.48, 0.84, -8.84, '#828485', [0.6, 0.5]);
    addBox(stone, 0.44, 0.82, 2.25, 36.12, 0.84, -8.84, '#828485', [0.6, 0.5]);

    // curved stone arm
    const pts: [number, number][] = [
      [34.3, -8.05],
      [35.45, -3.8],
      [36.9, 0.8],
      [38.55, 5.4],
      [39.85, 9.55],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const nx = -dz / len;
      const nz = dx / len;
      const ry = Math.atan2(dx, dz);
      // main body (box aligned with segment)
      const midX = (x1 + x2) / 2;
      const midZ = (z1 + z2) / 2;
      addBox(stone, 3.35, 1.06, len + 0.36, midX, 0.97, midZ, pick(rnd, stoneCols), [1.5, 0.62], 0, ry);
      // snow cap
      addBox(snow, 3.05, 0.06, len + 0.1, midX, 1.55, midZ, '#ffffff', undefined, 0, ry);
      // rough stone blocks along both edges
      const count = Math.max(2, Math.round(len / 1.5));
      for (let k = 0; k <= count; k++) {
        const t = k / count;
        const bx = x1 + dx * t;
        const bz = z1 + dz * t;
        for (const side of [-1, 1]) {
          const off = side * (1.72 + (rnd() - 0.5) * 0.18);
          const sx = bx + nx * off;
          const sz = bz + nz * off;
          const bw = 0.72 + rnd() * 0.34;
          const bh = 0.55 + rnd() * 0.28;
          const bd = 0.86 + rnd() * 0.5;
          addBox(stone, bw, bh, bd, sx, 1.1 + rnd() * 0.3, sz, pick(rnd, stoneCols), [0.7, 0.38], 0, ry + (rnd() - 0.5) * 0.3);
        }
      }
    }

    // round tip platform
    addCyl(stone, 2.68, 2.88, 1.16, 20, 39.85, 0.98, 10.0, '#909190', [3.2, 0.7]);
    addCyl(stone, 2.76, 2.86, 0.2, 20, 39.85, 1.46, 10.0, '#aaa79e', [3.2, 0.35]);
    addCyl(snow, 2.48, 2.56, 0.07, 20, 39.85, 1.58, 10.0, '#ffffff');
    // low ring of rounded stones around the tip (leave the approach side open)
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * TAU + 0.28;
      if (Math.cos(a) < -0.62) continue; // approach from the arm
      const rr = 2.42;
      addBox(stone, 0.68 + rnd() * 0.25, 0.42 + rnd() * 0.16, 0.55 + rnd() * 0.2, 39.85 + Math.cos(a) * rr, 1.62, 10.0 + Math.sin(a) * rr, pick(rnd, stoneCols), [0.6, 0.35], 0, -a + (rnd() - 0.5) * 0.3);
    }

    // tetrapods along the seaward side + tip
    const tetra: [number, number, number, number][] = [
      [36.35, 0.36, -5.3, 0.9],
      [37.25, 0.36, -2.3, 1.0],
      [37.85, 0.36, 0.5, 0.92],
      [38.75, 0.36, 3.1, 1.05],
      [39.65, 0.36, 6.0, 0.96],
      [41.55, 0.36, 8.5, 1.06],
      [42.45, 0.34, 10.7, 1.0],
      [41.75, 0.34, 12.7, 0.95],
      [40.1, 0.34, 13.75, 1.02],
      [38.25, 0.36, 12.9, 0.9],
      [37.55, 0.36, 10.8, 0.86],
      [34.55, 0.36, -7.4, 0.94],
      [32.9, 0.34, -6.5, 0.86],
      [42.9, 0.34, 12.45, 0.82],
    ];
    for (const [x, y, z, s] of tetra) {
      addTetrapod(concrete, x, y, z, s, rnd() * TAU, rnd, pick(rnd, concreteCols));
    }

    // ---- red beacon ----
    const bx = 39.85;
    const bz = 10.0;
    // stone pedestal
    addCyl(beacon, 0.62, 0.76, 0.8, 12, bx, 1.5 + 0.4, bz, '#b9b5a8', [1, 0.6]);
    addCyl(beacon, 0.68, 0.68, 0.1, 12, bx, 2.32, bz, '#8f8c84', [1, 0.3]);
    // tower body: vermilion with a white band
    addCyl(beacon, 0.28, 0.47, 2.55, 12, bx, 2.37 + 1.275, bz, '#d9433a', [1, 2.0]);
    addCyl(beacon, 0.335, 0.385, 0.52, 12, bx, 3.58, bz, '#f6efe0', [1, 0.6]);
    // base door
    addBox(beacon, 0.3, 0.6, 0.12, bx - 0.05, 2.62, bz + 0.36, '#33415a', [0.5, 0.6], 0.0, -0.5);
    // gallery deck + rail posts
    addCyl(beacon, 0.56, 0.48, 0.11, 12, bx, 4.95, bz, '#3d4658', [1, 0.4]);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      addBox(beacon, 0.045, 0.34, 0.045, bx + Math.cos(a) * 0.5, 5.16, bz + Math.sin(a) * 0.5, '#3d4658');
    }
    const railRing = new THREE.TorusGeometry(0.5, 0.028, 5, 18);
    beacon.add(railRing, M(bx, 5.33, bz, Math.PI / 2, 0, 0), '#3d4658', undefined, true);
    // lantern room frame + roof
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.2;
      addBox(beacon, 0.045, 0.62, 0.045, bx + Math.cos(a) * 0.295, 5.28, bz + Math.sin(a) * 0.295, '#3d4658');
    }
    addCyl(beacon, 0.44, 0.47, 0.1, 12, bx, 5.57, bz, '#3d4658', [1, 0.3]);
    const roof = new THREE.ConeGeometry(0.48, 0.44, 12);
    beacon.add(roof, M(bx, 5.82, bz), '#b63a2c', undefined, true);
    addCyl(beacon, 0.05, 0.07, 0.34, 8, bx, 6.12, bz, '#d9433a');
    const finial = new THREE.SphereGeometry(0.075, 8, 6);
    beacon.add(finial, M(bx, 6.32, bz), '#e8b54a', undefined, true);

    this.addMerged(stone, 'breakwater-stone', this.stoneMat, { outline: 0.058, cast: true, receive: true });
    this.addMerged(concrete, 'breakwater-tetrapods', this.metalMat, { outline: 0.05, cast: true, receive: true });
    this.addMerged(beacon, 'breakwater-beacon', this.metalMat, { outline: 0.045, cast: true, receive: true });

    // beacon lamp lens
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.25, 0.52, 12), this.beaconGlassMat);
    lens.position.set(bx, 5.28, bz);
    lens.name = 'beacon-lamp';
    lens.userData.noOutline = true;
    this.group.add(lens);

    // plaque on the pedestal facing the harbor
    const plaqueMat = toonMat('#ffffff', { map: makePlaqueTexture(), emissive: '#ffffff', emissiveIntensity: 0.08 });
    plaqueMat.emissiveMap = plaqueMat.map;
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.57), plaqueMat);
    plaque.position.set(bx - 0.36, 1.98, bz + 0.72);
    plaque.rotation.y = -0.46;
    plaque.name = 'beacon-plaque';
    plaque.userData.noOutline = true;
    this.group.add(plaque);

    // glow + reflection sprites
    this.beaconHalo.position.set(bx, 5.28, bz);
    this.beaconHaloWide.position.set(bx, 5.3, bz);
    this.beaconReflect.position.set(bx + 0.2, 0.45, bz + 2.1);
    this.beaconReflect.scale.setScalar(6.2);
    this.group.add(this.beaconHalo);
    this.group.add(this.beaconHaloWide);
    this.group.add(this.beaconReflect);

    // soft waterline foam around the breakwater and tip
    const foamSpots: [number, number, number, number][] = [
      [35.5, 0.26, -5.4, 4.6],
      [37.1, 0.26, -1.9, 4.4],
      [38.4, 0.26, 2.6, 5.0],
      [39.2, 0.26, 6.6, 4.6],
      [41.6, 0.26, 9.2, 5.8],
      [41.2, 0.26, 12.0, 5.2],
      [39.8, 0.26, 13.2, 5.6],
      [37.9, 0.26, 11.9, 4.4],
      [33.6, 0.26, -7.0, 4.2],
    ];
    for (const [x, y, z, size] of foamSpots) {
      const spr = makeGlowSprite('#e9f6ff', size, 0, 0.86);
      spr.position.set(x, y, z);
      spr.userData.baseSize = size;
      this.group.add(spr);
      this.foamSprites.push({ sprite: spr, base: 0.13 + rnd() * 0.09, phase: rnd() * TAU, speed: 0.8 + rnd() * 0.8 });
    }
  }

  /* ================================================================ */
  /* Per-frame update                                                  */
  /* ================================================================ */

  update(env: Environment, time: number, _dt: number, _camera?: THREE.Camera): void {
    const wet = clamp(env.wetness, 0, 1);
    const snow = clamp(env.snowCover, 0, 1);
    const lamp = clamp(env.lampGlow, 0, 1.2);

    // rain darkens the timber & stone; snow leaves the deck pale
    this.plankMat.color.setRGB(1 - 0.2 * wet, 1 - 0.18 * wet, 1 - 0.14 * wet);
    this.woodMat.color.setRGB(1 - 0.22 * wet, 1 - 0.2 * wet, 1 - 0.16 * wet);
    this.stoneMat.color.setRGB(1 - 0.18 * wet, 1 - 0.16 * wet, 1 - 0.13 * wet);
    this.metalMat.color.setRGB(1 - 0.14 * wet, 1 - 0.14 * wet, 1 - 0.12 * wet);

    if (this.snowMesh) {
      const on = snow > 0.02;
      this.snowMesh.visible = on;
      this.snowMat.opacity = on ? clamp(snow * 1.05, 0, 0.96) : 0;
    }

    // red beacon: slow breathing pulse, brighter at night / fog
    const pulse = 0.7 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.1), 1.7);
    const glow = clamp(0.06 + lamp * pulse, 0, 1.35);
    this.beaconGlassMat.color.set('#ff6a42').multiplyScalar(0.45 + 1.75 * glow);
    (this.beaconHalo.material as THREE.SpriteMaterial).opacity = 0.05 + 0.85 * glow;
    (this.beaconHaloWide.material as THREE.SpriteMaterial).opacity = 0.015 + 0.22 * glow;
    (this.beaconReflect.material as THREE.SpriteMaterial).opacity = 0.012 + 0.2 * glow * (0.72 + 0.28 * Math.sin(time * 1.6));
    this.beaconReflect.scale.setScalar(5.8 + 1.1 * Math.sin(time * 1.2));

    // foam sprites follow the sea colour & swell
    const wave = clamp((env.waveAmp - 0.55) / 1.1, 0, 1);
    for (const f of this.foamSprites) {
      const m = f.sprite.material as THREE.SpriteMaterial;
      m.color.copy(env.seaFoam);
      m.opacity = f.base * (0.6 + 0.58 * wave) * (0.7 + 0.3 * (1 - clamp(env.fogAmount, 0, 1)));
      const base = f.sprite.userData.baseSize as number;
      const s = 1 + 0.07 * Math.sin(time * f.speed + f.phase);
      f.sprite.scale.set(base * s, base * s, 1);
    }

    // gate sign stays readable at night
    this.signMat.emissiveIntensity = 0.1 + 0.3 * lamp;
    this.signMat.color.setScalar(0.9 + 0.16 * lamp);
  }
}

/* ------------------------------------------------------------------ */
/* Module-level build helpers                                          */
/* ------------------------------------------------------------------ */

function addBox(
  bucket: Bucket,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: ColorSpec,
  uv?: [number, number],
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  bucket.add(new THREE.BoxGeometry(w, h, d), M(x, y, z, rx, ry, rz), color, uv);
}

function addCyl(
  bucket: Bucket,
  rTop: number,
  rBot: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  color: ColorSpec,
  uv?: [number, number],
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  bucket.add(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1), M(x, y, z, rx, ry, rz), color, uv);
}

/** Concrete tetrapod wave-breaker: hub + four tapered legs along tetrahedral directions. */
function addTetrapod(
  bucket: Bucket,
  x: number,
  y: number,
  z: number,
  s: number,
  yaw: number,
  rnd: () => number,
  color: ColorSpec,
): void {
  const hub = new THREE.SphereGeometry(0.34 * s, 8, 6);
  bucket.add(hub, M(x, y, z), color, undefined, true);
  const dirs = [
    new THREE.Vector3(1, 1, 1),
    new THREE.Vector3(1, -1, -1),
    new THREE.Vector3(-1, 1, -1),
    new THREE.Vector3(-1, -1, 1),
  ];
  const up = new THREE.Vector3(0, 1, 0);
  const spin = new THREE.Quaternion().setFromAxisAngle(up, yaw);
  for (const raw of dirs) {
    const d = raw.clone().normalize().applyQuaternion(spin);
    d.y += 0.12;
    d.normalize();
    const g = new THREE.CylinderGeometry(0.3 * s, 0.17 * s, 1.08 * s, 7, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d);
    const dist = 0.64 * s + (rnd() - 0.5) * 0.05;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x + d.x * dist, y + d.y * dist, z + d.z * dist), q, _one);
    bucket.add(g, m, color, undefined, true);
  }
}


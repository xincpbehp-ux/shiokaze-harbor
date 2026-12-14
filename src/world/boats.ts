/**
 * Boats system — two moored Japanese coastal trawlers (「第八 潮風丸」 / 「第二 浜風丸」),
 * two wooden skiffs, harbor buoys, soft foam rings, mooring lines to the pier bollards.
 *
 * Origin of each boat group is at the waterline centre, bow toward local +Z.
 * Everything static is merged into a few vertex-coloured toon meshes; per-frame work
 * only writes a handful of transforms, flag vertices, material values and sprite opacities.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment } from '../core/env';
import { LAYOUT, PALETTE } from '../core/config';
import { toonMat, basicMat, addOutline, outlineTree } from '../core/toon';
import {
  RoundedBoxGeometry,
  makeCanvasTexture,
  makeGlowSprite,
  mulberry32,
  JP_SERIF,
  TAU,
  clamp,
  smoothstep,
} from '../core/utils';

/* ------------------------------------------------------------------ */
/* Shared colours                                                      */
/* ------------------------------------------------------------------ */
const C = {
  ink: '#2b2438',
  cream: '#f4ecd9',
  paper: '#fff5e2',
  vermilion: PALETTE.vermilion,
  vermilionDark: PALETTE.vermilionDark,
  indigo: PALETTE.indigo,
  indigoDeep: PALETTE.indigoDeep,
  teal: PALETTE.teal,
  wood: PALETTE.wood,
  woodLight: PALETTE.woodLight,
  woodDark: PALETTE.woodDark,
  woodDeep: PALETTE.woodDeep,
  rope: PALETTE.rope,
  ropeDark: PALETTE.ropeDark,
  gold: PALETTE.gold,
  orange: PALETTE.orange,
  metal: PALETTE.metal,
  tire: '#2e2e36',
};

/* ------------------------------------------------------------------ */
/* Hull maths (shared by trawlers + skiffs)                            */
/* ------------------------------------------------------------------ */
interface HullSpec {
  halfLen: number;
  beamHalf: number;
  draft: number;
  freeboard: number;
  bowRise: number;
  sternRise: number;
}

function beamShape(u: number): number {
  if (u < 0.22) return 0.78 + 0.22 * smoothstep(0, 0.22, u);
  if (u > 0.6) {
    const t = (u - 0.6) / 0.4;
    return Math.pow(Math.max(0, 1 - t * t), 0.62);
  }
  return 1;
}
function hullBeam(sp: HullSpec, u: number): number {
  return Math.max(0.026, sp.beamHalf * beamShape(clamp(u, 0, 1)));
}
function hullSheer(sp: HullSpec, u: number): number {
  const uu = clamp(u, 0, 1);
  return (
    sp.freeboard +
    (sp.bowRise - sp.freeboard) * Math.pow(smoothstep(0.55, 0.97, uu), 1.1) +
    (sp.sternRise - sp.freeboard) * (1 - smoothstep(0, 0.28, uu))
  );
}
function hullKeel(sp: HullSpec, u: number): number {
  const uu = clamp(u, 0, 1);
  return -sp.draft + 0.1 * (1 - smoothstep(0, 0.28, uu)) + 0.26 * smoothstep(0.62, 1, uu);
}
/** Half-beam of the hull surface at world height y, station u. */
function hullX(sp: HullSpec, u: number, y: number): number {
  const g = hullSheer(sp, u);
  const k = hullKeel(sp, u);
  const t = clamp((y - k) / Math.max(0.05, g - k), 0, 1);
  return hullBeam(sp, u) * (0.52 + 0.48 * Math.pow(t, 0.38));
}

/** Same as hullX, but following the exact faceted section used by the hull mesh (so bands never sink in). */
const HULL_TS = [1, 0.84, 0.64, 0.42, 0.2, 0.06, 0];
function hullFacetX(sp: HullSpec, u: number, y: number): number {
  const g = hullSheer(sp, u);
  const k = hullKeel(sp, u);
  const b = hullBeam(sp, u);
  const t = clamp((y - k) / Math.max(0.05, g - k), 0, 1);
  let xf = 0.52;
  for (let i = 0; i < HULL_TS.length - 1; i++) {
    const t0 = HULL_TS[i];
    const t1 = HULL_TS[i + 1];
    if (t <= t0 && t >= t1) {
      const f = t0 === t1 ? 0 : (t0 - t) / (t0 - t1);
      const x0 = 0.52 + 0.48 * Math.pow(t0, 0.38);
      const x1 = 0.52 + 0.48 * Math.pow(t1, 0.38);
      xf = x0 + (x1 - x0) * f;
      break;
    }
  }
  return b * xf;
}

/** Outer hull shell: lofted U-shaped sections from transom (u=0) to bow (u=1). */
function buildHullGeo(sp: HullSpec): THREE.BufferGeometry {
  const N = 24;
  const ts = HULL_TS;
  const half = ts.length;
  const cols = half * 2; // port t=1..0, starboard t=0..1 (flat bottom closes between the two t=0 points)
  const pos: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const b = hullBeam(sp, u);
    const g = hullSheer(sp, u);
    const k = hullKeel(sp, u);
    const z = -sp.halfLen + 2 * sp.halfLen * u;
    for (let j = 0; j < cols; j++) {
      const port = j < half;
      const t = ts[port ? j : cols - 1 - j];
      const x = (port ? -1 : 1) * b * (0.52 + 0.48 * Math.pow(t, 0.38));
      pos.push(x, k + t * (g - k), z);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Thin painted band hugging the hull between two height curves. */
function buildBandGeo(
  sp: HullSpec,
  topFn: (u: number) => number,
  botFn: (u: number) => number,
  side: 1 | -1,
  offset = 0.022,
  segs = 24,
): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = -sp.halfLen + 2 * sp.halfLen * u;
    const off = offset * (1 - 0.68 * Math.pow(u, 6));
    const yt = topFn(u);
    const yb = botFn(u);
    const xt = side * (hullFacetX(sp, u, yt) + off);
    const xb = side * (hullFacetX(sp, u, yb) + off);
    pos.push(xt, yt, z, xb, yb, z);
  }
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side === 1) idx.push(a, c, b, c, d, b);
    else idx.push(a, b, c, c, b, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Planked deck surface with UVs along the vessel. */
function buildDeckGeo(
  sp: HullSpec,
  y: number,
  z0: number,
  z1: number,
  inset: number,
  across = 2,
  segs = 24,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const z = z0 + ((z1 - z0) * i) / segs;
    const u = (z + sp.halfLen) / (2 * sp.halfLen);
    const hw = Math.max(0.03, hullX(sp, clamp(u, 0, 1), y) - inset);
    for (let j = 0; j <= across; j++) {
      const f = j / across;
      pos.push((f * 2 - 1) * hw, y, z);
      uv.push(f, (z + sp.halfLen) * 0.62);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j;
      const b = a + 1;
      const c = a + across + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Curved name strip that follows the flare of the hull. */
function buildDecalGeo(
  sp: HullSpec,
  z0: number,
  z1: number,
  yMid: (u: number) => number,
  height: number,
  side: 1 | -1,
  offset = 0.03,
  segs = 12,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nrm: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const z = z0 + (z1 - z0) * f;
    const u = (z + sp.halfLen) / (2 * sp.halfLen);
    const ym = yMid(u);
    for (let r = 0; r < 2; r++) {
      const yy = ym + (r === 0 ? -height / 2 : height / 2);
      pos.push(side * (hullFacetX(sp, u, yy) + offset), yy, z);
      uv.push(side === 1 ? 1 - f : f, r);
      nrm.push(side, 0.1, 0);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/* ------------------------------------------------------------------ */
/* Geometry cache + vertex-colour batch                                */
/* ------------------------------------------------------------------ */
const geoCache = new Map<string, THREE.BufferGeometry>();
function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}
function boxG(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`b|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`, () => new THREE.BoxGeometry(w, h, d));
}
function cylG(rt: number, rb: number, h: number, seg = 8): THREE.BufferGeometry {
  return cachedGeo(`c|${rt.toFixed(3)}|${rb.toFixed(3)}|${h.toFixed(3)}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
}
function sphG(r: number, ws = 10, hs = 8): THREE.BufferGeometry {
  return cachedGeo(`s|${r.toFixed(3)}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
}
function icoG(r: number, detail = 1): THREE.BufferGeometry {
  return cachedGeo(`i|${r.toFixed(3)}|${detail}`, () => new THREE.IcosahedronGeometry(r, detail));
}
function torG(r: number, tube: number, arc = TAU, rad = 6, tub = 16): THREE.BufferGeometry {
  return cachedGeo(
    `t|${r.toFixed(3)}|${tube.toFixed(3)}|${arc.toFixed(3)}|${rad}|${tub}`,
    () => new THREE.TorusGeometry(r, tube, rad, tub, arc),
  );
}

const _UP = new THREE.Vector3(0, 1, 0);
function xf(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const e = new THREE.Euler(rx, ry, rz, 'YXZ');
  const q = new THREE.Quaternion().setFromEuler(e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
}

class Batch {
  private geos: THREE.BufferGeometry[] = [];
  tris = 0;

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    g.clearGroups();
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.geos.push(g);
    this.tris += n / 3;
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    this.add(boxG(w, h, d), color, xf(x, y, z, rx, ry, rz));
  }
  cyl(rt: number, rb: number, h: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8): void {
    this.add(cylG(rt, rb, h, seg), color, xf(x, y, z, rx, ry, rz));
  }
  sph(r: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ws = 10, hs = 8): void {
    this.add(sphG(r, ws, hs), color, xf(x, y, z, 0, 0, 0, sx, sy, sz));
  }
  ico(r: number, detail: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void {
    this.add(icoG(r, detail), color, xf(x, y, z, 0, ry, 0, sx, sy, sz));
  }
  torus(r: number, tube: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, arc = TAU): void {
    this.add(torG(r, tube, arc), color, xf(x, y, z, rx, ry, rz));
  }
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, color: THREE.ColorRepresentation, seg = 5): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 0.001;
    const q = new THREE.Quaternion().setFromUnitVectors(_UP, new THREE.Vector3(dx / len, dy / len, dz / len));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    this.add(cylG(r, r, len, seg), color, m);
  }

  buildGeo(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    this.geos = [];
    if (!merged) throw new Error('boats: batch merge failed');
    return merged;
  }
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = geos.map((geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    g.clearGroups();
    return g;
  });
  const merged = mergeGeometries(clean, false);
  for (const g of clean) g.dispose();
  if (!merged) throw new Error('boats: simple merge failed');
  return merged;
}

/* ------------------------------------------------------------------ */
/* Dynamic entries                                                     */
/* ------------------------------------------------------------------ */
interface BoatEntry {
  group: THREE.Group;
  phase: number;
  bob: number;
  pitch: number;
  roll: number;
}
interface BuoyEntry {
  group: THREE.Group;
  phase: number;
  bob: number;
  tilt: number;
}
interface FoamEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  sx: number;
  sz: number;
  base: number;
  phase: number;
  y: number;
}
interface FlagEntry {
  geo: THREE.BufferGeometry;
  base: Float32Array;
  pos: Float32Array;
  nrm: Float32Array;
  w: number;
  h: number;
  phase: number;
  amp: number;
}
interface GlowEntry {
  mat: THREE.SpriteMaterial;
  base: number;
}
interface Dyn {
  boats: BoatEntry[];
  buoys: BuoyEntry[];
  foams: FoamEntry[];
  flags: FlagEntry[];
  glows: GlowEntry[];
}
interface Mats {
  solid: THREE.MeshToonMaterial;
  skiffSolid: THREE.MeshToonMaterial;
  deck: THREE.MeshToonMaterial;
  glass: THREE.MeshBasicMaterial;
  lantern: THREE.MeshToonMaterial;
  snow: THREE.MeshBasicMaterial;
  foam: THREE.MeshBasicMaterial;
  foamGeo: THREE.BufferGeometry;
}

/* ------------------------------------------------------------------ */
/* Canvas textures                                                     */
/* ------------------------------------------------------------------ */
function makeDeckTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const rnd = mulberry32(77);
      ctx.fillStyle = '#b28458';
      ctx.fillRect(0, 0, w, h);
      const planks = 5;
      const pw = w / planks;
      for (let p = 0; p < planks; p++) {
        const sh = 0.88 + rnd() * 0.2;
        ctx.fillStyle = `rgb(${Math.round(176 * sh)},${Math.round(130 * sh)},${Math.round(86 * sh)})`;
        ctx.fillRect(p * pw, 0, pw, h);
        for (let k = 0; k < 9; k++) {
          ctx.strokeStyle = `rgba(84,56,32,${0.07 + rnd() * 0.1})`;
          ctx.lineWidth = 1 + rnd() * 1.4;
          const gx = p * pw + 5 + rnd() * (pw - 10);
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.bezierCurveTo(gx + (rnd() - 0.5) * 9, h * 0.33, gx + (rnd() - 0.5) * 9, h * 0.66, gx + (rnd() - 0.5) * 5, h);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(66,43,26,0.88)';
        ctx.fillRect(p * pw, 0, 2.6, h);
        const jy = 30 + rnd() * 190;
        ctx.fillRect(p * pw, jy, pw, 2.4);
      }
      ctx.fillStyle = 'rgba(66,43,26,0.88)';
      ctx.fillRect(w - 2, 0, 2, h);
    },
    { repeat: [1, 1], wrap: THREE.RepeatWrapping, anisotropy: 8 },
  );
}

function makeFlagTexture(big: string, boatName: string): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    1024,
    (ctx, w, h) => {
      ctx.fillStyle = '#d8462e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,214,150,0.07)';
      for (let i = 0; i < w; i += 64) ctx.fillRect(i, 0, 26, h);
      ctx.strokeStyle = '#fdf0d8';
      ctx.lineWidth = 16;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.strokeStyle = 'rgba(255,236,205,0.55)';
      ctx.lineWidth = 4;
      ctx.strokeRect(46, 46, w - 92, h - 92);
      ctx.fillStyle = '#fff8e8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 238px ${JP_SERIF}`;
      const chars = Array.from(big);
      if (chars.length >= 2) {
        ctx.fillText(chars[0], w / 2, 268);
        ctx.fillText(chars[1], w / 2, 560);
      } else {
        ctx.fillText(big, w / 2, 420);
      }
      // wave motif
      ctx.strokeStyle = 'rgba(255,241,216,0.92)';
      ctx.lineWidth = 10;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        for (let x = 86; x <= 426; x += 6) {
          const y = 752 + k * 30 + Math.sin(x * 0.055 + k * 1.3) * 10;
          if (x === 86) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.font = `700 54px ${JP_SERIF}`;
      ctx.fillStyle = '#fff2dc';
      ctx.fillText(boatName, w / 2, 894);
      ctx.font = `600 30px ${JP_SERIF}`;
      ctx.fillStyle = 'rgba(255,240,215,0.75)';
      ctx.fillText('潮 風 港', w / 2, 954);
    },
    { anisotropy: 8 },
  );
}

function makeNameTexture(
  text: string,
  fill: string,
  stroke: string,
  w = 1024,
  h = 176,
  fontPx = 132,
  spacing = 14,
): THREE.CanvasTexture {
  return makeCanvasTexture(
    w,
    h,
    (ctx) => {
      ctx.clearRect(0, 0, w, h);
      ctx.font = `900 ${fontPx}px ${JP_SERIF}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      const chars = Array.from(text);
      const widths = chars.map((c) => ctx.measureText(c).width);
      const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
      let x = w / 2 - total / 2;
      for (let i = 0; i < chars.length; i++) {
        const cx = x + widths[i] / 2;
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = Math.max(6, fontPx * 0.11);
          ctx.strokeText(chars[i], cx, h / 2 + fontPx * 0.015);
        }
        ctx.fillStyle = fill;
        ctx.fillText(chars[i], cx, h / 2 + fontPx * 0.015);
        x += widths[i] + spacing;
      }
    },
    { anisotropy: 8 },
  );
}

let foamTexShared: THREE.CanvasTexture | null = null;
function getFoamTexture(): THREE.CanvasTexture {
  if (foamTexShared) return foamTexShared;
  const rnd = mulberry32(4093);
  foamTexShared = makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const blob = (x: number, y: number, r: number, a: number) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(0.5, `rgba(255,255,255,${a * 0.55})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      };
      for (let i = 0; i < 34; i++) {
        const a = rnd() * TAU;
        const rr = rnd() * 120;
        blob(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.86, 44 + rnd() * 46, 0.025 + rnd() * 0.045);
      }
      for (let i = 0; i < 150; i++) {
        const a = rnd() * TAU;
        const rr = 142 + (rnd() - 0.5) * 52 + Math.sin(a * 3) * 10;
        blob(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.93, 22 + rnd() * 38, 0.06 + rnd() * 0.1);
      }
      for (let i = 0; i < 100; i++) {
        const a = rnd() * TAU;
        const rr = 176 + (rnd() - 0.5) * 26;
        blob(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.93, 9 + rnd() * 18, 0.16 + rnd() * 0.2);
      }
      for (let i = 0; i < 26; i++) {
        const a = rnd() * TAU;
        const rr = 198 + rnd() * 34;
        blob(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.93, 6 + rnd() * 12, 0.1 + rnd() * 0.14);
      }
    },
    { wrap: THREE.ClampToEdgeWrapping },
  );
  return foamTexShared;
}

/* ------------------------------------------------------------------ */
/* Small prop helpers                                                  */
/* ------------------------------------------------------------------ */
function addGlow(
  group: THREE.Group,
  dyn: Dyn,
  x: number,
  y: number,
  z: number,
  size: number,
  base: number,
  color = '#ffb65e',
  softness = 0.7,
): void {
  const sp = makeGlowSprite(color, size, 0.7, softness);
  sp.position.set(x, y, z);
  group.add(sp);
  dyn.glows.push({ mat: sp.material, base });
}

/** Paper lantern (chochin): glowing body in the lantern batch, caps + hanger in the solid batch. */
function addLantern(
  solid: Batch,
  lb: Batch,
  group: THREE.Group,
  dyn: Dyn,
  x: number,
  y: number,
  z: number,
  s: number,
  baseOpacity = 0.72,
): void {
  lb.add(sphG(0.16, 10, 8), '#ffe3b2', xf(x, y, z, 0, 0, 0, s, s * 1.35, s));
  lb.torus(0.14 * s, 0.012 * s, '#d65a3d', x, y + 0.09 * s, z, Math.PI / 2);
  lb.torus(0.14 * s, 0.012 * s, '#d65a3d', x, y - 0.09 * s, z, Math.PI / 2);
  solid.cyl(0.085 * s, 0.105 * s, 0.055 * s, '#2c2b33', x, y + 0.21 * s, z, 0, 0, 0, 10);
  solid.cyl(0.105 * s, 0.082 * s, 0.055 * s, '#2c2b33', x, y - 0.21 * s, z, 0, 0, 0, 10);
  solid.beam(x, y + 0.23 * s, z, x, y + 0.44 * s, z, 0.014, '#2c2b33', 4);
  solid.beam(x, y - 0.25 * s, z, x, y - 0.38 * s, z, 0.012 * s, '#c9a05a', 4);
  solid.sph(0.022 * s, C.gold, x, y - 0.245 * s, z, 1, 1, 1, 6, 5);
  addGlow(group, dyn, x, y, z, 1.55 * s, baseOpacity, '#ffb65e', 0.72);
}

function addNavLight(
  solid: Batch,
  group: THREE.Group,
  dyn: Dyn,
  x: number,
  y: number,
  z: number,
  lens: string,
  glowColor: string,
  sx: number,
): void {
  solid.box(0.13, 0.14, 0.16, '#2c2f36', x, y, z);
  solid.sph(0.06, lens, x + sx * 0.085, y, z, 1, 1, 1, 8, 6);
  solid.box(0.03, 0.12, 0.18, '#2c2f36', x + sx * 0.075, y, z);
  addGlow(group, dyn, x + sx * 0.1, y, z, 0.78, 0.72, glowColor, 0.66);
}

function addCrate(b: Batch, x: number, yBase: number, z: number, kind: 'wood' | 'teal', ry = 0): void {
  const w = 0.64;
  const h = 0.3;
  const d = 0.44;
  const base = kind === 'wood' ? '#c79b67' : '#2f7f86';
  const slat = kind === 'wood' ? '#8a623f' : '#1f5c63';
  const cx = x;
  const cy = yBase + h / 2;
  const cz = z;
  b.box(w, h, d, base, cx, cy, cz, ry);
  for (const yy of [-h * 0.31, h * 0.31]) b.box(w + 0.03, 0.05, d + 0.03, slat, cx, cy + yy, cz, ry);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const ox = sx * (w / 2 + 0.008);
      const oz = sz * (d / 2 + 0.008);
      b.box(0.045, h + 0.02, 0.045, slat, cx + ox * Math.cos(ry) + oz * Math.sin(ry), cy, cz - ox * Math.sin(ry) + oz * Math.cos(ry), ry);
    }
  }
  // ice bed + a couple of silver fish
  b.box(w - 0.13, 0.045, d - 0.13, '#d7eef2', cx, cy + h / 2 + 0.005, cz, ry);
  for (let i = 0; i < 2; i++) {
    const ox = i === 0 ? -0.12 : 0.12;
    const oz = i === 0 ? 0.035 : -0.04;
    b.sph(0.09, i === 0 ? '#8fb6c8' : '#a9c5d0', cx + ox * Math.cos(ry) + oz * Math.sin(ry), cy + h / 2 + 0.055, cz - ox * Math.sin(ry) + oz * Math.cos(ry), 1.75, 0.55, 0.72, 8, 6);
  }
}

function addFoam(
  dyn: Dyn,
  mats: Mats,
  x: number,
  z: number,
  sx: number,
  sz: number,
  base = 0.68,
  phase = 0,
  rot = 0,
): void {
  const mat = mats.foam.clone();
  const mesh = new THREE.Mesh(mats.foamGeo, mat);
  const y = 0.055 + 0.01 * (phase % 1);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rot;
  mesh.scale.set(sx, 1, sz);
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  dyn.foams.push({ mesh, mat, sx, sz, base, phase, y });
}

/* ------------------------------------------------------------------ */
/* Waving flag (two meshes share one CPU-waved geometry)               */
/* ------------------------------------------------------------------ */
function makeFlag(tex: THREE.CanvasTexture, w: number, h: number, phase: number, amp: number): { group: THREE.Group; entry: FlagEntry } {
  const geo = new THREE.PlaneGeometry(w, h, 10, 14);
  geo.translate(w / 2, 0, 0);
  const frontMat = toonMat('#ffffff', { map: tex, side: THREE.FrontSide, alphaTest: 0.2 });
  const mirror = tex.clone();
  mirror.wrapS = THREE.RepeatWrapping;
  mirror.repeat.x = -1;
  mirror.offset.x = 1;
  mirror.needsUpdate = true;
  const backMat = toonMat('#ffffff', { map: mirror, side: THREE.BackSide, alphaTest: 0.2 });
  const mf = new THREE.Mesh(geo, frontMat);
  const mb = new THREE.Mesh(geo, backMat);
  mf.userData.noOutline = true;
  mb.userData.noOutline = true;
  mf.castShadow = true;
  mf.receiveShadow = false;
  mb.castShadow = false;
  const group = new THREE.Group();
  group.add(mf, mb);
  const pos = geo.attributes.position.array as Float32Array;
  const nrm = geo.attributes.normal.array as Float32Array;
  const base = new Float32Array(pos);
  return { group, entry: { geo, base, pos, nrm, w, h, phase, amp } };
}

/* ------------------------------------------------------------------ */
/* Trawler                                                             */
/* ------------------------------------------------------------------ */
interface TrawlerOpts {
  name: string;
  portName: string;
  flagText: string;
  flagName: string;
  hull: string;
  band: string;
  stripe: string;
  pinstripe: string;
  gunwale: string;
  wall: string;
  wainscot: string;
  trim: string;
  frame: string;
  backing: string;
  roof: string;
  roofTrim: string;
  rope: string;
  ropeDark: string;
  nameFill: string;
  nameStroke: string;
  phase: number;
}

function buildTrawler(o: TrawlerOpts, mats: Mats, dyn: Dyn): THREE.Group {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  g.name = 'trawler:' + o.name;
  const solid = new Batch();
  const lant = new Batch();
  const rig = new Batch();
  const sp: HullSpec = { halfLen: 4.3, beamHalf: 1.45, draft: 0.34, freeboard: 0.92, bowRise: 1.36, sternRise: 1.0 };
  const DECK = 0.8;

  /* ---- hull, boot-top, sheer stripe, gunwale ---- */
  solid.add(buildHullGeo(sp), o.hull);
  for (const side of [-1, 1] as const) {
    solid.add(buildBandGeo(sp, (u) => 0.34 + 0.5 * smoothstep(0.68, 0.97, u), (u) => 0.015 + 0.22 * smoothstep(0.8, 1, u), side, 0.07), o.band);
    solid.add(buildBandGeo(sp, (u) => hullSheer(sp, u) - 0.032, (u) => hullSheer(sp, u) - 0.122, side, 0.074), o.stripe);
    solid.add(buildBandGeo(sp, (u) => hullSheer(sp, u) - 0.122, (u) => hullSheer(sp, u) - 0.148, side, 0.076), o.pinstripe);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push(new THREE.Vector3(side * hullBeam(sp, u) * 0.995, hullSheer(sp, u) + 0.035, -sp.halfLen + 2 * sp.halfLen * u));
    }
    solid.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.062, 6, false), o.gunwale);
    solid.sph(0.066, o.gunwale, side * 1.13, hullSheer(sp, 0) + 0.035, -sp.halfLen, 1, 1, 1, 8, 6);
  }
  const sb0 = hullBeam(sp, 0);
  const sg0 = hullSheer(sp, 0);
  solid.box(sb0 * 1.9, 1.22, 0.1, o.hull, 0, 0.4, -sp.halfLen + 0.03);
  solid.box(sb0 * 1.94, 0.3, 0.05, o.band, 0, 0.2, -sp.halfLen - 0.02);
  solid.box(sb0 * 1.96, 0.08, 0.16, o.gunwale, 0, sg0 - 0.02, -sp.halfLen + 0.02);
  solid.box(sb0 * 1.8, 0.05, 0.06, o.gunwale, 0, 0.74, -sp.halfLen - 0.025);
  // bow stem
  solid.box(0.09, 0.94, 0.09, o.gunwale, 0, 0.93, 4.3);

  /* ---- deck ---- */
  const deck = new THREE.Mesh(buildDeckGeo(sp, DECK, -sp.halfLen + 0.02, sp.halfLen * 0.965, 0.085, 2, 26), mats.deck);
  deck.receiveShadow = true;
  deck.userData.noOutline = true;
  g.add(deck);

  /* ---- wheelhouse shell ---- */
  const cabW = 1.82;
  const halfW = cabW / 2;
  const cabZ0 = 0.55;
  const cabZ1 = 2.55;
  const cabTop = 2.42;
  const cabCz = (cabZ0 + cabZ1) / 2;
  solid.box(cabW, cabTop - DECK, cabZ1 - cabZ0, o.wall, 0, (cabTop + DECK) / 2, cabCz);
  for (const s of [-1, 1] as const) solid.box(0.04, 0.3, cabZ1 - cabZ0 + 0.02, o.wainscot, s * (halfW + 0.012), DECK + 0.2, cabCz);
  solid.box(cabW + 0.05, 0.3, 0.04, o.wainscot, 0, DECK + 0.2, cabZ1 + 0.012);
  for (const s of [-1, 1] as const) {
    for (const zz of [cabZ0 + 0.06, cabZ1 - 0.06]) solid.box(0.11, cabTop - DECK, 0.11, o.trim, s * (halfW - 0.045), (cabTop + DECK) / 2, zz);
  }
  solid.box(cabW + 0.1, 0.1, cabZ1 - cabZ0 + 0.1, o.roofTrim, 0, cabTop - 0.02, cabCz);
  solid.add(new RoundedBoxGeometry(2.36, 0.15, 2.56, 3, 0.055), o.roof, xf(0, cabTop + 0.09, cabCz));
  solid.box(2.38, 0.055, 2.58, o.roofTrim, 0, cabTop + 0.03, cabCz);
  solid.add(new RoundedBoxGeometry(1.5, 0.12, 1.5, 2, 0.04), o.roof, xf(0, cabTop + 0.215, 1.15));

  /* ---- windows ---- */
  const glass: THREE.BufferGeometry[] = [];
  const addGlass = (w: number, h: number, x: number, y: number, z: number, ry: number): void => {
    const q = new THREE.PlaneGeometry(w, h);
    q.rotateY(ry);
    q.translate(x, y, z);
    glass.push(q);
  };
  // front row
  solid.box(1.68, 0.62, 0.05, o.backing, 0, 1.72, cabZ1 + 0.025);
  const fY = 1.72;
  const fH = 0.5;
  for (const cx of [-0.53, 0, 0.53]) addGlass(0.46, fH, cx, fY, cabZ1 + 0.085, 0);
  solid.box(1.78, 0.06, 0.08, o.frame, 0, fY + fH / 2 + 0.035, cabZ1 + 0.06);
  solid.box(1.78, 0.06, 0.08, o.frame, 0, fY - fH / 2 - 0.035, cabZ1 + 0.06);
  for (const cx of [-0.8, -0.265, 0.265, 0.8]) solid.box(0.065, fH + 0.13, 0.08, o.frame, cx, fY, cabZ1 + 0.06);
  // side rows
  for (const s of [-1, 1] as const) {
    solid.box(0.05, 0.6, 1.14, o.backing, s * (halfW + 0.02), 1.72, 1.66);
    const sx = s * (halfW + 0.055);
    const gx = s * (halfW + 0.075);
    addGlass(0.42, 0.5, gx, 1.72, 1.41, (s * Math.PI) / 2);
    addGlass(0.42, 0.5, gx, 1.72, 1.91, (s * Math.PI) / 2);
    solid.box(0.075, 0.06, 1.24, o.frame, sx, 1.72 + 0.28, 1.66);
    solid.box(0.075, 0.06, 1.24, o.frame, sx, 1.72 - 0.28, 1.66);
    for (const zz of [1.17, 1.66, 2.15]) solid.box(0.075, 0.6, 0.065, o.frame, sx, 1.72, zz);
  }
  // aft door + porthole
  solid.box(0.66, 1.34, 0.07, o.trim, 0.34, DECK + 0.68, cabZ0 - 0.03);
  solid.box(0.74, 0.08, 0.1, o.frame, 0.34, DECK + 1.38, cabZ0 - 0.045);
  for (const sx of [0.34 - 0.37, 0.34 + 0.37]) solid.box(0.07, 1.4, 0.1, o.frame, sx, DECK + 0.7, cabZ0 - 0.045);
  solid.box(0.62, 0.05, 0.075, o.frame, 0.34, DECK + 0.05, cabZ0 - 0.045);
  addGlass(0.26, 0.26, 0.34, 1.84, cabZ0 - 0.095, Math.PI);
  solid.add(new THREE.TorusGeometry(0.165, 0.032, 6, 16), o.frame, xf(0.34, 1.84, cabZ0 - 0.102));
  solid.box(0.055, 0.12, 0.06, o.pinstripe, 0.58, 1.42, cabZ0 - 0.085);
  // aft window
  solid.box(0.5, 0.56, 0.05, o.backing, -0.45, 1.74, cabZ0 - 0.02);
  addGlass(0.38, 0.44, -0.45, 1.74, cabZ0 - 0.072, Math.PI);
  solid.box(0.54, 0.055, 0.075, o.frame, -0.45, 1.74 + 0.25, cabZ0 - 0.05);
  solid.box(0.54, 0.055, 0.075, o.frame, -0.45, 1.74 - 0.25, cabZ0 - 0.05);
  for (const sx of [-0.72, -0.18]) solid.box(0.055, 0.53, 0.075, o.frame, sx, 1.74, cabZ0 - 0.05);

  const glassMesh = new THREE.Mesh(mergeSimple(glass), mats.glass);
  glassMesh.userData.noOutline = true;
  g.add(glassMesh);

  /* ---- lifebuoy on starboard cabin side ---- */
  {
    const lx = halfW + 0.065;
    const ly = 1.72;
    const lz = 0.83;
    const ring = (a: number): THREE.Matrix4 =>
      new THREE.Matrix4()
        .makeTranslation(lx, ly, lz)
        .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
        .multiply(new THREE.Matrix4().makeRotationZ(a));
    solid.add(new THREE.TorusGeometry(0.2, 0.062, 7, 20), '#f4ecd6', ring(0));
    for (let k = 0; k < 4; k++) solid.add(new THREE.TorusGeometry(0.205, 0.067, 7, 10, 0.48), o.band, ring((k * Math.PI) / 2 + 0.3));
    solid.box(0.03, 0.2, 0.055, o.gunwale, halfW + 0.04, ly + 0.27, lz);
  }

  /* ---- roof gear ---- */
  solid.beam(0.52, 2.62, 2.03, 0.52, 2.77, 2.03, 0.05, '#3a464e', 7);
  solid.beam(0.52, 2.77, 1.93, 0.52, 2.77, 2.11, 0.105, '#3a464e', 10);
  solid.sph(0.088, '#ffe9b0', 0.52, 2.77, 2.13, 1, 1, 0.25, 10, 6);
  solid.beam(-0.52, 2.62, 2.03, -0.52, 2.68, 2.0, 0.05, '#3a464e', 7);
  solid.beam(-0.52, 2.68, 1.9, -0.52, 2.68, 2.08, 0.075, '#d8c9a8', 9);
  solid.beam(0, 2.59, 1.36, 0, 2.7, 1.36, 0.035, C.metal, 6);
  solid.box(0.95, 0.05, 0.1, '#d8dde2', 0, 2.76, 1.36);
  solid.box(0.06, 0.08, 0.1, '#3a464e', 0, 2.7, 1.36);
  solid.add(new RoundedBoxGeometry(0.68, 0.13, 0.68, 2, 0.035), o.roofTrim, xf(0, 2.69, 0.98));
  for (const sx of [-1.06, 1.06]) {
    for (const zz of [0.4, 2.7]) solid.beam(sx, 2.58, zz, sx, 2.87, zz, 0.018, C.metal, 5);
    solid.beam(sx, 2.87, 0.4, sx, 2.87, 2.7, 0.02, C.metal, 5);
  }
  solid.beam(-1.06, 2.87, 2.7, 1.06, 2.87, 2.7, 0.02, C.metal, 5);
  solid.beam(-0.72, 2.58, 0.82, -0.72, 3.55, 0.82, 0.018, '#3c3b40', 5);
  solid.sph(0.035, C.gold, -0.72, 3.57, 0.82, 1, 1, 1, 6, 5);

  /* ---- mast, boom, rigging ---- */
  const mastZ = 1.42;
  solid.cyl(0.045, 0.085, 2.64, '#5a4030', 0, 3.88, mastZ, 0, 0, 0, 8);
  solid.cyl(0.09, 0.09, 0.07, o.pinstripe, 0, 3.12, mastZ, 0, 0, 0, 8);
  solid.cyl(0.075, 0.075, 0.06, o.pinstripe, 0, 4.32, mastZ, 0, 0, 0, 8);
  solid.beam(-0.78, 4.55, mastZ, 0.78, 4.55, mastZ, 0.032, '#5a4030', 7);
  solid.sph(0.045, C.gold, -0.8, 4.55, mastZ, 1, 1, 1, 8, 6);
  solid.sph(0.045, C.gold, 0.8, 4.55, mastZ, 1, 1, 1, 8, 6);
  solid.beam(-0.55, 4.02, mastZ, -0.68, 4.52, mastZ, 0.022, '#5a4030', 5);
  solid.beam(0.55, 4.02, mastZ, 0.68, 4.52, mastZ, 0.022, '#5a4030', 5);
  solid.sph(0.075, C.gold, 0, 5.24, mastZ, 1, 1, 1, 8, 6);
  solid.sph(0.05, '#fff0bc', 0, 5.33, mastZ, 1, 1, 1, 8, 6);
  solid.beam(0, 3.3, mastZ, 0, 2.55, -2.95, 0.05, '#5a4030', 7);
  solid.sph(0.065, '#5a4030', 0, 3.3, mastZ, 1, 1, 1, 8, 6);
  solid.beam(0, 3.27, mastZ, 0, 2.62, -2.75, 0.02, '#5a4030', 5);

  const RC = '#3d3830';
  rig.beam(0, 5.16, mastZ, 0, 1.43, 4.24, 0.016, RC, 4);
  rig.beam(0, 5.16, mastZ, -1.02, 2.66, -4.0, 0.016, RC, 4);
  rig.beam(0, 5.16, mastZ, 1.02, 2.66, -4.0, 0.016, RC, 4);
  rig.beam(-0.8, 4.55, mastZ, -1.33, 0.96, 2.05, 0.014, RC, 4);
  rig.beam(0.8, 4.55, mastZ, 1.33, 0.96, 2.05, 0.014, RC, 4);
  rig.beam(0, 2.55, -2.95, 0, 4.97, mastZ, 0.016, RC, 4);
  rig.beam(0, 2.55, -2.95, 0, 1.04, -4.18, 0.016, RC, 4);
  rig.beam(0, 4.9, mastZ, 0.86, 2.64, -3.98, 0.013, RC, 4);

  /* ---- stern gantry, lanterns, flag ---- */
  const gz = -4.02;
  for (const sx of [-0.86, 0.86]) solid.beam(sx, DECK, gz, sx, 2.62, gz, 0.05, '#5a4030', 7);
  solid.beam(-1.02, 2.62, gz, 1.02, 2.62, gz, 0.05, '#5a4030', 7);
  solid.beam(0.86, 2.62, gz, 0.86, 3.78, gz, 0.04, '#5a4030', 7);
  solid.sph(0.055, C.gold, 0.86, 3.8, gz, 1, 1, 1, 8, 6);
  solid.beam(0.86, 2.34, gz, 0.99, 2.62, gz, 0.026, '#5a4030', 5);
  solid.beam(-0.86, 2.34, gz, -0.99, 2.62, gz, 0.026, '#5a4030', 5);
  solid.beam(0.86, 3.42, gz, 0.86, 3.68, gz, 0.022, '#5a4030', 5);
  addLantern(solid, lant, g, dyn, -0.5, 2.24, gz, 0.86);
  addLantern(solid, lant, g, dyn, 0.42, 2.24, gz, 0.86);
  // eave lantern at the wheelhouse front (starboard)
  solid.beam(1.04, 2.59, 2.52, 1.04, 2.59, 2.99, 0.024, '#5a4030', 5);
  solid.beam(1.04, 2.44, 2.8, 1.04, 2.59, 2.62, 0.02, '#5a4030', 5);
  addLantern(solid, lant, g, dyn, 1.04, 2.2, 2.98, 0.82, 0.68);

  const flagTex = makeFlagTexture(o.flagText, o.flagName);
  const f = makeFlag(flagTex, 0.98, 1.96, 1.2 + o.phase, 0.22);
  f.group.position.set(0.86, 2.58, gz - 0.06);
  f.group.rotation.y = Math.PI / 2;
  g.add(f.group);
  dyn.flags.push(f.entry);

  /* ---- cleats ---- */
  solid.cyl(0.04, 0.055, 0.16, '#5a4030', -0.62, 1.41, 3.72, 0, 0, 0, 7);
  solid.box(0.3, 0.06, 0.075, '#5a4030', -0.62, 1.5, 3.72, 0.3);
  solid.sph(0.03, C.gold, -0.62, 1.53, 3.72, 1, 1, 1, 6, 5);
  solid.cyl(0.04, 0.055, 0.16, '#5a4030', -1.13, 1.03, -3.4, 0, 0, 0, 7);
  solid.box(0.3, 0.06, 0.075, '#5a4030', -1.13, 1.12, -3.4, 0.25);
  solid.sph(0.03, C.gold, -1.13, 1.15, -3.4, 1, 1, 1, 6, 5);

  /* ---- working deck: net pile (port) ---- */
  const netC = ['#294c55', '#315e63', '#24434c', '#396966'];
  solid.ico(0.4, 1, netC[0], -0.58, 0.99, -2.18, 1.02, 0.62, 1.14, 0.3);
  solid.ico(0.34, 1, netC[1], -0.3, 1.01, -1.88, 1.05, 0.6, 1.08, 1.2);
  solid.ico(0.31, 1, netC[2], -0.74, 0.96, -1.76, 1, 0.56, 1.06, 2.1);
  solid.ico(0.26, 1, netC[3], -0.4, 1.14, -2.36, 1, 0.58, 1, 0.7);
  solid.torus(0.24, 0.036, o.rope, -0.5, 1.28, -2.0, Math.PI / 2, 0.2, 0);
  solid.torus(0.15, 0.032, o.rope, -0.36, 1.32, -2.2, Math.PI / 2 + 0.2, 0, 0.2);
  solid.torus(0.2, 0.035, '#b08a58', -0.68, 1.19, -1.86, Math.PI / 2, 0.4, 0.1);
  solid.beam(-0.92, 0.86, -1.64, -0.2, 1.16, -2.42, 0.02, o.rope, 4);
  solid.beam(-0.94, 0.9, -2.36, -0.18, 1.1, -1.74, 0.02, '#b08a58', 4);
  solid.sph(0.085, C.orange, -0.86, 1.12, -2.32, 1, 1, 1, 8, 6);
  solid.sph(0.075, '#f4e9d2', -0.72, 1.18, -1.64, 1, 1, 1, 8, 6);
  solid.sph(0.07, C.vermilion, -0.24, 1.25, -2.18, 1, 1, 1, 8, 6);

  /* ---- fish crates (starboard aft) ---- */
  addCrate(solid, 0.44, DECK, -3.18, 'wood', 0.04);
  addCrate(solid, 0.44, DECK, -2.66, 'teal', -0.05);
  addCrate(solid, 0.44, DECK + 0.31, -2.98, 'wood', 0.1);

  /* ---- rope coils ---- */
  for (const rr of [0.27, 0.19, 0.11]) solid.torus(rr, 0.038, o.rope, -0.42, DECK + 0.045, 3.0, Math.PI / 2, 0, 0);
  for (const rr of [0.2, 0.125]) solid.torus(rr, 0.032, o.rope, -0.46, DECK + 0.04, -3.62, Math.PI / 2, 0.3, 0);

  /* ---- foredeck hatch + bucket ---- */
  solid.add(new RoundedBoxGeometry(0.82, 0.13, 0.58, 2, 0.03), '#6b4d35', xf(0, DECK + 0.065, 3.28));
  solid.box(0.68, 0.025, 0.44, '#c69a68', 0, DECK + 0.138, 3.28);
  for (const sx of [-0.24, 0.24]) solid.box(0.035, 0.03, 0.47, '#3d342c', sx, DECK + 0.142, 3.28);
  solid.box(0.5, 0.03, 0.04, '#3d342c', 0, DECK + 0.15, 3.54);
  solid.cyl(0.12, 0.15, 0.26, '#d9c9a8', 0.6, DECK + 0.13, 2.87, 0, 0, 0, 10);
  solid.torus(0.125, 0.012, '#8a623f', 0.6, DECK + 0.26, 2.87, Math.PI / 2);
  solid.add(new THREE.TorusGeometry(0.13, 0.014, 5, 10, Math.PI), '#5e4a36', xf(0.6, DECK + 0.25, 2.87));
  solid.sph(0.07, C.orange, 0.68, DECK + 0.07, 3.02, 1, 1, 1, 8, 6);

  /* ---- fenders: tires on pier side, cylinder fenders to starboard ---- */
  for (const fz of [-1.8, -0.75, 0.35]) {
    const u = (fz + sp.halfLen) / (2 * sp.halfLen);
    solid.add(new THREE.TorusGeometry(0.215, 0.085, 8, 16), C.tire, xf(-1.46, 0.52, fz, 0, Math.PI / 2, 0));
    solid.beam(-1.43, 0.72, fz, -1.4, hullSheer(sp, u) + 0.05, fz, 0.022, o.ropeDark, 5);
    solid.sph(0.04, o.ropeDark, -1.43, 0.73, fz, 1, 1, 1, 6, 5);
  }
  for (const fz of [-1.0, 0.3]) {
    const u = (fz + sp.halfLen) / (2 * sp.halfLen);
    solid.cyl(0.1, 0.1, 0.42, '#f0e3c6', 1.47, 0.56, fz, 0, 0, 0, 10);
    solid.cyl(0.104, 0.104, 0.1, o.band, 1.47, 0.62, fz, 0, 0, 0, 10);
    solid.sph(0.065, C.tire, 1.47, 0.8, fz, 1, 1, 1, 8, 6);
    solid.beam(1.47, 0.82, fz, 1.42, hullSheer(sp, u) + 0.04, fz, 0.022, o.ropeDark, 5);
  }

  /* ---- lights ---- */
  addNavLight(solid, g, dyn, 1.22, 2.44, 2.6, '#39d47f', '#55ff9a', 1);
  addNavLight(solid, g, dyn, -1.22, 2.44, 2.6, '#ff4b3d', '#ff5a44', -1);
  addGlow(g, dyn, 1.06, 1.72, 1.42, 1.45, 0.34, '#ffb65e', 0.82);
  addGlow(g, dyn, 1.06, 1.72, 1.92, 1.45, 0.34, '#ffb65e', 0.82);
  addGlow(g, dyn, 0, 1.72, 2.68, 1.7, 0.32, '#ffb65e', 0.82);
  addGlow(g, dyn, -1.06, 1.72, 1.66, 2.2, 0.26, '#ffb65e', 0.82);
  addGlow(g, dyn, 0.52, 2.77, 2.22, 0.9, 0.42, '#ffd38a', 0.66);
  addGlow(g, dyn, 0, 5.34, mastZ, 1.1, 0.62, '#ffe2a4', 0.62);

  /* ---- name decals ---- */
  const nameTex = makeNameTexture(o.name, o.nameFill, o.nameStroke, 1024, 176, 132, 14);
  const portTex = makeNameTexture(o.portName, o.nameFill, o.nameStroke, 512, 160, 116, 16);
  const nameMat = toonMat('#ffffff', { map: nameTex, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide });
  const portMat = toonMat('#ffffff', { map: portTex, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide });
  for (const m of [nameMat, portMat]) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -8;
  }
  for (const side of [-1, 1] as const) {
    const nm = new THREE.Mesh(buildDecalGeo(sp, 0.95, 3.0, (u) => hullSheer(sp, u) - 0.4, 0.34, side, 0.062, 18), nameMat);
    nm.renderOrder = 3;
    nm.userData.noOutline = true;
    nm.receiveShadow = false;
    g.add(nm);
    const pm = new THREE.Mesh(buildDecalGeo(sp, -3.7, -2.75, (u) => hullSheer(sp, u) - 0.39, 0.28, side, 0.062, 10), portMat);
    pm.renderOrder = 3;
    pm.userData.noOutline = true;
    pm.receiveShadow = false;
    g.add(pm);
  }
  // wheelhouse front name board
  solid.box(1.34, 0.25, 0.04, o.wall, 0, 2.24, cabZ1 + 0.035);
  solid.box(1.4, 0.035, 0.055, o.frame, 0, 2.375, cabZ1 + 0.045);
  solid.box(1.4, 0.035, 0.055, o.frame, 0, 2.105, cabZ1 + 0.045);
  for (const sx of [-0.69, 0.69]) solid.box(0.035, 0.28, 0.055, o.frame, sx, 2.24, cabZ1 + 0.045);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.19), nameMat);
  plaque.position.set(0, 2.24, cabZ1 + 0.085);
  plaque.userData.noOutline = true;
  g.add(plaque);

  /* ---- meshes ---- */
  const solidMesh = new THREE.Mesh(solid.buildGeo(), mats.solid);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  solidMesh.name = 'trawler-solid';
  g.add(solidMesh);

  const lantMesh = new THREE.Mesh(lant.buildGeo(), mats.lantern);
  lantMesh.castShadow = false;
  lantMesh.receiveShadow = true;
  lantMesh.userData.noOutline = true; // outlined manually below for a finer line
  g.add(lantMesh);
  addOutline(lantMesh, 0.038);

  const rigMesh = new THREE.Mesh(rig.buildGeo(), mats.solid);
  rigMesh.castShadow = false;
  rigMesh.receiveShadow = false;
  rigMesh.userData.noOutline = true;
  g.add(rigMesh);

  // snow dusting on the wheelhouse roof
  const snow = new THREE.Mesh(new RoundedBoxGeometry(2.28, 0.055, 2.46, 2, 0.03), mats.snow);
  snow.position.set(0, cabTop + 0.185, cabCz);
  snow.userData.noOutline = true;
  snow.castShadow = false;
  snow.receiveShadow = false;
  snow.renderOrder = 3;
  g.add(snow);

  outlineTree(g, { thickness: 0.06 });

  return g;
}

/* ------------------------------------------------------------------ */
/* Skiff                                                               */
/* ------------------------------------------------------------------ */
interface SkiffOpts {
  hull: string;
  band: string;
  stripe: string;
  trim: string;
  inner: string;
  phase: number;
}

function buildSkiff(o: SkiffOpts, mats: Mats, dyn: Dyn): THREE.Group {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const b = new Batch();
  const lb = new Batch();
  const sp: HullSpec = { halfLen: 1.8, beamHalf: 0.7, draft: 0.2, freeboard: 0.44, bowRise: 0.68, sternRise: 0.52 };
  b.add(buildHullGeo(sp), o.hull);
  for (const side of [-1, 1] as const) {
    b.add(buildBandGeo(sp, (u) => 0.115 + 0.26 * smoothstep(0.68, 0.97, u), () => 0.02, side, 0.09, 24), o.band);
    b.add(buildBandGeo(sp, (u) => hullSheer(sp, u) - 0.022, (u) => hullSheer(sp, u) - 0.075, side, 0.065, 24), o.stripe);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      pts.push(new THREE.Vector3(side * hullBeam(sp, u) * 0.995, hullSheer(sp, u) + 0.028, -sp.halfLen + 2 * sp.halfLen * u));
    }
    b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.045, 6, false), o.trim);
  }
  const sb = hullBeam(sp, 0);
  const sg = hullSheer(sp, 0);
  b.box(sb * 1.9, 0.66, 0.08, o.hull, 0, 0.26, -sp.halfLen + 0.02);
  b.box(sb * 1.94, 0.13, 0.045, o.band, 0, 0.16, -sp.halfLen - 0.025);
  b.box(sb * 1.96, 0.07, 0.13, o.trim, 0, sg - 0.015, -sp.halfLen + 0.02);
  // bow stem knee
  b.box(0.06, 0.38, 0.08, o.trim, 0, 0.5, 1.725);
  // interior floor + ribs
  b.add(buildDeckGeo(sp, 0.16, -sp.halfLen + 0.08, sp.halfLen * 0.93, 0.07, 2, 16), o.inner);
  for (const zz of [-1.1, -0.35, 0.45, 1.15]) {
    const u = (zz + sp.halfLen) / (2 * sp.halfLen);
    const hw = Math.max(0.08, hullX(sp, u, 0.18) - 0.09);
    b.box(hw * 2, 0.035, 0.07, '#6b4d35', 0, 0.175, zz);
  }
  // thwarts
  for (const zz of [-0.62, 0.06, 0.78]) {
    const u = (zz + sp.halfLen) / (2 * sp.halfLen);
    const hw = hullX(sp, u, 0.37) - 0.06;
    b.box(hw * 2, 0.055, 0.22, '#d2ab78', 0, 0.385, zz);
    for (const sx of [-1, 1]) b.box(0.05, 0.1, 0.1, '#8f6c49', sx * (hw - 0.08), 0.31, zz);
  }
  // oar resting athwart the thwarts
  b.beam(-0.22, 0.46, -0.98, 0.24, 0.51, 1.2, 0.028, '#c69a66', 6);
  b.sph(0.5, '#c69a66', 0.28, 0.51, 1.35, 0.3, 0.055, 0.62, 10, 8);
  b.sph(0.5, '#b78652', 0.3, 0.51, 1.46, 0.16, 0.05, 0.28, 8, 6);
  // oarlock
  b.torus(0.045, 0.013, '#6b4d35', 0.66, 0.47, 0.06, 0, 0, Math.PI / 2);
  b.beam(0.66, 0.42, 0.06, 0.66, 0.48, 0.06, 0.02, '#6b4d35', 5);
  // bucket
  b.cyl(0.1, 0.13, 0.24, '#d8c9a8', -0.12, 0.29, -1.05, 0, 0, 0, 10);
  b.torus(0.105, 0.012, '#8a623f', -0.12, 0.41, -1.05, Math.PI / 2);
  b.add(new THREE.TorusGeometry(0.11, 0.014, 5, 10, Math.PI), '#5e4a36', xf(-0.12, 0.4, -1.05));
  // rope coil + float
  for (const rr of [0.16, 0.095]) b.torus(rr, 0.032, C.rope, 0.3, 0.2, -0.72, Math.PI / 2, 0.2, 0);
  b.sph(0.075, C.orange, -0.3, 0.24, -0.85, 1, 1, 1, 8, 6);
  b.sph(0.06, '#f4e9d2', 0.18, 0.22, -1.2, 1, 1, 1, 8, 6);

  // small stern lantern
  b.beam(-0.42, 0.12, -1.62, -0.42, 1.36, -1.62, 0.026, o.trim, 6);
  b.beam(-0.42, 1.34, -1.62, -0.17, 1.34, -1.62, 0.022, o.trim, 5);
  b.sph(0.035, C.gold, -0.42, 1.39, -1.62, 1, 1, 1, 6, 5);
  addLantern(b, lb, g, dyn, -0.17, 1.04, -1.62, 0.62, 0.62);

  const solidMesh = new THREE.Mesh(b.buildGeo(), mats.skiffSolid);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  g.add(solidMesh);
  addOutline(solidMesh, 0.05);

  const lantMesh = new THREE.Mesh(lb.buildGeo(), mats.lantern);
  lantMesh.castShadow = false;
  lantMesh.receiveShadow = true;
  g.add(lantMesh);
  outlineTree(g, { thickness: 0.04 });

  return g;
}

/* ------------------------------------------------------------------ */
/* Harbor buoys                                                        */
/* ------------------------------------------------------------------ */
function buildBuoy(style: 1 | 2 | 3 | 4, mats: Mats, dyn: Dyn): THREE.Group {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const b = new Batch();
  let light: [number, number, number, string] | null = null;
  if (style === 1) {
    b.sph(0.5, '#ee7c35', 0, 0.16, 0, 1, 0.82, 1, 14, 10);
    b.cyl(0.505, 0.505, 0.16, '#f4ead4', 0, 0.25, 0, 0, 0, 0, 16);
    b.cyl(0.16, 0.3, 0.22, '#e0503a', 0, 0.64, 0, 0, 0, 0, 12);
    b.cyl(0.025, 0.035, 0.62, '#3b3b41', 0, 1.03, 0, 0, 0, 0, 7);
    b.sph(0.075, '#ffe2a0', 0, 1.36, 0, 1, 1, 1, 8, 6);
    b.torus(0.1, 0.03, '#3b3b41', 0.52, 0.3, 0, 0, 0, Math.PI / 2);
    b.torus(0.47, 0.03, C.rope, 0, 0.4, 0, Math.PI / 2);
    light = [0, 1.38, 0, '#ffd38a'];
  } else if (style === 2) {
    b.sph(0.56, '#d9503b', 0, 0.14, 0, 1, 0.78, 1, 14, 10);
    b.cyl(0.565, 0.565, 0.15, '#f4ead4', 0, 0.22, 0, 0, 0, 0, 16);
    b.cyl(0.3, 0.42, 0.2, '#f4ead4', 0, 0.6, 0, 0, 0, 0, 12);
    b.cyl(0.13, 0.22, 0.18, '#d9503b', 0, 0.8, 0, 0, 0, 0, 10);
    b.cyl(0.025, 0.035, 0.5, '#3b3b41', 0, 1.12, 0, 0, 0, 0, 7);
    b.sph(0.07, '#ffe2a0', 0, 1.39, 0, 1, 1, 1, 8, 6);
    b.torus(0.18, 0.028, '#3b3b41', 0, 1.0, 0, Math.PI / 2);
    b.torus(0.5, 0.03, C.rope, 0, 0.4, 0, Math.PI / 2);
    light = [0, 1.41, 0, '#ffcf8c'];
  } else if (style === 3) {
    b.cyl(0.4, 0.42, 0.72, '#f0e6cc', 0, 0.22, 0, 0, 0, 0, 14);
    b.cyl(0.425, 0.425, 0.2, '#ef7c35', 0, 0.28, 0, 0, 0, 0, 14);
    b.cyl(0.36, 0.42, 0.14, '#ef7c35', 0, 0.65, 0, 0, 0, 0, 14);
    b.cyl(0.13, 0.26, 0.18, '#ef7c35', 0, 0.82, 0, 0, 0, 0, 10);
    b.cyl(0.025, 0.034, 0.62, '#3b3b41', 0, 1.15, 0, 0, 0, 0, 7);
    b.sph(0.075, '#ffe2a0', 0, 1.46, 0, 1, 1, 1, 8, 6);
    for (const sx of [-1, 1]) b.torus(0.15, 0.026, '#3b3b41', sx * 0.4, 0.42, 0, 0, Math.PI / 2, 0);
    light = [0, 1.48, 0, '#ffd68e'];
  } else {
    b.sph(0.3, '#ef7c35', 0, 0.08, 0, 1, 0.8, 1, 12, 8);
    b.cyl(0.305, 0.305, 0.1, '#f4ead4', 0, 0.14, 0, 0, 0, 0, 14);
    b.sph(0.1, '#f4ead4', 0, 0.37, 0, 1, 1, 1, 8, 6);
    b.torus(0.12, 0.028, C.rope, 0, 0.12, 0, Math.PI / 2);
    b.torus(0.3, 0.026, C.rope, 0, 0.15, 0, Math.PI / 2);
  }
  const mesh = new THREE.Mesh(b.buildGeo(), mats.solid);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  outlineTree(g, { thickness: 0.048 });
  if (light) addGlow(g, dyn, light[0], light[1], light[2], 1.0, 0.72, light[3], 0.66);
  return g;
}

/* ------------------------------------------------------------------ */
/* BoatsSystem                                                         */
/* ------------------------------------------------------------------ */
export class BoatsSystem {
  readonly group = new THREE.Group();
  private dyn: Dyn = { boats: [], buoys: [], foams: [], flags: [], glows: [] };
  private mats: Mats;
  private glassDay = new THREE.Color('#274b63');
  private glassLit = new THREE.Color('#ffd283');
  private foamDay = new THREE.Color('#ffffff');
  private foamNight = new THREE.Color('#b9c5db');
  private foamGeo: THREE.BufferGeometry;

  constructor() {
    this.group.name = 'boats';

    const foamGeo = new THREE.PlaneGeometry(1, 1);
    foamGeo.rotateX(-Math.PI / 2);
    this.foamGeo = foamGeo;
    this.mats = {
      solid: toonMat('#ffffff', { vertexColors: true }),
      skiffSolid: toonMat('#ffffff', { vertexColors: true, side: THREE.DoubleSide }),
      deck: toonMat('#ffffff', { map: makeDeckTexture() }),
      glass: basicMat('#274b63'),
      lantern: toonMat('#ffffff', { vertexColors: true, emissive: '#ffb257', emissiveIntensity: 0 }),
      snow: basicMat('#f7fbff', { transparent: true, opacity: 0, depthWrite: false }),
      foam: basicMat('#ffffff', {
        map: getFoamTexture(),
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      foamGeo,
    };
    const mats = this.mats;
    const dyn = this.dyn;
    const bL = LAYOUT.boats;

    /* ---- hero trawler ---- */
    const hero = buildTrawler(
      {
        name: '第八 潮風丸',
        portName: '潮風港',
        flagText: '大漁',
        flagName: '第八 潮風丸',
        hull: '#f2e8d2',
        band: '#df523a',
        stripe: '#2e4a6b',
        pinstripe: '#e8b54a',
        gunwale: '#5a4030',
        wall: '#f5ecd8',
        wainscot: '#34536e',
        trim: '#2f6570',
        frame: '#8a6640',
        backing: '#1d2f3f',
        roof: '#2f4b59',
        roofTrim: '#5a4030',
        rope: C.rope,
        ropeDark: C.ropeDark,
        nameFill: '#24364b',
        nameStroke: 'rgba(255,247,232,0.78)',
        phase: 0.4,
      },
      mats,
      dyn,
    );
    hero.position.set(bL.hero.x, 0, bL.hero.z);
    hero.rotation.y = bL.hero.rotY;
    hero.scale.setScalar(bL.hero.scale);
    this.group.add(hero);
    dyn.boats.push({ group: hero, phase: 0.4, bob: 0.065, pitch: 0.014, roll: 0.019 });

    /* ---- second trawler ---- */
    const second = buildTrawler(
      {
        name: '第二 浜風丸',
        portName: '潮風港',
        flagText: '豊漁',
        flagName: '第二 浜風丸',
        hull: '#2c5c6c',
        band: '#de5a41',
        stripe: '#f4ead2',
        pinstripe: '#e8b54a',
        gunwale: '#4f3a2c',
        wall: '#f5ead2',
        wainscot: '#c84b37',
        trim: '#b84534',
        frame: '#8a6640',
        backing: '#1b2c36',
        roof: '#8c4236',
        roofTrim: '#5a4030',
        rope: C.rope,
        ropeDark: C.ropeDark,
        nameFill: '#fdf3dc',
        nameStroke: 'rgba(16,36,48,0.68)',
        phase: 2.3,
      },
      mats,
      dyn,
    );
    second.position.set(bL.second.x, 0, bL.second.z);
    second.rotation.y = bL.second.rotY;
    second.scale.setScalar(bL.second.scale);
    this.group.add(second);
    dyn.boats.push({ group: second, phase: 2.3, bob: 0.06, pitch: 0.015, roll: 0.021 });

    /* ---- skiffs ---- */
    const skiffA = buildSkiff(
      { hull: '#3c7c83', band: '#eadbb9', stripe: '#e0503a', trim: '#5e4531', inner: '#8f6c49', phase: 1.1 },
      mats,
      dyn,
    );
    skiffA.position.set(bL.skiffA.x, 0, bL.skiffA.z);
    skiffA.rotation.y = bL.skiffA.rotY;
    skiffA.scale.setScalar(bL.skiffA.scale);
    this.group.add(skiffA);
    dyn.boats.push({ group: skiffA, phase: 1.1, bob: 0.09, pitch: 0.032, roll: 0.048 });

    const skiffB = buildSkiff(
      { hull: '#bb8a58', band: '#2e7f86', stripe: '#f1e2c2', trim: '#5e4531', inner: '#8a6543', phase: 4.2 },
      mats,
      dyn,
    );
    skiffB.position.set(bL.skiffB.x, 0, bL.skiffB.z);
    skiffB.rotation.y = bL.skiffB.rotY;
    skiffB.scale.setScalar(bL.skiffB.scale);
    this.group.add(skiffB);
    dyn.boats.push({ group: skiffB, phase: 4.2, bob: 0.088, pitch: 0.03, roll: 0.046 });

    /* ---- buoys ---- */
    const buoySpecs: { style: 1 | 2 | 3 | 4; x: number; z: number; phase: number; bob: number; tilt: number; rot: number }[] = [
      { style: 1, x: 11.8, z: 9.0, phase: 0.6, bob: 0.12, tilt: 0.11, rot: 0.4 },
      { style: 2, x: -15.8, z: 20.4, phase: 2.4, bob: 0.13, tilt: 0.12, rot: 1.1 },
      { style: 3, x: 15.5, z: 26.0, phase: 4.1, bob: 0.11, tilt: 0.085, rot: 0.2 },
      { style: 4, x: -12.6, z: 8.4, phase: 5.2, bob: 0.075, tilt: 0.14, rot: 0.9 },
    ];
    for (const s of buoySpecs) {
      const b = buildBuoy(s.style, mats, dyn);
      b.position.set(s.x, 0, s.z);
      b.rotation.y = s.rot;
      this.group.add(b);
      dyn.buoys.push({ group: b, phase: s.phase, bob: s.bob, tilt: s.tilt });
      addFoam(dyn, mats, s.x, s.z, s.style === 4 ? 2.0 : 3.1, s.style === 4 ? 2.0 : 3.1, s.style === 4 ? 0.42 : 0.5, s.phase * 0.7, s.rot);
    }

    /* ---- world-space mooring lines ---- */
    this.group.updateMatrixWorld(true);
    const worldPt = (grp: THREE.Object3D, x: number, y: number, z: number): THREE.Vector3 =>
      grp.localToWorld(new THREE.Vector3(x, y, z));
    const ropeBatch = new Batch();
    const ROPE = '#8b7657';
    const addMooring = (a: THREE.Vector3, b: THREE.Vector3, sag: number, r = 0.032): void => {
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= sag;
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      ropeBatch.add(new THREE.TubeGeometry(curve, 22, r, 6, false), ROPE);
    };
    const bollard = (x: number, y: number, z: number): void => {
      ropeBatch.add(new THREE.TorusGeometry(0.115, 0.03, 6, 16), ROPE, xf(x, y - 0.05, z, Math.PI / 2));
      ropeBatch.add(new THREE.TorusGeometry(0.11, 0.028, 6, 16), ROPE, xf(x, y - 0.09, z, Math.PI / 2 + 0.08));
    };
    const bHeroBow = new THREE.Vector3(-1.28, 1.74, 13.0);
    const bHeroStern = new THREE.Vector3(-1.28, 1.74, 8.6);
    const bSecond = new THREE.Vector3(-9.75, 1.74, 9.8);
    addMooring(worldPt(hero, -0.62, 1.49, 3.72), bHeroBow, 0.3, 0.032);
    addMooring(worldPt(hero, -1.13, 1.12, -3.4), bHeroStern, 0.32, 0.032);
    addMooring(worldPt(second, -0.62, 1.49, 3.72), bSecond, 0.52, 0.034);
    addMooring(worldPt(second, -1.13, 1.12, -3.4), bSecond, 0.78, 0.034);
    bollard(bHeroBow.x, bHeroBow.y, bHeroBow.z);
    bollard(bHeroStern.x, bHeroStern.y, bHeroStern.z);
    bollard(bSecond.x, bSecond.y, bSecond.z);
    bollard(bSecond.x, bSecond.y, bSecond.z);
    // bow anchor chains dropping into the water
    addMooring(worldPt(hero, 0.0, 1.38, 4.26), new THREE.Vector3(hero.position.x + 0.55, -0.35, hero.position.z + 4.9), 0.02, 0.026);
    addMooring(worldPt(second, 0.0, 1.38, 4.26), new THREE.Vector3(second.position.x + 0.8, -0.35, second.position.z + 5.2), 0.02, 0.026);
    const ropeMesh = new THREE.Mesh(ropeBatch.buildGeo(), mats.solid);
    ropeMesh.castShadow = false;
    ropeMesh.receiveShadow = false;
    ropeMesh.userData.noOutline = true;
    this.group.add(ropeMesh);

    /* ---- foam rings ---- */
    addFoam(dyn, mats, 2.68, 10.55, 11.8, 5.8, 0.68, 0.35, 0.06);
    addFoam(dyn, mats, 2.95, 14.55, 4.2, 2.6, 0.44, 1.35, 0.2);
    addFoam(dyn, mats, -16.4, 12.2, 13.2, 6.4, 0.62, 1.7, 2.92);
    addFoam(dyn, mats, -15.4, 8.1, 4.4, 2.8, 0.4, 2.6, 2.92);
    const sa = bL.skiffA;
    const sB = bL.skiffB;
    addFoam(dyn, mats, sa.x, sa.z, 5.0, 3.1, 0.54, 0.7, sa.rotY);
    addFoam(dyn, mats, sB.x, sB.z, 5.0, 3.1, 0.54, 2.1, sB.rotY);
    for (const fe of dyn.foams) this.group.add(fe.mesh);
  }

  update(env: Environment, time: number, _dt: number, _camera?: THREE.Camera): void {
    const w = clamp(env.waveAmp, 0.35, 2.0);

    /* boats + skiffs: gentle heave, pitch and roll */
    for (const b of this.dyn.boats) {
      const g = b.group;
      g.position.y = b.bob * w * (Math.sin(time * 1.05 + b.phase) * 0.7 + Math.sin(time * 0.69 + b.phase * 1.7 + 0.8) * 0.3);
      g.rotation.x = b.pitch * w * (Math.sin(time * 0.94 + b.phase + 0.6) + 0.35 * Math.sin(time * 1.63 + b.phase * 0.7));
      g.rotation.z = b.roll * w * (Math.sin(time * 0.78 + b.phase * 1.3) + 0.3 * Math.sin(time * 1.47 + b.phase + 1.1));
    }
    /* buoys bob and tilt more */
    for (const b of this.dyn.buoys) {
      const g = b.group;
      g.position.y = b.bob * w * (Math.sin(time * 1.32 + b.phase) * 0.7 + Math.sin(time * 0.83 + b.phase * 1.8) * 0.3);
      g.rotation.x = b.tilt * w * Math.sin(time * 1.12 + b.phase * 0.9);
      g.rotation.z = b.tilt * w * Math.cos(time * 0.98 + b.phase * 1.3);
    }
    /* flags: CPU vertex wave + matching normals */
    const wind = env.wind;
    const speed = 2.2 + wind * 4.4;
    const gain = 0.72 + 0.4 * wind;
    for (const f of this.dyn.flags) {
      const base = f.base;
      const pos = f.pos;
      const nrm = f.nrm;
      for (let i = 0; i < base.length; i += 3) {
        const x = base[i];
        const y = base[i + 1];
        const u = x / f.w;
        const a = Math.pow(Math.max(u, 0), 1.15) * f.amp * gain;
        const p = time * speed - x * 3.3 + y * 0.95 + f.phase;
        const p2 = p * 1.85 + y * 1.6;
        const s1 = Math.sin(p);
        const c1 = Math.cos(p);
        const s2 = Math.sin(p2);
        const c2 = Math.cos(p2);
        pos[i + 2] = a * (s1 + 0.28 * s2);
        const dAdx = u > 0.02 ? (1.15 * Math.pow(u, 0.15) * f.amp * gain) / f.w : 0;
        const dzdx = dAdx * (s1 + 0.28 * s2) - a * 3.3 * (c1 + 0.28 * 1.85 * c2);
        const dzdy = a * (0.95 * c1 + 0.28 * 3.36 * c2);
        const nx = -dzdx;
        const ny = -dzdy;
        const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        nrm[i] = nx * il;
        nrm[i + 1] = ny * il;
        nrm[i + 2] = il;
      }
      f.geo.attributes.position.needsUpdate = true;
      f.geo.attributes.normal.needsUpdate = true;
    }
    /* foam: breathe + drift a touch */
    const nightK = clamp(env.night * 0.85, 0, 1);
    for (const f of this.dyn.foams) {
      const p = time * 0.78 + f.phase;
      const s = 1 + 0.035 * Math.sin(p) + 0.018 * Math.sin(p * 2.1 + 1.4);
      f.mesh.scale.set(f.sx * s, 1, f.sz * (1 + 0.028 * Math.sin(p + 1.2)));
      f.mat.opacity = clamp(f.base * (0.72 + 0.28 * Math.sin(p + 0.5)) * (0.85 + 0.18 * clamp(env.waveAmp, 0.4, 1.8)), 0, 1);
      f.mat.color.lerpColors(this.foamDay, this.foamNight, nightK);
      f.mesh.position.y = f.y + 0.008 * Math.sin(p * 1.3);
    }
    /* artificial lights */
    const glowRaw = env.lampGlow * (1 + 0.16 * env.rain + 0.22 * env.fogAmount);
    const gk = clamp((glowRaw - 0.06) / 0.82, 0, 1);
    for (const gl of this.dyn.glows) gl.mat.opacity = gl.base * gk;
    this.mats.lantern.emissiveIntensity = gk * 1.9;
    this.mats.glass.color.lerpColors(this.glassDay, this.glassLit, clamp((env.windowGlow - 0.04) / 0.8, 0, 1));
    this.mats.snow.opacity = clamp(env.snowCover, 0, 1) * 0.92;
  }
}

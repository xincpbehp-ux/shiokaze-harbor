/**
 * 潮風埼灯台 — Lighthouse & rocky headland.
 *
 * World layout (absolute world coords, +Z = sea / south, +X = east):
 *   tower base      (-37.0, 4.40, -2.50)   plinth top 5.06, gallery 13.24, roof 15.28, finial top ~16.1
 *   lamp / lens     (-37.0, 14.06, -2.50)  beam sweeps horizontally, tilted up 3.1°
 *   keeper's hut    (-34.80, 4.22, -6.60)  rotY 0.12, ~3.1 x 2.5, ridge ~7.8
 *   plateau top     y = 4.22, irregular ring ~ x[-42.1, -30.3], z[-8.8, +1.2]
 *   headland rocks  x[-50.2, -29.2], z[-13.6, +9.0]; connects to the quay's left end:
 *                   rock face/spur runs from the top rim down to (-30.0, -9.8) on the land
 *                   and (-29.2, -6.6) in the harbour water (overlaps the terrain corner
 *                   x[-31, -29.6], z[-10.2, -8.0] so no water gap).
 *   stone stairs    shore landing (-29.55, 1.02, -9.05)  ->  top landing (-32.35, 4.26, -4.75)
 *                   then slab path curving round the hut front to the tower door stoop
 *                   (~ -35.5, 4.4, 0.0).  14 steps, 1.9m wide, stair fence on the seaward side.
 *   entrance sign   「潮風埼灯台」 at (-28.45, 1.0, -8.90), quay corner just east of the stair foot.
 *
 * Only this module owns the headland — no water, town, boats or pier here.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment } from '../core/env';
import { LAYOUT } from '../core/config';
import { toonMat, basicMat, addOutline } from '../core/toon';
import {
  clamp,
  lerp,
  smoothstep,
  mulberry32,
  makeCanvasTexture,
  makeGlowSprite,
  JP_SERIF,
  JP_SANS,
} from '../core/utils';

/* ------------------------------------------------------------------ */
/* Layout constants                                                    */
/* ------------------------------------------------------------------ */

const T = { x: LAYOUT.lighthouse.x, y: LAYOUT.lighthouse.y, z: LAYOUT.lighthouse.z };
const TOP_Y = 4.22;
const LAMP_Y = 14.06;
const BEAM_LEN = 62;
const BEAM_FAR_R = 5.7;
const BEAM_RISE = 0.055;
const BEAM_PHASE = -0.82;

const STAIR = {
  sx: -29.55,
  sz: -9.05,
  ex: -32.35,
  ez: -4.75,
  y0: 1.02,
  y1: 4.26,
  steps: 14,
  width: 1.9,
};
const STAIR_LEN = Math.hypot(STAIR.ex - STAIR.sx, STAIR.ez - STAIR.sz);
const STAIR_UX = (STAIR.ex - STAIR.sx) / STAIR_LEN;
const STAIR_UZ = (STAIR.ez - STAIR.sz) / STAIR_LEN;
const STAIR_ROT = Math.atan2(STAIR_UX, STAIR_UZ);
/** seaward / fence side of the stair (perpendicular, +x/+z) */
const STAIR_P1X = STAIR_UZ;
const STAIR_P1Z = -STAIR_UX;
/** uphill / stone-cheek side */
const STAIR_P2X = -STAIR_UZ;
const STAIR_P2Z = STAIR_UX;

const HUT = { x: -34.8, y: TOP_Y, z: -6.6, ry: 0.12 };

/** Azimuth (0 = +z / sea, positive toward +x / east) the tower door faces. */
const DOOR_AZ = 0.55;

/** Slab path from the stair landing, round the hut front, to the tower stoop. */
const PATH_PTS: [number, number][] = [
  [-32.2, -4.7],
  [-31.85, -3.6],
  [-31.95, -2.5],
  [-32.55, -1.6],
  [-33.7, -1.25],
  [-34.6, -0.78],
  [-35.15, -0.22],
];

/** Headland centre used for radial jitter / orientation tests. */
const HEAD_C = { x: -36.2, z: -3.0 };

/** Plateau rim (clockwise from the stair entry on the east side). */
const TOP_RING: [number, number][] = [
  [-31.45, -6.05],
  [-30.75, -4.85],
  [-30.3, -3.2],
  [-30.6, -1.6],
  [-31.5, -0.3],
  [-33.2, 0.6],
  [-35.0, 1.05],
  [-37.0, 1.2],
  [-38.9, 0.8],
  [-40.4, 0.0],
  [-41.5, -1.0],
  [-42.1, -2.8],
  [-42.0, -4.5],
  [-41.0, -6.0],
  [-39.6, -7.2],
  [-37.9, -8.3],
  [-36.0, -8.9],
  [-34.3, -9.1],
  [-32.9, -8.4],
  [-31.9, -7.4],
];

/** Outer waterline ring, paired 1:1 with TOP_RING. */
const OUTER_RING: [number, number][] = [
  [-30.0, -9.8],
  [-29.2, -6.6],
  [-29.3, -4.2],
  [-29.4, -2.2],
  [-29.8, 0.0],
  [-31.2, 2.4],
  [-33.2, 4.8],
  [-35.6, 6.9],
  [-38.2, 8.3],
  [-41.0, 8.9],
  [-43.8, 8.4],
  [-46.4, 7.2],
  [-48.6, 5.4],
  [-50.0, 3.1],
  [-50.2, 0.4],
  [-49.6, -2.8],
  [-48.4, -6.4],
  [-46.2, -9.6],
  [-43.0, -12.0],
  [-38.8, -13.6],
];

/** White clifftop fence on the south rim. */
const FENCE_PTS: [number, number][] = [
  [-32.85, 0.18],
  [-33.6, 0.32],
  [-34.4, 0.45],
  [-35.2, 0.56],
  [-36.0, 0.63],
  [-36.9, 0.66],
  [-37.7, 0.55],
  [-38.5, 0.36],
  [-39.2, 0.06],
  [-39.96, -0.39],
];

/* ------------------------------------------------------------------ */
/* Palette (working-space colours)                                     */
/* ------------------------------------------------------------------ */

const C = (hex: string) => new THREE.Color(hex);
const COL = {
  snow: C('#e4ecf8'),
  rockWarm: C('#8f8475'),
  rockMid: C('#7f786b'),
  rockCool: C('#70747a'),
  rockDark: C('#5c595f'),
  rockLight: C('#a1957f'),
  rockBlue: C('#69767d'),
  grassA: C('#78905a'),
  grassB: C('#6a8450'),
  grassC: C('#879a60'),
  earth: C('#99865f'),
  earthDark: C('#7c6c54'),
  stoneA: C('#c6bfad'),
  stoneB: C('#b6af9e'),
  stoneC: C('#d2c9b5'),
  stoneDark: C('#8d8980'),
  concrete: C('#bcb9ae'),
  pineDark: C('#345c46'),
  pineMid: C('#467255'),
  pineLight: C('#5c875a'),
  woodLight: C('#b68a5c'),
  woodMid: C('#8a6241'),
  woodDark: C('#5c4031'),
  gold: C('#e2b552'),
  brass: C('#d8a84a'),
  ledWarm: C('#fff1c2'),
  glassDay: C('#8fb9c5'),
  glassNight: C('#ffe1a0'),
  winDark: C('#2f4356'),
  winWarm: C('#ffd079'),
  paperDay: C('#e8d3a6'),
  paperNight: C('#ffd27a'),
};

/* ------------------------------------------------------------------ */
/* Small geometry / colour-dusting helpers                             */
/* ------------------------------------------------------------------ */

type P3 = [number, number, number];

function triNormal(a: P3, b: P3, c: P3): P3 {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Vertex-colour batch: per-face flat colours + per-vertex snow weights. */
class TintBatch {
  pos: number[] = [];
  col: number[] = [];
  snow: number[] = [];

  addTri(a: P3, b: P3, c: P3, color: THREE.Color, snowW: number, shade = 1): void {
    const r = color.r * shade, g = color.g * shade, bl = color.b * shade;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.col.push(r, g, bl, r, g, bl, r, g, bl);
    this.snow.push(snowW, snowW, snowW);
  }

  build(): TintMesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeVertexNormals();
    return {
      geo,
      base: new Float32Array(this.col),
      snowW: new Float32Array(this.snow),
    };
  }
}

interface TintMesh {
  geo: THREE.BufferGeometry;
  base: Float32Array;
  snowW: Float32Array;
}

interface SnowMat {
  mat: THREE.MeshToonMaterial;
  base: THREE.Color;
  amount: number;
  wet: number;
}

function boxGeo(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  return xfGeo(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

/** Rotate (YXZ euler, matching object rotation order) then translate. */
function xfGeo(
  geo: THREE.BufferGeometry,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Merge geometries down to position+normal, non-indexed. */
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(ng.attributes)) {
      if (name !== 'position' && name !== 'normal') ng.deleteAttribute(name);
    }
    if (!ng.getAttribute('normal')) ng.computeVertexNormals();
    return ng;
  });
  const merged = mergeGeometries(clean, false);
  if (!merged) throw new Error('lighthouse: geometry merge failed');
  return merged;
}

/** Push a (transformed) geometry's triangles into a tint batch with per-face shading / snow. */
function pushGeo(
  batch: TintBatch,
  geo: THREE.BufferGeometry,
  color: THREE.Color,
  snowW: number,
  rng: () => number,
  varAmt = 0.05,
  topBoost = 0.1,
): void {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 3) {
    const a: P3 = [p.getX(i), p.getY(i), p.getZ(i)];
    const b: P3 = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
    const c: P3 = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
    const n = triNormal(a, b, c);
    const shade = 1 + 0.12 * n[1] + (rng() - 0.5) * 2 * varAmt;
    const sw = clamp(snowW + topBoost * smoothstep(0.1, 0.85, n[1]), 0, 1);
    batch.addTri(a, b, c, color, sw, shade);
  }
  if (g !== geo) g.dispose();
}

/** Arch-topped (rounded top) extruded shape, base at y=0, centred x, depth along +z. */
function archGeo(w: number, h: number, depth: number): THREE.BufferGeometry {
  const r = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-r, 0);
  s.lineTo(-r, h - r);
  s.absarc(0, h - r, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 7 });
  return g;
}

function distToPolyline(x: number, z: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1];
    const bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

/** Resample a polyline into evenly spaced points (keeps both ends). */
function resample(pts: [number, number][], spacing: number): [number, number][] {
  const out: [number, number][] = [];
  const seg: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    seg.push(l);
    total += l;
  }
  const n = Math.max(1, Math.round(total / spacing));
  for (let k = 0; k <= n; k++) {
    let d = (k / n) * total;
    let i = 0;
    while (i < seg.length - 1 && d > seg[i]) {
      d -= seg[i];
      i++;
    }
    const t = seg[i] > 0 ? d / seg[i] : 0;
    out.push([
      lerp(pts[i][0], pts[i + 1][0], t),
      lerp(pts[i][1], pts[i + 1][1], t),
    ]);
  }
  return out;
}

/** A box that spans between two points (used for rails / beams). */
function railGeo(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  thick: number, tall: number,
): THREE.BufferGeometry {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const horiz = Math.hypot(dx, dz);
  const L = Math.hypot(horiz, dy);
  const ry = Math.atan2(dx, dz);
  const rx = -Math.atan2(dy, horiz);
  return boxGeo(thick, tall, L + 0.05, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, rx, ry, 0);
}

const GLASS_VERT = /* glsl */ `
  varying float vT;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vT = clamp(abs(position.x) / ${BEAM_LEN.toFixed(1)}, 0.0, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GLASS_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vT;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float t = vT;
    vec3 N = normalize(vN);
    vec3 V = normalize(vV);
    // brightest when looking through the thick middle of the cone
    float core = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 1.7);
    float fade = smoothstep(0.0, 0.05, t) * pow(max(1.0 - t, 0.0), 2.3);
    float hot = exp(-t * 17.0);
    float a = fade * (0.16 + 0.52 * core) + hot * core * 0.42;
    gl_FragColor = vec4(uColor * (0.85 + 0.45 * hot), clamp(a, 0.0, 1.15) * uOpacity);
  }
`;

/* ------------------------------------------------------------------ */
/* LighthouseSystem                                                    */
/* ------------------------------------------------------------------ */

export class LighthouseSystem {
  readonly group = new THREE.Group();

  private vcMat!: THREE.MeshToonMaterial;
  private snowMats: SnowMat[] = [];
  private tinted: TintMesh[] = [];
  private lastSnow = -1;
  private lastWet = -1;
  private tmpColor = new THREE.Color();

  private heightAt: (x: number, z: number) => number = () => 0;

  // dynamic materials / objects
  private beamGroup = new THREE.Group();
  private beamMat!: THREE.ShaderMaterial;
  private beamAngle = BEAM_PHASE;
  private lampLight!: THREE.PointLight;
  private lensMat!: THREE.MeshBasicMaterial;
  private glassMat!: THREE.MeshBasicMaterial;
  private towerWinMat!: THREE.MeshBasicMaterial;
  private hutWinMat!: THREE.MeshBasicMaterial;
  private paperMat!: THREE.MeshBasicMaterial;
  private coreGlow!: THREE.Sprite;
  private haloGlow!: THREE.Sprite;
  private windowGlows: { s: THREE.Sprite; base: number; lamp: boolean; phase: number }[] = [];
  private vane: THREE.Group | null = null;
  private foamRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; r: number; ph: number }[] = [];

  constructor() {
    this.group.name = 'lighthouse';
    this.vcMat = toonMat('#ffffff', { vertexColors: true, flatShading: true });

    this.buildHeadland();
    this.buildRocks();
    this.buildTetrapods();
    this.buildStairsAndPath();
    this.buildFence();
    this.buildSign();
    this.buildTower();
    this.buildHut();
    this.buildFlora();
    this.buildAtmosphere();
  }

  /* ---------------- shared material helpers ---------------- */

  private snowMat(color: string, amount = 0.6, wet = 1, flat = false): THREE.MeshToonMaterial {
    const mat = toonMat(color, { flatShading: flat });
    this.snowMats.push({ mat, base: new THREE.Color(color), amount, wet });
    return mat;
  }

  private addTinted(
    batch: TintBatch,
    name: string,
    outline: number,
    cast: boolean,
    receive: boolean,
  ): THREE.Mesh {
    const tm = batch.build();
    return this.addTintMesh(tm, name, outline, cast, receive);
  }

  private addTintMesh(
    tm: TintMesh,
    name: string,
    outline: number,
    cast: boolean,
    receive: boolean,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(tm.geo, this.vcMat);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (outline > 0) addOutline(mesh, outline);
    this.group.add(mesh);
    this.tinted.push(tm);
    return mesh;
  }

  /* ================================================================ */
  /* 1. Headland mass: faceted cliff skirt + grassy plateau cap        */
  /* ================================================================ */

  private buildHeadland(): void {
    const rng = mulberry32(0x51a7c0de);
    const N = TOP_RING.length;
    const batch = new TintBatch();

    // ----- rings from the plateau rim down to the waterline -----
    const levels = [0, 0.28, 0.56, 0.82, 1];
    const levelY = [TOP_Y, 2.6, 0.95, -0.2, -1.25];
    const rings: P3[][] = [];

    for (let l = 0; l < levels.length; l++) {
      const ring: P3[] = [];
      for (let i = 0; i < N; i++) {
        const tx = TOP_RING[i][0], tz = TOP_RING[i][1];
        const ox = OUTER_RING[i][0], oz = OUTER_RING[i][1];
        if (l === 0) {
          ring.push([tx, TOP_Y, tz]);
          continue;
        }
        if (l === levels.length - 1) {
          ring.push([ox, levelY[l], oz]);
          continue;
        }
        const f = levels[l];
        let x = lerp(tx, ox, f);
        let z = lerp(tz, oz, f);
        const dx = ox - tx, dz = oz - tz;
        const len = Math.hypot(dx, dz) || 1;
        const jit = (i === 0 ? 0.1 : 1) * (rng() - 0.5) * 1.05;
        x += (-dz / len) * jit;
        z += (dx / len) * jit;
        const y = levelY[l] + (rng() - 0.5) * (l === 3 ? 0.3 : 0.55);
        ring.push([x, y, z]);
      }
      rings.push(ring);
    }

    // Hand-tuned rock flank under the stone stair (sector 0) so it never pokes through steps.
    rings[1][0] = [-31.15, 2.25, -6.8];
    rings[2][0] = [-30.6, 1.35, -7.7];
    rings[3][0] = [-30.3, 0.45, -8.6];

    const ref: P3 = [HEAD_C.x, 3.0, HEAD_C.z];
    const pickSkirtTone = (lvl: number): THREE.Color => {
      const r = rng();
      if (lvl >= 2) {
        if (r < 0.28) return COL.rockCool;
        if (r < 0.52) return COL.rockBlue;
        if (r < 0.72) return COL.rockDark;
        if (r < 0.88) return COL.rockMid;
        return COL.rockWarm;
      }
      if (r < 0.3) return COL.rockWarm;
      if (r < 0.52) return COL.rockMid;
      if (r < 0.7) return COL.rockLight;
      if (r < 0.86) return COL.rockCool;
      return COL.rockBlue;
    };

    for (let l = 0; l < levels.length - 1; l++) {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const a = rings[l][i], b = rings[l][j], c = rings[l + 1][j], d = rings[l + 1][i];
        const tris: [P3, P3, P3][] = [
          [a, b, c],
          [a, c, d],
        ];
        for (const tri of tris) {
          let [p, q, r] = tri;
          let n = triNormal(p, q, r);
          const cxp = (p[0] + q[0] + r[0]) / 3;
          const cyp = (p[1] + q[1] + r[1]) / 3;
          const czp = (p[2] + q[2] + r[2]) / 3;
          if (n[0] * (cxp - ref[0]) + n[1] * (cyp - ref[1]) + n[2] * (czp - ref[2]) < 0) {
            const t = q;
            q = r;
            r = t;
            n = [-n[0], -n[1], -n[2]];
          }
          const tone = pickSkirtTone(l);
          const shade = 0.86 + 0.24 * rng() + 0.16 * Math.max(0, n[1]);
          const sw = clamp(
            smoothstep(0.15, 0.85, n[1]) * (0.55 + 0.35 * (1 - l / 3)) + 0.08,
            0,
            1,
          );
          batch.addTri(p, q, r, tone, sw, shade);
        }
      }
    }

    // ----- grassy / earthy top cap (2-ring fan so the plateau can facet) -----
    const mid: P3[] = [];
    for (let i = 0; i < N; i++) {
      const tx = TOP_RING[i][0], tz = TOP_RING[i][1];
      const mx = lerp(tx, HEAD_C.x, 0.46) + (rng() - 0.5) * 0.32;
      const mz = lerp(tz, HEAD_C.z, 0.46) + (rng() - 0.5) * 0.32;
      mid.push([mx, TOP_Y + 0.015 + (rng() - 0.5) * 0.035, mz]);
    }
    const capC: P3 = [HEAD_C.x, TOP_Y + 0.03, HEAD_C.z];
    const pickCapTone = (): THREE.Color => {
      const r = rng();
      if (r < 0.32) return COL.grassA;
      if (r < 0.55) return COL.grassB;
      if (r < 0.76) return COL.grassC;
      if (r < 0.9) return COL.earth;
      return COL.earthDark;
    };
    const addUpTri = (a: P3, b: P3, c: P3, tone: THREE.Color): void => {
      let n = triNormal(a, b, c);
      let bb = b, cc = c;
      if (n[1] < 0) {
        bb = c;
        cc = b;
        n = [-n[0], -n[1], -n[2]];
      }
      const shade = 0.92 + 0.16 * rng();
      batch.addTri(a, bb, cc, tone, 0.86 + 0.12 * rng(), shade);
    };
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const ti: P3 = [TOP_RING[i][0], TOP_Y, TOP_RING[i][1]];
      const tj: P3 = [TOP_RING[j][0], TOP_Y, TOP_RING[j][1]];
      addUpTri(capC, mid[i], mid[j], pickCapTone());
      addUpTri(mid[i], ti, tj, pickCapTone());
      addUpTri(mid[i], tj, mid[j], pickCapTone());
    }

    const tm = batch.build();
    // Ray probe for placing rocks / tetrapods on the actual cliff surface.
    const probe = new THREE.Mesh(tm.geo, new THREE.MeshBasicMaterial());
    probe.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const origin = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    this.heightAt = (x: number, z: number): number => {
      origin.set(x, 30, z);
      ray.set(origin, down);
      const hits = ray.intersectObject(probe, false);
      return hits.length ? hits[0].point.y : -0.4;
    };

    this.addTintMesh(tm, 'headland', 0.06, true, true);
  }

  /* ================================================================ */
  /* 2. Boulders + small stones (merged, ink outlined)                 */
  /* ================================================================ */

  private addBoulder(
    batch: TintBatch,
    rng: () => number,
    x: number, y: number, z: number,
    sx: number, sy: number, sz: number,
    tone: THREE.Color,
    rotY: number,
    detail = 1,
    snowBase = 0.62,
  ): void {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    // lumpy radial jitter — identical for coincident vertices so the hull stays watertight
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const h = Math.sin(px * 12.9898 + py * 78.233 + pz * 37.719) * 43758.5453;
      const f = h - Math.floor(h);
      const s = 0.74 + 0.44 * f;
      pos.setXYZ(i, px * s, py * s, pz * s);
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
      new THREE.Vector3(sx * 0.5, sy * 0.5, sz * 0.5),
    );
    geo.applyMatrix4(m);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) {
      const a: P3 = [p.getX(i), p.getY(i), p.getZ(i)];
      const b: P3 = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
      const c: P3 = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
      const n = triNormal(a, b, c);
      const shade = 0.84 + 0.22 * Math.max(0, n[1]) + (rng() - 0.5) * 0.16;
      const sw = clamp(snowBase * smoothstep(0.2, 0.85, n[1]) + 0.04, 0, 1);
      batch.addTri(a, b, c, tone, sw, shade);
    }
    geo.dispose();
  }

  private buildRocks(): void {
    const rng = mulberry32(0xb01d3e);
    const batch = new TintBatch();
    const tones = [
      COL.rockWarm, COL.rockCool, COL.rockMid, COL.rockLight, COL.rockBlue, COL.rockDark,
    ];
    // [x, z, sx, sy, sz, tone, explicitY?]
    const boulders: [number, number, number, number, number, number, number?][] = [
      // slope boulders ringing the headland (y auto from the cliff surface)
      [-33.4, 4.7, 2.3, 1.9, 2.5, 0],
      [-35.9, 6.2, 2.9, 2.5, 2.7, 2],
      [-38.4, 7.0, 2.4, 1.9, 2.2, 1],
      [-41.0, 7.6, 2.8, 2.3, 2.6, 3],
      [-43.8, 7.6, 2.4, 2.0, 2.2, 0],
      [-46.4, 6.5, 2.9, 2.4, 2.5, 2],
      [-48.4, 4.4, 2.5, 2.2, 2.4, 1],
      [-49.1, 1.8, 2.5, 2.2, 2.3, 4],
      [-48.8, -1.2, 2.9, 2.5, 2.7, 0],
      [-47.5, -4.6, 2.5, 2.0, 2.3, 2],
      [-45.2, -7.8, 2.9, 2.3, 2.5, 1],
      [-42.4, -10.0, 2.7, 2.1, 2.5, 3],
      [-38.8, -11.4, 2.6, 2.2, 2.3, 0],
      [-35.8, -11.0, 2.5, 1.9, 2.3, 2],
      [-33.2, -9.9, 2.5, 2.1, 2.4, 1],
      [-30.8, -3.2, 1.9, 1.9, 2.0, 1],
      [-30.6, 0.2, 1.8, 1.6, 1.8, 2],
      [-31.5, 2.7, 1.9, 1.6, 1.9, 0],
      // low waterline rocks on the seaward side
      [-36.2, 8.7, 2.4, 1.7, 1.9, 5, 0.5],
      [-39.6, 9.2, 2.2, 1.5, 1.8, 2, 0.45],
      [-43.0, 9.0, 2.6, 1.7, 2.0, 3, 0.5],
      [-46.6, 7.8, 2.1, 1.4, 1.8, 4, 0.45],
      [-31.8, 4.4, 1.7, 1.3, 1.6, 2, 0.55],
      [-33.6, 6.6, 2.0, 1.5, 1.8, 5, 0.5],
      [-49.3, 4.6, 2.0, 1.6, 1.9, 2, 0.55],
      [-45.6, -9.6, 2.0, 1.5, 1.8, 3, 0.5],
      [-41.6, -12.2, 2.2, 1.5, 1.8, 2, 0.45],
    ];
    for (const [bx, bz, sx, sy, sz, ti, ey] of boulders) {
      const y = ey !== undefined ? ey : this.heightAt(bx, bz) + sy * 0.18;
      this.addBoulder(batch, rng, bx, y, bz, sx, sy, sz, tones[ti], rng() * 6.28, 1, 0.62);
    }

    // small stones around the plateau rim / path / slopes
    const smallTones = [COL.rockWarm, COL.rockCool, COL.rockLight, COL.rockBlue, COL.stoneA];
    let placed = 0;
    let guard = 0;
    while (placed < 26 && guard++ < 200) {
      const i = Math.floor(rng() * TOP_RING.length);
      const f = 0.25 + 0.62 * rng(); // along the radial from rim toward centre (plateau-ish)
      const x = lerp(TOP_RING[i][0], HEAD_C.x, f) + (rng() - 0.5) * 0.8;
      const z = lerp(TOP_RING[i][1], HEAD_C.z, f) + (rng() - 0.5) * 0.8;
      if (Math.hypot(x - T.x, z - T.z) < 2.9) continue;
      if (Math.hypot(x - HUT.x, z - HUT.z) < 2.2) continue;
      if (distToPolyline(x, z, PATH_PTS) < 0.8) continue;
      const y = this.heightAt(x, z);
      if (y < 4.0) continue;
      const s = 0.35 + rng() * 0.45;
      this.addBoulder(batch, rng, x, y + s * 0.16, z, s * 1.25, s * 0.8, s, smallTones[Math.floor(rng() * smallTones.length)], rng() * 6, 0, 0.7);
      placed++;
    }
    // a handful of stones on the cliff slopes / waterline
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(rng() * TOP_RING.length);
      const f = 0.35 + 0.62 * rng();
      const x = lerp(TOP_RING[i][0], OUTER_RING[i][0], f) + (rng() - 0.5) * 0.8;
      const z = lerp(TOP_RING[i][1], OUTER_RING[i][1], f) + (rng() - 0.5) * 0.8;
      if (Math.hypot(x - (-30.4), z - (-6.6)) < 1.8) continue; // keep the stair flank clear
      const y = Math.max(this.heightAt(x, z), -0.2);
      const s = 0.45 + rng() * 0.55;
      this.addBoulder(batch, rng, x, y + s * 0.1, z, s * 1.2, s * 0.85, s, smallTones[Math.floor(rng() * smallTones.length)], rng() * 6, 1, 0.55);
    }

    this.addTinted(batch, 'rocks', 0.072, true, true);
  }

  /* ================================================================ */
  /* 3. Tetrapods on the waterline                                     */
  /* ================================================================ */

  private static tetrapodGeometry(): THREE.BufferGeometry {
    const dirs = [
      new THREE.Vector3(1, 1, 1),
      new THREE.Vector3(1, -1, -1),
      new THREE.Vector3(-1, 1, -1),
      new THREE.Vector3(-1, -1, 1),
    ].map((v) => v.normalize());
    const parts: THREE.BufferGeometry[] = [];
    for (const d of dirs) {
      const leg = new THREE.CylinderGeometry(0.56, 0.26, 1.9, 7, 1, false);
      leg.translate(0, 0.95, 0);
      leg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
      parts.push(leg);
    }
    parts.push(new THREE.IcosahedronGeometry(0.62, 1));
    return mergeGeos(parts);
  }

  private buildTetrapods(): void {
    const rng = mulberry32(0x7e7a9);
    const base = LighthouseSystem.tetrapodGeometry();
    const parts: THREE.BufferGeometry[] = [];
    const spots: [number, number, number, number][] = [
      // x, z, scale, yaw
      [-33.3, 6.2, 0.86, 0.4],
      [-36.7, 8.3, 0.92, 1.7],
      [-40.5, 8.9, 0.88, 2.6],
      [-44.3, 8.3, 0.95, 0.9],
      [-47.3, 6.0, 0.86, 3.4],
      [-48.9, 1.6, 0.9, 2.1],
      [-47.2, -4.8, 0.88, 0.2],
      [-43.9, -10.0, 0.94, 1.3],
      [-39.8, -11.9, 0.88, 2.9],
    ];
    for (const [x, z, sc, yaw] of spots) {
      const g = base.clone();
      const tiltX = (rng() - 0.5) * 0.24;
      const tiltZ = (rng() - 0.5) * 0.24;
      const y = Math.max(0.6, this.heightAt(x, z) + 0.12);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, yaw, tiltZ, 'YXZ')),
        new THREE.Vector3(sc, sc, sc),
      );
      g.applyMatrix4(m);
      parts.push(g);
    }
    base.dispose();
    const mat = this.snowMat('#bdbab0', 0.45, 0.8, true);
    const mesh = new THREE.Mesh(mergeGeos(parts), mat);
    mesh.name = 'tetrapods';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addOutline(mesh, 0.065);
    this.group.add(mesh);
  }

  /* ================================================================ */
  /* 4. Stone stairs, landing, slab path, stoop, cheek walls           */
  /* ================================================================ */

  private buildStairsAndPath(): void {
    const rng = mulberry32(0x57a1e5);
    const batch = new TintBatch();
    const stepTones = [COL.stoneA, COL.stoneB, COL.stoneC];
    const rise = (STAIR.y1 - STAIR.y0) / STAIR.steps;
    const run = STAIR_LEN / STAIR.steps;

    // ---- steps ----
    for (let i = 0; i < STAIR.steps; i++) {
      const t = (i + 0.5) / STAIR.steps;
      const cx = lerp(STAIR.sx, STAIR.ex, t);
      const cz = lerp(STAIR.sz, STAIR.ez, t);
      const topY = STAIR.y0 + (i + 1) * rise;
      const g = boxGeo(STAIR.width + 0.04, 0.64, run + 0.075, cx, topY - 0.32, cz, 0, STAIR_ROT, 0);
      pushGeo(batch, g, stepTones[i % 3], 0.6, rng, 0.04, 0.12);
    }

    // ---- stringer wedge under the steps so nothing floats ----
    {
      const cx = (STAIR.sx + STAIR.ex) / 2;
      const cz = (STAIR.sz + STAIR.ez) / 2;
      const midY = (STAIR.y0 + STAIR.y1) / 2;
      const slope = Math.atan2(STAIR.y1 - STAIR.y0, STAIR_LEN);
      const g = boxGeo(STAIR.width - 0.04, 0.9, STAIR_LEN + 0.24, cx, midY - 0.55, cz, -slope, STAIR_ROT, 0);
      pushGeo(batch, g, COL.stoneDark, 0.35, rng, 0.03, 0.08);
    }

    // ---- top landing ----
    {
      const lx = STAIR.ex + STAIR_UX * 0.36;
      const lz = STAIR.ez + STAIR_UZ * 0.36;
      const g = boxGeo(1.96, 0.18, 0.92, lx, STAIR.y1 - 0.09, lz, 0, STAIR_ROT, 0);
      pushGeo(batch, g, COL.stoneA, 0.62, rng, 0.04, 0.16);
    }

    // ---- stone cheek wall on the uphill side of the stair ----
    for (let i = 0; i < STAIR.steps; i++) {
      const t = (i + 0.5) / STAIR.steps;
      const topY = STAIR.y0 + (i + 1) * rise;
      const cx = lerp(STAIR.sx, STAIR.ex, t) + STAIR_P2X * 1.0;
      const cz = lerp(STAIR.sz, STAIR.ez, t) + STAIR_P2Z * 1.0;
      const g = boxGeo(0.28, 1.0, run + 0.1, cx, topY + 0.2 - 0.5, cz, 0, STAIR_ROT, 0);
      pushGeo(batch, g, i % 2 ? COL.stoneB : COL.stoneDark, 0.55, rng, 0.045, 0.16);
    }
    // newel blocks at the foot of the stair
    for (const sgn of [1, -1]) {
      const nx = STAIR.sx - STAIR_UX * 0.16 + STAIR_P1X * 1.05 * sgn;
      const nz = STAIR.sz - STAIR_UZ * 0.16 + STAIR_P1Z * 1.05 * sgn;
      const g = boxGeo(0.36, 1.0, 0.36, nx, 1.06, nz, 0, STAIR_ROT, 0);
      pushGeo(batch, g, COL.stoneB, 0.6, rng, 0.04, 0.2);
    }

    // ---- slab path round the hut to the door ----
    const sampled = resample(PATH_PTS, 0.6);
    for (let k = 0; k < sampled.length - 1; k++) {
      const [ax, az] = sampled[k];
      const [bx, bz] = sampled[k + 1];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const yaw = Math.atan2(bx - ax, bz - az) + (rng() - 0.5) * 0.22;
      const w = 0.92 + rng() * 0.14;
      const len = Math.hypot(bx - ax, bz - az) + 0.1;
      const g = boxGeo(w, 0.07, len, mx + (rng() - 0.5) * 0.08, TOP_Y + 0.075, mz + (rng() - 0.5) * 0.08, 0, yaw, 0);
      pushGeo(batch, g, stepTones[(k + 1) % 3], 0.72, rng, 0.035, 0.3);
    }

    // ---- stoop in front of the tower door (two stone steps) ----
    const az = DOOR_AZ;
    const dirX = Math.sin(az), dirZ = Math.cos(az);
    {
      const g1 = boxGeo(1.9, 0.42, 0.56, T.x + dirX * 3.3, 4.28, T.z + dirZ * 3.3, 0, az, 0);
      pushGeo(batch, g1, COL.stoneB, 0.62, rng, 0.035, 0.2);
      const g2 = boxGeo(1.9, 0.4, 0.56, T.x + dirX * 2.84, 4.56, T.z + dirZ * 2.84, 0, az, 0);
      pushGeo(batch, g2, COL.stoneA, 0.62, rng, 0.035, 0.2);
    }

    // ---- low kerb stones along the south rim (retaining wall feel) ----
    for (let k = 0; k < 7; k++) {
      const i = 5 + k * 0.55;
      const i0 = Math.floor(i), fr = i - i0;
      const i1 = (i0 + 1) % TOP_RING.length;
      const ex = lerp(TOP_RING[i0][0], TOP_RING[i1][0], fr);
      const ez = lerp(TOP_RING[i0][1], TOP_RING[i1][1], fr);
      const kx = lerp(ex, HEAD_C.x, 0.115);
      const kz = lerp(ez, HEAD_C.z, 0.115);
      const g = boxGeo(0.86 + rng() * 0.3, 0.34, 0.4, kx, TOP_Y + 0.11, kz, 0, rng() * 0.3 - 0.15, 0);
      pushGeo(batch, g, k % 2 ? COL.stoneDark : COL.stoneB, 0.6, rng, 0.05, 0.25);
    }

    const mesh = this.addTinted(batch, 'stonework', 0.056, true, true);
    mesh.receiveShadow = true;
  }

  /* ================================================================ */
  /* 5. White wooden fences (clifftop + stair)                         */
  /* ================================================================ */

  private buildFence(): void {
    const geos: THREE.BufferGeometry[] = [];
    const rng = mulberry32(0xfe9ce);

    // ---- stair fence on the seaward side ----
    const postIdx = [0, 2, 4, 6, 8, 10, 12];
    const rise = (STAIR.y1 - STAIR.y0) / STAIR.steps;
    const run = STAIR_LEN / STAIR.steps;
    const posts: [number, number, number][] = [];
    for (const i of postIdx) {
      const t = (i + 0.5) / STAIR.steps;
      const x = lerp(STAIR.sx, STAIR.ex, t) + STAIR_P1X * 1.07;
      const z = lerp(STAIR.sz, STAIR.ez, t) + STAIR_P1Z * 1.07;
      const yb = STAIR.y0 + (i + 1) * rise;
      posts.push([x, yb, z]);
      geos.push(boxGeo(0.09, 1.36, 0.09, x, yb + 0.24, z, 0, STAIR_ROT, 0));
      geos.push(boxGeo(0.15, 0.05, 0.15, x, yb + 0.94, z, 0, STAIR_ROT, 0));
    }
    for (let k = 0; k < posts.length - 1; k++) {
      const [ax, ay, az] = posts[k];
      const [bx, by, bz] = posts[k + 1];
      for (const h of [0.38, 0.76]) {
        geos.push(railGeo(ax, ay + h, az, bx, by + h, bz, 0.055, 0.08));
      }
    }

    // ---- clifftop fence along the south rim ----
    const fp = resample(FENCE_PTS, 1.02);
    for (let k = 0; k < fp.length; k++) {
      const [x, z] = fp[k];
      geos.push(boxGeo(0.09, 1.16, 0.09, x, TOP_Y + 0.38, z, 0, rng() * 0.2 - 0.1, 0));
      geos.push(boxGeo(0.15, 0.055, 0.15, x, TOP_Y + 0.98, z, 0, 0, 0));
      if (k < fp.length - 1) {
        const [bx, bz] = fp[k + 1];
        for (const h of [0.44, 0.8]) {
          geos.push(railGeo(x, TOP_Y + h, z, bx, TOP_Y + h, bz, 0.055, 0.08));
        }
      }
    }

    const mat = this.snowMat('#f3eee1', 0.55, 0.5);
    const mesh = new THREE.Mesh(mergeGeos(geos), mat);
    mesh.name = 'fences';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /* ================================================================ */
  /* 6. Entrance sign 「潮風埼灯台」 at the quay corner                  */
  /* ================================================================ */

  private buildSign(): void {
    const g = new THREE.Group();
    g.name = 'sign';
    g.position.set(-27.9, 1.0, -8.8);
    g.rotation.y = 0.14;
    this.group.add(g);

    const tex = makeCanvasTexture(
      512,
      256,
      (ctx, w, h) => {
        // aged cream board
        ctx.fillStyle = '#efe0c0';
        ctx.fillRect(0, 0, w, h);
        // faint wood grain streaks
        ctx.globalAlpha = 0.1;
        ctx.strokeStyle = '#8a6a4a';
        ctx.lineWidth = 3;
        for (let k = 0; k < 9; k++) {
          ctx.beginPath();
          ctx.moveTo(0, 22 + k * 26 + Math.sin(k * 1.7) * 6);
          ctx.bezierCurveTo(w * 0.3, 14 + k * 27, w * 0.65, 32 + k * 25, w, 20 + k * 26);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // ink border + vermilion inner rule
        ctx.strokeStyle = '#3b2a24';
        ctx.lineWidth = 14;
        ctx.strokeRect(11, 11, w - 22, h - 22);
        ctx.strokeStyle = '#c5452f';
        ctx.lineWidth = 4;
        ctx.strokeRect(30, 30, w - 60, h - 60);
        // red title
        ctx.fillStyle = '#c43e2b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `bold 88px ${JP_SERIF}`;
        ctx.fillText('潮風埼灯台', w / 2 - 8, h * 0.43);
        // small roman subtitle
        ctx.fillStyle = '#3b2a24';
        ctx.font = `600 22px ${JP_SANS}`;
        ctx.fillText('SHIOKAZE-SAKI  LIGHTHOUSE', w / 2 - 8, h * 0.79);
        // red seal
        ctx.fillStyle = '#c43e2b';
        ctx.fillRect(w - 92, 54, 46, 46);
        ctx.fillStyle = '#efe0c0';
        ctx.font = `bold 30px ${JP_SERIF}`;
        ctx.fillText('灯', w - 69, 79);
      },
      { colorSpace: THREE.SRGBColorSpace },
    );

    const woodMat = this.snowMat('#7a583b', 0.45, 1, true);
    const board = new THREE.Mesh(boxGeo(1.92, 0.9, 0.085, 0, 1.0, 0), woodMat);
    board.castShadow = true;
    board.receiveShadow = true;
    g.add(board);

    const faceMat = toonMat('#ffffff', { map: tex });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.82, 0.82), faceMat);
    face.position.set(0, 1.0, 0.046);
    face.receiveShadow = false;
    g.add(face);

    // back face (plain board) is the box; posts + little roof cap
    const parts: THREE.BufferGeometry[] = [];
    for (const sx of [-0.66, 0.66]) {
      parts.push(boxGeo(0.11, 1.72, 0.11, sx, 0.86, -0.07, 0, 0, 0));
    }
    parts.push(boxGeo(1.7, 0.085, 0.2, 0, 1.56, -0.07, 0, 0, 0));
    parts.push(boxGeo(0.16, 0.16, 0.24, -0.8, 1.63, -0.07, 0, 0, 0));
    parts.push(boxGeo(0.16, 0.16, 0.24, 0.8, 1.63, -0.07, 0, 0, 0));
    const post = new THREE.Mesh(mergeGeos(parts), woodMat);
    post.castShadow = true;
    post.receiveShadow = true;
    addOutline(post, 0.05);
    g.add(post);

    // little stone footings
    const footMat = this.snowMat('#a8a294', 0.65, 1, true);
    const foot = new THREE.Mesh(
      mergeGeos([
        boxGeo(0.34, 0.18, 0.34, -0.66, 0.07, -0.07),
        boxGeo(0.34, 0.18, 0.34, 0.66, 0.07, -0.07),
      ]),
      footMat,
    );
    foot.receiveShadow = true;
    addOutline(foot, 0.05);
    g.add(foot);
  }

  /* ================================================================ */
  /* 7. Lighthouse tower                                               */
  /* ================================================================ */

  private buildTower(): void {
    const tower = new THREE.Group();
    tower.name = 'tower';
    tower.position.set(T.x, 0, T.z);
    this.group.add(tower);

    const stoneMat = this.snowMat('#b6ae9e', 0.62, 1, true);
    const whiteMat = this.snowMat('#f1eadc', 0.16, 0.6, true);
    const redMat = toonMat('#dd4f38', { flatShading: true });
    const metalMat = toonMat('#34303e');
    const roofMat = this.snowMat('#bf432d', 0.72, 1, true);
    const goldMat = toonMat('#e9b84d');

    const bodyR = (y: number) => lerp(1.8, 1.3, (y - 5.04) / 8.2);

    // ---------- stone plinth (two octagonal-ish steps) ----------
    const plinth = new THREE.Mesh(
      mergeGeos([
        new THREE.CylinderGeometry(2.36, 2.5, 0.6, 12, 1, false).translate(0, 4.32, 0),
        new THREE.CylinderGeometry(1.98, 2.1, 0.46, 12, 1, false).translate(0, 4.83, 0),
      ]),
      stoneMat,
    );
    plinth.name = 'tower-plinth';
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    addOutline(plinth, 0.085);
    tower.add(plinth);

    // ---------- striped tapered body ----------
    const whiteGeos: THREE.BufferGeometry[] = [];
    const redGeos: THREE.BufferGeometry[] = [];
    const sections: [number, number, 0 | 1][] = [
      [5.04, 6.96, 0],
      [6.96, 7.92, 1],
      [7.92, 9.58, 0],
      [9.58, 10.54, 1],
      [10.54, 12.22, 0],
      [12.22, 13.06, 1],
    ];
    for (const [y0, y1, band] of sections) {
      const h = y1 - y0;
      const rb = bodyR(y0) + (band ? 0.06 : 0);
      const rt = bodyR(y1) + (band ? 0.06 : 0);
      const g = new THREE.CylinderGeometry(rt, rb, h, 8, 1, band === 0);
      (band ? redGeos : whiteGeos).push(g.translate(0, (y0 + y1) / 2, 0));
    }
    // gallery corbel (white flare under the deck)
    whiteGeos.push(new THREE.CylinderGeometry(2.08, 1.34, 0.3, 16, 1, false).translate(0, 13.09, 0));

    const whiteMesh = new THREE.Mesh(mergeGeos(whiteGeos), whiteMat);
    whiteMesh.name = 'tower-body-white';
    whiteMesh.castShadow = true;
    whiteMesh.receiveShadow = true;
    addOutline(whiteMesh, 0.085);
    tower.add(whiteMesh);

    const redMesh = new THREE.Mesh(mergeGeos(redGeos), redMat);
    redMesh.name = 'tower-bands';
    redMesh.castShadow = true;
    redMesh.receiveShadow = true;
    addOutline(redMesh, 0.085);
    tower.add(redMesh);

    // ---------- gallery deck + railing + lantern base + mullions + finial ----------
    const metalGeos: THREE.BufferGeometry[] = [];
    const railWhiteGeos: THREE.BufferGeometry[] = [];

    // deck slab
    metalGeos.push(new THREE.CylinderGeometry(2.12, 2.12, 0.14, 16, 1, false).translate(0, 13.31, 0));
    // thin white fascia under deck edge
    railWhiteGeos.push(new THREE.TorusGeometry(2.13, 0.045, 5, 28).rotateX(Math.PI / 2).translate(0, 13.25, 0));

    // railing: 16 posts + 16 in-between balusters
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const px = Math.sin(a) * 2.0, pz = Math.cos(a) * 2.0;
      railWhiteGeos.push(boxGeo(0.065, 0.72, 0.065, px, 13.74, pz, 0, a, 0));
    }
    for (let k = 0; k < 16; k++) {
      const a = ((k + 0.5) / 16) * Math.PI * 2;
      const px = Math.sin(a) * 2.0, pz = Math.cos(a) * 2.0;
      railWhiteGeos.push(boxGeo(0.036, 0.6, 0.036, px, 13.7, pz, 0, a, 0));
    }
    // hand rails
    metalGeos.push(new THREE.TorusGeometry(2.0, 0.048, 6, 32).rotateX(Math.PI / 2).translate(0, 14.09, 0));
    railWhiteGeos.push(new THREE.TorusGeometry(2.0, 0.032, 5, 28).rotateX(Math.PI / 2).translate(0, 13.44, 0));

    // lantern room base ring
    metalGeos.push(new THREE.CylinderGeometry(1.16, 1.1, 0.16, 10, 1, false).translate(0, 13.46, 0));
    // mullions
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      metalGeos.push(boxGeo(0.075, 0.98, 0.075, Math.sin(a) * 1.0, 14.06, Math.cos(a) * 1.0, 0, a, 0));
    }
    // top + mid rings
    metalGeos.push(new THREE.TorusGeometry(1.02, 0.055, 5, 24).rotateX(Math.PI / 2).translate(0, 14.54, 0));
    metalGeos.push(new THREE.TorusGeometry(1.0, 0.03, 5, 24).rotateX(Math.PI / 2).translate(0, 14.05, 0));
    // lens pedestal
    metalGeos.push(new THREE.CylinderGeometry(0.3, 0.42, 0.22, 8, 1, false).translate(0, 13.68, 0));
    // finial rod + collars
    metalGeos.push(new THREE.CylinderGeometry(0.04, 0.065, 0.66, 6, 1, false).translate(0, 15.52, 0));
    metalGeos.push(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 8, 1, false).translate(0, 15.95, 0));

    const metalMesh = new THREE.Mesh(mergeGeos(metalGeos), metalMat);
    metalMesh.name = 'tower-metal';
    metalMesh.castShadow = true;
    metalMesh.receiveShadow = true;
    tower.add(metalMesh);

    const railMesh = new THREE.Mesh(mergeGeos(railWhiteGeos), metalMat.clone());
    (railMesh.material as THREE.MeshToonMaterial).color.set('#f6f1e4');
    railMesh.name = 'tower-railing';
    railMesh.castShadow = false;
    railMesh.receiveShadow = false;
    tower.add(railMesh);

    // ---------- lantern room glass ----------
    this.glassMat = basicMat('#8fb9c5', {
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.965, 0.965, 0.96, 10, 1, true), this.glassMat);
    glass.position.y = 14.06;
    glass.renderOrder = 4;
    glass.name = 'lantern-glass';
    tower.add(glass);

    // ---------- lens (opaque warm core + brass rings) ----------
    this.lensMat = basicMat('#fff1c2', { intensity: 0.9 });
    const lensGeos: THREE.BufferGeometry[] = [
      new THREE.IcosahedronGeometry(0.4, 2).translate(0, LAMP_Y, 0),
      new THREE.TorusGeometry(0.45, 0.035, 6, 20).rotateX(Math.PI / 2).translate(0, LAMP_Y - 0.17, 0),
      new THREE.TorusGeometry(0.45, 0.035, 6, 20).rotateX(Math.PI / 2).translate(0, LAMP_Y + 0.17, 0),
    ];
    const lens = new THREE.Mesh(mergeGeos(lensGeos), this.lensMat);
    lens.name = 'lens';
    lens.renderOrder = 1;
    tower.add(lens);

    // ---------- roof (flared octagonal cone + eave brim) ----------
    const roofGeos: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.28, 1.34, 0.68, 8, 1, false).translate(0, 14.94, 0),
      new THREE.CylinderGeometry(1.5, 1.26, 0.13, 8, 1, false).translate(0, 14.57, 0),
    ];
    const roof = new THREE.Mesh(mergeGeos(roofGeos), roofMat);
    roof.name = 'tower-roof';
    roof.castShadow = true;
    roof.receiveShadow = true;
    addOutline(roof, 0.085);
    tower.add(roof);

    // roof ribs (8 thin darker ridges) — cheap detail on the cone
    {
      const ribs: THREE.BufferGeometry[] = [];
      const ribMat = toonMat('#8f3325', { flatShading: true });
      for (let k = 0; k < 8; k++) {
        const a = ((k + 0.5) / 8) * Math.PI * 2;
        // rib from near eave (r 1.25, y 14.66) to apex (r 0.42, y 15.22)
        const r0 = 1.26, y0 = 14.64, r1 = 0.36, y1 = 15.22;
        const p0x = Math.sin(a) * r0, p0z = Math.cos(a) * r0;
        const p1x = Math.sin(a) * r1, p1z = Math.cos(a) * r1;
        ribs.push(railGeo(p0x, y0, p0z, p1x, y1, p1z, 0.065, 0.07));
      }
      const ribMesh = new THREE.Mesh(mergeGeos(ribs), ribMat);
      ribMesh.name = 'roof-ribs';
      tower.add(ribMesh);
    }

    // brass ball + tip on the finial
    const goldGeos: THREE.BufferGeometry[] = [
      new THREE.IcosahedronGeometry(0.15, 2).translate(0, 15.9, 0),
      new THREE.ConeGeometry(0.055, 0.22, 6).translate(0, 16.08, 0),
    ];
    const gold = new THREE.Mesh(mergeGeos(goldGeos), goldMat);
    gold.name = 'finial-ball';
    gold.castShadow = true;
    tower.add(gold);

    // ---------- weathervane ----------
    this.vane = new THREE.Group();
    this.vane.position.set(0, 15.6, 0);
    const vaneGeos: THREE.BufferGeometry[] = [
      boxGeo(0.76, 0.045, 0.045, 0.1, 0, 0),
      new THREE.ConeGeometry(0.08, 0.24, 4).rotateZ(-Math.PI / 2).translate(0.6, 0, 0),
      boxGeo(0.3, 0.22, 0.03, -0.34, 0, 0),
      boxGeo(0.05, 0.3, 0.05, 0, 0.1, 0),
    ];
    const vaneMesh = new THREE.Mesh(mergeGeos(vaneGeos), metalMat);
    vaneMesh.name = 'weathervane';
    this.vane.add(vaneMesh);
    tower.add(this.vane);

    // ---------- arched wooden door + stone surround ----------
    const doorGrp = new THREE.Group();
    doorGrp.position.set(Math.sin(DOOR_AZ) * 1.62, 0, Math.cos(DOOR_AZ) * 1.62);
    doorGrp.rotation.y = DOOR_AZ;
    tower.add(doorGrp);

    const surround = new THREE.Mesh(
      archGeo(1.52, 2.42, 0.42).translate(0, 5.03, -0.3),
      stoneMat,
    );
    surround.name = 'door-surround';
    surround.castShadow = true;
    surround.receiveShadow = true;
    addOutline(surround, 0.07);
    doorGrp.add(surround);

    const leafMat = toonMat('#6f4e35', { flatShading: true });
    const leaf = new THREE.Mesh(archGeo(1.06, 2.08, 0.12).translate(0, 5.05, -0.02), leafMat);
    leaf.name = 'door-leaf';
    leaf.castShadow = true;
    addOutline(leaf, 0.055);
    doorGrp.add(leaf);

    const doorTrim: THREE.BufferGeometry[] = [];
    doorTrim.push(boxGeo(0.035, 1.62, 0.03, -0.22, 5.9, 0.12));
    doorTrim.push(boxGeo(0.035, 1.62, 0.03, 0.22, 5.9, 0.12));
    doorTrim.push(boxGeo(0.92, 0.085, 0.035, 0, 5.5, 0.12));
    doorTrim.push(boxGeo(0.92, 0.085, 0.035, 0, 6.3, 0.12));
    // little arched fanlight insert at the top of the door
    const trimMesh = new THREE.Mesh(mergeGeos(doorTrim), toonMat('#3d2c22'));
    doorGrp.add(trimMesh);

    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), goldMat);
    handle.position.set(0.34, 5.9, 0.15);
    doorGrp.add(handle);

    // ---------- small windows climbing the tower ----------
    const frameGeos: THREE.BufferGeometry[] = [];
    const paneGeos: THREE.BufferGeometry[] = [];
    const winDefs: [number, number][] = [
      [7.4, 1.12],
      [9.65, 0.28],
      [11.78, 0.92],
    ];
    for (const [wy, waz] of winDefs) {
      const R = bodyR(wy) * 0.93;
      const px = Math.sin(waz) * R, pz = Math.cos(waz) * R;
      frameGeos.push(xfGeo(archGeo(0.66, 0.98, 0.24).translate(0, wy - 0.49, -0.09), px, 0, pz, 0, waz, 0));
      frameGeos.push(xfGeo(boxGeo(0.84, 0.075, 0.26, 0, wy - 0.52, 0.06), px, 0, pz, 0, waz, 0));
      paneGeos.push(xfGeo(archGeo(0.44, 0.74, 0.07).translate(0, wy - 0.36, 0.08), px, 0, pz, 0, waz, 0));
    }
    const winFrames = new THREE.Mesh(mergeGeos(frameGeos), stoneMat);
    winFrames.name = 'tower-window-frames';
    winFrames.castShadow = true;
    addOutline(winFrames, 0.055);
    tower.add(winFrames);

    this.towerWinMat = basicMat('#2f4356');
    const panes = new THREE.Mesh(mergeGeos(paneGeos), this.towerWinMat);
    panes.name = 'tower-window-panes';
    tower.add(panes);

    // ---------- lamp light (the one extra dynamic light) ----------
    this.lampLight = new THREE.PointLight('#ffe2a0', 0, 22, 2);
    this.lampLight.position.set(0, LAMP_Y, 0);
    this.lampLight.castShadow = false;
    tower.add(this.lampLight);

    // ---------- rotating beam ----------
    this.beamGroup = new THREE.Group();
    this.beamGroup.name = 'beam';
    this.beamGroup.position.set(0, LAMP_Y - 0.02, 0);
    this.beamGroup.rotation.y = BEAM_PHASE;
    tower.add(this.beamGroup);

    const mkCone = (dir: 1 | -1): THREE.BufferGeometry => {
      const g = new THREE.CylinderGeometry(BEAM_FAR_R, 0.34, BEAM_LEN, 22, 1, true);
      g.rotateZ(-Math.PI / 2);
      g.translate(BEAM_LEN / 2, 0, 0);
      if (dir < 0) g.rotateY(Math.PI);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        p.setY(i, p.getY(i) + Math.abs(p.getX(i)) * BEAM_RISE);
      }
      g.deleteAttribute('uv');
      g.computeVertexNormals();
      return g;
    };
    const beamGeo = mergeGeometries([mkCone(1), mkCone(-1)], false);
    if (!beamGeo) throw new Error('lighthouse: beam merge failed');
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(1.0, 0.9, 0.62) },
        uOpacity: { value: 0 },
      },
      vertexShader: GLASS_VERT,
      fragmentShader: GLASS_FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const beam = new THREE.Mesh(beamGeo, this.beamMat);
    beam.name = 'beam-cones';
    beam.frustumCulled = false;
    beam.renderOrder = 3;
    beam.userData.noOutline = true;
    this.beamGroup.add(beam);
  }

  /* ================================================================ */
  /* 8. Keeper's hut                                                   */
  /* ================================================================ */

  private buildHut(): void {
    const hut = new THREE.Group();
    hut.name = 'hut';
    hut.position.set(HUT.x, HUT.y, HUT.z);
    hut.rotation.y = HUT.ry;
    this.group.add(hut);

    const cs = Math.cos(HUT.ry), sn = Math.sin(HUT.ry);
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      HUT.x + lx * cs + lz * sn,
      HUT.y + ly,
      HUT.z - lx * sn + lz * cs,
    ];

    const wallMat = toonMat('#efe6d1');
    const woodMat = toonMat('#7b5a3d', { flatShading: true });
    const darkWoodMat = toonMat('#4d382a', { flatShading: true });
    const roofMat = this.snowMat('#b6472f', 0.74, 1, true);
    const roofTrimMat = toonMat('#7c3124', { flatShading: true });
    const stoneMat = this.snowMat('#b3ac9b', 0.6, 1, true);
    const brickMat = this.snowMat('#9a6d57', 0.55, 1, true);

    // ---- stone foundation ----
    const found = new THREE.Mesh(
      mergeGeos([
        boxGeo(3.42, 0.62, 2.82, 0, 0.11, 0),
        boxGeo(1.24, 0.24, 0.62, -0.82, 0.0, 1.66), // door step (local ground = 0)
      ]),
      stoneMat,
    );
    found.name = 'hut-foundation';
    found.castShadow = true;
    found.receiveShadow = true;
    addOutline(found, 0.07);
    hut.add(found);

    // ---- cream walls + gables ----
    const wallGeos: THREE.BufferGeometry[] = [boxGeo(3.1, 2.1, 2.5, 0, 1.47, 0)];
    {
      const gs = new THREE.Shape();
      gs.moveTo(-1.25, 0);
      gs.lineTo(1.25, 0);
      gs.lineTo(0, 0.94);
      gs.closePath();
      const gA = new THREE.ExtrudeGeometry(gs, { depth: 0.12, bevelEnabled: false });
      gA.rotateY(Math.PI / 2);
      gA.translate(-1.54, 2.52, 0);
      const gB = new THREE.ExtrudeGeometry(gs, { depth: 0.12, bevelEnabled: false });
      gB.rotateY(Math.PI / 2);
      gB.translate(1.42, 2.52, 0);
      wallGeos.push(gA, gB);
    }
    const walls = new THREE.Mesh(mergeGeos(wallGeos), wallMat);
    walls.name = 'hut-walls';
    walls.castShadow = true;
    walls.receiveShadow = true;
    addOutline(walls, 0.075);
    hut.add(walls);

    // ---- wood trim (wainscot, posts, beams, frames, sill) ----
    const woodGeos: THREE.BufferGeometry[] = [];
    woodGeos.push(boxGeo(3.16, 0.62, 2.56, 0, 0.73, 0)); // wainscot band
    for (const sx of [-1.53, 1.53]) {
      for (const sz of [-1.23, 1.23]) {
        woodGeos.push(boxGeo(0.15, 2.16, 0.15, sx, 1.48, sz));
      }
    }
    woodGeos.push(boxGeo(3.42, 0.15, 0.17, 0, 2.46, 1.23));
    woodGeos.push(boxGeo(3.42, 0.15, 0.17, 0, 2.46, -1.23));
    woodGeos.push(boxGeo(0.17, 0.15, 2.66, -1.53, 2.46, 0));
    woodGeos.push(boxGeo(0.17, 0.15, 2.66, 1.53, 2.46, 0));
    // gable king-post trim
    woodGeos.push(boxGeo(0.11, 0.92, 0.11, -1.56, 2.98, 0));
    woodGeos.push(boxGeo(0.11, 0.92, 0.11, 1.56, 2.98, 0));
    // door frame (door centre x = -0.82)
    woodGeos.push(boxGeo(0.11, 2.0, 0.16, -1.37, 1.42, 1.28));
    woodGeos.push(boxGeo(0.11, 2.0, 0.16, -0.27, 1.42, 1.28));
    woodGeos.push(boxGeo(1.24, 0.14, 0.18, -0.82, 2.41, 1.28));
    // front window (centre x = 0.62, y = 1.66)
    woodGeos.push(boxGeo(1.04, 0.92, 0.14, 0.62, 1.66, 1.27));
    woodGeos.push(boxGeo(1.16, 0.09, 0.24, 0.62, 1.19, 1.33));
    // side window (+x face, centre z = 0.3, y = 1.72)
    woodGeos.push(boxGeo(0.14, 0.92, 1.04, 1.55, 1.72, 0.3));
    woodGeos.push(boxGeo(0.24, 0.09, 1.16, 1.6, 1.25, 0.3));
    // eave brackets
    for (const sx of [-1.55, 1.55]) {
      woodGeos.push(boxGeo(0.1, 0.22, 0.42, sx, 2.62, 1.5));
      woodGeos.push(boxGeo(0.1, 0.22, 0.42, sx, 2.62, -1.5));
    }
    const wood = new THREE.Mesh(mergeGeos(woodGeos), woodMat);
    wood.name = 'hut-wood';
    wood.castShadow = true;
    wood.receiveShadow = true;
    addOutline(wood, 0.058);
    hut.add(wood);

    // ---- dark wood details: door leaf, mullions, planks ----
    const darkGeos: THREE.BufferGeometry[] = [];
    darkGeos.push(boxGeo(0.88, 1.9, 0.075, -0.82, 1.37, 1.37));
    darkGeos.push(boxGeo(0.04, 1.8, 0.02, -1.04, 1.37, 1.415));
    darkGeos.push(boxGeo(0.04, 1.8, 0.02, -0.6, 1.37, 1.415));
    darkGeos.push(boxGeo(0.82, 0.09, 0.03, -0.82, 1.72, 1.415));
    darkGeos.push(boxGeo(0.82, 0.09, 0.03, -0.82, 1.02, 1.415));
    // front window mullions
    darkGeos.push(boxGeo(0.055, 0.68, 0.04, 0.62, 1.66, 1.39));
    darkGeos.push(boxGeo(0.78, 0.055, 0.04, 0.62, 1.66, 1.39));
    // side window mullions
    darkGeos.push(boxGeo(0.04, 0.68, 0.055, 1.59, 1.72, 0.3));
    darkGeos.push(boxGeo(0.04, 0.055, 0.78, 1.59, 1.72, 0.3));
    const dark = new THREE.Mesh(mergeGeos(darkGeos), darkWoodMat);
    dark.name = 'hut-darkwood';
    dark.castShadow = true;
    addOutline(dark, 0.048);
    hut.add(dark);

    // ---- warm window glass (driven in update) ----
    this.hutWinMat = basicMat('#2f4356');
    const winGeos: THREE.BufferGeometry[] = [
      boxGeo(0.82, 0.7, 0.06, 0.62, 1.66, 1.36),
      boxGeo(0.06, 0.7, 0.82, 1.62, 1.72, 0.3),
    ];
    const winGlass = new THREE.Mesh(mergeGeos(winGeos), this.hutWinMat);
    winGlass.name = 'hut-windows';
    hut.add(winGlass);

    // ---- roof: two sloped slabs + ridge ----
    const slopeAng = Math.atan2(0.94, 1.78);
    const roofGeos: THREE.BufferGeometry[] = [
      boxGeo(3.94, 0.13, 2.12, 0, 3.12, 0.9, slopeAng, 0, 0),
      boxGeo(3.94, 0.13, 2.12, 0, 3.12, -0.9, -slopeAng, 0, 0),
      boxGeo(4.06, 0.16, 0.26, 0, 3.63, 0),
      boxGeo(0.18, 0.26, 0.36, -1.98, 3.68, 0),
      boxGeo(0.18, 0.26, 0.36, 1.98, 3.68, 0),
    ];
    const roof = new THREE.Mesh(mergeGeos(roofGeos), roofMat);
    roof.name = 'hut-roof';
    roof.castShadow = true;
    roof.receiveShadow = true;
    addOutline(roof, 0.078);
    hut.add(roof);

    // roof tile strips
    {
      const strips: THREE.BufferGeometry[] = [];
      for (const sz of [0.52, 1.04, 1.52]) {
        const y = 3.62 - sz * (0.94 / 1.78) + 0.09;
        strips.push(boxGeo(3.92, 0.035, 0.085, 0, y, sz, slopeAng, 0, 0));
        strips.push(boxGeo(3.92, 0.035, 0.085, 0, y, -sz, -slopeAng, 0, 0));
      }
      const stripMesh = new THREE.Mesh(mergeGeos(strips), roofTrimMat);
      stripMesh.name = 'hut-roof-tiles';
      hut.add(stripMesh);
    }

    // ---- chimney ----
    {
      const ch = new THREE.Mesh(
        mergeGeos([
          boxGeo(0.44, 1.3, 0.44, -1.02, 3.55, -0.52),
          boxGeo(0.6, 0.11, 0.6, -1.02, 4.23, -0.52),
          new THREE.CylinderGeometry(0.14, 0.16, 0.26, 8, 1, false).translate(-1.02, 4.42, -0.52),
        ]),
        brickMat,
      );
      ch.name = 'hut-chimney';
      ch.castShadow = true;
      addOutline(ch, 0.055);
      hut.add(ch);
    }

    // ---- firewood stack + crates by the front wall ----
    {
      const logGeos: THREE.BufferGeometry[] = [];
      for (const row of [0, 1, 2]) {
        const cols = row === 2 ? 2 : 3;
        for (let c = 0; c < cols; c++) {
          const lx = -1.32 + c * 0.165 + (row === 1 ? 0.08 : row === 2 ? 0.16 : 0);
          const ly = 0.1 + row * 0.15;
          const lg = new THREE.CylinderGeometry(0.078, 0.078, 0.62, 7, 1, false);
          lg.rotateX(Math.PI / 2);
          logGeos.push(xfGeo(lg, lx, ly, 1.58, 0, 0, 0));
        }
      }
      const logs = new THREE.Mesh(mergeGeos(logGeos), toonMat('#b08658', { flatShading: true }));
      logs.name = 'firewood';
      logs.castShadow = true;
      addOutline(logs, 0.04);
      hut.add(logs);
    }
    {
      const crateGeos: THREE.BufferGeometry[] = [];
      const bx = 1.22, bz = 1.62;
      crateGeos.push(boxGeo(0.46, 0.42, 0.46, bx, 0.22, bz));
      crateGeos.push(boxGeo(0.5, 0.06, 0.5, bx, 0.44, bz));
      crateGeos.push(boxGeo(0.5, 0.06, 0.5, bx, 0.08, bz));
      const crate = new THREE.Mesh(mergeGeos(crateGeos), toonMat('#9b7449', { flatShading: true }));
      crate.name = 'hut-crate';
      crate.castShadow = true;
      addOutline(crate, 0.045);
      hut.add(crate);
    }
    {
      // an oar leaning on the east wall
      const oar = new THREE.Mesh(
        mergeGeos([
          xfGeo(new THREE.CylinderGeometry(0.03, 0.035, 1.9, 6), 1.69, 1.0, -0.62, 0, 0, 0.2),
          boxGeo(0.16, 0.52, 0.035, 1.87, 1.93, -0.62, 0, 0, 0.2),
        ]),
        toonMat('#a98152', { flatShading: true }),
      );
      oar.name = 'hut-oar';
      oar.castShadow = true;
      addOutline(oar, 0.04);
      hut.add(oar);
    }

    // ---- brass door handle ----
    {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), toonMat('#d8a84a'));
      h.position.set(-0.47, 1.42, 1.43);
      hut.add(h);
    }

    // ---- hanging paper lantern by the door ----
    {
      const lx = -0.1, ly = 2.16, lz = 1.66;
      this.paperMat = basicMat('#ecd6a6');
      const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.34, 10, 1, false), this.paperMat);
      paper.position.set(lx, ly, lz);
      paper.name = 'door-lantern';
      hut.add(paper);
      const capGeos: THREE.BufferGeometry[] = [
        new THREE.CylinderGeometry(0.09, 0.1, 0.05, 10, 1, false).translate(lx, ly + 0.19, lz),
        new THREE.CylinderGeometry(0.1, 0.09, 0.05, 10, 1, false).translate(lx, ly - 0.19, lz),
        boxGeo(0.022, 0.32, 0.022, lx, ly + 0.37, lz),
        boxGeo(0.03, 0.03, 0.24, lx, ly + 0.52, lz - 0.08),
      ];
      const caps = new THREE.Mesh(mergeGeos(capGeos), darkWoodMat);
      caps.name = 'door-lantern-caps';
      hut.add(caps);
      const wp = toWorld(lx, ly, lz);
      const glow = makeGlowSprite('#ffcf82', 1.9, 0.0, 0.6);
      glow.position.set(wp[0], wp[1], wp[2]);
      (glow.material as THREE.SpriteMaterial).fog = false;
      this.group.add(glow);
      this.windowGlows.push({ s: glow, base: 0.62, lamp: true, phase: 1.3 });

      // front window glow
      const wpos = toWorld(0.62, 1.66, 1.66);
      const wg = makeGlowSprite('#ffc66f', 2.3, 0.0, 0.62);
      wg.position.set(wpos[0], wpos[1], wpos[2]);
      (wg.material as THREE.SpriteMaterial).fog = false;
      this.group.add(wg);
      this.windowGlows.push({ s: wg, base: 0.5, lamp: false, phase: 0.2 });

      // side window glow
      const spos = toWorld(1.95, 1.72, 0.3);
      const sg = makeGlowSprite('#ffc66f', 1.8, 0.0, 0.62);
      sg.position.set(spos[0], spos[1], spos[2]);
      (sg.material as THREE.SpriteMaterial).fog = false;
      this.group.add(sg);
      this.windowGlows.push({ s: sg, base: 0.42, lamp: false, phase: 2.0 });
    }

    // shadow flags for the whole hut
    hut.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !o.userData.isOutline && o.name !== 'hut-windows' && o.name !== 'door-lantern') {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
  }

  /* ================================================================ */
  /* 9. Pines, shrubs, grass tufts, stone lantern, bench               */
  /* ================================================================ */

  private buildFlora(): void {
    const rng = mulberry32(0xf10a);
    const batch = new TintBatch();

    const addPine = (x: number, z: number, height: number): void => {
      const baseY = TOP_Y + 0.02;
      const lean = (rng() - 0.5) * 0.24;
      // trunk: 3 tapering segments, slightly bent
      let tx = x, ty = baseY, tz = z;
      let rad = 0.13 * (height / 2.3);
      const trunkCol = COL.woodDark;
      for (let s = 0; s < 3; s++) {
        const segH = height * 0.24;
        const nx = tx + lean * segH * 0.45 + (rng() - 0.5) * 0.12;
        const nz = tz + (rng() - 0.5) * 0.12;
        const g = new THREE.CylinderGeometry(rad * 0.78, rad, segH, 6, 1, true);
        const dx = nx - tx, dy = segH, dz = nz - tz;
        const len = Math.hypot(dx, dy, dz);
        const q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(dx, dy, dz).normalize(),
        );
        g.applyQuaternion(q);
        g.translate((tx + nx) / 2, ty + dy / 2, (tz + nz) / 2);
        pushGeo(batch, g, trunkCol, 0.12, rng, 0.05, 0.1);
        tx = nx; ty += segH; tz = nz;
        rad *= 0.74;
      }
      // flattened foliage pads
      const pads: [number, number, number, number][] = [
        [0.05, 0.88, 0.05, 1.0],
        [0.48, 0.74, 0.18, 0.78],
        [-0.46, 0.72, -0.12, 0.75],
        [0.16, 1.02, -0.24, 0.66],
        [-0.1, 0.6, 0.42, 0.62],
      ];
      for (const [ox, oy, oz, sc] of pads) {
        const rx = (0.95 + rng() * 0.4) * sc * (height / 2.4);
        const g = new THREE.IcosahedronGeometry(1, 1);
        const pos = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
          const h = Math.sin(px * 12.9898 + py * 78.233 + pz * 37.719) * 43758.5453;
          const f = h - Math.floor(h);
          const s = 0.8 + 0.36 * f;
          pos.setXYZ(i, px * s, py * s, pz * s);
        }
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(x + ox * height * 0.42, baseY + oy * height, z + oz * height * 0.42),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6.28, 0)),
          new THREE.Vector3(rx * 1.45, rx * 0.56, rx * 1.3),
        );
        g.applyMatrix4(m);
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i += 3) {
          const a: P3 = [p.getX(i), p.getY(i), p.getZ(i)];
          const b: P3 = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
          const c: P3 = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
          const n = triNormal(a, b, c);
          const tone = rng() < 0.36 ? COL.pineDark : rng() < 0.62 ? COL.pineMid : COL.pineLight;
          const shade = 0.82 + 0.24 * Math.max(0, n[1]) + (rng() - 0.5) * 0.14;
          const sw = clamp(smoothstep(0.25, 0.85, n[1]) * 0.9, 0, 1);
          batch.addTri(a, b, c, tone, sw, shade);
        }
        g.dispose();
      }
    };

    addPine(-40.4, -4.2, 2.7);
    addPine(-39.2, -5.9, 2.0);
    addPine(-32.85, -7.65, 1.5);
    addPine(-40.2, -5.5, 1.6);

    // low shrubs around the hut / tower / fence
    const shrubs: [number, number, number][] = [
      [-36.6, -1.7, 0.62],
      [-32.2, -0.9, 0.5],
      [-38.6, -3.3, 0.55],
      [-31.6, -3.8, 0.42],
      [-39.7, -6.1, 0.5],
    ];
    for (const [sx, sz, sr] of shrubs) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
        const h = Math.sin(px * 12.9898 + py * 78.233 + pz * 37.719) * 43758.5453;
        const s = 0.8 + 0.36 * (h - Math.floor(h));
        pos.setXYZ(i, px * s, py * s, pz * s);
      }
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(sx, TOP_Y + sr * 0.5, sz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)),
          new THREE.Vector3(sr * 1.5, sr * 0.85, sr * 1.35),
        ),
      );
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i += 3) {
        const a: P3 = [p.getX(i), p.getY(i), p.getZ(i)];
        const b: P3 = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
        const c: P3 = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
        const n = triNormal(a, b, c);
        const tone = rng() < 0.4 ? COL.pineMid : rng() < 0.65 ? COL.pineDark : COL.grassB;
        const shade = 0.84 + 0.24 * Math.max(0, n[1]) + (rng() - 0.5) * 0.12;
        batch.addTri(a, b, c, tone, clamp(smoothstep(0.2, 0.85, n[1]) * 0.92, 0, 1), shade);
      }
      g.dispose();
    }

    // grass tufts around the plateau rim, path edges and rock ledges
    const tuft = (x: number, z: number, scale: number): void => {
      const y = this.heightAt(x, z);
      const n = 4 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        const a = rng() * 6.28;
        const lean = 0.1 + rng() * 0.26;
        const h = (0.24 + rng() * 0.26) * scale;
        const g = new THREE.ConeGeometry(0.045 + rng() * 0.03, h, 4, 1, true);
        g.translate(0, h / 2, 0);
        g.applyMatrix4(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x + Math.cos(a) * 0.06 * scale, y - 0.02, z + Math.sin(a) * 0.06 * scale),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(a) * lean, a, Math.cos(a) * lean, 'YXZ')),
            new THREE.Vector3(1, 1, 1),
          ),
        );
        const tone = rng() < 0.34 ? COL.grassA : rng() < 0.6 ? COL.grassC : COL.grassB;
        pushGeo(batch, g, tone, 0.55, rng, 0.06, 0.1);
      }
    };

    // plateau rim tufts
    let placed = 0;
    let guard = 0;
    while (placed < 16 && guard++ < 120) {
      const i = Math.floor(rng() * TOP_RING.length);
      const f = 0.1 + rng() * 0.12;
      const x = lerp(TOP_RING[i][0], HEAD_C.x, f);
      const z = lerp(TOP_RING[i][1], HEAD_C.z, f);
      if (Math.hypot(x - T.x, z - T.z) < 3.0) continue;
      if (Math.hypot(x - HUT.x, z - HUT.z) < 2.6) continue;
      if (distToPolyline(x, z, PATH_PTS) < 0.75) continue;
      tuft(x, z, 0.9 + rng() * 0.5);
      placed++;
    }
    // slope tufts
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(rng() * TOP_RING.length);
      const f = 0.16 + rng() * 0.22;
      const x = lerp(TOP_RING[i][0], OUTER_RING[i][0], f);
      const z = lerp(TOP_RING[i][1], OUTER_RING[i][1], f);
      if (Math.hypot(x - (-30.4), z - (-6.6)) < 1.6) continue;
      tuft(x, z, 0.8 + rng() * 0.4);
    }

    this.addTinted(batch, 'flora', 0.046, true, true);

    // ---------------- stone lantern beside the path ----------------
    {
      const LX = -31.5, LZ = -0.95;
      const stone = this.snowMat('#b9b3a4', 0.65, 1, true);
      const parts: THREE.BufferGeometry[] = [
        boxGeo(0.66, 0.18, 0.66, LX, 4.32, LZ),
        new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6, 1, false).translate(LX, 4.76, LZ),
        boxGeo(0.58, 0.12, 0.58, LX, 5.17, LZ),
        boxGeo(0.42, 0.38, 0.42, LX, 5.42, LZ),
      ];
      const roofG = new THREE.ConeGeometry(0.56, 0.4, 4, 1, false);
      roofG.rotateY(Math.PI / 4);
      parts.push(roofG.translate(LX, 5.81, LZ));
      parts.push(new THREE.IcosahedronGeometry(0.09, 1).translate(LX, 6.06, LZ));
      const lantern = new THREE.Mesh(mergeGeos(parts), stone);
      lantern.name = 'stone-lantern';
      lantern.castShadow = true;
      lantern.receiveShadow = true;
      addOutline(lantern, 0.055);
      this.group.add(lantern);

      // warm paper panes on all four sides
      if (!this.paperMat) this.paperMat = basicMat('#ecd6a6');
      const panes: THREE.BufferGeometry[] = [
        boxGeo(0.2, 0.24, 0.02, LX, 5.42, LZ + 0.216),
        boxGeo(0.2, 0.24, 0.02, LX, 5.42, LZ - 0.216),
        boxGeo(0.02, 0.24, 0.2, LX + 0.216, 5.42, LZ),
        boxGeo(0.02, 0.24, 0.2, LX - 0.216, 5.42, LZ),
      ];
      const paneMesh = new THREE.Mesh(mergeGeos(panes), this.paperMat);
      paneMesh.name = 'stone-lantern-panes';
      this.group.add(paneMesh);

      const glow = makeGlowSprite('#ffc878', 1.65, 0.0, 0.62);
      glow.position.set(LX, 5.42, LZ);
      (glow.material as THREE.SpriteMaterial).fog = false;
      this.group.add(glow);
      this.windowGlows.push({ s: glow, base: 0.55, lamp: true, phase: 2.6 });
    }

    // ---------------- bench facing the sea at the south-west rim ----------------
    {
      const bench = new THREE.Group();
      bench.name = 'bench';
      bench.position.set(-39.9, TOP_Y, -1.08);
      bench.rotation.y = 0.14;
      const parts: THREE.BufferGeometry[] = [
        boxGeo(1.56, 0.075, 0.44, 0, 0.46, 0),
        boxGeo(1.56, 0.075, 0.34, 0, 0.63, 0.19),
        boxGeo(0.1, 0.46, 0.4, -0.62, 0.23, 0),
        boxGeo(0.1, 0.46, 0.4, 0.62, 0.23, 0),
        boxGeo(0.1, 0.72, 0.08, -0.62, 0.66, -0.2, -0.16, 0, 0),
        boxGeo(0.1, 0.72, 0.08, 0.62, 0.66, -0.2, -0.16, 0, 0),
        boxGeo(1.56, 0.09, 0.07, 0, 0.93, -0.26, -0.16, 0, 0),
        boxGeo(1.56, 0.09, 0.07, 0, 0.74, -0.23, -0.16, 0, 0),
      ];
      const bm = new THREE.Mesh(mergeGeos(parts), toonMat('#9c744a', { flatShading: true }));
      bm.castShadow = true;
      bm.receiveShadow = true;
      addOutline(bm, 0.05);
      bench.add(bm);
      this.group.add(bench);
    }
  }

  /* ================================================================ */
  /* 10. Lamp glow sprites, foam rings, beam                    */
  /* ================================================================ */

  private buildAtmosphere(): void {
    // ---- lamp glow sprites ----
    this.haloGlow = makeGlowSprite('#ffe6a6', 11, 0, 0.72);
    this.haloGlow.position.set(T.x, LAMP_Y + 0.08, T.z);
    (this.haloGlow.material as THREE.SpriteMaterial).fog = false;
    this.group.add(this.haloGlow);

    this.coreGlow = makeGlowSprite('#fff6d6', 3.2, 0.3, 0.55);
    this.coreGlow.position.set(T.x, LAMP_Y + 0.08, T.z);
    (this.coreGlow.material as THREE.SpriteMaterial).fog = false;
    this.group.add(this.coreGlow);

    // ---- soft foam rings where the sea laps at the seaward rocks ----
    const ringGeo = new THREE.RingGeometry(0.52, 1.0, 30, 1);
    ringGeo.rotateX(-Math.PI / 2);
    const foamSpots: [number, number, number][] = [
      [-34.2, 7.3, 2.6],
      [-37.6, 8.8, 3.0],
      [-41.5, 9.2, 2.8],
      [-45.2, 8.5, 3.0],
      [-48.0, 5.6, 2.4],
      [-49.2, 1.4, 2.2],
      [-47.6, -5.0, 2.6],
      [-43.4, -10.2, 2.8],
      [-31.4, 5.2, 2.0],
    ];
    for (let k = 0; k < foamSpots.length; k++) {
      const [x, z, r] = foamSpots[k];
      const mat = new THREE.MeshBasicMaterial({
        color: '#e3f4ff',
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.set(x, 0.07, z);
      mesh.scale.set(r, 1, r);
      mesh.renderOrder = 2;
      mesh.userData.noOutline = true;
      this.group.add(mesh);
      this.foamRings.push({ mesh, mat, r, ph: k * 1.37 });
    }
  }

  /* ================================================================ */
  /* 11. Per-frame update                                              */
  /* ================================================================ */

  update(env: Environment, time: number, dt: number, camera?: THREE.Camera): void {
    void camera;
    const d = clamp(dt, 0, 0.1);
    const a = clamp(env.beamAlpha, 0, 1.5);
    const a01 = Math.min(a, 1);
    const night = clamp(env.night, 0, 1);
    const lamp = clamp(env.lampGlow, 0, 1.15);
    const win = clamp(env.windowGlow, 0, 1.15);

    // ---- rotating beam ----
    this.beamAngle += d * 0.45;
    this.beamGroup.rotation.y = this.beamAngle;
    this.beamMat.uniforms.uOpacity.value = a * 0.24;

    // ---- lamp / lens / glass ----
    this.lampLight.intensity = a * 26;
    this.lensMat.color.set('#fff1c2').multiplyScalar(0.8 + 1.45 * a01);
    this.glassMat.color.copy(COL.glassDay).lerp(COL.glassNight, clamp(night * 0.85 + a01 * 0.25, 0, 1));
    this.glassMat.opacity = lerp(0.4, 0.7, clamp(night + 0.25 * a01, 0, 1));

    // ---- windows / paper lanterns ----
    this.towerWinMat.color
      .copy(COL.winDark)
      .lerp(COL.winWarm, clamp(win, 0, 1))
      .multiplyScalar(0.85 + 0.45 * win);
    this.hutWinMat.color
      .copy(COL.winDark)
      .lerp(COL.winWarm, clamp(win, 0, 1))
      .multiplyScalar(0.9 + 0.5 * win);
    this.paperMat.color
      .copy(COL.paperDay)
      .lerp(COL.paperNight, clamp(lamp, 0, 1))
      .multiplyScalar(0.88 + 0.55 * lamp);

    // ---- glow sprites ----
    const flicker = 0.94 + 0.06 * Math.sin(time * 6.1) * Math.sin(time * 2.3);
    const haloOp = 0.36 * a01 * flicker;
    (this.haloGlow.material as THREE.SpriteMaterial).opacity = haloOp;
    this.haloGlow.scale.setScalar(8.6 + 1.0 * Math.sin(time * 1.7) + 1.6 * (a - a01));
    (this.coreGlow.material as THREE.SpriteMaterial).opacity = 0.3 + 0.62 * a01;
    this.coreGlow.scale.setScalar(2.7 + 0.28 * Math.sin(time * 2.4 + 1.0) + 0.7 * (a - a01));
    for (const g of this.windowGlows) {
      const level = g.lamp ? lamp : win;
      const fl = 0.92 + 0.08 * Math.sin(time * 5.3 + g.phase) * Math.sin(time * 1.9 + g.phase * 2.0);
      (g.s.material as THREE.SpriteMaterial).opacity = g.base * clamp(level, 0, 1.1) * fl;
    }

    // ---- weathervane ----
    if (this.vane) {
      this.vane.rotation.y = 2.15 + Math.sin(time * 0.21) * 0.6 * (0.35 + env.wind);
    }

    // ---- foam rings ----
    const wave = clamp((env.waveAmp - 0.5) / 1.2, 0, 1);
    for (const f of this.foamRings) {
      const s = 1 + 0.085 * Math.sin(time * 1.15 + f.ph);
      f.mesh.scale.set(f.r * s, 1, f.r * (2 - s));
      f.mat.opacity = (0.17 + 0.11 * Math.sin(time * 1.05 + f.ph * 1.3)) * (0.72 + 0.42 * wave) * (0.55 + 0.45 * (1 - clamp(env.fogAmount, 0, 1)));
    }

    // ---- snow / wet rock tinting ----
    this.applyWeather(env);
  }

  private applyWeather(env: Environment): void {
    const k = clamp(env.snowCover, 0, 1);
    const wet = clamp(env.wetness, 0, 1);
    if (Math.abs(k - this.lastSnow) < 0.015 && Math.abs(wet - this.lastWet) < 0.03) return;
    this.lastSnow = k;
    this.lastWet = wet;

    const tc = this.tmpColor;
    for (const sm of this.snowMats) {
      tc.copy(sm.base).multiplyScalar(1 - 0.15 * wet * sm.wet);
      tc.lerp(COL.snow, clamp(k * sm.amount, 0, 1));
      sm.mat.color.copy(tc);
    }

    const sc = COL.snow;
    for (const tm of this.tinted) {
      const attr = tm.geo.getAttribute('color') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const base = tm.base;
      const sw = tm.snowW;
      const n = sw.length;
      for (let i = 0; i < n; i++) {
        const w = Math.min(1, sw[i] * k * 1.18);
        const f = 1 - 0.17 * wet * (1 - w);
        const j = i * 3;
        arr[j] = base[j] * f * (1 - w) + sc.r * w;
        arr[j + 1] = base[j + 1] * f * (1 - w) + sc.g * w;
        arr[j + 2] = base[j + 2] * f * (1 - w) + sc.b * w;
      }
      attr.needsUpdate = true;
    }
  }
}

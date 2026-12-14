/**
 * Terrain — the ground the whole port stands on.
 *
 *  • stone quay wall + cap along z = -8, warm paver promenade (z -10.5 … -7.9)
 *  • paved promenade → asphalt street with curbs, centre dashes and a zebra crossing
 *  • town ground, a forested back hill with low-poly pines, rocky right point
 *  • layered flat-shaded mountain ridges with optional snow caps
 *  • wet-weather tint, puddles that mirror the sky, and a snow blanket overlay
 *
 * Coordinates follow src/core/config.ts: land top y = 1.0, sea level y = 0.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment } from '../core/env';
import { LAYOUT } from '../core/config';
import { addOutline, toonMat } from '../core/toon';
import { clamp, fbm2, lerp, makeCanvasTexture, mulberry32, roundRect, smoothstep, TAU } from '../core/utils';

const Y = LAYOUT.landY; // 1.0
const X0 = -32.0;
const X1 = 46.0;
const QUAY_Z = -7.96;
const PROM_BACK_Z = -10.55;
const TOWN_BACK_Z = -46.0;
const ROAD_Z0 = -18.62;
const ROAD_Z1 = -16.38;

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

function paversTexture(): THREE.CanvasTexture {
  const rng = mulberry32(0x9a11);
  return makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#7f786c';
      ctx.fillRect(0, 0, w, h);
      const rows = 4;
      const cols = 4;
      const th = h / rows;
      const tw = w / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * tw * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * tw + off;
          const y = r * th;
          const base = 176 + Math.floor(rng() * 22 - 11);
          const warm = Math.floor(rng() * 10 - 4);
          ctx.fillStyle = `rgb(${base + warm}, ${base - 3}, ${base - 14 - warm})`;
          roundRect(ctx, x + 2.5, y + 2.5, tw - 5, th - 5, 5);
          ctx.fill();
          // stone mottling
          for (let k = 0; k < 9; k++) {
            const px = x + 6 + rng() * (tw - 12);
            const py = y + 6 + rng() * (th - 12);
            ctx.fillStyle = rng() > 0.5 ? 'rgba(255,250,236,0.10)' : 'rgba(60,54,48,0.10)';
            ctx.beginPath();
            ctx.ellipse(px, py, 3 + rng() * 9, 2 + rng() * 5, rng() * 3, 0, TAU);
            ctx.fill();
          }
          // highlight top-left edge
          ctx.strokeStyle = 'rgba(255,248,232,0.22)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + 5, y + th - 6);
          ctx.lineTo(x + 5, y + 5);
          ctx.lineTo(x + tw - 6, y + 5);
          ctx.stroke();
        }
      }
      // scattered moss / stains in joints
      for (let k = 0; k < 26; k++) {
        const px = rng() * w;
        const py = rng() * h;
        ctx.fillStyle = `rgba(96,116,86,${0.05 + rng() * 0.08})`;
        ctx.beginPath();
        ctx.ellipse(px, py, 8 + rng() * 22, 5 + rng() * 10, rng() * 3, 0, TAU);
        ctx.fill();
      }
    },
    { repeat: [19.5, 0.66], anisotropy: 8 },
  );
}

function quayWallTexture(): THREE.CanvasTexture {
  const rng = mulberry32(0x51a7);
  return makeCanvasTexture(
    1024,
    256,
    (ctx, w, h) => {
      // dark mortar underlay
      ctx.fillStyle = '#3d3c3e';
      ctx.fillRect(0, 0, w, h);
      const rows = 4;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 7;
        const off = (r % 2) * (w / cols) * 0.5;
        const cw = w / cols;
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + off;
          const y = r * rh;
          const base = 142 + Math.floor(rng() * 26 - 13);
          const warm = rng() * 12 - 5;
          ctx.fillStyle = `rgb(${base + warm + 6}, ${base + warm}, ${base - 8})`;
          roundRect(ctx, x + 3, y + 3, cw - 6, rh - 6, 7);
          ctx.fill();
          // rock face shading: darker bottom-right, light top-left
          const g = ctx.createLinearGradient(x, y, x + cw * 0.7, y + rh);
          g.addColorStop(0, 'rgba(255,246,226,0.20)');
          g.addColorStop(0.45, 'rgba(255,246,226,0)');
          g.addColorStop(1, 'rgba(22,24,30,0.26)');
          ctx.fillStyle = g;
          roundRect(ctx, x + 3, y + 3, cw - 6, rh - 6, 7);
          ctx.fill();
          // chipped corners / cracks
          if (rng() > 0.55) {
            ctx.strokeStyle = 'rgba(35,34,38,0.35)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            const sx = x + 10 + rng() * (cw - 20);
            const sy = y + 8 + rng() * 8;
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + 8 + rng() * 14, sy + 10 + rng() * 16);
            ctx.lineTo(sx + 4 + rng() * 10, sy + 24 + rng() * 14);
            ctx.stroke();
          }
        }
      }
      // tide zone: wet dark band + moss + barnacles at the bottom
      const tide = ctx.createLinearGradient(0, h * 0.55, 0, h);
      tide.addColorStop(0, 'rgba(20,42,44,0)');
      tide.addColorStop(0.55, 'rgba(20,42,44,0.34)');
      tide.addColorStop(1, 'rgba(12,30,34,0.72)');
      ctx.fillStyle = tide;
      ctx.fillRect(0, h * 0.55, w, h * 0.45);
      for (let k = 0; k < 60; k++) {
        const px = rng() * w;
        const py = h * 0.68 + rng() * h * 0.3;
        ctx.fillStyle = rng() > 0.4 ? `rgba(58,92,66,${0.12 + rng() * 0.22})` : `rgba(20,46,44,${0.15 + rng() * 0.2})`;
        ctx.beginPath();
        ctx.ellipse(px, py, 8 + rng() * 26, 3 + rng() * 8, 0, 0, TAU);
        ctx.fill();
      }
      // barnacle specks
      for (let k = 0; k < 110; k++) {
        const px = rng() * w;
        const py = h * 0.78 + rng() * h * 0.2;
        ctx.fillStyle = `rgba(226,220,198,${0.18 + rng() * 0.28})`;
        ctx.beginPath();
        ctx.arc(px, py, 0.8 + rng() * 2.2, 0, TAU);
        ctx.fill();
      }
      // top cap shadow line
      ctx.fillStyle = 'rgba(24,22,28,0.45)';
      ctx.fillRect(0, 0, w, 7);
    },
    { repeat: [24, 1], anisotropy: 8 },
  );
}

function roadTexture(): THREE.CanvasTexture {
  const rng = mulberry32(0x70ad);
  return makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      // asphalt body
      ctx.fillStyle = '#4b4e58';
      ctx.fillRect(0, 0, w, h);
      // grain
      for (let k = 0; k < 900; k++) {
        const px = rng() * w;
        const py = rng() * h;
        const v = rng();
        ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.02 + rng() * 0.05})` : `rgba(10,12,18,${0.04 + rng() * 0.08})`;
        ctx.fillRect(px, py, 1 + rng() * 3, 1 + rng() * 2);
      }
      // faint tar repair lines
      ctx.strokeStyle = 'rgba(28,30,38,0.5)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        let px = rng() * w;
        let py = h * 0.35 + rng() * h * 0.3;
        ctx.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          px += 30 + rng() * 50;
          py += (rng() - 0.5) * 20;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // curbs top & bottom (V 0 = far/inland, V 1 = near/promenade; texture flipped in Y by default so top of canvas is V=1)
      // PlaneGeometry with rotateX(-PI/2): v=1 maps to +z?? We draw symmetric curbs on both edges so it doesn't matter.
      const curbH = Math.round(h * 0.075);
      const curbGrad = (y0: number, y1: number) => {
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, '#b9b2a2');
        g.addColorStop(0.55, '#a69f90');
        g.addColorStop(1, '#7f7a6e');
        return g;
      };
      ctx.fillStyle = curbGrad(0, curbH);
      ctx.fillRect(0, 0, w, curbH);
      ctx.fillStyle = curbGrad(h, h - curbH);
      ctx.fillRect(0, h - curbH, w, curbH);
      // curb joints
      ctx.strokeStyle = 'rgba(58,54,48,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const x = (i + 0.5) * (w / 8);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, curbH);
        ctx.moveTo(x, h);
        ctx.lineTo(x, h - curbH);
        ctx.stroke();
      }
      // white edge lines just inside the curbs
      ctx.fillStyle = 'rgba(238,231,212,0.9)';
      ctx.fillRect(0, curbH + 6, w, 9);
      ctx.fillRect(0, h - curbH - 15, w, 9);
      // worn centre dash: one 2m dash per 4m tile (canvas U covers 4m)
      ctx.fillStyle = 'rgba(236,224,190,0.82)';
      const dashY = h / 2;
      ctx.fillRect(w * 0.12, dashY - 6, w * 0.38, 12);
      // soft wear over the dash
      ctx.fillStyle = 'rgba(75,78,88,0.45)';
      for (let k = 0; k < 14; k++) {
        ctx.fillRect(w * 0.12 + rng() * w * 0.38, dashY - 6 + rng() * 12, 3 + rng() * 10, 2);
      }
      // gutter stains near curbs
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = `rgba(24,28,34,${0.05 + rng() * 0.08})`;
        const x = rng() * w;
        ctx.fillRect(x, curbH + 2, 10 + rng() * 34, 6 + rng() * 8);
        ctx.fillRect(x, h - curbH - 10 - rng() * 8, 10 + rng() * 34, 6 + rng() * 8);
      }
    },
    { repeat: [19.5, 1], anisotropy: 8 },
  );
}

function groundTexture(): THREE.CanvasTexture {
  const rng = mulberry32(0x6a0d);
  return makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#6f7d5f';
      ctx.fillRect(0, 0, w, h);
      for (let k = 0; k < 90; k++) {
        const px = rng() * w;
        const py = rng() * h;
        const r = 20 + rng() * 70;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        const green = rng() > 0.42;
        g.addColorStop(0, green ? 'rgba(112,134,88,0.5)' : 'rgba(150,128,96,0.42)');
        g.addColorStop(1, green ? 'rgba(112,134,88,0)' : 'rgba(150,128,96,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      // little tufts / pebbles
      for (let k = 0; k < 160; k++) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(168,186,118,0.34)' : 'rgba(42,58,40,0.28)';
        const px = rng() * w;
        const py = rng() * h;
        ctx.fillRect(px, py, 2 + rng() * 5, 2 + rng() * 3);
      }
    },
    { repeat: [20, 9], anisotropy: 4 },
  );
}

function snowTexture(): THREE.CanvasTexture {
  const rng = mulberry32(0x5f10);
  return makeCanvasTexture(
    768,
    768,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#f7f9ff');
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // exposed ground patches (irregular soft holes)
      ctx.globalCompositeOperation = 'destination-out';
      for (let k = 0; k < 46; k++) {
        const px = rng() * w;
        const py = rng() * h;
        const rx = 10 + rng() * 42;
        const ry = 6 + rng() * 20;
        const a = 0.35 + rng() * 0.55;
        const gr = ctx.createRadialGradient(px, py, 0, px, py, Math.max(rx, ry));
        gr.addColorStop(0, `rgba(0,0,0,${a})`);
        gr.addColorStop(0.6, `rgba(0,0,0,${a * 0.7})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(1, ry / rx);
        ctx.translate(-px, -py);
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(px, py, rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // faint blue drift shadows
      ctx.globalCompositeOperation = 'source-over';
      for (let k = 0; k < 36; k++) {
        const px = rng() * w;
        const py = rng() * h;
        const r = 16 + rng() * 50;
        const gr = ctx.createRadialGradient(px, py, 0, px, py, r);
        gr.addColorStop(0, 'rgba(182,196,224,0.20)');
        gr.addColorStop(1, 'rgba(182,196,224,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      // sparkle specks
      for (let k = 0; k < 300; k++) {
        ctx.fillStyle = `rgba(255,255,255,${0.5 + rng() * 0.5})`;
        ctx.fillRect(rng() * w, rng() * h, 1.5, 1.5);
      }
    },
    { repeat: [9, 3], anisotropy: 8 },
  );
}

/* ------------------------------------------------------------------ */
/* Back hill height field                                              */
/* ------------------------------------------------------------------ */

/** Smooth height of the forested hill behind town (z ≤ -36). */
function hillHeight(x: number, z: number): number {
  const s = clamp((-36 - z) / 14);
  let y = 1.06 + 6.2 * smoothstep(0, 1, s);
  if (s > 1) y = 7.26 - 3.6 * (s - 1);
  const n = fbm2(x * 0.055 + 3.7, z * 0.06 + 1.3, 3);
  y += (n - 0.42) * 2.6 * smoothstep(0, 0.5, s);
  // lower the shoulders a touch so the hill reads as a rounded ridge
  y *= 0.9 + 0.12 * Math.exp(-Math.pow((x - 4) / 38, 2));
  return y;
}

/* ------------------------------------------------------------------ */
/* TerrainSystem                                                       */
/* ------------------------------------------------------------------ */

export class TerrainSystem {
  readonly group = new THREE.Group();

  // materials we tint with weather
  private paversMat: THREE.MeshToonMaterial;
  private roadMat: THREE.MeshToonMaterial;
  private groundMat: THREE.MeshToonMaterial;
  private wallMat: THREE.MeshToonMaterial;
  private hillMat!: THREE.MeshToonMaterial;
  private foliageMats: THREE.MeshToonMaterial[] = [];
  private foliageBase: THREE.Color[] = [];
  private trunkMat!: THREE.MeshToonMaterial;
  private snowMats: THREE.MeshToonMaterial[] = [];
  private snowMeshes: THREE.Mesh[] = [];
  private puddleMat!: THREE.MeshBasicMaterial;
  private puddleMesh!: THREE.Mesh;
  private capSnowMat!: THREE.MeshToonMaterial;
  private capSnowMesh!: THREE.Mesh;
  private ridgeMats: THREE.MeshToonMaterial[] = [];
  private ridgeBase: THREE.Color[] = [];
  private snowCapMats: THREE.MeshToonMaterial[] = [];
  private waterStainMat!: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'terrain';

    this.paversMat = toonMat('#ffffff', { map: paversTexture() });
    this.roadMat = toonMat('#ffffff', { map: roadTexture() });
    this.groundMat = toonMat('#ffffff', { map: groundTexture() });
    this.wallMat = toonMat('#ffffff', { map: quayWallTexture() });

    this.buildQuay();
    this.buildRoad();
    const snowTex = snowTexture();
    this.buildHillAndMountains();
    this.buildTrees();
    this.buildRocks();
    this.buildSnowAndPuddles(snowTex);

    // fill the base colour tints for weather response
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m) return;
      if (m === this.paversMat) (m as THREE.MeshToonMaterial).color.set('#ffffff');
    });
  }

  /* ---------------- quay + promenade ---------------- */

  private buildQuay(): void {
    // promenade slab
    const promW = X1 - X0;
    const promD = PROM_BACK_Z - QUAY_Z; // negative; take abs
    const prom = new THREE.Mesh(new THREE.PlaneGeometry(promW, Math.abs(promD)), this.paversMat);
    prom.rotation.x = -Math.PI / 2;
    prom.position.set((X0 + X1) / 2, Y, (QUAY_Z + PROM_BACK_Z) / 2);
    prom.receiveShadow = true;
    prom.name = 'promenade';
    this.group.add(prom);

    // quay wall face (front) + body
    const wall = new THREE.Mesh(new THREE.BoxGeometry(promW + 0.3, 2.9, 0.34), this.wallMat);
    wall.position.set((X0 + X1) / 2, Y - 1.45, QUAY_Z - 0.17);
    wall.receiveShadow = true;
    wall.castShadow = false;
    wall.name = 'quay-wall';
    this.group.add(wall);

    // stone cap along the water edge
    const capMat = toonMat('#c4beb0', { map: undefined });
    const cap = new THREE.Mesh(new THREE.BoxGeometry(promW + 0.36, 0.11, 0.3), capMat);
    cap.position.set((X0 + X1) / 2, Y - 0.03, QUAY_Z - 0.07);
    cap.castShadow = true;
    cap.receiveShadow = true;
    cap.name = 'quay-cap';
    this.group.add(cap);
    addOutline(cap, 0.035);

    // cap joints: dark grooves every 2m as thin boxes merged
    const grooveGeos: THREE.BufferGeometry[] = [];
    for (let x = X0 + 1; x < X1; x += 2.2) {
      const g = new THREE.BoxGeometry(0.045, 0.115, 0.305);
      g.translate(x, Y - 0.03, QUAY_Z - 0.07);
      grooveGeos.push(g);
    }
    const grooves = new THREE.Mesh(mergeGeometries(grooveGeos)!, toonMat('#77736a'));
    grooves.name = 'quay-cap-joints';
    this.group.add(grooves);

    // wet waterline foam/stain strip hugging the wall at sea level
    this.waterStainMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d7e8ea'),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      toneMapped: false,
      fog: true,
    });
    const stain = new THREE.Mesh(new THREE.PlaneGeometry(promW + 0.28, 0.5, 1, 1), this.waterStainMat);
    stain.position.set((X0 + X1) / 2, 0.18, QUAY_Z + 0.012);
    stain.name = 'quay-waterline';
    stain.renderOrder = 2;
    this.group.add(stain);

    // town ground (soil + grass) behind the promenade
    const townD = PROM_BACK_Z - TOWN_BACK_Z;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(promW, townD), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((X0 + X1) / 2, Y - 0.012, (PROM_BACK_Z + TOWN_BACK_Z) / 2);
    ground.receiveShadow = true;
    ground.name = 'town-ground';
    this.group.add(ground);

    // a slim stone gutter strip where the promenade meets the town facades
    const gutterMat = toonMat('#8a8578');
    const gutter = new THREE.Mesh(new THREE.BoxGeometry(promW, 0.035, 0.16), gutterMat);
    gutter.position.set((X0 + X1) / 2, Y + 0.006, PROM_BACK_Z - 0.06);
    gutter.receiveShadow = true;
    gutter.name = 'promenade-gutter';
    this.group.add(gutter);
  }

  /* ---------------- street ---------------- */

  private buildRoad(): void {
    const w = X1 - X0;
    const d = ROAD_Z1 - ROAD_Z0;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set((X0 + X1) / 2, Y + 0.008, (ROAD_Z0 + ROAD_Z1) / 2);
    road.receiveShadow = true;
    road.name = 'street';
    this.group.add(road);

    // zebra crossing aligned with the pier root (x ≈ -5.5)
    const stripeMat = toonMat('#ece5d3');
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.PlaneGeometry(0.36, 1.82);
      g.rotateX(-Math.PI / 2);
      g.translate(-7.55 + i * 0.76, Y + 0.016, -17.5);
      geos.push(g);
    }
    const zebra = new THREE.Mesh(mergeGeometries(geos)!, stripeMat);
    zebra.receiveShadow = true;
    zebra.name = 'zebra-crossing';
    this.group.add(zebra);

    // worn stop line + small painted 「止まれ」 style marks near market? Keep subtle: a stop bar by the breakwater road
    const barGeo = new THREE.PlaneGeometry(0.24, 1.5);
    barGeo.rotateX(-Math.PI / 2);
    barGeo.translate(29.6, Y + 0.016, -17.5);
    const bar = new THREE.Mesh(barGeo, stripeMat);
    bar.receiveShadow = true;
    this.group.add(bar);
  }

  /* ---------------- hill, mountains ---------------- */

  private buildHillAndMountains(): void {
    // ---- back hill ----
    const xs: number[] = [];
    const zs: number[] = [];
    for (let x = -56; x <= 68; x += 4) xs.push(x);
    for (let z = -36; z >= -66; z -= 2.5) zs.push(z);
    const nx = xs.length;
    const nz = zs.length;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = xs[ix];
        const z = zs[iz];
        let y = hillHeight(x, z);
        // edges fall away
        const edge = smoothstep(0, 10, Math.min(x - xs[0], xs[nx - 1] - x));
        y = 0.9 + (y - 0.9) * (0.35 + 0.65 * edge);
        pos.push(x, y, z);
      }
    }
    for (let iz = 0; iz < nz - 1; iz++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const a = iz * nx + ix;
        const b = a + 1;
        const c = a + nx;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo = geo.toNonIndexed();
    geo.computeVertexNormals();
    this.hillMat = toonMat('#5c7a55', { flatShading: true });
    const hill = new THREE.Mesh(geo, this.hillMat);
    hill.receiveShadow = true;
    hill.castShadow = false;
    hill.name = 'back-hill';
    this.group.add(hill);

    // ---- mountain ridges ----
    const layers: Array<{ z: number; base: number; amp: number; color: string; seed: number; snow: number }> = [
      { z: -68, base: 2.2, amp: 5.4, color: '#3e5f5d', seed: 1.7, snow: 0.85 },
      { z: -88, base: 3.8, amp: 7.4, color: '#4b6c79', seed: 5.1, snow: 0.8 },
      { z: -112, base: 5.4, amp: 9.2, color: '#68899d', seed: 9.4, snow: 0.75 },
    ];
    for (const L of layers) {
      const ridge = this.buildRidge(L.z, L.base, L.amp, L.seed, L.color, 0);
      ridge.name = 'mountain-ridge';
      this.group.add(ridge);
      const cap = this.buildRidgeCap(L.z, L.base, L.amp, L.seed, L.snow);
      cap.name = 'mountain-snowcap';
      this.group.add(cap);
    }
  }

  private ridgeHeight(x: number, base: number, amp: number, seed: number, z: number): number {
    // rolling fbm with a few taller peaks
    const n = fbm2(x * 0.026 + seed * 7.3, seed * 3.1 + z * 0.01, 4);
    const peaks =
      Math.exp(-Math.pow((x + 34) / 15, 2)) * 0.7 +
      Math.exp(-Math.pow((x + 6) / 12, 2)) * 0.55 +
      Math.exp(-Math.pow((x - 24) / 16, 2)) * 0.8 +
      Math.exp(-Math.pow((x - 58) / 18, 2)) * 0.55;
    return base + amp * (0.3 + 0.95 * Math.pow(n, 1.35) + 0.34 * peaks);
  }

  private buildRidge(z: number, base: number, amp: number, seed: number, color: string, _snow: number): THREE.Mesh {
    const xs: number[] = [];
    for (let x = -120; x <= 120; x += 4) xs.push(x);
    const rows: Array<{ dz: number; k: number }> = [
      { dz: 12, k: 0 },
      { dz: 5.5, k: 0.46 },
      { dz: 0.8, k: 0.84 },
      { dz: 0, k: 1.0 },
      { dz: -7, k: 0.86 },
      { dz: -16, k: 0 },
    ];
    const pos: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i];
        const h = this.ridgeHeight(x, base, amp, seed, z);
        const k = rows[r].k;
        let y = k * h;
        // vertical variation per row so facets look natural
        if (k > 0 && k < 1) y += (fbm2(x * 0.11 + r * 2.3, seed * 5.2, 2) - 0.45) * 2.2 * k;
        if (k === 0) y = -2;
        pos.push(x, y, z + rows[r].dz);
      }
    }
    const n = xs.length;
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < n - 1; i++) {
        const a = r * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g = g.toNonIndexed();
    g.computeVertexNormals();
    const mat = toonMat(color, { flatShading: true, side: THREE.DoubleSide });
    this.ridgeMats.push(mat);
    this.ridgeBase.push(new THREE.Color(color));
    return new THREE.Mesh(g, mat);
  }

  private buildRidgeCap(z: number, base: number, amp: number, seed: number, _snow: number): THREE.Mesh {
    const xs: number[] = [];
    for (let x = -120; x <= 120; x += 3.5) xs.push(x);
    const rows: Array<{ dz: number; k: number }> = [
      { dz: 4.4, k: 0.58 },
      { dz: 1.6, k: 0.86 },
      { dz: 0.7, k: 1.0 },
      { dz: -2.2, k: 0.82 },
    ];
    const pos: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i];
        const h = this.ridgeHeight(x, base, amp, seed, z);
        const k = rows[r].k;
        let y = k * h + 0.22;
        if (k < 1) y += (fbm2(x * 0.11 + r * 2.3 + 1.2, seed * 5.2, 2) - 0.45) * 1.6 * k;
        pos.push(x, y, z + rows[r].dz + 0.25);
      }
    }
    const n = xs.length;
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < n - 1; i++) {
        const a = r * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g = g.toNonIndexed();
    g.computeVertexNormals();
    const mat = toonMat('#f2f6ff', {
      flatShading: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    mat.color.set('#eef4ff');
    this.snowCapMats.push(mat);
    const mesh = new THREE.Mesh(g, mat);
    mesh.renderOrder = 1;
    return mesh;
  }

  /* ---------------- pines ---------------- */

  private buildTrees(): void {
    const rng = mulberry32(0x7ee5);
    type Tree = { x: number; z: number; y: number; h: number; r: number };
    const trees: Tree[] = [];
    const addTree = (x: number, z: number, y: number, h: number) => {
      trees.push({ x, z, y, h, r: 0.9 + rng() * 0.45 });
    };
    // hill grove: broad band behind town
    for (let i = 0; i < 34; i++) {
      const x = -46 + rng() * 104;
      const z = -39.5 - rng() * 13.5;
      addTree(x, z, hillHeight(x, z) - 0.15, 4.6 + rng() * 3.8);
    }
    // flat back fringe just behind the roofs
    for (let i = 0; i < 12; i++) {
      const x = -29 + rng() * 76;
      const z = -33.5 - rng() * 3.2;
      addTree(x, z, 1.0, 4.4 + rng() * 3.0);
    }
    // right-hand point by the breakwater
    for (let i = 0; i < 9; i++) {
      const x = 41.2 + rng() * 4.0;
      const z = -11.5 - rng() * 12;
      addTree(x, z, 1.0, 4.2 + rng() * 3.2);
    }
    // a couple by the left headland foot (in front of hill, behind shrine)
    for (let i = 0; i < 4; i++) {
      const x = -31.0 + rng() * 2.4;
      const z = -34.5 - rng() * 3.5;
      addTree(x, z, 1.0, 4.6 + rng() * 2.6);
    }
    // safe-zone gate: never inside the town footprint (x -29..37, z > -33)
    const safe = trees.filter((t) => !(t.x > -30 && t.x < 39 && t.z > -33));

    const trunkGeos: THREE.BufferGeometry[] = [];
    const leafGeos: THREE.BufferGeometry[][] = [[], [], []];
    const leafCols = ['#2f5d4a', '#3a7059', '#28523f'];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();

    for (const t of safe) {
      const trunkH = t.h * 0.46;
      const trunk = new THREE.CylinderGeometry(0.13 * t.r, 0.24 * t.r, trunkH, 6, 1);
      p.set(t.x, t.y + trunkH / 2, t.z);
      m.compose(p, q, s.set(1, 1, 1));
      trunk.applyMatrix4(m);
      trunkGeos.push(trunk);

      // three stacked cones, slight lean/twist
      let baseY = t.y + trunkH * 0.72;
      const tiers = 3;
      for (let k = 0; k < tiers; k++) {
        const f = k / (tiers - 1);
        const r = lerp(1.35, 0.55, f) * t.r;
        const ch = lerp(t.h * 0.42, t.h * 0.3, f);
        const cone = new THREE.ConeGeometry(r, ch, 7, 1, false);
        const twist = rng() * TAU;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist);
        p.set(t.x + (rng() - 0.5) * 0.16, baseY + ch / 2, t.z + (rng() - 0.5) * 0.16);
        m.compose(p, q, s.set(1, 1, 1));
        cone.applyMatrix4(m);
        leafGeos[k].push(cone);
        baseY += ch * 0.52;
      }
    }

    this.trunkMat = toonMat('#6b4a35', { flatShading: true });
    const trunks = new THREE.Mesh(mergeGeometries(trunkGeos)!, this.trunkMat);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    trunks.name = 'pine-trunks';
    this.group.add(trunks);

    for (let k = 0; k < 3; k++) {
      if (!leafGeos[k].length) continue;
      const mat = toonMat(leafCols[k], { flatShading: true });
      this.foliageMats.push(mat);
      this.foliageBase.push(new THREE.Color(leafCols[k]));
      const mesh = new THREE.Mesh(mergeGeometries(leafGeos[k])!, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `pine-foliage-${k}`;
      this.group.add(mesh);
      addOutline(mesh, 0.085);
    }
  }

  /* ---------------- rocks ---------------- */

  private buildRocks(): void {
    const rng = mulberry32(0x20c4);
    const geos: THREE.BufferGeometry[] = [];
    const addRock = (x: number, y: number, z: number, r: number, squash = 0.7) => {
      const g = new THREE.IcosahedronGeometry(r, 0);
      // squash + jitter vertices for chunky faceted rocks
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(
          i,
          pos.getX(i) * (0.8 + rng() * 0.5),
          pos.getY(i) * squash * (0.8 + rng() * 0.35),
          pos.getZ(i) * (0.8 + rng() * 0.5),
        );
      }
      g.computeVertexNormals();
      const m = new THREE.Matrix4().makeRotationY(rng() * TAU);
      m.setPosition(x, y, z);
      g.applyMatrix4(m);
      geos.push(g);
    };
    // right point shoreline
    const pointRocks: Array<[number, number, number, number]> = [
      [41.2, 0.55, -8.8, 1.5],
      [42.6, 0.7, -9.6, 1.8],
      [44.2, 0.55, -8.6, 1.6],
      [45.6, 0.7, -9.4, 1.7],
      [46.8, 0.35, -8.9, 1.4],
      [43.3, 0.35, -8.2, 1.1],
      [45.0, 0.3, -8.15, 1.2],
      [47.3, 0.45, -11.0, 1.9],
      [46.2, 1.0, -14.2, 1.8],
      [45.4, 0.8, -17.5, 1.6],
      [46.6, 1.2, -21.0, 2.0],
      [47.0, 0.9, -26.5, 1.8],
      [40.4, 0.35, -9.3, 0.9],
      [41.5, 0.4, -10.6, 1.0],
    ];
    for (const [x, y, z, r] of pointRocks) addRock(x, y, z, r, 0.68);
    // a few boulders at the foot of the hill / town edges
    for (let i = 0; i < 10; i++) {
      const x = -31.5 + rng() * 4;
      const z = -30 - rng() * 6;
      addRock(x, 0.7 + rng() * 0.25, z, 0.6 + rng() * 0.7, 0.6);
    }
    // rocks along the back hill foot, partly tucked behind pines
    for (let i = 0; i < 8; i++) {
      const x = 38.5 + rng() * 5;
      const z = -31 - rng() * 5;
      addRock(x, 1.0, z, 0.7 + rng() * 0.8, 0.7);
    }
    const mat = toonMat('#8f908c', { flatShading: true });
    const rocks = new THREE.Mesh(mergeGeometries(geos)!, mat);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.name = 'shore-rocks';
    this.group.add(rocks);
    addOutline(rocks, 0.075);
  }

  /* ---------------- snow blanket + puddles ---------------- */

  private buildSnowAndPuddles(snowTex: THREE.Texture): void {
    // snow blankets on promenade, road and town ground
    const makeBlanket = (w: number, d: number, x: number, z: number, y: number, rx: number, ry: number) => {
      const tex = snowTex.clone();
      tex.needsUpdate = true;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(rx, ry);
      const mat = toonMat('#ffffff', {
        map: tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      mesh.visible = false;
      this.snowMats.push(mat);
      this.snowMeshes.push(mesh);
      this.group.add(mesh);
      return mesh;
    };
    // promenade (also covers the quay cap)
    makeBlanket(X1 - X0, Math.abs(PROM_BACK_Z - (QUAY_Z + 0.09)), (X0 + X1) / 2, (PROM_BACK_Z + QUAY_Z + 0.09) / 2, Y + 0.045, 9, 0.8);
    // street
    makeBlanket(X1 - X0, ROAD_Z1 - ROAD_Z0, (X0 + X1) / 2, (ROAD_Z0 + ROAD_Z1) / 2, Y + 0.05, 9, 0.7);
    // town ground behind promenade
    makeBlanket(X1 - X0, Math.abs(PROM_BACK_Z - TOWN_BACK_Z), (X0 + X1) / 2, (PROM_BACK_Z + TOWN_BACK_Z) / 2, Y + 0.02, 9, 8);

    // puddles: irregular flat discs mirroring the sky
    this.puddleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#33465a'),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      fog: true,
    });
    this.puddleMat.polygonOffset = true;
    this.puddleMat.polygonOffsetFactor = -1;
    this.puddleMat.polygonOffsetUnits = -1;
    const puddleGeos: THREE.BufferGeometry[] = [];
    const spots: Array<[number, number, number, number, number]> = [
      // x, z, rx, rz, y
      [-17.6, -9.2, 1.5, 0.42, Y + 0.028],
      [-9.9, -9.55, 1.2, 0.36, Y + 0.028],
      [5.7, -9.1, 1.8, 0.4, Y + 0.028],
      [15.5, -9.6, 1.35, 0.38, Y + 0.028],
      [26.0, -8.9, 1.7, 0.4, Y + 0.028],
      [36.6, -9.4, 1.25, 0.36, Y + 0.028],
      [-13.2, -17.45, 2.0, 0.52, Y + 0.03],
      [1.2, -17.55, 1.7, 0.5, Y + 0.03],
      [11.0, -17.5, 2.2, 0.5, Y + 0.03],
      [22.5, -17.6, 1.6, 0.46, Y + 0.03],
      [33.0, -17.45, 2.0, 0.5, Y + 0.03],
      [-2.5, -9.0, 1.1, 0.34, Y + 0.028],
    ];
    const rng = mulberry32(0x9d0);
    for (const [x, z, rx, rz, y] of spots) {
      const seg = 18;
      const g = new THREE.CircleGeometry(1, seg);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 1; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const k = 0.82 + 0.3 * fbm2(px * 2.1 + x, py * 2.1 + z, 2);
        pos.setXY(i, px * k * rx, py * k * rz);
      }
      g.rotateX(-Math.PI / 2);
      g.translate(x, y, z);
      puddleGeos.push(g);
    }
    this.puddleMesh = new THREE.Mesh(mergeGeometries(puddleGeos)!, this.puddleMat);
    this.puddleMesh.name = 'puddles';
    this.puddleMesh.visible = false;
    this.puddleMesh.renderOrder = 3;
    this.puddleMesh.frustumCulled = false;
    this.group.add(this.puddleMesh);

    // snow sitting on the quay cap (thin line, same material family)
    this.capSnowMat = toonMat('#f4f7ff', { transparent: true, opacity: 0, depthWrite: false });
    const capSnow = new THREE.Mesh(new THREE.BoxGeometry(X1 - X0, 0.04, 0.28), this.capSnowMat);
    capSnow.position.set((X0 + X1) / 2, Y + 0.05, QUAY_Z - 0.07);
    capSnow.visible = false;
    this.capSnowMesh = capSnow;
    this.group.add(capSnow);
  }

  /* ---------------- per-frame weather response ---------------- */

  update(env: Environment, time: number, _dt: number): void {
    const wet = env.wetness;
    const snow = clamp(env.snowCover, 0, 1);

    // wet ground darkens a little and cools; snow leaves ground mostly pale
    const wetK = 1 - 0.26 * wet;
    this.paversMat.color.setRGB(wetK, wetK * (1 - 0.015 * wet), wetK * (1 + 0.02 * wet));
    this.roadMat.color.setRGB(wetK * 0.96, wetK * 0.97, wetK * 1.03);
    this.groundMat.color.setRGB(1 - 0.14 * wet, 1 - 0.12 * wet, 1 - 0.1 * wet);
    this.wallMat.color.setRGB(1 - 0.2 * wet, 1 - 0.17 * wet, 1 - 0.14 * wet);
    this.hillMat.color.set('#5c7a55');
    if (snow > 0.01) {
      this.hillMat.color.lerp(_snowCol, snow * 0.5);
      this.groundMat.color.lerp(_snowCol, snow * 0.28);
    }

    // pines get a little frost
    for (let i = 0; i < this.foliageMats.length; i++) {
      this.foliageMats[i].color.copy(this.foliageBase[i]);
      if (snow > 0.01) this.foliageMats[i].color.lerp(_snowCol, snow * 0.36);
    }
    this.trunkMat.color.set('#6b4a35');
    if (snow > 0.01) this.trunkMat.color.lerp(_snowCol, snow * 0.2);

    // snow blankets
    const snowOn = snow > 0.02;
    for (let i = 0; i < this.snowMats.length; i++) {
      this.snowMats[i].opacity = snowOn ? clamp(snow * 1.05, 0, 0.97) : 0;
      this.snowMeshes[i].visible = snowOn;
    }
    this.capSnowMat.opacity = snow > 0.02 ? clamp(snow * 1.05, 0, 0.97) : 0;
    this.capSnowMesh.visible = snow > 0.02;

    // puddles: wet & not snowed over
    const puddle = clamp(wet * (1 - snow * 1.4), 0, 1) * (1 - env.snow * 0.8);
    this.puddleMat.opacity = puddle * 0.46;
    this.puddleMesh.visible = puddle > 0.03;
    // mirror the sky / sea colours in the puddles
    _tmpCol.copy(env.seaDeep).lerp(env.horizon, 0.42);
    this.puddleMat.color.copy(_tmpCol);

    // waterline shimmer at the foot of the quay wall
    this.waterStainMat.opacity = 0.14 + 0.12 * env.waveAmp * 0.5 + 0.08 * snow;
    this.waterStainMat.color.copy(env.seaFoam).lerp(env.horizon, 0.35);

    // mountain snowcaps + frosty ridge tint
    const capA = clamp(snow * 1.25, 0, 0.94);
    for (let i = 0; i < this.snowCapMats.length; i++) {
      this.snowCapMats[i].opacity = capA * (i === 0 ? 0.78 : i === 1 ? 0.86 : 0.9);
      this.ridgeMats[i].color.copy(this.ridgeBase[i]);
      if (snow > 0.01) this.ridgeMats[i].color.lerp(_snowCol, snow * 0.42);
    }
    // keep a tiny animation hook available (mist drift etc. reserved)
    void time;
  }
}

const _snowCol = new THREE.Color('#e9eefb');
const _tmpCol = new THREE.Color();

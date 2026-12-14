/**
 * Sky: gradient dome with sun/moon/stars, drifting toon cumulus clouds and distant
 * sea islands. All colours come from the shared Environment, so time-of-day and
 * weather changes are automatic.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment } from '../core/env';
import { clamp, fbm2, lerp, mulberry32, smoothstep, TAU } from '../core/utils';

/* ------------------------------------------------------------------ */
/* Dome shader                                                         */
/* ------------------------------------------------------------------ */

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uHaze;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunDisk;
  uniform vec3 uMoonDisk;
  uniform float uStarAlpha;
  uniform float uMoonAlpha;
  uniform float uFogAmount;
  uniform float uSunVis;
  uniform float uTime;

  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float starField(vec3 d, float t) {
    vec2 sph = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0)));
    vec2 uv = sph * vec2(52.0, 34.0);
    vec2 cell = floor(uv);
    vec2 f = fract(uv) - 0.5;
    float h = hash21(cell);
    float present = step(0.88, h);
    vec2 off = vec2(hash21(cell + 1.7), hash21(cell + 3.1)) - 0.5;
    float dd = length(f - off * 0.55);
    float size = 0.045 + 0.055 * hash21(cell + 7.3);
    float core = 1.0 - smoothstep(0.0, size, dd);
    float tw = 0.62 + 0.38 * sin(t * (1.4 + h * 3.2) + h * 41.0);
    return present * core * tw;
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;

    // Base vertical gradient: warm band hugging the horizon, rich sky above it.
    float skyT = smoothstep(0.0, 0.155, y);
    vec3 col = mix(uHorizon, uZenith, skyT);
    // subtle violet mid-band for a painterly transition
    vec3 midBand = mix(uHorizon, uZenith, 0.62) * vec3(1.06, 0.86, 1.02);
    col = mix(col, midBand, 0.42 * exp(-pow((y - 0.085) / 0.075, 2.0)));

    // Warm / bright haze hugging the horizon
    float hazeBand = exp(-max(y, 0.0) * 12.0);
    col = mix(col, uHaze, hazeBand * 0.42);

    // Under-horizon: darkened haze (mostly hidden by sea)
    if (y < 0.0) {
      col = mix(uHorizon, uHaze * 0.72, 1.0 - smoothstep(-0.25, 0.0, y));
    }

    // ---- stars ----
    float starHorizon = smoothstep(0.015, 0.22, y);
    float stars = starField(d, uTime) * starHorizon;
    col += vec3(0.82, 0.88, 1.0) * stars * uStarAlpha * 1.45;
    // a couple of brighter stars
    vec2 bigUv = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * vec2(9.0, 7.0);
    float bh = hash21(floor(bigUv));
    vec2 bf = fract(bigUv) - 0.5 - (vec2(hash21(floor(bigUv) + 2.3), hash21(floor(bigUv) + 5.1)) - 0.5) * 0.5;
    float bigStar = (1.0 - smoothstep(0.0, 0.035, length(bf))) * step(0.82, bh) * starHorizon;
    bigStar *= 0.7 + 0.3 * sin(uTime * 2.1 + bh * 30.0);
    col += vec3(1.0, 0.9, 0.75) * bigStar * uStarAlpha * 2.2;

    // ---- moon ----
    float moonDot = clamp(dot(d, uMoonDir), -1.0, 1.0);
    float moonAng = acos(moonDot);
    float moonRad = 0.024;
    float moonDisk = 1.0 - smoothstep(moonRad * 0.86, moonRad * 1.08, moonAng);
    float mSea = sin(d.x * 62.0 + 1.1) * sin(d.y * 71.0 - 0.3) * sin(d.z * 57.0 + 2.1);
    float crater = 0.82 + 0.18 * mSea;
    col = mix(col, uMoonDisk * (1.7 * crater), moonDisk * uMoonAlpha);
    col += uMoonDisk * (pow(max(moonDot, 0.0), 200.0) * 0.15 + pow(max(moonDot, 0.0), 26.0) * 0.026 + pow(max(moonDot, 0.0), 5.0) * 0.006) * uMoonAlpha;

    // ---- sun ----
    float sunDot = clamp(dot(d, uSunDir), -1.0, 1.0);
    float sunAng = acos(sunDot);
    // sun looks larger near the horizon (stylised)
    float sunRad = mix(0.034, 0.023, smoothstep(0.0, 0.45, uSunDir.y));
    float sunDisk = 1.0 - smoothstep(sunRad * 0.84, sunRad * 1.05, sunAng);
    vec3 sunCore = uSunDisk * 1.85 + vec3(0.12, 0.08, 0.04);
    col = mix(col, sunCore, sunDisk * uSunVis);
    col += uSunDisk * (pow(max(sunDot, 0.0), 220.0) * 0.7 + pow(max(sunDot, 0.0), 26.0) * 0.17 + pow(max(sunDot, 0.0), 6.0) * 0.05) * uSunVis;

    // Sun-side horizon glow (strongest at sunrise / sunset)
    vec2 sunAz = normalize(uSunDir.xz + vec2(1e-4));
    vec2 dirAz = normalize(d.xz + vec2(1e-4));
    float az = max(dot(sunAz, dirAz), 0.0);
    float glowBand = exp(-max(y, 0.0) * 6.5);
    float glow = pow(az, 5.0) * glowBand;
    col = mix(col, uSunDisk * 1.05, glow * 0.36 * uSunVis);

    // ---- fog / weather wash ----
    float fogBand = exp(-max(y, 0.0) * 4.2);
    col = mix(col, uFogColor, clamp(uFogAmount * (0.3 + 0.68 * fogBand), 0.0, 0.94));

    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/* Cloud material                                                      */
/* ------------------------------------------------------------------ */

const CLOUD_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vW;
  void main() {
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const _islandInk = new THREE.Color('#2f3a58');

const CLOUD_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uLit;
  uniform vec3 uShade;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform vec3 uCameraPos;
  uniform float uFogDensity;
  uniform float uFogAmount;
  uniform float uOpacity;
  varying vec3 vN;
  varying vec3 vW;

  void main() {
    vec3 n = normalize(vN);
    float ndl = dot(n, uSunDir);
    // two-tone cel shading with a soft-ish terminator
    float band = smoothstep(-0.22, 0.16, ndl);
    vec3 col = mix(uShade, uLit, band);
    // soft silver rim on the sun side
    float rim = pow(1.0 - max(dot(n, normalize(uCameraPos - vW)), 0.0), 2.0);
    col += uLit * rim * smoothstep(-0.1, 0.6, ndl) * 0.14;
    // under-side gets slightly more shade
    col *= mix(0.88, 1.0, smoothstep(-0.6, 0.2, n.y));

    float dist = length(vW - uCameraPos);
    float fog = 1.0 - exp(-pow(dist * uFogDensity * 0.75, 2.0));
    col = mix(col, uFogColor, clamp(fog + uFogAmount * 0.35, 0.0, 0.95));

    gl_FragColor = vec4(max(col, 0.0), uOpacity);
  }
`;

/* ------------------------------------------------------------------ */
/* SkySystem                                                           */
/* ------------------------------------------------------------------ */

interface CloudDef {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  threshold: number;
  speed: number;
  x0: number;
  y: number;
  z: number;
}

export class SkySystem {
  readonly group = new THREE.Group();
  private dome: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;
  private clouds: CloudDef[] = [];
  private islandMat: THREE.MeshBasicMaterial;
  private islandGroup = new THREE.Group();
  private time = 0;

  constructor() {
    this.group.name = 'sky';

    // ---- dome ----
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color('#2c7ad6') },
        uHorizon: { value: new THREE.Color('#bfe4f5') },
        uHaze: { value: new THREE.Color('#d6eef8') },
        uFogColor: { value: new THREE.Color('#cfe9f4') },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
        uSunDisk: { value: new THREE.Color('#fffbe8') },
        uMoonDisk: { value: new THREE.Color('#eaf1ff') },
        uStarAlpha: { value: 0 },
        uMoonAlpha: { value: 0 },
        uFogAmount: { value: 0 },
        uSunVis: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 28), this.domeMat);
    this.dome.scale.setScalar(500);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;
    this.dome.userData.noOutline = true;
    this.group.add(this.dome);

    // ---- island silhouettes on the sea horizon ----
    this.islandMat = new THREE.MeshBasicMaterial({ color: 0x6f8da6, fog: false, side: THREE.DoubleSide });
    this.islandMat.toneMapped = false;
    this.buildIslands();
    this.group.add(this.islandGroup);

    // ---- clouds ----
    this.buildClouds();
  }

  private buildClouds(): void {
    const rng = mulberry32(20261214);
    // A small library of puff sphere geometries (slightly irregular) merged per cloud.
    const puffGeo = new THREE.SphereGeometry(1, 14, 10);
    const COUNT = 17;
    for (let ci = 0; ci < COUNT; ci++) {
      const puffs = 5 + Math.floor(rng() * 4);
      const geos: THREE.BufferGeometry[] = [];
      const length = 10 + rng() * 9;
      for (let i = 0; i < puffs; i++) {
        const u = puffs === 1 ? 0.5 : i / (puffs - 1);
        const t = u * 2 - 1;
        const size = (1 - t * t * 0.72) * (6.4 + rng() * 3.8);
        const g = puffGeo.clone();
        const m = new THREE.Matrix4();
        const px = t * length + (rng() - 0.5) * 2.4;
        const py = (rng() - 0.5) * 2.2 + (1 - Math.abs(t)) * 2.6;
        const pz = (rng() - 0.5) * 5.0;
        m.compose(
          new THREE.Vector3(px, py, pz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * TAU, 0)),
          new THREE.Vector3(size * (1.05 + rng() * 0.3), size * (0.58 + rng() * 0.16), size * (0.85 + rng() * 0.35)),
        );
        g.applyMatrix4(m);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false)!;
      geos.forEach((g) => g.dispose());
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uLit: { value: new THREE.Color('#ffffff') },
          uShade: { value: new THREE.Color('#c2c8dc') },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uFogColor: { value: new THREE.Color('#cfe9f4') },
          uCameraPos: { value: new THREE.Vector3() },
          uFogDensity: { value: 0.0025 },
          uFogAmount: { value: 0 },
          uOpacity: { value: 0 },
        },
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        fog: false,
        side: THREE.FrontSide,
      });
      const mesh = new THREE.Mesh(merged, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.userData.noOutline = true;
      // spread mostly across the inland sky (-z) and the flanks; a few over the sea (+z)
      const x = (rng() * 2 - 1) * 230;
      const z = rng() < 0.26 ? 40 + rng() * 110 : -200 + rng() * 190;
      const y = 34 + rng() * 34;
      const s = 0.8 + rng() * 0.8;
      mesh.scale.setScalar(s);
      mesh.position.set(x, y, z);
      mesh.rotation.y = (rng() - 0.5) * 0.5;
      const threshold = 0.02 + (ci / COUNT) * 0.96;
      this.clouds.push({ mesh, material, threshold, speed: 0.7 + rng() * 1.2, x0: x, y, z });
      this.group.add(mesh);
    }
    puffGeo.dispose();
  }

  private buildIslands(): void {
    // Layered painterly island silhouettes along the seaward horizon (like a woodblock print).
    // Each card is placed far out and turned to face the harbor so it reads as a distant landmass.
    const defs: Array<[number, number, number, number, number]> = [
      // [x, z, width, height, seed] — strung across the sunset / moon sea horizon (WSW)
      [-315, 78, 150, 19, 1.2],
      [-282, 142, 200, 27, 4.4],
      [-212, 190, 140, 18, 7.1],
      [-430, 122, 180, 16, 9.3],
      [-170, 64, 78, 9, 3.3],
      // flanks for orbiting cameras
      [150, 345, 210, 24, 11.7],
      [-470, -6, 170, 20, 13.2],
      [460, 95, 170, 23, 15.8],
      [-540, 270, 210, 21, 18.4],
    ];
    const geoFor = (w: number, h: number, seed: number): THREE.BufferGeometry => {
      const seg = 56;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= seg; i++) {
        const u = i / seg;
        const x = (u - 0.5) * w;
        let prof = Math.pow(Math.sin(Math.PI * u), 0.52) * (0.42 + 0.58 * fbm2(u * 4.2 + seed, seed * 2.3, 3));
        // a few distinct peaks so the silhouette reads as a mountainous island
        prof += 0.55 * Math.exp(-Math.pow((u - 0.36) / 0.09, 2));
        prof += 0.42 * Math.exp(-Math.pow((u - 0.63) / 0.075, 2));
        prof += 0.24 * Math.exp(-Math.pow((u - 0.82) / 0.06, 2));
        prof = Math.max(0, Math.min(1.25, prof));
        pos.push(x, -3, 0, x, h * prof - 0.4, 0);
        if (i < seg) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    for (const [x, z, w, h, seed] of defs) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = Math.atan2(-x, -z) + (seed % 0.17) - 0.08;
      const backMat = this.islandMat;
      const main = new THREE.Mesh(geoFor(w, h, seed), backMat);
      main.frustumCulled = false;
      main.userData.noOutline = true;
      g.add(main);
      // a lower nearer shoulder for depth (slightly in front, to the side)
      const front = new THREE.Mesh(geoFor(w * 0.62, h * 0.62, seed + 5.7), backMat);
      front.position.set(w * 0.16, -0.4, 2.2);
      front.frustumCulled = false;
      front.userData.noOutline = true;
      g.add(front);
      this.islandGroup.add(g);
    }
  }

  /** Per-frame update; `camera` is used to keep the dome centred and fog the clouds. */
  update(env: Environment, time: number, dt: number, camera: THREE.Camera): void {
    this.time = time;
    const u = this.domeMat.uniforms;
    u.uZenith.value.copy(env.zenith);
    u.uHorizon.value.copy(env.horizon);
    u.uHaze.value.copy(env.haze);
    u.uFogColor.value.copy(env.fogColor);
    u.uSunDir.value.copy(env.sunDir);
    u.uMoonDir.value.copy(env.moonDir);
    u.uSunDisk.value.copy(env.sunDisk);
    u.uMoonDisk.value.copy(env.moonDisk);
    u.uStarAlpha.value = env.starAlpha;
    u.uFogAmount.value = env.fogAmount;

    // sun / moon visibility
    const sunUp = smoothstep(-0.09, 0.03, env.sunDir.y);
    u.uSunVis.value = sunUp;
    const overcast = clamp((env.cloudAmount - 0.2) / 0.75 + env.fogAmount * 0.45 + env.rain * 0.15, 0, 1);
    const moonUp = smoothstep(-0.05, 0.05, env.moonDir.y);
    u.uMoonAlpha.value = moonUp * clamp(1 - 0.82 * overcast, 0, 1) * (1 - 0.6 * env.fogAmount);
    u.uTime.value = time;

    this.dome.position.copy(camera.position);

    // islands: silhouette colour follows the horizon and fades into fog
    const base = this.islandMat.color.copy(env.horizon).lerp(env.fogColor, 0.45).multiplyScalar(0.24);
    base.r *= 0.8;
    base.g *= 0.9;
    base.b *= 1.18;
    base.lerp(_islandInk, 0.64);
    const hide = clamp((env.fogDensity - 0.0028) * 88 + env.fogAmount * 0.3 + env.rain * 0.12, 0, 1);
    base.lerp(env.fogColor, hide * 0.92);

    // clouds
    const coverage = clamp(env.cloudAmount * 1.08, 0, 1);
    const camPos = camera.position;
    for (const c of this.clouds) {
      const vis = smoothstep(c.threshold - 0.09, c.threshold + 0.1, coverage);
      c.mesh.visible = vis > 0.015;
      if (!c.mesh.visible) continue;
      const uu = c.material.uniforms;
      uu.uLit.value.copy(env.cloudLit);
      uu.uShade.value.copy(env.cloudShade);
      uu.uSunDir.value.copy(env.sunDir.y > 0.02 ? env.sunDir : env.moonDir);
      uu.uFogColor.value.copy(env.fogColor);
      uu.uCameraPos.value.copy(camPos);
      uu.uFogDensity.value = env.fogDensity;
      uu.uFogAmount.value = env.fogAmount + env.rain * 0.25 + env.snow * 0.2;
      // fade cloud opacity when dark/overcast so silhouettes don't pop
      uu.uOpacity.value = vis * 0.93 * (1 - 0.25 * env.fogAmount) * (1 - 0.5 * env.night);
      // drift with wind
      c.x0 += dt * c.speed * (0.35 + env.wind * 2.6);
      if (c.x0 > 260) c.x0 -= 520;
      c.mesh.position.x = c.x0;
      c.mesh.position.y = c.y + Math.sin(time * 0.12 + c.z * 0.01) * 0.8;
    }
  }
}

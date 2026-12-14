/**
 * Stylised cel-shaded sea: painterly banded water, wavy foam along the quay /
 * pier / headland, sparkle path that follows the sun or moon, and warm lamp
 * reflections near the shore at night.
 */
import * as THREE from 'three';
import type { Environment } from '../core/env';
import { LAYOUT } from '../core/config';

const SEA_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SEA_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform vec3 uGlintDir;
  uniform vec3 uGlintColor;
  uniform float uGlintStrength;
  uniform vec3 uLampColor;
  uniform float uLampGlow;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoam;
  uniform vec3 uHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uWaveAmp;
  uniform float uWind;
  uniform float uRain;
  uniform float uFogAmount;
  uniform vec3 uHeadland; // x, z, radius
  uniform vec2 uPierCenter;
  uniform vec2 uPierHalf;
  uniform vec2 uHeadCenter;
  uniform vec2 uHeadHalf;

  varying vec3 vWorld;

  float seaHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float seaNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = seaHash(i);
    float b = seaHash(i + vec2(1.0, 0.0));
    float c = seaHash(i + vec2(0.0, 1.0));
    float d = seaHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float seaFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * seaNoise(p);
      p = p * 2.03 + vec2(17.1, 9.2);
      a *= 0.5;
    }
    return v / 0.875;
  }

  float boxEdge(vec2 p, vec2 center, vec2 halfSize) {
    return max(abs(p.x - center.x) - halfSize.x, abs(p.y - center.y) - halfSize.y);
  }

  void main() {
    vec2 p = vWorld.xz;
    float t = uTime;
    float wind = uWaveAmp;
    vec3 V = normalize(uCameraPos - vWorld);

    // ---------- base gradient: shallow near shore & headland ----------
    float shoreDist = max(p.y + 8.0, 0.0);
    float shallow = exp(-shoreDist * 0.09);
    float hd = length(p - uHeadland.xy) - uHeadland.z;
    shallow = max(shallow, exp(-max(hd, 0.0) * 0.22) * 0.95);
    vec3 col = mix(uDeep, uShallow, clamp(0.14 + shallow * 0.9, 0.0, 1.0));

    // ---------- moving painterly patches ----------
    float n1 = seaFbm(p * 0.034 + vec2(t * 0.022 * wind, -t * 0.015 * wind));
    float n2 = seaFbm(p * 0.082 + vec2(-t * 0.050 * wind, t * 0.034 * wind) + n1 * 0.65);

    float trough = smoothstep(0.46, 0.5, n2);
    float crest = smoothstep(0.58, 0.62, n2);
    col = mix(col, col * 0.84, trough * 0.55);
    col = mix(col, uShallow * 1.16 + uDeep * 0.04, crest * 0.42);

    // thin flowing contour ribbons (toon wave lines)
    float rib1 = 1.0 - smoothstep(0.0, 0.018, abs(n2 - 0.64));
    float rib2 = 1.0 - smoothstep(0.0, 0.014, abs(n1 - 0.53));
    float ribFade = smoothstep(0.07, 0.34, V.y);
    col = mix(col, uFoam, rib1 * 0.12 * (0.45 + 0.55 * wind) * ribFade);
    col = mix(col, uFoam, rib2 * 0.08 * (0.4 + 0.6 * wind) * ribFade);

    // ---------- Fresnel sheen toward the horizon ----------
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
    col = mix(col, uHorizon * 0.78 + uShallow * 0.22, fres * 0.26);

    // ---------- foam ----------
    float amp = 0.45 + 0.34 * wind + 0.16 * uRain;

    // shore along the quay (z = -8)
    float edge = 0.62 + 0.4 * sin(p.x * 0.62 + t * 1.35) + 0.26 * sin(p.x * 1.31 - t * 2.0 + 1.4) + 0.18 * sin(p.x * 2.9 + t * 2.6);
    float shoreFoam = 1.0 - smoothstep(edge - 0.14, edge + 0.16, shoreDist);
    float lineDist = abs(shoreDist - (edge + 0.68 + 0.24 * sin(p.x * 1.9 - t * 1.7)));
    float shoreLine = 1.0 - smoothstep(0.0, 0.13, lineDist);
    float foam = max(shoreFoam * 0.88, shoreLine * 0.72);

    // headland ring
    float ha = atan(p.y - uHeadland.y, p.x - uHeadland.x);
    float hw = uHeadland.z + 0.55 + 0.55 * sin(ha * 7.0 + t * 1.3);
    float hfoam = (1.0 - smoothstep(hw + 0.2, hw + 1.9, hd)) * smoothstep(hw - 0.75, hw + 0.15, hd);
    float hline = 1.0 - smoothstep(0.0, 0.2, abs(hd - (hw + 2.9 + 0.35 * sin(ha * 5.0 - t * 1.6))));
    foam = max(foam, max(hfoam, hline * 0.72));

    // pier + pier head edges
    float dPier = boxEdge(p, uPierCenter, uPierHalf);
    float dHead = boxEdge(p, uHeadCenter, uHeadHalf);
    float wob = 0.16 * sin(p.x * 1.4 + p.y * 0.8 + t * 1.9) + 0.12 * sin(p.x * 2.3 - p.y * 1.6 - t * 2.4);
    float pfoam = smoothstep(-0.08, 0.32, dPier + wob) * (1.0 - smoothstep(0.5, 1.45, dPier + wob));
    float hfoam2 = smoothstep(-0.08, 0.32, dHead + wob) * (1.0 - smoothstep(0.5, 1.45, dHead + wob));
    foam = max(foam, max(pfoam, hfoam2) * 0.86);

    // foam only in front of the quay (avoid foam painted underneath the land)
    foam *= smoothstep(-8.6, -8.0, p.y);

    foam = clamp(foam * amp, 0.0, 1.0);
    col = mix(col, mix(uFoam, uShallow * 0.35 + uFoam * 0.65, 0.25 * (1.0 - foam)), foam * 0.86);

    // ---------- sun / moon glitter path ----------
    float gx = cos(p.x * 0.42 + p.y * 0.21 + t * 1.15) * 0.55
             + cos(p.x * 1.02 - p.y * 0.56 + t * 1.7) * 0.28
             + cos(p.x * 2.1 + p.y * 1.3 - t * 2.4) * 0.12;
    float gz = cos(p.y * 0.48 - p.x * 0.23 + t * 0.95) * 0.55
             + cos(p.y * 1.15 + p.x * 0.62 - t * 1.5) * 0.28
             + cos(p.y * 2.3 - p.x * 1.2 + t * 2.2) * 0.12;
    vec3 N = normalize(vec3(-gx * 0.2 * wind, 1.0, -gz * 0.2 * wind));
    vec3 R = reflect(-V, N);
    float spec = pow(max(dot(R, uGlintDir), 0.0), 20.0);
    vec3 R0 = reflect(-V, vec3(0.0, 1.0, 0.0));
    float path = pow(max(dot(R0, uGlintDir), 0.0), 64.0);
    float pathSoft = pow(max(dot(R0, uGlintDir), 0.0), 10.0);
    float sparkle = smoothstep(0.3, 0.64, spec);
    float dots = smoothstep(0.86, 0.94, seaNoise(p * 5.2 + vec2(t * 2.2, -t * 1.5)));
    dots *= smoothstep(0.06, 0.42, path);
    float glint = (sparkle * 0.2 + dots * 0.85 * path + pathSoft * 0.085) * uGlintStrength;
    col += uGlintColor * glint;

    // ---------- warm lamp spill near the quay ----------
    float nearQ = exp(-max(p.y + 8.0, 0.0) * 0.24);
    float shimmer = 0.55 + 0.45 * sin(p.x * 1.7 + p.y * 0.8 + t * 2.0 + sin(p.x * 0.6) * 2.0);
    col += uLampColor * uLampGlow * nearQ * 0.2 * shimmer;

    // ---------- distance fog / horizon blend ----------
    float dist = length(vWorld.xz - uCameraPos.xz);
    float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    float horizonF = smoothstep(110.0, 560.0, dist);
    vec3 farCol = mix(uHorizon * 0.86 + uFogColor * 0.14, uFogColor, 0.35 + 0.4 * uFogAmount);
    col = mix(col, farCol, clamp(max(fogF, horizonF * 0.94), 0.0, 1.0));

    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }
`;

export class SeaSystem {
  readonly mesh: THREE.Mesh;
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private time = 0;

  constructor() {
    this.group.name = 'sea';
    const uniforms = {
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uGlintDir: { value: new THREE.Vector3(0, 1, 0) },
      uGlintColor: { value: new THREE.Color('#fff4d0') },
      uGlintStrength: { value: 1.0 },
      uLampColor: { value: new THREE.Color('#ffb45c') },
      uLampGlow: { value: 0 },
      uDeep: { value: new THREE.Color('#1a5fa8') },
      uShallow: { value: new THREE.Color('#3fb2c8') },
      uFoam: { value: new THREE.Color('#f8fcff') },
      uHorizon: { value: new THREE.Color('#bfe4f5') },
      uFogColor: { value: new THREE.Color('#cfe9f4') },
      uFogDensity: { value: 0.0025 },
      uWaveAmp: { value: 1.0 },
      uWind: { value: 0.3 },
      uRain: { value: 0 },
      uFogAmount: { value: 0 },
      uHeadland: { value: new THREE.Vector3(LAYOUT.headland.x, LAYOUT.headland.z, LAYOUT.headland.radius) },
      uPierCenter: { value: new THREE.Vector2(LAYOUT.pier.centerX, (LAYOUT.pier.startZ + LAYOUT.pier.endZ) / 2) },
      uPierHalf: { value: new THREE.Vector2(LAYOUT.pier.halfW + 0.15, (LAYOUT.pier.endZ - LAYOUT.pier.startZ) / 2) },
      uHeadCenter: { value: new THREE.Vector2(LAYOUT.pier.centerX, (LAYOUT.pier.headStartZ + LAYOUT.pier.headEndZ) / 2) },
      uHeadHalf: { value: new THREE.Vector2(LAYOUT.pier.headHalfW + 0.15, (LAYOUT.pier.headEndZ - LAYOUT.pier.headStartZ) / 2) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SEA_VERT,
      fragmentShader: SEA_FRAG,
      side: THREE.FrontSide,
      depthWrite: true,
      depthTest: true,
      fog: false,
    });
    const geo = new THREE.PlaneGeometry(1400, 1400, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.y = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false;
    this.mesh.castShadow = false;
    this.mesh.userData.noOutline = true;
    this.mesh.renderOrder = -5;
    this.group.add(this.mesh);
  }

  update(env: Environment, time: number, camera: THREE.Camera): void {
    this.time = time;
    const u = this.mat.uniforms;
    u.uTime.value = time;
    u.uCameraPos.value.copy(camera.position);
    u.uDeep.value.copy(env.seaDeep);
    u.uShallow.value.copy(env.seaShallow);
    u.uFoam.value.copy(env.seaFoam);
    u.uHorizon.value.copy(env.horizon);
    u.uFogColor.value.copy(env.fogColor);
    u.uFogDensity.value = env.fogDensity;
    u.uWaveAmp.value = env.waveAmp;
    u.uWind.value = env.wind;
    u.uRain.value = env.rain;
    u.uFogAmount.value = env.fogAmount;
    u.uGlintColor.value.copy(env.glintColor);
    u.uGlintStrength.value = env.glintStrength * (0.8 - 0.25 * env.daylight);
    u.uLampGlow.value = env.lampGlow;
    // glint follows the sun by day, the moon by night
    const useSun = env.sunDir.y > 0.015 && env.sunIntensity > 0.15;
    u.uGlintDir.value.copy(useSun ? env.sunDir : env.moonDir);
  }
}

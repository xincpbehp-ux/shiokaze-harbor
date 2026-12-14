/**
 * PostFX — HDR half-float pipeline for the cel-shaded harbor:
 *   RenderPass → UnrealBloomPass (lamp / lantern / beam / vending glow) → Final grade.
 *
 * The final pass does ACES filmic tone mapping, sRGB encoding, a gentle
 * split-tone grade (cool shadows / warm highlights), saturation lift, vignette,
 * fine grain and a lightning flash lift. The renderer itself stays linear and
 * NoToneMapping so all sky/sea shader colors are bloomed and graded consistently.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const FINAL_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1.0 },
    uFlash: { value: 0.0 },
    uTime: { value: 0.0 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.03 },
    uSaturation: { value: 1.07 },
    uContrast: { value: 1.045 },
    uWarmth: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(1600, 900) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uFlash;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uWarmth;
    uniform vec2 uResolution;
    varying vec2 vUv;

    vec3 aces(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 toSRGB(vec3 c) {
      return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }

    void main() {
      vec2 uv = vUv;
      vec4 src = texture2D(tDiffuse, uv);
      vec3 col = max(src.rgb, vec3(0.0));

      // exposure + lightning lift (storm flashes light the whole frame)
      col *= uExposure * (1.0 + uFlash * 1.35);
      col += vec3(0.55, 0.62, 0.78) * uFlash * 0.055;

      // filmic curve
      col = aces(col);

      // split-tone: cool shadows / warm sunlit highlights (+ amber at golden hour)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.96, 0.99, 1.07), (1.0 - smoothstep(0.0, 0.45, luma)) * 0.34);
      col = mix(col, col * vec3(1.06, 1.01, 0.93), smoothstep(0.45, 1.0, luma) * 0.28);
      col += vec3(0.035, 0.014, -0.008) * uWarmth * smoothstep(0.25, 0.9, luma);

      // contrast + saturation
      col = (col - 0.5) * uContrast + 0.5;
      luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(col, vec3(0.0));

      // sRGB output
      col = toSRGB(clamp(col, 0.0, 1.0));

      // vignette (soft oval, slightly heavier in corners)
      vec2 q = uv - 0.5;
      q.x *= 1.02;
      float vig = 1.0 - smoothstep(0.22, 0.86, length(q * vec2(1.05, 1.18)));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // subtle cool edge tint at night, paper warmth at day
      col = mix(col, col * vec3(0.93, 0.95, 1.04), (1.0 - vig) * 0.22);

      // fine animated grain, stronger in dark areas so gradients don't band
      vec2 gp = uv * uResolution;
      float gr = hash12(gp + fract(uTime * 0.37) * 173.0) - 0.5;
      col += gr * uGrain * (0.55 + 0.45 * (1.0 - luma));

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export interface PostFXParams {
  exposure: number;
  flash: number;
  time: number;
  warmth: number;
  saturation?: number;
  contrast?: number;
}

export class PostFX {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finalPass: ShaderPass;
  private renderPass: RenderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.LinearSRGBColorSpace,
      samples: 4,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rt.texture.name = 'harbor.hdr';
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(1);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.46, 0.62, 0.82);
    this.bloom.threshold = 0.82;
    this.bloom.strength = 0.46;
    this.bloom.radius = 0.62;
    this.composer.addPass(this.bloom);

    this.finalPass = new ShaderPass(FINAL_SHADER);
    this.finalPass.uniforms.uResolution.value.set(width, height);
    this.finalPass.renderToScreen = true;
    this.composer.addPass(this.finalPass);
  }

  setSize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.floor(width * dpr));
    const h = Math.max(1, Math.floor(height * dpr));
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
    this.finalPass.uniforms.uResolution.value.set(w, h);
    this.bloom.resolution.set(w, h);
  }

  update(p: PostFXParams): void {
    const u = this.finalPass.uniforms;
    u.uExposure.value = p.exposure;
    u.uFlash.value = p.flash;
    u.uTime.value = p.time;
    u.uWarmth.value = p.warmth;
    if (p.saturation !== undefined) u.uSaturation.value = p.saturation;
    if (p.contrast !== undefined) u.uContrast.value = p.contrast;
  }

  /** Tune bloom strength and threshold per environment. */
  setBloom(strength: number, threshold: number, radius: number): void {
    this.bloom.strength = strength;
    this.bloom.threshold = threshold;
    this.bloom.radius = radius;
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}

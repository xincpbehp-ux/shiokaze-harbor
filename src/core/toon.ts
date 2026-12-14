/**
 * 三渲二 toolkit: stepped toon shading, ink outlines, unlit emissive helpers.
 *
 * Usage:
 *   const mat = toonMat(PALETTE.vermilion);
 *   const mesh = new THREE.Mesh(new THREE.BoxGeometry(1,1,1), mat);
 *   addOutline(mesh, 0.07);           // ink line around this mesh
 *   // or, after assembling a group:
 *   outlineTree(group, 0.065);        // auto-outline every opaque mesh that isn't marked userData.noOutline
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { INK } from './config';

/* ------------------------------------------------------------------ */
/* Gradient ramp                                                       */
/* ------------------------------------------------------------------ */

/** 4-tone cel ramp. Values are irradiance at dotNL in [-1,-0.5], [-0.5,0], [0,0.5], [0.5,1]. */
const TOON_TONES = [0.32, 0.55, 0.82, 1.0];

let defaultRamp: THREE.DataTexture | null = null;

export function getToonRamp(tones: number[] = TOON_TONES): THREE.DataTexture {
  if (tones === TOON_TONES && defaultRamp) return defaultRamp;
  const data = new Uint8Array(tones.length * 4);
  tones.forEach((v, i) => {
    const b = Math.round(Math.min(1, Math.max(0, v)) * 255);
    data[i * 4] = b;
    data[i * 4 + 1] = b;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  });
  const tex = new THREE.DataTexture(data, tones.length, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.unpackAlignment = 1;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  if (tones === TOON_TONES) defaultRamp = tex;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

export interface ToonMatOptions {
  map?: THREE.Texture | null;
  ramp?: THREE.DataTexture;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  vertexColors?: boolean;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  alphaTest?: number;
  depthWrite?: boolean;
  fog?: boolean;
  flatShading?: boolean;
}

/** Standard cel-shaded material with the shared 4-tone ramp. */
export function toonMat(
  color: THREE.ColorRepresentation,
  opts: ToonMatOptions = {},
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(color),
    gradientMap: opts.ramp ?? getToonRamp(),
    map: opts.map ?? null,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    vertexColors: opts.vertexColors ?? false,
    alphaTest: opts.alphaTest ?? 0,
    depthWrite: opts.depthWrite ?? true,
    fog: opts.fog ?? true,
  });
  if (opts.emissive !== undefined) {
    mat.emissive = new THREE.Color(opts.emissive);
    mat.emissiveIntensity = opts.emissiveIntensity ?? 1;
  }
  // MeshToonMaterial has no typed flatShading, but WebGLPrograms honours the runtime flag.
  if (opts.flatShading) (mat as unknown as { flatShading: boolean }).flatShading = true;
  return mat;
}

/** Unlit material (signs, window glow, lantern paper, UI-ish decals). `intensity` can exceed 1 for bloom. */
export function basicMat(
  color: THREE.ColorRepresentation,
  opts: {
    map?: THREE.Texture | null;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    intensity?: number;
    blending?: THREE.Blending;
    depthWrite?: boolean;
    fog?: boolean;
    alphaTest?: number;
  } = {},
): THREE.MeshBasicMaterial {
  const c = new THREE.Color(color);
  if (opts.intensity !== undefined && opts.intensity !== 1) c.multiplyScalar(opts.intensity);
  const mat = new THREE.MeshBasicMaterial({
    color: c,
    map: opts.map ?? null,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    blending: opts.blending ?? THREE.NormalBlending,
    depthWrite: opts.depthWrite ?? true,
    fog: opts.fog ?? true,
    alphaTest: opts.alphaTest ?? 0,
  });
  mat.toneMapped = false;
  return mat;
}

/** Additive unlit material for light cones, halos and foam glints. */
export function additiveMat(
  color: THREE.ColorRepresentation,
  opacity = 1,
  map?: THREE.Texture | null,
): THREE.MeshBasicMaterial {
  return basicMat(color, {
    map: map ?? null,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    intensity: 1,
  });
}

/* ------------------------------------------------------------------ */
/* Ink outlines (inverted hull)                                        */
/* ------------------------------------------------------------------ */

const outlineGeoCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
const outlineMatCache = new Map<string, THREE.ShaderMaterial>();
const outlineMats: THREE.ShaderMaterial[] = [];

function getOutlineGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  let cached = outlineGeoCache.get(source);
  if (cached) return cached;
  const g = source.clone();
  // Keep only positions, weld vertices and recompute smooth normals so the hull is watertight.
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position') g.deleteAttribute(name);
  }
  g.morphAttributes = {};
  g.clearGroups();
  let welded: THREE.BufferGeometry;
  try {
    welded = mergeVertices(g, 1e-4);
  } catch {
    welded = g;
  }
  welded.computeVertexNormals();
  // Drop index so the hull renders as an independent shell.
  const out = welded.index ? welded.toNonIndexed() : welded;
  out.computeVertexNormals();
  outlineGeoCache.set(source, out);
  return out;
}

const OUTLINE_VERT = /* glsl */ `
  uniform float uThickness;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    float dist = clamp(-mvPosition.z, 0.5, 180.0);
    // Constant-ish screen-space thickness: expand proportionally to camera distance.
    mvPosition.xyz += n * uThickness * dist * 0.038;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const OUTLINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
  }
`;

export function getOutlineMaterial(thickness = 0.065, color: THREE.ColorRepresentation = INK): THREE.ShaderMaterial {
  const c = new THREE.Color(color);
  const key = `${thickness.toFixed(3)}_${c.getHexString()}`;
  const hit = outlineMatCache.get(key);
  if (hit) return hit;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: c.clone() },
    },
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: THREE.BackSide,
    depthWrite: true,
    depthTest: true,
    fog: false,
  });
  mat.userData.baseColor = c.clone();
  outlineMatCache.set(key, mat);
  outlineMats.push(mat);
  return mat;
}

/**
 * Let ink outlines dissolve into fog / snow / rain so distant linework softens
 * naturally instead of staying pitch black through a mist bank.
 * `amount` 0..1 (0 = pure ink, 1 = fully fog colored).
 */
export function setOutlineAtmosphere(fogColor: THREE.Color, amount: number): void {
  const a = Math.min(0.9, Math.max(0, amount));
  for (const m of outlineMats) {
    const base = m.userData.baseColor as THREE.Color | undefined;
    if (base) (m.uniforms.uColor.value as THREE.Color).copy(base).lerp(fogColor, a);
  }
}

/**
 * Add an inverted-hull ink outline as a child of `mesh`.
 * The child shares the mesh's geometry; it inherits all transforms and animations for free.
 * Returns the outline mesh.
 */
export function addOutline(
  mesh: THREE.Mesh,
  thickness = 0.065,
  color: THREE.ColorRepresentation = INK,
): THREE.Mesh {
  if (mesh.userData.isOutline) return mesh;
  if (mesh.userData.outlineAdded) {
    return mesh.children.find((c) => c.userData.isOutline) as THREE.Mesh;
  }
  let outline: THREE.Mesh;
  try {
    const geo = getOutlineGeometry(mesh.geometry);
    outline = new THREE.Mesh(geo, getOutlineMaterial(thickness, color));
  } catch {
    // Fallback: use the raw geometry (no smooth hull) rather than crash.
    outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial(thickness, color));
  }
  outline.userData.isOutline = true;
  outline.userData.noOutline = true;
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.frustumCulled = mesh.frustumCulled;
  outline.matrixAutoUpdate = false;
  outline.raycast = () => {};
  outline.renderOrder = -1;
  mesh.userData.outlineAdded = true;
  mesh.add(outline);
  return outline;
}

export interface OutlineTreeOptions {
  thickness?: number;
  color?: THREE.ColorRepresentation;
  /** Return true to skip a mesh. */
  skip?: (mesh: THREE.Mesh) => boolean;
}

/**
 * Automatically add ink outlines to all suitable meshes under `root`.
 * Skips sprites/points/lines, transparent or additive meshes, instanced meshes and
 * anything flagged `userData.noOutline` (also set automatically on outline children).
 */
export function outlineTree(root: THREE.Object3D, opts: OutlineTreeOptions | number = {}): void {
  const o: OutlineTreeOptions = typeof opts === 'number' ? { thickness: opts } : opts;
  const thickness = o.thickness ?? 0.065;
  const targets: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (mesh.userData.noOutline || mesh.userData.isOutline) return;
    if (o.skip?.(mesh)) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) return;
      if ((m as THREE.MeshBasicMaterial).transparent) return;
      if ((m as THREE.ShaderMaterial).isShaderMaterial) return;
      if (m.side === THREE.DoubleSide) return;
    }
    targets.push(mesh);
  });
  for (const m of targets) addOutline(m, thickness, o.color);
}

/** Mark an object (and children) as excluded from automatic outlineTree passes. */
export function noOutline<T extends THREE.Object3D>(obj: T): T {
  obj.traverse((o) => {
    o.userData.noOutline = true;
  });
  return obj;
}

/**
 * Standalone ink outline mesh for objects whose transform you want to control separately
 * (e.g. merged geometries or InstancedMesh outlines). Returns a Mesh sharing geometry.
 */
export function makeOutlineMesh(
  geometry: THREE.BufferGeometry,
  thickness = 0.065,
  color: THREE.ColorRepresentation = INK,
): THREE.Mesh {
  const geo = getOutlineGeometry(geometry);
  const mesh = new THREE.Mesh(geo, getOutlineMaterial(thickness, color));
  mesh.userData.isOutline = true;
  mesh.userData.noOutline = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = () => {};
  return mesh;
}

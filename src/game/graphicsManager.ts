import * as THREE from 'three';
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from 'three-mesh-bvh';
import { vec3 as glVec3 } from 'gl-matrix';
import gsap from 'gsap';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { LRUCache } from 'lru-cache';
import { createNoise2D } from 'simplex-noise';
import Stats from 'stats.js';
import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';
import { z } from 'zod';
import type { GraphicsQuality, GraphicsSettings } from './types';

// =========================================================================
// 1. Zod Runtime Validation Schemas (#63)
// =========================================================================
export const GraphicsSettingsSchema = z.object({
  quality: z.enum(['low', 'medium', 'high', 'ultra']),
  fpsTarget: z.union([z.literal(30), z.literal(60)]),
  shadows: z.boolean(),
  reflections: z.boolean(),
  textureQuality: z.enum(['low', 'medium', 'high']),
  motionBlur: z.boolean(),
  antiAliasing: z.boolean(),
  trafficDensity: z.enum(['off', 'low', 'medium', 'high']),
  chaseDistance: z.number().min(4.5).max(14.0),
  showMobileControls: z.boolean(),
  speedUnit: z.enum(['kmh', 'mph']),
  cameraSensitivity: z.number().min(0.4).max(2.5),
  steeringSensitivity: z.number().min(0.4).max(2.5),
  steeringMode: z.enum(['buttons', 'wheel', 'tilt']),
  buttonSize: z.enum(['sm', 'md', 'lg']),
  buttonPosition: z.enum(['standard', 'wide', 'compact']),
  buttonOpacity: z.number().min(0.3).max(1.0).optional(),
  aiDifficulty: z.enum(['easy', 'medium', 'hard']),
  fov: z.number().min(48).max(88),
  bloomEnabled: z.boolean(),
  volumetricLighting: z.boolean(),
  ambientOcclusion: z.boolean(),
  smokeQuality: z.enum(['off', 'low', 'medium', 'high']),
  cameraShake: z.boolean(),
  shadowQuality: z.enum(['low', 'medium', 'high', 'ultra']).optional(),
  reflectionQuality: z.enum(['low', 'medium', 'high']).optional(),
  anisotropyLevel: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]).optional(),
  environmentDetail: z.enum(['low', 'medium', 'high']).optional(),
  viewDistance: z.number().min(0.65).max(1.5).optional(),
  autoOptimize: z.boolean().optional(),
  showPerfOverlay: z.boolean().optional(),
});

export function validateGraphicsSettingsPatch(input: unknown): Partial<GraphicsSettings> {
  const partial = GraphicsSettingsSchema.partial().safeParse(input);
  return partial.success ? partial.data : {};
}

// =========================================================================
// 2. Bounded Memory LRU Cache (#68) + IndexedDB Diagnostics Snapshot (#60)
// =========================================================================
export const metadataCache = new LRUCache<string, Record<string, unknown>>({
  max: 120,
  ttl: 1000 * 60 * 30,
});

const DIAGNOSTICS_KEY = 'dravyron:graphics_diagnostics_v1';

export async function saveDiagnosticsSnapshot(snapshot: Record<string, unknown>): Promise<void> {
  try {
    await idbSet(DIAGNOSTICS_KEY, { ...snapshot, savedAt: Date.now() });
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export async function loadDiagnosticsSnapshot(): Promise<Record<string, unknown> | null> {
  try {
    const val = await idbGet<Record<string, unknown>>(DIAGNOSTICS_KEY);
    return val ?? null;
  } catch {
    return null;
  }
}

// =========================================================================
// 3. Deterministic Simplex Noise Generator (#44)
// =========================================================================
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface SimplexNoiseSampler {
  noise2D: (x: number, y: number) => number;
  fbm2D: (x: number, y: number, octaves?: number) => number;
}

export function createSimplexSampler(seed = 2027): SimplexNoiseSampler {
  const base = createNoise2D(createSeededRandom(seed));
  return {
    noise2D: base,
    fbm2D: (x: number, y: number, octaves = 4) => {
      let sum = 0;
      let amp = 0.5;
      let freq = 1;
      let norm = 0;
      for (let i = 0; i < octaves; i++) {
        sum += base(x * freq, y * freq) * amp;
        norm += amp;
        freq *= 2.02;
        amp *= 0.5;
      }
      return norm > 0 ? sum / norm : 0;
    },
  };
}

// =========================================================================
// 4. Allocation-Free gl-matrix Spatial Math Helpers (#26)
// =========================================================================
const _tmpA = glVec3.create();
const _tmpB = glVec3.create();

export function fastDistance3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  glVec3.set(_tmpA, ax, ay, az);
  glVec3.set(_tmpB, bx, by, bz);
  return glVec3.distance(_tmpA, _tmpB);
}

// =========================================================================
// 5. three-mesh-bvh Raycast Acceleration (#27)
// =========================================================================
let bvhPatched = false;

export function ensureBvhPatched(): void {
  if (bvhPatched) return;
  const protoGeo = THREE.BufferGeometry.prototype as unknown as {
    computeBoundsTree?: typeof computeBoundsTree;
    disposeBoundsTree?: typeof disposeBoundsTree;
  };
  protoGeo.computeBoundsTree = computeBoundsTree;
  protoGeo.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
  bvhPatched = true;
}

/**
 * Builds BVH bounds trees on static track/map meshes so raycast height lookups
 * drop from O(N triangles) to O(log N). Safe to call on any imported GLB group.
 */
export function enableBvhAcceleration(root: THREE.Object3D): number {
  ensureBvhPatched();
  let builtCount = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry as THREE.BufferGeometry & {
      boundsTree?: unknown;
      computeBoundsTree?: (opts?: { maxLeafTris?: number }) => void;
    };
    const vertCount = geo.attributes.position?.count ?? 0;
    if (vertCount >= 64 && !geo.boundsTree && typeof geo.computeBoundsTree === 'function') {
      try {
        geo.computeBoundsTree({ maxLeafTris: 16 });
        builtCount += 1;
      } catch {
        // Gracefully skip non-indexed or degenerate geometry
      }
    }
  });
  return builtCount;
}

export function disposeBvhTrees(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry as THREE.BufferGeometry & {
      boundsTree?: unknown;
      disposeBoundsTree?: () => void;
    };
    if (geo.boundsTree && typeof geo.disposeBoundsTree === 'function') {
      try {
        geo.disposeBoundsTree();
      } catch {
        // ignore
      }
    }
  });
}

// =========================================================================
// 6. Native Browser Capabilities & WebGL Report Probe (#46-#50, #97)
// =========================================================================
export interface GraphicsCapabilitiesReport {
  webgl2: boolean;
  webgpu: boolean;
  webWorkers: boolean;
  offscreenCanvas: boolean;
  webCodecs: boolean;
  isSoftwareGl: boolean;
  rendererString: string;
  vendorString: string;
  maxTextureSize: number;
  maxCubeMapSize: number;
  maxAnisotropy: number;
  devicePixelRatio: number;
  hardwareConcurrency: number;
  memoryGb: number | null;
  timestamp: number;
}

let cachedCaps: GraphicsCapabilitiesReport | null = null;

export function probeGraphicsCapabilities(forceRefresh = false): GraphicsCapabilitiesReport {
  if (cachedCaps && !forceRefresh) return cachedCaps;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      webgl2: false,
      webgpu: false,
      webWorkers: false,
      offscreenCanvas: false,
      webCodecs: false,
      isSoftwareGl: false,
      rendererString: 'SSR / Node',
      vendorString: 'N/A',
      maxTextureSize: 0,
      maxCubeMapSize: 0,
      maxAnisotropy: 1,
      devicePixelRatio: 1,
      hardwareConcurrency: 1,
      memoryGb: null,
      timestamp: Date.now(),
    };
  }

  let webgl2 = false;
  let rendererString = 'Unavailable';
  let vendorString = 'Unknown';
  let maxTextureSize = 0;
  let maxCubeMapSize = 0;
  let maxAnisotropy = 1;
  let isSoftwareGl = false;

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (gl) {
      webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererString = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      vendorString = dbg
        ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL))
        : String(gl.getParameter(gl.VENDOR));
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
      maxCubeMapSize = Number(gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)) || 0;
      const anisoExt =
        gl.getExtension('EXT_texture_filter_anisotropic') ||
        gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
      if (anisoExt) {
        maxAnisotropy = Number(gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1;
      }
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererString);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } else {
      isSoftwareGl = true;
    }
  } catch {
    isSoftwareGl = true;
  }

  const nav = navigator as Navigator & { gpu?: unknown; deviceMemory?: number };
  cachedCaps = {
    webgl2,
    webgpu: Boolean(nav.gpu),
    webWorkers: typeof Worker !== 'undefined',
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    webCodecs: typeof (window as unknown as { VideoDecoder?: unknown }).VideoDecoder !== 'undefined',
    isSoftwareGl,
    rendererString: rendererString.slice(0, 120),
    vendorString: vendorString.slice(0, 80),
    maxTextureSize,
    maxCubeMapSize,
    maxAnisotropy,
    devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    hardwareConcurrency: navigator.hardwareConcurrency || 4,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    timestamp: Date.now(),
  };
  return cachedCaps;
}

// =========================================================================
// 7. GSAP Smooth Camera & Exposure Transitions (#8)
// =========================================================================
export function tweenCameraFov(
  camera: THREE.PerspectiveCamera,
  targetFov: number,
  durationSec = 0.42
): gsap.core.Tween {
  gsap.killTweensOf(camera, 'fov');
  return gsap.to(camera, {
    fov: THREE.MathUtils.clamp(targetFov, 45, 95),
    duration: durationSec,
    ease: 'power2.out',
    onUpdate: () => camera.updateProjectionMatrix(),
  });
}

export function tweenRendererExposure(
  renderer: THREE.WebGLRenderer,
  targetExposure: number,
  durationSec = 0.55
): gsap.core.Tween {
  gsap.killTweensOf(renderer, 'toneMappingExposure');
  return gsap.to(renderer, {
    toneMappingExposure: THREE.MathUtils.clamp(targetExposure, 0.4, 2.2),
    duration: durationSec,
    ease: 'power2.out',
  });
}

// =========================================================================
// 8. PerformanceManager: Stats.js (#10) + Local Web Vitals (#100)
// =========================================================================
export interface WebVitalsReport {
  cls: number | null;
  inp: number | null;
  lcp: number | null;
  fcp: number | null;
  ttfb: number | null;
  updatedAt: number;
}

const vitalsReport: WebVitalsReport = {
  cls: null,
  inp: null,
  lcp: null,
  fcp: null,
  ttfb: null,
  updatedAt: 0,
};

let vitalsInitialized = false;
let activeStats: Stats | null = null;
let statsEnabled = false;
let statsHost: HTMLElement | null = null;

function handleMetric(metric: Metric): void {
  const rounded = Math.round(metric.value * 100) / 100;
  if (metric.name === 'CLS') vitalsReport.cls = rounded;
  else if (metric.name === 'INP') vitalsReport.inp = rounded;
  else if (metric.name === 'LCP') vitalsReport.lcp = rounded;
  else if (metric.name === 'FCP') vitalsReport.fcp = rounded;
  else if (metric.name === 'TTFB') vitalsReport.ttfb = rounded;
  vitalsReport.updatedAt = Date.now();
}

export function initWebVitalsLocal(): void {
  if (vitalsInitialized || typeof window === 'undefined') return;
  vitalsInitialized = true;
  try {
    onCLS(handleMetric);
    onINP(handleMetric);
    onLCP(handleMetric);
    onFCP(handleMetric);
    onTTFB(handleMetric);
  } catch {
    // Gracefully skip on unsupported browsers
  }
}

export function getWebVitalsReport(): WebVitalsReport {
  return { ...vitalsReport };
}

export function setStatsOverlayEnabled(enabled: boolean, host?: HTMLElement | null): void {
  statsEnabled = enabled;
  if (host) statsHost = host;
  if (typeof document === 'undefined') return;

  if (!enabled) {
    if (activeStats?.dom.parentElement) {
      activeStats.dom.parentElement.removeChild(activeStats.dom);
    }
    return;
  }

  if (!activeStats) {
    activeStats = new Stats();
    activeStats.showPanel(0); // 0 = FPS
    activeStats.dom.style.position = 'fixed';
    activeStats.dom.style.top = '12px';
    activeStats.dom.style.left = '50%';
    activeStats.dom.style.transform = 'translateX(-50%)';
    activeStats.dom.style.zIndex = '9999';
    activeStats.dom.style.opacity = '0.9';
    activeStats.dom.style.pointerEvents = 'auto';
  }
  const target = statsHost || document.body;
  if (!activeStats.dom.parentElement) {
    target.appendChild(activeStats.dom);
  }
}

export function isStatsOverlayEnabled(): boolean {
  return statsEnabled;
}

export function statsBegin(): void {
  if (statsEnabled && activeStats) activeStats.begin();
}

export function statsEnd(): void {
  if (statsEnabled && activeStats) activeStats.end();
}

export function disposeStatsOverlay(): void {
  if (activeStats?.dom.parentElement) {
    activeStats.dom.parentElement.removeChild(activeStats.dom);
  }
  activeStats = null;
  statsEnabled = false;
  statsHost = null;
}

export interface QualityTierSpec {
  quality: GraphicsQuality;
  label: string;
  shadowMapSize: number;
  maxPixelRatio: number;
  anisotropyScale: number;
  particleScale: number;
  viewDistanceScale: number;
  aoEnabled: boolean;
  bloomEnabled: boolean;
  reflectionsEnabled: boolean;
  antiAliasing: boolean;
}

export const GRAPHICS_TIER_SPECS: Record<GraphicsQuality, QualityTierSpec> = {
  low: {
    quality: 'low',
    label: 'LOW',
    shadowMapSize: 512,
    maxPixelRatio: 1.0,
    anisotropyScale: 0.25,
    particleScale: 0.35,
    viewDistanceScale: 0.65,
    aoEnabled: false,
    bloomEnabled: false,
    reflectionsEnabled: false,
    antiAliasing: false,
  },
  medium: {
    quality: 'medium',
    label: 'MEDIUM',
    shadowMapSize: 1024,
    maxPixelRatio: 1.25,
    anisotropyScale: 0.5,
    particleScale: 0.65,
    viewDistanceScale: 0.85,
    aoEnabled: true,
    bloomEnabled: true,
    reflectionsEnabled: true,
    antiAliasing: true,
  },
  high: {
    quality: 'high',
    label: 'HIGH',
    shadowMapSize: 2048,
    maxPixelRatio: 1.75,
    anisotropyScale: 1.0,
    particleScale: 1.0,
    viewDistanceScale: 1.0,
    aoEnabled: true,
    bloomEnabled: true,
    reflectionsEnabled: true,
    antiAliasing: true,
  },
  ultra: {
    quality: 'ultra',
    label: 'ULTRA',
    shadowMapSize: 4096,
    maxPixelRatio: 2.0,
    anisotropyScale: 1.0,
    particleScale: 1.35,
    viewDistanceScale: 1.35,
    aoEnabled: true,
    bloomEnabled: true,
    reflectionsEnabled: true,
    antiAliasing: true,
  },
};

export interface LiveEngineDiagnostics {
  capabilities: GraphicsCapabilitiesReport;
  vitals: WebVitalsReport;
  bvhAcceleratedMeshes: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  fps: number;
  frameMs: number;
  p95FrameMs?: number;
  minFrameMs?: number;
  maxFrameMs?: number;
  programs?: number;
  visibleObjects?: number;
  activePhysicsBodies?: number;
  jsHeapUsedMb?: number | null;
  jsHeapLimitMb?: number | null;
  adaptiveDprScale?: number;
  carTemplatesCached?: number;
  propTemplatesCached?: number;
  pendingCacheDisposals?: number;
  bottlenecks?: string[];
  renderErrorCount?: number;
  statsOverlayActive: boolean;
}

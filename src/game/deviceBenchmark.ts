import { GraphicsQuality, GraphicsSettings } from './types';

export interface DeviceRecommendation {
  tier: GraphicsQuality;
  label: string;
  reason: string;
  isMobile: boolean;
  isSoftwareGl: boolean;
  gpuName: string;
  patch: Partial<GraphicsSettings>;
}

export function getPresetPatch(quality: GraphicsQuality, isMobile = false): Partial<GraphicsSettings> {
  if (quality === 'low') {
    return {
      quality: 'low',
      fpsTarget: 60,
      shadows: false,
      reflections: false,
      textureQuality: 'low',
      motionBlur: false,
      antiAliasing: false,
      bloomEnabled: false,
      volumetricLighting: false,
      ambientOcclusion: false,
      smokeQuality: 'low',
      trafficDensity: 'low',
      cameraShake: false,
      shadowQuality: 'low',
      reflectionQuality: 'low',
      anisotropyLevel: 4,
      environmentDetail: 'low',
      viewDistance: 0.85,
    };
  }
  if (quality === 'medium') {
    return {
      quality: 'medium',
      fpsTarget: isMobile ? 30 : 60,
      shadows: true,
      reflections: true,
      textureQuality: 'medium',
      motionBlur: false,
      antiAliasing: true,
      bloomEnabled: true,
      volumetricLighting: false,
      ambientOcclusion: true,
      smokeQuality: 'medium',
      trafficDensity: 'low',
      cameraShake: false,
      shadowQuality: 'medium',
      reflectionQuality: 'medium',
      anisotropyLevel: 8,
      environmentDetail: 'medium',
      viewDistance: 1.0,
    };
  }
  if (quality === 'high') {
    return {
      quality: 'high',
      fpsTarget: 60,
      shadows: true,
      reflections: true,
      textureQuality: 'high',
      motionBlur: false,
      antiAliasing: true,
      bloomEnabled: true,
      volumetricLighting: true,
      ambientOcclusion: true,
      smokeQuality: 'high',
      trafficDensity: 'medium',
      cameraShake: false,
      shadowQuality: 'high',
      reflectionQuality: 'high',
      anisotropyLevel: isMobile ? 8 : 16,
      environmentDetail: 'high',
      viewDistance: 1.15,
    };
  }
  return {
    quality: 'ultra',
    fpsTarget: 60,
    shadows: true,
    reflections: true,
    textureQuality: 'high',
    motionBlur: false,
    antiAliasing: true,
    bloomEnabled: true,
    volumetricLighting: true,
    ambientOcclusion: true,
    smokeQuality: 'high',
    trafficDensity: 'high',
    cameraShake: false,
    shadowQuality: 'ultra',
    reflectionQuality: 'high',
    anisotropyLevel: 16,
    environmentDetail: 'high',
    viewDistance: 1.35,
  };
}

/**
 * Evaluates current CPU cores, memory, touch/mobile form factor, and WebGL GPU tier
 * to recommend the smoothest balanced graphics configuration.
 */
export function detectRecommendedGraphics(): DeviceRecommendation {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      tier: 'high',
      label: 'High',
      reason: 'Desktop defaults',
      isMobile: false,
      isSoftwareGl: false,
      gpuName: 'WebGL GPU',
      patch: getPresetPatch('high', false),
    };
  }

  const ua = navigator.userAgent || '';
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const shortEdge = Math.min(window.innerWidth, window.innerHeight);
  const isMobile = isMobileUa || (isTouch && shortEdge < 900);

  const cores = navigator.hardwareConcurrency || 4;
  const memoryGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? (isMobile ? 4 : 8);

  let isSoftwareGl = false;
  let gpuName = 'Hardware GPU';
  let maxTex = 4096;

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      isSoftwareGl = true;
      gpuName = 'Fallback Renderer';
    } else {
      maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const rawGpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
      gpuName = rawGpu.replace(/ANGLE \((.+)\)/, '$1').slice(0, 48);
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rawGpu);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    isSoftwareGl = true;
  }

  let tier: GraphicsQuality = 'high';
  let reason = `${cores} cores · ${memoryGb}GB RAM`;

  if (isSoftwareGl || maxTex < 4096 || cores <= 2 || memoryGb <= 2) {
    tier = 'low';
    reason = isSoftwareGl
      ? 'Software WebGL detected — tuned for maximum FPS'
      : `Compact hardware (${cores} cores, ${memoryGb}GB) — Low lag preset`;
  } else if (isMobile) {
    const isFlagshipMobile =
      cores >= 8 &&
      memoryGb >= 6 &&
      /Adreno \(TM\) [78]|Apple GPU|Mali-G7[6-9]|Mali-G[89]|Immortalis/i.test(gpuName);
    if (isFlagshipMobile) {
      tier = 'high';
      reason = `High-tier mobile GPU (${gpuName.split(',')[0]}) — smooth 60 FPS`;
    } else {
      tier = 'medium';
      reason = `Mobile device (${cores} cores, ${memoryGb}GB) — balanced battery & 30 FPS`;
    }
  } else {
    const isDiscreteOrAppleSilicon = /NVIDIA|RTX|GTX|Radeon RX|Apple M[1-9]|Intel Arc/i.test(gpuName);
    if (isDiscreteOrAppleSilicon && cores >= 8 && memoryGb >= 8) {
      tier = 'ultra';
      reason = `High-performance GPU (${gpuName.split(',')[0]}) — Ultra photoreal preset`;
    } else {
      tier = 'high';
      reason = `Desktop GPU (${cores} cores, ${memoryGb}GB) — Crisp 60 FPS`;
    }
  }

  const label = tier.charAt(0).toUpperCase() + tier.slice(1);
  return {
    tier,
    label,
    reason,
    isMobile,
    isSoftwareGl,
    gpuName,
    patch: {
      ...getPresetPatch(tier, isMobile),
      showMobileControls: isMobile,
    },
  };
}

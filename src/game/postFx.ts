import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { GraphicsQuality } from './types';

export interface ColorGradingParams {
  exposure: number;
  contrast: number;
  saturation: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  midtoneGamma: [number, number, number];
  vignette: number;
}

const COLOR_GRADING_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.05 },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.08 },
    uShadowTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uHighlightTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uMidtoneGamma: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uVignette: { value: 0.22 },
    uMotionBlur: { value: 0.0 },
    uSpeedKmh: { value: 0.0 },
    uAoStrength: { value: 0.28 },
    uSharpness: { value: 0.36 },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform vec3 uMidtoneGamma;
    uniform float uVignette;
    uniform float uMotionBlur;
    uniform float uSpeedKmh;
    uniform float uAoStrength;
    uniform float uSharpness;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    // Krzysztof Narkowicz ACES Filmic approximation
    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSrgb(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    vec3 safeHdr(vec3 v) {
      vec3 o = v;
      if (!(o.r >= 0.0) || !(o.r <= 64.0)) o.r = 0.0;
      if (!(o.g >= 0.0) || !(o.g <= 64.0)) o.g = 0.0;
      if (!(o.b >= 0.0) || !(o.b <= 64.0)) o.b = 0.0;
      return clamp(o, vec3(0.0), vec3(16.0));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 hdr = safeHdr(texel.rgb);

      // Subtle outer-edge speed blur only at extreme velocity (>175 km/h); keeps car & nearby road/trees razor sharp
      float speedOver = clamp((uSpeedKmh - 175.0) / 140.0, 0.0, 1.0);
      float blurAmt = uMotionBlur * smoothstep(0.0, 1.0, speedOver);
      if (blurAmt > 0.005) {
        vec2 dir = vUv - 0.5;
        float rDist = length(dir);
        float edgeMask = smoothstep(0.46, 0.96, rDist);
        vec2 stepUv = dir * (0.006 * blurAmt * edgeMask);
        vec3 accum = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float t = float(i) / 5.0;
          vec2 sampleUv = clamp(vUv - stepUv * t, 0.001, 0.999);
          accum += safeHdr(texture2D(tDiffuse, sampleUv).rgb);
        }
        hdr = mix(hdr, accum / 6.0, 0.22 * edgeMask);
      }

      // Crisp contrast-adaptive micro-sharpening + tight cavity AO (skip 4 neighbor taps when both are off)
      if (uSharpness > 0.01 || uAoStrength > 0.01) {
        vec3 nL = safeHdr(texture2D(tDiffuse, clamp(vUv - vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb);
        vec3 nR = safeHdr(texture2D(tDiffuse, clamp(vUv + vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb);
        vec3 nD = safeHdr(texture2D(tDiffuse, clamp(vUv - vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb);
        vec3 nU = safeHdr(texture2D(tDiffuse, clamp(vUv + vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb);

        if (uSharpness > 0.01) {
          vec3 nMin = min(hdr, min(min(nL, nR), min(nD, nU)));
          vec3 nMax = max(hdr, max(max(nL, nR), max(nD, nU)));
          vec3 nAvg = (nL + nR + nD + nU) * 0.25;
          vec3 sharpened = hdr + (hdr - nAvg) * uSharpness;
          hdr = clamp(sharpened, nMin * 0.96, nMax * 1.04);
        }

        if (uAoStrength > 0.01) {
          float lC = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
          float lAvg = dot((nL + nR + nD + nU) * 0.25, vec3(0.2126, 0.7152, 0.0722));
          float cavity = clamp((lAvg - lC) * 1.15, 0.0, 0.2);
          hdr *= 1.0 - cavity * uAoStrength;
        }
      }

      vec3 col = hdr * uExposure;

      // Filmic HDR tone mapping (preserves highlights while letting controlled bloom shine)
      col = acesFilm(col);

      // 3-way cinema color balance (Shadows / Midtones / Highlights)
      float luma = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      float shadowWeight = pow(max(0.0, 1.0 - luma), 2.0);
      float highlightWeight = pow(max(0.0, luma), 1.6);
      col *= mix(vec3(1.0), uShadowTint, shadowWeight * 0.75);
      col *= mix(vec3(1.0), uHighlightTint, highlightWeight * 0.75);
      col = pow(max(col, vec3(0.0001)), 1.0 / max(uMidtoneGamma, vec3(0.25)));

      // Contrast around perceptual midpoint
      col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

      // Rec.709 saturation
      float finalLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = clamp(mix(vec3(finalLuma), col, uSaturation), 0.0, 1.0);

      // Subtle cinematic vignette
      vec2 center = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.42, 0.92, length(center) * 1.38) * uVignette;
      col *= vig;

      gl_FragColor = vec4(linearToSrgb(col), texel.a);
    }
  `,
};

/** Computes cinematic color grading parameters matching daytime, sunset, night, rain, and fog. */
export function computeColorGradingMood(params: {
  dayAmount: number;
  duskAmount: number;
  nightAmount: number;
  rain: number;
  fog: number;
  snow: number;
  biome?: 'grandprix' | 'alpine' | 'coastal' | 'desert' | 'metro' | 'forest';
}): ColorGradingParams {
  const { dayAmount, duskAmount, nightAmount, rain, fog, snow, biome } = params;

  let exposure = 1.04;
  let contrast = 1.08;
  let saturation = 1.08;
  let sr = 0.98, sg = 0.99, sb = 1.03;
  let hr = 1.03, hg = 1.01, hb = 0.97;
  let mr = 1.0, mg = 1.0, mb = 1.0;
  let vignette = 0.2;

  if (biome === 'forest') {
    sr *= 0.96; sg *= 1.02; sb *= 0.96;
    hr *= 1.03; hg *= 1.02; hb *= 0.95;
    contrast += 0.03;
    saturation *= 0.96;
  } else if (biome === 'alpine') {
    sr *= 0.95; sg *= 0.98; sb *= 1.05;
    hr *= 1.01; hg *= 1.02; hb *= 1.04;
    contrast += 0.04;
  } else if (biome === 'desert') {
    sr *= 1.04; sg *= 0.98; sb *= 0.92;
    hr *= 1.07; hg *= 1.01; hb *= 0.9;
    exposure += 0.02;
    saturation *= 0.95;
  } else if (biome === 'coastal') {
    sr *= 0.97; sg *= 1.01; sb *= 1.04;
    hr *= 1.04; hg *= 1.02; hb *= 1.0;
  } else if (biome === 'metro') {
    contrast += 0.05;
    saturation *= 1.04;
  }

  if (duskAmount > 0.01) {
    exposure = THREE.MathUtils.lerp(exposure, 1.06, duskAmount);
    contrast = THREE.MathUtils.lerp(contrast, 1.14, duskAmount);
    saturation = THREE.MathUtils.lerp(saturation, 1.2, duskAmount);
    sr = THREE.MathUtils.lerp(sr, 0.93, duskAmount);
    sg = THREE.MathUtils.lerp(sg, 0.94, duskAmount);
    sb = THREE.MathUtils.lerp(sb, 1.09, duskAmount);
    hr = THREE.MathUtils.lerp(hr, 1.16, duskAmount);
    hg = THREE.MathUtils.lerp(hg, 0.96, duskAmount);
    hb = THREE.MathUtils.lerp(hb, 0.78, duskAmount);
    mr = THREE.MathUtils.lerp(mr, 1.05, duskAmount);
    mb = THREE.MathUtils.lerp(mb, 0.95, duskAmount);
    vignette = THREE.MathUtils.lerp(vignette, 0.28, duskAmount);
  }

  if (nightAmount > 0.01) {
    exposure = THREE.MathUtils.lerp(exposure, 1.22, nightAmount);
    contrast = THREE.MathUtils.lerp(contrast, 1.17, nightAmount);
    saturation = THREE.MathUtils.lerp(saturation, 1.12, nightAmount);
    sr = THREE.MathUtils.lerp(sr, 0.84, nightAmount);
    sg = THREE.MathUtils.lerp(sg, 0.92, nightAmount);
    sb = THREE.MathUtils.lerp(sb, 1.14, nightAmount);
    hr = THREE.MathUtils.lerp(hr, 1.08, nightAmount);
    hg = THREE.MathUtils.lerp(hg, 1.01, nightAmount);
    hb = THREE.MathUtils.lerp(hb, 0.91, nightAmount);
    vignette = THREE.MathUtils.lerp(vignette, 0.34, nightAmount);
  }

  if (rain > 0.05) {
    const r = Math.min(1, rain);
    contrast = THREE.MathUtils.lerp(contrast, 1.13, r * 0.75);
    saturation = THREE.MathUtils.lerp(saturation, 0.86, r * 0.85);
    sr = THREE.MathUtils.lerp(sr, 0.9, r * 0.6);
    sg = THREE.MathUtils.lerp(sg, 0.97, r * 0.6);
    sb = THREE.MathUtils.lerp(sb, 1.08, r * 0.6);
    hr = THREE.MathUtils.lerp(hr, 0.94, r * 0.5);
    hb = THREE.MathUtils.lerp(hb, 1.05, r * 0.5);
  }

  if (snow > 0.05) {
    const s = Math.min(1, snow);
    exposure = THREE.MathUtils.lerp(exposure, 0.98 + dayAmount * 0.04, s * 0.6);
    saturation = THREE.MathUtils.lerp(saturation, 0.92, s * 0.6);
    sb = THREE.MathUtils.lerp(sb, 1.07, s * 0.5);
  }

  if (fog > 0.1) {
    contrast = THREE.MathUtils.lerp(contrast, 0.96, Math.min(1, fog) * 0.45);
  }

  return {
    exposure,
    contrast,
    saturation,
    shadowTint: [sr, sg, sb],
    highlightTint: [hr, hg, hb],
    midtoneGamma: [mr, mg, mb],
    vignette,
  };
}

/**
 * Generates a realistic procedural HDR sky + horizon + sun + city bounce environment map
 * via PMREMGenerator so car paint, glass, mirrors, and wet roads reflect the actual weather & time of day.
 */
export function buildProceduralSkyEnvTexture(
  pmrem: THREE.PMREMGenerator,
  zenithColor: THREE.Color,
  horizonColor: THREE.Color,
  sunColor: THREE.Color,
  sunDirection: THREE.Vector3,
  nightAmount: number
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(40, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: zenithColor.clone() },
      uHorizon: { value: horizonColor.clone() },
      uGround: { value: horizonColor.clone().multiplyScalar(0.28) },
      uSunColor: { value: sunColor.clone() },
      uSunDir: { value: sunDirection.clone().normalize() },
      uNight: { value: nightAmount },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        float down = clamp(-d.y, 0.0, 1.0);
        vec3 sky = mix(uHorizon, uZenith, pow(up, 0.65));
        sky = mix(sky, uGround, smoothstep(0.0, 0.35, down));

        float band = exp(-abs(d.y - 0.055) * 16.0);
        sky += mix(uSunColor * 0.58, vec3(0.48, 0.54, 0.7), uNight) * band;

        // Sharp horizon specular ribbon for realistic curved body-panel reflections
        float horizonLine = exp(-abs(d.y - 0.012) * 30.0);
        sky += mix(uHorizon * 0.95 + uSunColor * 0.42, vec3(0.38, 0.45, 0.62), uNight) * horizonLine;

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunDisc = smoothstep(0.994, 0.9992, sunDot) * 14.5 * (1.0 - uNight * 0.85);
        float sunGlow = pow(sunDot, 18.0) * 1.75 * (1.0 - uNight * 0.7);
        sky += uSunColor * (sunDisc + sunGlow);

        if (uNight > 0.1) {
          float az = atan(d.z, d.x);
          float lamps = pow(max(0.0, sin(az * 6.0)), 14.0) * exp(-abs(d.y - 0.12) * 16.0);
          sky += vec3(1.5, 1.15, 0.72) * lamps * uNight * 2.55;
        }
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(dome);

  // Overhead twin architectural HDR reflection strips + 4-sided flank bounce ribs
  // so curved hoods, roofs, rear haunches, AND side doors catch crisp liquid reflections
  const stripGeo = new THREE.PlaneGeometry(24, 3.6);
  const stripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1, 0.995, 0.97).multiplyScalar(3.0 - nightAmount * 1.25),
    side: THREE.DoubleSide,
  });
  const stripL = new THREE.Mesh(stripGeo, stripMat);
  stripL.position.set(-7.5, 16.5, 0);
  stripL.rotation.x = Math.PI / 2;
  stripL.rotation.y = 0.22;
  const stripR = new THREE.Mesh(stripGeo, stripMat);
  stripR.position.set(7.5, 16.5, 0);
  stripR.rotation.x = Math.PI / 2;
  stripR.rotation.y = -0.22;

  const horizonBounceGeo = new THREE.PlaneGeometry(36, 2.5);
  const horizonBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.9, 0.95, 1.0).multiplyScalar(1.85 - nightAmount * 0.75),
    side: THREE.DoubleSide,
  });
  const sideBounceA = new THREE.Mesh(horizonBounceGeo, horizonBounceMat);
  sideBounceA.position.set(0, 6.2, 22);
  const sideBounceB = new THREE.Mesh(horizonBounceGeo, horizonBounceMat);
  sideBounceB.position.set(0, 6.2, -22);
  // Lateral flank reflection ribbons (+X / -X) for side doors & rear fenders during racing
  const flankBounceL = new THREE.Mesh(horizonBounceGeo, horizonBounceMat);
  flankBounceL.position.set(-22, 5.2, 0);
  flankBounceL.rotation.y = Math.PI / 2;
  const flankBounceR = new THREE.Mesh(horizonBounceGeo, horizonBounceMat);
  flankBounceR.position.set(22, 5.2, 0);
  flankBounceR.rotation.y = -Math.PI / 2;
  envScene.add(stripL, stripR, sideBounceA, sideBounceB, flankBounceL, flankBounceR);

  const rt = pmrem.fromScene(envScene, 0.012);
  domeGeo.dispose();
  domeMat.dispose();
  stripGeo.dispose();
  stripMat.dispose();
  horizonBounceGeo.dispose();
  horizonBounceMat.dispose();
  return rt;
}

/**
 * Optional external .hdr equirectangular sky loader for custom HDRI image-based lighting.
 * Falls back cleanly to null if no external .hdr URL is provided or loading fails.
 */
export async function loadOptionalHdriSky(
  pmrem: THREE.PMREMGenerator,
  hdrUrl: string
): Promise<THREE.WebGLRenderTarget | null> {
  if (!hdrUrl) return null;
  try {
    const loader = new HDRLoader();
    const hdrTex = await loader.loadAsync(hdrUrl);
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const rt = pmrem.fromEquirectangular(hdrTex);
    hdrTex.dispose();
    return rt;
  } catch {
    return null;
  }
}

export class PostFxPipeline {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private gradingPass: ShaderPass;
  private fxaaPass: ShaderPass;
  private renderTarget: THREE.WebGLRenderTarget;
  private quality: GraphicsQuality = 'high';
  private bloomEnabled = true;
  private antiAliasingEnabled = true;
  private ambientOcclusionEnabled = true;
  private motionBlurEnabled = false;
  private isSoftwareGl: boolean;

  private isMobileGpu: boolean;
  private msaaSamples = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    isSoftwareGl: boolean
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;
    this.isMobileGpu =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);

    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.msaaSamples =
      !this.isSoftwareGl && !this.isMobileGpu && renderer.capabilities.isWebGL2 ? 4 : 0;

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: this.isMobileGpu ? THREE.UnsignedByteType : THREE.HalfFloatType,
      samples: this.msaaSamples,
    });
    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setSize(w, h);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2))),
      0.14,
      0.24,
      1.42
    );
    this.composer.addPass(this.bloomPass);

    this.gradingPass = new ShaderPass(COLOR_GRADING_SHADER);
    this.composer.addPass(this.gradingPass);

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.renderToScreen = true;
    this.composer.addPass(this.fxaaPass);

    this.resize(w, h);
    this.setQuality('high');
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.syncPasses();
  }

  public setAntiAliasing(enabled: boolean): void {
    this.antiAliasingEnabled = enabled;
    this.syncPasses();
  }

  public setAmbientOcclusion(enabled: boolean): void {
    this.ambientOcclusionEnabled = enabled;
    this.syncPasses();
  }

  public setMotionBlur(enabled: boolean): void {
    this.motionBlurEnabled = enabled;
    this.syncPasses();
  }

  public setSpeedKmh(speedKmh: number): void {
    this.gradingPass.uniforms.uSpeedKmh.value = Math.max(0, speedKmh);
  }

  public setSpeedNorm(speedNorm: number): void {
    this.setSpeedKmh(Math.max(0, Math.min(1, speedNorm)) * 260);
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (quality === 'medium') {
      this.bloomPass.strength = 0.1;
      this.bloomPass.radius = 0.2;
      this.bloomPass.threshold = 1.46;
    } else if (quality === 'high') {
      this.bloomPass.strength = 0.14;
      this.bloomPass.radius = 0.24;
      this.bloomPass.threshold = 1.42;
    } else if (quality === 'ultra') {
      this.bloomPass.strength = 0.19;
      this.bloomPass.radius = 0.28;
      this.bloomPass.threshold = 1.38;
    }
    this.syncPasses();
    const w = this.renderTarget.width / Math.max(1, this.renderer.getPixelRatio());
    const h = this.renderTarget.height / Math.max(1, this.renderer.getPixelRatio());
    if (w > 1 && h > 1) {
      const scale = quality === 'medium' ? 0.25 : quality === 'high' ? 0.35 : 0.5;
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * scale)),
        Math.max(1, Math.floor(h * scale))
      );
    }
  }

  private syncPasses(): void {
    if (this.isSoftwareGl) {
      this.bloomPass.enabled = false;
      this.gradingPass.enabled = false;
      this.fxaaPass.enabled = false;
      return;
    }

    const isLow = this.quality === 'low';
    this.bloomPass.enabled = this.bloomEnabled && !isLow;
    // Always run ACES grading + CAS sharpening pass when composer is active
    const wantGrading =
      !isLow || this.ambientOcclusionEnabled || this.motionBlurEnabled;
    this.gradingPass.enabled = wantGrading;
    // Hardware WebGL2 MSAA handles anti-aliasing cleanly with zero texture smear; only use FXAA fallback if MSAA == 0
    const nextSamples =
      this.antiAliasingEnabled && !this.isMobileGpu && this.renderer.capabilities.isWebGL2 ? 4 : 0;
    if (this.renderTarget.samples !== nextSamples) {
      this.msaaSamples = nextSamples;
      this.renderTarget.samples = nextSamples;
      this.renderTarget.dispose();
    }
    this.fxaaPass.enabled = this.antiAliasingEnabled && this.msaaSamples === 0;

    const aoAmt = !this.ambientOcclusionEnabled
      ? 0
      : this.quality === 'ultra'
        ? 0.28
        : this.quality === 'high'
          ? 0.22
          : 0.16;
    this.gradingPass.uniforms.uAoStrength.value = aoAmt;
    this.gradingPass.uniforms.uSharpness.value =
      this.quality === 'ultra' ? 0.42 : this.quality === 'high' ? 0.36 : this.quality === 'medium' ? 0.28 : 0.15;
    this.gradingPass.uniforms.uMotionBlur.value = this.motionBlurEnabled
      ? this.quality === 'ultra'
        ? 0.55
        : this.quality === 'high'
          ? 0.42
          : 0.3
      : 0.0;
  }

  public updateMood(mood: ColorGradingParams, nightAmount: number, rainAmount: number): void {
    this.gradingPass.uniforms.uExposure.value = mood.exposure;
    this.gradingPass.uniforms.uContrast.value = mood.contrast;
    this.gradingPass.uniforms.uSaturation.value = mood.saturation;
    this.gradingPass.uniforms.uShadowTint.value.set(...mood.shadowTint);
    this.gradingPass.uniforms.uHighlightTint.value.set(...mood.highlightTint);
    this.gradingPass.uniforms.uMidtoneGamma.value.set(...mood.midtoneGamma);
    this.gradingPass.uniforms.uVignette.value = mood.vignette;

    if (this.quality !== 'low' && !this.isSoftwareGl && this.bloomEnabled) {
      const baseStrength =
        this.quality === 'ultra' ? 0.18 : this.quality === 'high' ? 0.14 : 0.1;
      this.bloomPass.strength = baseStrength + nightAmount * 0.14 + rainAmount * 0.06;
    }

    this.renderer.toneMappingExposure = mood.exposure;
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const dpr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    const scale = this.quality === 'medium' ? 0.25 : this.quality === 'high' ? 0.35 : 0.5;
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(w * scale)),
      Math.max(1, Math.floor(h * scale))
    );
    const invW = 1 / Math.max(1, w * dpr);
    const invH = 1 / Math.max(1, h * dpr);
    this.fxaaPass.material.uniforms['resolution'].value.set(invW, invH);
    this.gradingPass.uniforms.uTexelSize.value.set(invW, invH);
  }

  public render(scene: THREE.Scene, camera: THREE.Camera): void {
    const useDirect =
      this.isSoftwareGl ||
      this.isMobileGpu ||
      (this.quality === 'low' &&
        !this.bloomPass.enabled &&
        !this.fxaaPass.enabled &&
        !this.ambientOcclusionEnabled &&
        !this.motionBlurEnabled);
    if (useDirect) {
      this.renderer.render(scene, camera);
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}

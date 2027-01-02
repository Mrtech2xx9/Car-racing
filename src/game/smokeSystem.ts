import * as THREE from 'three';
import { GraphicsQuality } from './types';

export type SmokeKind =
  | 'tire'
  | 'burnout'
  | 'spray'
  | 'dust'
  | 'sand'
  | 'snow'
  | 'exhaust'
  | 'shift'
  | 'nos'
  | 'engineSteam'
  | 'engineDark'
  | 'impact';

export interface SmokeEnvParams {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  ambientColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  windX: number;
  windZ: number;
}

const MAX_PUFFS = 720;

const QUALITY_CAPS: Record<GraphicsQuality, { max: number; rate: number }> = {
  low: { max: 160, rate: 0.42 },
  medium: { max: 320, rate: 0.72 },
  high: { max: 520, rate: 1.0 },
  ultra: { max: 720, rate: 1.35 },
};

// Fast deterministic 2D value noise + fBM for organic cloud atlas generation
function hash2(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2(x: number, y: number, seed: number, octaves = 5): number {
  let value = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2(x * freq, y * freq, seed + i * 19.3);
    freq *= 2.04;
    amp *= 0.5;
  }
  return value;
}

/**
 * Generates a 2x2 procedural billowing smoke sprite atlas on a 512x512 canvas.
 * Channel packing:
 *   R = soft cloud density / alpha
 *   G = directional light crest bevel (lit top-left, shadowed bottom-right)
 *   B = internal ambient self-occlusion (deep puffy core shading)
 */
function buildSmokeAtlasTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;

  const densityField = new Float32Array(half * half);

  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const cellIdx = cy * 2 + cx;
      const seed = 3.7 + cellIdx * 31.17;
      const ox = cx * half;
      const oy = cy * half;

      // Pass 1: warped multi-octave billowing density field per cell
      for (let py = 0; py < half; py++) {
        const ny = (py / (half - 1)) * 2 - 1;
        for (let px = 0; px < half; px++) {
          const nx = (px / (half - 1)) * 2 - 1;
          const r = Math.hypot(nx, ny);
          if (r >= 0.995) {
            densityField[py * half + px] = 0;
            continue;
          }

          // Domain warping gives curling turbulent wisps
          const wx = fbm2(nx * 2.1 + 1.3, ny * 2.1 - 0.7, seed + 5.1, 3) - 0.5;
          const wy = fbm2(nx * 2.1 - 1.1, ny * 2.1 + 1.5, seed + 11.4, 3) - 0.5;
          const baseFbm = fbm2(nx * 2.55 + wx * 1.15, ny * 2.55 + wy * 1.15, seed, 5);
          const fineDetail = fbm2(nx * 5.2 - wy * 0.8, ny * 5.2 + wx * 0.8, seed + 23.0, 3);

          // Multi-lobe radial silhouette so each puff feels like stacked billows
          let lobes = Math.exp(-r * r * 3.1);
          const l1x = nx - (Math.sin(seed * 1.7) * 0.24);
          const l1y = ny - (Math.cos(seed * 1.3) * 0.2);
          const l2x = nx + (Math.cos(seed * 2.1) * 0.26);
          const l2y = ny - (Math.sin(seed * 1.9) * 0.18);
          lobes += Math.exp(-(l1x * l1x + l1y * l1y) * 5.4) * 0.52;
          lobes += Math.exp(-(l2x * l2x + l2y * l2y) * 6.0) * 0.44;
          lobes = Math.min(1.0, lobes);

          // Strict radial feather to zero at borders (prevents quad seam artifacts)
          const edgeFade = 1.0 - THREE.MathUtils.smoothstep(r, 0.58, 0.97);
          const raw = lobes * (0.42 + baseFbm * 0.78 + (fineDetail - 0.5) * 0.26) * edgeFade;
          densityField[py * half + px] = Math.max(0, Math.min(1, Math.pow(Math.max(0, raw), 1.18) * 1.32));
        }
      }

      // Pass 2: compute directional relief + self-occlusion from density gradients
      for (let py = 0; py < half; py++) {
        const ny = (py / (half - 1)) * 2 - 1;
        const y0 = Math.max(0, py - 3);
        const y1 = Math.min(half - 1, py + 3);
        for (let px = 0; px < half; px++) {
          const nx = (px / (half - 1)) * 2 - 1;
          const x0 = Math.max(0, px - 3);
          const x1 = Math.min(half - 1, px + 3);

          const d = densityField[py * half + px];
          // Height gradient -> fake sunlit crest bevel (lit from upper-left bias, blended with shader sun)
          const dx = densityField[py * half + x1] - densityField[py * half + x0];
          const dy = densityField[y1 * half + px] - densityField[y0 * half + px];
          const litCrest = Math.max(0, Math.min(1, 0.54 - (dy * 0.95 + ny * 0.28) - (dx * 0.45 + nx * 0.14) + d * 0.24));
          // Self-occlusion: thick center holds slightly cooler/denser shadow tones
          const ao = Math.max(0, Math.min(1, 1.0 - d * 0.42 + (1.0 - Math.hypot(nx, ny)) * 0.08));

          const di = ((oy + py) * size + (ox + px)) * 4;
          data[di] = Math.round(d * 255);
          data[di + 1] = Math.round(litCrest * 255);
          data[di + 2] = Math.round(ao * 255);
          data[di + 3] = Math.round(d * 255);
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace; // data-packed density/relief/ao
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const SMOKE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPos;
  attribute vec2 aSize;
  attribute vec3 aColor;
  attribute vec2 aAlphaRot;
  attribute vec3 aCellErode;

  uniform vec3 uSunDir;
  uniform vec3 uCameraPos;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAge;
  varying float vErode;
  varying float vFogDepth;
  varying float vWorldY;
  varying float vBackScatter;
  varying float vSunFacing;

  void main() {
    float alpha = aAlphaRot.x;
    if (alpha <= 0.002 || aSize.x <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 0.0);
      vAlpha = 0.0;
      return;
    }

    // Extract camera right & up vectors from viewMatrix so quads always face camera
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

    float rot = aAlphaRot.y;
    float cs = cos(rot);
    float sn = sin(rot);
    vec2 local = vec2(
      position.x * cs - position.y * sn,
      position.x * sn + position.y * cs
    ) * aSize;

    vec3 worldPos = aPos + camRight * local.x + camUp * local.y;
    vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    // Select 1 of 4 atlas cells with slight inset to avoid neighbor texel bleed
    float cell = floor(aCellErode.x + 0.5);
    vec2 cellOrigin = vec2(mod(cell, 2.0), floor(cell * 0.5)) * 0.5;
    vec2 insetUv = uv * 0.46 + 0.02;
    vUv = cellOrigin + insetUv;

    vColor = aColor;
    vAlpha = alpha;
    vAge = aCellErode.y;
    vErode = aCellErode.z;
    vFogDepth = -mvPos.z;
    vWorldY = worldPos.y;

    // Forward Mie-like light scattering when looking through smoke toward the sun
    vec3 toCam = normalize(uCameraPos - aPos);
    vec3 toSun = normalize(uSunDir);
    float cosTheta = dot(-toCam, toSun);
    vBackScatter = pow(max(0.0, cosTheta), 3.0) * 0.55;
    // Directional crest light alignment with screen-space sun elevation
    vSunFacing = clamp(dot(camUp, toSun) * 0.5 + 0.55, 0.25, 1.0);
  }
`;

const SMOKE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAge;
  varying float vErode;
  varying float vFogDepth;
  varying float vWorldY;
  varying float vBackScatter;
  varying float vSunFacing;

  void main() {
    if (vAlpha <= 0.002) discard;

    vec4 packed = texture2D(uAtlas, vUv);
    float density = packed.r;
    float relief = packed.g;
    float ao = packed.b;

    // Organic density erosion: edges wisp away smoothly as puff ages
    float cutoff = vAge * vErode;
    float erodedAlpha = smoothstep(cutoff, cutoff + 0.48, density);
    // Soft ground contact fade so billboards never clip harshly into asphalt
    float groundFade = smoothstep(0.015, 0.36, vWorldY);
    float finalAlpha = erodedAlpha * vAlpha * groundFade;
    if (finalAlpha <= 0.004) discard;

    // Volumetric dual-tone lighting: cool ambient shadow core + warm sunlit crests
    float lightMix = clamp(relief * vSunFacing + (1.0 - density) * 0.14, 0.0, 1.0);
    vec3 lit = mix(uAmbientColor * 0.72, uSunColor * 1.18 + uAmbientColor * 0.28, lightMix);
    // Darken slightly where smoke is thickest (self-shadowing) and near asphalt
    float groundBounce = mix(0.84, 1.0, smoothstep(0.0, 1.4, vWorldY));
    vec3 smokeCol = vColor * lit * (0.76 + ao * 0.34) * groundBounce;
    // Add crisp backlit silver scatter when smoke crosses between camera and sun
    smokeCol += uSunColor * vBackScatter * (1.0 - density * 0.55) * 0.55;

    // Exponential scene fog matching the environment atmosphere
    float fogFactor = 1.0 - exp(-pow(uFogDensity * vFogDepth, 2.0));
    smokeCol = mix(smokeCol, uFogColor, clamp(fogFactor, 0.0, 0.92));

    gl_FragColor = vec4(smokeCol, clamp(finalAlpha, 0.0, 0.92));
  }
`;

const _tmpColor = new THREE.Color();

export class VolumetricSmokeSystem {
  public readonly mesh: THREE.Mesh;

  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  private readonly atlas: THREE.CanvasTexture;

  // Dynamic per-instance GPU buffers
  private readonly bufPos = new Float32Array(MAX_PUFFS * 3);
  private readonly bufSize = new Float32Array(MAX_PUFFS * 2);
  private readonly bufColor = new Float32Array(MAX_PUFFS * 3);
  private readonly bufAlphaRot = new Float32Array(MAX_PUFFS * 2);
  private readonly bufCellErode = new Float32Array(MAX_PUFFS * 3);

  private readonly attrPos: THREE.InstancedBufferAttribute;
  private readonly attrSize: THREE.InstancedBufferAttribute;
  private readonly attrColor: THREE.InstancedBufferAttribute;
  private readonly attrAlphaRot: THREE.InstancedBufferAttribute;
  private readonly attrCellErode: THREE.InstancedBufferAttribute;

  // Simulation state arrays (SoA layout -> cache-friendly, zero GC)
  private readonly px = new Float32Array(MAX_PUFFS);
  private readonly py = new Float32Array(MAX_PUFFS);
  private readonly pz = new Float32Array(MAX_PUFFS);
  private readonly vx = new Float32Array(MAX_PUFFS);
  private readonly vy = new Float32Array(MAX_PUFFS);
  private readonly vz = new Float32Array(MAX_PUFFS);
  private readonly age = new Float32Array(MAX_PUFFS);
  private readonly maxLife = new Float32Array(MAX_PUFFS);
  private readonly startSize = new Float32Array(MAX_PUFFS);
  private readonly endSize = new Float32Array(MAX_PUFFS);
  private readonly baseAlpha = new Float32Array(MAX_PUFFS);
  private readonly rot = new Float32Array(MAX_PUFFS);
  private readonly rotSpeed = new Float32Array(MAX_PUFFS);
  private readonly drag = new Float32Array(MAX_PUFFS);
  private readonly buoyancy = new Float32Array(MAX_PUFFS);
  private readonly turb = new Float32Array(MAX_PUFFS);
  private readonly cr = new Float32Array(MAX_PUFFS);
  private readonly cg = new Float32Array(MAX_PUFFS);
  private readonly cb = new Float32Array(MAX_PUFFS);
  private readonly cell = new Float32Array(MAX_PUFFS);
  private readonly erode = new Float32Array(MAX_PUFFS);
  private readonly phase = new Float32Array(MAX_PUFFS);

  private cursor = 0;
  private maxActive = 520;
  private rateScale = 1.0;
  private isSoftwareGl: boolean;
  private time = 0;
  private windX = 0.8;
  private windZ = 0.4;
  private hasActivePuffs = false;

  constructor(isSoftwareGl = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.atlas = buildSmokeAtlasTexture(isSoftwareGl ? 256 : 512);

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = baseQuad.index;
    this.geo.attributes.position = baseQuad.attributes.position;
    this.geo.attributes.uv = baseQuad.attributes.uv;
    this.geo.instanceCount = MAX_PUFFS;
    baseQuad.dispose();

    this.attrPos = new THREE.InstancedBufferAttribute(this.bufPos, 3);
    this.attrPos.setUsage(THREE.DynamicDrawUsage);
    this.attrSize = new THREE.InstancedBufferAttribute(this.bufSize, 2);
    this.attrSize.setUsage(THREE.DynamicDrawUsage);
    this.attrColor = new THREE.InstancedBufferAttribute(this.bufColor, 3);
    this.attrColor.setUsage(THREE.DynamicDrawUsage);
    this.attrAlphaRot = new THREE.InstancedBufferAttribute(this.bufAlphaRot, 2);
    this.attrAlphaRot.setUsage(THREE.DynamicDrawUsage);
    this.attrCellErode = new THREE.InstancedBufferAttribute(this.bufCellErode, 3);
    this.attrCellErode.setUsage(THREE.DynamicDrawUsage);

    this.geo.setAttribute('aPos', this.attrPos);
    this.geo.setAttribute('aSize', this.attrSize);
    this.geo.setAttribute('aColor', this.attrColor);
    this.geo.setAttribute('aAlphaRot', this.attrAlphaRot);
    this.geo.setAttribute('aCellErode', this.attrCellErode);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.atlas },
        uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
        uSunColor: { value: new THREE.Color(0xfff4df) },
        uAmbientColor: { value: new THREE.Color(0x889cb4) },
        uFogColor: { value: new THREE.Color(0x8faac6) },
        uFogDensity: { value: 0.0012 },
        uCameraPos: { value: new THREE.Vector3() },
      },
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;

    this.setQuality('high');
  }

  public setQuality(quality: GraphicsQuality): void {
    const cfg = QUALITY_CAPS[quality] || QUALITY_CAPS.high;
    this.maxActive = this.isSoftwareGl ? Math.min(200, cfg.max) : cfg.max;
    this.rateScale = this.isSoftwareGl ? Math.min(0.65, cfg.rate) : cfg.rate;
    this.geo.instanceCount = this.maxActive;
    // Clear any stale entries outside the new cap
    for (let i = this.maxActive; i < MAX_PUFFS; i++) {
      this.age[i] = this.maxLife[i] = 0;
      this.bufAlphaRot[i * 2] = 0;
    }
    this.cursor = this.cursor % this.maxActive;
  }

  public getEmissionScale(): number {
    return this.rateScale;
  }

  public setEnvironment(env: SmokeEnvParams): void {
    this.mat.uniforms.uSunDir.value.copy(env.sunDir).normalize();
    this.mat.uniforms.uSunColor.value.copy(env.sunColor);
    this.mat.uniforms.uAmbientColor.value.copy(env.ambientColor);
    this.mat.uniforms.uFogColor.value.copy(env.fogColor);
    this.mat.uniforms.uFogDensity.value = env.fogDensity;
    this.windX = env.windX;
    this.windZ = env.windZ;
  }

  public clear(): void {
    this.age.fill(0);
    this.maxLife.fill(0);
    this.bufAlphaRot.fill(0);
    this.bufSize.fill(0);
    this.attrAlphaRot.needsUpdate = true;
    this.attrSize.needsUpdate = true;
    this.hasActivePuffs = false;
  }

  /**
   * Spawns a single physical smoke puff at (x, y, z) with initial velocity (vx, vy, vz).
   */
  public spawn(
    kind: SmokeKind,
    x: number,
    y: number,
    z: number,
    initVx: number,
    initVy: number,
    initVz: number,
    intensity = 1.0
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxActive;

    const k = Math.max(0.25, Math.min(1.6, intensity));
    const jitter = () => Math.random() - 0.5;

    let life = 1.4;
    let s0 = 0.55;
    let s1 = 3.2;
    let alpha = 0.42;
    let drag = 1.8;
    let buoy = 0.9;
    let turb = 1.3;
    let erode = 0.56;
    let r = 0.92;
    let g = 0.93;
    let b = 0.95;

    switch (kind) {
      case 'burnout':
        life = 1.85 + Math.random() * 1.15;
        s0 = 0.58 + Math.random() * 0.25;
        s1 = (4.4 + Math.random() * 2.1) * (0.85 + k * 0.28);
        alpha = Math.min(0.68, (0.44 + Math.random() * 0.14) * k);
        drag = 1.65;
        buoy = 1.25 + Math.random() * 0.55;
        turb = 1.9;
        erode = 0.52;
        r = 0.93; g = 0.94; b = 0.97; // dense rubber white-blue
        break;
      case 'tire':
        life = 1.35 + Math.random() * 0.95;
        s0 = 0.48 + Math.random() * 0.22;
        s1 = (3.4 + Math.random() * 1.7) * (0.8 + k * 0.3);
        alpha = Math.min(0.58, (0.34 + Math.random() * 0.12) * k);
        drag = 1.9;
        buoy = 0.95 + Math.random() * 0.45;
        turb = 1.65;
        erode = 0.56;
        r = 0.91; g = 0.92; b = 0.96;
        break;
      case 'spray':
        life = 0.68 + Math.random() * 0.42;
        s0 = 0.42 + Math.random() * 0.2;
        s1 = 2.6 + Math.random() * 1.2;
        alpha = Math.min(0.46, 0.28 * k);
        drag = 2.4;
        buoy = -0.8; // spray mist arcs up then settles back onto road
        turb = 1.1;
        erode = 0.66;
        r = 0.82; g = 0.88; b = 0.96;
        break;
      case 'dust':
        life = 1.2 + Math.random() * 0.85;
        s0 = 0.52 + Math.random() * 0.2;
        s1 = 3.5 + Math.random() * 1.8;
        alpha = Math.min(0.52, 0.36 * k);
        drag = 1.9;
        buoy = 0.42;
        turb = 1.5;
        erode = 0.58;
        r = 0.66; g = 0.55; b = 0.42;
        break;
      case 'sand':
        life = 1.25 + Math.random() * 0.9;
        s0 = 0.56 + Math.random() * 0.22;
        s1 = 3.9 + Math.random() * 1.9;
        alpha = Math.min(0.56, 0.4 * k);
        drag = 1.75;
        buoy = 0.35;
        turb = 1.65;
        erode = 0.55;
        r = 0.86; g = 0.72; b = 0.50;
        break;
      case 'snow':
        life = 0.95 + Math.random() * 0.65;
        s0 = 0.48 + Math.random() * 0.18;
        s1 = 3.0 + Math.random() * 1.4;
        alpha = Math.min(0.58, 0.42 * k);
        drag = 2.05;
        buoy = -0.35;
        turb = 1.3;
        erode = 0.62;
        r = 0.95; g = 0.97; b = 1.0;
        break;
      case 'exhaust':
        life = 0.46 + Math.random() * 0.28;
        s0 = 0.16 + Math.random() * 0.08;
        s1 = 0.95 + Math.random() * 0.45;
        alpha = Math.min(0.32, 0.2 * k);
        drag = 3.4;
        buoy = 0.75;
        turb = 0.9;
        erode = 0.72;
        r = 0.64; g = 0.67; b = 0.72;
        break;
      case 'shift':
        life = 0.62 + Math.random() * 0.35;
        s0 = 0.24 + Math.random() * 0.1;
        s1 = 1.55 + Math.random() * 0.55;
        alpha = Math.min(0.46, 0.34 * k);
        drag = 2.8;
        buoy = 0.95;
        turb = 1.25;
        erode = 0.64;
        r = 0.36; g = 0.38; b = 0.42; // brief rich carbon puff on upshift
        break;
      case 'nos':
        life = 0.42 + Math.random() * 0.26;
        s0 = 0.26 + Math.random() * 0.12;
        s1 = 1.45 + Math.random() * 0.5;
        alpha = Math.min(0.46, 0.34 * k);
        drag = 3.1;
        buoy = 0.4;
        turb = 1.1;
        erode = 0.68;
        r = 0.56; g = 0.84; b = 1.0; // icy cryogenic NOS vapor
        break;
      case 'engineSteam':
        life = 1.15 + Math.random() * 0.75;
        s0 = 0.28 + Math.random() * 0.14;
        s1 = 2.15 + Math.random() * 1.1;
        alpha = Math.min(0.5, 0.34 * k);
        drag = 2.1;
        buoy = 2.1 + Math.random() * 0.6;
        turb = 1.45;
        erode = 0.56;
        r = 0.86; g = 0.88; b = 0.91;
        break;
      case 'engineDark':
        life = 1.45 + Math.random() * 0.95;
        s0 = 0.34 + Math.random() * 0.16;
        s1 = 2.85 + Math.random() * 1.45;
        alpha = Math.min(0.68, 0.5 * k);
        drag = 1.85;
        buoy = 2.6 + Math.random() * 0.8;
        turb = 1.75;
        erode = 0.48;
        r = 0.16; g = 0.16; b = 0.18; // thick black-charcoal engine smoke
        break;
      case 'impact':
        life = 1.1 + Math.random() * 0.7;
        s0 = 0.55 + Math.random() * 0.25;
        s1 = 3.4 + Math.random() * 1.6;
        alpha = Math.min(0.58, 0.44 * k);
        drag = 2.3;
        buoy = 0.9;
        turb = 1.9;
        erode = 0.56;
        r = 0.72; g = 0.69; b = 0.64;
        break;
    }

    // Store slightly randomized color tone so overlapping puffs have natural depth
    const toneJitter = 0.92 + Math.random() * 0.14;
    _tmpColor.setRGB(
      Math.min(1, r * toneJitter),
      Math.min(1, g * toneJitter),
      Math.min(1, b * toneJitter)
    ).convertSRGBToLinear();

    this.px[i] = x + jitter() * 0.28;
    this.py[i] = Math.max(0.08, y + jitter() * 0.12);
    this.pz[i] = z + jitter() * 0.28;
    this.vx[i] = initVx + jitter() * 1.3;
    this.vy[i] = initVy + Math.random() * 0.65;
    this.vz[i] = initVz + jitter() * 1.3;
    this.age[i] = 0.0001;
    this.maxLife[i] = life;
    this.startSize[i] = s0;
    this.endSize[i] = s1;
    this.baseAlpha[i] = alpha;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.rotSpeed[i] = (Math.random() - 0.5) * (kind === 'spray' ? 2.4 : 1.35);
    this.drag[i] = drag;
    this.buoyancy[i] = buoy;
    this.turb[i] = turb;
    this.cr[i] = _tmpColor.r;
    this.cg[i] = _tmpColor.g;
    this.cb[i] = _tmpColor.b;
    this.cell[i] = Math.floor(Math.random() * 4);
    this.erode[i] = erode;
    this.phase[i] = Math.random() * 100;
    this.hasActivePuffs = true;
  }

  /**
   * Emits a smooth burst distributed between previous and current world positions
   * so high-speed drifts create continuous billowing smoke ribbons with zero gaps.
   */
  public emitSegment(
    kind: SmokeKind,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    count: number,
    vx: number,
    vy: number,
    vz: number,
    intensity: number
  ): void {
    const n = Math.max(1, Math.floor(count));
    for (let s = 0; s < n; s++) {
      const t = n === 1 ? Math.random() : (s + Math.random() * 0.6) / n;
      this.spawn(
        kind,
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t,
        z0 + (z1 - z0) * t,
        vx,
        vy,
        vz,
        intensity
      );
    }
  }

  public update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    if (!this.hasActivePuffs) return;
    this.mat.uniforms.uCameraPos.value.copy(camera.position);

    const n = this.maxActive;
    const tGlobal = this.time * 1.15;
    let aliveCount = 0;

    for (let i = 0; i < n; i++) {
      const ml = this.maxLife[i];
      if (ml <= 0) {
        this.bufAlphaRot[i * 2] = 0;
        continue;
      }

      const nextAge = this.age[i] + dt;
      if (nextAge >= ml) {
        this.maxLife[i] = 0;
        this.age[i] = 0;
        this.bufAlphaRot[i * 2] = 0;
        this.bufSize[i * 2] = 0;
        this.bufSize[i * 2 + 1] = 0;
        continue;
      }

      aliveCount++;
      this.age[i] = nextAge;
      const u = nextAge / ml; // 0..1 normalized life

      // Exponential aerodynamic drag pulling velocity toward ambient wind
      const dFactor = Math.exp(-this.drag[i] * dt);
      let vx = this.vx[i] * dFactor + this.windX * (1 - dFactor);
      let vz = this.vz[i] * dFactor + this.windZ * (1 - dFactor);
      let vy = this.vy[i] * Math.exp(-1.15 * dt) + this.buoyancy[i] * dt;

      // Subtle curl/swirl turbulence so billowing trails separate organically
      const ph = this.phase[i];
      const curl = this.turb[i] * (0.35 + u * 0.65) * dt;
      vx += Math.sin(tGlobal + ph + this.py[i] * 0.9) * curl;
      vz += Math.cos(tGlobal * 0.92 + ph * 1.3 + this.px[i] * 0.25) * curl;

      let x = this.px[i] + vx * dt;
      let y = this.py[i] + vy * dt;
      let z = this.pz[i] + vz * dt;

      // Ground cushion: deflect billowing tire smoke outward when rolling near tarmac
      if (y < 0.22) {
        y = 0.22;
        if (vy < 0) vy *= -0.18;
      }

      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.vz[i] = vz;

      // Rotate gently (slower as puff expands for physical angular momentum)
      const rNext = this.rot[i] + this.rotSpeed[i] * (1.0 - u * 0.6) * dt;
      this.rot[i] = rNext;

      // Non-linear expansion: puffs balloon rapidly on launch, then spread softly
      const grow = Math.pow(u, 0.62);
      const sz = this.startSize[i] + (this.endSize[i] - this.startSize[i]) * grow;

      // Soft fade-in (first 11%) and smooth fade-out curve (last 65%)
      const fadeIn = Math.min(1, u / 0.11);
      const fadeOut = Math.pow(Math.max(0, 1 - u), 1.32);
      const alpha = this.baseAlpha[i] * fadeIn * fadeOut;

      const i3 = i * 3;
      const i2 = i * 2;
      this.bufPos[i3] = x;
      this.bufPos[i3 + 1] = y;
      this.bufPos[i3 + 2] = z;
      this.bufSize[i2] = sz;
      this.bufSize[i2 + 1] = sz * (0.94 + Math.sin(ph) * 0.08);
      this.bufColor[i3] = this.cr[i];
      this.bufColor[i3 + 1] = this.cg[i];
      this.bufColor[i3 + 2] = this.cb[i];
      this.bufAlphaRot[i2] = alpha;
      this.bufAlphaRot[i2 + 1] = rNext;
      this.bufCellErode[i3] = this.cell[i];
      this.bufCellErode[i3 + 1] = u;
      this.bufCellErode[i3 + 2] = this.erode[i];
    }

    this.hasActivePuffs = aliveCount > 0;
    const r3 = n * 3;
    const r2 = n * 2;
    this.attrPos.clearUpdateRanges();
    this.attrPos.addUpdateRange(0, r3);
    this.attrPos.needsUpdate = true;

    this.attrSize.clearUpdateRanges();
    this.attrSize.addUpdateRange(0, r2);
    this.attrSize.needsUpdate = true;

    this.attrColor.clearUpdateRanges();
    this.attrColor.addUpdateRange(0, r3);
    this.attrColor.needsUpdate = true;

    this.attrAlphaRot.clearUpdateRanges();
    this.attrAlphaRot.addUpdateRange(0, r2);
    this.attrAlphaRot.needsUpdate = true;

    this.attrCellErode.clearUpdateRanges();
    this.attrCellErode.addUpdateRange(0, r3);
    this.attrCellErode.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.atlas.dispose();
  }
}

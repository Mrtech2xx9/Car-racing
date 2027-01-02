import * as THREE from 'three';
import { createSimplexSampler } from './graphicsManager';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltAoMap: THREE.CanvasTexture;
  kerbMap: THREE.CanvasTexture;
  kerbNormalMap: THREE.CanvasTexture;
  gantryMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.CanvasTexture;
  terrainRoughnessMap: THREE.CanvasTexture;
  terrainAoMap: THREE.CanvasTexture;
  buildingMap: THREE.CanvasTexture;
  buildingNormalMap: THREE.CanvasTexture;
  buildingRoughnessMap: THREE.CanvasTexture;
  buildingMetalnessMap: THREE.CanvasTexture;
  buildingEmissiveMap: THREE.CanvasTexture;
  buildingAoMap: THREE.CanvasTexture;
  tireNormalMap: THREE.CanvasTexture;
  tireRoughnessMap: THREE.CanvasTexture;
  carbonNormalMap: THREE.CanvasTexture;
  carbonRoughnessMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormalMap: THREE.CanvasTexture;
  leafClusterMap: THREE.CanvasTexture;
  coniferBoughMap: THREE.CanvasTexture;
  palmFrondMap: THREE.CanvasTexture;
  grassTuftMap: THREE.CanvasTexture;
  facadeMap: THREE.CanvasTexture;
  facadeNormalMap: THREE.CanvasTexture;
  sponsorBoardMap: THREE.CanvasTexture;
  chevronSignMap: THREE.CanvasTexture;
  racingBannerMap: THREE.CanvasTexture;
  guardrailNormalMap: THREE.CanvasTexture;
  stoneTunnelMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

/** Deterministic fast PRNG so PBR maps are consistent across reloads. */
function makeRand(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Converts a grayscale heightfield Float32Array (0..1) into a tangent-space normal DataTexture / CanvasTexture. */
function heightToNormalCanvas(
  height: Float32Array,
  size: number,
  strength: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const at = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  opts: { srgb?: boolean; repeat?: [number, number]; clamp?: boolean } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  tex.anisotropy = anisotropy;
  tex.channel = 0;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(
  maxAnisotropy: number,
  roadBaseHex: string,
  groundHex: string,
  secondaryHex: string,
  highRes = true
): ProceduralTextureSet {
  const size = highRes ? 512 : 256;
  const pbrSize = highRes ? 256 : 128;
  const rand = makeRand(918273);

  // 1. ASPHALT PBR SET (albedo + normal + roughness + AO)
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = size;
  roadCanvas.height = size;
  const rctx = roadCanvas.getContext('2d')!;
  rctx.fillStyle = roadBaseHex || '#1e2127';
  rctx.fillRect(0, 0, size, size);

  // Subtle worn rubber racing tracks
  for (const cx of [0.29, 0.71]) {
    const g = rctx.createLinearGradient(size * (cx - 0.11), 0, size * (cx + 0.11), 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = g;
    rctx.fillRect(size * (cx - 0.12), 0, size * 0.24, size);
  }

  // Organic Simplex fBM asphalt tonal weathering (#44)
  const simplex = createSimplexSampler(918273);
  const patchStep = Math.max(4, Math.floor(size / 64));
  for (let py = 0; py < size; py += patchStep) {
    for (let px = 0; px < size; px += patchStep) {
      const n = simplex.fbm2D(px * 0.025, py * 0.025, 3);
      if (n > 0.14) {
        rctx.fillStyle = `rgba(255,255,255,${Math.min(0.055, n * 0.08)})`;
        rctx.fillRect(px, py, patchStep, patchStep);
      } else if (n < -0.14) {
        rctx.fillStyle = `rgba(0,0,0,${Math.min(0.11, -n * 0.14)})`;
        rctx.fillRect(px, py, patchStep, patchStep);
      }
    }
  }

  // Stone aggregate grain
  const grainCount = Math.floor(size * size * 0.032);
  for (let i = 0; i < grainCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const shade = 44 + Math.floor(rand() * 72);
    rctx.fillStyle = `rgba(${shade},${shade},${shade + 4},0.22)`;
    rctx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt repair patches (slightly darker/newer tarmac rectangles)
  for (let i = 0; i < 3; i++) {
    const px = size * (0.14 + rand() * 0.56);
    const py = rand() * size * 0.85;
    const pw = size * (0.12 + rand() * 0.14);
    const ph = size * (0.08 + rand() * 0.12);
    rctx.fillStyle = `rgba(22,25,31,${0.26 + rand() * 0.14})`;
    rctx.fillRect(px, py, pw, ph);
    rctx.strokeStyle = 'rgba(10,11,14,0.42)';
    rctx.lineWidth = Math.max(1, size / 320);
    rctx.strokeRect(px, py, pw, ph);
  }

  // Hairline tar seams / micro-cracks
  rctx.strokeStyle = 'rgba(10,12,16,0.38)';
  rctx.lineWidth = Math.max(1, size / 360);
  for (let i = 0; i < 8; i++) {
    rctx.beginPath();
    let cx = rand() * size;
    let cy = rand() * size;
    rctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (rand() - 0.5) * size * 0.18;
      cy += rand() * size * 0.14;
      rctx.lineTo(cx, cy);
    }
    rctx.stroke();
  }

  // Faint curved tire rubber skid marks near worn lanes
  rctx.strokeStyle = 'rgba(8,9,12,0.20)';
  rctx.lineWidth = Math.max(2, size * 0.014);
  for (const lane of [0.27, 0.34, 0.66, 0.73]) {
    rctx.beginPath();
    rctx.moveTo(size * lane, 0);
    rctx.bezierCurveTo(
      size * (lane + (rand() - 0.5) * 0.04),
      size * 0.35,
      size * (lane + (rand() - 0.5) * 0.04),
      size * 0.65,
      size * lane,
      size
    );
    rctx.stroke();
  }

  // Edge solid white lines, dashed inner lane lines & vivid double yellow highway centerline
  rctx.fillStyle = 'rgba(248,250,252,0.96)';
  const edgeW = Math.max(4, Math.round(size * 0.022));
  const edgeOff = Math.round(size * 0.032);
  rctx.fillRect(edgeOff, 0, edgeW, size);
  rctx.fillRect(size - edgeOff - edgeW, 0, edgeW, size);

  // Outer lane dashed white stripes
  rctx.fillStyle = 'rgba(241,245,249,0.82)';
  const dashStep = Math.round(size * 0.25);
  const laneW = Math.max(3, Math.round(size * 0.012));
  for (let y = Math.round(size * 0.04); y < size; y += dashStep) {
    rctx.fillRect(Math.round(size * 0.26 - laneW * 0.5), y, laneW, Math.round(dashStep * 0.46));
    rctx.fillRect(Math.round(size * 0.74 - laneW * 0.5), y, laneW, Math.round(dashStep * 0.46));
  }

  // Iconic double yellow centerline
  const yellowW = Math.max(3, Math.round(size * 0.014));
  const yellowGap = Math.max(3, Math.round(size * 0.012));
  rctx.fillStyle = '#facc15';
  rctx.fillRect(Math.round(size * 0.5 - yellowGap * 0.5 - yellowW), 0, yellowW, size);
  rctx.fillRect(Math.round(size * 0.5 + yellowGap * 0.5), 0, yellowW, size);

  const asphaltMap = finalizeTex(roadCanvas, maxAnisotropy, { srgb: true });

  // Asphalt heightfield -> normal, roughness, AO
  const aspHeight = new Float32Array(pbrSize * pbrSize);
  const aspRoughCanvas = document.createElement('canvas');
  aspRoughCanvas.width = pbrSize;
  aspRoughCanvas.height = pbrSize;
  const arCtx = aspRoughCanvas.getContext('2d')!;
  const aspAoCanvas = document.createElement('canvas');
  aspAoCanvas.width = pbrSize;
  aspAoCanvas.height = pbrSize;
  const aaCtx = aspAoCanvas.getContext('2d')!;
  const arImg = arCtx.createImageData(pbrSize, pbrSize);
  const aaImg = aaCtx.createImageData(pbrSize, pbrSize);

  for (let y = 0; y < pbrSize; y++) {
    for (let x = 0; x < pbrSize; x++) {
      const u = x / pbrSize;
      const v = y / pbrSize;
      const micro = simplex.fbm2D(u * 14, v * 14, 3);
      const n1 = Math.sin(u * 40 + Math.cos(v * 33) * 1.3) * 0.08 + micro * 0.16;
      const pebble = rand();
      const groove =
        Math.exp(-Math.pow((u - 0.29) / 0.078, 2)) + Math.exp(-Math.pow((u - 0.71) / 0.078, 2));
      const h = 0.36 + pebble * 0.44 + n1 - groove * 0.14;
      const i = y * pbrSize + x;
      aspHeight[i] = Math.max(0, Math.min(1, h));

      // Worn tire lanes polish smoother than coarse aggregate shoulders (real tarmac light response)
      const rough = Math.max(42, Math.min(220, Math.round(176 - groove * 84 - pebble * 24 + micro * 22)));
      const ao = Math.max(145, Math.min(255, Math.round(202 + h * 52 - (u < 0.05 || u > 0.95 ? 40 : 0))));
      const p = i * 4;
      arImg.data[p] = arImg.data[p + 1] = arImg.data[p + 2] = rough;
      arImg.data[p + 3] = 255;
      aaImg.data[p] = aaImg.data[p + 1] = aaImg.data[p + 2] = ao;
      aaImg.data[p + 3] = 255;
    }
  }
  arCtx.putImageData(arImg, 0, 0);
  aaCtx.putImageData(aaImg, 0, 0);

  const asphaltNormalMap = finalizeTex(heightToNormalCanvas(aspHeight, pbrSize, 2.55), maxAnisotropy);
  const asphaltRoughness = finalizeTex(aspRoughCanvas, maxAnisotropy);
  const asphaltAoMap = finalizeTex(aspAoCanvas, maxAnisotropy);

  // 2. KERB PBR SET (albedo + beveled normal)
  const kerbCanvas = document.createElement('canvas');
  kerbCanvas.width = 128;
  kerbCanvas.height = 256;
  const kctx = kerbCanvas.getContext('2d')!;
  const kHeight = new Float32Array(128 * 256);
  for (let i = 0; i < 4; i++) {
    kctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f4f4f5';
    kctx.fillRect(0, i * 64, 128, 64);
  }
  kctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 450; i++) {
    kctx.fillRect(rand() * 128, rand() * 256, 2, 2);
  }
  for (let y = 0; y < 128; y++) {
    const ridge = Math.sin((y / 128) * Math.PI * 8) * 0.5 + 0.5;
    for (let x = 0; x < 128; x++) {
      const bevel = Math.min(1, Math.min(x, 127 - x) / 14);
      kHeight[y * 128 + x] = (0.35 + ridge * 0.45) * bevel + rand() * 0.08;
    }
  }
  const kerbMap = finalizeTex(kerbCanvas, maxAnisotropy, { srgb: true });
  const kerbNormalMap = finalizeTex(heightToNormalCanvas(kHeight, 128, 2.8), maxAnisotropy);

  // 3. START/FINISH CHECKERED LINE
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 512;
  startCanvas.height = 128;
  const sctx = startCanvas.getContext('2d')!;
  const sq = 32;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      sctx.fillStyle = (x + y) % 2 === 0 ? '#f8fafc' : '#09090b';
      sctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const startLineMap = finalizeTex(startCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 4. GANTRY BANNER
  const gantryCanvas = document.createElement('canvas');
  gantryCanvas.width = 512;
  gantryCanvas.height = 96;
  const gctx = gantryCanvas.getContext('2d')!;
  gctx.fillStyle = '#09090b';
  gctx.fillRect(0, 0, 512, 96);
  gctx.fillStyle = '#d4af37';
  gctx.fillRect(0, 0, 512, 10);
  gctx.fillRect(0, 86, 512, 10);
  gctx.fillStyle = '#f8fafc';
  gctx.font = 'bold 38px Oxanium, sans-serif';
  gctx.textAlign = 'center';
  gctx.textBaseline = 'middle';
  gctx.fillText('REAL DRIVE RACING', 256, 49);
  const gantryMap = finalizeTex(gantryCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 5. TERRAIN PBR SET (albedo + normal + roughness + AO)
  const terCanvas = document.createElement('canvas');
  terCanvas.width = size;
  terCanvas.height = size;
  const tctx = terCanvas.getContext('2d')!;
  tctx.fillStyle = groundHex;
  tctx.fillRect(0, 0, size, size);
  const terSimplex = createSimplexSampler(441923);
  for (let i = 0; i < 64; i++) {
    tctx.fillStyle = secondaryHex;
    tctx.globalAlpha = 0.06 + rand() * 0.11;
    const rad = (18 + rand() * 52) * (size / 512);
    tctx.beginPath();
    tctx.arc(rand() * size, rand() * size, rad, 0, Math.PI * 2);
    tctx.fill();
  }
  tctx.globalAlpha = 1;
  // Deterministic organic fBM terrain patch modulation (reduces visual tiling on wide vistas)
  const terPatch = Math.max(4, Math.floor(size / 64));
  for (let py = 0; py < size; py += terPatch) {
    for (let px = 0; px < size; px += terPatch) {
      const f = terSimplex.fbm2D((px / size) * 6, (py / size) * 6, 3);
      if (f > 0.12) {
        tctx.fillStyle = `rgba(255,250,235,${Math.min(0.11, f * 0.14)})`;
        tctx.fillRect(px, py, terPatch, terPatch);
      } else if (f < -0.12) {
        tctx.fillStyle = `rgba(12,18,10,${Math.min(0.14, -f * 0.16)})`;
        tctx.fillRect(px, py, terPatch, terPatch);
      }
    }
  }
  for (let i = 0; i < 2800; i++) {
    tctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)';
    tctx.fillRect(rand() * size, rand() * size, 3, 3);
  }
  const terrainMap = finalizeTex(terCanvas, maxAnisotropy, { srgb: true, repeat: [36, 36] });

  const terHeight = new Float32Array(pbrSize * pbrSize);
  const terRoughCanvas = document.createElement('canvas');
  terRoughCanvas.width = pbrSize;
  terRoughCanvas.height = pbrSize;
  const trCtx = terRoughCanvas.getContext('2d')!;
  const terAoCanvas = document.createElement('canvas');
  terAoCanvas.width = pbrSize;
  terAoCanvas.height = pbrSize;
  const taCtx = terAoCanvas.getContext('2d')!;
  const trImg = trCtx.createImageData(pbrSize, pbrSize);
  const taImg = taCtx.createImageData(pbrSize, pbrSize);
  for (let y = 0; y < pbrSize; y++) {
    for (let x = 0; x < pbrSize; x++) {
      const n = terSimplex.fbm2D((x / pbrSize) * 8, (y / pbrSize) * 8, 3);
      const h = Math.max(0, Math.min(1, 0.5 + n * 0.34 + (rand() - 0.5) * 0.28));
      const i = y * pbrSize + x;
      terHeight[i] = h;
      const rough = Math.round(196 + (1 - h) * 54);
      const ao = Math.round(182 + h * 70);
      const p = i * 4;
      trImg.data[p] = trImg.data[p + 1] = trImg.data[p + 2] = rough;
      trImg.data[p + 3] = 255;
      taImg.data[p] = taImg.data[p + 1] = taImg.data[p + 2] = ao;
      taImg.data[p + 3] = 255;
    }
  }
  trCtx.putImageData(trImg, 0, 0);
  taCtx.putImageData(taImg, 0, 0);
  const terrainNormalMap = finalizeTex(heightToNormalCanvas(terHeight, pbrSize, 1.8), maxAnisotropy, {
    repeat: [36, 36],
  });
  const terrainRoughnessMap = finalizeTex(terRoughCanvas, maxAnisotropy, { repeat: [36, 36] });
  const terrainAoMap = finalizeTex(terAoCanvas, maxAnisotropy, { repeat: [36, 36] });

  // 6. BUILDING ARCHITECTURAL CURTAIN-WALL PBR SET
  const bSize = highRes ? 256 : 128;
  const cols = 4;
  const rows = 8;
  const cw = bSize / cols;
  const ch = bSize / rows;
  const bAlbedo = document.createElement('canvas');
  bAlbedo.width = bSize;
  bAlbedo.height = bSize;
  const baCtx = bAlbedo.getContext('2d')!;
  const bRough = document.createElement('canvas');
  bRough.width = bSize;
  bRough.height = bSize;
  const brCtx = bRough.getContext('2d')!;
  const bMetal = document.createElement('canvas');
  bMetal.width = bSize;
  bMetal.height = bSize;
  const bmCtx = bMetal.getContext('2d')!;
  const bEmis = document.createElement('canvas');
  bEmis.width = bSize;
  bEmis.height = bSize;
  const beCtx = bEmis.getContext('2d')!;
  const bAo = document.createElement('canvas');
  bAo.width = bSize;
  bAo.height = bSize;
  const boCtx = bAo.getContext('2d')!;
  const bHeight = new Float32Array(bSize * bSize);

  // Matte concrete/aluminum mullions
  baCtx.fillStyle = '#363b45';
  baCtx.fillRect(0, 0, bSize, bSize);
  brCtx.fillStyle = '#d4d4d4';
  brCtx.fillRect(0, 0, bSize, bSize);
  bmCtx.fillStyle = '#383838';
  bmCtx.fillRect(0, 0, bSize, bSize);
  beCtx.fillStyle = '#000000';
  beCtx.fillRect(0, 0, bSize, bSize);
  boCtx.fillStyle = '#f2f2f2';
  boCtx.fillRect(0, 0, bSize, bSize);
  bHeight.fill(0.9);

  const padX = Math.max(3, Math.round(cw * 0.14));
  const padY = Math.max(3, Math.round(ch * 0.22));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = Math.round(c * cw + padX);
      const wy = Math.round(r * ch + padY);
      const ww = Math.round(cw - padX * 2);
      const wh = Math.round(ch - padY * 2);
      const tint = rand();
      // Reflective glass pane albedo
      baCtx.fillStyle = tint > 0.5 ? '#1b2b40' : '#243448';
      baCtx.fillRect(wx, wy, ww, wh);
      // Smooth mirror-like glass roughness (very dark)
      brCtx.fillStyle = '#181818';
      brCtx.fillRect(wx, wy, ww, wh);
      // High glass metalness for crisp city/sky reflection
      bmCtx.fillStyle = '#d8d8d8';
      bmCtx.fillRect(wx, wy, ww, wh);
      // Subtle recessed window frame AO
      boCtx.strokeStyle = '#686868';
      boCtx.lineWidth = Math.max(2, padX * 0.7);
      boCtx.strokeRect(wx, wy, ww, wh);
      // Random lit office windows (glow nicely under controlled HDR bloom at night!)
      if (rand() > 0.54) {
        beCtx.fillStyle = rand() > 0.35 ? '#ffd699' : '#b8dcff';
        beCtx.fillRect(wx + 1, wy + 1, Math.max(1, ww - 2), Math.max(1, wh - 2));
      }
      for (let yy = wy; yy < wy + wh && yy < bSize; yy++) {
        for (let xx = wx; xx < wx + ww && xx < bSize; xx++) {
          bHeight[yy * bSize + xx] = 0.22;
        }
      }
    }
  }
  const buildingMap = finalizeTex(bAlbedo, maxAnisotropy, { srgb: true });
  const buildingNormalMap = finalizeTex(heightToNormalCanvas(bHeight, bSize, 2.6), maxAnisotropy);
  const buildingRoughnessMap = finalizeTex(bRough, maxAnisotropy);
  const buildingMetalnessMap = finalizeTex(bMetal, maxAnisotropy);
  const buildingEmissiveMap = finalizeTex(bEmis, maxAnisotropy, { srgb: true });
  const buildingAoMap = finalizeTex(bAo, maxAnisotropy);

  // 7. TIRE TREAD PBR SET (normal + roughness)
  const tireSize = 128;
  const tireH = new Float32Array(tireSize * tireSize);
  const tireRCanvas = document.createElement('canvas');
  tireRCanvas.width = tireSize;
  tireRCanvas.height = tireSize;
  const tireRCtx = tireRCanvas.getContext('2d')!;
  tireRCtx.fillStyle = '#d0d0d0';
  tireRCtx.fillRect(0, 0, tireSize, tireSize);
  for (let y = 0; y < tireSize; y++) {
    for (let x = 0; x < tireSize; x++) {
      const grooveLong = Math.abs(x - 38) < 4 || Math.abs(x - 64) < 5 || Math.abs(x - 90) < 4;
      const chevron = Math.sin((y / tireSize) * Math.PI * 16 + Math.abs(x - 64) * 0.14) > 0.65;
      const isGroove = grooveLong || chevron;
      tireH[y * tireSize + x] = isGroove ? 0.15 : 0.85 + rand() * 0.08;
      if (isGroove) {
        tireRCtx.fillStyle = '#f5f5f5';
        tireRCtx.fillRect(x, y, 1, 1);
      }
    }
  }
  const tireNormalMap = finalizeTex(heightToNormalCanvas(tireH, tireSize, 3.0), maxAnisotropy, {
    repeat: [2, 3],
  });
  const tireRoughnessMap = finalizeTex(tireRCanvas, maxAnisotropy, { repeat: [2, 3] });

  // 8. CARBON FIBER WEAVE PBR SET (normal + roughness)
  const carbSize = 64;
  const carbH = new Float32Array(carbSize * carbSize);
  const carbRCanvas = document.createElement('canvas');
  carbRCanvas.width = carbSize;
  carbRCanvas.height = carbSize;
  const crCtx = carbRCanvas.getContext('2d')!;
  for (let y = 0; y < carbSize; y++) {
    for (let x = 0; x < carbSize; x++) {
      const checker = ((x >> 2) + (y >> 2)) & 1;
      const weave = checker
        ? Math.sin(((x % 4) / 4) * Math.PI)
        : Math.sin(((y % 4) / 4) * Math.PI);
      carbH[y * carbSize + x] = 0.25 + weave * 0.7;
      const rv = checker ? 95 : 138;
      crCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      crCtx.fillRect(x, y, 1, 1);
    }
  }
  const carbonNormalMap = finalizeTex(heightToNormalCanvas(carbH, carbSize, 1.9), maxAnisotropy, {
    repeat: [8, 8],
  });
  const carbonRoughnessMap = finalizeTex(carbRCanvas, maxAnisotropy, { repeat: [8, 8] });

  // 9. TREE BARK PBR SET (albedo + vertical ridge normal map)
  const barkSize = highRes ? 256 : 128;
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = barkSize;
  barkCanvas.height = barkSize;
  const bkCtx = barkCanvas.getContext('2d')!;
  bkCtx.fillStyle = '#4e392a';
  bkCtx.fillRect(0, 0, barkSize, barkSize);
  const barkH = new Float32Array(barkSize * barkSize);
  for (let x = 0; x < barkSize; x++) {
    const furrow =
      Math.sin((x / barkSize) * Math.PI * 18) * 0.32 +
      Math.sin((x / barkSize) * Math.PI * 42 + 1.1) * 0.16;
    for (let y = 0; y < barkSize; y++) {
      const knot = Math.sin((y / barkSize) * Math.PI * 6 + Math.sin(x * 0.12) * 2.1) * 0.12;
      const h = Math.max(0, Math.min(1, 0.52 + furrow + knot + (rand() - 0.5) * 0.2));
      barkH[y * barkSize + x] = h;
      const br = Math.round(52 + h * 48);
      const bg = Math.round(37 + h * 35);
      const bb = Math.round(25 + h * 24);
      bkCtx.fillStyle = `rgb(${br},${bg},${bb})`;
      bkCtx.fillRect(x, y, 1, 1);
    }
  }
  const barkMap = finalizeTex(barkCanvas, maxAnisotropy, { srgb: true, repeat: [1, 2] });
  const barkNormalMap = finalizeTex(heightToNormalCanvas(barkH, barkSize, 3.2), maxAnisotropy, {
    repeat: [1, 2],
  });

  // 10. BROADLEAF / BANYAN / OAK FOLIAGE CLUSTER (alpha-cutout organic twig + leaves)
  const leafSize = 256;
  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = leafSize;
  leafCanvas.height = leafSize;
  const lfCtx = leafCanvas.getContext('2d')!;
  lfCtx.clearRect(0, 0, leafSize, leafSize);
  for (let i = 0; i < 68; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.65) * 86;
    const lx = 128 + Math.cos(ang) * rad;
    const ly = 128 + Math.sin(ang) * rad;
    const lw = 16 + rand() * 20;
    const lh = 9 + rand() * 11;
    lfCtx.save();
    lfCtx.translate(lx, ly);
    lfCtx.rotate(ang + (rand() - 0.5) * 1.4);
    const shade = 185 + Math.floor(rand() * 70);
    const gShade = Math.min(255, Math.round(shade * 1.08));
    lfCtx.fillStyle = `rgb(${Math.round(shade * 0.72)},${gShade},${Math.round(shade * 0.62)})`;
    lfCtx.beginPath();
    lfCtx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    lfCtx.fill();
    lfCtx.strokeStyle = `rgba(255,255,220,0.22)`;
    lfCtx.lineWidth = 1.2;
    lfCtx.beginPath();
    lfCtx.moveTo(-lw * 0.7, 0);
    lfCtx.lineTo(lw * 0.7, 0);
    lfCtx.stroke();
    lfCtx.restore();
  }
  const leafClusterMap = finalizeTex(leafCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 10b. ALPINE CONIFER / PINE NEEDLE BOUGH (alpha-cutout pine sprays with sunlit highlights)
  const conCanvas = document.createElement('canvas');
  conCanvas.width = 256;
  conCanvas.height = 256;
  const cnCtx = conCanvas.getContext('2d')!;
  cnCtx.clearRect(0, 0, 256, 256);
  // Central dark woody branchlet
  cnCtx.strokeStyle = '#3b2b1e';
  cnCtx.lineWidth = 4;
  cnCtx.beginPath();
  cnCtx.moveTo(128, 248);
  cnCtx.lineTo(128, 28);
  cnCtx.stroke();
  for (let s = 0; s < 96; s++) {
    const t = s / 95;
    const cy = 238 - t * 204;
    const spread = (1 - t * 0.78) * 102 + 12;
    const side = s % 2 === 0 ? 1 : -1;
    const nx = 128 + side * (8 + rand() * spread);
    const ny = cy - (10 + rand() * 24);
    const shade = 0.78 + rand() * 0.36;
    const r = Math.round(36 * shade);
    const g = Math.min(255, Math.round((86 + t * 26) * shade));
    const b = Math.round(34 * shade);
    cnCtx.strokeStyle = `rgb(${r},${g},${b})`;
    cnCtx.lineWidth = 2.6;
    cnCtx.beginPath();
    cnCtx.moveTo(128 + side * (rand() * 14), cy);
    cnCtx.lineTo(nx, ny);
    cnCtx.stroke();
    // Sub-needles along each pine sprig
    for (let k = 0; k < 4; k++) {
      const kt = 0.25 + k * 0.22;
      const sx = THREE.MathUtils.lerp(128, nx, kt);
      const sy = THREE.MathUtils.lerp(cy, ny, kt);
      cnCtx.beginPath();
      cnCtx.moveTo(sx, sy);
      cnCtx.lineTo(sx + side * (6 + rand() * 10), sy - (8 + rand() * 12));
      cnCtx.stroke();
    }
  }
  const coniferBoughMap = finalizeTex(conCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 11. TROPICAL COCONUT / PALM FROND (alpha-cutout pinnate curved frond)
  const palmCanvas = document.createElement('canvas');
  palmCanvas.width = 256;
  palmCanvas.height = 128;
  const pmCtx = palmCanvas.getContext('2d')!;
  pmCtx.clearRect(0, 0, 256, 128);
  // Central stem rib
  pmCtx.strokeStyle = '#6f8442';
  pmCtx.lineWidth = 5;
  pmCtx.beginPath();
  pmCtx.moveTo(4, 64);
  pmCtx.lineTo(246, 64);
  pmCtx.stroke();
  // Pinnate leaflets fanning off both sides
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const x = 14 + t * 224;
    const len = Math.sin(Math.pow(t, 0.75) * Math.PI) * 52 + 8;
    for (const side of [-1, 1]) {
      const shade = 0.78 + rand() * 0.25;
      pmCtx.fillStyle = `rgb(${Math.round(62 * shade)},${Math.round(126 * shade)},${Math.round(44 * shade)})`;
      pmCtx.beginPath();
      pmCtx.moveTo(x - 3, 64);
      pmCtx.quadraticCurveTo(x + 12, 64 + side * len * 0.55, x + 22, 64 + side * len);
      pmCtx.quadraticCurveTo(x + 8, 64 + side * len * 0.45, x + 4, 64);
      pmCtx.closePath();
      pmCtx.fill();
    }
  }
  const palmFrondMap = finalizeTex(palmCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 12. NATURAL ROADSIDE GRASS TUFT + WILDFLOWERS (alpha-cutout tapered blades)
  const gTuftCanvas = document.createElement('canvas');
  gTuftCanvas.width = 128;
  gTuftCanvas.height = 128;
  const gtCtx = gTuftCanvas.getContext('2d')!;
  gtCtx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 20; i++) {
    const bx = 14 + rand() * 100;
    const tipX = bx + (rand() - 0.5) * 36;
    const h = 48 + rand() * 72;
    const bw = 4 + rand() * 4;
    const gradG = gtCtx.createLinearGradient(0, 128, 0, 128 - h);
    gradG.addColorStop(0, '#2e4a22');
    gradG.addColorStop(0.65, '#4e7d34');
    gradG.addColorStop(1, '#8ca84d');
    gtCtx.fillStyle = gradG;
    gtCtx.beginPath();
    gtCtx.moveTo(bx - bw * 0.5, 128);
    gtCtx.quadraticCurveTo((bx + tipX) * 0.5, 128 - h * 0.6, tipX, 128 - h);
    gtCtx.quadraticCurveTo((bx + tipX) * 0.5 + bw * 0.5, 128 - h * 0.5, bx + bw * 0.5, 128);
    gtCtx.closePath();
    gtCtx.fill();
    if (i % 5 === 0) {
      gtCtx.fillStyle = i % 10 === 0 ? '#fef08a' : '#f8fafc';
      gtCtx.beginPath();
      gtCtx.arc(tipX, 128 - h + 3, 4.2, 0, Math.PI * 2);
      gtCtx.fill();
    }
  }
  const grassTuftMap = finalizeTex(gTuftCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 13. RESIDENTIAL / COMMERCIAL FACADE PBR (stucco + balconies + shutters + shop windows)
  const fSize = highRes ? 256 : 128;
  const fCanvas = document.createElement('canvas');
  fCanvas.width = fSize;
  fCanvas.height = fSize;
  const fxCtx = fCanvas.getContext('2d')!;
  const fH = new Float32Array(fSize * fSize);
  fxCtx.fillStyle = '#ddd6ca';
  fxCtx.fillRect(0, 0, fSize, fSize);
  fH.fill(0.75);
  // Subtle stucco grain
  for (let i = 0; i < 1200; i++) {
    fxCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(90,82,70,0.08)';
    fxCtx.fillRect(rand() * fSize, rand() * fSize, 2, 2);
  }
  // 2x2 windows & balconies
  const fCols = 3;
  const fRows = 2;
  const fcw = fSize / fCols;
  const fch = fSize / fRows;
  for (let r = 0; r < fRows; r++) {
    for (let c = 0; c < fCols; c++) {
      const wx = Math.round(c * fcw + fcw * 0.22);
      const wy = Math.round(r * fch + fch * 0.24);
      const ww = Math.round(fcw * 0.56);
      const wh = Math.round(fch * 0.44);
      // Recessed dark window glass
      fxCtx.fillStyle = r === 1 ? '#293545' : '#1e2c3d';
      fxCtx.fillRect(wx, wy, ww, wh);
      // White frame & divider
      fxCtx.strokeStyle = '#f1f5f9';
      fxCtx.lineWidth = Math.max(2, fSize / 128);
      fxCtx.strokeRect(wx, wy, ww, wh);
      fxCtx.beginPath();
      fxCtx.moveTo(wx + ww * 0.5, wy);
      fxCtx.lineTo(wx + ww * 0.5, wy + wh);
      fxCtx.stroke();
      // Ledge / balcony railing bar
      fxCtx.fillStyle = '#78716c';
      fxCtx.fillRect(wx - 4, wy + wh, ww + 8, Math.max(4, fSize * 0.03));
      for (let yy = wy; yy < wy + wh && yy < fSize; yy++) {
        for (let xx = wx; xx < wx + ww && xx < fSize; xx++) {
          fH[yy * fSize + xx] = 0.2;
        }
      }
    }
  }
  const facadeMap = finalizeTex(fCanvas, maxAnisotropy, { srgb: true });
  const facadeNormalMap = finalizeTex(heightToNormalCanvas(fH, fSize, 2.4), maxAnisotropy);

  // 14. MOTORSPORT TRACKSIDE SPONSOR BILLBOARD
  const spCanvas = document.createElement('canvas');
  spCanvas.width = 512;
  spCanvas.height = 96;
  const spCtx = spCanvas.getContext('2d')!;
  const brands = [
    { bg: '#111827', accent: '#f59e0b', text: 'APEX MOTOR OIL', fg: '#f8fafc' },
    { bg: '#991b1b', accent: '#fef08a', text: 'TORQUE TYRES', fg: '#ffffff' },
    { bg: '#0c4a6e', accent: '#38bdf8', text: 'VELOCITY GP', fg: '#f0f9ff' },
    { bg: '#14532d', accent: '#4ade80', text: 'NITRO TURBO', fg: '#f0fdf4' },
  ];
  const seg = 512 / 4;
  brands.forEach((b, idx) => {
    const sx = idx * seg;
    spCtx.fillStyle = b.bg;
    spCtx.fillRect(sx, 0, seg, 96);
    spCtx.fillStyle = b.accent;
    spCtx.fillRect(sx, 0, seg, 10);
    spCtx.fillRect(sx, 86, seg, 10);
    spCtx.fillStyle = b.fg;
    spCtx.font = 'bold 16px Oxanium, sans-serif';
    spCtx.textAlign = 'center';
    spCtx.textBaseline = 'middle';
    spCtx.fillText(b.text, sx + seg * 0.5, 49);
  });
  const sponsorBoardMap = finalizeTex(spCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 14b. HIGHWAY CURVE CHEVRON SIGN (Vivid Yellow + Bold Black >>> Chevrons)
  const chevCanvas = document.createElement('canvas');
  chevCanvas.width = 256;
  chevCanvas.height = 128;
  const chCtx = chevCanvas.getContext('2d')!;
  chCtx.fillStyle = '#facc15';
  chCtx.fillRect(0, 0, 256, 128);
  chCtx.strokeStyle = '#111827';
  chCtx.lineWidth = 8;
  chCtx.strokeRect(4, 4, 248, 120);
  chCtx.fillStyle = '#111827';
  for (const cx of [38, 108, 178]) {
    chCtx.beginPath();
    chCtx.moveTo(cx, 20);
    chCtx.lineTo(cx + 28, 20);
    chCtx.lineTo(cx + 58, 64);
    chCtx.lineTo(cx + 28, 108);
    chCtx.lineTo(cx, 108);
    chCtx.lineTo(cx + 30, 64);
    chCtx.closePath();
    chCtx.fill();
  }
  const chevronSignMap = finalizeTex(chevCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 14c. TALL VERTICAL RED/BLACK CHECKERED "RACING" FEATHER BANNER
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 128;
  banCanvas.height = 512;
  const bnCtx = banCanvas.getContext('2d')!;
  const banGrad = bnCtx.createLinearGradient(0, 0, 128, 380);
  banGrad.addColorStop(0, '#ef2323');
  banGrad.addColorStop(0.55, '#dc2626');
  banGrad.addColorStop(1, '#b91c1c');
  bnCtx.fillStyle = banGrad;
  bnCtx.fillRect(0, 0, 128, 512);
  // Crisp white top trim stripe
  bnCtx.fillStyle = 'rgba(255,255,255,0.22)';
  bnCtx.fillRect(6, 0, 12, 384);
  // Checkered bright yellow/black flag skirt at bottom quarter
  const cSz = 32;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      bnCtx.fillStyle = (row + col) % 2 === 0 ? '#0b0f17' : '#facc15';
      bnCtx.fillRect(col * cSz, 384 + row * cSz, cSz, cSz);
    }
  }
  // Vertical crisp white "RACING" text
  bnCtx.save();
  bnCtx.translate(68, 198);
  bnCtx.rotate(-Math.PI / 2);
  bnCtx.fillStyle = '#ffffff';
  bnCtx.font = '900 58px Oxanium, Arial Black, sans-serif';
  bnCtx.textAlign = 'center';
  bnCtx.textBaseline = 'middle';
  bnCtx.fillText('RACING', 0, 0);
  bnCtx.restore();
  const racingBannerMap = finalizeTex(banCanvas, maxAnisotropy, { srgb: true, clamp: true });

  // 14d. CORRUGATED GALVANIZED W-BEAM GUARDRAIL NORMAL MAP
  const grSize = 128;
  const grH = new Float32Array(grSize * grSize);
  for (let y = 0; y < grSize; y++) {
    const v = y / grSize;
    // Double W-beam ridge wave vertically
    const wProfile =
      0.5 +
      Math.sin(v * Math.PI * 4) * 0.36 +
      Math.sin(v * Math.PI * 8) * 0.08;
    for (let x = 0; x < grSize; x++) {
      const bolt =
        x % 64 < 6 && Math.abs(v - 0.5) < 0.08 ? 0.18 : 0;
      grH[y * grSize + x] = Math.max(0, Math.min(1, wProfile + bolt));
    }
  }
  const guardrailNormalMap = finalizeTex(heightToNormalCanvas(grH, grSize, 3.8), maxAnisotropy);

  // 14e. LIGHTWEIGHT STONE MASONRY TUNNEL TEXTURE (ashlar stone blocks + mortar joints)
  const stSize = 256;
  const stCanvas = document.createElement('canvas');
  stCanvas.width = stSize;
  stCanvas.height = stSize;
  const stCtx = stCanvas.getContext('2d')!;
  stCtx.fillStyle = '#333842';
  stCtx.fillRect(0, 0, stSize, stSize);
  const stoneRows = 8;
  const stoneRowH = stSize / stoneRows;
  for (let r = 0; r < stoneRows; r++) {
    const cols = 4 + (r % 2);
    const colW = stSize / cols;
    const xOff = (r % 2) * (colW * 0.48);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + xOff;
      const by = r * stoneRowH;
      const tone = 88 + Math.floor(rand() * 44);
      const warm = Math.floor(rand() * 12);
      stCtx.fillStyle = `rgb(${tone + warm},${tone + Math.floor(warm * 0.6)},${tone - 4})`;
      stCtx.fillRect(bx + 2, by + 2, colW - 4, stoneRowH - 4);
      // Subtle top stone highlight bevel
      stCtx.fillStyle = 'rgba(255,255,255,0.12)';
      stCtx.fillRect(bx + 2, by + 2, colW - 4, 4);
      // Lower shadow ledge
      stCtx.fillStyle = 'rgba(0,0,0,0.22)';
      stCtx.fillRect(bx + 2, by + stoneRowH - 6, colW - 4, 4);
    }
  }
  const stoneTunnelMap = finalizeTex(stCanvas, maxAnisotropy, { srgb: true, repeat: [2, 2] });

  // 15. Radial soft contact shadow for cars
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 256;
  const shctx = shCanvas.getContext('2d')!;
  const grad = shctx.createRadialGradient(64, 128, 12, 64, 128, 112);
  grad.addColorStop(0, 'rgba(0,0,0,0.84)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.44)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = grad;
  shctx.fillRect(0, 0, 128, 256);
  const contactShadow = new THREE.CanvasTexture(shCanvas);

  const allTex: THREE.CanvasTexture[] = [
    asphaltMap,
    asphaltRoughness,
    asphaltNormalMap,
    asphaltAoMap,
    kerbMap,
    kerbNormalMap,
    gantryMap,
    startLineMap,
    terrainMap,
    terrainNormalMap,
    terrainRoughnessMap,
    terrainAoMap,
    buildingMap,
    buildingNormalMap,
    buildingRoughnessMap,
    buildingMetalnessMap,
    buildingEmissiveMap,
    buildingAoMap,
    tireNormalMap,
    tireRoughnessMap,
    carbonNormalMap,
    carbonRoughnessMap,
    barkMap,
    barkNormalMap,
    leafClusterMap,
    coniferBoughMap,
    palmFrondMap,
    grassTuftMap,
    facadeMap,
    facadeNormalMap,
    sponsorBoardMap,
    chevronSignMap,
    racingBannerMap,
    guardrailNormalMap,
    stoneTunnelMap,
    contactShadow,
  ];

  return {
    asphaltMap,
    asphaltRoughness,
    asphaltNormalMap,
    asphaltAoMap,
    kerbMap,
    kerbNormalMap,
    gantryMap,
    startLineMap,
    terrainMap,
    terrainNormalMap,
    terrainRoughnessMap,
    terrainAoMap,
    buildingMap,
    buildingNormalMap,
    buildingRoughnessMap,
    buildingMetalnessMap,
    buildingEmissiveMap,
    buildingAoMap,
    tireNormalMap,
    tireRoughnessMap,
    carbonNormalMap,
    carbonRoughnessMap,
    barkMap,
    barkNormalMap,
    leafClusterMap,
    coniferBoughMap,
    palmFrondMap,
    grassTuftMap,
    facadeMap,
    facadeNormalMap,
    sponsorBoardMap,
    chevronSignMap,
    racingBannerMap,
    guardrailNormalMap,
    stoneTunnelMap,
    contactShadow,
    dispose: () => {
      for (const t of allTex) t.dispose();
    },
  };
}

export interface GarageFloorTextureSet {
  floorMap: THREE.CanvasTexture;
  floorNormalMap: THREE.CanvasTexture;
  floorRoughnessMap: THREE.CanvasTexture;
  floorAoMap: THREE.CanvasTexture;
  turntableAoMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createGarageFloorTextures(
  maxAnisotropy: number,
  highRes = true
): GarageFloorTextureSet {
  const size = highRes ? 512 : 256;
  const rand = makeRand(448811);

  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const aCtx = albedo.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rCtx = rough.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const ao = document.createElement('canvas');
  ao.width = size;
  ao.height = size;
  const aoCtx = ao.getContext('2d')!;
  const aoImg = aoCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const tiles = 2; // 2x2 architectural concrete slabs per repeat
  const tilePx = size / tiles;
  const jointHalf = Math.max(1.5, size / 220);

  const garageSimplex = createSimplexSampler(772104);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const px = idx * 4;

      const tx = Math.floor(x / tilePx);
      const ty = Math.floor(y / tilePx);
      const lx = x - tx * tilePx;
      const ly = y - ty * tilePx;
      const edgeDist = Math.min(lx, tilePx - lx, ly, tilePx - ly);
      const inJoint = edgeDist < jointHalf;
      const nearBevel = edgeDist < jointHalf * 3.0;

      // Multi-scale procedural mineral trowel variation via Simplex fBM (hand-finished architectural epoxy concrete)
      const n1 = garageSimplex.fbm2D((x / size) * 4.5, (y / size) * 4.5, 3);
      const n2 = (rand() - 0.5) * 2.0;
      const slabTint = ((tx + ty) & 1) === 0 ? 1.0 : 0.93;

      const hVal = inJoint
        ? 0.14
        : nearBevel
          ? 0.42 + (edgeDist / (jointHalf * 3.0)) * 0.16
          : 0.56 + n1 * 0.045 + n2 * 0.022;
      height[idx] = Math.max(0, Math.min(1, hVal));

      const baseLum = inJoint
        ? 12
        : Math.max(16, Math.min(46, Math.round((28 + n1 * 6.5 + n2 * 2.0) * slabTint)));
      aImg.data[px] = baseLum;
      aImg.data[px + 1] = Math.min(50, baseLum + 2);
      aImg.data[px + 2] = Math.min(56, baseLum + 6);
      aImg.data[px + 3] = 255;

      const rVal = inJoint
        ? 192
        : nearBevel
          ? 130
          : Math.max(52, Math.min(118, Math.round(80 + n1 * 22 + n2 * 8)));
      rImg.data[px] = rVal;
      rImg.data[px + 1] = rVal;
      rImg.data[px + 2] = rVal;
      rImg.data[px + 3] = 255;

      const aoVal = inJoint
        ? 148
        : nearBevel
          ? Math.round(188 + (edgeDist / (jointHalf * 3.0)) * 60)
          : Math.round(244 + n1 * 6);
      aoImg.data[px] = aoVal;
      aoImg.data[px + 1] = aoVal;
      aoImg.data[px + 2] = aoVal;
      aoImg.data[px + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(height, size, 1.45);

  // Soft studio contact AO under & around the central turntable
  const aoDisc = document.createElement('canvas');
  aoDisc.width = 256;
  aoDisc.height = 256;
  const dCtx = aoDisc.getContext('2d')!;
  const grad = dCtx.createRadialGradient(128, 128, 42, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0,0,0,0.82)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.48)');
  grad.addColorStop(0.84, 'rgba(0,0,0,0.16)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  dCtx.fillStyle = grad;
  dCtx.fillRect(0, 0, 256, 256);

  const floorMap = finalizeTex(albedo, maxAnisotropy, { srgb: true, repeat: [10, 10] });
  const floorNormalMap = finalizeTex(normalCanvas, maxAnisotropy, { repeat: [10, 10] });
  const floorRoughnessMap = finalizeTex(rough, maxAnisotropy, { repeat: [10, 10] });
  const floorAoMap = finalizeTex(ao, maxAnisotropy, { repeat: [10, 10] });
  const turntableAoMap = finalizeTex(aoDisc, 1, { clamp: true });

  const all = [floorMap, floorNormalMap, floorRoughnessMap, floorAoMap, turntableAoMap];
  return {
    floorMap,
    floorNormalMap,
    floorRoughnessMap,
    floorAoMap,
    turntableAoMap,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}


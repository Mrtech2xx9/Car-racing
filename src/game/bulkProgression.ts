import type { CarOwnershipMode, CarRarity } from './types';
import {
  type CarUpgradeConfig,
  type UpgradeProgressionPolicy,
  buildDefaultCarUpgradeConfig,
  computeMaxUpgradeLevelForPosition,
} from './upgradeProgression.ts';

export interface GeneratedBulkVehicleSpec {
  vehicleNumber: number; // 1..100+
  code: string; // "001" .. "100"
  category: string;
  rarity: CarRarity;
  grade: 'C' | 'B' | 'A' | 'S';
  stars: number; // 1..5
  ownershipMode: CarOwnershipMode;
  isStarter: boolean;
  price: number; // 0 for Car 001 (FREE)
  baseTopSpeedKmh: number;
  maxSpeedKmh: number; // Strict ceiling after upgrades
  accel0to100Sec: number;
  topSpeed: number; // 1..10 stat
  acceleration: number; // 1..10 stat
  braking: number; // 1..10 stat
  handling: number; // 1..10 stat
  tireGrip: number; // 1..10 stat
  suspension: number; // 1..10 stat
  gearbox: number; // 1..10 stat
  powerHp: number;
  torqueNm: number;
  weightKg: number;
  engineSpec: string;
  performanceRating: number;
  upgradeLimit: number; // 3 for Car 001 ... 35 for Car 100
  upgradePriceMultiplier: number;
  upgradeConfig: CarUpgradeConfig;
}

const DEFAULT_CAR_COLORS = [
  '#e11d2a',
  '#f59e0b',
  '#2563eb',
  '#10b981',
  '#f4f4f5',
  '#f97316',
  '#a855f7',
  '#06b6d4',
  '#eab308',
  '#ef4444',
];

const ENGINE_TIERS: Array<{ maxPos: number; label: string }> = [
  { maxPos: 8, label: '1.6L I4 NA' },
  { maxPos: 16, label: '2.0L I4 Turbo' },
  { maxPos: 26, label: '2.5L I5 Turbo' },
  { maxPos: 38, label: '3.0L I6 Twin-Turbo' },
  { maxPos: 50, label: '3.8L V6 Twin-Turbo' },
  { maxPos: 65, label: '4.0L V8 Twin-Turbo' },
  { maxPos: 78, label: '5.2L V10 NA' },
  { maxPos: 90, label: '6.5L V12 Hybrid' },
  { maxPos: 999, label: '8.0L W16 Quad-Turbo' },
];

export function formatVehicleNumber(pos: number): string {
  const n = Math.max(1, Math.round(pos));
  return n < 1000 ? String(n).padStart(3, '0') : String(n);
}

export function pickDefaultColorForPosition(pos: number): string {
  return DEFAULT_CAR_COLORS[(Math.max(1, Math.round(pos)) - 1) % DEFAULT_CAR_COLORS.length];
}

/**
 * Clean a raw .glb filename into a readable vehicle display name.
 * Example: "001_lamborghini-revuelto_v2.glb" -> "Lamborghini Revuelto V2"
 */
export function prettifyGlbName(fileName: string): string {
  const base = fileName
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/^\d+[\s._-]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return 'Race Car';
  return base
    .split(' ')
    .slice(0, 8)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ')
    .slice(0, 56);
}

/**
 * Extract leading numeric order from a filename if present (e.g. "012_porsche.glb" -> 12).
 */
export function extractFilenameOrder(fileName: string): number | null {
  const m = fileName.match(/^(\d{1,4})[\s._-]/);
  return m ? Number(m[1]) : null;
}

/**
 * Validate binary GLB header (magic "glTF" 0x46546C67, version 2, declared length check).
 */
export function validateGlbBytes(bytes: Uint8Array): { valid: boolean; reason?: string } {
  if (!bytes || bytes.byteLength < 12) {
    return { valid: false, reason: 'File is too small to be a valid GLB.' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    return { valid: false, reason: 'Invalid GLB magic header (expected binary glTF).' };
  }
  const version = view.getUint32(4, true);
  if (version !== 2 && version !== 1) {
    return { valid: false, reason: `Unsupported GLB version (${version}).` };
  }
  const declaredLen = view.getUint32(8, true);
  if (declaredLen < 12 || declaredLen > bytes.byteLength + 16) {
    return { valid: false, reason: 'Corrupted or truncated GLB payload length.' };
  }
  return { valid: true };
}

/**
 * Smooth monotonically increasing price curve for positions 1..100+.
 * Car 001 = 0 (FREE), Car 002 = 12,000, Car 003 = 20,000, ..., Car 100 = 3,500,000.
 */
export function computeAutoVehiclePrice(position: number): number {
  const pos = Math.max(1, Math.round(position));
  if (pos === 1) return 0;
  if (pos === 2) return 12000;
  if (pos === 3) return 20000;

  const t = Math.min(1.5, (pos - 2) / 98);
  const raw = 12000 + Math.pow(t, 2.35) * 3_488_000;
  let step = 1000;
  if (raw >= 1_000_000) step = 10000;
  else if (raw >= 250_000) step = 5000;
  else if (raw >= 50_000) step = 2500;
  const rounded = Math.round(raw / step) * step;
  // Guarantee strictly increasing price above previous position
  const prevRaw = pos === 4 ? 20000 : computeAutoVehiclePrice(pos - 1);
  return Math.max(prevRaw + step, rounded);
}

export function computeRarityAndCategory(pos: number): {
  rarity: CarRarity;
  stars: number;
  category: string;
} {
  if (pos <= 15) return { rarity: 'COMMON', stars: pos <= 6 ? 1 : 2, category: 'Street Cars' };
  if (pos <= 35) return { rarity: 'UNCOMMON', stars: pos <= 25 ? 2 : 3, category: 'Sports Cars' };
  if (pos <= 60) {
    return {
      rarity: 'RARE',
      stars: pos <= 48 ? 3 : 4,
      category: pos % 3 === 0 ? 'Muscle Cars' : 'Luxury Cars',
    };
  }
  if (pos <= 85) {
    return {
      rarity: 'EPIC',
      stars: 4,
      category: pos % 4 === 0 ? 'Drift Cars' : 'Supercars',
    };
  }
  return {
    rarity: 'LEGENDARY',
    stars: 5,
    category: pos >= 92 ? 'Hypercars' : 'Supercars',
  };
}

export function computeGradeFromRating(rating: number): 'C' | 'B' | 'A' | 'S' {
  if (rating >= 850) return 'S';
  if (rating >= 680) return 'A';
  if (rating >= 480) return 'B';
  return 'C';
}

export function computePerformanceRatingFromSpecs(specs: {
  baseTopSpeedKmh: number;
  maxSpeedKmh: number;
  acceleration: number;
  braking: number;
  handling: number;
  tireGrip: number;
  suspension: number;
  gearbox: number;
}): number {
  const speedScore = Math.max(0, Math.min(1, (specs.baseTopSpeedKmh - 160) / 250)) * 280;
  const maxSpdScore = Math.max(0, Math.min(1, (specs.maxSpeedKmh - 180) / 270)) * 120;
  const otherScore =
    ((specs.acceleration +
      specs.braking +
      specs.handling +
      specs.tireGrip +
      specs.suspension +
      specs.gearbox) /
      60) *
    600;
  return Math.max(120, Math.min(999, Math.round(speedScore + maxSpdScore + otherScore)));
}

/**
 * Generates deterministic, monotonically improving real vehicle specifications
 * based on sequential position 1..100+.
 */
export function generateBulkVehicleSpecs(
  position: number,
  policy?: Partial<UpgradeProgressionPolicy> | null,
  perfScale = 1.0
): GeneratedBulkVehicleSpec {
  const pos = Math.max(1, Math.round(position));
  const t = Math.max(0, Math.min(1.15, (pos - 1) / 99));
  const scale = Math.max(0.75, Math.min(1.3, Number(perfScale) || 1.0));
  const round1 = (v: number) => Math.round(v * 10) / 10;
  const clampStat = (v: number) => round1(Math.max(1, Math.min(10, v)));

  const price = computeAutoVehiclePrice(pos);
  const { rarity, stars, category } = computeRarityAndCategory(pos);
  const engineEntry = ENGINE_TIERS.find((e) => pos <= e.maxPos) || ENGINE_TIERS[ENGINE_TIERS.length - 1];

  // Progressively better real specifications from Car 001 to Car 100
  const baseTopSpeedKmh = Math.round(
    Math.min(430, Math.max(150, (190 + t * 205) * (0.94 + scale * 0.06)))
  );
  const upgradeLimit = computeMaxUpgradeLevelForPosition(pos, policy);
  const ceilingBonus = Math.min(72, 18 + Math.max(0, upgradeLimit - 1) * 1.45);
  const maxSpeedKmh = Math.round(
    Math.min(460, Math.max(baseTopSpeedKmh + 12, baseTopSpeedKmh + ceilingBonus))
  );

  // 1..10 ratings scaled smoothly across positions
  const topSpeed = clampStat(1.8 + t * 8.2 * scale);
  const acceleration = clampStat(2.0 + t * 8.0 * scale);
  const braking = clampStat(2.2 + t * 7.8 * scale);
  const handling = clampStat(2.4 + t * 7.6 * scale);
  const tireGrip = clampStat(2.5 + t * 7.5 * scale);
  const suspension = clampStat(2.5 + t * 7.5 * scale);
  const gearbox = clampStat(2.5 + t * 7.5 * scale);

  const powerHp = Math.round(Math.min(2400, Math.max(110, (180 + Math.pow(t, 1.25) * 1670) * scale)));
  const torqueNm = Math.round(Math.min(2200, Math.max(140, (220 + Math.pow(t, 1.2) * 1530) * scale)));
  const weightKg = Math.round(Math.max(1050, Math.min(1850, 1580 - t * 400)));
  const accel0to100Sec = round1(Math.max(1.8, Math.min(8.5, 7.2 - t * 5.3 / Math.max(0.8, scale))));

  const performanceRating = computePerformanceRatingFromSpecs({
    baseTopSpeedKmh,
    maxSpeedKmh,
    acceleration,
    braking,
    handling,
    tireGrip,
    suspension,
    gearbox,
  });
  const grade = computeGradeFromRating(performanceRating);

  // Upgrade config aligned with vehicle position & exact max speed ceiling
  const baseCfg = buildDefaultCarUpgradeConfig(pos, topSpeed, policy, rarity);
  const upgradePriceMultiplier = Number((1 + (pos - 1) * (policy?.positionPriceScale ?? 0.02)).toFixed(2));
  const upgradeConfig: CarUpgradeConfig = {
    ...baseCfg,
    uploadPosition: pos,
    maxLevel: upgradeLimit,
    maxSpeedAfterUpgradesKmh: maxSpeedKmh,
    priceMultiplier: upgradePriceMultiplier,
    manualOverride: false,
  };

  return {
    vehicleNumber: pos,
    code: formatVehicleNumber(pos),
    category,
    rarity,
    grade,
    stars,
    ownershipMode: pos === 1 ? 'free' : 'purchasable',
    isStarter: pos === 1,
    price,
    baseTopSpeedKmh,
    maxSpeedKmh,
    accel0to100Sec,
    topSpeed,
    acceleration,
    braking,
    handling,
    tireGrip,
    suspension,
    gearbox,
    powerHp,
    torqueNm,
    weightKg,
    engineSpec: engineEntry.label,
    performanceRating,
    upgradeLimit,
    upgradePriceMultiplier,
    upgradeConfig,
  };
}

export async function computeFileSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const view = new Uint8Array(bytes.byteLength);
    view.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', view);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple fallback hash for environments without Web Crypto
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.byteLength; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.byteLength - 1 - i];
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}${bytes.byteLength.toString(16)}`;
}

export function getPriceCategoryBand(category: string, rarity?: string): {
  min: number;
  max: number;
  label: string;
} {
  const cat = (category || '').toLowerCase();
  const rar = (rarity || '').toUpperCase();
  if (cat.includes('starter')) return { min: 0, max: 15000, label: 'Starter' };
  if (rar === 'LEGENDARY' || cat.includes('legend')) return { min: 2_000_000, max: 3_800_000, label: 'Legendary' };
  if (cat.includes('hyper')) return { min: 1_350_000, max: 2_900_000, label: 'Hypercars' };
  if (cat.includes('super') || rar === 'EPIC') return { min: 520_000, max: 1_550_000, label: 'Supercars' };
  if (cat.includes('sport') || cat.includes('muscle') || cat.includes('drift') || rar === 'RARE') {
    return { min: 120_000, max: 520_000, label: 'Sports Cars' };
  }
  return { min: 12_000, max: 115_000, label: 'Economy Cars' };
}

/**
 * Computes progressive organized pricing for an already-imported GLB car
 * using import order (1..N), category band, performance, and rarity.
 */
export function computeOrganizedGlbCarPrice(params: {
  orderIndex: number; // 1-based import order
  totalCount: number;
  isStarter: boolean;
  category: string;
  rarity?: string;
  topSpeed?: number;
  acceleration?: number;
  handling?: number;
  powerHp?: number;
  baseTopSpeedKmh?: number;
}): number {
  if (params.isStarter || params.orderIndex <= 1) return 0;
  const total = Math.max(2, params.totalCount);
  const orderRatio = Math.max(0, Math.min(1, (params.orderIndex - 2) / Math.max(1, total - 1)));
  const band = getPriceCategoryBand(params.category, params.rarity);

  const spdNorm = Math.max(0, Math.min(1, ((params.topSpeed ?? 6) - 1) / 9));
  const accNorm = Math.max(0, Math.min(1, ((params.acceleration ?? 6) - 1) / 9));
  const hndNorm = Math.max(0, Math.min(1, ((params.handling ?? 6) - 1) / 9));
  const hpNorm = params.powerHp ? Math.max(0, Math.min(1, (params.powerHp - 150) / 1700)) : spdNorm;
  const kmhNorm = params.baseTopSpeedKmh
    ? Math.max(0, Math.min(1, (params.baseTopSpeedKmh - 170) / 230))
    : spdNorm;
  const perfFactor = spdNorm * 0.28 + accNorm * 0.22 + hndNorm * 0.14 + hpNorm * 0.18 + kmhNorm * 0.18;

  const rarityMult =
    params.rarity === 'LEGENDARY'
      ? 1.12
      : params.rarity === 'EPIC'
        ? 1.05
        : params.rarity === 'RARE'
          ? 1.0
          : params.rarity === 'UNCOMMON'
            ? 0.96
            : 0.92;

  const blend = Math.max(0, Math.min(1, orderRatio * 0.58 + perfFactor * 0.42));
  const raw = (band.min + Math.pow(blend, 1.15) * (band.max - band.min)) * rarityMult;
  const step = raw >= 1_000_000 ? 10_000 : raw >= 250_000 ? 5_000 : raw >= 50_000 ? 2_500 : 1_000;
  return Math.max(8000, Math.round(raw / step) * step);
}


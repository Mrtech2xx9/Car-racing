export type UpgradePartKey =
  | 'engine'
  | 'turbo'
  | 'brakes'
  | 'tires'
  | 'suspension'
  | 'gearbox'
  | 'ecu';

export const UPGRADE_PART_KEYS: UpgradePartKey[] = [
  'engine',
  'turbo',
  'brakes',
  'tires',
  'suspension',
  'gearbox',
  'ecu',
];

export const UPGRADE_PART_META: Record<
  UpgradePartKey,
  { title: string; shortLabel: string; effectLabel: string; desc: string }
> = {
  engine: {
    title: 'Engine',
    shortLabel: 'ENG',
    effectLabel: 'Power & Accel',
    desc: 'Increases engine horsepower and acceleration response',
  },
  turbo: {
    title: 'Turbo',
    shortLabel: 'TRB',
    effectLabel: 'Boost & Accel',
    desc: 'Stronger boost delivery and mid-to-high RPM pull',
  },
  brakes: {
    title: 'Brakes',
    shortLabel: 'BRK',
    effectLabel: 'Braking Force',
    desc: 'Shorter stopping distance and stronger fade control',
  },
  tires: {
    title: 'Tires',
    shortLabel: 'TIR',
    effectLabel: 'Grip & Traction',
    desc: 'Higher lateral cornering grip and launch traction',
  },
  suspension: {
    title: 'Suspension',
    shortLabel: 'SUS',
    effectLabel: 'Stability & Handling',
    desc: 'Flatter cornering stance and sharper turn-in control',
  },
  gearbox: {
    title: 'Gearbox',
    shortLabel: 'GBX',
    effectLabel: 'Shift & Delivery',
    desc: 'Faster gear response and smoother speed delivery',
  },
  ecu: {
    title: 'ECU Tune',
    shortLabel: 'ECU',
    effectLabel: 'Efficiency & Balance',
    desc: 'Refined engine mapping, power efficiency and control',
  },
};

export interface UpgradeAnchorPoint {
  position: number;
  maxLevel: number;
}

export type UpgradeRarityKey = 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';
export type UpgradeFormulaMode = 'table' | 'linear' | 'exponential';

export interface UpgradeProgressionPolicy {
  enabled: boolean;
  formulaMode: UpgradeFormulaMode;
  basePrice: number; // Default 500 coins for Level 1 -> Level 2
  priceStep: number; // Default 500 coins per level (Lv1: 500, Lv2: 1000, Lv3: 1500)
  priceMultiplier: number; // Optional exponential factor (1.0 = exact linear progression)
  positionPriceScale: number; // Per-car position multiplier (e.g., 0.02 = +2% per car position)
  linearStartLevel: number;
  linearMaxLevel: number;
  anchorTable: UpgradeAnchorPoint[];
  categoryPriceFactors: Record<UpgradePartKey, number>;
  gainPerLevelPct: Record<UpgradePartKey, number>;
  gradeMaxLevels: Record<UpgradeRarityKey, number>;
  enforceGradeLimit: boolean;
}

export interface CarUpgradeConfig {
  uploadPosition: number; // 1..100+
  maxLevel: number; // Max upgrade level for this car (3..35+)
  maxLevelByPart?: Partial<Record<UpgradePartKey, number>>;
  maxSpeedAfterUpgradesKmh?: number; // Strict ceiling enforced in UI + physics
  priceMultiplier?: number; // Independent car price scaling
  customPrices?: Partial<Record<UpgradePartKey, number>>; // Optional per-part base price override
  gainMultiplier?: number; // Optional per-car gain multiplier
  manualOverride?: boolean; // Preserve manual Admin edit during formula recalculation
}

export const DEFAULT_UPGRADE_ANCHOR_TABLE: UpgradeAnchorPoint[] = [
  { position: 1, maxLevel: 3 },
  { position: 2, maxLevel: 4 },
  { position: 3, maxLevel: 5 },
  { position: 4, maxLevel: 6 },
  { position: 5, maxLevel: 7 },
  { position: 10, maxLevel: 10 },
  { position: 20, maxLevel: 12 },
  { position: 30, maxLevel: 15 },
  { position: 40, maxLevel: 17 },
  { position: 50, maxLevel: 20 },
  { position: 60, maxLevel: 22 },
  { position: 70, maxLevel: 25 },
  { position: 80, maxLevel: 27 },
  { position: 90, maxLevel: 30 },
  { position: 100, maxLevel: 35 },
];

export const DEFAULT_UPGRADE_POLICY: UpgradeProgressionPolicy = {
  enabled: true,
  formulaMode: 'table',
  basePrice: 500,
  priceStep: 500,
  priceMultiplier: 1.0,
  positionPriceScale: 0.02,
  linearStartLevel: 3,
  linearMaxLevel: 35,
  anchorTable: DEFAULT_UPGRADE_ANCHOR_TABLE.map((a) => ({ ...a })),
  categoryPriceFactors: {
    engine: 1.0,
    turbo: 1.05,
    brakes: 0.9,
    tires: 0.9,
    suspension: 0.95,
    gearbox: 1.0,
    ecu: 1.1,
  },
  gainPerLevelPct: {
    engine: 2.2,
    turbo: 1.9,
    brakes: 2.6,
    tires: 1.6,
    suspension: 1.8,
    gearbox: 1.5,
    ecu: 1.4,
  },
  gradeMaxLevels: {
    COMMON: 12,
    UNCOMMON: 18,
    RARE: 25,
    EPIC: 30,
    LEGENDARY: 35,
  },
  enforceGradeLimit: false,
};

export function sanitizeUpgradePolicy(
  input?: Partial<UpgradeProgressionPolicy> | null
): UpgradeProgressionPolicy {
  const clamp = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };
  const d = DEFAULT_UPGRADE_POLICY;
  const src = input && typeof input === 'object' ? input : {};
  const anchorsRaw = Array.isArray(src.anchorTable) ? src.anchorTable : d.anchorTable;
  const anchorTable = anchorsRaw
    .map((pt) => ({
      position: Math.round(clamp(pt?.position, 1, 500, 1)),
      maxLevel: Math.round(clamp(pt?.maxLevel, 1, 60, 3)),
    }))
    .sort((a, b) => a.position - b.position)
    .filter((pt, i, arr) => i === 0 || pt.position !== arr[i - 1].position);

  const categoryPriceFactors = { ...d.categoryPriceFactors };
  const gainPerLevelPct = { ...d.gainPerLevelPct };
  for (const k of UPGRADE_PART_KEYS) {
    if (src.categoryPriceFactors && k in src.categoryPriceFactors) {
      categoryPriceFactors[k] = Number(clamp(src.categoryPriceFactors[k], 0.2, 5.0, d.categoryPriceFactors[k]).toFixed(2));
    }
    if (src.gainPerLevelPct && k in src.gainPerLevelPct) {
      gainPerLevelPct[k] = Number(clamp(src.gainPerLevelPct[k], 0.2, 12.0, d.gainPerLevelPct[k]).toFixed(2));
    }
  }

  const gradeMaxLevels = { ...d.gradeMaxLevels };
  for (const rk of ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'] as UpgradeRarityKey[]) {
    if (src.gradeMaxLevels && rk in src.gradeMaxLevels) {
      gradeMaxLevels[rk] = Math.round(clamp(src.gradeMaxLevels[rk], 1, 60, d.gradeMaxLevels[rk]));
    }
  }

  const mode =
    src.formulaMode === 'linear' || src.formulaMode === 'exponential' || src.formulaMode === 'table'
      ? src.formulaMode
      : d.formulaMode;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : d.enabled,
    formulaMode: mode,
    basePrice: Math.round(clamp(src.basePrice, 50, 100000, d.basePrice)),
    priceStep: Math.round(clamp(src.priceStep, 0, 100000, d.priceStep)),
    priceMultiplier: Number(clamp(src.priceMultiplier, 1.0, 2.0, d.priceMultiplier).toFixed(3)),
    positionPriceScale: Number(clamp(src.positionPriceScale, 0, 0.25, d.positionPriceScale).toFixed(3)),
    linearStartLevel: Math.round(clamp(src.linearStartLevel, 1, 50, d.linearStartLevel)),
    linearMaxLevel: Math.round(clamp(src.linearMaxLevel, 2, 60, d.linearMaxLevel)),
    anchorTable: anchorTable.length >= 2 ? anchorTable : DEFAULT_UPGRADE_ANCHOR_TABLE.map((a) => ({ ...a })),
    categoryPriceFactors,
    gainPerLevelPct,
    gradeMaxLevels,
    enforceGradeLimit: Boolean(src.enforceGradeLimit),
  };
}

/**
 * Compute default max upgrade level for a given 1-based car upload position.
 * Matches the exact 100-car progression table:
 * Car 01 -> 3, 02 -> 4, 03 -> 5, 04 -> 6, 05 -> 7, 10 -> 10, 20 -> 12,
 * 30 -> 15, 40 -> 17, 50 -> 20, 60 -> 22, 70 -> 25, 80 -> 27, 90 -> 30, 100 -> 35.
 */
export function computeMaxUpgradeLevelForPosition(
  position: number,
  policy?: Partial<UpgradeProgressionPolicy> | null
): number {
  const p = sanitizeUpgradePolicy(policy);
  const pos = Math.max(1, Math.round(Number(position) || 1));

  if (p.formulaMode === 'linear') {
    const t = Math.max(0, Math.min(1, (pos - 1) / 99));
    return Math.max(1, Math.round(p.linearStartLevel + t * (p.linearMaxLevel - p.linearStartLevel)));
  }

  if (p.formulaMode === 'exponential') {
    const t = Math.max(0, Math.min(1, (pos - 1) / 99));
    const curved = Math.pow(t, 1.35);
    return Math.max(1, Math.round(p.linearStartLevel + curved * (p.linearMaxLevel - p.linearStartLevel)));
  }

  // Exact piecewise linear interpolation across anchor table
  const table = p.anchorTable;
  if (pos <= table[0].position) return table[0].maxLevel;
  const last = table[table.length - 1];
  if (pos >= last.position) {
    return last.maxLevel;
  }
  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i];
    const b = table[i + 1];
    if (pos >= a.position && pos <= b.position) {
      const span = Math.max(1, b.position - a.position);
      const t = (pos - a.position) / span;
      return Math.max(1, Math.round(a.maxLevel + t * (b.maxLevel - a.maxLevel)));
    }
  }
  return last.maxLevel;
}

export function computeBaseMaxSpeedKmh(topSpeedStat = 7): number {
  const clamped = Math.max(1, Math.min(10, Number(topSpeedStat) || 7));
  return Math.round(170 + clamped * 24);
}

export function computeDefaultMaxSpeedAfterUpgradesKmh(
  topSpeedStat = 7,
  maxLevel = 5
): number {
  const base = computeBaseMaxSpeedKmh(topSpeedStat);
  // Allow a realistic ceiling scaled to the car's upgrade tier (never absurd)
  const capBonus = Math.min(130, 18 + Math.max(0, maxLevel - 1) * 3.8);
  return Math.round(Math.min(440, base + capBonus));
}

export function buildDefaultCarUpgradeConfig(
  uploadPosition: number,
  topSpeedStat = 7,
  policy?: Partial<UpgradeProgressionPolicy> | null,
  rarity?: string
): CarUpgradeConfig {
  const p = sanitizeUpgradePolicy(policy);
  let maxLevel = computeMaxUpgradeLevelForPosition(uploadPosition, p);
  if (p.enforceGradeLimit && rarity) {
    const rk = rarity.toUpperCase() as UpgradeRarityKey;
    if (rk in p.gradeMaxLevels) {
      maxLevel = Math.min(maxLevel, p.gradeMaxLevels[rk]);
    }
  }
  return {
    uploadPosition: Math.max(1, Math.round(uploadPosition)),
    maxLevel: Math.max(1, maxLevel),
    maxSpeedAfterUpgradesKmh: computeDefaultMaxSpeedAfterUpgradesKmh(topSpeedStat, maxLevel),
    priceMultiplier: Number((1 + (Math.max(1, uploadPosition) - 1) * p.positionPriceScale).toFixed(2)),
    gainMultiplier: 1.0,
    manualOverride: false,
  };
}

export function resolveCarMaxLevel(
  car: {
    rarity?: string;
    topSpeed?: number;
    upgradeConfig?: CarUpgradeConfig;
  } | null | undefined,
  part: UpgradePartKey,
  policy?: Partial<UpgradeProgressionPolicy> | null
): number {
  const p = sanitizeUpgradePolicy(policy);
  if (!car) return 5;
  const cfg = car.upgradeConfig;
  let maxLv = cfg?.maxLevel ?? computeMaxUpgradeLevelForPosition(cfg?.uploadPosition ?? 1, p);
  if (cfg?.maxLevelByPart && typeof cfg.maxLevelByPart[part] === 'number') {
    maxLv = Math.max(1, Math.round(cfg.maxLevelByPart[part]!));
  } else if (p.enforceGradeLimit && !cfg?.manualOverride && car.rarity) {
    const rk = car.rarity.toUpperCase() as UpgradeRarityKey;
    if (rk in p.gradeMaxLevels) {
      maxLv = Math.min(maxLv, p.gradeMaxLevels[rk]);
    }
  }
  return Math.max(1, Math.min(60, Math.round(maxLv)));
}

/**
 * Progressive price to upgrade FROM `currentLevel` TO `currentLevel + 1`.
 * Example with defaults (basePrice=500, priceStep=500, priceMultiplier=1.0, factor=1.0):
 * - Current Lv 0 or 1 (buying Engine Lv 1->2): 500 coins
 * - Current Lv 2 (buying Engine Lv 2->3): 1,000 coins
 * - Current Lv 3 (buying Engine Lv 3->4): 1,500 coins
 * Higher levels scale progressively more expensive.
 */
export function computeUpgradeStepCost(
  currentLevel: number,
  part: UpgradePartKey,
  car?: { upgradeConfig?: CarUpgradeConfig } | null,
  policy?: Partial<UpgradeProgressionPolicy> | null
): number {
  const p = sanitizeUpgradePolicy(policy);
  const stepIndex = Math.max(1, Math.floor(currentLevel)); // 1 for Lv1->2, 2 for Lv2->3, ...
  const customBase = car?.upgradeConfig?.customPrices?.[part];
  const base =
    typeof customBase === 'number' && Number.isFinite(customBase) && customBase > 0
      ? customBase
      : p.basePrice;
  const linearPrice = base + (stepIndex - 1) * p.priceStep;
  const expFactor = p.priceMultiplier > 1 ? Math.pow(p.priceMultiplier, stepIndex - 1) : 1;
  const catFactor = p.categoryPriceFactors[part] ?? 1.0;
  const carMult =
    typeof car?.upgradeConfig?.priceMultiplier === 'number' && Number.isFinite(car.upgradeConfig.priceMultiplier)
      ? Math.max(0.25, Math.min(10, car.upgradeConfig.priceMultiplier))
      : 1 + (Math.max(1, car?.upgradeConfig?.uploadPosition ?? 1) - 1) * p.positionPriceScale;
  const raw = linearPrice * expFactor * catFactor * carMult;
  return Math.max(50, Math.round(raw / 50) * 50);
}

/**
 * Expected performance improvement summary for upgrading `part` by +1 level.
 * Returns percentage gain and concise display string.
 */
export function computeExpectedUpgradeGain(
  part: UpgradePartKey,
  car?: { upgradeConfig?: CarUpgradeConfig } | null,
  policy?: Partial<UpgradeProgressionPolicy> | null
): { pct: number; label: string } {
  const p = sanitizeUpgradePolicy(policy);
  const mult = Math.max(0.3, Math.min(3.0, car?.upgradeConfig?.gainMultiplier ?? 1));
  const pct = Number(((p.gainPerLevelPct[part] ?? 1.5) * mult).toFixed(1));
  return {
    pct,
    label: `+${pct}% ${UPGRADE_PART_META[part].effectLabel}`,
  };
}

/**
 * Compute real physics multipliers from upgrade levels (1..60),
 * plus strict maximum speed ceiling (in km/h and m/s).
 * Never lets upgrades push the car past its configured maximum speed.
 */
export function computePhysicsUpgradeEffects(
  upgrades: Partial<Record<UpgradePartKey, number>>,
  topSpeedStat = 7,
  carUpgradeConfig?: CarUpgradeConfig | null,
  policy?: Partial<UpgradeProgressionPolicy> | null,
  baseTopSpeedKmhOverride?: number | null
): {
  engineMult: number;
  turboMult: number;
  brakeMult: number;
  tireMult: number;
  suspMult: number;
  gearboxMult: number;
  ecuMult: number;
  shiftSpeedMult: number;
  maxSpeedKmh: number;
  maxSpeedMs: number;
  projectedTopSpeedKmh: number;
} {
  const p = sanitizeUpgradePolicy(policy);
  const gainMult = Math.max(0.3, Math.min(3.0, carUpgradeConfig?.gainMultiplier ?? 1));
  const steps = (k: UpgradePartKey) => Math.max(0, Math.min(59, Math.floor((upgrades[k] ?? 1) - 1)));
  const pct = (k: UpgradePartKey) => ((p.gainPerLevelPct[k] ?? 1.5) * gainMult) / 100;

  const engSteps = steps('engine');
  const turboSteps = steps('turbo');
  const brakeSteps = steps('brakes');
  const tireSteps = steps('tires');
  const suspSteps = steps('suspension');
  const gearSteps = steps('gearbox');
  const ecuSteps = steps('ecu');

  // Diminishing-but-always-meaningful realistic progression across 3..35+ levels
  const scaled = (s: number, rate: number) => 1 + s * rate * (1 / (1 + s * 0.018));

  const engineMult = scaled(engSteps, pct('engine'));
  const turboMult = scaled(turboSteps, pct('turbo'));
  const brakeMult = scaled(brakeSteps, pct('brakes'));
  const tireMult = scaled(tireSteps, pct('tires'));
  const suspMult = scaled(suspSteps, pct('suspension'));
  const gearboxMult = scaled(gearSteps, pct('gearbox'));
  const ecuMult = scaled(ecuSteps, pct('ecu'));
  const shiftSpeedMult = Math.min(2.2, 1 + gearSteps * 0.032 + ecuSteps * 0.015);

  const baseSpeedKmh =
    typeof baseTopSpeedKmhOverride === 'number' &&
    Number.isFinite(baseTopSpeedKmhOverride) &&
    baseTopSpeedKmhOverride >= 100
      ? Math.round(Math.min(450, baseTopSpeedKmhOverride))
      : computeBaseMaxSpeedKmh(topSpeedStat);
  const configuredMax =
    typeof carUpgradeConfig?.maxSpeedAfterUpgradesKmh === 'number' &&
    Number.isFinite(carUpgradeConfig.maxSpeedAfterUpgradesKmh) &&
    carUpgradeConfig.maxSpeedAfterUpgradesKmh >= 100
      ? Math.round(Math.min(500, carUpgradeConfig.maxSpeedAfterUpgradesKmh))
      : computeDefaultMaxSpeedAfterUpgradesKmh(topSpeedStat, carUpgradeConfig?.maxLevel ?? 5);

  const rawTopBoost =
    engSteps * 3.2 * gainMult +
    turboSteps * 2.4 * gainMult +
    gearSteps * 1.4 * gainMult +
    ecuSteps * 1.6 * gainMult;
  const projectedTopSpeedKmh = Math.round(Math.min(configuredMax, baseSpeedKmh + rawTopBoost));

  return {
    engineMult,
    turboMult,
    brakeMult,
    tireMult,
    suspMult,
    gearboxMult,
    ecuMult,
    shiftSpeedMult,
    maxSpeedKmh: configuredMax,
    maxSpeedMs: configuredMax / 3.6,
    projectedTopSpeedKmh,
  };
}

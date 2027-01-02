import type {
  EnvPropKind,
  OpenWorldRoadCorridor,
  ServerPropItem,
  WorldDistributionConfig,
  WorldPlacement,
  WorldZoneKind,
} from './types';

/** Deterministic seeded PRNG (Mulberry32) so generated worlds stay identical across restarts. */
export function createSeededRandom(seed: number): () => number {
  let state = (seed | 0) || 1337;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Built-in Dravyron Open World road, highway, bridge, tunnel, river, intersection, and runway
 * corridors derived directly from src/game/openWorld.ts geometry.
 */
export function getBuiltinOpenWorldCorridors(): OpenWorldRoadCorridor[] {
  const corridors: OpenWorldRoadCorridor[] = [];

  // Inner city avenues (width 20m -> halfWidth 10m)
  for (const pos of [-120, 0, 120]) {
    corridors.push({
      id: `builtin-ns-${pos}`,
      label: `N-S Avenue X=${pos}`,
      kind: 'road',
      points: [
        { x: pos, z: -430 },
        { x: pos, z: 430 },
      ],
      halfWidth: 10,
      clearance: 6,
      source: 'builtin',
    });
    corridors.push({
      id: `builtin-ew-${pos}`,
      label: `E-W Avenue Z=${pos}`,
      kind: 'road',
      points: [
        { x: -430, z: pos },
        { x: 430, z: pos },
      ],
      halfWidth: 10,
      clearance: 6,
      source: 'builtin',
    });
  }

  // Outer highway ring (width 26m -> halfWidth 13m)
  corridors.push(
    {
      id: 'builtin-hwy-w',
      label: 'West Highway',
      kind: 'highway',
      points: [
        { x: -420, z: -433 },
        { x: -420, z: 433 },
      ],
      halfWidth: 13,
      clearance: 8,
      source: 'builtin',
    },
    {
      id: 'builtin-hwy-e',
      label: 'East Highway',
      kind: 'highway',
      points: [
        { x: 420, z: -433 },
        { x: 420, z: 433 },
      ],
      halfWidth: 13,
      clearance: 8,
      source: 'builtin',
    },
    {
      id: 'builtin-hwy-n',
      label: 'North Highway',
      kind: 'highway',
      points: [
        { x: -433, z: -420 },
        { x: 433, z: -420 },
      ],
      halfWidth: 13,
      clearance: 8,
      source: 'builtin',
    },
    {
      id: 'builtin-hwy-s',
      label: 'South Highway',
      kind: 'highway',
      points: [
        { x: -433, z: 420 },
        { x: 433, z: 420 },
      ],
      halfWidth: 13,
      clearance: 8,
      source: 'builtin',
    }
  );

  // River channel at X=295 (width 92m -> halfWidth 46m)
  corridors.push({
    id: 'builtin-river',
    label: 'East River Channel',
    kind: 'exclusion',
    points: [
      { x: 295, z: -760 },
      { x: 295, z: 760 },
    ],
    halfWidth: 46,
    clearance: 8,
    source: 'builtin',
  });

  // Highway bridges crossing the river
  for (const bz of [-420, -120, 0, 120, 420]) {
    corridors.push({
      id: `builtin-bridge-${bz}`,
      label: `River Bridge Z=${bz}`,
      kind: 'bridge',
      points: [
        { x: 242, z: bz },
        { x: 348, z: bz },
      ],
      halfWidth: 15,
      clearance: 8,
      source: 'builtin',
    });
  }

  // Mountain tunnel along West Highway (X=-420, Z=-260..-140)
  corridors.push({
    id: 'builtin-tunnel-w',
    label: 'West Mountain Tunnel',
    kind: 'tunnel',
    points: [
      { x: -420, z: -265 },
      { x: -420, z: -135 },
    ],
    halfWidth: 20,
    clearance: 10,
    source: 'builtin',
  });

  // Airport runway (X=550, Z=-370..-110)
  corridors.push({
    id: 'builtin-runway',
    label: 'Airport Runway',
    kind: 'runway',
    points: [
      { x: 550, z: -380 },
      { x: 550, z: -100 },
    ],
    halfWidth: 22,
    clearance: 14,
    source: 'builtin',
  });

  // Major intersections (extra clearance so sightlines & turning lanes remain unobstructed)
  for (const ix of [-420, -120, 0, 120, 420]) {
    for (const iz of [-420, -120, 0, 120, 420]) {
      corridors.push({
        id: `builtin-int-${ix}-${iz}`,
        label: `Junction (${ix}, ${iz})`,
        kind: 'intersection',
        points: [{ x: ix, z: iz }],
        halfWidth: Math.abs(ix) === 420 || Math.abs(iz) === 420 ? 18 : 15,
        clearance: 6,
        source: 'builtin',
      });
    }
  }

  return corridors;
}

/** Shortest squared distance from point (px, pz) to segment AB. */
export function distSqPointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + t * abx;
  const cz = az + t * abz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

/** Distance from point (px, pz) to a corridor's centerline (0 if on centerline). */
export function distanceToCorridorCenter(
  px: number,
  pz: number,
  corridor: OpenWorldRoadCorridor
): number {
  const pts = corridor.points;
  if (!pts || pts.length === 0) return Infinity;
  if (pts.length === 1) {
    return Math.hypot(px - pts[0].x, pz - pts[0].z);
  }
  let bestSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const dSq = distSqPointToSegment(px, pz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

export interface RoadClearanceResult {
  safe: boolean;
  violatedCorridorId: string | null;
  violatedCorridorLabel: string | null;
  marginMeters: number;
  nearestRoadDist: number;
}

/**
 * Checks whether an asset footprint centered at (x, z) with given radius safely clears
 * all road, highway, bridge, tunnel, intersection, runway, and exclusion corridors.
 */
export function checkRoadClearance(
  x: number,
  z: number,
  footprintRadius: number,
  extraClearance: number,
  corridors: OpenWorldRoadCorridor[]
): RoadClearanceResult {
  let minMargin = Infinity;
  let nearestRoadDist = Infinity;
  let violated: OpenWorldRoadCorridor | null = null;

  for (let i = 0; i < corridors.length; i++) {
    const c = corridors[i];
    const centerDist = distanceToCorridorCenter(x, z, c);
    const edgeDist = centerDist - c.halfWidth;
    if (c.kind === 'road' || c.kind === 'highway') {
      if (edgeDist < nearestRoadDist) nearestRoadDist = edgeDist;
    }
    const requiredClearance = c.halfWidth + Math.max(c.clearance, extraClearance) + footprintRadius;
    const margin = centerDist - requiredClearance;
    if (margin < minMargin) {
      minMargin = margin;
      if (margin < 0) violated = c;
    }
  }

  return {
    safe: violated === null,
    violatedCorridorId: violated?.id ?? null,
    violatedCorridorLabel: violated?.label ?? null,
    marginMeters: Number.isFinite(minMargin) ? minMargin : 999,
    nearestRoadDist: Number.isFinite(nearestRoadDist) ? nearestRoadDist : 999,
  };
}

/** Estimate an asset's conservative horizontal footprint radius in meters. */
export function estimatePropBaseRadius(kind: EnvPropKind, scale = 1): number {
  const s = Math.max(0.1, Math.min(8, scale));
  switch (kind) {
    case 'building':
      return 9.5 * s;
    case 'house':
      return 6.5 * s;
    case 'shop':
      return 7.5 * s;
    case 'mountain':
      return 18 * s;
    case 'bridge':
      return 12 * s;
    case 'tunnel':
      return 12 * s;
    case 'rock':
      return 3.2 * s;
    case 'tree':
      return 2.4 * s;
    case 'nature':
      return 1.8 * s;
    case 'banner':
    case 'sign':
      return 1.6 * s;
    case 'streetlight':
      return 0.7 * s;
    case 'barrier':
      return 1.8 * s;
    case 'spectator':
      return 2.2 * s;
    default:
      return 4.0 * s;
  }
}

export function estimatePropCollisionEnabled(kind: EnvPropKind): boolean {
  return kind !== 'nature' && kind !== 'spectator';
}

export interface RoadViolationReport {
  placementId: string;
  assetName: string;
  corridorLabel: string;
  marginMeters: number;
}

export function findRoadViolations(
  placements: WorldPlacement[],
  corridors: OpenWorldRoadCorridor[],
  extraClearance = 0
): RoadViolationReport[] {
  const violations: RoadViolationReport[] = [];
  for (const p of placements) {
    const r = p.collisionRadius ?? estimatePropBaseRadius(p.assetKind, p.scale);
    const res = checkRoadClearance(p.x, p.z, r, extraClearance, corridors);
    if (!res.safe) {
      violations.push({
        placementId: p.id,
        assetName: p.assetName,
        corridorLabel: res.violatedCorridorLabel || 'Road Corridor',
        marginMeters: Number(res.marginMeters.toFixed(1)),
      });
    }
  }
  return violations;
}

export function checkPlacementOverlap(
  x: number,
  z: number,
  radius: number,
  existing: WorldPlacement[],
  ignoreId?: string,
  minGap = 1.5
): WorldPlacement | null {
  for (let i = 0; i < existing.length; i++) {
    const p = existing[i];
    if (ignoreId && p.id === ignoreId) continue;
    const pr = p.collisionRadius ?? estimatePropBaseRadius(p.assetKind, p.scale);
    const minDist = radius + pr + minGap;
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz < minDist * minDist) return p;
  }
  return null;
}

export function snapToGrid(value: number, gridSize: number): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0) return value;
  return Math.round(value / gridSize) * gridSize;
}

/** Classify a world coordinate into a natural Open World zone relative to roads & city center. */
export function classifyWorldZone(
  x: number,
  z: number,
  nearestRoadDist: number
): WorldZoneKind {
  const distFromCenter = Math.hypot(x, z);
  // Close to roads / avenues => roadside props (lights, signs, banners, palms)
  if (nearestRoadDist >= 0 && nearestRoadDist <= 15) {
    return 'roadside';
  }
  // Outer ring beyond highways => forest & natural mountains
  if (Math.abs(x) > 450 || Math.abs(z) > 450 || distFromCenter > 470) {
    return distFromCenter > 560 ? 'mountain' : 'forest';
  }
  // Central blocks => commercial core
  if (Math.abs(x) <= 135 && Math.abs(z) <= 135) {
    return 'commercial';
  }
  // Mid blocks (West/North/South suburbs) => residential
  if (x < 220 && Math.abs(z) <= 410) {
    return 'residential';
  }
  // East riverside & open parks => nature / forest
  return 'nature';
}

export interface WorldAnalysisReport {
  activeMapId: string;
  roadConfidence: 'high' | 'low';
  needsManualRoadMarking: boolean;
  roadCorridorCount: number;
  intersectionCount: number;
  bridgeCount: number;
  tunnelCount: number;
  zoneCounts: Record<WorldZoneKind, number>;
  recommendedCounts: Record<string, number>;
  warnings: string[];
  summary: string;
}

/**
 * Deterministic spatial geometry analyzer for the AI Smart World Builder (zero API keys).
 * Detects road clarity, bridges, tunnels, intersections, and open buildable zones.
 * If an imported custom map lacks confirmed road corridors, returns low confidence and
 * explicitly requests manual road marking instead of guessing blindly.
 */
export function analyzeWorldLayout(opts: {
  activeMapId: string;
  corridors: OpenWorldRoadCorridor[];
  worldRadius: number;
  existingPlacements: WorldPlacement[];
}): WorldAnalysisReport {
  const { activeMapId, corridors, worldRadius, existingPlacements } = opts;
  const roadCorridors = corridors.filter((c) => c.kind === 'road' || c.kind === 'highway');
  const intersectionCount = corridors.filter((c) => c.kind === 'intersection').length;
  const bridgeCount = corridors.filter((c) => c.kind === 'bridge').length;
  const tunnelCount = corridors.filter((c) => c.kind === 'tunnel').length;

  const isCustomMap = activeMapId !== 'builtin';
  const hasManualRoads = corridors.some((c) => c.source === 'manual');
  const roadConfidence: 'high' | 'low' =
    !isCustomMap || hasManualRoads || roadCorridors.length >= 2 ? 'high' : 'low';
  const needsManualRoadMarking = roadConfidence === 'low';

  const zoneCounts: Record<WorldZoneKind, number> = {
    residential: 0,
    commercial: 0,
    roadside: 0,
    forest: 0,
    nature: 0,
    mountain: 0,
    custom: 0,
  };

  // Sample buildable grid safely across the world
  const step = 36;
  const limit = Math.min(620, Math.max(120, worldRadius));
  for (let x = -limit; x <= limit; x += step) {
    for (let z = -limit; z <= limit; z += step) {
      const clear = checkRoadClearance(x, z, 2.5, 4, corridors);
      if (!clear.safe) continue;
      const zone = classifyWorldZone(x, z, clear.nearestRoadDist);
      zoneCounts[zone]++;
    }
  }

  const warnings: string[] = [];
  if (needsManualRoadMarking) {
    warnings.push(
      'Custom Open World map has no confirmed road corridors. Mark roads manually before auto-placing assets to protect driving lanes.'
    );
  }
  const existingViolations = findRoadViolations(existingPlacements, corridors);
  if (existingViolations.length > 0) {
    warnings.push(
      `${existingViolations.length} existing placed asset(s) overlap protected road clearance zones.`
    );
  }

  const recommendedCounts: Record<string, number> = {
    housesAndVillas: Math.min(80, Math.round(zoneCounts.residential * 0.45)),
    shopsAndBuildings: Math.min(48, Math.round(zoneCounts.commercial * 0.5)),
    roadsideProps: Math.min(120, Math.round(zoneCounts.roadside * 0.65)),
    treesAndForest: Math.min(260, Math.round((zoneCounts.forest + zoneCounts.nature) * 0.85)),
    rocksAndMountains: Math.min(60, Math.round(zoneCounts.mountain * 0.35)),
  };

  const summary = needsManualRoadMarking
    ? 'Road detection uncertain on custom map — manual road marking requested.'
    : `Detected ${roadCorridors.length} road corridor(s), ${intersectionCount} junction(s), ${bridgeCount} bridge(s), and ${tunnelCount} tunnel(s). Safe zones ready for placement.`;

  return {
    activeMapId,
    roadConfidence,
    needsManualRoadMarking,
    roadCorridorCount: roadCorridors.length,
    intersectionCount,
    bridgeCount,
    tunnelCount,
    zoneCounts,
    recommendedCounts,
    warnings,
    summary,
  };
}

const NATURAL_TINT_VARIATIONS = [
  '#ffffff',
  '#f4f4f5',
  '#e7e5e4',
  '#dbeafe',
  '#fef3c7',
  '#dcfce7',
  '#fce7f3',
  '#e2e8f0',
];

function assetMatchesZone(kind: EnvPropKind, zone: WorldZoneKind): boolean {
  switch (zone) {
    case 'residential':
      return kind === 'house' || kind === 'tree' || kind === 'nature' || kind === 'building';
    case 'commercial':
      return (
        kind === 'shop' ||
        kind === 'building' ||
        kind === 'banner' ||
        kind === 'sign' ||
        kind === 'streetlight'
      );
    case 'roadside':
      return (
        kind === 'streetlight' ||
        kind === 'sign' ||
        kind === 'banner' ||
        kind === 'barrier' ||
        kind === 'tree'
      );
    case 'forest':
    case 'nature':
      return kind === 'tree' || kind === 'nature' || kind === 'rock';
    case 'mountain':
      return kind === 'mountain' || kind === 'rock' || kind === 'tree';
    default:
      return true;
  }
}

export interface DistributionResult {
  placements: WorldPlacement[];
  addedCount: number;
  skippedRoadCount: number;
  skippedOverlapCount: number;
  skippedRepetitionCount: number;
  blockedReason: string | null;
}

/**
 * Generates a realistic, non-repetitive, road-safe natural environment distribution.
 * Preserves all locked/manual placements and guarantees zero road/bridge/tunnel intrusions.
 */
export function generateNaturalDistribution(opts: {
  assets: ServerPropItem[];
  corridors: OpenWorldRoadCorridor[];
  config: WorldDistributionConfig;
  existingPlacements?: WorldPlacement[];
  activeMapId?: string;
  maxPlacements?: number;
}): DistributionResult {
  const {
    assets,
    corridors,
    config,
    existingPlacements = [],
    activeMapId = 'builtin',
    maxPlacements = 600,
  } = opts;

  const preserved = existingPlacements.filter((p) => p.locked || p.source === 'manual');
  if (config.mode === 'manual') {
    return {
      placements: preserved,
      addedCount: 0,
      skippedRoadCount: 0,
      skippedOverlapCount: 0,
      skippedRepetitionCount: 0,
      blockedReason: null,
    };
  }

  // Refuse blind guessing if custom map has no confirmed road corridors
  const hasRoads = corridors.some((c) => c.kind === 'road' || c.kind === 'highway');
  if (activeMapId !== 'builtin' && !hasRoads) {
    return {
      placements: preserved,
      addedCount: 0,
      skippedRoadCount: 0,
      skippedOverlapCount: 0,
      skippedRepetitionCount: 0,
      blockedReason:
        'Custom map has no confirmed road corridors. Mark roads manually before generating placements.',
    };
  }

  const eligibleAssets = assets.filter((a) => a.published !== false);
  if (eligibleAssets.length === 0) {
    return {
      placements: preserved,
      addedCount: 0,
      skippedRoadCount: 0,
      skippedOverlapCount: 0,
      skippedRepetitionCount: 0,
      blockedReason: 'No published environment assets found. Import assets via Universal Bulk Import first.',
    };
  }

  const rand = createSeededRandom(config.seed);
  const result: WorldPlacement[] = [...preserved];
  const radiusLimit = Math.max(120, Math.min(680, config.worldRadius));
  const targetTotal = Math.min(
    maxPlacements,
    Math.max(12, Math.round(180 * Math.max(0.1, Math.min(2.0, config.density))))
  );
  const minSameDistSq = config.minSameModelDist * config.minSameModelDist;
  const maxAttempts = targetTotal * 18;

  let addedCount = 0;
  let skippedRoadCount = 0;
  let skippedOverlapCount = 0;
  let skippedRepetitionCount = 0;
  let lastAssetId: string | null = null;
  let idSeq = 1;

  for (let attempt = 0; attempt < maxAttempts && addedCount < targetTotal; attempt++) {
    const x = (rand() * 2 - 1) * radiusLimit;
    const z = (rand() * 2 - 1) * radiusLimit;

    // Quick clearance check with conservative minimum radius
    const preliminary = checkRoadClearance(x, z, 2.0, config.roadClearance, corridors);
    if (!preliminary.safe) {
      skippedRoadCount++;
      continue;
    }

    const zone = classifyWorldZone(x, z, preliminary.nearestRoadDist);

    // Respect builder mode & enabled zones
    if (config.mode === 'roadside-only' && zone !== 'roadside') continue;
    if (config.mode === 'nature-only' && zone !== 'forest' && zone !== 'nature' && zone !== 'mountain') {
      continue;
    }
    if (zone === 'residential' && !config.enableResidential) continue;
    if (zone === 'commercial' && !config.enableCommercial) continue;
    if (zone === 'roadside' && !config.enableRoadside) continue;
    if (zone === 'forest' && !config.enableForest) continue;
    if (zone === 'nature' && !config.enableNature) continue;

    // Prefer zone-matching assets; fall back to any published asset if pool is narrow
    let pool = eligibleAssets.filter((a) => assetMatchesZone(a.kind, zone));
    if (pool.length === 0) {
      if (config.mode === 'nature-only') continue;
      pool = eligibleAssets;
    }

    // Avoid repeating identical model continuously when multiple assets exist
    let chosen: ServerPropItem | null = null;
    const startIdx = Math.floor(rand() * pool.length);
    for (let k = 0; k < pool.length; k++) {
      const candidate = pool[(startIdx + k) % pool.length];
      if (pool.length > 1 && candidate.id === lastAssetId) continue;

      // Enforce minSameModelDist so identical models only reappear after suitable distance
      let tooCloseSame = false;
      for (let i = 0; i < result.length; i++) {
        const existing = result[i];
        if (existing.assetId !== candidate.id) continue;
        const dx = existing.x - x;
        const dz = existing.z - z;
        if (dx * dx + dz * dz < minSameDistSq) {
          tooCloseSame = true;
          break;
        }
      }
      if (tooCloseSame) continue;
      chosen = candidate;
      break;
    }

    if (!chosen) {
      skippedRepetitionCount++;
      continue;
    }

    const scaleSpan = Math.max(0, config.scaleMax - config.scaleMin);
    const scale = Number(
      ((chosen.scale || 1) * (config.scaleMin + rand() * scaleSpan)).toFixed(3)
    );
    const footprint = estimatePropBaseRadius(chosen.kind, scale);

    // Final exact footprint road clearance check
    const exactClear = checkRoadClearance(x, z, footprint, config.roadClearance, corridors);
    if (!exactClear.safe) {
      skippedRoadCount++;
      continue;
    }

    // Spacing & overlap prevention
    if (checkPlacementOverlap(x, z, footprint, result, undefined, Math.max(1.5, config.minSpacing * 0.35))) {
      skippedOverlapCount++;
      continue;
    }

    const rotY = config.allowRotationVariety ? Number((rand() * Math.PI * 2).toFixed(3)) : 0;
    const tintHex =
      config.allowTintVariety && rand() > 0.35
        ? NATURAL_TINT_VARIATIONS[Math.floor(rand() * NATURAL_TINT_VARIATIONS.length)]
        : undefined;

    result.push({
      id: `wp-auto-${config.seed}-${idSeq++}`,
      assetId: chosen.id,
      assetName: chosen.name,
      assetKind: chosen.kind,
      assetUrl: chosen.url,
      zone,
      x: Number(x.toFixed(2)),
      y: 0,
      z: Number(z.toFixed(2)),
      rotationY: rotY,
      scale,
      tintHex,
      collisionEnabled: chosen.collisionEnabled ?? estimatePropCollisionEnabled(chosen.kind),
      collisionRadius: Number(footprint.toFixed(2)),
      source: 'auto',
    });
    lastAssetId = chosen.id;
    addedCount++;
  }

  return {
    placements: result,
    addedCount,
    skippedRoadCount,
    skippedOverlapCount,
    skippedRepetitionCount,
    blockedReason: null,
  };
}

/** Simple immutable undo/redo stack for the Admin 3D World Editor. */
export class LayoutHistoryStack<T> {
  private past: T[] = [];
  private future: T[] = [];
  private readonly maxDepth: number;

  constructor(maxDepth = 40) {
    this.maxDepth = Math.max(5, maxDepth);
  }

  public push(snapshot: T): void {
    this.past.push(snapshot);
    if (this.past.length > this.maxDepth) this.past.shift();
    this.future = [];
  }

  public undo(current: T): T | null {
    if (this.past.length === 0) return null;
    this.future.push(current);
    return this.past.pop() ?? null;
  }

  public redo(current: T): T | null {
    if (this.future.length === 0) return null;
    this.past.push(current);
    return this.future.pop() ?? null;
  }

  public get canUndo(): boolean {
    return this.past.length > 0;
  }

  public get canRedo(): boolean {
    return this.future.length > 0;
  }

  public clear(): void {
    this.past = [];
    this.future = [];
  }
}

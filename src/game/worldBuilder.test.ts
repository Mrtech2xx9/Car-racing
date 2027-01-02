import { describe, expect, it } from 'vitest';
import {
  LayoutHistoryStack,
  analyzeWorldLayout,
  checkPlacementOverlap,
  checkRoadClearance,
  findRoadViolations,
  generateNaturalDistribution,
  getBuiltinOpenWorldCorridors,
  snapToGrid,
} from './worldBuilder';
import {
  DEFAULT_TRAFFIC_COLOR_PALETTE,
  DEFAULT_WORLD_DISTRIBUTION_CONFIG,
  ServerPropItem,
  WorldPlacement,
} from './types';

function makeAsset(id: string, kind: ServerPropItem['kind'], name: string): ServerPropItem {
  return {
    id,
    kind,
    name,
    format: 'glb',
    fileName: `${id}.glb`,
    fileSize: 102400,
    scale: 1,
    yawOffsetDeg: 0,
    published: true,
    sourceLabel: 'Test',
    createdAt: 1,
    url: `/api/files/props/${id}.glb`,
  };
}

const TEST_ASSETS: ServerPropItem[] = [
  makeAsset('house-1', 'house', 'Villa A'),
  makeAsset('house-2', 'house', 'House B'),
  makeAsset('house-3', 'house', 'Apartment C'),
  makeAsset('shop-1', 'shop', 'Supermarket'),
  makeAsset('shop-2', 'shop', 'Petrol Station'),
  makeAsset('bldg-1', 'building', 'Tower One'),
  makeAsset('tree-1', 'tree', 'Coconut Palm'),
  makeAsset('tree-2', 'tree', 'Forest Pine'),
  makeAsset('tree-3', 'tree', 'Banyan Tree'),
  makeAsset('nature-1', 'nature', 'Grass Cluster'),
  makeAsset('rock-1', 'rock', 'River Rock'),
  makeAsset('lamp-1', 'streetlight', 'Highway Lamp'),
  makeAsset('sign-1', 'sign', 'Speed Sign'),
];

describe('worldBuilder strict road protection & smart world builder', () => {
  const corridors = getBuiltinOpenWorldCorridors();

  it('blocks placements on built-in roads, highways, river, bridge, tunnel, and runway', () => {
    expect(checkRoadClearance(0, 0, 2, 0, corridors).safe).toBe(false); // central intersection
    expect(checkRoadClearance(420, 100, 3, 0, corridors).safe).toBe(false); // east highway
    expect(checkRoadClearance(295, 200, 4, 0, corridors).safe).toBe(false); // river channel
    expect(checkRoadClearance(-420, -200, 3, 0, corridors).safe).toBe(false); // west tunnel
    expect(checkRoadClearance(550, -240, 3, 0, corridors).safe).toBe(false); // airport runway
    expect(checkRoadClearance(-250, -250, 4, 2, corridors).safe).toBe(true); // open residential lot
  });

  it('flags uncertain custom maps and blocks blind auto-placement', () => {
    const analysis = analyzeWorldLayout({
      activeMapId: 'custom-map-xyz',
      corridors: [],
      worldRadius: 400,
      existingPlacements: [],
    });
    expect(analysis.roadConfidence).toBe('low');
    expect(analysis.needsManualRoadMarking).toBe(true);
    expect(analysis.warnings.length).toBeGreaterThan(0);

    const blocked = generateNaturalDistribution({
      assets: TEST_ASSETS,
      corridors: [],
      config: DEFAULT_WORLD_DISTRIBUTION_CONFIG,
      activeMapId: 'custom-map-xyz',
    });
    expect(blocked.blockedReason).toBeTruthy();
    expect(blocked.addedCount).toBe(0);
  });

  it('generates deterministic, road-safe, non-repetitive natural distribution', () => {
    const cfg = {
      ...DEFAULT_WORLD_DISTRIBUTION_CONFIG,
      density: 0.7,
      minSameModelDist: 55,
      roadClearance: 6,
      seed: 4242,
    };

    const runA = generateNaturalDistribution({
      assets: TEST_ASSETS,
      corridors,
      config: cfg,
      activeMapId: 'builtin',
    });
    const runB = generateNaturalDistribution({
      assets: TEST_ASSETS,
      corridors,
      config: cfg,
      activeMapId: 'builtin',
    });

    expect(runA.blockedReason).toBeNull();
    expect(runA.addedCount).toBeGreaterThan(25);
    expect(runA.placements).toEqual(runB.placements); // deterministic across restarts

    // Zero road violations!
    const violations = findRoadViolations(runA.placements, corridors, 0);
    expect(violations).toEqual([]);

    // Verify anti-repetition minimum distance for identical asset models
    for (let i = 0; i < runA.placements.length; i++) {
      for (let j = i + 1; j < runA.placements.length; j++) {
        const a = runA.placements[i];
        const b = runA.placements[j];
        if (a.assetId === b.assetId) {
          const dist = Math.hypot(a.x - b.x, a.z - b.z);
          expect(dist).toBeGreaterThanOrEqual(cfg.minSameModelDist - 0.01);
        }
      }
    }
  });

  it('preserves locked manual placements when regenerating', () => {
    const manual: WorldPlacement = {
      id: 'wp-lock-1',
      assetId: 'house-1',
      assetName: 'Hero Villa',
      assetKind: 'house',
      zone: 'residential',
      x: -240,
      y: 0,
      z: -240,
      rotationY: 0.5,
      scale: 1.2,
      collisionEnabled: true,
      collisionRadius: 7.8,
      source: 'manual',
      locked: true,
    };
    const res = generateNaturalDistribution({
      assets: TEST_ASSETS,
      corridors,
      config: { ...DEFAULT_WORLD_DISTRIBUTION_CONFIG, density: 0.4, seed: 99 },
      existingPlacements: [manual],
      activeMapId: 'builtin',
    });
    expect(res.placements.find((p) => p.id === 'wp-lock-1')).toEqual(manual);
  });

  it('supports undo/redo stack, grid snapping, overlap check, and multi-color traffic defaults', () => {
    const stack = new LayoutHistoryStack<number[]>(10);
    stack.push([1]);
    stack.push([1, 2]);
    expect(stack.canUndo).toBe(true);
    expect(stack.undo([1, 2, 3])).toEqual([1, 2]);
    expect(stack.canRedo).toBe(true);
    expect(stack.redo([1, 2])).toEqual([1, 2, 3]);

    expect(snapToGrid(13.4, 5)).toBe(15);
    expect(snapToGrid(13.4, 0)).toBe(13.4);

    const existing: WorldPlacement[] = [
      {
        id: 'p1',
        assetId: 'house-1',
        assetName: 'Villa',
        assetKind: 'house',
        zone: 'residential',
        x: 200,
        y: 0,
        z: 200,
        rotationY: 0,
        scale: 1,
        collisionEnabled: true,
        collisionRadius: 6,
        source: 'manual',
      },
    ];
    expect(checkPlacementOverlap(204, 200, 6, existing)).not.toBeNull();
    expect(checkPlacementOverlap(240, 200, 6, existing)).toBeNull();
    expect(DEFAULT_TRAFFIC_COLOR_PALETTE.length).toBeGreaterThanOrEqual(5);
  });
});

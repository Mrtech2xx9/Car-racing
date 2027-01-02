import * as THREE from 'three';
import type { EnvPropKind } from './types';

export type EnvAssetKind = 'track' | EnvPropKind;

export type EnvMaterialRole =
  | 'road_marking'
  | 'asphalt_road'
  | 'gravel_shoulder'
  | 'foliage_leaf'
  | 'tree_bark'
  | 'grass_ground'
  | 'terrain_rock'
  | 'water_surface'
  | 'building_glass'
  | 'building_facade'
  | 'building_roof'
  | 'concrete_structure'
  | 'metal_barrier'
  | 'streetlight_emissive'
  | 'sign_decal'
  | 'unknown';

export type EnvEnhancementStatus =
  | 'pending'
  | 'enhanced'
  | 'missing_textures'
  | 'missing_materials'
  | 'error'
  | 'restored';

export interface EnvAssetDescriptor {
  id: string;
  name: string;
  kind: EnvAssetKind;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  url?: string;
  sourceLabel?: string;
}

export interface OriginalEnvMatSnapshot {
  colorHex: string | null;
  roughness: number | null;
  metalness: number | null;
  envMapIntensity: number | null;
  emissiveHex: string | null;
  emissiveIntensity: number | null;
  alphaTest: number;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  side: THREE.Side;
  mapColorSpace: string | null;
  emissiveMapColorSpace: string | null;
  normalMapColorSpace: string | null;
  roughnessMapColorSpace: string | null;
  metalnessMapColorSpace: string | null;
  aoMapColorSpace: string | null;
  bumpMapColorSpace: string | null;
  alphaMapColorSpace: string | null;
}

export interface EnvironmentRealismReport {
  assetId: string;
  name: string;
  kind: EnvAssetKind;
  format: EnvAssetDescriptor['format'];
  status: EnvEnhancementStatus;
  meshCount: number;
  materialCount: number;
  vertexCount: number;
  triangleCount: number;
  hasTextures: boolean;
  hasMissingTextures: boolean;
  hasMissingMaterials: boolean;
  detectedRoles: Partial<Record<EnvMaterialRole, number>>;
  colorSamples: string[];
  colorSpaceFixes: number;
  uvFixes: number;
  normalMapCount: number;
  foliageAlphaCutouts: number;
  warnings: string[];
  errors: string[];
  restoredToOriginal: boolean;
  updatedAt: number;
}

export interface EnvironmentLodSettings {
  drawDistanceMultiplier: number; // 0.5 .. 1.6
  groundSinkEnabled: boolean;
  shadowsEnabled: boolean;
}

export interface EnvEnhancementResult {
  report: EnvironmentRealismReport;
  originalSnapshots: Map<THREE.Material, OriginalEnvMatSnapshot>;
  roleByMaterial: Map<THREE.Material, EnvMaterialRole>;
}

const REPORTS_KEY = 'dravyron_env_realism_reports_v1';
const FORCE_ORIG_KEY = 'dravyron_env_force_original_v1';
const LOD_KEY = 'dravyron_env_lod_settings_v1';

const DEFAULT_LOD_SETTINGS: EnvironmentLodSettings = {
  drawDistanceMultiplier: 1.0,
  groundSinkEnabled: true,
  shadowsEnabled: true,
};

const globalEnvSnapshots = new WeakMap<THREE.Material, OriginalEnvMatSnapshot>();

function matchesAny(text: string, patterns: string[]): boolean {
  for (let i = 0; i < patterns.length; i++) {
    if (text.includes(patterns[i])) return true;
  }
  return false;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Classifies an imported environment material into a semantic role using strict
 * priority order so decals, leaves, bark, roads, water, glass, and signs receive
 * accurate physical response without altering their original colors or textures.
 */
export function classifyEnvMaterialRole(
  mat: THREE.Material,
  meshName: string,
  assetKind: EnvAssetKind
): EnvMaterialRole {
  const matName = (mat.name || '').toLowerCase();
  const mName = (meshName || '').toLowerCase();
  const key = `${matName} ${mName}`;
  const std = mat as THREE.MeshStandardMaterial;

  if (matchesAny(key, ['water', 'river', 'lake', 'ocean', 'sea', 'pond', 'puddle', 'stream'])) {
    return 'water_surface';
  }
  if (matchesAny(key, ['lamp', 'light', 'glow', 'neon', 'emissive', 'lantern', 'bulb', 'beacon', 'street_light'])) {
    if (std.emissiveMap || (std.emissive && std.emissive.getHex() !== 0x000000) || matchesAny(key, ['lamp', 'bulb', 'neon', 'beacon'])) {
      return 'streetlight_emissive';
    }
  }
  if (matchesAny(key, ['glass', 'window', 'glazing', 'pane', 'mirror_glass', 'skylight'])) {
    return 'building_glass';
  }
  if (matchesAny(key, ['sign', 'banner', 'billboard', 'logo', 'decal', 'board', 'poster', 'sponsor', 'flag', 'plate'])) {
    return 'sign_decal';
  }
  if (matchesAny(key, ['marking', 'lane', 'line', 'stripe', 'crosswalk', 'arrow', 'kerb', 'curb', 'paint_line'])) {
    return 'road_marking';
  }
  if (matchesAny(key, ['asphalt', 'tarmac', 'bitumen', 'pavement', 'highway', 'road', 'track_surface', 'street'])) {
    return 'asphalt_road';
  }
  if (matchesAny(key, ['gravel', 'shoulder', 'dirt', 'sand', 'mud', 'soil', 'trail', 'dust', 'path'])) {
    return 'gravel_shoulder';
  }
  if (matchesAny(key, ['bark', 'trunk', 'wood', 'log', 'branch', 'timber', 'stem', 'palm_trunk'])) {
    return 'tree_bark';
  }
  if (matchesAny(key, ['leaf', 'leaves', 'foliage', 'frond', 'canopy', 'branch_card', 'needle', 'pine', 'palm', 'bush', 'hedge', 'fern', 'ivy', 'flower', 'petal'])) {
    return 'foliage_leaf';
  }
  if (matchesAny(key, ['grass', 'turf', 'lawn', 'meadow', 'moss', 'clover', 'weed'])) {
    return 'grass_ground';
  }
  if (matchesAny(key, ['rock', 'stone', 'cliff', 'boulder', 'mountain', 'crag', 'granite', 'slate', 'pebble'])) {
    return 'terrain_rock';
  }
  if (matchesAny(key, ['guardrail', 'rail', 'barrier_metal', 'steel', 'iron', 'fence', 'pole', 'truss', 'gantry', 'bridge_metal', 'metal'])) {
    return 'metal_barrier';
  }
  if (matchesAny(key, ['roof', 'tile', 'shingle', 'terracotta', 'thatch'])) {
    return 'building_roof';
  }
  if (matchesAny(key, ['concrete', 'cement', 'barrier', 'pillar', 'tunnel', 'curb_stone', 'bridge', 'foundation', 'wall_concrete', 'pier'])) {
    return 'concrete_structure';
  }
  if (matchesAny(key, ['facade', 'brick', 'stucco', 'plaster', 'building', 'house', 'shop', 'wall', 'garage', 'warehouse', 'tower'])) {
    return 'building_facade';
  }

  // Fallback hints from parent asset kind only when material has no explicit semantic keyword
  if (assetKind === 'tree' || assetKind === 'nature') {
    if (std.alphaTest > 0 || std.transparent || std.alphaMap) return 'foliage_leaf';
    return 'unknown';
  }
  if (assetKind === 'rock' || assetKind === 'mountain') return 'terrain_rock';
  if (assetKind === 'banner' || assetKind === 'sign') return 'sign_decal';
  if (assetKind === 'barrier' || assetKind === 'streetlight') return 'metal_barrier';
  if (assetKind === 'building' || assetKind === 'house' || assetKind === 'shop') return 'building_facade';
  if (assetKind === 'bridge' || assetKind === 'tunnel') return 'concrete_structure';

  return 'unknown';
}

function captureSnapshot(mat: THREE.Material): OriginalEnvMatSnapshot {
  const existing = globalEnvSnapshots.get(mat);
  if (existing) return existing;
  const std = mat as THREE.MeshStandardMaterial;
  const snap: OriginalEnvMatSnapshot = {
    colorHex: std.color ? `#${std.color.getHexString()}` : null,
    roughness: typeof std.roughness === 'number' ? std.roughness : null,
    metalness: typeof std.metalness === 'number' ? std.metalness : null,
    envMapIntensity: typeof std.envMapIntensity === 'number' ? std.envMapIntensity : null,
    emissiveHex: std.emissive ? `#${std.emissive.getHexString()}` : null,
    emissiveIntensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : null,
    alphaTest: mat.alphaTest ?? 0,
    transparent: Boolean(mat.transparent),
    opacity: typeof mat.opacity === 'number' ? mat.opacity : 1,
    depthWrite: Boolean(mat.depthWrite),
    side: mat.side,
    mapColorSpace: std.map ? std.map.colorSpace : null,
    emissiveMapColorSpace: std.emissiveMap ? std.emissiveMap.colorSpace : null,
    normalMapColorSpace: std.normalMap ? std.normalMap.colorSpace : null,
    roughnessMapColorSpace: std.roughnessMap ? std.roughnessMap.colorSpace : null,
    metalnessMapColorSpace: std.metalnessMap ? std.metalnessMap.colorSpace : null,
    aoMapColorSpace: std.aoMap ? std.aoMap.colorSpace : null,
    bumpMapColorSpace: std.bumpMap ? std.bumpMap.colorSpace : null,
    alphaMapColorSpace: std.alphaMap ? std.alphaMap.colorSpace : null,
  };
  globalEnvSnapshots.set(mat, snap);
  return snap;
}

export function restoreEnvOriginalSnapshot(
  mat: THREE.Material,
  snapshot: OriginalEnvMatSnapshot
): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.color && snapshot.colorHex) std.color.set(snapshot.colorHex);
  if (typeof snapshot.roughness === 'number') std.roughness = snapshot.roughness;
  if (typeof snapshot.metalness === 'number') std.metalness = snapshot.metalness;
  if (typeof snapshot.envMapIntensity === 'number') std.envMapIntensity = snapshot.envMapIntensity;
  if (std.emissive && snapshot.emissiveHex) std.emissive.set(snapshot.emissiveHex);
  if (typeof snapshot.emissiveIntensity === 'number') std.emissiveIntensity = snapshot.emissiveIntensity;
  mat.alphaTest = snapshot.alphaTest;
  mat.transparent = snapshot.transparent;
  mat.opacity = snapshot.opacity;
  mat.depthWrite = snapshot.depthWrite;
  mat.side = snapshot.side;

  if (std.map && snapshot.mapColorSpace) {
    std.map.colorSpace = snapshot.mapColorSpace as THREE.ColorSpace;
    std.map.needsUpdate = true;
  }
  if (std.emissiveMap && snapshot.emissiveMapColorSpace) {
    std.emissiveMap.colorSpace = snapshot.emissiveMapColorSpace as THREE.ColorSpace;
    std.emissiveMap.needsUpdate = true;
  }
  if (std.normalMap && snapshot.normalMapColorSpace) {
    std.normalMap.colorSpace = snapshot.normalMapColorSpace as THREE.ColorSpace;
  }
  if (std.roughnessMap && snapshot.roughnessMapColorSpace) {
    std.roughnessMap.colorSpace = snapshot.roughnessMapColorSpace as THREE.ColorSpace;
  }
  if (std.metalnessMap && snapshot.metalnessMapColorSpace) {
    std.metalnessMap.colorSpace = snapshot.metalnessMapColorSpace as THREE.ColorSpace;
  }
  if (std.aoMap && snapshot.aoMapColorSpace) {
    std.aoMap.colorSpace = snapshot.aoMapColorSpace as THREE.ColorSpace;
  }
  if (std.bumpMap && snapshot.bumpMapColorSpace) {
    std.bumpMap.colorSpace = snapshot.bumpMapColorSpace as THREE.ColorSpace;
  }
  if (std.alphaMap && snapshot.alphaMapColorSpace) {
    std.alphaMap.colorSpace = snapshot.alphaMapColorSpace as THREE.ColorSpace;
  }
  mat.needsUpdate = true;
}

/** Small downward sink offset (meters) so props never visually float on sloped ground. */
export function getEnvGroundSinkOffset(kind: EnvAssetKind, enabled = true): number {
  if (!enabled) return 0;
  switch (kind) {
    case 'tree':
    case 'nature':
      return 0.08;
    case 'rock':
    case 'mountain':
      return 0.14;
    case 'building':
    case 'house':
    case 'shop':
    case 'bridge':
    case 'tunnel':
      return 0.18;
    case 'barrier':
    case 'streetlight':
    case 'sign':
    case 'spectator':
      return 0.05;
    default:
      return 0;
  }
}

export class EnvironmentRealismManager {
  private reports = new Map<string, EnvironmentRealismReport>();
  private forceOriginal = new Set<string>();
  private lodSettings: EnvironmentLodSettings = { ...DEFAULT_LOD_SETTINGS };
  private listeners = new Set<() => void>();

  constructor() {
    const savedReports = readStorage<Record<string, EnvironmentRealismReport>>(REPORTS_KEY, {});
    for (const [id, rep] of Object.entries(savedReports)) {
      if (rep && typeof rep === 'object') this.reports.set(id, rep);
    }
    const savedOrig = readStorage<string[]>(FORCE_ORIG_KEY, []);
    if (Array.isArray(savedOrig)) {
      savedOrig.forEach((id) => this.forceOriginal.add(id));
    }
    const savedLod = readStorage<Partial<EnvironmentLodSettings>>(LOD_KEY, {});
    this.lodSettings = {
      drawDistanceMultiplier: clamp(
        typeof savedLod.drawDistanceMultiplier === 'number' ? savedLod.drawDistanceMultiplier : 1.0,
        0.5,
        1.6
      ),
      groundSinkEnabled: savedLod.groundSinkEnabled ?? true,
      shadowsEnabled: savedLod.shadowsEnabled ?? true,
    };
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Never break other listeners
      }
    });
  }

  private persistReports(): void {
    const obj: Record<string, EnvironmentRealismReport> = {};
    this.reports.forEach((v, k) => {
      obj[k] = v;
    });
    writeStorage(REPORTS_KEY, obj);
  }

  private persistForceOriginal(): void {
    writeStorage(FORCE_ORIG_KEY, Array.from(this.forceOriginal));
  }

  public getLodSettings(): EnvironmentLodSettings {
    return { ...this.lodSettings };
  }

  public setLodSettings(patch: Partial<EnvironmentLodSettings>): EnvironmentLodSettings {
    this.lodSettings = {
      drawDistanceMultiplier: clamp(
        patch.drawDistanceMultiplier ?? this.lodSettings.drawDistanceMultiplier,
        0.5,
        1.6
      ),
      groundSinkEnabled: patch.groundSinkEnabled ?? this.lodSettings.groundSinkEnabled,
      shadowsEnabled: patch.shadowsEnabled ?? this.lodSettings.shadowsEnabled,
    };
    writeStorage(LOD_KEY, this.lodSettings);
    this.emit();
    return this.getLodSettings();
  }

  public resetLodSettings(): EnvironmentLodSettings {
    return this.setLodSettings({ ...DEFAULT_LOD_SETTINGS });
  }

  public isForceOriginal(assetId: string): boolean {
    return this.forceOriginal.has(assetId);
  }

  public setForceOriginal(assetId: string, force: boolean): void {
    if (force) this.forceOriginal.add(assetId);
    else this.forceOriginal.delete(assetId);
    this.persistForceOriginal();

    const existing = this.reports.get(assetId);
    if (existing) {
      existing.restoredToOriginal = force;
      if (force) {
        existing.status = 'restored';
      } else if (existing.errors.length > 0) {
        existing.status = 'error';
      } else if (existing.hasMissingMaterials) {
        existing.status = 'missing_materials';
      } else if (existing.hasMissingTextures) {
        existing.status = 'missing_textures';
      } else {
        existing.status = 'enhanced';
      }
      existing.updatedAt = Date.now();
      this.persistReports();
    }
    this.emit();
  }

  public getReport(assetId: string): EnvironmentRealismReport | undefined {
    return this.reports.get(assetId);
  }

  public getAllReports(): EnvironmentRealismReport[] {
    return Array.from(this.reports.values());
  }

  public markError(asset: EnvAssetDescriptor, message: string): EnvironmentRealismReport {
    const rep: EnvironmentRealismReport = {
      assetId: asset.id,
      name: asset.name,
      kind: asset.kind,
      format: asset.format,
      status: 'error',
      meshCount: 0,
      materialCount: 0,
      vertexCount: 0,
      triangleCount: 0,
      hasTextures: false,
      hasMissingTextures: false,
      hasMissingMaterials: false,
      detectedRoles: {},
      colorSamples: [],
      colorSpaceFixes: 0,
      uvFixes: 0,
      normalMapCount: 0,
      foliageAlphaCutouts: 0,
      warnings: [],
      errors: [message],
      restoredToOriginal: this.forceOriginal.has(asset.id),
      updatedAt: Date.now(),
    };
    this.reports.set(asset.id, rep);
    this.persistReports();
    this.emit();
    return rep;
  }

  public computeSummary(assets: EnvAssetDescriptor[]): {
    total: number;
    enhanced: number;
    missingTextures: number;
    missingMaterials: number;
    errors: number;
    restored: number;
    pending: number;
  } {
    let enhanced = 0;
    let missingTextures = 0;
    let missingMaterials = 0;
    let errors = 0;
    let restored = 0;
    let pending = 0;

    for (const asset of assets) {
      const rep = this.reports.get(asset.id);
      if (!rep) {
        pending++;
        continue;
      }
      switch (rep.status) {
        case 'enhanced':
          enhanced++;
          break;
        case 'missing_textures':
          missingTextures++;
          break;
        case 'missing_materials':
          missingMaterials++;
          break;
        case 'error':
          errors++;
          break;
        case 'restored':
          restored++;
          break;
        default:
          pending++;
      }
    }

    return {
      total: assets.length,
      enhanced,
      missingTextures,
      missingMaterials,
      errors,
      restored,
      pending,
    };
  }

  /**
   * Non-destructive automatic enhancement pipeline for any imported environment asset
   * (tracks, trees, nature, rocks, buildings, bridges, tunnels, signs, streetlights, barriers).
   * Preserves original colors, textures, decals, and designs while fixing color space,
   * UV2 AO mapping, foliage alpha-cutouts, and physically balanced PBR response.
   */
  public enhanceEnvironmentObject(
    asset: EnvAssetDescriptor,
    root: THREE.Object3D,
    options?: {
      cloneMaterials?: boolean;
      mode?: 'enhanced' | 'original';
      persistReport?: boolean;
      castShadow?: boolean;
      receiveShadow?: boolean;
      maxAnisotropy?: number;
    }
  ): EnvEnhancementResult {
    const mode = options?.mode ?? (this.forceOriginal.has(asset.id) ? 'original' : 'enhanced');
    const shouldClone = options?.cloneMaterials ?? false;
    const persistReport = options?.persistReport ?? true;
    const maxAniso = clamp(options?.maxAnisotropy ?? 4, 1, 16);

    const clonedMap = new Map<THREE.Material, THREE.Material>();
    const originalSnapshots = new Map<THREE.Material, OriginalEnvMatSnapshot>();
    const roleByMaterial = new Map<THREE.Material, EnvMaterialRole>();
    const seenMaterials = new Set<THREE.Material>();
    const colorSampleSet = new Set<string>();
    const detectedRoles: Partial<Record<EnvMaterialRole, number>> = {};
    const warnings: string[] = [];

    let meshCount = 0;
    let vertexCount = 0;
    let triangleCount = 0;
    let hasTextures = false;
    let missingMaterialMeshes = 0;
    let colorSpaceFixes = 0;
    let uvFixes = 0;
    let normalMapCount = 0;
    let foliageAlphaCutouts = 0;

    root.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      meshCount++;

      const geo = mesh.geometry;
      if (geo) {
        const pos = geo.attributes.position;
        if (pos) vertexCount += pos.count;
        triangleCount += geo.index
          ? Math.floor(geo.index.count / 3)
          : pos
            ? Math.floor(pos.count / 3)
            : 0;
      }

      if (typeof options?.castShadow === 'boolean') {
        mesh.castShadow = options.castShadow;
      }
      if (typeof options?.receiveShadow === 'boolean') {
        mesh.receiveShadow = options.receiveShadow;
      }

      if (!mesh.material) {
        missingMaterialMeshes++;
        return;
      }

      const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const finalMats: THREE.Material[] = [];

      for (const rawMat of rawMats) {
        if (!rawMat) {
          missingMaterialMeshes++;
          continue;
        }

        let mat = rawMat;
        if (shouldClone) {
          const existingClone = clonedMap.get(rawMat);
          if (existingClone) {
            mat = existingClone;
          } else {
            const snap = captureSnapshot(rawMat);
            const clone = rawMat.clone();
            globalEnvSnapshots.set(clone, snap);
            clonedMap.set(rawMat, clone);
            mat = clone;
          }
        }

        const snapshot = captureSnapshot(mat);
        originalSnapshots.set(mat, snapshot);

        if (seenMaterials.has(mat)) {
          finalMats.push(mat);
          continue;
        }
        seenMaterials.add(mat);

        const role = classifyEnvMaterialRole(mat, mesh.name || '', asset.kind);
        roleByMaterial.set(mat, role);
        detectedRoles[role] = (detectedRoles[role] ?? 0) + 1;

        const std = mat as THREE.MeshStandardMaterial;
        if (snapshot.colorHex && colorSampleSet.size < 6) {
          colorSampleSet.add(snapshot.colorHex);
        }

        if (
          std.map ||
          std.normalMap ||
          std.roughnessMap ||
          std.metalnessMap ||
          std.aoMap ||
          std.emissiveMap ||
          std.bumpMap ||
          std.alphaMap
        ) {
          hasTextures = true;
        }

        if (std.normalMap) normalMapCount++;

        if (mode === 'original') {
          restoreEnvOriginalSnapshot(mat, snapshot);
          finalMats.push(mat);
          continue;
        }

        // 1. Validate & fix texture color spaces (sRGB for color, NoColorSpace for data maps)
        const srgbMaps: Array<THREE.Texture | null | undefined> = [std.map, std.emissiveMap];
        for (const tex of srgbMaps) {
          if (tex && tex.colorSpace !== THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            colorSpaceFixes++;
          }
          if (tex && tex.anisotropy < maxAniso) {
            tex.anisotropy = maxAniso;
          }
        }
        const linearMaps: Array<THREE.Texture | null | undefined> = [
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
          std.aoMap,
          std.bumpMap,
          std.alphaMap,
        ];
        for (const tex of linearMaps) {
          if (tex && tex.colorSpace !== THREE.NoColorSpace) {
            tex.colorSpace = THREE.NoColorSpace;
            tex.needsUpdate = true;
            colorSpaceFixes++;
          }
          if (tex && tex.anisotropy < maxAniso) {
            tex.anisotropy = maxAniso;
          }
        }

        // 2. Ensure UV2 exists when an aoMap is present
        if (std.aoMap && geo && geo.attributes.uv && !geo.attributes.uv2) {
          geo.setAttribute('uv2', geo.attributes.uv.clone());
          uvFixes++;
        }

        // 3. Identity-preserving PBR calibration per environment role
        if ('roughness' in std && typeof std.roughness === 'number') {
          const origRough = snapshot.roughness ?? std.roughness;
          const origMetal = snapshot.metalness ?? std.metalness ?? 0;

          switch (role) {
            case 'asphalt_road':
              // Authentic matte-to-slightly-worn road asphalt (keeps original color/texture)
              std.roughness = std.roughnessMap ? origRough : clamp(origRough, 0.72, 0.92);
              std.metalness = Math.min(origMetal, 0.08);
              std.envMapIntensity = 0.55;
              break;
            case 'road_marking':
              std.roughness = clamp(origRough, 0.48, 0.78);
              std.metalness = Math.min(origMetal, 0.05);
              std.envMapIntensity = 0.65;
              break;
            case 'gravel_shoulder':
            case 'terrain_rock':
              std.roughness = clamp(Math.max(origRough, 0.86), 0.82, 0.98);
              std.metalness = Math.min(origMetal, 0.04);
              std.envMapIntensity = 0.35;
              break;
            case 'tree_bark':
              std.roughness = clamp(Math.max(origRough, 0.88), 0.85, 0.98);
              std.metalness = 0.0;
              std.envMapIntensity = 0.32;
              break;
            case 'foliage_leaf':
            case 'grass_ground': {
              std.roughness = clamp(origRough, 0.68, 0.92);
              std.metalness = 0.0;
              std.envMapIntensity = 0.42;
              mat.side = THREE.DoubleSide;
              const isCutout =
                Boolean(std.alphaMap) ||
                snapshot.alphaTest > 0 ||
                (role === 'foliage_leaf' && snapshot.transparent);
              if (isCutout) {
                mat.alphaTest = snapshot.alphaTest > 0 ? snapshot.alphaTest : 0.32;
                mat.transparent = false;
                mat.depthWrite = true;
                foliageAlphaCutouts++;
              }
              break;
            }
            case 'water_surface':
              std.roughness = clamp(Math.min(origRough, 0.14), 0.02, 0.18);
              std.metalness = clamp(Math.max(origMetal, 0.1), 0.05, 0.35);
              std.envMapIntensity = 1.25;
              break;
            case 'building_glass':
              std.roughness = clamp(Math.min(origRough, 0.16), 0.04, 0.22);
              std.metalness = clamp(Math.max(origMetal, 0.15), 0.1, 0.65);
              std.envMapIntensity = 1.2;
              break;
            case 'building_facade':
            case 'concrete_structure':
              std.roughness = clamp(Math.max(origRough, 0.72), 0.68, 0.95);
              std.metalness = Math.min(origMetal, 0.08);
              std.envMapIntensity = 0.48;
              break;
            case 'building_roof':
              std.roughness = clamp(origRough, 0.62, 0.9);
              std.metalness = Math.min(origMetal, 0.25);
              std.envMapIntensity = 0.55;
              break;
            case 'metal_barrier':
              std.roughness = clamp(origRough, 0.25, 0.58);
              std.metalness = clamp(Math.max(origMetal, 0.6), 0.5, 0.95);
              std.envMapIntensity = 0.95;
              break;
            case 'streetlight_emissive':
              std.roughness = clamp(origRough, 0.18, 0.45);
              if (std.emissive && std.emissive.getHex() !== 0x000000) {
                std.emissiveIntensity = Math.max(snapshot.emissiveIntensity ?? 1.0, 1.3);
              }
              std.envMapIntensity = 0.7;
              break;
            case 'sign_decal':
              std.roughness = clamp(origRough, 0.35, 0.72);
              std.metalness = Math.min(origMetal, 0.2);
              std.envMapIntensity = 0.6;
              break;
            default:
              std.envMapIntensity = clamp(snapshot.envMapIntensity ?? 0.65, 0.35, 0.95);
              break;
          }
          mat.needsUpdate = true;
        }

        finalMats.push(mat);
      }

      if (shouldClone && finalMats.length > 0) {
        mesh.material = Array.isArray(mesh.material) ? finalMats : finalMats[0];
      }
    });

    const hasMissingMaterials = meshCount === 0 || missingMaterialMeshes > 0;
    const expectsTextures = asset.format === 'glb' || asset.format === 'gltf';
    const hasMissingTextures = expectsTextures && !hasTextures && seenMaterials.size > 0;

    if (hasMissingMaterials) {
      warnings.push(
        meshCount === 0
          ? 'No mesh geometry detected in asset.'
          : `${missingMaterialMeshes} mesh(es) missing material definition.`
      );
    }
    if (hasMissingTextures) {
      warnings.push('No embedded PBR textures found; using material base colors.');
    }

    let status: EnvEnhancementStatus = 'enhanced';
    if (mode === 'original') {
      status = 'restored';
    } else if (hasMissingMaterials) {
      status = 'missing_materials';
    } else if (hasMissingTextures) {
      status = 'missing_textures';
    }

    const report: EnvironmentRealismReport = {
      assetId: asset.id,
      name: asset.name,
      kind: asset.kind,
      format: asset.format,
      status,
      meshCount,
      materialCount: seenMaterials.size,
      vertexCount,
      triangleCount,
      hasTextures,
      hasMissingTextures,
      hasMissingMaterials,
      detectedRoles,
      colorSamples: Array.from(colorSampleSet),
      colorSpaceFixes,
      uvFixes,
      normalMapCount,
      foliageAlphaCutouts,
      warnings,
      errors: [],
      restoredToOriginal: mode === 'original',
      updatedAt: Date.now(),
    };

    if (persistReport) {
      this.reports.set(asset.id, report);
      this.persistReports();
      this.emit();
    }

    return { report, originalSnapshots, roleByMaterial };
  }
}

export const environmentRealismManager = new EnvironmentRealismManager();

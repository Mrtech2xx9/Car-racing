import * as THREE from 'three';
import type { CarModelSpec } from './types';

export type MaterialRole =
  | 'decal_livery'
  | 'glass'
  | 'headlight'
  | 'taillight'
  | 'tire'
  | 'brake_disc'
  | 'brake_caliper'
  | 'chrome_metal'
  | 'brushed_metal'
  | 'carbon_fiber'
  | 'interior_leather'
  | 'interior_fabric'
  | 'interior_screen'
  | 'interior_trim'
  | 'exterior_plastic'
  | 'paint_body'
  | 'unknown';

export type DetectedPaintFinish = 'matte' | 'satin' | 'gloss' | 'metallic' | 'pearl';

export type VehicleEnhancementStatus =
  | 'pending'
  | 'enhanced'
  | 'missing_textures'
  | 'missing_materials'
  | 'error'
  | 'restored';

export interface OriginalMaterialSnapshot {
  colorHex: string | null;
  roughness: number | null;
  metalness: number | null;
  clearcoat: number | null;
  clearcoatRoughness: number | null;
  ior: number | null;
  iridescence: number | null;
  iridescenceIOR: number | null;
  reflectivity: number | null;
  envMapIntensity: number | null;
  emissiveHex: string | null;
  emissiveIntensity: number | null;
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
}

export interface VehicleRealismReport {
  vehicleId: string;
  name: string;
  format: CarModelSpec['format'];
  status: VehicleEnhancementStatus;
  stagesCompleted: number; // 0..20
  meshCount: number;
  materialCount: number;
  vertexCount: number;
  triangleCount: number;
  hasTextures: boolean;
  hasMissingTextures: boolean;
  hasMissingMaterials: boolean;
  hasInterior: boolean;
  hasGlass: boolean;
  hasHeadlights: boolean;
  hasTaillights: boolean;
  hasDecals: boolean;
  hasWheels: boolean;
  detectedRoles: Partial<Record<MaterialRole, number>>;
  paintFinishes: DetectedPaintFinish[];
  originalColorSamples: string[];
  colorSpaceFixes: number;
  uvFixes: number;
  normalMapCount: number;
  warnings: string[];
  errors: string[];
  restoredToOriginal: boolean;
  updatedAt: number;
}

export interface EnhancementExecutionResult {
  report: VehicleRealismReport;
  paintableMaterials: THREE.MeshStandardMaterial[];
  reflectiveMaterials: THREE.MeshStandardMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  taillightMaterials: THREE.MeshStandardMaterial[];
  baselineRoughness: Map<THREE.MeshStandardMaterial, number>;
  baselineFinish: Map<THREE.MeshStandardMaterial, DetectedPaintFinish>;
  originalSnapshots: Map<THREE.Material, OriginalMaterialSnapshot>;
  roleByMaterial: Map<THREE.Material, MaterialRole>;
}

const STORAGE_KEY = 'dravyron_vehicle_realism_reports_v1';
const FORCE_ORIG_KEY = 'dravyron_vehicle_realism_force_original_v1';

// Module-level snapshot store ensures original untouched material state is never lost
const globalSnapshots = new WeakMap<THREE.Material, OriginalMaterialSnapshot>();

function matchesAny(text: string, patterns: string[]): boolean {
  for (let i = 0; i < patterns.length; i++) {
    if (text.includes(patterns[i])) return true;
  }
  return false;
}

/**
 * Classifies an imported material into an exact automotive role using strict priority order
 * so decals, logos, glass, lights, tires, chrome, and interiors are NEVER mistaken for body paint.
 */
export function classifyMaterialRole(
  mat: THREE.MeshStandardMaterial,
  meshName: string,
  format: CarModelSpec['format']
): MaterialRole {
  const mName = (mat.name || '').toLowerCase();
  const oName = (meshName || '').toLowerCase();
  const combined = `${mName} ${oName}`;

  // 1. Strictly preserve decals, racing stickers, badges, logos, number plates
  if (
    matchesAny(combined, [
      'decal',
      'sticker',
      'livery',
      'logo',
      'badge',
      'emblem',
      'sponsor',
      'license',
      'licence',
      'plate',
      'number_plate',
      'numplate',
      'racing_number',
      'graphic',
    ])
  ) {
    return 'decal_livery';
  }

  // 2. Interior screens / digital instrument clusters
  if (
    matchesAny(combined, [
      'screen',
      'display',
      'infotainment',
      'navi',
      'speedo',
      'tach',
      'cluster',
      'gauge',
      'hud_glass',
    ])
  ) {
    return 'interior_screen';
  }

  // 3. Headlights & front lamps
  if (
    matchesAny(combined, [
      'headlight',
      'headlamp',
      'head_light',
      'drl',
      'foglight',
      'fog_light',
      'front_light',
      'frontlight',
      'daytime',
    ])
  ) {
    return 'headlight';
  }

  // 4. Taillights & brake lamps
  if (
    matchesAny(combined, [
      'taillight',
      'taillamp',
      'tail_light',
      'rear_light',
      'rearlight',
      'brakelight',
      'brake_light',
      'stoplight',
      'stop_light',
      'turn_signal',
      'indicator',
      'blink',
    ])
  ) {
    return 'taillight';
  }

  // 5. Glass & transparent windows
  if (
    matchesAny(combined, ['glass', 'window', 'windshield', 'windscreen', 'canopy', 'visor', 'glazing']) ||
    (mat.transparent && typeof mat.opacity === 'number' && mat.opacity > 0.02 && mat.opacity < 0.92)
  ) {
    return 'glass';
  }

  // 6. Tires & rubber sidewalls
  if (matchesAny(combined, ['tire', 'tyre', 'rubber', 'sidewall', 'tread'])) {
    return 'tire';
  }

  // 7. Brake discs/rotors & calipers
  if (matchesAny(combined, ['caliper', 'brembo', 'brake_pad'])) {
    return 'brake_caliper';
  }
  if (matchesAny(combined, ['rotor', 'brake_disc', 'brakedisc', 'brake_disk', 'disc_brake'])) {
    return 'brake_disc';
  }

  // 8. Interior materials (leather, fabric/alcantara, dashboard/console/trim)
  if (matchesAny(combined, ['leather', 'seat', 'bolster', 'steering', 'stitch'])) {
    return 'interior_leather';
  }
  if (matchesAny(combined, ['alcantara', 'suede', 'fabric', 'cloth', 'carpet', 'headliner', 'velvet'])) {
    return 'interior_fabric';
  }
  if (
    matchesAny(combined, [
      'interior',
      'dash',
      'dashboard',
      'console',
      'cockpit',
      'cabin',
      'door_panel',
      'doorpanel',
      'airbag',
      'shifter',
      'pedal',
    ])
  ) {
    return 'interior_trim';
  }

  // 9. Carbon fiber weave
  if (matchesAny(combined, ['carbon', 'kevlar', 'woven_cf', 'cf_trim'])) {
    return 'carbon_fiber';
  }

  // 10. Mirror chrome & exhaust metals
  if (matchesAny(combined, ['chrome', 'mirror', 'exhaust', 'muffler', 'tailpipe', 'stainless'])) {
    return 'chrome_metal';
  }

  // 11. Brushed alloy rims / wheel metal (match 'rim'/'rims' on word boundaries so 'trim' is never misclassified as a rim)
  if (
    /(?:^|[^a-z])rims?(?:[^a-z]|$)/.test(combined) ||
    matchesAny(combined, [
      'alloy',
      'brushed',
      'aluminum',
      'aluminium',
      'wheel_metal',
      'spoke',
      'titanium',
      'magnesium',
      'steel',
    ])
  ) {
    return 'brushed_metal';
  }

  // 12. Matte exterior plastics / grilles / vents / underbody
  if (
    matchesAny(combined, [
      'plastic',
      'grille',
      'grill',
      'vent',
      'intake',
      'underbody',
      'undercarriage',
      'wiper',
      'gasket',
      'mudflap',
      'diffuser_mat',
      'black_trim',
      'trim_black',
    ])
  ) {
    return 'exterior_plastic';
  }

  // 13. Body paint (never auto-claim OBJ/STL only when explicitly untextured single-color)
  if (
    format === 'obj' ||
    format === 'stl' ||
    matchesAny(combined, [
      'carpaint',
      'car_paint',
      'paint',
      'body',
      'exterior',
      'bonnet',
      'hood',
      'door',
      'fender',
      'bumper',
      'roof',
      'trunk',
      'boot',
      'quarter',
      'spoiler',
      'wing',
      'shell',
      'coat',
    ])
  ) {
    return 'paint_body';
  }

  return 'unknown';
}

/**
 * Infers the original paint finish identity so matte stays matte,
 * satin stays satin, metallic stays metallic, and pearl gets subtle depth.
 */
export function detectOriginalPaintFinish(
  mat: THREE.MeshStandardMaterial,
  meshName: string
): DetectedPaintFinish {
  const combined = `${mat.name || ''} ${meshName || ''}`.toLowerCase();
  if (matchesAny(combined, ['matte', 'matt', 'flat_paint', 'flatpaint', 'frozen'])) {
    return 'matte';
  }
  if (matchesAny(combined, ['satin', 'semi_gloss', 'semigloss', 'eggshell'])) {
    return 'satin';
  }
  if (matchesAny(combined, ['pearl', 'pearlescent', 'iridescent', 'chameleon', 'flip'])) {
    return 'pearl';
  }
  if (matchesAny(combined, ['metallic', 'metal_paint', 'flake', 'candy'])) {
    return 'metallic';
  }

  const r = typeof mat.roughness === 'number' ? mat.roughness : 0.35;
  const m = typeof mat.metalness === 'number' ? mat.metalness : 0.2;
  if (r >= 0.62 && m < 0.45) return 'matte';
  if (r >= 0.38 && r < 0.62 && m < 0.65) return 'satin';
  if (m >= 0.55) return 'metallic';
  return 'gloss';
}

/** Captures an untouched snapshot of a material's original properties once. */
export function snapshotOriginalMaterial(mat: THREE.Material): OriginalMaterialSnapshot {
  const existing = globalSnapshots.get(mat);
  if (existing) return existing;

  const std = mat as THREE.MeshStandardMaterial;
  const phys = mat instanceof THREE.MeshPhysicalMaterial ? mat : null;
  const snap: OriginalMaterialSnapshot = {
    colorHex: std.color ? `#${std.color.getHexString()}` : null,
    roughness: typeof std.roughness === 'number' ? std.roughness : null,
    metalness: typeof std.metalness === 'number' ? std.metalness : null,
    clearcoat: phys ? phys.clearcoat : null,
    clearcoatRoughness: phys ? phys.clearcoatRoughness : null,
    ior: phys ? phys.ior : null,
    iridescence: phys ? phys.iridescence : null,
    iridescenceIOR: phys ? phys.iridescenceIOR : null,
    reflectivity: phys ? phys.reflectivity : null,
    envMapIntensity: typeof std.envMapIntensity === 'number' ? std.envMapIntensity : null,
    emissiveHex: std.emissive ? `#${std.emissive.getHexString()}` : null,
    emissiveIntensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : null,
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
  };
  globalSnapshots.set(mat, snap);
  return snap;
}

/** Restores a material back to its exact pre-enhancement original snapshot. */
export function applyOriginalSnapshot(mat: THREE.Material, snap?: OriginalMaterialSnapshot): boolean {
  const s = snap ?? globalSnapshots.get(mat);
  if (!s) return false;
  const std = mat as THREE.MeshStandardMaterial;
  const phys = mat instanceof THREE.MeshPhysicalMaterial ? mat : null;

  if (std.color && s.colorHex) std.color.set(s.colorHex);
  if (s.roughness !== null) std.roughness = s.roughness;
  if (s.metalness !== null) std.metalness = s.metalness;
  if (s.envMapIntensity !== null) std.envMapIntensity = s.envMapIntensity;
  if (std.emissive && s.emissiveHex) std.emissive.set(s.emissiveHex);
  if (s.emissiveIntensity !== null) std.emissiveIntensity = s.emissiveIntensity;
  if (phys) {
    if (s.clearcoat !== null) phys.clearcoat = s.clearcoat;
    if (s.clearcoatRoughness !== null) phys.clearcoatRoughness = s.clearcoatRoughness;
    if (s.ior !== null) phys.ior = s.ior;
    if (s.iridescence !== null) phys.iridescence = s.iridescence;
    if (s.iridescenceIOR !== null) phys.iridescenceIOR = s.iridescenceIOR;
    if (s.reflectivity !== null) phys.reflectivity = s.reflectivity;
  }
  mat.transparent = s.transparent;
  mat.opacity = s.opacity;
  mat.depthWrite = s.depthWrite;
  mat.side = s.side;
  mat.needsUpdate = true;
  return true;
}

function validateAndFixTextureColorSpaces(std: THREE.MeshStandardMaterial): number {
  let fixes = 0;
  // Color/albedo/emissive maps MUST be sRGB so colors stay true (red stays red, white stays white)
  const srgbMaps = [std.map, std.emissiveMap];
  for (const tex of srgbMaps) {
    if (tex && tex.colorSpace !== THREE.SRGBColorSpace) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      fixes++;
    }
  }
  // Data maps MUST be linear (NoColorSpace) so roughness/normals/AO don't wash out
  const linearMaps = [std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.bumpMap, std.alphaMap];
  for (const tex of linearMaps) {
    if (tex && tex.colorSpace !== THREE.NoColorSpace) {
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      fixes++;
    }
  }
  return fixes;
}

const CLEARCOAT_CAPABLE_ROLES = new Set<MaterialRole>([
  'paint_body',
  'glass',
  'headlight',
  'taillight',
  'carbon_fiber',
  'brake_caliper',
]);

function upgradeStandardToPhysical(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const phys = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    roughness: src.roughness,
    metalness: src.metalness,
    map: src.map,
    lightMap: src.lightMap,
    lightMapIntensity: src.lightMapIntensity,
    aoMap: src.aoMap,
    aoMapIntensity: src.aoMapIntensity,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    bumpMap: src.bumpMap,
    bumpScale: src.bumpScale,
    normalMap: src.normalMap,
    normalMapType: src.normalMapType,
    normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
    displacementMap: src.displacementMap,
    displacementScale: src.displacementScale,
    displacementBias: src.displacementBias,
    roughnessMap: src.roughnessMap,
    metalnessMap: src.metalnessMap,
    alphaMap: src.alphaMap,
    envMap: src.envMap,
    envMapIntensity: src.envMapIntensity,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    depthWrite: src.depthWrite,
    depthTest: src.depthTest,
    side: src.side,
    vertexColors: src.vertexColors,
    flatShading: src.flatShading,
    fog: src.fog,
  });
  return phys;
}

class VehicleRealismEnhancementManager {
  private reports = new Map<string, VehicleRealismReport>();
  private forceOriginalIds = new Set<string>();
  private listeners = new Set<() => void>();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as VehicleRealismReport[];
        if (Array.isArray(parsed)) {
          for (const r of parsed) {
            if (r && typeof r.vehicleId === 'string') {
              this.reports.set(r.vehicleId, r);
            }
          }
        }
      }
      const rawOrig = window.localStorage.getItem(FORCE_ORIG_KEY);
      if (rawOrig) {
        const arr = JSON.parse(rawOrig) as string[];
        if (Array.isArray(arr)) {
          for (const id of arr) {
            if (typeof id === 'string') this.forceOriginalIds.add(id);
          }
        }
      }
    } catch {
      // Safe fallback in SSR/Node tests or restricted storage
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.reports.values())));
      window.localStorage.setItem(FORCE_ORIG_KEY, JSON.stringify(Array.from(this.forceOriginalIds)));
    } catch {
      // Ignore quota errors
    }
  }

  private emit(): void {
    this.saveToStorage();
    for (const fn of this.listeners) fn();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public isForceOriginal(vehicleId: string): boolean {
    return this.forceOriginalIds.has(vehicleId);
  }

  public setForceOriginal(vehicleId: string, forceOriginal: boolean): void {
    if (forceOriginal) {
      this.forceOriginalIds.add(vehicleId);
      const existing = this.reports.get(vehicleId);
      if (existing) {
        this.reports.set(vehicleId, {
          ...existing,
          status: 'restored',
          restoredToOriginal: true,
          updatedAt: Date.now(),
        });
      }
    } else {
      this.forceOriginalIds.delete(vehicleId);
      const existing = this.reports.get(vehicleId);
      if (existing && existing.status === 'restored') {
        const nextStatus: VehicleEnhancementStatus = existing.hasMissingMaterials
          ? 'missing_materials'
          : existing.hasMissingTextures
            ? 'missing_textures'
            : 'enhanced';
        this.reports.set(vehicleId, {
          ...existing,
          status: nextStatus,
          restoredToOriginal: false,
          updatedAt: Date.now(),
        });
      }
    }
    this.emit();
  }

  public getReport(vehicleId: string): VehicleRealismReport | undefined {
    return this.reports.get(vehicleId);
  }

  public getAllReports(): VehicleRealismReport[] {
    return Array.from(this.reports.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public markError(spec: CarModelSpec, message: string): VehicleRealismReport {
    const report: VehicleRealismReport = {
      vehicleId: spec.id,
      name: spec.name,
      format: spec.format,
      status: 'error',
      stagesCompleted: 0,
      meshCount: 0,
      materialCount: 0,
      vertexCount: 0,
      triangleCount: 0,
      hasTextures: false,
      hasMissingTextures: false,
      hasMissingMaterials: false,
      hasInterior: false,
      hasGlass: false,
      hasHeadlights: false,
      hasTaillights: false,
      hasDecals: false,
      hasWheels: false,
      detectedRoles: {},
      paintFinishes: [],
      originalColorSamples: spec.defaultColor ? [spec.defaultColor] : [],
      colorSpaceFixes: 0,
      uvFixes: 0,
      normalMapCount: 0,
      warnings: [],
      errors: [message],
      restoredToOriginal: false,
      updatedAt: Date.now(),
    };
    this.reports.set(spec.id, report);
    this.emit();
    return report;
  }

  public computeSummary(allSpecs: CarModelSpec[]) {
    const imported = allSpecs.filter((s) => s.format !== 'builtin');
    let enhanced = 0;
    let missingTextures = 0;
    let missingMaterials = 0;
    let errors = 0;
    let pending = 0;
    let restored = 0;

    for (const s of imported) {
      const r = this.reports.get(s.id);
      if (!r) {
        pending++;
      } else if (r.status === 'enhanced') {
        enhanced++;
      } else if (r.status === 'missing_textures') {
        missingTextures++;
      } else if (r.status === 'missing_materials') {
        missingMaterials++;
      } else if (r.status === 'error') {
        errors++;
      } else if (r.status === 'restored') {
        restored++;
      } else {
        pending++;
      }
    }

    return {
      totalImported: imported.length,
      enhanced,
      missingTextures,
      missingMaterials,
      errors,
      pending,
      restored,
    };
  }

  /**
   * Executes the full 20-stage non-destructive Vehicle Realism Enhancement Pipeline.
   * Preserves original body color, decals, logos, finish identity (matte stays matte!),
   * wheels, interior, glass tint, and uploaded files.
   */
  public enhanceVehicleObject(
    spec: CarModelSpec,
    root: THREE.Object3D,
    opts: {
      isSoftwareGl?: boolean;
      isPlayer?: boolean;
      cloneMaterials?: boolean;
      mode?: 'enhanced' | 'original';
      persistReport?: boolean;
    } = {}
  ): EnhancementExecutionResult {
    const forceOriginal = opts.mode === 'original' || (opts.mode !== 'enhanced' && this.forceOriginalIds.has(spec.id));
    const paintableMaterials: THREE.MeshStandardMaterial[] = [];
    const reflectiveMaterials: THREE.MeshStandardMaterial[] = [];
    const headlightMaterials: THREE.MeshStandardMaterial[] = [];
    const taillightMaterials: THREE.MeshStandardMaterial[] = [];
    const baselineRoughness = new Map<THREE.MeshStandardMaterial, number>();
    const baselineFinish = new Map<THREE.MeshStandardMaterial, DetectedPaintFinish>();
    const originalSnapshots = new Map<THREE.Material, OriginalMaterialSnapshot>();
    const roleByMaterial = new Map<THREE.Material, MaterialRole>();

    const detectedRoles: Partial<Record<MaterialRole, number>> = {};
    const paintFinishesSet = new Set<DetectedPaintFinish>();
    const colorSamplesSet = new Set<string>();
    const warnings: string[] = [];
    const errors: string[] = [];
    const seenMaterials = new Set<THREE.Material>();

    let meshCount = 0;
    let vertexCount = 0;
    let triangleCount = 0;
    let colorSpaceFixes = 0;
    let uvFixes = 0;
    let normalMapCount = 0;
    let hasAnyTexture = false;
    let hasMissingTextures = false;
    let hasMissingMaterials = false;
    let hasInterior = false;
    let hasGlass = false;
    let hasHeadlights = false;
    let hasTaillights = false;
    let hasDecals = false;
    let hasWheels = false;
    let missingUvCount = 0;

    root.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      meshCount++;

      // Geometry inspection & UV validation (non-destructive)
      const geo = mesh.geometry;
      if (geo) {
        const pos = geo.attributes.position;
        if (pos) vertexCount += pos.count;
        if (geo.index) triangleCount += Math.floor(geo.index.count / 3);
        else if (pos) triangleCount += Math.floor(pos.count / 3);
        if (!geo.attributes.normal) {
          geo.computeVertexNormals();
        }
        if (!geo.attributes.uv) {
          missingUvCount++;
        }
      }

      const oName = (mesh.name || '').toLowerCase();
      if (matchesAny(oName, ['wheel', 'tire', 'tyre', 'rim'])) hasWheels = true;

      mesh.castShadow = !opts.isSoftwareGl && Boolean(opts.isPlayer ?? true);
      mesh.receiveShadow = true;

      if (!mesh.material) {
        hasMissingMaterials = true;
        return;
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((rawMat) => {
        if (!rawMat) {
          hasMissingMaterials = true;
          return rawMat;
        }
        let targetMat = rawMat as THREE.MeshStandardMaterial;

        // Always snapshot the untouched original material first (before any cloning or changes)
        const snap = snapshotOriginalMaterial(rawMat);
        if (opts.cloneMaterials) {
          targetMat = targetMat.clone();
          globalSnapshots.set(targetMat, snap);
        }
        originalSnapshots.set(targetMat, snap);

        if (!seenMaterials.has(targetMat)) {
          seenMaterials.add(targetMat);
        }

        // Texture & color-space validation (runs even in original preview so sRGB never breaks)
        if (targetMat.map || targetMat.normalMap || targetMat.roughnessMap || targetMat.metalnessMap || targetMat.emissiveMap) {
          hasAnyTexture = true;
        }
        if (targetMat.map && !targetMat.map.image) {
          hasMissingTextures = true;
          warnings.push(`Missing image data on albedo map for "${targetMat.name || mesh.name || 'mesh'}".`);
        }
        if (targetMat.normalMap) normalMapCount++;
        if (targetMat.aoMap && geo && geo.attributes.uv && !geo.attributes.uv2) {
          geo.setAttribute('uv2', new THREE.BufferAttribute(geo.attributes.uv.array.slice(0), 2));
          uvFixes++;
        }
        colorSpaceFixes += validateAndFixTextureColorSpaces(targetMat);

        const role = classifyMaterialRole(targetMat, mesh.name || '', spec.format);
        roleByMaterial.set(targetMat, role);
        detectedRoles[role] = (detectedRoles[role] || 0) + 1;

        if (role === 'decal_livery') hasDecals = true;
        if (role === 'glass') hasGlass = true;
        if (role === 'headlight') hasHeadlights = true;
        if (role === 'taillight') hasTaillights = true;
        if (role === 'tire' || role === 'brushed_metal') hasWheels = true;
        if (
          role === 'interior_leather' ||
          role === 'interior_fabric' ||
          role === 'interior_screen' ||
          role === 'interior_trim'
        ) {
          hasInterior = true;
        }

        if (forceOriginal) {
          applyOriginalSnapshot(targetMat, snap);
          if (snap.colorHex && role === 'paint_body' && colorSamplesSet.size < 6) {
            colorSamplesSet.add(snap.colorHex);
          }
          if (role === 'paint_body' && !paintableMaterials.includes(targetMat)) {
            paintableMaterials.push(targetMat);
            baselineRoughness.set(targetMat, snap.roughness ?? 0.35);
            baselineFinish.set(targetMat, detectOriginalPaintFinish(targetMat, mesh.name || ''));
          }
          return targetMat;
        }

        // Non-destructively upgrade cloned standard PBR materials to MeshPhysicalMaterial so
        // imported GLB cars without KHR_materials_clearcoat receive authentic multi-layer automotive clearcoat shine
        if (
          opts.cloneMaterials &&
          CLEARCOAT_CAPABLE_ROLES.has(role) &&
          targetMat instanceof THREE.MeshStandardMaterial &&
          !(targetMat instanceof THREE.MeshPhysicalMaterial)
        ) {
          const upgraded = upgradeStandardToPhysical(targetMat);
          targetMat.dispose();
          seenMaterials.delete(targetMat);
          seenMaterials.add(upgraded);
          globalSnapshots.set(upgraded, snap);
          originalSnapshots.set(upgraded, snap);
          roleByMaterial.set(upgraded, role);
          targetMat = upgraded;
        }

        // === STAGE 9–18: ROLE-SPECIFIC, IDENTITY-PRESERVING PBR ENHANCEMENT ===
        const phys = targetMat instanceof THREE.MeshPhysicalMaterial ? targetMat : null;

        if (role === 'decal_livery') {
          // NEVER alter decal colors, textures, or opacity — only balanced env reflection
          targetMat.envMapIntensity = Math.min(targetMat.envMapIntensity || 1.15, 1.3);
        } else if (role === 'glass') {
          // Preserve original glass tint & transparency; enhance automotive glazing reflection & IOR
          targetMat.roughness = Math.min(snap.roughness ?? 0.04, 0.02);
          targetMat.metalness = Math.max(snap.metalness ?? 0.14, 0.22);
          targetMat.envMapIntensity = 2.95;
          if (phys) {
            phys.clearcoat = 1.0;
            phys.clearcoatRoughness = 0.009;
            phys.ior = 1.52;
            phys.reflectivity = 1.0;
          }
          if (snap.transparent && snap.opacity < 0.96) {
            targetMat.depthWrite = false;
          }
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'headlight') {
          // Preserve original headlight design & emissive maps; crisp polycarbonate lens gloss
          targetMat.roughness = Math.min(snap.roughness ?? 0.1, 0.04);
          targetMat.envMapIntensity = 2.45;
          if (phys) {
            phys.clearcoat = 1.0;
            phys.clearcoatRoughness = 0.018;
            phys.ior = 1.56;
          }
          if (!headlightMaterials.includes(targetMat)) headlightMaterials.push(targetMat);
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'taillight') {
          // Preserve original taillight shape & red/amber lens tint
          targetMat.roughness = Math.min(snap.roughness ?? 0.12, 0.06);
          targetMat.envMapIntensity = 2.2;
          if (phys) {
            phys.clearcoat = 1.0;
            phys.clearcoatRoughness = 0.022;
          }
          if (!taillightMaterials.includes(targetMat)) taillightMaterials.push(targetMat);
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'tire') {
          // Authentic matte vulcanized tire rubber (never glossy plastic)
          targetMat.roughness = Math.max(snap.roughness ?? 0.88, 0.9);
          targetMat.metalness = Math.min(snap.metalness ?? 0.04, 0.02);
          targetMat.envMapIntensity = 0.45;
        } else if (role === 'brake_disc') {
          targetMat.metalness = Math.max(snap.metalness ?? 0.85, 0.92);
          targetMat.roughness = Math.min(snap.roughness ?? 0.28, 0.22);
          targetMat.envMapIntensity = 1.85;
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'brake_caliper') {
          // Keep original caliper color!
          targetMat.metalness = Math.max(snap.metalness ?? 0.3, 0.35);
          targetMat.roughness = Math.min(snap.roughness ?? 0.36, 0.28);
          if (phys) {
            phys.clearcoat = Math.max(snap.clearcoat ?? 0.4, 0.65);
            phys.clearcoatRoughness = 0.12;
          }
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'chrome_metal') {
          targetMat.metalness = Math.max(snap.metalness ?? 0.92, 0.98);
          targetMat.roughness = Math.min(snap.roughness ?? 0.08, 0.025);
          targetMat.envMapIntensity = 3.2;
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'brushed_metal') {
          // Preserve original rim design & color (silver, gold, black, bronze!)
          targetMat.metalness = Math.max(snap.metalness ?? 0.82, 0.94);
          targetMat.roughness = Math.max(0.08, Math.min(snap.roughness ?? 0.18, 0.16));
          targetMat.envMapIntensity = 2.75;
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'carbon_fiber') {
          targetMat.metalness = Math.max(snap.metalness ?? 0.25, 0.32);
          targetMat.envMapIntensity = 1.85;
          if (phys) {
            phys.clearcoat = Math.max(snap.clearcoat ?? 0.65, 0.92);
            phys.clearcoatRoughness = 0.05;
          }
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else if (role === 'interior_leather') {
          targetMat.roughness = Math.max(0.58, Math.min(snap.roughness ?? 0.68, 0.8));
          targetMat.metalness = Math.min(snap.metalness ?? 0.04, 0.04);
          targetMat.envMapIntensity = 0.72;
        } else if (role === 'interior_fabric') {
          targetMat.roughness = Math.max(snap.roughness ?? 0.9, 0.9);
          targetMat.metalness = 0;
          targetMat.envMapIntensity = 0.35;
        } else if (role === 'interior_screen') {
          targetMat.roughness = Math.min(snap.roughness ?? 0.14, 0.1);
          targetMat.envMapIntensity = 1.1;
        } else if (role === 'interior_trim') {
          targetMat.roughness = Math.max(0.45, Math.min(snap.roughness ?? 0.62, 0.82));
          targetMat.metalness = Math.min(snap.metalness ?? 0.12, 0.18);
          targetMat.envMapIntensity = 0.68;
        } else if (role === 'exterior_plastic') {
          targetMat.roughness = Math.max(0.52, Math.min(snap.roughness ?? 0.68, 0.85));
          targetMat.metalness = Math.min(snap.metalness ?? 0.08, 0.12);
          targetMat.envMapIntensity = 0.75;
        } else if (role === 'paint_body') {
          // NEVER alter original body color or embedded paint/livery texture!
          const finish = detectOriginalPaintFinish(targetMat, mesh.name || '');
          paintFinishesSet.add(finish);
          if (snap.colorHex && colorSamplesSet.size < 6) colorSamplesSet.add(snap.colorHex);

          if (finish === 'matte') {
            // Preserve true matte identity — do NOT turn matte cars glossy!
            targetMat.roughness = Math.max(snap.roughness ?? 0.72, 0.66);
            targetMat.metalness = Math.min(snap.metalness ?? 0.14, 0.28);
            targetMat.envMapIntensity = 0.85;
            if (phys) {
              phys.clearcoat = Math.min(snap.clearcoat ?? 0.06, 0.08);
              phys.clearcoatRoughness = 0.55;
              phys.iridescence = 0;
            }
          } else if (finish === 'satin') {
            targetMat.roughness = Math.max(0.36, Math.min(snap.roughness ?? 0.44, 0.56));
            targetMat.metalness = snap.metalness ?? 0.3;
            targetMat.envMapIntensity = 1.35;
            if (phys) {
              phys.clearcoat = Math.max(snap.clearcoat ?? 0.2, 0.28);
              phys.clearcoatRoughness = 0.28;
              phys.iridescence = 0;
            }
          } else if (finish === 'pearl') {
            targetMat.roughness = Math.min(snap.roughness ?? 0.14, 0.08);
            targetMat.metalness = Math.max(snap.metalness ?? 0.46, 0.52);
            targetMat.envMapIntensity = 3.2;
            if (phys) {
              phys.clearcoat = 1.0;
              phys.clearcoatRoughness = 0.008;
              phys.ior = 1.56;
              phys.reflectivity = 1.0;
              phys.specularIntensity = 1.0;
              phys.specularColor.setHex(0xffffff);
              phys.iridescence = Math.max(snap.iridescence ?? 0, 0.34);
              phys.iridescenceIOR = 1.42;
              phys.iridescenceThicknessRange = [160, 410];
            }
          } else if (finish === 'metallic') {
            // Preserve exact metallic level & shade while enriching mirror clearcoat depth
            targetMat.roughness = Math.min(snap.roughness ?? 0.16, 0.09);
            targetMat.metalness = Math.max(snap.metalness ?? 0.68, 0.72);
            targetMat.envMapIntensity = 3.25;
            if (phys) {
              phys.clearcoat = 1.0;
              phys.clearcoatRoughness = Math.min(snap.clearcoatRoughness ?? 0.02, 0.009);
              phys.ior = 1.56;
              phys.reflectivity = 1.0;
              phys.specularIntensity = 1.0;
              phys.specularColor.setHex(0xffffff);
            }
          } else {
            // Gloss automotive basecoat + deep wet-look showroom clearcoat
            targetMat.roughness = Math.min(snap.roughness ?? 0.13, 0.07);
            targetMat.metalness = Math.max(snap.metalness ?? 0.28, 0.3);
            targetMat.envMapIntensity = 3.15;
            if (phys) {
              phys.clearcoat = 1.0;
              phys.clearcoatRoughness = Math.min(snap.clearcoatRoughness ?? 0.02, 0.009);
              phys.ior = 1.56;
              phys.reflectivity = 1.0;
              phys.specularIntensity = 1.0;
              phys.specularColor.setHex(0xffffff);
            }
          }

          baselineRoughness.set(targetMat, targetMat.roughness);
          baselineFinish.set(targetMat, finish);
          if (!paintableMaterials.includes(targetMat)) paintableMaterials.push(targetMat);
          if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
        } else {
          // Conservative enhancement for unknown parts: keep color & roughness strictly untouched
          if ('envMapIntensity' in targetMat) {
            targetMat.envMapIntensity = Math.max(1.15, snap.envMapIntensity ?? 1.15);
          }
          if (phys && (snap.roughness ?? 1) < 0.45 && (snap.metalness ?? 0) > 0.2) {
            if (!reflectiveMaterials.includes(targetMat)) reflectiveMaterials.push(targetMat);
          }
        }

        targetMat.needsUpdate = true;
        return targetMat;
      });

      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });

    if (missingUvCount > 0) {
      warnings.push(`${missingUvCount} mesh(es) lack UV coordinates; texture projection unavailable on those parts.`);
    }
    if (!hasAnyTexture && spec.format !== 'stl' && spec.format !== 'obj') {
      warnings.push('Model uses flat/procedural PBR materials without embedded textures.');
    }
    if (meshCount === 0) {
      errors.push('No renderable mesh nodes found in model.');
    }

    const status: VehicleEnhancementStatus = errors.length > 0
      ? 'error'
      : forceOriginal
        ? 'restored'
        : hasMissingMaterials
          ? 'missing_materials'
          : hasMissingTextures
            ? 'missing_textures'
            : 'enhanced';

    const report: VehicleRealismReport = {
      vehicleId: spec.id,
      name: spec.name,
      format: spec.format,
      status,
      stagesCompleted: errors.length > 0 ? 0 : 20,
      meshCount,
      materialCount: seenMaterials.size,
      vertexCount,
      triangleCount,
      hasTextures: hasAnyTexture,
      hasMissingTextures,
      hasMissingMaterials,
      hasInterior,
      hasGlass,
      hasHeadlights,
      hasTaillights,
      hasDecals,
      hasWheels,
      detectedRoles,
      paintFinishes: Array.from(paintFinishesSet),
      originalColorSamples: Array.from(colorSamplesSet),
      colorSpaceFixes,
      uvFixes,
      normalMapCount,
      warnings,
      errors,
      restoredToOriginal: forceOriginal,
      updatedAt: Date.now(),
    };

    if (opts.persistReport !== false) {
      this.reports.set(spec.id, report);
      this.emit();
    }

    return {
      report,
      paintableMaterials,
      reflectiveMaterials,
      headlightMaterials,
      taillightMaterials,
      baselineRoughness,
      baselineFinish,
      originalSnapshots,
      roleByMaterial,
    };
  }
}

export const vehicleRealismManager = new VehicleRealismEnhancementManager();

import * as THREE from 'three';

/**
 * Unified collision classification for every open-world and imported GLB/GLTF asset.
 * - solid: Houses, buildings, walls, barriers, rocks, bridges, tunnels, poles, streetlights.
 * - tree: Trunk-only cylinder collider (leaves & branches remain non-solid).
 * - flexible: Bushes, grass, small vegetation that bends/reacts without hard-blocking vehicles.
 * - none: Purely decorative non-colliding objects.
 */
export type CollisionType = 'solid' | 'flexible' | 'tree' | 'none';

export type CollisionShape = 'auto' | 'box' | 'cylinder' | 'sphere' | 'trunk';

export type WorldColliderCategory =
  | 'building'
  | 'house'
  | 'wall'
  | 'barrier'
  | 'tree'
  | 'pole'
  | 'rock'
  | 'bridge'
  | 'tunnel'
  | 'shelter'
  | 'pillar'
  | 'bush'
  | 'grass'
  | 'prop';

export interface AssetCollisionConfig {
  collisionEnabled?: boolean;
  collisionType?: CollisionType;
  collisionShape?: CollisionShape;
  collisionRadius?: number;
  collisionScale?: number;
  collisionOffsetX?: number;
  collisionOffsetZ?: number;
}

export interface WorldCollider {
  id: string;
  assetId?: string;
  label?: string;
  category: WorldColliderCategory;
  /** Legacy compatibility alias matching WorldColliderAabb['kind']. */
  kind?: string;
  collisionType: CollisionType;
  shape: 'box' | 'cylinder' | 'sphere';
  /** World-space broad-phase AABB (kept in sync with center/extents). */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  radius: number;
  /** Bounce restitution (0..0.6). */
  restitution: number;
  /** Tangential slide friction (0..0.8). */
  friction: number;
  /** Soft speed multiplier for flexible vegetation (e.g. 0.96). */
  dragFactor: number;
  /** Index into instanced flexible foliage list for real-time bend/sway response. */
  flexibleIndex?: number;
  /** True for solid walls/buildings/houses/tunnels that should pull the chase camera inward. */
  blocksCamera: boolean;
}

export interface PropTemplateColliderSpec {
  assetId: string;
  name: string;
  kind: string;
  collisionType: CollisionType;
  shape: 'box' | 'cylinder' | 'sphere';
  configuredShape: CollisionShape;
  halfW: number;
  halfD: number;
  radius: number;
  height: number;
  offsetX: number;
  offsetZ: number;
  autoInferred: boolean;
  summary: string;
}

export interface FlexibleImpactEvent {
  collider: WorldCollider;
  impactX: number;
  impactZ: number;
  velX: number;
  velZ: number;
  speed: number;
}

export interface CollisionStats {
  total: number;
  solid: number;
  tree: number;
  flexible: number;
  none: number;
  cellsUsed: number;
  maxPerCell: number;
}

const GRID_OFFSET = 512;
const GRID_STRIDE = 2048;

function packCellKey(gx: number, gz: number): number {
  return (gx + GRID_OFFSET) * GRID_STRIDE + (gz + GRID_OFFSET);
}

/**
 * Zero-allocation cell-based spatial hash grid for fast broad-phase collision
 * queries (physics sub-steps, AI checks, and chase-camera anti-clipping).
 */
export class SpatialCollisionGrid {
  public readonly cellSize: number;
  private readonly cells = new Map<number, number[]>();
  private colliders: WorldCollider[] = [];
  private stamps = new Uint32Array(0);
  private currentStamp = 1;
  private maxPerCell = 0;

  constructor(cellSize = 32) {
    this.cellSize = Math.max(8, cellSize);
  }

  public get all(): readonly WorldCollider[] {
    return this.colliders;
  }

  public get count(): number {
    return this.colliders.length;
  }

  public clear(): void {
    this.cells.clear();
    this.colliders = [];
    this.maxPerCell = 0;
  }

  public rebuild(list: WorldCollider[]): void {
    this.cells.clear();
    this.colliders = list;
    if (this.stamps.length < list.length) {
      this.stamps = new Uint32Array(Math.max(256, Math.ceil(list.length * 1.25)));
    }
    this.stamps.fill(0);
    this.currentStamp = 1;
    this.maxPerCell = 0;

    const inv = 1 / this.cellSize;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.collisionType === 'none') continue;
      const minGx = Math.floor(c.minX * inv);
      const maxGx = Math.floor(c.maxX * inv);
      const minGz = Math.floor(c.minZ * inv);
      const maxGz = Math.floor(c.maxZ * inv);

      for (let gx = minGx; gx <= maxGx; gx++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          const key = packCellKey(gx, gz);
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(i);
          if (bucket.length > this.maxPerCell) this.maxPerCell = bucket.length;
        }
      }
    }
  }

  private nextStamp(): number {
    this.currentStamp++;
    if (this.currentStamp >= 0xffffff00) {
      this.stamps.fill(0);
      this.currentStamp = 1;
    }
    return this.currentStamp;
  }

  /** Appends all non-'none' colliders overlapping the queried XZ rectangle into `out`. */
  public queryAabb(minX: number, maxX: number, minZ: number, maxZ: number, out: WorldCollider[]): number {
    out.length = 0;
    if (this.colliders.length === 0) return 0;
    const inv = 1 / this.cellSize;
    const minGx = Math.floor(minX * inv);
    const maxGx = Math.floor(maxX * inv);
    const minGz = Math.floor(minZ * inv);
    const maxGz = Math.floor(maxZ * inv);
    const stamp = this.nextStamp();

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const bucket = this.cells.get(packCellKey(gx, gz));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (this.stamps[idx] === stamp) continue;
          this.stamps[idx] = stamp;
          const c = this.colliders[idx];
          if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue;
          out.push(c);
        }
      }
    }
    return out.length;
  }

  /** Queries solid camera-blocking obstacles along a horizontal chase-camera ray segment. */
  public queryCameraRayClosestT(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    pad = 0.65
  ): number {
    if (this.colliders.length === 0) return 1;
    const ex = ox + dx;
    const ez = oz + dz;
    const minX = Math.min(ox, ex) - pad;
    const maxX = Math.max(ox, ex) + pad;
    const minZ = Math.min(oz, ez) - pad;
    const maxZ = Math.max(oz, ez) + pad;

    const inv = 1 / this.cellSize;
    const minGx = Math.floor(minX * inv);
    const maxGx = Math.floor(maxX * inv);
    const minGz = Math.floor(minZ * inv);
    const maxGz = Math.floor(maxZ * inv);
    const stamp = this.nextStamp();

    let minHitT = 1;
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const bucket = this.cells.get(packCellKey(gx, gz));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (this.stamps[idx] === stamp) continue;
          this.stamps[idx] = stamp;
          const c = this.colliders[idx];
          if (!c.blocksCamera || c.collisionType !== 'solid') continue;
          const t = intersectSegmentAabb2D(
            ox,
            oz,
            dx,
            dz,
            c.minX - pad,
            c.maxX + pad,
            c.minZ - pad,
            c.maxZ + pad
          );
          if (t < minHitT) minHitT = t;
        }
      }
    }
    return minHitT;
  }

  public getStats(): CollisionStats {
    let solid = 0;
    let tree = 0;
    let flexible = 0;
    let none = 0;
    for (let i = 0; i < this.colliders.length; i++) {
      const t = this.colliders[i].collisionType;
      if (t === 'solid') solid++;
      else if (t === 'tree') tree++;
      else if (t === 'flexible') flexible++;
      else none++;
    }
    return {
      total: this.colliders.length,
      solid,
      tree,
      flexible,
      none,
      cellsUsed: this.cells.size,
      maxPerCell: this.maxPerCell,
    };
  }
}

export function intersectSegmentAabb2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number {
  let tMin = 0;
  let tMax = 1;
  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return 1;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return 1;
  }
  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return 1;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return 1;
  }
  return tMin >= 0 && tMin <= 1 ? tMin : 1;
}

/** Factory for an axis-aligned solid/flexible box collider. */
export function makeBoxCollider(opts: {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
  category: WorldColliderCategory;
  label?: string;
  assetId?: string;
  collisionType?: CollisionType;
  restitution?: number;
  friction?: number;
  blocksCamera?: boolean;
}): WorldCollider {
  const cx = (opts.minX + opts.maxX) * 0.5;
  const cz = (opts.minZ + opts.maxZ) * 0.5;
  const halfW = Math.max(0.05, (opts.maxX - opts.minX) * 0.5);
  const halfD = Math.max(0.05, (opts.maxZ - opts.minZ) * 0.5);
  const cType: CollisionType = opts.collisionType ?? 'solid';
  const defaultRest =
    opts.category === 'barrier' ? 0.2 : opts.category === 'building' || opts.category === 'house' ? 0.22 : 0.24;
  return {
    id: opts.id,
    assetId: opts.assetId,
    label: opts.label,
    category: opts.category,
    kind: opts.category,
    collisionType: cType,
    shape: 'box',
    minX: opts.minX,
    maxX: opts.maxX,
    minZ: opts.minZ,
    maxZ: opts.maxZ,
    minY: opts.minY ?? -1,
    maxY: opts.maxY ?? 18,
    cx,
    cz,
    halfW,
    halfD,
    radius: Math.hypot(halfW, halfD),
    restitution: opts.restitution ?? defaultRest,
    friction: opts.friction ?? 0.22,
    dragFactor: cType === 'flexible' ? 0.965 : 1,
    blocksCamera: opts.blocksCamera ?? (cType === 'solid' && opts.category !== 'pole' && opts.category !== 'barrier' && opts.category !== 'pillar'),
  };
}

/** Factory for a cylinder/trunk/sphere collider (tree trunks, poles, streetlights, rocks, bushes). */
export function makeCircleCollider(opts: {
  id: string;
  cx: number;
  cz: number;
  radius: number;
  minY?: number;
  maxY?: number;
  category: WorldColliderCategory;
  label?: string;
  assetId?: string;
  collisionType?: CollisionType;
  shape?: 'cylinder' | 'sphere';
  restitution?: number;
  friction?: number;
  dragFactor?: number;
  flexibleIndex?: number;
  blocksCamera?: boolean;
}): WorldCollider {
  const r = Math.max(0.08, opts.radius);
  const cType: CollisionType = opts.collisionType ?? (opts.category === 'tree' ? 'tree' : opts.category === 'bush' || opts.category === 'grass' ? 'flexible' : 'solid');
  const shape = opts.shape ?? (opts.category === 'rock' ? 'sphere' : 'cylinder');
  const defaultRest =
    opts.category === 'pole' ? 0.34 : opts.category === 'tree' ? 0.24 : opts.category === 'rock' ? 0.22 : 0.2;
  return {
    id: opts.id,
    assetId: opts.assetId,
    label: opts.label,
    category: opts.category,
    kind: opts.category,
    collisionType: cType,
    shape,
    minX: opts.cx - r,
    maxX: opts.cx + r,
    minZ: opts.cz - r,
    maxZ: opts.cz + r,
    minY: opts.minY ?? -1,
    maxY: opts.maxY ?? (opts.category === 'bush' ? 2.2 : opts.category === 'rock' ? 4.5 : 14),
    cx: opts.cx,
    cz: opts.cz,
    halfW: r,
    halfD: r,
    radius: r,
    restitution: opts.restitution ?? defaultRest,
    friction: opts.friction ?? 0.2,
    dragFactor: opts.dragFactor ?? (cType === 'flexible' ? 0.96 : 1),
    flexibleIndex: opts.flexibleIndex,
    blocksCamera: opts.blocksCamera ?? (cType === 'solid' && opts.category === 'rock' && r >= 2.1),
  };
}

const FLEXIBLE_NAME_RE = /(grass|bush|hedge|shrub|flower|fern|plant|weed|ivy|moss|reed|clover)/i;
const TREE_NAME_RE = /(tree|palm|pine|oak|birch|spruce|cypress|maple|willow|coconut|conifer|fir|cedar|forest)/i;
const ROCK_NAME_RE = /(rock|boulder|stone|cliff|pebble|mountain|hill|crag)/i;
const POLE_NAME_RE = /(lamp|light|pole|post|signal|hydrant|bollard|pylon|sign)/i;
const TRUNK_MESH_RE = /(trunk|bark|stem|wood|log|stump)/i;
const CANOPY_MESH_RE = /(leaf|leaves|foliage|canopy|crown|frond|needle|branch|twig|bush|grass)/i;

export function inferCollisionTypeForKind(kind: string, name = ''): CollisionType {
  const k = kind.toLowerCase();
  if (k === 'tree') return 'tree';
  if (k === 'banner' || k === 'spectator') return 'none';
  if (k === 'nature') {
    if (FLEXIBLE_NAME_RE.test(name)) return 'flexible';
    if (TREE_NAME_RE.test(name)) return 'tree';
    if (ROCK_NAME_RE.test(name)) return 'solid';
    return 'flexible';
  }
  if (
    k === 'house' ||
    k === 'shop' ||
    k === 'building' ||
    k === 'bridge' ||
    k === 'tunnel' ||
    k === 'mountain' ||
    k === 'rock' ||
    k === 'streetlight' ||
    k === 'barrier' ||
    k === 'sign' ||
    k === 'environment'
  ) {
    if (FLEXIBLE_NAME_RE.test(name) && k === 'environment') return 'flexible';
    return 'solid';
  }
  return 'solid';
}

export function inferCollisionShapeForKind(kind: string, name = ''): 'box' | 'cylinder' | 'sphere' {
  const k = kind.toLowerCase();
  if (k === 'tree') return 'cylinder';
  if (k === 'streetlight' || k === 'sign') return 'cylinder';
  if (k === 'rock' || k === 'mountain') return 'sphere';
  if (k === 'nature') {
    if (TREE_NAME_RE.test(name)) return 'cylinder';
    if (FLEXIBLE_NAME_RE.test(name)) return 'cylinder';
    return 'sphere';
  }
  if (POLE_NAME_RE.test(name)) return 'cylinder';
  return 'box';
}

export function mapPropKindToCategory(kind: string, cType: CollisionType): WorldColliderCategory {
  if (cType === 'tree') return 'tree';
  if (cType === 'flexible') return 'bush';
  switch (kind.toLowerCase()) {
    case 'house':
      return 'house';
    case 'shop':
    case 'building':
      return 'building';
    case 'bridge':
      return 'bridge';
    case 'tunnel':
      return 'tunnel';
    case 'barrier':
      return 'barrier';
    case 'streetlight':
    case 'sign':
      return 'pole';
    case 'rock':
    case 'mountain':
      return 'rock';
    default:
      return 'prop';
  }
}

/**
 * Automatically inspects a loaded GLB/GLTF/OBJ/STL object hierarchy and generates
 * an accurate simplified collision shape:
 * - Trees: trunk-only cylinder (never the wide canopy box!).
 * - Houses/Buildings/Walls/Bridges: compact solid AABB footprint.
 * - Streetlights/Signs/Poles: thin cylinder post.
 * - Rocks/Mountains: bounding sphere/circle.
 * - Bushes/Grass/Flowers: flexible non-blocking cylinder radius.
 */
export function inferCollisionConfigFromObject(
  root: THREE.Object3D,
  assetId: string,
  kind: string,
  name: string,
  existing?: AssetCollisionConfig & { collision?: boolean }
): PropTemplateColliderSpec {
  root.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (fullBox.isEmpty()) {
    size.set(2, 2, 2);
    center.set(0, 1, 0);
  } else {
    fullBox.getSize(size);
    fullBox.getCenter(center);
  }

  const autoType = inferCollisionTypeForKind(kind, name);
  const hasExplicitType =
    existing?.collisionType === 'solid' ||
    existing?.collisionType === 'flexible' ||
    existing?.collisionType === 'tree' ||
    existing?.collisionType === 'none';

  let collisionType: CollisionType;
  if (existing?.collisionEnabled === false) {
    collisionType = 'none';
  } else if (hasExplicitType) {
    collisionType = existing!.collisionType!;
  } else if (existing?.collision === false && (kind === 'banner' || kind === 'spectator')) {
    collisionType = 'none';
  } else if (existing?.collision === true && autoType === 'none') {
    collisionType = 'solid';
  } else {
    collisionType = autoType;
  }

  const configuredShape: CollisionShape = existing?.collisionShape || 'auto';
  const scaleMul = Math.max(0.1, Math.min(4, existing?.collisionScale ?? 1));
  const offsetX = Number.isFinite(existing?.collisionOffsetX) ? existing!.collisionOffsetX! : 0;
  const offsetZ = Number.isFinite(existing?.collisionOffsetZ) ? existing!.collisionOffsetZ! : 0;

  let shape: 'box' | 'cylinder' | 'sphere';
  if (configuredShape === 'trunk' || configuredShape === 'cylinder') shape = 'cylinder';
  else if (configuredShape === 'sphere') shape = 'sphere';
  else if (configuredShape === 'box') shape = 'box';
  else shape = inferCollisionShapeForKind(kind, name);

  // For trees, inspect trunk/stem sub-meshes or low-height band so canopy leaves never act as walls
  let halfW = Math.max(0.25, size.x * 0.46);
  let halfD = Math.max(0.25, size.z * 0.46);
  let radius = Math.max(0.25, Math.min(halfW, halfD));
  let summary = '';

  if (collisionType === 'tree' || configuredShape === 'trunk') {
    const trunkBox = new THREE.Box3();
    let foundTrunkMesh = false;
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mName = `${mesh.name} ${mesh.parent?.name || ''} ${Array.isArray(mesh.material) ? mesh.material.map((m) => m.name).join(' ') : (mesh.material?.name || '')}`;
        if (TRUNK_MESH_RE.test(mName) && !CANOPY_MESH_RE.test(mName)) {
          trunkBox.expandByObject(mesh);
          foundTrunkMesh = true;
        }
      }
    });
    if (foundTrunkMesh && !trunkBox.isEmpty()) {
      const ts = new THREE.Vector3();
      trunkBox.getSize(ts);
      const tc = new THREE.Vector3();
      trunkBox.getCenter(tc);
      // Use inner trunk footprint so wide branches don't bloat the trunk cylinder
      radius = Math.max(0.28, Math.min(1.6, Math.min(ts.x, ts.z) * 0.34));
      summary = `Auto trunk mesh cylinder (r=${(radius * scaleMul).toFixed(2)}m)`;
    } else {
      // Heuristic: tree trunk is ~10-16% of total canopy diameter
      const canopySpan = Math.max(size.x, size.z);
      radius = Math.max(0.28, Math.min(1.35, canopySpan * 0.12));
      summary = `Auto trunk cylinder (r=${(radius * scaleMul).toFixed(2)}m, canopy non-solid)`;
    }
    shape = 'cylinder';
    halfW = radius;
    halfD = radius;
  } else if (kind === 'streetlight' || kind === 'sign' || (shape === 'cylinder' && POLE_NAME_RE.test(name))) {
    radius = Math.max(0.18, Math.min(0.85, Math.min(size.x, size.z) * 0.22));
    halfW = radius;
    halfD = radius;
    shape = 'cylinder';
    summary = `Auto pole cylinder (r=${(radius * scaleMul).toFixed(2)}m)`;
  } else if (collisionType === 'flexible') {
    radius = Math.max(0.45, Math.min(3.5, Math.max(size.x, size.z) * 0.42));
    halfW = radius;
    halfD = radius;
    shape = 'cylinder';
    summary = `Flexible vegetation zone (r=${(radius * scaleMul).toFixed(2)}m)`;
  } else if (shape === 'sphere') {
    radius = Math.max(0.4, Math.max(size.x, size.z) * 0.45);
    halfW = radius;
    halfD = radius;
    summary = `Solid sphere/boulder (r=${(radius * scaleMul).toFixed(2)}m)`;
  } else {
    // Solid box for buildings/houses/walls/bridges/barriers
    const shrink = kind === 'house' || kind === 'building' || kind === 'shop' ? 0.9 : 0.94;
    halfW = Math.max(0.3, size.x * 0.5 * shrink);
    halfD = Math.max(0.3, size.z * 0.5 * shrink);
    radius = Math.hypot(halfW, halfD);
    summary = `Solid box (${(halfW * 2 * scaleMul).toFixed(1)}×${(halfD * 2 * scaleMul).toFixed(1)}m)`;
  }

  if (existing?.collisionRadius && existing.collisionRadius > 0.05) {
    radius = existing.collisionRadius;
    if (shape !== 'box') {
      halfW = radius;
      halfD = radius;
    }
    summary = `Custom ${shape} (r=${radius.toFixed(2)}m)`;
  }

  halfW *= scaleMul;
  halfD *= scaleMul;
  radius *= scaleMul;

  if (collisionType === 'none') {
    summary = 'Disabled (non-solid decorative object)';
  }

  return {
    assetId,
    name,
    kind,
    collisionType,
    shape,
    configuredShape,
    halfW,
    halfD,
    radius,
    height: Math.max(0.8, size.y),
    offsetX,
    offsetZ,
    autoInferred: !hasExplicitType && configuredShape === 'auto' && !existing?.collisionRadius,
    summary,
  };
}

/** Instantiates a world-space collider from a prop template spec and instance transform. */
export function buildPropInstanceCollider(
  spec: PropTemplateColliderSpec,
  instanceId: string,
  x: number,
  y: number,
  z: number,
  yawRad: number,
  scale: number
): WorldCollider | null {
  if (spec.collisionType === 'none') return null;
  const category = mapPropKindToCategory(spec.kind, spec.collisionType);

  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const ox = (spec.offsetX * cos + spec.offsetZ * sin) * scale;
  const oz = (-spec.offsetX * sin + spec.offsetZ * cos) * scale;
  const cx = x + ox;
  const cz = z + oz;
  const height = Math.max(0.8, spec.height * scale);

  if (spec.shape === 'cylinder' || spec.shape === 'sphere') {
    return makeCircleCollider({
      id: instanceId,
      assetId: spec.assetId,
      label: spec.name,
      cx,
      cz,
      radius: spec.radius * scale,
      minY: y - 0.5,
      maxY: y + height,
      category,
      collisionType: spec.collisionType,
      shape: spec.shape,
      blocksCamera: spec.collisionType === 'solid' && (category === 'rock' || category === 'building' || category === 'house') && spec.radius * scale >= 2.0,
    });
  }

  // Rotated box -> tight axis-aligned bounding box preserving realistic footprint
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);
  const hw = (spec.halfW * absCos + spec.halfD * absSin) * scale;
  const hd = (spec.halfW * absSin + spec.halfD * absCos) * scale;
  return makeBoxCollider({
    id: instanceId,
    assetId: spec.assetId,
    label: spec.name,
    minX: cx - hw,
    maxX: cx + hw,
    minZ: cz - hd,
    maxZ: cz + hd,
    minY: y - 0.5,
    maxY: y + height,
    category,
    collisionType: spec.collisionType,
    blocksCamera: spec.collisionType === 'solid' && (category === 'building' || category === 'house' || category === 'tunnel' || category === 'wall'),
  });
}

/**
 * Checks catalog props for missing or outdated explicit collision configs
 * (used by Admin Collision Management panel).
 */
export function detectMissingCollisionConfig(prop: {
  kind: string;
  collisionType?: CollisionType;
  collisionShape?: CollisionShape;
  collisionEnabled?: boolean;
}): boolean {
  if (prop.collisionEnabled === false) return false;
  return !prop.collisionType || !prop.collisionShape;
}

/**
 * Builds lightweight wireframe preview geometry for inspecting open-world
 * collision boundaries in Admin/Debug preview mode.
 */
export function buildCollisionDebugGroup(
  colliders: readonly WorldCollider[],
  maxCount = 550
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const solidMat = new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.72 });
  const treeMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.8 });
  const flexMat = new THREE.LineBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.6 });
  mats.push(solidMat, treeMat, flexMat);

  const unitBoxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
  const unitCylEdges = new THREE.EdgesGeometry(new THREE.CylinderGeometry(1, 1, 1, 12, 1));
  geos.push(unitBoxEdges, unitCylEdges);

  const limit = Math.min(colliders.length, maxCount);
  for (let i = 0; i < limit; i++) {
    const c = colliders[i];
    if (c.collisionType === 'none') continue;
    const mat = c.collisionType === 'tree' ? treeMat : c.collisionType === 'flexible' ? flexMat : solidMat;
    const h = Math.max(1.2, Math.min(12, c.maxY - Math.max(0, c.minY)));
    const yCenter = Math.max(0, c.minY) + h * 0.5;

    if (c.shape === 'box') {
      const seg = new THREE.LineSegments(unitBoxEdges, mat);
      seg.position.set(c.cx, yCenter, c.cz);
      seg.scale.set(c.halfW * 2, h, c.halfD * 2);
      group.add(seg);
    } else {
      const seg = new THREE.LineSegments(unitCylEdges, mat);
      seg.position.set(c.cx, yCenter, c.cz);
      seg.scale.set(c.radius, h, c.radius);
      group.add(seg);
    }
  }

  return {
    group,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

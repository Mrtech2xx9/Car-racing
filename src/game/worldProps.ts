import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { EnvPropKind, ServerPropItem } from './types';
import {
  environmentRealismManager,
  getEnvGroundSinkOffset,
} from './environmentRealismManager';

export interface PropAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleMul: number;
}

export type PropAnchorMap = {
  tree: PropAnchor[];
  house: PropAnchor[];
  shop: PropAnchor[];
  banner: PropAnchor[];
};

const TARGET_SIZE_BY_KIND: Record<EnvPropKind, { height?: number; width?: number }> = {
  tree: { height: 9.0 },
  house: { height: 7.5 },
  shop: { height: 6.5 },
  banner: { width: 5.5 },
  nature: { height: 3.5 },
  environment: { height: 6.0 },
  building: { height: 14.0 },
  bridge: { width: 16.0 },
  tunnel: { width: 14.0 },
  mountain: { height: 22.0 },
  rock: { height: 3.0 },
  streetlight: { height: 7.0 },
  barrier: { width: 4.5 },
  sign: { height: 3.5 },
  spectator: { width: 10.0 },
};

function anchorBucketForKind(kind: EnvPropKind): 'tree' | 'house' | 'shop' | 'banner' {
  if (kind === 'tree' || kind === 'nature' || kind === 'rock') return 'tree';
  if (kind === 'house' || kind === 'building' || kind === 'mountain') return 'house';
  if (kind === 'shop' || kind === 'environment' || kind === 'bridge' || kind === 'tunnel' || kind === 'spectator') return 'shop';
  return 'banner';
}

interface ExtractedSubMesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
}

interface PropTemplateEntry {
  root: THREE.Group;
  subMeshes: ExtractedSubMesh[];
}

const templateCache = new Map<string, Promise<PropTemplateEntry>>();
let dracoSingleton: DRACOLoader | null = null;

function getDracoLoader(): DRACOLoader {
  if (!dracoSingleton) {
    dracoSingleton = new DRACOLoader();
    dracoSingleton.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }
  return dracoSingleton;
}

function normalizeGroundAndExtract(rawRoot: THREE.Group, kind: EnvPropKind): PropTemplateEntry {
  const wrapper = new THREE.Group();
  wrapper.add(rawRoot);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(rawRoot);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);

    const spec = TARGET_SIZE_BY_KIND[kind];
    let scale = 1;
    if (spec.height && size.y > 0.01) {
      scale = spec.height / size.y;
    } else if (spec.width) {
      const horiz = Math.max(size.x, size.z, 0.01);
      scale = spec.width / horiz;
    }
    scale = Math.max(0.01, Math.min(200, scale));

    rawRoot.scale.multiplyScalar(scale);
    wrapper.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(rawRoot);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    const sink = getEnvGroundSinkOffset(kind, environmentRealismManager.getLodSettings().groundSinkEnabled);
    rawRoot.position.x -= scaledCenter.x;
    rawRoot.position.z -= scaledCenter.z;
    rawRoot.position.y -= scaledBox.min.y + sink;
    wrapper.updateMatrixWorld(true);
  }

  const subMeshes: ExtractedSubMesh[] = [];
  wrapper.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (!mesh.geometry || !mesh.material) return;
      subMeshes.push({
        geometry: mesh.geometry,
        material: mesh.material,
        localMatrix: mesh.matrixWorld.clone(),
      });
    }
  });

  return { root: wrapper, subMeshes };
}

async function loadPropTemplate(item: ServerPropItem): Promise<PropTemplateEntry> {
  const cacheKey = `${item.id}:${item.url}:${item.kind}`;
  const cached = templateCache.get(cacheKey);
  if (cached) return cached;

  const task = (async () => {
    let raw: THREE.Group;
    if (item.format === 'glb' || item.format === 'gltf') {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      loader.setDRACOLoader(getDracoLoader());
      const gltf = await loader.loadAsync(item.url);
      raw = gltf.scene;
    } else if (item.format === 'obj') {
      const loader = new OBJLoader();
      const obj = await loader.loadAsync(item.url);
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          const m = c as THREE.Mesh;
          if (!m.material) {
            m.material = new THREE.MeshStandardMaterial({
              color: 0xd4d4d8,
              roughness: 0.78,
              metalness: 0.08,
            });
          }
        }
      });
      raw = obj;
    } else {
      const loader = new STLLoader();
      const geo = await loader.loadAsync(item.url);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: 0xc4b59d,
          roughness: 0.82,
          metalness: 0.05,
        })
      );
      raw = new THREE.Group();
      raw.add(mesh);
    }

    // Automatically run non-destructive environment PBR / color-space / UV2 enhancement
    environmentRealismManager.enhanceEnvironmentObject(
      {
        id: item.id,
        name: item.name,
        kind: item.kind,
        format: item.format,
        url: item.url,
        sourceLabel: 'World Props',
      },
      raw,
      {
        cloneMaterials: true,
        persistReport: true,
      }
    );

    return normalizeGroundAndExtract(raw, item.kind);
  })();

  templateCache.set(cacheKey, task);
  task.catch((err) => {
    environmentRealismManager.markError(
      {
        id: item.id,
        name: item.name,
        kind: item.kind,
        format: item.format,
        url: item.url,
        sourceLabel: 'World Props',
      },
      err instanceof Error ? err.message : 'Failed to load prop model.'
    );
    templateCache.delete(cacheKey);
  });
  return task;
}

const SECTOR_SIZE = 180;
const _anchorObj = new THREE.Object3D();
const _finalMat = new THREE.Matrix4();

/**
 * Loads admin-published GLB/GLTF/OBJ/STL environment props (trees, houses, shops, banners)
 * and renders them using GPU InstancedMesh spatial sectors wrapped in THREE.LOD for
 * minimal draw calls, accurate frustum culling, distance culling, and nearby-first non-blocking mounting.
 */
export async function buildWorldPropsGroup(
  props: ServerPropItem[],
  anchors: PropAnchorMap,
  castShadow: boolean,
  options?: {
    maxDrawDistance?: number;
    priorityOrigin?: { x: number; z: number };
    isCancelled?: () => boolean;
  }
): Promise<{ group: THREE.Group; dispose: () => void }> {
  const group = new THREE.Group();
  const instancedToDispose: THREE.InstancedMesh[] = [];
  let disposed = false;

  const dispose = () => {
    disposed = true;
    for (const inst of instancedToDispose) {
      inst.dispose();
    }
    instancedToDispose.length = 0;
    group.clear();
  };

  const published = props.filter((p) => p.published);
  if (published.length === 0) {
    return { group, dispose };
  }

  const kinds: Array<'tree' | 'house' | 'shop' | 'banner'> = ['tree', 'house', 'shop', 'banner'];
  const byKind: Record<'tree' | 'house' | 'shop' | 'banner', Array<{ item: ServerPropItem; template: PropTemplateEntry }>> = {
    tree: [],
    house: [],
    shop: [],
    banner: [],
  };

  await Promise.all(
    published.map(async (item) => {
      try {
        const template = await loadPropTemplate(item);
        byKind[anchorBucketForKind(item.kind)].push({ item, template });
      } catch {
        // Ignore broken individual model uploads so remaining world props still render
      }
    })
  );

  if (disposed || options?.isCancelled?.()) {
    return { group, dispose };
  }

  const lodSettings = environmentRealismManager.getLodSettings();
  const maxDist = Math.max(180, (options?.maxDrawDistance ?? 680) * lodSettings.drawDistanceMultiplier);
  const allowCastShadow = castShadow && lodSettings.shadowsEnabled;
  const ox = options?.priorityOrigin?.x ?? 0;
  const oz = options?.priorityOrigin?.z ?? 0;

  // Group all placements into spatial sectors keyed by sector + template ID so nearby sectors mount first
  interface SectorBucket {
    distSq: number;
    centerX: number;
    centerZ: number;
    template: PropTemplateEntry;
    item: ServerPropItem;
    slots: PropAnchor[];
  }

  const buckets = new Map<string, SectorBucket>();

  for (const kind of kinds) {
    const entries = byKind[kind];
    const slots = anchors[kind] ?? [];
    if (!entries.length || !slots.length) continue;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const entry = entries[i % entries.length];
      if (!entry.template.subMeshes.length) continue;

      const sx = Math.floor(slot.x / SECTOR_SIZE);
      const sz = Math.floor(slot.z / SECTOR_SIZE);
      const key = `${kind}:${entry.item.id}:${sx}:${sz}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        const cx = (sx + 0.5) * SECTOR_SIZE;
        const cz = (sz + 0.5) * SECTOR_SIZE;
        const dx = cx - ox;
        const dz = cz - oz;
        bucket = {
          distSq: dx * dx + dz * dz,
          centerX: cx,
          centerZ: cz,
          template: entry.template,
          item: entry.item,
          slots: [],
        };
        buckets.set(key, bucket);
      }
      bucket.slots.push(slot);
    }
  }

  // Sort buckets closest to the starting grid / player first for stutter-free nearby streaming
  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.distSq - b.distSq);

  const mountBucket = (b: SectorBucket) => {
    const lod = new THREE.LOD();
    lod.position.set(b.centerX, 0, b.centerZ);

    const nearGroup = new THREE.Group();
    const farEmptyGroup = new THREE.Group(); // Empty group beyond maxDist culls distant sectors automatically

    for (const sub of b.template.subMeshes) {
      const inst = new THREE.InstancedMesh(sub.geometry, sub.material, b.slots.length);
      inst.frustumCulled = true;
      inst.castShadow = allowCastShadow && b.slots.length <= 24;
      inst.receiveShadow = castShadow;

      for (let i = 0; i < b.slots.length; i++) {
        const slot = b.slots[i];
        const yawRad = slot.yaw + (b.item.yawOffsetDeg * Math.PI) / 180;
        const finalScale = Math.max(0.15, (b.item.scale || 1) * slot.scaleMul);
        // Position relative to LOD sector center so bounding sphere & LOD distance checks are tight
        _anchorObj.position.set(slot.x - b.centerX, slot.y, slot.z - b.centerZ);
        _anchorObj.rotation.set(0, yawRad, 0);
        _anchorObj.scale.setScalar(finalScale);
        _anchorObj.updateMatrix();
        _finalMat.multiplyMatrices(_anchorObj.matrix, sub.localMatrix);
        inst.setMatrixAt(i, _finalMat);
      }

      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingBox();
      inst.computeBoundingSphere();
      instancedToDispose.push(inst);
      nearGroup.add(inst);
    }

    lod.addLevel(nearGroup, 0);
    lod.addLevel(farEmptyGroup, maxDist);
    group.add(lod);
  };

  // Mount nearest sectors immediately, then yield per frame for outer sectors so main thread never freezes
  const INITIAL_SYNC_SECTORS = 8;
  const BATCH_PER_FRAME = 6;
  let idx = 0;
  for (; idx < Math.min(INITIAL_SYNC_SECTORS, sortedBuckets.length); idx++) {
    mountBucket(sortedBuckets[idx]);
  }

  if (idx < sortedBuckets.length) {
    const streamRemaining = () => {
      if (disposed || options?.isCancelled?.()) return;
      const end = Math.min(sortedBuckets.length, idx + BATCH_PER_FRAME);
      for (; idx < end; idx++) {
        mountBucket(sortedBuckets[idx]);
      }
      if (idx < sortedBuckets.length) {
        requestAnimationFrame(streamRemaining);
      }
    };
    requestAnimationFrame(streamRemaining);
  }

  return { group, dispose };
}

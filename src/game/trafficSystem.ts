import * as THREE from 'three';
import {
  CarModelSpec,
  DEFAULT_TRAFFIC_COLOR_PALETTE,
  GraphicsQuality,
  TrafficConfig,
  TrafficDensity,
} from './types';
import { TrafficLightNode, TrafficWaypoint } from './openWorld';

export interface ImportedCarTemplate {
  spec: CarModelSpec;
  object: THREE.Object3D;
}

export interface TrafficAgent {
  id: number;
  templateIdx: number;
  instanceIdx: number;
  routeIdx: number;
  wpIdx: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  maxSpeed: number;
  radius: number;
  braking: boolean;
  stuckTimer: number;
  colorHex: string;
}

interface InstancedTemplateBatch {
  parts: THREE.InstancedMesh[];
  paintPartIndices: number[];
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  shadowMesh: THREE.InstancedMesh;
  headlightMesh: THREE.InstancedMesh;
  taillightMesh: THREE.InstancedMesh;
  headlightMat: THREE.MeshBasicMaterial;
  taillightMat: THREE.MeshBasicMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  agents: TrafficAgent[];
}

const _dummy = new THREE.Object3D();
const _lightDummy = new THREE.Object3D();
const _color = new THREE.Color();

const NON_PAINT_NAME_RE =
  /wheel|tire|tyre|rim|brake|caliper|glass|window|windshield|mirror|light|lamp|head|tail|grille|exhaust|interior|seat|dash|steer|chrome|logo|badge|plate|shadow/i;

function isPaintableBodyPart(mesh: THREE.Mesh, mat: THREE.Material): boolean {
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return false;
  // Don't multiply-tint textured liveries/decals so original logos & textures stay intact
  if (std.map) return false;
  if (std.transparent && std.opacity < 0.85) return false;
  const label = `${mesh.name || ''} ${mat.name || ''}`;
  if (NON_PAINT_NAME_RE.test(label)) return false;
  return true;
}

/**
 * Extracts normalized mesh sub-parts from an imported GLB/GLTF/OBJ/STL car template
 * so hundreds of vehicles render via GPU InstancedMesh in minimal draw calls.
 */
function buildInstancedPartsFromTemplate(
  tpl: ImportedCarTemplate,
  count: number,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean
): InstancedTemplateBatch {
  const clone = tpl.object.clone(true);
  clone.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const maxHoriz = Math.max(rawSize.x, rawSize.z, 0.001);
  const baseNormalizeScale = (4.55 / maxHoriz) * Math.max(0.25, Math.min(3.5, tpl.spec.scale || 1));

  const pivot = new THREE.Group();
  const wrapper = new THREE.Group();
  wrapper.add(clone);
  clone.scale.setScalar(baseNormalizeScale);
  wrapper.rotation.y = ((tpl.spec.yawOffsetDeg || 0) * Math.PI) / 180;
  pivot.add(wrapper);
  pivot.updateMatrixWorld(true);

  const placedBox = new THREE.Box3().setFromObject(wrapper);
  const placedCenter = placedBox.getCenter(new THREE.Vector3());
  wrapper.position.set(-placedCenter.x, -placedBox.min.y, -placedCenter.z);
  pivot.updateMatrixWorld(true);

  const parts: THREE.InstancedMesh[] = [];
  const paintPartIndices: number[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const maxParts = isSoftwareGl ? 10 : 24;

  pivot.traverse((obj) => {
    if (parts.length >= maxParts) return;
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry) return;

    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geometries.push(geo);

    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let mat: THREE.Material;
    if (srcMat) {
      mat = srcMat.clone();
      const std = mat as THREE.MeshStandardMaterial;
      if ('envMapIntensity' in std) std.envMapIntensity = 1.25;
      if (std instanceof THREE.MeshPhysicalMaterial) {
        std.clearcoat = Math.max(std.clearcoat, 0.85);
        std.clearcoatRoughness = Math.min(std.clearcoatRoughness, 0.14);
      }
    } else {
      mat = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.65, roughness: 0.24 });
    }
    materials.push(mat);

    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    inst.count = count;
    inst.frustumCulled = false;
    inst.receiveShadow = false;
    inst.castShadow = false;
    if (isPaintableBodyPart(mesh, mat)) {
      // Base white enables clean per-instance color tinting without darkening
      (mat as THREE.MeshStandardMaterial).color.setHex(0xffffff);
      paintPartIndices.push(parts.length);
    }
    parts.push(inst);
  });

  if (parts.length === 0) {
    const fallbackGeo = new THREE.BoxGeometry(1.9, 1.2, 4.3);
    fallbackGeo.translate(0, 0.65, 0);
    const fallbackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.62, roughness: 0.26 });
    geometries.push(fallbackGeo);
    materials.push(fallbackMat);
    const inst = new THREE.InstancedMesh(fallbackGeo, fallbackMat, Math.max(1, count));
    inst.count = count;
    inst.frustumCulled = false;
    paintPartIndices.push(0);
    parts.push(inst);
  }

  // Instanced ground contact shadow planes
  const shadowGeo = new THREE.PlaneGeometry(2.7, 5.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
  });
  const shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, Math.max(1, count));
  shadowMesh.count = count;
  shadowMesh.frustumCulled = false;
  geometries.push(shadowGeo);

  // Instanced HDR emissive headlights & taillights
  const hlGeo = new THREE.BoxGeometry(1.45, 0.12, 0.1);
  hlGeo.translate(0, 0.68, 2.22);
  const headlightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.0, 0.96, 0.85).multiplyScalar(1.2),
    toneMapped: false,
  });
  const headlightMesh = new THREE.InstancedMesh(hlGeo, headlightMat, Math.max(1, count));
  headlightMesh.count = count;
  headlightMesh.frustumCulled = false;
  geometries.push(hlGeo);

  const tlGeo = new THREE.BoxGeometry(1.48, 0.1, 0.08);
  tlGeo.translate(0, 0.7, -2.22);
  const taillightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.0, 0.12, 0.1).multiplyScalar(1.4),
    toneMapped: false,
  });
  const taillightMesh = new THREE.InstancedMesh(tlGeo, taillightMat, Math.max(1, count));
  taillightMesh.count = count;
  taillightMesh.frustumCulled = false;
  geometries.push(tlGeo);

  return {
    parts,
    paintPartIndices,
    geometries,
    materials,
    shadowMesh,
    headlightMesh,
    taillightMesh,
    headlightMat,
    taillightMat,
    shadowMat,
    agents: [],
  };
}

export class TrafficSystem {
  public group = new THREE.Group();
  public agents: TrafficAgent[] = [];
  private batches: InstancedTemplateBatch[] = [];
  private routes: TrafficWaypoint[][] = [];
  private lights: TrafficLightNode[] = [];
  private speedMultiplier = 1.0;
  private configuredDespawnDist = 460;
  private lastNightAmount = -1;

  public populate(
    routes: TrafficWaypoint[][],
    lights: TrafficLightNode[],
    density: TrafficDensity,
    importedTemplates: ImportedCarTemplate[],
    contactShadowTex: THREE.Texture,
    isSoftwareGl: boolean,
    quality: GraphicsQuality = 'high',
    trafficConfig?: TrafficConfig | null
  ): void {
    this.clear();
    this.routes = routes;
    this.lights = lights;

    const cfgEnabled = trafficConfig ? trafficConfig.enabled : true;
    const effectiveDensity = trafficConfig?.density && trafficConfig.density === 'off' ? 'off' : density;
    this.speedMultiplier = Math.max(0.3, Math.min(2.0, trafficConfig?.speedMultiplier ?? 1.0));
    this.configuredDespawnDist = Math.max(120, Math.min(1200, trafficConfig?.despawnDistance ?? 460));

    if (!cfgEnabled || effectiveDensity === 'off' || routes.length === 0) return;

    // Filter to Admin-selected traffic vehicles if specified (empty list = all imported cars)
    const allowedIds =
      trafficConfig && Array.isArray(trafficConfig.enabledCarIds) && trafficConfig.enabledCarIds.length > 0
        ? new Set(trafficConfig.enabledCarIds)
        : null;
    const activeTemplates = allowedIds
      ? importedTemplates.filter((t) => allowedIds.has(t.spec.id))
      : importedTemplates;
    if (activeTemplates.length === 0) return;

    const qualityMult =
      quality === 'low' ? 0.5 : quality === 'medium' ? 0.85 : quality === 'high' ? 1.15 : 1.5;
    const baseByDensity =
      trafficConfig && trafficConfig.vehicleCount > 0
        ? trafficConfig.vehicleCount
        : effectiveDensity === 'low'
          ? 28
          : effectiveDensity === 'medium'
            ? 64
            : 128;
    const totalCount = Math.min(280, Math.max(4, Math.round(baseByDensity * qualityMult)));

    const tplCount = activeTemplates.length;
    const perTplCounts = new Array<number>(tplCount).fill(0);
    for (let i = 0; i < totalCount; i++) {
      perTplCounts[i % tplCount]++;
    }

    for (let t = 0; t < tplCount; t++) {
      if (perTplCounts[t] === 0) continue;
      const batch = buildInstancedPartsFromTemplate(
        activeTemplates[t],
        perTplCounts[t],
        contactShadowTex,
        isSoftwareGl
      );
      this.batches.push(batch);
      for (const p of batch.parts) this.group.add(p);
      this.group.add(batch.shadowMesh, batch.headlightMesh, batch.taillightMesh);
    }

    const palette =
      trafficConfig && Array.isArray(trafficConfig.colorPalette) && trafficConfig.colorPalette.length > 0
        ? trafficConfig.colorPalette
        : DEFAULT_TRAFFIC_COLOR_PALETTE;
    const multiColor = trafficConfig ? trafficConfig.allowMultiColorSameModel !== false : true;

    for (let i = 0; i < totalCount; i++) {
      const routeIdx = i % routes.length;
      const route = routes[routeIdx];
      const slotOnRoute = Math.floor(i / routes.length);
      const totalOnRoute = Math.max(1, Math.ceil(totalCount / routes.length));
      const rawFrac = (slotOnRoute / totalOnRoute) * route.length;
      const wpIdx = Math.floor(rawFrac) % route.length;
      const nextIdx = (wpIdx + 1) % route.length;
      const segFrac = rawFrac - Math.floor(rawFrac);
      const a = route[wpIdx];
      const b = route[nextIdx];
      const x = a.x + (b.x - a.x) * segFrac;
      const z = a.z + (b.z - a.z) * segFrac;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);

      const batchIdx = i % this.batches.length;
      const batch = this.batches[batchIdx];
      const instanceIdx = batch.agents.length;

      // Support multiple colors of the exact same model (white, black, red, blue, silver, etc.)
      const colorHex = multiColor
        ? palette[(i + batchIdx * 3) % palette.length]
        : palette[batchIdx % palette.length];

      const speedVar = 0.78 + ((i * 17) % 10) * 0.035;
      const agent: TrafficAgent = {
        id: i,
        templateIdx: batchIdx,
        instanceIdx,
        routeIdx,
        wpIdx: nextIdx,
        x,
        z,
        yaw,
        speed: a.speedLimitMs * (0.45 + (i % 5) * 0.1) * this.speedMultiplier,
        maxSpeed: a.speedLimitMs * speedVar * this.speedMultiplier,
        radius: 1.9,
        braking: false,
        stuckTimer: 0,
        colorHex,
      };
      batch.agents.push(agent);
      this.agents.push(agent);

      // Apply paint color only to non-textured body panels so tires/glass/logos remain authentic
      _color.set(colorHex);
      for (const partIdx of batch.paintPartIndices) {
        batch.parts[partIdx].setColorAt(instanceIdx, _color);
      }
    }

    for (const batch of this.batches) {
      for (const partIdx of batch.paintPartIndices) {
        const ic = batch.parts[partIdx].instanceColor;
        if (ic) ic.needsUpdate = true;
      }
    }

    this.syncInstanceMatrices(0.0);
  }

  private syncInstanceMatrices(
    nightAmount: number,
    anchorX?: number,
    anchorZ?: number,
    maxDrawDist?: number
  ): void {
    const updateColors = Math.abs(nightAmount - this.lastNightAmount) > 0.01;
    if (updateColors) this.lastNightAmount = nightAmount;
    const hlBright = 0.4 + nightAmount * 2.8;
    const effDrawDist =
      maxDrawDist !== undefined && maxDrawDist > 0
        ? Math.min(maxDrawDist, this.configuredDespawnDist)
        : this.configuredDespawnDist;
    const useDistCull = anchorX !== undefined && anchorZ !== undefined && effDrawDist > 0;
    const maxDistSq = useDistCull ? effDrawDist * effDrawDist : Infinity;

    for (const batch of this.batches) {
      if (updateColors) {
        batch.headlightMat.color.setRGB(hlBright, hlBright * 0.94, hlBright * 0.8);
        batch.taillightMat.color.setRGB(0.85 + nightAmount * 1.9, 0.08, 0.08);
        batch.headlightMesh.visible = nightAmount > 0.12;
      }

      let writeIdx = 0;
      const showHeadlights = batch.headlightMesh.visible;
      for (let i = 0; i < batch.agents.length; i++) {
        const a = batch.agents[i];
        if (useDistCull) {
          const dx = a.x - anchorX!;
          const dz = a.z - anchorZ!;
          if (dx * dx + dz * dz > maxDistSq) continue;
        }
        _dummy.position.set(a.x, 0.04, a.z);
        _dummy.rotation.set(0, a.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        const m = _dummy.matrix;
        for (let pIdx = 0; pIdx < batch.parts.length; pIdx++) {
          batch.parts[pIdx].setMatrixAt(writeIdx, m);
        }
        if (showHeadlights) batch.headlightMesh.setMatrixAt(writeIdx, m);
        batch.taillightMesh.setMatrixAt(writeIdx, m);

        // Reuse matrix with slight Y lift for contact shadow plane
        _lightDummy.matrix.copy(m);
        _lightDummy.matrix.elements[13] = 0.055;
        batch.shadowMesh.setMatrixAt(writeIdx, _lightDummy.matrix);
        writeIdx++;
      }

      for (let pIdx = 0; pIdx < batch.parts.length; pIdx++) {
        const p = batch.parts[pIdx];
        p.count = writeIdx;
        p.visible = writeIdx > 0;
        if (writeIdx > 0) p.instanceMatrix.needsUpdate = true;
      }
      batch.shadowMesh.count = writeIdx;
      batch.shadowMesh.visible = writeIdx > 0;
      if (writeIdx > 0) batch.shadowMesh.instanceMatrix.needsUpdate = true;

      batch.headlightMesh.count = writeIdx;
      if (showHeadlights && writeIdx > 0) batch.headlightMesh.instanceMatrix.needsUpdate = true;

      batch.taillightMesh.count = writeIdx;
      batch.taillightMesh.visible = writeIdx > 0;
      if (writeIdx > 0) batch.taillightMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public update(
    dt: number,
    nightAmount: number,
    anchorX?: number,
    anchorZ?: number,
    maxDrawDist?: number
  ): void {
    if (this.agents.length === 0) return;
    const clampedDt = Math.min(0.05, dt);
    const n = this.agents.length;

    for (let i = 0; i < n; i++) {
      const a = this.agents[i];
      const route = this.routes[a.routeIdx];
      if (!route || route.length < 2) continue;
      const target = route[a.wpIdx];
      const dx = target.x - a.x;
      const dz = target.z - a.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < 110) {
        a.wpIdx = (a.wpIdx + 1) % route.length;
      }

      const desiredYaw = Math.atan2(dx, dz);
      let dYaw = desiredYaw - a.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      a.yaw += dYaw * Math.min(1, clampedDt * 5.2);

      // Slow smoothly for sharp turns / corners
      const turnFactor = Math.max(0.38, 1 - Math.abs(dYaw) * 0.45);
      let targetSpd = a.maxSpeed * turnFactor;

      const fx = Math.sin(a.yaw);
      const fz = Math.cos(a.yaw);
      let shouldBrake = false;
      let stoppedAtLight = false;

      // Traffic signal awareness (red = stop, yellow = yield/slow)
      for (let s = 0; s < this.lights.length; s++) {
        const sig = this.lights[s];
        if (sig.state === 'green') continue;
        const sx = sig.x - a.x;
        const sz = sig.z - a.z;
        const distSigSq = sx * sx + sz * sz;
        if (distSigSq < 784 && distSigSq > 64) {
          if (sx * fx + sz * fz > 0) {
            if (sig.state === 'red') {
              shouldBrake = true;
              stoppedAtLight = true;
              break;
            }
            targetSpd = Math.min(targetSpd, 4.5);
          }
        }
      }

      // Safe following distance against vehicles ahead on the same route
      if (!shouldBrake) {
        const stride = this.routes.length;
        for (let step = 1; step <= 4; step++) {
          const j = (i + step * stride) % n;
          if (j === i) continue;
          const o = this.agents[j];
          if (o.routeIdx !== a.routeIdx) continue;
          const ox = o.x - a.x;
          const oz = o.z - a.z;
          const dSq = ox * ox + oz * oz;
          if (dSq < 256 && dSq > 0.01) {
            const invD = 1 / Math.sqrt(dSq);
            if ((ox * fx + oz * fz) * invD > 0.72) {
              if (dSq < 110) {
                shouldBrake = true;
              } else {
                targetSpd = Math.min(targetSpd, Math.max(0, o.speed * 0.85));
              }
              break;
            }
          }
        }
      }

      // Anti-stuck recovery (only when NOT stopped at a red light)
      if (!stoppedAtLight && a.speed < 0.8) {
        a.stuckTimer += clampedDt;
        if (a.stuckTimer > 4.5) {
          shouldBrake = false;
          targetSpd = Math.max(5.0, a.maxSpeed * 0.55);
          a.stuckTimer = 0;
        }
      } else {
        a.stuckTimer = 0;
      }

      a.braking = shouldBrake;
      const goalSpd = shouldBrake ? 0 : targetSpd;
      a.speed += (goalSpd - a.speed) * Math.min(1, clampedDt * (shouldBrake ? 4.8 : 2.1));
      a.x += fx * a.speed * clampedDt;
      a.z += fz * a.speed * clampedDt;
    }

    this.syncInstanceMatrices(nightAmount, anchorX, anchorZ, maxDrawDist);
  }

  public clear(): void {
    for (const batch of this.batches) {
      for (const p of batch.parts) this.group.remove(p);
      this.group.remove(batch.shadowMesh, batch.headlightMesh, batch.taillightMesh);
      batch.geometries.forEach((g) => g.dispose());
      batch.materials.forEach((m) => m.dispose());
      batch.headlightMat.dispose();
      batch.taillightMat.dispose();
      batch.shadowMat.dispose();
    }
    this.batches = [];
    this.agents = [];
    this.lastNightAmount = -1;
  }

  public dispose(): void {
    this.clear();
  }
}

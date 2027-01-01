import * as THREE from 'three';
import { CarModelSpec, GraphicsQuality, TrafficDensity } from './types';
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
}

interface InstancedTemplateBatch {
  parts: THREE.InstancedMesh[];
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
const _tintPalette = [
  0xd4af37, 0xe11d2a, 0x2563eb, 0xf4f4f5, 0x18181b, 0x16a34a, 0xf97316, 0x64748b, 0x9333ea, 0x06b6d4,
];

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
      // Enable clearcoat on metallic-looking paint materials for authentic traffic reflections
      if (std instanceof THREE.MeshPhysicalMaterial) {
        std.clearcoat = Math.max(std.clearcoat, 0.85);
        std.clearcoatRoughness = Math.min(std.clearcoatRoughness, 0.14);
      }
    } else {
      mat = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.65, roughness: 0.25 });
    }
    materials.push(mat);

    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    inst.count = count;
    inst.frustumCulled = false;
    inst.receiveShadow = false;
    inst.castShadow = false;
    parts.push(inst);
  });

  // Fallback geometry only if a malformed GLB had zero meshes
  if (parts.length === 0) {
    const fallbackGeo = new THREE.BoxGeometry(1.9, 1.2, 4.3);
    fallbackGeo.translate(0, 0.65, 0);
    const fallbackMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.3 });
    geometries.push(fallbackGeo);
    materials.push(fallbackMat);
    const inst = new THREE.InstancedMesh(fallbackGeo, fallbackMat, Math.max(1, count));
    inst.count = count;
    inst.frustumCulled = false;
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

  // Instanced HDR emissive headlights & taillights (triggers selective bloom cleanly!)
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

  public populate(
    routes: TrafficWaypoint[][],
    lights: TrafficLightNode[],
    density: TrafficDensity,
    importedTemplates: ImportedCarTemplate[],
    contactShadowTex: THREE.Texture,
    isSoftwareGl: boolean,
    quality: GraphicsQuality = 'high'
  ): void {
    this.clear();
    this.routes = routes;
    this.lights = lights;
    // Strictly spawn ONLY user-imported GLB car models in Open World traffic
    if (density === 'off' || routes.length === 0 || importedTemplates.length === 0) return;

    // GPU Instancing allows far richer traffic density smoothly on Android & desktop
    const baseByDensity = density === 'low' ? 32 : density === 'medium' ? 84 : 168;
    const qualityMult =
      quality === 'low' ? 0.5 : quality === 'medium' ? 0.85 : quality === 'high' ? 1.2 : 1.75;
    const totalCount = Math.min(320, Math.max(8, Math.round(baseByDensity * qualityMult)));

    const tplCount = importedTemplates.length;
    const perTplCounts = new Array<number>(tplCount).fill(0);
    for (let i = 0; i < totalCount; i++) {
      perTplCounts[i % tplCount]++;
    }

    // Build one InstancedMesh batch per imported GLB car template
    for (let t = 0; t < tplCount; t++) {
      if (perTplCounts[t] === 0) continue;
      const batch = buildInstancedPartsFromTemplate(
        importedTemplates[t],
        perTplCounts[t],
        contactShadowTex,
        isSoftwareGl
      );
      this.batches.push(batch);
      for (const p of batch.parts) this.group.add(p);
      this.group.add(batch.shadowMesh, batch.headlightMesh, batch.taillightMesh);
    }

    // Distribute vehicles across routes & lanes with subtle tint variety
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

      const speedVar = 0.72 + ((i * 17) % 12) * 0.032;
      const agent: TrafficAgent = {
        id: i,
        templateIdx: batchIdx,
        instanceIdx,
        routeIdx,
        wpIdx: nextIdx,
        x,
        z,
        yaw,
        speed: a.speedLimitMs * (0.5 + (i % 5) * 0.1),
        maxSpeed: a.speedLimitMs * speedVar,
        radius: 1.9,
        braking: false,
      };
      batch.agents.push(agent);
      this.agents.push(agent);

      // Subtle per-instance color tint on first primary part for vibrant traffic variety
      _color.setHex(_tintPalette[i % _tintPalette.length]);
      if (batch.parts.length > 0 && batch.parts[0].material instanceof THREE.MeshStandardMaterial) {
        if (!batch.parts[0].material.map) {
          batch.parts[0].setColorAt(instanceIdx, _color);
        }
      }
    }

    for (const batch of this.batches) {
      for (const part of batch.parts) {
        if (part.instanceColor) part.instanceColor.needsUpdate = true;
      }
    }

    this.syncInstanceMatrices(0.0);
  }

  private syncInstanceMatrices(nightAmount: number): void {
    const hlBright = 0.4 + nightAmount * 2.8;
    for (const batch of this.batches) {
      batch.headlightMat.color.setRGB(hlBright, hlBright * 0.94, hlBright * 0.8);
      batch.taillightMat.color.setRGB(0.85 + nightAmount * 1.9, 0.08, 0.08);
      batch.headlightMesh.visible = nightAmount > 0.12;

      for (let i = 0; i < batch.agents.length; i++) {
        const a = batch.agents[i];
        _dummy.position.set(a.x, 0.04, a.z);
        _dummy.rotation.set(0, a.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        for (const p of batch.parts) {
          p.setMatrixAt(i, _dummy.matrix);
        }

        _lightDummy.position.set(a.x, 0.055, a.z);
        _lightDummy.rotation.set(0, a.yaw, 0);
        _lightDummy.scale.set(1, 1, 1);
        _lightDummy.updateMatrix();
        batch.shadowMesh.setMatrixAt(i, _lightDummy.matrix);
        batch.headlightMesh.setMatrixAt(i, _dummy.matrix);
        batch.taillightMesh.setMatrixAt(i, _dummy.matrix);
      }
      for (const p of batch.parts) p.instanceMatrix.needsUpdate = true;
      batch.shadowMesh.instanceMatrix.needsUpdate = true;
      batch.headlightMesh.instanceMatrix.needsUpdate = true;
      batch.taillightMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public update(dt: number, nightAmount: number): void {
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

      if (distSq < 100) {
        a.wpIdx = (a.wpIdx + 1) % route.length;
      }

      const desiredYaw = Math.atan2(dx, dz);
      let dYaw = desiredYaw - a.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      a.yaw += dYaw * Math.min(1, clampedDt * 5);

      const fx = Math.sin(a.yaw);
      const fz = Math.cos(a.yaw);
      let shouldBrake = false;

      // Red light awareness near central intersections
      for (let s = 0; s < this.lights.length; s++) {
        const sig = this.lights[s];
        if (sig.state === 'red') {
          const sx = sig.x - a.x;
          const sz = sig.z - a.z;
          const distSigSq = sx * sx + sz * sz;
          if (distSigSq < 676 && distSigSq > 64) {
            if (sx * fx + sz * fz > 0) {
              shouldBrake = true;
              break;
            }
          }
        }
      }

      // Fast following check against same-route neighbor ahead (O(N) scalable for hundreds of vehicles!)
      if (!shouldBrake) {
        const stride = this.routes.length;
        for (let step = 1; step <= 3; step++) {
          const j = (i + step * stride) % n;
          if (j === i) continue;
          const o = this.agents[j];
          if (o.routeIdx !== a.routeIdx) continue;
          const ox = o.x - a.x;
          const oz = o.z - a.z;
          const dSq = ox * ox + oz * oz;
          if (dSq < 196 && dSq > 0.01) {
            const invD = 1 / Math.sqrt(dSq);
            if ((ox * fx + oz * fz) * invD > 0.72) {
              shouldBrake = true;
              break;
            }
          }
        }
      }

      a.braking = shouldBrake;
      const targetSpd = shouldBrake ? 0 : a.maxSpeed;
      a.speed += (targetSpd - a.speed) * Math.min(1, clampedDt * (shouldBrake ? 4.5 : 1.8));
      a.x += fx * a.speed * clampedDt;
      a.z += fz * a.speed * clampedDt;
    }

    this.syncInstanceMatrices(nightAmount);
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
  }

  public dispose(): void {
    this.clear();
  }
}

import * as THREE from 'three';
import { WorldColliderAabb } from './physics';
import { ProceduralTextureSet } from './textures';
import {
  createInstancedStreetlightCones,
  InstancedStreetlightBeams,
} from './volumetricLighting';
import {
  buildInstancedForest,
  createAnimatedWaterSurface,
  createDistantMountainRing,
  TreePlacement,
} from './worldEnvironment';
import { PropAnchorMap } from './worldProps';
import {
  attachWetRoadShader,
  createWetRoadUniforms,
  WetRoadUniforms,
} from './wetRoadShader';
import {
  FlexibleImpactEvent,
  makeBoxCollider,
  makeCircleCollider,
  SpatialCollisionGrid,
  WorldCollider,
} from './collisionSystem';

export interface TrafficLightNode {
  x: number;
  z: number;
  axis: 'x' | 'z';
  redMesh: THREE.Mesh;
  yellowMesh: THREE.Mesh;
  greenMesh: THREE.Mesh;
  state: 'green' | 'yellow' | 'red';
}

export interface ServiceZone {
  id: string;
  kind: 'petrol' | 'service' | 'showroom';
  label: string;
  x: number;
  z: number;
  radius: number;
}

export interface ParkingBay {
  id: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  marker: THREE.Mesh;
}

export interface TrafficWaypoint {
  x: number;
  z: number;
  speedLimitMs: number;
}

export interface OpenWorldBuild {
  group: THREE.Group;
  colliders: WorldColliderAabb[];
  worldColliders: WorldCollider[];
  collisionGrid: SpatialCollisionGrid;
  triggerFlexibleHit: (ev: FlexibleImpactEvent) => void;
  trafficRoutes: TrafficWaypoint[][];
  trafficLights: TrafficLightNode[];
  serviceZones: ServiceZone[];
  parkingBays: ParkingBay[];
  propAnchors: PropAnchorMap;
  spawnPose: { x: number; y: number; z: number; yaw: number };
  highwayStart: { x: number; y: number; z: number; yaw: number };
  roadUniforms: WetRoadUniforms;
  update: (
    dt: number,
    nightAmount: number,
    rainAmount: number,
    activeParkingIdx: number,
    fogOrDust?: number,
    time?: number,
    volumetricEnabled?: boolean,
    env?: {
      sunDir: THREE.Vector3;
      sunColor: THREE.Color;
      skyColor: THREE.Color;
      fogColor: THREE.Color;
      fogDensity: number;
      windSpeed: number;
    }
  ) => void;
  dispose: () => void;
}

export function buildOpenWorld(
  isSoftwareGl: boolean,
  textures?: ProceduralTextureSet | null
): OpenWorldBuild {
  const group = new THREE.Group();
  const colliders: WorldColliderAabb[] = [];
  const worldColliders: WorldCollider[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let wColId = 0;
  const pushBoxCol = (opts: Omit<Parameters<typeof makeBoxCollider>[0], 'id'>) => {
    worldColliders.push(makeBoxCollider({ id: `ow-box-${wColId++}`, ...opts }));
  };
  const pushCircleCol = (opts: Omit<Parameters<typeof makeCircleCollider>[0], 'id'>) => {
    worldColliders.push(makeCircleCollider({ id: `ow-cir-${wColId++}`, ...opts }));
  };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // PBR Materials utilizing procedural albedo, normal, roughness, metalness, AO & emissive maps
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: textures ? 0xffffff : 0x3b5236,
      map: textures?.terrainMap || null,
      normalMap: textures?.terrainNormalMap || null,
      roughnessMap: textures?.terrainRoughnessMap || null,
      aoMap: textures?.terrainAoMap || null,
      aoMapIntensity: 0.7,
      roughness: 0.96,
      metalness: 0.0,
    })
  );

  // Wet-road-ready PBR Physical material with dynamic clearcoat reflection
  const roadMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures?.asphaltMap || null,
      normalMap: textures?.asphaltNormalMap || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures?.asphaltRoughness || null,
      aoMap: textures?.asphaltAoMap || null,
      aoMapIntensity: 0.85,
      roughness: 0.82,
      metalness: 0.08,
      clearcoat: 0.05,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.0,
    })
  );
  const roadUniforms = createWetRoadUniforms();
  attachWetRoadShader(roadMat, roadUniforms);

  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.88,
      metalness: 0.06,
      normalMap: textures?.asphaltNormalMap || null,
      normalScale: new THREE.Vector2(0.25, 0.25),
    })
  );
  const lineWhiteMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe5e7eb }));
  const lineYellowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));

  const waterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x163d61,
      roughness: 0.07,
      metalness: 0.32,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.9,
    })
  );

  // Mirror-like rain puddles that catch sky, streetlights & sunset reflections
  const puddleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1f3347,
      roughness: 0.025,
      metalness: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );

  // HDR emissive bulb material for controlled bloom
  const lampBulbsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff7dc,
      emissive: 0xffd98a,
      emissiveIntensity: 0.3,
      roughness: 0.15,
      toneMapped: false,
    })
  );

  const neonTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff7dc,
      emissive: 0xd4af37,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      toneMapped: false,
    })
  );

  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x27272a,
      metalness: 0.82,
      roughness: 0.28,
    })
  );
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x57534e,
      roughness: 0.94,
      normalMap: textures?.terrainNormalMap || null,
    })
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.9,
      metalness: 0.05,
      normalMap: textures?.asphaltNormalMap || null,
      normalScale: new THREE.Vector2(0.35, 0.35),
    })
  );
  const awningMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.65,
      metalness: 0.1,
    })
  );
  const glassShelterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.55,
      envMapIntensity: 1.6,
    })
  );
  const catEyeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 1.05, 0.25),
      toneMapped: false,
    })
  );

  // Architectural PBR curtain-wall material for instanced skyscrapers
  const skyscraperMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures?.buildingMap || null,
      normalMap: textures?.buildingNormalMap || null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: textures?.buildingRoughnessMap || null,
      metalnessMap: textures?.buildingMetalnessMap || null,
      aoMap: textures?.buildingAoMap || null,
      aoMapIntensity: 0.9,
      emissive: new THREE.Color(0xffdfa8),
      emissiveMap: textures?.buildingEmissiveMap || null,
      emissiveIntensity: 0.12,
      roughness: 0.92,
      metalness: 0.85,
      clearcoat: 0.4,
      envMapIntensity: 1.55,
    })
  );

  const _dummy = new THREE.Object3D();
  const _col = new THREE.Color();

  // 1. Base terrain (1600m x 1600m)
  const ground = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1600, 1600)), grassMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  group.add(ground);

  // Animated flowing river channel under East bridges (real ripples, sun glint, sky Fresnel & shore foam)
  const river = createAnimatedWaterSurface(92, 1550, 1.25, 0x1d6c7d, 0x0b2d4d);
  river.mesh.position.set(295, -0.02, 0);
  group.add(river.mesh);

  // Distant multi-ridge mountain horizon ring framing the whole Open World valley
  const mountainRing = createDistantMountainRing(740, 1080, 165, 'forest', textures);
  group.add(mountainRing.mesh);

  // 2. Interconnected Road Network + single-batch Instanced road dashes
  const dashMatrices: THREE.Matrix4[] = [];
  const addRoad = (
    x: number,
    z: number,
    width: number,
    length: number,
    horizontal = false,
    dashed = true
  ) => {
    const w = horizontal ? length : width;
    const l = horizontal ? width : length;
    const mesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, l)), roadMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, z);
    mesh.receiveShadow = true;
    group.add(mesh);

    if (dashed) {
      const dashCount = Math.floor(length / 18);
      for (let i = 0; i < dashCount; i++) {
        const offset = -length / 2 + 9 + i * 18;
        _dummy.position.set(horizontal ? x + offset : x, 0.04, horizontal ? z : z + offset);
        _dummy.rotation.set(-Math.PI / 2, 0, horizontal ? Math.PI / 2 : 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        dashMatrices.push(_dummy.matrix.clone());
      }
    }
  };

  for (const pos of [-120, 0, 120]) {
    addRoad(pos, 0, 20, 860, false, true);
    addRoad(0, pos, 20, 860, true, true);
  }
  addRoad(-420, 0, 26, 866, false, true);
  addRoad(420, 0, 26, 866, false, true);
  addRoad(0, -420, 26, 866, true, true);
  addRoad(0, 420, 26, 866, true, true);

  // Merge all dashes across all roads into ONE GPU InstancedMesh
  const dashGeo = trackGeo(new THREE.PlaneGeometry(0.35, 7));
  const dashesInst = new THREE.InstancedMesh(dashGeo, lineWhiteMat, dashMatrices.length);
  dashMatrices.forEach((m, i) => dashesInst.setMatrixAt(i, m));
  dashesInst.computeBoundingSphere();
  group.add(dashesInst);

  // 3. Instanced Highway Bridge decks & side guardrails over river at X=295
  const bridgeZPositions = [-420, -120, 0, 120, 420];
  const bridgeRailMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.78, roughness: 0.28 })
  );
  const bDeckGeo = trackGeo(new THREE.BoxGeometry(102, 0.6, 1));
  const bRailGeo = trackGeo(new THREE.BoxGeometry(96, 1.35, 0.7));
  const bDecks = new THREE.InstancedMesh(bDeckGeo, sidewalkMat, bridgeZPositions.length);
  const bRails = new THREE.InstancedMesh(bRailGeo, bridgeRailMat, bridgeZPositions.length * 2);
  let rIdx = 0;
  bridgeZPositions.forEach((bz, bi) => {
    const rw = Math.abs(bz) === 420 ? 13.5 : 10.5;
    _dummy.position.set(295, -0.22, bz);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, rw * 2 + 3);
    _dummy.updateMatrix();
    bDecks.setMatrixAt(bi, _dummy.matrix);

    for (const side of [-1, 1]) {
      _dummy.position.set(295, 0.68, bz + side * (rw + 0.9));
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      bRails.setMatrixAt(rIdx++, _dummy.matrix);
      colliders.push({
        minX: 247,
        maxX: 343,
        minZ: bz + side * (rw + 0.9) - 0.5,
        maxZ: bz + side * (rw + 0.9) + 0.5,
        kind: 'barrier',
      });
      pushBoxCol({
        minX: 247,
        maxX: 343,
        minZ: bz + side * (rw + 0.9) - 0.55,
        maxZ: bz + side * (rw + 0.9) + 0.55,
        minY: -0.5,
        maxY: 2.2,
        category: 'barrier',
        label: 'Bridge Guardrail',
        blocksCamera: false,
      });
    }
  });
  bDecks.computeBoundingSphere();
  bRails.computeBoundingSphere();
  group.add(bDecks, bRails);

  // Concrete bridge piers plunging into the animated river + riverbank boulder clusters
  const pierGeo = trackGeo(new THREE.BoxGeometry(3.2, 8.0, 20));
  const pierInst = new THREE.InstancedMesh(pierGeo, concreteMat, bridgeZPositions.length * 2);
  let pierIdx = 0;
  bridgeZPositions.forEach((bz) => {
    const zScale = Math.abs(bz) === 420 ? 1.25 : 0.95;
    for (const px of [272, 318]) {
      _dummy.position.set(px, -3.8, bz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, zScale);
      _dummy.updateMatrix();
      pierInst.setMatrixAt(pierIdx++, _dummy.matrix);
      pushBoxCol({
        minX: px - 1.6,
        maxX: px + 1.6,
        minZ: bz - 10 * zScale,
        maxZ: bz + 10 * zScale,
        minY: -7.8,
        maxY: -0.1,
        category: 'bridge',
        label: 'Bridge Pier',
        blocksCamera: false,
      });
    }
  });
  pierInst.computeBoundingSphere();
  group.add(pierInst);

  // Riverbank natural rock boulders (instanced + solid sphere colliders)
  const bankRocks = new THREE.InstancedMesh(
    trackGeo(new THREE.DodecahedronGeometry(1, 1)),
    rockMat,
    64
  );
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = 295 + side * (45 + (i % 7) * 2.1);
    const rz = -560 + i * 17.8;
    const rs = 1.4 + (i % 5) * 0.65;
    _dummy.position.set(rx, rs * 0.25 - 0.15, rz);
    _dummy.rotation.set(i * 0.4, i * 1.1, 0);
    _dummy.scale.set(rs * 1.35, rs * 0.68, rs * 1.15);
    _dummy.updateMatrix();
    bankRocks.setMatrixAt(i, _dummy.matrix);
    pushCircleCol({
      cx: rx,
      cz: rz,
      radius: rs * 1.05,
      minY: -1,
      maxY: rs * 1.4,
      category: 'rock',
      shape: 'sphere',
      label: 'Riverbank Boulder',
      collisionType: 'solid',
    });
  }
  bankRocks.computeBoundingSphere();
  group.add(bankRocks);

  // 4. Instanced wet road puddles
  const puddleGeo = trackGeo(new THREE.CircleGeometry(5.2, 18));
  const puddleCoords: Array<[number, number]> = [
    [0, 50],
    [0, -55],
    [-120, 60],
    [120, -40],
    [-60, 0],
    [60, 120],
    [-420, 180],
    [420, -160],
    [120, -420],
    [0, 210],
    [0, -210],
    [220, 0],
    [-220, 120],
  ];
  const puddleInst = new THREE.InstancedMesh(puddleGeo, puddleMat, puddleCoords.length);
  puddleCoords.forEach(([px, pz], i) => {
    const sc = 0.8 + (i % 4) * 0.25;
    _dummy.position.set(px, 0.048, pz);
    _dummy.rotation.set(-Math.PI / 2, 0, i * 0.7);
    _dummy.scale.set(sc, sc * 1.35, 1);
    _dummy.updateMatrix();
    puddleInst.setMatrixAt(i, _dummy.matrix);
  });
  puddleInst.computeBoundingSphere();
  group.add(puddleInst);

  // 5. GPU-Instanced Skyscrapers (City blocks + Skyline backdrop ring!)
  const buildingBlocks: Array<{ x: number; z: number; w: number; d: number; h: number; glass?: boolean }> = [
    { x: -60, z: -60, w: 48, d: 48, h: 64, glass: true },
    { x: 60, z: -60, w: 44, d: 44, h: 88, glass: true },
    { x: -60, z: 60, w: 46, d: 46, h: 42 },
    { x: 60, z: 60, w: 42, d: 42, h: 56, glass: true },
    { x: -185, z: -60, w: 44, d: 48, h: 36 },
    { x: -185, z: 60, w: 42, d: 42, h: 48, glass: true },
    { x: -60, z: -185, w: 46, d: 40, h: 54, glass: true },
    { x: 60, z: -185, w: 44, d: 40, h: 32 },
    { x: -60, z: 185, w: 46, d: 42, h: 28 },
    { x: 60, z: 185, w: 48, d: 42, h: 62, glass: true },
    { x: 185, z: -60, w: 40, d: 46, h: 44 },
    { x: 185, z: 60, w: 40, d: 46, h: 34 },
  ];

  // Add distant perimeter skyline towers (no collision needed — pure instanced horizon depth!)
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const skylineTowers: Array<{ x: number; z: number; w: number; d: number; h: number; glass?: boolean }> = [];
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2;
    const rad = 540 + (i % 5) * 42;
    const tx = Math.cos(angle) * rad;
    const tz = Math.sin(angle) * rad;
    if (tx > 230 && tx < 360) continue; // keep river open
    if (tx > 480 && tx < 650 && tz > -400 && tz < -80) continue; // keep airport open
    skylineTowers.push({
      x: tx,
      z: tz,
      w: 28 + rand() * 34,
      d: 28 + rand() * 34,
      h: 45 + rand() * 115,
      glass: i % 2 === 0,
    });
  }

  const allBuildings = [...buildingBlocks, ...skylineTowers];
  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const bInst = new THREE.InstancedMesh(unitBoxGeo, skyscraperMat, allBuildings.length);
  const padInst = new THREE.InstancedMesh(unitBoxGeo, sidewalkMat, buildingBlocks.length);
  const neonCapCount = allBuildings.filter((b) => b.glass).length;
  const neonInst = new THREE.InstancedMesh(unitBoxGeo, neonTrimMat, Math.max(1, neonCapCount));
  let neonIdx = 0;
  const bPalette = [0x94a3b8, 0xcbd5e1, 0x64748b, 0x7c8aa0, 0x9ca3af, 0x607d9e];

  allBuildings.forEach((b, idx) => {
    _dummy.position.set(b.x, b.h / 2, b.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(b.w, b.h, b.d);
    _dummy.updateMatrix();
    bInst.setMatrixAt(idx, _dummy.matrix);
    _col.setHex(bPalette[idx % bPalette.length]);
    bInst.setColorAt(idx, _col);

    if (idx < buildingBlocks.length) {
      _dummy.position.set(b.x, 0.08, b.z);
      _dummy.scale.set(b.w + 10, 0.2, b.d + 10);
      _dummy.updateMatrix();
      padInst.setMatrixAt(idx, _dummy.matrix);

      colliders.push({
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
        kind: 'building',
      });
      pushBoxCol({
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
        minY: -1,
        maxY: b.h,
        category: 'building',
        label: 'City Skyscraper',
        blocksCamera: true,
      });
    } else if (Math.abs(b.x) - b.w / 2 < 700 && Math.abs(b.z) - b.d / 2 < 700) {
      pushBoxCol({
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
        minY: -1,
        maxY: b.h,
        category: 'building',
        label: 'Skyline Tower',
        blocksCamera: true,
      });
    }

    if (b.glass) {
      _dummy.position.set(b.x, b.h - 0.55, b.z);
      _dummy.scale.set(b.w + 0.6, 0.85, b.d + 0.6);
      _dummy.updateMatrix();
      neonInst.setMatrixAt(neonIdx++, _dummy.matrix);
    }
  });
  neonInst.count = neonIdx;
  bInst.receiveShadow = true;
  bInst.castShadow = !isSoftwareGl;
  bInst.computeBoundingSphere();
  if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
  padInst.computeBoundingSphere();
  neonInst.computeBoundingSphere();
  group.add(bInst, padInst, neonInst);

  // Rooftop HVAC mechanical units & communication spires on city skyscrapers (instanced)
  const hvacInst = new THREE.InstancedMesh(unitBoxGeo, concreteMat, buildingBlocks.length * 2);
  const spireInst = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.55, 16, 6)),
    poleMat,
    buildingBlocks.length
  );
  let hvIdx = 0;
  buildingBlocks.forEach((b, i) => {
    _dummy.position.set(b.x - b.w * 0.22, b.h + 1.8, b.z + b.d * 0.15);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(b.w * 0.26, 3.4, b.d * 0.22);
    _dummy.updateMatrix();
    hvacInst.setMatrixAt(hvIdx++, _dummy.matrix);

    _dummy.position.set(b.x + b.w * 0.2, b.h + 1.2, b.z - b.d * 0.18);
    _dummy.scale.set(b.w * 0.18, 2.2, b.d * 0.18);
    _dummy.updateMatrix();
    hvacInst.setMatrixAt(hvIdx++, _dummy.matrix);

    _dummy.position.set(b.x, b.h + (b.glass ? 8.0 : 4.0), b.z);
    _dummy.scale.set(1, b.glass ? 1.1 : 0.45, 1);
    _dummy.updateMatrix();
    spireInst.setMatrixAt(i, _dummy.matrix);
  });
  hvacInst.computeBoundingSphere();
  spireInst.computeBoundingSphere();
  group.add(hvacInst, spireInst);

  // Ground-level retail awnings along city blocks for real-world street scale
  const awningInst = new THREE.InstancedMesh(unitBoxGeo, awningMat, buildingBlocks.length * 2);
  let awIdx = 0;
  buildingBlocks.forEach((b) => {
    _dummy.position.set(b.x, 4.4, b.z + b.d * 0.5 + 1.6);
    _dummy.rotation.set(0.18, 0, 0);
    _dummy.scale.set(b.w * 0.62, 0.3, 3.2);
    _dummy.updateMatrix();
    awningInst.setMatrixAt(awIdx++, _dummy.matrix);
    _dummy.position.set(b.x, 4.4, b.z - b.d * 0.5 - 1.6);
    _dummy.rotation.set(-0.18, 0, 0);
    _dummy.updateMatrix();
    awningInst.setMatrixAt(awIdx++, _dummy.matrix);
  });
  awningInst.computeBoundingSphere();
  group.add(awningInst);

  // Multi-story parking deck structure near Central Plaza
  const garageX = -185;
  const garageZ = 185;
  for (let fl = 0; fl < 4; fl++) {
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38, 0.7, 26)), concreteMat);
    deck.position.set(garageX, 0.35 + fl * 4.2, garageZ);
    group.add(deck);
    if (fl > 0) {
      const lip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38.2, 1.0, 0.5)), sidewalkMat);
      lip.position.set(garageX, fl * 4.2 + 0.9, garageZ + 12.8);
      group.add(lip);
      const lipB = lip.clone();
      lipB.position.z = garageZ - 12.8;
      group.add(lipB);
    }
  }
  for (const cx of [-17, 0, 17]) {
    for (const cz of [-11, 11]) {
      const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 13.5, 1.1)), concreteMat);
      col.position.set(garageX + cx, 6.75, garageZ + cz);
      group.add(col);
    }
  }
  colliders.push({
    minX: garageX - 19,
    maxX: garageX + 19,
    minZ: garageZ - 13,
    maxZ: garageZ + 13,
    kind: 'building',
  });
  pushBoxCol({
    minX: garageX - 19,
    maxX: garageX + 19,
    minZ: garageZ - 13,
    maxZ: garageZ + 13,
    minY: -1,
    maxY: 16,
    category: 'building',
    label: 'Parking Deck',
    blocksCamera: true,
  });

  // 6. Mountain Tunnel (along West Highway X=-420, Z=-260..-140)
  const tunnelArchMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3f3f46,
      roughness: 0.9,
      normalMap: textures?.asphaltNormalMap || null,
    })
  );
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 11, 110)), tunnelArchMat);
    wall.position.set(-420 + side * 14.6, 5.5, -200);
    group.add(wall);
    colliders.push({
      minX: -420 + side * 14.6 - 1.6,
      maxX: -420 + side * 14.6 + 1.6,
      minZ: -255,
      maxZ: -145,
      kind: 'wall',
    });
    pushBoxCol({
      minX: -420 + side * 14.6 - 1.6,
      maxX: -420 + side * 14.6 + 1.6,
      minZ: -255,
      maxZ: -145,
      minY: -1,
      maxY: 12,
      category: 'tunnel',
      label: 'Tunnel Wall',
      blocksCamera: true,
    });
  }
  const tunnelRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(33, 4.5, 110)), rockMat);
  tunnelRoof.position.set(-420, 12.2, -200);
  group.add(tunnelRoof);

  const moundCoords: Array<[number, number, number]> = [
    [-465, -200, 44],
    [-375, -200, 38],
    [-300, -300, 48],
    [-260, -250, 36],
  ];
  const moundInst = new THREE.InstancedMesh(
    trackGeo(new THREE.DodecahedronGeometry(1, 1)),
    rockMat,
    moundCoords.length
  );
  moundCoords.forEach(([mx, mz, r], i) => {
    _dummy.position.set(mx, r * 0.35, mz);
    _dummy.rotation.set(0, i * 0.9, 0);
    _dummy.scale.set(r * 1.2, r * 0.72, r * 1.4);
    _dummy.updateMatrix();
    moundInst.setMatrixAt(i, _dummy.matrix);
    pushCircleCol({
      cx: mx,
      cz: mz,
      radius: r * 0.92,
      minY: -1,
      maxY: r * 1.0,
      category: 'rock',
      shape: 'sphere',
      label: 'Mountain Mound',
      collisionType: 'solid',
      blocksCamera: true,
    });
  });
  moundInst.computeBoundingSphere();
  group.add(moundInst);

  // 7. Airport Runway, Hangar & Control Tower
  const runway = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(36, 260)), roadMat);
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(550, 0.03, -240);
  group.add(runway);

  const stripeGeo = trackGeo(new THREE.PlaneGeometry(1.4, 14));
  const stripeInst = new THREE.InstancedMesh(stripeGeo, lineWhiteMat, 11);
  for (let i = -5; i <= 5; i++) {
    _dummy.position.set(550, 0.045, -240 + i * 22);
    _dummy.rotation.set(-Math.PI / 2, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    stripeInst.setMatrixAt(i + 5, _dummy.matrix);
  }
  stripeInst.computeBoundingSphere();
  group.add(stripeInst);

  const hangarMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.42 })
  );
  const hangar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 14, 52)), hangarMat);
  hangar.position.set(600, 7, -210);
  group.add(hangar);
  colliders.push({ minX: 582, maxX: 618, minZ: -236, maxZ: -184, kind: 'building' });
  pushBoxCol({
    minX: 582,
    maxX: 618,
    minZ: -236,
    maxZ: -184,
    minY: -1,
    maxY: 15,
    category: 'building',
    label: 'Airport Hangar',
    blocksCamera: true,
  });
  const towerShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.2, 4.2, 34, 10)),
    sidewalkMat
  );
  towerShaft.position.set(600, 17, -280);
  const towerCab = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(7.2, 5.5, 6, 12)),
    lampBulbsMat
  );
  towerCab.position.set(600, 35, -280);
  group.add(towerShaft, towerCab);
  pushCircleCol({
    cx: 600,
    cz: -280,
    radius: 4.15,
    minY: -1,
    maxY: 36,
    category: 'building',
    shape: 'cylinder',
    label: 'Control Tower',
    collisionType: 'solid',
    blocksCamera: true,
  });

  // 8. GPU-Instanced Village Houses (textured stucco facade + recessed windows + terracotta roofs)
  const cottageWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures?.facadeMap || null,
      normalMap: textures?.facadeNormalMap || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.86,
    })
  );
  const cottageRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.78 })
  );
  const villageCoords: Array<[number, number]> = [
    [480, 220],
    [535, 220],
    [480, 280],
    [535, 280],
    [480, 340],
    [535, 340],
    [590, 220],
    [590, 280],
    [590, 340],
  ];
  const cotWalls = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(16, 7.5, 14)),
    cottageWallMat,
    villageCoords.length
  );
  const cotRoofs = new THREE.InstancedMesh(
    trackGeo(new THREE.ConeGeometry(13, 6.5, 4)),
    cottageRoofMat,
    villageCoords.length
  );
  villageCoords.forEach(([vx, vz], i) => {
    _dummy.position.set(vx, 3.75, vz);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    cotWalls.setMatrixAt(i, _dummy.matrix);
    _dummy.position.set(vx, 10.75, vz);
    _dummy.rotation.set(0, Math.PI / 4, 0);
    _dummy.updateMatrix();
    cotRoofs.setMatrixAt(i, _dummy.matrix);
    colliders.push({ minX: vx - 8, maxX: vx + 8, minZ: vz - 7, maxZ: vz + 7, kind: 'building' });
    pushBoxCol({
      minX: vx - 8,
      maxX: vx + 8,
      minZ: vz - 7,
      maxZ: vz + 7,
      minY: -1,
      maxY: 12,
      category: 'house',
      label: 'Village Cottage',
      blocksCamera: true,
    });
  });
  cotWalls.computeBoundingSphere();
  cotRoofs.computeBoundingSphere();
  group.add(cotWalls, cotRoofs);

  // 9. Petrol Stations, Service Station & Showroom with emissive glow rings
  const serviceZones: ServiceZone[] = [];
  const makeStation = (
    id: string,
    kind: 'petrol' | 'service' | 'showroom',
    label: string,
    x: number,
    z: number,
    accentHex: number
  ) => {
    const pad = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 24)), sidewalkMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.04, z);
    group.add(pad);

    const ring = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(6.5, 7.6, 28)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(accentHex).multiplyScalar(1.35),
          side: THREE.DoubleSide,
          toneMapped: false,
        })
      )
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.07, z);
    group.add(ring);

    const canopy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(22, 1.0, 14)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: accentHex,
          emissive: accentHex,
          emissiveIntensity: 0.35,
          roughness: 0.32,
          metalness: 0.45,
        })
      )
    );
    canopy.position.set(x, 6.2, z);
    group.add(canopy);

    for (const px of [-8, 8]) {
      for (const pz of [-5, 5]) {
        const p = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.35, 0.35, 6.2, 8)),
          poleMat
        );
        p.position.set(x + px, 3.1, z + pz);
        group.add(p);
        pushCircleCol({
          cx: x + px,
          cz: z + pz,
          radius: 0.42,
          minY: -0.5,
          maxY: 6.5,
          category: 'pillar',
          shape: 'cylinder',
          label: `${label} Pillar`,
          collisionType: 'solid',
          blocksCamera: false,
        });
      }
    }
    serviceZones.push({ id, kind, label, x, z, radius: 9.5 });
  };

  makeStation('petrol-1', 'petrol', 'Petrol Station · Refuel', -30, 150, 0x16a34a);
  makeStation('petrol-2', 'petrol', 'Highway Fuel Stop', -390, 60, 0x16a34a);
  makeStation('service-1', 'service', 'Service Station · Repair', 30, -150, 0x2563eb);
  makeStation('showroom-1', 'showroom', 'Apex Car Showroom', -150, -30, 0xd4af37);

  // 10. Parking Bays
  const parkingBays: ParkingBay[] = [];
  const baySpecs: Array<{ id: string; label: string; x: number; z: number; yaw: number }> = [
    { id: 'bay-1', label: 'City Plaza Bay A', x: -24, z: 26, yaw: 0 },
    { id: 'bay-2', label: 'Central Tower Bay B', x: 24, z: -26, yaw: Math.PI / 2 },
    { id: 'bay-3', label: 'Showroom Lot Bay C', x: -145, z: 24, yaw: 0 },
    { id: 'bay-4', label: 'Airport Apron Bay D', x: 520, z: -180, yaw: 0 },
    { id: 'bay-5', label: 'Harbor West Bay E', x: 215, z: 145, yaw: Math.PI },
  ];
  for (const bs of baySpecs) {
    const marker = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(5.2, 8.6)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
        })
      )
    );
    marker.rotation.x = -Math.PI / 2;
    marker.rotation.z = -bs.yaw;
    marker.position.set(bs.x, 0.06, bs.z);
    group.add(marker);
    parkingBays.push({ ...bs, marker });
  }

  // 11. Built-in procedural multi-species trees along avenues & riverbanks + admin-uploaded GLB anchors
  const treePlacements: TreePlacement[] = [];
  const bushPlacements: Array<{ x: number; z: number; scale: number; rot: number; tint?: number }> = [];
  const grassPlacements: Array<{ x: number; z: number; scale: number; rot: number }> = [];
  const propAnchors: PropAnchorMap = { tree: [], house: [], shop: [], banner: [] };

  // Palm avenues lining the main city north-south & east-west boulevards (safely outside curb/sidewalks)
  for (let p = -380; p <= 380; p += 38) {
    if (Math.abs(p) < 26 || Math.abs(Math.abs(p) - 120) < 26 || Math.abs(Math.abs(p) - 150) < 22) continue;
    treePlacements.push(
      { x: 16.5, y: 0, z: p, scale: 0.92 + rand() * 0.24, rot: rand() * Math.PI * 2, species: 'palm' },
      { x: -16.5, y: 0, z: p + 12, scale: 0.92 + rand() * 0.24, rot: rand() * Math.PI * 2, species: 'palm' },
      { x: p + 8, y: 0, z: 16.5, scale: 0.9 + rand() * 0.22, rot: rand() * Math.PI * 2, species: 'palm' },
      { x: p - 8, y: 0, z: -16.5, scale: 0.9 + rand() * 0.22, rot: rand() * Math.PI * 2, species: 'palm' }
    );
  }
  // Scenic riverside broadleaf & alpine conifer groves flanking riverbanks & outer parkland
  for (let rz = -560; rz <= 560; rz += 32) {
    if (Math.abs(rz) < 28 || Math.abs(Math.abs(rz) - 120) < 26 || Math.abs(Math.abs(rz) - 420) < 28) continue;
    treePlacements.push(
      {
        x: 222 + rand() * 14,
        y: 0,
        z: rz,
        scale: 0.95 + rand() * 0.45,
        rot: rand() * Math.PI * 2,
        species: rand() > 0.35 ? 'broadleaf' : 'conifer',
      },
      {
        x: 362 + rand() * 18,
        y: 0,
        z: rz + 10,
        scale: 0.95 + rand() * 0.5,
        rot: rand() * Math.PI * 2,
        species: rand() > 0.4 ? 'broadleaf' : 'conifer',
      }
    );
  }

  for (let i = 0; i < 220; i++) {
    if (propAnchors.tree.length >= 130) break;
    const tx = -690 + rand() * 1380;
    const tz = -690 + rand() * 1380;
    const onCityRoad =
      Math.abs(tx) < 18 ||
      Math.abs(tz) < 18 ||
      Math.abs(Math.abs(tx) - 120) < 18 ||
      Math.abs(Math.abs(tz) - 120) < 18 ||
      Math.abs(Math.abs(tx) - 420) < 24 ||
      Math.abs(Math.abs(tz) - 420) < 24;
    const inCityBlock = Math.abs(tx) < 228 && Math.abs(tz) < 228;
    const inRiver = tx > 240 && tx < 350;
    const inAirport = tx > 495 && tx < 632 && tz > -395 && tz < -90;
    if (onCityRoad || inCityBlock || inRiver || inAirport) continue;
    propAnchors.tree.push({
      x: tx,
      y: 0,
      z: tz,
      yaw: rand() * Math.PI * 2,
      scaleMul: 0.8 + rand() * 0.55,
    });
  }

  // Roadside lots for admin-uploaded Houses, Shops & Banners
  for (let p = -340; p <= 340; p += 52) {
    if (Math.abs(p) < 28 || Math.abs(Math.abs(p) - 120) < 28) continue;
    if (propAnchors.shop.length < 22) {
      propAnchors.shop.push(
        { x: 24, y: 0, z: p + 10, yaw: -Math.PI * 0.5, scaleMul: 1.0 },
        { x: -24, y: 0, z: p - 10, yaw: Math.PI * 0.5, scaleMul: 1.0 }
      );
    }
    if (propAnchors.banner.length < 24) {
      propAnchors.banner.push(
        { x: 14.5, y: 0, z: p - 6, yaw: -Math.PI * 0.5, scaleMul: 1.0 },
        { x: -434, y: 0, z: p, yaw: Math.PI * 0.5, scaleMul: 1.0 }
      );
    }
  }
  for (let hz = 185; hz <= 355; hz += 34) {
    if (propAnchors.house.length < 24) {
      propAnchors.house.push(
        { x: 472, y: 0, z: hz, yaw: Math.PI * 0.5, scaleMul: 0.95 + rand() * 0.15 },
        { x: 545, y: 0, z: hz, yaw: -Math.PI * 0.5, scaleMul: 0.95 + rand() * 0.15 }
      );
    }
  }
  for (let hx = -350; hx <= -240; hx += 36) {
    if (propAnchors.house.length < 28) {
      propAnchors.house.push(
        { x: hx, y: 0, z: 180, yaw: 0, scaleMul: 0.95 + rand() * 0.15 },
        { x: hx, y: 0, z: -180, yaw: Math.PI, scaleMul: 0.95 + rand() * 0.15 }
      );
    }
  }

  // Roadside avenues bushes + lush grass tufts lining boulevards & highways
  for (let p = -360; p <= 360; p += 28) {
    if (Math.abs(p) < 24 || Math.abs(Math.abs(p) - 120) < 24) continue;
    // Roadside bushes
    bushPlacements.push(
      { x: 15.5, z: p + 6, scale: 0.78 + rand() * 0.45, rot: rand() * Math.PI, tint: 0x62964b },
      { x: -15.5, z: p - 6, scale: 0.78 + rand() * 0.45, rot: rand() * Math.PI, tint: 0x72a556 },
      { x: p + 6, z: 15.5, scale: 0.74 + rand() * 0.4, rot: rand() * Math.PI, tint: 0x5d8d46 },
      { x: p - 6, z: -15.5, scale: 0.74 + rand() * 0.4, rot: rand() * Math.PI, tint: 0x77a75b }
    );
    // Natural grass tufts along road shoulders
    grassPlacements.push(
      { x: 13.8, z: p + 12, scale: 0.88 + rand() * 0.5, rot: rand() * Math.PI },
      { x: -13.8, z: p - 12, scale: 0.88 + rand() * 0.5, rot: rand() * Math.PI },
      { x: 436, z: p, scale: 1.05 + rand() * 0.5, rot: rand() * Math.PI },
      { x: -436, z: p, scale: 1.05 + rand() * 0.5, rot: rand() * Math.PI }
    );
  }
  const forest = buildInstancedForest(
    treePlacements,
    bushPlacements,
    grassPlacements,
    textures,
    !isSoftwareGl
  );
  group.add(forest.group);

  // Trunk-only cylinder colliders for ALL procedural trees (canopies/leaves stay non-solid!)
  for (let i = 0; i < treePlacements.length; i++) {
    const t = treePlacements[i];
    const trunkR =
      t.species === 'broadleaf' ? 0.62 * t.scale : t.species === 'conifer' ? 0.48 * t.scale : 0.38 * t.scale;
    pushCircleCol({
      cx: t.x,
      cz: t.z,
      radius: trunkR,
      minY: -0.5,
      maxY: 11 * t.scale,
      category: 'tree',
      shape: 'cylinder',
      label: t.species === 'palm' ? 'Palm Trunk' : t.species === 'conifer' ? 'Conifer Trunk' : 'Broadleaf Trunk',
      collisionType: 'tree',
      blocksCamera: false,
    });
  }

  // Flexible roadside bushes that bend & spring back when brushed by vehicles
  interface BushFlexState {
    x: number;
    z: number;
    rot: number;
    scale: number;
    tiltX: number;
    tiltZ: number;
    active: boolean;
  }
  const bushStates: BushFlexState[] = bushPlacements.map((b, i) => {
    pushCircleCol({
      cx: b.x,
      cz: b.z,
      radius: 1.05 * b.scale,
      minY: -0.2,
      maxY: 2.2 * b.scale,
      category: 'bush',
      shape: 'cylinder',
      label: 'Roadside Bush',
      collisionType: 'flexible',
      dragFactor: 0.968,
      flexibleIndex: i,
      blocksCamera: false,
    });
    return { x: b.x, z: b.z, rot: b.rot, scale: b.scale, tiltX: 0, tiltZ: 0, active: false };
  });
  const activeFlexIndices: number[] = [];
  const triggerFlexibleHit = (ev: FlexibleImpactEvent) => {
    const idx = ev.collider.flexibleIndex;
    if (idx === undefined || idx < 0 || idx >= bushStates.length || !forest.bushMesh) return;
    const st = bushStates[idx];
    const spdNorm = Math.min(1, ev.speed / 18);
    const inv = 1 / Math.max(0.1, ev.speed);
    const pushX = ev.velX * inv * spdNorm * 0.72;
    const pushZ = ev.velZ * inv * spdNorm * 0.72;
    // Tilt top away from impact direction (rotate around Z tilts X, rotate around X tilts Z)
    st.tiltZ = Math.max(-0.85, Math.min(0.85, -pushX));
    st.tiltX = Math.max(-0.85, Math.min(0.85, pushZ));
    if (!st.active) {
      st.active = true;
      activeFlexIndices.push(idx);
    }
  };

  // 12. GPU-Instanced Streetlights + single-draw-call Volumetric Beam Cones
  const lampPositions: Array<{ x: number; y: number; z: number }> = [];
  for (let p = -360; p <= 360; p += 52) {
    if (Math.abs(p) < 18 || Math.abs(Math.abs(p) - 120) < 18) continue;
    lampPositions.push(
      { x: 12, y: 8.5, z: p },
      { x: -12, y: 8.5, z: p },
      { x: p, y: 8.5, z: 12 },
      { x: p, y: 8.5, z: -12 }
    );
  }
  const poles = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.12, 0.18, 8.5, 6)),
    poleMat,
    lampPositions.length
  );
  const bulbs = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(1.15, 0.28, 0.6)),
    lampBulbsMat,
    lampPositions.length
  );
  lampPositions.forEach((lp, i) => {
    _dummy.position.set(lp.x, 4.25, lp.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    poles.setMatrixAt(i, _dummy.matrix);
    _dummy.position.set(lp.x, 8.5, lp.z);
    _dummy.updateMatrix();
    bulbs.setMatrixAt(i, _dummy.matrix);
    pushCircleCol({
      cx: lp.x,
      cz: lp.z,
      radius: 0.24,
      minY: -0.5,
      maxY: 9.0,
      category: 'pole',
      shape: 'cylinder',
      label: 'Streetlight Pole',
      collisionType: 'solid',
      blocksCamera: false,
    });
  });
  poles.computeBoundingSphere();
  bulbs.computeBoundingSphere();
  group.add(poles, bulbs);

  const lampBeams: InstancedStreetlightBeams = createInstancedStreetlightCones(
    lampPositions,
    8.3,
    4.9
  );
  group.add(lampBeams.mesh);

  // 13. Live Traffic Signals with HDR bloom emissives
  const trafficLights: TrafficLightNode[] = [];
  const signalSpecs: Array<{ x: number; z: number; axis: 'x' | 'z' }> = [
    { x: 11, z: 11, axis: 'z' },
    { x: -11, z: -11, axis: 'z' },
    { x: 11, z: -11, axis: 'x' },
    { x: -11, z: 11, axis: 'x' },
  ];
  const housingMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6 }));
  for (const sig of signalSpecs) {
    const pole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6)),
      poleMat
    );
    pole.position.set(sig.x, 3.1, sig.z);
    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 1.9, 0.6)), housingMat);
    box.position.set(sig.x, 6.1, sig.z);
    const redMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.22, 8, 8)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false }))
    );
    redMesh.position.set(sig.x, 6.65, sig.z);
    const yellowMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.22, 8, 8)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15, toneMapped: false }))
    );
    yellowMesh.position.set(sig.x, 6.1, sig.z);
    const greenMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.22, 8, 8)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false }))
    );
    greenMesh.position.set(sig.x, 5.55, sig.z);
    group.add(pole, box, redMesh, yellowMesh, greenMesh);
    pushCircleCol({
      cx: sig.x,
      cz: sig.z,
      radius: 0.25,
      minY: -0.5,
      maxY: 7.5,
      category: 'pole',
      shape: 'cylinder',
      label: 'Traffic Signal Pole',
      collisionType: 'solid',
      blocksCamera: false,
    });
    trafficLights.push({
      ...sig,
      redMesh,
      yellowMesh,
      greenMesh,
      state: sig.axis === 'z' ? 'green' : 'red',
    });
  }

  // Yellow center markings on main avenues
  const centerLine = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.32, 860)), lineYellowMat);
  centerLine.rotation.x = -Math.PI / 2;
  centerLine.position.set(0, 0.04, 0);
  group.add(centerLine);

  // 13b. Reflective Road Studs ("Cat's Eyes") along highways & central boulevard (HDR bloom)
  const studCoords: Array<[number, number]> = [];
  for (let p = -400; p <= 400; p += 16) {
    studCoords.push([0, p], [420, p], [-420, p], [p, 420], [p, -420]);
  }
  const studGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.06, 0.24));
  const studInst = new THREE.InstancedMesh(studGeo, catEyeMat, studCoords.length);
  studCoords.forEach(([sx, sz], i) => {
    _dummy.position.set(sx, 0.055, sz);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    studInst.setMatrixAt(i, _dummy.matrix);
  });
  studInst.computeBoundingSphere();
  group.add(studInst);

  // 13c. Electric Utility Poles & Overhead Power Lines along East rural highway / village
  const utilPolesZ: number[] = [];
  for (let z = -340; z <= 380; z += 48) {
    if (Math.abs(z) < 22 || Math.abs(Math.abs(z) - 120) < 22) continue;
    utilPolesZ.push(z);
  }
  const uPoleInst = new THREE.InstancedMesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 10.5, 6)),
    concreteMat,
    utilPolesZ.length
  );
  const uArmInst = new THREE.InstancedMesh(
    trackGeo(new THREE.BoxGeometry(3.4, 0.18, 0.2)),
    poleMat,
    utilPolesZ.length
  );
  const wireVerts: number[] = [];
  utilPolesZ.forEach((uz, i) => {
    const ux = 438;
    _dummy.position.set(ux, 5.25, uz);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    uPoleInst.setMatrixAt(i, _dummy.matrix);
    _dummy.position.set(ux, 10.0, uz);
    _dummy.updateMatrix();
    uArmInst.setMatrixAt(i, _dummy.matrix);
    pushCircleCol({
      cx: ux,
      cz: uz,
      radius: 0.28,
      minY: -0.5,
      maxY: 11.0,
      category: 'pole',
      shape: 'cylinder',
      label: 'Electric Utility Pole',
      collisionType: 'solid',
      blocksCamera: false,
    });
    if (i > 0) {
      const prevZ = utilPolesZ[i - 1];
      if (Math.abs(uz - prevZ) < 60) {
        const midZ = (prevZ + uz) * 0.5;
        for (const off of [-1.25, 0, 1.25]) {
          wireVerts.push(ux + off, 10.0, prevZ, ux + off, 9.1, midZ);
          wireVerts.push(ux + off, 9.1, midZ, ux + off, 10.0, uz);
        }
      }
    }
  });
  uPoleInst.computeBoundingSphere();
  uArmInst.computeBoundingSphere();
  group.add(uPoleInst, uArmInst);
  if (wireVerts.length > 0) {
    const wireGeo = trackGeo(new THREE.BufferGeometry());
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
    const wires = new THREE.LineSegments(
      wireGeo,
      trackMat(new THREE.LineBasicMaterial({ color: 0x18181b, transparent: true, opacity: 0.72 }))
    );
    group.add(wires);
  }

  // 13d. City Bus Shelters & Roadside Traffic Signs
  const shelterSpots: Array<[number, number, number]> = [
    [13.5, 48, 0],
    [-13.5, -52, Math.PI],
    [48, 13.5, -Math.PI / 2],
    [-52, -13.5, Math.PI / 2],
    [133.5, 42, 0],
  ];
  shelterSpots.forEach(([sx, sz, yaw]) => {
    const sh = new THREE.Group();
    sh.position.set(sx, 0.05, sz);
    sh.rotation.y = yaw;
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.14, 6.2)), poleMat);
    roof.position.set(0, 3.0, 0);
    const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 2.7, 5.8)), glassShelterMat);
    back.position.set(1.15, 1.45, 0);
    const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.52, 3.8)), concreteMat);
    bench.position.set(0.65, 0.55, 0);
    const post1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 3.0, 6)), poleMat);
    post1.position.set(1.1, 1.5, -2.7);
    const post2 = post1.clone();
    post2.position.z = 2.7;
    sh.add(roof, back, bench, post1, post2);
    group.add(sh);
    const absCos = Math.abs(Math.cos(yaw));
    const absSin = Math.abs(Math.sin(yaw));
    const hw = 1.3 * absCos + 3.1 * absSin;
    const hd = 1.3 * absSin + 3.1 * absCos;
    pushBoxCol({
      minX: sx - hw,
      maxX: sx + hw,
      minZ: sz - hd,
      maxZ: sz + hd,
      minY: -0.5,
      maxY: 3.3,
      category: 'shelter',
      label: 'Bus Shelter',
      blocksCamera: false,
    });
  });

  // 13e. Raised City Curb Strips around central avenue blocks
  const curbGeo = trackGeo(new THREE.BoxGeometry(0.6, 0.28, 88));
  const curbSpots: Array<[number, number, boolean]> = [
    [-11, -60, false],
    [11, -60, false],
    [-11, 60, false],
    [11, 60, false],
    [-60, -11, true],
    [60, -11, true],
    [-60, 11, true],
    [60, 11, true],
  ];
  const curbInst = new THREE.InstancedMesh(curbGeo, concreteMat, curbSpots.length);
  curbSpots.forEach(([cx, cz, horiz], i) => {
    _dummy.position.set(cx, 0.14, cz);
    _dummy.rotation.set(0, horiz ? Math.PI / 2 : 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    curbInst.setMatrixAt(i, _dummy.matrix);
  });
  curbInst.computeBoundingSphere();
  group.add(curbInst);

  // 14. AI Traffic Routes
  const trafficRoutes: TrafficWaypoint[][] = [
    [
      { x: 424, z: 424, speedLimitMs: 30 },
      { x: 424, z: -424, speedLimitMs: 30 },
      { x: -424, z: -424, speedLimitMs: 30 },
      { x: -424, z: 424, speedLimitMs: 30 },
    ],
    [
      { x: -414, z: -414, speedLimitMs: 30 },
      { x: 414, z: -414, speedLimitMs: 30 },
      { x: 414, z: 414, speedLimitMs: 30 },
      { x: -414, z: 414, speedLimitMs: 30 },
    ],
    [
      { x: 124, z: 124, speedLimitMs: 16 },
      { x: 124, z: -124, speedLimitMs: 16 },
      { x: -124, z: -124, speedLimitMs: 16 },
      { x: -124, z: 124, speedLimitMs: 16 },
    ],
    [
      { x: 4.5, z: -120, speedLimitMs: 14 },
      { x: 4.5, z: 120, speedLimitMs: 14 },
      { x: 120, z: 120, speedLimitMs: 14 },
      { x: 120, z: -120, speedLimitMs: 14 },
    ],
  ];

  // Build fast cell-based spatial hash grid for all open-world colliders
  const collisionGrid = new SpatialCollisionGrid(32);
  collisionGrid.rebuild(worldColliders);

  let cycleTimer = 0;

  return {
    group,
    colliders,
    worldColliders,
    collisionGrid,
    triggerFlexibleHit,
    trafficRoutes,
    trafficLights,
    serviceZones,
    parkingBays,
    propAnchors,
    spawnPose: { x: 4.5, y: 0.08, z: -42, yaw: 0 },
    highwayStart: { x: 424, y: 0.08, z: 260, yaw: Math.PI },
    roadUniforms,
    update: (
      dt: number,
      nightAmount: number,
      rainAmount: number,
      activeParkingIdx: number,
      fogOrDust = 0,
      time = 0,
      volumetricEnabled = true,
      env?: {
        sunDir: THREE.Vector3;
        sunColor: THREE.Color;
        skyColor: THREE.Color;
        fogColor: THREE.Color;
        fogDensity: number;
        windSpeed: number;
      }
    ) => {
      cycleTimer = (cycleTimer + dt) % 16;
      const zPhase = cycleTimer < 6 ? 'green' : cycleTimer < 8 ? 'yellow' : 'red';
      const xPhase = cycleTimer < 8 ? 'red' : cycleTimer < 14 ? 'green' : 'yellow';

      const prevZPhase = trafficLights.length > 0 ? (trafficLights[0].axis === 'z' ? trafficLights[0].state : undefined) : undefined;
      let anyLightChanged = prevZPhase === undefined;
      for (let i = 0; i < trafficLights.length; i++) {
        const sig = trafficLights[i];
        const st = sig.axis === 'z' ? zPhase : xPhase;
        if (sig.state !== st) {
          sig.state = st;
          anyLightChanged = true;
          const rMat = sig.redMesh.material as THREE.MeshBasicMaterial;
          const yMat = sig.yellowMesh.material as THREE.MeshBasicMaterial;
          const gMat = sig.greenMesh.material as THREE.MeshBasicMaterial;
          if (st === 'red') rMat.color.setRGB(2.4, 0.14, 0.12);
          else rMat.color.setHex(0x3b1111);
          if (st === 'yellow') yMat.color.setRGB(2.2, 1.75, 0.15);
          else yMat.color.setHex(0x3b3311);
          if (st === 'green') gMat.color.setRGB(0.2, 2.1, 0.55);
          else gMat.color.setHex(0x113b22);
        }
      }
      void anyLightChanged;

      // Dynamic PBR wetness, puddle ripples & sky/planar reflection on Open World asphalt
      const wetness = Math.min(1, rainAmount * 1.15);
      const reflScale = roadUniforms.uReflections.value > 0.5 ? 1.0 : 0.12;
      if (
        Math.abs(roadUniforms.uWetness.value - wetness) > 0.002 ||
        Math.abs((roadMat.userData.__lastReflScale ?? -1) - reflScale) > 0.01
      ) {
        roadMat.userData.__lastReflScale = reflScale;
        roadMat.roughness = THREE.MathUtils.lerp(0.84, reflScale > 0.5 ? 0.14 : 0.52, wetness);
        roadMat.metalness = THREE.MathUtils.lerp(0.08, 0.42 * reflScale, wetness);
        roadMat.clearcoat = THREE.MathUtils.lerp(0.04, 0.92 * reflScale, wetness);
        roadMat.clearcoatRoughness = THREE.MathUtils.lerp(0.28, 0.05, wetness);
        roadMat.envMapIntensity = THREE.MathUtils.lerp(0.95, 2.1, wetness) * reflScale;
        roadMat.color.setScalar(THREE.MathUtils.lerp(1.0, 0.64, wetness));
      }
      roadUniforms.uTime.value = time;
      roadUniforms.uWetness.value = wetness;
      roadUniforms.uRain.value = rainAmount;

      // HDR emissive glow for bloom on streetlights, cat's-eye studs, neon trim & lit office windows
      const lampGlow = Math.max(nightAmount, fogOrDust * 0.45, rainAmount * 0.35);
      lampBulbsMat.emissiveIntensity = 0.2 + lampGlow * 3.4;
      neonTrimMat.emissiveIntensity = 0.35 + nightAmount * 2.8;
      skyscraperMat.emissiveIntensity = 0.06 + nightAmount * 1.85;
      puddleMat.opacity = Math.min(0.72, rainAmount * 0.78);
      const studGlow = 0.45 + lampGlow * 1.95;
      catEyeMat.color.setRGB(1.0 * studGlow, 0.78 * studGlow, 0.2 * studGlow);

      // Update live foliage wind sway & animated flowing river water
      forest.wind.uTime.value = time;
      forest.wind.uWindStrength.value = 0.75 + Math.min(2.2, (env?.windSpeed ?? 6) * 0.14);
      if (env) {
        river.update(time, env.sunDir, env.sunColor, env.skyColor, env.fogColor, env.fogDensity);
      }

      // Single-draw-call volumetric streetlight beams
      lampBeams.update(lampGlow, fogOrDust + rainAmount * 0.4, time, volumetricEnabled);

      // Smooth spring-back animation for bent roadside flexible bushes
      if (forest.bushMesh && activeFlexIndices.length > 0) {
        const decay = Math.exp(-dt * 3.8);
        let dirty = false;
        for (let i = activeFlexIndices.length - 1; i >= 0; i--) {
          const bIdx = activeFlexIndices[i];
          const st = bushStates[bIdx];
          st.tiltX *= decay;
          st.tiltZ *= decay;
          if (Math.abs(st.tiltX) < 0.008 && Math.abs(st.tiltZ) < 0.008) {
            st.tiltX = 0;
            st.tiltZ = 0;
            st.active = false;
            activeFlexIndices.splice(i, 1);
          }
          _dummy.position.set(st.x, -0.06, st.z);
          _dummy.rotation.set(st.tiltX, st.rot, st.tiltZ);
          _dummy.scale.setScalar(st.scale);
          _dummy.updateMatrix();
          forest.bushMesh.setMatrixAt(bIdx, _dummy.matrix);
          dirty = true;
        }
        if (dirty) forest.bushMesh.instanceMatrix.needsUpdate = true;
      }

      for (let idx = 0; idx < parkingBays.length; idx++) {
        const b = parkingBays[idx];
        const isActive = idx === activeParkingIdx;
        if (b.marker.visible !== isActive) b.marker.visible = isActive;
        if (isActive) {
          const m = b.marker.material as THREE.MeshBasicMaterial;
          m.opacity = 0.35 + Math.sin(time * 5.0) * 0.15;
        }
      }
    },
    dispose: () => {
      lampBeams.dispose();
      forest.dispose();
      river.dispose();
      mountainRing.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

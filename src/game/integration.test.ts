import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';
import { computeOrganizedGlbCarPrice } from './bulkProgression';
import { inspectGlbBuffer, optimizeGlbBuffer } from './glbPipelineManager';
import {
  createSimplexSampler,
  enableBvhAcceleration,
  fastDistance3D,
  GRAPHICS_TIER_SPECS,
  metadataCache,
  validateGraphicsSettingsPatch,
} from './graphicsManager';
import { computeWeatherPhysics, VehiclePhysics } from './physics';
import { getPresetPatch } from './deviceBenchmark';
import { loadPlayerProfile, savePlayerProfile } from './playerProfile';
import type { ProceduralTextureSet } from './textures';
import { buildTrackSampler } from './trackGeometry';
import { BUILTIN_TRACKS } from './tracks';
import { computeToolRegistrySummary, HUNDRED_TOOLS_REGISTRY } from './toolRegistry';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  type CarModelSpec,
  type PhysicsAssists,
  type WeatherSettings,
} from './types';
import {
  applyOriginalSnapshot,
  vehicleRealismManager,
} from './vehicleRealismManager';
import {
  environmentRealismManager,
  getEnvGroundSinkOffset,
  restoreEnvOriginalSnapshot,
} from './environmentRealismManager';
import { AnimationManager, canTransitionVehicleState } from './animationManager';
import { LoadingManager, NavigationManager, RACE_LAUNCH_STAGES } from './loadingManager';
import {
  generateUniqueUsername,
  isLegacyDefaultUsername,
  normalizeUsernameKey,
  validateUsernameFormat,
} from './usernameUtils';

describe('DRAVYRON RACING — 100 Tools Evaluation & Integration Verification', () => {
  it('evaluates exactly 100 unique tools (IDs 1..100) with honest statuses', () => {
    expect(HUNDRED_TOOLS_REGISTRY.length).toBe(100);
    const ids = new Set(HUNDRED_TOOLS_REGISTRY.map((t) => t.id));
    expect(ids.size).toBe(100);
    for (let i = 1; i <= 100; i++) {
      expect(ids.has(i)).toBe(true);
    }
    const summary = computeToolRegistrySummary();
    expect(summary.total).toBe(100);
    expect(summary.counts.tested).toBeGreaterThanOrEqual(15);
    expect(summary.counts.rejected).toBeGreaterThanOrEqual(20);
    expect(summary.counts.not_evaluated).toBe(0);
    // All tested/integrated tools must declare an actual module path
    for (const tool of HUNDRED_TOOLS_REGISTRY) {
      if (tool.status === 'tested' || tool.status === 'integrated') {
        expect(tool.modulePath).toBeTruthy();
        expect(tool.apiFree).toBe(true);
      }
    }
  });

  it('generates deterministic 2D Simplex noise fBM values', () => {
    const s1 = createSimplexSampler(918273);
    const s2 = createSimplexSampler(918273);
    const v1 = s1.fbm2D(12.5, 4.2, 3);
    const v2 = s2.fbm2D(12.5, 4.2, 3);
    expect(v1).toBe(v2);
    expect(v1).toBeGreaterThanOrEqual(-1.2);
    expect(v1).toBeLessThanOrEqual(1.2);
  });

  it('computes spatial distance cleanly with gl-matrix', () => {
    expect(fastDistance3D(0, 0, 0, 3, 4, 0)).toBeCloseTo(5, 5);
  });

  it('validates graphics settings patches via Zod and clamps invalid inputs', () => {
    const valid = validateGraphicsSettingsPatch({ quality: 'ultra', fov: 72 });
    expect(valid.quality).toBe('ultra');
    expect(valid.fov).toBe(72);

    const invalid = validateGraphicsSettingsPatch({ quality: 'invalid-tier', fov: 999 });
    expect(invalid.quality).toBeUndefined();
    expect(invalid.fov).toBeUndefined();
  });

  it('defines all four required graphics quality tiers (LOW, MEDIUM, HIGH, ULTRA)', () => {
    expect(GRAPHICS_TIER_SPECS.low.label).toBe('LOW');
    expect(GRAPHICS_TIER_SPECS.medium.label).toBe('MEDIUM');
    expect(GRAPHICS_TIER_SPECS.high.label).toBe('HIGH');
    expect(GRAPHICS_TIER_SPECS.ultra.label).toBe('ULTRA');
    expect(GRAPHICS_TIER_SPECS.ultra.shadowMapSize).toBeGreaterThan(GRAPHICS_TIER_SPECS.low.shadowMapSize);
  });

  it('builds real three-mesh-bvh bounds trees on Three.js mesh geometry', () => {
    const group = new THREE.Group();
    const geo = new THREE.SphereGeometry(2, 16, 16);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    group.add(mesh);

    const built = enableBvhAcceleration(group);
    expect(built).toBe(1);
    expect((geo as THREE.BufferGeometry & { boundsTree?: unknown }).boundsTree).toBeDefined();
    geo.dispose();
  });

  it('validates and optimizes a real binary GLB using @gltf-transform + gltf-validator', async () => {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const pos = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute('POSITION', pos);
    const mesh = doc.createMesh('TriangleCar').addPrimitive(prim);
    const node = doc.createNode('Root').setMesh(mesh);
    doc.createScene('Main').addChild(node);

    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const glb = await io.writeBinary(doc);

    const report = await inspectGlbBuffer('test-car.glb', glb);
    expect(report.validation.valid).toBe(true);
    expect(report.meshCount).toBe(1);
    expect(report.vertexCount).toBe(3);
    expect(report.triangleCount).toBe(1);

    const opt = await optimizeGlbBuffer('test-car.glb', glb);
    expect(opt.bytes.byteLength).toBeGreaterThan(0);
    expect(opt.report.optimizedBytes).toBe(opt.bytes.byteLength);
  });

  it('caches entries cleanly with bounded LRU cache', () => {
    metadataCache.set('car-1', { polyCount: 12000 });
    expect(metadataCache.get('car-1')).toEqual({ polyCount: 12000 });
  });

  it('preserves progressive pricing for imported GLB vehicles (starter free, earlier cheaper than later)', () => {
    const starter = computeOrganizedGlbCarPrice({ orderIndex: 1, totalCount: 18, isStarter: true, category: 'Starter Cars' });
    const early = computeOrganizedGlbCarPrice({ orderIndex: 2, totalCount: 18, isStarter: false, category: 'Sports Cars' });
    const late = computeOrganizedGlbCarPrice({ orderIndex: 18, totalCount: 18, isStarter: false, category: 'Hypercars' });
    expect(starter).toBe(0);
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
  });

  it('models realistic weather tire grip progression across dry, rain, snow, and freezing ice', () => {
    const base: WeatherSettings = {
      preset: 'clear',
      timeOfDay: 14,
      rain: 0,
      snow: 0,
      fog: 0,
      cloudCover: 0.1,
      windSpeed: 2,
      windAngle: 45,
      trackTemp: 32,
    };
    const dry = computeWeatherPhysics(base);
    const wet = computeWeatherPhysics({ ...base, preset: 'rain', rain: 0.8, trackTemp: 16 });
    const snowy = computeWeatherPhysics({ ...base, preset: 'snow', snow: 0.85, trackTemp: -2 });
    const icy = computeWeatherPhysics({ ...base, preset: 'storm', rain: 0.5, snow: 0.5, trackTemp: -5 });

    expect(dry.asphaltGrip).toBeGreaterThan(wet.asphaltGrip);
    expect(wet.asphaltGrip).toBeGreaterThan(snowy.asphaltGrip);
    expect(icy.asphaltGrip).toBeGreaterThanOrEqual(0.34);
    expect(wet.standingWater).toBeGreaterThan(dry.standingWater);
    expect(snowy.snowDepth).toBeGreaterThan(dry.snowDepth);
  });

  it('produces non-flat organic Simplex fBM variation across asphalt/terrain/floor coordinates', () => {
    const sampler = createSimplexSampler(772104);
    const samples = [
      sampler.fbm2D(0.5, 0.5, 3),
      sampler.fbm2D(2.1, 1.3, 3),
      sampler.fbm2D(4.7, 3.9, 3),
      sampler.fbm2D(6.2, 0.8, 3),
    ];
    const min = Math.min(...samples);
    const max = Math.max(...samples);
    expect(max - min).toBeGreaterThan(0.05);
  });

  it('preserves original body colors (red, blue, black, white) and finish identities (matte, satin, metallic)', () => {
    const cases: Array<{ id: string; color: string; name: string; rough: number; metal: number; expectFinish: string }> = [
      { id: 'v-red', color: '#dc2626', name: 'body_paint_red', rough: 0.18, metal: 0.25, expectFinish: 'gloss' },
      { id: 'v-blue', color: '#2563eb', name: 'body_paint_metallic_blue', rough: 0.2, metal: 0.8, expectFinish: 'metallic' },
      { id: 'v-black', color: '#111111', name: 'body_paint_matte_black', rough: 0.78, metal: 0.1, expectFinish: 'matte' },
      { id: 'v-white', color: '#f8fafc', name: 'body_paint_satin_white', rough: 0.45, metal: 0.18, expectFinish: 'satin' },
    ];

    for (const c of cases) {
      const grp = new THREE.Group();
      const mat = new THREE.MeshPhysicalMaterial({
        name: c.name,
        color: new THREE.Color(c.color),
        roughness: c.rough,
        metalness: c.metal,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      mesh.name = 'Car_Body';
      grp.add(mesh);

      const spec: CarModelSpec = {
        id: c.id,
        name: c.id,
        category: 'Sports',
        sourceLabel: 'Test',
        format: 'glb',
        yawOffsetDeg: 0,
        scale: 1,
      };
      const res = vehicleRealismManager.enhanceVehicleObject(spec, grp, {
        cloneMaterials: true,
        persistReport: false,
      });

      const enhancedMat = mesh.material as THREE.MeshPhysicalMaterial;
      expect(`#${enhancedMat.color.getHexString()}`).toBe(c.color.toLowerCase());
      expect(res.report.paintFinishes).toContain(c.expectFinish);
      expect(res.report.hasInterior).toBe(false);

      if (c.expectFinish === 'matte') {
        expect(enhancedMat.roughness).toBeGreaterThanOrEqual(0.66);
        expect(enhancedMat.clearcoat).toBeLessThanOrEqual(0.08);
      } else if (c.expectFinish === 'satin') {
        expect(enhancedMat.roughness).toBeGreaterThanOrEqual(0.36);
        expect(enhancedMat.roughness).toBeLessThanOrEqual(0.56);
      } else if (c.expectFinish === 'metallic') {
        expect(enhancedMat.metalness).toBeGreaterThanOrEqual(0.65);
        expect(enhancedMat.clearcoat).toBe(1);
      }

      // Restore exact original snapshot check
      const snap = res.originalSnapshots.get(enhancedMat);
      expect(snap).toBeDefined();
      enhancedMat.roughness = 0.99;
      applyOriginalSnapshot(enhancedMat, snap);
      expect(enhancedMat.roughness).toBeCloseTo(c.rough, 5);
      expect(`#${enhancedMat.color.getHexString()}`).toBe(c.color.toLowerCase());

      // Cloned isolation: original mat must never be mutated
      expect(mat.roughness).toBeCloseTo(c.rough, 5);
      mesh.geometry.dispose();
    }
  });

  it('protects decals/logos/plates, keeps tires matte, detects interior, and fixes texture colorSpace & UV2', () => {
    const grp = new THREE.Group();

    const albedo = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    albedo.colorSpace = THREE.NoColorSpace; // intentionally wrong
    const normal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
    normal.colorSpace = THREE.SRGBColorSpace; // intentionally wrong
    const ao = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1, THREE.RGBAFormat);

    const decalMat = new THREE.MeshStandardMaterial({ name: 'racing_decal_logo', color: '#facc15', map: albedo });
    const decalMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), decalMat);
    decalMesh.name = 'Decal_Door';

    const tireMat = new THREE.MeshStandardMaterial({ name: 'tire_rubber', color: '#141414', roughness: 0.4, normalMap: normal });
    const tireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 8), tireMat);
    tireMesh.name = 'Wheel_FL_Tire';

    const rimMat = new THREE.MeshStandardMaterial({ name: 'alloy_rim', color: '#d4af37', roughness: 0.4 });
    const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 8), rimMat);
    rimMesh.name = 'Wheel_FL_Rim';

    const seatGeo = new THREE.BoxGeometry(1, 1, 1);
    const seatMat = new THREE.MeshStandardMaterial({ name: 'leather_seat', color: '#3b2416', aoMap: ao });
    const seatMesh = new THREE.Mesh(seatGeo, seatMat);
    seatMesh.name = 'Interior_Seat';

    grp.add(decalMesh, tireMesh, rimMesh, seatMesh);

    const res = vehicleRealismManager.enhanceVehicleObject(
      { id: 'v-full', name: 'Full Car', category: 'GT', sourceLabel: 'Test', format: 'glb', yawOffsetDeg: 0, scale: 1 },
      grp,
      { cloneMaterials: true, persistReport: false }
    );

    expect(res.report.hasDecals).toBe(true);
    expect(res.report.hasInterior).toBe(true);
    expect(res.report.hasWheels).toBe(true);
    expect(res.report.colorSpaceFixes).toBeGreaterThanOrEqual(2);
    expect(res.report.uvFixes).toBe(1);
    expect(seatGeo.attributes.uv2).toBeDefined();

    // Decal must NOT be treated as recolorable body paint
    expect(res.paintableMaterials.length).toBe(0);
    // Color spaces fixed
    expect(albedo.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(normal.colorSpace).toBe(THREE.NoColorSpace);
    // Tire stays authentic matte rubber, rim keeps original gold color
    expect((tireMesh.material as THREE.MeshStandardMaterial).roughness).toBeGreaterThanOrEqual(0.9);
    expect(`#${(rimMesh.material as THREE.MeshStandardMaterial).color.getHexString()}`).toBe('#d4af37');

    albedo.dispose();
    normal.dispose();
    ao.dispose();
    decalMesh.geometry.dispose();
    tireMesh.geometry.dispose();
    rimMesh.geometry.dispose();
    seatGeo.dispose();
  });

  it('enhances environment tracks/trees/buildings non-destructively with foliage cutouts, colorSpace/UV2 fixes, and exact restore', () => {
    const grp = new THREE.Group();

    const albedo = new THREE.DataTexture(new Uint8Array([34, 139, 34, 255]), 1, 1, THREE.RGBAFormat);
    albedo.colorSpace = THREE.NoColorSpace; // wrong
    const normal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
    normal.colorSpace = THREE.SRGBColorSpace; // wrong
    const ao = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1, THREE.RGBAFormat);

    const roadMat = new THREE.MeshStandardMaterial({ name: 'asphalt_road_main', color: '#2b2f36', roughness: 0.3, metalness: 0.4, normalMap: normal });
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), roadMat);
    roadMesh.name = 'Road_Surface';

    const barkMat = new THREE.MeshStandardMaterial({ name: 'oak_bark', color: '#5b4331', roughness: 0.5, aoMap: ao });
    const barkGeo = new THREE.CylinderGeometry(0.4, 0.5, 4, 6);
    const barkMesh = new THREE.Mesh(barkGeo, barkMat);
    barkMesh.name = 'Tree_Trunk';

    const leafMat = new THREE.MeshStandardMaterial({ name: 'oak_leaves', color: '#3b7a38', map: albedo, transparent: true, opacity: 1 });
    const leafMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), leafMat);
    leafMesh.name = 'Tree_Canopy';

    const glassMat = new THREE.MeshStandardMaterial({ name: 'tower_glass', color: '#93c5fd', roughness: 0.6, metalness: 0.0 });
    const glassMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), glassMat);
    glassMesh.name = 'Building_Window';

    const signMat = new THREE.MeshStandardMaterial({ name: 'sponsor_sign_banner', color: '#f59e0b', roughness: 0.9 });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 1), signMat);
    signMesh.name = 'Banner_Board';

    grp.add(roadMesh, barkMesh, leafMesh, glassMesh, signMesh);

    const res = environmentRealismManager.enhanceEnvironmentObject(
      { id: 'env-test-1', name: 'Forest Circuit', kind: 'track', format: 'glb' },
      grp,
      { cloneMaterials: true, persistReport: false }
    );

    const rM = roadMesh.material as THREE.MeshStandardMaterial;
    const bM = barkMesh.material as THREE.MeshStandardMaterial;
    const lM = leafMesh.material as THREE.MeshStandardMaterial;
    const gM = glassMesh.material as THREE.MeshStandardMaterial;
    const sM = signMesh.material as THREE.MeshStandardMaterial;

    // Original colors strictly preserved
    expect(`#${rM.color.getHexString()}`).toBe('#2b2f36');
    expect(`#${bM.color.getHexString()}`).toBe('#5b4331');
    expect(`#${lM.color.getHexString()}`).toBe('#3b7a38');
    expect(`#${gM.color.getHexString()}`).toBe('#93c5fd');
    expect(`#${sM.color.getHexString()}`).toBe('#f59e0b');

    // Role-based physical tuning
    expect(rM.roughness).toBeGreaterThanOrEqual(0.72);
    expect(bM.roughness).toBeGreaterThanOrEqual(0.88);
    expect(bM.metalness).toBe(0);
    expect(lM.side).toBe(THREE.DoubleSide);
    expect(lM.alphaTest).toBeGreaterThan(0);
    expect(lM.transparent).toBe(false);
    expect(gM.roughness).toBeLessThanOrEqual(0.2);
    expect(res.report.foliageAlphaCutouts).toBe(1);

    // Color-space & UV2 fixes
    expect(albedo.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(res.report.colorSpaceFixes).toBeGreaterThanOrEqual(2);
    expect(res.report.uvFixes).toBe(1);
    expect(barkGeo.attributes.uv2).toBeDefined();

    // Clone isolation + exact snapshot restore
    expect(roadMat.roughness).toBeCloseTo(0.3, 5);
    const snap = res.originalSnapshots.get(rM);
    expect(snap).toBeDefined();
    restoreEnvOriginalSnapshot(rM, snap!);
    expect(rM.roughness).toBeCloseTo(0.3, 5);
    expect(rM.metalness).toBeCloseTo(0.4, 5);

    albedo.dispose();
    normal.dispose();
    ao.dispose();
    roadMesh.geometry.dispose();
    barkGeo.dispose();
    leafMesh.geometry.dispose();
    glassMesh.geometry.dispose();
    signMesh.geometry.dispose();
  });

  it('tracks missing textures, missing materials, errors, summary counts, and clamps LOD settings', () => {
    const emptyGroup = new THREE.Group();
    const missingRes = environmentRealismManager.enhanceEnvironmentObject(
      { id: 'env-missing-mats', name: 'Empty Mesh', kind: 'tree', format: 'glb' },
      emptyGroup,
      { persistReport: true }
    );
    expect(missingRes.report.status).toBe('missing_materials');

    const untexGroup = new THREE.Group();
    untexGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#888888' })));
    const untexRes = environmentRealismManager.enhanceEnvironmentObject(
      { id: 'env-missing-tex', name: 'Flat Rock', kind: 'rock', format: 'glb' },
      untexGroup,
      { persistReport: true }
    );
    expect(untexRes.report.status).toBe('missing_textures');

    const errRes = environmentRealismManager.markError(
      { id: 'env-err', name: 'Broken Bridge', kind: 'bridge', format: 'glb' },
      '404 Not Found'
    );
    expect(errRes.status).toBe('error');

    const summary = environmentRealismManager.computeSummary([
      { id: 'env-missing-mats', name: 'Empty Mesh', kind: 'tree', format: 'glb' },
      { id: 'env-missing-tex', name: 'Flat Rock', kind: 'rock', format: 'glb' },
      { id: 'env-err', name: 'Broken Bridge', kind: 'bridge', format: 'glb' },
      { id: 'env-pending', name: 'Future House', kind: 'house', format: 'glb' },
    ]);
    expect(summary.total).toBe(4);
    expect(summary.missingMaterials).toBe(1);
    expect(summary.missingTextures).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.pending).toBe(1);

    const lod = environmentRealismManager.setLodSettings({ drawDistanceMultiplier: 99 });
    expect(lod.drawDistanceMultiplier).toBe(1.6);
    const lodLow = environmentRealismManager.setLodSettings({ drawDistanceMultiplier: 0.1 });
    expect(lodLow.drawDistanceMultiplier).toBe(0.5);
    environmentRealismManager.resetLodSettings();

    expect(getEnvGroundSinkOffset('tree', true)).toBeGreaterThan(0);
    expect(getEnvGroundSinkOffset('tree', false)).toBe(0);
    expect(getEnvGroundSinkOffset('building', true)).toBeGreaterThan(getEnvGroundSinkOffset('sign', true));
  });

  it('enforces valid vehicle animation transitions, showroom glide, lights, locks & FPS stats in AnimationManager', () => {
    const am = new AnimationManager();

    // Conflicting transition check: reversing -> nitro directly must be disallowed
    expect(canTransitionVehicleState('reversing', 'nitro')).toBe(false);
    expect(canTransitionVehicleState('driving', 'drifting')).toBe(true);
    expect(canTransitionVehicleState('accelerating', 'colliding')).toBe(true);

    // Showroom car swap glides smoothly to rest with delta-time
    am.beginShowroomEnter();
    const initial = am.getShowroomTransition();
    expect(initial.active).toBe(true);
    expect(initial.offsetX).toBeGreaterThan(1);
    for (let i = 0; i < 40; i++) {
      am.update(0.016, {
        speedKmh: 0,
        throttle: 0,
        braking: false,
        steerAngle: 0,
        drifting: false,
        nosActive: false,
        barrierHitIntensity: 0,
        gear: 0,
        isRacing: false,
      });
    }
    const settled = am.getShowroomTransition();
    expect(settled.active).toBe(false);
    expect(settled.offsetX).toBeCloseTo(0, 4);
    expect(settled.scale).toBeCloseTo(1, 4);

    // Physics-synchronized state & light response
    am.setTurnSignal('hazard');
    const driftSnap = am.update(
      0.016,
      {
        speedKmh: 140,
        throttle: 0.9,
        braking: true,
        steerAngle: 0.5,
        drifting: true,
        nosActive: false,
        barrierHitIntensity: 0,
        gear: 4,
        isRacing: true,
      },
      1
    );
    expect(driftSnap.state).toBe('drifting');
    expect(driftSnap.lights.brakeIntensity).toBeGreaterThan(0);
    expect(driftSnap.lights.headlightIntensity).toBeGreaterThan(0);
    expect(driftSnap.lights.leftIndicatorOn).toBe(driftSnap.lights.rightIndicatorOn);

    // Reverse lights & collision override
    const revSnap = am.update(0.05, {
      speedKmh: 15,
      throttle: 0,
      braking: false,
      steerAngle: 0,
      drifting: false,
      nosActive: false,
      barrierHitIntensity: 0.9,
      gear: -1,
      isRacing: true,
    });
    expect(revSnap.state).toBe('colliding');
    expect(revSnap.lights.reverseIntensity).toBeGreaterThan(0);

    // Anti-double-tap lock prevents duplicate concurrent calls
    expect(am.tryAcquireLock('buy:car-1')).toBe(true);
    expect(am.tryAcquireLock('buy:car-1')).toBe(false);
    am.releaseLock('buy:car-1');
    expect(am.tryAcquireLock('buy:car-1')).toBe(true);

    // FPS rolling stats
    for (let i = 0; i < 30; i++) am.recordFrame(1 / 60);
    const perf = am.getPerformanceStats();
    expect(perf.fps).toBeGreaterThanOrEqual(55);
    expect(perf.fps).toBeLessThanOrEqual(65);
  });

  it('reports genuine weighted progress, deduplicates fetches, and surfaces errors/retry in LoadingManager', async () => {
    const lm = new LoadingManager();
    lm.registerTasks([
      { id: 'engine', label: 'Engine', weight: 1 },
      { id: 'catalog', label: 'Catalog', weight: 3 },
    ]);
    expect(lm.getSnapshot().percent).toBe(0);
    expect(lm.getSnapshot().ready).toBe(false);

    lm.completeTask('engine');
    expect(lm.getSnapshot().percent).toBe(25);
    expect(lm.getSnapshot().ready).toBe(false);

    lm.updateTaskProgress('catalog', 0.5);
    expect(lm.getSnapshot().percent).toBe(63);
    expect(lm.getSnapshot().ready).toBe(false);

    // Never fakes 100% before completion
    lm.updateTaskProgress('catalog', 0.99);
    expect(lm.getSnapshot().percent).toBeLessThan(100);

    // Deduplicated concurrent loader shares a single execution
    let calls = 0;
    const loadFn = async () => {
      calls++;
      await Promise.resolve();
      return 'ok';
    };
    const [r1, r2] = await Promise.all([
      lm.runDeduped('car:hero', loadFn),
      lm.runDeduped('car:hero', loadFn),
    ]);
    expect(calls).toBe(1);
    expect(r1).toBe('ok');
    expect(r2).toBe('ok');
    expect(lm.getCachedKeys()).toContain('car:hero');

    // Error surfacing + retry recovery
    lm.failTask('catalog', 'Network timeout');
    expect(lm.getSnapshot().hasError).toBe(true);
    expect(lm.getSnapshot().ready).toBe(false);
    expect(lm.getSnapshot().errorMessage).toBe('Network timeout');
    expect(lm.getSnapshot().errorStageId).toBe('catalog');

    lm.completeTask('catalog');
    expect(lm.getSnapshot().hasError).toBe(false);
    expect(lm.getSnapshot().percent).toBe(100);
    await new Promise((r) => setTimeout(r, 140));
    expect(lm.getSnapshot().ready).toBe(true);
  });

  it('validates usernames, detects legacy defaults, and generates 100 unique collision-free usernames', () => {
    // Format validation
    expect(validateUsernameFormat('').valid).toBe(false);
    expect(validateUsernameFormat('ab').valid).toBe(false);
    expect(validateUsernameFormat('a'.repeat(21)).valid).toBe(false);
    expect(validateUsernameFormat('bad!name').valid).toBe(false);
    expect(validateUsernameFormat('Driver_01').valid).toBe(false);
    expect(validateUsernameFormat('admin').valid).toBe(false);

    const good = validateUsernameFormat('  Turbo_Racer 9  ');
    expect(good.valid).toBe(true);
    expect(good.sanitized).toBe('Turbo_Racer_9');

    // Legacy defaults detection
    expect(isLegacyDefaultUsername('Driver_01')).toBe(true);
    expect(isLegacyDefaultUsername('driver')).toBe(true);
    expect(isLegacyDefaultUsername('Guest')).toBe(true);
    expect(isLegacyDefaultUsername('')).toBe(true);
    expect(isLegacyDefaultUsername('ShadowRacer_4821')).toBe(false);

    // 100 consecutive players receive distinct case-insensitive valid usernames
    const taken = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const name = generateUniqueUsername(taken);
      const check = validateUsernameFormat(name);
      expect(check.valid).toBe(true);
      const key = normalizeUsernameKey(name);
      expect(taken.has(key)).toBe(false);
      taken.add(key);
    }
    expect(taken.size).toBe(100);
  });

  it('uses closer chase camera default, blur-free presets, and working Nitro physics (including touch one-thumb press)', () => {
    // Closer camera + blur-free defaults
    expect(DEFAULT_GRAPHICS_SETTINGS.chaseDistance).toBeCloseTo(6.8, 1);
    expect(DEFAULT_GRAPHICS_SETTINGS.motionBlur).toBe(false);
    expect(DEFAULT_GRAPHICS_SETTINGS.anisotropyLevel).toBe(16);

    for (const tier of ['low', 'medium', 'high', 'ultra'] as const) {
      const p = getPresetPatch(tier, false);
      expect(p.motionBlur).toBe(false);
      expect(p.anisotropyLevel).toBeGreaterThanOrEqual(4);
      expect(p.viewDistance).toBeGreaterThanOrEqual(0.8);
    }

    // Real Nitro physics test: Nitro button pressed with throttle=0 must still fire & accelerate!
    const sampler = buildTrackSampler(BUILTIN_TRACKS[0]);
    const carNormal = new VehiclePhysics();
    const carNos = new VehiclePhysics();
    carNormal.resetToGrid(sampler, 0);
    carNos.resetToGrid(sampler, 0);

    const dryWeather: WeatherSettings = {
      preset: 'clear',
      timeOfDay: 13,
      rain: 0,
      snow: 0,
      fog: 0,
      windSpeed: 5,
      windAngle: 0,
      trackTemp: 32,
      cloudCover: 0.1,
    };
    const stdAssists: PhysicsAssists = {
      abs: true,
      tcs: true,
      autoGear: true,
      laps: 3,
      aiOpponents: 3,
    };

    const baseControls = {
      throttle: 1,
      brake: 0,
      reverse: false,
      steer: 0,
      handbrake: false,
      nos: false,
      horn: false,
      shiftUp: false,
      shiftDown: false,
      reset: false,
    };
    const nosOnlyControls = { ...baseControls, throttle: 0, nos: true };

    for (let i = 0; i < 40; i++) {
      carNormal.step(1 / 60, baseControls, sampler, dryWeather, stdAssists, false);
      carNos.step(1 / 60, nosOnlyControls, sampler, dryWeather, stdAssists, false);
    }

    const speedNormal = Math.hypot(carNormal.vx, carNormal.vz);
    const speedNos = Math.hypot(carNos.vx, carNos.vz);
    expect(carNos.nosActive).toBe(true);
    expect(carNos.nos).toBeLessThan(100);
    expect(speedNos).toBeGreaterThan(speedNormal);

    // Releasing Nitro stops consumption and recharges smoothly
    const nosAtRelease = carNos.nos;
    for (let i = 0; i < 30; i++) {
      carNos.step(1 / 60, { ...baseControls, throttle: 0.5, nos: false }, sampler, dryWeather, stdAssists, false);
    }
    expect(carNos.nosActive).toBe(false);
    expect(carNos.nos).toBeGreaterThan(nosAtRelease);

    // Depleted Nitro refuses to activate
    carNos.nos = 0;
    carNos.step(1 / 60, nosOnlyControls, sampler, dryWeather, stdAssists, false);
    expect(carNos.nosActive).toBe(false);
  });

  it('upgrades cloned MeshStandardMaterial body paint to mirror-gloss MeshPhysicalMaterial while preserving matte, tires, and decals', () => {
    const grp = new THREE.Group();
    const stdPaint = new THREE.MeshStandardMaterial({
      name: 'Car_Body_Gloss_Red',
      color: new THREE.Color('#c8102e'),
      roughness: 0.22,
      metalness: 0.35,
    });
    const stdMatte = new THREE.MeshStandardMaterial({
      name: 'Car_Trim_Matte_Black',
      color: new THREE.Color('#18181b'),
      roughness: 0.78,
      metalness: 0.08,
    });
    const stdTire = new THREE.MeshStandardMaterial({
      name: 'Wheel_Tire_Rubber',
      color: new THREE.Color('#141414'),
      roughness: 0.85,
      metalness: 0.02,
    });
    const stdDecal = new THREE.MeshStandardMaterial({
      name: 'Racing_Decal_Number',
      color: new THREE.Color('#ffffff'),
      roughness: 0.25,
      metalness: 0.05,
    });

    const paintMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdPaint);
    paintMesh.name = 'Chassis_Body';
    const matteMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdMatte);
    matteMesh.name = 'Body_Diffuser_Matte';
    const tireMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdTire);
    tireMesh.name = 'FrontLeft_Tire';
    const decalMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdDecal);
    decalMesh.name = 'Livery_Sponsor_Decal';
    grp.add(paintMesh, matteMesh, tireMesh, decalMesh);

    const spec: CarModelSpec = {
      id: 'test-std-upgrade',
      name: 'Test Standard Upgrade',
      category: 'GT',
      sourceLabel: 'Test',
      format: 'glb',
      yawOffsetDeg: 0,
      scale: 1,
    };

    const res = vehicleRealismManager.enhanceVehicleObject(spec, grp, {
      cloneMaterials: true,
      persistReport: false,
    });

    const upgradedPaint = paintMesh.material as THREE.MeshPhysicalMaterial;
    expect(upgradedPaint).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(`#${upgradedPaint.color.getHexString()}`).toBe('#c8102e');
    expect(upgradedPaint.clearcoat).toBe(1);
    expect(upgradedPaint.clearcoatRoughness).toBeLessThanOrEqual(0.02);
    expect(upgradedPaint.ior).toBeGreaterThanOrEqual(1.54);
    expect(upgradedPaint.envMapIntensity).toBeGreaterThanOrEqual(2.4);

    const enhancedMatte = matteMesh.material as THREE.MeshStandardMaterial;
    expect(enhancedMatte.roughness).toBeGreaterThanOrEqual(0.66);

    const enhancedTire = tireMesh.material as THREE.MeshStandardMaterial;
    expect(enhancedTire.roughness).toBeGreaterThanOrEqual(0.75);

    // Original material snapshot restored cleanly on upgraded clone
    const snap = res.originalSnapshots.get(upgradedPaint);
    expect(snap).toBeDefined();
    upgradedPaint.roughness = 0.9;
    applyOriginalSnapshot(upgradedPaint, snap);
    expect(upgradedPaint.roughness).toBeCloseTo(0.22, 5);
    expect(`#${upgradedPaint.color.getHexString()}`).toBe('#c8102e');

    // Type-level check that ProceduralTextureSet exposes crisp foliageNormalMap
    const textureKeyCheck: keyof ProceduralTextureSet = 'foliageNormalMap';
    expect(textureKeyCheck).toBe('foliageNormalMap');

    paintMesh.geometry.dispose();
    matteMesh.geometry.dispose();
    tireMesh.geometry.dispose();
    decalMesh.geometry.dispose();
  });

  it('migrates legacy blurred saved profiles once via graphicsV2Migrated while keeping post-migration preferences', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: mockStorage },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: mockStorage,
    });

    try {
      store.set(
        'urdr-player-profile-v2',
        JSON.stringify({
          playerName: 'BlurTestRacer',
          credits: 5000,
          graphics: {
            quality: 'high',
            motionBlur: true,
            chaseDistance: 9.2,
          },
        })
      );

      const migrated = loadPlayerProfile();
      expect(migrated.graphicsV2Migrated).toBe(true);
      expect(migrated.graphics.motionBlur).toBe(false);
      expect(migrated.graphics.chaseDistance).toBeCloseTo(6.8, 1);
      expect(migrated.credits).toBe(5000);

      // Post-migration user change must be preserved on subsequent loads
      migrated.graphics.chaseDistance = 7.6;
      savePlayerProfile(migrated);
      const reloaded = loadPlayerProfile();
      expect(reloaded.graphics.chaseDistance).toBeCloseTo(7.6, 1);
      expect(reloaded.graphics.motionBlur).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevLocalStorage,
      });
    }
  });

  it('provides wider responsive steering lock across speeds and smooth caster return to center', () => {
    const sampler = buildTrackSampler(BUILTIN_TRACKS[0]);
    const weather: WeatherSettings = {
      preset: 'clear',
      timeOfDay: 14,
      rain: 0,
      snow: 0,
      fog: 0,
      cloudCover: 0.1,
      windSpeed: 0,
      windAngle: 0,
      trackTemp: 28,
    };
    const assists: PhysicsAssists = {
      abs: true,
      tcs: true,
      autoGear: true,
      aiOpponents: 0,
      laps: 1,
    };

    const phys = new VehiclePhysics();
    phys.resetToGrid(sampler, 0);
    const fx = Math.sin(phys.yaw);
    const fz = Math.cos(phys.yaw);

    // 1. Low speed (~30 km/h): should build generous ~0.58+ rad steering lock smoothly
    phys.vx = fx * 8.5;
    phys.vz = fz * 8.5;
    const baseSteerControls = {
      throttle: 0.4,
      brake: 0,
      reverse: false,
      steer: 1,
      handbrake: false,
      nos: false,
      horn: false,
      shiftUp: false,
      shiftDown: false,
      reset: false,
    };
    const startYawLow = phys.yaw;
    for (let i = 0; i < 30; i++) {
      phys.step(1 / 60, baseSteerControls, sampler, weather, assists, false, true);
    }
    expect(phys.steerAngle).toBeGreaterThan(0.54);
    expect(Math.abs(phys.yaw - startYawLow)).toBeGreaterThan(0.35);

    // 2. Smooth caster return to center when steer released
    for (let i = 0; i < 40; i++) {
      phys.step(
        1 / 60,
        { ...baseSteerControls, steer: 0 },
        sampler,
        weather,
        assists,
        false,
        true
      );
    }
    expect(Math.abs(phys.steerAngle)).toBeLessThan(0.05);

    // 3. High speed (~180 km/h = 50 m/s): retains decisive cornering authority (never starved to ~0.10 rad)
    phys.resetToGrid(sampler, 0);
    phys.vx = Math.sin(phys.yaw) * 50;
    phys.vz = Math.cos(phys.yaw) * 50;
    const startYawHigh = phys.yaw;
    for (let i = 0; i < 45; i++) {
      phys.step(1 / 60, { ...baseSteerControls, throttle: 0.9 }, sampler, weather, assists, false, true);
    }
    expect(phys.steerAngle).toBeGreaterThan(0.24);
    expect(Math.abs(phys.yaw - startYawHigh)).toBeGreaterThan(0.3);
  });

  it('tracks 7-stage race launch, asset counts, indeterminate fallback, and abort cancellation cleanly', () => {
    expect(RACE_LAUNCH_STAGES.map((s) => s.id)).toEqual([
      'init',
      'profile',
      'vehicles',
      'track',
      'environment',
      'prepare',
      'ready',
    ]);

    const lm = new LoadingManager();
    lm.registerTasks(RACE_LAUNCH_STAGES);
    lm.startTask('track', '4. LOADING RACING TRACK...', { completedItems: 2, totalItems: 8 });
    let snap = lm.getSnapshot();
    expect(snap.completedItems).toBe(2);
    expect(snap.totalItems).toBe(8);
    expect(snap.indeterminate).toBe(false);

    lm.startTask('environment', '5. LOADING ENVIRONMENT...', { indeterminate: true });
    snap = lm.getSnapshot();
    expect(snap.indeterminate).toBe(true);

    lm.cancelAll('Cancelled by racer');
    snap = lm.getSnapshot();
    expect(snap.cancelled).toBe(true);
    expect(snap.ready).toBe(false);
    expect(snap.indeterminate).toBe(false);
  });

  it('prevents double race launches and expires stuck locks automatically in NavigationManager and AnimationManager', async () => {
    const nav = new NavigationManager();
    const ctrl1 = nav.beginRaceLaunch('play-now');
    expect(ctrl1).not.toBeNull();
    // Duplicate PLAY click while launching must be rejected cleanly
    expect(nav.beginRaceLaunch('play-now')).toBeNull();

    // Cancelling aborts the signal and immediately unlocks future launches
    nav.cancelRaceLaunch();
    expect(ctrl1!.signal.aborted).toBe(true);
    expect(nav.getState().launchingRace).toBe(false);
    const ctrl2 = nav.beginRaceLaunch('retry');
    expect(ctrl2).not.toBeNull();
    nav.finishRaceLaunch();
    expect(nav.getState().launchingRace).toBe(false);

    // Action lock TTL auto-expires (clamped >= 200ms) so buttons never remain permanently frozen
    expect(nav.beginAction('select-car', 200)).toBe(true);
    expect(nav.beginAction('select-car', 200)).toBe(false);
    await new Promise((r) => setTimeout(r, 230));
    expect(nav.beginAction('select-car', 200)).toBe(true);
    nav.finishAction('select-car');

    // AnimationManager prefix lock cleanup + TTL auto-expiry
    const am = new AnimationManager();
    expect(am.tryAcquireLock('car:1', 250)).toBe(true);
    expect(am.tryAcquireLock('car:2', 250)).toBe(true);
    expect(am.tryAcquireLock('mode:drift', 250)).toBe(true);
    am.releaseLocksWithPrefix('car:');
    expect(am.isLocked('car:1')).toBe(false);
    expect(am.isLocked('car:2')).toBe(false);
    expect(am.isLocked('mode:drift')).toBe(true);
    await new Promise((r) => setTimeout(r, 280));
    expect(am.isLocked('mode:drift')).toBe(false);
  });

  it('steers front tires first, turns the front axle before the rear follows, and delivers smooth stutter-free Nitro boost', () => {
    const sampler = buildTrackSampler(BUILTIN_TRACKS[0]);
    const dryWeather: WeatherSettings = {
      preset: 'clear',
      timeOfDay: 13,
      rain: 0,
      snow: 0,
      fog: 0,
      windSpeed: 0,
      windAngle: 0,
      trackTemp: 30,
      cloudCover: 0.1,
    };
    const assists: PhysicsAssists = {
      abs: true,
      tcs: true,
      autoGear: true,
      laps: 3,
      aiOpponents: 0,
    };
    const neutral = {
      throttle: 0,
      brake: 0,
      reverse: false,
      steer: 0,
      handbrake: false,
      nos: false,
      horn: false,
      shiftUp: false,
      shiftDown: false,
      reset: false,
    };

    // 1) Stationary steering turns front tires without spinning chassis
    const parked = new VehiclePhysics();
    parked.x = 0;
    parked.z = 0;
    parked.yaw = 0;
    for (let i = 0; i < 12; i++) {
      parked.step(1 / 60, { ...neutral, steer: 1 }, sampler, dryWeather, assists, true);
    }
    expect(parked.steerAngle).toBeGreaterThan(0.2);
    expect(parked.yaw).toBeCloseTo(0, 5);

    // 2) Moving left turn-in: front tire pivots FIRST, nose swings left FIRST, rear follows behind
    const car = new VehiclePhysics();
    car.x = 0;
    car.z = 0;
    car.yaw = 0;
    car.vx = 0;
    car.vz = 18;
    const HALF_WB = 1.37;
    const startFrontX = car.x + Math.sin(car.yaw) * HALF_WB;
    const startRearX = car.x - Math.sin(car.yaw) * HALF_WB;

    // Early turn-in (first ~100ms)
    for (let i = 0; i < 6; i++) {
      car.step(1 / 60, { ...neutral, throttle: 0.4, steer: 1 }, sampler, dryWeather, assists, false, true);
    }
    const earlyFrontShift = (car.x + Math.sin(car.yaw) * HALF_WB) - startFrontX;
    const earlyRearShift = (car.x - Math.sin(car.yaw) * HALF_WB) - startRearX;
    expect(car.steerAngle).toBeGreaterThan(0.15);
    expect(car.yaw).toBeGreaterThan(0);
    // Front moves left significantly MORE than rear (no rigid center spin or tail kick outward)
    expect(earlyFrontShift).toBeGreaterThan(earlyRearShift);
    expect(Math.abs(earlyRearShift)).toBeLessThan(earlyFrontShift * 0.65);

    // Continued turn: rear axle smoothly follows the front into the left curve
    for (let i = 0; i < 36; i++) {
      car.step(1 / 60, { ...neutral, throttle: 0.5, steer: 1 }, sampler, dryWeather, assists, false, true);
    }
    const laterFrontShift = (car.x + Math.sin(car.yaw) * HALF_WB) - startFrontX;
    const laterRearShift = (car.x - Math.sin(car.yaw) * HALF_WB) - startRearX;
    expect(laterRearShift).toBeGreaterThan(0.3);
    expect(laterFrontShift).toBeGreaterThan(laterRearShift);

    // 3) Repeated Nitro toggle delivers monotonic, smooth forward speed without hitches or NaN
    const nosCar = new VehiclePhysics();
    nosCar.resetToGrid(sampler, 0);
    let prevSpeed = 0;
    for (let i = 0; i < 90; i++) {
      const nosOn = (i >= 15 && i < 45) || (i >= 60 && i < 85);
      nosCar.step(1 / 60, { ...neutral, throttle: 1, nos: nosOn }, sampler, dryWeather, assists, false);
      const speed = Math.hypot(nosCar.vx, nosCar.vz);
      expect(Number.isFinite(speed)).toBe(true);
      expect(speed).toBeGreaterThanOrEqual(prevSpeed - 0.15);
      prevSpeed = speed;
    }
    expect(prevSpeed).toBeGreaterThan(10);
  });
});

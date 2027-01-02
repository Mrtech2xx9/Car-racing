import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  buildPropInstanceCollider,
  detectMissingCollisionConfig,
  inferCollisionConfigFromObject,
  makeBoxCollider,
  makeCircleCollider,
  SpatialCollisionGrid,
  WorldCollider,
} from './collisionSystem';
import { VehiclePhysics } from './physics';
import { LoadingManager, NavigationManager, RACE_LAUNCH_STAGES } from './loadingManager';

describe('Open-World Spatial Collision System', () => {
  it('blocks a vehicle from passing through a solid house/building box and applies bounce/speed reduction', () => {
    const grid = new SpatialCollisionGrid(32);
    grid.rebuild([
      makeBoxCollider({
        id: 'house-1',
        minX: 10,
        maxX: 26,
        minZ: -7,
        maxZ: 7,
        category: 'house',
        label: 'Village Cottage',
      }),
    ]);

    const car = new VehiclePhysics();
    car.resetToPose(8, 0.08, 0, Math.PI / 2);
    const prevX = car.x;
    const prevZ = car.z;
    // Simulate forward motion into house box
    car.x = 12;
    car.vx = 22;
    car.vz = 0;

    const impact = car.resolveWorldColliders(grid, prevX, prevZ, 1.65, 1320);
    expect(impact).toBeGreaterThan(10);
    // Vehicle must stay strictly outside minX - carRadius (10 - 1.65 = 8.35)
    expect(car.x).toBeLessThanOrEqual(8.36);
    // Normal velocity should bounce backward (< 0)
    expect(car.vx).toBeLessThan(0);
  });

  it('prevents high-speed tunneling through thin walls, barriers, and streetlight poles', () => {
    const grid = new SpatialCollisionGrid(32);
    grid.rebuild([
      makeBoxCollider({
        id: 'thin-wall',
        minX: 10,
        maxX: 10.6,
        minZ: -10,
        maxZ: 10,
        category: 'wall',
      }),
      makeCircleCollider({
        id: 'pole-1',
        cx: 40,
        cz: 0,
        radius: 0.24,
        category: 'pole',
        collisionType: 'solid',
      }),
    ]);

    const car = new VehiclePhysics();
    car.resetToPose(4, 0.08, 0, Math.PI / 2);
    car.x = 18; // Huge single-step jump past the wall (14m leap!)
    car.vx = 95; // ~342 km/h

    const wallImpact = car.resolveWorldColliders(grid, 4, 0, 1.65, 1320);
    expect(wallImpact).toBeGreaterThan(50);
    expect(car.x).toBeLessThan(10);

    // Thin streetlight pole anti-tunneling
    car.resetToPose(34, 0.08, 0, Math.PI / 2);
    car.x = 46;
    car.vx = 85;
    const poleImpact = car.resolveWorldColliders(grid, 34, 0, 1.65, 1320);
    expect(poleImpact).toBeGreaterThan(40);
    expect(car.x).toBeLessThan(40);
  });

  it('blocks tree trunks only and lets vehicles pass freely through wide canopy area outside the trunk', () => {
    const trunk = makeCircleCollider({
      id: 'tree-1',
      cx: 0,
      cz: 0,
      radius: 0.5,
      category: 'tree',
      collisionType: 'tree',
      blocksCamera: false,
    });
    const grid = new SpatialCollisionGrid(32);
    grid.rebuild([trunk]);

    // Case 1: Under outer canopy (3.5m away from trunk center) — must pass freely!
    const carCanopy = new VehiclePhysics();
    carCanopy.resetToPose(-4, 0.08, 3.5, Math.PI / 2);
    carCanopy.x = 4;
    carCanopy.vx = 18;
    const canopyHit = carCanopy.resolveWorldColliders(grid, -4, 3.5, 1.65, 1320);
    expect(canopyHit).toBe(0);
    expect(carCanopy.x).toBeCloseTo(4, 2);

    // Case 2: Direct trunk impact — must block cleanly!
    const carTrunk = new VehiclePhysics();
    carTrunk.resetToPose(-4, 0.08, 0, Math.PI / 2);
    carTrunk.x = 0.5;
    carTrunk.vx = 20;
    const trunkHit = carTrunk.resolveWorldColliders(grid, -4, 0, 1.65, 1320);
    expect(trunkHit).toBeGreaterThan(10);
    expect(carTrunk.x).toBeLessThanOrEqual(-2.14);
  });

  it('lets vehicles brush through flexible bushes with soft slowdown and impact callback instead of hard blocking', () => {
    const grid = new SpatialCollisionGrid(32);
    grid.rebuild([
      makeCircleCollider({
        id: 'bush-0',
        cx: 5,
        cz: 0,
        radius: 1.1,
        category: 'bush',
        collisionType: 'flexible',
        dragFactor: 0.94,
        flexibleIndex: 0,
      }),
    ]);

    const onFlex = vi.fn();
    const car = new VehiclePhysics();
    car.resetToPose(2, 0.08, 0, Math.PI / 2);
    car.x = 5;
    car.vx = 20;

    const solidHit = car.resolveWorldColliders(grid, 2, 0, 1.65, 1320, onFlex);
    expect(solidHit).toBe(0);
    expect(onFlex).toHaveBeenCalledTimes(1);
    expect(car.vx).toBeLessThan(20);
    expect(car.vx).toBeGreaterThan(16);
    expect(car.x).toBeCloseTo(5, 2);
  });

  it('pushes out a vehicle embedded inside a solid building so it never gets permanently stuck', () => {
    const grid = new SpatialCollisionGrid(32);
    grid.rebuild([
      makeBoxCollider({
        id: 'stuck-box',
        minX: -10,
        maxX: 10,
        minZ: -10,
        maxZ: 10,
        category: 'building',
      }),
    ]);

    const car = new VehiclePhysics();
    car.resetToPose(8.5, 0.08, 0, 0);
    car.resolveWorldColliders(grid, 8.5, 0, 1.65, 1320);
    expect(car.x).toBeGreaterThanOrEqual(11.64);
  });

  it('auto-infers simplified GLB/GLTF collision shapes: trunk-only for trees, solid box for houses, cylinder for poles', () => {
    // Tree with narrow trunk mesh + wide canopy mesh
    const treeGroup = new THREE.Group();
    const trunkMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 6), new THREE.MeshBasicMaterial());
    trunkMesh.name = 'Oak_Trunk';
    const canopyMesh = new THREE.Mesh(new THREE.SphereGeometry(4.2), new THREE.MeshBasicMaterial());
    canopyMesh.name = 'Oak_Leaves_Canopy';
    canopyMesh.position.y = 7;
    treeGroup.add(trunkMesh, canopyMesh);

    const treeSpec = inferCollisionConfigFromObject(treeGroup, 't1', 'tree', 'Oak Tree');
    expect(treeSpec.collisionType).toBe('tree');
    expect(treeSpec.shape).toBe('cylinder');
    expect(treeSpec.radius).toBeLessThan(1.0); // Much smaller than 4.2m canopy!

    // House GLB
    const houseGroup = new THREE.Group();
    const houseMesh = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 10), new THREE.MeshBasicMaterial());
    houseGroup.add(houseMesh);
    const houseSpec = inferCollisionConfigFromObject(houseGroup, 'h1', 'house', 'Villa');
    expect(houseSpec.collisionType).toBe('solid');
    expect(houseSpec.shape).toBe('box');
    const houseCol = buildPropInstanceCollider(houseSpec, 'inst-1', 50, 0, 50, 0, 1);
    expect(houseCol).not.toBeNull();
    expect(houseCol?.blocksCamera).toBe(true);

    // Streetlight GLB
    const lampGroup = new THREE.Group();
    lampGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 8), new THREE.MeshBasicMaterial()));
    const lampSpec = inferCollisionConfigFromObject(lampGroup, 'l1', 'streetlight', 'City Lamp');
    expect(lampSpec.collisionType).toBe('solid');
    expect(lampSpec.shape).toBe('cylinder');

    // Bush (flexible)
    const bushGroup = new THREE.Group();
    bushGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.1), new THREE.MeshBasicMaterial()));
    const bushSpec = inferCollisionConfigFromObject(bushGroup, 'b1', 'nature', 'Roadside Bush');
    expect(bushSpec.collisionType).toBe('flexible');

    expect(detectMissingCollisionConfig({ kind: 'house' })).toBe(true);
    expect(detectMissingCollisionConfig({ kind: 'house', collisionType: 'solid', collisionShape: 'box' })).toBe(false);
  });

  it('camera anti-clipping spatial ray ignores trees and flexible bushes while clipping solid buildings', () => {
    const grid = new SpatialCollisionGrid(32);
    const list: WorldCollider[] = [
      makeCircleCollider({ id: 't', cx: 5, cz: 0, radius: 0.5, category: 'tree', collisionType: 'tree' }),
      makeCircleCollider({ id: 'b', cx: 8, cz: 0, radius: 1.2, category: 'bush', collisionType: 'flexible' }),
      makeBoxCollider({ id: 'w', minX: 12, maxX: 16, minZ: -5, maxZ: 5, category: 'building' }),
    ];
    grid.rebuild(list);

    const tHit = grid.queryCameraRayClosestT(0, 0, 20, 0, 0.65);
    expect(tHit).toBeGreaterThan(0.5);
    expect(tHit).toBeLessThan(0.65);
  });
});

describe('LoadingManager & NavigationManager Anti-Freeze Guarantees', () => {
  it('never reports 100% until final ready stage completes and recovers cleanly on error + reset', () => {
    const mgr = new LoadingManager();
    mgr.registerTasks(RACE_LAUNCH_STAGES);
    for (const s of RACE_LAUNCH_STAGES) {
      if (s.id === 'ready') continue;
      mgr.startTask(s.id);
      mgr.completeTask(s.id);
    }
    const beforeReady = mgr.getSnapshot();
    expect(beforeReady.ready).toBe(false);
    expect(beforeReady.percent).toBeLessThanOrEqual(99);

    mgr.startTask('ready');
    mgr.completeTask('ready');
    expect(mgr.getSnapshot().percent).toBe(100);
    // delayedReady intentionally holds ready=false until grace window elapses
    expect(mgr.getSnapshot().ready).toBe(false);

    // Error & reset recovery
    mgr.registerTasks(RACE_LAUNCH_STAGES);
    mgr.startTask('track');
    mgr.failTask('track', 'Network error loading circuit');
    expect(mgr.getSnapshot().hasError).toBe(true);
    expect(mgr.getSnapshot().errorStageId).toBe('track');
    mgr.resetAll();
    expect(mgr.getSnapshot().hasError).toBe(false);
  });

  it('prevents duplicate concurrent race launches and restores controls after cancel/finish', () => {
    const nav = new NavigationManager();
    const first = nav.beginRaceLaunch('quick_race');
    const duplicate = nav.beginRaceLaunch('quick_race');
    expect(first).not.toBeNull();
    expect(duplicate).toBeNull();
    expect(nav.isActionPending('race-launch')).toBe(true);

    nav.cancelRaceLaunch();
    expect(first?.signal.aborted).toBe(true);
    expect(nav.isActionPending('race-launch')).toBe(false);

    const retry = nav.beginRaceLaunch('quick_race');
    expect(retry).not.toBeNull();
    nav.finishRaceLaunch();
    expect(nav.isActionPending('race-launch')).toBe(false);
  });
});

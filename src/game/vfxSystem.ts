import * as THREE from 'three';
import { BiomeId, GraphicsQuality } from './types';

const MAX_SPARKS = 180;
const MAX_DEBRIS = 96;
const MAX_GLASS = 64;
const MAX_FLAMES = 48;
const MAX_EMBERS = 90;
const MAX_LEAVES = 110;
const MAX_POLLEN = 120;

const QUALITY_SCALE: Record<GraphicsQuality, number> = {
  low: 0.35,
  medium: 0.65,
  high: 1.0,
  ultra: 1.35,
};

const _dummy = new THREE.Object3D();
const _vel = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _col = new THREE.Color();
const _col2 = new THREE.Color();
const _darkDebrisCol = new THREE.Color(0x27272a);

interface PoolArrays {
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  rx: Float32Array;
  ry: Float32Array;
  rz: Float32Array;
  av: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  size: Float32Array;
  cursor: number;
}

function makePool(cap: number): PoolArrays {
  return {
    px: new Float32Array(cap),
    py: new Float32Array(cap),
    pz: new Float32Array(cap),
    vx: new Float32Array(cap),
    vy: new Float32Array(cap),
    vz: new Float32Array(cap),
    rx: new Float32Array(cap),
    ry: new Float32Array(cap),
    rz: new Float32Array(cap),
    av: new Float32Array(cap),
    life: new Float32Array(cap),
    maxLife: new Float32Array(cap),
    size: new Float32Array(cap),
    cursor: 0,
  };
}

/**
 * Unified GPU-instanced advanced VFX system for real-world racing physics:
 * - Velocity-aligned HDR collision sparks (with gravity & asphalt bounce)
 * - Solid tumbling collision debris & gravel chips (with bounce restitution)
 * - Glittering shattered glass shards
 * - Damaged engine fire flames, rising glowing embers & dynamic flickering PointLight
 * - Ambient biome-aware falling leaves & sunlit floating wind dust / pollen motes
 */
export class EnvironmentalVfxSystem {
  public readonly group = new THREE.Group();
  public readonly fireLight: THREE.PointLight;

  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly glassMesh: THREE.InstancedMesh;
  private readonly flameMesh: THREE.InstancedMesh;
  private readonly emberMesh: THREE.InstancedMesh;
  private readonly leafMesh: THREE.InstancedMesh;
  private readonly pollenMesh: THREE.InstancedMesh;

  private readonly sparks = makePool(MAX_SPARKS);
  private readonly debris = makePool(MAX_DEBRIS);
  private readonly glass = makePool(MAX_GLASS);
  private readonly flames = makePool(MAX_FLAMES);
  private readonly embers = makePool(MAX_EMBERS);
  private readonly leaves = makePool(MAX_LEAVES);
  private readonly pollen = makePool(MAX_POLLEN);

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  private qualityScale = 1.0;
  private isSoftwareGl: boolean;
  private biome: BiomeId = 'grandprix';
  private fireEmitAcc = 0;
  private emberEmitAcc = 0;
  private elapsed = 0;
  private leavesSeeded = false;
  private pollenSeeded = false;
  private sparksActive = false;
  private debrisActive = false;
  private glassActive = false;
  private flamesActive = false;
  private embersActive = false;

  constructor(isSoftwareGl = false) {
    this.isSoftwareGl = isSoftwareGl;

    // 1. Velocity-stretched metallic collision sparks (HDR additive bloom!)
    const sparkGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.42, 0.055));
    const sparkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.6, 2.1, 0.55),
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    this.group.add(this.sparkMesh);

    // 2. Tumbling collision debris & off-road gravel chips
    const debrisGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.085, 0));
    const debrisMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.28,
      })
    );
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisMesh.frustumCulled = false;
    this.group.add(this.debrisMesh);

    // 3. Broken glass shards (reflective bright cyan-white flat triangles)
    const glassGeo = this.trackGeo(new THREE.ConeGeometry(0.075, 0.14, 3));
    glassGeo.scale(1.0, 1.0, 0.16);
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdff6ff,
        emissive: 0x67b8d6,
        emissiveIntensity: 0.35,
        roughness: 0.06,
        metalness: 0.85,
        transparent: true,
        opacity: 0.82,
      })
    );
    this.glassMesh = new THREE.InstancedMesh(glassGeo, glassMat, MAX_GLASS);
    this.glassMesh.frustumCulled = false;
    this.group.add(this.glassMesh);

    // 4. Engine damage flames (additive HDR orange-gold flickering tongues)
    const flameGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.26, 0));
    const flameMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.flameMesh = new THREE.InstancedMesh(flameGeo, flameMat, MAX_FLAMES);
    this.flameMesh.frustumCulled = false;
    this.group.add(this.flameMesh);

    // 5. Rising glowing embers from damaged engine
    const emberGeo = this.trackGeo(new THREE.OctahedronGeometry(0.042, 0));
    const emberMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.2, 1.25, 0.25),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.emberMesh = new THREE.InstancedMesh(emberGeo, emberMat, MAX_EMBERS);
    this.emberMesh.frustumCulled = false;
    this.group.add(this.emberMesh);

    // Dynamic orange fire light beneath burning hood
    this.fireLight = new THREE.PointLight(0xff7a22, 0, 14, 1.8);
    this.group.add(this.fireLight);

    // 6. Biome-aware fluttering falling leaves
    const leafGeo = this.trackGeo(new THREE.PlaneGeometry(0.28, 0.16));
    const leafMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.82,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
    );
    this.leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, MAX_LEAVES);
    this.leafMesh.frustumCulled = false;
    this.group.add(this.leafMesh);

    // 7. Sunlit ambient floating wind dust & golden pollen motes
    const pollenGeo = this.trackGeo(new THREE.OctahedronGeometry(0.045, 0));
    const pollenMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff0c4,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.pollenMesh = new THREE.InstancedMesh(pollenGeo, pollenMat, MAX_POLLEN);
    this.pollenMesh.frustumCulled = false;
    this.group.add(this.pollenMesh);

    this.hideAll();
    this.setQuality('high');
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private hideAll(): void {
    _dummy.position.set(0, -200, 0);
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();
    for (const [mesh, cap] of [
      [this.sparkMesh, MAX_SPARKS],
      [this.debrisMesh, MAX_DEBRIS],
      [this.glassMesh, MAX_GLASS],
      [this.flameMesh, MAX_FLAMES],
      [this.emberMesh, MAX_EMBERS],
      [this.leafMesh, MAX_LEAVES],
      [this.pollenMesh, MAX_POLLEN],
    ] as const) {
      for (let i = 0; i < cap; i++) mesh.setMatrixAt(i, _dummy.matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public setQuality(quality: GraphicsQuality): void {
    const raw = QUALITY_SCALE[quality] ?? 1.0;
    this.qualityScale = this.isSoftwareGl ? Math.min(0.6, raw) : raw;
    this.leafMesh.count = Math.min(MAX_LEAVES, Math.round(78 * this.qualityScale));
    this.pollenMesh.count = Math.min(MAX_POLLEN, Math.round(88 * this.qualityScale));
  }

  public setBiome(biome: BiomeId): void {
    this.biome = biome;
    const palette =
      biome === 'desert'
        ? [0xd9b37c, 0xc29863, 0xa87d4f]
        : biome === 'alpine'
          ? [0xe2ecf5, 0x7c9c6b, 0x9e7c52]
          : biome === 'forest'
            ? [0x588235, 0x7c9c3d, 0xb56d2a, 0xd49a2c]
            : [0x6b9444, 0xc28a32, 0x4c7a36];
    for (let i = 0; i < MAX_LEAVES; i++) {
      _col.setHex(palette[i % palette.length]);
      this.leafMesh.setColorAt(i, _col);
    }
    if (this.leafMesh.instanceColor) this.leafMesh.instanceColor.needsUpdate = true;
    this.leavesSeeded = false;
  }

  public clear(): void {
    for (const p of [this.sparks, this.debris, this.glass, this.flames, this.embers]) {
      p.life.fill(0);
      p.maxLife.fill(0);
    }
    this.fireLight.intensity = 0;
    this.leavesSeeded = false;
    this.pollenSeeded = false;
  }

  /** Emits metal-on-metal / scrape sparks, tumbling debris & broken glass shards on vehicle impact. */
  public emitCollision(
    x: number,
    y: number,
    z: number,
    baseVx: number,
    baseVz: number,
    intensity: number,
    carColorHex = '#e11d2a'
  ): void {
    const k = Math.max(0.2, Math.min(1.6, intensity));
    const sparkCount = Math.min(28, Math.round((8 + k * 14) * this.qualityScale));
    for (let i = 0; i < sparkCount; i++) {
      const idx = this.sparks.cursor;
      this.sparks.cursor = (idx + 1) % MAX_SPARKS;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * (9.5 * k);
      this.sparks.px[idx] = x + (Math.random() - 0.5) * 0.9;
      this.sparks.py[idx] = Math.max(0.18, y + Math.random() * 0.65);
      this.sparks.pz[idx] = z + (Math.random() - 0.5) * 0.9;
      this.sparks.vx[idx] = baseVx * 0.35 + Math.cos(ang) * spd;
      this.sparks.vy[idx] = 2.6 + Math.random() * (5.2 * k);
      this.sparks.vz[idx] = baseVz * 0.35 + Math.sin(ang) * spd;
      this.sparks.life[idx] = 0.001;
      this.sparks.maxLife[idx] = 0.32 + Math.random() * 0.42;
      this.sparks.size[idx] = 0.75 + Math.random() * 0.9;
    }
    if (sparkCount > 0) this.sparksActive = true;

    const debrisCount = Math.min(16, Math.round((3 + k * 8) * this.qualityScale));
    _col2.set(carColorHex);
    for (let i = 0; i < debrisCount; i++) {
      const idx = this.debris.cursor;
      this.debris.cursor = (idx + 1) % MAX_DEBRIS;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * (6.5 * k);
      this.debris.px[idx] = x + (Math.random() - 0.5) * 1.1;
      this.debris.py[idx] = Math.max(0.25, y + Math.random() * 0.8);
      this.debris.pz[idx] = z + (Math.random() - 0.5) * 1.1;
      this.debris.vx[idx] = baseVx * 0.4 + Math.cos(ang) * spd;
      this.debris.vy[idx] = 2.8 + Math.random() * 4.5;
      this.debris.vz[idx] = baseVz * 0.4 + Math.sin(ang) * spd;
      this.debris.av[idx] = (Math.random() - 0.5) * 14;
      this.debris.life[idx] = 0.001;
      this.debris.maxLife[idx] = 1.2 + Math.random() * 1.1;
      this.debris.size[idx] = 0.65 + Math.random() * 1.25;
      _col.copy(i % 2 === 0 ? _col2 : _darkDebrisCol);
      this.debrisMesh.setColorAt(idx, _col);
    }
    if (debrisCount > 0) {
      this.debrisActive = true;
      if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    }

    if (k > 0.45) {
      const glassCount = Math.min(14, Math.round((3 + k * 7) * this.qualityScale));
      for (let i = 0; i < glassCount; i++) {
        const idx = this.glass.cursor;
        this.glass.cursor = (idx + 1) % MAX_GLASS;
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.8 + Math.random() * 5.8;
        this.glass.px[idx] = x + (Math.random() - 0.5) * 0.8;
        this.glass.py[idx] = Math.max(0.65, y + 0.45 + Math.random() * 0.5);
        this.glass.pz[idx] = z + (Math.random() - 0.5) * 0.8;
        this.glass.vx[idx] = baseVx * 0.35 + Math.cos(ang) * spd;
        this.glass.vy[idx] = 2.2 + Math.random() * 3.8;
        this.glass.vz[idx] = baseVz * 0.35 + Math.sin(ang) * spd;
        this.glass.av[idx] = (Math.random() - 0.5) * 18;
        this.glass.life[idx] = 0.001;
        this.glass.maxLife[idx] = 1.0 + Math.random() * 0.85;
        this.glass.size[idx] = 0.8 + Math.random() * 0.9;
      }
      if (glassCount > 0) this.glassActive = true;
    }
  }

  /** Kicks up small solid gravel / dirt / grass / water-splash clods behind tires. */
  public emitSurfaceChips(
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    surface: 'gravel' | 'grass' | 'sand' | 'water' | 'snow'
  ): void {
    const idx = this.debris.cursor;
    this.debris.cursor = (idx + 1) % MAX_DEBRIS;
    this.debris.px[idx] = x + (Math.random() - 0.5) * 0.35;
    this.debris.py[idx] = Math.max(0.14, y + 0.12);
    this.debris.pz[idx] = z + (Math.random() - 0.5) * 0.35;
    this.debris.vx[idx] = vx * 0.22 + (Math.random() - 0.5) * 2.8;
    this.debris.vy[idx] = surface === 'water' ? 2.4 + Math.random() * 3.1 : 1.6 + Math.random() * 2.6;
    this.debris.vz[idx] = vz * 0.22 + (Math.random() - 0.5) * 2.8;
    this.debris.av[idx] = (Math.random() - 0.5) * 12;
    this.debris.life[idx] = 0.001;
    this.debris.maxLife[idx] = surface === 'water' ? 0.38 + Math.random() * 0.28 : 0.55 + Math.random() * 0.45;
    this.debris.size[idx] =
      surface === 'sand' ? 0.32 : surface === 'water' ? 0.36 + Math.random() * 0.28 : 0.48 + Math.random() * 0.35;
    const hex =
      surface === 'grass'
        ? 0x456b2e
        : surface === 'sand'
          ? 0xc29e67
          : surface === 'water'
            ? 0xdbeafe
            : surface === 'snow'
              ? 0xf1f5f9
              : 0x6b6661;
    _col.setHex(hex);
    this.debrisMesh.setColorAt(idx, _col);
    this.debrisActive = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  /** Emits flickering engine hood flames, glowing embers & updates dynamic orange PointLight. */
  public updateEngineFire(
    dt: number,
    active: boolean,
    severity: number,
    hx: number,
    hy: number,
    hz: number,
    vx: number,
    vz: number
  ): void {
    if (!active || severity <= 0.02) {
      this.fireLight.intensity *= Math.max(0, 1 - dt * 8);
      return;
    }

    this.fireLight.position.set(hx, hy + 0.45, hz);
    const flicker = 0.78 + Math.sin(this.elapsed * 32) * 0.14 + Math.cos(this.elapsed * 47) * 0.1;
    this.fireLight.intensity = (this.isSoftwareGl ? 0 : 12 * severity * flicker);

    this.fireEmitAcc += (14 + severity * 26) * this.qualityScale * dt;
    const nf = Math.floor(this.fireEmitAcc);
    if (nf > 0) {
      this.fireEmitAcc -= nf;
      for (let i = 0; i < nf; i++) {
        const idx = this.flames.cursor;
        this.flames.cursor = (idx + 1) % MAX_FLAMES;
        this.flames.px[idx] = hx + (Math.random() - 0.5) * 0.55;
        this.flames.py[idx] = hy + Math.random() * 0.18;
        this.flames.pz[idx] = hz + (Math.random() - 0.5) * 0.55;
        this.flames.vx[idx] = vx * 0.45 + (Math.random() - 0.5) * 0.8;
        this.flames.vy[idx] = 1.8 + Math.random() * 2.1;
        this.flames.vz[idx] = vz * 0.45 + (Math.random() - 0.5) * 0.8;
        this.flames.life[idx] = 0.001;
        this.flames.maxLife[idx] = 0.24 + Math.random() * 0.2;
        this.flames.size[idx] = 0.6 + severity * 0.65;
        // Hot yellow-white core transitioning to deep orange-red
        _col.setRGB(3.1, 1.3 + Math.random() * 1.4, 0.22);
        this.flameMesh.setColorAt(idx, _col);
      }
      this.flamesActive = true;
      if (this.flameMesh.instanceColor) this.flameMesh.instanceColor.needsUpdate = true;
    }

    this.emberEmitAcc += (8 + severity * 18) * this.qualityScale * dt;
    const ne = Math.floor(this.emberEmitAcc);
    if (ne > 0) {
      this.emberEmitAcc -= ne;
      for (let i = 0; i < ne; i++) {
        const idx = this.embers.cursor;
        this.embers.cursor = (idx + 1) % MAX_EMBERS;
        this.embers.px[idx] = hx + (Math.random() - 0.5) * 0.6;
        this.embers.py[idx] = hy + 0.15;
        this.embers.pz[idx] = hz + (Math.random() - 0.5) * 0.6;
        this.embers.vx[idx] = vx * 0.35 + (Math.random() - 0.5) * 2.2;
        this.embers.vy[idx] = 2.6 + Math.random() * 3.2;
        this.embers.vz[idx] = vz * 0.35 + (Math.random() - 0.5) * 2.2;
        this.embers.life[idx] = 0.001;
        this.embers.maxLife[idx] = 0.65 + Math.random() * 0.7;
        this.embers.size[idx] = 0.75 + Math.random() * 0.85;
      }
      this.embersActive = true;
    }
  }

  public update(
    dt: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    windX: number,
    windZ: number,
    rainAmount: number,
    snowAmount: number,
    dayAmount: number
  ): void {
    this.elapsed += dt;
    const t = this.elapsed;

    // 1. Update Sparks (skip loop & GPU upload when idle)
    if (this.sparksActive) {
      let alive = 0;
      for (let i = 0; i < MAX_SPARKS; i++) {
        const ml = this.sparks.maxLife[i];
        if (ml <= 0) continue;
        this.sparks.life[i] += dt;
        if (this.sparks.life[i] >= ml) {
          this.sparks.maxLife[i] = 0;
          _dummy.position.set(0, -200, 0);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        alive++;
        this.sparks.vy[i] -= 18.5 * dt;
        this.sparks.vx[i] *= Math.exp(-1.1 * dt);
        this.sparks.vz[i] *= Math.exp(-1.1 * dt);
        this.sparks.px[i] += this.sparks.vx[i] * dt;
        this.sparks.py[i] += this.sparks.vy[i] * dt;
        this.sparks.pz[i] += this.sparks.vz[i] * dt;
        if (this.sparks.py[i] < 0.06) {
          this.sparks.py[i] = 0.06;
          this.sparks.vy[i] = Math.abs(this.sparks.vy[i]) * 0.48;
          this.sparks.vx[i] *= 0.82;
          this.sparks.vz[i] *= 0.82;
        }
        const u = 1 - this.sparks.life[i] / ml;
        _vel.set(this.sparks.vx[i], this.sparks.vy[i], this.sparks.vz[i]);
        const spd = _vel.length();
        if (spd > 0.05) {
          _vel.divideScalar(spd);
          _quat.setFromUnitVectors(_up, _vel);
        } else {
          _quat.identity();
        }
        _dummy.position.set(this.sparks.px[i], this.sparks.py[i], this.sparks.pz[i]);
        _dummy.quaternion.copy(_quat);
        const s = this.sparks.size[i] * u;
        _dummy.scale.set(s * 0.9, s * (1.0 + Math.min(2.8, spd * 0.16)), s * 0.9);
        _dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      this.sparksActive = alive > 0;
    }

    // 2. Update Solid Debris, Gravel & Water Splash Chips
    if (this.debrisActive) {
      let alive = 0;
      for (let i = 0; i < MAX_DEBRIS; i++) {
        const ml = this.debris.maxLife[i];
        if (ml <= 0) continue;
        this.debris.life[i] += dt;
        if (this.debris.life[i] >= ml) {
          this.debris.maxLife[i] = 0;
          _dummy.position.set(0, -200, 0);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.debrisMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        alive++;
        this.debris.vy[i] -= 19.5 * dt;
        this.debris.px[i] += this.debris.vx[i] * dt;
        this.debris.py[i] += this.debris.vy[i] * dt;
        this.debris.pz[i] += this.debris.vz[i] * dt;
        this.debris.rx[i] += this.debris.av[i] * dt;
        this.debris.ry[i] += this.debris.av[i] * 0.7 * dt;
        if (this.debris.py[i] < 0.08) {
          this.debris.py[i] = 0.08;
          this.debris.vy[i] = Math.abs(this.debris.vy[i]) * 0.36;
          this.debris.vx[i] *= 0.74;
          this.debris.vz[i] *= 0.74;
          this.debris.av[i] *= 0.72;
        }
        const u = 1 - this.debris.life[i] / ml;
        const sc = this.debris.size[i] * Math.min(1, u * 3.0);
        _dummy.position.set(this.debris.px[i], this.debris.py[i], this.debris.pz[i]);
        _dummy.rotation.set(this.debris.rx[i], this.debris.ry[i], 0);
        _dummy.scale.setScalar(sc);
        _dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      this.debrisActive = alive > 0;
    }

    // 3. Update Broken Glass Shards
    if (this.glassActive) {
      let alive = 0;
      for (let i = 0; i < MAX_GLASS; i++) {
        const ml = this.glass.maxLife[i];
        if (ml <= 0) continue;
        this.glass.life[i] += dt;
        if (this.glass.life[i] >= ml) {
          this.glass.maxLife[i] = 0;
          _dummy.position.set(0, -200, 0);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.glassMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        alive++;
        this.glass.vy[i] -= 17.0 * dt;
        this.glass.px[i] += this.glass.vx[i] * dt;
        this.glass.py[i] += this.glass.vy[i] * dt;
        this.glass.pz[i] += this.glass.vz[i] * dt;
        this.glass.rx[i] += this.glass.av[i] * dt;
        this.glass.rz[i] += this.glass.av[i] * 0.8 * dt;
        if (this.glass.py[i] < 0.06) {
          this.glass.py[i] = 0.06;
          this.glass.vy[i] = Math.abs(this.glass.vy[i]) * 0.32;
          this.glass.vx[i] *= 0.65;
          this.glass.vz[i] *= 0.65;
        }
        const u = 1 - this.glass.life[i] / ml;
        _dummy.position.set(this.glass.px[i], this.glass.py[i], this.glass.pz[i]);
        _dummy.rotation.set(this.glass.rx[i], 0, this.glass.rz[i]);
        _dummy.scale.setScalar(this.glass.size[i] * Math.min(1, u * 2.5));
        _dummy.updateMatrix();
        this.glassMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.glassMesh.instanceMatrix.needsUpdate = true;
      this.glassActive = alive > 0;
    }

    // 4. Update Engine Flames
    if (this.flamesActive) {
      let alive = 0;
      for (let i = 0; i < MAX_FLAMES; i++) {
        const ml = this.flames.maxLife[i];
        if (ml <= 0) continue;
        this.flames.life[i] += dt;
        if (this.flames.life[i] >= ml) {
          this.flames.maxLife[i] = 0;
          _dummy.position.set(0, -200, 0);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.flameMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        alive++;
        const u = this.flames.life[i] / ml;
        this.flames.px[i] += this.flames.vx[i] * dt + Math.sin(t * 14 + i) * dt * 0.6;
        this.flames.py[i] += this.flames.vy[i] * dt;
        this.flames.pz[i] += this.flames.vz[i] * dt + Math.cos(t * 12 + i) * dt * 0.6;
        const sc = this.flames.size[i] * (0.65 + u * 0.9) * (1 - u * 0.72);
        _dummy.position.set(this.flames.px[i], this.flames.py[i], this.flames.pz[i]);
        _dummy.rotation.set(t * 4 + i, t * 5, 0);
        _dummy.scale.set(sc * 0.85, sc * 1.45, sc * 0.85);
        _dummy.updateMatrix();
        this.flameMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.flameMesh.instanceMatrix.needsUpdate = true;
      this.flamesActive = alive > 0;
    }

    // 5. Update Rising Glowing Embers
    if (this.embersActive) {
      let alive = 0;
      for (let i = 0; i < MAX_EMBERS; i++) {
        const ml = this.embers.maxLife[i];
        if (ml <= 0) continue;
        this.embers.life[i] += dt;
        if (this.embers.life[i] >= ml) {
          this.embers.maxLife[i] = 0;
          _dummy.position.set(0, -200, 0);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.emberMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        alive++;
        const u = this.embers.life[i] / ml;
        this.embers.vx[i] += (Math.sin(t * 5 + i * 1.7) * 2.4 + windX * 0.6) * dt;
        this.embers.vz[i] += (Math.cos(t * 4.5 + i * 2.1) * 2.4 + windZ * 0.6) * dt;
        this.embers.px[i] += this.embers.vx[i] * dt;
        this.embers.py[i] += this.embers.vy[i] * dt;
        this.embers.pz[i] += this.embers.vz[i] * dt;
        _dummy.position.set(this.embers.px[i], this.embers.py[i], this.embers.pz[i]);
        _dummy.rotation.set(t * 6, i, 0);
        _dummy.scale.setScalar(this.embers.size[i] * (1 - u));
        _dummy.updateMatrix();
        this.emberMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.emberMesh.instanceMatrix.needsUpdate = true;
      this.embersActive = alive > 0;
    }

    // 6. Ambient Falling Fluttering Leaves (follows player box!)
    const showLeaves = this.biome !== 'metro' && snowAmount < 0.5;
    this.leafMesh.visible = showLeaves;
    if (showLeaves) {
      const span = 56;
      const half = span * 0.5;
      const activeLeaves = this.leafMesh.count;
      if (!this.leavesSeeded) {
        this.leavesSeeded = true;
        for (let i = 0; i < MAX_LEAVES; i++) {
          this.leaves.px[i] = anchorX + (Math.random() - 0.5) * span;
          this.leaves.py[i] = anchorY + 0.5 + Math.random() * 16;
          this.leaves.pz[i] = anchorZ + (Math.random() - 0.5) * span;
          this.leaves.rx[i] = Math.random() * Math.PI * 2;
          this.leaves.ry[i] = Math.random() * Math.PI * 2;
          this.leaves.size[i] = 0.75 + Math.random() * 0.75;
        }
      }
      const rainBoost = 1.0 + rainAmount * 1.4;
      for (let i = 0; i < activeLeaves; i++) {
        this.leaves.px[i] += (windX * 0.75 + Math.sin(t * 1.8 + i) * 0.85) * dt;
        this.leaves.pz[i] += (windZ * 0.75 + Math.cos(t * 1.5 + i * 0.7) * 0.85) * dt;
        this.leaves.py[i] -= (0.95 + (i % 5) * 0.16) * rainBoost * dt;
        this.leaves.rx[i] += (1.6 + (i % 3) * 0.5) * dt;
        this.leaves.ry[i] += (1.1 + (i % 4) * 0.35) * dt;

        if (this.leaves.py[i] < anchorY + 0.15) this.leaves.py[i] = anchorY + 16;
        if (this.leaves.px[i] - anchorX > half) this.leaves.px[i] -= span;
        else if (this.leaves.px[i] - anchorX < -half) this.leaves.px[i] += span;
        if (this.leaves.pz[i] - anchorZ > half) this.leaves.pz[i] -= span;
        else if (this.leaves.pz[i] - anchorZ < -half) this.leaves.pz[i] += span;

        _dummy.position.set(this.leaves.px[i], this.leaves.py[i], this.leaves.pz[i]);
        _dummy.rotation.set(this.leaves.rx[i], this.leaves.ry[i], Math.sin(t * 2.5 + i) * 0.6);
        _dummy.scale.setScalar(this.leaves.size[i]);
        _dummy.updateMatrix();
        this.leafMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.leafMesh.instanceMatrix.needsUpdate = true;
    }

    // 7. Ambient Sunlit Floating Wind Dust / Golden Pollen Motes
    const showPollen = rainAmount < 0.35 && dayAmount > 0.18;
    this.pollenMesh.visible = showPollen;
    if (showPollen) {
      const span = 42;
      const half = span * 0.5;
      const activePollen = this.pollenMesh.count;
      if (!this.pollenSeeded) {
        this.pollenSeeded = true;
        for (let i = 0; i < MAX_POLLEN; i++) {
          this.pollen.px[i] = anchorX + (Math.random() - 0.5) * span;
          this.pollen.py[i] = anchorY + 0.4 + Math.random() * 8.5;
          this.pollen.pz[i] = anchorZ + (Math.random() - 0.5) * span;
          this.pollen.size[i] = 0.65 + Math.random() * 0.9;
        }
      }
      for (let i = 0; i < activePollen; i++) {
        this.pollen.px[i] += (windX * 0.45 + Math.sin(t * 0.9 + i * 1.1) * 0.45) * dt;
        this.pollen.py[i] += Math.sin(t * 0.75 + i * 0.6) * 0.28 * dt;
        this.pollen.pz[i] += (windZ * 0.45 + Math.cos(t * 0.8 + i * 1.4) * 0.45) * dt;

        if (this.pollen.px[i] - anchorX > half) this.pollen.px[i] -= span;
        else if (this.pollen.px[i] - anchorX < -half) this.pollen.px[i] += span;
        if (this.pollen.pz[i] - anchorZ > half) this.pollen.pz[i] -= span;
        else if (this.pollen.pz[i] - anchorZ < -half) this.pollen.pz[i] += span;
        if (this.pollen.py[i] < anchorY + 0.35) this.pollen.py[i] = anchorY + 8.5;
        else if (this.pollen.py[i] > anchorY + 9.2) this.pollen.py[i] = anchorY + 0.5;

        _dummy.position.set(this.pollen.px[i], this.pollen.py[i], this.pollen.pz[i]);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(this.pollen.size[i]);
        _dummy.updateMatrix();
        this.pollenMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.pollenMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

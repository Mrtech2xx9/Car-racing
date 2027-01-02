import {
  AiDriverState,
  computeProfessionalAiControls,
  createAiDriverState,
  pickPersonalityForSlot,
} from './racingAi';
import { TrackSampler } from './trackGeometry';
import {
  CarControls,
  CarTelemetry,
  CarUpgrades,
  GameMode,
  PhysicsAssists,
  SurfaceType,
  WeatherSettings,
} from './types';
import {
  CarUpgradeConfig,
  UpgradeProgressionPolicy,
  computePhysicsUpgradeEffects,
} from './upgradeProgression';
import {
  FlexibleImpactEvent,
  SpatialCollisionGrid,
  WorldCollider,
} from './collisionSystem';

// Realistic GT3 / Super-Coupe specifications
const MASS_KG = 1320;
const GRAVITY = 9.81;
const WHEELBASE = 2.74;
const CG_HEIGHT = 0.48;
const AERO_DRAG_COEFF = 0.37;
const AERO_DOWNFORCE = 1.45;
const ROLLING_RES = 0.015;
const FINAL_DRIVE = 3.65;
const WHEEL_RADIUS = 0.34;
const GEAR_RATIOS: Record<number, number> = {
  [-1]: -3.15,
  0: 0,
  1: 3.12,
  2: 2.18,
  3: 1.62,
  4: 1.28,
  5: 1.04,
  6: 0.87,
};
const IDLE_RPM = 1100;
const MAX_RPM = 8400;
const REDLINE_RPM = 7950;

export interface WorldColliderAabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'building' | 'wall' | 'tree' | 'barrier' | 'pillar';
}

export interface AiRivalState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  distanceAlong: number;
  signedOffset: number;
  progress: number;
  isPlayer: boolean;
}

export interface AiContext {
  difficulty: 'easy' | 'medium' | 'hard';
  rivals: AiRivalState[];
  roadHalfWidth: number;
  playerProgress?: number;
  trackLength?: number;
}

export const TOTAL_CHECKPOINTS = 4;

function engineTorqueNm(rpm: number): number {
  const n = Math.max(0, Math.min(1, (rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM)));
  if (n < 0.25) return 380 + n * 4 * 120;
  if (n < 0.72) return 500 + Math.sin(((n - 0.25) / 0.47) * Math.PI) * 95;
  return 560 - ((n - 0.72) / 0.28) * 145;
}

export interface WeatherGripModel {
  asphaltGrip: number;
  standingWater: number;
  snowDepth: number;
  windX: number;
  windZ: number;
  tempFactor: number;
}

export function computeWeatherPhysics(weather: WeatherSettings): WeatherGripModel {
  const tempDelta = Math.abs(weather.trackTemp - 32);
  const tempFactor = Math.max(0.76, Math.min(1.03, 1.03 - tempDelta * 0.0065));
  const rainPenalty = Math.pow(weather.rain, 0.85) * 0.44;
  const snowPenalty = Math.pow(weather.snow, 0.78) * 0.62;
  const freezingIce = weather.trackTemp <= 0 ? (weather.rain > 0.1 ? 0.18 : 0.08) : 0;
  const asphaltGrip = Math.max(
    0.34,
    (1.06 - rainPenalty - snowPenalty - freezingIce) * tempFactor
  );
  const windMs = weather.windSpeed / 3.6;
  const rad = (weather.windAngle * Math.PI) / 180;
  return {
    asphaltGrip,
    standingWater: Math.max(0, Math.min(1, weather.rain * 1.1 - 0.1)),
    snowDepth: weather.snow,
    windX: Math.cos(rad) * windMs,
    windZ: Math.sin(rad) * windMs,
    tempFactor,
  };
}

export class VehiclePhysics {
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vz = 0;
  public yaw = 0;
  public yawRate = 0;
  public pitch = 0;
  public roll = 0;
  public steerAngle = 0;
  public wheelSpin = 0;
  public isAiDriver = false;
  // [FL, FR, RL, RR] vertical suspension travel (m) & normalized tire load
  public wheelTravel: [number, number, number, number] = [0, 0, 0, 0];
  public tireLoad: [number, number, number, number] = [1, 1, 1, 1];

  public gear = 1;
  public rpm = IDLE_RPM;
  public shiftCooldown = 0;
  public braking = false;
  public handbrake = false;
  public slipRatio = 0;
  public lateralG = 0;
  public longitudinalG = 0;
  public surface: SurfaceType = 'asphalt';
  public gripFactor = 1.0;
  public aquaplaning = false;
  public absActive = false;
  public tcsActive = false;

  // Lap & progress tracking
  public sampleIndex = 0;
  public distanceAlong = 0;
  public lastDistanceAlong = 0;
  public lap = 1;
  public maxLapProgress = 0;
  public checkpointsPassed = 0;
  public lapTimeMs = 0;
  public bestLapMs: number | null = null;
  public totalTimeMs = 0;
  public finished = false;
  public finishTimeMs: number | null = null;
  public wrongWay = false;
  public kerbRumble = 0;
  public barrierHitIntensity = 0;
  public aiLaneOffset = 0;

  // Simulator state
  public fuel = 100; // 0..100
  public engineTemp = 84; // Celsius
  public damage = 0; // 0..100
  public engineHealth = 100; // 0..100
  public tireHealth = 100; // 0..100
  public nos = 100; // 0..100
  public nosActive = false;
  public impactFlash = 0; // 0..1
  public lastCollisionIntensity = 0; // consumed by audio/particles
  private damageCooldown = 0;

  // Drift scoring
  public isDrifting = false;
  public driftScore = 0;
  public driftCombo = 1;
  private driftBank = 0;
  private driftGraceTimer = 0;

  // Shift event hook for audio
  public shiftTriggered = false;

  // Base car stats + upgrades
  private perfTopSpeedMult = 1.0;
  private perfAccelMult = 1.0;
  private perfGripMult = 1.0;
  private perfBrakeMult = 1.0;
  private perfSuspMult = 1.0;
  private perfGearboxMult = 1.0;
  private baseTopSpeedKmhOverride: number | null = null;
  private carTopSpeedStat = 7;
  private currentUpgrades: CarUpgrades = {
    engine: 1,
    turbo: 1,
    brakes: 1,
    tires: 1,
    suspension: 1,
    gearbox: 1,
    ecu: 1,
  };
  private carUpgradeConfig: CarUpgradeConfig | null = null;
  private upgradePolicy: UpgradeProgressionPolicy | null = null;
  private upgradeEngineMult = 1.0;
  private upgradeTurboMult = 1.0;
  private upgradeBrakeMult = 1.0;
  private upgradeSuspMult = 1.0;
  private upgradeTireMult = 1.0;
  private upgradeGearboxMult = 1.0;
  private upgradeEcuMult = 1.0;
  private upgradeShiftSpeedMult = 1.0;
  private maxSpeedMs = 95;
  private steeringSensitivity = 1.0;
  private smoothedSteerInput = 0;

  public setSteeringSensitivity(val: number): void {
    this.steeringSensitivity = Math.max(0.4, Math.min(2.2, val || 1.0));
  }

  private recomputeUpgradeEffects(): void {
    const fx = computePhysicsUpgradeEffects(
      this.currentUpgrades,
      this.carTopSpeedStat,
      this.carUpgradeConfig,
      this.upgradePolicy,
      this.baseTopSpeedKmhOverride
    );
    this.upgradeEngineMult = fx.engineMult;
    this.upgradeTurboMult = fx.turboMult;
    this.upgradeBrakeMult = fx.brakeMult;
    this.upgradeTireMult = fx.tireMult;
    this.upgradeSuspMult = fx.suspMult;
    this.upgradeGearboxMult = fx.gearboxMult;
    this.upgradeEcuMult = fx.ecuMult;
    this.upgradeShiftSpeedMult = fx.shiftSpeedMult;
    this.maxSpeedMs = Math.max(40, fx.maxSpeedMs);
  }

  public setPerformance(
    topSpeed = 7,
    acceleration = 7,
    handling = 7,
    extra?: {
      braking?: number;
      tireGrip?: number;
      suspension?: number;
      gearbox?: number;
      powerHp?: number;
      torqueNm?: number;
      weightKg?: number;
      baseTopSpeedKmh?: number;
    }
  ): void {
    const clamp = (n: number) => Math.max(1, Math.min(10, n));
    this.carTopSpeedStat = clamp(topSpeed);
    const baseKmh =
      typeof extra?.baseTopSpeedKmh === 'number' && Number.isFinite(extra.baseTopSpeedKmh) && extra.baseTopSpeedKmh >= 100
        ? Math.min(450, extra.baseTopSpeedKmh)
        : null;
    this.baseTopSpeedKmhOverride = baseKmh;
    this.perfTopSpeedMult = baseKmh
      ? Math.max(0.55, Math.min(1.55, baseKmh / 315))
      : 0.78 + ((this.carTopSpeedStat - 1) / 9) * 0.42;

    let accelBase = 0.76 + ((clamp(acceleration) - 1) / 9) * 0.46;
    if (extra?.powerHp && extra?.weightKg) {
      const pwrRatio = Math.max(0.12, Math.min(1.6, extra.powerHp / Math.max(900, extra.weightKg)));
      accelBase = accelBase * 0.65 + (0.68 + pwrRatio * 0.62) * 0.35;
    }
    if (extra?.torqueNm) {
      const tqMult = 0.85 + Math.max(0, Math.min(1, (extra.torqueNm - 200) / 1550)) * 0.32;
      accelBase *= tqMult * 0.96;
    }
    this.perfAccelMult = Math.max(0.55, Math.min(1.65, accelBase));

    const gripStat = typeof extra?.tireGrip === 'number' ? clamp(extra.tireGrip) : clamp(handling);
    this.perfGripMult = 0.78 + ((gripStat * 0.6 + clamp(handling) * 0.4 - 1) / 9) * 0.4;
    const brakeStat = typeof extra?.braking === 'number' ? clamp(extra.braking) : clamp(handling);
    this.perfBrakeMult = 0.78 + ((brakeStat - 1) / 9) * 0.46;
    const suspStat = typeof extra?.suspension === 'number' ? clamp(extra.suspension) : clamp(handling);
    this.perfSuspMult = 0.82 + ((suspStat - 1) / 9) * 0.36;
    const gearStat = typeof extra?.gearbox === 'number' ? clamp(extra.gearbox) : clamp(acceleration);
    this.perfGearboxMult = 0.86 + ((gearStat - 1) / 9) * 0.28;
    this.recomputeUpgradeEffects();
  }

  public setUpgradeContext(
    topSpeedStat: number,
    carUpgradeConfig?: CarUpgradeConfig | null,
    policy?: UpgradeProgressionPolicy | null
  ): void {
    this.carTopSpeedStat = Math.max(1, Math.min(10, topSpeedStat || 7));
    this.carUpgradeConfig = carUpgradeConfig ?? null;
    if (policy !== undefined) {
      this.upgradePolicy = policy;
    }
    this.recomputeUpgradeEffects();
  }

  public setUpgradePolicy(policy?: UpgradeProgressionPolicy | null): void {
    this.upgradePolicy = policy ?? null;
    this.recomputeUpgradeEffects();
  }

  public setUpgrades(
    upgrades: CarUpgrades,
    topSpeedStat?: number,
    carUpgradeConfig?: CarUpgradeConfig | null,
    policy?: UpgradeProgressionPolicy | null
  ): void {
    this.currentUpgrades = {
      engine: Math.max(1, Math.floor(upgrades.engine || 1)),
      turbo: Math.max(1, Math.floor(upgrades.turbo || 1)),
      brakes: Math.max(1, Math.floor(upgrades.brakes || 1)),
      tires: Math.max(1, Math.floor(upgrades.tires || 1)),
      suspension: Math.max(1, Math.floor(upgrades.suspension || 1)),
      gearbox: Math.max(1, Math.floor(upgrades.gearbox || 1)),
      ecu: Math.max(1, Math.floor(upgrades.ecu || 1)),
    };
    if (topSpeedStat !== undefined) {
      this.carTopSpeedStat = Math.max(1, Math.min(10, topSpeedStat || 7));
    }
    if (carUpgradeConfig !== undefined) {
      this.carUpgradeConfig = carUpgradeConfig;
    }
    if (policy !== undefined) {
      this.upgradePolicy = policy;
    }
    this.recomputeUpgradeEffects();
  }

  public repair(): void {
    this.damage = 0;
    this.damageCooldown = 0;
    this.engineHealth = 100;
    this.tireHealth = 100;
    this.engineTemp = 84;
    this.fuel = 100;
    this.nos = 100;
  }

  public refuel(): void {
    this.fuel = 100;
    this.nos = Math.max(this.nos, 100);
  }

  public applyDamage(impactSpeedMs: number): void {
    // Ignore minor wheel-to-wheel rubs and light curb scrapes; prevent rapid stacking while sliding along barriers
    if (impactSpeedMs < 8.5) return;
    if (this.damageCooldown > 0) return;
    this.damageCooldown = 0.45;
    const severity = Math.min(12, (impactSpeedMs - 7.5) * 0.65);
    this.damage = Math.min(100, this.damage + severity);
    this.engineHealth = Math.max(55, this.engineHealth - severity * 0.45);
    this.tireHealth = Math.max(60, this.tireHealth - severity * 0.3);
    this.impactFlash = Math.min(1, Math.max(this.impactFlash, (impactSpeedMs - 5) / 22));
    this.barrierHitIntensity = Math.min(1, Math.max(this.barrierHitIntensity, (impactSpeedMs - 4) / 20));
    this.lastCollisionIntensity = Math.min(1, Math.max(this.lastCollisionIntensity, impactSpeedMs / 24));
  }

  public resolveAabbColliders(colliders: WorldColliderAabb[], carRadius = 1.65): number {
    let maxImpact = 0;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const closestX = Math.max(c.minX, Math.min(this.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(this.z, c.maxZ));
      const dx = this.x - closestX;
      const dz = this.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= carRadius * carRadius) continue;

      let nx = 0;
      let nz = 0;
      let pen = 0;
      if (distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
        pen = carRadius - dist;
      } else {
        // Inside box center fallback: push along shallowest axis
        const dLeft = Math.abs(this.x - c.minX);
        const dRight = Math.abs(c.maxX - this.x);
        const dTop = Math.abs(this.z - c.minZ);
        const dBot = Math.abs(c.maxZ - this.z);
        const m = Math.min(dLeft, dRight, dTop, dBot);
        if (m === dLeft) {
          nx = -1;
          pen = dLeft + carRadius;
        } else if (m === dRight) {
          nx = 1;
          pen = dRight + carRadius;
        } else if (m === dTop) {
          nz = -1;
          pen = dTop + carRadius;
        } else {
          nz = 1;
          pen = dBot + carRadius;
        }
      }

      this.x += nx * pen;
      this.z += nz * pen;

      const vn = this.vx * nx + this.vz * nz;
      if (vn < 0) {
        const impact = -vn;
        maxImpact = Math.max(maxImpact, impact);
        const restitution = 0.28;
        this.vx -= nx * vn * (1 + restitution);
        this.vz -= nz * vn * (1 + restitution);
        this.vx *= 0.84;
        this.vz *= 0.84;
        const contactTorque = (this.z - closestZ) * nx - (this.x - closestX) * nz;
        this.yawRate += Math.max(-1.6, Math.min(1.6, contactTorque * Math.min(0.42, impact * 0.03)));
        this.applyDamage(impact);
      }
    }
    return maxImpact;
  }

  private readonly _broadphaseScratch: WorldCollider[] = [];

  /**
   * Realistic open-world collision resolver using spatial-grid broad-phase,
   * swept sub-stepping (prevents high-speed tunneling), shape-accurate narrow-phase
   * (box / trunk cylinder / sphere), flexible vegetation drag/bend events, and
   * multi-iteration depenetration (prevents getting stuck inside geometry).
   */
  public resolveWorldColliders(
    grid: SpatialCollisionGrid,
    prevX: number,
    prevZ: number,
    carRadius = 1.65,
    carMassKg = MASS_KG,
    onFlexibleImpact?: (ev: FlexibleImpactEvent) => void
  ): number {
    if (grid.count === 0) return 0;

    const targetX = this.x;
    const targetZ = this.z;
    const moveDx = targetX - prevX;
    const moveDz = targetZ - prevZ;
    const moveDist = Math.hypot(moveDx, moveDz);

    // Swept sub-stepping prevents tunneling through thin poles, trunks, and walls at 350+ km/h
    const maxStep = Math.max(0.35, carRadius * 0.42);
    const steps = moveDist > maxStep ? Math.min(8, Math.ceil(moveDist / maxStep)) : 1;
    const stepDx = moveDx / steps;
    const stepDz = moveDz / steps;

    // Query spatial grid once covering the full swept segment envelope
    const pad = carRadius + 2.5;
    const minX = Math.min(prevX, targetX) - pad;
    const maxX = Math.max(prevX, targetX) + pad;
    const minZ = Math.min(prevZ, targetZ) - pad;
    const maxZ = Math.max(prevZ, targetZ) + pad;
    const candidates = this._broadphaseScratch;
    const count = grid.queryAabb(minX, maxX, minZ, maxZ, candidates);
    if (count === 0) return 0;

    const massFactor = Math.max(0.75, Math.min(1.35, MASS_KG / Math.max(600, carMassKg)));
    let maxImpact = 0;
    let curX = prevX;
    let curZ = prevZ;
    let blockedAtStep = false;

    for (let s = 0; s < steps; s++) {
      curX += stepDx;
      curZ += stepDz;

      // Multi-iteration depenetration handles corners & overlapping buildings without wedging
      for (let iter = 0; iter < 3; iter++) {
        let anySolidHit = false;
        for (let i = 0; i < count; i++) {
          const c = candidates[i];
          if (c.collisionType === 'none') continue;
          // Respect vertical clearance (e.g. bridges/overpasses/overhead canopies)
          if (this.y + 1.8 < c.minY || this.y > c.maxY) continue;

          if (c.collisionType === 'flexible') {
            if (iter === 0 && s === steps - 1) {
              const fdx = curX - c.cx;
              const fdz = curZ - c.cz;
              const fMin = carRadius + c.radius;
              if (fdx * fdx + fdz * fdz < fMin * fMin) {
                const spd = Math.hypot(this.vx, this.vz);
                if (spd > 0.6) {
                  this.vx *= c.dragFactor;
                  this.vz *= c.dragFactor;
                  onFlexibleImpact?.({
                    collider: c,
                    impactX: curX,
                    impactZ: curZ,
                    velX: this.vx,
                    velZ: this.vz,
                    speed: spd,
                  });
                }
              }
            }
            continue;
          }

          // Narrow-phase for solid & tree-trunk colliders
          let nx = 0;
          let nz = 0;
          let pen = 0;
          let contactX = c.cx;
          let contactZ = c.cz;

          if (c.shape === 'cylinder' || c.shape === 'sphere') {
            const dx = curX - c.cx;
            const dz = curZ - c.cz;
            const minDist = carRadius + c.radius;
            const distSq = dx * dx + dz * dz;
            if (distSq >= minDist * minDist) continue;
            if (distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = minDist - dist;
            } else {
              // Exact center overlap fallback: eject along opposite velocity vector
              const vLen = Math.hypot(this.vx, this.vz);
              if (vLen > 0.1) {
                nx = -this.vx / vLen;
                nz = -this.vz / vLen;
              } else {
                nx = 1;
                nz = 0;
              }
              pen = minDist;
            }
            contactX = c.cx + nx * c.radius;
            contactZ = c.cz + nz * c.radius;
          } else {
            const closestX = Math.max(c.minX, Math.min(curX, c.maxX));
            const closestZ = Math.max(c.minZ, Math.min(curZ, c.maxZ));
            const dx = curX - closestX;
            const dz = curZ - closestZ;
            const distSq = dx * dx + dz * dz;
            if (distSq >= carRadius * carRadius) continue;

            if (distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = carRadius - dist;
            } else {
              // Embedded inside box: push out through shallowest face
              const dLeft = Math.abs(curX - c.minX);
              const dRight = Math.abs(c.maxX - curX);
              const dTop = Math.abs(curZ - c.minZ);
              const dBot = Math.abs(c.maxZ - curZ);
              const m = Math.min(dLeft, dRight, dTop, dBot);
              if (m === dLeft) {
                nx = -1;
                pen = dLeft + carRadius;
              } else if (m === dRight) {
                nx = 1;
                pen = dRight + carRadius;
              } else if (m === dTop) {
                nz = -1;
                pen = dTop + carRadius;
              } else {
                nz = 1;
                pen = dBot + carRadius;
              }
            }
            contactX = closestX;
            contactZ = closestZ;
          }

          curX += nx * (pen + 0.01);
          curZ += nz * (pen + 0.01);
          anySolidHit = true;

          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) {
            const impact = -vn;
            if (impact > maxImpact) maxImpact = impact;
            const rest = Math.max(0.08, Math.min(0.45, c.restitution * massFactor));
            // Decompose into normal bounce & tangential scrape friction
            const tx = -nz;
            const tz = nx;
            const vt = this.vx * tx + this.vz * tz;
            const newVn = -vn * rest;
            const slideKeep = Math.max(0.55, 1 - c.friction * (impact > 10 ? 1.15 : 0.65));
            const newVt = vt * slideKeep;
            this.vx = nx * newVn + tx * newVt;
            this.vz = nz * newVn + tz * newVt;

            // Realistic yaw spin based on off-center contact lever arm
            const lever = (curZ - contactZ) * nx - (curX - contactX) * nz;
            const yawImpulse = lever * Math.min(0.48, impact * 0.032) * massFactor;
            this.yawRate += Math.max(-1.85, Math.min(1.85, yawImpulse));

            // Stronger deceleration on solid wall head-on hits vs glancing tree/pole scrapes
            if (c.category === 'tree' || c.category === 'pole') {
              this.applyDamage(impact * 0.92);
            } else {
              this.applyDamage(impact);
            }
            blockedAtStep = true;
          }
        }
        if (!anySolidHit) break;
      }

      if (blockedAtStep) {
        // Stop remaining forward sub-steps once redirected by solid impact so car can't tunnel past
        break;
      }
    }

    this.x = curX;
    this.z = curZ;
    return maxImpact;
  }

  public resolveCircleCollision(
    ox: number,
    oz: number,
    oRadius: number,
    ovx = 0,
    ovz = 0,
    carRadius = 1.65
  ): number {
    const dx = this.x - ox;
    const dz = this.z - oz;
    const minDist = carRadius + oRadius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist || distSq < 0.0001) return 0;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const nz = dz / dist;
    const pen = minDist - dist;
    this.x += nx * pen;
    this.z += nz * pen;

    const rvx = this.vx - ovx;
    const rvz = this.vz - ovz;
    const vn = rvx * nx + rvz * nz;
    if (vn < 0) {
      const impact = -vn;
      this.vx -= nx * vn * 1.32;
      this.vz -= nz * vn * 1.32;
      this.vx *= 0.88;
      this.vz *= 0.88;
      const contactTorque = (this.z - oz) * nx - (this.x - ox) * nz;
      this.yawRate += Math.max(-1.8, Math.min(1.8, contactTorque * 0.16));
      this.applyDamage(impact * 0.9);
      return impact;
    }
    return 0;
  }

  private prevLongAccel = 0;
  private prevLatAccel = 0;
  private prevShiftUp = false;
  private prevShiftDown = false;
  private startPassedOnce = false;

  public resetToGrid(sampler: TrackSampler, slotIndex: number): void {
    const start = sampler.getStartTransform(slotIndex);
    this.x = start.x;
    this.y = start.y;
    this.z = start.z;
    this.yaw = start.yaw;
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.steerAngle = 0;
    this.wheelTravel[0] = 0;
    this.wheelTravel[1] = 0;
    this.wheelTravel[2] = 0;
    this.wheelTravel[3] = 0;
    this.tireLoad[0] = 1;
    this.tireLoad[1] = 1;
    this.tireLoad[2] = 1;
    this.tireLoad[3] = 1;
    this.smoothedSteerInput = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftCooldown = 0;
    this.braking = false;
    this.handbrake = false;
    this.slipRatio = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.surface = 'asphalt';
    this.aquaplaning = false;
    this.absActive = false;
    this.tcsActive = false;
    this.wrongWay = false;
    this.kerbRumble = 0;
    this.barrierHitIntensity = 0;
    this.impactFlash = 0;
    this.nosActive = false;
    this.isDrifting = false;
    this.driftScore = 0;
    this.driftCombo = 1;
    this.driftBank = 0;
    this.driftGraceTimer = 0;

    const q = sampler.queryClosest(this.x, this.z);
    this.sampleIndex = q.sampleIndex;
    this.distanceAlong = q.distanceAlong;
    this.lastDistanceAlong = q.distanceAlong;
    this.lap = 1;
    this.maxLapProgress = 0;
    this.checkpointsPassed = 0;
    this.lapTimeMs = 0;
    this.bestLapMs = null;
    this.totalTimeMs = 0;
    this.finished = false;
    this.finishTimeMs = null;
    this.startPassedOnce = q.distanceAlong < sampler.totalLength * 0.5;
    this.aiLaneOffset = 0;
  }

  public resetToPose(x: number, y: number, z: number, yaw: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.steerAngle = 0;
    this.wheelTravel[0] = 0;
    this.wheelTravel[1] = 0;
    this.wheelTravel[2] = 0;
    this.wheelTravel[3] = 0;
    this.tireLoad[0] = 1;
    this.tireLoad[1] = 1;
    this.tireLoad[2] = 1;
    this.tireLoad[3] = 1;
    this.smoothedSteerInput = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftCooldown = 0;
    this.wrongWay = false;
    this.barrierHitIntensity = 0;
    this.impactFlash = 0;
    this.driftScore = 0;
    this.driftBank = 0;
    this.driftCombo = 1;
    this.isDrifting = false;
    this.lapTimeMs = 0;
    this.totalTimeMs = 0;
    this.checkpointsPassed = 0;
    this.finished = false;
    this.finishTimeMs = null;
    this.aiLaneOffset = 0;
  }

  public recoverOnTrack(sampler: TrackSampler): void {
    const s = sampler.samples[this.sampleIndex];
    this.x = s.x;
    this.y = s.y + 0.08;
    this.z = s.z;
    this.yaw = Math.atan2(s.tx, s.tz);
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.wrongWay = false;
  }

  public step(
    dt: number,
    controls: CarControls,
    sampler: TrackSampler,
    weather: WeatherSettings,
    assists: PhysicsAssists,
    lockedOnGrid: boolean,
    freeRoam = false
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const subSteps = 3;
    const h = clampedDt / subSteps;
    const weatherModel = computeWeatherPhysics(weather);

    this.barrierHitIntensity *= Math.exp(-clampedDt * 8);
    this.impactFlash *= Math.exp(-clampedDt * 4.2);
    if (this.damageCooldown > 0) this.damageCooldown = Math.max(0, this.damageCooldown - clampedDt);
    this.shiftTriggered = false;

    if (controls.reset && !lockedOnGrid) {
      if (freeRoam) {
        this.x = 0;
        this.z = 0;
        this.vx = 0;
        this.vz = 0;
        this.yaw = 0;
        this.yawRate = 0;
        this.pitch = 0;
        this.roll = 0;
      } else {
        this.recoverOnTrack(sampler);
      }
      return;
    }

    for (let i = 0; i < subSteps; i++) {
      this.subStep(h, controls, sampler, weatherModel, assists, lockedOnGrid, freeRoam);
    }

    if (!lockedOnGrid && !this.finished) {
      this.lapTimeMs += clampedDt * 1000;
      this.totalTimeMs += clampedDt * 1000;
    }

    // Update fuel consumption, engine temperature, and drift scoring
    const speedKmh = Math.hypot(this.vx, this.vz) * 3.6;
    if (!lockedOnGrid) {
      const burnRate = (0.045 + controls.throttle * 0.24 + (this.nosActive ? 0.35 : 0)) * (speedKmh > 2 ? 1 : 0.22);
      this.fuel = Math.max(0, this.fuel - burnRate * clampedDt);

      // Realistic motorsport cooling loop: stays within safe 82-104 C during ordinary racing & NOS
      const targetTemp =
        84 +
        (this.rpm / MAX_RPM) * 11 +
        (this.nosActive ? 5.5 : 0) +
        ((100 - this.engineHealth) / 100) * 6 -
        Math.min(7, speedKmh / 42);
      this.engineTemp += (Math.min(106, Math.max(78, targetTemp)) - this.engineTemp) * Math.min(1, clampedDt * 0.5);

      if (this.nosActive) {
        this.nos = Math.max(0, this.nos - 24 * clampedDt);
      } else {
        this.nos = Math.min(100, this.nos + (this.isDrifting ? 14 : 3.2) * clampedDt);
      }

      // Live drift scoring (allowed on asphalt, kerb, and packed gravel)
      if (
        this.slipRatio > 0.28 &&
        speedKmh > 24 &&
        this.surface !== 'dirt' &&
        this.surface !== 'offroad'
      ) {
        this.isDrifting = true;
        this.driftGraceTimer = 1.1;
        this.driftBank += this.slipRatio * (speedKmh * 0.45) * clampedDt;
        this.driftCombo = Math.min(5, 1 + Math.floor(this.driftBank / 220));
      } else {
        if (this.driftGraceTimer > 0) {
          this.driftGraceTimer -= clampedDt;
        } else {
          if (this.driftBank > 15) {
            this.driftScore += Math.round(this.driftBank * this.driftCombo);
          }
          this.driftBank = 0;
          this.driftCombo = 1;
          this.isDrifting = false;
        }
      }
    }

    this.prevShiftUp = controls.shiftUp;
    this.prevShiftDown = controls.shiftDown;
  }

  private subStep(
    dt: number,
    controls: CarControls,
    sampler: TrackSampler,
    wm: WeatherGripModel,
    assists: PhysicsAssists,
    lockedOnGrid: boolean,
    freeRoam = false
  ): void {
    const q = sampler.queryClosest(this.x, this.z, this.sampleIndex);
    this.sampleIndex = q.sampleIndex;
    if (!freeRoam) {
      this.y = this.y + (q.heightAtCar - this.y) * Math.min(1, dt * 24);
    }

    const roadHW = sampler.roadHalfWidth;
    const isRallyTrack = sampler.track.category === 'offroad_rally';
    let surface: SurfaceType = 'asphalt';
    let surfaceGripMult = 1.0;
    let extraRollingDrag = 0;

    if (freeRoam) {
      this.kerbRumble *= Math.exp(-dt * 12);
    } else if (q.absOffset > roadHW + 3.4) {
      surface = 'dirt';
      surfaceGripMult = 0.48;
      extraRollingDrag = 0.15;
      this.kerbRumble = Math.min(1, Math.hypot(this.vx, this.vz) / 26) * 0.72;
    } else if (q.absOffset > roadHW + 1.15) {
      surface = 'gravel';
      surfaceGripMult = 0.66;
      extraRollingDrag = 0.075;
      this.kerbRumble = Math.min(1, Math.hypot(this.vx, this.vz) / 28) * 0.46;
    } else if (q.absOffset > roadHW - 0.35) {
      surface = 'kerb';
      surfaceGripMult = 0.9;
      extraRollingDrag = 0.015;
      const kerbWave = Math.abs(Math.sin(q.distanceAlong * 1.4));
      this.kerbRumble = Math.min(1, Math.hypot(this.vx, this.vz) / 22) * kerbWave;
    } else if (isRallyTrack) {
      surface = 'gravel';
      surfaceGripMult = 0.92;
      extraRollingDrag = 0.032;
      this.kerbRumble = Math.min(1, Math.hypot(this.vx, this.vz) / 36) * 0.16;
    } else {
      this.kerbRumble *= Math.exp(-dt * 12);
    }

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const rightX = -forwardZ;
    const rightZ = forwardX;

    let vLong = this.vx * forwardX + this.vz * forwardZ;
    let vLat = this.vx * rightX + this.vz * rightZ;
    const speed = Math.hypot(vLong, vLat);

    this.aquaplaning = false;
    let aquaPenalty = 1.0;
    if (wm.standingWater > 0.45 && speed > 31 && surface === 'asphalt') {
      const hydroSeverity = Math.min(1, ((speed - 31) / 34) * (wm.standingWater - 0.35) * 1.6);
      if (hydroSeverity > 0.08) {
        this.aquaplaning = true;
        aquaPenalty = 1 - hydroSeverity * 0.52;
        surface = 'water';
      }
    }

    const tireHealthMult = 0.72 + (this.tireHealth / 100) * 0.28;
    const effectiveGrip =
      sampler.track.baseGrip *
      wm.asphaltGrip *
      surfaceGripMult *
      aquaPenalty *
      this.perfGripMult *
      this.upgradeTireMult *
      tireHealthMult;
    this.surface = surface;
    this.gripFactor = Math.max(0.24, Math.min(1.55, effectiveGrip));

    const steerIn = Math.max(-1, Math.min(1, controls.steer));
    let maxSteer: number;
    if (this.isAiDriver) {
      // AI PID steering keeps responsive tracking across corners
      maxSteer = Math.max(0.16, 0.58 - (speed / 95) * 0.36);
      const steerRate =
        Math.abs(steerIn) > 0.05
          ? (8.5 + this.steeringSensitivity * 5.0) * this.upgradeSuspMult
          : (13.0 + this.steeringSensitivity * 3.0) * this.upgradeSuspMult;
      const steerAlpha = 1 - Math.exp(-dt * steerRate);
      this.smoothedSteerInput += (steerIn - this.smoothedSteerInput) * steerAlpha;
      const curved =
        Math.sign(this.smoothedSteerInput) *
        Math.pow(Math.abs(this.smoothedSteerInput), 1.12);
      const targetSteer = curved * maxSteer;
      this.steerAngle +=
        (targetSteer - this.steerAngle) * (1 - Math.exp(-dt * (14 * this.upgradeSuspMult)));
    } else {
      // Smooth speed-sensitive real racing steering curve with strong cornering authority:
      // Low speed (0-35 km/h): 0.62 rad (~35.5 deg) for tight turns & city intersections
      // Medium speed (~120 km/h): 0.37 rad (~21.2 deg) strong apex rotation
      // High speed (220-340 km/h): 0.20-0.25 rad crisp, predictable sweeper control
      const speedKmhSteer = speed * 3.6;
      const baseSteer =
        speedKmhSteer <= 35
          ? 0.62
          : speedKmhSteer <= 120
            ? 0.62 - Math.pow((speedKmhSteer - 35) / 85, 0.92) * 0.25
            : Math.max(0.195, 0.37 - Math.pow(Math.min(1, (speedKmhSteer - 120) / 220), 0.9) * 0.175);
      maxSteer = controls.handbrake
        ? Math.min(0.68, baseSteer * 1.25 + 0.06)
        : baseSteer;

      const sensScale = 0.85 + this.steeringSensitivity * 0.32;
      if (Math.abs(steerIn) > 0.03) {
        const reversingDir =
          this.smoothedSteerInput !== 0 &&
          Math.sign(steerIn) !== Math.sign(this.smoothedSteerInput);
        // Progressive turn-in + instant smooth counter-steer reversal
        const rate = (reversingDir ? 15.5 : 10.5) * sensScale;
        this.smoothedSteerInput +=
          (steerIn - this.smoothedSteerInput) * (1 - Math.exp(-dt * rate));
      } else {
        // Smooth caster self-centering torque without snapback wobble
        const returnRate = 10.0 + Math.min(7.0, speed * 0.1);
        this.smoothedSteerInput *= Math.exp(-dt * returnRate);
        if (Math.abs(this.smoothedSteerInput) < 0.004) {
          this.smoothedSteerInput = 0;
        }
      }
      const curved =
        Math.sign(this.smoothedSteerInput) *
        Math.pow(Math.abs(this.smoothedSteerInput), 1.03);
      const targetSteer = curved * maxSteer;
      // Crisp front-wheel rack speed so front tires visibly pivot FIRST before the chassis follows
      this.steerAngle +=
        (targetSteer - this.steerAngle) * (1 - Math.exp(-dt * (28 * Math.min(1.45, this.upgradeSuspMult))));
    }

    // Gear shifting (Auto vs Manual + explicit Reverse pedal)
    const shiftCd = (base: number) => Math.max(0.055, base / Math.max(1, this.upgradeShiftSpeedMult));
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (controls.reverse) {
      if (this.gear !== -1 && vLong < 4) {
        this.gear = -1;
        this.shiftCooldown = shiftCd(0.12);
        this.shiftTriggered = true;
      }
    } else if (!assists.autoGear) {
      if (controls.shiftUp && !this.prevShiftUp && this.gear < 6 && this.shiftCooldown === 0) {
        this.gear = this.gear === -1 ? 1 : this.gear + 1;
        this.shiftCooldown = shiftCd(0.14);
        this.shiftTriggered = true;
      }
      if (controls.shiftDown && !this.prevShiftDown && this.gear > -1 && this.shiftCooldown === 0) {
        this.gear = this.gear === 1 ? -1 : this.gear - 1;
        this.shiftCooldown = shiftCd(0.14);
        this.shiftTriggered = true;
      }
    } else {
      if (this.gear === -1 && controls.throttle > 0.2 && vLong > -1.5) {
        this.gear = 1;
        this.shiftCooldown = shiftCd(0.12);
        this.shiftTriggered = true;
      } else if (this.gear >= 1 && controls.brake > 0.35 && vLong < 0.8 && controls.throttle < 0.1) {
        this.gear = -1;
        this.shiftCooldown = shiftCd(0.16);
        this.shiftTriggered = true;
      } else if (this.gear >= 1 && this.shiftCooldown === 0) {
        if (this.rpm > REDLINE_RPM && this.gear < 6 && vLong > 6) {
          this.gear++;
          this.shiftCooldown = shiftCd(0.16);
          this.shiftTriggered = true;
        } else if (this.rpm < 3300 && this.gear > 1) {
          this.gear--;
          this.shiftCooldown = shiftCd(0.16);
          this.shiftTriggered = true;
        }
      }
    }

    if (lockedOnGrid) {
      const targetRpm = IDLE_RPM + controls.throttle * (REDLINE_RPM - IDLE_RPM) * 0.92;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 10);
      this.braking = controls.brake > 0.1;
      this.nosActive = false;
      return;
    }

    const downforce = AERO_DOWNFORCE * speed * speed;
    const totalNormalLoad = MASS_KG * GRAVITY + downforce;
    const loadTransferLong = (this.prevLongAccel * MASS_KG * CG_HEIGHT) / WHEELBASE;
    const frontLoad = Math.max(0.28 * totalNormalLoad, totalNormalLoad * 0.5 - loadTransferLong);
    const rearLoad = Math.max(0.28 * totalNormalLoad, totalNormalLoad * 0.5 + loadTransferLong);

    const ratio = GEAR_RATIOS[this.gear] ?? 1;
    const wheelRpm = (Math.abs(vLong) / (WHEEL_RADIUS * 2 * Math.PI)) * 60;
    const coupledRpm = wheelRpm * Math.abs(ratio) * FINAL_DRIVE;
    const desiredRpm = Math.max(IDLE_RPM, coupledRpm);
    this.rpm += (Math.min(MAX_RPM, desiredRpm) - this.rpm) * Math.min(1, dt * 18);

    let driveThrottle = controls.reverse ? 1.0 : controls.throttle;
    let brakeInput = controls.reverse ? 0 : controls.brake;

    if (this.gear === -1 && assists.autoGear && !controls.reverse) {
      driveThrottle = controls.brake;
      brakeInput = controls.throttle;
    }

    const hasFuel = this.fuel > 0.1;
    const canFireNos = Boolean(
      controls.nos &&
        this.nos > 1 &&
        this.gear >= 1 &&
        hasFuel &&
        !controls.reverse &&
        brakeInput < 0.15
    );
    if (canFireNos && driveThrottle < 0.85) {
      driveThrottle = 1.0;
    }
    this.nosActive = canFireNos;
    const nosMult = this.nosActive ? 1.56 : 1.0;
    const engineHealthMult = 0.78 + (this.engineHealth / 100) * 0.22;
    const overheatMult = 1.0; // Normal racing never triggers forced overheat limp/fire

    let driveForce = 0;
    if (hasFuel && this.shiftCooldown <= 0.04 && this.gear !== 0) {
      const turboSpool = 0.45 + 0.55 * Math.max(0, Math.min(1, (this.rpm - 2200) / 3600));
      const effectiveTurboMult = 1 + (this.upgradeTurboMult - 1) * turboSpool;
      const totalPowerMult =
        this.upgradeEngineMult *
        effectiveTurboMult *
        this.upgradeGearboxMult *
        this.perfGearboxMult *
        this.upgradeEcuMult;
      const torque =
        engineTorqueNm(this.rpm) *
        driveThrottle *
        this.perfAccelMult *
        Math.min(2.8, totalPowerMult) *
        engineHealthMult *
        overheatMult *
        nosMult;
      const wheelTorque = torque * ratio * FINAL_DRIVE * 0.88;
      driveForce = wheelTorque / WHEEL_RADIUS;
      if (this.rpm >= MAX_RPM - 80 && Math.sign(driveForce) === Math.sign(ratio)) {
        driveForce *= 0.2;
      }
      // Smoothly taper drive force near the car's configured maximum speed ceiling
      if (vLong > this.maxSpeedMs * 0.94 && driveForce > 0) {
        const taper = Math.max(0, 1 - (vLong - this.maxSpeedMs * 0.94) / Math.max(1, this.maxSpeedMs * 0.06));
        driveForce *= taper;
      }
    }

    const rearTractionLimit = rearLoad * this.gripFactor * 1.12;
    this.tcsActive = false;
    if (Math.abs(driveForce) > rearTractionLimit) {
      if (assists.tcs) {
        driveForce = Math.sign(driveForce) * rearTractionLimit * 0.96;
        this.tcsActive = true;
      } else {
        driveForce = Math.sign(driveForce) * rearTractionLimit * 1.06;
      }
    }

    this.braking = brakeInput > 0.08;
    this.handbrake = controls.handbrake;
    this.absActive = false;
    let brakeForce = 0;
    if (brakeInput > 0.01) {
      const totalBrakeMult = this.perfBrakeMult * this.upgradeBrakeMult;
      const maxBrake = totalNormalLoad * this.gripFactor * 1.15 * totalBrakeMult;
      let rawBrake = brakeInput * 19500 * totalBrakeMult;
      if (rawBrake > maxBrake) {
        if (assists.abs) {
          rawBrake = maxBrake * (0.94 + Math.sin(this.totalTimeMs * 0.045) * 0.04);
          this.absActive = true;
        } else {
          rawBrake = maxBrake * 0.86;
        }
      }
      brakeForce = -Math.sign(vLong || 1) * rawBrake;
      if (Math.abs(vLong) < 0.7 && Math.abs(driveForce) < 50) {
        brakeForce = -vLong * MASS_KG * 14;
      }
    }

    if (controls.handbrake) {
      brakeForce += -Math.sign(vLong || 1) * rearLoad * this.gripFactor * 0.72;
    }

    const topSpeedScale =
      this.perfTopSpeedMult *
      Math.min(1.65, 1 + (this.upgradeEngineMult - 1) * 0.45 + (this.upgradeTurboMult - 1) * 0.3 + (this.upgradeGearboxMult - 1) * 0.25 + (this.upgradeEcuMult - 1) * 0.2) *
      (this.nosActive ? 1.14 : 1.0);
    const dragFactor = AERO_DRAG_COEFF / (topSpeedScale * topSpeedScale);
    const dragForce = -0.5 * 1.225 * dragFactor * vLong * Math.abs(vLong);
    const rollingForce = -vLong * (ROLLING_RES + extraRollingDrag) * MASS_KG * 2.2;
    const slopeForce = freeRoam ? 0 : -q.sample.ty * MASS_KG * GRAVITY * 0.65;

    const windRelLat = wm.windX * rightX + wm.windZ * rightZ;
    const windForceLat = windRelLat * Math.abs(windRelLat) * 1.85;

    // Consistent right-handed Y-up bicycle tire model:
    // forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw) [driver-right from chase camera behind car]
    // +yaw rotates fwd CCW toward +X (driver-LEFT); -yaw rotates clockwise toward -X (driver-RIGHT).
    const speedReg = Math.max(3.2, Math.abs(vLong));
    const dirBlend = Math.abs(vLong) < 1.5 ? vLong / 1.5 : Math.sign(vLong);
    const frontSlip =
      Math.atan2(vLat - this.yawRate * (WHEELBASE * 0.48), speedReg) +
      this.steerAngle * dirBlend;
    const rearSlip = Math.atan2(vLat + this.yawRate * (WHEELBASE * 0.52), speedReg);

    const pacejka = (
      slipRad: number,
      stiffness: number,
      peakLoad: number,
      rearLock: boolean,
      shapeC: number,
      peakMult = 1.18
    ) => {
      const gripScale = rearLock ? this.gripFactor * 0.46 : this.gripFactor;
      const peak = peakLoad * gripScale * peakMult;
      const B = stiffness;
      const C = shapeC;
      return -peak * Math.sin(C * Math.atan(B * slipRad));
    };

    const suspStiffMult = Math.min(2.0, this.perfSuspMult * this.upgradeSuspMult);
    const frontStiff =
      this.surface === 'dirt'
        ? 3.8
        : this.surface === 'gravel'
          ? 4.6
          : 5.4 * suspStiffMult;
    const rearStiff =
      this.surface === 'dirt'
        ? 4.2
        : this.surface === 'gravel'
          ? 5.0
          : 6.4 * suspStiffMult;

    // Front uses C=1.18 plateau so large steering angles build full cornering bite without falling off an understeer cliff
    const fLatFront = pacejka(frontSlip, frontStiff, frontLoad, false, 1.18, 1.42);
    const fLatRear = pacejka(rearSlip, rearStiff, rearLoad, controls.handbrake, 1.32, 1.22);

    const totalLongForce = driveForce + brakeForce + dragForce + rollingForce + slopeForce;
    const totalLatForce = fLatFront * Math.cos(this.steerAngle) + fLatRear + windForceLat;

    const aLong = totalLongForce / MASS_KG;
    const aLat = totalLatForce / MASS_KG;

    const inertiaY = MASS_KG * 1.45;
    let yawTorque =
      -fLatFront * (0.45 + 0.55 * Math.cos(this.steerAngle)) * (WHEELBASE * 0.52) +
      fLatRear * (WHEELBASE * 0.50);
    // Smooth speed-adaptive yaw damping allowing crisp, generous turn-in without spinouts
    const lowSpdBlend = Math.exp(-Math.max(0, speed - 0.5) * 0.75);
    const baseYawDamp = controls.handbrake ? 850 : 1050 + speed * 20;
    const yawDamp = baseYawDamp + lowSpdBlend * 2200;
    yawTorque -= this.yawRate * yawDamp;

    vLong += (aLong - vLat * this.yawRate) * dt;
    vLat += (aLat + vLong * this.yawRate) * dt;
    this.yawRate += (yawTorque / inertiaY) * dt;

    // Physically achievable cornering yaw envelope (scales with tire grip + aero downforce)
    const gripLatAccel = (totalNormalLoad / MASS_KG) * this.gripFactor * 1.38;
    const maxTireYaw = gripLatAccel / Math.max(4.2, speed);

    // Smooth low/mid-speed kinematic Ackermann alignment assist so corners remain decisive
    // while keeping yawRate within real tire grip (prevents sideways spinouts & lets rear follow front!)
    if (!controls.handbrake && !this.isAiDriver && Math.abs(this.steerAngle) > 0.01 && Math.abs(vLong) > 1.2) {
      const rawAckermann = (vLong * Math.sin(this.steerAngle)) / WHEELBASE;
      const clampedAckermann = Math.max(-maxTireYaw, Math.min(maxTireYaw, rawAckermann));
      const assistWeight = Math.max(0.28, 1 - speed / 72);
      this.yawRate += (clampedAckermann - this.yawRate) * Math.min(1, dt * 5.2 * assistWeight);
    }

    // Anti-spin stability guard when not handbraking (front leads, rear tracks smoothly behind!)
    if (!controls.handbrake && !this.isAiDriver) {
      if (Math.abs(this.yawRate) > maxTireYaw) {
        this.yawRate += (Math.sign(this.yawRate) * maxTireYaw - this.yawRate) * Math.min(1, dt * 16);
      }
      // Subtle lateral scrub damping so the rear axle naturally settles behind the front wheels
      // (higher when steering is centered so car exits corners razor-straight)
      const rearFollowDamp = Math.abs(steerIn) < 0.05 && Math.abs(vLong) > 6 ? 5.6 : 1.85;
      vLat *= Math.exp(-dt * rearFollowDamp);
    }

    // Strict maximum speed ceiling enforced per vehicle configuration (never exceeded)
    vLong = Math.max(-20, Math.min(this.maxSpeedMs, vLong));

    // No turning when the car is stopped
    const isStopped = Math.abs(vLong) < 0.35 && Math.hypot(this.vx, this.vz) < 0.45;
    if (isStopped) {
      this.yawRate = 0;
    }

    this.vx = forwardX * vLong + rightX * vLat;
    this.vz = forwardZ * vLong + rightZ * vLat;

    // Front-tire-first, rear-axle-anchored kinematics during forward non-drift steering:
    // The nose (front axle) swings into the corner FIRST while the rear axle tracks
    // smoothly forward and follows behind along the curved arc (no rigid center-spin).
    const fwdPivotBlend =
      !isStopped && vLong > 0.5 && !controls.handbrake
        ? Math.min(1, (vLong - 0.5) / 3.0)
        : 0;
    const pivotDist = WHEELBASE * 0.48 * fwdPivotBlend;

    if (pivotDist > 0.001) {
      const rearX = this.x - forwardX * pivotDist + this.vx * dt;
      const rearZ = this.z - forwardZ * pivotDist + this.vz * dt;
      this.yaw += this.yawRate * dt;
      this.x = rearX + Math.sin(this.yaw) * pivotDist;
      this.z = rearZ + Math.cos(this.yaw) * pivotDist;
    } else {
      if (!isStopped) {
        this.yaw += this.yawRate * dt;
      }
      this.x += this.vx * dt;
      this.z += this.vz * dt;
    }
    this.wheelSpin += (vLong / WHEEL_RADIUS) * dt;

    // Guardrail elastic barrier slide (disabled in free-roam / open-world mode)
    const postQ = sampler.queryClosest(this.x, this.z, this.sampleIndex);
    if (!freeRoam) {
      const maxOffset = sampler.barrierHalfWidth;
      if (postQ.absOffset > maxOffset) {
        const sign = Math.sign(postQ.signedOffset);
        const excess = postQ.absOffset - maxOffset;
        this.x -= postQ.sample.rx * sign * excess;
        this.z -= postQ.sample.rz * sign * excess;

        const vn = this.vx * postQ.sample.rx + this.vz * postQ.sample.rz;
        if (vn * sign > 0) {
          const impact = Math.abs(vn);
          this.applyDamage(impact);
          this.vx -= postQ.sample.rx * vn * 1.28;
          this.vz -= postQ.sample.rz * vn * 1.28;
          this.vx *= 0.92;
          this.vz *= 0.92;
          this.yawRate *= 0.5;
        }
      }
    }

    // Visual body dynamics (authentic brake dive, throttle squat & damped corner roll)
    this.prevLongAccel += (aLong - this.prevLongAccel) * Math.min(1, dt * 11.5);
    this.prevLatAccel += (aLat - this.prevLatAccel) * Math.min(1, dt * 11.5);
    this.longitudinalG = this.prevLongAccel / GRAVITY;
    this.lateralG = this.prevLatAccel / GRAVITY;

    const suspRollDamp = 1 / Math.max(0.7, this.perfSuspMult * this.upgradeSuspMult);
    const targetPitch = Math.max(-0.058, Math.min(0.058, -this.prevLongAccel * 0.0032 * suspRollDamp));
    const targetRoll =
      Math.max(-0.082, Math.min(0.082, this.prevLatAccel * 0.0042 * suspRollDamp)) +
      (freeRoam ? 0 : postQ.sample.bank * 0.45);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 13);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 13);

    // 4-wheel independent suspension compression & kerb/off-road articulation [FL, FR, RL, RR]
    const suspFollow = Math.min(1, dt * 20);
    const speedFactor = Math.min(1, speed / 22);
    const longComp = Math.max(-0.045, Math.min(0.045, -this.prevLongAccel * 0.0022 * suspRollDamp));
    const latComp = Math.max(-0.055, Math.min(0.055, this.prevLatAccel * 0.003 * suspRollDamp));
    const bumpBase =
      this.surface === 'dirt'
        ? 0.046 * speedFactor
        : this.surface === 'gravel'
          ? 0.028 * speedFactor
          : this.surface === 'kerb'
            ? 0.028 * speedFactor
            : 0.004 * speedFactor;
    const kerbSignL = !freeRoam && postQ.signedOffset < 0 ? 1.35 : 0.45;
    const kerbSignR = !freeRoam && postQ.signedOffset > 0 ? 1.35 : 0.45;
    const dAlong = postQ.distanceAlong;
    const bFL = Math.sin(dAlong * 1.45) * bumpBase * (this.surface === 'kerb' ? kerbSignL : 1);
    const bFR = Math.sin(dAlong * 1.45 + 1.1) * bumpBase * (this.surface === 'kerb' ? kerbSignR : 1);
    const bRL = Math.sin((dAlong - WHEELBASE) * 1.45) * bumpBase * (this.surface === 'kerb' ? kerbSignL : 1);
    const bRR = Math.sin((dAlong - WHEELBASE) * 1.45 + 1.1) * bumpBase * (this.surface === 'kerb' ? kerbSignR : 1);

    const tFL = Math.max(-0.08, Math.min(0.08, -longComp + latComp + bFL));
    const tFR = Math.max(-0.08, Math.min(0.08, -longComp - latComp + bFR));
    const tRL = Math.max(-0.08, Math.min(0.08, longComp + latComp + bRL));
    const tRR = Math.max(-0.08, Math.min(0.08, longComp - latComp + bRR));

    this.wheelTravel[0] += (tFL - this.wheelTravel[0]) * suspFollow;
    this.wheelTravel[1] += (tFR - this.wheelTravel[1]) * suspFollow;
    this.wheelTravel[2] += (tRL - this.wheelTravel[2]) * suspFollow;
    this.wheelTravel[3] += (tRR - this.wheelTravel[3]) * suspFollow;

    const downLoad = 1 + Math.min(0.35, downforce / (MASS_KG * GRAVITY));
    this.tireLoad[0] = Math.max(0.55, Math.min(1.55, downLoad + this.wheelTravel[0] * 4.5));
    this.tireLoad[1] = Math.max(0.55, Math.min(1.55, downLoad + this.wheelTravel[1] * 4.5));
    this.tireLoad[2] = Math.max(0.55, Math.min(1.55, downLoad + this.wheelTravel[2] * 4.5));
    this.tireLoad[3] = Math.max(0.55, Math.min(1.55, downLoad + this.wheelTravel[3] * 4.5));

    this.slipRatio = Math.min(
      1,
      Math.max(
        Math.abs(vLat) / Math.max(5, speed),
        this.tcsActive ? 0.55 : 0,
        controls.handbrake && speed > 4 ? 0.85 : 0
      )
    );

    // Lap progress & wrong-way detection
    this.lastDistanceAlong = this.distanceAlong;
    this.distanceAlong = postQ.distanceAlong;
    const len = sampler.totalLength;
    const frac = this.distanceAlong / len;

    const forwardDot =
      Math.sin(this.yaw) * postQ.sample.tx + Math.cos(this.yaw) * postQ.sample.tz;
    this.wrongWay = !freeRoam && speed > 4 && forwardDot < -0.35;

    // Ordered sector checkpoints (0.25, 0.50, 0.75) prevent lap skipping
    if (!freeRoam && this.startPassedOnce && this.checkpointsPassed < TOTAL_CHECKPOINTS - 1) {
      const nextGate = (this.checkpointsPassed + 1) / TOTAL_CHECKPOINTS;
      if (frac >= nextGate && frac < nextGate + 0.22) {
        this.checkpointsPassed++;
      }
    }

    if (!freeRoam && this.lastDistanceAlong > len * 0.78 && this.distanceAlong < len * 0.22) {
      const clearedAll = this.checkpointsPassed >= TOTAL_CHECKPOINTS - 1 || this.maxLapProgress > 0.78;
      if (this.startPassedOnce && clearedAll) {
        if (this.lapTimeMs > 6000) {
          if (this.bestLapMs === null || this.lapTimeMs < this.bestLapMs) {
            this.bestLapMs = this.lapTimeMs;
          }
          if (this.lap >= assists.laps) {
            this.finished = true;
            this.finishTimeMs = this.totalTimeMs;
          } else {
            this.lap++;
          }
          this.lapTimeMs = 0;
          this.maxLapProgress = 0;
          this.checkpointsPassed = 0;
        }
      }
      this.startPassedOnce = true;
    }

    if (frac > this.maxLapProgress && frac < 0.99 && this.maxLapProgress > -0.1) {
      if (frac - this.maxLapProgress < 0.25 || this.maxLapProgress === 0) {
        if (frac < 0.25 || this.maxLapProgress > 0.1) {
          this.maxLapProgress = frac;
        }
      }
    }
  }

  public getProgressScore(totalLength: number): number {
    return this.lap - 1 + this.distanceAlong / Math.max(1, totalLength);
  }

  public getTelemetry(
    position: number,
    totalRacers: number,
    totalLaps: number,
    controls: CarControls,
    extra: {
      fps: number;
      mode: GameMode;
      modeTimerSec: number;
      modeScore: number;
      modeTarget: number;
      modeComplete: boolean;
      zoneAlert: string | null;
      parkingAligned: boolean;
      parkingPct: number;
      headlightsOn: boolean;
      collisions?: number;
    }
  ): CarTelemetry {
    return {
      speedKmh: Math.round(Math.hypot(this.vx, this.vz) * 3.6),
      rpm: Math.round(this.rpm),
      maxRpm: MAX_RPM,
      gear: this.gear,
      throttle: controls.throttle,
      brake: controls.brake,
      steerAngle: this.steerAngle,
      slipRatio: this.slipRatio,
      lateralG: Number(this.lateralG.toFixed(2)),
      longitudinalG: Number(this.longitudinalG.toFixed(2)),
      surface: this.surface,
      gripFactor: Number(this.gripFactor.toFixed(2)),
      aquaplaning: this.aquaplaning,
      absActive: this.absActive,
      tcsActive: this.tcsActive,
      lap: Math.min(this.lap, totalLaps),
      totalLaps,
      lapTimeMs: this.lapTimeMs,
      bestLapMs: this.bestLapMs,
      totalTimeMs: this.totalTimeMs,
      wrongWay: this.wrongWay,
      position,
      totalRacers,
      raceFinished: this.finished,
      distanceAlongLap: this.distanceAlong,
      fuel: Math.round(this.fuel),
      engineTemp: Math.round(this.engineTemp),
      damage: Math.round(this.damage),
      engineHealth: Math.round(this.engineHealth),
      tireHealth: Math.round(this.tireHealth),
      nos: Math.round(this.nos),
      nosActive: this.nosActive,
      driftScore: this.driftScore + Math.round(this.driftBank * this.driftCombo),
      driftCombo: this.driftCombo,
      isDrifting: this.isDrifting,
      hornActive: controls.horn,
      fps: extra.fps,
      mode: extra.mode,
      modeTimerSec: extra.modeTimerSec,
      modeScore: extra.modeScore,
      modeTarget: extra.modeTarget,
      modeComplete: extra.modeComplete,
      zoneAlert: extra.zoneAlert,
      parkingAligned: extra.parkingAligned,
      parkingPct: extra.parkingPct,
      headlightsOn: extra.headlightsOn,
      impactFlash: this.impactFlash,
      checkpoint: this.checkpointsPassed,
      totalCheckpoints: TOTAL_CHECKPOINTS,
      collisions: extra.collisions ?? 0,
    };
  }
}

const _defaultAiStates = new WeakMap<VehiclePhysics, AiDriverState>();

export function computeAiControls(
  car: VehiclePhysics,
  sampler: TrackSampler,
  weather: WeatherSettings,
  skillOffset: number,
  context?: AiContext
): CarControls {
  const wm = computeWeatherPhysics(weather);
  const diff = context?.difficulty ?? 'medium';
  let st = _defaultAiStates.get(car);
  if (!st) {
    st = createAiDriverState(pickPersonalityForSlot(0, diff), 0);
    _defaultAiStates.set(car, st);
  }
  return computeProfessionalAiControls(car, sampler, wm.asphaltGrip, skillOffset, st, {
    difficulty: diff,
    rivals: context?.rivals ?? [],
    roadHalfWidth: context?.roadHalfWidth ?? sampler.roadHalfWidth,
    playerProgress: context?.playerProgress,
    trackLength: context?.trackLength ?? sampler.totalLength,
    weatherGrip: wm.asphaltGrip,
  });
}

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
  private upgradeEngineMult = 1.0;
  private upgradeBrakeMult = 1.0;
  private upgradeSuspMult = 1.0;
  private upgradeTireMult = 1.0;
  private steeringSensitivity = 1.0;
  private smoothedSteerInput = 0;

  public setSteeringSensitivity(val: number): void {
    this.steeringSensitivity = Math.max(0.4, Math.min(2.2, val || 1.0));
  }

  public setPerformance(topSpeed = 7, acceleration = 7, handling = 7): void {
    const clamp = (n: number) => Math.max(1, Math.min(10, n));
    this.perfTopSpeedMult = 0.78 + ((clamp(topSpeed) - 1) / 9) * 0.42;
    this.perfAccelMult = 0.76 + ((clamp(acceleration) - 1) / 9) * 0.46;
    this.perfGripMult = 0.8 + ((clamp(handling) - 1) / 9) * 0.36;
  }

  public setUpgrades(upgrades: CarUpgrades): void {
    const lv = (n: number) => Math.max(1, Math.min(5, n || 1)) - 1;
    this.upgradeEngineMult = 1 + lv(upgrades.engine) * 0.085;
    this.upgradeBrakeMult = 1 + lv(upgrades.brakes) * 0.1;
    this.upgradeSuspMult = 1 + lv(upgrades.suspension) * 0.08;
    this.upgradeTireMult = 1 + lv(upgrades.tires) * 0.07;
  }

  public repair(): void {
    this.damage = 0;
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
    if (impactSpeedMs < 3.5) return;
    const severity = Math.min(28, (impactSpeedMs - 3.0) * 1.45);
    this.damage = Math.min(100, this.damage + severity);
    this.engineHealth = Math.max(20, this.engineHealth - severity * 0.72);
    this.tireHealth = Math.max(25, this.tireHealth - severity * 0.45);
    this.impactFlash = Math.min(1, Math.max(this.impactFlash, impactSpeedMs / 20));
    this.barrierHitIntensity = Math.min(1, Math.max(this.barrierHitIntensity, impactSpeedMs / 18));
    this.lastCollisionIntensity = Math.min(1, Math.max(this.lastCollisionIntensity, impactSpeedMs / 22));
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

      const targetTemp =
        84 +
        (this.rpm / MAX_RPM) * 18 +
        (this.nosActive ? 14 : 0) +
        ((100 - this.engineHealth) / 100) * 18 -
        Math.min(8, speedKmh / 35);
      this.engineTemp += (Math.min(128, Math.max(76, targetTemp)) - this.engineTemp) * Math.min(1, clampedDt * 0.65);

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

    const maxSteer = Math.max(0.16, 0.58 - (speed / 95) * 0.36);
    const steerIn = Math.max(-1, Math.min(1, controls.steer));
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

    // Gear shifting (Auto vs Manual + explicit Reverse pedal)
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (controls.reverse) {
      if (this.gear !== -1 && vLong < 4) {
        this.gear = -1;
        this.shiftCooldown = 0.12;
        this.shiftTriggered = true;
      }
    } else if (!assists.autoGear) {
      if (controls.shiftUp && !this.prevShiftUp && this.gear < 6 && this.shiftCooldown === 0) {
        this.gear = this.gear === -1 ? 1 : this.gear + 1;
        this.shiftCooldown = 0.14;
        this.shiftTriggered = true;
      }
      if (controls.shiftDown && !this.prevShiftDown && this.gear > -1 && this.shiftCooldown === 0) {
        this.gear = this.gear === 1 ? -1 : this.gear - 1;
        this.shiftCooldown = 0.14;
        this.shiftTriggered = true;
      }
    } else {
      if (this.gear === -1 && controls.throttle > 0.2 && vLong > -1.5) {
        this.gear = 1;
        this.shiftCooldown = 0.12;
        this.shiftTriggered = true;
      } else if (this.gear >= 1 && controls.brake > 0.35 && vLong < 0.8 && controls.throttle < 0.1) {
        this.gear = -1;
        this.shiftCooldown = 0.16;
        this.shiftTriggered = true;
      } else if (this.gear >= 1 && this.shiftCooldown === 0) {
        if (this.rpm > REDLINE_RPM && this.gear < 6 && vLong > 6) {
          this.gear++;
          this.shiftCooldown = 0.16;
          this.shiftTriggered = true;
        } else if (this.rpm < 3300 && this.gear > 1) {
          this.gear--;
          this.shiftCooldown = 0.16;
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
    this.nosActive = Boolean(controls.nos && this.nos > 1 && driveThrottle > 0.1 && this.gear >= 1 && hasFuel);
    const nosMult = this.nosActive ? 1.48 : 1.0;
    const engineHealthMult = 0.65 + (this.engineHealth / 100) * 0.35;
    const overheatMult = this.engineTemp > 116 ? 0.78 : 1.0;

    let driveForce = 0;
    if (hasFuel && this.shiftCooldown <= 0.04 && this.gear !== 0) {
      const torque =
        engineTorqueNm(this.rpm) *
        driveThrottle *
        this.perfAccelMult *
        this.upgradeEngineMult *
        engineHealthMult *
        overheatMult *
        nosMult;
      const wheelTorque = torque * ratio * FINAL_DRIVE * 0.88;
      driveForce = wheelTorque / WHEEL_RADIUS;
      if (this.rpm >= MAX_RPM - 80 && Math.sign(driveForce) === Math.sign(ratio)) {
        driveForce *= 0.2;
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
      const maxBrake = totalNormalLoad * this.gripFactor * 1.15 * this.upgradeBrakeMult;
      let rawBrake = brakeInput * 19500 * this.upgradeBrakeMult;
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

    const topSpeedScale = this.perfTopSpeedMult * this.upgradeEngineMult * (this.nosActive ? 1.18 : 1.0);
    const dragFactor = AERO_DRAG_COEFF / (topSpeedScale * topSpeedScale);
    const dragForce = -0.5 * 1.225 * dragFactor * vLong * Math.abs(vLong);
    const rollingForce = -vLong * (ROLLING_RES + extraRollingDrag) * MASS_KG * 2.2;
    const slopeForce = freeRoam ? 0 : -q.sample.ty * MASS_KG * GRAVITY * 0.65;

    const windRelLat = wm.windX * rightX + wm.windZ * rightZ;
    const windForceLat = windRelLat * Math.abs(windRelLat) * 1.85;

    // Consistent right-handed Y-up bicycle tire model:
    // forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw) [actually car-left when looking along +Z from behind]
    // Wait: cross(up=(0,1,0), fwd=(0,0,1)) = (+1, 0, 0) = screen-LEFT from chase camera behind car.
    // So right = (-cos yaw, sin yaw) is screen-RIGHT, and +yaw rotates fwd toward +X (screen-LEFT).
    const speedReg = Math.max(2.6, Math.abs(vLong));
    const frontSlip =
      Math.atan2(vLat - this.yawRate * (WHEELBASE * 0.48), speedReg) +
      this.steerAngle * Math.sign(vLong || 1);
    const rearSlip = Math.atan2(vLat + this.yawRate * (WHEELBASE * 0.52), speedReg);

    const pacejka = (slipRad: number, stiffness: number, peakLoad: number, rearLock: boolean) => {
      const gripScale = rearLock ? this.gripFactor * 0.46 : this.gripFactor;
      const peak = peakLoad * gripScale * 1.12;
      const B = stiffness;
      const C = 1.48;
      return -peak * Math.sin(C * Math.atan(B * slipRad));
    };

    const frontStiff =
      this.surface === 'dirt'
        ? 4.4
        : this.surface === 'gravel'
          ? 5.6
          : 7.8 * this.upgradeSuspMult;
    const rearStiff =
      this.surface === 'dirt'
        ? 4.0
        : this.surface === 'gravel'
          ? 5.2
          : 8.2 * this.upgradeSuspMult;

    const fLatFront = pacejka(frontSlip, frontStiff, frontLoad, false);
    const fLatRear = pacejka(rearSlip, rearStiff, rearLoad, controls.handbrake);

    const totalLongForce = driveForce + brakeForce + dragForce + rollingForce + slopeForce;
    const totalLatForce = fLatFront * Math.cos(this.steerAngle) + fLatRear + windForceLat;

    const aLong = totalLongForce / MASS_KG;
    const aLat = totalLatForce / MASS_KG;

    const inertiaY = MASS_KG * 1.62;
    let yawTorque =
      -fLatFront * Math.cos(this.steerAngle) * (WHEELBASE * 0.48) +
      fLatRear * (WHEELBASE * 0.52);
    // Natural yaw damping keeps high-speed stability and controllable drifts
    const yawDamp = speed < 4 ? 12000 : controls.handbrake ? 1100 : 1650;
    yawTorque -= this.yawRate * yawDamp;

    vLong += (aLong - vLat * this.yawRate) * dt;
    vLat += (aLat + vLong * this.yawRate) * dt;
    this.yawRate += (yawTorque / inertiaY) * dt;
    vLong = Math.max(-20, Math.min(102, vLong)); // up to ~367 km/h with upgrades + NOS

    this.vx = forwardX * vLong + rightX * vLat;
    this.vz = forwardZ * vLong + rightZ * vLat;
    this.yaw += this.yawRate * dt;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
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

    // Visual body dynamics
    this.prevLongAccel += (aLong - this.prevLongAccel) * Math.min(1, dt * 10);
    this.prevLatAccel += (aLat - this.prevLatAccel) * Math.min(1, dt * 10);
    this.longitudinalG = this.prevLongAccel / GRAVITY;
    this.lateralG = this.prevLatAccel / GRAVITY;

    const suspRollDamp = 1 / this.upgradeSuspMult;
    const targetPitch = Math.max(-0.05, Math.min(0.05, -this.prevLongAccel * 0.0028 * suspRollDamp));
    const targetRoll =
      Math.max(-0.075, Math.min(0.075, this.prevLatAccel * 0.0038 * suspRollDamp)) +
      (freeRoam ? 0 : postQ.sample.bank * 0.45);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 12);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 12);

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
    };
  }
}

export function computeAiControls(
  car: VehiclePhysics,
  sampler: TrackSampler,
  weather: WeatherSettings,
  skillOffset: number,
  context?: AiContext
): CarControls {
  const wm = computeWeatherPhysics(weather);
  const speed = Math.hypot(car.vx, car.vz);
  const difficulty = context?.difficulty ?? 'medium';
  const roadHW = context?.roadHalfWidth ?? sampler.roadHalfWidth;
  const maxSafeLane = Math.max(1.8, roadHW - 2.3);
  const trackLen = context?.trackLength ?? sampler.totalLength;

  // Difficulty profile tuning (calibrated so Hard cleanly stays on tarmac and sets fastest lap times)
  const diffSpeedScale = difficulty === 'easy' ? 0.78 : difficulty === 'hard' ? 1.0 : 0.9;
  const diffThrottleCap = difficulty === 'easy' ? 0.74 : difficulty === 'hard' ? 1.0 : 0.89;
  const diffBrakeMargin = difficulty === 'easy' ? 4.0 : difficulty === 'hard' ? 0.4 : 1.8;

  const lookAhead = Math.max(12, Math.min(46, speed * 0.78 + 11));
  const nearSample = sampler.sampleAtDistance(car.distanceAlong + lookAhead * 0.5);
  const targetSample = sampler.sampleAtDistance(car.distanceAlong + lookAhead);
  const farSample = sampler.sampleAtDistance(car.distanceAlong + lookAhead * 1.9);
  const ultraFarSample = sampler.sampleAtDistance(car.distanceAlong + lookAhead * 3.1);

  // Dynamic racing line: bias outside before corners, clip inside apex through corners
  const entryCurv = farSample.curvature;
  const apexCurv = nearSample.curvature + targetSample.curvature * 0.5;
  let racingLineOffset = skillOffset * 0.95;
  if (Math.abs(apexCurv) > 0.004) {
    // Inside apex bias
    racingLineOffset = Math.sign(apexCurv) * Math.min(maxSafeLane * 0.58, Math.abs(apexCurv) * 180);
  } else if (Math.abs(entryCurv) > 0.006) {
    // Setup on outside entry before turn-in
    racingLineOffset = -Math.sign(entryCurv) * Math.min(maxSafeLane * 0.48, Math.abs(entryCurv) * 110);
  }

  // Overtaking & collision avoidance against other AI cars and the player
  let overtakeBias = 0;
  let avoidSlowFactor = 1.0;
  let emergencyBrake = 0;
  let defensiveLane = false;

  if (context && context.rivals.length > 0) {
    const carSample = sampler.samples[car.sampleIndex] ?? nearSample;
    const carOffset = (car.x - carSample.x) * carSample.rx + (car.z - carSample.z) * carSample.rz;

    let nearestAheadGap = 999;
    let nearestAheadOffset = 0;
    let nearestAheadSpeed = 999;
    let nearestAheadIsPlayer = false;

    for (let i = 0; i < context.rivals.length; i++) {
      const r = context.rivals[i];
      const dx = r.x - car.x;
      const dz = r.z - car.z;
      if (dx * dx + dz * dz < 0.36) continue; // skip self

      // Shortest wrapped forward distance along track
      let ds = r.distanceAlong - car.distanceAlong;
      if (ds > trackLen * 0.5) ds -= trackLen;
      if (ds < -trackLen * 0.5) ds += trackLen;

      const latGap = r.signedOffset - carOffset;
      const absLat = Math.abs(latGap);
      const rSpeed = Math.hypot(r.vx, r.vz);

      // Side-by-side collision avoidance
      if (Math.abs(ds) < 6.2 && absLat < 3.4) {
        const pushSign = latGap >= 0 ? -1 : 1;
        const urgency = 1 - Math.max(0, absLat - 1.5) / 2.2;
        overtakeBias += pushSign * (2.6 + urgency * 2.4);
        if (ds > 0 && absLat < 2.3) {
          avoidSlowFactor = Math.min(avoidSlowFactor, 0.72);
        }
      }

      // Track closest slower vehicle directly ahead for overtaking
      if (ds > 3.5 && ds < 34 && absLat < 3.5 && ds < nearestAheadGap) {
        nearestAheadGap = ds;
        nearestAheadOffset = r.signedOffset;
        nearestAheadSpeed = rSpeed;
        nearestAheadIsPlayer = r.isPlayer;
      }

      // Player close behind: mildly hold defensive inside line on straights (hard/medium)
      if (
        r.isPlayer &&
        difficulty !== 'easy' &&
        ds < -2.5 &&
        ds > -18 &&
        Math.abs(apexCurv) < 0.008 &&
        absLat < 4.5
      ) {
        defensiveLane = true;
      }
    }

    if (nearestAheadGap < 34 && (speed > nearestAheadSpeed - 2.5 || nearestAheadGap < 16)) {
      // Pick whichever side has more open room within road bounds
      const roomRight = maxSafeLane - nearestAheadOffset;
      const roomLeft = maxSafeLane + nearestAheadOffset;
      const passDir = roomRight >= roomLeft ? 1 : -1;
      const passTarget = nearestAheadOffset + passDir * 3.85;
      racingLineOffset = Math.max(-maxSafeLane, Math.min(maxSafeLane, passTarget));

      // Brake safely only if still blocked directly in front at close range
      const latClear = Math.abs(nearestAheadOffset - carOffset);
      if (nearestAheadGap < 11.5 && latClear < 2.45 && speed > nearestAheadSpeed + 1.5) {
        emergencyBrake = Math.min(0.85, (11.5 - nearestAheadGap) / 10);
        avoidSlowFactor = Math.min(avoidSlowFactor, nearestAheadIsPlayer ? 0.55 : 0.45);
      } else if (nearestAheadGap < 18 && latClear < 2.2) {
        avoidSlowFactor = Math.min(avoidSlowFactor, 0.8);
      }
    } else if (defensiveLane && Math.abs(carOffset) < maxSafeLane * 0.6) {
      racingLineOffset = Math.max(-maxSafeLane * 0.45, Math.min(maxSafeLane * 0.45, carOffset * 0.7));
    }
  }

  const desiredLane = Math.max(
    -maxSafeLane,
    Math.min(maxSafeLane, racingLineOffset + overtakeBias)
  );
  // Smooth lane changes to avoid twitchy zig-zagging
  car.aiLaneOffset += (desiredLane - car.aiLaneOffset) * 0.08;

  const tx = targetSample.x + targetSample.rx * car.aiLaneOffset;
  const tz = targetSample.z + targetSample.rz * car.aiLaneOffset;

  const desiredYaw = Math.atan2(tx - car.x, tz - car.z);
  let diff = desiredYaw - car.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const steer = Math.max(-1, Math.min(1, diff * 2.25));

  // Corner braking using multi-point curvature preview (near, target, far, ultra-far)
  // Note: sample.curvature is signed turn angle per meter (1/radius), so combine with geometric heading delta
  const nearCurv = Math.max(Math.abs(nearSample.curvature), Math.abs(targetSample.curvature));
  const upcomingCurv = Math.max(Math.abs(farSample.curvature), Math.abs(ultraFarSample.curvature) * 0.85);
  let dHeadFar = Math.atan2(farSample.tx, farSample.tz) - Math.atan2(nearSample.tx, nearSample.tz);
  while (dHeadFar > Math.PI) dHeadFar -= Math.PI * 2;
  while (dHeadFar < -Math.PI) dHeadFar += Math.PI * 2;
  const geomCurv = Math.abs(dHeadFar) / Math.max(12, lookAhead * 1.35);
  const curv = Math.max(nearCurv, upcomingCurv, geomCurv);

  const gripScale = Math.max(0.45, wm.asphaltGrip * (car.surface === 'gravel' ? 0.85 : car.surface === 'dirt' ? 0.68 : 1.0));
  const safeLatA = (difficulty === 'hard' ? 9.8 : difficulty === 'medium' ? 8.8 : 7.6) * gripScale;
  const cornerSpeed = curv > 0.0014 ? Math.sqrt(safeLatA / curv) : 92;

  // Mild player-position awareness so races stay competitive without unfair warping
  let packPace = 1.0;
  if (context?.playerProgress !== undefined) {
    const gap = context.playerProgress - car.getProgressScore(trackLen);
    if (gap > 0.06) {
      packPace += Math.min(0.08, gap * (difficulty === 'easy' ? 0.12 : 0.24));
    } else if (gap < -0.14) {
      packPace -= Math.min(0.07, Math.abs(gap) * (difficulty === 'easy' ? 0.18 : 0.1));
    }
  }

  const skillFactor = 0.88 + skillOffset * 0.06;
  const targetSpeed = cornerSpeed * diffSpeedScale * skillFactor * packPace * avoidSlowFactor;

  let throttle = diffThrottleCap;
  let brake = emergencyBrake;

  if (speed > targetSpeed + diffBrakeMargin) {
    throttle = 0.02;
    brake = Math.max(brake, Math.min(0.96, (speed - targetSpeed) / 10));
  } else if (speed > targetSpeed) {
    throttle = Math.min(throttle, 0.25);
  } else if (Math.abs(diff) > 0.35) {
    throttle = Math.min(throttle, 0.45);
  }

  // Use NOS sparingly on long clean straights (hard difficulty only)
  const useNos =
    difficulty === 'hard' &&
    curv < 0.005 &&
    Math.abs(diff) < 0.12 &&
    speed > 28 &&
    speed < targetSpeed - 12 &&
    car.nos > 35;

  return {
    throttle,
    brake,
    reverse: false,
    steer,
    handbrake: false,
    nos: useNos,
    horn: false,
    shiftUp: false,
    shiftDown: false,
    reset: false,
  };
}

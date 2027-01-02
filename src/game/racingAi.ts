import { TrackSampler } from './trackGeometry';
import { CarControls, WeatherSettings } from './types';

export type AiPersonalityId =
  | 'beginner'
  | 'normal'
  | 'professional'
  | 'expert'
  | 'champion';

export interface AiPersonalityProfile {
  id: AiPersonalityId;
  label: string;
  speedScale: number; // multiplier on optimal corner/straight speed profile
  maxThrottle: number; // cap on straightaway throttle
  brakeConfidence: number; // multiplier on braking capability (higher = later braking)
  cornerGripUse: number; // fraction of theoretical tire grip used in corners
  linePrecision: number; // 0..1 adherence to optimal racing line
  overtakeAggression: number; // 0..1 willingness to pass closely
  reactionGain: number; // PID steering responsiveness multiplier
  minSafeGapM: number; // extra following buffer
  usesNos: boolean;
  defendsLine: boolean;
}

export const AI_PERSONALITIES: Record<AiPersonalityId, AiPersonalityProfile> = {
  beginner: {
    id: 'beginner',
    label: 'Beginner',
    speedScale: 0.78,
    maxThrottle: 0.8,
    brakeConfidence: 0.86,
    cornerGripUse: 0.68,
    linePrecision: 0.62,
    overtakeAggression: 0.35,
    reactionGain: 0.88,
    minSafeGapM: 9.5,
    usesNos: false,
    defendsLine: false,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    speedScale: 0.87,
    maxThrottle: 0.89,
    brakeConfidence: 0.94,
    cornerGripUse: 0.74,
    linePrecision: 0.78,
    overtakeAggression: 0.55,
    reactionGain: 0.96,
    minSafeGapM: 7.2,
    usesNos: false,
    defendsLine: false,
  },
  professional: {
    id: 'professional',
    label: 'Professional',
    speedScale: 0.95,
    maxThrottle: 0.96,
    brakeConfidence: 1.0,
    cornerGripUse: 0.8,
    linePrecision: 0.9,
    overtakeAggression: 0.72,
    reactionGain: 1.03,
    minSafeGapM: 5.4,
    usesNos: false,
    defendsLine: true,
  },
  expert: {
    id: 'expert',
    label: 'Expert',
    speedScale: 1.01,
    maxThrottle: 1.0,
    brakeConfidence: 1.04,
    cornerGripUse: 0.85,
    linePrecision: 0.94,
    overtakeAggression: 0.86,
    reactionGain: 1.08,
    minSafeGapM: 4.5,
    usesNos: true,
    defendsLine: true,
  },
  champion: {
    id: 'champion',
    label: 'Champion',
    speedScale: 1.07,
    maxThrottle: 1.0,
    brakeConfidence: 1.08,
    cornerGripUse: 0.89,
    linePrecision: 0.98,
    overtakeAggression: 0.95,
    reactionGain: 1.12,
    minSafeGapM: 3.9,
    usesNos: true,
    defendsLine: true,
  },
};

export interface AiRivalSnapshot {
  x: number;
  z: number;
  vx: number;
  vz: number;
  distanceAlong: number;
  signedOffset: number;
  progress: number;
  isPlayer: boolean;
}

export interface AiVehicleLike {
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  yawRate: number;
  sampleIndex: number;
  distanceAlong: number;
  surface: string;
  gripFactor: number;
  nos: number;
  wrongWay: boolean;
  aiLaneOffset: number;
  getProgressScore: (totalLength: number) => number;
}

export interface AiStepContext {
  difficulty: 'easy' | 'medium' | 'hard';
  rivals: AiRivalSnapshot[];
  roadHalfWidth: number;
  playerProgress?: number;
  trackLength?: number;
  weatherGrip?: number;
  dt?: number;
}

export interface AiDriverState {
  personality: AiPersonalityId;
  // PID steering memory
  pidIntegral: number;
  prevHeadingErr: number;
  smoothedDeriv: number;
  smoothedSteer: number;
  // Committed overtaking memory (prevents weaving)
  laneOffset: number;
  overtakeSide: -1 | 0 | 1;
  overtakeTimer: number;
  preferredSideBias: number; // deterministic slight lane variety on straights
  // Non-teleport physical recovery state
  recoveryMode: 'none' | 'reverse' | 'rejoin';
  stuckTimer: number;
  wrongWayTimer: number;
  recoveryTimer: number;
  // Distance-based LOD throttle
  tickCounter: number;
  lastControls: CarControls;
}

export interface RacingLineNode {
  x: number;
  z: number;
  optOffset: number; // signed offset from centerline (+ right, - left)
  safeSpeedMs: number; // forward/backward-propagated braking speed profile (dry grip = 1.0)
  curvature: number;
  maxAheadCurv: number;
}

const _lineCache = new WeakMap<TrackSampler, RacingLineNode[]>();

export function pickPersonalityForSlot(
  slotIndex: number,
  difficulty: 'easy' | 'medium' | 'hard'
): AiPersonalityId {
  const easyPool: AiPersonalityId[] = ['beginner', 'beginner', 'normal', 'normal', 'professional'];
  const medPool: AiPersonalityId[] = ['normal', 'professional', 'professional', 'expert', 'beginner'];
  const hardPool: AiPersonalityId[] = ['champion', 'expert', 'expert', 'professional', 'champion'];
  const pool = difficulty === 'easy' ? easyPool : difficulty === 'hard' ? hardPool : medPool;
  return pool[slotIndex % pool.length];
}

export function createAiDriverState(
  personality: AiPersonalityId,
  slotIndex = 0
): AiDriverState {
  const sideBias = ((slotIndex % 3) - 1) * 0.55;
  return {
    personality,
    pidIntegral: 0,
    prevHeadingErr: 0,
    smoothedDeriv: 0,
    smoothedSteer: 0,
    laneOffset: 0,
    overtakeSide: 0,
    overtakeTimer: 0,
    preferredSideBias: sideBias,
    recoveryMode: 'none',
    stuckTimer: 0,
    wrongWayTimer: 0,
    recoveryTimer: 0,
    tickCounter: slotIndex,
    lastControls: {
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
    },
  };
}

export function resetAiDriverState(state: AiDriverState): void {
  state.pidIntegral = 0;
  state.prevHeadingErr = 0;
  state.smoothedDeriv = 0;
  state.smoothedSteer = 0;
  state.laneOffset = 0;
  state.overtakeSide = 0;
  state.overtakeTimer = 0;
  state.recoveryMode = 'none';
  state.stuckTimer = 0;
  state.wrongWayTimer = 0;
  state.recoveryTimer = 0;
  state.lastControls.throttle = 0;
  state.lastControls.brake = 0;
  state.lastControls.reverse = false;
  state.lastControls.steer = 0;
  state.lastControls.handbrake = false;
  state.lastControls.nos = false;
}

/**
 * Generates and caches a smooth optimal racing line and forward/backward
 * braking speed profile along any track spline (GP, mountain, forest, highway, rally).
 */
export function getOrBuildRacingLine(sampler: TrackSampler): RacingLineNode[] {
  const cached = _lineCache.get(sampler);
  if (cached) return cached;

  const samples = sampler.samples;
  const n = samples.length;
  const maxLineOffset = Math.max(1.2, sampler.roadHalfWidth - 2.35);

  const offsets = new Float32Array(n);
  const curvatures = new Float32Array(n);
  const segLens = new Float32Array(n);

  // Pass 1: compute robust local geometric curvature (handles sharp hairpins & wide sweepers evenly)
  for (let i = 0; i < n; i++) {
    const prev = samples[(i - 2 + n) % n];
    const curr = samples[i];
    const next = samples[(i + 2) % n];
    const stepNext = samples[(i + 1) % n];
    segLens[i] = Math.max(1, Math.hypot(stepNext.x - curr.x, stepNext.z - curr.z));

    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (l1 * l2)));
    const cross = v1x * v2z - v1z * v2x;
    // Positive cross (in XZ with right = (-tz, tx)) corresponds to curving toward +right
    const signedCurv = (cross >= 0 ? 1 : -1) * (Math.acos(dot) / Math.max(2, (l1 + l2) * 0.5));
    // Blend sampler's smoothed curvature with wide-chord curvature so no sharp kink is missed
    curvatures[i] = Math.abs(signedCurv) > Math.abs(curr.curvature) ? signedCurv : curr.curvature;
  }

  // Pass 2: initial outside→inside-apex→outside offset seeding from curvature
  for (let i = 0; i < n; i++) {
    const cNow = curvatures[i];
    const cAhead = curvatures[(i + 6) % n];
    const cBehind = curvatures[(i - 6 + n) % n];
    let target = 0;
    if (Math.abs(cNow) > 0.002) {
      // Clip inside apex of current corner
      target = Math.sign(cNow) * Math.min(maxLineOffset, Math.abs(cNow) * 260);
    } else if (Math.abs(cAhead) > 0.003) {
      // Open up on outside approaching corner entry
      target = -Math.sign(cAhead) * Math.min(maxLineOffset * 0.72, Math.abs(cAhead) * 180);
    } else if (Math.abs(cBehind) > 0.003) {
      // Track out toward outside exiting corner
      target = -Math.sign(cBehind) * Math.min(maxLineOffset * 0.6, Math.abs(cBehind) * 140);
    }
    offsets[i] = Math.max(-maxLineOffset, Math.min(maxLineOffset, target));
  }

  // Pass 3: Laplacian smoothing iterations for silk-smooth spline racing line (zero zig-zags)
  const tmp = new Float32Array(n);
  for (let iter = 0; iter < 5; iter++) {
    for (let i = 0; i < n; i++) {
      const p2 = offsets[(i - 2 + n) % n];
      const p1 = offsets[(i - 1 + n) % n];
      const c = offsets[i];
      const n1 = offsets[(i + 1) % n];
      const n2 = offsets[(i + 2) % n];
      tmp[i] = Math.max(
        -maxLineOffset,
        Math.min(maxLineOffset, p2 * 0.1 + p1 * 0.22 + c * 0.36 + n1 * 0.22 + n2 * 0.1)
      );
    }
    offsets.set(tmp);
  }

  // Pass 4: compute speed limits along the smoothed racing line using curvature + backward braking pass
  const speeds = new Float32Array(n);
  const maxStraightSpeed = 76; // ~274 km/h reference straightaway speed (dry)
  const nominalLatAccel = 7.05; // m/s^2 calibrated to vehicle tire friction circle (keeps Champion crisp on asphalt)

  for (let i = 0; i < n; i++) {
    const sPrev = samples[(i - 1 + n) % n];
    const sCurr = samples[i];
    const sNext = samples[(i + 1) % n];
    const oxP = sPrev.x + sPrev.rx * offsets[(i - 1 + n) % n];
    const ozP = sPrev.z + sPrev.rz * offsets[(i - 1 + n) % n];
    const oxC = sCurr.x + sCurr.rx * offsets[i];
    const ozC = sCurr.z + sCurr.rz * offsets[i];
    const oxN = sNext.x + sNext.rx * offsets[(i + 1) % n];
    const ozN = sNext.z + sNext.rz * offsets[(i + 1) % n];

    const v1x = oxC - oxP;
    const v1z = ozC - ozP;
    const v2x = oxN - oxC;
    const v2z = ozN - ozC;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (l1 * l2)));
    const lineCurv = Math.acos(dot) / Math.max(1.5, (l1 + l2) * 0.5);
    const effCurv = Math.max(lineCurv, Math.abs(curvatures[i]) * 1.0);

    const safeV =
      effCurv > 0.0014
        ? Math.min(maxStraightSpeed, Math.sqrt(nominalLatAccel / effCurv))
        : maxStraightSpeed;
    speeds[i] = Math.max(9.5, safeV);
  }

  // Backward braking propagation (2 full wraps for closed circuits) — guarantees early corner braking!
  const maxBrakeDecel = 7.65; // m/s^2 realistic trail-braking deceleration margin
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const nextIdx = (i + 1) % n;
      const d = segLens[i];
      const vNext = speeds[nextIdx];
      const vAllow = Math.sqrt(vNext * vNext + 2 * maxBrakeDecel * d);
      if (vAllow < speeds[i]) speeds[i] = vAllow;
    }
  }

  // Forward acceleration smoothing (so speed targets rise smoothly out of corners)
  const maxAccel = 7.2;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const nextIdx = (i + 1) % n;
      const d = segLens[i];
      const vCurr = speeds[i];
      const vReach = Math.sqrt(vCurr * vCurr + 2 * maxAccel * d);
      if (vReach < speeds[nextIdx]) speeds[nextIdx] = vReach;
    }
  }

  // Build final cached nodes
  const nodes: RacingLineNode[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    let maxAheadCurv = 0;
    for (let k = 1; k <= 12; k++) {
      const c = Math.abs(curvatures[(i + k) % n]);
      if (c > maxAheadCurv) maxAheadCurv = c;
    }
    nodes[i] = {
      x: s.x + s.rx * offsets[i],
      z: s.z + s.rz * offsets[i],
      optOffset: offsets[i],
      safeSpeedMs: speeds[i],
      curvature: curvatures[i],
      maxAheadCurv,
    };
  }

  _lineCache.set(sampler, nodes);
  return nodes;
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function writeControls(
  out: CarControls,
  throttle: number,
  brake: number,
  steer: number,
  reverse = false,
  nos = false
): CarControls {
  out.throttle = throttle;
  out.brake = brake;
  out.steer = steer;
  out.reverse = reverse;
  out.handbrake = false;
  out.nos = nos;
  out.horn = false;
  out.shiftUp = false;
  out.shiftDown = false;
  out.reset = false;
  return out;
}

/**
 * Steps a single intelligent racing AI opponent using real vehicle physics inputs
 * (predictive PID steering, optimal spline racing line, backward-pass corner braking,
 * committed safe overtaking, collision avoidance, personality tuning, and physical recovery).
 */
export function computeProfessionalAiControls(
  car: AiVehicleLike,
  sampler: TrackSampler,
  weatherGrip: number,
  skillOffset: number,
  state: AiDriverState,
  context: AiStepContext
): CarControls {
  const dt = Math.min(0.05, Math.max(0.008, context.dt ?? 1 / 60));
  const out = state.lastControls;
  const profile = AI_PERSONALITIES[state.personality] ?? AI_PERSONALITIES.normal;
  const nodes = getOrBuildRacingLine(sampler);
  const samples = sampler.samples;
  const n = samples.length;
  const trackLen = context.trackLength ?? sampler.totalLength;
  const roadHW = context.roadHalfWidth ?? sampler.roadHalfWidth;
  const maxSafeLane = Math.max(1.6, roadHW - 2.15);

  const speed = Math.hypot(car.vx, car.vz);
  const fx = Math.sin(car.yaw);
  const fz = Math.cos(car.yaw);
  const idx = ((car.sampleIndex % n) + n) % n;
  const currSample = samples[idx];
  const carOffset = (car.x - currSample.x) * currSample.rx + (car.z - currSample.z) * currSample.rz;
  const forwardDot = fx * currSample.tx + fz * currSample.tz;

  // ------------------------------------------------------------------
  // 1. NON-TELEPORT PHYSICAL RECOVERY SYSTEM (stuck / wrong-way / wall)
  // ------------------------------------------------------------------
  if (speed < 2.2) {
    state.stuckTimer += dt;
  } else {
    state.stuckTimer = Math.max(0, state.stuckTimer - dt * 1.8);
  }

  if (forwardDot < -0.22) {
    state.wrongWayTimer += dt;
  } else {
    state.wrongWayTimer = Math.max(0, state.wrongWayTimer - dt * 2.5);
  }

  if (state.recoveryMode === 'none') {
    if (state.stuckTimer > 1.25 || state.wrongWayTimer > 0.65) {
      state.recoveryMode = 'reverse';
      state.recoveryTimer = 0;
      state.pidIntegral = 0;
      state.overtakeSide = 0;
    }
  } else if (state.recoveryMode === 'reverse') {
    state.recoveryTimer += dt;
    // Brief reverse with steering away from barrier/edge so nose rotates toward track forward
    const carRightDot = currSample.tx * -fz + currSample.tz * fx;
    const steerReverse =
      forwardDot < 0.0
        ? carRightDot >= 0
          ? -1.0
          : 1.0
        : carOffset > 0
          ? -0.95
          : 0.95;
    if (
      (forwardDot > 0.35 && Math.abs(carOffset) < roadHW * 0.9) ||
      state.recoveryTimer > 0.85
    ) {
      state.recoveryMode = 'rejoin';
      state.recoveryTimer = 0;
      state.pidIntegral = 0;
    }
    return writeControls(out, 0, 0, steerReverse, true, false);
  } else if (state.recoveryMode === 'rejoin') {
    state.recoveryTimer += dt;
    const aheadIdx = (idx + 5) % n;
    const rejoinTarget = samples[aheadIdx];
    const desiredYaw = Math.atan2(rejoinTarget.x - car.x, rejoinTarget.z - car.z);
    const err = wrapAngle(desiredYaw - car.yaw);
    const steer = Math.max(-1, Math.min(1, Math.abs(err) > 0.5 ? Math.sign(err) : err * 2.6));
    if (Math.abs(carOffset) < roadHW * 0.78 && forwardDot > 0.74 && speed > 4.5) {
      state.recoveryMode = 'none';
      state.stuckTimer = 0;
      state.wrongWayTimer = 0;
      state.recoveryTimer = 0;
    } else if (speed < 1.8 && state.recoveryTimer > 1.1) {
      // Only reverse again if physically stalled against a barrier
      state.recoveryMode = 'reverse';
      state.recoveryTimer = 0;
    } else if (state.recoveryTimer > 5.0 && forwardDot > 0.4) {
      state.recoveryMode = 'none';
      state.stuckTimer = 0;
      state.wrongWayTimer = 0;
      state.recoveryTimer = 0;
    }
    // Keep speed controlled while turning tightly around (~15-25 km/h for tightest radius!)
    const turnThr = Math.abs(err) > 1.2 ? (speed > 7 ? 0.0 : 0.35) : Math.abs(err) > 0.6 ? 0.42 : 0.78;
    const turnBrk = Math.abs(err) > 1.2 && speed > 9 ? 0.45 : 0;
    return writeControls(out, turnThr, turnBrk, steer, false, false);
  }

  // ------------------------------------------------------------------
  // 2. OPTIMAL SPLINE RACING LINE & LOOK-AHEAD SELECTION
  // ------------------------------------------------------------------
  const nodeCurr = nodes[idx];
  const baseLineOffset =
    nodeCurr.optOffset * profile.linePrecision +
    state.preferredSideBias * (1 - profile.linePrecision * 0.65);

  const straightAhead = nodeCurr.maxAheadCurv < 0.0028 && Math.abs(nodeCurr.curvature) < 0.0024;
  const lookAheadM = straightAhead
    ? Math.max(12, Math.min(42, 11 + speed * 0.58))
    : Math.max(9.5, Math.min(30, 8.2 + speed * 0.44));
  const avgSegM = Math.max(1.5, trackLen / n);
  const lookAheadSteps = Math.max(2, Math.min(16, Math.round(lookAheadM / avgSegM)));
  const targetIdx = (idx + lookAheadSteps) % n;
  const targetSample = samples[targetIdx];
  const targetNode = nodes[targetIdx];

  // Blend optimal line offset toward upcoming curve
  let desiredLane =
    targetNode.optOffset * profile.linePrecision +
    baseLineOffset * (1 - profile.linePrecision * 0.4) +
    skillOffset * 0.45 * (1 - profile.linePrecision * 0.5);

  // Pull firmly back inside road bounds if car drifts toward shoulder/gravel/dirt
  if (Math.abs(carOffset) > maxSafeLane) {
    desiredLane = Math.sign(carOffset) * (maxSafeLane * 0.4);
  }

  // ------------------------------------------------------------------
  // 3. COLLISION AVOIDANCE & COMMITTED SAFE OVERTAKING
  // ------------------------------------------------------------------
  let followThrottleCap = 1.0;
  let followBrake = 0;
  let sideAvoidBias = 0;

  if (state.overtakeTimer > 0) {
    state.overtakeTimer -= dt;
    if (state.overtakeTimer <= 0) {
      state.overtakeSide = 0;
    }
  }

  const rivals = context.rivals;
  if (rivals.length > 0) {
    let closestAheadDist = 999;
    let closestAheadSpeed = 999;
    let closestAheadOffset = 0;
    let closestAheadLat = 999;
    let closestAheadIsPlayer = false;
    let leftBlocked = false;
    let rightBlocked = false;
    let playerCloseBehind = false;

    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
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

      // Track side lane occupancy for safe lane changes & overtaking
      if (ds > -6.5 && ds < 24) {
        if (latGap > 1.2 && latGap < 5.2) rightBlocked = true;
        if (latGap < -1.2 && latGap > -5.2) leftBlocked = true;
      }

      // Immediate side-by-side collision prevention (gentle lateral cushion, no sudden jerks)
      if (Math.abs(ds) < 6.4 && absLat < 3.6) {
        const pushSign = latGap >= 0 ? -1 : 1;
        const urgency = 1 - Math.max(0, absLat - 1.4) / 2.4;
        sideAvoidBias += pushSign * (1.8 + urgency * 2.1);
        if (ds > 0.8 && absLat < 2.4) {
          followThrottleCap = Math.min(followThrottleCap, 0.72);
        }
      }

      // Find nearest blocking car ahead in our path
      if (ds > 2.2 && ds < 40 && absLat < 3.45 && ds < closestAheadDist) {
        closestAheadDist = ds;
        closestAheadSpeed = rSpeed;
        closestAheadOffset = r.signedOffset;
        closestAheadLat = absLat;
        closestAheadIsPlayer = r.isPlayer;
      }

      // Notice player closing in behind (subtle defensive line on straights for Pro/Expert/Champion)
      if (
        r.isPlayer &&
        profile.defendsLine &&
        ds < -2.5 &&
        ds > -20 &&
        nodeCurr.maxAheadCurv < 0.004 &&
        absLat < 5.0
      ) {
        playerCloseBehind = true;
      }
    }

    // Handle slower vehicle ahead: overtake cleanly when safe, else maintain following distance
    const closingSpeed = speed - closestAheadSpeed;
    const safeFollowGap = profile.minSafeGapM + speed * 0.34;
    const sharpCornerAhead = nodeCurr.maxAheadCurv > 0.008;

    if (closestAheadDist < 38) {
      const wantPass =
        (closingSpeed > 1.2 || closestAheadDist < 19) &&
        (!sharpCornerAhead || closestAheadDist < 14);

      if (wantPass && profile.overtakeAggression > 0.25) {
        // Commit to a clear passing side once chosen (stops weaving)
        if (state.overtakeSide === 0) {
          const roomRight = maxSafeLane - closestAheadOffset;
          const roomLeft = maxSafeLane + closestAheadOffset;
          const canRight = roomRight > 2.6 && !rightBlocked;
          const canLeft = roomLeft > 2.6 && !leftBlocked;
          if (canRight && canLeft) {
            state.overtakeSide = roomRight >= roomLeft ? 1 : -1;
            state.overtakeTimer = 2.6;
          } else if (canRight) {
            state.overtakeSide = 1;
            state.overtakeTimer = 2.4;
          } else if (canLeft) {
            state.overtakeSide = -1;
            state.overtakeTimer = 2.4;
          }
        } else {
          // Cancel committed overtake if that side became blocked
          if ((state.overtakeSide === 1 && rightBlocked && closestAheadDist > 6) ||
              (state.overtakeSide === -1 && leftBlocked && closestAheadDist > 6)) {
            state.overtakeSide = 0;
          }
        }
      }

      if (state.overtakeSide !== 0) {
        const passLane = closestAheadOffset + state.overtakeSide * 4.35;
        desiredLane = Math.max(-maxSafeLane, Math.min(maxSafeLane, passLane));
      }

      // Predictive Time-To-Collision braking when directly behind another car
      if (closestAheadLat < 2.65 && closestAheadDist < safeFollowGap + 6) {
        const ttc = closingSpeed > 0.8 ? closestAheadDist / closingSpeed : 99;
        if (closestAheadDist < 8.5 || (ttc < 1.35 && closingSpeed > 1.5)) {
          const urgency = closestAheadDist < 7.5 ? 0.82 : Math.min(0.72, (1.5 - ttc) * 0.75);
          followBrake = Math.max(followBrake, urgency);
          followThrottleCap = Math.min(followThrottleCap, closestAheadIsPlayer ? 0.35 : 0.25);
        } else if (closestAheadDist < safeFollowGap + 2) {
          followThrottleCap = Math.min(followThrottleCap, 0.58);
        }
      }
    } else if (playerCloseBehind && Math.abs(carOffset) < maxSafeLane * 0.65) {
      // Smoothly hold inside/center line without erratic blocking
      desiredLane = Math.max(-maxSafeLane * 0.42, Math.min(maxSafeLane * 0.42, carOffset * 0.82));
    }
  }

  // Smooth lateral lane transition (prevents sudden jerks & zigzagging)
  const clampedLane = Math.max(
    -maxSafeLane,
    Math.min(maxSafeLane, desiredLane + sideAvoidBias)
  );
  const laneBlendRate = state.overtakeSide !== 0 ? 4.8 : 2.9;
  state.laneOffset += (clampedLane - state.laneOffset) * (1 - Math.exp(-dt * laneBlendRate));
  car.aiLaneOffset = state.laneOffset;

  // ------------------------------------------------------------------
  // 4. PREDICTIVE PID STEERING CONTROLLER (stable, zero oscillation)
  // ------------------------------------------------------------------
  const tx = targetSample.x + targetSample.rx * state.laneOffset;
  const tz = targetSample.z + targetSample.rz * state.laneOffset;
  const desiredYaw = Math.atan2(tx - car.x, tz - car.z);
  // Blend actual velocity heading at speed so the AI naturally catches and damps any lateral slip
  const velYaw = speed > 6 ? Math.atan2(car.vx, car.vz) : car.yaw;
  const slipErr = wrapAngle(car.yaw - velYaw);
  const effHeading = speed > 6 ? wrapAngle(car.yaw - slipErr * 0.35) : car.yaw;
  const headingErr = wrapAngle(desiredYaw - effHeading);

  // PID terms with anti-windup integral & low-pass filtered derivative
  const rawDeriv = (headingErr - state.prevHeadingErr) / dt;
  state.prevHeadingErr = headingErr;
  state.smoothedDeriv += (rawDeriv - state.smoothedDeriv) * (1 - Math.exp(-dt * 12));

  if (Math.abs(headingErr) < 0.35 && speed > 4) {
    state.pidIntegral = Math.max(-0.22, Math.min(0.22, state.pidIntegral + headingErr * dt));
  } else {
    state.pidIntegral *= Math.exp(-dt * 4);
  }

  // Speed-adaptive gains: crisp turn-in at low speed, laser-stable at 200+ km/h
  const speedNorm = Math.min(1, speed / 55);
  const kp = (2.05 - speedNorm * 0.85) * profile.reactionGain;
  const ki = 0.16 * profile.reactionGain;
  const kd = 0.12;
  const kYawDamp = 0.22 + speedNorm * 0.42;

  const maxHighSpeedSteer = Math.abs(carOffset) > roadHW * 0.85 ? 1.0 : 1.0 - speedNorm * 0.38;
  const rawSteer = Math.max(
    -maxHighSpeedSteer,
    Math.min(
      maxHighSpeedSteer,
      kp * headingErr + ki * state.pidIntegral + kd * state.smoothedDeriv - kYawDamp * car.yawRate
    )
  );
  const steerSmoothRate = (11.5 - speedNorm * 2.5) * profile.reactionGain;
  state.smoothedSteer += (rawSteer - state.smoothedSteer) * (1 - Math.exp(-dt * steerSmoothRate));

  // ------------------------------------------------------------------
  // 5. INTELLIGENT SPEED CONTROL (safe cornering profile + grip + surface)
  // ------------------------------------------------------------------
  const surfFactor =
    car.surface === 'dirt' || car.surface === 'offroad'
      ? 0.68
      : car.surface === 'gravel'
        ? 0.84
        : car.surface === 'water'
          ? 0.72
          : car.surface === 'snow'
            ? 0.64
            : 1.0;

  const diffScale =
    context.difficulty === 'easy' ? 0.88 : context.difficulty === 'hard' ? 1.02 : 0.96;

  // Mild competitive awareness of player progress (kept subtle so races stay believable)
  let racecraftPace = 1.0;
  if (context.playerProgress !== undefined) {
    const gap = context.playerProgress - car.getProgressScore(trackLen);
    if (gap > 0.08) {
      racecraftPace += Math.min(0.06, gap * (context.difficulty === 'easy' ? 0.08 : 0.18));
    } else if (gap < -0.18) {
      racecraftPace -= Math.min(0.06, Math.abs(gap) * (context.difficulty === 'easy' ? 0.15 : 0.08));
    }
  }

  // Sample speed profile ahead too so car never arrives too hot at sharp turn-in
  const nearIdx = (idx + 2) % n;
  const midIdx = (idx + Math.max(3, Math.round(lookAheadSteps * 0.7))) % n;
  const profileSpeed = Math.min(
    nodeCurr.safeSpeedMs,
    nodes[nearIdx].safeSpeedMs,
    nodes[midIdx].safeSpeedMs
  );

  const gripScale = Math.sqrt(Math.max(0.38, weatherGrip * surfFactor));
  const skillBoost = 0.96 + Math.max(-0.12, Math.min(0.12, skillOffset * 0.05));
  // Smooth continuous speed cap from cached backward-pass profile (eliminates sudden lift-off snaps)
  const cornerCap = profileSpeed * gripScale * profile.cornerGripUse * diffScale * skillBoost * racecraftPace;
  const straightCap = 78 * profile.speedScale * gripScale * diffScale * skillBoost * racecraftPace;
  let targetSpeed = Math.min(cornerCap, straightCap);

  // If drifting off the asphalt onto shoulder/dirt/gravel, slow down smoothly to rejoin cleanly
  const offAsphalt =
    Math.abs(carOffset) > roadHW * 0.94 || car.surface === 'dirt';
  if (offAsphalt) {
    targetSpeed = Math.min(targetSpeed, 17.5);
  }

  const speedErr = targetSpeed - speed;
  let throttle = profile.maxThrottle * followThrottleCap;
  let brake = followBrake;

  if (speedErr < -1.0) {
    // Braking zone: progressive deceleration modulated lightly during hard cornering
    throttle = 0.0;
    const rawBrk = Math.min(0.95, ((-speedErr - 0.6) / 9.5) * profile.brakeConfidence);
    const turnBrkCap = Math.abs(state.smoothedSteer) > 0.45 ? 0.55 : 0.95;
    brake = Math.max(brake, Math.min(turnBrkCap, rawBrk));
  } else if (speedErr < 0.8) {
    // Feather throttle smoothly to hold apex speed without pushing wide
    throttle = Math.min(throttle, 0.18 + Math.max(0, (speedErr + 1.0) / 1.8) * 0.45);
  } else if (Math.abs(headingErr) > 0.24 || Math.abs(state.smoothedSteer) > 0.48) {
    // Friction-circle power modulation mid-corner to eliminate understeer into gravel/barriers
    throttle = Math.min(throttle, offAsphalt ? 0.22 : 0.34);
  } else if (Math.abs(headingErr) > 0.14 || Math.abs(state.smoothedSteer) > 0.3) {
    throttle = Math.min(throttle, 0.62);
  }

  // Expert & Champion use NOS sparingly on clean straightaways with low steering angle
  const useNos =
    profile.usesNos &&
    nodeCurr.maxAheadCurv < 0.0025 &&
    Math.abs(headingErr) < 0.09 &&
    Math.abs(state.smoothedSteer) < 0.12 &&
    brake < 0.05 &&
    speed > 26 &&
    speed < targetSpeed - 8 &&
    car.nos > 35;

  return writeControls(out, throttle, brake, state.smoothedSteer, false, useNos);
}

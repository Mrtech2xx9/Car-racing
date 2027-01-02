/**
 * Centralized delta-time AnimationManager for DRAVYRON RACING.
 * Coordinates vehicle animation states, smooth numeric channels, showroom car
 * enter/exit transitions, light animations, anti-double-tap locks, and rolling
 * frame-time diagnostics without frame-dependent drift or conflicting loops.
 */

export type VehicleAnimState =
  | 'idle'
  | 'starting'
  | 'stopped'
  | 'driving'
  | 'accelerating'
  | 'braking'
  | 'reversing'
  | 'turning'
  | 'drifting'
  | 'nitro'
  | 'colliding';

export type TurnSignalMode = 'off' | 'left' | 'right' | 'hazard';

export interface VehicleStateInput {
  speedKmh: number;
  throttle: number;
  braking: boolean;
  steerAngle: number;
  drifting: boolean;
  nosActive: boolean;
  barrierHitIntensity: number;
  gear: number; // -1 = reverse, 0 = neutral, 1..N = forward
  isRacing: boolean;
  engineOn?: boolean;
}

export interface LightAnimState {
  headlightIntensity: number; // 0..1
  brakeIntensity: number; // 0..1
  reverseIntensity: number; // 0..1
  leftIndicatorOn: boolean;
  rightIndicatorOn: boolean;
  dashboardGlow: number; // 0..1
  nitroGlow: number; // 0..1
}

export interface ShowroomCarTransition {
  active: boolean;
  phase: 'idle' | 'exiting' | 'entering';
  progress: number; // 0..1
  offsetX: number; // meters
  scale: number; // 0.9..1.0
  yawOffset: number; // radians
}

interface TweenChannel {
  value: number;
  target: number;
  speed: number; // exponential damping factor (1/sec)
}

const ALLOWED_TRANSITIONS: Record<VehicleAnimState, readonly VehicleAnimState[]> = {
  stopped: ['starting', 'idle', 'driving', 'accelerating', 'braking', 'turning', 'drifting', 'nitro', 'reversing', 'colliding'],
  starting: ['idle', 'stopped', 'driving', 'accelerating', 'braking', 'colliding'],
  idle: ['starting', 'stopped', 'accelerating', 'driving', 'braking', 'turning', 'drifting', 'nitro', 'reversing', 'colliding'],
  driving: ['idle', 'stopped', 'accelerating', 'braking', 'turning', 'drifting', 'nitro', 'reversing', 'colliding'],
  accelerating: ['driving', 'turning', 'drifting', 'nitro', 'braking', 'idle', 'stopped', 'colliding'],
  braking: ['stopped', 'idle', 'driving', 'accelerating', 'turning', 'drifting', 'reversing', 'colliding'],
  reversing: ['stopped', 'idle', 'braking', 'accelerating', 'driving', 'colliding'],
  turning: ['driving', 'accelerating', 'braking', 'drifting', 'nitro', 'idle', 'stopped', 'colliding'],
  drifting: ['driving', 'accelerating', 'braking', 'turning', 'nitro', 'idle', 'stopped', 'colliding'],
  nitro: ['driving', 'accelerating', 'braking', 'turning', 'drifting', 'colliding'],
  colliding: ['stopped', 'idle', 'driving', 'accelerating', 'braking', 'reversing'],
};

export function canTransitionVehicleState(from: VehicleAnimState, to: VehicleAnimState): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

function expDamp(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export class AnimationManager {
  private vehicleState: VehicleAnimState = 'stopped';
  private collisionHold = 0;
  private startHold = 0;
  private elapsed = 0;

  private turnSignalMode: TurnSignalMode = 'off';
  private lights: LightAnimState = {
    headlightIntensity: 0,
    brakeIntensity: 0,
    reverseIntensity: 0,
    leftIndicatorOn: false,
    rightIndicatorOn: false,
    dashboardGlow: 0.25,
    nitroGlow: 0,
  };

  private showroom: ShowroomCarTransition = {
    active: false,
    phase: 'idle',
    progress: 1,
    offsetX: 0,
    scale: 1,
    yawOffset: 0,
  };

  private channels = new Map<string, TweenChannel>();
  private activeLocks = new Map<string, number>();
  private frameTimes = new Float32Array(60);
  private frameCursor = 0;
  private frameCount = 0;

  private stateListeners = new Set<(state: VehicleAnimState) => void>();

  public getVehicleState(): VehicleAnimState {
    return this.vehicleState;
  }

  public onVehicleStateChange(listener: (state: VehicleAnimState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private setVehicleState(next: VehicleAnimState): void {
    if (next === this.vehicleState) return;
    if (!canTransitionVehicleState(this.vehicleState, next)) return;
    this.vehicleState = next;
    this.stateListeners.forEach((fn) => {
      try {
        fn(next);
      } catch {
        // isolate listener errors
      }
    });
  }

  public triggerEngineStart(): void {
    this.startHold = 0.65;
    this.setVehicleState('starting');
  }

  public triggerEngineStop(): void {
    this.startHold = 0;
    this.setVehicleState('stopped');
  }

  public setTurnSignal(mode: TurnSignalMode): void {
    this.turnSignalMode = mode;
  }

  public getTurnSignal(): TurnSignalMode {
    return this.turnSignalMode;
  }

  public getLights(): LightAnimState {
    return { ...this.lights };
  }

  /** Smooth delta-time numeric channel API (retargeting replaces prior target cleanly). */
  public setChannelTarget(key: string, target: number, speed = 8, initialValue?: number): void {
    const existing = this.channels.get(key);
    if (existing) {
      existing.target = target;
      existing.speed = speed;
    } else {
      this.channels.set(key, {
        value: initialValue ?? target,
        target,
        speed,
      });
    }
  }

  public getChannelValue(key: string, fallback = 0): number {
    return this.channels.get(key)?.value ?? fallback;
  }

  /** Smooth showroom vehicle switch animations (prevents abrupt pop-in/pop-out). */
  public beginShowroomExit(): void {
    this.showroom = {
      active: true,
      phase: 'exiting',
      progress: 0,
      offsetX: 0,
      scale: 1,
      yawOffset: 0,
    };
  }

  public beginShowroomEnter(): void {
    this.showroom = {
      active: true,
      phase: 'entering',
      progress: 0,
      offsetX: 2.4,
      scale: 0.94,
      yawOffset: -0.18,
    };
  }

  public getShowroomTransition(): ShowroomCarTransition {
    return { ...this.showroom };
  }

  /** Anti-double-tap action lock preventing duplicate purchases, upgrades, or modal opens with TTL failsafe. */
  public tryAcquireLock(key: string, maxLockMs = 15000): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.clearExpiredLocks(now);
    if (this.activeLocks.has(key)) return false;
    this.activeLocks.set(key, now + Math.max(250, maxLockMs));
    return true;
  }

  public releaseLock(key: string): void {
    this.activeLocks.delete(key);
  }

  public releaseLocksWithPrefix(prefix: string): void {
    for (const k of Array.from(this.activeLocks.keys())) {
      if (k.startsWith(prefix)) this.activeLocks.delete(k);
    }
  }

  public clearExpiredLocks(now = typeof performance !== 'undefined' ? performance.now() : Date.now()): void {
    for (const [k, exp] of this.activeLocks.entries()) {
      if (now >= exp) this.activeLocks.delete(k);
    }
  }

  public resetAllLocks(): void {
    this.activeLocks.clear();
  }

  public isLocked(key: string): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.clearExpiredLocks(now);
    return this.activeLocks.has(key);
  }

  public async runWithLock<T>(key: string, task: () => Promise<T> | T): Promise<{ ran: boolean; result?: T }> {
    if (!this.tryAcquireLock(key)) return { ran: false };
    try {
      const result = await task();
      return { ran: true, result };
    } finally {
      this.releaseLock(key);
    }
  }

  /** Records delta-time (seconds) for rolling FPS & frame-time diagnostics. */
  public recordFrame(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return;
    const ms = Math.min(250, dtSec * 1000);
    this.frameTimes[this.frameCursor] = ms;
    this.frameCursor = (this.frameCursor + 1) % this.frameTimes.length;
    if (this.frameCount < this.frameTimes.length) this.frameCount++;
  }

  public getPerformanceStats(): { fps: number; avgFrameMs: number; p95FrameMs: number } {
    if (this.frameCount === 0) return { fps: 0, avgFrameMs: 0, p95FrameMs: 0 };
    const samples: number[] = [];
    let sum = 0;
    for (let i = 0; i < this.frameCount; i++) {
      const v = this.frameTimes[i];
      samples.push(v);
      sum += v;
    }
    samples.sort((a, b) => a - b);
    const avg = sum / this.frameCount;
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
    return {
      fps: avg > 0 ? Math.round(1000 / avg) : 0,
      avgFrameMs: Math.round(avg * 10) / 10,
      p95FrameMs: Math.round(p95 * 10) / 10,
    };
  }

  /** Main delta-time update synced directly to actual vehicle physics and player inputs. */
  public update(
    dt: number,
    input: VehicleStateInput,
    headlightTarget = 0
  ): { state: VehicleAnimState; lights: LightAnimState; showroom: ShowroomCarTransition } {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.elapsed += safeDt;

    // 1. Update generic smoothed animation channels
    this.channels.forEach((ch) => {
      ch.value = expDamp(ch.value, ch.target, ch.speed, safeDt);
    });

    // 2. Update showroom enter/exit transition smoothly (ease-out cubic)
    if (this.showroom.active) {
      if (this.showroom.phase === 'entering') {
        this.showroom.progress = Math.min(1, this.showroom.progress + safeDt * 2.4);
        const inv = 1 - Math.pow(1 - this.showroom.progress, 3);
        this.showroom.offsetX = (1 - inv) * 2.4;
        this.showroom.scale = 0.94 + inv * 0.06;
        this.showroom.yawOffset = (1 - inv) * -0.18;
        if (this.showroom.progress >= 1) {
          this.showroom.active = false;
          this.showroom.phase = 'idle';
          this.showroom.offsetX = 0;
          this.showroom.scale = 1;
          this.showroom.yawOffset = 0;
        }
      } else if (this.showroom.phase === 'exiting') {
        this.showroom.progress = Math.min(1, this.showroom.progress + safeDt * 3.8);
        const ease = this.showroom.progress * this.showroom.progress;
        this.showroom.offsetX = -ease * 2.2;
        this.showroom.scale = 1 - ease * 0.06;
        this.showroom.yawOffset = ease * 0.14;
      }
    }

    // 3. Vehicle state machine synced to physics
    if (this.collisionHold > 0) this.collisionHold = Math.max(0, this.collisionHold - safeDt);
    if (this.startHold > 0) this.startHold = Math.max(0, this.startHold - safeDt);

    if (input.barrierHitIntensity > 0.28) {
      this.collisionHold = 0.38;
    }

    let nextState: VehicleAnimState = 'idle';
    if (this.collisionHold > 0) {
      nextState = 'colliding';
    } else if (this.startHold > 0 && input.speedKmh < 4) {
      nextState = 'starting';
    } else if (!input.isRacing && input.engineOn === false) {
      nextState = 'stopped';
    } else if (input.gear < 0 && input.speedKmh > 1.5) {
      nextState = 'reversing';
    } else if (input.nosActive && input.speedKmh > 5) {
      nextState = 'nitro';
    } else if (input.drifting && input.speedKmh > 14) {
      nextState = 'drifting';
    } else if (input.braking && input.speedKmh > 4) {
      nextState = 'braking';
    } else if (Math.abs(input.steerAngle) > 0.2 && input.speedKmh > 8) {
      nextState = 'turning';
    } else if (input.throttle > 0.2 && input.speedKmh > 1.5) {
      nextState = 'accelerating';
    } else if (input.speedKmh > 2.5) {
      nextState = 'driving';
    } else {
      nextState = input.isRacing ? 'idle' : 'stopped';
    }
    this.setVehicleState(nextState);

    // 4. Realistic synchronized light animation curves
    const blinkOn = Math.floor(this.elapsed * 2.2) % 2 === 0;
    const reverseTarget = input.gear < 0 ? 1 : 0;
    const brakeTarget = input.braking ? 1 : 0;
    const dashTarget = 0.25 + headlightTarget * 0.65 + (input.nosActive ? 0.1 : 0);
    const nitroTarget = input.nosActive ? 1 : 0;

    this.lights.headlightIntensity = expDamp(this.lights.headlightIntensity, headlightTarget, 7.5, safeDt);
    this.lights.brakeIntensity = expDamp(this.lights.brakeIntensity, brakeTarget, 16, safeDt);
    this.lights.reverseIntensity = expDamp(this.lights.reverseIntensity, reverseTarget, 12, safeDt);
    this.lights.dashboardGlow = expDamp(this.lights.dashboardGlow, Math.min(1, dashTarget), 6, safeDt);
    this.lights.nitroGlow = expDamp(this.lights.nitroGlow, nitroTarget, 10, safeDt);
    this.lights.leftIndicatorOn =
      blinkOn && (this.turnSignalMode === 'left' || this.turnSignalMode === 'hazard');
    this.lights.rightIndicatorOn =
      blinkOn && (this.turnSignalMode === 'right' || this.turnSignalMode === 'hazard');

    return {
      state: this.vehicleState,
      lights: this.getLights(),
      showroom: this.getShowroomTransition(),
    };
  }
}

export const animationManager = new AnimationManager();

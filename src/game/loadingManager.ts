/**
 * Genuine Loading, 7-Stage Race Launch & Anti-Freeze Navigation Manager.
 *
 * Tracks authentic task completion, completed/total asset counts, honest
 * indeterminate states, abortable async operations, retry recovery, and
 * TTL-protected action guards so UI controls never freeze or double-fire.
 */

export type LoadTaskStatus = 'pending' | 'loading' | 'completed' | 'error' | 'cancelled';

export interface LoadTask {
  id: string;
  label: string;
  weight: number;
  status: LoadTaskStatus;
  progress: number; // 0..1 within this task
  completedItems?: number;
  totalItems?: number;
  indeterminate?: boolean;
  error?: string;
}

export interface LoadingSnapshot {
  percent: number;
  completedWeight: number;
  totalWeight: number;
  completedItems: number;
  totalItems: number;
  indeterminate: boolean;
  activeLabel: string;
  activeTaskId: string | null;
  ready: boolean;
  hasError: boolean;
  errorMessage: string | null;
  errorStageId: string | null;
  cancelled: boolean;
  tasks: LoadTask[];
}

export type RaceLaunchStageId =
  | 'init'
  | 'profile'
  | 'vehicles'
  | 'track'
  | 'environment'
  | 'prepare'
  | 'ready';

export const RACE_LAUNCH_STAGES: Array<{
  id: RaceLaunchStageId;
  label: string;
  weight: number;
}> = [
  { id: 'init', label: '1. INITIALIZING GAME...', weight: 1 },
  { id: 'profile', label: '2. LOADING PLAYER PROFILE...', weight: 1 },
  { id: 'vehicles', label: '3. LOADING VEHICLES...', weight: 2 },
  { id: 'track', label: '4. LOADING RACING TRACK...', weight: 3 },
  { id: 'environment', label: '5. LOADING ENVIRONMENT...', weight: 3 },
  { id: 'prepare', label: '6. PREPARING RACE...', weight: 2 },
  { id: 'ready', label: '7. RACE READY!', weight: 1 },
];

export type ScreenKind =
  | 'startup'
  | 'drive'
  | 'cars'
  | 'dealership'
  | 'multiplayer'
  | 'career'
  | 'profile'
  | 'settings'
  | 'tracks'
  | 'modes'
  | 'daily'
  | 'admin'
  | 'collection'
  | 'weather'
  | 'prerace'
  | 'track-import'
  | 'race';

export interface NavigationGuardState {
  activeScreen: ScreenKind;
  transitioningTo: ScreenKind | null;
  launchingRace: boolean;
  launchSource: string | null;
  pendingActions: string[];
}

type Listener = (snapshot: LoadingSnapshot) => void;
type NavListener = (state: NavigationGuardState) => void;

export class LoadingManager {
  private tasks = new Map<string, LoadTask>();
  private listeners = new Set<Listener>();
  private readyDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private delayedReady = false;
  private cancelled = false;
  private inflight = new Map<string, Promise<unknown>>();
  private cachedKeys = new Set<string>();

  public registerTasks(defs: Array<{ id: string; label: string; weight?: number; indeterminate?: boolean }>): void {
    this.clearTimers();
    this.delayedReady = false;
    this.cancelled = false;
    this.tasks.clear();
    for (const def of defs) {
      this.tasks.set(def.id, {
        id: def.id,
        label: def.label,
        weight: Math.max(1, def.weight ?? 1),
        status: 'pending',
        progress: 0,
        indeterminate: def.indeterminate ?? false,
      });
    }
    this.emit();
  }

  public startTask(
    id: string,
    label?: string,
    options?: { completedItems?: number; totalItems?: number; indeterminate?: boolean }
  ): void {
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = 'loading';
    if (label) task.label = label;
    if (options?.completedItems !== undefined) task.completedItems = options.completedItems;
    if (options?.totalItems !== undefined) task.totalItems = options.totalItems;
    if (options?.indeterminate !== undefined) task.indeterminate = options.indeterminate;
    this.emit();
  }

  public updateTaskProgress(
    id: string,
    progress01: number,
    label?: string,
    counts?: { completedItems?: number; totalItems?: number; indeterminate?: boolean }
  ): void {
    const task = this.tasks.get(id);
    if (!task || task.status === 'completed' || task.status === 'cancelled') return;
    task.status = 'loading';
    const nextProgress = Number.isFinite(progress01) ? Math.max(0, Math.min(1, progress01)) : 0;
    task.progress = Math.max(task.progress, nextProgress);
    if (label) task.label = label;
    if (counts?.completedItems !== undefined) task.completedItems = counts.completedItems;
    if (counts?.totalItems !== undefined) task.totalItems = counts.totalItems;
    if (counts?.indeterminate !== undefined) task.indeterminate = counts.indeterminate;
    this.emit();
  }

  public completeTask(id: string, label?: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = 'completed';
    task.progress = 1;
    task.indeterminate = false;
    task.error = undefined;
    if (task.totalItems !== undefined) {
      task.completedItems = task.totalItems;
    }
    if (label) task.label = label;
    this.checkAllDone();
    this.emit();
  }

  public failTask(id: string, error: string): void {
    this.clearTimers();
    this.delayedReady = false;
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = 'error';
    task.indeterminate = false;
    task.error = error;
    this.emit();
  }

  public cancelAll(reason = 'Loading cancelled.'): void {
    this.clearTimers();
    this.delayedReady = false;
    this.cancelled = true;
    for (const t of this.tasks.values()) {
      if (t.status === 'pending' || t.status === 'loading') {
        t.status = 'cancelled';
        t.indeterminate = false;
        t.label = reason;
      }
    }
    this.emit();
  }

  public async runDeduped<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const p = loader()
      .then((val) => {
        this.cachedKeys.add(key);
        return val;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, p);
    return p;
  }

  public getCachedKeys(): string[] {
    return Array.from(this.cachedKeys);
  }

  public resetAll(): void {
    this.clearTimers();
    this.delayedReady = false;
    this.cancelled = false;
    this.tasks.clear();
    this.emit();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): LoadingSnapshot {
    const list = Array.from(this.tasks.values());
    let totalWeight = 0;
    let completedWeight = 0;
    let completedItems = 0;
    let totalItems = 0;
    let hasError = false;
    let errorMessage: string | null = null;
    let errorStageId: string | null = null;
    let activeTask: LoadTask | undefined;
    let allCompleted = list.length > 0;
    let anyIndeterminate = false;

    for (const t of list) {
      totalWeight += t.weight;
      if (t.status === 'completed') {
        completedWeight += t.weight;
      } else {
        allCompleted = false;
        if (t.status === 'loading') {
          completedWeight += t.weight * t.progress;
          if (t.indeterminate) anyIndeterminate = true;
          if (!activeTask) activeTask = t;
        }
      }
      if (t.totalItems !== undefined && t.totalItems > 0) {
        totalItems += t.totalItems;
        completedItems += Math.min(t.totalItems, t.completedItems ?? (t.status === 'completed' ? t.totalItems : 0));
      }
      if (t.status === 'error') {
        hasError = true;
        if (!errorMessage) {
          errorMessage = t.error || `${t.label} failed`;
          errorStageId = t.id;
        }
      }
    }

    if (!activeTask) {
      activeTask = list.find((t) => t.status === 'pending') ?? list[list.length - 1];
    }

    const percent =
      totalWeight > 0 ? Math.min(100, Math.round((completedWeight / totalWeight) * 100)) : 0;

    return {
      percent: allCompleted ? 100 : Math.min(99, percent),
      completedWeight,
      totalWeight,
      completedItems,
      totalItems,
      indeterminate: anyIndeterminate && !allCompleted && !hasError && !this.cancelled,
      activeLabel:
        errorMessage ??
        activeTask?.label ??
        (allCompleted ? 'All systems ready' : 'Preparing DRAVYRON RACING...'),
      activeTaskId: activeTask?.id ?? null,
      ready: allCompleted && !hasError && !this.cancelled && this.delayedReady,
      hasError,
      errorMessage,
      errorStageId,
      cancelled: this.cancelled,
      tasks: list.map((t) => ({ ...t })),
    };
  }

  private checkAllDone(): void {
    const list = Array.from(this.tasks.values());
    if (list.length === 0) return;
    const allCompleted = list.every((t) => t.status === 'completed');
    if (allCompleted && !this.delayedReady && !this.readyDelayTimer) {
      this.readyDelayTimer = setTimeout(() => {
        this.readyDelayTimer = null;
        this.delayedReady = true;
        this.emit();
      }, 120);
    }
  }

  private clearTimers(): void {
    if (this.readyDelayTimer) {
      clearTimeout(this.readyDelayTimer);
      this.readyDelayTimer = null;
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

/**
 * Coordinates screen navigation, single-flight race launching, cancellation,
 * and automatic TTL-safe button action guards so UI controls can never freeze.
 */
export class NavigationManager {
  private activeScreen: ScreenKind = 'startup';
  private transitioningTo: ScreenKind | null = null;
  private launchingRace = false;
  private launchSource: string | null = null;
  private actionLocks = new Map<string, number>();
  private activeAbortController: AbortController | null = null;
  private listeners = new Set<NavListener>();
  private navSequence = 0;

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private cleanupExpiredLocks(): void {
    const t = this.now();
    for (const [k, exp] of this.actionLocks.entries()) {
      if (t >= exp) {
        this.actionLocks.delete(k);
      }
    }
  }

  public getState(): NavigationGuardState {
    this.cleanupExpiredLocks();
    return {
      activeScreen: this.activeScreen,
      transitioningTo: this.transitioningTo,
      launchingRace: this.launchingRace,
      launchSource: this.launchSource,
      pendingActions: Array.from(this.actionLocks.keys()),
    };
  }

  public subscribe(listener: NavListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const state = this.getState();
    for (const fn of this.listeners) {
      fn(state);
    }
  }

  /**
   * Acquires a keyed action guard with automatic TTL failsafe (default 15s)
   * so an error or dropped promise can NEVER leave a button permanently dead.
   */
  public beginAction(key: string, maxMs = 15000): boolean {
    this.cleanupExpiredLocks();
    if (this.actionLocks.has(key)) return false;
    this.actionLocks.set(key, this.now() + Math.max(200, maxMs));
    this.emit();
    return true;
  }

  public finishAction(key: string): void {
    if (this.actionLocks.delete(key)) {
      this.emit();
    }
  }

  public isActionPending(key: string): boolean {
    this.cleanupExpiredLocks();
    return this.actionLocks.has(key);
  }

  /**
   * Safely switch between screens without overlapping or locking out future clicks.
   * Returns a sequence token for async follow-up work.
   */
  public navigateTo(target: ScreenKind): number {
    this.navSequence++;
    if (this.activeScreen === target) {
      this.transitioningTo = null;
      this.emit();
      return this.navSequence;
    }
    this.activeScreen = target;
    this.transitioningTo = null;
    this.emit();
    return this.navSequence;
  }

  public beginRaceLaunch(source: string): AbortController | null {
    this.cleanupExpiredLocks();
    if (this.launchingRace || this.actionLocks.has('race-launch')) {
      return null;
    }
    const ctrl = new AbortController();
    this.activeAbortController = ctrl;
    this.launchingRace = true;
    this.launchSource = source;
    this.actionLocks.set('race-launch', this.now() + 45000);
    this.emit();
    return ctrl;
  }

  public cancelRaceLaunch(): void {
    if (this.activeAbortController && !this.activeAbortController.signal.aborted) {
      this.activeAbortController.abort();
    }
    this.activeAbortController = null;
    this.launchingRace = false;
    this.launchSource = null;
    this.actionLocks.delete('race-launch');
    this.emit();
  }

  public finishRaceLaunch(): void {
    this.activeAbortController = null;
    this.launchingRace = false;
    this.launchSource = null;
    this.actionLocks.delete('race-launch');
    this.emit();
  }

  /** Emergency reset used on error recovery or manual exit to ensure zero stuck locks. */
  public resetAll(): void {
    this.cancelRaceLaunch();
    this.actionLocks.clear();
    this.transitioningTo = null;
    this.emit();
  }
}

export const loadingManager = new LoadingManager();
export const raceLoadingManager = new LoadingManager();
export const navigationManager = new NavigationManager();

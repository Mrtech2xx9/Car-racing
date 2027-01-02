/**
 * Smart task-based LoadingManager for DRAVYRON RACING.
 * Computes genuine weighted progress across measurable loading tasks (never fakes 100%),
 * deduplicates concurrent asset requests, supports retry after failures, and tracks
 * loaded asset cache entries with bounded LRU metadata.
 */

import pLimit from 'p-limit';

export type LoadingTaskStatus = 'pending' | 'loading' | 'done' | 'error';

export interface LoadingTaskState {
  id: string;
  label: string;
  weight: number;
  progress: number; // 0..1
  status: LoadingTaskStatus;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface LoadingSnapshot {
  percent: number; // 0..100 integer
  activeLabel: string;
  ready: boolean;
  hasErrors: boolean;
  errorMessage: string | null;
  tasks: LoadingTaskState[];
}

export class LoadingManager {
  private tasks = new Map<string, LoadingTaskState>();
  private inFlight = new Map<string, Promise<unknown>>();
  private cacheTimestamps = new Map<string, number>();
  private maxCacheEntries = 64;
  private queueLimit = pLimit(2);
  private listeners = new Set<(snap: LoadingSnapshot) => void>();

  public subscribe(listener: (snap: LoadingSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // isolate subscriber errors
      }
    });
  }

  public registerTasks(defs: Array<{ id: string; label: string; weight?: number }>): void {
    for (const def of defs) {
      if (!this.tasks.has(def.id)) {
        this.tasks.set(def.id, {
          id: def.id,
          label: def.label,
          weight: Math.max(0.1, def.weight ?? 1),
          progress: 0,
          status: 'pending',
          error: null,
          startedAt: null,
          finishedAt: null,
        });
      }
    }
    this.emit();
  }

  public startTask(id: string, label?: string): void {
    const task = this.tasks.get(id);
    if (!task) {
      this.tasks.set(id, {
        id,
        label: label ?? id,
        weight: 1,
        progress: 0.05,
        status: 'loading',
        error: null,
        startedAt: Date.now(),
        finishedAt: null,
      });
    } else {
      if (label) task.label = label;
      task.status = 'loading';
      task.progress = Math.max(task.progress, 0.05);
      task.error = null;
      task.startedAt = task.startedAt ?? Date.now();
    }
    this.emit();
  }

  public setTaskProgress(id: string, fraction01: number, label?: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    if (label) task.label = label;
    task.status = fraction01 >= 1 ? 'done' : 'loading';
    task.progress = Math.max(0, Math.min(1, fraction01));
    if (fraction01 >= 1) task.finishedAt = Date.now();
    this.emit();
  }

  public completeTask(id: string, label?: string): void {
    const task = this.tasks.get(id);
    if (!task) {
      this.tasks.set(id, {
        id,
        label: label ?? id,
        weight: 1,
        progress: 1,
        status: 'done',
        error: null,
        startedAt: Date.now(),
        finishedAt: Date.now(),
      });
    } else {
      if (label) task.label = label;
      task.progress = 1;
      task.status = 'done';
      task.error = null;
      task.finishedAt = Date.now();
    }
    this.emit();
  }

  public failTask(id: string, errorMessage: string): void {
    const task = this.tasks.get(id);
    if (!task) {
      this.tasks.set(id, {
        id,
        label: id,
        weight: 1,
        progress: 0,
        status: 'error',
        error: errorMessage,
        startedAt: Date.now(),
        finishedAt: Date.now(),
      });
    } else {
      task.status = 'error';
      task.error = errorMessage;
      task.finishedAt = Date.now();
    }
    this.emit();
  }

  public resetTask(id: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    task.status = 'pending';
    task.progress = 0;
    task.error = null;
    task.startedAt = null;
    task.finishedAt = null;
    this.emit();
  }

  public resetAll(): void {
    this.tasks.clear();
    this.emit();
  }

  /** Deduplicated queued loader: concurrent calls for the same key share one promise. */
  public async runDeduped<T>(
    key: string,
    loader: () => Promise<T>,
    options?: { queue?: boolean; taskId?: string; label?: string }
  ): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) return existing;

    if (options?.taskId) this.startTask(options.taskId, options.label);

    const exec = async (): Promise<T> => {
      try {
        const result = await loader();
        this.markCached(key);
        if (options?.taskId) this.completeTask(options.taskId);
        return result;
      } catch (err) {
        if (options?.taskId) {
          this.failTask(
            options.taskId,
            err instanceof Error ? err.message : `Failed to load ${options.label ?? key}`
          );
        }
        throw err;
      } finally {
        this.inFlight.delete(key);
      }
    };

    const promise = options?.queue ? this.queueLimit(exec) : exec();
    this.inFlight.set(key, promise);
    return promise;
  }

  public isInFlight(key: string): boolean {
    return this.inFlight.has(key);
  }

  public markCached(key: string): void {
    this.cacheTimestamps.set(key, Date.now());
    if (this.cacheTimestamps.size > this.maxCacheEntries) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      this.cacheTimestamps.forEach((ts, k) => {
        if (ts < oldestTime) {
          oldestTime = ts;
          oldestKey = k;
        }
      });
      if (oldestKey) this.cacheTimestamps.delete(oldestKey);
    }
  }

  public getCachedKeys(): string[] {
    return Array.from(this.cacheTimestamps.keys());
  }

  public getSnapshot(): LoadingSnapshot {
    const list = Array.from(this.tasks.values());
    if (list.length === 0) {
      return {
        percent: 0,
        activeLabel: 'Initializing...',
        ready: false,
        hasErrors: false,
        errorMessage: null,
        tasks: [],
      };
    }

    let totalWeight = 0;
    let doneWeight = 0;
    let activeTask: LoadingTaskState | null = null;
    let errorTask: LoadingTaskState | null = null;
    let allDone = true;

    for (const t of list) {
      totalWeight += t.weight;
      doneWeight += t.weight * t.progress;
      if (t.status !== 'done') allDone = false;
      if (!activeTask && t.status === 'loading') activeTask = t;
      if (!errorTask && t.status === 'error') errorTask = t;
    }

    const rawPct = totalWeight > 0 ? Math.floor((doneWeight / totalWeight) * 100) : 0;
    // Never report fake 100% while any task is still pending, loading, or failed
    const percent = allDone ? 100 : Math.min(99, rawPct);
    const activeLabel = errorTask
      ? errorTask.error || `Failed: ${errorTask.label}`
      : activeTask
        ? activeTask.label
        : allDone
          ? 'Ready to race'
          : list.find((t) => t.status === 'pending')?.label ?? 'Preparing...';

    return {
      percent,
      activeLabel,
      ready: allDone && !errorTask,
      hasErrors: Boolean(errorTask),
      errorMessage: errorTask?.error ?? null,
      tasks: list.map((t) => ({ ...t })),
    };
  }
}

export const loadingManager = new LoadingManager();

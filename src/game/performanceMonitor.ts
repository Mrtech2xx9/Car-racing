/**
 * Centralized real-time performance monitor & adaptive resolution controller.
 *
 * Strictly reports genuine runtime measurements:
 * - Zero fabricated FPS, memory, or GPU utilization numbers.
 * - `jsHeapUsedMb` / `jsHeapLimitMb` are `null` whenever the browser does not expose
 *   `performance.memory` (Firefox, Safari, Node, etc.).
 * - Uses a fixed-size Float32Array ring buffer to avoid GC allocations per frame.
 */

export interface AssetLoadTiming {
  label: string;
  durationMs: number;
  recordedAt: number;
  ok: boolean;
}

export interface PerformanceRenderError {
  message: string;
  recordedAt: number;
}

export interface PerformanceSnapshot {
  fps: number;
  avgFrameMs: number;
  minFrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
  sampleCount: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  visibleObjects: number;
  activePhysicsBodies: number;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  adaptiveDprScale: number;
  assetLoadTimings: AssetLoadTiming[];
  renderErrors: PerformanceRenderError[];
  bottlenecks: string[];
  carTemplatesCached: number;
  propTemplatesCached: number;
  pendingCacheDisposals: number;
  sessionUptimeSec: number;
}

interface ChromeMemoryInfo {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
  totalJSHeapSize: number;
}

export interface AdaptiveDprDecision {
  changed: boolean;
  scale: number;
  direction: 'none' | 'down' | 'up';
}

export interface AdaptiveDprOptions {
  enabled: boolean;
  targetFps: number;
  minScale?: number;
  maxScale?: number;
  stepDown?: number;
  stepUp?: number;
  isSoftwareGl?: boolean;
}

const FRAME_BUFFER_SIZE = 120;
const MAX_ASSET_TIMINGS = 20;
const MAX_RENDER_ERRORS = 12;

export class PerformanceMonitor {
  private readonly frameSamples = new Float32Array(FRAME_BUFFER_SIZE);
  private readonly sortedScratch = new Float32Array(FRAME_BUFFER_SIZE);
  private cursor = 0;
  private filled = 0;
  private totalFrames = 0;
  private readonly startedAt = Date.now();

  private drawCalls = 0;
  private triangles = 0;
  private geometries = 0;
  private textures = 0;
  private programs = 0;
  private visibleObjects = 0;
  private activePhysicsBodies = 0;
  private carTemplatesCached = 0;
  private propTemplatesCached = 0;
  private pendingCacheDisposals = 0;

  private readonly assetLoadTimings: AssetLoadTiming[] = [];
  private readonly renderErrors: PerformanceRenderError[] = [];

  // Adaptive DPR controller state
  private adaptiveScale = 1.0;
  private lowFpsAccumSec = 0;
  private highFpsAccumSec = 0;
  private lastAdjustAtSec = -10;
  private elapsedSec = 0;

  public recordFrameMs(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    const clamped = Math.min(2000, frameMs);
    this.frameSamples[this.cursor] = clamped;
    this.cursor = (this.cursor + 1) % FRAME_BUFFER_SIZE;
    if (this.filled < FRAME_BUFFER_SIZE) this.filled++;
    this.totalFrames++;
    this.elapsedSec += Math.min(0.25, clamped / 1000);
  }

  public recordRenderInfo(info: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    programs?: number;
    visibleObjects?: number;
    activePhysicsBodies?: number;
    carTemplatesCached?: number;
    propTemplatesCached?: number;
    pendingCacheDisposals?: number;
  }): void {
    this.drawCalls = Math.max(0, info.calls | 0);
    this.triangles = Math.max(0, info.triangles | 0);
    this.geometries = Math.max(0, info.geometries | 0);
    this.textures = Math.max(0, info.textures | 0);
    if (info.programs !== undefined) this.programs = Math.max(0, info.programs | 0);
    if (info.visibleObjects !== undefined) this.visibleObjects = Math.max(0, info.visibleObjects | 0);
    if (info.activePhysicsBodies !== undefined) {
      this.activePhysicsBodies = Math.max(0, info.activePhysicsBodies | 0);
    }
    if (info.carTemplatesCached !== undefined) {
      this.carTemplatesCached = Math.max(0, info.carTemplatesCached | 0);
    }
    if (info.propTemplatesCached !== undefined) {
      this.propTemplatesCached = Math.max(0, info.propTemplatesCached | 0);
    }
    if (info.pendingCacheDisposals !== undefined) {
      this.pendingCacheDisposals = Math.max(0, info.pendingCacheDisposals | 0);
    }
  }

  public recordAssetLoad(label: string, durationMs: number, ok = true): void {
    const cleanDuration = Math.max(0, Math.round(durationMs * 10) / 10);
    this.assetLoadTimings.unshift({
      label,
      durationMs: cleanDuration,
      recordedAt: Date.now(),
      ok,
    });
    if (this.assetLoadTimings.length > MAX_ASSET_TIMINGS) {
      this.assetLoadTimings.length = MAX_ASSET_TIMINGS;
    }
  }

  public recordRenderError(message: string): void {
    const text = (message || 'Unknown rendering error').slice(0, 180);
    this.renderErrors.unshift({
      message: text,
      recordedAt: Date.now(),
    });
    if (this.renderErrors.length > MAX_RENDER_ERRORS) {
      this.renderErrors.length = MAX_RENDER_ERRORS;
    }
  }

  public getAdaptiveScale(): number {
    return this.adaptiveScale;
  }

  public resetAdaptiveScale(): void {
    this.adaptiveScale = 1.0;
    this.lowFpsAccumSec = 0;
    this.highFpsAccumSec = 0;
    this.lastAdjustAtSec = this.elapsedSec;
  }

  /**
   * Gently adjusts resolution scale ONLY when Auto-Optimize is enabled and the device
   * exhibits sustained frame-rate deficit (< 78% of target). Never downgrades when
   * performance is comfortably hitting the target FPS, and scales back UP when recovered.
   */
  public evaluateAdaptiveDpr(dtSec: number, opts: AdaptiveDprOptions): AdaptiveDprDecision {
    const minScale = opts.minScale ?? 0.72;
    const maxScale = opts.maxScale ?? 1.0;
    const stepDown = opts.stepDown ?? 0.08;
    const stepUp = opts.stepUp ?? 0.05;

    if (!opts.enabled || opts.isSoftwareGl) {
      if (this.adaptiveScale !== 1.0) {
        this.adaptiveScale = 1.0;
        this.lowFpsAccumSec = 0;
        this.highFpsAccumSec = 0;
        return { changed: true, scale: 1.0, direction: 'up' };
      }
      return { changed: false, scale: 1.0, direction: 'none' };
    }

    if (this.filled < 24 || dtSec <= 0) {
      return { changed: false, scale: this.adaptiveScale, direction: 'none' };
    }

    const avgMs = this.computeAvgFrameMs();
    if (avgMs <= 0) return { changed: false, scale: this.adaptiveScale, direction: 'none' };

    const currentFps = 1000 / avgMs;
    const targetFps = Math.max(24, opts.targetFps || 60);
    const lowThreshold = targetFps * 0.78;
    const highThreshold = targetFps * 0.94;

    if (currentFps < lowThreshold) {
      this.lowFpsAccumSec += dtSec;
      this.highFpsAccumSec = 0;
    } else if (currentFps >= highThreshold && this.adaptiveScale < maxScale) {
      this.highFpsAccumSec += dtSec;
      this.lowFpsAccumSec = 0;
    } else {
      this.lowFpsAccumSec = Math.max(0, this.lowFpsAccumSec - dtSec * 0.5);
      this.highFpsAccumSec = Math.max(0, this.highFpsAccumSec - dtSec * 0.5);
    }

    const cooldownOk = this.elapsedSec - this.lastAdjustAtSec >= 1.8;
    if (cooldownOk && this.lowFpsAccumSec >= 1.6 && this.adaptiveScale > minScale) {
      const next = Math.max(minScale, Math.round((this.adaptiveScale - stepDown) * 100) / 100);
      if (next < this.adaptiveScale) {
        this.adaptiveScale = next;
        this.lowFpsAccumSec = 0;
        this.lastAdjustAtSec = this.elapsedSec;
        return { changed: true, scale: next, direction: 'down' };
      }
    }

    if (cooldownOk && this.highFpsAccumSec >= 3.0 && this.adaptiveScale < maxScale) {
      const next = Math.min(maxScale, Math.round((this.adaptiveScale + stepUp) * 100) / 100);
      if (next > this.adaptiveScale) {
        this.adaptiveScale = next;
        this.highFpsAccumSec = 0;
        this.lastAdjustAtSec = this.elapsedSec;
        return { changed: true, scale: next, direction: 'up' };
      }
    }

    return { changed: false, scale: this.adaptiveScale, direction: 'none' };
  }

  private computeAvgFrameMs(): number {
    if (this.filled === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.filled; i++) {
      sum += this.frameSamples[i];
    }
    return sum / this.filled;
  }

  private readJsHeap(): { usedMb: number | null; limitMb: number | null } {
    if (typeof performance === 'undefined') {
      return { usedMb: null, limitMb: null };
    }
    const mem = (performance as Performance & { memory?: ChromeMemoryInfo }).memory;
    if (!mem || typeof mem.usedJSHeapSize !== 'number') {
      return { usedMb: null, limitMb: null };
    }
    return {
      usedMb: Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10,
      limitMb: Math.round((mem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10,
    };
  }

  public getSnapshot(): PerformanceSnapshot {
    const n = this.filled;
    let avgMs = 0;
    let minMs = 0;
    let maxMs = 0;
    let p95Ms = 0;
    let fps = 0;

    if (n > 0) {
      let sum = 0;
      minMs = Infinity;
      maxMs = 0;
      for (let i = 0; i < n; i++) {
        const v = this.frameSamples[i];
        this.sortedScratch[i] = v;
        sum += v;
        if (v < minMs) minMs = v;
        if (v > maxMs) maxMs = v;
      }
      avgMs = sum / n;
      fps = avgMs > 0 ? Math.min(240, Math.round(1000 / avgMs)) : 0;

      // Sort only the active prefix slice in-place without allocating arrays
      const slice = this.sortedScratch.subarray(0, n);
      slice.sort();
      const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));
      p95Ms = slice[p95Idx];
    }

    const heap = this.readJsHeap();
    const bottlenecks: string[] = [];
    if (n >= 16) {
      if (p95Ms > 34) bottlenecks.push(`Frame spikes (p95 ${p95Ms.toFixed(1)} ms)`);
      if (this.drawCalls > 450) bottlenecks.push(`High draw calls (${this.drawCalls})`);
      if (this.triangles > 900_000) {
        bottlenecks.push(`High triangle count (${Math.round(this.triangles / 1000)}k)`);
      }
      if (this.textures > 180) bottlenecks.push(`High GPU textures (${this.textures})`);
      if (this.geometries > 350) bottlenecks.push(`High GPU geometries (${this.geometries})`);
      if (heap.usedMb !== null && heap.limitMb !== null && heap.usedMb / heap.limitMb > 0.82) {
        bottlenecks.push(`High JS heap (${heap.usedMb} / ${heap.limitMb} MB)`);
      }
    }

    return {
      fps,
      avgFrameMs: Math.round(avgMs * 10) / 10,
      minFrameMs: n > 0 ? Math.round(minMs * 10) / 10 : 0,
      p95FrameMs: Math.round(p95Ms * 10) / 10,
      maxFrameMs: Math.round(maxMs * 10) / 10,
      sampleCount: n,
      drawCalls: this.drawCalls,
      triangles: this.triangles,
      geometries: this.geometries,
      textures: this.textures,
      programs: this.programs,
      visibleObjects: this.visibleObjects,
      activePhysicsBodies: this.activePhysicsBodies,
      jsHeapUsedMb: heap.usedMb,
      jsHeapLimitMb: heap.limitMb,
      adaptiveDprScale: this.adaptiveScale,
      assetLoadTimings: [...this.assetLoadTimings],
      renderErrors: [...this.renderErrors],
      bottlenecks,
      carTemplatesCached: this.carTemplatesCached,
      propTemplatesCached: this.propTemplatesCached,
      pendingCacheDisposals: this.pendingCacheDisposals,
      sessionUptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
    };
  }

  public getTotalFrames(): number {
    return this.totalFrames;
  }

  public reset(): void {
    this.frameSamples.fill(0);
    this.cursor = 0;
    this.filled = 0;
    this.totalFrames = 0;
    this.assetLoadTimings.length = 0;
    this.renderErrors.length = 0;
    this.resetAdaptiveScale();
  }
}

export const performanceMonitor = new PerformanceMonitor();

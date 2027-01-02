import { describe, expect, it } from 'vitest';
import { PerformanceMonitor } from './performanceMonitor';
import { validateGraphicsSettingsPatch, GRAPHICS_TIER_SPECS } from './graphicsManager';
import { getPresetPatch } from './deviceBenchmark';
import { getCarTemplateCacheStats } from './carModel';
import { getWorldPropsCacheSize } from './worldProps';

describe('PerformanceMonitor', () => {
  it('computes accurate avg, min, p95, max, and FPS from frame samples and wraps ring buffer', () => {
    const mon = new PerformanceMonitor();
    for (let i = 0; i < 140; i++) {
      // First 20 samples are slow (50ms) and get evicted by ring buffer (size 120)
      mon.recordFrameMs(i < 20 ? 50 : 16.67);
    }
    const snap = mon.getSnapshot();
    expect(snap.sampleCount).toBe(120);
    expect(snap.avgFrameMs).toBeCloseTo(16.7, 1);
    expect(snap.minFrameMs).toBeCloseTo(16.7, 1);
    expect(snap.maxFrameMs).toBeCloseTo(16.7, 1);
    expect(snap.p95FrameMs).toBeCloseTo(16.7, 1);
    expect(snap.fps).toBe(60);
    expect(mon.getTotalFrames()).toBe(140);
  });

  it('detects real p95 frame spikes and GPU/draw-call bottlenecks without inventing metrics', () => {
    const mon = new PerformanceMonitor();
    for (let i = 0; i < 90; i++) mon.recordFrameMs(16);
    for (let i = 0; i < 10; i++) mon.recordFrameMs(45);
    mon.recordRenderInfo({
      calls: 620,
      triangles: 1_200_000,
      geometries: 400,
      textures: 220,
      programs: 18,
      visibleObjects: 34,
      activePhysicsBodies: 12,
    });
    const snap = mon.getSnapshot();
    expect(snap.p95FrameMs).toBe(45);
    expect(snap.bottlenecks.some((b) => b.includes('Frame spikes'))).toBe(true);
    expect(snap.bottlenecks.some((b) => b.includes('draw calls'))).toBe(true);
    expect(snap.bottlenecks.some((b) => b.includes('triangle count'))).toBe(true);
    expect(snap.bottlenecks.some((b) => b.includes('textures'))).toBe(true);
    expect(snap.bottlenecks.some((b) => b.includes('geometries'))).toBe(true);
    expect(snap.programs).toBe(18);
    expect(snap.visibleObjects).toBe(34);
    expect(snap.activePhysicsBodies).toBe(12);
    // In Node/non-Chromium environments without performance.memory, heap is honestly null or a finite number
    expect(snap.jsHeapUsedMb === null || typeof snap.jsHeapUsedMb === 'number').toBe(true);
  });

  it('never downgrades adaptive DPR when hitting target FPS and steps down/up cleanly when enabled', () => {
    const mon = new PerformanceMonitor();
    // Healthy 60 FPS frames
    for (let i = 0; i < 40; i++) mon.recordFrameMs(16.0);
    let decision = mon.evaluateAdaptiveDpr(2.5, { enabled: true, targetFps: 60 });
    expect(decision.changed).toBe(false);
    expect(decision.scale).toBe(1.0);

    // Simulate sustained 30 FPS deficit while targeting 60 FPS
    for (let i = 0; i < 120; i++) mon.recordFrameMs(33.3);
    decision = mon.evaluateAdaptiveDpr(2.0, { enabled: true, targetFps: 60, minScale: 0.72 });
    expect(decision.changed).toBe(true);
    expect(decision.direction).toBe('down');
    expect(decision.scale).toBeLessThan(1.0);
    const lowered = decision.scale;

    // Disabled mode restores scale to 1.0 immediately
    decision = mon.evaluateAdaptiveDpr(0.1, { enabled: false, targetFps: 60 });
    expect(decision.changed).toBe(true);
    expect(decision.scale).toBe(1.0);

    // Step down then recover back up
    mon.reset();
    for (let i = 0; i < 120; i++) mon.recordFrameMs(35);
    const down = mon.evaluateAdaptiveDpr(2.0, { enabled: true, targetFps: 60 });
    expect(down.direction).toBe('down');
    expect(down.scale).toBe(lowered);

    for (let i = 0; i < 120; i++) mon.recordFrameMs(15);
    const up = mon.evaluateAdaptiveDpr(3.5, { enabled: true, targetFps: 60 });
    expect(up.changed).toBe(true);
    expect(up.direction).toBe('up');
    expect(up.scale).toBeGreaterThan(down.scale);
  });

  it('caps recorded asset load timings and render errors', () => {
    const mon = new PerformanceMonitor();
    for (let i = 0; i < 30; i++) {
      mon.recordAssetLoad(`asset-${i}`, i * 10, i % 2 === 0);
    }
    for (let i = 0; i < 20; i++) {
      mon.recordRenderError(`err-${i}`);
    }
    const snap = mon.getSnapshot();
    expect(snap.assetLoadTimings.length).toBe(20);
    expect(snap.assetLoadTimings[0].label).toBe('asset-29');
    expect(snap.renderErrors.length).toBe(12);
    expect(snap.renderErrors[0].message).toBe('err-19');
  });

  it('validates extended graphics settings and preserves all quality tier presets & cache stats', () => {
    const valid = validateGraphicsSettingsPatch({
      autoOptimize: true,
      showPerfOverlay: false,
      quality: 'high',
    });
    expect(valid.autoOptimize).toBe(true);
    expect(valid.showPerfOverlay).toBe(false);
    expect(valid.quality).toBe('high');

    const invalid = validateGraphicsSettingsPatch({
      autoOptimize: 'yes',
      viewDistance: 99,
    });
    expect(invalid.autoOptimize).toBeUndefined();
    expect(invalid.viewDistance).toBeUndefined();

    for (const q of ['low', 'medium', 'high', 'ultra'] as const) {
      expect(GRAPHICS_TIER_SPECS[q].quality).toBe(q);
      expect(getPresetPatch(q, false).quality).toBe(q);
      expect(getPresetPatch(q, true).quality).toBe(q);
    }

    const carStats = getCarTemplateCacheStats();
    expect(carStats.maxEntries).toBeGreaterThan(0);
    expect(carStats.cached).toBeGreaterThanOrEqual(0);
    expect(getWorldPropsCacheSize()).toBeGreaterThanOrEqual(0);
  });
});

import { useEffect, useMemo, useState } from 'react';
import { Activity, Camera, Gamepad2, Monitor, Sliders, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { detectRecommendedGraphics, getPresetPatch } from '../game/deviceBenchmark';
import { performanceMonitor, type PerformanceSnapshot } from '../game/performanceMonitor';
import {
  AudioSettings,
  GraphicsQuality,
  GraphicsSettings,
  TrafficDensity,
} from '../game/types';

interface SettingsPanelProps {
  graphics: GraphicsSettings;
  audio: AudioSettings;
  autoGear: boolean;
  absEnabled?: boolean;
  tcsEnabled?: boolean;
  headlightMode?: 'auto' | 'on' | 'off';
  onChangeGraphics: (next: GraphicsSettings) => void;
  onChangeAudio: (next: AudioSettings) => void;
  onChangeAutoGear: (auto: boolean) => void;
  onChangeAbs?: (enabled: boolean) => void;
  onChangeTcs?: (enabled: boolean) => void;
  onChangeHeadlightMode?: (mode: 'auto' | 'on' | 'off') => void;
}

const QUALITY_PRESETS: Array<{ id: GraphicsQuality; label: string; hint: string }> = [
  { id: 'low', label: 'Low', hint: 'Max FPS' },
  { id: 'medium', label: 'Med', hint: 'Balanced' },
  { id: 'high', label: 'High', hint: 'Detailed' },
  { id: 'ultra', label: 'Ultra', hint: 'Photoreal' },
];

function ToggleRow({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-zinc-900/65 px-3 py-2 text-xs text-zinc-200 hover:border-amber-500/30"
    >
      <span>{label}</span>
      <span className={`font-mono-tech font-bold ${checked ? 'text-amber-400' : 'text-zinc-500'}`}>
        {checked ? 'ON' : 'OFF'}
      </span>
    </button>
  );
}

export function SettingsPanel({
  graphics,
  audio,
  autoGear,
  absEnabled = true,
  tcsEnabled = true,
  headlightMode = 'auto',
  onChangeGraphics,
  onChangeAudio,
  onChangeAutoGear,
  onChangeAbs,
  onChangeTcs,
  onChangeHeadlightMode,
}: SettingsPanelProps) {
  const recommendation = useMemo(() => detectRecommendedGraphics(), []);
  const [diagOpen, setDiagOpen] = useState(false);
  const [perfSnap, setPerfSnap] = useState<PerformanceSnapshot>(() => performanceMonitor.getSnapshot());

  useEffect(() => {
    if (!diagOpen) return;
    setPerfSnap(performanceMonitor.getSnapshot());
    const id = window.setInterval(() => {
      setPerfSnap(performanceMonitor.getSnapshot());
    }, 1000);
    return () => window.clearInterval(id);
  }, [diagOpen]);

  return (
    <div className="animate-screen-enter mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/15 px-4 py-3 sm:px-6 sm:py-4">
        <div>
          <h2 className="font-display text-lg font-bold tracking-wide text-amber-300 sm:text-2xl">
            Settings
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-400 sm:text-xs">
            Graphics, Camera, Mobile Multi-Touch, Audio & Gameplay — saved automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onChangeGraphics({
              ...graphics,
              ...getPresetPatch(recommendation.tier, recommendation.isMobile),
            })
          }
          className="flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>Auto-Recommend ({recommendation.label})</span>
        </button>
      </div>

      <div className="track-scroll grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:gap-5 sm:p-6 md:grid-cols-2 lg:grid-cols-4">
        {/* Graphics */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display text-base font-bold text-amber-300">
              <Monitor className="h-4 w-4" /> Graphics
            </div>
            <span className="font-mono-tech text-[10px] uppercase text-zinc-400">
              Rec: {recommendation.label}
            </span>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/55 px-2.5 py-1.5 text-[10px] leading-snug text-zinc-400">
            {recommendation.reason}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {QUALITY_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  onChangeGraphics({
                    ...graphics,
                    ...getPresetPatch(p.id, recommendation.isMobile),
                  })
                }
                title={p.hint}
                className={`rounded border py-1.5 text-[11px] font-semibold ${
                  graphics.quality === p.id
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-zinc-900 text-zinc-400 hover:border-white/25'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {([30, 60] as const).map((fps) => (
              <button
                key={fps}
                type="button"
                onClick={() => onChangeGraphics({ ...graphics, fpsTarget: fps })}
                className={`rounded border py-1.5 font-mono-tech text-[11px] font-semibold ${
                  graphics.fpsTarget === fps
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-zinc-900 text-zinc-400'
                }`}
              >
                {fps} FPS
              </button>
            ))}
          </div>
          <ToggleRow label="Shadows" checked={graphics.shadows} onToggle={() => onChangeGraphics({ ...graphics, shadows: !graphics.shadows })} />
          <ToggleRow label="Reflections" checked={graphics.reflections} onToggle={() => onChangeGraphics({ ...graphics, reflections: !graphics.reflections })} />
          <ToggleRow label="Volumetric Lighting" checked={graphics.volumetricLighting ?? true} onToggle={() => onChangeGraphics({ ...graphics, volumetricLighting: !(graphics.volumetricLighting ?? true) })} />
          <ToggleRow label="Ambient Occlusion" checked={graphics.ambientOcclusion ?? true} onToggle={() => onChangeGraphics({ ...graphics, ambientOcclusion: !(graphics.ambientOcclusion ?? true) })} />
          <ToggleRow label="HDR Bloom & Glow" checked={graphics.bloomEnabled ?? true} onToggle={() => onChangeGraphics({ ...graphics, bloomEnabled: !(graphics.bloomEnabled ?? true) })} />
          <ToggleRow label="Anti-Aliasing (FXAA)" checked={graphics.antiAliasing} onToggle={() => onChangeGraphics({ ...graphics, antiAliasing: !graphics.antiAliasing })} />
          <ToggleRow label="Motion Blur" checked={graphics.motionBlur} onToggle={() => onChangeGraphics({ ...graphics, motionBlur: !graphics.motionBlur })} />
          <ToggleRow
            label="Auto-Optimize Resolution"
            checked={Boolean(graphics.autoOptimize)}
            onToggle={() => onChangeGraphics({ ...graphics, autoOptimize: !graphics.autoOptimize })}
          />
          <ToggleRow
            label="Live FPS Overlay"
            checked={Boolean(graphics.showPerfOverlay)}
            onToggle={() => onChangeGraphics({ ...graphics, showPerfOverlay: !graphics.showPerfOverlay })}
          />
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Texture Quality</div>
            <div className="grid grid-cols-3 gap-1">
              {(['low', 'medium', 'high'] as const).map((tq) => (
                <button
                  key={tq}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, textureQuality: tq })}
                  className={`rounded border py-1 text-[10px] capitalize ${
                    graphics.textureQuality === tq
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {tq === 'medium' ? 'Med' : tq}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Shadow Quality</div>
            <div className="grid grid-cols-4 gap-1">
              {(['low', 'medium', 'high', 'ultra'] as const).map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, shadows: true, shadowQuality: sq })}
                  className={`rounded border py-1 text-[10px] capitalize ${
                    (graphics.shadowQuality ?? graphics.quality) === sq
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {sq === 'medium' ? 'Med' : sq}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Reflection Quality</div>
            <div className="grid grid-cols-3 gap-1">
              {(['low', 'medium', 'high'] as const).map((rq) => (
                <button
                  key={rq}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, reflections: true, reflectionQuality: rq })}
                  className={`rounded border py-1 text-[10px] capitalize ${
                    (graphics.reflectionQuality ?? 'high') === rq
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {rq === 'medium' ? 'Med' : rq}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Anisotropic Filtering</div>
            <div className="grid grid-cols-5 gap-1">
              {([1, 2, 4, 8, 16] as const).map((af) => (
                <button
                  key={af}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, anisotropyLevel: af })}
                  className={`rounded border py-1 font-mono-tech text-[10px] ${
                    (graphics.anisotropyLevel ?? 16) === af
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {af}x
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Environment Detail</div>
            <div className="grid grid-cols-3 gap-1">
              {(['low', 'medium', 'high'] as const).map((ed) => (
                <button
                  key={ed}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, environmentDetail: ed })}
                  className={`rounded border py-1 text-[10px] capitalize ${
                    (graphics.environmentDetail ?? 'high') === ed
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {ed === 'medium' ? 'Med' : ed}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>View Distance</span>
              <span className="font-mono-tech text-zinc-200">{Math.round((graphics.viewDistance ?? 1.15) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.4}
              step={0.05}
              value={graphics.viewDistance ?? 1.15}
              onChange={(e) => onChangeGraphics({ ...graphics, viewDistance: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Smoke & Particles</div>
            <div className="grid grid-cols-4 gap-1">
              {(['off', 'low', 'medium', 'high'] as const).map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, smokeQuality: sq })}
                  className={`rounded border py-1 text-[10px] capitalize ${
                    (graphics.smokeQuality ?? 'high') === sq
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {sq === 'medium' ? 'Med' : sq}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Camera & Controls */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 font-display text-base font-bold text-amber-300">
            <Camera className="h-4 w-4" /> Camera & Controls
          </div>
          <ToggleRow
            label="Mobile Touch Controls"
            checked={graphics.showMobileControls}
            onToggle={() => onChangeGraphics({ ...graphics, showMobileControls: !graphics.showMobileControls })}
          />
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>Chase Distance</span>
              <span className="font-mono-tech text-zinc-200">{graphics.chaseDistance.toFixed(1)}m</span>
            </div>
            <input type="range" min={4.8} max={12} step={0.2} value={graphics.chaseDistance} onChange={(e) => onChangeGraphics({ ...graphics, chaseDistance: Number(e.target.value) })} className="w-full accent-amber-400" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>Camera Sensitivity</span>
              <span className="font-mono-tech text-zinc-200">{graphics.cameraSensitivity.toFixed(1)}x</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.1} value={graphics.cameraSensitivity} onChange={(e) => onChangeGraphics({ ...graphics, cameraSensitivity: Number(e.target.value) })} className="w-full accent-amber-400" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>Field of View (FOV)</span>
              <span className="font-mono-tech text-zinc-200">{Math.round(graphics.fov ?? 58)}°</span>
            </div>
            <input type="range" min={52} max={82} step={1} value={graphics.fov ?? 58} onChange={(e) => onChangeGraphics({ ...graphics, fov: Number(e.target.value) })} className="w-full accent-amber-400" />
          </div>
          <ToggleRow
            label="Camera Shake"
            checked={graphics.cameraShake ?? false}
            onToggle={() => onChangeGraphics({ ...graphics, cameraShake: !(graphics.cameraShake ?? false) })}
          />
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>Steering Sensitivity</span>
              <span className="font-mono-tech text-zinc-200">{graphics.steeringSensitivity.toFixed(1)}x</span>
            </div>
            <input type="range" min={0.5} max={2} step={0.1} value={graphics.steeringSensitivity} onChange={(e) => onChangeGraphics({ ...graphics, steeringSensitivity: Number(e.target.value) })} className="w-full accent-amber-400" />
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Steering Mode</div>
            <div className="grid grid-cols-3 gap-1">
              {(['buttons', 'wheel', 'tilt'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, steeringMode: m })}
                  className={`rounded border py-1 text-[11px] capitalize ${
                    graphics.steeringMode === m ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Button Size</div>
            <div className="grid grid-cols-3 gap-1">
              {(['sm', 'md', 'lg'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, buttonSize: sz })}
                  className={`rounded border py-1 text-[11px] uppercase ${
                    graphics.buttonSize === sz ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Button Layout</div>
            <div className="grid grid-cols-3 gap-1">
              {(['compact', 'standard', 'wide'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, buttonPosition: pos })}
                  className={`rounded border py-1 text-[11px] capitalize ${
                    graphics.buttonPosition === pos ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
              <span>Button Opacity</span>
              <span className="font-mono-tech text-zinc-200">{Math.round((graphics.buttonOpacity ?? 0.92) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.35}
              max={1}
              step={0.05}
              value={graphics.buttonOpacity ?? 0.92}
              onChange={(e) => onChangeGraphics({ ...graphics, buttonOpacity: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </div>
        </section>

        {/* Audio */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 font-display text-base font-bold text-amber-300">
            {audio.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />} Audio
          </div>
          <ToggleRow label="Master Mute" checked={audio.muted} onToggle={() => onChangeAudio({ ...audio, muted: !audio.muted })} />
          {(
            [
              ['masterVolume', 'Master Volume'],
              ['engineVolume', 'Engine Volume'],
              ['musicVolume', 'Music Volume'],
              ['sfxVolume', 'Effects Volume'],
              ['ambienceVolume', 'Ambience Volume'],
            ] as Array<[keyof AudioSettings, string]>
          ).map(([key, label]) => (
            <div key={key}>
              <div className="mb-0.5 flex justify-between text-[11px] text-zinc-400">
                <span>{label}</span>
                <span className="font-mono-tech text-zinc-200">{Math.round((audio[key] as number) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audio[key] as number}
                onChange={(e) => onChangeAudio({ ...audio, [key]: Number(e.target.value) })}
                className="w-full accent-amber-400"
              />
            </div>
          ))}
        </section>

        {/* Gameplay */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 font-display text-base font-bold text-amber-300">
            <Sliders className="h-4 w-4" /> Gameplay
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Speed Unit</div>
            <div className="grid grid-cols-2 gap-1">
              {(['kmh', 'mph'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, speedUnit: u })}
                  className={`rounded border py-1.5 font-mono-tech text-[11px] font-bold uppercase ${
                    graphics.speedUnit === u ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {u === 'kmh' ? 'KM/H' : 'MPH'}
                </button>
              ))}
            </div>
          </div>
          <ToggleRow label="Automatic Gear" checked={autoGear} onToggle={() => onChangeAutoGear(!autoGear)} />
          {onChangeAbs && (
            <ToggleRow label="ABS Braking Assist" checked={absEnabled} onToggle={() => onChangeAbs(!absEnabled)} />
          )}
          {onChangeTcs && (
            <ToggleRow label="TCS Traction Control" checked={tcsEnabled} onToggle={() => onChangeTcs(!tcsEnabled)} />
          )}
          {onChangeHeadlightMode && (
            <div>
              <div className="mb-1 text-[11px] text-zinc-400">Headlights</div>
              <div className="grid grid-cols-3 gap-1">
                {(['auto', 'on', 'off'] as const).map((hm) => (
                  <button
                    key={hm}
                    type="button"
                    onClick={() => onChangeHeadlightMode(hm)}
                    className={`rounded border py-1 text-[11px] uppercase ${
                      headlightMode === hm ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {hm}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">Traffic Density</div>
            <div className="grid grid-cols-4 gap-1">
              {(['off', 'low', 'medium', 'high'] as TrafficDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, trafficDensity: d })}
                  className={`rounded border py-1 text-[11px] capitalize ${
                    graphics.trafficDensity === d ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[11px] text-zinc-400">AI Difficulty</div>
            <div className="grid grid-cols-3 gap-1">
              {(['easy', 'medium', 'hard'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeGraphics({ ...graphics, aiDifficulty: d })}
                  className={`rounded border py-1 text-[11px] capitalize ${
                    graphics.aiDifficulty === d ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/50 p-3 text-[10px] text-zinc-400">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
              <Gamepad2 className="h-3.5 w-3.5 text-amber-400" /> Quick Keys
            </div>
            <div className="mt-1 font-mono-tech leading-relaxed">
              WASD/Arrows · Space Drift · Shift NOS · H Horn · Q/E Gear · C Cam · L Lights · Esc Pause
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-zinc-900/55 p-3 text-[10px] text-zinc-400">
            <button
              type="button"
              onClick={() => setDiagOpen((v) => !v)}
              className="flex w-full items-center justify-between text-left font-semibold text-zinc-200"
            >
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-sky-400" /> Performance Diagnostics
              </span>
              <span className="font-mono-tech text-[10px] text-amber-300">
                {diagOpen ? 'HIDE' : 'SHOW'}
              </span>
            </button>
            {diagOpen && (
              <div className="mt-2 space-y-1.5 font-mono-tech text-[10px]">
                <div className="flex justify-between">
                  <span>FPS / Avg Frame</span>
                  <span className="text-zinc-100">
                    {perfSnap.sampleCount > 0 ? `${perfSnap.fps} / ${perfSnap.avgFrameMs} ms` : 'Waiting...'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>P95 / Max Frame</span>
                  <span className="text-zinc-100">
                    {perfSnap.sampleCount > 0 ? `${perfSnap.p95FrameMs} / ${perfSnap.maxFrameMs} ms` : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Draw Calls / Tris</span>
                  <span className="text-zinc-100">
                    {perfSnap.drawCalls} / {perfSnap.triangles.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>GPU Geo / Textures</span>
                  <span className="text-zinc-100">
                    {perfSnap.geometries} / {perfSnap.textures}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Physics Bodies</span>
                  <span className="text-zinc-100">{perfSnap.activePhysicsBodies}</span>
                </div>
                <div className="flex justify-between">
                  <span>Cached Cars / Props</span>
                  <span className="text-zinc-100">
                    {perfSnap.carTemplatesCached} / {perfSnap.propTemplatesCached}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Resolution Scale</span>
                  <span className="text-zinc-100">{Math.round(perfSnap.adaptiveDprScale * 100)}%</span>
                </div>
                <div className="flex justify-between">
                  <span>JS Heap</span>
                  <span className="text-zinc-100">
                    {perfSnap.jsHeapUsedMb !== null
                      ? `${perfSnap.jsHeapUsedMb}${perfSnap.jsHeapLimitMb ? ` / ${perfSnap.jsHeapLimitMb}` : ''} MB`
                      : 'Unavailable'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Render Errors</span>
                  <span className={perfSnap.renderErrors.length > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {perfSnap.renderErrors.length}
                  </span>
                </div>
                {perfSnap.bottlenecks.length > 0 && (
                  <div className="mt-1 rounded border border-amber-500/30 bg-amber-500/10 p-1.5 text-[9px] text-amber-200">
                    {perfSnap.bottlenecks.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

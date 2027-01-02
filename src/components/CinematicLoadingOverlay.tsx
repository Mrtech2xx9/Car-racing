import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CarFront,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShoppingCart,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { LoadingSnapshot, ScreenKind } from '../game/loadingManager';

export function PrecisionRacingWheel({
  spinning = true,
  reducedMotion = false,
  accent = 'gold',
  size = 64,
}: {
  spinning?: boolean;
  reducedMotion?: boolean;
  accent?: 'gold' | 'blue' | 'error';
  size?: number;
}) {
  const rimStroke =
    accent === 'error' ? '#f87171' : accent === 'blue' ? '#38bdf8' : '#fbbf24';
  const spokeStroke =
    accent === 'error' ? '#fca5a5' : accent === 'blue' ? '#93c5fd' : '#e4e4e7';

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        className={spinning && !reducedMotion ? 'animate-wheel-spin' : ''}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="dravyronRimGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={rimStroke} />
            <stop offset="50%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        {/* Outer performance tire */}
        <circle cx="50" cy="50" r="46" fill="#090c12" stroke="#1e293b" strokeWidth="5" />
        {/* Caliper / rim ring */}
        <circle
          cx="50"
          cy="50"
          r="35"
          fill="none"
          stroke="url(#dravyronRimGrad)"
          strokeWidth="3.5"
        />
        {/* 7 split forged spokes */}
        {[0, 51.4, 102.8, 154.2, 205.7, 257.1, 308.5].map((deg) => (
          <line
            key={deg}
            x1="50"
            y1="50"
            x2={50 + Math.cos((deg * Math.PI) / 180) * 33}
            y2={50 + Math.sin((deg * Math.PI) / 180) * 33}
            stroke={spokeStroke}
            strokeWidth="3"
            strokeLinecap="round"
          />
        ))}
        {/* Brake rotor vents */}
        <circle
          cx="50"
          cy="50"
          r="22"
          fill="none"
          stroke={rimStroke}
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeDasharray="4 4"
        />
        {/* Center lock hub */}
        <circle cx="50" cy="50" r="10" fill="#111827" stroke={rimStroke} strokeWidth="2.5" />
        <circle cx="50" cy="50" r="3.5" fill={rimStroke} />
      </svg>
    </div>
  );
}

interface CinematicLoadingOverlayProps {
  visible: boolean;
  snapshot: LoadingSnapshot;
  modeLabel?: string;
  trackName?: string;
  carName?: string;
  muted?: boolean;
  reducedMotion?: boolean;
  onToggleMute?: () => void;
  onRetry?: () => void;
  onCancel?: () => void;
}

export function CinematicLoadingOverlay({
  visible,
  snapshot,
  modeLabel,
  trackName,
  carName,
  muted = false,
  reducedMotion = false,
  onToggleMute,
  onRetry,
  onCancel,
}: CinematicLoadingOverlayProps) {
  const [rendered, setRendered] = useState(visible);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      setFadingOut(false);
      return;
    }
    if (!rendered) return;
    setFadingOut(true);
    const t = window.setTimeout(() => {
      setRendered(false);
      setFadingOut(false);
    }, reducedMotion ? 20 : 280);
    return () => window.clearTimeout(t);
  }, [visible, rendered, reducedMotion]);

  if (!rendered) return null;

  const pct = Math.max(0, Math.min(100, snapshot.percent));
  const isReady = snapshot.ready && !snapshot.hasError;
  const segments = 10;
  const filledSegments = snapshot.hasError
    ? Math.max(1, Math.round((pct / 100) * segments))
    : isReady
      ? segments
      : Math.min(segments, Math.max(1, Math.round((pct / 100) * segments)));

  const stageTasks = snapshot.tasks;
  const failedStageTask = snapshot.errorStageId
    ? stageTasks.find((t) => t.id === snapshot.errorStageId)
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Loading DRAVYRON RACING session"
      className={`safe-hud-insets fixed inset-0 z-[70] flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#06080d] via-[#0c1220] to-[#05070b] p-5 transition-all duration-300 ease-out sm:p-8 ${
        fadingOut
          ? 'pointer-events-none scale-[1.018] opacity-0'
          : 'animate-screen-enter opacity-100'
      }`}
    >
      {/* Subtle metallic ambient highlights (zero heavy backdrop-blur overhead) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.16)_0%,transparent_70%)]" />
        <div className="absolute -right-24 bottom-1/4 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(250,204,21,0.16)_0%,transparent_70%)]" />
        {!reducedMotion && !snapshot.hasError && (
          <>
            <div className="animate-streak-sweep absolute left-0 top-[34%] h-[2px] w-72 bg-gradient-to-r from-transparent via-sky-400/80 to-transparent" />
            <div
              className="animate-streak-sweep absolute left-0 top-[66%] h-[2px] w-80 bg-gradient-to-r from-transparent via-amber-400/80 to-transparent"
              style={{ animationDelay: '1.1s' }}
            />
          </>
        )}
      </div>

      {/* Header bar: Brand tag + Mute toggle + Cancel */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-zinc-400">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-6 w-6 shrink-0 rounded-md object-cover ring-1 ring-amber-400/55"
          />
          <span>DRAVYRON TELEMETRY LOADER</span>
        </div>

        <div className="flex items-center gap-2">
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="btn-feedback flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900/90 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-sky-400/50"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5 text-zinc-400" /> : <Volume2 className="h-3.5 w-3.5 text-sky-400" />}
              <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound'}</span>
            </button>
          )}
          {onCancel && !isReady && (
            <button
              type="button"
              onClick={onCancel}
              className="btn-feedback flex items-center gap-1.5 rounded-lg border border-white/20 bg-zinc-900/90 px-3 py-1.5 font-display text-xs font-bold tracking-wider text-zinc-200 hover:border-red-400/60 hover:text-white"
            >
              <X className="h-3.5 w-3.5 text-red-400" />
              CANCEL
            </button>
          )}
        </div>
      </div>

      {/* Center AAA Racing Showcase */}
      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center text-center">
        <div className="mb-4 flex items-center justify-center gap-4">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-16 w-16 shrink-0 rounded-2xl object-cover ring-1 ring-amber-400/60 shadow-[0_0_24px_rgba(250,204,21,0.3)] sm:h-20 sm:w-20"
          />
          <PrecisionRacingWheel
            spinning={!snapshot.hasError && !isReady}
            reducedMotion={reducedMotion}
            accent={snapshot.hasError ? 'error' : isReady ? 'blue' : 'gold'}
            size={56}
          />
          <div className="text-left">
            <div
              className={`font-display text-2xl font-black italic tracking-[0.08em] text-white sm:text-4xl ${
                !reducedMotion && !snapshot.hasError ? 'animate-logo-glow' : ''
              }`}
            >
              DRAVYRON <span className="text-amber-400">RACING</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.18em] text-sky-300/90">
              {modeLabel && <span>{modeLabel}</span>}
              {trackName && (
                <>
                  <span className="text-zinc-600">•</span>
                  <span className="text-zinc-200">{trackName}</span>
                </>
              )}
              {carName && (
                <>
                  <span className="text-zinc-600">•</span>
                  <span className="text-amber-300">{carName}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* 7-Stage Pipeline Checklist */}
        {stageTasks.length > 0 && (
          <div className="mb-5 grid w-full grid-cols-1 gap-1.5 rounded-2xl border border-white/12 bg-zinc-950/88 p-3.5 text-left shadow-2xl sm:grid-cols-2 sm:gap-2 sm:p-4">
            {stageTasks.map((t) => {
              const done = t.status === 'completed';
              const active = t.status === 'loading';
              const errored = t.status === 'error';
              return (
                <div
                  key={t.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    errored
                      ? 'border-red-500/60 bg-red-950/45 text-red-200'
                      : active
                        ? 'border-sky-400/60 bg-sky-950/35 text-white'
                        : done
                          ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-300'
                          : 'border-white/5 bg-zinc-900/50 text-zinc-500'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {errored ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                    ) : done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-700" />
                    )}
                    <span className="truncate font-display text-[10px] font-bold tracking-wide">
                      {t.label}
                    </span>
                  </div>
                  {t.totalItems !== undefined && t.totalItems > 0 && (
                    <span className="shrink-0 font-mono-tech text-[10px] text-zinc-300">
                      {Math.min(t.totalItems, t.completedItems ?? (done ? t.totalItems : 0))}/{t.totalItems}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Error Recovery Card */}
        {snapshot.hasError && (
          <div className="mb-4 w-full rounded-2xl border border-red-500/55 bg-red-950/55 p-4 text-left shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-black tracking-wide text-red-200">
                  LOADING FAILED
                  {failedStageTask ? ` · ${failedStageTask.label}` : ''}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-red-100/90">
                  {snapshot.errorMessage || 'An unexpected asset loading error occurred. Your account and vehicles are safe.'}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="btn-feedback flex items-center gap-1.5 rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-500 to-yellow-400 px-4 py-2 font-display text-xs font-black tracking-wider text-zinc-950 hover:brightness-110"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      RETRY LOAD
                    </button>
                  )}
                  {onCancel && (
                    <button
                      type="button"
                      onClick={onCancel}
                      className="btn-feedback rounded-lg border border-white/20 bg-zinc-900 px-4 py-2 font-display text-xs font-bold tracking-wider text-zinc-200 hover:text-white"
                    >
                      RETURN TO MENU
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Real Progress Bar + Segmented Gauge */}
      <div className="relative z-10 mx-auto w-full max-w-2xl">
        <div className="mb-2 flex items-center justify-between gap-2 font-mono-tech text-xs">
          <div className="flex min-w-0 items-center gap-2">
            {!snapshot.hasError && !isReady && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
            )}
            <span className={`truncate ${snapshot.hasError ? 'text-red-300' : isReady ? 'text-emerald-300 font-bold' : 'text-zinc-200'}`}>
              {snapshot.errorMessage || snapshot.activeLabel}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            {snapshot.totalItems > 0 && (
              <span className="text-[11px] text-sky-300">
                Assets {snapshot.completedItems}/{snapshot.totalItems}
              </span>
            )}
            <span className={`font-bold ${snapshot.hasError ? 'text-red-400' : isReady ? 'text-emerald-300' : 'text-amber-300'}`}>
              {snapshot.indeterminate ? 'SYNCING' : `${pct}%`}
            </span>
          </div>
        </div>

        {/* Continuous Precision Bar */}
        <div className="relative h-2.5 w-full overflow-hidden rounded-full border border-white/15 bg-zinc-950">
          {snapshot.indeterminate && !snapshot.hasError ? (
            <div className="animate-indeterminate-bar h-full w-1/2 rounded-full bg-gradient-to-r from-sky-500 via-amber-400 to-white" />
          ) : (
            <div
              className={`h-full transition-[width] duration-200 ease-out ${
                snapshot.hasError
                  ? 'bg-gradient-to-r from-red-700 to-red-500'
                  : isReady
                    ? 'bg-gradient-to-r from-emerald-500 via-sky-400 to-amber-300'
                    : 'bg-gradient-to-r from-amber-500 via-yellow-300 to-sky-400'
              }`}
              style={{ width: `${pct}%` }}
            />
          )}
        </div>

        {/* Segmented Racing Telemetry Strip */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex flex-1 items-center gap-1" aria-hidden="true">
            {Array.from({ length: segments }).map((_, i) => (
              <div
                key={i}
                className={`h-1 flex-1 rounded-sm transition-colors ${
                  snapshot.hasError
                    ? i < filledSegments
                      ? 'bg-red-500'
                      : 'bg-zinc-800'
                    : i < filledSegments
                      ? isReady
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                      : 'bg-zinc-800'
                }`}
              />
            ))}
          </div>
          <span className="font-mono-tech text-[10px] tracking-widest text-zinc-500">
            {isReady ? 'RACE READY' : snapshot.hasError ? 'HALTED' : 'LIVE ASSET STREAM'}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Lightweight, non-blocking screen-specific loading indicator banner for
 * GARAGE, DEALERSHIP, MULTIPLAYER, CAREER, PROFILE, and SETTINGS transitions.
 */
export function ScreenLoadingBadge({
  screen,
  wsConnected,
  mpLatencyMs,
  loadingCar,
  carLoadProgress,
}: {
  screen: ScreenKind;
  wsConnected: boolean;
  mpLatencyMs: number | null;
  loadingCar: boolean;
  carLoadProgress: number | null;
}) {
  if (screen === 'cars' || screen === 'dealership') {
    if (!loadingCar) return null;
    const isDealership = screen === 'dealership';
    return (
      <div className="pointer-events-none fixed left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2.5 overflow-hidden rounded-xl border border-amber-400/45 bg-zinc-950/94 px-3.5 py-2 shadow-2xl">
        <PrecisionRacingWheel spinning size={22} accent={isDealership ? 'blue' : 'gold'} />
        {isDealership ? (
          <ShoppingCart className="h-3.5 w-3.5 text-sky-400" />
        ) : (
          <CarFront className="h-3.5 w-3.5 text-amber-400" />
        )}
        <div className="flex flex-col">
          <div className="font-mono-tech text-[11px] text-zinc-100">
            {isDealership ? 'Showroom Preview Loading' : 'Loading Garage Vehicle'}
            {carLoadProgress !== null ? ` · ${Math.round(carLoadProgress)}%` : '...'}
          </div>
          <div className="mt-0.5 h-[3px] w-28 overflow-hidden rounded-full bg-zinc-800">
            <div className="animate-silhouette-shimmer h-full w-1/2 rounded-full bg-gradient-to-r from-amber-400 via-white to-sky-400" />
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'multiplayer') {
    return (
      <div className="pointer-events-none fixed bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/92 px-3 py-1.5 font-mono-tech text-[11px] shadow-xl">
        {wsConnected ? (
          <>
            <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            <span className="text-emerald-300">
              Online Server Connected{mpLatencyMs !== null ? ` · ${mpLatencyMs} ms` : ''}
            </span>
          </>
        ) : (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            <WifiOff className="h-3.5 w-3.5 text-amber-400" />
            <span className="text-amber-300">Connecting to Multiplayer Server...</span>
          </>
        )}
      </div>
    );
  }

  if (screen === 'career') {
    return (
      <div className="pointer-events-none animate-card-enter fixed left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-purple-400/35 bg-zinc-950/92 px-3 py-1.5 font-mono-tech text-[11px] text-purple-200 shadow-xl">
        <Award className="h-3.5 w-3.5 text-amber-400" />
        <span>100-Level Championship Ready</span>
      </div>
    );
  }

  if (screen === 'profile') {
    return (
      <div className="pointer-events-none animate-card-enter fixed left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-sky-400/30 bg-zinc-950/92 px-3 py-1.5 font-mono-tech text-[11px] text-sky-200 shadow-xl">
        <User className="h-3.5 w-3.5 text-sky-400" />
        <span>Driver Profile Synced</span>
      </div>
    );
  }

  if (screen === 'settings') {
    return (
      <div className="pointer-events-none animate-card-enter fixed left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/92 px-3 py-1.5 font-mono-tech text-[11px] text-zinc-200 shadow-xl">
        <span>Preferences Ready</span>
      </div>
    );
  }

  return null;
}

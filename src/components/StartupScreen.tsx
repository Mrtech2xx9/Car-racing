import { useEffect, useState } from 'react';
import { ChevronRight, FastForward, Loader2, Volume2, VolumeX } from 'lucide-react';
import { PrecisionRacingWheel } from './CinematicLoadingOverlay';

interface StartupScreenProps {
  progress: number;
  statusText: string;
  ready: boolean;
  errorMessage?: string | null;
  muted?: boolean;
  onToggleMute?: () => void;
  onRetry?: () => void;
  skipIntroPreference: boolean;
  onToggleSkipPreference: (val: boolean) => void;
  onPlayStartupAudio: () => void;
  onEnter: () => void;
}

type IntroPhase = 'black' | 'headlights' | 'reveal' | 'logo' | 'tagline' | 'ready';

export function StartupScreen({
  progress,
  statusText,
  ready,
  errorMessage,
  muted = false,
  onToggleMute,
  onRetry,
  skipIntroPreference,
  onToggleSkipPreference,
  onPlayStartupAudio,
  onEnter,
}: StartupScreenProps) {
  const [phase, setPhase] = useState<IntroPhase>('black');
  const [soundPrompted, setSoundPrompted] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setPhase('headlights'), 350);
    const t2 = window.setTimeout(() => setPhase('reveal'), 1050);
    const t3 = window.setTimeout(() => setPhase('logo'), 1800);
    const t4 = window.setTimeout(() => setPhase('tagline'), 2600);
    const t5 = window.setTimeout(() => setPhase('ready'), 3300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      window.clearTimeout(t5);
    };
  }, []);

  const handleTapStartAudio = () => {
    if (!soundPrompted && !muted) {
      setSoundPrompted(true);
      onPlayStartupAudio();
    }
  };

  const veilOpacity =
    phase === 'black'
      ? 'bg-black/98'
      : phase === 'headlights'
        ? 'bg-black/88'
        : phase === 'reveal'
          ? 'bg-gradient-to-b from-black/75 via-black/35 to-black/88'
          : 'bg-gradient-to-b from-black/72 via-black/28 to-black/90';

  const showHeadlights = phase !== 'black';
  const showLogo = phase === 'logo' || phase === 'tagline' || phase === 'ready';
  const showTagline = phase === 'tagline' || phase === 'ready';
  const pct = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      onClick={handleTapStartAudio}
      className={`safe-hud-insets fixed inset-0 z-50 flex flex-col justify-between px-6 py-5 transition-colors duration-1000 sm:px-10 sm:py-7 ${veilOpacity}`}
    >
      {/* Headlight reveal dual beams & racing light streaks */}
      <div
        className={`pointer-events-none fixed inset-0 overflow-hidden transition-opacity duration-700 ${
          showHeadlights ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div
          className={`absolute left-[18%] top-[52%] h-24 w-72 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,250,230,0.82)_0%,rgba(59,130,246,0.22)_45%,transparent_75%)] transition-all duration-1000 ${
            phase === 'headlights' ? 'scale-125 opacity-100' : 'scale-100 opacity-35'
          }`}
        />
        <div
          className={`absolute right-[18%] top-[52%] h-24 w-72 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,250,230,0.82)_0%,rgba(250,204,21,0.20)_45%,transparent_75%)] transition-all duration-1000 ${
            phase === 'headlights' ? 'scale-125 opacity-100' : 'scale-100 opacity-35'
          }`}
        />
        {/* Electric-blue & gold racing streaks */}
        {showLogo && (
          <>
            <div className="animate-streak-sweep absolute left-0 top-[44%] h-[2px] w-72 bg-gradient-to-r from-transparent via-sky-400/75 to-transparent" />
            <div
              className="animate-streak-sweep absolute left-0 top-[56%] h-[2px] w-80 bg-gradient-to-r from-transparent via-amber-400/75 to-transparent"
              style={{ animationDelay: '0.9s' }}
            />
          </>
        )}
        {/* Racing red horizontal horizon streak */}
        <div
          className={`absolute left-0 right-0 top-1/2 h-[2px] bg-gradient-to-r from-transparent via-red-600/70 to-transparent transition-opacity duration-1000 ${
            showLogo ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>

      {/* Top Controls: Audio cue + Mute + Skip Intro */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 font-mono-tech text-[10px] tracking-[0.22em] text-zinc-400 sm:text-xs">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-7 w-7 shrink-0 rounded-lg object-cover ring-1 ring-amber-400/60 shadow"
          />
          <PrecisionRacingWheel spinning={!ready && !errorMessage} size={22} accent={errorMessage ? 'error' : 'gold'} />
          <span className="text-red-500">DRAVYRON</span>
          <span className="text-zinc-600">|</span>
          <span>ENGINE v3</span>
        </div>

        <div className="flex items-center gap-2">
          {onToggleMute ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              className="btn-feedback flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-zinc-950/85 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-zinc-900"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5 text-zinc-400" /> : <Volume2 className="h-3.5 w-3.5" />}
              {muted ? 'Muted' : 'Audio'}
            </button>
          ) : (
            !soundPrompted && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTapStartAudio();
                }}
                className="btn-feedback flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-zinc-950/85 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-zinc-900"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Engine Audio
              </button>
            )
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!muted) onPlayStartupAudio();
              onEnter();
            }}
            className="btn-feedback flex items-center gap-1.5 rounded-lg border border-white/20 bg-zinc-950/85 px-3 py-1.5 font-display text-[11px] font-bold tracking-wider text-zinc-200 hover:border-red-500/60 hover:text-white"
          >
            <FastForward className="h-3.5 w-3.5 text-red-500" />
            SKIP INTRO
          </button>
        </div>
      </div>

      {/* Center Metallic Logo & Tagline */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div
          className={`flex flex-col items-center transition-all duration-700 ${
            showLogo ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-6 scale-95 opacity-0'
          }`}
        >
          <img
            src="/logo.png"
            alt="DRAVYRON RACING Logo"
            className="mb-2.5 h-20 w-20 rounded-2xl border border-amber-400/60 object-cover shadow-[0_0_32px_rgba(245,158,11,0.35)] sm:mb-3 sm:h-28 sm:w-28"
          />
          <div className="font-display text-4xl font-black italic tracking-[0.06em] text-zinc-100 sm:text-7xl">
            DRAVYRON
          </div>
          <div className="-mt-1 font-display text-2xl font-black italic tracking-[0.26em] text-red-500 sm:-mt-2 sm:text-5xl">
            RACING
          </div>
        </div>

        <div
          className={`mt-3 font-display text-[11px] font-semibold italic tracking-[0.38em] text-zinc-200 transition-all duration-700 sm:mt-4 sm:text-sm ${
            showTagline ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
          }`}
        >
          FEEL THE ROAD. OWN THE RACE.
        </div>
      </div>

      {/* Bottom Loading / Enter Action + Skip Intro Preference */}
      <div className="relative z-10 mx-auto w-full max-w-xl">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-mono-tech">
          <div className="flex min-w-0 items-center gap-2">
            {!ready && !errorMessage && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
            )}
            <span className={`truncate pr-3 ${errorMessage ? 'text-red-300' : 'text-zinc-300'}`}>
              {errorMessage || statusText}
            </span>
          </div>
          <span className={`shrink-0 ${errorMessage ? 'text-red-400' : 'text-amber-400'}`}>
            {pct}%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full border border-white/15 bg-zinc-950/90">
          <div
            className={`h-full transition-all duration-300 ${
              errorMessage
                ? 'bg-gradient-to-r from-red-700 to-red-500'
                : 'bg-gradient-to-r from-red-600 via-amber-400 to-sky-400'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label
            onClick={(e) => e.stopPropagation()}
            className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            <input
              type="checkbox"
              checked={skipIntroPreference}
              onChange={(e) => onToggleSkipPreference(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-400"
            />
            Skip intro on next launch
          </label>

          <div className="flex items-center gap-2">
            {errorMessage && onRetry && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetry();
                }}
                className="btn-feedback rounded-lg border border-red-400/60 bg-red-950/70 px-4 py-2 font-display text-xs font-bold tracking-wider text-red-200 hover:bg-red-900/70"
              >
                RETRY
              </button>
            )}
            {ready && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!muted) onPlayStartupAudio();
                  onEnter();
                }}
                className="btn-feedback flex items-center gap-2 rounded-lg border border-amber-300/80 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 px-7 py-2.5 font-display text-xs font-black tracking-[0.2em] text-zinc-950 shadow-[0_0_26px_rgba(250,204,21,0.4)] hover:border-white sm:px-9 sm:text-sm"
              >
                PLAY NOW
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';

interface StartupScreenProps {
  progress: number;
  statusText: string;
  ready: boolean;
  onEnter: () => void;
}

const LOADING_TIPS = [
  'Import your own GLB car models in the Admin Panel and customize them in the Garage.',
  'Toggle Headlights and Left/Right Indicator lights right from the driving HUD.',
  'Choose Low, Medium, High, Ultra, or Auto-Detect Graphics in Settings for peak FPS.',
  'Switch between Cockpit, Chase, Front, Side, and Rear cameras mid-race.',
  'Chain handbrake slides in Drift Challenge to build huge score multipliers.',
];

export function StartupScreen({ progress, statusText, ready, onEnter }: StartupScreenProps) {
  const [tipIdx, setTipIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTipIdx((v) => (v + 1) % LOADING_TIPS.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="safe-hud-insets fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-black/85 via-black/45 to-black/95 px-6 py-4 sm:px-10 sm:py-8">
      {/* Subtle animated headlight sweep beam */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-1/4 top-1/2 h-44 w-[150%] -translate-y-1/2 -rotate-6 bg-gradient-to-r from-transparent via-amber-400/12 to-transparent animate-pulse" />
      </div>

      {/* Top Version Bar */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-tech text-amber-300/80 sm:text-xs">
        <span>REAL DRIVE SIMULATOR</span>
        <span>v2.5 · BUILD 2027</span>
      </div>

      {/* Center Premium Logo */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl border border-amber-400/45 bg-black/75 shadow-[0_0_40px_rgba(212,175,55,0.28)] sm:mb-3 sm:h-14 sm:w-14">
          <Gauge className="h-6 w-6 text-amber-400 sm:h-8 sm:w-8" />
        </div>
        <h1 className="font-display text-4xl font-bold tracking-[0.14em] text-transparent bg-clip-text bg-gradient-to-b from-amber-200 via-amber-400 to-amber-600 drop-shadow-[0_6px_24px_rgba(0,0,0,0.9)] sm:text-7xl">
          REAL DRIVE
        </h1>
        <div className="mt-0.5 font-display text-xs tracking-[0.55em] text-zinc-200 sm:mt-1 sm:text-base">
          RACING
        </div>
      </div>

      {/* Bottom Loading Progress / Enter Trigger */}
      <div className="relative z-10 mx-auto w-full max-w-xl">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-mono-tech sm:mb-2 sm:text-xs">
          <span className="truncate pr-3 text-zinc-300">{statusText}</span>
          <span className="shrink-0 text-amber-300">{Math.round(progress)}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full border border-amber-500/25 bg-zinc-950/90">
          <div
            className="h-full bg-gradient-to-r from-amber-600 via-amber-400 to-yellow-200 transition-all duration-300"
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </div>
        <p className="mt-2 hidden text-center text-xs text-zinc-400 sm:block">{LOADING_TIPS[tipIdx]}</p>

        {ready && (
          <div className="mt-3 flex justify-center sm:mt-5">
            <button
              onClick={onEnter}
              className="rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 px-8 py-2.5 font-display text-xs font-bold tracking-[0.22em] text-zinc-950 shadow-[0_0_28px_rgba(212,175,55,0.4)] transition hover:brightness-110 active:scale-95 sm:px-10 sm:py-3 sm:text-sm sm:tracking-[0.25em]"
            >
              ENTER MAIN MENU
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import { Award, CarFront, RotateCcw, Trophy } from 'lucide-react';
import { RaceResultSummary } from '../game/types';
import { formatRaceTime } from './RacingHud';

interface RaceResultsModalProps {
  result: RaceResultSummary;
  speedUnit: 'kmh' | 'mph';
  onContinue: () => void;
  onRetry: () => void;
  onOpenGarage: () => void;
}

export function RaceResultsModal({
  result,
  speedUnit,
  onContinue,
  onRetry,
  onOpenGarage,
}: RaceResultsModalProps) {
  const maxSpd =
    speedUnit === 'mph' ? Math.round(result.maxSpeedKmh * 0.621371) : result.maxSpeedKmh;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-amber-400/40 bg-zinc-950 p-6 shadow-[0_0_60px_rgba(0,0,0,0.9)]">
        <div className="flex flex-col items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15">
            {result.won ? (
              <Trophy className="h-6 w-6 text-amber-400" />
            ) : (
              <Award className="h-6 w-6 text-zinc-300" />
            )}
          </div>
          <h3 className="font-display text-3xl font-bold tracking-wide text-amber-300">
            {result.won ? 'VICTORY' : 'RACE COMPLETE'}
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            {result.modeTitle} · {result.mapName}
          </p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Position</div>
            <div className="font-display text-2xl font-bold text-white">
              P{result.position}
              <span className="text-xs text-zinc-500">/{result.totalRacers}</span>
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Time</div>
            <div className="font-mono-tech text-sm font-bold text-white">
              {formatRaceTime(result.completionTimeMs)}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Best Lap</div>
            <div className="font-mono-tech text-sm font-bold text-white">
              {formatRaceTime(result.bestLapMs)}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Distance</div>
            <div className="font-mono-tech text-sm font-bold text-white">
              {(result.distanceM / 1000).toFixed(2)} km
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Max Speed</div>
            <div className="font-mono-tech text-sm font-bold text-white">
              {maxSpd} {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Drift Score</div>
            <div className="font-mono-tech text-sm font-bold text-amber-300">
              {result.driftScore.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-mono-tech">
          <span className="text-amber-300">
            Credits Earned: <strong>+{result.rewardCredits.toLocaleString()} CR</strong>
          </span>
          <span className="text-emerald-300">
            XP Earned: <strong>+{result.xpEarned} XP</strong>
          </span>
        </div>

        <div className="mt-5 flex gap-2.5">
          <button
            onClick={onRetry}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry
          </button>
          <button
            onClick={onOpenGarage}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-500/35 bg-zinc-900 py-2.5 text-xs font-semibold text-amber-300 hover:bg-zinc-800"
          >
            <CarFront className="h-3.5 w-3.5" />
            Garage
          </button>
          <button
            onClick={onContinue}
            className="flex-1 rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 py-2.5 text-xs font-bold text-zinc-950 hover:brightness-110"
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

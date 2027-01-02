import { Award, CarFront, ChevronRight, Home, RotateCcw, Star, Trophy } from 'lucide-react';
import { RaceResultSummary } from '../game/types';
import { formatRaceTime } from './RacingHud';
import { RewardedAdButton } from './AdSlot';

interface RaceResultsModalProps {
  result: RaceResultSummary;
  speedUnit: 'kmh' | 'mph';
  careerCompletedCount?: number;
  playerKey?: string;
  onRewardEarned?: (reward: { rewardType: 'coins' | 'diamonds'; rewardAmount: number }) => void;
  onContinue: () => void;
  onNextLevel?: () => void;
  onRetry: () => void;
  onOpenGarage: () => void;
}

export function RaceResultsModal({
  result,
  speedUnit,
  careerCompletedCount,
  playerKey,
  onRewardEarned,
  onContinue,
  onNextLevel,
  onRetry,
  onOpenGarage,
}: RaceResultsModalProps) {
  const maxSpd =
    speedUnit === 'mph' ? Math.round(result.maxSpeedKmh * 0.621371) : result.maxSpeedKmh;
  const stars = result.starsEarned ?? (result.won ? 3 : result.position <= 3 ? 2 : 1);
  const breakdownRows: Array<{ label: string; amount: number; color: string }> = [];
  if (typeof result.baseCoins === 'number' && result.baseCoins > 0) {
    breakdownRows.push({ label: 'Base Race Reward', amount: result.baseCoins, color: 'text-zinc-200' });
  }
  if (typeof result.positionBonus === 'number' && result.positionBonus > 0) {
    breakdownRows.push({ label: `Position Bonus (P${result.position})`, amount: result.positionBonus, color: 'text-amber-300' });
  }
  if (typeof result.cleanRaceBonus === 'number' && result.cleanRaceBonus > 0) {
    breakdownRows.push({ label: 'Clean Race Bonus', amount: result.cleanRaceBonus, color: 'text-emerald-300' });
  }
  if (typeof result.objectivesBonus === 'number' && result.objectivesBonus > 0) {
    breakdownRows.push({ label: 'All Objectives Bonus', amount: result.objectivesBonus, color: 'text-sky-300' });
  }
  if (typeof result.firstCompletionBonus === 'number' && result.firstCompletionBonus > 0) {
    breakdownRows.push({ label: 'First-Time Completion', amount: result.firstCompletionBonus, color: 'text-yellow-300' });
  }
  if (typeof result.championshipBonus === 'number' && result.championshipBonus > 0) {
    breakdownRows.push({ label: 'Championship Victory', amount: result.championshipBonus, color: 'text-amber-400' });
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-3 sm:p-4">
      <div className="animate-screen-enter track-scroll max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-amber-400/45 bg-zinc-950 p-5 shadow-[0_0_60px_rgba(0,0,0,0.92)] sm:p-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15">
            {result.won ? (
              <Trophy className="h-6 w-6 text-amber-400" />
            ) : (
              <Award className="h-6 w-6 text-zinc-300" />
            )}
          </div>
          <h3 className="font-display text-2xl font-bold tracking-wide text-amber-300 sm:text-3xl">
            {result.won ? 'VICTORY' : 'RACE COMPLETE'}
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            {result.modeTitle} · {result.mapName}
          </p>
          {result.careerLevel && (
            <div className="mt-2 flex items-center gap-1.5">
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= stars ? 'fill-amber-400 text-amber-300' : 'text-zinc-700'
                  }`}
                />
              ))}
              {typeof careerCompletedCount === 'number' && (
                <span className="ml-2 font-mono-tech text-[11px] text-zinc-400">
                  Career {careerCompletedCount}/100
                </span>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Position</div>
            <div className="font-display text-xl font-bold text-white">
              P{result.position}
              <span className="text-xs text-zinc-500">/{result.totalRacers}</span>
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Race Time</div>
            <div className="font-mono-tech text-xs font-bold text-white sm:text-sm">
              {formatRaceTime(result.completionTimeMs)}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Best Lap</div>
            <div className="font-mono-tech text-xs font-bold text-white sm:text-sm">
              {formatRaceTime(result.bestLapMs)}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Distance</div>
            <div className="font-mono-tech text-xs font-bold text-white">
              {(result.distanceM / 1000).toFixed(2)} km
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Max Speed</div>
            <div className="font-mono-tech text-xs font-bold text-white">
              {maxSpd} {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase text-zinc-400">Drive Rating</div>
            <div className={`font-mono-tech text-xs font-bold ${result.cleanRace ? 'text-emerald-300' : 'text-amber-300'}`}>
              {result.cleanRace ? 'CLEAN' : `${result.driftScore.toLocaleString()} DRIFT`}
            </div>
          </div>
        </div>

        {/* Detailed Reward Breakdown */}
        <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3.5 text-xs font-mono-tech">
          {breakdownRows.length > 0 && (
            <div className="mb-2.5 space-y-1 border-b border-white/10 pb-2.5">
              {breakdownRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between">
                  <span className="text-zinc-400">{row.label}</span>
                  <span className={row.color}>+{row.amount.toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-amber-300">
              Total: <strong>+{result.rewardCredits.toLocaleString()} Coins</strong>
            </span>
            {(result.rewardDiamonds ?? 0) > 0 && (
              <span className="text-sky-300">
                <strong>+{result.rewardDiamonds} Diamonds</strong>
              </span>
            )}
            <span className="text-emerald-300">
              XP: <strong>+{result.xpEarned}</strong>
            </span>
          </div>
        </div>

        {playerKey && onRewardEarned && (
          <RewardedAdButton
            playerKey={playerKey}
            onRewardEarned={onRewardEarned}
            className="mt-3"
          />
        )}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            onClick={onRetry}
            className="btn-feedback flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 py-2.5 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            RETRY
          </button>
          {result.hasNextLevel && onNextLevel && (
            <button
              type="button"
              onClick={onNextLevel}
              className="btn-feedback flex items-center justify-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 py-2.5 text-xs font-extrabold text-zinc-950 hover:brightness-110"
            >
              NEXT LEVEL
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGarage}
            className="btn-feedback flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/35 bg-zinc-900 py-2.5 text-xs font-bold text-amber-300 hover:bg-zinc-800"
          >
            <CarFront className="h-3.5 w-3.5" />
            GARAGE
          </button>
          <button
            type="button"
            onClick={onContinue}
            className={`btn-feedback flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 py-2.5 text-xs font-bold text-zinc-950 hover:brightness-110 ${
              result.hasNextLevel && onNextLevel ? '' : 'col-span-2 sm:col-span-2'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            MAIN MENU
          </button>
        </div>
      </div>
    </div>
  );
}

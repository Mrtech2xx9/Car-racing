import { CheckCircle2, Gift } from 'lucide-react';

interface DailyRewardsPanelProps {
  lastClaimDay: string | null;
  streak: number;
  credits: number;
  onClaim: (amount: number) => void;
}

const DAILY_REWARDS = [500, 750, 1000, 1500, 2000, 3000, 5000];

export function DailyRewardsPanel({
  lastClaimDay,
  streak,
  credits,
  onClaim,
}: DailyRewardsPanelProps) {
  const today = new Date().toISOString().slice(0, 10);
  const alreadyClaimed = lastClaimDay === today;
  const nextDayIdx = alreadyClaimed ? Math.max(0, (streak - 1) % 7) : streak % 7;

  return (
    <div className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-500/15 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
            Daily Login Rewards
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Claim credits once each day to upgrade your imported cars.
          </p>
        </div>
        <div className="font-mono-tech text-sm text-amber-300">
          {credits.toLocaleString()} CR · Streak {streak}d
        </div>
      </div>

      <div className="p-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {DAILY_REWARDS.map((amount, idx) => {
            const claimed = alreadyClaimed ? idx <= nextDayIdx : idx < nextDayIdx;
            const isToday = idx === nextDayIdx;
            return (
              <div
                key={idx}
                className={`flex flex-col items-center rounded-xl border p-4 text-center ${
                  isToday && !alreadyClaimed
                    ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                    : claimed
                      ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-300'
                      : 'border-white/10 bg-zinc-900/70 text-zinc-400'
                }`}
              >
                <span className="font-mono-tech text-[10px] uppercase">Day {idx + 1}</span>
                <div className="my-2">
                  {claimed ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-400" />
                  ) : (
                    <Gift className="h-6 w-6 text-amber-400" />
                  )}
                </div>
                <span className="font-mono-tech text-xs font-bold text-white">
                  {amount.toLocaleString()}
                </span>
                <span className="text-[10px]">CR</span>
              </div>
            );
          })}
        </div>

        <button
          disabled={alreadyClaimed}
          onClick={() => onClaim(DAILY_REWARDS[nextDayIdx])}
          className="mt-6 w-full rounded-lg border border-amber-400/60 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 py-3 font-display text-sm font-bold tracking-widest text-zinc-950 hover:brightness-110 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {alreadyClaimed
            ? 'ALREADY CLAIMED TODAY — COME BACK TOMORROW'
            : `CLAIM +${DAILY_REWARDS[nextDayIdx].toLocaleString()} CR`}
        </button>
      </div>
    </div>
  );
}

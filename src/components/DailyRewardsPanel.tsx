import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Gift, History } from 'lucide-react';
import {
  DAILY_REWARDS_7DAY,
  formatCountdown,
  getIstDateKey,
  getMsUntilNextIstReset,
} from '../game/economy';

interface DailyHistoryItem {
  dateKey: string;
  day: number;
  coins: number;
  claimedAt: number;
}

interface DailyRewardsPanelProps {
  lastClaimDay: string | null;
  streak: number;
  credits: number;
  history?: DailyHistoryItem[];
  claiming?: boolean;
  errorMsg?: string | null;
  onClaim: () => void;
}

export function DailyRewardsPanel({
  lastClaimDay,
  streak,
  credits,
  history = [],
  claiming = false,
  errorMsg = null,
  onClaim,
}: DailyRewardsPanelProps) {
  const [countdownMs, setCountdownMs] = useState(() => getMsUntilNextIstReset());

  useEffect(() => {
    const id = window.setInterval(() => setCountdownMs(getMsUntilNextIstReset()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayIst = getIstDateKey();
  const alreadyClaimed = lastClaimDay === todayIst;
  const activeDayIdx = alreadyClaimed
    ? Math.max(0, ((streak - 1) % 7 + 7) % 7)
    : streak % 7;
  const nextPreviewIdx = alreadyClaimed ? (activeDayIdx + 1) % 7 : activeDayIdx;

  return (
    <div className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-500/15 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
            Daily Login Rewards
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            7-day reward cycle · Resets daily at 00:00 IST (UTC+05:30).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono-tech text-xs">
          <span className="flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-sky-300">
            <Clock className="h-3.5 w-3.5" />
            Next reset: {formatCountdown(countdownMs)} IST
          </span>
          <span className="text-amber-300">
            {credits.toLocaleString()} Coins · Streak {streak}d
          </span>
        </div>
      </div>

      <div className="track-scroll flex-1 overflow-y-auto p-5 sm:p-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {DAILY_REWARDS_7DAY.map((amount, idx) => {
            const claimed = alreadyClaimed ? idx <= activeDayIdx : idx < activeDayIdx;
            const isToday = idx === activeDayIdx && !alreadyClaimed;
            return (
              <div
                key={idx}
                className={`flex flex-col items-center rounded-xl border p-3.5 text-center ${
                  isToday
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
                <span className="text-[10px]">COINS</span>
              </div>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        <button
          disabled={alreadyClaimed || claiming}
          onClick={onClaim}
          className="mt-5 w-full rounded-lg border border-amber-400/60 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 py-3 font-display text-sm font-bold tracking-widest text-zinc-950 hover:brightness-110 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {claiming
            ? 'VERIFYING WITH SERVER...'
            : alreadyClaimed
              ? `CLAIMED TODAY · NEXT: DAY ${nextPreviewIdx + 1} (+${DAILY_REWARDS_7DAY[nextPreviewIdx].toLocaleString()} COINS)`
              : `CLAIM DAY ${activeDayIdx + 1} (+${DAILY_REWARDS_7DAY[activeDayIdx].toLocaleString()} COINS)`}
        </button>

        <div className="mt-5 rounded-xl border border-white/10 bg-zinc-900/55 p-4">
          <div className="mb-2 flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
            <History className="h-3.5 w-3.5 text-amber-400" />
            Claim History
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-zinc-500">No claims recorded yet. Claim Day 1 above to begin your streak.</p>
          ) : (
            <div className="space-y-1.5 text-xs font-mono-tech">
              {history.slice(0, 7).map((h, i) => (
                <div key={`${h.dateKey}-${i}`} className="flex items-center justify-between border-b border-white/5 pb-1 last:border-0">
                  <span className="text-zinc-400">
                    {h.dateKey} · Day {h.day}
                  </span>
                  <span className="text-emerald-300">+{h.coins.toLocaleString()} Coins</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

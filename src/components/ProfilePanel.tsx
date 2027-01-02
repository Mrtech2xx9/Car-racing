import { Award, CarFront, Clock, Compass, Diamond, Flag, Gauge, Star, Trophy, Wallet } from 'lucide-react';
import { OPEN_WORLD_LANDMARKS } from '../game/economy';
import { PlayerProfile, xpForNextLevel } from '../game/playerProfile';
import { formatRaceTime } from './RacingHud';

interface ProfilePanelProps {
  profile: PlayerProfile;
  ownedCarCount: number;
  onRename: (name: string) => void;
}

export function ProfilePanel({ profile, ownedCarCount, onRename }: ProfilePanelProps) {
  const needed = xpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, needed)) * 100));
  const careerDone = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
  const totalStars = Object.values(profile.careerRecords ?? {}).reduce(
    (sum, rec) => sum + (rec.stars || 0),
    0
  );
  const landmarksFound = profile.discoveredLandmarkIds?.length ?? 0;

  const stats = [
    { label: 'Total Races', value: String(profile.totalRaces), icon: Flag },
    { label: 'Wins', value: String(profile.wins), icon: Trophy },
    { label: 'Clean Races', value: String(profile.cleanRacesCount ?? 0), icon: Award },
    { label: 'Career Progress', value: `${careerDone}/100`, icon: Star },
    { label: 'Career Stars', value: `${totalStars}/300`, icon: Star },
    { label: 'Distance Driven', value: `${profile.distanceDrivenKm.toFixed(1)} km`, icon: Gauge },
    { label: 'Garage Cars', value: String(ownedCarCount), icon: CarFront },
    { label: 'World Landmarks', value: `${landmarksFound}/${OPEN_WORLD_LANDMARKS.length}`, icon: Compass },
    { label: 'Best Race Time', value: formatRaceTime(profile.bestRaceTimeMs), icon: Clock },
  ];

  return (
    <div className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="border-b border-amber-500/15 px-6 py-4">
        <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
          Driver Profile & Wallet
        </h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Single shared economy wallet, Career stats, Open World discoveries, and transaction ledger.
        </p>
      </div>

      <div className="track-scroll flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/20 bg-zinc-900/70 p-4">
          <div className="min-w-0 flex-1">
            <label className="text-[11px] uppercase tracking-wider text-zinc-400">
              Driver Name
            </label>
            <input
              type="text"
              maxLength={24}
              value={profile.playerName}
              onChange={(e) => onRename(e.target.value)}
              className="mt-1 w-full max-w-xs rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 font-display text-lg font-bold text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-bold text-amber-400">
              LVL {profile.level}
            </div>
            <div className="font-mono-tech text-xs text-zinc-400">
              {profile.xp} / {needed} XP
            </div>
            <div className="mt-1.5 h-2 w-40 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-gradient-to-r from-amber-600 to-yellow-300"
                style={{ width: `${xpPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Shared Wallet Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-amber-200">
              <Wallet className="h-3.5 w-3.5" /> Coins
            </div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-amber-300">
              {profile.credits.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-sky-200">
              <Diamond className="h-3.5 w-3.5" /> Diamonds
            </div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-sky-300">
              {profile.diamonds.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5">
            <div className="text-[10px] uppercase text-zinc-400">Total Earned</div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-emerald-300">
              {(profile.totalCoinsEarned ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5">
            <div className="text-[10px] uppercase text-zinc-400">Total Spent</div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-red-300">
              {(profile.totalCoinsSpent ?? 0).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.label}
                className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5"
              >
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Icon className="h-3.5 w-3.5 text-amber-400" />
                  {s.label}
                </div>
                <div className="mt-1.5 font-display text-xl font-bold text-white">
                  {s.value}
                </div>
              </div>
            );
          })}
        </div>

        {/* Transaction History */}
        <div className="rounded-xl border border-white/10 bg-zinc-900/55 p-4">
          <div className="mb-2 font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
            Wallet Transaction History
          </div>
          {(!profile.walletTransactions || profile.walletTransactions.length === 0) ? (
            <p className="text-xs text-zinc-500">No wallet transactions recorded yet.</p>
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto font-mono-tech text-[11px]">
              {profile.walletTransactions.slice(0, 25).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between border-b border-white/5 pb-1 last:border-0"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-zinc-200">{tx.label}</span>
                    <span className="ml-2 text-[10px] uppercase text-zinc-500">
                      {tx.source} · {new Date(tx.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                  <span className={tx.amount >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                    {tx.amount >= 0 ? '+' : ''}
                    {tx.amount.toLocaleString()} {tx.currency === 'diamonds' ? 'D' : 'C'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

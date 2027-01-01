import { Award, CarFront, Clock, Flag, Gauge, Trophy } from 'lucide-react';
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

  const stats = [
    { label: 'Total Races', value: String(profile.totalRaces), icon: Flag },
    { label: 'Wins', value: String(profile.wins), icon: Trophy },
    { label: 'Losses', value: String(profile.losses), icon: Award },
    { label: 'Distance Driven', value: `${profile.distanceDrivenKm.toFixed(1)} km`, icon: Gauge },
    { label: 'Imported Cars', value: String(ownedCarCount), icon: CarFront },
    { label: 'Best Race Time', value: formatRaceTime(profile.bestRaceTimeMs), icon: Clock },
  ];

  return (
    <div className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="border-b border-amber-500/15 px-6 py-4">
        <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
          Driver Profile
        </h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Saved locally on this device — tracks your career stats, level, and vehicles.
        </p>
      </div>

      <div className="space-y-6 p-6">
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.label}
                className="rounded-xl border border-white/10 bg-zinc-900/65 p-4"
              >
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Icon className="h-3.5 w-3.5 text-amber-400" />
                  {s.label}
                </div>
                <div className="mt-2 font-display text-2xl font-bold text-white">
                  {s.value}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between rounded-lg border border-white/10 bg-zinc-900/50 px-4 py-3 text-xs font-mono-tech">
          <span className="text-zinc-400">
            Credits <strong className="text-amber-300">{profile.credits.toLocaleString()} CR</strong>
          </span>
          <span className="text-zinc-400">
            Best Drift <strong className="text-white">{profile.bestDriftScore.toLocaleString()} pts</strong>
          </span>
        </div>
      </div>
    </div>
  );
}

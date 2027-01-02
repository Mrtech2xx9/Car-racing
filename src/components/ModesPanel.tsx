import { CheckCircle2, Compass, Flag, Gauge, Loader2, Lock, ParkingCircle, Play, Trophy, Zap } from 'lucide-react';
import { getCareerBaseCoins } from '../game/careerData';
import { CAREER_CHAMPIONSHIP_100 } from '../game/tracks';
import { CareerEvent, GAME_MODES, GameMode } from '../game/types';

interface ModesPanelProps {
  activeMode: GameMode;
  credits: number;
  bestDriftScore: number;
  completedCareerIds: string[];
  onLaunchMode: (mode: GameMode) => void;
  onLaunchCareerEvent: (event: CareerEvent) => void;
  launchingPlay?: boolean;
}

const MODE_ICON: Record<GameMode, typeof Compass> = {
  free_drive: Compass,
  street_racing: Flag,
  highway_racing: Gauge,
  drift_challenge: Zap,
  time_trial: Trophy,
  parking_challenge: ParkingCircle,
  career: Trophy,
};

export function ModesPanel({
  activeMode,
  credits,
  bestDriftScore,
  completedCareerIds,
  onLaunchMode,
  onLaunchCareerEvent,
  launchingPlay = false,
}: ModesPanelProps) {
  const completedSet = new Set(completedCareerIds);
  const careerDone = completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
  const startIdx = Math.max(0, Math.min(CAREER_CHAMPIONSHIP_100.length - 10, careerDone - 2));
  const upcomingEvents = CAREER_CHAMPIONSHIP_100.slice(startIdx, startIdx + 10);

  return (
    <div className="mx-auto flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/92 shadow-2xl">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 px-6 py-4">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Game Modes & Career
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Circuit races, highway sprints, drift challenges, time trials, and the 100-level Career championship.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-tech">
          <span className="text-zinc-400">
            Best Drift <strong className="text-white">{bestDriftScore.toLocaleString()}</strong>
          </span>
          <span className="text-amber-300">
            Wallet <strong>{credits.toLocaleString()} Coins</strong>
          </span>
        </div>
      </div>

      <div className="track-scroll flex-1 space-y-6 overflow-y-auto px-6 py-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {GAME_MODES.map((m) => {
            const Icon = MODE_ICON[m.id];
            const selected = activeMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={launchingPlay}
                onClick={() => onLaunchMode(m.id)}
                className={`btn-feedback group flex flex-col justify-between rounded-lg border p-4 text-left transition-colors ${
                  selected
                    ? 'border-red-500 bg-zinc-900 text-white'
                    : 'border-white/10 bg-zinc-900/65 text-zinc-200 hover:border-white/25 hover:bg-zinc-900'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-display text-lg font-semibold text-white">
                      <Icon className="h-4 w-4 text-red-400" />
                      {m.title}
                    </div>
                    <span className="font-mono-tech text-[10px] uppercase tracking-wider text-zinc-400">
                      {m.usesOpenWorld ? 'Open World' : 'Circuit'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">{m.tagline}</p>
                </div>
                <div className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-red-400 group-hover:text-red-300">
                  {launchingPlay ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      LOADING...
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Launch {m.title}
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Career Ladder Preview (Single Source of Truth: CAREER_CHAMPIONSHIP_100) */}
        <div className="border-t border-white/10 pt-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-white">Career Ladder (Next Events)</h3>
            <span className="font-mono-tech text-xs text-zinc-400">
              {careerDone}/100 completed
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {upcomingEvents.map((ev) => {
              const lv = ev.level ?? 1;
              const done = completedSet.has(ev.id);
              const unlocked = lv === 1 || completedSet.has(`career-lv-${lv - 1}`);
              const baseCoins = getCareerBaseCoins(lv);
              return (
                <div
                  key={ev.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
                    done
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : unlocked
                        ? 'border-white/10 bg-zinc-900/60'
                        : 'border-white/5 bg-zinc-950/60 opacity-60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : unlocked ? (
                        <span className="font-mono-tech text-xs text-amber-300">
                          LV {lv}
                        </span>
                      ) : (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      )}
                      <span className="truncate">{ev.trackName || ev.title}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                      {ev.worldName} · {ev.weatherLabel}
                    </p>
                    <div className="mt-1 flex items-center gap-3 font-mono-tech text-[11px]">
                      <span className="text-zinc-300">{ev.laps}L · {ev.aiCount} AI</span>
                      <span className="text-amber-300">Base {baseCoins.toLocaleString()} Coins</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!unlocked || launchingPlay}
                    onClick={() => onLaunchCareerEvent(ev)}
                    className={`btn-feedback shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${
                      unlocked
                        ? 'bg-red-600 text-white hover:bg-red-500'
                        : 'cursor-not-allowed border border-white/10 bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {launchingPlay ? 'LOADING...' : done ? 'Replay' : unlocked ? 'Race' : 'Locked'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bell,
  Check,
  CloudRain,
  Diamond,
  Headphones,
  Loader2,
  Lock,
  Newspaper,
  Play,
  Star,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import { CAREER_WORLDS, getCareerBaseCoins } from '../game/careerData';
import { ACHIEVEMENTS_CATALOG } from '../game/economy';
import { PlayerProfile } from '../game/playerProfile';
import { CAREER_CHAMPIONSHIP_100 } from '../game/tracks';
import {
  CarModelSpec,
  CareerEvent,
  CareerLevelOverride,
  MultiplayerLeaderboardEntry,
  NewsItem,
  SupportTicket,
} from '../game/types';
import { InfoModalKind } from './MainMenu';
import { formatRaceTime } from './RacingHud';

interface DravyronModalsProps {
  modal: InfoModalKind;
  profile: PlayerProfile;
  allCars?: CarModelSpec[];
  newsItems?: NewsItem[];
  careerOverrides?: Record<string, CareerLevelOverride>;
  onClose: () => void;
  onLaunchCareerEvent: (ev: CareerEvent) => void;
  onClaimAchievement?: (id: string, coins: number, diamonds: number) => void;
  onClaimDaily: () => void;
  onMarkNotificationsRead: () => void;
  launchingPlay?: boolean;
}

export const NOTIFICATIONS_LIST = [
  { id: 'n-part2', title: 'Part 2 Live — 100 Unique Career Levels', body: 'All 10 Worlds (Levels 1–100) feature unique procedural road layouts, assigned weather/time profiles, special challenges every 5 levels, and World Championships every 10 levels.' },
  { id: 'n-ow', title: 'Open World & Discovery Rewards', body: 'Explore the connected Open World city, bridges, tunnel, village, and airfield. Discover hidden landmarks for one-time coin bonuses.' },
  { id: 'n-mp', title: 'Online Multiplayer & IST Daily Rewards', body: 'Race up to 8 real players in 8 modes with private rooms, ping indicator, server-validated rewards, and daily IST login rewards.' },
];

export function DravyronModals({
  modal,
  profile,
  allCars = [],
  newsItems = [],
  careerOverrides = {},
  onClose,
  onLaunchCareerEvent,
  onClaimAchievement,
  onClaimDaily,
  onMarkNotificationsRead,
  launchingPlay = false,
}: DravyronModalsProps) {
  const [tierIdx, setTierIdx] = useState(() => {
    const done = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
    return Math.min(9, Math.floor(done / 10));
  });
  const [serverBoard, setServerBoard] = useState<MultiplayerLeaderboardEntry[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportCategory, setSupportCategory] = useState<SupportTicket['category']>('bug');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportStatus, setSupportStatus] = useState<string | null>(null);
  const [supportBusy, setSupportBusy] = useState(false);

  useEffect(() => {
    if (modal !== 'leaderboard') return;
    let active = true;
    setLoadingBoard(true);
    fetch('/api/leaderboard')
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((data) => {
        if (active && Array.isArray(data?.entries)) {
          setServerBoard(data.entries as MultiplayerLeaderboardEntry[]);
        }
      })
      .catch(() => {
        if (active) setServerBoard([]);
      })
      .finally(() => {
        if (active) setLoadingBoard(false);
      });
    return () => {
      active = false;
    };
  }, [modal]);

  const tierEvents = useMemo(() => {
    return CAREER_CHAMPIONSHIP_100.slice(tierIdx * 10, tierIdx * 10 + 10);
  }, [tierIdx]);

  const activeWorld = CAREER_WORLDS[tierIdx] ?? CAREER_WORLDS[0];

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, onClose]);

  if (!modal) return null;

  const totalCareerDone = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
  const totalStars = Object.values(profile.careerRecords ?? {}).reduce(
    (sum, rec) => sum + (rec.stars || 0),
    0
  );

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/78 p-3 sm:p-5"
    >
      <div className="animate-screen-enter relative flex max-h-[calc(100dvh-2.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-400/35 bg-zinc-950/96 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2 font-display text-base font-black italic tracking-wider text-amber-300 sm:text-lg">
            {modal === 'career100' && <><Trophy className="h-5 w-5" /> CAREER MODE — 100 LEVELS</>}
            {modal === 'achievements' && <><Award className="h-5 w-5" /> ACHIEVEMENTS ({ACHIEVEMENTS_CATALOG.length})</>}
            {modal === 'leaderboard' && <><Trophy className="h-5 w-5" /> LEADERBOARD & RECORDS</>}
            {modal === 'news' && <><Newspaper className="h-5 w-5" /> NEWS & UPDATES</>}
            {modal === 'support' && <><Headphones className="h-5 w-5" /> SUPPORT & CONTROLS</>}
            {modal === 'notifications' && <><Bell className="h-5 w-5" /> NOTIFICATIONS</>}
            {modal === 'currency' && <><Wallet className="h-5 w-5 text-sky-400" /> SHARED WALLET & ECONOMY</>}
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="btn-feedback rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="track-scroll flex-1 overflow-y-auto p-4 sm:p-5">
          {modal === 'career100' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-900/70 px-4 py-2.5 text-xs">
                <div>
                  <span className="font-display font-bold text-white">{activeWorld.name}</span>
                  <span className="ml-2 text-zinc-400">{activeWorld.rangeLabel}</span>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{activeWorld.description}</div>
                </div>
                <div className="flex items-center gap-3 font-mono-tech text-[11px]">
                  <span className="text-emerald-300">{totalCareerDone}/100 Done</span>
                  <span className="flex items-center gap-1 text-amber-300">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {totalStars}/300
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {CAREER_WORLDS.map((world) => {
                  const active = tierIdx === world.index;
                  const unlockedFirst =
                    world.index === 0 ||
                    profile.completedCareerIds.includes(`career-lv-${world.index * 10}`);
                  return (
                    <button
                      key={world.index}
                      onClick={() => setTierIdx(world.index)}
                      className={`rounded-lg border px-2 py-1.5 text-left transition ${
                        active
                          ? 'border-amber-300 bg-amber-500 text-zinc-950'
                          : unlockedFirst
                            ? 'border-white/10 bg-zinc-900 text-zinc-200 hover:border-amber-400/50'
                            : 'border-white/5 bg-zinc-900/40 text-zinc-500'
                      }`}
                    >
                      <div className="truncate font-display text-[10px] font-bold">
                        W{world.index + 1}: {world.name.replace(' Racing', '').replace(' Challenge', '')}
                      </div>
                      <div className={`font-mono-tech text-[9px] ${active ? 'text-zinc-900' : 'text-zinc-400'}`}>
                        {world.rangeLabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {tierEvents.map((ev) => {
                  const lv = ev.level ?? 1;
                  const completed = profile.completedCareerIds.includes(ev.id);
                  const unlocked =
                    lv === 1 || profile.completedCareerIds.includes(`career-lv-${lv - 1}`);
                  const rec = profile.careerRecords?.[ev.id];
                  const baseCoins = getCareerBaseCoins(lv);
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        completed
                          ? 'border-emerald-500/40 bg-emerald-950/20'
                          : unlocked
                            ? 'border-white/10 bg-zinc-900/70'
                            : 'border-white/5 bg-zinc-950/70 opacity-65'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tech text-[10px] text-amber-300">
                            LV {lv}
                          </span>
                          <span className="truncate font-display text-xs font-bold text-white">
                            {careerOverrides[String(lv)]?.title || ev.trackName || ev.title}
                          </span>
                          {completed && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-zinc-400">
                          <span className="flex items-center gap-1">
                            <CloudRain className="h-3 w-3 text-sky-400" />
                            {ev.weatherLabel || 'Dynamic'}
                          </span>
                          {ev.isChampionship && (
                            <span className="font-bold text-amber-300">CHAMPIONSHIP</span>
                          )}
                          {ev.isSpecial && !ev.isChampionship && (
                            <span className="font-bold text-sky-300">SPECIAL</span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-tech text-[10px]">
                          <span className="text-amber-300">Base {baseCoins.toLocaleString()} Coins</span>
                          {(ev.rewardDiamonds ?? 0) > 0 && (
                            <span className="text-sky-300">+{ev.rewardDiamonds} Diamonds</span>
                          )}
                          {rec?.bestTimeMs && (
                            <span className="text-zinc-400">Best {formatRaceTime(rec.bestTimeMs)}</span>
                          )}
                        </div>
                        {rec && rec.stars > 0 && (
                          <div className="mt-1 flex items-center gap-0.5">
                            {[1, 2, 3].map((s) => (
                              <Star
                                key={s}
                                className={`h-3 w-3 ${
                                  s <= rec.stars ? 'fill-amber-400 text-amber-400' : 'text-zinc-700'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!unlocked || launchingPlay}
                        onClick={() => {
                          onClose();
                          onLaunchCareerEvent(ev);
                        }}
                        className={`btn-feedback flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 font-display text-[11px] font-bold transition ${
                          unlocked
                            ? 'bg-gradient-to-r from-red-600 to-amber-500 text-white hover:brightness-110'
                            : 'cursor-not-allowed border border-white/10 bg-zinc-900 text-zinc-500'
                        }`}
                      >
                        {launchingPlay && unlocked ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            LOADING...
                          </>
                        ) : unlocked ? (
                          <>
                            <Play className="h-3 w-3 fill-current" />
                            {completed ? 'REPLAY' : 'RACE'}
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" />
                            LOCKED
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {modal === 'achievements' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ACHIEVEMENTS_CATALOG.map((a) => {
                const eligible = a.check(profile, allCars);
                const claimed = profile.achievementsUnlocked.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      claimed
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : eligible
                          ? 'border-amber-400/60 bg-amber-500/12'
                          : 'border-white/10 bg-zinc-900/65'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-display text-xs font-bold text-white">{a.title}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">{a.desc}</div>
                      <div className="mt-1 font-mono-tech text-[10px] text-amber-300">
                        +{a.rewardCoins.toLocaleString()} Coins · +{a.rewardDiamonds} Diamonds
                      </div>
                    </div>
                    {claimed ? (
                      <span className="shrink-0 rounded-md bg-emerald-500/20 px-2.5 py-1 font-display text-[10px] font-bold text-emerald-300">
                        CLAIMED
                      </span>
                    ) : eligible && onClaimAchievement ? (
                      <button
                        onClick={() => onClaimAchievement(a.id, a.rewardCoins, a.rewardDiamonds)}
                        className="shrink-0 rounded-md bg-amber-500 px-2.5 py-1.5 font-display text-[10px] font-bold text-zinc-950 hover:bg-amber-400"
                      >
                        CLAIM
                      </button>
                    ) : (
                      <span className="shrink-0 rounded-md bg-zinc-800 px-2.5 py-1 font-display text-[10px] font-bold text-zinc-400">
                        LOCKED
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {modal === 'leaderboard' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-400/35 bg-zinc-900/80 p-4">
                <div className="font-display text-xs font-bold tracking-wider text-amber-300">
                  YOUR CAREER RECORD
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[10px] text-zinc-400">Races</div>
                    <div className="font-mono-tech text-lg font-bold text-white">{profile.totalRaces}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Wins</div>
                    <div className="font-mono-tech text-lg font-bold text-emerald-400">{profile.wins}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Win Rate</div>
                    <div className="font-mono-tech text-lg font-bold text-amber-300">
                      {profile.totalRaces > 0 ? Math.round((profile.wins / profile.totalRaces) * 100) : 0}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-400">Career</div>
                    <div className="font-mono-tech text-lg font-bold text-sky-300">
                      {totalCareerDone}/100
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
                <div className="mb-2 font-display text-xs font-bold tracking-wider text-sky-300">
                  LIVE ONLINE MULTIPLAYER LEADERBOARD
                </div>
                {loadingBoard ? (
                  <p className="text-xs text-zinc-400">Loading real player results...</p>
                ) : serverBoard.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    No completed online multiplayer races recorded yet. Finish a live multiplayer race to appear here.
                  </p>
                ) : (
                  <div className="space-y-1.5 font-mono-tech text-xs">
                    {serverBoard.map((entry, idx) => (
                      <div
                        key={entry.playerKey}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-zinc-950/70 px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-5 text-amber-300">#{idx + 1}</span>
                          <span className="truncate font-semibold text-white">{entry.name}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 text-[11px]">
                          <span className="text-emerald-300">{entry.wins}W / {entry.races}R</span>
                          <span className="text-zinc-400">{formatRaceTime(entry.bestTimeMs)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {modal === 'news' && (
            <div className="space-y-3">
              {newsItems.length === 0 ? (
                NOTIFICATIONS_LIST.map((item) => (
                  <div key={item.id} className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                    <div className="font-display text-sm font-bold text-amber-300">{item.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{item.body}</p>
                  </div>
                ))
              ) : (
                newsItems.map((item) => (
                  <div key={item.id} className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-display text-sm font-bold text-amber-300">{item.title}</div>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono-tech text-[9px] uppercase text-zinc-300">
                        {item.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{item.body}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {modal === 'support' && (
            <div className="space-y-3 text-xs text-zinc-300">
              <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                <div className="font-display text-sm font-bold text-white">Desktop Controls</div>
                <p className="mt-1 text-zinc-400">
                  W / Up: Accelerate · S / Down: Brake/Reverse · A/D or Left/Right: Smooth Steering · Space: Handbrake · Shift / N: Nitro · H: Horn · Q/E: Gear · C: Switch Camera · Esc: Pause.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                <div className="font-display text-sm font-bold text-white">Mobile Controls</div>
                <p className="mt-1 text-zinc-400">
                  Choose between Left/Right Buttons, Steering Wheel, or Tilt Steering in Settings. Customize button size, layout, and opacity.
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!supportSubject.trim() || !supportMessage.trim()) {
                    setSupportStatus('Please fill in both subject and message.');
                    return;
                  }
                  setSupportBusy(true);
                  setSupportStatus(null);
                  try {
                    const resp = await fetch('/api/support/ticket', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        playerKey: profile.playerKey,
                        playerName: profile.playerName,
                        subject: supportSubject.trim(),
                        category: supportCategory,
                        message: supportMessage.trim(),
                      }),
                    });
                    if (!resp.ok) {
                      const err = await resp.json().catch(() => null);
                      setSupportStatus(err?.error || 'Could not submit request.');
                    } else {
                      setSupportSubject('');
                      setSupportMessage('');
                      setSupportStatus('Support request sent to the admin team.');
                    }
                  } catch {
                    setSupportStatus('Network error. Please try again.');
                  } finally {
                    setSupportBusy(false);
                  }
                }}
                className="space-y-2.5 rounded-xl border border-amber-400/25 bg-zinc-900/80 p-4"
              >
                <div className="font-display text-sm font-bold text-amber-300">Send Support Request</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder="Issue summary"
                    maxLength={120}
                    className="rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white sm:col-span-2"
                  />
                  <select
                    value={supportCategory}
                    onChange={(e) => setSupportCategory(e.target.value as SupportTicket['category'])}
                    className="rounded-lg border border-white/12 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="bug">Bug Report</option>
                    <option value="account">Account</option>
                    <option value="economy">Coins / Rewards</option>
                    <option value="multiplayer">Multiplayer</option>
                    <option value="suggestion">Suggestion</option>
                  </select>
                </div>
                <textarea
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  rows={3}
                  maxLength={1200}
                  placeholder="Describe the issue..."
                  className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={supportBusy}
                    className="rounded-lg bg-amber-500 px-4 py-1.5 font-display text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    {supportBusy ? 'SENDING...' : 'SUBMIT TICKET'}
                  </button>
                  {supportStatus && <span className="text-[11px] text-emerald-300">{supportStatus}</span>}
                </div>
              </form>
            </div>
          )}

          {modal === 'notifications' && (
            <div className="space-y-3">
              {NOTIFICATIONS_LIST.map((item) => (
                <div key={item.id} className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                  <div className="font-display text-xs font-bold text-white">{item.title}</div>
                  <p className="mt-1 text-xs text-zinc-400">{item.body}</p>
                </div>
              ))}
              <button
                onClick={() => {
                  onMarkNotificationsRead();
                  onClose();
                }}
                className="w-full rounded-lg bg-amber-500 py-2 font-display text-xs font-bold text-zinc-950 hover:bg-amber-400"
              >
                MARK ALL AS READ
              </button>
            </div>
          )}

          {modal === 'currency' && (
            <div className="space-y-4 text-xs text-zinc-300">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-amber-400/35 bg-zinc-900/80 p-3">
                  <div className="text-[10px] uppercase text-zinc-400">Coins</div>
                  <div className="mt-1 font-mono-tech text-lg font-bold text-amber-300">
                    {profile.credits.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-400/35 bg-zinc-900/80 p-3">
                  <div className="text-[10px] uppercase text-zinc-400">Diamonds</div>
                  <div className="mt-1 flex items-center gap-1 font-mono-tech text-lg font-bold text-sky-300">
                    <Diamond className="h-4 w-4" />
                    {profile.diamonds.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-zinc-900/80 p-3">
                  <div className="text-[10px] uppercase text-zinc-400">Total Earned</div>
                  <div className="mt-1 font-mono-tech text-lg font-bold text-emerald-300">
                    {(profile.totalCoinsEarned ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-zinc-900/80 p-3">
                  <div className="text-[10px] uppercase text-zinc-400">Total Spent</div>
                  <div className="mt-1 font-mono-tech text-lg font-bold text-red-300">
                    {(profile.totalCoinsSpent ?? 0).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
                <div className="mb-2 font-display text-xs font-bold uppercase tracking-wider text-amber-300">
                  Recent Wallet Transactions
                </div>
                {(!profile.walletTransactions || profile.walletTransactions.length === 0) ? (
                  <p className="text-zinc-500">No transactions yet. Complete races or claim Daily Rewards to populate your ledger.</p>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto font-mono-tech text-[11px]">
                    {profile.walletTransactions.slice(0, 20).map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between border-b border-white/5 pb-1 last:border-0">
                        <div className="min-w-0">
                          <span className="text-zinc-200">{tx.label}</span>
                          <span className="ml-2 text-[10px] uppercase text-zinc-500">{tx.source}</span>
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

              <button
                onClick={() => {
                  onClose();
                  onClaimDaily();
                }}
                className="w-full rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-500 to-yellow-400 py-2.5 font-display text-xs font-black tracking-wider text-zinc-950"
              >
                OPEN DAILY REWARDS (IST)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

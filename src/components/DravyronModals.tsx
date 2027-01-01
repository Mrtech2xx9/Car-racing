import { useMemo, useState } from 'react';
import {
  Award,
  Bell,
  Check,
  Diamond,
  Headphones,
  Newspaper,
  Play,
  Trophy,
  X,
} from 'lucide-react';
import { PlayerProfile } from '../game/playerProfile';
import { CAREER_CHAMPIONSHIP_100 } from '../game/tracks';
import { CareerEvent } from '../game/types';
import { InfoModalKind } from './MainMenu';

interface DravyronModalsProps {
  modal: InfoModalKind;
  profile: PlayerProfile;
  onClose: () => void;
  onLaunchCareerEvent: (ev: CareerEvent) => void;
  onClaimDaily: () => void;
  onMarkNotificationsRead: () => void;
}

const ACHIEVEMENTS = [
  { id: 'first-race', title: 'Green Light', desc: 'Complete your first race', check: (p: PlayerProfile) => p.totalRaces >= 1, reward: '1,000 Coins' },
  { id: 'first-win', title: 'Checkered Glory', desc: 'Win your first race', check: (p: PlayerProfile) => p.wins >= 1, reward: '2,500 Coins' },
  { id: 'collector-3', title: 'Showroom Curator', desc: 'Own 3 or more vehicles', check: (p: PlayerProfile) => p.ownedCarIds.length >= 3, reward: '5,000 Coins' },
  { id: 'career-10', title: 'Rookie Champion', desc: 'Clear 10 Championship Levels', check: (p: PlayerProfile) => p.completedCareerIds.length >= 10, reward: '25 Diamonds' },
  { id: 'career-50', title: 'Master Driver', desc: 'Clear 50 Championship Levels', check: (p: PlayerProfile) => p.completedCareerIds.length >= 50, reward: '75 Diamonds' },
  { id: 'drift-king', title: 'Sideways Legend', desc: 'Score 3,000+ drift points', check: (p: PlayerProfile) => p.bestDriftScore >= 3000, reward: '3,000 Coins' },
  { id: 'distance-25', title: 'Road Warrior', desc: 'Drive 25 km total distance', check: (p: PlayerProfile) => p.distanceDrivenKm >= 25, reward: '4,000 Coins' },
  { id: 'upgrade-pro', title: 'Garage Tuner', desc: 'Purchase any vehicle upgrade', check: (p: PlayerProfile) => p.purchaseHistory.some((h) => h.kind === 'upgrade' || h.kind === 'package'), reward: '1,500 Coins' },
];

export const NOTIFICATIONS_LIST = [
  { id: 'n-launch', title: 'Welcome to DRAVYRON RACING', body: 'Part 1 is live with 18 real GLB cars, 100 Championship levels, and upgraded wheel & steering physics.' },
  { id: 'n-starter', title: 'Free Starter Car Claimed', body: 'Your Apex Hatch RS is ready in the Luxury Garage. Win races to unlock Hypercars and Legendary machines.' },
  { id: 'n-championship', title: '100-Level Championship Open', body: 'Face from 3 rivals in Rookie Division up to 12 competitive AI racers in the World Final.' },
];

export function DravyronModals({
  modal,
  profile,
  onClose,
  onLaunchCareerEvent,
  onClaimDaily,
  onMarkNotificationsRead,
}: DravyronModalsProps) {
  const [tierIdx, setTierIdx] = useState(() => {
    const done = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
    return Math.min(9, Math.floor(done / 10));
  });

  const tierEvents = useMemo(() => {
    return CAREER_CHAMPIONSHIP_100.slice(tierIdx * 10, tierIdx * 10 + 10);
  }, [tierIdx]);

  if (!modal) return null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 sm:p-5">
      <div className="relative flex max-h-[calc(100dvh-2.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-400/35 bg-zinc-950/96 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2 font-display text-base font-black italic tracking-wider text-amber-300 sm:text-lg">
            {modal === 'career100' && <><Trophy className="h-5 w-5" /> 100 LEVELS CHAMPIONSHIP</>}
            {modal === 'achievements' && <><Award className="h-5 w-5" /> ACHIEVEMENTS</>}
            {modal === 'leaderboard' && <><Trophy className="h-5 w-5" /> LEADERBOARD & RECORDS</>}
            {modal === 'news' && <><Newspaper className="h-5 w-5" /> NEWS & UPDATES</>}
            {modal === 'support' && <><Headphones className="h-5 w-5" /> SUPPORT & CONTROLS</>}
            {modal === 'notifications' && <><Bell className="h-5 w-5" /> NOTIFICATIONS</>}
            {modal === 'currency' && <><Diamond className="h-5 w-5 text-sky-400" /> EARN COINS & DIAMONDS</>}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="track-scroll flex-1 overflow-y-auto p-4 sm:p-5">
          {modal === 'career100' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: 10 }, (_, i) => {
                  const startLv = i * 10 + 1;
                  const endLv = i * 10 + 10;
                  const aiCount = 3 + i;
                  return (
                    <button
                      key={i}
                      onClick={() => setTierIdx(i)}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-display font-bold transition ${
                        tierIdx === i
                          ? 'border-amber-300 bg-amber-500 text-zinc-950'
                          : 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-amber-400/50'
                      }`}
                    >
                      LV {startLv}-{endLv} · {aiCount} AI
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {tierEvents.map((ev) => {
                  const completed = profile.completedCareerIds.includes(ev.id);
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        completed
                          ? 'border-emerald-500/40 bg-emerald-950/20'
                          : 'border-white/10 bg-zinc-900/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-display text-xs font-bold text-white">
                            {ev.title}
                          </span>
                          {completed && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-400">{ev.targetText}</div>
                        <div className="mt-1 flex items-center gap-2 font-mono-tech text-[10px]">
                          <span className="text-amber-300">{ev.rewardCredits.toLocaleString()} Coins</span>
                          {ev.rewardDiamonds > 0 && (
                            <span className="text-sky-300">+{ev.rewardDiamonds} Diamonds</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          onClose();
                          onLaunchCareerEvent(ev);
                        }}
                        className="flex shrink-0 items-center gap-1 rounded-lg bg-gradient-to-r from-red-600 to-amber-500 px-3 py-1.5 font-display text-[11px] font-bold text-white hover:brightness-110"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        RACE
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {modal === 'achievements' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ACHIEVEMENTS.map((a) => {
                const done = a.check(profile);
                return (
                  <div
                    key={a.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      done ? 'border-amber-400/50 bg-amber-500/10' : 'border-white/10 bg-zinc-900/65'
                    }`}
                  >
                    <div>
                      <div className="font-display text-xs font-bold text-white">{a.title}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">{a.desc}</div>
                      <div className="mt-1 font-mono-tech text-[10px] text-amber-300">
                        Milestone: {a.reward}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-1 font-display text-[10px] font-bold ${
                        done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {done ? 'UNLOCKED' : 'LOCKED'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {modal === 'leaderboard' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-400/35 bg-zinc-900/80 p-4">
                <div className="font-display text-xs font-bold tracking-wider text-amber-300">
                  YOUR CAREER RECORD (LOCAL PROFILE)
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
                    <div className="text-[10px] text-zinc-400">Championship</div>
                    <div className="font-mono-tech text-lg font-bold text-sky-300">
                      {profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length}/100
                    </div>
                  </div>
                </div>
              </div>
              <p className="text-xs text-zinc-400">
                Global cloud leaderboard rankings are not faked — real player multiplayer results are recorded directly inside live WebSocket race rooms.
              </p>
            </div>
          )}

          {modal === 'news' && (
            <div className="space-y-3">
              {NOTIFICATIONS_LIST.map((item) => (
                <div key={item.id} className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                  <div className="font-display text-sm font-bold text-amber-300">{item.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">{item.body}</p>
                </div>
              ))}
            </div>
          )}

          {modal === 'support' && (
            <div className="space-y-3 text-xs text-zinc-300">
              <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                <div className="font-display text-sm font-bold text-white">Desktop Controls</div>
                <p className="mt-1 text-zinc-400">
                  W / Up: Accelerate · S / Down: Brake/Reverse · A/D or Left/Right: Smooth Steering · Space: Handbrake · Shift / N: Nitro · C: Switch Camera · P / Esc: Pause.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                <div className="font-display text-sm font-bold text-white">Mobile Landscape Controls</div>
                <p className="mt-1 text-zinc-400">
                  Full multi-touch pointer events allow holding Accelerate + Steering + Nitro simultaneously with zero stuck buttons and smooth speed-sensitive turning.
                </p>
              </div>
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
            <div className="space-y-3 text-xs text-zinc-300">
              <div className="rounded-xl border border-amber-400/35 bg-zinc-900/80 p-4">
                <div className="font-display text-sm font-bold text-amber-300">How to Earn Coins & Diamonds</div>
                <ul className="mt-2 space-y-1.5 text-zinc-300">
                  <li>• Win races & complete any of the 100 Championship Levels (up to 78,500 Coins per boss level).</li>
                  <li>• Earn bonus Diamonds every 5th Championship level and Boss event (Levels 10, 20, ... 100).</li>
                  <li>• Claim Daily Rewards for free streak Coins every day.</li>
                </ul>
              </div>
              <button
                onClick={() => {
                  onClose();
                  onClaimDaily();
                }}
                className="w-full rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-500 to-yellow-400 py-2.5 font-display text-xs font-black tracking-wider text-zinc-950"
              >
                OPEN DAILY REWARDS
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

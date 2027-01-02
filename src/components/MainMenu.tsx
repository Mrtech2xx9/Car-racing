import {
  Award,
  Bell,
  CarFront,
  ChevronRight,
  Compass,
  Crown,
  Diamond,
  Flag,
  Gift,
  Globe,
  Headphones,
  Loader2,
  Lock,
  MapPin,
  Newspaper,
  Plus,
  Settings,
  ShoppingCart,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { getPlayerRank, PlayerProfile, xpForNextLevel } from '../game/playerProfile';
import { AdSlot } from './AdSlot';

export type InfoModalKind =
  | 'leaderboard'
  | 'achievements'
  | 'news'
  | 'support'
  | 'notifications'
  | 'career100'
  | 'currency'
  | null;

interface MainMenuProps {
  profile: PlayerProfile;
  carCount: number;
  ownedCount: number;
  liveRoomsCount: number;
  hasDailyReward: boolean;
  unreadNotifications: number;
  announcement?: string;
  onStartRace: () => void;
  onOpenWorld: () => void;
  onOpenCareer: () => void;
  onOpenMultiplayer: () => void;
  onOpenGarage: () => void;
  onOpenDealership: () => void;
  onOpenTracks: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenDaily: () => void;
  onOpenAdmin: () => void;
  onOpenModal: (modal: InfoModalKind) => void;
  onPlayNow: () => void;
  launchingPlay?: boolean;
}

const AVATAR_BG: Record<PlayerProfile['avatarId'], string> = {
  crimson: 'from-red-600 via-red-700 to-zinc-950 border-red-400/70',
  gold: 'from-amber-400 via-amber-600 to-zinc-950 border-amber-300/80',
  cobalt: 'from-blue-500 via-blue-700 to-zinc-950 border-sky-400/70',
  emerald: 'from-emerald-500 via-emerald-700 to-zinc-950 border-emerald-400/70',
  stealth: 'from-zinc-600 via-zinc-800 to-black border-zinc-400/60',
};

export function MainMenu({
  profile,
  carCount,
  ownedCount,
  liveRoomsCount,
  hasDailyReward,
  unreadNotifications,
  announcement,
  onStartRace,
  onOpenWorld,
  onOpenCareer,
  onOpenMultiplayer,
  onOpenGarage,
  onOpenDealership,
  onOpenTracks,
  onOpenSettings,
  onOpenProfile,
  onOpenDaily,
  onOpenAdmin,
  onOpenModal,
  onPlayNow,
  launchingPlay = false,
}: MainMenuProps) {
  const nextXp = xpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, nextXp)) * 100));
  const bestPosLabel = profile.bestPosition
    ? `${profile.bestPosition}${profile.bestPosition === 1 ? 'st' : profile.bestPosition === 2 ? 'nd' : profile.bestPosition === 3 ? 'rd' : 'th'}`
    : '—';
  const careerDone = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;

  const navItems = [
    {
      id: 'start',
      title: 'START RACE',
      sub: 'Jump into the action',
      icon: Flag,
      style: 'from-red-700/95 via-red-600/90 to-red-900/90 border-red-400/65 text-white',
      onClick: onStartRace,
    },
    {
      id: 'open-world',
      title: 'OPEN WORLD',
      sub: 'Explore the world freely',
      icon: Globe,
      style: 'from-sky-700/95 via-blue-600/90 to-blue-950/90 border-sky-400/60 text-white',
      onClick: onOpenWorld,
    },
    {
      id: 'career',
      title: 'CAREER MODE',
      sub: `Complete 100 levels (${careerDone}/100)`,
      icon: Trophy,
      style: 'from-purple-700/95 via-fuchsia-700/85 to-purple-950/90 border-purple-400/60 text-white',
      onClick: onOpenCareer,
    },
    {
      id: 'multiplayer',
      title: 'ONLINE MULTIPLAYER',
      sub: liveRoomsCount > 0 ? `${liveRoomsCount} live room(s) open` : 'Race with real players',
      icon: Users,
      style: 'from-amber-500/95 via-yellow-500/90 to-amber-700/95 border-yellow-200/80 text-zinc-950',
      onClick: onOpenMultiplayer,
      darkText: true,
    },
    {
      id: 'garage',
      title: 'GARAGE',
      sub: `Manage cars (${ownedCount}/${carCount})`,
      icon: CarFront,
      style: 'from-amber-500/28 via-zinc-900/92 to-black/95 border-amber-400/75 text-amber-200 hover:border-amber-300',
      onClick: onOpenGarage,
    },
    {
      id: 'dealership',
      title: 'CAR DEALERSHIP',
      sub: 'Buy new vehicles',
      icon: ShoppingCart,
      style: 'from-zinc-900/92 via-zinc-900/88 to-black/95 border-white/15 text-zinc-100 hover:border-amber-400/50',
      onClick: onOpenDealership,
    },
    {
      id: 'tracks',
      title: 'TRACKS',
      sub: 'Explore all 100 tracks',
      icon: MapPin,
      style: 'from-zinc-900/92 via-zinc-900/88 to-black/95 border-white/15 text-zinc-100 hover:border-amber-400/50',
      onClick: onOpenTracks,
    },
    {
      id: 'settings',
      title: 'SETTINGS',
      sub: 'Game Preferences',
      icon: Settings,
      style: 'from-zinc-900/92 via-zinc-900/88 to-black/95 border-white/15 text-zinc-100 hover:border-amber-400/50',
      onClick: onOpenSettings,
    },
  ];

  return (
    <div className="safe-hud-insets pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-2.5 sm:p-4">
      {/* Subtle dark edge vignette so floating metallic chrome reads cleanly while keeping center 3D car bright */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_center,transparent_42%,rgba(0,0,0,0.68)_100%)]" />

      {/* Top Bar: Profile + Center Brand Logo + Currency & Action Icons */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        {/* Top-Left Player Profile */}
        <button
          type="button"
          onClick={onOpenProfile}
          className="btn-feedback pointer-events-auto flex items-center gap-2.5 rounded-xl border border-white/15 bg-zinc-950/88 px-2.5 py-2 text-left shadow-xl hover:border-amber-400/55 sm:px-3"
        >
          <div
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br sm:h-11 sm:w-11 ${AVATAR_BG[profile.avatarId]}`}
          >
            <Compass className="h-5 w-5 text-white" />
            <span className="absolute -bottom-1 -right-1 rounded bg-zinc-950 px-1 font-mono-tech text-[9px] font-bold text-amber-300 ring-1 ring-amber-400/60">
              {profile.level}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-xs font-bold text-white sm:text-sm">
                {profile.playerName}
              </span>
              <Crown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            </div>
            <div className="text-[10px] text-zinc-400">
              {getPlayerRank(profile.level)} · Lv {profile.level}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800 sm:w-28">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-yellow-300"
                  style={{ width: `${xpPct}%` }}
                />
              </div>
              <span className="hidden font-mono-tech text-[9px] text-zinc-300 sm:inline">
                {profile.xp}/{nextXp} XP
              </span>
            </div>
          </div>
        </button>

        {/* Top-Center Metallic Logo */}
        <div className="flex items-center gap-2.5 text-center">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-9 w-9 shrink-0 rounded-xl object-cover ring-1 ring-amber-400/60 shadow-[0_0_16px_rgba(245,158,11,0.28)] sm:h-11 sm:w-11"
          />
          <div className="hidden flex-col items-start text-left md:flex">
            <div className="font-display text-2xl font-black italic tracking-[0.06em] text-zinc-100 lg:text-4xl">
              DRAVYRON <span className="text-red-500">RACING</span>
            </div>
            <div className="-mt-0.5 font-display text-[10px] font-semibold italic tracking-[0.34em] text-zinc-200/95">
              FEEL THE ROAD. OWN THE RACE.
            </div>
          </div>
        </div>

        {/* Top-Right Currency Bar & Actions */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-zinc-950/90 px-2 py-1.5 shadow-xl sm:px-2.5">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-gradient-to-br from-yellow-300 to-amber-600 text-[9px] font-black text-zinc-950">
              $
            </span>
            <span className="font-mono-tech text-xs font-bold text-amber-200 sm:text-sm">
              {profile.credits.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={() => onOpenModal('currency')}
              title="Earn or claim Coins"
              className="btn-feedback flex h-4 w-4 items-center justify-center rounded bg-emerald-500 text-zinc-950 hover:bg-emerald-400 sm:h-5 sm:w-5"
            >
              <Plus className="h-3 w-3 stroke-[3]" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-zinc-950/90 px-2 py-1.5 shadow-xl sm:px-2.5">
            <Diamond className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-mono-tech text-xs font-bold text-sky-200 sm:text-sm">
              {profile.diamonds.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={() => onOpenModal('currency')}
              title="Earn Diamonds"
              className="btn-feedback flex h-4 w-4 items-center justify-center rounded bg-emerald-500 text-zinc-950 hover:bg-emerald-400 sm:h-5 sm:w-5"
            >
              <Plus className="h-3 w-3 stroke-[3]" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenGarage}
            title="Open Garage"
            className="btn-feedback flex h-8 items-center gap-1 rounded-lg border border-amber-400/70 bg-gradient-to-b from-amber-400 to-amber-500 px-2 font-display text-[10px] font-black tracking-wider text-zinc-950 shadow-lg hover:border-amber-200 sm:h-9 sm:px-2.5 sm:text-[11px]"
          >
            <CarFront className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <span>GARAGE</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('leaderboard')}
            title="Championship Leaderboard"
            className="btn-feedback flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-amber-400 hover:border-amber-400/50 sm:h-9 sm:w-9"
          >
            <Trophy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            className="btn-feedback flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-zinc-200 hover:border-amber-400/50 sm:h-9 sm:w-9"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('notifications')}
            title="Notifications"
            className="btn-feedback relative flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-zinc-200 hover:border-amber-400/50 sm:h-9 sm:w-9"
          >
            <Bell className="h-4 w-4" />
            {unreadNotifications > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white">
                {unreadNotifications}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            title="Admin Panel"
            className="btn-feedback flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-zinc-400 hover:border-amber-400/50 hover:text-amber-300 sm:h-9 sm:w-9"
          >
            <Lock className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {announcement && (
        <div className="pointer-events-none relative z-10 mx-auto mt-1 rounded-full border border-amber-400/40 bg-zinc-950/85 px-4 py-1 text-[11px] font-medium text-amber-200">
          {announcement}
        </div>
      )}

      {/* Middle Row: Left Navigation | Open 3D Hero Car | Right Championship + Stats */}
      <div className="relative z-10 my-auto flex min-h-0 flex-1 items-center justify-between gap-3 py-1.5">
        {/* Left Navigation Stack (8 buttons — auto-compacts to 2-column grid on short landscape screens so GARAGE is always visible) */}
        <nav className="pointer-events-auto track-scroll flex max-h-full w-48 flex-col gap-1 overflow-y-auto pr-0.5 sm:w-56 sm:gap-1.5 lg:w-60 [@media(max-height:540px)]:grid [@media(max-height:540px)]:w-[21rem] [@media(max-height:540px)]:grid-cols-2 [@media(max-height:540px)]:gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`btn-feedback group flex items-center gap-2 rounded-lg border bg-gradient-to-r px-2.5 py-1.5 text-left shadow-lg transition hover:border-amber-300 sm:gap-2.5 sm:px-3 sm:py-2 [@media(max-height:540px)]:px-2 [@media(max-height:540px)]:py-1.5 ${item.style}`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 sm:h-5 sm:w-5 [@media(max-height:540px)]:h-4 [@media(max-height:540px)]:w-4 ${
                    item.darkText ? 'text-zinc-950' : item.id === 'garage' ? 'text-amber-300' : 'text-white'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-[11px] font-black italic tracking-wider sm:text-xs [@media(max-height:540px)]:text-[10.5px]">
                    {item.title}
                  </div>
                  <div
                    className={`hidden truncate text-[9px] sm:block [@media(max-height:540px)]:hidden ${
                      item.darkText ? 'text-zinc-900/80 font-medium' : 'text-zinc-200/75'
                    }`}
                  >
                    {item.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Right Floating Championship & Stats Cards */}
        <div className="pointer-events-auto hidden w-56 flex-col gap-2.5 sm:flex lg:w-64">
          <button
            type="button"
            onClick={onOpenCareer}
            className="btn-feedback group relative overflow-hidden rounded-xl border border-amber-400/50 bg-gradient-to-br from-red-950/92 via-zinc-950/92 to-black/95 p-3.5 text-left shadow-2xl hover:border-amber-300"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-display text-sm font-black italic leading-tight text-white lg:text-base">
                  RACE
                  <br />
                  FOR GLORY
                </div>
                <div className="mt-1.5 font-display text-[10px] font-bold tracking-wider text-amber-300">
                  100 LEVELS
                  <br />
                  CHAMPIONSHIP
                </div>
              </div>
              <Trophy className="h-11 w-11 shrink-0 text-amber-400" />
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-gradient-to-r from-red-500 via-amber-400 to-yellow-300"
                  style={{ width: `${Math.max(2, careerDone)}%` }}
                />
              </div>
              <span className="font-mono-tech text-[10px] font-bold text-amber-300">
                {careerDone}/100
              </span>
            </div>
          </button>

          <div className="rounded-xl border border-white/15 bg-zinc-950/90 p-3.5 shadow-2xl">
            <div className="mb-2 flex items-center gap-1.5 border-b border-white/10 pb-1.5 font-display text-[11px] font-bold tracking-wider text-amber-300">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              YOUR STATS
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Total Races:</span>
                  <span className="font-mono-tech font-bold text-white">{profile.totalRaces}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Total Wins:</span>
                  <span className="font-mono-tech font-bold text-emerald-400">{profile.wins}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Best Pos:</span>
                  <span className="font-mono-tech font-bold text-amber-300">{bestPosLabel}</span>
                </div>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-amber-400/80 bg-amber-500/15">
                <Award className="h-6 w-6 text-amber-300" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Shortcuts + Large Yellow PLAY NOW Button */}
      <div className="relative z-10 flex items-end justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto sm:gap-2">
          {[
            { id: 'daily', label: 'DAILY REWARDS', icon: Gift, badge: hasDailyReward, onClick: onOpenDaily },
            { id: 'lb', label: 'LEADERBOARD', icon: Trophy, badge: false, onClick: () => onOpenModal('leaderboard') },
            { id: 'ach', label: 'ACHIEVEMENTS', icon: Award, badge: false, onClick: () => onOpenModal('achievements') },
            { id: 'news', label: 'NEWS', icon: Newspaper, badge: false, onClick: () => onOpenModal('news') },
            { id: 'support', label: 'SUPPORT', icon: Headphones, badge: false, onClick: () => onOpenModal('support') },
          ].map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={btn.onClick}
                className="btn-feedback relative flex shrink-0 flex-col items-center gap-0.5 rounded-lg border border-white/15 bg-zinc-950/88 px-2.5 py-1.5 text-[9px] font-display font-bold tracking-wider text-zinc-200 hover:border-amber-400/55 hover:text-amber-200 sm:px-3.5 sm:py-2 sm:text-[10px]"
              >
                <Icon className="h-4 w-4 text-amber-400 sm:h-5 sm:w-5" />
                <span className="whitespace-nowrap">{btn.label}</span>
                {btn.badge && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={launchingPlay}
          onClick={onPlayNow}
          className="btn-feedback pointer-events-auto flex shrink-0 items-center gap-2 rounded-xl border-2 border-yellow-200 bg-gradient-to-b from-yellow-300 via-amber-400 to-amber-500 px-5 py-2.5 font-display text-sm font-black italic tracking-wider text-zinc-950 shadow-[0_0_28px_rgba(250,204,21,0.5)] hover:border-white disabled:cursor-wait disabled:opacity-90 sm:px-9 sm:py-3.5 sm:text-xl"
        >
          {launchingPlay ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin sm:h-6 sm:w-6" />
              LOADING...
            </>
          ) : (
            <>
              PLAY NOW
              <ChevronRight className="h-5 w-5 stroke-[3] sm:h-6 sm:w-6" />
            </>
          )}
        </button>
      </div>

      {/* Optional policy-safe bottom banner (renders null when inactive) */}
      <AdSlot placement="main_menu_banner" className="relative z-10 mt-1" />
    </div>
  );
}

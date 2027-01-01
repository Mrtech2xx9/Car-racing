import { detectRecommendedGraphics } from './deviceBenchmark';
import {
  AudioSettings,
  CarCustomization,
  CarUpgrades,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAR_CUSTOMIZATION,
  DEFAULT_CAR_UPGRADES,
  DEFAULT_GRAPHICS_SETTINGS,
  GraphicsSettings,
  WheelMapping,
} from './types';

export interface PurchaseRecord {
  id: string;
  kind: 'car' | 'upgrade' | 'customization' | 'package';
  label: string;
  cost: number;
  currency: 'coins' | 'diamonds';
  carId?: string;
  timestamp: number;
}

export interface PlayerProfile {
  playerName: string;
  avatarId: 'crimson' | 'gold' | 'cobalt' | 'emerald' | 'stealth';
  xp: number;
  level: number;
  totalRaces: number;
  wins: number;
  losses: number;
  bestPosition: number | null;
  multiplayerRaces: number;
  multiplayerWins: number;
  distanceDrivenKm: number;
  bestRaceTimeMs: number | null;
  bestLapTimesByTrack: Record<string, number>;
  lastDailyClaimDay: string | null;
  dailyStreak: number;
  selectedCarId: string | null;
  selectedMapId: string | null;
  ownedCarIds: string[];
  credits: number;
  diamonds: number;
  purchaseHistory: PurchaseRecord[];
  completedCareerIds: string[];
  achievementsUnlocked: string[];
  readNotificationIds: string[];
  bestDriftScore: number;
  skipIntro: boolean;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  perCarCustomization: Record<string, CarCustomization>;
  perCarUpgrades: Record<string, CarUpgrades>;
  wheelMappings: Record<string, WheelMapping>;
  autoGear: boolean;
}

const STORAGE_KEY = 'urdr-player-profile-v2';

export function xpForNextLevel(level: number): number {
  return 500 + (level - 1) * 350;
}

export function addXp(profile: PlayerProfile, amount: number): { xp: number; level: number } {
  let xp = profile.xp + amount;
  let level = profile.level;
  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level++;
  }
  return { xp, level };
}

export function getPlayerRank(level: number): string {
  if (level >= 50) return 'Apex Legend';
  if (level >= 35) return 'World Champion';
  if (level >= 25) return 'Pro Master';
  if (level >= 15) return 'Elite Driver';
  if (level >= 8) return 'Street Ace';
  if (level >= 4) return 'Club Racer';
  return 'Rookie';
}

export function getDefaultProfile(): PlayerProfile {
  const rec = detectRecommendedGraphics();
  return {
    playerName: 'Driver_01',
    avatarId: 'crimson',
    xp: 0,
    level: 1,
    totalRaces: 0,
    wins: 0,
    losses: 0,
    bestPosition: null,
    multiplayerRaces: 0,
    multiplayerWins: 0,
    distanceDrivenKm: 0,
    bestRaceTimeMs: null,
    bestLapTimesByTrack: {},
    lastDailyClaimDay: null,
    dailyStreak: 0,
    selectedCarId: null,
    selectedMapId: null,
    ownedCarIds: ['car-hot-hatch'],
    credits: 15000,
    diamonds: 120,
    purchaseHistory: [],
    completedCareerIds: [],
    achievementsUnlocked: [],
    readNotificationIds: [],
    bestDriftScore: 0,
    skipIntro: false,
    graphics: {
      ...DEFAULT_GRAPHICS_SETTINGS,
      ...rec.patch,
    },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    customization: { ...DEFAULT_CAR_CUSTOMIZATION },
    upgrades: { ...DEFAULT_CAR_UPGRADES },
    perCarCustomization: {},
    perCarUpgrades: {},
    wheelMappings: {},
    autoGear: true,
  };
}

export function loadPlayerProfile(): PlayerProfile {
  const fallback = getDefaultProfile();
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('urdr-player-profile-v1');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const owned = Array.isArray(parsed.ownedCarIds)
      ? Array.from(new Set(['car-hot-hatch', ...parsed.ownedCarIds.filter((s): s is string => typeof s === 'string')]))
      : fallback.ownedCarIds;

    return {
      ...fallback,
      ...parsed,
      playerName:
        typeof parsed.playerName === 'string' && parsed.playerName.trim()
          ? parsed.playerName
          : fallback.playerName,
      avatarId:
        parsed.avatarId && ['crimson', 'gold', 'cobalt', 'emerald', 'stealth'].includes(parsed.avatarId)
          ? parsed.avatarId
          : fallback.avatarId,
      credits:
        typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) && parsed.credits >= 0
          ? Math.floor(parsed.credits)
          : fallback.credits,
      diamonds:
        typeof parsed.diamonds === 'number' && Number.isFinite(parsed.diamonds) && parsed.diamonds >= 0
          ? Math.floor(parsed.diamonds)
          : fallback.diamonds,
      ownedCarIds: owned,
      purchaseHistory: Array.isArray(parsed.purchaseHistory) ? parsed.purchaseHistory.slice(0, 120) : [],
      completedCareerIds: Array.isArray(parsed.completedCareerIds)
        ? parsed.completedCareerIds.filter((s): s is string => typeof s === 'string')
        : [],
      achievementsUnlocked: Array.isArray(parsed.achievementsUnlocked)
        ? parsed.achievementsUnlocked.filter((s): s is string => typeof s === 'string')
        : [],
      readNotificationIds: Array.isArray(parsed.readNotificationIds)
        ? parsed.readNotificationIds.filter((s): s is string => typeof s === 'string')
        : [],
      bestPosition:
        typeof parsed.bestPosition === 'number' && parsed.bestPosition >= 1 ? parsed.bestPosition : null,
      multiplayerRaces: typeof parsed.multiplayerRaces === 'number' ? parsed.multiplayerRaces : 0,
      multiplayerWins: typeof parsed.multiplayerWins === 'number' ? parsed.multiplayerWins : 0,
      skipIntro: typeof parsed.skipIntro === 'boolean' ? parsed.skipIntro : false,
      bestDriftScore: typeof parsed.bestDriftScore === 'number' ? parsed.bestDriftScore : 0,
      bestLapTimesByTrack:
        parsed.bestLapTimesByTrack && typeof parsed.bestLapTimesByTrack === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.bestLapTimesByTrack).filter(
                (entry): entry is [string, number] =>
                  typeof entry[0] === 'string' &&
                  typeof entry[1] === 'number' &&
                  Number.isFinite(entry[1]) &&
                  entry[1] > 0
              )
            )
          : {},
      graphics: {
        ...fallback.graphics,
        ...(parsed.graphics || {}),
        buttonOpacity:
          typeof parsed.graphics?.buttonOpacity === 'number' && Number.isFinite(parsed.graphics.buttonOpacity)
            ? Math.max(0.35, Math.min(1, parsed.graphics.buttonOpacity))
            : fallback.graphics.buttonOpacity ?? 0.92,
      },
      audio: { ...fallback.audio, ...(parsed.audio || {}) },
      customization: { ...fallback.customization, ...(parsed.customization || {}) },
      upgrades: { ...fallback.upgrades, ...(parsed.upgrades || {}) },
      perCarCustomization:
        parsed.perCarCustomization && typeof parsed.perCarCustomization === 'object'
          ? parsed.perCarCustomization
          : {},
      perCarUpgrades:
        parsed.perCarUpgrades && typeof parsed.perCarUpgrades === 'object' ? parsed.perCarUpgrades : {},
      wheelMappings:
        parsed.wheelMappings && typeof parsed.wheelMappings === 'object' ? parsed.wheelMappings : {},
      autoGear: typeof parsed.autoGear === 'boolean' ? parsed.autoGear : true,
    };
  } catch {
    return fallback;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

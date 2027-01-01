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

export interface PlayerProfile {
  playerName: string;
  xp: number;
  level: number;
  totalRaces: number;
  wins: number;
  losses: number;
  distanceDrivenKm: number;
  bestRaceTimeMs: number | null;
  bestLapTimesByTrack: Record<string, number>;
  lastDailyClaimDay: string | null;
  dailyStreak: number;
  selectedCarId: string | null;
  selectedMapId: string | null;
  credits: number;
  completedCareerIds: string[];
  bestDriftScore: number;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  customization: CarCustomization;
  upgrades: CarUpgrades;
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

export function getDefaultProfile(): PlayerProfile {
  const rec = detectRecommendedGraphics();
  return {
    playerName: `Driver ${Math.floor(100 + Math.random() * 899)}`,
    xp: 0,
    level: 1,
    totalRaces: 0,
    wins: 0,
    losses: 0,
    distanceDrivenKm: 0,
    bestRaceTimeMs: null,
    bestLapTimesByTrack: {},
    lastDailyClaimDay: null,
    dailyStreak: 0,
    selectedCarId: null,
    selectedMapId: null,
    credits: 3000,
    completedCareerIds: [],
    bestDriftScore: 0,
    graphics: {
      ...DEFAULT_GRAPHICS_SETTINGS,
      ...rec.patch,
    },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    customization: { ...DEFAULT_CAR_CUSTOMIZATION, paintHex: '#d4af37' },
    upgrades: { ...DEFAULT_CAR_UPGRADES },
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
    return {
      ...fallback,
      ...parsed,
      playerName: typeof parsed.playerName === 'string' && parsed.playerName.trim() ? parsed.playerName : fallback.playerName,
      credits: typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) ? parsed.credits : fallback.credits,
      completedCareerIds: Array.isArray(parsed.completedCareerIds)
        ? parsed.completedCareerIds.filter((s): s is string => typeof s === 'string')
        : [],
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
      wheelMappings: parsed.wheelMappings && typeof parsed.wheelMappings === 'object' ? parsed.wheelMappings : {},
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

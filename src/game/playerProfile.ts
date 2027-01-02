import { detectRecommendedGraphics } from './deviceBenchmark';
import type { CareerLevelRecord, WalletTransaction } from './economy';
import {
  createPlayerBackupEnvelope,
  hydrateActivePlayerFromDevice,
  listLocalPlayerSlots,
  loadActiveProfileFromLocalMirrorSync,
  type LocalPlayerSlotSummary,
  parseAndVerifyPlayerBackup,
  saveProfileToLocalMirrorSync,
  savePlayerToDevice,
  switchActiveLocalPlayerSlot,
} from './playerLocalStorage';
import { generateUniqueUsername, isLegacyDefaultUsername } from './usernameUtils';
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
  starterCarId?: string | null;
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
  playerKey: string;
  walletTransactions: WalletTransaction[];
  totalCoinsEarned: number;
  totalCoinsSpent: number;
  claimedResultIds: string[];
  dailyClaimHistory: Array<{ day: string; coins: number; timestamp: number }>;
  careerRecords: Record<string, CareerLevelRecord>;
  cleanRacesCount: number;
  discoveredLandmarkIds: string[];
  openWorldLastPose: { x: number; y: number; z: number; yaw: number } | null;
  openWorldCooldowns: Record<string, number>;
  autoGear: boolean;
  graphicsV2Migrated?: boolean;
}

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
    playerName: generateUniqueUsername(new Set()),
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
    starterCarId: null,
    ownedCarIds: [],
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
    playerKey: `drv-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`,
    walletTransactions: [],
    totalCoinsEarned: 15000,
    totalCoinsSpent: 0,
    claimedResultIds: [],
    dailyClaimHistory: [],
    careerRecords: {},
    cleanRacesCount: 0,
    discoveredLandmarkIds: [],
    openWorldLastPose: null,
    openWorldCooldowns: {},
    autoGear: true,
    graphicsV2Migrated: true,
  };
}

export function normalizeProfile(parsed: Partial<PlayerProfile> | null | undefined): {
  profile: PlayerProfile;
  migrated: boolean;
} {
  const fallback = getDefaultProfile();
  if (!parsed || typeof parsed !== 'object') {
    return { profile: fallback, migrated: false };
  }
  const owned = Array.isArray(parsed.ownedCarIds)
    ? Array.from(
        new Set(
          parsed.ownedCarIds.filter(
            (s): s is string => typeof s === 'string' && s !== 'car-hot-hatch'
          )
        )
      )
    : fallback.ownedCarIds;

  const resolvedName =
    typeof parsed.playerName === 'string' && !isLegacyDefaultUsername(parsed.playerName)
      ? parsed.playerName.trim()
      : fallback.playerName;

  const hydrated: PlayerProfile = {
    ...fallback,
    ...parsed,
    playerName: resolvedName,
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
    playerKey:
      typeof parsed.playerKey === 'string' && parsed.playerKey.length >= 6
        ? parsed.playerKey
        : fallback.playerKey,
    walletTransactions: Array.isArray(parsed.walletTransactions)
      ? parsed.walletTransactions.slice(0, 200)
      : [],
    totalCoinsEarned:
      typeof parsed.totalCoinsEarned === 'number' && Number.isFinite(parsed.totalCoinsEarned)
        ? Math.max(0, Math.floor(parsed.totalCoinsEarned))
        : fallback.totalCoinsEarned,
    totalCoinsSpent:
      typeof parsed.totalCoinsSpent === 'number' && Number.isFinite(parsed.totalCoinsSpent)
        ? Math.max(0, Math.floor(parsed.totalCoinsSpent))
        : 0,
    claimedResultIds: Array.isArray(parsed.claimedResultIds)
      ? parsed.claimedResultIds.filter((s): s is string => typeof s === 'string').slice(-300)
      : [],
    dailyClaimHistory: Array.isArray(parsed.dailyClaimHistory)
      ? parsed.dailyClaimHistory.slice(0, 30)
      : [],
    careerRecords:
      parsed.careerRecords && typeof parsed.careerRecords === 'object' ? parsed.careerRecords : {},
    cleanRacesCount:
      typeof parsed.cleanRacesCount === 'number' && parsed.cleanRacesCount >= 0
        ? Math.floor(parsed.cleanRacesCount)
        : 0,
    discoveredLandmarkIds: Array.isArray(parsed.discoveredLandmarkIds)
      ? parsed.discoveredLandmarkIds.filter((s): s is string => typeof s === 'string')
      : [],
    openWorldLastPose:
      parsed.openWorldLastPose &&
      typeof parsed.openWorldLastPose.x === 'number' &&
      typeof parsed.openWorldLastPose.z === 'number'
        ? parsed.openWorldLastPose
        : null,
    openWorldCooldowns:
      parsed.openWorldCooldowns && typeof parsed.openWorldCooldowns === 'object'
        ? parsed.openWorldCooldowns
        : {},
    autoGear: typeof parsed.autoGear === 'boolean' ? parsed.autoGear : true,
    graphicsV2Migrated: true,
  };
  const needsV2Migration = !parsed.graphicsV2Migrated;
  if (needsV2Migration) {
    hydrated.graphics = {
      ...hydrated.graphics,
      motionBlur: false,
      chaseDistance:
        typeof hydrated.graphics.chaseDistance === 'number' && hydrated.graphics.chaseDistance >= 8.2
          ? 6.8
          : hydrated.graphics.chaseDistance ?? 6.8,
      anisotropyLevel: hydrated.graphics.anisotropyLevel ?? fallback.graphics.anisotropyLevel,
      viewDistance: hydrated.graphics.viewDistance ?? fallback.graphics.viewDistance,
      environmentDetail: hydrated.graphics.environmentDetail ?? fallback.graphics.environmentDetail,
    };
  }
  return {
    profile: hydrated,
    migrated: isLegacyDefaultUsername(parsed.playerName) || needsV2Migration,
  };
}

export function loadPlayerProfile(): PlayerProfile {
  const fallback = getDefaultProfile();
  try {
    const parsed = loadActiveProfileFromLocalMirrorSync();
    if (!parsed) {
      saveProfileToLocalMirrorSync(fallback);
      return fallback;
    }
    const { profile, migrated } = normalizeProfile(parsed);
    if (migrated) {
      savePlayerProfile(profile);
    }
    return profile;
  } catch {
    return fallback;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  void savePlayerToDevice(profile);
}

export async function savePlayerProfileAsync(profile: PlayerProfile) {
  return savePlayerToDevice(profile);
}

export async function hydratePlayerProfileFromDevice(current: PlayerProfile): Promise<{
  profile: PlayerProfile;
  source: 'android_native' | 'indexeddb' | 'local_storage';
}> {
  const res = await hydrateActivePlayerFromDevice(current);
  const { profile } = normalizeProfile(res.profile);
  return { profile, source: res.source };
}

export async function listDevicePlayerProfiles(): Promise<LocalPlayerSlotSummary[]> {
  return listLocalPlayerSlots();
}

export async function createNewLocalDriverProfile(customName?: string): Promise<PlayerProfile> {
  const existing = await listLocalPlayerSlots();
  const usedNames = new Set(existing.map((s) => s.playerName));
  const fresh = getDefaultProfile();
  const trimmed = customName?.trim();
  fresh.playerName =
    trimmed && trimmed.length >= 3 && !usedNames.has(trimmed)
      ? trimmed.slice(0, 18)
      : generateUniqueUsername(usedNames);
  await savePlayerToDevice(fresh);
  return fresh;
}

export async function switchLocalDriverProfile(playerKey: string): Promise<PlayerProfile | null> {
  const rec = await switchActiveLocalPlayerSlot(playerKey);
  if (!rec) return null;
  const { profile } = normalizeProfile(rec.profile);
  return profile;
}

export function exportPlayerBackupJsonString(profile: PlayerProfile): string {
  const env = createPlayerBackupEnvelope(profile);
  return JSON.stringify(env, null, 2);
}

export async function restorePlayerBackupFromJson(rawJson: string): Promise<{
  ok: true;
  profile: PlayerProfile;
} | {
  ok: false;
  error: string;
}> {
  const check = parseAndVerifyPlayerBackup(rawJson);
  if (!check.ok) {
    return check;
  }
  const { profile } = normalizeProfile(check.envelope.profile);
  await savePlayerToDevice(profile);
  return { ok: true, profile };
}

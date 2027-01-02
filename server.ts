import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import JSZip from 'jszip';
import {
  ALL_ADMIN_ROLES,
  type AdminAccountRecord,
  type AdminRole,
  type AdminSessionInfo,
  BACKUPS_DIR,
  type BackupRecord,
  type PlayerDirectoryEntry,
  ROLE_PERMISSIONS,
  type SupportTicket,
  UPLOADS_BANNERS_DIR,
  UPLOADS_SHOP_DIR,
  appendAuditLog,
  appendZipImport,
  computeDirSizeBytes,
  ensurePart3Dirs,
  findPersistedAdminSession,
  getRequestAdmin,
  guessImageMime,
  hashAdminToken,
  hashPasswordScrypt as adminHashPassword,
  inspectZipBuffer,
  isZipPathSafe,
  readAdminAccounts,
  readAuditLogs,
  readBackupIndex,
  readPlayers,
  readSupportTickets,
  readZipImports,
  removePersistedAdminSession,
  resolveConfinedBackupFile,
  resolveConfinedImageFile,
  revokePersistedSessionsForAdmin,
  roleHasPermission,
  savePersistedAdminSession,
  setRequestAdmin,
  signStatelessAdminToken,
  toPublicAdminAccount,
  touchPersistedAdminSession,
  validateImageMagic,
  validateModelMagic,
  verifyStatelessAdminToken,
  writeAdminAccounts,
  writeBackupIndex,
  writePlayers,
  writeSupportTickets,
} from './serverAdmin.ts';
import {
  type CarUpgradeConfig,
  DEFAULT_UPGRADE_POLICY,
  UPGRADE_PART_KEYS,
  type UpgradePartKey,
  type UpgradeProgressionPolicy,
  buildDefaultCarUpgradeConfig,
  computeDefaultMaxSpeedAfterUpgradesKmh,
  computeExpectedUpgradeGain,
  computeMaxUpgradeLevelForPosition,
  computeUpgradeStepCost,
  resolveCarMaxLevel,
  sanitizeUpgradePolicy,
} from './src/game/upgradeProgression.ts';
import { computeOrganizedGlbCarPrice } from './src/game/bulkProgression.ts';
import {
  generateUniqueUsername,
  isLegacyDefaultUsername,
  normalizeUsernameKey,
  validateUsernameFormat,
} from './src/game/usernameUtils.ts';
import {
  type UploadKind,
  checkGitHubStorageAccess,
  copyAssetFromLocalRepoData,
  fetchAssetFromGitHub,
  getRepoSyncStatus,
  restoreFromGitHubIfNeeded,
  scheduleDraftSyncToGitHub,
  seedFromRepoData,
  syncPublishedDataToGitHub,
} from './repoDataSync.ts';

interface WeatherSettings {
  preset: string;
  timeOfDay: number;
  rain: number;
  snow: number;
  fog: number;
  windSpeed: number;
  windAngle: number;
  trackTemp: number;
  cloudCover: number;
}

type MultiplayerMode =
  | 'quick_race'
  | 'ranked_race'
  | 'private_room'
  | 'friends'
  | 'circuit'
  | 'sprint'
  | 'time_trial'
  | 'championship';

const ALLOWED_MP_MODES = new Set<MultiplayerMode>([
  'quick_race',
  'ranked_race',
  'private_room',
  'friends',
  'circuit',
  'sprint',
  'time_trial',
  'championship',
]);

const DAILY_REWARDS_7DAY = [1000, 1500, 2000, 2500, 3500, 4500, 7500] as const;
const MP_POSITION_REWARDS: Record<number, number> = {
  1: 6000,
  2: 4500,
  3: 3500,
  4: 2500,
  5: 1500,
  6: 1500,
  7: 1500,
  8: 1500,
};

interface Member {
  id: string;
  playerKey: string;
  name: string;
  color: string;
  isHost: boolean;
  ready: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  cleanRace: boolean;
  lap: number;
  progress: number;
  rewardIssued: boolean;
  ws: WebSocket;
}

interface Room {
  roomId: string;
  roomName: string;
  mode: MultiplayerMode;
  isPrivate: boolean;
  hostId: string;
  trackId: string;
  trackName: string;
  customTrack: Record<string, unknown> | null;
  weather: WeatherSettings;
  laps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  countdownValue: number;
  raceStartTime: number | null;
  members: Map<string, Member>;
  countdownTimer: ReturnType<typeof setInterval> | null;
}

const DEFAULT_WEATHER: WeatherSettings = {
  preset: 'clear',
  timeOfDay: 13.5,
  rain: 0,
  snow: 0,
  fog: 0.08,
  windSpeed: 10,
  windAngle: 45,
  trackTemp: 34,
  cloudCover: 0.15,
};

const rooms = new Map<string, Room>();

function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const low = address.toLowerCase();
    if (low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) {
      return true;
    }
    if (low.startsWith('::ffff:')) {
      return isPrivateIp(low.slice(7));
    }
  }
  return false;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or private network URLs are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Private IP addresses are not allowed.');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname.');
  }
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw new Error('Target URL resolves to a restricted network address.');
    }
  }
  return parsed;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function serializeRoom(room: Room) {
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    mode: room.mode,
    isPrivate: room.isPrivate,
    hostId: room.hostId,
    trackId: room.trackId,
    trackName: room.trackName,
    customTrack: room.customTrack,
    weather: room.weather,
    laps: room.laps,
    status: room.status,
    countdownValue: room.countdownValue,
    raceStartTime: room.raceStartTime,
    members: Array.from(room.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color,
      isHost: m.isHost,
      ready: m.ready,
      finished: m.finished,
      finishTimeMs: m.finishTimeMs,
      lap: m.lap,
      progress: m.progress,
    })),
  };
}

function serializePublicRooms() {
  const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
  return Array.from(rooms.values())
    .filter((r) => !r.isPrivate)
    .map((r) => {
      const host = r.members.get(r.hostId);
      return {
        roomId: r.roomId,
        roomName: r.roomName,
        mode: r.mode,
        isPrivate: r.isPrivate,
        hostName: host?.name || 'Host',
        trackId: r.trackId,
        trackName: r.trackName,
        status: r.status,
        players: r.members.size,
        maxPlayers,
        laps: r.laps,
        weatherPreset: r.weather.preset,
      };
    })
    .sort((a, b) => {
      if (a.status === 'lobby' && b.status !== 'lobby') return -1;
      if (a.status !== 'lobby' && b.status === 'lobby') return 1;
      return b.players - a.players;
    });
}

function broadcast(room: Room, payload: Record<string, unknown>, excludeId?: string) {
  const raw = JSON.stringify(payload);
  for (const m of room.members.values()) {
    if (excludeId && m.id === excludeId) continue;
    if (m.ws.readyState === WebSocket.OPEN) {
      m.ws.send(raw);
    }
  }
}

function sanitizeString(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/[<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeColor(val: unknown): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val)) return val;
  return '#e11d2a';
}

function sanitizeWeather(input: unknown, fallback: WeatherSettings): WeatherSettings {
  if (!input || typeof input !== 'object') return fallback;
  const w = input as Record<string, unknown>;
  const clamp = (v: unknown, min: number, max: number, dflt: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.max(min, Math.min(max, n));
  };
  return {
    preset: sanitizeString(w.preset, fallback.preset, 24),
    timeOfDay: clamp(w.timeOfDay, 0, 24, fallback.timeOfDay),
    rain: clamp(w.rain, 0, 1, fallback.rain),
    snow: clamp(w.snow, 0, 1, fallback.snow),
    fog: clamp(w.fog, 0, 1, fallback.fog),
    windSpeed: clamp(w.windSpeed, 0, 100, fallback.windSpeed),
    windAngle: clamp(w.windAngle, 0, 360, fallback.windAngle),
    trackTemp: clamp(w.trackTemp, -10, 55, fallback.trackTemp),
    cloudCover: clamp(w.cloudCover, 0, 1, fallback.cloudCover),
  };
}

function sanitizeCustomTrack(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  const t = input as Record<string, unknown>;
  if (!Array.isArray(t.points) || t.points.length < 3 || t.points.length > 250) return null;
  const safePoints = t.points
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      const pp = p as Record<string, unknown>;
      const x = Number(pp.x);
      const y = Number(pp.y ?? 0);
      const z = Number(pp.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
      return {
        x: Math.max(-5000, Math.min(5000, x)),
        y: Math.max(-100, Math.min(400, y)),
        z: Math.max(-5000, Math.min(5000, z)),
      };
    })
    .filter((v): v is { x: number; y: number; z: number } => v !== null);
  if (safePoints.length < 3) return null;
  return {
    id: sanitizeString(t.id, 'custom-track', 64),
    name: sanitizeString(t.name, 'Imported Track', 64),
    country: sanitizeString(t.country, 'Shared Import', 40),
    biome: sanitizeString(t.biome, 'grandprix', 20),
    difficulty: sanitizeString(t.difficulty, 'Pro', 12),
    lengthKm: Number.isFinite(Number(t.lengthKm)) ? Number(t.lengthKm) : 2.2,
    turns: Number.isFinite(Number(t.turns)) ? Number(t.turns) : 10,
    elevationDelta: Number.isFinite(Number(t.elevationDelta)) ? Number(t.elevationDelta) : 0,
    roadWidth: Math.max(9, Math.min(20, Number(t.roadWidth) || 13.5)),
    defaultLaps: Math.max(1, Math.min(10, Number(t.defaultLaps) || 3)),
    baseGrip: Math.max(0.6, Math.min(1.2, Number(t.baseGrip) || 1.0)),
    recommendedWeather: sanitizeString(t.recommendedWeather, 'clear', 20),
    source: 'imported',
    sourceLabel: 'Host Shared Track',
    closed: true,
    points: safePoints,
    svgPath: typeof t.svgPath === 'string' ? t.svgPath.slice(0, 4000) : '',
  };
}

type ModelFormat = 'glb' | 'gltf' | 'obj' | 'stl';
type CarOwnershipMode = 'free' | 'purchasable' | 'restricted';

interface StoredCarCatalogItem {
  id: string;
  name: string;
  category: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  defaultColor: string;
  yawOffsetDeg: number;
  scale: number;
  topSpeed: number; // 1..10
  acceleration: number; // 1..10
  handling: number; // 1..10
  braking?: number; // 1..10
  powerHp?: number;
  torqueNm?: number;
  tireGrip?: number; // 1..10
  suspension?: number; // 1..10
  gearbox?: number; // 1..10
  baseTopSpeedKmh?: number;
  performanceRating?: number;
  vehicleNumber?: number;
  weightKg?: number;
  engineSpec?: string;
  price?: number;
  previousPrice?: number;
  priceUpdatedAt?: number;
  rarity?: string;
  stars?: number;
  ownershipMode?: CarOwnershipMode;
  isStarter?: boolean;
  fileHash?: string;
  manualOverride?: boolean;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
  upgradeConfig?: CarUpgradeConfig;
}

interface StoredMapCatalogItem {
  id: string;
  name: string;
  biome: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  modelScale: number;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
}

interface GameSettings {
  title: string;
  subtitle: string;
  defaultWeatherPreset: string;
  defaultLaps: number;
  defaultAiOpponents: number;
  allowWeatherChange: boolean;
  allowMultiplayer: boolean;
  builtinTracksEnabled: boolean;
  disabledBuiltinBiomes: string[];
  allowDamage: boolean;
  allowTraffic: boolean;
  allowCarCustomization: boolean;
  maxPlayersPerRoom: number;
  announcement: string;
  gameVersion?: string;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  featuredCarId?: string;
  defaultStarterCarId?: string;
  defaultNewPlayerCoins?: number;
  garageEnvironment?: string;
  logoUrl?: string;
  menuBackgroundUrl?: string;
  introEnabled?: boolean;
  notificationsEnabled?: boolean;
  defaultGraphicsQuality?: 'low' | 'medium' | 'high' | 'ultra';
  mobileControlsEnabled?: boolean;
  defaultSteeringMode?: 'buttons' | 'wheel' | 'tilt';
  defaultMasterVolume?: number;
  treeDensity?: number;
}

type EnvPropKind =
  | 'tree'
  | 'house'
  | 'shop'
  | 'banner'
  | 'nature'
  | 'environment'
  | 'building'
  | 'bridge'
  | 'tunnel'
  | 'mountain'
  | 'rock'
  | 'streetlight'
  | 'barrier'
  | 'sign'
  | 'spectator';

interface StoredPropCatalogItem {
  id: string;
  kind: EnvPropKind;
  subCategory?: string;
  name: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  scale: number;
  yawOffsetDeg: number;
  collision?: boolean;
  collisionEnabled?: boolean;
  collisionType?: 'solid' | 'flexible' | 'tree' | 'none';
  collisionShape?: 'auto' | 'box' | 'cylinder' | 'sphere' | 'trunk';
  collisionRadius?: number;
  collisionScale?: number;
  collisionOffsetX?: number;
  collisionOffsetZ?: number;
  lodLevel?: 'auto' | 'low' | 'medium' | 'high';
  density?: number;
  assignedBiomes?: string[];
  assignedCareerLevels?: number[];
  published: boolean;
  sourceLabel: string;
  createdAt: number;
}

interface StoredBannerItem {
  id: string;
  placement: string;
  title: string;
  description: string;
  imageFileName?: string;
  imageUrl?: string;
  startDate?: string;
  endDate?: string;
  active: boolean;
  published: boolean;
  order: number;
  createdAt: number;
}

interface StoredShopItem {
  id: string;
  name: string;
  description: string;
  category: string;
  thumbnailFileName?: string;
  thumbnailUrl?: string;
  linkedCarId?: string;
  coinPrice: number;
  diamondPrice: number;
  diamondEnabled: boolean;
  availability: 'available' | 'limited' | 'sold_out';
  stock: number | null;
  startDate?: string;
  expiryDate?: string;
  purchaseLimit: number | null;
  published: boolean;
  createdAt: number;
}

interface StoredCareerOverride {
  level: number;
  title?: string;
  trackId?: string;
  aiCount?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  weatherPreset?: string;
  timeOfDay?: number;
  rain?: number;
  fog?: number;
  windSpeed?: number;
  baseCoins?: number;
  rewardDiamonds?: number;
  objectiveText?: string;
  assignedAssets?: string[];
  disabled?: boolean;
  published?: boolean;
}

interface StoredWeatherOverride {
  dynamicWeatherEnabled: boolean;
  transitionSpeed: number;
  rainIntensityScale: number;
  fogDensityScale: number;
  windStrengthScale: number;
  visibilityScale: number;
  roadGripScale: number;
  wetEffectsScale: number;
  lightingIntensityScale: number;
}

interface StoredEconomyConfig {
  dailyRewards7Day: number[];
  mpPositionRewards: Record<number, number>;
  careerCleanRaceBonus: number;
  careerAllObjectivesBonus: number;
  careerFirstCompletionBonus: number;
  careerChampionshipBonus: number;
  openWorldDiscoverCoins: number;
  openWorldLandmarkCoins: number;
  openWorldDistanceCoins: number;
  openWorldCleanBonus: number;
  upgradePrices: Record<string, number>;
  customizationPrices: Record<string, number>;
  history: Array<{
    id: string;
    timestamp: number;
    actor: string;
    summary: string;
    snapshot: Omit<StoredEconomyConfig, 'history'>;
  }>;
}

interface StoredNewsItem {
  id: string;
  title: string;
  body: string;
  category: 'news' | 'event' | 'update' | 'maintenance';
  published: boolean;
  createdAt: number;
}

interface ServerCatalog {
  cars: StoredCarCatalogItem[];
  maps: StoredMapCatalogItem[];
  props: StoredPropCatalogItem[];
  banners: StoredBannerItem[];
  shopItems: StoredShopItem[];
  careerOverrides: Record<string, StoredCareerOverride>;
  weatherOverrides: StoredWeatherOverride;
  economyConfig: StoredEconomyConfig;
  upgradePolicy: UpgradeProgressionPolicy;
  news: StoredNewsItem[];
  settings: GameSettings;
  openWorldState?: OpenWorldStateRecord;
  worldPlacements?: WorldPlacementRecord[];
  worldDistributionConfig?: WorldDistributionConfigRecord;
  worldLayoutBackups?: WorldLayoutBackupRecord[];
  trafficConfig?: TrafficConfigRecord;
  adConfig?: Record<string, unknown>;
}

interface OpenWorldRoadCorridorRecord {
  id: string;
  label: string;
  kind: 'road' | 'highway' | 'bridge' | 'tunnel' | 'intersection' | 'runway' | 'exclusion';
  points: Array<{ x: number; z: number }>;
  halfWidth: number;
  clearance: number;
  source: 'builtin' | 'detected' | 'manual';
}

interface OpenWorldStateRecord {
  activeMapId: string;
  activeMapName: string;
  archivedMaps: Array<{
    id: string;
    mapId: string;
    name: string;
    archivedAt: number;
    archivedBy: string;
  }>;
  manualRoadCorridors: OpenWorldRoadCorridorRecord[];
  roadDetectionConfidence: 'high' | 'low';
  publishedAt: number | null;
  updatedAt: number;
}

interface WorldPlacementRecord {
  id: string;
  assetId: string;
  assetName: string;
  assetKind: string;
  assetUrl?: string;
  zone: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  scale: number;
  tintHex?: string;
  collisionEnabled: boolean;
  collisionRadius?: number;
  source: 'auto' | 'manual';
  locked?: boolean;
}

interface WorldDistributionConfigRecord {
  mode: 'automatic' | 'roadside-only' | 'nature-only' | 'manual';
  density: number;
  minSpacing: number;
  minSameModelDist: number;
  roadClearance: number;
  scaleMin: number;
  scaleMax: number;
  allowRotationVariety: boolean;
  allowTintVariety: boolean;
  enableResidential: boolean;
  enableCommercial: boolean;
  enableRoadside: boolean;
  enableForest: boolean;
  enableNature: boolean;
  seed: number;
  worldRadius: number;
}

interface WorldLayoutBackupRecord {
  id: string;
  label: string;
  createdAt: number;
  actor: string;
  placementCount: number;
  activeMapId: string;
  placements: WorldPlacementRecord[];
  distributionConfig: WorldDistributionConfigRecord;
  manualRoadCorridors: OpenWorldRoadCorridorRecord[];
}

interface TrafficConfigRecord {
  enabled: boolean;
  density: 'off' | 'low' | 'medium' | 'high';
  vehicleCount: number;
  speedMultiplier: number;
  spawnDistance: number;
  despawnDistance: number;
  enabledCarIds: string[];
  colorPalette: string[];
  allowMultiColorSameModel: boolean;
}

const DEFAULT_OPEN_WORLD_STATE_SERVER: OpenWorldStateRecord = {
  activeMapId: 'builtin',
  activeMapName: 'Built-in Dravyron Open World',
  archivedMaps: [],
  manualRoadCorridors: [],
  roadDetectionConfidence: 'high',
  publishedAt: null,
  updatedAt: 0,
};

const DEFAULT_WORLD_DIST_CONFIG_SERVER: WorldDistributionConfigRecord = {
  mode: 'automatic',
  density: 1.0,
  minSpacing: 12,
  minSameModelDist: 65,
  roadClearance: 6,
  scaleMin: 0.85,
  scaleMax: 1.25,
  allowRotationVariety: true,
  allowTintVariety: true,
  enableResidential: true,
  enableCommercial: true,
  enableRoadside: true,
  enableForest: true,
  enableNature: true,
  seed: 2027,
  worldRadius: 560,
};

const DEFAULT_TRAFFIC_CONFIG_SERVER: TrafficConfigRecord = {
  enabled: true,
  density: 'medium',
  vehicleCount: 64,
  speedMultiplier: 1.0,
  spawnDistance: 320,
  despawnDistance: 460,
  enabledCarIds: [],
  colorPalette: [
    '#f4f4f5',
    '#18181b',
    '#dc2626',
    '#2563eb',
    '#cbd5e1',
    '#eab308',
    '#16a34a',
    '#f97316',
  ],
  allowMultiColorSameModel: true,
};

const ALLOWED_CORRIDOR_KINDS = new Set([
  'road',
  'highway',
  'bridge',
  'tunnel',
  'intersection',
  'runway',
  'exclusion',
]);
const ALLOWED_TRAFFIC_DENSITIES = new Set(['off', 'low', 'medium', 'high']);
const ALLOWED_BUILDER_MODES = new Set(['automatic', 'roadside-only', 'nature-only', 'manual']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clampWorldNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeRoadCorridors(raw: unknown): OpenWorldRoadCorridorRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: OpenWorldRoadCorridorRecord[] = [];
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const ptsRaw = Array.isArray(obj.points) ? obj.points.slice(0, 64) : [];
    const points: Array<{ x: number; z: number }> = [];
    for (const pt of ptsRaw) {
      if (!pt || typeof pt !== 'object') continue;
      const p = pt as Record<string, unknown>;
      const x = Number(p.x);
      const z = Number(p.z);
      if (Number.isFinite(x) && Number.isFinite(z)) {
        points.push({ x: Math.max(-2000, Math.min(2000, x)), z: Math.max(-2000, Math.min(2000, z)) });
      }
    }
    if (points.length === 0) continue;
    const kind = ALLOWED_CORRIDOR_KINDS.has(String(obj.kind))
      ? (String(obj.kind) as OpenWorldRoadCorridorRecord['kind'])
      : 'road';
    const src =
      obj.source === 'builtin' || obj.source === 'detected' || obj.source === 'manual'
        ? obj.source
        : 'manual';
    out.push({
      id: sanitizeString(obj.id, `cor-${crypto.randomUUID().slice(0, 8)}`, 64),
      label: sanitizeString(obj.label, 'Road Corridor', 64),
      kind,
      points,
      halfWidth: clampWorldNum(obj.halfWidth, 10, 2, 120),
      clearance: clampWorldNum(obj.clearance, 6, 0, 60),
      source: src,
    });
  }
  return out;
}

function sanitizeWorldPlacements(raw: unknown): WorldPlacementRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: WorldPlacementRecord[] = [];
  for (const item of raw.slice(0, 3000)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const assetId = sanitizeString(obj.assetId, '', 80);
    if (!assetId) continue;
    const urlStr = typeof obj.assetUrl === 'string' && obj.assetUrl.startsWith('/api/files/')
      ? obj.assetUrl.slice(0, 220)
      : undefined;
    const tint = typeof obj.tintHex === 'string' && HEX_COLOR_RE.test(obj.tintHex) ? obj.tintHex : undefined;
    out.push({
      id: sanitizeString(obj.id, `wp-${crypto.randomUUID().slice(0, 8)}`, 64),
      assetId,
      assetName: sanitizeString(obj.assetName, 'Asset', 80),
      assetKind: sanitizeString(obj.assetKind, 'environment', 32),
      assetUrl: urlStr,
      zone: sanitizeString(obj.zone, 'custom', 24),
      x: clampWorldNum(obj.x, 0, -1500, 1500),
      y: clampWorldNum(obj.y, 0, -50, 250),
      z: clampWorldNum(obj.z, 0, -1500, 1500),
      rotationY: clampWorldNum(obj.rotationY, 0, -Math.PI * 4, Math.PI * 4),
      scale: clampWorldNum(obj.scale, 1, 0.1, 8),
      tintHex: tint,
      collisionEnabled: obj.collisionEnabled !== false,
      collisionRadius:
        obj.collisionRadius !== undefined ? clampWorldNum(obj.collisionRadius, 2, 0.2, 60) : undefined,
      source: obj.source === 'manual' ? 'manual' : 'auto',
      locked: obj.locked === true,
    });
  }
  return out;
}

function sanitizeWorldDistConfig(raw: unknown): WorldDistributionConfigRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const scaleMin = clampWorldNum(obj.scaleMin, DEFAULT_WORLD_DIST_CONFIG_SERVER.scaleMin, 0.3, 3.0);
  const scaleMax = clampWorldNum(obj.scaleMax, DEFAULT_WORLD_DIST_CONFIG_SERVER.scaleMax, scaleMin, 4.0);
  return {
    mode: ALLOWED_BUILDER_MODES.has(String(obj.mode))
      ? (String(obj.mode) as WorldDistributionConfigRecord['mode'])
      : 'automatic',
    density: clampWorldNum(obj.density, 1.0, 0.1, 2.0),
    minSpacing: clampWorldNum(obj.minSpacing, 12, 2, 80),
    minSameModelDist: clampWorldNum(obj.minSameModelDist, 65, 0, 400),
    roadClearance: clampWorldNum(obj.roadClearance, 6, 0, 40),
    scaleMin,
    scaleMax,
    allowRotationVariety: obj.allowRotationVariety !== false,
    allowTintVariety: obj.allowTintVariety !== false,
    enableResidential: obj.enableResidential !== false,
    enableCommercial: obj.enableCommercial !== false,
    enableRoadside: obj.enableRoadside !== false,
    enableForest: obj.enableForest !== false,
    enableNature: obj.enableNature !== false,
    seed: Math.floor(clampWorldNum(obj.seed, 2027, 1, 9999999)),
    worldRadius: clampWorldNum(obj.worldRadius, 560, 120, 680),
  };
}

function sanitizeTrafficConfig(raw: unknown): TrafficConfigRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const spawnDistance = clampWorldNum(obj.spawnDistance, 320, 80, 900);
  const despawnDistance = clampWorldNum(obj.despawnDistance, 460, spawnDistance + 40, 1200);
  const paletteRaw = Array.isArray(obj.colorPalette) ? obj.colorPalette : DEFAULT_TRAFFIC_CONFIG_SERVER.colorPalette;
  const colorPalette = paletteRaw
    .map((c) => (typeof c === 'string' && HEX_COLOR_RE.test(c) ? c.toLowerCase() : null))
    .filter((c): c is string => c !== null)
    .slice(0, 24);
  const enabledCarIds = Array.isArray(obj.enabledCarIds)
    ? obj.enabledCarIds
        .map((id) => sanitizeString(id, '', 80))
        .filter(Boolean)
        .slice(0, 100)
    : [];
  return {
    enabled: obj.enabled !== false,
    density: ALLOWED_TRAFFIC_DENSITIES.has(String(obj.density))
      ? (String(obj.density) as TrafficConfigRecord['density'])
      : 'medium',
    vehicleCount: Math.round(clampWorldNum(obj.vehicleCount, 64, 0, 280)),
    speedMultiplier: clampWorldNum(obj.speedMultiplier, 1.0, 0.3, 2.0),
    spawnDistance,
    despawnDistance,
    enabledCarIds,
    colorPalette: colorPalette.length > 0 ? colorPalette : [...DEFAULT_TRAFFIC_CONFIG_SERVER.colorPalette],
    allowMultiColorSameModel: obj.allowMultiColorSameModel !== false,
  };
}

interface AdminAuthRecord {
  salt: string;
  hash: string;
  createdAt: number;
}

const DATA_ROOT = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const UPLOADS_CARS_DIR = path.resolve(DATA_ROOT, 'uploads', 'cars');
const UPLOADS_MAPS_DIR = path.resolve(DATA_ROOT, 'uploads', 'maps');
const UPLOADS_PROPS_DIR = path.resolve(DATA_ROOT, 'uploads', 'props');
const CATALOG_FILE = path.resolve(DATA_ROOT, 'catalog.json');
const PUBLISHED_CATALOG_FILE = path.resolve(DATA_ROOT, 'published_catalog.json');
const PUBLISH_VERSIONS_DIR = path.resolve(DATA_ROOT, 'publish_versions');
const PUBLISH_INDEX_FILE = path.resolve(PUBLISH_VERSIONS_DIR, 'index.json');
const MAX_PUBLISH_VERSIONS = 50;

let broadcastCatalogPublished: (payload: Record<string, unknown>) => void = () => {};

interface ServerPublishedVersionMeta {
  version: number;
  versionTag: string;
  publishedAt: number;
  publishedBy: string;
  notes: string;
  summary: string[];
  checksum: string;
  sizeBytes: number;
  isRollback?: boolean;
  rolledBackFromVersion?: number;
  stats: {
    carsCount: number;
    mapsCount: number;
    propsCount: number;
    bannersCount: number;
    shopItemsCount: number;
    placementsCount: number;
    activeOpenWorldMapId: string;
  };
}

interface ServerPublishedRelease {
  meta: ServerPublishedVersionMeta;
  catalog: ServerCatalog;
}

function stableCatalogPayload(catalog: ServerCatalog): Record<string, unknown> {
  return {
    cars: catalog.cars,
    maps: catalog.maps,
    props: catalog.props,
    banners: catalog.banners,
    shopItems: catalog.shopItems,
    careerOverrides: catalog.careerOverrides,
    weatherOverrides: catalog.weatherOverrides,
    economyConfig: { ...catalog.economyConfig, history: [] },
    upgradePolicy: catalog.upgradePolicy,
    news: catalog.news,
    settings: catalog.settings,
    openWorldState: catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER,
    worldPlacements: catalog.worldPlacements ?? [],
    worldDistributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
    trafficConfig: catalog.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER,
    adConfig: catalog.adConfig ?? null,
  };
}

function computeCatalogChecksum(catalog: ServerCatalog): string {
  const canonical = JSON.stringify(stableCatalogPayload(catalog));
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

function computeSectionHash(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex').slice(0, 12);
}

function computePendingChanges(draft: ServerCatalog, live: ServerCatalog): string[] {
  const changes: string[] = [];
  if (computeSectionHash(draft.openWorldState) !== computeSectionHash(live.openWorldState)) {
    const mapName = draft.openWorldState?.activeMapName || 'Built-in Dravyron Open World';
    changes.push(`Open World map/roads updated (${mapName})`);
  }
  if (computeSectionHash(draft.worldPlacements) !== computeSectionHash(live.worldPlacements)) {
    changes.push(`World placements updated (${(draft.worldPlacements ?? []).length} objects)`);
  }
  if (computeSectionHash(draft.worldDistributionConfig) !== computeSectionHash(live.worldDistributionConfig)) {
    changes.push('World distribution rules updated');
  }
  if (computeSectionHash(draft.cars) !== computeSectionHash(live.cars)) {
    changes.push(`Vehicles updated (${draft.cars.length} cars in catalog)`);
  }
  if (computeSectionHash(draft.maps) !== computeSectionHash(live.maps)) {
    changes.push(`Tracks/Maps updated (${draft.maps.length} maps)`);
  }
  if (computeSectionHash(draft.props) !== computeSectionHash(live.props)) {
    changes.push(`Environment assets/props updated (${draft.props.length} props)`);
  }
  if (computeSectionHash(draft.banners) !== computeSectionHash(live.banners)) {
    changes.push(`Banners updated (${draft.banners.length} banners)`);
  }
  if (computeSectionHash(draft.shopItems) !== computeSectionHash(live.shopItems)) {
    changes.push(`Shop items updated (${draft.shopItems.length} items)`);
  }
  if (computeSectionHash(draft.trafficConfig) !== computeSectionHash(live.trafficConfig)) {
    const tc = draft.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER;
    changes.push(`AI Civilian Traffic updated (${tc.enabled ? tc.density : 'off'}, count=${tc.vehicleCount})`);
  }
  if (computeSectionHash(draft.weatherOverrides) !== computeSectionHash(live.weatherOverrides)) {
    changes.push('Environment & weather overrides updated');
  }
  if (computeSectionHash(draft.careerOverrides) !== computeSectionHash(live.careerOverrides)) {
    changes.push('Career mode configuration updated');
  }
  if (
    computeSectionHash({ ...draft.economyConfig, history: [] }) !==
    computeSectionHash({ ...live.economyConfig, history: [] })
  ) {
    changes.push('Economy & rewards updated');
  }
  if (computeSectionHash(draft.upgradePolicy) !== computeSectionHash(live.upgradePolicy)) {
    changes.push('Upgrade progression policy updated');
  }
  if (computeSectionHash(draft.news) !== computeSectionHash(live.news)) {
    changes.push(`News feed updated (${draft.news.length} posts)`);
  }
  if (computeSectionHash(draft.settings) !== computeSectionHash(live.settings)) {
    changes.push('Global game settings updated');
  }
  if (computeSectionHash(draft.adConfig) !== computeSectionHash(live.adConfig)) {
    changes.push('Advertising configuration (Android AdMob / Web) updated');
  }
  return changes;
}

function readPublishVersionIndex(): ServerPublishedVersionMeta[] {
  fs.mkdirSync(PUBLISH_VERSIONS_DIR, { recursive: true });
  try {
    if (!fs.existsSync(PUBLISH_INDEX_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(PUBLISH_INDEX_FILE, 'utf8'));
    return Array.isArray(parsed) ? (parsed as ServerPublishedVersionMeta[]) : [];
  } catch {
    return [];
  }
}

function writePublishVersionIndex(list: ServerPublishedVersionMeta[]): void {
  fs.mkdirSync(PUBLISH_VERSIONS_DIR, { recursive: true });
  const tmp = `${PUBLISH_INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list.slice(0, MAX_PUBLISH_VERSIONS), null, 2), 'utf8');
  fs.renameSync(tmp, PUBLISH_INDEX_FILE);
}

function resolveVersionSnapshotFile(version: number): string | null {
  if (!Number.isInteger(version) || version < 1 || version > 999999) return null;
  const target = path.resolve(PUBLISH_VERSIONS_DIR, `v${version}.json`);
  if (!target.startsWith(`${PUBLISH_VERSIONS_DIR}${path.sep}`)) return null;
  return target;
}

function buildVersionStats(catalog: ServerCatalog): ServerPublishedVersionMeta['stats'] {
  return {
    carsCount: catalog.cars.length,
    mapsCount: catalog.maps.length,
    propsCount: catalog.props.length,
    bannersCount: catalog.banners.length,
    shopItemsCount: catalog.shopItems.length,
    placementsCount: (catalog.worldPlacements ?? []).length,
    activeOpenWorldMapId: catalog.openWorldState?.activeMapId || 'builtin',
  };
}

function buildEmptyCatalogSnapshot(): ServerCatalog {
  return {
    cars: [],
    maps: [],
    props: [],
    banners: [],
    shopItems: [],
    careerOverrides: {},
    weatherOverrides: { ...DEFAULT_WEATHER_OVERRIDE },
    economyConfig: {
      ...DEFAULT_ECONOMY_CONFIG,
      dailyRewards7Day: [...DEFAULT_ECONOMY_CONFIG.dailyRewards7Day],
      mpPositionRewards: { ...DEFAULT_ECONOMY_CONFIG.mpPositionRewards },
      upgradePrices: { ...DEFAULT_ECONOMY_CONFIG.upgradePrices },
      customizationPrices: { ...DEFAULT_ECONOMY_CONFIG.customizationPrices },
      history: [],
    },
    upgradePolicy: sanitizeUpgradePolicy(DEFAULT_UPGRADE_POLICY),
    news: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function writePublishedReleaseAtomic(release: ServerPublishedRelease): number {
  fs.mkdirSync(PUBLISH_VERSIONS_DIR, { recursive: true });
  const raw = JSON.stringify(release, null, 2);
  const tmp = `${PUBLISHED_CATALOG_FILE}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, raw, 'utf8');
    fs.renameSync(tmp, PUBLISHED_CATALOG_FILE);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  return Buffer.byteLength(raw, 'utf8');
}

function readPublishedRelease(): ServerPublishedRelease {
  ensureDataDirs();
  fs.mkdirSync(PUBLISH_VERSIONS_DIR, { recursive: true });
  try {
    if (fs.existsSync(PUBLISHED_CATALOG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUBLISHED_CATALOG_FILE, 'utf8')) as Partial<ServerPublishedRelease>;
      if (parsed.meta && parsed.catalog && typeof parsed.catalog === 'object') {
        // Merge onto a clean empty baseline — NEVER bleed unpublished draft fields from catalog.json!
        const base = buildEmptyCatalogSnapshot();
        const cat = parsed.catalog as Partial<ServerCatalog>;
        return {
          meta: parsed.meta,
          catalog: {
            ...base,
            ...cat,
            cars: Array.isArray(cat.cars) ? cat.cars : [],
            maps: Array.isArray(cat.maps) ? cat.maps : [],
            props: Array.isArray(cat.props) ? cat.props : [],
            banners: Array.isArray(cat.banners) ? cat.banners : [],
            shopItems: Array.isArray(cat.shopItems) ? cat.shopItems : [],
            news: Array.isArray(cat.news) ? cat.news : [],
            settings: {
              ...base.settings,
              ...(cat.settings && typeof cat.settings === 'object' ? cat.settings : {}),
            },
            weatherOverrides: {
              ...base.weatherOverrides,
              ...(cat.weatherOverrides && typeof cat.weatherOverrides === 'object' ? cat.weatherOverrides : {}),
            },
            upgradePolicy: sanitizeUpgradePolicy(cat.upgradePolicy),
          },
        };
      }
    }
  } catch {
    // Fall through to safe initialization from current catalog
  }
  // First-time bootstrap: seed v1 live release directly from existing catalog.json so live game stays intact
  const initial = readCatalog();
  const checksum = computeCatalogChecksum(initial);
  const meta: ServerPublishedVersionMeta = {
    version: 1,
    versionTag: 'v1',
    publishedAt: Date.now(),
    publishedBy: 'system-bootstrap',
    notes: 'Initial live release baseline',
    summary: ['Initial game configuration baseline'],
    checksum,
    sizeBytes: 0,
    stats: buildVersionStats(initial),
  };
  const release: ServerPublishedRelease = { meta, catalog: initial };
  meta.sizeBytes = writePublishedReleaseAtomic(release);
  const snapFile = resolveVersionSnapshotFile(1);
  if (snapFile && !fs.existsSync(snapFile)) {
    fs.writeFileSync(snapFile, JSON.stringify(release, null, 2), 'utf8');
  }
  const idx = readPublishVersionIndex();
  if (idx.length === 0) {
    writePublishVersionIndex([meta]);
  }
  return release;
}

function buildPublishStatusSummary(draft: ServerCatalog, liveRelease: ServerPublishedRelease) {
  const versions = readPublishVersionIndex();
  const draftChecksum = computeCatalogChecksum(draft);
  const liveChecksum = computeCatalogChecksum(liveRelease.catalog);
  const pendingChanges = draftChecksum === liveChecksum ? [] : computePendingChanges(draft, liveRelease.catalog);
  const prev = versions.find((v) => v.version < liveRelease.meta.version) ?? null;
  return {
    currentVersion: liveRelease.meta.version,
    currentVersionTag: liveRelease.meta.versionTag,
    previousVersion: prev ? prev.version : null,
    previousVersionTag: prev ? prev.versionTag : null,
    publishedAt: liveRelease.meta.publishedAt,
    publishedBy: liveRelease.meta.publishedBy,
    hasUnpublishedChanges: draftChecksum !== liveChecksum,
    pendingChanges,
    draftChecksum,
    liveChecksum,
    versionsCount: versions.length,
  };
}

function checkConfinedAssetExists(baseDir: string, fileName: string, kind?: UploadKind): boolean {
  if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) return false;
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) return false;
  try {
    const st = fs.statSync(resolved);
    if (st.isFile() && st.size > 0) return true;
  } catch {
    // fall through to local repo-data recovery
  }
  if (kind && copyAssetFromLocalRepoData(DATA_ROOT, kind, fileName)) {
    try {
      const st = fs.statSync(resolved);
      return st.isFile() && st.size > 0;
    } catch {
      return false;
    }
  }
  return false;
}

async function ensurePublishedAssetsOnDiskAsync(draft: ServerCatalog): Promise<{ restored: string[]; stillMissing: Array<{ kind: UploadKind; id: string; name: string; fileName: string }> }> {
  const restored: string[] = [];
  const stillMissing: Array<{ kind: UploadKind; id: string; name: string; fileName: string }> = [];

  const targets: Array<{ kind: UploadKind; baseDir: string; id: string; name: string; fileName: string }> = [
    ...draft.cars.filter((c) => c.published).map((c) => ({ kind: 'cars' as const, baseDir: UPLOADS_CARS_DIR, id: c.id, name: c.name, fileName: c.fileName })),
    ...draft.maps.filter((m) => m.published).map((m) => ({ kind: 'maps' as const, baseDir: UPLOADS_MAPS_DIR, id: m.id, name: m.name, fileName: m.fileName })),
    ...draft.props.filter((p) => p.published).map((p) => ({ kind: 'props' as const, baseDir: UPLOADS_PROPS_DIR, id: p.id, name: p.name, fileName: p.fileName })),
  ];

  const activeOwId = draft.openWorldState?.activeMapId || 'builtin';
  if (activeOwId !== 'builtin') {
    const found = draft.maps.find((m) => m.id === activeOwId);
    if (found && !targets.some((t) => t.kind === 'maps' && t.id === found.id)) {
      targets.push({ kind: 'maps', baseDir: UPLOADS_MAPS_DIR, id: found.id, name: found.name, fileName: found.fileName });
    }
  }

  for (const t of targets) {
    if (checkConfinedAssetExists(t.baseDir, t.fileName, t.kind)) continue;
    const ok = await fetchAssetFromGitHub(DATA_ROOT, t.kind, t.fileName);
    if (ok && checkConfinedAssetExists(t.baseDir, t.fileName)) {
      restored.push(`${t.kind}/${t.name}`);
    } else {
      stillMissing.push({ kind: t.kind, id: t.id, name: t.name, fileName: t.fileName });
    }
  }
  return { restored, stillMissing };
}

function validateDraftForPublish(draft: ServerCatalog, liveCatalog: ServerCatalog) {
  const checks: Array<{ id: string; label: string; status: 'pass' | 'warn' | 'fail'; detail: string }> = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Settings check
  const titleOk = typeof draft.settings?.title === 'string' && draft.settings.title.trim().length >= 2;
  if (!titleOk) {
    errors.push('Global game title is empty or invalid.');
    checks.push({ id: 'settings', label: 'Game Settings', status: 'fail', detail: 'Title must be at least 2 characters.' });
  } else {
    checks.push({ id: 'settings', label: 'Game Settings', status: 'pass', detail: `Title "${draft.settings.title}" valid.` });
  }

  // 2. Cars binary integrity (auto-checks local repo-data/ if missing on ephemeral disk)
  const missingCars = draft.cars.filter((c) => c.published && !checkConfinedAssetExists(UPLOADS_CARS_DIR, c.fileName, 'cars'));
  if (missingCars.length > 0) {
    const sample = missingCars.map((c) => `${c.name} (${c.fileName || 'no file'})`).slice(0, 8).join(', ');
    errors.push(`${missingCars.length} published car model file(s) are missing or empty: ${sample}${missingCars.length > 8 ? ` (+${missingCars.length - 8} more)` : ''}`);
    checks.push({ id: 'cars', label: 'Vehicle Assets', status: 'fail', detail: `${missingCars.length} missing/empty car file(s) — use Repair Missing Files.` });
  } else {
    checks.push({ id: 'cars', label: 'Vehicle Assets', status: 'pass', detail: `${draft.cars.filter((c) => c.published).length} published vehicle(s) verified on disk.` });
  }

  // 3. Maps binary integrity
  const missingMaps = draft.maps.filter((m) => m.published && !checkConfinedAssetExists(UPLOADS_MAPS_DIR, m.fileName, 'maps'));
  if (missingMaps.length > 0) {
    errors.push(`${missingMaps.length} published track/map file(s) are missing or empty: ${missingMaps.map((m) => m.name).slice(0, 5).join(', ')}`);
    checks.push({ id: 'maps', label: 'Map & Track Assets', status: 'fail', detail: `${missingMaps.length} missing/empty map file(s).` });
  } else {
    checks.push({ id: 'maps', label: 'Map & Track Assets', status: 'pass', detail: `${draft.maps.filter((m) => m.published).length} published map(s) verified on disk.` });
  }

  // 4. Environment props binary integrity
  const missingProps = draft.props.filter((p) => p.published && !checkConfinedAssetExists(UPLOADS_PROPS_DIR, p.fileName, 'props'));
  if (missingProps.length > 0) {
    errors.push(`${missingProps.length} published environment prop file(s) are missing or empty: ${missingProps.map((p) => p.name).slice(0, 5).join(', ')}`);
    checks.push({ id: 'props', label: 'Environment Props', status: 'fail', detail: `${missingProps.length} missing/empty prop file(s).` });
  } else {
    checks.push({ id: 'props', label: 'Environment Props', status: 'pass', detail: `${draft.props.filter((p) => p.published).length} published prop(s) verified on disk.` });
  }

  // 5. Open World active map + placements validation
  const activeOwId = draft.openWorldState?.activeMapId || 'builtin';
  if (activeOwId !== 'builtin') {
    const found = draft.maps.find((m) => m.id === activeOwId);
    if (!found || !checkConfinedAssetExists(UPLOADS_MAPS_DIR, found.fileName, 'maps')) {
      errors.push(`Active Open World map "${activeOwId}" is missing from catalog or disk.`);
      checks.push({ id: 'open_world', label: 'Open World Map', status: 'fail', detail: 'Active custom map file missing.' });
    } else if (draft.openWorldState?.roadDetectionConfidence === 'low') {
      warnings.push('Custom Open World map has uncertain road detection — mark protected roads manually to avoid blocking lanes.');
      checks.push({ id: 'open_world', label: 'Open World Map', status: 'warn', detail: `Custom map "${found.name}" (manual road marking recommended).` });
    } else {
      checks.push({ id: 'open_world', label: 'Open World Map', status: 'pass', detail: `Custom map "${found.name}" ready.` });
    }
  } else {
    checks.push({ id: 'open_world', label: 'Open World Map', status: 'pass', detail: 'Built-in Dravyron Open World verified.' });
  }

  // 6. Placement coordinate bounds check
  const placements = draft.worldPlacements ?? [];
  const invalidPlacements = placements.filter(
    (p) => !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.scale) || p.scale <= 0 || Math.abs(p.x) > 1500 || Math.abs(p.z) > 1500
  );
  if (invalidPlacements.length > 0) {
    errors.push(`${invalidPlacements.length} Open World placement(s) have invalid coordinates or scale.`);
    checks.push({ id: 'placements', label: 'World Placements', status: 'fail', detail: `${invalidPlacements.length} invalid placement(s).` });
  } else {
    checks.push({ id: 'placements', label: 'World Placements', status: 'pass', detail: `${placements.length} placement(s) validated.` });
  }

  // 7. Traffic config check
  const tc = draft.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER;
  if (!Array.isArray(tc.colorPalette) || tc.colorPalette.length === 0) {
    errors.push('AI Civilian Traffic color palette must contain at least 1 valid color.');
    checks.push({ id: 'traffic', label: 'AI Civilian Traffic', status: 'fail', detail: 'Color palette empty.' });
  } else {
    checks.push({ id: 'traffic', label: 'AI Civilian Traffic', status: 'pass', detail: `${tc.enabled ? 'Enabled' : 'Disabled'} (${tc.density}, ${tc.vehicleCount} cars, ${tc.colorPalette.length} colors).` });
  }

  // 8. Advertising config check (strict production ID format check when live & not test mode)
  const adCfg = draft.adConfig as {
    android?: { enabled?: boolean; testMode?: boolean; appId?: string };
  } | undefined;
  if (adCfg?.android?.enabled && !adCfg.android.testMode) {
    const appId = String(adCfg.android.appId || '').trim();
    if (!/^ca-app-pub-\d{16}~\d{10}$/.test(appId)) {
      errors.push('Android AdMob is enabled in production mode without a valid App ID (ca-app-pub-...~...).');
      checks.push({ id: 'ads_android', label: 'Android AdMob', status: 'fail', detail: 'Invalid production App ID.' });
    } else if (appId.startsWith('ca-app-pub-3940256099942547')) {
      warnings.push('Android AdMob production mode is still using Google test App ID.');
      checks.push({ id: 'ads_android', label: 'Android AdMob', status: 'warn', detail: 'Using official test App ID.' });
    } else {
      checks.push({ id: 'ads_android', label: 'Android AdMob', status: 'pass', detail: 'Production App ID format valid.' });
    }
  } else {
    checks.push({
      id: 'ads_android',
      label: 'Android AdMob',
      status: 'pass',
      detail: adCfg?.android?.enabled ? 'Test mode active (safe for development).' : 'Disabled.',
    });
  }

  const pendingChanges = computePendingChanges(draft, liveCatalog);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks,
    pendingChanges,
  };
}
const ADMIN_AUTH_FILE = path.resolve(DATA_ROOT, 'admin.json');
const ECONOMY_FILE = path.resolve(DATA_ROOT, 'economy.json');
const LEADERBOARD_FILE = path.resolve(DATA_ROOT, 'leaderboard.json');
const MAX_UPLOAD_BYTES = 45 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_SLIDING_RENEW_THRESHOLD_MS = 12 * 60 * 60 * 1000;
const EPHEMERAL_SESSION_KEY = crypto.randomBytes(32);

function getSessionSigningKey(): Buffer {
  const envSecret = (process.env.ADMIN_SESSION_SECRET || '').trim();
  return envSecret
    ? crypto.createHash('sha256').update(envSecret).digest()
    : EPHEMERAL_SESSION_KEY;
}
const ALLOWED_BIOMES = new Set(['grandprix', 'alpine', 'coastal', 'desert', 'metro', 'forest']);
const ALLOWED_FORMATS = new Set<ModelFormat>(['glb', 'gltf', 'obj', 'stl']);
const ALLOWED_PROP_KINDS = new Set<EnvPropKind>([
  'tree', 'house', 'shop', 'banner', 'nature', 'environment', 'building',
  'bridge', 'tunnel', 'mountain', 'rock', 'streetlight', 'barrier', 'sign', 'spectator',
]);
const ALLOWED_BANNER_PLACEMENTS = new Set([
  'main_menu', 'career', 'multiplayer', 'daily_rewards', 'garage',
  'dealership', 'shop', 'events', 'loading', 'news',
]);
const ALLOWED_SHOP_CATEGORIES = new Set([
  'car', 'glb_vehicle', 'paint', 'decal', 'wheels', 'spoiler', 'body_kit',
  'neon', 'upgrade', 'vehicle_pack', 'seasonal', 'limited_cosmetic',
]);
const ALLOWED_OWNERSHIP_MODES = new Set<CarOwnershipMode>(['free', 'purchasable', 'restricted']);
const DEFAULT_WEATHER_OVERRIDE: StoredWeatherOverride = {
  dynamicWeatherEnabled: true,
  transitionSpeed: 1.0,
  rainIntensityScale: 1.0,
  fogDensityScale: 1.0,
  windStrengthScale: 1.0,
  visibilityScale: 1.0,
  roadGripScale: 1.0,
  wetEffectsScale: 1.0,
  lightingIntensityScale: 1.0,
};
const DEFAULT_ECONOMY_CONFIG: StoredEconomyConfig = {
  dailyRewards7Day: [1000, 1500, 2000, 2500, 3500, 4500, 7500],
  mpPositionRewards: { 1: 6000, 2: 4500, 3: 3500, 4: 2500, 5: 1500, 6: 1500, 7: 1500, 8: 1500 },
  careerCleanRaceBonus: 500,
  careerAllObjectivesBonus: 1000,
  careerFirstCompletionBonus: 2000,
  careerChampionshipBonus: 5000,
  openWorldDiscoverCoins: 500,
  openWorldLandmarkCoins: 1000,
  openWorldDistanceCoins: 2000,
  openWorldCleanBonus: 1000,
  upgradePrices: { engine: 2000, turbo: 3000, brakes: 1500, tires: 1000, suspension: 2000, gearbox: 2500, ecu: 3500 },
  customizationPrices: { paintStandard: 300, paintMetallic: 800, paintPremium: 1500, decal: 1000, wheels: 1500, spoiler: 2000, bodyKit: 4000, neon: 2500, plate: 500 },
  history: [],
};

interface DailyClaimHistoryItem {
  dateKey: string;
  day: number;
  coins: number;
  claimedAt: number;
}

interface PlayerDailyState {
  lastClaimDate: string | null;
  streak: number;
  history: DailyClaimHistoryItem[];
}

interface EconomyStore {
  daily: Record<string, PlayerDailyState>;
}

interface LeaderboardEntry {
  playerKey: string;
  name: string;
  wins: number;
  races: number;
  bestTimeMs: number | null;
  coinsEarned: number;
  lastUpdated: number;
}

interface PendingRewardToken {
  token: string;
  playerKey: string;
  position: number;
  baseCoins: number;
  cleanBonus: number;
  championshipBonus: number;
  totalCoins: number;
  finishTimeMs: number;
  roomId: string;
  mode: MultiplayerMode;
  expiresAt: number;
  consumed: boolean;
}

const issuedRewardTokens = new Map<string, PendingRewardToken>();

function getIstDateKey(nowMs = Date.now()): string {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  return new Date(nowMs + istOffsetMs).toISOString().slice(0, 10);
}

function getPreviousIstDateKey(nowMs = Date.now()): string {
  return getIstDateKey(nowMs - 24 * 60 * 60 * 1000);
}

function getMsUntilNextIstReset(nowMs = Date.now()): number {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const shifted = nowMs + istOffsetMs;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextMidnightShifted = (Math.floor(shifted / dayMs) + 1) * dayMs;
  return Math.max(0, nextMidnightShifted - shifted);
}

function sanitizePlayerKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned.length >= 6 ? cleaned : '';
}

function readEconomy(): EconomyStore {
  ensureDataDirs();
  try {
    if (!fs.existsSync(ECONOMY_FILE)) return { daily: {} };
    const raw = JSON.parse(fs.readFileSync(ECONOMY_FILE, 'utf8')) as Partial<EconomyStore>;
    return {
      daily: raw.daily && typeof raw.daily === 'object' ? raw.daily : {},
    };
  } catch {
    return { daily: {} };
  }
}

function writeEconomy(store: EconomyStore): void {
  ensureDataDirs();
  const tmpFile = `${ECONOMY_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, ECONOMY_FILE);
}

function readLeaderboard(): LeaderboardEntry[] {
  ensureDataDirs();
  try {
    if (!fs.existsSync(LEADERBOARD_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(LEADERBOARD_FILE, 'utf8')) as unknown;
    return Array.isArray(raw) ? (raw as LeaderboardEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLeaderboard(entries: LeaderboardEntry[]): void {
  ensureDataDirs();
  const tmpFile = `${LEADERBOARD_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(entries.slice(0, 200), null, 2), 'utf8');
  fs.renameSync(tmpFile, LEADERBOARD_FILE);
}

function recordMultiplayerLeaderboard(params: {
  playerKey: string;
  name: string;
  won: boolean;
  finishTimeMs: number;
  coinsEarned: number;
}): void {
  if (!params.playerKey) return;
  const list = readLeaderboard();
  const existing = list.find((e) => e.playerKey === params.playerKey);
  if (existing) {
    existing.name = sanitizeString(params.name, existing.name, 24);
    existing.races += 1;
    if (params.won) existing.wins += 1;
    existing.coinsEarned += params.coinsEarned;
    if (
      Number.isFinite(params.finishTimeMs) &&
      params.finishTimeMs > 0 &&
      (existing.bestTimeMs === null || params.finishTimeMs < existing.bestTimeMs)
    ) {
      existing.bestTimeMs = Math.round(params.finishTimeMs);
    }
    existing.lastUpdated = Date.now();
  } else {
    list.push({
      playerKey: params.playerKey,
      name: sanitizeString(params.name, 'Driver', 24),
      wins: params.won ? 1 : 0,
      races: 1,
      bestTimeMs: params.finishTimeMs > 0 ? Math.round(params.finishTimeMs) : null,
      coinsEarned: params.coinsEarned,
      lastUpdated: Date.now(),
    });
  }
  list.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if ((a.bestTimeMs ?? Infinity) !== (b.bestTimeMs ?? Infinity)) {
      return (a.bestTimeMs ?? Infinity) - (b.bestTimeMs ?? Infinity);
    }
    return b.races - a.races;
  });
  writeLeaderboard(list);
}

const DEFAULT_SETTINGS: GameSettings = {
  title: 'DRAVYRON RACING',
  subtitle: 'FEEL THE ROAD. OWN THE RACE.',
  defaultWeatherPreset: 'clear',
  defaultLaps: 3,
  defaultAiOpponents: 5,
  allowWeatherChange: true,
  allowMultiplayer: true,
  builtinTracksEnabled: true,
  disabledBuiltinBiomes: [],
  allowDamage: true,
  allowTraffic: true,
  allowCarCustomization: true,
  maxPlayersPerRoom: 8,
  announcement: '',
  gameVersion: '3.0.0',
  maintenanceMode: false,
  maintenanceMessage: 'Scheduled server maintenance is in progress. Please check back shortly.',
  featuredCarId: 'builtin-gt3',
  defaultStarterCarId: 'builtin-gt3',
  defaultNewPlayerCoins: 5000,
  garageEnvironment: 'luxury_showroom',
  logoUrl: '/logo.png',
  menuBackgroundUrl: '',
  introEnabled: true,
  notificationsEnabled: true,
  defaultGraphicsQuality: 'high',
  mobileControlsEnabled: true,
  defaultSteeringMode: 'buttons',
  defaultMasterVolume: 0.35,
  treeDensity: 1.0,
};

const adminSessions = new Map<string, AdminSessionInfo>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

let repoDataSeeded = false;

function ensureDataDirs(): void {
  fs.mkdirSync(UPLOADS_CARS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_MAPS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_PROPS_DIR, { recursive: true });
  ensurePart3Dirs();
  if (!repoDataSeeded) {
    repoDataSeeded = true;
    seedFromRepoData(DATA_ROOT);
  }
}

function readCatalog(): ServerCatalog {
  ensureDataDirs();
  const empty: ServerCatalog = {
    cars: [],
    maps: [],
    props: [],
    banners: [],
    shopItems: [],
    careerOverrides: {},
    weatherOverrides: { ...DEFAULT_WEATHER_OVERRIDE },
    economyConfig: {
      ...DEFAULT_ECONOMY_CONFIG,
      dailyRewards7Day: [...DEFAULT_ECONOMY_CONFIG.dailyRewards7Day],
      mpPositionRewards: { ...DEFAULT_ECONOMY_CONFIG.mpPositionRewards },
      upgradePrices: { ...DEFAULT_ECONOMY_CONFIG.upgradePrices },
      customizationPrices: { ...DEFAULT_ECONOMY_CONFIG.customizationPrices },
      history: [],
    },
    upgradePolicy: sanitizeUpgradePolicy(DEFAULT_UPGRADE_POLICY),
    news: [],
    settings: { ...DEFAULT_SETTINGS },
  };
  try {
    if (!fs.existsSync(CATALOG_FILE)) return empty;
    const raw = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as Partial<ServerCatalog>;
    return {
      cars: Array.isArray(raw.cars) ? raw.cars : [],
      maps: Array.isArray(raw.maps) ? raw.maps : [],
      props: Array.isArray(raw.props) ? raw.props : [],
      banners: Array.isArray(raw.banners) ? raw.banners : [],
      shopItems: Array.isArray(raw.shopItems) ? raw.shopItems : [],
      careerOverrides: raw.careerOverrides && typeof raw.careerOverrides === 'object' ? raw.careerOverrides : {},
      weatherOverrides: {
        ...DEFAULT_WEATHER_OVERRIDE,
        ...(raw.weatherOverrides && typeof raw.weatherOverrides === 'object' ? raw.weatherOverrides : {}),
      },
      economyConfig: {
        ...DEFAULT_ECONOMY_CONFIG,
        ...(raw.economyConfig && typeof raw.economyConfig === 'object' ? raw.economyConfig : {}),
        dailyRewards7Day:
          Array.isArray(raw.economyConfig?.dailyRewards7Day) && raw.economyConfig!.dailyRewards7Day.length === 7
            ? raw.economyConfig!.dailyRewards7Day
            : [...DEFAULT_ECONOMY_CONFIG.dailyRewards7Day],
        mpPositionRewards:
          raw.economyConfig?.mpPositionRewards && typeof raw.economyConfig.mpPositionRewards === 'object'
            ? { ...DEFAULT_ECONOMY_CONFIG.mpPositionRewards, ...raw.economyConfig.mpPositionRewards }
            : { ...DEFAULT_ECONOMY_CONFIG.mpPositionRewards },
        upgradePrices:
          raw.economyConfig?.upgradePrices && typeof raw.economyConfig.upgradePrices === 'object'
            ? { ...DEFAULT_ECONOMY_CONFIG.upgradePrices, ...raw.economyConfig.upgradePrices }
            : { ...DEFAULT_ECONOMY_CONFIG.upgradePrices },
        customizationPrices:
          raw.economyConfig?.customizationPrices && typeof raw.economyConfig.customizationPrices === 'object'
            ? { ...DEFAULT_ECONOMY_CONFIG.customizationPrices, ...raw.economyConfig.customizationPrices }
            : { ...DEFAULT_ECONOMY_CONFIG.customizationPrices },
        history: Array.isArray(raw.economyConfig?.history) ? raw.economyConfig!.history : [],
      },
      upgradePolicy: sanitizeUpgradePolicy(raw.upgradePolicy),
      news: Array.isArray(raw.news) ? raw.news : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
        disabledBuiltinBiomes: Array.isArray(raw.settings?.disabledBuiltinBiomes)
          ? raw.settings!.disabledBuiltinBiomes.filter((b) => typeof b === 'string' && ALLOWED_BIOMES.has(b))
          : [],
      },
      openWorldState: raw.openWorldState && typeof raw.openWorldState === 'object'
        ? {
            ...DEFAULT_OPEN_WORLD_STATE_SERVER,
            ...raw.openWorldState,
            archivedMaps: Array.isArray(raw.openWorldState.archivedMaps)
              ? raw.openWorldState.archivedMaps.slice(0, 50)
              : [],
            manualRoadCorridors: sanitizeRoadCorridors(raw.openWorldState.manualRoadCorridors),
            roadDetectionConfidence: raw.openWorldState.roadDetectionConfidence === 'low' ? 'low' : 'high',
          }
        : { ...DEFAULT_OPEN_WORLD_STATE_SERVER, archivedMaps: [], manualRoadCorridors: [] },
      worldPlacements: sanitizeWorldPlacements(raw.worldPlacements),
      worldDistributionConfig: sanitizeWorldDistConfig(raw.worldDistributionConfig),
      worldLayoutBackups: Array.isArray(raw.worldLayoutBackups)
        ? raw.worldLayoutBackups.slice(0, 20)
        : [],
      trafficConfig: sanitizeTrafficConfig(raw.trafficConfig),
      adConfig: raw.adConfig && typeof raw.adConfig === 'object' ? raw.adConfig : undefined,
    };
  } catch (err) {
    console.warn('[catalog] Failed to parse catalog.json, checking backup:', err instanceof Error ? err.message : err);
    try {
      const bakFile = `${CATALOG_FILE}.bak`;
      if (fs.existsSync(bakFile)) {
        const bakRaw = JSON.parse(fs.readFileSync(bakFile, 'utf8')) as Partial<ServerCatalog>;
        if (Array.isArray(bakRaw.cars)) {
          return {
            ...empty,
            ...bakRaw,
            cars: bakRaw.cars,
            maps: Array.isArray(bakRaw.maps) ? bakRaw.maps : [],
            props: Array.isArray(bakRaw.props) ? bakRaw.props : [],
            banners: Array.isArray(bakRaw.banners) ? bakRaw.banners : [],
            shopItems: Array.isArray(bakRaw.shopItems) ? bakRaw.shopItems : [],
            news: Array.isArray(bakRaw.news) ? bakRaw.news : [],
          };
        }
      }
    } catch {
      // fall back to empty
    }
    return empty;
  }
}

let serverReadyForAutoSync = false;

function collectSyncAssetsFromCatalog(catalog: ServerCatalog): Array<{ kind: UploadKind; fileName: string }> {
  return [
    ...catalog.cars.filter((c) => Boolean(c.fileName)).map((c) => ({ kind: 'cars' as const, fileName: c.fileName })),
    ...catalog.maps.filter((m) => Boolean(m.fileName)).map((m) => ({ kind: 'maps' as const, fileName: m.fileName })),
    ...catalog.props.filter((p) => Boolean(p.fileName)).map((p) => ({ kind: 'props' as const, fileName: p.fileName })),
    ...catalog.banners.filter((b) => Boolean(b.imageFileName)).map((b) => ({ kind: 'banners' as const, fileName: b.imageFileName! })),
    ...catalog.shopItems.filter((s) => Boolean(s.thumbnailFileName)).map((s) => ({ kind: 'shop' as const, fileName: s.thumbnailFileName! })),
  ];
}

function writeCatalog(catalog: ServerCatalog, opts?: { deferAutoSync?: boolean }): void {
  ensureDataDirs();
  const raw = JSON.stringify(catalog, null, 2);
  try {
    if (fs.existsSync(CATALOG_FILE)) {
      fs.copyFileSync(CATALOG_FILE, `${CATALOG_FILE}.bak`);
    }
  } catch {
    // ignore backup copy errors
  }
  const tmpFile = `${CATALOG_FILE}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmpFile, raw, 'utf8');
    fs.renameSync(tmpFile, CATALOG_FILE);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  if (serverReadyForAutoSync && !opts?.deferAutoSync) {
    scheduleDraftSyncToGitHub(() => {
      const latest = readCatalog();
      return {
        dataRoot: DATA_ROOT,
        versionTag: `draft-${latest.cars.length}cars`,
        reason: 'auto-save draft',
        assetFiles: collectSyncAssetsFromCatalog(latest),
      };
    }, 6_000);
  }
}

function readAdminAuthRecord(): AdminAuthRecord | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf8')) as Partial<AdminAuthRecord>;
    if (typeof raw.salt === 'string' && typeof raw.hash === 'string' && raw.salt && raw.hash) {
      return { salt: raw.salt, hash: raw.hash, createdAt: Number(raw.createdAt) || Date.now() };
    }
    return null;
  } catch {
    return null;
  }
}

function getEnvAdminPassword(): string {
  const v = process.env.ADMIN_PASSWORD;
  return typeof v === 'string' ? v.trim() : '';
}

function hashPasswordScrypt(password: string, saltHex: string): Buffer {
  return adminHashPassword(password, saltHex);
}

function authenticateAdminCredentials(
  usernameInput: string,
  password: string
): { adminId: string; username: string; role: AdminRole } | null {
  const envPw = getEnvAdminPassword();
  const cleanUser = usernameInput.trim().toLowerCase();

  // Check env super admin override
  if (envPw && (!cleanUser || cleanUser === 'admin' || cleanUser === 'superadmin')) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(envPw).digest();
    if (crypto.timingSafeEqual(a, b)) {
      return { adminId: 'env-super', username: 'SuperAdmin', role: 'super_admin' };
    }
  }

  // Check RBAC admin accounts
  const accounts = readAdminAccounts();
  if (cleanUser && accounts.length > 0) {
    const acc = accounts.find((u) => u.active && u.username.toLowerCase() === cleanUser);
    if (acc) {
      const computed = hashPasswordScrypt(password, acc.salt);
      const expected = Buffer.from(acc.hash, 'hex');
      if (computed.length === expected.length && crypto.timingSafeEqual(computed, expected)) {
        return { adminId: acc.id, username: acc.username, role: acc.role };
      }
      return null;
    }
  }

  // Check primary claimed admin password (acts as super_admin)
  const stored = readAdminAuthRecord();
  if (stored && (!cleanUser || cleanUser === 'admin' || cleanUser === 'superadmin')) {
    const computed = hashPasswordScrypt(password, stored.salt);
    const expected = Buffer.from(stored.hash, 'hex');
    if (computed.length === expected.length && crypto.timingSafeEqual(computed, expected)) {
      return { adminId: 'primary-super', username: 'SuperAdmin', role: 'super_admin' };
    }
  }

  return null;
}

function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPassword()) || readAdminAuthRecord() !== null || readAdminAccounts().length > 0;
}

const revokedTokenHashes = new Set<string>();

function isSessionIdentityStillValid(identity: { adminId: string }): boolean {
  if (identity.adminId === 'env-super') return Boolean(getEnvAdminPassword());
  if (identity.adminId === 'primary-super') return readAdminAuthRecord() !== null || Boolean(getEnvAdminPassword());
  const accounts = readAdminAccounts();
  return accounts.some((a) => a.id === identity.adminId && a.active);
}

function issueAdminSession(identity: { adminId: string; username: string; role: AdminRole }): AdminSessionInfo {
  const now = Date.now();
  for (const [k, v] of adminSessions.entries()) {
    if (v.expiresAt <= now) adminSessions.delete(k);
  }
  const expiresAt = now + SESSION_TTL_MS;
  const token = signStatelessAdminToken(
    {
      adminId: identity.adminId,
      username: identity.username,
      role: identity.role,
      createdAt: now,
      expiresAt,
    },
    getSessionSigningKey()
  );
  const session: AdminSessionInfo = {
    token,
    adminId: identity.adminId,
    username: identity.username,
    role: identity.role,
    createdAt: now,
    expiresAt,
  };
  adminSessions.set(token, session);
  try {
    savePersistedAdminSession(session);
  } catch (err) {
    console.warn('[auth] Could not persist admin session metadata:', err instanceof Error ? err.message : err);
  }
  return session;
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string') return null;
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

function getValidAdminSession(req: express.Request): AdminSessionInfo | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const tokenHash = hashAdminToken(token);
  if (revokedTokenHashes.has(tokenHash)) return null;

  const now = Date.now();
  let session: AdminSessionInfo | undefined = adminSessions.get(token);

  if (!session) {
    // Hydrate from server-side hashed session store (survives restarts/reloads)
    const persisted = findPersistedAdminSession(token, undefined, now);
    if (persisted) {
      session = {
        token,
        adminId: persisted.adminId,
        username: persisted.username,
        role: persisted.role,
        createdAt: persisted.createdAt,
        expiresAt: persisted.expiresAt,
      };
      adminSessions.set(token, session);
    } else {
      // Fall back to HMAC-signed stateless token check (survives container rebuilds when ADMIN_SESSION_SECRET is set)
      const verified = verifyStatelessAdminToken(token, getSessionSigningKey(), now);
      if (verified) {
        session = verified;
        adminSessions.set(token, session);
      }
    }
  }

  if (!session) return null;
  if (session.expiresAt <= now) {
    adminSessions.delete(token);
    removePersistedAdminSession(token);
    return null;
  }
  if (!isSessionIdentityStillValid(session)) {
    adminSessions.delete(token);
    removePersistedAdminSession(token);
    return null;
  }

  // Sliding expiration so long bulk upload/publish workflows don't mid-expire
  if (session.expiresAt - now < SESSION_SLIDING_RENEW_THRESHOLD_MS) {
    session.expiresAt = now + SESSION_TTL_MS;
    try {
      touchPersistedAdminSession(token, session.expiresAt, undefined, now);
    } catch {
      // non-fatal
    }
  }

  return session;
}

function isValidAdminRequest(req: express.Request): boolean {
  return getValidAdminSession(req) !== null;
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const session = getValidAdminSession(req);
  if (!session) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  setRequestAdmin(req, session);
  next();
}

function requirePerm(perm: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const session = getValidAdminSession(req);
    if (!session) {
      res.status(401).json({ error: 'Admin sign-in required.' });
      return;
    }
    if (!roleHasPermission(session.role, perm)) {
      res.status(403).json({ error: `Permission denied for role ${session.role} (${perm}).` });
      return;
    }
    setRequestAdmin(req, session);
    next();
  };
}

function isBannerCurrentlyActive(b: StoredBannerItem): boolean {
  if (!b.published || !b.active) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (b.startDate && b.startDate > today) return false;
  if (b.endDate && b.endDate < today) return false;
  return true;
}

function computeDashboardStats(catalog: ServerCatalog) {
  const players = Object.values(readPlayers());
  const now = Date.now();
  const activePlayers =
    Array.from(rooms.values()).reduce((sum, r) => sum + r.members.size, 0) +
    players.filter((p) => now - p.lastSeenAt < 15 * 60 * 1000).length;
  const leaderboard = readLeaderboard();
  const mpMatches = leaderboard.reduce((s, e) => s + e.races, 0);
  const completedRaces = players.reduce((s, p) => s + p.totalRaces, 0);
  const storageBytes = computeDirSizeBytes(path.resolve(DATA_ROOT, 'uploads'));
  return {
    registeredPlayers: players.length,
    activePlayers,
    totalVehicles: catalog.cars.length + 1,
    importedGlbModels: catalog.cars.filter((c) => c.format === 'glb' || c.format === 'gltf').length +
      catalog.props.filter((p) => p.format === 'glb' || p.format === 'gltf').length +
      catalog.maps.filter((m) => m.format === 'glb' || m.format === 'gltf').length,
    tracksCount: catalog.maps.length + 100,
    envAssetsCount: catalog.props.length,
    bannersCount: catalog.banners.length,
    shopItemsCount: catalog.shopItems.length,
    completedRaces,
    multiplayerMatches: mpMatches,
    storageBytes,
  };
}

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const existing = loginAttempts.get(ip);
  if (!existing || existing.resetAt <= now) {
    return true;
  }
  return existing.count < 10;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const existing = loginAttempts.get(ip);
  if (!existing || existing.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    existing.count += 1;
  }
}

function normalizeFormat(val: unknown): ModelFormat {
  const s = typeof val === 'string' ? val.trim().toLowerCase().replace(/^\./, '') : '';
  if (ALLOWED_FORMATS.has(s as ModelFormat)) return s as ModelFormat;
  return 'glb';
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function resolveConfinedFile(baseDir: string, fileName: string): string | null {
  if (!/^[a-f0-9-]{8,64}\.(glb|gltf|obj|stl)$/.test(fileName)) return null;
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function removeConfinedFile(baseDir: string, fileName: string): void {
  const target = resolveConfinedFile(baseDir, fileName);
  if (!target) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // ignore unlink failure
  }
}

function guessModelMime(fileName: string): string {
  const low = fileName.toLowerCase();
  if (low.endsWith('.glb')) return 'model/gltf-binary';
  if (low.endsWith('.gltf')) return 'model/gltf+json';
  return 'application/octet-stream';
}

function getNextCarUploadPosition(cars: StoredCarCatalogItem[]): number {
  let maxPos = 0;
  for (const c of cars) {
    const pos = Math.max(c.vehicleNumber ?? 0, c.upgradeConfig?.uploadPosition ?? 0);
    if (pos > maxPos) maxPos = pos;
  }
  return Math.max(maxPos, cars.length) + 1;
}

function ensureCarUpgradeConfig(
  c: StoredCarCatalogItem,
  fallbackPosition: number,
  policy: UpgradeProgressionPolicy
): CarUpgradeConfig {
  if (c.upgradeConfig && typeof c.upgradeConfig.maxLevel === 'number' && c.upgradeConfig.uploadPosition >= 1) {
    return c.upgradeConfig;
  }
  return buildDefaultCarUpgradeConfig(fallbackPosition, c.topSpeed ?? 7, policy, c.rarity);
}

function serializePublicCar(c: StoredCarCatalogItem, fallbackPos = 1, policy?: UpgradeProgressionPolicy) {
  const upgradeConfig = c.upgradeConfig
    ? c.upgradeConfig
    : buildDefaultCarUpgradeConfig(fallbackPos, c.topSpeed ?? 7, policy || DEFAULT_UPGRADE_POLICY, c.rarity);
  return {
    ...c,
    upgradeConfig,
    url: `/api/files/cars/${c.fileName}`,
  };
}

function serializePublicMap(m: StoredMapCatalogItem) {
  return {
    ...m,
    url: `/api/files/maps/${m.fileName}`,
  };
}

function serializePublicProp(p: StoredPropCatalogItem) {
  return {
    ...p,
    url: `/api/files/props/${p.fileName}`,
  };
}

async function fetchExternalBinarySafe(rawUrl: string, maxBytes = 30 * 1024 * 1024): Promise<{ buf: Buffer; hostname: string; contentType: string }> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let response: Response;
  try {
    response = await fetch(safeUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        Accept: 'model/gltf-binary, model/gltf+json, application/octet-stream, text/plain, */*',
        'User-Agent': 'ApexCircuitModelImporter/1.0',
      },
    });
  } finally {
    clearTimeout(timeout);
  }

  let redirects = 0;
  while (
    response.status >= 300 &&
    response.status < 400 &&
    response.headers.get('location') &&
    redirects < 2
  ) {
    const nextUrlRaw = new URL(response.headers.get('location')!, safeUrl.toString()).toString();
    const nextSafe = await assertSafePublicUrl(nextUrlRaw);
    const rc = new AbortController();
    const rt = setTimeout(() => rc.abort(), 16000);
    try {
      response = await fetch(nextSafe.toString(), {
        method: 'GET',
        signal: rc.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'ApexCircuitModelImporter/1.0' },
      });
    } finally {
      clearTimeout(rt);
    }
    redirects++;
  }

  if (!response.ok) {
    throw new Error(`Remote website responded with HTTP ${response.status}.`);
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`3D model exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw new Error(`3D model exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
  }
  if (buf.byteLength < 16) {
    throw new Error('Downloaded file is too small to be a valid 3D model.');
  }
  return {
    buf,
    hostname: safeUrl.hostname,
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

async function startServer() {
  ensureDataDirs();
  try {
    await restoreFromGitHubIfNeeded(DATA_ROOT);
  } catch (err) {
    console.warn('[repo-data] Startup restore error:', err instanceof Error ? err.message : err);
  }
  serverReadyForAutoSync = true;
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // =========================================================
  // Public Read-Only Game Catalog & Uploaded Model Serving
  // =========================================================
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, uptime: Math.round(process.uptime()), time: Date.now() });
  });

  app.get('/api/catalog/version', (_req, res) => {
    const live = readPublishedRelease();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      version: live.meta.version,
      versionTag: live.meta.versionTag,
      publishedAt: live.meta.publishedAt,
      publishedBy: live.meta.publishedBy,
      checksum: live.meta.checksum,
    });
  });

  function buildEnvAdConfigFallback(): Record<string, unknown> | undefined {
    const hasAnyEnv = Boolean(
      process.env.ADMOB_APP_ID ||
        process.env.ADMOB_BANNER_UNIT_ID ||
        process.env.ADMOB_ADAPTIVE_BANNER_UNIT_ID ||
        process.env.ADMOB_NATIVE_UNIT_ID ||
        process.env.ADMOB_INTERSTITIAL_UNIT_ID ||
        process.env.ADMOB_REWARDED_UNIT_ID ||
        process.env.ADMOB_APP_OPEN_UNIT_ID
    );
    if (!hasAnyEnv) return undefined;

    const androidTestMode = (process.env.ADMOB_TEST_MODE || '').trim().toLowerCase() !== 'false';
    const bannerUnit = (process.env.ADMOB_BANNER_UNIT_ID || '').trim();
    const adaptiveUnit = (process.env.ADMOB_ADAPTIVE_BANNER_UNIT_ID || '').trim() || bannerUnit;
    const nativeUnit = (process.env.ADMOB_NATIVE_UNIT_ID || '').trim();
    const interstitialUnit = (process.env.ADMOB_INTERSTITIAL_UNIT_ID || '').trim();
    const rewardedUnit = (process.env.ADMOB_REWARDED_UNIT_ID || '').trim();
    const appOpenUnit = (process.env.ADMOB_APP_OPEN_UNIT_ID || '').trim();

    return {
      android: {
        enabled: (process.env.ADMOB_ENABLED || '').trim().toLowerCase() === 'true',
        testMode: androidTestMode,
        appId: (process.env.ADMOB_APP_ID || '').trim() || 'ca-app-pub-3940256099942547~3347511713',
        maxAdContentRating: 'PG',
        tagForChildDirectedTreatment: false,
        tagForUnderAgeOfConsent: false,
        consentRequired: true,
        globalInterstitialCooldownSec: 120,
        maxInterstitialsPerSession: 6,
        placements: {
          app_open_loading: { id: 'app_open_loading', label: 'Game Opening (Loading Screen)', enabled: Boolean(appOpenUnit), format: 'app_open', allowedFormats: ['app_open'], adUnitId: appOpenUnit, cooldownSeconds: 240, frequencyInterval: 1 },
          main_menu_banner: { id: 'main_menu_banner', label: 'Main Menu (Bottom Banner)', enabled: Boolean(adaptiveUnit), format: 'adaptive_banner', allowedFormats: ['banner', 'adaptive_banner'], adUnitId: adaptiveUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          main_menu_native: { id: 'main_menu_native', label: 'Main Menu (Native Card)', enabled: false, format: 'native', allowedFormats: ['native'], adUnitId: nativeUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          garage_native: { id: 'garage_native', label: 'Garage (Dedicated Space)', enabled: Boolean(nativeUnit), format: 'native', allowedFormats: ['native', 'banner'], adUnitId: nativeUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          dealership_native: { id: 'dealership_native', label: 'Car Dealership (Separate Section)', enabled: Boolean(nativeUnit), format: 'native', allowedFormats: ['native', 'banner'], adUnitId: nativeUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          career_interstitial: { id: 'career_interstitial', label: 'Career Mode (After Level Completion)', enabled: Boolean(interstitialUnit), format: 'interstitial', allowedFormats: ['interstitial'], adUnitId: interstitialUnit, cooldownSeconds: 150, frequencyInterval: 2 },
          race_results_interstitial: { id: 'race_results_interstitial', label: 'Race Results (After Results Screen)', enabled: Boolean(interstitialUnit), format: 'interstitial', allowedFormats: ['interstitial'], adUnitId: interstitialUnit, cooldownSeconds: 120, frequencyInterval: 2 },
          pause_banner: { id: 'pause_banner', label: 'Pause Menu (Below Menu)', enabled: false, format: 'banner', allowedFormats: ['banner', 'adaptive_banner'], adUnitId: bannerUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          other_screens_banner: { id: 'other_screens_banner', label: 'Other Non-Gameplay Screens', enabled: false, format: 'adaptive_banner', allowedFormats: ['banner', 'adaptive_banner'], adUnitId: adaptiveUnit, cooldownSeconds: 0, frequencyInterval: 1 },
          rewarded_bonus: { id: 'rewarded_bonus', label: 'Rewarded Video (Watch Ad for Bonus)', enabled: Boolean(rewardedUnit), format: 'rewarded', allowedFormats: ['rewarded'], adUnitId: rewardedUnit, cooldownSeconds: 60, frequencyInterval: 1 },
        },
      },
      web: {
        enabled: false,
        provider: 'custom_none',
        publisherId: '',
        testMode: true,
        consentRequired: true,
        placements: {
          main_menu_banner: { enabled: false, slotId: '', label: 'Main Menu Web Banner' },
          garage_native: { enabled: false, slotId: '', label: 'Garage Web Native Slot' },
          dealership_native: { enabled: false, slotId: '', label: 'Dealership Web Native Slot' },
          pause_banner: { enabled: false, slotId: '', label: 'Pause Menu Web Banner' },
        },
      },
      reward: {
        enabled: true,
        rewardType: 'coins',
        rewardAmount: 1500,
        cooldownSeconds: 60,
        dailyCap: 10,
        label: 'Watch Ad for +1,500 Coins',
      },
      updatedAt: 0,
    };
  }

  app.get('/api/catalog', (_req, res) => {
    // Serves ONLY the globally published release — never unpublished Admin drafts!
    const liveRelease = readPublishedRelease();
    const catalog = liveRelease.catalog;
    const { history: _omitHistory, ...publicEconomy } = catalog.economyConfig;
    const orderedIds = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.id);
    const posMap = new Map<string, number>();
    orderedIds.forEach((id, i) => posMap.set(id, i + 1));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      cars: catalog.cars
        .filter((c) => c.published)
        .map((c) => serializePublicCar(c, posMap.get(c.id) || 1, catalog.upgradePolicy)),
      maps: catalog.maps.filter((m) => m.published).map(serializePublicMap),
      props: catalog.props.filter((p) => p.published).map(serializePublicProp),
      banners: catalog.banners.filter(isBannerCurrentlyActive).sort((a, b) => a.order - b.order),
      shopItems: catalog.shopItems.filter((s) => s.published),
      careerOverrides: catalog.careerOverrides,
      weatherOverrides: catalog.weatherOverrides,
      economyConfig: publicEconomy,
      upgradePolicy: catalog.upgradePolicy,
      news: catalog.news.filter((n) => n.published).sort((a, b) => b.createdAt - a.createdAt),
      settings: catalog.settings,
      openWorldState: catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER,
      worldPlacements: catalog.worldPlacements ?? [],
      worldDistributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
      trafficConfig: catalog.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER,
      adConfig: catalog.adConfig ?? buildEnvAdConfigFallback(),
      publishMeta: {
        version: liveRelease.meta.version,
        versionTag: liveRelease.meta.versionTag,
        publishedAt: liveRelease.meta.publishedAt,
        publishedBy: liveRelease.meta.publishedBy,
        checksum: liveRelease.meta.checksum,
      },
    });
  });

  app.get('/api/files/:kind/:filename', async (req, res) => {
    const kind = req.params.kind;
    const filename = req.params.filename;
    if (kind === 'banners' || kind === 'shop') {
      const imgDir = kind === 'banners' ? UPLOADS_BANNERS_DIR : UPLOADS_SHOP_DIR;
      let target = resolveConfinedImageFile(imgDir, filename);
      if (target && !fs.existsSync(target)) {
        await fetchAssetFromGitHub(DATA_ROOT, kind, filename);
      }
      if (!target || !fs.existsSync(target)) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', guessImageMime(filename));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(target);
      return;
    }
    const baseDir =
      kind === 'cars'
        ? UPLOADS_CARS_DIR
        : kind === 'maps'
          ? UPLOADS_MAPS_DIR
          : kind === 'props'
            ? UPLOADS_PROPS_DIR
            : null;
    if (!baseDir) {
      res.status(404).end();
      return;
    }
    const target = resolveConfinedFile(baseDir, filename);
    if (target && !fs.existsSync(target)) {
      await fetchAssetFromGitHub(DATA_ROOT, kind as UploadKind, filename);
    }
    if (!target || !fs.existsSync(target)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', guessModelMime(filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(target);
  });

  function buildTakenUsernameSet(
    players: Record<string, PlayerDirectoryEntry>,
    excludePlayerKey?: string
  ): Set<string> {
    const taken = new Set<string>();
    for (const [k, entry] of Object.entries(players)) {
      if (excludePlayerKey && k === excludePlayerKey) continue;
      const norm = normalizeUsernameKey(entry?.playerName);
      if (norm) taken.add(norm);
    }
    return taken;
  }

  function resolveSafePlayerName(
    players: Record<string, PlayerDirectoryEntry>,
    playerKey: string,
    incomingRaw: unknown,
    existingName?: string
  ): string {
    const taken = buildTakenUsernameSet(players, playerKey);
    const incomingCheck =
      typeof incomingRaw === 'string' && incomingRaw.trim()
        ? validateUsernameFormat(incomingRaw)
        : null;
    if (
      incomingCheck?.valid &&
      !isLegacyDefaultUsername(incomingCheck.sanitized) &&
      !taken.has(normalizeUsernameKey(incomingCheck.sanitized))
    ) {
      return incomingCheck.sanitized;
    }
    const existingCheck =
      typeof existingName === 'string' && existingName.trim()
        ? validateUsernameFormat(existingName)
        : null;
    if (
      existingCheck?.valid &&
      !isLegacyDefaultUsername(existingCheck.sanitized) &&
      !taken.has(normalizeUsernameKey(existingCheck.sanitized))
    ) {
      return existingCheck.sanitized;
    }
    return generateUniqueUsername(taken);
  }

  // =========================================================
  // Public Unique Username Verification, Generation & Claiming
  // =========================================================
  app.get('/api/players/username/check', (req, res) => {
    const rawName = String(req.query?.name || '');
    const playerKey = sanitizePlayerKey(req.query?.playerKey);
    const check = validateUsernameFormat(rawName);
    if (!check.valid) {
      res.json({
        valid: false,
        available: false,
        sanitized: check.sanitized,
        error: check.error,
      });
      return;
    }
    const players = readPlayers();
    const taken = buildTakenUsernameSet(players, playerKey || undefined);
    const isTaken = taken.has(normalizeUsernameKey(check.sanitized));
    res.json({
      valid: true,
      available: !isTaken,
      sanitized: check.sanitized,
      error: isTaken ? 'That username is already taken.' : null,
    });
  });

  app.post('/api/players/username/generate', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!playerKey) {
      res.status(400).json({ error: 'Valid playerKey is required.' });
      return;
    }
    const players = readPlayers();
    const existing = players[playerKey];
    const resolvedName = resolveSafePlayerName(
      players,
      playerKey,
      req.body?.currentName,
      existing?.playerName
    );
    if (existing) {
      if (existing.playerName !== resolvedName) {
        players[playerKey] = {
          ...existing,
          playerName: resolvedName,
          lastSeenAt: Date.now(),
        };
        writePlayers(players);
      }
    } else {
      players[playerKey] = {
        playerKey,
        playerName: resolvedName,
        level: 1,
        xp: 0,
        credits: 15000,
        diamonds: 120,
        totalRaces: 0,
        wins: 0,
        careerCompleted: 0,
        ownedCarIds: [],
        achievementsCount: 0,
        cleanRacesCount: 0,
        totalCoinsEarned: 15000,
        totalCoinsSpent: 0,
        status: 'active',
        lastSeenAt: Date.now(),
        perCarUpgrades: {},
        upgradeHistory: [],
        processedUpgradeTxIds: [],
      };
      writePlayers(players);
    }
    res.json({ ok: true, playerName: resolvedName });
  });

  app.post('/api/players/username/claim', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!playerKey) {
      res.status(400).json({ error: 'Valid playerKey is required.' });
      return;
    }
    const check = validateUsernameFormat(String(req.body?.desiredName || ''));
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Invalid username format.' });
      return;
    }
    const players = readPlayers();
    const taken = buildTakenUsernameSet(players, playerKey);
    if (taken.has(normalizeUsernameKey(check.sanitized))) {
      res.status(409).json({
        error: 'That username is already taken. Please choose another.',
      });
      return;
    }
    const existing = players[playerKey];
    if (existing) {
      players[playerKey] = {
        ...existing,
        playerName: check.sanitized,
        lastSeenAt: Date.now(),
      };
    } else {
      players[playerKey] = {
        playerKey,
        playerName: check.sanitized,
        level: 1,
        xp: 0,
        credits: 15000,
        diamonds: 120,
        totalRaces: 0,
        wins: 0,
        careerCompleted: 0,
        ownedCarIds: [],
        achievementsCount: 0,
        cleanRacesCount: 0,
        totalCoinsEarned: 15000,
        totalCoinsSpent: 0,
        status: 'active',
        lastSeenAt: Date.now(),
        perCarUpgrades: {},
        upgradeHistory: [],
        processedUpgradeTxIds: [],
      };
    }
    writePlayers(players);
    res.json({ ok: true, playerName: check.sanitized });
  });

  // =========================================================
  // Public Player Sync, Shop Purchase Validation & Support Tickets
  // =========================================================
  app.post('/api/player/sync', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!playerKey) {
      res.status(400).json({ error: 'Valid playerKey is required.' });
      return;
    }
    const players = readPlayers();
    const existing = players[playerKey];
    const resolvedPlayerName = resolveSafePlayerName(
      players,
      playerKey,
      req.body?.playerName,
      existing?.playerName
    );
    const earned = Math.max(0, Math.round(Number(req.body?.totalCoinsEarned) || 0));
    const credits = Math.max(0, Math.round(Number(req.body?.credits) || 0));
    const totalRaces = Math.max(0, Math.round(Number(req.body?.totalRaces) || 0));
    const suspicious = credits > 5_000_000 && totalRaces < 5;
    const mergedUpgrades: Record<string, Record<string, number>> = {
      ...(existing?.perCarUpgrades || {}),
    };
    if (req.body?.perCarUpgrades && typeof req.body.perCarUpgrades === 'object') {
      for (const [cid, upg] of Object.entries(req.body.perCarUpgrades as Record<string, unknown>)) {
        if (!upg || typeof upg !== 'object') continue;
        const safeCid = sanitizeString(cid, '', 64);
        if (!safeCid) continue;
        const curMap = { ...(mergedUpgrades[safeCid] || {}) };
        for (const k of UPGRADE_PART_KEYS) {
          const incoming = Math.round(Number((upg as Record<string, unknown>)[k]) || 1);
          const safeIn = Math.max(1, Math.min(60, incoming));
          curMap[k] = Math.max(curMap[k] ?? 1, safeIn);
        }
        mergedUpgrades[safeCid] = curMap;
      }
    }
    players[playerKey] = {
      playerKey,
      playerName: resolvedPlayerName,
      level: Math.max(1, Math.min(200, Math.round(Number(req.body?.level) || 1))),
      xp: Math.max(0, Math.round(Number(req.body?.xp) || 0)),
      credits,
      diamonds: Math.max(0, Math.round(Number(req.body?.diamonds) || 0)),
      totalRaces,
      wins: Math.max(0, Math.round(Number(req.body?.wins) || 0)),
      careerCompleted: Math.max(0, Math.min(100, Math.round(Number(req.body?.careerCompleted) || 0))),
      ownedCarIds: Array.isArray(req.body?.ownedCarIds)
        ? req.body.ownedCarIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 120)
        : existing?.ownedCarIds || [],
      achievementsCount: Math.max(0, Math.round(Number(req.body?.achievementsCount) || 0)),
      cleanRacesCount: Math.max(0, Math.round(Number(req.body?.cleanRacesCount) || 0)),
      totalCoinsEarned: earned,
      totalCoinsSpent: Math.max(0, Math.round(Number(req.body?.totalCoinsSpent) || 0)),
      status: existing?.status || 'active',
      restrictionReason: existing?.restrictionReason,
      suspiciousFlag: suspicious || existing?.suspiciousFlag,
      lastSeenAt: Date.now(),
      recentRaceSummary: sanitizeString(req.body?.recentRaceSummary, existing?.recentRaceSummary || '', 80),
      perCarUpgrades: mergedUpgrades,
      upgradeHistory: existing?.upgradeHistory || [],
      processedUpgradeTxIds: existing?.processedUpgradeTxIds || [],
    };
    writePlayers(players);
    res.json({
      ok: true,
      playerName: resolvedPlayerName,
      status: players[playerKey].status,
      restrictionReason: players[playerKey].restrictionReason,
      perCarUpgrades: players[playerKey].perCarUpgrades,
    });
  });

  const UPGRADE_RECEIPT_CACHE = new Map<string, Record<string, unknown>>();

  app.post('/api/upgrades/purchase', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    const carId = sanitizeString(req.body?.carId, '', 64);
    const partRaw = String(req.body?.part || '') as UpgradePartKey;
    const txId = sanitizeString(req.body?.txId, '', 96);
    if (!playerKey || !carId || !UPGRADE_PART_KEYS.includes(partRaw) || !txId || txId.length < 6) {
      res.status(400).json({ error: 'Invalid upgrade purchase request.' });
      return;
    }

    const receiptKey = `${playerKey}:${txId}`;
    const cachedReceipt = UPGRADE_RECEIPT_CACHE.get(receiptKey);
    if (cachedReceipt) {
      res.json({ ...cachedReceipt, duplicate: true, costCharged: 0 });
      return;
    }

    const catalog = readPublishedRelease().catalog;
    const orderedIds = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.id);
    const posIdx = orderedIds.indexOf(carId);
    const car = catalog.cars.find((c) => c.id === carId);
    if (!car) {
      res.status(404).json({ error: 'Vehicle not found in published catalog.' });
      return;
    }
    const carWithConfig = {
      ...car,
      upgradeConfig: ensureCarUpgradeConfig(car, posIdx >= 0 ? posIdx + 1 : 1, catalog.upgradePolicy),
    };

    const effectiveCredits = Number.isFinite(Number(req.body?.clientCredits))
      ? Math.max(0, Math.floor(Number(req.body.clientCredits)))
      : 0;
    const requestedCurrentLv = Number(req.body?.currentLevel);
    const currentLevel = Number.isFinite(requestedCurrentLv)
      ? Math.max(1, Math.min(60, Math.floor(requestedCurrentLv)))
      : 1;

    const maxLevel = resolveCarMaxLevel(carWithConfig, partRaw, catalog.upgradePolicy);
    if (currentLevel >= maxLevel) {
      res.status(409).json({
        error: `MAX LEVEL (${maxLevel}) already reached for ${partRaw.toUpperCase()}.`,
        maxLevel,
        currentLevel,
      });
      return;
    }

    const cost = computeUpgradeStepCost(currentLevel, partRaw, carWithConfig, catalog.upgradePolicy);
    if (effectiveCredits < cost) {
      res.status(409).json({
        error: `Insufficient coins. Need ${cost.toLocaleString()} coins.`,
        required: cost,
        creditsRemaining: effectiveCredits,
      });
      return;
    }

    const newLevel = currentLevel + 1;
    const nextCredits = effectiveCredits - cost;
    const payload = {
      ok: true,
      duplicate: false,
      receiptId: txId,
      carId,
      part: partRaw,
      fromLevel: currentLevel,
      newLevel,
      maxLevel,
      costCharged: cost,
      creditsRemaining: nextCredits,
      upgrades: { [partRaw]: newLevel },
      expectedGain: computeExpectedUpgradeGain(partRaw, carWithConfig, catalog.upgradePolicy),
    };
    if (UPGRADE_RECEIPT_CACHE.size > 2000) {
      const firstKey = UPGRADE_RECEIPT_CACHE.keys().next().value;
      if (firstKey) UPGRADE_RECEIPT_CACHE.delete(firstKey);
    }
    UPGRADE_RECEIPT_CACHE.set(receiptKey, payload);
    res.json(payload);
  });

  app.post('/api/shop/purchase', (req, res) => {
    const itemId = sanitizeString(req.body?.itemId, '', 64);
    const currency = req.body?.currency === 'diamonds' ? 'diamonds' : 'coins';
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!itemId || !playerKey) {
      res.status(400).json({ error: 'Invalid purchase request.' });
      return;
    }
    const catalog = readCatalog();
    const item = catalog.shopItems.find((s) => s.id === itemId && s.published);
    if (!item) {
      res.status(404).json({ error: 'Shop item not found or unavailable.' });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    if (item.startDate && item.startDate > today) {
      res.status(409).json({ error: 'This item is not yet available.' });
      return;
    }
    if (item.expiryDate && item.expiryDate < today) {
      res.status(409).json({ error: 'This limited-time item has expired.' });
      return;
    }
    if (item.availability === 'sold_out' || (item.stock !== null && item.stock <= 0)) {
      res.status(409).json({ error: 'This item is sold out.' });
      return;
    }
    if (currency === 'diamonds' && !item.diamondEnabled) {
      res.status(400).json({ error: 'Diamond purchase is not enabled for this item.' });
      return;
    }
    const price = currency === 'diamonds' ? item.diamondPrice : item.coinPrice;
    if (item.stock !== null) {
      item.stock = Math.max(0, item.stock - 1);
      if (item.stock === 0) item.availability = 'sold_out';
      writeCatalog(catalog);
    }
    res.json({
      ok: true,
      receiptId: `rcpt-${crypto.randomUUID().slice(0, 12)}`,
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      linkedCarId: item.linkedCarId || null,
      currency,
      priceCharged: price,
      stockRemaining: item.stock,
    });
  });

  app.post('/api/support/ticket', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey) || 'guest';
    const playerName = sanitizeString(req.body?.playerName, 'Driver', 32);
    const subject = sanitizeString(req.body?.subject, '', 96);
    const message = sanitizeString(req.body?.message, '', 800);
    const catRaw = String(req.body?.category || 'bug');
    const category: SupportTicket['category'] = ['bug', 'account', 'economy', 'multiplayer', 'suggestion'].includes(catRaw)
      ? (catRaw as SupportTicket['category'])
      : 'bug';
    if (!subject || !message) {
      res.status(400).json({ error: 'Please include both a subject and message.' });
      return;
    }
    const tickets = readSupportTickets();
    const ticket: SupportTicket = {
      id: `tkt-${crypto.randomUUID().slice(0, 10)}`,
      playerKey,
      playerName,
      subject,
      category,
      message,
      status: 'open',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    tickets.unshift(ticket);
    writeSupportTickets(tickets);
    res.status(201).json({ ok: true, ticket });
  });

  // =========================================================
  // Admin Authentication (RBAC + Env Super Admin + One-Time Claim)
  // =========================================================
  app.get('/api/admin/status', (req, res) => {
    const session = getValidAdminSession(req);
    res.json({
      configured: isAdminConfigured(),
      usesEnvSecret: Boolean(getEnvAdminPassword()),
      authenticated: Boolean(session),
      username: session?.username || null,
      role: session?.role || null,
      permissions: session ? ROLE_PERMISSIONS[session.role] : [],
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    if (getEnvAdminPassword()) {
      res.status(409).json({ error: 'Admin password is managed by server environment configuration.' });
      return;
    }
    if (readAdminAuthRecord() !== null) {
      res.status(409).json({ error: 'Admin account is already claimed. Please sign in.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(password, salt).toString('hex');
    ensureDataDirs();
    const record: AdminAuthRecord = { salt, hash, createdAt: Date.now() };
    try {
      fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), { encoding: 'utf8', flag: 'wx' });
    } catch {
      res.status(409).json({ error: 'Admin account was already configured.' });
      return;
    }
    const session = issueAdminSession({ adminId: 'primary-super', username: 'SuperAdmin', role: 'super_admin' });
    appendAuditLog({
      actor: session.username,
      role: session.role,
      action: 'admin.setup',
      target: 'primary-super',
      details: 'Initial Super Admin account claimed.',
    });
    res.status(201).json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      username: session.username,
      role: session.role,
      permissions: ROLE_PERMISSIONS[session.role],
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkLoginRateLimit(ip)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes.' });
      return;
    }
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'Admin password has not been set up yet.' });
      return;
    }
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const identity = password ? authenticateAdminCredentials(username, password) : null;
    if (!identity) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }
    loginAttempts.delete(ip);
    const session = issueAdminSession(identity);
    appendAuditLog({
      actor: session.username,
      role: session.role,
      action: 'admin.login',
      target: session.username,
      details: 'Signed into Admin Control Center.',
    });
    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      username: session.username,
      role: session.role,
      permissions: ROLE_PERMISSIONS[session.role],
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    const existing = getValidAdminSession(req);
    if (token) {
      revokedTokenHashes.add(hashAdminToken(token));
      adminSessions.delete(token);
      try {
        removePersistedAdminSession(token);
      } catch {
        // non-fatal
      }
    }
    if (existing) {
      appendAuditLog({
        actor: existing.username,
        role: existing.role,
        action: 'admin.logout',
        target: existing.username,
        details: 'Signed out of Admin Control Center.',
      });
    }
    res.json({ ok: true });
  });

  // =========================================================
  // Protected Admin Catalog, Dashboard & Control Center APIs
  // =========================================================
  app.get('/api/admin/catalog', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    const orderedIds = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.id);
    const posMap = new Map<string, number>();
    orderedIds.forEach((id, i) => posMap.set(id, i + 1));
    res.json({
      cars: catalog.cars.map((c) => serializePublicCar(c, posMap.get(c.id) || 1, catalog.upgradePolicy)),
      maps: catalog.maps.map(serializePublicMap),
      props: catalog.props.map(serializePublicProp),
      banners: catalog.banners,
      shopItems: catalog.shopItems,
      careerOverrides: catalog.careerOverrides,
      weatherOverrides: catalog.weatherOverrides,
      economyConfig: catalog.economyConfig,
      upgradePolicy: catalog.upgradePolicy,
      news: catalog.news,
      settings: catalog.settings,
      activeRooms: rooms.size,
      activePlayers: Array.from(rooms.values()).reduce((sum, r) => sum + r.members.size, 0),
      stats: computeDashboardStats(catalog),
      recentAudit: readAuditLogs().slice(0, 20),
      zipImports: readZipImports().slice(0, 20),
      openWorldState: catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER,
      worldPlacements: catalog.worldPlacements ?? [],
      worldDistributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
      worldLayoutBackups: (catalog.worldLayoutBackups ?? []).map((b) => ({
        id: b.id,
        label: b.label,
        createdAt: b.createdAt,
        actor: b.actor,
        placementCount: b.placementCount,
        activeMapId: b.activeMapId,
      })),
      trafficConfig: catalog.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER,
      adConfig: catalog.adConfig ?? buildEnvAdConfigFallback(),
      publishStatus: buildPublishStatusSummary(catalog, readPublishedRelease()),
    });
  });

  app.get('/api/admin/rooms', requireAdmin, (_req, res) => {
    const list = Array.from(rooms.values()).map((r) => ({
      roomId: r.roomId,
      roomName: r.roomName,
      mode: r.mode,
      isPrivate: r.isPrivate,
      trackId: r.trackId,
      trackName: r.trackName,
      status: r.status,
      players: r.members.size,
      laps: r.laps,
      weatherPreset: r.weather.preset,
    }));
    res.json({ rooms: list });
  });

  // Upload car binary (.glb / .gltf / .obj / .stl)
  app.post(
    '/api/admin/cars',
    requirePerm('cars'),
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const format = normalizeFormat(req.query.format);
      if (!validateModelMagic(bodyBuf, format)) {
        res.status(400).json({ error: `Uploaded file is empty or not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const name = sanitizeString(req.query.name, 'Race Car', 64);
      const category = sanitizeString(req.query.category, 'Supercars', 32);
      const defaultColor = sanitizeColor(req.query.defaultColor);
      const yawOffsetDeg = [0, 90, 180, 270].includes(Number(req.query.yawOffsetDeg))
        ? Number(req.query.yawOffsetDeg)
        : 0;
      const scale = clampNum(req.query.scale, 0.3, 3.0, 1);
      const topSpeed = Math.round(clampNum(req.query.topSpeed, 1, 10, 7));
      const acceleration = Math.round(clampNum(req.query.acceleration, 1, 10, 7));
      const handling = Math.round(clampNum(req.query.handling, 1, 10, 7));
      const braking = Math.round(clampNum(req.query.braking, 1, 10, 7));
      const powerHp = Math.round(clampNum(req.query.powerHp, 80, 2500, 620));
      const weightKg = Math.round(clampNum(req.query.weightKg, 600, 3500, 1420));
      const engineSpec = sanitizeString(req.query.engineSpec, 'V8 Twin-Turbo', 48);
      const price = Math.round(clampNum(req.query.price, 0, 50_000_000, 250000));
      const rarity = sanitizeString(req.query.rarity, 'RARE', 16).toUpperCase();
      const stars = Math.round(clampNum(req.query.stars, 1, 5, 4));
      const ownershipRaw = String(req.query.ownershipMode || 'purchasable') as CarOwnershipMode;
      const ownershipMode: CarOwnershipMode = ALLOWED_OWNERSHIP_MODES.has(ownershipRaw) ? ownershipRaw : 'purchasable';
      const published = req.query.published === 'false' ? false : true;
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin Upload · ${format.toUpperCase()}`, 48);

      const id = `car-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredCarCatalogItem = {
        id,
        name,
        category,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        defaultColor,
        yawOffsetDeg,
        scale,
        topSpeed,
        acceleration,
        handling,
        braking,
        powerHp,
        weightKg,
        engineSpec,
        price,
        rarity,
        stars,
        ownershipMode,
        isStarter: ownershipMode === 'free',
        published,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      const uploadPos = getNextCarUploadPosition(catalog.cars);
      item.upgradeConfig = buildDefaultCarUpgradeConfig(uploadPos, item.topSpeed, catalog.upgradePolicy, item.rarity);
      catalog.cars.unshift(item);
      writeCatalog(catalog);
      const actor = getRequestAdmin(req);
      if (actor) {
        appendAuditLog({
          actor: actor.username,
          role: actor.role,
          action: 'car.upload',
          target: item.id,
          details: `Uploaded car "${item.name}" #${uploadPos} (Max Lv ${item.upgradeConfig.maxLevel}, ${format.toUpperCase()}, ${ownershipMode}).`,
        });
      }
      res.status(201).json({ ok: true, car: serializePublicCar(item, uploadPos, catalog.upgradePolicy) });
    }
  );

  // Pre-upload duplicate SHA-256 check for Bulk GLB Import (up to 100 files)
  app.post('/api/admin/cars/bulk-check', requirePerm('cars'), (req, res) => {
    const rawHashes = Array.isArray(req.body?.hashes) ? req.body.hashes : [];
    const hashes = rawHashes
      .filter((h: unknown): h is string => typeof h === 'string' && h.length >= 8 && h.length <= 128)
      .slice(0, 200);
    const catalog = readCatalog();
    const byHash = new Map<string, StoredCarCatalogItem>();
    for (const c of catalog.cars) {
      if (c.fileHash) byHash.set(c.fileHash, c);
    }
    const duplicates: Record<string, { id: string; name: string; vehicleNumber?: number }> = {};
    for (const h of hashes) {
      const hit = byHash.get(h);
      if (hit) {
        duplicates[h] = { id: hit.id, name: hit.name, vehicleNumber: hit.vehicleNumber };
      }
    }
    res.json({
      duplicates,
      nextPosition: getNextCarUploadPosition(catalog.cars),
      existingCount: catalog.cars.length,
    });
  });

  // Bulk GLB single-item upload (validates binary, SHA-256 dedupe, supports replace preserving ownership & upgrades)
  app.post(
    '/api/admin/cars/bulk-upload',
    requirePerm('cars'),
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!validateModelMagic(bodyBuf, 'glb')) {
        res.status(400).json({ error: 'Uploaded file is empty or not a valid GLB binary.' });
        return;
      }
      const headerMetaRaw = typeof req.headers['x-car-meta'] === 'string' ? req.headers['x-car-meta'] : '';
      let meta: Record<string, unknown> = {};
      if (headerMetaRaw) {
        try {
          meta = JSON.parse(decodeURIComponent(headerMetaRaw)) as Record<string, unknown>;
        } catch {
          res.status(400).json({ error: 'Malformed x-car-meta JSON header.' });
          return;
        }
      }

      const fileHash = crypto.createHash('sha256').update(bodyBuf).digest('hex');
      const replaceExistingId = typeof meta.replaceExistingId === 'string' ? meta.replaceExistingId.trim() : '';
      const catalog = readCatalog();

      const deferAutoSync = req.headers['x-bulk-defer-sync'] === '1';

      // Replace existing car GLB binary while preserving ID, ownership, manual edits & player upgrades
      if (replaceExistingId) {
        const existing = catalog.cars.find((c) => c.id === replaceExistingId);
        if (!existing) {
          res.status(404).json({ error: 'Target vehicle to replace was not found.' });
          return;
        }
        const newFileName = `${crypto.randomUUID()}.glb`;
        const dest = resolveConfinedFile(UPLOADS_CARS_DIR, newFileName);
        if (!dest) {
          res.status(400).json({ error: 'Invalid target file path.' });
          return;
        }
        fs.writeFileSync(dest, bodyBuf);
        const writtenStat = fs.statSync(dest);
        if (!writtenStat.isFile() || writtenStat.size !== bodyBuf.byteLength) {
          removeConfinedFile(UPLOADS_CARS_DIR, newFileName);
          res.status(500).json({ error: 'Failed to verify written GLB file on disk.' });
          return;
        }
        const oldFile = existing.fileName;
        existing.fileName = newFileName;
        existing.format = 'glb';
        existing.fileSize = bodyBuf.byteLength;
        existing.fileHash = fileHash;
        try {
          writeCatalog(catalog, { deferAutoSync });
        } catch (err) {
          removeConfinedFile(UPLOADS_CARS_DIR, newFileName);
          res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save catalog after replacing GLB.' });
          return;
        }
        if (oldFile && oldFile !== newFileName) {
          removeConfinedFile(UPLOADS_CARS_DIR, oldFile);
        }
        const actor = getRequestAdmin(req);
        if (actor) {
          appendAuditLog({
            actor: actor.username,
            role: actor.role,
            action: 'car.bulk_replace',
            target: existing.id,
            details: `Replaced GLB for "${existing.name}" (preserved ownership & upgrades).`,
          });
        }
        res.json({ ok: true, replaced: true, car: serializePublicCar(existing, existing.vehicleNumber || 1, catalog.upgradePolicy) });
        return;
      }

      // Prevent duplicate files inside the server catalog
      const dup = catalog.cars.find((c) => c.fileHash && c.fileHash === fileHash);
      if (dup) {
        res.status(409).json({
          error: `Duplicate GLB already exists as "${dup.name}".`,
          duplicate: true,
          existingId: dup.id,
          existingName: dup.name,
        });
        return;
      }

      const fallbackPos = getNextCarUploadPosition(catalog.cars);
      const requestedNum = Math.max(1, Math.min(500, Math.round(clampNum(meta.vehicleNumber, 1, 500, fallbackPos))));
      const vehicleNumber = catalog.cars.some((c) => c.vehicleNumber === requestedNum) ? fallbackPos : requestedNum;
      const name = sanitizeString(meta.name, `Vehicle ${String(vehicleNumber).padStart(3, '0')}`, 64);
      const category = sanitizeString(meta.category, 'Supercars', 32);
      const defaultColor = sanitizeColor(meta.defaultColor);
      const topSpeed = Math.round(clampNum(meta.topSpeed, 1, 10, 7) * 10) / 10;
      const acceleration = Math.round(clampNum(meta.acceleration, 1, 10, 7) * 10) / 10;
      const handling = Math.round(clampNum(meta.handling, 1, 10, 7) * 10) / 10;
      const braking = Math.round(clampNum(meta.braking, 1, 10, 7) * 10) / 10;
      const tireGrip = Math.round(clampNum(meta.tireGrip, 1, 10, handling) * 10) / 10;
      const suspension = Math.round(clampNum(meta.suspension, 1, 10, handling) * 10) / 10;
      const gearbox = Math.round(clampNum(meta.gearbox, 1, 10, acceleration) * 10) / 10;
      const baseTopSpeedKmh = Math.round(clampNum(meta.baseTopSpeedKmh, 120, 450, 260));
      const maxSpeedKmh = Math.round(
        clampNum(meta.maxSpeedKmh, baseTopSpeedKmh, 500, baseTopSpeedKmh + 30)
      );
      const powerHp = Math.round(clampNum(meta.powerHp, 80, 2600, 620));
      const torqueNm = Math.round(clampNum(meta.torqueNm, 100, 2400, 560));
      const weightKg = Math.round(clampNum(meta.weightKg, 600, 3500, 1400));
      const engineSpec = sanitizeString(meta.engineSpec, 'V8 Twin-Turbo', 48);
      const performanceRating = Math.round(clampNum(meta.performanceRating, 100, 999, 600));
      const price = vehicleNumber === 1 && meta.ownershipMode === 'free'
        ? 0
        : Math.round(clampNum(meta.price, 0, 50_000_000, 250000));
      const rarity = sanitizeString(meta.rarity, 'RARE', 16).toUpperCase();
      const stars = Math.round(clampNum(meta.stars, 1, 5, 3));
      const ownershipRaw = String(meta.ownershipMode || (price === 0 ? 'free' : 'purchasable')) as CarOwnershipMode;
      const ownershipMode: CarOwnershipMode = ALLOWED_OWNERSHIP_MODES.has(ownershipRaw) ? ownershipRaw : 'purchasable';
      const published = meta.published === false ? false : true;
      const manualOverride = Boolean(meta.manualOverride);
      const maxLevel = Math.round(clampNum(meta.upgradeLimit, 1, 60, 5));
      const upgradePriceMultiplier = Number(
        clampNum(meta.upgradePriceMultiplier, 0.25, 10, 1 + (vehicleNumber - 1) * catalog.upgradePolicy.positionPriceScale).toFixed(2)
      );
      const scale = clampNum(meta.scale, 0.3, 3.0, 1);
      const yawOffsetDeg = [0, 90, 180, 270].includes(Number(meta.yawOffsetDeg)) ? Number(meta.yawOffsetDeg) : 0;

      const id = `car-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.glb`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);
      const writtenStat = fs.statSync(dest);
      if (!writtenStat.isFile() || writtenStat.size !== bodyBuf.byteLength) {
        removeConfinedFile(UPLOADS_CARS_DIR, fileName);
        res.status(500).json({ error: 'Uploaded GLB failed disk write verification.' });
        return;
      }

      const defaultCfg = buildDefaultCarUpgradeConfig(vehicleNumber, topSpeed, catalog.upgradePolicy, rarity);
      const upgradeConfig: CarUpgradeConfig = {
        ...defaultCfg,
        uploadPosition: vehicleNumber,
        maxLevel,
        maxSpeedAfterUpgradesKmh: maxSpeedKmh,
        priceMultiplier: upgradePriceMultiplier,
        manualOverride,
      };

      const item: StoredCarCatalogItem = {
        id,
        name,
        category,
        format: 'glb',
        fileName,
        fileSize: bodyBuf.byteLength,
        fileHash,
        defaultColor,
        yawOffsetDeg,
        scale,
        topSpeed,
        acceleration,
        handling,
        braking,
        tireGrip,
        suspension,
        gearbox,
        baseTopSpeedKmh,
        performanceRating,
        vehicleNumber,
        powerHp,
        torqueNm,
        weightKg,
        engineSpec,
        price,
        rarity,
        stars,
        ownershipMode,
        isStarter: ownershipMode === 'free',
        manualOverride,
        published,
        sourceLabel: `Bulk GLB #${String(vehicleNumber).padStart(3, '0')}`,
        createdAt: Date.now(),
        upgradeConfig,
      };

      catalog.cars.push(item);
      catalog.cars.sort((a, b) => (a.vehicleNumber ?? a.upgradeConfig?.uploadPosition ?? 9999) - (b.vehicleNumber ?? b.upgradeConfig?.uploadPosition ?? 9999));
      try {
        writeCatalog(catalog, { deferAutoSync });
      } catch (err) {
        removeConfinedFile(UPLOADS_CARS_DIR, fileName);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save catalog after uploading GLB.' });
        return;
      }
      const actor = getRequestAdmin(req);
      if (actor) {
        appendAuditLog({
          actor: actor.username,
          role: actor.role,
          action: 'car.bulk_upload',
          target: item.id,
          details: `Bulk #${String(vehicleNumber).padStart(3, '0')} "${item.name}" (price: ${price}, maxLv: ${maxLevel}, ${baseTopSpeedKmh}-${maxSpeedKmh} km/h).`,
        });
      }
      res.status(201).json({ ok: true, car: serializePublicCar(item, vehicleNumber, catalog.upgradePolicy) });
    }
  );

  // Replace existing car GLB file without losing ID/metadata
  app.put(
    '/api/admin/cars/:id/file',
    requirePerm('cars'),
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const catalog = readCatalog();
      const car = catalog.cars.find((c) => c.id === req.params.id);
      if (!car) {
        res.status(404).json({ error: 'Car not found.' });
        return;
      }
      const format = normalizeFormat(req.query.format || car.format);
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!validateModelMagic(bodyBuf, format)) {
        res.status(400).json({ error: `Uploaded file is not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const newFileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, newFileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);
      const oldFile = car.fileName;
      car.fileName = newFileName;
      car.format = format;
      car.fileSize = bodyBuf.byteLength;
      writeCatalog(catalog);
      removeConfinedFile(UPLOADS_CARS_DIR, oldFile);
      const actor = getRequestAdmin(req);
      if (actor) {
        appendAuditLog({
          actor: actor.username,
          role: actor.role,
          action: 'car.replace',
          target: car.id,
          details: `Replaced GLB binary for "${car.name}".`,
        });
      }
      res.json({ ok: true, car: serializePublicCar(car) });
    }
  );

  // Import car from external URL directly into server catalog
  app.post('/api/admin/cars/from-url', requirePerm('cars'), async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid car model URL.' });
      return;
    }
    try {
      const { buf, hostname } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      const cleanPath = rawUrl.split('?')[0].split('#')[0];
      const extMatch = cleanPath.match(/\.(glb|gltf|obj|stl)$/i);
      const format = normalizeFormat(req.body?.format || extMatch?.[1] || 'glb');
      if (!validateModelMagic(buf, format)) {
        res.status(400).json({ error: `Remote file is not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const fallbackName = cleanPath.split('/').pop()?.replace(/\.(glb|gltf|obj|stl)$/i, '') || 'Imported Car';
      const name = sanitizeString(req.body?.name, fallbackName, 64);
      const category = sanitizeString(req.body?.category, 'Supercars', 32);

      const id = `car-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, buf);

      const item: StoredCarCatalogItem = {
        id,
        name,
        category,
        format,
        fileName,
        fileSize: buf.byteLength,
        defaultColor: sanitizeColor(req.body?.defaultColor),
        yawOffsetDeg: [0, 90, 180, 270].includes(Number(req.body?.yawOffsetDeg))
          ? Number(req.body?.yawOffsetDeg)
          : 0,
        scale: clampNum(req.body?.scale, 0.3, 3.0, 1),
        topSpeed: Math.round(clampNum(req.body?.topSpeed, 1, 10, 7)),
        acceleration: Math.round(clampNum(req.body?.acceleration, 1, 10, 7)),
        handling: Math.round(clampNum(req.body?.handling, 1, 10, 7)),
        braking: Math.round(clampNum(req.body?.braking, 1, 10, 7)),
        powerHp: Math.round(clampNum(req.body?.powerHp, 80, 2500, 620)),
        weightKg: Math.round(clampNum(req.body?.weightKg, 600, 3500, 1420)),
        price: Math.round(clampNum(req.body?.price, 0, 50_000_000, 250000)),
        rarity: 'RARE',
        stars: 4,
        ownershipMode: 'purchasable',
        published: false,
        sourceLabel: `${hostname} · ${format.toUpperCase()}`,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      const uploadPos = getNextCarUploadPosition(catalog.cars);
      item.upgradeConfig = buildDefaultCarUpgradeConfig(uploadPos, item.topSpeed, catalog.upgradePolicy, item.rarity);
      catalog.cars.unshift(item);
      writeCatalog(catalog);
      const actor = getRequestAdmin(req);
      if (actor) {
        appendAuditLog({
          actor: actor.username,
          role: actor.role,
          action: 'car.import_url',
          target: item.id,
          details: `Imported "${item.name}" #${uploadPos} (Max Lv ${item.upgradeConfig.maxLevel}) from ${hostname}.`,
        });
      }
      res.status(201).json({ ok: true, car: serializePublicCar(item, uploadPos, catalog.upgradePolicy) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to import car from URL.' });
    }
  });

  app.patch('/api/admin/cars/:id', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'cars') && !roleHasPermission(actor.role, 'pricing')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    const car = catalog.cars.find((c) => c.id === req.params.id);
    if (!car) {
      res.status(404).json({ error: 'Car not found.' });
      return;
    }
    if (req.body?.name !== undefined) car.name = sanitizeString(req.body.name, car.name, 64);
    if (req.body?.category !== undefined) car.category = sanitizeString(req.body.category, car.category, 32);
    if (req.body?.defaultColor !== undefined) car.defaultColor = sanitizeColor(req.body.defaultColor);
    if (req.body?.yawOffsetDeg !== undefined && [0, 90, 180, 270].includes(Number(req.body.yawOffsetDeg))) {
      car.yawOffsetDeg = Number(req.body.yawOffsetDeg);
    }
    if (req.body?.scale !== undefined) car.scale = clampNum(req.body.scale, 0.3, 3.0, car.scale);
    if (req.body?.topSpeed !== undefined) car.topSpeed = Math.round(clampNum(req.body.topSpeed, 1, 10, car.topSpeed) * 10) / 10;
    if (req.body?.acceleration !== undefined) car.acceleration = Math.round(clampNum(req.body.acceleration, 1, 10, car.acceleration) * 10) / 10;
    if (req.body?.handling !== undefined) car.handling = Math.round(clampNum(req.body.handling, 1, 10, car.handling) * 10) / 10;
    if (req.body?.braking !== undefined) car.braking = Math.round(clampNum(req.body.braking, 1, 10, car.braking ?? 7) * 10) / 10;
    if (req.body?.tireGrip !== undefined) car.tireGrip = Math.round(clampNum(req.body.tireGrip, 1, 10, car.tireGrip ?? car.handling) * 10) / 10;
    if (req.body?.suspension !== undefined) car.suspension = Math.round(clampNum(req.body.suspension, 1, 10, car.suspension ?? car.handling) * 10) / 10;
    if (req.body?.gearbox !== undefined) car.gearbox = Math.round(clampNum(req.body.gearbox, 1, 10, car.gearbox ?? car.acceleration) * 10) / 10;
    if (req.body?.baseTopSpeedKmh !== undefined) car.baseTopSpeedKmh = Math.round(clampNum(req.body.baseTopSpeedKmh, 120, 450, car.baseTopSpeedKmh ?? 260));
    if (req.body?.torqueNm !== undefined) car.torqueNm = Math.round(clampNum(req.body.torqueNm, 100, 2400, car.torqueNm ?? 560));
    if (req.body?.performanceRating !== undefined) car.performanceRating = Math.round(clampNum(req.body.performanceRating, 100, 999, car.performanceRating ?? 600));
    if (req.body?.vehicleNumber !== undefined) car.vehicleNumber = Math.round(clampNum(req.body.vehicleNumber, 1, 500, car.vehicleNumber ?? 1));
    if (req.body?.powerHp !== undefined) car.powerHp = Math.round(clampNum(req.body.powerHp, 80, 2500, car.powerHp ?? 620));
    if (req.body?.weightKg !== undefined) car.weightKg = Math.round(clampNum(req.body.weightKg, 600, 3500, car.weightKg ?? 1420));
    if (req.body?.engineSpec !== undefined) car.engineSpec = sanitizeString(req.body.engineSpec, car.engineSpec || 'V8', 48);
    if (req.body?.price !== undefined) {
      const nextPrice = Math.round(clampNum(req.body.price, 0, 50_000_000, car.price ?? 250000));
      if (car.price !== nextPrice) {
        car.previousPrice = car.price ?? nextPrice;
        car.priceUpdatedAt = Date.now();
      }
      car.price = nextPrice;
    }
    if (req.body?.rarity !== undefined) car.rarity = sanitizeString(req.body.rarity, car.rarity || 'RARE', 16).toUpperCase();
    if (req.body?.stars !== undefined) car.stars = Math.round(clampNum(req.body.stars, 1, 5, car.stars ?? 4));
    if (req.body?.ownershipMode !== undefined && ALLOWED_OWNERSHIP_MODES.has(req.body.ownershipMode)) {
      car.ownershipMode = req.body.ownershipMode;
      car.isStarter = req.body.ownershipMode === 'free';
    }
    if (req.body?.manualOverride !== undefined) car.manualOverride = Boolean(req.body.manualOverride);
    if (req.body?.published !== undefined) car.published = Boolean(req.body.published);
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.update',
      target: car.id,
      details: `Updated "${car.name}" (price: ${car.price ?? 0}, live: ${car.published}).`,
    });
    res.json({ ok: true, car: serializePublicCar(car) });
  });

  // Bulk edit GLB car prices (preserves IDs, GLBs, textures, upgrades, and player ownership)
  app.post('/api/admin/cars/pricing/bulk', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'cars') && !roleHasPermission(actor.role, 'pricing')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
    if (updates.length === 0) {
      res.status(400).json({ error: 'No price updates provided.' });
      return;
    }
    const catalog = readCatalog();
    const byId = new Map(catalog.cars.map((c) => [c.id, c]));
    let updatedCount = 0;
    const now = Date.now();
    for (const u of updates.slice(0, 500)) {
      if (!u || typeof u.id !== 'string') continue;
      const car = byId.get(u.id);
      if (!car) continue;
      const nextPrice = Math.round(clampNum(u.price, 0, 50_000_000, car.price ?? 250000));
      if (car.price !== nextPrice) {
        car.previousPrice = car.price ?? nextPrice;
        car.priceUpdatedAt = now;
        car.price = nextPrice;
        car.manualOverride = true;
        updatedCount++;
      }
      if (u.ownershipMode !== undefined && ALLOWED_OWNERSHIP_MODES.has(u.ownershipMode)) {
        car.ownershipMode = u.ownershipMode;
        car.isStarter = u.ownershipMode === 'free';
      }
    }
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.pricing_bulk',
      target: 'cars',
      details: `Updated prices for ${updatedCount} GLB vehicles (preserved models, upgrades & player data).`,
    });
    const posMap = new Map(
      [...catalog.cars]
        .sort((a, b) => (a.vehicleNumber ?? a.upgradeConfig?.uploadPosition ?? a.createdAt) - (b.vehicleNumber ?? b.upgradeConfig?.uploadPosition ?? b.createdAt))
        .map((c, idx) => [c.id, idx + 1])
    );
    res.json({
      ok: true,
      updatedCount,
      cars: catalog.cars.map((c) => serializePublicCar(c, posMap.get(c.id) || 1, catalog.upgradePolicy)),
    });
  });

  // Auto-assign progressive prices across existing imported GLB cars by import order + category + performance + rarity
  app.post('/api/admin/cars/pricing/auto-assign', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'cars') && !roleHasPermission(actor.role, 'pricing')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const onlyNonManual = Boolean(req.body?.onlyNonManual);
    const preferredStarterId = typeof req.body?.starterCarId === 'string' ? req.body.starterCarId.trim() : '';
    const catalog = readCatalog();
    const ordered = [...catalog.cars].sort((a, b) => {
      const ka = a.vehicleNumber ?? a.upgradeConfig?.uploadPosition ?? Number.MAX_SAFE_INTEGER;
      const kb = b.vehicleNumber ?? b.upgradeConfig?.uploadPosition ?? Number.MAX_SAFE_INTEGER;
      return ka !== kb ? ka - kb : a.createdAt - b.createdAt;
    });

    const starterTarget =
      (preferredStarterId && ordered.find((c) => c.id === preferredStarterId)) ||
      (catalog.settings.defaultStarterCarId && ordered.find((c) => c.id === catalog.settings.defaultStarterCarId)) ||
      ordered.find((c) => c.isStarter || c.ownershipMode === 'free') ||
      ordered[0] ||
      null;

    const now = Date.now();
    let updatedCount = 0;
    let lastNonStarterPrice = 0;

    ordered.forEach((car, idx) => {
      const pos = idx + 1;
      const isOneStarter = Boolean(starterTarget && car.id === starterTarget.id);
      if (onlyNonManual && car.manualOverride && !isOneStarter) {
        if ((car.price ?? 0) > lastNonStarterPrice) lastNonStarterPrice = car.price ?? 0;
        return;
      }

      let nextPrice = computeOrganizedGlbCarPrice({
        orderIndex: pos,
        totalCount: ordered.length,
        isStarter: isOneStarter,
        category: car.category,
        rarity: car.rarity,
        topSpeed: car.topSpeed,
        acceleration: car.acceleration,
        handling: car.handling,
        powerHp: car.powerHp,
        baseTopSpeedKmh: car.baseTopSpeedKmh,
      });

      if (!isOneStarter) {
        // Ensure monotonically non-decreasing progression along import order so no cars collapse to identical flat prices
        if (nextPrice <= lastNonStarterPrice) {
          const step = nextPrice >= 500_000 ? 10_000 : 2_500;
          nextPrice = lastNonStarterPrice + step;
        }
        lastNonStarterPrice = nextPrice;
      }

      const nextOwnership: CarOwnershipMode = isOneStarter ? 'free' : car.ownershipMode === 'restricted' ? 'restricted' : 'purchasable';
      if (car.price !== nextPrice || car.ownershipMode !== nextOwnership || Boolean(car.isStarter) !== isOneStarter) {
        car.previousPrice = car.price ?? nextPrice;
        car.priceUpdatedAt = now;
        car.price = nextPrice;
        car.ownershipMode = nextOwnership;
        car.isStarter = isOneStarter;
        if (!car.vehicleNumber) car.vehicleNumber = pos;
        updatedCount++;
      }
    });

    if (starterTarget) {
      catalog.settings.defaultStarterCarId = starterTarget.id;
    }
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.pricing_auto_assign',
      target: 'cars',
      details: `Auto-assigned progressive GLB prices for ${updatedCount} cars (Starter #${starterTarget?.name || 'none'} FREE).`,
    });
    res.json({
      ok: true,
      updatedCount,
      starterCarId: starterTarget?.id || null,
      cars: catalog.cars.map((c, i) => serializePublicCar(c, c.vehicleNumber || i + 1, catalog.upgradePolicy)),
    });
  });

  // Restore previously saved prices (per-car subset or all)
  app.post('/api/admin/cars/pricing/restore', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'cars') && !roleHasPermission(actor.role, 'pricing')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const targetIds = Array.isArray(req.body?.carIds)
      ? new Set(req.body.carIds.filter((x: unknown): x is string => typeof x === 'string'))
      : null;
    const catalog = readCatalog();
    let restoredCount = 0;
    const now = Date.now();
    for (const car of catalog.cars) {
      if (targetIds && !targetIds.has(car.id)) continue;
      if (typeof car.previousPrice === 'number' && Number.isFinite(car.previousPrice) && car.previousPrice !== car.price) {
        const cur = car.price ?? car.previousPrice;
        car.price = car.previousPrice;
        car.previousPrice = cur;
        car.priceUpdatedAt = now;
        restoredCount++;
      }
    }
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.pricing_restore',
      target: 'cars',
      details: `Restored previous price for ${restoredCount} vehicle(s).`,
    });
    res.json({
      ok: true,
      restoredCount,
      cars: catalog.cars.map((c, i) => serializePublicCar(c, c.vehicleNumber || i + 1, catalog.upgradePolicy)),
    });
  });

  app.delete('/api/admin/cars/:id', requirePerm('cars'), (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.cars.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Car not found.' });
      return;
    }
    const [removed] = catalog.cars.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_CARS_DIR, removed.fileName);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.delete',
      target: removed.id,
      details: `Deleted car "${removed.name}".`,
    });
    res.json({ ok: true });
  });

  // Upload map binary (.glb / .gltf / .obj / .stl)
  app.post(
    '/api/admin/maps',
    requirePerm('tracks'),
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const format = normalizeFormat(req.query.format);
      if (!validateModelMagic(bodyBuf, format)) {
        res.status(400).json({ error: `Uploaded map file is empty or not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const name = sanitizeString(req.query.name, 'Custom Map', 64);
      const biomeRaw = typeof req.query.biome === 'string' ? req.query.biome.toLowerCase() : 'grandprix';
      const biome = ALLOWED_BIOMES.has(biomeRaw) ? biomeRaw : 'grandprix';
      const modelScale = clampNum(req.query.modelScale, 0.2, 6.0, 1);
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin Upload · ${format.toUpperCase()}`, 48);

      const id = `map-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_MAPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredMapCatalogItem = {
        id,
        name,
        biome,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        modelScale,
        published: true,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.maps.unshift(item);
      writeCatalog(catalog);
      const actor = getRequestAdmin(req)!;
      appendAuditLog({
        actor: actor.username,
        role: actor.role,
        action: 'map.upload',
        target: item.id,
        details: `Uploaded 3D map "${item.name}" (${biome}).`,
      });
      res.status(201).json({ ok: true, map: serializePublicMap(item) });
    }
  );

  // Import map from external URL directly into server catalog
  app.post('/api/admin/maps/from-url', requirePerm('tracks'), async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid map model URL.' });
      return;
    }
    try {
      const { buf, hostname } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      const cleanPath = rawUrl.split('?')[0].split('#')[0];
      const extMatch = cleanPath.match(/\.(glb|gltf|obj|stl)$/i);
      const format = normalizeFormat(req.body?.format || extMatch?.[1] || 'glb');
      if (!validateModelMagic(buf, format)) {
        res.status(400).json({ error: `Remote file is not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const fallbackName = cleanPath.split('/').pop()?.replace(/\.(glb|gltf|obj|stl)$/i, '') || 'Imported Map';
      const name = sanitizeString(req.body?.name, fallbackName, 64);
      const biomeRaw = typeof req.body?.biome === 'string' ? req.body.biome.toLowerCase() : 'grandprix';
      const biome = ALLOWED_BIOMES.has(biomeRaw) ? biomeRaw : 'grandprix';
      const modelScale = clampNum(req.body?.modelScale, 0.2, 6.0, 1);

      const id = `map-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_MAPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, buf);

      const item: StoredMapCatalogItem = {
        id,
        name,
        biome,
        format,
        fileName,
        fileSize: buf.byteLength,
        modelScale,
        published: true,
        sourceLabel: `${hostname} · ${format.toUpperCase()}`,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.maps.unshift(item);
      writeCatalog(catalog);
      const actor = getRequestAdmin(req)!;
      appendAuditLog({
        actor: actor.username,
        role: actor.role,
        action: 'map.import_url',
        target: item.id,
        details: `Imported map "${item.name}" from ${hostname}.`,
      });
      res.status(201).json({ ok: true, map: serializePublicMap(item) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to import map from URL.' });
    }
  });

  app.patch('/api/admin/maps/:id', requirePerm('tracks'), (req, res) => {
    const catalog = readCatalog();
    const map = catalog.maps.find((m) => m.id === req.params.id);
    if (!map) {
      res.status(404).json({ error: 'Map not found.' });
      return;
    }
    if (req.body?.name !== undefined) map.name = sanitizeString(req.body.name, map.name, 64);
    if (typeof req.body?.biome === 'string' && ALLOWED_BIOMES.has(req.body.biome)) {
      map.biome = req.body.biome;
    }
    if (req.body?.modelScale !== undefined) {
      map.modelScale = clampNum(req.body.modelScale, 0.2, 6.0, map.modelScale);
    }
    if (req.body?.published !== undefined) map.published = Boolean(req.body.published);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'map.update',
      target: map.id,
      details: `Updated map "${map.name}".`,
    });
    res.json({ ok: true, map: serializePublicMap(map) });
  });

  app.delete('/api/admin/maps/:id', requirePerm('tracks'), (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.maps.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Map not found.' });
      return;
    }
    const [removed] = catalog.maps.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_MAPS_DIR, removed.fileName);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'map.delete',
      target: removed.id,
      details: `Deleted map "${removed.name}".`,
    });
    res.json({ ok: true });
  });

  // Upload world environment / nature prop binary
  app.post(
    '/api/admin/props',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const actor = getRequestAdmin(req)!;
      if (!roleHasPermission(actor.role, 'nature') && !roleHasPermission(actor.role, 'env')) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const format = normalizeFormat(req.query.format);
      if (!validateModelMagic(bodyBuf, format)) {
        res.status(400).json({ error: `Uploaded prop file is not a valid ${format.toUpperCase()} model.` });
        return;
      }
      const kindRaw = typeof req.query.kind === 'string' ? req.query.kind.toLowerCase() : '';
      if (!ALLOWED_PROP_KINDS.has(kindRaw as EnvPropKind)) {
        res.status(400).json({ error: 'Invalid prop category.' });
        return;
      }
      const kind = kindRaw as EnvPropKind;
      const name = sanitizeString(req.query.name, `Custom ${kind}`, 64);
      const subCategory = sanitizeString(req.query.subCategory, '', 32);
      const scale = clampNum(req.query.scale, 0.2, 5.0, 1);
      const yawOffsetDeg = [0, 90, 180, 270].includes(Number(req.query.yawOffsetDeg))
        ? Number(req.query.yawOffsetDeg)
        : 0;
      const collision = req.query.collision === 'true';
      const defaultColType =
        kind === 'tree'
          ? 'tree'
          : kind === 'banner' || kind === 'spectator'
            ? 'none'
            : kind === 'nature'
              ? /(grass|bush|hedge|shrub|flower|fern|plant)/i.test(name)
                ? 'flexible'
                : /(tree|palm|pine|oak|conifer)/i.test(name)
                  ? 'tree'
                  : 'solid'
              : 'solid';
      const defaultColShape =
        defaultColType === 'tree'
          ? 'trunk'
          : kind === 'streetlight' || kind === 'sign'
            ? 'cylinder'
            : kind === 'rock' || kind === 'mountain'
              ? 'sphere'
              : 'box';
      const colTypeRaw = String(req.query.collisionType || '');
      const collisionType = (
        ['solid', 'flexible', 'tree', 'none'].includes(colTypeRaw) ? colTypeRaw : defaultColType
      ) as 'solid' | 'flexible' | 'tree' | 'none';
      const colShapeRaw = String(req.query.collisionShape || '');
      const collisionShape = (
        ['auto', 'box', 'cylinder', 'sphere', 'trunk'].includes(colShapeRaw)
          ? colShapeRaw
          : defaultColShape
      ) as 'auto' | 'box' | 'cylinder' | 'sphere' | 'trunk';
      const collisionEnabled =
        req.query.collisionEnabled !== undefined
          ? req.query.collisionEnabled !== 'false'
          : collisionType !== 'none';
      const lodRaw = String(req.query.lodLevel || 'auto');
      const lodLevel = (['auto', 'low', 'medium', 'high'].includes(lodRaw) ? lodRaw : 'auto') as 'auto' | 'low' | 'medium' | 'high';
      const density = clampNum(req.query.density, 0.1, 2.0, 1.0);
      const assignedBiomes = typeof req.query.assignedBiomes === 'string'
        ? req.query.assignedBiomes.split(',').map((s) => s.trim()).filter((b) => ALLOWED_BIOMES.has(b))
        : [];
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin · ${kind.toUpperCase()} · ${format.toUpperCase()}`, 48);

      const id = `prop-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_PROPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredPropCatalogItem = {
        id,
        kind,
        subCategory: subCategory || undefined,
        name,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        scale,
        yawOffsetDeg,
        collision: collision || collisionEnabled,
        collisionEnabled,
        collisionType,
        collisionShape,
        collisionScale: 1,
        collisionOffsetX: 0,
        collisionOffsetZ: 0,
        lodLevel,
        density,
        assignedBiomes,
        assignedCareerLevels: [],
        published: true,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.props.unshift(item);
      writeCatalog(catalog);
      appendAuditLog({
        actor: actor.username,
        role: actor.role,
        action: 'prop.upload',
        target: item.id,
        details: `Uploaded ${kind} asset "${item.name}".`,
      });
      res.status(201).json({ ok: true, prop: serializePublicProp(item) });
    }
  );

  app.put(
    '/api/admin/props/:id/file',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const actor = getRequestAdmin(req)!;
      if (!roleHasPermission(actor.role, 'nature') && !roleHasPermission(actor.role, 'env')) {
        res.status(403).json({ error: 'Permission denied.' });
        return;
      }
      const catalog = readCatalog();
      const prop = catalog.props.find((p) => p.id === req.params.id);
      if (!prop) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }
      const format = normalizeFormat(req.query.format || prop.format);
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!validateModelMagic(bodyBuf, format)) {
        res.status(400).json({ error: 'Invalid 3D model file.' });
        return;
      }
      const newFile = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_PROPS_DIR, newFile);
      if (!dest) {
        res.status(400).json({ error: 'Invalid path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);
      const old = prop.fileName;
      prop.fileName = newFile;
      prop.format = format;
      prop.fileSize = bodyBuf.byteLength;
      writeCatalog(catalog);
      removeConfinedFile(UPLOADS_PROPS_DIR, old);
      appendAuditLog({ actor: actor.username, role: actor.role, action: 'prop.replace', target: prop.id, details: `Replaced file for "${prop.name}".` });
      res.json({ ok: true, prop: serializePublicProp(prop) });
    }
  );

  app.patch('/api/admin/props/:id', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'nature') && !roleHasPermission(actor.role, 'env')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    const prop = catalog.props.find((p) => p.id === req.params.id);
    if (!prop) {
      res.status(404).json({ error: 'Prop not found.' });
      return;
    }
    if (req.body?.name !== undefined) prop.name = sanitizeString(req.body.name, prop.name, 64);
    if (typeof req.body?.kind === 'string' && ALLOWED_PROP_KINDS.has(req.body.kind as EnvPropKind)) {
      prop.kind = req.body.kind as EnvPropKind;
    }
    if (req.body?.subCategory !== undefined) prop.subCategory = sanitizeString(req.body.subCategory, '', 32) || undefined;
    if (req.body?.scale !== undefined) prop.scale = clampNum(req.body.scale, 0.2, 5.0, prop.scale);
    if (req.body?.yawOffsetDeg !== undefined && [0, 90, 180, 270].includes(Number(req.body.yawOffsetDeg))) {
      prop.yawOffsetDeg = Number(req.body.yawOffsetDeg);
    }
    if (req.body?.collision !== undefined) prop.collision = Boolean(req.body.collision);
    if (req.body?.collisionEnabled !== undefined) {
      prop.collisionEnabled = Boolean(req.body.collisionEnabled);
      prop.collision = prop.collisionEnabled;
    }
    if (['solid', 'flexible', 'tree', 'none'].includes(String(req.body?.collisionType || ''))) {
      prop.collisionType = req.body.collisionType;
      if (prop.collisionType === 'none') {
        prop.collisionEnabled = false;
        prop.collision = false;
      } else if (req.body?.collisionEnabled === undefined) {
        prop.collisionEnabled = true;
        prop.collision = true;
      }
    }
    if (['auto', 'box', 'cylinder', 'sphere', 'trunk'].includes(String(req.body?.collisionShape || ''))) {
      prop.collisionShape = req.body.collisionShape;
    }
    if (req.body?.collisionRadius !== undefined) {
      const r = Number(req.body.collisionRadius);
      prop.collisionRadius = Number.isFinite(r) && r > 0.05 ? clampNum(r, 0.08, 40, 1) : undefined;
    }
    if (req.body?.collisionScale !== undefined) {
      prop.collisionScale = clampNum(req.body.collisionScale, 0.15, 3.0, 1);
    }
    if (req.body?.collisionOffsetX !== undefined) {
      prop.collisionOffsetX = clampNum(req.body.collisionOffsetX, -15, 15, 0);
    }
    if (req.body?.collisionOffsetZ !== undefined) {
      prop.collisionOffsetZ = clampNum(req.body.collisionOffsetZ, -15, 15, 0);
    }
    if (['auto', 'low', 'medium', 'high'].includes(String(req.body?.lodLevel || ''))) {
      prop.lodLevel = req.body.lodLevel;
    }
    if (req.body?.density !== undefined) prop.density = clampNum(req.body.density, 0.1, 2.0, prop.density ?? 1);
    if (Array.isArray(req.body?.assignedBiomes)) {
      prop.assignedBiomes = req.body.assignedBiomes.filter((b: unknown): b is string => typeof b === 'string' && ALLOWED_BIOMES.has(b));
    }
    if (Array.isArray(req.body?.assignedCareerLevels)) {
      prop.assignedCareerLevels = req.body.assignedCareerLevels
        .map((n: unknown) => Math.round(Number(n)))
        .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 100)
        .slice(0, 100);
    }
    if (req.body?.published !== undefined) prop.published = Boolean(req.body.published);
    writeCatalog(catalog);
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'prop.update', target: prop.id, details: `Updated "${prop.name}".` });
    res.json({ ok: true, prop: serializePublicProp(prop) });
  });

  app.post('/api/admin/props/rebuild-collisions', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'nature') && !roleHasPermission(actor.role, 'env')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const force = Boolean(req.body?.force);
    const catalog = readCatalog();
    let updatedCount = 0;

    for (const p of catalog.props) {
      const missing = !p.collisionType || !p.collisionShape || p.collisionEnabled === undefined;
      if (!force && !missing) continue;
      const nm = `${p.name} ${p.subCategory || ''}`;
      const colType: 'solid' | 'flexible' | 'tree' | 'none' =
        p.kind === 'tree'
          ? 'tree'
          : p.kind === 'banner' || p.kind === 'spectator'
            ? 'none'
            : p.kind === 'nature'
              ? /(grass|bush|hedge|shrub|flower|fern|plant)/i.test(nm)
                ? 'flexible'
                : /(tree|palm|pine|oak|conifer)/i.test(nm)
                  ? 'tree'
                  : 'solid'
              : 'solid';
      const colShape: 'auto' | 'box' | 'cylinder' | 'sphere' | 'trunk' =
        colType === 'tree'
          ? 'trunk'
          : colType === 'flexible'
            ? 'cylinder'
            : p.kind === 'streetlight' || p.kind === 'sign'
              ? 'cylinder'
              : p.kind === 'rock' || p.kind === 'mountain'
                ? 'sphere'
                : 'box';

      p.collisionType = colType;
      p.collisionShape = colShape;
      p.collisionEnabled = colType !== 'none';
      p.collision = colType !== 'none';
      if (p.collisionScale === undefined || force) p.collisionScale = 1;
      if (p.collisionOffsetX === undefined || force) p.collisionOffsetX = 0;
      if (p.collisionOffsetZ === undefined || force) p.collisionOffsetZ = 0;
      updatedCount++;
    }

    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'prop.collisions.rebuild',
      target: 'props',
      details: `Rebuilt collision configs for ${updatedCount} asset(s) (force=${force}).`,
    });
    res.json({ ok: true, updatedCount, props: catalog.props.map(serializePublicProp) });
  });

  app.delete('/api/admin/props/:id', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'nature') && !roleHasPermission(actor.role, 'env')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    const idx = catalog.props.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Prop not found.' });
      return;
    }
    const [removed] = catalog.props.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_PROPS_DIR, removed.fileName);
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'prop.delete', target: removed.id, details: `Deleted "${removed.name}".` });
    res.json({ ok: true });
  });

  // =========================================================
  // Hardened Bulk ZIP Inspect & Selective Import
  // =========================================================
  app.post(
    '/api/admin/zip/inspect',
    requirePerm('zip'),
    express.raw({ type: '*/*', limit: 60 * 1024 * 1024 }),
    async (req, res) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const catalog = readCatalog();
      const existingNames = new Set([
        ...catalog.cars.map((c) => c.name.toLowerCase()),
        ...catalog.props.map((p) => p.name.toLowerCase()),
        ...catalog.banners.map((b) => b.title.toLowerCase()),
      ]);
      const result = await inspectZipBuffer(buf, existingNames);
      if (!result.valid) {
        res.status(400).json({ error: result.error || 'Invalid ZIP package.' });
        return;
      }
      res.json({
        ok: true,
        totalUncompressed: result.totalUncompressed,
        entries: result.entries,
      });
    }
  );

  app.post(
    '/api/admin/zip/import',
    requirePerm('zip'),
    express.raw({ type: '*/*', limit: 60 * 1024 * 1024 }),
    async (req, res) => {
      const actor = getRequestAdmin(req)!;
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.byteLength < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        res.status(400).json({ error: 'Invalid ZIP archive.' });
        return;
      }
      let selections: Array<{ path: string; category: string }> = [];
      try {
        const rawSel = typeof req.query.selections === 'string' ? req.query.selections : '[]';
        const parsed = JSON.parse(rawSel) as unknown;
        if (Array.isArray(parsed)) {
          selections = parsed
            .filter((x): x is { path: string; category: string } => Boolean(x && typeof x.path === 'string' && typeof x.category === 'string'))
            .slice(0, 100);
        }
      } catch {
        res.status(400).json({ error: 'Invalid selection payload.' });
        return;
      }
      let zip: JSZip;
      try {
        zip = await JSZip.loadAsync(buf);
      } catch {
        res.status(400).json({ error: 'Unable to parse ZIP archive.' });
        return;
      }

      const catalog = readCatalog();
      const reportItems: Array<{ name: string; category: string; size: number; status: 'imported' | 'skipped' | 'rejected'; reason?: string }> = [];
      let importedCount = 0;
      let skippedCount = 0;
      let rejectedCount = 0;
      const sourceZipName = sanitizeString(req.query.fileName, 'package.zip', 64);

      for (const sel of selections) {
        if (!isZipPathSafe(sel.path) || sel.category === 'skip') {
          skippedCount++;
          reportItems.push({ name: path.posix.basename(sel.path), category: sel.category, size: 0, status: 'skipped', reason: 'Skipped or unsafe path.' });
          continue;
        }
        const entry = zip.files[sel.path];
        if (!entry || entry.dir) {
          skippedCount++;
          continue;
        }
        const baseName = path.posix.basename(sel.path);
        const ext = path.posix.extname(baseName).toLowerCase();
        const stem = sanitizeString(baseName.replace(/\.[^.]+$/, ''), 'Imported Asset', 64);
        const data = await entry.async('nodebuffer');
        if (data.byteLength > MAX_UPLOAD_BYTES) {
          rejectedCount++;
          reportItems.push({ name: stem, category: sel.category, size: data.byteLength, status: 'rejected', reason: 'Exceeds 45 MB limit.' });
          continue;
        }

        if (sel.category === 'banner' || sel.category === 'shop') {
          const magic = validateImageMagic(data);
          if (!magic) {
            rejectedCount++;
            reportItems.push({ name: stem, category: sel.category, size: data.byteLength, status: 'rejected', reason: 'Invalid image signature (PNG/JPG/WEBP only).' });
            continue;
          }
          const imgName = `${crypto.randomUUID()}.${magic}`;
          const targetDir = sel.category === 'banner' ? UPLOADS_BANNERS_DIR : UPLOADS_SHOP_DIR;
          const dest = resolveConfinedImageFile(targetDir, imgName);
          if (!dest) {
            rejectedCount++;
            continue;
          }
          fs.writeFileSync(dest, data);
          if (sel.category === 'banner') {
            catalog.banners.unshift({
              id: `bnr-${crypto.randomUUID().slice(0, 10)}`,
              placement: 'main_menu',
              title: stem,
              description: `Imported from ${sourceZipName}`,
              imageFileName: imgName,
              imageUrl: `/api/files/banners/${imgName}`,
              active: true,
              published: false,
              order: catalog.banners.length + 1,
              createdAt: Date.now(),
            });
          } else {
            catalog.shopItems.unshift({
              id: `shp-${crypto.randomUUID().slice(0, 10)}`,
              name: stem,
              description: `Imported from ${sourceZipName}`,
              category: 'seasonal',
              thumbnailFileName: imgName,
              thumbnailUrl: `/api/files/shop/${imgName}`,
              coinPrice: 2500,
              diamondPrice: 50,
              diamondEnabled: false,
              availability: 'available',
              stock: null,
              purchaseLimit: null,
              published: false,
              createdAt: Date.now(),
            });
          }
          importedCount++;
          reportItems.push({ name: stem, category: sel.category, size: data.byteLength, status: 'imported' });
          continue;
        }

        const fmt = ext.replace(/^\./, '') as ModelFormat;
        if (!ALLOWED_FORMATS.has(fmt) || !validateModelMagic(data, fmt)) {
          rejectedCount++;
          reportItems.push({ name: stem, category: sel.category, size: data.byteLength, status: 'rejected', reason: 'Invalid 3D model format/signature.' });
          continue;
        }

        const modelFileName = `${crypto.randomUUID()}.${fmt}`;
        if (sel.category === 'car') {
          const dest = resolveConfinedFile(UPLOADS_CARS_DIR, modelFileName);
          if (!dest) {
            rejectedCount++;
            continue;
          }
          fs.writeFileSync(dest, data);
          const uploadPos = getNextCarUploadPosition(catalog.cars);
          catalog.cars.unshift({
            id: `car-${crypto.randomUUID().slice(0, 12)}`,
            name: stem,
            category: 'Supercars',
            format: fmt,
            fileName: modelFileName,
            fileSize: data.byteLength,
            defaultColor: '#e11d2a',
            yawOffsetDeg: 0,
            scale: 1,
            topSpeed: 7,
            acceleration: 7,
            handling: 7,
            braking: 7,
            powerHp: 620,
            weightKg: 1420,
            price: 250000,
            rarity: 'RARE',
            stars: 4,
            ownershipMode: 'purchasable',
            published: false,
            sourceLabel: `ZIP · ${sourceZipName}`,
            createdAt: Date.now(),
            upgradeConfig: buildDefaultCarUpgradeConfig(uploadPos, 7, catalog.upgradePolicy, 'RARE'),
          });
        } else {
          const kind: EnvPropKind = ALLOWED_PROP_KINDS.has(sel.category as EnvPropKind)
            ? (sel.category as EnvPropKind)
            : 'environment';
          const dest = resolveConfinedFile(UPLOADS_PROPS_DIR, modelFileName);
          if (!dest) {
            rejectedCount++;
            continue;
          }
          fs.writeFileSync(dest, data);
          catalog.props.unshift({
            id: `prop-${crypto.randomUUID().slice(0, 12)}`,
            kind,
            name: stem,
            format: fmt,
            fileName: modelFileName,
            fileSize: data.byteLength,
            scale: 1,
            yawOffsetDeg: 0,
            collision: false,
            lodLevel: 'auto',
            density: 1,
            assignedBiomes: [],
            published: false,
            sourceLabel: `ZIP · ${sourceZipName}`,
            createdAt: Date.now(),
          });
        }
        importedCount++;
        reportItems.push({ name: stem, category: sel.category, size: data.byteLength, status: 'imported' });
      }

      writeCatalog(catalog);
      const record = {
        id: `zip-${crypto.randomUUID().slice(0, 10)}`,
        fileName: sourceZipName,
        totalFiles: selections.length,
        importedCount,
        skippedCount,
        rejectedCount,
        importedAt: Date.now(),
        actor: actor.username,
        items: reportItems,
      };
      appendZipImport(record);
      appendAuditLog({
        actor: actor.username,
        role: actor.role,
        action: 'zip.import',
        target: sourceZipName,
        details: `Imported ${importedCount}, skipped ${skippedCount}, rejected ${rejectedCount}.`,
      });
      res.status(201).json({ ok: true, report: record });
    }
  );

  // =========================================================
  // Banner Manager (10 Placements + Image Upload + Expiry)
  // =========================================================
  app.post(
    '/api/admin/banners/image',
    requirePerm('banners'),
    express.raw({ type: '*/*', limit: MAX_IMAGE_BYTES }),
    (req, res) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const ext = validateImageMagic(buf);
      if (!ext) {
        res.status(400).json({ error: 'Only valid PNG, JPG, or WEBP banner images are allowed.' });
        return;
      }
      const fileName = `${crypto.randomUUID()}.${ext}`;
      const dest = resolveConfinedImageFile(UPLOADS_BANNERS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid file path.' });
        return;
      }
      fs.writeFileSync(dest, buf);
      res.status(201).json({ ok: true, fileName, imageUrl: `/api/files/banners/${fileName}` });
    }
  );

  app.post('/api/admin/banners', requirePerm('banners'), (req, res) => {
    const placement = String(req.body?.placement || 'main_menu');
    if (!ALLOWED_BANNER_PLACEMENTS.has(placement)) {
      res.status(400).json({ error: 'Invalid banner placement.' });
      return;
    }
    const catalog = readCatalog();
    const banner: StoredBannerItem = {
      id: `bnr-${crypto.randomUUID().slice(0, 10)}`,
      placement,
      title: sanitizeString(req.body?.title, 'Featured Event', 80),
      description: sanitizeString(req.body?.description, '', 240),
      imageFileName: typeof req.body?.imageFileName === 'string' ? req.body.imageFileName : undefined,
      imageUrl: typeof req.body?.imageUrl === 'string' && /^(\/api\/files\/banners\/|https:\/\/)/.test(req.body.imageUrl)
        ? req.body.imageUrl.slice(0, 300)
        : undefined,
      startDate: typeof req.body?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.startDate) ? req.body.startDate : undefined,
      endDate: typeof req.body?.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.endDate) ? req.body.endDate : undefined,
      active: req.body?.active !== false,
      published: Boolean(req.body?.published),
      order: Math.round(clampNum(req.body?.order, 1, 999, catalog.banners.length + 1)),
      createdAt: Date.now(),
    };
    catalog.banners.push(banner);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'banner.create', target: banner.id, details: `Created banner "${banner.title}" (${placement}).` });
    res.status(201).json({ ok: true, banner });
  });

  app.patch('/api/admin/banners/:id', requirePerm('banners'), (req, res) => {
    const catalog = readCatalog();
    const b = catalog.banners.find((x) => x.id === req.params.id);
    if (!b) {
      res.status(404).json({ error: 'Banner not found.' });
      return;
    }
    if (req.body?.placement && ALLOWED_BANNER_PLACEMENTS.has(req.body.placement)) b.placement = req.body.placement;
    if (req.body?.title !== undefined) b.title = sanitizeString(req.body.title, b.title, 80);
    if (req.body?.description !== undefined) b.description = sanitizeString(req.body.description, '', 240);
    if (req.body?.startDate !== undefined) {
      b.startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.startDate)) ? String(req.body.startDate) : undefined;
    }
    if (req.body?.endDate !== undefined) {
      b.endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.endDate)) ? String(req.body.endDate) : undefined;
    }
    if (req.body?.active !== undefined) b.active = Boolean(req.body.active);
    if (req.body?.published !== undefined) b.published = Boolean(req.body.published);
    if (req.body?.order !== undefined) b.order = Math.round(clampNum(req.body.order, 1, 999, b.order));
    if (typeof req.body?.imageUrl === 'string' && /^(\/api\/files\/banners\/|https:\/\/)/.test(req.body.imageUrl)) {
      b.imageUrl = req.body.imageUrl.slice(0, 300);
    }
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'banner.update', target: b.id, details: `Updated banner "${b.title}" (published: ${b.published}).` });
    res.json({ ok: true, banner: b });
  });

  app.delete('/api/admin/banners/:id', requirePerm('banners'), (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.banners.findIndex((x) => x.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Banner not found.' });
      return;
    }
    const [removed] = catalog.banners.splice(idx, 1);
    writeCatalog(catalog);
    if (removed.imageFileName) {
      const target = resolveConfinedImageFile(UPLOADS_BANNERS_DIR, removed.imageFileName);
      if (target && fs.existsSync(target)) fs.unlinkSync(target);
    }
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'banner.delete', target: removed.id, details: `Deleted banner "${removed.title}".` });
    res.json({ ok: true });
  });

  // =========================================================
  // Shop Manager (CRUD + Thumbnail Upload)
  // =========================================================
  app.post(
    '/api/admin/shop/image',
    requirePerm('shop'),
    express.raw({ type: '*/*', limit: MAX_IMAGE_BYTES }),
    (req, res) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const ext = validateImageMagic(buf);
      if (!ext) {
        res.status(400).json({ error: 'Only valid PNG, JPG, or WEBP thumbnails are allowed.' });
        return;
      }
      const fileName = `${crypto.randomUUID()}.${ext}`;
      const dest = resolveConfinedImageFile(UPLOADS_SHOP_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid path.' });
        return;
      }
      fs.writeFileSync(dest, buf);
      res.status(201).json({ ok: true, fileName, thumbnailUrl: `/api/files/shop/${fileName}` });
    }
  );

  app.post('/api/admin/shop', requirePerm('shop'), (req, res) => {
    const category = String(req.body?.category || 'seasonal');
    if (!ALLOWED_SHOP_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid shop category.' });
      return;
    }
    const item: StoredShopItem = {
      id: `shp-${crypto.randomUUID().slice(0, 10)}`,
      name: sanitizeString(req.body?.name, 'New Shop Item', 64),
      description: sanitizeString(req.body?.description, '', 240),
      category,
      thumbnailFileName: typeof req.body?.thumbnailFileName === 'string' ? req.body.thumbnailFileName : undefined,
      thumbnailUrl: typeof req.body?.thumbnailUrl === 'string' && /^(\/api\/files\/shop\/|https:\/\/)/.test(req.body.thumbnailUrl)
        ? req.body.thumbnailUrl.slice(0, 300)
        : undefined,
      linkedCarId: typeof req.body?.linkedCarId === 'string' ? sanitizeString(req.body.linkedCarId, '', 64) || undefined : undefined,
      coinPrice: Math.round(clampNum(req.body?.coinPrice, 0, 50_000_000, 1500)),
      diamondPrice: Math.round(clampNum(req.body?.diamondPrice, 0, 1_000_000, 0)),
      diamondEnabled: Boolean(req.body?.diamondEnabled),
      availability: ['available', 'limited', 'sold_out'].includes(req.body?.availability) ? req.body.availability : 'available',
      stock: req.body?.stock === null || req.body?.stock === '' || req.body?.stock === undefined ? null : Math.max(0, Math.round(Number(req.body.stock) || 0)),
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.startDate || '')) ? String(req.body.startDate) : undefined,
      expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.expiryDate || '')) ? String(req.body.expiryDate) : undefined,
      purchaseLimit: req.body?.purchaseLimit ? Math.max(1, Math.round(Number(req.body.purchaseLimit) || 1)) : null,
      published: Boolean(req.body?.published),
      createdAt: Date.now(),
    };
    const catalog = readCatalog();
    catalog.shopItems.unshift(item);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'shop.create', target: item.id, details: `Created shop item "${item.name}" (${item.coinPrice} coins).` });
    res.status(201).json({ ok: true, item });
  });

  app.patch('/api/admin/shop/:id', requirePerm('shop'), (req, res) => {
    const catalog = readCatalog();
    const item = catalog.shopItems.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Shop item not found.' });
      return;
    }
    if (req.body?.name !== undefined) item.name = sanitizeString(req.body.name, item.name, 64);
    if (req.body?.description !== undefined) item.description = sanitizeString(req.body.description, '', 240);
    if (req.body?.category && ALLOWED_SHOP_CATEGORIES.has(req.body.category)) item.category = req.body.category;
    if (req.body?.coinPrice !== undefined) item.coinPrice = Math.round(clampNum(req.body.coinPrice, 0, 50_000_000, item.coinPrice));
    if (req.body?.diamondPrice !== undefined) item.diamondPrice = Math.round(clampNum(req.body.diamondPrice, 0, 1_000_000, item.diamondPrice));
    if (req.body?.diamondEnabled !== undefined) item.diamondEnabled = Boolean(req.body.diamondEnabled);
    if (['available', 'limited', 'sold_out'].includes(req.body?.availability)) item.availability = req.body.availability;
    if ('stock' in (req.body || {})) {
      item.stock = req.body.stock === null || req.body.stock === '' ? null : Math.max(0, Math.round(Number(req.body.stock) || 0));
    }
    if ('purchaseLimit' in (req.body || {})) {
      item.purchaseLimit = req.body.purchaseLimit === null || req.body.purchaseLimit === '' ? null : Math.max(1, Math.round(Number(req.body.purchaseLimit) || 1));
    }
    if (req.body?.published !== undefined) item.published = Boolean(req.body.published);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'shop.update', target: item.id, details: `Updated shop item "${item.name}".` });
    res.json({ ok: true, item });
  });

  app.delete('/api/admin/shop/:id', requirePerm('shop'), (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.shopItems.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Shop item not found.' });
      return;
    }
    const [removed] = catalog.shopItems.splice(idx, 1);
    writeCatalog(catalog);
    if (removed.thumbnailFileName) {
      const target = resolveConfinedImageFile(UPLOADS_SHOP_DIR, removed.thumbnailFileName);
      if (target && fs.existsSync(target)) fs.unlinkSync(target);
    }
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'shop.delete', target: removed.id, details: `Deleted shop item "${removed.name}".` });
    res.json({ ok: true });
  });

  // =========================================================
  // Career Level Overrides (1..100), Weather & Economy Config
  // =========================================================
  app.put('/api/admin/career/:level', requirePerm('career'), (req, res) => {
    const level = Math.round(Number(req.params.level));
    if (!Number.isFinite(level) || level < 1 || level > 100) {
      res.status(400).json({ error: 'Career level must be between 1 and 100.' });
      return;
    }
    const catalog = readCatalog();
    const publishing = req.body?.published !== false;
    const trackId = typeof req.body?.trackId === 'string' && req.body.trackId.trim()
      ? sanitizeString(req.body.trackId, `career-track-${String(level).padStart(3, '0')}`, 64)
      : `career-track-${String(level).padStart(3, '0')}`;
    if (publishing && !trackId) {
      res.status(400).json({ error: 'A career level cannot be published without an assigned track.' });
      return;
    }
    const ov: StoredCareerOverride = {
      level,
      title: req.body?.title ? sanitizeString(req.body.title, `Level ${level}`, 64) : undefined,
      trackId,
      aiCount: req.body?.aiCount !== undefined ? Math.round(clampNum(req.body.aiCount, 0, 12, 5)) : undefined,
      difficulty: ['easy', 'medium', 'hard'].includes(req.body?.difficulty) ? req.body.difficulty : undefined,
      weatherPreset: req.body?.weatherPreset ? sanitizeString(req.body.weatherPreset, 'clear', 24) : undefined,
      timeOfDay: req.body?.timeOfDay !== undefined ? clampNum(req.body.timeOfDay, 0, 24, 12) : undefined,
      rain: req.body?.rain !== undefined ? clampNum(req.body.rain, 0, 1, 0) : undefined,
      fog: req.body?.fog !== undefined ? clampNum(req.body.fog, 0, 1, 0.1) : undefined,
      windSpeed: req.body?.windSpeed !== undefined ? clampNum(req.body.windSpeed, 0, 100, 10) : undefined,
      baseCoins: req.body?.baseCoins !== undefined ? Math.round(clampNum(req.body.baseCoins, 100, 100000, 1000)) : undefined,
      rewardDiamonds: req.body?.rewardDiamonds !== undefined ? Math.round(clampNum(req.body.rewardDiamonds, 0, 5000, 0)) : undefined,
      objectiveText: req.body?.objectiveText ? sanitizeString(req.body.objectiveText, '', 120) : undefined,
      disabled: Boolean(req.body?.disabled),
      published: publishing,
    };
    catalog.careerOverrides[String(level)] = ov;
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'career.override', target: `level-${level}`, details: `Configured Career Level ${level} (${ov.weatherPreset || 'default'}).` });
    res.json({ ok: true, override: ov });
  });

  app.delete('/api/admin/career/:level', requirePerm('career'), (req, res) => {
    const level = String(Math.round(Number(req.params.level)));
    const catalog = readCatalog();
    delete catalog.careerOverrides[level];
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'career.reset', target: `level-${level}`, details: `Reset Career Level ${level} override to default.` });
    res.json({ ok: true });
  });

  app.patch('/api/admin/weather', requirePerm('weather'), (req, res) => {
    const catalog = readCatalog();
    const w = catalog.weatherOverrides;
    if (req.body?.dynamicWeatherEnabled !== undefined) w.dynamicWeatherEnabled = Boolean(req.body.dynamicWeatherEnabled);
    if (req.body?.transitionSpeed !== undefined) w.transitionSpeed = clampNum(req.body.transitionSpeed, 0.2, 3.0, w.transitionSpeed);
    if (req.body?.rainIntensityScale !== undefined) w.rainIntensityScale = clampNum(req.body.rainIntensityScale, 0, 2.0, w.rainIntensityScale);
    if (req.body?.fogDensityScale !== undefined) w.fogDensityScale = clampNum(req.body.fogDensityScale, 0, 2.0, w.fogDensityScale);
    if (req.body?.windStrengthScale !== undefined) w.windStrengthScale = clampNum(req.body.windStrengthScale, 0, 2.0, w.windStrengthScale);
    if (req.body?.visibilityScale !== undefined) w.visibilityScale = clampNum(req.body.visibilityScale, 0.4, 1.5, w.visibilityScale);
    if (req.body?.roadGripScale !== undefined) w.roadGripScale = clampNum(req.body.roadGripScale, 0.5, 1.3, w.roadGripScale);
    if (req.body?.wetEffectsScale !== undefined) w.wetEffectsScale = clampNum(req.body.wetEffectsScale, 0, 2.0, w.wetEffectsScale);
    if (req.body?.lightingIntensityScale !== undefined) w.lightingIntensityScale = clampNum(req.body.lightingIntensityScale, 0.5, 1.6, w.lightingIntensityScale);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'weather.update', target: 'global', details: `Updated global weather physics & visuals.` });
    res.json({ ok: true, weatherOverrides: w });
  });

  app.patch('/api/admin/economy', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'economy') && !roleHasPermission(actor.role, 'pricing')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    const { history, ...prevSnapshot } = catalog.economyConfig;
    const ec = catalog.economyConfig;
    if (Array.isArray(req.body?.dailyRewards7Day) && req.body.dailyRewards7Day.length === 7) {
      ec.dailyRewards7Day = req.body.dailyRewards7Day.map((v: unknown) => Math.round(clampNum(v, 100, 100000, 1000)));
    }
    if (req.body?.mpPositionRewards && typeof req.body.mpPositionRewards === 'object') {
      for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
        if (k in req.body.mpPositionRewards) {
          ec.mpPositionRewards[Number(k)] = Math.round(clampNum(req.body.mpPositionRewards[k], 0, 250000, ec.mpPositionRewards[Number(k)] || 1500));
        }
      }
    }
    if (req.body?.careerCleanRaceBonus !== undefined) ec.careerCleanRaceBonus = Math.round(clampNum(req.body.careerCleanRaceBonus, 0, 50000, ec.careerCleanRaceBonus));
    if (req.body?.careerAllObjectivesBonus !== undefined) ec.careerAllObjectivesBonus = Math.round(clampNum(req.body.careerAllObjectivesBonus, 0, 50000, ec.careerAllObjectivesBonus));
    if (req.body?.careerFirstCompletionBonus !== undefined) ec.careerFirstCompletionBonus = Math.round(clampNum(req.body.careerFirstCompletionBonus, 0, 100000, ec.careerFirstCompletionBonus));
    if (req.body?.careerChampionshipBonus !== undefined) ec.careerChampionshipBonus = Math.round(clampNum(req.body.careerChampionshipBonus, 0, 250000, ec.careerChampionshipBonus));
    if (req.body?.openWorldDiscoverCoins !== undefined) ec.openWorldDiscoverCoins = Math.round(clampNum(req.body.openWorldDiscoverCoins, 0, 50000, ec.openWorldDiscoverCoins));
    if (req.body?.openWorldLandmarkCoins !== undefined) ec.openWorldLandmarkCoins = Math.round(clampNum(req.body.openWorldLandmarkCoins, 0, 50000, ec.openWorldLandmarkCoins));
    if (req.body?.openWorldDistanceCoins !== undefined) ec.openWorldDistanceCoins = Math.round(clampNum(req.body.openWorldDistanceCoins, 0, 50000, ec.openWorldDistanceCoins));
    if (req.body?.openWorldCleanBonus !== undefined) ec.openWorldCleanBonus = Math.round(clampNum(req.body.openWorldCleanBonus, 0, 50000, ec.openWorldCleanBonus));
    if (req.body?.upgradePrices && typeof req.body.upgradePrices === 'object') {
      for (const k of Object.keys(ec.upgradePrices)) {
        if (k in req.body.upgradePrices) ec.upgradePrices[k] = Math.round(clampNum(req.body.upgradePrices[k], 0, 500000, ec.upgradePrices[k]));
      }
    }
    if (req.body?.customizationPrices && typeof req.body.customizationPrices === 'object') {
      for (const k of Object.keys(ec.customizationPrices)) {
        if (k in req.body.customizationPrices) ec.customizationPrices[k] = Math.round(clampNum(req.body.customizationPrices[k], 0, 500000, ec.customizationPrices[k]));
      }
    }
    ec.history = [
      {
        id: `ec-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: Date.now(),
        actor: actor.username,
        summary: sanitizeString(req.body?.summary, 'Updated economy & reward rates', 80),
        snapshot: JSON.parse(JSON.stringify(prevSnapshot)),
      },
      ...(history || []),
    ].slice(0, 20);
    writeCatalog(catalog);
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'economy.update', target: 'economyConfig', details: 'Updated pricing/reward rates (player balances untouched).' });
    res.json({ ok: true, economyConfig: ec });
  });

  app.post('/api/admin/economy/restore/:historyId', requirePerm('economy'), (req, res) => {
    const catalog = readCatalog();
    const found = catalog.economyConfig.history.find((h) => h.id === req.params.historyId);
    if (!found) {
      res.status(404).json({ error: 'History snapshot not found.' });
      return;
    }
    catalog.economyConfig = {
      ...JSON.parse(JSON.stringify(found.snapshot)),
      history: catalog.economyConfig.history,
    };
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'economy.restore', target: found.id, details: 'Restored previous pricing & reward configuration.' });
    res.json({ ok: true, economyConfig: catalog.economyConfig });
  });

  // =========================================================
  // Automatic Upgrade Progression Manager (100 GLB Cars)
  // =========================================================
  app.get('/api/admin/upgrade-progression', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    const orderedIds = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.id);
    const posMap = new Map<string, number>();
    orderedIds.forEach((id, i) => posMap.set(id, i + 1));
    res.json({
      upgradePolicy: catalog.upgradePolicy,
      cars: catalog.cars.map((c) => serializePublicCar(c, posMap.get(c.id) || 1, catalog.upgradePolicy)),
    });
  });

  app.patch('/api/admin/upgrade-progression', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'economy') && !roleHasPermission(actor.role, 'cars')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    catalog.upgradePolicy = sanitizeUpgradePolicy({
      ...catalog.upgradePolicy,
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
    });
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'upgrade_policy.update',
      target: 'upgradePolicy',
      details: `Updated upgrade progression (${catalog.upgradePolicy.formulaMode}, base ${catalog.upgradePolicy.basePrice}, step ${catalog.upgradePolicy.priceStep}).`,
    });
    res.json({ ok: true, upgradePolicy: catalog.upgradePolicy });
  });

  app.post('/api/admin/upgrade-progression/recalculate', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'economy') && !roleHasPermission(actor.role, 'cars')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const respectManual = req.body?.respectManual !== false;
    const catalog = readCatalog();
    const ordered = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt);
    let updatedCount = 0;
    ordered.forEach((car, idx) => {
      const pos = idx + 1;
      if (respectManual && (car.manualOverride || car.upgradeConfig?.manualOverride)) return;
      const nextCfg = buildDefaultCarUpgradeConfig(pos, car.topSpeed ?? 7, catalog.upgradePolicy, car.rarity);
      car.upgradeConfig = {
        ...nextCfg,
        ...(car.upgradeConfig?.customPrices ? { customPrices: car.upgradeConfig.customPrices } : {}),
        ...(car.upgradeConfig?.maxLevelByPart ? { maxLevelByPart: car.upgradeConfig.maxLevelByPart } : {}),
      };
      updatedCount++;
    });
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'upgrade_policy.recalculate',
      target: 'cars',
      details: `Recalculated upgrade limits for ${updatedCount} cars (existing player upgrades preserved).`,
    });
    res.json({
      ok: true,
      updatedCount,
      cars: catalog.cars.map((c, i) => serializePublicCar(c, i + 1, catalog.upgradePolicy)),
    });
  });

  app.patch('/api/admin/cars/:id/upgrade-config', requireAdmin, (req, res) => {
    const actor = getRequestAdmin(req)!;
    if (!roleHasPermission(actor.role, 'economy') && !roleHasPermission(actor.role, 'cars')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const catalog = readCatalog();
    const car = catalog.cars.find((c) => c.id === req.params.id);
    if (!car) {
      res.status(404).json({ error: 'Car not found.' });
      return;
    }
    const orderedIds = [...catalog.cars].sort((a, b) => a.createdAt - b.createdAt).map((c) => c.id);
    const pos = orderedIds.indexOf(car.id) + 1;
    const prev = ensureCarUpgradeConfig(car, Math.max(1, pos), catalog.upgradePolicy);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nextPos = body.uploadPosition !== undefined ? Math.round(clampNum(body.uploadPosition, 1, 500, prev.uploadPosition)) : prev.uploadPosition;
    const nextMax = body.maxLevel !== undefined
      ? Math.round(clampNum(body.maxLevel, 1, 60, prev.maxLevel))
      : computeMaxUpgradeLevelForPosition(nextPos, catalog.upgradePolicy);
    const nextSpeed = body.maxSpeedAfterUpgradesKmh !== undefined
      ? Math.round(clampNum(body.maxSpeedAfterUpgradesKmh, 150, 500, prev.maxSpeedAfterUpgradesKmh ?? computeDefaultMaxSpeedAfterUpgradesKmh(car.topSpeed, nextMax)))
      : prev.maxSpeedAfterUpgradesKmh ?? computeDefaultMaxSpeedAfterUpgradesKmh(car.topSpeed, nextMax);
    const nextPriceMult = body.priceMultiplier !== undefined
      ? Number(clampNum(body.priceMultiplier, 0.25, 10, prev.priceMultiplier ?? 1).toFixed(2))
      : prev.priceMultiplier ?? 1;
    const nextGainMult = body.gainMultiplier !== undefined
      ? Number(clampNum(body.gainMultiplier, 0.3, 3.0, prev.gainMultiplier ?? 1).toFixed(2))
      : prev.gainMultiplier ?? 1;

    const customPrices: Partial<Record<UpgradePartKey, number>> = { ...(prev.customPrices || {}) };
    if (body.customPrices && typeof body.customPrices === 'object') {
      for (const k of UPGRADE_PART_KEYS) {
        if (k in body.customPrices) {
          const val = Number(body.customPrices[k]);
          if (Number.isFinite(val) && val > 0) {
            customPrices[k] = Math.round(clampNum(val, 50, 500000, 500));
          } else {
            delete customPrices[k];
          }
        }
      }
    }

    const maxLevelByPart: Partial<Record<UpgradePartKey, number>> = { ...(prev.maxLevelByPart || {}) };
    if (body.maxLevelByPart && typeof body.maxLevelByPart === 'object') {
      for (const k of UPGRADE_PART_KEYS) {
        if (k in body.maxLevelByPart) {
          const val = Number(body.maxLevelByPart[k]);
          if (Number.isFinite(val) && val >= 1) {
            maxLevelByPart[k] = Math.round(clampNum(val, 1, 60, nextMax));
          } else {
            delete maxLevelByPart[k];
          }
        }
      }
    }

    car.upgradeConfig = {
      uploadPosition: nextPos,
      maxLevel: nextMax,
      maxSpeedAfterUpgradesKmh: nextSpeed,
      priceMultiplier: nextPriceMult,
      gainMultiplier: nextGainMult,
      manualOverride: body.manualOverride !== undefined ? Boolean(body.manualOverride) : true,
      ...(Object.keys(customPrices).length > 0 ? { customPrices } : {}),
      ...(Object.keys(maxLevelByPart).length > 0 ? { maxLevelByPart } : {}),
    };
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'car.upgrade_config',
      target: car.id,
      details: `Updated upgrade config for "${car.name}" (#${nextPos}, Max Lv ${nextMax}, Max ${nextSpeed} km/h).`,
    });
    res.json({ ok: true, car: serializePublicCar(car, nextPos, catalog.upgradePolicy) });
  });

  // News & Announcements Manager
  app.post('/api/admin/news', requirePerm('settings'), (req, res) => {
    const catalog = readCatalog();
    const cat = ['news', 'event', 'update', 'maintenance'].includes(req.body?.category) ? req.body.category : 'news';
    const item: StoredNewsItem = {
      id: `nws-${crypto.randomUUID().slice(0, 10)}`,
      title: sanitizeString(req.body?.title, 'Announcement', 96),
      body: sanitizeString(req.body?.body, '', 600),
      category: cat,
      published: req.body?.published !== false,
      createdAt: Date.now(),
    };
    catalog.news.unshift(item);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'news.create', target: item.id, details: `Published announcement "${item.title}".` });
    res.status(201).json({ ok: true, item });
  });

  app.delete('/api/admin/news/:id', requirePerm('settings'), (req, res) => {
    const catalog = readCatalog();
    catalog.news = catalog.news.filter((n) => n.id !== req.params.id);
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'news.delete', target: req.params.id, details: 'Deleted announcement.' });
    res.json({ ok: true });
  });

  // Player Management & Support Tickets
  app.get('/api/admin/players', requirePerm('players'), (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const all = Object.values(readPlayers()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
    const filtered = q
      ? all.filter((p) => p.playerName.toLowerCase().includes(q) || p.playerKey.toLowerCase().includes(q))
      : all;
    res.json({ players: filtered.slice(0, 200) });
  });

  app.patch('/api/admin/players/:playerKey', requirePerm('players'), (req, res) => {
    const key = sanitizePlayerKey(req.params.playerKey);
    const players = readPlayers();
    const p = players[key];
    if (!p) {
      res.status(404).json({ error: 'Player record not found.' });
      return;
    }
    if (['active', 'restricted', 'banned'].includes(req.body?.status)) {
      p.status = req.body.status;
    }
    if (req.body?.restrictionReason !== undefined) {
      p.restrictionReason = sanitizeString(req.body.restrictionReason, '', 160) || undefined;
    }
    if (req.body?.suspiciousFlag !== undefined) p.suspiciousFlag = Boolean(req.body.suspiciousFlag);
    writePlayers(players);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'player.moderate', target: p.playerKey, details: `Set status=${p.status} for ${p.playerName}.` });
    res.json({ ok: true, player: p });
  });

  app.get('/api/admin/support', requirePerm('support'), (_req, res) => {
    res.json({ tickets: readSupportTickets() });
  });

  app.patch('/api/admin/support/:id', requirePerm('support'), (req, res) => {
    const tickets = readSupportTickets();
    const t = tickets.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (['open', 'in_review', 'resolved'].includes(req.body?.status)) t.status = req.body.status;
    if (req.body?.adminNote !== undefined) t.adminNote = sanitizeString(req.body.adminNote, '', 300);
    t.updatedAt = Date.now();
    writeSupportTickets(tickets);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'support.update', target: t.id, details: `Updated ticket status to ${t.status}.` });
    res.json({ ok: true, ticket: t });
  });

  // Backup & Restore (Configuration & Asset Metadata ONLY — preserves player saves/wallets)
  app.get('/api/admin/backups', requirePerm('settings'), (_req, res) => {
    res.json({ backups: readBackupIndex() });
  });

  app.post('/api/admin/backups', requirePerm('settings'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const id = `bkp-${crypto.randomUUID().slice(0, 8)}`;
    const fileName = `backup-${Date.now()}-${id}.json`;
    const dest = resolveConfinedBackupFile(fileName);
    if (!dest) {
      res.status(500).json({ error: 'Unable to create backup file path.' });
      return;
    }
    const payload = {
      version: '3.0.0',
      createdAt: Date.now(),
      actor: actor.username,
      catalog,
      zipImports: readZipImports(),
    };
    const raw = JSON.stringify(payload, null, 2);
    fs.writeFileSync(dest, raw, 'utf8');
    const rec: BackupRecord = {
      id,
      fileName,
      label: sanitizeString(req.body?.label, 'Manual Config Backup', 64),
      sizeBytes: Buffer.byteLength(raw, 'utf8'),
      createdAt: Date.now(),
      actor: actor.username,
      includes: ['cars', 'maps', 'props', 'banners', 'shopItems', 'careerOverrides', 'weatherOverrides', 'economyConfig', 'news', 'settings'],
    };
    const idx = readBackupIndex();
    idx.unshift(rec);
    writeBackupIndex(idx);
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'backup.create', target: fileName, details: `Created backup "${rec.label}" (${rec.sizeBytes} B).` });
    res.status(201).json({ ok: true, backup: rec });
  });

  app.get('/api/admin/backups/:fileName/download', requirePerm('settings'), (req, res) => {
    const dest = resolveConfinedBackupFile(req.params.fileName);
    if (!dest || !fs.existsSync(dest)) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(dest)}"`);
    res.sendFile(dest);
  });

  app.post('/api/admin/backups/:fileName/restore', requirePerm('settings'), (req, res) => {
    const dest = resolveConfinedBackupFile(req.params.fileName);
    if (!dest || !fs.existsSync(dest)) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(dest, 'utf8')) as { catalog?: Partial<ServerCatalog> };
      if (!parsed.catalog || typeof parsed.catalog !== 'object') {
        res.status(400).json({ error: 'Backup archive is missing catalog configuration.' });
        return;
      }
      const current = readCatalog();
      const restored: ServerCatalog = {
        ...current,
        ...parsed.catalog,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.catalog.settings || {}) },
        weatherOverrides: { ...DEFAULT_WEATHER_OVERRIDE, ...(parsed.catalog.weatherOverrides || {}) },
        economyConfig: {
          ...DEFAULT_ECONOMY_CONFIG,
          ...(parsed.catalog.economyConfig || {}),
          history: current.economyConfig.history,
        },
      };
      writeCatalog(restored);
      const actor = getRequestAdmin(req)!;
      appendAuditLog({ actor: actor.username, role: actor.role, action: 'backup.restore', target: req.params.fileName, details: 'Restored configuration backup (player saves & wallets preserved).' });
      res.json({ ok: true });
    } catch {
      res.status(400).json({ error: 'Backup file could not be parsed.' });
    }
  });

  // =========================================================
  // Open World Map State, World Editor Layouts & AI Traffic
  // =========================================================
  app.get('/api/admin/open-world', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    res.json({
      openWorldState: catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER,
      worldPlacements: catalog.worldPlacements ?? [],
      worldDistributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
      trafficConfig: catalog.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER,
      worldLayoutBackups: (catalog.worldLayoutBackups ?? []).map((b) => ({
        id: b.id,
        label: b.label,
        createdAt: b.createdAt,
        actor: b.actor,
        placementCount: b.placementCount,
        activeMapId: b.activeMapId,
      })),
    });
  });

  app.put('/api/admin/open-world', requirePerm('env'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const prev = catalog.openWorldState ?? {
      ...DEFAULT_OPEN_WORLD_STATE_SERVER,
      archivedMaps: [],
      manualRoadCorridors: [],
    };
    const nextMapIdRaw = sanitizeString(req.body?.activeMapId, prev.activeMapId, 80);
    let nextMapId = prev.activeMapId;
    let nextMapName = prev.activeMapName;
    let archivedMaps = [...prev.archivedMaps];

    if (nextMapIdRaw === 'builtin') {
      if (prev.activeMapId !== 'builtin') {
        archivedMaps.unshift({
          id: `ow-arch-${crypto.randomUUID().slice(0, 8)}`,
          mapId: prev.activeMapId,
          name: prev.activeMapName,
          archivedAt: Date.now(),
          archivedBy: actor.username,
        });
        archivedMaps = archivedMaps.slice(0, 30);
      }
      nextMapId = 'builtin';
      nextMapName = 'Built-in Dravyron Open World';
    } else if (nextMapIdRaw !== prev.activeMapId) {
      const targetMap = catalog.maps.find((m) => m.id === nextMapIdRaw);
      if (!targetMap) {
        res.status(404).json({ error: 'Selected Open World map was not found in server catalog.' });
        return;
      }
      // Archive previous active environment safely (never deletes original assets)
      archivedMaps.unshift({
        id: `ow-arch-${crypto.randomUUID().slice(0, 8)}`,
        mapId: prev.activeMapId,
        name: prev.activeMapName,
        archivedAt: Date.now(),
        archivedBy: actor.username,
      });
      archivedMaps = archivedMaps.slice(0, 30);
      nextMapId = targetMap.id;
      nextMapName = targetMap.name;
    }

    const manualRoadCorridors =
      req.body?.manualRoadCorridors !== undefined
        ? sanitizeRoadCorridors(req.body.manualRoadCorridors)
        : prev.manualRoadCorridors;
    const roadConfidence: 'high' | 'low' =
      nextMapId === 'builtin' || manualRoadCorridors.some((c) => c.kind === 'road' || c.kind === 'highway')
        ? 'high'
        : 'low';

    const updated: OpenWorldStateRecord = {
      activeMapId: nextMapId,
      activeMapName: nextMapName,
      archivedMaps,
      manualRoadCorridors,
      roadDetectionConfidence: roadConfidence,
      publishedAt: req.body?.publish === true ? Date.now() : prev.publishedAt,
      updatedAt: Date.now(),
    };
    catalog.openWorldState = updated;
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'openworld.update',
      target: nextMapId,
      details: `Active Open World set to "${nextMapName}" (${manualRoadCorridors.length} manual road corridors).`,
    });
    res.json({ ok: true, openWorldState: updated });
  });

  app.get('/api/admin/world-placements', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    res.json({
      worldPlacements: catalog.worldPlacements ?? [],
      worldDistributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
    });
  });

  app.put('/api/admin/world-placements', requirePerm('env'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const prevPlacements = catalog.worldPlacements ?? [];
    const nextPlacements = sanitizeWorldPlacements(req.body?.placements);
    const nextDistConfig = sanitizeWorldDistConfig(
      req.body?.distributionConfig ?? catalog.worldDistributionConfig
    );

    // Auto-backup existing layout before overwriting non-empty state
    const backups = [...(catalog.worldLayoutBackups ?? [])];
    if (prevPlacements.length > 0 && req.body?.autoBackup !== false) {
      backups.unshift({
        id: `wlb-${crypto.randomUUID().slice(0, 8)}`,
        label: 'Auto-backup before save',
        createdAt: Date.now(),
        actor: actor.username,
        placementCount: prevPlacements.length,
        activeMapId: catalog.openWorldState?.activeMapId || 'builtin',
        placements: prevPlacements,
        distributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
        manualRoadCorridors: catalog.openWorldState?.manualRoadCorridors ?? [],
      });
    }
    catalog.worldLayoutBackups = backups.slice(0, 20);
    catalog.worldPlacements = nextPlacements;
    catalog.worldDistributionConfig = nextDistConfig;
    if (req.body?.publish === true) {
      catalog.openWorldState = {
        ...(catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER),
        publishedAt: Date.now(),
        updatedAt: Date.now(),
      };
    }
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: req.body?.publish === true ? 'openworld.publish' : 'openworld.save_layout',
      target: 'world-placements',
      details: `Saved ${nextPlacements.length} Open World placement(s) (mode: ${nextDistConfig.mode}).`,
    });
    res.json({
      ok: true,
      worldPlacements: nextPlacements,
      worldDistributionConfig: nextDistConfig,
      worldLayoutBackups: catalog.worldLayoutBackups.map((b) => ({
        id: b.id,
        label: b.label,
        createdAt: b.createdAt,
        actor: b.actor,
        placementCount: b.placementCount,
        activeMapId: b.activeMapId,
      })),
    });
  });

  app.get('/api/admin/world-backups', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    res.json({
      backups: (catalog.worldLayoutBackups ?? []).map((b) => ({
        id: b.id,
        label: b.label,
        createdAt: b.createdAt,
        actor: b.actor,
        placementCount: b.placementCount,
        activeMapId: b.activeMapId,
      })),
    });
  });

  app.post('/api/admin/world-backups', requirePerm('env'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const placements = catalog.worldPlacements ?? [];
    const rec: WorldLayoutBackupRecord = {
      id: `wlb-${crypto.randomUUID().slice(0, 8)}`,
      label: sanitizeString(req.body?.label, 'Manual World Snapshot', 64),
      createdAt: Date.now(),
      actor: actor.username,
      placementCount: placements.length,
      activeMapId: catalog.openWorldState?.activeMapId || 'builtin',
      placements,
      distributionConfig: catalog.worldDistributionConfig ?? DEFAULT_WORLD_DIST_CONFIG_SERVER,
      manualRoadCorridors: catalog.openWorldState?.manualRoadCorridors ?? [],
    };
    catalog.worldLayoutBackups = [rec, ...(catalog.worldLayoutBackups ?? [])].slice(0, 20);
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'openworld.backup',
      target: rec.id,
      details: `Created world layout backup "${rec.label}" (${rec.placementCount} items).`,
    });
    res.status(201).json({
      ok: true,
      backup: {
        id: rec.id,
        label: rec.label,
        createdAt: rec.createdAt,
        actor: rec.actor,
        placementCount: rec.placementCount,
        activeMapId: rec.activeMapId,
      },
    });
  });

  app.post('/api/admin/world-backups/:id/restore', requirePerm('env'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const target = (catalog.worldLayoutBackups ?? []).find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'World layout backup not found.' });
      return;
    }
    catalog.worldPlacements = sanitizeWorldPlacements(target.placements);
    catalog.worldDistributionConfig = sanitizeWorldDistConfig(target.distributionConfig);
    catalog.openWorldState = {
      ...(catalog.openWorldState ?? DEFAULT_OPEN_WORLD_STATE_SERVER),
      manualRoadCorridors: sanitizeRoadCorridors(target.manualRoadCorridors),
      updatedAt: Date.now(),
    };
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'openworld.restore',
      target: target.id,
      details: `Restored world layout backup "${target.label}" (${target.placementCount} items; player saves & original assets preserved).`,
    });
    res.json({
      ok: true,
      worldPlacements: catalog.worldPlacements,
      worldDistributionConfig: catalog.worldDistributionConfig,
      openWorldState: catalog.openWorldState,
    });
  });

  app.patch('/api/admin/traffic', requirePerm('settings'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const catalog = readCatalog();
    const merged = { ...(catalog.trafficConfig ?? DEFAULT_TRAFFIC_CONFIG_SERVER), ...(req.body || {}) };
    const next = sanitizeTrafficConfig(merged);
    catalog.trafficConfig = next;
    catalog.settings.allowTraffic = next.enabled;
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'traffic.update',
      target: 'trafficConfig',
      details: `Traffic ${next.enabled ? 'enabled' : 'disabled'} (${next.density}, count=${next.vehicleCount}, speed=${next.speedMultiplier}x, colors=${next.colorPalette.length}).`,
    });
    res.json({ ok: true, trafficConfig: next });
  });

  // =========================================================
  // Global Admin Publish & Version Control System
  // =========================================================
  app.get('/api/admin/publish/status', requireAdmin, (_req, res) => {
    const draft = readCatalog();
    const live = readPublishedRelease();
    res.json({
      publishStatus: buildPublishStatusSummary(draft, live),
      versions: readPublishVersionIndex(),
      validation: validateDraftForPublish(draft, live.catalog),
    });
  });

  app.post('/api/admin/publish/validate', requireAdmin, async (_req, res) => {
    const draft = readCatalog();
    const live = readPublishedRelease();
    await ensurePublishedAssetsOnDiskAsync(draft);
    res.json(validateDraftForPublish(draft, live.catalog));
  });

  app.post('/api/admin/publish/repair-missing', requirePerm('settings'), async (req, res) => {
    const actor = getRequestAdmin(req)!;
    const draft = readCatalog();
    const unpublishBroken = req.body?.unpublishMissing !== false;
    const recovery = await ensurePublishedAssetsOnDiskAsync(draft);
    const unpublished: string[] = [];

    if (unpublishBroken && recovery.stillMissing.length > 0) {
      const missingCars = new Set(recovery.stillMissing.filter((m) => m.kind === 'cars').map((m) => m.id));
      const missingMaps = new Set(recovery.stillMissing.filter((m) => m.kind === 'maps').map((m) => m.id));
      const missingProps = new Set(recovery.stillMissing.filter((m) => m.kind === 'props').map((m) => m.id));

      for (const c of draft.cars) {
        if (missingCars.has(c.id) && c.published) {
          c.published = false;
          unpublished.push(`car:${c.name}`);
        }
      }
      for (const m of draft.maps) {
        if (missingMaps.has(m.id) && m.published) {
          m.published = false;
          unpublished.push(`map:${m.name}`);
        }
      }
      for (const p of draft.props) {
        if (missingProps.has(p.id) && p.published) {
          p.published = false;
          unpublished.push(`prop:${p.name}`);
        }
      }
      if (draft.openWorldState?.activeMapId && draft.openWorldState.activeMapId !== 'builtin' && missingMaps.has(draft.openWorldState.activeMapId)) {
        draft.openWorldState = {
          ...draft.openWorldState,
          activeMapId: 'builtin',
          activeMapName: 'Built-in Dravyron Open World',
          roadDetectionConfidence: 'high',
        };
      }
      if (unpublished.length > 0) {
        writeCatalog(draft);
      }
    }

    const live = readPublishedRelease();
    const validation = validateDraftForPublish(draft, live.catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'publish.repair_missing',
      target: 'catalog',
      details: `Restored ${recovery.restored.length} file(s), moved ${unpublished.length} missing item(s) to Draft.`,
    });
    res.json({
      ok: true,
      restored: recovery.restored,
      unpublished,
      stillMissing: recovery.stillMissing,
      validation,
      publishStatus: buildPublishStatusSummary(draft, live),
    });
  });

  app.get('/api/admin/publish/preview', requireAdmin, (_req, res) => {
    const draft = readCatalog();
    const live = readPublishedRelease();
    res.json({
      draftStats: buildVersionStats(draft),
      liveStats: buildVersionStats(live.catalog),
      pendingChanges: computePendingChanges(draft, live.catalog),
      currentLiveVersion: live.meta.versionTag,
      validation: validateDraftForPublish(draft, live.catalog),
    });
  });

  app.get('/api/admin/storage-status', requireAdmin, async (req, res) => {
    const draft = readCatalog();
    const live = readPublishedRelease();
    const checkLive = req.query.check === '1' || req.query.check === 'true';
    const accessCheck = checkLive ? await checkGitHubStorageAccess() : undefined;
    res.json({
      ok: true,
      dataRoot: path.basename(DATA_ROOT),
      draftCars: draft.cars.length,
      publishedCars: live.catalog.cars.length,
      draftMaps: draft.maps.length,
      draftProps: draft.props.length,
      syncStatus: getRepoSyncStatus(),
      accessCheck,
    });
  });

  app.post('/api/admin/storage-sync', requirePerm('settings'), async (_req, res) => {
    const draft = readCatalog();
    const live = readPublishedRelease();
    const mergedAssets = [
      ...collectSyncAssetsFromCatalog(draft),
      ...collectSyncAssetsFromCatalog(live.catalog),
    ];
    const result = await syncPublishedDataToGitHub({
      dataRoot: DATA_ROOT,
      versionTag: live.meta.versionTag,
      reason: 'manual sync',
      assetFiles: mergedAssets,
    });
    res.json({
      ...result,
      syncStatus: getRepoSyncStatus(),
    });
  });

  app.post('/api/admin/publish', requirePerm('settings'), async (req, res) => {
    const actor = getRequestAdmin(req)!;
    const draft = readCatalog();
    const live = readPublishedRelease();

    // Guard against accidentally wiping live vehicles if draft was reset by a restart
    const confirmEmpty = req.body?.confirmEmptyCatalog === true;
    if (draft.cars.length === 0 && live.catalog.cars.length > 0 && !confirmEmpty) {
      res.status(409).json({
        ok: false,
        error: `Safety block: Draft has 0 vehicles while live ${live.meta.versionTag} has ${live.catalog.cars.length}. Refresh or restore first.`,
      });
      return;
    }

    // Auto-restore any missing published GLBs from local repo-data/ or GitHub before failing validation
    const recovery = await ensurePublishedAssetsOnDiskAsync(draft);
    const validation = validateDraftForPublish(draft, live.catalog);
    if (recovery.restored.length > 0) {
      validation.warnings.push(`Auto-restored ${recovery.restored.length} missing file(s) from backup storage before publishing.`);
    }
    if (!validation.ok) {
      res.status(400).json({
        ok: false,
        error: validation.errors[0]
          ? `Validation failed (${validation.errors.length}): ${validation.errors[0]}`
          : `Validation failed (${validation.errors.length} error(s)). Fix issues before publishing.`,
        validation,
      });
      return;
    }

    // Automatic pre-publish backup before altering live release
    const bkpId = `bkp-prepub-${crypto.randomUUID().slice(0, 8)}`;
    const bkpFile = `backup-${Date.now()}-${bkpId}.json`;
    const bkpDest = resolveConfinedBackupFile(bkpFile);
    if (bkpDest) {
      const bkpRaw = JSON.stringify(
        {
          version: '3.0.0',
          createdAt: Date.now(),
          actor: actor.username,
          reason: `Auto-backup before publishing v${live.meta.version + 1}`,
          catalog: live.catalog,
        },
        null,
        2
      );
      fs.writeFileSync(bkpDest, bkpRaw, 'utf8');
      const idx = readBackupIndex();
      idx.unshift({
        id: bkpId,
        fileName: bkpFile,
        label: `Pre-publish backup (before v${live.meta.version + 1})`,
        sizeBytes: Buffer.byteLength(bkpRaw, 'utf8'),
        createdAt: Date.now(),
        actor: actor.username,
        includes: ['cars', 'maps', 'props', 'banners', 'shopItems', 'openWorldState', 'worldPlacements', 'trafficConfig', 'settings'],
      });
      writeBackupIndex(idx);
    }

    const nextVersion = live.meta.version + 1;
    const checksum = computeCatalogChecksum(draft);
    const notes = sanitizeString(req.body?.notes, `Published update v${nextVersion}`, 240);
    const summary = validation.pendingChanges.length > 0 ? validation.pendingChanges : ['Verified republish of current draft'];

    const meta: ServerPublishedVersionMeta = {
      version: nextVersion,
      versionTag: `v${nextVersion}`,
      publishedAt: Date.now(),
      publishedBy: actor.username,
      notes,
      summary,
      checksum,
      sizeBytes: 0,
      stats: buildVersionStats(draft),
    };
    const release: ServerPublishedRelease = { meta, catalog: draft };
    const snapFile = resolveVersionSnapshotFile(nextVersion);
    if (!snapFile) {
      res.status(500).json({ ok: false, error: 'Failed to resolve version snapshot path.' });
      return;
    }

    // Atomic write to both live published release and immutable version snapshot
    const sizeBytes = writePublishedReleaseAtomic(release);
    meta.sizeBytes = sizeBytes;
    fs.writeFileSync(snapFile, JSON.stringify(release, null, 2), 'utf8');

    // Verify persisted live file matches checksum before reporting success!
    const verifiedLive = readPublishedRelease();
    const verified = verifiedLive.meta.version === nextVersion && computeCatalogChecksum(verifiedLive.catalog) === checksum;
    if (!verified) {
      res.status(500).json({
        ok: false,
        error: 'Publish verification failed on disk. Live environment was not confirmed updated.',
      });
      return;
    }

    const versions = [meta, ...readPublishVersionIndex()].slice(0, MAX_PUBLISH_VERSIONS);
    writePublishVersionIndex(versions);

    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'publish.global',
      target: meta.versionTag,
      details: `Published ${meta.versionTag} globally (${summary.join('; ')}) — checksum ${checksum}.`,
    });

    // Real-time push to ALL connected game sessions across all devices
    broadcastCatalogPublished({
      type: 'catalog:published',
      version: meta.version,
      versionTag: meta.versionTag,
      publishedAt: meta.publishedAt,
      publishedBy: meta.publishedBy,
      summary: meta.summary,
      checksum: meta.checksum,
    });

    // Atomic permanent backup to GitHub repo-data/ (includes ALL draft + published assets)
    const syncAssets = collectSyncAssetsFromCatalog(draft);
    const syncPromise = syncPublishedDataToGitHub({
      dataRoot: DATA_ROOT,
      versionTag: meta.versionTag,
      reason: 'publish',
      assetFiles: syncAssets,
    });
    const githubSync = await Promise.race([
      syncPromise,
      new Promise<{ enabled: boolean; ok: boolean; synced: number; skipped: number; failed: number; pending?: boolean }>((resolve) =>
        setTimeout(
          () => resolve({ enabled: Boolean((process.env.GITHUB_TOKEN || '').trim()), ok: true, synced: 0, skipped: 0, failed: 0, pending: true }),
          20_000
        )
      ),
    ]);

    const warnings = [...validation.warnings];
    if (githubSync.enabled && !githubSync.ok) {
      warnings.push(`GitHub permanent backup failed: ${'error' in githubSync && githubSync.error ? githubSync.error : 'Check GITHUB_TOKEN permissions.'}`);
    } else if (!githubSync.enabled) {
      warnings.push('GITHUB_TOKEN is not set — data is only on temporary disk and will reset on server restart.');
    }

    res.json({
      ok: true,
      verified: true,
      publishedVersion: meta,
      publishStatus: buildPublishStatusSummary(draft, verifiedLive),
      versions,
      warnings,
      githubSync,
      syncStatus: getRepoSyncStatus(),
    });
  });

  app.post('/api/admin/publish/rollback', requirePerm('settings'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const live = readPublishedRelease();
    const versions = readPublishVersionIndex();
    const requestedVersion = Number(req.body?.version);
    const targetMeta = Number.isInteger(requestedVersion)
      ? versions.find((v) => v.version === requestedVersion)
      : versions.find((v) => v.version < live.meta.version);

    if (!targetMeta) {
      res.status(404).json({ ok: false, error: 'No earlier published version found to roll back to.' });
      return;
    }

    const snapFile = resolveVersionSnapshotFile(targetMeta.version);
    if (!snapFile || !fs.existsSync(snapFile)) {
      res.status(404).json({ ok: false, error: `Snapshot file for ${targetMeta.versionTag} is missing on disk.` });
      return;
    }

    let snapshot: ServerPublishedRelease;
    try {
      snapshot = JSON.parse(fs.readFileSync(snapFile, 'utf8')) as ServerPublishedRelease;
    } catch {
      res.status(500).json({ ok: false, error: `Could not read snapshot file for ${targetMeta.versionTag}.` });
      return;
    }

    // Preserve pre-rollback draft in backup before restoring
    const nextVersion = live.meta.version + 1;
    const checksum = computeCatalogChecksum(snapshot.catalog);
    const rollbackMeta: ServerPublishedVersionMeta = {
      version: nextVersion,
      versionTag: `v${nextVersion}`,
      publishedAt: Date.now(),
      publishedBy: actor.username,
      notes: `Rollback to ${targetMeta.versionTag} (${targetMeta.notes})`,
      summary: [`Rolled back globally from ${live.meta.versionTag} to ${targetMeta.versionTag}`],
      checksum,
      sizeBytes: 0,
      isRollback: true,
      rolledBackFromVersion: live.meta.version,
      stats: buildVersionStats(snapshot.catalog),
    };
    const nextRelease: ServerPublishedRelease = { meta: rollbackMeta, catalog: snapshot.catalog };
    rollbackMeta.sizeBytes = writePublishedReleaseAtomic(nextRelease);
    const newSnap = resolveVersionSnapshotFile(nextVersion);
    if (newSnap) fs.writeFileSync(newSnap, JSON.stringify(nextRelease, null, 2), 'utf8');

    const syncDraft = req.body?.syncDraft !== false;
    if (syncDraft) {
      writeCatalog(snapshot.catalog);
    }

    const updatedVersions = [rollbackMeta, ...versions].slice(0, MAX_PUBLISH_VERSIONS);
    writePublishVersionIndex(updatedVersions);

    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'publish.rollback',
      target: rollbackMeta.versionTag,
      details: `Rolled back live game from ${live.meta.versionTag} to ${targetMeta.versionTag} (saved as ${rollbackMeta.versionTag}). Player saves untouched.`,
    });

    broadcastCatalogPublished({
      type: 'catalog:published',
      version: rollbackMeta.version,
      versionTag: rollbackMeta.versionTag,
      publishedAt: rollbackMeta.publishedAt,
      publishedBy: rollbackMeta.publishedBy,
      summary: rollbackMeta.summary,
      checksum: rollbackMeta.checksum,
      isRollback: true,
    });

    const verifiedLive = readPublishedRelease();
    res.json({
      ok: true,
      verified: true,
      publishedVersion: rollbackMeta,
      publishStatus: buildPublishStatusSummary(readCatalog(), verifiedLive),
      versions: updatedVersions,
    });
  });

  // =========================================================
  // Dual-Platform Ad Configuration, Genuine Stats & Rewards
  // =========================================================
  const AD_STATS_FILE = path.resolve(DATA_ROOT, 'ad_stats.json');
  const ALLOWED_AD_EVENTS = new Set(['loaded', 'impression', 'failed', 'closed', 'reward_completed']);
  const AD_REWARD_LOG = new Map<string, { lastMs: number; dayKey: string; count: number }>();

  interface StoredAdStats {
    totalLoaded: number;
    totalImpressions: number;
    totalFailed: number;
    totalClosed: number;
    totalRewardsCompleted: number;
    totalCoinsRewarded: number;
    totalDiamondsRewarded: number;
    byPlacement: Record<string, { loaded: number; impressions: number; failed: number; rewards: number }>;
    lastEventAt: number | null;
  }

  const readAdStats = (): StoredAdStats => {
    try {
      if (fs.existsSync(AD_STATS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(AD_STATS_FILE, 'utf8')) as Partial<StoredAdStats>;
        return {
          totalLoaded: Number(parsed.totalLoaded) || 0,
          totalImpressions: Number(parsed.totalImpressions) || 0,
          totalFailed: Number(parsed.totalFailed) || 0,
          totalClosed: Number(parsed.totalClosed) || 0,
          totalRewardsCompleted: Number(parsed.totalRewardsCompleted) || 0,
          totalCoinsRewarded: Number(parsed.totalCoinsRewarded) || 0,
          totalDiamondsRewarded: Number(parsed.totalDiamondsRewarded) || 0,
          byPlacement: parsed.byPlacement && typeof parsed.byPlacement === 'object' ? parsed.byPlacement : {},
          lastEventAt: typeof parsed.lastEventAt === 'number' ? parsed.lastEventAt : null,
        };
      }
    } catch {
      // return clean zero baseline
    }
    return {
      totalLoaded: 0,
      totalImpressions: 0,
      totalFailed: 0,
      totalClosed: 0,
      totalRewardsCompleted: 0,
      totalCoinsRewarded: 0,
      totalDiamondsRewarded: 0,
      byPlacement: {},
      lastEventAt: null,
    };
  };

  const writeAdStats = (stats: StoredAdStats) => {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
    const tmp = `${AD_STATS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(stats, null, 2), 'utf8');
    fs.renameSync(tmp, AD_STATS_FILE);
  };

  app.get('/api/admin/ads/stats', requireAdmin, (_req, res) => {
    const s = readAdStats();
    res.json({
      ...s,
      revenueReportingConnected: Boolean(process.env.ADMOB_REPORTING_API_KEY && process.env.ADMOB_PUBLISHER_ID),
    });
  });

  app.patch('/api/admin/ads', requirePerm('settings'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const raw = req.body?.adConfig;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      res.status(400).json({ error: 'Invalid ad configuration payload.' });
      return;
    }
    const serialized = JSON.stringify(raw);
    if (serialized.length > 64000) {
      res.status(400).json({ error: 'Ad configuration payload exceeds size limit.' });
      return;
    }
    const catalog = readCatalog();
    // Save strictly to Admin DRAFT — live game remains unchanged until PUBLISH TO ALL PLAYERS!
    const nextCfg = { ...(raw as Record<string, unknown>), updatedAt: Date.now() };
    catalog.adConfig = nextCfg;
    writeCatalog(catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'ads.save_draft',
      target: 'adConfig',
      details: 'Saved Android AdMob & Website ad settings to draft (not yet live).',
    });
    res.json({
      ok: true,
      adConfig: nextCfg,
      publishStatus: buildPublishStatusSummary(catalog, readPublishedRelease()),
    });
  });

  app.post('/api/ads/event', (req, res) => {
    const placementId = sanitizeString(req.body?.placementId, '', 48);
    const eventType = sanitizeString(req.body?.eventType, '', 24);
    if (!placementId || !ALLOWED_AD_EVENTS.has(eventType)) {
      res.status(400).json({ error: 'Invalid ad event payload.' });
      return;
    }
    const s = readAdStats();
    if (!s.byPlacement[placementId]) {
      s.byPlacement[placementId] = { loaded: 0, impressions: 0, failed: 0, rewards: 0 };
    }
    if (eventType === 'loaded') {
      s.totalLoaded++;
      s.byPlacement[placementId].loaded++;
    } else if (eventType === 'impression') {
      s.totalImpressions++;
      s.byPlacement[placementId].impressions++;
    } else if (eventType === 'failed') {
      s.totalFailed++;
      s.byPlacement[placementId].failed++;
    } else if (eventType === 'closed') {
      s.totalClosed++;
    } else if (eventType === 'reward_completed') {
      s.totalRewardsCompleted++;
      s.byPlacement[placementId].rewards++;
    }
    s.lastEventAt = Date.now();
    writeAdStats(s);
    res.json({ ok: true });
  });

  app.post('/api/ads/reward-claim', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    const sdkConfirmed = req.body?.sdkConfirmed === true;
    if (!playerKey || !sdkConfirmed) {
      res.status(400).json({ error: 'Reward requires verified official SDK callback and valid player session.' });
      return;
    }
    const live = readPublishedRelease();
    const adCfg = (live.catalog.adConfig || {}) as {
      android?: { enabled?: boolean; placements?: Record<string, { enabled?: boolean }> };
      reward?: { enabled?: boolean; rewardType?: 'coins' | 'diamonds'; rewardAmount?: number; cooldownSeconds?: number; dailyCap?: number };
    };
    const rewardCfg = adCfg.reward;
    if (!rewardCfg?.enabled || !adCfg.android?.enabled || !adCfg.android?.placements?.rewarded_bonus?.enabled) {
      res.status(403).json({ error: 'Rewarded video ads are currently disabled.' });
      return;
    }
    const cooldownMs = Math.max(15, Number(rewardCfg.cooldownSeconds) || 60) * 1000;
    const dailyCap = Math.max(1, Math.min(30, Number(rewardCfg.dailyCap) || 10));
    const dayKey = new Date().toISOString().slice(0, 10);
    const now = Date.now();
    const prev = AD_REWARD_LOG.get(playerKey);
    if (prev && now - prev.lastMs < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - (now - prev.lastMs)) / 1000);
      res.status(429).json({ error: `Please wait ${waitSec}s before watching another rewarded ad.` });
      return;
    }
    const todayCount = prev && prev.dayKey === dayKey ? prev.count : 0;
    if (todayCount >= dailyCap) {
      res.status(429).json({ error: `Daily rewarded ad limit reached (${dailyCap}/${dailyCap}).` });
      return;
    }
    AD_REWARD_LOG.set(playerKey, { lastMs: now, dayKey, count: todayCount + 1 });

    const rewardType: 'coins' | 'diamonds' = rewardCfg.rewardType === 'diamonds' ? 'diamonds' : 'coins';
    const rewardAmount = Math.max(1, Math.min(25000, Math.round(Number(rewardCfg.rewardAmount) || 1500)));

    const stats = readAdStats();
    stats.totalRewardsCompleted++;
    if (!stats.byPlacement.rewarded_bonus) {
      stats.byPlacement.rewarded_bonus = { loaded: 0, impressions: 0, failed: 0, rewards: 0 };
    }
    stats.byPlacement.rewarded_bonus.rewards++;
    if (rewardType === 'diamonds') stats.totalDiamondsRewarded += rewardAmount;
    else stats.totalCoinsRewarded += rewardAmount;
    stats.lastEventAt = now;
    writeAdStats(stats);

    res.json({ ok: true, rewardType, rewardAmount, remainingToday: dailyCap - (todayCount + 1) });
  });

  app.post('/api/admin/publish/discard-draft', requirePerm('settings'), (req, res) => {
    const actor = getRequestAdmin(req)!;
    const live = readPublishedRelease();
    const draft = readCatalog();
    // Save backup of discarded draft just in case
    const bkpId = `bkp-draft-${crypto.randomUUID().slice(0, 8)}`;
    const bkpFile = `backup-${Date.now()}-${bkpId}.json`;
    const bkpDest = resolveConfinedBackupFile(bkpFile);
    if (bkpDest) {
      const bkpRaw = JSON.stringify({ version: '3.0.0', createdAt: Date.now(), actor: actor.username, reason: 'Draft discarded', catalog: draft }, null, 2);
      fs.writeFileSync(bkpDest, bkpRaw, 'utf8');
      const idx = readBackupIndex();
      idx.unshift({
        id: bkpId,
        fileName: bkpFile,
        label: 'Auto-backup of discarded draft',
        sizeBytes: Buffer.byteLength(bkpRaw, 'utf8'),
        createdAt: Date.now(),
        actor: actor.username,
        includes: ['draft'],
      });
      writeBackupIndex(idx);
    }
    writeCatalog(live.catalog);
    appendAuditLog({
      actor: actor.username,
      role: actor.role,
      action: 'publish.discard_draft',
      target: live.meta.versionTag,
      details: `Reset Admin draft to live version ${live.meta.versionTag}.`,
    });
    res.json({
      ok: true,
      publishStatus: buildPublishStatusSummary(live.catalog, live),
    });
  });

  // Activity / Audit Logs
  app.get('/api/admin/audit', requirePerm('logs'), (_req, res) => {
    res.json({ logs: readAuditLogs().slice(0, 200) });
  });

  // Admin RBAC Accounts (Super Admin ONLY)
  app.get('/api/admin/users', requireAdmin, (req, res) => {
    const session = getRequestAdmin(req)!;
    if (session.role !== 'super_admin') {
      res.status(403).json({ error: 'Only Super Admin can manage administrator accounts.' });
      return;
    }
    const list = readAdminAccounts().map(toPublicAdminAccount);
    res.json({
      roles: ALL_ADMIN_ROLES,
      rolePermissions: ROLE_PERMISSIONS,
      users: [
        { id: 'primary-super', username: 'SuperAdmin', role: 'super_admin' as AdminRole, active: true, createdAt: 0, isEnvSuperAdmin: Boolean(getEnvAdminPassword()) },
        ...list,
      ],
    });
  });

  app.post('/api/admin/users', requireAdmin, (req, res) => {
    const session = getRequestAdmin(req)!;
    if (session.role !== 'super_admin') {
      res.status(403).json({ error: 'Only Super Admin can create administrator accounts.' });
      return;
    }
    const username = sanitizeString(req.body?.username, '', 32).replace(/[^a-zA-Z0-9_.-]/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = String(req.body?.role || 'support_admin') as AdminRole;
    if (username.length < 3) {
      res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, _, ., -).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be 8–128 characters.' });
      return;
    }
    if (!ALL_ADMIN_ROLES.includes(role)) {
      res.status(400).json({ error: 'Invalid admin role.' });
      return;
    }
    const accounts = readAdminAccounts();
    if (accounts.some((a) => a.username.toLowerCase() === username.toLowerCase()) || username.toLowerCase() === 'superadmin') {
      res.status(409).json({ error: 'An admin account with this username already exists.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(password, salt).toString('hex');
    const acc: AdminAccountRecord = {
      id: `adm-${crypto.randomUUID().slice(0, 10)}`,
      username,
      role,
      salt,
      hash,
      active: true,
      createdAt: Date.now(),
    };
    accounts.push(acc);
    writeAdminAccounts(accounts);
    appendAuditLog({ actor: session.username, role: session.role, action: 'admin.user_create', target: acc.username, details: `Created admin account with role ${acc.role}.` });
    res.status(201).json({ ok: true, user: toPublicAdminAccount(acc) });
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
    const session = getRequestAdmin(req)!;
    if (session.role !== 'super_admin') {
      res.status(403).json({ error: 'Only Super Admin can remove administrator accounts.' });
      return;
    }
    if (req.params.id === 'primary-super' || req.params.id === session.adminId) {
      res.status(400).json({ error: 'Cannot delete the primary or currently active Super Admin account.' });
      return;
    }
    const accounts = readAdminAccounts();
    const target = accounts.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Admin account not found.' });
      return;
    }
    writeAdminAccounts(accounts.filter((a) => a.id !== req.params.id));
    for (const [tok, s] of adminSessions.entries()) {
      if (s.adminId === req.params.id) {
        revokedTokenHashes.add(hashAdminToken(tok));
        adminSessions.delete(tok);
      }
    }
    try {
      revokePersistedSessionsForAdmin(req.params.id);
    } catch {
      // non-fatal
    }
    appendAuditLog({ actor: session.username, role: session.role, action: 'admin.user_delete', target: target.username, details: `Removed admin account (${target.role}).` });
    res.json({ ok: true });
  });

  app.patch('/api/admin/settings', requirePerm('settings'), (req, res) => {
    const catalog = readCatalog();
    const s = catalog.settings;
    if (req.body?.title !== undefined) s.title = sanitizeString(req.body.title, s.title, 40);
    if (req.body?.subtitle !== undefined) s.subtitle = sanitizeString(req.body.subtitle, s.subtitle, 60);
    if (req.body?.defaultWeatherPreset !== undefined) {
      s.defaultWeatherPreset = sanitizeString(req.body.defaultWeatherPreset, s.defaultWeatherPreset, 24);
    }
    if (req.body?.defaultLaps !== undefined) s.defaultLaps = Math.round(clampNum(req.body.defaultLaps, 1, 10, s.defaultLaps));
    if (req.body?.defaultAiOpponents !== undefined) {
      s.defaultAiOpponents = Math.round(clampNum(req.body.defaultAiOpponents, 0, 12, s.defaultAiOpponents));
    }
    if (req.body?.allowWeatherChange !== undefined) s.allowWeatherChange = Boolean(req.body.allowWeatherChange);
    if (req.body?.allowMultiplayer !== undefined) s.allowMultiplayer = Boolean(req.body.allowMultiplayer);
    if (req.body?.builtinTracksEnabled !== undefined) s.builtinTracksEnabled = Boolean(req.body.builtinTracksEnabled);
    if (Array.isArray(req.body?.disabledBuiltinBiomes)) {
      s.disabledBuiltinBiomes = req.body.disabledBuiltinBiomes.filter(
        (b: unknown): b is string => typeof b === 'string' && ALLOWED_BIOMES.has(b)
      );
    }
    if (req.body?.allowDamage !== undefined) s.allowDamage = Boolean(req.body.allowDamage);
    if (req.body?.allowTraffic !== undefined) s.allowTraffic = Boolean(req.body.allowTraffic);
    if (req.body?.allowCarCustomization !== undefined) s.allowCarCustomization = Boolean(req.body.allowCarCustomization);
    if (req.body?.maxPlayersPerRoom !== undefined) {
      s.maxPlayersPerRoom = Math.round(clampNum(req.body.maxPlayersPerRoom, 2, 8, s.maxPlayersPerRoom));
    }
    if (req.body?.announcement !== undefined) {
      s.announcement = typeof req.body.announcement === 'string'
        ? req.body.announcement.replace(/[<>]/g, '').trim().slice(0, 140)
        : '';
    }
    if (req.body?.gameVersion !== undefined) s.gameVersion = sanitizeString(req.body.gameVersion, '3.0.0', 20);
    if (req.body?.maintenanceMode !== undefined) s.maintenanceMode = Boolean(req.body.maintenanceMode);
    if (req.body?.maintenanceMessage !== undefined) s.maintenanceMessage = sanitizeString(req.body.maintenanceMessage, '', 180);
    if (req.body?.featuredCarId !== undefined) s.featuredCarId = sanitizeString(req.body.featuredCarId, 'builtin-gt3', 64);
    if (req.body?.defaultStarterCarId !== undefined) s.defaultStarterCarId = sanitizeString(req.body.defaultStarterCarId, 'builtin-gt3', 64);
    if (req.body?.defaultNewPlayerCoins !== undefined) s.defaultNewPlayerCoins = Math.round(clampNum(req.body.defaultNewPlayerCoins, 0, 1_000_000, 5000));
    if (req.body?.garageEnvironment !== undefined) s.garageEnvironment = sanitizeString(req.body.garageEnvironment, 'luxury_showroom', 32);
    if (req.body?.introEnabled !== undefined) s.introEnabled = Boolean(req.body.introEnabled);
    if (req.body?.notificationsEnabled !== undefined) s.notificationsEnabled = Boolean(req.body.notificationsEnabled);
    if (['low', 'medium', 'high', 'ultra'].includes(req.body?.defaultGraphicsQuality)) s.defaultGraphicsQuality = req.body.defaultGraphicsQuality;
    if (req.body?.mobileControlsEnabled !== undefined) s.mobileControlsEnabled = Boolean(req.body.mobileControlsEnabled);
    if (['buttons', 'wheel', 'tilt'].includes(req.body?.defaultSteeringMode)) s.defaultSteeringMode = req.body.defaultSteeringMode;
    if (req.body?.defaultMasterVolume !== undefined) s.defaultMasterVolume = clampNum(req.body.defaultMasterVolume, 0, 1, 0.35);
    if (req.body?.treeDensity !== undefined) s.treeDensity = clampNum(req.body.treeDensity, 0.2, 2.0, 1.0);
    if (typeof req.body?.logoUrl === 'string' && (req.body.logoUrl === '' || /^(\/|https:\/\/)/.test(req.body.logoUrl))) {
      s.logoUrl = req.body.logoUrl.slice(0, 300);
    }
    if (typeof req.body?.menuBackgroundUrl === 'string' && (req.body.menuBackgroundUrl === '' || /^(\/|https:\/\/)/.test(req.body.menuBackgroundUrl))) {
      s.menuBackgroundUrl = req.body.menuBackgroundUrl.slice(0, 300);
    }
    writeCatalog(catalog);
    const actor = getRequestAdmin(req)!;
    appendAuditLog({ actor: actor.username, role: actor.role, action: 'settings.update', target: 'gameSettings', details: `Updated settings (v${s.gameVersion}, maintenance: ${s.maintenanceMode}).` });
    res.json({ ok: true, settings: s });
  });

  // Health & active public room list endpoint
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: serializePublicRooms() });
  });

  // =========================================================
  // Shared IST Daily Rewards & Real Multiplayer Leaderboard
  // =========================================================
  app.get('/api/daily-reward/status', (req, res) => {
    const playerKey = sanitizePlayerKey(req.query.playerKey);
    const todayKey = getIstDateKey();
    const nextResetMs = getMsUntilNextIstReset();
    if (!playerKey) {
      res.status(400).json({ error: 'Valid playerKey is required.' });
      return;
    }
    const store = readEconomy();
    const state = store.daily[playerKey] ?? { lastClaimDate: null, streak: 0, history: [] };
    const claimedToday = state.lastClaimDate === todayKey;
    const prevKey = getPreviousIstDateKey();
    const currentStreak =
      state.lastClaimDate === todayKey || state.lastClaimDate === prevKey ? state.streak : 0;
    const nextDay = claimedToday
      ? ((currentStreak % 7) + 1)
      : ((currentStreak % 7) + 1);
    res.json({
      todayKey,
      claimedToday,
      streak: currentStreak,
      nextDay,
      nextRewardCoins: DAILY_REWARDS_7DAY[Math.max(0, Math.min(6, nextDay - 1))],
      nextResetMs,
      history: state.history.slice(0, 14),
    });
  });

  app.post('/api/daily-reward/claim', (req, res) => {
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!playerKey) {
      res.status(400).json({ error: 'Valid playerKey is required.' });
      return;
    }
    const todayKey = getIstDateKey();
    const prevKey = getPreviousIstDateKey();
    const store = readEconomy();
    const existing = store.daily[playerKey] ?? { lastClaimDate: null, streak: 0, history: [] };
    if (existing.lastClaimDate === todayKey) {
      res.status(409).json({
        error: 'Daily reward already claimed today (IST reset at 00:00 IST).',
        claimedToday: true,
        nextResetMs: getMsUntilNextIstReset(),
        streak: existing.streak,
        history: existing.history.slice(0, 14),
      });
      return;
    }
    const newStreak = existing.lastClaimDate === prevKey ? existing.streak + 1 : 1;
    const day = ((newStreak - 1) % 7) + 1;
    const coins = DAILY_REWARDS_7DAY[day - 1];
    const item: DailyClaimHistoryItem = {
      dateKey: todayKey,
      day,
      coins,
      claimedAt: Date.now(),
    };
    const nextState: PlayerDailyState = {
      lastClaimDate: todayKey,
      streak: newStreak,
      history: [item, ...(existing.history || [])].slice(0, 30),
    };
    store.daily[playerKey] = nextState;
    writeEconomy(store);
    res.json({
      ok: true,
      todayKey,
      day,
      streak: newStreak,
      coins,
      nextResetMs: getMsUntilNextIstReset(),
      history: nextState.history.slice(0, 14),
    });
  });

  app.get('/api/leaderboard', (_req, res) => {
    res.json({ entries: readLeaderboard().slice(0, 50) });
  });

  app.post('/api/multiplayer/claim-reward', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const playerKey = sanitizePlayerKey(req.body?.playerKey);
    if (!token || !playerKey) {
      res.status(400).json({ error: 'Invalid reward claim request.' });
      return;
    }
    const now = Date.now();
    for (const [k, v] of issuedRewardTokens.entries()) {
      if (v.expiresAt <= now) issuedRewardTokens.delete(k);
    }
    const record = issuedRewardTokens.get(token);
    if (!record) {
      res.status(404).json({ error: 'Reward token not found or expired.' });
      return;
    }
    if (record.playerKey !== playerKey) {
      res.status(403).json({ error: 'Reward token does not belong to this player.' });
      return;
    }
    if (record.consumed) {
      res.status(409).json({ error: 'Reward already claimed.' });
      return;
    }
    record.consumed = true;
    res.json({
      ok: true,
      position: record.position,
      baseCoins: record.baseCoins,
      cleanBonus: record.cleanBonus,
      championshipBonus: record.championshipBonus,
      totalCoins: record.totalCoins,
      roomId: record.roomId,
      mode: record.mode,
    });
  });

  // Admin-only external URL proxy for importing road data or 3D models
  app.post('/api/import-model', requireAdmin, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid 3D model URL.' });
      return;
    }
    try {
      const { buf, hostname, contentType } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Source-Host', hostname);
      res.send(buf);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch 3D model from URL.' });
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const broadcastPublicRooms = () => {
    const raw = JSON.stringify({ type: 'rooms:list', rooms: serializePublicRooms() });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  broadcastCatalogPublished = (payload: Record<string, unknown>) => {
    const raw = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 12);
    let currentRoomId: string | null = null;

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const createPublicRoom = (msg: Record<string, unknown>): Room => {
      const roomId = generateRoomCode();
      const name = sanitizeString(msg.name, 'Driver', 20);
      const playerKey = sanitizePlayerKey(msg.playerKey) || `guest-${clientId}`;
      const color = sanitizeColor(msg.color);
      const modeRaw = String(msg.mode || 'quick_race') as MultiplayerMode;
      const mode: MultiplayerMode = ALLOWED_MP_MODES.has(modeRaw) ? modeRaw : 'quick_race';
      const isPrivate = Boolean(msg.isPrivate) || mode === 'private_room';
      const trackId = sanitizeString(msg.trackId, 'grandprix-01', 64);
      const customTrack = sanitizeCustomTrack(msg.customTrack);
      const trackName = sanitizeString(
        msg.trackName,
        typeof customTrack?.name === 'string' ? customTrack.name : 'Grand Prix Circuit',
        64
      );
      const roomName = sanitizeString(msg.roomName, `${name}'s Lobby`, 40);
      const weather = sanitizeWeather(msg.weather, DEFAULT_WEATHER);
      const laps = Math.max(1, Math.min(10, Number(msg.laps) || 3));

      const member: Member = {
        id: clientId,
        playerKey,
        name,
        color,
        isHost: true,
        ready: true,
        finished: false,
        finishTimeMs: null,
        cleanRace: true,
        lap: 1,
        progress: 0,
        rewardIssued: false,
        ws,
      };
      const room: Room = {
        roomId,
        roomName,
        mode,
        isPrivate,
        hostId: clientId,
        trackId,
        trackName,
        customTrack,
        weather,
        laps,
        status: 'lobby',
        countdownValue: 0,
        raceStartTime: null,
        members: new Map([[clientId, member]]),
        countdownTimer: null,
      };
      rooms.set(roomId, room);
      currentRoomId = roomId;
      send({ type: 'room:state', room: serializeRoom(room) });
      broadcastPublicRooms();
      return room;
    };

    const leaveCurrentRoom = () => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      currentRoomId = null;
      if (!room) return;
      room.members.delete(clientId);
      if (room.members.size === 0) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        rooms.delete(room.roomId);
        broadcastPublicRooms();
        return;
      }
      if (room.hostId === clientId) {
        const nextHost = room.members.values().next().value;
        if (nextHost) {
          room.hostId = nextHost.id;
          nextHost.isHost = true;
        }
      }
      broadcast(room, { type: 'room:state', room: serializeRoom(room) });
      broadcast(room, { type: 'player:left', id: clientId });
      broadcastPublicRooms();
    };

    send({ type: 'welcome', id: clientId });
    send({ type: 'rooms:list', rooms: serializePublicRooms() });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'ping') {
        send({ type: 'pong', t: Number(msg.t) || Date.now() });
        return;
      }

      if (type === 'rooms:request') {
        send({ type: 'rooms:list', rooms: serializePublicRooms() });
        return;
      }

      if (type === 'room:create') {
        leaveCurrentRoom();
        createPublicRoom(msg);
        return;
      }

      if (type === 'room:quickplay') {
        leaveCurrentRoom();
        const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
        const requestedMode = ALLOWED_MP_MODES.has(String(msg.mode || '') as MultiplayerMode)
          ? (String(msg.mode) as MultiplayerMode)
          : null;
        const openLobby = Array.from(rooms.values()).find(
          (r) =>
            !r.isPrivate &&
            r.status === 'lobby' &&
            r.members.size < maxPlayers &&
            (!requestedMode || requestedMode === 'quick_race' || r.mode === requestedMode)
        );
        if (openLobby) {
          const member: Member = {
            id: clientId,
            playerKey: sanitizePlayerKey(msg.playerKey) || `guest-${clientId}`,
            name: sanitizeString(msg.name, 'Driver', 20),
            color: sanitizeColor(msg.color),
            isHost: false,
            ready: true,
            finished: false,
            finishTimeMs: null,
            cleanRace: true,
            lap: 1,
            progress: 0,
            rewardIssued: false,
            ws,
          };
          openLobby.members.set(clientId, member);
          currentRoomId = openLobby.roomId;
          broadcast(openLobby, { type: 'room:state', room: serializeRoom(openLobby) });
          broadcastPublicRooms();
        } else {
          createPublicRoom(msg);
        }
        return;
      }

      if (type === 'room:join') {
        leaveCurrentRoom();
        const code = sanitizeString(msg.roomId, '', 8).toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send({ type: 'room:error', error: `Room "${code}" was not found.` });
          return;
        }
        const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
        if (room.members.size >= maxPlayers) {
          send({ type: 'room:error', error: `This room is full (max ${maxPlayers} racers).` });
          return;
        }
        const member: Member = {
          id: clientId,
          playerKey: sanitizePlayerKey(msg.playerKey) || `guest-${clientId}`,
          name: sanitizeString(msg.name, 'Driver', 20),
          color: sanitizeColor(msg.color),
          isHost: false,
          ready: true,
          finished: false,
          finishTimeMs: null,
          cleanRace: true,
          lap: 1,
          progress: 0,
          rewardIssued: false,
          ws,
        };
        room.members.set(clientId, member);
        currentRoomId = room.roomId;
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom();
        send({ type: 'room:left' });
        return;
      }

      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const member = room.members.get(clientId);
      if (!member) return;

      if (type === 'player:profile') {
        if (typeof msg.name === 'string') member.name = sanitizeString(msg.name, member.name, 20);
        if (typeof msg.color === 'string') member.color = sanitizeColor(msg.color);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        if (member.isHost) broadcastPublicRooms();
        return;
      }

      if (type === 'room:config' && room.hostId === clientId) {
        if (typeof msg.trackId === 'string') room.trackId = sanitizeString(msg.trackId, room.trackId, 64);
        if (typeof msg.trackName === 'string') room.trackName = sanitizeString(msg.trackName, room.trackName, 64);
        if ('customTrack' in msg) room.customTrack = sanitizeCustomTrack(msg.customTrack);
        if (msg.weather) room.weather = sanitizeWeather(msg.weather, room.weather);
        if (msg.laps !== undefined) room.laps = Math.max(1, Math.min(10, Number(msg.laps) || room.laps));
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'room:ready') {
        member.ready = Boolean(msg.ready);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:start' && room.hostId === clientId) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        room.status = 'countdown';
        room.countdownValue = 3;
        for (const m of room.members.values()) {
          m.finished = false;
          m.finishTimeMs = null;
          m.cleanRace = true;
          m.lap = 1;
          m.progress = 0;
          m.rewardIssued = false;
        }
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcast(room, { type: 'race:countdown', value: 3 });
        broadcastPublicRooms();

        room.countdownTimer = setInterval(() => {
          room.countdownValue--;
          if (room.countdownValue > 0) {
            broadcast(room, { type: 'race:countdown', value: room.countdownValue });
            broadcast(room, { type: 'room:state', room: serializeRoom(room) });
          } else {
            if (room.countdownTimer) clearInterval(room.countdownTimer);
            room.countdownTimer = null;
            room.status = 'racing';
            room.raceStartTime = Date.now();
            broadcast(room, { type: 'race:go', startTime: room.raceStartTime });
            broadcast(room, { type: 'room:state', room: serializeRoom(room) });
            broadcastPublicRooms();
          }
        }, 1000);
        return;
      }

      if (type === 'race:reset' && room.hostId === clientId) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        room.countdownTimer = null;
        room.status = 'lobby';
        room.countdownValue = 0;
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'player:state') {
        const s = msg.state as Record<string, unknown> | undefined;
        if (!s || typeof s !== 'object') return;
        const safeState = {
          id: clientId,
          name: member.name,
          color: member.color,
          x: Number(s.x) || 0,
          y: Number(s.y) || 0,
          z: Number(s.z) || 0,
          yaw: Number(s.yaw) || 0,
          pitch: Number(s.pitch) || 0,
          roll: Number(s.roll) || 0,
          speedKmh: Math.max(0, Math.min(480, Number(s.speedKmh) || 0)),
          steerAngle: Math.max(-1, Math.min(1, Number(s.steerAngle) || 0)),
          braking: Boolean(s.braking),
          lap: Math.max(1, Math.min(20, Number(s.lap) || 1)),
          progress: Number(s.progress) || 0,
          finished: Boolean(s.finished),
          finishTimeMs: s.finishTimeMs !== null ? Number(s.finishTimeMs) : null,
          bestLapMs: s.bestLapMs !== null ? Number(s.bestLapMs) : null,
          lastUpdate: Date.now(),
        };
        if (typeof s.collisions === 'number' && s.collisions > 0) {
          member.cleanRace = false;
        }
        member.lap = Math.max(member.lap, safeState.lap);
        member.progress = Math.max(member.progress, safeState.progress);

        if (safeState.finished && !member.finished && room.status === 'racing') {
          const now = Date.now();
          const serverElapsedMs = room.raceStartTime ? now - room.raceStartTime : 0;
          // Anti-cheat validation: must have elapsed at least 8s since server GO and made progress
          if (serverElapsedMs >= 8000 && member.progress >= 0.4) {
            member.finished = true;
            member.finishTimeMs = Math.max(serverElapsedMs, safeState.finishTimeMs ?? serverElapsedMs);

            if (!member.rewardIssued) {
              member.rewardIssued = true;
              const finishedCount = Array.from(room.members.values()).filter((m) => m.finished).length;
              const position = Math.max(1, Math.min(8, finishedCount));
              const baseCoins = MP_POSITION_REWARDS[position] ?? 1500;
              const cleanBonus = member.cleanRace ? 500 : 0;
              const championshipBonus = room.mode === 'championship' && position === 1 ? 5000 : 0;
              const totalCoins = baseCoins + cleanBonus + championshipBonus;
              const token = crypto.randomBytes(18).toString('hex');
              issuedRewardTokens.set(token, {
                token,
                playerKey: member.playerKey,
                position,
                baseCoins,
                cleanBonus,
                championshipBonus,
                totalCoins,
                finishTimeMs: member.finishTimeMs,
                roomId: room.roomId,
                mode: room.mode,
                expiresAt: now + 10 * 60 * 1000,
                consumed: false,
              });
              recordMultiplayerLeaderboard({
                playerKey: member.playerKey,
                name: member.name,
                won: position === 1,
                finishTimeMs: member.finishTimeMs,
                coinsEarned: totalCoins,
              });
              send({
                type: 'race:reward',
                reward: {
                  token,
                  position,
                  baseCoins,
                  cleanBonus,
                  championshipBonus,
                  totalCoins,
                  finishTimeMs: member.finishTimeMs,
                  mode: room.mode,
                },
              });
            }

            if (Array.from(room.members.values()).every((m) => m.finished)) {
              room.status = 'finished';
            }
            broadcast(room, { type: 'room:state', room: serializeRoom(room) });
          }
        }
        broadcast(room, { type: 'player:state', state: safeState }, clientId);
        return;
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom();
    });
  });

  // Mount Vite middleware in dev, or serve static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('download.html') ||
            filePath.endsWith('.webmanifest') ||
            filePath.endsWith('robots.txt') ||
            filePath.endsWith('sitemap.xml')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          }
        },
      })
    );
    app.get(['/download', '/download/'], (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'download.html'));
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Apex Circuit server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

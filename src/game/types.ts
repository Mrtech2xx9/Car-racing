import type { CarUpgradeConfig, UpgradeProgressionPolicy } from './upgradeProgression';

export type BiomeId = 'grandprix' | 'alpine' | 'coastal' | 'desert' | 'metro' | 'forest';

export type TrackCategoryId =
  | 'professional_gp'
  | 'mountain_roads'
  | 'dense_forest'
  | 'countryside'
  | 'coastal_roads'
  | 'desert_racing'
  | 'modern_city'
  | 'highway_racing'
  | 'offroad_rally'
  | 'extreme_racing';

export interface TrackCategoryMeta {
  id: TrackCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  defaultBiome: BiomeId;
  accentHex: string;
}

export const TRACK_CATEGORIES: TrackCategoryMeta[] = [
  {
    id: 'professional_gp',
    label: 'Professional Grand Prix',
    shortLabel: 'Grand Prix',
    description: 'Wide FIA-style circuits with sweeping corners and fast straights',
    defaultBiome: 'grandprix',
    accentHex: '#ef4444',
  },
  {
    id: 'mountain_roads',
    label: 'Mountain Roads',
    shortLabel: 'Mountain',
    description: 'High-altitude passes with steep climbs and switchback hairpins',
    defaultBiome: 'alpine',
    accentHex: '#38bdf8',
  },
  {
    id: 'dense_forest',
    label: 'Dense Forest',
    shortLabel: 'Forest',
    description: 'Flowing shaded woodland ribbons with rapid S-curves',
    defaultBiome: 'forest',
    accentHex: '#22c55e',
  },
  {
    id: 'countryside',
    label: 'Countryside',
    shortLabel: 'Countryside',
    description: 'Rolling farmland lanes, gentle crests, and scenic village loops',
    defaultBiome: 'grandprix',
    accentHex: '#84cc16',
  },
  {
    id: 'coastal_roads',
    label: 'Coastal Roads',
    shortLabel: 'Coastal',
    description: 'Breezy cliffside arcs and long oceanfront sweepers',
    defaultBiome: 'coastal',
    accentHex: '#0ea5e9',
  },
  {
    id: 'desert_racing',
    label: 'Desert Racing',
    shortLabel: 'Desert',
    description: 'Wide high-speed canyon and dune-mesa endurance loops',
    defaultBiome: 'desert',
    accentHex: '#f59e0b',
  },
  {
    id: 'modern_city',
    label: 'Modern City',
    shortLabel: 'Modern City',
    description: 'Tight urban street grids with crisp 90° corners and neon boulevards',
    defaultBiome: 'metro',
    accentHex: '#eab308',
  },
  {
    id: 'highway_racing',
    label: 'Highway Racing',
    shortLabel: 'Highway',
    description: 'Ultra-fast wide expressway loops built for top-speed drafting',
    defaultBiome: 'metro',
    accentHex: '#a855f7',
  },
  {
    id: 'offroad_rally',
    label: 'Off-road Rally',
    shortLabel: 'Off-road Rally',
    description: 'Narrow low-grip technical stages with relentless twists and crests',
    defaultBiome: 'forest',
    accentHex: '#f97316',
  },
  {
    id: 'extreme_racing',
    label: 'Extreme Racing',
    shortLabel: 'Extreme',
    description: 'Dramatic elevation drops, corkscrew bends, and master-grade hairpins',
    defaultBiome: 'alpine',
    accentHex: '#f43f5e',
  },
];

export type Difficulty = 'Club' | 'Pro' | 'Master';

export type GameMode =
  | 'free_drive'
  | 'street_racing'
  | 'highway_racing'
  | 'drift_challenge'
  | 'time_trial'
  | 'parking_challenge'
  | 'career';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type TrafficDensity = 'off' | 'low' | 'medium' | 'high';
export type SpoilerStyle = 'none' | 'gt_wing' | 'ducktail';
export type BodyKitStyle = 'stock' | 'street' | 'widebody';
export type WheelStyle = 'stock' | 'sport' | 'deep_dish';
export type PaintFinish = 'standard' | 'metallic' | 'matte' | 'gloss' | 'premium';
export type CarDecalStyle = 'none' | 'racing_stripes' | 'side_graphics' | 'pro_livery';
export type CarRarity = 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';

export interface GraphicsSettings {
  quality: GraphicsQuality;
  fpsTarget: 30 | 60;
  shadows: boolean;
  reflections: boolean;
  textureQuality: 'low' | 'medium' | 'high';
  motionBlur: boolean;
  antiAliasing: boolean;
  trafficDensity: TrafficDensity;
  chaseDistance: number; // 4.8 .. 12.0
  showMobileControls: boolean;
  // Extended settings
  speedUnit: 'kmh' | 'mph';
  cameraSensitivity: number; // 0.5 .. 2.0
  steeringSensitivity: number; // 0.5 .. 2.0
  steeringMode: 'buttons' | 'wheel' | 'tilt';
  buttonSize: 'sm' | 'md' | 'lg';
  buttonPosition: 'standard' | 'wide' | 'compact';
  buttonOpacity?: number; // 0.35 .. 1.0
  aiDifficulty: 'easy' | 'medium' | 'hard';
  fov: number; // 52 .. 82
  bloomEnabled: boolean;
  volumetricLighting: boolean;
  ambientOcclusion: boolean;
  smokeQuality: 'off' | 'low' | 'medium' | 'high';
  cameraShake: boolean;
  shadowQuality?: 'low' | 'medium' | 'high' | 'ultra';
  reflectionQuality?: 'low' | 'medium' | 'high';
  anisotropyLevel?: 1 | 2 | 4 | 8 | 16;
  environmentDetail?: 'low' | 'medium' | 'high';
  viewDistance?: number; // 0.7 .. 1.4
  autoOptimize?: boolean;
  showPerfOverlay?: boolean;
}

export interface AudioSettings {
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
}

export interface RaceResultSummary {
  resultId?: string;
  won: boolean;
  position: number;
  totalRacers: number;
  completionTimeMs: number;
  bestLapMs: number | null;
  distanceM: number;
  maxSpeedKmh: number;
  driftScore: number;
  rewardCredits: number;
  rewardDiamonds?: number;
  xpEarned: number;
  modeTitle: string;
  mapName: string;
  careerLevel?: number;
  starsEarned?: number;
  cleanRace?: boolean;
  baseCoins?: number;
  positionBonus?: number;
  cleanRaceBonus?: number;
  objectivesBonus?: number;
  firstCompletionBonus?: number;
  championshipBonus?: number;
  hasNextLevel?: boolean;
}

export const CAR_CATEGORIES = [
  'All',
  'Starter Cars',
  'Economy Cars',
  'Street Cars',
  'Sports Cars',
  'Muscle Cars',
  'Supercars',
  'Hypercars',
  'Professional Racing Cars',
  'Legendary Cars',
] as const;

export interface CarCustomization {
  paintHex: string;
  paintFinish: PaintFinish;
  decal: CarDecalStyle;
  spoiler: SpoilerStyle;
  bodyKit: BodyKitStyle;
  wheelStyle: WheelStyle;
  rimColor: string;
  neonColor: string | null;
  plateText: string;
}

export interface CarUpgrades {
  engine: number; // 1..5
  turbo: number; // 1..5
  brakes: number; // 1..5
  tires: number; // 1..5
  suspension: number; // 1..5
  gearbox: number; // 1..5
  ecu: number; // 1..5
}

export const UPGRADE_PRICES: Record<keyof CarUpgrades, number> = {
  engine: 2000,
  turbo: 3000,
  brakes: 1500,
  tires: 1000,
  suspension: 2000,
  gearbox: 2500,
  ecu: 3500,
};

export const FULL_PERFORMANCE_PACKAGE_COST = 12000;

export const CUSTOMIZATION_PRICES = {
  paintStandard: 300,
  paintMetallic: 800,
  paintPremium: 1500,
  decal: 1000,
  wheels: 1500,
  spoiler: 2000,
  bodyKit: 4000,
  neon: 2500,
  plate: 500,
} as const;

export function aiCountForCareerLevel(level: number): number {
  const lv = Math.max(1, Math.min(100, Math.floor(level)));
  return Math.min(12, 3 + Math.floor((lv - 1) / 10));
}

export interface WheelMapping {
  fl: string;
  fr: string;
  rl: string;
  rr: string;
}

export interface CareerEvent {
  id: string;
  level?: number;
  worldIndex?: number;
  worldName?: string;
  title: string;
  trackName?: string;
  biome?: BiomeId;
  weatherLabel?: string;
  weatherSettings?: WeatherSettings;
  dynamicWeather?: boolean;
  isChampionship?: boolean;
  isSpecial?: boolean;
  mode: GameMode;
  trackId: string;
  description: string;
  rewardCredits: number;
  rewardDiamonds?: number;
  targetText: string;
  targetValue: number;
  laps: number;
  aiCount: number;
}

export interface Vec3Point {
  x: number;
  y: number;
  z: number;
}

export type TrackPoint = Vec3Point;

export type WeatherPresetId =
  | 'clear'
  | 'sunset'
  | 'overcast'
  | 'light_rain'
  | 'rain'
  | 'storm'
  | 'fog'
  | 'snow'
  | 'night';

export interface WeatherSettings {
  preset: WeatherPresetId;
  timeOfDay: number; // 0..24 hours
  rain: number; // 0..1
  snow: number; // 0..1
  fog: number; // 0..1
  windSpeed: number; // km/h 0..100
  windAngle: number; // degrees 0..360
  trackTemp: number; // Celsius -10..55
  cloudCover: number; // 0..1
}

export interface TrackDefinition {
  id: string;
  name: string;
  country: string;
  biome: BiomeId;
  category?: TrackCategoryId;
  difficulty: Difficulty;
  lengthKm: number;
  turns: number;
  elevationDelta: number;
  roadWidth: number;
  defaultLaps: number;
  baseGrip: number;
  recommendedWeather: WeatherPresetId;
  source: 'builtin' | 'imported';
  sourceLabel?: string;
  externalId?: string;
  modelUrl?: string;
  modelFormat?: 'glb' | 'gltf' | 'obj' | 'stl';
  modelScale?: number;
  closed: boolean;
  points: Vec3Point[];
  svgPath: string;
}

export interface PhysicsAssists {
  abs: boolean;
  tcs: boolean;
  autoGear: boolean;
  aiOpponents: number;
  laps: number;
}

export type CameraMode = 'chase' | 'close' | 'far' | 'hood' | 'cockpit' | 'front' | 'side' | 'rear' | 'orbit';

export interface CarControls {
  throttle: number; // 0..1
  brake: number; // 0..1
  reverse: boolean;
  steer: number; // -1 (right) .. 1 (left)
  handbrake: boolean;
  nos: boolean;
  horn: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  reset: boolean;
}

export type SurfaceType = 'asphalt' | 'kerb' | 'gravel' | 'dirt' | 'offroad' | 'water' | 'snow';

export interface CarTelemetry {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  throttle: number;
  brake: number;
  steerAngle: number;
  slipRatio: number;
  lateralG: number;
  longitudinalG: number;
  surface: SurfaceType;
  gripFactor: number;
  aquaplaning: boolean;
  absActive: boolean;
  tcsActive: boolean;
  lap: number;
  totalLaps: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  totalTimeMs: number;
  wrongWay: boolean;
  position: number;
  totalRacers: number;
  raceFinished: boolean;
  distanceAlongLap: number;
  // Simulator telemetry
  fuel: number; // 0..100
  engineTemp: number; // 75..130 C
  damage: number; // 0..100
  engineHealth: number; // 0..100
  tireHealth: number; // 0..100
  nos: number; // 0..100
  nosActive: boolean;
  driftScore: number;
  driftCombo: number;
  isDrifting: boolean;
  hornActive: boolean;
  fps: number;
  mode: GameMode;
  modeTimerSec: number;
  modeScore: number;
  modeTarget: number;
  modeComplete: boolean;
  zoneAlert: string | null;
  parkingAligned: boolean;
  parkingPct: number;
  headlightsOn: boolean;
  impactFlash: number; // 0..1
  checkpoint?: number;
  totalCheckpoints?: number;
  collisions?: number;
}

export interface RemoteRacerState {
  id: string;
  name: string;
  color: string;
  isAi?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speedKmh: number;
  steerAngle: number;
  braking: boolean;
  lap: number;
  progress: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  lastUpdate: number;
}

export interface RoomMember {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  ready: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  lap: number;
  progress: number;
}

export type MultiplayerMode =
  | 'quick_race'
  | 'ranked_race'
  | 'private_room'
  | 'friends'
  | 'circuit'
  | 'sprint'
  | 'time_trial'
  | 'championship';

export interface MultiplayerRoomState {
  roomId: string;
  roomName?: string;
  mode?: MultiplayerMode;
  isPrivate?: boolean;
  hostId: string;
  trackId: string;
  trackName?: string;
  customTrack?: TrackDefinition | null;
  weather: WeatherSettings;
  laps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  countdownValue: number;
  raceStartTime: number | null;
  members: RoomMember[];
}

export interface PublicRoomSummary {
  roomId: string;
  roomName: string;
  mode?: MultiplayerMode;
  isPrivate?: boolean;
  hostName: string;
  trackId: string;
  trackName: string;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  players: number;
  maxPlayers: number;
  laps: number;
  weatherPreset: string;
}

export interface MultiplayerLeaderboardEntry {
  playerKey: string;
  name: string;
  wins: number;
  races: number;
  bestTimeMs: number | null;
  coinsEarned: number;
  lastUpdated: number;
}

export type ActiveTab =
  | 'drive'
  | 'modes'
  | 'tracks'
  | 'track-import'
  | 'cars'
  | 'collection'
  | 'prerace'
  | 'daily'
  | 'profile'
  | 'weather'
  | 'multiplayer'
  | 'settings'
  | 'admin';

export type AdminRole =
  | 'super_admin'
  | 'asset_manager'
  | 'game_content_manager'
  | 'shop_manager'
  | 'support_admin';

export type CarOwnershipMode = 'free' | 'purchasable' | 'restricted';

export interface CarModelSpec {
  id: string;
  name: string;
  category: string;
  sourceLabel: string;
  url?: string;
  format: 'builtin' | 'glb' | 'gltf' | 'obj' | 'stl';
  yawOffsetDeg: number;
  scale: number;
  needsDraco?: boolean;
  defaultColor?: string;
  topSpeed?: number; // 1..10
  acceleration?: number; // 1..10
  handling?: number; // 1..10
  braking?: number; // 1..10
  weightKg?: number;
  powerHp?: number;
  torqueNm?: number;
  tireGrip?: number; // 1..10
  suspension?: number; // 1..10
  gearbox?: number; // 1..10
  baseTopSpeedKmh?: number;
  performanceRating?: number;
  vehicleNumber?: number; // 1..100+
  engineSpec?: string;
  price?: number;
  previousPrice?: number;
  priceUpdatedAt?: number;
  rarity?: CarRarity;
  stars?: number; // 1..5
  ownershipMode?: CarOwnershipMode;
  isStarter?: boolean;
  published?: boolean;
  localIdb?: boolean;
  fileSize?: number;
  fileHash?: string;
  manualOverride?: boolean;
  createdAt?: number;
  wheelMapping?: WheelMapping;
  upgradeConfig?: CarUpgradeConfig;
}

export interface ServerMapItem {
  id: string;
  name: string;
  biome: BiomeId;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  fileName: string;
  fileSize: number;
  modelScale: number;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
  url: string;
}

export interface ServerCarItem {
  id: string;
  name: string;
  category: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  fileName: string;
  fileSize: number;
  defaultColor: string;
  yawOffsetDeg: number;
  scale: number;
  topSpeed: number;
  acceleration: number;
  handling: number;
  braking?: number;
  powerHp?: number;
  torqueNm?: number;
  tireGrip?: number;
  suspension?: number;
  gearbox?: number;
  baseTopSpeedKmh?: number;
  performanceRating?: number;
  vehicleNumber?: number;
  weightKg?: number;
  engineSpec?: string;
  price?: number;
  previousPrice?: number;
  priceUpdatedAt?: number;
  rarity?: CarRarity;
  stars?: number;
  ownershipMode?: CarOwnershipMode;
  isStarter?: boolean;
  fileHash?: string;
  manualOverride?: boolean;
  wheelMapping?: WheelMapping;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
  url: string;
  upgradeConfig?: CarUpgradeConfig;
}

export interface GameSettings {
  title: string;
  subtitle: string;
  defaultWeatherPreset: WeatherPresetId;
  defaultLaps: number;
  defaultAiOpponents: number;
  allowWeatherChange: boolean;
  allowMultiplayer: boolean;
  builtinTracksEnabled: boolean;
  disabledBuiltinBiomes: BiomeId[];
  allowDamage: boolean;
  allowTraffic: boolean;
  allowCarCustomization: boolean;
  maxPlayersPerRoom: number;
  announcement: string;
  // Part 3 settings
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
  defaultGraphicsQuality?: GraphicsQuality;
  mobileControlsEnabled?: boolean;
  defaultSteeringMode?: 'buttons' | 'wheel' | 'tilt';
  defaultMasterVolume?: number;
  treeDensity?: number; // 0.2..2.0
}

export type EnvPropKind =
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

export interface ServerPropItem {
  id: string;
  kind: EnvPropKind;
  subCategory?: string;
  name: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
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
  density?: number; // 0.1..2.0
  assignedBiomes?: BiomeId[];
  assignedCareerLevels?: number[];
  published: boolean;
  sourceLabel: string;
  createdAt: number;
  url: string;
}

export type BannerPlacement =
  | 'main_menu'
  | 'career'
  | 'multiplayer'
  | 'daily_rewards'
  | 'garage'
  | 'dealership'
  | 'shop'
  | 'events'
  | 'loading'
  | 'news';

export interface BannerItem {
  id: string;
  placement: BannerPlacement;
  title: string;
  description: string;
  imageFileName?: string;
  imageUrl?: string;
  startDate?: string; // ISO date YYYY-MM-DD
  endDate?: string; // ISO date YYYY-MM-DD
  active: boolean;
  published: boolean;
  order: number;
  createdAt: number;
}

export type ShopCategory =
  | 'car'
  | 'glb_vehicle'
  | 'paint'
  | 'decal'
  | 'wheels'
  | 'spoiler'
  | 'body_kit'
  | 'neon'
  | 'upgrade'
  | 'vehicle_pack'
  | 'seasonal'
  | 'limited_cosmetic';

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  category: ShopCategory;
  thumbnailUrl?: string;
  linkedCarId?: string;
  coinPrice: number;
  diamondPrice: number;
  diamondEnabled: boolean;
  availability: 'available' | 'limited' | 'sold_out';
  stock: number | null; // null = unlimited
  startDate?: string;
  expiryDate?: string;
  purchaseLimit: number | null;
  published: boolean;
  createdAt: number;
}

export interface CareerLevelOverride {
  level: number;
  title?: string;
  trackId?: string;
  aiCount?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  weatherPreset?: WeatherPresetId;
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

export interface WeatherOverrideConfig {
  dynamicWeatherEnabled: boolean;
  transitionSpeed: number; // 0.2..3.0
  rainIntensityScale: number; // 0..2.0
  fogDensityScale: number; // 0..2.0
  windStrengthScale: number; // 0..2.0
  visibilityScale: number; // 0.4..1.5
  roadGripScale: number; // 0.5..1.3
  wetEffectsScale: number; // 0..2.0
  lightingIntensityScale: number; // 0.5..1.6
  presetOverrides?: Partial<Record<WeatherPresetId, Partial<WeatherSettings>>>;
}

export interface EconomyConfig {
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
  upgradePrices: Record<keyof CarUpgrades, number>;
  customizationPrices: {
    paintStandard: number;
    paintMetallic: number;
    paintPremium: number;
    decal: number;
    wheels: number;
    spoiler: number;
    bodyKit: number;
    neon: number;
    plate: number;
  };
  history?: Array<{ id: string; timestamp: number; actor: string; summary: string; snapshot: Omit<EconomyConfig, 'history'> }>;
}

export interface NewsItem {
  id: string;
  title: string;
  body: string;
  category: 'news' | 'event' | 'update' | 'maintenance';
  published: boolean;
  createdAt: number;
}

export interface AdminUserPublic {
  id: string;
  username: string;
  role: AdminRole;
  active: boolean;
  createdAt: number;
  isEnvSuperAdmin?: boolean;
}

export interface AdminAuditLog {
  id: string;
  timestamp: number;
  actor: string;
  role: AdminRole;
  action: string;
  target: string;
  details: string;
}

export interface PlayerDirectoryEntry {
  playerKey: string;
  playerName: string;
  level: number;
  xp: number;
  credits: number;
  diamonds: number;
  totalRaces: number;
  wins: number;
  careerCompleted: number;
  ownedCarIds: string[];
  achievementsCount: number;
  cleanRacesCount: number;
  totalCoinsEarned: number;
  totalCoinsSpent: number;
  status: 'active' | 'restricted' | 'banned';
  restrictionReason?: string;
  suspiciousFlag?: boolean;
  lastSeenAt: number;
  recentRaceSummary?: string;
}

export interface SupportTicket {
  id: string;
  playerKey: string;
  playerName: string;
  subject: string;
  category: 'bug' | 'account' | 'economy' | 'multiplayer' | 'suggestion';
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ZipImportRecord {
  id: string;
  fileName: string;
  totalFiles: number;
  importedCount: number;
  skippedCount: number;
  rejectedCount: number;
  importedAt: number;
  actor: string;
  items: Array<{ name: string; category: string; size: number; status: 'imported' | 'skipped' | 'rejected'; reason?: string }>;
}

export interface BackupRecord {
  id: string;
  fileName: string;
  label: string;
  sizeBytes: number;
  createdAt: number;
  actor: string;
  includes: string[];
}

export interface CatalogResponse {
  cars: ServerCarItem[];
  maps: ServerMapItem[];
  props?: ServerPropItem[];
  banners?: BannerItem[];
  shopItems?: ShopItem[];
  careerOverrides?: Record<string, CareerLevelOverride>;
  weatherOverrides?: WeatherOverrideConfig;
  economyConfig?: EconomyConfig;
  upgradePolicy?: UpgradeProgressionPolicy;
  news?: NewsItem[];
  settings: GameSettings;
  activeRooms?: number;
  activePlayers?: number;
  stats?: {
    registeredPlayers: number;
    activePlayers: number;
    totalVehicles: number;
    importedGlbModels: number;
    tracksCount: number;
    envAssetsCount: number;
    bannersCount: number;
    shopItemsCount: number;
    completedRaces: number;
    multiplayerMatches: number;
    storageBytes: number;
  };
  recentAudit?: AdminAuditLog[];
  zipImports?: ZipImportRecord[];
  openWorldState?: OpenWorldState;
  worldPlacements?: WorldPlacement[];
  worldDistributionConfig?: WorldDistributionConfig;
  worldLayoutBackups?: WorldLayoutBackupMeta[];
  trafficConfig?: TrafficConfig;
  publishMeta?: {
    version: number;
    versionTag: string;
    publishedAt: number;
    publishedBy: string;
    checksum: string;
  };
  publishStatus?: PublishStatusSummary;
  adConfig?: GlobalAdConfig;
}

export type AdPlatform = 'android' | 'web';
export type AdFormat =
  | 'banner'
  | 'adaptive_banner'
  | 'native'
  | 'interstitial'
  | 'rewarded'
  | 'app_open';

export type AdPlacementId =
  | 'app_open_loading'
  | 'main_menu_banner'
  | 'main_menu_native'
  | 'garage_native'
  | 'dealership_native'
  | 'career_interstitial'
  | 'race_results_interstitial'
  | 'pause_banner'
  | 'other_screens_banner'
  | 'rewarded_bonus';

export interface AdPlacementConfig {
  id: AdPlacementId;
  label: string;
  enabled: boolean;
  format: AdFormat;
  allowedFormats: AdFormat[];
  adUnitId: string;
  /** Minimum seconds before this placement may trigger again. */
  cooldownSeconds: number;
  /** Interstitials: show once every N completed events (e.g. 2 = every 2nd race). */
  frequencyInterval: number;
}

export interface AdRewardConfig {
  enabled: boolean;
  rewardType: 'coins' | 'diamonds';
  rewardAmount: number;
  cooldownSeconds: number;
  dailyCap: number;
  label: string;
}

export interface AndroidAdMobConfig {
  enabled: boolean;
  testMode: boolean;
  appId: string;
  maxAdContentRating: 'G' | 'PG' | 'T';
  tagForChildDirectedTreatment: boolean;
  tagForUnderAgeOfConsent: boolean;
  consentRequired: boolean;
  globalInterstitialCooldownSec: number;
  maxInterstitialsPerSession: number;
  placements: Record<AdPlacementId, AdPlacementConfig>;
}

export interface WebAdConfig {
  enabled: boolean;
  provider: 'adsense' | 'custom_none';
  publisherId: string; // e.g. ca-pub-XXXXXXXXXXXXXXXX
  testMode: boolean;
  consentRequired: boolean;
  placements: {
    main_menu_banner: { enabled: boolean; slotId: string; label: string };
    garage_native: { enabled: boolean; slotId: string; label: string };
    dealership_native: { enabled: boolean; slotId: string; label: string };
    pause_banner: { enabled: boolean; slotId: string; label: string };
  };
}

export interface GlobalAdConfig {
  android: AndroidAdMobConfig;
  web: WebAdConfig;
  reward: AdRewardConfig;
  updatedAt: number;
}

export interface AdGenuineStats {
  totalLoaded: number;
  totalImpressions: number;
  totalFailed: number;
  totalClosed: number;
  totalRewardsCompleted: number;
  totalCoinsRewarded: number;
  totalDiamondsRewarded: number;
  byPlacement: Record<string, { loaded: number; impressions: number; failed: number; rewards: number }>;
  lastEventAt: number | null;
  revenueReportingConnected: boolean;
}

/** Official Google AdMob test IDs — safe for development only, never for production revenue. */
export const OFFICIAL_ADMOB_TEST_IDS = {
  appId: 'ca-app-pub-3940256099942547~3347511713',
  banner: 'ca-app-pub-3940256099942547/6300978111',
  adaptive_banner: 'ca-app-pub-3940256099942547/9214589741',
  interstitial: 'ca-app-pub-3940256099942547/1033173712',
  rewarded: 'ca-app-pub-3940256099942547/5224354917',
  native: 'ca-app-pub-3940256099942547/2247696110',
  app_open: 'ca-app-pub-3940256099942547/9257395921',
} as const;

export const DEFAULT_GLOBAL_AD_CONFIG: GlobalAdConfig = {
  android: {
    enabled: false,
    testMode: true,
    appId: OFFICIAL_ADMOB_TEST_IDS.appId,
    maxAdContentRating: 'PG',
    tagForChildDirectedTreatment: false,
    tagForUnderAgeOfConsent: false,
    consentRequired: true,
    globalInterstitialCooldownSec: 120,
    maxInterstitialsPerSession: 6,
    placements: {
      app_open_loading: {
        id: 'app_open_loading',
        label: 'Game Opening (Loading Screen)',
        enabled: true,
        format: 'app_open',
        allowedFormats: ['app_open'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.app_open,
        cooldownSeconds: 240,
        frequencyInterval: 1,
      },
      main_menu_banner: {
        id: 'main_menu_banner',
        label: 'Main Menu (Bottom Banner)',
        enabled: true,
        format: 'adaptive_banner',
        allowedFormats: ['banner', 'adaptive_banner'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.adaptive_banner,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      main_menu_native: {
        id: 'main_menu_native',
        label: 'Main Menu (Native Card)',
        enabled: false,
        format: 'native',
        allowedFormats: ['native'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.native,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      garage_native: {
        id: 'garage_native',
        label: 'Garage (Dedicated Space)',
        enabled: true,
        format: 'native',
        allowedFormats: ['native', 'banner'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.native,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      dealership_native: {
        id: 'dealership_native',
        label: 'Car Dealership (Separate Section)',
        enabled: true,
        format: 'native',
        allowedFormats: ['native', 'banner'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.native,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      career_interstitial: {
        id: 'career_interstitial',
        label: 'Career Mode (After Level Completion)',
        enabled: true,
        format: 'interstitial',
        allowedFormats: ['interstitial'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.interstitial,
        cooldownSeconds: 150,
        frequencyInterval: 2,
      },
      race_results_interstitial: {
        id: 'race_results_interstitial',
        label: 'Race Results (After Results Screen)',
        enabled: true,
        format: 'interstitial',
        allowedFormats: ['interstitial'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.interstitial,
        cooldownSeconds: 120,
        frequencyInterval: 2,
      },
      pause_banner: {
        id: 'pause_banner',
        label: 'Pause Menu (Below Menu)',
        enabled: false,
        format: 'banner',
        allowedFormats: ['banner', 'adaptive_banner'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.banner,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      other_screens_banner: {
        id: 'other_screens_banner',
        label: 'Other Non-Gameplay Screens',
        enabled: false,
        format: 'adaptive_banner',
        allowedFormats: ['banner', 'adaptive_banner'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.adaptive_banner,
        cooldownSeconds: 0,
        frequencyInterval: 1,
      },
      rewarded_bonus: {
        id: 'rewarded_bonus',
        label: 'Rewarded Video (Watch Ad for Bonus)',
        enabled: true,
        format: 'rewarded',
        allowedFormats: ['rewarded'],
        adUnitId: OFFICIAL_ADMOB_TEST_IDS.rewarded,
        cooldownSeconds: 60,
        frequencyInterval: 1,
      },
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

export interface PublishValidationCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface PublishValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  checks: PublishValidationCheck[];
  pendingChanges: string[];
}

export interface PublishedVersionMeta {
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

export interface PublishStatusSummary {
  currentVersion: number;
  currentVersionTag: string;
  previousVersion: number | null;
  previousVersionTag: string | null;
  publishedAt: number;
  publishedBy: string;
  hasUnpublishedChanges: boolean;
  pendingChanges: string[];
  draftChecksum: string;
  liveChecksum: string;
  versionsCount: number;
}

export type WorldZoneKind =
  | 'residential'
  | 'commercial'
  | 'roadside'
  | 'forest'
  | 'nature'
  | 'mountain'
  | 'custom';

export type WorldBuilderMode = 'automatic' | 'roadside-only' | 'nature-only' | 'manual';

export interface OpenWorldRoadCorridor {
  id: string;
  label: string;
  kind: 'road' | 'highway' | 'bridge' | 'tunnel' | 'intersection' | 'runway' | 'exclusion';
  /** Polyline vertices in world XZ meters. For intersections/exclusions use 1 point + halfWidth as radius. */
  points: Array<{ x: number; z: number }>;
  /** Half-width of the drivable surface in meters. */
  halfWidth: number;
  /** Extra safety setback outside road edges in meters (sidewalk/clearance). */
  clearance: number;
  source: 'builtin' | 'detected' | 'manual';
}

export interface WorldPlacement {
  id: string;
  assetId: string;
  assetName: string;
  assetKind: EnvPropKind;
  assetUrl?: string;
  zone: WorldZoneKind;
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

export interface WorldDistributionConfig {
  mode: WorldBuilderMode;
  density: number; // 0.1..2.0
  minSpacing: number; // meters between any two assets
  minSameModelDist: number; // meters before same assetId can repeat
  roadClearance: number; // extra meters beyond road edge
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

export const DEFAULT_WORLD_DISTRIBUTION_CONFIG: WorldDistributionConfig = {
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

export interface ArchivedOpenWorldMap {
  id: string;
  mapId: string;
  name: string;
  archivedAt: number;
  archivedBy: string;
}

export interface OpenWorldState {
  /** 'builtin' uses the built-in Dravyron Open World; otherwise a ServerMapItem id. */
  activeMapId: string;
  activeMapName: string;
  archivedMaps: ArchivedOpenWorldMap[];
  manualRoadCorridors: OpenWorldRoadCorridor[];
  roadDetectionConfidence: 'high' | 'low';
  publishedAt: number | null;
  updatedAt: number;
}

export const DEFAULT_OPEN_WORLD_STATE: OpenWorldState = {
  activeMapId: 'builtin',
  activeMapName: 'Built-in Dravyron Open World',
  archivedMaps: [],
  manualRoadCorridors: [],
  roadDetectionConfidence: 'high',
  publishedAt: null,
  updatedAt: 0,
};

export interface WorldLayoutBackupMeta {
  id: string;
  label: string;
  createdAt: number;
  actor: string;
  placementCount: number;
  activeMapId: string;
}

export interface TrafficConfig {
  enabled: boolean;
  density: TrafficDensity;
  vehicleCount: number; // 0..280
  speedMultiplier: number; // 0.3..2.0
  spawnDistance: number; // meters
  despawnDistance: number; // meters
  enabledCarIds: string[]; // empty = all published imported cars
  colorPalette: string[]; // hex colors used across instances
  allowMultiColorSameModel: boolean;
}

export const DEFAULT_TRAFFIC_COLOR_PALETTE: string[] = [
  '#f4f4f5', // White
  '#18181b', // Black
  '#dc2626', // Red
  '#2563eb', // Blue
  '#cbd5e1', // Silver
  '#eab308', // Gold
  '#16a34a', // Racing Green
  '#f97316', // Sunset Orange
];

export const DEFAULT_TRAFFIC_CONFIG: TrafficConfig = {
  enabled: true,
  density: 'medium',
  vehicleCount: 64,
  speedMultiplier: 1.0,
  spawnDistance: 320,
  despawnDistance: 460,
  enabledCarIds: [],
  colorPalette: [...DEFAULT_TRAFFIC_COLOR_PALETTE],
  allowMultiColorSameModel: true,
};

export const DEFAULT_GAME_SETTINGS: GameSettings = {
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

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  quality: 'high',
  fpsTarget: 60,
  shadows: true,
  reflections: true,
  textureQuality: 'high',
  motionBlur: false,
  antiAliasing: true,
  trafficDensity: 'medium',
  chaseDistance: 6.8,
  showMobileControls: false,
  speedUnit: 'kmh',
  cameraSensitivity: 1.0,
  steeringSensitivity: 1.0,
  steeringMode: 'buttons',
  buttonSize: 'md',
  buttonPosition: 'standard',
  buttonOpacity: 0.92,
  aiDifficulty: 'medium',
  fov: 58,
  bloomEnabled: true,
  volumetricLighting: true,
  ambientOcclusion: true,
  smokeQuality: 'high',
  cameraShake: false,
  shadowQuality: 'high',
  reflectionQuality: 'high',
  anisotropyLevel: 16,
  environmentDetail: 'high',
  viewDistance: 1.15,
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  masterVolume: 0.35,
  engineVolume: 0.9,
  musicVolume: 0.3,
  sfxVolume: 1.0,
  ambienceVolume: 0.75,
  muted: false,
};

export const DEFAULT_CAR_CUSTOMIZATION: CarCustomization = {
  paintHex: '#e1111e',
  paintFinish: 'gloss',
  decal: 'none',
  spoiler: 'none',
  bodyKit: 'stock',
  wheelStyle: 'stock',
  rimColor: '#dbe3ee',
  neonColor: null,
  plateText: 'DRAVYRON',
};

export const DEFAULT_CAR_UPGRADES: CarUpgrades = {
  engine: 1,
  turbo: 1,
  brakes: 1,
  tires: 1,
  suspension: 1,
  gearbox: 1,
  ecu: 1,
};

export const BUILTIN_GT_CAR: CarModelSpec = {
  id: 'builtin-gt3',
  name: 'MRTECH GT',
  category: 'Sports Coupe',
  sourceLabel: 'Built-in glossy red sports car',
  format: 'builtin',
  yawOffsetDeg: 0,
  scale: 1,
  defaultColor: '#e1111e',
  topSpeed: 8,
  acceleration: 8,
  handling: 8,
};

export const GAME_MODES: Array<{
  id: GameMode;
  title: string;
  tagline: string;
  usesOpenWorld: boolean;
}> = [
  {
    id: 'street_racing',
    title: 'Circuit Racing',
    tagline: 'High-intensity circuit races against rival AI racers across 100 unique tracks.',
    usesOpenWorld: false,
  },
  {
    id: 'highway_racing',
    title: 'Highway Sprint',
    tagline: 'Top-speed drafting battles across all 10 expressway racing circuits.',
    usesOpenWorld: false,
  },
  {
    id: 'drift_challenge',
    title: 'Drift Challenge',
    tagline: 'Chain high-angle drifts within 90 seconds to smash your target drift score.',
    usesOpenWorld: false,
  },
  {
    id: 'time_trial',
    title: 'Time Trial',
    tagline: 'Pure solo lap attack — push tire grip to the limit for the fastest lap time.',
    usesOpenWorld: false,
  },
  {
    id: 'career',
    title: 'Career Mode',
    tagline: 'Win championship events across all 10 track categories to earn credits & upgrades.',
    usesOpenWorld: false,
  },
];

export const CAREER_EVENTS: CareerEvent[] = [
  {
    id: 'career-01',
    title: 'Wangan Expressway Cup',
    mode: 'street_racing',
    trackId: 'highway-01',
    description: 'Draft and overtake 3 AI rivals across 2 high-speed highway laps.',
    rewardCredits: 1800,
    targetText: '2 Laps · 3 Rivals',
    targetValue: 2,
    laps: 2,
    aiCount: 3,
  },
  {
    id: 'career-02',
    title: 'Grand Prix Rookie Cup',
    mode: 'street_racing',
    trackId: 'grandprix-01',
    description: 'Beat 3 AI rivals over 2 laps on our flagship Grand Prix circuit.',
    rewardCredits: 2500,
    targetText: '2 Laps · Finish Race',
    targetValue: 2,
    laps: 2,
    aiCount: 3,
  },
  {
    id: 'career-03',
    title: 'Gravel Stage Showdown',
    mode: 'street_racing',
    trackId: 'rally-01',
    description: 'Master low-grip off-road rally corners against 3 rival drivers.',
    rewardCredits: 3200,
    targetText: '2 Laps · Rally Stage',
    targetValue: 2,
    laps: 2,
    aiCount: 3,
  },
  {
    id: 'career-04',
    title: 'Harbor Drift Showdown',
    mode: 'drift_challenge',
    trackId: 'coastal-01',
    description: 'Score 3,000 drift points in 90 seconds using handbrake & throttle control.',
    rewardCredits: 4000,
    targetText: '3,000 drift pts',
    targetValue: 3000,
    laps: 3,
    aiCount: 0,
  },
  {
    id: 'career-05',
    title: 'Alpine Time Attack',
    mode: 'time_trial',
    trackId: 'alpine-01',
    description: 'Complete a clean flying lap along the mountain switchbacks.',
    rewardCredits: 5000,
    targetText: '1 Clean Lap',
    targetValue: 1,
    laps: 1,
    aiCount: 0,
  },
  {
    id: 'career-06',
    title: 'Extreme Apex Championship',
    mode: 'street_racing',
    trackId: 'extreme-01',
    description: 'Take on 5 elite AI racers across 3 laps of dramatic elevation drops.',
    rewardCredits: 8500,
    targetText: '3 Laps · 5 Rivals',
    targetValue: 3,
    laps: 3,
    aiCount: 5,
  },
];

export const WEATHER_PRESETS: Record<
  WeatherPresetId,
  { label: string; summary: string; settings: WeatherSettings }
> = {
  clear: {
    label: 'Clear Day',
    summary: 'Warm dry tarmac · Peak grip',
    settings: {
      preset: 'clear',
      timeOfDay: 11.8,
      rain: 0,
      snow: 0,
      fog: 0.05,
      windSpeed: 10,
      windAngle: 45,
      trackTemp: 32,
      cloudCover: 0.34,
    },
  },
  sunset: {
    label: 'Golden Sunset',
    summary: 'Low glare · Cooling asphalt',
    settings: {
      preset: 'sunset',
      timeOfDay: 18.2,
      rain: 0,
      snow: 0,
      fog: 0.2,
      windSpeed: 16,
      windAngle: 240,
      trackTemp: 24,
      cloudCover: 0.35,
    },
  },
  overcast: {
    label: 'Overcast',
    summary: 'Flat light · Balanced traction',
    settings: {
      preset: 'overcast',
      timeOfDay: 11.0,
      rain: 0,
      snow: 0,
      fog: 0.28,
      windSpeed: 22,
      windAngle: 120,
      trackTemp: 20,
      cloudCover: 0.78,
    },
  },
  light_rain: {
    label: 'Light Rain',
    summary: 'Damp asphalt · Mild water spray',
    settings: {
      preset: 'light_rain',
      timeOfDay: 14.5,
      rain: 0.32,
      snow: 0,
      fog: 0.25,
      windSpeed: 18,
      windAngle: 170,
      trackTemp: 18,
      cloudCover: 0.72,
    },
  },
  rain: {
    label: 'Heavy Rain',
    summary: 'Wet surface · Standing water spray',
    settings: {
      preset: 'rain',
      timeOfDay: 15.0,
      rain: 0.72,
      snow: 0,
      fog: 0.42,
      windSpeed: 32,
      windAngle: 210,
      trackTemp: 15,
      cloudCover: 0.9,
    },
  },
  storm: {
    label: 'Thunderstorm',
    summary: 'Aquaplaning risk · Strong crosswinds',
    settings: {
      preset: 'storm',
      timeOfDay: 19.8,
      rain: 1.0,
      snow: 0,
      fog: 0.58,
      windSpeed: 68,
      windAngle: 290,
      trackTemp: 11,
      cloudCover: 1.0,
    },
  },
  fog: {
    label: 'Dense Fog',
    summary: 'Short sightlines · Cool damp road',
    settings: {
      preset: 'fog',
      timeOfDay: 7.5,
      rain: 0.12,
      snow: 0,
      fog: 0.85,
      windSpeed: 8,
      windAngle: 90,
      trackTemp: 13,
      cloudCover: 0.88,
    },
  },
  snow: {
    label: 'Alpine Snow',
    summary: 'Low-friction surface · Drifting hazards',
    settings: {
      preset: 'snow',
      timeOfDay: 12.2,
      rain: 0,
      snow: 0.85,
      fog: 0.45,
      windSpeed: 30,
      windAngle: 180,
      trackTemp: -2,
      cloudCover: 0.92,
    },
  },
  night: {
    label: 'Night Race',
    summary: 'Floodlights & headlights · Cold tarmac',
    settings: {
      preset: 'night',
      timeOfDay: 22.8,
      rain: 0.1,
      snow: 0,
      fog: 0.16,
      windSpeed: 12,
      windAngle: 60,
      trackTemp: 16,
      cloudCover: 0.25,
    },
  },
};

export const BIOME_META: Record<
  BiomeId,
  {
    label: string;
    groundHex: string;
    secondaryHex: string;
    roadBase: string;
    roadHex: string;
    skyDay: string;
    treeColor: string;
    rockColor: string;
    waterColor?: string;
    kerbA: string;
    kerbB: string;
    accentHex: string;
    defaultWeather: WeatherPresetId;
  }
> = {
  grandprix: {
    label: 'Grand Prix',
    groundHex: '#3f6236',
    secondaryHex: '#2e4d27',
    roadBase: '#20242b',
    roadHex: '#20242b',
    skyDay: '#3593ff',
    treeColor: '#255226',
    rockColor: '#6b7280',
    kerbA: '#dc2626',
    kerbB: '#f4f4f5',
    accentHex: '#ef4444',
    defaultWeather: 'clear',
  },
  alpine: {
    label: 'Alpine',
    groundHex: '#466a42',
    secondaryHex: '#5c7858',
    roadBase: '#20242c',
    roadHex: '#20242c',
    skyDay: '#2e8eff',
    treeColor: '#1d4d2c',
    rockColor: '#757c85',
    kerbA: '#e11d48',
    kerbB: '#f1f5f9',
    accentHex: '#38bdf8',
    defaultWeather: 'clear',
  },
  coastal: {
    label: 'Coastal',
    groundHex: '#527344',
    secondaryHex: '#426036',
    roadBase: '#23272f',
    roadHex: '#23272f',
    skyDay: '#3898ff',
    treeColor: '#2d5c28',
    rockColor: '#78716c',
    waterColor: '#1685d4',
    kerbA: '#2563eb',
    kerbB: '#f8fafc',
    accentHex: '#0ea5e9',
    defaultWeather: 'clear',
  },
  desert: {
    label: 'Desert',
    groundHex: '#9c7d56',
    secondaryHex: '#84643f',
    roadBase: '#2c2927',
    roadHex: '#2c2927',
    skyDay: '#68aef5',
    treeColor: '#6b7042',
    rockColor: '#9c6844',
    kerbA: '#d97706',
    kerbB: '#fef3c7',
    accentHex: '#f59e0b',
    defaultWeather: 'clear',
  },
  metro: {
    label: 'Metro',
    groundHex: '#2a2d34',
    secondaryHex: '#1f2329',
    roadBase: '#22262e',
    roadHex: '#22262e',
    skyDay: '#5b8cc4',
    treeColor: '#2d3748',
    rockColor: '#3a4250',
    kerbA: '#facc15',
    kerbB: '#18181b',
    accentHex: '#eab308',
    defaultWeather: 'night',
  },
  forest: {
    label: 'Forest',
    groundHex: '#325a2e',
    secondaryHex: '#224520',
    roadBase: '#20242c',
    roadHex: '#20242c',
    skyDay: '#3494ff',
    treeColor: '#1a4a24',
    rockColor: '#5f6460',
    kerbA: '#ea580c',
    kerbB: '#f4f4f5',
    accentHex: '#22c55e',
    defaultWeather: 'clear',
  },
};

export const CAR_PAINT_OPTIONS = [
  { name: 'Corsa Red', hex: '#e11d2a' },
  { name: 'Cobalt Blue', hex: '#2563eb' },
  { name: 'Pearl White', hex: '#f4f4f5' },
  { name: 'Gunmetal', hex: '#52525b' },
  { name: 'Racing Green', hex: '#15803d' },
  { name: 'Amber Gold', hex: '#eab308' },
  { name: 'Tangerine', hex: '#f97316' },
  { name: 'Obsidian', hex: '#18181b' },
];

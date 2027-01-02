import { ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CarFront,
  Compass,
  FileUp,
  Flag,
  Gift,
  LayoutGrid,
  Lock,
  LogOut,
  MapPin,
  Play,
  Settings,
  Smartphone,
  User,
  Users,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { ApexTrackImportPanel } from './components/ApexTrackImportPanel';
import { CarCollectionPanel } from './components/CarCollectionPanel';
import { CinematicLoadingOverlay, ScreenLoadingBadge } from './components/CinematicLoadingOverlay';
import { DailyRewardsPanel } from './components/DailyRewardsPanel';
import { DravyronModals, NOTIFICATIONS_LIST } from './components/DravyronModals';
import { InfoModalKind, MainMenu } from './components/MainMenu';
import { ModesPanel } from './components/ModesPanel';
import { MultiplayerPanel } from './components/MultiplayerPanel';
import { PlayerCircuitsPanel } from './components/PlayerCircuitsPanel';
import { GarageSection, PlayerGaragePanel } from './components/PlayerGaragePanel';
import { PreRacePanel } from './components/PreRacePanel';
import { ProfilePanel } from './components/ProfilePanel';
import { RaceResultsModal } from './components/RaceResultsModal';
import { LeaderboardEntry, RacingHud } from './components/RacingHud';
import { SettingsPanel } from './components/SettingsPanel';
import { StartupScreen } from './components/StartupScreen';
import { WeatherPanel } from './components/WeatherPanel';
import { computeCareerRewardBreakdown } from './game/careerData';
import { isCarOwned, resolveStarterCar } from './game/carOwnership';
import {
  ensureServerUniqueUsername,
  fetchPublicCatalog,
  purchaseCarUpgrade,
  serverCarToSpec,
  serverMapToTrack,
} from './game/catalogClient';
import {
  appendWalletTx,
  getIstDateKey,
  OPEN_WORLD_LANDMARKS,
} from './game/economy';
import { MultiplayerClient, MultiplayerRewardPayload } from './game/multiplayerClient';
import { adManager } from './game/adManager';
import { animationManager } from './game/animationManager';
import {
  loadingManager,
  LoadingSnapshot,
  navigationManager,
  RACE_LAUNCH_STAGES,
  raceLoadingManager,
  RaceLaunchStageId,
  ScreenKind,
} from './game/loadingManager';
import {
  addXp,
  hydratePlayerProfileFromDevice,
  loadPlayerProfile,
  PlayerProfile,
  savePlayerProfile,
  xpForNextLevel,
} from './game/playerProfile';
import { syncPublishedGlobalAssets } from './game/globalAssetCache';
import { RacingSceneEngine } from './game/sceneEngine';
import { loadImportedTracks, saveImportedTracks } from './game/trackImporter';
import { BUILTIN_TRACKS, CAREER_CHAMPIONSHIP_100, getTrackById } from './game/tracks';
import {
  ActiveTab,
  AudioSettings,
  BIOME_META,
  BannerItem,
  CameraMode,
  CarControls,
  CarCustomization,
  CarModelSpec,
  CarTelemetry,
  CarUpgrades,
  CareerEvent,
  CareerLevelOverride,
  DEFAULT_CAR_UPGRADES,
  DEFAULT_GAME_SETTINGS,
  FULL_PERFORMANCE_PACKAGE_COST,
  GAME_MODES,
  GameMode,
  GameSettings,
  GraphicsSettings,
  MultiplayerMode,
  MultiplayerRoomState,
  NewsItem,
  PhysicsAssists,
  PublicRoomSummary,
  RaceResultSummary,
  RemoteRacerState,
  TrackDefinition,
  WEATHER_PRESETS,
  WeatherOverrideConfig,
  WeatherPresetId,
  WeatherSettings,
  WheelMapping,
} from './game/types';
import {
  UPGRADE_PART_KEYS,
  UpgradeProgressionPolicy,
  resolveCarMaxLevel,
} from './game/upgradeProgression';

const CAMERA_MODES: CameraMode[] = [
  'chase',
  'close',
  'far',
  'hood',
  'cockpit',
  'front',
  'side',
  'rear',
];
const HEADLIGHT_MODES: Array<'auto' | 'on' | 'off'> = ['auto', 'on', 'off'];

const INITIAL_TELEMETRY: CarTelemetry = {
  speedKmh: 0,
  rpm: 1100,
  maxRpm: 8400,
  gear: 1,
  throttle: 0,
  brake: 0,
  steerAngle: 0,
  slipRatio: 0,
  lateralG: 0,
  longitudinalG: 0,
  surface: 'asphalt',
  gripFactor: 1.0,
  aquaplaning: false,
  absActive: false,
  tcsActive: false,
  lap: 1,
  totalLaps: 3,
  lapTimeMs: 0,
  bestLapMs: null,
  totalTimeMs: 0,
  wrongWay: false,
  position: 1,
  totalRacers: 1,
  raceFinished: false,
  distanceAlongLap: 0,
  fuel: 100,
  engineTemp: 82,
  damage: 0,
  engineHealth: 100,
  tireHealth: 100,
  nos: 100,
  nosActive: false,
  driftScore: 0,
  driftCombo: 1,
  isDrifting: false,
  hornActive: false,
  fps: 60,
  mode: 'free_drive',
  modeTimerSec: 0,
  modeScore: 0,
  modeTarget: 0,
  modeComplete: false,
  zoneAlert: null,
  parkingAligned: false,
  parkingPct: 0,
  headlightsOn: false,
  impactFlash: 0,
  checkpoint: 0,
  totalCheckpoints: 4,
};

type MiniMapDot = { id: string; color: string; x: number; z: number; isLocal: boolean };

function LiveRacingHud({
  subscribeHud,
  getTelemetry,
  getLeaderboard,
  getMiniMapDots,
  ...rest
}: Omit<ComponentProps<typeof RacingHud>, 'telemetry' | 'leaderboard' | 'miniMapDots'> & {
  subscribeHud: (cb: () => void) => () => void;
  getTelemetry: () => CarTelemetry;
  getLeaderboard: () => LeaderboardEntry[];
  getMiniMapDots: () => MiniMapDot[];
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    return subscribeHud(() => setTick((v) => (v + 1) & 0x7fffffff));
  }, [subscribeHud]);

  return (
    <RacingHud
      {...rest}
      telemetry={getTelemetry()}
      leaderboard={getLeaderboard()}
      miniMapDots={getMiniMapDots()}
    />
  );
}

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingSceneEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const remoteMapRef = useRef<Map<string, RemoteRacerState>>(new Map());

  // Persistent local player profile (stats, credits, upgrades, customization, graphics, audio, wheel mappings)
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const profileDirtyRef = useRef(false);
  const updateProfile = useCallback((fn: (prev: PlayerProfile) => PlayerProfile) => {
    profileDirtyRef.current = true;
    setProfile((prev) => {
      const next = fn(prev);
      savePlayerProfile(next);
      return next;
    });
  }, []);

  // Hydrate player save asynchronously from device IndexedDB / Android persistent storage
  useEffect(() => {
    let active = true;
    void hydratePlayerProfileFromDevice(profileRef.current).then(({ profile: hydrated }) => {
      if (!active || profileDirtyRef.current) return;
      profileRef.current = hydrated;
      setProfile(hydrated);
      engineRef.current?.setPlayerName(hydrated.playerName);
      engineRef.current?.setGraphicsSettings(hydrated.graphics);
      engineRef.current?.setAudioSettings(hydrated.audio);
      engineRef.current?.setCarCustomization(hydrated.customization);
      engineRef.current?.setCarUpgrades(hydrated.upgrades);
    });
    return () => {
      active = false;
    };
  }, []);

  // Startup loading screen state (respects saved skipIntro preference)
  const [showStartup, setShowStartup] = useState(() => !profile.skipIntro);
  const [startupProgress, setStartupProgress] = useState(0);
  const [startupStatus, setStartupStatus] = useState('Initializing 3D engine...');
  const [startupReady, setStartupReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [launchingRace, setLaunchingRace] = useState(false);
  const [showRaceLoader, setShowRaceLoader] = useState(false);
  const [raceLoadSnap, setRaceLoadSnap] = useState<LoadingSnapshot>(() =>
    raceLoadingManager.getSnapshot()
  );
  const [raceLoadMeta, setRaceLoadMeta] = useState<{
    modeLabel: string;
    trackName: string;
    carName: string;
  }>({ modeLabel: '', trackName: '', carName: '' });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  );
  const [infoModal, setInfoModal] = useState<InfoModalKind>(null);
  const [garageInitialSection, setGarageInitialSection] = useState<GarageSection>('garage');

  // Public server catalog & settings (read-only for players; Admin-only edits)
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_GAME_SETTINGS);
  const [publishedMaps, setPublishedMaps] = useState<TrackDefinition[]>([]);
  const [publishedCars, setPublishedCars] = useState<CarModelSpec[]>([]);
  const [catalogBanners, setCatalogBanners] = useState<BannerItem[]>([]);
  const [catalogCareerOverrides, setCatalogCareerOverrides] = useState<Record<string, CareerLevelOverride>>({});
  const [catalogWeatherOverrides, setCatalogWeatherOverrides] = useState<WeatherOverrideConfig | null>(null);
  const [catalogUpgradePolicy, setCatalogUpgradePolicy] = useState<UpgradeProgressionPolicy | null>(null);
  const [catalogNews, setCatalogNews] = useState<NewsItem[]>([]);
  const [playerCustomTracks, setPlayerCustomTracks] = useState<TrackDefinition[]>(() =>
    loadImportedTracks()
  );

  // Admin session token kept strictly in React memory (never persisted to browser storage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminInitialSection, setAdminInitialSection] = useState<'overview' | 'cars'>('overview');

  const [selectedMap, setSelectedMap] = useState<TrackDefinition>(() => {
    const savedCustom = loadImportedTracks();
    if (profile.selectedMapId) {
      return getTrackById(profile.selectedMapId, savedCustom) || BUILTIN_TRACKS[0];
    }
    return BUILTIN_TRACKS[0];
  });
  const [inOpenWorld, setInOpenWorld] = useState(false);
  const [activeMode, setActiveMode] = useState<GameMode>('street_racing');
  const [activeCareerEvent, setActiveCareerEvent] = useState<CareerEvent | null>(null);

  const [weather, setWeather] = useState<WeatherSettings>({
    ...WEATHER_PRESETS[DEFAULT_GAME_SETTINGS.defaultWeatherPreset].settings,
  });
  const [assists, setAssists] = useState<PhysicsAssists>({
    abs: true,
    tcs: true,
    autoGear: profile.autoGear,
    aiOpponents: DEFAULT_GAME_SETTINGS.defaultAiOpponents,
    laps: DEFAULT_GAME_SETTINGS.defaultLaps,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window === 'undefined') return 'drive';
    const pathClean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const hashClean = window.location.hash.toLowerCase();
    const qs = new URLSearchParams(window.location.search);
    if (pathClean === '/admin' || hashClean === '#admin' || qs.has('admin')) {
      return 'admin';
    }
    return 'drive';
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUrlChange = () => {
      const pathClean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      const hashClean = window.location.hash.toLowerCase();
      const qs = new URLSearchParams(window.location.search);
      if (pathClean === '/admin' || hashClean === '#admin' || qs.has('admin')) {
        setActiveTab('admin');
      }
    };
    window.addEventListener('popstate', onUrlChange);
    window.addEventListener('hashchange', onUrlChange);
    return () => {
      window.removeEventListener('popstate', onUrlChange);
      window.removeEventListener('hashchange', onUrlChange);
    };
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const pathClean = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (activeTab !== 'admin' && pathClean === '/admin') {
      window.history.replaceState(null, '', '/');
    }
  }, [activeTab]);
  const [isRacing, setIsRacing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [headlightOverride, setHeadlightOverride] = useState<'auto' | 'on' | 'off'>('auto');
  const [weatherDrawerOpen, setWeatherDrawerOpen] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [goBanner, setGoBanner] = useState(false);
  const [raceResult, setRaceResult] = useState<RaceResultSummary | null>(null);

  const [carColor, setCarColor] = useState(profile.customization.paintHex || '#e1111e');
  const [activeCar, setActiveCar] = useState<CarModelSpec | null>(null);
  const [loadingCar, setLoadingCar] = useState(false);
  const [carLoadProgress, setCarLoadProgress] = useState<number | null>(null);
  const [carError, setCarError] = useState<string | null>(null);
  const [availableNodes, setAvailableNodes] = useState<string[]>([]);
  const [wheelMapping, setWheelMapping] = useState<WheelMapping>({ fl: '', fr: '', rl: '', rr: '' });

  const [wsConnected, setWsConnected] = useState(false);
  const [mpLatencyMs, setMpLatencyMs] = useState<number | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<MultiplayerRoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [dailyHistory, setDailyHistory] = useState<
    Array<{ dateKey: string; day: number; coins: number; claimedAt: number }>
  >([]);
  const [dailyClaiming, setDailyClaiming] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [eventBanner, setEventBanner] = useState<string | null>(null);

  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [portraitPromptDismissed, setPortraitPromptDismissed] = useState(false);
  const [tiltNeedsPermission, setTiltNeedsPermission] = useState(false);

  const countdownTimerRef = useRef<number | null>(null);
  const goBannerTimerRef = useRef<number | null>(null);
  const eventBannerTimerRef = useRef<number | null>(null);
  const activeCarRef = useRef<CarModelSpec | null>(activeCar);
  activeCarRef.current = activeCar;
  const selectedMapRef = useRef<TrackDefinition>(selectedMap);
  selectedMapRef.current = selectedMap;
  const publishedMapsRef = useRef<TrackDefinition[]>(publishedMaps);
  publishedMapsRef.current = publishedMaps;
  const publishedCarsRef = useRef<CarModelSpec[]>(publishedCars);
  publishedCarsRef.current = publishedCars;
  const weatherOverridesRef = useRef<WeatherOverrideConfig | null>(catalogWeatherOverrides);
  weatherOverridesRef.current = catalogWeatherOverrides;
  const upgradePolicyRef = useRef<UpgradeProgressionPolicy | null>(catalogUpgradePolicy);
  upgradePolicyRef.current = catalogUpgradePolicy;
  const careerOverridesRef = useRef<Record<string, CareerLevelOverride>>(catalogCareerOverrides);
  careerOverridesRef.current = catalogCareerOverrides;
  const initialSettingsAppliedRef = useRef(false);
  const activeCareerEventRef = useRef<CareerEvent | null>(activeCareerEvent);
  activeCareerEventRef.current = activeCareerEvent;
  const profileRef = useRef<PlayerProfile>(profile);
  profileRef.current = profile;
  const carColorRef = useRef<string>(carColor);
  carColorRef.current = carColor;
  const activeModeRef = useRef<GameMode>(activeMode);
  activeModeRef.current = activeMode;
  const telemetryRef = useRef<CarTelemetry>(INITIAL_TELEMETRY);
  const leaderboardRef = useRef<LeaderboardEntry[]>([]);
  const miniMapDotsRef = useRef<MiniMapDot[]>([]);
  const hudSubscribersRef = useRef<Set<() => void>>(new Set());
  const subscribeHud = useCallback((cb: () => void) => {
    hudSubscribersRef.current.add(cb);
    return () => {
      hudSubscribersRef.current.delete(cb);
    };
  }, []);
  const notifyHudSubscribers = useCallback(() => {
    for (const cb of hudSubscribersRef.current) cb();
  }, []);
  const getTelemetry = useCallback(() => telemetryRef.current, []);
  const getLeaderboard = useCallback(() => leaderboardRef.current, []);
  const getMiniMapDots = useCallback(() => miniMapDotsRef.current, []);
  const isRacingRef = useRef<boolean>(isRacing);
  isRacingRef.current = isRacing;
  const inOpenWorldRef = useRef<boolean>(inOpenWorld);
  inOpenWorldRef.current = inOpenWorld;
  const mapSyncMsRef = useRef<number>(0);
  const owPoseSaveMsRef = useRef<number>(0);
  const owDistAwardedKmRef = useRef<number>(0);
  const pendingJoinCodeRef = useRef<string | null>(null);
  const lastLaunchParamsRef = useRef<{
    mode: GameMode;
    options?: {
      openWorld?: boolean;
      skipCountdown?: boolean;
      targetValue?: number;
      aiCount?: number;
      laps?: number;
      track?: TrackDefinition;
    };
  } | null>(null);

  const showEventBanner = useCallback((text: string) => {
    setEventBanner(text);
    if (eventBannerTimerRef.current) window.clearTimeout(eventBannerTimerRef.current);
    eventBannerTimerRef.current = window.setTimeout(() => setEventBanner(null), 3200);
  }, []);

  const isHost = Boolean(room && playerId && room.hostId === playerId);
  const isRoomGuest = Boolean(room && playerId && room.hostId !== playerId);

  const roomRef = useRef(room);
  roomRef.current = room;
  const playerIdRef = useRef(playerId);
  playerIdRef.current = playerId;

  // Strictly admin-published GLB/GLTF/OBJ/STL cars everywhere
  const allImportedCars = useMemo(() => publishedCars, [publishedCars]);

  const enabledBuiltinTracks = useMemo(() => {
    if (!settings.builtinTracksEnabled) return [];
    const disabled = new Set(settings.disabledBuiltinBiomes || []);
    return BUILTIN_TRACKS.filter((t) => !disabled.has(t.biome));
  }, [settings.builtinTracksEnabled, settings.disabledBuiltinBiomes]);

  const allAvailableMaps = useMemo(
    () => [...playerCustomTracks, ...publishedMaps, ...enabledBuiltinTracks],
    [playerCustomTracks, publishedMaps, enabledBuiltinTracks]
  );

  const handleSaveCustomTrack = useCallback((track: TrackDefinition) => {
    setPlayerCustomTracks((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)];
      saveImportedTracks(next);
      return next;
    });
  }, []);

  const handleRenameCustomTrack = useCallback((id: string, name: string) => {
    setPlayerCustomTracks((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, name } : t));
      saveImportedTracks(next);
      return next;
    });
    setSelectedMap((cur) => (cur.id === id ? { ...cur, name } : cur));
  }, []);

  const handleDeleteCustomTrack = useCallback((id: string) => {
    setPlayerCustomTracks((prev) => {
      const next = prev.filter((t) => t.id !== id);
      saveImportedTracks(next);
      return next;
    });
    setSelectedMap((cur) => (cur.id === id ? BUILTIN_TRACKS[0] : cur));
  }, []);

  const triggerGoBanner = useCallback(() => {
    setCountdown(null);
    setGoBanner(true);
    engineRef.current?.playCountdownBeep(true);
    if (goBannerTimerRef.current) window.clearTimeout(goBannerTimerRef.current);
    goBannerTimerRef.current = window.setTimeout(() => setGoBanner(false), 1100);
  }, []);

  const syncMergedCarCatalog = useCallback(
    async (mergedCars: CarModelSpec[], preferredId?: string | null, defaultStarterId?: string | null) => {
      const engine = engineRef.current;
      if (engine) {
        void engine.setImportedCarCatalog(mergedCars);
      }

      if (mergedCars.length === 0) {
        engine?.clearPlayerCar();
        setActiveCar(null);
        setAvailableNodes([]);
        setWheelMapping({ fl: '', fr: '', rl: '', rr: '' });
        if (profileRef.current.selectedCarId) {
          updateProfile((p) => ({ ...p, selectedCarId: null }));
        }
        return;
      }

      // Enforce EXACTLY ONE free starter car per new player without altering existing player purchases
      const starterCar = resolveStarterCar(mergedCars, defaultStarterId ?? settings.defaultStarterCarId);
      const curProf = profileRef.current;
      const catalogIds = new Set(mergedCars.map((c) => c.id));
      const existingStarterValid = curProf.starterCarId && catalogIds.has(curProf.starterCarId)
        ? curProf.starterCarId
        : null;
      const effectiveStarterId = existingStarterValid || starterCar?.id || null;
      const hasAnyValidOwnedCar = curProf.ownedCarIds.some((id) => catalogIds.has(id));

      if (effectiveStarterId && (!existingStarterValid || (!hasAnyValidOwnedCar && !curProf.ownedCarIds.includes(effectiveStarterId)))) {
        updateProfile((p) => {
          const nextOwned = p.ownedCarIds.includes(effectiveStarterId)
            ? p.ownedCarIds
            : [effectiveStarterId, ...p.ownedCarIds];
          return {
            ...p,
            starterCarId: effectiveStarterId,
            ownedCarIds: nextOwned,
          };
        });
      }

      const currentCar = activeCarRef.current;
      const targetId = preferredId || currentCar?.id || profileRef.current.selectedCarId || effectiveStarterId;
      const matchingCar = targetId ? mergedCars.find((c) => c.id === targetId) : undefined;
      const starterFallback = effectiveStarterId ? mergedCars.find((c) => c.id === effectiveStarterId) : undefined;
      const nextCar = matchingCar || starterFallback || mergedCars[0];

      // Avoid reloading the exact same car instance unnecessarily (still refresh metadata/upgradeConfig)
      if (currentCar && currentCar.id === nextCar.id && currentCar.url === nextCar.url) {
        setActiveCar(nextCar);
        if (engine) {
          const carUpgrades = profileRef.current.perCarUpgrades?.[nextCar.id] || {
            ...DEFAULT_CAR_UPGRADES,
          };
          engine.setCarUpgrades(carUpgrades);
        }
        return;
      }

      const savedMap = profileRef.current.wheelMappings[nextCar.id];
      const specToLoad = savedMap ? { ...nextCar, wheelMapping: savedMap } : nextCar;

      if (engine) {
        setLoadingCar(true);
        setCarError(null);
        try {
          if (specToLoad.defaultColor) {
            setCarColor(specToLoad.defaultColor);
            engine.setCarColor(specToLoad.defaultColor);
          }
          await engine.setPlayerCarModel(specToLoad);
          const carUpgrades = profileRef.current.perCarUpgrades?.[specToLoad.id] || {
            ...DEFAULT_CAR_UPGRADES,
          };
          engine.setCarUpgrades(carUpgrades);
          setActiveCar(specToLoad);
          updateProfile((p) => ({
            ...p,
            selectedCarId: specToLoad.id,
            upgrades: carUpgrades,
          }));
        } catch (err) {
          setCarError(err instanceof Error ? err.message : 'Unable to load imported car model.');
          engine.clearPlayerCar();
          setActiveCar(null);
        } finally {
          setLoadingCar(false);
        }
      } else {
        setActiveCar(specToLoad);
      }
    },
    [updateProfile, settings.defaultStarterCarId]
  );

  const applyWeatherScales = useCallback((w: WeatherSettings): WeatherSettings => {
    const ov = weatherOverridesRef.current;
    if (!ov) return w;
    return {
      ...w,
      rain: Math.max(0, Math.min(1, w.rain * ov.rainIntensityScale)),
      fog: Math.max(0, Math.min(1, w.fog * ov.fogDensityScale)),
      windSpeed: Math.max(0, Math.min(100, w.windSpeed * ov.windStrengthScale)),
    };
  }, []);

  const syncPlayerSnapshot = useCallback((p: PlayerProfile, _recentRaceSummary?: string) => {
    // STRICT DATA SEPARATION:
    // Personal player progress (coins, diamonds, owned cars, upgrades, career progress, stats)
    // stays strictly on the player's own device (IndexedDB + Android persistent storage) and is
    // NEVER uploaded to the central game database.
    savePlayerProfile(p);
  }, []);

  const refreshCatalog = useCallback(async () => {
    const data = await fetchPublicCatalog();
    const nextSettings = data.settings;
    const nextMaps = data.maps.map(serverMapToTrack);
    const nextServerCars = data.cars.map(serverCarToSpec);

    setSettings(nextSettings);
    setPublishedMaps(nextMaps);
    setPublishedCars(nextServerCars);
    publishedCarsRef.current = nextServerCars;
    setCatalogBanners(data.banners || []);
    setCatalogCareerOverrides(data.careerOverrides || {});
    careerOverridesRef.current = data.careerOverrides || {};
    setCatalogWeatherOverrides(data.weatherOverrides || null);
    weatherOverridesRef.current = data.weatherOverrides || null;
    const nextUpgradePolicy = data.upgradePolicy || null;
    setCatalogUpgradePolicy(nextUpgradePolicy);
    upgradePolicyRef.current = nextUpgradePolicy;
    setCatalogNews(data.news || []);

    if (nextSettings.title) {
      document.title = nextSettings.title;
    }

    const engine = engineRef.current;
    engine?.setUpgradePolicy(nextUpgradePolicy);

    if (!initialSettingsAppliedRef.current) {
      initialSettingsAppliedRef.current = true;
      const preset = WEATHER_PRESETS[nextSettings.defaultWeatherPreset];
      if (preset) {
        setWeather({ ...preset.settings });
        engine?.setWeather(preset.settings);
      }
      setAssists((prev) => {
        const next = {
          ...prev,
          laps: nextSettings.defaultLaps,
          aiOpponents: nextSettings.defaultAiOpponents,
        };
        engine?.setAssists(next);
        return next;
      });
    } else if (!nextSettings.allowWeatherChange) {
      const preset = WEATHER_PRESETS[nextSettings.defaultWeatherPreset];
      if (preset) {
        setWeather({ ...preset.settings });
        engine?.setWeather(preset.settings);
      }
    }

    setActiveTab((prev) => {
      if (prev === 'weather' && !nextSettings.allowWeatherChange) return 'drive';
      if (prev === 'multiplayer' && !nextSettings.allowMultiplayer) return 'drive';
      return prev;
    });
    if (!nextSettings.allowWeatherChange) {
      setWeatherDrawerOpen(false);
    }

    engine?.setGameSettings({
      allowDamage: nextSettings.allowDamage ?? true,
      allowTraffic: nextSettings.allowTraffic ?? true,
    });
    engine?.setTrafficConfig(data.trafficConfig ?? null);
    engine?.setWorldPlacements(data.worldPlacements ?? []);
    engine?.setPublishedProps(data.props || []);
    void adManager.applyConfig(data.adConfig ?? null);
    if (!appOpenAttemptedRef.current) {
      appOpenAttemptedRef.current = true;
      void adManager.tryShowAppOpenAd();
    }

    if (data.publishMeta?.version) {
      liveCatalogVersionRef.current = data.publishMeta.version;
      liveCatalogChecksumRef.current = data.publishMeta.checksum;
    }

    // Cache newly published global assets (cars, maps, props) locally without touching player save data
    void syncPublishedGlobalAssets(data);

    await syncMergedCarCatalog(nextServerCars, null, nextSettings.defaultStarterCarId);
  }, [syncMergedCarCatalog]);

  const liveCatalogVersionRef = useRef<number>(0);
  const liveCatalogChecksumRef = useRef<string>('');
  const appOpenAttemptedRef = useRef<boolean>(false);

  // Keep every player session synced to the latest globally published version
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    const handleNewVersion = (ver?: number, checksum?: string) => {
      if (!active) return;
      const changed =
        (typeof ver === 'number' && ver > liveCatalogVersionRef.current) ||
        (typeof checksum === 'string' && checksum && checksum !== liveCatalogChecksumRef.current);
      if (changed) {
        void refreshCatalog();
      }
    };

    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; version?: number; checksum?: string };
          if (msg?.type === 'catalog:published') {
            handleNewVersion(msg.version, msg.checksum);
          }
        } catch {
          // ignore malformed messages
        }
      });
    } catch {
      // Fallback polling below handles environments without WebSocket
    }

    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      fetch('/api/catalog/version', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { version?: number; checksum?: string } | null) => {
          if (d) handleNewVersion(d.version, d.checksum);
        })
        .catch(() => {});
    }, 30000);

    return () => {
      active = false;
      window.clearInterval(poll);
      try {
        ws?.close();
      } catch {
        // ignore close errors
      }
    };
  }, [refreshCatalog]);

  const recordRaceResult = useCallback(
    (params: {
      mode: GameMode;
      won: boolean;
      completionTimeMs: number;
      bestLapMs: number | null;
      position: number;
      totalRacers: number;
      rewardCredits: number;
      xpEarned: number;
      driftScoreOverride?: number;
      careerEventId?: string;
      cleanRace?: boolean;
      isMpServerVerified?: boolean;
      mpBreakdown?: { baseCoins: number; cleanBonus: number; championshipBonus: number };
    }) => {
      const stats = engineRef.current?.getSessionStats() || {
        maxSpeedKmh: Math.round(telemetryRef.current.speedKmh),
        distanceM: 0,
        driftScore: telemetryRef.current.driftScore,
      };
      const finalDrift = params.driftScoreOverride ?? stats.driftScore;
      const modeTitle = GAME_MODES.find((m) => m.id === params.mode)?.title || 'Race';
      const mapName = selectedMapRef.current.name;
      const careerEv = activeCareerEventRef.current;
      const cleanRace = params.cleanRace ?? (telemetryRef.current.collisions ?? 0) === 0;
      const resultId = `res-${careerEv?.id || selectedMapRef.current.id}-${Math.round(params.completionTimeMs)}-${params.position}`;

      const prevSnap = profileRef.current;
      const alreadyClaimed = (prevSnap.claimedResultIds ?? []).includes(resultId);

      let totalCoins = params.rewardCredits;
      let totalDiamonds = 0;
      let baseCoins = params.rewardCredits;
      let positionBonus = 0;
      let cleanRaceBonus = 0;
      let objectivesBonus = 0;
      let firstCompletionBonus = 0;
      let championshipBonus = 0;
      let starsEarned = params.won ? 3 : params.position <= 3 ? 2 : 1;
      let hasNextLevel = false;

      const careerCleared = Boolean(
        careerEv &&
          (careerEv.mode === 'drift_challenge'
            ? params.won
            : params.won || params.position <= Math.min(3, Math.max(1, params.totalRacers)))
      );

      if (careerEv && careerEv.level && !params.isMpServerVerified) {
        const firstTime = careerCleared && !prevSnap.completedCareerIds.includes(careerEv.id);
        const allObjectives = params.position === 1 || (careerEv.mode === 'drift_challenge' && finalDrift >= careerEv.targetValue);
        const breakdown = computeCareerRewardBreakdown({
          level: careerEv.level,
          position: params.position,
          cleanRace,
          allObjectives,
          firstTimeCompletion: firstTime,
          isChampionshipVictory: Boolean(careerEv.isChampionship && params.won),
        });
        baseCoins = breakdown.baseCoins;
        positionBonus = breakdown.positionBonus;
        cleanRaceBonus = breakdown.cleanRaceBonus;
        objectivesBonus = breakdown.objectivesBonus;
        firstCompletionBonus = breakdown.firstCompletionBonus;
        championshipBonus = breakdown.championshipBonus;
        totalCoins = careerCleared ? breakdown.totalCoins : Math.round(breakdown.baseCoins * 0.25);
        totalDiamonds = careerCleared ? breakdown.diamonds : 0;
        starsEarned = careerCleared ? breakdown.stars : 0;
        hasNextLevel = careerCleared && careerEv.level < 100;
      } else if (params.mpBreakdown) {
        baseCoins = params.mpBreakdown.baseCoins;
        cleanRaceBonus = params.mpBreakdown.cleanBonus;
        championshipBonus = params.mpBreakdown.championshipBonus;
        totalCoins = params.rewardCredits;
      }

      if (alreadyClaimed) {
        totalCoins = 0;
        totalDiamonds = 0;
      }

      updateProfile((prev) => {
        if ((prev.claimedResultIds ?? []).includes(resultId)) return prev;
        const nextXp = addXp(prev, params.xpEarned);
        const completed = new Set(prev.completedCareerIds);
        if (params.careerEventId && careerCleared) completed.add(params.careerEventId);
        const nextBestTime =
          params.completionTimeMs > 1000 &&
          (prev.bestRaceTimeMs === null || params.completionTimeMs < prev.bestRaceTimeMs)
            ? params.completionTimeMs
            : prev.bestRaceTimeMs;

        const trackId = selectedMapRef.current.id;
        const prevBestLap = prev.bestLapTimesByTrack?.[trackId];
        const nextBestLapTimes =
          params.bestLapMs &&
          params.bestLapMs > 1000 &&
          (!prevBestLap || params.bestLapMs < prevBestLap)
            ? { ...(prev.bestLapTimesByTrack || {}), [trackId]: params.bestLapMs }
            : prev.bestLapTimesByTrack || {};

        const nextBestPos =
          params.position >= 1 && (prev.bestPosition === null || params.position < prev.bestPosition)
            ? params.position
            : prev.bestPosition;
        const isMp = Boolean(roomRef.current);

        const nextCareerRecords = { ...(prev.careerRecords || {}) };
        if (careerEv?.id) {
          const oldRec = nextCareerRecords[careerEv.id];
          nextCareerRecords[careerEv.id] = {
            completed: Boolean(oldRec?.completed || careerCleared),
            bestTimeMs:
              oldRec?.bestTimeMs && oldRec.bestTimeMs < params.completionTimeMs
                ? oldRec.bestTimeMs
                : params.completionTimeMs,
            bestPosition:
              oldRec?.bestPosition && oldRec.bestPosition < params.position
                ? oldRec.bestPosition
                : params.position,
            stars: Math.max(oldRec?.stars ?? 0, starsEarned),
            wins: (oldRec?.wins ?? 0) + (params.won ? 1 : 0),
            attempts: (oldRec?.attempts ?? 0) + 1,
          };
        }

        let walletTransactions = prev.walletTransactions;
        if (totalCoins > 0) {
          walletTransactions = appendWalletTx(walletTransactions, {
            id: `${resultId}-coins`,
            source: isMp ? 'multiplayer' : careerEv?.isChampionship && params.won ? 'championship' : 'career',
            label: careerEv ? `LV ${careerEv.level}: ${careerEv.trackName || careerEv.title}` : `${modeTitle} · ${mapName}`,
            amount: totalCoins,
            currency: 'coins',
            timestamp: Date.now(),
          });
        }
        if (totalDiamonds > 0) {
          walletTransactions = appendWalletTx(walletTransactions, {
            id: `${resultId}-diamonds`,
            source: careerEv?.isChampionship ? 'championship' : 'career',
            label: `Bonus Diamonds · ${careerEv?.trackName || mapName}`,
            amount: totalDiamonds,
            currency: 'diamonds',
            timestamp: Date.now(),
          });
        }

        return {
          ...prev,
          xp: nextXp.xp,
          level: nextXp.level,
          credits: prev.credits + totalCoins,
          diamonds: prev.diamonds + totalDiamonds,
          totalCoinsEarned: (prev.totalCoinsEarned ?? 0) + totalCoins,
          walletTransactions,
          claimedResultIds: [resultId, ...(prev.claimedResultIds ?? [])].slice(0, 300),
          totalRaces: prev.totalRaces + 1,
          wins: prev.wins + (params.won ? 1 : 0),
          losses: prev.losses + (params.won ? 0 : 1),
          cleanRacesCount: (prev.cleanRacesCount ?? 0) + (cleanRace ? 1 : 0),
          bestPosition: nextBestPos,
          multiplayerRaces: prev.multiplayerRaces + (isMp ? 1 : 0),
          multiplayerWins: prev.multiplayerWins + (isMp && params.won ? 1 : 0),
          distanceDrivenKm: prev.distanceDrivenKm + stats.distanceM / 1000,
          bestRaceTimeMs: nextBestTime,
          bestLapTimesByTrack: nextBestLapTimes,
          bestDriftScore: Math.max(prev.bestDriftScore, finalDrift),
          completedCareerIds: Array.from(completed),
          careerRecords: nextCareerRecords,
        };
      });

      engineRef.current?.playRaceFinish(Boolean(params.won));
      setRaceResult({
        resultId,
        modeTitle: careerEv ? `Career Level ${careerEv.level}` : modeTitle,
        mapName,
        position: params.position,
        totalRacers: params.totalRacers,
        completionTimeMs: params.completionTimeMs,
        bestLapMs: params.bestLapMs,
        distanceM: stats.distanceM,
        maxSpeedKmh: stats.maxSpeedKmh,
        driftScore: finalDrift,
        rewardCredits: totalCoins,
        rewardDiamonds: totalDiamonds,
        xpEarned: params.xpEarned,
        won: params.won,
        careerLevel: careerEv?.level,
        starsEarned,
        cleanRace,
        baseCoins,
        positionBonus,
        cleanRaceBonus,
        objectivesBonus,
        firstCompletionBonus,
        championshipBonus,
        hasNextLevel,
      });
      syncPlayerSnapshot(
        profileRef.current,
        `${careerEv ? `LV ${careerEv.level}` : modeTitle} · P${params.position}/${params.totalRacers}`
      );
    },
    [updateProfile, syncPlayerSnapshot]
  );

  // Mount Three.js scene engine and run real startup loading sequence
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new RacingSceneEngine(host, selectedMap, weather, assists, {
      onTelemetry: (t, lb) => {
        if (!isRacingRef.current) return;
        telemetryRef.current = t;
        const now = performance.now();
        if (now - mapSyncMsRef.current >= 220) {
          mapSyncMsRef.current = now;
          leaderboardRef.current = lb;
          if (engineRef.current) {
            miniMapDotsRef.current = engineRef.current.getCarNormalizedPositions();
            // Open World landmark discovery, pose saving & distance rewards
            if (inOpenWorldRef.current && now - owPoseSaveMsRef.current >= 1500) {
              owPoseSaveMsRef.current = now;
              const pose = engineRef.current.getPlayerPose();
              const stats = engineRef.current.getSessionStats();
              const distKm = stats.distanceM / 1000;
              updateProfile((prev) => {
                let next = { ...prev, openWorldLastPose: pose };
                const disc = new Set(prev.discoveredLandmarkIds ?? []);
                let walletTransactions = prev.walletTransactions;
                let bonusCoins = 0;

                for (const lm of OPEN_WORLD_LANDMARKS) {
                  if (disc.has(lm.id)) continue;
                  if (Math.hypot(pose.x - lm.x, pose.z - lm.z) <= lm.radius) {
                    disc.add(lm.id);
                    bonusCoins += lm.rewardCoins;
                    walletTransactions = appendWalletTx(walletTransactions, {
                      id: `ow-${lm.id}`,
                      source: 'open_world',
                      label: `${lm.kind === 'hidden' ? 'Hidden Landmark' : 'Discovered'}: ${lm.name}`,
                      amount: lm.rewardCoins,
                      currency: 'coins',
                      timestamp: Date.now(),
                    });
                    showEventBanner(
                      `${lm.kind === 'hidden' ? 'HIDDEN LANDMARK' : 'DISCOVERED'}: ${lm.name} (+${lm.rewardCoins.toLocaleString()} Coins)`
                    );
                  }
                }

                // Long-distance Open World driving reward every 5 km
                const milestoneKm = Math.floor(distKm / 5) * 5;
                if (milestoneKm >= 5 && milestoneKm > owDistAwardedKmRef.current) {
                  owDistAwardedKmRef.current = milestoneKm;
                  const clean = (t.collisions ?? 0) === 0;
                  const distReward = 2000 + (clean ? 1000 : 0);
                  bonusCoins += distReward;
                  walletTransactions = appendWalletTx(walletTransactions, {
                    id: `ow-dist-${Date.now()}`,
                    source: 'open_world',
                    label: clean ? `Long Distance (${milestoneKm}km) + Clean Drive` : `Long Distance (${milestoneKm}km)`,
                    amount: distReward,
                    currency: 'coins',
                    timestamp: Date.now(),
                  });
                  showEventBanner(`OPEN WORLD ${milestoneKm}KM BONUS (+${distReward.toLocaleString()} Coins)`);
                }

                if (bonusCoins > 0) {
                  next = {
                    ...next,
                    credits: prev.credits + bonusCoins,
                    totalCoinsEarned: (prev.totalCoinsEarned ?? 0) + bonusCoins,
                    discoveredLandmarkIds: Array.from(disc),
                    walletTransactions,
                  };
                }
                return next;
              });
            }
          }
        }
        notifyHudSubscribers();
      },
      onLocalStateBroadcast: (snap) => {
        mpRef.current?.sendPlayerState(snap as unknown as Record<string, unknown>);
      },
      onCarMetaChange: (nodes, mapping) => {
        setAvailableNodes(nodes);
        setWheelMapping(mapping);
      },
      onCarLoadProgress: (pct) => {
        setCarLoadProgress(pct);
      },
      onModeComplete: (mode, score) => {
        const ev = activeCareerEventRef.current;
        const tel = telemetryRef.current;
        const target =
          tel.modeTarget > 0
            ? tel.modeTarget
            : ev?.targetValue ??
              (mode === 'drift_challenge' ? 3000 : mode === 'highway_racing' ? 2000 : 3);
        const won = score >= target;
        const baseReward = mode === 'parking_challenge' ? 1500 : mode === 'highway_racing' ? 2000 : 1500;
        const reward = won ? baseReward : Math.round(baseReward * 0.25);
        const xpEarned = won
          ? 380 + Math.min(200, Math.floor(score / 20))
          : 110 + Math.min(90, Math.floor(score / 40));
        recordRaceResult({
          mode,
          won,
          completionTimeMs: tel.totalTimeMs,
          bestLapMs: tel.bestLapMs,
          position: tel.position,
          totalRacers: tel.totalRacers,
          rewardCredits: reward,
          xpEarned,
          driftScoreOverride: mode === 'drift_challenge' ? score : undefined,
          careerEventId: ev?.id,
        });
      },
      onAutoFinish: (finishTimeMs, bestLapMs) => {
        // In multiplayer, wait for server-authoritative race:reward token
        if (roomRef.current) return;
        const ev = activeCareerEventRef.current;
        const tel = telemetryRef.current;
        const mode = activeModeRef.current;
        const driftTarget = ev?.targetValue ?? (tel.modeTarget > 0 ? tel.modeTarget : 3000);
        const won =
          mode === 'drift_challenge' ? tel.driftScore >= driftTarget : tel.position === 1;
        const baseReward = won
          ? 1500
          : mode === 'drift_challenge'
            ? 375
            : tel.position === 2
              ? 1000
              : 650;
        const xpEarned = won ? 450 : 240;
        recordRaceResult({
          mode,
          won,
          completionTimeMs: finishTimeMs,
          bestLapMs,
          position: tel.position,
          totalRacers: tel.totalRacers,
          rewardCredits: baseReward,
          xpEarned,
          driftScoreOverride: mode === 'drift_challenge' ? tel.driftScore : undefined,
          careerEventId: ev?.id,
        });
      },
    });
    engineRef.current = engine;

    // Apply persisted player preferences
    engine.setGraphicsSettings(profile.graphics);
    engine.setAudioSettings(profile.audio);
    engine.setCarCustomization(profile.customization);
    engine.setCarUpgrades(profile.upgrades);
    engine.setPlayerName(profile.playerName);
    engine.setHeadlightOverride('auto');

    // Run genuine weighted task-based startup loader (never fakes 100%)
    loadingManager.resetAll();
    loadingManager.registerTasks([
      { id: 'engine', label: 'Initializing 3D renderer & physics...', weight: 2 },
      { id: 'profile', label: 'Applying player profile & preferences...', weight: 1 },
      { id: 'catalog', label: 'Syncing GLB cars, tracks & catalog...', weight: 3 },
    ]);
    const unsubLoader = loadingManager.subscribe((snap) => {
      setStartupProgress(snap.percent);
      setStartupStatus(snap.activeLabel);
      setStartupReady(snap.ready);
      setStartupError(snap.errorMessage);
    });
    loadingManager.completeTask('engine');
    loadingManager.completeTask('profile');

    let cancelled = false;
    (async () => {
      loadingManager.startTask('catalog', 'Syncing admin-published GLB cars, tracks & multiplayer catalog...');
      try {
        await refreshCatalog();
        if (cancelled) return;
        loadingManager.completeTask(
          'catalog',
          publishedCarsRef.current.length > 0
            ? 'All systems ready — press Play Now'
            : 'Ready — Admin can upload GLB cars in the Admin Panel'
        );
      } catch {
        if (cancelled) return;
        await syncMergedCarCatalog([]);
        await adManager.bootstrapNativeAdsIfNeeded();
        if (!appOpenAttemptedRef.current) {
          appOpenAttemptedRef.current = true;
          void adManager.tryShowAppOpenAd();
        }
        loadingManager.completeTask('catalog', 'Offline ready — press Play Now');
      }
    })();

    const unsubRaceLoader = raceLoadingManager.subscribe((snap) => {
      setRaceLoadSnap(snap);
    });
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMotionChange = (ev: MediaQueryListEvent) => setPrefersReducedMotion(ev.matches);
    mediaQuery?.addEventListener?.('change', onMotionChange);

    return () => {
      cancelled = true;
      unsubLoader();
      unsubRaceLoader();
      mediaQuery?.removeEventListener?.('change', onMotionChange);
      navigationManager.resetAll();
      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      if (goBannerTimerRef.current) window.clearTimeout(goBannerTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Zoom camera into showroom close-up when browsing Garage / Car Collection
  useEffect(() => {
    engineRef.current?.setShowcaseCloseUp(
      !isRacing && (activeTab === 'cars' || activeTab === 'collection')
    );
  }, [activeTab, isRacing]);

  // Pace 3D background rendering cleanly when occluded by menus/modals so buttons respond instantly
  useEffect(() => {
    const screenKind: ScreenKind = isRacing
      ? 'race'
      : showStartup
        ? 'startup'
        : infoModal === 'career100'
          ? 'career'
          : activeTab === 'cars' && garageInitialSection === 'dealership'
            ? 'dealership'
            : (activeTab as ScreenKind);
    navigationManager.navigateTo(screenKind);
    const mode: 'racing' | 'menu_hero' | 'menu_occluded' = isRacing
      ? 'racing'
      : showStartup ||
          infoModal !== null ||
          (activeTab !== 'drive' && activeTab !== 'cars' && activeTab !== 'collection')
        ? 'menu_occluded'
        : 'menu_hero';
    engineRef.current?.setUiScreenMode(mode);
  }, [isRacing, showStartup, infoModal, activeTab, garageInitialSection]);

  // Genuinely pause / resume physics, traffic, timers, and audio
  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  // Fetch IST daily reward status & read ?join=CODE invite link on mount
  useEffect(() => {
    const pk = profileRef.current.playerKey;
    if (pk) {
      fetch(`/api/daily-reward/status?playerKey=${encodeURIComponent(pk)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          if (Array.isArray(data.history)) setDailyHistory(data.history);
          updateProfile((p) => ({
            ...p,
            lastDailyClaimDay: data.claimedToday ? data.todayKey : p.lastDailyClaimDay === data.todayKey ? null : p.lastDailyClaimDay,
            dailyStreak: typeof data.streak === 'number' ? data.streak : p.dailyStreak,
          }));
        })
        .catch(() => {});
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const join = params.get('join');
      if (join && join.trim().length >= 2) {
        pendingJoinCodeRef.current = join.trim().toUpperCase();
        setShowStartup(false);
        setActiveTab('multiplayer');
      }
    } catch {
      // ignore
    }
    const initKey = profileRef.current.playerKey;
    const initName = profileRef.current.playerName;
    if (initKey) {
      void ensureServerUniqueUsername(initKey, initName)
        .then((assigned) => {
          if (assigned && assigned !== profileRef.current.playerName) {
            updateProfile((prev) => ({ ...prev, playerName: assigned }));
            engineRef.current?.setPlayerName(assigned);
            if (roomRef.current) mpRef.current?.updateProfile(assigned, carColorRef.current);
          }
          syncPlayerSnapshot(profileRef.current);
        })
        .catch(() => {
          syncPlayerSnapshot(profileRef.current);
        });
    } else {
      syncPlayerSnapshot(profileRef.current);
    }
  }, [updateProfile, syncPlayerSnapshot]);

  // Mount WebSocket multiplayer client once
  useEffect(() => {
    const client = new MultiplayerClient({
      onWelcome: (id) => {
        setPlayerId(id);
        if (pendingJoinCodeRef.current) {
          const code = pendingJoinCodeRef.current;
          pendingJoinCodeRef.current = null;
          client.joinRoom(code, profileRef.current.playerName, carColorRef.current, profileRef.current.playerKey);
        }
      },
      onConnectionChange: (conn) => setWsConnected(conn),
      onPing: (ms) => setMpLatencyMs(ms),
      onRoomList: (list) => setPublicRooms(list),
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        setRoomError(null);
        const myId = playerIdRef.current;
        if (nextRoom.hostId !== myId) {
          const incomingTrack = nextRoom.customTrack
            ? nextRoom.customTrack
            : getTrackById(nextRoom.trackId, publishedMapsRef.current);
          setInOpenWorld(false);
          setSelectedMap((prev) => {
            if (prev.id !== incomingTrack.id) {
              engineRef.current?.loadTrack(incomingTrack);
            }
            return incomingTrack;
          });
          setWeather(nextRoom.weather);
          engineRef.current?.setWeather(nextRoom.weather);
          setAssists((prev) => ({ ...prev, laps: nextRoom.laps }));
        }
        const validIds = new Set(nextRoom.members.map((m) => m.id));
        for (const key of Array.from(remoteMapRef.current.keys())) {
          if (!validIds.has(key)) remoteMapRef.current.delete(key);
        }
        engineRef.current?.updateRemoteRacers(Array.from(remoteMapRef.current.values()));
      },
      onRoomLeft: () => {
        setRoom(null);
        remoteMapRef.current.clear();
        engineRef.current?.clearRemoteRacers();
      },
      onRoomError: (err) => setRoomError(err),
      onCountdown: (value) => {
        const myRoom = roomRef.current;
        const slot = myRoom
          ? Math.max(0, myRoom.members.findIndex((m) => m.id === playerIdRef.current))
          : 0;
        if (value === 3) {
          tryLockLandscape();
          setShowStartup(false);
          setRaceResult(null);
          setIsRacing(true);
          setPaused(false);
          setWeatherDrawerOpen(false);
          setSettingsDrawerOpen(false);
          engineRef.current?.setRaceMode({
            racing: true,
            lockedOnGrid: true,
            isMultiplayer: true,
            gridSlot: slot,
          });
        }
        setCountdown(value);
        engineRef.current?.playCountdownBeep(false);
      },
      onRaceGo: () => {
        engineRef.current?.setRaceMode({
          racing: true,
          lockedOnGrid: false,
          isMultiplayer: true,
        });
        triggerGoBanner();
      },
      onRewardGranted: (reward: MultiplayerRewardPayload) => {
        const pk = profileRef.current.playerKey;
        void fetch('/api/multiplayer/claim-reward', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: reward.token, playerKey: pk }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((verified) => {
            if (!verified?.ok) return;
            const tel = telemetryRef.current;
            const myRoom = roomRef.current;
            recordRaceResult({
              mode: activeModeRef.current,
              won: verified.position === 1,
              completionTimeMs: reward.finishTimeMs,
              bestLapMs: tel.bestLapMs,
              position: verified.position,
              totalRacers: myRoom?.members.length ?? 1,
              rewardCredits: verified.totalCoins,
              xpEarned: verified.position === 1 ? 550 : 300,
              cleanRace: verified.cleanBonus > 0,
              isMpServerVerified: true,
              mpBreakdown: {
                baseCoins: verified.baseCoins,
                cleanBonus: verified.cleanBonus,
                championshipBonus: verified.championshipBonus,
              },
            });
          })
          .catch(() => {});
      },
      onRemotePlayerState: (state) => {
        remoteMapRef.current.set(state.id, state);
        engineRef.current?.updateRemoteRacers(Array.from(remoteMapRef.current.values()));
      },
      onRemotePlayerLeft: (id) => {
        remoteMapRef.current.delete(id);
        engineRef.current?.updateRemoteRacers(Array.from(remoteMapRef.current.values()));
      },
    });
    mpRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      mpRef.current = null;
    };
  }, [triggerGoBanner, recordRaceResult]);

  // Camera & Pause hotkeys during race
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyC' && isRacing) {
        setCameraMode((prev) => {
          const next = CAMERA_MODES[(CAMERA_MODES.indexOf(prev) + 1) % CAMERA_MODES.length];
          engineRef.current?.setCameraMode(next);
          return next;
        });
      }
      if ((e.code === 'Escape' || e.code === 'KeyP') && isRacing) {
        if (weatherDrawerOpen) setWeatherDrawerOpen(false);
        else if (settingsDrawerOpen) setSettingsDrawerOpen(false);
        else setPaused((v) => !v);
      } else if (e.code === 'Escape' && !isRacing) {
        if (showRaceLoader) {
          navigationManager.cancelRaceLaunch();
          raceLoadingManager.cancelAll();
          engineRef.current?.stopLoadingAmbience();
          setShowRaceLoader(false);
          setLaunchingRace(false);
        } else if (weatherDrawerOpen) {
          setWeatherDrawerOpen(false);
        } else if (settingsDrawerOpen) {
          setSettingsDrawerOpen(false);
        } else if (!showStartup && !infoModal && !launchingRace && activeTab !== 'drive') {
          setActiveTab('drive');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isRacing,
    weatherDrawerOpen,
    settingsDrawerOpen,
    showRaceLoader,
    showStartup,
    infoModal,
    launchingRace,
    activeTab,
  ]);

  const tryLockLandscape = useCallback(() => {
    const isCoarseTouch =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
    if (!isCoarseTouch) return;
    try {
      const orient = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
      if (orient && typeof orient.lock === 'function') {
        orient.lock('landscape').catch(() => {
          // Ignore browsers requiring fullscreen before orientation lock
        });
      }
    } catch {
      // Orientation lock unsupported
    }
  }, []);

  const handleRequestLandscapeFullscreen = useCallback(async () => {
    try {
      const docEl = document.documentElement as HTMLElement & {
        requestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement && typeof docEl.requestFullscreen === 'function') {
        await docEl.requestFullscreen().catch(() => {});
      }
      const orient = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
      if (orient && typeof orient.lock === 'function') {
        await orient.lock('landscape').catch(() => {});
      }
    } catch {
      // Ignore unsupported orientation lock
    }
  }, []);

  // Track coarse-pointer portrait mobile state so user gets a non-blocking rotate prompt
  useEffect(() => {
    const checkViewport = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const portrait = window.innerHeight > window.innerWidth + 24;
      setIsPortraitMobile(coarse && portrait);
      if (!portrait) setPortraitPromptDismissed(false);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
    };
  }, []);

  const handleRequestTiltPermission = useCallback(async () => {
    try {
      const DevOrient = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (DevOrient && typeof DevOrient.requestPermission === 'function') {
        const res = await DevOrient.requestPermission();
        setTiltNeedsPermission(res !== 'granted');
      } else {
        setTiltNeedsPermission(false);
      }
    } catch {
      setTiltNeedsPermission(true);
    }
  }, []);

  // Smooth landscape tilt steering when Steering Mode === 'tilt'
  useEffect(() => {
    if (!isRacing || paused || profile.graphics.steeringMode !== 'tilt') {
      if (profile.graphics.steeringMode === 'tilt') {
        engineRef.current?.setTouchControl({ steer: 0 });
      }
      setTiltNeedsPermission(false);
      return;
    }

    const DevOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (DevOrient && typeof DevOrient.requestPermission === 'function') {
      setTiltNeedsPermission(true);
    }

    const onOrientation = (ev: DeviceOrientationEvent) => {
      setTiltNeedsPermission(false);
      const beta = ev.beta ?? 0;
      const gamma = ev.gamma ?? 0;
      const angle =
        screen.orientation?.angle ??
        (typeof (window as unknown as { orientation?: number }).orientation === 'number'
          ? (window as unknown as { orientation: number }).orientation
          : 0);

      let tiltDeg = 0;
      if (angle === 90) tiltDeg = -beta;
      else if (angle === -90 || angle === 270) tiltDeg = beta;
      else if (angle === 180) tiltDeg = -gamma;
      else tiltDeg = gamma;

      const deadzone = 3.5;
      const maxRange = 28;
      const absTilt = Math.abs(tiltDeg);
      let norm = 0;
      if (absTilt > deadzone) {
        const mag = Math.min(1, (absTilt - deadzone) / (maxRange - deadzone));
        norm = -Math.sign(tiltDeg) * mag * Math.min(1.8, profile.graphics.steeringSensitivity);
      }
      engineRef.current?.setTouchControl({ steer: Math.max(-1, Math.min(1, norm)) });
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      engineRef.current?.setTouchControl({ steer: 0 });
    };
  }, [isRacing, paused, profile.graphics.steeringMode, profile.graphics.steeringSensitivity]);

  const handleSelectTrack = useCallback(
    (track: TrackDefinition) => {
      setInOpenWorld(false);
      setActiveCareerEvent(null);
      setSelectedMap(track);
      updateProfile((p) => ({ ...p, selectedMapId: track.id }));
      engineRef.current?.loadTrack(track);
      const nextLaps = settings.defaultLaps || track.defaultLaps;
      setAssists((prev) => {
        const next = { ...prev, laps: nextLaps };
        engineRef.current?.setAssists(next);
        return next;
      });
      if (!room && settings.allowWeatherChange && track.source === 'builtin') {
        const preset = WEATHER_PRESETS[track.recommendedWeather];
        if (preset) {
          setWeather({ ...preset.settings });
          engineRef.current?.setWeather(preset.settings);
        }
      }
      if (room && isHost) {
        mpRef.current?.updateRoomConfig({
          trackId: track.id,
          trackName: track.name,
          customTrack: track.source === 'imported' ? track : null,
          laps: nextLaps,
        });
      }
      setActiveTab('prerace');
    },
    [room, isHost, settings.defaultLaps, settings.allowWeatherChange, updateProfile]
  );

  const handleChangeWeather = useCallback(
    (nextWeather: WeatherSettings) => {
      if (!settings.allowWeatherChange) return;
      const scaled = applyWeatherScales(nextWeather);
      setWeather(nextWeather);
      engineRef.current?.setWeather(scaled);
      if (room && isHost) {
        mpRef.current?.updateRoomConfig({ weather: nextWeather });
      }
    },
    [room, isHost, settings.allowWeatherChange, applyWeatherScales]
  );

  const handleChangeAssists = useCallback(
    (nextAssists: PhysicsAssists) => {
      setAssists(nextAssists);
      engineRef.current?.setAssists(nextAssists);
      updateProfile((p) => ({ ...p, autoGear: nextAssists.autoGear }));
      if (room && isHost && nextAssists.laps !== room.laps) {
        mpRef.current?.updateRoomConfig({ laps: nextAssists.laps });
      }
    },
    [room, isHost, updateProfile]
  );

  const handleChangeGraphics = useCallback(
    (next: GraphicsSettings) => {
      updateProfile((p) => ({ ...p, graphics: next }));
      engineRef.current?.setGraphicsSettings(next);
    },
    [updateProfile]
  );

  const handleChangeAudio = useCallback(
    (next: AudioSettings) => {
      updateProfile((p) => ({ ...p, audio: next }));
      engineRef.current?.setAudioSettings(next);
    },
    [updateProfile]
  );

  const handleChangeCustomization = useCallback(
    (next: CarCustomization, cost = 0, label?: string): boolean => {
      if (cost > 0 && profileRef.current.credits < cost) return false;
      updateProfile((p) => {
        if (cost > 0 && p.credits < cost) return p;
        const nextHistory =
          cost > 0
            ? [
                {
                  id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  kind: 'customization' as const,
                  label: label || 'Vehicle Customization',
                  cost,
                  currency: 'coins' as const,
                  carId: activeCarRef.current?.id,
                  timestamp: Date.now(),
                },
                ...p.purchaseHistory,
              ].slice(0, 120)
            : p.purchaseHistory;
        const carId = activeCarRef.current?.id;
        return {
          ...p,
          credits: Math.max(0, p.credits - cost),
          totalCoinsSpent: (p.totalCoinsSpent ?? 0) + cost,
          walletTransactions:
            cost > 0
              ? appendWalletTx(p.walletTransactions, {
                  id: `tx-cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  source: 'customization',
                  label: label || 'Vehicle Customization',
                  amount: -cost,
                  currency: 'coins',
                  timestamp: Date.now(),
                })
              : p.walletTransactions,
          customization: next,
          perCarCustomization: carId ? { ...p.perCarCustomization, [carId]: next } : p.perCarCustomization,
          purchaseHistory: nextHistory,
        };
      });
      setCarColor(next.paintHex);
      engineRef.current?.setCarCustomization(next);
      if (room) mpRef.current?.updateProfile(profileRef.current.playerName, next.paintHex);
      return true;
    },
    [updateProfile, room]
  );

  const handlePurchaseCar = useCallback(
    (spec: CarModelSpec): boolean => {
      const lockKey = `purchase-car:${spec.id}`;
      if (!animationManager.tryAcquireLock(lockKey)) return false;
      try {
        if (spec.ownershipMode === 'restricted') {
          showEventBanner('This vehicle is currently restricted by the administrator.');
          return false;
        }
        const cur = profileRef.current;
        const starterId =
          cur.starterCarId ||
          resolveStarterCar(publishedCarsRef.current, settings.defaultStarterCarId)?.id ||
          null;
        // Prevent duplicate purchases or charging for the assigned single starter car
        if (isCarOwned(spec, cur.ownedCarIds, starterId)) return true;

        const price = Math.max(0, Math.round(spec.price ?? 0));
        if (cur.credits < price || price < 0) return false;
        let succeeded = false;
        let nextSnap: PlayerProfile | null = null;
        updateProfile((p) => {
          const pStarterId =
            p.starterCarId ||
            resolveStarterCar(publishedCarsRef.current, settings.defaultStarterCarId)?.id ||
            null;
          if (isCarOwned(spec, p.ownedCarIds, pStarterId) || p.credits < price) return p;
          succeeded = true;
          nextSnap = {
            ...p,
            credits: Math.max(0, p.credits - price),
            totalCoinsSpent: (p.totalCoinsSpent ?? 0) + price,
            walletTransactions: appendWalletTx(p.walletTransactions, {
              id: `tx-car-${spec.id}-${Date.now()}`,
              source: 'dealership',
              label: `Purchased ${spec.name}`,
              amount: -price,
              currency: 'coins',
              timestamp: Date.now(),
            }),
            ownedCarIds: [...p.ownedCarIds, spec.id],
            purchaseHistory: [
              {
                id: `car-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                kind: 'car' as const,
                label: `Purchased ${spec.name}`,
                cost: price,
                currency: 'coins' as const,
                carId: spec.id,
                timestamp: Date.now(),
              },
              ...p.purchaseHistory,
            ].slice(0, 120),
          };
          return nextSnap;
        });
        if (succeeded && nextSnap) {
          engineRef.current?.playPurchaseSuccess();
          syncPlayerSnapshot(nextSnap, `Bought ${spec.name}`);
        }
        return succeeded || profileRef.current.ownedCarIds.includes(spec.id);
      } finally {
        window.setTimeout(() => animationManager.releaseLock(lockKey), 350);
      }
    },
    [updateProfile, showEventBanner, syncPlayerSnapshot, settings.defaultStarterCarId]
  );

  const handleUpgradePart = useCallback(
    async (part: keyof CarUpgrades, cost: number): Promise<boolean> => {
      const car = activeCarRef.current;
      const cur = profileRef.current;
      if (!car) {
        showEventBanner('Select a vehicle before upgrading.');
        return false;
      }
      const carUpgrades: CarUpgrades = {
        ...DEFAULT_CAR_UPGRADES,
        ...(cur.perCarUpgrades?.[car.id] || cur.upgrades),
      };
      const maxLv = resolveCarMaxLevel(car, part, upgradePolicyRef.current);
      const curLv = Math.max(1, carUpgrades[part] ?? 1);
      if (curLv >= maxLv) {
        showEventBanner(`${part.toUpperCase()} is already at MAX LEVEL (${maxLv}).`);
        return false;
      }
      if (cur.credits < cost) {
        showEventBanner('Insufficient coins for this upgrade.');
        return false;
      }

      const txId = `upg-${cur.playerKey || 'local'}-${car.id}-${part}-${curLv}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const lockKey = `upgrade:${car.id}:${part}`;
      if (!animationManager.tryAcquireLock(lockKey)) return false;
      try {
        // Sync latest player snapshot before server-side atomic coin deduction
        syncPlayerSnapshot(cur);
        const result = await purchaseCarUpgrade({
          playerKey: cur.playerKey || 'local-player',
          playerName: cur.playerName || 'Driver',
          carId: car.id,
          part,
          txId,
          clientCredits: cur.credits,
          currentLevel: curLv,
        });

        const nextUpgrades: CarUpgrades = {
          ...carUpgrades,
          ...result.upgrades,
        };
        engineRef.current?.setCarUpgrades(nextUpgrades);
        updateProfile((p) => {
          const charged = Math.max(0, result.costCharged ?? cost);
          const nextCredits =
            typeof result.creditsRemaining === 'number' && Number.isFinite(result.creditsRemaining)
              ? Math.max(0, result.creditsRemaining)
              : Math.max(0, p.credits - charged);
          return {
            ...p,
            credits: nextCredits,
            totalCoinsSpent: (p.totalCoinsSpent ?? 0) + charged,
            walletTransactions:
              charged > 0
                ? appendWalletTx(p.walletTransactions, {
                    id: txId,
                    source: 'upgrade',
                    label: `${car.name} · ${part.toUpperCase()} Lv ${result.newLevel}/${result.maxLevel}`,
                    amount: -charged,
                    currency: 'coins',
                    timestamp: Date.now(),
                  })
                : p.walletTransactions,
            upgrades: nextUpgrades,
            perCarUpgrades: { ...p.perCarUpgrades, [car.id]: nextUpgrades },
            purchaseHistory:
              charged > 0
                ? [
                    {
                      id: txId,
                      kind: 'upgrade' as const,
                      label: `${car.name} · ${part.toUpperCase()} Lv ${result.newLevel}/${result.maxLevel}`,
                      cost: charged,
                      currency: 'coins' as const,
                      carId: car.id,
                      timestamp: Date.now(),
                    },
                    ...p.purchaseHistory,
                  ].slice(0, 120)
                : p.purchaseHistory,
          };
        });
        engineRef.current?.playUpgradeSuccess();
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upgrade failed.';
        showEventBanner(message);
        return false;
      } finally {
        animationManager.releaseLock(lockKey);
      }
    },
    [updateProfile, syncPlayerSnapshot, showEventBanner]
  );

  const handleBuyFullPackage = useCallback((): boolean => {
    const car = activeCarRef.current;
    const cur = profileRef.current;
    if (!car) return false;
    const lockKey = `pkg:${car.id}`;
    if (!animationManager.tryAcquireLock(lockKey)) return false;
    try {
      const baseUpgrades: CarUpgrades = {
        ...DEFAULT_CAR_UPGRADES,
        ...(cur.perCarUpgrades?.[car.id] || cur.upgrades),
      };
      const canUpgradeAny = UPGRADE_PART_KEYS.some(
        (k) => (baseUpgrades[k] ?? 1) < resolveCarMaxLevel(car, k, upgradePolicyRef.current)
      );
      if (!canUpgradeAny) {
        showEventBanner('All upgrades on this car are already at MAX LEVEL.');
        return false;
      }
      if (cur.credits < FULL_PERFORMANCE_PACKAGE_COST) return false;
      let applied = false;
      updateProfile((p) => {
        if (p.credits < FULL_PERFORMANCE_PACKAGE_COST) return p;
        applied = true;
        const curCarUpg: CarUpgrades = {
          ...DEFAULT_CAR_UPGRADES,
          ...(p.perCarUpgrades?.[car.id] || p.upgrades),
        };
        const nextUpg: CarUpgrades = { ...curCarUpg };
        for (const k of UPGRADE_PART_KEYS) {
          const maxLv = resolveCarMaxLevel(car, k, upgradePolicyRef.current);
          nextUpg[k] = Math.min(maxLv, (curCarUpg[k] ?? 1) + 1);
        }
        engineRef.current?.setCarUpgrades(nextUpg);
        return {
          ...p,
          credits: p.credits - FULL_PERFORMANCE_PACKAGE_COST,
          totalCoinsSpent: (p.totalCoinsSpent ?? 0) + FULL_PERFORMANCE_PACKAGE_COST,
          walletTransactions: appendWalletTx(p.walletTransactions, {
            id: `tx-pkg-${Date.now()}`,
            source: 'upgrade',
            label: `${car.name} · Full Performance Package (+1 All)`,
            amount: -FULL_PERFORMANCE_PACKAGE_COST,
            currency: 'coins',
            timestamp: Date.now(),
          }),
          upgrades: nextUpg,
          perCarUpgrades: { ...p.perCarUpgrades, [car.id]: nextUpg },
          purchaseHistory: [
            {
              id: `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'package' as const,
              label: `${car.name} · Full Performance Package (+1 All)`,
              cost: FULL_PERFORMANCE_PACKAGE_COST,
              currency: 'coins' as const,
              carId: car.id,
              timestamp: Date.now(),
            },
            ...p.purchaseHistory,
          ].slice(0, 120),
        };
      });
      if (applied) {
        engineRef.current?.playUpgradeSuccess();
      }
      return applied;
    } finally {
      window.setTimeout(() => animationManager.releaseLock(lockKey), 350);
    }
  }, [updateProfile, showEventBanner]);

  const handleRepairCar = useCallback(() => {
    engineRef.current?.repairPlayerCar();
  }, []);

  const handleApplyWheelMapping = useCallback(
    (mapping: WheelMapping) => {
      setWheelMapping(mapping);
      engineRef.current?.applyWheelMapping(mapping);
      if (!activeCar) return;
      updateProfile((p) => ({
        ...p,
        wheelMappings: { ...p.wheelMappings, [activeCar.id]: mapping },
      }));
    },
    [activeCar, updateProfile]
  );

  const carSelectSeqRef = useRef(0);

  const handleSelectCar = useCallback(
    async (spec: CarModelSpec) => {
      const engine = engineRef.current;
      if (!engine) return;
      const seq = ++carSelectSeqRef.current;
      const lockKey = 'car-select';
      navigationManager.finishAction(lockKey);
      navigationManager.beginAction(lockKey, 20000);
      setCarError(null);
      setLoadingCar(true);
      try {
        const savedMap = profileRef.current.wheelMappings[spec.id];
        const specToLoad = savedMap ? { ...spec, wheelMapping: savedMap } : spec;
        const nextColor =
          spec.format === 'builtin'
            ? profileRef.current.customization.paintHex
            : spec.defaultColor || carColor;
        setCarColor(nextColor);
        engine.setCarColor(nextColor);
        await engine.setPlayerCarModel(specToLoad);
        // Ignore stale async completion if player switched to another car meanwhile
        if (seq !== carSelectSeqRef.current) return;
        const carUpgrades: CarUpgrades = {
          ...DEFAULT_CAR_UPGRADES,
          ...(profileRef.current.perCarUpgrades?.[specToLoad.id] || {}),
        };
        engine.setCarUpgrades(carUpgrades);
        setActiveCar(specToLoad);
        updateProfile((p) => ({
          ...p,
          selectedCarId: specToLoad.id,
          upgrades: carUpgrades,
        }));
        if (room) mpRef.current?.updateProfile(profileRef.current.playerName, nextColor);
      } catch (err) {
        if (seq === carSelectSeqRef.current) {
          setCarError(err instanceof Error ? err.message : 'Unable to load car model.');
        }
      } finally {
        if (seq === carSelectSeqRef.current) {
          setLoadingCar(false);
          navigationManager.finishAction(lockKey);
        }
      }
    },
    [carColor, room, updateProfile]
  );

  const startSession = useCallback(
    async (
      mode: GameMode,
      options?: {
        openWorld?: boolean;
        skipCountdown?: boolean;
        targetValue?: number;
        aiCount?: number;
        laps?: number;
        track?: TrackDefinition;
      }
    ) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (!activeCarRef.current) {
        setActiveTab('cars');
        setCarError('Import at least one GLB car model in the Garage before driving.');
        return;
      }

      const abortCtrl = navigationManager.beginRaceLaunch(mode);
      if (!abortCtrl) return; // Prevent duplicate race starts from double-taps
      const { signal } = abortCtrl;

      lastLaunchParamsRef.current = { mode, options };
      setLaunchingRace(true);

      const useOpenWorld = Boolean(options?.openWorld);
      const trackToPlay =
        options?.track ||
        (selectedMap.id === 'open-world' ? BUILTIN_TRACKS[0] : selectedMap) ||
        BUILTIN_TRACKS[0];
      const modeTitle =
        GAME_MODES.find((m) => m.id === mode)?.title ||
        (useOpenWorld ? 'Open World' : 'Circuit Race');
      setRaceLoadMeta({
        modeLabel: modeTitle,
        trackName: useOpenWorld ? 'DRAVYRON Open World' : trackToPlay.name,
        carName: activeCarRef.current?.name || 'Vehicle',
      });

      raceLoadingManager.registerTasks(
        RACE_LAUNCH_STAGES.map((s) => ({
          id: s.id,
          label: s.label,
          weight: s.weight,
        }))
      );
      setShowRaceLoader(true);
      engine.playLoadingLogoIntro(true);
      engine.startLoadingAmbience(true);

      let currentStage: RaceLaunchStageId = 'init';
      const yieldTick = () =>
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 16);
        });

      try {
        // 1. INITIALIZING GAME...
        currentStage = 'init';
        raceLoadingManager.startTask('init', '1. INITIALIZING GAME...');
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setRaceResult(null);
        setActiveMode(mode);
        setPaused(false);
        setWeatherDrawerOpen(false);
        setSettingsDrawerOpen(false);
        await yieldTick();
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');
        raceLoadingManager.completeTask('init');

        // 2. LOADING PLAYER PROFILE...
        currentStage = 'profile';
        raceLoadingManager.startTask('profile', '2. LOADING PLAYER PROFILE...');
        engine.setPlayerName(profileRef.current.playerName);
        engine.setCarColor(carColor);
        engine.setGraphicsSettings(profileRef.current.graphics);
        engine.setAudioSettings(profileRef.current.audio);
        await yieldTick();
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');
        raceLoadingManager.completeTask('profile');

        // 3. LOADING VEHICLES...
        currentStage = 'vehicles';
        raceLoadingManager.startTask('vehicles', '3. LOADING VEHICLES...', {
          completedItems: 0,
          totalItems: 1,
        });
        const curCar = activeCarRef.current;
        const starterId =
          profileRef.current.starterCarId ||
          resolveStarterCar(publishedCarsRef.current, settings.defaultStarterCarId)?.id ||
          null;
        const isCurOwned = isCarOwned(curCar, profileRef.current.ownedCarIds, starterId);
        if (!isCurOwned) {
          const ownedFallback =
            publishedCarsRef.current.find((c) => isCarOwned(c, profileRef.current.ownedCarIds, starterId)) ||
            publishedCarsRef.current[0];
          if (ownedFallback) {
            await handleSelectCar(ownedFallback);
          }
        }
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');
        const sessionCar = activeCarRef.current;
        const sessionUpgrades: CarUpgrades = {
          ...DEFAULT_CAR_UPGRADES,
          ...(sessionCar ? profileRef.current.perCarUpgrades?.[sessionCar.id] || {} : profileRef.current.upgrades),
        };
        engine.setUpgradePolicy(upgradePolicyRef.current);
        engine.setCarUpgrades(sessionUpgrades);
        engine.setHeadlightOverride(headlightOverride);
        raceLoadingManager.completeTask('vehicles');

        // 4. LOADING RACING TRACK... & 5. LOADING ENVIRONMENT...
        currentStage = 'track';
        raceLoadingManager.startTask('track', '4. LOADING RACING TRACK...', {
          completedItems: 0,
          totalItems: useOpenWorld ? 2 : 3,
        });
        setInOpenWorld(useOpenWorld);
        inOpenWorldRef.current = useOpenWorld;
        owDistAwardedKmRef.current = 0;

        const handleEngineStage = (
          stage: 'track' | 'environment' | 'prepare',
          progress01: number,
          label: string,
          completed?: number,
          total?: number
        ) => {
          if (stage === 'track') {
            currentStage = 'track';
            raceLoadingManager.updateTaskProgress('track', progress01, `4. LOADING RACING TRACK... (${label})`, {
              completedItems: completed,
              totalItems: total,
            });
          } else if (stage === 'environment') {
            if (raceLoadingManager.getSnapshot().tasks.find((t) => t.id === 'track')?.status !== 'completed') {
              raceLoadingManager.completeTask('track');
            }
            currentStage = 'environment';
            raceLoadingManager.updateTaskProgress(
              'environment',
              progress01,
              `5. LOADING ENVIRONMENT... (${label})`,
              { completedItems: completed, totalItems: total }
            );
          } else if (stage === 'prepare') {
            if (raceLoadingManager.getSnapshot().tasks.find((t) => t.id === 'track')?.status !== 'completed') {
              raceLoadingManager.completeTask('track');
            }
            if (raceLoadingManager.getSnapshot().tasks.find((t) => t.id === 'environment')?.status !== 'completed') {
              raceLoadingManager.completeTask('environment');
            }
            currentStage = 'prepare';
            raceLoadingManager.updateTaskProgress('prepare', progress01, `6. PREPARING RACE... (${label})`, {
              completedItems: completed,
              totalItems: total,
            });
          }
        };

        if (useOpenWorld) {
          await engine.loadOpenWorldAsync(
            mode,
            options?.targetValue || 0,
            profileRef.current.openWorldLastPose || null,
            { signal, onStage: handleEngineStage }
          );
        } else {
          setSelectedMap(trackToPlay);
          await engine.loadTrackAsync(trackToPlay, { signal, onStage: handleEngineStage });
          engine.setGameMode(mode, options?.targetValue || 0);
        }
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');
        raceLoadingManager.completeTask('track');
        raceLoadingManager.completeTask('environment');

        // 6. PREPARING RACE...
        currentStage = 'prepare';
        const nextAssists = {
          ...assists,
          aiOpponents:
            options?.aiCount !== undefined
              ? options.aiCount
              : mode === 'time_trial' || mode === 'drift_challenge'
                ? 0
                : assists.aiOpponents,
          laps: options?.laps !== undefined ? options.laps : assists.laps,
        };
        setAssists(nextAssists);
        engine.setAssists(nextAssists);
        tryLockLandscape();
        await yieldTick();
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');
        raceLoadingManager.completeTask('prepare');

        // 7. RACE READY!
        currentStage = 'ready';
        raceLoadingManager.startTask('ready', '7. RACE READY!');
        raceLoadingManager.completeTask('ready', '7. RACE READY!');
        engine.playRaceReadyChime();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
        if (signal.aborted) throw new DOMException('Loading aborted', 'AbortError');

        engine.stopLoadingAmbience();
        setShowRaceLoader(false);
        setActiveTab('drive');
        setIsRacing(true);

        if (options?.skipCountdown || mode === 'free_drive') {
          setCountdown(null);
          engine.setRaceMode({
            racing: true,
            lockedOnGrid: false,
            isMultiplayer: false,
            gridSlot: 0,
          });
        } else {
          engine.setRaceMode({
            racing: true,
            lockedOnGrid: true,
            isMultiplayer: false,
            gridSlot: 0,
          });
          setCountdown(3);
          engine.playCountdownBeep(false);
          let count = 3;
          countdownTimerRef.current = window.setInterval(() => {
            count--;
            if (count > 0) {
              setCountdown(count);
              engineRef.current?.playCountdownBeep(false);
            } else {
              if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
              engineRef.current?.setRaceMode({
                racing: true,
                lockedOnGrid: false,
                isMultiplayer: false,
              });
              triggerGoBanner();
            }
          }, 1000);
        }
        navigationManager.finishRaceLaunch();
        setLaunchingRace(false);
      } catch (err) {
        engine.stopLoadingAmbience();
        navigationManager.finishRaceLaunch();
        setLaunchingRace(false);
        if ((err as Error)?.name === 'AbortError' || signal.aborted) {
          raceLoadingManager.cancelAll();
          setShowRaceLoader(false);
          return;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Asset loading failed. Check your connection or try again.';
        raceLoadingManager.failTask(currentStage, message);
      }
    },
    [selectedMap, assists, carColor, headlightOverride, triggerGoBanner, handleSelectCar, settings.defaultStarterCarId, tryLockLandscape]
  );

  const handleCancelRaceLaunch = useCallback(() => {
    navigationManager.cancelRaceLaunch();
    raceLoadingManager.cancelAll();
    engineRef.current?.stopLoadingAmbience();
    setShowRaceLoader(false);
    setLaunchingRace(false);
  }, []);

  const handleRetryRaceLaunch = useCallback(() => {
    const last = lastLaunchParamsRef.current;
    if (!last) {
      setShowRaceLoader(false);
      return;
    }
    navigationManager.resetAll();
    void startSession(last.mode, last.options);
  }, [startSession]);

  const handleLaunchCareerEvent = useCallback(
    (ev: CareerEvent) => {
      const lv = ev.level ?? 1;
      const ov = careerOverridesRef.current[String(lv)];
      if (ov?.disabled) {
        showEventBanner(`Career Level ${lv} is temporarily paused by admin.`);
        return;
      }
      const unlocked =
        lv === 1 || profileRef.current.completedCareerIds.includes(`career-lv-${lv - 1}`);
      if (!unlocked) {
        showEventBanner(`Complete Career Level ${lv - 1} first to unlock Level ${lv}.`);
        return;
      }
      const mergedEv: CareerEvent = ov
        ? {
            ...ev,
            title: ov.title || ev.title,
            trackName: ov.title || ev.trackName,
            trackId: ov.trackId || ev.trackId,
            aiCount: ov.aiCount ?? ev.aiCount,
            rewardCredits: ov.baseCoins ?? ev.rewardCredits,
          }
        : ev;
      setActiveCareerEvent(mergedEv);
      const targetPreset = (ov?.weatherPreset as WeatherPresetId) || mergedEv.weatherSettings?.preset;
      const nextWeather =
        targetPreset && WEATHER_PRESETS[targetPreset]
          ? { ...WEATHER_PRESETS[targetPreset].settings }
          : mergedEv.weatherSettings;
      if (nextWeather) {
        setWeather({ ...nextWeather });
        engineRef.current?.setWeather(applyWeatherScales(nextWeather));
      }
      engineRef.current?.setDynamicWeatherEnabled(
        Boolean(mergedEv.dynamicWeather && (weatherOverridesRef.current?.dynamicWeatherEnabled ?? true)),
        nextWeather?.preset === 'storm'
      );
      const track = getTrackById(mergedEv.trackId, [...playerCustomTracks, ...publishedMaps]);
      void startSession(mergedEv.mode, {
        openWorld: false,
        targetValue: mergedEv.targetValue,
        aiCount: mergedEv.aiCount,
        laps: mergedEv.laps,
        track,
      });
    },
    [playerCustomTracks, publishedMaps, startSession, showEventBanner, applyWeatherScales]
  );

  const handleLaunchMode = useCallback(
    (mode: GameMode) => {
      if (mode === 'career') {
        const completedSet = new Set(profileRef.current.completedCareerIds);
        const nextCareerEv =
          CAREER_CHAMPIONSHIP_100.find((ev) => {
            const lv = ev.level ?? 1;
            const ov = careerOverridesRef.current[String(lv)];
            if (ov?.disabled) return false;
            const unlocked = lv === 1 || completedSet.has(`career-lv-${lv - 1}`);
            return unlocked && !completedSet.has(ev.id);
          }) ||
          CAREER_CHAMPIONSHIP_100.find((ev) => !careerOverridesRef.current[String(ev.level ?? 1)]?.disabled) ||
          CAREER_CHAMPIONSHIP_100[0];
        if (nextCareerEv) {
          handleLaunchCareerEvent(nextCareerEv);
        }
        return;
      }

      setActiveCareerEvent(null);
      if (mode === 'free_drive') {
        void startSession('free_drive', {
          openWorld: true,
          skipCountdown: true,
          aiCount: 0,
        });
      } else if (mode === 'parking_challenge') {
        void startSession('parking_challenge', {
          openWorld: true,
          targetValue: 3,
          aiCount: 0,
        });
      } else if (mode === 'highway_racing') {
        const highwayTrack =
          selectedMap.category === 'highway_racing'
            ? selectedMap
            : enabledBuiltinTracks.find((t) => t.category === 'highway_racing') || BUILTIN_TRACKS[0];
        void startSession('street_racing', {
          openWorld: false,
          track: highwayTrack,
          aiCount: Math.max(1, assists.aiOpponents),
          laps: assists.laps,
        });
      } else if (mode === 'drift_challenge') {
        void startSession('drift_challenge', {
          openWorld: false,
          targetValue: 3000,
          aiCount: 0,
          laps: assists.laps,
        });
      } else if (mode === 'time_trial') {
        void startSession('time_trial', { openWorld: false, aiCount: 0, laps: assists.laps });
      } else {
        void startSession('street_racing', {
          openWorld: false,
          aiCount: Math.max(1, assists.aiOpponents),
          laps: assists.laps,
        });
      }
    },
    [assists.aiOpponents, assists.laps, enabledBuiltinTracks, handleLaunchCareerEvent, selectedMap, startSession]
  );

  const handleClaimAchievement = useCallback(
    (id: string, coins: number, diamonds: number) => {
      const lockKey = `claim-ach:${id}`;
      if (!navigationManager.beginAction(lockKey, 2000)) return;
      try {
        updateProfile((p) => {
          if (p.achievementsUnlocked.includes(id)) return p;
          let tx = appendWalletTx(p.walletTransactions, {
            id: `ach-${id}-coins`,
            source: 'achievement',
            label: `Achievement Reward (${id})`,
            amount: coins,
            currency: 'coins',
            timestamp: Date.now(),
          });
          if (diamonds > 0) {
            tx = appendWalletTx(tx, {
              id: `ach-${id}-diamonds`,
              source: 'achievement',
              label: `Achievement Diamonds (${id})`,
              amount: diamonds,
              currency: 'diamonds',
              timestamp: Date.now(),
            });
          }
          return {
            ...p,
            credits: p.credits + coins,
            diamonds: p.diamonds + diamonds,
            totalCoinsEarned: (p.totalCoinsEarned ?? 0) + coins,
            achievementsUnlocked: [...p.achievementsUnlocked, id],
            walletTransactions: tx,
          };
        });
      } finally {
        window.setTimeout(() => navigationManager.finishAction(lockKey), 300);
      }
    },
    [updateProfile]
  );

  const handleClaimDailyReward = useCallback(async () => {
    const lockKey = 'claim-daily';
    if (!navigationManager.beginAction(lockKey, 15000)) return;
    setDailyError(null);
    setDailyClaiming(true);
    try {
      const res = await fetch('/api/daily-reward/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerKey: profileRef.current.playerKey }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDailyError(data?.error || 'Could not claim daily reward.');
        if (data?.claimedToday) {
          updateProfile((p) => ({ ...p, lastDailyClaimDay: getIstDateKey() }));
        }
        return;
      }
      if (Array.isArray(data.history)) setDailyHistory(data.history);
      updateProfile((p) => ({
        ...p,
        credits: p.credits + Number(data.coins || 0),
        totalCoinsEarned: (p.totalCoinsEarned ?? 0) + Number(data.coins || 0),
        lastDailyClaimDay: data.todayKey || getIstDateKey(),
        dailyStreak: Number(data.streak || p.dailyStreak + 1),
        walletTransactions: appendWalletTx(p.walletTransactions, {
          id: `daily-${data.todayKey}`,
          source: 'daily',
          label: `Daily Login Reward (Day ${data.day})`,
          amount: Number(data.coins || 0),
          currency: 'coins',
          timestamp: Date.now(),
        }),
      }));
    } catch {
      setDailyError('Network error while claiming daily reward.');
    } finally {
      setDailyClaiming(false);
      navigationManager.finishAction(lockKey);
    }
  }, [updateProfile]);

  const handlePrimaryRaceClick = () => {
    if (room) {
      if (isHost) mpRef.current?.startRace();
      else setActiveTab('multiplayer');
    } else {
      setActiveTab('prerace');
    }
  };

  const handleExitRace = useCallback(() => {
    if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
    setCountdown(null);
    setGoBanner(false);
    setRaceResult(null);
    setIsRacing(false);
    setPaused(false);
    setWeatherDrawerOpen(false);
    setSettingsDrawerOpen(false);
    engineRef.current?.setPaused(false);
    const activeRoom = roomRef.current;
    const amHost = Boolean(activeRoom && playerIdRef.current && activeRoom.hostId === playerIdRef.current);
    engineRef.current?.setRaceMode({
      racing: false,
      lockedOnGrid: false,
      isMultiplayer: Boolean(activeRoom),
    });
    if (activeRoom && amHost) {
      mpRef.current?.resetToLobby();
    }
  }, []);

  const handleRestartRace = useCallback(() => {
    setRaceResult(null);
    setPaused(false);
    const activeRoom = roomRef.current;
    const amHost = Boolean(activeRoom && playerIdRef.current && activeRoom.hostId === playerIdRef.current);
    if (activeRoom) {
      if (amHost) mpRef.current?.startRace();
    } else {
      engineRef.current?.restartRace(0);
    }
  }, []);

  const handleChangeName = (name: string) => {
    updateProfile((p) => ({ ...p, playerName: name }));
    engineRef.current?.setPlayerName(name);
    if (room) mpRef.current?.updateProfile(name, carColor);
  };

  const handleChangeColor = (hex: string) => {
    handleChangeCustomization({ ...profile.customization, paintHex: hex });
  };

  const handleTouchControl = useCallback((patch: Partial<CarControls>) => {
    engineRef.current?.setTouchControl(patch);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const next = CAMERA_MODES[(CAMERA_MODES.indexOf(prev) + 1) % CAMERA_MODES.length];
      engineRef.current?.setCameraMode(next);
      return next;
    });
  }, []);

  const handleCycleHeadlights = useCallback(() => {
    setHeadlightOverride((prev) => {
      const next = HEADLIGHT_MODES[(HEADLIGHT_MODES.indexOf(prev) + 1) % HEADLIGHT_MODES.length];
      engineRef.current?.setHeadlightOverride(next);
      return next;
    });
  }, []);

  const handleHudToggleAutoGear = useCallback(() => {
    setAssists((prev) => {
      const next = { ...prev, autoGear: !prev.autoGear };
      engineRef.current?.setAssists(next);
      updateProfile((p) => ({ ...p, autoGear: next.autoGear }));
      return next;
    });
  }, [updateProfile]);

  const handleHudToggleMute = useCallback(() => {
    const next = { ...profileRef.current.audio, muted: !profileRef.current.audio.muted };
    handleChangeAudio(next);
  }, [handleChangeAudio]);

  const handleHudTogglePause = useCallback(() => {
    setPaused((v) => !v);
  }, []);

  const handleHudOpenWeather = useCallback(() => {
    setWeatherDrawerOpen((v) => !v);
  }, []);

  const handleHudOpenSettings = useCallback(() => {
    setPaused(false);
    setSettingsDrawerOpen(true);
  }, []);

  const handleHudOpenGarage = useCallback(() => {
    handleExitRace();
    setActiveTab('cars');
  }, [handleExitRace]);

  const handleHudRepairCar = useCallback(() => {
    handleRepairCar();
    setPaused(false);
  }, [handleRepairCar]);

  const handleHudRequestTiltPermission = useCallback(() => {
    void handleRequestTiltPermission();
  }, [handleRequestTiltPermission]);

  const weatherLabel = WEATHER_PRESETS[weather.preset]?.label || 'Custom Weather';
  const liveLobbyCount = publicRooms.length;
  const activeMapForUi = selectedMap.id === 'open-world' ? BUILTIN_TRACKS[0] : selectedMap;

  const mainMenuButtons: Array<{
    id: string;
    label: string;
    icon: typeof Play;
    accent?: boolean;
    onClick: () => void;
  }> = [
    { id: 'play', label: 'PLAY', icon: Play, accent: true, onClick: handlePrimaryRaceClick },
    { id: 'garage', label: 'GARAGE', icon: CarFront, onClick: () => setActiveTab('cars') },
    {
      id: 'collection',
      label: 'CAR COLLECTION',
      icon: LayoutGrid,
      onClick: () => setActiveTab('collection'),
    },
    { id: 'maps', label: 'MAP SELECTION', icon: MapPin, onClick: () => setActiveTab('tracks') },
    {
      id: 'track-import',
      label: 'APEX DRAWN TRACK IMPORT',
      icon: FileUp,
      onClick: () => setActiveTab('track-import'),
    },
    { id: 'modes', label: 'GAME MODES', icon: Compass, onClick: () => setActiveTab('modes') },
    { id: 'career', label: 'CAREER', icon: Award, onClick: () => setActiveTab('modes') },
  ];

  if (settings.allowMultiplayer) {
    mainMenuButtons.push({
      id: 'multiplayer',
      label: liveLobbyCount > 0 ? `MULTIPLAYER (${liveLobbyCount})` : 'MULTIPLAYER',
      icon: Users,
      onClick: () => setActiveTab('multiplayer'),
    });
  }

  mainMenuButtons.push(
    { id: 'daily', label: 'DAILY REWARDS', icon: Gift, onClick: () => setActiveTab('daily') },
    { id: 'settings', label: 'SETTINGS', icon: Settings, onClick: () => setActiveTab('settings') },
    { id: 'profile', label: 'PROFILE', icon: User, onClick: () => setActiveTab('profile') },
    {
      id: 'exit',
      label: 'EXIT',
      icon: LogOut,
      onClick: () => {
        setActiveTab('drive');
        setShowStartup(true);
      },
    }
  );

  return (
    <div className="relative h-dvh w-dvw overflow-hidden bg-zinc-950 select-none">
      {/* Persistent Full-Bleed 3D WebGL Canvas */}
      <div ref={canvasHostRef} className="absolute inset-0 h-full w-full" />

      {/* Mobile Portrait Rotate Prompt (non-blocking & dismissible; coarse-pointer only) */}
      {isPortraitMobile && !portraitPromptDismissed && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/92 p-5">
          <div className="w-full max-w-sm rounded-2xl border border-amber-500/35 bg-zinc-900/95 p-5 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
              <Smartphone className="h-6 w-6 rotate-90" />
            </div>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-300">
              LANDSCAPE MODE RECOMMENDED
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
              Rotate your phone sideways for the 16:9 widescreen cockpit, full track view, and smooth multi-touch racing pedals.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                onClick={() => void handleRequestLandscapeFullscreen()}
                className="w-full rounded-lg border border-amber-300/70 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 py-2.5 font-display text-xs font-bold tracking-wider text-zinc-950"
              >
                SWITCH TO LANDSCAPE
              </button>
              <button
                onClick={() => setPortraitPromptDismissed(true)}
                className="w-full rounded-lg border border-white/15 bg-zinc-950/80 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200"
              >
                Continue Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AAA 7-Stage Cinematic Race Launch Loading Screen */}
      <CinematicLoadingOverlay
        visible={showRaceLoader}
        snapshot={raceLoadSnap}
        modeLabel={raceLoadMeta.modeLabel}
        trackName={raceLoadMeta.trackName}
        carName={raceLoadMeta.carName}
        muted={profile.audio.muted}
        reducedMotion={prefersReducedMotion}
        onToggleMute={handleHudToggleMute}
        onRetry={handleRetryRaceLaunch}
        onCancel={handleCancelRaceLaunch}
      />

      {/* Lightweight Screen-Specific Loading Indicator */}
      {!showStartup && !showRaceLoader && !isRacing && (
        <ScreenLoadingBadge
          screen={
            infoModal === 'career100'
              ? 'career'
              : activeTab === 'cars' && garageInitialSection === 'dealership'
                ? 'dealership'
                : (activeTab as ScreenKind)
          }
          wsConnected={wsConnected}
          mpLatencyMs={mpLatencyMs}
          loadingCar={loadingCar}
          carLoadProgress={carLoadProgress}
        />
      )}

      {/* Cinematic Intro / Startup Screen */}
      {showStartup && (
        <StartupScreen
          progress={startupProgress}
          statusText={startupStatus}
          ready={startupReady}
          errorMessage={startupError}
          muted={profile.audio.muted}
          onToggleMute={handleHudToggleMute}
          onRetry={() => {
            loadingManager.startTask('catalog', 'Retrying catalog sync...');
            void refreshCatalog()
              .then(() => {
                loadingManager.completeTask('catalog', 'All systems ready — press Play Now');
              })
              .catch((err) => {
                loadingManager.failTask(
                  'catalog',
                  err instanceof Error ? err.message : 'Retry failed. Please try again.'
                );
              });
          }}
          skipIntroPreference={profile.skipIntro}
          onToggleSkipPreference={(val) => updateProfile((p) => ({ ...p, skipIntro: val }))}
          onPlayStartupAudio={() => engineRef.current?.playCinematicStartup()}
          onEnter={() => setShowStartup(false)}
        />
      )}

      {/* Global GLB car loading bar during gameplay */}
      {carLoadProgress !== null && isRacing && (
        <div className="pointer-events-none fixed left-1/2 top-4 z-40 w-64 -translate-x-1/2 rounded-lg border border-amber-500/35 bg-zinc-950/92 px-3 py-2">
          <div className="flex justify-between text-[11px] text-zinc-200">
            <span>Loading 3D Car</span>
            <span className="font-mono-tech text-amber-300">{Math.round(carLoadProgress)}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-gradient-to-r from-amber-600 to-yellow-300"
              style={{ width: `${Math.min(100, carLoadProgress)}%` }}
            />
          </div>
        </div>
      )}

      {/* DRAVYRON RACING Main Menu (Reference 2) */}
      {!showStartup && !isRacing && activeTab === 'drive' && (
        <>
          {(settings.maintenanceMode || catalogBanners.some((b) => b.placement === 'main_menu')) && (
            <div className="pointer-events-none fixed inset-x-0 top-2 z-30 flex justify-center px-3">
              <div className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg border border-amber-400/50 bg-zinc-950/90 px-3.5 py-1.5 text-[11px] text-amber-200 shadow-lg">
                <span className="truncate font-semibold">
                  {settings.maintenanceMode
                    ? settings.maintenanceMessage || 'Scheduled maintenance is active.'
                    : catalogBanners.find((b) => b.placement === 'main_menu')?.title}
                </span>
              </div>
            </div>
          )}
          <MainMenu
            profile={profile}
            carCount={allImportedCars.length}
            ownedCount={
              allImportedCars.filter((c) =>
                isCarOwned(
                  c,
                  profile.ownedCarIds,
                  profile.starterCarId || resolveStarterCar(allImportedCars, settings.defaultStarterCarId)?.id || null
                )
              ).length
            }
            liveRoomsCount={liveLobbyCount}
            hasDailyReward={profile.lastDailyClaimDay !== getIstDateKey()}
            unreadNotifications={NOTIFICATIONS_LIST.filter((n) => !profile.readNotificationIds.includes(n.id)).length}
            announcement={settings.announcement}
            onStartRace={handlePrimaryRaceClick}
            onOpenWorld={() => {
              setActiveCareerEvent(null);
              void startSession('free_drive', {
                openWorld: true,
                skipCountdown: true,
                aiCount: 0,
              });
            }}
            onOpenCareer={() => setInfoModal('career100')}
            onOpenMultiplayer={() => setActiveTab('multiplayer')}
            onOpenGarage={() => {
              setGarageInitialSection('garage');
              setActiveTab('cars');
            }}
            onOpenDealership={() => {
              setGarageInitialSection('dealership');
              setActiveTab('cars');
            }}
            onOpenTracks={() => setActiveTab('tracks')}
            onOpenSettings={() => setActiveTab('settings')}
            onOpenProfile={() => setActiveTab('profile')}
            onOpenDaily={() => setActiveTab('daily')}
            onOpenAdmin={() => {
              setAdminInitialSection('overview');
              setActiveTab('admin');
            }}
            onOpenModal={(m) => setInfoModal(m)}
            launchingPlay={launchingRace}
            onPlayNow={() =>
              void startSession('street_racing', {
                openWorld: false,
                track: activeMapForUi,
                aiCount: Math.max(3, assists.aiOpponents),
                laps: assists.laps,
              })
            }
          />
          <DravyronModals
            modal={infoModal}
            profile={profile}
            allCars={allImportedCars}
            newsItems={catalogNews}
            careerOverrides={catalogCareerOverrides}
            launchingPlay={launchingRace}
            onClose={() => setInfoModal(null)}
            onLaunchCareerEvent={handleLaunchCareerEvent}
            onClaimAchievement={handleClaimAchievement}
            onClaimDaily={() => setActiveTab('daily')}
            onMarkNotificationsRead={() =>
              updateProfile((p) => ({
                ...p,
                readNotificationIds: NOTIFICATIONS_LIST.map((n) => n.id),
              }))
            }
          />
        </>
      )}

      {/* Full-Bleed Luxury Indoor Showroom Garage (Reference 1) */}
      {!showStartup && !isRacing && activeTab === 'cars' && (
        <>
          <PlayerGaragePanel
            initialSection={garageInitialSection}
            cars={allImportedCars}
            ownedCarIds={profile.ownedCarIds}
            starterCarId={
              profile.starterCarId || resolveStarterCar(allImportedCars, settings.defaultStarterCarId)?.id || null
            }
            activeCar={activeCar}
            customization={profile.customization}
            upgrades={
              activeCar
                ? { ...DEFAULT_CAR_UPGRADES, ...(profile.perCarUpgrades?.[activeCar.id] || {}) }
                : profile.upgrades
            }
            upgradePolicy={catalogUpgradePolicy}
            credits={profile.credits}
            diamonds={profile.diamonds}
            playerName={profile.playerName}
            playerLevel={profile.level}
            xp={profile.xp}
            nextXp={xpForNextLevel(profile.level)}
            xpPct={Math.min(100, Math.round((profile.xp / Math.max(1, xpForNextLevel(profile.level))) * 100))}
            damagePct={telemetryRef.current.damage}
            availableNodes={availableNodes}
            wheelMapping={wheelMapping}
            purchaseHistory={profile.purchaseHistory}
            loadingCar={loadingCar}
            loadProgress={carLoadProgress}
            carError={carError}
            onSelectCar={(spec) => void handleSelectCar(spec)}
            onPurchaseCar={handlePurchaseCar}
            onRotateGarage={(deltaRad) => engineRef.current?.adjustShowcaseAngle(deltaRad)}
            onSetCameraPreset={(preset) => engineRef.current?.setShowcasePreset(preset)}
            onZoomGarage={(delta) => engineRef.current?.adjustShowcaseZoom(delta)}
            onChangeCustomization={handleChangeCustomization}
            onUpgradePart={handleUpgradePart}
            onBuyFullPackage={handleBuyFullPackage}
            onRepairCar={handleRepairCar}
            onApplyWheelMapping={handleApplyWheelMapping}
            onHome={() => setActiveTab('drive')}
            onOpenSettings={() => setActiveTab('settings')}
            onOpenLeaderboard={() => setInfoModal('leaderboard')}
            onOpenCurrency={() => setInfoModal('currency')}
          />
          <DravyronModals
            modal={infoModal}
            profile={profile}
            allCars={allImportedCars}
            newsItems={catalogNews}
            careerOverrides={catalogCareerOverrides}
            onClose={() => setInfoModal(null)}
            onLaunchCareerEvent={handleLaunchCareerEvent}
            onClaimAchievement={handleClaimAchievement}
            onClaimDaily={() => setActiveTab('daily')}
            onMarkNotificationsRead={() =>
              updateProfile((p) => ({
                ...p,
                readNotificationIds: NOTIFICATIONS_LIST.map((n) => n.id),
              }))
            }
          />
        </>
      )}

      {/* Sub-Panels (Modes, Tracks, PreRace, Collection, Daily, Profile, Weather, Multiplayer, Settings, Admin) */}
      {!showStartup && !isRacing && activeTab !== 'drive' && activeTab !== 'cars' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col">
          {/* Top Metallic Header */}
          <header className="landscape-compact-header pointer-events-auto flex items-center justify-between gap-3 border-b border-amber-500/25 bg-zinc-950/92 px-4 py-3 sm:px-6">
            <button
              type="button"
              onClick={() => setActiveTab('drive')}
              className="btn-feedback flex shrink-0 items-center gap-2 whitespace-nowrap"
            >
              <img
                src="/logo.png"
                alt="DRAVYRON RACING"
                className="h-7 w-7 shrink-0 rounded-lg object-cover ring-1 ring-amber-400/60 shadow"
              />
              <span className="font-display bg-gradient-to-r from-white via-zinc-200 to-red-500 bg-clip-text text-base font-black italic tracking-[0.08em] text-transparent sm:text-xl">
                DRAVYRON RACING
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="btn-feedback hidden items-center gap-2 rounded-lg border border-white/10 bg-zinc-900/75 px-3 py-1.5 text-xs text-zinc-200 hover:border-amber-500/40 sm:flex"
              >
                <span className="font-semibold text-white">{profile.playerName}</span>
                <span className="font-mono-tech text-amber-400">LVL {profile.level}</span>
              </button>
              <span className="font-mono-tech text-xs font-semibold text-amber-300">
                {profile.credits.toLocaleString()} CR
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('drive')}
                className="btn-feedback rounded-lg border border-amber-500/35 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-zinc-800"
              >
                Menu
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminInitialSection('overview');
                  setActiveTab('admin');
                }}
                title="Admin Panel"
                aria-label="Admin Panel"
                className={`btn-feedback inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  activeTab === 'admin'
                    ? 'border-amber-400 bg-zinc-900 text-amber-300'
                    : 'border-white/10 bg-zinc-900/70 text-zinc-400 hover:border-amber-500/35 hover:text-amber-300'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          {/* Active Sub-Panel Content */}
          <main className="landscape-compact-main relative flex min-h-0 flex-1 flex-col justify-between p-4 sm:p-6">

            {activeTab === 'prerace' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <PreRacePanel
                  car={activeCar}
                  cars={allImportedCars}
                  map={activeMapForUi}
                  maps={allAvailableMaps}
                  mode={activeMode}
                  weather={weather}
                  assists={assists}
                  aiDifficulty={profile.graphics.aiDifficulty}
                  onSelectCar={(spec) => void handleSelectCar(spec)}
                  onSelectMap={(track) => {
                    setInOpenWorld(false);
                    setSelectedMap(track);
                    updateProfile((p) => ({ ...p, selectedMapId: track.id }));
                    engineRef.current?.loadTrack(track);
                  }}
                  onChangeMode={setActiveMode}
                  onChangeWeather={handleChangeWeather}
                  onChangeAssists={handleChangeAssists}
                  onChangeAiDifficulty={(d) =>
                    handleChangeGraphics({ ...profile.graphics, aiDifficulty: d })
                  }
                  onStartRace={() => handleLaunchMode(activeMode)}
                  launchingPlay={launchingRace}
                />
              </div>
            )}

            {activeTab === 'modes' && (
              <div className="pointer-events-auto h-full max-h-[calc(100dvh-4.75rem)] w-full">
                <ModesPanel
                  activeMode={activeMode}
                  credits={profile.credits}
                  bestDriftScore={profile.bestDriftScore}
                  completedCareerIds={profile.completedCareerIds}
                  launchingPlay={launchingRace}
                  onLaunchMode={handleLaunchMode}
                  onLaunchCareerEvent={handleLaunchCareerEvent}
                />
              </div>
            )}

            {activeTab === 'tracks' && (
              <div className="pointer-events-auto h-full max-h-[calc(100dvh-4.75rem)] w-full">
                <PlayerCircuitsPanel
                  customMaps={publishedMaps}
                  playerCustomTracks={playerCustomTracks}
                  builtinTracks={enabledBuiltinTracks}
                  selectedTrackId={selectedMap.id}
                  bestLapTimes={profile.bestLapTimesByTrack || {}}
                  launchingPlay={launchingRace}
                  onSelectTrack={handleSelectTrack}
                  onPlayTrack={(track) => {
                    setInOpenWorld(false);
                    setActiveCareerEvent(null);
                    setSelectedMap(track);
                    updateProfile((p) => ({ ...p, selectedMapId: track.id }));
                    void startSession('street_racing', {
                      openWorld: false,
                      track,
                      aiCount: Math.max(1, assists.aiOpponents),
                      laps: assists.laps,
                    });
                  }}
                  onOpenImport={() => setActiveTab('track-import')}
                  onRenameCustomTrack={handleRenameCustomTrack}
                  onDeleteCustomTrack={handleDeleteCustomTrack}
                />
              </div>
            )}

            {activeTab === 'track-import' && (
              <div className="pointer-events-auto h-full max-h-[calc(100dvh-4.75rem)] w-full">
                <ApexTrackImportPanel
                  savedTracks={playerCustomTracks}
                  onSaveTrack={handleSaveCustomTrack}
                  onRenameTrack={handleRenameCustomTrack}
                  onDeleteTrack={handleDeleteCustomTrack}
                  onPlayTrack={(track) => {
                    setInOpenWorld(false);
                    setActiveCareerEvent(null);
                    setSelectedMap(track);
                    updateProfile((p) => ({ ...p, selectedMapId: track.id }));
                    void startSession('street_racing', {
                      openWorld: false,
                      track,
                      aiCount: Math.max(1, assists.aiOpponents),
                      laps: assists.laps,
                    });
                  }}
                  onClose={() => setActiveTab('tracks')}
                />
              </div>
            )}

            {activeTab === 'collection' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <CarCollectionPanel
                  cars={allImportedCars}
                  activeCarId={activeCar?.id ?? null}
                  onSelectCar={(spec) => void handleSelectCar(spec)}
                  onOpenGarage={() => setActiveTab('cars')}
                />
              </div>
            )}

            {/* Garage rendered full-bleed above */}

            {activeTab === 'daily' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <DailyRewardsPanel
                  lastClaimDay={profile.lastDailyClaimDay}
                  streak={profile.dailyStreak}
                  credits={profile.credits}
                  history={dailyHistory}
                  claiming={dailyClaiming}
                  errorMsg={dailyError}
                  onClaim={() => void handleClaimDailyReward()}
                />
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <ProfilePanel
                  profile={profile}
                  ownedCarCount={allImportedCars.length}
                  onRename={handleChangeName}
                  onSwitchOrRestoreProfile={(nextProfile) => {
                    profileDirtyRef.current = true;
                    profileRef.current = nextProfile;
                    setProfile(nextProfile);
                    savePlayerProfile(nextProfile);
                    engineRef.current?.setPlayerName(nextProfile.playerName);
                    engineRef.current?.setGraphicsSettings(nextProfile.graphics);
                    engineRef.current?.setAudioSettings(nextProfile.audio);
                    engineRef.current?.setCarCustomization(nextProfile.customization);
                    engineRef.current?.setCarUpgrades(nextProfile.upgrades);
                    void syncMergedCarCatalog(
                      publishedCarsRef.current,
                      nextProfile.selectedCarId,
                      settings.defaultStarterCarId
                    );
                  }}
                />
              </div>
            )}

            {activeTab === 'weather' && settings.allowWeatherChange && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <WeatherPanel
                  weather={weather}
                  assists={assists}
                  onChangeWeather={handleChangeWeather}
                  onChangeAssists={handleChangeAssists}
                  isLockedByHost={isRoomGuest}
                />
              </div>
            )}

            {activeTab === 'multiplayer' && settings.allowMultiplayer && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <MultiplayerPanel
                  connected={wsConnected}
                  latencyMs={mpLatencyMs}
                  playerId={playerId}
                  playerName={profile.playerName}
                  carColor={carColor}
                  room={room}
                  publicRooms={publicRooms}
                  roomError={roomError}
                  selectedTrack={activeMapForUi}
                  onChangeName={handleChangeName}
                  onChangeColor={handleChangeColor}
                  onQuickPlay={(mode: MultiplayerMode) => {
                    mpRef.current?.quickPlay({
                      name: profile.playerName,
                      color: carColor,
                      playerKey: profile.playerKey,
                      mode,
                      trackId: activeMapForUi.id,
                      trackName: activeMapForUi.name,
                      customTrack: activeMapForUi.source === 'imported' ? activeMapForUi : null,
                      weather,
                      laps: assists.laps,
                    });
                  }}
                  onCreateRoom={(mode: MultiplayerMode, isPrivate: boolean) => {
                    mpRef.current?.createRoom({
                      name: profile.playerName,
                      color: carColor,
                      playerKey: profile.playerKey,
                      mode,
                      isPrivate,
                      trackId: activeMapForUi.id,
                      trackName: activeMapForUi.name,
                      customTrack: activeMapForUi.source === 'imported' ? activeMapForUi : null,
                      weather,
                      laps: assists.laps,
                    });
                  }}
                  onJoinRoom={(code) =>
                    mpRef.current?.joinRoom(code, profile.playerName, carColor, profile.playerKey)
                  }
                  onRefreshRooms={() => mpRef.current?.requestRooms()}
                  onLeaveRoom={() => mpRef.current?.leaveRoom()}
                  onStartRace={() => mpRef.current?.startRace()}
                />
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <SettingsPanel
                  graphics={profile.graphics}
                  audio={profile.audio}
                  autoGear={assists.autoGear}
                  absEnabled={assists.abs}
                  tcsEnabled={assists.tcs}
                  headlightMode={headlightOverride}
                  onChangeGraphics={handleChangeGraphics}
                  onChangeAudio={handleChangeAudio}
                  onChangeAutoGear={(auto) =>
                    handleChangeAssists({ ...assists, autoGear: auto })
                  }
                  onChangeAbs={(abs) => handleChangeAssists({ ...assists, abs })}
                  onChangeTcs={(tcs) => handleChangeAssists({ ...assists, tcs })}
                  onChangeHeadlightMode={(mode) => {
                    setHeadlightOverride(mode);
                    engineRef.current?.setHeadlightOverride(mode);
                  }}
                />
              </div>
            )}

            {activeTab === 'admin' && (
              <div className="pointer-events-auto my-auto h-full max-h-[calc(100dvh-4.75rem)] w-full">
                <AdminPanel
                  adminToken={adminToken}
                  onTokenChange={setAdminToken}
                  onCatalogUpdated={refreshCatalog}
                  builtinTrackCount={BUILTIN_TRACKS.length}
                  initialSection={adminInitialSection}
                />
              </div>
            )}
          </main>
        </div>
      )}

      {/* Active On-Track / Open World Driving HUD */}
      {isRacing && (
        <>
          <LiveRacingHud
            subscribeHud={subscribeHud}
            getTelemetry={getTelemetry}
            getLeaderboard={getLeaderboard}
            getMiniMapDots={getMiniMapDots}
            track={selectedMap}
            weather={weather}
            cameraMode={cameraMode}
            headlightOverride={headlightOverride}
            muted={profile.audio.muted}
            paused={paused}
            autoGear={assists.autoGear}
            showMobileControls={profile.graphics.showMobileControls}
            steeringMode={profile.graphics.steeringMode}
            tiltNeedsPermission={tiltNeedsPermission}
            speedUnit={profile.graphics.speedUnit}
            buttonSize={profile.graphics.buttonSize}
            buttonPosition={profile.graphics.buttonPosition}
            buttonOpacity={profile.graphics.buttonOpacity ?? 0.92}
            countdown={countdown}
            goBanner={goBanner}
            allowWeatherChange={settings.allowWeatherChange}
            inOpenWorld={inOpenWorld}
            eventBanner={eventBanner}
            multiplayerPingMs={room ? mpLatencyMs : null}
            onCycleCamera={handleCycleCamera}
            onCycleHeadlights={handleCycleHeadlights}
            onToggleAutoGear={handleHudToggleAutoGear}
            onToggleMute={handleHudToggleMute}
            onTogglePause={handleHudTogglePause}
            onOpenWeather={handleHudOpenWeather}
            onOpenSettings={handleHudOpenSettings}
            onOpenGarage={handleHudOpenGarage}
            onRepairCar={handleHudRepairCar}
            onRestart={handleRestartRace}
            onExit={handleExitRace}
            onRequestTiltPermission={handleHudRequestTiltPermission}
            onTouchControl={handleTouchControl}
          />

          {raceResult && (
            <RaceResultsModal
              result={raceResult}
              speedUnit={profile.graphics.speedUnit}
              careerCompletedCount={profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length}
              playerKey={profile.playerName}
              onRewardEarned={({ rewardType, rewardAmount }) => {
                updateProfile((prev) => ({
                  ...prev,
                  credits: rewardType === 'coins' ? prev.credits + rewardAmount : prev.credits,
                  diamonds: rewardType === 'diamonds' ? prev.diamonds + rewardAmount : prev.diamonds,
                  walletTransactions: appendWalletTx(prev.walletTransactions, {
                    id: `ad-reward-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    source: 'rewarded_ad',
                    label: 'Rewarded Video Bonus',
                    amount: rewardAmount,
                    currency: rewardType,
                    timestamp: Date.now(),
                  }),
                }));
              }}
              onContinue={() => {
                const isCareer = Boolean(raceResult.careerLevel);
                handleExitRace();
                void adManager.tryShowPostRaceInterstitial({
                  isCareer,
                  isActivelyRacing: false,
                  isCountdownActive: false,
                });
              }}
              onNextLevel={
                raceResult.careerLevel && raceResult.careerLevel < 100
                  ? () => {
                      const nextEv = CAREER_CHAMPIONSHIP_100[raceResult.careerLevel!];
                      if (nextEv) {
                        setRaceResult(null);
                        void adManager
                          .tryShowPostRaceInterstitial({
                            isCareer: true,
                            isActivelyRacing: false,
                            isCountdownActive: false,
                          })
                          .finally(() => {
                            handleLaunchCareerEvent(nextEv);
                          });
                      }
                    }
                  : undefined
              }
              onRetry={handleRestartRace}
              onOpenGarage={() => {
                handleExitRace();
                setActiveTab('cars');
              }}
            />
          )}

          {weatherDrawerOpen && settings.allowWeatherChange && (
            <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/50 p-3 sm:p-4">
              <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-4xl">
                <button
                  type="button"
                  onClick={() => setWeatherDrawerOpen(false)}
                  aria-label="Close weather panel"
                  className="btn-feedback absolute right-4 top-4 z-10 rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
                <WeatherPanel
                  weather={weather}
                  assists={assists}
                  onChangeWeather={handleChangeWeather}
                  onChangeAssists={handleChangeAssists}
                  isLockedByHost={isRoomGuest}
                />
              </div>
            </div>
          )}

          {settingsDrawerOpen && (
            <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-3 sm:p-4">
              <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-5xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSettingsDrawerOpen(false)}
                  aria-label="Close settings"
                  className="btn-feedback absolute right-4 top-4 z-10 rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
                <SettingsPanel
                  graphics={profile.graphics}
                  audio={profile.audio}
                  autoGear={assists.autoGear}
                  absEnabled={assists.abs}
                  tcsEnabled={assists.tcs}
                  headlightMode={headlightOverride}
                  onChangeGraphics={handleChangeGraphics}
                  onChangeAudio={handleChangeAudio}
                  onChangeAutoGear={(auto) =>
                    handleChangeAssists({ ...assists, autoGear: auto })
                  }
                  onChangeAbs={(abs) => handleChangeAssists({ ...assists, abs })}
                  onChangeTcs={(tcs) => handleChangeAssists({ ...assists, tcs })}
                  onChangeHeadlightMode={(mode) => {
                    setHeadlightOverride(mode);
                    engineRef.current?.setHeadlightOverride(mode);
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

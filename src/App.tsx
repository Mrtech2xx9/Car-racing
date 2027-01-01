import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  fetchPublicCatalog,
  serverCarToSpec,
  serverMapToTrack,
} from './game/catalogClient';
import { MultiplayerClient } from './game/multiplayerClient';
import {
  addXp,
  loadPlayerProfile,
  PlayerProfile,
  savePlayerProfile,
  xpForNextLevel,
} from './game/playerProfile';
import { RacingSceneEngine } from './game/sceneEngine';
import { loadImportedTracks, saveImportedTracks } from './game/trackImporter';
import { BUILTIN_TRACKS, getTrackById } from './game/tracks';
import {
  ActiveTab,
  AudioSettings,
  BIOME_META,
  CameraMode,
  CarControls,
  CarCustomization,
  CarModelSpec,
  CarTelemetry,
  CarUpgrades,
  CareerEvent,
  DEFAULT_GAME_SETTINGS,
  FULL_PERFORMANCE_PACKAGE_COST,
  GAME_MODES,
  GameMode,
  GameSettings,
  GraphicsSettings,
  MultiplayerRoomState,
  PhysicsAssists,
  PublicRoomSummary,
  RaceResultSummary,
  RemoteRacerState,
  TrackDefinition,
  WEATHER_PRESETS,
  WeatherSettings,
  WheelMapping,
} from './game/types';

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

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingSceneEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const remoteMapRef = useRef<Map<string, RemoteRacerState>>(new Map());

  // Persistent local player profile (stats, credits, upgrades, customization, graphics, audio, wheel mappings)
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const updateProfile = useCallback((fn: (prev: PlayerProfile) => PlayerProfile) => {
    setProfile((prev) => {
      const next = fn(prev);
      savePlayerProfile(next);
      return next;
    });
  }, []);

  // Startup loading screen state (respects saved skipIntro preference)
  const [showStartup, setShowStartup] = useState(() => !profile.skipIntro);
  const [startupProgress, setStartupProgress] = useState(8);
  const [startupStatus, setStartupStatus] = useState('Initializing 3D engine...');
  const [startupReady, setStartupReady] = useState(false);
  const [infoModal, setInfoModal] = useState<InfoModalKind>(null);
  const [garageInitialSection, setGarageInitialSection] = useState<GarageSection>('garage');

  // Public server catalog & settings (read-only for players; Admin-only edits)
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_GAME_SETTINGS);
  const [publishedMaps, setPublishedMaps] = useState<TrackDefinition[]>([]);
  const [publishedCars, setPublishedCars] = useState<CarModelSpec[]>([]);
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

  const [activeTab, setActiveTab] = useState<ActiveTab>('drive');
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
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<MultiplayerRoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<CarTelemetry>(INITIAL_TELEMETRY);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [miniMapDots, setMiniMapDots] = useState<
    Array<{ id: string; color: string; x: number; z: number; isLocal: boolean }>
  >([]);
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [portraitPromptDismissed, setPortraitPromptDismissed] = useState(false);
  const [tiltNeedsPermission, setTiltNeedsPermission] = useState(false);

  const countdownTimerRef = useRef<number | null>(null);
  const goBannerTimerRef = useRef<number | null>(null);
  const activeCarRef = useRef<CarModelSpec | null>(activeCar);
  activeCarRef.current = activeCar;
  const selectedMapRef = useRef<TrackDefinition>(selectedMap);
  selectedMapRef.current = selectedMap;
  const publishedMapsRef = useRef<TrackDefinition[]>(publishedMaps);
  publishedMapsRef.current = publishedMaps;
  const publishedCarsRef = useRef<CarModelSpec[]>(publishedCars);
  publishedCarsRef.current = publishedCars;
  const initialSettingsAppliedRef = useRef(false);
  const activeCareerEventRef = useRef<CareerEvent | null>(activeCareerEvent);
  activeCareerEventRef.current = activeCareerEvent;
  const profileRef = useRef<PlayerProfile>(profile);
  profileRef.current = profile;
  const activeModeRef = useRef<GameMode>(activeMode);
  activeModeRef.current = activeMode;
  const telemetryRef = useRef<CarTelemetry>(telemetry);
  telemetryRef.current = telemetry;
  const isRacingRef = useRef<boolean>(isRacing);
  isRacingRef.current = isRacing;
  const mapSyncMsRef = useRef<number>(0);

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
    async (mergedCars: CarModelSpec[], preferredId?: string | null) => {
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

      const currentCar = activeCarRef.current;
      const targetId = preferredId || currentCar?.id || profileRef.current.selectedCarId;
      const matchingCar = targetId ? mergedCars.find((c) => c.id === targetId) : undefined;
      const nextCar = matchingCar || mergedCars[0];

      // Avoid reloading the exact same car instance unnecessarily
      if (currentCar && currentCar.id === nextCar.id && currentCar.url === nextCar.url) {
        setActiveCar(nextCar);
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
          setActiveCar(specToLoad);
          updateProfile((p) => ({ ...p, selectedCarId: specToLoad.id }));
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
    [updateProfile]
  );

  const refreshCatalog = useCallback(async () => {
    const data = await fetchPublicCatalog();
    const nextSettings = data.settings;
    const nextMaps = data.maps.map(serverMapToTrack);
    const nextServerCars = data.cars.map(serverCarToSpec);

    setSettings(nextSettings);
    setPublishedMaps(nextMaps);
    setPublishedCars(nextServerCars);
    publishedCarsRef.current = nextServerCars;

    if (nextSettings.title) {
      document.title = nextSettings.title;
    }

    const engine = engineRef.current;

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
    engine?.setPublishedProps(data.props || []);

    await syncMergedCarCatalog(nextServerCars);
  }, [syncMergedCarCatalog]);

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
    }) => {
      const stats = engineRef.current?.getSessionStats() || {
        maxSpeedKmh: Math.round(telemetryRef.current.speedKmh),
        distanceM: 0,
        driftScore: telemetryRef.current.driftScore,
      };
      const finalDrift = params.driftScoreOverride ?? stats.driftScore;
      const modeTitle = GAME_MODES.find((m) => m.id === params.mode)?.title || 'Race';
      const mapName = selectedMapRef.current.name;

      updateProfile((prev) => {
        const nextXp = addXp(prev, params.xpEarned);
        const completed = new Set(prev.completedCareerIds);
        if (params.careerEventId) completed.add(params.careerEventId);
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
        const careerEv = activeCareerEventRef.current;
        const diamondBonus =
          careerEv && careerEv.rewardDiamonds && !prev.completedCareerIds.includes(careerEv.id) && params.won
            ? careerEv.rewardDiamonds
            : 0;
        const isMp = Boolean(roomRef.current);

        return {
          ...prev,
          xp: nextXp.xp,
          level: nextXp.level,
          credits: prev.credits + params.rewardCredits,
          diamonds: prev.diamonds + diamondBonus,
          totalRaces: prev.totalRaces + 1,
          wins: prev.wins + (params.won ? 1 : 0),
          losses: prev.losses + (params.won ? 0 : 1),
          bestPosition: nextBestPos,
          multiplayerRaces: prev.multiplayerRaces + (isMp ? 1 : 0),
          multiplayerWins: prev.multiplayerWins + (isMp && params.won ? 1 : 0),
          distanceDrivenKm: prev.distanceDrivenKm + stats.distanceM / 1000,
          bestRaceTimeMs: nextBestTime,
          bestLapTimesByTrack: nextBestLapTimes,
          bestDriftScore: Math.max(prev.bestDriftScore, finalDrift),
          completedCareerIds: Array.from(completed),
        };
      });

      setRaceResult({
        modeTitle,
        mapName,
        position: params.position,
        totalRacers: params.totalRacers,
        completionTimeMs: params.completionTimeMs,
        bestLapMs: params.bestLapMs,
        distanceM: stats.distanceM,
        maxSpeedKmh: stats.maxSpeedKmh,
        driftScore: finalDrift,
        rewardCredits: params.rewardCredits,
        xpEarned: params.xpEarned,
        won: params.won,
      });
    },
    [updateProfile]
  );

  // Mount Three.js scene engine and run real startup loading sequence
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new RacingSceneEngine(host, selectedMap, weather, assists, {
      onTelemetry: (t, lb) => {
        if (!isRacingRef.current) return;
        setTelemetry(t);
        const now = performance.now();
        if (now - mapSyncMsRef.current >= 220) {
          mapSyncMsRef.current = now;
          setLeaderboard(lb);
          if (engineRef.current) {
            setMiniMapDots(engineRef.current.getCarNormalizedPositions());
          }
        }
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
        const alreadyDone = ev ? profileRef.current.completedCareerIds.includes(ev.id) : false;
        const reward = ev
          ? alreadyDone
            ? Math.round(ev.rewardCredits * 0.35)
            : ev.rewardCredits
          : mode === 'parking_challenge'
            ? 750
            : mode === 'highway_racing'
              ? 1000
              : 1400;
        const xpEarned = 380 + Math.min(200, Math.floor(score / 20));
        recordRaceResult({
          mode,
          won: true,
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
        const ev = activeCareerEventRef.current;
        const tel = telemetryRef.current;
        const won = tel.position === 1;
        const baseReward = ev
          ? profileRef.current.completedCareerIds.includes(ev.id)
            ? Math.round(ev.rewardCredits * 0.35)
            : ev.rewardCredits
          : won
            ? 1500
            : tel.position === 2
              ? 1000
              : 650;
        const xpEarned = won ? 450 : 240;
        recordRaceResult({
          mode: activeModeRef.current,
          won,
          completionTimeMs: finishTimeMs,
          bestLapMs,
          position: tel.position,
          totalRacers: tel.totalRacers,
          rewardCredits: baseReward,
          xpEarned,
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

    // Run real sequential startup loader
    let cancelled = false;
    (async () => {
      setStartupProgress(52);
      setStartupStatus('Syncing admin-published GLB cars, tracks & multiplayer catalog...');
      try {
        await refreshCatalog();
      } catch {
        await syncMergedCarCatalog([]);
      }
      if (cancelled) return;

      setStartupProgress(100);
      setStartupStatus(
        publishedCarsRef.current.length > 0
          ? 'All systems ready — press Enter Main Menu'
          : 'Ready — Admin can upload GLB cars in the Admin Panel'
      );
      setStartupReady(true);
    })();

    return () => {
      cancelled = true;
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

  // Genuinely pause / resume physics, traffic, timers, and audio
  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  // Mount WebSocket multiplayer client once
  useEffect(() => {
    const client = new MultiplayerClient({
      onWelcome: (id) => setPlayerId(id),
      onConnectionChange: (conn) => setWsConnected(conn),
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
  }, [triggerGoBanner]);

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
      } else if (e.code === 'Escape' && weatherDrawerOpen) {
        setWeatherDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isRacing, weatherDrawerOpen, settingsDrawerOpen]);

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
      setWeather(nextWeather);
      engineRef.current?.setWeather(nextWeather);
      if (room && isHost) {
        mpRef.current?.updateRoomConfig({ weather: nextWeather });
      }
    },
    [room, isHost, settings.allowWeatherChange]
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
      const price = Math.max(0, spec.price ?? 0);
      const cur = profileRef.current;
      if (cur.ownedCarIds.includes(spec.id) || spec.isStarter) return true;
      if (cur.credits < price) return false;
      let succeeded = false;
      updateProfile((p) => {
        if (p.ownedCarIds.includes(spec.id) || p.credits < price) return p;
        succeeded = true;
        return {
          ...p,
          credits: p.credits - price,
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
      });
      return succeeded || profileRef.current.ownedCarIds.includes(spec.id);
    },
    [updateProfile]
  );

  const handleUpgradePart = useCallback(
    (part: keyof CarUpgrades, cost: number): boolean => {
      const cur = profileRef.current;
      if (cur.credits < cost || (cur.upgrades[part] ?? 1) >= 5) return false;
      updateProfile((p) => {
        const curLv = p.upgrades[part] ?? 1;
        if (p.credits < cost || curLv >= 5) return p;
        const upgrades = { ...p.upgrades, [part]: curLv + 1 };
        engineRef.current?.setCarUpgrades(upgrades);
        const carId = activeCarRef.current?.id;
        return {
          ...p,
          credits: p.credits - cost,
          upgrades,
          perCarUpgrades: carId ? { ...p.perCarUpgrades, [carId]: upgrades } : p.perCarUpgrades,
          purchaseHistory: [
            {
              id: `upg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'upgrade' as const,
              label: `${part.toUpperCase()} Lv ${curLv + 1}`,
              cost,
              currency: 'coins' as const,
              carId,
              timestamp: Date.now(),
            },
            ...p.purchaseHistory,
          ].slice(0, 120),
        };
      });
      return true;
    },
    [updateProfile]
  );

  const handleBuyFullPackage = useCallback((): boolean => {
    if (profileRef.current.credits < FULL_PERFORMANCE_PACKAGE_COST) return false;
    updateProfile((p) => {
      if (p.credits < FULL_PERFORMANCE_PACKAGE_COST) return p;
      const bump = (v: number | undefined) => Math.min(5, (v ?? 1) + 1);
      const upgrades: CarUpgrades = {
        engine: bump(p.upgrades.engine),
        turbo: bump(p.upgrades.turbo),
        brakes: bump(p.upgrades.brakes),
        tires: bump(p.upgrades.tires),
        suspension: bump(p.upgrades.suspension),
        gearbox: bump(p.upgrades.gearbox),
        ecu: bump(p.upgrades.ecu),
      };
      engineRef.current?.setCarUpgrades(upgrades);
      const carId = activeCarRef.current?.id;
      return {
        ...p,
        credits: p.credits - FULL_PERFORMANCE_PACKAGE_COST,
        upgrades,
        perCarUpgrades: carId ? { ...p.perCarUpgrades, [carId]: upgrades } : p.perCarUpgrades,
        purchaseHistory: [
          {
            id: `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'package' as const,
            label: 'Full Performance Package (+1 All)',
            cost: FULL_PERFORMANCE_PACKAGE_COST,
            currency: 'coins' as const,
            carId,
            timestamp: Date.now(),
          },
          ...p.purchaseHistory,
        ].slice(0, 120),
      };
    });
    return true;
  }, [updateProfile]);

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

  const handleSelectCar = useCallback(
    async (spec: CarModelSpec) => {
      const engine = engineRef.current;
      if (!engine) return;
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
        setActiveCar(specToLoad);
        updateProfile((p) => ({ ...p, selectedCarId: specToLoad.id }));
        if (room) mpRef.current?.updateProfile(profileRef.current.playerName, nextColor);
      } catch (err) {
        setCarError(err instanceof Error ? err.message : 'Unable to load car model.');
      } finally {
        setLoadingCar(false);
      }
    },
    [carColor, room, updateProfile]
  );

  const startSession = useCallback(
    (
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
      const curCar = activeCarRef.current;
      const isCurOwned = profileRef.current.ownedCarIds.includes(curCar.id) || Boolean(curCar.isStarter);
      if (!isCurOwned) {
        const ownedFallback =
          publishedCarsRef.current.find(
            (c) => profileRef.current.ownedCarIds.includes(c.id) || c.isStarter
          ) || publishedCarsRef.current[0];
        if (ownedFallback) {
          void handleSelectCar(ownedFallback);
        }
      }

      if (countdownTimerRef.current) window.clearInterval(countdownTimerRef.current);
      setRaceResult(null);
      setActiveMode(mode);
      setInOpenWorld(false);
      setPaused(false);
      setActiveTab('drive');
      setWeatherDrawerOpen(false);
      setSettingsDrawerOpen(false);

      const trackToPlay =
        options?.track ||
        (selectedMap.id === 'open-world' ? BUILTIN_TRACKS[0] : selectedMap) ||
        BUILTIN_TRACKS[0];
      setSelectedMap(trackToPlay);
      engine.loadTrack(trackToPlay);
      engine.setGameMode(mode, options?.targetValue || 0);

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
      engine.setPlayerName(profileRef.current.playerName);
      engine.setCarColor(carColor);
      engine.setGraphicsSettings(profileRef.current.graphics);
      engine.setAudioSettings(profileRef.current.audio);
      engine.setCarUpgrades(profileRef.current.upgrades);
      engine.setHeadlightOverride(headlightOverride);

      tryLockLandscape();
      setIsRacing(true);

      if (options?.skipCountdown || mode === 'free_drive') {
        setCountdown(null);
        engine.setRaceMode({
          racing: true,
          lockedOnGrid: false,
          isMultiplayer: false,
          gridSlot: 0,
        });
        return;
      }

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
    },
    [selectedMap, assists, carColor, headlightOverride, triggerGoBanner]
  );

  const handleLaunchMode = (mode: GameMode) => {
    setActiveCareerEvent(null);
    if (mode === 'highway_racing') {
      const highwayTrack =
        selectedMap.category === 'highway_racing'
          ? selectedMap
          : enabledBuiltinTracks.find((t) => t.category === 'highway_racing') || BUILTIN_TRACKS[0];
      startSession('street_racing', {
        openWorld: false,
        track: highwayTrack,
        aiCount: Math.max(1, assists.aiOpponents),
        laps: assists.laps,
      });
    } else if (mode === 'drift_challenge') {
      startSession('drift_challenge', {
        openWorld: false,
        targetValue: 3000,
        aiCount: 0,
        laps: assists.laps,
      });
    } else if (mode === 'time_trial') {
      startSession('time_trial', { openWorld: false, aiCount: 0, laps: assists.laps });
    } else {
      startSession('street_racing', {
        openWorld: false,
        aiCount: Math.max(1, assists.aiOpponents),
        laps: assists.laps,
      });
    }
  };

  const handleLaunchCareerEvent = (ev: CareerEvent) => {
    setActiveCareerEvent(ev);
    const track = getTrackById(ev.trackId, [...playerCustomTracks, ...publishedMaps]);
    startSession(ev.mode, {
      openWorld: false,
      targetValue: ev.targetValue,
      aiCount: ev.aiCount,
      laps: ev.laps,
      track,
    });
  };

  const handleClaimDailyReward = useCallback(
    (amount: number) => {
      const today = new Date().toISOString().slice(0, 10);
      updateProfile((p) => {
        if (p.lastDailyClaimDay === today) return p;
        return {
          ...p,
          credits: p.credits + amount,
          lastDailyClaimDay: today,
          dailyStreak: p.dailyStreak + 1,
        };
      });
    },
    [updateProfile]
  );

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

      {/* Cinematic Intro / Startup Screen */}
      {showStartup && (
        <StartupScreen
          progress={startupProgress}
          statusText={startupStatus}
          ready={startupReady}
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
          <MainMenu
            profile={profile}
            carCount={allImportedCars.length}
            ownedCount={allImportedCars.filter((c) => profile.ownedCarIds.includes(c.id) || c.isStarter).length}
            liveRoomsCount={liveLobbyCount}
            hasDailyReward={profile.lastDailyClaimDay !== new Date().toISOString().slice(0, 10)}
            unreadNotifications={NOTIFICATIONS_LIST.filter((n) => !profile.readNotificationIds.includes(n.id)).length}
            announcement={settings.announcement}
            onStartRace={handlePrimaryRaceClick}
            onOpenWorld={() =>
              startSession('free_drive', {
                openWorld: false,
                skipCountdown: true,
                aiCount: 0,
                track: activeMapForUi,
              })
            }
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
            onPlayNow={() =>
              startSession('street_racing', {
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
            onClose={() => setInfoModal(null)}
            onLaunchCareerEvent={handleLaunchCareerEvent}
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
            activeCar={activeCar}
            customization={profile.customization}
            upgrades={profile.upgrades}
            credits={profile.credits}
            diamonds={profile.diamonds}
            playerName={profile.playerName}
            playerLevel={profile.level}
            xpPct={Math.min(100, Math.round((profile.xp / Math.max(1, xpForNextLevel(profile.level))) * 100))}
            damagePct={telemetry.damage}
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
          />
          <DravyronModals
            modal={infoModal}
            profile={profile}
            onClose={() => setInfoModal(null)}
            onLaunchCareerEvent={handleLaunchCareerEvent}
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
              onClick={() => setActiveTab('drive')}
              className="font-display shrink-0 whitespace-nowrap bg-gradient-to-r from-white via-zinc-200 to-red-500 bg-clip-text text-base font-black italic tracking-[0.08em] text-transparent sm:text-xl"
            >
              DRAVYRON RACING
            </button>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <button
                onClick={() => setActiveTab('profile')}
                className="hidden items-center gap-2 rounded-lg border border-white/10 bg-zinc-900/75 px-3 py-1.5 text-xs text-zinc-200 hover:border-amber-500/40 sm:flex"
              >
                <span className="font-semibold text-white">{profile.playerName}</span>
                <span className="font-mono-tech text-amber-400">LVL {profile.level}</span>
              </button>
              <span className="font-mono-tech text-xs font-semibold text-amber-300">
                {profile.credits.toLocaleString()} CR
              </span>
              <button
                onClick={() => setActiveTab('drive')}
                className="rounded-lg border border-amber-500/35 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-zinc-800"
              >
                Menu
              </button>
              <button
                onClick={() => {
                  setAdminInitialSection('overview');
                  setActiveTab('admin');
                }}
                title="Admin Panel"
                aria-label="Admin Panel"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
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
                  onSelectTrack={handleSelectTrack}
                  onPlayTrack={(track) => {
                    setInOpenWorld(false);
                    setActiveCareerEvent(null);
                    setSelectedMap(track);
                    updateProfile((p) => ({ ...p, selectedMapId: track.id }));
                    startSession('street_racing', {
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
                    startSession('street_racing', {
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
                  onClaim={handleClaimDailyReward}
                />
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="pointer-events-auto my-auto max-h-[calc(100dvh-4.75rem)] w-full">
                <ProfilePanel
                  profile={profile}
                  ownedCarCount={allImportedCars.length}
                  onRename={handleChangeName}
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
                  playerId={playerId}
                  playerName={profile.playerName}
                  carColor={carColor}
                  room={room}
                  publicRooms={publicRooms}
                  roomError={roomError}
                  selectedTrack={activeMapForUi}
                  onChangeName={handleChangeName}
                  onChangeColor={handleChangeColor}
                  onQuickPlay={() => {
                    mpRef.current?.quickPlay({
                      name: profile.playerName,
                      color: carColor,
                      trackId: activeMapForUi.id,
                      trackName: activeMapForUi.name,
                      customTrack: activeMapForUi.source === 'imported' ? activeMapForUi : null,
                      weather,
                      laps: assists.laps,
                    });
                  }}
                  onCreateRoom={() => {
                    mpRef.current?.createRoom({
                      name: profile.playerName,
                      color: carColor,
                      trackId: activeMapForUi.id,
                      trackName: activeMapForUi.name,
                      customTrack: activeMapForUi.source === 'imported' ? activeMapForUi : null,
                      weather,
                      laps: assists.laps,
                    });
                  }}
                  onJoinRoom={(code) => mpRef.current?.joinRoom(code, profile.playerName, carColor)}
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
          <RacingHud
            track={selectedMap}
            weather={weather}
            telemetry={telemetry}
            leaderboard={leaderboard}
            miniMapDots={miniMapDots}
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
              onContinue={handleExitRace}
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
                  onClick={() => setWeatherDrawerOpen(false)}
                  aria-label="Close weather panel"
                  className="absolute right-4 top-4 z-10 rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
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
                  onClick={() => setSettingsDrawerOpen(false)}
                  aria-label="Close settings"
                  className="absolute right-4 top-4 z-10 rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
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

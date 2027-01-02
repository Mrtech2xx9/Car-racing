import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { getCachedAssetBlobUrl } from './globalAssetCache';
import {
  disposeBvhTrees,
  disposeStatsOverlay,
  enableBvhAcceleration,
  getWebVitalsReport,
  initWebVitalsLocal,
  isStatsOverlayEnabled,
  LiveEngineDiagnostics,
  probeGraphicsCapabilities,
  setStatsOverlayEnabled,
  statsBegin,
  statsEnd,
  tweenCameraFov,
  validateGraphicsSettingsPatch,
} from './graphicsManager';
import {
  CarRig,
  REAL_CAR_VISUAL_SCALE,
  disposeCarTemplateCache,
  getCarTemplateCacheStats,
  instantiateCarRigFromTemplate,
  loadCustomCarRig,
  preloadCarTemplate,
} from './carModel';
import { RacingAudioEngine } from './audio';
import { buildOpenWorld, OpenWorldBuild } from './openWorld';
import {
  buildProceduralSkyEnvTexture,
  computeColorGradingMood,
  PostFxPipeline,
} from './postFx';
import {
  attachWetRoadShader,
  createWetRoadUniforms,
  getWetRoadFallbackTexture,
  WetRoadUniforms,
} from './wetRoadShader';
import { AiRivalState, VehiclePhysics, computeWeatherPhysics } from './physics';
import {
  AiDriverState,
  computeProfessionalAiControls,
  createAiDriverState,
  pickPersonalityForSlot,
} from './racingAi';
import {
  createGarageFloorTextures,
  createProceduralTextures,
  GarageFloorTextureSet,
  ProceduralTextureSet,
} from './textures';
import { TrackSampler, buildTrackSampler } from './trackGeometry';
import { ImportedCarTemplate, TrafficSystem } from './trafficSystem';
import { SmokeKind, VolumetricSmokeSystem } from './smokeSystem';
import { EnvironmentalVfxSystem } from './vfxSystem';
import {
  AnimatedWaterSurface,
  buildCraggyRockGeo,
  buildInstancedBuildings,
  buildInstancedForest,
  buildProceduralTrackTerrain,
  createAnimatedWaterSurface,
  createDistantMountainRing,
  createMovingCloudDome,
  ForestBuild,
  HousePlacement,
  MovingCloudDome,
  ProceduralTerrainBuild,
  TreePlacement,
} from './worldEnvironment';
import {
  buildWorldPropsGroup,
  disposeWorldPropsTemplateCache,
  getWorldPropsCacheSize,
  PropAnchorMap,
} from './worldProps';
import { performanceMonitor } from './performanceMonitor';
import {
  buildCollisionDebugGroup,
  type CollisionStats,
  type PropTemplateColliderSpec,
  SpatialCollisionGrid,
  type WorldCollider,
} from './collisionSystem';
import { environmentRealismManager } from './environmentRealismManager';
import {
  AnimationManager,
  type TurnSignalMode,
  type VehicleAnimState,
} from './animationManager';
import {
  createInstancedStreetlightCones,
  createSunVolumetricSystem,
  InstancedStreetlightBeams,
  SunVolumetricRig,
} from './volumetricLighting';
import {
  AudioSettings,
  BIOME_META,
  CameraMode,
  CarControls,
  CarCustomization,
  CarModelSpec,
  CarTelemetry,
  CarUpgrades,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CAR_CUSTOMIZATION,
  DEFAULT_CAR_UPGRADES,
  DEFAULT_GRAPHICS_SETTINGS,
  GameMode,
  GraphicsSettings,
  PhysicsAssists,
  RemoteRacerState,
  ServerPropItem,
  TrackDefinition,
  TrafficConfig,
  WeatherSettings,
  WheelMapping,
  WorldPlacement,
} from './types';
import { UpgradeProgressionPolicy } from './upgradeProgression';

// Reusable module-scope math objects (zero GC in render loop!)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _colorC = new THREE.Color();
const _dummy = new THREE.Object3D();

// Zero-GC 2D/3D ray-AABB slab intersection for chase camera anti-clipping (returns hit t in [0,1] or 2 if miss)
function intersectCameraRayAabb(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number {
  let tMin = 0;
  let tMax = 1;
  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return 2;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 2;
  }
  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return 2;
  } else {
    const invD = 1 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 2;
  }
  return tMin >= 0 && tMin <= 1 ? tMin : 2;
}

const AI_COLORS = [
  '#1d4ed8', '#f97316', '#16a34a', '#eab308', '#9333ea', '#06b6d4',
  '#ec4899', '#84cc16', '#ef4444', '#6366f1', '#14b8a6', '#f43f5e',
];
const AI_NAMES = [
  'ApexVeloce', 'SpeedPro', 'NightHawk', 'TurboMax', 'DriftKing', 'SilverArrow',
  'VortexGT', 'RedlineX', 'IronPulse', 'CarbonAce', 'NitroStorm', 'DravyronPro',
];

// Internal flat coordinate frame used only when no GLB map is loaded yet
const EMPTY_STAGE_TRACK: TrackDefinition = {
  id: '__empty-stage__',
  name: 'Showroom',
  country: '',
  biome: 'grandprix',
  lengthKm: 0.4,
  turns: 4,
  difficulty: 'Club',
  roadWidth: 20,
  elevationDelta: 0,
  baseGrip: 1.0,
  defaultLaps: 1,
  recommendedWeather: 'clear',
  closed: true,
  source: 'imported',
  sourceLabel: 'Empty Stage',
  points: [
    { x: -120, y: 0, z: -120 },
    { x: 120, y: 0, z: -120 },
    { x: 120, y: 0, z: 120 },
    { x: -120, y: 0, z: 120 },
  ],
  svgPath: '',
};

export interface LocalPlayerSnapshot {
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
  collisions?: number;
}

export interface EngineCallbacks {
  onTelemetry: (t: CarTelemetry, leaderboard: Array<{ id: string; name: string; color: string; isLocal: boolean; lap: number; progress: number; speedKmh: number; finished: boolean; finishTimeMs: number | null }>) => void;
  onLocalStateBroadcast?: (snap: LocalPlayerSnapshot) => void;
  onAutoFinish?: (finishTimeMs: number, bestLapMs: number | null) => void;
  onCarMetaChange?: (nodes: string[], mapping: WheelMapping) => void;
  onModeComplete?: (mode: GameMode, score: number) => void;
  onCarLoadProgress?: (pct: number | null) => void;
}

export class RacingSceneEngine {
  public readonly animManager = new AnimationManager();
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private targetShowcaseAngleOffset = 0.62;
  private showcaseAngleOffsetActive = false;
  private isSoftwareGl: boolean;
  private pmrem: THREE.PMREMGenerator;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;
  private nosFxGroup: THREE.Group;
  private nosConeGeo: THREE.ConeGeometry;
  private nosGlowMat: THREE.MeshBasicMaterial;
  private nosCoreMat: THREE.MeshBasicMaterial;
  private nosConeL: THREE.Mesh;
  private nosConeR: THREE.Mesh;
  private nosCoreL: THREE.Mesh;
  private nosCoreR: THREE.Mesh;
  private nosLight: THREE.PointLight;
  private nosGlowLevel = 0;

  private trackGroup: THREE.Group;
  private textures: ProceduralTextureSet | null = null;
  private roadMat: THREE.MeshPhysicalMaterial | null = null;
  private terrainMat: THREE.MeshStandardMaterial | null = null;
  private lampBulbsMat: THREE.MeshStandardMaterial | null = null;
  private metroBuildingMat: THREE.MeshPhysicalMaterial | null = null;
  private trackLampBeams: InstancedStreetlightBeams | null = null;
  private postFx: PostFxPipeline;
  private sunVolumetrics: SunVolumetricRig;
  private dynamicEnvRt: THREE.WebGLRenderTarget | null = null;
  private lastEnvKey = '';
  private floodLights: THREE.PointLight[] = [];
  private customModelGroup: THREE.Group | null = null;
  private modelRaycaster = new THREE.Raycaster();
  private modelRayOrigin = new THREE.Vector3();
  private modelRayDown = new THREE.Vector3(0, -1, 0);
  private modelBoundsRadius = 220;
  private activeLoadToken = 0;

  private playerRig: CarRig | null = null;
  private activeCarSpec: CarModelSpec | null = null;
  private carLoadToken = 0;
  private showcaseCloseUp = false;
  private playerPhysics = new VehiclePhysics();
  private aiRigs: Array<{
    rig: CarRig;
    physics: VehiclePhysics;
    name: string;
    color: string;
    skill: number;
    state: AiDriverState;
  }> = [];
  private aiRivalsBuffer: AiRivalState[] = [];
  private remoteRigs = new Map<string, { rig: CarRig; state: RemoteRacerState; rx: number; ry: number; rz: number; ryaw: number; rpitch: number; rroll: number }>();

  private rainPoints: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;
  private snowPoints: THREE.Points | null = null;
  private snowPositions: Float32Array | null = null;

  private smoke: VolumetricSmokeSystem;
  private vfx: EnvironmentalVfxSystem;
  private cloudDome: MovingCloudDome;
  private trackForest: ForestBuild | null = null;
  private trackTerrain: ProceduralTerrainBuild | null = null;
  private trackBuildings: { group: THREE.Group; wallMat: THREE.MeshStandardMaterial; dispose: () => void } | null = null;
  private trackOcean: AnimatedWaterSurface | null = null;
  private trackRiver: AnimatedWaterSurface | null = null;
  private trackMountains: { mesh: THREE.Mesh; dispose: () => void } | null = null;
  private roadShaderUniforms: WetRoadUniforms | null = null;
  private wetReflector: Reflector | null = null;
  private wetReflectorSize = 0;
  private invReflectorMat = new THREE.Matrix4();
  private activeRainCount = 1200;
  private activeSnowCount = 900;
  private publishedProps: ServerPropItem[] = [];
  private worldPlacements: WorldPlacement[] = [];
  private trafficConfig: TrafficConfig | null = null;
  private worldPropsGroup: THREE.Group | null = null;
  private worldPropsDispose: (() => void) | null = null;
  private worldPropColliders: WorldCollider[] = [];
  private propTemplateSpecs: PropTemplateColliderSpec[] = [];
  private readonly unifiedCollisionGrid = new SpatialCollisionGrid(32);
  private collisionDebugGroup: THREE.Group | null = null;
  private collisionDebugDispose: (() => void) | null = null;
  private collisionDebugVisible = false;
  private propAnchors: PropAnchorMap = { tree: [], house: [], shop: [], banner: [] };
  private propBuildToken = 0;
  private prevRearL = new THREE.Vector3();
  private prevRearR = new THREE.Vector3();
  private prevWheelValid = false;
  private prevGear = 1;
  private tireSmokeAcc = 0;
  private sprayAcc = 0;
  private exhaustAcc = 0;
  private hoodSmokeAcc = 0;
  private aiSmokeAcc = 0;
  private chipAcc = 0;
  private pendingImpactSmoke = 0;
  private smokeSunDir = new THREE.Vector3(0.45, 0.72, 0.52).normalize();
  private smokeAmbient = new THREE.Color(0x889cb4);

  private sampler: TrackSampler;
  private weather: WeatherSettings;
  private assists: PhysicsAssists;
  private cameraMode: CameraMode = 'chase';
  private carColor = '#e11d2a';
  private isRacing = false;
  private lockedOnGrid = false;
  private isMultiplayer = false;
  private playerName = 'Driver';

  private keys = new Set<string>();
  private touchControls: Partial<CarControls> = {};
  private audio = new RacingAudioEngine();

  private callbacks: EngineCallbacks;
  private frameId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private telemetryTimer = 0;
  private broadcastTimer = 0;
  private disposed = false;
  private finishReported = false;
  private maxAnisotropy = 1;
  private contactShadowFallback: THREE.CanvasTexture | null = null;

  private camPos = new THREE.Vector3(0, 12, -25);
  private camLook = new THREE.Vector3(0, 1, 0);
  private currentFov = 58;
  private chaseYawOffset = 0;
  private camYaw = 0;
  private camYawReady = false;
  private camDist = 8.6;
  private camHeight = 3.0;
  private camAccelLag = 0;
  private camSteerLook = 0;
  private camCurveLookX = 0;
  private camCurveLookZ = 0;
  private camAntiClipScale = 1;
  private camModeBlend = 1;
  private smoothedDt = 1 / 60;
  private physicsAcc = 0;
  private prevPlayerX = 0;
  private prevPlayerY = 0;
  private prevPlayerZ = 0;
  private prevPlayerYaw = 0;
  private prevPlayerPitch = 0;
  private prevPlayerRoll = 0;
  private renderPlayerX = 0;
  private renderPlayerY = 0;
  private renderPlayerZ = 0;
  private renderPlayerYaw = 0;
  private renderPlayerPitch = 0;
  private renderPlayerRoll = 0;
  private smoothedCamY = 0;
  private cachedMapBounds: { minX: number; minZ: number; scale: number; ox: number; oz: number } | null = null;
  private envPack = {
    sunDir: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    skyColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogDensity: 0.001,
    windSpeed: 10,
  };
  private aiAssists: PhysicsAssists = {
    autoGear: true,
    abs: true,
    tcs: true,
    aiOpponents: 3,
    laps: 2,
  };

  // Open World, AI Traffic, Modes, Graphics & Customization state
  private openWorld: OpenWorldBuild | null = null;
  private traffic = new TrafficSystem();
  private inOpenWorld = false;
  private importedTemplates: ImportedCarTemplate[] = [];
  private importedCatalogToken = 0;
  private gameMode: GameMode = 'free_drive';
  private graphics: GraphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
  private audioSettings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private customization: CarCustomization = { ...DEFAULT_CAR_CUSTOMIZATION };
  private upgrades: CarUpgrades = { ...DEFAULT_CAR_UPGRADES };
  private upgradePolicy: UpgradeProgressionPolicy | null = null;
  private activeParkingIdx = 0;
  private parkedCount = 0;
  private parkingHoldTimer = 0;
  private highwayDistance = 0;
  private modeTimerSec = 90;
  private modeTarget = 0;
  private modeComplete = false;
  private modeCompleteReported = false;
  private zoneAlert: string | null = null;
  private zoneAlertTimer = 0;
  private lastServiceChimeTime = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private lastFrameRenderMs = 0;
  private headlightsOn = false;
  private paused = false;
  private headlightOverride: 'auto' | 'on' | 'off' = 'auto';
  private showcaseAngleOffset = 0;
  private showcaseZoom = 1.0;
  private showcasePreset: 'orbit' | 'hero' | 'front' | 'rear' | 'side' = 'hero';
  private collisionCount = 0;
  private dynamicWeatherEnabled = false;
  private thunderstormActive = false;
  private lightningTimer = 8;
  private lightningFlash = 0;
  private dynamicWeatherPhase = 0;
  private lastDynamicUpdate = 0;
  private showroomStage: THREE.Group | null = null;
  private garageFloorTextures: GarageFloorTextureSet | null = null;
  private sessionMaxSpeedKmh = 0;
  private sessionDistanceM = 0;
  private allowDamage = true;
  private allowTraffic = true;
  private bvhAcceleratedMeshes = 0;
  private uiScreenMode: 'racing' | 'menu_hero' | 'menu_occluded' = 'menu_hero';
  private pauseRenderDirty = true;
  private lastOccludedRenderMs = 0;
  private lastPmremRebuildMs = 0;
  private pmremDebounceTimer: number | null = null;
  private pageHidden = false;
  private shadowDirty = true;
  private wetReflectorFrameCounter = 0;
  private perfStatsAccumSec = 0;
  private baseDprCap = 1.75;
  private isMobileDevice =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  constructor(
    container: HTMLElement,
    initialTrack: TrackDefinition | null,
    initialWeather: WeatherSettings,
    initialAssists: PhysicsAssists,
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.weather = initialWeather;
    this.assists = initialAssists;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    container.appendChild(this.renderer.domElement);
    initWebVitalsLocal();

    const canvasEl = this.renderer.domElement;
    canvasEl.style.touchAction = 'none';
    canvasEl.style.userSelect = 'none';
    (canvasEl.style as CSSStyleDeclaration & { webkitTapHighlightColor?: string }).webkitTapHighlightColor = 'transparent';
    canvasEl.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvasEl.addEventListener('pointerdown', this.handleCanvasPrevent, { passive: false });
    canvasEl.addEventListener('touchstart', this.handleCanvasPrevent, { passive: false });
    canvasEl.addEventListener('touchmove', this.handleCanvasPrevent, { passive: false });
    canvasEl.addEventListener('touchend', this.handleCanvasPrevent, { passive: false });
    canvasEl.addEventListener('touchcancel', this.handleCanvasPrevent, { passive: false });
    canvasEl.addEventListener('contextmenu', this.handleCanvasPrevent);
    canvasEl.addEventListener('selectstart', this.handleCanvasPrevent);
    this.maxAnisotropy = Math.max(1, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x9ec0df, 0.00032);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0x79a8db);

    // Universal dual exhaust Nitro flame cones + permanently mounted cyan rear light
    // NOTE: nosLight MUST stay directly on this.scene (never inside a hidden group)
    // so toggling Nitro animates only intensity and NEVER changes NUM_POINT_LIGHTS
    // or forces Three.js WebGL shader recompilation (eliminates Nitro touch freeze).
    this.nosFxGroup = new THREE.Group();
    this.nosFxGroup.visible = false;
    this.nosConeGeo = new THREE.ConeGeometry(0.16, 1.35, 10, 1, true);
    this.nosConeGeo.rotateX(-Math.PI / 2);
    this.nosConeGeo.translate(0, 0, -0.68);
    this.nosGlowMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.nosCoreMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.nosConeL = new THREE.Mesh(this.nosConeGeo, this.nosGlowMat);
    this.nosConeR = new THREE.Mesh(this.nosConeGeo, this.nosGlowMat);
    this.nosCoreL = new THREE.Mesh(this.nosConeGeo, this.nosCoreMat);
    this.nosCoreR = new THREE.Mesh(this.nosConeGeo, this.nosCoreMat);
    this.nosConeL.frustumCulled = false;
    this.nosConeR.frustumCulled = false;
    this.nosCoreL.frustumCulled = false;
    this.nosCoreR.frustumCulled = false;
    this.nosCoreL.scale.set(0.48, 0.48, 0.72);
    this.nosCoreR.scale.set(0.48, 0.48, 0.72);
    this.nosFxGroup.add(this.nosConeL, this.nosConeR, this.nosCoreL, this.nosCoreR);
    this.scene.add(this.nosFxGroup);

    // Keep nosLight permanently active on scene with intensity=0 when off (zero recompile)
    this.nosLight = new THREE.PointLight(0x38bdf8, 0, 7.5, 2);
    this.nosLight.position.set(0, -50, 0);
    this.scene.add(this.nosLight);

    // Studio RoomEnvironment PMREM fallback (replaced immediately by dynamic sky-matched PMREM in applyWeatherVisuals)
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.dynamicEnvRt = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.dynamicEnvRt.texture;

    this.camera = new THREE.PerspectiveCamera(
      58,
      (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 720),
      0.25,
      1900
    );

    // HDR Post-Processing (Controlled Emissive Bloom + ACES Cinematic Color Grading)
    this.postFx = new PostFxPipeline(
      this.renderer,
      this.scene,
      this.camera,
      container.clientWidth || 1280,
      container.clientHeight || 720,
      this.isSoftwareGl
    );

    // Volumetric Atmospheric Sunlight Shafts & Halo
    this.sunVolumetrics = createSunVolumetricSystem();
    this.scene.add(this.sunVolumetrics.group);

    // 3-point warm/cool outdoor rig (focused shadow frustum with texel-snapping for zero shimmer)
    this.sunLight = new THREE.DirectionalLight(0xfff4df, 2.2);
    this.sunLight.position.set(140, 190, 90);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 400;
    const d = 88;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00038;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x8ec5fc, 0x3b4d32, 0.9);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0xaecbff, 0.55);
    this.rimLight.position.set(-120, 70, -140);
    this.scene.add(this.rimLight);

    this.trackGroup = new THREE.Group();
    this.scene.add(this.trackGroup);

    // Real GPU-instanced volumetric smoke system (tire/burnout/spray/dust/exhaust/NOS/damage)
    this.smoke = new VolumetricSmokeSystem(this.isSoftwareGl);
    this.smoke.setQuality(this.graphics.quality);
    this.scene.add(this.smoke.mesh);

    // Advanced GPU-instanced VFX (sparks, debris, glass, engine fire/embers, leaves, pollen)
    this.vfx = new EnvironmentalVfxSystem(this.isSoftwareGl);
    this.vfx.setQuality(this.graphics.quality);
    this.scene.add(this.vfx.group);

    // Procedural moving volumetric sky clouds dome
    this.cloudDome = createMovingCloudDome();
    this.scene.add(this.cloudDome.mesh);

    this.buildWeatherParticles();

    this.sampler = buildTrackSampler(initialTrack || EMPTY_STAGE_TRACK);
    if (initialTrack) {
      this.loadTrack(initialTrack);
    } else {
      this.loadEmptyStage();
    }
    this.applyWeatherVisuals();

    if (!this.isSoftwareGl) {
      // Pre-warm flame cone shaders with opacity=0 while nosLight is already in scene
      const wasVisible = this.nosFxGroup.visible;
      this.nosFxGroup.visible = true;
      this.renderer.compile(this.scene, this.camera);
      this.nosFxGroup.visible = wasVisible;
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.lastTime = performance.now();
    this.loop();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    performanceMonitor.recordRenderError('WebGL context lost');
  };

  private handleCanvasPrevent = (e: Event) => {
    e.preventDefault();
  };

  private handleWindowBlur = () => {
    this.keys.clear();
    this.touchControls = {};
  };

  private handleVisibilityChange = () => {
    const hidden = document.visibilityState === 'hidden';
    this.pageHidden = hidden;
    if (hidden) {
      this.keys.clear();
      this.touchControls = {};
      if (this.frameId) {
        cancelAnimationFrame(this.frameId);
        window.clearTimeout(this.frameId);
        this.frameId = 0;
      }
    } else if (!this.disposed) {
      this.lastTime = performance.now();
      this.pauseRenderDirty = true;
      this.shadowDirty = true;
      if (!this.frameId) {
        this.frameId = requestAnimationFrame(this.loop);
      }
    }
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postFx.resize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.isRacing) e.preventDefault();
    }
    this.keys.add(e.code);
    if (this.isRacing) {
      this.audio.start();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  public setTouchControl(patch: Partial<CarControls>): void {
    if (!this.isRacing || this.paused) {
      this.touchControls = {};
      return;
    }
    this.touchControls = { ...this.touchControls, ...patch };
    this.audio.start();
  }

  public setUiScreenMode(mode: 'racing' | 'menu_hero' | 'menu_occluded'): void {
    if (this.uiScreenMode === mode) return;
    this.uiScreenMode = mode;
    this.lastTime = performance.now();
    this.pauseRenderDirty = true;
    this.shadowDirty = true;
    this.lastOccludedRenderMs = 0;
    this.renderer.shadowMap.autoUpdate =
      mode === 'racing' && !this.isSoftwareGl && this.graphics.shadows;
    if (mode !== 'racing') {
      this.touchControls = {};
      this.keys.clear();
    }
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public playCountdownBeep(go: boolean): void {
    this.audio.start();
    this.audio.playCountdownBeep(go);
  }

  public playCinematicStartup(): void {
    this.audio.playCinematicStartup();
  }

  public playLoadingLogoIntro(fromUserGesture = false): void {
    this.audio.playLoadingLogoIntro(fromUserGesture);
  }

  public startLoadingAmbience(fromUserGesture = false): void {
    this.audio.startLoadingAmbience(fromUserGesture);
  }

  public stopLoadingAmbience(): void {
    this.audio.stopLoadingAmbience();
  }

  public playLoadingCompleteCue(): void {
    this.audio.playLoadingCompleteCue();
  }

  public playRaceReadyChime(): void {
    this.audio.playRaceReadyChime();
  }

  public playPurchaseSuccess(): void {
    this.audio.start();
    this.audio.playPurchaseSuccess();
  }

  public playUpgradeSuccess(): void {
    this.audio.start();
    this.audio.playUpgradeSuccess();
  }

  public playRaceFinish(won: boolean): void {
    this.audio.start();
    this.audio.playRaceFinish(won);
  }

  public setTurnSignal(mode: TurnSignalMode): void {
    this.animManager.setTurnSignal(mode);
  }

  public getAnimationDiagnostics(): {
    state: VehicleAnimState;
    fps: number;
    avgFrameMs: number;
    p95FrameMs: number;
  } {
    const perf = this.animManager.getPerformanceStats();
    return {
      state: this.animManager.getVehicleState(),
      ...perf,
    };
  }

  public setCarColor(hex: string): void {
    this.carColor = hex;
    this.customization = { ...this.customization, paintHex: hex };
    // Never overwrite original imported GLB/GLTF colors & matte/metallic finishes during load or race start.
    // Explicit user repaints in the Garage apply through setCarCustomization().
    if (!this.activeCarSpec || this.activeCarSpec.format === 'builtin') {
      this.playerRig?.setColor(hex);
    }
  }

  public setCarCustomization(custom: CarCustomization): void {
    this.carColor = custom.paintHex;
    this.customization = { ...custom };
    this.playerRig?.setCustomization(custom);
  }

  public setUpgradePolicy(policy?: UpgradeProgressionPolicy | null): void {
    this.upgradePolicy = policy ?? null;
    this.playerPhysics.setUpgrades(
      this.upgrades,
      this.activeCarSpec?.topSpeed ?? 7,
      this.activeCarSpec?.upgradeConfig ?? null,
      this.upgradePolicy
    );
  }

  public setCarUpgrades(upgrades: CarUpgrades): void {
    this.upgrades = { ...upgrades };
    this.playerPhysics.setUpgrades(
      this.upgrades,
      this.activeCarSpec?.topSpeed ?? 7,
      this.activeCarSpec?.upgradeConfig ?? null,
      this.upgradePolicy
    );
  }

  public applyWheelMapping(mapping: WheelMapping): void {
    if (this.activeCarSpec) {
      this.activeCarSpec = { ...this.activeCarSpec, wheelMapping: { ...mapping } };
    }
    this.playerRig?.applyWheelMapping(mapping);
    this.callbacks.onCarMetaChange?.(
      this.playerRig?.availableNodeNames || [],
      this.playerRig?.wheelMapping || mapping
    );
  }

  public repairPlayerCar(): void {
    this.playerPhysics.repair();
    this.playerRig?.setDamage(0);
    this.audio.playServiceChime();
  }

  public setGraphicsSettings(next: GraphicsSettings): void {
    const validated = validateGraphicsSettingsPatch(next);
    const merged: GraphicsSettings = { ...next, ...validated };
    const trafficChanged =
      merged.trafficDensity !== this.graphics.trafficDensity || merged.quality !== this.graphics.quality;
    const prevQuality = this.graphics.quality;
    const prevEnvDetail = this.graphics.environmentDetail ?? 'high';
    const nextEnvDetail = merged.environmentDetail ?? 'high';
    this.graphics = { ...merged };

    this.playerPhysics.setSteeringSensitivity(next.steeringSensitivity ?? 1.0);

    const isMobileUa = this.isMobileDevice;
    const dprCap =
      next.quality === 'low'
        ? 1.0
        : next.quality === 'medium'
          ? (isMobileUa ? 1.15 : 1.25)
          : next.quality === 'high'
            ? (isMobileUa ? 1.5 : 1.75)
            : 2.0;
    this.baseDprCap = dprCap;
    if (!merged.autoOptimize) {
      performanceMonitor.resetAdaptiveScale();
    }
    const scaledDpr = Math.max(
      0.75,
      Math.min(window.devicePixelRatio || 1, dprCap) * performanceMonitor.getAdaptiveScale()
    );
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : scaledDpr);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && next.shadows;
    this.renderer.shadowMap.autoUpdate =
      this.isRacing && !this.isSoftwareGl && next.shadows;
    this.shadowDirty = true;
    this.sunLight.castShadow = !this.isSoftwareGl && next.shadows;
    if (next.shadows && !this.isSoftwareGl) {
      const sq = next.shadowQuality ?? next.quality;
      const sz =
        sq === 'ultra'
          ? (isMobileUa ? 2048 : 4096)
          : sq === 'high'
            ? 2048
            : sq === 'medium'
              ? 1024
              : 512;
      if (this.sunLight.shadow.mapSize.width !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    if (merged.showPerfOverlay !== undefined) {
      setStatsOverlayEnabled(Boolean(merged.showPerfOverlay), this.container);
    }

    // Distance LOD / far clip plane scales smoothly by quality tier & user View Distance control
    const viewScale = Math.max(0.7, Math.min(1.4, next.viewDistance ?? 1.15));
    const baseFar =
      next.quality === 'low' ? 920 : next.quality === 'medium' ? 1300 : next.quality === 'high' ? 1700 : 2200;
    const targetFar = Math.round(baseFar * viewScale);
    if (this.camera.far !== targetFar) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }

    const reflTier = next.reflectionQuality ?? (next.quality === 'low' ? 'low' : next.quality === 'medium' ? 'medium' : 'high');
    this.scene.environmentIntensity = next.reflections
      ? reflTier === 'high'
        ? (next.quality === 'ultra' ? 1.4 : 1.26)
        : reflTier === 'medium'
          ? 1.02
          : 0.72
      : 0.3;

    // Live anisotropic + trilinear mipmap filtering across all loaded tracks, roads, trees, and cars
    const targetAniso = Math.max(
      1,
      Math.min(this.maxAnisotropy, next.anisotropyLevel ?? this.maxAnisotropy)
    );
    this.applySceneTextureFiltering(targetAniso);

    // Ambient Occlusion material intensity update
    const aoEnabled = next.ambientOcclusion ?? true;
    if (this.terrainMat) this.terrainMat.aoMapIntensity = aoEnabled ? 0.68 : 0;
    if (this.roadMat) this.roadMat.aoMapIntensity = aoEnabled ? 0.85 : 0;
    if (this.metroBuildingMat) this.metroBuildingMat.aoMapIntensity = aoEnabled ? 0.8 : 0;
    if (this.trackMountains) {
      const mMat = this.trackMountains.mesh.material as THREE.MeshStandardMaterial;
      if ('aoMapIntensity' in mMat) mMat.aoMapIntensity = aoEnabled ? 0.62 : 0;
    }

    // Dynamic sky-matched PMREM environment handles paint/glass reflections + Reflector handles wet roads
    this.playerRig?.setEnvMap?.(null);
    if (this.roadMat && this.roadMat.envMap) {
      this.roadMat.envMap = null;
      this.roadMat.needsUpdate = true;
    }
    if (this.openWorld?.roadUniforms) {
      this.openWorld.roadUniforms.uReflections.value =
        next.reflections && next.quality !== 'low' ? 1.0 : 0.0;
    }

    this.smoke.setQuality(next.quality);
    this.smoke.mesh.visible = (next.smokeQuality ?? 'high') !== 'off';
    this.vfx.setQuality(next.quality);
    const hostW = this.container.clientWidth || window.innerWidth;
    const hostH = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(hostW, hostH, false);
    this.postFx.setBloomEnabled(next.bloomEnabled ?? true);
    this.postFx.setAntiAliasing(next.antiAliasing ?? true);
    this.postFx.setAmbientOcclusion(aoEnabled);
    this.postFx.setMotionBlur(next.motionBlur ?? false);
    this.postFx.setQuality(next.quality);
    this.postFx.resize(hostW, hostH);
    this.applyWeatherVisuals();

    if ((prevQuality !== next.quality || prevEnvDetail !== nextEnvDetail) && this.publishedProps.length > 0) {
      this.rebuildWorldProps();
    }

    if (trafficChanged && this.openWorld && this.inOpenWorld) {
      const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
      this.traffic.populate(
        this.openWorld.trafficRoutes,
        this.openWorld.trafficLights,
        this.allowTraffic ? next.trafficDensity : 'off',
        this.importedTemplates,
        shadowTex,
        this.isSoftwareGl,
        next.quality,
        this.trafficConfig
      );
    }
  }

  private applySceneTextureFiltering(aniso: number): void {
    const texProps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const;
    const seen = new Set<THREE.Texture>();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as unknown as Record<string, THREE.Texture | null | undefined>;
        for (const prop of texProps) {
          const tex = std[prop];
          if (!tex || seen.has(tex)) continue;
          seen.add(tex);
          if (tex.anisotropy !== aniso || tex.minFilter !== THREE.LinearMipmapLinearFilter) {
            tex.anisotropy = aniso;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.needsUpdate = true;
          }
        }
      }
    });
  }

  public setGameSettings(opts: { allowDamage: boolean; allowTraffic: boolean }): void {
    const trafficToggled = opts.allowTraffic !== this.allowTraffic;
    this.allowDamage = opts.allowDamage;
    this.allowTraffic = opts.allowTraffic;
    if (!this.allowDamage) {
      this.playerPhysics.repair();
      this.playerRig?.setDamage(0);
    }
    if (trafficToggled && this.openWorld && this.inOpenWorld) {
      const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
      this.traffic.populate(
        this.openWorld.trafficRoutes,
        this.openWorld.trafficLights,
        this.allowTraffic ? this.graphics.trafficDensity : 'off',
        this.importedTemplates,
        shadowTex,
        this.isSoftwareGl,
        this.graphics.quality,
        this.trafficConfig
      );
    }
  }

  public setTrafficConfig(cfg: TrafficConfig | null): void {
    this.trafficConfig = cfg;
    if (this.openWorld && this.inOpenWorld) {
      const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
      this.traffic.populate(
        this.openWorld.trafficRoutes,
        this.openWorld.trafficLights,
        this.allowTraffic ? (cfg?.density ?? this.graphics.trafficDensity) : 'off',
        this.importedTemplates,
        shadowTex,
        this.isSoftwareGl,
        this.graphics.quality,
        this.trafficConfig
      );
    }
  }

  public setWorldPlacements(placements: WorldPlacement[]): void {
    this.worldPlacements = Array.isArray(placements) ? placements : [];
    if (this.inOpenWorld) {
      this.rebuildWorldProps();
    }
  }

  public setPublishedProps(props: ServerPropItem[]): void {
    this.publishedProps = props;
    this.rebuildWorldProps();
  }

  private rebuildUnifiedCollisionGrid(): void {
    const merged: WorldCollider[] = [];
    if (this.inOpenWorld && this.openWorld) {
      merged.push(...this.openWorld.worldColliders);
      merged.push(...this.worldPropColliders);
    } else if (this.worldPropColliders.length > 0) {
      merged.push(...this.worldPropColliders);
    }
    this.unifiedCollisionGrid.rebuild(merged);
    if (this.collisionDebugVisible) {
      this.refreshCollisionDebugMesh();
    }
  }

  private refreshCollisionDebugMesh(): void {
    if (this.collisionDebugGroup) {
      this.scene.remove(this.collisionDebugGroup);
      this.collisionDebugDispose?.();
      this.collisionDebugGroup = null;
      this.collisionDebugDispose = null;
    }
    if (!this.collisionDebugVisible || this.unifiedCollisionGrid.count === 0) return;
    const built = buildCollisionDebugGroup(this.unifiedCollisionGrid.all, 650);
    this.collisionDebugGroup = built.group;
    this.collisionDebugDispose = built.dispose;
    this.scene.add(built.group);
  }

  public getCollisionStats(): CollisionStats {
    return this.unifiedCollisionGrid.getStats();
  }

  public getPropTemplateCollisionSpecs(): PropTemplateColliderSpec[] {
    return [...this.propTemplateSpecs];
  }

  public setCollisionDebugVisible(visible: boolean): void {
    this.collisionDebugVisible = visible;
    this.refreshCollisionDebugMesh();
  }

  public rebuildCollisions(): CollisionStats {
    this.rebuildWorldProps();
    this.rebuildUnifiedCollisionGrid();
    return this.unifiedCollisionGrid.getStats();
  }

  private clearWorldProps(): void {
    this.propBuildToken++;
    this.worldPropColliders = [];
    this.propTemplateSpecs = [];
    if (this.worldPropsGroup) {
      this.scene.remove(this.worldPropsGroup);
      this.worldPropsDispose?.();
      this.worldPropsGroup = null;
      this.worldPropsDispose = null;
    }
    this.rebuildUnifiedCollisionGrid();
  }

  private rebuildWorldProps(): void {
    this.clearWorldProps();
    const published = this.publishedProps.filter((p) => p.published);
    if (published.length === 0) return;
    const token = this.propBuildToken;
    const baseAnchors = this.propAnchors;
    // Merge Admin-published 3D World Editor placements seamlessly into sector LOD anchors
    let anchors: PropAnchorMap = baseAnchors;
    if (this.inOpenWorld && this.worldPlacements.length > 0) {
      const tree = [...baseAnchors.tree];
      const house = [...baseAnchors.house];
      const shop = [...baseAnchors.shop];
      const banner = [...baseAnchors.banner];
      for (const wp of this.worldPlacements) {
        const entry = { x: wp.x, y: wp.y, z: wp.z, yaw: wp.rotationY, scaleMul: wp.scale };
        if (wp.assetKind === 'tree' || wp.assetKind === 'nature' || wp.assetKind === 'rock') tree.push(entry);
        else if (wp.assetKind === 'house' || wp.assetKind === 'building' || wp.assetKind === 'mountain') house.push(entry);
        else if (wp.assetKind === 'shop' || wp.assetKind === 'environment' || wp.assetKind === 'bridge' || wp.assetKind === 'tunnel') shop.push(entry);
        else banner.push(entry);
      }
      anchors = { tree, house, shop, banner };
    }
    const envDet = this.graphics.environmentDetail ?? 'high';
    const detailMul = envDet === 'low' ? 0.72 : envDet === 'medium' ? 0.9 : 1.08;
    const viewMul = Math.max(0.7, Math.min(1.4, this.graphics.viewDistance ?? 1.15));
    const maxDrawDistance = Math.round(
      (this.graphics.quality === 'low'
        ? 340
        : this.graphics.quality === 'medium'
          ? 560
          : this.graphics.quality === 'high'
            ? 860
            : 1200) *
        detailMul *
        viewMul
    );
    const propLoadStart = performance.now();
    void buildWorldPropsGroup(published, anchors, !this.isSoftwareGl && this.graphics.shadows, {
      maxDrawDistance,
      priorityOrigin: { x: this.playerPhysics.x, z: this.playerPhysics.z },
      isCancelled: () => this.disposed || token !== this.propBuildToken,
    })
      .then((res) => {
        if (this.disposed || token !== this.propBuildToken) {
          res.dispose();
          return;
        }
        this.worldPropsGroup = res.group;
        this.worldPropsDispose = res.dispose;
        this.worldPropColliders = res.colliders;
        this.propTemplateSpecs = res.templateSpecs;
        this.scene.add(res.group);
        this.rebuildUnifiedCollisionGrid();
        this.shadowDirty = true;
        performanceMonitor.recordAssetLoad(
          `World props (${published.length})`,
          performance.now() - propLoadStart,
          true
        );
      })
      .catch((err) => {
        performanceMonitor.recordAssetLoad(
          `World props (${published.length})`,
          performance.now() - propLoadStart,
          false
        );
        performanceMonitor.recordRenderError(
          err instanceof Error ? err.message : 'World props load failed'
        );
      });
  }

  public setAudioSettings(next: AudioSettings): void {
    this.audioSettings = { ...next };
    this.audio.setVolumes(
      next.masterVolume,
      next.sfxVolume,
      next.ambienceVolume,
      next.engineVolume ?? 0.9,
      next.musicVolume ?? 0.3
    );
    this.audio.setMuted(next.muted);
  }

  public getPlayerPose(): { x: number; y: number; z: number; yaw: number } {
    return {
      x: this.playerPhysics.x,
      y: this.playerPhysics.y,
      z: this.playerPhysics.z,
      yaw: this.playerPhysics.yaw,
    };
  }

  public setPlayerPose(pose: { x: number; y: number; z: number; yaw: number }): void {
    this.playerPhysics.resetToPose(pose.x, pose.y, pose.z, pose.yaw);
    this.syncRenderPoseFromPhysics();
    this.snapChaseCamera();
  }

  public setDynamicWeatherEnabled(enabled: boolean, thunderstorm = false): void {
    this.dynamicWeatherEnabled = enabled;
    this.thunderstormActive = thunderstorm || this.weather.preset === 'storm';
    this.dynamicWeatherPhase = 0;
    this.lightningTimer = 5 + Math.random() * 6;
  }

  public setGameMode(mode: GameMode, targetValue = 0): void {
    this.gameMode = mode;
    this.modeComplete = false;
    this.modeCompleteReported = false;
    this.highwayDistance = 0;
    this.parkedCount = 0;
    this.activeParkingIdx = 0;
    this.parkingHoldTimer = 0;
    if (mode === 'drift_challenge') {
      this.modeTimerSec = 90;
      this.modeTarget = targetValue || 3000;
    } else if (mode === 'highway_racing') {
      this.modeTimerSec = 75;
      this.modeTarget = targetValue || 2000;
    } else if (mode === 'parking_challenge') {
      this.modeTimerSec = 120;
      this.modeTarget = targetValue || 3;
    } else {
      this.modeTimerSec = 0;
      this.modeTarget = targetValue;
    }
  }

  public loadOpenWorld(
    mode: GameMode,
    targetValue = 0,
    initialPose?: { x: number; y: number; z: number; yaw: number } | null
  ): void {
    this.activeLoadToken++;
    this.clearTrackGroup();
    this.clearAiCars();
    this.customModelGroup = null;
    this.inOpenWorld = true;
    this.setGameMode(mode, targetValue);

    if (this.openWorld) {
      this.openWorld.dispose();
      this.openWorld = null;
    }
    this.textures = createProceduralTextures(
      this.maxAnisotropy,
      '#20242c',
      '#3b5236',
      '#2b3d28',
      this.graphics.textureQuality === 'high'
    );
    const world = buildOpenWorld(this.isSoftwareGl, this.textures);
    this.openWorld = world;
    this.trackGroup.add(world.group);
    this.rebuildUnifiedCollisionGrid();
    const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
    this.traffic.populate(
      world.trafficRoutes,
      world.trafficLights,
      this.allowTraffic ? (this.trafficConfig?.density ?? this.graphics.trafficDensity) : 'off',
      this.importedTemplates,
      shadowTex,
      this.isSoftwareGl,
      this.graphics.quality,
      this.trafficConfig
    );
    this.trackGroup.add(this.traffic.group);

    this.sampler = buildTrackSampler(EMPTY_STAGE_TRACK);
    const spawn =
      initialPose && mode === 'free_drive'
        ? initialPose
        : mode === 'highway_racing'
          ? world.highwayStart
          : world.spawnPose;
    this.playerPhysics.resetToPose(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.syncRenderPoseFromPhysics();
    this.playerPhysics.setUpgrades(
      this.upgrades,
      this.activeCarSpec?.topSpeed ?? 7,
      this.activeCarSpec?.upgradeConfig ?? null,
      this.upgradePolicy
    );
    this.propAnchors = world.propAnchors;
    this.rebuildWorldProps();
    this.applyWeatherVisuals();
    this.warmUpShaders();
  }

  private yieldUiFrame(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Loading aborted', 'AbortError'));
    }
    return new Promise((resolve, reject) => {
      const done = () => {
        if (signal?.aborted || this.disposed) {
          reject(new DOMException('Loading aborted', 'AbortError'));
        } else {
          resolve();
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => window.setTimeout(done, 0));
      } else {
        setTimeout(done, 0);
      }
    });
  }

  public async loadOpenWorldAsync(
    mode: GameMode,
    targetValue = 0,
    initialPose?: { x: number; y: number; z: number; yaw: number } | null,
    options?: {
      signal?: AbortSignal;
      onStage?: (
        stage: 'track' | 'environment' | 'prepare',
        progress01: number,
        label: string,
        completed?: number,
        total?: number
      ) => void;
    }
  ): Promise<void> {
    const signal = options?.signal;
    const onStage = options?.onStage;
    this.activeLoadToken++;
    const loadToken = this.activeLoadToken;

    onStage?.('track', 0.15, 'Clearing previous scene & preparing Open World...', 1, 5);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) throw new DOMException('Loading aborted', 'AbortError');

    this.clearTrackGroup();
    this.clearAiCars();
    this.customModelGroup = null;
    this.inOpenWorld = true;
    this.setGameMode(mode, targetValue);

    if (this.openWorld) {
      this.openWorld.dispose();
      this.openWorld = null;
    }

    onStage?.('track', 0.55, 'Generating asphalt road network & PBR terrain...', 2, 5);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) throw new DOMException('Loading aborted', 'AbortError');

    this.textures = createProceduralTextures(
      this.maxAnisotropy,
      '#20242c',
      '#3b5236',
      '#2b3d28',
      this.graphics.textureQuality === 'high'
    );
    const world = buildOpenWorld(this.isSoftwareGl, this.textures);
    this.openWorld = world;
    this.trackGroup.add(world.group);
    this.rebuildUnifiedCollisionGrid();

    onStage?.('environment', 0.45, 'Populating city traffic & scenic environment...', 3, 5);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
    this.traffic.populate(
      world.trafficRoutes,
      world.trafficLights,
      this.allowTraffic ? (this.trafficConfig?.density ?? this.graphics.trafficDensity) : 'off',
      this.importedTemplates,
      shadowTex,
      this.isSoftwareGl,
      this.graphics.quality,
      this.trafficConfig
    );
    this.trackGroup.add(this.traffic.group);

    this.propAnchors = world.propAnchors;
    this.rebuildWorldProps();

    onStage?.('prepare', 0.5, 'Calibrating physics & warming up shaders...', 4, 5);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    this.sampler = buildTrackSampler(EMPTY_STAGE_TRACK);
    const spawn =
      initialPose && mode === 'free_drive'
        ? initialPose
        : mode === 'highway_racing'
          ? world.highwayStart
          : world.spawnPose;
    this.playerPhysics.resetToPose(spawn.x, spawn.y, spawn.z, spawn.yaw);
    this.syncRenderPoseFromPhysics();
    this.playerPhysics.setUpgrades(
      this.upgrades,
      this.activeCarSpec?.topSpeed ?? 7,
      this.activeCarSpec?.upgradeConfig ?? null,
      this.upgradePolicy
    );
    this.applyWeatherVisuals();
    this.warmUpShaders();
    await this.yieldUiFrame(signal);
    onStage?.('prepare', 1, 'Open World ready!', 5, 5);
  }

  public setShowcaseCloseUp(close: boolean): void {
    this.showcaseCloseUp = close;
    const hideTrack = close && !this.isRacing;
    this.trackGroup.visible = !hideTrack;
    this.smoke.mesh.visible = !hideTrack && (this.graphics.smokeQuality ?? 'high') !== 'off';
    this.vfx.group.visible = !hideTrack;
    if (this.worldPropsGroup) this.worldPropsGroup.visible = !hideTrack;
    for (const ai of this.aiRigs) {
      ai.rig.root.visible = !hideTrack;
    }
    for (const remote of this.remoteRigs.values()) {
      remote.rig.root.visible = !hideTrack;
    }
    if (hideTrack) {
      if (this.rainPoints) this.rainPoints.visible = false;
      if (this.snowPoints) this.snowPoints.visible = false;
    } else {
      this.applyWeatherVisuals();
    }
  }

  public updateCustomCarTransform(yawOffsetDeg: number, scale: number): void {
    if (this.activeCarSpec) {
      this.activeCarSpec = { ...this.activeCarSpec, yawOffsetDeg, scale };
    }
    this.playerRig?.updateTransform?.(yawOffsetDeg, scale);
  }

  public async setPlayerCarModel(spec: CarModelSpec): Promise<void> {
    if (
      this.activeCarSpec &&
      this.activeCarSpec.id === spec.id &&
      this.activeCarSpec.url === spec.url &&
      this.playerRig
    ) {
      this.callbacks.onCarLoadProgress?.(null);
      return;
    }
    this.carLoadToken++;
    const token = this.carLoadToken;
    const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();

    this.callbacks.onCarLoadProgress?.(10);
    const nextRig = await loadCustomCarRig(
      spec,
      this.carColor,
      shadowTex,
      this.isSoftwareGl,
      (pct) => {
        if (this.carLoadToken === token) this.callbacks.onCarLoadProgress?.(pct);
      }
    );
    if (this.disposed || this.carLoadToken !== token) {
      nextRig.dispose();
      return;
    }
    this.callbacks.onCarLoadProgress?.(null);

    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
    }
    this.activeCarSpec = { ...spec };
    this.playerPhysics.setPerformance(spec.topSpeed ?? 7, spec.acceleration ?? 7, spec.handling ?? 7, {
      braking: spec.braking,
      tireGrip: spec.tireGrip,
      suspension: spec.suspension,
      gearbox: spec.gearbox,
      powerHp: spec.powerHp,
      torqueNm: spec.torqueNm,
      weightKg: spec.weightKg,
      baseTopSpeedKmh: spec.baseTopSpeedKmh,
    });
    this.playerPhysics.setUpgrades(
      this.upgrades,
      spec.topSpeed ?? 7,
      spec.upgradeConfig ?? null,
      this.upgradePolicy
    );
    this.playerRig = nextRig;
    const p = this.playerPhysics;
    nextRig.root.position.set(p.x, p.y, p.z);
    nextRig.root.rotation.y = p.yaw;
    if (!this.isRacing) {
      this.animManager.beginShowroomEnter();
      const tr = this.animManager.getShowroomTransition();
      nextRig.root.position.x = p.x + tr.offsetX;
      nextRig.root.rotation.y = p.yaw + tr.yawOffset;
      nextRig.root.scale.setScalar(tr.scale);
    } else {
      nextRig.root.scale.setScalar(1);
    }
    this.scene.add(nextRig.root);
    this.shadowDirty = true;
    this.pauseRenderDirty = true;
    this.callbacks.onCarMetaChange?.(nextRig.availableNodeNames, nextRig.wheelMapping);
    this.applyWeatherVisuals();
    this.warmUpShaders();
  }

  public setPlayerCarPerformance(topSpeed = 7, acceleration = 7, handling = 7): void {
    this.playerPhysics.setPerformance(topSpeed, acceleration, handling);
  }

  public async setImportedCarCatalog(specs: CarModelSpec[]): Promise<void> {
    const token = ++this.importedCatalogToken;
    const valid = specs.filter((s) => s.format !== 'builtin' && Boolean(s.url));
    if (valid.length === 0) {
      this.importedTemplates = [];
      this.clearAiCars();
      this.clearRemoteRacers();
      this.traffic.clear();
      return;
    }

    // Memory-aware lazy preload cap: NEVER download/parse all 20-100 GLB cars simultaneously.
    // Prioritize the active player car + a small rotating subset for AI/traffic opponents,
    // yielding back to the UI thread between each model so menus and garage stay instant.
    const maxTemplates =
      this.graphics.quality === 'low' ? 3 : this.graphics.quality === 'medium' ? 4 : 6;
    const activeId = this.activeCarSpec?.id;
    const prioritized = [...valid].sort((a, b) => {
      if (a.id === activeId) return -1;
      if (b.id === activeId) return 1;
      return 0;
    });
    const toPreload = prioritized.slice(0, maxTemplates);

    const loaded: ImportedCarTemplate[] = [];
    for (let i = 0; i < toPreload.length; i++) {
      const spec = toPreload[i];
      // Yield generously to browser input/render loop between GLB decodes so menus & Night toggles never stall
      await new Promise<void>((resolve) => setTimeout(resolve, i === 0 ? 45 : 140));
      if (this.disposed || token !== this.importedCatalogToken) return;
      // Pause preloading opponent GLBs while user is browsing full-screen menu panels or locked on grid
      while (
        !this.disposed &&
        token === this.importedCatalogToken &&
        this.uiScreenMode === 'menu_occluded' &&
        !this.isRacing
      ) {
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
      }
      if (this.disposed || token !== this.importedCatalogToken) return;
      try {
        const obj = await preloadCarTemplate(spec);
        if (this.disposed || token !== this.importedCatalogToken) return;
        loaded.push({ spec, object: obj });
      } catch (err) {
        console.warn('Skipping failed imported car model:', spec.name, err);
      }
    }
    if (this.disposed || token !== this.importedCatalogToken) return;
    this.importedTemplates = loaded;

    // Immediately swap Open World traffic & AI opponents to use imported car models
    if (this.inOpenWorld && this.openWorld) {
      const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();
      this.traffic.populate(
        this.openWorld.trafficRoutes,
        this.openWorld.trafficLights,
        this.allowTraffic ? (this.trafficConfig?.density ?? this.graphics.trafficDensity) : 'off',
        this.importedTemplates,
        shadowTex,
        this.isSoftwareGl,
        this.graphics.quality,
        this.trafficConfig
      );
    }
    if (this.isRacing && !this.isMultiplayer && !this.inOpenWorld && !this.customModelGroup) {
      this.rebuildAiCars();
    }
    // Rebuild any remote racers that waited for imported models
    if (this.remoteRigs.size > 0) {
      const cached = Array.from(this.remoteRigs.values()).map((e) => e.state);
      this.clearRemoteRacers();
      this.updateRemoteRacers(cached);
    }
  }

  public clearPlayerCar(): void {
    this.carLoadToken++;
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    this.activeCarSpec = null;
  }

  public setPlayerName(name: string): void {
    this.playerName = name || 'Driver';
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode !== mode) {
      this.cameraMode = mode;
      this.camModeBlend = 0;
      const baseFov = this.graphics.fov || 62;
      const targetFov = mode === 'cockpit' ? baseFov - 4 : mode === 'hood' ? baseFov + 4 : mode === 'far' ? baseFov + 6 : baseFov;
      tweenCameraFov(this.camera, targetFov, 0.35);
    }
  }

  public getDiagnostics(): LiveEngineDiagnostics {
    const snap = performanceMonitor.getSnapshot();
    const carCache = getCarTemplateCacheStats();
    return {
      capabilities: probeGraphicsCapabilities(),
      vitals: getWebVitalsReport(),
      bvhAcceleratedMeshes: this.bvhAcceleratedMeshes,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? snap.programs,
      visibleObjects: snap.visibleObjects,
      activePhysicsBodies: snap.activePhysicsBodies,
      fps: snap.sampleCount >= 4 ? snap.fps : this.currentFps,
      frameMs: snap.sampleCount >= 4 ? snap.avgFrameMs : Math.round(this.smoothedDt * 1000 * 10) / 10,
      p95FrameMs: snap.p95FrameMs,
      minFrameMs: snap.minFrameMs,
      maxFrameMs: snap.maxFrameMs,
      jsHeapUsedMb: snap.jsHeapUsedMb,
      jsHeapLimitMb: snap.jsHeapLimitMb,
      adaptiveDprScale: snap.adaptiveDprScale,
      carTemplatesCached: carCache.cached,
      propTemplatesCached: getWorldPropsCacheSize(),
      pendingCacheDisposals: carCache.pendingDisposals,
      bottlenecks: snap.bottlenecks,
      renderErrorCount: snap.renderErrors.length,
      statsOverlayActive: isStatsOverlayEnabled(),
    };
  }

  public toggleStatsOverlay(enabled: boolean): void {
    setStatsOverlayEnabled(enabled, this.container);
  }

  public setAssists(assists: PhysicsAssists): void {
    const aiChanged = assists.aiOpponents !== this.assists.aiOpponents;
    this.assists = assists;
    this.aiAssists = { ...assists, autoGear: true, abs: true, tcs: true };
    if (aiChanged && !this.isMultiplayer) {
      this.rebuildAiCars();
    }
  }

  public setWeather(weather: WeatherSettings): void {
    this.weather = { ...weather };
    this.thunderstormActive = weather.preset === 'storm';
    this.applyWeatherVisuals();
  }

  public setRaceMode(options: {
    racing: boolean;
    lockedOnGrid: boolean;
    isMultiplayer: boolean;
    gridSlot?: number;
  }): void {
    const startingNew = options.racing && !this.isRacing;
    this.isRacing = options.racing;
    this.lockedOnGrid = options.lockedOnGrid;
    this.isMultiplayer = options.isMultiplayer;
    this.pauseRenderDirty = true;

    if (!options.racing) {
      this.touchControls = {};
      this.keys.clear();
    }

    if (options.racing) {
      this.uiScreenMode = 'racing';
      this.audio.start();
      if (startingNew) this.audio.playEngineStart();
    }

    if (startingNew || options.gridSlot !== undefined) {
      this.finishReported = false;
      this.modeComplete = false;
      this.modeCompleteReported = false;
      this.highwayDistance = 0;
      this.parkedCount = 0;
      this.activeParkingIdx = 0;
      this.parkingHoldTimer = 0;
      this.sessionMaxSpeedKmh = 0;
      this.sessionDistanceM = 0;
      this.collisionCount = 0;
      if (this.inOpenWorld && this.openWorld) {
        const spawn =
          this.gameMode === 'highway_racing' ? this.openWorld.highwayStart : this.openWorld.spawnPose;
        if (this.gameMode !== 'free_drive') {
          this.playerPhysics.resetToPose(spawn.x, spawn.y, spawn.z, spawn.yaw);
        }
        this.clearAiCars();
      } else {
        this.playerPhysics.resetToGrid(this.sampler, options.gridSlot ?? 0);
        if (this.customModelGroup) {
          this.playerPhysics.x = 0;
          this.playerPhysics.z = 0;
          this.playerPhysics.yaw = 0;
          this.modelRayOrigin.set(0, 120, 0);
          this.modelRaycaster.set(this.modelRayOrigin, this.modelRayDown);
          const hits = this.modelRaycaster.intersectObject(this.customModelGroup, true);
          this.playerPhysics.y = hits.length > 0 ? hits[0].point.y + 0.12 : 0.2;
        }
        this.rebuildAiCars();
      }
      // Snap camera behind car on grid start
      this.syncRenderPoseFromPhysics();
      this.snapChaseCamera();
    }

    if (this.isMultiplayer || this.customModelGroup) {
      this.clearAiCars();
    }
  }

  private getChaseBaseDimensions(): { dist: number; height: number } {
    if (this.cameraMode === 'close') return { dist: 5.75, height: 2.22 };
    if (this.cameraMode === 'far') return { dist: 11.6, height: 3.95 };
    const userDist = Math.max(4.8, Math.min(12.0, this.graphics.chaseDistance || 6.8));
    // Add slight breathing room matched to the 1.24x real-car scale so the full car gleams heroically
    return { dist: userDist + 0.65, height: 2.52 + (userDist - 6.8) * 0.16 };
  }

  private snapChaseCamera(): void {
    const p = this.playerPhysics;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const dims = this.getChaseBaseDimensions();
    this.camYaw = p.yaw;
    this.camYawReady = true;
    this.camDist = dims.dist;
    this.camHeight = dims.height;
    this.camAccelLag = 0;
    this.camSteerLook = 0;
    this.camCurveLookX = 0;
    this.camCurveLookZ = 0;
    this.camAntiClipScale = 1;
    this.camModeBlend = 1;
    this.smoothedCamY = p.y;
    this.camPos.set(p.x - fx * dims.dist, p.y + dims.height, p.z - fz * dims.dist);
    this.camLook.set(p.x + fx * 12, p.y + 1.15, p.z + fz * 12);
    this.currentFov = Math.max(52, Math.min(82, this.graphics.fov || 58));
  }

  private syncRenderPoseFromPhysics(): void {
    const p = this.playerPhysics;
    this.prevPlayerX = p.x;
    this.prevPlayerY = p.y;
    this.prevPlayerZ = p.z;
    this.prevPlayerYaw = p.yaw;
    this.prevPlayerPitch = p.pitch;
    this.prevPlayerRoll = p.roll;
    this.renderPlayerX = p.x;
    this.renderPlayerY = p.y;
    this.renderPlayerZ = p.z;
    this.renderPlayerYaw = p.yaw;
    this.renderPlayerPitch = p.pitch;
    this.renderPlayerRoll = p.roll;
    this.smoothedCamY = p.y;
    this.physicsAcc = 0;
  }

  private shaderWarmupPending = false;
  private warmUpShaders(): void {
    if (this.isSoftwareGl || this.disposed || this.shaderWarmupPending) return;
    // Skip blocking compile of full track/world while browsing indoor garage showroom
    if (!this.isRacing && this.showcaseCloseUp) return;
    this.shaderWarmupPending = true;
    requestAnimationFrame(() => {
      this.shaderWarmupPending = false;
      if (!this.disposed && !this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }
    });
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseRenderDirty = true;
    this.lastTime = performance.now();
    this.touchControls = {};
    if (paused) {
      this.keys.clear();
      this.audio.update({
        racing: false,
        rpm: 1000,
        maxRpm: 8400,
        throttle: 0,
        speedKmh: 0,
        slipRatio: 0,
        rain: this.weather.rain * 0.2,
        windSpeed: 0,
        offroad: false,
        nosActive: false,
        hornActive: false,
      });
    }
  }

  public setHeadlightOverride(mode: 'auto' | 'on' | 'off'): void {
    this.headlightOverride = mode;
  }

  public adjustShowcaseAngle(deltaRad: number): void {
    this.showcaseAngleOffset += deltaRad;
    this.showcaseAngleOffsetActive = false;
    if (this.showcasePreset !== 'orbit') this.showcasePreset = 'hero';
  }

  public adjustShowcaseZoom(delta: number): void {
    this.showcaseZoom = Math.max(0.68, Math.min(1.55, this.showcaseZoom + delta));
  }

  public setShowcasePreset(preset: 'orbit' | 'hero' | 'front' | 'rear' | 'side'): void {
    this.showcasePreset = preset;
    if (preset === 'front') this.targetShowcaseAngleOffset = 0;
    else if (preset === 'rear') this.targetShowcaseAngleOffset = Math.PI;
    else if (preset === 'side') this.targetShowcaseAngleOffset = Math.PI * 0.5;
    else if (preset === 'hero') this.targetShowcaseAngleOffset = 0.62;
    this.showcaseAngleOffsetActive = preset !== 'orbit';
  }

  public getSessionStats(): { maxSpeedKmh: number; distanceM: number; driftScore: number } {
    return {
      maxSpeedKmh: Math.round(this.sessionMaxSpeedKmh),
      distanceM: Math.round(this.sessionDistanceM),
      driftScore: this.playerPhysics.driftScore,
    };
  }

  public adjustChaseYaw(deltaRad: number): void {
    this.chaseYawOffset += deltaRad;
  }

  public resetChaseYaw(): void {
    this.chaseYawOffset = 0;
  }

  public restartRace(gridSlot = 0): void {
    this.finishReported = false;
    this.modeComplete = false;
    this.modeCompleteReported = false;
    this.highwayDistance = 0;
    this.parkedCount = 0;
    this.activeParkingIdx = 0;
    this.parkingHoldTimer = 0;
    this.sessionMaxSpeedKmh = 0;
    this.sessionDistanceM = 0;
    this.collisionCount = 0;
    this.chaseYawOffset = 0;
    this.prevWheelValid = false;
    this.prevGear = 1;
    this.pendingImpactSmoke = 0;
    this.touchControls = {};
    this.keys.clear();
    this.smoke.clear();
    this.vfx.clear();
    if (this.gameMode === 'drift_challenge') this.modeTimerSec = 90;
    else if (this.gameMode === 'highway_racing') this.modeTimerSec = 75;
    else if (this.gameMode === 'parking_challenge') this.modeTimerSec = 120;

    if (this.inOpenWorld && this.openWorld) {
      const spawn = this.gameMode === 'highway_racing' ? this.openWorld.highwayStart : this.openWorld.spawnPose;
      this.playerPhysics.resetToPose(spawn.x, spawn.y, spawn.z, spawn.yaw);
      this.syncRenderPoseFromPhysics();
      this.snapChaseCamera();
      return;
    }
    this.playerPhysics.resetToGrid(this.sampler, gridSlot);
    if (this.customModelGroup) {
      this.playerPhysics.x = 0;
      this.playerPhysics.z = 0;
      this.playerPhysics.yaw = 0;
    }
    this.syncRenderPoseFromPhysics();
    this.snapChaseCamera();
    if (!this.isMultiplayer && !this.customModelGroup) this.rebuildAiCars();
  }

  public updateRemoteRacers(racers: RemoteRacerState[]): void {
    const activeIds = new Set<string>();
    const hasTemplates = this.importedTemplates.length > 0;
    for (const r of racers) {
      activeIds.add(r.id);
      let entry = this.remoteRigs.get(r.id);
      if (!entry) {
        if (!hasTemplates) continue;
        const tex = this.textures?.contactShadow || this.getFallbackShadow();
        let hash = 0;
        for (let c = 0; c < r.id.length; c++) hash = (hash * 31 + r.id.charCodeAt(c)) >>> 0;
        const tpl = this.importedTemplates[hash % this.importedTemplates.length];
        const rig = instantiateCarRigFromTemplate(
          tpl.spec,
          tpl.object,
          r.color || tpl.spec.defaultColor || '#2563eb',
          tex,
          this.isSoftwareGl,
          false
        );
        this.scene.add(rig.root);
        entry = {
          rig,
          state: r,
          rx: r.x,
          ry: r.y,
          rz: r.z,
          ryaw: r.yaw,
          rpitch: r.pitch,
          rroll: r.roll,
        };
        this.remoteRigs.set(r.id, entry);
      } else {
        entry.state = r;
        entry.rig.setColor(r.color);
      }
    }

    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteRigs.delete(id);
      }
    }
  }

  public clearRemoteRacers(): void {
    for (const entry of this.remoteRigs.values()) {
      this.scene.remove(entry.rig.root);
      entry.rig.dispose();
    }
    this.remoteRigs.clear();
  }

  private getFallbackShadow(): THREE.CanvasTexture {
    if (this.contactShadowFallback) return this.contactShadowFallback;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.contactShadowFallback = new THREE.CanvasTexture(c);
    return this.contactShadowFallback;
  }

  private clearTrackGroup(): void {
    if (this.openWorld) {
      this.openWorld.dispose();
      this.openWorld = null;
    }
    this.traffic.clear();
    this.inOpenWorld = false;
    this.unifiedCollisionGrid.clear();
    while (this.trackGroup.children.length > 0) {
      const child = this.trackGroup.children[0];
      this.trackGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material?.dispose();
        }
      });
    }
    if (this.trackLampBeams) {
      this.trackLampBeams.dispose();
      this.trackLampBeams = null;
    }
    if (this.trackForest) {
      this.trackForest.dispose();
      this.trackForest = null;
    }
    if (this.trackTerrain) {
      this.trackTerrain.dispose();
      this.trackTerrain = null;
    }
    if (this.trackBuildings) {
      this.trackBuildings.dispose();
      this.trackBuildings = null;
    }
    if (this.trackOcean) {
      this.trackOcean.dispose();
      this.trackOcean = null;
    }
    if (this.trackRiver) {
      this.trackRiver.dispose();
      this.trackRiver = null;
    }
    if (this.trackMountains) {
      this.trackMountains.dispose();
      this.trackMountains = null;
    }
    this.textures?.dispose();
    this.textures = null;
    this.roadMat = null;
    this.roadShaderUniforms = null;
    this.terrainMat = null;
    this.lampBulbsMat = null;
    this.metroBuildingMat = null;
    this.floodLights = [];
    this.customModelGroup = null;
    this.propAnchors = { tree: [], house: [], shop: [], banner: [] };
    this.clearWorldProps();
  }

  public loadEmptyStage(): void {
    this.sampler = buildTrackSampler(EMPTY_STAGE_TRACK);
    this.finishReported = false;
    this.clearAiCars();
    this.clearTrackGroup();
    this.activeLoadToken++;
    this.textures = createProceduralTextures(this.maxAnisotropy, '#18181b', '#141418', '#1f1f24');

    const floorGeo = new THREE.PlaneGeometry(1600, 1600);
    floorGeo.rotateX(-Math.PI / 2);
    this.terrainMat = new THREE.MeshStandardMaterial({
      color: 0x16161b,
      roughness: 0.88,
      metalness: 0.08,
    });
    const floor = new THREE.Mesh(floorGeo, this.terrainMat);
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    this.trackGroup.add(floor);

    const grid = new THREE.GridHelper(320, 64, 0x3f3f46, 0x27272a);
    grid.position.y = 0.0;
    this.trackGroup.add(grid);

    this.playerPhysics.x = 0;
    this.playerPhysics.y = 0;
    this.playerPhysics.z = 0;
    this.playerPhysics.vx = 0;
    this.playerPhysics.vz = 0;
    this.playerPhysics.yaw = 0;
    this.playerPhysics.yawRate = 0;
    this.applyWeatherVisuals();
  }

  public loadTrack(track: TrackDefinition): void {
    this.sampler = buildTrackSampler(track);
    this.finishReported = false;
    this.touchControls = {};
    this.pauseRenderDirty = true;
    this.clearTrackGroup();
    this.activeLoadToken++;
    const loadToken = this.activeLoadToken;

    const biome = BIOME_META[track.biome];
    this.textures = createProceduralTextures(
      this.maxAnisotropy,
      biome.roadBase,
      biome.groundHex,
      biome.secondaryHex,
      this.graphics.textureQuality === 'high'
    );

    // If track carries an imported 3D model (.glb / .gltf / .obj / .stl), mount it directly!
    if (track.modelUrl && track.modelFormat) {
      void this.loadCustom3dModelTrack(track, loadToken);
      return;
    }

    const s = this.sampler;
    const samples = s.samples;
    const n = samples.length;
    const hw = s.roadHalfWidth;
    const shoulderW = s.shoulderWidth;

    // Cache normalized minimap bounds once per track load instead of scanning points per frame
    const pts = track.points;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxZ - minZ);
    const pad = 7;
    const viewW = 100 - pad * 2;
    const viewH = 64 - pad * 2;
    const mScale = Math.min(viewW / bw, viewH / bh);
    this.cachedMapBounds = {
      minX,
      minZ,
      scale: mScale,
      ox: pad + (viewW - bw * mScale) * 0.5,
      oz: pad + (viewH - bh * mScale) * 0.5,
    };

    // 1. Displaced 3D Procedural Terrain with hills, valleys, rock cliffs, coastal slope & river channel
    const terrainSize = Math.max(2400, s.bounds.radius * 4.8);
    const aoEnabled = this.graphics.ambientOcclusion ?? true;
    const terrainSegs =
      this.graphics.quality === 'low'
        ? 64
        : this.graphics.quality === 'medium'
          ? 80
          : this.graphics.quality === 'high'
            ? 104
            : 128;
    let terSeed = 42;
    for (let ci = 0; ci < track.name.length; ci++) {
      terSeed = (terSeed * 31 + track.name.charCodeAt(ci)) % 9973;
    }
    this.trackTerrain = buildProceduralTrackTerrain({
      samples,
      bounds: s.bounds,
      barrierHalfWidth: s.barrierHalfWidth,
      biome: track.biome,
      textures: this.textures,
      aoEnabled,
      segments: terrainSegs,
      seed: terSeed,
    });
    this.terrainMat = this.trackTerrain.material;
    this.trackGroup.add(this.trackTerrain.mesh);

    this.vfx.setBiome(track.biome);

    // Distant multi-ridge mountain horizon ring framing every circuit naturally (LOD-scaled by quality)
    const mtnSegs = this.graphics.quality === 'low' ? 64 : this.graphics.quality === 'medium' ? 96 : 128;
    this.trackMountains = createDistantMountainRing(
      Math.max(540, s.bounds.radius * 1.38),
      Math.max(920, s.bounds.radius * 2.18),
      track.biome === 'alpine' ? 245 : track.biome === 'desert' ? 148 : 168,
      track.biome,
      this.textures,
      mtnSegs
    );
    const mtnMat = this.trackMountains.mesh.material as THREE.MeshStandardMaterial;
    if ('aoMapIntensity' in mtnMat) mtnMat.aoMapIntensity = aoEnabled ? 0.62 : 0;
    this.trackMountains.mesh.position.set(s.bounds.centerX, 0, s.bounds.centerZ);
    this.trackGroup.add(this.trackMountains.mesh);

    // Animated coastal ocean or bright cerulean alpine lake with sky/sun reflection
    if (track.biome === 'coastal' && biome.waterColor) {
      this.trackOcean = createAnimatedWaterSurface(
        terrainSize * 1.35,
        terrainSize * 1.35,
        0.95,
        0x1d88b8,
        new THREE.Color(biome.waterColor).getHex()
      );
      this.trackOcean.mesh.position.set(s.bounds.centerX + s.bounds.radius * 0.95, -0.16, s.bounds.centerZ);
      this.trackGroup.add(this.trackOcean.mesh);
    }
    if (this.trackTerrain.riverCenter) {
      const rc = this.trackTerrain.riverCenter;
      this.trackRiver = createAnimatedWaterSurface(rc.width, rc.length, 0.72, 0x269de6, 0x0b5299);
      this.trackRiver.mesh.position.set(rc.x, rc.waterY, rc.z);
      this.trackRiver.mesh.rotation.y = rc.angle;
      this.trackGroup.add(this.trackRiver.mesh);
    }

    // 2. Road Ribbon BufferGeometry
    const roadPos: number[] = [];
    const roadUv: number[] = [];
    const roadIdx: number[] = [];
    const shPos: number[] = [];
    const shIdx: number[] = [];

    for (let i = 0; i <= n; i++) {
      const sp = samples[i % n];
      const uLen = (i === n ? s.totalLength : sp.dist) / 8.5;
      const bankLift = Math.sin(sp.bank) * hw * 0.45;

      // Left / Right road edge
      roadPos.push(
        sp.x - sp.rx * hw,
        sp.y - bankLift + 0.05,
        sp.z - sp.rz * hw,
        sp.x + sp.rx * hw,
        sp.y + bankLift + 0.05,
        sp.z + sp.rz * hw
      );
      roadUv.push(0, uLen, 1, uLen);

      // Wider gravel/runoff skirt + embankment tucked cleanly into displaced terrain
      const outer = hw + shoulderW + 2.2;
      shPos.push(
        sp.x - sp.rx * outer,
        sp.y - 0.55,
        sp.z - sp.rz * outer,
        sp.x - sp.rx * (hw + 0.2),
        sp.y - bankLift - 0.04,
        sp.z - sp.rz * (hw + 0.2),
        sp.x + sp.rx * (hw + 0.2),
        sp.y + bankLift - 0.04,
        sp.z + sp.rz * (hw + 0.2),
        sp.x + sp.rx * outer,
        sp.y - 0.55,
        sp.z + sp.rz * outer
      );

      if (i < n) {
        const b = i * 2;
        // Upward (+Y) CCW winding: (left_i, right_i, left_next) & (right_i, right_next, left_next)
        roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        const sb = i * 4;
        // Left shoulder
        shIdx.push(sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4);
        // Inner base fill (prevents gaps on elevated turns)
        shIdx.push(sb + 1, sb + 2, sb + 5, sb + 2, sb + 6, sb + 5);
        // Right shoulder
        shIdx.push(sb + 2, sb + 3, sb + 6, sb + 3, sb + 7, sb + 6);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
    roadGeo.setIndex(roadIdx);
    roadGeo.computeVertexNormals();

    this.roadMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.asphaltMap,
      normalMap: this.textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: this.textures.asphaltRoughness,
      aoMap: this.textures.asphaltAoMap,
      aoMapIntensity: (this.graphics.ambientOcclusion ?? true) ? 0.95 : 0,
      roughness: 0.78,
      metalness: 0.08,
      clearcoat: 0.08,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const roadUniforms = createWetRoadUniforms();
    this.roadShaderUniforms = roadUniforms;
    attachWetRoadShader(this.roadMat, roadUniforms);
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    this.trackGroup.add(roadMesh);

    const shGeo = new THREE.BufferGeometry();
    shGeo.setAttribute('position', new THREE.Float32BufferAttribute(shPos, 3));
    shGeo.setIndex(shIdx);
    shGeo.computeVertexNormals();
    const shMat = new THREE.MeshStandardMaterial({
      color: track.biome === 'desert' ? 0x9c6d49 : track.biome === 'metro' ? 0x3b4048 : 0x5d5a52,
      roughness: 0.94,
      metalness: 0.02,
    });
    const shMesh = new THREE.Mesh(shGeo, shMat);
    shMesh.receiveShadow = true;
    this.trackGroup.add(shMesh);

    this.buildTrackHardwareAndStructures(track);
    this.populateBiomeProps(track, this.trackTerrain.getHeightAt);

    this.playerPhysics.resetToGrid(this.sampler, 0);
    this.syncRenderPoseFromPhysics();
    this.rebuildAiCars();
    this.applyWeatherVisuals();
    this.warmUpShaders();
  }

  private buildTrackHardwareAndStructures(track: TrackDefinition): void {
    if (!this.textures || !this.trackTerrain) return;
    const s = this.sampler;
    const samples = s.samples;
    const n = samples.length;
    const hw = s.roadHalfWidth;
    const railOff = s.barrierHalfWidth + 0.55;

    // 3. FIA Red/White Kerb Strips along corners
    const kerbPos: number[] = [];
    const kerbUv: number[] = [];
    const kerbIdx: number[] = [];
    let kvBase = 0;
    const addKerbQuad = (side: number, i0: number, i1: number) => {
      const a = samples[i0 % n];
      const b = samples[i1 % n];
      const inner = hw - 0.15;
      const outer = hw + 1.05;
      const liftA = Math.sin(a.bank) * hw * 0.45 * side;
      const liftB = Math.sin(b.bank) * hw * 0.45 * side;
      kerbPos.push(
        a.x + a.rx * side * inner, a.y + liftA + 0.08, a.z + a.rz * side * inner,
        a.x + a.rx * side * outer, a.y + liftA + 0.14, a.z + a.rz * side * outer,
        b.x + b.rx * side * inner, b.y + liftB + 0.08, b.z + b.rz * side * inner,
        b.x + b.rx * side * outer, b.y + liftB + 0.14, b.z + b.rz * side * outer
      );
      const v0 = a.dist / 5;
      const v1 = b.dist / 5;
      kerbUv.push(0, v0, 1, v0, 0, v1, 1, v1);
      if (side > 0) kerbIdx.push(kvBase, kvBase + 1, kvBase + 2, kvBase + 1, kvBase + 3, kvBase + 2);
      else kerbIdx.push(kvBase, kvBase + 2, kvBase + 1, kvBase + 1, kvBase + 2, kvBase + 3);
      kvBase += 4;
    };

    for (let i = 0; i < n; i++) {
      const curv = Math.abs(samples[i].curvature);
      if (curv > 0.0045) {
        addKerbQuad(-1, i, i + 1);
        addKerbQuad(1, i, i + 1);
      }
    }
    if (kerbIdx.length > 0) {
      const kGeo = new THREE.BufferGeometry();
      kGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPos, 3));
      kGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kerbUv, 2));
      kGeo.setIndex(kerbIdx);
      kGeo.computeVertexNormals();
      const kMat = new THREE.MeshStandardMaterial({
        map: this.textures.kerbMap,
        normalMap: this.textures.kerbNormalMap,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 0.7,
        side: THREE.DoubleSide,
      });
      this.trackGroup.add(new THREE.Mesh(kGeo, kMat));
    }

    // 4. Corrugated W-beam metallic guardrails + galvanized steel I-posts
    const railPos: number[] = [];
    const railUv: number[] = [];
    const railIdx: number[] = [];
    let rvBase = 0;
    for (const side of [-1, 1]) {
      const start = rvBase;
      for (let i = 0; i <= n; i++) {
        const sp = samples[i % n];
        const rx = sp.x + sp.rx * side * railOff;
        const rz = sp.z + sp.rz * side * railOff;
        const u = (i === n ? s.totalLength : sp.dist) / 3.2;
        railPos.push(rx, sp.y + 0.38, rz, rx, sp.y + 0.94, rz);
        railUv.push(u, 0, u, 1);
        rvBase += 2;
      }
      for (let i = 0; i < n; i++) {
        const b = start + i * 2;
        railIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    railGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railUv, 2));
    railGeo.setIndex(railIdx);
    railGeo.computeVertexNormals();
    const railMat = new THREE.MeshStandardMaterial({
      color: track.biome === 'metro' ? 0xe4e4e7 : 0xcbd5e1,
      normalMap: this.textures.guardrailNormalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      metalness: 0.88,
      roughness: 0.28,
      envMapIntensity: 1.55,
      side: THREE.DoubleSide,
    });
    this.trackGroup.add(new THREE.Mesh(railGeo, railMat));

    // Steel I-beam support posts supporting W-beam guardrail
    const postStride = 2;
    const postCount = Math.ceil(n / postStride) * 2;
    const rPostGeo = new THREE.BoxGeometry(0.14, 0.96, 0.16);
    const rPostMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.82,
      roughness: 0.38,
    });
    const railPosts = new THREE.InstancedMesh(rPostGeo, rPostMat, postCount);
    let rpi = 0;
    for (let i = 0; i < n && rpi + 1 < postCount; i += postStride) {
      const sp = samples[i];
      const yaw = Math.atan2(sp.tx, sp.tz);
      for (const side of [-1, 1]) {
        const px = sp.x + sp.rx * side * (railOff + 0.14);
        const pz = sp.z + sp.rz * side * (railOff + 0.14);
        _dummy.position.set(px, sp.y + 0.45, pz);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        railPosts.setMatrixAt(rpi++, _dummy.matrix);
      }
    }
    railPosts.count = rpi;
    railPosts.computeBoundingSphere();
    this.trackGroup.add(railPosts);

    // 4b. Concrete Bridge Piers & Parapet Lip on elevated track spans
    const bridgePiers: Array<{ x: number; z: number; floorY: number; topY: number; yaw: number }> = [];
    for (let i = 0; i < n; i += 4) {
      const sp = samples[i];
      const groundY = this.trackTerrain.getHeightAt(sp.x, sp.z);
      if (sp.y - groundY > 2.2) {
        const yaw = Math.atan2(sp.tx, sp.tz);
        for (const side of [-1, 1]) {
          const px = sp.x + sp.rx * side * (hw * 0.68);
          const pz = sp.z + sp.rz * side * (hw * 0.68);
          const gy = Math.min(groundY, this.trackTerrain.getHeightAt(px, pz));
          if (sp.y - gy > 1.8) {
            bridgePiers.push({ x: px, z: pz, floorY: gy - 0.8, topY: sp.y - 0.12, yaw });
          }
        }
      }
    }
    if (bridgePiers.length > 0) {
      const pierGeo = new THREE.BoxGeometry(1.15, 1, 1.35);
      const pierMat = new THREE.MeshStandardMaterial({
        color: 0x9ca3af,
        map: this.textures.stoneTunnelMap,
        normalMap: this.textures.terrainNormalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.88,
        metalness: 0.05,
      });
      const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, bridgePiers.length);
      bridgePiers.forEach((bp, idx) => {
        const h = Math.max(1.5, bp.topY - bp.floorY);
        _dummy.position.set(bp.x, bp.floorY + h * 0.5, bp.z);
        _dummy.rotation.set(0, bp.yaw, 0);
        _dummy.scale.set(1, h, 1);
        _dummy.updateMatrix();
        pierInst.setMatrixAt(idx, _dummy.matrix);
      });
      pierInst.computeBoundingSphere();
      this.trackGroup.add(pierInst);
    }

    // 4c. 1-2 Wide Arched Mountain Highway Tunnels along scenic low-curvature segments
    const tunnelSampleSet = new Set<number>();
    if (track.biome !== 'metro' && n >= 48) {
      const maxTunnels = track.biome === 'alpine' || track.biome === 'forest' || track.biome === 'coastal' ? 2 : 1;
      const archRadius = Math.max(hw + 4.8, 12.0);
      const tunnelConcreteMat = new THREE.MeshStandardMaterial({
        color: 0x626770,
        map: this.textures.stoneTunnelMap,
        normalMap: this.textures.terrainNormalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.9,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      const portalRingMat = new THREE.MeshStandardMaterial({
        color: 0x9aa0aa,
        map: this.textures.stoneTunnelMap,
        roughness: 0.78,
        metalness: 0.06,
      });
      const tunnelHillMat = new THREE.MeshStandardMaterial({
        color: track.biome === 'desert' ? 0x8f6140 : 0x666a70,
        normalMap: this.textures.terrainNormalMap,
        roughness: 0.94,
        metalness: 0.02,
      });
      const tunnelLampMat = new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: 0xffa826,
        emissiveIntensity: 2.3,
        toneMapped: false,
      });

      const foundWindows: Array<[number, number]> = [];
      const minStart = 10;
      const maxEnd = n - 12;
      let cursor = minStart;
      while (cursor + 5 < maxEnd && foundWindows.length < maxTunnels) {
        const mid = cursor + 2;
        let straight = true;
        for (let k = cursor; k <= cursor + 5; k++) {
          const spk = samples[k];
          if (Math.abs(spk.curvature) > 0.0056 || spk.y - this.trackTerrain.getHeightAt(spk.x, spk.z) > 2.2) {
            straight = false;
            break;
          }
          // Ensure no nearby track loop crosses within archRadius + 9m
          const spMid = samples[mid];
          if (k === mid) {
            let tooClose = false;
            for (let j = 0; j < n; j += 2) {
              if (Math.abs(j - mid) < 12) continue;
              const d = Math.hypot(spMid.x - samples[j].x, spMid.z - samples[j].z);
              if (d < archRadius + 24) {
                tooClose = true;
                break;
              }
            }
            if (tooClose) {
              straight = false;
              break;
            }
          }
        }
        if (straight) {
          foundWindows.push([cursor, cursor + 5]);
          cursor += Math.max(18, Math.floor(n / 3));
        } else {
          cursor += 3;
        }
      }

      for (const [tStart, tEnd] of foundWindows) {
        for (let k = Math.max(0, tStart - 1); k <= Math.min(n - 1, tEnd + 1); k++) {
          tunnelSampleSet.add(k);
        }
        for (let k = tStart; k < tEnd; k++) {
          const a = samples[k];
          const b = samples[k + 1];
          const segDx = b.x - a.x;
          const segDy = b.y - a.y;
          const segDz = b.z - a.z;
          const segLen = Math.hypot(segDx, segDy, segDz) + 0.85;
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          const yaw = Math.atan2(segDx, segDz);
          const slopePitch = -Math.asin(Math.max(-0.5, Math.min(0.5, segDy / Math.max(0.1, segLen))));

          const segGrp = new THREE.Group();
          segGrp.position.set(mx, my - 0.1, mz);
          segGrp.rotation.order = 'YXZ';
          segGrp.rotation.y = yaw;
          segGrp.rotation.x = slopePitch;

          // Arch concrete vault aligned along Z
          const archGeo = new THREE.CylinderGeometry(archRadius, archRadius, segLen, 18, 1, true, 0, Math.PI);
          archGeo.rotateX(Math.PI / 2);
          archGeo.rotateZ(Math.PI / 2);
          const archMesh = new THREE.Mesh(archGeo, tunnelConcreteMat);
          archMesh.scale.set(1, 0.82, 1);
          segGrp.add(archMesh);

          // Warm amber ceiling light fixture strip
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, segLen * 0.65), tunnelLampMat);
          strip.position.set(0, archRadius * 0.82 - 0.35, 0);
          segGrp.add(strip);

          // Rocky hillside earth/cliff flanking outside the tunnel sides & crown
          if (k === tStart || k === tEnd - 1) {
            const portalGeo = new THREE.TorusGeometry(archRadius, 0.72, 10, 22, Math.PI);
            const portal = new THREE.Mesh(portalGeo, portalRingMat);
            portal.position.set(0, 0, k === tStart ? -segLen * 0.48 : segLen * 0.48);
            portal.scale.set(1, 0.82, 1);
            segGrp.add(portal);
          }

          // Flanking rock shoulders kept cleanly outside the tunnel vault so road stays unobstructed
          for (const side of [-1, 1]) {
            const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(archRadius * 0.58, 1), tunnelHillMat);
            mound.position.set(side * (archRadius * 1.92), archRadius * 0.34, 0);
            mound.scale.set(1.0, 1.05, segLen * 0.08);
            segGrp.add(mound);
          }

          this.trackGroup.add(segGrp);
        }
      }
    }

    // 5. Start/Finish Checkered Line & Overhead Gantry
    const sp0 = samples[0];
    const yaw0 = Math.atan2(sp0.tx, sp0.tz);

    const gantry = new THREE.Group();
    gantry.position.set(sp0.x, sp0.y, sp0.z);
    gantry.rotation.y = yaw0;

    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(track.roadWidth, 3.6),
      new THREE.MeshStandardMaterial({
        map: this.textures.startLineMap,
        roughness: 0.75,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    startLine.rotation.x = -Math.PI / 2;
    startLine.position.set(0, 0.085, 0);
    gantry.add(startLine);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.7, roughness: 0.35 });
    const gSpan = track.roadWidth + 4.8;
    const postGeo = new THREE.BoxGeometry(0.9, 8.2, 0.9);
    const pL = new THREE.Mesh(postGeo, poleMat);
    pL.position.set(-gSpan * 0.5, 4.1, 0);
    const pR = new THREE.Mesh(postGeo, poleMat);
    pR.position.set(gSpan * 0.5, 4.1, 0);
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(gSpan + 1.2, 1.9, 1.0),
      new THREE.MeshStandardMaterial({ map: this.textures.gantryMap, roughness: 0.45, metalness: 0.25 })
    );
    beam.position.set(0, 7.6, 0);
    gantry.add(pL, pR, beam);

    // Grandstand beside start straight
    const stand = new THREE.Group();
    stand.position.set(gSpan * 0.5 + 11, 0, -6);
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(11, 6.2, 34),
      new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.75 })
    );
    base.position.y = 3.1;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(13.5, 0.6, 36),
      new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.45, metalness: 0.2 })
    );
    roof.position.set(-0.6, 8.6, 0);
    roof.rotation.z = -0.1;
    const tierColL = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 8.6, 0.6),
      poleMat
    );
    tierColL.position.set(4.5, 4.3, -15);
    const tierColR = tierColL.clone();
    tierColR.position.z = 15;
    stand.add(base, roof, tierColL, tierColR);
    gantry.add(stand);

    // Pit Building, Garage Bays & Race Control Tower opposite Grandstand
    const pitGroup = new THREE.Group();
    pitGroup.position.set(-(gSpan * 0.5 + 11.5), 0, -4);
    const pitBody = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 6.2, 36),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.facadeMap,
        normalMap: this.textures.facadeNormalMap,
        roughness: 0.82,
      })
    );
    pitBody.position.y = 3.1;
    const pitCanopy = new THREE.Mesh(
      new THREE.BoxGeometry(13.2, 0.55, 38),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.48, metalness: 0.45 })
    );
    pitCanopy.position.set(1.2, 6.3, 0);
    // Garage bay shutters facing the track
    const bayMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.65 });
    for (let bi = -2; bi <= 2; bi++) {
      const bay = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.3, 5.2), bayMat);
      bay.position.set(5.32, 1.65, bi * 6.8);
      pitGroup.add(bay);
    }
    // Race Control Tower rising above pit building
    const ctrlTower = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 13.5, 8.2),
      new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.72 })
    );
    ctrlTower.position.set(-0.8, 12.2, -11);
    const ctrlGlass = new THREE.Mesh(
      new THREE.BoxGeometry(7.8, 2.8, 8.8),
      new THREE.MeshPhysicalMaterial({
        color: 0x0f172a,
        roughness: 0.06,
        metalness: 0.5,
        clearcoat: 1.0,
        envMapIntensity: 1.8,
      })
    );
    ctrlGlass.position.set(-0.8, 16.5, -11);
    pitGroup.add(pitBody, pitCanopy, ctrlTower, ctrlGlass);
    gantry.add(pitGroup);

    this.trackGroup.add(gantry);

    // 5b. Tire Barrier Stacks at sharp corners + Motorsport Sponsor Billboards along straights
    const tireBarrierCoords: Array<[number, number, number]> = [];
    const sponsorCoords: Array<[number, number, number]> = [];
    for (let i = 0; i < n; i += 3) {
      const sp = samples[i];
      const curv = Math.abs(sp.curvature);
      if (curv > 0.0072) {
        const outside = sp.curvature > 0 ? -1 : 1;
        const dist = railOff - 0.85;
        tireBarrierCoords.push([
          sp.x + sp.rx * outside * dist,
          sp.y,
          sp.z + sp.rz * outside * dist,
        ]);
      } else if (i % 15 === 0) {
        const side = (i / 15) % 2 === 0 ? 1 : -1;
        const dist = railOff + 1.1;
        sponsorCoords.push([
          sp.x + sp.rx * side * dist,
          sp.y + 1.35,
          sp.z + sp.rz * side * dist,
        ]);
        // Store yaw encoded safely by recomputing below
      }
    }
    if (tireBarrierCoords.length > 0) {
      const tireGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.95, 10);
      const tireMat = new THREE.MeshStandardMaterial({
        color: 0x18181b,
        normalMap: this.textures.tireNormalMap,
        roughness: 0.9,
      });
      const tireInst = new THREE.InstancedMesh(tireGeo, tireMat, tireBarrierCoords.length);
      tireBarrierCoords.forEach(([tx, ty, tz], idx) => {
        _dummy.position.set(tx, ty + 0.48, tz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        tireInst.setMatrixAt(idx, _dummy.matrix);
      });
      tireInst.computeBoundingSphere();
      this.trackGroup.add(tireInst);
    }
    if (sponsorCoords.length > 0) {
      const boardGeo = new THREE.BoxGeometry(0.28, 1.85, 8.6);
      const boardMat = new THREE.MeshStandardMaterial({
        map: this.textures.sponsorBoardMap,
        roughness: 0.55,
        metalness: 0.15,
      });
      const boardInst = new THREE.InstancedMesh(boardGeo, boardMat, sponsorCoords.length);
      let bIdx = 0;
      for (let i = 0; i < n && bIdx < sponsorCoords.length; i += 15) {
        const sp = samples[i];
        if (Math.abs(sp.curvature) > 0.0072) continue;
        const [bx, by, bz] = sponsorCoords[bIdx];
        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        boardInst.setMatrixAt(bIdx++, _dummy.matrix);
      }
      boardInst.count = bIdx;
      boardInst.computeBoundingSphere();
      this.trackGroup.add(boardInst);
    }

    // 5c. Vivid Yellow & Black Chevron Curve Warning Signs along corners
    const chevronSamples: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let i = 0; i < n; i += 2) {
      if (tunnelSampleSet.has(i)) continue;
      const sp = samples[i];
      if (Math.abs(sp.curvature) <= 0.0046) continue;
      const outside = sp.curvature > 0 ? -1 : 1;
      const dist = railOff + 0.65;
      chevronSamples.push({
        x: sp.x + sp.rx * outside * dist,
        y: sp.y,
        z: sp.z + sp.rz * outside * dist,
        yaw: Math.atan2(-sp.tx, -sp.tz),
      });
    }
    if (chevronSamples.length > 0) {
      const postGeo = new THREE.BoxGeometry(0.11, 1.85, 0.11);
      const boardGeo = new THREE.BoxGeometry(1.75, 0.92, 0.09);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.8 });
      const plateMat = new THREE.MeshStandardMaterial({
        map: this.textures.chevronSignMap,
        roughness: 0.35,
        metalness: 0.15,
      });

      const posts = new THREE.InstancedMesh(postGeo, postMat, chevronSamples.length);
      const plates = new THREE.InstancedMesh(boardGeo, plateMat, chevronSamples.length);

      chevronSamples.forEach((c, idx) => {
        _dummy.position.set(c.x, c.y + 0.92, c.z);
        _dummy.rotation.set(0, c.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        posts.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(c.x, c.y + 1.82, c.z);
        _dummy.rotation.set(0, c.yaw, 0);
        _dummy.updateMatrix();
        plates.setMatrixAt(idx, _dummy.matrix);
      });
      posts.computeBoundingSphere();
      plates.computeBoundingSphere();
      this.trackGroup.add(posts, plates);
    }

    // 5d. Tall Red & Yellow/Black Checkered "RACING" Feather Banners (favoring left lakeside)
    const bannerCoords: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const banStride = Math.max(6, Math.floor(n / 26));
    for (let i = 2; i < n - 3; i += banStride) {
      if (tunnelSampleSet.has(i)) continue;
      const sp = samples[i];
      const side = i < 20 ? -1 : (Math.floor(i / banStride) % 3 === 0 ? 1 : -1);
      const dist = railOff + 0.92;
      const bx = sp.x + sp.rx * side * dist;
      const bz = sp.z + sp.rz * side * dist;
      if (s.queryClosest(bx, bz).absOffset < s.barrierHalfWidth + 0.35) continue;
      bannerCoords.push({
        x: bx,
        y: sp.y,
        z: bz,
        yaw: Math.atan2(-sp.tx, -sp.tz),
      });
    }
    if (bannerCoords.length > 0) {
      const flagPoleGeo = new THREE.CylinderGeometry(0.05, 0.08, 4.9, 7);
      const flagClothGeo = new THREE.PlaneGeometry(1.15, 3.85);
      const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.35 });
      const flagClothMat = new THREE.MeshStandardMaterial({
        map: this.textures.racingBannerMap,
        roughness: 0.58,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });
      const bPoles = new THREE.InstancedMesh(flagPoleGeo, flagPoleMat, bannerCoords.length);
      const bCloths = new THREE.InstancedMesh(flagClothGeo, flagClothMat, bannerCoords.length);
      bannerCoords.forEach((b, idx) => {
        _dummy.position.set(b.x, b.y + 2.45, b.z);
        _dummy.rotation.set(0, b.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        bPoles.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(b.x, b.y + 2.95, b.z);
        _dummy.rotation.set(0, b.yaw + 0.14, 0);
        _dummy.updateMatrix();
        bCloths.setMatrixAt(idx, _dummy.matrix);
      });
      bPoles.computeBoundingSphere();
      bCloths.computeBoundingSphere();
      this.trackGroup.add(bPoles, bCloths);
    }

    // 6. Trackside Floodlight Poles with HDR emissive glow & single-draw-call Volumetric Beam Cones
    this.lampBulbsMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e1,
      emissive: 0xffdc92,
      emissiveIntensity: 0.15,
      toneMapped: false,
    });
    const lampStride = Math.max(12, Math.floor(n / 18));
    const lampPoleGeo = new THREE.CylinderGeometry(0.14, 0.22, 9.5, 8);
    const lampHeadGeo = new THREE.BoxGeometry(1.6, 0.42, 0.65);
    const poleCount = Math.ceil(n / lampStride);
    const lampPoles = new THREE.InstancedMesh(lampPoleGeo, poleMat, poleCount);
    const lampHeads = new THREE.InstancedMesh(lampHeadGeo, this.lampBulbsMat, poleCount);
    const lampBeamCoords: Array<{ x: number; y: number; z: number }> = [];
    let li = 0;
    for (let i = 0; i < n && li < poleCount; i += lampStride) {
      if (tunnelSampleSet.has(i)) continue;
      const sp = samples[i];
      const side = li % 2 === 0 ? 1 : -1;
      const dist = railOff + 2.8;
      const lx = sp.x + sp.rx * side * dist;
      const lz = sp.z + sp.rz * side * dist;
      _dummy.position.set(lx, sp.y + 4.7, lz);
      _dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      lampPoles.setMatrixAt(li, _dummy.matrix);

      const hx = sp.x + sp.rx * side * (dist - 1.0);
      const hz = sp.z + sp.rz * side * (dist - 1.0);
      _dummy.position.set(hx, sp.y + 9.4, hz);
      _dummy.updateMatrix();
      lampHeads.setMatrixAt(li, _dummy.matrix);
      lampBeamCoords.push({ x: hx, y: sp.y + 9.2, z: hz });

      // Limit real point lights by quality preset to keep fragment shaders fast on mobile
      const maxFlood =
        this.isSoftwareGl || this.graphics.quality === 'low'
          ? 0
          : this.graphics.quality === 'medium'
            ? 2
            : this.graphics.quality === 'high'
              ? 4
              : 6;
      if (li % 4 === 0 && this.floodLights.length < maxFlood) {
        const pl = new THREE.PointLight(0xffebc2, 0, 52, 1.5);
        pl.position.set(lx, sp.y + 9.0, lz);
        this.trackGroup.add(pl);
        this.floodLights.push(pl);
      }
      li++;
    }
    lampPoles.count = li;
    lampHeads.count = li;
    lampPoles.computeBoundingSphere();
    lampHeads.computeBoundingSphere();
    this.trackGroup.add(lampPoles, lampHeads);

    this.trackLampBeams = createInstancedStreetlightCones(lampBeamCoords, 9.0, 5.2);
    this.trackGroup.add(this.trackLampBeams.mesh);
  }

  /**
   * Non-blocking progressive track loader that yields between heavy geometry,
   * environment, and AI stages so UI animations and Cancel controls stay responsive.
   */
  public async loadTrackAsync(
    track: TrackDefinition,
    options?: {
      signal?: AbortSignal;
      onStage?: (
        stage: 'track' | 'environment' | 'prepare',
        progress01: number,
        label: string,
        completed?: number,
        total?: number
      ) => void;
    }
  ): Promise<void> {
    const signal = options?.signal;
    const onStage = options?.onStage;
    this.sampler = buildTrackSampler(track);
    this.finishReported = false;
    this.touchControls = {};
    this.pauseRenderDirty = true;
    this.inOpenWorld = false;
    this.clearTrackGroup();
    this.activeLoadToken++;
    const loadToken = this.activeLoadToken;

    onStage?.('track', 0.15, `Preparing ${track.name} textures & surface...`, 1, 6);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) throw new DOMException('Loading aborted', 'AbortError');

    const biome = BIOME_META[track.biome];
    this.textures = createProceduralTextures(
      this.maxAnisotropy,
      biome.roadBase,
      biome.groundHex,
      biome.secondaryHex,
      this.graphics.textureQuality === 'high'
    );

    if (track.modelUrl && track.modelFormat) {
      onStage?.('track', 0.5, `Streaming 3D model for ${track.name}...`, 2, 6);
      await this.loadCustom3dModelTrack(track, loadToken, true);
      if (this.activeLoadToken !== loadToken || signal?.aborted) {
        this.clearTrackGroup();
        throw new DOMException('Loading aborted', 'AbortError');
      }
      onStage?.('environment', 1, 'Custom 3D environment mounted', 5, 6);
      onStage?.('prepare', 1, 'Track ready!', 6, 6);
      await this.yieldUiFrame(signal);
      return;
    }

    const s = this.sampler;
    const samples = s.samples;
    const n = samples.length;
    const hw = s.roadHalfWidth;
    const shoulderW = s.shoulderWidth;

    const pts = track.points;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxZ - minZ);
    const pad = 7;
    const viewW = 100 - pad * 2;
    const viewH = 64 - pad * 2;
    const mScale = Math.min(viewW / bw, viewH / bh);
    this.cachedMapBounds = {
      minX,
      minZ,
      scale: mScale,
      ox: pad + (viewW - bw * mScale) * 0.5,
      oz: pad + (viewH - bh * mScale) * 0.5,
    };

    onStage?.('track', 0.45, `Sculpting ${biome.label} terrain & horizon...`, 2, 6);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    const terrainSize = Math.max(2400, s.bounds.radius * 4.8);
    const aoEnabled = this.graphics.ambientOcclusion ?? true;
    const terrainSegs =
      this.graphics.quality === 'low'
        ? 64
        : this.graphics.quality === 'medium'
          ? 80
          : this.graphics.quality === 'high'
            ? 104
            : 128;
    let terSeed = 42;
    for (let ci = 0; ci < track.name.length; ci++) {
      terSeed = (terSeed * 31 + track.name.charCodeAt(ci)) % 9973;
    }
    this.trackTerrain = buildProceduralTrackTerrain({
      samples,
      bounds: s.bounds,
      barrierHalfWidth: s.barrierHalfWidth,
      biome: track.biome,
      textures: this.textures,
      aoEnabled,
      segments: terrainSegs,
      seed: terSeed,
    });
    this.terrainMat = this.trackTerrain.material;
    this.trackGroup.add(this.trackTerrain.mesh);
    this.vfx.setBiome(track.biome);

    const mtnSegs = this.graphics.quality === 'low' ? 64 : this.graphics.quality === 'medium' ? 96 : 128;
    this.trackMountains = createDistantMountainRing(
      Math.max(540, s.bounds.radius * 1.38),
      Math.max(920, s.bounds.radius * 2.18),
      track.biome === 'alpine' ? 245 : track.biome === 'desert' ? 148 : 168,
      track.biome,
      this.textures,
      mtnSegs
    );
    const mtnMat = this.trackMountains.mesh.material as THREE.MeshStandardMaterial;
    if ('aoMapIntensity' in mtnMat) mtnMat.aoMapIntensity = aoEnabled ? 0.62 : 0;
    this.trackMountains.mesh.position.set(s.bounds.centerX, 0, s.bounds.centerZ);
    this.trackGroup.add(this.trackMountains.mesh);

    if (track.biome === 'coastal' && biome.waterColor) {
      this.trackOcean = createAnimatedWaterSurface(
        terrainSize * 1.35,
        terrainSize * 1.35,
        0.95,
        0x1d88b8,
        new THREE.Color(biome.waterColor).getHex()
      );
      this.trackOcean.mesh.position.set(s.bounds.centerX + s.bounds.radius * 0.95, -0.16, s.bounds.centerZ);
      this.trackGroup.add(this.trackOcean.mesh);
    }
    if (this.trackTerrain.riverCenter) {
      const rc = this.trackTerrain.riverCenter;
      this.trackRiver = createAnimatedWaterSurface(rc.width, rc.length, 0.72, 0x269de6, 0x0b5299);
      this.trackRiver.mesh.position.set(rc.x, rc.waterY, rc.z);
      this.trackRiver.mesh.rotation.y = rc.angle;
      this.trackGroup.add(this.trackRiver.mesh);
    }

    onStage?.('track', 0.8, 'Constructing asphalt ribbon, kerbs & guardrails...', 3, 6);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    // Build road, kerbs, guardrails, bridge piers, tunnels, gantry, and floodlights using existing faithful builders
    const roadPos: number[] = [];
    const roadUv: number[] = [];
    const roadIdx: number[] = [];
    const shPos: number[] = [];
    const shIdx: number[] = [];

    for (let i = 0; i <= n; i++) {
      const sp = samples[i % n];
      const uLen = (i === n ? s.totalLength : sp.dist) / 8.5;
      const bankLift = Math.sin(sp.bank) * hw * 0.45;
      roadPos.push(
        sp.x - sp.rx * hw,
        sp.y - bankLift + 0.05,
        sp.z - sp.rz * hw,
        sp.x + sp.rx * hw,
        sp.y + bankLift + 0.05,
        sp.z + sp.rz * hw
      );
      roadUv.push(0, uLen, 1, uLen);
      const outer = hw + shoulderW + 2.2;
      shPos.push(
        sp.x - sp.rx * outer,
        sp.y - 0.55,
        sp.z - sp.rz * outer,
        sp.x - sp.rx * (hw + 0.2),
        sp.y - bankLift - 0.04,
        sp.z - sp.rz * (hw + 0.2),
        sp.x + sp.rx * (hw + 0.2),
        sp.y + bankLift - 0.04,
        sp.z + sp.rz * (hw + 0.2),
        sp.x + sp.rx * outer,
        sp.y - 0.55,
        sp.z + sp.rz * outer
      );
      if (i < n) {
        const b = i * 2;
        roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        const sb = i * 4;
        shIdx.push(sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4);
        shIdx.push(sb + 1, sb + 2, sb + 5, sb + 2, sb + 6, sb + 5);
        shIdx.push(sb + 2, sb + 3, sb + 6, sb + 3, sb + 7, sb + 6);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
    roadGeo.setIndex(roadIdx);
    roadGeo.computeVertexNormals();
    this.roadMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.asphaltMap,
      normalMap: this.textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: this.textures.asphaltRoughness,
      aoMap: this.textures.asphaltAoMap,
      aoMapIntensity: (this.graphics.ambientOcclusion ?? true) ? 0.95 : 0,
      roughness: 0.78,
      metalness: 0.08,
      clearcoat: 0.08,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const roadUniforms = createWetRoadUniforms();
    this.roadShaderUniforms = roadUniforms;
    attachWetRoadShader(this.roadMat, roadUniforms);
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    this.trackGroup.add(roadMesh);

    const shGeo = new THREE.BufferGeometry();
    shGeo.setAttribute('position', new THREE.Float32BufferAttribute(shPos, 3));
    shGeo.setIndex(shIdx);
    shGeo.computeVertexNormals();
    const shMesh = new THREE.Mesh(
      shGeo,
      new THREE.MeshStandardMaterial({
        color: track.biome === 'desert' ? 0x9c6d49 : track.biome === 'metro' ? 0x3b4048 : 0x5d5a52,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    shMesh.receiveShadow = true;
    this.trackGroup.add(shMesh);

    this.buildTrackHardwareAndStructures(track);

    onStage?.('environment', 0.45, `Planting ${biome.label} forests, buildings & roadside details...`, 4, 6);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    this.populateBiomeProps(track, this.trackTerrain.getHeightAt);

    onStage?.('prepare', 0.5, 'Positioning grid, AI rivals & warming shaders...', 5, 6);
    await this.yieldUiFrame(signal);
    if (this.activeLoadToken !== loadToken) {
      this.clearTrackGroup();
      throw new DOMException('Loading aborted', 'AbortError');
    }

    this.playerPhysics.resetToGrid(this.sampler, 0);
    this.syncRenderPoseFromPhysics();
    this.rebuildAiCars();
    this.applyWeatherVisuals();
    this.warmUpShaders();
    await this.yieldUiFrame(signal);
    onStage?.('prepare', 1, 'Track and racers ready!', 6, 6);
  }

  private async loadCustom3dModelTrack(track: TrackDefinition, loadToken: number, throwOnError = false): Promise<void> {
    const biome = BIOME_META[track.biome];
    const terrainSize = 2600;
    const terGeo = new THREE.PlaneGeometry(terrainSize, terrainSize);
    terGeo.rotateX(-Math.PI / 2);
    this.terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures?.terrainMap || null,
      normalMap: this.textures?.terrainNormalMap || null,
      roughnessMap: this.textures?.terrainRoughnessMap || null,
      aoMap: this.textures?.terrainAoMap || null,
      color: new THREE.Color(biome.groundHex),
      roughness: 0.92,
    });
    const terrain = new THREE.Mesh(terGeo, this.terrainMat);
    terrain.position.y = -0.35;
    terrain.receiveShadow = true;
    this.trackGroup.add(terrain);
    this.clearAiCars();

    const mountObject = (rawObj: THREE.Object3D) => {
      if (this.disposed || this.activeLoadToken !== loadToken) return;

      const box = new THREE.Box3().setFromObject(rawObj);
      const size = box.getSize(new THREE.Vector3());
      const maxHoriz = Math.max(size.x, size.z, 1);

      // Auto-scale imported tracks to comfortable motorsport scale (~360m span) times user multiplier
      const autoScale = (maxHoriz < 90 || maxHoriz > 900 ? 360 / maxHoriz : 1) * (track.modelScale ?? 1);
      rawObj.scale.setScalar(autoScale);

      const scaledBox = new THREE.Box3().setFromObject(rawObj);
      const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
      rawObj.position.set(
        rawObj.position.x - scaledCenter.x,
        rawObj.position.y - scaledBox.min.y,
        rawObj.position.z - scaledCenter.z
      );

      const trackAniso = Math.max(
        1,
        Math.min(this.maxAnisotropy, this.graphics.anisotropyLevel ?? this.maxAnisotropy)
      );
      environmentRealismManager.enhanceEnvironmentObject(
        {
          id: track.id,
          name: track.name,
          kind: 'track',
          format: (track.modelFormat ?? 'glb') as 'glb' | 'gltf' | 'obj' | 'stl',
          url: track.modelUrl,
          sourceLabel: 'Custom 3D Track',
        },
        rawObj,
        {
          cloneMaterials: true,
          persistReport: true,
          castShadow: !this.isSoftwareGl,
          receiveShadow: true,
          maxAnisotropy: trackAniso,
        }
      );

      const finalBox = new THREE.Box3().setFromObject(rawObj);
      const finalSize = finalBox.getSize(new THREE.Vector3());
      this.modelBoundsRadius = Math.max(180, Math.max(finalSize.x, finalSize.z) * 0.55);

      const wrapper = new THREE.Group();
      wrapper.add(rawObj);
      this.bvhAcceleratedMeshes = enableBvhAcceleration(rawObj);
      this.customModelGroup = wrapper;
      this.trackGroup.add(wrapper);

      // Place car cleanly on the model surface near center
      this.playerPhysics.x = 0;
      this.playerPhysics.z = 0;
      this.playerPhysics.vx = 0;
      this.playerPhysics.vz = 0;
      this.playerPhysics.y = Math.min(20, finalBox.max.y * 0.15) + 0.25;
      this.modelRayOrigin.set(0, finalBox.max.y + 50, 0);
      this.modelRaycaster.set(this.modelRayOrigin, this.modelRayDown);
      const hits = this.modelRaycaster.intersectObject(wrapper, true);
      if (hits.length > 0) {
        this.playerPhysics.y = hits[0].point.y + 0.12;
      }
      this.applyWeatherVisuals();
      this.syncRenderPoseFromPhysics();
      this.warmUpShaders();
    };

    try {
      const rawUrl = track.modelUrl!;
      const url = (await getCachedAssetBlobUrl(rawUrl)) || rawUrl;
      if (track.modelFormat === 'glb' || track.modelFormat === 'gltf') {
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        const draco = new DRACOLoader();
        draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
        loader.setDRACOLoader(draco);
        try {
          const gltf = await loader.loadAsync(url);
          mountObject(gltf.scene);
        } finally {
          draco.dispose();
        }
      } else if (track.modelFormat === 'obj') {
        const loader = new OBJLoader();
        const obj = await loader.loadAsync(url);
        obj.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            (c as THREE.Mesh).material = new THREE.MeshStandardMaterial({
              color: 0x71717a,
              roughness: 0.78,
              metalness: 0.12,
            });
          }
        });
        mountObject(obj);
      } else if (track.modelFormat === 'stl') {
        const loader = new STLLoader();
        const geo = await loader.loadAsync(url);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({
            color: 0x8a8f99,
            roughness: 0.76,
            metalness: 0.14,
          })
        );
        mountObject(mesh);
      }
    } catch (err) {
      environmentRealismManager.markError(
        {
          id: track.id,
          name: track.name,
          kind: 'track',
          format: (track.modelFormat ?? 'glb') as 'glb' | 'gltf' | 'obj' | 'stl',
          url: track.modelUrl,
          sourceLabel: 'Custom 3D Track',
        },
        err instanceof Error ? err.message : 'Failed to mount 3D track model.'
      );
      console.error('Failed to mount 3D track model:', err);
      if (throwOnError) {
        throw err instanceof Error ? err : new Error('Failed to load 3D track model.');
      }
    }
    this.applyWeatherVisuals();
  }

  private populateBiomeProps(
    track: TrackDefinition,
    getHeightAt: (x: number, z: number) => number
  ): void {
    const biome = BIOME_META[track.biome];
    const s = this.sampler;
    const samples = s.samples;
    const isMetro = track.biome === 'metro';
    const isDesert = track.biome === 'desert';
    const isAlpine = track.biome === 'alpine';
    const isCoastal = track.biome === 'coastal';
    const isForest = track.biome === 'forest';
    const q = this.graphics.quality;

    const treeList: TreePlacement[] = [];
    const bushList: Array<{ x: number; z: number; y?: number; scale: number; rot: number; tint?: number }> = [];
    const grassList: Array<{ x: number; z: number; y?: number; scale: number; rot: number }> = [];
    const houseList: HousePlacement[] = [];
    const rockMatrices: THREE.Matrix4[] = [];
    const anchors: PropAnchorMap = { tree: [], house: [], shop: [], banner: [] };

    // Deterministic seeded scatter outside the barrier corridor
    let seed = track.name.length * 1337 + track.turns * 401;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const envDet = this.graphics.environmentDetail ?? 'high';
    const envScale = envDet === 'low' ? 0.58 : envDet === 'medium' ? 0.82 : 1.08;
    const baseTreeCap =
      q === 'low' ? 95 : q === 'medium' ? 180 : q === 'high' ? 290 : 410;
    const treeCap = Math.max(48, Math.round(baseTreeCap * envScale));
    const count = isMetro
      ? (q === 'low' ? 65 : Math.round(108 * envScale))
      : isForest
        ? treeCap
        : Math.round(treeCap * 0.8);
    const minClear = s.barrierHalfWidth + 11.5;
    const river = this.trackTerrain?.riverCenter || null;

    const isInsideWater = (wx: number, wz: number, hy: number) =>
      Boolean(river && hy < river.waterY + 0.35) || (isCoastal && hy < -0.15);

    for (let i = 0; i < count; i++) {
      const sp = samples[Math.floor(rand() * samples.length)];
      const side = rand() > 0.5 ? 1 : -1;
      const dist = minClear + rand() * 165;
      const px = sp.x + sp.rx * side * dist;
      const pz = sp.z + sp.rz * side * dist;

      // Ensure prop doesn't overlap another loop section of road
      const check = s.queryClosest(px, pz);
      if (check.absOffset < minClear) continue;
      const py = getHeightAt(px, pz);

      if (isMetro) {
        // City skyline tower
        const w = 14 + rand() * 18;
        const d = 14 + rand() * 18;
        const h = 24 + rand() * 88;
        _dummy.position.set(px, py + h * 0.5 - 0.3, pz);
        _dummy.rotation.set(0, rand() * Math.PI * 0.5, 0);
        _dummy.scale.set(w, h, d);
        _dummy.updateMatrix();
        rockMatrices.push(_dummy.matrix.clone());
      } else if (isDesert) {
        const sc = 4.5 + rand() * 14;
        if (check.absOffset >= s.barrierHalfWidth + sc * 1.65 + 4.0) {
          _dummy.position.set(px, py + sc * 0.38 - 0.3, pz);
          _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          _dummy.scale.set(sc * 1.45, sc * (0.9 + rand() * 1.2), sc * 1.15);
          _dummy.updateMatrix();
          rockMatrices.push(_dummy.matrix.clone());
        }
        if (i % 7 === 0 && treeList.length < 36) {
          treeList.push({
            x: px,
            y: py - 0.12,
            z: pz,
            scale: 0.9 + rand() * 0.55,
            rot: rand() * Math.PI * 2,
            species: 'palm',
          });
        }
      } else {
        if (!isInsideWater(px, pz, py) && treeList.length < treeCap) {
          const species: TreePlacement['species'] = isCoastal
            ? (rand() < 0.72 ? 'palm' : 'broadleaf')
            : isAlpine
              ? 'conifer'
              : isForest
                ? (rand() < 0.45 ? 'conifer' : 'broadleaf')
                : (rand() < 0.3 ? 'conifer' : 'broadleaf');
          treeList.push({
            x: px,
            y: py - 0.15,
            z: pz,
            scale: 0.85 + rand() * 0.7,
            rot: rand() * Math.PI * 2,
            species,
          });
          if (i % 2 === 0 && bushList.length < 220) {
            bushList.push({
              x: px + (rand() - 0.5) * 6,
              y: py - 0.1,
              z: pz + (rand() - 0.5) * 6,
              scale: 0.75 + rand() * 0.8,
              rot: rand() * Math.PI * 2,
            });
          }
        }
        // Keep Admin GLB tree anchors available outside road
        if (anchors.tree.length < 90) {
          anchors.tree.push({
            x: px,
            y: py - 0.15,
            z: pz,
            yaw: rand() * Math.PI * 2,
            scaleMul: 0.85 + rand() * 0.6,
          });
        }
        if (isAlpine && i % 4 === 0) {
          const rs = 6 + rand() * 14;
          const rxp = px + (rand() - 0.5) * 18;
          const rzp = pz + (rand() - 0.5) * 18;
          if (s.queryClosest(rxp, rzp).absOffset >= s.barrierHalfWidth + rs * 1.65 + 4.0) {
            const ryp = getHeightAt(rxp, rzp);
            _dummy.position.set(rxp, ryp + rs * 0.38 - 0.3, rzp);
            _dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
            _dummy.scale.set(rs * 1.45, rs * 1.55, rs * 1.3);
            _dummy.updateMatrix();
            rockMatrices.push(_dummy.matrix.clone());
          }
        }
      }
    }

    // Add realistic houses/villas/chalets + anchors along scenic circuits
    const wallPalette = isCoastal
      ? [0xf8fafc, 0xfef3c7, 0xf1f5f9, 0xe0f2fe]
      : isAlpine
        ? [0xd6c7b2, 0xc2b29b, 0xe7e5e4, 0xb8a38c]
        : [0xe7e5e4, 0xf1f5f9, 0xd6d3d1, 0xfef2f2];
    const roofPalette = isCoastal
      ? [0xc2410c, 0xb45309, 0x9a3412]
      : isAlpine
        ? [0x334155, 0x1e293b, 0x451a03]
        : [0x7f1d1d, 0x475569, 0x9a3412];
    const maxHouses =
      isMetro || isDesert
        ? 0
        : q === 'low'
          ? 14
          : q === 'medium'
            ? 24
            : 36;

    const propStride = Math.max(8, Math.floor(samples.length / 28));
    for (let i = 0; i < samples.length; i += propStride) {
      const sp = samples[i];
      const side = (i / propStride) % 2 === 0 ? 1 : -1;
      const bannerDist = s.barrierHalfWidth + 3.2;
      const bx = sp.x + sp.rx * side * bannerDist;
      const bz = sp.z + sp.rz * side * bannerDist;
      if (anchors.banner.length < 22 && s.queryClosest(bx, bz).absOffset >= s.barrierHalfWidth + 2.2) {
        anchors.banner.push({
          x: bx,
          y: getHeightAt(bx, bz),
          z: bz,
          yaw: Math.atan2(-sp.rx * side, -sp.rz * side),
          scaleMul: 1.0,
        });
      }
      const bldDist = s.barrierHalfWidth + 17 + rand() * 14;
      const lx = sp.x - sp.rx * side * bldDist;
      const lz = sp.z - sp.rz * side * bldDist;
      if (s.queryClosest(lx, lz).absOffset >= s.barrierHalfWidth + 13) {
        const ly = getHeightAt(lx, lz);
        const yaw = Math.atan2(sp.rx * side, sp.rz * side);
        if ((i / propStride) % 3 === 0 && anchors.shop.length < 16) {
          anchors.shop.push({ x: lx, y: ly - 0.1, z: lz, yaw, scaleMul: 1.0 });
        } else if (anchors.house.length < 18) {
          anchors.house.push({ x: lx, y: ly - 0.1, z: lz, yaw, scaleMul: 0.92 + rand() * 0.18 });
        }
        if (houseList.length < maxHouses && !isInsideWater(lx, lz, ly)) {
          houseList.push({
            x: lx,
            y: ly,
            z: lz,
            yaw,
            w: 7.5 + rand() * 5.2,
            h: 4.4 + rand() * 3.8,
            d: 6.8 + rand() * 4.4,
            wallTint: wallPalette[Math.floor(rand() * wallPalette.length)],
            roofTint: roofPalette[Math.floor(rand() * roofPalette.length)],
          });
        }
      }
    }
    this.propAnchors = anchors;
    this.rebuildWorldProps();

    // Add natural roadside grass tufts along circuit shoulders (non-desert)
    if (!isDesert) {
      const grassStride = q === 'low' ? 7 : q === 'medium' ? 5 : 3;
      for (let i = 0; i < samples.length; i += grassStride) {
        const sp = samples[i];
        for (const side of [-1, 1]) {
          const dist = s.roadHalfWidth + s.shoulderWidth + 0.9 + rand() * 3.5;
          const gx = sp.x + sp.rx * side * dist;
          const gz = sp.z + sp.rz * side * dist;
          if (s.queryClosest(gx, gz).absOffset < s.roadHalfWidth + s.shoulderWidth + 0.6) continue;
          grassList.push({
            x: gx,
            z: gz,
            y: getHeightAt(gx, gz) - 0.08,
            scale: 0.8 + rand() * 0.65,
            rot: rand() * Math.PI,
          });
        }
      }
    }

    // Add craggy PBR boulders & cliff outcrops seated on terrain height
    if (!isMetro) {
      const boulderCount = isAlpine || isDesert ? (q === 'low' ? 48 : 96) : q === 'low' ? 32 : 64;
      for (let bi = 0; bi < boulderCount; bi++) {
        const idx = bi < boulderCount * 0.45 ? Math.floor(rand() * Math.min(28, samples.length)) : Math.floor(rand() * samples.length);
        const sp = samples[idx];
        // Weight cliff boulders prominently onto the right hillside outside the guard rail
        const side = bi < boulderCount * 0.55 ? 1 : rand() > 0.5 ? 1 : -1;
        const dist = s.barrierHalfWidth + 6.5 + rand() * 34;
        const bx = sp.x + sp.rx * side * dist;
        const bz = sp.z + sp.rz * side * dist;
        const rs = (isAlpine || isDesert ? 2.1 : 1.3) + rand() * (isAlpine ? 4.4 : 2.6);
        const check = s.queryClosest(bx, bz);
        if (check.absOffset < s.barrierHalfWidth + rs * 1.65 + 3.5) continue;
        const by = getHeightAt(bx, bz);
        _dummy.position.set(bx, by + rs * 0.25 - 0.2, bz);
        _dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
        _dummy.scale.set(rs * (1.1 + rand() * 0.5), rs * (0.72 + rand() * 0.45), rs * (0.95 + rand() * 0.45));
        _dummy.updateMatrix();
        rockMatrices.push(_dummy.matrix.clone());
      }
    }

    if (treeList.length > 0 || bushList.length > 0 || grassList.length > 0) {
      this.trackForest = buildInstancedForest(
        treeList,
        bushList,
        grassList,
        this.textures,
        !this.isSoftwareGl && this.graphics.shadows
      );
      this.trackGroup.add(this.trackForest.group);
    }

    if (houseList.length > 0) {
      this.trackBuildings = buildInstancedBuildings(
        houseList,
        this.textures,
        !this.isSoftwareGl && this.graphics.shadows
      );
      this.trackGroup.add(this.trackBuildings.group);
    }

    if (rockMatrices.length > 0) {
      const rockGeo = isMetro
        ? new THREE.BoxGeometry(1, 1, 1)
        : buildCraggyRockGeo();
      let rockMat: THREE.Material;
      if (isMetro && this.textures) {
        const bMat = new THREE.MeshPhysicalMaterial({
          color: 0xd6dee8,
          map: this.textures.buildingMap,
          normalMap: this.textures.buildingNormalMap,
          roughnessMap: this.textures.buildingRoughnessMap,
          metalnessMap: this.textures.buildingMetalnessMap,
          aoMap: this.textures.buildingAoMap,
          aoMapIntensity: 0.85,
          emissive: new THREE.Color(0xffdfad),
          emissiveMap: this.textures.buildingEmissiveMap,
          emissiveIntensity: 0.14,
          roughness: 0.9,
          metalness: 0.85,
          clearcoat: 0.4,
          envMapIntensity: 1.5,
        });
        this.metroBuildingMat = bMat;
        rockMat = bMat;
      } else {
        rockMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(biome.rockColor),
          normalMap: this.textures?.terrainNormalMap || null,
          roughnessMap: this.textures?.terrainRoughnessMap || null,
          aoMap: this.textures?.terrainAoMap || null,
          aoMapIntensity: 0.55,
          roughness: isMetro ? 0.35 : 0.88,
          metalness: isMetro ? 0.55 : 0.05,
        });
      }
      const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
      rockInst.castShadow = isMetro && !this.isSoftwareGl && this.graphics.shadows;
      rockInst.receiveShadow = true;
      rockMatrices.forEach((m, idx) => rockInst.setMatrixAt(idx, m));
      rockInst.computeBoundingSphere();
      this.trackGroup.add(rockInst);
    }
  }

  private buildWeatherParticles(): void {
    // Rain line streaks (1,600 streaks)
    const rainCount = 1200;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const x = (Math.random() - 0.5) * 90;
      const y = Math.random() * 44;
      const z = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 6] = x;
      this.rainPositions[i * 6 + 1] = y;
      this.rainPositions[i * 6 + 2] = z;
      this.rainPositions[i * 6 + 3] = x;
      this.rainPositions[i * 6 + 4] = y - 1.5;
      this.rainPositions[i * 6 + 5] = z;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe4ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    // Snowflakes (1,100 soft flakes)
    const snowCount = 900;
    this.snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 95;
      this.snowPositions[i * 3 + 1] = Math.random() * 40;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 95;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 0.42,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.scene.add(this.snowPoints);
  }

  private applyWeatherVisuals(): void {
    const w = this.weather;
    const biome = BIOME_META[this.sampler.track.biome];

    // Sun angle & daylight intensity from timeOfDay (0..24)
    const hourNorm = (w.timeOfDay - 6) / 12; // 0 = sunrise, 0.5 = noon, 1 = sunset
    const sunElev = Math.sin(hourNorm * Math.PI);
    const dayAmount = THREE.MathUtils.clamp((sunElev + 0.14) / 0.55, 0, 1);
    const duskAmount = THREE.MathUtils.clamp(1 - Math.abs(sunElev - 0.08) * 3.5, 0, 1);
    const nightAmount = 1 - dayAmount;

    // Sky & fog color blend (zero heap allocations)
    _colorA.set(0x0b1021); // deep night
    _colorB.set(biome.skyDay);
    if (duskAmount > 0.05) {
      _colorC.set(0xf97316);
      _colorB.lerp(_colorC, duskAmount * 0.58);
    }
    _colorA.lerp(_colorB, dayAmount);
    // Overcast / storm desaturation
    _colorC.set(dayAmount > 0.25 ? 0x5c6978 : 0x161d29);
    const overcastAmt = Math.min(1, w.cloudCover * 0.65 + w.rain * 0.4 + w.snow * 0.35 + w.fog * 0.45);
    _colorA.lerp(_colorC, overcastAmt);

    (this.scene.background as THREE.Color).copy(_colorA);
    this.fog.color.copy(_colorA);
    const viewScale = Math.max(0.7, Math.min(1.4, this.graphics.viewDistance ?? 1.15));
    const baseClearFog = 0.00028 / viewScale;
    this.fog.density =
      baseClearFog + Math.pow(w.fog, 1.45) * 0.0095 + w.rain * 0.0016 + w.snow * 0.0021;

    // Sun position & intensity
    const sunAz = w.timeOfDay * 0.26;
    const sunY = Math.max(12, sunElev * 190 + 30);
    this.sunLight.position.set(
      this.playerPhysics.x + Math.cos(sunAz) * 140,
      sunY,
      this.playerPhysics.z + Math.sin(sunAz) * 140
    );
    this.sunLight.intensity = (0.35 + dayAmount * 2.25) * (1 - overcastAmt * 0.45);
    this.sunLight.color.setHex(duskAmount > 0.25 ? 0xffb370 : dayAmount > 0.2 ? 0xfff5e4 : 0x8ea9d9);

    this.hemiLight.intensity = 0.38 + dayAmount * 0.72;
    this.hemiLight.color.copy(_colorA).offsetHSL(0, 0, 0.1);
    this.rimLight.intensity = 0.28 + nightAmount * 0.35;

    // Sync real volumetric smoke lighting, horizon fog & wind direction
    this.smokeSunDir.set(Math.cos(sunAz) * 140, sunY, Math.sin(sunAz) * 140).normalize();
    this.smokeAmbient.copy(this.hemiLight.color).multiplyScalar(0.5 + dayAmount * 0.55);
    const windRad = this.elapsed * 0.04 + 0.65;
    const windMag = Math.max(0.6, w.windSpeed * 0.35);
    this.smoke.setEnvironment({
      sunDir: this.smokeSunDir,
      sunColor: this.sunLight.color,
      ambientColor: this.smokeAmbient,
      fogColor: this.fog.color,
      fogDensity: this.fog.density,
      windX: Math.cos(windRad) * windMag,
      windZ: Math.sin(windRad) * windMag,
    });

    // Wet & sunlit road sheen, clearcoat reflection & puddle ripple shader uniforms
    const wetness = Math.min(1, w.rain * 1.15);
    const reflEnabled = this.graphics.reflections && this.graphics.quality !== 'low';
    if (this.roadMat) {
      const reflScale = reflEnabled ? 1.0 : 0.28;
      this.roadMat.roughness = THREE.MathUtils.lerp(0.46, reflEnabled ? 0.14 : 0.44, wetness);
      this.roadMat.metalness = THREE.MathUtils.lerp(0.14, 0.44 * reflScale, wetness);
      this.roadMat.clearcoat = THREE.MathUtils.lerp(0.42 * reflScale, 0.96 * reflScale, wetness);
      this.roadMat.clearcoatRoughness = THREE.MathUtils.lerp(0.18, 0.04, wetness);
      this.roadMat.envMapIntensity = THREE.MathUtils.lerp(1.45, 2.25, wetness) * Math.max(0.65, reflScale);
      this.roadMat.color.setScalar(THREE.MathUtils.lerp(0.92, 0.64, wetness));
      if (this.roadShaderUniforms) {
        this.roadShaderUniforms.uWetness.value = wetness;
        this.roadShaderUniforms.uRain.value = w.rain;
        this.roadShaderUniforms.uReflections.value = reflEnabled ? 1.0 : 0.0;
      }
    }
    if (this.openWorld?.roadUniforms) {
      this.openWorld.roadUniforms.uReflections.value = reflEnabled ? 1.0 : 0.0;
    }

    // Terrain frost tint during snow
    if (this.terrainMat) {
      _colorB.set(0xffffff);
      _colorC.set(0xdbe7f2);
      _colorB.lerp(_colorC, w.snow * 0.9);
      this.terrainMat.color.copy(_colorB);
      this.terrainMat.roughness = THREE.MathUtils.lerp(0.96, 0.65, w.snow * 0.7);
    }

    // Dynamic sky-matched PMREM environment reflections (throttled so Night/slider switches never freeze)
    const envKey = `${this.sampler.track.biome}:${Math.round(w.timeOfDay * 2)}:${Math.round(w.rain * 4)}:${Math.round(w.cloudCover * 4)}:${Math.round(w.fog * 4)}`;
    if (envKey !== this.lastEnvKey) {
      this.lastEnvKey = envKey;
      const rebuildPmrem = () => {
        if (this.disposed) return;
        this.lastPmremRebuildMs = performance.now();
        _colorB.copy(_colorA).offsetHSL(0, 0.04, dayAmount > 0.2 ? -0.14 : -0.02);
        const sunDir = _vecA.set(Math.cos(sunAz) * 140, sunY, Math.sin(sunAz) * 140);
        const nextEnv = buildProceduralSkyEnvTexture(
          this.pmrem,
          _colorB,
          _colorA,
          this.sunLight.color,
          sunDir,
          nightAmount
        );
        this.dynamicEnvRt?.dispose();
        this.dynamicEnvRt = nextEnv;
        this.scene.environment = nextEnv.texture;
        this.pauseRenderDirty = true;
      };
      const sinceLast = performance.now() - this.lastPmremRebuildMs;
      if (sinceLast >= 140) {
        if (this.pmremDebounceTimer !== null) {
          window.clearTimeout(this.pmremDebounceTimer);
          this.pmremDebounceTimer = null;
        }
        rebuildPmrem();
      } else {
        if (this.pmremDebounceTimer !== null) {
          window.clearTimeout(this.pmremDebounceTimer);
        }
        this.pmremDebounceTimer = window.setTimeout(() => {
          this.pmremDebounceTimer = null;
          rebuildPmrem();
        }, 145);
      }
    }
    this.pauseRenderDirty = true;

    // Professional Color Grading & Controlled HDR Emissive Bloom mood sync
    const mood = computeColorGradingMood({
      dayAmount,
      duskAmount,
      nightAmount,
      rain: w.rain,
      fog: w.fog,
      snow: w.snow,
      biome: this.sampler.track.biome,
    });
    this.postFx.updateMood(mood, nightAmount, w.rain);

    // Track floodlights, house windows & metro glass office windows glow at night/fog/storm
    const lampGlow = Math.max(nightAmount, w.fog * 0.5, w.rain * 0.4);
    if (this.lampBulbsMat) {
      this.lampBulbsMat.emissiveIntensity = 0.2 + lampGlow * 3.8;
    }
    if (this.metroBuildingMat) {
      this.metroBuildingMat.emissiveIntensity = 0.08 + nightAmount * 1.85;
    }
    if (this.trackBuildings) {
      this.trackBuildings.wallMat.emissiveIntensity = 0.05 + nightAmount * 1.55;
    }
    for (const pl of this.floodLights) {
      pl.intensity = lampGlow * 28;
    }

    // Car headlights automatically switch on when dark or foggy
    this.playerRig?.setLights(lampGlow, this.playerPhysics.braking);

    const weatherScale =
      this.graphics.quality === 'low'
        ? 0.3
        : this.graphics.quality === 'medium'
          ? 0.55
          : this.graphics.quality === 'high'
            ? 0.8
            : 1.0;

    if (this.rainPoints) {
      this.activeRainCount = Math.round(1200 * weatherScale);
      this.rainPoints.geometry.setDrawRange(0, this.activeRainCount * 2);
      this.rainPoints.visible = w.rain > 0.04;
      (this.rainPoints.material as THREE.LineBasicMaterial).opacity = 0.22 + w.rain * 0.52;
    }
    if (this.snowPoints) {
      this.activeSnowCount = Math.round(900 * weatherScale);
      this.snowPoints.geometry.setDrawRange(0, this.activeSnowCount);
      this.snowPoints.visible = w.snow > 0.04;
      (this.snowPoints.material as THREE.PointsMaterial).opacity = 0.3 + w.snow * 0.6;
    }
  }

  private clearAiCars(): void {
    for (const ai of this.aiRigs) {
      this.scene.remove(ai.rig.root);
      ai.rig.dispose();
    }
    this.aiRigs = [];
  }

  private rebuildAiCars(): void {
    this.clearAiCars();
    if (this.isMultiplayer || !this.isRacing) return;
    const count = Math.max(0, Math.min(12, this.assists.aiOpponents));
    const shadowTex = this.textures?.contactShadow || this.getFallbackShadow();

    const diffOffset =
      this.graphics.aiDifficulty === 'easy' ? -0.45 : this.graphics.aiDifficulty === 'hard' ? 0.55 : 0;

    if (this.importedTemplates.length === 0) return;
    for (let i = 0; i < count; i++) {
      const color = AI_COLORS[i % AI_COLORS.length];
      const name = `${AI_NAMES[i % AI_NAMES.length]}`;
      const tpl = this.importedTemplates[i % this.importedTemplates.length];
      const rigColor = tpl.spec.defaultColor || color;
      const rig = instantiateCarRigFromTemplate(
        tpl.spec,
        tpl.object,
        rigColor,
        shadowTex,
        this.isSoftwareGl,
        false
      );
      const physics = new VehiclePhysics();
      physics.setPerformance(
        tpl.spec.topSpeed ?? 7,
        tpl.spec.acceleration ?? 7,
        tpl.spec.handling ?? 7
      );
      physics.isAiDriver = true;
      physics.resetToGrid(this.sampler, i + 1);
      rig.root.position.set(physics.x, physics.y, physics.z);
      rig.root.rotation.y = physics.yaw;
      this.scene.add(rig.root);
      const personality = pickPersonalityForSlot(i, this.graphics.aiDifficulty ?? 'medium');
      this.aiRigs.push({
        rig,
        physics,
        name,
        color: rigColor,
        skill: Math.max(-1.0, Math.min(1.5, -0.5 + (i / Math.max(1, count - 1)) * 1.1 + diffOffset)),
        state: createAiDriverState(personality, i),
      });
    }
  }

  private gatherControls(): CarControls {
    if (!this.isRacing || this.paused) {
      return {
        throttle: 0,
        brake: 0,
        reverse: false,
        steer: 0,
        handbrake: false,
        nos: false,
        horn: false,
        shiftUp: false,
        shiftDown: false,
        reset: false,
      };
    }
    const k = this.keys;
    const t = this.touchControls;
    const kbThrottle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    const kbBrake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    // Combine keyboard + touch cleanly so releasing a touch pedal never locks out keyboard keys
    const throttle = Math.max(kbThrottle, t.throttle ?? 0);
    const brake = Math.max(kbBrake, t.brake ?? 0);
    let steer = 0;
    if (t.steer !== undefined && Math.abs(t.steer) > 0.001) {
      steer = t.steer;
    } else {
      if (k.has('KeyA') || k.has('ArrowLeft')) steer += 1;
      if (k.has('KeyD') || k.has('ArrowRight')) steer -= 1;
    }

    steer = Math.max(-1, Math.min(1, steer));

    return {
      throttle,
      brake,
      reverse: Boolean(t.reverse),
      steer,
      handbrake: Boolean(t.handbrake || k.has('Space')),
      nos: Boolean(t.nos || k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyN')),
      horn: Boolean(t.horn || k.has('KeyH')),
      shiftUp: Boolean(t.shiftUp || k.has('KeyE')),
      shiftDown: Boolean(t.shiftDown || k.has('KeyQ')),
      reset: Boolean(t.reset || k.has('KeyR')),
    };
  }

  private resolveWheelSmokeKind(isWet: boolean, surface: string): SmokeKind {
    if (surface === 'snow' || this.weather.snow > 0.45) return 'snow';
    if (isWet || surface === 'water') return 'spray';
    if (surface === 'gravel' || surface === 'dirt' || surface === 'offroad') {
      return this.sampler.track.biome === 'desert' ? 'sand' : 'dust';
    }
    return 'tire';
  }

  private loop = () => {
    if (this.disposed || this.pageHidden) {
      this.frameId = 0;
      return;
    }
    const now = performance.now();

    // When full-screen menus/modals/startup occlude the 3D viewport, pace rendering lightly so UI clicks respond at 60-120fps
    if (!this.isRacing && this.uiScreenMode === 'menu_occluded') {
      if (this.pauseRenderDirty || now - this.lastOccludedRenderMs >= 260) {
        this.pauseRenderDirty = false;
        this.lastOccludedRenderMs = now;
        if (this.shadowDirty && this.renderer.shadowMap.enabled && !this.isSoftwareGl) {
          this.renderer.shadowMap.needsUpdate = true;
          this.shadowDirty = false;
        }
        this.postFx.render(this.scene, this.camera);
      }
      if (this.isSoftwareGl) this.afterDraw(this.loop);
      else this.frameId = requestAnimationFrame(this.loop);
      return;
    }

    // Respect optional 30/60 FPS target frame pacing
    if (!this.isSoftwareGl && this.graphics.fpsTarget === 30 && now - this.lastFrameRenderMs < 31) {
      this.frameId = requestAnimationFrame(this.loop);
      return;
    }
    this.lastFrameRenderMs = now;

    const rawFrameMs = Math.max(0.5, now - this.lastTime);
    const dt = Math.min(0.05, Math.max(0.001, rawFrameMs / 1000));
    this.lastTime = now;
    this.elapsed += dt;
    this.smoothedDt += (dt - this.smoothedDt) * 0.28;
    performanceMonitor.recordFrameMs(rawFrameMs);

    // Optional adaptive resolution scaling (only adjusts when autoOptimize is ON and FPS falls below target)
    if (this.isRacing && !this.paused && this.graphics.autoOptimize && !this.isSoftwareGl) {
      const dprDecision = performanceMonitor.evaluateAdaptiveDpr(dt, {
        enabled: true,
        targetFps: this.graphics.fpsTarget || 60,
        minScale: this.isMobileDevice ? 0.72 : 0.78,
        maxScale: 1.0,
        isSoftwareGl: this.isSoftwareGl,
      });
      if (dprDecision.changed) {
        const nextDpr = Math.max(
          0.75,
          Math.min(window.devicePixelRatio || 1, this.baseDprCap) * dprDecision.scale
        );
        this.renderer.setPixelRatio(nextDpr);
        const w = this.container.clientWidth || window.innerWidth;
        const h = Math.max(1, this.container.clientHeight || window.innerHeight);
        this.renderer.setSize(w, h, false);
        this.postFx.resize(w, h);
      }
    }

    // Live FPS counter
    this.fpsSamples++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.max(1, Math.round(this.fpsSamples / this.fpsTimer));
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    const controls = this.gatherControls();
    const p = this.playerPhysics;
    const isDark = THREE.MathUtils.clamp(
      1 - Math.sin(((this.weather.timeOfDay - 6) / 12) * Math.PI) * 2.2,
      0,
      1
    );

    // Record real frame delta and advance centralized AnimationManager state machine
    this.animManager.recordFrame(dt);
    const animHeadlightTarget =
      this.headlightOverride === 'on' ? 1 : this.headlightOverride === 'off' ? 0 : isDark;
    const animSnap = this.animManager.update(
      dt,
      {
        speedKmh: Math.hypot(p.vx, p.vz) * 3.6,
        throttle: controls.throttle,
        braking: Boolean(controls.brake || p.braking),
        steerAngle: p.steerAngle,
        drifting: p.isDrifting,
        nosActive: p.nosActive,
        barrierHitIntensity: p.barrierHitIntensity,
        gear: p.gear,
        isRacing: this.isRacing,
      },
      animHeadlightTarget
    );
    if (!this.isRacing && this.playerRig) {
      this.playerRig.root.position.x = p.x + animSnap.showroom.offsetX;
      this.playerRig.root.rotation.y = p.yaw + animSnap.showroom.yawOffset;
      this.playerRig.root.scale.setScalar(animSnap.showroom.scale);
    } else if (this.playerRig && this.playerRig.root.scale.x !== 1) {
      this.playerRig.root.scale.setScalar(1);
    }
    if (this.showcaseAngleOffsetActive) {
      const diff = this.targetShowcaseAngleOffset - this.showcaseAngleOffset;
      this.showcaseAngleOffset += diff * (1 - Math.exp(-dt * 7.5));
      if (Math.abs(diff) < 0.002) {
        this.showcaseAngleOffset = this.targetShowcaseAngleOffset;
        this.showcaseAngleOffsetActive = false;
      }
    }
    const autoLightVal = Math.max(isDark, this.weather.fog * 0.5, this.weather.rain * 0.45);
    const activeHeadlightStrength =
      this.headlightOverride === 'on' ? 1 : this.headlightOverride === 'off' ? 0 : autoLightVal;
    this.headlightsOn = activeHeadlightStrength > 0.35;

    // Real PAUSE: freeze simulation, timers, traffic & particles cleanly and avoid re-rendering 60fps static scene
    if (this.paused && this.isRacing) {
      if (this.pauseRenderDirty || now - this.lastOccludedRenderMs >= 200) {
        this.pauseRenderDirty = false;
        this.lastOccludedRenderMs = now;
        this.postFx.render(this.scene, this.camera);
      }
      if (this.isSoftwareGl) this.afterDraw(this.loop);
      else this.frameId = requestAnimationFrame(this.loop);
      return;
    }

    if (this.zoneAlertTimer > 0) {
      this.zoneAlertTimer -= dt;
      if (this.zoneAlertTimer <= 0) this.zoneAlert = null;
    }

    // Dynamic changing weather progression (Levels 90, 99, 100 or enabled)
    if (this.isRacing && !this.paused && this.dynamicWeatherEnabled) {
      this.dynamicWeatherPhase += dt * 0.045;
      if (this.elapsed - this.lastDynamicUpdate > 1.2) {
        this.lastDynamicUpdate = this.elapsed;
        const cycle = (Math.sin(this.dynamicWeatherPhase) + 1) * 0.5;
        this.weather.rain = Math.max(0, Math.min(1, cycle * 0.92));
        this.weather.fog = Math.max(0.12, Math.min(0.68, 0.14 + cycle * 0.44));
        this.weather.cloudCover = Math.max(0.28, Math.min(1, 0.35 + cycle * 0.65));
        this.weather.windSpeed = Math.round(14 + cycle * 58);
        this.thunderstormActive = this.weather.rain > 0.62;
        this.applyWeatherVisuals();
      }
    }

    // Thunderstorm lightning flash + procedural thunder rumble
    if (this.isRacing && !this.paused && (this.thunderstormActive || this.weather.preset === 'storm')) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 7 + Math.random() * 11;
        this.lightningFlash = 1.0;
        this.audio.playThunder();
      }
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
      this.sunLight.intensity += this.lightningFlash * 3.5;
    }

    const fogOrDust =
      this.weather.fog +
      (this.sampler.track.biome === 'desert' ? 0.35 : 0) +
      this.weather.rain * 0.25;
    const volSettingOn = this.graphics.volumetricLighting ?? true;
    const volHeadlights = volSettingOn && this.graphics.quality !== 'low';
    const volWorld =
      volSettingOn && (this.graphics.quality === 'high' || this.graphics.quality === 'ultra');

    // Update Open World signals, puddles, volumetric beams, animated river water, foliage wind & traffic
    const envPack = this.envPack;
    envPack.sunDir.copy(this.smokeSunDir);
    envPack.sunColor.copy(this.sunLight.color);
    envPack.skyColor.copy(this.hemiLight.color);
    envPack.fogColor.copy(this.fog.color);
    envPack.fogDensity = this.fog.density;
    envPack.windSpeed = this.weather.windSpeed;
    if (this.inOpenWorld && this.openWorld) {
      this.openWorld.update(
        dt,
        Math.max(isDark, this.weather.fog * 0.4),
        this.weather.rain,
        this.gameMode === 'parking_challenge' ? this.activeParkingIdx : -1,
        fogOrDust,
        this.elapsed,
        volWorld,
        envPack
      );
      const trafficDrawDist =
        this.graphics.quality === 'low'
          ? 240
          : this.graphics.quality === 'medium'
            ? 380
            : this.graphics.quality === 'high'
              ? 540
              : 760;
      this.traffic.update(
        dt,
        Math.max(isDark, this.weather.fog * 0.4),
        this.renderPlayerX,
        this.renderPlayerZ,
        trafficDrawDist
      );
    } else {
      if (this.trackLampBeams) {
        this.trackLampBeams.update(
          Math.max(isDark, this.weather.fog * 0.5, this.weather.rain * 0.35),
          fogOrDust,
          this.elapsed,
          volWorld
        );
      }
      if (this.trackForest) {
        this.trackForest.wind.uTime.value = this.elapsed;
        this.trackForest.wind.uWindStrength.value = 0.75 + Math.min(2.2, this.weather.windSpeed * 0.14);
      }
      if (this.trackOcean) {
        this.trackOcean.update(
          this.elapsed,
          this.smokeSunDir,
          this.sunLight.color,
          this.hemiLight.color,
          this.fog.color,
          this.fog.density,
          this.weather.rain
        );
      }
      if (this.trackRiver) {
        this.trackRiver.update(
          this.elapsed,
          this.smokeSunDir,
          this.sunLight.color,
          this.hemiLight.color,
          this.fog.color,
          this.fog.density,
          this.weather.rain
        );
      }
      if (this.roadShaderUniforms) {
        this.roadShaderUniforms.uTime.value = this.elapsed;
      }
    }

    if (this.isRacing) {
      const isFreeRoam = this.inOpenWorld || Boolean(this.customModelGroup);
      const FIXED_DT = 1 / 60;
      this.physicsAcc = Math.min(FIXED_DT * 3, this.physicsAcc + dt);
      let stepsRun = 0;

      while (this.physicsAcc >= FIXED_DT && stepsRun < 3) {
        this.prevPlayerX = p.x;
        this.prevPlayerY = p.y;
        this.prevPlayerZ = p.z;
        this.prevPlayerYaw = p.yaw;
        this.prevPlayerPitch = p.pitch;
        this.prevPlayerRoll = p.roll;

        p.step(FIXED_DT, controls, this.sampler, this.weather, this.assists, this.lockedOnGrid, isFreeRoam);
        if (controls.reset && !this.lockedOnGrid) {
          this.prevPlayerX = p.x;
          this.prevPlayerY = p.y;
          this.prevPlayerZ = p.z;
          this.prevPlayerYaw = p.yaw;
          this.prevPlayerPitch = p.pitch;
          this.prevPlayerRoll = p.roll;
        }
        const curSpd = Math.hypot(p.vx, p.vz);
        if (curSpd * 3.6 > this.sessionMaxSpeedKmh) this.sessionMaxSpeedKmh = curSpd * 3.6;
        if (!this.lockedOnGrid) this.sessionDistanceM += curSpd * FIXED_DT;

        if (p.shiftTriggered) this.audio.playShift();

        // Solid Open World building/house/tree-trunk/pole/rock/barrier + imported GLB collisions
        if (this.inOpenWorld && this.openWorld) {
          const hitWorld = p.resolveWorldColliders(
            this.unifiedCollisionGrid,
            this.prevPlayerX,
            this.prevPlayerZ,
            1.65,
            1320,
            (ev) => this.openWorld?.triggerFlexibleHit(ev)
          );
          if (hitWorld > 3.5) {
            this.collisionCount++;
            this.audio.playCollision(hitWorld / 20);
          }
          // World outer perimeter fence
          const maxCoord = 680;
          if (Math.abs(p.x) > maxCoord) {
            p.x = Math.sign(p.x) * maxCoord;
            p.vx *= -0.35;
            p.applyDamage(Math.abs(p.vx));
          }
          if (Math.abs(p.z) > maxCoord) {
            p.z = Math.sign(p.z) * maxCoord;
            p.vz *= -0.35;
            p.applyDamage(Math.abs(p.vz));
          }

          // Traffic vehicle collisions
          for (const agent of this.traffic.agents) {
            const avx = Math.sin(agent.yaw) * agent.speed;
            const avz = Math.cos(agent.yaw) * agent.speed;
            const hit = p.resolveCircleCollision(agent.x, agent.z, agent.radius, avx, avz, 1.65);
            if (hit > 2.2) {
              this.collisionCount++;
              agent.speed *= 0.25;
              this.audio.playCollision(hit / 18);
            }
          }

          // Petrol station auto-refuel & Service station auto-repair
          for (const zone of this.openWorld.serviceZones) {
            const d = Math.hypot(p.x - zone.x, p.z - zone.z);
            if (d < zone.radius) {
              if (zone.kind === 'petrol' && p.fuel < 99) {
                p.refuel();
                this.zoneAlert = 'Refueled 100% + NOS Charged';
                this.zoneAlertTimer = 2.6;
                if (now - this.lastServiceChimeTime > 2500) {
                  this.lastServiceChimeTime = now;
                  this.audio.playServiceChime();
                }
              } else if (zone.kind === 'service' && (p.damage > 1 || p.engineHealth < 99)) {
                p.repair();
                this.playerRig?.setDamage(0);
                this.zoneAlert = 'Vehicle Fully Repaired';
                this.zoneAlertTimer = 2.6;
                if (now - this.lastServiceChimeTime > 2500) {
                  this.lastServiceChimeTime = now;
                  this.audio.playServiceChime();
                }
              } else if (zone.kind === 'showroom') {
                this.zoneAlert = 'Apex Showroom · Open Garage to Customize';
                this.zoneAlertTimer = 1.5;
              }
            }
          }

          // Mode-specific gameplay updates
          if (this.gameMode === 'highway_racing' && !this.lockedOnGrid && !this.modeComplete) {
            this.highwayDistance += Math.hypot(p.vx, p.vz) * FIXED_DT;
            this.modeTimerSec = Math.max(0, this.modeTimerSec - FIXED_DT);
            if (this.highwayDistance >= this.modeTarget || this.modeTimerSec <= 0) {
              this.modeComplete = true;
            }
          } else if (this.gameMode === 'parking_challenge' && !this.lockedOnGrid && !this.modeComplete) {
            this.modeTimerSec = Math.max(0, this.modeTimerSec - FIXED_DT);
            const bay = this.openWorld.parkingBays[this.activeParkingIdx];
            if (bay) {
              const dist = Math.hypot(p.x - bay.x, p.z - bay.z);
              const spd = Math.hypot(p.vx, p.vz);
              if (dist < 4.5 && spd < 1.8) {
                this.parkingHoldTimer += FIXED_DT;
                if (this.parkingHoldTimer >= 1.2) {
                  this.parkedCount++;
                  this.parkingHoldTimer = 0;
                  this.audio.playServiceChime();
                  this.zoneAlert = `Parked! (${this.parkedCount}/${this.modeTarget})`;
                  this.zoneAlertTimer = 2.2;
                  this.activeParkingIdx = (this.activeParkingIdx + 1) % this.openWorld.parkingBays.length;
                  if (this.parkedCount >= this.modeTarget) {
                    this.modeComplete = true;
                  }
                }
              } else {
                this.parkingHoldTimer = Math.max(0, this.parkingHoldTimer - FIXED_DT * 0.5);
              }
            }
            if (this.modeTimerSec <= 0) this.modeComplete = true;
          }
        }

        if (this.gameMode === 'drift_challenge' && !this.lockedOnGrid && !this.modeComplete) {
          this.modeTimerSec = Math.max(0, this.modeTimerSec - FIXED_DT);
          if (this.modeTimerSec <= 0) {
            this.modeComplete = true;
          }
        }

        if (p.lastCollisionIntensity > 0.15) {
          this.collisionCount++;
          this.audio.playCollision(p.lastCollisionIntensity);
          if (p.lastCollisionIntensity > 0.25) {
            this.pendingImpactSmoke = Math.max(this.pendingImpactSmoke, p.lastCollisionIntensity);
          }
          p.lastCollisionIntensity = 0;
        }

        // Snap car height directly onto imported 3D model surface when driving a custom GLB/GLTF/OBJ/STL track
        if (this.customModelGroup) {
          this.modelRayOrigin.set(p.x, p.y + 8, p.z);
          this.modelRaycaster.set(this.modelRayOrigin, this.modelRayDown);
          const hits = this.modelRaycaster.intersectObject(this.customModelGroup, true);
          if (hits.length > 0 && hits[0].distance < 22) {
            p.y += (hits[0].point.y + 0.08 - p.y) * Math.min(1, FIXED_DT * 18);
            p.surface = 'asphalt';
          }
          const distSq = p.x * p.x + p.z * p.z;
          const maxR = this.modelBoundsRadius * 1.1;
          if (distSq > maxR * maxR) {
            const d = Math.sqrt(distSq);
            p.x = (p.x / d) * maxR;
            p.z = (p.z / d) * maxR;
            p.vx *= -0.35;
            p.vz *= -0.35;
            p.applyDamage(8);
          }
        }

        // Professional AI step: spline racing lines, PID steering, backward-pass braking,
        // committed overtaking, collision avoidance, distinct personalities, non-teleport recovery,
        // and distance-based AI update frequency (60Hz near / 30Hz mid / 15Hz far for smooth mobile FPS)
        const aiCount = this.aiRigs.length;
        if (aiCount > 0) {
          const trackLen = this.sampler.totalLength;
          const totalRivals = aiCount + 1;
          while (this.aiRivalsBuffer.length < totalRivals) {
            this.aiRivalsBuffer.push({
              x: 0,
              z: 0,
              vx: 0,
              vz: 0,
              distanceAlong: 0,
              signedOffset: 0,
              progress: 0,
              isPlayer: false,
            });
          }
          this.aiRivalsBuffer.length = totalRivals;

          const pSample = this.sampler.samples[p.sampleIndex];
          const pOff = pSample
            ? (p.x - pSample.x) * pSample.rx + (p.z - pSample.z) * pSample.rz
            : 0;
          const pProgress = p.getProgressScore(trackLen);
          const pSlot = this.aiRivalsBuffer[0];
          pSlot.x = p.x;
          pSlot.z = p.z;
          pSlot.vx = p.vx;
          pSlot.vz = p.vz;
          pSlot.distanceAlong = p.distanceAlong;
          pSlot.signedOffset = pOff;
          pSlot.progress = pProgress;
          pSlot.isPlayer = true;

          for (let i = 0; i < aiCount; i++) {
            const ap = this.aiRigs[i].physics;
            const aSample = this.sampler.samples[ap.sampleIndex];
            const aOff = aSample
              ? (ap.x - aSample.x) * aSample.rx + (ap.z - aSample.z) * aSample.rz
              : 0;
            const rSlot = this.aiRivalsBuffer[i + 1];
            rSlot.x = ap.x;
            rSlot.z = ap.z;
            rSlot.vx = ap.vx;
            rSlot.vz = ap.vz;
            rSlot.distanceAlong = ap.distanceAlong;
            rSlot.signedOffset = aOff;
            rSlot.progress = ap.getProgressScore(trackLen);
            rSlot.isPlayer = false;
          }

          const aiDiff = this.graphics.aiDifficulty ?? 'medium';
          const weatherGrip = computeWeatherPhysics(this.weather).asphaltGrip;

          for (let i = 0; i < aiCount; i++) {
            const ai = this.aiRigs[i];
            const st = ai.state;
            st.tickCounter++;

            // Distance-based AI decision cadence (controls remain applied to physics every tick)
            const dxP = ai.physics.x - p.x;
            const dzP = ai.physics.z - p.z;
            const distSq = dxP * dxP + dzP * dzP;
            const interval = distSq < 75 * 75 ? 1 : distSq < 180 * 180 ? 2 : 4;

            const aiCtrl =
              this.lockedOnGrid || st.tickCounter % interval !== 0
                ? st.lastControls
                : computeProfessionalAiControls(
                    ai.physics,
                    this.sampler,
                    weatherGrip,
                    ai.skill,
                    st,
                    {
                      difficulty: aiDiff,
                      rivals: this.aiRivalsBuffer,
                      roadHalfWidth: this.sampler.roadHalfWidth,
                      playerProgress: pProgress,
                      trackLength: trackLen,
                      weatherGrip,
                      dt: FIXED_DT * interval,
                    }
                  );

            ai.physics.step(
              FIXED_DT,
              aiCtrl,
              this.sampler,
              this.weather,
              this.aiAssists,
              this.lockedOnGrid
            );

            const hitAi = p.resolveCircleCollision(
              ai.physics.x,
              ai.physics.z,
              1.8,
              ai.physics.vx,
              ai.physics.vz,
              1.7
            );
            if (hitAi > 2.2) {
              this.collisionCount++;
              const hitPan = -(
                (ai.physics.x - p.x) * -Math.cos(p.yaw) +
                (ai.physics.z - p.z) * Math.sin(p.yaw)
              ) * 0.35;
              this.audio.playCollision(hitAi / 20, hitPan);
            }
          }

          // Symmetric AI-vs-AI collision separation so rivals never pass through each other
          for (let i = 0; i < aiCount; i++) {
            const a = this.aiRigs[i].physics;
            for (let j = i + 1; j < aiCount; j++) {
              const b = this.aiRigs[j].physics;
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const minD = 3.5;
              const dSq = dx * dx + dz * dz;
              if (dSq >= minD * minD || dSq < 0.0001) continue;
              const d = Math.sqrt(dSq);
              const nx = dx / d;
              const nz = dz / d;
              const halfPen = (minD - d) * 0.5;
              a.x -= nx * halfPen;
              a.z -= nz * halfPen;
              b.x += nx * halfPen;
              b.z += nz * halfPen;
              const rvx = b.vx - a.vx;
              const rvz = b.vz - a.vz;
              const vn = rvx * nx + rvz * nz;
              if (vn < 0) {
                const jImp = -vn * 0.6;
                a.vx -= nx * jImp;
                a.vz -= nz * jImp;
                b.vx += nx * jImp;
                b.vz += nz * jImp;
                a.vx *= 0.94;
                a.vz *= 0.94;
                b.vx *= 0.94;
                b.vz *= 0.94;
              }
            }
          }
        }

        this.physicsAcc -= FIXED_DT;
        stepsRun++;
      }

      if (this.modeComplete && !this.modeCompleteReported && !this.finishReported) {
        this.modeCompleteReported = true;
        this.finishReported = true;
        const sc =
          this.gameMode === 'drift_challenge'
            ? p.driftScore
            : this.gameMode === 'highway_racing'
              ? Math.round(this.highwayDistance)
              : this.parkedCount;
        this.callbacks.onModeComplete?.(this.gameMode, sc);
      }

      if (p.finished && !this.finishReported && !this.modeCompleteReported) {
        this.finishReported = true;
        this.modeCompleteReported = true;
        this.callbacks.onAutoFinish?.(p.finishTimeMs ?? p.totalTimeMs, p.bestLapMs);
      }

      // Sync AI visual rigs after physics step
      for (const ai of this.aiRigs) {
        ai.rig.root.position.set(ai.physics.x, ai.physics.y, ai.physics.z);
        ai.rig.root.rotation.y = ai.physics.yaw;
        ai.rig.bodyGroup.rotation.x = ai.physics.pitch;
        ai.rig.bodyGroup.rotation.z = ai.physics.roll;
        ai.rig.setWheelState(ai.physics.steerAngle, ai.physics.wheelSpin, ai.physics.wheelTravel, ai.physics.tireLoad);
        ai.rig.setLights(isDark > 0.35 ? 1 : this.weather.fog * 0.5, ai.physics.braking);
      }

      // Sub-frame linear/angular interpolation for silky 60Hz/120Hz visual motion
      const alpha = Math.max(0, Math.min(1, this.physicsAcc / FIXED_DT));
      this.renderPlayerX = this.prevPlayerX + (p.x - this.prevPlayerX) * alpha;
      this.renderPlayerY = this.prevPlayerY + (p.y - this.prevPlayerY) * alpha;
      this.renderPlayerZ = this.prevPlayerZ + (p.z - this.prevPlayerZ) * alpha;
      let dYawInterp = p.yaw - this.prevPlayerYaw;
      while (dYawInterp > Math.PI) dYawInterp -= Math.PI * 2;
      while (dYawInterp < -Math.PI) dYawInterp += Math.PI * 2;
      this.renderPlayerYaw = this.prevPlayerYaw + dYawInterp * alpha;
      this.renderPlayerPitch = this.prevPlayerPitch + (p.pitch - this.prevPlayerPitch) * alpha;
      this.renderPlayerRoll = this.prevPlayerRoll + (p.roll - this.prevPlayerRoll) * alpha;
    } else {
      this.renderPlayerX = p.x;
      this.renderPlayerY = p.y;
      this.renderPlayerZ = p.z;
      this.renderPlayerYaw = p.yaw;
      this.renderPlayerPitch = p.pitch;
      this.renderPlayerRoll = p.roll;
    }

    if (!this.allowDamage) {
      p.damage = 0;
      p.engineHealth = 100;
    }

    // Update player visual rig using interpolated sub-frame pose
    if (this.playerRig) {
      this.playerRig.root.position.set(this.renderPlayerX, this.renderPlayerY, this.renderPlayerZ);
      this.playerRig.root.rotation.y = this.renderPlayerYaw;
      this.playerRig.bodyGroup.rotation.x = this.renderPlayerPitch;
      this.playerRig.bodyGroup.rotation.z = this.renderPlayerRoll;
      this.playerRig.setWheelState(p.steerAngle, p.wheelSpin, p.wheelTravel, p.tireLoad);
      this.playerRig.setDamage(p.damage);
      this.playerRig.setLights(activeHeadlightStrength, p.braking);
      this.playerRig.setVolumetricBeams?.(
        activeHeadlightStrength,
        fogOrDust,
        this.elapsed,
        volHeadlights
      );
    }

    // Smooth remote multiplayer racers
    const dampK = 1 - Math.exp(-dt * 12);
    for (const entry of this.remoteRigs.values()) {
      const r = entry.state;
      entry.rx += (r.x - entry.rx) * dampK;
      entry.ry += (r.y - entry.ry) * dampK;
      entry.rz += (r.z - entry.rz) * dampK;
      let dyaw = r.yaw - entry.ryaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      entry.ryaw += dyaw * dampK;
      entry.rpitch += (r.pitch - entry.rpitch) * dampK;
      entry.rroll += (r.roll - entry.rroll) * dampK;
      entry.rig.root.position.set(entry.rx, entry.ry, entry.rz);
      entry.rig.root.rotation.y = entry.ryaw;
      entry.rig.bodyGroup.rotation.x = entry.rpitch;
      entry.rig.bodyGroup.rotation.z = entry.rroll;
      entry.rig.setWheelState(r.steerAngle, this.elapsed * (r.speedKmh / 3.6) * 2.8);
      entry.rig.setLights(this.weather.timeOfDay < 6.5 || this.weather.timeOfDay > 19 ? 1 : 0.25, r.braking);
    }

    // Real volumetric smoke emission: tire drift ribbons, burnouts, wet spray,
    // biome dirt/sand/snow plumes, exhaust/shift/NOS vapor, overheat/damage hood smoke & AI smoke
    const speedKmh = Math.hypot(p.vx, p.vz) * 3.6;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const rx = -fz;
    const rz = fx;
    const smokeMul =
      this.graphics.smokeQuality === 'off'
        ? 0
        : this.graphics.smokeQuality === 'low'
          ? 0.35
          : this.graphics.smokeQuality === 'medium'
            ? 0.7
            : 1.0;
    const emitScale = this.smoke.getEmissionScale() * smokeMul;
    const isWet = this.weather.rain > 0.22;

    const rearBack = 1.52 * REAL_CAR_VISUAL_SCALE;
    const rearSide = 0.92 * REAL_CAR_VISUAL_SCALE;
    const rearY = p.y + 0.24 * REAL_CAR_VISUAL_SCALE;
    const rlX = p.x - fx * rearBack + rx * rearSide;
    const rlY = rearY;
    const rlZ = p.z - fz * rearBack + rz * rearSide;
    const rrX = p.x - fx * rearBack - rx * rearSide;
    const rrY = rearY;
    const rrZ = p.z - fz * rearBack - rz * rearSide;
    const jumpDist = this.prevWheelValid ? Math.hypot(rlX - this.prevRearL.x, rlZ - this.prevRearL.z) : 99;
    const validTrail = this.prevWheelValid && jumpDist < 12;

    if (this.isRacing) {
      // 1) Tire drift / burnout / handbrake billowing smoke
      const stationaryBurnout =
        speedKmh < 32 &&
        controls.throttle > 0.35 &&
        p.gear >= 1 &&
        (controls.handbrake || controls.brake);
      const driftingNow = p.isDrifting || p.slipRatio > 0.22 || (controls.handbrake && speedKmh > 18);
      if (stationaryBurnout || (driftingNow && speedKmh > 12)) {
        const intensity = stationaryBurnout
          ? 0.95 + controls.throttle * 0.55
          : Math.min(1.5, 0.45 + p.slipRatio * 1.35 + (controls.handbrake ? 0.4 : 0));
        const rate = (stationaryBurnout ? 28 : 16 + p.slipRatio * 34) * emitScale;
        this.tireSmokeAcc += rate * dt;
        const nEmit = Math.floor(this.tireSmokeAcc);
        if (nEmit > 0) {
          this.tireSmokeAcc -= nEmit;
          const kind: SmokeKind = stationaryBurnout || p.slipRatio > 0.48
            ? 'burnout'
            : this.resolveWheelSmokeKind(isWet, p.surface);
          const x0L = validTrail ? this.prevRearL.x : rlX;
          const y0L = validTrail ? this.prevRearL.y : rlY;
          const z0L = validTrail ? this.prevRearL.z : rlZ;
          const x0R = validTrail ? this.prevRearR.x : rrX;
          const y0R = validTrail ? this.prevRearR.y : rrY;
          const z0R = validTrail ? this.prevRearR.z : rrZ;
          // Rear kickback velocity relative to wheel spin
          const kickX = -fx * (1.8 + controls.throttle * 3.4) + p.vx * 0.28;
          const kickZ = -fz * (1.8 + controls.throttle * 3.4) + p.vz * 0.28;
          const kickY = kind === 'burnout' ? 0.95 : 0.65;
          this.smoke.emitSegment(kind, x0L, y0L, z0L, rlX, rlY, rlZ, nEmit, kickX + rx * 0.9, kickY, kickZ + rz * 0.9, intensity);
          this.smoke.emitSegment(kind, x0R, y0R, z0R, rrX, rrY, rrZ, nEmit, kickX - rx * 0.9, kickY, kickZ - rz * 0.9, intensity);
        }
      } else {
        this.tireSmokeAcc = 0;
      }

      // 2) Rain water spray, snow powder, off-road dirt/sand & subtle high-speed road dust wake
      const hasDryDustWake = !isWet && p.surface === 'asphalt' && speedKmh > 105 && this.graphics.quality !== 'low';
      if ((isWet || p.surface === 'gravel' || p.surface === 'dirt' || p.surface === 'offroad' || p.surface === 'snow' || p.surface === 'water' || this.weather.snow > 0.45 || hasDryDustWake) && speedKmh > 18) {
        const speedNorm = Math.min(1.3, speedKmh / 140);
        const surfKind: SmokeKind = hasDryDustWake ? 'dust' : this.resolveWheelSmokeKind(isWet, p.surface);
        const rateMul = hasDryDustWake ? (4 + speedNorm * 6) : (10 + speedNorm * 22);
        this.sprayAcc += rateMul * emitScale * dt;
        const nSpray = Math.floor(this.sprayAcc);
        if (nSpray > 0) {
          this.sprayAcc -= nSpray;
          const x0L = validTrail ? this.prevRearL.x : rlX;
          const z0L = validTrail ? this.prevRearL.z : rlZ;
          const x0R = validTrail ? this.prevRearR.x : rrX;
          const z0R = validTrail ? this.prevRearR.z : rrZ;
          const upV = surfKind === 'spray' ? 1.85 + speedNorm * 1.4 : hasDryDustWake ? 0.45 + speedNorm * 0.45 : 0.85 + speedNorm * 0.9;
          const intensity = hasDryDustWake ? 0.22 + speedNorm * 0.18 : 0.55 + speedNorm * 0.65;
          this.smoke.emitSegment(
            surfKind, x0L, rlY, z0L, rlX, rlY, rlZ, nSpray,
            p.vx * 0.34 - fx * 1.6 + rx * 0.75, upV, p.vz * 0.34 - fz * 1.6 + rz * 0.75,
            intensity
          );
          this.smoke.emitSegment(
            surfKind, x0R, rrY, z0R, rrX, rrY, rrZ, nSpray,
            p.vx * 0.34 - fx * 1.6 - rx * 0.75, upV, p.vz * 0.34 - fz * 1.6 - rz * 0.75,
            intensity
          );
        }
      } else {
        this.sprayAcc = 0;
      }

      // 3) Dual rear exhaust gas, upshift carbon pop, and icy cyan NOS vapor
      const exBack = 2.15 * REAL_CAR_VISUAL_SCALE;
      const exSide = 0.56 * REAL_CAR_VISUAL_SCALE;
      const exX1 = p.x - fx * exBack + rx * exSide;
      const exZ1 = p.z - fz * exBack + rz * exSide;
      const exX2 = p.x - fx * exBack - rx * exSide;
      const exZ2 = p.z - fz * exBack - rz * exSide;
      const exY = p.y + 0.34 * REAL_CAR_VISUAL_SCALE;
      if (p.gear !== this.prevGear && p.gear > this.prevGear && speedKmh > 25 && controls.throttle > 0.3) {
        this.smoke.spawn('shift', exX1, exY, exZ1, p.vx * 0.2 - fx * 5.2, 0.35, p.vz * 0.2 - fz * 5.2, 1.0);
        this.smoke.spawn('shift', exX2, exY, exZ2, p.vx * 0.2 - fx * 5.2, 0.35, p.vz * 0.2 - fz * 5.2, 1.0);
      }
      this.prevGear = p.gear;

      // Smooth dual exhaust Nitro energy cones + intensity-only cyan rear light (zero shader recompile!)
      const nosTarget = p.nosActive && this.isRacing ? 1 : 0;
      this.nosGlowLevel += (nosTarget - this.nosGlowLevel) * (1 - Math.exp(-dt * (nosTarget > 0 ? 18 : 11)));
      if (this.nosGlowLevel > 0.015) {
        this.nosFxGroup.visible = true;
        this.nosFxGroup.position.set(this.renderPlayerX, this.renderPlayerY, this.renderPlayerZ);
        this.nosFxGroup.rotation.y = this.renderPlayerYaw;
        const rFx = Math.sin(this.renderPlayerYaw);
        const rFz = Math.cos(this.renderPlayerYaw);
        const flicker = 0.88 + Math.sin(this.elapsed * 58) * 0.14 + Math.random() * 0.08;
        const flameSize = 1.08 * this.nosGlowLevel;
        const lenScale = this.nosGlowLevel * (1.08 + Math.min(0.7, speedKmh / 240)) * flicker;
        const coneX = 0.54 * REAL_CAR_VISUAL_SCALE;
        const coneY = 0.34 * REAL_CAR_VISUAL_SCALE;
        const coneZ = -2.18 * REAL_CAR_VISUAL_SCALE;
        this.nosConeL.position.set(coneX, coneY, coneZ);
        this.nosConeR.position.set(-coneX, coneY, coneZ);
        this.nosCoreL.position.set(coneX, coneY, coneZ + 0.02);
        this.nosCoreR.position.set(-coneX, coneY, coneZ + 0.02);
        this.nosConeL.scale.set(flameSize, flameSize, lenScale);
        this.nosConeR.scale.set(flameSize, flameSize, lenScale);
        this.nosCoreL.scale.set(0.5 * flameSize, 0.5 * flameSize, lenScale * 0.68);
        this.nosCoreR.scale.set(0.5 * flameSize, 0.5 * flameSize, lenScale * 0.68);
        this.nosGlowMat.opacity = Math.min(0.78, this.nosGlowLevel * 0.72 * flicker);
        this.nosCoreMat.opacity = Math.min(0.95, this.nosGlowLevel * 0.92 * flicker);
        this.nosLight.position.set(
          this.renderPlayerX - rFx * (2.6 * REAL_CAR_VISUAL_SCALE),
          this.renderPlayerY + 0.42 * REAL_CAR_VISUAL_SCALE,
          this.renderPlayerZ - rFz * (2.6 * REAL_CAR_VISUAL_SCALE)
        );
        this.nosLight.intensity = this.nosGlowLevel * 7.5 * flicker;
      } else {
        if (this.nosFxGroup.visible) {
          this.nosFxGroup.visible = false;
        }
        if (this.nosLight.intensity !== 0) {
          this.nosLight.intensity = 0;
        }
      }

      if (p.nosActive) {
        // Smoothly ramp NOS cryogenic vapor (prevents mobile fillrate spikes on press)
        const nosEmitRate = (14 + 12 * this.nosGlowLevel) * emitScale;
        this.exhaustAcc += nosEmitRate * dt;
        const nNos = Math.min(2, Math.floor(this.exhaustAcc));
        if (nNos > 0) {
          this.exhaustAcc = Math.min(this.exhaustAcc - nNos, 0.5);
          for (let k = 0; k < nNos; k++) {
            this.smoke.spawn('nos', exX1, exY, exZ1, p.vx * 0.25 - fx * 9.0, 0.18, p.vz * 0.25 - fz * 9.0, 1.15);
            this.smoke.spawn('nos', exX2, exY, exZ2, p.vx * 0.25 - fx * 9.0, 0.18, p.vz * 0.25 - fz * 9.0, 1.15);
          }
        }
      } else {
        const exRate = (2.8 + controls.throttle * 9.5 + (speedKmh < 12 ? 2.2 : 0)) * emitScale;
        this.exhaustAcc += exRate * dt;
        const nEx = Math.floor(this.exhaustAcc);
        if (nEx > 0) {
          this.exhaustAcc -= nEx;
          const side = Math.random() > 0.5 ? 1 : -1;
          const exX = side > 0 ? exX1 : exX2;
          const exZ = side > 0 ? exZ1 : exZ2;
          this.smoke.spawn(
            'exhaust',
            exX,
            exY,
            exZ,
            p.vx * 0.3 - fx * (2.6 + controls.throttle * 3.8),
            0.35,
            p.vz * 0.3 - fz * (2.6 + controls.throttle * 3.8),
            0.45 + controls.throttle * 0.48
          );
        }
      }

      // 4) Subtle radiator steam only after extreme repeated major crashes (zero fire, zero dark burning smoke)
      if (this.allowDamage && p.damage > 90) {
        const steamSeverity = Math.min(0.65, (p.damage - 90) / 10);
        this.hoodSmokeAcc += (2.5 + steamSeverity * 4.5) * emitScale * dt;
        const nHood = Math.floor(this.hoodSmokeAcc);
        if (nHood > 0) {
          this.hoodSmokeAcc -= nHood;
          const hx = p.x + fx * 1.48 + (Math.random() - 0.5) * 0.35;
          const hz = p.z + fz * 1.48 + (Math.random() - 0.5) * 0.35;
          this.smoke.spawn(
            'engineSteam',
            hx,
            p.y + 0.92,
            hz,
            p.vx * 0.35,
            1.1 + steamSeverity * 0.8,
            p.vz * 0.35,
            0.35 + steamSeverity * 0.35
          );
        }
      } else {
        this.hoodSmokeAcc = 0;
      }

      // Engine fire/flames permanently disabled — cars never catch fire or explode during racing.

      // 4c) Off-road gravel/grass/sand, wet puddle water splashes & snow tire spray
      const isSnowSpray = (this.weather.snow > 0.35 || p.surface === 'snow') && speedKmh > 24;
      const isWaterSplash = (isWet || p.surface === 'water') && speedKmh > 28;
      if ((p.surface === 'gravel' || p.surface === 'dirt' || p.surface === 'offroad' || isWaterSplash || isSnowSpray) && speedKmh > 22) {
        this.chipAcc += (12 + (speedKmh / 120) * 18) * emitScale * dt;
        const nc = Math.floor(this.chipAcc);
        if (nc > 0) {
          this.chipAcc -= nc;
          const chipKind = isWaterSplash
            ? 'water'
            : isSnowSpray
              ? 'snow'
              : this.sampler.track.biome === 'desert'
                ? 'sand'
                : this.sampler.track.biome === 'forest'
                  ? 'grass'
                  : 'gravel';
          const side = Math.random() > 0.5 ? 1 : -1;
          this.vfx.emitSurfaceChips(
            p.x - fx * 1.5 + rx * 0.9 * side,
            p.y + 0.14,
            p.z - fz * 1.5 + rz * 0.9 * side,
            p.vx,
            p.vz,
            chipKind
          );
        }
      }

      // 5) Hard collision dust/smoke burst + HDR sparks, bouncing debris & broken glass shards
      if (this.pendingImpactSmoke > 0.25) {
        const bursts = Math.min(12, Math.round((4 + this.pendingImpactSmoke * 7) * emitScale));
        for (let b = 0; b < bursts; b++) {
          const ang = (b / Math.max(1, bursts)) * Math.PI * 2 + Math.random() * 0.4;
          this.smoke.spawn(
            'impact',
            p.x + fx * 0.6 + Math.cos(ang) * 1.2,
            p.y + 0.45,
            p.z + fz * 0.6 + Math.sin(ang) * 1.2,
            Math.cos(ang) * (2.5 + Math.random() * 3.0),
            0.9 + Math.random() * 1.5,
            Math.sin(ang) * (2.5 + Math.random() * 3.0),
            0.65 + this.pendingImpactSmoke * 0.65
          );
        }
        this.vfx.emitCollision(
          p.x + fx * 0.85,
          p.y + 0.55,
          p.z + fz * 0.85,
          p.vx,
          p.vz,
          this.pendingImpactSmoke,
          this.carColor
        );
        this.pendingImpactSmoke = 0;
      }

      // 6) Nearby AI & remote multiplayer racers drifting / wet spray
      this.aiSmokeAcc += dt;
      if (this.aiSmokeAcc >= 0.055) {
        this.aiSmokeAcc = 0;
        for (const ai of this.aiRigs) {
          const ap = ai.physics;
          const dSq = (ap.x - p.x) * (ap.x - p.x) + (ap.z - p.z) * (ap.z - p.z);
          if (dSq > 140 * 140) continue;
          const aSpd = Math.hypot(ap.vx, ap.vz) * 3.6;
          if (aSpd < 28) continue;
          if (ap.slipRatio > 0.24 || isWet || ap.surface === 'gravel' || ap.surface === 'dirt' || ap.surface === 'offroad') {
            const afx = Math.sin(ap.yaw);
            const afz = Math.cos(ap.yaw);
            const arx = -afz;
            const arz = afx;
            const k = ap.slipRatio > 0.35 ? 'tire' : this.resolveWheelSmokeKind(isWet, ap.surface);
            const side = Math.random() > 0.5 ? 1 : -1;
            this.smoke.spawn(
              k,
              ap.x - afx * 1.5 + arx * 0.9 * side,
              ap.y + 0.24,
              ap.z - afz * 1.5 + arz * 0.9 * side,
              ap.vx * 0.3 - afx * 1.8,
              k === 'spray' ? 1.6 : 0.75,
              ap.vz * 0.3 - afz * 1.8,
              0.55 + Math.min(0.65, ap.slipRatio)
            );
          }
        }
        for (const entry of this.remoteRigs.values()) {
          const dSq = (entry.rx - p.x) * (entry.rx - p.x) + (entry.rz - p.z) * (entry.rz - p.z);
          if (dSq > 140 * 140 || entry.state.speedKmh < 32) continue;
          const turningHard = Math.abs(entry.state.steerAngle) > 0.24;
          if (turningHard || isWet) {
            const rfx = Math.sin(entry.ryaw);
            const rfz = Math.cos(entry.ryaw);
            const k: SmokeKind = isWet ? 'spray' : 'tire';
            this.smoke.spawn(
              k,
              entry.rx - rfx * 1.5,
              entry.ry + 0.24,
              entry.rz - rfz * 1.5,
              -rfx * 2.0,
              k === 'spray' ? 1.5 : 0.75,
              -rfz * 2.0,
              turningHard ? 0.85 : 0.55
            );
          }
        }
      }
    }

    this.prevRearL.set(rlX, rlY, rlZ);
    this.prevRearR.set(rrX, rrY, rrZ);
    this.prevWheelValid = true;
    this.smoke.update(dt, this.camera);

    const windRadNow = this.elapsed * 0.04 + 0.65;
    const windMagNow = Math.max(0.6, this.weather.windSpeed * 0.35);
    const sunElevEnv = Math.sin(((this.weather.timeOfDay - 6) / 12) * Math.PI);
    const dayEnv = THREE.MathUtils.clamp((sunElevEnv + 0.14) / 0.55, 0, 1);
    const duskEnv = THREE.MathUtils.clamp(1 - Math.abs(sunElevEnv - 0.08) * 3.5, 0, 1);

    this.vfx.update(
      dt,
      p.x,
      p.y,
      p.z,
      Math.cos(windRadNow) * windMagNow,
      Math.sin(windRadNow) * windMagNow,
      this.weather.rain,
      this.weather.snow,
      dayEnv
    );
    this.cloudDome.update(
      this.elapsed,
      this.weather.windSpeed,
      Math.max(this.weather.cloudCover, this.weather.rain * 0.85, this.weather.snow * 0.7),
      dayEnv,
      duskEnv,
      this.sunLight.color,
      this.fog.color,
      p.x,
      p.z,
      this.smokeSunDir
    );

    this.updateWeatherParticles(dt);

    if (!this.isSoftwareGl && this.graphics.shadows) {
      const shadowFrustum = 88;
      const mapSz = this.sunLight.shadow.mapSize.width || 1024;
      const texel = (shadowFrustum * 2) / mapSz;
      const tx = Math.round(this.renderPlayerX / texel) * texel;
      const ty = Math.round(this.renderPlayerY / texel) * texel;
      const tz = Math.round(this.renderPlayerZ / texel) * texel;
      this.sunLight.target.position.set(tx, ty, tz);
      const sunAz = this.weather.timeOfDay * 0.26;
      const sunElev = Math.sin(((this.weather.timeOfDay - 6) / 12) * Math.PI);
      this.sunLight.position.set(
        tx + Math.cos(sunAz) * 140,
        Math.max(18, sunElev * 185 + 26),
        tz + Math.sin(sunAz) * 140
      );
    }

    this.postFx.setSpeedKmh(speedKmh);
    this.updateCamera(this.smoothedDt, speedKmh);

    this.audio.update({
      racing: this.isRacing,
      rpm: p.rpm,
      maxRpm: 8400,
      throttle: controls.throttle,
      speedKmh,
      slipRatio: p.slipRatio,
      rain: this.weather.rain,
      snow: this.weather.snow,
      windSpeed: this.weather.windSpeed,
      offroad: p.surface === 'offroad' || p.surface === 'gravel' || p.surface === 'dirt',
      surface: p.surface,
      steerPan: -controls.steer * 0.38,
      nosActive: p.nosActive,
      hornActive: controls.horn,
    });

    // Throttled React HUD telemetry (~15Hz racing, ~4Hz menu showcase to avoid React main-thread stutters)
    this.telemetryTimer += dt;
    if (this.telemetryTimer >= (this.isRacing ? 0.065 : 0.25)) {
      this.telemetryTimer = 0;
      const leaderboard = this.buildLeaderboard();
      const myPos = Math.max(1, leaderboard.findIndex((e) => e.isLocal) + 1);
      const modeScore =
        this.gameMode === 'drift_challenge'
          ? p.driftScore
          : this.gameMode === 'highway_racing'
            ? Math.round(this.highwayDistance)
            : this.gameMode === 'parking_challenge'
              ? this.parkedCount
              : 0;
      const parkingAligned =
        this.gameMode === 'parking_challenge' && this.parkingHoldTimer > 0.05;
      this.callbacks.onTelemetry(
        p.getTelemetry(myPos, leaderboard.length, this.assists.laps, controls, {
          fps: this.currentFps,
          mode: this.gameMode,
          modeTimerSec: this.modeTimerSec,
          modeScore,
          modeTarget: this.modeTarget,
          modeComplete: this.modeComplete,
          zoneAlert: this.zoneAlert,
          parkingAligned,
          parkingPct: Math.min(100, Math.round((this.parkingHoldTimer / 1.2) * 100)),
          headlightsOn: this.headlightsOn,
          collisions: this.collisionCount,
        }),
        leaderboard
      );
    }

    // Throttled multiplayer broadcast (~20Hz)
    if (this.isMultiplayer && this.isRacing) {
      this.broadcastTimer += dt;
      if (this.broadcastTimer >= 0.05) {
        this.broadcastTimer = 0;
        this.callbacks.onLocalStateBroadcast?.({
          x: Number(p.x.toFixed(2)),
          y: Number(p.y.toFixed(2)),
          z: Number(p.z.toFixed(2)),
          yaw: Number(p.yaw.toFixed(3)),
          pitch: Number(p.pitch.toFixed(3)),
          roll: Number(p.roll.toFixed(3)),
          speedKmh: Math.round(speedKmh),
          steerAngle: Number(p.steerAngle.toFixed(3)),
          braking: p.braking,
          lap: p.lap,
          progress: Number(p.getProgressScore(this.sampler.totalLength).toFixed(4)),
          finished: p.finished,
          finishTimeMs: p.finishTimeMs,
          bestLapMs: p.bestLapMs,
          collisions: this.collisionCount,
        });
      }
    }

    // Update volumetric atmospheric sunlight rays & scattering halo
    const sunElevNow = Math.sin(((this.weather.timeOfDay - 6) / 12) * Math.PI);
    const dayNow = THREE.MathUtils.clamp((sunElevNow + 0.14) / 0.55, 0, 1);
    const duskNow = THREE.MathUtils.clamp(1 - Math.abs(sunElevNow - 0.08) * 3.5, 0, 1);
    const overcastNow = Math.min(
      1,
      this.weather.cloudCover * 0.65 + this.weather.rain * 0.4 + this.weather.fog * 0.45
    );
    this.sunVolumetrics.update({
      anchorX: this.renderPlayerX,
      anchorY: this.renderPlayerY,
      anchorZ: this.renderPlayerZ,
      sunPos: this.sunLight.position,
      sunColor: this.sunLight.color,
      dayAmount: dayNow,
      duskAmount: duskNow,
      fogOrDust,
      overcast: overcastNow,
      time: this.elapsed,
      enabled: volWorld && !this.isSoftwareGl,
    });

    // Smart shadow map updates: live every frame while racing; dirty-gated in showroom/garage
    const shouldAutoShadow = this.isRacing && !this.isSoftwareGl && this.graphics.shadows;
    if (this.renderer.shadowMap.autoUpdate !== shouldAutoShadow) {
      this.renderer.shadowMap.autoUpdate = shouldAutoShadow;
    }
    if (!shouldAutoShadow && this.shadowDirty && this.renderer.shadowMap.enabled && !this.isSoftwareGl) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }

    this.updateWetRoadReflection();
    statsBegin();
    this.postFx.render(this.scene, this.camera);
    statsEnd();

    // Sample genuine renderer/memory/cache metrics at 4Hz (zero overhead in hot path)
    this.perfStatsAccumSec += dt;
    if (this.perfStatsAccumSec >= 0.25) {
      this.perfStatsAccumSec = 0;
      const carCache = getCarTemplateCacheStats();
      performanceMonitor.recordRenderInfo({
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        programs: this.renderer.info.programs?.length ?? 0,
        visibleObjects: this.scene.children.length,
        activePhysicsBodies:
          1 +
          this.aiRigs.length +
          (this.inOpenWorld ? this.traffic.agents.length : 0) +
          this.remoteRigs.size,
        carTemplatesCached: carCache.cached,
        propTemplatesCached: getWorldPropsCacheSize(),
        pendingCacheDisposals: carCache.pendingDisposals,
      });
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.loop);
    } else {
      this.frameId = requestAnimationFrame(this.loop);
    }
  };

  private ensureWetReflector(size: number): Reflector {
    if (this.wetReflector && this.wetReflectorSize === size) {
      return this.wetReflector;
    }
    if (this.wetReflector) {
      this.wetReflector.geometry.dispose();
      this.wetReflector.dispose();
      this.wetReflector = null;
    }
    const geo = new THREE.PlaneGeometry(4, 4);
    const refl = new Reflector(geo, {
      textureWidth: size,
      textureHeight: size,
      clipBias: 0.003,
      multisample: 0,
      color: 0xffffff,
    });
    refl.rotation.x = -Math.PI / 2;
    refl.visible = false;
    refl.frustumCulled = false;
    this.wetReflector = refl;
    this.wetReflectorSize = size;
    return refl;
  }

  private updateWetRoadReflection(): void {
    const uniforms =
      this.inOpenWorld && this.openWorld ? this.openWorld.roadUniforms : this.roadShaderUniforms;
    if (!uniforms) return;

    const wetness = Math.min(1, this.weather.rain * 1.15);
    const reflQuality = this.graphics.reflectionQuality ?? 'high';
    const allowPlanar =
      !this.showcaseCloseUp &&
      !this.isSoftwareGl &&
      this.graphics.reflections &&
      this.graphics.quality !== 'low' &&
      reflQuality !== 'low' &&
      (!this.isMobileDevice || this.graphics.quality === 'ultra') &&
      wetness > 0.06;

    if (!allowPlanar) {
      uniforms.uPlanarStrength.value = 0;
      uniforms.uReflectMap.value = getWetRoadFallbackTexture();
      return;
    }

    const res =
      this.graphics.quality === 'ultra' && !this.isMobileDevice
        ? 768
        : reflQuality === 'high' && this.graphics.quality === 'high'
          ? 512
          : 256;
    const refl = this.ensureWetReflector(res);

    // Throttle secondary scene reflection render pass on high/medium tiers to eliminate rain frame drops
    const stride = this.graphics.quality === 'ultra' ? 1 : this.graphics.quality === 'high' ? 2 : 3;
    this.wetReflectorFrameCounter = (this.wetReflectorFrameCounter + 1) % stride;
    if (this.wetReflectorFrameCounter !== 0 && uniforms.uReflectMap.value === refl.getRenderTarget().texture) {
      return;
    }

    // Prevent WebGL2 framebuffer feedback loop while rendering the mirrored reflection target
    uniforms.uPlanarStrength.value = 0;
    uniforms.uReflectMap.value = getWetRoadFallbackTexture();

    const prevRainVis = this.rainPoints?.visible ?? false;
    const prevSnowVis = this.snowPoints?.visible ?? false;
    if (this.rainPoints) this.rainPoints.visible = false;
    if (this.snowPoints) this.snowPoints.visible = false;

    refl.position.set(this.renderPlayerX, this.renderPlayerY - 0.02, this.renderPlayerZ);
    refl.updateMatrixWorld(true);
    refl.forceUpdate = true;
    refl.onBeforeRender(
      this.renderer,
      this.scene,
      this.camera,
      refl.geometry,
      refl.material as THREE.Material,
      null as unknown as THREE.Group
    );
    refl.visible = false;

    if (this.rainPoints) this.rainPoints.visible = prevRainVis;
    if (this.snowPoints) this.snowPoints.visible = prevSnowVis;

    this.invReflectorMat.copy(refl.matrixWorld).invert();
    const texMat = (refl.material as THREE.ShaderMaterial).uniforms.textureMatrix
      .value as THREE.Matrix4;
    uniforms.uReflectMatrix.value.copy(texMat).multiply(this.invReflectorMat);
    uniforms.uReflectMap.value = refl.getRenderTarget().texture;
    uniforms.uPlanarStrength.value = THREE.MathUtils.lerp(
      0.3,
      this.graphics.quality === 'ultra' ? 0.86 : 0.72,
      wetness
    );
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateWeatherParticles(dt: number): void {
    const rad = (this.weather.windAngle * Math.PI) / 180;
    const windMs = this.weather.windSpeed / 3.6;
    const wx = Math.cos(rad) * windMs * 0.45;
    const wz = Math.sin(rad) * windMs * 0.45;

    if (this.rainPoints && this.rainPositions && this.rainPoints.visible) {
      const pos = this.rainPositions;
      const limit = Math.min(pos.length, this.activeRainCount * 6);
      const drop = 36 + this.weather.rain * 18;
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      const cy = this.camera.position.y;
      const carVx = this.isRacing ? this.playerPhysics.vx : 0;
      const carVz = this.isRacing ? this.playerPhysics.vz : 0;
      const streakDx = wx * 0.045 - carVx * 0.022;
      const streakDz = wz * 0.045 - carVz * 0.022;
      for (let i = 0; i < limit; i += 6) {
        let x = pos[i] + wx * dt;
        let y = pos[i + 1] - drop * dt;
        let z = pos[i + 2] + wz * dt;
        if (y < cy - 12 || Math.abs(x - cx) > 52 || Math.abs(z - cz) > 52) {
          x = cx + (Math.random() - 0.5) * 86;
          y = cy + 16 + Math.random() * 24;
          z = cz + (Math.random() - 0.5) * 86;
        }
        pos[i] = x;
        pos[i + 1] = y;
        pos[i + 2] = z;
        pos[i + 3] = x + streakDx;
        pos[i + 4] = y - 1.55;
        pos[i + 5] = z + streakDz;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    if (this.snowPoints && this.snowPositions && this.snowPoints.visible) {
      const pos = this.snowPositions;
      const limit = Math.min(pos.length, this.activeSnowCount * 3);
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      const cy = this.camera.position.y;
      const fall = 3.2 + this.weather.snow * 3.8;
      for (let i = 0; i < limit; i += 3) {
        let x = pos[i] + (wx * 0.35 + Math.sin(this.elapsed * 1.4 + i) * 0.7) * dt;
        let y = pos[i + 1] - fall * dt;
        let z = pos[i + 2] + (wz * 0.35 + Math.cos(this.elapsed * 1.1 + i) * 0.7) * dt;
        if (y < cy - 8 || Math.abs(x - cx) > 54 || Math.abs(z - cz) > 54) {
          x = cx + (Math.random() - 0.5) * 90;
          y = cy + 14 + Math.random() * 24;
          z = cz + (Math.random() - 0.5) * 90;
        }
        pos[i] = x;
        pos[i + 1] = y;
        pos[i + 2] = z;
      }
      this.snowPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  private updateCamera(dt: number, speedKmh: number): void {
    const p = this.playerPhysics;
    const rxPos = this.renderPlayerX;
    const ryPos = this.renderPlayerY;
    const rzPos = this.renderPlayerZ;
    const rYaw = this.renderPlayerYaw;
    const rPitch = this.renderPlayerPitch;
    const rRoll = this.renderPlayerRoll;

    if (!this.isRacing) {
      const showIndoorGarage = this.showcaseCloseUp;
      this.trackGroup.visible = !showIndoorGarage;
      this.smoke.mesh.visible = !showIndoorGarage && (this.graphics.smokeQuality ?? 'high') !== 'off';
      this.vfx.group.visible = !showIndoorGarage;
      if (this.worldPropsGroup) this.worldPropsGroup.visible = !showIndoorGarage;

      if (showIndoorGarage && !this.showroomStage) {
        RectAreaLightUniformsLib.init();
        const grp = new THREE.Group();
        const tex = this.garageFloorTextures || createGarageFloorTextures(this.maxAnisotropy, this.graphics.quality !== 'low');
        this.garageFloorTextures = tex;

        // 1. Clean satin-clearcoat architectural concrete showroom floor (zero road markings / stripes)
        const floorGeo = new THREE.CircleGeometry(28, 64);
        floorGeo.rotateX(-Math.PI / 2);
        const uvAttr = floorGeo.attributes.uv;
        if (uvAttr) {
          floorGeo.setAttribute('uv2', new THREE.BufferAttribute(uvAttr.array.slice(0), 2));
        }
        const floorMat = new THREE.MeshPhysicalMaterial({
          map: tex.floorMap,
          normalMap: tex.floorNormalMap,
          normalScale: new THREE.Vector2(0.42, 0.42),
          roughnessMap: tex.floorRoughnessMap,
          aoMap: tex.floorAoMap,
          aoMapIntensity: 0.8,
          roughness: 0.72,
          metalness: 0.16,
          clearcoat: this.isSoftwareGl ? 0.2 : 0.42,
          clearcoatRoughness: 0.22,
          envMapIntensity: 1.28,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.position.y = -0.065;
        floorMesh.receiveShadow = true;

        // 2. Soft studio contact shadow disc beneath turntable (clean vertical separation -> no z-fighting)
        const aoPlaneGeo = new THREE.PlaneGeometry(9.4, 9.4);
        aoPlaneGeo.rotateX(-Math.PI / 2);
        const aoPlaneMat = new THREE.MeshBasicMaterial({
          map: tex.turntableAoMap,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        });
        const aoDisc = new THREE.Mesh(aoPlaneGeo, aoPlaneMat);
        aoDisc.position.y = -0.058;

        // 3. Elevated brushed-titanium circular turntable platform (top cleanly at y = -0.004)
        const baseGeo = new THREE.CylinderGeometry(3.38, 3.6, 0.052, 64);
        const baseMat = new THREE.MeshPhysicalMaterial({
          color: 0x0f141c,
          metalness: 0.74,
          roughness: 0.24,
          clearcoat: 0.35,
          clearcoatRoughness: 0.18,
          envMapIntensity: 1.48,
        });
        const base = new THREE.Mesh(baseGeo, baseMat);
        base.position.y = -0.029;
        base.receiveShadow = true;

        // 4. Single warm brushed-champagne bevel ring + subtle architectural cove glow ring
        const bevelGeo = new THREE.TorusGeometry(3.49, 0.028, 12, 64);
        const bevelMat = new THREE.MeshStandardMaterial({
          color: 0xd4af37,
          metalness: 0.88,
          roughness: 0.2,
          envMapIntensity: 1.55,
        });
        const bevelRing = new THREE.Mesh(bevelGeo, bevelMat);
        bevelRing.rotation.x = Math.PI / 2;
        bevelRing.position.y = -0.004;

        const coveGeo = new THREE.TorusGeometry(3.62, 0.012, 8, 64);
        const coveMat = new THREE.MeshBasicMaterial({
          color: 0xfde68a,
          transparent: true,
          opacity: 0.42,
        });
        const coveRing = new THREE.Mesh(coveGeo, coveMat);
        coveRing.rotation.x = Math.PI / 2;
        coveRing.position.y = -0.052;

        // 5. Enclosing matte charcoal garage studio cyclorama wall (prevents track/horizon leak during 360° orbit)
        const wallGeo = new THREE.CylinderGeometry(26, 26, 14, 48, 1, true);
        const wallMat = new THREE.MeshStandardMaterial({
          color: 0x0c0f15,
          roughness: 0.94,
          metalness: 0.08,
          side: THREE.BackSide,
        });
        const wallMesh = new THREE.Mesh(wallGeo, wallMat);
        wallMesh.position.y = 6.8;

        const ceilingGeo = new THREE.CircleGeometry(26.5, 48);
        ceilingGeo.rotateX(Math.PI / 2);
        const ceilingMesh = new THREE.Mesh(ceilingGeo, wallMat);
        ceilingMesh.position.y = 13.5;

        // Overhead studio softbox diffuser light bars & authentic RectAreaLight linear automotive reflections
        const diffuserMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
        const diffGeo = new THREE.PlaneGeometry(5.8, 0.46);
        diffGeo.rotateX(Math.PI / 2);
        for (const zOff of [-2.8, 0, 2.8]) {
          const bar = new THREE.Mesh(diffGeo, diffuserMat);
          bar.position.set(0, 6.9, zOff);
          grp.add(bar);
        }

        // Side studio vertical softbox strips (sculpt clearcoat highlights along car flanks)
        const sideStripGeo = new THREE.PlaneGeometry(4.2, 0.32);
        const sideStripL = new THREE.Mesh(sideStripGeo, diffuserMat);
        sideStripL.position.set(-8.6, 2.35, 0);
        sideStripL.rotation.y = Math.PI / 2;
        const sideStripR = new THREE.Mesh(sideStripGeo, diffuserMat);
        sideStripR.position.set(8.6, 2.35, 0);
        sideStripR.rotation.y = -Math.PI / 2;
        grp.add(sideStripL, sideStripR);

        if (!this.isSoftwareGl) {
          const topArea = new THREE.RectAreaLight(0xfffaf2, 6.2, 7.2, 4.8);
          topArea.position.set(0, 6.75, 0);
          topArea.lookAt(0, 0, 0);
          const sideAreaL = new THREE.RectAreaLight(0xdbeafe, 4.4, 6.0, 1.8);
          sideAreaL.position.set(-7.2, 2.5, 1.2);
          sideAreaL.lookAt(0, 0.85, 0);
          const sideAreaR = new THREE.RectAreaLight(0xffedd5, 3.9, 6.0, 1.8);
          sideAreaR.position.set(7.2, 2.5, -1.2);
          sideAreaR.lookAt(0, 0.85, 0);
          grp.add(topArea, sideAreaL, sideAreaR);
        }

        const keySpot = new THREE.PointLight(0xfff6e8, 3.6, 26, 1.35);
        keySpot.position.set(3.4, 5.6, 3.8);
        const rimFill = new THREE.PointLight(0xc7dcff, 2.35, 24, 1.45);
        rimFill.position.set(-4.4, 3.6, -4.0);

        grp.add(floorMesh, aoDisc, base, bevelRing, coveRing, wallMesh, ceilingMesh, keySpot, rimFill);
        this.scene.add(grp);
        this.showroomStage = grp;
      }

      if (this.showroomStage) {
        this.showroomStage.visible = showIndoorGarage;
        this.showroomStage.position.set(rxPos, ryPos, rzPos);
      }

      // Smooth interactive showcase camera (supports 360° orbit, Front/Rear/Side/Hero presets & zoom)
      const autoSpin = this.showcaseCloseUp
        ? this.showcasePreset === 'orbit'
          ? this.elapsed * 0.28
          : 0
        : this.elapsed * 0.1;
      const ang = rYaw + Math.PI * 0.5 - this.showcaseAngleOffset - autoSpin;
      const baseDist = this.showcaseCloseUp ? 6.9 : 8.6;
      const dist = baseDist * this.showcaseZoom;
      const elev = this.showcaseCloseUp
        ? this.showcasePreset === 'side'
          ? 1.55
          : 1.95
        : 2.35 + Math.sin(this.elapsed * 0.28) * 0.18;

      _vecA.set(rxPos + Math.cos(ang) * dist, ryPos + elev, rzPos + Math.sin(ang) * dist);
      _vecB.set(rxPos, ryPos + (this.showcaseCloseUp ? 0.66 : 0.78), rzPos);

      this.camPos.lerp(_vecA, 1 - Math.exp(-dt * 5.2));
      this.camLook.lerp(_vecB, 1 - Math.exp(-dt * 5.2));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.currentFov += ((this.showcaseCloseUp ? 40 : 44) - this.currentFov) * (1 - Math.exp(-dt * 4));
      if (Math.abs(this.camera.fov - this.currentFov) > 0.12) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    } else {
      this.trackGroup.visible = true;
      this.smoke.mesh.visible = (this.graphics.smokeQuality ?? 'high') !== 'off';
      this.vfx.group.visible = true;
      if (this.worldPropsGroup) this.worldPropsGroup.visible = true;
      for (const ai of this.aiRigs) ai.rig.root.visible = true;
      for (const remote of this.remoteRigs.values()) remote.rig.root.visible = true;
      if (this.showroomStage) this.showroomStage.visible = false;
    }

    const fx = Math.sin(rYaw);
    const fz = Math.cos(rYaw);
    const rx = -fz;
    const rz = fx;
    this.smoothedCamY += (ryPos - this.smoothedCamY) * (1 - Math.exp(-dt * 12));
    const camBaseY = this.smoothedCamY;

    // Camera sensitivity (0.5x .. 2.0x) actively drives tracking speed & corner look-ahead
    const camSens = Math.max(0.5, Math.min(2.0, this.graphics.cameraSensitivity || 1.0));
    const speedMs = speedKmh / 3.6;

    // No unwanted idle/speed/kerb shake; when explicitly enabled, apply only subtle soft impact feedback
    const shake =
      this.graphics.cameraShake && p.barrierHitIntensity > 0.08
        ? p.barrierHitIntensity * 0.11 * Math.sin(this.elapsed * 28)
        : 0;

    // Advance camera mode transition blend smoothly
    this.camModeBlend = Math.min(1, this.camModeBlend + dt * 5.2);

    // Base FOV + speed widening + smooth braking return toward normal FOV
    const baseFov = Math.max(52, Math.min(82, this.graphics.fov || 58));
    const speedNorm = Math.min(1, speedKmh / 240);
    const brakePullIn = p.braking ? Math.min(1, Math.max(0.2, -p.longitudinalG * 0.85)) : 0;
    const speedFovBoost =
      (speedNorm * 11 + speedNorm * speedNorm * 6) * (1 - brakePullIn * 0.65);
    const nosFovBoost = p.nosActive ? 3.2 : 0;
    let targetFov = baseFov + speedFovBoost + nosFovBoost;

    if (this.cameraMode === 'cockpit') {
      _vecA.set(
        rxPos + fx * 0.15 + rx * 0.42,
        ryPos + 1.38 + shake * 0.2,
        rzPos + fz * 0.15 + rz * 0.42
      );
      _vecB.set(
        rxPos + fx * 34 + rx * 0.1 + p.steerAngle * rx * 5.5,
        ryPos + 1.22 + rPitch * 3.2,
        rzPos + fz * 34 + rz * 0.1 + p.steerAngle * rz * 5.5
      );
      this.camera.position.copy(_vecA);
      this.camera.lookAt(_vecB);
      this.camera.rotation.z += rRoll * 0.22;
      targetFov = baseFov + 8 + speedFovBoost * 0.65 + nosFovBoost * 0.7;
    } else if (this.cameraMode === 'hood') {
      _vecA.set(
        rxPos + fx * 0.85,
        ryPos + 1.48 + shake * 0.2,
        rzPos + fz * 0.85
      );
      _vecB.set(
        rxPos + fx * 34 + p.steerAngle * rx * 4.5,
        ryPos + 1.1 + rPitch * 2.5,
        rzPos + fz * 34 + p.steerAngle * rz * 4.5
      );
      this.camera.position.copy(_vecA);
      this.camera.lookAt(_vecB);
      targetFov = baseFov + 3 + speedFovBoost * 0.8 + nosFovBoost * 0.8;
    } else if (this.cameraMode === 'front') {
      _vecA.set(rxPos + fx * 2.85, ryPos + 0.88 + shake * 0.25, rzPos + fz * 2.85);
      _vecB.set(rxPos + fx * 36, ryPos + 0.78, rzPos + fz * 36);
      this.camera.position.copy(_vecA);
      this.camera.lookAt(_vecB);
    } else if (this.cameraMode === 'side') {
      _vecA.set(rxPos + rx * 7.4 - fx * 0.9, camBaseY + 1.85, rzPos + rz * 7.4 - fz * 0.9);
      _vecB.set(rxPos + fx * 1.6, camBaseY + 0.98, rzPos + fz * 1.6);
      this.camPos.lerp(_vecA, 1 - Math.exp(-dt * 10));
      this.camLook.lerp(_vecB, 1 - Math.exp(-dt * 12));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    } else if (this.cameraMode === 'rear') {
      _vecA.set(rxPos - fx * 2.85, ryPos + 1.56, rzPos - fz * 2.85);
      _vecB.set(rxPos - fx * 34, ryPos + 1.18, rzPos - fz * 34);
      this.camera.position.copy(_vecA);
      this.camera.lookAt(_vecB);
    } else if (this.cameraMode === 'orbit') {
      const ang = this.elapsed * 0.42 + rYaw + Math.PI;
      _vecA.set(rxPos + Math.sin(ang) * 14, camBaseY + 6.5, rzPos + Math.cos(ang) * 14);
      _vecB.set(rxPos, camBaseY + 1.0, rzPos);
      this.camPos.lerp(_vecA, 1 - Math.exp(-dt * 6));
      this.camLook.lerp(_vecB, 1 - Math.exp(-dt * 8));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    } else {
      // Professional racing chase camera ('chase' | 'close' | 'far')
      const dims = this.getChaseBaseDimensions();

      // Tighter dynamic speed-based pullback: keeps car full-frame & slightly closer with clear road ahead
      let speedDistOffset = 0;
      if (speedKmh < 40) {
        speedDistOffset = -0.35 * (1 - speedKmh / 40);
      } else if (speedKmh < 140) {
        speedDistOffset = ((speedKmh - 40) / 100) * 0.65;
      } else {
        speedDistOffset = 0.65 + Math.min(1, (speedKmh - 140) / 150) * 0.7;
      }
      const accelLagTarget =
        Math.max(-0.35, Math.min(0.45, p.longitudinalG * 0.42)) + (p.nosActive ? 0.28 : 0);
      this.camAccelLag += (accelLagTarget - this.camAccelLag) * (1 - Math.exp(-dt * 6.2));
      const targetDist = Math.max(
        4.3,
        dims.dist + speedDistOffset + this.camAccelLag - brakePullIn * 0.28
      );
      this.camDist += (targetDist - this.camDist) * (1 - Math.exp(-dt * 5.8));

      const targetHeight =
        dims.height +
        Math.min(0.35, speedNorm * 0.24) +
        (p.braking ? -0.1 : 0);
      this.camHeight += (targetHeight - this.camHeight) * (1 - Math.exp(-dt * 6.0));

      // Blend vehicle yaw with velocity heading during forward driving so drifts stay cinematic & legible
      let desiredYaw = rYaw;
      if (speedMs > 5) {
        const velForwardDot = (p.vx * fx + p.vz * fz) / speedMs;
        if (velForwardDot > 0.2) {
          const velYaw = Math.atan2(p.vx, p.vz);
          let yawDiffVel = velYaw - rYaw;
          while (yawDiffVel > Math.PI) yawDiffVel -= Math.PI * 2;
          while (yawDiffVel < -Math.PI) yawDiffVel += Math.PI * 2;
          // Blend 35% velocity vector (more natural drift trailing without whipping)
          desiredYaw = rYaw + Math.max(-0.42, Math.min(0.42, yawDiffVel * 0.35));
        }
      }

      // Gently preview steering direction & upcoming corner angle on circuits
      let curveLookX = 0;
      let curveLookZ = 0;
      if (!this.inOpenWorld && !this.customModelGroup && this.sampler.totalLength > 20 && speedMs > 6) {
        const previewDist = Math.max(14, Math.min(38, speedMs * 0.65 + 10));
        const ahead = this.sampler.sampleAtDistance(p.distanceAlong + previewDist);
        const rawCurv = Math.max(-0.08, Math.min(0.08, ahead.curvature));
        const curveYawLead = Math.max(-0.22, Math.min(0.22, rawCurv * 2.4)) * camSens;
        desiredYaw += curveYawLead;
        curveLookX = (ahead.x - rxPos) * Math.min(0.22, Math.abs(rawCurv) * 4.5);
        curveLookZ = (ahead.z - rzPos) * Math.min(0.22, Math.abs(rawCurv) * 4.5);
      }

      if (!this.camYawReady) {
        this.camYaw = desiredYaw;
        this.camYawReady = true;
      } else {
        let dYaw = desiredYaw - this.camYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        // Exponential damping scaled by Camera Sensitivity (fast enough to prevent excessive lag)
        const yawFollowRate = (5.8 + Math.min(4.2, speedNorm * 3.5)) * (0.65 + camSens * 0.55);
        this.camYaw += dYaw * (1 - Math.exp(-dt * yawFollowRate));
      }

      const camAng = this.camYaw + this.chaseYawOffset;
      const cfx = Math.sin(camAng);
      const cfz = Math.cos(camAng);
      const crx = -cfz;
      const crz = cfx;

      // Gentle lateral steering lead so player clearly sees front tires pivot and nose lead the turn
      const targetSteerLook = p.steerAngle * (1.05 + speedNorm * 0.95) * camSens;
      this.camSteerLook += (targetSteerLook - this.camSteerLook) * (1 - Math.exp(-dt * 6.5));
      this.camCurveLookX += (curveLookX - this.camCurveLookX) * (1 - Math.exp(-dt * 4.5));
      this.camCurveLookZ += (curveLookZ - this.camCurveLookZ) * (1 - Math.exp(-dt * 4.5));

      let desiredCamX = rxPos - cfx * this.camDist + crx * (shake * 0.45);
      let desiredCamY = camBaseY + this.camHeight + shake * 0.35;
      let desiredCamZ = rzPos - cfz * this.camDist + crz * (shake * 0.45);

      // Anti-clipping 1: Spatial grid query over solid camera-blocking obstacles
      let clipScaleTarget = 1;
      if (this.inOpenWorld && this.unifiedCollisionGrid.count > 0) {
        const segDx = desiredCamX - rxPos;
        const segDz = desiredCamZ - rzPos;
        const minHitT = this.unifiedCollisionGrid.queryCameraRayClosestT(
          rxPos,
          rzPos,
          segDx,
          segDz,
          0.65
        );
        if (minHitT < 1) {
          clipScaleTarget = Math.max(0.32, minHitT - 0.06);
        }
      }
      // Pull in fast when approaching an obstacle, ease back out smoothly when clear
      const clipRate = clipScaleTarget < this.camAntiClipScale ? 18 : 4.5;
      this.camAntiClipScale +=
        (clipScaleTarget - this.camAntiClipScale) * (1 - Math.exp(-dt * clipRate));
      if (this.camAntiClipScale < 0.995) {
        desiredCamX = rxPos + (desiredCamX - rxPos) * this.camAntiClipScale;
        desiredCamZ = rzPos + (desiredCamZ - rzPos) * this.camAntiClipScale;
        desiredCamY += (1 - this.camAntiClipScale) * 1.15;
      }

      // Anti-clipping 2: keep camera safely above track/terrain elevation
      let minSafeY = camBaseY + 1.05;
      if (!this.inOpenWorld && !this.customModelGroup && this.sampler.totalLength > 20) {
        const camGround = this.sampler.queryClosest(desiredCamX, desiredCamZ);
        if (camGround.heightAtCar + 1.05 > minSafeY) {
          minSafeY = camGround.heightAtCar + 1.05;
        }
      } else if (this.inOpenWorld) {
        if (minSafeY < 1.05) minSafeY = 1.05;
      } else if (this.customModelGroup) {
        _vecC.set(desiredCamX, desiredCamY + 6, desiredCamZ);
        this.modelRaycaster.set(_vecC, this.modelRayDown);
        const hits = this.modelRaycaster.intersectObject(this.customModelGroup, true);
        if (hits.length > 0 && hits[0].point.y + 1.05 > minSafeY) {
          minSafeY = hits[0].point.y + 1.05;
        }
      }
      if (desiredCamY < minSafeY) desiredCamY = minSafeY;

      // Look-ahead target keeps the car nicely framed in lower-center while previewing the road ahead
      const lookForwardDist = 11.5 + speedNorm * 6.5;
      _vecA.set(desiredCamX, desiredCamY, desiredCamZ);
      _vecB.set(
        rxPos + fx * lookForwardDist + rx * this.camSteerLook + this.camCurveLookX,
        camBaseY + 1.12 + rPitch * 1.2,
        rzPos + fz * lookForwardDist + rz * this.camSteerLook + this.camCurveLookZ
      );

      const posRate = (11.5 + this.camModeBlend * 3.5) * (0.8 + camSens * 0.25);
      const lookRate = (14.5 + this.camModeBlend * 4.0) * (0.8 + camSens * 0.25);
      this.camPos.lerp(_vecA, 1 - Math.exp(-dt * posRate));
      this.camLook.lerp(_vecB, 1 - Math.exp(-dt * lookRate));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      // Subtle horizon-safe dynamic banking during high-G cornering (clamped ultra-low for comfort)
      const cornerBank = Math.max(-0.022, Math.min(0.022, rRoll * 0.24 * Math.min(1, speedNorm * 1.4)));
      this.camera.rotation.z += cornerBank;
    }

    // Dynamic speed-reactive FOV (smoothly pulls back during braking)
    const fovRate = p.braking ? 7.5 : 5.5;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-dt * fovRate));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.08) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private buildLeaderboard() {
    const len = this.sampler.totalLength;
    const rows: Array<{
      id: string;
      name: string;
      color: string;
      isLocal: boolean;
      lap: number;
      progress: number;
      speedKmh: number;
      finished: boolean;
      finishTimeMs: number | null;
    }> = [
      {
        id: 'local',
        name: this.playerName,
        color: this.carColor,
        isLocal: true,
        lap: this.playerPhysics.lap,
        progress: this.playerPhysics.getProgressScore(len),
        speedKmh: Math.round(Math.hypot(this.playerPhysics.vx, this.playerPhysics.vz) * 3.6),
        finished: this.playerPhysics.finished,
        finishTimeMs: this.playerPhysics.finishTimeMs,
      },
    ];

    for (const ai of this.aiRigs) {
      rows.push({
        id: ai.name,
        name: ai.name,
        color: ai.color,
        isLocal: false,
        lap: ai.physics.lap,
        progress: ai.physics.getProgressScore(len),
        speedKmh: Math.round(Math.hypot(ai.physics.vx, ai.physics.vz) * 3.6),
        finished: ai.physics.finished,
        finishTimeMs: ai.physics.finishTimeMs,
      });
    }

    for (const [id, entry] of this.remoteRigs.entries()) {
      rows.push({
        id,
        name: entry.state.name,
        color: entry.state.color,
        isLocal: false,
        lap: entry.state.lap,
        progress: entry.state.progress,
        speedKmh: entry.state.speedKmh,
        finished: entry.state.finished,
        finishTimeMs: entry.state.finishTimeMs,
      });
    }

    rows.sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });

    return rows;
  }

  public getTrackSampler(): TrackSampler {
    return this.sampler;
  }

  public getCarNormalizedPositions(): Array<{ id: string; color: string; x: number; z: number; isLocal: boolean }> {
    if (this.inOpenWorld && this.openWorld) {
      const mapOW = (x: number, z: number) => ({
        x: Math.max(4, Math.min(96, ((x + 600) / 1200) * 92 + 4)),
        z: Math.max(4, Math.min(60, ((z + 600) / 1200) * 56 + 4)),
      });
      const out: Array<{ id: string; color: string; x: number; z: number; isLocal: boolean }> = [];
      for (const z of this.openWorld.serviceZones) {
        const pt = mapOW(z.x, z.z);
        out.push({
          id: `zone-${z.id}`,
          color: z.kind === 'petrol' ? '#f59e0b' : z.kind === 'service' ? '#22c55e' : '#38bdf8',
          x: pt.x,
          z: pt.z,
          isLocal: false,
        });
      }
      if (this.gameMode === 'parking_challenge') {
        const bay = this.openWorld.parkingBays[this.activeParkingIdx];
        if (bay) {
          const bp = mapOW(bay.x, bay.z);
          out.push({ id: 'parking-target', color: '#eab308', x: bp.x, z: bp.z, isLocal: false });
        }
      }
      const me = mapOW(this.playerPhysics.x, this.playerPhysics.z);
      out.push({ id: 'local', color: this.carColor, x: me.x, z: me.z, isLocal: true });
      return out;
    }

    const mb = this.cachedMapBounds;
    const minX = mb ? mb.minX : -150;
    const minZ = mb ? mb.minZ : -150;
    const scale = mb ? mb.scale : 0.25;
    const ox = mb ? mb.ox : 7;
    const oz = mb ? mb.oz : 7;

    const mapPos = (x: number, z: number) => ({
      x: ox + (x - minX) * scale,
      z: oz + (z - minZ) * scale,
    });

    const out: Array<{ id: string; color: string; x: number; z: number; isLocal: boolean }> = [];
    const me = mapPos(this.playerPhysics.x, this.playerPhysics.z);
    out.push({ id: 'local', color: this.carColor, x: me.x, z: me.z, isLocal: true });

    for (const ai of this.aiRigs) {
      const m = mapPos(ai.physics.x, ai.physics.z);
      out.push({ id: ai.name, color: ai.color, x: m.x, z: m.z, isLocal: false });
    }
    for (const [id, entry] of this.remoteRigs.entries()) {
      const m = mapPos(entry.rx, entry.rz);
      out.push({ id, color: entry.state.color, x: m.x, z: m.z, isLocal: false });
    }
    return out;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    if (this.pmremDebounceTimer !== null) {
      window.clearTimeout(this.pmremDebounceTimer);
      this.pmremDebounceTimer = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('pointerdown', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('touchstart', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('touchmove', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('touchend', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('touchcancel', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleCanvasPrevent);
    this.renderer.domElement.removeEventListener('selectstart', this.handleCanvasPrevent);

    disposeStatsOverlay();
    if (this.customModelGroup) {
      disposeBvhTrees(this.customModelGroup);
    }
    this.clearAiCars();
    this.clearRemoteRacers();
    this.clearTrackGroup();
    this.openWorld?.dispose();
    this.openWorld = null;
    this.traffic.dispose();
    this.importedTemplates = [];
    disposeCarTemplateCache();
    disposeWorldPropsTemplateCache();
    this.playerRig?.dispose();
    if (this.showroomStage) {
      this.scene.remove(this.showroomStage);
      this.showroomStage.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
          const m = (o as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else m?.dispose();
        }
      });
      this.showroomStage = null;
    }
    this.garageFloorTextures?.dispose();
    this.garageFloorTextures = null;
    this.textures?.dispose();
    this.contactShadowFallback?.dispose();
    this.trackLampBeams?.dispose();
    this.sunVolumetrics.dispose();
    this.sunLight.shadow.map?.dispose();
    this.smoke.dispose();
    this.vfx.dispose();
    this.cloudDome.dispose();
    this.trackForest?.dispose();
    this.trackTerrain?.dispose();
    this.trackBuildings?.dispose();
    this.trackOcean?.dispose();
    this.trackRiver?.dispose();
    this.trackMountains?.dispose();
    this.clearWorldProps();
    if (this.collisionDebugGroup) {
      this.scene.remove(this.collisionDebugGroup);
      this.collisionDebugDispose?.();
      this.collisionDebugGroup = null;
      this.collisionDebugDispose = null;
    }
    this.postFx.dispose();
    if (this.wetReflector) {
      this.wetReflector.geometry.dispose();
      this.wetReflector.dispose();
      this.wetReflector = null;
    }
    this.scene.remove(this.nosFxGroup);
    this.scene.remove(this.nosLight);
    this.nosConeGeo.dispose();
    this.nosGlowMat.dispose();
    this.nosCoreMat.dispose();
    this.dynamicEnvRt?.dispose();
    this.audio.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

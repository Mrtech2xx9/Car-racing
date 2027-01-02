import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Archive,
  Award,
  BarChart3,
  Building2,
  CarFront,
  CheckCircle2,
  CloudRain,
  Coins,
  Cpu,
  Eye,
  EyeOff,
  FileArchive,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Lock,
  LogOut,
  Map as MapIcon,
  Menu,
  RefreshCw,
  RotateCw,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Trees,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { loadStoredCars } from '../game/carStorage';
import {
  AdminStatus,
  deleteAdminCar,
  deleteAdminMap,
  deleteAdminProp,
  fetchAdminCatalog,
  getAdminStatus,
  importCarUrlToServer,
  importMapUrlToServer,
  loginAdmin,
  logoutAdmin,
  replaceCarBinary,
  setupAdmin,
  subscribeAdminUnauthorized,
  updateAdminCar,
  updateAdminMap,
  updateAdminProp,
  updateAdminSettings,
  uploadCarBinary,
  uploadMapBinary,
  uploadPropBinary,
} from '../game/catalogClient';
import { loadStoredMaps } from '../game/trackStorage';
import {
  AdminAuditLog,
  BIOME_META,
  BannerItem,
  BiomeId,
  CAR_CATEGORIES,
  CAR_PAINT_OPTIONS,
  CarOwnershipMode,
  CarRarity,
  CareerLevelOverride,
  CatalogResponse,
  EconomyConfig,
  EnvPropKind,
  GameSettings,
  GraphicsQuality,
  NewsItem,
  ServerCarItem,
  ServerMapItem,
  ServerPropItem,
  ShopItem,
  WEATHER_PRESETS,
  WeatherOverrideConfig,
  WeatherPresetId,
  ZipImportRecord,
} from '../game/types';
import { AdminModelPreview } from './AdminModelPreview';
import {
  AdminPermissionsSection,
  AssetLibrarySection,
  BannerManagerSection,
  CareerManagerSection,
  EconomyRewardsSection,
  MultiplayerAdminSection,
  NewsEditorMini,
  PlayersAndSupportSection,
  PricingSection,
  ShopManagerSection,
  WeatherManagerSection,
  ZipImportSection,
} from './AdminSections';
import { BackupRestoreSection, AuditLogsSection } from './AdminSections';
import { UpgradeProgressionSection } from './AdminUpgradeManager';
import { AdminBulkGlbImport } from './AdminBulkGlbImport';
import { AdminTechStackSection } from './AdminTechStackSection';
import { AdminVehicleRealismSection } from './AdminVehicleRealismSection';
import { AdminEnvironmentRealismSection } from './AdminEnvironmentRealismSection';
import { AdminCollisionSection } from './AdminCollisionSection';
import { AdminOpenWorldSection } from './AdminOpenWorldSection';
import { AdminUniversalBulkImport } from './AdminUniversalBulkImport';
import { AdminWorldEditorSection } from './AdminWorldEditorSection';
import { AdminTrafficSection } from './AdminTrafficSection';
import { AdminPublishBar, AdminPublishSection } from './AdminPublishSection';
import { AdminAdManagerSection } from './AdminAdManagerSection';
import type { EnvAssetKind } from '../game/environmentRealismManager';

type LegacySection = 'overview' | 'cars' | 'maps' | 'props' | 'settings';
type AdminNavId =
  | 'dashboard'
  | 'publish'
  | 'ads'
  | 'open_world'
  | 'world_editor'
  | 'universal_import'
  | 'traffic'
  | 'cars'
  | 'vehicle_realism'
  | 'bulk'
  | 'zip'
  | 'nature'
  | 'environment'
  | 'env_realism'
  | 'collisions'
  | 'tracks'
  | 'banners'
  | 'shop'
  | 'pricing'
  | 'upgrades'
  | 'economy'
  | 'players'
  | 'career'
  | 'weather'
  | 'multiplayer'
  | 'settings'
  | 'library'
  | 'tech_stack'
  | 'backups'
  | 'audit'
  | 'permissions';

interface AdminPanelProps {
  adminToken: string | null;
  onTokenChange: (token: string | null) => void;
  onCatalogUpdated: () => Promise<void>;
  builtinTrackCount: number;
  initialSection?: LegacySection;
}

const LEGACY_MAP: Record<LegacySection, AdminNavId> = {
  overview: 'dashboard',
  cars: 'cars',
  maps: 'tracks',
  props: 'nature',
  settings: 'settings',
};

const NAV_ITEMS: Array<{
  id: AdminNavId;
  label: string;
  perm: string;
  Icon: typeof BarChart3;
}> = [
  { id: 'dashboard', label: 'Dashboard', perm: 'overview', Icon: BarChart3 },
  { id: 'publish', label: 'Publish & Versions', perm: 'settings', Icon: Upload },
  { id: 'ads', label: 'Ad Management', perm: 'settings', Icon: Coins },
  { id: 'open_world', label: 'Open World Maps', perm: 'env', Icon: Globe },
  { id: 'world_editor', label: '3D World Editor', perm: 'env', Icon: Sparkles },
  { id: 'universal_import', label: 'Universal Import', perm: 'env', Icon: Upload },
  { id: 'traffic', label: 'AI Traffic Manager', perm: 'settings', Icon: CarFront },
  { id: 'cars', label: 'Car GLB Manager', perm: 'cars', Icon: CarFront },
  { id: 'vehicle_realism', label: 'Vehicle Realism', perm: 'cars', Icon: Sparkles },
  { id: 'bulk', label: 'Bulk GLB Import', perm: 'cars', Icon: Layers },
  { id: 'zip', label: 'ZIP Import', perm: 'zip', Icon: FileArchive },
  { id: 'nature', label: 'Tree & Nature', perm: 'nature', Icon: Trees },
  { id: 'environment', label: 'Environment GLB', perm: 'env', Icon: Building2 },
  { id: 'env_realism', label: 'Environment Realism', perm: 'env', Icon: Sparkles },
  { id: 'collisions', label: 'Collision Manager', perm: 'env', Icon: Shield },
  { id: 'tracks', label: 'Track Manager', perm: 'tracks', Icon: MapIcon },
  { id: 'banners', label: 'Banner Manager', perm: 'banners', Icon: ImageIcon },
  { id: 'shop', label: 'Shop Manager', perm: 'shop', Icon: ShoppingBag },
  { id: 'pricing', label: 'Vehicle Pricing', perm: 'pricing', Icon: Tag },
  { id: 'upgrades', label: 'Upgrade Progression', perm: 'economy', Icon: TrendingUp },
  { id: 'economy', label: 'Coin & Rewards', perm: 'economy', Icon: Coins },
  { id: 'players', label: 'Players & Support', perm: 'players', Icon: Users },
  { id: 'career', label: 'Career 100 Levels', perm: 'career', Icon: Award },
  { id: 'weather', label: 'Weather Manager', perm: 'weather', Icon: CloudRain },
  { id: 'multiplayer', label: 'Multiplayer', perm: 'multiplayer', Icon: Globe },
  { id: 'settings', label: 'Game Settings', perm: 'settings', Icon: Settings },
  { id: 'library', label: 'Asset Library', perm: 'assets', Icon: FolderOpen },
  { id: 'tech_stack', label: '100 Tools & Graphics', perm: 'overview', Icon: Cpu },
  { id: 'backups', label: 'Backup & Restore', perm: 'settings', Icon: Archive },
  { id: 'audit', label: 'Activity Logs', perm: 'logs', Icon: Activity },
  { id: 'permissions', label: 'Admin Permissions', perm: 'super', Icon: Shield },
];

const NATURE_KINDS: EnvPropKind[] = ['tree', 'nature', 'rock'];
const ENV_KINDS: EnvPropKind[] = [
  'environment',
  'building',
  'house',
  'shop',
  'banner',
  'bridge',
  'tunnel',
  'mountain',
  'streetlight',
  'barrier',
  'sign',
  'spectator',
];

const NATURE_SUBCATS = [
  'pine_tree',
  'palm_tree',
  'oak_tree',
  'tropical_tree',
  'forest_vegetation',
  'bush',
  'grass',
  'flower',
  'rock',
  'plant',
  'fallen_log',
];

const ENV_SUBCATS: Array<[EnvPropKind, string]> = [
  ['building', 'Building'],
  ['house', 'House / Villa'],
  ['shop', 'Shop / Garage'],
  ['environment', 'Roadside / Scenery'],
  ['bridge', 'Bridge'],
  ['tunnel', 'Tunnel'],
  ['mountain', 'Mountain / Hill'],
  ['streetlight', 'Streetlight'],
  ['barrier', 'Barrier / Fence'],
  ['sign', 'Track Sign / Arch'],
  ['banner', 'Trackside Banner'],
  ['spectator', 'Spectator Area'],
];

const DEFAULT_ECONOMY: EconomyConfig = {
  dailyRewards7Day: [1000, 1500, 2000, 2500, 3500, 4500, 6000],
  mpPositionRewards: { 1: 12000, 2: 8000, 3: 5500, 4: 3500, 5: 2500, 6: 2000, 7: 1500, 8: 1500 },
  careerCleanRaceBonus: 1500,
  careerAllObjectivesBonus: 2000,
  careerFirstCompletionBonus: 5000,
  careerChampionshipBonus: 15000,
  openWorldDiscoverCoins: 500,
  openWorldLandmarkCoins: 1500,
  openWorldDistanceCoins: 2000,
  openWorldCleanBonus: 1000,
  upgradePrices: {
    engine: 2000,
    turbo: 3000,
    brakes: 1500,
    tires: 1000,
    suspension: 1800,
    gearbox: 2200,
    ecu: 2500,
  },
  customizationPrices: {
    paintStandard: 0,
    paintMetallic: 500,
    paintPremium: 1500,
    decal: 800,
    wheels: 1200,
    spoiler: 1500,
    bodyKit: 3000,
    neon: 1000,
    plate: 500,
  },
};

const DEFAULT_WEATHER_OV: WeatherOverrideConfig = {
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

function detectFormat(nameOrUrl: string): 'glb' | 'gltf' | 'obj' | 'stl' | null {
  const clean = nameOrUrl.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.glb')) return 'glb';
  if (clean.endsWith('.gltf')) return 'gltf';
  if (clean.endsWith('.obj')) return 'obj';
  if (clean.endsWith('.stl')) return 'stl';
  return null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function hasPerm(status: AdminStatus | null, perm: string): boolean {
  if (!status?.authenticated) return false;
  if (status.role === 'super_admin') return true;
  if (perm === 'overview') return true;
  if (perm === 'super') return false;
  return Boolean(status.permissions?.includes('*') || status.permissions?.includes(perm));
}

export function AdminPanel({
  adminToken,
  onTokenChange,
  onCatalogUpdated,
  builtinTrackCount,
  initialSection = 'overview',
}: AdminPanelProps) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthUsername, setReauthUsername] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [reauthLoading, setReauthLoading] = useState(false);

  const [section, setSection] = useState<AdminNavId>(LEGACY_MAP[initialSection] || 'dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewModel, setPreviewModel] = useState<{
    title: string;
    url: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    yawOffsetDeg?: number;
    vehicleId?: string;
    envAssetId?: string;
    envKind?: EnvAssetKind;
    initialMode?: 'enhanced' | 'original';
  } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Car upload form
  const [carName, setCarName] = useState('');
  const [carCategory, setCarCategory] = useState<string>('Supercars');
  const [carPrice, setCarPrice] = useState(250000);
  const [carRarity, setCarRarity] = useState<CarRarity>('RARE');
  const [carOwnership, setCarOwnership] = useState<CarOwnershipMode>('purchasable');
  const [carEngineSpec, setCarEngineSpec] = useState('V8 Twin-Turbo');
  const [carPowerHp, setCarPowerHp] = useState(650);
  const [carWeightKg, setCarWeightKg] = useState(1420);
  const [carTopSpeed, setCarTopSpeed] = useState(7);
  const [carAccel, setCarAccel] = useState(7);
  const [carHandling, setCarHandling] = useState(7);
  const [carBraking, setCarBraking] = useState(7);
  const [carPublished, setCarPublished] = useState(true);
  const [carUrl, setCarUrl] = useState('');
  const carFileRef = useRef<HTMLInputElement | null>(null);
  const replaceCarRef = useRef<HTMLInputElement | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  // Nature / Environment upload form
  const [natureSub, setNatureSub] = useState<string>('pine_tree');
  const [natureBiomes, setNatureBiomes] = useState<BiomeId[]>(['forest', 'alpine']);
  const [natureCollision, setNatureCollision] = useState(false);
  const [natureLod, setNatureLod] = useState<'auto' | 'low' | 'medium' | 'high'>('auto');
  const [natureDensity, setNatureDensity] = useState(1.0);
  const natureFileRef = useRef<HTMLInputElement | null>(null);

  const [envKind, setEnvKind] = useState<EnvPropKind>('building');
  const [envBiomes, setEnvBiomes] = useState<BiomeId[]>(['metro', 'grandprix']);
  const envFileRef = useRef<HTMLInputElement | null>(null);

  // Track map upload form
  const [mapName, setMapName] = useState('');
  const [mapBiome, setMapBiome] = useState<BiomeId>('grandprix');
  const [mapScale, setMapScale] = useState(1);
  const [mapUrl, setMapUrl] = useState('');
  const mapFileRef = useRef<HTMLInputElement | null>(null);

  const cars: ServerCarItem[] = catalog?.cars || [];
  const maps: ServerMapItem[] = catalog?.maps || [];
  const propsList: ServerPropItem[] = catalog?.props || [];
  const banners: BannerItem[] = catalog?.banners || [];
  const shopItems: ShopItem[] = catalog?.shopItems || [];
  const careerOverrides: Record<string, CareerLevelOverride> = catalog?.careerOverrides || {};
  const weatherOverrides: WeatherOverrideConfig = catalog?.weatherOverrides || DEFAULT_WEATHER_OV;
  const economyConfig: EconomyConfig = catalog?.economyConfig || DEFAULT_ECONOMY;
  const news: NewsItem[] = catalog?.news || [];
  const recentAudit: AdminAuditLog[] = catalog?.recentAudit || [];
  const zipImports: ZipImportRecord[] = catalog?.zipImports || [];
  const settings: GameSettings | null = catalog?.settings || null;
  const stats = catalog?.stats;

  const refreshAdminData = async (token: string) => {
    const data = await fetchAdminCatalog(token);
    setCatalog(data);
  };

  useEffect(() => {
    return subscribeAdminUnauthorized((msg) => {
      setReauthUsername((prev) =>
        prev || (status?.username && status.username !== 'SuperAdmin' ? status.username : '')
      );
      setReauthError(msg || 'Admin session expired on the server. Re-enter password to continue.');
      setReauthOpen(true);
    });
  }, [status?.username]);

  useEffect(() => {
    let cancelled = false;
    void getAdminStatus(adminToken)
      .then((s) => {
        if (cancelled) return;
        setStatus(s);
        if (s.authenticated && adminToken) {
          setReauthOpen(false);
          setReauthError(null);
          void refreshAdminData(adminToken).catch(() => onTokenChange(null));
        } else if (adminToken && !s.authenticated) {
          if (catalog) {
            setReauthError('Admin session expired on the server. Re-enter password to continue.');
            setReauthOpen(true);
          } else {
            onTokenChange(null);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setAuthError('Unable to reach server.');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminToken, onTokenChange]);

  useEffect(() => {
    setSection(LEGACY_MAP[initialSection] || 'dashboard');
  }, [initialSection]);

  const flashSuccess = (msg: string) => {
    setErrorMsg(null);
    setSuccessMsg(msg);
  };
  const flashError = (msg: string) => {
    setSuccessMsg(null);
    setErrorMsg(msg);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!status) return;
    if (!status.configured && !status.usesEnvSecret) {
      if (password.length < 8) {
        setAuthError('Choose a Super Admin password with at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
      setAuthLoading(true);
      try {
        const res = await setupAdmin(password);
        setPassword('');
        setConfirmPassword('');
        onTokenChange(res.token);
        setStatus({
          configured: true,
          usesEnvSecret: false,
          authenticated: true,
          username: res.username,
          role: res.role,
          permissions: res.permissions,
        });
        await refreshAdminData(res.token);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Setup failed.');
      } finally {
        setAuthLoading(false);
      }
      return;
    }

    setAuthLoading(true);
    try {
      const res = await loginAdmin(password, username.trim() || undefined);
      setPassword('');
      onTokenChange(res.token);
      setStatus({
        configured: true,
        usesEnvSecret: status.usesEnvSecret,
        authenticated: true,
        username: res.username,
        role: res.role,
        permissions: res.permissions,
      });
      await refreshAdminData(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin(adminToken);
    setReauthOpen(false);
    setReauthPassword('');
    setReauthError(null);
    onTokenChange(null);
    setCatalog(null);
    setStatus((prev) =>
      prev ? { ...prev, authenticated: false, username: null, role: null, permissions: [] } : prev
    );
  };

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthError(null);
    if (!reauthPassword.trim()) {
      setReauthError('Enter your admin password.');
      return;
    }
    setReauthLoading(true);
    try {
      const res = await loginAdmin(reauthPassword, reauthUsername.trim() || undefined);
      setReauthPassword('');
      setReauthError(null);
      setReauthOpen(false);
      onTokenChange(res.token);
      setStatus((prev) => ({
        configured: true,
        usesEnvSecret: Boolean(prev?.usesEnvSecret),
        authenticated: true,
        username: res.username,
        role: res.role,
        permissions: res.permissions,
      }));
      await refreshAdminData(res.token);
      await onCatalogUpdated();
      flashSuccess('Admin session restored! Your current screen & queued items were kept.');
    } catch (err) {
      setReauthError(err instanceof Error ? err.message : 'Invalid admin password.');
    } finally {
      setReauthLoading(false);
    }
  };

  const reloadAll = async () => {
    if (!adminToken) return;
    await refreshAdminData(adminToken);
    await onCatalogUpdated();
  };

  const handleUploadCar = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setBusyMsg('Uploading GLB vehicle model(s)...');
    let count = 0;
    try {
      for (const file of files) {
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        const label =
          files.length === 1 && carName.trim()
            ? carName.trim()
            : file.name.replace(/\.(glb|gltf|obj|stl)$/i, '');
        await uploadCarBinary(adminToken, file, {
          name: label,
          category: carCategory,
          format: fmt,
          price: carPrice,
          rarity: carRarity,
          stars: carRarity === 'LEGENDARY' ? 5 : carRarity === 'EPIC' ? 4 : carRarity === 'RARE' ? 3 : 2,
          ownershipMode: carOwnership,
          engineSpec: carEngineSpec,
          powerHp: carPowerHp,
          weightKg: carWeightKg,
          topSpeed: carTopSpeed,
          acceleration: carAccel,
          handling: carHandling,
          braking: carBraking,
          published: carPublished,
          sourceLabel: `Admin · ${fmt.toUpperCase()}`,
        });
        count++;
      }
      setCarName('');
      await reloadAll();
      flashSuccess(`Uploaded ${count} vehicle(s). Existing player garages were not modified.`);
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Vehicle upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleReplaceCarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = replaceTargetId;
    setReplaceTargetId(null);
    if (!file || !targetId || !adminToken) return;
    const fmt = detectFormat(file.name);
    if (!fmt) {
      flashError('Unsupported model format. Use .glb, .gltf, .obj, or .stl.');
      return;
    }
    setBusyMsg('Replacing vehicle 3D model...');
    try {
      await replaceCarBinary(adminToken, targetId, file, fmt);
      await reloadAll();
      flashSuccess('Vehicle 3D file replaced.');
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Could not replace car file.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportCarUrl = async () => {
    if (!adminToken || !carUrl.trim()) return;
    setBusyMsg('Importing vehicle from URL...');
    try {
      await importCarUrlToServer(adminToken, {
        url: carUrl.trim(),
        name: carName.trim() || undefined,
        category: carCategory,
        topSpeed: carTopSpeed,
        acceleration: carAccel,
        handling: carHandling,
      });
      setCarUrl('');
      setCarName('');
      await reloadAll();
      flashSuccess('Vehicle imported from URL.');
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'URL import failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleUploadNature = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setBusyMsg('Uploading nature asset(s)...');
    let count = 0;
    try {
      for (const file of files) {
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        const kind: EnvPropKind = natureSub === 'rock' ? 'rock' : natureSub.includes('tree') ? 'tree' : 'nature';
        await uploadPropBinary(adminToken, file, {
          kind,
          subCategory: natureSub,
          name: file.name.replace(/\.(glb|gltf|obj|stl)$/i, ''),
          format: fmt,
          collision: natureCollision,
          lodLevel: natureLod,
          density: natureDensity,
          assignedBiomes: natureBiomes,
        });
        count++;
      }
      await reloadAll();
      flashSuccess(`Uploaded ${count} tree/nature asset(s).`);
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Nature upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleUploadEnv = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setBusyMsg('Uploading environment asset(s)...');
    let count = 0;
    try {
      for (const file of files) {
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        await uploadPropBinary(adminToken, file, {
          kind: envKind,
          name: file.name.replace(/\.(glb|gltf|obj|stl)$/i, ''),
          format: fmt,
          assignedBiomes: envBiomes,
        });
        count++;
      }
      await reloadAll();
      flashSuccess(`Uploaded ${count} environment asset(s).`);
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Environment upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleUploadMap = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setBusyMsg('Uploading 3D track map(s)...');
    let count = 0;
    try {
      for (const file of files) {
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        await uploadMapBinary(adminToken, file, {
          name: files.length === 1 && mapName.trim() ? mapName.trim() : file.name.replace(/\.(glb|gltf|obj|stl)$/i, ''),
          biome: mapBiome,
          format: fmt,
          modelScale: mapScale,
        });
        count++;
      }
      setMapName('');
      await reloadAll();
      flashSuccess(`Uploaded ${count} 3D track map(s).`);
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Track upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportMapUrl = async () => {
    if (!adminToken || !mapUrl.trim()) return;
    setBusyMsg('Importing 3D track from URL...');
    try {
      await importMapUrlToServer(adminToken, {
        url: mapUrl.trim(),
        name: mapName.trim() || undefined,
        biome: mapBiome,
        modelScale: mapScale,
      });
      setMapUrl('');
      setMapName('');
      await reloadAll();
      flashSuccess('3D map imported from URL.');
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Map URL import failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePatchSettings = async (patch: Partial<GameSettings>) => {
    if (!adminToken) return;
    try {
      const updated = await updateAdminSettings(adminToken, patch);
      setCatalog((prev) => (prev ? { ...prev, settings: updated } : prev));
      await onCatalogUpdated();
      flashSuccess('Game settings saved.');
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const handleMigrateBrowser = async () => {
    if (!adminToken) return;
    setBusyMsg('Checking browser storage for legacy local assets...');
    try {
      const [localCars, localMaps] = await Promise.all([loadStoredCars(), loadStoredMaps()]);
      let mc = 0;
      let mm = 0;
      for (const lc of localCars) {
        const resp = await fetch(lc.url);
        const blob = await resp.blob();
        URL.revokeObjectURL(lc.url);
        await uploadCarBinary(adminToken, blob, {
          name: lc.name,
          category: 'Supercars',
          format: lc.format === 'builtin' ? 'glb' : lc.format,
          yawOffsetDeg: lc.yawOffsetDeg,
          scale: lc.scale,
        });
        mc++;
      }
      for (const lm of localMaps) {
        if (!lm.modelUrl) continue;
        const resp = await fetch(lm.modelUrl);
        const blob = await resp.blob();
        URL.revokeObjectURL(lm.modelUrl);
        await uploadMapBinary(adminToken, blob, {
          name: lm.name,
          biome: lm.biome,
          format: lm.modelFormat || 'glb',
          modelScale: lm.modelScale ?? 1,
        });
        mm++;
      }
      await reloadAll();
      flashSuccess(
        mc === 0 && mm === 0
          ? 'No legacy browser assets found.'
          : `Migrated ${mc} car(s) and ${mm} map(s) to server catalog.`
      );
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Migration failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const confirmOrDelete = async (key: string, fn: () => Promise<void>) => {
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    setConfirmDeleteKey(null);
    try {
      await fn();
      await reloadAll();
    } catch (err) {
      flashError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  // Unauthenticated Sign-In / First-Run Claim
  if (!adminToken || !status?.authenticated) {
    const isFirstRun = Boolean(status && !status.configured && !status.usesEnvSecret);
    return (
      <div className="mx-auto w-full max-w-md rounded-2xl border border-amber-400/25 bg-zinc-950/96 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-amber-400/60 shadow-lg"
          />
          <div>
            <h2 className="font-display text-xl font-black italic tracking-wide text-white">
              {isFirstRun ? 'CLAIM SUPER ADMIN' : 'ADMIN CONTROL CENTER'}
            </h2>
            <p className="text-xs text-zinc-400">
              {isFirstRun
                ? 'Create your primary Super Admin password to unlock role-based controls.'
                : 'Server-authenticated sign in for authorized administrators.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleAuthSubmit} className="mt-5 flex flex-col gap-3">
          {!isFirstRun && (
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username (leave blank for primary Super Admin)"
              autoComplete="username"
              className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
          )}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isFirstRun ? 'Create password (min 8 chars)' : 'Enter admin password'}
            autoComplete={isFirstRun ? 'new-password' : 'current-password'}
            className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
          />
          {isFirstRun && (
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm password"
              autoComplete="new-password"
              className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
          )}
          <button
            type="submit"
            disabled={authLoading || !status}
            className="w-full rounded-lg bg-gradient-to-r from-red-600 to-amber-500 px-4 py-2.5 font-display text-sm font-bold tracking-wider text-white hover:brightness-110 disabled:opacity-50"
          >
            {authLoading ? 'VERIFYING...' : isFirstRun ? 'ACTIVATE CONTROL CENTER' : 'SIGN IN'}
          </button>
        </form>

        {authError && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{authError}</span>
          </div>
        )}
      </div>
    );
  }

  const natureProps = propsList.filter((p) => NATURE_KINDS.includes(p.kind));
  const envProps = propsList.filter((p) => ENV_KINDS.includes(p.kind));
  const kpis = [
    { label: 'Registered Players', val: stats?.registeredPlayers ?? 0, tone: 'text-white' },
    { label: 'Active Players', val: stats?.activePlayers ?? catalog?.activePlayers ?? 0, tone: 'text-emerald-300' },
    { label: 'Total Vehicles', val: stats?.totalVehicles ?? cars.length, tone: 'text-amber-300' },
    { label: 'Imported GLB Models', val: stats?.importedGlbModels ?? cars.length + maps.length + propsList.length, tone: 'text-sky-300' },
    { label: 'Tracks', val: (stats?.tracksCount ?? maps.length) + builtinTrackCount, tone: 'text-white' },
    { label: 'Environment Assets', val: stats?.envAssetsCount ?? propsList.length, tone: 'text-emerald-300' },
    { label: 'Banners', val: stats?.bannersCount ?? banners.length, tone: 'text-amber-300' },
    { label: 'Shop Items', val: stats?.shopItemsCount ?? shopItems.length, tone: 'text-sky-300' },
    { label: 'Completed Races', val: stats?.completedRaces ?? 0, tone: 'text-white' },
    { label: 'Multiplayer Matches', val: stats?.multiplayerMatches ?? 0, tone: 'text-amber-300' },
    { label: 'Storage Usage', val: formatBytes(stats?.storageBytes ?? 0), tone: 'text-zinc-200' },
    { label: 'Recent Activities', val: recentAudit.length, tone: 'text-zinc-200' },
  ];

  const renderSidebar = () => (
    <nav className="flex h-full flex-col justify-between overflow-y-auto bg-zinc-950/98 p-2.5">
      <div className="space-y-0.5">
        {NAV_ITEMS.map(({ id, label, perm, Icon }) => {
          const allowed = hasPerm(status, perm);
          const active = section === id;
          return (
            <button
              key={id}
              disabled={!allowed}
              onClick={() => {
                setSection(id);
                setMobileNavOpen(false);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                active
                  ? 'bg-gradient-to-r from-red-600 to-amber-500/80 text-white'
                  : allowed
                    ? 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                    : 'cursor-not-allowed text-zinc-600'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
              {!allowed && <Lock className="ml-auto h-3 w-3 shrink-0" />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 border-t border-white/10 pt-2">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/40"
        >
          <LogOut className="h-3.5 w-3.5" />
          Logout
        </button>
      </div>
    </nav>
  );

  return (
    <div className="mx-auto flex h-full max-h-[84vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-amber-400/25 bg-zinc-950/96 shadow-2xl">
      {/* Hidden replace binary input */}
      <input
        ref={replaceCarRef}
        type="file"
        accept=".glb,.gltf,.obj,.stl"
        onChange={handleReplaceCarFile}
        className="sr-only"
      />

      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="rounded-lg border border-white/12 bg-zinc-900 p-1.5 text-zinc-300 lg:hidden"
            aria-label="Toggle admin navigation"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <img
            src="/logo.png"
            alt="DRAVYRON RACING"
            className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-amber-400/55"
          />
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-black italic tracking-wider text-white sm:text-base">
              DRAVYRON ADMIN CONTROL CENTER
            </div>
            <div className="truncate font-mono-tech text-[10px] text-zinc-400">
              {status.username || 'admin'} · {(status.role || 'super_admin').toUpperCase()}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void reloadAll()}
            className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>

      {/* Persistent Global Publish Control Bar */}
      <AdminPublishBar
        token={adminToken}
        publishStatus={catalog?.publishStatus}
        onRefresh={reloadAll}
        onOpenPublishTab={() => setSection('publish')}
        onSuccess={flashSuccess}
        onError={flashError}
      />

      {/* Status feedback */}
      {(busyMsg || successMsg || errorMsg) && (
        <div className="border-b border-white/10 px-5 py-2 text-xs">
          {busyMsg && <span className="text-amber-200">{busyMsg}</span>}
          {!busyMsg && successMsg && (
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> {successMsg}
            </span>
          )}
          {!busyMsg && errorMsg && (
            <span className="inline-flex items-center gap-1.5 text-red-300">
              <AlertCircle className="h-3.5 w-3.5" /> {errorMsg}
            </span>
          )}
        </div>
      )}

      {/* Body with 20-item Sidebar */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <aside className="hidden w-52 shrink-0 border-r border-white/10 lg:block">
          {renderSidebar()}
        </aside>
        {mobileNavOpen && (
          <div className="absolute inset-y-0 left-0 z-30 w-56 border-r border-white/15 bg-zinc-950 shadow-2xl lg:hidden">
            {renderSidebar()}
          </div>
        )}

        <div className="track-scroll min-w-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {/* 1. DASHBOARD */}
          {section === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {kpis.map((k) => (
                  <div key={k.label} className="rounded-xl border border-white/10 bg-zinc-900/70 p-3.5">
                    <div className="text-[11px] text-zinc-400">{k.label}</div>
                    <div className={`font-mono-tech mt-1 text-xl font-bold ${k.tone}`}>{k.val}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-4">
                  <div className="mb-2 text-xs font-semibold text-white">Recent Admin Activities</div>
                  {recentAudit.length === 0 ? (
                    <p className="text-xs text-zinc-500">No admin actions logged yet.</p>
                  ) : (
                    <div className="space-y-1.5 font-mono-tech text-[11px]">
                      {recentAudit.slice(0, 6).map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 border-b border-white/5 pb-1 last:border-0">
                          <span className="truncate text-zinc-200">
                            <span className="text-amber-300">{a.action}</span> · {a.details}
                          </span>
                          <span className="shrink-0 text-[10px] text-zinc-500">{a.actor}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4">
                  <div>
                    <div className="text-xs font-semibold text-white">Migrate Browser-Local GLB Files</div>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      Moves any legacy GLB cars or tracks stored only in this browser into the shared server asset library.
                    </p>
                  </div>
                  <button
                    onClick={handleMigrateBrowser}
                    disabled={Boolean(busyMsg)}
                    className="w-fit rounded-lg border border-white/15 bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700 disabled:opacity-50"
                  >
                    Migrate Browser Files
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. CAR GLB MANAGER */}
          {section === 'cars' && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
              <div className="space-y-3 xl:col-span-3">
                {cars.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-8 text-center text-xs text-zinc-400">
                    No GLB cars uploaded yet.
                  </div>
                ) : (
                  cars.map((car) => (
                    <div key={car.id} className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-white">
                            <CarFront className="h-4 w-4 text-red-400" />
                            <span className="truncate">{car.name}</span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-tech text-[9px] uppercase text-amber-300">
                              {car.ownershipMode || 'purchasable'}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono-tech text-[10px] text-zinc-400">
                            {car.category} · {car.format.toUpperCase()} · {formatBytes(car.fileSize)} · {(car.price ?? 250000).toLocaleString()} C · {car.rarity || 'RARE'}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            onClick={() =>
                              setPreviewModel({
                                title: car.name,
                                url: car.url,
                                format: car.format,
                                yawOffsetDeg: car.yawOffsetDeg,
                              })
                            }
                            className="rounded bg-zinc-800 px-2 py-1 text-[11px] text-amber-300 hover:bg-zinc-700"
                          >
                            3D View
                          </button>
                          <button
                            onClick={() => {
                              setReplaceTargetId(car.id);
                              replaceCarRef.current?.click();
                            }}
                            className="rounded bg-zinc-800 px-2 py-1 text-[11px] text-sky-300 hover:bg-zinc-700"
                          >
                            Replace
                          </button>
                          <button
                            onClick={async () => {
                              await updateAdminCar(adminToken, car.id, { published: !car.published });
                              await reloadAll();
                            }}
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                              car.published
                                ? 'border border-emerald-500/30 bg-emerald-950/60 text-emerald-300'
                                : 'bg-zinc-800 text-zinc-400'
                            }`}
                          >
                            {car.published ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                            {car.published ? 'Live' : 'Draft'}
                          </button>
                          <button
                            onClick={() =>
                              void confirmOrDelete(`car:${car.id}`, async () => {
                                await deleteAdminCar(adminToken, car.id);
                                flashSuccess(`Deleted ${car.name}.`);
                              })
                            }
                            onBlur={() => setConfirmDeleteKey((k) => (k === `car:${car.id}` ? null : k))}
                            className={`rounded p-1.5 text-[10px] ${
                              confirmDeleteKey === `car:${car.id}`
                                ? 'bg-red-600 px-2 font-semibold text-white'
                                : 'bg-zinc-800 text-zinc-400 hover:text-red-400'
                            }`}
                          >
                            {confirmDeleteKey === `car:${car.id}` ? 'Confirm?' : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <select
                          value={car.category}
                          onChange={async (e) => {
                            await updateAdminCar(adminToken, car.id, { category: e.target.value });
                            await reloadAll();
                          }}
                          className="rounded border border-white/12 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                        >
                          {CAR_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                        <select
                          value={car.ownershipMode || 'purchasable'}
                          onChange={async (e) => {
                            await updateAdminCar(adminToken, car.id, { ownershipMode: e.target.value as CarOwnershipMode });
                            await reloadAll();
                          }}
                          className="rounded border border-white/12 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                        >
                          <option value="purchasable">Purchasable</option>
                          <option value="free">Free (Starter)</option>
                          <option value="restricted">Restricted</option>
                        </select>
                        <select
                          value={car.rarity || 'RARE'}
                          onChange={async (e) => {
                            await updateAdminCar(adminToken, car.id, { rarity: e.target.value as CarRarity });
                            await reloadAll();
                          }}
                          className="rounded border border-white/12 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                        >
                          {(['COMMON', 'RARE', 'EPIC', 'LEGENDARY'] as CarRarity[]).map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                        <div className="flex gap-0.5 rounded bg-zinc-950 p-0.5">
                          {[0, 90, 180, 270].map((deg) => (
                            <button
                              key={deg}
                              onClick={async () => {
                                await updateAdminCar(adminToken, car.id, { yawOffsetDeg: deg });
                                await reloadAll();
                              }}
                              className={`flex-1 rounded py-1 font-mono-tech text-[9px] ${
                                car.yawOffsetDeg === deg ? 'bg-red-600 text-white' : 'text-zinc-400'
                              }`}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-[10px] text-zinc-400">
                        <label>
                          Speed {car.topSpeed}
                          <input type="range" min={1} max={10} value={car.topSpeed} onChange={(e) => void updateAdminCar(adminToken, car.id, { topSpeed: Number(e.target.value) }).then(reloadAll)} className="apex-slider" />
                        </label>
                        <label>
                          Accel {car.acceleration}
                          <input type="range" min={1} max={10} value={car.acceleration} onChange={(e) => void updateAdminCar(adminToken, car.id, { acceleration: Number(e.target.value) }).then(reloadAll)} className="apex-slider" />
                        </label>
                        <label>
                          Grip {car.handling}
                          <input type="range" min={1} max={10} value={car.handling} onChange={(e) => void updateAdminCar(adminToken, car.id, { handling: Number(e.target.value) }).then(reloadAll)} className="apex-slider" />
                        </label>
                        <label>
                          Brake {car.braking ?? 7}
                          <input type="range" min={1} max={10} value={car.braking ?? 7} onChange={(e) => void updateAdminCar(adminToken, car.id, { braking: Number(e.target.value) }).then(reloadAll)} className="apex-slider" />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2">
                        <div className="flex items-center gap-1">
                          {CAR_PAINT_OPTIONS.map((opt) => (
                            <button
                              key={opt.hex}
                              title={opt.name}
                              onClick={() => void updateAdminCar(adminToken, car.id, { defaultColor: opt.hex }).then(reloadAll)}
                              className={`h-4 w-4 rounded border ${car.defaultColor === opt.hex ? 'border-white' : 'border-white/15'}`}
                              style={{ backgroundColor: opt.hex }}
                            />
                          ))}
                        </div>
                        <span className="font-mono-tech text-[10px] text-zinc-400">
                          {car.engineSpec || 'V8'} · {car.powerHp ?? 620} HP · {car.weightKg ?? 1420} kg
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 xl:col-span-2">
                <div className="text-sm font-semibold text-white">Upload New Car GLB</div>
                <input value={carName} onChange={(e) => setCarName(e.target.value)} placeholder="Vehicle name" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={carCategory} onChange={(e) => setCarCategory(e.target.value)} className="rounded-lg border border-white/12 bg-zinc-950 px-2 py-2 text-xs text-white">
                    {CAR_CATEGORIES.filter((c) => c !== 'All').map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <select value={carRarity} onChange={(e) => setCarRarity(e.target.value as CarRarity)} className="rounded-lg border border-white/12 bg-zinc-950 px-2 py-2 text-xs text-white">
                    {(['COMMON', 'RARE', 'EPIC', 'LEGENDARY'] as CarRarity[]).map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-zinc-400">
                    Price (Coins)
                    <input type="number" min={0} value={carPrice} onChange={(e) => setCarPrice(Number(e.target.value))} className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
                  </label>
                  <label className="text-[10px] text-zinc-400">
                    Ownership Mode
                    <select value={carOwnership} onChange={(e) => setCarOwnership(e.target.value as CarOwnershipMode)} className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1.5 text-xs text-white">
                      <option value="purchasable">Purchasable</option>
                      <option value="free">Free</option>
                      <option value="restricted">Restricted</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[10px] text-zinc-400">
                    HP
                    <input type="number" value={carPowerHp} onChange={(e) => setCarPowerHp(Number(e.target.value))} className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 text-xs text-white" />
                  </label>
                  <label className="text-[10px] text-zinc-400">
                    Weight (kg)
                    <input type="number" value={carWeightKg} onChange={(e) => setCarWeightKg(Number(e.target.value))} className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 text-xs text-white" />
                  </label>
                  <label className="text-[10px] text-zinc-400">
                    Engine
                    <input value={carEngineSpec} onChange={(e) => setCarEngineSpec(e.target.value)} className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 text-xs text-white" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px] text-zinc-400">
                  <label>Speed {carTopSpeed}<input type="range" min={1} max={10} value={carTopSpeed} onChange={(e) => setCarTopSpeed(Number(e.target.value))} className="apex-slider" /></label>
                  <label>Accel {carAccel}<input type="range" min={1} max={10} value={carAccel} onChange={(e) => setCarAccel(Number(e.target.value))} className="apex-slider" /></label>
                  <label>Handling {carHandling}<input type="range" min={1} max={10} value={carHandling} onChange={(e) => setCarHandling(Number(e.target.value))} className="apex-slider" /></label>
                  <label>Braking {carBraking}<input type="range" min={1} max={10} value={carBraking} onChange={(e) => setCarBraking(Number(e.target.value))} className="apex-slider" /></label>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                  <input type="checkbox" checked={carPublished} onChange={(e) => setCarPublished(e.target.checked)} />
                  Publish immediately (does not grant to existing players)
                </label>
                <input ref={carFileRef} type="file" multiple accept=".glb,.gltf,.obj,.stl" onChange={handleUploadCar} className="sr-only" />
                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => carFileRef.current?.click()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" /> Upload .glb / .gltf / .obj / .stl
                </button>
                <div className="flex gap-2 border-t border-white/10 pt-3">
                  <input value={carUrl} onChange={(e) => setCarUrl(e.target.value)} placeholder="https://example.com/car.glb" className="flex-1 rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                  <button onClick={handleImportCarUrl} disabled={Boolean(busyMsg)} className="rounded bg-zinc-800 px-3 py-1.5 text-xs text-white">Import</button>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('bulk')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <Layers className="h-4 w-4" />
                  Open Bulk GLB Import (Up to 100 Cars)
                </button>
              </div>
            </div>
          )}

          {/* 2B. BULK GLB IMPORT (UP TO 100 CARS WITH AUTOMATIC PROGRESSION) */}
          {section === 'bulk' && (
            <AdminBulkGlbImport
              token={adminToken}
              existingCarCount={cars.length}
              upgradePolicy={catalog?.upgradePolicy || null}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 3. ZIP IMPORT */}
          {section === 'zip' && (
            <ZipImportSection
              token={adminToken}
              history={zipImports}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 4. TREE & NATURE MANAGER */}
          {section === 'nature' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
              <div className="space-y-2.5 lg:col-span-3">
                {natureProps.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                    No tree or nature GLB assets uploaded yet.
                  </div>
                ) : (
                  natureProps.map((p) => (
                    <div key={p.id} className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{p.name}</div>
                          <div className="font-mono-tech text-[10px] text-zinc-400">
                            {p.subCategory || p.kind} · {formatBytes(p.fileSize)} · LOD {p.lodLevel || 'auto'} · {p.collision ? 'Collision ON' : 'No Collision'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button onClick={() => setPreviewModel({ title: p.name, url: p.url, format: p.format, yawOffsetDeg: p.yawOffsetDeg })} className="rounded bg-zinc-800 px-2 py-1 text-[10px] text-amber-300">3D View</button>
                          <button onClick={() => void updateAdminProp(adminToken, p.id, { published: !p.published }).then(reloadAll)} className={`rounded px-2 py-1 text-[10px] ${p.published ? 'bg-emerald-950/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                            {p.published ? 'Live' : 'Draft'}
                          </button>
                          <button
                            onClick={() => void confirmOrDelete(`prop:${p.id}`, async () => { await deleteAdminProp(adminToken, p.id); flashSuccess('Asset deleted.'); })}
                            onBlur={() => setConfirmDeleteKey((k) => (k === `prop:${p.id}` ? null : k))}
                            className={`rounded p-1.5 text-[10px] ${confirmDeleteKey === `prop:${p.id}` ? 'bg-red-600 px-2 text-white' : 'bg-zinc-800 text-zinc-400'}`}
                          >
                            {confirmDeleteKey === `prop:${p.id}` ? 'Confirm?' : <Trash2 className="h-3 w-3" />}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-zinc-400">
                        <label className="flex items-center gap-1.5">
                          Scale {p.scale.toFixed(2)}×
                          <input type="range" min={0.2} max={4} step={0.1} value={p.scale} onChange={(e) => void updateAdminProp(adminToken, p.id, { scale: Number(e.target.value) }).then(reloadAll)} className="apex-slider w-20" />
                        </label>
                        <label className="flex items-center gap-1">
                          <RotateCw className="h-3 w-3" /> {p.yawOffsetDeg}°
                          <button onClick={() => void updateAdminProp(adminToken, p.id, { yawOffsetDeg: (p.yawOffsetDeg + 90) % 360 }).then(reloadAll)} className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">+90°</button>
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(p.collision)} onChange={(e) => void updateAdminProp(adminToken, p.id, { collision: e.target.checked }).then(reloadAll)} />
                          Collide
                        </label>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
                <div className="text-sm font-semibold text-white">Upload Tree / Nature GLB</div>
                <select value={natureSub} onChange={(e) => setNatureSub(e.target.value)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
                  {NATURE_SUBCATS.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-300">
                  <label>
                    LOD
                    <select value={natureLod} onChange={(e) => setNatureLod(e.target.value as 'auto' | 'low' | 'medium' | 'high')} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 text-xs text-white">
                      <option value="auto">Auto</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </label>
                  <label>
                    Density ({natureDensity.toFixed(1)}×)
                    <input type="range" min={0.2} max={2} step={0.1} value={natureDensity} onChange={(e) => setNatureDensity(Number(e.target.value))} className="apex-slider mt-2" />
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                  <input type="checkbox" checked={natureCollision} onChange={(e) => setNatureCollision(e.target.checked)} />
                  Enable collision volume
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(BIOME_META) as BiomeId[]).map((b) => {
                    const on = natureBiomes.includes(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setNatureBiomes((prev) => (on ? prev.filter((x) => x !== b) : [...prev, b]))}
                        className={`rounded border px-2 py-0.5 text-[10px] ${on ? 'border-amber-400/50 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-950 text-zinc-500'}`}
                      >
                        {BIOME_META[b].label}
                      </button>
                    );
                  })}
                </div>
                <input ref={natureFileRef} type="file" multiple accept=".glb,.gltf,.obj,.stl" onChange={handleUploadNature} className="sr-only" />
                <button type="button" onClick={() => natureFileRef.current?.click()} disabled={Boolean(busyMsg)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">
                  <Upload className="h-4 w-4" /> Upload Nature Models
                </button>
              </div>
            </div>
          )}

          {/* 5. ENVIRONMENT GLB MANAGER */}
          {section === 'environment' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
              <div className="space-y-2.5 lg:col-span-3">
                {envProps.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                    No environment GLB assets uploaded yet.
                  </div>
                ) : (
                  envProps.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3 text-xs">
                      <div>
                        <div className="font-semibold text-white">{p.name}</div>
                        <div className="font-mono-tech text-[10px] text-zinc-400">{p.kind} · {formatBytes(p.fileSize)}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => setPreviewModel({ title: p.name, url: p.url, format: p.format, yawOffsetDeg: p.yawOffsetDeg })} className="rounded bg-zinc-800 px-2 py-1 text-[10px] text-amber-300">3D View</button>
                        <button onClick={() => void updateAdminProp(adminToken, p.id, { published: !p.published }).then(reloadAll)} className={`rounded px-2 py-1 text-[10px] ${p.published ? 'bg-emerald-950/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                          {p.published ? 'Live' : 'Draft'}
                        </button>
                        <button
                          onClick={() => void confirmOrDelete(`env:${p.id}`, async () => { await deleteAdminProp(adminToken, p.id); flashSuccess('Deleted.'); })}
                          onBlur={() => setConfirmDeleteKey((k) => (k === `env:${p.id}` ? null : k))}
                          className={`rounded p-1.5 text-[10px] ${confirmDeleteKey === `env:${p.id}` ? 'bg-red-600 px-2 text-white' : 'bg-zinc-800 text-zinc-400'}`}
                        >
                          {confirmDeleteKey === `env:${p.id}` ? 'Confirm?' : <Trash2 className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
                <div className="text-sm font-semibold text-white">Upload Environment GLB</div>
                <select value={envKind} onChange={(e) => setEnvKind(e.target.value as EnvPropKind)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
                  {ENV_SUBCATS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(BIOME_META) as BiomeId[]).map((b) => {
                    const on = envBiomes.includes(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setEnvBiomes((prev) => (on ? prev.filter((x) => x !== b) : [...prev, b]))}
                        className={`rounded border px-2 py-0.5 text-[10px] ${on ? 'border-amber-400/50 bg-amber-500/20 text-amber-200' : 'border-white/10 bg-zinc-950 text-zinc-500'}`}
                      >
                        {BIOME_META[b].label}
                      </button>
                    );
                  })}
                </div>
                <input ref={envFileRef} type="file" multiple accept=".glb,.gltf,.obj,.stl" onChange={handleUploadEnv} className="sr-only" />
                <button type="button" onClick={() => envFileRef.current?.click()} disabled={Boolean(busyMsg)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">
                  <Upload className="h-4 w-4" /> Upload Environment Assets
                </button>
              </div>
            </div>
          )}

          {/* 6. TRACK MANAGER */}
          {section === 'tracks' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
              <div className="space-y-3 lg:col-span-3">
                {settings && (
                  <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">Built-In Circuits ({builtinTrackCount})</div>
                        <div className="text-[11px] text-zinc-400">Toggle built-in tracks or disable specific biomes.</div>
                      </div>
                      <button
                        onClick={() => void handlePatchSettings({ builtinTracksEnabled: !settings.builtinTracksEnabled })}
                        className={`rounded px-3 py-1.5 text-xs font-medium ${settings.builtinTracksEnabled ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'}`}
                      >
                        {settings.builtinTracksEnabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </div>
                    {settings.builtinTracksEnabled && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/8 pt-3">
                        {(Object.keys(BIOME_META) as BiomeId[]).map((b) => {
                          const disabled = settings.disabledBuiltinBiomes.includes(b);
                          return (
                            <button
                              key={b}
                              onClick={() => {
                                const next = disabled
                                  ? settings.disabledBuiltinBiomes.filter((x) => x !== b)
                                  : [...settings.disabledBuiltinBiomes, b];
                                void handlePatchSettings({ disabledBuiltinBiomes: next });
                              }}
                              className={`rounded border px-2 py-1 text-[10px] ${disabled ? 'border-white/10 bg-zinc-950 text-zinc-500 line-through' : 'border-white/15 bg-zinc-800 text-zinc-200'}`}
                            >
                              {BIOME_META[b].label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                {maps.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3.5 text-xs">
                    <div>
                      <div className="font-semibold text-white">{m.name}</div>
                      <div className="font-mono-tech text-[10px] text-zinc-400">
                        {BIOME_META[m.biome].label} · {m.format.toUpperCase()} · {formatBytes(m.fileSize)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => setPreviewModel({ title: m.name, url: m.url, format: m.format })} className="rounded bg-zinc-800 px-2 py-1 text-[10px] text-amber-300">3D View</button>
                      <button onClick={() => void updateAdminMap(adminToken, m.id, { published: !m.published }).then(reloadAll)} className={`rounded px-2 py-1 text-[10px] ${m.published ? 'bg-emerald-950/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                        {m.published ? 'Live' : 'Draft'}
                      </button>
                      <button
                        onClick={() => void confirmOrDelete(`map:${m.id}`, async () => { await deleteAdminMap(adminToken, m.id); flashSuccess('Track deleted.'); })}
                        onBlur={() => setConfirmDeleteKey((k) => (k === `map:${m.id}` ? null : k))}
                        className={`rounded p-1.5 text-[10px] ${confirmDeleteKey === `map:${m.id}` ? 'bg-red-600 px-2 text-white' : 'bg-zinc-800 text-zinc-400'}`}
                      >
                        {confirmDeleteKey === `map:${m.id}` ? 'Confirm?' : <Trash2 className="h-3 w-3" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
                <div className="text-sm font-semibold text-white">Upload 3D Track Map</div>
                <input value={mapName} onChange={(e) => setMapName(e.target.value)} placeholder="Track name" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
                <select value={mapBiome} onChange={(e) => setMapBiome(e.target.value as BiomeId)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
                  {(Object.keys(BIOME_META) as BiomeId[]).map((b) => <option key={b} value={b}>{BIOME_META[b].label}</option>)}
                </select>
                <label className="block text-[10px] text-zinc-400">
                  Scale ({mapScale.toFixed(1)}×)
                  <input type="range" min={0.2} max={5} step={0.1} value={mapScale} onChange={(e) => setMapScale(Number(e.target.value))} className="apex-slider mt-1" />
                </label>
                <input ref={mapFileRef} type="file" multiple accept=".glb,.gltf,.obj,.stl" onChange={handleUploadMap} className="sr-only" />
                <button type="button" onClick={() => mapFileRef.current?.click()} disabled={Boolean(busyMsg)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">
                  <Upload className="h-4 w-4" /> Upload Track Model
                </button>
                <div className="flex gap-2 border-t border-white/10 pt-3">
                  <input value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://example.com/track.glb" className="flex-1 rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                  <button onClick={handleImportMapUrl} disabled={Boolean(busyMsg)} className="rounded bg-zinc-800 px-3 py-1.5 text-xs text-white">Import</button>
                </div>
              </div>
            </div>
          )}

          {/* 7. BANNER MANAGER */}
          {section === 'banners' && (
            <BannerManagerSection token={adminToken} banners={banners} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 8. SHOP MANAGER */}
          {section === 'shop' && (
            <ShopManagerSection token={adminToken} items={shopItems} cars={cars} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 9. VEHICLE PRICING */}
          {section === 'pricing' && (
            <PricingSection token={adminToken} cars={cars} economy={economyConfig} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 10. COIN & REWARDS */}
          {section === 'economy' && (
            <EconomyRewardsSection token={adminToken} economy={economyConfig} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 11. PLAYERS & SUPPORT */}
          {section === 'players' && (
            <PlayersAndSupportSection token={adminToken} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 12. CAREER 100 MANAGER */}
          {section === 'career' && (
            <CareerManagerSection token={adminToken} overrides={careerOverrides} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 13. WEATHER MANAGER */}
          {section === 'weather' && (
            <WeatherManagerSection token={adminToken} weatherOverrides={weatherOverrides} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 14. MULTIPLAYER SETTINGS */}
          {section === 'multiplayer' && settings && (
            <div className="space-y-4">
              <label className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/70 px-4 py-3 text-xs text-white">
                <input
                  type="checkbox"
                  checked={settings.allowMultiplayer}
                  onChange={(e) => void handlePatchSettings({ allowMultiplayer: e.target.checked })}
                />
                Enable Online Multiplayer Mode Globally
              </label>
              <MultiplayerAdminSection
                token={adminToken}
                maxPlayers={settings.maxPlayersPerRoom}
                onSaveMax={(n) => void handlePatchSettings({ maxPlayersPerRoom: n })}
              />
            </div>
          )}

          {/* 15. GAME SETTINGS */}
          {section === 'settings' && settings && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4 sm:grid-cols-2">
                <label className="text-[11px] text-zinc-400">
                  Game Title
                  <input value={settings.title} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, title: e.target.value } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <label className="text-[11px] text-zinc-400">
                  Game Version
                  <input value={settings.gameVersion || '3.0.0'} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, gameVersion: e.target.value } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <label className="text-[11px] text-zinc-400">
                  Default Logo URL
                  <input value={settings.logoUrl || ''} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, logoUrl: e.target.value } } : p)} placeholder="https://..." className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <label className="text-[11px] text-zinc-400">
                  Menu Background URL
                  <input value={settings.menuBackgroundUrl || ''} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, menuBackgroundUrl: e.target.value } } : p)} placeholder="https://..." className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <label className="text-[11px] text-zinc-400">
                  Default Starter Coins
                  <input type="number" min={0} value={settings.defaultNewPlayerCoins ?? 5000} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, defaultNewPlayerCoins: Number(e.target.value) } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <label className="text-[11px] text-zinc-400">
                  Default Weather
                  <select value={settings.defaultWeatherPreset} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, defaultWeatherPreset: e.target.value as WeatherPresetId } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white">
                    {(Object.keys(WEATHER_PRESETS) as WeatherPresetId[]).map((k) => <option key={k} value={k}>{WEATHER_PRESETS[k].label}</option>)}
                  </select>
                </label>
                <label className="text-[11px] text-zinc-400">
                  Default Graphics Quality
                  <select value={settings.defaultGraphicsQuality || 'high'} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, defaultGraphicsQuality: e.target.value as GraphicsQuality } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="ultra">Ultra</option>
                  </select>
                </label>
                <label className="text-[11px] text-zinc-400">
                  Garage Environment
                  <select value={settings.garageEnvironment || 'luxury_showroom'} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, garageEnvironment: e.target.value } } : p)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white">
                    <option value="luxury_showroom">Luxury Showroom</option>
                    <option value="dark_studio">Dark Studio</option>
                    <option value="sunset_hangar">Sunset Hangar</option>
                  </select>
                </label>
                <label className="text-[11px] text-zinc-400 sm:col-span-2">
                  Live Main Menu Announcement
                  <input value={settings.announcement} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, announcement: e.target.value } } : p)} placeholder="Optional announcement ticker..." className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                </label>
                <div className="flex flex-wrap gap-4 text-xs text-zinc-300 sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={settings.introEnabled !== false} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, introEnabled: e.target.checked } } : p)} /> Intro Screen</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={settings.notificationsEnabled !== false} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, notificationsEnabled: e.target.checked } } : p)} /> Notifications</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={settings.mobileControlsEnabled !== false} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, mobileControlsEnabled: e.target.checked } } : p)} /> Mobile Controls</label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={settings.allowWeatherChange} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, allowWeatherChange: e.target.checked } } : p)} /> Player Weather Control</label>
                  <label className="inline-flex items-center gap-1.5 text-amber-300"><input type="checkbox" checked={Boolean(settings.maintenanceMode)} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, maintenanceMode: e.target.checked } } : p)} /> Maintenance Mode</label>
                </div>
                {settings.maintenanceMode && (
                  <label className="text-[11px] text-amber-300 sm:col-span-2">
                    Maintenance Message
                    <input value={settings.maintenanceMessage || ''} onChange={(e) => setCatalog((p) => p ? { ...p, settings: { ...p.settings, maintenanceMessage: e.target.value } } : p)} className="mt-1 w-full rounded border border-amber-500/40 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
                  </label>
                )}
                <div className="sm:col-span-2">
                  <button
                    onClick={() => void handlePatchSettings(settings)}
                    className="rounded-lg bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500"
                  >
                    Save Global Game Settings
                  </button>
                </div>
              </div>
              <NewsEditorMini token={adminToken} news={news} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
            </div>
          )}

          {/* 16. ASSET LIBRARY */}
          {section === 'library' && (
            <AssetLibrarySection
              cars={cars}
              maps={maps}
              propsList={propsList}
              banners={banners}
              shopItems={shopItems}
              onPreview={setPreviewModel}
            />
          )}

          {/* 16.4. VEHICLE REALISM ENHANCEMENT PIPELINE */}
          {section === 'vehicle_realism' && (
            <AdminVehicleRealismSection
              cars={cars}
              onPreview={setPreviewModel}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.45. ENVIRONMENT REALISM & LOD PIPELINE */}
          {section === 'env_realism' && (
            <AdminEnvironmentRealismSection
              maps={maps}
              propsList={propsList}
              onPreview={setPreviewModel}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.48. OPEN-WORLD COLLISION MANAGER */}
          {section === 'collisions' && (
            <AdminCollisionSection
              token={adminToken}
              propsList={propsList}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.485. GLOBAL PUBLISH & VERSION CONTROL */}
          {section === 'publish' && (
            <AdminPublishSection
              token={adminToken}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.488. ADMOB & WEBSITE AD MANAGEMENT */}
          {section === 'ads' && (
            <AdminAdManagerSection
              token={adminToken}
              initialConfig={catalog?.adConfig}
              onRefresh={reloadAll}
              onOpenPublishTab={() => setSection('publish')}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.49. OPEN WORLD MAP MANAGER */}
          {section === 'open_world' && (
            <AdminOpenWorldSection
              token={adminToken}
              maps={maps}
              openWorldState={catalog?.openWorldState}
              onRefresh={reloadAll}
              onPreview={setPreviewModel}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.50. UNIVERSAL BULK ASSET MANAGER */}
          {section === 'universal_import' && (
            <AdminUniversalBulkImport
              token={adminToken}
              existingCars={cars}
              existingProps={propsList}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.51. 3D WORLD EDITOR & AI SMART WORLD BUILDER */}
          {section === 'world_editor' && (
            <AdminWorldEditorSection
              token={adminToken}
              propsList={propsList}
              openWorldState={catalog?.openWorldState}
              initialPlacements={catalog?.worldPlacements}
              initialDistConfig={catalog?.worldDistributionConfig}
              worldLayoutBackups={catalog?.worldLayoutBackups}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.52. AI CIVILIAN TRAFFIC MANAGER */}
          {section === 'traffic' && (
            <AdminTrafficSection
              token={adminToken}
              cars={cars}
              trafficConfig={catalog?.trafficConfig}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 16.5. 100 TOOLS & GRAPHICS AUDIT */}
          {section === 'tech_stack' && <AdminTechStackSection />}

          {/* 17. BACKUP & RESTORE */}
          {section === 'backups' && (
            <BackupRestoreSection token={adminToken} onRefresh={reloadAll} onSuccess={flashSuccess} onError={flashError} />
          )}

          {/* 18. ACTIVITY LOGS */}
          {section === 'audit' && <AuditLogsSection token={adminToken} onError={flashError} />}

          {/* Automatic Upgrade Progression Manager (100 Cars) */}
          {section === 'upgrades' && (
            <UpgradeProgressionSection
              token={adminToken}
              onRefresh={reloadAll}
              onSuccess={flashSuccess}
              onError={flashError}
            />
          )}

          {/* 19. ADMIN PERMISSIONS */}
          {section === 'permissions' && (
            <AdminPermissionsSection token={adminToken} onSuccess={flashSuccess} onError={flashError} />
          )}
        </div>
      </div>

      {/* 3D Turntable Preview Modal */}
      {previewModel && (
        <AdminModelPreview
          title={previewModel.title}
          url={previewModel.url}
          format={previewModel.format}
          yawOffsetDeg={previewModel.yawOffsetDeg}
          vehicleId={previewModel.vehicleId}
          envAssetId={previewModel.envAssetId}
          envKind={previewModel.envKind}
          initialMode={previewModel.initialMode}
          onClose={() => setPreviewModel(null)}
        />
      )}

      {/* Inline Session Re-Authentication Modal (preserves queued bulk GLB uploads on server restart) */}
      {reauthOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-zinc-950 p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 ring-1 ring-amber-400/40">
                <Lock className="h-5 w-5 text-amber-300" />
              </div>
              <div>
                <h3 className="font-display text-base font-black italic tracking-wide text-white">
                  RE-VERIFY ADMIN SESSION
                </h3>
                <p className="text-xs text-zinc-400">
                  Server restarted or session expired. Enter your password to continue without losing your uploaded queue.
                </p>
              </div>
            </div>

            <form onSubmit={handleReauthSubmit} className="mt-4 flex flex-col gap-3">
              <input
                type="text"
                value={reauthUsername}
                onChange={(e) => setReauthUsername(e.target.value)}
                placeholder="Username (leave blank for primary Super Admin)"
                autoComplete="username"
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              <input
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter admin password"
                autoComplete="current-password"
                autoFocus
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              {reauthError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{reauthError}</span>
                </div>
              )}
              <div className="mt-1 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-300 hover:text-white"
                >
                  Full Logout
                </button>
                <button
                  type="submit"
                  disabled={reauthLoading}
                  className="rounded-lg bg-gradient-to-r from-red-600 to-amber-500 px-4 py-2 font-display text-xs font-bold tracking-wider text-white hover:brightness-110 disabled:opacity-50"
                >
                  {reauthLoading ? 'UNLOCKING...' : 'SIGN IN & CONTINUE'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

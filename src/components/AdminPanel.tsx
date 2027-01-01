import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Box,
  CarFront,
  CheckCircle2,
  Eye,
  EyeOff,
  FileArchive,
  Globe,
  Lock,
  LogOut,
  RotateCw,
  Settings,
  Shield,
  Store,
  Trash2,
  Trees,
  Upload,
  Flag,
  Home,
} from 'lucide-react';
import { loadStoredCars } from '../game/carStorage';
import { extractCarsFromZip } from '../game/carZipImporter';
import { loadStoredMaps } from '../game/trackStorage';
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
  setupAdmin,
  updateAdminCar,
  updateAdminMap,
  updateAdminProp,
  updateAdminSettings,
  uploadCarBinary,
  uploadMapBinary,
  uploadPropBinary,
} from '../game/catalogClient';
import {
  BIOME_META,
  BiomeId,
  CAR_PAINT_OPTIONS,
  EnvPropKind,
  GameSettings,
  ServerCarItem,
  ServerMapItem,
  ServerPropItem,
  WEATHER_PRESETS,
  WeatherPresetId,
} from '../game/types';

interface AdminPanelProps {
  adminToken: string | null;
  onTokenChange: (token: string | null) => void;
  onCatalogUpdated: () => Promise<void>;
  builtinTrackCount: number;
  initialSection?: AdminSection;
}

type AdminSection = 'overview' | 'cars' | 'maps' | 'props' | 'settings';

const PROP_CATEGORIES: Array<{
  kind: EnvPropKind;
  label: string;
  singular: string;
  desc: string;
  Icon: typeof Trees;
}> = [
  { kind: 'tree', label: 'Trees', singular: 'Tree', desc: 'Forests, palms, pines & roadside foliage', Icon: Trees },
  { kind: 'house', label: 'Houses', singular: 'House', desc: 'Village homes & residential buildings', Icon: Home },
  { kind: 'shop', label: 'Shops', singular: 'Shop', desc: 'Stores, cafes, garages & roadside kiosks', Icon: Store },
  { kind: 'banner', label: 'Banners', singular: 'Banner', desc: 'Trackside flags, arches & sponsor boards', Icon: Flag },
];

function detectFormat(nameOrUrl: string): 'glb' | 'gltf' | 'obj' | 'stl' | null {
  const clean = nameOrUrl.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.glb')) return 'glb';
  if (clean.endsWith('.gltf')) return 'gltf';
  if (clean.endsWith('.obj')) return 'obj';
  if (clean.endsWith('.stl')) return 'stl';
  return null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AdminPanel({
  adminToken,
  onTokenChange,
  onCatalogUpdated,
  builtinTrackCount,
  initialSection = 'overview',
}: AdminPanelProps) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [section, setSection] = useState<AdminSection>(initialSection);
  const [cars, setCars] = useState<ServerCarItem[]>([]);
  const [maps, setMaps] = useState<ServerMapItem[]>([]);
  const [propsList, setPropsList] = useState<ServerPropItem[]>([]);
  const [propFilter, setPropFilter] = useState<'all' | EnvPropKind>('all');
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [liveRooms, setLiveRooms] = useState(0);
  const [livePlayers, setLivePlayers] = useState(0);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Car upload form state
  const [carName, setCarName] = useState('');
  const [carCategory, setCarCategory] = useState('GT Class');
  const [carUrl, setCarUrl] = useState('');
  const carFileRef = useRef<HTMLInputElement | null>(null);
  const carZipRef = useRef<HTMLInputElement | null>(null);

  // Map upload form state
  const [mapName, setMapName] = useState('');
  const [mapBiome, setMapBiome] = useState<BiomeId>('grandprix');
  const [mapScale, setMapScale] = useState(1);
  const [mapUrl, setMapUrl] = useState('');
  const mapFileRef = useRef<HTMLInputElement | null>(null);

  // World prop hidden inputs keyed by category
  const propGlbRefs = useRef<Record<EnvPropKind, HTMLInputElement | null>>({
    tree: null,
    house: null,
    shop: null,
    banner: null,
  });
  const propZipRefs = useRef<Record<EnvPropKind, HTMLInputElement | null>>({
    tree: null,
    house: null,
    shop: null,
    banner: null,
  });

  const refreshAdminData = async (token: string) => {
    const data = await fetchAdminCatalog(token);
    setCars(data.cars);
    setMaps(data.maps);
    setPropsList(data.props || []);
    setSettings(data.settings);
    setLiveRooms(data.activeRooms ?? 0);
    setLivePlayers(data.activePlayers ?? 0);
  };

  useEffect(() => {
    let cancelled = false;
    void getAdminStatus(adminToken)
      .then((s) => {
        if (cancelled) return;
        setStatus(s);
        if (s.authenticated && adminToken) {
          void refreshAdminData(adminToken).catch(() => {
            onTokenChange(null);
          });
        }
      })
      .catch(() => {
        if (!cancelled) setAuthError('Unable to reach server.');
      });
    return () => {
      cancelled = true;
    };
  }, [adminToken, onTokenChange]);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!status) return;
    if (!status.configured && !status.usesEnvSecret) {
      if (password.length < 8) {
        setAuthError('Choose an admin password with at least 8 characters.');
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
        setStatus({ configured: true, usesEnvSecret: false, authenticated: true });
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
      const res = await loginAdmin(password);
      setPassword('');
      onTokenChange(res.token);
      setStatus({ configured: true, usesEnvSecret: status.usesEnvSecret, authenticated: true });
      await refreshAdminData(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid password.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin(adminToken);
    onTokenChange(null);
    setCars([]);
    setMaps([]);
    setPropsList([]);
    setSettings(null);
    setStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  const flashSuccess = (msg: string) => {
    setErrorMsg(null);
    setSuccessMsg(msg);
  };

  const handleUploadCarFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg('Uploading car model(s)...');
    let count = 0;

    try {
      for (const file of files) {
        if (file.name.toLowerCase().endsWith('.zip')) {
          const extracted = await extractCarsFromZip(
            file,
            files.length === 1 && carName.trim() ? carName.trim() : undefined
          );
          for (const item of extracted) {
            await uploadCarBinary(adminToken, item.blob, {
              name: item.spec.name,
              category: carCategory.trim() || 'GT Class',
              format: item.spec.format === 'builtin' ? 'glb' : item.spec.format,
              defaultColor: '#e11d2a',
              yawOffsetDeg: 0,
              scale: 1,
              topSpeed: 7,
              acceleration: 7,
              handling: 7,
              sourceLabel: item.spec.sourceLabel,
            });
            URL.revokeObjectURL(item.spec.url || '');
            count++;
          }
          continue;
        }
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        const label =
          files.length === 1 && carName.trim()
            ? carName.trim()
            : file.name.replace(/\.(glb|gltf|obj|stl)$/i, '');
        await uploadCarBinary(adminToken, file, {
          name: label,
          category: carCategory.trim() || 'GT Class',
          format: fmt,
          sourceLabel: `Admin · ${fmt.toUpperCase()}`,
        });
        count++;
      }
      setCarName('');
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess(`Published ${count} car${count === 1 ? '' : 's'} to the game.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Car upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportCarUrl = async () => {
    if (!adminToken || !carUrl.trim()) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg('Importing car from URL...');
    try {
      await importCarUrlToServer(adminToken, {
        url: carUrl.trim(),
        name: carName.trim() || undefined,
        category: carCategory.trim() || 'GT Class',
      });
      setCarUrl('');
      setCarName('');
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess('Car imported from URL and published.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not import car URL.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleUploadMapFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg('Uploading 3D map(s)...');
    let count = 0;

    try {
      for (const file of files) {
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        const label =
          files.length === 1 && mapName.trim()
            ? mapName.trim()
            : file.name.replace(/\.(glb|gltf|obj|stl)$/i, '');
        await uploadMapBinary(adminToken, file, {
          name: label,
          biome: mapBiome,
          format: fmt,
          modelScale: mapScale,
          sourceLabel: `Admin · ${fmt.toUpperCase()}`,
        });
        count++;
      }
      setMapName('');
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess(`Published ${count} 3D map${count === 1 ? '' : 's'} to the game.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Map upload failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportMapUrl = async () => {
    if (!adminToken || !mapUrl.trim()) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg('Importing 3D map from URL...');
    try {
      await importMapUrlToServer(adminToken, {
        url: mapUrl.trim(),
        name: mapName.trim() || undefined,
        biome: mapBiome,
        modelScale: mapScale,
      });
      setMapUrl('');
      setMapName('');
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess('3D map imported from URL and published.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not import map URL.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleMigrateLocalBrowserAssets = async () => {
    if (!adminToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg('Checking browser storage for local GLB files...');
    try {
      const [localCars, localMaps] = await Promise.all([loadStoredCars(), loadStoredMaps()]);
      let migratedCars = 0;
      let migratedMaps = 0;
      for (const lc of localCars) {
        const resp = await fetch(lc.url);
        const blob = await resp.blob();
        URL.revokeObjectURL(lc.url);
        await uploadCarBinary(adminToken, blob, {
          name: lc.name,
          category: 'GT Class',
          format: lc.format === 'builtin' ? 'glb' : lc.format,
          yawOffsetDeg: lc.yawOffsetDeg,
          scale: lc.scale,
          sourceLabel: `Migrated · ${lc.format.toUpperCase()}`,
        });
        migratedCars++;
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
          sourceLabel: `Migrated · ${(lm.modelFormat || 'glb').toUpperCase()}`,
        });
        migratedMaps++;
      }
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      if (migratedCars === 0 && migratedMaps === 0) {
        flashSuccess('No unmigrated local cars or maps were found in this browser.');
      } else {
        flashSuccess(
          `Migrated ${migratedCars} car${migratedCars === 1 ? '' : 's'} and ${migratedMaps} map${migratedMaps === 1 ? '' : 's'} into the server catalog.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Migration failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePatchCar = async (
    id: string,
    patch: Partial<Pick<ServerCarItem, 'name' | 'category' | 'defaultColor' | 'yawOffsetDeg' | 'scale' | 'topSpeed' | 'acceleration' | 'handling' | 'published'>>
  ) => {
    if (!adminToken) return;
    try {
      await updateAdminCar(adminToken, id, patch);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update car.');
    }
  };

  const handleRemoveCar = async (id: string) => {
    if (!adminToken) return;
    try {
      await deleteAdminCar(adminToken, id);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess('Car removed from server catalog.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete car.');
    }
  };

  const handlePatchMap = async (
    id: string,
    patch: Partial<Pick<ServerMapItem, 'name' | 'biome' | 'modelScale' | 'published'>>
  ) => {
    if (!adminToken) return;
    try {
      await updateAdminMap(adminToken, id, patch);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update map.');
    }
  };

  const handleRemoveMap = async (id: string) => {
    if (!adminToken) return;
    try {
      await deleteAdminMap(adminToken, id);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess('Map removed from server catalog.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete map.');
    }
  };

  const handleUploadPropFiles = async (kind: EnvPropKind, e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !adminToken) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyMsg(`Uploading ${kind} model(s)...`);
    let count = 0;

    try {
      for (const file of files) {
        if (file.name.toLowerCase().endsWith('.zip')) {
          const extracted = await extractCarsFromZip(file);
          for (const item of extracted) {
            await uploadPropBinary(adminToken, item.blob, {
              kind,
              name: item.spec.name,
              format: item.spec.format === 'builtin' ? 'glb' : item.spec.format,
              sourceLabel: `Admin · ${kind.toUpperCase()} ZIP`,
            });
            URL.revokeObjectURL(item.spec.url || '');
            count++;
          }
          continue;
        }
        const fmt = detectFormat(file.name);
        if (!fmt) continue;
        const label = file.name.replace(/\.(glb|gltf|obj|stl)$/i, '');
        await uploadPropBinary(adminToken, file, {
          kind,
          name: label,
          format: fmt,
          sourceLabel: `Admin · ${kind.toUpperCase()} · ${fmt.toUpperCase()}`,
        });
        count++;
      }
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess(`Published ${count} ${kind}${count === 1 ? '' : 's'} to the game world.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to upload ${kind} model.`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePatchProp = async (
    id: string,
    patch: Partial<Pick<ServerPropItem, 'name' | 'kind' | 'scale' | 'yawOffsetDeg' | 'published'>>
  ) => {
    if (!adminToken) return;
    try {
      await updateAdminProp(adminToken, id, patch);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update prop.');
    }
  };

  const handleRemoveProp = async (id: string) => {
    if (!adminToken) return;
    try {
      await deleteAdminProp(adminToken, id);
      await refreshAdminData(adminToken);
      await onCatalogUpdated();
      flashSuccess('World prop removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete prop.');
    }
  };

  const handlePatchSettings = async (patch: Partial<GameSettings>) => {
    if (!adminToken) return;
    try {
      const updated = await updateAdminSettings(adminToken, patch);
      setSettings(updated);
      await onCatalogUpdated();
      flashSuccess('Game settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  // Unauthenticated view: First-Run Setup or Admin Sign In
  if (!adminToken || !status?.authenticated) {
    const isFirstRun = Boolean(status && !status.configured && !status.usesEnvSecret);
    return (
      <div className="mx-auto w-full max-w-md rounded-xl border border-white/12 bg-zinc-950/94 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-600/20 text-red-400">
            {isFirstRun ? <Shield className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold text-white">
              {isFirstRun ? 'Claim Admin Access' : 'Admin Panel Sign In'}
            </h2>
            <p className="text-xs text-zinc-400">
              {isFirstRun
                ? 'Set your private admin password to manage GLB cars, maps, and game settings.'
                : 'Only the administrator can add or edit cars, maps, and game configuration.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleAuthSubmit} className="mt-5 flex flex-col gap-3">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isFirstRun ? 'Create admin password (min 8 chars)' : 'Enter admin password'}
            className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
          />
          {isFirstRun && (
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm admin password"
              className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
            />
          )}
          <button
            type="submit"
            disabled={authLoading || !status}
            className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50"
          >
            {authLoading ? 'Verifying...' : isFirstRun ? 'Create Admin Password' : 'Sign In'}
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

  return (
    <div className="mx-auto flex h-full max-h-[82vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/94 shadow-2xl">
      {/* Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
        <div className="flex items-center gap-3">
          <Shield className="h-5 w-5 text-red-400" />
          <div>
            <h2 className="font-display text-xl font-semibold text-white">Admin Panel</h2>
            <p className="text-xs text-zinc-400">
              Manage published GLB cars, 3D maps, circuits, and global game settings
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-zinc-900 p-1">
            {(
              [
                ['overview', 'Overview'],
                ['cars', `Cars (${cars.length})`],
                ['maps', `Maps (${maps.length})`],
                ['props', `Props (${propsList.length})`],
                ['settings', 'Settings'],
              ] as Array<[AdminSection, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => {
                  setSection(id);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  section === id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={handleLogout}
            title="Sign out of Admin"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {(busyMsg || successMsg || errorMsg) && (
        <div className="border-b border-white/10 px-6 py-2.5 text-xs">
          {busyMsg && <span className="text-zinc-300">{busyMsg}</span>}
          {!busyMsg && successMsg && (
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {successMsg}
            </span>
          )}
          {!busyMsg && errorMsg && (
            <span className="inline-flex items-center gap-1.5 text-red-300">
              <AlertCircle className="h-3.5 w-3.5" />
              {errorMsg}
            </span>
          )}
        </div>
      )}

      {/* Body */}
      <div className="track-scroll flex-1 overflow-y-auto px-6 py-5">
        {section === 'overview' && (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-4">
                <div className="text-xs text-zinc-400">Published Cars</div>
                <div className="font-mono-tech mt-1 text-2xl font-bold text-white">
                  {cars.filter((c) => c.published).length}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-4">
                <div className="text-xs text-zinc-400">Published 3D Maps</div>
                <div className="font-mono-tech mt-1 text-2xl font-bold text-white">
                  {maps.filter((m) => m.published).length}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-4">
                <div className="text-xs text-zinc-400">Built-In Circuits</div>
                <div className="font-mono-tech mt-1 text-2xl font-bold text-white">
                  {settings?.builtinTracksEnabled ? builtinTrackCount : 0}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-4">
                <div className="text-xs text-zinc-400">Live Rooms / Players</div>
                <div className="font-mono-tech mt-1 text-2xl font-bold text-white">
                  {liveRooms} / {livePlayers}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                onClick={() => setSection('cars')}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4 text-left hover:border-red-500/60 hover:bg-zinc-900"
              >
                <CarFront className="h-6 w-6 shrink-0 text-red-400" />
                <div>
                  <div className="text-sm font-semibold text-white">Add GLB / ZIP Cars</div>
                  <div className="text-xs text-zinc-400">Upload cars, tune speed &amp; handling</div>
                </div>
              </button>
              <button
                onClick={() => setSection('maps')}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4 text-left hover:border-red-500/60 hover:bg-zinc-900"
              >
                <Box className="h-6 w-6 shrink-0 text-red-400" />
                <div>
                  <div className="text-sm font-semibold text-white">Add 3D GLB Maps</div>
                  <div className="text-xs text-zinc-400">Upload tracks &amp; toggle biomes</div>
                </div>
              </button>
              <button
                onClick={() => setSection('props')}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4 text-left hover:border-red-500/60 hover:bg-zinc-900"
              >
                <Trees className="h-6 w-6 shrink-0 text-red-400" />
                <div>
                  <div className="text-sm font-semibold text-white">Trees, Houses, Shops &amp; Banners</div>
                  <div className="text-xs text-zinc-400">Import GLB or ZIP world props</div>
                </div>
              </button>
              <button
                onClick={() => setSection('settings')}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4 text-left hover:border-red-500/60 hover:bg-zinc-900"
              >
                <Settings className="h-6 w-6 shrink-0 text-red-400" />
                <div>
                  <div className="text-sm font-semibold text-white">Game Settings</div>
                  <div className="text-xs text-zinc-400">Title, laps, weather &amp; multiplayer</div>
                </div>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-zinc-900/50 p-4">
              <div>
                <div className="text-sm font-medium text-white">
                  Import Previously Uploaded Local Files
                </div>
                <div className="text-xs text-zinc-400">
                  Moves any GLB/ZIP cars or 3D maps saved earlier in this browser into the shared server catalog.
                </div>
              </div>
              <button
                onClick={handleMigrateLocalBrowserAssets}
                disabled={Boolean(busyMsg)}
                className="rounded-lg border border-white/15 bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700 disabled:opacity-50"
              >
                Migrate Browser Files
              </button>
            </div>
          </div>
        )}

        {section === 'cars' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <div className="flex flex-col gap-3 lg:col-span-3">
              {cars.length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-zinc-900/50 p-8 text-center text-sm text-zinc-400">
                  No cars uploaded yet. Use the upload panel on the right to publish your first GLB or ZIP car.
                </div>
              ) : (
                cars.map((car) => (
                  <div
                    key={car.id}
                    className="flex flex-col gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <CarFront className="h-4 w-4 text-red-400" />
                          <span className="truncate">{car.name}</span>
                        </div>
                        <div className="mt-0.5 font-mono-tech text-[11px] text-zinc-400">
                          {car.category} · {car.format.toUpperCase()} · {formatBytes(car.fileSize)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handlePatchCar(car.id, { published: !car.published })}
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                            car.published
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                              : 'bg-zinc-800 text-zinc-400 border border-white/10'
                          }`}
                        >
                          {car.published ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          {car.published ? 'Live' : 'Hidden'}
                        </button>
                        <button
                          onClick={() => handleRemoveCar(car.id)}
                          aria-label={`Delete ${car.name}`}
                          className="rounded border border-white/10 bg-zinc-800 p-1.5 text-zinc-400 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[11px] text-zinc-400">
                          <RotateCw className="h-3 w-3" /> Direction
                        </div>
                        <div className="flex gap-0.5 rounded bg-zinc-950 p-0.5">
                          {[0, 90, 180, 270].map((deg) => (
                            <button
                              key={deg}
                              onClick={() => handlePatchCar(car.id, { yawOffsetDeg: deg })}
                              className={`flex-1 rounded py-1 font-mono-tech text-[10px] ${
                                car.yawOffsetDeg === deg ? 'bg-red-600 text-white' : 'text-zinc-400'
                              }`}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                          <span>Speed</span>
                          <span className="font-mono-tech text-zinc-200">{car.topSpeed}</span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={car.topSpeed}
                          onChange={(e) => handlePatchCar(car.id, { topSpeed: Number(e.target.value) })}
                          className="apex-slider"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                          <span>Accel</span>
                          <span className="font-mono-tech text-zinc-200">{car.acceleration}</span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={car.acceleration}
                          onChange={(e) => handlePatchCar(car.id, { acceleration: Number(e.target.value) })}
                          className="apex-slider"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                          <span>Grip</span>
                          <span className="font-mono-tech text-zinc-200">{car.handling}</span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={car.handling}
                          onChange={(e) => handlePatchCar(car.id, { handling: Number(e.target.value) })}
                          className="apex-slider"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-2.5">
                      <div className="flex items-center gap-1.5">
                        {CAR_PAINT_OPTIONS.map((opt) => (
                          <button
                            key={opt.hex}
                            title={opt.name}
                            onClick={() => handlePatchCar(car.id, { defaultColor: opt.hex })}
                            className={`h-5 w-5 rounded border ${
                              car.defaultColor === opt.hex ? 'border-white' : 'border-white/15'
                            }`}
                            style={{ backgroundColor: opt.hex }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                        <span>Scale</span>
                        <input
                          type="range"
                          min={0.5}
                          max={2.0}
                          step={0.05}
                          value={car.scale}
                          onChange={(e) => handlePatchCar(car.id, { scale: Number(e.target.value) })}
                          className="apex-slider w-24"
                        />
                        <span className="font-mono-tech text-zinc-200">{car.scale.toFixed(2)}×</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-col gap-4 rounded-lg border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
              <div className="text-sm font-semibold text-white">Add New Car (Admin Only)</div>
              <input
                type="text"
                value={carName}
                onChange={(e) => setCarName(e.target.value)}
                placeholder="Car name (optional)"
                className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
              <input
                type="text"
                value={carCategory}
                onChange={(e) => setCarCategory(e.target.value)}
                placeholder="Class (e.g. Hypercar, GT3)"
                className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => carFileRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Upload .glb / .gltf / .obj / .stl
              </button>
              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => carZipRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-950 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <FileArchive className="h-4 w-4 text-red-400" />
                Upload Car ZIP Pack (.zip)
              </button>
              <input
                ref={carFileRef}
                type="file"
                multiple
                accept=".glb,.gltf,.obj,.stl,.zip"
                onChange={handleUploadCarFiles}
                className="sr-only"
              />
              <input
                ref={carZipRef}
                type="file"
                multiple
                accept=".zip"
                onChange={handleUploadCarFiles}
                className="sr-only"
              />

              <div className="border-t border-white/10 pt-3.5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs text-zinc-300">
                  <Globe className="h-3.5 w-3.5 text-zinc-400" />
                  Or import from URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={carUrl}
                    onChange={(e) => setCarUrl(e.target.value)}
                    placeholder="https://example.com/car.glb"
                    className="flex-1 rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    onClick={handleImportCarUrl}
                    disabled={Boolean(busyMsg)}
                    className="rounded-lg bg-zinc-800 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
                  >
                    Import
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'maps' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <div className="flex flex-col gap-3 lg:col-span-3">
              {settings && (
                <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        Built-In 3D Road Circuits ({builtinTrackCount})
                      </div>
                      <div className="text-xs text-zinc-400">
                        Control whether built-in circuits appear alongside your uploaded GLB maps
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        handlePatchSettings({ builtinTracksEnabled: !settings.builtinTracksEnabled })
                      }
                      className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                        settings.builtinTracksEnabled
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                          : 'bg-zinc-800 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {settings.builtinTracksEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                  {settings.builtinTracksEnabled && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/8 pt-3">
                      {(Object.keys(BIOME_META) as BiomeId[]).map((biome) => {
                        const disabled = settings.disabledBuiltinBiomes.includes(biome);
                        return (
                          <button
                            key={biome}
                            onClick={() => {
                              const next = disabled
                                ? settings.disabledBuiltinBiomes.filter((b) => b !== biome)
                                : [...settings.disabledBuiltinBiomes, biome];
                              handlePatchSettings({ disabledBuiltinBiomes: next });
                            }}
                            className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              disabled
                                ? 'border-white/10 bg-zinc-950 text-zinc-500 line-through'
                                : 'border-white/15 bg-zinc-800 text-zinc-200 hover:border-white/30'
                            }`}
                          >
                            {BIOME_META[biome].label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {maps.length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-zinc-900/50 p-8 text-center text-sm text-zinc-400">
                  No custom GLB maps uploaded yet.
                </div>
              ) : (
                maps.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-col gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Box className="h-4 w-4 text-red-400" />
                          <span className="truncate">{m.name}</span>
                        </div>
                        <div className="mt-0.5 font-mono-tech text-[11px] text-zinc-400">
                          {BIOME_META[m.biome].label} · {m.format.toUpperCase()} · {formatBytes(m.fileSize)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handlePatchMap(m.id, { published: !m.published })}
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                            m.published
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                              : 'bg-zinc-800 text-zinc-400 border border-white/10'
                          }`}
                        >
                          {m.published ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          {m.published ? 'Live' : 'Hidden'}
                        </button>
                        <button
                          onClick={() => handleRemoveMap(m.id)}
                          aria-label={`Delete ${m.name}`}
                          className="rounded border border-white/10 bg-zinc-800 p-1.5 text-zinc-400 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <select
                        value={m.biome}
                        onChange={(e) => handlePatchMap(m.id, { biome: e.target.value as BiomeId })}
                        className="rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                      >
                        {(Object.keys(BIOME_META) as BiomeId[]).map((b) => (
                          <option key={b} value={b} className="bg-zinc-900">
                            {BIOME_META[b].label}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <span>Scale</span>
                        <input
                          type="range"
                          min={0.2}
                          max={6}
                          step={0.1}
                          value={m.modelScale}
                          onChange={(e) => handlePatchMap(m.id, { modelScale: Number(e.target.value) })}
                          className="apex-slider flex-1"
                        />
                        <span className="font-mono-tech text-zinc-200">{m.modelScale.toFixed(1)}×</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-col gap-4 rounded-lg border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
              <div className="text-sm font-semibold text-white">Add New 3D Map (Admin Only)</div>
              <input
                type="text"
                value={mapName}
                onChange={(e) => setMapName(e.target.value)}
                placeholder="Map name (optional)"
                className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
              <select
                value={mapBiome}
                onChange={(e) => setMapBiome(e.target.value as BiomeId)}
                className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              >
                {(Object.keys(BIOME_META) as BiomeId[]).map((b) => (
                  <option key={b} value={b} className="bg-zinc-900">
                    {BIOME_META[b].label}
                  </option>
                ))}
              </select>
              <div>
                <div className="mb-1 flex justify-between text-xs text-zinc-400">
                  <span>Scale Multiplier</span>
                  <span className="font-mono-tech text-zinc-200">{mapScale.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={6}
                  step={0.1}
                  value={mapScale}
                  onChange={(e) => setMapScale(Number(e.target.value))}
                  className="apex-slider"
                />
              </div>
              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={() => mapFileRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Upload .glb / .gltf / .obj / .stl Map
              </button>
              <input
                ref={mapFileRef}
                type="file"
                multiple
                accept=".glb,.gltf,.obj,.stl"
                onChange={handleUploadMapFiles}
                className="sr-only"
              />
              <div className="border-t border-white/10 pt-3.5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs text-zinc-300">
                  <Globe className="h-3.5 w-3.5 text-zinc-400" />
                  Or import from URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={mapUrl}
                    onChange={(e) => setMapUrl(e.target.value)}
                    placeholder="https://example.com/map.glb"
                    className="flex-1 rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    onClick={handleImportMapUrl}
                    disabled={Boolean(busyMsg)}
                    className="rounded-lg bg-zinc-800 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
                  >
                    Import
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'props' && (
          <div className="flex flex-col gap-6">
            <div>
              <div className="text-sm font-semibold text-white">
                Import World Props (GLB &amp; ZIP)
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Built-in trees have been removed. Upload your own GLB/GLTF/OBJ/STL models or ZIP packs for Trees, Houses, Shops, and Banners — they automatically populate Open World and circuits.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {PROP_CATEGORIES.map(({ kind, label, singular, desc, Icon }) => {
                const count = propsList.filter((p) => p.kind === kind).length;
                return (
                  <div
                    key={kind}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <Icon className="h-4 w-4 text-red-400" />
                          <span>{label}</span>
                        </div>
                        <span className="font-mono-tech text-[11px] text-zinc-400">{count}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400">{desc}</p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => propGlbRefs.current[kind]?.click()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Import {singular} GLB
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => propZipRefs.current[kind]?.click()}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                      >
                        <FileArchive className="h-3.5 w-3.5 text-red-400" />
                        Import {singular} ZIP
                      </button>
                      <input
                        ref={(el) => {
                          propGlbRefs.current[kind] = el;
                        }}
                        type="file"
                        multiple
                        accept=".glb,.gltf,.obj,.stl"
                        onChange={(e) => void handleUploadPropFiles(kind, e)}
                        className="sr-only"
                      />
                      <input
                        ref={(el) => {
                          propZipRefs.current[kind] = el;
                        }}
                        type="file"
                        multiple
                        accept=".zip"
                        onChange={(e) => void handleUploadPropFiles(kind, e)}
                        className="sr-only"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-white">
                  Uploaded World Props ({propsList.length})
                </div>
                <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-900 p-1 text-xs">
                  {(['all', 'tree', 'house', 'shop', 'banner'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setPropFilter(f)}
                      className={`rounded px-2.5 py-1 capitalize ${
                        propFilter === f ? 'bg-red-600 text-white font-medium' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {f === 'all' ? 'All' : `${f}s`}
                    </button>
                  ))}
                </div>
              </div>

              {propsList.filter((p) => propFilter === 'all' || p.kind === propFilter).length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                  No props uploaded in this category yet. Use the GLB or ZIP import buttons above.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {propsList
                    .filter((p) => propFilter === 'all' || p.kind === propFilter)
                    .map((prop) => {
                      const CatIcon =
                        PROP_CATEGORIES.find((c) => c.kind === prop.kind)?.Icon || Trees;
                      return (
                        <div
                          key={prop.id}
                          className="flex flex-col gap-3 rounded-lg border border-white/10 bg-zinc-900/70 p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                <CatIcon className="h-4 w-4 shrink-0 text-red-400" />
                                <span className="truncate">{prop.name}</span>
                              </div>
                              <div className="mt-0.5 font-mono-tech text-[11px] uppercase text-zinc-400">
                                {prop.kind} · {prop.format} · {formatBytes(prop.fileSize)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => handlePatchProp(prop.id, { published: !prop.published })}
                                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                                  prop.published
                                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-zinc-800 text-zinc-400 border border-white/10'
                                }`}
                              >
                                {prop.published ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                                {prop.published ? 'Live' : 'Hidden'}
                              </button>
                              <button
                                onClick={() => handleRemoveProp(prop.id)}
                                aria-label={`Delete ${prop.name}`}
                                className="rounded border border-white/10 bg-zinc-800 p-1.5 text-zinc-400 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <div className="mb-1 flex items-center gap-1 text-[11px] text-zinc-400">
                                <RotateCw className="h-3 w-3" /> Direction
                              </div>
                              <div className="flex gap-0.5 rounded bg-zinc-950 p-0.5">
                                {[0, 90, 180, 270].map((deg) => (
                                  <button
                                    key={deg}
                                    onClick={() => handlePatchProp(prop.id, { yawOffsetDeg: deg })}
                                    className={`flex-1 rounded py-1 font-mono-tech text-[10px] ${
                                      prop.yawOffsetDeg === deg ? 'bg-red-600 text-white' : 'text-zinc-400'
                                    }`}
                                  >
                                    {deg}°
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div>
                              <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                                <span>Scale</span>
                                <span className="font-mono-tech text-zinc-200">{prop.scale.toFixed(2)}×</span>
                              </div>
                              <input
                                type="range"
                                min={0.25}
                                max={3.5}
                                step={0.05}
                                value={prop.scale}
                                onChange={(e) => handlePatchProp(prop.id, { scale: Number(e.target.value) })}
                                className="apex-slider"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}

        {section === 'settings' && settings && (
          <div className="mx-auto grid max-w-3xl grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs text-zinc-300">Game Title</label>
              <input
                type="text"
                value={settings.title}
                onChange={(e) => setSettings({ ...settings, title: e.target.value })}
                onBlur={() => handlePatchSettings({ title: settings.title })}
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-zinc-300">Subtitle</label>
              <input
                type="text"
                value={settings.subtitle}
                onChange={(e) => setSettings({ ...settings, subtitle: e.target.value })}
                onBlur={() => handlePatchSettings({ subtitle: settings.subtitle })}
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-zinc-300">Default Weather</label>
              <select
                value={settings.defaultWeatherPreset}
                onChange={(e) =>
                  handlePatchSettings({ defaultWeatherPreset: e.target.value as WeatherPresetId })
                }
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              >
                {(Object.keys(WEATHER_PRESETS) as WeatherPresetId[]).map((id) => (
                  <option key={id} value={id} className="bg-zinc-900">
                    {WEATHER_PRESETS[id].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs text-zinc-300">
                <span>Default Laps</span>
                <span className="font-mono-tech">{settings.defaultLaps}</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={settings.defaultLaps}
                onChange={(e) => handlePatchSettings({ defaultLaps: Number(e.target.value) })}
                className="apex-slider"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs text-zinc-300">
                <span>AI Opponents</span>
                <span className="font-mono-tech">{settings.defaultAiOpponents}</span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                value={settings.defaultAiOpponents}
                onChange={(e) =>
                  handlePatchSettings({ defaultAiOpponents: Number(e.target.value) })
                }
                className="apex-slider"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs text-zinc-300">
                <span>Max Players per Room</span>
                <span className="font-mono-tech">{settings.maxPlayersPerRoom ?? 8}</span>
              </div>
              <input
                type="range"
                min={2}
                max={8}
                value={settings.maxPlayersPerRoom ?? 8}
                onChange={(e) =>
                  handlePatchSettings({ maxPlayersPerRoom: Number(e.target.value) })
                }
                className="apex-slider"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs text-zinc-300">
                Main Menu Announcement Banner (optional)
              </label>
              <input
                type="text"
                maxLength={140}
                placeholder="e.g. New GT3 cars uploaded! Check the Garage."
                value={settings.announcement ?? ''}
                onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
                onBlur={() => handlePatchSettings({ announcement: settings.announcement ?? '' })}
                className="w-full rounded-lg border border-white/12 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2.5 sm:col-span-2">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-zinc-900/70 px-4 py-3 text-sm text-white">
                <span>Allow players to customize weather</span>
                <input
                  type="checkbox"
                  checked={settings.allowWeatherChange}
                  onChange={(e) =>
                    handlePatchSettings({ allowWeatherChange: e.target.checked })
                  }
                  className="h-4 w-4 accent-red-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-zinc-900/70 px-4 py-3 text-sm text-white">
                <span>Enable multiplayer lobbies</span>
                <input
                  type="checkbox"
                  checked={settings.allowMultiplayer}
                  onChange={(e) =>
                    handlePatchSettings({ allowMultiplayer: e.target.checked })
                  }
                  className="h-4 w-4 accent-red-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-zinc-900/70 px-4 py-3 text-sm text-white">
                <span>Enable AI traffic in Open World</span>
                <input
                  type="checkbox"
                  checked={settings.allowTraffic ?? true}
                  onChange={(e) =>
                    handlePatchSettings({ allowTraffic: e.target.checked })
                  }
                  className="h-4 w-4 accent-red-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-zinc-900/70 px-4 py-3 text-sm text-white">
                <span>Enable vehicle collision damage</span>
                <input
                  type="checkbox"
                  checked={settings.allowDamage ?? true}
                  onChange={(e) =>
                    handlePatchSettings({ allowDamage: e.target.checked })
                  }
                  className="h-4 w-4 accent-red-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-zinc-900/70 px-4 py-3 text-sm text-white">
                <span>Allow player car customization (paint &amp; kits)</span>
                <input
                  type="checkbox"
                  checked={settings.allowCarCustomization ?? true}
                  onChange={(e) =>
                    handlePatchSettings({ allowCarCustomization: e.target.checked })
                  }
                  className="h-4 w-4 accent-red-600"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import pLimit from 'p-limit';
import * as THREE from 'three';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trees,
  XCircle,
} from 'lucide-react';
import type { ServerMapItem, ServerPropItem } from '../game/types';
import {
  environmentRealismManager,
  type EnvAssetDescriptor,
  type EnvAssetKind,
  type EnvEnhancementStatus,
  type EnvironmentLodSettings,
  type EnvironmentRealismReport,
} from '../game/environmentRealismManager';

interface AdminEnvironmentRealismSectionProps {
  maps: ServerMapItem[];
  propsList: ServerPropItem[];
  onPreview: (item: {
    title: string;
    url: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    yawOffsetDeg?: number;
    envAssetId?: string;
    envKind?: EnvAssetKind;
    initialMode?: 'enhanced' | 'original';
  }) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const STATUS_BADGE: Record<EnvEnhancementStatus, { label: string; cls: string }> = {
  enhanced: { label: 'Enhanced', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' },
  restored: { label: 'Original', cls: 'border-sky-500/40 bg-sky-500/15 text-sky-300' },
  missing_textures: { label: 'Missing Textures', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-300' },
  missing_materials: { label: 'Missing Materials', cls: 'border-orange-500/40 bg-orange-500/15 text-orange-300' },
  error: { label: 'Load Error', cls: 'border-red-500/40 bg-red-500/15 text-red-300' },
  pending: { label: 'Awaiting', cls: 'border-zinc-500/40 bg-zinc-700/30 text-zinc-300' },
};

async function loadEnvModelForInspection(asset: EnvAssetDescriptor): Promise<THREE.Object3D> {
  if (!asset.url) throw new Error('Asset has no binary URL.');
  if (asset.format === 'glb' || asset.format === 'gltf') {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    loader.setDRACOLoader(draco);
    try {
      const gltf = await loader.loadAsync(asset.url);
      return gltf.scene;
    } finally {
      draco.dispose();
    }
  }
  if (asset.format === 'obj') {
    return new OBJLoader().loadAsync(asset.url);
  }
  const geo = await new STLLoader().loadAsync(asset.url);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#9ca3af' }));
}

function disposeTempObject(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.geometry?.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
      else m.material?.dispose();
    }
  });
}

export function AdminEnvironmentRealismSection({
  maps,
  propsList,
  onPreview,
  onSuccess,
  onError,
}: AdminEnvironmentRealismSectionProps) {
  const [tick, setTick] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EnvEnhancementStatus>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'track' | 'nature' | 'structure'>('all');
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [lod, setLod] = useState<EnvironmentLodSettings>(() => environmentRealismManager.getLodSettings());

  useEffect(() => {
    return environmentRealismManager.subscribe(() => {
      setTick((v) => v + 1);
      setLod(environmentRealismManager.getLodSettings());
    });
  }, []);

  const assets = useMemo<EnvAssetDescriptor[]>(() => {
    const mapAssets: EnvAssetDescriptor[] = maps
      .filter((m) => Boolean(m.url && m.format))
      .map((m) => ({
        id: m.id,
        name: m.name,
        kind: 'track',
        format: m.format,
        url: m.url,
        sourceLabel: 'Track Manager',
      }));
    const propAssets: EnvAssetDescriptor[] = propsList.map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      format: p.format,
      url: p.url,
      sourceLabel: 'Environment Props',
    }));
    return [...mapAssets, ...propAssets];
  }, [maps, propsList]);

  const yawById = useMemo(() => {
    const out = new Map<string, number>();
    propsList.forEach((p) => out.set(p.id, p.yawOffsetDeg ?? 0));
    return out;
  }, [propsList]);

  const summary = useMemo(() => {
    void tick;
    return environmentRealismManager.computeSummary(assets);
  }, [assets, tick]);

  const rows = useMemo(() => {
    void tick;
    const q = search.trim().toLowerCase();
    return assets
      .map((asset) => {
        const report: EnvironmentRealismReport | undefined = environmentRealismManager.getReport(asset.id);
        const status: EnvEnhancementStatus = report?.status ?? 'pending';
        return { asset, report, status, forceOrig: environmentRealismManager.isForceOriginal(asset.id) };
      })
      .filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (kindFilter === 'track' && r.asset.kind !== 'track') return false;
        if (kindFilter === 'nature' && !['tree', 'nature', 'rock', 'mountain'].includes(r.asset.kind)) return false;
        if (kindFilter === 'structure' && ['track', 'tree', 'nature', 'rock', 'mountain'].includes(r.asset.kind)) return false;
        if (!q) return true;
        return (
          r.asset.name.toLowerCase().includes(q) ||
          r.asset.id.toLowerCase().includes(q) ||
          r.asset.kind.toLowerCase().includes(q) ||
          r.asset.format.toLowerCase().includes(q)
        );
      });
  }, [assets, search, statusFilter, kindFilter, tick]);

  const reprocessOne = async (asset: EnvAssetDescriptor) => {
    setBusyIds((prev) => new Set(prev).add(asset.id));
    let obj: THREE.Object3D | null = null;
    try {
      obj = await loadEnvModelForInspection(asset);
      environmentRealismManager.setForceOriginal(asset.id, false);
      const res = environmentRealismManager.enhanceEnvironmentObject(asset, obj, {
        cloneMaterials: true,
        mode: 'enhanced',
        persistReport: true,
      });
      onSuccess(
        `Enhanced "${asset.name}" (${res.report.materialCount} mats, ${res.report.colorSpaceFixes} color-space fixes, ${res.report.uvFixes} UV2 fixes).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to inspect environment asset.';
      environmentRealismManager.markError(asset, msg);
      onError(`"${asset.name}": ${msg}`);
    } finally {
      if (obj) disposeTempObject(obj);
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(asset.id);
        return next;
      });
    }
  };

  const reprocessAll = async () => {
    if (assets.length === 0 || batchProgress) return;
    setBatchProgress({ done: 0, total: assets.length });
    const limit = pLimit(2);
    let done = 0;
    let okCount = 0;
    let errCount = 0;

    await Promise.all(
      assets.map((asset) =>
        limit(async () => {
          setBusyIds((prev) => new Set(prev).add(asset.id));
          let obj: THREE.Object3D | null = null;
          try {
            obj = await loadEnvModelForInspection(asset);
            environmentRealismManager.enhanceEnvironmentObject(asset, obj, {
              cloneMaterials: true,
              mode: environmentRealismManager.isForceOriginal(asset.id) ? 'original' : 'enhanced',
              persistReport: true,
            });
            okCount++;
          } catch (err) {
            errCount++;
            environmentRealismManager.markError(
              asset,
              err instanceof Error ? err.message : 'Failed to inspect environment asset.'
            );
          } finally {
            if (obj) disposeTempObject(obj);
            done++;
            setBatchProgress({ done, total: assets.length });
            setBusyIds((prev) => {
              const next = new Set(prev);
              next.delete(asset.id);
              return next;
            });
          }
        })
      )
    );

    setBatchProgress(null);
    onSuccess(`Processed ${okCount}/${assets.length} environment asset(s)${errCount > 0 ? ` (${errCount} errors)` : ''}.`);
  };

  const toggleOriginal = (asset: EnvAssetDescriptor, restoreOrig: boolean) => {
    environmentRealismManager.setForceOriginal(asset.id, restoreOrig);
    onSuccess(
      restoreOrig
        ? `Restored original materials for "${asset.name}". Uploaded file untouched.`
        : `Re-enabled enhanced PBR realism for "${asset.name}".`
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-zinc-900/90 p-4">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <Trees className="h-4 w-4 text-emerald-400" />
            Environment Realism &amp; LOD Pipeline
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Non-destructive PBR calibration for uploaded 3D tracks, trees, rocks, buildings, bridges, tunnels, streetlights, barriers, and signs. Original files and colors are always preserved.
          </p>
        </div>
        <button
          type="button"
          disabled={Boolean(batchProgress) || assets.length === 0}
          onClick={reprocessAll}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${batchProgress ? 'animate-spin' : ''}`} />
          {batchProgress ? `Processing ${batchProgress.done}/${batchProgress.total}...` : 'Reprocess All Assets'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-white/10 bg-zinc-900/80 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Tracks &amp; Props</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-white">{summary.total}</div>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300">Enhanced</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-emerald-300">{summary.enhanced}</div>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-amber-300">Missing Textures</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-amber-300">{summary.missingTextures}</div>
        </div>
        <div className="rounded-xl border border-orange-500/25 bg-orange-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-orange-300">Missing Materials</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-orange-300">{summary.missingMaterials}</div>
        </div>
        <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-red-300">Load Errors</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-red-300">{summary.errors}</div>
        </div>
        <div className="rounded-xl border border-zinc-500/25 bg-zinc-900/80 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Awaiting</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-zinc-200">{summary.pending}</div>
        </div>
      </div>

      {/* Live LOD & Grounding Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-zinc-900/75 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
          <span>World LOD &amp; Grounding Settings</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
          <label className="flex items-center gap-2">
            <span>Draw Distance</span>
            <input
              type="range"
              min={0.5}
              max={1.6}
              step={0.1}
              value={lod.drawDistanceMultiplier}
              onChange={(e) => {
                environmentRealismManager.setLodSettings({
                  drawDistanceMultiplier: Number(e.target.value),
                });
              }}
              className="w-28 accent-emerald-400"
            />
            <span className="w-10 font-mono-tech text-emerald-300">{Math.round(lod.drawDistanceMultiplier * 100)}%</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={lod.groundSinkEnabled}
              onChange={(e) =>
                environmentRealismManager.setLodSettings({ groundSinkEnabled: e.target.checked })
              }
              className="accent-emerald-400"
            />
            <span>Slope Ground Sink</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={lod.shadowsEnabled}
              onChange={(e) =>
                environmentRealismManager.setLodSettings({ shadowsEnabled: e.target.checked })
              }
              className="accent-emerald-400"
            />
            <span>Prop Shadows</span>
          </label>
          <button
            type="button"
            onClick={() => {
              environmentRealismManager.resetLodSettings();
              onSuccess('Reset environment LOD settings to defaults.');
            }}
            className="rounded border border-white/15 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-emerald-400/50"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search uploaded tracks, trees, buildings, props..."
            className="w-full rounded-lg border border-white/15 bg-zinc-900 py-1.5 pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as 'all' | 'track' | 'nature' | 'structure')}
          className="rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
        >
          <option value="all">All Categories</option>
          <option value="track">3D Tracks</option>
          <option value="nature">Trees, Nature &amp; Rocks</option>
          <option value="structure">Buildings, Bridges &amp; Props</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | EnvEnhancementStatus)}
          className="rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="enhanced">Enhanced</option>
          <option value="pending">Awaiting</option>
          <option value="missing_textures">Missing Textures</option>
          <option value="missing_materials">Missing Materials</option>
          <option value="restored">Restored Original</option>
          <option value="error">Errors</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-zinc-950">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="border-b border-white/10 bg-zinc-900/90 text-[10px] uppercase tracking-wider text-zinc-400">
            <tr>
              <th className="px-3 py-2.5">Asset</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Detected Materials &amp; Fixes</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                  {assets.length === 0
                    ? 'No uploaded 3D tracks or environment props yet. Built-in procedural terrain, multi-species wind forests, flowing water, clouds, and biome architecture are active automatically.'
                    : 'No uploaded environment assets match the current filter.'}
                </td>
              </tr>
            ) : (
              rows.map(({ asset, report, status, forceOrig }) => {
                const badge = STATUS_BADGE[status];
                const isBusy = busyIds.has(asset.id);
                return (
                  <tr key={asset.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{asset.name}</span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
                          {asset.kind}
                        </span>
                      </div>
                      <div className="font-mono-tech text-[10px] text-zinc-500">
                        {asset.format.toUpperCase()} · {asset.id.slice(0, 18)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                        {status === 'enhanced' && <CheckCircle2 className="h-3 w-3" />}
                        {(status === 'missing_textures' || status === 'missing_materials') && (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {status === 'error' && <XCircle className="h-3 w-3" />}
                        {badge.label}
                      </span>
                      {report?.warnings?.length ? (
                        <div className="mt-1 max-w-[200px] truncate text-[10px] text-amber-300/80" title={report.warnings.join(' | ')}>
                          {report.warnings[0]}
                        </div>
                      ) : null}
                      {report?.errors?.length ? (
                        <div className="mt-1 max-w-[200px] truncate text-[10px] text-red-300" title={report.errors.join(' | ')}>
                          {report.errors[0]}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      {report ? (
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-zinc-300">
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5">{report.materialCount}m</span>
                          {report.colorSamples.slice(0, 4).map((hex) => (
                            <span
                              key={hex}
                              title={hex}
                              className="inline-block h-3.5 w-3.5 rounded-full border border-white/30"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          {report.colorSpaceFixes > 0 && (
                            <span className="rounded bg-purple-950 px-1.5 py-0.5 text-purple-300">
                              +{report.colorSpaceFixes} sRGB/Lin
                            </span>
                          )}
                          {report.uvFixes > 0 && (
                            <span className="rounded bg-sky-950 px-1.5 py-0.5 text-sky-300">
                              +{report.uvFixes} UV2
                            </span>
                          )}
                          {report.foliageAlphaCutouts > 0 && (
                            <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-emerald-300">
                              {report.foliageAlphaCutouts} Leaf Cutout
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] text-zinc-500">Not inspected yet</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        {asset.url && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onPreview({
                                  title: asset.name,
                                  url: asset.url!,
                                  format: asset.format,
                                  yawOffsetDeg: yawById.get(asset.id) ?? 0,
                                  envAssetId: asset.id,
                                  envKind: asset.kind,
                                  initialMode: 'original',
                                })
                              }
                              title="Preview original appearance"
                              className="inline-flex items-center gap-1 rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-200 hover:border-white/40"
                            >
                              <Eye className="h-3 w-3" /> Orig
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onPreview({
                                  title: asset.name,
                                  url: asset.url!,
                                  format: asset.format,
                                  yawOffsetDeg: yawById.get(asset.id) ?? 0,
                                  envAssetId: asset.id,
                                  envKind: asset.kind,
                                  initialMode: 'enhanced',
                                })
                              }
                              title="Preview enhanced appearance"
                              className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/25"
                            >
                              <Sparkles className="h-3 w-3" /> Enh
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => reprocessOne(asset)}
                          title="Reprocess asset"
                          className="inline-flex items-center gap-1 rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[10px] text-white hover:border-emerald-400/50 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleOriginal(asset, !forceOrig)}
                          title={forceOrig ? 'Re-enable enhanced materials' : 'Restore original materials'}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${
                            forceOrig
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {forceOrig ? 'Enhance' : 'Restore'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

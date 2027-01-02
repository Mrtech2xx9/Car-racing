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
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { CarModelSpec, ServerCarItem } from '../game/types';
import {
  vehicleRealismManager,
  type VehicleEnhancementStatus,
  type VehicleRealismReport,
} from '../game/vehicleRealismManager';

interface AdminVehicleRealismSectionProps {
  cars: ServerCarItem[];
  onPreview: (item: {
    title: string;
    url: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    yawOffsetDeg?: number;
    vehicleId?: string;
    initialMode?: 'enhanced' | 'original';
  }) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const STATUS_BADGE: Record<VehicleEnhancementStatus, { label: string; cls: string }> = {
  enhanced: { label: 'Enhanced', cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' },
  restored: { label: 'Original', cls: 'border-sky-500/40 bg-sky-500/15 text-sky-300' },
  missing_textures: { label: 'Missing Textures', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-300' },
  missing_materials: { label: 'Missing Materials', cls: 'border-orange-500/40 bg-orange-500/15 text-orange-300' },
  error: { label: 'Load Error', cls: 'border-red-500/40 bg-red-500/15 text-red-300' },
  pending: { label: 'Awaiting', cls: 'border-zinc-500/40 bg-zinc-700/30 text-zinc-300' },
};

async function loadCarModelForInspection(spec: CarModelSpec): Promise<THREE.Object3D> {
  if (!spec.url) throw new Error('Vehicle has no binary URL.');
  if (spec.format === 'glb' || spec.format === 'gltf') {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    loader.setDRACOLoader(draco);
    try {
      const gltf = await loader.loadAsync(spec.url);
      return gltf.scene;
    } finally {
      draco.dispose();
    }
  }
  if (spec.format === 'obj') {
    return new OBJLoader().loadAsync(spec.url);
  }
  const geo = await new STLLoader().loadAsync(spec.url);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: spec.defaultColor || '#cbd5e1' }));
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

function toCarSpec(item: ServerCarItem): CarModelSpec {
  return {
    id: item.id,
    name: item.name,
    category: item.category || 'Sports',
    sourceLabel: 'Admin Catalog',
    url: item.url,
    format: item.format,
    yawOffsetDeg: item.yawOffsetDeg ?? 0,
    scale: item.scale ?? 1,
    defaultColor: item.defaultColor,
    vehicleNumber: item.vehicleNumber,
  };
}

export function AdminVehicleRealismSection({
  cars,
  onPreview,
  onSuccess,
  onError,
}: AdminVehicleRealismSectionProps) {
  const [reportsTick, setReportsTick] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | VehicleEnhancementStatus>('all');
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    return vehicleRealismManager.subscribe(() => setReportsTick((v) => v + 1));
  }, []);

  const carSpecs = useMemo(() => cars.map(toCarSpec), [cars]);

  const summary = useMemo(() => {
    void reportsTick;
    return vehicleRealismManager.computeSummary(carSpecs);
  }, [carSpecs, reportsTick]);

  const rows = useMemo(() => {
    void reportsTick;
    const q = search.trim().toLowerCase();
    return carSpecs
      .map((spec) => {
        const report: VehicleRealismReport | undefined = vehicleRealismManager.getReport(spec.id);
        const status: VehicleEnhancementStatus = report?.status ?? 'pending';
        return { spec, report, status, forceOrig: vehicleRealismManager.isForceOriginal(spec.id) };
      })
      .filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (!q) return true;
        return (
          r.spec.name.toLowerCase().includes(q) ||
          r.spec.id.toLowerCase().includes(q) ||
          r.spec.format.toLowerCase().includes(q)
        );
      });
  }, [carSpecs, search, statusFilter, reportsTick]);

  const reprocessOne = async (spec: CarModelSpec) => {
    setBusyIds((prev) => new Set(prev).add(spec.id));
    let obj: THREE.Object3D | null = null;
    try {
      obj = await loadCarModelForInspection(spec);
      vehicleRealismManager.setForceOriginal(spec.id, false);
      const res = vehicleRealismManager.enhanceVehicleObject(spec, obj, {
        cloneMaterials: true,
        mode: 'enhanced',
        persistReport: true,
      });
      onSuccess(`Enhanced "${spec.name}" (${res.report.stagesCompleted}/20 stages, ${res.report.materialCount} mats).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to inspect model.';
      vehicleRealismManager.markError(spec, msg);
      onError(`"${spec.name}": ${msg}`);
    } finally {
      if (obj) disposeTempObject(obj);
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(spec.id);
        return next;
      });
    }
  };

  const reprocessAll = async () => {
    if (carSpecs.length === 0 || batchProgress) return;
    setBatchProgress({ done: 0, total: carSpecs.length });
    const limit = pLimit(2);
    let done = 0;
    let okCount = 0;
    let errCount = 0;

    await Promise.all(
      carSpecs.map((spec) =>
        limit(async () => {
          setBusyIds((prev) => new Set(prev).add(spec.id));
          let obj: THREE.Object3D | null = null;
          try {
            obj = await loadCarModelForInspection(spec);
            vehicleRealismManager.enhanceVehicleObject(spec, obj, {
              cloneMaterials: true,
              mode: vehicleRealismManager.isForceOriginal(spec.id) ? 'original' : 'enhanced',
              persistReport: true,
            });
            okCount++;
          } catch (err) {
            errCount++;
            vehicleRealismManager.markError(
              spec,
              err instanceof Error ? err.message : 'Failed to inspect model.'
            );
          } finally {
            if (obj) disposeTempObject(obj);
            done++;
            setBatchProgress({ done, total: carSpecs.length });
            setBusyIds((prev) => {
              const next = new Set(prev);
              next.delete(spec.id);
              return next;
            });
          }
        })
      )
    );

    setBatchProgress(null);
    onSuccess(`Processed ${okCount}/${carSpecs.length} vehicle(s)${errCount > 0 ? ` (${errCount} errors)` : ''}.`);
  };

  const toggleOriginal = (spec: CarModelSpec, restoreOrig: boolean) => {
    vehicleRealismManager.setForceOriginal(spec.id, restoreOrig);
    onSuccess(
      restoreOrig
        ? `Restored original materials for "${spec.name}". Uploaded GLB file untouched.`
        : `Re-enabled enhanced PBR realism for "${spec.name}".`
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-zinc-900/90 p-4">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <Sparkles className="h-4 w-4 text-amber-400" />
            Vehicle Realism Enhancement Pipeline
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            20-stage non-destructive PBR enhancement. Preserves original colors, decals, logos, matte/metallic finishes, interiors, glass tint, and uploaded files.
          </p>
        </div>
        <button
          type="button"
          disabled={Boolean(batchProgress) || carSpecs.length === 0}
          onClick={reprocessAll}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${batchProgress ? 'animate-spin' : ''}`} />
          {batchProgress ? `Processing ${batchProgress.done}/${batchProgress.total}...` : 'Reprocess All Vehicles'}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-white/10 bg-zinc-900/80 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Imported Cars</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-white">{summary.totalImported}</div>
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

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search imported vehicles..."
            className="w-full rounded-lg border border-white/15 bg-zinc-900 py-1.5 pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | VehicleEnhancementStatus)}
          className="rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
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

      {/* Vehicle Table */}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-zinc-950">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="border-b border-white/10 bg-zinc-900/90 text-[10px] uppercase tracking-wider text-zinc-400">
            <tr>
              <th className="px-3 py-2.5">Vehicle</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Original Colors & Finish</th>
              <th className="px-3 py-2.5">Detected Details</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-zinc-400">
                  No imported vehicles match the current filter.
                </td>
              </tr>
            ) : (
              rows.map(({ spec, report, status, forceOrig }) => {
                const badge = STATUS_BADGE[status];
                const isBusy = busyIds.has(spec.id);
                return (
                  <tr key={spec.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-white">
                        {spec.vehicleNumber ? `#${String(spec.vehicleNumber).padStart(3, '0')} ` : ''}
                        {spec.name}
                      </div>
                      <div className="font-mono-tech text-[10px] text-zinc-500">
                        {spec.format.toUpperCase()} · {spec.id.slice(0, 18)}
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
                        <div className="mt-1 max-w-[180px] truncate text-[10px] text-amber-300/80" title={report.warnings.join(' | ')}>
                          {report.warnings[0]}
                        </div>
                      ) : null}
                      {report?.errors?.length ? (
                        <div className="mt-1 max-w-[180px] truncate text-[10px] text-red-300" title={report.errors.join(' | ')}>
                          {report.errors[0]}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(report?.originalColorSamples?.length
                          ? report.originalColorSamples
                          : spec.defaultColor
                            ? [spec.defaultColor]
                            : []
                        ).map((hex) => (
                          <span
                            key={hex}
                            title={hex}
                            className="inline-block h-4 w-4 rounded-full border border-white/35"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        {report?.paintFinishes?.length ? (
                          <span className="text-[10px] text-amber-300">
                            {report.paintFinishes.join(', ')}
                          </span>
                        ) : (
                          <span className="text-[10px] text-zinc-500">Not inspected yet</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {report ? (
                        <div className="flex flex-wrap gap-1 text-[10px] text-zinc-300">
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5">{report.materialCount}m</span>
                          {report.hasGlass && <span className="rounded bg-cyan-950 px-1.5 py-0.5 text-cyan-300">Glass</span>}
                          {report.hasDecals && <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-emerald-300">Decals</span>}
                          {report.hasInterior && <span className="rounded bg-sky-950 px-1.5 py-0.5 text-sky-300">Interior</span>}
                          {(report.hasHeadlights || report.hasTaillights) && (
                            <span className="rounded bg-amber-950 px-1.5 py-0.5 text-amber-300">Lights</span>
                          )}
                          {report.hasWheels && <span className="rounded bg-zinc-800 px-1.5 py-0.5">Wheels</span>}
                          {report.colorSpaceFixes > 0 && (
                            <span className="rounded bg-purple-950 px-1.5 py-0.5 text-purple-300">
                              +{report.colorSpaceFixes} sRGB/Lin
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        {spec.url && spec.format !== 'builtin' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onPreview({
                                  title: spec.name,
                                  url: spec.url!,
                                  format: spec.format as 'glb' | 'gltf' | 'obj' | 'stl',
                                  yawOffsetDeg: spec.yawOffsetDeg,
                                  vehicleId: spec.id,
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
                                  title: spec.name,
                                  url: spec.url!,
                                  format: spec.format as 'glb' | 'gltf' | 'obj' | 'stl',
                                  yawOffsetDeg: spec.yawOffsetDeg,
                                  vehicleId: spec.id,
                                  initialMode: 'enhanced',
                                })
                              }
                              title="Preview enhanced appearance"
                              className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-500/25"
                            >
                              <Sparkles className="h-3 w-3" /> Enh
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => reprocessOne(spec)}
                          title="Reprocess vehicle"
                          className="inline-flex items-center gap-1 rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[10px] text-white hover:border-amber-400/50 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleOriginal(spec, !forceOrig)}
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

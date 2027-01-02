import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Eye,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trees,
} from 'lucide-react';
import {
  rebuildAdminPropCollisions,
  updateAdminProp,
} from '../game/catalogClient';
import {
  CollisionShape,
  CollisionType,
  detectMissingCollisionConfig,
  inferCollisionShapeForKind,
  inferCollisionTypeForKind,
} from '../game/collisionSystem';
import { ServerPropItem } from '../game/types';

interface AdminCollisionSectionProps {
  token: string;
  propsList: ServerPropItem[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type FilterMode = 'all' | 'missing' | 'solid' | 'tree' | 'flexible' | 'none';

const TYPE_OPTIONS: Array<{ id: CollisionType; label: string; desc: string; badge: string }> = [
  {
    id: 'solid',
    label: 'Solid',
    desc: 'Blocks vehicles completely (houses, buildings, walls, poles, barriers, rocks).',
    badge: 'bg-red-500/20 text-red-300 border-red-500/40',
  },
  {
    id: 'tree',
    label: 'Tree (Trunk Only)',
    desc: 'Trunk cylinder blocks vehicles; canopy, branches & leaves remain non-solid.',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  {
    id: 'flexible',
    label: 'Flexible Vegetation',
    desc: 'Bushes, grass & small plants bend/sway on contact without hard stopping.',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  {
    id: 'none',
    label: 'None (Disabled)',
    desc: 'Decorative object with zero vehicle collision.',
    badge: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/50',
  },
];

const SHAPE_OPTIONS: Array<{ id: CollisionShape; label: string }> = [
  { id: 'auto', label: 'Auto (Inspect GLB)' },
  { id: 'box', label: 'Box (AABB)' },
  { id: 'trunk', label: 'Tree Trunk Cylinder' },
  { id: 'cylinder', label: 'Cylinder (Pole/Base)' },
  { id: 'sphere', label: 'Sphere (Rock/Round)' },
];

export function AdminCollisionSection({
  token,
  propsList,
  onRefresh,
  onSuccess,
  onError,
}: AdminCollisionSectionProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedId, setSelectedId] = useState<string | null>(propsList[0]?.id ?? null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);

  const [draft, setDraft] = useState<{
    collisionEnabled: boolean;
    collisionType: CollisionType;
    collisionShape: CollisionShape;
    collisionScale: number;
    collisionRadius: string;
    collisionOffsetX: number;
    collisionOffsetZ: number;
  } | null>(null);

  const summary = useMemo(() => {
    let missing = 0;
    let solid = 0;
    let tree = 0;
    let flexible = 0;
    let none = 0;
    for (const p of propsList) {
      if (detectMissingCollisionConfig(p)) missing++;
      const t = p.collisionEnabled === false ? 'none' : p.collisionType || inferCollisionTypeForKind(p.kind, p.name);
      if (t === 'solid') solid++;
      else if (t === 'tree') tree++;
      else if (t === 'flexible') flexible++;
      else none++;
    }
    return { total: propsList.length, missing, solid, tree, flexible, none };
  }, [propsList]);

  const filtered = useMemo(() => {
    return propsList.filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'missing') return detectMissingCollisionConfig(p);
      const t = p.collisionEnabled === false ? 'none' : p.collisionType || inferCollisionTypeForKind(p.kind, p.name);
      return t === filter;
    });
  }, [propsList, filter]);

  const selectedProp = useMemo(
    () => propsList.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [propsList, filtered, selectedId]
  );

  const openEditor = (p: ServerPropItem) => {
    setSelectedId(p.id);
    const inferredType = inferCollisionTypeForKind(p.kind, p.name);
    const inferredShape = inferCollisionShapeForKind(p.kind, p.name);
    setDraft({
      collisionEnabled: p.collisionEnabled ?? (p.collisionType !== 'none'),
      collisionType: p.collisionType || inferredType,
      collisionShape: p.collisionShape || (inferredType === 'tree' ? 'trunk' : inferredShape),
      collisionScale: p.collisionScale ?? 1,
      collisionRadius: p.collisionRadius ? String(p.collisionRadius) : '',
      collisionOffsetX: p.collisionOffsetX ?? 0,
      collisionOffsetZ: p.collisionOffsetZ ?? 0,
    });
  };

  const activeDraft =
    draft && selectedProp && selectedId === selectedProp.id
      ? draft
      : selectedProp
        ? {
            collisionEnabled: selectedProp.collisionEnabled ?? selectedProp.collisionType !== 'none',
            collisionType: selectedProp.collisionType || inferCollisionTypeForKind(selectedProp.kind, selectedProp.name),
            collisionShape:
              selectedProp.collisionShape ||
              (inferCollisionTypeForKind(selectedProp.kind, selectedProp.name) === 'tree'
                ? 'trunk'
                : inferCollisionShapeForKind(selectedProp.kind, selectedProp.name)),
            collisionScale: selectedProp.collisionScale ?? 1,
            collisionRadius: selectedProp.collisionRadius ? String(selectedProp.collisionRadius) : '',
            collisionOffsetX: selectedProp.collisionOffsetX ?? 0,
            collisionOffsetZ: selectedProp.collisionOffsetZ ?? 0,
          }
        : null;

  const handleSave = async () => {
    if (!selectedProp || !activeDraft) return;
    setSavingId(selectedProp.id);
    try {
      const parsedRad = activeDraft.collisionRadius.trim() ? Number(activeDraft.collisionRadius) : 0;
      await updateAdminProp(token, selectedProp.id, {
        collisionEnabled: activeDraft.collisionEnabled,
        collision: activeDraft.collisionEnabled && activeDraft.collisionType !== 'none',
        collisionType: activeDraft.collisionEnabled ? activeDraft.collisionType : 'none',
        collisionShape: activeDraft.collisionShape,
        collisionScale: activeDraft.collisionScale,
        collisionRadius: Number.isFinite(parsedRad) && parsedRad > 0.05 ? parsedRad : undefined,
        collisionOffsetX: activeDraft.collisionOffsetX,
        collisionOffsetZ: activeDraft.collisionOffsetZ,
      });
      await onRefresh();
      onSuccess(`Saved collision config for "${selectedProp.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save collision configuration.');
    } finally {
      setSavingId(null);
    }
  };

  const handleRebuildAll = async (force: boolean) => {
    setRebuilding(true);
    try {
      const res = await rebuildAdminPropCollisions(token, force);
      await onRefresh();
      onSuccess(`Rebuilt collision configs for ${res.updatedCount} asset(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to rebuild collisions.');
    } finally {
      setRebuilding(false);
    }
  };

  const previewColor =
    !activeDraft || !activeDraft.collisionEnabled || activeDraft.collisionType === 'none'
      ? '#71717a'
      : activeDraft.collisionType === 'tree'
        ? '#f59e0b'
        : activeDraft.collisionType === 'flexible'
          ? '#22c55e'
          : '#ef4444';

  const pxScale = Math.max(0.25, Math.min(2.2, activeDraft?.collisionScale ?? 1));
  const ox = Math.max(-42, Math.min(42, (activeDraft?.collisionOffsetX ?? 0) * 8));
  const oz = Math.max(-42, Math.min(42, (activeDraft?.collisionOffsetZ ?? 0) * 8));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-white">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Open-World Collision Manager
          </h3>
          <p className="mt-1 max-w-2xl text-xs text-zinc-400">
            Configure solid buildings, houses, walls, bridges, poles, trunk-only tree cylinders, and flexible bendable
            vegetation for every imported GLB/GLTF/OBJ/STL asset. Built-in open-world structures (skyscrapers, cottages,
            tunnel walls, streetlights, utility poles, rocks, bridge piers, shelters, trees & bushes) use spatial-grid
            collision automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={rebuilding}
            onClick={() => void handleRebuildAll(false)}
            className="btn-feedback flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
            Auto-Fix Missing ({summary.missing})
          </button>
          <button
            type="button"
            disabled={rebuilding}
            onClick={() => void handleRebuildAll(true)}
            className="btn-feedback flex items-center gap-1.5 rounded-lg border border-red-500/45 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
          >
            <Box className="h-3.5 w-3.5" />
            Rebuild All Collisions
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-white/10 bg-zinc-900/60 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Assets</div>
          <div className="mt-0.5 font-mono-tech text-lg font-bold text-white">{summary.total}</div>
        </div>
        <div className="rounded-lg border border-red-500/25 bg-red-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-red-300">Solid</div>
          <div className="mt-0.5 font-mono-tech text-lg font-bold text-red-200">{summary.solid}</div>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-amber-300">Tree Trunk</div>
          <div className="mt-0.5 font-mono-tech text-lg font-bold text-amber-200">{summary.tree}</div>
        </div>
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300">Flexible</div>
          <div className="mt-0.5 font-mono-tech text-lg font-bold text-emerald-200">{summary.flexible}</div>
        </div>
        <div className="rounded-lg border border-zinc-700/50 bg-zinc-900/60 p-3">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Disabled</div>
          <div className="mt-0.5 font-mono-tech text-lg font-bold text-zinc-300">{summary.none}</div>
        </div>
        <div
          className={`rounded-lg border p-3 ${
            summary.missing > 0
              ? 'border-amber-400/50 bg-amber-950/30'
              : 'border-emerald-500/30 bg-emerald-950/20'
          }`}
        >
          <div className="text-[10px] uppercase tracking-wider text-zinc-300">Missing Config</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono-tech text-lg font-bold text-white">
            {summary.missing > 0 ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            )}
            {summary.missing}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'missing', 'solid', 'tree', 'flexible', 'none'] as FilterMode[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`btn-feedback rounded-lg border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
              filter === f
                ? 'border-red-500 bg-red-600/20 text-white'
                : 'border-white/10 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {f === 'missing' ? `Missing (${summary.missing})` : f}
          </button>
        ))}
      </div>

      {propsList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-zinc-900/40 p-8 text-center">
          <Trees className="mx-auto h-8 w-8 text-zinc-500" />
          <p className="mt-2 text-xs text-zinc-400">
            No custom GLB/GLTF environment props uploaded yet. Upload trees, houses, buildings, or barriers under Tree
            & Nature / Environment GLB and their collision boundaries will appear here automatically.
          </p>
          <p className="mt-2 text-[11px] text-emerald-400">
            Built-in open-world collision is active (buildings, cottages, bridges, tunnel walls, streetlights, utility
            poles, boulders, tree trunks & flexible roadside bushes).
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Asset List */}
          <div className="track-scroll max-h-[520px] space-y-1.5 overflow-y-auto pr-1 lg:col-span-5">
            {filtered.map((p) => {
              const missing = detectMissingCollisionConfig(p);
              const effType =
                p.collisionEnabled === false
                  ? 'none'
                  : p.collisionType || inferCollisionTypeForKind(p.kind, p.name);
              const badgeClass =
                TYPE_OPTIONS.find((t) => t.id === effType)?.badge || 'border-white/15 bg-zinc-800 text-zinc-300';
              const isSel = selectedProp?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openEditor(p)}
                  className={`btn-feedback flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left ${
                    isSel
                      ? 'border-red-500/70 bg-red-950/25'
                      : 'border-white/10 bg-zinc-900/60 hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
                      {missing && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      <span className="truncate">{p.name}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-wider text-zinc-400">
                      {p.kind} · {p.format} · shape: {p.collisionShape || 'auto'}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${badgeClass}`}>
                    {effType}
                  </span>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="rounded-lg border border-white/10 bg-zinc-900/40 p-4 text-center text-xs text-zinc-500">
                No assets match this filter.
              </div>
            )}
          </div>

          {/* Interactive Editor + Top-Down Boundary Preview */}
          <div className="lg:col-span-7">
            {selectedProp && activeDraft ? (
              <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-900/75 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div>
                    <div className="text-sm font-bold text-white">{selectedProp.name}</div>
                    <div className="text-[11px] text-zinc-400">
                      Category: <span className="uppercase text-zinc-200">{selectedProp.kind}</span> · Scale:{' '}
                      <span className="font-mono-tech text-zinc-200">{selectedProp.scale.toFixed(2)}×</span>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/70 px-3 py-1.5 text-xs font-semibold text-white">
                    <input
                      type="checkbox"
                      checked={activeDraft.collisionEnabled}
                      onChange={(e) => {
                        setSelectedId(selectedProp.id);
                        setDraft({
                          ...activeDraft,
                          collisionEnabled: e.target.checked,
                          collisionType: e.target.checked
                            ? activeDraft.collisionType === 'none'
                              ? inferCollisionTypeForKind(selectedProp.kind, selectedProp.name)
                              : activeDraft.collisionType
                            : 'none',
                        });
                      }}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Collision Enabled
                  </label>
                </div>

                {/* Type Selector */}
                <div>
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Collision Type
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {TYPE_OPTIONS.map((opt) => {
                      const active = activeDraft.collisionType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(selectedProp.id);
                            setDraft({
                              ...activeDraft,
                              collisionEnabled: opt.id !== 'none',
                              collisionType: opt.id,
                              collisionShape: opt.id === 'tree' ? 'trunk' : activeDraft.collisionShape,
                            });
                          }}
                          className={`btn-feedback rounded-lg border p-2.5 text-left ${
                            active
                              ? 'border-white/50 bg-zinc-800/90'
                              : 'border-white/10 bg-zinc-950/60 hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs font-bold text-white">{opt.label}</div>
                          <div className="mt-0.5 text-[10px] text-zinc-400">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shape + Scale + Offsets */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-[11px] text-zinc-300">
                    Collision Shape
                    <select
                      value={activeDraft.collisionShape}
                      onChange={(e) => {
                        setSelectedId(selectedProp.id);
                        setDraft({ ...activeDraft, collisionShape: e.target.value as CollisionShape });
                      }}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                    >
                      {SHAPE_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-zinc-300">
                    Radius Override (m, optional)
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="30"
                      placeholder="Auto from GLB"
                      value={activeDraft.collisionRadius}
                      onChange={(e) => {
                        setSelectedId(selectedProp.id);
                        setDraft({ ...activeDraft, collisionRadius: e.target.value });
                      }}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-2 text-xs text-white"
                    />
                  </label>
                  <label className="text-[11px] text-zinc-300">
                    Boundary Scale ({activeDraft.collisionScale.toFixed(2)}×)
                    <input
                      type="range"
                      min="0.2"
                      max="2.5"
                      step="0.05"
                      value={activeDraft.collisionScale}
                      onChange={(e) => {
                        setSelectedId(selectedProp.id);
                        setDraft({ ...activeDraft, collisionScale: Number(e.target.value) });
                      }}
                      className="apex-slider mt-2"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-zinc-300">
                      Offset X ({activeDraft.collisionOffsetX.toFixed(1)}m)
                      <input
                        type="range"
                        min="-5"
                        max="5"
                        step="0.1"
                        value={activeDraft.collisionOffsetX}
                        onChange={(e) => {
                          setSelectedId(selectedProp.id);
                          setDraft({ ...activeDraft, collisionOffsetX: Number(e.target.value) });
                        }}
                        className="apex-slider mt-2"
                      />
                    </label>
                    <label className="text-[11px] text-zinc-300">
                      Offset Z ({activeDraft.collisionOffsetZ.toFixed(1)}m)
                      <input
                        type="range"
                        min="-5"
                        max="5"
                        step="0.1"
                        value={activeDraft.collisionOffsetZ}
                        onChange={(e) => {
                          setSelectedId(selectedProp.id);
                          setDraft({ ...activeDraft, collisionOffsetZ: Number(e.target.value) });
                        }}
                        className="apex-slider mt-2"
                      />
                    </label>
                  </div>
                </div>

                {/* Top-down SVG Boundary Preview */}
                <div className="rounded-lg border border-white/10 bg-zinc-950/85 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    <span className="flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5" /> Top-Down Collision Boundary Preview
                    </span>
                    <span style={{ color: previewColor }}>{activeDraft.collisionType}</span>
                  </div>
                  <svg viewBox="0 0 260 120" className="h-28 w-full rounded bg-zinc-900/80">
                    <line x1="0" y1="60" x2="260" y2="60" stroke="#27272a" strokeDasharray="3 3" />
                    <line x1="130" y1="0" x2="130" y2="120" stroke="#27272a" strokeDasharray="3 3" />
                    {/* Car reference footprint */}
                    <rect x="26" y="47" width="32" height="26" rx="5" fill="#1d4ed8" fillOpacity="0.35" stroke="#60a5fa" strokeWidth="1.5" />
                    <text x="42" y="88" textAnchor="middle" fill="#93c5fd" fontSize="8">Car (1.65m)</text>
                    {/* Visual canopy hint for trees */}
                    {activeDraft.collisionType === 'tree' && (
                      <circle cx={130 + ox} cy={60 + oz} r={38} fill="#14532d" fillOpacity="0.25" stroke="#22c55e" strokeDasharray="4 3" strokeWidth="1" />
                    )}
                    {/* Configured collision shape */}
                    {activeDraft.collisionShape === 'box' && activeDraft.collisionType !== 'tree' ? (
                      <rect
                        x={130 + ox - 28 * pxScale}
                        y={60 + oz - 24 * pxScale}
                        width={56 * pxScale}
                        height={48 * pxScale}
                        fill={previewColor}
                        fillOpacity="0.22"
                        stroke={previewColor}
                        strokeWidth="2"
                      />
                    ) : (
                      <circle
                        cx={130 + ox}
                        cy={60 + oz}
                        r={activeDraft.collisionType === 'tree' ? 12 * pxScale : 24 * pxScale}
                        fill={previewColor}
                        fillOpacity="0.22"
                        stroke={previewColor}
                        strokeWidth="2"
                      />
                    )}
                    <text x={130 + ox} y={111} textAnchor="middle" fill="#d4d4d8" fontSize="8">
                      {activeDraft.collisionType === 'tree'
                        ? 'Amber = Solid Trunk · Dashed = Non-solid Canopy'
                        : activeDraft.collisionType === 'flexible'
                          ? 'Green = Flexible Bend Zone'
                          : activeDraft.collisionType === 'none'
                            ? 'No Collision'
                            : 'Red = Solid Blocking Footprint'}
                    </text>
                  </svg>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingId === selectedProp.id}
                    onClick={() => void handleSave()}
                    className="btn-feedback flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingId === selectedProp.id ? 'Saving...' : 'Save Collision Config'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                Select an asset from the list to inspect and configure its collision boundary.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

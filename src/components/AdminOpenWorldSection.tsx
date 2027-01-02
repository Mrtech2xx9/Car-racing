import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  Globe,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { updateAdminOpenWorld, uploadMapBinary } from '../game/catalogClient';
import {
  DEFAULT_OPEN_WORLD_STATE,
  OpenWorldRoadCorridor,
  OpenWorldState,
  ServerMapItem,
} from '../game/types';

interface AdminOpenWorldSectionProps {
  token: string;
  maps: ServerMapItem[];
  openWorldState?: OpenWorldState;
  onRefresh: () => Promise<void>;
  onPreview: (model: { title: string; url: string; format: 'glb' | 'gltf' | 'obj' | 'stl' }) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminOpenWorldSection({
  token,
  maps,
  openWorldState,
  onRefresh,
  onPreview,
  onSuccess,
  onError,
}: AdminOpenWorldSectionProps) {
  const state = openWorldState ?? DEFAULT_OPEN_WORLD_STATE;
  const [busy, setBusy] = useState(false);
  const [newMapName, setNewMapName] = useState('');
  const [corridorLabel, setCorridorLabel] = useState('');
  const [corridorX1, setCorridorX1] = useState('-200');
  const [corridorZ1, setCorridorZ1] = useState('0');
  const [corridorX2, setCorridorX2] = useState('200');
  const [corridorZ2, setCorridorZ2] = useState('0');
  const [corridorWidth, setCorridorWidth] = useState('12');
  const fileRef = useRef<HTMLInputElement>(null);

  const handleActivate = async (mapId: string, label: string) => {
    setBusy(true);
    try {
      await updateAdminOpenWorld(token, { activeMapId: mapId, publish: true });
      await onRefresh();
      onSuccess(`Active Open World switched to "${label}". Previous environment safely archived.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to switch Open World map.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadNewMap = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext !== 'glb' && ext !== 'gltf' && ext !== 'obj' && ext !== 'stl') {
      onError('Please upload a .glb, .gltf, .obj, or .stl map file (use ZIP Import for archives).');
      return;
    }
    setBusy(true);
    try {
      const displayName = newMapName.trim() || file.name.replace(/\.[^.]+$/, '');
      const uploaded = await uploadMapBinary(token, file, {
        name: displayName,
        biome: 'metro',
        format: ext,
        modelScale: 1,
        sourceLabel: 'Open World Map Upload',
      });
      await updateAdminOpenWorld(token, { activeMapId: uploaded.id, publish: false });
      setNewMapName('');
      await onRefresh();
      onSuccess(`Imported "${displayName}" and set as active Open World map. Mark roads if detection is uncertain.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Open World map upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddManualCorridor = async () => {
    const x1 = Number(corridorX1);
    const z1 = Number(corridorZ1);
    const x2 = Number(corridorX2);
    const z2 = Number(corridorZ2);
    const hw = Math.max(4, Math.min(80, Number(corridorWidth) || 12));
    if (![x1, z1, x2, z2].every(Number.isFinite)) {
      onError('Enter valid numeric X/Z coordinates for the road corridor.');
      return;
    }
    const nextCorridor: OpenWorldRoadCorridor = {
      id: `man-road-${Date.now()}`,
      label: corridorLabel.trim() || `Manual Road ${state.manualRoadCorridors.length + 1}`,
      kind: 'road',
      points: [
        { x: x1, z: z1 },
        { x: x2, z: z2 },
      ],
      halfWidth: hw,
      clearance: 6,
      source: 'manual',
    };
    setBusy(true);
    try {
      await updateAdminOpenWorld(token, {
        manualRoadCorridors: [...state.manualRoadCorridors, nextCorridor],
      });
      setCorridorLabel('');
      await onRefresh();
      onSuccess(`Added protected road corridor "${nextCorridor.label}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save road corridor.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCorridor = async (id: string) => {
    setBusy(true);
    try {
      await updateAdminOpenWorld(token, {
        manualRoadCorridors: state.manualRoadCorridors.filter((c) => c.id !== id),
      });
      await onRefresh();
      onSuccess('Removed manual road corridor.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove road corridor.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <Globe className="h-4 w-4 text-sky-400" />
              Active Open World Environment
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              Safely archive, replace, preview, or restore Open World maps without deleting original assets or affecting Circuit, Career, or Drift modes.
            </p>
          </div>
          {state.activeMapId !== 'builtin' && (
            <button
              disabled={busy}
              onClick={() => void handleActivate('builtin', 'Built-in Dravyron Open World')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Built-in Open World
            </button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Current Map</div>
            <div className="mt-1 text-sm font-semibold text-white">{state.activeMapName}</div>
            <div className="mt-1 text-[11px] text-zinc-400">ID: {state.activeMapId}</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Road Detection</div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
              {state.roadDetectionConfidence === 'high' ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span className="text-emerald-300">High Confidence</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <span className="text-amber-300">Manual Marking Needed</span>
                </>
              )}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {state.manualRoadCorridors.length} custom road corridor(s)
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Archived Environments</div>
            <div className="mt-1 text-sm font-semibold text-white">{state.archivedMaps.length}</div>
            <div className="mt-1 text-[11px] text-zinc-400">Safe 1-click restore history</div>
          </div>
        </div>
      </div>

      {/* Upload & Replace */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
          Import New Open World Map (GLB / GLTF / OBJ / STL)
        </h4>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={newMapName}
            onChange={(e) => setNewMapName(e.target.value)}
            placeholder="Optional map name (e.g. Coastal Valley v2)"
            className="min-w-[220px] flex-1 rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <button
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload & Replace Active World
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".glb,.gltf,.obj,.stl"
            className="hidden"
            onChange={handleUploadNewMap}
          />
        </div>

        {/* Available catalog maps */}
        {maps.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="text-[11px] font-semibold text-zinc-400">Available Server Maps</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {maps.map((m) => {
                const isActive = state.activeMapId === m.id;
                return (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${
                      isActive
                        ? 'border-sky-500/50 bg-sky-500/10'
                        : 'border-white/10 bg-black/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{m.name}</div>
                      <div className="text-[10px] text-zinc-400">
                        {m.format.toUpperCase()} • {(m.fileSize / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => onPreview({ title: m.name, url: m.url, format: m.format })}
                        className="rounded border border-white/15 p-1.5 text-zinc-300 hover:bg-white/10"
                        title="Preview 3D"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        disabled={busy || isActive}
                        onClick={() => void handleActivate(m.id, m.name)}
                        className="rounded bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-600 disabled:opacity-40"
                      >
                        {isActive ? 'Active' : 'Use'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Manual Road Protection Marking (for imported maps where road detection is uncertain) */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
          Manual Road Protection Corridors
        </h4>
        <p className="mt-1 text-[11px] text-zinc-400">
          Define protected road segments (X1, Z1 → X2, Z2) when using an imported map with uncertain automatic road detection. Placed houses, trees, and props will never overlap these lanes.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-6">
          <input
            value={corridorLabel}
            onChange={(e) => setCorridorLabel(e.target.value)}
            placeholder="Road Label"
            className="rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white sm:col-span-2"
          />
          <input value={corridorX1} onChange={(e) => setCorridorX1(e.target.value)} placeholder="X1" className="rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
          <input value={corridorZ1} onChange={(e) => setCorridorZ1(e.target.value)} placeholder="Z1" className="rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
          <input value={corridorX2} onChange={(e) => setCorridorX2(e.target.value)} placeholder="X2" className="rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
          <input value={corridorZ2} onChange={(e) => setCorridorZ2(e.target.value)} placeholder="Z2" className="rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            Half-width (m)
            <input
              value={corridorWidth}
              onChange={(e) => setCorridorWidth(e.target.value)}
              className="w-16 rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
            />
          </label>
          <button
            disabled={busy}
            onClick={() => void handleAddManualCorridor()}
            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Protected Road
          </button>
        </div>

        {state.manualRoadCorridors.length > 0 && (
          <div className="mt-3 space-y-1.5">
            {state.manualRoadCorridors.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border border-white/10 bg-black/30 px-3 py-1.5 text-xs">
                <span className="text-zinc-200">
                  {c.label} •{' '}
                  <span className="text-zinc-400">
                    ({c.points[0]?.x},{c.points[0]?.z}) → ({c.points[c.points.length - 1]?.x},{c.points[c.points.length - 1]?.z}) • ±{c.halfWidth}m
                  </span>
                </span>
                <button
                  disabled={busy}
                  onClick={() => void handleDeleteCorridor(c.id)}
                  className="text-red-400 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Archived Open World History */}
      {state.archivedMaps.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
            <Archive className="h-3.5 w-3.5 text-amber-400" />
            Archived Environments (Safe Restore)
          </h4>
          <div className="mt-2 space-y-1.5">
            {state.archivedMaps.slice(0, 8).map((arch) => (
              <div key={arch.id} className="flex items-center justify-between rounded border border-white/10 bg-black/30 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{arch.name}</span>
                  <span className="ml-2 text-[10px] text-zinc-400">
                    {new Date(arch.archivedAt).toLocaleString()} by {arch.archivedBy}
                  </span>
                </div>
                <button
                  disabled={busy}
                  onClick={() => void handleActivate(arch.mapId, arch.name)}
                  className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

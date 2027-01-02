import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Check,
  Eye,
  FileUp,
  Loader2,
  Pencil,
  Play,
  Search,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import {
  BIOME_META,
  Difficulty,
  TRACK_CATEGORIES,
  TrackCategoryId,
  TrackDefinition,
  WEATHER_PRESETS,
} from '../game/types';

interface PlayerCircuitsPanelProps {
  customMaps: TrackDefinition[];
  playerCustomTracks: TrackDefinition[];
  builtinTracks: TrackDefinition[];
  selectedTrackId: string | null;
  bestLapTimes: Record<string, number>;
  onSelectTrack: (track: TrackDefinition) => void;
  onPlayTrack: (track: TrackDefinition) => void;
  onOpenImport: () => void;
  onRenameCustomTrack: (id: string, name: string) => void;
  onDeleteCustomTrack: (id: string) => void;
  launchingPlay?: boolean;
}

type FilterId = 'all' | 'player_custom' | 'featured_3d' | TrackCategoryId;

function formatLapTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function getCategoryLabel(track: TrackDefinition): string {
  if (track.category) {
    const found = TRACK_CATEGORIES.find((c) => c.id === track.category);
    if (found) return found.label;
  }
  if (track.modelUrl) return 'Featured 3D Map';
  if (track.source === 'imported') return 'Custom / Imported';
  return BIOME_META[track.biome].label;
}

function ElevationChart({ track }: { track: TrackDefinition }) {
  const path = useMemo(() => {
    const pts = track.points;
    if (pts.length < 2) return '';
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const span = Math.max(1, maxY - minY);
    const step = Math.max(1, Math.floor(pts.length / 72));
    const cmds: string[] = [];
    for (let i = 0; i < pts.length; i += step) {
      const x = (i / Math.max(1, pts.length - 1)) * 100;
      const y = 26 - ((pts[i].y - minY) / span) * 20;
      cmds.push(`${cmds.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return cmds.join(' ');
  }, [track]);

  return (
    <svg viewBox="0 0 100 30" className="h-12 w-full rounded-lg bg-zinc-950 p-1.5">
      <path d={path} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function PlayerCircuitsPanel({
  customMaps,
  playerCustomTracks,
  builtinTracks,
  selectedTrackId,
  bestLapTimes,
  onSelectTrack,
  onPlayTrack,
  onOpenImport,
  onRenameCustomTrack,
  onDeleteCustomTrack,
  launchingPlay = false,
}: PlayerCircuitsPanelProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [diffFilter, setDiffFilter] = useState<Difficulty | 'all'>('all');
  const [previewTrack, setPreviewTrack] = useState<TrackDefinition | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  useEffect(() => {
    if (!previewTrack) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewTrack(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewTrack]);

  const playerCustomIds = useMemo(
    () => new Set(playerCustomTracks.map((t) => t.id)),
    [playerCustomTracks]
  );

  const allTracks = useMemo(
    () => [...playerCustomTracks, ...customMaps, ...builtinTracks],
    [playerCustomTracks, customMaps, builtinTracks]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<TrackCategoryId, number>();
    for (const t of allTracks) {
      if (t.category) counts.set(t.category, (counts.get(t.category) || 0) + 1);
    }
    return counts;
  }, [allTracks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTracks.filter((t) => {
      if (filter === 'featured_3d' && !t.modelUrl) return false;
      if (filter === 'player_custom' && !playerCustomIds.has(t.id)) return false;
      if (
        filter !== 'all' &&
        filter !== 'featured_3d' &&
        filter !== 'player_custom' &&
        t.category !== filter
      ) {
        return false;
      }
      if (diffFilter !== 'all' && t.difficulty !== diffFilter) return false;
      if (!q) return true;
      const catLabel = getCategoryLabel(t).toLowerCase();
      return (
        t.name.toLowerCase().includes(q) ||
        t.country.toLowerCase().includes(q) ||
        t.biome.toLowerCase().includes(q) ||
        catLabel.includes(q)
      );
    });
  }, [allTracks, playerCustomIds, query, filter, diffFilter]);

  return (
    <div className="relative mx-auto flex h-full w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              Track Selection
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {builtinTracks.length} built-in circuits across {TRACK_CATEGORIES.length} categories
              {playerCustomTracks.length > 0
                ? ` · ${playerCustomTracks.length} custom / imported`
                : ''}
              {customMaps.length > 0 ? ` · ${customMaps.length} featured 3D` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search track, category, country..."
                className="w-full rounded-lg border border-white/12 bg-zinc-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <button
              onClick={onOpenImport}
              className="flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-500 px-3.5 py-2 text-xs font-bold tracking-wide text-zinc-950 hover:bg-amber-400"
            >
              <FileUp className="h-3.5 w-3.5" />
              APEX DRAWN TRACK IMPORT
            </button>
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-900/90 p-1">
            <button
              onClick={() => setFilter('all')}
              className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                filter === 'all'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              All ({allTracks.length})
            </button>
            <button
              onClick={() => setFilter('player_custom')}
              className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                filter === 'player_custom'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              Custom / Imported ({playerCustomTracks.length})
            </button>
            {customMaps.length > 0 && (
              <button
                onClick={() => setFilter('featured_3d')}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  filter === 'featured_3d'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                3D Maps ({customMaps.length})
              </button>
            )}
            {TRACK_CATEGORIES.map((cat) => {
              const count = categoryCounts.get(cat.id) || 0;
              return (
                <button
                  key={cat.id}
                  onClick={() => setFilter(cat.id)}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    filter === cat.id
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {cat.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-zinc-900/90 p-1">
            {(['all', 'Club', 'Pro', 'Master'] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDiffFilter(d)}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  diffFilter === d
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {d === 'all' ? 'All Levels' : d}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="track-scroll flex-1 overflow-y-auto px-5 py-4">
        {filtered.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-zinc-300">No tracks match your filter</p>
            <p className="mt-1 text-xs text-zinc-500">
              {filter === 'player_custom'
                ? 'Import a JSON/GeoJSON/GPX/SVG layout or draw a new circuit using APEX DRAWN TRACK IMPORT.'
                : 'Try clearing your search query or choosing another category.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((track) => {
              const isSelected = track.id === selectedTrackId;
              const b = BIOME_META[track.biome];
              const isModel = Boolean(track.modelUrl);
              const isPlayerCustom = playerCustomIds.has(track.id);
              const catMeta = track.category
                ? TRACK_CATEGORIES.find((c) => c.id === track.category)
                : undefined;
              const accent = catMeta?.accentHex || b.accentHex;
              const bestMs = bestLapTimes[track.id];
              const isEditing = editingId === track.id;

              return (
                <div
                  key={track.id}
                  className={`flex flex-col rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? 'border-amber-400 bg-zinc-900'
                      : 'border-white/10 bg-zinc-900/70 hover:border-white/25 hover:bg-zinc-900'
                  }`}
                >
                  {/* Thumbnail */}
                  <button
                    onClick={() => setPreviewTrack(track)}
                    className="relative mb-2.5 flex h-24 w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-950/95"
                  >
                    {isModel ? (
                      <div className="flex flex-col items-center gap-1 text-zinc-400">
                        <Box className="h-7 w-7 text-amber-400" />
                        <span className="font-mono-tech text-[10px]">
                          {(track.modelFormat || 'glb').toUpperCase()} 3D Map
                        </span>
                      </div>
                    ) : (
                      <svg
                        viewBox="0 0 100 64"
                        className="h-full w-full p-1.5"
                        aria-label={`${track.name} layout`}
                      >
                        <path
                          d={track.svgPath}
                          fill="none"
                          stroke={isSelected ? '#fbbf24' : '#e4e4e7'}
                          strokeWidth="3.2"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          opacity={isSelected ? 1 : 0.8}
                        />
                        <path
                          d={track.svgPath}
                          fill="none"
                          stroke={accent}
                          strokeWidth="1.1"
                          strokeLinejoin="round"
                          opacity={0.7}
                        />
                      </svg>
                    )}

                    <span
                      className={`absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        track.difficulty === 'Master'
                          ? 'bg-rose-500/25 text-rose-200'
                          : track.difficulty === 'Pro'
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-emerald-500/25 text-emerald-200'
                      }`}
                    >
                      {track.difficulty}
                    </span>

                    {isSelected && (
                      <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded bg-amber-500 text-zinc-950">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>

                  {/* Title / Rename */}
                  {isEditing ? (
                    <div className="flex items-center gap-1">
                      <input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        className="w-full rounded border border-amber-400/50 bg-zinc-950 px-2 py-1 text-xs text-white focus:outline-none"
                      />
                      <button
                        onClick={() => {
                          if (editingName.trim()) onRenameCustomTrack(track.id, editingName.trim());
                          setEditingId(null);
                        }}
                        className="rounded bg-amber-500 px-2 py-1 text-[11px] font-bold text-zinc-950"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <div className="line-clamp-1 text-sm font-semibold leading-snug text-white">
                      {track.name}
                    </div>
                  )}

                  <div className="mt-0.5 line-clamp-1 text-[11px] text-zinc-400">
                    {getCategoryLabel(track)} · {b.label}
                  </div>

                  {/* Stats */}
                  <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-300">
                    <span className="font-mono-tech">
                      {isModel ? '3D Model' : `${track.lengthKm.toFixed(2)} km · ${track.turns} turns`}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-tech text-amber-300">
                      <Timer className="h-3 w-3" />
                      {formatLapTime(bestMs)}
                    </span>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={launchingPlay}
                      onClick={() => onPlayTrack(track)}
                      className="btn-feedback flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:cursor-wait disabled:opacity-75"
                    >
                      {launchingPlay ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          LOADING...
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 fill-current" />
                          Play
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => setPreviewTrack(track)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-400/50 hover:text-amber-200"
                    >
                      <Eye className="h-3 w-3" />
                      Preview
                    </button>
                    {isPlayerCustom && (
                      <>
                        <button
                          onClick={() => {
                            setEditingId(track.id);
                            setEditingName(track.name);
                          }}
                          title="Rename custom track"
                          className="rounded-lg border border-white/12 bg-zinc-950 p-1.5 text-zinc-400 hover:border-amber-400/50 hover:text-amber-300"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => onDeleteCustomTrack(track.id)}
                          title="Delete custom track"
                          className="rounded-lg border border-white/12 bg-zinc-950 p-1.5 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewTrack && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/88 p-4">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-amber-500/40 bg-zinc-950 shadow-2xl">
            <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h3 className="font-display text-xl font-bold text-white">{previewTrack.name}</h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {getCategoryLabel(previewTrack)} · {previewTrack.country} ·{' '}
                  {BIOME_META[previewTrack.biome].label}
                </p>
              </div>
              <button
                onClick={() => setPreviewTrack(null)}
                className="rounded-lg border border-white/10 bg-zinc-900 p-1.5 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex h-48 items-center justify-center rounded-xl border border-white/10 bg-zinc-900/70 p-4">
                {previewTrack.modelUrl ? (
                  <div className="flex flex-col items-center gap-2 text-zinc-300">
                    <Box className="h-12 w-12 text-amber-400" />
                    <span className="font-mono-tech text-xs">
                      {(previewTrack.modelFormat || 'glb').toUpperCase()} 3D Environment
                    </span>
                  </div>
                ) : (
                  <svg viewBox="0 0 100 64" className="h-full w-full">
                    <path
                      d={previewTrack.svgPath}
                      fill="none"
                      stroke="#f4f4f5"
                      strokeWidth="3.6"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <path
                      d={previewTrack.svgPath}
                      fill="none"
                      stroke={BIOME_META[previewTrack.biome].accentHex}
                      strokeWidth="1.3"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </div>

              {!previewTrack.modelUrl && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-zinc-400">
                    Elevation Profile (Δ {previewTrack.elevationDelta} m)
                  </div>
                  <ElevationChart track={previewTrack} />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg bg-zinc-900 p-2.5 text-center">
                  <div className="font-mono-tech text-sm font-bold text-white">
                    {previewTrack.lengthKm.toFixed(2)} km
                  </div>
                  <div className="text-[10px] text-zinc-500">Length</div>
                </div>
                <div className="rounded-lg bg-zinc-900 p-2.5 text-center">
                  <div className="font-mono-tech text-sm font-bold text-white">
                    {previewTrack.turns}
                  </div>
                  <div className="text-[10px] text-zinc-500">Corners</div>
                </div>
                <div className="rounded-lg bg-zinc-900 p-2.5 text-center">
                  <div className="font-mono-tech text-sm font-bold text-white">
                    {previewTrack.roadWidth.toFixed(1)} m
                  </div>
                  <div className="text-[10px] text-zinc-500">Road Width</div>
                </div>
                <div className="rounded-lg bg-zinc-900 p-2.5 text-center">
                  <div className="font-mono-tech text-sm font-bold text-amber-300">
                    {formatLapTime(bestLapTimes[previewTrack.id])}
                  </div>
                  <div className="text-[10px] text-zinc-500">Best Lap</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-zinc-400">
                  Weather: {WEATHER_PRESETS[previewTrack.recommendedWeather]?.label || 'Clear'} ·
                  Grip {previewTrack.baseGrip.toFixed(2)}x
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const t = previewTrack;
                      setPreviewTrack(null);
                      onSelectTrack(t);
                    }}
                    className="rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-400/50"
                  >
                    Pre-Race Setup
                  </button>
                  <button
                    type="button"
                    disabled={launchingPlay}
                    onClick={() => {
                      const t = previewTrack;
                      setPreviewTrack(null);
                      onPlayTrack(t);
                    }}
                    className="btn-feedback flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:cursor-wait disabled:opacity-75"
                  >
                    {launchingPlay ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        LOADING...
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Play Track
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileJson,
  MapPin,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  createCustomTrackFromPoints,
  detectTrackFormat,
  inspectUnknownJsonTrack,
  JsonCandidateArray,
  parseExternalTrackData,
  parseMappedJsonTrack,
  SAMPLE_IMPORT_PRESETS,
} from '../game/trackImporter';
import {
  BIOME_META,
  BiomeId,
  TRACK_CATEGORIES,
  TrackCategoryId,
  TrackDefinition,
} from '../game/types';

interface ApexTrackImportPanelProps {
  savedTracks: TrackDefinition[];
  onSaveTrack: (track: TrackDefinition) => void;
  onRenameTrack: (id: string, name: string) => void;
  onDeleteTrack: (id: string) => void;
  onPlayTrack: (track: TrackDefinition) => void;
  onClose?: () => void;
}

type ImportTab = 'import' | 'draw' | 'saved';

const SAMPLE_APEX_DRAWN_JSON = JSON.stringify(
  {
    name: 'Apex Drawn Test Loop',
    version: '1.0',
    trackData: {
      nodes: [
        { posX: -220, posZ: -120, alt: 0 },
        { posX: -60, posZ: -165, alt: 6 },
        { posX: 120, posZ: -155, alt: 14 },
        { posX: 255, posZ: -80, alt: 22 },
        { posX: 245, posZ: 60, alt: 18 },
        { posX: 115, posZ: 145, alt: 8 },
        { posX: -20, posZ: 110, alt: 4 },
        { posX: -155, posZ: 155, alt: 2 },
        { posX: -265, posZ: 45, alt: 0 },
      ],
    },
  },
  null,
  2
);

const SHAPE_PRESETS: Array<{ label: string; pts: Array<{ x: number; z: number; y: number }> }> = [
  {
    label: 'GP Loop',
    pts: [
      { x: 160, z: 220, y: 0 },
      { x: 340, z: 220, y: 0 },
      { x: 420, z: 140, y: 8 },
      { x: 380, z: 65, y: 14 },
      { x: 260, z: 95, y: 10 },
      { x: 180, z: 55, y: 6 },
      { x: 90, z: 95, y: 2 },
      { x: 80, z: 180, y: 0 },
    ],
  },
  {
    label: 'Switchback',
    pts: [
      { x: 100, z: 230, y: 0 },
      { x: 260, z: 230, y: 4 },
      { x: 420, z: 195, y: 16 },
      { x: 360, z: 135, y: 26 },
      { x: 220, z: 150, y: 20 },
      { x: 170, z: 90, y: 30 },
      { x: 340, z: 55, y: 38 },
      { x: 120, z: 50, y: 18 },
      { x: 75, z: 140, y: 6 },
    ],
  },
  {
    label: 'Fast Oval',
    pts: [
      { x: 150, z: 215, y: 0 },
      { x: 350, z: 215, y: 0 },
      { x: 440, z: 140, y: 6 },
      { x: 350, z: 65, y: 0 },
      { x: 150, z: 65, y: 0 },
      { x: 60, z: 140, y: 6 },
    ],
  },
];

function ElevationSparkline({ track }: { track: TrackDefinition }) {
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
    const step = Math.max(1, Math.floor(pts.length / 64));
    const cmds: string[] = [];
    for (let i = 0; i < pts.length; i += step) {
      const x = (i / Math.max(1, pts.length - 1)) * 100;
      const y = 26 - ((pts[i].y - minY) / span) * 20;
      cmds.push(`${cmds.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return cmds.join(' ');
  }, [track]);

  return (
    <svg viewBox="0 0 100 30" className="h-10 w-full rounded bg-zinc-950/90 p-1">
      <path d={path} fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function ApexTrackImportPanel({
  savedTracks,
  onSaveTrack,
  onRenameTrack,
  onDeleteTrack,
  onPlayTrack,
  onClose,
}: ApexTrackImportPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<ImportTab>('import');

  // Shared metadata for imported/drawn track
  const [trackName, setTrackName] = useState('');
  const [biome, setBiome] = useState<BiomeId>('grandprix');
  const [category, setCategory] = useState<TrackCategoryId>('professional_gp');
  const [roadWidth, setRoadWidth] = useState(13.5);

  // Import state
  const [rawText, setRawText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [previewTrack, setPreviewTrack] = useState<TrackDefinition | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Unknown JSON field mapper state
  const [candidates, setCandidates] = useState<JsonCandidateArray[]>([]);
  const [selectedArrayPath, setSelectedArrayPath] = useState('');
  const [xKey, setXKey] = useState('');
  const [zKey, setZKey] = useState('');
  const [yKey, setYKey] = useState('');
  const [forceGeo, setForceGeo] = useState(false);

  // Custom creator state
  const [drawPoints, setDrawPoints] = useState<Array<{ x: number; z: number; y: number }>>(
    SHAPE_PRESETS[0].pts
  );
  const [drawError, setDrawError] = useState<string | null>(null);

  // Saved track rename state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const detection = useMemo(() => (rawText.trim() ? detectTrackFormat(rawText) : null), [rawText]);

  const activeCandidate = useMemo(
    () => candidates.find((c) => c.path === selectedArrayPath) || candidates[0] || null,
    [candidates, selectedArrayPath]
  );

  const drawPreview = useMemo(() => {
    if (drawPoints.length < 4) return null;
    try {
      return createCustomTrackFromPoints(drawPoints, {
        name: trackName || 'My Custom Track',
        biome,
        category,
        roadWidth,
        sourceLabel: 'Custom Creator',
      });
    } catch {
      return null;
    }
  }, [drawPoints, trackName, biome, category, roadWidth]);

  const runInspectOrParse = (text: string, overrideName?: string) => {
    setImportError(null);
    setSaveNotice(null);
    setCandidates([]);
    setPreviewTrack(null);

    const trimmed = text.trim();
    if (!trimmed) {
      setImportError('Upload a track file or paste track data first.');
      return;
    }

    const fmt = detectTrackFormat(trimmed);
    if (fmt.error) {
      setImportError(fmt.error);
      return;
    }

    if (fmt.format === 'json_unknown') {
      const inspection = inspectUnknownJsonTrack(trimmed);
      if (inspection.error) {
        setImportError(inspection.error);
        return;
      }
      if (inspection.suggestedName && !overrideName && !trackName.trim()) {
        setTrackName(inspection.suggestedName);
      }
      if (inspection.candidates.length === 0) {
        setImportError(
          'Valid JSON detected, but no coordinate arrays (3+ points) were found inside this file.'
        );
        return;
      }
      setCandidates(inspection.candidates);
      const first = inspection.candidates[0];
      setSelectedArrayPath(first.path);
      const keys = first.keys;
      setXKey(
        keys.find((k) => /^(x|posx|lon|lng|longitude|\[0\])$/i.test(k)) || keys[0] || ''
      );
      setZKey(
        keys.find((k) => /^(z|y|posz|lat|latitude|\[1\])$/i.test(k)) || keys[1] || ''
      );
      setYKey(
        keys.find((k) => /^(alt|ele|elev|elevation|height|\[2\])$/i.test(k)) || ''
      );
      return;
    }

    try {
      const track = parseExternalTrackData(trimmed, {
        name: overrideName || trackName || undefined,
        biome,
        roadWidth,
        sourceLabel: fmt.label,
      });
      setPreviewTrack({ ...track, category });
      if (!trackName.trim()) setTrackName(track.name);
    } catch (err) {
      if (fmt.validJson) {
        const inspection = inspectUnknownJsonTrack(trimmed);
        if (inspection.candidates.length > 0) {
          setCandidates(inspection.candidates);
          const first = inspection.candidates[0];
          setSelectedArrayPath(first.path);
          setXKey(first.keys[0] || '');
          setZKey(first.keys[1] || '');
          setYKey(first.keys[2] || '');
          return;
        }
      }
      setImportError(err instanceof Error ? err.message : 'Unable to parse track data.');
    }
  };

  const handleApplyMapping = () => {
    setImportError(null);
    setSaveNotice(null);
    if (!activeCandidate) return;
    try {
      const track = parseMappedJsonTrack(rawText, {
        arrayPath: activeCandidate.path,
        xKey,
        zKey,
        yKey: yKey || undefined,
        isGeoLatLon: forceGeo ? true : undefined,
        name: trackName || 'Apex Drawn Track',
        biome,
        category,
        roadWidth,
      });
      setPreviewTrack(track);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Field mapping failed.');
    }
  };

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setRawText(content);
      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (!trackName.trim() && baseName) setTrackName(baseName);
      runInspectOrParse(content, trackName.trim() || baseName);
    };
    reader.onerror = () => {
      setImportError('Failed to read the selected file.');
    };
    reader.readAsText(file);
  };

  const handleSaveCurrent = (track: TrackDefinition, launch = false) => {
    const finalTrack: TrackDefinition = {
      ...track,
      name: trackName.trim() || track.name,
      biome,
      category,
      roadWidth,
    };
    onSaveTrack(finalTrack);
    setSaveNotice(`Saved "${finalTrack.name}" to your track library.`);
    if (launch) onPlayTrack(finalTrack);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 500;
    const z = ((e.clientY - rect.top) / rect.height) * 280;
    const elev = Math.round(Math.max(0, (1 - z / 280) * 18));
    setDrawError(null);
    setDrawPoints((prev) => [...prev, { x: Math.round(x), z: Math.round(z), y: elev }]);
  };

  const handleSaveDrawn = (launch = false) => {
    setDrawError(null);
    try {
      const track = createCustomTrackFromPoints(drawPoints, {
        name: trackName.trim() || `Custom Track ${savedTracks.length + 1}`,
        biome,
        category,
        roadWidth,
        sourceLabel: 'Custom Creator',
      });
      onSaveTrack(track);
      setSaveNotice(`Saved "${track.name}" to your track library.`);
      if (launch) onPlayTrack(track);
    } catch (err) {
      setDrawError(err instanceof Error ? err.message : 'Unable to create custom track.');
    }
  };

  const activePreview = tab === 'draw' ? drawPreview : previewTrack;

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-amber-500/30 bg-zinc-950/95 shadow-2xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-wide text-amber-300 sm:text-2xl">
            APEX DRAWN TRACK IMPORT
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Import exported JSON, GeoJSON, GPX, KML, or SVG layouts locally, map custom JSON schemas, or draw your own circuit.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {([
            { id: 'import', label: 'Import File / JSON' },
            { id: 'draw', label: 'Create Track' },
            { id: 'saved', label: `Saved (${savedTracks.length})` },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                setSaveNotice(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === t.id
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="btn-feedback ml-1 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-amber-400/50"
            >
              Back
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="track-scroll flex-1 overflow-y-auto p-5">
        {saveNotice && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-200">
            <Check className="h-4 w-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        {tab === 'saved' ? (
          savedTracks.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-zinc-900/40 text-center">
              <FileJson className="mb-2 h-8 w-8 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-300">No saved custom or imported tracks yet</p>
              <p className="mt-1 text-xs text-zinc-500">
                Use Import File / JSON or Create Track to add your own playable circuits.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {savedTracks.map((t) => {
                const isEditing = editingId === t.id;
                const b = BIOME_META[t.biome];
                return (
                  <div
                    key={t.id}
                    className="flex flex-col rounded-xl border border-white/10 bg-zinc-900/80 p-3.5"
                  >
                    <div className="mb-2.5 flex h-24 items-center justify-center rounded-lg bg-zinc-950/90 p-2">
                      <svg viewBox="0 0 100 64" className="h-full w-full">
                        <path
                          d={t.svgPath}
                          fill="none"
                          stroke={b.accentHex}
                          strokeWidth="2.8"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="w-full rounded border border-amber-400/50 bg-zinc-950 px-2 py-1 text-xs text-white focus:outline-none"
                        />
                        <button
                          onClick={() => {
                            if (editingName.trim()) onRenameTrack(t.id, editingName.trim());
                            setEditingId(null);
                          }}
                          className="rounded bg-amber-500 px-2 py-1 text-xs font-bold text-zinc-950"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="line-clamp-1 text-sm font-semibold text-white">{t.name}</div>
                    )}
                    <div className="mt-1 font-mono-tech text-[11px] text-zinc-400">
                      {t.lengthKm.toFixed(2)} km · {t.turns} turns · {t.difficulty} · {b.label}
                    </div>
                    <div className="mt-3 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(t)}
                        className="btn-feedback flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Play
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(t.id);
                          setEditingName(t.name);
                        }}
                        title="Rename track"
                        className="rounded-lg border border-white/15 bg-zinc-950 p-1.5 text-zinc-300 hover:border-amber-400/50 hover:text-amber-300"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteTrack(t.id)}
                        title="Delete track"
                        className="rounded-lg border border-white/15 bg-zinc-950 p-1.5 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Input / Mapper / Canvas */}
            <div className="flex flex-col gap-4 lg:col-span-7">
              {/* Shared Metadata */}
              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-white/10 bg-zinc-900/60 p-3.5 sm:grid-cols-2">
                <label className="text-xs text-zinc-400">
                  Track Name
                  <input
                    value={trackName}
                    onChange={(e) => setTrackName(e.target.value)}
                    placeholder="e.g. Apex Harbor GP"
                    className="mt-1 w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-1.5 text-sm text-white placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                  />
                </label>
                <label className="text-xs text-zinc-400">
                  Category
                  <select
                    value={category}
                    onChange={(e) => {
                      const next = e.target.value as TrackCategoryId;
                      setCategory(next);
                      const meta = TRACK_CATEGORIES.find((c) => c.id === next);
                      if (meta) setBiome(meta.defaultBiome);
                    }}
                    className="mt-1 w-full rounded-lg border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    {TRACK_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-zinc-400">
                  Environment / Scenery
                  <select
                    value={biome}
                    onChange={(e) => setBiome(e.target.value as BiomeId)}
                    className="mt-1 w-full rounded-lg border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    {(Object.keys(BIOME_META) as BiomeId[]).map((b) => (
                      <option key={b} value={b}>
                        {BIOME_META[b].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-zinc-400">
                  Road Width ({roadWidth.toFixed(1)} m)
                  <input
                    type="range"
                    min={10}
                    max={20}
                    step={0.5}
                    value={roadWidth}
                    onChange={(e) => setRoadWidth(Number(e.target.value))}
                    className="mt-2.5 w-full accent-amber-500"
                  />
                </label>
              </div>

              {tab === 'import' ? (
                <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,.geojson,.gpx,.kml,.svg,.txt"
                        className="hidden"
                        onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                      />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload Track File
                      </button>
                      <button
                        onClick={() => runInspectOrParse(rawText)}
                        className="rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-amber-400/50"
                      >
                        Detect &amp; Parse
                      </button>
                    </div>
                    {detection && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          detection.error
                            ? 'bg-red-500/20 text-red-300'
                            : detection.format === 'json_unknown'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {detection.label}
                      </span>
                    )}
                  </div>

                  {/* Quick sample loaders */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-zinc-500">Samples:</span>
                    <button
                      onClick={() => {
                        setRawText(SAMPLE_APEX_DRAWN_JSON);
                        setTrackName('Apex Drawn Test Loop');
                        runInspectOrParse(SAMPLE_APEX_DRAWN_JSON, 'Apex Drawn Test Loop');
                      }}
                      className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
                    >
                      Custom JSON (Mapper Demo)
                    </button>
                    {SAMPLE_IMPORT_PRESETS.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => {
                          setRawText(s.payload);
                          setBiome(s.biome);
                          setTrackName(s.name.replace(/\s*\(.*\)$/, ''));
                          runInspectOrParse(s.payload, s.name.replace(/\s*\(.*\)$/, ''));
                        }}
                        className="rounded border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:border-white/25"
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>

                  <textarea
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    rows={8}
                    placeholder="Paste exported Apex Drawn JSON, GeoJSON, GPX, KML, SVG path, or Overpass OSM JSON here..."
                    className="font-mono-tech w-full rounded-lg border border-white/12 bg-zinc-950 p-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                  />

                  <p className="text-[11px] leading-relaxed text-zinc-500">
                    Note: This importer reads files exported from external track-drawing tools directly in your browser (no live Apex Drawn cloud API is assumed). Unrecognized JSON schemas automatically open the field mapper below.
                  </p>

                  {importError && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{importError}</span>
                    </div>
                  )}

                  {/* Unknown JSON Field Mapper */}
                  {candidates.length > 0 && activeCandidate && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3.5">
                      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                        Custom JSON Format Mapper
                      </div>
                      <p className="mb-3 text-[11px] text-zinc-400">
                        We found {candidates.length} coordinate array{candidates.length === 1 ? '' : 's'} in your JSON. Choose which fields map to road X, Z, and optional elevation Y.
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <label className="text-[11px] text-zinc-300 sm:col-span-2">
                          Points Array Path
                          <select
                            value={activeCandidate.path}
                            onChange={(e) => {
                              const next = candidates.find((c) => c.path === e.target.value);
                              setSelectedArrayPath(e.target.value);
                              if (next) {
                                setXKey(next.keys[0] || '');
                                setZKey(next.keys[1] || '');
                                setYKey(next.keys[2] || '');
                              }
                            }}
                            className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                          >
                            {candidates.map((c) => (
                              <option key={c.path} value={c.path}>
                                {c.path} ({c.count} pts · {c.kind})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[11px] text-zinc-300">
                          X / Longitude Key
                          <select
                            value={xKey}
                            onChange={(e) => setXKey(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                          >
                            {activeCandidate.keys.map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[11px] text-zinc-300">
                          Z / Latitude Key
                          <select
                            value={zKey}
                            onChange={(e) => setZKey(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                          >
                            {activeCandidate.keys.map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-[11px] text-zinc-300">
                          Elevation / Y Key (Optional)
                          <select
                            value={yKey}
                            onChange={(e) => setYKey(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                          >
                            <option value="">None (Flat 0m)</option>
                            {activeCandidate.keys.map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-2 self-end pb-1.5 text-[11px] text-zinc-300">
                          <input
                            type="checkbox"
                            checked={forceGeo}
                            onChange={(e) => setForceGeo(e.target.checked)}
                            className="accent-amber-500"
                          />
                          Force GPS lat/lon conversion
                        </label>
                      </div>
                      <div className="mt-2 truncate rounded bg-zinc-950/90 px-2.5 py-1.5 font-mono-tech text-[10px] text-zinc-400">
                        Sample: {activeCandidate.sample}
                      </div>
                      <button
                        onClick={handleApplyMapping}
                        className="mt-3 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                      >
                        Build 3D Track Preview
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-300">
                      <MapPin className="h-3.5 w-3.5 text-amber-400" />
                      Click canvas to add track points ({drawPoints.length} placed)
                    </div>
                    <div className="flex items-center gap-1.5">
                      {SHAPE_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          onClick={() => setDrawPoints(p.pts)}
                          className="rounded border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-400/50"
                        >
                          {p.label}
                        </button>
                      ))}
                      <button
                        onClick={() => setDrawPoints((prev) => prev.slice(0, -1))}
                        disabled={drawPoints.length === 0}
                        title="Undo point"
                        className="rounded border border-white/15 bg-zinc-950 p-1 text-zinc-300 disabled:opacity-40"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setDrawPoints([])}
                        title="Clear points"
                        className="rounded border border-white/15 bg-zinc-950 p-1 text-zinc-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <svg
                    viewBox="0 0 500 280"
                    onClick={handleCanvasClick}
                    className="h-64 w-full cursor-crosshair rounded-lg border border-white/12 bg-zinc-950"
                  >
                    <defs>
                      <pattern id="trackGrid" width="25" height="25" patternUnits="userSpaceOnUse">
                        <path
                          d="M 25 0 L 0 0 0 25"
                          fill="none"
                          stroke="rgba(255,255,255,0.05)"
                          strokeWidth="1"
                        />
                      </pattern>
                    </defs>
                    <rect width="500" height="280" fill="url(#trackGrid)" />
                    {drawPoints.length >= 2 && (
                      <polygon
                        points={drawPoints.map((p) => `${p.x},${p.z}`).join(' ')}
                        fill="rgba(245,158,11,0.06)"
                        stroke="#f59e0b"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                      />
                    )}
                    {drawPoints.map((p, idx) => (
                      <g key={idx}>
                        <circle
                          cx={p.x}
                          cy={p.z}
                          r={idx === 0 ? 6 : 4.5}
                          fill={idx === 0 ? '#22c55e' : '#fbbf24'}
                          stroke="#09090b"
                          strokeWidth="1.5"
                        />
                      </g>
                    ))}
                  </svg>
                  {drawError && (
                    <div className="text-xs text-red-300">{drawError}</div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Live Track Preview & Actions */}
            <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-zinc-900/75 p-4 lg:col-span-5">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold uppercase tracking-wider text-white">
                  Track Preview
                </span>
                {activePreview && (
                  <span className="font-mono-tech text-[11px] text-amber-300">
                    {activePreview.difficulty}
                  </span>
                )}
              </div>

              {activePreview ? (
                <>
                  <div className="flex h-52 items-center justify-center rounded-lg border border-white/10 bg-zinc-950 p-3">
                    <svg viewBox="0 0 100 64" className="h-full w-full">
                      <path
                        d={activePreview.svgPath}
                        fill="none"
                        stroke="#e4e4e7"
                        strokeWidth="3.6"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                      <path
                        d={activePreview.svgPath}
                        fill="none"
                        stroke={BIOME_META[biome].accentHex}
                        strokeWidth="1.4"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>

                  <div>
                    <div className="mb-1 text-[11px] text-zinc-400">Elevation Profile</div>
                    <ElevationSparkline track={activePreview} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-zinc-950/90 p-3 text-center">
                    <div>
                      <div className="font-mono-tech text-sm font-bold text-white">
                        {activePreview.lengthKm.toFixed(2)} km
                      </div>
                      <div className="text-[10px] text-zinc-500">Length</div>
                    </div>
                    <div>
                      <div className="font-mono-tech text-sm font-bold text-white">
                        {activePreview.turns}
                      </div>
                      <div className="text-[10px] text-zinc-500">Turns</div>
                    </div>
                    <div>
                      <div className="font-mono-tech text-sm font-bold text-white">
                        {activePreview.elevationDelta} m
                      </div>
                      <div className="text-[10px] text-zinc-500">Elevation</div>
                    </div>
                  </div>

                  <div className="mt-auto grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        tab === 'draw' ? handleSaveDrawn(false) : handleSaveCurrent(activePreview, false)
                      }
                      className="btn-feedback flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-zinc-950 px-3 py-2.5 text-xs font-bold text-amber-200 hover:bg-zinc-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save Track
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        tab === 'draw' ? handleSaveDrawn(true) : handleSaveCurrent(activePreview, true)
                      }
                      className="btn-feedback flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2.5 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Save &amp; Play
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-white/10 bg-zinc-950/60 p-6 text-center">
                  <FileJson className="mb-2 h-8 w-8 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-400">
                    {tab === 'import'
                      ? 'Upload or parse a file to inspect its layout, elevation, and stats.'
                      : 'Place at least 4 control points on the canvas to preview your circuit.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

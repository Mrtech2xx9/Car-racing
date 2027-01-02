import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  CheckCircle2,
  FolderUp,
  Loader2,
  RefreshCw,
  StopCircle,
  Upload,
} from 'lucide-react';
import { uploadCarBinary, uploadMapBinary, uploadPropBinary } from '../game/catalogClient';
import { EnvPropKind, ServerCarItem, ServerPropItem } from '../game/types';

type UniversalCategory = 'auto' | 'car' | 'map' | EnvPropKind;

interface ImportQueueItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  category: Exclude<UniversalCategory, 'auto'>;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  hash: string;
  dimensionsHint: string;
  status: 'queued' | 'uploading' | 'done' | 'duplicate' | 'error' | 'cancelled';
  message: string;
  buffer: ArrayBuffer;
}

interface AdminUniversalBulkImportProps {
  token: string;
  existingCars: ServerCarItem[];
  existingProps: ServerPropItem[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

function classifyByFilename(name: string): Exclude<UniversalCategory, 'auto'> {
  const n = name.toLowerCase();
  if (/car|vehicle|gt3|ferrari|bmw|audi|porsche|lamborghini|suv|sedan|coupe|truck|bus|taxi|van|bike/.test(n)) return 'car';
  if (/world|map|city_map|terrain|island|valley|track/.test(n)) return 'map';
  if (/house|villa|home|apartment|bungalow|cottage/.test(n)) return 'house';
  if (/shop|store|mall|market|restaurant|cafe|petrol|gas|station/.test(n)) return 'shop';
  if (/building|tower|skyscraper|office|hotel/.test(n)) return 'building';
  if (/palm|coconut|pine|oak|tree|forest|wood/.test(n)) return 'tree';
  if (/grass|flower|bush|plant|fern|hedge/.test(n)) return 'nature';
  if (/bridge|overpass|viaduct/.test(n)) return 'bridge';
  if (/tunnel|underpass/.test(n)) return 'tunnel';
  if (/mountain|hill|peak|cliff/.test(n)) return 'mountain';
  if (/rock|stone|boulder/.test(n)) return 'rock';
  if (/lamp|light|pole|street_light|streetlight/.test(n)) return 'streetlight';
  if (/barrier|fence|wall|guardrail/.test(n)) return 'barrier';
  if (/banner|billboard|flag/.test(n)) return 'banner';
  if (/sign|board|signal/.test(n)) return 'sign';
  return 'environment';
}

function detectFormat(name: string): 'glb' | 'gltf' | 'obj' | 'stl' | null {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'glb' || ext === 'gltf' || ext === 'obj' || ext === 'stl') return ext;
  return null;
}

async function computeSha256Short(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

function estimateDimensionsHint(kind: Exclude<UniversalCategory, 'auto'>, sizeBytes: number): string {
  const kb = Math.round(sizeBytes / 1024);
  switch (kind) {
    case 'car':
      return `~4.6×1.9×1.3m (${kb} KB)`;
    case 'house':
      return `~12×10×7m (${kb} KB)`;
    case 'shop':
      return `~15×12×8m (${kb} KB)`;
    case 'building':
      return `~18×18×28m (${kb} KB)`;
    case 'tree':
      return `~4.5×4.5×9m (${kb} KB)`;
    case 'mountain':
      return `~45×45×28m (${kb} KB)`;
    case 'map':
      return `Full Map (${kb} KB)`;
    default:
      return `Auto-fit bounds (${kb} KB)`;
  }
}

export function AdminUniversalBulkImport({
  token,
  existingCars,
  existingProps,
  onRefresh,
  onSuccess,
  onError,
}: AdminUniversalBulkImportProps) {
  const [defaultCat, setDefaultCat] = useState<UniversalCategory>('auto');
  const [items, setItems] = useState<ImportQueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const abortRef = useRef<AbortController | null>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const existingHashes = new Set<string>(
    existingCars.map((c) => (c.fileHash || '').slice(0, 16)).filter(Boolean)
  );
  const existingNames = new Set<string>([
    ...existingCars.map((c) => c.name.toLowerCase().trim()),
    ...existingProps.map((p) => p.name.toLowerCase().trim()),
  ]);

  const ingestFileList = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const queued: ImportQueueItem[] = [];
    const seenHashes = new Set<string>([...existingHashes, ...items.map((i) => i.hash)]);

    for (const file of arr) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext === 'zip') {
        try {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          const entries = Object.values(zip.files).filter(
            (e) => !e.dir && !e.name.includes('..') && !e.name.startsWith('/')
          );
          for (const entry of entries) {
            const fmt = detectFormat(entry.name);
            if (!fmt) continue;
            const buf = await entry.async('arraybuffer');
            const hash = await computeSha256Short(buf);
            const cat = defaultCat === 'auto' ? classifyByFilename(entry.name) : defaultCat;
            const isDup = seenHashes.has(hash);
            seenHashes.add(hash);
            queued.push({
              id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              fileName: entry.name.split('/').pop() || entry.name,
              sizeBytes: buf.byteLength,
              category: cat,
              format: fmt,
              hash,
              dimensionsHint: estimateDimensionsHint(cat, buf.byteLength),
              status: isDup ? 'duplicate' : 'queued',
              message: isDup ? 'Duplicate detected (SHA-256) — skipped safely' : 'Ready to import',
              buffer: buf,
            });
          }
        } catch {
          onError(`Could not open ZIP archive "${file.name}".`);
        }
        continue;
      }

      const fmt = detectFormat(file.name);
      if (!fmt) continue;
      const buf = await file.arrayBuffer();
      const hash = await computeSha256Short(buf);
      const cat = defaultCat === 'auto' ? classifyByFilename(file.name) : defaultCat;
      const cleanName = file.name.replace(/\.[^.]+$/, '').toLowerCase().trim();
      const isDup = seenHashes.has(hash) || existingNames.has(cleanName);
      seenHashes.add(hash);
      queued.push({
        id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        sizeBytes: buf.byteLength,
        category: cat,
        format: fmt,
        hash,
        dimensionsHint: estimateDimensionsHint(cat, buf.byteLength),
        status: isDup ? 'duplicate' : 'queued',
        message: isDup ? 'Duplicate detected — will not silently overwrite' : 'Ready to import',
        buffer: buf,
      });
    }

    if (queued.length === 0) {
      onError('No supported 3D assets (.glb, .gltf, .obj, .stl, or .zip) found.');
      return;
    }
    setItems((prev) => [...prev, ...queued]);
  };

  const runQueue = async (onlyErrors = false) => {
    const targets = items.filter((i) =>
      onlyErrors ? i.status === 'error' || i.status === 'cancelled' : i.status === 'queued'
    );
    if (targets.length === 0) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setProgress({ done: 0, total: targets.length });
    let okCount = 0;

    for (let idx = 0; idx < targets.length; idx++) {
      const item = targets[idx];
      if (ctrl.signal.aborted) {
        setItems((prev) =>
          prev.map((x) =>
            x.id === item.id ? { ...x, status: 'cancelled', message: 'Cancelled by Admin' } : x
          )
        );
        continue;
      }

      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, status: 'uploading', message: 'Uploading...' } : x))
      );

      const displayName = item.fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();

      const blob = new Blob([item.buffer], { type: 'application/octet-stream' });
      try {
        if (item.category === 'car') {
          await uploadCarBinary(token, blob, {
            name: displayName,
            category: 'Sports',
            format: item.format,
            defaultColor: '#f4f4f5',
            yawOffsetDeg: 0,
            scale: 1,
            topSpeed: 7,
            acceleration: 7,
            handling: 7,
            published: true,
            sourceLabel: 'Universal Bulk Import',
          });
        } else if (item.category === 'map') {
          await uploadMapBinary(token, blob, {
            name: displayName,
            biome: 'metro',
            format: item.format,
            modelScale: 1,
            sourceLabel: 'Universal Bulk Import',
          });
        } else {
          await uploadPropBinary(token, blob, {
            name: displayName,
            kind: item.category,
            format: item.format,
            scale: 1,
            yawOffsetDeg: 0,
            collision: item.category !== 'nature' && item.category !== 'spectator',
            sourceLabel: 'Universal Bulk Import',
          });
        }
        okCount++;
        setItems((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, status: 'done', message: 'Imported safely' } : x))
        );
      } catch (err) {
        setItems((prev) =>
          prev.map((x) =>
            x.id === item.id
              ? {
                  ...x,
                  status: 'error',
                  message: err instanceof Error ? err.message : 'Upload failed',
                }
              : x
          )
        );
      }
      setProgress({ done: idx + 1, total: targets.length });
    }

    abortRef.current = null;
    setRunning(false);
    await onRefresh();
    if (okCount > 0) {
      onSuccess(`Imported ${okCount} asset(s) without overwriting existing cars or manual prices.`);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void ingestFileList(e.dataTransfer.files);
  };

  const onFilesPicked = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) void ingestFileList(e.target.files);
    e.target.value = '';
  };

  const queuedCount = items.filter((i) => i.status === 'queued').length;
  const errCount = items.filter((i) => i.status === 'error' || i.status === 'cancelled').length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">Universal Bulk Asset Manager</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Single, multi-file, ZIP, drag-and-drop, and folder import for cars, houses, villas, shops, buildings, trees, forests, bridges, tunnels, banners, signs, and maps. Detects duplicates and never silently overwrites existing assets or manual prices.
            </p>
          </div>
          <label className="text-[11px] text-zinc-400">
            Category Mode
            <select
              value={defaultCat}
              onChange={(e) => setDefaultCat(e.target.value as UniversalCategory)}
              className="ml-2 rounded border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="auto">Auto-detect from filename</option>
              <option value="car">Vehicle / Car</option>
              <option value="map">Open World / Track Map</option>
              <option value="house">House / Villa / Apartment</option>
              <option value="shop">Shop / Mall / Petrol Station</option>
              <option value="building">Building / Tower</option>
              <option value="tree">Tree / Palm / Coconut</option>
              <option value="nature">Grass / Flower / Bush</option>
              <option value="rock">Rock / Boulder</option>
              <option value="mountain">Mountain</option>
              <option value="bridge">Bridge</option>
              <option value="tunnel">Tunnel</option>
              <option value="streetlight">Streetlight</option>
              <option value="barrier">Barrier / Wall</option>
              <option value="banner">Banner / Billboard</option>
              <option value="sign">Road Sign</option>
              <option value="environment">Other Environment Prop</option>
            </select>
          </label>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition ${
            dragging
              ? 'border-sky-400 bg-sky-500/10'
              : 'border-white/15 bg-black/30 hover:border-white/30'
          }`}
        >
          <Upload className="h-7 w-7 text-zinc-400" />
          <div className="mt-2 text-xs font-semibold text-white">
            Drop .glb, .gltf, .obj, .stl, or .zip files here
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button
              onClick={() => filesInputRef.current?.click()}
              className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Select Files / ZIP
            </button>
            <button
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
            >
              <FolderUp className="h-3.5 w-3.5" />
              Import Folder
            </button>
          </div>
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".glb,.gltf,.obj,.stl,.zip"
            className="hidden"
            onChange={onFilesPicked}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={onFilesPicked}
          />
        </div>

        {/* Actions & Progress */}
        {items.length > 0 && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-zinc-300">
                {items.length} file(s) • {queuedCount} ready • {errCount} failed/cancelled
              </div>
              <div className="flex flex-wrap gap-2">
                {running ? (
                  <button
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                  >
                    <StopCircle className="h-3.5 w-3.5" />
                    Cancel Import
                  </button>
                ) : (
                  <>
                    <button
                      disabled={queuedCount === 0}
                      onClick={() => void runQueue(false)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      Start Import ({queuedCount})
                    </button>
                    {errCount > 0 && (
                      <button
                        onClick={() => void runQueue(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry Failed ({errCount})
                      </button>
                    )}
                    <button
                      onClick={() => setItems([])}
                      className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                    >
                      Clear Queue
                    </button>
                  </>
                )}
              </div>
            </div>

            {running && progress.total > 0 && (
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                />
              </div>
            )}

            <div className="max-h-72 overflow-y-auto rounded-lg border border-white/10">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-zinc-950 text-zinc-400">
                  <tr>
                    <th className="px-2.5 py-2">File</th>
                    <th className="px-2.5 py-2">Category</th>
                    <th className="px-2.5 py-2">Est. Bounds</th>
                    <th className="px-2.5 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 bg-black/30">
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-2.5 py-2 font-medium text-white">{item.fileName}</td>
                      <td className="px-2.5 py-2">
                        <select
                          disabled={running || item.status === 'done'}
                          value={item.category}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      category: e.target.value as Exclude<UniversalCategory, 'auto'>,
                                    }
                                  : x
                              )
                            )
                          }
                          className="rounded border border-white/10 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-200"
                        >
                          <option value="car">car</option>
                          <option value="map">map</option>
                          <option value="house">house</option>
                          <option value="shop">shop</option>
                          <option value="building">building</option>
                          <option value="tree">tree</option>
                          <option value="nature">nature</option>
                          <option value="rock">rock</option>
                          <option value="mountain">mountain</option>
                          <option value="bridge">bridge</option>
                          <option value="tunnel">tunnel</option>
                          <option value="streetlight">streetlight</option>
                          <option value="barrier">barrier</option>
                          <option value="banner">banner</option>
                          <option value="sign">sign</option>
                          <option value="environment">environment</option>
                        </select>
                      </td>
                      <td className="px-2.5 py-2 text-zinc-400">{item.dimensionsHint}</td>
                      <td className="px-2.5 py-2">
                        {item.status === 'done' && (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" /> {item.message}
                          </span>
                        )}
                        {item.status === 'uploading' && (
                          <span className="inline-flex items-center gap-1 text-sky-400">
                            <Loader2 className="h-3 w-3 animate-spin" /> {item.message}
                          </span>
                        )}
                        {item.status === 'duplicate' && (
                          <span className="text-amber-400">{item.message}</span>
                        )}
                        {(item.status === 'error' || item.status === 'cancelled') && (
                          <span className="inline-flex items-center gap-1 text-red-400">
                            <AlertCircle className="h-3 w-3" /> {item.message}
                          </span>
                        )}
                        {item.status === 'queued' && (
                          <span className="text-zinc-400">{item.message}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

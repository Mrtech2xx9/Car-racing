import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  FileSearch,
  Gauge,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  getGlbInspectionHistory,
  GlbInspectionReport,
  inspectGlbBuffer,
  optimizeGlbBuffer,
} from '../game/glbPipelineManager';
import {
  getWebVitalsReport,
  GRAPHICS_TIER_SPECS,
  isStatsOverlayEnabled,
  probeGraphicsCapabilities,
  setStatsOverlayEnabled,
} from '../game/graphicsManager';
import {
  computeToolRegistrySummary,
  HUNDRED_TOOLS_REGISTRY,
  STATUS_LABELS,
  TOOL_CATEGORIES,
  ToolCategoryId,
  ToolIntegrationStatus,
} from '../game/toolRegistry';

const STATUS_STYLE: Record<ToolIntegrationStatus, string> = {
  tested: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  integrated: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  installed: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  compatible: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  evaluated: 'border-zinc-500/40 bg-zinc-500/15 text-zinc-300',
  rejected: 'border-red-500/35 bg-red-500/10 text-red-300',
  not_evaluated: 'border-white/10 bg-white/5 text-zinc-400',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminTechStackSection() {
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | ToolCategoryId>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ToolIntegrationStatus>('ALL');
  const [statsOn, setStatsOn] = useState(() => isStatsOverlayEnabled());
  const [caps, setCaps] = useState(() => probeGraphicsCapabilities());
  const [vitals, setVitals] = useState(() => getWebVitalsReport());

  const [inspecting, setInspecting] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [activeReport, setActiveReport] = useState<GlbInspectionReport | null>(null);
  const [optimizedBlobUrl, setOptimizedBlobUrl] = useState<string | null>(null);
  const [history, setHistory] = useState<GlbInspectionReport[]>([]);
  const [glbError, setGlbError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const lastFileRef = useRef<File | null>(null);

  const summary = useMemo(() => computeToolRegistrySummary(), []);

  useEffect(() => {
    void getGlbInspectionHistory().then(setHistory);
    const id = window.setInterval(() => setVitals(getWebVitalsReport()), 2500);
    return () => {
      window.clearInterval(id);
      if (optimizedBlobUrl) URL.revokeObjectURL(optimizedBlobUrl);
    };
  }, [optimizedBlobUrl]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HUNDRED_TOOLS_REGISTRY.filter((t) => {
      if (catFilter !== 'ALL' && t.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(t.id).includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.pkg || '').toLowerCase().includes(q) ||
        t.purpose.toLowerCase().includes(q) ||
        t.reason.toLowerCase().includes(q)
      );
    });
  }, [query, catFilter, statusFilter]);

  const handleToggleStats = () => {
    const next = !statsOn;
    setStatsOverlayEnabled(next);
    setStatsOn(next);
  };

  const handleInspectFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    lastFileRef.current = file;
    setGlbError(null);
    setInspecting(true);
    if (optimizedBlobUrl) {
      URL.revokeObjectURL(optimizedBlobUrl);
      setOptimizedBlobUrl(null);
    }
    try {
      const buf = await file.arrayBuffer();
      const report = await inspectGlbBuffer(file.name, buf);
      setActiveReport(report);
      setHistory(await getGlbInspectionHistory());
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Unable to inspect GLB file.');
    } finally {
      setInspecting(false);
    }
  };

  const handleOptimizeCurrent = async () => {
    const file = lastFileRef.current;
    if (!file) return;
    setGlbError(null);
    setOptimizing(true);
    try {
      const buf = await file.arrayBuffer();
      const { bytes, report } = await optimizeGlbBuffer(file.name, buf);
      setActiveReport(report);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'model/gltf-binary' });
      if (optimizedBlobUrl) URL.revokeObjectURL(optimizedBlobUrl);
      setOptimizedBlobUrl(URL.createObjectURL(blob));
      setHistory(await getGlbInspectionHistory());
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Optimization failed for this GLB.');
    } finally {
      setOptimizing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Stats.js Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-bold tracking-wider text-white uppercase">
            <Cpu className="h-4 w-4 text-sky-400" />
            100 Tools — Graphics, Engine & Optimization Audit
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            API-free, local-first evaluation. Statuses strictly reflect real installation, integration, and test results.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setCaps(probeGraphicsCapabilities(true));
              setVitals(getWebVitalsReport());
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Probe
          </button>
          <button
            onClick={handleToggleStats}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              statsOn
                ? 'border-emerald-500/50 bg-emerald-600/25 text-emerald-200'
                : 'border-white/15 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            {statsOn ? 'Hide Stats.js FPS' : 'Show Stats.js FPS'}
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-white/10 bg-zinc-900/70 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">Total Audited</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-white">{summary.total}</div>
        </div>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">Tested Live</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-emerald-200">{summary.counts.tested}</div>
        </div>
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-sky-300 uppercase">Integrated</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-sky-200">{summary.counts.integrated}</div>
        </div>
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-amber-300 uppercase">Compatible</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-amber-200">{summary.counts.compatible}</div>
        </div>
        <div className="rounded-lg border border-zinc-500/30 bg-zinc-800/50 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-zinc-300 uppercase">Evaluated</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-zinc-200">{summary.counts.evaluated}</div>
        </div>
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3">
          <div className="text-[10px] font-semibold tracking-wider text-red-300 uppercase">Rejected</div>
          <div className="mt-1 font-mono-tech text-xl font-bold text-red-200">{summary.counts.rejected}</div>
        </div>
      </div>

      {/* Live WebGL / WebGPU Report + Web Vitals */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-white">
            <Layers className="h-4 w-4 text-sky-400" />
            Live GPU & Browser Capability Report (#46–#50, #97)
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              Primary Engine: <span className="font-semibold text-white">Three.js r188</span>
            </div>
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              WebGL2: <span className={caps.webgl2 ? 'font-semibold text-emerald-300' : 'text-red-300'}>{caps.webgl2 ? 'Supported' : 'No'}</span>
            </div>
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              WebGPU: <span className={caps.webgpu ? 'font-semibold text-emerald-300' : 'text-zinc-300'}>{caps.webgpu ? 'Available' : 'Unavailable'}</span>
            </div>
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              Workers / Offscreen: <span className="font-semibold text-white">{caps.webWorkers ? 'Yes' : 'No'} / {caps.offscreenCanvas ? 'Yes' : 'No'}</span>
            </div>
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              Max Tex / Aniso: <span className="font-mono-tech text-white">{caps.maxTextureSize} / {caps.maxAnisotropy}x</span>
            </div>
            <div className="rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400">
              Software GL: <span className={caps.isSoftwareGl ? 'text-amber-300' : 'text-emerald-300'}>{caps.isSoftwareGl ? 'Yes (Fallback)' : 'Hardware GPU'}</span>
            </div>
            <div className="col-span-2 truncate rounded bg-zinc-950/70 px-2.5 py-1.5 text-zinc-400" title={caps.rendererString}>
              Renderer: <span className="text-zinc-200">{caps.rendererString}</span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-white">
            <Activity className="h-4 w-4 text-emerald-400" />
            Local Core Web Vitals (#100) & Quality Tiers
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
            {([
              ['CLS', vitals.cls, ''],
              ['LCP', vitals.lcp, 'ms'],
              ['FCP', vitals.fcp, 'ms'],
              ['INP', vitals.inp, 'ms'],
              ['TTFB', vitals.ttfb, 'ms'],
            ] as const).map(([label, val, unit]) => (
              <div key={label} className="rounded bg-zinc-950/70 px-1.5 py-2">
                <div className="text-[9px] text-zinc-500">{label}</div>
                <div className="font-mono-tech text-xs font-bold text-white">
                  {val !== null ? `${val}${unit}` : '—'}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-[10px]">
            {(['low', 'medium', 'high', 'ultra'] as const).map((tier) => {
              const s = GRAPHICS_TIER_SPECS[tier];
              return (
                <div key={tier} className="rounded border border-white/8 bg-zinc-950/60 p-2">
                  <div className="font-display font-bold text-white">{s.label}</div>
                  <div className="text-zinc-400">Shad: {s.shadowMapSize}</div>
                  <div className="text-zinc-400">DPR: {s.maxPixelRatio}x</div>
                  <div className="text-zinc-400">Bloom: {s.bloomEnabled ? 'On' : 'Off'}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Real In-Browser GLB Inspector & Optimizer (#28, #29, #30, #67, #98) */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <FileSearch className="h-4 w-4 text-amber-400" />
              Local GLB Validator & Optimizer (@gltf-transform + gltf-validator)
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Runs 100% locally in your browser. Inspects geometry/materials/textures, validates Khronos glTF structure, and deduplicates/prunes/welds meshes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".glb,.gltf"
              onChange={handleInspectFile}
              className="hidden"
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={inspecting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-60"
            >
              <FileSearch className="h-3.5 w-3.5" />
              {inspecting ? 'Inspecting...' : 'Inspect Local GLB'}
            </button>
            {activeReport && lastFileRef.current && (
              <button
                onClick={handleOptimizeCurrent}
                disabled={optimizing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {optimizing ? 'Optimizing...' : 'Optimize GLB'}
              </button>
            )}
            {optimizedBlobUrl && activeReport && (
              <a
                href={optimizedBlobUrl}
                download={`optimized-${activeReport.fileName}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                Download Optimized
              </a>
            )}
          </div>
        </div>

        {glbError && (
          <div className="mt-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {glbError}
          </div>
        )}

        {activeReport && (
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-zinc-950/70 p-3 text-[11px] sm:grid-cols-4">
            <div><span className="text-zinc-500">File:</span> <span className="text-white">{activeReport.fileName}</span></div>
            <div><span className="text-zinc-500">Size:</span> <span className="font-mono-tech text-white">{formatBytes(activeReport.originalBytes)}{activeReport.optimizedBytes ? ` → ${formatBytes(activeReport.optimizedBytes)}` : ''}</span></div>
            <div><span className="text-zinc-500">Meshes / Nodes:</span> <span className="font-mono-tech text-white">{activeReport.meshCount} / {activeReport.nodeCount}</span></div>
            <div><span className="text-zinc-500">Mats / Tex:</span> <span className="font-mono-tech text-white">{activeReport.materialCount} / {activeReport.textureCount}</span></div>
            <div><span className="text-zinc-500">Verts / Tris:</span> <span className="font-mono-tech text-white">{activeReport.vertexCount.toLocaleString()} / {activeReport.triangleCount.toLocaleString()}</span></div>
            <div className="flex items-center gap-1">
              {activeReport.validation.valid ? (
                <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /><span className="text-emerald-300">Valid glTF</span></>
              ) : (
                <><XCircle className="h-3.5 w-3.5 text-red-400" /><span className="text-red-300">{activeReport.validation.numErrors} Errors</span></>
              )}
            </div>
            <div><span className="text-zinc-500">Warnings:</span> <span className="font-mono-tech text-amber-300">{activeReport.validation.numWarnings}</span></div>
            <div className="truncate"><span className="text-zinc-500">Ext:</span> <span className="text-zinc-300">{activeReport.extensionsUsed.join(', ') || 'none'}</span></div>
          </div>
        )}

        {history.length > 0 && !activeReport && (
          <div className="mt-2 text-[11px] text-zinc-400">
            Recent inspections cached in IndexedDB: {history.slice(0, 4).map((h) => h.fileName).join(' · ')}
          </div>
        )}
      </div>

      {/* Filterable 100-Tool Matrix */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 100 tools by name, package, ID, or reason..."
              className="w-full rounded-lg border border-white/12 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder-zinc-500"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'ALL' | ToolCategoryId)}
            className="rounded-lg border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="ALL">All Categories (A–H)</option>
            {(Object.keys(TOOL_CATEGORIES) as ToolCategoryId[]).map((cid) => (
              <option key={cid} value={cid}>{cid}. {TOOL_CATEGORIES[cid]}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ToolIntegrationStatus)}
            className="rounded-lg border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="ALL">All Statuses</option>
            {(Object.keys(STATUS_LABELS) as ToolIntegrationStatus[]).map((st) => (
              <option key={st} value={st}>{STATUS_LABELS[st]}</option>
            ))}
          </select>
        </div>

        <div className="track-scroll max-h-[420px] overflow-auto rounded-lg border border-white/8">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 bg-zinc-950 text-[10px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-2.5 py-2">#</th>
                <th className="px-2.5 py-2">Tool / Package</th>
                <th className="px-2.5 py-2">Type</th>
                <th className="px-2.5 py-2">Status</th>
                <th className="px-2.5 py-2">Module / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredTools.map((tool) => (
                <tr key={tool.id} className="hover:bg-white/[0.03]">
                  <td className="px-2.5 py-2 font-mono-tech text-zinc-500">{tool.id}</td>
                  <td className="px-2.5 py-2">
                    <div className="font-semibold text-white">{tool.name}</div>
                    <div className="text-[10px] text-zinc-500">{tool.pkg || tool.categoryLabel}</div>
                  </td>
                  <td className="px-2.5 py-2 uppercase text-zinc-400">{tool.kind.replace('_', ' ')}</td>
                  <td className="px-2.5 py-2">
                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[tool.status]}`}>
                      {STATUS_LABELS[tool.status]}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 text-zinc-300">
                    {tool.modulePath && (
                      <div className="font-mono-tech text-[10px] text-sky-300">{tool.modulePath}</div>
                    )}
                    <div className="text-zinc-400">{tool.reason}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

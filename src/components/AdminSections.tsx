import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  History,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShoppingBag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  ZipInspectEntry,
  autoAssignGlbCarPrices,
  bulkUpdateCarPrices,
  createAdminBackup,
  createAdminBanner,
  createAdminNews,
  createAdminShopItem,
  createAdminUser,
  deleteAdminBanner,
  deleteAdminNews,
  deleteAdminShopItem,
  deleteAdminUser,
  downloadAdminBackup,
  fetchAdminAudit,
  fetchAdminBackups,
  fetchAdminPlayers,
  fetchAdminRooms,
  fetchAdminSupport,
  fetchAdminUsers,
  importAdminZip,
  inspectAdminZip,
  moderateAdminPlayer,
  resetCareerLevelOverride,
  restoreAdminBackup,
  restoreEconomyHistory,
  restorePreviousCarPrices,
  saveCareerLevelOverride,
  updateAdminBanner,
  updateAdminCar,
  updateAdminShopItem,
  updateAdminSupport,
  updateEconomyConfig,
  updateWeatherOverrides,
  uploadBannerImage,
  uploadShopImage,
} from '../game/catalogClient';
import { getPriceCategoryBand } from '../game/bulkProgression';
import { CAREER_CHAMPIONSHIP_100 } from '../game/tracks';
import {
  AdminAuditLog,
  AdminRole,
  AdminUserPublic,
  BackupRecord,
  BannerItem,
  BannerPlacement,
  CareerLevelOverride,
  EconomyConfig,
  NewsItem,
  PlayerDirectoryEntry,
  ServerCarItem,
  ServerMapItem,
  ServerPropItem,
  ShopCategory,
  ShopItem,
  SupportTicket,
  WEATHER_PRESETS,
  WeatherOverrideConfig,
  WeatherPresetId,
  ZipImportRecord,
} from '../game/types';

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const BANNER_PLACEMENTS: Array<[BannerPlacement, string]> = [
  ['main_menu', 'Main Menu'],
  ['career', 'Career Championship'],
  ['multiplayer', 'Multiplayer Events'],
  ['daily_rewards', 'Daily Rewards'],
  ['garage', 'Garage'],
  ['dealership', 'Dealership'],
  ['shop', 'Shop'],
  ['events', 'Special Events'],
  ['loading', 'Loading Screens'],
  ['news', 'News'],
];

const SHOP_CATEGORIES: Array<[ShopCategory, string]> = [
  ['car', 'Cars'],
  ['glb_vehicle', 'GLB Vehicles'],
  ['paint', 'Paint Jobs'],
  ['decal', 'Decals'],
  ['wheels', 'Wheels'],
  ['spoiler', 'Spoilers'],
  ['body_kit', 'Body Kits'],
  ['neon', 'Neon Lights'],
  ['upgrade', 'Performance Upgrades'],
  ['vehicle_pack', 'Special Vehicle Packages'],
  ['seasonal', 'Seasonal Cosmetics'],
  ['limited_cosmetic', 'Limited-Time Cosmetics'],
];

interface CommonProps {
  token: string;
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

/* ========================= ZIP IMPORT ========================= */
export function ZipImportSection({
  token,
  history,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { history: ZipImportRecord[] }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [entries, setEntries] = useState<ZipInspectEntry[]>([]);
  const [selected, setSelected] = useState<Record<string, { checked: boolean; category: string }>>({});
  const [progress, setProgress] = useState<string | null>(null);
  const [totalSize, setTotalSize] = useState(0);
  const [lastReport, setLastReport] = useState<ZipImportRecord | null>(null);

  const handlePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setFile(f);
    setLastReport(null);
    setProgress('Validating & inspecting ZIP contents...');
    try {
      const res = await inspectAdminZip(token, f);
      setEntries(res.entries);
      setTotalSize(res.totalUncompressed);
      const init: Record<string, { checked: boolean; category: string }> = {};
      for (const ent of res.entries) {
        init[ent.path] = {
          checked: ent.kind !== 'invalid' && ent.kind !== 'dependency' && !ent.duplicate,
          category: ent.suggestedCategory,
        };
      }
      setSelected(init);
      onSuccess(`Inspected ${res.entries.length} files (${fmtBytes(res.totalUncompressed)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'ZIP inspection failed.');
      setFile(null);
      setEntries([]);
    } finally {
      setProgress(null);
    }
  };

  const handleImport = async () => {
    if (!file) return;
    const picks = Object.entries(selected)
      .filter(([, v]) => v.checked && v.category !== 'skip')
      .map(([p, v]) => ({ path: p, category: v.category }));
    if (picks.length === 0) {
      onError('Select at least one valid asset to import.');
      return;
    }
    setProgress(`Importing ${picks.length} selected asset(s)...`);
    try {
      const report = await importAdminZip(token, file, file.name, picks);
      setLastReport(report);
      setFile(null);
      setEntries([]);
      await onRefresh();
      onSuccess(`ZIP imported: ${report.importedCount} added, ${report.skippedCount} skipped, ${report.rejectedCount} rejected.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'ZIP import failed.');
    } finally {
      setProgress(null);
    }
  };

  const handleCancel = () => {
    setFile(null);
    setEntries([]);
    setSelected({});
    setProgress(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div>
          <div className="font-display text-sm font-bold text-white">Bulk ZIP Asset Importer</div>
          <p className="text-xs text-zinc-400">
            Validates archive signatures, blocks path traversal & scripts/executables, detects duplicates & missing GLTF dependencies, and imports only selected assets as drafts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={inputRef} type="file" accept=".zip" onChange={handlePick} className="sr-only" />
          <button
            type="button"
            disabled={Boolean(progress)}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            <FileArchive className="h-4 w-4" />
            Select ZIP Package
          </button>
        </div>
      </div>

      {progress && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-200">
          {progress}
        </div>
      )}

      {entries.length > 0 && (
        <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-zinc-300">
              <strong className="text-white">{file?.name}</strong> · {entries.length} entries · {fmtBytes(totalSize)}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-lg border border-white/15 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(progress)}
                onClick={handleImport}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Import Selected Assets
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-lg border border-white/8">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-950 text-[10px] uppercase text-zinc-400">
                <tr>
                  <th className="px-3 py-2">Use</th>
                  <th className="px-3 py-2">File</th>
                  <th className="px-3 py-2">Size</th>
                  <th className="px-3 py-2">Validation</th>
                  <th className="px-3 py-2">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {entries.map((ent) => {
                  const sel = selected[ent.path] || { checked: false, category: 'skip' };
                  const blocked = ent.kind === 'invalid' || ent.kind === 'dependency';
                  return (
                    <tr key={ent.path} className={blocked ? 'bg-red-950/15 text-zinc-500' : 'text-zinc-200'}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={blocked}
                          checked={sel.checked}
                          onChange={(e) =>
                            setSelected((prev) => ({
                              ...prev,
                              [ent.path]: { ...sel, checked: e.target.checked },
                            }))
                          }
                        />
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2 font-mono-tech text-[11px]">{ent.path}</td>
                      <td className="px-3 py-2 font-mono-tech text-[11px]">{fmtBytes(ent.size)}</td>
                      <td className="px-3 py-2 text-[11px]">
                        {ent.kind === 'invalid' && <span className="text-red-400">{ent.reason}</span>}
                        {ent.kind === 'dependency' && <span className="text-zinc-400">Dependency</span>}
                        {ent.kind !== 'invalid' && ent.kind !== 'dependency' && (
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span className="text-emerald-400">Valid</span>
                            {ent.duplicate && <span className="text-amber-300">(Duplicate)</span>}
                            {ent.missingDeps.length > 0 && (
                              <span className="text-amber-400">Missing {ent.missingDeps.length} dep(s)</span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          disabled={blocked}
                          value={sel.category}
                          onChange={(e) =>
                            setSelected((prev) => ({
                              ...prev,
                              [ent.path]: { ...sel, category: e.target.value },
                            }))
                          }
                          className="rounded border border-white/12 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                        >
                          <option value="car">Car GLB</option>
                          <option value="tree">Tree GLB</option>
                          <option value="nature">Nature / Foliage</option>
                          <option value="building">Building</option>
                          <option value="environment">Environment Asset</option>
                          <option value="banner">Banner Image</option>
                          <option value="shop">Shop Thumbnail</option>
                          <option value="skip">Skip</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {lastReport && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 text-xs">
          <div className="font-display font-bold text-emerald-300">Import Report — {lastReport.fileName}</div>
          <div className="mt-1 text-zinc-300">
            Imported: {lastReport.importedCount} · Skipped: {lastReport.skippedCount} · Rejected: {lastReport.rejectedCount}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-4">
          <div className="mb-2 text-xs font-semibold text-white">Recent ZIP Import Records</div>
          <div className="space-y-1.5 text-[11px] text-zinc-300">
            {history.slice(0, 8).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-1 last:border-0">
                <span className="font-mono-tech">{r.fileName}</span>
                <span className="text-zinc-400">
                  +{r.importedCount} imported / {r.rejectedCount} rejected · {r.actor} · {new Date(r.importedAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ========================= BANNER MANAGER ========================= */
export function BannerManagerSection({
  token,
  banners,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { banners: BannerItem[] }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [placement, setPlacement] = useState<BannerPlacement>('main_menu');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageFileName, setImageFileName] = useState<string | undefined>(undefined);
  const [previewMode, setPreviewMode] = useState<'landscape' | 'mobile'>('landscape');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const res = await uploadBannerImage(token, f);
      setImageUrl(res.imageUrl);
      setImageFileName(res.fileName);
      onSuccess('Banner image uploaded.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      onError('Enter a banner title.');
      return;
    }
    try {
      await createAdminBanner(token, {
        title: title.trim(),
        description: description.trim(),
        placement,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        imageUrl: imageUrl || undefined,
        imageFileName,
        active: true,
        published: false,
      });
      setTitle('');
      setDescription('');
      setImageUrl('');
      setImageFileName(undefined);
      await onRefresh();
      onSuccess('Banner created as draft. Click Publish to show it live.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create banner.');
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
      <div className="space-y-3 lg:col-span-3">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Active & Draft Banners ({banners.length})</span>
          <div className="flex gap-1">
            <button
              onClick={() => setPreviewMode('landscape')}
              className={`rounded px-2 py-1 ${previewMode === 'landscape' ? 'bg-red-600 text-white' : 'bg-zinc-900 text-zinc-400'}`}
            >
              Landscape
            </button>
            <button
              onClick={() => setPreviewMode('mobile')}
              className={`rounded px-2 py-1 ${previewMode === 'mobile' ? 'bg-red-600 text-white' : 'bg-zinc-900 text-zinc-400'}`}
            >
              Mobile
            </button>
          </div>
        </div>
        {banners.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
            No banners configured yet.
          </div>
        ) : (
          banners.map((b) => {
            const expired = Boolean(b.endDate && b.endDate < today);
            return (
              <div key={b.id} className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{b.title}</div>
                    <div className="text-[11px] text-zinc-400">
                      {BANNER_PLACEMENTS.find(([k]) => k === b.placement)?.[1] || b.placement}
                      {b.startDate ? ` · From ${b.startDate}` : ''}
                      {b.endDate ? ` · Until ${b.endDate}` : ''}
                      {expired && <span className="ml-2 text-amber-400">EXPIRED (auto-hidden)</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={async () => {
                        await updateAdminBanner(token, b.id, { published: !b.published });
                        await onRefresh();
                      }}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                        b.published ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {b.published ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      {b.published ? 'Published' : 'Draft'}
                    </button>
                    <button
                      onClick={async () => {
                        if (confirmDeleteId !== b.id) {
                          setConfirmDeleteId(b.id);
                          return;
                        }
                        setConfirmDeleteId(null);
                        await deleteAdminBanner(token, b.id);
                        await onRefresh();
                        onSuccess('Banner deleted.');
                      }}
                      onBlur={() => setConfirmDeleteId((cur) => (cur === b.id ? null : cur))}
                      className={`rounded p-1.5 text-[10px] ${
                        confirmDeleteId === b.id
                          ? 'bg-red-600 px-2 font-semibold text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:text-red-400'
                      }`}
                    >
                      {confirmDeleteId === b.id ? 'Confirm?' : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                {b.imageUrl && (
                  <div className={`overflow-hidden rounded-lg border border-white/10 bg-zinc-950 ${previewMode === 'mobile' ? 'max-w-[260px]' : 'w-full'}`}>
                    <img src={b.imageUrl} alt={b.title} className="h-24 w-full object-cover" />
                  </div>
                )}
                {b.description && <p className="text-[11px] text-zinc-300">{b.description}</p>}
              </div>
            );
          })
        )}
      </div>

      <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
        <div className="text-sm font-semibold text-white">Create Banner</div>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Banner title" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description" rows={2} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
        <select value={placement} onChange={(e) => setPlacement(e.target.value as BannerPlacement)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
          {BANNER_PLACEMENTS.map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-white/12 bg-zinc-950 px-2 py-1.5 text-[11px] text-white" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-white/12 bg-zinc-950 px-2 py-1.5 text-[11px] text-white" />
        </div>
        <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleImage} className="sr-only" />
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-800 px-3 py-2 text-xs text-white hover:bg-zinc-700">
          <ImageIcon className="h-3.5 w-3.5" />
          {imageUrl ? 'Replace Banner Image' : 'Upload PNG/JPG/WEBP Image'}
        </button>
        {imageUrl && <img src={imageUrl} alt="Preview" className="h-20 w-full rounded-lg object-cover border border-white/10" />}
        <button type="button" onClick={handleCreate} className="w-full rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500">
          Save Banner Draft
        </button>
      </div>
    </div>
  );
}

/* ========================= SHOP MANAGER ========================= */
export function ShopManagerSection({
  token,
  items,
  cars,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { items: ShopItem[]; cars: ServerCarItem[] }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ShopCategory>('seasonal');
  const [coinPrice, setCoinPrice] = useState(2500);
  const [diamondPrice, setDiamondPrice] = useState(50);
  const [diamondEnabled, setDiamondEnabled] = useState(false);
  const [linkedCarId, setLinkedCarId] = useState('');
  const [stock, setStock] = useState('');
  const [thumbUrl, setThumbUrl] = useState('');
  const [thumbFile, setThumbFile] = useState<string | undefined>(undefined);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleThumb = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const res = await uploadShopImage(token, f);
      setThumbUrl(res.thumbnailUrl);
      setThumbFile(res.fileName);
      onSuccess('Thumbnail uploaded.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      onError('Enter item name.');
      return;
    }
    try {
      await createAdminShopItem(token, {
        name: name.trim(),
        description: description.trim(),
        category,
        coinPrice,
        diamondPrice,
        diamondEnabled,
        linkedCarId: linkedCarId || undefined,
        stock: stock.trim() === '' ? null : Math.max(0, Number(stock) || 0),
        thumbnailUrl: thumbUrl || undefined,
        thumbnailFileName: thumbFile,
        availability: 'available',
        published: false,
      });
      setName('');
      setDescription('');
      setThumbUrl('');
      setThumbFile(undefined);
      await onRefresh();
      onSuccess('Shop item saved as draft.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create item.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
      <div className="space-y-2.5 lg:col-span-3">
        {items.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
            No shop items created yet.
          </div>
        ) : (
          items.map((it) => (
            <div key={it.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-3">
              <div className="flex min-w-0 items-center gap-3">
                {it.thumbnailUrl ? (
                  <img src={it.thumbnailUrl} alt={it.name} className="h-11 w-11 rounded-lg object-cover border border-white/10" />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-800 text-zinc-400">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{it.name}</div>
                  <div className="font-mono-tech text-[10px] text-zinc-400">
                    {it.category} · {it.coinPrice.toLocaleString()} Coins
                    {it.diamondEnabled ? ` / ${it.diamondPrice} D` : ''}
                    {it.stock !== null ? ` · Stock ${it.stock}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={async () => {
                    await updateAdminShopItem(token, it.id, { published: !it.published });
                    await onRefresh();
                  }}
                  className={`rounded px-2.5 py-1 text-[11px] ${
                    it.published ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {it.published ? 'Live' : 'Draft'}
                </button>
                <button
                  onClick={async () => {
                    if (confirmDeleteId !== it.id) {
                      setConfirmDeleteId(it.id);
                      return;
                    }
                    setConfirmDeleteId(null);
                    await deleteAdminShopItem(token, it.id);
                    await onRefresh();
                    onSuccess('Shop item deleted.');
                  }}
                  onBlur={() => setConfirmDeleteId((cur) => (cur === it.id ? null : cur))}
                  className={`rounded p-1.5 text-[10px] ${
                    confirmDeleteId === it.id
                      ? 'bg-red-600 px-2 font-semibold text-white'
                      : 'bg-zinc-800 text-zinc-400 hover:text-red-400'
                  }`}
                >
                  {confirmDeleteId === it.id ? 'Confirm?' : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/60 p-4 lg:col-span-2">
        <div className="text-sm font-semibold text-white">Add Shop Item</div>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
        <select value={category} onChange={(e) => setCategory(e.target.value as ShopCategory)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
          {SHOP_CATEGORIES.map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
        {(category === 'car' || category === 'glb_vehicle') && (
          <select value={linkedCarId} onChange={(e) => setLinkedCarId(e.target.value)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
            <option value="">Link GLB Car (optional)</option>
            {cars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[10px] text-zinc-400">
            Coins Price
            <input type="number" min={0} value={coinPrice} onChange={(e) => setCoinPrice(Number(e.target.value))} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
          </label>
          <label className="text-[10px] text-zinc-400">
            Stock (blank = ∞)
            <input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1.5 text-xs text-white" />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-300">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={diamondEnabled} onChange={(e) => setDiamondEnabled(e.target.checked)} />
            Enable Diamonds
          </label>
          {diamondEnabled && (
            <input type="number" min={0} value={diamondPrice} onChange={(e) => setDiamondPrice(Number(e.target.value))} className="w-24 rounded border border-white/12 bg-zinc-950 px-2 py-1 text-xs text-white" />
          )}
        </div>
        <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleThumb} className="sr-only" />
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-800 px-3 py-2 text-xs text-white">
          <Upload className="h-3.5 w-3.5" />
          {thumbUrl ? 'Replace Thumbnail' : 'Upload Thumbnail'}
        </button>
        <button type="button" onClick={handleCreate} className="w-full rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500">
          Save Shop Item Draft
        </button>
      </div>
    </div>
  );
}

/* ========================= PRICING & GLB VEHICLE PRICE CONTROL ========================= */
export function PricingSection({
  token,
  cars,
  economy,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { cars: ServerCarItem[]; economy: EconomyConfig }) {
  const [upgrades, setUpgrades] = useState(economy.upgradePrices);
  const [customs, setCustoms] = useState(economy.customizationPrices);
  const [draftCarPrices, setDraftCarPrices] = useState<Record<string, number>>({});
  const [sortBy, setSortBy] = useState<'order_asc' | 'date_asc' | 'date_desc' | 'price_asc' | 'price_desc'>('order_asc');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPct, setBulkPct] = useState<number>(10);
  const [bulkFixed, setBulkFixed] = useState<string>('');
  const [onlyNonManualAuto, setOnlyNonManualAuto] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    setUpgrades(economy.upgradePrices);
    setCustoms(economy.customizationPrices);
  }, [economy]);

  const distinctCategories = Array.from(
    new Set([
      'All',
      'Starter',
      'Economy Cars',
      'Sports Cars',
      'Supercars',
      'Hypercars',
      'Legendary',
      ...cars.map((c) => c.category),
    ])
  );

  const filteredAndSortedCars = [...cars]
    .filter((c) => {
      if (categoryFilter === 'All') return true;
      if (categoryFilter === 'Starter') return Boolean(c.isStarter || c.ownershipMode === 'free');
      const band = getPriceCategoryBand(c.category, c.rarity).label;
      return c.category === categoryFilter || band === categoryFilter;
    })
    .sort((a, b) => {
      const ordA = a.vehicleNumber ?? a.upgradeConfig?.uploadPosition ?? Number.MAX_SAFE_INTEGER;
      const ordB = b.vehicleNumber ?? b.upgradeConfig?.uploadPosition ?? Number.MAX_SAFE_INTEGER;
      if (sortBy === 'order_asc') return ordA !== ordB ? ordA - ordB : a.createdAt - b.createdAt;
      if (sortBy === 'date_asc') return a.createdAt - b.createdAt;
      if (sortBy === 'date_desc') return b.createdAt - a.createdAt;
      if (sortBy === 'price_asc') return (a.price ?? 0) - (b.price ?? 0);
      return (b.price ?? 0) - (a.price ?? 0);
    });

  const dirtyUpdates = cars
    .filter((c) => draftCarPrices[c.id] !== undefined && draftCarPrices[c.id] !== (c.price ?? 250000))
    .map((c) => ({ id: c.id, price: Math.max(0, Math.round(draftCarPrices[c.id])) }));

  const restorableCars = cars.filter(
    (c) => typeof c.previousPrice === 'number' && Number.isFinite(c.previousPrice) && c.previousPrice !== c.price
  );

  const handleSaveRates = async () => {
    try {
      await updateEconomyConfig(token, {
        upgradePrices: upgrades,
        customizationPrices: customs,
        summary: 'Updated upgrade & customization pricing',
      });
      await onRefresh();
      onSuccess('Pricing saved. Existing player balances are untouched.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleAutoAssignAll = async () => {
    if (busy || cars.length === 0) return;
    setBusy(true);
    try {
      const res = await autoAssignGlbCarPrices(token, { onlyNonManual: onlyNonManualAuto });
      setDraftCarPrices({});
      await onRefresh();
      onSuccess(`Auto-assigned progressive GLB prices across ${res.updatedCount} vehicle(s). Player coins & purchases preserved.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Auto-assign failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkSaveCars = async () => {
    if (busy || dirtyUpdates.length === 0) return;
    setBusy(true);
    try {
      const res = await bulkUpdateCarPrices(token, dirtyUpdates);
      setDraftCarPrices({});
      await onRefresh();
      onSuccess(`Saved ${res.updatedCount} vehicle price change(s). Previous prices stored for rollback.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Bulk save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestorePrices = async (carIds?: string[]) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await restorePreviousCarPrices(token, carIds);
      setDraftCarPrices((prev) => {
        if (!carIds) return {};
        const next = { ...prev };
        for (const id of carIds) delete next[id];
        return next;
      });
      await onRefresh();
      onSuccess(`Restored previous price for ${res.restoredCount} vehicle(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const applyBulkPercentage = (sign: 1 | -1) => {
    const targets = selectedIds.size > 0 ? filteredAndSortedCars.filter((c) => selectedIds.has(c.id)) : filteredAndSortedCars;
    const mult = 1 + (sign * Math.abs(bulkPct)) / 100;
    setDraftCarPrices((prev) => {
      const next = { ...prev };
      for (const c of targets) {
        if (c.isStarter || c.ownershipMode === 'free') continue;
        const base = prev[c.id] ?? c.price ?? 250000;
        const raw = Math.max(1000, Math.round((base * mult) / 1000) * 1000);
        next[c.id] = raw;
      }
      return next;
    });
  };

  const applyBulkFixed = () => {
    const num = Number(bulkFixed);
    if (!Number.isFinite(num) || num < 0) return;
    const targets = selectedIds.size > 0 ? filteredAndSortedCars.filter((c) => selectedIds.has(c.id)) : filteredAndSortedCars;
    setDraftCarPrices((prev) => {
      const next = { ...prev };
      for (const c of targets) {
        if (c.isStarter || c.ownershipMode === 'free') continue;
        next[c.id] = Math.round(num);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSel = filteredAndSortedCars.length > 0 && filteredAndSortedCars.every((c) => selectedIds.has(c.id));
    if (allSel) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredAndSortedCars.map((c) => c.id)));
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <div className="text-sm font-semibold text-white">
              GLB Imported Vehicle Price Management ({cars.length} cars)
            </div>
            <p className="text-[11px] text-zinc-400">
              Preserve GLB models, car IDs, upgrades & player coins. Starter #1 stays FREE; all others scale by import order, category, performance & rarity.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={onlyNonManualAuto}
                onChange={(e) => setOnlyNonManualAuto(e.target.checked)}
              />
              Keep manual edits
            </label>
            <button
              type="button"
              disabled={busy || cars.length === 0}
              onClick={handleAutoAssignAll}
              className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-45"
            >
              Auto-Assign Progressive Prices
            </button>
            {restorableCars.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRestorePrices()}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-950/60 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-900/70 disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Restore Previous ({restorableCars.length})
              </button>
            )}
          </div>
        </div>

        {/* Sort, Category Filter & Bulk Edit Toolbar */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-zinc-950/80 p-2.5 text-xs">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
            <span>Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] text-white"
            >
              <option value="order_asc">Import Order (#001 → End)</option>
              <option value="date_asc">Import Date (Oldest First)</option>
              <option value="date_desc">Import Date (Newest First)</option>
              <option value="price_asc">Price (Low → High)</option>
              <option value="price_desc">Price (High → Low)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
            <span>Category:</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] text-white"
            >
              {distinctCategories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </label>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="rounded border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
            >
              {filteredAndSortedCars.length > 0 && filteredAndSortedCars.every((c) => selectedIds.has(c.id))
                ? 'Unselect All'
                : `Select Filtered (${filteredAndSortedCars.length})`}
            </button>
            <input
              type="number"
              min={1}
              max={95}
              value={bulkPct}
              onChange={(e) => setBulkPct(Number(e.target.value) || 10)}
              className="w-14 rounded border border-white/15 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white"
              title="Percentage"
            />
            <button
              type="button"
              onClick={() => applyBulkPercentage(1)}
              className="rounded bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-zinc-700"
            >
              +{bulkPct}%
            </button>
            <button
              type="button"
              onClick={() => applyBulkPercentage(-1)}
              className="rounded bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-zinc-700"
            >
              -{bulkPct}%
            </button>
            <input
              type="number"
              min={0}
              placeholder="Fixed Coins"
              value={bulkFixed}
              onChange={(e) => setBulkFixed(e.target.value)}
              className="w-24 rounded border border-white/15 bg-zinc-900 px-2 py-1 font-mono-tech text-[11px] text-white"
            />
            <button
              type="button"
              onClick={applyBulkFixed}
              className="rounded bg-zinc-800 px-2 py-1 text-[11px] font-semibold text-white hover:bg-zinc-700"
            >
              Set
            </button>
          </div>
        </div>

        {dirtyUpdates.length > 0 && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-400/40 bg-emerald-950/50 px-3 py-2 text-xs">
            <span className="font-semibold text-emerald-200">
              {dirtyUpdates.length} unsaved vehicle price edit(s) queued.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraftCarPrices({})}
                className="rounded border border-white/15 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleBulkSaveCars}
                className="rounded bg-emerald-500 px-3 py-1 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
              >
                Save Price Changes ({dirtyUpdates.length})
              </button>
            </div>
          </div>
        )}

        {filteredAndSortedCars.length === 0 ? (
          <p className="py-4 text-center text-xs text-zinc-400">
            No GLB vehicles match the current category filter.
          </p>
        ) : (
          <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
            {filteredAndSortedCars.map((c, idx) => {
              const val = draftCarPrices[c.id] ?? c.price ?? 250000;
              const isDirty = draftCarPrices[c.id] !== undefined && draftCarPrices[c.id] !== (c.price ?? 250000);
              const isStarter = Boolean(c.isStarter || c.ownershipMode === 'free');
              const band = getPriceCategoryBand(c.category, c.rarity).label;
              const hasPrev = typeof c.previousPrice === 'number' && c.previousPrice !== c.price;
              return (
                <div
                  key={c.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    isDirty ? 'border-amber-400/50 bg-amber-950/20' : 'border-white/8 bg-zinc-950/75'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(c.id)}
                      onChange={(e) => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(c.id);
                          else next.delete(c.id);
                          return next;
                        });
                      }}
                    />
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-tech text-[10px] text-amber-300">
                      #{String(c.vehicleNumber ?? c.upgradeConfig?.uploadPosition ?? idx + 1).padStart(3, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-white">{c.name}</span>
                        {isStarter && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            STARTER FREE
                          </span>
                        )}
                      </div>
                      <div className="font-mono-tech text-[10px] text-zinc-400">
                        {c.category} ({band}) · {c.rarity || 'RARE'} · {c.powerHp ?? 600} HP · {new Date(c.createdAt).toLocaleDateString()}
                        {hasPrev && (
                          <span className="ml-2 text-sky-300">
                            Prev: {c.previousPrice?.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      value={val}
                      onChange={(e) => setDraftCarPrices((p) => ({ ...p, [c.id]: Number(e.target.value) }))}
                      className="w-28 rounded border border-white/15 bg-zinc-900 px-2 py-1 font-mono-tech text-[11px] text-white"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await updateAdminCar(token, c.id, { price: val, manualOverride: true });
                        setDraftCarPrices((p) => {
                          const next = { ...p };
                          delete next[c.id];
                          return next;
                        });
                        await onRefresh();
                        onSuccess(`Updated price for ${c.name}.`);
                      }}
                      className="rounded bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-zinc-950 hover:bg-amber-400"
                    >
                      Save
                    </button>
                    {hasPrev && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRestorePrices([c.id])}
                        title={`Restore ${c.previousPrice?.toLocaleString()} Coins`}
                        className="rounded border border-sky-400/35 bg-sky-950/60 p-1 text-sky-300 hover:bg-sky-900/70"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-white">Upgrade Prices (Coins)</div>
          {Object.entries(upgrades).map(([k, v]) => (
            <label key={k} className="flex items-center justify-between text-xs text-zinc-300 capitalize">
              <span>{k}</span>
              <input
                type="number"
                min={0}
                value={v}
                onChange={(e) => setUpgrades((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
                className="w-28 rounded border border-white/12 bg-zinc-950 px-2 py-1 font-mono-tech text-[11px] text-white"
              />
            </label>
          ))}
        </div>
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-white">Customization Prices (Coins)</div>
          {Object.entries(customs).map(([k, v]) => (
            <label key={k} className="flex items-center justify-between text-xs text-zinc-300">
              <span>{k}</span>
              <input
                type="number"
                min={0}
                value={v}
                onChange={(e) => setCustoms((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
                className="w-28 rounded border border-white/12 bg-zinc-950 px-2 py-1 font-mono-tech text-[11px] text-white"
              />
            </label>
          ))}
        </div>
      </div>

      <button onClick={handleSaveRates} className="rounded-lg bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500">
        Save Global Upgrade & Custom Rates
      </button>
    </div>
  );
}

export function EconomyRewardsSection({
  token,
  economy,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { economy: EconomyConfig }) {
  const [daily, setDaily] = useState<number[]>(economy.dailyRewards7Day);
  const [mp, setMp] = useState<Record<number, number>>(economy.mpPositionRewards);
  const [bonuses, setBonuses] = useState({
    careerCleanRaceBonus: economy.careerCleanRaceBonus,
    careerAllObjectivesBonus: economy.careerAllObjectivesBonus,
    careerFirstCompletionBonus: economy.careerFirstCompletionBonus,
    careerChampionshipBonus: economy.careerChampionshipBonus,
    openWorldDiscoverCoins: economy.openWorldDiscoverCoins,
    openWorldLandmarkCoins: economy.openWorldLandmarkCoins,
    openWorldDistanceCoins: economy.openWorldDistanceCoins,
    openWorldCleanBonus: economy.openWorldCleanBonus,
  });

  useEffect(() => {
    setDaily(economy.dailyRewards7Day);
    setMp(economy.mpPositionRewards);
    setBonuses({
      careerCleanRaceBonus: economy.careerCleanRaceBonus,
      careerAllObjectivesBonus: economy.careerAllObjectivesBonus,
      careerFirstCompletionBonus: economy.careerFirstCompletionBonus,
      careerChampionshipBonus: economy.careerChampionshipBonus,
      openWorldDiscoverCoins: economy.openWorldDiscoverCoins,
      openWorldLandmarkCoins: economy.openWorldLandmarkCoins,
      openWorldDistanceCoins: economy.openWorldDistanceCoins,
      openWorldCleanBonus: economy.openWorldCleanBonus,
    });
  }, [economy]);

  const handleSave = async () => {
    try {
      await updateEconomyConfig(token, { dailyRewards7Day: daily, mpPositionRewards: mp, ...bonuses, summary: 'Updated reward settings' });
      await onRefresh();
      onSuccess('Coin & reward settings saved. Existing player balances are unchanged.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-white">7-Day Daily Rewards (IST)</div>
          <div className="grid grid-cols-2 gap-2">
            {daily.map((amt, i) => (
              <label key={i} className="text-[11px] text-zinc-400">
                Day {i + 1}
                <input
                  type="number"
                  min={100}
                  value={amt}
                  onChange={(e) => {
                    const next = [...daily];
                    next[i] = Number(e.target.value);
                    setDaily(next);
                  }}
                  className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 font-mono-tech text-xs text-white"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-white">Multiplayer Rewards (1st–8th)</div>
          <div className="grid grid-cols-2 gap-2">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((pos) => (
              <label key={pos} className="text-[11px] text-zinc-400">
                Place #{pos}
                <input
                  type="number"
                  min={0}
                  value={mp[pos] ?? 1500}
                  onChange={(e) => setMp((p) => ({ ...p, [pos]: Number(e.target.value) }))}
                  className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 font-mono-tech text-xs text-white"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="mb-2 text-xs font-semibold text-white">Career & Open World Bonuses</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(bonuses).map(([k, v]) => (
            <label key={k} className="text-[10px] text-zinc-400">
              {k.replace(/([A-Z])/g, ' $1')}
              <input
                type="number"
                min={0}
                value={v}
                onChange={(e) => setBonuses((p) => ({ ...p, [k]: Number(e.target.value) }))}
                className="mt-0.5 w-full rounded border border-white/12 bg-zinc-950 px-2 py-1 font-mono-tech text-xs text-white"
              />
            </label>
          ))}
        </div>
      </div>

      <button onClick={handleSave} className="rounded-lg bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500">
        Save Reward Settings
      </button>

      {economy.history && economy.history.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <History className="h-3.5 w-3.5 text-amber-400" />
            Change History & Rollback
          </div>
          {economy.history.slice(0, 6).map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-1.5 text-[11px] last:border-0">
              <span className="text-zinc-300">{h.summary} · {h.actor} · {new Date(h.timestamp).toLocaleString()}</span>
              <button
                onClick={async () => {
                  try {
                    await restoreEconomyHistory(token, h.id);
                    await onRefresh();
                    onSuccess('Restored previous economy settings.');
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Restore failed.');
                  }
                }}
                className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-[10px] text-amber-300 hover:bg-zinc-700"
              >
                <RotateCcw className="h-3 w-3" /> Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ========================= CAREER 100 MANAGER ========================= */
export function CareerManagerSection({
  token,
  overrides,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { overrides: Record<string, CareerLevelOverride> }) {
  const [selectedLv, setSelectedLv] = useState(1);
  const baseEv = CAREER_CHAMPIONSHIP_100[selectedLv - 1] || CAREER_CHAMPIONSHIP_100[0];
  const ov = overrides[String(selectedLv)];

  const [title, setTitle] = useState(ov?.title || baseEv.trackName || baseEv.title);
  const [trackId, setTrackId] = useState(ov?.trackId || baseEv.trackId);
  const [aiCount, setAiCount] = useState(ov?.aiCount ?? baseEv.aiCount);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>(ov?.difficulty || 'medium');
  const [weatherPreset, setWeatherPreset] = useState<WeatherPresetId>((ov?.weatherPreset as WeatherPresetId) || 'clear');
  const [baseCoins, setBaseCoins] = useState(ov?.baseCoins ?? baseEv.rewardCredits);
  const [disabled, setDisabled] = useState(Boolean(ov?.disabled));

  useEffect(() => {
    const cur = CAREER_CHAMPIONSHIP_100[selectedLv - 1] || CAREER_CHAMPIONSHIP_100[0];
    const cOv = overrides[String(selectedLv)];
    setTitle(cOv?.title || cur.trackName || cur.title);
    setTrackId(cOv?.trackId || cur.trackId);
    setAiCount(cOv?.aiCount ?? cur.aiCount);
    setDifficulty(cOv?.difficulty || 'medium');
    setWeatherPreset((cOv?.weatherPreset as WeatherPresetId) || 'clear');
    setBaseCoins(cOv?.baseCoins ?? cur.rewardCredits);
    setDisabled(Boolean(cOv?.disabled));
  }, [selectedLv, overrides]);

  const handleSave = async () => {
    if (!trackId.trim()) {
      onError('A level cannot be published without an assigned track.');
      return;
    }
    try {
      await saveCareerLevelOverride(token, selectedLv, {
        title,
        trackId,
        aiCount,
        difficulty,
        weatherPreset,
        baseCoins,
        disabled,
        published: !disabled,
      });
      await onRefresh();
      onSuccess(`Saved Career Level ${selectedLv}. Player progress preserved.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <div className="max-h-[460px] space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-zinc-900/60 p-2 lg:col-span-2">
        {CAREER_CHAMPIONSHIP_100.map((ev) => {
          const lv = ev.level ?? 1;
          const hasOv = Boolean(overrides[String(lv)]);
          return (
            <button
              key={ev.id}
              onClick={() => setSelectedLv(lv)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                selectedLv === lv ? 'bg-red-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <span className="truncate">LV {lv} · {overrides[String(lv)]?.title || ev.trackName}</span>
              {hasOv && <span className="text-[9px] text-amber-300">Edited</span>}
            </button>
          );
        })}
      </div>

      <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4 lg:col-span-3">
        <div className="flex items-center justify-between">
          <div className="font-display text-sm font-bold text-white">Career Level {selectedLv}</div>
          {ov && (
            <button
              onClick={async () => {
                await resetCareerLevelOverride(token, selectedLv);
                await onRefresh();
                onSuccess(`Reset Level ${selectedLv} to defaults.`);
              }}
              className="text-xs text-amber-300 hover:underline"
            >
              Reset Default
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-[11px] text-zinc-400">
            Level Name
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
          </label>
          <label className="text-[11px] text-zinc-400">
            Assigned Track ID
            <input value={trackId} onChange={(e) => setTrackId(e.target.value)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 font-mono-tech text-xs text-white" />
          </label>
          <label className="text-[11px] text-zinc-400">
            AI Opponents (0–12)
            <input type="number" min={0} max={12} value={aiCount} onChange={(e) => setAiCount(Number(e.target.value))} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
          </label>
          <label className="text-[11px] text-zinc-400">
            Difficulty
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white">
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className="text-[11px] text-zinc-400">
            Weather Profile
            <select value={weatherPreset} onChange={(e) => setWeatherPreset(e.target.value as WeatherPresetId)} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white">
              {(Object.keys(WEATHER_PRESETS) as WeatherPresetId[]).map((k) => (
                <option key={k} value={k}>{WEATHER_PRESETS[k].label}</option>
              ))}
            </select>
          </label>
          <label className="text-[11px] text-zinc-400">
            Base Coin Reward
            <input type="number" min={100} value={baseCoins} onChange={(e) => setBaseCoins(Number(e.target.value))} className="mt-1 w-full rounded border border-white/12 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" />
          </label>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
          <input type="checkbox" checked={disabled} onChange={(e) => setDisabled(e.target.checked)} />
          Temporarily disable level (preserves player progress)
        </label>
        <div>
          <button onClick={handleSave} className="rounded-lg bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500">
            Save Career Level {selectedLv}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ========================= WEATHER MANAGER ========================= */
export function WeatherManagerSection({
  token,
  weatherOverrides,
  onRefresh,
  onSuccess,
  onError,
}: CommonProps & { weatherOverrides: WeatherOverrideConfig }) {
  const [cfg, setCfg] = useState<WeatherOverrideConfig>(weatherOverrides);
  useEffect(() => setCfg(weatherOverrides), [weatherOverrides]);

  const sliders: Array<[keyof WeatherOverrideConfig, string, number, number]> = [
    ['rainIntensityScale', 'Rain Intensity Scale', 0, 2],
    ['fogDensityScale', 'Fog Density Scale', 0, 2],
    ['windStrengthScale', 'Wind Strength Scale', 0, 2],
    ['visibilityScale', 'Visibility Scale', 0.4, 1.5],
    ['roadGripScale', 'Road Grip Scale', 0.5, 1.3],
    ['wetEffectsScale', 'Wet-Road Effects Scale', 0, 2],
    ['lightingIntensityScale', 'Lighting Intensity Scale', 0.5, 1.6],
    ['transitionSpeed', 'Transition Speed', 0.2, 3],
  ];

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-900/70 p-5">
      <label className="inline-flex items-center gap-2 text-sm font-medium text-white">
        <input
          type="checkbox"
          checked={cfg.dynamicWeatherEnabled}
          onChange={(e) => setCfg((p) => ({ ...p, dynamicWeatherEnabled: e.target.checked }))}
        />
        Enable Global Dynamic Weather Transitions
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {sliders.map(([key, label, min, max]) => (
          <div key={key}>
            <div className="mb-1 flex justify-between text-xs text-zinc-300">
              <span>{label}</span>
              <span className="font-mono-tech text-amber-300">{Number(cfg[key]).toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={0.05}
              value={Number(cfg[key])}
              onChange={(e) => setCfg((p) => ({ ...p, [key]: Number(e.target.value) }))}
              className="apex-slider w-full"
            />
          </div>
        ))}
      </div>
      <button
        onClick={async () => {
          try {
            await updateWeatherOverrides(token, cfg);
            await onRefresh();
            onSuccess('Weather physics & visual multipliers saved.');
          } catch (err) {
            onError(err instanceof Error ? err.message : 'Save failed.');
          }
        }}
        className="rounded-lg bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500"
      >
        Publish Weather Config
      </button>
    </div>
  );
}

/* ========================= PLAYERS & SUPPORT ========================= */
export function PlayersAndSupportSection({ token, onSuccess, onError }: Omit<CommonProps, 'onRefresh'>) {
  const [query, setQuery] = useState('');
  const [players, setPlayers] = useState<PlayerDirectoryEntry[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [tab, setTab] = useState<'players' | 'tickets'>('players');

  const load = async (q = query) => {
    try {
      const [p, t] = await Promise.all([fetchAdminPlayers(token, q), fetchAdminSupport(token)]);
      setPlayers(p);
      setTickets(t);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load player records.');
    }
  };

  useEffect(() => {
    void load('');
  }, [token]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg bg-zinc-900 p-1">
          <button onClick={() => setTab('players')} className={`rounded px-3 py-1.5 text-xs ${tab === 'players' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>
            <Users className="mr-1 inline h-3.5 w-3.5" /> Players ({players.length})
          </button>
          <button onClick={() => setTab('tickets')} className={`rounded px-3 py-1.5 text-xs ${tab === 'tickets' ? 'bg-red-600 text-white' : 'text-zinc-400'}`}>
            Support Tickets ({tickets.filter((x) => x.status !== 'resolved').length} open)
          </button>
        </div>
        {tab === 'players' && (
          <div className="flex gap-1.5">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or key..." className="rounded-lg border border-white/12 bg-zinc-950 px-3 py-1.5 text-xs text-white" />
            <button onClick={() => void load(query)} className="rounded-lg bg-zinc-800 px-3 py-1.5 text-xs text-white">
              <Search className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {tab === 'players' ? (
        <div className="space-y-2">
          {players.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
              No synced player accounts yet. Players appear here automatically after launching the game.
            </div>
          ) : (
            players.map((p) => (
              <div key={p.playerKey} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-3.5 text-xs">
                <div>
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <span>{p.playerName}</span>
                    <span className="font-mono-tech text-[10px] text-zinc-400">LV {p.level}</span>
                    {p.suspiciousFlag && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-950/60 px-1.5 py-0.5 text-[10px] text-amber-300">
                        <AlertTriangle className="h-3 w-3" /> Review Rewards
                      </span>
                    )}
                    {p.status !== 'active' && (
                      <span className="rounded bg-red-950/70 px-1.5 py-0.5 text-[10px] uppercase text-red-300">{p.status}</span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[10px] text-zinc-400">
                    {p.credits.toLocaleString()} Coins · {p.diamonds} D · {p.totalRaces}R/{p.wins}W · Career {p.careerCompleted}/100 · {p.ownedCarIds.length} Cars · {p.achievementsCount} Ach
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={async () => {
                      const next = p.status === 'active' ? 'restricted' : 'active';
                      await moderateAdminPlayer(token, p.playerKey, { status: next });
                      await load(query);
                      onSuccess(`Updated ${p.playerName} to ${next}.`);
                    }}
                    className="rounded border border-white/15 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                  >
                    {p.status === 'active' ? 'Restrict' : 'Restore'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {tickets.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
              No support tickets submitted yet.
            </div>
          ) : (
            tickets.map((t) => (
              <div key={t.id} className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-white">{t.subject}</span>
                    <span className="ml-2 text-[10px] text-zinc-400">by {t.playerName} · {t.category}</span>
                  </div>
                  <select
                    value={t.status}
                    onChange={async (e) => {
                      await updateAdminSupport(token, t.id, { status: e.target.value as SupportTicket['status'] });
                      await load(query);
                      onSuccess('Support ticket updated.');
                    }}
                    className="rounded border border-white/12 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="open">Open</option>
                    <option value="in_review">In Review</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
                <p className="text-zinc-300">{t.message}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/* ========================= BACKUP & RESTORE ========================= */
export function BackupRestoreSection({ token, onRefresh, onSuccess, onError }: CommonProps) {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [label, setLabel] = useState('Pre-release Snapshot');
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);

  const load = async () => {
    try {
      setBackups(await fetchAdminBackups(token));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load backups.');
    }
  };

  useEffect(() => {
    void load();
  }, [token]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Backup label" className="flex-1 rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
        <button
          onClick={async () => {
            try {
              await createAdminBackup(token, label || 'Config Backup');
              await load();
              onSuccess('Configuration backup created (player saves & wallets untouched).');
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Backup failed.');
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500"
        >
          <Archive className="h-3.5 w-3.5" /> Create Backup
        </button>
      </div>
      <div className="text-[11px] text-zinc-400">
        Restoring a backup replaces asset metadata, banners, shop configuration, career overrides, weather, rewards, and game settings — it never overwrites player progress or wallet transactions.
      </div>
      <div className="space-y-2">
        {backups.map((b) => (
          <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-900/60 p-3 text-xs">
            <div>
              <div className="font-semibold text-white">{b.label}</div>
              <div className="font-mono-tech text-[10px] text-zinc-400">
                {fmtBytes(b.sizeBytes)} · {b.actor} · {new Date(b.createdAt).toLocaleString()}
              </div>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void downloadAdminBackup(token, b.fileName).catch((err) =>
                    onError(err instanceof Error ? err.message : 'Download failed.')
                  );
                }}
                className="inline-flex items-center gap-1 rounded border border-white/15 bg-zinc-800 px-2.5 py-1 text-[11px] text-white hover:bg-zinc-700"
              >
                <Download className="h-3 w-3" /> JSON
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (confirmRestore !== b.fileName) {
                    setConfirmRestore(b.fileName);
                    return;
                  }
                  setConfirmRestore(null);
                  try {
                    await restoreAdminBackup(token, b.fileName);
                    await onRefresh();
                    onSuccess('Configuration backup restored (player progress preserved).');
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Restore failed.');
                  }
                }}
                onBlur={() => setConfirmRestore((cur) => (cur === b.fileName ? null : cur))}
                className={`rounded px-2.5 py-1 text-[11px] font-bold ${
                  confirmRestore === b.fileName
                    ? 'bg-red-600 text-white'
                    : 'bg-amber-500 text-zinc-950'
                }`}
              >
                {confirmRestore === b.fileName ? 'Confirm Restore?' : 'Restore'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ========================= AUDIT LOGS ========================= */
export function AuditLogsSection({ token, onError }: { token: string; onError: (m: string) => void }) {
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    void fetchAdminAudit(token).then(setLogs).catch((e) => onError(e instanceof Error ? e.message : 'Failed to load logs.'));
  }, [token]);
  const shown = filter
    ? logs.filter((l) => `${l.actor} ${l.action} ${l.target} ${l.details}`.toLowerCase().includes(filter.toLowerCase()))
    : logs;
  return (
    <div className="space-y-3">
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter logs by actor, action, target..." className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
      <div className="max-h-[460px] space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-zinc-900/60 p-3 font-mono-tech text-[11px]">
        {shown.length === 0 ? (
          <div className="text-zinc-500">No matching activity records.</div>
        ) : (
          shown.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-1.5 last:border-0">
              <div>
                <span className="text-amber-300">{l.action}</span>
                <span className="ml-2 text-white">{l.actor}</span>
                <span className="ml-1 text-zinc-500">({l.role})</span>
                <div className="text-[10px] text-zinc-400">{l.details}</div>
              </div>
              <span className="text-[10px] text-zinc-500">{new Date(l.timestamp).toLocaleString()}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ========================= ADMIN PERMISSIONS (RBAC) ========================= */
export function AdminPermissionsSection({ token, onSuccess, onError }: Omit<CommonProps, 'onRefresh'>) {
  const [users, setUsers] = useState<AdminUserPublic[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [perms, setPerms] = useState<Record<string, string[]>>({});
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminRole>('asset_manager');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = async () => {
    try {
      const data = await fetchAdminUsers(token);
      setUsers(data.users);
      setRoles(data.roles);
      setPerms(data.rolePermissions);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Only Super Admin can manage administrator permissions.');
    }
  };

  useEffect(() => {
    void load();
  }, [token]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Shield className="h-4 w-4 text-red-400" /> Administrator Accounts
          </div>
          {users.map((u) => (
            <div key={u.id} className="flex items-center justify-between rounded-lg border border-white/8 bg-zinc-950/70 px-3 py-2 text-xs">
              <div>
                <div className="font-semibold text-white">{u.username}</div>
                <div className="font-mono-tech text-[10px] text-amber-300">{u.role}</div>
              </div>
              {u.id !== 'primary-super' && (
                <button
                  onClick={async () => {
                    if (confirmDeleteId !== u.id) {
                      setConfirmDeleteId(u.id);
                      return;
                    }
                    setConfirmDeleteId(null);
                    await deleteAdminUser(token, u.id);
                    await load();
                    onSuccess(`Removed ${u.username}.`);
                  }}
                  onBlur={() => setConfirmDeleteId((cur) => (cur === u.id ? null : cur))}
                  className={`rounded p-1.5 text-[10px] ${
                    confirmDeleteId === u.id
                      ? 'bg-red-600 px-2 font-semibold text-white'
                      : 'bg-zinc-800 text-zinc-400 hover:text-red-400'
                  }`}
                >
                  {confirmDeleteId === u.id ? 'Confirm?' : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <div className="text-sm font-semibold text-white">Create Role-Scoped Admin</div>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username (min 3 chars)" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 8 chars)" className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
          <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)} className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white">
            {(roles.length ? roles : (['super_admin', 'asset_manager', 'game_content_manager', 'shop_manager', 'support_admin'] as AdminRole[])).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <button
            onClick={async () => {
              try {
                await createAdminUser(token, { username, password, role });
                setUsername('');
                setPassword('');
                await load();
                onSuccess(`Created admin account (${role}).`);
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Failed to create user.');
              }
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500"
          >
            <Plus className="h-3.5 w-3.5" /> Add Administrator
          </button>
        </div>
      </div>

      {Object.keys(perms).length > 0 && (
        <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-4 text-[11px]">
          <div className="mb-2 font-semibold text-white">Role Permission Matrix</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(perms).map(([r, list]) => (
              <div key={r} className="rounded-lg border border-white/8 bg-zinc-950/70 p-2.5">
                <div className="font-mono-tech font-bold text-amber-300">{r}</div>
                <div className="mt-1 text-zinc-400">{list.join(', ')}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ========================= MULTIPLAYER MONITOR ========================= */
export function MultiplayerAdminSection({ token, maxPlayers, onSaveMax }: { token: string; maxPlayers: number; onSaveMax: (n: number) => void }) {
  const [rooms, setRooms] = useState<Array<{ roomId: string; roomName: string; mode: string; isPrivate: boolean; trackName: string; status: string; players: number; laps: number; weatherPreset: string }>>([]);
  useEffect(() => {
    void fetchAdminRooms(token).then(setRooms).catch(() => {});
  }, [token]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div>
          <div className="text-sm font-semibold text-white">Max Players Per Room</div>
          <div className="text-xs text-zinc-400">Enforced server-side across all WebSocket lobbies (2–8 real players).</div>
        </div>
        <div className="flex gap-1">
          {[2, 4, 6, 8].map((n) => (
            <button
              key={n}
              onClick={() => onSaveMax(n)}
              className={`rounded-lg px-3 py-1.5 font-mono-tech text-xs font-bold ${
                maxPlayers === n ? 'bg-red-600 text-white' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-4">
        <div className="mb-2 text-xs font-semibold text-white">Live Multiplayer Rooms ({rooms.length})</div>
        {rooms.length === 0 ? (
          <p className="text-xs text-zinc-400">No active multiplayer rooms right now.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {rooms.map((r) => (
              <div key={r.roomId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-zinc-950/70 px-3 py-2">
                <span className="font-mono-tech text-amber-300">{r.roomId}</span>
                <span className="text-white">{r.roomName} · {r.mode}</span>
                <span className="text-zinc-400">{r.players} players · {r.status} · {r.isPrivate ? 'Private' : 'Public'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ========================= ASSET LIBRARY ========================= */
export function AssetLibrarySection({
  cars,
  maps,
  propsList,
  banners,
  shopItems,
  onPreview,
}: {
  cars: ServerCarItem[];
  maps: ServerMapItem[];
  propsList: ServerPropItem[];
  banners: BannerItem[];
  shopItems: ShopItem[];
  onPreview: (p: { title: string; url: string; format: 'glb' | 'gltf' | 'obj' | 'stl'; yawOffsetDeg?: number }) => void;
}) {
  const [search, setSearch] = useState('');
  const all = [
    ...cars.map((c) => ({ id: c.id, name: c.name, type: 'Car GLB', size: c.fileSize, live: c.published, url: c.url, format: c.format, yaw: c.yawOffsetDeg })),
    ...maps.map((m) => ({ id: m.id, name: m.name, type: '3D Track Map', size: m.fileSize, live: m.published, url: m.url, format: m.format, yaw: 0 })),
    ...propsList.map((p) => ({ id: p.id, name: p.name, type: `Prop · ${p.kind}`, size: p.fileSize, live: p.published, url: p.url, format: p.format, yaw: p.yawOffsetDeg })),
    ...banners.map((b) => ({ id: b.id, name: b.title, type: `Banner · ${b.placement}`, size: 0, live: b.published, url: '', format: 'glb' as const, yaw: 0 })),
    ...shopItems.map((s) => ({ id: s.id, name: s.name, type: `Shop · ${s.category}`, size: 0, live: s.published, url: '', format: 'glb' as const, yaw: 0 })),
  ].filter((x) => !search || `${x.name} ${x.type}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-3">
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search all uploaded assets..." className="w-full rounded-lg border border-white/12 bg-zinc-950 px-3 py-2 text-xs text-white" />
      <div className="max-h-[460px] space-y-1.5 overflow-y-auto">
        {all.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">No assets in library yet.</div>
        ) : (
          all.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-zinc-900/60 px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="truncate font-medium text-white">{a.name}</div>
                <div className="font-mono-tech text-[10px] text-zinc-400">
                  {a.type} {a.size > 0 ? `· ${fmtBytes(a.size)}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {a.url && (
                  <button onClick={() => onPreview({ title: a.name, url: a.url, format: a.format, yawOffsetDeg: a.yaw })} className="rounded bg-zinc-800 px-2 py-1 text-[10px] text-amber-300">
                    3D Preview
                  </button>
                )}
                <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] ${a.live ? 'bg-emerald-950/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                  {a.live && <Check className="h-2.5 w-2.5" />}
                  {a.live ? 'Published' : 'Draft'}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function NewsEditorMini({ token, news, onRefresh, onSuccess, onError }: CommonProps & { news: NewsItem[] }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<NewsItem['category']>('news');
  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/70 p-4">
      <div className="text-sm font-semibold text-white">Game News & Event Announcements</div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" className="rounded border border-white/12 bg-zinc-950 px-3 py-1.5 text-xs text-white sm:col-span-2" />
        <select value={category} onChange={(e) => setCategory(e.target.value as NewsItem['category'])} className="rounded border border-white/12 bg-zinc-950 px-2 py-1.5 text-xs text-white">
          <option value="news">News</option>
          <option value="event">Event</option>
          <option value="update">Update</option>
          <option value="maintenance">Maintenance</option>
        </select>
      </div>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Announcement text..." className="w-full rounded border border-white/12 bg-zinc-950 px-3 py-1.5 text-xs text-white" />
      <button
        onClick={async () => {
          if (!title.trim() || !body.trim()) { onError('Enter title & message.'); return; }
          await createAdminNews(token, { title: title.trim(), body: body.trim(), category, published: true });
          setTitle(''); setBody('');
          await onRefresh();
          onSuccess('Announcement published.');
        }}
        className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white"
      >
        Publish Announcement
      </button>
      {news.length > 0 && (
        <div className="space-y-1.5 border-t border-white/8 pt-2">
          {news.map((n) => (
            <div key={n.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-zinc-200"><strong className="text-amber-300">[{n.category}]</strong> {n.title}</span>
              <button onClick={async () => { await deleteAdminNews(token, n.id); await onRefresh(); }} className="text-zinc-500 hover:text-red-400">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

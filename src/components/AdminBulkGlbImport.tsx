import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Layers,
  Percent,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  checkBulkCarHashes,
  isAdminUnauthorizedError,
  publishAdminGlobal,
  repairMissingPublishAssets,
  uploadBulkCarItem,
} from '../game/catalogClient';
import {
  computeFileSha256Hex,
  computeGradeFromRating,
  computePerformanceRatingFromSpecs,
  extractFilenameOrder,
  formatVehicleNumber,
  generateBulkVehicleSpecs,
  pickDefaultColorForPosition,
  prettifyGlbName,
  validateGlbBytes,
} from '../game/bulkProgression';
import type { CarOwnershipMode, CarRarity } from '../game/types';
import type { UpgradeProgressionPolicy } from '../game/upgradeProgression';

interface AdminBulkGlbImportProps {
  token: string;
  existingCarCount: number;
  upgradePolicy?: UpgradeProgressionPolicy | null;
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type BulkItemStatus =
  | 'ready'
  | 'invalid'
  | 'dup_batch'
  | 'dup_server'
  | 'uploading'
  | 'done'
  | 'replaced'
  | 'error';

interface BulkPreviewRow {
  uid: string;
  file: File;
  fileName: string;
  fileSize: number;
  fileHash: string;
  status: BulkItemStatus;
  errorMsg?: string;
  existingId?: string;
  existingName?: string;
  replaceExisting: boolean;
  include: boolean;
  manualOverride: boolean;

  vehicleNumber: number;
  name: string;
  category: string;
  rarity: CarRarity;
  grade: 'C' | 'B' | 'A' | 'S';
  stars: number;
  ownershipMode: CarOwnershipMode;
  price: number;
  baseTopSpeedKmh: number;
  maxSpeedKmh: number;
  topSpeed: number;
  acceleration: number;
  braking: number;
  handling: number;
  tireGrip: number;
  suspension: number;
  gearbox: number;
  powerHp: number;
  torqueNm: number;
  weightKg: number;
  engineSpec: string;
  performanceRating: number;
  upgradeLimit: number;
  upgradePriceMultiplier: number;
  defaultColor: string;
}

const MAX_BATCH = 100;

function gradeBadgeClass(grade: 'C' | 'B' | 'A' | 'S'): string {
  if (grade === 'S') return 'bg-amber-500/20 text-amber-300 border-amber-400/50';
  if (grade === 'A') return 'bg-purple-500/20 text-purple-300 border-purple-400/50';
  if (grade === 'B') return 'bg-sky-500/20 text-sky-300 border-sky-400/50';
  return 'bg-zinc-700/50 text-zinc-200 border-zinc-500/50';
}

function makeRowFromFile(
  file: File,
  fileHash: string,
  pos: number,
  policy: UpgradeProgressionPolicy | null | undefined,
  perfScale: number,
  status: BulkItemStatus,
  extra?: { errorMsg?: string; existingId?: string; existingName?: string }
): BulkPreviewRow {
  const specs = generateBulkVehicleSpecs(pos, policy, perfScale);
  return {
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    file,
    fileName: file.name,
    fileSize: file.size,
    fileHash,
    status,
    errorMsg: extra?.errorMsg,
    existingId: extra?.existingId,
    existingName: extra?.existingName,
    replaceExisting: false,
    include: status === 'ready',
    manualOverride: false,
    vehicleNumber: specs.vehicleNumber,
    name: prettifyGlbName(file.name),
    category: specs.category,
    rarity: specs.rarity,
    grade: specs.grade,
    stars: specs.stars,
    ownershipMode: specs.ownershipMode,
    price: specs.price,
    baseTopSpeedKmh: specs.baseTopSpeedKmh,
    maxSpeedKmh: specs.maxSpeedKmh,
    topSpeed: specs.topSpeed,
    acceleration: specs.acceleration,
    braking: specs.braking,
    handling: specs.handling,
    tireGrip: specs.tireGrip,
    suspension: specs.suspension,
    gearbox: specs.gearbox,
    powerHp: specs.powerHp,
    torqueNm: specs.torqueNm,
    weightKg: specs.weightKg,
    engineSpec: specs.engineSpec,
    performanceRating: specs.performanceRating,
    upgradeLimit: specs.upgradeLimit,
    upgradePriceMultiplier: specs.upgradePriceMultiplier,
    defaultColor: pickDefaultColorForPosition(pos),
  };
}

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminBulkGlbImport({
  token,
  existingCarCount,
  upgradePolicy,
  onRefresh,
  onSuccess,
  onError,
}: AdminBulkGlbImportProps) {
  const [rows, setRows] = useState<BulkPreviewRow[]>([]);
  const [startAtOne, setStartAtOne] = useState<boolean>(existingCarCount === 0);
  const [startAtOneTouched, setStartAtOneTouched] = useState<boolean>(false);
  const [serverNextPos, setServerNextPos] = useState<number>(existingCarCount + 1);
  const [perfScale, setPerfScale] = useState<number>(1.0);
  const [pricePctInput, setPricePctInput] = useState<string>('10');
  const [publishNow, setPublishNow] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [publishFailure, setPublishFailure] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setServerNextPos(existingCarCount + 1);
    if (!startAtOneTouched) {
      setStartAtOne(existingCarCount === 0);
    }
  }, [existingCarCount, startAtOneTouched]);

  const basePosition = startAtOne ? 1 : Math.max(1, serverNextPos);

  const recalcRowList = (
    list: BulkPreviewRow[],
    startPos: number,
    scale: number,
    forceAll = false
  ): BulkPreviewRow[] => {
    let seq = startPos;
    return list.map((row) => {
      if (row.status === 'invalid' || row.status === 'done' || row.status === 'replaced') {
        return row;
      }
      const pos = seq++;
      if (row.manualOverride && !forceAll) {
        return { ...row, vehicleNumber: pos };
      }
      const specs = generateBulkVehicleSpecs(pos, upgradePolicy, scale);
      return {
        ...row,
        vehicleNumber: pos,
        category: specs.category,
        rarity: specs.rarity,
        grade: specs.grade,
        stars: specs.stars,
        ownershipMode: specs.ownershipMode,
        price: specs.price,
        baseTopSpeedKmh: specs.baseTopSpeedKmh,
        maxSpeedKmh: specs.maxSpeedKmh,
        topSpeed: specs.topSpeed,
        acceleration: specs.acceleration,
        braking: specs.braking,
        handling: specs.handling,
        tireGrip: specs.tireGrip,
        suspension: specs.suspension,
        gearbox: specs.gearbox,
        powerHp: specs.powerHp,
        torqueNm: specs.torqueNm,
        weightKg: specs.weightKg,
        engineSpec: specs.engineSpec,
        performanceRating: specs.performanceRating,
        upgradeLimit: specs.upgradeLimit,
        upgradePriceMultiplier: specs.upgradePriceMultiplier,
        defaultColor: pickDefaultColorForPosition(pos),
        manualOverride: false,
      };
    });
  };

  const ingestFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) => /\.glb$/i.test(f.name));
    if (incoming.length === 0) {
      onError('Please select valid .glb car model files.');
      return;
    }
    const capped = incoming.slice(0, MAX_BATCH);
    if (incoming.length > MAX_BATCH) {
      onError(`Loaded first ${MAX_BATCH} GLB files (max ${MAX_BATCH} per batch).`);
    }

    setScanning(true);
    setSummary(null);
    try {
      // Read headers + compute SHA-256 hashes
      const scanned: Array<{
        file: File;
        hash: string;
        valid: boolean;
        reason?: string;
      }> = [];
      for (const file of capped) {
        try {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const check = validateGlbBytes(bytes);
          const hash = check.valid ? await computeFileSha256Hex(bytes) : `invalid-${file.name}-${file.size}`;
          scanned.push({ file, hash, valid: check.valid, reason: check.reason });
        } catch {
          scanned.push({ file, hash: `err-${file.name}`, valid: false, reason: 'Could not read file bytes.' });
        }
      }

      // Server duplicate check
      const validHashes = scanned.filter((s) => s.valid).map((s) => s.hash);
      let serverDups: Record<string, { id: string; name: string; vehicleNumber?: number }> = {};
      let nextPosFromServer = existingCarCount + 1;
      if (validHashes.length > 0) {
        try {
          const checkRes = await checkBulkCarHashes(token, validHashes);
          serverDups = checkRes.duplicates || {};
          nextPosFromServer = checkRes.nextPosition || nextPosFromServer;
          setServerNextPos(nextPosFromServer);
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Server duplicate check failed.');
        }
      }

      const startPos = startAtOne ? 1 : nextPosFromServer;
      const seenHashes = new Set<string>(rows.map((r) => r.fileHash));
      const newRows: BulkPreviewRow[] = [];
      let posCursor = startPos + rows.filter((r) => r.status !== 'invalid').length;

      for (const item of scanned) {
        if (!item.valid) {
          newRows.push(
            makeRowFromFile(item.file, item.hash, posCursor, upgradePolicy, perfScale, 'invalid', {
              errorMsg: item.reason,
            })
          );
          continue;
        }
        if (seenHashes.has(item.hash)) {
          newRows.push(
            makeRowFromFile(item.file, item.hash, posCursor, upgradePolicy, perfScale, 'dup_batch', {
              errorMsg: 'Duplicate file within this batch',
            })
          );
          posCursor++;
          continue;
        }
        seenHashes.add(item.hash);
        const srvHit = serverDups[item.hash];
        if (srvHit) {
          newRows.push(
            makeRowFromFile(item.file, item.hash, posCursor, upgradePolicy, perfScale, 'dup_server', {
              existingId: srvHit.id,
              existingName: srvHit.name,
              errorMsg: `Already uploaded as "${srvHit.name}"`,
            })
          );
          posCursor++;
          continue;
        }
        newRows.push(
          makeRowFromFile(item.file, item.hash, posCursor, upgradePolicy, perfScale, 'ready')
        );
        posCursor++;
      }

      setRows((prev) => recalcRowList([...prev, ...newRows], startPos, perfScale, false));
      const readyCount = newRows.filter((r) => r.status === 'ready').length;
      const dupCount = newRows.filter((r) => r.status === 'dup_batch' || r.status === 'dup_server').length;
      const invCount = newRows.filter((r) => r.status === 'invalid').length;
      onSuccess(
        `Scanned ${newRows.length} GLB files: ${readyCount} ready${dupCount ? `, ${dupCount} duplicates` : ''}${invCount ? `, ${invCount} invalid` : ''}.`
      );
    } finally {
      setScanning(false);
    }
  };

  const updateRowField = (uid: string, patch: Partial<BulkPreviewRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next: BulkPreviewRow = { ...row, ...patch, manualOverride: true };
        if (patch.price !== undefined) {
          const cleanPrice = Math.max(0, Math.round(Number(patch.price) || 0));
          next.price = cleanPrice;
          next.ownershipMode = cleanPrice === 0 ? 'free' : 'purchasable';
        }
        if (patch.baseTopSpeedKmh !== undefined) {
          next.baseTopSpeedKmh = Math.max(120, Math.min(450, Math.round(Number(patch.baseTopSpeedKmh) || 200)));
          if (next.maxSpeedKmh < next.baseTopSpeedKmh) {
            next.maxSpeedKmh = next.baseTopSpeedKmh + 10;
          }
        }
        if (patch.maxSpeedKmh !== undefined) {
          next.maxSpeedKmh = Math.max(next.baseTopSpeedKmh, Math.min(500, Math.round(Number(patch.maxSpeedKmh) || 240)));
        }
        if (patch.braking !== undefined) {
          next.braking = Math.max(1, Math.min(10, Math.round((Number(patch.braking) || 5) * 10) / 10));
        }
        if (patch.acceleration !== undefined) {
          next.acceleration = Math.max(1, Math.min(10, Math.round((Number(patch.acceleration) || 5) * 10) / 10));
        }
        if (patch.upgradeLimit !== undefined) {
          next.upgradeLimit = Math.max(1, Math.min(60, Math.round(Number(patch.upgradeLimit) || 3)));
        }
        next.performanceRating = computePerformanceRatingFromSpecs({
          baseTopSpeedKmh: next.baseTopSpeedKmh,
          maxSpeedKmh: next.maxSpeedKmh,
          acceleration: next.acceleration,
          braking: next.braking,
          handling: next.handling,
          tireGrip: next.tireGrip,
          suspension: next.suspension,
          gearbox: next.gearbox,
        });
        next.grade = computeGradeFromRating(next.performanceRating);
        return next;
      })
    );
  };

  const moveRow = (idx: number, dir: -1 | 1) => {
    setRows((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return recalcRowList(copy, basePosition, perfScale, false);
    });
  };

  const removeRow = (uid: string) => {
    setRows((prev) => recalcRowList(prev.filter((r) => r.uid !== uid), basePosition, perfScale, false));
  };

  const sortRows = (mode: 'alpha' | 'filenameNum') => {
    setRows((prev) => {
      const copy = [...prev];
      if (mode === 'alpha') {
        copy.sort((a, b) => a.name.localeCompare(b.name));
      } else {
        copy.sort((a, b) => {
          const na = extractFilenameOrder(a.fileName);
          const nb = extractFilenameOrder(b.fileName);
          if (na !== null && nb !== null && na !== nb) return na - nb;
          if (na !== null && nb === null) return -1;
          if (na === null && nb !== null) return 1;
          return a.fileName.localeCompare(b.fileName);
        });
      }
      return recalcRowList(copy, basePosition, perfScale, false);
    });
  };

  const applyPricePercent = () => {
    const pct = Number(pricePctInput);
    if (!Number.isFinite(pct) || pct < -95 || pct > 500) {
      onError('Enter a valid price adjustment percentage between -95 and +500.');
      return;
    }
    const mult = 1 + pct / 100;
    setRows((prev) =>
      prev.map((row) => {
        if (row.price <= 0 || row.ownershipMode === 'free' || row.status === 'invalid') return row;
        const raw = row.price * mult;
        const step = raw >= 1_000_000 ? 10000 : raw >= 250_000 ? 5000 : 1000;
        const nextPrice = Math.max(1000, Math.round(raw / step) * step);
        return { ...row, price: nextPrice, manualOverride: true };
      })
    );
    onSuccess(`Applied ${pct >= 0 ? '+' : ''}${pct}% adjustment to all paid vehicles.`);
  };

  const shiftUpgradeLimits = (delta: number) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.status === 'invalid' || row.status === 'done' || row.status === 'replaced') return row;
        return {
          ...row,
          upgradeLimit: Math.max(1, Math.min(60, row.upgradeLimit + delta)),
          manualOverride: true,
        };
      })
    );
  };

  const handleToggleStartAtOne = (next: boolean) => {
    setStartAtOneTouched(true);
    setStartAtOne(next);
    const startPos = next ? 1 : Math.max(1, serverNextPos);
    setRows((prev) => recalcRowList(prev, startPos, perfScale, false));
  };

  const counts = useMemo(() => {
    const ready = rows.filter(
      (r) => r.include && (r.status === 'ready' || r.status === 'error' || (r.status === 'dup_server' && r.replaceExisting && Boolean(r.existingId)))
    ).length;
    const dups = rows.filter((r) => r.status === 'dup_batch' || r.status === 'dup_server').length;
    const invalid = rows.filter((r) => r.status === 'invalid').length;
    const errors = rows.filter((r) => r.status === 'error').length;
    const done = rows.filter((r) => r.status === 'done' || r.status === 'replaced').length;
    return { ready, dups, invalid, errors, done };
  }, [rows]);

  const handleRepairAndPublish = async () => {
    setUploading(true);
    setPublishFailure(null);
    setProgress({ current: 1, total: 2, label: 'Repairing missing files & restoring from backup...' });
    try {
      const repairRes = await repairMissingPublishAssets(token, true);
      setProgress({ current: 2, total: 2, label: 'Publishing live catalog to all players...' });
      const pubRes = await publishAdminGlobal(
        token,
        `Bulk GLB publish (repaired ${repairRes.restored.length} restored, ${repairRes.unpublished.length} moved to draft)`
      );
      await onRefresh();
      const extra = repairRes.unpublished.length > 0
        ? ` (${repairRes.unpublished.length} missing asset(s) moved to Draft so valid cars could go live.)`
        : '';
      const msg = `Published ${pubRes.publishedVersion.versionTag} globally to all players!${extra}`;
      setSummary(msg);
      onSuccess(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Auto-repair & publish failed.';
      setPublishFailure(msg);
      onError(msg);
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  const handlePublishBatch = async () => {
    const targets = rows.filter(
      (r) =>
        r.include &&
        (r.status === 'ready' || r.status === 'error' || (r.status === 'dup_server' && r.replaceExisting && Boolean(r.existingId)))
    );
    if (targets.length === 0) {
      onError('No valid GLB vehicles selected to import.');
      return;
    }

    setUploading(true);
    setSummary(null);
    setPublishFailure(null);
    let okCount = 0;
    let replacedCount = 0;
    let errCount = 0;
    let firstErrMsg = '';
    const batchTotal = targets.length + (publishNow ? 1 : 0);

    let sessionExpired = false;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      setProgress({ current: i + 1, total: batchTotal, label: `${formatVehicleNumber(target.vehicleNumber)} · ${target.name}` });
      setRows((prev) => prev.map((r) => (r.uid === target.uid ? { ...r, status: 'uploading', errorMsg: undefined } : r)));

      try {
        const res = await uploadBulkCarItem(
          token,
          target.file,
          {
            vehicleNumber: target.vehicleNumber,
            name: target.name,
            category: target.category,
            defaultColor: target.defaultColor,
            topSpeed: target.topSpeed,
            acceleration: target.acceleration,
            handling: target.handling,
            braking: target.braking,
            tireGrip: target.tireGrip,
            suspension: target.suspension,
            gearbox: target.gearbox,
            baseTopSpeedKmh: target.baseTopSpeedKmh,
            maxSpeedKmh: target.maxSpeedKmh,
            powerHp: target.powerHp,
            torqueNm: target.torqueNm,
            weightKg: target.weightKg,
            engineSpec: target.engineSpec,
            performanceRating: target.performanceRating,
            price: target.price,
            rarity: target.rarity,
            stars: target.stars,
            ownershipMode: target.ownershipMode,
            published: publishNow,
            manualOverride: target.manualOverride,
            upgradeLimit: target.upgradeLimit,
            upgradePriceMultiplier: target.upgradePriceMultiplier,
            replaceExistingId: target.replaceExisting ? target.existingId : undefined,
          },
          { deferAutoSync: true, retries: 1 }
        );
        if (res.replaced) replacedCount++;
        else okCount++;
        setRows((prev) =>
          prev.map((r) =>
            r.uid === target.uid ? { ...r, status: res.replaced ? 'replaced' : 'done', include: false, errorMsg: undefined } : r
          )
        );
      } catch (err) {
        if (isAdminUnauthorizedError(err)) {
          sessionExpired = true;
          setRows((prev) => prev.map((r) => (r.uid === target.uid ? { ...r, status: 'ready', errorMsg: undefined } : r)));
          firstErrMsg = 'Admin session expired on server. Sign in via the popup, then click Confirm & Publish again.';
          break;
        }
        errCount++;
        const msg = err instanceof Error ? err.message : 'Upload failed';
        if (!firstErrMsg) firstErrMsg = `${target.name}: ${msg}`;
        setRows((prev) => prev.map((r) => (r.uid === target.uid ? { ...r, status: 'error', errorMsg: msg } : r)));
      }
    }

    const totalUploaded = okCount + replacedCount;
    let publishedTag: string | null = null;
    let globalPublishWarning: string | null = null;

    if (!sessionExpired && publishNow && totalUploaded > 0) {
      setProgress({
        current: batchTotal,
        total: batchTotal,
        label: `Publishing ${totalUploaded} vehicle(s) live to all players...`,
      });
      try {
        const pubRes = await publishAdminGlobal(
          token,
          `Bulk GLB import: ${okCount} added, ${replacedCount} replaced`
        );
        publishedTag = pubRes.publishedVersion.versionTag;
        const gh = pubRes.githubSync;
        if (gh && !gh.enabled) {
          globalPublishWarning = 'Published live, but GITHUB_TOKEN is not set — set it on Render so cars survive restarts.';
        } else if (gh && !gh.ok) {
          globalPublishWarning = `Published live, but GitHub backup reported: ${gh.error || 'check token permissions.'}`;
        }
      } catch (err) {
        if (isAdminUnauthorizedError(err)) {
          sessionExpired = true;
          firstErrMsg = 'Cars uploaded to Draft, but session expired before Publish. Sign in in the popup and click PUBLISH TO ALL PLAYERS.';
        } else {
          const pMsg = err instanceof Error ? err.message : 'Global publish failed.';
          setPublishFailure(pMsg);
          globalPublishWarning = `Cars uploaded to Draft, but Global Publish failed: ${pMsg}`;
        }
      }
    }

    setUploading(false);
    setProgress(null);
    if (!sessionExpired) {
      await onRefresh();
    }
    const skipped = Math.max(0, rows.length - targets.length);
    const baseMsg = `Bulk import complete: ${okCount} added, ${replacedCount} replaced, ${skipped} skipped, ${errCount} error(s).`;
    const fullMsg = publishedTag
      ? `${baseMsg} Live globally as ${publishedTag}!`
      : publishNow && totalUploaded > 0
        ? `${baseMsg} (Saved as Draft — not live yet.)`
        : baseMsg;
    setSummary(globalPublishWarning ? `${fullMsg} ${globalPublishWarning}` : fullMsg);

    if (sessionExpired) {
      onError(firstErrMsg);
    } else if (errCount > 0 || globalPublishWarning) {
      onError(firstErrMsg ? `${fullMsg} First error: ${firstErrMsg}` : (globalPublishWarning || fullMsg));
    } else if (totalUploaded === 0) {
      onError('No vehicles were uploaded.');
    } else {
      onSuccess(fullMsg);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Drop Zone */}
      <div className="rounded-xl border border-amber-400/35 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" />
              <h3 className="font-display text-base font-bold tracking-wider text-white">
                BULK GLB IMPORT (UP TO 100 CARS)
              </h3>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Upload up to 100 GLB vehicles together. Car #001 is automatically FREE (Lv 3 max), and each next car receives progressively higher price, speed, braking, handling, engine power, and upgrade limits (up to Lv 35 at #100).
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={startAtOne}
              onChange={(e) => handleToggleStartAtOne(e.target.checked)}
              disabled={uploading}
            />
            Start numbering at 001
          </label>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!uploading && e.dataTransfer.files.length > 0) {
              void ingestFiles(e.dataTransfer.files);
            }
          }}
          onClick={() => !uploading && fileInputRef.current?.click()}
          className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            dragOver
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-white/20 bg-zinc-950/60 hover:border-amber-400/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".glb"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void ingestFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <Upload className="h-7 w-7 text-amber-400" />
          <div className="mt-2 font-display text-xs font-bold tracking-wider text-white">
            {scanning ? 'VALIDATING GLB HEADERS & CHECKING DUPLICATES...' : 'DROP OR SELECT UP TO 100 .GLB FILES'}
          </div>
          <div className="mt-1 text-[11px] text-zinc-400">
            Duplicates are automatically flagged · Invalid files are blocked · Nothing publishes until you confirm
          </div>
        </div>
      </div>

      {/* Controls Toolbar */}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {/* Global Price % Adjustment */}
            <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-950 px-2 py-1">
              <Percent className="h-3.5 w-3.5 text-amber-400" />
              <input
                type="number"
                value={pricePctInput}
                onChange={(e) => setPricePctInput(e.target.value)}
                className="w-14 bg-transparent font-mono-tech text-xs text-white outline-none"
              />
              <button
                type="button"
                onClick={applyPricePercent}
                disabled={uploading}
                className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-zinc-950 hover:bg-amber-400"
              >
                Apply Price %
              </button>
            </div>

            {/* Performance Progression Scale */}
            <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-950 px-2 py-1">
              <span className="text-[10px] text-zinc-400">Perf {perfScale.toFixed(2)}×</span>
              <input
                type="range"
                min={0.8}
                max={1.25}
                step={0.05}
                value={perfScale}
                onChange={(e) => setPerfScale(Number(e.target.value))}
                className="apex-slider w-20"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  setRows((prev) => recalcRowList(prev, basePosition, perfScale, false));
                  onSuccess('Recalculated auto progression (preserved manually edited rows).');
                }}
                className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 hover:bg-zinc-700"
              >
                <RefreshCw className="mr-1 inline h-3 w-3" />
                Auto Calc
              </button>
            </div>

            {/* Upgrade Limit Shift */}
            <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-950 px-2 py-1">
              <span className="text-[10px] text-zinc-400">Upgrades:</span>
              <button
                type="button"
                disabled={uploading}
                onClick={() => shiftUpgradeLimits(-1)}
                className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-tech text-[10px] text-white hover:bg-zinc-700"
              >
                -1
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => shiftUpgradeLimits(1)}
                className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-tech text-[10px] text-white hover:bg-zinc-700"
              >
                +1
              </button>
            </div>

            {/* Sort Helpers */}
            <button
              type="button"
              disabled={uploading}
              onClick={() => sortRows('filenameNum')}
              className="rounded border border-white/15 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-200 hover:border-amber-400/50"
            >
              Sort #
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => sortRows('alpha')}
              className="rounded border border-white/15 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-200 hover:border-amber-400/50"
            >
              Sort A–Z
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setRows([]);
                setSummary(null);
              }}
              className="rounded border border-red-500/35 bg-red-950/40 px-2 py-1 text-[10px] text-red-300 hover:bg-red-950/70"
            >
              Clear All
            </button>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={publishNow}
                onChange={(e) => setPublishNow(e.target.checked)}
                disabled={uploading}
              />
              Publish live
            </label>
            <button
              type="button"
              disabled={uploading || scanning || counts.ready === 0}
              onClick={() => void handlePublishBatch()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 font-display text-xs font-black tracking-wider text-zinc-950 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              <CheckCircle2 className="h-4 w-4" />
              {uploading
                ? 'UPLOADING...'
                : `CONFIRM & ${publishNow ? 'PUBLISH' : 'SAVE'} (${counts.ready})`}
            </button>
          </div>
        </div>
      )}

      {/* Progress / Summary Banner */}
      {progress && (
        <div className="rounded-xl border border-amber-400/40 bg-zinc-950 p-3 text-xs">
          <div className="flex items-center justify-between text-zinc-200">
            <span className="truncate pr-3">Uploading {progress.label}</span>
            <span className="font-mono-tech font-bold text-amber-300">
              {progress.current} / {progress.total}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {summary && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs ${
            publishFailure || counts.errors > 0
              ? 'border-amber-400/50 bg-amber-950/50 text-amber-100'
              : 'border-emerald-400/40 bg-emerald-950/60 text-emerald-200'
          }`}
        >
          {summary}
        </div>
      )}
      {publishFailure && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/45 bg-red-950/45 px-3 py-2.5 text-xs text-red-100">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <div className="font-bold text-red-200">Global Publish Failed</div>
              <div className="mt-0.5 text-[11px] text-red-100/90">{publishFailure}</div>
            </div>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => void handleRepairAndPublish()}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            Auto-Repair &amp; Publish
          </button>
        </div>
      )}

      {/* Status Summary Chips */}
      {rows.length > 0 && (
        <div className="flex flex-wrap gap-2 text-[11px] font-mono-tech">
          <span className="rounded border border-white/15 bg-zinc-900 px-2.5 py-1 text-zinc-200">
            Total: {rows.length}
          </span>
          <span className="rounded border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1 text-emerald-300">
            Ready: {counts.ready}
          </span>
          {counts.dups > 0 && (
            <span className="rounded border border-amber-500/40 bg-amber-950/50 px-2.5 py-1 text-amber-300">
              Duplicates: {counts.dups}
            </span>
          )}
          {counts.invalid > 0 && (
            <span className="rounded border border-red-500/40 bg-red-950/50 px-2.5 py-1 text-red-300">
              Invalid: {counts.invalid}
            </span>
          )}
          {counts.done > 0 && (
            <span className="rounded border border-sky-500/40 bg-sky-950/50 px-2.5 py-1 text-sky-300">
              Imported: {counts.done}
            </span>
          )}
        </div>
      )}

      {/* Bulk Configuration Preview Table */}
      {rows.length > 0 && (
        <div className="track-scroll overflow-x-auto rounded-xl border border-white/15 bg-zinc-950">
          <table className="w-full min-w-[980px] border-collapse text-left text-[11px]">
            <thead className="border-b border-white/15 bg-zinc-900 text-[10px] font-display uppercase tracking-wider text-zinc-300">
              <tr>
                <th className="px-2 py-2.5">Vehicle #</th>
                <th className="px-2 py-2.5">Name</th>
                <th className="px-2 py-2.5">Price</th>
                <th className="px-2 py-2.5">Grade</th>
                <th className="px-2 py-2.5">Base Speed</th>
                <th className="px-2 py-2.5">Max Speed</th>
                <th className="px-2 py-2.5">Braking</th>
                <th className="px-2 py-2.5">Acceleration</th>
                <th className="px-2 py-2.5">Upgrade Limit</th>
                <th className="px-2 py-2.5">Status / Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {rows.map((row, idx) => {
                const disabledRow = row.status === 'invalid' || row.status === 'done' || row.status === 'replaced' || uploading;
                return (
                  <tr
                    key={row.uid}
                    className={`${
                      row.status === 'invalid'
                        ? 'bg-red-950/25'
                        : row.status === 'dup_batch' || row.status === 'dup_server'
                          ? 'bg-amber-950/20'
                          : row.status === 'done' || row.status === 'replaced'
                            ? 'bg-emerald-950/20'
                            : 'hover:bg-zinc-900/60'
                    }`}
                  >
                    <td className="px-2 py-1.5 font-mono-tech font-bold text-amber-300">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={row.include}
                          disabled={row.status === 'invalid' || row.status === 'dup_batch' || row.status === 'done' || row.status === 'replaced' || uploading}
                          onChange={(e) => updateRowField(row.uid, { include: e.target.checked })}
                        />
                        <span>{formatVehicleNumber(row.vehicleNumber)}</span>
                        {row.manualOverride && (
                          <span title="Manually edited (preserved during auto-recalc)" className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                        )}
                      </div>
                      <div className="text-[9px] font-normal text-zinc-500">{formatBytesShort(row.fileSize)}</div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={row.name}
                        disabled={disabledRow}
                        onChange={(e) => updateRowField(row.uid, { name: e.target.value })}
                        className="w-40 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 text-[11px] text-white disabled:opacity-50"
                      />
                      <div className="truncate text-[9px] text-zinc-500">
                        {row.engineSpec} · {row.powerHp} HP · {row.weightKg} kg
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={row.price}
                        disabled={disabledRow}
                        onChange={(e) => updateRowField(row.uid, { price: Number(e.target.value) })}
                        className="w-24 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-amber-200 disabled:opacity-50"
                      />
                      {row.price === 0 && (
                        <div className="mt-0.5 text-[9px] font-bold text-emerald-400">FREE STARTER</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className={`inline-flex rounded border px-1.5 py-0.5 font-display text-[10px] font-black ${gradeBadgeClass(row.grade)}`}>
                        {row.grade}
                      </span>
                      <div className="mt-0.5 font-mono-tech text-[9px] text-zinc-400">{row.performanceRating}</div>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={120}
                          max={450}
                          value={row.baseTopSpeedKmh}
                          disabled={disabledRow}
                          onChange={(e) => updateRowField(row.uid, { baseTopSpeedKmh: Number(e.target.value) })}
                          className="w-16 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white disabled:opacity-50"
                        />
                        <span className="text-[9px] text-zinc-500">km/h</span>
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={row.baseTopSpeedKmh}
                          max={500}
                          value={row.maxSpeedKmh}
                          disabled={disabledRow}
                          onChange={(e) => updateRowField(row.uid, { maxSpeedKmh: Number(e.target.value) })}
                          className="w-16 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-emerald-300 disabled:opacity-50"
                        />
                        <span className="text-[9px] text-zinc-500">km/h</span>
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        step={0.1}
                        value={row.braking}
                        disabled={disabledRow}
                        onChange={(e) => updateRowField(row.uid, { braking: Number(e.target.value) })}
                        className="w-14 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white disabled:opacity-50"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        step={0.1}
                        value={row.acceleration}
                        disabled={disabledRow}
                        onChange={(e) => updateRowField(row.uid, { acceleration: Number(e.target.value) })}
                        className="w-14 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-white disabled:opacity-50"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <span className="text-[9px] text-zinc-500">Lv</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={row.upgradeLimit}
                          disabled={disabledRow}
                          onChange={(e) => updateRowField(row.uid, { upgradeLimit: Number(e.target.value) })}
                          className="w-14 rounded border border-white/10 bg-zinc-900 px-1.5 py-1 font-mono-tech text-[11px] text-amber-300 disabled:opacity-50"
                        />
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveRow(idx, -1)}
                          disabled={idx === 0 || uploading}
                          title="Move up"
                          className="rounded bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1 || uploading}
                          title="Move down"
                          className="rounded bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRow(row.uid)}
                          disabled={uploading}
                          title="Remove from batch"
                          className="rounded bg-zinc-800 p-1 text-red-400 hover:bg-red-950 disabled:opacity-30"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="mt-0.5 text-[9px]">
                        {row.status === 'ready' && <span className="text-emerald-400">Ready</span>}
                        {row.status === 'uploading' && <span className="text-amber-300">Uploading...</span>}
                        {row.status === 'done' && (
                          <span className={publishNow && !publishFailure ? 'text-sky-400' : 'text-amber-300'}>
                            {publishNow && !publishFailure ? 'Published Live' : 'Saved (Draft)'}
                          </span>
                        )}
                        {row.status === 'replaced' && (
                          <span className={publishNow && !publishFailure ? 'text-sky-400' : 'text-amber-300'}>
                            {publishNow && !publishFailure ? 'GLB Replaced & Live' : 'GLB Replaced (Draft)'}
                          </span>
                        )}
                        {row.status === 'invalid' && (
                          <span className="inline-flex items-center gap-0.5 text-red-400">
                            <AlertTriangle className="h-2.5 w-2.5" /> {row.errorMsg || 'Invalid'}
                          </span>
                        )}
                        {row.status === 'dup_batch' && (
                          <span className="text-amber-300">Duplicate in batch</span>
                        )}
                        {row.status === 'dup_server' && (
                          <label className="inline-flex cursor-pointer items-center gap-1 text-amber-300">
                            <input
                              type="checkbox"
                              checked={row.replaceExisting}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.uid === row.uid
                                      ? { ...r, replaceExisting: e.target.checked, include: e.target.checked }
                                      : r
                                  )
                                )
                              }
                            />
                            Replace ({row.existingName})
                          </label>
                        )}
                        {row.status === 'error' && <span className="text-red-400">{row.errorMsg || 'Error'}</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

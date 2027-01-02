import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  DownloadCloud,
  Eye,
  GitBranch,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Undo2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {
  type RepoStorageSyncStatus,
  discardAdminDraft,
  fetchAdminPublishPreview,
  fetchAdminPublishStatus,
  fetchAdminStorageStatus,
  fetchPublicCatalog,
  publishAdminGlobal,
  repairMissingPublishAssets,
  rollbackAdminPublish,
  triggerAdminStorageSync,
  validateAdminDraft,
} from '../game/catalogClient';
import {
  type AssetDownloadStatus,
  getAssetDownloadStatus,
  subscribeAssetDownloadStatus,
  syncPublishedGlobalAssets,
} from '../game/globalAssetCache';
import {
  PublishStatusSummary,
  PublishValidationResult,
  PublishedVersionMeta,
} from '../game/types';

interface AdminPublishBarProps {
  token: string;
  publishStatus?: PublishStatusSummary;
  onRefresh: () => Promise<void>;
  onOpenPublishTab: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminPublishBar({
  token,
  publishStatus,
  onRefresh,
  onOpenPublishTab,
  onSuccess,
  onError,
}: AdminPublishBarProps) {
  const [stage, setStage] = useState<string | null>(null);
  const busy = stage !== null;

  const handleQuickPublish = async () => {
    setStage('Validating draft...');
    try {
      const check = await validateAdminDraft(token);
      if (!check.ok) {
        onError(`Cannot publish: ${check.errors[0] || 'Draft failed validation.'}`);
        onOpenPublishTab();
        return;
      }
      setStage('Backing up & publishing globally...');
      const res = await publishAdminGlobal(token, 'Published from Admin Control Center');
      setStage('Syncing live catalog...');
      await onRefresh();
      const gh = res.githubSync;
      if (gh && !gh.enabled) {
        onSuccess(
          `Published ${res.publishedVersion.versionTag} locally — WARNING: GITHUB_TOKEN not set, data will reset on restart.`
        );
      } else if (gh && !gh.ok) {
        onError(
          `Published ${res.publishedVersion.versionTag}, but GitHub backup failed: ${gh.error || 'Check GITHUB_TOKEN permissions.'}`
        );
      } else {
        onSuccess(
          `Published ${res.publishedVersion.versionTag} globally${gh?.commitSha ? ` & backed up to GitHub (${gh.commitSha})` : gh?.pending ? ' (GitHub backup running in background)' : ''}!`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Global publish failed.');
    } finally {
      setStage(null);
    }
  };

  if (!publishStatus) return null;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px] sm:px-5 ${
        publishStatus.hasUnpublishedChanges
          ? 'border-amber-500/35 bg-amber-950/35 text-amber-100'
          : 'border-emerald-500/20 bg-emerald-950/20 text-emerald-100'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1 rounded border border-white/15 bg-black/40 px-2 py-0.5 font-mono-tech font-bold text-white">
          <GitBranch className="h-3 w-3 text-sky-400" />
          LIVE {publishStatus.currentVersionTag}
        </span>
        {publishStatus.previousVersionTag && (
          <span className="hidden text-zinc-400 sm:inline">
            prev: {publishStatus.previousVersionTag}
          </span>
        )}
        {publishStatus.hasUnpublishedChanges ? (
          <span className="inline-flex items-center gap-1 font-semibold text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            {publishStatus.pendingChanges.length} unpublished draft change group(s) — live game unchanged
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            Draft matches live global release
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          disabled={busy}
          onClick={onOpenPublishTab}
          className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/35 px-2.5 py-1 font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
        >
          <Eye className="h-3.5 w-3.5" />
          Preview / Versions
        </button>
        <button
          disabled={busy}
          onClick={() => void handleQuickPublish()}
          className="inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-emerald-600 to-sky-600 px-3 py-1 font-bold text-white hover:brightness-110 disabled:opacity-50"
        >
          {busy ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {stage}
            </>
          ) : (
            <>
              <UploadCloud className="h-3.5 w-3.5" />
              PUBLISH TO ALL PLAYERS
            </>
          )}
        </button>
      </div>
    </div>
  );
}

interface AdminPublishSectionProps {
  token: string;
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminPublishSection({
  token,
  onRefresh,
  onSuccess,
  onError,
}: AdminPublishSectionProps) {
  const [status, setStatus] = useState<PublishStatusSummary | null>(null);
  const [versions, setVersions] = useState<PublishedVersionMeta[]>([]);
  const [validation, setValidation] = useState<PublishValidationResult | null>(null);
  const [previewStats, setPreviewStats] = useState<{
    draftStats: PublishedVersionMeta['stats'];
    liveStats: PublishedVersionMeta['stats'];
    currentLiveVersion: string;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [assetStatus, setAssetStatus] = useState<AssetDownloadStatus>(() => getAssetDownloadStatus());

  const [storageStatus, setStorageStatus] = useState<RepoStorageSyncStatus | null>(null);
  const [storageAccess, setStorageAccess] = useState<{ ok: boolean; error?: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, pv, ss] = await Promise.all([
        fetchAdminPublishStatus(token),
        fetchAdminPublishPreview(token),
        fetchAdminStorageStatus(token).catch(() => null),
      ]);
      setStatus(st.publishStatus);
      setVersions(st.versions);
      setValidation(st.validation);
      setPreviewStats({
        draftStats: pv.draftStats,
        liveStats: pv.liveStats,
        currentLiveVersion: pv.currentLiveVersion,
      });
      if (ss) setStorageStatus(ss.syncStatus);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load publish manager.');
    } finally {
      setLoading(false);
    }
  }, [token, onError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCheckGitHub = async () => {
    setStage('Checking GitHub storage token...');
    try {
      const res = await fetchAdminStorageStatus(token, true);
      setStorageStatus(res.syncStatus);
      if (res.accessCheck?.ok) {
        setStorageAccess({ ok: true });
        onSuccess(`GitHub storage connected (${res.accessCheck.repo} · ${res.accessCheck.branch}).`);
      } else {
        setStorageAccess({ ok: false, error: res.accessCheck?.error || 'GitHub access check failed.' });
        onError(res.accessCheck?.error || 'GitHub token check failed.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to check GitHub storage.');
    } finally {
      setStage(null);
    }
  };

  const handleSyncGitHubNow = async () => {
    setStage('Syncing catalog & all 3D models to GitHub...');
    try {
      const res = await triggerAdminStorageSync(token);
      setStorageStatus(res.syncStatus);
      if (res.ok) {
        onSuccess(`Synced ${res.synced} file(s) to GitHub${res.commitSha ? ` (commit ${res.commitSha})` : ''}.`);
      } else {
        onError(res.error || 'GitHub sync failed.');
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'GitHub sync failed.');
    } finally {
      setStage(null);
    }
  };

  useEffect(() => subscribeAssetDownloadStatus(() => setAssetStatus(getAssetDownloadStatus())), []);

  const handleSyncAssets = async () => {
    setStage('Downloading & caching published assets...');
    try {
      const liveCatalog = await fetchPublicCatalog();
      const summary = await syncPublishedGlobalAssets(liveCatalog);
      onSuccess(
        `Verified ${summary.cachedAssetsCount}/${summary.totalPublishedAssets} published assets cached locally (${(summary.totalCachedBytes / (1024 * 1024)).toFixed(2)} MB).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to sync published assets.');
    } finally {
      setStage(null);
    }
  };

  const handleValidate = async () => {
    setStage('Running validation checks...');
    try {
      const res = await validateAdminDraft(token);
      setValidation(res);
      if (res.ok) onSuccess('All draft checks passed — ready to publish globally.');
      else onError(`Validation found ${res.errors.length} blocking error(s): ${res.errors[0] || ''}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setStage(null);
    }
  };

  const handleRepairMissing = async () => {
    setStage('Restoring missing files from backup & cleaning broken drafts...');
    try {
      const res = await repairMissingPublishAssets(token, true);
      setValidation(res.validation);
      setStatus(res.publishStatus);
      await onRefresh();
      await loadAll();
      const summaryParts: string[] = [];
      if (res.restored.length > 0) summaryParts.push(`restored ${res.restored.length} file(s)`);
      if (res.unpublished.length > 0) summaryParts.push(`moved ${res.unpublished.length} missing item(s) to Draft`);
      if (summaryParts.length === 0) summaryParts.push('all published assets verified');
      if (res.validation.ok) {
        onSuccess(`Repair complete (${summaryParts.join(', ')}). Ready to publish!`);
      } else {
        onError(`Repair ran (${summaryParts.join(', ')}), but ${res.validation.errors.length} error(s) remain.`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Auto-repair failed.');
    } finally {
      setStage(null);
    }
  };

  const handlePublish = async () => {
    setStage('1/4 Validating assets & config...');
    try {
      const check = await validateAdminDraft(token);
      setValidation(check);
      if (!check.ok) {
        onError(`Blocked: ${check.errors.length} validation error(s) must be fixed before publishing.`);
        return;
      }
      setStage('2/4 Backing up live release & writing snapshot...');
      const res = await publishAdminGlobal(token, notes.trim() || `Update ${status ? `v${status.currentVersion + 1}` : ''}`);
      setStage('3/4 Verified on server — syncing Admin view...');
      setNotes('');
      setStatus(res.publishStatus);
      setVersions(res.versions);
      if (res.syncStatus) setStorageStatus(res.syncStatus);
      await onRefresh();
      await loadAll();
      const gh = res.githubSync;
      if (gh && !gh.enabled) {
        onError(
          `Published ${res.publishedVersion.versionTag}, but GITHUB_TOKEN is NOT set — cars will disappear on server restart!`
        );
      } else if (gh && !gh.ok) {
        onError(
          `Published ${res.publishedVersion.versionTag}, but GitHub backup failed: ${gh.error || 'Check GITHUB_TOKEN permissions.'}`
        );
      } else {
        onSuccess(
          `Published ${res.publishedVersion.versionTag} globally${gh?.commitSha ? ` & backed up to GitHub (${gh.commitSha})` : gh?.pending ? ' (GitHub backup continuing in background)' : ''}!`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Global publish failed.');
    } finally {
      setStage(null);
    }
  };

  const handleRollback = async (version?: number) => {
    setStage(`Rolling back live release${version ? ` to v${version}` : ''}...`);
    try {
      const res = await rollbackAdminPublish(token, version, true);
      setStatus(res.publishStatus);
      setVersions(res.versions);
      await onRefresh();
      await loadAll();
      onSuccess(
        `Rolled back globally! Live game now matches ${version ? `v${version}` : 'previous version'} (published as ${res.publishedVersion.versionTag}). Player accounts, coins, and garages are untouched.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setStage(null);
    }
  };

  const handleDiscardDraft = async () => {
    setStage('Archiving draft & resetting to live release...');
    try {
      await discardAdminDraft(token);
      await onRefresh();
      await loadAll();
      onSuccess('Draft reset to live published release (discarded draft was backed up automatically).');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not discard draft.');
    } finally {
      setStage(null);
    }
  };

  if (loading && !status) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900/60 p-8 text-xs text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading Global Publish Control Center...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary Header */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <UploadCloud className="h-4 w-4 text-emerald-400" />
              Global Admin Publish & Version Control
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              All edits across Open World maps, buildings, trees, banners, traffic, vehicles, and game settings stay in <strong className="text-amber-300">Draft</strong> until you click <strong className="text-white">PUBLISH TO ALL PLAYERS</strong>. Player accounts, coins, cars, upgrades, and saved progress are never modified.
            </p>
          </div>
          {status?.previousVersion && (
            <button
              disabled={stage !== null}
              onClick={() => void handleRollback(status.previousVersion ?? undefined)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Rollback to {status.previousVersionTag}
            </button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Current Live Version</div>
            <div className="mt-1 text-lg font-black text-white">{status?.currentVersionTag || 'v1'}</div>
            <div className="text-[10px] text-zinc-400">
              {status ? new Date(status.publishedAt).toLocaleString() : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Previous Version</div>
            <div className="mt-1 text-lg font-black text-zinc-300">{status?.previousVersionTag || 'None'}</div>
            <div className="text-[10px] text-zinc-400">{status?.versionsCount ?? 0} total snapshots</div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Draft Status</div>
            <div className={`mt-1 text-sm font-bold ${status?.hasUnpublishedChanges ? 'text-amber-300' : 'text-emerald-300'}`}>
              {status?.hasUnpublishedChanges ? 'Unpublished Changes' : 'Synced with Live'}
            </div>
            <div className="text-[10px] text-zinc-400 font-mono-tech">
              {status?.draftChecksum}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/40 p-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">Published By</div>
            <div className="mt-1 text-sm font-bold text-white">{status?.publishedBy || 'system'}</div>
            <div className="text-[10px] text-zinc-400">SHA-256 live: {status?.liveChecksum}</div>
          </div>
        </div>
      </div>

      {/* Free Permanent GitHub Storage Status */}
      {storageStatus && (
        <div
          className={`rounded-xl border p-4 text-xs ${
            !storageStatus.configured || storageStatus.state === 'error'
              ? 'border-red-500/40 bg-red-950/25 text-red-100'
              : storageStatus.state === 'ok'
                ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-100'
                : 'border-sky-500/30 bg-sky-950/20 text-sky-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <Database className="h-4 w-4 shrink-0" />
              <span>
                Permanent GitHub Backup ({storageStatus.repo} · {storageStatus.branch})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={stage !== null}
                onClick={() => void handleCheckGitHub()}
                className="rounded-lg border border-white/20 bg-black/40 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/10 disabled:opacity-50"
              >
                Check Token
              </button>
              <button
                type="button"
                disabled={stage !== null || !storageStatus.configured}
                onClick={() => void handleSyncGitHubNow()}
                className="rounded-lg border border-emerald-400/40 bg-emerald-600/25 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-600/40 disabled:opacity-50"
              >
                Sync Now
              </button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-300">
            <span>
              Token:{' '}
              <strong className={storageStatus.configured ? 'text-emerald-300' : 'text-red-300'}>
                {storageStatus.configured ? 'Set' : 'MISSING'}
              </strong>
            </span>
            <span>
              State: <strong className="uppercase">{storageStatus.state}</strong>
            </span>
            {storageStatus.lastCommitSha && (
              <span>
                Last Commit: <strong className="font-mono-tech">{storageStatus.lastCommitSha}</strong>
              </span>
            )}
            {storageStatus.lastSyncedAt && (
              <span>Synced: {new Date(storageStatus.lastSyncedAt).toLocaleString()}</span>
            )}
            {storageStatus.restoredFromRemoteCount > 0 && (
              <span>Restored: {storageStatus.restoredFromRemoteCount} file(s)</span>
            )}
          </div>
          {(storageStatus.lastError || (storageAccess && !storageAccess.ok && storageAccess.error)) && (
            <div className="mt-2 flex items-start gap-1.5 rounded border border-red-500/40 bg-black/40 px-2.5 py-1.5 text-[11px] text-red-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span>{storageAccess && !storageAccess.ok ? storageAccess.error : storageStatus.lastError}</span>
            </div>
          )}
        </div>
      )}

      {/* Pending Draft Diff + Release Action */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4 space-y-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
            <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
            Pre-Publish Validation & Draft Preview
          </h4>

          {previewStats && (
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded border border-white/10 bg-black/30 p-2">
                <div className="text-zinc-500">Vehicles</div>
                <div className="font-semibold text-white">
                  {previewStats.liveStats.carsCount} → {previewStats.draftStats.carsCount}
                </div>
              </div>
              <div className="rounded border border-white/10 bg-black/30 p-2">
                <div className="text-zinc-500">Props</div>
                <div className="font-semibold text-white">
                  {previewStats.liveStats.propsCount} → {previewStats.draftStats.propsCount}
                </div>
              </div>
              <div className="rounded border border-white/10 bg-black/30 p-2">
                <div className="text-zinc-500">Placements</div>
                <div className="font-semibold text-white">
                  {previewStats.liveStats.placementsCount} → {previewStats.draftStats.placementsCount}
                </div>
              </div>
            </div>
          )}

          {validation && (
            <div className="space-y-1.5">
              {validation.checks.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="flex items-center gap-1.5 text-white shrink-0">
                    {c.status === 'pass' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    {c.status === 'warn' && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                    {c.status === 'fail' && <XCircle className="h-3.5 w-3.5 text-red-400" />}
                    {c.label}
                  </span>
                  <span className="text-zinc-400 text-right">{c.detail}</span>
                </div>
              ))}
              {validation.errors.length > 0 && (
                <div className="mt-2 space-y-1.5 rounded-lg border border-red-500/40 bg-red-950/35 p-2.5 text-[11px] text-red-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-red-200">
                      Blocking Errors ({validation.errors.length})
                    </span>
                    <button
                      type="button"
                      disabled={stage !== null}
                      onClick={() => void handleRepairMissing()}
                      className="rounded bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      Repair Missing Files
                    </button>
                  </div>
                  <ul className="space-y-1 text-[11px] text-red-100/95">
                    {validation.errors.map((err, i) => (
                      <li key={i}>• {err}</li>
                    ))}
                  </ul>
                </div>
              )}
              {validation.warnings.length > 0 && (
                <ul className="mt-2 space-y-1 rounded-lg border border-amber-500/35 bg-amber-950/25 p-2.5 text-[11px] text-amber-100">
                  {validation.warnings.map((w, i) => (
                    <li key={i}>⚠ {w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Publish Controls
          </h4>
          {status && status.pendingChanges.length > 0 ? (
            <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-100">
              {status.pendingChanges.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          ) : (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3 text-xs text-emerald-200">
              No pending draft differences detected. Everything matches {status?.currentVersionTag}.
            </div>
          )}

          <label className="block text-[11px] text-zinc-400">
            Release Notes (saved to version history)
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Updated Open World city buildings & AI traffic colors"
              className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
            />
          </label>

          {stage && (
            <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-950/30 px-3 py-2 text-xs text-sky-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {stage}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              disabled={stage !== null}
              onClick={() => void handleValidate()}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
            >
              Validate Draft
            </button>
            <button
              disabled={stage !== null || !status?.hasUnpublishedChanges}
              onClick={() => void handleDiscardDraft()}
              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Discard Draft
            </button>
            <button
              disabled={stage !== null || (validation !== null && !validation.ok)}
              onClick={() => void handlePublish()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-sky-600 px-4 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40"
            >
              <UploadCloud className="h-4 w-4" />
              PUBLISH TO ALL PLAYERS
            </button>
          </div>
        </div>
      </div>

      {/* Asset Download Status & Two-System Storage Separation */}
      <div className="rounded-xl border border-sky-500/25 bg-zinc-900/75 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
              <DownloadCloud className="h-3.5 w-3.5" />
              Asset Download Status &amp; Dual Storage Architecture
            </h4>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Central Admin database holds global maps, cars, props, traffic, and settings; each player&apos;s wallet, garage, and career progress stays strictly local on their own device.
            </p>
          </div>
          <button
            disabled={stage !== null || assetStatus.syncing}
            onClick={() => void handleSyncAssets()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
          >
            {assetStatus.syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            Verify &amp; Cache Live Assets
          </button>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-4 text-[11px]">
          <div className="rounded-lg border border-white/10 bg-black/35 p-2.5">
            <div className="text-zinc-500">Published Assets Cached</div>
            <div className="mt-0.5 font-mono-tech font-bold text-white">
              {assetStatus.cachedAssetsCount} / {assetStatus.totalPublishedAssets}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/35 p-2.5">
            <div className="text-zinc-500">Cached Asset Size</div>
            <div className="mt-0.5 font-mono-tech font-bold text-sky-300">
              {(assetStatus.totalCachedBytes / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/35 p-2.5">
            <div className="text-zinc-500">Sync State</div>
            <div
              className={`mt-0.5 font-bold ${
                assetStatus.failedCount > 0
                  ? 'text-rose-300'
                  : assetStatus.syncing
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              {assetStatus.syncing
                ? `Downloading (${assetStatus.pendingCount} left)`
                : assetStatus.failedCount > 0
                  ? `${assetStatus.failedCount} Failed`
                  : 'Up to Date'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/35 p-2.5">
            <div className="text-zinc-500">Player Save Isolation</div>
            <div className="mt-0.5 font-bold text-emerald-300">Strict Device-Local</div>
          </div>
        </div>
        {assetStatus.lastError && (
          <p className="text-[11px] text-rose-300">Last asset sync notice: {assetStatus.lastError}</p>
        )}
      </div>

      {/* Published Version History */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/75 p-4">
        <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
          <History className="h-3.5 w-3.5 text-amber-400" />
          Published Version History ({versions.length})
        </h4>
        <div className="mt-3 overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-zinc-950 text-zinc-400">
              <tr>
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2">Published</th>
                <th className="px-3 py-2">Author</th>
                <th className="px-3 py-2">Notes / Summary</th>
                <th className="px-3 py-2">Checksum</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 bg-black/30">
              {versions.map((v) => {
                const isLive = v.version === status?.currentVersion;
                return (
                  <tr key={v.version} className={isLive ? 'bg-emerald-950/20' : ''}>
                    <td className="px-3 py-2 font-mono-tech font-bold text-white">
                      {v.versionTag}{' '}
                      {isLive && (
                        <span className="ml-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-300">
                          LIVE
                        </span>
                      )}
                      {v.isRollback && (
                        <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] text-amber-300">
                          ROLLBACK
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-zinc-400">
                      {new Date(v.publishedAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-zinc-300">{v.publishedBy}</td>
                    <td className="px-3 py-2 text-zinc-200 max-w-xs">
                      <div className="font-medium">{v.notes}</div>
                      {v.summary.length > 0 && (
                        <div className="text-[10px] text-zinc-400 truncate">
                          {v.summary.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono-tech text-zinc-400">{v.checksum}</td>
                    <td className="px-3 py-2 text-right">
                      {!isLive && (
                        <button
                          disabled={stage !== null}
                          onClick={() => void handleRollback(v.version)}
                          className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                        >
                          <RotateCcw className="h-3 w-3" /> Rollback
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

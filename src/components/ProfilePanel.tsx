import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  CarFront,
  CheckCircle2,
  Clock,
  Compass,
  Database,
  Diamond,
  Download,
  Flag,
  Gauge,
  HardDrive,
  Loader2,
  PlusCircle,
  Star,
  Trophy,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { checkUsernameAvailability, claimUsername } from '../game/catalogClient';
import { OPEN_WORLD_LANDMARKS } from '../game/economy';
import {
  getPlayerStorageStatus,
  type LocalPlayerSlotSummary,
  subscribePlayerStorageStatus,
} from '../game/playerLocalStorage';
import {
  createNewLocalDriverProfile,
  exportPlayerBackupJsonString,
  listDevicePlayerProfiles,
  PlayerProfile,
  restorePlayerBackupFromJson,
  switchLocalDriverProfile,
  xpForNextLevel,
} from '../game/playerProfile';
import { USERNAME_MAX_LEN, normalizeUsernameKey, validateUsernameFormat } from '../game/usernameUtils';
import { formatRaceTime } from './RacingHud';

interface ProfilePanelProps {
  profile: PlayerProfile;
  ownedCarCount: number;
  onRename: (name: string) => void;
  onSwitchOrRestoreProfile?: (nextProfile: PlayerProfile) => void;
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'available'; name: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'saved'; name: string };

export function ProfilePanel({
  profile,
  ownedCarCount,
  onRename,
  onSwitchOrRestoreProfile,
}: ProfilePanelProps) {
  const [draftName, setDraftName] = useState(profile.playerName);
  const [checkState, setCheckState] = useState<CheckState>({ kind: 'idle' });
  const [submitting, setSubmitting] = useState(false);
  const [storageStatus, setStorageStatus] = useState(() => getPlayerStorageStatus());
  const [localSlots, setLocalSlots] = useState<LocalPlayerSlotSummary[]>([]);
  const [newDriverName, setNewDriverName] = useState('');
  const [storageBusy, setStorageBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSlots = async () => {
    const slots = await listDevicePlayerProfiles();
    setLocalSlots(slots);
  };

  useEffect(() => {
    void refreshSlots();
    const unsub = subscribePlayerStorageStatus(() => {
      setStorageStatus(getPlayerStorageStatus());
    });
    return unsub;
  }, [profile.playerKey]);

  useEffect(() => {
    setDraftName(profile.playerName);
  }, [profile.playerName]);

  const needed = xpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, needed)) * 100));
  const careerDone = profile.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length;
  const totalStars = Object.values(profile.careerRecords ?? {}).reduce(
    (sum, rec) => sum + (rec.stars || 0),
    0
  );
  const landmarksFound = profile.discoveredLandmarkIds?.length ?? 0;

  const trimmedChanged =
    normalizeUsernameKey(draftName) !== normalizeUsernameKey(profile.playerName);

  const handleCheckAvailability = async () => {
    if (checkState.kind === 'checking' || submitting) return;
    const local = validateUsernameFormat(draftName);
    if (!local.valid) {
      setCheckState({ kind: 'unavailable', message: local.error || 'Invalid username.' });
      return;
    }
    if (!trimmedChanged) {
      setCheckState({ kind: 'available', name: local.sanitized });
      return;
    }
    setCheckState({ kind: 'checking' });
    try {
      const res = await checkUsernameAvailability(local.sanitized, profile.playerKey);
      if (res.valid && res.available) {
        setDraftName(res.sanitized);
        setCheckState({ kind: 'available', name: res.sanitized });
      } else {
        setCheckState({
          kind: 'unavailable',
          message: res.error || 'That username is already taken.',
        });
      }
    } catch (err) {
      setCheckState({
        kind: 'unavailable',
        message: err instanceof Error ? err.message : 'Unable to reach server to verify username.',
      });
    }
  };

  const handleConfirmChange = async () => {
    if (submitting || !trimmedChanged) return;
    const local = validateUsernameFormat(draftName);
    if (!local.valid) {
      setCheckState({ kind: 'unavailable', message: local.error || 'Invalid username.' });
      return;
    }
    setSubmitting(true);
    try {
      const claimed = await claimUsername(profile.playerKey, local.sanitized);
      setDraftName(claimed.playerName);
      onRename(claimed.playerName);
      setCheckState({ kind: 'saved', name: claimed.playerName });
    } catch (err) {
      setCheckState({
        kind: 'unavailable',
        message: err instanceof Error ? err.message : 'Could not update username right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const stats = [
    { label: 'Total Races', value: String(profile.totalRaces), icon: Flag },
    { label: 'Wins', value: String(profile.wins), icon: Trophy },
    { label: 'Clean Races', value: String(profile.cleanRacesCount ?? 0), icon: Award },
    { label: 'Career Progress', value: `${careerDone}/100`, icon: Star },
    { label: 'Career Stars', value: `${totalStars}/300`, icon: Star },
    { label: 'Distance Driven', value: `${profile.distanceDrivenKm.toFixed(1)} km`, icon: Gauge },
    { label: 'Garage Cars', value: String(ownedCarCount), icon: CarFront },
    { label: 'World Landmarks', value: `${landmarksFound}/${OPEN_WORLD_LANDMARKS.length}`, icon: Compass },
    { label: 'Best Race Time', value: formatRaceTime(profile.bestRaceTimeMs), icon: Clock },
  ];

  return (
    <div className="mx-auto flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-zinc-950/94 shadow-2xl">
      <div className="border-b border-amber-500/15 px-6 py-4">
        <h2 className="font-display text-2xl font-bold tracking-wide text-amber-300">
          Driver Profile & Wallet
        </h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Unique driver identity, shared economy wallet, Career stats, and transaction ledger.
        </p>
      </div>

      <div className="track-scroll flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-amber-500/20 bg-zinc-900/70 p-4">
          <div className="min-w-[240px] flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                  Current Username
                </div>
                <div className="mt-0.5 flex items-center gap-2 font-display text-xl font-bold text-white">
                  <UserCheck className="h-4 w-4 text-emerald-400" />
                  <span>{profile.playerName}</span>
                </div>
              </div>
              <div className="rounded border border-white/10 bg-zinc-950/80 px-2.5 py-1">
                <div className="text-[9px] uppercase tracking-wider text-zinc-500">Account ID</div>
                <div className="font-mono-tech text-[11px] text-zinc-300">{profile.playerKey}</div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-white/10 pt-2.5">
              <label
                htmlFor="change-username-input"
                className="block text-[11px] uppercase tracking-wider text-zinc-400"
              >
                Change Username
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="change-username-input"
                  type="text"
                  maxLength={USERNAME_MAX_LEN}
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    if (checkState.kind !== 'idle') setCheckState({ kind: 'idle' });
                  }}
                  placeholder="Letters, numbers, _"
                  className="w-full max-w-[220px] rounded-lg border border-white/15 bg-zinc-950 px-3 py-1.5 font-display text-base font-bold text-white focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCheckAvailability()}
                  disabled={checkState.kind === 'checking' || submitting}
                  className="btn-feedback rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:opacity-50"
                >
                  {checkState.kind === 'checking' ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking
                    </span>
                  ) : (
                    'Check Availability'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmChange()}
                  disabled={submitting || !trimmedChanged}
                  className="btn-feedback rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/30 disabled:opacity-40"
                >
                  {submitting ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving
                    </span>
                  ) : (
                    'Confirm Change'
                  )}
                </button>
              </div>
              {checkState.kind === 'available' && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>&ldquo;{checkState.name}&rdquo; is available.</span>
                </p>
              )}
              {checkState.kind === 'saved' && (
                <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Username permanently updated to &ldquo;{checkState.name}&rdquo;.</span>
                </p>
              )}
              {checkState.kind === 'unavailable' && (
                <p className="flex items-center gap-1.5 text-xs text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>{checkState.message}</span>
                </p>
              )}
            </div>
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-bold text-amber-400">
              LVL {profile.level}
            </div>
            <div className="font-mono-tech text-xs text-zinc-400">
              {profile.xp} / {needed} XP
            </div>
            <div className="mt-1.5 h-2 w-40 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-gradient-to-r from-amber-600 to-yellow-300"
                style={{ width: `${xpPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Shared Wallet Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-amber-200">
              <Wallet className="h-3.5 w-3.5" /> Coins
            </div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-amber-300">
              {profile.credits.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase text-sky-200">
              <Diamond className="h-3.5 w-3.5" /> Diamonds
            </div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-sky-300">
              {profile.diamonds.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5">
            <div className="text-[10px] uppercase text-zinc-400">Total Earned</div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-emerald-300">
              {(profile.totalCoinsEarned ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5">
            <div className="text-[10px] uppercase text-zinc-400">Total Spent</div>
            <div className="mt-1 font-mono-tech text-xl font-bold text-red-300">
              {(profile.totalCoinsSpent ?? 0).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div
                key={s.label}
                className="rounded-xl border border-white/10 bg-zinc-900/65 p-3.5"
              >
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <Icon className="h-3.5 w-3.5 text-amber-400" />
                  {s.label}
                </div>
                <div className="mt-1.5 font-display text-xl font-bold text-white">
                  {s.value}
                </div>
              </div>
            );
          })}
        </div>

        {/* Transaction History */}
        <div className="rounded-xl border border-white/10 bg-zinc-900/55 p-4">
          <div className="mb-2 font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
            Wallet Transaction History
          </div>
          {(!profile.walletTransactions || profile.walletTransactions.length === 0) ? (
            <p className="text-xs text-zinc-500">No wallet transactions recorded yet.</p>
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto font-mono-tech text-[11px]">
              {profile.walletTransactions.slice(0, 25).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between border-b border-white/5 pb-1 last:border-0"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-zinc-200">{tx.label}</span>
                    <span className="ml-2 text-[10px] uppercase text-zinc-500">
                      {tx.source} · {new Date(tx.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                  <span className={tx.amount >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                    {tx.amount >= 0 ? '+' : ''}
                    {tx.amount.toLocaleString()} {tx.currency === 'diamonds' ? 'D' : 'C'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Device Local Storage, Multi-Driver Slots & Verified Backup / Restore */}
        <div className="rounded-xl border border-sky-500/25 bg-zinc-900/65 p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-sky-300">
                <Database className="h-3.5 w-3.5" />
                Device Local Storage &amp; Backups
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Your cars, coins, diamonds, upgrades, Career progress, and settings save strictly on this device (never uploaded to the central admin database).
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono-tech text-[10px] text-emerald-300">
              <HardDrive className="h-3 w-3" />
              {storageStatus.activeBackend === 'android_native'
                ? 'Android Persistent Storage'
                : storageStatus.activeBackend === 'indexeddb'
                  ? 'IndexedDB Local Engine'
                  : 'Local Storage Fallback'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-[11px]">
            <div className="rounded-lg border border-white/10 bg-zinc-950/75 p-2.5">
              <div className="text-zinc-500">Saved Profiles on Device</div>
              <div className="mt-0.5 font-mono-tech font-bold text-white">{Math.max(1, localSlots.length)}</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-zinc-950/75 p-2.5">
              <div className="text-zinc-500">Last Auto-Save</div>
              <div className="mt-0.5 font-mono-tech font-bold text-zinc-200">
                {storageStatus.lastSavedAt
                  ? new Date(storageStatus.lastSavedAt).toLocaleTimeString()
                  : 'Active'}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-zinc-950/75 p-2.5 col-span-2 sm:col-span-1">
              <div className="text-zinc-500">Persistence Lock</div>
              <div className="mt-0.5 font-mono-tech font-bold text-sky-300">
                {storageStatus.persistentGranted === true
                  ? 'Granted'
                  : storageStatus.persistentGranted === false
                    ? 'Standard Quota'
                    : 'Auto'}
              </div>
            </div>
          </div>

          {/* Manual Backup & Restore */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => {
                const json = exportPlayerBackupJsonString(profile);
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `dravyron-save-${profile.playerName.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
                a.click();
                URL.revokeObjectURL(url);
                setBackupNotice({
                  ok: true,
                  text: `Exported verified backup for "${profile.playerName}".`,
                });
              }}
              className="btn-feedback inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Download Backup (.json)
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setStorageBusy(true);
                try {
                  const text = await file.text();
                  const restored = await restorePlayerBackupFromJson(text);
                  if (!restored.ok) {
                    setBackupNotice({ ok: false, text: restored.error });
                  } else {
                    onSwitchOrRestoreProfile?.(restored.profile);
                    await refreshSlots();
                    setBackupNotice({
                      ok: true,
                      text: `Restored "${restored.profile.playerName}" (${restored.profile.credits.toLocaleString()} coins, ${restored.profile.ownedCarIds.length} cars) to this device.`,
                    });
                  }
                } finally {
                  setStorageBusy(false);
                }
              }}
            />
            <button
              type="button"
              disabled={storageBusy}
              onClick={() => restoreInputRef.current?.click()}
              className="btn-feedback inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Restore Backup (.json)
            </button>
          </div>

          {/* Multi-Driver Isolated Local Slots */}
          {onSwitchOrRestoreProfile && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                <Users className="h-3.5 w-3.5 text-amber-400" />
                Separate Driver Slots on This Device
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={USERNAME_MAX_LEN}
                  value={newDriverName}
                  onChange={(e) => setNewDriverName(e.target.value)}
                  placeholder="New driver name (optional)"
                  className="w-full max-w-[210px] rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={storageBusy}
                  onClick={async () => {
                    setStorageBusy(true);
                    try {
                      const created = await createNewLocalDriverProfile(newDriverName);
                      setNewDriverName('');
                      onSwitchOrRestoreProfile(created);
                      await refreshSlots();
                      setBackupNotice({
                        ok: true,
                        text: `Created isolated driver slot "${created.playerName}". Previous driver data remains untouched.`,
                      });
                    } finally {
                      setStorageBusy(false);
                    }
                  }}
                  className="btn-feedback inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Create Separate Player
                </button>
              </div>

              {localSlots.length > 0 && (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {localSlots.map((slot) => {
                    const isCurrent = slot.playerKey === profile.playerKey;
                    return (
                      <div
                        key={slot.playerKey}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                          isCurrent
                            ? 'border-amber-400/50 bg-amber-500/10'
                            : 'border-white/10 bg-zinc-950/75'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-bold text-white">
                            {slot.playerName}{' '}
                            {isCurrent && (
                              <span className="ml-1 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] text-emerald-300">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="font-mono-tech text-[10px] text-zinc-400">
                            LVL {slot.level} · {slot.credits.toLocaleString()} C · {slot.diamonds} D · {slot.careerCount}/100
                          </div>
                        </div>
                        {!isCurrent && (
                          <button
                            type="button"
                            disabled={storageBusy}
                            onClick={async () => {
                              setStorageBusy(true);
                              try {
                                const switched = await switchLocalDriverProfile(slot.playerKey);
                                if (switched) {
                                  onSwitchOrRestoreProfile(switched);
                                  setBackupNotice({
                                    ok: true,
                                    text: `Switched to "${switched.playerName}" without modifying other local profiles.`,
                                  });
                                }
                              } finally {
                                setStorageBusy(false);
                              }
                            }}
                            className="shrink-0 rounded border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                          >
                            Load
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {backupNotice && (
            <p
              className={`flex items-center gap-1.5 text-xs ${
                backupNotice.ok ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {backupNotice.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{backupNotice.text}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

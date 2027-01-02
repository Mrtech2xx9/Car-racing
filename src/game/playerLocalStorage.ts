import type { PlayerProfile } from './playerProfile';

export interface DravyronNativeStorageBridge {
  savePlayerData: (playerKey: string, jsonPayload: string) => Promise<{ ok: boolean; error?: string }>;
  loadPlayerData: (playerKey: string) => Promise<string | null>;
  setActivePlayerKey?: (playerKey: string) => Promise<void>;
  getActivePlayerKey?: () => Promise<string | null>;
  listPlayerKeys?: () => Promise<string[]>;
}

declare global {
  interface Window {
    DravyronNativeStorage?: DravyronNativeStorageBridge;
  }
}

export interface LocalPlayerSlotRecord {
  playerKey: string;
  playerName: string;
  savedAt: number;
  profile: PlayerProfile;
}

export interface LocalPlayerSlotSummary {
  playerKey: string;
  playerName: string;
  level: number;
  credits: number;
  diamonds: number;
  ownedCars: number;
  careerCount: number;
  savedAt: number;
  source: 'indexeddb' | 'local_storage' | 'android_native';
}

export interface PlayerStorageStatus {
  activeBackend: 'android_native' | 'indexeddb' | 'local_storage';
  indexedDbReady: boolean;
  androidNativeDetected: boolean;
  persistentGranted: boolean | null;
  lastSavedAt: number | null;
  lastSaveError: string | null;
  slotCount: number;
}

export interface PlayerBackupEnvelope {
  format: 'dravyron-player-backup-v1';
  exportedAt: number;
  playerKey: string;
  playerName: string;
  checksum: string;
  profile: PlayerProfile;
}

const IDB_NAME = 'dravyron-player-local-db';
const IDB_VERSION = 1;
const STORE_PROFILES = 'profiles';
const STORE_META = 'meta';

export const ACTIVE_PLAYER_LS_KEY = 'dravyron-active-player-key';
export const PLAYER_SLOT_LS_PREFIX = 'dravyron-player-slot:';
export const LEGACY_PROFILE_LS_KEY = 'urdr-player-profile-v2';

const listeners = new Set<() => void>();

let statusState: PlayerStorageStatus = {
  activeBackend:
    typeof window !== 'undefined' && typeof window.DravyronNativeStorage?.savePlayerData === 'function'
      ? 'android_native'
      : typeof indexedDB !== 'undefined'
        ? 'indexeddb'
        : 'local_storage',
  indexedDbReady: false,
  androidNativeDetected:
    typeof window !== 'undefined' && typeof window.DravyronNativeStorage?.savePlayerData === 'function',
  persistentGranted: null,
  lastSavedAt: null,
  lastSaveError: null,
  slotCount: 0,
};

function notifyStatus(): void {
  for (const l of listeners) {
    try {
      l();
    } catch {
      // ignore listener failures
    }
  }
}

export function subscribePlayerStorageStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPlayerStorageStatus(): PlayerStorageStatus {
  return { ...statusState };
}

export function isAndroidNativeStorageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.DravyronNativeStorage?.savePlayerData === 'function';
}

export async function requestPersistentDeviceStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (already) {
        statusState = { ...statusState, persistentGranted: true };
        notifyStatus();
        return true;
      }
      const granted = await navigator.storage.persist();
      statusState = { ...statusState, persistentGranted: granted };
      notifyStatus();
      return granted;
    }
  } catch {
    // ignore permission check failure
  }
  return null;
}

function openPlayerDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROFILES)) {
        db.createObjectStore(STORE_PROFILES, { keyPath: 'playerKey' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      statusState = {
        ...statusState,
        indexedDbReady: true,
        activeBackend: isAndroidNativeStorageAvailable() ? 'android_native' : 'indexeddb',
      };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open player IndexedDB'));
  });
}

function lsSlotKey(playerKey: string): string {
  return `${PLAYER_SLOT_LS_PREFIX}${playerKey}`;
}

export function computeProfileChecksum(profile: PlayerProfile): string {
  const canonical = JSON.stringify(profile);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function saveProfileToLocalMirrorSync(profile: PlayerProfile, savedAt = Date.now()): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const record: LocalPlayerSlotRecord = {
      playerKey: profile.playerKey,
      playerName: profile.playerName,
      savedAt,
      profile,
    };
    localStorage.setItem(lsSlotKey(profile.playerKey), JSON.stringify(record));
    localStorage.setItem(ACTIVE_PLAYER_LS_KEY, profile.playerKey);
    // Keep legacy key mirrored for older bootstrap code paths on the active player
    localStorage.setItem(LEGACY_PROFILE_LS_KEY, JSON.stringify(profile));
  } catch (err) {
    statusState = {
      ...statusState,
      lastSaveError: err instanceof Error ? err.message : 'Local storage quota exceeded.',
    };
    notifyStatus();
  }
}

export function loadActiveProfileFromLocalMirrorSync(): PlayerProfile | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const activeKey = localStorage.getItem(ACTIVE_PLAYER_LS_KEY);
    if (activeKey) {
      const slotRaw = localStorage.getItem(lsSlotKey(activeKey));
      if (slotRaw) {
        const parsed = JSON.parse(slotRaw) as Partial<LocalPlayerSlotRecord>;
        if (parsed.profile && typeof parsed.profile === 'object') {
          return parsed.profile;
        }
      }
    }
    const legacyRaw =
      localStorage.getItem(LEGACY_PROFILE_LS_KEY) || localStorage.getItem('urdr-player-profile-v1');
    if (legacyRaw) {
      return JSON.parse(legacyRaw) as PlayerProfile;
    }
  } catch {
    // fallback handled by caller
  }
  return null;
}

export async function writePlayerRecordToIdb(record: LocalPlayerSlotRecord): Promise<boolean> {
  try {
    const db = await openPlayerDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PROFILES, STORE_META], 'readwrite');
      tx.objectStore(STORE_PROFILES).put(record);
      tx.objectStore(STORE_META).put({ id: 'activePlayerKey', value: record.playerKey, updatedAt: record.savedAt });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
    const count = await countIdbPlayerSlots(db);
    db.close();
    statusState = {
      ...statusState,
      indexedDbReady: true,
      lastSavedAt: record.savedAt,
      lastSaveError: null,
      slotCount: count,
    };
    notifyStatus();
    return true;
  } catch (err) {
    statusState = {
      ...statusState,
      lastSaveError: err instanceof Error ? err.message : 'IndexedDB save failed.',
    };
    notifyStatus();
    return false;
  }
}

async function countIdbPlayerSlots(db: IDBDatabase): Promise<number> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROFILES, 'readonly');
      const req = tx.objectStore(STORE_PROFILES).count();
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

export async function readPlayerRecordFromIdb(playerKey?: string): Promise<LocalPlayerSlotRecord | null> {
  try {
    const db = await openPlayerDb();
    let targetKey = playerKey;
    if (!targetKey) {
      targetKey = await new Promise<string | undefined>((resolve) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).get('activePlayerKey');
        req.onsuccess = () => {
          const row = req.result as { value?: string } | undefined;
          resolve(typeof row?.value === 'string' ? row.value : undefined);
        };
        req.onerror = () => resolve(undefined);
      });
    }
    if (!targetKey) {
      const all = await new Promise<LocalPlayerSlotRecord[]>((resolve) => {
        const tx = db.transaction(STORE_PROFILES, 'readonly');
        const req = tx.objectStore(STORE_PROFILES).getAll();
        req.onsuccess = () => resolve((req.result as LocalPlayerSlotRecord[]) || []);
        req.onerror = () => resolve([]);
      });
      db.close();
      if (all.length === 0) return null;
      all.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      return all[0];
    }
    const rec = await new Promise<LocalPlayerSlotRecord | null>((resolve) => {
      const tx = db.transaction(STORE_PROFILES, 'readonly');
      const req = tx.objectStore(STORE_PROFILES).get(targetKey!);
      req.onsuccess = () => resolve((req.result as LocalPlayerSlotRecord) || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return rec;
  } catch {
    return null;
  }
}

export async function savePlayerToDevice(profile: PlayerProfile): Promise<{
  ok: boolean;
  savedAt: number;
  backend: PlayerStorageStatus['activeBackend'];
}> {
  const savedAt = Date.now();
  const record: LocalPlayerSlotRecord = {
    playerKey: profile.playerKey,
    playerName: profile.playerName,
    savedAt,
    profile,
  };

  // 1. Synchronous per-player mirror in localStorage
  saveProfileToLocalMirrorSync(profile, savedAt);

  // 2. Native Android persistent storage bridge when running inside Android APK wrapper
  let nativeOk = false;
  if (isAndroidNativeStorageAvailable()) {
    try {
      const res = await window.DravyronNativeStorage!.savePlayerData(
        profile.playerKey,
        JSON.stringify(record)
      );
      await window.DravyronNativeStorage!.setActivePlayerKey?.(profile.playerKey);
      nativeOk = Boolean(res?.ok);
    } catch (err) {
      statusState = {
        ...statusState,
        lastSaveError: err instanceof Error ? err.message : 'Android native save failed.',
      };
    }
  }

  // 3. Browser / WebView IndexedDB per-player store
  const idbOk = await writePlayerRecordToIdb(record);
  const backend: PlayerStorageStatus['activeBackend'] = nativeOk
    ? 'android_native'
    : idbOk
      ? 'indexeddb'
      : 'local_storage';
  statusState = {
    ...statusState,
    activeBackend: backend,
    lastSavedAt: savedAt,
  };
  notifyStatus();
  return { ok: nativeOk || idbOk, savedAt, backend };
}

export async function hydrateActivePlayerFromDevice(
  fallbackProfile: PlayerProfile
): Promise<{
  profile: PlayerProfile;
  savedAt: number;
  source: 'android_native' | 'indexeddb' | 'local_storage';
}> {
  void requestPersistentDeviceStorage();

  let bestRecord: LocalPlayerSlotRecord | null = null;
  let source: 'android_native' | 'indexeddb' | 'local_storage' = 'local_storage';

  // Check Android native persistent storage first if present
  if (isAndroidNativeStorageAvailable()) {
    try {
      const nativeActiveKey =
        (await window.DravyronNativeStorage!.getActivePlayerKey?.()) || fallbackProfile.playerKey;
      const raw = await window.DravyronNativeStorage!.loadPlayerData(nativeActiveKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalPlayerSlotRecord>;
        if (parsed.profile && typeof parsed.savedAt === 'number') {
          bestRecord = parsed as LocalPlayerSlotRecord;
          source = 'android_native';
        }
      }
    } catch {
      // fall through to IndexedDB
    }
  }

  // Check IndexedDB
  const idbRec = await readPlayerRecordFromIdb(
    (typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_PLAYER_LS_KEY) : null) ||
      undefined
  );
  if (idbRec && (!bestRecord || (idbRec.savedAt || 0) > (bestRecord.savedAt || 0))) {
    bestRecord = idbRec;
    source = 'indexeddb';
  }

  // Compare with localStorage per-player slot
  if (typeof localStorage !== 'undefined') {
    const lsActive = localStorage.getItem(ACTIVE_PLAYER_LS_KEY) || fallbackProfile.playerKey;
    const raw = localStorage.getItem(lsSlotKey(lsActive));
    if (raw) {
      try {
        const lsRec = JSON.parse(raw) as Partial<LocalPlayerSlotRecord>;
        if (lsRec.profile && (!bestRecord || (lsRec.savedAt || 0) > (bestRecord.savedAt || 0))) {
          bestRecord = lsRec as LocalPlayerSlotRecord;
          source = 'local_storage';
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  if (!bestRecord) {
    // First run on this device — persist initial profile cleanly into IndexedDB slot
    await savePlayerToDevice(fallbackProfile);
    return { profile: fallbackProfile, savedAt: Date.now(), source: 'indexeddb' };
  }

  // Ensure both IndexedDB and localStorage mirror stay synchronized for this playerKey
  saveProfileToLocalMirrorSync(bestRecord.profile, bestRecord.savedAt);
  if (source !== 'indexeddb') {
    await writePlayerRecordToIdb(bestRecord);
  }
  statusState = {
    ...statusState,
    activeBackend: isAndroidNativeStorageAvailable() ? 'android_native' : 'indexeddb',
    lastSavedAt: bestRecord.savedAt,
  };
  notifyStatus();
  return { profile: bestRecord.profile, savedAt: bestRecord.savedAt, source };
}

export async function listLocalPlayerSlots(): Promise<LocalPlayerSlotSummary[]> {
  const byKey = new Map<string, LocalPlayerSlotSummary>();

  // 1. Read localStorage per-player slots
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(PLAYER_SLOT_LS_PREFIX)) continue;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const rec = JSON.parse(raw) as Partial<LocalPlayerSlotRecord>;
        if (!rec.profile?.playerKey) continue;
        byKey.set(rec.profile.playerKey, {
          playerKey: rec.profile.playerKey,
          playerName: rec.profile.playerName,
          level: rec.profile.level ?? 1,
          credits: rec.profile.credits ?? 0,
          diamonds: rec.profile.diamonds ?? 0,
          ownedCars: Array.isArray(rec.profile.ownedCarIds) ? rec.profile.ownedCarIds.length : 0,
          careerCount: Array.isArray(rec.profile.completedCareerIds)
            ? rec.profile.completedCareerIds.filter((c) => c.startsWith('career-lv-')).length
            : 0,
          savedAt: rec.savedAt || 0,
          source: 'local_storage',
        });
      } catch {
        // ignore corrupt slot
      }
    }
  }

  // 2. Read IndexedDB slots (authoritative in browser)
  try {
    const db = await openPlayerDb();
    const records = await new Promise<LocalPlayerSlotRecord[]>((resolve) => {
      const tx = db.transaction(STORE_PROFILES, 'readonly');
      const req = tx.objectStore(STORE_PROFILES).getAll();
      req.onsuccess = () => resolve((req.result as LocalPlayerSlotRecord[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    for (const rec of records) {
      if (!rec.profile?.playerKey) continue;
      const existing = byKey.get(rec.profile.playerKey);
      if (!existing || (rec.savedAt || 0) >= existing.savedAt) {
        byKey.set(rec.profile.playerKey, {
          playerKey: rec.profile.playerKey,
          playerName: rec.profile.playerName,
          level: rec.profile.level ?? 1,
          credits: rec.profile.credits ?? 0,
          diamonds: rec.profile.diamonds ?? 0,
          ownedCars: Array.isArray(rec.profile.ownedCarIds) ? rec.profile.ownedCarIds.length : 0,
          careerCount: Array.isArray(rec.profile.completedCareerIds)
            ? rec.profile.completedCareerIds.filter((c) => c.startsWith('career-lv-')).length
            : 0,
          savedAt: rec.savedAt || 0,
          source: 'indexeddb',
        });
      }
    }
  } catch {
    // ignore IndexedDB error
  }

  const list = Array.from(byKey.values()).sort((a, b) => b.savedAt - a.savedAt);
  statusState = { ...statusState, slotCount: list.length };
  return list;
}

export async function switchActiveLocalPlayerSlot(
  targetPlayerKey: string
): Promise<LocalPlayerSlotRecord | null> {
  if (!targetPlayerKey) return null;
  let rec = await readPlayerRecordFromIdb(targetPlayerKey);

  if (!rec && isAndroidNativeStorageAvailable()) {
    try {
      const raw = await window.DravyronNativeStorage!.loadPlayerData(targetPlayerKey);
      if (raw) rec = JSON.parse(raw) as LocalPlayerSlotRecord;
    } catch {
      // ignore
    }
  }

  if (!rec && typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(lsSlotKey(targetPlayerKey));
    if (raw) {
      try {
        rec = JSON.parse(raw) as LocalPlayerSlotRecord;
      } catch {
        // ignore
      }
    }
  }

  if (!rec || !rec.profile) return null;

  // Point active slot to targetPlayerKey WITHOUT altering any other player's slot
  saveProfileToLocalMirrorSync(rec.profile, rec.savedAt);
  await writePlayerRecordToIdb(rec);
  if (isAndroidNativeStorageAvailable()) {
    await window.DravyronNativeStorage!.setActivePlayerKey?.(targetPlayerKey);
  }
  return rec;
}

export function createPlayerBackupEnvelope(profile: PlayerProfile): PlayerBackupEnvelope {
  return {
    format: 'dravyron-player-backup-v1',
    exportedAt: Date.now(),
    playerKey: profile.playerKey,
    playerName: profile.playerName,
    checksum: computeProfileChecksum(profile),
    profile,
  };
}

export function parseAndVerifyPlayerBackup(rawJson: string): {
  ok: true;
  envelope: PlayerBackupEnvelope;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid backup file structure.' };
  }
  const env = parsed as Partial<PlayerBackupEnvelope>;
  if (env.format !== 'dravyron-player-backup-v1' || !env.profile || typeof env.profile !== 'object') {
    return { ok: false, error: 'Unsupported or damaged DRAVYRON player backup file.' };
  }
  if (typeof env.profile.playerKey !== 'string' || env.profile.playerKey.length < 4) {
    return { ok: false, error: 'Backup file is missing valid player identity key.' };
  }
  const expectedChecksum = computeProfileChecksum(env.profile);
  if (env.checksum !== expectedChecksum) {
    return {
      ok: false,
      error: 'Backup integrity check failed (file was modified or corrupted).',
    };
  }
  return { ok: true, envelope: env as PlayerBackupEnvelope };
}

import { CatalogResponse } from './types';

export interface CachedAssetEntry {
  cacheKey: string;
  url: string;
  kind: 'car' | 'map' | 'prop';
  assetId: string;
  label: string;
  versionTag: string;
  fileHash?: string;
  byteLength: number;
  mimeType: string;
  blob: Blob;
  cachedAt: number;
}

export interface AssetDownloadStatus {
  publishedVersion: number;
  publishedVersionTag: string;
  totalPublishedAssets: number;
  cachedAssetsCount: number;
  pendingCount: number;
  downloadedThisSync: number;
  failedCount: number;
  totalCachedBytes: number;
  syncing: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
}

const ASSET_IDB_NAME = 'dravyron-global-asset-cache-db';
const ASSET_IDB_VERSION = 1;
const STORE_ASSETS = 'published_assets';
const STORE_SYNC_META = 'sync_meta';

const objectUrlCache = new Map<string, string>();
const listeners = new Set<() => void>();

let assetStatus: AssetDownloadStatus = {
  publishedVersion: 0,
  publishedVersionTag: 'v0',
  totalPublishedAssets: 0,
  cachedAssetsCount: 0,
  pendingCount: 0,
  downloadedThisSync: 0,
  failedCount: 0,
  totalCachedBytes: 0,
  syncing: false,
  lastSyncedAt: null,
  lastError: null,
};

function notify(): void {
  for (const l of listeners) {
    try {
      l();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeAssetDownloadStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAssetDownloadStatus(): AssetDownloadStatus {
  return { ...assetStatus };
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(ASSET_IDB_NAME, ASSET_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_META)) {
        db.createObjectStore(STORE_SYNC_META, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open global asset cache'));
  });
}

function makeAssetCacheKey(url: string, fileHash?: string): string {
  return `${url}::${fileHash || 'latest'}`;
}

export async function readCachedAssetMetadata(): Promise<{
  keys: Set<string>;
  totalBytes: number;
  count: number;
}> {
  const keys = new Set<string>();
  let totalBytes = 0;
  try {
    const db = await openAssetDb();
    const all = await new Promise<Array<Pick<CachedAssetEntry, 'cacheKey' | 'byteLength'>>>((resolve) => {
      const tx = db.transaction(STORE_ASSETS, 'readonly');
      const req = tx.objectStore(STORE_ASSETS).getAll();
      req.onsuccess = () => resolve((req.result as CachedAssetEntry[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    for (const item of all) {
      if (item?.cacheKey) {
        keys.add(item.cacheKey);
        totalBytes += Number(item.byteLength) || 0;
      }
    }
    return { keys, totalBytes, count: keys.size };
  } catch {
    return { keys, totalBytes: 0, count: 0 };
  }
}

export async function getCachedAssetBlobUrl(url: string, fileHash?: string): Promise<string | null> {
  if (!url || !url.startsWith('/')) return null;
  const cacheKey = makeAssetCacheKey(url, fileHash);
  const existingMem = objectUrlCache.get(cacheKey);
  if (existingMem) return existingMem;

  try {
    const db = await openAssetDb();
    const entry = await new Promise<CachedAssetEntry | undefined>((resolve) => {
      const tx = db.transaction(STORE_ASSETS, 'readonly');
      const req = tx.objectStore(STORE_ASSETS).get(cacheKey);
      req.onsuccess = () => resolve(req.result as CachedAssetEntry | undefined);
      req.onerror = () => resolve(undefined);
    });
    db.close();
    if (entry?.blob && entry.blob.size > 0 && typeof URL !== 'undefined' && URL.createObjectURL) {
      const objUrl = URL.createObjectURL(entry.blob);
      objectUrlCache.set(cacheKey, objUrl);
      return objUrl;
    }
  } catch {
    // fallback to network URL
  }
  return null;
}

/**
 * Downloads and caches newly published global assets (cars, maps, props) into a dedicated
 * IndexedDB database (`dravyron-global-asset-cache-db`) completely separate from player saves.
 */
export async function syncPublishedGlobalAssets(catalog: CatalogResponse): Promise<AssetDownloadStatus> {
  const version = catalog.publishMeta?.version ?? 1;
  const versionTag = catalog.publishMeta?.versionTag ?? `v${version}`;

  const targets: Array<{
    kind: 'car' | 'map' | 'prop';
    assetId: string;
    label: string;
    url: string;
    fileHash?: string;
  }> = [];

  for (const c of catalog.cars || []) {
    if (c.url && c.url.startsWith('/')) {
      targets.push({ kind: 'car', assetId: c.id, label: c.name, url: c.url, fileHash: c.fileHash });
    }
  }
  for (const m of catalog.maps || []) {
    if (m.url && m.url.startsWith('/')) {
      targets.push({ kind: 'map', assetId: m.id, label: m.name, url: m.url, fileHash: String(m.fileSize || versionTag) });
    }
  }
  for (const p of catalog.props || []) {
    if (p.url && p.url.startsWith('/')) {
      targets.push({ kind: 'prop', assetId: p.id, label: p.name, url: p.url, fileHash: String(p.fileSize || versionTag) });
    }
  }

  const existingMeta = await readCachedAssetMetadata();
  const missing = targets.filter((t) => !existingMeta.keys.has(makeAssetCacheKey(t.url, t.fileHash)));

  assetStatus = {
    publishedVersion: version,
    publishedVersionTag: versionTag,
    totalPublishedAssets: targets.length,
    cachedAssetsCount: targets.length - missing.length,
    pendingCount: missing.length,
    downloadedThisSync: 0,
    failedCount: 0,
    totalCachedBytes: existingMeta.totalBytes,
    syncing: missing.length > 0,
    lastSyncedAt: assetStatus.lastSyncedAt,
    lastError: null,
  };
  notify();

  if (missing.length === 0 || typeof indexedDB === 'undefined') {
    assetStatus = {
      ...assetStatus,
      syncing: false,
      lastSyncedAt: Date.now(),
    };
    notify();
    return { ...assetStatus };
  }

  let downloaded = 0;
  let failed = 0;
  let bytesAdded = 0;
  let lastErr: string | null = null;

  for (const item of missing) {
    const cacheKey = makeAssetCacheKey(item.url, item.fileHash);
    try {
      const resp = await fetch(item.url);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} for ${item.label}`);
      }
      const blob = await resp.blob();
      if (!blob || blob.size === 0) {
        throw new Error(`Empty asset response for ${item.label}`);
      }
      const db = await openAssetDb();
      const entry: CachedAssetEntry = {
        cacheKey,
        url: item.url,
        kind: item.kind,
        assetId: item.assetId,
        label: item.label,
        versionTag,
        fileHash: item.fileHash,
        byteLength: blob.size,
        mimeType: blob.type || 'model/gltf-binary',
        blob,
        cachedAt: Date.now(),
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_ASSETS, STORE_SYNC_META], 'readwrite');
        tx.objectStore(STORE_ASSETS).put(entry);
        tx.objectStore(STORE_SYNC_META).put({
          id: 'lastGlobalSync',
          version,
          versionTag,
          syncedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB asset write failed'));
      });
      db.close();
      downloaded++;
      bytesAdded += blob.size;
    } catch (err) {
      failed++;
      lastErr = err instanceof Error ? err.message : 'Asset download failed.';
    }

    assetStatus = {
      ...assetStatus,
      cachedAssetsCount: targets.length - missing.length + downloaded,
      pendingCount: Math.max(0, missing.length - downloaded - failed),
      downloadedThisSync: downloaded,
      failedCount: failed,
      totalCachedBytes: existingMeta.totalBytes + bytesAdded,
      lastError: lastErr,
    };
    notify();
  }

  assetStatus = {
    ...assetStatus,
    syncing: false,
    lastSyncedAt: Date.now(),
  };
  notify();
  return { ...assetStatus };
}

import { createModelTrackDefinition } from './trackImporter';
import { BiomeId, TrackDefinition } from './types';

const DB_NAME = 'apex-circuit-maps-db';
const DB_VERSION = 1;
const STORE_NAME = 'maps';

export interface StoredMapRecord {
  id: string;
  name: string;
  biome: BiomeId;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  modelScale: number;
  sourceLabel: string;
  blob: Blob;
  createdAt: number;
}

function openMapDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Browser storage unavailable.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open map storage.'));
  });
}

export async function saveStoredMap(record: StoredMapRecord): Promise<void> {
  try {
    const db = await openMapDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal: map still works for current session via blob URL
  }
}

export async function loadStoredMaps(): Promise<TrackDefinition[]> {
  try {
    const db = await openMapDb();
    const records = await new Promise<StoredMapRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredMapRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    records.sort((a, b) => b.createdAt - a.createdAt);
    return records.map((r) => {
      const blobUrl = URL.createObjectURL(r.blob);
      const def = createModelTrackDefinition({
        name: r.name,
        modelUrl: blobUrl,
        format: r.format,
        biome: r.biome,
        scale: r.modelScale,
        sourceLabel: r.sourceLabel,
      });
      return {
        ...def,
        id: r.id,
      };
    });
  } catch {
    return [];
  }
}

export async function updateStoredMapOptions(
  id: string,
  patch: { biome?: BiomeId; modelScale?: number }
): Promise<void> {
  try {
    const db = await openMapDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredMapRecord | undefined;
        if (existing) {
          if (patch.biome !== undefined) existing.biome = patch.biome;
          if (patch.modelScale !== undefined) existing.modelScale = patch.modelScale;
          store.put(existing);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage update errors
  }
}

export async function deleteStoredMap(id: string): Promise<void> {
  try {
    const db = await openMapDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore deletion errors
  }
}

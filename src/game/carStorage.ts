import { CarModelSpec } from './types';

const DB_NAME = 'apex-circuit-cars-db';
const DB_VERSION = 1;
const STORE_NAME = 'cars';

export interface StoredCarRecord {
  id: string;
  name: string;
  category: string;
  sourceLabel: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  yawOffsetDeg: number;
  scale: number;
  blob: Blob;
  createdAt: number;
}

function openCarDb(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error || new Error('Failed to open car storage.'));
  });
}

export async function saveStoredCar(record: StoredCarRecord): Promise<void> {
  try {
    const db = await openCarDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal: car still works for the current session via blob URL
  }
}

export async function loadStoredCars(): Promise<Array<CarModelSpec & { url: string }>> {
  try {
    const db = await openCarDb();
    const records = await new Promise<StoredCarRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredCarRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    records.sort((a, b) => b.createdAt - a.createdAt);
    return records.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      sourceLabel: r.sourceLabel,
      format: r.format,
      yawOffsetDeg: r.yawOffsetDeg,
      scale: r.scale,
      url: URL.createObjectURL(r.blob),
      needsDraco: true,
    }));
  } catch {
    return [];
  }
}

export async function updateStoredCarTransform(
  id: string,
  yawOffsetDeg: number,
  scale: number
): Promise<void> {
  try {
    const db = await openCarDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredCarRecord | undefined;
        if (existing) {
          existing.yawOffsetDeg = yawOffsetDeg;
          existing.scale = scale;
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

export async function deleteStoredCar(id: string): Promise<void> {
  try {
    const db = await openCarDb();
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

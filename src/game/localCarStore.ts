import { CarModelSpec } from './types';

export interface LocalStoredCar {
  spec: CarModelSpec;
  blob: Blob;
  createdAt: number;
}

const DB_NAME = 'real-drive-racing-db';
const DB_VERSION = 1;
const STORE_NAME = 'imported_cars';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

const activeObjectUrls = new Map<string, string>();

export function revokeLocalCarUrls(): void {
  for (const url of activeObjectUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls.clear();
}

export async function listLocalCars(): Promise<CarModelSpec[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as Array<{ id: string; spec: CarModelSpec; blob: Blob }>;
        const specs = rows.map((row) => {
          let url = activeObjectUrls.get(row.id);
          if (!url) {
            url = URL.createObjectURL(row.blob);
            activeObjectUrls.set(row.id, url);
          }
          return {
            ...row.spec,
            id: row.id,
            url,
            localIdb: true,
          };
        });
        resolve(specs);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLocalCar(
  file: File,
  overrides?: Partial<CarModelSpec>
): Promise<CarModelSpec> {
  const ext = (file.name.split('.').pop() || 'glb').toLowerCase();
  const format: CarModelSpec['format'] =
    ext === 'gltf' ? 'gltf' : ext === 'obj' ? 'obj' : ext === 'stl' ? 'stl' : 'glb';
  const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const cleanName =
    overrides?.name ||
    file.name
      .replace(/\.(glb|gltf|obj|stl)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() ||
    'Imported GLB Car';

  const spec: CarModelSpec = {
    id,
    name: cleanName,
    category: overrides?.category || 'Imported GLB Cars',
    sourceLabel: `Local GLB (${file.name})`,
    format,
    yawOffsetDeg: overrides?.yawOffsetDeg ?? 0,
    scale: overrides?.scale ?? 1,
    defaultColor: overrides?.defaultColor || '#d4af37',
    topSpeed: overrides?.topSpeed ?? 8,
    acceleration: overrides?.acceleration ?? 8,
    handling: overrides?.handling ?? 8,
    braking: overrides?.braking ?? 8,
    weightKg: overrides?.weightKg ?? 1380,
    powerHp: overrides?.powerHp ?? 560,
    fileSize: file.size,
    localIdb: true,
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      id,
      spec,
      blob: file,
      createdAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const url = URL.createObjectURL(file);
  activeObjectUrls.set(id, url);
  return { ...spec, url };
}

export async function renameLocalCar(id: string, newName: string): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const row = getReq.result as { id: string; spec: CarModelSpec; blob: Blob; createdAt: number } | undefined;
      if (!row) {
        resolve();
        return;
      }
      row.spec = { ...row.spec, name: trimmed };
      store.put(row);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteLocalCar(id: string): Promise<void> {
  const existingUrl = activeObjectUrls.get(id);
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
    activeObjectUrls.delete(id);
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDefaultProfile,
  restorePlayerBackupFromJson,
  exportPlayerBackupJsonString,
  PlayerProfile,
} from './playerProfile';
import {
  hydrateActivePlayerFromDevice,
  listLocalPlayerSlots,
  loadActiveProfileFromLocalMirrorSync,
  savePlayerToDevice,
  switchActiveLocalPlayerSlot,
} from './playerLocalStorage';
import { getAssetDownloadStatus, syncPublishedGlobalAssets } from './globalAssetCache';
import { CatalogResponse, DEFAULT_GAME_SETTINGS } from './types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

/** Lightweight spec-compliant IndexedDB mock for Node/Vitest isolation tests */
function createMockIndexedDb() {
  const dbs = new Map<string, Map<string, Map<string, unknown>>>();

  function getStores(dbName: string) {
    let db = dbs.get(dbName);
    if (!db) {
      db = new Map();
      dbs.set(dbName, db);
    }
    return db;
  }

  return {
    open(dbName: string) {
      const storesMap = getStores(dbName);
      const req: Record<string, unknown> = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      const dbObj = {
        objectStoreNames: {
          contains: (name: string) => storesMap.has(name),
        },
        createObjectStore: (name: string) => {
          if (!storesMap.has(name)) storesMap.set(name, new Map());
          return {};
        },
        transaction: (storeNames: string | string[]) => {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            objectStore: (name: string) => {
              if (!names.includes(name) && !storesMap.has(name)) {
                storesMap.set(name, new Map());
              }
              const store = storesMap.get(name) || new Map<string, unknown>();
              storesMap.set(name, store);
              return {
                put: (val: Record<string, unknown>) => {
                  const key = String(val.playerKey ?? val.id ?? val.cacheKey ?? '');
                  store.set(key, val);
                  queueMicrotask(() => {
                    if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                  });
                },
                get: (key: string) => {
                  const getReq: Record<string, unknown> = { result: store.get(key), onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    if (typeof getReq.onsuccess === 'function') (getReq.onsuccess as () => void)();
                    if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                  });
                  return getReq;
                },
                getAll: () => {
                  const allReq: Record<string, unknown> = {
                    result: Array.from(store.values()),
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    if (typeof allReq.onsuccess === 'function') (allReq.onsuccess as () => void)();
                  });
                  return allReq;
                },
                count: () => {
                  const cntReq: Record<string, unknown> = {
                    result: store.size,
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    if (typeof cntReq.onsuccess === 'function') (cntReq.onsuccess as () => void)();
                  });
                  return cntReq;
                },
              };
            },
          };
          return tx;
        },
        close: () => {},
      };
      req.result = dbObj;
      queueMicrotask(() => {
        if (typeof req.onupgradeneeded === 'function') (req.onupgradeneeded as () => void)();
        if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
      });
      return req;
    },
  };
}

describe('Dual Storage Architecture — Player Local Isolation vs Global Admin Updates', () => {
  const origLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const origIndexedDb = (globalThis as { indexedDB?: unknown }).indexedDB;
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = createMemoryStorage();
    (globalThis as { indexedDB?: unknown }).indexedDB = createMockIndexedDb();
    (globalThis as { window?: unknown }).window = {};
  });

  afterEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = origLocalStorage;
    (globalThis as { indexedDB?: unknown }).indexedDB = origIndexedDb;
    (globalThis as { window?: unknown }).window = origWindow;
    globalThis.fetch = origFetch;
  });

  it('keeps Player A and Player B personal progress strictly isolated across saves, switches, and reloads', async () => {
    const playerA: PlayerProfile = {
      ...getDefaultProfile(),
      playerKey: 'player-a-slot-1111',
      playerName: 'RacerAlpha',
      credits: 48500,
      diamonds: 340,
      ownedCarIds: ['car-starter', 'car-gt3-pro'],
      completedCareerIds: ['career-lv-1', 'career-lv-2', 'career-lv-3'],
      selectedCarId: 'car-gt3-pro',
    };

    const playerB: PlayerProfile = {
      ...getDefaultProfile(),
      playerKey: 'player-b-slot-2222',
      playerName: 'RacerBeta',
      credits: 9200,
      diamonds: 45,
      ownedCarIds: ['car-starter'],
      completedCareerIds: ['career-lv-1'],
      selectedCarId: 'car-starter',
    };

    // Player A saves progress locally
    await savePlayerToDevice(playerA);
    // Player B saves different progress locally on same device
    await savePlayerToDevice(playerB);

    const slots = await listLocalPlayerSlots();
    expect(slots).toHaveLength(2);
    expect(slots.find((s) => s.playerKey === playerA.playerKey)?.credits).toBe(48500);
    expect(slots.find((s) => s.playerKey === playerB.playerKey)?.credits).toBe(9200);

    // Reloading active slot (Player B) preserves Player B
    const activeAfterSave = loadActiveProfileFromLocalMirrorSync();
    expect(activeAfterSave?.playerKey).toBe(playerB.playerKey);
    expect(activeAfterSave?.credits).toBe(9200);

    // Switch back to Player A -> Player A still has 100% intact data
    const loadedA = await switchActiveLocalPlayerSlot(playerA.playerKey);
    expect(loadedA?.profile.credits).toBe(48500);
    expect(loadedA?.profile.diamonds).toBe(340);
    expect(loadedA?.profile.ownedCarIds).toEqual(['car-starter', 'car-gt3-pro']);
    expect(loadedA?.profile.completedCareerIds).toEqual(['career-lv-1', 'career-lv-2', 'career-lv-3']);

    // Simulate full page refresh hydration -> restores Player A without touching Player B
    const hydrated = await hydrateActivePlayerFromDevice(getDefaultProfile());
    expect(hydrated.profile.playerKey).toBe(playerA.playerKey);
    expect(hydrated.profile.credits).toBe(48500);

    // Player B remains intact in IndexedDB
    const checkB = await switchActiveLocalPlayerSlot(playerB.playerKey);
    expect(checkB?.profile.credits).toBe(9200);
    expect(checkB?.profile.ownedCarIds).toEqual(['car-starter']);
  });

  it('supports Android persistent storage bridge when running in Android APK wrapper', async () => {
    const androidStore = new Map<string, string>();
    let activeKey: string | null = null;
    (globalThis as { window?: unknown }).window = {
      DravyronNativeStorage: {
        savePlayerData: vi.fn(async (key: string, json: string) => {
          androidStore.set(key, json);
          return { ok: true };
        }),
        loadPlayerData: vi.fn(async (key: string) => androidStore.get(key) ?? null),
        setActivePlayerKey: vi.fn(async (key: string) => {
          activeKey = key;
        }),
        getActivePlayerKey: vi.fn(async () => activeKey),
      },
    };

    const androidPlayer: PlayerProfile = {
      ...getDefaultProfile(),
      playerKey: 'android-driver-777',
      playerName: 'ApkDriver',
      credits: 77700,
      diamonds: 500,
    };

    const res = await savePlayerToDevice(androidPlayer);
    expect(res.ok).toBe(true);
    expect(res.backend).toBe('android_native');
    expect(androidStore.has('android-driver-777')).toBe(true);
  });

  it('exports verified JSON backups, restores safely, and rejects tampered backups', async () => {
    const original: PlayerProfile = {
      ...getDefaultProfile(),
      playerKey: 'backup-driver-999',
      playerName: 'BackupPro',
      credits: 65000,
      diamonds: 210,
      ownedCarIds: ['car-1', 'car-2', 'car-3'],
    };

    const backupText = exportPlayerBackupJsonString(original);

    // Tamper credits in backup JSON -> must be rejected by checksum check
    const tamperedText = backupText.replace('65000', '99999999');
    const tamperedRes = await restorePlayerBackupFromJson(tamperedText);
    expect(tamperedRes.ok).toBe(false);

    // Valid backup restores cleanly
    const validRes = await restorePlayerBackupFromJson(backupText);
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.profile.credits).toBe(65000);
      expect(validRes.profile.diamonds).toBe(210);
      expect(validRes.profile.ownedCarIds).toHaveLength(3);
    }
  });

  it('downloads and caches newly published global assets without altering player local progress', async () => {
    const player: PlayerProfile = {
      ...getDefaultProfile(),
      playerKey: 'player-preserved-123',
      playerName: 'PreservedDriver',
      credits: 33333,
      completedCareerIds: ['career-lv-1', 'career-lv-2'],
    };
    await savePlayerToDevice(player);

    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob([`binary-glb-for-${url}`], { type: 'model/gltf-binary' }),
    })) as unknown as typeof fetch;

    const publishedCatalog: CatalogResponse = {
      cars: [
        {
          id: 'car-pub-v2',
          name: 'Hyperion V2',
          category: 'Hypercar',
          sourceLabel: 'hyperion.glb',
          url: '/assets/cars/hyperion.glb',
          format: 'glb',
          fileName: 'hyperion.glb',
          fileSize: 245000,
          defaultColor: '#e11d2a',
          topSpeed: 9,
          acceleration: 9,
          handling: 8,
          yawOffsetDeg: 0,
          scale: 1,
          fileHash: 'hash-car-v2',
          published: true,
          createdAt: Date.now(),
        },
      ],
      maps: [
        {
          id: 'map-pub-v2',
          name: 'Neon Bay',
          sourceLabel: 'neon_bay.glb',
          url: '/assets/maps/neon_bay.glb',
          format: 'glb',
          fileName: 'neon_bay.glb',
          fileSize: 812000,
          biome: 'metro',
          modelScale: 1,
          published: true,
          createdAt: Date.now(),
        },
      ],
      props: [
        {
          id: 'prop-tree-v2',
          name: 'Palm Tree',
          kind: 'tree',
          sourceLabel: 'palm.glb',
          url: '/assets/props/palm.glb',
          format: 'glb',
          fileName: 'palm.glb',
          fileSize: 54000,
          scale: 1,
          yawOffsetDeg: 0,
          published: true,
          createdAt: Date.now(),
        },
      ],
      banners: [],
      settings: DEFAULT_GAME_SETTINGS,
      publishMeta: {
        version: 2,
        versionTag: 'v2',
        publishedAt: Date.now(),
        publishedBy: 'admin',
        checksum: 'abc123def456',
      },
    };

    const syncRes = await syncPublishedGlobalAssets(publishedCatalog);
    expect(syncRes.publishedVersionTag).toBe('v2');
    expect(syncRes.totalPublishedAssets).toBe(3);
    expect(syncRes.cachedAssetsCount).toBe(3);
    expect(syncRes.failedCount).toBe(0);
    expect(getAssetDownloadStatus().cachedAssetsCount).toBe(3);

    // Verify player's personal coins and career progress are completely untouched after global update
    const afterUpdate = await switchActiveLocalPlayerSlot(player.playerKey);
    expect(afterUpdate?.profile.credits).toBe(33333);
    expect(afterUpdate?.profile.completedCareerIds).toEqual(['career-lv-1', 'career-lv-2']);
  });
});

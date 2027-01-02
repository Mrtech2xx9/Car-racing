import { createModelTrackDefinition } from './trackImporter';
import {
  AdGenuineStats,
  AdminAuditLog,
  AdminRole,
  AdminUserPublic,
  BackupRecord,
  BannerItem,
  BiomeId,
  CarModelSpec,
  CarOwnershipMode,
  CareerLevelOverride,
  CatalogResponse,
  EconomyConfig,
  EnvPropKind,
  GameSettings,
  GlobalAdConfig,
  NewsItem,
  OpenWorldRoadCorridor,
  OpenWorldState,
  PlayerDirectoryEntry,
  PublishStatusSummary,
  PublishValidationResult,
  PublishedVersionMeta,
  ServerCarItem,
  ServerMapItem,
  ServerPropItem,
  ShopItem,
  SupportTicket,
  TrackDefinition,
  TrafficConfig,
  WeatherOverrideConfig,
  WorldDistributionConfig,
  WorldLayoutBackupMeta,
  WorldPlacement,
  ZipImportRecord,
} from './types';
import type {
  CarUpgradeConfig,
  UpgradePartKey,
  UpgradeProgressionPolicy,
} from './upgradeProgression';

export interface AdminStatus {
  configured: boolean;
  usesEnvSecret: boolean;
  authenticated: boolean;
  username?: string | null;
  role?: AdminRole | null;
  permissions?: string[];
}

export function serverCarToSpec(c: ServerCarItem): CarModelSpec {
  return {
    id: c.id,
    name: c.name,
    category: c.category,
    sourceLabel: c.sourceLabel,
    url: c.url,
    format: c.format,
    yawOffsetDeg: c.yawOffsetDeg,
    scale: c.scale,
    needsDraco: true,
    defaultColor: c.defaultColor,
    topSpeed: c.topSpeed,
    acceleration: c.acceleration,
    handling: c.handling,
    braking: c.braking,
    powerHp: c.powerHp,
    torqueNm: c.torqueNm,
    tireGrip: c.tireGrip,
    suspension: c.suspension,
    gearbox: c.gearbox,
    baseTopSpeedKmh: c.baseTopSpeedKmh,
    performanceRating: c.performanceRating,
    vehicleNumber: c.vehicleNumber,
    weightKg: c.weightKg,
    engineSpec: c.engineSpec,
    price: c.price,
    previousPrice: c.previousPrice,
    priceUpdatedAt: c.priceUpdatedAt,
    rarity: c.rarity,
    stars: c.stars,
    ownershipMode: c.ownershipMode,
    isStarter: c.ownershipMode === 'free' || Boolean(c.isStarter),
    fileHash: c.fileHash,
    manualOverride: c.manualOverride,
    createdAt: c.createdAt,
    wheelMapping: c.wheelMapping,
    published: c.published,
    fileSize: c.fileSize,
    upgradeConfig: c.upgradeConfig,
  };
}

export function serverMapToTrack(m: ServerMapItem): TrackDefinition {
  const def = createModelTrackDefinition({
    name: m.name,
    modelUrl: m.url,
    format: m.format,
    biome: m.biome,
    scale: m.modelScale,
    sourceLabel: m.sourceLabel,
  });
  return {
    ...def,
    id: m.id,
    modelScale: m.modelScale,
  };
}

export class AdminUnauthorizedError extends Error {
  readonly status = 401;
  constructor(message = 'Admin sign-in required.') {
    super(message);
    this.name = 'AdminUnauthorizedError';
  }
}

export function isAdminUnauthorizedError(err: unknown): boolean {
  return err instanceof AdminUnauthorizedError || (err instanceof Error && err.name === 'AdminUnauthorizedError');
}

const unauthorizedListeners = new Set<(message: string) => void>();

export function subscribeAdminUnauthorized(listener: (message: string) => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyAdminUnauthorized(message: string): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener(message);
    } catch {
      // ignore subscriber errors
    }
  }
}

function authHeaders(token: string | null, extra?: Record<string, string>): Record<string, string> {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

async function parseError(resp: Response, fallback: string): Promise<string> {
  const rawText = await resp.text().catch(() => '');
  if (rawText) {
    try {
      const data = JSON.parse(rawText) as { error?: unknown; message?: unknown };
      if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
      if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
    } catch {
      const stripped = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (stripped) {
        return `HTTP ${resp.status}: ${stripped.slice(0, 140)}`;
      }
    }
  }
  return resp.status ? `${fallback} (HTTP ${resp.status})` : fallback;
}

async function adminFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const resp = await fetch(input, init);
  if (resp.status === 401) {
    const msg = await parseError(resp, 'Admin sign-in required.');
    notifyAdminUnauthorized(msg);
    throw new AdminUnauthorizedError(msg);
  }
  return resp;
}

export async function fetchPublicCatalog(): Promise<CatalogResponse> {
  const resp = await fetch('/api/catalog');
  if (!resp.ok) throw new Error(await parseError(resp, 'Unable to load game catalog.'));
  return (await resp.json()) as CatalogResponse;
}

export async function getAdminStatus(token: string | null): Promise<AdminStatus> {
  const resp = await fetch('/api/admin/status', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error('Unable to check admin status.');
  return (await resp.json()) as AdminStatus;
}

export interface AdminAuthResult {
  token: string;
  expiresAt: number;
  username: string;
  role: AdminRole;
  permissions: string[];
}

export async function setupAdmin(password: string): Promise<AdminAuthResult> {
  const resp = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not set up admin account.'));
  return (await resp.json()) as AdminAuthResult;
}

export async function loginAdmin(password: string, username?: string): Promise<AdminAuthResult> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username || '', password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Invalid admin credentials.'));
  return (await resp.json()) as AdminAuthResult;
}

export async function logoutAdmin(token: string | null): Promise<void> {
  await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders(token) }).catch(() => {});
}

export async function fetchAdminCatalog(token: string): Promise<CatalogResponse> {
  const resp = await adminFetch('/api/admin/catalog', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Unable to load admin catalog.'));
  return (await resp.json()) as CatalogResponse;
}

export async function uploadCarBinary(
  token: string,
  blob: Blob,
  meta: {
    name: string;
    category?: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    defaultColor?: string;
    yawOffsetDeg?: number;
    scale?: number;
    topSpeed?: number;
    acceleration?: number;
    handling?: number;
    braking?: number;
    powerHp?: number;
    weightKg?: number;
    engineSpec?: string;
    price?: number;
    rarity?: string;
    stars?: number;
    ownershipMode?: CarOwnershipMode;
    published?: boolean;
    sourceLabel?: string;
  }
): Promise<ServerCarItem> {
  const qs = new URLSearchParams({
    name: meta.name,
    category: meta.category || 'Supercars',
    format: meta.format,
    defaultColor: meta.defaultColor || '#e11d2a',
    yawOffsetDeg: String(meta.yawOffsetDeg ?? 0),
    scale: String(meta.scale ?? 1),
    topSpeed: String(meta.topSpeed ?? 7),
    acceleration: String(meta.acceleration ?? 7),
    handling: String(meta.handling ?? 7),
    braking: String(meta.braking ?? 7),
    powerHp: String(meta.powerHp ?? 620),
    weightKg: String(meta.weightKg ?? 1420),
    engineSpec: meta.engineSpec || 'V8 Twin-Turbo',
    price: String(meta.price ?? 250000),
    rarity: meta.rarity || 'RARE',
    stars: String(meta.stars ?? 4),
    ownershipMode: meta.ownershipMode || 'purchasable',
    published: meta.published === false ? 'false' : 'true',
    sourceLabel: meta.sourceLabel || `Admin · ${meta.format.toUpperCase()}`,
  });
  const resp = await adminFetch(`/api/admin/cars?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: blob,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload car model.'));
  const json = (await resp.json()) as { car: ServerCarItem };
  return json.car;
}

export async function replaceCarBinary(
  token: string,
  id: string,
  blob: Blob,
  format: 'glb' | 'gltf' | 'obj' | 'stl'
): Promise<ServerCarItem> {
  const resp = await adminFetch(`/api/admin/cars/${encodeURIComponent(id)}/file?format=${format}`, {
    method: 'PUT',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: blob,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to replace car model.'));
  return ((await resp.json()) as { car: ServerCarItem }).car;
}

export async function checkBulkCarHashes(
  token: string,
  hashes: string[]
): Promise<{
  duplicates: Record<string, { id: string; name: string; vehicleNumber?: number }>;
  nextPosition: number;
  existingCount: number;
}> {
  const resp = await adminFetch('/api/admin/cars/bulk-check', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ hashes }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to check duplicate GLB hashes.'));
  return (await resp.json()) as {
    duplicates: Record<string, { id: string; name: string; vehicleNumber?: number }>;
    nextPosition: number;
    existingCount: number;
  };
}

export interface BulkUploadCarMeta {
  vehicleNumber: number;
  name: string;
  category: string;
  defaultColor: string;
  topSpeed: number;
  acceleration: number;
  handling: number;
  braking: number;
  tireGrip: number;
  suspension: number;
  gearbox: number;
  baseTopSpeedKmh: number;
  maxSpeedKmh: number;
  powerHp: number;
  torqueNm: number;
  weightKg: number;
  engineSpec: string;
  performanceRating: number;
  price: number;
  rarity: string;
  stars: number;
  ownershipMode: CarOwnershipMode;
  published: boolean;
  manualOverride: boolean;
  upgradeLimit: number;
  upgradePriceMultiplier: number;
  replaceExistingId?: string;
}

export async function uploadBulkCarItem(
  token: string,
  blob: Blob,
  meta: BulkUploadCarMeta,
  options?: { deferAutoSync?: boolean; retries?: number }
): Promise<{ ok: boolean; car: ServerCarItem; replaced?: boolean }> {
  const compactMeta: BulkUploadCarMeta = {
    ...meta,
    name: String(meta.name || 'Race Car').slice(0, 64),
    category: String(meta.category || 'Supercars').slice(0, 32),
    engineSpec: String(meta.engineSpec || 'V8 Twin-Turbo').slice(0, 48),
  };
  const encoded = encodeURIComponent(JSON.stringify(compactMeta));
  const maxAttempts = Math.max(1, (options?.retries ?? 1) + 1);
  let lastErr: Error = new Error('Failed to upload bulk GLB car.');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      let resp: Response;
      try {
        resp = await adminFetch('/api/admin/cars/bulk-upload', {
          method: 'POST',
          headers: authHeaders(token, {
            'Content-Type': 'application/octet-stream',
            'x-car-meta': encoded,
            ...(options?.deferAutoSync ? { 'x-bulk-defer-sync': '1' } : {}),
          }),
          body: blob,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!resp.ok) {
        const errText = await parseError(resp, 'Failed to upload bulk GLB car.');
        const transient = resp.status === 429 || resp.status === 502 || resp.status === 503 || resp.status === 504;
        if (transient && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 900 * attempt));
          continue;
        }
        throw new Error(errText);
      }
      return (await resp.json()) as { ok: boolean; car: ServerCarItem; replaced?: boolean };
    } catch (err) {
      lastErr = err instanceof Error
        ? (err.name === 'AbortError' ? new Error('Upload timed out (90s). Check file size or connection.') : err)
        : new Error('Failed to upload bulk GLB car.');
      if (attempt < maxAttempts && /timed out|network|fetch|502|503|504|429/i.test(lastErr.message)) {
        await new Promise((r) => setTimeout(r, 900 * attempt));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr;
}

export async function importCarUrlToServer(
  token: string,
  payload: {
    url: string;
    name?: string;
    category?: string;
    defaultColor?: string;
    yawOffsetDeg?: number;
    scale?: number;
    topSpeed?: number;
    acceleration?: number;
    handling?: number;
  }
): Promise<ServerCarItem> {
  const resp = await adminFetch('/api/admin/cars/from-url', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to import car from URL.'));
  const json = (await resp.json()) as { car: ServerCarItem };
  return json.car;
}

export async function updateAdminCar(
  token: string,
  id: string,
  patch: Partial<ServerCarItem>
): Promise<ServerCarItem> {
  const resp = await adminFetch(`/api/admin/cars/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update car.'));
  const json = (await resp.json()) as { car: ServerCarItem };
  return json.car;
}

export async function deleteAdminCar(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/cars/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete car.'));
}

export async function bulkUpdateCarPrices(
  token: string,
  updates: Array<{ id: string; price: number; ownershipMode?: CarOwnershipMode }>
): Promise<{ updatedCount: number; cars: ServerCarItem[] }> {
  const resp = await adminFetch('/api/admin/cars/pricing/bulk', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ updates }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save bulk car prices.'));
  return (await resp.json()) as { updatedCount: number; cars: ServerCarItem[] };
}

export async function autoAssignGlbCarPrices(
  token: string,
  options?: { starterCarId?: string; onlyNonManual?: boolean }
): Promise<{ updatedCount: number; starterCarId: string | null; cars: ServerCarItem[] }> {
  const resp = await adminFetch('/api/admin/cars/pricing/auto-assign', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(options || {}),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to auto-assign vehicle prices.'));
  return (await resp.json()) as { updatedCount: number; starterCarId: string | null; cars: ServerCarItem[] };
}

export async function restorePreviousCarPrices(
  token: string,
  carIds?: string[]
): Promise<{ restoredCount: number; cars: ServerCarItem[] }> {
  const resp = await adminFetch('/api/admin/cars/pricing/restore', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ carIds }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to restore previous prices.'));
  return (await resp.json()) as { restoredCount: number; cars: ServerCarItem[] };
}

export async function uploadMapBinary(
  token: string,
  blob: Blob,
  meta: {
    name: string;
    biome: BiomeId;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    modelScale?: number;
    sourceLabel?: string;
  }
): Promise<ServerMapItem> {
  const qs = new URLSearchParams({
    name: meta.name,
    biome: meta.biome,
    format: meta.format,
    modelScale: String(meta.modelScale ?? 1),
    sourceLabel: meta.sourceLabel || `Admin · ${meta.format.toUpperCase()}`,
  });
  const resp = await adminFetch(`/api/admin/maps?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: blob,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload map model.'));
  const json = (await resp.json()) as { map: ServerMapItem };
  return json.map;
}

export async function importMapUrlToServer(
  token: string,
  payload: { url: string; name?: string; biome: BiomeId; modelScale?: number }
): Promise<ServerMapItem> {
  const resp = await adminFetch('/api/admin/maps/from-url', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to import map from URL.'));
  const json = (await resp.json()) as { map: ServerMapItem };
  return json.map;
}

export async function updateAdminMap(
  token: string,
  id: string,
  patch: Partial<Pick<ServerMapItem, 'name' | 'biome' | 'modelScale' | 'published'>>
): Promise<ServerMapItem> {
  const resp = await adminFetch(`/api/admin/maps/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update map.'));
  const json = (await resp.json()) as { map: ServerMapItem };
  return json.map;
}

export async function deleteAdminMap(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/maps/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete map.'));
}

export async function uploadPropBinary(
  token: string,
  blob: Blob,
  meta: {
    kind: EnvPropKind;
    subCategory?: string;
    name: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    scale?: number;
    yawOffsetDeg?: number;
    collision?: boolean;
    lodLevel?: 'auto' | 'low' | 'medium' | 'high';
    density?: number;
    assignedBiomes?: BiomeId[];
    sourceLabel?: string;
  }
): Promise<ServerPropItem> {
  const qs = new URLSearchParams({
    kind: meta.kind,
    subCategory: meta.subCategory || '',
    name: meta.name,
    format: meta.format,
    scale: String(meta.scale ?? 1),
    yawOffsetDeg: String(meta.yawOffsetDeg ?? 0),
    collision: meta.collision ? 'true' : 'false',
    lodLevel: meta.lodLevel || 'auto',
    density: String(meta.density ?? 1),
    assignedBiomes: (meta.assignedBiomes || []).join(','),
    sourceLabel: meta.sourceLabel || `Admin · ${meta.kind.toUpperCase()} · ${meta.format.toUpperCase()}`,
  });
  const resp = await adminFetch(`/api/admin/props?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: blob,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload prop model.'));
  const json = (await resp.json()) as { prop: ServerPropItem };
  return json.prop;
}

export async function updateAdminProp(
  token: string,
  id: string,
  patch: Partial<ServerPropItem>
): Promise<ServerPropItem> {
  const resp = await adminFetch(`/api/admin/props/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update prop.'));
  const json = (await resp.json()) as { prop: ServerPropItem };
  return json.prop;
}

export async function deleteAdminProp(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/props/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete prop.'));
}

export async function rebuildAdminPropCollisions(
  token: string,
  force = false
): Promise<{ updatedCount: number; props: ServerPropItem[] }> {
  const resp = await adminFetch('/api/admin/props/rebuild-collisions', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ force }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to rebuild collision configs.'));
  return (await resp.json()) as { updatedCount: number; props: ServerPropItem[] };
}

export async function updateAdminSettings(
  token: string,
  patch: Partial<GameSettings>
): Promise<GameSettings> {
  const resp = await adminFetch('/api/admin/settings', {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save game settings.'));
  const json = (await resp.json()) as { settings: GameSettings };
  return json.settings;
}

// =========================================================
// Part 3 Admin Control Center Client Helpers
// =========================================================
export interface ZipInspectEntry {
  path: string;
  fileName: string;
  ext: string;
  size: number;
  kind: 'model' | 'image' | 'dependency' | 'invalid';
  suggestedCategory: 'car' | 'tree' | 'nature' | 'building' | 'environment' | 'banner' | 'shop' | 'skip';
  duplicate: boolean;
  missingDeps: string[];
  reason?: string;
}

export async function inspectAdminZip(
  token: string,
  file: Blob
): Promise<{ totalUncompressed: number; entries: ZipInspectEntry[] }> {
  const resp = await adminFetch('/api/admin/zip/inspect', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: file,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to inspect ZIP archive.'));
  return (await resp.json()) as { totalUncompressed: number; entries: ZipInspectEntry[] };
}

export async function importAdminZip(
  token: string,
  file: Blob,
  fileName: string,
  selections: Array<{ path: string; category: string }>
): Promise<ZipImportRecord> {
  const qs = new URLSearchParams({
    fileName,
    selections: JSON.stringify(selections),
  });
  const resp = await adminFetch(`/api/admin/zip/import?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: file,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'ZIP import failed.'));
  return ((await resp.json()) as { report: ZipImportRecord }).report;
}

export async function uploadBannerImage(token: string, file: Blob): Promise<{ fileName: string; imageUrl: string }> {
  const resp = await adminFetch('/api/admin/banners/image', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: file,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload banner image.'));
  return (await resp.json()) as { fileName: string; imageUrl: string };
}

export async function createAdminBanner(token: string, payload: Partial<BannerItem>): Promise<BannerItem> {
  const resp = await adminFetch('/api/admin/banners', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to create banner.'));
  return ((await resp.json()) as { banner: BannerItem }).banner;
}

export async function updateAdminBanner(token: string, id: string, patch: Partial<BannerItem>): Promise<BannerItem> {
  const resp = await adminFetch(`/api/admin/banners/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update banner.'));
  return ((await resp.json()) as { banner: BannerItem }).banner;
}

export async function deleteAdminBanner(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/banners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete banner.'));
}

export async function uploadShopImage(token: string, file: Blob): Promise<{ fileName: string; thumbnailUrl: string }> {
  const resp = await adminFetch('/api/admin/shop/image', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: file,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload thumbnail.'));
  return (await resp.json()) as { fileName: string; thumbnailUrl: string };
}

export async function createAdminShopItem(token: string, payload: Partial<ShopItem> & { thumbnailFileName?: string }): Promise<ShopItem> {
  const resp = await adminFetch('/api/admin/shop', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to create shop item.'));
  return ((await resp.json()) as { item: ShopItem }).item;
}

export async function updateAdminShopItem(token: string, id: string, patch: Partial<ShopItem>): Promise<ShopItem> {
  const resp = await adminFetch(`/api/admin/shop/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update shop item.'));
  return ((await resp.json()) as { item: ShopItem }).item;
}

export async function deleteAdminShopItem(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/shop/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete shop item.'));
}

export async function saveCareerLevelOverride(token: string, level: number, payload: Partial<CareerLevelOverride>): Promise<CareerLevelOverride> {
  const resp = await adminFetch(`/api/admin/career/${level}`, {
    method: 'PUT',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save career level.'));
  return ((await resp.json()) as { override: CareerLevelOverride }).override;
}

export async function resetCareerLevelOverride(token: string, level: number): Promise<void> {
  const resp = await adminFetch(`/api/admin/career/${level}`, { method: 'DELETE', headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to reset career level.'));
}

export async function updateWeatherOverrides(token: string, patch: Partial<WeatherOverrideConfig>): Promise<WeatherOverrideConfig> {
  const resp = await adminFetch('/api/admin/weather', {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save weather overrides.'));
  return ((await resp.json()) as { weatherOverrides: WeatherOverrideConfig }).weatherOverrides;
}

export async function updateEconomyConfig(token: string, patch: Partial<EconomyConfig> & { summary?: string }): Promise<EconomyConfig> {
  const resp = await adminFetch('/api/admin/economy', {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save economy settings.'));
  return ((await resp.json()) as { economyConfig: EconomyConfig }).economyConfig;
}

export async function restoreEconomyHistory(token: string, historyId: string): Promise<EconomyConfig> {
  const resp = await adminFetch(`/api/admin/economy/restore/${encodeURIComponent(historyId)}`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to restore economy snapshot.'));
  return ((await resp.json()) as { economyConfig: EconomyConfig }).economyConfig;
}

export async function createAdminNews(token: string, payload: { title: string; body: string; category: NewsItem['category']; published: boolean }): Promise<NewsItem> {
  const resp = await adminFetch('/api/admin/news', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to create announcement.'));
  return ((await resp.json()) as { item: NewsItem }).item;
}

export async function deleteAdminNews(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/news/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete announcement.'));
}

export async function fetchAdminPlayers(token: string, query = ''): Promise<PlayerDirectoryEntry[]> {
  const resp = await adminFetch(`/api/admin/players?q=${encodeURIComponent(query)}`, { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load players.'));
  return ((await resp.json()) as { players: PlayerDirectoryEntry[] }).players;
}

export async function moderateAdminPlayer(token: string, playerKey: string, patch: Partial<Pick<PlayerDirectoryEntry, 'status' | 'restrictionReason' | 'suspiciousFlag'>>): Promise<PlayerDirectoryEntry> {
  const resp = await adminFetch(`/api/admin/players/${encodeURIComponent(playerKey)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update player.'));
  return ((await resp.json()) as { player: PlayerDirectoryEntry }).player;
}

export async function fetchAdminSupport(token: string): Promise<SupportTicket[]> {
  const resp = await adminFetch('/api/admin/support', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load support tickets.'));
  return ((await resp.json()) as { tickets: SupportTicket[] }).tickets;
}

export async function updateAdminSupport(token: string, id: string, patch: { status?: SupportTicket['status']; adminNote?: string }): Promise<SupportTicket> {
  const resp = await adminFetch(`/api/admin/support/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update ticket.'));
  return ((await resp.json()) as { ticket: SupportTicket }).ticket;
}

export async function fetchAdminBackups(token: string): Promise<BackupRecord[]> {
  const resp = await adminFetch('/api/admin/backups', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load backups.'));
  return ((await resp.json()) as { backups: BackupRecord[] }).backups;
}

export async function createAdminBackup(token: string, label: string): Promise<BackupRecord> {
  const resp = await adminFetch('/api/admin/backups', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ label }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to create backup.'));
  return ((await resp.json()) as { backup: BackupRecord }).backup;
}

export async function restoreAdminBackup(token: string, fileName: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/backups/${encodeURIComponent(fileName)}/restore`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to restore backup.'));
}

export async function downloadAdminBackup(token: string, fileName: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/backups/${encodeURIComponent(fileName)}/download`, {
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to download backup.'));
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchAdminAudit(token: string): Promise<AdminAuditLog[]> {
  const resp = await adminFetch('/api/admin/audit', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load audit logs.'));
  return ((await resp.json()) as { logs: AdminAuditLog[] }).logs;
}

export async function fetchAdminUsers(token: string): Promise<{ roles: AdminRole[]; rolePermissions: Record<AdminRole, string[]>; users: AdminUserPublic[] }> {
  const resp = await adminFetch('/api/admin/users', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load admin accounts.'));
  return (await resp.json()) as { roles: AdminRole[]; rolePermissions: Record<AdminRole, string[]>; users: AdminUserPublic[] };
}

export async function createAdminUser(token: string, payload: { username: string; password: string; role: AdminRole }): Promise<AdminUserPublic> {
  const resp = await adminFetch('/api/admin/users', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to create admin user.'));
  return ((await resp.json()) as { user: AdminUserPublic }).user;
}

export async function deleteAdminUser(token: string, id: string): Promise<void> {
  const resp = await adminFetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to remove admin user.'));
}

export async function fetchAdminRooms(token: string): Promise<Array<{ roomId: string; roomName: string; mode: string; isPrivate: boolean; trackName: string; status: string; players: number; laps: number; weatherPreset: string }>> {
  const resp = await adminFetch('/api/admin/rooms', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load active rooms.'));
  return ((await resp.json()) as { rooms: Array<{ roomId: string; roomName: string; mode: string; isPrivate: boolean; trackName: string; status: string; players: number; laps: number; weatherPreset: string }> }).rooms;
}

// =========================================================
// Automatic Upgrade Progression Client Helpers
// =========================================================
export interface UpgradePurchaseResponse {
  ok: boolean;
  duplicate: boolean;
  receiptId: string;
  carId: string;
  part: UpgradePartKey;
  fromLevel?: number;
  newLevel: number;
  maxLevel: number;
  costCharged: number;
  creditsRemaining: number;
  upgrades: Record<string, number>;
  expectedGain?: { pct: number; label: string };
}

export async function purchaseCarUpgrade(payload: {
  playerKey: string;
  playerName: string;
  carId: string;
  part: UpgradePartKey;
  txId: string;
  clientCredits: number;
  currentLevel: number;
}): Promise<UpgradePurchaseResponse> {
  const resp = await fetch('/api/upgrades/purchase', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Upgrade failed.'));
  return (await resp.json()) as UpgradePurchaseResponse;
}

export async function fetchAdminUpgradeProgression(
  token: string
): Promise<{ upgradePolicy: UpgradeProgressionPolicy; cars: ServerCarItem[] }> {
  const resp = await adminFetch('/api/admin/upgrade-progression', { headers: authHeaders(token) });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to load upgrade progression.'));
  return (await resp.json()) as { upgradePolicy: UpgradeProgressionPolicy; cars: ServerCarItem[] };
}

export async function updateAdminUpgradePolicy(
  token: string,
  patch: Partial<UpgradeProgressionPolicy>
): Promise<UpgradeProgressionPolicy> {
  const resp = await adminFetch('/api/admin/upgrade-progression', {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update upgrade policy.'));
  return ((await resp.json()) as { upgradePolicy: UpgradeProgressionPolicy }).upgradePolicy;
}

export async function recalculateAdminUpgradeLimits(
  token: string,
  respectManual = true
): Promise<{ updatedCount: number; cars: ServerCarItem[] }> {
  const resp = await adminFetch('/api/admin/upgrade-progression/recalculate', {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ respectManual }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to recalculate upgrade limits.'));
  return (await resp.json()) as { updatedCount: number; cars: ServerCarItem[] };
}

export async function updateAdminCarUpgradeConfig(
  token: string,
  carId: string,
  patch: Partial<CarUpgradeConfig>
): Promise<ServerCarItem> {
  const resp = await adminFetch(`/api/admin/cars/${encodeURIComponent(carId)}/upgrade-config`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update car upgrade config.'));
  return ((await resp.json()) as { car: ServerCarItem }).car;
}

export interface UsernameCheckResponse {
  valid: boolean;
  available: boolean;
  sanitized: string;
  error: string | null;
}

export async function checkUsernameAvailability(
  name: string,
  playerKey?: string
): Promise<UsernameCheckResponse> {
  const qs = new URLSearchParams({ name });
  if (playerKey) qs.set('playerKey', playerKey);
  const resp = await fetch(`/api/players/username/check?${qs.toString()}`);
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not verify username availability.'));
  return (await resp.json()) as UsernameCheckResponse;
}

export async function claimUsername(
  playerKey: string,
  desiredName: string
): Promise<{ ok: boolean; playerName: string }> {
  const resp = await fetch('/api/players/username/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerKey, desiredName }),
  });
  if (!resp.ok) {
    const err = await parseError(resp, 'Could not update username.');
    throw new Error(err);
  }
  return (await resp.json()) as { ok: boolean; playerName: string };
}

export async function ensureServerUniqueUsername(
  playerKey: string,
  currentName?: string
): Promise<string> {
  const resp = await fetch('/api/players/username/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerKey, currentName }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not assign a unique username.'));
  const data = (await resp.json()) as { ok: boolean; playerName: string };
  return data.playerName;
}

// =========================================================
// Open World Map State, World Editor Layouts & AI Traffic
// =========================================================
export async function updateAdminOpenWorld(
  token: string,
  payload: {
    activeMapId?: string;
    manualRoadCorridors?: OpenWorldRoadCorridor[];
    publish?: boolean;
  }
): Promise<{ ok: boolean; openWorldState: OpenWorldState }> {
  const resp = await adminFetch('/api/admin/open-world', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not update Open World state.'));
  return (await resp.json()) as { ok: boolean; openWorldState: OpenWorldState };
}

export async function saveAdminWorldPlacements(
  token: string,
  payload: {
    placements: WorldPlacement[];
    distributionConfig: WorldDistributionConfig;
    publish?: boolean;
    autoBackup?: boolean;
  }
): Promise<{
  ok: boolean;
  worldPlacements: WorldPlacement[];
  worldDistributionConfig: WorldDistributionConfig;
  worldLayoutBackups: WorldLayoutBackupMeta[];
}> {
  const resp = await adminFetch('/api/admin/world-placements', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not save Open World placements.'));
  return (await resp.json()) as {
    ok: boolean;
    worldPlacements: WorldPlacement[];
    worldDistributionConfig: WorldDistributionConfig;
    worldLayoutBackups: WorldLayoutBackupMeta[];
  };
}

export async function createAdminWorldBackup(
  token: string,
  label: string
): Promise<{ ok: boolean; backup: WorldLayoutBackupMeta }> {
  const resp = await adminFetch('/api/admin/world-backups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ label }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not create world layout backup.'));
  return (await resp.json()) as { ok: boolean; backup: WorldLayoutBackupMeta };
}

export async function restoreAdminWorldBackup(
  token: string,
  backupId: string
): Promise<{
  ok: boolean;
  worldPlacements: WorldPlacement[];
  worldDistributionConfig: WorldDistributionConfig;
  openWorldState: OpenWorldState;
}> {
  const resp = await adminFetch(`/api/admin/world-backups/${encodeURIComponent(backupId)}/restore`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not restore world layout backup.'));
  return (await resp.json()) as {
    ok: boolean;
    worldPlacements: WorldPlacement[];
    worldDistributionConfig: WorldDistributionConfig;
    openWorldState: OpenWorldState;
  };
}

export async function updateAdminTrafficConfig(
  token: string,
  patch: Partial<TrafficConfig>
): Promise<{ ok: boolean; trafficConfig: TrafficConfig }> {
  const resp = await adminFetch('/api/admin/traffic', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not update AI traffic settings.'));
  return (await resp.json()) as { ok: boolean; trafficConfig: TrafficConfig };
}

// =========================================================
// Global Admin Publish & Version Control System
// =========================================================
export interface LiveCatalogVersionResponse {
  version: number;
  versionTag: string;
  publishedAt: number;
  publishedBy: string;
  checksum: string;
}

export async function fetchLiveCatalogVersion(): Promise<LiveCatalogVersionResponse> {
  const resp = await fetch('/api/catalog/version', { cache: 'no-store' });
  if (!resp.ok) throw new Error('Unable to check live catalog version.');
  return (await resp.json()) as LiveCatalogVersionResponse;
}

export async function fetchAdminPublishStatus(token: string): Promise<{
  publishStatus: PublishStatusSummary;
  versions: PublishedVersionMeta[];
  validation: PublishValidationResult;
}> {
  const resp = await adminFetch('/api/admin/publish/status', {
    headers: authHeaders(token),
    cache: 'no-store',
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not load publish status.'));
  return (await resp.json()) as {
    publishStatus: PublishStatusSummary;
    versions: PublishedVersionMeta[];
    validation: PublishValidationResult;
  };
}

export async function validateAdminDraft(token: string): Promise<PublishValidationResult> {
  const resp = await adminFetch('/api/admin/publish/validate', {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Draft validation request failed.'));
  return (await resp.json()) as PublishValidationResult;
}

export async function fetchAdminPublishPreview(token: string): Promise<{
  draftStats: PublishedVersionMeta['stats'];
  liveStats: PublishedVersionMeta['stats'];
  pendingChanges: string[];
  currentLiveVersion: string;
  validation: PublishValidationResult;
}> {
  const resp = await adminFetch('/api/admin/publish/preview', {
    headers: authHeaders(token),
    cache: 'no-store',
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not load publish preview.'));
  return (await resp.json()) as {
    draftStats: PublishedVersionMeta['stats'];
    liveStats: PublishedVersionMeta['stats'];
    pendingChanges: string[];
    currentLiveVersion: string;
    validation: PublishValidationResult;
  };
}

export interface RepoStorageSyncStatus {
  configured: boolean;
  repo: string;
  branch: string;
  state: 'idle' | 'syncing' | 'ok' | 'error';
  lastSyncedAt: number | null;
  lastVersionTag: string | null;
  lastCommitSha: string | null;
  lastSyncedCount: number;
  lastSkippedCount: number;
  lastFailedCount: number;
  lastError: string | null;
  restoredFromRemoteCount: number;
  lastRestoredAt: number | null;
}

export async function fetchAdminStorageStatus(
  token: string,
  checkLive = false
): Promise<{
  ok: boolean;
  draftCars: number;
  publishedCars: number;
  draftMaps: number;
  draftProps: number;
  syncStatus: RepoStorageSyncStatus;
  accessCheck?: { ok: boolean; configured: boolean; repo: string; branch: string; canPush: boolean; error?: string };
}> {
  const resp = await adminFetch(`/api/admin/storage-status${checkLive ? '?check=1' : ''}`, {
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Unable to read storage status.'));
  return (await resp.json()) as {
    ok: boolean;
    draftCars: number;
    publishedCars: number;
    draftMaps: number;
    draftProps: number;
    syncStatus: RepoStorageSyncStatus;
    accessCheck?: { ok: boolean; configured: boolean; repo: string; branch: string; canPush: boolean; error?: string };
  };
}

export async function triggerAdminStorageSync(token: string): Promise<{
  enabled: boolean;
  ok: boolean;
  synced: number;
  skipped: number;
  failed: number;
  commitSha?: string;
  error?: string;
  syncStatus: RepoStorageSyncStatus;
}> {
  const resp = await adminFetch('/api/admin/storage-sync', {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'GitHub sync request failed.'));
  return (await resp.json()) as {
    enabled: boolean;
    ok: boolean;
    synced: number;
    skipped: number;
    failed: number;
    commitSha?: string;
    error?: string;
    syncStatus: RepoStorageSyncStatus;
  };
}

export async function repairMissingPublishAssets(
  token: string,
  unpublishMissing = true
): Promise<{
  ok: boolean;
  restored: string[];
  unpublished: string[];
  stillMissing: Array<{ kind: string; id: string; name: string; fileName: string }>;
  validation: PublishValidationResult;
  publishStatus: PublishStatusSummary;
}> {
  const resp = await adminFetch('/api/admin/publish/repair-missing', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ unpublishMissing }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not repair missing assets.'));
  return (await resp.json()) as {
    ok: boolean;
    restored: string[];
    unpublished: string[];
    stillMissing: Array<{ kind: string; id: string; name: string; fileName: string }>;
    validation: PublishValidationResult;
    publishStatus: PublishStatusSummary;
  };
}

export async function publishAdminGlobal(
  token: string,
  notes: string
): Promise<{
  ok: boolean;
  verified: boolean;
  publishedVersion: PublishedVersionMeta;
  publishStatus: PublishStatusSummary;
  versions: PublishedVersionMeta[];
  warnings?: string[];
  githubSync?: { enabled: boolean; ok: boolean; synced: number; skipped: number; failed: number; commitSha?: string; pending?: boolean; error?: string };
  syncStatus?: RepoStorageSyncStatus;
}> {
  const resp = await adminFetch('/api/admin/publish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ notes }),
  });
  const body = (await resp.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    verified?: boolean;
    validation?: PublishValidationResult;
    publishedVersion?: PublishedVersionMeta;
    publishStatus?: PublishStatusSummary;
    versions?: PublishedVersionMeta[];
    warnings?: string[];
    githubSync?: { enabled: boolean; ok: boolean; synced: number; skipped: number; failed: number; commitSha?: string; pending?: boolean; error?: string };
    syncStatus?: RepoStorageSyncStatus;
  };
  if (!resp.ok || !body.ok || !body.verified) {
    const detailList = body.validation?.errors?.length
      ? ` — ${body.validation.errors.slice(0, 3).join('; ')}`
      : '';
    throw new Error((body.error || 'Publish could not be verified on the server.') + (detailList && !body.error?.includes(body.validation?.errors?.[0] || '') ? detailList : ''));
  }
  return body as {
    ok: boolean;
    verified: boolean;
    publishedVersion: PublishedVersionMeta;
    publishStatus: PublishStatusSummary;
    versions: PublishedVersionMeta[];
    warnings?: string[];
    githubSync?: { enabled: boolean; ok: boolean; synced: number; skipped: number; failed: number; commitSha?: string; pending?: boolean; error?: string };
    syncStatus?: RepoStorageSyncStatus;
  };
}

export async function rollbackAdminPublish(
  token: string,
  version?: number,
  syncDraft = true
): Promise<{
  ok: boolean;
  verified: boolean;
  publishedVersion: PublishedVersionMeta;
  publishStatus: PublishStatusSummary;
  versions: PublishedVersionMeta[];
}> {
  const resp = await adminFetch('/api/admin/publish/rollback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ version, syncDraft }),
  });
  const body = (await resp.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    verified?: boolean;
    publishedVersion?: PublishedVersionMeta;
    publishStatus?: PublishStatusSummary;
    versions?: PublishedVersionMeta[];
  };
  if (!resp.ok || !body.ok || !body.verified) {
    throw new Error(body.error || 'Rollback could not be verified on the server.');
  }
  return body as {
    ok: boolean;
    verified: boolean;
    publishedVersion: PublishedVersionMeta;
    publishStatus: PublishStatusSummary;
    versions: PublishedVersionMeta[];
  };
}

export async function discardAdminDraft(token: string): Promise<{
  ok: boolean;
  publishStatus: PublishStatusSummary;
}> {
  const resp = await adminFetch('/api/admin/publish/discard-draft', {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not discard draft changes.'));
  return (await resp.json()) as { ok: boolean; publishStatus: PublishStatusSummary };
}

export async function updateAdminAdConfig(
  token: string,
  adConfig: GlobalAdConfig
): Promise<{ ok: boolean; adConfig: GlobalAdConfig; publishStatus: PublishStatusSummary }> {
  const resp = await adminFetch('/api/admin/ads', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ adConfig }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not save ad configuration draft.'));
  return (await resp.json()) as { ok: boolean; adConfig: GlobalAdConfig; publishStatus: PublishStatusSummary };
}

export async function fetchAdminAdStats(token: string): Promise<AdGenuineStats> {
  const resp = await adminFetch('/api/admin/ads/stats', {
    headers: authHeaders(token),
    cache: 'no-store',
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not fetch ad statistics.'));
  return (await resp.json()) as AdGenuineStats;
}

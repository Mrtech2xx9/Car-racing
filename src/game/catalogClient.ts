import { createModelTrackDefinition } from './trackImporter';
import {
  BiomeId,
  CarModelSpec,
  CatalogResponse,
  EnvPropKind,
  GameSettings,
  ServerCarItem,
  ServerMapItem,
  ServerPropItem,
  TrackDefinition,
} from './types';

export interface AdminStatus {
  configured: boolean;
  usesEnvSecret: boolean;
  authenticated: boolean;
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
    weightKg: c.weightKg,
    price: c.price,
    rarity: c.rarity,
    stars: c.stars,
    isStarter: c.isStarter,
    wheelMapping: c.wheelMapping,
    published: c.published,
    fileSize: c.fileSize,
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

function authHeaders(token: string | null, extra?: Record<string, string>): Record<string, string> {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

async function parseError(resp: Response, fallback: string): Promise<string> {
  const data = await resp.json().catch(() => null);
  return data && typeof data.error === 'string' ? data.error : fallback;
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

export async function setupAdmin(password: string): Promise<{ token: string; expiresAt: number }> {
  const resp = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Could not set up admin account.'));
  return (await resp.json()) as { token: string; expiresAt: number };
}

export async function loginAdmin(password: string): Promise<{ token: string; expiresAt: number }> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Invalid admin password.'));
  return (await resp.json()) as { token: string; expiresAt: number };
}

export async function logoutAdmin(token: string | null): Promise<void> {
  await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders(token) }).catch(() => {});
}

export async function fetchAdminCatalog(token: string): Promise<CatalogResponse> {
  const resp = await fetch('/api/admin/catalog', { headers: authHeaders(token) });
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
    sourceLabel?: string;
  }
): Promise<ServerCarItem> {
  const qs = new URLSearchParams({
    name: meta.name,
    category: meta.category || 'GT Class',
    format: meta.format,
    defaultColor: meta.defaultColor || '#e11d2a',
    yawOffsetDeg: String(meta.yawOffsetDeg ?? 0),
    scale: String(meta.scale ?? 1),
    topSpeed: String(meta.topSpeed ?? 7),
    acceleration: String(meta.acceleration ?? 7),
    handling: String(meta.handling ?? 7),
    sourceLabel: meta.sourceLabel || `Admin · ${meta.format.toUpperCase()}`,
  });
  const resp = await fetch(`/api/admin/cars?${qs.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/octet-stream' }),
    body: blob,
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to upload car model.'));
  const json = (await resp.json()) as { car: ServerCarItem };
  return json.car;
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
  const resp = await fetch('/api/admin/cars/from-url', {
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
  patch: Partial<Pick<ServerCarItem, 'name' | 'category' | 'defaultColor' | 'yawOffsetDeg' | 'scale' | 'topSpeed' | 'acceleration' | 'handling' | 'published'>>
): Promise<ServerCarItem> {
  const resp = await fetch(`/api/admin/cars/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update car.'));
  const json = (await resp.json()) as { car: ServerCarItem };
  return json.car;
}

export async function deleteAdminCar(token: string, id: string): Promise<void> {
  const resp = await fetch(`/api/admin/cars/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete car.'));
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
  const resp = await fetch(`/api/admin/maps?${qs.toString()}`, {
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
  const resp = await fetch('/api/admin/maps/from-url', {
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
  const resp = await fetch(`/api/admin/maps/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update map.'));
  const json = (await resp.json()) as { map: ServerMapItem };
  return json.map;
}

export async function deleteAdminMap(token: string, id: string): Promise<void> {
  const resp = await fetch(`/api/admin/maps/${encodeURIComponent(id)}`, {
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
    name: string;
    format: 'glb' | 'gltf' | 'obj' | 'stl';
    scale?: number;
    yawOffsetDeg?: number;
    sourceLabel?: string;
  }
): Promise<ServerPropItem> {
  const qs = new URLSearchParams({
    kind: meta.kind,
    name: meta.name,
    format: meta.format,
    scale: String(meta.scale ?? 1),
    yawOffsetDeg: String(meta.yawOffsetDeg ?? 0),
    sourceLabel: meta.sourceLabel || `Admin · ${meta.kind.toUpperCase()} · ${meta.format.toUpperCase()}`,
  });
  const resp = await fetch(`/api/admin/props?${qs.toString()}`, {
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
  patch: Partial<Pick<ServerPropItem, 'name' | 'kind' | 'scale' | 'yawOffsetDeg' | 'published'>>
): Promise<ServerPropItem> {
  const resp = await fetch(`/api/admin/props/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to update prop.'));
  const json = (await resp.json()) as { prop: ServerPropItem };
  return json.prop;
}

export async function deleteAdminProp(token: string, id: string): Promise<void> {
  const resp = await fetch(`/api/admin/props/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to delete prop.'));
}

export async function updateAdminSettings(
  token: string,
  patch: Partial<GameSettings>
): Promise<GameSettings> {
  const resp = await fetch('/api/admin/settings', {
    method: 'PATCH',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error(await parseError(resp, 'Failed to save game settings.'));
  const json = (await resp.json()) as { settings: GameSettings };
  return json.settings;
}

import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';

interface WeatherSettings {
  preset: string;
  timeOfDay: number;
  rain: number;
  snow: number;
  fog: number;
  windSpeed: number;
  windAngle: number;
  trackTemp: number;
  cloudCover: number;
}

interface Member {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  ready: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  lap: number;
  progress: number;
  ws: WebSocket;
}

interface Room {
  roomId: string;
  roomName: string;
  hostId: string;
  trackId: string;
  trackName: string;
  customTrack: Record<string, unknown> | null;
  weather: WeatherSettings;
  laps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  countdownValue: number;
  raceStartTime: number | null;
  members: Map<string, Member>;
  countdownTimer: ReturnType<typeof setInterval> | null;
}

const DEFAULT_WEATHER: WeatherSettings = {
  preset: 'clear',
  timeOfDay: 13.5,
  rain: 0,
  snow: 0,
  fog: 0.08,
  windSpeed: 10,
  windAngle: 45,
  trackTemp: 34,
  cloudCover: 0.15,
};

const rooms = new Map<string, Room>();

function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const low = address.toLowerCase();
    if (low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) {
      return true;
    }
    if (low.startsWith('::ffff:')) {
      return isPrivateIp(low.slice(7));
    }
  }
  return false;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or private network URLs are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Private IP addresses are not allowed.');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname.');
  }
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw new Error('Target URL resolves to a restricted network address.');
    }
  }
  return parsed;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function serializeRoom(room: Room) {
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    hostId: room.hostId,
    trackId: room.trackId,
    trackName: room.trackName,
    customTrack: room.customTrack,
    weather: room.weather,
    laps: room.laps,
    status: room.status,
    countdownValue: room.countdownValue,
    raceStartTime: room.raceStartTime,
    members: Array.from(room.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color,
      isHost: m.isHost,
      ready: m.ready,
      finished: m.finished,
      finishTimeMs: m.finishTimeMs,
      lap: m.lap,
      progress: m.progress,
    })),
  };
}

function serializePublicRooms() {
  const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
  return Array.from(rooms.values())
    .map((r) => {
      const host = r.members.get(r.hostId);
      return {
        roomId: r.roomId,
        roomName: r.roomName,
        hostName: host?.name || 'Host',
        trackId: r.trackId,
        trackName: r.trackName,
        status: r.status,
        players: r.members.size,
        maxPlayers,
        laps: r.laps,
        weatherPreset: r.weather.preset,
      };
    })
    .sort((a, b) => {
      if (a.status === 'lobby' && b.status !== 'lobby') return -1;
      if (a.status !== 'lobby' && b.status === 'lobby') return 1;
      return b.players - a.players;
    });
}

function broadcast(room: Room, payload: Record<string, unknown>, excludeId?: string) {
  const raw = JSON.stringify(payload);
  for (const m of room.members.values()) {
    if (excludeId && m.id === excludeId) continue;
    if (m.ws.readyState === WebSocket.OPEN) {
      m.ws.send(raw);
    }
  }
}

function sanitizeString(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/[<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeColor(val: unknown): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val)) return val;
  return '#e11d2a';
}

function sanitizeWeather(input: unknown, fallback: WeatherSettings): WeatherSettings {
  if (!input || typeof input !== 'object') return fallback;
  const w = input as Record<string, unknown>;
  const clamp = (v: unknown, min: number, max: number, dflt: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.max(min, Math.min(max, n));
  };
  return {
    preset: sanitizeString(w.preset, fallback.preset, 24),
    timeOfDay: clamp(w.timeOfDay, 0, 24, fallback.timeOfDay),
    rain: clamp(w.rain, 0, 1, fallback.rain),
    snow: clamp(w.snow, 0, 1, fallback.snow),
    fog: clamp(w.fog, 0, 1, fallback.fog),
    windSpeed: clamp(w.windSpeed, 0, 100, fallback.windSpeed),
    windAngle: clamp(w.windAngle, 0, 360, fallback.windAngle),
    trackTemp: clamp(w.trackTemp, -10, 55, fallback.trackTemp),
    cloudCover: clamp(w.cloudCover, 0, 1, fallback.cloudCover),
  };
}

function sanitizeCustomTrack(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  const t = input as Record<string, unknown>;
  if (!Array.isArray(t.points) || t.points.length < 3 || t.points.length > 250) return null;
  const safePoints = t.points
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      const pp = p as Record<string, unknown>;
      const x = Number(pp.x);
      const y = Number(pp.y ?? 0);
      const z = Number(pp.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
      return {
        x: Math.max(-5000, Math.min(5000, x)),
        y: Math.max(-100, Math.min(400, y)),
        z: Math.max(-5000, Math.min(5000, z)),
      };
    })
    .filter((v): v is { x: number; y: number; z: number } => v !== null);
  if (safePoints.length < 3) return null;
  return {
    id: sanitizeString(t.id, 'custom-track', 64),
    name: sanitizeString(t.name, 'Imported Track', 64),
    country: sanitizeString(t.country, 'Shared Import', 40),
    biome: sanitizeString(t.biome, 'grandprix', 20),
    difficulty: sanitizeString(t.difficulty, 'Pro', 12),
    lengthKm: Number.isFinite(Number(t.lengthKm)) ? Number(t.lengthKm) : 2.2,
    turns: Number.isFinite(Number(t.turns)) ? Number(t.turns) : 10,
    elevationDelta: Number.isFinite(Number(t.elevationDelta)) ? Number(t.elevationDelta) : 0,
    roadWidth: Math.max(9, Math.min(20, Number(t.roadWidth) || 13.5)),
    defaultLaps: Math.max(1, Math.min(10, Number(t.defaultLaps) || 3)),
    baseGrip: Math.max(0.6, Math.min(1.2, Number(t.baseGrip) || 1.0)),
    recommendedWeather: sanitizeString(t.recommendedWeather, 'clear', 20),
    source: 'imported',
    sourceLabel: 'Host Shared Track',
    closed: true,
    points: safePoints,
    svgPath: typeof t.svgPath === 'string' ? t.svgPath.slice(0, 4000) : '',
  };
}

type ModelFormat = 'glb' | 'gltf' | 'obj' | 'stl';

interface StoredCarCatalogItem {
  id: string;
  name: string;
  category: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  defaultColor: string;
  yawOffsetDeg: number;
  scale: number;
  topSpeed: number; // 1..10
  acceleration: number; // 1..10
  handling: number; // 1..10
  published: boolean;
  sourceLabel: string;
  createdAt: number;
}

interface StoredMapCatalogItem {
  id: string;
  name: string;
  biome: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  modelScale: number;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
}

interface GameSettings {
  title: string;
  subtitle: string;
  defaultWeatherPreset: string;
  defaultLaps: number;
  defaultAiOpponents: number;
  allowWeatherChange: boolean;
  allowMultiplayer: boolean;
  builtinTracksEnabled: boolean;
  disabledBuiltinBiomes: string[];
  allowDamage: boolean;
  allowTraffic: boolean;
  allowCarCustomization: boolean;
  maxPlayersPerRoom: number;
  announcement: string;
}

type EnvPropKind = 'tree' | 'house' | 'shop' | 'banner';

interface StoredPropCatalogItem {
  id: string;
  kind: EnvPropKind;
  name: string;
  format: ModelFormat;
  fileName: string;
  fileSize: number;
  scale: number;
  yawOffsetDeg: number;
  published: boolean;
  sourceLabel: string;
  createdAt: number;
}

interface ServerCatalog {
  cars: StoredCarCatalogItem[];
  maps: StoredMapCatalogItem[];
  props: StoredPropCatalogItem[];
  settings: GameSettings;
}

interface AdminAuthRecord {
  salt: string;
  hash: string;
  createdAt: number;
}

interface AdminSession {
  token: string;
  createdAt: number;
  expiresAt: number;
}

const DATA_ROOT = path.resolve(process.cwd(), 'data');
const UPLOADS_CARS_DIR = path.resolve(DATA_ROOT, 'uploads', 'cars');
const UPLOADS_MAPS_DIR = path.resolve(DATA_ROOT, 'uploads', 'maps');
const UPLOADS_PROPS_DIR = path.resolve(DATA_ROOT, 'uploads', 'props');
const CATALOG_FILE = path.resolve(DATA_ROOT, 'catalog.json');
const ADMIN_AUTH_FILE = path.resolve(DATA_ROOT, 'admin.json');
const MAX_UPLOAD_BYTES = 45 * 1024 * 1024;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ALLOWED_BIOMES = new Set(['grandprix', 'alpine', 'coastal', 'desert', 'metro', 'forest']);
const ALLOWED_FORMATS = new Set<ModelFormat>(['glb', 'gltf', 'obj', 'stl']);
const ALLOWED_PROP_KINDS = new Set<EnvPropKind>(['tree', 'house', 'shop', 'banner']);

const DEFAULT_SETTINGS: GameSettings = {
  title: 'DRAVYRON RACING',
  subtitle: 'FEEL THE ROAD. OWN THE RACE.',
  defaultWeatherPreset: 'clear',
  defaultLaps: 3,
  defaultAiOpponents: 5,
  allowWeatherChange: true,
  allowMultiplayer: true,
  builtinTracksEnabled: true,
  disabledBuiltinBiomes: [],
  allowDamage: true,
  allowTraffic: true,
  allowCarCustomization: true,
  maxPlayersPerRoom: 8,
  announcement: '',
};

const adminSessions = new Map<string, AdminSession>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function ensureDataDirs(): void {
  fs.mkdirSync(UPLOADS_CARS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_MAPS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_PROPS_DIR, { recursive: true });
}

function readCatalog(): ServerCatalog {
  ensureDataDirs();
  try {
    if (!fs.existsSync(CATALOG_FILE)) {
      return { cars: [], maps: [], props: [], settings: { ...DEFAULT_SETTINGS } };
    }
    const raw = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as Partial<ServerCatalog>;
    return {
      cars: Array.isArray(raw.cars) ? raw.cars : [],
      maps: Array.isArray(raw.maps) ? raw.maps : [],
      props: Array.isArray(raw.props) ? raw.props : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
        disabledBuiltinBiomes: Array.isArray(raw.settings?.disabledBuiltinBiomes)
          ? raw.settings!.disabledBuiltinBiomes.filter((b) => typeof b === 'string' && ALLOWED_BIOMES.has(b))
          : [],
      },
    };
  } catch {
    return { cars: [], maps: [], props: [], settings: { ...DEFAULT_SETTINGS } };
  }
}

function writeCatalog(catalog: ServerCatalog): void {
  ensureDataDirs();
  const tmpFile = `${CATALOG_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(catalog, null, 2), 'utf8');
  fs.renameSync(tmpFile, CATALOG_FILE);
}

function readAdminAuthRecord(): AdminAuthRecord | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf8')) as Partial<AdminAuthRecord>;
    if (typeof raw.salt === 'string' && typeof raw.hash === 'string' && raw.salt && raw.hash) {
      return { salt: raw.salt, hash: raw.hash, createdAt: Number(raw.createdAt) || Date.now() };
    }
    return null;
  } catch {
    return null;
  }
}

function getEnvAdminPassword(): string {
  const v = process.env.ADMIN_PASSWORD;
  return typeof v === 'string' ? v.trim() : '';
}

function hashPasswordScrypt(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, saltHex, 64);
}

function verifyAdminPassword(candidate: string): boolean {
  const envPw = getEnvAdminPassword();
  if (envPw) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPw).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const stored = readAdminAuthRecord();
  if (!stored) return false;
  const computed = hashPasswordScrypt(candidate, stored.salt);
  const expected = Buffer.from(stored.hash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPassword()) || readAdminAuthRecord() !== null;
}

function issueAdminSession(): AdminSession {
  const now = Date.now();
  for (const [k, v] of adminSessions.entries()) {
    if (v.expiresAt <= now) adminSessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  const session: AdminSession = { token, createdAt: now, expiresAt: now + SESSION_TTL_MS };
  adminSessions.set(token, session);
  return session;
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string') return null;
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

function isValidAdminRequest(req: express.Request): boolean {
  const token = extractBearerToken(req);
  if (!token) return false;
  const session = adminSessions.get(token);
  if (!session) return false;
  if (session.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (!isValidAdminRequest(req)) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  next();
}

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const existing = loginAttempts.get(ip);
  if (!existing || existing.resetAt <= now) {
    return true;
  }
  return existing.count < 10;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const existing = loginAttempts.get(ip);
  if (!existing || existing.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    existing.count += 1;
  }
}

function normalizeFormat(val: unknown): ModelFormat {
  const s = typeof val === 'string' ? val.trim().toLowerCase().replace(/^\./, '') : '';
  if (ALLOWED_FORMATS.has(s as ModelFormat)) return s as ModelFormat;
  return 'glb';
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function resolveConfinedFile(baseDir: string, fileName: string): string | null {
  if (!/^[a-f0-9-]{8,64}\.(glb|gltf|obj|stl)$/.test(fileName)) return null;
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function removeConfinedFile(baseDir: string, fileName: string): void {
  const target = resolveConfinedFile(baseDir, fileName);
  if (!target) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // ignore unlink failure
  }
}

function guessModelMime(fileName: string): string {
  const low = fileName.toLowerCase();
  if (low.endsWith('.glb')) return 'model/gltf-binary';
  if (low.endsWith('.gltf')) return 'model/gltf+json';
  return 'application/octet-stream';
}

function serializePublicCar(c: StoredCarCatalogItem) {
  return {
    ...c,
    url: `/api/files/cars/${c.fileName}`,
  };
}

function serializePublicMap(m: StoredMapCatalogItem) {
  return {
    ...m,
    url: `/api/files/maps/${m.fileName}`,
  };
}

function serializePublicProp(p: StoredPropCatalogItem) {
  return {
    ...p,
    url: `/api/files/props/${p.fileName}`,
  };
}

async function fetchExternalBinarySafe(rawUrl: string, maxBytes = 30 * 1024 * 1024): Promise<{ buf: Buffer; hostname: string; contentType: string }> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let response: Response;
  try {
    response = await fetch(safeUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        Accept: 'model/gltf-binary, model/gltf+json, application/octet-stream, text/plain, */*',
        'User-Agent': 'ApexCircuitModelImporter/1.0',
      },
    });
  } finally {
    clearTimeout(timeout);
  }

  let redirects = 0;
  while (
    response.status >= 300 &&
    response.status < 400 &&
    response.headers.get('location') &&
    redirects < 2
  ) {
    const nextUrlRaw = new URL(response.headers.get('location')!, safeUrl.toString()).toString();
    const nextSafe = await assertSafePublicUrl(nextUrlRaw);
    const rc = new AbortController();
    const rt = setTimeout(() => rc.abort(), 16000);
    try {
      response = await fetch(nextSafe.toString(), {
        method: 'GET',
        signal: rc.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'ApexCircuitModelImporter/1.0' },
      });
    } finally {
      clearTimeout(rt);
    }
    redirects++;
  }

  if (!response.ok) {
    throw new Error(`Remote website responded with HTTP ${response.status}.`);
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`3D model exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw new Error(`3D model exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
  }
  if (buf.byteLength < 16) {
    throw new Error('Downloaded file is too small to be a valid 3D model.');
  }
  return {
    buf,
    hostname: safeUrl.hostname,
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

async function startServer() {
  ensureDataDirs();
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // =========================================================
  // Public Read-Only Game Catalog & Uploaded Model Serving
  // =========================================================
  app.get('/api/catalog', (_req, res) => {
    const catalog = readCatalog();
    res.json({
      cars: catalog.cars.filter((c) => c.published).map(serializePublicCar),
      maps: catalog.maps.filter((m) => m.published).map(serializePublicMap),
      props: catalog.props.filter((p) => p.published).map(serializePublicProp),
      settings: catalog.settings,
    });
  });

  app.get('/api/files/:kind/:filename', (req, res) => {
    const kind = req.params.kind;
    const filename = req.params.filename;
    const baseDir =
      kind === 'cars'
        ? UPLOADS_CARS_DIR
        : kind === 'maps'
          ? UPLOADS_MAPS_DIR
          : kind === 'props'
            ? UPLOADS_PROPS_DIR
            : null;
    if (!baseDir) {
      res.status(404).end();
      return;
    }
    const target = resolveConfinedFile(baseDir, filename);
    if (!target || !fs.existsSync(target)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', guessModelMime(filename));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(target);
  });

  // =========================================================
  // Admin Authentication (Env override or One-Time Setup)
  // =========================================================
  app.get('/api/admin/status', (req, res) => {
    res.json({
      configured: isAdminConfigured(),
      usesEnvSecret: Boolean(getEnvAdminPassword()),
      authenticated: isValidAdminRequest(req),
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    if (getEnvAdminPassword()) {
      res.status(409).json({ error: 'Admin password is managed by server environment configuration.' });
      return;
    }
    if (readAdminAuthRecord() !== null) {
      res.status(409).json({ error: 'Admin account is already claimed. Please sign in.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(password, salt).toString('hex');
    ensureDataDirs();
    const record: AdminAuthRecord = { salt, hash, createdAt: Date.now() };
    try {
      fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), { encoding: 'utf8', flag: 'wx' });
    } catch {
      res.status(409).json({ error: 'Admin account was already configured.' });
      return;
    }
    const session = issueAdminSession();
    res.status(201).json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkLoginRateLimit(ip)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes.' });
      return;
    }
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'Admin password has not been set up yet.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || !verifyAdminPassword(password)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }
    loginAttempts.delete(ip);
    const session = issueAdminSession();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) adminSessions.delete(token);
    res.json({ ok: true });
  });

  // =========================================================
  // Protected Admin Catalog Management Endpoints
  // =========================================================
  app.get('/api/admin/catalog', requireAdmin, (_req, res) => {
    const catalog = readCatalog();
    res.json({
      cars: catalog.cars.map(serializePublicCar),
      maps: catalog.maps.map(serializePublicMap),
      props: catalog.props.map(serializePublicProp),
      settings: catalog.settings,
      activeRooms: rooms.size,
      activePlayers: Array.from(rooms.values()).reduce((sum, r) => sum + r.members.size, 0),
    });
  });

  app.get('/api/admin/rooms', requireAdmin, (_req, res) => {
    const list = Array.from(rooms.values()).map((r) => ({
      roomId: r.roomId,
      trackId: r.trackId,
      status: r.status,
      players: r.members.size,
      laps: r.laps,
      weatherPreset: r.weather.preset,
    }));
    res.json({ rooms: list });
  });

  // Upload car binary (.glb / .gltf / .obj / .stl)
  app.post(
    '/api/admin/cars',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.byteLength < 16) {
        res.status(400).json({ error: 'Uploaded car file is empty or invalid.' });
        return;
      }
      const format = normalizeFormat(req.query.format);
      const name = sanitizeString(req.query.name, 'Race Car', 64);
      const category = sanitizeString(req.query.category, 'GT Class', 32);
      const defaultColor = sanitizeColor(req.query.defaultColor);
      const yawOffsetDeg = [0, 90, 180, 270].includes(Number(req.query.yawOffsetDeg))
        ? Number(req.query.yawOffsetDeg)
        : 0;
      const scale = clampNum(req.query.scale, 0.3, 3.0, 1);
      const topSpeed = Math.round(clampNum(req.query.topSpeed, 1, 10, 7));
      const acceleration = Math.round(clampNum(req.query.acceleration, 1, 10, 7));
      const handling = Math.round(clampNum(req.query.handling, 1, 10, 7));
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin Upload · ${format.toUpperCase()}`, 48);

      const id = `car-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredCarCatalogItem = {
        id,
        name,
        category,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        defaultColor,
        yawOffsetDeg,
        scale,
        topSpeed,
        acceleration,
        handling,
        published: true,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.cars.unshift(item);
      writeCatalog(catalog);
      res.status(201).json({ ok: true, car: serializePublicCar(item) });
    }
  );

  // Import car from external URL directly into server catalog
  app.post('/api/admin/cars/from-url', requireAdmin, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid car model URL.' });
      return;
    }
    try {
      const { buf, hostname } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      const cleanPath = rawUrl.split('?')[0].split('#')[0];
      const extMatch = cleanPath.match(/\.(glb|gltf|obj|stl)$/i);
      const format = normalizeFormat(req.body?.format || extMatch?.[1] || 'glb');
      const fallbackName = cleanPath.split('/').pop()?.replace(/\.(glb|gltf|obj|stl)$/i, '') || 'Imported Car';
      const name = sanitizeString(req.body?.name, fallbackName, 64);
      const category = sanitizeString(req.body?.category, 'GT Class', 32);

      const id = `car-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_CARS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, buf);

      const item: StoredCarCatalogItem = {
        id,
        name,
        category,
        format,
        fileName,
        fileSize: buf.byteLength,
        defaultColor: sanitizeColor(req.body?.defaultColor),
        yawOffsetDeg: [0, 90, 180, 270].includes(Number(req.body?.yawOffsetDeg))
          ? Number(req.body?.yawOffsetDeg)
          : 0,
        scale: clampNum(req.body?.scale, 0.3, 3.0, 1),
        topSpeed: Math.round(clampNum(req.body?.topSpeed, 1, 10, 7)),
        acceleration: Math.round(clampNum(req.body?.acceleration, 1, 10, 7)),
        handling: Math.round(clampNum(req.body?.handling, 1, 10, 7)),
        published: true,
        sourceLabel: `${hostname} · ${format.toUpperCase()}`,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.cars.unshift(item);
      writeCatalog(catalog);
      res.status(201).json({ ok: true, car: serializePublicCar(item) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to import car from URL.' });
    }
  });

  app.patch('/api/admin/cars/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const car = catalog.cars.find((c) => c.id === req.params.id);
    if (!car) {
      res.status(404).json({ error: 'Car not found.' });
      return;
    }
    if (req.body?.name !== undefined) car.name = sanitizeString(req.body.name, car.name, 64);
    if (req.body?.category !== undefined) car.category = sanitizeString(req.body.category, car.category, 32);
    if (req.body?.defaultColor !== undefined) car.defaultColor = sanitizeColor(req.body.defaultColor);
    if (req.body?.yawOffsetDeg !== undefined && [0, 90, 180, 270].includes(Number(req.body.yawOffsetDeg))) {
      car.yawOffsetDeg = Number(req.body.yawOffsetDeg);
    }
    if (req.body?.scale !== undefined) car.scale = clampNum(req.body.scale, 0.3, 3.0, car.scale);
    if (req.body?.topSpeed !== undefined) car.topSpeed = Math.round(clampNum(req.body.topSpeed, 1, 10, car.topSpeed));
    if (req.body?.acceleration !== undefined) car.acceleration = Math.round(clampNum(req.body.acceleration, 1, 10, car.acceleration));
    if (req.body?.handling !== undefined) car.handling = Math.round(clampNum(req.body.handling, 1, 10, car.handling));
    if (req.body?.published !== undefined) car.published = Boolean(req.body.published);
    writeCatalog(catalog);
    res.json({ ok: true, car: serializePublicCar(car) });
  });

  app.delete('/api/admin/cars/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.cars.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Car not found.' });
      return;
    }
    const [removed] = catalog.cars.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_CARS_DIR, removed.fileName);
    res.json({ ok: true });
  });

  // Upload map binary (.glb / .gltf / .obj / .stl)
  app.post(
    '/api/admin/maps',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.byteLength < 16) {
        res.status(400).json({ error: 'Uploaded map file is empty or invalid.' });
        return;
      }
      const format = normalizeFormat(req.query.format);
      const name = sanitizeString(req.query.name, 'Custom Map', 64);
      const biomeRaw = typeof req.query.biome === 'string' ? req.query.biome.toLowerCase() : 'grandprix';
      const biome = ALLOWED_BIOMES.has(biomeRaw) ? biomeRaw : 'grandprix';
      const modelScale = clampNum(req.query.modelScale, 0.2, 6.0, 1);
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin Upload · ${format.toUpperCase()}`, 48);

      const id = `map-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_MAPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredMapCatalogItem = {
        id,
        name,
        biome,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        modelScale,
        published: true,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.maps.unshift(item);
      writeCatalog(catalog);
      res.status(201).json({ ok: true, map: serializePublicMap(item) });
    }
  );

  // Import map from external URL directly into server catalog
  app.post('/api/admin/maps/from-url', requireAdmin, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid map model URL.' });
      return;
    }
    try {
      const { buf, hostname } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      const cleanPath = rawUrl.split('?')[0].split('#')[0];
      const extMatch = cleanPath.match(/\.(glb|gltf|obj|stl)$/i);
      const format = normalizeFormat(req.body?.format || extMatch?.[1] || 'glb');
      const fallbackName = cleanPath.split('/').pop()?.replace(/\.(glb|gltf|obj|stl)$/i, '') || 'Imported Map';
      const name = sanitizeString(req.body?.name, fallbackName, 64);
      const biomeRaw = typeof req.body?.biome === 'string' ? req.body.biome.toLowerCase() : 'grandprix';
      const biome = ALLOWED_BIOMES.has(biomeRaw) ? biomeRaw : 'grandprix';
      const modelScale = clampNum(req.body?.modelScale, 0.2, 6.0, 1);

      const id = `map-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_MAPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, buf);

      const item: StoredMapCatalogItem = {
        id,
        name,
        biome,
        format,
        fileName,
        fileSize: buf.byteLength,
        modelScale,
        published: true,
        sourceLabel: `${hostname} · ${format.toUpperCase()}`,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.maps.unshift(item);
      writeCatalog(catalog);
      res.status(201).json({ ok: true, map: serializePublicMap(item) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to import map from URL.' });
    }
  });

  app.patch('/api/admin/maps/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const map = catalog.maps.find((m) => m.id === req.params.id);
    if (!map) {
      res.status(404).json({ error: 'Map not found.' });
      return;
    }
    if (req.body?.name !== undefined) map.name = sanitizeString(req.body.name, map.name, 64);
    if (typeof req.body?.biome === 'string' && ALLOWED_BIOMES.has(req.body.biome)) {
      map.biome = req.body.biome;
    }
    if (req.body?.modelScale !== undefined) {
      map.modelScale = clampNum(req.body.modelScale, 0.2, 6.0, map.modelScale);
    }
    if (req.body?.published !== undefined) map.published = Boolean(req.body.published);
    writeCatalog(catalog);
    res.json({ ok: true, map: serializePublicMap(map) });
  });

  app.delete('/api/admin/maps/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.maps.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Map not found.' });
      return;
    }
    const [removed] = catalog.maps.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_MAPS_DIR, removed.fileName);
    res.json({ ok: true });
  });

  // Upload world environment prop binary (tree / house / shop / banner)
  app.post(
    '/api/admin/props',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.byteLength < 16) {
        res.status(400).json({ error: 'Uploaded prop file is empty or invalid.' });
        return;
      }
      const kindRaw = typeof req.query.kind === 'string' ? req.query.kind.toLowerCase() : '';
      if (!ALLOWED_PROP_KINDS.has(kindRaw as EnvPropKind)) {
        res.status(400).json({ error: 'Invalid prop category (must be tree, house, shop, or banner).' });
        return;
      }
      const kind = kindRaw as EnvPropKind;
      const format = normalizeFormat(req.query.format);
      const name = sanitizeString(req.query.name, `Custom ${kind}`, 64);
      const scale = clampNum(req.query.scale, 0.25, 4.0, 1);
      const yawOffsetDeg = [0, 90, 180, 270].includes(Number(req.query.yawOffsetDeg))
        ? Number(req.query.yawOffsetDeg)
        : 0;
      const sourceLabel = sanitizeString(req.query.sourceLabel, `Admin · ${kind.toUpperCase()} · ${format.toUpperCase()}`, 48);

      const id = `prop-${crypto.randomUUID().slice(0, 12)}`;
      const fileName = `${crypto.randomUUID()}.${format}`;
      const dest = resolveConfinedFile(UPLOADS_PROPS_DIR, fileName);
      if (!dest) {
        res.status(400).json({ error: 'Invalid target file path.' });
        return;
      }
      fs.writeFileSync(dest, bodyBuf);

      const item: StoredPropCatalogItem = {
        id,
        kind,
        name,
        format,
        fileName,
        fileSize: bodyBuf.byteLength,
        scale,
        yawOffsetDeg,
        published: true,
        sourceLabel,
        createdAt: Date.now(),
      };
      const catalog = readCatalog();
      catalog.props.unshift(item);
      writeCatalog(catalog);
      res.status(201).json({ ok: true, prop: serializePublicProp(item) });
    }
  );

  app.patch('/api/admin/props/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const prop = catalog.props.find((p) => p.id === req.params.id);
    if (!prop) {
      res.status(404).json({ error: 'Prop not found.' });
      return;
    }
    if (req.body?.name !== undefined) prop.name = sanitizeString(req.body.name, prop.name, 64);
    if (typeof req.body?.kind === 'string' && ALLOWED_PROP_KINDS.has(req.body.kind as EnvPropKind)) {
      prop.kind = req.body.kind as EnvPropKind;
    }
    if (req.body?.scale !== undefined) prop.scale = clampNum(req.body.scale, 0.25, 4.0, prop.scale);
    if (req.body?.yawOffsetDeg !== undefined && [0, 90, 180, 270].includes(Number(req.body.yawOffsetDeg))) {
      prop.yawOffsetDeg = Number(req.body.yawOffsetDeg);
    }
    if (req.body?.published !== undefined) prop.published = Boolean(req.body.published);
    writeCatalog(catalog);
    res.json({ ok: true, prop: serializePublicProp(prop) });
  });

  app.delete('/api/admin/props/:id', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const idx = catalog.props.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Prop not found.' });
      return;
    }
    const [removed] = catalog.props.splice(idx, 1);
    writeCatalog(catalog);
    removeConfinedFile(UPLOADS_PROPS_DIR, removed.fileName);
    res.json({ ok: true });
  });

  app.patch('/api/admin/settings', requireAdmin, (req, res) => {
    const catalog = readCatalog();
    const s = catalog.settings;
    if (req.body?.title !== undefined) s.title = sanitizeString(req.body.title, s.title, 40);
    if (req.body?.subtitle !== undefined) s.subtitle = sanitizeString(req.body.subtitle, s.subtitle, 60);
    if (req.body?.defaultWeatherPreset !== undefined) {
      s.defaultWeatherPreset = sanitizeString(req.body.defaultWeatherPreset, s.defaultWeatherPreset, 24);
    }
    if (req.body?.defaultLaps !== undefined) s.defaultLaps = Math.round(clampNum(req.body.defaultLaps, 1, 10, s.defaultLaps));
    if (req.body?.defaultAiOpponents !== undefined) {
      s.defaultAiOpponents = Math.round(clampNum(req.body.defaultAiOpponents, 0, 5, s.defaultAiOpponents));
    }
    if (req.body?.allowWeatherChange !== undefined) s.allowWeatherChange = Boolean(req.body.allowWeatherChange);
    if (req.body?.allowMultiplayer !== undefined) s.allowMultiplayer = Boolean(req.body.allowMultiplayer);
    if (req.body?.builtinTracksEnabled !== undefined) s.builtinTracksEnabled = Boolean(req.body.builtinTracksEnabled);
    if (Array.isArray(req.body?.disabledBuiltinBiomes)) {
      s.disabledBuiltinBiomes = req.body.disabledBuiltinBiomes.filter(
        (b: unknown): b is string => typeof b === 'string' && ALLOWED_BIOMES.has(b)
      );
    }
    if (req.body?.allowDamage !== undefined) s.allowDamage = Boolean(req.body.allowDamage);
    if (req.body?.allowTraffic !== undefined) s.allowTraffic = Boolean(req.body.allowTraffic);
    if (req.body?.allowCarCustomization !== undefined) s.allowCarCustomization = Boolean(req.body.allowCarCustomization);
    if (req.body?.maxPlayersPerRoom !== undefined) {
      s.maxPlayersPerRoom = Math.round(clampNum(req.body.maxPlayersPerRoom, 2, 8, s.maxPlayersPerRoom));
    }
    if (req.body?.announcement !== undefined) {
      s.announcement = typeof req.body.announcement === 'string'
        ? req.body.announcement.replace(/[<>]/g, '').trim().slice(0, 140)
        : '';
    }
    writeCatalog(catalog);
    res.json({ ok: true, settings: s });
  });

  // Health & active public room list endpoint
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: serializePublicRooms() });
  });

  // Admin-only external URL proxy for importing road data or 3D models
  app.post('/api/import-model', requireAdmin, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a valid 3D model URL.' });
      return;
    }
    try {
      const { buf, hostname, contentType } = await fetchExternalBinarySafe(rawUrl, 30 * 1024 * 1024);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Source-Host', hostname);
      res.send(buf);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch 3D model from URL.' });
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const broadcastPublicRooms = () => {
    const raw = JSON.stringify({ type: 'rooms:list', rooms: serializePublicRooms() });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 12);
    let currentRoomId: string | null = null;

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const createPublicRoom = (msg: Record<string, unknown>): Room => {
      const roomId = generateRoomCode();
      const name = sanitizeString(msg.name, 'Driver', 20);
      const color = sanitizeColor(msg.color);
      const trackId = sanitizeString(msg.trackId, 'grandprix-01', 64);
      const customTrack = sanitizeCustomTrack(msg.customTrack);
      const trackName = sanitizeString(
        msg.trackName,
        typeof customTrack?.name === 'string' ? customTrack.name : 'Grand Prix Circuit',
        64
      );
      const roomName = sanitizeString(msg.roomName, `${name}'s Lobby`, 40);
      const weather = sanitizeWeather(msg.weather, DEFAULT_WEATHER);
      const laps = Math.max(1, Math.min(10, Number(msg.laps) || 3));

      const member: Member = {
        id: clientId,
        name,
        color,
        isHost: true,
        ready: true,
        finished: false,
        finishTimeMs: null,
        lap: 1,
        progress: 0,
        ws,
      };
      const room: Room = {
        roomId,
        roomName,
        hostId: clientId,
        trackId,
        trackName,
        customTrack,
        weather,
        laps,
        status: 'lobby',
        countdownValue: 0,
        raceStartTime: null,
        members: new Map([[clientId, member]]),
        countdownTimer: null,
      };
      rooms.set(roomId, room);
      currentRoomId = roomId;
      send({ type: 'room:state', room: serializeRoom(room) });
      broadcastPublicRooms();
      return room;
    };

    const leaveCurrentRoom = () => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      currentRoomId = null;
      if (!room) return;
      room.members.delete(clientId);
      if (room.members.size === 0) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        rooms.delete(room.roomId);
        broadcastPublicRooms();
        return;
      }
      if (room.hostId === clientId) {
        const nextHost = room.members.values().next().value;
        if (nextHost) {
          room.hostId = nextHost.id;
          nextHost.isHost = true;
        }
      }
      broadcast(room, { type: 'room:state', room: serializeRoom(room) });
      broadcast(room, { type: 'player:left', id: clientId });
      broadcastPublicRooms();
    };

    send({ type: 'welcome', id: clientId });
    send({ type: 'rooms:list', rooms: serializePublicRooms() });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'rooms:request') {
        send({ type: 'rooms:list', rooms: serializePublicRooms() });
        return;
      }

      if (type === 'room:create') {
        leaveCurrentRoom();
        createPublicRoom(msg);
        return;
      }

      if (type === 'room:quickplay') {
        leaveCurrentRoom();
        const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
        const openLobby = Array.from(rooms.values()).find(
          (r) => r.status === 'lobby' && r.members.size < maxPlayers
        );
        if (openLobby) {
          const member: Member = {
            id: clientId,
            name: sanitizeString(msg.name, 'Driver', 20),
            color: sanitizeColor(msg.color),
            isHost: false,
            ready: true,
            finished: false,
            finishTimeMs: null,
            lap: 1,
            progress: 0,
            ws,
          };
          openLobby.members.set(clientId, member);
          currentRoomId = openLobby.roomId;
          broadcast(openLobby, { type: 'room:state', room: serializeRoom(openLobby) });
          broadcastPublicRooms();
        } else {
          createPublicRoom(msg);
        }
        return;
      }

      if (type === 'room:join') {
        leaveCurrentRoom();
        const code = sanitizeString(msg.roomId, '', 8).toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send({ type: 'room:error', error: `Room "${code}" was not found.` });
          return;
        }
        const maxPlayers = Math.max(2, Math.min(8, readCatalog().settings.maxPlayersPerRoom || 8));
        if (room.members.size >= maxPlayers) {
          send({ type: 'room:error', error: `This room is full (max ${maxPlayers} racers).` });
          return;
        }
        const member: Member = {
          id: clientId,
          name: sanitizeString(msg.name, 'Driver', 20),
          color: sanitizeColor(msg.color),
          isHost: false,
          ready: true,
          finished: false,
          finishTimeMs: null,
          lap: 1,
          progress: 0,
          ws,
        };
        room.members.set(clientId, member);
        currentRoomId = room.roomId;
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom();
        send({ type: 'room:left' });
        return;
      }

      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const member = room.members.get(clientId);
      if (!member) return;

      if (type === 'player:profile') {
        if (typeof msg.name === 'string') member.name = sanitizeString(msg.name, member.name, 20);
        if (typeof msg.color === 'string') member.color = sanitizeColor(msg.color);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        if (member.isHost) broadcastPublicRooms();
        return;
      }

      if (type === 'room:config' && room.hostId === clientId) {
        if (typeof msg.trackId === 'string') room.trackId = sanitizeString(msg.trackId, room.trackId, 64);
        if (typeof msg.trackName === 'string') room.trackName = sanitizeString(msg.trackName, room.trackName, 64);
        if ('customTrack' in msg) room.customTrack = sanitizeCustomTrack(msg.customTrack);
        if (msg.weather) room.weather = sanitizeWeather(msg.weather, room.weather);
        if (msg.laps !== undefined) room.laps = Math.max(1, Math.min(10, Number(msg.laps) || room.laps));
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'room:ready') {
        member.ready = Boolean(msg.ready);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:start' && room.hostId === clientId) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        room.status = 'countdown';
        room.countdownValue = 3;
        for (const m of room.members.values()) {
          m.finished = false;
          m.finishTimeMs = null;
          m.lap = 1;
          m.progress = 0;
        }
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcast(room, { type: 'race:countdown', value: 3 });
        broadcastPublicRooms();

        room.countdownTimer = setInterval(() => {
          room.countdownValue--;
          if (room.countdownValue > 0) {
            broadcast(room, { type: 'race:countdown', value: room.countdownValue });
            broadcast(room, { type: 'room:state', room: serializeRoom(room) });
          } else {
            if (room.countdownTimer) clearInterval(room.countdownTimer);
            room.countdownTimer = null;
            room.status = 'racing';
            room.raceStartTime = Date.now();
            broadcast(room, { type: 'race:go', startTime: room.raceStartTime });
            broadcast(room, { type: 'room:state', room: serializeRoom(room) });
            broadcastPublicRooms();
          }
        }, 1000);
        return;
      }

      if (type === 'race:reset' && room.hostId === clientId) {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        room.countdownTimer = null;
        room.status = 'lobby';
        room.countdownValue = 0;
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        broadcastPublicRooms();
        return;
      }

      if (type === 'player:state') {
        const s = msg.state as Record<string, unknown> | undefined;
        if (!s || typeof s !== 'object') return;
        const safeState = {
          id: clientId,
          name: member.name,
          color: member.color,
          x: Number(s.x) || 0,
          y: Number(s.y) || 0,
          z: Number(s.z) || 0,
          yaw: Number(s.yaw) || 0,
          pitch: Number(s.pitch) || 0,
          roll: Number(s.roll) || 0,
          speedKmh: Math.max(0, Math.min(400, Number(s.speedKmh) || 0)),
          steerAngle: Math.max(-1, Math.min(1, Number(s.steerAngle) || 0)),
          braking: Boolean(s.braking),
          lap: Math.max(1, Math.min(20, Number(s.lap) || 1)),
          progress: Number(s.progress) || 0,
          finished: Boolean(s.finished),
          finishTimeMs: s.finishTimeMs !== null ? Number(s.finishTimeMs) : null,
          bestLapMs: s.bestLapMs !== null ? Number(s.bestLapMs) : null,
          lastUpdate: Date.now(),
        };
        member.lap = safeState.lap;
        member.progress = safeState.progress;
        if (safeState.finished && !member.finished) {
          member.finished = true;
          member.finishTimeMs = safeState.finishTimeMs;
          broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        }
        broadcast(room, { type: 'player:state', state: safeState }, clientId);
        return;
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom();
    });
  });

  // Mount Vite middleware in dev, or serve static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Apex Circuit server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import JSZip from 'jszip';

export type AdminRole =
  | 'super_admin'
  | 'asset_manager'
  | 'game_content_manager'
  | 'shop_manager'
  | 'support_admin';

export const ALL_ADMIN_ROLES: AdminRole[] = [
  'super_admin',
  'asset_manager',
  'game_content_manager',
  'shop_manager',
  'support_admin',
];

export const ROLE_PERMISSIONS: Record<AdminRole, string[]> = {
  super_admin: ['*'],
  asset_manager: ['dashboard', 'cars', 'zip', 'nature', 'env', 'tracks', 'assets', 'logs'],
  game_content_manager: ['dashboard', 'tracks', 'career', 'weather', 'banners', 'multiplayer', 'settings', 'logs'],
  shop_manager: ['dashboard', 'shop', 'pricing', 'economy', 'banners', 'logs'],
  support_admin: ['dashboard', 'players', 'support', 'logs'],
};

export interface AdminAccountRecord {
  id: string;
  username: string;
  role: AdminRole;
  salt: string;
  hash: string;
  active: boolean;
  createdAt: number;
}

export interface AdminSessionInfo {
  token: string;
  adminId: string;
  username: string;
  role: AdminRole;
  createdAt: number;
  expiresAt: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  actor: string;
  role: AdminRole;
  action: string;
  target: string;
  details: string;
}

export interface ZipImportRecord {
  id: string;
  fileName: string;
  totalFiles: number;
  importedCount: number;
  skippedCount: number;
  rejectedCount: number;
  importedAt: number;
  actor: string;
  items: Array<{
    name: string;
    category: string;
    size: number;
    status: 'imported' | 'skipped' | 'rejected';
    reason?: string;
  }>;
}

export interface BackupRecord {
  id: string;
  fileName: string;
  label: string;
  sizeBytes: number;
  createdAt: number;
  actor: string;
  includes: string[];
}

export interface PlayerDirectoryEntry {
  playerKey: string;
  playerName: string;
  level: number;
  xp: number;
  credits: number;
  diamonds: number;
  totalRaces: number;
  wins: number;
  careerCompleted: number;
  ownedCarIds: string[];
  achievementsCount: number;
  cleanRacesCount: number;
  totalCoinsEarned: number;
  totalCoinsSpent: number;
  status: 'active' | 'restricted' | 'banned';
  restrictionReason?: string;
  suspiciousFlag?: boolean;
  lastSeenAt: number;
  recentRaceSummary?: string;
  perCarUpgrades?: Record<string, Record<string, number>>;
  upgradeHistory?: Array<{
    txId: string;
    carId: string;
    part: string;
    fromLevel: number;
    toLevel: number;
    cost: number;
    timestamp: number;
  }>;
  processedUpgradeTxIds?: string[];
}

export interface SupportTicket {
  id: string;
  playerKey: string;
  playerName: string;
  subject: string;
  category: 'bug' | 'account' | 'economy' | 'multiplayer' | 'suggestion';
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

const DATA_ROOT = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_BANNERS_DIR = path.resolve(DATA_ROOT, 'uploads', 'banners');
export const UPLOADS_SHOP_DIR = path.resolve(DATA_ROOT, 'uploads', 'shop');
export const BACKUPS_DIR = path.resolve(DATA_ROOT, 'backups');
const AUDIT_FILE = path.resolve(DATA_ROOT, 'audit.json');
const ADMINS_FILE = path.resolve(DATA_ROOT, 'admins.json');
const ZIP_IMPORTS_FILE = path.resolve(DATA_ROOT, 'zip-imports.json');
const PLAYERS_FILE = path.resolve(DATA_ROOT, 'players.json');
const SUPPORT_FILE = path.resolve(DATA_ROOT, 'support.json');
const BACKUPS_INDEX_FILE = path.resolve(DATA_ROOT, 'backups-index.json');

const DANGEROUS_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.php', '.py', '.rb', '.pl',
  '.sh', '.bash', '.zsh', '.bat', '.cmd', '.ps1', '.exe', '.dll', '.so',
  '.dylib', '.bin', '.msi', '.apk', '.jar', '.html', '.htm', '.svg', '.xhtml',
  '.xml', '.wasm',
]);

const ALLOWED_MODEL_EXTS = new Set(['.glb', '.gltf', '.obj', '.stl']);
const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export function ensurePart3Dirs(): void {
  fs.mkdirSync(UPLOADS_BANNERS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_SHOP_DIR, { recursive: true });
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

export function hashPasswordScrypt(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, saltHex, 64);
}

export function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensurePart3Dirs();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function readAdminAccounts(): AdminAccountRecord[] {
  const list = readJsonSafe<AdminAccountRecord[]>(ADMINS_FILE, []);
  return Array.isArray(list) ? list : [];
}

export function writeAdminAccounts(list: AdminAccountRecord[]): void {
  writeJsonAtomic(ADMINS_FILE, list);
}

export function toPublicAdminAccount(a: AdminAccountRecord) {
  return {
    id: a.id,
    username: a.username,
    role: a.role,
    active: a.active,
    createdAt: a.createdAt,
  };
}

export function roleHasPermission(role: AdminRole, perm: string): boolean {
  if (role === 'super_admin') return true;
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes('*') || list.includes(perm);
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const logs = readAuditLogs();
  const item: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 10)}`,
    timestamp: Date.now(),
    actor: String(entry.actor || 'admin').slice(0, 48),
    role: entry.role,
    action: String(entry.action || 'action').slice(0, 64),
    target: String(entry.target || '').slice(0, 96),
    details: String(entry.details || '').slice(0, 240),
  };
  logs.unshift(item);
  writeJsonAtomic(AUDIT_FILE, logs.slice(0, 500));
  return item;
}

export function readAuditLogs(): AuditLogEntry[] {
  const list = readJsonSafe<AuditLogEntry[]>(AUDIT_FILE, []);
  return Array.isArray(list) ? list : [];
}

export function readZipImports(): ZipImportRecord[] {
  const list = readJsonSafe<ZipImportRecord[]>(ZIP_IMPORTS_FILE, []);
  return Array.isArray(list) ? list : [];
}

export function appendZipImport(record: ZipImportRecord): void {
  const list = readZipImports();
  list.unshift(record);
  writeJsonAtomic(ZIP_IMPORTS_FILE, list.slice(0, 100));
}

export function readPlayers(): Record<string, PlayerDirectoryEntry> {
  const obj = readJsonSafe<Record<string, PlayerDirectoryEntry>>(PLAYERS_FILE, {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function writePlayers(map: Record<string, PlayerDirectoryEntry>): void {
  writeJsonAtomic(PLAYERS_FILE, map);
}

export function readSupportTickets(): SupportTicket[] {
  const list = readJsonSafe<SupportTicket[]>(SUPPORT_FILE, []);
  return Array.isArray(list) ? list : [];
}

export function writeSupportTickets(list: SupportTicket[]): void {
  writeJsonAtomic(SUPPORT_FILE, list.slice(0, 500));
}

export function readBackupIndex(): BackupRecord[] {
  const list = readJsonSafe<BackupRecord[]>(BACKUPS_INDEX_FILE, []);
  return Array.isArray(list) ? list : [];
}

export function writeBackupIndex(list: BackupRecord[]): void {
  writeJsonAtomic(BACKUPS_INDEX_FILE, list.slice(0, 100));
}

export function resolveConfinedImageFile(baseDir: string, fileName: string): string | null {
  if (!/^[a-f0-9-]{8,64}\.(png|jpg|jpeg|webp)$/.test(fileName)) return null;
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

export function resolveConfinedBackupFile(fileName: string): string | null {
  if (!/^backup-[a-zA-Z0-9_-]{6,64}\.json$/.test(fileName)) return null;
  const resolved = path.resolve(BACKUPS_DIR, fileName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
  return resolved;
}

export function guessImageMime(fileName: string): string {
  const low = fileName.toLowerCase();
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function validateImageMagic(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.byteLength < 12) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function validateModelMagic(buf: Buffer, format: 'glb' | 'gltf' | 'obj' | 'stl'): boolean {
  if (buf.byteLength < 12) return false;
  if (format === 'glb') {
    if (buf.byteLength < 12) return false;
    const magic = buf.readUInt32LE(0);
    if (magic !== 0x46546c67) return false; // "glTF"
    const version = buf.readUInt32LE(4);
    if (version !== 2 && version !== 1) return false;
    const declaredLen = buf.readUInt32LE(8);
    if (declaredLen < 12 || declaredLen > buf.byteLength + 16) return false;
    return true;
  }
  if (buf.byteLength < 16) return false;
  if (format === 'gltf') {
    const head = buf.subarray(0, 512).toString('utf8').trimStart();
    return head.startsWith('{');
  }
  return true;
}

export function isZipPathSafe(entryPath: string): boolean {
  if (!entryPath || entryPath.length > 260) return false;
  if (entryPath.includes('\0')) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryPath)) return false;
  const parts = entryPath.split(/[\\/]+/);
  return parts.every((p) => p !== '..' && p !== '.');
}

export function computeDirSizeBytes(dirPath: string): number {
  let total = 0;
  if (!fs.existsSync(dirPath)) return 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += computeDirSizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // ignore
      }
    }
  }
  return total;
}

export interface InspectedZipEntry {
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

const MAX_ZIP_FILES = 120;
const MAX_ZIP_ENTRY_BYTES = 45 * 1024 * 1024;
const MAX_ZIP_TOTAL_UNCOMPRESSED = 180 * 1024 * 1024;

export async function inspectZipBuffer(
  buf: Buffer,
  existingNames: Set<string>
): Promise<{ valid: boolean; entries: InspectedZipEntry[]; totalUncompressed: number; error?: string }> {
  if (buf.byteLength < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return { valid: false, entries: [], totalUncompressed: 0, error: 'File is not a valid ZIP archive.' };
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    return { valid: false, entries: [], totalUncompressed: 0, error: 'Unable to parse ZIP archive.' };
  }

  const allPaths = Object.keys(zip.files);
  const allFileNamesLower = new Set(
    allPaths
      .filter((p) => !zip.files[p].dir)
      .map((p) => path.posix.basename(p).toLowerCase())
  );

  const entries: InspectedZipEntry[] = [];
  let totalUncompressed = 0;

  for (const rawPath of allPaths) {
    const file = zip.files[rawPath];
    if (file.dir) continue;
    if (rawPath.startsWith('__MACOSX/') || path.posix.basename(rawPath).startsWith('._')) continue;

    if (entries.length >= MAX_ZIP_FILES) {
      return {
        valid: false,
        entries,
        totalUncompressed,
        error: `ZIP contains more than ${MAX_ZIP_FILES} files.`,
      };
    }

    const baseName = path.posix.basename(rawPath);
    const ext = path.posix.extname(baseName).toLowerCase();

    if (!isZipPathSafe(rawPath)) {
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size: 0,
        kind: 'invalid',
        suggestedCategory: 'skip',
        duplicate: false,
        missingDeps: [],
        reason: 'Unsafe path traversal detected and blocked.',
      });
      continue;
    }

    if (DANGEROUS_EXTS.has(ext)) {
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size: 0,
        kind: 'invalid',
        suggestedCategory: 'skip',
        duplicate: false,
        missingDeps: [],
        reason: `Blocked unsupported/executable file type (${ext}).`,
      });
      continue;
    }

    const data = await file.async('nodebuffer');
    const size = data.byteLength;
    totalUncompressed += size;
    if (totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED) {
      return {
        valid: false,
        entries,
        totalUncompressed,
        error: 'ZIP uncompressed size exceeds the 180 MB security limit.',
      };
    }
    if (size > MAX_ZIP_ENTRY_BYTES) {
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size,
        kind: 'invalid',
        suggestedCategory: 'skip',
        duplicate: false,
        missingDeps: [],
        reason: 'File exceeds the 45 MB per-asset limit.',
      });
      continue;
    }

    const stem = baseName.replace(/\.[^.]+$/, '').toLowerCase();
    const lowPath = rawPath.toLowerCase();
    let suggestedCategory: InspectedZipEntry['suggestedCategory'] = 'environment';
    if (lowPath.includes('car') || lowPath.includes('vehicle') || lowPath.includes('sport') || lowPath.includes('gt')) {
      suggestedCategory = 'car';
    } else if (lowPath.includes('tree') || lowPath.includes('pine') || lowPath.includes('palm') || lowPath.includes('oak')) {
      suggestedCategory = 'tree';
    } else if (lowPath.includes('bush') || lowPath.includes('grass') || lowPath.includes('flower') || lowPath.includes('plant')) {
      suggestedCategory = 'nature';
    } else if (lowPath.includes('house') || lowPath.includes('building') || lowPath.includes('city')) {
      suggestedCategory = 'building';
    } else if (lowPath.includes('banner') || lowPath.includes('promo')) {
      suggestedCategory = 'banner';
    } else if (lowPath.includes('shop') || lowPath.includes('thumb')) {
      suggestedCategory = 'shop';
    }

    if (ALLOWED_MODEL_EXTS.has(ext)) {
      const fmt = ext.slice(1) as 'glb' | 'gltf' | 'obj' | 'stl';
      if (!validateModelMagic(data, fmt)) {
        entries.push({
          path: rawPath,
          fileName: baseName,
          ext,
          size,
          kind: 'invalid',
          suggestedCategory: 'skip',
          duplicate: false,
          missingDeps: [],
          reason: `Invalid ${fmt.toUpperCase()} file signature.`,
        });
        continue;
      }
      const missingDeps: string[] = [];
      if (fmt === 'gltf') {
        try {
          const parsed = JSON.parse(data.toString('utf8')) as {
            buffers?: Array<{ uri?: string }>;
            images?: Array<{ uri?: string }>;
          };
          for (const ref of [...(parsed.buffers || []), ...(parsed.images || [])]) {
            if (typeof ref.uri === 'string' && !ref.uri.startsWith('data:')) {
              const depName = path.posix.basename(ref.uri.split('?')[0]).toLowerCase();
              if (!allFileNamesLower.has(depName)) missingDeps.push(ref.uri);
            }
          }
        } catch {
          entries.push({
            path: rawPath,
            fileName: baseName,
            ext,
            size,
            kind: 'invalid',
            suggestedCategory: 'skip',
            duplicate: false,
            missingDeps: [],
            reason: 'Malformed GLTF JSON.',
          });
          continue;
        }
      }
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size,
        kind: 'model',
        suggestedCategory,
        duplicate: existingNames.has(stem),
        missingDeps,
      });
    } else if (ALLOWED_IMAGE_EXTS.has(ext)) {
      if (!validateImageMagic(data)) {
        entries.push({
          path: rawPath,
          fileName: baseName,
          ext,
          size,
          kind: 'invalid',
          suggestedCategory: 'skip',
          duplicate: false,
          missingDeps: [],
          reason: 'Image content does not match allowed PNG/JPG/WEBP signature.',
        });
        continue;
      }
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size,
        kind: 'image',
        suggestedCategory: suggestedCategory === 'shop' ? 'shop' : 'banner',
        duplicate: existingNames.has(stem),
        missingDeps: [],
      });
    } else if (ext === '.bin' || ext === '.mtl') {
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size,
        kind: 'dependency',
        suggestedCategory: 'skip',
        duplicate: false,
        missingDeps: [],
        reason: 'Supporting mesh/material file (use embedded GLB when possible).',
      });
    } else {
      entries.push({
        path: rawPath,
        fileName: baseName,
        ext,
        size,
        kind: 'invalid',
        suggestedCategory: 'skip',
        duplicate: false,
        missingDeps: [],
        reason: `Unsupported file extension (${ext || 'none'}).`,
      });
    }
  }

  return { valid: true, entries, totalUncompressed };
}

export function getRequestAdmin(req: express.Request): AdminSessionInfo | null {
  return (req as unknown as { adminSession?: AdminSessionInfo }).adminSession ?? null;
}

export function setRequestAdmin(req: express.Request, session: AdminSessionInfo): void {
  (req as unknown as { adminSession?: AdminSessionInfo }).adminSession = session;
}

export interface PersistedAdminSessionRecord {
  tokenHash: string;
  adminId: string;
  username: string;
  role: AdminRole;
  createdAt: number;
  expiresAt: number;
}

export const ADMIN_SESSIONS_FILE = path.resolve(DATA_ROOT, 'admin-sessions.json');
const MAX_PERSISTED_SESSIONS = 64;

export function hashAdminToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function writeSessionsAtomic(filePath: string, records: PersistedAdminSessionRecord[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(records.slice(0, MAX_PERSISTED_SESSIONS), null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function readPersistedAdminSessions(
  filePath = ADMIN_SESSIONS_FILE,
  now = Date.now()
): PersistedAdminSessionRecord[] {
  const list = readJsonSafe<PersistedAdminSessionRecord[]>(filePath, []);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (s) =>
      s &&
      typeof s.tokenHash === 'string' &&
      s.tokenHash.length === 64 &&
      typeof s.adminId === 'string' &&
      typeof s.username === 'string' &&
      ALL_ADMIN_ROLES.includes(s.role) &&
      typeof s.expiresAt === 'number' &&
      s.expiresAt > now
  );
}

export function savePersistedAdminSession(
  session: AdminSessionInfo,
  filePath = ADMIN_SESSIONS_FILE,
  now = Date.now()
): void {
  const tokenHash = hashAdminToken(session.token);
  const existing = readPersistedAdminSessions(filePath, now).filter((s) => s.tokenHash !== tokenHash);
  existing.unshift({
    tokenHash,
    adminId: session.adminId,
    username: session.username,
    role: session.role,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  });
  writeSessionsAtomic(filePath, existing);
}

export function findPersistedAdminSession(
  token: string,
  filePath = ADMIN_SESSIONS_FILE,
  now = Date.now()
): PersistedAdminSessionRecord | null {
  if (!token) return null;
  const targetHash = hashAdminToken(token);
  const list = readPersistedAdminSessions(filePath, now);
  return list.find((s) => s.tokenHash === targetHash) ?? null;
}

export function touchPersistedAdminSession(
  token: string,
  newExpiresAt: number,
  filePath = ADMIN_SESSIONS_FILE,
  now = Date.now()
): void {
  const targetHash = hashAdminToken(token);
  const list = readPersistedAdminSessions(filePath, now);
  const hit = list.find((s) => s.tokenHash === targetHash);
  if (!hit) return;
  hit.expiresAt = newExpiresAt;
  writeSessionsAtomic(filePath, list);
}

export function removePersistedAdminSession(token: string, filePath = ADMIN_SESSIONS_FILE): void {
  if (!token) return;
  const targetHash = hashAdminToken(token);
  const list = readPersistedAdminSessions(filePath, Date.now());
  const next = list.filter((s) => s.tokenHash !== targetHash);
  if (next.length !== list.length || fs.existsSync(filePath)) {
    writeSessionsAtomic(filePath, next);
  }
}

export function revokePersistedSessionsForAdmin(adminId: string, filePath = ADMIN_SESSIONS_FILE): void {
  if (!adminId) return;
  const list = readPersistedAdminSessions(filePath, Date.now());
  const next = list.filter((s) => s.adminId !== adminId);
  if (next.length !== list.length) {
    writeSessionsAtomic(filePath, next);
  }
}

export function signStatelessAdminToken(
  payload: {
    adminId: string;
    username: string;
    role: AdminRole;
    createdAt: number;
    expiresAt: number;
  },
  signingKey: Buffer
): string {
  const data = Buffer.from(
    JSON.stringify({
      jti: crypto.randomBytes(16).toString('hex'),
      aid: payload.adminId,
      usr: payload.username,
      rol: payload.role,
      iat: payload.createdAt,
      exp: payload.expiresAt,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(data).digest('hex');
  return `drv1.${data}.${sig}`;
}

export function verifyStatelessAdminToken(
  token: string,
  signingKey: Buffer,
  now = Date.now()
): AdminSessionInfo | null {
  if (!token || !token.startsWith('drv1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, data, sigHex] = parts;
  if (!data || !/^[a-f0-9]{64}$/i.test(sigHex)) return null;
  const expectedSig = crypto.createHmac('sha256', signingKey).update(data).digest();
  const actualSig = Buffer.from(sigHex, 'hex');
  if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      aid?: unknown;
      usr?: unknown;
      rol?: unknown;
      iat?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.aid !== 'string' ||
      typeof parsed.usr !== 'string' ||
      typeof parsed.rol !== 'string' ||
      !ALL_ADMIN_ROLES.includes(parsed.rol as AdminRole) ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      token,
      adminId: parsed.aid,
      username: parsed.usr,
      role: parsed.rol as AdminRole,
      createdAt: parsed.iat,
      expiresAt: parsed.exp,
    };
  } catch {
    return null;
  }
}


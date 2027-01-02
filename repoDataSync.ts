import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REPO_DATA_ROOT = path.resolve(process.cwd(), 'repo-data');
export const UPLOAD_SUBDIRS = ['cars', 'maps', 'props', 'banners', 'shop'] as const;
export type UploadKind = (typeof UPLOAD_SUBDIRS)[number];

const MAX_ASSET_BYTES = 45 * 1024 * 1024; // GitHub Git Blob API practical safety cap
const uploadedShaCache = new Map<string, string>(); // key: `${repo}:${branch}:${repoPath}` -> sha256Short
const uploadedBlobCache = new Map<string, string>(); // key: `${repo}:${sha256Full}` -> git blob sha
const inflightDownloads = new Map<string, Promise<boolean>>();

export interface RepoSyncStatus {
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

const syncStatus: RepoSyncStatus = {
  configured: false,
  repo: 'Mrtech2xx9/Car-racing',
  branch: 'main',
  state: 'idle',
  lastSyncedAt: null,
  lastVersionTag: null,
  lastCommitSha: null,
  lastSyncedCount: 0,
  lastSkippedCount: 0,
  lastFailedCount: 0,
  lastError: null,
  restoredFromRemoteCount: 0,
  lastRestoredAt: null,
};

function readGitHubEnv() {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const repo = (process.env.GITHUB_REPO || 'Mrtech2xx9/Car-racing').trim();
  const branch = (process.env.GITHUB_BRANCH || 'main').trim() || 'main';
  const validRepo = /^[^/\s]+\/[^/\s]+$/.test(repo);
  const configured = Boolean(token) && validRepo;
  syncStatus.configured = configured;
  syncStatus.repo = repo;
  syncStatus.branch = branch;
  return { token, repo, branch, configured, validRepo };
}

function githubHeaders(token: string, accept = 'application/vnd.github+json'): Record<string, string> {
  const h: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'dravyron-racing-server',
  };
  if (token) {
    h.Authorization = `Bearer ${token}`;
  }
  return h;
}

function sha256Full(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isSafeSegment(name: string): boolean {
  return Boolean(name) && !name.includes('..') && !name.includes('/') && !name.includes('\\') && !name.startsWith('.');
}

function writeFileAtomic(targetPath: string, buf: Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function getRepoSyncStatus(): RepoSyncStatus {
  readGitHubEnv();
  return { ...syncStatus };
}

/**
 * Checks whether GITHUB_TOKEN is valid and has write permission to the target repo/branch.
 * Never returns or logs the token value.
 */
export async function checkGitHubStorageAccess(): Promise<{
  ok: boolean;
  configured: boolean;
  repo: string;
  branch: string;
  canPush: boolean;
  error?: string;
}> {
  const { token, repo, branch, configured } = readGitHubEnv();
  if (!configured) {
    return {
      ok: false,
      configured: false,
      repo,
      branch,
      canPush: false,
      error: 'GITHUB_TOKEN is not configured on this server (or GITHUB_REPO is invalid).',
    };
  }
  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: githubHeaders(token),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return {
        ok: false,
        configured: true,
        repo,
        branch,
        canPush: false,
        error: `GitHub API returned HTTP ${resp.status}: ${txt.slice(0, 140)}`,
      };
    }
    const json = (await resp.json()) as { permissions?: { push?: boolean }; default_branch?: string };
    const canPush = json.permissions?.push === true;
    const refResp = await fetch(
      `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
      { headers: githubHeaders(token), signal: AbortSignal.timeout(12_000) }
    );
    if (!refResp.ok) {
      return {
        ok: false,
        configured: true,
        repo,
        branch,
        canPush,
        error: `Branch "${branch}" not found or unreadable (HTTP ${refResp.status}).`,
      };
    }
    if (!canPush) {
      return {
        ok: false,
        configured: true,
        repo,
        branch,
        canPush: false,
        error: 'GITHUB_TOKEN does not have Contents write permission on this repository.',
      };
    }
    return { ok: true, configured: true, repo, branch, canPush: true };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      repo,
      branch,
      canPush: false,
      error: err instanceof Error ? err.message : 'Unable to reach GitHub API.',
    };
  }
}

/**
 * Restores catalog JSON and uploaded 3D/image assets from committed `repo-data/`
 * into the live `DATA_ROOT` directory whenever running on a fresh/ephemeral disk.
 * Never touches private files (admin credentials, players, audit logs).
 */
export function seedFromRepoData(dataRoot: string): { seededFiles: number } {
  if (!fs.existsSync(REPO_DATA_ROOT)) {
    return { seededFiles: 0 };
  }
  let seededFiles = 0;

  for (const jsonName of ['catalog.json', 'published_catalog.json']) {
    const src = path.join(REPO_DATA_ROOT, jsonName);
    const dst = path.join(dataRoot, jsonName);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.mkdirSync(dataRoot, { recursive: true });
      fs.copyFileSync(src, dst);
      seededFiles++;
    }
  }

  for (const kind of UPLOAD_SUBDIRS) {
    const srcDir = path.join(REPO_DATA_ROOT, 'uploads', kind);
    if (!fs.existsSync(srcDir)) continue;
    const dstDir = path.join(dataRoot, 'uploads', kind);
    fs.mkdirSync(dstDir, { recursive: true });
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(srcDir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!isSafeSegment(name) || name === '.gitkeep') continue;
      const src = path.join(srcDir, name);
      const dst = path.join(dstDir, name);
      try {
        const st = fs.statSync(src);
        if (st.isFile() && st.size > 0 && !fs.existsSync(dst)) {
          fs.copyFileSync(src, dst);
          seededFiles++;
        }
      } catch {
        // skip unreadable file
      }
    }
  }

  if (seededFiles > 0) {
    console.log(`[repo-data] Restored ${seededFiles} file(s) from local repo-data/.`);
  }
  return { seededFiles };
}

async function fetchRepoFileRaw(repoPath: string, timeoutMs = 20_000): Promise<Buffer | null> {
  const { token, repo, branch, validRepo } = readGitHubEnv();
  if (!validRepo) return null;
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');

  // Prefer GitHub API with token (works for private repos AND bypasses CDN caching!)
  if (token) {
    try {
      const apiUrl = `https://api.github.com/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
      const resp = await fetch(apiUrl, {
        headers: githubHeaders(token, 'application/vnd.github.raw+json'),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        return Buffer.from(arr);
      }
      if (resp.status === 404) return null;
    } catch {
      // fall back to raw.githubusercontent.com below
    }
  }

  // Fallback for public repositories (cache-busted so latest [skip ci] commits are visible)
  try {
    const rawUrl = `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/${encodedPath}?t=${Date.now()}`;
    const resp = await fetch(rawUrl, {
      headers: { 'User-Agent': 'dravyron-racing-server' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    const arr = await resp.arrayBuffer();
    return Buffer.from(arr);
  } catch {
    return null;
  }
}

/**
 * Copies a single missing asset from local `repo-data/uploads/<kind>/<fileName>`
 * into `dataRoot/uploads/<kind>/<fileName>` if present and non-empty.
 */
export function copyAssetFromLocalRepoData(
  dataRoot: string,
  kind: UploadKind,
  fileName: string
): boolean {
  const cleanName = path.basename(fileName || '');
  if (!UPLOAD_SUBDIRS.includes(kind) || !isSafeSegment(cleanName)) return false;
  const targetPath = path.join(dataRoot, 'uploads', kind, cleanName);
  try {
    const st = fs.statSync(targetPath);
    if (st.isFile() && st.size > 0) return true;
  } catch {
    // not on disk yet
  }
  const repoPath = path.join(REPO_DATA_ROOT, 'uploads', kind, cleanName);
  try {
    const st = fs.statSync(repoPath);
    if (st.isFile() && st.size > 0) {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const tmp = `${targetPath}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
      fs.copyFileSync(repoPath, tmp);
      fs.renameSync(tmp, targetPath);
      return true;
    }
  } catch {
    // missing in local repo-data
  }
  return false;
}

/**
 * Lazily fetches a single missing uploaded asset from local `repo-data/` or
 * GitHub `repo-data/uploads/<kind>/<fileName>` into `dataRoot/uploads/<kind>/<fileName>`.
 * Deduplicates concurrent requests.
 */
export async function fetchAssetFromGitHub(
  dataRoot: string,
  kind: UploadKind,
  fileName: string
): Promise<boolean> {
  const cleanName = path.basename(fileName || '');
  if (!UPLOAD_SUBDIRS.includes(kind) || !isSafeSegment(cleanName)) return false;

  if (copyAssetFromLocalRepoData(dataRoot, kind, cleanName)) {
    return true;
  }

  const targetPath = path.join(dataRoot, 'uploads', kind, cleanName);

  const key = `${kind}/${cleanName}`;
  const existing = inflightDownloads.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const buf = await fetchRepoFileRaw(`repo-data/uploads/${kind}/${cleanName}`, 45_000);
      if (!buf || buf.byteLength === 0) return false;
      writeFileAtomic(targetPath, buf);
      return true;
    } catch {
      return false;
    } finally {
      inflightDownloads.delete(key);
    }
  })();
  inflightDownloads.set(key, promise);
  return promise;
}

function readLocalCatalogAssetCount(jsonPath: string): { cars: number; maps: number; props: number; version: number } {
  try {
    if (!fs.existsSync(jsonPath)) return { cars: 0, maps: 0, props: 0, version: 0 };
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
      cars?: unknown[];
      maps?: unknown[];
      props?: unknown[];
      meta?: { version?: number };
      catalog?: { cars?: unknown[]; maps?: unknown[]; props?: unknown[] };
    };
    const cat = parsed.catalog ?? parsed;
    return {
      cars: Array.isArray(cat.cars) ? cat.cars.length : 0,
      maps: Array.isArray(cat.maps) ? cat.maps.length : 0,
      props: Array.isArray(cat.props) ? cat.props.length : 0,
      version: Number(parsed.meta?.version) || 0,
    };
  } catch {
    return { cars: 0, maps: 0, props: 0, version: 0 };
  }
}

function extractAssetRefsFromCatalog(cat: {
  cars?: Array<{ fileName?: string }>;
  maps?: Array<{ fileName?: string }>;
  props?: Array<{ fileName?: string }>;
  banners?: Array<{ imageFileName?: string }>;
  shopItems?: Array<{ thumbnailFileName?: string }>;
}): Array<{ kind: UploadKind; fileName: string }> {
  const out: Array<{ kind: UploadKind; fileName: string }> = [];
  for (const c of cat.cars || []) {
    if (c?.fileName) out.push({ kind: 'cars', fileName: c.fileName });
  }
  for (const m of cat.maps || []) {
    if (m?.fileName) out.push({ kind: 'maps', fileName: m.fileName });
  }
  for (const p of cat.props || []) {
    if (p?.fileName) out.push({ kind: 'props', fileName: p.fileName });
  }
  for (const b of cat.banners || []) {
    if (b?.imageFileName) out.push({ kind: 'banners', fileName: b.imageFileName });
  }
  for (const s of cat.shopItems || []) {
    if (s?.thumbnailFileName) out.push({ kind: 'shop', fileName: s.thumbnailFileName });
  }
  return out;
}

/**
 * Pulls newer `repo-data/catalog.json` & `repo-data/published_catalog.json` directly
 * from GitHub on server startup (critical on Render Free where sleep/wake discards
 * container disk AND does not pull `[skip ci]` commits pushed after the last deploy).
 * Asset binaries are then warmed in the background AND fetched on-demand in `/api/files/`.
 */
export async function restoreFromGitHubIfNeeded(dataRoot: string): Promise<{
  restored: boolean;
  filesRestored: number;
}> {
  const { validRepo } = readGitHubEnv();
  if (!validRepo) return { restored: false, filesRestored: 0 };

  let filesRestored = 0;
  const localCatalogPath = path.join(dataRoot, 'catalog.json');
  const localPubPath = path.join(dataRoot, 'published_catalog.json');
  const localDraftStats = readLocalCatalogAssetCount(localCatalogPath);
  const localPubStats = readLocalCatalogAssetCount(localPubPath);

  const [remoteCatalogBuf, remotePubBuf] = await Promise.all([
    fetchRepoFileRaw('repo-data/catalog.json', 12_000),
    fetchRepoFileRaw('repo-data/published_catalog.json', 12_000),
  ]);

  const assetRefs: Array<{ kind: UploadKind; fileName: string }> = [];

  if (remoteCatalogBuf && remoteCatalogBuf.byteLength > 2) {
    try {
      const parsed = JSON.parse(remoteCatalogBuf.toString('utf8')) as {
        cars?: Array<{ fileName?: string }>;
        maps?: Array<{ fileName?: string }>;
        props?: Array<{ fileName?: string }>;
        banners?: Array<{ imageFileName?: string }>;
        shopItems?: Array<{ thumbnailFileName?: string }>;
      };
      const remoteTotal =
        (parsed.cars?.length || 0) + (parsed.maps?.length || 0) + (parsed.props?.length || 0);
      const localTotal = localDraftStats.cars + localDraftStats.maps + localDraftStats.props;
      // Restore if local draft is missing, empty while remote has data, OR remote holds more bulk-uploaded cars/assets
      if (
        !fs.existsSync(localCatalogPath) ||
        (localTotal === 0 && remoteTotal > 0) ||
        remoteTotal > localTotal
      ) {
        writeFileAtomic(localCatalogPath, remoteCatalogBuf);
        filesRestored++;
      }
      assetRefs.push(...extractAssetRefsFromCatalog(parsed));
    } catch {
      console.warn('[repo-data] Remote repo-data/catalog.json was invalid JSON; skipping.');
    }
  }

  if (remotePubBuf && remotePubBuf.byteLength > 2) {
    try {
      const parsed = JSON.parse(remotePubBuf.toString('utf8')) as {
        meta?: { version?: number };
        catalog?: {
          cars?: Array<{ fileName?: string }>;
          maps?: Array<{ fileName?: string }>;
          props?: Array<{ fileName?: string }>;
          banners?: Array<{ imageFileName?: string }>;
          shopItems?: Array<{ thumbnailFileName?: string }>;
        };
      };
      const remoteVersion = Number(parsed.meta?.version) || 0;
      const remoteTotal =
        (parsed.catalog?.cars?.length || 0) +
        (parsed.catalog?.maps?.length || 0) +
        (parsed.catalog?.props?.length || 0);
      const localPubTotal = localPubStats.cars + localPubStats.maps + localPubStats.props;
      if (
        !fs.existsSync(localPubPath) ||
        remoteVersion > localPubStats.version ||
        (remoteVersion === localPubStats.version && remoteTotal > localPubTotal) ||
        (localPubTotal === 0 && remoteTotal > 0)
      ) {
        writeFileAtomic(localPubPath, remotePubBuf);
        filesRestored++;
      }
      if (parsed.catalog) {
        assetRefs.push(...extractAssetRefsFromCatalog(parsed.catalog));
      }
    } catch {
      console.warn('[repo-data] Remote repo-data/published_catalog.json was invalid JSON; skipping.');
    }
  }

  if (filesRestored > 0) {
    syncStatus.restoredFromRemoteCount += filesRestored;
    syncStatus.lastRestoredAt = Date.now();
    console.log(`[repo-data] Restored ${filesRestored} catalog file(s) from GitHub on startup.`);
  }

  // Warm missing asset files sequentially in the background to stay low-RAM on free hosting
  if (assetRefs.length > 0) {
    const seen = new Set<string>();
    const uniqueRefs = assetRefs.filter((r) => {
      const k = `${r.kind}/${path.basename(r.fileName)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    void (async () => {
      let warmed = 0;
      for (const ref of uniqueRefs) {
        const dest = path.join(dataRoot, 'uploads', ref.kind, path.basename(ref.fileName));
        if (fs.existsSync(dest)) continue;
        const ok = await fetchAssetFromGitHub(dataRoot, ref.kind, ref.fileName);
        if (ok) warmed++;
      }
      if (warmed > 0) {
        syncStatus.restoredFromRemoteCount += warmed;
        syncStatus.lastRestoredAt = Date.now();
        console.log(`[repo-data] Background-warmed ${warmed} asset file(s) from GitHub.`);
      }
    })();
  }

  return { restored: filesRestored > 0, filesRestored };
}

export interface GitHubSyncOptions {
  dataRoot: string;
  versionTag: string;
  assetFiles: Array<{ kind: UploadKind; fileName: string }>;
  reason?: string;
}

export interface GitHubSyncResult {
  enabled: boolean;
  ok: boolean;
  synced: number;
  skipped: number;
  failed: number;
  commitSha?: string;
  error?: string;
}

async function createGitBlob(
  token: string,
  repo: string,
  contentBuf: Buffer
): Promise<string> {
  const hash = sha256Full(contentBuf);
  const cacheKey = `${repo}:${hash}`;
  const cached = uploadedBlobCache.get(cacheKey);
  if (cached) return cached;

  const base64 = contentBuf.toString('base64');
  const resp = await fetch(`https://api.github.com/repos/${repo}/git/blobs`, {
    method: 'POST',
    headers: {
      ...githubHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      content: base64,
      encoding: 'base64',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`GitHub blob upload failed (HTTP ${resp.status}): ${errText.slice(0, 140)}`);
  }
  const json = (await resp.json()) as { sha?: string };
  if (!json.sha) throw new Error('GitHub blob upload returned no SHA.');
  uploadedBlobCache.set(cacheKey, json.sha);
  return json.sha;
}

async function commitTreeAtomic(params: {
  token: string;
  repo: string;
  branch: string;
  message: string;
  entries: Array<{ path: string; sha: string }>;
}): Promise<string> {
  const { token, repo, branch, message, entries } = params;
  const headers = {
    ...githubHeaders(token),
    'Content-Type': 'application/json',
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const refResp = await fetch(
      `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
      { headers: githubHeaders(token), signal: AbortSignal.timeout(15_000) }
    );
    if (!refResp.ok) {
      const txt = await refResp.text().catch(() => '');
      throw new Error(`Failed to read branch "${branch}" ref (HTTP ${refResp.status}): ${txt.slice(0, 120)}`);
    }
    const refJson = (await refResp.json()) as { object?: { sha?: string } };
    const headCommitSha = refJson.object?.sha;
    if (!headCommitSha) throw new Error(`Branch "${branch}" returned no commit SHA.`);

    const commitResp = await fetch(
      `https://api.github.com/repos/${repo}/git/commits/${headCommitSha}`,
      { headers: githubHeaders(token), signal: AbortSignal.timeout(15_000) }
    );
    if (!commitResp.ok) {
      throw new Error(`Failed to read commit ${headCommitSha.slice(0, 7)} (HTTP ${commitResp.status}).`);
    }
    const commitJson = (await commitResp.json()) as { tree?: { sha?: string } };
    const baseTreeSha = commitJson.tree?.sha;
    if (!baseTreeSha) throw new Error('Head commit returned no tree SHA.');

    const treeResp = await fetch(`https://api.github.com/repos/${repo}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: entries.map((e) => ({
          path: e.path,
          mode: '100644',
          type: 'blob',
          sha: e.sha,
        })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!treeResp.ok) {
      const txt = await treeResp.text().catch(() => '');
      throw new Error(`Failed to create Git tree (HTTP ${treeResp.status}): ${txt.slice(0, 120)}`);
    }
    const treeJson = (await treeResp.json()) as { sha?: string };
    if (!treeJson.sha) throw new Error('Git tree creation returned no SHA.');

    const newCommitResp = await fetch(`https://api.github.com/repos/${repo}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message,
        tree: treeJson.sha,
        parents: [headCommitSha],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!newCommitResp.ok) {
      const txt = await newCommitResp.text().catch(() => '');
      throw new Error(`Failed to create Git commit (HTTP ${newCommitResp.status}): ${txt.slice(0, 120)}`);
    }
    const newCommitJson = (await newCommitResp.json()) as { sha?: string };
    if (!newCommitJson.sha) throw new Error('Git commit creation returned no SHA.');

    const updateResp = await fetch(
      `https://api.github.com/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ sha: newCommitJson.sha, force: false }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (updateResp.ok) {
      return newCommitJson.sha;
    }
    if (attempt === 0 && (updateResp.status === 422 || updateResp.status === 409)) {
      // Branch moved concurrently — retry once on latest HEAD
      continue;
    }
    const txt = await updateResp.text().catch(() => '');
    throw new Error(`Failed to update branch "${branch}" (HTTP ${updateResp.status}): ${txt.slice(0, 140)}`);
  }
  throw new Error('Git branch ref update exhausted retries.');
}

let activeSyncPromise: Promise<GitHubSyncResult> | null = null;
let queuedSyncEntry: {
  opts: GitHubSyncOptions;
  resolve: (res: GitHubSyncResult) => void;
  reject: (err: unknown) => void;
}[] = [];
let draftSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function cancelScheduledDraftSync(): void {
  if (draftSyncTimer) {
    clearTimeout(draftSyncTimer);
    draftSyncTimer = null;
  }
}

async function runSingleSync(opts: GitHubSyncOptions): Promise<GitHubSyncResult> {
  const { token, repo, branch, configured } = readGitHubEnv();
  if (!configured) {
    syncStatus.state = 'error';
    syncStatus.lastError = 'GITHUB_TOKEN is not configured on this server.';
    return {
      enabled: false,
      ok: false,
      synced: 0,
      skipped: 0,
      failed: 0,
      error: syncStatus.lastError,
    };
  }

  syncStatus.state = 'syncing';
  syncStatus.lastError = null;

  let synced = 0;
  let skipped = 0;
  let failed = 0;
  const skippedReasons: string[] = [];
  const treeEntries: Array<{ path: string; sha: string }> = [];
  const pendingHashUpdates: Array<{ key: string; hash: string }> = [];

  try {
    // 1. Upload public catalog JSON files FIRST (so metadata always makes it into the commit)
    for (const jsonName of ['catalog.json', 'published_catalog.json']) {
      const diskPath = path.join(opts.dataRoot, jsonName);
      if (!fs.existsSync(diskPath)) continue;
      const buf = fs.readFileSync(diskPath);
      const repoPath = `repo-data/${jsonName}`;
      const hash = sha256Full(buf);
      const cacheKey = `${repo}:${branch}:${repoPath}`;
      if (uploadedShaCache.get(cacheKey) === hash) {
        skipped++;
        continue;
      }
      const blobSha = await createGitBlob(token, repo, buf);
      treeEntries.push({ path: repoPath, sha: blobSha });
      pendingHashUpdates.push({ key: cacheKey, hash });
      synced++;
    }

    // 2. Upload all referenced binary assets sequentially (low RAM spike on Render Free 512 MB!)
    const seen = new Set<string>();
    for (const item of opts.assetFiles) {
      const cleanName = path.basename(item.fileName || '');
      if (!UPLOAD_SUBDIRS.includes(item.kind) || !isSafeSegment(cleanName)) continue;
      const dedupeKey = `${item.kind}/${cleanName}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const diskPath = path.join(opts.dataRoot, 'uploads', item.kind, cleanName);
      let st: fs.Stats;
      try {
        st = fs.statSync(diskPath);
      } catch {
        skipped++;
        continue;
      }
      if (!st.isFile() || st.size === 0) {
        skipped++;
        continue;
      }
      if (st.size > MAX_ASSET_BYTES) {
        failed++;
        skippedReasons.push(`${cleanName} exceeds 45 MB limit (${(st.size / (1024 * 1024)).toFixed(1)} MB)`);
        continue;
      }

      const repoPath = `repo-data/uploads/${item.kind}/${cleanName}`;
      const cacheKey = `${repo}:${branch}:${repoPath}`;
      // Read one file at a time so GC can release its Buffer before the next file
      let buf: Buffer | null = fs.readFileSync(diskPath);
      const hash = sha256Full(buf);
      if (uploadedShaCache.get(cacheKey) === hash) {
        buf = null;
        skipped++;
        continue;
      }
      try {
        const blobSha = await createGitBlob(token, repo, buf);
        treeEntries.push({ path: repoPath, sha: blobSha });
        pendingHashUpdates.push({ key: cacheKey, hash });
        synced++;
      } catch (err) {
        failed++;
        skippedReasons.push(
          `${cleanName}: ${err instanceof Error ? err.message : 'upload failed'}`
        );
      } finally {
        buf = null;
      }
    }

    if (treeEntries.length === 0) {
      syncStatus.state = failed > 0 ? 'error' : 'ok';
      syncStatus.lastSyncedAt = Date.now();
      syncStatus.lastVersionTag = opts.versionTag;
      syncStatus.lastSyncedCount = 0;
      syncStatus.lastSkippedCount = skipped;
      syncStatus.lastFailedCount = failed;
      syncStatus.lastError = failed > 0 ? skippedReasons.join(' | ').slice(0, 280) : null;
      return {
        enabled: true,
        ok: failed === 0,
        synced: 0,
        skipped,
        failed,
        commitSha: syncStatus.lastCommitSha || undefined,
        error: syncStatus.lastError || undefined,
      };
    }

    const label = opts.reason ? `${opts.reason} ${opts.versionTag}` : `sync catalog ${opts.versionTag}`;
    const commitMsg = `chore(data): ${label} [skip ci]`;
    const commitSha = await commitTreeAtomic({
      token,
      repo,
      branch,
      message: commitMsg,
      entries: treeEntries,
    });

    for (const entry of pendingHashUpdates) {
      uploadedShaCache.set(entry.key, entry.hash);
    }

    syncStatus.state = failed > 0 ? 'error' : 'ok';
    syncStatus.lastSyncedAt = Date.now();
    syncStatus.lastVersionTag = opts.versionTag;
    syncStatus.lastCommitSha = commitSha.slice(0, 7);
    syncStatus.lastSyncedCount = synced;
    syncStatus.lastSkippedCount = skipped;
    syncStatus.lastFailedCount = failed;
    syncStatus.lastError = failed > 0 ? skippedReasons.join(' | ').slice(0, 280) : null;

    console.log(
      `[repo-data] Atomic GitHub sync (${opts.versionTag}, commit ${commitSha.slice(0, 7)}): ${synced} synced, ${skipped} unchanged/skipped, ${failed} failed.`
    );
    return {
      enabled: true,
      ok: failed === 0,
      synced,
      skipped,
      failed,
      commitSha: commitSha.slice(0, 7),
      error: syncStatus.lastError || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'GitHub sync failed.';
    syncStatus.state = 'error';
    syncStatus.lastFailedCount = Math.max(1, failed);
    syncStatus.lastError = msg.slice(0, 280);
    console.warn(`[repo-data] GitHub sync failed (${opts.versionTag}): ${msg}`);
    return {
      enabled: true,
      ok: false,
      synced,
      skipped,
      failed: Math.max(1, failed),
      error: syncStatus.lastError,
    };
  }
}

/**
 * Atomically commits catalog JSON and ALL referenced uploaded GLB/image assets
 * into `repo-data/` in GitHub in a SINGLE commit (`[skip ci]`).
 * Serialized so concurrent uploads/publishes never race each other, AND each caller
 * awaits the sync that actually includes its requested snapshot.
 */
export async function syncPublishedDataToGitHub(opts: GitHubSyncOptions): Promise<GitHubSyncResult> {
  // Cancel any pending debounced draft sync since this explicit sync supersedes it
  cancelScheduledDraftSync();

  if (activeSyncPromise) {
    return new Promise<GitHubSyncResult>((resolve, reject) => {
      // Keep only the latest queued snapshot while resolving all waiting callers with its outcome
      queuedSyncEntry.push({ opts, resolve, reject });
    });
  }

  const runQueue = async (initialOpts: GitHubSyncOptions): Promise<GitHubSyncResult> => {
    const firstResult = await runSingleSync(initialOpts);
    while (queuedSyncEntry.length > 0) {
      const batch = queuedSyncEntry;
      queuedSyncEntry = [];
      const latest = batch[batch.length - 1];
      try {
        const res = await runSingleSync(latest.opts);
        for (const waiter of batch) waiter.resolve(res);
      } catch (err) {
        for (const waiter of batch) waiter.reject(err);
      }
    }
    return firstResult;
  };

  activeSyncPromise = runQueue(opts).finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

/**
 * Schedules a debounced background GitHub sync after any Admin upload/edit/delete
 * so even unpublished Draft cars survive Render Free restarts and redeploys.
 */
export function scheduleDraftSyncToGitHub(
  collectOpts: () => GitHubSyncOptions,
  delayMs = 5_000
): void {
  const { configured } = readGitHubEnv();
  if (!configured) return;
  if (draftSyncTimer) clearTimeout(draftSyncTimer);
  draftSyncTimer = setTimeout(() => {
    draftSyncTimer = null;
    try {
      const opts = collectOpts();
      void syncPublishedDataToGitHub(opts);
    } catch (err) {
      console.warn('[repo-data] Scheduled draft sync error:', err instanceof Error ? err.message : err);
    }
  }, delayMs);
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REPO_DATA_ROOT = path.resolve(process.cwd(), 'repo-data');
const UPLOAD_SUBDIRS = ['cars', 'maps', 'props', 'banners', 'shop'] as const;

const uploadedShaCache = new Map<string, string>();

function sha256Short(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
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
      if (name === '.gitkeep' || name.startsWith('.')) continue;
      if (name.includes('..') || name.includes('/') || name.includes('\\')) continue;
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
    console.log(`[repo-data] Restored ${seededFiles} file(s) from GitHub repository storage.`);
  }
  return { seededFiles };
}

export interface GitHubSyncOptions {
  dataRoot: string;
  versionTag: string;
  assetFiles: Array<{ kind: (typeof UPLOAD_SUBDIRS)[number]; fileName: string }>;
}

async function githubPutFile(params: {
  token: string;
  repo: string;
  branch: string;
  repoPath: string;
  contentBuf: Buffer;
  message: string;
}): Promise<boolean> {
  const { token, repo, branch, repoPath, contentBuf, message } = params;
  const hashKey = `${repo}:${branch}:${repoPath}`;
  const contentHash = sha256Short(contentBuf);
  if (uploadedShaCache.get(hashKey) === contentHash) {
    return true;
  }

  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const apiBase = `https://api.github.com/repos/${repo}/contents/${encodedPath}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'dravyron-racing-server',
    'Content-Type': 'application/json',
  };

  let existingSha: string | undefined;
  try {
    const getResp = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getResp.ok) {
      const json = (await getResp.json()) as { sha?: string };
      if (typeof json.sha === 'string') existingSha = json.sha;
    }
  } catch {
    // proceed without sha
  }

  const putResp = await fetch(apiBase, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message,
      content: contentBuf.toString('base64'),
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putResp.ok) {
    const errText = await putResp.text().catch(() => '');
    console.warn(`[repo-data] GitHub sync failed for ${repoPath}: HTTP ${putResp.status} ${errText.slice(0, 160)}`);
    return false;
  }
  uploadedShaCache.set(hashKey, contentHash);
  return true;
}

/**
 * Optionally commits published catalog JSON and public uploaded GLB/image assets
 * into `repo-data/` in GitHub when GITHUB_TOKEN is configured.
 * Uses `[skip ci]` so publishing doesn't trigger unnecessary APK rebuilds or server restarts.
 */
export async function syncPublishedDataToGitHub(opts: GitHubSyncOptions): Promise<{
  enabled: boolean;
  synced: number;
  failed: number;
}> {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const repo = (process.env.GITHUB_REPO || 'Mrtech2xx9/Car-racing').trim();
  const branch = (process.env.GITHUB_BRANCH || 'main').trim();
  if (!token || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    return { enabled: false, synced: 0, failed: 0 };
  }

  let synced = 0;
  let failed = 0;
  const commitMsg = `chore(data): sync published catalog ${opts.versionTag} [skip ci]`;

  // 1. Sync public uploaded binary assets (skip files > 45MB to stay safely below GitHub Contents API limits)
  const MAX_ASSET_BYTES = 45 * 1024 * 1024;
  const seen = new Set<string>();
  for (const item of opts.assetFiles) {
    const cleanName = path.basename(item.fileName || '');
    if (!cleanName || cleanName.includes('..') || cleanName.startsWith('.')) continue;
    const dedupeKey = `${item.kind}/${cleanName}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const diskPath = path.join(opts.dataRoot, 'uploads', item.kind, cleanName);
    try {
      const st = fs.statSync(diskPath);
      if (!st.isFile() || st.size === 0 || st.size > MAX_ASSET_BYTES) continue;
      const buf = fs.readFileSync(diskPath);
      const ok = await githubPutFile({
        token,
        repo,
        branch,
        repoPath: `repo-data/uploads/${item.kind}/${cleanName}`,
        contentBuf: buf,
        message: commitMsg,
      });
      if (ok) synced++;
      else failed++;
    } catch {
      failed++;
    }
  }

  // 2. Sync public catalog.json & published_catalog.json (never admin credentials/players)
  for (const jsonName of ['catalog.json', 'published_catalog.json']) {
    const diskPath = path.join(opts.dataRoot, jsonName);
    try {
      if (!fs.existsSync(diskPath)) continue;
      const buf = fs.readFileSync(diskPath);
      const ok = await githubPutFile({
        token,
        repo,
        branch,
        repoPath: `repo-data/${jsonName}`,
        contentBuf: buf,
        message: commitMsg,
      });
      if (ok) synced++;
      else failed++;
    } catch {
      failed++;
    }
  }

  console.log(`[repo-data] GitHub sync complete (${opts.versionTag}): ${synced} synced, ${failed} failed.`);
  return { enabled: true, synced, failed };
}

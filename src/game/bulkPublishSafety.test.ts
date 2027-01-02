import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeAutoVehiclePrice,
  generateBulkVehicleSpecs,
  prettifyGlbName,
  validateGlbBytes,
} from './bulkProgression';
import {
  AdminUnauthorizedError,
  publishAdminGlobal,
  subscribeAdminUnauthorized,
} from './catalogClient';
import {
  findPersistedAdminSession,
  removePersistedAdminSession,
  revokePersistedSessionsForAdmin,
  savePersistedAdminSession,
  signStatelessAdminToken,
  touchPersistedAdminSession,
  validateModelMagic,
  verifyStatelessAdminToken,
  writeJsonAtomic,
} from '../../serverAdmin';
import { REPO_DATA_ROOT, copyAssetFromLocalRepoData } from '../../repoDataSync';

function buildMinimalGlbBuffer(version = 2, declaredLengthOverride?: number): Buffer {
  const buf = Buffer.alloc(20);
  buf.writeUInt32LE(0x46546c67, 0); // "glTF"
  buf.writeUInt32LE(version, 4);
  buf.writeUInt32LE(declaredLengthOverride ?? buf.byteLength, 8);
  buf.writeUInt32LE(0, 12); // JSON chunk length
  buf.writeUInt32LE(0x4e4f534a, 16); // "JSON"
  return buf;
}

describe('Bulk GLB upload & publish safety', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('aligns client and server GLB binary header validation', () => {
    const validV2 = buildMinimalGlbBuffer(2);
    const validV1 = buildMinimalGlbBuffer(1);
    const badVersion = buildMinimalGlbBuffer(99);
    const truncated = buildMinimalGlbBuffer(2, 999999);
    const badMagic = Buffer.from('NOT_A_GLB_FILE_1234567890');
    const tooSmall = Buffer.alloc(8);

    expect(validateGlbBytes(new Uint8Array(validV2)).valid).toBe(true);
    expect(validateModelMagic(validV2, 'glb')).toBe(true);

    expect(validateGlbBytes(new Uint8Array(validV1)).valid).toBe(true);
    expect(validateModelMagic(validV1, 'glb')).toBe(true);

    expect(validateGlbBytes(new Uint8Array(badVersion)).valid).toBe(false);
    expect(validateModelMagic(badVersion, 'glb')).toBe(false);

    expect(validateGlbBytes(new Uint8Array(truncated)).valid).toBe(false);
    expect(validateModelMagic(truncated, 'glb')).toBe(false);

    expect(validateGlbBytes(new Uint8Array(badMagic)).valid).toBe(false);
    expect(validateModelMagic(badMagic, 'glb')).toBe(false);

    expect(validateGlbBytes(new Uint8Array(tooSmall)).valid).toBe(false);
    expect(validateModelMagic(tooSmall, 'glb')).toBe(false);
  });

  it('generates strictly progressive bulk specs starting with free starter #001', () => {
    const c1 = generateBulkVehicleSpecs(1);
    const c2 = generateBulkVehicleSpecs(2);
    const c10 = generateBulkVehicleSpecs(10);
    const c100 = generateBulkVehicleSpecs(100);

    expect(c1.price).toBe(0);
    expect(c1.ownershipMode).toBe('free');
    expect(c2.price).toBeGreaterThan(0);
    expect(c10.price).toBeGreaterThan(c2.price);
    expect(c100.price).toBeGreaterThan(c10.price);
    expect(c100.maxSpeedKmh).toBeGreaterThan(c1.maxSpeedKmh);
    expect(c100.upgradeLimit).toBeGreaterThan(c1.upgradeLimit);
    expect(computeAutoVehiclePrice(50)).toBeGreaterThan(computeAutoVehiclePrice(49));
    expect(prettifyGlbName('012_ferrari-sf90_xx.glb')).toBe('Ferrari Sf90 XX');
  });

  it('writes JSON atomically without leaving colliding .tmp files behind', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dravyron-atomic-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'catalog.json');

    for (let i = 0; i < 8; i++) {
      writeJsonAtomic(file, { step: i, cars: [{ id: `car-${i}` }] });
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { step: number };
    expect(parsed.step).toBe(7);
    const leftovers = fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });

  it('auto-recovers an existing GLB asset from local repo-data/ into ephemeral data root', () => {
    const carsRepoDir = path.join(REPO_DATA_ROOT, 'uploads', 'cars');
    if (!fs.existsSync(carsRepoDir)) return;
    const sample = fs.readdirSync(carsRepoDir).find((f) => f.endsWith('.glb'));
    if (!sample) return;

    const fakeDataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dravyron-recover-'));
    tempDirs.push(fakeDataRoot);

    const ok = copyAssetFromLocalRepoData(fakeDataRoot, 'cars', sample);
    expect(ok).toBe(true);
    const restoredPath = path.join(fakeDataRoot, 'uploads', 'cars', sample);
    expect(fs.existsSync(restoredPath)).toBe(true);
    expect(fs.statSync(restoredPath).size).toBeGreaterThan(0);
  });

  it('persists hashed admin sessions across restarts and revokes cleanly on logout or account removal', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dravyron-sessions-'));
    tempDirs.push(dir);
    const sessionsFile = path.join(dir, 'admin-sessions.json');
    const signingKey = crypto.randomBytes(32);
    const now = Date.now();
    const token = signStatelessAdminToken(
      {
        adminId: 'primary-super',
        username: 'SuperAdmin',
        role: 'super_admin',
        createdAt: now,
        expiresAt: now + 60_000,
      },
      signingKey
    );

    savePersistedAdminSession(
      {
        token,
        adminId: 'primary-super',
        username: 'SuperAdmin',
        role: 'super_admin',
        createdAt: now,
        expiresAt: now + 60_000,
      },
      sessionsFile,
      now
    );

    // Raw token must never be stored on disk (only its SHA-256 hash)
    const rawDisk = fs.readFileSync(sessionsFile, 'utf8');
    expect(rawDisk.includes(token)).toBe(false);

    // Survives simulated restart via disk lookup & HMAC verify
    const restored = findPersistedAdminSession(token, sessionsFile, now + 5000);
    expect(restored?.username).toBe('SuperAdmin');
    expect(restored?.role).toBe('super_admin');
    expect(verifyStatelessAdminToken(token, signingKey, now + 5000)?.adminId).toBe('primary-super');
    expect(verifyStatelessAdminToken(token, crypto.randomBytes(32), now + 5000)).toBeNull();

    // Sliding renewal updates persisted expiration
    touchPersistedAdminSession(token, now + 180_000, sessionsFile, now + 5000);
    expect(findPersistedAdminSession(token, sessionsFile, now + 90_000)?.expiresAt).toBe(now + 180_000);

    // Logout removes session from disk
    removePersistedAdminSession(token, sessionsFile);
    expect(findPersistedAdminSession(token, sessionsFile, now + 5000)).toBeNull();

    // Admin deletion revokes all sessions for that adminId
    const token2 = 'tok-staff-2';
    savePersistedAdminSession(
      {
        token: token2,
        adminId: 'adm-staff-1',
        username: 'Staff1',
        role: 'asset_manager',
        createdAt: now,
        expiresAt: now + 60_000,
      },
      sessionsFile,
      now
    );
    expect(findPersistedAdminSession(token2, sessionsFile, now)).not.toBeNull();
    revokePersistedSessionsForAdmin('adm-staff-1', sessionsFile);
    expect(findPersistedAdminSession(token2, sessionsFile, now)).toBeNull();
  });

  it('notifies admin UI listeners and throws AdminUnauthorizedError on HTTP 401', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Admin sign-in required.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', mockFetch);

    const notified: string[] = [];
    const unsub = subscribeAdminUnauthorized((msg) => notified.push(msg));
    try {
      await expect(publishAdminGlobal('expired-token', 'notes')).rejects.toThrow(AdminUnauthorizedError);
      expect(notified).toEqual(['Admin sign-in required.']);
    } finally {
      unsub();
    }
  });
});


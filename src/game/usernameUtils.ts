/**
 * Shared unique username generation, normalization, and validation utilities
 * for DRAVYRON RACING. Used by both client profile hydration and Express backend
 * atomic uniqueness checks.
 */

const PREFIXES = [
  'ShadowRacer',
  'ThunderX',
  'NitroKing',
  'SpeedHunter',
  'DriftMaster',
  'ApexVortex',
  'TurboPhantom',
  'VelocityPro',
  'ChromeViper',
  'MidnightGT',
  'BlazeRunner',
  'VortexPilot',
  'PulseRacer',
  'CarbonStriker',
  'HyperDrive',
  'OverdriveX',
  'TorqueLegend',
  'CircuitAce',
  'StormChaser',
  'IgniteHero',
  'RoadReaper',
  'AeroKnight',
  'BoostRider',
  'GearShiftX',
];

const RESERVED_KEYS = new Set([
  'admin',
  'administrator',
  'system',
  'server',
  'moderator',
  'dravyron',
  'driver',
  'driver_01',
  'guest',
  'null',
  'undefined',
]);

export const USERNAME_MIN_LEN = 3;
export const USERNAME_MAX_LEN = 20;

export function normalizeUsernameKey(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isLegacyDefaultUsername(name: string | undefined | null): boolean {
  const key = normalizeUsernameKey(name || '');
  return !key || key === 'driver' || key === 'driver_01' || key === 'player' || key === 'guest';
}

export function validateUsernameFormat(raw: string): {
  valid: boolean;
  sanitized: string;
  error: string | null;
} {
  const sanitized = String(raw || '').trim().replace(/\s+/g, '_');
  if (!sanitized) {
    return { valid: false, sanitized, error: 'Username cannot be empty.' };
  }
  if (sanitized.length < USERNAME_MIN_LEN) {
    return {
      valid: false,
      sanitized,
      error: `Username must be at least ${USERNAME_MIN_LEN} characters.`,
    };
  }
  if (sanitized.length > USERNAME_MAX_LEN) {
    return {
      valid: false,
      sanitized,
      error: `Username must be ${USERNAME_MAX_LEN} characters or fewer.`,
    };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(sanitized)) {
    return {
      valid: false,
      sanitized,
      error: 'Use only letters, numbers, and underscores (_).',
    };
  }
  if (RESERVED_KEYS.has(sanitized.toLowerCase())) {
    return {
      valid: false,
      sanitized,
      error: 'That username is reserved. Please pick another.',
    };
  }
  return { valid: true, sanitized, error: null };
}

export function generateCandidateUsername(): string {
  const prefix = PREFIXES[Math.floor(Math.random() * PREFIXES.length)];
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}_${suffix}`;
}

/**
 * Generates a username not present in `takenNormalizedKeys`.
 * Falls back to a longer timestamp-mixed suffix if random attempts collide.
 */
export function generateUniqueUsername(takenNormalizedKeys: Set<string>): string {
  for (let i = 0; i < 40; i++) {
    const candidate = generateCandidateUsername();
    if (!takenNormalizedKeys.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  const base = PREFIXES[Math.floor(Math.random() * PREFIXES.length)].slice(0, 11);
  const stamp = `${Date.now().toString(36).slice(-4)}${Math.floor(10 + Math.random() * 89)}`.toUpperCase();
  return `${base}_${stamp}`.slice(0, USERNAME_MAX_LEN);
}

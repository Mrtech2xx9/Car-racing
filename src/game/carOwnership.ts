import type { CarModelSpec } from './types';

function sortKey(c: CarModelSpec): number {
  const num = c.vehicleNumber ?? c.upgradeConfig?.uploadPosition;
  if (typeof num === 'number' && Number.isFinite(num) && num > 0) return num;
  return 1_000_000_000 + (c.createdAt ?? 0);
}

/**
 * Returns the ONE designated free starter car for the catalog.
 * Priority:
 *  1) Admin-selected defaultStarterCarId (if present in catalog)
 *  2) Lowest import-order car marked isStarter or ownershipMode === 'free'
 *  3) Very first car in import order (Car 001)
 */
export function resolveStarterCar(
  cars: CarModelSpec[],
  defaultStarterCarId?: string | null
): CarModelSpec | null {
  if (!cars || cars.length === 0) return null;
  if (defaultStarterCarId) {
    const explicit = cars.find((c) => c.id === defaultStarterCarId);
    if (explicit) return explicit;
  }
  const ordered = [...cars].sort((a, b) => sortKey(a) - sortKey(b));
  const flagged = ordered.find((c) => c.isStarter || c.ownershipMode === 'free');
  return flagged || ordered[0] || null;
}

/**
 * Strict ownership rule:
 * - Exactly ONE starter car (starterCarId) is free and unlocked by default.
 * - Every other car is locked until its ID is permanently saved in ownedCarIds.
 */
export function isCarOwned(
  car: CarModelSpec | null | undefined,
  ownedCarIds: string[],
  starterCarId: string | null
): boolean {
  if (!car) return false;
  if (starterCarId && car.id === starterCarId) return true;
  return ownedCarIds.includes(car.id);
}

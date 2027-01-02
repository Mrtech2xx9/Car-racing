import { PlayerProfile } from './playerProfile';
import { CarModelSpec } from './types';

export const DAILY_REWARDS_7DAY = [1000, 1500, 2000, 2500, 3500, 4500, 7500] as const;

export const MULTIPLAYER_POSITION_REWARDS: Record<number, number> = {
  1: 6000,
  2: 4500,
  3: 3500,
  4: 2500,
  5: 1500,
  6: 1500,
  7: 1500,
  8: 1500,
};

export interface WalletTransaction {
  id: string;
  source:
    | 'career'
    | 'multiplayer'
    | 'daily'
    | 'open_world'
    | 'achievement'
    | 'championship'
    | 'garage'
    | 'dealership'
    | 'upgrade'
    | 'customization'
    | 'rewarded_ad';
  label: string;
  amount: number; // positive for earn, negative for spend
  currency: 'coins' | 'diamonds';
  timestamp: number;
}

export interface CareerLevelRecord {
  completed: boolean;
  bestTimeMs: number | null;
  bestPosition: number | null;
  stars: number; // 0..3
  wins: number;
  attempts: number;
}

export interface OpenWorldLandmark {
  id: string;
  name: string;
  kind: 'location' | 'hidden';
  x: number;
  z: number;
  radius: number;
  rewardCoins: number;
  description: string;
}

export const OPEN_WORLD_LANDMARKS: OpenWorldLandmark[] = [
  { id: 'ow-central-plaza', name: 'Central City Plaza', kind: 'location', x: 0, z: 0, radius: 34, rewardCoins: 500, description: 'Downtown intersection surrounded by glass towers.' },
  { id: 'ow-showroom', name: 'Dravyron Flagship Showroom', kind: 'location', x: -150, z: -30, radius: 26, rewardCoins: 500, description: 'Luxury automotive showcase district.' },
  { id: 'ow-river-bridge', name: 'Emerald River Bridge', kind: 'location', x: 295, z: 0, radius: 32, rewardCoins: 500, description: 'Steel highway bridge spanning the animated river.' },
  { id: 'ow-mountain-tunnel', name: 'West Alpine Tunnel', kind: 'location', x: -420, z: -200, radius: 36, rewardCoins: 500, description: 'Mountain highway bore cutting through rocky cliffs.' },
  { id: 'ow-airport', name: 'Dravyron Airfield Runway', kind: 'location', x: 550, z: -240, radius: 44, rewardCoins: 500, description: 'Open flat tarmac built for top-speed runs.' },
  { id: 'ow-village', name: 'East Hillside Village', kind: 'location', x: 535, z: 280, radius: 38, rewardCoins: 500, description: 'Terracotta countryside cottages along the valley.' },
  { id: 'ow-hidden-deck', name: 'Hidden Skydeck Garage', kind: 'hidden', x: -185, z: 185, radius: 28, rewardCoins: 1000, description: 'Secret multi-level parking sanctuary.' },
  { id: 'ow-hidden-north', name: 'Hidden North Overpass', kind: 'hidden', x: 0, z: -420, radius: 30, rewardCoins: 1000, description: 'Scenic outer ring straightaway.' },
  { id: 'ow-hidden-harbor', name: 'Hidden Harbor Apron', kind: 'hidden', x: 215, z: 145, radius: 28, rewardCoins: 1000, description: 'Quiet waterfront parking viewpoint.' },
  { id: 'ow-hidden-south', name: 'Hidden South Forest Curve', kind: 'hidden', x: -420, z: 420, radius: 32, rewardCoins: 1000, description: 'Remote corner at the edge of the open world.' },
];

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  rewardCoins: number;
  rewardDiamonds: number;
  check: (p: PlayerProfile, cars: CarModelSpec[]) => boolean;
}

export const ACHIEVEMENTS_CATALOG: AchievementDef[] = [
  {
    id: 'first-race',
    title: 'First Race',
    desc: 'Complete your first race in any mode.',
    rewardCoins: 1000,
    rewardDiamonds: 5,
    check: (p) => p.totalRaces >= 1,
  },
  {
    id: 'first-victory',
    title: 'First Victory',
    desc: 'Finish 1st in a race.',
    rewardCoins: 2000,
    rewardDiamonds: 10,
    check: (p) => p.wins >= 1,
  },
  {
    id: 'wins-10',
    title: '10 Wins',
    desc: 'Win 10 races across Career or Multiplayer.',
    rewardCoins: 4000,
    rewardDiamonds: 15,
    check: (p) => p.wins >= 10,
  },
  {
    id: 'wins-50',
    title: '50 Wins',
    desc: 'Win 50 races and dominate the grid.',
    rewardCoins: 10000,
    rewardDiamonds: 35,
    check: (p) => p.wins >= 50,
  },
  {
    id: 'wins-100',
    title: '100 Wins',
    desc: 'Claim 100 career victories.',
    rewardCoins: 25000,
    rewardDiamonds: 75,
    check: (p) => p.wins >= 100,
  },
  {
    id: 'first-supercar',
    title: 'First Supercar',
    desc: 'Own a Supercar or higher-tier machine.',
    rewardCoins: 3000,
    rewardDiamonds: 15,
    check: (p, cars) =>
      cars.some(
        (c) =>
          p.ownedCarIds.includes(c.id) &&
          (c.category === 'Supercars' || c.category === 'Hypercars' || c.category === 'Legendary Cars' || c.rarity === 'EPIC' || c.rarity === 'LEGENDARY')
      ),
  },
  {
    id: 'first-hypercar',
    title: 'First Hypercar',
    desc: 'Own a Hypercar or Legendary car.',
    rewardCoins: 5000,
    rewardDiamonds: 25,
    check: (p, cars) =>
      cars.some(
        (c) =>
          p.ownedCarIds.includes(c.id) &&
          (c.category === 'Hypercars' || c.category === 'Legendary Cars' || c.rarity === 'LEGENDARY')
      ),
  },
  {
    id: 'clean-racer',
    title: 'Clean Racer',
    desc: 'Finish a race with zero collisions.',
    rewardCoins: 2500,
    rewardDiamonds: 10,
    check: (p) => (p.cleanRacesCount ?? 0) >= 1,
  },
  {
    id: 'open-world-explorer',
    title: 'Open World Explorer',
    desc: 'Discover 5 locations or hidden landmarks in Open World.',
    rewardCoins: 3000,
    rewardDiamonds: 15,
    check: (p) => (p.discoveredLandmarkIds?.length ?? 0) >= 5,
  },
  {
    id: 'career-champion',
    title: 'Career Champion',
    desc: 'Complete 50 Career levels.',
    rewardCoins: 12000,
    rewardDiamonds: 50,
    check: (p) => p.completedCareerIds.filter((id) => id.startsWith('career-lv-')).length >= 50,
  },
  {
    id: 'multiplayer-champion',
    title: 'Multiplayer Champion',
    desc: 'Win an online multiplayer race against real players.',
    rewardCoins: 5000,
    rewardDiamonds: 25,
    check: (p) => p.multiplayerWins >= 1,
  },
  {
    id: 'world-legends-champion',
    title: 'World Legends Champion',
    desc: 'Complete Level 100 — World Legends Final Championship.',
    rewardCoins: 25000,
    rewardDiamonds: 100,
    check: (p) => p.completedCareerIds.includes('career-lv-100'),
  },
];

/** Returns current date key in Indian Standard Time (IST, UTC+05:30), e.g. "2027-01-01". */
export function getIstDateKey(nowMs = Date.now()): string {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const d = new Date(nowMs + istOffsetMs);
  return d.toISOString().slice(0, 10);
}

/** Milliseconds remaining until next midnight IST (00:00:00 IST). */
export function getMsUntilNextIstReset(nowMs = Date.now()): number {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const shifted = nowMs + istOffsetMs;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextMidnightShifted = (Math.floor(shifted / dayMs) + 1) * dayMs;
  return Math.max(0, nextMidnightShifted - shifted);
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function appendWalletTx(
  history: WalletTransaction[] | undefined,
  tx: WalletTransaction
): WalletTransaction[] {
  const list = Array.isArray(history) ? history : [];
  if (list.some((item) => item.id === tx.id)) return list;
  return [tx, ...list].slice(0, 200);
}

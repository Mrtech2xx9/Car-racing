import { BiomeId, GameMode, TrackCategoryId, WeatherPresetId, WeatherSettings } from './types';

export interface CareerWorldMeta {
  index: number; // 0..9
  name: string;
  rangeLabel: string;
  biome: BiomeId;
  category: TrackCategoryId;
  description: string;
  accentHex: string;
}

export const CAREER_WORLDS: CareerWorldMeta[] = [
  {
    index: 0,
    name: 'Beginner Roads',
    rangeLabel: 'Levels 1–10',
    biome: 'grandprix',
    category: 'countryside',
    description: 'Scenic ovals, rolling farm roads, and gentle village circuits.',
    accentHex: '#22c55e',
  },
  {
    index: 1,
    name: 'Forest Challenge',
    rangeLabel: 'Levels 11–20',
    biome: 'forest',
    category: 'dense_forest',
    description: 'Misty woodland loops, switchbacks, and rain-slicked canopy trails.',
    accentHex: '#10b981',
  },
  {
    index: 2,
    name: 'Mountain Racing',
    rangeLabel: 'Levels 21–30',
    biome: 'alpine',
    category: 'mountain_roads',
    description: 'High-altitude passes, tunnels, cliffs, and snowy summit rings.',
    accentHex: '#38bdf8',
  },
  {
    index: 3,
    name: 'Coastal Racing',
    rangeLabel: 'Levels 31–40',
    biome: 'coastal',
    category: 'coastal_roads',
    description: 'Oceanfront sweepers, bridges, lighthouses, and stormy shorelines.',
    accentHex: '#0ea5e9',
  },
  {
    index: 4,
    name: 'Desert Racing',
    rangeLabel: 'Levels 41–50',
    biome: 'desert',
    category: 'desert_racing',
    description: 'Sun-baked dunes, canyons, oasis runs, and blinding sandstorms.',
    accentHex: '#f59e0b',
  },
  {
    index: 5,
    name: 'City Racing',
    rangeLabel: 'Levels 51–60',
    biome: 'metro',
    category: 'modern_city',
    description: 'Downtown sprints, neon boulevards, tunnels, and wet night streets.',
    accentHex: '#eab308',
  },
  {
    index: 6,
    name: 'Professional Circuits',
    rangeLabel: 'Levels 61–70',
    biome: 'grandprix',
    category: 'professional_gp',
    description: 'FIA-grade international raceways built for precision lap pace.',
    accentHex: '#ef4444',
  },
  {
    index: 7,
    name: 'Extreme Roads',
    rangeLabel: 'Levels 71–80',
    biome: 'alpine',
    category: 'extreme_racing',
    description: 'Storm ridges, cliff passes, heavy rain, snow, and treacherous nights.',
    accentHex: '#f43f5e',
  },
  {
    index: 8,
    name: 'Elite Championship',
    rangeLabel: 'Levels 81–90',
    biome: 'grandprix',
    category: 'highway_racing',
    description: 'High-stakes multi-biome events against elite championship drivers.',
    accentHex: '#a855f7',
  },
  {
    index: 9,
    name: 'World Legends',
    rangeLabel: 'Levels 91–100',
    biome: 'grandprix',
    category: 'extreme_racing',
    description: 'The ultimate 10-event global finale for immortal racing glory.',
    accentHex: '#fbbf24',
  },
];

export const CAREER_TRACK_NAMES_100: readonly string[] = [
  // 1-10: Beginner Roads
  'Lakeside Oval',
  'Rolling Hills Sprint',
  'Farm Road Circuit',
  'Pine Bend Track',
  'Riverside Dash',
  'Village Ring',
  'Meadow Grand Prix',
  'Quarry Short Course',
  'Orchard Road Run',
  'Sunrise Racing Circuit',
  // 11-20: Forest Challenge
  'Deepwood Loop',
  'Fern Valley Sprint',
  'Twin Creek Circuit',
  'Redwood Switchback',
  'Canopy Ring',
  'Moss Ridge Route',
  'Riverwood Grand Prix',
  'Fog Hollow Run',
  'Pinecrest Endurance',
  'Wildwood Finale',
  // 21-30: Mountain Racing
  'Alpine Pass',
  'Eagle Ridge Circuit',
  'Mountain Tunnel Sprint',
  'Cliffside Challenge',
  'Snow Peak Road',
  'Valley Switchback',
  'High Summit Ring',
  'Rocky Mountain Run',
  'Glacier Pass',
  'Summit Championship',
  // 31-40: Coastal Racing
  'Oceanfront Sprint',
  'Palm Coast Circuit',
  'Seaside Cliff Road',
  'Harbor Run',
  'Tropical Beach Loop',
  'Lighthouse Route',
  'Island Bridge Circuit',
  'Coastal Tunnel Run',
  'Ocean Sunset Sprint',
  'Blue Horizon Championship',
  // 41-50: Desert Racing
  'Desert Dune Circuit',
  'Sandstone Sprint',
  'Canyon Road Challenge',
  'Dust Valley Run',
  'Desert Highway GP',
  'Rocky Dunes Circuit',
  'Oasis Road Race',
  'Red Canyon Endurance',
  'Desert Night Run',
  'Sandstorm Championship',
  // 51-60: City Racing
  'Downtown Sprint',
  'Neon Boulevard Circuit',
  'Airport Runway Race',
  'Industrial District Route',
  'Skyscraper Loop',
  'Riverside City Circuit',
  'Underground Tunnel Run',
  'Urban Night Sprint',
  'Metro Ring',
  'Capital City Championship',
  // 61-70: Professional Circuits
  'Precision GP Circuit',
  'Grand Prix International',
  'High-Speed Raceway',
  'Technical Corner Circuit',
  'Pro Racing Ring',
  'Velocity Sprint',
  'Apex Racing Circuit',
  'Endurance Grand Prix',
  'Night Pro Circuit',
  'Professional Championship',
  // 71-80: Extreme Roads
  'Storm Ridge',
  'Extreme Mountain Pass',
  'Forest Cliff Run',
  'Heavy Rain Challenge',
  'Snow Valley Circuit',
  'Rocky Edge Road',
  'Desert Crosswind',
  'Glacier Highway',
  'Extreme Night Route',
  'Extreme Racing Finale',
  // 81-90: Elite Championship
  'Elite Coastal GP',
  'Elite Mountain Circuit',
  'Elite Forest Endurance',
  'Elite Desert Sprint',
  'Elite City Circuit',
  'Elite Technical GP',
  'Elite Wet-Road Challenge',
  'Elite Night Championship',
  'Elite High-Speed Circuit',
  'Elite World Final',
  // 91-100: World Legends
  'Legendary Sunrise Circuit',
  'Legendary Tropical GP',
  'Legendary Coastal Storm',
  'Legendary Forest Race',
  'Legendary Mountain Challenge',
  'Legendary Desert Race',
  'Legendary Neon City',
  'Legendary Snow Championship',
  'Legendary Sunset Grand Prix',
  'World Legends Final Championship',
];

export interface CareerWeatherSpec {
  label: string;
  preset: WeatherPresetId;
  settings: WeatherSettings;
  dynamic?: boolean;
  dust?: boolean;
  thunderstorm?: boolean;
}

function w(
  label: string,
  preset: WeatherPresetId,
  timeOfDay: number,
  rain: number,
  snow: number,
  fog: number,
  windSpeed: number,
  trackTemp: number,
  cloudCover: number,
  extra?: { dynamic?: boolean; dust?: boolean; thunderstorm?: boolean; windAngle?: number }
): CareerWeatherSpec {
  return {
    label,
    preset,
    dynamic: extra?.dynamic,
    dust: extra?.dust,
    thunderstorm: extra?.thunderstorm,
    settings: {
      preset,
      timeOfDay,
      rain,
      snow,
      fog,
      windSpeed,
      windAngle: extra?.windAngle ?? 135,
      trackTemp,
      cloudCover,
    },
  };
}

export const CAREER_WEATHER_100: readonly CareerWeatherSpec[] = [
  // Levels 1–10: Beginner Roads
  w('Clear sunrise', 'clear', 6.8, 0, 0, 0.08, 8, 22, 0.14),
  w('Sunny morning', 'clear', 9.5, 0, 0, 0.04, 10, 28, 0.18),
  w('Partly cloudy afternoon', 'overcast', 14.5, 0, 0, 0.08, 14, 27, 0.45),
  w('Light morning mist', 'fog', 7.4, 0, 0, 0.34, 8, 19, 0.42),
  w('Golden sunset', 'sunset', 18.1, 0, 0, 0.16, 12, 24, 0.3),
  w('Cloudy afternoon', 'overcast', 15.2, 0, 0, 0.18, 18, 22, 0.72),
  w('Light rain', 'light_rain', 13.8, 0.34, 0, 0.24, 20, 18, 0.76),
  w('Post-rain atmosphere', 'light_rain', 16.0, 0.16, 0, 0.22, 16, 19, 0.56),
  w('Golden hour', 'sunset', 17.6, 0, 0, 0.14, 10, 26, 0.25),
  w('Clear night with track lights', 'night', 22.0, 0, 0, 0.12, 10, 16, 0.2),

  // Levels 11–20: Forest Challenge
  w('Dense forest fog', 'fog', 8.0, 0.08, 0, 0.78, 8, 14, 0.85),
  w('Sunlight through trees', 'clear', 10.5, 0, 0, 0.12, 12, 21, 0.28),
  w('Forest rain', 'rain', 14.0, 0.68, 0, 0.38, 24, 15, 0.88),
  w('Wet forest road', 'light_rain', 15.4, 0.28, 0, 0.3, 18, 16, 0.72),
  w('Cloudy woodland', 'overcast', 13.0, 0, 0, 0.26, 16, 17, 0.82),
  w('Heavy forest mist', 'fog', 7.2, 0.14, 0, 0.82, 10, 13, 0.9),
  w('Windy forest', 'overcast', 15.8, 0.06, 0, 0.22, 54, 16, 0.65),
  w('Forest sunset', 'sunset', 18.0, 0, 0, 0.2, 14, 18, 0.42),
  w('Night forest', 'night', 22.5, 0.05, 0, 0.24, 12, 12, 0.35),
  w('Foggy forest sunrise', 'fog', 6.5, 0.06, 0, 0.68, 10, 13, 0.68),

  // Levels 21–30: Mountain Racing
  w('Clear mountain morning', 'clear', 8.5, 0, 0, 0.08, 16, 14, 0.15),
  w('Cloud-covered peaks', 'overcast', 12.8, 0, 0, 0.32, 26, 11, 0.88),
  w('Mountain fog', 'fog', 9.0, 0.08, 0, 0.76, 18, 9, 0.84),
  w('Mountain rain', 'rain', 14.2, 0.72, 0, 0.42, 34, 10, 0.92),
  w('Wet mountain asphalt', 'light_rain', 15.0, 0.32, 0, 0.3, 28, 11, 0.74),
  w('Strong mountain wind', 'overcast', 13.5, 0, 0, 0.2, 74, 10, 0.64),
  w('Storm clouds', 'storm', 17.5, 0.45, 0, 0.46, 56, 9, 0.98, { thunderstorm: true }),
  w('Snowfall', 'snow', 11.5, 0, 0.82, 0.44, 32, -2, 0.92),
  w('Snow-covered surroundings', 'snow', 13.2, 0, 0.56, 0.32, 22, -4, 0.72),
  w('Cold mountain night', 'night', 22.8, 0, 0.25, 0.22, 24, -3, 0.38),

  // Levels 31–40: Coastal Racing
  w('Coastal sunshine', 'clear', 11.2, 0, 0, 0.06, 18, 30, 0.2),
  w('Ocean mist', 'fog', 7.8, 0.05, 0, 0.48, 22, 21, 0.52),
  w('Cloudy seaside', 'overcast', 14.0, 0, 0, 0.18, 26, 22, 0.76),
  w('Coastal rain', 'rain', 15.2, 0.66, 0, 0.36, 38, 19, 0.88),
  w('Wet coastal highway', 'light_rain', 16.0, 0.26, 0, 0.22, 28, 21, 0.62),
  w('Strong sea breeze', 'clear', 13.4, 0, 0, 0.1, 62, 25, 0.36),
  w('Coastal sunset', 'sunset', 18.4, 0, 0, 0.18, 20, 24, 0.34),
  w('Stormy ocean', 'storm', 18.9, 0.94, 0, 0.52, 72, 16, 1.0, { thunderstorm: true }),
  w('Coastal night', 'night', 22.2, 0.08, 0, 0.18, 24, 18, 0.3),
  w('Foggy coastal sunrise', 'fog', 6.4, 0.08, 0, 0.66, 16, 17, 0.64),

  // Levels 41–50: Desert Racing
  w('Desert morning', 'clear', 8.2, 0, 0, 0.1, 16, 31, 0.12),
  w('Extreme sunlight', 'clear', 13.0, 0, 0, 0.05, 18, 49, 0.06),
  w('Desert haze', 'overcast', 15.0, 0, 0, 0.38, 26, 44, 0.28, { dust: true }),
  w('Windy sand', 'overcast', 14.2, 0, 0, 0.44, 62, 41, 0.4, { dust: true }),
  w('Sandstorm', 'fog', 16.0, 0, 0, 0.82, 86, 39, 0.88, { dust: true }),
  w('Cloudy desert', 'overcast', 12.4, 0, 0, 0.2, 24, 34, 0.72),
  w('Desert sunset', 'sunset', 18.3, 0, 0, 0.22, 20, 32, 0.26, { dust: true }),
  w('Cool desert evening', 'sunset', 19.6, 0, 0, 0.14, 14, 21, 0.18),
  w('Clear desert night', 'night', 23.0, 0, 0, 0.08, 12, 14, 0.1),
  w('Dusty sunrise', 'sunset', 6.5, 0, 0, 0.42, 34, 24, 0.36, { dust: true }),

  // Levels 51–60: City Racing
  w('Sunny city morning', 'clear', 8.8, 0, 0, 0.08, 10, 26, 0.16),
  w('Bright city afternoon', 'clear', 13.8, 0, 0, 0.06, 12, 32, 0.22),
  w('Cloudy urban sky', 'overcast', 15.0, 0, 0, 0.18, 16, 23, 0.76),
  w('Light city rain', 'light_rain', 16.2, 0.38, 0, 0.26, 18, 19, 0.78),
  w('Wet reflective roads', 'rain', 18.6, 0.64, 0, 0.24, 16, 18, 0.82),
  w('Evening traffic lights', 'sunset', 19.2, 0.1, 0, 0.18, 12, 20, 0.42),
  w('Neon rainy night', 'rain', 22.6, 0.76, 0, 0.22, 20, 17, 0.88),
  w('Foggy city streets', 'fog', 7.4, 0.1, 0, 0.72, 10, 15, 0.84),
  w('Sunset between buildings', 'sunset', 18.1, 0, 0, 0.16, 14, 25, 0.32),
  w('Clear night racing', 'night', 23.1, 0, 0, 0.1, 10, 17, 0.18),

  // Levels 61–70: Professional Circuits
  w('Clear racing morning', 'clear', 9.2, 0, 0, 0.04, 10, 27, 0.16),
  w('Bright sunny circuit', 'clear', 12.6, 0, 0, 0.03, 12, 36, 0.14),
  w('Partly cloudy circuit', 'overcast', 14.4, 0, 0, 0.08, 16, 29, 0.48),
  w('Light rain circuit', 'light_rain', 15.0, 0.36, 0, 0.22, 20, 20, 0.74),
  w('Wet racing surface', 'rain', 15.8, 0.62, 0, 0.28, 22, 18, 0.84),
  w('Heavy clouds', 'overcast', 13.6, 0.08, 0, 0.24, 24, 20, 0.92),
  w('Sunset championship', 'sunset', 18.2, 0, 0, 0.15, 14, 25, 0.34),
  w('Night circuit', 'night', 22.4, 0, 0, 0.1, 12, 17, 0.2),
  w('Foggy racing', 'fog', 7.8, 0.08, 0, 0.7, 12, 15, 0.82),
  w('Windy circuit', 'overcast', 14.6, 0, 0, 0.14, 64, 22, 0.56),

  // Levels 71–80: Extreme Roads
  w('Heavy rain', 'rain', 15.4, 0.9, 0, 0.42, 42, 14, 0.96),
  w('Thunderstorm atmosphere', 'storm', 19.6, 1.0, 0, 0.58, 76, 12, 1.0, { thunderstorm: true }),
  w('Dense fog', 'fog', 7.6, 0.16, 0, 0.88, 14, 12, 0.92),
  w('Strong winds', 'overcast', 14.0, 0.12, 0, 0.28, 88, 15, 0.74),
  w('Wet mountain road', 'rain', 16.0, 0.68, 0, 0.38, 34, 11, 0.88),
  w('Snowfall', 'snow', 12.0, 0, 0.92, 0.48, 38, -4, 0.95),
  w('Snowy surroundings', 'snow', 13.6, 0, 0.62, 0.34, 26, -5, 0.78),
  w('Dusty highway', 'overcast', 15.2, 0, 0, 0.46, 58, 38, 0.48, { dust: true }),
  w('Dramatic cloudy sunset', 'sunset', 18.5, 0.15, 0, 0.26, 36, 19, 0.84),
  w('Extreme night', 'night', 23.4, 0.35, 0, 0.32, 34, 11, 0.68, { thunderstorm: true }),

  // Levels 81–90: Elite Championship
  w('Clear championship morning', 'clear', 9.0, 0, 0, 0.05, 12, 26, 0.15),
  w('Golden sunset', 'sunset', 18.3, 0, 0, 0.16, 16, 24, 0.34),
  w('Heavy clouds', 'overcast', 14.0, 0.1, 0, 0.24, 28, 19, 0.92),
  w('Rainy championship', 'rain', 15.5, 0.78, 0, 0.4, 34, 15, 0.9),
  w('Wet reflective circuit', 'rain', 19.0, 0.58, 0, 0.22, 20, 17, 0.8),
  w('Thick fog', 'fog', 7.2, 0.14, 0, 0.86, 14, 13, 0.92),
  w('Approaching storm', 'storm', 17.8, 0.62, 0, 0.48, 60, 15, 0.98, { thunderstorm: true }),
  w('Night championship', 'night', 22.8, 0.12, 0, 0.18, 18, 16, 0.28),
  w('Cold mountain atmosphere', 'snow', 11.8, 0, 0.48, 0.36, 30, 0, 0.8),
  w('Dynamic changing weather', 'light_rain', 15.0, 0.42, 0, 0.3, 32, 18, 0.76, { dynamic: true, thunderstorm: true }),

  // Levels 91–100: World Legends
  w('Championship sunrise', 'clear', 6.8, 0, 0, 0.12, 14, 24, 0.22),
  w('Tropical atmosphere', 'clear', 12.2, 0.08, 0, 0.12, 22, 34, 0.36),
  w('Heavy coastal rain', 'storm', 16.4, 0.96, 0, 0.5, 74, 17, 0.98, { thunderstorm: true }),
  w('Forest fog', 'fog', 7.5, 0.12, 0, 0.8, 14, 14, 0.88),
  w('Mountain storm', 'storm', 17.2, 0.92, 0.2, 0.56, 80, 7, 1.0, { thunderstorm: true }),
  w('Desert wind and dust', 'overcast', 15.0, 0, 0, 0.56, 78, 42, 0.58, { dust: true }),
  w('Neon city rain', 'rain', 22.8, 0.82, 0, 0.24, 24, 16, 0.9),
  w('Snowy mountain championship', 'snow', 12.4, 0, 0.88, 0.46, 38, -5, 0.94),
  w('Dramatic changing sunset', 'sunset', 18.4, 0.2, 0, 0.24, 34, 22, 0.72, { dynamic: true }),
  w('Legendary final championship weather', 'storm', 18.8, 0.65, 0, 0.36, 54, 18, 0.92, { dynamic: true, thunderstorm: true }),
];

/**
 * Single source of truth for Career base rewards (Section 19).
 * Levels 1-10: 500-1,000 ... Levels 91-100: 5,000-6,000
 */
export function getCareerBaseCoins(level: number): number {
  const lv = Math.max(1, Math.min(100, Math.floor(level)));
  const tier = Math.floor((lv - 1) / 10); // 0..9
  const posInTier = (lv - 1) % 10; // 0..9
  const ranges: Array<[number, number]> = [
    [500, 1000],
    [1000, 1500],
    [1500, 2000],
    [2000, 2500],
    [2500, 3000],
    [3000, 3500],
    [3500, 4000],
    [4000, 4500],
    [4500, 5000],
    [5000, 6000],
  ];
  const [min, max] = ranges[tier];
  const raw = min + ((max - min) * posInTier) / 9;
  return Math.round(raw / 50) * 50;
}

export interface CareerRewardBreakdown {
  baseCoins: number;
  positionBonus: number;
  cleanRaceBonus: number;
  objectivesBonus: number;
  firstCompletionBonus: number;
  championshipBonus: number;
  totalCoins: number;
  diamonds: number;
  stars: number;
}

export function computeCareerRewardBreakdown(params: {
  level: number;
  position: number;
  cleanRace: boolean;
  allObjectives: boolean;
  firstTimeCompletion: boolean;
  isChampionshipVictory: boolean;
}): CareerRewardBreakdown {
  const baseCoins = getCareerBaseCoins(params.level);
  const posMult =
    params.position === 1 ? 1.0 : params.position === 2 ? 0.7 : params.position === 3 ? 0.4 : 0.1;
  const positionBonus = Math.round(baseCoins * posMult);
  const cleanRaceBonus = params.cleanRace ? 500 : 0;
  const objectivesBonus = params.allObjectives ? 1000 : 0;
  const firstCompletionBonus = params.firstTimeCompletion ? 2000 : 0;
  const championshipBonus = params.isChampionshipVictory ? 5000 : 0;
  const totalCoins =
    baseCoins +
    positionBonus +
    cleanRaceBonus +
    objectivesBonus +
    firstCompletionBonus +
    championshipBonus;

  const isBoss = params.level % 10 === 0;
  const isSpecial = params.level % 5 === 0;
  const diamonds = params.firstTimeCompletion
    ? isBoss
      ? 25 + Math.floor(params.level / 10) * 5
      : isSpecial
        ? 10
        : 0
    : 0;

  let stars = 1;
  if (params.position <= 3 || params.allObjectives) stars = 2;
  if (params.position === 1 && (params.cleanRace || params.allObjectives)) stars = 3;

  return {
    baseCoins,
    positionBonus,
    cleanRaceBonus,
    objectivesBonus,
    firstCompletionBonus,
    championshipBonus,
    totalCoins,
    diamonds,
    stars,
  };
}

export function getCareerBiomeForLevel(level: number): BiomeId {
  const lv = Math.max(1, Math.min(100, Math.floor(level)));
  if (lv <= 10) return lv === 4 ? 'forest' : 'grandprix';
  if (lv <= 20) return 'forest';
  if (lv <= 30) return 'alpine';
  if (lv <= 40) return 'coastal';
  if (lv <= 50) return 'desert';
  if (lv <= 60) return 'metro';
  if (lv <= 70) return 'grandprix';
  if (lv <= 80) {
    if (lv === 73) return 'forest';
    if (lv === 77 || lv === 78) return 'desert';
    return 'alpine';
  }
  if (lv <= 90) {
    const map: Record<number, BiomeId> = {
      81: 'coastal',
      82: 'alpine',
      83: 'forest',
      84: 'desert',
      85: 'metro',
      86: 'grandprix',
      87: 'coastal',
      88: 'metro',
      89: 'alpine',
      90: 'grandprix',
    };
    return map[lv] || 'grandprix';
  }
  const legends: Record<number, BiomeId> = {
    91: 'grandprix',
    92: 'coastal',
    93: 'coastal',
    94: 'forest',
    95: 'alpine',
    96: 'desert',
    97: 'metro',
    98: 'alpine',
    99: 'coastal',
    100: 'grandprix',
  };
  return legends[lv] || 'grandprix';
}

export function getCareerModeForLevel(level: number): GameMode {
  const lv = Math.max(1, Math.min(100, Math.floor(level)));
  if (lv % 10 === 0) return 'street_racing'; // World Championship Final
  if (lv % 10 === 5) return 'time_trial'; // Special challenge every 5 levels
  if (lv % 10 === 8 && lv > 10 && lv < 90) return 'drift_challenge';
  return 'street_racing';
}

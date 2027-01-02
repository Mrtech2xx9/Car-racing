import {
  BiomeId,
  CareerEvent,
  Difficulty,
  TrackCategoryId,
  TrackDefinition,
  TrackPoint,
  WeatherPresetId,
} from './types';
import {
  CAREER_TRACK_NAMES_100,
  CAREER_WEATHER_100,
  CAREER_WORLDS,
  getCareerBaseCoins,
  getCareerBiomeForLevel,
  getCareerModeForLevel,
} from './careerData';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSvgPath(points: TrackPoint[], closed: boolean): string {
  if (points.length === 0) return '';
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const pad = 7;
  const viewW = 100 - pad * 2;
  const viewH = 64 - pad * 2;
  const scale = Math.min(viewW / w, viewH / h);
  const ox = pad + (viewW - w * scale) * 0.5;
  const oz = pad + (viewH - h * scale) * 0.5;

  const stride = Math.max(1, Math.floor(points.length / 72));
  const cmds: string[] = [];
  for (let i = 0; i < points.length; i += stride) {
    const px = ox + (points[i].x - minX) * scale;
    const py = oz + (points[i].z - minZ) * scale;
    cmds.push(`${cmds.length === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
  }
  if (closed && cmds.length > 2) cmds.push('Z');
  return cmds.join(' ');
}

export function computeTrackStats(
  points: TrackPoint[],
  closed: boolean
): { lengthKm: number; turns: number; elevationDelta: number } {
  let len = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let turns = 0;
  let turnAccum = 0;

  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;

    const prev = points[(i - 1 + points.length) % points.length];
    const dx1 = a.x - prev.x;
    const dz1 = a.z - prev.z;
    const dx2 = b.x - a.x;
    const dz2 = b.z - a.z;
    const m1 = Math.hypot(dx1, dz1);
    const m2 = Math.hypot(dx2, dz2);
    if (m1 > 0.01 && m2 > 0.01) {
      const dot = Math.max(-1, Math.min(1, (dx1 * dx2 + dz1 * dz2) / (m1 * m2)));
      const cross = dx1 * dz2 - dz1 * dx2;
      const angle = Math.acos(dot);
      if (angle > 0.075) {
        if (Math.sign(cross) !== Math.sign(turnAccum) && Math.abs(turnAccum) > 0.34) {
          turns++;
          turnAccum = 0;
        }
        turnAccum += Math.sign(cross || 1) * angle;
      } else if (Math.abs(turnAccum) > 0.4) {
        turns++;
        turnAccum = 0;
      }
    }
  }
  if (Math.abs(turnAccum) > 0.38) turns++;

  return {
    lengthKm: Number(Math.max(0.8, len / 1000).toFixed(2)),
    turns: Math.max(4, Math.min(36, turns)),
    elevationDelta: Math.round(Math.max(0, maxY - minY)),
  };
}

interface TrackBlueprint {
  name: string;
  country: string;
  biome: BiomeId;
  weather: WeatherPresetId;
  difficultyHint?: Difficulty;
}

const CATEGORY_CONFIG: Record<
  TrackCategoryId,
  {
    idPrefix: string;
    shapeMode:
      | 'gp'
      | 'mountain'
      | 'forest'
      | 'countryside'
      | 'coastal'
      | 'desert'
      | 'city'
      | 'highway'
      | 'rally'
      | 'extreme';
    baseGrip: number;
    widthRange: [number, number];
    radiusRange: [number, number];
    elevRange: [number, number];
    tracks: TrackBlueprint[];
  }
> = {
  professional_gp: {
    idPrefix: 'grandprix',
    shapeMode: 'gp',
    baseGrip: 1.07,
    widthRange: [14.5, 16.5],
    radiusRange: [280, 390],
    elevRange: [6, 15],
    tracks: [
      { name: 'Silverline Grand Prix', country: 'United Kingdom', biome: 'grandprix', weather: 'clear' },
      { name: 'Monza Park Autodromo', country: 'Italy', biome: 'grandprix', weather: 'clear' },
      { name: 'Ardennes Forest Ring', country: 'Belgium', biome: 'grandprix', weather: 'overcast' },
      { name: 'Suzuka Apex Figure', country: 'Japan', biome: 'grandprix', weather: 'light_rain' },
      { name: 'Catalonia Circuit Park', country: 'Spain', biome: 'grandprix', weather: 'sunset' },
      { name: 'Styria High Bowl', country: 'Austria', biome: 'grandprix', weather: 'clear' },
      { name: 'Interlagos Crest Bowl', country: 'Brazil', biome: 'grandprix', weather: 'light_rain' },
      { name: 'Melbourne Albert Park', country: 'Australia', biome: 'grandprix', weather: 'clear' },
      { name: 'Northwind GP Ring', country: 'Germany', biome: 'grandprix', weather: 'overcast' },
      { name: 'Velodrom Republic GP', country: 'France', biome: 'grandprix', weather: 'sunset' },
    ],
  },
  mountain_roads: {
    idPrefix: 'alpine',
    shapeMode: 'mountain',
    baseGrip: 0.93,
    widthRange: [11.0, 13.0],
    radiusRange: [255, 345],
    elevRange: [28, 48],
    tracks: [
      { name: 'Stelvio Switchbacks', country: 'Italy', biome: 'alpine', weather: 'fog' },
      { name: 'Furka Summit Pass', country: 'Switzerland', biome: 'alpine', weather: 'clear' },
      { name: 'Grossglockner Ridge', country: 'Austria', biome: 'alpine', weather: 'snow' },
      { name: 'Col du Galibier Loop', country: 'France', biome: 'alpine', weather: 'overcast' },
      { name: 'Hakone Turnpike Run', country: 'Japan', biome: 'alpine', weather: 'fog' },
      { name: 'Trollstigen Crestway', country: 'Norway', biome: 'alpine', weather: 'snow' },
      { name: 'Dolomites Pine Pass', country: 'Italy', biome: 'alpine', weather: 'clear' },
      { name: 'Andes Condor Climb', country: 'Chile', biome: 'alpine', weather: 'sunset' },
      { name: 'Rocky Peak Circuit', country: 'Canada', biome: 'alpine', weather: 'overcast' },
      { name: 'Matterhorn Sky Loop', country: 'Switzerland', biome: 'alpine', weather: 'snow' },
    ],
  },
  dense_forest: {
    idPrefix: 'forest',
    shapeMode: 'forest',
    baseGrip: 0.91,
    widthRange: [11.2, 13.2],
    radiusRange: [240, 330],
    elevRange: [12, 24],
    tracks: [
      { name: 'Blackwood Canopy Trail', country: 'Germany', biome: 'forest', weather: 'fog' },
      { name: 'Redwood Mist Ribbon', country: 'United States', biome: 'forest', weather: 'overcast' },
      { name: 'Arashiyama Bamboo Loop', country: 'Japan', biome: 'forest', weather: 'light_rain' },
      { name: 'Taiga Pine S-Curves', country: 'Finland', biome: 'forest', weather: 'fog' },
      { name: 'Carpathian Oak Run', country: 'Romania', biome: 'forest', weather: 'overcast' },
      { name: 'Emerald Fern Circuit', country: 'New Zealand', biome: 'forest', weather: 'clear' },
      { name: 'Whispering Birch Track', country: 'Sweden', biome: 'forest', weather: 'light_rain' },
      { name: 'Misty Cedar Hollow', country: 'Canada', biome: 'forest', weather: 'fog' },
      { name: 'Western Ghats Woods', country: 'India', biome: 'forest', weather: 'storm' },
      { name: 'Sherwood Deep Loop', country: 'United Kingdom', biome: 'forest', weather: 'overcast' },
    ],
  },
  countryside: {
    idPrefix: 'countryside',
    shapeMode: 'countryside',
    baseGrip: 0.98,
    widthRange: [11.8, 13.8],
    radiusRange: [275, 370],
    elevRange: [9, 19],
    tracks: [
      { name: 'Tuscany Vineyard Loop', country: 'Italy', biome: 'grandprix', weather: 'sunset' },
      { name: 'Cotswold Meadow Lane', country: 'United Kingdom', biome: 'forest', weather: 'clear' },
      { name: 'Provence Lavender Run', country: 'France', biome: 'grandprix', weather: 'clear' },
      { name: 'Bavaria Orchard Ring', country: 'Germany', biome: 'forest', weather: 'overcast' },
      { name: 'Highland Glen Road', country: 'Scotland', biome: 'forest', weather: 'light_rain' },
      { name: 'Kentucky Bluegrass Loop', country: 'United States', biome: 'grandprix', weather: 'clear' },
      { name: 'Napa Valley Crest', country: 'United States', biome: 'grandprix', weather: 'sunset' },
      { name: 'Wicklow Clover Hills', country: 'Ireland', biome: 'forest', weather: 'overcast' },
      { name: 'Hokkaido Farm Circuit', country: 'Japan', biome: 'grandprix', weather: 'clear' },
      { name: 'Otago Valley Sweeper', country: 'New Zealand', biome: 'forest', weather: 'sunset' },
    ],
  },
  coastal_roads: {
    idPrefix: 'coastal',
    shapeMode: 'coastal',
    baseGrip: 1.0,
    widthRange: [12.5, 14.8],
    radiusRange: [270, 385],
    elevRange: [12, 26],
    tracks: [
      { name: 'Amalfi Cliff Circuit', country: 'Italy', biome: 'coastal', weather: 'sunset' },
      { name: 'Pacific Highway One', country: 'United States', biome: 'coastal', weather: 'clear' },
      { name: 'Azure Riviera Bend', country: 'France', biome: 'coastal', weather: 'clear' },
      { name: 'Chapman Peak Bay', country: 'South Africa', biome: 'coastal', weather: 'sunset' },
      { name: 'Great Ocean Sweeper', country: 'Australia', biome: 'coastal', weather: 'clear' },
      { name: 'Algarve Headland Loop', country: 'Portugal', biome: 'coastal', weather: 'sunset' },
      { name: 'Santorini Caldera Arc', country: 'Greece', biome: 'coastal', weather: 'clear' },
      { name: 'Konkan Shoreline Run', country: 'India', biome: 'coastal', weather: 'light_rain' },
      { name: 'Lofoten Fjord Ribbon', country: 'Norway', biome: 'coastal', weather: 'fog' },
      { name: 'Okinawa Reef Drive', country: 'Japan', biome: 'coastal', weather: 'clear' },
    ],
  },
  desert_racing: {
    idPrefix: 'desert',
    shapeMode: 'desert',
    baseGrip: 0.94,
    widthRange: [14.0, 16.5],
    radiusRange: [290, 410],
    elevRange: [8, 22],
    tracks: [
      { name: 'Mojave Sun Circuit', country: 'United States', biome: 'desert', weather: 'clear' },
      { name: 'Red Rock Mesa Loop', country: 'United States', biome: 'desert', weather: 'sunset' },
      { name: 'Sakhir Oasis Ring', country: 'Bahrain', biome: 'desert', weather: 'night' },
      { name: 'Dune Mirage Basin', country: 'UAE', biome: 'desert', weather: 'clear' },
      { name: 'Sahara Ridge Sprint', country: 'Morocco', biome: 'desert', weather: 'sunset' },
      { name: 'Atacama Salt Arc', country: 'Chile', biome: 'desert', weather: 'clear' },
      { name: 'Wadi Rum Canyon Run', country: 'Jordan', biome: 'desert', weather: 'sunset' },
      { name: 'Namib Horizon Loop', country: 'Namibia', biome: 'desert', weather: 'clear' },
      { name: 'Thar Golden Dustway', country: 'India', biome: 'desert', weather: 'overcast' },
      { name: 'Outback Ochre Oval', country: 'Australia', biome: 'desert', weather: 'clear' },
    ],
  },
  modern_city: {
    idPrefix: 'metro',
    shapeMode: 'city',
    baseGrip: 0.99,
    widthRange: [12.5, 14.2],
    radiusRange: [230, 320],
    elevRange: [2, 8],
    tracks: [
      { name: 'Neon Harbor Street', country: 'Monaco', biome: 'metro', weather: 'night' },
      { name: 'Shibuya Crossing GP', country: 'Japan', biome: 'metro', weather: 'light_rain' },
      { name: 'Marina Bay Twilight', country: 'Singapore', biome: 'metro', weather: 'night' },
      { name: 'Manhattan Midtown Grid', country: 'United States', biome: 'metro', weather: 'sunset' },
      { name: 'Dubai Downtown Ring', country: 'UAE', biome: 'metro', weather: 'night' },
      { name: 'Seoul Han River Loop', country: 'South Korea', biome: 'metro', weather: 'night' },
      { name: 'London Docklands GP', country: 'United Kingdom', biome: 'metro', weather: 'light_rain' },
      { name: 'Baku Boulevard Run', country: 'Azerbaijan', biome: 'metro', weather: 'sunset' },
      { name: 'Mumbai Marine Drive', country: 'India', biome: 'metro', weather: 'storm' },
      { name: 'Miami Biscayne Grid', country: 'United States', biome: 'metro', weather: 'sunset' },
    ],
  },
  highway_racing: {
    idPrefix: 'highway',
    shapeMode: 'highway',
    baseGrip: 1.03,
    widthRange: [16.0, 18.0],
    radiusRange: [350, 460],
    elevRange: [4, 12],
    tracks: [
      { name: 'Wangan Bay Expressway', country: 'Japan', biome: 'metro', weather: 'night' },
      { name: 'Autobahn Endless Loop', country: 'Germany', biome: 'grandprix', weather: 'clear' },
      { name: 'Coastal Skyway Nine', country: 'United States', biome: 'coastal', weather: 'sunset' },
      { name: 'Desert Interstate 95', country: 'UAE', biome: 'desert', weather: 'clear' },
      { name: 'Midnight Overpass Run', country: 'South Korea', biome: 'metro', weather: 'night' },
      { name: 'Pacific Bridge Loop', country: 'United States', biome: 'coastal', weather: 'clear' },
      { name: 'Trans-Alpine Turnpike', country: 'Switzerland', biome: 'alpine', weather: 'overcast' },
      { name: 'Sunbelt Superhighway', country: 'Australia', biome: 'desert', weather: 'sunset' },
      { name: 'Metro Ring Express', country: 'Singapore', biome: 'metro', weather: 'light_rain' },
      { name: 'Emerald Coast Freeway', country: 'Portugal', biome: 'coastal', weather: 'clear' },
    ],
  },
  offroad_rally: {
    idPrefix: 'rally',
    shapeMode: 'rally',
    baseGrip: 0.84,
    widthRange: [10.4, 11.8],
    radiusRange: [230, 315],
    elevRange: [16, 30],
    tracks: [
      { name: 'Finland Gravel Stage', country: 'Finland', biome: 'forest', weather: 'overcast' },
      { name: 'Wales Muddy Ridge', country: 'United Kingdom', biome: 'forest', weather: 'rain' },
      { name: 'Safari Dust Trail', country: 'Kenya', biome: 'desert', weather: 'clear' },
      { name: 'Monte Snow Special', country: 'Monaco', biome: 'alpine', weather: 'snow' },
      { name: 'Acropolis Stone Stage', country: 'Greece', biome: 'desert', weather: 'sunset' },
      { name: 'Sweden Ice Timber', country: 'Sweden', biome: 'alpine', weather: 'snow' },
      { name: 'Corsica Hairpin Dirt', country: 'France', biome: 'forest', weather: 'fog' },
      { name: 'Patagonia Clay Loop', country: 'Argentina', biome: 'desert', weather: 'overcast' },
      { name: 'Oregon Logging Stage', country: 'United States', biome: 'forest', weather: 'light_rain' },
      { name: 'Sardinia Scrub Rally', country: 'Italy', biome: 'desert', weather: 'clear' },
    ],
  },
  extreme_racing: {
    idPrefix: 'extreme',
    shapeMode: 'extreme',
    baseGrip: 0.96,
    widthRange: [11.5, 13.8],
    radiusRange: [260, 360],
    elevRange: [34, 58],
    tracks: [
      { name: 'Skyline Corkscrew Apex', country: 'United States', biome: 'alpine', weather: 'sunset', difficultyHint: 'Master' },
      { name: 'Volcano Caldera Drop', country: 'Iceland', biome: 'alpine', weather: 'fog', difficultyHint: 'Master' },
      { name: 'Red Canyon Cliff Edge', country: 'United States', biome: 'desert', weather: 'clear', difficultyHint: 'Master' },
      { name: 'Dragon Spine Switchback', country: 'China', biome: 'alpine', weather: 'overcast', difficultyHint: 'Master' },
      { name: 'Neon Skybridge Rush', country: 'Japan', biome: 'metro', weather: 'night', difficultyHint: 'Master' },
      { name: 'Glacier Crest Descent', country: 'Switzerland', biome: 'alpine', weather: 'snow', difficultyHint: 'Master' },
      { name: 'Devil Pass Gauntlet', country: 'Romania', biome: 'alpine', weather: 'storm', difficultyHint: 'Master' },
      { name: 'Sirocco Dune Plunge', country: 'Morocco', biome: 'desert', weather: 'sunset', difficultyHint: 'Master' },
      { name: 'Typhoon Harbor Leap', country: 'Hong Kong', biome: 'metro', weather: 'storm', difficultyHint: 'Master' },
      { name: 'Apex Horizon Omega', country: 'Norway', biome: 'alpine', weather: 'clear', difficultyHint: 'Master' },
    ],
  },
};

function generateCategoryCircuit(
  seed: number,
  shapeMode: (typeof CATEGORY_CONFIG)[TrackCategoryId]['shapeMode'],
  widthRange: [number, number],
  radiusRange: [number, number],
  elevRange: [number, number]
): { points: TrackPoint[]; roadWidth: number } {
  const rng = mulberry32(seed);
  const segCount = shapeMode === 'rally' || shapeMode === 'extreme' ? 84 : shapeMode === 'city' ? 76 : 68;
  const baseRadius = radiusRange[0] + rng() * (radiusRange[1] - radiusRange[0]);
  const roadWidth = Number((widthRange[0] + rng() * (widthRange[1] - widthRange[0])).toFixed(1));
  const elevAmp = elevRange[0] + rng() * (elevRange[1] - elevRange[0]);

  const aspectX =
    shapeMode === 'highway'
      ? 1.55 + rng() * 0.45
      : shapeMode === 'coastal'
        ? 1.45 + rng() * 0.4
        : shapeMode === 'city'
          ? 1.08 + rng() * 0.35
          : 1.12 + rng() * 0.52;
  const aspectZ =
    shapeMode === 'highway'
      ? 0.56 + rng() * 0.18
      : shapeMode === 'coastal'
        ? 0.65 + rng() * 0.25
        : 0.72 + rng() * 0.38;

  // Category-specific harmonic signatures so each category drives & reads distinctly
  let h2 = 0.12 + rng() * 0.12;
  let h3 = 0.08 + rng() * 0.1;
  let h4 = 0.04 + rng() * 0.07;
  let h5 = 0.02 + rng() * 0.05;
  let h6 = rng() * 0.03;
  let h7 = 0;
  let superExp = 2; // 2 = smooth ellipse base; >2 = rounded urban rectangle!
  let yHarmonic2 = 0.32;
  let yHarmonic3 = 0.0;

  switch (shapeMode) {
    case 'gp':
      h2 = 0.16 + rng() * 0.14;
      h3 = 0.11 + rng() * 0.09;
      h4 = 0.06 + rng() * 0.06;
      h5 = 0.025 + rng() * 0.025;
      h6 = 0.015;
      break;
    case 'mountain':
      h2 = 0.12 + rng() * 0.1;
      h3 = 0.16 + rng() * 0.09;
      h4 = 0.11 + rng() * 0.07;
      h5 = 0.08 + rng() * 0.05;
      h6 = 0.05 + rng() * 0.035;
      yHarmonic2 = 0.45;
      yHarmonic3 = 0.22;
      break;
    case 'forest':
      h2 = 0.08 + rng() * 0.08;
      h3 = 0.14 + rng() * 0.1;
      h4 = 0.1 + rng() * 0.07;
      h5 = 0.06 + rng() * 0.04;
      h6 = 0.035 + rng() * 0.03;
      yHarmonic2 = 0.38;
      break;
    case 'countryside':
      h2 = 0.18 + rng() * 0.1;
      h3 = 0.1 + rng() * 0.08;
      h4 = 0.04 + rng() * 0.04;
      h5 = 0.02;
      h6 = 0;
      yHarmonic2 = 0.48;
      break;
    case 'coastal':
      h2 = 0.22 + rng() * 0.11;
      h3 = 0.11 + rng() * 0.08;
      h4 = 0.04 + rng() * 0.04;
      h5 = 0.015;
      h6 = 0;
      break;
    case 'desert':
      h2 = 0.2 + rng() * 0.12;
      h3 = 0.09 + rng() * 0.08;
      h4 = 0.05 + rng() * 0.05;
      h5 = 0.015;
      h6 = 0;
      break;
    case 'city':
      superExp = 5.2 + rng() * 2.2; // crisp rounded 90-degree city blocks
      h2 = 0.06 + rng() * 0.08;
      h3 = 0.05 + rng() * 0.06;
      h4 = 0.13 + rng() * 0.07;
      h5 = 0.04 + rng() * 0.03;
      h6 = 0.05 + rng() * 0.03;
      yHarmonic2 = 0.15;
      break;
    case 'highway':
      superExp = 3.2 + rng() * 1.1; // long blazing straights + wide sweeping arcs
      h2 = 0.24 + rng() * 0.08;
      h3 = 0.03 + rng() * 0.03;
      h4 = 0.05 + rng() * 0.03;
      h5 = 0;
      h6 = 0;
      break;
    case 'rally':
      h2 = 0.07 + rng() * 0.09;
      h3 = 0.15 + rng() * 0.1;
      h4 = 0.12 + rng() * 0.07;
      h5 = 0.09 + rng() * 0.05;
      h6 = 0.06 + rng() * 0.04;
      h7 = 0.04 + rng() * 0.03;
      yHarmonic2 = 0.5;
      yHarmonic3 = 0.28;
      break;
    case 'extreme':
      h2 = 0.14 + rng() * 0.11;
      h3 = 0.18 + rng() * 0.09;
      h4 = 0.13 + rng() * 0.07;
      h5 = 0.09 + rng() * 0.06;
      h6 = 0.06 + rng() * 0.04;
      h7 = 0.045;
      yHarmonic2 = 0.55;
      yHarmonic3 = 0.34;
      break;
  }

  // Strictly bound radial modulation so the closed curve never self-intersects
  const maxSum = h2 + h3 + h4 + h5 + h6 + h7;
  const maxAllowed = shapeMode === 'rally' || shapeMode === 'extreme' ? 0.52 : 0.48;
  const norm = maxSum > maxAllowed ? maxAllowed / maxSum : 1;
  h2 *= norm;
  h3 *= norm;
  h4 *= norm;
  h5 *= norm;
  h6 *= norm;
  h7 *= norm;

  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const p5 = rng() * Math.PI * 2;
  const p6 = rng() * Math.PI * 2;
  const p7 = rng() * Math.PI * 2;
  const rot = rng() * Math.PI * 2;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const ep1 = rng() * Math.PI * 2;
  const ep2 = rng() * Math.PI * 2;
  const ep3 = rng() * Math.PI * 2;
  const points: TrackPoint[] = [];

  for (let i = 0; i < segCount; i++) {
    const t = (i / segCount) * Math.PI * 2;
    const mod =
      1 +
      h2 * Math.cos(2 * t + p2) +
      h3 * Math.cos(3 * t + p3) +
      h4 * Math.cos(4 * t + p4) +
      h5 * Math.cos(5 * t + p5) +
      h6 * Math.cos(6 * t + p6) +
      h7 * Math.cos(7 * t + p7);

    const r = baseRadius * Math.max(0.42, mod);
    const ct = Math.cos(t);
    const st = Math.sin(t);

    // Superellipse projection creates authentic rounded 90-degree city blocks & long highways
    const ux =
      superExp === 2
        ? ct
        : Math.sign(ct) * Math.pow(Math.abs(ct), 2 / superExp);
    const uz =
      superExp === 2
        ? st
        : Math.sign(st) * Math.pow(Math.abs(st), 2 / superExp);

    const lx = ux * r * aspectX;
    const lz = uz * r * aspectZ;

    // Smooth flat start/finish grid around t = 0
    const startFlatten = Math.min(1, Math.pow(Math.sin(t * 0.5), 2) * 3.4);
    const rawY =
      0.56 * Math.sin(t + ep1) +
      yHarmonic2 * Math.sin(2 * t + ep2) +
      yHarmonic3 * Math.sin(3 * t + ep3);
    const y = Math.max(0, startFlatten * elevAmp * (rawY + 0.55));

    points.push({
      x: Number((lx * cosR - lz * sinR).toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number((lx * sinR + lz * cosR).toFixed(2)),
    });
  }

  // Uniform arc-length resampling keeps city/highway straightaways & corners evenly spaced
  const cumLen: number[] = [0];
  for (let i = 1; i <= points.length; i++) {
    const a = points[i - 1];
    const b = points[i % points.length];
    cumLen.push(cumLen[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  const totalLen = cumLen[cumLen.length - 1];
  const targetCount = Math.max(segCount, Math.min(120, Math.round(totalLen / 34)));
  const resampled: TrackPoint[] = [];
  let segIdx = 0;

  for (let i = 0; i < targetCount; i++) {
    const targetDist = (i / targetCount) * totalLen;
    while (segIdx < points.length - 1 && cumLen[segIdx + 1] < targetDist) {
      segIdx++;
    }
    const d0 = cumLen[segIdx];
    const d1 = cumLen[segIdx + 1];
    const frac = d1 > d0 ? (targetDist - d0) / (d1 - d0) : 0;
    const a = points[segIdx];
    const b = points[(segIdx + 1) % points.length];
    resampled.push({
      x: Number((a.x + (b.x - a.x) * frac).toFixed(2)),
      y: Number((a.y + (b.y - a.y) * frac).toFixed(2)),
      z: Number((a.z + (b.z - a.z) * frac).toFixed(2)),
    });
  }

  return { points: resampled, roadWidth };
}

function buildAllBuiltinTracks(): TrackDefinition[] {
  const result: TrackDefinition[] = [];
  const categories = Object.keys(CATEGORY_CONFIG) as TrackCategoryId[];

  let globalIndex = 1;
  for (const category of categories) {
    const cfg = CATEGORY_CONFIG[category];
    for (let i = 0; i < cfg.tracks.length; i++) {
      const bp = cfg.tracks[i];
      const seed = globalIndex * 104729 + i * 3571 + category.length * 9187 + 1337;
      const { points, roadWidth } = generateCategoryCircuit(
        seed,
        cfg.shapeMode,
        cfg.widthRange,
        cfg.radiusRange,
        cfg.elevRange
      );
      const stats = computeTrackStats(points, true);
      const diff: Difficulty =
        bp.difficultyHint ||
        (stats.turns >= 14 || category === 'mountain_roads' || category === 'extreme_racing'
          ? 'Master'
          : stats.turns >= 9 || stats.elevationDelta > 16 || category === 'offroad_rally'
            ? 'Pro'
            : 'Club');
      const id = `${cfg.idPrefix}-${String(i + 1).padStart(2, '0')}`;

      result.push({
        id,
        name: bp.name,
        country: bp.country,
        biome: bp.biome,
        category,
        difficulty: diff,
        lengthKm: stats.lengthKm,
        turns: stats.turns,
        elevationDelta: stats.elevationDelta,
        roadWidth,
        defaultLaps: stats.lengthKm > 2.9 ? 2 : 3,
        baseGrip: cfg.baseGrip,
        recommendedWeather: bp.weather,
        source: 'builtin',
        closed: true,
        points,
        svgPath: buildSvgPath(points, true),
      });
      globalIndex++;
    }
  }

  return result;
}

export const BUILTIN_TRACKS: TrackDefinition[] = buildAllBuiltinTracks();

function buildCareerTracks100(): TrackDefinition[] {
  const worldShapeModes: Array<(typeof CATEGORY_CONFIG)[TrackCategoryId]['shapeMode']> = [
    'countryside',
    'forest',
    'mountain',
    'coastal',
    'desert',
    'city',
    'gp',
    'extreme',
    'highway',
    'extreme',
  ];
  return CAREER_TRACK_NAMES_100.map((name, idx) => {
    const level = idx + 1;
    const worldIdx = Math.min(9, Math.floor(idx / 10));
    const world = CAREER_WORLDS[worldIdx];
    const biome = getCareerBiomeForLevel(level);
    const weatherSpec = CAREER_WEATHER_100[idx];
    const shapeMode =
      idx === 0
        ? 'gp'
        : biome === 'forest'
          ? 'forest'
          : biome === 'alpine'
            ? level > 70
              ? 'extreme'
              : 'mountain'
            : biome === 'coastal'
              ? 'coastal'
              : biome === 'desert'
                ? 'desert'
                : biome === 'metro'
                  ? 'city'
                  : worldShapeModes[worldIdx];
    const seed = 700001 + level * 15485863 + worldIdx * 31337 + name.length * 997;
    const widthRange: [number, number] =
      level <= 10 ? [13.5, 16.0] : level <= 30 ? [11.5, 13.8] : level <= 70 ? [12.5, 15.5] : [11.8, 14.5];
    const radiusRange: [number, number] =
      level === 1 ? [210, 225] : [235 + worldIdx * 8, 325 + worldIdx * 11];
    const elevRange: [number, number] =
      biome === 'alpine'
        ? [26, 52]
        : biome === 'metro'
          ? [2, 10]
          : biome === 'coastal'
            ? [10, 24]
            : biome === 'forest'
              ? [12, 26]
              : [6, 18];
    const baseGrip =
      biome === 'desert' ? 0.92 : biome === 'forest' ? 0.93 : biome === 'alpine' ? 0.94 : 1.04;

    const { points, roadWidth } = generateCategoryCircuit(
      seed,
      shapeMode,
      widthRange,
      radiusRange,
      elevRange
    );
    const stats = computeTrackStats(points, true);
    const diff: Difficulty = level <= 25 ? 'Club' : level <= 65 ? 'Pro' : 'Master';
    const id = `career-track-${String(level).padStart(3, '0')}`;

    return {
      id,
      name,
      country: world.name,
      biome,
      category: world.category,
      difficulty: diff,
      lengthKm: stats.lengthKm,
      turns: stats.turns,
      elevationDelta: stats.elevationDelta,
      roadWidth,
      defaultLaps: level <= 20 ? 2 : level <= 70 ? 3 : 4,
      baseGrip,
      recommendedWeather: weatherSpec.preset,
      source: 'builtin',
      closed: true,
      points,
      svgPath: buildSvgPath(points, true),
    };
  });
}

export const CAREER_TRACKS_100: TrackDefinition[] = buildCareerTracks100();

export function getTrackById(
  id: string,
  importedTracks: TrackDefinition[]
): TrackDefinition {
  return (
    importedTracks.find((t) => t.id === id) ||
    CAREER_TRACKS_100.find((t) => t.id === id) ||
    BUILTIN_TRACKS.find((t) => t.id === id) ||
    BUILTIN_TRACKS[0]
  );
}

export function buildCareerChampionship100(): CareerEvent[] {
  return CAREER_TRACKS_100.map((track, idx) => {
    const level = idx + 1;
    const worldIndex = Math.min(9, Math.floor(idx / 10));
    const world = CAREER_WORLDS[worldIndex];
    const weatherSpec = CAREER_WEATHER_100[idx];
    const isChampionship = level % 10 === 0;
    const isSpecial = level % 5 === 0 && !isChampionship;
    const aiCount = Math.min(12, 3 + Math.floor((level - 1) / 10));
    const laps = level <= 20 ? 2 : level <= 70 ? 3 : 4;
    const baseCoins = getCareerBaseCoins(level);
    const mode = getCareerModeForLevel(level);
    const rewardDiamonds = isChampionship ? 25 + Math.floor(level / 10) * 5 : isSpecial ? 10 : 0;
    const driftTarget = 2400 + level * 55;

    return {
      id: `career-lv-${String(level).padStart(3, '0')}`,
      level,
      worldIndex,
      worldName: world.name,
      title: `LV ${level} · ${track.name}`,
      trackName: track.name,
      biome: track.biome,
      weatherLabel: weatherSpec.label,
      weatherSettings: { ...weatherSpec.settings },
      dynamicWeather: weatherSpec.dynamic,
      isChampionship,
      isSpecial,
      mode,
      trackId: track.id,
      description: isChampionship
        ? `${world.name} Championship Final — Defeat ${aiCount} rivals in ${weatherSpec.label}.`
        : mode === 'drift_challenge'
          ? `${world.name} Drift Challenge — Score ${driftTarget.toLocaleString()} pts in ${weatherSpec.label}.`
          : mode === 'time_trial'
            ? `${world.name} Time Trial — Set a clean flying lap in ${weatherSpec.label}.`
            : `${world.name} — Race ${laps} laps vs ${aiCount} AI in ${weatherSpec.label}.`,
      rewardCredits: baseCoins,
      rewardDiamonds,
      targetText:
        mode === 'drift_challenge'
          ? `${driftTarget.toLocaleString()} drift pts`
          : mode === 'time_trial'
            ? '1 Clean Lap'
            : `${laps} Laps · ${aiCount} AI`,
      targetValue: mode === 'drift_challenge' ? driftTarget : mode === 'time_trial' ? 1 : laps,
      laps: mode === 'time_trial' ? 1 : laps,
      aiCount: mode === 'street_racing' ? aiCount : 0,
    };
  });
}

export const CAREER_CHAMPIONSHIP_100 = buildCareerChampionship100();

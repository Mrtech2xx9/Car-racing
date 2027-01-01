import { buildSvgPath, computeTrackStats } from './tracks';
import { BiomeId, TrackCategoryId, TrackDefinition, TrackPoint } from './types';

const STORAGE_KEY = 'apex_circuit_imported_tracks_v1';

export interface SampleImportPreset {
  id: string;
  name: string;
  sourceLabel: string;
  format: 'geojson' | 'gpx';
  biome: BiomeId;
  payload: string;
}

export const SAMPLE_IMPORT_PRESETS: SampleImportPreset[] = [
  {
    id: 'sample-monaco-gp',
    name: 'Harbor Street Circuit (GeoJSON)',
    sourceLabel: 'GeoJSON GPS Sample',
    format: 'geojson',
    biome: 'coastal',
    payload: JSON.stringify(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Harbor Street Circuit' },
            geometry: {
              type: 'LineString',
              coordinates: [
                [7.4205, 43.7347, 1],
                [7.4216, 43.7358, 3],
                [7.4228, 43.7366, 9],
                [7.4242, 43.7376, 22],
                [7.4258, 43.7385, 34],
                [7.4274, 43.7393, 39],
                [7.4288, 43.7398, 28],
                [7.4301, 43.7401, 14],
                [7.4306, 43.7392, 6],
                [7.4292, 43.7385, 3],
                [7.4272, 43.7377, 2],
                [7.4258, 43.7368, 2],
                [7.4248, 43.7356, 2],
                [7.4235, 43.7344, 1],
                [7.4221, 43.7336, 1],
                [7.4209, 43.7338, 1],
                [7.4205, 43.7347, 1],
              ],
            },
          },
        ],
      },
      null,
      2
    ),
  },
  {
    id: 'sample-touge-gpx',
    name: 'Mountain Touge Loop (GPX)',
    sourceLabel: 'GPX Elevation Track',
    format: 'gpx',
    biome: 'alpine',
    payload: `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ApexRoute">
  <trk>
    <name>Mountain Touge Loop</name>
    <trkseg>
      <trkpt lat="35.2200" lon="139.0400"><ele>620</ele></trkpt>
      <trkpt lat="35.2215" lon="139.0418"><ele>634</ele></trkpt>
      <trkpt lat="35.2229" lon="139.0439"><ele>648</ele></trkpt>
      <trkpt lat="35.2244" lon="139.0452"><ele>656</ele></trkpt>
      <trkpt lat="35.2259" lon="139.0446"><ele>662</ele></trkpt>
      <trkpt lat="35.2264" lon="139.0424"><ele>658</ele></trkpt>
      <trkpt lat="35.2256" lon="139.0401"><ele>644</ele></trkpt>
      <trkpt lat="35.2241" lon="139.0384"><ele>636</ele></trkpt>
      <trkpt lat="35.2224" lon="139.0376"><ele>628</ele></trkpt>
      <trkpt lat="35.2208" lon="139.0385"><ele>622</ele></trkpt>
      <trkpt lat="35.2200" lon="139.0400"><ele>620</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`,
  },
  {
    id: 'sample-svg-gp',
    name: 'Classic Figure Loop (SVG)',
    sourceLabel: 'SVG Vector Path',
    format: 'geojson',
    biome: 'grandprix',
    payload: `<svg viewBox="0 0 800 500" xmlns="http://www.w3.org/2000/svg">
  <title>Classic Vector GP</title>
  <path d="M 180 370 L 420 370 L 580 340 L 660 250 L 620 140 L 490 110 L 380 170 L 290 120 L 160 150 L 110 260 Z" />
</svg>`,
  },
];

function isLatLonRange(raw: [number, number, number?][]): boolean {
  if (raw.length < 2) return false;
  let maxAbsA = 0;
  let maxAbsB = 0;
  for (const p of raw) {
    maxAbsA = Math.max(maxAbsA, Math.abs(p[0]));
    maxAbsB = Math.max(maxAbsB, Math.abs(p[1]));
  }
  const hasSmallSpan =
    Math.max(...raw.map((p) => p[0])) - Math.min(...raw.map((p) => p[0])) < 5 &&
    Math.max(...raw.map((p) => p[1])) - Math.min(...raw.map((p) => p[1])) < 5;
  return maxAbsA <= 180 && maxAbsB <= 180 && hasSmallSpan && (maxAbsA > 1 || maxAbsB > 1);
}

function projectToLocalMeters(
  raw: [number, number, number?][],
  assumeGeoLatLon: boolean
): TrackPoint[] {
  if (raw.length < 3) {
    throw new Error('Track needs at least 3 valid coordinate points.');
  }

  let pts: TrackPoint[];

  if (assumeGeoLatLon) {
    // raw = [lon, lat, ele?]
    const refLon = raw.reduce((s, p) => s + p[0], 0) / raw.length;
    const refLat = raw.reduce((s, p) => s + p[1], 0) / raw.length;
    const metersPerLat = 111320;
    const metersPerLon = 111320 * Math.cos((refLat * Math.PI) / 180);
    const minEle = Math.min(...raw.map((p) => p[2] ?? 0));

    pts = raw.map((p) => ({
      x: (p[0] - refLon) * metersPerLon,
      y: Math.max(0, ((p[2] ?? minEle) - minEle) * 0.85),
      z: -(p[1] - refLat) * metersPerLat,
    }));
  } else {
    const cx = raw.reduce((s, p) => s + p[0], 0) / raw.length;
    const cz = raw.reduce((s, p) => s + p[1], 0) / raw.length;
    const minY = Math.min(...raw.map((p) => p[2] ?? 0));
    pts = raw.map((p) => ({
      x: p[0] - cx,
      y: Math.max(0, (p[2] ?? minY) - minY),
      z: p[1] - cz,
    }));
  }

  // Auto-scale imported road so lap perimeter fits comfortably in 1.4km - 3.6km range
  let rawSpan = 0;
  for (const p of pts) {
    rawSpan = Math.max(rawSpan, Math.abs(p.x), Math.abs(p.z));
  }
  const targetRadius = Math.min(460, Math.max(210, rawSpan));
  const scaleFactor =
    rawSpan < 160 || rawSpan > 1200 ? targetRadius / Math.max(1, rawSpan) : 1;

  pts = pts.map((p) => ({
    x: p.x * scaleFactor,
    y: Math.min(42, p.y * (scaleFactor > 1 ? Math.min(scaleFactor, 2) : Math.max(scaleFactor, 0.3))),
    z: p.z * scaleFactor,
  }));

  // Deduplicate very close consecutive points
  const cleaned: TrackPoint[] = [];
  for (const p of pts) {
    if (cleaned.length === 0) {
      cleaned.push(p);
      continue;
    }
    const prev = cleaned[cleaned.length - 1];
    if (Math.hypot(p.x - prev.x, p.z - prev.z) > 3.5) {
      cleaned.push(p);
    }
  }

  // Drop closing duplicate if identical to first point (spline handles closed loop)
  if (cleaned.length > 3) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < 8) {
      cleaned.pop();
    }
  }

  if (cleaned.length < 3) {
    throw new Error('Not enough distinct points after simplifying road geometry.');
  }

  // Cap extreme point counts for smooth real-time geometry
  if (cleaned.length > 140) {
    const step = cleaned.length / 120;
    const sampled: TrackPoint[] = [];
    for (let i = 0; i < 120; i++) {
      sampled.push(cleaned[Math.floor(i * step)]);
    }
    return sampled;
  }

  return cleaned;
}

function parseSvgPath(d: string): [number, number, number?][] {
  const tokens = d.match(/[a-df-zA-DF-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
  if (!tokens) return [];
  const pts: [number, number, number?][] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const num = () => Number(tokens[i++]);

  while (i < tokens.length) {
    if (/^[a-df-zA-DF-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    switch (cmd) {
      case 'M':
        cx = num();
        cy = num();
        sx = cx;
        sy = cy;
        pts.push([cx, cy]);
        cmd = 'L';
        break;
      case 'm':
        cx += num();
        cy += num();
        sx = cx;
        sy = cy;
        pts.push([cx, cy]);
        cmd = 'l';
        break;
      case 'L':
        cx = num();
        cy = num();
        pts.push([cx, cy]);
        break;
      case 'l':
        cx += num();
        cy += num();
        pts.push([cx, cy]);
        break;
      case 'H':
        cx = num();
        pts.push([cx, cy]);
        break;
      case 'h':
        cx += num();
        pts.push([cx, cy]);
        break;
      case 'V':
        cy = num();
        pts.push([cx, cy]);
        break;
      case 'v':
        cy += num();
        pts.push([cx, cy]);
        break;
      case 'C': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const x3 = num();
        const y3 = num();
        for (let s = 1; s <= 4; s++) {
          const t = s / 4;
          const mt = 1 - t;
          const px =
            mt * mt * mt * cx +
            3 * mt * mt * t * x1 +
            3 * mt * t * t * x2 +
            t * t * t * x3;
          const py =
            mt * mt * mt * cy +
            3 * mt * mt * t * y1 +
            3 * mt * t * t * y2 +
            t * t * t * y3;
          pts.push([px, py]);
        }
        cx = x3;
        cy = y3;
        break;
      }
      case 'Q': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        for (let s = 1; s <= 4; s++) {
          const t = s / 4;
          const mt = 1 - t;
          pts.push([
            mt * mt * cx + 2 * mt * t * x1 + t * t * x2,
            mt * mt * cy + 2 * mt * t * y1 + t * t * y2,
          ]);
        }
        cx = x2;
        cy = y2;
        break;
      }
      case 'Z':
      case 'z':
        cx = sx;
        cy = sy;
        break;
      default:
        i++;
        break;
    }
  }
  return pts;
}

export function parseExternalTrackData(
  rawText: string,
  options: {
    name?: string;
    biome?: BiomeId;
    sourceLabel?: string;
    roadWidth?: number;
  } = {}
): TrackDefinition {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Input is empty. Provide GeoJSON, GPX, KML, SVG, or JSON coordinates.');
  }

  let coords: [number, number, number?][] = [];
  let detectedName = options.name?.trim() || '';
  let forceGeo = false;

  // 1) Try JSON / GeoJSON / Overpass format
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const extractFromGeom = (geom: Record<string, unknown> | null | undefined) => {
      if (!geom) return;
      const type = geom.type;
      const c = geom.coordinates as unknown;
      if (type === 'LineString' && Array.isArray(c)) {
        coords = c.map((p) => [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)]);
      } else if (type === 'MultiLineString' && Array.isArray(c) && Array.isArray(c[0])) {
        const longest = (c as number[][][]).reduce((a, b) => (b.length > a.length ? b : a));
        coords = longest.map((p) => [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)]);
      } else if (type === 'Polygon' && Array.isArray(c) && Array.isArray(c[0])) {
        coords = (c[0] as number[][]).map((p) => [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)]);
      } else if (type === 'MultiPolygon' && Array.isArray(c) && Array.isArray(c[0]) && Array.isArray(c[0][0])) {
        coords = (c[0][0] as number[][]).map((p) => [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)]);
      }
    };

    if (Array.isArray(parsed)) {
      coords = parsed
        .map((item): [number, number, number?] | null => {
          if (Array.isArray(item) && item.length >= 2) {
            return [Number(item[0]), Number(item[1]), Number(item[2] ?? 0)];
          }
          if (item && typeof item === 'object') {
            if ('lon' in item && 'lat' in item) {
              forceGeo = true;
              return [Number(item.lon), Number(item.lat), Number(item.ele ?? item.y ?? 0)];
            }
            if ('lng' in item && 'lat' in item) {
              forceGeo = true;
              return [Number(item.lng), Number(item.lat), Number(item.ele ?? item.y ?? 0)];
            }
            if ('x' in item && ('z' in item || 'y' in item)) {
              const hasZ = 'z' in item;
              return [
                Number(item.x),
                Number(hasZ ? item.z : item.y),
                Number(hasZ ? item.y ?? 0 : 0),
              ];
            }
          }
          return null;
        })
        .filter((v): v is [number, number, number?] => v !== null && v.every((n) => Number.isFinite(n)));
    } else if (parsed && typeof parsed === 'object') {
      if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
        const feat = parsed.features.find(
          (f: Record<string, unknown>) =>
            f?.geometry &&
            ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(
              String((f.geometry as Record<string, unknown>).type)
            )
        );
        if (feat) {
          extractFromGeom(feat.geometry);
          if (!detectedName && feat.properties?.name) detectedName = String(feat.properties.name);
        }
      } else if (parsed.type === 'Feature') {
        extractFromGeom(parsed.geometry);
        if (!detectedName && parsed.properties?.name) detectedName = String(parsed.properties.name);
      } else if (parsed.type === 'LineString' || parsed.type === 'Polygon' || parsed.type === 'MultiLineString') {
        extractFromGeom(parsed);
      } else if (Array.isArray(parsed.elements)) {
        // Overpass API OSM JSON
        const nodes = new Map<number, [number, number]>();
        for (const el of parsed.elements) {
          if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
            nodes.set(el.id, [el.lon, el.lat]);
          }
        }
        const way = parsed.elements.find(
          (el: Record<string, unknown>) =>
            el.type === 'way' && (Array.isArray(el.geometry) || Array.isArray(el.nodes))
        );
        if (way) {
          forceGeo = true;
          if (!detectedName && way.tags?.name) detectedName = String(way.tags.name);
          if (Array.isArray(way.geometry)) {
            coords = way.geometry.map((g: { lon: number; lat: number }) => [g.lon, g.lat, 0]);
          } else if (Array.isArray(way.nodes)) {
            coords = way.nodes
              .map((nid: number) => nodes.get(nid))
              .filter(Boolean)
              .map((c: [number, number]) => [c[0], c[1], 0]);
          }
        }
      } else if (Array.isArray(parsed.points)) {
        return parseExternalTrackData(JSON.stringify(parsed.points), {
          ...options,
          name: detectedName || (typeof parsed.name === 'string' ? parsed.name : undefined),
        });
      }
    }
  } else if (trimmed.includes('<trkpt') || trimmed.includes('<rtept') || trimmed.includes('<gpx')) {
    // 2) GPX XML
    forceGeo = true;
    const nameMatch = trimmed.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    if (!detectedName && nameMatch) detectedName = nameMatch[1].trim().slice(0, 48);
    const ptRegex = /<(?:trkpt|rtept)\s+[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)(?:<\/(?:trkpt|rtept)>|\/?>)/gi;
    const ptRegexRev = /<(?:trkpt|rtept)\s+[^>]*lon=["']([^"']+)["'][^>]*lat=["']([^"']+)["'][^>]*>([\s\S]*?)(?:<\/(?:trkpt|rtept)>|\/?>)/gi;
    let m: RegExpExecArray | null;
    while ((m = ptRegex.exec(trimmed)) !== null) {
      const eleM = m[3]?.match(/<ele>([^<]+)<\/ele>/i);
      coords.push([Number(m[2]), Number(m[1]), eleM ? Number(eleM[1]) : 0]);
    }
    if (coords.length < 3) {
      while ((m = ptRegexRev.exec(trimmed)) !== null) {
        const eleM = m[3]?.match(/<ele>([^<]+)<\/ele>/i);
        coords.push([Number(m[1]), Number(m[2]), eleM ? Number(eleM[1]) : 0]);
      }
    }
    // Self-closing fallback
    if (coords.length < 3) {
      const selfRegex = /<(?:trkpt|rtept)[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*\/>/gi;
      while ((m = selfRegex.exec(trimmed)) !== null) {
        coords.push([Number(m[2]), Number(m[1]), 0]);
      }
    }
  } else if (trimmed.includes('<coordinates') || trimmed.includes('<kml')) {
    // 3) KML XML
    forceGeo = true;
    const nameMatch = trimmed.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    if (!detectedName && nameMatch) detectedName = nameMatch[1].trim().slice(0, 48);
    const blockMatch = trimmed.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i);
    if (blockMatch) {
      const tuples = blockMatch[1].trim().split(/\s+/);
      for (const tup of tuples) {
        const parts = tup.split(',').map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          coords.push([parts[0], parts[1], Number.isFinite(parts[2]) ? parts[2] : 0]);
        }
      }
    }
  } else if (trimmed.includes('<path') || /^[Mm]\s*[-\d]/.test(trimmed)) {
    // 4) SVG path
    const titleMatch = trimmed.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!detectedName && titleMatch) detectedName = titleMatch[1].trim().slice(0, 48);
    const dMatch = trimmed.match(/\sd=["']([^"']+)["']/i);
    const pathData = dMatch ? dMatch[1] : trimmed;
    coords = parseSvgPath(pathData);
  }

  coords = coords.filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
  if (coords.length < 3) {
    throw new Error(
      'Could not extract at least 3 road coordinates. Supported formats: GeoJSON, GPX, KML, SVG, JSON, or Overpass OSM JSON.'
    );
  }

  const treatAsGeo = forceGeo || isLatLonRange(coords);
  const points = projectToLocalMeters(coords, treatAsGeo);
  const stats = computeTrackStats(points, true);
  const finalName = detectedName || `Imported Road ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  const biome: BiomeId = options.biome || 'grandprix';

  return {
    id: `imported-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: finalName,
    country: options.sourceLabel || 'External Import',
    biome,
    difficulty: stats.turns >= 14 ? 'Master' : stats.turns >= 8 ? 'Pro' : 'Club',
    lengthKm: stats.lengthKm,
    turns: stats.turns,
    elevationDelta: stats.elevationDelta,
    roadWidth: options.roadWidth || 13.5,
    defaultLaps: stats.lengthKm > 2.8 ? 2 : 3,
    baseGrip: 1.02,
    recommendedWeather: 'clear',
    source: 'imported',
    sourceLabel: options.sourceLabel || 'Imported',
    closed: true,
    points,
    svgPath: buildSvgPath(points, true),
  };
}

export function createModelTrackDefinition(params: {
  name: string;
  modelUrl: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  biome: BiomeId;
  scale?: number;
  sourceLabel?: string;
}): TrackDefinition {
  // Reference drive loop for radar minimap & free-drive reset ring
  const pts: TrackPoint[] = [];
  const r = 180;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r });
  }
  return {
    id: `model3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim() || 'Imported 3D Track Model',
    country: params.sourceLabel || `3D ${params.format.toUpperCase()} Model`,
    biome: params.biome,
    difficulty: 'Pro',
    lengthKm: 1.5,
    turns: 8,
    elevationDelta: 12,
    roadWidth: 28,
    defaultLaps: 3,
    baseGrip: 1.02,
    recommendedWeather: 'clear',
    source: 'imported',
    sourceLabel: params.sourceLabel || `3D ${params.format.toUpperCase()}`,
    modelUrl: params.modelUrl,
    modelFormat: params.format,
    modelScale: params.scale ?? 1,
    closed: true,
    points: pts,
    svgPath: buildSvgPath(pts, true),
  };
}

export async function importRealWorldGpLibrary(): Promise<{
  source: string;
  tracks: TrackDefinition[];
}> {
  const resp = await fetch('/api/external-library');
  const json = await resp.json();
  if (!resp.ok || !Array.isArray(json?.features)) {
    throw new Error(json?.error || 'Could not load external racing circuit library.');
  }

  const tracks: TrackDefinition[] = [];
  const biomes: BiomeId[] = ['grandprix', 'coastal', 'metro', 'alpine', 'desert', 'forest'];

  for (let i = 0; i < json.features.length; i++) {
    const feat = json.features[i] as {
      properties?: { id?: string; Name?: string; name?: string; Location?: string };
      geometry?: { type?: string; coordinates?: unknown };
    };
    const rawName = feat.properties?.Name || feat.properties?.name || `External Circuit ${i + 1}`;
    const location = feat.properties?.Location || 'World Circuit';
    const extId = String(feat.properties?.id || `ext-${i}`);
    try {
      const t = parseExternalTrackData(JSON.stringify(feat), {
        name: rawName,
        biome: biomes[i % biomes.length],
        sourceLabel: `${location} · GitHub GeoJSON`,
        roadWidth: 14.5,
      });
      tracks.push({
        ...t,
        id: `ext-gp-${extId.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${i}`,
        externalId: extId,
        country: location,
      });
    } catch {
      // Skip any malformed geometry feature cleanly
    }
  }

  if (tracks.length === 0) {
    throw new Error('No playable tracks could be parsed from the external repository.');
  }

  return {
    source: String(json.source || 'External Web Repository'),
    tracks,
  };
}

export function loadImportedTracks(): TrackDefinition[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t: TrackDefinition) => !t?.modelUrl || !String(t.modelUrl).startsWith('blob:')
    );
  } catch {
    return [];
  }
}

export function saveImportedTracks(tracks: TrackDefinition[]): void {
  try {
    const persistable = tracks
      .filter((t) => !t.modelUrl || !t.modelUrl.startsWith('blob:'))
      .slice(0, 120);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Storage quota fallback — silently ignore
  }
}

export type DetectedTrackFormat =
  | 'geojson'
  | 'gpx'
  | 'kml'
  | 'svg'
  | 'osm_json'
  | 'json_points'
  | 'json_unknown'
  | 'unknown';

export interface FormatDetectionResult {
  format: DetectedTrackFormat;
  label: string;
  validJson: boolean;
  error?: string;
}

export function detectTrackFormat(rawText: string): FormatDetectionResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { format: 'unknown', label: 'Empty input', validJson: false, error: 'Paste or upload a track file.' };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return { format: 'json_points', label: 'JSON Point Array', validJson: true };
      }
      if (parsed && typeof parsed === 'object') {
        if (
          parsed.type === 'FeatureCollection' ||
          parsed.type === 'Feature' ||
          parsed.type === 'LineString' ||
          parsed.type === 'MultiLineString' ||
          parsed.type === 'Polygon'
        ) {
          return { format: 'geojson', label: 'GeoJSON Track', validJson: true };
        }
        if (Array.isArray(parsed.elements)) {
          return { format: 'osm_json', label: 'Overpass OSM JSON', validJson: true };
        }
        if (Array.isArray(parsed.points)) {
          return { format: 'json_points', label: 'JSON Points Object', validJson: true };
        }
        return { format: 'json_unknown', label: 'Custom / Apex Drawn JSON (Needs Mapping)', validJson: true };
      }
    } catch (err) {
      return {
        format: 'unknown',
        label: 'Malformed JSON',
        validJson: false,
        error: err instanceof Error ? `Invalid JSON syntax: ${err.message}` : 'Invalid JSON syntax.',
      };
    }
  }

  if (trimmed.includes('<trkpt') || trimmed.includes('<rtept') || trimmed.includes('<gpx')) {
    return { format: 'gpx', label: 'GPX GPS Track', validJson: false };
  }
  if (trimmed.includes('<coordinates') || trimmed.includes('<kml')) {
    return { format: 'kml', label: 'KML Map Path', validJson: false };
  }
  if (trimmed.includes('<path') || /^[Mm]\s*[-\d]/.test(trimmed)) {
    return { format: 'svg', label: 'SVG Vector Path', validJson: false };
  }

  return {
    format: 'unknown',
    label: 'Unrecognized Format',
    validJson: false,
    error: 'Supported formats: JSON, GeoJSON, GPX, KML, SVG, or Overpass OSM JSON.',
  };
}

export interface JsonCandidateArray {
  path: string;
  count: number;
  kind: 'objects' | 'tuples';
  keys: string[];
  sample: string;
}

function getByPath(root: unknown, path: string): unknown {
  if (path === '$') return root;
  const parts = path.replace(/^\$\.?/, '').split('.').filter(Boolean);
  let cur: unknown = root;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function inspectUnknownJsonTrack(rawText: string): {
  topLevelKeys: string[];
  suggestedName?: string;
  candidates: JsonCandidateArray[];
  error?: string;
} {
  try {
    const root = JSON.parse(rawText);
    const candidates: JsonCandidateArray[] = [];
    let suggestedName: string | undefined;

    if (root && typeof root === 'object' && !Array.isArray(root)) {
      const obj = root as Record<string, unknown>;
      for (const nk of ['name', 'title', 'trackName', 'circuit', 'label']) {
        if (typeof obj[nk] === 'string' && String(obj[nk]).trim()) {
          suggestedName = String(obj[nk]).trim().slice(0, 48);
          break;
        }
      }
    }

    const visit = (node: unknown, path: string, depth: number) => {
      if (depth > 5 || candidates.length >= 16) return;
      if (Array.isArray(node)) {
        if (node.length >= 3) {
          const first = node[0];
          if (Array.isArray(first) && first.length >= 2 && typeof first[0] === 'number' && typeof first[1] === 'number') {
            candidates.push({
              path,
              count: node.length,
              kind: 'tuples',
              keys: first.length >= 3 ? ['[0]', '[1]', '[2]'] : ['[0]', '[1]'],
              sample: JSON.stringify(first).slice(0, 90),
            });
          } else if (first && typeof first === 'object' && !Array.isArray(first)) {
            const keys = Object.keys(first as Record<string, unknown>).filter((k) => {
              const v = (first as Record<string, unknown>)[k];
              return typeof v === 'number' || (typeof v === 'string' && Number.isFinite(Number(v)));
            });
            if (keys.length >= 2) {
              candidates.push({
                path,
                count: node.length,
                kind: 'objects',
                keys,
                sample: JSON.stringify(first).slice(0, 120),
              });
            }
          }
        }
        return;
      }
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          visit(v, path === '$' ? k : `${path}.${k}`, depth + 1);
        }
      }
    };

    visit(root, '$', 0);

    return {
      topLevelKeys: root && typeof root === 'object' && !Array.isArray(root) ? Object.keys(root) : [],
      suggestedName,
      candidates,
    };
  } catch (err) {
    return {
      topLevelKeys: [],
      candidates: [],
      error: err instanceof Error ? err.message : 'Unable to parse JSON.',
    };
  }
}

export interface JsonTrackMapping {
  arrayPath: string;
  xKey: string;
  zKey: string;
  yKey?: string;
  isGeoLatLon?: boolean;
  name?: string;
  biome?: BiomeId;
  category?: TrackCategoryId;
  roadWidth?: number;
  closed?: boolean;
}

export function parseMappedJsonTrack(rawText: string, mapping: JsonTrackMapping): TrackDefinition {
  let root: unknown;
  try {
    root = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Check syntax and try again.');
  }
  const arr = getByPath(root, mapping.arrayPath);
  if (!Array.isArray(arr) || arr.length < 3) {
    throw new Error(`Selected array "${mapping.arrayPath}" must contain at least 3 points.`);
  }

  const readVal = (item: unknown, key: string | undefined): number => {
    if (!key) return NaN;
    if (Array.isArray(item)) {
      const m = key.match(/^\[(\d+)\]$/);
      if (!m) return NaN;
      return Number(item[Number(m[1])]);
    }
    if (item && typeof item === 'object') {
      return Number((item as Record<string, unknown>)[key]);
    }
    return NaN;
  };

  const coords: [number, number, number][] = [];
  for (const item of arr) {
    const x = readVal(item, mapping.xKey);
    const z = readVal(item, mapping.zKey);
    const y = mapping.yKey ? readVal(item, mapping.yKey) : 0;
    if (Number.isFinite(x) && Number.isFinite(z)) {
      coords.push([x, z, Number.isFinite(y) ? y : 0]);
    }
  }

  if (coords.length < 3) {
    throw new Error('Fewer than 3 valid numeric coordinates found using the selected field mapping.');
  }

  const treatAsGeo = mapping.isGeoLatLon ?? isLatLonRange(coords);
  const points = projectToLocalMeters(coords, treatAsGeo);
  const closed = mapping.closed ?? true;
  const stats = computeTrackStats(points, closed);
  const biome: BiomeId = mapping.biome || 'grandprix';

  return {
    id: `apex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: mapping.name?.trim() || 'Apex Drawn Track',
    country: 'Apex Drawn Import',
    biome,
    category: mapping.category || 'professional_gp',
    difficulty: stats.turns >= 14 ? 'Master' : stats.turns >= 8 ? 'Pro' : 'Club',
    lengthKm: stats.lengthKm,
    turns: stats.turns,
    elevationDelta: stats.elevationDelta,
    roadWidth: mapping.roadWidth || 13.5,
    defaultLaps: stats.lengthKm > 2.8 ? 2 : 3,
    baseGrip: mapping.category === 'offroad_rally' ? 0.85 : 1.02,
    recommendedWeather: 'clear',
    source: 'imported',
    sourceLabel: 'Apex Drawn JSON',
    closed,
    points,
    svgPath: buildSvgPath(points, closed),
  };
}

export function createCustomTrackFromPoints(
  rawPoints: Array<{ x: number; z: number; y?: number }>,
  options: {
    name: string;
    biome: BiomeId;
    category: TrackCategoryId;
    roadWidth: number;
    closed?: boolean;
    sourceLabel?: string;
  }
): TrackDefinition {
  if (rawPoints.length < 4) {
    throw new Error('Place at least 4 control points to generate a playable circuit.');
  }

  // Subdivide with smooth closed Catmull-Rom interpolation so hand-drawn corners feel natural
  const closed = options.closed ?? true;
  const n = rawPoints.length;
  const samplesPerSeg = 6;
  const smoothed: TrackPoint[] = [];

  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = rawPoints[(i - 1 + n) % n];
    const p1 = rawPoints[i];
    const p2 = rawPoints[(i + 1) % n];
    const p3 = rawPoints[(i + 2) % n];

    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const interp = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3);
      smoothed.push({
        x: interp(p0.x, p1.x, p2.x, p3.x),
        y: Math.max(0, interp(p0.y ?? 0, p1.y ?? 0, p2.y ?? 0, p3.y ?? 0)),
        z: interp(p0.z, p1.z, p2.z, p3.z),
      });
    }
  }

  // Scale nicely into a ~1.8km–2.8km drivable circuit centered at origin
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of smoothed) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const span = Math.max(1, maxX - minX, maxZ - minZ);
  const scale = 680 / span;

  const points: TrackPoint[] = smoothed.map((p) => ({
    x: Number(((p.x - cx) * scale).toFixed(2)),
    y: Number(p.y.toFixed(2)),
    z: Number(((p.z - cz) * scale).toFixed(2)),
  }));

  const stats = computeTrackStats(points, closed);

  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: options.name.trim() || 'My Custom Track',
    country: options.sourceLabel || 'Custom Creator',
    biome: options.biome,
    category: options.category,
    difficulty: stats.turns >= 14 ? 'Master' : stats.turns >= 8 ? 'Pro' : 'Club',
    lengthKm: stats.lengthKm,
    turns: stats.turns,
    elevationDelta: stats.elevationDelta,
    roadWidth: options.roadWidth,
    defaultLaps: stats.lengthKm > 2.8 ? 2 : 3,
    baseGrip: options.category === 'offroad_rally' ? 0.85 : 1.01,
    recommendedWeather: 'clear',
    source: 'imported',
    sourceLabel: options.sourceLabel || 'Custom Track',
    closed,
    points,
    svgPath: buildSvgPath(points, closed),
  };
}

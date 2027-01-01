import JSZip from 'jszip';
import { CarModelSpec } from './types';

export interface ExtractedCarResult {
  spec: CarModelSpec;
  blob: Blob;
  /** Temporary blob URLs created for referenced assets (only used when inline embedding is skipped) */
  auxBlobUrls?: string[];
}

const MAX_ZIP_ENTRIES = 400;
const MAX_SINGLE_FILE_BYTES = 80 * 1024 * 1024;
const MAX_TOTAL_EXTRACTED_BYTES = 160 * 1024 * 1024;
const MAX_GLTF_INLINE_BYTES = 28 * 1024 * 1024;

function normalizeArchivePath(raw: string): string {
  const parts = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.');
  const safe: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      safe.pop();
    } else {
      safe.push(part);
    }
  }
  return safe.join('/');
}

function getDirName(normPath: string): string {
  const idx = normPath.lastIndexOf('/');
  return idx === -1 ? '' : normPath.slice(0, idx);
}

function getBaseName(normPath: string): string {
  const idx = normPath.lastIndexOf('/');
  return idx === -1 ? normPath : normPath.slice(idx + 1);
}

function detectFormat(path: string): 'glb' | 'gltf' | 'obj' | 'stl' | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.glb')) return 'glb';
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.stl')) return 'stl';
  return null;
}

function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.bin')) return 'application/octet-stream';
  if (lower.endsWith('.gltf')) return 'model/gltf+json';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function resolveZipEntry(
  gltfDir: string,
  uri: string,
  entryMap: Map<string, JSZip.JSZipObject>,
  lowerMap: Map<string, JSZip.JSZipObject>,
  baseMap: Map<string, JSZip.JSZipObject>
): JSZip.JSZipObject | null {
  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    // keep raw URI if malformed percent encoding
  }
  const combined = normalizeArchivePath(gltfDir ? `${gltfDir}/${decoded}` : decoded);
  if (entryMap.has(combined)) return entryMap.get(combined)!;
  if (lowerMap.has(combined.toLowerCase())) return lowerMap.get(combined.toLowerCase())!;
  const base = getBaseName(combined).toLowerCase();
  if (baseMap.has(base)) return baseMap.get(base)!;
  return null;
}

export async function extractCarsFromZip(
  file: File,
  customNameOverride?: string
): Promise<ExtractedCarResult[]> {
  if (file.size > MAX_TOTAL_EXTRACTED_BYTES) {
    throw new Error('ZIP archive is too large (max 160 MB).');
  }

  const zip = await JSZip.loadAsync(file);

  const entryMap = new Map<string, JSZip.JSZipObject>();
  const lowerMap = new Map<string, JSZip.JSZipObject>();
  const baseMap = new Map<string, JSZip.JSZipObject>();
  const modelEntries: Array<{ normPath: string; entry: JSZip.JSZipObject; format: 'glb' | 'gltf' | 'obj' | 'stl' }> = [];

  let inspected = 0;
  for (const [rawName, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    inspected++;
    if (inspected > MAX_ZIP_ENTRIES) {
      throw new Error(`ZIP archive has too many files (max ${MAX_ZIP_ENTRIES}).`);
    }
    if (rawName.includes('__MACOSX/') || rawName.endsWith('.DS_Store')) continue;

    const norm = normalizeArchivePath(rawName);
    if (!norm) continue;
    entryMap.set(norm, entry);
    lowerMap.set(norm.toLowerCase(), entry);
    const baseKey = getBaseName(norm).toLowerCase();
    if (!baseMap.has(baseKey)) {
      baseMap.set(baseKey, entry);
    }

    const format = detectFormat(norm);
    if (format) {
      modelEntries.push({ normPath: norm, entry, format });
    }
  }

  if (modelEntries.length === 0) {
    throw new Error('No .glb, .gltf, .obj, or .stl car models were found inside that ZIP file.');
  }

  // Prefer .glb/.gltf over fallback .obj/.stl if archive includes both formats for the same model
  const hasGltfOrGlb = modelEntries.some((m) => m.format === 'glb' || m.format === 'gltf');
  const selectedModels = hasGltfOrGlb
    ? modelEntries.filter((m) => m.format === 'glb' || m.format === 'gltf')
    : modelEntries;

  const results: ExtractedCarResult[] = [];
  let totalBytes = 0;
  const archiveLabel = file.name.replace(/\.zip$/i, '');

  for (let i = 0; i < selectedModels.length; i++) {
    const { normPath, entry, format } = selectedModels[i];
    const rawBytes = await entry.async('uint8array');
    if (rawBytes.byteLength > MAX_SINGLE_FILE_BYTES) {
      continue;
    }
    totalBytes += rawBytes.byteLength;
    if (totalBytes > MAX_TOTAL_EXTRACTED_BYTES) {
      throw new Error('Extracted ZIP content exceeded the 160 MB safety limit.');
    }

    let finalBlob: Blob;
    const auxBlobUrls: string[] = [];

    if (format === 'gltf') {
      const text = new TextDecoder('utf-8').decode(rawBytes);
      let json: Record<string, unknown> | null = null;
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = null;
      }

      if (json) {
        const gltfDir = getDirName(normPath);
        const buffers = Array.isArray(json.buffers)
          ? (json.buffers as Array<{ uri?: string }>)
          : [];
        const images = Array.isArray(json.images)
          ? (json.images as Array<{ uri?: string; mimeType?: string }>)
          : [];

        const refs: Array<{ obj: { uri?: string; mimeType?: string }; entry: JSZip.JSZipObject; path: string }> = [];
        for (const item of [...buffers, ...images]) {
          if (!item || typeof item.uri !== 'string') continue;
          if (/^(data:|https?:|blob:)/i.test(item.uri)) continue;
          const match = resolveZipEntry(gltfDir, item.uri, entryMap, lowerMap, baseMap);
          if (match) {
            refs.push({ obj: item, entry: match, path: match.name });
          }
        }

        // Read referenced assets safely and inline as data URIs when small enough so IndexedDB reload works cleanly
        const loadedAssets: Array<{
          obj: { uri?: string; mimeType?: string };
          bytes: Uint8Array;
          mime: string;
        }> = [];
        let refBytesTotal = 0;

        for (const ref of refs) {
          const assetBytes = await ref.entry.async('uint8array');
          refBytesTotal += assetBytes.byteLength;
          totalBytes += assetBytes.byteLength;
          if (totalBytes > MAX_TOTAL_EXTRACTED_BYTES) {
            throw new Error('Extracted ZIP content exceeded the 160 MB safety limit.');
          }
          loadedAssets.push({
            obj: ref.obj,
            bytes: assetBytes,
            mime: ref.obj.mimeType || guessMimeType(ref.path),
          });
        }

        const canInline = refBytesTotal <= MAX_GLTF_INLINE_BYTES;
        for (const asset of loadedAssets) {
          if (canInline) {
            asset.obj.uri = `data:${asset.mime};base64,${uint8ToBase64(asset.bytes)}`;
          } else {
            const copy = new Uint8Array(asset.bytes);
            const assetBlob = new Blob([copy], { type: asset.mime });
            const url = URL.createObjectURL(assetBlob);
            auxBlobUrls.push(url);
            asset.obj.uri = url;
          }
        }

        finalBlob = new Blob([JSON.stringify(json)], { type: 'model/gltf+json' });
      } else {
        const copy = new Uint8Array(rawBytes);
        finalBlob = new Blob([copy], { type: 'model/gltf+json' });
      }
    } else {
      const copy = new Uint8Array(rawBytes);
      finalBlob = new Blob([copy], { type: guessMimeType(normPath) });
    }

    const baseName = getBaseName(normPath).replace(/\.(glb|gltf|obj|stl)$/i, '');
    const displayBase =
      baseName.toLowerCase() === 'scene' && archiveLabel ? archiveLabel : baseName;
    const finalName =
      selectedModels.length === 1 && customNameOverride ? customNameOverride : displayBase;

    const blobUrl = URL.createObjectURL(finalBlob);
    results.push({
      spec: {
        id: `zip-car-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        category: 'ZIP Car Upload',
        sourceLabel: `ZIP · ${format.toUpperCase()} · ${formatFileSize(finalBlob.size)}`,
        url: blobUrl,
        format,
        yawOffsetDeg: 0,
        scale: 1,
        needsDraco: true,
      },
      blob: finalBlob,
      auxBlobUrls: auxBlobUrls.length > 0 ? auxBlobUrls : undefined,
    });
  }

  if (results.length === 0) {
    throw new Error('ZIP archive models exceeded the 80 MB per-file limit.');
  }

  return results;
}

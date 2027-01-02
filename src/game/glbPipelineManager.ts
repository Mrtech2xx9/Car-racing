import { WebIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, prune, weld } from '@gltf-transform/functions';
import { validateBytes } from 'gltf-validator';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { LRUCache } from 'lru-cache';
import pLimit from 'p-limit';

export interface GlbValidationSummary {
  valid: boolean;
  numErrors: number;
  numWarnings: number;
  numInfos: number;
  numHints: number;
  generator?: string;
  version?: string;
  messages: Array<{ severity: number; code: string; message: string }>;
}

export interface GlbInspectionReport {
  fileName: string;
  originalBytes: number;
  optimizedBytes?: number;
  meshCount: number;
  nodeCount: number;
  materialCount: number;
  textureCount: number;
  vertexCount: number;
  triangleCount: number;
  extensionsUsed: string[];
  validation: GlbValidationSummary;
  inspectedAt: number;
}

const REPORT_CACHE = new LRUCache<string, GlbInspectionReport>({
  max: 64,
  ttl: 1000 * 60 * 60,
});

const HISTORY_IDB_KEY = 'dravyron:glb_inspection_history_v1';
const bulkLimit = pLimit(2);

function createGlbIo(): WebIO {
  const io = new WebIO().registerExtensions(ALL_EXTENSIONS);
  return io;
}

function getCacheKey(fileName: string, size: number): string {
  return `${fileName}::${size}`;
}

/**
 * Validates a binary GLB/GLTF buffer using official Khronos gltf-validator (#98)
 * and extracts geometry/material/texture statistics via @gltf-transform/core (#28/#29).
 */
export async function inspectGlbBuffer(
  fileName: string,
  buffer: ArrayBuffer | Uint8Array
): Promise<GlbInspectionReport> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const key = getCacheKey(fileName, bytes.byteLength);
  const cached = REPORT_CACHE.get(key);
  if (cached) return cached;

  // 1. Official Khronos gltf-validator check
  let validation: GlbValidationSummary = {
    valid: false,
    numErrors: 0,
    numWarnings: 0,
    numInfos: 0,
    numHints: 0,
    messages: [],
  };

  try {
    const valReport = await validateBytes(bytes, { maxIssues: 25 });
    validation = {
      valid: (valReport.issues?.numErrors ?? 0) === 0,
      numErrors: valReport.issues?.numErrors ?? 0,
      numWarnings: valReport.issues?.numWarnings ?? 0,
      numInfos: valReport.issues?.numInfos ?? 0,
      numHints: valReport.issues?.numHints ?? 0,
      generator: valReport.info?.generator,
      version: valReport.info?.version,
      messages: (valReport.issues?.messages || []).slice(0, 12).map((m) => ({
        severity: m.severity,
        code: m.code,
        message: m.message,
      })),
    };
  } catch (err) {
    validation.messages.push({
      severity: 0,
      code: 'VALIDATOR_EXCEPTION',
      message: err instanceof Error ? err.message : 'Unable to parse GLB binary.',
    });
    validation.numErrors = 1;
  }

  // 2. Structural inspection via @gltf-transform/core + extensions
  let meshCount = 0;
  let nodeCount = 0;
  let materialCount = 0;
  let textureCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;
  let extensionsUsed: string[] = [];

  try {
    const io = createGlbIo();
    const doc = await io.readBinary(bytes);
    const root = doc.getRoot();
    meshCount = root.listMeshes().length;
    nodeCount = root.listNodes().length;
    materialCount = root.listMaterials().length;
    textureCount = root.listTextures().length;
    extensionsUsed = root.listExtensionsUsed().map((ext) => ext.extensionName);

    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (pos) vertexCount += pos.getCount();
        const indices = prim.getIndices();
        if (indices) {
          triangleCount += Math.floor(indices.getCount() / 3);
        } else if (pos) {
          triangleCount += Math.floor(pos.getCount() / 3);
        }
      }
    }
  } catch {
    // Keep partial validation summary even if binary read fails (e.g. non-GLB input)
  }

  const report: GlbInspectionReport = {
    fileName,
    originalBytes: bytes.byteLength,
    meshCount,
    nodeCount,
    materialCount,
    textureCount,
    vertexCount,
    triangleCount,
    extensionsUsed,
    validation,
    inspectedAt: Date.now(),
  };

  REPORT_CACHE.set(key, report);
  void appendInspectionHistory(report);
  return report;
}

/**
 * Optimizes a GLB binary in-browser using @gltf-transform/functions (#30):
 * deduplicates accessors/textures/materials, prunes unused nodes, welds vertices, and flattens safe transforms.
 */
export async function optimizeGlbBuffer(
  fileName: string,
  buffer: ArrayBuffer | Uint8Array
): Promise<{ bytes: Uint8Array; report: GlbInspectionReport; savedBytes: number }> {
  const inputBytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const io = createGlbIo();
  const doc = await io.readBinary(inputBytes);

  await doc.transform(
    dedup(),
    prune(),
    weld(),
    flatten()
  );

  const outputBytes = await io.writeBinary(doc);
  const baseReport = await inspectGlbBuffer(fileName, inputBytes);
  const updatedReport: GlbInspectionReport = {
    ...baseReport,
    optimizedBytes: outputBytes.byteLength,
    inspectedAt: Date.now(),
  };
  REPORT_CACHE.set(getCacheKey(fileName, inputBytes.byteLength), updatedReport);
  void appendInspectionHistory(updatedReport);
  return {
    bytes: outputBytes,
    report: updatedReport,
    savedBytes: Math.max(0, inputBytes.byteLength - outputBytes.byteLength),
  };
}

/**
 * Inspects a batch of GLB files with p-limit concurrency control (#67) so bulk
 * car imports never lock up the UI thread.
 */
export async function inspectGlbBatch(
  files: Array<{ name: string; buffer: ArrayBuffer }>
): Promise<GlbInspectionReport[]> {
  return Promise.all(
    files.map((f) => bulkLimit(() => inspectGlbBuffer(f.name, f.buffer)))
  );
}

async function appendInspectionHistory(report: GlbInspectionReport): Promise<void> {
  try {
    const existing = (await idbGet<GlbInspectionReport[]>(HISTORY_IDB_KEY)) || [];
    const next = [report, ...existing.filter((r) => r.fileName !== report.fileName)].slice(0, 40);
    await idbSet(HISTORY_IDB_KEY, next);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export async function getGlbInspectionHistory(): Promise<GlbInspectionReport[]> {
  try {
    return (await idbGet<GlbInspectionReport[]>(HISTORY_IDB_KEY)) || [];
  } catch {
    return [];
  }
}

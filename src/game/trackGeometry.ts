import * as THREE from 'three';
import { TrackDefinition } from './types';

export interface SplineSample {
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number;
  tz: number;
  rx: number; // unit right vector x (XZ plane perpendicular)
  rz: number;
  nx: number; // surface normal
  ny: number;
  nz: number;
  dist: number; // cumulative arc length in meters
  curvature: number; // signed horizontal curvature rad/m
  bank: number; // subtle corner banking angle in radians
}

export interface TrackQueryResult {
  sampleIndex: number;
  sample: SplineSample;
  signedOffset: number; // + right of centerline, - left
  absOffset: number;
  distanceAlong: number;
  heightAtCar: number;
  dx: number;
  dz: number;
}

export interface TrackSampler {
  track: TrackDefinition;
  samples: SplineSample[];
  totalLength: number;
  roadHalfWidth: number;
  shoulderWidth: number;
  barrierHalfWidth: number;
  curve: THREE.CatmullRomCurve3;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; centerX: number; centerZ: number; radius: number };
  queryClosest: (x: number, z: number, hintIndex?: number) => TrackQueryResult;
  sampleAtDistance: (dist: number) => SplineSample;
  getStartTransform: (slotIndex: number) => { x: number; y: number; z: number; yaw: number };
}

export function buildTrackSampler(track: TrackDefinition): TrackSampler {
  const vecs = track.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const curve = new THREE.CatmullRomCurve3(vecs, track.closed, 'catmullrom', 0.45);
  const approxLen = curve.getLength();
  const sampleCount = Math.max(220, Math.min(540, Math.round(approxLen / 7.5)));

  const rawPoints = curve.getSpacedPoints(sampleCount);
  // remove closing duplicate for closed loop indexing
  if (track.closed && rawPoints.length > 2) rawPoints.pop();

  const n = rawPoints.length;
  const samples: SplineSample[] = [];
  let accum = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const prev = rawPoints[(i - 1 + n) % n];
    const curr = rawPoints[i];
    const next = rawPoints[(i + 1) % n];
    if (i > 0) {
      accum += curr.distanceTo(prev);
    }

    const txRaw = next.x - prev.x;
    const tyRaw = next.y - prev.y;
    const tzRaw = next.z - prev.z;
    const tLen = Math.hypot(txRaw, tyRaw, tzRaw) || 1;
    const tx = txRaw / tLen;
    const ty = tyRaw / tLen;
    const tz = tzRaw / tLen;

    const hLen = Math.hypot(tx, tz) || 1;
    const hx = tx / hLen;
    const hz = tz / hLen;
    // Right vector in Three.js (+Y up): forward x up = (-hz, 0, hx)
    const rx = -hz;
    const rz = hx;

    // Cross right x tangent = surface normal
    // (rx, 0, rz) x (tx, ty, tz)
    let nx = -rz * ty;
    let ny = rz * tx - rx * tz;
    let nz = rx * ty;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;

    // Signed curvature from prev->curr vs curr->next
    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l1 = Math.hypot(v1x, v1z) || 1;
    const l2 = Math.hypot(v2x, v2z) || 1;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1z * v2z) / (l1 * l2)));
    const cross = v1x * v2z - v1z * v2x;
    const curvature = (Math.sign(cross) * Math.acos(dot)) / Math.max(1, (l1 + l2) * 0.5);
    const bank = Math.max(-0.08, Math.min(0.08, curvature * 2.2));

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.z < minZ) minZ = curr.z;
    if (curr.z > maxZ) maxZ = curr.z;

    samples.push({
      x: curr.x,
      y: curr.y,
      z: curr.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      nx: nx / nLen,
      ny: ny / nLen,
      nz: nz / nLen,
      dist: accum,
      curvature,
      bank,
    });
  }

  // Smooth curvature and banking over a small window for crisp rendering and stable physics
  const smoothBank = samples.map((_, i) => {
    let sum = 0;
    let c = 0;
    for (let k = -3; k <= 3; k++) {
      sum += samples[(i + k + n) % n].bank;
      c++;
    }
    return sum / c;
  });
  const smoothCurv = samples.map((_, i) => {
    let sum = 0;
    let c = 0;
    for (let k = -2; k <= 2; k++) {
      sum += samples[(i + k + n) % n].curvature;
      c++;
    }
    return sum / c;
  });
  for (let i = 0; i < n; i++) {
    samples[i].bank = smoothBank[i];
    samples[i].curvature = smoothCurv[i];
  }

  const last = rawPoints[n - 1];
  const first = rawPoints[0];
  const totalLength = accum + (track.closed ? last.distanceTo(first) : 0);

  const roadHalfWidth = track.roadWidth * 0.5;
  const shoulderWidth = 4.6;
  const barrierHalfWidth = roadHalfWidth + shoulderWidth + 1.8;

  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const radius = Math.max(maxX - minX, maxZ - minZ) * 0.5 + 80;

  const queryClosest = (x: number, z: number, hintIndex?: number): TrackQueryResult => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
      const window = 24;
      for (let off = -window; off <= window; off++) {
        const idx = (hintIndex + off + n) % n;
        const s = samples[idx];
        const dx = x - s.x;
        const dz = z - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      // Fallback to full scan if car jumped far away (e.g., reset)
      if (bestDistSq > 900) {
        bestDistSq = Infinity;
        for (let i = 0; i < n; i++) {
          const s = samples[i];
          const dx = x - s.x;
          const dz = z - s.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const s = samples[bestIdx];
    const next = samples[(bestIdx + 1) % n];
    const dx = x - s.x;
    const dz = z - s.z;
    const segDx = next.x - s.x;
    const segDz = next.z - s.z;
    const segLenSq = segDx * segDx + segDz * segDz || 1;
    const tSeg = Math.max(0, Math.min(1, (dx * segDx + dz * segDz) / segLenSq));

    const ix = s.x + segDx * tSeg;
    const iy = s.y + (next.y - s.y) * tSeg;
    const iz = s.z + segDz * tSeg;

    const rdx = x - ix;
    const rdz = z - iz;
    const signedOffset = rdx * s.rx + rdz * s.rz;
    const segLen = Math.sqrt(segLenSq);
    const heightAtCar = iy + Math.tan(s.bank) * signedOffset * 0.45;

    return {
      sampleIndex: bestIdx,
      sample: s,
      signedOffset,
      absOffset: Math.abs(signedOffset),
      distanceAlong: (s.dist + tSeg * segLen) % totalLength,
      heightAtCar,
      dx: rdx,
      dz: rdz,
    };
  };

  const sampleAtDistance = (dist: number): SplineSample => {
    const wrapped = ((dist % totalLength) + totalLength) % totalLength;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].dist <= wrapped) lo = mid;
      else hi = mid - 1;
    }
    return samples[lo];
  };

  const getStartTransform = (slotIndex: number) => {
    const row = Math.floor(slotIndex / 2);
    const side = slotIndex % 2 === 0 ? -1 : 1;
    const backDist = 6 + row * 8.5;
    const s = sampleAtDistance(totalLength - backDist);
    const lateral = side * Math.min(3.4, roadHalfWidth * 0.42);
    const x = s.x + s.rx * lateral;
    const z = s.z + s.rz * lateral;
    const y = s.y + 0.05;
    // Vehicle forward local +Z aligns with tangent (tx, tz) using atan2(tx, tz)
    const yaw = Math.atan2(s.tx, s.tz);
    return { x, y, z, yaw };
  };

  return {
    track,
    samples,
    totalLength,
    roadHalfWidth,
    shoulderWidth,
    barrierHalfWidth,
    curve,
    bounds: { minX, maxX, minZ, maxZ, centerX, centerZ, radius },
    queryClosest,
    sampleAtDistance,
    getStartTransform,
  };
}

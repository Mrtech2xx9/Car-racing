import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { RotateCw, Sparkles, X } from 'lucide-react';
import {
  vehicleRealismManager,
  type VehicleRealismReport,
} from '../game/vehicleRealismManager';
import {
  environmentRealismManager,
  type EnvAssetKind,
  type EnvironmentRealismReport,
} from '../game/environmentRealismManager';

interface AdminModelPreviewProps {
  title: string;
  url: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  yawOffsetDeg?: number;
  vehicleId?: string;
  envAssetId?: string;
  envKind?: EnvAssetKind;
  initialMode?: 'enhanced' | 'original';
  onClose: () => void;
}

export function AdminModelPreview({
  title,
  url,
  format,
  yawOffsetDeg = 0,
  vehicleId,
  envAssetId,
  envKind,
  initialMode = 'enhanced',
  onClose,
}: AdminModelPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [previewMode, setPreviewMode] = useState<'enhanced' | 'original'>(initialMode);
  const [report, setReport] = useState<VehicleRealismReport | null>(null);
  const [envReport, setEnvReport] = useState<EnvironmentRealismReport | null>(null);
  const autoRotateRef = useRef(true);
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let raf = 0;
    const width = Math.max(320, el.clientWidth);
    const height = Math.max(260, el.clientHeight);

    RectAreaLightUniformsLib.init();
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0e14');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 200);
    camera.position.set(4.6, 2.0, 5.2);
    camera.lookAt(0, 0.65, 0);

    scene.add(new THREE.HemisphereLight('#dbeafe', '#1e242c', 1.15));
    const key = new THREE.DirectionalLight('#fff8ed', 2.2);
    key.position.set(6, 9, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#93c5fd', 1.05);
    rim.position.set(-5, 3, -5);
    scene.add(rim);

    // Studio linear softbox reflections (authentic automotive clearcoat highlights)
    const softboxTop = new THREE.RectAreaLight('#fffaf2', 3.4, 5.5, 3.0);
    softboxTop.position.set(0, 5.8, 0);
    softboxTop.lookAt(0, 0, 0);
    scene.add(softboxTop);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.6, 0.12, 48),
      new THREE.MeshPhysicalMaterial({
        color: '#141820',
        roughness: 0.36,
        metalness: 0.45,
        clearcoat: 0.3,
        clearcoatRoughness: 0.25,
      })
    );
    floor.position.y = -0.06;
    scene.add(floor);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.22, 0.025, 12, 72),
      new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.85, roughness: 0.22 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    const holder = new THREE.Group();
    scene.add(holder);

    const fitObject = (obj: THREE.Object3D) => {
      if (envKind) {
        const res = environmentRealismManager.enhanceEnvironmentObject(
          {
            id: envAssetId || `env-preview-${url}`,
            name: title,
            kind: envKind,
            format,
            url,
            sourceLabel: 'Admin Preview',
          },
          obj,
          {
            mode: previewMode,
            cloneMaterials: true,
            persistReport: Boolean(envAssetId) && previewMode === 'enhanced',
          }
        );
        setEnvReport(res.report);
        setReport(null);
      } else {
        const enhanced = vehicleRealismManager.enhanceVehicleObject(
          {
            id: vehicleId || `preview-${url}`,
            name: title,
            category: 'Preview',
            sourceLabel: 'Admin Preview',
            url,
            format,
            yawOffsetDeg,
            scale: 1,
          },
          obj,
          {
            mode: previewMode,
            cloneMaterials: true,
            persistReport: Boolean(vehicleId) && previewMode === 'enhanced',
          }
        );
        setReport(enhanced.report);
        setEnvReport(null);
      }

      obj.rotation.y = (yawOffsetDeg * Math.PI) / 180;
      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 0.01);
      const scale = 3.2 / maxDim;
      obj.scale.setScalar(scale);
      obj.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      holder.add(obj);
      setLoading(false);
    };

    if (format === 'glb' || format === 'gltf') {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const draco = new DRACOLoader();
      draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      loader.setDRACOLoader(draco);
      loader.load(
        url,
        (gltf) => {
          draco.dispose();
          if (!disposed) fitObject(gltf.scene);
        },
        undefined,
        () => {
          draco.dispose();
          if (!disposed) {
            setError('Failed to preview GLB/GLTF model.');
            setLoading(false);
          }
        }
      );
    } else if (format === 'obj') {
      new OBJLoader().load(
        url,
        (obj) => {
          if (!disposed) fitObject(obj);
        },
        undefined,
        () => {
          if (!disposed) {
            setError('Failed to preview OBJ model.');
            setLoading(false);
          }
        }
      );
    } else {
      new STLLoader().load(
        url,
        (geo) => {
          if (!disposed) {
            const mat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.3, roughness: 0.4 });
            fitObject(new THREE.Mesh(geo, mat));
          }
        },
        undefined,
        () => {
          if (!disposed) {
            setError('Failed to preview STL model.');
            setLoading(false);
          }
        }
      );
    }

    let dragging = false;
    let lastX = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      holder.rotation.y += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
    };
    const onUp = () => {
      dragging = false;
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const onResize = () => {
      if (disposed || !el) return;
      const w = Math.max(320, el.clientWidth);
      const h = Math.max(260, el.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const tick = () => {
      if (disposed) return;
      if (autoRotateRef.current && !dragging) holder.rotation.y += 0.009;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      envTarget.dispose();
      pmrem.dispose();
      scene.traverse((child) => {
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
        const mat = (child as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
    };
  }, [url, format, yawOffsetDeg, vehicleId, envAssetId, envKind, previewMode, title]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-amber-400/35 bg-zinc-950 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <div className="font-display text-sm font-bold text-white">{title}</div>
            <div className="text-[11px] text-zinc-400">
              Drag to rotate · {format.toUpperCase()} · Yaw {yawOffsetDeg}° ·{' '}
              {previewMode === 'enhanced' ? 'Enhanced PBR' : 'Original Materials'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-white/15 bg-zinc-900">
              <button
                type="button"
                onClick={() => setPreviewMode('original')}
                className={`px-2.5 py-1 text-[11px] font-medium transition ${
                  previewMode === 'original'
                    ? 'bg-zinc-200 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Original
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('enhanced')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition ${
                  previewMode === 'enhanced'
                    ? 'bg-amber-400 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                Enhanced
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                autoRotate
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                  : 'border-white/15 bg-zinc-900 text-zinc-300'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              {autoRotate ? 'Spin On' : 'Spin Off'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="relative h-80 w-full bg-zinc-950">
          <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/70 text-xs text-zinc-300">
              Loading 3D preview...
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/85 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>
        {report && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-zinc-900/80 px-4 py-2 text-[11px] text-zinc-300">
            <span>{report.meshCount} meshes</span>
            <span>·</span>
            <span>{report.materialCount} mats</span>
            <span>·</span>
            <span>{report.triangleCount.toLocaleString()} tris</span>
            {report.paintFinishes.length > 0 && (
              <>
                <span>·</span>
                <span className="text-amber-300">
                  Finish: {report.paintFinishes.join(', ')}
                </span>
              </>
            )}
            {report.originalColorSamples.length > 0 && (
              <span className="flex items-center gap-1">
                <span>·</span>
                {report.originalColorSamples.map((hex) => (
                  <span
                    key={hex}
                    title={`Original color ${hex}`}
                    className="inline-block h-3 w-3 rounded-full border border-white/40"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            {report.hasDecals && <span className="text-emerald-300">· Decals preserved</span>}
            {report.hasInterior && <span className="text-sky-300">· Interior detected</span>}
            {report.hasGlass && <span className="text-cyan-300">· Glass enhanced</span>}
          </div>
        )}
        {envReport && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-zinc-900/80 px-4 py-2 text-[11px] text-zinc-300">
            <span className="uppercase text-emerald-300">{envReport.kind}</span>
            <span>·</span>
            <span>{envReport.meshCount} meshes</span>
            <span>·</span>
            <span>{envReport.materialCount} mats</span>
            <span>·</span>
            <span>{envReport.triangleCount.toLocaleString()} tris</span>
            {envReport.colorSamples.length > 0 && (
              <span className="flex items-center gap-1">
                <span>·</span>
                {envReport.colorSamples.map((hex) => (
                  <span
                    key={hex}
                    title={`Original color ${hex}`}
                    className="inline-block h-3 w-3 rounded-full border border-white/40"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            {envReport.colorSpaceFixes > 0 && (
              <span className="text-purple-300">· +{envReport.colorSpaceFixes} sRGB/Lin</span>
            )}
            {envReport.uvFixes > 0 && <span className="text-sky-300">· +{envReport.uvFixes} UV2</span>}
            {envReport.foliageAlphaCutouts > 0 && (
              <span className="text-emerald-300">· {envReport.foliageAlphaCutouts} foliage cutout</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

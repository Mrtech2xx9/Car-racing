import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { RotateCw, X } from 'lucide-react';

interface AdminModelPreviewProps {
  title: string;
  url: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  yawOffsetDeg?: number;
  onClose: () => void;
}

export function AdminModelPreview({
  title,
  url,
  format,
  yawOffsetDeg = 0,
  onClose,
}: AdminModelPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let raf = 0;
    const width = Math.max(320, el.clientWidth);
    const height = Math.max(260, el.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c0d12');

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 200);
    camera.position.set(4.5, 2.2, 5.2);
    camera.lookAt(0, 0.6, 0);

    scene.add(new THREE.HemisphereLight('#d6e6ff', '#26211e', 1.4));
    const key = new THREE.DirectionalLight('#ffffff', 2.4);
    key.position.set(6, 9, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#ef4444', 0.9);
    rim.position.set(-5, 3, -5);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.6, 0.12, 48),
      new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.4, metalness: 0.45 })
    );
    floor.position.y = -0.06;
    scene.add(floor);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.15, 0.03, 12, 72),
      new THREE.MeshBasicMaterial({ color: '#f59e0b' })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.01;
    scene.add(ring);

    const holder = new THREE.Group();
    scene.add(holder);

    const fitObject = (obj: THREE.Object3D) => {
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
      new GLTFLoader().load(
        url,
        (gltf) => {
          if (!disposed) fitObject(gltf.scene);
        },
        undefined,
        () => {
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
      scene.traverse((child) => {
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
        const mat = (child as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
    };
  }, [url, format, yawOffsetDeg]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-amber-400/35 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <div className="font-display text-sm font-bold text-white">{title}</div>
            <div className="text-[11px] text-zinc-400">
              Drag horizontally to rotate · {format.toUpperCase()} · Yaw {yawOffsetDeg}°
            </div>
          </div>
          <div className="flex items-center gap-2">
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
      </div>
    </div>
  );
}

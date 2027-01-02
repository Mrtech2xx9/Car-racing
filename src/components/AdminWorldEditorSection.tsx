import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  createAdminWorldBackup,
  restoreAdminWorldBackup,
  saveAdminWorldPlacements,
} from '../game/catalogClient';
import {
  DEFAULT_OPEN_WORLD_STATE,
  DEFAULT_WORLD_DISTRIBUTION_CONFIG,
  EnvPropKind,
  OpenWorldState,
  ServerPropItem,
  WorldBuilderMode,
  WorldDistributionConfig,
  WorldLayoutBackupMeta,
  WorldPlacement,
} from '../game/types';
import {
  LayoutHistoryStack,
  analyzeWorldLayout,
  checkRoadClearance,
  estimatePropBaseRadius,
  estimatePropCollisionEnabled,
  findRoadViolations,
  generateNaturalDistribution,
  getBuiltinOpenWorldCorridors,
  snapToGrid,
} from '../game/worldBuilder';

interface AdminWorldEditorSectionProps {
  token: string;
  propsList: ServerPropItem[];
  openWorldState?: OpenWorldState;
  initialPlacements?: WorldPlacement[];
  initialDistConfig?: WorldDistributionConfig;
  worldLayoutBackups?: WorldLayoutBackupMeta[];
  onRefresh: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const KIND_COLOR: Record<EnvPropKind, number> = {
  house: 0xf59e0b,
  shop: 0x3b82f6,
  building: 0x6366f1,
  tree: 0x22c55e,
  nature: 0x84cc16,
  rock: 0x94a3b8,
  mountain: 0x64748b,
  bridge: 0x0ea5e9,
  tunnel: 0x71717a,
  streetlight: 0xfef08a,
  barrier: 0xef4444,
  banner: 0xec4899,
  sign: 0xfb923c,
  spectator: 0xa855f7,
  environment: 0x14b8a6,
};

export function AdminWorldEditorSection({
  token,
  propsList,
  openWorldState,
  initialPlacements,
  initialDistConfig,
  worldLayoutBackups = [],
  onRefresh,
  onSuccess,
  onError,
}: AdminWorldEditorSectionProps) {
  const owState = openWorldState ?? DEFAULT_OPEN_WORLD_STATE;
  const [placements, setPlacements] = useState<WorldPlacement[]>(initialPlacements ?? []);
  const [distConfig, setDistConfig] = useState<WorldDistributionConfig>(
    initialDistConfig ?? DEFAULT_WORLD_DISTRIBUTION_CONFIG
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gridSnap, setGridSnap] = useState(2);
  const [showCollisions, setShowCollisions] = useState(true);
  const [busy, setBusy] = useState(false);
  const [backupLabel, setBackupLabel] = useState('');
  const historyRef = useRef(new LayoutHistoryStack<WorldPlacement[]>(35));
  const [, setHistoryTick] = useState(0);

  const canvasHostRef = useRef<HTMLDivElement>(null);
  const sceneStateRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    itemsGroup: THREE.Group;
    requestRender: () => void;
    pickables: THREE.Mesh[];
  } | null>(null);

  // Combine built-in road corridors + any manual corridors marked by Admin
  const corridors = useMemo(() => {
    const manual = owState.manualRoadCorridors ?? [];
    if (owState.activeMapId !== 'builtin') return manual;
    return [...getBuiltinOpenWorldCorridors(), ...manual];
  }, [owState.activeMapId, owState.manualRoadCorridors]);

  const analysis = useMemo(
    () =>
      analyzeWorldLayout({
        activeMapId: owState.activeMapId,
        corridors,
        worldRadius: distConfig.worldRadius,
        existingPlacements: placements,
      }),
    [owState.activeMapId, corridors, distConfig.worldRadius, placements]
  );

  const violations = useMemo(
    () => findRoadViolations(placements, corridors, 0),
    [placements, corridors]
  );
  const violatedSet = useMemo(
    () => new Set(violations.map((v) => v.placementId)),
    [violations]
  );
  const selected = useMemo(
    () => placements.find((p) => p.id === selectedId) ?? null,
    [placements, selectedId]
  );

  const commitPlacements = (next: WorldPlacement[]) => {
    historyRef.current.push(placements);
    setPlacements(next);
    setHistoryTick((t) => t + 1);
  };

  // Initialize interactive Three.js top-down/orbit 3D viewport (on-demand rendering)
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const width = Math.max(320, host.clientWidth || 680);
    const height = 360;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0f17);

    const camera = new THREE.PerspectiveCamera(45, width / height, 2, 2400);
    camera.position.set(0, 480, 460);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 40;
    controls.maxDistance = 1200;

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(220, 420, 180);
    scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = new THREE.GridHelper(1200, 60, 0x334155, 0x1e293b);
    grid.position.y = 0.1;
    scene.add(grid);

    const itemsGroup = new THREE.Group();
    scene.add(itemsGroup);

    let rafId = 0;
    let needsRender = true;
    const requestRender = () => {
      needsRender = true;
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };
    const tick = () => {
      rafId = 0;
      controls.update();
      if (needsRender) {
        needsRender = false;
        renderer.render(scene, camera);
      }
    };
    controls.addEventListener('change', requestRender);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: PointerEvent) => {
      const state = sceneStateRef.current;
      if (!state) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(state.pickables, false);
      if (hits.length > 0) {
        const pid = hits[0].object.userData.placementId as string | undefined;
        if (pid) setSelectedId(pid);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const onResize = () => {
      const w = Math.max(320, host.clientWidth || 680);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    sceneStateRef.current = {
      scene,
      camera,
      renderer,
      controls,
      itemsGroup,
      requestRender,
      pickables: [],
    };
    requestRender();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      sceneStateRef.current = null;
    };
  }, []);

  // Redraw road corridor overlays & placement proxies whenever state changes
  useEffect(() => {
    const state = sceneStateRef.current;
    if (!state) return;
    const { itemsGroup, requestRender } = state;

    while (itemsGroup.children.length > 0) {
      const ch = itemsGroup.children[0];
      itemsGroup.remove(ch);
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      const mat = (ch as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    }
    const pickables: THREE.Mesh[] = [];

    // Protected road corridors
    for (const c of corridors) {
      if (c.points.length === 1) {
        const ring = new THREE.Mesh(
          new THREE.CircleGeometry(c.halfWidth + c.clearance, 20),
          new THREE.MeshBasicMaterial({
            color: c.kind === 'intersection' ? 0xf59e0b : 0x38bdf8,
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(c.points[0].x, 0.25, c.points[0].z);
        itemsGroup.add(ring);
      } else {
        for (let i = 0; i < c.points.length - 1; i++) {
          const a = c.points[i];
          const b = c.points[i + 1];
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          if (len < 0.5) continue;
          const color =
            c.kind === 'exclusion'
              ? 0x0ea5e9
              : c.kind === 'bridge'
                ? 0xfbbf24
                : c.kind === 'tunnel'
                  ? 0xa855f7
                  : 0x334155;
          const strip = new THREE.Mesh(
            new THREE.PlaneGeometry(c.halfWidth * 2, len),
            new THREE.MeshBasicMaterial({
              color,
              transparent: true,
              opacity: c.kind === 'exclusion' ? 0.35 : 0.75,
              side: THREE.DoubleSide,
            })
          );
          strip.rotation.x = -Math.PI / 2;
          strip.rotation.z = -Math.atan2(b.x - a.x, b.z - a.z);
          strip.position.set((a.x + b.x) / 2, 0.2, (a.z + b.z) / 2);
          itemsGroup.add(strip);
        }
      }
    }

    // Placement proxy meshes + collision rings
    const boxGeoCache = new THREE.BoxGeometry(1, 1, 1);
    for (const p of placements) {
      const r = p.collisionRadius ?? estimatePropBaseRadius(p.assetKind, p.scale);
      const isSelected = p.id === selectedId;
      const isViolated = violatedSet.has(p.id);
      const h =
        p.assetKind === 'building'
          ? 24 * p.scale
          : p.assetKind === 'mountain'
            ? 28 * p.scale
            : p.assetKind === 'tree'
              ? 12 * p.scale
              : p.assetKind === 'house' || p.assetKind === 'shop'
                ? 10 * p.scale
                : 4.5 * p.scale;

      const mat = new THREE.MeshStandardMaterial({
        color: isViolated ? 0xef4444 : isSelected ? 0xffffff : (KIND_COLOR[p.assetKind] ?? 0x94a3b8),
        roughness: 0.6,
        emissive: isSelected ? 0x38bdf8 : isViolated ? 0x7f1d1d : 0x000000,
        emissiveIntensity: isSelected ? 0.65 : isViolated ? 0.5 : 0,
      });
      const mesh = new THREE.Mesh(boxGeoCache.clone(), mat);
      mesh.scale.set(Math.max(2.5, r * 1.4), Math.max(2.5, h), Math.max(2.5, r * 1.4));
      mesh.position.set(p.x, h / 2, p.z);
      mesh.rotation.y = p.rotationY;
      mesh.userData.placementId = p.id;
      itemsGroup.add(mesh);
      pickables.push(mesh);

      if (showCollisions && p.collisionEnabled) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(1, r - 0.5), r + 0.5, 20),
          new THREE.MeshBasicMaterial({
            color: isViolated ? 0xef4444 : 0x22d3ee,
            transparent: true,
            opacity: 0.55,
            side: THREE.DoubleSide,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(p.x, 0.35, p.z);
        itemsGroup.add(ring);
      }
    }
    boxGeoCache.dispose();
    state.pickables = pickables;
    requestRender();
  }, [corridors, placements, selectedId, showCollisions, violatedSet]);

  const handleSmartGenerate = () => {
    const res = generateNaturalDistribution({
      assets: propsList,
      corridors,
      config: distConfig,
      existingPlacements: placements,
      activeMapId: owState.activeMapId,
    });
    if (res.blockedReason) {
      onError(res.blockedReason);
      return;
    }
    commitPlacements(res.placements);
    onSuccess(
      `Generated ${res.addedCount} road-safe assets (skipped ${res.skippedRoadCount} road, ${res.skippedOverlapCount} overlap, ${res.skippedRepetitionCount} repetition conflicts).`
    );
  };

  const handleUndo = () => {
    const prev = historyRef.current.undo(placements);
    if (!prev) return;
    setPlacements(prev);
    setHistoryTick((t) => t + 1);
  };

  const handleRedo = () => {
    const next = historyRef.current.redo(placements);
    if (!next) return;
    setPlacements(next);
    setHistoryTick((t) => t + 1);
  };

  const handleAddSingle = (assetId: string) => {
    const asset = propsList.find((p) => p.id === assetId);
    if (!asset) return;
    const rad = estimatePropBaseRadius(asset.kind, asset.scale || 1);
    const id = `wp-man-${Date.now()}`;
    const item: WorldPlacement = {
      id,
      assetId: asset.id,
      assetName: asset.name,
      assetKind: asset.kind,
      assetUrl: asset.url,
      zone: 'custom',
      x: 60,
      y: 0,
      z: 60,
      rotationY: 0,
      scale: asset.scale || 1,
      collisionEnabled: asset.collisionEnabled ?? estimatePropCollisionEnabled(asset.kind),
      collisionRadius: Number(rad.toFixed(2)),
      source: 'manual',
    };
    commitPlacements([...placements, item]);
    setSelectedId(id);
  };

  const updateSelected = (patch: Partial<WorldPlacement>) => {
    if (!selected) return;
    const nextItem: WorldPlacement = { ...selected, ...patch };
    if (patch.x !== undefined) nextItem.x = snapToGrid(patch.x, gridSnap);
    if (patch.z !== undefined) nextItem.z = snapToGrid(patch.z, gridSnap);
    nextItem.collisionRadius = Number(
      estimatePropBaseRadius(nextItem.assetKind, nextItem.scale).toFixed(2)
    );
    commitPlacements(placements.map((p) => (p.id === selected.id ? nextItem : p)));
  };

  const handleDuplicate = () => {
    if (!selected) return;
    const copy: WorldPlacement = {
      ...selected,
      id: `wp-man-${Date.now()}`,
      x: selected.x + 14,
      z: selected.z + 14,
      source: 'manual',
    };
    commitPlacements([...placements, copy]);
    setSelectedId(copy.id);
  };

  const handleDeleteSelected = () => {
    if (!selected) return;
    commitPlacements(placements.filter((p) => p.id !== selected.id));
    setSelectedId(null);
  };

  const handleSave = async (publish: boolean) => {
    if (publish && violations.length > 0) {
      onError(
        `Cannot publish while ${violations.length} asset(s) overlap protected roads. Move or delete red-highlighted items first.`
      );
      return;
    }
    setBusy(true);
    try {
      await saveAdminWorldPlacements(token, {
        placements,
        distributionConfig: distConfig,
        publish,
        autoBackup: true,
      });
      await onRefresh();
      onSuccess(
        publish
          ? `Saved ${placements.length} placement(s) to approved draft. Click "PUBLISH TO ALL PLAYERS" in the top bar to push live to all players.`
          : `Saved draft layout (${placements.length} placements) with automatic backup. Live game is unchanged until published.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save world layout.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setBusy(true);
    try {
      await createAdminWorldBackup(token, backupLabel.trim() || 'Manual World Snapshot');
      setBackupLabel('');
      await onRefresh();
      onSuccess('Created Open World layout backup snapshot.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = async (id: string) => {
    setBusy(true);
    try {
      const res = await restoreAdminWorldBackup(token, id);
      historyRef.current.clear();
      setPlacements(res.worldPlacements);
      setDistConfig(res.worldDistributionConfig);
      setHistoryTick((t) => t + 1);
      await onRefresh();
      onSuccess('Restored world layout backup (original assets & player saves preserved).');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const selectedClearance = selected
    ? checkRoadClearance(
        selected.x,
        selected.z,
        selected.collisionRadius ?? estimatePropBaseRadius(selected.assetKind, selected.scale),
        0,
        corridors
      )
    : null;

  return (
    <div className="space-y-4">
      {/* Smart World Builder Analysis Banner */}
      <div
        className={`rounded-xl border p-3 text-xs ${
          analysis.needsManualRoadMarking
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            {analysis.needsManualRoadMarking ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            )}
            <span>{analysis.summary}</span>
          </div>
          <span className="text-[11px] opacity-80">
            {placements.length} placed • {violations.length} road violation(s)
          </span>
        </div>
      </div>

      {/* Interactive 3D Viewport + Toolbar */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleUndo}
              disabled={!historyRef.current.canUndo}
              className="inline-flex items-center gap-1 rounded border border-white/15 px-2.5 py-1 text-[11px] text-white hover:bg-white/10 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
            <button
              onClick={handleRedo}
              disabled={!historyRef.current.canRedo}
              className="inline-flex items-center gap-1 rounded border border-white/15 px-2.5 py-1 text-[11px] text-white hover:bg-white/10 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" /> Redo
            </button>
            <label className="ml-2 flex items-center gap-1 text-[11px] text-zinc-400">
              Grid Snap
              <select
                value={gridSnap}
                onChange={(e) => setGridSnap(Number(e.target.value))}
                className="rounded border border-white/15 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-white"
              >
                <option value={0}>Off</option>
                <option value={1}>1m</option>
                <option value={2}>2m</option>
                <option value={5}>5m</option>
                <option value={10}>10m</option>
              </select>
            </label>
            <label className="ml-2 inline-flex items-center gap-1 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={showCollisions}
                onChange={(e) => setShowCollisions(e.target.checked)}
              />
              Collision Rings
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={busy}
              onClick={() => void handleSave(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </button>
            <button
              disabled={busy || violations.length > 0}
              onClick={() => void handleSave(true)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              Publish to Open World
            </button>
          </div>
        </div>

        <div ref={canvasHostRef} className="w-full overflow-hidden rounded-lg border border-white/10" />
      </div>

      {/* Controls Grid: AI Smart Builder + Selected Asset Inspector */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* AI Smart World Builder */}
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4 space-y-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            Smart World Builder & Natural Distribution
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-[11px] text-zinc-400">
              Placement Mode
              <select
                value={distConfig.mode}
                onChange={(e) =>
                  setDistConfig((c) => ({ ...c, mode: e.target.value as WorldBuilderMode }))
                }
                className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white"
              >
                <option value="automatic">Automatic (All Zones)</option>
                <option value="roadside-only">Roadside Only</option>
                <option value="nature-only">Nature / Forest Only</option>
                <option value="manual">Manual Only</option>
              </select>
            </label>
            <label className="text-[11px] text-zinc-400">
              Seed (consistent restarts)
              <input
                type="number"
                value={distConfig.seed}
                onChange={(e) =>
                  setDistConfig((c) => ({ ...c, seed: Math.max(1, Number(e.target.value) || 2027) }))
                }
                className="mt-1 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1.5 text-xs text-white"
              />
            </label>
            <label className="text-[11px] text-zinc-400">
              Density: {distConfig.density.toFixed(1)}x
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.1}
                value={distConfig.density}
                onChange={(e) => setDistConfig((c) => ({ ...c, density: Number(e.target.value) }))}
                className="mt-1 w-full"
              />
            </label>
            <label className="text-[11px] text-zinc-400">
              Anti-Repetition Dist: {distConfig.minSameModelDist}m
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={distConfig.minSameModelDist}
                onChange={(e) =>
                  setDistConfig((c) => ({ ...c, minSameModelDist: Number(e.target.value) }))
                }
                className="mt-1 w-full"
              />
            </label>
            <label className="text-[11px] text-zinc-400">
              Min Spacing: {distConfig.minSpacing}m
              <input
                type="range"
                min={4}
                max={40}
                step={1}
                value={distConfig.minSpacing}
                onChange={(e) => setDistConfig((c) => ({ ...c, minSpacing: Number(e.target.value) }))}
                className="mt-1 w-full"
              />
            </label>
            <label className="text-[11px] text-zinc-400">
              Road Clearance: {distConfig.roadClearance}m
              <input
                type="range"
                min={2}
                max={25}
                step={1}
                value={distConfig.roadClearance}
                onChange={(e) =>
                  setDistConfig((c) => ({ ...c, roadClearance: Number(e.target.value) }))
                }
                className="mt-1 w-full"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-zinc-300">
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={distConfig.enableResidential} onChange={(e) => setDistConfig((c) => ({ ...c, enableResidential: e.target.checked }))} />
              Residential
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={distConfig.enableCommercial} onChange={(e) => setDistConfig((c) => ({ ...c, enableCommercial: e.target.checked }))} />
              Commercial
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={distConfig.enableRoadside} onChange={(e) => setDistConfig((c) => ({ ...c, enableRoadside: e.target.checked }))} />
              Roadside
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={distConfig.enableForest} onChange={(e) => setDistConfig((c) => ({ ...c, enableForest: e.target.checked }))} />
              Forest
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="checkbox" checked={distConfig.enableNature} onChange={(e) => setDistConfig((c) => ({ ...c, enableNature: e.target.checked }))} />
              Nature
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleSmartGenerate}
              className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Generate Road-Safe Layout
            </button>
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) handleAddSingle(e.target.value);
                e.target.value = '';
              }}
              className="rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">+ Place Single Asset...</option>
              {propsList.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.kind}] {p.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => commitPlacements(placements.filter((p) => p.locked))}
              className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/20"
            >
              Clear Unlocked
            </button>
          </div>
        </div>

        {/* Selected Asset Inspector */}
        <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Selected Object Inspector
          </h4>
          {!selected ? (
            <p className="mt-3 text-xs text-zinc-500">
              Click any placed object in the 3D viewport above to move, rotate, scale, duplicate, toggle collision, or delete it.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">{selected.assetName}</div>
                  <div className="text-[10px] text-zinc-400">
                    {selected.assetKind} • zone: {selected.zone} • {selected.source}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={handleDuplicate}
                    className="rounded border border-white/15 p-1.5 text-zinc-300 hover:bg-white/10"
                    title="Duplicate"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={handleDeleteSelected}
                    className="rounded border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="text-[10px] text-zinc-400">
                  X (m)
                  <input type="number" value={selected.x} onChange={(e) => updateSelected({ x: Number(e.target.value) })} className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white" />
                </label>
                <label className="text-[10px] text-zinc-400">
                  Z (m)
                  <input type="number" value={selected.z} onChange={(e) => updateSelected({ z: Number(e.target.value) })} className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white" />
                </label>
                <label className="text-[10px] text-zinc-400">
                  Rot Y (deg)
                  <input
                    type="number"
                    value={Math.round((selected.rotationY * 180) / Math.PI)}
                    onChange={(e) =>
                      updateSelected({ rotationY: ((Number(e.target.value) || 0) * Math.PI) / 180 })
                    }
                    className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                  />
                </label>
                <label className="text-[10px] text-zinc-400">
                  Scale
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={8}
                    value={selected.scale}
                    onChange={(e) =>
                      updateSelected({ scale: Math.max(0.1, Math.min(8, Number(e.target.value) || 1)) })
                    }
                    className="mt-0.5 w-full rounded border border-white/15 bg-zinc-950 px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={selected.collisionEnabled}
                    onChange={(e) => updateSelected({ collisionEnabled: e.target.checked })}
                  />
                  Collision Enabled
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={selected.locked === true}
                    onChange={(e) => updateSelected({ locked: e.target.checked })}
                  />
                  Lock Position
                </label>
              </div>
              {selectedClearance && (
                <div
                  className={`rounded border px-2.5 py-1.5 text-[11px] ${
                    selectedClearance.safe
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-red-500/40 bg-red-500/15 text-red-200'
                  }`}
                >
                  {selectedClearance.safe
                    ? `Road clearance OK (+${selectedClearance.marginMeters.toFixed(1)}m margin)`
                    : `VIOLATION: Overlaps ${selectedClearance.violatedCorridorLabel} (${selectedClearance.marginMeters.toFixed(1)}m)`}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Layout Backups & Restore */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
            <Archive className="h-3.5 w-3.5 text-amber-400" />
            World Layout Snapshots
          </h4>
          <div className="flex items-center gap-2">
            <input
              value={backupLabel}
              onChange={(e) => setBackupLabel(e.target.value)}
              placeholder="Snapshot label..."
              className="rounded border border-white/15 bg-zinc-950 px-2.5 py-1 text-xs text-white"
            />
            <button
              disabled={busy}
              onClick={() => void handleCreateBackup()}
              className="rounded bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
            >
              Backup Now
            </button>
          </div>
        </div>
        {worldLayoutBackups.length > 0 && (
          <div className="mt-2 space-y-1">
            {worldLayoutBackups.slice(0, 6).map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded border border-white/10 bg-black/30 px-3 py-1.5 text-[11px]">
                <span className="text-zinc-200">
                  {b.label} • <span className="text-zinc-400">{b.placementCount} objects • {new Date(b.createdAt).toLocaleString()}</span>
                </span>
                <button
                  disabled={busy}
                  onClick={() => void handleRestoreBackup(b.id)}
                  className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-zinc-200 hover:bg-white/10"
                >
                  <RotateCcw className="h-3 w-3" /> Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

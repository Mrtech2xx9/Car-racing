export type ToolCategoryId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export type ToolKind = 'npm' | 'browser' | 'desktop' | 'asset_source';

export type ToolIntegrationStatus =
  | 'not_evaluated'
  | 'evaluated'
  | 'compatible'
  | 'installed'
  | 'integrated'
  | 'tested'
  | 'rejected';

export interface ToolEvaluationEntry {
  id: number;
  name: string;
  category: ToolCategoryId;
  categoryLabel: string;
  pkg?: string;
  kind: ToolKind;
  purpose: string;
  connection: string;
  apiFree: boolean;
  compatible: boolean;
  status: ToolIntegrationStatus;
  modulePath?: string;
  reason: string;
}

export const TOOL_CATEGORIES: Record<ToolCategoryId, string> = {
  A: '3D Engine & Rendering',
  B: 'Model Import & Optimization',
  C: 'Shader & Procedural Graphics',
  D: 'Physics & Vehicle Systems',
  E: 'Audio, Storage & Core Utils',
  F: '3D Creation Desktop Software',
  G: 'Realistic Asset Sources',
  H: 'Testing, Dev & Quality Control',
};

export const STATUS_LABELS: Record<ToolIntegrationStatus, string> = {
  not_evaluated: 'Not Evaluated',
  evaluated: 'Evaluated',
  compatible: 'Compatible',
  installed: 'Installed',
  integrated: 'Integrated',
  tested: 'Tested',
  rejected: 'Rejected',
};

/**
 * Honest, verified evaluation of all 100 tools for DRAVYRON RACING.
 * Never marks a tool as integrated/tested unless it is actually wired into the codebase and verified.
 */
export const HUNDRED_TOOLS_REGISTRY: ToolEvaluationEntry[] = [
  // A. 3D ENGINE AND RENDERING TOOLS (1-25)
  {
    id: 1, name: 'Three.js', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'three', kind: 'npm',
    purpose: 'Primary 3D rendering engine for cars, tracks, environments, PBR materials, and lighting.',
    connection: 'Existing core dependency (three ^0.188.0)', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/sceneEngine.ts',
    reason: 'Active primary renderer with WebGL2, ACES Filmic tone mapping, PMREM HDR reflections, RectAreaLight studio softboxes, InstancedMesh forests, and PCFSoft shadows.',
  },
  {
    id: 2, name: 'React Three Fiber', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@react-three/fiber', kind: 'npm',
    purpose: 'React renderer wrapper for Three.js.',
    connection: 'Not installed (engine rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Imperative Three.js RacingSceneEngine already manages fixed-timestep physics, zero-GC loops, and WebGL lifecycle cleanly; wrapping in R3F adds unnecessary migration risk and React reconciliation overhead.',
  },
  {
    id: 3, name: 'Drei', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@react-three/drei', kind: 'npm',
    purpose: 'Helper components for React Three Fiber.',
    connection: 'Requires React Three Fiber', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Depends on @react-three/fiber, which is not used by the imperative RacingSceneEngine.',
  },
  {
    id: 4, name: 'Three.js Standard Utilities', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'three-stdlib', kind: 'npm',
    purpose: 'Community port of Three.js addons.',
    connection: 'Superseded by three/addons/*', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Duplicates built-in three/addons/* bundled directly with three@0.188.0 and risks version skew.',
  },
  {
    id: 5, name: 'React Three Postprocessing', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@react-three/postprocessing', kind: 'npm',
    purpose: 'Post-processing wrapper for React Three Fiber.',
    connection: 'Requires React Three Fiber', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Depends on @react-three/fiber; game uses native Three.js EffectComposer pipeline in src/game/postFx.ts.',
  },
  {
    id: 6, name: 'Postprocessing', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'postprocessing', kind: 'npm',
    purpose: 'pmndrs post-processing composer and effects.',
    connection: 'Evaluated against existing EffectComposer', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Existing src/game/postFx.ts already provides ACES Filmic grading, UnrealBloomPass, cavity AO, speed radial motion blur, and FXAA; adding a second composer duplicates functionality and inflates bundle size.',
  },
  {
    id: 7, name: 'Camera Controls', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'camera-controls', kind: 'npm',
    purpose: 'Damped orbit camera controller.',
    connection: 'Evaluated against custom RacingSceneEngine camera', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Compatible, though RacingSceneEngine already implements custom damped chase, hood, cockpit, anti-clip raycast, and showroom orbit cameras.',
  },
  {
    id: 8, name: 'GSAP', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'gsap', kind: 'npm',
    purpose: 'Smooth cinematic camera FOV, exposure, and showroom transitions.',
    connection: 'npm install gsap', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Installed and wired for smooth camera preset FOV transitions and exposure grading tweens with clean cancellation on unmount.',
  },
  {
    id: 9, name: 'Tween.js', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@tweenjs/tween.js', kind: 'npm',
    purpose: 'Lightweight animation tweening library.',
    connection: 'Superseded by GSAP', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Duplicates GSAP (#8), which is already installed and integrated for cinematic transitions.',
  },
  {
    id: 10, name: 'Stats.js', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'stats.js', kind: 'npm',
    purpose: 'Real-time FPS, frame-time (MS), and JS heap memory (MB) monitor.',
    connection: 'npm install stats.js', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Integrated inside PerformanceManager and toggleable from the Admin Panel (off by default to keep racing viewport clean).',
  },
  {
    id: 11, name: 'Spector.js', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@spectorjs/spector', kind: 'npm',
    purpose: 'WebGL draw call & shader debugger.',
    connection: 'Optional developer debugging tool', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Not bundled into production runtime to avoid WebGL call overhead; use via browser extension during manual GPU profiling.',
  },
  {
    id: 12, name: 'Regl', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'regl', kind: 'npm',
    purpose: 'Functional raw WebGL library.',
    connection: 'Not installed (competing renderer rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Competing WebGL abstraction; Three.js r188 is the selected primary engine.',
  },
  {
    id: 13, name: 'OGL', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'ogl', kind: 'npm',
    purpose: 'Minimal WebGL rendering library.',
    connection: 'Not installed (competing renderer rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Competing lightweight renderer; Three.js r188 is already primary.',
  },
  {
    id: 14, name: 'A-Frame', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'aframe', kind: 'npm',
    purpose: 'WebXR entity-component 3D framework.',
    connection: 'Not installed (competing renderer rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Competing HTML-based VR engine unsuitable for high-speed custom racing physics.',
  },
  {
    id: 15, name: 'PlayCanvas Engine', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'playcanvas', kind: 'npm',
    purpose: 'Alternative full 3D game engine.',
    connection: 'Not installed (competing renderer rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Would require rewriting the entire game engine, discarding working tracks, physics, and GLB showroom.',
  },
  {
    id: 16, name: 'Babylon.js Core', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/core', kind: 'npm',
    purpose: 'Alternative full 3D engine.',
    connection: 'Not installed (competing renderer rule)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Per engine rule, Three.js is preserved as the single primary renderer to avoid competing engines and massive bundle bloat.',
  },
  {
    id: 17, name: 'Babylon.js Loaders', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/loaders', kind: 'npm',
    purpose: 'Babylon.js asset loaders.',
    connection: 'Requires Babylon.js Core', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Unused without Babylon.js; Three.js GLTFLoader + MeshoptDecoder handles GLB/GLTF loading.',
  },
  {
    id: 18, name: 'Babylon.js Materials', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/materials', kind: 'npm',
    purpose: 'Babylon.js material library.',
    connection: 'Requires Babylon.js Core', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Unused without Babylon.js; Three.js MeshPhysicalMaterial + custom GLSL onBeforeCompile handles PBR paint & wet asphalt.',
  },
  {
    id: 19, name: 'Babylon.js GUI', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/gui', kind: 'npm',
    purpose: 'Babylon.js 3D GUI system.',
    connection: 'Requires Babylon.js Core', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'React 19 + Tailwind CSS v4 powers the game HUD and Admin Panel.',
  },
  {
    id: 20, name: 'Babylon.js Inspector', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/inspector', kind: 'npm',
    purpose: 'Babylon.js scene inspector.',
    connection: 'Requires Babylon.js Core', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Unused without Babylon.js; Admin Panel + GLB Inspector provide scene & asset inspection.',
  },
  {
    id: 21, name: 'Babylon.js Serializers', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@babylonjs/serializers', kind: 'npm',
    purpose: 'Babylon.js exporter/serializer.',
    connection: 'Requires Babylon.js Core', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Unused without Babylon.js; @gltf-transform/core handles GLB binary serialization.',
  },
  {
    id: 22, name: 'Threlte', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: '@threlte/core', kind: 'npm',
    purpose: 'Svelte wrapper for Three.js.',
    connection: 'Incompatible framework (Svelte)', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Project uses React 19, not Svelte.',
  },
  {
    id: 23, name: 'PixiJS', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'pixi.js', kind: 'npm',
    purpose: '2D WebGL rendering engine for HUDs.',
    connection: 'Not installed (duplicates DOM/SVG HUD)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Adding a second WebGL context for 2D UI hurts mobile GPU performance; existing React/SVG HUD is crisp and zero-overhead.',
  },
  {
    id: 24, name: 'Vite', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'vite', kind: 'npm',
    purpose: 'Modern dev server & production bundler.',
    connection: 'Existing dev/build tool (vite ^8.3.0)', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'vite.config.ts',
    reason: 'Actively builds and serves DRAVYRON RACING in dev middleware and production bundles.',
  },
  {
    id: 25, name: 'TypeScript', category: 'A', categoryLabel: TOOL_CATEGORIES.A, pkg: 'typescript', kind: 'npm',
    purpose: 'Static type checking across engine, server, and UI.',
    connection: 'Existing toolchain (typescript ^7.0.2)', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'tsconfig.json',
    reason: 'Verified via tsc --noEmit across the entire codebase.',
  },

  // B. MODEL IMPORT AND OPTIMIZATION TOOLS (26-41)
  {
    id: 26, name: 'gl-matrix', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'gl-matrix', kind: 'npm',
    purpose: 'High-performance Float32Array vector/matrix math.',
    connection: 'npm install gl-matrix', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Integrated for allocation-free spatial math helpers alongside Three.js module-scope vectors.',
  },
  {
    id: 27, name: 'three-mesh-bvh', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'three-mesh-bvh', kind: 'npm',
    purpose: 'BVH spatial acceleration for ultra-fast mesh raycasting on GLB tracks.',
    connection: 'npm install three-mesh-bvh', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Wired to BufferGeometry.prototype.computeBoundsTree & acceleratedRaycast; enabled on loaded GLB map geometry in sceneEngine.ts.',
  },
  {
    id: 28, name: 'glTF Transform Core', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@gltf-transform/core', kind: 'npm',
    purpose: 'Local binary GLB/GLTF reading, inspection, and serialization.',
    connection: 'npm install @gltf-transform/core', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Powers the real in-browser GLB Inspector & Optimizer wired into the Admin Panel.',
  },
  {
    id: 29, name: 'glTF Transform Extensions', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@gltf-transform/extensions', kind: 'npm',
    purpose: 'Full khr/ext glTF extension registry for GLB inspection.',
    connection: 'npm install @gltf-transform/extensions', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Registered on WebIO in GLBImportManager so cars with clearcoat, transmission, sheen, and meshopt extensions inspect cleanly.',
  },
  {
    id: 30, name: 'glTF Transform Functions', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@gltf-transform/functions', kind: 'npm',
    purpose: 'Deduplicate, prune, weld, and optimize GLB assets.',
    connection: 'npm install @gltf-transform/functions', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Connected in AssetOptimizationManager.optimizeGlbBuffer() to optimize uploaded GLB cars locally without cloud APIs.',
  },
  {
    id: 31, name: 'glTF Transform CLI', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@gltf-transform/cli', kind: 'npm',
    purpose: 'Offline command-line batch GLB optimizer.',
    connection: 'Manual dev CLI (npx @gltf-transform/cli)', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Optional CLI for offline asset prep; runtime browser optimization uses @gltf-transform/core + functions directly.',
  },
  {
    id: 32, name: 'Meshoptimizer', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'meshoptimizer', kind: 'npm',
    purpose: 'Fast WebAssembly meshopt GLB decompression.',
    connection: 'npm install meshoptimizer', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/carModel.ts',
    reason: 'MeshoptDecoder wired directly into GLTFLoader so meshopt-compressed GLB cars decode locally with zero external CDN.',
  },
  {
    id: 33, name: 'Draco 3D', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'draco3d', kind: 'npm',
    purpose: 'Geometry compression & decompression.',
    connection: 'Existing Three.js DRACOLoader in carModel.ts', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Three.js DRACOLoader is wired in carModel.ts & sceneEngine.ts; kept note to host local WASM decoder in /public/assets/ for strict offline Draco files.',
  },
  {
    id: 34, name: 'Loaders.gl Core', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@loaders.gl/core', kind: 'npm',
    purpose: 'Alternative loader framework.',
    connection: 'Not installed (duplicates Three.js loaders)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Duplicates native Three.js GLTFLoader/OBJLoader/STLLoader already integrated.',
  },
  {
    id: 35, name: 'Loaders.gl GLTF', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@loaders.gl/gltf', kind: 'npm',
    purpose: 'Alternative GLTF loader.',
    connection: 'Not installed (duplicates GLTFLoader)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Duplicates Three.js GLTFLoader + @gltf-transform/core.',
  },
  {
    id: 36, name: 'Loaders.gl Draco', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@loaders.gl/draco', kind: 'npm',
    purpose: 'Alternative Draco decoder wrapper.',
    connection: 'Not installed (duplicates DRACOLoader)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Duplicates Three.js DRACOLoader.',
  },
  {
    id: 37, name: 'Loaders.gl Textures', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: '@loaders.gl/textures', kind: 'npm',
    purpose: 'Compressed texture loader wrapper.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Not needed yet; all current PBR textures are procedural CanvasTextures with anisotropy and embedded GLB textures.',
  },
  {
    id: 38, name: 'KTX-Parse', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'ktx-parse', kind: 'npm',
    purpose: 'KTX2 container parser.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Available via @gltf-transform/extensions and Three.js KTX2Loader if KTX2 textures are later added to /public/assets/textures/.',
  },
  {
    id: 39, name: 'Basis Universal', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'basis_universal', kind: 'npm',
    purpose: 'GPU supercompressed texture transcoder.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Large WASM transcoder not needed until local .ktx2 texture packs are imported.',
  },
  {
    id: 40, name: 'Sharp', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'sharp', kind: 'npm',
    purpose: 'Native Node.js image resizing & WebP conversion.',
    connection: 'Dev-only native addon skipped', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Native C++ binary addon avoided in lightweight container runtime; textures are generated procedurally on Canvas or shipped pre-sized.',
  },
  {
    id: 41, name: 'Jimp', category: 'B', categoryLabel: TOOL_CATEGORIES.B, pkg: 'jimp', kind: 'npm',
    purpose: 'Pure-JS image manipulation.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Not needed in runtime bundle; browser HTML5 Canvas already handles dynamic texture/plate/atlas generation at zero extra cost.',
  },

  // C. SHADER AND PROCEDURAL GRAPHICS TOOLS (42-50)
  {
    id: 42, name: 'glslify', category: 'C', categoryLabel: TOOL_CATEGORIES.C, pkg: 'glslify', kind: 'npm',
    purpose: 'Modular GLSL #pragma importer.',
    connection: 'Not installed (ES template GLSL used)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Game shaders in wetRoadShader.ts, smokeSystem.ts, volumetricLighting.ts, and postFx.ts use zero-build ES template GLSL cleanly with Vite 8.',
  },
  {
    id: 43, name: 'glsl-noise', category: 'C', categoryLabel: TOOL_CATEGORIES.C, pkg: 'glsl-noise', kind: 'npm',
    purpose: 'GLSL procedural noise snippets.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Existing custom GLSL shaders already embed tuned fBM/value noise directly for zero compile-step overhead.',
  },
  {
    id: 44, name: 'simplex-noise', category: 'C', categoryLabel: TOOL_CATEGORIES.C, pkg: 'simplex-noise', kind: 'npm',
    purpose: 'Deterministic 2D/3D Simplex noise for realistic terrain, cracks, and surface wear.',
    connection: 'npm install simplex-noise', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Integrated via createSimplexSampler() and wired into procedural asphalt, terrain biome, and showroom concrete floor PBR synthesis in textures.ts.',
  },
  {
    id: 45, name: 'glslang', category: 'C', categoryLabel: TOOL_CATEGORIES.C, pkg: '@webgpu/glslang', kind: 'npm',
    purpose: 'GLSL-to-SPIR-V compiler for raw WebGPU.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Huge WASM binary not needed while Three.js WebGL2 renderer is primary.',
  },
  {
    id: 46, name: 'WebGL', category: 'C', categoryLabel: TOOL_CATEGORIES.C, kind: 'browser',
    purpose: 'Native hardware-accelerated 3D rendering API.',
    connection: 'Native browser API', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/sceneEngine.ts',
    reason: 'Active hardware WebGL2 context with software-WebGL detection guard and dynamic quality adaptation.',
  },
  {
    id: 47, name: 'WebGPU', category: 'C', categoryLabel: TOOL_CATEGORIES.C, kind: 'browser',
    purpose: 'Next-gen GPU rendering & compute API.',
    connection: 'Native browser API probe', apiFree: true, compatible: true,
    status: 'integrated', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Probed safely via navigator.gpu in GraphicsCapabilitiesManager; WebGL2 remains primary for universal browser & mobile support.',
  },
  {
    id: 48, name: 'Web Workers', category: 'C', categoryLabel: TOOL_CATEGORIES.C, kind: 'browser',
    purpose: 'Off-main-thread processing.',
    connection: 'Native browser API probe', apiFree: true, compatible: true,
    status: 'integrated', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Capability detected and ready for heavy asset/track parsing.',
  },
  {
    id: 49, name: 'OffscreenCanvas', category: 'C', categoryLabel: TOOL_CATEGORIES.C, kind: 'browser',
    purpose: 'Off-main-thread 2D/WebGL canvas rendering.',
    connection: 'Native browser API probe', apiFree: true, compatible: true,
    status: 'integrated', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Capability probed live in GraphicsCapabilitiesManager diagnostics.',
  },
  {
    id: 50, name: 'WebCodecs', category: 'C', categoryLabel: TOOL_CATEGORIES.C, kind: 'browser',
    purpose: 'Low-level hardware video/image decoding.',
    connection: 'Native browser API probe', apiFree: true, compatible: true,
    status: 'integrated', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Capability probed live in GraphicsCapabilitiesManager diagnostics.',
  },

  // D. PHYSICS AND VEHICLE SYSTEM TOOLS (51-57)
  {
    id: 51, name: 'Rapier 3D', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: '@dimforge/rapier3d', kind: 'npm',
    purpose: 'Rust/WASM rigid-body physics engine.',
    connection: 'Evaluated (single physics engine rule)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Existing custom VehiclePhysics (src/game/physics.ts) is tuned for deterministic racing feel, aquaplaning, ABS/TCS, drift banking, and zero-WASM instant boot; running competing physics is explicitly disallowed.',
  },
  {
    id: 52, name: 'Rapier 3D Compat', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: '@dimforge/rapier3d-compat', kind: 'npm',
    purpose: 'WASM-inlined Rapier build.',
    connection: 'Evaluated (single physics engine rule)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Preserved custom deterministic VehiclePhysics engine in src/game/physics.ts.',
  },
  {
    id: 53, name: 'React Three Rapier', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: '@react-three/rapier', kind: 'npm',
    purpose: 'Rapier wrapper for React Three Fiber.',
    connection: 'Requires React Three Fiber', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Requires @react-three/fiber, which is not used.',
  },
  {
    id: 54, name: 'Cannon-es', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: 'cannon-es', kind: 'npm',
    purpose: 'Pure-JS rigid-body physics engine.',
    connection: 'Evaluated (single physics engine rule)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Would compete with existing tuned VehiclePhysics engine.',
  },
  {
    id: 55, name: 'Ammo.js', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: 'ammo.js', kind: 'npm',
    purpose: 'Emscripten Bullet physics port.',
    connection: 'Evaluated (single physics engine rule)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Heavy WASM port (~2 MB) duplicating existing VehiclePhysics engine.',
  },
  {
    id: 56, name: 'Jolt Physics', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: '@jolt-physics/wasm', kind: 'npm',
    purpose: 'AAA WASM rigid-body physics engine.',
    connection: 'Evaluated (single physics engine rule)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'High migration risk & large WASM binary; custom VehiclePhysics preserved.',
  },
  {
    id: 57, name: 'React Three Cannon', category: 'D', categoryLabel: TOOL_CATEGORIES.D, pkg: '@react-three/cannon', kind: 'npm',
    purpose: 'Cannon wrapper for React Three Fiber.',
    connection: 'Requires React Three Fiber', apiFree: true, compatible: false,
    status: 'rejected',
    reason: 'Requires @react-three/fiber.',
  },

  // E. AUDIO AND INTERACTION TOOLS (58-70)
  {
    id: 58, name: 'Howler.js', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'howler', kind: 'npm',
    purpose: 'Local audio file playback alongside procedural Web Audio engine.',
    connection: 'npm install howler', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/audio.ts',
    reason: 'Integrated inside RacingAudioEngine with synced master volume and playLocalClip() for offline files in /public/assets/audio/.',
  },
  {
    id: 59, name: 'Tone.js', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'tone', kind: 'npm',
    purpose: 'High-level Web Audio synthesis framework.',
    connection: 'Not installed (duplicates custom audio synth)', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'RacingAudioEngine already synthesizes multi-harmonic engine, turbo whine, skid, spray, wind, rain, NOS, and horn via native Web Audio API.',
  },
  {
    id: 60, name: 'IndexedDB Keyval', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'idb-keyval', kind: 'npm',
    purpose: 'Lightweight async IndexedDB key-value cache.',
    connection: 'npm install idb-keyval', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Used to cache GLB inspection history & graphics diagnostics offline without touching existing real-drive-racing-db car blobs.',
  },
  {
    id: 61, name: 'LocalForage', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'localforage', kind: 'npm',
    purpose: 'Multi-backend offline storage wrapper.',
    connection: 'Superseded by idb-keyval', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Duplicates idb-keyval (#60) with a heavier legacy polyfill bundle.',
  },
  {
    id: 62, name: 'Dexie.js', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'dexie', kind: 'npm',
    purpose: 'IndexedDB ORM/query wrapper.',
    connection: 'Superseded by idb-keyval + native IndexedDB', apiFree: true, compatible: true,
    status: 'rejected',
    reason: 'Overkill for current key-value diagnostics; existing native localCarStore.ts works cleanly.',
  },
  {
    id: 63, name: 'Zod', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'zod', kind: 'npm',
    purpose: 'Runtime schema validation for graphics settings and imported GLB specs.',
    connection: 'npm install zod', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Validates graphics settings patches and GLB inspection payloads safely at runtime.',
  },
  {
    id: 64, name: 'Zustand', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'zustand', kind: 'npm',
    purpose: 'Lightweight React state store.',
    connection: 'Not installed (preserve working state)', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Existing React state + refs in App.tsx work smoothly without causing WebGL tears; migrating risks regressions.',
  },
  {
    id: 65, name: 'XState', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'xstate', kind: 'npm',
    purpose: 'Finite state machine library.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Current tab/race/countdown state flow is simple and deterministic; XState adds unnecessary complexity.',
  },
  {
    id: 66, name: 'Comlink', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'comlink', kind: 'npm',
    purpose: 'RPC wrapper for Web Workers.',
    connection: 'Not installed', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Ready to adopt if heavy background GLB optimization is moved into a dedicated Web Worker later.',
  },
  {
    id: 67, name: 'p-limit', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'p-limit', kind: 'npm',
    purpose: 'Concurrency limiter for bulk GLB inspection & optimization.',
    connection: 'npm install p-limit', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Throttles bulk GLB validation/optimization to 2 concurrent tasks so bulk imports never freeze the browser.',
  },
  {
    id: 68, name: 'lru-cache', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: 'lru-cache', kind: 'npm',
    purpose: 'Bounded memory LRU cache for GLB inspection reports & metadata.',
    connection: 'npm install lru-cache', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Caps cached asset reports to prevent unbounded RAM growth during large bulk car imports.',
  },
  {
    id: 69, name: 'Orbitron Font', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: '@fontsource/orbitron', kind: 'npm',
    purpose: 'Self-hosted offline racing display font.',
    connection: 'npm install @fontsource/orbitron', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/main.tsx',
    reason: 'Bundled locally via @fontsource/orbitron so racing display headings work 100% offline with zero external font API.',
  },
  {
    id: 70, name: 'Roboto Font', category: 'E', categoryLabel: TOOL_CATEGORIES.E, pkg: '@fontsource/roboto', kind: 'npm',
    purpose: 'Self-hosted offline readable UI font.',
    connection: 'npm install @fontsource/roboto', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/main.tsx',
    reason: 'Bundled locally via @fontsource/roboto for crisp offline UI typography.',
  },

  // F. 3D CREATION AND ASSET DEVELOPMENT SOFTWARE (71-80)
  {
    id: 71, name: 'Blender', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: '3D modeling, rigging, UV unwrapping, and GLB/GLTF export.',
    connection: 'Export GLB/GLTF -> /public/assets/cars/ or Admin GLB Manager', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Workflow supported via GLB/GLTF importer, wheel auto-detector, and Admin GLB Inspector.',
  },
  {
    id: 72, name: 'ArmorPaint', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: '3D PBR texture painting for realistic car paint & wear.',
    connection: 'Export PBR maps -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Embed PBR maps in GLB or place in /public/assets/textures/.',
  },
  {
    id: 73, name: 'Material Maker', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Procedural PBR asphalt, concrete, and rock material generator.',
    connection: 'Export PBR maps -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Compatible with Three.js MeshStandardMaterial & MeshPhysicalMaterial maps.',
  },
  {
    id: 74, name: 'GIMP', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Texture editing, livery artwork, and normal/roughness tweaks.',
    connection: 'Export PNG/JPG/WebP -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Ready for local texture authoring.',
  },
  {
    id: 75, name: 'Krita', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Digital painting for custom liveries and decals.',
    connection: 'Export PNG/WebP -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Ready for local livery/banner art.',
  },
  {
    id: 76, name: 'Inkscape', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Vector graphics for track signs, HUD icons, and decals.',
    connection: 'Export SVG/PNG -> /public/assets/environment/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Ready for crisp vector logos and road signage.',
  },
  {
    id: 77, name: 'Audacity', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Audio editing and loop trimming for engine/tire SFX.',
    connection: 'Export OGG/MP3/WAV -> /public/assets/audio/ (played via Howler.js)', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Local clips play natively through Howler.js in RacingAudioEngine.',
  },
  {
    id: 78, name: 'MeshLab', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Mesh inspection, normal repair, and decimation.',
    connection: 'Export cleaned GLB/OBJ -> Admin GLB Manager', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Ideal pre-import cleanup before Admin GLB validation.',
  },
  {
    id: 79, name: 'Instant Meshes', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Automatic quad/tri retopology for high-poly vehicles.',
    connection: 'Export optimized mesh -> Blender -> GLB', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Reduces poly count for smooth mobile FPS.',
  },
  {
    id: 80, name: 'Meshroom', category: 'F', categoryLabel: TOOL_CATEGORIES.F, kind: 'desktop',
    purpose: 'Photogrammetry 3D scanning of props and rocks.',
    connection: 'Export mesh -> /public/assets/environment/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Desktop app (not npm). Works via standard GLB import pipeline.',
  },

  // G. REALISTIC ASSET SOURCES (81-90)
  {
    id: 81, name: 'Poly Haven', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'CC0 HDRIs, PBR textures, and environment models.',
    connection: 'Download manually -> /public/assets/hdri/ & /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency. Local .hdr files supported by loadOptionalHdriSky() in postFx.ts.',
  },
  {
    id: 82, name: 'ambientCG', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'CC0 PBR asphalt, concrete, gravel, dirt, and bark textures.',
    connection: 'Download manually -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency. Local texture folder prepared.',
  },
  {
    id: 83, name: 'Kenney', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'CC0 supporting props, signs, cones, and UI assets.',
    connection: 'Download manually -> /public/assets/environment/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency. Local environment folder prepared.',
  },
  {
    id: 84, name: 'Quaternius', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'CC0 low/mid-poly trees, rocks, cars, and buildings.',
    connection: 'Download manually -> /public/assets/trees/ & /public/assets/cars/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency. Supported by existing Tree & Environment GLB Manager.',
  },
  {
    id: 85, name: 'OpenGameArt', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Community-licensed textures, 3D props, and audio.',
    connection: 'Download manually (verify license) -> /public/assets/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; verify individual asset license before shipping.',
  },
  {
    id: 86, name: 'Sketchfab', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Licensed GLB/GLTF vehicles and props.',
    connection: 'Download licensed GLB -> Admin GLB Manager', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; never scraped at runtime.',
  },
  {
    id: 87, name: 'CGTrader', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Legally acquired professional 3D car & track assets.',
    connection: 'Import local GLB/GLTF -> Admin GLB Manager', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; validated locally via gltf-validator before use.',
  },
  {
    id: 88, name: 'Fab', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Permitted 3D environment & game asset packs.',
    connection: 'Import local GLB/GLTF -> /public/assets/environment/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; local import workflow only.',
  },
  {
    id: 89, name: 'Wikimedia Commons', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Freely licensed reference photos and textures.',
    connection: 'Download manually -> /public/assets/textures/', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; verify CC/public domain license per file.',
  },
  {
    id: 90, name: 'Freesound', category: 'G', categoryLabel: TOOL_CATEGORIES.G, kind: 'asset_source',
    purpose: 'Licensed engine, tire screech, wind, and rain SFX.',
    connection: 'Download manually -> /public/assets/audio/ (played via Howler.js)', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Zero runtime dependency; local playback supported through Howler.js.',
  },

  // H. TESTING, DEVELOPMENT AND QUALITY CONTROL (91-100)
  {
    id: 91, name: 'Playwright', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'playwright', kind: 'npm',
    purpose: 'Automated headless browser E2E verification.',
    connection: 'Not installed (container uses external verification)', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'Large Chromium binary download avoided inside app package.json; unit tests run via Vitest.',
  },
  {
    id: 92, name: 'Vitest', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'vitest', kind: 'npm',
    purpose: 'Fast Vite-native unit testing suite.',
    connection: 'npm install vitest', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/integration.test.ts',
    reason: 'Installed and actively executes automated tests verifying tool registry, GLB optimizer, BVH, Simplex noise, Zod, LRU, p-limit, and gl-matrix.',
  },
  {
    id: 93, name: 'ESLint', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'eslint', kind: 'npm',
    purpose: 'JavaScript/TypeScript static lint analysis.',
    connection: 'Project uses tsc --noEmit via npm run lint', apiFree: true, compatible: true,
    status: 'evaluated',
    reason: 'TypeScript 7 strict checking runs via npm run lint; ESLint can be added later if stylistic rules are desired.',
  },
  {
    id: 94, name: 'Prettier', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'prettier', kind: 'npm',
    purpose: 'Opinionated code formatter.',
    connection: 'Optional dev tool', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Not required for runtime performance or rendering; kept out of app dependencies.',
  },
  {
    id: 95, name: 'Lighthouse', category: 'H', categoryLabel: TOOL_CATEGORIES.H, kind: 'browser',
    purpose: 'Performance, accessibility, and SEO auditing.',
    connection: 'Chrome DevTools -> Lighthouse tab', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'External browser auditing tool; pair with live web-vitals metrics in Admin Panel.',
  },
  {
    id: 96, name: 'Chrome DevTools', category: 'H', categoryLabel: TOOL_CATEGORIES.H, kind: 'browser',
    purpose: 'Console, Memory, Network, and GPU frame profiler.',
    connection: 'Built into Chromium browsers', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Available natively in desktop Chromium for deep profiling.',
  },
  {
    id: 97, name: 'WebGL Report', category: 'H', categoryLabel: TOOL_CATEGORIES.H, kind: 'browser',
    purpose: 'Inspect supported GPU extensions, texture caps, and renderer string.',
    connection: 'Integrated probe in GraphicsCapabilitiesManager', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Real-time GPU capability report (WebGL2, maxTextureSize, maxAnisotropy, renderer string, software GL check) shown directly in Admin Panel.',
  },
  {
    id: 98, name: 'glTF Validator', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'gltf-validator', kind: 'npm',
    purpose: 'Official Khronos structural validator for GLB/GLTF models.',
    connection: 'npm install gltf-validator', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/glbPipelineManager.ts',
    reason: 'Integrated inside GLBImportManager.validateGlbBuffer() and callable directly from the Admin Panel GLB Inspector.',
  },
  {
    id: 99, name: 'Vite Bundle Analyzer', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'rollup-plugin-visualizer', kind: 'npm',
    purpose: 'Visualize production chunk sizes and duplicate dependencies.',
    connection: 'Optional dev plugin', apiFree: true, compatible: true,
    status: 'compatible',
    reason: 'Not bundled into production; install temporarily as devDep when running bundle audits.',
  },
  {
    id: 100, name: 'Web Vitals', category: 'H', categoryLabel: TOOL_CATEGORIES.H, pkg: 'web-vitals', kind: 'npm',
    purpose: 'Real local Core Web Vitals measurement (CLS, INP, LCP, FCP, TTFB).',
    connection: 'npm install web-vitals', apiFree: true, compatible: true,
    status: 'tested', modulePath: 'src/game/graphicsManager.ts',
    reason: 'Wired locally inside PerformanceManager (zero cloud beacon) and surfaced in the Admin Panel.',
  },
];

export function computeToolRegistrySummary() {
  const counts: Record<ToolIntegrationStatus, number> = {
    not_evaluated: 0,
    evaluated: 0,
    compatible: 0,
    installed: 0,
    integrated: 0,
    tested: 0,
    rejected: 0,
  };
  for (const t of HUNDRED_TOOLS_REGISTRY) {
    counts[t.status] += 1;
  }
  return {
    total: HUNDRED_TOOLS_REGISTRY.length,
    counts,
    activeConnected: counts.tested + counts.integrated,
  };
}

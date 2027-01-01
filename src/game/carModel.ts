import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { CarCustomization, CarModelSpec, WheelMapping } from './types';
import type { ProceduralTextureSet } from './textures';
import {
  createHeadlightVolumetricCones,
  HeadlightVolumetricRig,
} from './volumetricLighting';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightBeam: THREE.SpotLight | null;
  availableNodeNames: string[];
  wheelMapping: WheelMapping;
  wheels: {
    flPivot: THREE.Group;
    frPivot: THREE.Group;
    flSpin: THREE.Mesh;
    frSpin: THREE.Mesh;
    rlSpin: THREE.Mesh;
    rrSpin: THREE.Mesh;
  };
  setColor: (hex: string) => void;
  setLights: (nightAmount: number, braking: boolean) => void;
  setWheelState: (
    steerAngle: number,
    wheelSpin: number,
    wheelTravel?: [number, number, number, number],
    tireLoad?: [number, number, number, number]
  ) => void;
  setCustomization: (custom: CarCustomization) => void;
  setDamage: (damagePct: number) => void;
  setVolumetricBeams?: (strength: number, fogOrDust: number, time: number, enabled: boolean) => void;
  setEnvMap?: (envMap: THREE.Texture | null) => void;
  applyWheelMapping: (mapping: WheelMapping) => void;
  updateTransform?: (yawOffsetDeg: number, scale: number) => void;
  dispose: () => void;
}

interface WheelRigEntry {
  node: THREE.Object3D;
  origParent: THREE.Object3D;
  origPos: THREE.Vector3;
  origQuat: THREE.Quaternion;
  origScale: THREE.Vector3;
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  isFront: boolean;
  slotIndex: 0 | 1 | 2 | 3;
  basePos: THREE.Vector3;
}

function attachSpoilerAndKit(bodyGroup: THREE.Group, textures?: ProceduralTextureSet | null) {
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x16181d,
    metalness: 0.35,
    roughness: textures?.carbonRoughnessMap ? 0.85 : 0.42,
    normalMap: textures?.carbonNormalMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures?.carbonRoughnessMap || null,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0xe11d2a,
    metalness: 0.65,
    roughness: 0.25,
    clearcoat: 1.0,
  });

  // GT Wing spoiler
  const gtWingGroup = new THREE.Group();
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.055, 0.38), carbonMat);
  wingBlade.position.set(0, 1.3, -2.02);
  wingBlade.rotation.x = 0.09;
  const sL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.22), carbonMat);
  sL.position.set(0.46, 1.05, -1.94);
  const sR = sL.clone();
  sR.position.x = -0.46;
  const eL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.44), accentMat);
  eL.position.set(1.02, 1.28, -2.02);
  const eR = eL.clone();
  eR.position.x = -1.02;
  gtWingGroup.add(wingBlade, sL, sR, eL, eR);
  gtWingGroup.visible = false;
  bodyGroup.add(gtWingGroup);

  // Ducktail lip spoiler
  const ducktailGroup = new THREE.Group();
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 0.22), carbonMat);
  lip.position.set(0, 0.94, -2.14);
  lip.rotation.x = -0.35;
  ducktailGroup.add(lip);
  ducktailGroup.visible = false;
  bodyGroup.add(ducktailGroup);

  // Street body kit (splitter + side skirts)
  const streetKitGroup = new THREE.Group();
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.05, 0.45), carbonMat);
  splitter.position.set(0, 0.18, 2.28);
  const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 2.6), carbonMat);
  skirtL.position.set(1.02, 0.19, 0);
  const skirtR = skirtL.clone();
  skirtR.position.x = -1.02;
  streetKitGroup.add(splitter, skirtL, skirtR);
  streetKitGroup.visible = false;
  bodyGroup.add(streetKitGroup);

  // Widebody kit (extended fenders + rear diffuser)
  const widebodyGroup = new THREE.Group();
  const flareGeo = new THREE.BoxGeometry(0.16, 0.36, 1.05);
  const fFL = new THREE.Mesh(flareGeo, accentMat);
  fFL.position.set(1.06, 0.56, 1.38);
  const fFR = fFL.clone();
  fFR.position.x = -1.06;
  const fRL = fFL.clone();
  fRL.position.set(1.1, 0.58, -1.36);
  const fRR = fRL.clone();
  fRR.position.x = -1.1;
  const wideSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.06, 0.55), carbonMat);
  wideSplitter.position.set(0, 0.16, 2.34);
  const wideDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.22), carbonMat);
  wideDiffuser.position.set(0, 0.24, -2.26);
  widebodyGroup.add(fFL, fFR, fRL, fRR, wideSplitter, wideDiffuser);
  widebodyGroup.visible = false;
  bodyGroup.add(widebodyGroup);

  return {
    gtWingGroup,
    ducktailGroup,
    streetKitGroup,
    widebodyGroup,
    accentMat,
    dispose: () => {
      carbonMat.dispose();
      accentMat.dispose();
    },
  };
}

export function createGtCarRig(
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isPlayer: boolean,
  isSoftwareGl: boolean,
  textures?: ProceduralTextureSet | null
): CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const paintMaterial = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      metalness: 0.78,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.035,
      reflectivity: 1.0,
      envMapIntensity: 2.2,
    })
  );

  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x16181d,
      metalness: 0.28,
      roughness: textures?.carbonRoughnessMap ? 0.86 : 0.46,
      normalMap: textures?.carbonNormalMap || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures?.carbonRoughnessMap || null,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      metalness: 0.2,
      roughness: 0.035,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.4,
    })
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: textures?.tireRoughnessMap ? 0.96 : 0.88,
      metalness: 0.04,
      normalMap: textures?.tireNormalMap || null,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures?.tireRoughnessMap || null,
    })
  );

  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.94,
      roughness: 0.14,
      envMapIntensity: 1.9,
    })
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.45,
      roughness: 0.35,
    })
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xffeacc,
      emissiveIntensity: 0.95,
      roughness: 0.06,
      toneMapped: false,
    })
  );

  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff241c,
      emissiveIntensity: 0.72,
      roughness: 0.12,
      toneMapped: false,
    })
  );

  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    })
  );
  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.7, 5.2)), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  const floor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.14, 4.46)), carbonMat);
  floor.position.set(0, 0.24, 0.02);
  floor.castShadow = !isSoftwareGl;
  bodyGroup.add(floor);

  const frontSplitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.08, 0.06, 0.56)), carbonMat);
  frontSplitter.position.set(0, 0.2, 2.24);
  bodyGroup.add(frontSplitter);

  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.22, 0.22);
  hullShape.lineTo(2.26, 0.22);
  hullShape.lineTo(2.24, 0.48);
  hullShape.lineTo(1.75, 0.72);
  hullShape.lineTo(0.85, 0.84);
  hullShape.lineTo(-1.35, 0.88);
  hullShape.lineTo(-2.16, 0.84);
  hullShape.lineTo(-2.24, 0.42);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.06,
      bevelSegments: 2,
    })
  );
  hullGeo.center();
  hullGeo.rotateY(-Math.PI / 2);

  const mainHull = new THREE.Mesh(hullGeo, paintMaterial);
  mainHull.position.set(0, 0.57, 0);
  mainHull.castShadow = !isSoftwareGl;
  mainHull.receiveShadow = true;
  bodyGroup.add(mainHull);

  const hoodVent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.05, 0.82)), carbonMat);
  hoodVent.position.set(0, 0.86, 1.18);
  hoodVent.rotation.x = 0.14;
  bodyGroup.add(hoodVent);

  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.12, 0);
  cabinShape.lineTo(0.95, 0);
  cabinShape.lineTo(0.32, 0.48);
  cabinShape.lineTo(-0.74, 0.5);
  cabinShape.closePath();

  const cabinGeo = trackGeo(
    new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.04,
      bevelSegments: 2,
    })
  );
  cabinGeo.center();
  cabinGeo.rotateY(-Math.PI / 2);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(0, 1.07, -0.18);
  cabin.castShadow = !isSoftwareGl;
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.16, 0.06, 0.92)), paintMaterial);
  roof.position.set(0, 1.32, -0.34);
  bodyGroup.add(roof);

  const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.16));
  const mL = new THREE.Mesh(mirrorGeo, carbonMat);
  mL.position.set(0.92, 0.98, 0.55);
  const mR = new THREE.Mesh(mirrorGeo, carbonMat);
  mR.position.set(-0.92, 0.98, 0.55);
  bodyGroup.add(mL, mR);

  const hlGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.1, 0.1));
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(0.68, 0.62, 2.2);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(-0.68, 0.62, 2.2);
  bodyGroup.add(hlL, hlR);

  const brakeBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.66, 0.08, 0.08)), brakeLightMat);
  brakeBar.position.set(0, 0.72, -2.23);
  bodyGroup.add(brakeBar);

  const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 0.22, 0.18)), carbonMat);
  diffuser.position.set(0, 0.3, -2.21);
  bodyGroup.add(diffuser);

  const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 12));
  pipeGeo.rotateX(Math.PI / 2);
  const pL = new THREE.Mesh(pipeGeo, rimMat);
  pL.position.set(0.38, 0.3, -2.28);
  const pR = new THREE.Mesh(pipeGeo, rimMat);
  pR.position.set(-0.38, 0.3, -2.28);
  bodyGroup.add(pL, pR);

  // Add customizable spoiler & body kits
  const kitParts = attachSpoilerAndKit(bodyGroup, textures);
  kitParts.gtWingGroup.visible = true;
  kitParts.accentMat.color.set(colorHex);

  let headlightBeam: THREE.SpotLight | null = null;
  if (isPlayer) {
    headlightBeam = new THREE.SpotLight(0xfff7e6, 0, 120, Math.PI / 5.2, 0.55, 1.25);
    headlightBeam.position.set(0, 0.85, 2.1);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, 24);
    bodyGroup.add(target);
    headlightBeam.target = target;
    bodyGroup.add(headlightBeam);
  }

  const tireGeo = trackGeo(new THREE.CylinderGeometry(0.35, 0.35, 0.29, 22));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 14));
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.045, 0.42));
  const calGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.18, 0.16));

  const rimHubs: THREE.Mesh[] = [];
  const makeWheel = (x: number, z: number, front: boolean) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.35, z);
    root.add(pivot);

    const spinMesh = new THREE.Mesh(tireGeo, tireMat);
    spinMesh.castShadow = !isSoftwareGl;
    const hub = new THREE.Mesh(rimGeo, rimMat);
    const spoke1 = new THREE.Mesh(spokeGeo, rimMat);
    const spoke2 = new THREE.Mesh(spokeGeo, rimMat);
    spoke2.rotation.x = Math.PI / 2;
    spinMesh.add(hub, spoke1, spoke2);
    rimHubs.push(hub);
    pivot.add(spinMesh);

    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(x > 0 ? -0.1 : 0.1, 0.06, front ? -0.14 : 0.14);
    pivot.add(caliper);

    return { pivot, spinMesh };
  };

  const wFL = makeWheel(0.95, 1.38, true);
  const wFR = makeWheel(-0.95, 1.38, true);
  const wRL = makeWheel(0.98, -1.36, false);
  const wRR = makeWheel(-0.98, -1.36, false);

  return {
    root,
    bodyGroup,
    paintMaterial,
    brakeLightMat,
    headlightMat,
    headlightBeam,
    availableNodeNames: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    wheelMapping: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_rl', rr: 'wheel_rr' },
    wheels: {
      flPivot: wFL.pivot,
      frPivot: wFR.pivot,
      flSpin: wFL.spinMesh,
      frSpin: wFR.spinMesh,
      rlSpin: wRL.spinMesh,
      rrSpin: wRR.spinMesh,
    },
    setColor: (hex: string) => {
      paintMaterial.color.set(hex);
      kitParts.accentMat.color.set(hex);
    },
    setLights: (nightAmount: number, braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 4.2 : 0.72 + nightAmount * 1.2;
      headlightMat.emissiveIntensity = 0.85 + nightAmount * 4.0;
      if (headlightBeam) {
        headlightBeam.intensity = nightAmount * 28;
      }
    },
    setWheelState: (
      steerAngle: number,
      wheelSpin: number,
      wheelTravel?: [number, number, number, number],
      tireLoad?: [number, number, number, number]
    ) => {
      wFL.pivot.rotation.y = steerAngle;
      wFR.pivot.rotation.y = steerAngle;
      wFL.spinMesh.rotation.x = wheelSpin;
      wFR.spinMesh.rotation.x = wheelSpin;
      wRL.spinMesh.rotation.x = wheelSpin;
      wRR.spinMesh.rotation.x = wheelSpin;
      if (wheelTravel) {
        wFL.pivot.position.y = 0.35 + wheelTravel[0];
        wFR.pivot.position.y = 0.35 + wheelTravel[1];
        wRL.pivot.position.y = 0.35 + wheelTravel[2];
        wRR.pivot.position.y = 0.35 + wheelTravel[3];
      }
      if (tireLoad) {
        const s0 = Math.max(0.94, Math.min(1.06, 1 - (tireLoad[0] - 1) * 0.08));
        const s1 = Math.max(0.94, Math.min(1.06, 1 - (tireLoad[1] - 1) * 0.08));
        const s2 = Math.max(0.94, Math.min(1.06, 1 - (tireLoad[2] - 1) * 0.08));
        const s3 = Math.max(0.94, Math.min(1.06, 1 - (tireLoad[3] - 1) * 0.08));
        wFL.spinMesh.scale.y = s0;
        wFR.spinMesh.scale.y = s1;
        wRL.spinMesh.scale.y = s2;
        wRR.spinMesh.scale.y = s3;
      }
    },
    setCustomization: (custom: CarCustomization) => {
      paintMaterial.color.set(custom.paintHex);
      kitParts.accentMat.color.set(custom.paintHex);
      kitParts.gtWingGroup.visible = custom.spoiler === 'gt_wing';
      kitParts.ducktailGroup.visible = custom.spoiler === 'ducktail';
      kitParts.streetKitGroup.visible = custom.bodyKit === 'street';
      kitParts.widebodyGroup.visible = custom.bodyKit === 'widebody';
      rimMat.color.set(custom.rimColor || '#cbd5e1');
      const ws = custom.wheelStyle === 'deep_dish' ? 1.18 : custom.wheelStyle === 'sport' ? 1.05 : 1.0;
      wFL.spinMesh.scale.set(ws, 1, 1);
      wFR.spinMesh.scale.set(ws, 1, 1);
      wRL.spinMesh.scale.set(ws, 1, 1);
      wRR.spinMesh.scale.set(ws, 1, 1);
    },
    setDamage: (damagePct: number) => {
      const d = Math.max(0, Math.min(1, damagePct / 100));
      glassMat.color.setHex(d > 0.45 ? 0x1e242e : 0x0b1220);
      paintMaterial.roughness = 0.14 + d * 0.45;
      paintMaterial.clearcoat = Math.max(0.15, 1.0 - d * 0.75);
    },
    applyWheelMapping: () => {
      // Built-in chassis already uses wired wheel pivots
    },
    dispose: () => {
      kitParts.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

function autoDetectWheelMapping(loadedObj: THREE.Object3D, nodeMap: Map<string, THREE.Object3D>): WheelMapping {
  const mapping: WheelMapping = { fl: '', fr: '', rl: '', rr: '' };
  const names = Array.from(nodeMap.keys());

  const findByRegex = (patterns: RegExp[]) => {
    for (const p of patterns) {
      const hit = names.find((n) => p.test(n.toLowerCase()));
      if (hit) return hit;
    }
    return '';
  };

  mapping.fl = findByRegex([
    /wheel[_.\-\s]?(fl|front[_.\-\s]?l|lf|left[_.\-\s]?front)/,
    /(front[_.\-\s]?left|fl)[_.\-\s]?(wheel|tire|tyre)/,
    /^fl$/,
  ]);
  mapping.fr = findByRegex([
    /wheel[_.\-\s]?(fr|front[_.\-\s]?r|rf|right[_.\-\s]?front)/,
    /(front[_.\-\s]?right|fr)[_.\-\s]?(wheel|tire|tyre)/,
    /^fr$/,
  ]);
  mapping.rl = findByRegex([
    /wheel[_.\-\s]?(rl|rear[_.\-\s]?l|lr|left[_.\-\s]?rear|back[_.\-\s]?l)/,
    /(rear[_.\-\s]?left|rl)[_.\-\s]?(wheel|tire|tyre)/,
    /^rl$/,
  ]);
  mapping.rr = findByRegex([
    /wheel[_.\-\s]?(rr|rear[_.\-\s]?r|rr|right[_.\-\s]?rear|back[_.\-\s]?r)/,
    /(rear[_.\-\s]?right|rr)[_.\-\s]?(wheel|tire|tyre)/,
    /^rr$/,
  ]);

  // Spatial heuristic fallback: look for meshes containing "wheel"/"tire"/"tyre"/"rim"
  if (!mapping.fl || !mapping.fr || !mapping.rl || !mapping.rr) {
    loadedObj.updateMatrixWorld(true);
    const candidates: Array<{ name: string; x: number; y: number; z: number }> = [];
    for (const [name, obj] of nodeMap.entries()) {
      const low = name.toLowerCase();
      if (!(low.includes('wheel') || low.includes('tire') || low.includes('tyre') || low.includes('rim'))) {
        continue;
      }
      const b = new THREE.Box3().setFromObject(obj);
      if (b.isEmpty()) continue;
      const c = b.getCenter(new THREE.Vector3());
      const s = b.getSize(new THREE.Vector3());
      if (Math.max(s.x, s.y, s.z) < 2.2) {
        candidates.push({ name, x: c.x, y: c.y, z: c.z });
      }
    }
    if (candidates.length >= 4) {
      candidates.sort((a, b) => a.y - b.y);
      const four = candidates.slice(0, 4);
      four.sort((a, b) => b.z - a.z);
      const frontPair = four.slice(0, 2).sort((a, b) => b.x - a.x);
      const rearPair = four.slice(2, 4).sort((a, b) => b.x - a.x);
      if (!mapping.fl) mapping.fl = frontPair[0].name;
      if (!mapping.fr) mapping.fr = frontPair[1].name;
      if (!mapping.rl) mapping.rl = rearPair[0].name;
      if (!mapping.rr) mapping.rr = rearPair[1].name;
    }
  }

  return mapping;
}

const templateCache = new Map<string, Promise<THREE.Object3D>>();

function getCacheKey(spec: CarModelSpec): string {
  return `${spec.id}::${spec.url || ''}::${spec.format}`;
}

async function fetchRawCarObject(
  spec: CarModelSpec,
  colorHex: string,
  onProgress?: (pct: number) => void
): Promise<THREE.Object3D> {
  onProgress?.(10);
  const handleXhrProgress = (ev: ProgressEvent<EventTarget>) => {
    if (ev.lengthComputable && ev.total > 0) {
      onProgress?.(Math.min(92, Math.round(10 + (ev.loaded / ev.total) * 80)));
    }
  };

  if (spec.format === 'glb' || spec.format === 'gltf') {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    loader.setDRACOLoader(draco);
    try {
      const gltf = await loader.loadAsync(spec.url!, handleXhrProgress);
      return gltf.scene;
    } finally {
      draco.dispose();
    }
  } else if (spec.format === 'obj') {
    const loader = new OBJLoader();
    const obj = await loader.loadAsync(spec.url!, handleXhrProgress);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      metalness: 0.7,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    obj.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        (c as THREE.Mesh).material = bodyMat;
      }
    });
    return obj;
  } else {
    const loader = new STLLoader();
    const geo = await loader.loadAsync(spec.url!, handleXhrProgress);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(colorHex),
        metalness: 0.68,
        roughness: 0.24,
        clearcoat: 1.0,
      })
    );
  }
}

export async function preloadCarTemplate(
  spec: CarModelSpec,
  onProgress?: (pct: number) => void
): Promise<THREE.Object3D> {
  if (!spec.url || spec.format === 'builtin') {
    throw new Error('Cannot preload a built-in car as an imported template.');
  }
  const key = getCacheKey(spec);
  let p = templateCache.get(key);
  if (!p) {
    p = fetchRawCarObject(spec, spec.defaultColor || '#e11d2a', onProgress).catch((err) => {
      templateCache.delete(key);
      throw err;
    });
    templateCache.set(key, p);
  } else {
    onProgress?.(90);
  }
  return p;
}

export function disposeCarTemplateCache(): void {
  for (const promise of templateCache.values()) {
    promise
      .then((obj) => {
        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material?.dispose();
          }
        });
      })
      .catch(() => {});
  }
  templateCache.clear();
}

function buildRigFromObject(
  spec: CarModelSpec,
  loadedObj: THREE.Object3D,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  isSharedTemplate: boolean,
  isPlayer: boolean,
  onProgress?: (pct: number) => void
): CarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const modelPivot = new THREE.Group();
  modelPivot.add(loadedObj);
  bodyGroup.add(modelPivot);

  const rawBox = new THREE.Box3().setFromObject(loadedObj);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const maxHoriz = Math.max(rawSize.x, rawSize.z, 0.001);
  const baseNormalizeScale = 4.55 / maxHoriz;

  const paintableMats: THREE.MeshStandardMaterial[] = [];
  const reflectiveMats: THREE.MeshStandardMaterial[] = [];
  const origPaintColors = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  const clonedMaterials: THREE.Material[] = [];
  const nodeMap = new Map<string, THREE.Object3D>();
  const availableNodeNames: string[] = [];

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff241c,
    emissiveIntensity: 0.72,
    roughness: 0.12,
    toneMapped: false,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    emissive: 0xffe7bd,
    emissiveIntensity: 0.95,
    roughness: 0.06,
    toneMapped: false,
  });

  // Ground shadows, reflections, paint material detection, and collect unique named objects
  let unnamedIdx = 0;
  loadedObj.traverse((child) => {
    if (child !== loadedObj) {
      let cleanName = (child.name || '').trim();
      if (!cleanName && (child as THREE.Mesh).isMesh) {
        cleanName = `Mesh_${++unnamedIdx}`;
        child.name = cleanName;
      }
      if (cleanName && !nodeMap.has(cleanName)) {
        nodeMap.set(cleanName, child);
        availableNodeNames.push(cleanName);
      }
    }

    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = !isSoftwareGl && isPlayer;
      mesh.receiveShadow = true;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const std = m as THREE.MeshStandardMaterial;
        const mName = (std.name || '').toLowerCase();
        const oName = (child.name || '').toLowerCase();
        const isPaintable =
          spec.format === 'obj' ||
          spec.format === 'stl' ||
          mName.includes('body') ||
          mName.includes('paint') ||
          mName.includes('carpaint') ||
          oName === 'body' ||
          oName.includes('car_body');
        const isGlass =
          mName.includes('glass') ||
          mName.includes('window') ||
          mName.includes('windshield') ||
          mName.includes('windscreen') ||
          oName.includes('glass') ||
          oName.includes('window') ||
          (std.transparent && std.opacity < 0.9);
        const isMirrorOrChrome =
          mName.includes('mirror') ||
          mName.includes('chrome') ||
          oName.includes('mirror') ||
          mName.includes('alloy') ||
          mName.includes('rim');
        const isTire =
          mName.includes('tire') ||
          mName.includes('tyre') ||
          mName.includes('rubber') ||
          oName.includes('tire') ||
          oName.includes('tyre');

        let targetMat = std;
        // Clone only paintable materials on shared template instances so each car keeps its own paint/damage
        if ((isSharedTemplate && isPaintable) || (isPlayer && (isGlass || isMirrorOrChrome))) {
          targetMat = std.clone();
          clonedMaterials.push(targetMat);
        }

        // Preserve original textures while enhancing physical response
        if (isGlass) {
          targetMat.roughness = Math.min(targetMat.roughness ?? 0.06, 0.04);
          targetMat.metalness = Math.max(targetMat.metalness ?? 0.15, 0.25);
          targetMat.envMapIntensity = 2.4;
          if (targetMat instanceof THREE.MeshPhysicalMaterial) {
            targetMat.clearcoat = 1.0;
            targetMat.clearcoatRoughness = 0.02;
          }
          if (!reflectiveMats.includes(targetMat)) reflectiveMats.push(targetMat);
        } else if (isMirrorOrChrome) {
          targetMat.metalness = Math.max(targetMat.metalness ?? 0.88, 0.95);
          targetMat.roughness = Math.min(targetMat.roughness ?? 0.12, 0.06);
          targetMat.envMapIntensity = 2.2;
          if (!reflectiveMats.includes(targetMat)) reflectiveMats.push(targetMat);
        } else if (isTire) {
          targetMat.roughness = Math.max(targetMat.roughness ?? 0.85, 0.86);
          targetMat.metalness = Math.min(targetMat.metalness ?? 0.05, 0.05);
          targetMat.envMapIntensity = 0.55;
        } else if (isPaintable) {
          targetMat.envMapIntensity = 2.15;
          targetMat.roughness = Math.min(targetMat.roughness ?? 0.2, 0.16);
          if (targetMat instanceof THREE.MeshPhysicalMaterial) {
            targetMat.clearcoat = 1.0;
            targetMat.clearcoatRoughness = Math.min(targetMat.clearcoatRoughness, 0.035);
          }
          if (!reflectiveMats.includes(targetMat)) reflectiveMats.push(targetMat);
        } else if ('envMapIntensity' in targetMat) {
          targetMat.envMapIntensity = Math.max(1.55, targetMat.envMapIntensity || 1.55);
          if (targetMat instanceof THREE.MeshPhysicalMaterial && targetMat.roughness < 0.65) {
            targetMat.clearcoat = Math.max(targetMat.clearcoat, 0.9);
            targetMat.clearcoatRoughness = Math.min(targetMat.clearcoatRoughness, 0.05);
            if (!reflectiveMats.includes(targetMat)) reflectiveMats.push(targetMat);
          }
        }

        if (isPaintable && targetMat.color && !paintableMats.includes(targetMat)) {
          paintableMats.push(targetMat);
          origPaintColors.set(targetMat, targetMat.color.clone());
        }
        return targetMat;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    }
  });

  // Ground contact shadow plane
  const shadowGeo = new THREE.PlaneGeometry(2.8, 5.4);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.8,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  const brakeBarGeo = new THREE.BoxGeometry(1.4, 0.06, 0.05);
  const brakeBar = new THREE.Mesh(brakeBarGeo, brakeLightMat);
  brakeBar.position.set(0, 0.68, -2.2);
  bodyGroup.add(brakeBar);

  let headlightBeam: THREE.SpotLight | null = null;
  let volumetricHeadlights: HeadlightVolumetricRig | null = null;
  if (isPlayer) {
    headlightBeam = new THREE.SpotLight(0xfff7e6, 0, 120, Math.PI / 5.2, 0.55, 1.25);
    headlightBeam.position.set(0, 0.82, 2.1);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, 24);
    bodyGroup.add(target);
    headlightBeam.target = target;
    bodyGroup.add(headlightBeam);

    volumetricHeadlights = createHeadlightVolumetricCones();
    bodyGroup.add(volumetricHeadlights.group);
  }

  // Add customizable spoiler & body kits (only visible when player toggles them)
  const kitParts = isPlayer ? attachSpoilerAndKit(bodyGroup) : null;

  // Active wheel pivot rig management (supports auto-detect AND manual reassignment!)
  let wheelEntries: WheelRigEntry[] = [];
  let currentMapping: WheelMapping = spec.wheelMapping
    ? { ...spec.wheelMapping }
    : autoDetectWheelMapping(loadedObj, nodeMap);

  const restoreWheels = () => {
    for (const w of wheelEntries) {
      w.origParent.add(w.node);
      w.node.position.copy(w.origPos);
      w.node.quaternion.copy(w.origQuat);
      w.node.scale.copy(w.origScale);
      w.steerPivot.parent?.remove(w.steerPivot);
    }
    wheelEntries = [];
  };

  const wireWheels = (mapping: WheelMapping) => {
    restoreWheels();
    currentMapping = { ...mapping };
    root.updateMatrixWorld(true);

    const slots: Array<{ key: keyof WheelMapping; isFront: boolean; slotIndex: 0 | 1 | 2 | 3 }> = [
      { key: 'fl', isFront: true, slotIndex: 0 },
      { key: 'fr', isFront: true, slotIndex: 1 },
      { key: 'rl', isFront: false, slotIndex: 2 },
      { key: 'rr', isFront: false, slotIndex: 3 },
    ];
    const usedNodes = new Set<THREE.Object3D>();
    for (const slot of slots) {
      const targetName = mapping[slot.key];
      if (!targetName) continue;
      const node = nodeMap.get(targetName);
      if (!node || usedNodes.has(node) || !node.parent) continue;
      usedNodes.add(node);

      const box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) continue;
      const centerWorld = box.getCenter(new THREE.Vector3());

      const origParent = node.parent;
      const origPos = node.position.clone();
      const origQuat = node.quaternion.clone();
      const origScale = node.scale.clone();

      const steerPivot = new THREE.Group();
      const spinPivot = new THREE.Group();
      const centerLocal = root.worldToLocal(centerWorld.clone());
      steerPivot.position.copy(centerLocal);
      steerPivot.rotation.set(0, 0, 0);
      steerPivot.add(spinPivot);
      bodyGroup.add(steerPivot);

      bodyGroup.updateMatrixWorld(true);
      spinPivot.attach(node);

      wheelEntries.push({
        node,
        origParent,
        origPos,
        origQuat,
        origScale,
        steerPivot,
        spinPivot,
        isFront: slot.isFront,
        slotIndex: slot.slotIndex,
        basePos: centerLocal.clone(),
      });
    }
  };

  const applyTransform = (yawOffsetDeg: number, scaleMult: number) => {
    restoreWheels();
    loadedObj.position.set(0, 0, 0);
    loadedObj.scale.setScalar(baseNormalizeScale * Math.max(0.25, Math.min(3.5, scaleMult)));
    modelPivot.rotation.set(0, (yawOffsetDeg * Math.PI) / 180, 0);
    modelPivot.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const placedBox = new THREE.Box3().setFromObject(modelPivot);
    const placedCenter = placedBox.getCenter(new THREE.Vector3());
    modelPivot.position.set(-placedCenter.x, -placedBox.min.y, -placedCenter.z);
    wireWheels(currentMapping);
  };

  applyTransform(spec.yawOffsetDeg, spec.scale);

  const dummyPivot = new THREE.Group();
  const dummyMesh = new THREE.Mesh();

  const applyPaint = (hex: string) => {
    kitParts?.accentMat.color.set(hex);
    for (const mat of paintableMats) {
      mat.color.set(hex);
    }
  };

  const fallbackPaint = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(colorHex) });
  onProgress?.(100);

  return {
    root,
    bodyGroup,
    paintMaterial: fallbackPaint,
    brakeLightMat,
    headlightMat,
    headlightBeam,
    availableNodeNames,
    get wheelMapping() {
      return { ...currentMapping };
    },
    wheels: {
      flPivot: dummyPivot,
      frPivot: dummyPivot,
      flSpin: dummyMesh,
      frSpin: dummyMesh,
      rlSpin: dummyMesh,
      rrSpin: dummyMesh,
    },
    setColor: applyPaint,
    setLights: (nightAmount: number, braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 4.2 : 0.72 + nightAmount * 1.2;
      headlightMat.emissiveIntensity = 0.85 + nightAmount * 4.0;
      if (headlightBeam) headlightBeam.intensity = nightAmount * 28;
    },
    setWheelState: (
      steerAngle: number,
      wheelSpin: number,
      wheelTravel?: [number, number, number, number],
      tireLoad?: [number, number, number, number]
    ) => {
      for (let i = 0; i < wheelEntries.length; i++) {
        const w = wheelEntries[i];
        if (w.isFront) {
          w.steerPivot.rotation.y = steerAngle;
        }
        w.spinPivot.rotation.x = wheelSpin;
        if (wheelTravel) {
          w.steerPivot.position.y = w.basePos.y + wheelTravel[w.slotIndex];
        }
        if (tireLoad) {
          const load = tireLoad[w.slotIndex];
          const sy = Math.max(0.94, Math.min(1.06, 1 - (load - 1) * 0.08));
          const sx = Math.max(0.96, Math.min(1.06, 1 + (load - 1) * 0.05));
          w.spinPivot.scale.set(sx, sy, 1);
        }
      }
    },
    setCustomization: (custom: CarCustomization) => {
      applyPaint(custom.paintHex);
      if (kitParts) {
        kitParts.gtWingGroup.visible = custom.spoiler === 'gt_wing';
        kitParts.ducktailGroup.visible = custom.spoiler === 'ducktail';
        kitParts.streetKitGroup.visible = custom.bodyKit === 'street';
        kitParts.widebodyGroup.visible = custom.bodyKit === 'widebody';
      }
    },
    setDamage: (damagePct: number) => {
      const d = Math.max(0, Math.min(1, damagePct / 100));
      for (const mat of paintableMats) {
        const orig = origPaintColors.get(mat);
        if (orig) {
          mat.roughness = Math.min(0.9, 0.25 + d * 0.45);
        }
      }
    },
    setVolumetricBeams: (strength: number, fogOrDust: number, time: number, enabled: boolean) => {
      volumetricHeadlights?.update(strength, fogOrDust, time, enabled);
    },
    setEnvMap: (envMap: THREE.Texture | null) => {
      for (const mat of reflectiveMats) {
        mat.envMap = envMap;
        mat.needsUpdate = true;
      }
    },
    applyWheelMapping: (mapping: WheelMapping) => {
      wireWheels(mapping);
    },
    updateTransform: applyTransform,
    dispose: () => {
      restoreWheels();
      volumetricHeadlights?.dispose();
      kitParts?.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      brakeBarGeo.dispose();
      brakeLightMat.dispose();
      headlightMat.dispose();
      fallbackPaint.dispose();
      if (isSharedTemplate) {
        for (const cm of clonedMaterials) cm.dispose();
      } else {
        loadedObj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material?.dispose();
          }
        });
      }
    },
  };
}

export function instantiateCarRigFromTemplate(
  spec: CarModelSpec,
  templateObj: THREE.Object3D,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer = false
): CarRig {
  const cloned = templateObj.clone(true);
  return buildRigFromObject(spec, cloned, colorHex, contactShadowTex, isSoftwareGl, true, isPlayer);
}

export async function loadCustomCarRig(
  spec: CarModelSpec,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  onProgress?: (pct: number) => void,
  textures?: ProceduralTextureSet | null
): Promise<CarRig> {
  if (!spec.url || spec.format === 'builtin') {
    onProgress?.(100);
    return createGtCarRig(colorHex, contactShadowTex, true, isSoftwareGl, textures);
  }
  const templateObj = await preloadCarTemplate(spec, onProgress);
  onProgress?.(95);
  return instantiateCarRigFromTemplate(
    spec,
    templateObj,
    colorHex,
    contactShadowTex,
    isSoftwareGl,
    true
  );
}

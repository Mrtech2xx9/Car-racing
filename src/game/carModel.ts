import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { CarCustomization, CarModelSpec, WheelMapping } from './types';
import type { ProceduralTextureSet } from './textures';
import {
  createHeadlightVolumetricCones,
  HeadlightVolumetricRig,
} from './volumetricLighting';
import {
  applyOriginalSnapshot,
  OriginalMaterialSnapshot,
  vehicleRealismManager,
} from './vehicleRealismManager';
import { getCachedAssetBlobUrl } from './globalAssetCache';

/**
 * Uniform real-life visual scale multiplier applied to both procedural and GLB cars
 * (4.55m -> ~5.64m) for bold, authentic road presence without proportion distortion.
 */
export const REAL_CAR_VISUAL_SCALE = 1.24;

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
  restoreOriginalMaterials?: () => void;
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

  // Mirror-gloss automotive basecoat + deep wet-look showroom clearcoat with metallic flake depth
  const paintMaterial = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex),
      metalness: 0.36,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.009,
      ior: 1.56,
      specularIntensity: 1.0,
      specularColor: new THREE.Color(0xffffff),
      iridescence: 0.14,
      iridescenceIOR: 1.38,
      iridescenceThicknessRange: [140, 360],
      reflectivity: 1.0,
      envMapIntensity: 3.15,
    })
  );

  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111318,
      metalness: 0.28,
      roughness: textures?.carbonRoughnessMap ? 0.78 : 0.4,
      normalMap: textures?.carbonNormalMap || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures?.carbonRoughnessMap || null,
    })
  );

  const ventMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x090b10,
      metalness: 0.15,
      roughness: 0.8,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x091526,
      metalness: 0.24,
      roughness: 0.02,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.009,
      reflectivity: 1.0,
      envMapIntensity: 2.95,
    })
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x121317,
      roughness: textures?.tireRoughnessMap ? 0.96 : 0.92,
      metalness: 0.02,
      normalMap: textures?.tireNormalMap || null,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: textures?.tireRoughnessMap || null,
      envMapIntensity: 0.45,
    })
  );

  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8eef6,
      metalness: 0.98,
      roughness: 0.08,
      envMapIntensity: 2.8,
    })
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      metalness: 0.4,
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
      color: 0xb91c1c,
      emissive: 0xff1620,
      emissiveIntensity: 2.2,
      roughness: 0.08,
      toneMapped: false,
    })
  );

  // Procedural crisp white "MRTECH" rear license plate texture (zero external image deps)
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 256;
  plateCanvas.height = 64;
  const pCtx = plateCanvas.getContext('2d')!;
  pCtx.fillStyle = '#f8fafc';
  pCtx.fillRect(0, 0, 256, 64);
  pCtx.strokeStyle = '#1e293b';
  pCtx.lineWidth = 6;
  pCtx.strokeRect(3, 3, 250, 58);
  pCtx.fillStyle = '#090d16';
  pCtx.font = '900 40px Oxanium, Arial Black, sans-serif';
  pCtx.textAlign = 'center';
  pCtx.textBaseline = 'middle';
  pCtx.fillText('MRTECH', 128, 34);
  const plateTex = new THREE.CanvasTexture(plateCanvas);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  plateTex.needsUpdate = true;

  const plateMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.32,
      metalness: 0.05,
    })
  );

  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
    })
  );
  const shadowPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.95, 5.45)), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  shadowPlane.scale.setScalar(REAL_CAR_VISUAL_SCALE);
  root.add(shadowPlane);
  bodyGroup.scale.setScalar(REAL_CAR_VISUAL_SCALE);

  const floor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.08, 0.14, 4.46)), carbonMat);
  floor.position.set(0, 0.24, 0.02);
  floor.castShadow = !isSoftwareGl;
  bodyGroup.add(floor);

  const frontSplitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.12, 0.06, 0.56)), carbonMat);
  frontSplitter.position.set(0, 0.2, 2.24);
  bodyGroup.add(frontSplitter);

  // Low-poly sculpted wedge sports coupe hull (single extruded mesh, low vertex count)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-2.22, 0.22);
  hullShape.lineTo(2.26, 0.22);
  hullShape.lineTo(2.24, 0.46);
  hullShape.lineTo(1.74, 0.7);
  hullShape.lineTo(0.84, 0.83);
  hullShape.lineTo(-1.35, 0.9);
  hullShape.lineTo(-2.14, 0.86);
  hullShape.lineTo(-2.24, 0.44);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.78,
      bevelEnabled: true,
      bevelThickness: 0.13,
      bevelSize: 0.055,
      bevelSegments: 1,
    })
  );
  hullGeo.center();
  hullGeo.rotateY(-Math.PI / 2);

  const mainHull = new THREE.Mesh(hullGeo, paintMaterial);
  mainHull.position.set(0, 0.57, 0);
  mainHull.castShadow = !isSoftwareGl;
  mainHull.receiveShadow = true;
  bodyGroup.add(mainHull);

  // Flared low-poly rear haunches for aggressive supercar stance
  const haunchGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.36, 1.55));
  const hL = new THREE.Mesh(haunchGeo, paintMaterial);
  hL.position.set(0.95, 0.67, -1.25);
  const hR = new THREE.Mesh(haunchGeo, paintMaterial);
  hR.position.set(-0.95, 0.67, -1.25);
  bodyGroup.add(hL, hR);

  const hoodVent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.05, 0.82)), carbonMat);
  hoodVent.position.set(0, 0.86, 1.18);
  hoodVent.rotation.x = 0.14;
  bodyGroup.add(hoodVent);

  // Low-poly fastback canopy glass & painted roof
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.18, 0);
  cabinShape.lineTo(0.96, 0);
  cabinShape.lineTo(0.32, 0.46);
  cabinShape.lineTo(-0.78, 0.47);
  cabinShape.closePath();

  const cabinGeo = trackGeo(
    new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.32,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.035,
      bevelSegments: 1,
    })
  );
  cabinGeo.center();
  cabinGeo.rotateY(-Math.PI / 2);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(0, 1.06, -0.2);
  cabin.castShadow = !isSoftwareGl;
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.22, 0.06, 0.96)), paintMaterial);
  roof.position.set(0, 1.31, -0.36);
  bodyGroup.add(roof);

  // Painted C-pillar buttresses framing rear glass
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.34, 0.92));
  const cPL = new THREE.Mesh(pillarGeo, paintMaterial);
  cPL.position.set(0.68, 1.07, -0.96);
  cPL.rotation.x = 0.36;
  const cPR = new THREE.Mesh(pillarGeo, paintMaterial);
  cPR.position.set(-0.68, 1.07, -0.96);
  cPR.rotation.x = 0.36;
  bodyGroup.add(cPL, cPR);

  const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.16));
  const mL = new THREE.Mesh(mirrorGeo, carbonMat);
  mL.position.set(0.95, 0.98, 0.55);
  const mR = new THREE.Mesh(mirrorGeo, carbonMat);
  mR.position.set(-0.95, 0.98, 0.55);
  bodyGroup.add(mL, mR);

  // Front headlights
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.4, 0.09, 0.1));
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(0.7, 0.62, 2.2);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(-0.7, 0.62, 2.2);
  bodyGroup.add(hlL, hlR);

  // Rear fascia dark trim bezel + twin glowing red LED tail lights
  const tailBezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.18, 0.08)), ventMat);
  tailBezel.position.set(0, 0.74, -2.23);
  bodyGroup.add(tailBezel);

  const tailLightGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.075, 0.09));
  const tlL = new THREE.Mesh(tailLightGeo, brakeLightMat);
  tlL.position.set(0.56, 0.76, -2.255);
  const tlR = new THREE.Mesh(tailLightGeo, brakeLightMat);
  tlR.position.set(-0.56, 0.76, -2.255);
  const tailAccentGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.032, 0.09));
  const tlBL = new THREE.Mesh(tailAccentGeo, brakeLightMat);
  tlBL.position.set(0.54, 0.7, -2.255);
  const tlBR = new THREE.Mesh(tailAccentGeo, brakeLightMat);
  tlBR.position.set(-0.54, 0.7, -2.255);
  bodyGroup.add(tlL, tlR, tlBL, tlBR);

  // Rear black corner air intake vents
  const rearVentGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.25, 0.08));
  const rvL = new THREE.Mesh(rearVentGeo, ventMat);
  rvL.position.set(0.74, 0.44, -2.235);
  const rvR = new THREE.Mesh(rearVentGeo, ventMat);
  rvR.position.set(-0.74, 0.44, -2.235);
  bodyGroup.add(rvL, rvR);

  // Crisp white "MRTECH" rear license plate centered above diffuser
  const plateMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.68, 0.175)), plateMat);
  plateMesh.position.set(0, 0.5, -2.275);
  plateMesh.rotation.y = Math.PI;
  bodyGroup.add(plateMesh);

  // Multi-fin black rear diffuser
  const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.48, 0.21, 0.18)), carbonMat);
  diffuser.position.set(0, 0.28, -2.22);
  bodyGroup.add(diffuser);

  const finGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.2, 0.2));
  for (const fx of [-0.52, -0.26, 0, 0.26, 0.52]) {
    const fin = new THREE.Mesh(finGeo, ventMat);
    fin.position.set(fx, 0.27, -2.26);
    bodyGroup.add(fin);
  }

  // Dual exhaust tips
  const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10));
  pipeGeo.rotateX(Math.PI / 2);
  const pL = new THREE.Mesh(pipeGeo, rimMat);
  pL.position.set(0.39, 0.3, -2.29);
  const pR = new THREE.Mesh(pipeGeo, rimMat);
  pR.position.set(-0.39, 0.3, -2.29);
  bodyGroup.add(pL, pR);

  // Add customizable black rear GT spoiler wing & body kits (always visible on built-in red sports car)
  const kitParts = attachSpoilerAndKit(bodyGroup, textures);
  kitParts.gtWingGroup.visible = true;
  kitParts.accentMat.color.set(0x111318);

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
    pivot.position.set(x * REAL_CAR_VISUAL_SCALE, 0.35 * REAL_CAR_VISUAL_SCALE, z * REAL_CAR_VISUAL_SCALE);
    pivot.scale.setScalar(REAL_CAR_VISUAL_SCALE);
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
    },
    setLights: (nightAmount: number, braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 4.6 : 1.9 + nightAmount * 1.1;
      headlightMat.emissiveIntensity = 0.9 + nightAmount * 3.8;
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
      // True Ackermann geometry: inner front tire turns slightly sharper than outer tire
      // (+steerAngle = LEFT where FL is inner; -steerAngle = RIGHT where FR is inner)
      const flSteer = steerAngle >= 0 ? steerAngle * 1.12 : steerAngle * 0.9;
      const frSteer = steerAngle <= 0 ? steerAngle * 1.12 : steerAngle * 0.9;
      wFL.pivot.rotation.y = flSteer;
      wFR.pivot.rotation.y = frSteer;
      wFL.spinMesh.rotation.x = wheelSpin;
      wFR.spinMesh.rotation.x = wheelSpin;
      wRL.spinMesh.rotation.x = wheelSpin;
      wRR.spinMesh.rotation.x = wheelSpin;
      if (wheelTravel) {
        wFL.pivot.position.y = (0.35 + wheelTravel[0]) * REAL_CAR_VISUAL_SCALE;
        wFR.pivot.position.y = (0.35 + wheelTravel[1]) * REAL_CAR_VISUAL_SCALE;
        wRL.pivot.position.y = (0.35 + wheelTravel[2]) * REAL_CAR_VISUAL_SCALE;
        wRR.pivot.position.y = (0.35 + wheelTravel[3]) * REAL_CAR_VISUAL_SCALE;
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
      kitParts.accentMat.color.set(0x111318);
      kitParts.gtWingGroup.visible = custom.spoiler === 'gt_wing';
      kitParts.ducktailGroup.visible = custom.spoiler === 'ducktail';
      kitParts.streetKitGroup.visible = custom.bodyKit === 'street';
      kitParts.widebodyGroup.visible = custom.bodyKit === 'widebody';
      rimMat.color.set(custom.rimColor || '#dbe3ee');
      const ws = custom.wheelStyle === 'deep_dish' ? 1.18 : custom.wheelStyle === 'sport' ? 1.05 : 1.0;
      wFL.spinMesh.scale.set(ws, 1, 1);
      wFR.spinMesh.scale.set(ws, 1, 1);
      wRL.spinMesh.scale.set(ws, 1, 1);
      wRR.spinMesh.scale.set(ws, 1, 1);
    },
    setDamage: (damagePct: number) => {
      const d = Math.max(0, Math.min(1, damagePct / 100));
      glassMat.color.setHex(d > 0.45 ? 0x1e242e : 0x0d1a2e);
      paintMaterial.roughness = 0.16 + d * 0.42;
      paintMaterial.clearcoat = Math.max(0.18, 1.0 - d * 0.72);
    },
    applyWheelMapping: () => {
      // Built-in chassis already uses wired wheel pivots
    },
    dispose: () => {
      plateTex.dispose();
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

interface CachedCarTemplate {
  promise: Promise<THREE.Object3D>;
  object: THREE.Object3D | null;
  refCount: number;
  evicted: boolean;
}

const templateCache = new Map<string, CachedCarTemplate>();
const pendingTemplateDisposals = new Set<CachedCarTemplate>();

function disposeObjectGpuResources(obj: THREE.Object3D): void {
  const seenTex = new Set<THREE.Texture>();
  const seenMat = new Set<THREE.Material>();
  const seenGeo = new Set<THREE.BufferGeometry>();
  const texKeys = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'aoMap',
    'emissiveMap',
    'alphaMap',
    'bumpMap',
    'envMap',
    'clearcoatNormalMap',
    'clearcoatRoughnessMap',
  ] as const;
  obj.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const m = child as THREE.Mesh;
    if (m.geometry && !seenGeo.has(m.geometry)) {
      seenGeo.add(m.geometry);
      m.geometry.dispose();
    }
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      if (!mat || seenMat.has(mat)) continue;
      seenMat.add(mat);
      const rec = mat as unknown as Record<string, unknown>;
      for (const k of texKeys) {
        const tex = rec[k];
        if (tex instanceof THREE.Texture && !seenTex.has(tex)) {
          seenTex.add(tex);
          tex.dispose();
        }
      }
      mat.dispose();
    }
  });
}

function flushTemplateDisposal(entry: CachedCarTemplate): void {
  if (entry.refCount > 0) return;
  if (entry.object) {
    disposeObjectGpuResources(entry.object);
    entry.object = null;
    pendingTemplateDisposals.delete(entry);
  } else {
    entry.promise
      .then((obj) => {
        if (entry.refCount <= 0 && entry.evicted) {
          disposeObjectGpuResources(obj);
          pendingTemplateDisposals.delete(entry);
        }
      })
      .catch(() => {
        pendingTemplateDisposals.delete(entry);
      });
  }
}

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

  const resolvedUrl = (await getCachedAssetBlobUrl(spec.url!, spec.fileHash)) || spec.url!;

  if (spec.format === 'glb' || spec.format === 'gltf') {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    loader.setDRACOLoader(draco);
    try {
      const gltf = await loader.loadAsync(resolvedUrl, handleXhrProgress);
      return gltf.scene;
    } finally {
      draco.dispose();
    }
  } else if (spec.format === 'obj') {
    const loader = new OBJLoader();
    const obj = await loader.loadAsync(resolvedUrl, handleXhrProgress);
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
    const geo = await loader.loadAsync(resolvedUrl, handleXhrProgress);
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

const MAX_TEMPLATE_CACHE_ENTRIES = 10;

export function getCarTemplateCacheSize(): number {
  return templateCache.size;
}

export function getCarTemplateCacheStats(): {
  cached: number;
  pendingDisposals: number;
  maxEntries: number;
} {
  return {
    cached: templateCache.size,
    pendingDisposals: pendingTemplateDisposals.size,
    maxEntries: MAX_TEMPLATE_CACHE_ENTRIES,
  };
}

export async function preloadCarTemplate(
  spec: CarModelSpec,
  onProgress?: (pct: number) => void
): Promise<THREE.Object3D> {
  if (!spec.url || spec.format === 'builtin') {
    throw new Error('Cannot preload a built-in car as an imported template.');
  }
  const key = getCacheKey(spec);
  let entry = templateCache.get(key);
  if (!entry) {
    // Evict least-recently-used entries beyond the cap and safely dispose GPU resources
    // immediately if unused (or defer disposal until active rigs release their ref).
    while (templateCache.size >= MAX_TEMPLATE_CACHE_ENTRIES) {
      const oldestKey = templateCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = templateCache.get(oldestKey);
      templateCache.delete(oldestKey);
      if (oldest) {
        oldest.evicted = true;
        if (oldest.refCount <= 0) {
          flushTemplateDisposal(oldest);
        } else {
          pendingTemplateDisposals.add(oldest);
        }
      }
    }
    const created: CachedCarTemplate = {
      promise: Promise.resolve(new THREE.Group()),
      object: null,
      refCount: 0,
      evicted: false,
    };
    created.promise = fetchRawCarObject(spec, spec.defaultColor || '#e11d2a', onProgress)
      .then((obj) => {
        created.object = obj;
        return obj;
      })
      .catch((err) => {
        templateCache.delete(key);
        pendingTemplateDisposals.delete(created);
        throw err;
      });
    entry = created;
    templateCache.set(key, entry);
  } else {
    // Refresh LRU position on cache hit
    templateCache.delete(key);
    templateCache.set(key, entry);
    onProgress?.(90);
  }
  return entry.promise;
}

export function disposeCarTemplateCache(): void {
  for (const entry of templateCache.values()) {
    entry.evicted = true;
    entry.refCount = 0;
    flushTemplateDisposal(entry);
  }
  templateCache.clear();
  for (const entry of pendingTemplateDisposals) {
    entry.refCount = 0;
    flushTemplateDisposal(entry);
  }
  pendingTemplateDisposals.clear();
}

function retainTemplateEntryByObject(obj: THREE.Object3D): CachedCarTemplate | null {
  for (const entry of templateCache.values()) {
    if (entry.object === obj) {
      entry.refCount++;
      return entry;
    }
  }
  return null;
}

function releaseTemplateEntry(entry: CachedCarTemplate | null): void {
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.evicted && entry.refCount === 0) {
    flushTemplateDisposal(entry);
  }
}

function buildRigFromObject(
  spec: CarModelSpec,
  loadedObj: THREE.Object3D,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  isSharedTemplate: boolean,
  isPlayer: boolean,
  onProgress?: (pct: number) => void,
  onReleaseShared?: () => void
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
  const baseNormalizeScale = (4.55 * REAL_CAR_VISUAL_SCALE) / maxHoriz;

  const nodeMap = new Map<string, THREE.Object3D>();
  const availableNodeNames: string[] = [];
  const origPaintColors = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  const origHeadlightEmissive = new Map<THREE.MeshStandardMaterial, number>();
  const origTaillightEmissive = new Map<THREE.MeshStandardMaterial, number>();
  const clonedMaterials: THREE.Material[] = [];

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

  // Collect unique named objects cleanly before material enhancement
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
  });

  // Run the automatic 20-stage identity-preserving Vehicle Realism Enhancement Pipeline
  const shouldCloneMats = isSharedTemplate || isPlayer;
  const enhanced = vehicleRealismManager.enhanceVehicleObject(spec, loadedObj, {
    isSoftwareGl,
    isPlayer,
    cloneMaterials: shouldCloneMats,
    persistReport: isPlayer || !vehicleRealismManager.getReport(spec.id),
  });
  const paintableMats = enhanced.paintableMaterials;
  const reflectiveMats = enhanced.reflectiveMaterials;
  const headlightMats = enhanced.headlightMaterials;
  const taillightMats = enhanced.taillightMaterials;
  const baselineRoughness = enhanced.baselineRoughness;
  const originalSnapshots: Map<THREE.Material, OriginalMaterialSnapshot> = enhanced.originalSnapshots;

  if (shouldCloneMats) {
    const uniqueCloned = new Set<THREE.Material>();
    loadedObj.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const m = (child as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((mm) => mm && uniqueCloned.add(mm));
      else if (m) uniqueCloned.add(m);
    });
    uniqueCloned.forEach((m) => clonedMaterials.push(m));
  }

  for (const mat of paintableMats) {
    if (mat.color) origPaintColors.set(mat, mat.color.clone());
  }
  for (const mat of headlightMats) {
    origHeadlightEmissive.set(mat, mat.emissiveIntensity ?? 0.5);
  }
  for (const mat of taillightMats) {
    origTaillightEmissive.set(mat, mat.emissiveIntensity ?? 0.5);
  }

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
  shadowPlane.scale.setScalar(REAL_CAR_VISUAL_SCALE);
  root.add(shadowPlane);

  const brakeBarGeo = new THREE.BoxGeometry(1.4, 0.06, 0.05);
  const brakeBar = new THREE.Mesh(brakeBarGeo, brakeLightMat);
  brakeBar.position.set(0, 0.68 * REAL_CAR_VISUAL_SCALE, -2.2 * REAL_CAR_VISUAL_SCALE);
  brakeBar.scale.setScalar(REAL_CAR_VISUAL_SCALE);
  bodyGroup.add(brakeBar);

  let headlightBeam: THREE.SpotLight | null = null;
  let volumetricHeadlights: HeadlightVolumetricRig | null = null;
  if (isPlayer) {
    headlightBeam = new THREE.SpotLight(0xfff7e6, 0, 120, Math.PI / 5.2, 0.55, 1.25);
    headlightBeam.position.set(0, 0.82 * REAL_CAR_VISUAL_SCALE, 2.1 * REAL_CAR_VISUAL_SCALE);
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

  // Custom neon underglow strip & point light (only visible when neonColor is selected)
  const neonMat = new THREE.MeshBasicMaterial({
    color: 0x00d2ff,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const neonGeo = new THREE.PlaneGeometry(2.35, 4.75);
  const neonStrip = new THREE.Mesh(neonGeo, neonMat);
  neonStrip.rotation.x = -Math.PI / 2;
  neonStrip.position.y = 0.08;
  neonStrip.scale.setScalar(REAL_CAR_VISUAL_SCALE);
  neonStrip.visible = false;
  if (isPlayer) root.add(neonStrip);

  const neonLight = isPlayer ? new THREE.PointLight(0x00d2ff, 0, 8, 2) : null;
  if (neonLight) {
    neonLight.position.set(0, 0.25, 0);
    root.add(neonLight);
  }

  // Custom license plate canvas texture (rear bumper)
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 256;
  plateCanvas.height = 64;
  const plateCtx = plateCanvas.getContext('2d');
  const plateTex = new THREE.CanvasTexture(plateCanvas);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  const drawPlateText = (rawText: string) => {
    if (!plateCtx) return;
    const text = (rawText || 'DRAVYRON').toUpperCase().slice(0, 10);
    plateCtx.fillStyle = '#f8fafc';
    plateCtx.fillRect(0, 0, 256, 64);
    plateCtx.strokeStyle = '#0f172a';
    plateCtx.lineWidth = 6;
    plateCtx.strokeRect(3, 3, 250, 58);
    plateCtx.fillStyle = '#dc2626';
    plateCtx.fillRect(6, 6, 26, 52);
    plateCtx.fillStyle = '#0f172a';
    plateCtx.font = '900 32px Oxanium, Arial Black, sans-serif';
    plateCtx.textAlign = 'center';
    plateCtx.textBaseline = 'middle';
    plateCtx.fillText(text, 140, 34);
    plateTex.needsUpdate = true;
  };
  drawPlateText('DRAVYRON');
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35, metalness: 0.05 });
  const plateGeo = new THREE.PlaneGeometry(0.62, 0.16);
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.position.set(0, 0.52, -2.28);
  plateMesh.rotation.y = Math.PI;
  plateMesh.visible = false;
  if (isPlayer) bodyGroup.add(plateMesh);

  // Racing stripe decal overlay (lightweight additive hood/roof strip)
  const decalMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.15,
    transparent: true,
    opacity: 0.85,
  });
  const decalGroup = new THREE.Group();
  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 3.6), decalMat);
  stripeL.position.set(0.14, 1.32, -0.05);
  const stripeR = stripeL.clone();
  stripeR.position.x = -0.14;
  decalGroup.add(stripeL, stripeR);
  decalGroup.visible = false;
  if (isPlayer) bodyGroup.add(decalGroup);

  // Active wheel pivot rig management (supports auto-detect AND manual reassignment!)
  const hasManualMapping = Boolean(
    spec.wheelMapping &&
      (spec.wheelMapping.fl || spec.wheelMapping.fr || spec.wheelMapping.rl || spec.wheelMapping.rr)
  );
  let wheelEntries: WheelRigEntry[] = [];
  let currentMapping: WheelMapping = hasManualMapping
    ? { ...spec.wheelMapping! }
    : { fl: '', fr: '', rl: '', rr: '' };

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
      bodyGroup.updateMatrixWorld(true);
      const centerLocal = bodyGroup.worldToLocal(centerWorld.clone());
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

  let didInitialAutoDetect = false;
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
    root.updateMatrixWorld(true);
    // Run spatial auto-detection AFTER yawOffsetDeg orientation so front/rear wheels are never swapped
    if (!hasManualMapping && (!didInitialAutoDetect || !currentMapping.fl)) {
      currentMapping = autoDetectWheelMapping(loadedObj, nodeMap);
      didInitialAutoDetect = true;
    }
    wireWheels(currentMapping);
  };

  applyTransform(spec.yawOffsetDeg, spec.scale);

  const dummyPivot = new THREE.Group();
  const dummyMesh = new THREE.Mesh();

  const applyPaint = (hex: string, finish?: string) => {
    kitParts?.accentMat.color.set(hex);
    for (const mat of paintableMats) {
      mat.color.set(hex);
      if (finish === 'matte') {
        mat.roughness = 0.72;
        mat.metalness = 0.12;
        mat.envMapIntensity = 0.85;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.08;
          mat.iridescence = 0;
        }
      } else if (finish === 'metallic') {
        mat.roughness = 0.1;
        mat.metalness = 0.84;
        mat.envMapIntensity = 3.25;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.009;
          mat.ior = 1.56;
          mat.specularIntensity = 1.0;
          mat.iridescence = 0.18;
          mat.iridescenceIOR = 1.36;
        }
      } else if (finish === 'premium') {
        mat.roughness = 0.06;
        mat.metalness = 0.92;
        mat.envMapIntensity = 3.35;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.008;
          mat.ior = 1.58;
          mat.specularIntensity = 1.0;
          mat.iridescence = 0.38;
          mat.iridescenceIOR = 1.42;
          mat.iridescenceThicknessRange = [180, 420];
        }
      } else if (finish === 'standard') {
        mat.roughness = 0.3;
        mat.metalness = 0.2;
        mat.envMapIntensity = 1.75;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.72;
          mat.clearcoatRoughness = 0.06;
          mat.iridescence = 0;
        }
      } else {
        // gloss default — deep wet-look showroom clearcoat
        mat.roughness = 0.075;
        mat.metalness = 0.34;
        mat.envMapIntensity = 3.15;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.009;
          mat.ior = 1.56;
          mat.specularIntensity = 1.0;
          mat.iridescence = 0.12;
        }
      }
      mat.needsUpdate = true;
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
    setColor: (hex: string) => applyPaint(hex),
    setLights: (nightAmount: number, braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 4.2 : 0.72 + nightAmount * 1.2;
      headlightMat.emissiveIntensity = 0.85 + nightAmount * 4.0;
      for (const mat of headlightMats) {
        const base = origHeadlightEmissive.get(mat) ?? 0.5;
        mat.emissiveIntensity = Math.max(base, base + nightAmount * 2.4);
      }
      for (const mat of taillightMats) {
        const base = origTaillightEmissive.get(mat) ?? 0.4;
        mat.emissiveIntensity = braking ? Math.max(base + 2.8, 3.2) : base + nightAmount * 1.1;
      }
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
          // True Ackermann geometry: slotIndex 0 = FL (inner on +left), 1 = FR (inner on -right)
          const isInner = (w.slotIndex === 0 && steerAngle > 0) || (w.slotIndex === 1 && steerAngle < 0);
          w.steerPivot.rotation.y = steerAngle * (isInner ? 1.12 : 0.9);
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
      applyPaint(custom.paintHex, custom.paintFinish);
      if (kitParts) {
        kitParts.gtWingGroup.visible = custom.spoiler === 'gt_wing';
        kitParts.ducktailGroup.visible = custom.spoiler === 'ducktail';
        kitParts.streetKitGroup.visible = custom.bodyKit === 'street';
        kitParts.widebodyGroup.visible = custom.bodyKit === 'widebody';
      }
      if (isPlayer) {
        if (custom.neonColor) {
          neonStrip.visible = true;
          neonMat.color.set(custom.neonColor);
          if (neonLight) {
            neonLight.color.set(custom.neonColor);
            neonLight.intensity = 6.5;
          }
        } else {
          neonStrip.visible = false;
          if (neonLight) neonLight.intensity = 0;
        }
        if (custom.plateText && custom.plateText.trim()) {
          drawPlateText(custom.plateText);
          plateMesh.visible = true;
        } else {
          plateMesh.visible = false;
        }
        decalGroup.visible = Boolean(custom.decal && custom.decal !== 'none');
        if (custom.decal === 'side_graphics') {
          decalMat.color.set('#facc15');
        } else if (custom.decal === 'pro_livery') {
          decalMat.color.set('#ef4444');
        } else {
          decalMat.color.set('#f8fafc');
        }
      }
    },
    setDamage: (damagePct: number) => {
      const d = Math.max(0, Math.min(1, damagePct / 100));
      for (const mat of paintableMats) {
        const baseR = baselineRoughness.get(mat);
        if (baseR !== undefined) {
          // Preserve matte/satin/gloss finish identity at 0% damage!
          mat.roughness = Math.min(0.95, baseR + d * 0.42);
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
    restoreOriginalMaterials: () => {
      for (const [mat, snap] of originalSnapshots.entries()) {
        applyOriginalSnapshot(mat, snap);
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
      neonGeo.dispose();
      neonMat.dispose();
      plateGeo.dispose();
      plateMat.dispose();
      plateTex.dispose();
      decalMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      brakeBarGeo.dispose();
      brakeLightMat.dispose();
      headlightMat.dispose();
      fallbackPaint.dispose();
      if (isSharedTemplate) {
        for (const cm of clonedMaterials) cm.dispose();
        onReleaseShared?.();
      } else {
        disposeObjectGpuResources(loadedObj);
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
  const entry = retainTemplateEntryByObject(templateObj);
  const cloned = templateObj.clone(true);
  return buildRigFromObject(
    spec,
    cloned,
    colorHex,
    contactShadowTex,
    isSoftwareGl,
    true,
    isPlayer,
    undefined,
    entry ? () => releaseTemplateEntry(entry) : undefined
  );
}

export async function loadCustomCarRig(
  spec: CarModelSpec,
  colorHex: string,
  contactShadowTex: THREE.Texture,
  isSoftwareGl: boolean,
  onProgress?: (pct: number) => void
): Promise<CarRig> {
  if (!spec.url || spec.format === 'builtin') {
    throw new Error('Only imported 3D car models (GLB/GLTF/OBJ/STL) are supported.');
  }
  try {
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
  } catch (err) {
    vehicleRealismManager.markError(spec, err instanceof Error ? err.message : 'Failed to load model binary.');
    throw err;
  }
}

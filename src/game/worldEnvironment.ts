import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

/** Minimal indexed geometry merger so multi-card trees render in ONE GPU InstancedMesh draw call. */
function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      pos[(vOff + i) * 3] = p.getX(i);
      pos[(vOff + i) * 3 + 1] = p.getY(i);
      pos[(vOff + i) * 3 + 2] = p.getZ(i);
      if (n) {
        norm[(vOff + i) * 3] = n.getX(i);
        norm[(vOff + i) * 3 + 1] = n.getY(i);
        norm[(vOff + i) * 3 + 2] = n.getZ(i);
      } else {
        norm[(vOff + i) * 3 + 1] = 1;
      }
      if (u) {
        uv[(vOff + i) * 2] = u.getX(i);
        uv[(vOff + i) * 2 + 1] = u.getY(i);
      }
    }
    if (g.index) {
      const src = g.index;
      for (let i = 0; i < src.count; i++) {
        idx[iOff + i] = src.getX(i) + vOff;
      }
      iOff += src.count;
    } else {
      for (let i = 0; i < p.count; i++) {
        idx[iOff + i] = vOff + i;
      }
      iOff += p.count;
    }
    vOff += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Shared uniform block patched into foliage materials for silky GPU vertex wind sway. */
export interface WindUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
}

function attachWindSway(
  mat: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  swayScale = 1.0,
  sssStrength = 0.65,
  aoBaseY = 2.4
): void {
  mat.customProgramCacheKey = () =>
    `foliage-wind-sss-${swayScale.toFixed(2)}-${sssStrength.toFixed(2)}-${aoBaseY.toFixed(1)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uTime;
    shader.uniforms.uWindStrength = wind.uWindStrength;
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindStrength;\nvarying float vCrownAo;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 instWPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 instWPos = vec3(0.0);
        #endif
        float hMask = clamp((transformed.y) * 0.14, 0.0, 1.3);
        float phase = uWindTime * 1.45 + instWPos.x * 0.09 + instWPos.z * 0.07;
        float sway = sin(phase) * 0.22 + sin(phase * 2.1 + 1.3) * 0.07;
        transformed.x += sway * hMask * uWindStrength * ${swayScale.toFixed(2)};
        transformed.z += cos(phase * 0.85) * 0.12 * hMask * uWindStrength * ${swayScale.toFixed(2)};
        float crownSpread = clamp(length(transformed.xz) * 0.24, 0.0, 0.35);
        float crownHeight = clamp((transformed.y - ${aoBaseY.toFixed(2)}) * 0.12, 0.0, 0.45);
        vCrownAo = clamp(0.62 + crownSpread + crownHeight, 0.6, 1.08);
        `
      );

    shader.fragmentShader =
      `varying float vCrownAo;\n` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          diffuseColor.rgb *= vCrownAo;
          `
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
            float backLit = pow(clamp(dot(geometryViewDir, -directionalLights[0].direction), 0.0, 1.0), 2.6);
            reflectedLight.directDiffuse += backLit * diffuseColor.rgb * directionalLights[0].color * ${sssStrength.toFixed(2)};
          #endif
          `
        );
  };
}

/** Builds a curved segmented palm trunk geometry pivoting at bottom-center (y = 0). */
function buildPalmTrunkGeo(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.35, 3.2, 0.15),
    new THREE.Vector3(0.95, 6.8, 0.3),
    new THREE.Vector3(1.25, 10.2, 0.2),
  ]);
  const geo = new THREE.TubeGeometry(curve, 12, 0.27, 8, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / 10.2));
    // Taper smoothly toward crown + flare slightly at base root + subtle coconut trunk ring notches
    const ring = 1.0 + Math.sin(t * Math.PI * 36) * 0.045;
    const taper = (t < 0.15 ? 1.48 - t * 2.2 : 1.12 - t * 0.44) * ring;
    const center = curve.getPoint(t);
    pos.setXYZ(
      i,
      center.x + (pos.getX(i) - center.x) * taper,
      y,
      center.z + (pos.getZ(i) - center.z) * taper
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds 11 multi-tier arching coconut palm fronds anchored cleanly at the palm crown. */
function buildPalmCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers: Array<{ count: number; pitch: number; droop: number; len: number; yOff: number; phase: number }> = [
    { count: 3, pitch: 0.48, droop: 0.22, len: 3.4, yOff: 10.18, phase: 0.2 },
    { count: 5, pitch: 0.16, droop: 0.36, len: 4.5, yOff: 10.05, phase: 0.7 },
    { count: 3, pitch: -0.1, droop: 0.5, len: 4.1, yOff: 9.88, phase: 1.3 },
  ];
  tiers.forEach((tier) => {
    for (let f = 0; f < tier.count; f++) {
      const ang = (f / tier.count) * Math.PI * 2 + tier.phase;
      const g = new THREE.PlaneGeometry(tier.len, 2.1, 6, 1);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i) + tier.len * 0.5;
        const u = lx / tier.len;
        const archY =
          Math.sin(u * Math.PI * 0.65) * 1.1 +
          u * tier.len * Math.sin(tier.pitch) -
          Math.pow(u, 1.9) * tier.len * tier.droop;
        const lz = pos.getY(i) * (0.88 + Math.sin(u * Math.PI) * 0.32);
        pos.setXYZ(i, lx, archY, lz);
      }
      g.rotateY(ang);
      g.translate(1.25, tier.yOff, 0.2);
      g.computeVertexNormals();
      parts.push(g);
    }
  });
  return mergeSimpleGeos(parts);
}

/** Builds a realistic broadleaf trunk with flared root buttresses, main fork, and secondary limbs. */
function buildBroadleafTrunkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.32, 0.76, 5.2, 8);
  main.translate(0, 2.6, 0);
  parts.push(main);

  // Flared root buttresses at base
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.4;
    const root = new THREE.CylinderGeometry(0.16, 0.34, 1.6, 5);
    root.translate(0, 0.65, 0);
    root.rotateZ(-0.42);
    root.rotateY(ang);
    root.translate(Math.cos(ang) * 0.35, 0, Math.sin(ang) * 0.35);
    parts.push(root);
  }

  // 4 primary + 3 upper secondary limbs holding the organic leaf canopy
  for (let b = 0; b < 4; b++) {
    const ang = (b / 4) * Math.PI * 2 + 0.35;
    const br = new THREE.CylinderGeometry(0.13, 0.28, 3.8, 6);
    br.translate(0, 1.9, 0);
    br.rotateZ(0.46 + (b % 2) * 0.14);
    br.rotateY(ang);
    br.translate(0, 4.1, 0);
    parts.push(br);
  }
  return mergeSimpleGeos(parts);
}

/** Builds 9 asymmetric multi-depth organic leaf-cluster clusters forming a lush natural broadleaf crown. */
function buildBroadleafCanopyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const clusters: Array<[number, number, number, number]> = [
    [0, 7.6, 0, 5.4],
    [2.05, 6.6, 1.15, 4.3],
    [-1.9, 6.75, 1.0, 4.2],
    [0.25, 6.55, -2.05, 4.4],
    [-0.5, 9.1, -0.15, 4.0],
    [1.45, 8.35, -1.1, 3.7],
    [-1.35, 8.15, -1.25, 3.6],
    [0.85, 6.1, 1.75, 3.5],
    [-0.9, 6.0, -1.45, 3.4],
  ];
  clusters.forEach(([cx, cy, cz, sz], idx) => {
    for (let k = 0; k < 2; k++) {
      const card = new THREE.PlaneGeometry(sz, sz * 0.92);
      card.rotateY(idx * 0.92 + k * (Math.PI * 0.5));
      card.rotateX(k === 0 ? 0.26 : -0.24);
      card.translate(cx, cy, cz);
      parts.push(card);
    }
    const cap = new THREE.PlaneGeometry(sz * 0.94, sz * 0.94);
    cap.rotateX(-Math.PI * 0.5 + (idx % 2 === 0 ? 0.16 : -0.16));
    cap.rotateY(idx * 1.1);
    cap.translate(cx, cy + sz * 0.15, cz);
    parts.push(cap);
  });
  return mergeSimpleGeos(parts);
}

/** Builds a tall 9-tier conical conifer / spruce crown with drooping outer bough tips & spire leader. */
function buildConiferCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers: Array<[number, number, number]> = [
    [2.2, 6.3, 6],
    [3.5, 5.6, 6],
    [4.8, 4.8, 5],
    [6.1, 4.0, 5],
    [7.4, 3.2, 5],
    [8.6, 2.5, 4],
    [9.7, 1.85, 4],
    [10.7, 1.35, 3],
    [11.4, 0.95, 3],
  ];
  tiers.forEach(([y, span, count], ti) => {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + ti * 0.68;
      const g = new THREE.PlaneGeometry(span, span * 0.74);
      g.rotateX(-Math.PI * 0.3);
      g.rotateY(ang);
      g.translate(Math.sin(ang) * span * 0.17, y, Math.cos(ang) * span * 0.17);
      parts.push(g);
    }
  });
  return mergeSimpleGeos(parts);
}

/** Builds a multi-angle crossed bush or grass tuft geometry. */
function buildCrossedCardGeo(w: number, h: number, cards = 3): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h * 0.5, 0);
    if (cards >= 4 && i % 2 === 1) g.rotateX(0.14);
    g.rotateY((i / cards) * Math.PI);
    parts.push(g);
  }
  return mergeSimpleGeos(parts);
}

export interface TreePlacement {
  x: number;
  z: number;
  y?: number;
  scale: number;
  rot: number;
  species: 'palm' | 'broadleaf' | 'conifer';
  tint?: number;
}

export interface ForestBuild {
  group: THREE.Group;
  wind: WindUniforms;
  bushMesh: THREE.InstancedMesh | null;
  dispose: () => void;
}

/** Builds GPU-instanced multi-species forest with textured bark, normal-mapped alpha-cutout foliage & live wind sway. */
export function buildInstancedForest(
  trees: TreePlacement[],
  bushes: Array<{ x: number; z: number; y?: number; scale: number; rot: number; tint?: number }>,
  grass: Array<{ x: number; z: number; y?: number; scale: number; rot: number }>,
  textures?: ProceduralTextureSet | null,
  castShadow = false
): ForestBuild {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const wind: WindUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 },
  };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const barkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures?.barkMap || null,
      normalMap: textures?.barkNormalMap || null,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.92,
      metalness: 0.0,
    })
  );

  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures?.leafClusterMap || null,
      normalMap: textures?.foliageNormalMap || null,
      normalScale: new THREE.Vector2(0.65, 0.65),
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02,
    })
  );
  attachWindSway(leafMat, wind, 1.0, 0.68, 4.5);

  const coniferLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures?.coniferBoughMap || textures?.leafClusterMap || null,
      normalMap: textures?.foliageNormalMap || null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.76,
      metalness: 0.02,
    })
  );
  attachWindSway(coniferLeafMat, wind, 0.85, 0.52, 2.0);

  const palmLeafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures?.palmFrondMap || null,
      normalMap: textures?.foliageNormalMap || null,
      normalScale: new THREE.Vector2(0.5, 0.5),
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.58,
      metalness: 0.04,
    })
  );
  attachWindSway(palmLeafMat, wind, 1.35, 0.72, 8.2);

  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8ebaa,
      map: textures?.grassTuftMap || null,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
    })
  );
  attachWindSway(grassMat, wind, 0.8, 0.5, 0.05);

  const _d = new THREE.Object3D();
  const _c = new THREE.Color();

  const palms = trees.filter((t) => t.species === 'palm');
  const broad = trees.filter((t) => t.species === 'broadleaf');
  const conif = trees.filter((t) => t.species === 'conifer');

  if (palms.length > 0) {
    const pTrunk = new THREE.InstancedMesh(trackGeo(buildPalmTrunkGeo()), barkMat, palms.length);
    const pCrown = new THREE.InstancedMesh(trackGeo(buildPalmCrownGeo()), palmLeafMat, palms.length);
    palms.forEach((t, i) => {
      const leanX = Math.sin(t.rot * 3.1 + i * 1.7) * 0.055;
      const leanZ = Math.cos(t.rot * 2.3 + i * 2.1) * 0.055;
      _d.position.set(t.x, (t.y ?? 0) - 0.1, t.z);
      _d.rotation.set(leanX, t.rot, leanZ);
      _d.scale.setScalar(t.scale);
      _d.updateMatrix();
      pTrunk.setMatrixAt(i, _d.matrix);
      pCrown.setMatrixAt(i, _d.matrix);
      _c.setHex(t.tint ?? (i % 3 === 0 ? 0xd8f0c8 : i % 3 === 1 ? 0xc2e6a8 : 0xe0f2be));
      pCrown.setColorAt(i, _c);
    });
    pTrunk.castShadow = castShadow;
    pTrunk.computeBoundingSphere();
    pCrown.computeBoundingSphere();
    if (pCrown.instanceColor) pCrown.instanceColor.needsUpdate = true;
    group.add(pTrunk, pCrown);
  }

  if (broad.length > 0) {
    const bTrunk = new THREE.InstancedMesh(trackGeo(buildBroadleafTrunkGeo()), barkMat, broad.length);
    const bCrown = new THREE.InstancedMesh(trackGeo(buildBroadleafCanopyGeo()), leafMat, broad.length);
    broad.forEach((t, i) => {
      const leanX = Math.sin(t.rot * 2.7 + i * 1.3) * 0.04;
      const leanZ = Math.cos(t.rot * 1.9 + i * 2.9) * 0.04;
      _d.position.set(t.x, (t.y ?? 0) - 0.1, t.z);
      _d.rotation.set(leanX, t.rot, leanZ);
      _d.scale.set(t.scale * (0.96 + (i % 5) * 0.03), t.scale, t.scale * (0.96 + ((i + 2) % 5) * 0.03));
      _d.updateMatrix();
      bTrunk.setMatrixAt(i, _d.matrix);
      bCrown.setMatrixAt(i, _d.matrix);
      _c.setHex(t.tint ?? (i % 4 === 0 ? 0x85b368 : i % 4 === 1 ? 0x72a158 : i % 4 === 2 ? 0x92be6f : 0x9bb363));
      bCrown.setColorAt(i, _c);
    });
    bTrunk.castShadow = castShadow;
    bTrunk.computeBoundingSphere();
    bCrown.computeBoundingSphere();
    if (bCrown.instanceColor) bCrown.instanceColor.needsUpdate = true;
    group.add(bTrunk, bCrown);
  }

  if (conif.length > 0) {
    const cTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.56, 11.4, 7));
    cTrunkGeo.translate(0, 5.7, 0);
    const cTrunk = new THREE.InstancedMesh(cTrunkGeo, barkMat, conif.length);
    const cCrown = new THREE.InstancedMesh(trackGeo(buildConiferCrownGeo()), coniferLeafMat, conif.length);
    conif.forEach((t, i) => {
      const leanX = Math.sin(t.rot * 2.1 + i * 1.1) * 0.032;
      const leanZ = Math.cos(t.rot * 3.3 + i * 1.5) * 0.032;
      _d.position.set(t.x, (t.y ?? 0) - 0.1, t.z);
      _d.rotation.set(leanX, t.rot, leanZ);
      _d.scale.setScalar(t.scale);
      _d.updateMatrix();
      cTrunk.setMatrixAt(i, _d.matrix);
      cCrown.setMatrixAt(i, _d.matrix);
      _c.setHex(t.tint ?? (i % 3 === 0 ? 0xc2ecbc : i % 3 === 1 ? 0x9bd69e : 0x86c290));
      cCrown.setColorAt(i, _c);
    });
    cTrunk.castShadow = castShadow;
    cTrunk.computeBoundingSphere();
    cCrown.computeBoundingSphere();
    if (cCrown.instanceColor) cCrown.instanceColor.needsUpdate = true;
    group.add(cTrunk, cCrown);
  }

  let bushMeshRef: THREE.InstancedMesh | null = null;
  if (bushes.length > 0) {
    const bushMesh = new THREE.InstancedMesh(
      trackGeo(buildCrossedCardGeo(3.0, 2.1, 4)),
      leafMat,
      bushes.length
    );
    bushes.forEach((b, i) => {
      _d.position.set(b.x, (b.y ?? 0) - 0.06, b.z);
      _d.rotation.set(0, b.rot, 0);
      _d.scale.setScalar(b.scale);
      _d.updateMatrix();
      bushMesh.setMatrixAt(i, _d.matrix);
      _c.setHex(b.tint ?? (i % 3 === 0 ? 0x6f9e55 : i % 3 === 1 ? 0x7eaa5e : 0x5c8b47));
      bushMesh.setColorAt(i, _c);
    });
    bushMesh.computeBoundingSphere();
    if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
    bushMeshRef = bushMesh;
    group.add(bushMesh);
  }

  if (grass.length > 0) {
    const grassMesh = new THREE.InstancedMesh(
      trackGeo(buildCrossedCardGeo(1.95, 1.05, 3)),
      grassMat,
      grass.length
    );
    grass.forEach((g, i) => {
      _d.position.set(g.x, (g.y ?? 0) - 0.04, g.z);
      _d.rotation.set(0, g.rot, 0);
      _d.scale.setScalar(g.scale);
      _d.updateMatrix();
      grassMesh.setMatrixAt(i, _d.matrix);
      _c.setHex(i % 3 === 0 ? 0xd4e6a3 : i % 3 === 1 ? 0xc2d88e : 0xe0eba8);
      grassMesh.setColorAt(i, _c);
    });
    grassMesh.computeBoundingSphere();
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    group.add(grassMesh);
  }

  return {
    group,
    wind,
    bushMesh: bushMeshRef,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export interface AnimatedWaterSurface {
  mesh: THREE.Mesh;
  update: (
    time: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    fogColor: THREE.Color,
    fogDensity: number,
    rainIntensity?: number
  ) => void;
  dispose: () => void;
}

/** Flowing GLSL water surface with multi-directional wave normals, raindrop ripples, Fresnel sky reflection, sun glint & shore foam. */
export function createAnimatedWaterSurface(
  width: number,
  length: number,
  flowSpeed = 1.0,
  shallowColorHex = 0x1e6073,
  deepColorHex = 0x0b2a47
): AnimatedWaterSurface {
  const geo = new THREE.PlaneGeometry(width, length, 24, 32);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlowSpeed: { value: flowSpeed },
      uRain: { value: 0 },
      uShallowColor: { value: new THREE.Color(shallowColorHex) },
      uDeepColor: { value: new THREE.Color(deepColorHex) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4df) },
      uSkyColor: { value: new THREE.Color(0x7cb6e8) },
      uFogColor: { value: new THREE.Color(0x7cb6e8) },
      uFogDensity: { value: 0.001 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlowSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vUv = uv;
        vec3 p = position;
        float t = uTime * uFlowSpeed;
        // Gentle real-time surface swell
        p.y += sin(p.x * 0.14 + t * 1.4) * 0.08 + cos(p.z * 0.09 - t * 1.1) * 0.09;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlowSpeed;
      uniform float uRain;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      float wave(vec2 p, float t) {
        return sin(p.x * 0.32 + t) * 0.32 +
               cos(p.y * 0.27 - t * 1.25) * 0.32 +
               sin((p.x + p.y) * 0.44 + t * 1.6) * 0.2 +
               cos((p.x - p.y * 1.3) * 0.65 - t * 1.9) * 0.11 +
               sin((p.x * 1.9 - p.y * 1.4) * 0.9 + t * 2.5) * 0.05;
      }

      float rainRipples(vec2 p, float t) {
        vec2 cell = floor(p * 0.65);
        vec2 f = fract(p * 0.65) - 0.5;
        float rnd = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
        float phase = fract(t * 0.85 + rnd);
        float d = length(f);
        float ring = sin((d - phase * 0.48) * 42.0) * exp(-abs(d - phase * 0.48) * 18.0);
        return ring * (1.0 - phase) * step(0.18, rnd);
      }

      void main() {
        float t = uTime * uFlowSpeed;
        vec2 wp = vWorldPos.xz;
        float e = 0.35;
        float h0 = wave(wp * 0.65 + vec2(0.0, -t * 1.8), t);
        float hx = wave((wp + vec2(e, 0.0)) * 0.65 + vec2(0.0, -t * 1.8), t);
        float hz = wave((wp + vec2(0.0, e)) * 0.65 + vec2(0.0, -t * 1.8), t);
        if (uRain > 0.01) {
          float rr = rainRipples(wp, uTime) * uRain * 0.26;
          float rx = rainRipples(wp + vec2(0.12, 0.0), uTime) * uRain * 0.26;
          float rz = rainRipples(wp + vec2(0.0, 0.12), uTime) * uRain * 0.26;
          h0 += rr;
          hx += rx;
          hz += rz;
        }
        vec3 n = normalize(vec3((h0 - hx) * 1.15, 1.0, (h0 - hz) * 1.15));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, n)), 3.2);
        fresnel = clamp(fresnel * 0.92 + 0.08, 0.08, 0.95);

        // Shallow edge tint & soft shoreline foam
        float edgeDist = min(vUv.x, 1.0 - vUv.x);
        float shallowMask = 1.0 - smoothstep(0.0, 0.18, edgeDist);
        vec3 waterBody = mix(uDeepColor, uShallowColor, shallowMask);

        // Blend body with sky reflection
        vec3 col = mix(waterBody, uSkyColor * 0.95, fresnel);

        // Crisp HDR sun specular sparkle across moving wave crests
        vec3 halfV = normalize(normalize(uSunDir) + viewDir);
        float spec = pow(max(0.0, dot(n, halfV)), 96.0);
        col += uSunColor * spec * 1.95;

        // Subtle flowing foam streaks near river banks
        float foamNoise = sin(wp.y * 0.35 - t * 2.2 + wp.x * 0.5) * 0.5 + 0.5;
        float foam = smoothstep(0.09, 0.0, edgeDist) * smoothstep(0.35, 0.85, foamNoise) * 0.58;
        col = mix(col, vec3(0.88, 0.94, 0.98), foam);

        float fogFactor = 1.0 - exp(-pow(uFogDensity * vFogDepth, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.94));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;

  return {
    mesh,
    update: (time, sunDir, sunColor, skyColor, fogColor, fogDensity, rainIntensity = 0) => {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uRain.value = Math.max(0, Math.min(1, rainIntensity));
      mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      mat.uniforms.uSunColor.value.copy(sunColor);
      mat.uniforms.uSkyColor.value.copy(skyColor);
      mat.uniforms.uFogColor.value.copy(fogColor);
      mat.uniforms.uFogDensity.value = fogDensity;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** Realistic displaced horizon mountain range with elevation-blended forest, rock & snow caps. */
export function createDistantMountainRing(
  innerRadius: number,
  outerRadius: number,
  maxHeight: number,
  theme: 'alpine' | 'desert' | 'coastal' | 'metro' | 'forest' | 'grandprix',
  textures?: ProceduralTextureSet | null,
  segsAng = 128
): { mesh: THREE.Mesh; dispose: () => void } {
  const segsRad = segsAng < 90 ? 5 : 8;
  const geo = new THREE.RingGeometry(innerRadius, outerRadius, segsAng, segsRad);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const lowCol = new THREE.Color(
    theme === 'desert' ? 0xb58657 : theme === 'alpine' || theme === 'forest' ? 0x2c4f2b : 0x3f5b3a
  );
  const rockCol = new THREE.Color(theme === 'desert' ? 0x8f5b38 : 0x3b495d);
  const peakCol = new THREE.Color(
    theme === 'desert' ? 0xdcb07d : theme === 'metro' ? 0x64748b : 0xf8fbff
  );
  const _c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const t = Math.max(0, Math.min(1, (r - innerRadius) / (outerRadius - innerRadius)));
    const ang = Math.atan2(z, x);

    // Multi-harmonic alpine ridge profile with dramatic jagged snow-capped peak
    const ridge1 = Math.abs(Math.sin(ang * 5.0 + 0.4));
    const ridge2 = Math.abs(Math.cos(ang * 11.0 - 0.9)) * 0.62;
    const ridge3 = Math.sin(ang * 23.0 + t * 5.0) * 0.28;
    const ridge4 = Math.cos(ang * 39.0 - t * 3.5) * 0.14;
    const env = Math.sin(t * Math.PI);
    const h = Math.pow(Math.max(0, ridge1 + ridge2 + ridge3 + ridge4), 1.48) * maxHeight * env - 2.5;

    pos.setY(i, Math.max(-2.5, h));

    const hNorm = Math.max(0, Math.min(1, h / (maxHeight * 0.78)));
    const snowStart =
      theme === 'alpine' ? 0.28 : theme === 'forest' || theme === 'grandprix' || theme === 'coastal' ? 0.42 : 0.72;
    if (hNorm < snowStart) {
      _c.copy(lowCol).lerp(rockCol, hNorm / snowStart);
    } else {
      const st = Math.pow((hNorm - snowStart) / (1 - snowStart), 0.58);
      _c.copy(rockCol).lerp(peakCol, st);
    }
    colors[i * 3] = _c.r;
    colors[i * 3 + 1] = _c.g;
    colors[i * 3 + 2] = _c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: textures?.terrainNormalMap || null,
    roughnessMap: textures?.terrainRoughnessMap || null,
    aoMap: textures?.terrainAoMap || null,
    aoMapIntensity: 0.65,
    roughness: 0.93,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export interface MovingCloudDome {
  mesh: THREE.Mesh;
  update: (
    time: number,
    windSpeed: number,
    cloudCover: number,
    dayAmount: number,
    duskAmount: number,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    anchorX: number,
    anchorZ: number,
    sunDir?: THREE.Vector3
  ) => void;
  dispose: () => void;
}

/**
 * Full procedural atmospheric sky dome featuring:
 * - Rayleigh zenith-to-horizon sky gradient
 * - Mie solar glow & crisp HDR sun disc
 * - Nighttime moon disc & twinkling multi-layer starfield
 * - Sunlit drifting volumetric clouds responding to wind & weather
 */
export function createMovingCloudDome(): MovingCloudDome {
  const geo = new THREE.SphereGeometry(1220, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCloudCover: { value: 0.35 },
      uDay: { value: 1.0 },
      uDusk: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4df) },
      uHorizonColor: { value: new THREE.Color(0x9bc4e6) },
      uZenithColor: { value: new THREE.Color(0x285f9e) },
      uLitColor: { value: new THREE.Color(0xffffff) },
      uShadowColor: { value: new THREE.Color(0x94a3b8) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uCloudCover;
      uniform float uDay;
      uniform float uDusk;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uZenithColor;
      uniform vec3 uLitColor;
      uniform vec3 uShadowColor;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p *= 2.12;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float elev = max(0.0, dir.y);

        // 1. Atmospheric Rayleigh sky gradient (zenith -> horizon)
        float gradT = pow(1.0 - elev, 2.3);
        vec3 sky = mix(uZenithColor, uHorizonColor, gradT);

        // 2. Solar Mie scattering glow & crisp HDR sun disc
        vec3 sunDir = normalize(uSunDir);
        float sunCos = max(0.0, dot(dir, sunDir));
        float mie = pow(sunCos, 6.0) * (0.28 + uDusk * 0.65) + pow(sunCos, 42.0) * 0.45;
        float sunDisc = smoothstep(0.9985, 0.9996, sunCos) * (0.65 + uDay * 0.85);
        sky += uSunColor * (mie * (0.35 + uDay * 0.65) * (1.0 - uCloudCover * 0.55));
        sky += uSunColor * sunDisc * (1.9 * (1.0 - uCloudCover * 0.72));

        // 3. Nighttime Moon Disc & Twinkling Starfield
        float night = clamp(1.0 - uDay * 1.15, 0.0, 1.0);
        if (night > 0.02) {
          vec3 moonDir = normalize(vec3(-sunDir.x, max(0.28, abs(sunDir.y) * 0.85 + 0.25), -sunDir.z));
          float moonCos = max(0.0, dot(dir, moonDir));
          float moonDisc = smoothstep(0.9984, 0.9991, moonCos);
          float moonHalo = pow(moonCos, 24.0) * 0.28;
          sky += vec3(0.76, 0.86, 1.0) * (moonDisc * 1.35 + moonHalo) * night * (1.0 - uCloudCover * 0.75);

          // Twinkling stars above horizon
          vec2 starGrid = floor(dir.xz / max(0.18, elev + 0.12) * 95.0);
          float starSeed = hash(starGrid);
          float starMask = step(0.992, starSeed) * smoothstep(0.08, 0.35, elev);
          float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + starSeed * 62.0);
          sky += vec3(0.88, 0.93, 1.0) * starMask * twinkle * night * (1.0 - uCloudCover * 0.85) * 1.1;
        }

        // 4. Crisp fluffy sunlit white cumulus clouds against vibrant blue sky
        float safeElev = max(0.03, dir.y);
        vec2 uv = dir.xz / (safeElev + 0.16) * 1.38;
        uv += vec2(uTime * 0.022, uTime * 0.009);

        float n = fbm(uv);
        float thresh = mix(0.56, 0.24, clamp(uCloudCover, 0.0, 1.0));
        float cov = smoothstep(thresh, thresh + 0.18, n);
        float horizonFade = smoothstep(0.02, 0.18, dir.y);
        float cloudAlpha = cov * horizonFade * 0.96;

        float shade = smoothstep(thresh, thresh + 0.3, n);
        vec3 cloudCol = mix(uShadowColor, uLitColor, shade * 0.88 + 0.12);
        // Bright sunlit rim around cloud edges
        cloudCol += uSunColor * pow(sunCos, 4.0) * (1.0 - shade * 0.45) * 0.35 * (0.35 + uDay * 0.65);
        sky = mix(sky, cloudCol, cloudAlpha);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    transparent: false,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  const _lit = new THREE.Color();
  const _sh = new THREE.Color();
  const _zen = new THREE.Color();
  const _dayCloud = new THREE.Color(0xffffff);

  return {
    mesh,
    update: (time, windSpeed, cloudCover, dayAmount, duskAmount, sunColor, skyColor, ax, az, sunDir) => {
      mesh.position.set(ax, -18, az);
      const speed = 0.65 + Math.min(3.5, windSpeed * 0.18);
      mat.uniforms.uTime.value = time * speed;
      mat.uniforms.uCloudCover.value = cloudCover;
      mat.uniforms.uDay.value = dayAmount;
      mat.uniforms.uDusk.value = duskAmount;
      if (sunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      mat.uniforms.uSunColor.value.copy(sunColor);
      mat.uniforms.uHorizonColor.value.copy(skyColor);
      _zen.copy(skyColor).offsetHSL(0.015, 0.14, dayAmount > 0.2 ? -0.24 : -0.04);
      mat.uniforms.uZenithColor.value.copy(_zen);

      _lit.set(0x1e283b).lerp(_dayCloud, dayAmount);
      if (duskAmount > 0.05) _lit.lerp(sunColor, duskAmount * 0.68);
      _sh.set(0x7fb4e8).lerp(skyColor, 0.35).multiplyScalar(0.72 + dayAmount * 0.22);
      mat.uniforms.uLitColor.value.copy(_lit);
      mat.uniforms.uShadowColor.value.copy(_sh);
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// Fast deterministic 2D terrain noise helpers
function terrainHash(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 53.3) * 43758.5453123;
  return n - Math.floor(n);
}

function terrainNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = terrainHash(ix, iz, seed);
  const b = terrainHash(ix + 1, iz, seed);
  const c = terrainHash(ix, iz + 1, seed);
  const d = terrainHash(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function terrainFbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * terrainNoise(x * freq, z * freq, seed + i * 17.7);
    freq *= 2.07;
    amp *= 0.48;
  }
  return sum;
}

export interface ProceduralTerrainBuild {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  getHeightAt: (x: number, z: number) => number;
  riverCenter: { x: number; z: number; angle: number; width: number; length: number; waterY: number } | null;
  dispose: () => void;
}

/**
 * Generates a real displaced 3D procedural terrain mesh (hills, valleys, mountain ridges,
 * coastal slopes, and river channels) that smoothly feathers down around the track ribbon
 * so asphalt & kerbs never clip through hills.
 */
export function buildProceduralTrackTerrain(opts: {
  samples: Array<{ x: number; y: number; z: number }>;
  bounds: { centerX: number; centerZ: number; radius: number };
  barrierHalfWidth: number;
  biome: 'grandprix' | 'alpine' | 'coastal' | 'desert' | 'metro' | 'forest';
  textures: ProceduralTextureSet | null;
  aoEnabled: boolean;
  segments: number;
  seed?: number;
}): ProceduralTerrainBuild {
  const { samples, bounds, barrierHalfWidth, biome, textures, aoEnabled, segments } = opts;
  const seed = opts.seed ?? 42;
  const terrainSize = Math.max(2200, bounds.radius * 4.4);
  const seg = Math.max(64, Math.min(168, segments));
  const cellSizeWorld = terrainSize / seg;

  // Pre-compute spatial buckets for track samples so 20k vertex distance queries run in ~4ms
  const cellSize = 42;
  const buckets = new Map<string, number[]>();
  let minSampleY = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const sp = samples[i];
    if (sp.y < minSampleY) minSampleY = sp.y;
    const gx = Math.floor(sp.x / cellSize);
    const gz = Math.floor(sp.z / cellSize);
    const key = `${gx},${gz}`;
    let arr = buckets.get(key);
    if (!arr) {
      arr = [];
      buckets.set(key, arr);
    }
    arr.push(i);
  }
  if (!Number.isFinite(minSampleY)) minSampleY = 0;

  const queryTrackProximity = (wx: number, wz: number): { dist: number; roadY: number } => {
    const gx = Math.floor(wx / cellSize);
    const gz = Math.floor(wz / cellSize);
    let bestSq = Infinity;
    let bestY = minSampleY;
    // Search 3x3 neighborhood first (~126m span)
    for (let ox = -2; ox <= 2; ox++) {
      for (let oz = -2; oz <= 2; oz++) {
        const list = buckets.get(`${gx + ox},${gz + oz}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const sp = samples[list[k]];
          const dx = wx - sp.x;
          const dz = wz - sp.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestSq) {
            bestSq = dSq;
            bestY = sp.y;
          }
        }
      }
    }
    if (bestSq < Infinity) return { dist: Math.sqrt(bestSq), roadY: bestY };
    // Coarse stride fallback for far horizon vertices
    const step = Math.max(1, Math.floor(samples.length / 48));
    for (let i = 0; i < samples.length; i += step) {
      const sp = samples[i];
      const dx = wx - sp.x;
      const dz = wz - sp.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        bestY = sp.y;
      }
    }
    return { dist: Math.sqrt(bestSq), roadY: bestY };
  };

  // Bright cerulean alpine lake flanking the LEFT side of the starting straight vista
  const sp0 = samples[0];
  const sp1 = samples[Math.min(1, samples.length - 1)];
  const rawDx = sp1.x - sp0.x;
  const rawDz = sp1.z - sp0.z;
  const rawLen = Math.hypot(rawDx, rawDz) || 1;
  const spFwdX = rawDx / rawLen;
  const spFwdZ = rawDz / rawLen;
  const spRightX = -spFwdZ;
  const spRightZ = spFwdX;
  const spLeftX = -spRightX;
  const spLeftZ = -spRightZ;
  const hasRiver = biome === 'forest' || biome === 'alpine' || biome === 'grandprix';
  const riverAngle = Math.atan2(spLeftZ, spLeftX);
  const lakeDist = barrierHalfWidth + 62;
  const riverCenter = hasRiver
    ? {
        x: sp0.x + spLeftX * lakeDist + spFwdX * 110,
        z: sp0.z + spLeftZ * lakeDist + spFwdZ * 110,
        angle: riverAngle + Math.PI * 0.5,
        width: biome === 'alpine' ? 105 : 88,
        length: terrainSize * 0.85,
        waterY: Math.min(sp0.y, minSampleY) - 1.5,
      }
    : null;

  const amp =
    biome === 'alpine'
      ? 48
      : biome === 'forest'
        ? 26
        : biome === 'desert'
          ? 24
          : biome === 'coastal'
            ? 17
            : biome === 'grandprix'
              ? 18
              : 4.5;

  const flatR = Math.max(barrierHalfWidth + 12.0, cellSizeWorld * 0.9);
  const blendR = flatR + Math.max(38.0, cellSizeWorld * 1.45);

  const getHeightAt = (wx: number, wz: number): number => {
    const prox = queryTrackProximity(wx, wz);
    const trackBaseY = prox.roadY - 0.92;

    // Multi-octave rolling hills + ridgelines
    const scale = biome === 'alpine' ? 0.0054 : 0.0044;
    const nBase = terrainFbm(wx * scale + 11.3, wz * scale - 7.1, seed, 4);
    const ridge = 1.0 - Math.abs(terrainFbm(wx * scale * 1.45 - 3.7, wz * scale * 1.45 + 9.2, seed + 41, 3) * 2 - 1);
    const valley = (terrainNoise(wx * 0.0022 + 2.1, wz * 0.0022 + 4.9, seed + 83) - 0.46) * 2.0;

    let rawH =
      biome === 'alpine'
        ? (nBase - 0.3) * amp + Math.pow(ridge, 1.75) * (amp * 0.78) + valley * 8.0
        : biome === 'desert'
          ? (nBase - 0.42) * amp + Math.pow(ridge, 2.2) * (amp * 0.55)
          : (nBase - 0.42) * amp + ridge * (amp * 0.35) + valley * (amp * 0.25);

    // Raise dramatic rocky cliff wall safely outside the flattened road corridor
    if (hasRiver && prox.dist > flatR + 10) {
      const dx0 = wx - sp0.x;
      const dz0 = wz - sp0.z;
      const rightSide = dx0 * spRightX + dz0 * spRightZ;
      const forwardAlong = dx0 * spFwdX + dz0 * spFwdZ;
      if (rightSide > barrierHalfWidth + 24 && forwardAlong > -80 && forwardAlong < 380) {
        const cliffRamp = THREE.MathUtils.smoothstep(rightSide, barrierHalfWidth + 24, barrierHalfWidth + 88);
        const alongMask =
          THREE.MathUtils.smoothstep(forwardAlong, -80, -10) *
          (1 - THREE.MathUtils.smoothstep(forwardAlong, 280, 380));
        rawH = Math.max(rawH, cliffRamp * alongMask * (biome === 'alpine' ? 56 : 36));
      }
    }

    // Coastal biome slopes gracefully toward the ocean side (+X)
    if (biome === 'coastal') {
      const seaSlope = (wx - (bounds.centerX + bounds.radius * 0.45)) * 0.06;
      if (seaSlope > 0) {
        rawH = Math.min(rawH, -0.35 - Math.min(5.5, seaSlope));
      }
    }

    // Carve lake basin cleanly along the left vista outside track corridor
    let riverFlatten = 0;
    let riverFloorY = trackBaseY;
    if (riverCenter && prox.dist > flatR + 8) {
      const rx = wx - riverCenter.x;
      const rz = wz - riverCenter.z;
      const perpX = Math.cos(riverAngle);
      const perpZ = Math.sin(riverAngle);
      const alongX = -perpZ;
      const alongZ = perpX;
      const along = rx * alongX + rz * alongZ;
      const meander = Math.sin(along * 0.0055 + seed) * 18 + Math.cos(along * 0.013) * 8;
      const distToRiver = Math.abs(rx * perpX + rz * perpZ - meander);
      const halfRiver = riverCenter.width * 0.56;
      if (distToRiver < halfRiver + 24) {
        const t = THREE.MathUtils.smoothstep(distToRiver, halfRiver * 0.65, halfRiver + 24);
        riverFlatten = 1 - t;
        riverFloorY = riverCenter.waterY - (1 - t) * 2.6;
      }
    }

    const hillY = trackBaseY + rawH;
    const terrainWithRiver = THREE.MathUtils.lerp(hillY, riverFloorY, riverFlatten);
    if (prox.dist <= flatR) return trackBaseY;
    const roadMask = THREE.MathUtils.smoothstep(prox.dist, flatR, blendR);
    return THREE.MathUtils.lerp(trackBaseY, terrainWithRiver, roadMask);
  };

  const geo = new THREE.PlaneGeometry(terrainSize, terrainSize, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const colLow = new THREE.Color(
    biome === 'desert' ? 0xb59167 : biome === 'alpine' ? 0x4b634a : biome === 'metro' ? 0x2d323b : 0x456339
  );
  const colMid = new THREE.Color(
    biome === 'desert' ? 0x99704a : biome === 'alpine' ? 0x5c685e : biome === 'metro' ? 0x3b424c : 0x5a7043
  );
  const colRock = new THREE.Color(
    biome === 'desert' ? 0x855537 : biome === 'metro' ? 0x474f5c : 0x676b73
  );
  const colSnow = new THREE.Color(0xeef5fc);
  const colBank = new THREE.Color(biome === 'desert' ? 0xc9a87a : 0x635744);
  const _c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = bounds.centerX + lx;
    const wz = bounds.centerZ + lz;
    const h = getHeightAt(wx, wz);
    pos.setY(i, h);
  }

  // Exact quad-corner depression pass: guarantee every terrain triangle touching
  // the road corridor sits strictly below the asphalt ribbon at every quality level.
  const cols = seg + 1;
  const halfSize = terrainSize * 0.5;
  const clearWorld = barrierHalfWidth + 10.5;
  for (let i = 0; i < samples.length; i++) {
    const sp = samples[i];
    const minCol = Math.max(0, Math.floor((sp.x - bounds.centerX - clearWorld + halfSize) / cellSizeWorld));
    const maxCol = Math.min(seg, Math.ceil((sp.x - bounds.centerX + clearWorld + halfSize) / cellSizeWorld));
    const minRow = Math.max(0, Math.floor((sp.z - bounds.centerZ - clearWorld + halfSize) / cellSizeWorld));
    const maxRow = Math.min(seg, Math.ceil((sp.z - bounds.centerZ + clearWorld + halfSize) / cellSizeWorld));
    const floorY = sp.y - 0.95;
    for (let r = minRow; r <= maxRow; r++) {
      const rowOff = r * cols;
      for (let c = minCol; c <= maxCol; c++) {
        const idx = rowOff + c;
        if (pos.getY(idx) > floorY) pos.setY(idx, floorY);
      }
    }
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = bounds.centerX + lx;
    const wz = bounds.centerZ + lz;
    const h = pos.getY(i);
    const ny = norm.getY(i);
    const slope = Math.max(0, 1 - ny);

    const patchNoise = terrainNoise(wx * 0.015, wz * 0.015, seed + 12);
    _c.copy(colLow).lerp(colMid, patchNoise);

    // Riverbank soil / sand transition
    if (riverCenter && h < riverCenter.waterY + 1.1) {
      const bankT = 1 - THREE.MathUtils.clamp((h - (riverCenter.waterY - 0.5)) / 1.6, 0, 1);
      _c.lerp(colBank, bankT * 0.72);
    }

    // Steep rocky cliff face color blend
    if (slope > 0.14) {
      const rockT = THREE.MathUtils.smoothstep(slope, 0.14, 0.36);
      _c.lerp(colRock, rockT);
    }

    // High alpine snow cap blend
    if (biome === 'alpine' && h > 14 && slope < 0.42) {
      const snowT = THREE.MathUtils.smoothstep(h, 14, 28) * (1 - slope * 1.6);
      _c.lerp(colSnow, Math.max(0, snowT));
    }

    colors[i * 3] = _c.r;
    colors[i * 3 + 1] = _c.g;
    colors[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures?.terrainMap || null,
    normalMap: textures?.terrainNormalMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures?.terrainRoughnessMap || null,
    aoMap: textures?.terrainAoMap || null,
    aoMapIntensity: aoEnabled ? 0.78 : 0,
    roughness: 0.94,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(bounds.centerX, 0, bounds.centerZ);
  mesh.receiveShadow = true;

  return {
    mesh,
    material,
    getHeightAt,
    riverCenter,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/** Builds craggy organic displaced rock/cliff geometry for GPU instancing. */
export function buildCraggyRockGeo(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.78 + terrainNoise(x * 2.7 + 4.1, z * 2.7 + y * 1.9, 91) * 0.44;
    pos.setXYZ(i, x * n, y * (0.72 + n * 0.35), z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

export interface HousePlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  d: number;
  wallTint: number;
  roofTint: number;
}

/**
 * Builds GPU-instanced multi-part realistic houses & roadside village buildings
 * (stucco/window facade walls, pitched gable roofs, concrete foundations) in just 3 draw calls.
 */
export function buildInstancedBuildings(
  placements: HousePlacement[],
  textures: ProceduralTextureSet | null,
  castShadow: boolean
): { group: THREE.Group; wallMat: THREE.MeshStandardMaterial; dispose: () => void } {
  const group = new THREE.Group();
  const wallGeo = new THREE.BoxGeometry(1, 1, 1);
  wallGeo.translate(0, 0.5, 0);

  // 4-sided pyramid pitched gable/hip roof centered above wall top
  const roofGeo = new THREE.ConeGeometry(0.78, 0.48, 4);
  roofGeo.rotateY(Math.PI * 0.25);
  roofGeo.translate(0, 0.24, 0);

  const baseGeo = new THREE.BoxGeometry(1.06, 0.14, 1.06);
  baseGeo.translate(0, 0.07, 0);

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures?.facadeMap || null,
    normalMap: textures?.facadeNormalMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    emissive: new THREE.Color(0xffd79e),
    emissiveMap: textures?.buildingEmissiveMap || null,
    emissiveIntensity: 0.05,
    roughness: 0.82,
    metalness: 0.06,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: textures?.terrainNormalMap || null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.78,
    metalness: 0.08,
  });

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x52525b,
    roughness: 0.92,
    metalness: 0.04,
  });

  const n = placements.length;
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, n);
  const roofs = new THREE.InstancedMesh(roofGeo, roofMat, n);
  const bases = new THREE.InstancedMesh(baseGeo, baseMat, n);
  walls.castShadow = castShadow;
  walls.receiveShadow = true;
  roofs.castShadow = castShadow;
  roofs.receiveShadow = true;

  const _d = new THREE.Object3D();
  const _c = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const b = placements[i];
    _d.position.set(b.x, b.y - 0.28, b.z);
    _d.rotation.set(0, b.yaw, 0);
    _d.scale.set(b.w, b.h + 0.14, b.d);
    _d.updateMatrix();
    walls.setMatrixAt(i, _d.matrix);

    _d.scale.set(b.w * 1.03, Math.max(1.15, b.h * 0.45), b.d * 1.03);
    _d.updateMatrix();
    bases.setMatrixAt(i, _d.matrix);

    _d.position.set(b.x, b.y - 0.14 + b.h, b.z);
    _d.scale.set(b.w * 1.1, Math.max(2.0, b.h * 0.56), b.d * 1.1);
    _d.updateMatrix();
    roofs.setMatrixAt(i, _d.matrix);

    _c.setHex(b.wallTint);
    walls.setColorAt(i, _c);
    _c.setHex(b.roofTint);
    roofs.setColorAt(i, _c);
  }
  walls.computeBoundingSphere();
  roofs.computeBoundingSphere();
  bases.computeBoundingSphere();
  if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
  if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;

  group.add(bases, walls, roofs);
  return {
    group,
    wallMat,
    dispose: () => {
      wallGeo.dispose();
      roofGeo.dispose();
      baseGeo.dispose();
      wallMat.dispose();
      roofMat.dispose();
      baseMat.dispose();
    },
  };
}


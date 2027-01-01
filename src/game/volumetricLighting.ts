import * as THREE from 'three';

const _dummy = new THREE.Object3D();

const BEAM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING
      vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vec4 mvPos = viewMatrix * worldPos;
      vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    #else
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vNormalView = normalize(normalMatrix * normal);
    #endif
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BEAM_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uDust;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    vec3 V = normalize(vViewPos);
    // Soft Fresnel fade so cone edges never look like hard geometry
    float edge = pow(abs(dot(normalize(vNormalView), V)), 1.65);
    // Distance falloff from lamp apex (vUv.y = 1) down to beam end (vUv.y = 0)
    float axial = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
    float distAtten = pow(vUv.y, 1.35);
    // Subtle drifting mist/dust scattering bands
    float dustWave = 0.85 + 0.15 * sin(vUv.y * 14.0 - uTime * 1.8 + vUv.x * 6.2831);
    float scatter = mix(1.0, dustWave, clamp(uDust, 0.0, 1.0));
    float alpha = edge * axial * distAtten * uIntensity * scatter;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`;

export function createVolumetricBeamMaterial(
  colorHex: number,
  initialIntensity = 0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: initialIntensity },
      uTime: { value: 0 },
      uDust: { value: 0.2 },
    },
    vertexShader: BEAM_VERTEX_SHADER,
    fragmentShader: BEAM_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export interface HeadlightVolumetricRig {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  update: (strength: number, fogOrDust: number, time: number, visible: boolean) => void;
  dispose: () => void;
}

export function createHeadlightVolumetricCones(): HeadlightVolumetricRig {
  const group = new THREE.Group();
  const material = createVolumetricBeamMaterial(0xfff1d0, 0);

  // Cone tip sits near headlight lens; wide end projects forward along +Z
  const coneGeo = new THREE.CylinderGeometry(0.14, 2.35, 19, 14, 1, true);
  // Orient apex at origin extending toward +Z
  coneGeo.translate(0, -9.5, 0);
  coneGeo.rotateX(Math.PI / 2);

  const left = new THREE.Mesh(coneGeo, material);
  left.position.set(0.68, 0.72, 2.15);
  left.rotation.x = 0.06;
  left.frustumCulled = false;

  const right = new THREE.Mesh(coneGeo, material);
  right.position.set(-0.68, 0.72, 2.15);
  right.rotation.x = 0.06;
  right.frustumCulled = false;

  group.add(left, right);
  group.visible = false;

  return {
    group,
    material,
    update: (strength, fogOrDust, time, visible) => {
      const target = strength * (0.14 + Math.min(1, fogOrDust) * 0.28);
      group.visible = visible && target > 0.008;
      if (!group.visible) return;
      material.uniforms.uIntensity.value = target;
      material.uniforms.uDust.value = fogOrDust;
      material.uniforms.uTime.value = time;
    },
    dispose: () => {
      coneGeo.dispose();
      material.dispose();
    },
  };
}

export interface InstancedStreetlightBeams {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
  update: (nightOrFog: number, fogOrDust: number, time: number, visible: boolean) => void;
  dispose: () => void;
}

export function createInstancedStreetlightCones(
  positions: Array<{ x: number; y: number; z: number }>,
  height = 8.4,
  radiusBottom = 4.6
): InstancedStreetlightBeams {
  const geo = new THREE.CylinderGeometry(0.28, radiusBottom, height, 10, 1, true);
  const material = createVolumetricBeamMaterial(0xffdf9e, 0);
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, positions.length));
  positions.forEach((p, idx) => {
    _dummy.position.set(p.x, p.y - height * 0.5, p.z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    mesh.setMatrixAt(idx, _dummy.matrix);
  });
  mesh.count = positions.length;
  mesh.computeBoundingSphere();
  mesh.visible = false;

  return {
    mesh,
    material,
    update: (nightOrFog, fogOrDust, time, visible) => {
      const target = nightOrFog * (0.08 + Math.min(1, fogOrDust) * 0.22);
      mesh.visible = visible && positions.length > 0 && target > 0.006;
      if (!mesh.visible) return;
      material.uniforms.uIntensity.value = target;
      material.uniforms.uDust.value = fogOrDust;
      material.uniforms.uTime.value = time;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

export interface SunVolumetricRig {
  group: THREE.Group;
  update: (params: {
    anchorX: number;
    anchorY: number;
    anchorZ: number;
    sunPos: THREE.Vector3;
    sunColor: THREE.Color;
    dayAmount: number;
    duskAmount: number;
    fogOrDust: number;
    overcast: number;
    time: number;
    enabled: boolean;
  }) => void;
  dispose: () => void;
}

const SUN_HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUN_HALO_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    float d = length(p) * 2.0;
    float core = exp(-d * d * 18.0);
    float corona = exp(-d * 3.8) * 0.55;
    float a = (core + corona) * uIntensity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function createSunVolumetricSystem(): SunVolumetricRig {
  const group = new THREE.Group();

  // Instanced atmospheric god-ray shafts fanning downward from the sun direction
  const shaftCount = 7;
  const shaftGeo = new THREE.CylinderGeometry(1.6, 22, 160, 8, 1, true);
  const shaftMat = createVolumetricBeamMaterial(0xffe6b8, 0);
  const shafts = new THREE.InstancedMesh(shaftGeo, shaftMat, shaftCount);
  shafts.frustumCulled = false;

  for (let i = 0; i < shaftCount; i++) {
    const spread = (i - (shaftCount - 1) * 0.5) * 26;
    const zOff = ((i % 3) - 1) * 22;
    _dummy.position.set(spread, 0, zOff);
    _dummy.rotation.set(0.08 * ((i % 2) ? 1 : -1), 0, -0.06 * (i - 3));
    _dummy.scale.set(0.85 + (i % 3) * 0.25, 1.0, 0.85 + (i % 2) * 0.25);
    _dummy.updateMatrix();
    shafts.setMatrixAt(i, _dummy.matrix);
  }
  shafts.computeBoundingSphere();

  // Soft atmospheric scattering sun disc/halo
  const haloGeo = new THREE.PlaneGeometry(180, 180);
  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xffe4ad) },
      uIntensity: { value: 0.45 },
    },
    vertexShader: SUN_HALO_VERTEX,
    fragmentShader: SUN_HALO_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.frustumCulled = false;

  group.add(shafts, halo);
  group.visible = false;

  const dirVec = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();

  return {
    group,
    update: ({
      anchorX,
      anchorY,
      anchorZ,
      sunPos,
      sunColor,
      dayAmount,
      duskAmount,
      fogOrDust,
      overcast,
      time,
      enabled,
    }) => {
      if (!enabled || dayAmount <= 0.04) {
        group.visible = false;
        return;
      }
      group.visible = true;

      // Compute normalized vector pointing toward sun
      dirVec.set(sunPos.x - anchorX, sunPos.y - anchorY, sunPos.z - anchorZ).normalize();

      // Position scattering halo far along sun vector
      halo.position.set(
        anchorX + dirVec.x * 520,
        anchorY + Math.max(40, dirVec.y * 520),
        anchorZ + dirVec.z * 520
      );
      halo.lookAt(anchorX, anchorY, anchorZ);
      haloMat.uniforms.uColor.value.copy(sunColor);
      haloMat.uniforms.uIntensity.value =
        (0.28 + duskAmount * 0.42 + fogOrDust * 0.25) * dayAmount * (1 - overcast * 0.6);

      // Align volumetric god-ray shafts along sun angle when hazy, foggy, dusty, or golden hour
      const shaftStrength =
        dayAmount * (0.045 + duskAmount * 0.095 + Math.min(1, fogOrDust) * 0.14) * (1 - overcast * 0.45);
      shafts.visible = shaftStrength > 0.012;
      if (shafts.visible) {
        shafts.position.set(
          anchorX + dirVec.x * 75,
          anchorY + Math.max(36, dirVec.y * 75),
          anchorZ + dirVec.z * 75
        );
        quat.setFromUnitVectors(upVec, dirVec);
        shafts.quaternion.copy(quat);
        shaftMat.uniforms.uColor.value.copy(sunColor);
        shaftMat.uniforms.uIntensity.value = shaftStrength;
        shaftMat.uniforms.uDust.value = fogOrDust;
        shaftMat.uniforms.uTime.value = time;
      }
    },
    dispose: () => {
      shaftGeo.dispose();
      shaftMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
}

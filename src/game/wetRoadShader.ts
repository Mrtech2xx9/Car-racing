import * as THREE from 'three';

export interface WetRoadUniforms {
  uTime: { value: number };
  uWetness: { value: number };
  uRain: { value: number };
  uReflections: { value: number };
  uPlanarStrength: { value: number };
  uReflectMap: { value: THREE.Texture };
  uReflectMatrix: { value: THREE.Matrix4 };
}

let sharedFallbackBlackTex: THREE.DataTexture | null = null;

export function getWetRoadFallbackTexture(): THREE.DataTexture {
  if (sharedFallbackBlackTex) return sharedFallbackBlackTex;
  const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  sharedFallbackBlackTex = tex;
  return tex;
}

export function createWetRoadUniforms(): WetRoadUniforms {
  return {
    uTime: { value: 0 },
    uWetness: { value: 0 },
    uRain: { value: 0 },
    uReflections: { value: 1 },
    uPlanarStrength: { value: 0 },
    uReflectMap: { value: getWetRoadFallbackTexture() },
    uReflectMatrix: { value: new THREE.Matrix4() },
  };
}

/**
 * Patches a MeshPhysicalMaterial with wet-road puddle noise, raindrop normal ripples,
 * and real-time planar Reflector sampling blended via grazing-angle Fresnel.
 */
export function attachWetRoadShader(
  mat: THREE.MeshPhysicalMaterial,
  roadUniforms: WetRoadUniforms
): void {
  mat.customProgramCacheKey = () => 'wet_road_pbr_planar_v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = roadUniforms.uTime;
    shader.uniforms.uWetness = roadUniforms.uWetness;
    shader.uniforms.uRain = roadUniforms.uRain;
    shader.uniforms.uReflections = roadUniforms.uReflections;
    shader.uniforms.uPlanarStrength = roadUniforms.uPlanarStrength;
    shader.uniforms.uReflectMap = roadUniforms.uReflectMap;
    shader.uniforms.uReflectMatrix = roadUniforms.uReflectMatrix;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mat4 uReflectMatrix;
        varying vec3 vRoadWorldPos;
        varying vec4 vReflectCoord;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 roadWPos = modelMatrix * vec4(transformed, 1.0);
        vRoadWorldPos = roadWPos.xyz;
        vReflectCoord = uReflectMatrix * roadWPos;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWetness;
        uniform float uRain;
        uniform float uReflections;
        uniform float uPlanarStrength;
        uniform sampler2D uReflectMap;
        varying vec3 vRoadWorldPos;
        varying vec4 vReflectCoord;
        float roadHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
            mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetAmt = clamp(uWetness, 0.0, 1.0);
        float puddleN = roadNoise(vRoadWorldPos.xz * 0.09) * 0.65 + roadNoise(vRoadWorldPos.xz * 0.24) * 0.35;
        float puddleMask = smoothstep(0.42 - wetAmt * 0.26, 0.72 - wetAmt * 0.14, puddleN) * wetAmt;
        float glossMask = clamp(puddleMask * uReflections, 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.045, glossMask);
        diffuseColor.rgb *= mix(1.0, 0.62, puddleMask * 0.85);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 rippleOffset = vec2(0.0);
        if (uRain > 0.08 && uWetness > 0.15) {
          vec2 rGrid = vRoadWorldPos.xz * 1.45;
          vec2 rCell = fract(rGrid) - 0.5;
          float rSeed = roadHash(floor(rGrid));
          float rPhase = fract(uTime * 1.85 + rSeed * 6.2831);
          float rDist = length(rCell);
          float ripple = sin(rDist * 38.0 - rPhase * 12.0) * exp(-rDist * 7.5) * (1.0 - rPhase);
          rippleOffset = rCell * ripple * uRain;
          normal = normalize(normal + vec3(rippleOffset.x, 0.0, rippleOffset.y) * 0.38);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if (uPlanarStrength > 0.01 && vReflectCoord.w > 0.001) {
          vec2 reflUv = vReflectCoord.xy / vReflectCoord.w;
          if (reflUv.x >= 0.0 && reflUv.x <= 1.0 && reflUv.y >= 0.0 && reflUv.y <= 1.0) {
            vec2 distortedUv = clamp(reflUv + rippleOffset * 0.018, 0.002, 0.998);
            vec3 planarRefl = texture2D(uReflectMap, distortedUv).rgb;
            float ndotv = clamp(dot(normalize(geometryNormal), geometryViewDir), 0.0, 1.0);
            float fresnel = 0.24 + 0.76 * pow(1.0 - ndotv, 2.4);
            float reflWeight = clamp((0.22 + glossMask * 0.78) * fresnel * uPlanarStrength, 0.0, 0.92);
            reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, planarRefl, reflWeight);
          }
        }`
      );
  };
}

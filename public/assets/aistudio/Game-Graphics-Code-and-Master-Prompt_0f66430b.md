# Game Graphics: Code + Master Prompt (Three.js)

> ഈ code ഓടിച്ച് പരീക്ഷിച്ചിട്ടില്ല. Three.js-ന്റെ പുതിയ version ഉദ്ദേശിച്ച് എഴുതിയതാണ്. ഓരോ ഭാഗമായി ചേർത്ത് test ചെയ്യൂ.

## 0. Setup

```js
import * as THREE from 'three';
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 3000);
camera.position.set(0, 3, 8);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
sun.position.set(-40, 30, -60);
sun.castShadow = true;
scene.add(sun);
```

## 1. Blender Geometry / Detailed 3D Objects

Blender-ൽ: Bevel + Weighted Normal modifier, `Ctrl+A` → Apply transforms, Export → glTF (.glb), "Apply Modifiers" on.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
new GLTFLoader().load('car.glb', ({ scene: car }) => {
  car.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  scene.add(car);
});
```

## 2. PBR, Normal Maps, Roughness Maps

```js
function noiseMaps(size = 256, strength = 2) {
  const h = Float32Array.from({ length: size * size }, Math.random);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  const tex = fill => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      img.data.set([...fill(x, y), 255], (y * size + x) * 4);
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 100);
    return t;
  };
  return {
    normalMap: tex((x, y) => {
      const n = new THREE.Vector3((at(x-1,y) - at(x+1,y)) * strength,
        (at(x,y+1) - at(x,y-1)) * strength, 1).normalize();
      return [(n.x*.5+.5)*255, (n.y*.5+.5)*255, (n.z*.5+.5)*255];
    }),
    roughnessMap: tex((x, y) => { const v = 150 + at(x, y) * 100; return [v, v, v]; })
  };
}
const carPaint = new THREE.MeshPhysicalMaterial({
  color: 0xc8102e, metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 });
```

## 3. GPU Instancing

```js
const trees = new THREE.InstancedMesh(
  new THREE.ConeGeometry(2, 6, 8), new THREE.MeshStandardMaterial({ color: 0x2f6b2f }), 500);
const d = new THREE.Object3D();
for (let i = 0; i < 500; i++) {
  d.position.set((i % 2 ? 1 : -1) * (10 + Math.random() * 30), 3, -Math.random() * 800);
  d.scale.setScalar(0.6 + Math.random());
  d.updateMatrix(); trees.setMatrixAt(i, d.matrix);
}
scene.add(trees);
```

## 4. HDRI Sky + Global Illumination

Poly Haven-ൽ നിന്ന് `.hdr` ഫയൽ എടുക്കാം. WebGL-ൽ യഥാർത്ഥ real-time GI ഇല്ല. Environment light + hemisphere light കൊണ്ട് അതിന് സമാനമായ ഫലം ഉണ്ടാക്കുന്നു.

```js
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
new HDRLoader().load('sky.hdr', hdr => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = scene.environment = hdr;
});
scene.add(new THREE.HemisphereLight(0x9fc9ff, 0x4a3f2a, 0.5));
```

## 5. Planar Reflections (നനഞ്ഞ റോഡ്)

```js
import { Reflector } from 'three/addons/objects/Reflector.js';
const geo = new THREE.PlaneGeometry(14, 1000);
const mirror = new Reflector(geo, { textureWidth: 512, textureHeight: 512 });
mirror.rotation.x = -Math.PI / 2;
const road = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
  color: 0x222226, transparent: true, opacity: 0.82, ...noiseMaps() }));
road.rotation.x = -Math.PI / 2; road.position.y = 0.02; road.receiveShadow = true;
scene.add(mirror, road);
```

## 6. Subsurface Scattering (ഇലകൾ, ലളിതമായ രീതി)

```js
const leaf = new THREE.MeshStandardMaterial({ color: 0x4c8c32, side: THREE.DoubleSide });
leaf.onBeforeCompile = s => {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `
    #include <lights_fragment_end>
    #if NUM_DIR_LIGHTS > 0
      float back = pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 3.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * 0.6;
    #endif`);
};
trees.material = leaf;
```

## 7. Particles: Dust, Smoke, Rain

```js
function particles(count, color, size, spread, opacity) {
  const p = new Float32Array(count * 3).map(() => (Math.random() - 0.5) * spread);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({
    color, size, transparent: true, opacity, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts); return pts;
}
const rain = particles(4000, 0xaaccff, 0.06, 60, 0.6);
const dust = particles(300, 0xb59a72, 0.25, 3, 0.35);  // വണ്ടിയുടെ പുറകിൽ
const smoke = particles(150, 0xdddddd, 0.6, 2, 0.25);  // drift ചെയ്യുമ്പോൾ
function fall(pts, dt, speed) {
  const a = pts.geometry.attributes.position;
  for (let i = 0; i < a.count; i++) {
    let y = a.getY(i) - speed * dt;
    if (y < -5) y += 35;
    a.setY(i, y);
  }
  a.needsUpdate = true;
}
```

## 8. Bloom + Motion Blur (Speed Effect)

```js
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.4, 0.85));
const blur = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv;
    void main(){ vec2 dir=vUv-0.5; float edge=dot(dir,dir); vec4 c=vec4(0.0);
      for(int i=0;i<8;i++) c+=texture2D(tDiffuse, vUv-dir*edge*amount*float(i)/8.0);
      gl_FragColor=c/8.0; }`
});
composer.addPass(blur);
composer.addPass(new OutputPass());
```

## 9. Game loop

```js
let speed = 0, last = performance.now();  // speed: 0–1, നിങ്ങളുടെ physics-ൽ നിന്ന്
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  fall(rain, dt, 25);
  blur.uniforms.amount.value = speed * 0.35;
  camera.fov = 65 + speed * 15; camera.updateProjectionMatrix();
  composer.render();
});
```

---

## MASTER PROMPT

ഇത് copy ചെയ്ത്, [ ] ഭാഗങ്ങൾ മാറ്റി ഉപയോഗിക്കൂ.

```text
You are a senior Three.js game graphics engineer.
Project: [game name / repo link]. Platform: [mobile / desktop / both].

Upgrade the graphics with:
1. Detailed 3D geometry (Blender .glb models, bevelled edges)
2. PBR materials with normal and roughness maps
3. GPU instancing for repeated objects
4. HDRI sky with image-based lighting
5. Natural indirect lighting (environment + hemisphere + baked AO)
6. Planar reflections on wet roads
7. Subsurface-style backlighting for leaves
8. Particles: dust, tyre smoke, rain
9. Bloom for lights
10. Speed-based motion blur and FOV change

Rules:
- Read the existing code first and list what already exists.
- Keep all current features. Replace only the parts you upgrade.
- Add one feature at a time; after each, build, test and report changed files.
- Add Low / Medium / High quality settings. Low turns off reflections and bloom.
- Target [30 fps on mobile / 60 fps on desktop].
- If something cannot be tested or needs assets, say so clearly.
```

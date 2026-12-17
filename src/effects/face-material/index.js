// Face Material component: covers 8th Wall's tracked face mesh with an animated
// chrome / liquid / glaze material. Native 8th Wall Face Effects, no add-ons.
//
//   const fx = createCameraFx()                       // optional: live camera reflections
//   const face = createFaceMaterial({preset: 'veneno', fx})
//   startExperience({mode: 'face', modules: [fx.pipelineModule(), face.pipelineModule()]})
//   face.set({roughness: 0.2})                        // live tweaks
//   face.setPreset('wetGlaze')
//
// Shading model (all optional, mixed per preset):
//   env chrome     - MeshPhysicalMaterial metal/clearcoat reflecting an environment map
//   camera chrome  - the live camera, bent by the surface normal and colour-graded
//                    (copper "liquid skin"), with optional RGB fringing
//   mask           - 'cutout' shows the material only inside the mask; 'twoTone' uses
//                    the mask to switch between two chrome colours (VENENO)
//   extras         - iridescent rim, normal wobble, warp, droplets, drips, edge fade

import * as THREE from 'three'
import {PRESETS} from './presets.js'
import {loadMask} from './masks.js'
import {NOISE, CAMERA_HEADER} from '../../shaders/common.js'
import {createEnvironment} from '../../core/environment.js'

const vec3 = hex => new THREE.Color(hex)

const buildMaterial = (opts, uniforms, fx = null) => {
  const useCamera = !!fx
  const additive = opts.blend === 'additive'
  const mat = new THREE.MeshPhysicalMaterial({
    color: additive ? new THREE.Color(0, 0, 0) : new THREE.Color(opts.color),
    ior: opts.ior || 1.5,
    metalness: opts.metalness,
    roughness: opts.roughness,
    clearcoat: opts.clearcoat || 0,
    clearcoatRoughness: opts.clearcoatRoughness || 0,
    iridescence: opts.iridescence || 0,
    iridescenceIOR: opts.iridescenceIOR || 1.3,
    iridescenceThicknessMinimum: (opts.iridescenceThickness || [100, 400])[0],
    iridescenceThicknessMaximum: (opts.iridescenceThickness || [100, 400])[1],
    transparent: true,
    opacity: opts.opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, useCamera ? fx.uniforms : {})

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aEdge;
        uniform float uFaceTime; uniform float uWarp; uniform float uWarpScale;
        uniform float uWarpSpeed; uniform float uFaceSize;
        varying vec2 vFaceUv;
        varying float vEdge;
        ${NOISE}`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        vFaceUv = uv;
        vEdge = aEdge;
        vec3 np = position / uFaceSize * uWarpScale;
        float wn = snoise(vec3(np.xy, np.z + uFaceTime * uWarpSpeed));
        transformed += normal * wn * uWarp * uFaceSize * smoothstep(0.0, 1.0, aEdge);`)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${useCamera ? CAMERA_HEADER : ''}
        uniform float uFaceTime; uniform float uWobble; uniform float uWobbleScale;
        uniform float uHasMask; uniform sampler2D uMask; uniform float uMaskMode;
        uniform float uMaskEdge; uniform float uMaskNoise;
        uniform vec3 uColorB; uniform float uRoughnessB; uniform float uCamReflectB;
        uniform float uCamReflect; uniform float uCamWarp; uniform float uCamFringe; uniform float uCamBlur;
        uniform vec3 uCamTint; uniform float uCamSat; uniform float uCamContrast; uniform float uCamGain;
        uniform vec3 uRamp0; uniform vec3 uRamp1; uniform vec3 uRamp2; uniform float uRampMix;
        uniform float uSpecBoost; uniform float uRimIri; uniform float uEdgeFade;
        uniform float uDrips; uniform float uDripOffset; uniform float uDroplets; uniform float uDropletSize;
        varying vec2 vFaceUv;
        varying float vEdge;
        float maskV = 0.0;
        ${NOISE}
        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        vec2 hash22(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.xx + p3.yz) * p3.zy);
        }
        // Drip streaks: thin trails ending in a bead, sliding down (v = 1 is the forehead).
        float dripHeight(vec2 uv) {
          float cols = 38.0;
          float cell = floor(uv.x * cols);
          float h = hash12(vec2(cell, 3.7));
          if (h < 0.45) return 0.0;
          float cx = (cell + 0.3 + 0.4 * hash12(vec2(cell, 9.1))) / cols;
          float dx = abs(uv.x - cx) * cols;
          float len = 0.12 + h * 0.3;
          float head = 1.0 - fract(h * 13.1 + uDripOffset * (0.5 + h));
          float y = uv.y - head;
          float body = step(0.0, y) * step(y, len) * smoothstep(0.22, 0.0, dx);
          float bead = smoothstep(0.45, 0.0, length(vec2(dx, y * cols * 0.6)));
          return max(body * (1.0 - y / len) * 0.8, bead);
        }
        // Water droplets: small round beads, denser on the upper face.
        float droplets(vec2 uv, out vec2 dropNormal) {
          dropNormal = vec2(0.0);
          float total = 0.0;
          for (int layer = 0; layer < 2; layer++) {
            float scale = layer == 0 ? 70.0 : 120.0;
            vec2 g = uv * scale;
            vec2 id = floor(g);
            vec2 f = fract(g) - 0.5;
            vec2 o = hash22(id + float(layer) * 17.0) - 0.5;
            float density = mix(0.35, 1.0, smoothstep(0.35, 0.85, uv.y)) * uDroplets * (layer == 0 ? 1.0 : 0.6);
            if (hash12(id + 3.0 * float(layer)) > density) continue;
            float r = uDropletSize * (0.35 + pow(hash12(id + 7.0), 2.0) * 1.3) * (layer == 0 ? 1.0 : 0.6);
            vec2 d = f - o * 0.6;
            float k = smoothstep(r, r * 0.55, length(d));
            dropNormal += d / max(r, 1e-3) * k;
            // Light catches the upper-left of each bead.
            float spec = smoothstep(r * 0.45, 0.0, length(d - vec2(-0.3, 0.3) * r));
            total = max(total, spec * 0.85 + k * 0.15);
          }
          return total;
        }`)
      .replace('#include <alphamap_fragment>', `
        if (uHasMask > 0.5) {
          float m = texture2D(uMask, vFaceUv).r;
          m += snoise(vec3(vFaceUv * 7.0, uFaceTime * 0.35)) * uMaskNoise;
          maskV = smoothstep(0.5 - uMaskEdge, 0.5 + uMaskEdge, m);
          if (uMaskMode < 0.5) diffuseColor.a *= maskV;                     // cutout
          else diffuseColor.rgb = mix(diffuseColor.rgb, uColorB, maskV);    // two-tone
        }
        diffuseColor.a *= smoothstep(0.0, uEdgeFade, vEdge);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, uRoughnessB, maskV * step(0.5, uMaskMode));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + uWobble * 0.5 * vec3(
          snoise(vec3(vFaceUv * uWobbleScale, uFaceTime * 0.5)),
          snoise(vec3(vFaceUv * uWobbleScale + 11.0, uFaceTime * 0.5)), 0.0));
        float dropK = 0.0;
        if (uDroplets > 0.0) {
          vec2 dn;
          dropK = droplets(vFaceUv, dn);
          normal = normalize(normal + vec3(dn * 0.9, 0.0));
        }
        float dripK = 0.0;
        if (uDrips > 0.5) {
          dripK = dripHeight(vFaceUv);
          normal = normalize(normal + vec3(dFdx(dripK), dFdy(dripK), 0.0) * 4.0);
        }`)
      .replace('#include <opaque_fragment>', `
        float facing = clamp(normal.z, 0.0, 1.0);
        float fres = pow(1.0 - facing, 2.0);
        ${useCamera ? `
        // Live camera bent by the surface: liquid "skin chrome".
        float camAmt = uCamReflect * mix(1.0, uCamReflectB, maskV * step(0.5, uMaskMode));
        if (camAmt > 0.0) {
          vec2 suv = gl_FragCoord.xy / uResolution;
          vec2 bend = normal.xy * uCamWarp;
          // Soft blur removes skin detail so it reads as molten metal, not a photo.
          vec2 bl = vec2(uCamBlur, uCamBlur * uResolution.x / uResolution.y);
          vec3 camc = vec3(0.0);
          for (int k = 0; k < 4; k++) {
            vec2 o = bl * vec2(k == 0 ? 1.0 : k == 1 ? -1.0 : 0.0, k == 2 ? 1.0 : k == 3 ? -1.0 : 0.0);
            camc += vec3(
              sampleCamera(suv + o + bend * (1.0 + uCamFringe)).r,
              sampleCamera(suv + o + bend).g,
              sampleCamera(suv + o + bend * (1.0 - uCamFringe)).b) * 0.25;
          }
          float l = dot(camc, vec3(0.299, 0.587, 0.114));
          camc = mix(vec3(l), camc, uCamSat);
          camc = clamp((camc - 0.5) * uCamContrast + 0.5, 0.0, 1.0);
          // Optional 3-stop gradient map (dark / mid / light) for a uniform metal colour.
          float lg = clamp((l - 0.5) * uCamContrast + 0.5, 0.0, 1.0);
          vec3 ramp = lg < 0.5 ? mix(uRamp0, uRamp1, lg * 2.0) : mix(uRamp1, uRamp2, lg * 2.0 - 1.0);
          camc = mix(camc, ramp, uRampMix);
          // Camera pixels are sRGB; the material works in linear light.
          camc = pow(camc, vec3(2.2)) * uCamTint * uCamGain;
          // Only the brightest environment highlights sit on top, so the colour stays the face's.
          vec3 liquid = camc * (0.9 + fres * 0.5) + max(totalSpecular - 0.6, 0.0) * uSpecBoost;
          outgoingLight = mix(outgoingLight, liquid, camAmt);
        }` : ''}
        if (uRimIri > 0.0) {
          float n = snoise(vec3(vFaceUv * 3.0, uFaceTime * 0.3));
          vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (fres * 1.8 + n * 0.6 + vec3(0.0, 0.33, 0.67)));
          outgoingLight += rainbow * smoothstep(0.15, 0.8, fres + n * 0.2) * uRimIri;
        }
        if (uDroplets > 0.0) {
          // Bright speck where each bead catches the light.
          outgoingLight += vec3(1.0, 0.97, 0.92) * dropK * 1.2;
          diffuseColor.a = max(diffuseColor.a, dropK * 0.5);
        }
        if (uDrips > 0.5) {
          outgoingLight += vec3(1.0, 0.96, 0.9) * dripK * 0.35;
          diffuseColor.a = max(diffuseColor.a, dripK * 0.35);
        }
        #include <opaque_fragment>`)
  }
  return mat
}

// Rings of vertices from the mesh border (outline, eyes, mouth): 0 on the border, 1 inside.
// Used to fade the material out softly instead of a hard mask edge.
const edgeAttribute = (count, idx, rings = 3) => {
  const edges = new Map()
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  const adj = Array.from({length: count}, () => new Set())
  for (let i = 0; i < idx.length; i += 3) {
    const t = [idx[i], idx[i + 1], idx[i + 2]]
    for (let k = 0; k < 3; k++) {
      const a = t[k]
      const b = t[(k + 1) % 3]
      edges.set(key(a, b), (edges.get(key(a, b)) || 0) + 1)
      adj[a].add(b)
      adj[b].add(a)
    }
  }
  const dist = new Float32Array(count).fill(Infinity)
  let frontier = []
  edges.forEach((n, k) => {
    if (n !== 1) return
    k.split('_').map(Number).forEach((v) => {
      if (dist[v] !== 0) {
        dist[v] = 0
        frontier.push(v)
      }
    })
  })
  for (let r = 1; r <= rings && frontier.length; r++) {
    const next = []
    frontier.forEach(v => adj[v].forEach((w) => {
      if (dist[w] === Infinity) {
        dist[w] = r
        next.push(w)
      }
    }))
    frontier = next
  }
  return dist.map(d => Math.min(1, d / rings))
}

const buildGeometry = ({pointsPerDetection, indices, uvs}) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  const uv = new Float32Array(pointsPerDetection * 2)
  uvs.forEach((p, i) => {
    uv[i * 2] = p.u
    uv[i * 2 + 1] = p.v
  })
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const idx = []
  indices.forEach(t => idx.push(t.a, t.b, t.c))
  geometry.setIndex(idx)
  geometry.setAttribute('aEdge', new THREE.BufferAttribute(edgeAttribute(pointsPerDetection, idx), 1))
  return geometry
}

// Pass `fx` (a createCameraFx() instance, added to the pipeline before this module) for the
// camera-chrome looks (liquidChrome, veneno, mirrorMelt). Without it they fall back to env chrome.
export const createFaceMaterial = ({fx = null, ...options} = {}) => {
  let opts = {...PRESETS[options.preset || 'liquidChrome'], ...options}

  const uniforms = {
    uFaceTime: {value: 0},
    uFaceSize: {value: 1},
    uWarp: {value: 0}, uWarpScale: {value: 1}, uWarpSpeed: {value: 0},
    uWobble: {value: 0}, uWobbleScale: {value: 6},
    uHasMask: {value: 0}, uMask: {value: null}, uMaskMode: {value: 0}, uMaskEdge: {value: 0.04}, uMaskNoise: {value: 0.05},
    uColorB: {value: new THREE.Color()}, uRoughnessB: {value: 0}, uCamReflectB: {value: 0},
    uCamReflect: {value: 0}, uCamWarp: {value: 0.1}, uCamFringe: {value: 0}, uCamBlur: {value: 0},
    uCamTint: {value: new THREE.Color(1, 1, 1)}, uCamSat: {value: 1}, uCamContrast: {value: 1}, uCamGain: {value: 1},
    uRamp0: {value: new THREE.Color()}, uRamp1: {value: new THREE.Color()}, uRamp2: {value: new THREE.Color()}, uRampMix: {value: 0},
    uSpecBoost: {value: 0.5}, uRimIri: {value: 0}, uEdgeFade: {value: 0.6},
    uDrips: {value: 0}, uDripOffset: {value: 0}, uDroplets: {value: 0}, uDropletSize: {value: 0.2},
  }

  let renderer = null
  let scene = null
  let material = null
  let geometry = null
  const faces = new Map()
  const envCache = {}
  const t0 = performance.now()
  let last = t0

  const applyUniforms = () => {
    const u = uniforms
    u.uWarp.value = opts.warp || 0
    u.uWarpScale.value = opts.warpScale || 1
    u.uWarpSpeed.value = opts.warpSpeed || 0
    u.uWobble.value = opts.normalWobble || 0
    u.uWobbleScale.value = opts.wobbleScale || 6
    u.uMaskMode.value = opts.maskMode === 'twoTone' ? 1 : 0
    u.uMaskEdge.value = opts.maskEdge ?? 0.04
    u.uMaskNoise.value = opts.maskNoise ?? 0.05
    u.uColorB.value = vec3(opts.colorB || opts.color)
    u.uRoughnessB.value = opts.roughnessB ?? opts.roughness
    u.uCamReflectB.value = opts.camReflectB ?? 1
    u.uCamReflect.value = fx ? (opts.camReflect || 0) : 0
    u.uCamWarp.value = opts.camWarp ?? 0.1
    u.uCamFringe.value = opts.camFringe || 0
    u.uCamBlur.value = opts.camBlur || 0
    u.uCamTint.value = vec3(opts.camTint || '#ffffff')
    u.uCamSat.value = opts.camSaturation ?? 1
    u.uCamContrast.value = opts.camContrast ?? 1
    u.uCamGain.value = opts.camGain ?? 1
    u.uSpecBoost.value = opts.specBoost ?? 0.5
    const ramp = opts.camRamp || ['#000000', '#808080', '#ffffff']
    // Ramp stops are applied to sRGB camera values, so keep them in sRGB.
    const srgb = hex => new THREE.Color().setStyle(hex, THREE.SRGBColorSpace).convertLinearToSRGB()
    u.uRamp0.value = srgb(ramp[0])
    u.uRamp1.value = srgb(ramp[1])
    u.uRamp2.value = srgb(ramp[2])
    u.uRampMix.value = opts.camRamp ? (opts.camRampMix ?? 1) : 0
    u.uRimIri.value = opts.rimIridescence || 0
    u.uEdgeFade.value = opts.edgeFade ?? 0.6
    u.uDrips.value = opts.drips ? 1 : 0
    u.uDroplets.value = opts.droplets || 0
    u.uDropletSize.value = opts.dropletSize || 0.2
  }

  const applyOptions = async () => {
    applyUniforms()
    const mask = await loadMask(opts.mask, opts.maskSeed)
    uniforms.uMask.value = mask
    uniforms.uHasMask.value = mask ? 1 : 0

    if (material) material.dispose()
    material = buildMaterial(opts, uniforms, fx)
    const envKey = opts.env
    if (!envCache[envKey]) envCache[envKey] = createEnvironment(renderer, envKey)
    material.envMap = await envCache[envKey]
    material.envMapIntensity = opts.envIntensity ?? 1
    faces.forEach(({mesh}) => { mesh.material = material })
  }

  const ensureFace = (id) => {
    if (faces.has(id)) return faces.get(id)
    const anchor = new THREE.Group()
    const g = geometry.clone()
    const mesh = new THREE.Mesh(g, material)
    mesh.frustumCulled = false
    anchor.add(mesh)
    anchor.visible = false
    scene.add(anchor)
    const entry = {anchor, mesh, geometry: g}
    faces.set(id, entry)
    return entry
  }

  const show = ({detail}) => {
    if (!geometry || !material) return
    const {anchor, geometry: g} = ensureFace(detail.id)
    const {position, rotation, scale, scaledWidth} = detail.transform
    anchor.position.set(position.x, position.y, position.z)
    anchor.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
    anchor.scale.setScalar(scale)
    // Face width in the mesh's own units (cheek to cheek: points 234-454), so warp
    // amounts mean the same thing at any distance.
    const a = detail.vertices[234]
    const b = detail.vertices[454]
    uniforms.uFaceSize.value = a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : (scaledWidth || 1)

    const pos = g.attributes.position.array
    const nor = g.attributes.normal.array
    detail.vertices.forEach((v, i) => {
      pos[i * 3] = v.x
      pos[i * 3 + 1] = v.y
      pos[i * 3 + 2] = v.z
    })
    detail.normals.forEach((n, i) => {
      nor[i * 3] = n.x
      nor[i * 3 + 1] = n.y
      nor[i * 3 + 2] = n.z
    })
    g.attributes.position.needsUpdate = true
    g.attributes.normal.needsUpdate = true
    anchor.visible = true
  }

  const hide = ({detail}) => {
    const f = faces.get(detail.id)
    if (f) f.anchor.visible = false
  }

  const pipelineModule = () => ({
    name: 'pak-face-material',
    onStart: () => {
      const xr = XR8.Threejs.xrScene()
      renderer = xr.renderer
      scene = xr.scene
      scene.add(new THREE.AmbientLight(0xffffff, 0.4))
      const key = new THREE.DirectionalLight(0xffffff, 1.2)
      key.position.set(0.5, 1, 1)
      scene.add(key)
      applyOptions()
    },
    onUpdate: () => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      uniforms.uFaceTime.value = (now - t0) / 1000
      uniforms.uDripOffset.value += dt * (opts.dripSpeed || 0)
    },
    listeners: [
      {event: 'facecontroller.faceloading', process: ({detail}) => { geometry = buildGeometry(detail) }},
      {event: 'facecontroller.facescanning', process: ({detail}) => { if (!geometry) geometry = buildGeometry(detail) }},
      {event: 'facecontroller.facefound', process: show},
      {event: 'facecontroller.faceupdated', process: show},
      {event: 'facecontroller.facelost', process: hide},
    ],
  })

  // Options that only change uniforms can update live without rebuilding the material.
  const REBUILD = ['preset', 'env', 'envIntensity', 'mask', 'maskSeed', 'blend', 'color', 'metalness', 'ior',
    'roughness', 'clearcoat', 'clearcoatRoughness', 'iridescence', 'iridescenceIOR', 'iridescenceThickness', 'opacity']

  return {
    pipelineModule,
    set: (changes) => {
      opts = {...opts, ...changes}
      if (!renderer) return null
      if (Object.keys(changes).some(k => REBUILD.includes(k))) return applyOptions()
      applyUniforms()
      return null
    },
    setPreset: (name, overrides = {}) => {
      opts = {...PRESETS[name], ...overrides}
      return renderer ? applyOptions() : null
    },
    get options() { return {...opts} },
    presets: Object.keys(PRESETS).filter(k => k !== 'chromePatches'),
  }
}

export {PRESETS as FACE_PRESETS}

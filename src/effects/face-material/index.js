// Face Material component: covers 8th Wall's tracked face mesh with an animated
// chrome / liquid / glaze material. Native 8th Wall Face Effects, no add-ons.
//
//   const fx = createCameraFx()                     // optional: live camera reflections
//   const face = createFaceMaterial({preset: 'chromePatches', fx})
//   startExperience({mode: 'face', modules: [fx.pipelineModule(), face.pipelineModule()]})
//   face.set({roughness: 0.2})   // live tweaks
//   face.setPreset('wetGlaze')

import * as THREE from 'three'
import {PRESETS} from './presets.js'
import {NOISE, CAMERA_HEADER} from '../../shaders/common.js'
import {createEnvironment} from '../../core/environment.js'

// ---- Procedural masks, drawn in face-UV space (white = material shows) ----

const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

const blob = (ctx, x, y, r, strength = 1) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, `rgba(255,255,255,${strength})`)
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

// Soft blobs summed together; the shader thresholds them into metaball-like shapes.
const proceduralMask = (kind, seed = 1, size = 512) => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'lighter'
  const rand = seeded(seed * 9973 + 1)

  if (kind === 'patches') {
    // Clusters around eyes, nose bridge, lips and cheeks, like the VENENO filter.
    const anchors = [[0.32, 0.42], [0.68, 0.42], [0.5, 0.5], [0.5, 0.72], [0.3, 0.6], [0.7, 0.6], [0.5, 0.28]]
    anchors.forEach(([ax, ay]) => {
      const n = 2 + Math.floor(rand() * 3)
      for (let i = 0; i < n; i++) {
        const x = (ax + (rand() - 0.5) * 0.12) * size
        const y = (ay + (rand() - 0.5) * 0.1) * size
        blob(ctx, x, y, (0.05 + rand() * 0.07) * size, 0.55)
      }
    })
  } else if (kind === 'melt') {
    // A chrome pool on one side of the face, running down in drips.
    const cx = 0.38
    const cy = 0.42
    for (let i = 0; i < 9; i++) {
      blob(ctx, (cx + (rand() - 0.5) * 0.2) * size, (cy + (rand() - 0.5) * 0.18) * size,
        (0.07 + rand() * 0.08) * size, 0.6)
    }
    for (let d = 0; d < 5; d++) {
      const x = cx + (rand() - 0.5) * 0.22
      const len = 0.12 + rand() * 0.25
      for (let t = 0; t < 1; t += 0.08) {
        blob(ctx, x * size, (cy + t * len) * size, (0.03 * (1 - t * 0.5)) * size, 0.5)
      }
    }
  }
  // Drawn like 8th Wall's face texture template (forehead at the top), so flipY stays true.
  return new THREE.CanvasTexture(canvas)
}

const loadMask = async (mask, seed) => {
  if (!mask) return null
  if (mask === 'patches' || mask === 'melt') return proceduralMask(mask, seed)
  // Paint custom masks on 8th Wall's face texture template: white = material, black = skin.
  return new THREE.TextureLoader().loadAsync(mask)
}

// ---- Material ----

const buildMaterial = (opts, uniforms, fx = null) => {
  const useCamera = !!fx
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opts.color),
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
    depthWrite: opts.opacity >= 1,
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, useCamera ? fx.uniforms : {})

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uFaceTime; uniform float uWarp; uniform float uWarpScale;
        uniform float uWarpSpeed; uniform float uFaceSize;
        varying vec2 vFaceUv;
        ${NOISE}`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        vFaceUv = uv;
        vec3 np = position / uFaceSize * uWarpScale;
        float wn = snoise(vec3(np.xy, np.z + uFaceTime * uWarpSpeed));
        transformed += normal * wn * uWarp * uFaceSize;`)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${useCamera ? CAMERA_HEADER : ''}
        uniform float uFaceTime; uniform float uWobble; uniform float uGlitter;
        uniform float uCamReflect; uniform float uCamWarp;
        uniform float uHasMask; uniform sampler2D uMask;
        uniform float uDrips; uniform float uDripOffset;
        varying vec2 vFaceUv;
        ${NOISE}
        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        // Height field of drip streaks: thin columns with a bead at the end.
        float dripHeight(vec2 uv) {
          float cols = 46.0;
          float cell = floor(uv.x * cols);
          float h = hash12(vec2(cell, 3.7));
          if (h < 0.55) return 0.0;
          float cx = (cell + 0.5) / cols;
          float dx = abs(uv.x - cx) * cols;
          float len = 0.15 + h * 0.35;
          float head = fract(h * 13.1 + uDripOffset * (0.6 + h));
          float y = uv.y - head;
          // Trail above the bead (v = 1 is the forehead), fading out towards its start.
          float body = step(0.0, y) * step(y, len) * smoothstep(0.35, 0.0, dx);
          float bead = smoothstep(0.55, 0.0, length(vec2(dx, y * cols * 0.7)));
          return max(body * (1.0 - y / len), bead);
        }`)
      .replace('#include <alphamap_fragment>', `
        if (uHasMask > 0.5) {
          float m = texture2D(uMask, vFaceUv).r;
          m += snoise(vec3(vFaceUv * 7.0, uFaceTime * 0.4)) * 0.06;
          diffuseColor.a *= smoothstep(0.42, 0.5, m);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + uWobble * 0.5 * vec3(
          snoise(vec3(vFaceUv * 6.0, uFaceTime * 0.5)),
          snoise(vec3(vFaceUv * 6.0 + 11.0, uFaceTime * 0.5)), 0.0));
        if (uDrips > 0.5) {
          float dh = dripHeight(vFaceUv);
          normal = normalize(normal + vec3(dFdx(dh), dFdy(dh), 0.0) * 6.0);
          diffuseColor.a = max(diffuseColor.a, dh * 0.6);
        }`)
      .replace('#include <opaque_fragment>', `
        ${useCamera ? `
        // Reflect the live camera, bent by the surface: skin-toned liquid chrome.
        if (uCamReflect > 0.0) {
          vec2 suv = gl_FragCoord.xy / uResolution;
          vec3 camc = sampleCamera(suv + normal.xy * uCamWarp).rgb;
          float fres = pow(1.0 - abs(normal.z), 2.0);
          vec3 liquid = camc * (0.95 + fres * 0.5) + totalSpecular * 0.35;
          outgoingLight = mix(outgoingLight, liquid, uCamReflect);
        }` : ''}
        if (uGlitter > 0.0) {
          vec2 g = floor(vFaceUv * 260.0);
          float r = hash12(g);
          float tw = 0.5 + 0.5 * sin(uFaceTime * 7.0 + r * 40.0);
          float s = step(0.985, r) * tw * tw * uGlitter;
          outgoingLight += vec3(1.0, 0.95, 0.8) * s;
          diffuseColor.a = max(diffuseColor.a, s);
        }
        #include <opaque_fragment>`)
  }
  return mat
}

// ---- Face mesh (geometry from 8th Wall's facescanning event) ----

const buildGeometry = ({pointsPerDetection, indices, uvs}) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  const uv = new Float32Array(uvs.length * 2)
  uvs.forEach((p, i) => {
    uv[i * 2] = p.u
    uv[i * 2 + 1] = p.v
  })
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const idx = new Array(indices.length * 3)
  indices.forEach((t, i) => {
    idx[i * 3] = t.a
    idx[i * 3 + 1] = t.b
    idx[i * 3 + 2] = t.c
  })
  geometry.setIndex(idx)
  return geometry
}

// Pass `fx` (a createCameraFx() instance, added to the pipeline before this module) to let
// the material reflect the live camera, which gives the skin-toned liquid look.
export const createFaceMaterial = ({fx = null, ...options} = {}) => {
  let opts = {...PRESETS[options.preset || 'liquidChrome'], ...options}

  const uniforms = {
    uFaceTime: {value: 0},
    uCamReflect: {value: opts.camReflect || 0},
    uCamWarp: {value: opts.camWarp || 0.1},
    uWarp: {value: opts.warp},
    uWarpScale: {value: opts.warpScale},
    uWarpSpeed: {value: opts.warpSpeed},
    uFaceSize: {value: 1},
    uWobble: {value: opts.normalWobble},
    uGlitter: {value: opts.glitter || 0},
    uHasMask: {value: 0},
    uMask: {value: null},
    uDrips: {value: opts.drips ? 1 : 0},
    uDripOffset: {value: 0},
  }

  let renderer = null
  let scene = null
  let material = null
  let geometry = null
  const faces = new Map()   // face id -> {anchor, mesh}
  const envCache = {}
  const t0 = performance.now()
  let last = t0

  const applyOptions = async () => {
    uniforms.uWarp.value = opts.warp
    uniforms.uWarpScale.value = opts.warpScale
    uniforms.uWarpSpeed.value = opts.warpSpeed
    uniforms.uWobble.value = opts.normalWobble
    uniforms.uGlitter.value = opts.glitter || 0
    uniforms.uDrips.value = opts.drips ? 1 : 0
    uniforms.uCamReflect.value = fx ? (opts.camReflect || 0) : 0
    uniforms.uCamWarp.value = opts.camWarp || 0.1

    const mask = await loadMask(opts.mask, opts.maskSeed)
    uniforms.uMask.value = mask
    uniforms.uHasMask.value = mask ? 1 : 0

    if (material) material.dispose()
    material = buildMaterial(opts, uniforms, fx)
    const envKey = opts.env
    if (!envCache[envKey]) envCache[envKey] = createEnvironment(renderer, envKey)
    material.envMap = await envCache[envKey]
    material.envMapIntensity = opts.envIntensity || 1
    faces.forEach(({mesh}) => { mesh.material = material })
  }

  const ensureFace = (id) => {
    if (faces.has(id)) return faces.get(id)
    const anchor = new THREE.Group()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    anchor.add(mesh)
    anchor.visible = false
    scene.add(anchor)
    const entry = {anchor, mesh, geometry: geometry.clone()}
    mesh.geometry = entry.geometry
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
    uniforms.uFaceSize.value = scaledWidth || 1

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
      uniforms.uDripOffset.value -= dt * (opts.dripSpeed || 0)
    },
    listeners: [
      {event: 'facecontroller.faceloading', process: ({detail}) => { geometry = buildGeometry(detail) }},
      {event: 'facecontroller.facescanning', process: ({detail}) => { if (!geometry) geometry = buildGeometry(detail) }},
      {event: 'facecontroller.facefound', process: show},
      {event: 'facecontroller.faceupdated', process: show},
      {event: 'facecontroller.facelost', process: hide},
    ],
  })

  return {
    pipelineModule,
    // Live-tweak any option (rebuilds the material when needed).
    set: (changes) => {
      opts = {...opts, ...changes}
      return renderer ? applyOptions() : null
    },
    setPreset: (name, overrides = {}) => {
      opts = {...PRESETS[name], ...overrides}
      return renderer ? applyOptions() : null
    },
    get options() { return {...opts} },
    presets: Object.keys(PRESETS),
  }
}

export {PRESETS as FACE_PRESETS}

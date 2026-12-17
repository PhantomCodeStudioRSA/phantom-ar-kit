// Camera FX pipeline module.
//
// Gives effects direct access to the live 8th Wall camera texture inside three.js, plus
// render-target helpers for multi-pass and feedback (ping-pong) shaders. The final
// image is drawn on a full-screen quad behind all 3D content in XR8.Threejs's scene.
//
// Add it AFTER XR8.Threejs.pipelineModule():
//
//   const fx = createCameraFx()
//   XR8.addCameraPipelineModules([..., XR8.Threejs.pipelineModule(), fx.pipelineModule(), myEffect])
//
// Coordinate spaces used across the kit:
//   screen uv: 0..1, origin bottom-left (what shaders see as vUv)
//   video uv:  0..1, origin top-left of the raw camera frame (what MediaPipe returns)

import * as THREE from 'three'
import {FULLSCREEN_VERT, CAMERA_HEADER} from '../shaders/common.js'

export const createCameraFx = ({
  mirror = null,   // null = auto (mirror the front camera), true/false to force
  flipY = null,    // null = auto. With Face Effects running, 8th Wall hands over the camera
                   // texture upside down compared with camera-only mode; auto handles both.
} = {}) => {
  const cameraTexture = new THREE.ExternalTexture()

  // Uniforms shared by every camera-reading shader. Materials hold references to these
  // objects, so updating .value here updates every effect at once.
  const shared = {
    tCamera: {value: cameraTexture},
    uCrop: {value: new THREE.Vector4(0, 0, 1, 1)},
    uMirror: {value: 0},
    uFlipY: {value: flipY ? 1 : 0},   // set for real in onStart when auto
    uResolution: {value: new THREE.Vector2(1, 1)},
    uTime: {value: 0},
  }

  const quad = new THREE.PlaneGeometry(2, 2)
  const passCamera = new THREE.Camera()
  const passScene = new THREE.Scene()
  const passMesh = new THREE.Mesh(quad)
  passMesh.frustumCulled = false
  passScene.add(passMesh)

  const outputMesh = new THREE.Mesh(quad)
  outputMesh.frustumCulled = false
  outputMesh.renderOrder = -1e6
  outputMesh.visible = false

  const targets = []        // {target, scale} for auto-resize
  const frameCallbacks = []
  const size = {canvasWidth: 1, canvasHeight: 1, videoWidth: 1, videoHeight: 1}
  let renderer = null
  let started = false
  const t0 = performance.now()

  const updateCrop = () => {
    const ca = size.canvasWidth / size.canvasHeight
    const va = size.videoWidth / size.videoHeight
    let sx = 1
    let sy = 1
    if (va > ca) sx = ca / va
    else sy = va / ca
    shared.uCrop.value.set((1 - sx) / 2, (1 - sy) / 2, sx, sy)
    shared.uResolution.value.set(size.canvasWidth, size.canvasHeight)
    targets.forEach(({target, scale}) => {
      target.setSize(
        Math.max(1, Math.round(size.canvasWidth * scale)),
        Math.max(1, Math.round(size.canvasHeight * scale))
      )
    })
  }

  const setSizes = (s) => {
    Object.keys(size).forEach((k) => {
      if (s[k]) size[k] = s[k]
    })
    updateCrop()
  }

  // ---- Public helpers ----

  // Full-screen shader with the camera helpers (sampleCamera, screenToVideo...) available.
  const material = ({fragmentShader, uniforms = {}, defines = {}, transparent = false}) =>
    new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `${CAMERA_HEADER}\nvarying vec2 vUv;\n${fragmentShader}`,
      uniforms: {...shared, ...uniforms},
      defines,
      depthTest: false,
      depthWrite: false,
      transparent,
    })

  // Render target that follows the canvas size. scale < 1 trades sharpness for speed.
  const createTarget = (scale = 1, {type = THREE.UnsignedByteType} = {}) => {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    })
    targets.push({target, scale})
    if (started) updateCrop()
    return target
  }

  // Two targets that swap each frame, for effects that read their own previous output.
  const createPingPong = (scale = 1, options) => {
    const pp = {
      read: createTarget(scale, options),
      write: createTarget(scale, options),
      swap() {
        const t = pp.read
        pp.read = pp.write
        pp.write = t
      },
    }
    return pp
  }

  // Draws `mat` into `target` (or the screen if null).
  const renderPass = (mat, target = null) => {
    passMesh.material = mat
    renderer.setRenderTarget(target)
    renderer.render(passScene, passCamera)
    renderer.setRenderTarget(null)
  }

  // Sets the shader that produces the final on-screen image.
  const setOutput = (mat) => {
    outputMesh.material = mat
    outputMesh.visible = !!mat
  }

  // Runs every frame after the camera texture is ready: fn({time, dt, fx}).
  const onFrame = (fn) => {
    frameCallbacks.push(fn)
    return () => frameCallbacks.splice(frameCallbacks.indexOf(fn), 1)
  }

  const isMirrored = () => shared.uMirror.value > 0.5

  // JS versions of the shader mapping, for placing UI or effects at MediaPipe points.
  const videoToScreen = ({x, y}) => {
    const c = shared.uCrop.value
    const px = (x - c.x) / c.z
    const py = (y - c.y) / c.w
    return {x: isMirrored() ? 1 - px : px, y: 1 - py}
  }

  const screenToVideo = ({x, y}) => {
    const c = shared.uCrop.value
    const px = isMirrored() ? 1 - x : x
    return {x: c.x + px * c.z, y: c.y + (1 - y) * c.w}
  }

  let lastTime = 0

  const pipelineModule = () => ({
    name: 'pak-camera-fx',
    onStart: ({canvasWidth, canvasHeight, videoWidth, videoHeight, config}) => {
      const xr = XR8.Threejs.xrScene()
      renderer = xr.renderer
      xr.scene.add(outputMesh)
      const front = config && config.cameraConfig && config.cameraConfig.direction === 'front'
      shared.uMirror.value = (mirror === null ? front : mirror) ? 1 : 0
      const faceMode = !XR8.__sim && !!XR8.FaceController
      shared.uFlipY.value = (flipY === null ? faceMode : flipY) ? 1 : 0
      started = true
      setSizes({canvasWidth, canvasHeight, videoWidth, videoHeight})
    },
    onCanvasSizeChange: setSizes,
    onVideoSizeChange: setSizes,
    onDeviceOrientationChange: setSizes,
    onUpdate: ({cameraTexture: glTexture}) => {
      if (!renderer || !glTexture) return
      cameraTexture.sourceTexture = glTexture
      const time = (performance.now() - t0) / 1000
      const dt = Math.min(0.1, time - lastTime)
      lastTime = time
      shared.uTime.value = time
      // 8th Wall drives the same GL context between three.js calls; resync three's cache.
      renderer.resetState()
      frameCallbacks.forEach(fn => fn({time, dt, fx: api}))
    },
  })

  const api = {
    pipelineModule,
    uniforms: shared,
    material,
    createTarget,
    createPingPong,
    renderPass,
    setOutput,
    onFrame,
    isMirrored,
    videoToScreen,
    screenToVideo,
    size,
    get renderer() { return renderer },
  }
  return api
}

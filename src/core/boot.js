// One call to start an experience. Loads the 8th Wall engine with the right tracking
// chunk, wires the standard modules (renderer, UI, capture, analytics) and runs the camera.
//
//   import {startExperience} from 'phantom-ar-kit'
//   startExperience({mode: 'face', modules: [myEffect.pipelineModule()]})
//
// Modes:
//   'face'   front camera + 8th Wall Face Effects (open-source engine)
//   'image'  back camera + 8th Wall Image Targets (open-source engine)
//   'camera' front or back camera with no tracking, for camera-shader effects
//   'world'  back camera + SLAM. Uses the free closed-source engine binary; read its
//            licence before shipping client work (8thwall.org/docs/open-source).

import * as THREE from 'three'
import {setBrand} from './brand.js'
import {uiPipelineModule} from './ui.js'
import {initAnalytics, analyticsPipelineModule} from './analytics.js'
import {capturePipelineModules, mountCaptureButton} from './capture.js'

const ENGINE_URL = 'https://cdn.jsdelivr.net/npm/@8thwall/engine@0.1.0/dist/xr.js'
const SLAM_URL = 'https://cdn.jsdelivr.net/npm/@8thwall/engine-binary@1/dist/xr-slam.js'
const XREXTRAS_URL = 'https://cdn.jsdelivr.net/npm/@8thwall/xrextras@1/dist/xrextras.js'
const LANDING_URL = 'https://cdn.jsdelivr.net/npm/@8thwall/landing-page@1/dist/landing-page.js'

const CHUNKS = {
  face: 'face',
  image: 'slam',   // the open-source XrController (image targets) still uses the 'slam' chunk name
  camera: '',
  world: `slam: ${SLAM_URL}`,
}

const loadScript = (src, attrs = {}) => new Promise((resolve, reject) => {
  const s = document.createElement('script')
  s.src = src
  s.crossOrigin = 'anonymous'
  Object.entries(attrs).forEach(([k, v]) => s.setAttribute(k, v))
  s.onload = resolve
  s.onerror = () => reject(new Error(`Failed to load ${src}`))
  document.head.append(s)
})

const waitForXr = () => new Promise((resolve) => {
  if (window.XR8) resolve(window.XR8)
  else window.addEventListener('xrloaded', () => resolve(window.XR8), {once: true})
})

export const loadEngine = async (mode) => {
  window.THREE = THREE   // XR8.Threejs expects a global THREE

  // Desktop preview: ?sim=<video url> or ?sim=webcam swaps in the simulator (tools/sim).
  const sim = new URLSearchParams(location.search).get('sim')
  if (sim !== null && !window.XR8) {
    const {installXr8Sim} = await import('../../tools/sim/xr8-sim.js')
    return installXr8Sim({source: sim || 'webcam'})
  }

  // ?engine=local loads the engine from node_modules (npm run dev only), for testing the real
  // engine on a desktop with a webcam or fake camera.
  const local = new URLSearchParams(location.search).get('engine') === 'local'
  const nm = '/vendor/8thwall/'
  if (!window.XR8) {
    await loadScript(local ? `${nm}engine/xr.js` : ENGINE_URL, {'data-preload-chunks': CHUNKS[mode] || ''})
  }
  await Promise.all([
    window.XRExtras ? null : loadScript(local ? `${nm}xrextras/xrextras.js` : XREXTRAS_URL),
    window.LandingPage ? null : loadScript(local ? `${nm}landing-page/landing-page.js` : LANDING_URL),
  ])
  const XR8 = await waitForXr()
  // The engine's three.js renderer always calls XR8.XrController.updateCameraProjectionMatrix,
  // but XrController only exists when the image-target/SLAM chunk is loaded. Face and camera
  // modes don't need that 3.8 MB chunk, so give the renderer a harmless stand-in instead.
  if (!XR8.XrController && !XR8.__sim && (mode === 'face' || mode === 'camera')) {
    XR8.XrController = {updateCameraProjectionMatrix: () => {}, recenter: () => {}}
  }
  return XR8
}

export const startExperience = async ({
  mode = 'face',
  camera = null,               // 'front' | 'back'; defaults by mode
  canvas = null,
  modules = [],                // your effect pipeline modules, in draw order
  beforeModules = [],          // modules that must run before the renderer (rare)
  face = {},                   // XR8.FaceController.configure options
  imageTargets = [],           // image target JSON objects (see tools/make-target.mjs)
  assetBase = null,            // URL that relative target imagePaths resolve against (default: page)
  capture = true,
  analytics = null,            // {experience, endpoint, debug}
  brand = null,
  hint,                        // scan hint text, or false to hide
  onReady = null,              // called with XR8.Threejs.xrScene() once the camera starts
} = {}) => {
  if (brand) setBrand(brand)
  if (analytics) initAnalytics(analytics)

  const XR8 = await loadEngine(mode)
  const direction = camera || (mode === 'face' ? 'front' : mode === 'camera' ? 'front' : 'back')

  if (!canvas) {
    canvas = document.getElementById('camerafeed')
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.id = 'camerafeed'
      document.body.prepend(canvas)
    }
  }

  const trackingModules = []
  if (mode === 'face') {
    XR8.FaceController.configure({
      // Face plus eye and mouth fill, so face materials cover the whole face like the references.
      meshGeometry: [XR8.FaceController.MeshGeometry.FACE, XR8.FaceController.MeshGeometry.EYES,
        XR8.FaceController.MeshGeometry.MOUTH],
      coordinates: {mirroredDisplay: direction === 'front'},
      maxDetections: 1,
      ...face,
    })
    trackingModules.push(XR8.FaceController.pipelineModule())
  } else if (mode === 'image' || mode === 'world') {
    XR8.XrController.configure({
      disableWorldTracking: mode === 'image',
      imageTargetData: imageTargets.map(t => (assetBase && !/^https?:/.test(t.imagePath)
        ? {...t, imagePath: new URL(t.imagePath, assetBase).href}
        : t)),
    })
    trackingModules.push(XR8.XrController.pipelineModule())
  }

  XR8.addCameraPipelineModules([
    ...beforeModules,
    XR8.GlTextureRenderer.pipelineModule(),
    XR8.Threejs.pipelineModule(),
    ...trackingModules,
    window.LandingPage ? window.LandingPage.pipelineModule() : null,
    window.XRExtras ? window.XRExtras.FullWindowCanvas.pipelineModule() : null,
    window.XRExtras ? window.XRExtras.RuntimeError.pipelineModule() : null,
    uiPipelineModule({hintText: hint}),
    analytics ? analyticsPipelineModule() : null,
    ...(capture ? capturePipelineModules() : []),
    {
      name: 'pak-ready',
      onStart: () => onReady && onReady(XR8.Threejs.xrScene()),
    },
    ...modules,
  ].filter(Boolean))

  if (capture) mountCaptureButton()

  canvas.addEventListener('touchmove', e => e.preventDefault(), {passive: false})

  XR8.run({
    canvas,
    cameraConfig: {direction: direction === 'front' ? XR8.XrConfig.camera().FRONT : XR8.XrConfig.camera().BACK},
    // ?desktop allows laptops and desktops too (for testing with a webcam).
    allowedDevices: new URLSearchParams(location.search).has('desktop')
      ? XR8.XrConfig.device().ANY : XR8.XrConfig.device().MOBILE_AND_HEADSETS,
  })

  return XR8
}

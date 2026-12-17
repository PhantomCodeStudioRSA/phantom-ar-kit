// Real tracking for the desktop simulator, using MediaPipe's legacy "solutions" packages.
// They ship their models inside the npm packages (devDependencies), so this works offline
// under `npm run dev`. In a production build those files aren't served, and the simulator
// falls back to its rough heuristics.
//
// One shared instance per page (window.__pakSimTracking). It runs inference in its own
// async loop, so a slow model never stalls rendering; consumers read the latest results.

const BASE = '/node_modules/@mediapipe/'

const loadScript = src => new Promise((resolve, reject) => {
  const s = document.createElement('script')
  s.src = src
  s.onload = resolve
  s.onerror = () => reject(new Error(`sim tracking: missing ${src}`))
  document.head.append(s)
})

export const getSimTracking = (video) => {
  if (window.__pakSimTracking) return window.__pakSimTracking

  const wanted = {face: false, hands: false, segmentation: false}
  const results = {face: null, hands: [], mask: null, maskSize: 256}
  const solutions = {}
  let running = false
  let failed = false
  let needsSetup = true

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = maskCanvas.height = results.maskSize
  const maskCtx = maskCanvas.getContext('2d', {willReadFrequently: true})

  const setup = async () => {
    if (wanted.face && !solutions.face) {
      await loadScript(`${BASE}face_mesh/face_mesh.js`)
      const fm = new window.FaceMesh({locateFile: f => `${BASE}face_mesh/${f}`})
      fm.setOptions({maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.4, minTrackingConfidence: 0.4})
      fm.onResults((r) => { results.face = (r.multiFaceLandmarks && r.multiFaceLandmarks[0]) || null })
      solutions.face = fm
    }
    if (wanted.hands && !solutions.hands) {
      await loadScript(`${BASE}hands/hands.js`)
      const h = new window.Hands({locateFile: f => `${BASE}hands/${f}`})
      h.setOptions({maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.4, minTrackingConfidence: 0.4})
      h.onResults((r) => {
        results.hands = (r.multiHandLandmarks || []).map((landmarks, i) => ({
          landmarks,
          handedness: r.multiHandedness && r.multiHandedness[i] ? r.multiHandedness[i].label : null,
        }))
      })
      solutions.hands = h
    }
    if (wanted.segmentation && !solutions.segmentation) {
      await loadScript(`${BASE}selfie_segmentation/selfie_segmentation.js`)
      const s = new window.SelfieSegmentation({locateFile: f => `${BASE}selfie_segmentation/${f}`})
      s.setOptions({modelSelection: 0})
      s.onResults((r) => {
        const n = results.maskSize
        maskCtx.clearRect(0, 0, n, n)
        maskCtx.drawImage(r.segmentationMask, 0, 0, n, n)
        const px = maskCtx.getImageData(0, 0, n, n).data
        const out = results.mask || new Float32Array(n * n)
        // The mask image carries confidence in its colour channel and/or alpha.
        for (let i = 0; i < n * n; i++) out[i] = Math.max(px[i * 4], px[i * 4 + 3] < 255 ? px[i * 4 + 3] : 0) / 255
        results.mask = out
      })
      solutions.segmentation = s
    }
  }

  const loop = async () => {
    if (running) return
    running = true
    try {
      for (;;) {
        if (needsSetup) {
          needsSetup = false
          await setup()
        }
        if (video.readyState >= 2) {
          for (const key of ['face', 'hands', 'segmentation']) {
            if (wanted[key] && solutions[key]) await solutions[key].send({image: video})
          }
        }
        await new Promise(r => setTimeout(r, 0))
      }
    } catch (e) {
      failed = true
      console.warn('[sim] real tracking unavailable, using heuristics:', e.message)
    }
  }

  const api = {
    enable(kinds) {
      Object.assign(wanted, kinds)
      needsSetup = true
      if (!failed) loop()
      return api
    },
    get failed() { return failed },
    results,
  }
  window.__pakSimTracking = api
  return api
}

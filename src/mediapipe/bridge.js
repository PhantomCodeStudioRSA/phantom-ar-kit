// MediaPipe bridge: adds hand tracking and person/skin segmentation to 8th Wall,
// which the open-source engine doesn't include. Runs on the same camera video that
// 8th Wall opens, as a camera pipeline module.
//
//   const mp = createMediaPipe({hands: true, segmentation: 'multiclass'})
//   XR8.addCameraPipelineModules([..., mp.pipelineModule()])
//   mp.hands        -> [{landmarks: [{x, y, z}], handedness}]  (video uv, y down)
//   mp.maskTexture  -> THREE.DataTexture, sampled in video uv
//
// Mask channels:
//   'selfie'     R = person
//   'multiclass' R = person, G = body skin (hands, arms), B = face skin, A = hair

import * as THREE from 'three'
import {wasmLoader, wasmBinary, models as MODEL_URLS} from 'virtual:pak-mediapipe'
import {showStatus, hideStatus} from '../core/ui.js'

// Runtime and models are self-hosted by the build (see vite.config.js and tools/fetch-models.mjs).
const MODELS = MODEL_URLS

// Hand landmark indices, for readability in effects.
export const HAND = {
  WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_TIP: 12, RING_TIP: 16, PINKY_TIP: 20,
}

export const createMediaPipe = ({
  hands = false,          // true or {numHands}
  segmentation = false,   // false | 'selfie' | 'multiclass'
  fps = 30,               // max inference rate; lower it on budget phones
  delegate = 'GPU',       // falls back to CPU automatically
  maskSmoothing = 0.4,    // 0..0.9, blends each mask with the last one to stop edge flicker
  onReady = null,
  onStatus = null,        // ({status, message}) whenever loading starts, finishes or fails
  showProgress = true,    // on-screen chip while models load, and a clear message if they fail
} = {}) => {
  const label = hands && segmentation ? 'hand + body tracking' : hands ? 'hand tracking' : 'body tracking'
  const setStatus = (st, message) => {
    state.status = st
    state.message = message || ''
    if (showProgress) {
      if (st === 'loading') showStatus(`Loading ${label}…`)
      else if (st === 'ready') hideStatus()
      else if (st === 'failed') showStatus(`${label[0].toUpperCase()}${label.slice(1)} couldn't start: ${message}`, {error: true})
    }
    onStatus && onStatus({status: st, message})
  }
  const state = {
    status: 'idle',
    message: '',
    ready: false,
    hands: [],
    handsUpdatedAt: 0,
    maskTexture: null,
    maskUpdatedAt: 0,
  }

  let video = null
  let handLandmarker = null
  let segmenter = null
  let loading = null
  let lastRun = 0
  let lastVideoTime = -1
  let flip = false   // alternate the two models when both run, to halve the cost per frame
  let maskData = null

  // MediaPipe is loaded on demand, so pages that don't use it never download it.
  let vision = null
  const create = async (taskName, options) => {
    vision = vision || await import('@mediapipe/tasks-vision')
    const Task = vision[taskName]
    const fileset = {wasmLoaderPath: new URL(wasmLoader, location.href).href, wasmBinaryPath: new URL(wasmBinary, location.href).href}
    try {
      return await Task.createFromOptions(fileset, {
        ...options,
        baseOptions: {...options.baseOptions, delegate},
      })
    } catch (e) {
      console.warn('[mediapipe] GPU delegate failed, using CPU', e)
      return Task.createFromOptions(fileset, {
        ...options,
        baseOptions: {...options.baseOptions, delegate: 'CPU'},
      })
    }
  }

  let sim = null   // desktop simulator stand-in (tools/sim), used when the engine is simulated

  const load = () => {
    if (loading) return loading
    // Desktop testing: the simulator, or ?tracking=legacy on the real engine (npm run dev),
    // uses MediaPipe's offline legacy models from devDependencies instead of downloading these.
    const legacy = new URLSearchParams(location.search).get('tracking') === 'legacy'
    if ((window.XR8 && window.XR8.__sim) || legacy) {
      loading = import('../../tools/sim/mediapipe-sim.js').then((m) => {
        sim = m.createMediaPipeSim({hands, segmentation})
        state.ready = true
        setStatus('ready')
        onReady && onReady()
      })
      return loading
    }
    const jobs = []
    setStatus('loading')
    const t0 = performance.now()
    if (hands) {
      jobs.push(create('HandLandmarker', {
        baseOptions: {modelAssetPath: MODELS.hands},
        runningMode: 'VIDEO',
        numHands: (typeof hands === 'object' && hands.numHands) || 2,
      }).then((t) => { handLandmarker = t }))
    }
    if (segmentation) {
      jobs.push(create('ImageSegmenter', {
        baseOptions: {modelAssetPath: MODELS[segmentation]},
        runningMode: 'VIDEO',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      }).then((t) => { segmenter = t }))
    }
    loading = Promise.all(jobs).then(() => {
      state.ready = true
      console.log(`[mediapipe] ${label} ready in ${Math.round(performance.now() - t0)} ms`)
      setStatus('ready')
      onReady && onReady()
    }).catch((e) => {
      console.error('[mediapipe] failed to load', e)
      const msg = (e && (e.message || e.type)) || String(e)
      setStatus('failed', msg === 'error' ? 'a model or the runtime could not be downloaded' : msg)
    })
    return loading
  }

  const writeMask = (masks) => {
    const {width, height} = masks[0]
    const n = width * height
    let blend = maskSmoothing
    if (!state.maskTexture || state.maskTexture.image.width !== width) {
      maskData = new Uint8Array(n * 4)
      state.maskTexture = new THREE.DataTexture(maskData, width, height, THREE.RGBAFormat)
      state.maskTexture.minFilter = THREE.LinearFilter
      state.maskTexture.magFilter = THREE.LinearFilter
      blend = 0
    }
    const keep = blend
    const take = 255 * (1 - blend)
    const put = (i, v) => { maskData[i] = maskData[i] * keep + v * take }
    const arrays = masks.map(m => m.getAsFloat32Array())
    if (segmentation === 'selfie') {
      const person = arrays[0]
      for (let i = 0; i < n; i++) {
        put(i * 4, person[i])
        maskData[i * 4 + 3] = 255
      }
    } else {
      // Multiclass categories: 0 background, 1 hair, 2 body-skin, 3 face-skin, 4 clothes, 5 others
      const [bg, hair, body, face] = arrays
      for (let i = 0; i < n; i++) {
        put(i * 4, 1 - bg[i])
        put(i * 4 + 1, body[i])
        put(i * 4 + 2, face[i])
        put(i * 4 + 3, hair[i])
      }
    }
    masks.forEach(m => m.close())
    state.maskTexture.needsUpdate = true
    state.maskUpdatedAt = performance.now()
  }

  const run = () => {
    if (!state.ready || !video || video.readyState < 2) return
    const now = performance.now()
    if (now - lastRun < 1000 / fps) return
    if (video.currentTime === lastVideoTime) return
    lastRun = now
    lastVideoTime = video.currentTime

    const both = handLandmarker && segmenter
    const doHands = handLandmarker && (!both || flip)
    const doSeg = segmenter && (!both || !flip)
    flip = !flip

    if (sim) {
      if (hands) state.hands = sim.fakeHands(video)
      if (segmentation) {
        const m = sim.masks(video)
        writeMask(segmentation === 'selfie' ? [{...m[0], getAsFloat32Array: () => m[0].getAsFloat32Array().map(v => 1 - v)}] : m)
      }
      return
    }

    if (doHands) {
      const r = handLandmarker.detectForVideo(video, now)
      state.hands = (r.landmarks || []).map((landmarks, i) => ({
        landmarks,
        handedness: r.handedness && r.handedness[i] && r.handedness[i][0]
          ? r.handedness[i][0].categoryName : null,
      }))
      state.handsUpdatedAt = now
    }
    if (doSeg) {
      const r = segmenter.segmentForVideo(video, now)
      if (r.confidenceMasks && r.confidenceMasks.length) writeMask(r.confidenceMasks)
    }
  }

  const pipelineModule = () => ({
    name: 'pak-mediapipe',
    onCameraStatusChange: ({status, video: v}) => {
      if (status === 'hasVideo') video = v
    },
    onStart: () => {
      load()
    },
    onUpdate: () => {
      try {
        run()
      } catch (e) {
        console.error('[mediapipe]', e)
      }
    },
  })

  // A 1x1 placeholder so shaders can bind the mask before the first result arrives.
  const emptyMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat)
  emptyMask.needsUpdate = true

  return {
    pipelineModule,
    load,
    get ready() { return state.ready },
    get status() { return state.status },
    get message() { return state.message },
    get hands() { return state.hands },
    get maskTexture() { return state.maskTexture || emptyMask },
    get maskUpdatedAt() { return state.maskUpdatedAt },
  }
}

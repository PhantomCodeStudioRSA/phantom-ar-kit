// Stand-in for MediaPipe in the desktop simulator (?sim=...), where the real models
// may not be reachable. Gives the same outputs the effects consume:
//   hands: one fake fingertip sweeping back and forth across the middle of the frame
//   mask : a rough skin-colour segmentation (YCbCr thresholds), 256 x 256
// Good enough to see the effects react; not a substitute for testing on a phone.

import {getSimTracking} from './tracking.js'

export const createMediaPipeSim = ({hands = false, segmentation = false} = {}) => {
  let tracking = null
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d', {willReadFrequently: true})
  const t0 = performance.now()

  // Skin map of the current frame, 1 = skin (YCbCr thresholds).
  const skinMap = (video) => {
    ctx.drawImage(video, 0, 0, size, size)
    const px = ctx.getImageData(0, 0, size, size).data
    const n = size * size
    const skin = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const r = px[i * 4]
      const g = px[i * 4 + 1]
      const b = px[i * 4 + 2]
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
      skin[i] = cr > 135 && cr < 180 && cb > 85 && cb < 135 && r > 60 ? 1 : 0
    }
    return skin
  }

  // Fake fingertip: the far end of the skin run that touches the right edge (an arm
  // reaching in from the right, like the reference clip). Falls back to a sweep.
  const fakeHands = (video) => {
    if (video && (hands || segmentation)) {
      tracking = tracking || getSimTracking(video).enable({hands: !!hands, segmentation: !!segmentation})
    }
    if (tracking && !tracking.failed) return tracking.results.hands
    if (video) {
      const skin = skinMap(video)
      let best = null
      for (let y = 0; y < size; y += 2) {
        let x = size - 1
        while (x >= 0 && !skin[y * size + x]) x--
        if (x < size * 0.8) continue           // run must start near the right edge
        let gap = 0
        let tip = x
        for (; x >= 0; x--) {
          if (skin[y * size + x]) { tip = x; gap = 0 } else if (++gap > 4) break
        }
        if (!best || tip < best.x) best = {x: tip, y}
      }
      if (best && best.x < size * 0.75) {
        const p = {x: best.x / size, y: best.y / size, z: 0}
        const landmarks = Array.from({length: 21}, () => ({...p}))
        landmarks[0] = {x: p.x + 0.25, y: p.y + 0.05, z: 0}
        landmarks[9] = {x: p.x + 0.12, y: p.y, z: 0}
        return [{landmarks, handedness: 'Right'}]
      }
      return []
    }
    const t = (performance.now() - t0) / 1000
    const x = 0.5 + 0.22 * Math.cos(t * 1.3)  // sweeps over the centre line
    const landmarks = Array.from({length: 21}, () => ({x, y: 0.55, z: 0}))
    landmarks[0] = {x: x + 0.15, y: 0.7, z: 0}   // wrist
    landmarks[9] = {x: x + 0.07, y: 0.6, z: 0}   // palm
    return [{landmarks, handedness: 'Right'}]
  }

  // Returns 4 Float32Array masks like the multiclass model: bg, hair, body skin, face skin.
  const masks = (video) => {
    tracking = tracking || getSimTracking(video).enable({hands: !!hands, segmentation: !!segmentation})
    const n = size * size
    const skin = skinMap(video)
    const person = tracking && !tracking.failed && tracking.results.mask
    if (person) {
      // Real person mask; skin = person pixels that are skin-coloured (stands in for the
      // multiclass model's skin classes).
      const body = new Float32Array(n)
      for (let i = 0; i < n; i++) body[i] = person[i] * skin[i]
      const bgReal = person.map(v => 1 - v)
      const zero = new Float32Array(n)
      const wrapR = a => ({width: size, height: size, getAsFloat32Array: () => a, close: () => {}})
      return [wrapR(bgReal), wrapR(zero), wrapR(body), wrapR(zero)]
    }
    const bg = skin.map(v => 1 - v)
    const zero = new Float32Array(n)
    const wrap = a => ({width: size, height: size, getAsFloat32Array: () => a, close: () => {}})
    return [wrap(bg), wrap(zero), wrap(skin), wrap(zero)]
  }

  return {fakeHands, masks}
}

// Stand-in for MediaPipe in the desktop simulator (?sim=...), where the real models
// may not be reachable. Gives the same outputs the effects consume:
//   hands: one fake fingertip sweeping back and forth across the middle of the frame
//   mask : a rough skin-colour segmentation (YCbCr thresholds), 256 x 256
// Good enough to see the effects react; not a substitute for testing on a phone.

export const createMediaPipeSim = () => {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d', {willReadFrequently: true})
  const t0 = performance.now()

  const fakeHands = () => {
    const t = (performance.now() - t0) / 1000
    const x = 0.5 + 0.22 * Math.cos(t * 1.3)  // sweeps over the centre line
    const landmarks = Array.from({length: 21}, () => ({x, y: 0.55, z: 0}))
    landmarks[0] = {x: x + 0.15, y: 0.7, z: 0}   // wrist
    landmarks[9] = {x: x + 0.07, y: 0.6, z: 0}   // palm
    return [{landmarks, handedness: 'Right'}]
  }

  // Returns 4 Float32Array masks like the multiclass model: bg, hair, body skin, face skin.
  const masks = (video) => {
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
    const bg = skin.map(v => 1 - v)
    const zero = new Float32Array(n)
    const wrap = a => ({width: size, height: size, getAsFloat32Array: () => a, close: () => {}})
    return [wrap(bg), wrap(zero), wrap(skin), wrap(zero)]
  }

  return {fakeHands, masks}
}

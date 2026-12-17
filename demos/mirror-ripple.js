import {startExperience, createCameraFx, createMediaPipe, createMirrorRipple} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
const fx = createCameraFx()
const mp = createMediaPipe({hands: true, fps: 30})
const settings = {
  follow: true, freq: 75, speed: 0.25, decay: 0.6, amount: 0.0016, squash: 0.55, squiggle: 0.06, reach: 0.18,
  shade: 0.07, realSide: 0.15, emitEvery: 0.55, smoothing: 0.35, seam: 0, tintAmount: 0, tint: '#22d3ee',
}
const ripple = createMirrorRipple({fx, mp, ...settings})

startExperience({
  mode: 'camera',
  // Back camera like the reference video; add ?camera=front for selfie mode.
  camera: params.get('camera') || 'back',
  modules: [fx.pipelineModule(), mp.pipelineModule(), ripple.pipelineModule()],
  analytics: {experience: 'demo-mirror-ripple', debug: true},
  hint: 'Reach in from the side and point',
  onReady: () => {
    debugPanel('Mirror ripple', settings, {
      follow: true,
      freq: [30, 250, 1],
      speed: [0.05, 1, 0.01],
      decay: [0.1, 3, 0.01],
      amount: [0, 0.006, 0.0001],
      squash: [0.2, 1, 0.01],
      shade: [0, 1, 0.01],
      squiggle: [0, 0.2, 0.002],
      reach: [0.02, 0.6, 0.01],
      realSide: [0, 1, 0.01],
      emitEvery: [0.1, 1.5, 0.01],
      smoothing: [0, 0.95, 0.01],
      seam: [0, 0.2, 0.005],
      tintAmount: [0, 3, 0.01],
      tint: 'color',
    }, changes => ripple.set(changes))
  },
})

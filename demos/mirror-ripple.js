import {startExperience, createCameraFx, createMediaPipe, createMirrorRipple} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
const fx = createCameraFx()
const mp = createMediaPipe({hands: true, fps: 30})
const settings = {axis: 0.5, freq: 70, speed: 0.35, decay: 0.9, amount: 0.0025, tintAmount: 0.6, tint: '#22d3ee'}
const ripple = createMirrorRipple({fx, mp, ...settings})

startExperience({
  mode: 'camera',
  // Back camera like the reference video; add ?camera=front for selfie mode.
  camera: params.get('camera') || 'back',
  modules: [fx.pipelineModule(), mp.pipelineModule(), ripple.pipelineModule()],
  analytics: {experience: 'demo-mirror-ripple', debug: true},
  hint: 'Touch the middle line with your finger',
  onReady: () => {
    debugPanel('Mirror ripple', settings, {
      axis: [0.2, 0.8, 0.01],
      freq: [10, 200, 1],
      speed: [0.05, 1.5, 0.01],
      decay: [0.1, 3, 0.01],
      amount: [0, 0.01, 0.0001],
      tintAmount: [0, 5, 0.01],
      tint: 'color',
    }, changes => ripple.set(changes))
  },
})

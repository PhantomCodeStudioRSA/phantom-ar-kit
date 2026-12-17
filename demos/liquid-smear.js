import {startExperience, createCameraFx, createMediaPipe, createLiquidSmear} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
// ?whole=1 melts the whole frame (no segmentation, lighter on budget phones).
const usePersonMask = !params.has('whole')

const fx = createCameraFx()
const mp = usePersonMask ? createMediaPipe({segmentation: 'selfie', fps: 20}) : null
const settings = {advect: 1.8, gain: 1.4, recovery: 0.05, swirl: 0.004, threshold: 0.012, tint: 0.6, gloss: 0.2}
const smear = createLiquidSmear({fx, mp, ...settings})

startExperience({
  mode: 'camera',
  camera: params.get('camera') || 'front',
  modules: [fx.pipelineModule(), mp && mp.pipelineModule(), smear.pipelineModule()].filter(Boolean),
  analytics: {experience: 'demo-liquid-smear', debug: true},
  hint: 'Move to melt',
  onReady: () => {
    debugPanel('Liquid smear', settings, {
      advect: [0, 6, 0.01],
      gain: [0, 8, 0.01],
      recovery: [0.005, 0.2, 0.001],
      swirl: [0, 0.02, 0.0001],
      threshold: [0.001, 0.06, 0.001],
      tint: [0, 1, 0.01],
      gloss: [0, 1.5, 0.01],
    }, changes => smear.set(changes))
  },
})

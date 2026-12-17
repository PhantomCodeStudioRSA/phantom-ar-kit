import {startExperience, createCameraFx, createMediaPipe, createLiquidSmear} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
// ?whole=1 skips segmentation and melts on motion alone (lighter on budget phones).
const usePersonMask = !params.has('whole')

const fx = createCameraFx()
const mp = usePersonMask ? createMediaPipe({segmentation: 'selfie', fps: 24}) : null
const settings = {
  echo: 0.95, echoLength: 0.975, echoSpread: 3, halo: 0.8, advect: 1.8, gain: 1.2, recovery: 0.07,
  swirl: 0.004, threshold: 0.018, gloss: 0.9, edgeTint: 0.5,
}
const smear = createLiquidSmear({fx, mp, ...settings})

startExperience({
  mode: 'camera',
  camera: params.get('camera') || 'front',
  modules: [fx.pipelineModule(), mp && mp.pipelineModule(), smear.pipelineModule()].filter(Boolean),
  analytics: {experience: 'demo-liquid-smear', debug: true},
  hint: 'Move to melt',
  onReady: () => {
    debugPanel('Liquid smear', settings, {
      echo: [0, 1, 0.01],
      echoLength: [0.5, 0.995, 0.001],
      echoSpread: [0, 6, 0.05],
      halo: [0, 2, 0.01],
      advect: [0, 6, 0.01],
      gain: [0, 8, 0.01],
      recovery: [0.005, 0.2, 0.001],
      swirl: [0, 0.02, 0.0001],
      threshold: [0.001, 0.06, 0.001],
      gloss: [0, 2, 0.01],
      edgeTint: [0, 1, 0.01],
    }, changes => smear.set(changes))
  },
})

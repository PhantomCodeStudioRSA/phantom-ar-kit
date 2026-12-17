import {startExperience, createCameraFx, createMediaPipe, createLiquidSmear} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
// ?whole=1 skips segmentation and melts on motion alone (lighter on budget phones).
const usePersonMask = !params.has('whole')

const fx = createCameraFx()
const mp = usePersonMask ? createMediaPipe({segmentation: 'selfie', fps: 24}) : null
const settings = {
  meltWarp: 0.06, meltLength: 0.95, meltGain: 1, delay: 0.3, strips: 28, stripMix: 0, warp: 0.03, drift: 0.15, every: 2,
  echo: 0.95, echoLength: 0.985, echoSpread: 4, halo: 0.9, gloss: 0.6, edgeTint: 0.5,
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
      meltWarp: [0, 0.2, 0.002],
      meltLength: [0.5, 0.995, 0.001],
      meltGain: [0, 3, 0.01],
      delay: [0, 1, 0.01],
      strips: [2, 80, 1],
      stripMix: [0, 1, 0.01],
      warp: [0, 0.1, 0.001],
      drift: [0, 1, 0.01],
      every: [1, 6, 1],
      echo: [0, 1, 0.01],
      echoLength: [0.5, 0.995, 0.001],
      echoSpread: [0, 6, 0.05],
      halo: [0, 2, 0.01],
      gloss: [0, 2, 0.01],
      edgeTint: [0, 1, 0.01],
    }, changes => smear.set(changes))
  },
})

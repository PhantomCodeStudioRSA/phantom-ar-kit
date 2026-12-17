import {startExperience, createCameraFx, createMediaPipe, createSkinTexture} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
const fx = createCameraFx()
const mp = createMediaPipe({segmentation: 'multiclass', hands: true, fps: 24})
const settings = {contrast: 2.2, midpoint: 0.4, bandEdge: 0.025, seams: 0.35, holo: 0.55, flowSpeed: 0.12, includeFace: false}
const skin = createSkinTexture({fx, mp, ring: true, ...settings})

startExperience({
  mode: 'camera',
  camera: params.get('camera') || 'front',
  modules: [fx.pipelineModule(), mp.pipelineModule(), skin.pipelineModule()],
  analytics: {experience: 'demo-skin-texture', debug: true},
  hint: 'Hold your hands up to the camera',
  onReady: () => {
    debugPanel('Skin texture', settings, {
      contrast: [0.5, 5, 0.01],
      midpoint: [0.1, 0.9, 0.01],
      bandEdge: [0.002, 0.15, 0.001],
      seams: [0, 1, 0.01],
      holo: [0, 1, 0.01],
      flowSpeed: [0, 1, 0.01],
      includeFace: true,
    }, changes => skin.set(changes))
  },
})

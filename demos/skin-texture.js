import {startExperience, createCameraFx, createMediaPipe, createSkinTexture} from '../src/index.js'
import {debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
const fx = createCameraFx()
const mp = createMediaPipe({segmentation: 'multiclass', hands: true, fps: 24})
const settings = {scale: 3, flowSpeed: 0.12, shade: 0.8, iridescence: 0.35, glowAmount: 0.8, includeFace: false, glow: '#22d3ee'}
const skin = createSkinTexture({fx, mp, ring: true, ...settings})

startExperience({
  mode: 'camera',
  camera: params.get('camera') || 'front',
  modules: [fx.pipelineModule(), mp.pipelineModule(), skin.pipelineModule()],
  analytics: {experience: 'demo-skin-texture', debug: true},
  hint: 'Hold your hands up to the camera',
  onReady: () => {
    debugPanel('Skin texture', settings, {
      scale: [0.5, 10, 0.1],
      flowSpeed: [0, 1, 0.01],
      shade: [0, 1, 0.01],
      iridescence: [0, 1, 0.01],
      glowAmount: [0, 3, 0.01],
      includeFace: true,
      glow: 'color',
    }, changes => skin.set(changes))
  },
})

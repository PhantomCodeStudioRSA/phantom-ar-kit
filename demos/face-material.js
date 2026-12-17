import {startExperience, createCameraFx, createFaceMaterial} from '../src/index.js'
import {optionBar, debugPanel} from './demo-helpers.js'

const params = new URLSearchParams(location.search)
const fx = createCameraFx()   // no output of its own; lets the chrome reflect the camera
const initial = params.get('preset') || 'liquidChrome'
const face = createFaceMaterial({preset: initial, fx})

const SLIDERS = {
  layers: [1, 5, 1],
  layerDelay: [0, 0.4, 0.005],
  layerDepth: [0, 0.2, 0.002],
  layerScale: [0, 0.1, 0.001],
  roughness: [0, 1, 0.01],
  warp: [0, 0.06, 0.001],
  warpSpeed: [0, 3, 0.01],
  normalWobble: [0, 2, 0.01],
  camReflect: [0, 1, 0.01],
  camWarp: [0, 0.4, 0.005],
  camFringe: [0, 1, 0.01],
  camTint: 'color',
  camSaturation: [0, 3, 0.01],
  camContrast: [0.2, 3, 0.01],
  camGain: [0.2, 2, 0.01],
  colorB: 'color',
  maskEdge: [0.002, 0.2, 0.001],
  maskNoise: [0, 0.3, 0.005],
  autoExposure: [0, 1, 0.01],
  camEnv: [0, 1, 0.01],
  camEnvSpread: [0.1, 2, 0.01],
  camEnvOuter: [0, 1, 0.01],
  envLift: [-0.5, 0.8, 0.01],
  camEnvGain: [0.2, 4, 0.01],
  specBoost: [0, 2, 0.01],
  rimIridescence: [0, 2, 0.01],
  edgeFade: [0, 1, 0.01],
  definition: [0, 3, 0.01],
  bands: [0, 1, 0.01],
  rainRate: [0, 150, 1],
  rainDropSize: [0.004, 0.04, 0.001],
  rainFallSpeed: [1, 20, 0.5],
  beadSize: [0.003, 0.03, 0.0005],
  runChance: [0, 1, 0.01],
  runSpeed: [0.02, 0.5, 0.005],
  dry: [0, 1, 0.01],
  gloss: [0, 3, 0.01],
  rain: [0, 1, 0.01],
  fallingDrops: [0, 30, 0.5],
  fallingSize: [0.005, 0.08, 0.001],
  fallingGravity: [1, 30, 0.5],
  rainSpeed: [0, 3, 0.01],
  rainSize: [0.04, 0.3, 0.005],
  dropRefract: [0, 0.08, 0.001],
  sheen: [0, 2, 0.01],
  droplets: [0, 1, 0.01],
  dropletSize: [0.05, 0.5, 0.01],
  dripSpeed: [0, 0.2, 0.001],
}

let gui = null
const panel = () => {
  if (gui) gui.destroy()
  gui = debugPanel(`Face: ${face.options.preset || initial}`, face.options, SLIDERS, changes => face.set(changes))
}

startExperience({
  mode: 'face',
  modules: [fx.pipelineModule(), face.pipelineModule()],
  analytics: {experience: 'demo-face-material', debug: true},
  hint: 'Look at the camera',
  onReady: () => {
    optionBar(face.presets, (name) => {
      face.setPreset(name, {preset: name})
      panel()
    }, initial)
    panel()
  },
})

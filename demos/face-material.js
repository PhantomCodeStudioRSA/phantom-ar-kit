import {startExperience, createCameraFx, createFaceMaterial} from '../src/index.js'
import {optionBar, debugPanel} from './demo-helpers.js'

const fx = createCameraFx()   // no output of its own; lets the chrome reflect the camera
const face = createFaceMaterial({preset: 'liquidChrome', fx})

startExperience({
  mode: 'face',
  modules: [fx.pipelineModule(), face.pipelineModule()],
  analytics: {experience: 'demo-face-material', debug: true},
  hint: 'Look at the camera',
  onReady: () => {
    optionBar(face.presets, (name) => face.setPreset(name), 'liquidChrome')
    const o = face.options
    debugPanel('Face material', o, {
      color: 'color',
      metalness: [0, 1, 0.01],
      roughness: [0, 1, 0.01],
      iridescence: [0, 1, 0.01],
      opacity: [0, 1, 0.01],
      warp: [0, 0.06, 0.001],
      warpScale: [0.5, 20, 0.1],
      warpSpeed: [0, 3, 0.01],
      normalWobble: [0, 2, 0.01],
      glitter: [0, 3, 0.01],
      camReflect: [0, 1, 0.01],
      camWarp: [0, 0.5, 0.005],
    }, changes => face.set(changes))
  },
})

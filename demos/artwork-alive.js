import {startExperience, createArtworkAlive} from '../src/index.js'
import target from '../public/image-targets/phantom-poster.json'

const params = new URLSearchParams(location.search)

const art = createArtworkAlive({
  target: 'phantom-poster',
  model: params.get('model'),           // ?model=/models/your.glb to test a real model
  entrance: params.get('entrance') || 'emerge',
  gestures: true,
})

startExperience({
  mode: 'image',
  imageTargets: [target],
  assetBase: new URL('../', location.href).href,   // site root (this page lives in demos/)
  modules: [art.pipelineModule()],
  analytics: {experience: 'demo-artwork-alive', debug: true},
  hint: 'Point at the Phantom poster',
})

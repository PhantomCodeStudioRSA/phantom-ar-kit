#!/usr/bin/env node
// Downloads the MediaPipe models into vendor/mediapipe/models/ so builds can self-host them
// (the deploy workflow runs this before building). Skips files that are already there.
//   npm run fetch-models

import {mkdirSync, existsSync, writeFileSync} from 'fs'
import {resolve} from 'path'

const MODELS = {
  'hand_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  'selfie_segmenter.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  'selfie_multiclass_256x256.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
}

const dir = resolve('vendor/mediapipe/models')
mkdirSync(dir, {recursive: true})
let failed = 0
for (const [file, url] of Object.entries(MODELS)) {
  const out = resolve(dir, file)
  if (existsSync(out)) {
    console.log(`have  ${file}`)
    continue
  }
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    writeFileSync(out, Buffer.from(await res.arrayBuffer()))
    console.log(`got   ${file}`)
  } catch (e) {
    failed++
    console.warn(`miss  ${file}: ${e.message} (the site will load it from Google instead)`)
  }
}
process.exit(0)

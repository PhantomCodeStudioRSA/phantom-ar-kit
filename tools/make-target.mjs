#!/usr/bin/env node
// Turns an image into an 8th Wall image target, non-interactively.
//
//   npm run make-target -- path/to/print.jpg my-print
//
// Writes public/image-targets/<name>.json plus the luminance/thumbnail images, using the
// official @8thwall/image-target-cli with its default (centred 3:4) crop. For custom crops,
// cylinders or cones, run `npx @8thwall/image-target-cli` yourself.

import {spawn} from 'child_process'
import {resolve} from 'path'
import {existsSync, mkdirSync, rmSync} from 'fs'

const [image, name] = process.argv.slice(2)
if (!image || !name) {
  console.error('Usage: npm run make-target -- <image> <target-name>')
  process.exit(1)
}
if (!existsSync(image)) {
  console.error(`Image not found: ${image}`)
  process.exit(1)
}

const out = resolve('public/image-targets')
mkdirSync(out, {recursive: true})

// Answers, in order: image path, image type (flat), default crop (yes), output folder, name.
const answers = [resolve(image), '', '', out, name].join('\n') + '\n'

const cli = spawn('npx', ['-y', '@8thwall/image-target-cli@latest'], {
  stdio: ['pipe', 'inherit', 'inherit'],
  env: {...process.env, OVERWRITE_FILES: 'true'},
})
cli.stdin.end(answers)
cli.on('exit', (code) => {
  if (code !== 0) process.exit(code)
  // The cropped copy is not used by the engine; keep the repo lean.
  rmSync(resolve(out, `${name}_cropped.jpg`), {force: true})
  console.log(`\nDone. Use it with:
  import target from '../public/image-targets/${name}.json'
  startExperience({mode: 'image', imageTargets: [target], assetBase: <site root URL>, ...})`)
})

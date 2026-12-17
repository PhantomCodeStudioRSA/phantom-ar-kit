#!/usr/bin/env node
// Shrinks .glb models for mobile WebAR with glTF-Transform:
// welds and simplifies geometry, compresses it with Meshopt, resizes textures to
// at most 1024 px and converts them to WebP. Size budget per model: aim under 5 MB.
//
//   npm run optimize -- models/bust.glb             -> models/bust.opt.glb
//   npm run optimize -- models/bust.glb --ktx2      -> GPU-compressed KTX2 textures
//                                                      (needs the KTX-Software `toktx` tool)
//
// Meshopt models load with the kit's GLTFLoader out of the box.

import {spawnSync} from 'child_process'
import {statSync, existsSync} from 'fs'

const args = process.argv.slice(2)
const input = args.find(a => !a.startsWith('--'))
const ktx2 = args.includes('--ktx2')
if (!input || !existsSync(input)) {
  console.error('Usage: npm run optimize -- <model.glb> [--ktx2]')
  process.exit(1)
}
const output = input.replace(/\.glb$/i, '.opt.glb')

const run = (cmd) => {
  console.log(`> gltf-transform ${cmd.join(' ')}`)
  const r = spawnSync('npx', ['-y', '@gltf-transform/cli@4', ...cmd], {stdio: 'inherit'})
  if (r.status !== 0) process.exit(r.status || 1)
}

run([
  'optimize', input, output,
  '--compress', 'meshopt',
  '--texture-compress', ktx2 ? 'ktx2' : 'webp',
  '--texture-size', '1024',
  '--simplify', 'true',
  '--simplify-error', '0.0005',
])

const mb = f => (statSync(f).size / 1024 / 1024).toFixed(2)
console.log(`\n${input}: ${mb(input)} MB  ->  ${output}: ${mb(output)} MB`)
if (statSync(output).size > 5 * 1024 * 1024) {
  console.log('Still over 5 MB: lower --texture-size to 512 or reduce the polygon count in Blender.')
}

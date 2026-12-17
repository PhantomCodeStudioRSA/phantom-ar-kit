import {defineConfig} from 'vite'
import {readdirSync, createReadStream, existsSync, statSync} from 'fs'
import {resolve, extname, normalize} from 'path'

// Dev only: serves the 8th Wall engine straight from node_modules at /vendor/8thwall/<pkg>/...
// without Vite's transforms (they break the engine's own dynamic imports). Used by ?engine=local.
const TYPES = {'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.png': 'image/png', '.css': 'text/css'}
const vendor8thWall = () => ({
  name: 'pak-vendor-8thwall',
  configureServer(server) {
    server.middlewares.use('/vendor/8thwall', (req, res, next) => {
      const [pkg, ...rest] = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '').split('/')
      const root = resolve(import.meta.dirname, 'node_modules/@8thwall', pkg, 'dist')
      const file = normalize(resolve(root, rest.join('/')))
      if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next()
      res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream')
      res.setHeader('Access-Control-Allow-Origin', '*')
      createReadStream(file).pipe(res)
    })
  },
})

// Every .html file in demos/ (and projects/<name>/index.html made by the scaffolder)
// becomes its own page in the build.
const pages = {main: resolve(import.meta.dirname, 'index.html')}
readdirSync(resolve(import.meta.dirname, 'demos'))
  .filter(f => f.endsWith('.html'))
  .forEach((f) => { pages[`demos/${f.replace('.html', '')}`] = resolve(import.meta.dirname, 'demos', f) })
try {
  readdirSync(resolve(import.meta.dirname, 'projects'), {withFileTypes: true})
    .filter(d => d.isDirectory())
    .forEach((d) => { pages[`projects/${d.name}`] = resolve(import.meta.dirname, 'projects', d.name, 'index.html') })
} catch (e) { /* no projects yet */ }

// MediaPipe runtime + models, self-hosted so the site doesn't depend on Google storage or a CDN.
// Models are downloaded by `npm run fetch-models` (the deploy workflow runs it); if a model
// file is missing, the code falls back to Google's URL for it.
const MP_MODELS = {
  hands: ['hand_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
  selfie: ['selfie_segmenter.tflite', 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite'],
  multiclass: ['selfie_multiclass_256x256.tflite', 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite'],
}
const mediapipeAssets = () => {
  let dev = false
  const wasmDir = resolve(import.meta.dirname, 'node_modules/@mediapipe/tasks-vision/wasm')
  const modelDir = resolve(import.meta.dirname, 'vendor/mediapipe/models')
  return {
    name: 'pak-mediapipe-assets',
    configResolved(c) { dev = c.command === 'serve' },
    resolveId(id) { return id === 'virtual:pak-mediapipe' ? '\0virtual:pak-mediapipe' : null },
    load(id) {
      if (id !== '\0virtual:pak-mediapipe') return null
      const lines = []
      if (dev) {
        lines.push(`export const wasmLoader = '/vendor/mediapipe/wasm/vision_wasm_internal.js'`)
        lines.push(`export const wasmBinary = '/vendor/mediapipe/wasm/vision_wasm_internal.wasm'`)
      } else {
        lines.push(`export {default as wasmLoader} from '${wasmDir}/vision_wasm_internal.js?url'`)
        lines.push(`export {default as wasmBinary} from '${wasmDir}/vision_wasm_internal.wasm?url'`)
      }
      const entries = Object.entries(MP_MODELS).map(([key, [file, remote]]) => {
        const local = resolve(modelDir, file)
        if (!existsSync(local)) return `${key}: '${remote}'`
        if (dev) return `${key}: '/vendor/mediapipe/models/${file}'`
        lines.push(`import m_${key} from '${local}?url'`)
        return `${key}: m_${key}`
      })
      lines.push(`export const models = {${entries.join(', ')}}`)
      return lines.join('\n')
    },
    configureServer(server) {
      server.middlewares.use('/vendor/mediapipe', (req, res, next) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '')
        const [dir, ...rest] = rel.split('/')
        const root = dir === 'wasm' ? wasmDir : dir === 'models' ? modelDir : null
        if (!root) return next()
        const file = normalize(resolve(root, rest.join('/')))
        if (!file.startsWith(root) || !existsSync(file)) return next()
        res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [vendor8thWall(), mediapipeAssets()],
  assetsInclude: ['**/*.task', '**/*.tflite'],
  server: {
    // Tunnels for testing on a phone (camera needs HTTPS): ngrok, cloudflared, etc.
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.trycloudflare.com'],
  },
  build: {
    rollupOptions: {input: pages},
  },
})

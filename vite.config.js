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

export default defineConfig({
  base: './',
  plugins: [vendor8thWall()],
  server: {
    // Tunnels for testing on a phone (camera needs HTTPS): ngrok, cloudflared, etc.
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.trycloudflare.com'],
  },
  build: {
    rollupOptions: {input: pages},
  },
})

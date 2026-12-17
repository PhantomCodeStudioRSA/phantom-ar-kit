import {defineConfig} from 'vite'
import {readdirSync} from 'fs'
import {resolve} from 'path'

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
  server: {
    // Tunnels for testing on a phone (camera needs HTTPS): ngrok, cloudflared, etc.
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.trycloudflare.com'],
  },
  build: {
    rollupOptions: {input: pages},
  },
})

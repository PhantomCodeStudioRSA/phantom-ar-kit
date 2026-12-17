#!/usr/bin/env node
// Smoke test: builds the kit, then opens every demo (and project) in headless Chrome with
// the XR8 simulator and a fake webcam, and fails on shader/JS errors or a stalled loop.
// Screenshots go to .check/ so you (or Claude) can eyeball the results.
//
//   npm run check                 (needs: npm i -D playwright && npx playwright install chromium)
//   npm run check -- face-material   only pages whose path contains this text

import {spawnSync} from 'child_process'
import {mkdirSync, readdirSync, existsSync} from 'fs'
import {createServer} from 'vite'

const filter = process.argv[2] || ''

console.log('1/2 build')
const build = spawnSync('npx', ['vite', 'build', '--logLevel', 'warn'], {stdio: 'inherit'})
if (build.status !== 0) process.exit(build.status)

let chromium
try {
  ({chromium} = await import('playwright'))
} catch (e) {
  console.log('Build OK. Skipping browser checks: install them with\n  npm i -D playwright && npx playwright install chromium')
  process.exit(0)
}

const pages = readdirSync('demos').filter(f => f.endsWith('.html')).map(f => `/demos/${f}`)
if (existsSync('projects')) {
  readdirSync('projects', {withFileTypes: true}).filter(d => d.isDirectory())
    .forEach(d => pages.push(`/projects/${d.name}/index.html`))
}

console.log('2/2 simulator run')
mkdirSync('.check', {recursive: true})
const server = await createServer({server: {port: 5199}, logLevel: 'error'})
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,   // e.g. /usr/bin/google-chrome
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

let failed = 0
for (const path of pages.filter(p => p.includes(filter))) {
  const page = await browser.newPage({viewport: {width: 390, height: 780}})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !t.includes('404') && !t.includes('Failed to load resource')) errors.push(t)
  })
  await page.goto(`http://localhost:5199${path}?sim=webcam`)
  await page.waitForTimeout(5000)
  const frames = await page.evaluate(() => window.__simFrames || 0)
  const shot = `.check/${path.replace(/[/.]/g, '_')}.png`
  await page.screenshot({path: shot})
  const ok = errors.length === 0 && frames > 20
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${path}  (${frames} frames)  ${shot}`)
  errors.slice(0, 5).forEach(e => console.log(`      ${e.split('\n')[0]}`))
  await page.close()
}

await browser.close()
await server.close()
process.exit(failed ? 1 : 0)

# Phantom AR Kit

Phantom Code's WebAR component library. It's built on the **open-source 8th Wall engine** (MIT), with **MediaPipe** added for the two things 8th Wall doesn't include: hand tracking and segmentation. Each effect is a reusable component. For a client job, you swap in their brand, textures and models instead of starting from scratch.

| Component | Reference | 8th Wall feature | Add-on |
|---|---|---|---|
| `createFaceMaterial` | Liquid chrome face, VENENO chrome patches, mirror melt, wet glaze | Face Effects | none |
| `createArtworkAlive` | vonmash x xopherwallace framed bust | Image Targets | none |
| `createMirrorRipple` | "Have you touched virtuality yet": a water mirror that follows the fingertip | Camera pipeline | MediaPipe hands |
| `createLiquidSmear` | Xbox liquid melt | Camera pipeline | MediaPipe selfie segmentation (optional) |
| `createSkinTexture` | Painted chrome hands | Camera pipeline | MediaPipe multiclass segmentation |

Shared foundation: `startExperience` (engine boot), branded loader and errors, capture and share (tap for a photo, hold for a video, watermarked), analytics (GA4 and/or your own endpoint), gestures, reflection environments, `createCameraFx` (camera shaders and feedback buffers) and `createMediaPipe`.

## Quick start

```bash
npm install
npm run dev
```

Phones only open the camera over HTTPS. Expose the dev server with a tunnel, for example `npx cloudflared tunnel --url http://localhost:5173` or `ngrok http 5173`, then open the URL on your phone.

- `/` lists every demo.
- `?debug` on a demo opens tuning sliders. **Copy settings** puts the values on your clipboard, ready to paste into a project.
- `?sim=webcam` or `?sim=/test-media/clip.mp4` previews on a desktop with a simulated engine. It's useful for shaders and layout, but tracking is fake, so always test tracking on a phone.

## A client project in one command

```bash
npm run new-project -- lacoste-tryon --effect face-material --brand "Lacoste" --primary "#004526" --accent "#ffffff"
```

This creates `projects/lacoste-tryon/`, which `npm run build` includes automatically. The generated `main.js` is short and readable:

```js
import {startExperience, createCameraFx, createFaceMaterial} from '../../src/index.js'

const fx = createCameraFx()
const effect = createFaceMaterial({preset: 'liquidChrome', fx})

startExperience({
  mode: 'face',
  brand: {name: 'Lacoste', colors: {primary: '#004526'}},
  analytics: {experience: 'lacoste-tryon'},
  modules: [fx.pipelineModule(), effect.pipelineModule()],
})
```

## Components

### Face Material (`mode: 'face'`)
```js
const fx = createCameraFx()                       // optional: chrome reflects the live camera
const face = createFaceMaterial({preset: 'chromePatches', fx, mask: '/masks/client.png'})
face.setPreset('wetGlaze')                        // switch live
face.set({roughness: 0.1, camReflect: 0.5})       // tweak live
```
The presets are `liquidChrome`, `chromePatches`, `mirrorMelt` and `wetGlaze`. For custom shapes, paint the mask on 8th Wall's face texture template (white = material, black = skin). The `env` option sets the reflections: `'studio'`, `'brand'` (built from the brand palette) or an equirectangular `.jpg`/`.hdr` URL.

### Artwork Comes Alive (`mode: 'image'`)
```bash
npm run make-target -- art/print.jpg client-print     # creates public/image-targets/client-print.json
npm run optimize -- models/bust.glb                   # creates models/bust.opt.glb (Meshopt + WebP)
```
```js
const art = createArtworkAlive({target: 'client-print', model: '/models/bust.opt.glb', entrance: 'rise'})
startExperience({mode: 'image', imageTargets: [target], assetBase: siteRootUrl, modules: [art.pipelineModule()]})
```
Entrances are `emerge` (out of the print), `rise` (up from the bottom edge) or `none`. Clipping hides anything behind the print or below its edge. Without a model, a placeholder bust is shown. Use `public/image-targets/phantom-poster_original.jpg` as a test print.

### Mirror Ripple (`mode: 'camera'`)
```js
const fx = createCameraFx()
const mp = createMediaPipe({hands: true})
const ripple = createMirrorRipple({fx, mp, reflectSide: 'left'})
```
By default (`follow: true`), the mirror surface sits at the index fingertip, so the hand meets its own reflection. Each touch sends thin elliptical ripples through it that bend the reflection. Use `follow: false` for a fixed line that ripples when touched. Taps on the screen also ripple, and `sound: false` turns off the touch sound. The look is set by `freq`, `speed`, `decay`, `amount`, `squash`, `shade` and `realSide`.

### Liquid Smear (`mode: 'camera'`)
```js
const fx = createCameraFx()
const mp = createMediaPipe({segmentation: 'selfie', fps: 20})   // or null to melt the whole frame
const smear = createLiquidSmear({fx, mp, palette: ['#0a2a8f', '#1f6bff', '#3fd2ff', '#e8f6ff']})
```
The main settings are `gain` (how easily it melts), `recovery` (how fast it settles back), `advect` (how far pixels drag) and `tint` (how much palette colour bleeds in at the edges). If the image looks noisy when nothing is moving, raise `threshold`.

### Skin Texture (`mode: 'camera'`)
```js
const fx = createCameraFx()
const mp = createMediaPipe({segmentation: 'multiclass', hands: true})
const skin = createSkinTexture({fx, mp, ring: true, includeFace: false, pattern: null})
```
By default the skin gets a procedural liquid-marble chrome. To use your own look, pass `pattern: '/textures/x.jpg'`. The real lighting still shows through, controlled by `shade`.

## Building your own effects

Any 8th Wall camera pipeline module works alongside these components. The kit adds:

- `fx.material({fragmentShader, uniforms})`: a full-screen shader that can call `sampleCamera(uv)`, `screenToVideo(uv)`, `uTime` and `uResolution`.
- `fx.createTarget(scale)` and `fx.createPingPong(scale)`: render targets that follow the canvas size, for multi-pass and feedback effects.
- `fx.onFrame(fn)`, `fx.renderPass(mat, target)` and `fx.setOutput(mat)`.
- `fx.videoToScreen(point)`: places MediaPipe landmarks on screen.
- `glsl.NOISE`, `glsl.PALETTE`: shared shader snippets.

## Calibration flags (check on first phone test)

- `createCameraFx({flipY: true})`: use this if a camera effect shows the feed upside down on a device.
- `createCameraFx({mirror: true/false})`: overrides the automatic selfie mirroring.
- Face masks follow 8th Wall's face template. If patches land in the wrong place, check the mask orientation against the template.

## Performance budget

- Keep the total download under about 10 to 15 MB, and each model under 5 MB (`npm run optimize`).
- MediaPipe loads only on pages that use it. On budget phones, lower `fps` and lower `resolution` on the liquid smear.
- `npm run check` builds everything and runs each page headlessly in the simulator. It needs `npm i -D playwright && npx playwright install chromium`.

## Deploying

`npm run build` outputs static files to `dist/`. Host them on any HTTPS host: Netlify, Vercel, Cloudflare Pages, or GitHub Pages using the included workflow.

## Licences

See [NOTICE.md](NOTICE.md). The kit uses the MIT-licensed open-source 8th Wall engine. `mode: 'world'` (SLAM) loads the free but closed-source 8th Wall engine binary, which has its own licence and attribution rules, so read those before shipping world-tracking client work.

## Claude plugin

`claude-plugin/` holds the **phantom-ar** plugin. Its skills teach Claude this kit, analyse reference effects, build new components and set up client projects. Zip the folder as `phantom-ar.plugin` to install it.

# Phantom AR Kit: notes for Claude

This is Phantom Code's WebAR component library: the open-source 8th Wall engine, three.js and MediaPipe, built with Vite as plain ES modules (no TypeScript).

## Layout
- `src/core/`: boot (`startExperience`), brand, UI (loader, errors, hint), capture, analytics, gestures, environment maps
- `src/pipeline/camera-fx.js`: camera texture access, full-screen shader passes, ping-pong targets, coordinate mapping
- `src/mediapipe/bridge.js`: hand landmarks and segmentation masks as an 8th Wall pipeline module
- `src/effects/<name>/`: one component per folder, each exporting `create<Name>()` and returning `{pipelineModule, set, ...}`
- `demos/`: one page per component, with `?debug` sliders (`demos/demo-helpers.js`)
- `projects/<client>/`: client experiences made by `npm run new-project`
- `tools/`: scaffolder, image-target maker, model optimiser, smoke check, desktop simulator (`tools/sim`)

## Conventions
- Every effect is an 8th Wall camera pipeline module. Camera effects take an `fx` (createCameraFx) and optionally an `mp` (createMediaPipe). Order the modules as `fx`, then `mp`, then the effect.
- Coordinate spaces: **screen uv** has its origin at the bottom left (shader `vUv`). **Video uv** has its origin at the top left (MediaPipe output, mask textures). Convert with `fx.videoToScreen`, `fx.screenToVideo` or `screenToVideo()` in GLSL. Never hand-roll the crop or mirror maths.
- Colours come from `getBrand()` (`palette`, `colors.accent`, ...), so one `setBrand()` call re-skins an experience.
- Before custom GL work, call `renderer.resetState()`, because 8th Wall shares the GL context. `createCameraFx` does this before frame callbacks.
- Raw 8th Wall WebGLTextures are wrapped with `THREE.ExternalTexture` (`sourceTexture`).
- vec3/vec4 uniform arrays must hold THREE.Color/Vector objects, not plain objects.
- Keep effects self-contained and tunable: expose the main numbers as options, mirror them in `set()`, and add them to the demo's `debugPanel`.
- Never edit files under `node_modules/`, and keep `public/test-media/` (local footage) out of git.

## Adding a new effect
1. Create `src/effects/<name>/index.js` following the existing components (options with defaults, uniforms, `pipelineModule`, `set`).
2. Export it from `src/index.js`.
3. Add `demos/<name>.html` and `.js` with a `debugPanel`, plus a card in the root `index.html`.
4. Add a template to `tools/new-project.mjs`.
5. Run `npm run check -- <name>` and look at `.check/*.png`. Then test on a phone, because the simulator fakes tracking.

## 8th Wall facts that matter here
- Open-source engine: Face Effects, Image Targets and Sky Effects, but **no SLAM and no hand tracking**. Image targets still use the chunk name `slam`.
- Face events: `facecontroller.faceloading`, `facescanning` (geometry) and `facefound`/`faceupdated`/`facelost` (pose plus vertices).
- Image events: `reality.imagefound`/`imageupdated`/`imagelost`. The print lies in the anchor's XY plane, facing +Z, sized `scaledWidth` x `scaledHeight`.
- Image targets are made with `@8thwall/image-target-cli` (`npm run make-target`).
- Engine source for reference: https://github.com/8thwall/8thwall (`reality/app/xr/js/src`).

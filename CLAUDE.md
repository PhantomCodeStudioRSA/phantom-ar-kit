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
- The 8th Wall camera texture is stored top row first in every mode; `createCameraFx` flips it by default (`flipY: true`), and the simulator uploads its frames the same way. Add `?tracking=legacy` to use the offline MediaPipe solutions on the real engine.
- Raw 8th Wall WebGLTextures are wrapped with `THREE.ExternalTexture` (`sourceTexture`).
- vec3/vec4 uniform arrays must hold THREE.Color/Vector objects, not plain objects.
- Colour spaces: full-screen camera shaders work in the camera's sRGB values, so give them colours with `rawColor(hex)` or `hexToRgb(hex)`, not `new THREE.Color(hex)` (which converts to linear and looks too dark). In three.js materials (face material), convert camera samples to linear (`pow(c, 2.2)`) before mixing them into lighting.
- Face materials use 8th Wall's face layout. `public/templates/face-template.png` shows it, and `src/effects/face-material/masks.js` has measured feature positions (`FACE`). `startExperience` requests the face, eyes and mouth mesh parts.
- Keep effects self-contained and tunable: expose the main numbers as options, mirror them in `set()`, and add them to the demo's `debugPanel`.
- Never edit files under `node_modules/`, and keep `public/test-media/` (local footage) out of git.

## Adding a new effect
1. Create `src/effects/<name>/index.js` following the existing components (options with defaults, uniforms, `pipelineModule`, `set`).
2. Export it from `src/index.js`.
3. Add `demos/<name>.html` and `.js` with a `debugPanel`, plus a card in the root `index.html`.
4. Add a template to `tools/new-project.mjs`.
5. Run `npm run check -- <name>` and look at `.check/*.png`.
6. Match against the reference. Put clean test footage in `public/test-media/` (it's gitignored), open `demos/<name>.html?sim=/test-media/<clip>.mp4` headlessly, and compare screenshots side by side with the reference frames. Under `npm run dev`, the simulator runs real MediaPipe face, hand and selfie tracking (legacy solutions packages in devDependencies), and the face drives 8th Wall's exact mesh (`tools/sim/face-mesh-8thwall.json`). Test on a phone before shipping.

## Standard face test clip (always use it)
Every face filter (face-material presets and anything else in face mode) is tested on the owner's chosen clip, `public/test-media/fvr.y4m` (a real face turning, from the "Filter vs Reality" reel; converted at 480x854, played forward then backward). Run it through the real engine with `FAKE_CAM=public/test-media/fvr.y4m` and `?engine=local&desktop`, and compare against the reference frames. Don't substitute other footage (the sliding photo `person-move.y4m` or `portrait.y4m`) for face reviews; if a test needs more movement than the clip has, say so and ask for a clip. The source video is gitignored with the rest of `public/test-media/`.

## Testing on the real engine (not the simulator)
`npm run dev`, then open a page with `?engine=local&desktop`. This loads the actual 8th Wall engine from node_modules (served raw at `/vendor/8thwall/...` by a Vite plugin) and allows desktop webcams. Headless Chrome can feed a clip as the camera with `--use-file-for-fake-video-capture=clip.y4m` (convert with ffmpeg). Face tracking works this way. Image-target detection did not trigger under headless SwiftShader, so test image targets on a phone.

## 8th Wall facts that matter here
- The engine's three.js renderer calls `XR8.XrController.updateCameraProjectionMatrix` even when the image-target/SLAM chunk isn't loaded. In face and camera modes, `loadEngine` installs a small stand-in so it doesn't crash ("Oops, something went wrong").
- Open-source engine: Face Effects, Image Targets and Sky Effects, but **no SLAM and no hand tracking**. Image targets still use the chunk name `slam`.
- Face events: `facecontroller.faceloading`, `facescanning` (geometry) and `facefound`/`faceupdated`/`facelost` (pose plus vertices).
- Image events: `reality.imagefound`/`imageupdated`/`imagelost`. The print lies in the anchor's XY plane, facing +Z, sized `scaledWidth` x `scaledHeight`.
- Image targets are made with `@8thwall/image-target-cli` (`npm run make-target`).
- Engine source for reference: https://github.com/8thwall/8thwall (`reality/app/xr/js/src`).

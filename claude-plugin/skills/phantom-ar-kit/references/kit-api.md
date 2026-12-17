# Phantom AR Kit API (v0.1)

All exports come from `src/index.js`.

## Foundation

### startExperience(options)
| Option | Default | Notes |
|---|---|---|
| `mode` | `'face'` | `face`, `image`, `camera`, `world` |
| `camera` | by mode | `'front'` for face/camera, `'back'` for image/world |
| `modules` | `[]` | effect pipeline modules, in order |
| `face` | `{}` | passed to `XR8.FaceController.configure` |
| `imageTargets` | `[]` | target JSON objects from `npm run make-target` |
| `assetBase` | `null` | URL that relative target `imagePath`s resolve against (the site root) |
| `capture` | `true` | shutter button: tap for a photo, hold for a video (15 s max), watermarked |
| `analytics` | `null` | `{experience, endpoint, debug}`; GA4 is used if `gtag` exists |
| `brand` | `null` | `setBrand()` overrides |
| `hint` | brand `scanHint` | text, or `false` |
| `onReady` | `null` | called with `{scene, camera, renderer}` |

URL flags: `?sim=webcam` or `?sim=<video>` runs the desktop simulator.

### Brand
`rawColor(hex)` returns a THREE.Color holding the sRGB value as-is; use it for colours in camera shaders. `setBrand({name, logoUrl, watermark, colors: {primary, accent, background, text}, palette: [4 hex], fontFamily, scanHint})`, `getBrand()`, `hexToRgb(hex)` (returns 0..1 values).

### Analytics
`initAnalytics({experience, endpoint, debug})` and `track(event, params)`. The automatic events are `session_start`, `session_end` (with seconds), `camera_started`, `camera_failed`, `face_found`, `target_found`, `target_lost`, `photo_taken`, `video_recorded`, `shared`, `downloaded`, `effect_triggered` and `content_loaded`.

### Other foundation exports
- Capture: `takePhoto()`, which resolves to a Blob, plus `startVideo({onReady})`, `stopVideo()`, `shareBlob(blob, name)` and `mountCaptureButton()`.
- Gestures: `attachGestures(canvas, object3d, {minScale, maxScale, spinSpeed, onChange})`, which returns a dispose function.
- Environment: `createEnvironment(renderer, 'studio' | 'brand' | url)`, which resolves to a PMREM texture.
- UI: `showHint(text)`, `hideHint()`, `showLoader()` and `hideLoader()`.

### createCameraFx({mirror = auto, flipY = true})

`flipY` defaults to true: the 8th Wall camera texture is stored top row first in face, camera and image modes alike.
- `pipelineModule()`: add it after `XR8.Threejs`. Its `onUpdate` wraps the camera texture and runs the `onFrame` callbacks.
- `material({fragmentShader, uniforms, defines, transparent})`: a full-screen ShaderMaterial. Its fragment can use `vUv`, `sampleCamera(uv)`, `screenToVideo(uv)`, `videoToTex(v)`, `uTime`, `uResolution`, `uMirror` and `uCrop`.
- `createTarget(scale, {type})` and `createPingPong(scale, {type})`, which has `{read, write, swap()}`.
- `renderPass(material, target | null)`, `setOutput(material)` (draws behind the 3D content) and `onFrame(fn({time, dt, fx}))`.
- `videoToScreen({x, y})`, `screenToVideo({x, y})`, `isMirrored()`, `size`, `uniforms` and `renderer`.

### createMediaPipe({hands, segmentation, fps = 30, delegate = 'GPU', maskSmoothing = 0.4, onReady})
- `hands` is `true` or `{numHands}`. `segmentation` is `false`, `'selfie'` or `'multiclass'`.
- `.hands` gives `[{landmarks: [{x, y, z}] (video uv), handedness}]`. The `HAND` constants include `WRIST 0`, `THUMB_TIP 4`, `INDEX_TIP 8`, `MIDDLE_TIP 12`, `RING_TIP 16` and `PINKY_TIP 20`, and the palm is 9.
- `.maskTexture` is a DataTexture sampled in video uv. For `selfie`, R = person. For `multiclass`, R = person, G = body skin, B = face skin, A = hair.
- When both models run, they alternate frames. The models load lazily from Google storage and the wasm from jsDelivr.

## Effects

| Factory | Key options | `set()` keys |
|---|---|---|
| `createFaceMaterial({preset, fx, ...})` | presets `liquidChrome`, `veneno` (alias `chromePatches`), `mirrorMelt`, `wetGlaze`; material: `env` ('studio'/'brand'/'sky'/4 colours/url), `envIntensity`, `color`, `metalness`, `roughness`, `clearcoat`, `iridescence`, `opacity`, `ior`, `blend` ('normal'/'additive'); motion: `warp`, `warpScale`, `warpSpeed`, `normalWobble`, `wobbleScale`; camera chrome (needs fx): `camReflect`, `camWarp`, `camFringe`, `camBlur`, `camTint`, `camSaturation`, `camContrast`, `camGain`, `camRamp` [dark, mid, light], `camRampMix`, `specBoost`; mask: `mask` ('patches'/'melt'/url on the face template), `maskMode` ('cutout'/'twoTone'), `maskEdge`, `maskNoise`, `colorB`, `roughnessB`, `camReflectB`; extras: `autoExposure` (centres the metal on the surrounding skin), `camEnvOuter` (reflect the surroundings at the picture edge instead of the face), `fallingDrops`, `fallingSize`, `fallingGravity` (drops that gather at the chin, jaw and nose and fall off); `eyeHoles` (default true: open eyes in the mesh); rain simulation (`rainSim: true`, used by the rain preset): `rainRate`, `rainDropSize`, `rainFallSpeed`, `beadSize`, `startBeads`, `maxBeads`, `runChance`, `runSpeed`, `maxRunners`, `dry`, `gloss`, `rimIridescence`, `edgeFade`, `droplets`, `dropletSize`, `drips`, `dripSpeed`; delayed layers: `layers` (face meshes stacked behind each other; liquidChrome uses 3), `layerDelay` (exponential smoothing time constant per layer: layer i eases towards the face over i x layerDelay seconds), `layerDepth`, `layerScale`, `layerLooks` (per-layer option overrides plus `delay`, `scale`, `depth`; liquidChrome: red chrome layer, then a clear glass shell) | any option (uniform-only changes apply live; others rebuild the material); also `setPreset(name, overrides)` |
| `createArtworkAlive({target, model, scale, offset, entrance, entranceSeconds, clipToFrame, env, gestures, keepOnLost, onFound, onLost})` | `entrance` is `emerge`, `rise` or `none`; a placeholder bust is used when there's no model | none; exposes `anchor` and `content` |
| `createMirrorRipple({fx, mp, follow, axis, reflectSide, fingers, touchDistance, emitEvery, freq, speed, decay, amount, squash, shade, realSide, tint, tintAmount, seam, smoothing, sound, tapToRipple})` | `follow` (default) puts the surface at the fingertip; `reflectSide` is `left`, `right`, `top` or `bottom` | all look options, plus `follow`, `emitEvery`, `smoothing`; also `addRipple(x, y, strength)` |
| `createLiquidSmear({fx, mp, resolution, historyResolution, every, meltWarp, meltLength, meltGain, delay, strips, stripMix, warp, drift, echo, echoLength, echoSpread, halo, gloss, edgeTint, palette})` | Time smear: the person is drawn from a ring of the last 8 stored frames, so moving drags features like liquid while the face stays recognisable. `mp` with `selfie` segmentation limits it to the person and drives the blue echo; `null` uses motion. `echoLength` is per 1/30 s | all options |
| `createSkinTexture({fx, mp, includeFace, style, pattern, scale, flowSpeed, contrast, midpoint, bandEdge, seams, holo, shade, iridescence, glow, glowAmount, ring, palette})` | needs `mp` with `multiclass` segmentation; `style` is `chrome` (posterised metal, default) or `marble`; `ring` (`true` or `{radius, color, width}`) floats between both palms and needs `hands: true` | `scale`, `flowSpeed`, `contrast`, `midpoint`, `bandEdge`, `seams`, `holo`, `shade`, `iridescence`, `glowAmount`, `includeFace`, `glow`, `style`, `palette` |

## Tools (npm scripts)
- `npm run new-project -- <name> --effect <effect> [--brand] [--primary] [--accent] [--watermark]`
- `npm run make-target -- <image> <name>`, which writes `public/image-targets/<name>.json`
- `npm run optimize -- <model.glb> [--ktx2]`, which writes `<model>.opt.glb` (Meshopt + WebP, textures up to 1024 px)
- `npm run check [-- filter]`
- `npm run dev`, `npm run build` (output in `dist/`) and `npm run preview`

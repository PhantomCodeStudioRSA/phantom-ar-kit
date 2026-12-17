# 8th Wall facts (as of December 2026)

## Status
- Niantic shut down the hosted 8th Wall platform. The project now lives on as community open source at 8thwall.org and github.com/8thwall/8thwall (the transition completed on 28 February 2026).
- **Open-source engine** (`@8thwall/engine`, MIT): core engine, Face Effects, Image Targets and Sky Effects. It has **no SLAM and no hand tracking**.
- **Engine binary** (`@8thwall/engine-binary`, free but closed source, limited-use licence): adds World Effects (SLAM) and Absolute Scale. The kit can load its SLAM chunk into the open-source engine (`mode: 'world'`). Check the licence and attribution guidelines before shipping it.
- Not available anywhere: VPS, Lightship Maps and Hand Tracking.
- 8th Wall Desktop is an open-source visual editor. A community MCP server (superdwayne/8thwallmcp) drives it from Claude Desktop; it's third-party, so review its code before installing.

## Loading
- `<script src=".../@8thwall/engine@0.1.0/dist/xr.js" data-preload-chunks="face">`. Image targets use the chunk name `slam`, even in the open-source engine (it loads `xr-tracking.js`).
- To get SLAM, use `data-preload-chunks="slam: https://cdn.jsdelivr.net/npm/@8thwall/engine-binary@1/dist/xr-slam.js"`.
- `window.XR8` is ready on the `xrloaded` event. `XR8.Threejs` needs a global `window.THREE`.

## Pipeline modules
- Hooks: `onBeforeRun`, `onCameraStatusChange({status, video, reason})` (statuses: `requesting`, `hasStream`, `hasVideo`, `failed`), `onStart({canvas, canvasWidth, canvasHeight, videoWidth, videoHeight, config})`, `onUpdate({cameraTexture, processCpuResult, frameStartResult})`, `onRender`, `onCanvasSizeChange`, `onVideoSizeChange`, `onDeviceOrientationChange`, `onPaused`, `onResume` and `onException`. Events go in `listeners: [{event, process}]`.
- Exports: `XR8.GlTextureRenderer`, `XR8.Threejs` (with `xrScene()` returning `{scene, camera, renderer, cameraTexture}`), `XR8.FaceController`, `XR8.XrController`, `XR8.CanvasScreenshot`, `XR8.MediaRecorder`, `XR8.XrConfig`, `XR8.XrDevice` and `XR8.LayersController` (sky).

## Face Effects
- `XR8.FaceController.configure({meshGeometry: ['face' | 'mouth' | 'eyes' | 'iris'], maxDetections, coordinates: {mirroredDisplay}, uvType})`.
- Events:
  - `facecontroller.faceloading` and `facescanning`: detail is `{pointsPerDetection, indices: [{a, b, c}], uvs: [{u, v}]}`.
  - `facefound` and `faceupdated`: detail is `{id, transform: {position, rotation, scale, scaledWidth, scaledHeight, scaledDepth}, vertices, normals, attachmentPoints}`.
  - `facelost`: detail is `{id}`.
- Attachment points: forehead, eyebrows (inner, middle, outer), ears, cheeks, noseBridge, noseTip, eyes, eye outer corners, upperLip, lowerLip, mouth, mouth corners and chin. There are also ear points (lobe, canal, helix).
- Face textures follow 8th Wall's face template, with the forehead at the top and flipY true. The mesh uses MediaPipe's 468-point topology (plus 10 iris points). The template is a selfie view: the subject's right eye sits on the image's right. The kit has `public/templates/face-template.png` and measured feature positions in `src/effects/face-material/masks.js`.
- Pass `meshGeometry: ['face', 'eyes', 'mouth']` to fill the eye and mouth holes, which the kit does by default.

## Image Targets
- Make them with `npx @8thwall/image-target-cli` (or the kit's `npm run make-target`). It outputs a JSON file plus a luminance image, and supports flat, cylinder and cone targets.
- Set them up with `XR8.XrController.configure({disableWorldTracking: true, imageTargetData: [json]})`.
- Events: `reality.imagefound`, `imageupdated` and `imagelost`, with detail `{name, type, position, rotation, scale, scaledWidth, scaledHeight}`. The print lies in the anchor's XY plane, facing +Z.
- Good targets have high contrast, lots of non-repeating detail and a 3:4 aspect, with no large flat areas.

## Capture
- `XR8.CanvasScreenshot.takeScreenshot()` resolves to a base64 JPEG.
- `XR8.MediaRecorder.recordVideo({onProcessFrame({ctx}), onVideoReady({videoBlob}), onError})` and `stopRecording()`. Configure it with `{maxDurationMs, enableEndCard, requestMic}`.

## Where to look in the source
In `github.com/8thwall/8thwall`: `reality/app/xr/js/src/` has `face-controller.ts`, `tracking-controller.ts` (image targets), `threejs-renderer.ts`, `gl-renderer.ts`, `media-recorder.ts`, `types/callbacks.ts` and `types/pipeline.ts`. `packages/xrextras` has the helpers.
- The camera texture passed to onUpdate (`cameraTexture`) is stored top row first in every mode, so a full-screen shader must flip v when sampling it. `createCameraFx` does this by default (`flipY: true`).

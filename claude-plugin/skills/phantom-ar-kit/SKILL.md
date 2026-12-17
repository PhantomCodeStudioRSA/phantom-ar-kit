---
name: phantom-ar-kit
description: >
  This skill should be used when working on Phantom Code's WebAR work or the phantom-ar-kit
  repo: when the user mentions "8th Wall", "WebAR", "AR effect", "face filter", "image target",
  "camera shader", "MediaPipe", "the AR kit", "Phantom AR", or asks to tune, fix, extend or
  explain an existing AR component (face material, mirror ripple, liquid smear, skin texture,
  artwork alive). It holds the kit's architecture, conventions and the 8th Wall facts that matter.
metadata:
  version: "0.1.0"
---

# Phantom AR Kit

Phantom Code's WebAR component library lives at `github.com/PhantomCodeStudioRSA/phantom-ar-kit`. It's built on the **open-source 8th Wall engine** (MIT, loaded from jsDelivr), **three.js** and **MediaPipe** (only for hand tracking and segmentation, which 8th Wall doesn't include), bundled with Vite as plain ES modules.

## Getting the code

1. If the repo isn't in the session, attach it (`PhantomCodeStudioRSA/phantom-ar-kit`) and clone it, or ask the user to attach it.
2. Read the repo's `CLAUDE.md` first. It is the source of truth and overrides this summary if they differ.
3. Run `npm install`.

## Architecture at a glance

- `startExperience({mode, modules, ...})` boots everything. The modes are `face`, `image`, `camera` (shader effects, no tracking) and `world` (SLAM, which uses the closed-source engine binary, so check its licence).
- Every effect is an **8th Wall camera pipeline module**. Camera effects take `fx` (`createCameraFx`) and optionally `mp` (`createMediaPipe`). Module order is `fx`, then `mp`, then the effect.
- `createCameraFx` provides `material()`, `createTarget()`, `createPingPong()`, `renderPass()`, `setOutput()`, `onFrame()`, `videoToScreen()` and `screenToVideo()`. In GLSL it provides `sampleCamera(uv)`, `screenToVideo(uv)`, `uTime` and `uResolution`.
- Components return `{pipelineModule, set(changes), ...}` and read their colours from `getBrand()`.

For the full API, see `references/kit-api.md`. For the engine facts and limits, see `references/8thwall-facts.md`. For ready-to-adapt shader techniques, see `references/shader-recipes.md`.

## Rules that prevent the common bugs

- **Coordinate spaces.** Screen uv has its origin at the bottom left. Video uv (MediaPipe, masks) has its origin at the top left. Always convert with the kit's helpers, because they handle the cover-crop and selfie mirroring.
- Call `renderer.resetState()` before custom GL work outside `fx.onFrame`, because 8th Wall shares the GL context.
- Wrap raw 8th Wall WebGLTextures with `THREE.ExternalTexture`.
- Uniform arrays of vec3/vec4 must hold `THREE.Color`/`THREE.Vector4` objects.
- Never claim hand tracking, body tracking or SLAM comes from the open-source 8th Wall engine. Hands and segmentation come from MediaPipe, and SLAM comes from the engine binary.

## Testing

1. Run `npm run check` (or `npm run check -- <name>`). It builds the kit, runs every page headlessly in the XR8 simulator with a fake webcam, and saves screenshots to `.check/`. Look at the screenshots, don't just read the PASS lines. If Playwright is missing, install it with `npm i -D playwright && npx playwright install chromium`, or point `CHROME_PATH` at an installed Chrome.
2. For desktop previews, use `?sim=webcam` or `?sim=/test-media/<clip>.mp4`. Clips go in `public/test-media/`, which is gitignored. Never commit third-party footage.
3. Tracking is fake in the simulator, so say plainly that the user must test on a phone over HTTPS (with a tunnel such as cloudflared or ngrok). Demos accept `?debug` for live sliders.

## Working with the user

The user is a creative technologist and the founder of Phantom Code. Talk in terms of the effect and how it looks and feels on a phone, not file paths. After any change, give them the URL or page to open on their phone and the `?debug` sliders worth trying.

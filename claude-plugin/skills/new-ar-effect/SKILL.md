---
name: new-ar-effect
description: >
  This skill should be used when the user asks to "build this effect", "make a new AR component",
  "add an effect to the kit", "turn this filter into a component", "make a new preset", or wants a
  new 8th Wall / WebAR effect added to the Phantom AR Kit (camera shader, face material, image
  target, hand or segmentation effect).
metadata:
  version: "0.1.0"
---

# Build a new effect component

Load the `phantom-ar-kit` skill first for conventions. Read its `references/kit-api.md` and `references/shader-recipes.md` before writing shaders.

## 0. Decide: preset or component

If the effect is a variation of an existing component (a different mask, palette, material or numbers), add a **preset** or options instead of a new component. Face looks go in `src/effects/face-material/presets.js`. Only create a new component when the technique is new.

## 1. Plan (tell the user in two or three lines)

- The mode (`face`, `image`, `camera` or `world`), plus any add-on (MediaPipe hands or segmentation) and why.
- The passes or materials needed.
- The options the user will want to tune. Every visual number worth changing should be an option.

## 2. Write the component

Create `src/effects/<kebab-name>/index.js` and follow the existing components exactly:

- `export const create<Name> = ({fx, mp, ...options with defaults}) => {...}`
- Uniforms built from the options, and colours from `getBrand()` and `hexToRgb`.
- `pipelineModule()` with a unique `name: 'pak-<name>'`. Do setup in `onStart` (use `fx.setOutput` for camera effects, or add 3D to `XR8.Threejs.xrScene().scene`) and per-frame work in `fx.onFrame` or `onUpdate`. Put 8th Wall events in `listeners`.
- Return `{pipelineModule, set(changes), ...handy methods}`.
- Call `track('effect_triggered', {effect})` on the main interaction.
- Write a header comment naming the reference it recreates, the 8th Wall feature it uses and any add-on.

Then export it from `src/index.js`.

## 3. Demo, gallery and template

- Add `demos/<name>.html` (copy an existing one) and `demos/<name>.js`, using `startExperience`, a sensible `hint`, and a `debugPanel` with every tunable option.
- Add a card to the root `index.html` with a tag for the feature or add-on.
- Add an entry to `BODIES` and `EFFECTS` in `tools/new-project.mjs`.
- Add a row to the README component table and a short usage section.

## 4. Verify (don't skip this)

1. Run `npm run check -- <name>`, then open `.check/*<name>*.png` and check that the effect is actually visible and correct, not just a PASS.
2. If there's a reference clip, put it in `public/test-media/` (it's gitignored) and screenshot `demos/<name>.html?sim=/test-media/<clip>.mp4` at a few moments. Compare the screenshots with the reference frames and tune the defaults until they match the feel.
3. Fix shader compile errors and console errors before reporting.
4. Be explicit that the simulator fakes tracking. The user must test on a phone, and should use `?debug` to tune.

## 5. Ship

Commit with a clear message. Push only if the user asked, or if this task already involved pushing. Tell the user which demo to open on their phone and which sliders to try first.

---
name: analyze-ar-reference
description: >
  This skill should be used when the user shares a video, screen recording or screenshots of an
  AR effect (Instagram, Snapchat, TikTok or WebAR) and asks "can we build this", "is this possible
  with 8th Wall", "what is this effect", "how would we make this", "I want work like this", or sends
  example effects to turn into components. It breaks the effect down, says whether the 8th Wall
  approach can do it, and maps it to Phantom AR Kit components.
metadata:
  version: "0.1.0"
---

# Analyse a reference AR effect

Break each reference into how it works, then give an honest verdict for the 8th Wall + MediaPipe approach. If the user says more examples are coming, give the verdict for each one and **wait for the full set before building**.

## 1. Look at the whole clip

- For video, make a contact sheet with `bash ${CLAUDE_PLUGIN_ROOT}/skills/analyze-ar-reference/scripts/frame-grid.sh <video> <out.jpg> 12 4`, then view the image. Copy uploads into a working folder first. For clips over 15 s, or when the action is fast, sample 16 frames.
- For screenshots, read the effect from the image. The handle or caption in a story often names the creator, so use it only as context.
- Several clips can show the same effect (for example, the same filter on different people). Treat those as one effect.

## 2. Describe it in plain words

State what the viewer sees and what triggers it: movement, touch, a face, a print or time. Then name the effect family:

| Family | Signals | 8th Wall approach |
|---|---|---|
| Camera shader | the whole image is distorted, mirrored, melted, glitched or recoloured | `createCameraFx` (native camera pipeline) |
| Face mesh material | a texture or material follows the face | Face Effects, natively (`createFaceMaterial`) |
| Face-anchored 3D | hats, glasses or objects on the head | Face Effects attachment points, natively |
| Image target | content tied to a poster, print, label or packaging | Image Targets, natively (`createArtworkAlive`) |
| Hand interaction | fingertip touches, gestures | needs the MediaPipe hands add-on |
| Person, skin or hair segmentation | only the person, skin or hair is affected; background swap | needs the MediaPipe segmentation add-on |
| Sky | sky replaced | Sky Effects, natively (LayersController) |
| World placement | objects on floors or tables, portals | needs SLAM from the closed-source engine binary (licence caveat) |
| Body tracking | full skeleton, clothing on the body | MediaPipe Pose, which is possible but weaker than Snap's |
| Not possible on the web today | LiDAR depth occlusion, VPS, Snap-quality body mesh | say so plainly |

## 3. Give the verdict

For each effect, write a short block:

- **What it does**, in one or two sentences.
- **Verdict**: possible natively in 8th Wall, possible with an add-on (name it), or not possible (and why).
- **How**: two to four bullets on the technique (shaders, passes, tracking).
- **Difficulty**: easy, medium or high.
- **Performance**: whether it runs on mid-range phones, and what to lower on budget ones.
- **Gap from the original**, if there is one. For example, segmentation edges in the browser are softer than Meta's native ones.

Check whether the effect is a **preset of an existing component** before calling it a new one. The kit's existing components are face material (liquidChrome, veneno, mirrorMelt, wetGlaze), mirror ripple (a water mirror at the fingertip), liquid smear (a blue liquid echo plus melting), skin texture (posterised chrome hands plus a ring) and artwork alive. Group effects that share building blocks.

Keep a **running tally** across messages: number, name, verdict and add-on.

## 4. When the set is complete

Propose the component list. Reuse existing components as presets where possible, and say which effects share building blocks. Suggest a build order: native effects first, then add-on effects. Build only after the user agrees, following the `new-ar-effect` skill.

## Tone

Talk about what it looks like on a phone, not file paths. Be honest about limits. Don't promise Instagram-native quality where the browser can't match it.

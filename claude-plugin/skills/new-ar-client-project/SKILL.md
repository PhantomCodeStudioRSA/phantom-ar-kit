---
name: new-ar-client-project
description: >
  This skill should be used when the user asks to "start a client AR project", "make an AR filter
  for <brand>", "set up a WebAR campaign", "new AR experience for a client", "brand this effect",
  or wants a deployable WebAR experience built from Phantom AR Kit components with a client's
  branding, image target, 3D model and analytics.
metadata:
  version: "0.1.0"
---

# New client AR project

Load the `phantom-ar-kit` skill first.

## 1. Gather the brief

Skip anything the user has already said. Ask only for what's missing, in one round:

- The client name, the project slug (kebab-case) and the effect (an existing component or preset). If the effect is new, use `analyze-ar-reference`, then `new-ar-effect` first.
- Brand colours (primary, accent, and a four-colour palette for effects), logo URL, watermark text and scan hint.
- For an image target: the print artwork file. For 3D: the .glb model.
- Where analytics should go (a GA4 tag on the page and/or an endpoint). It's optional.
- Where it will be hosted (GitHub Pages, Netlify, Vercel, Cloudflare Pages or the client's server).

## 2. Scaffold

```bash
npm run new-project -- <slug> --effect <effect> --brand "<Client>" --primary "#hex" --accent "#hex" --watermark "<text>"
```

Then edit `projects/<slug>/main.js`:

- Add `palette`, `logoUrl` and `scanHint` to `brand`.
- Set effect options and presets, using values the user tuned with `?debug` if they have them.
- Add the analytics `endpoint` if one was given.

## 3. Assets

- **Image target**: run `npm run make-target -- <artwork> <slug>`, then switch the `import target` line to `public/image-targets/<slug>.json`. Advise on trackability if the art has large flat areas or repeating patterns.
- **Model**: run `npm run optimize -- <model.glb>`, put the `.opt.glb` in `public/models/`, and point `model` at it. Report the file size, which should be under 5 MB.
- **Masks and textures**: face masks follow 8th Wall's face template (white = effect). Put them in `public/`.
- Keep the whole page under about 10 to 15 MB.

## 4. Check and preview

1. Run `npm run check -- <slug>` and look at the screenshot.
2. Explain how to test on a phone: run `npm run dev`, open an HTTPS tunnel (`npx cloudflared tunnel --url http://localhost:5173`), then open `/projects/<slug>/` on the phone.

## 5. Deploy

- Run `npm run build`. The page is at `dist/projects/<slug>/index.html`.
- For GitHub Pages, the included workflow deploys on push to `main` (Settings > Pages > Source: GitHub Actions; private repos need a paid plan). Otherwise, deploy `dist/` to the host the user chose.
- Give the user the final URL to share, and suggest making a QR code for print placements.

## 6. Hand over

Summarise what the client gets: the experience, the link, what is tracked in analytics, and anything left to supply (the final model or artwork). If the effect uses `mode: 'world'`, remind the user that the SLAM engine binary has its own licence and attribution rules.

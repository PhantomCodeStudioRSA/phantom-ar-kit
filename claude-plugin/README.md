# phantom-ar

A Claude plugin for building WebAR effects with Phantom Code's AR Kit, which combines the open-source 8th Wall engine with MediaPipe and three.js. Code: https://github.com/PhantomCodeStudioRSA/phantom-ar-kit

## Skills

| Skill | Use it when |
|---|---|
| **phantom-ar-kit** | You're working on anything in the kit. It covers the architecture, conventions, the full API, 8th Wall facts and limits, and shader recipes. |
| **analyze-ar-reference** | You share a video or screenshot of an AR effect and ask "can we build this?". It gives a frame-by-frame breakdown and an 8th Wall verdict, and keeps a running tally. |
| **new-ar-effect** | You want a new component or preset added to the kit. It builds the component, a demo with tuning sliders and a scaffolder template, then checks the result in the simulator. |
| **new-ar-client-project** | You want a branded client experience. It scaffolds the project and handles the image target, model optimisation, analytics and deployment. |

## Requirements

- The phantom-ar-kit repo, attached to the session or cloned locally, with Node 20+.
- `ffmpeg` for analysing reference videos.
- Optionally, Playwright plus Chrome for `npm run check`.

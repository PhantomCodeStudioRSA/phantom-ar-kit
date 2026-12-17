// Face material presets, each tuned against a reference effect:
//   liquidChrome - the whole face becomes copper liquid chrome of itself, with an iridescent rim
//   veneno       - copper chrome face with lavender mirror patches on eyes, nose and lips
//   mirrorMelt   - a liquid-mirror hole over the eyes and nose, reflecting sky and warped features
//   rain         - rain on the face: drops run down like rainfall, each a little lens that
//                  refracts the camera feed, over a wet sheen (alias: wetGlaze)
//
// All presets reflect the live camera feed when `fx` is passed to createFaceMaterial (camEnv);
// without it they fall back to the `env` map.
// Every value can be overridden: createFaceMaterial({preset: 'veneno', colorB: '#b8ffe0'})

export const PRESETS = {
  liquidChrome: {
    env: 'studio',
    color: '#ffffff',
    metalness: 1,
    roughness: 0.12,
    iridescence: 0,
    opacity: 1,
    warp: 0.06,             // vertex displacement, as a fraction of face width
    warpScale: 4,           // noise frequency across the face
    warpSpeed: 0.5,
    normalWobble: 1.1,      // liquid ripples in the reflection
    wobbleScale: 2.2,
    camReflect: 0,          // 0..1, how much of the live camera makes up the chrome (needs fx)
    camWarp: 0.09,          // how strongly the surface bends it (keep small: stays on the face)
    camFringe: 0.12,        // RGB split in the bent reflection
    camBlur: 0.03,          // smooths skin detail into molten metal
    definition: 0.2,        // crispness: brings back edges and sharp highlights
    bands: 0.05,            // liquid-metal contour bands
    camTint: '#ffffff',
    camRamp: ['#7a2030', '#f49478', '#fff4ec'],  // gradient map: dark / mid / light
    camRampMix: 0.95,       // 0 = real colours, 1 = pure copper ramp
    camGamma: 0.6,          // lifts darker skin so the copper stays bright
    camSaturation: 1.3,
    camContrast: 1.1,
    camGain: 1.0,
    specBoost: 1.2,         // highlights from bright parts of the camera feed
    camEnv: 1,              // reflections come from the camera feed
    camEnvOuter: 1,         // reflect the surroundings, never the face itself
    camEnvGain: 1.6,
    envLift: 0.25,          // brighter metal: mostly peach, red only in the deep folds
    camEnvSpread: 1,
    rimIridescence: 1.0,    // rainbow film towards the edges
    edgeFade: 0.35,          // soft fade at the face outline, eyes and mouth (0 = hard)
    layers: 3,              // face meshes stacked behind each other (1 = off)
    layerDelay: 0.09,       // smoothing time constant per layer: 2nd eases over 0.09 s, 3rd over 0.18 s
    layerDepth: 0.04,       // how far back each layer sits, as a fraction of face width
    layerScale: 0.015,      // how much larger each layer is, so its rim shows
    autoExposure: 0.8,      // 0..1 centre the metal on the skin around it (same depth on any skin or light)
    // The three meshes in y.mp4: the chrome face, a red chrome layer just behind it, and a
    // big clear glass shell behind that. Each chases the head with exponential smoothing
    // (delay = time constant in seconds), so the further back, the more it lags.
    layerLooks: [
      {delay: 0.1, scale: 1.06, depth: 0.03,
        camRamp: ['#4a0614', '#e2263e', '#ff8a95'], camRampMix: 1, rimIridescence: 0.8},
      {delay: 0.24, scale: 1.13, depth: 0.08, opacity: 0.4, metalness: 0, roughness: 0.03, iridescence: 1, camReflect: 1,
        camRampMix: 0, camWarp: 0.25, camBlur: 0.01, definition: 0, bands: 0, autoExposure: 0,
        camSaturation: 0.2, camContrast: 0.9, camGamma: 0.8, camGain: 1.7, rimIridescence: 1.6, specBoost: 1.5},
    ],
  },
  veneno: {
    env: ['#221d48', '#8f87da', '#ffffff', '#f4f2ff'],   // lavender studio with dark contrast
    envIntensity: 1.7,
    color: '#ffffff',
    metalness: 1,
    roughness: 0.1,
    opacity: 1,
    warp: 0.004,
    warpScale: 4,
    warpSpeed: 0.3,
    normalWobble: 0.35,
    wobbleScale: 4,
    camReflect: 1,          // the copper part is the face's own image as chrome
    camWarp: 0.05,
    camBlur: 0.014,
    definition: 0.3,
    bands: 0.05,
    camTint: '#ffffff',
    camRamp: ['#3a1204', '#e07128', '#ffd0a0'],  // copper
    camRampMix: 1,
    camGamma: 0.55,
    camSaturation: 1,
    camContrast: 1.4,
    camGain: 1.0,
    specBoost: 0.4,
    camEnv: 1,              // lavender patches mirror the camera feed
    camEnvSpread: 0.9,
    camEnvGain: 2.4,
    camEnvSaturation: 0.1,  // inside the patches: the feed's light and dark, in lavender
    mask: 'patches',        // eye band, nose bridge, lips; or a URL painted on the face template
    maskMode: 'twoTone',    // inside the mask: a second chrome
    maskSeed: 7,
    maskEdge: 0.025,
    maskNoise: 0.03,
    colorB: '#cdc4ff',      // lavender mirror chrome
    roughnessB: 0.03,
    camReflectB: 0.08,      // patches reflect the environment, not the face
    rimIridescence: 0,
    edgeFade: 0.6,
  },
  mirrorMelt: {
    env: 'sky',
    envIntensity: 1.7,
    color: '#eef6ff',
    metalness: 1,
    roughness: 0.02,
    opacity: 1,
    warp: 0.01,
    warpScale: 5,
    warpSpeed: 0.9,
    normalWobble: 0.55,
    wobbleScale: 3,
    camReflect: 0.6,        // warped bits of the face show through the mirror
    camWarp: 0.45,
    camFringe: 0.05,        // rainbow edges on the warped streaks
    definition: 0.8,
    camSaturation: 1.0,
    camContrast: 1.3,
    camTint: '#eef4ff',
    camGain: 1.15,
    camGamma: 0.85,
    specBoost: 0.8,
    camEnv: 0.3,            // mostly a bright sky mirror, with a hint of your surroundings
    camEnvSpread: 1,
    camEnvOuter: 1,         // the mirror reflects your surroundings (sky, room), not your face
    camEnvGain: 1.5,
    mask: 'melt',
    maskMode: 'cutout',
    maskSeed: 3,
    maskEdge: 0.015,        // crisp, irregular edge
    maskNoise: 0.08,
    rimIridescence: 0,
    edgeFade: 0.25,
  },
  rain: {
    // Simulated rain (rain-sim.js): drops fall from above the head, the face is an invisible
    // occluder, drops that land stay as beads or run down leaving wet trails, and drip off.
    rainSim: true,
    env: 'studio',
    color: '#ffffff',
    metalness: 0,
    roughness: 0.05,
    opacity: 1,
    rainRate: 60,           // raindrops per second around the head
    rainDropSize: 0.012,    // falling drop size, as a fraction of face width
    rainFallSpeed: 7,       // face widths per second
    beadSize: 0.009,        // beads on the skin, in face-template units (like the reference)
    startBeads: 220,        // beads already on the face when it is found
    maxBeads: 400,
    runChance: 0.45,        // share of landing drops that run down instead of sticking
    runSpeed: 0.12,         // how fast runners slide (template units per second)
    maxRunners: 30,
    dry: 0.15,              // how fast trails dry
    dropRefract: 0.03,      // lens strength of the water
    gloss: 1,               // highlights on the water
  },
}

// Older names kept so existing projects keep working.
PRESETS.chromePatches = PRESETS.veneno
PRESETS.wetGlaze = PRESETS.rain

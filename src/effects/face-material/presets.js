// Presets for the face material component. Each maps to the reference effects:
//   liquidChrome  - whole face turns to warping iridescent chrome (example 3)
//   chromePatches - chrome only in masked shapes, skin shows through (VENENO, example 8)
//   mirrorMelt    - a chrome hole that melts across part of the face (example 7)
//   wetGlaze      - glossy honey glaze with drips and glitter (example 6)
//
// Every value can be overridden: createFaceMaterial({preset: 'liquidChrome', warp: 0.01})

export const PRESETS = {
  liquidChrome: {
    env: 'brand',
    color: '#ffffff',
    metalness: 1,
    roughness: 0.04,
    iridescence: 1,
    iridescenceIOR: 1.6,
    iridescenceThickness: [120, 900],
    opacity: 1,
    warp: 0.02,           // vertex displacement, as a fraction of face width
    warpScale: 6,        // noise frequency across the face
    warpSpeed: 0.6,
    normalWobble: 0.55,   // fake liquid ripples in the reflection
    mask: null,           // null = whole face
    camReflect: 0.75,     // 0..1, how much the live camera shows in the chrome (needs fx)
    camWarp: 0.12,        // how strongly the surface bends that reflection
    drips: false,
    glitter: 0,
  },
  chromePatches: {
    env: 'brand',
    color: '#d9d4ff',
    metalness: 1,
    roughness: 0.06,
    iridescence: 0.6,
    iridescenceIOR: 1.5,
    iridescenceThickness: [200, 700],
    opacity: 1,
    warp: 0.006,
    warpScale: 4,
    warpSpeed: 0.3,
    normalWobble: 0.25,
    mask: 'patches',      // procedural blobs; or a URL to a painted mask (white = chrome)
    maskSeed: 7,
    camReflect: 0.25,
    camWarp: 0.08,
    drips: false,
    glitter: 0,
  },
  mirrorMelt: {
    env: 'studio',
    color: '#ffffff',
    metalness: 1,
    roughness: 0.02,
    iridescence: 0.3,
    iridescenceIOR: 1.4,
    iridescenceThickness: [100, 500],
    opacity: 1,
    warp: 0.012,
    warpScale: 8,
    warpSpeed: 0.9,
    normalWobble: 0.8,
    mask: 'melt',
    maskSeed: 3,
    camReflect: 0.85,
    camWarp: 0.2,
    drips: false,
    glitter: 0,
  },
  wetGlaze: {
    env: 'studio',
    color: '#ffb35c',
    metalness: 0,
    roughness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    iridescence: 0,
    opacity: 0.38,
    warp: 0.002,
    warpScale: 10,
    warpSpeed: 0.4,
    normalWobble: 0.15,
    mask: null,
    camReflect: 0,
    drips: true,          // animated drip streaks
    dripSpeed: 0.035,
    glitter: 1.2,         // sparkle strength
  },
}

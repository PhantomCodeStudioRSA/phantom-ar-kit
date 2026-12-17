// Face material presets, each tuned against a reference effect:
//   liquidChrome - the whole face becomes copper liquid chrome of itself, with an iridescent rim
//   veneno       - copper chrome face with lavender mirror patches on eyes, nose and lips
//   mirrorMelt   - a liquid-mirror hole over the eyes and nose, reflecting sky and warped features
//   wetGlaze     - clear wet coat: glossy highlights, water beads and thin drips
//
// Camera-chrome presets (liquidChrome, veneno, mirrorMelt) need `fx` passed to createFaceMaterial.
// Every value can be overridden: createFaceMaterial({preset: 'veneno', colorB: '#b8ffe0'})

export const PRESETS = {
  liquidChrome: {
    env: 'studio',
    color: '#ffffff',
    metalness: 1,
    roughness: 0.12,
    iridescence: 0,
    opacity: 1,
    warp: 0.03,             // vertex displacement, as a fraction of face width
    warpScale: 4,           // noise frequency across the face
    warpSpeed: 0.5,
    normalWobble: 1.1,      // liquid ripples in the reflection
    wobbleScale: 3.5,
    camReflect: 1,          // 0..1, how much of the live camera makes up the chrome (needs fx)
    camWarp: 0.045,         // how strongly the surface bends it (keep small: stays on the face)
    camFringe: 0.12,        // RGB split in the bent reflection
    camBlur: 0.006,         // smooths skin detail into molten metal
    camTint: '#ffffff',
    camRamp: ['#7a2030', '#f49478', '#fff4ec'],  // gradient map: dark / mid / light
    camRampMix: 0.85,       // 0 = real colours, 1 = pure copper ramp
    camSaturation: 1.3,
    camContrast: 1.5,
    camGain: 1.0,
    specBoost: 0.8,         // studio highlights on top
    rimIridescence: 0.7,    // rainbow film towards the edges
    edgeFade: 0.7,          // soft fade at the face outline, eyes and mouth (0 = hard)
  },
  veneno: {
    env: ['#3c3678', '#a49ee6', '#ffffff', '#ffffff'],   // bright lavender studio
    envIntensity: 1.3,
    color: '#ffffff',
    metalness: 1,
    roughness: 0.1,
    opacity: 1,
    warp: 0.004,
    warpScale: 4,
    warpSpeed: 0.3,
    normalWobble: 0.15,
    wobbleScale: 4,
    camReflect: 1,          // the copper part is the face's own image as chrome
    camWarp: 0.05,
    camBlur: 0.008,
    camTint: '#ffffff',
    camRamp: ['#3a1204', '#e07128', '#ffd0a0'],  // copper
    camRampMix: 1,
    camSaturation: 1,
    camContrast: 1.4,
    camGain: 1.0,
    specBoost: 0.5,
    mask: 'patches',        // eye band, nose bridge, lips; or a URL painted on the face template
    maskMode: 'twoTone',    // inside the mask: a second chrome
    maskSeed: 7,
    maskEdge: 0.03,
    maskNoise: 0.03,
    colorB: '#e6e2ff',      // lavender mirror chrome
    roughnessB: 0.03,
    camReflectB: 0.08,      // patches reflect the environment, not the face
    rimIridescence: 0,
    edgeFade: 0.6,
  },
  mirrorMelt: {
    env: 'sky',
    envIntensity: 1.3,
    color: '#eef6ff',
    metalness: 1,
    roughness: 0.02,
    opacity: 1,
    warp: 0.01,
    warpScale: 5,
    warpSpeed: 0.9,
    normalWobble: 0.55,
    wobbleScale: 3,
    camReflect: 0.75,       // strongly refracted camera: sky and warped features
    camWarp: 0.32,
    camFringe: 0.08,        // rainbow edges on the warped streaks
    camSaturation: 1.0,
    camContrast: 1.3,
    camTint: '#ffffff',
    specBoost: 0.4,
    mask: 'melt',
    maskMode: 'cutout',
    maskSeed: 3,
    maskEdge: 0.015,        // crisp, irregular edge
    maskNoise: 0.08,
    rimIridescence: 0.06,
    edgeFade: 0.25,
  },
  wetGlaze: {
    env: 'studio',
    envIntensity: 1.5,
    blend: 'additive',      // adds only highlights: the skin underneath is untouched
    ior: 1.7,               // stronger wet reflections
    color: '#000000',
    metalness: 0,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    opacity: 1,
    warp: 0.002,
    warpScale: 10,
    warpSpeed: 0.4,
    normalWobble: 0.3,
    wobbleScale: 10,
    camReflect: 0,
    droplets: 0.85,         // 0..1 bead density
    dropletSize: 0.3,
    drips: true,
    dripSpeed: 0.02,
    edgeFade: 0.7,
  },
}

// Older name kept so existing projects keep working.
PRESETS.chromePatches = PRESETS.veneno

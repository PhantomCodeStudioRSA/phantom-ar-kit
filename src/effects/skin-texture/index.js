// Skin Texture component (reference: the painted chrome hands over the face).
// Re-skins hands and arms (optionally the face). Default style 'chrome' turns the hand's own
// shading into posterised liquid metal (dark / grey / white bands) with holographic patches,
// so fingers keep their shape. A white ring floats between the hands.
//
// 8th Wall camera pipeline + MediaPipe multiclass segmentation (skin classes).
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({segmentation: 'multiclass', hands: true})
//   const skin = createSkinTexture({fx, mp})

import * as THREE from 'three'
import {NOISE, PALETTE} from '../../shaders/common.js'
import {getBrand, hexToRgb, rawColor} from '../../core/brand.js'
import {HAND} from '../../mediapipe/bridge.js'

const FRAGMENT = /* glsl */`
uniform sampler2D tMask;
uniform sampler2D tPattern;
uniform float uHasPattern;
uniform float uIncludeFace;
uniform float uScale;
uniform float uFlowSpeed;
uniform float uShade;
uniform float uIridescence;
uniform vec3 uGlow;
uniform float uGlowAmount;
uniform vec4 uRing;        // x, y (screen uv), radius, visible
uniform vec3 uRingColor;
uniform vec2 uMaskTexel;
uniform float uStyle;        // 0 = chrome bands, 1 = marble
uniform float uLumMid;
uniform float uLumContrast;
uniform float uBandEdge;
uniform float uSeams;
uniform float uHolo;
uniform float uRingWidth;
${NOISE}
${PALETTE}

float skin(vec2 v) {
  vec4 m = texture2D(tMask, v);
  return max(m.g, m.b * uIncludeFace);
}

// Posterised liquid chrome from the hand's own brightness: smooth-edged bands of the
// palette (dark -> light), bent by slow noise so the bands flow like liquid metal.
vec3 chromeBands(vec2 uv, vec2 p) {
  float t = uTime * uFlowSpeed;
  vec2 w = vec2(snoise(vec3(p * 0.6, t)), snoise(vec3(p * 0.6 + 4.0, t))) * 0.012;
  vec3 c = vec3(0.0);
  vec2 bl = 1.5 / uResolution;
  for (int k = 0; k < 4; k++) {
    vec2 o = bl * vec2(k == 0 ? 1.0 : k == 1 ? -1.0 : 0.0, k == 2 ? 1.0 : k == 3 ? -1.0 : 0.0);
    c += sampleCamera(uv + w + o).rgb * 0.25;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  l = clamp((l - uLumMid) * uLumContrast + 0.5 + snoise(vec3(p * 0.8, t * 0.7)) * 0.08, 0.0, 1.0);
  float e = uBandEdge;
  float b1 = smoothstep(0.3 - e, 0.3 + e, l);
  float b2 = smoothstep(0.55 - e, 0.55 + e, l);
  float b3 = smoothstep(0.78 - e, 0.78 + e, l);
  vec3 col = mix(uPalette[0], uPalette[1], b1);
  col = mix(col, uPalette[2], b2);
  col = mix(col, uPalette[3], b3);
  // Dark seams where bands meet, like the outlines in the reference.
  float seam = (b1 * (1.0 - b1) + b2 * (1.0 - b2) + b3 * (1.0 - b3)) * 4.0;
  col *= 1.0 - seam * uSeams;
  // Holographic film in drifting patches.
  float hp = smoothstep(0.35, 0.75, snoise(vec3(p * 0.35, t * 0.5)) * 0.5 + 0.5);
  vec3 holo = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + l * 2.5 + p.x * 0.4));
  return mix(col, holo * (0.6 + l * 0.6), hp * uHolo);
}

// Liquid marble: domain-warped noise mapped through the palette with chrome bands.
vec3 marble(vec2 p) {
  float t = uTime * uFlowSpeed;
  vec2 q = vec2(snoise(vec3(p, t)), snoise(vec3(p + 5.2, t)));
  vec2 r = vec2(snoise(vec3(p + 2.0 * q + 1.7, t)), snoise(vec3(p + 2.0 * q + 9.2, t)));
  float n = snoise(vec3(p + 2.5 * r, t));
  float bands = abs(sin(n * 6.0 + length(r) * 4.0));
  vec3 base = paletteAt(0.5 + 0.5 * n);
  vec3 chrome = vec3(pow(bands, 6.0));
  vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + n * 1.5 + t));
  return mix(base, base * 0.3 + chrome, 0.55) + irid * uIridescence * pow(bands, 3.0);
}

void main() {
  vec3 cam = sampleCamera(vUv).rgb;
  vec2 v = screenToVideo(vUv);

  // Soft 5-tap mask to hide the 256px segmentation edges.
  float m = skin(v) * 0.4;
  m += skin(v + vec2(uMaskTexel.x, 0.0)) * 0.15;
  m += skin(v - vec2(uMaskTexel.x, 0.0)) * 0.15;
  m += skin(v + vec2(0.0, uMaskTexel.y)) * 0.15;
  m += skin(v - vec2(0.0, uMaskTexel.y)) * 0.15;
  float a = smoothstep(0.35, 0.65, m);

  float aspect = uResolution.x / uResolution.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y) * uScale;
  float lum = dot(cam, vec3(0.299, 0.587, 0.114));
  vec3 skinned;
  if (uHasPattern > 0.5) {
    skinned = texture2D(tPattern, p * 0.25).rgb * mix(1.0, 0.35 + lum * 1.6, uShade);
  } else if (uStyle < 0.5) {
    skinned = chromeBands(vUv, p);
  } else {
    // Keep the real lighting: modulate the texture by the camera's brightness.
    skinned = marble(p) * mix(1.0, 0.35 + lum * 1.6, uShade);
  }

  vec3 col = mix(cam, skinned, a);

  // Glow along the silhouette.
  float rim = a * (1.0 - a) * 4.0;
  col += uGlow * rim * uGlowAmount;

  // Optional ring floating between the hands: a slightly wobbly painted stroke.
  if (uRing.w > 0.01) {
    vec2 d = vec2((vUv.x - uRing.x) * aspect, vUv.y - uRing.y);
    float ang = atan(d.y, d.x);
    float r = uRing.z * (1.0 + 0.03 * snoise(vec2(ang * 1.5, uTime * 0.5)));
    float w = uRingWidth * (0.8 + 0.4 * (0.5 + 0.5 * snoise(vec2(ang * 3.0, 1.7))));
    float ring = smoothstep(w, w * 0.6, abs(length(d) - r));
    col = mix(col, uRingColor, ring * uRing.w);
  }

  gl_FragColor = vec4(col, 1.0);
}
`

export const createSkinTexture = ({
  fx,
  mp,                    // MediaPipe bridge with segmentation: 'multiclass' (required)
  includeFace = false,   // also texture the face skin
  style = 'chrome',      // 'chrome' (posterised liquid metal, like the reference) | 'marble'
  pattern = null,        // URL of a tileable texture to use instead
  scale = 3,
  flowSpeed = 0.12,
  contrast = 2.2,        // chrome: how hard the hand's shading is pushed into bands
  midpoint = 0.4,        // chrome: brightness that sits between dark and light bands
  bandEdge = 0.025,      // chrome: softness of band edges
  seams = 0.35,          // chrome: dark lines where bands meet
  holo = 0.55,           // chrome: holographic film patches
  shade = 0.8,           // marble/pattern: 0 = flat texture, 1 = follows the real lighting
  iridescence = 0.35,    // marble only
  glow = null,           // hex edge glow; defaults to brand accent
  glowAmount = 0,
  ring = false,          // true or {radius, color, width}: a ring between the hands (needs hands: true)
  palette = ['#1c1626', '#4a4256', '#a19fad', '#f0eef4'],   // dark -> light chrome
} = {}) => {
  if (!mp) throw new Error('createSkinTexture needs a MediaPipe bridge with segmentation: "multiclass"')

  const ringOpts = ring === true ? {} : ring
  const uniforms = {
    tMask: {value: null},
    tPattern: {value: null},
    uHasPattern: {value: 0},
    uIncludeFace: {value: includeFace ? 1 : 0},
    uScale: {value: scale},
    uFlowSpeed: {value: flowSpeed},
    uShade: {value: shade},
    uIridescence: {value: iridescence},
    uGlow: {value: hexToRgb(glow || getBrand().colors.accent)},
    uGlowAmount: {value: glowAmount},
    uRing: {value: new THREE.Vector4(0, 0, 0, 0)},
    uRingColor: {value: hexToRgb((ringOpts && ringOpts.color) || '#ffffff')},
    uMaskTexel: {value: new THREE.Vector2(1 / 256, 1 / 256)},
    uPalette: {value: (palette || getBrand().palette).map(rawColor)},
    uStyle: {value: style === 'marble' ? 1 : 0},
    uLumMid: {value: midpoint},
    uLumContrast: {value: contrast},
    uBandEdge: {value: bandEdge},
    uSeams: {value: seams},
    uHolo: {value: holo},
    uRingWidth: {value: (ringOpts && ringOpts.width) || 0.008},
  }

  if (pattern) {
    new THREE.TextureLoader().loadAsync(pattern).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      uniforms.tPattern.value = t
      uniforms.uHasPattern.value = 1
    })
  }

  const material = fx.material({fragmentShader: FRAGMENT, uniforms})

  // Ring: centred between the two palms (or on one palm), sized from the hands, eased so it
  // floats rather than jitters, and fading in/out with the hands.
  const ringState = {x: 0.5, y: 0.5, r: 0.1, a: 0}
  const updateRing = () => {
    const target = {a: 0}
    if (ringOpts && mp.hands.length) {
      const aspect = fx.size.canvasWidth / fx.size.canvasHeight
      const palm = h => fx.videoToScreen(h.landmarks[9])
      const handSize = (h) => {
        const c = palm(h)
        const w = fx.videoToScreen(h.landmarks[HAND.WRIST])
        return Math.hypot((c.x - w.x) * aspect, c.y - w.y)
      }
      if (mp.hands.length > 1) {
        const a = palm(mp.hands[0])
        const b = palm(mp.hands[1])
        const gap = Math.hypot((a.x - b.x) * aspect, a.y - b.y)
        Object.assign(target, {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: gap * 0.32 * (ringOpts.radius || 1), a: 1})
      } else {
        const c = palm(mp.hands[0])
        Object.assign(target, {x: c.x, y: c.y, r: handSize(mp.hands[0]) * 0.6 * (ringOpts.radius || 1), a: 1})
      }
    }
    const k = 0.25
    if (target.a) {
      ringState.x += (target.x - ringState.x) * k
      ringState.y += (target.y - ringState.y) * k
      ringState.r += (target.r - ringState.r) * k
    }
    ringState.a += (target.a - ringState.a) * 0.15
    uniforms.uRing.value.set(ringState.x, ringState.y, ringState.r, ringState.a)
  }

  const pipelineModule = () => ({
    name: 'pak-skin-texture',
    onStart: () => fx.setOutput(material),
    onUpdate: () => {
      const mask = mp.maskTexture
      uniforms.tMask.value = mask
      uniforms.uMaskTexel.value.set(1 / mask.image.width, 1 / mask.image.height)
      updateRing()
    },
  })

  return {
    pipelineModule,
    set: (changes) => {
      const map = {scale: 'uScale', flowSpeed: 'uFlowSpeed', shade: 'uShade', iridescence: 'uIridescence',
        glowAmount: 'uGlowAmount', contrast: 'uLumContrast', midpoint: 'uLumMid', bandEdge: 'uBandEdge',
        seams: 'uSeams', holo: 'uHolo'}
      Object.entries(changes).forEach(([k, v]) => {
        if (map[k]) uniforms[map[k]].value = v
        if (k === 'includeFace') uniforms.uIncludeFace.value = v ? 1 : 0
        if (k === 'glow') uniforms.uGlow.value = hexToRgb(v)
        if (k === 'style') uniforms.uStyle.value = v === 'marble' ? 1 : 0
        if (k === 'palette') uniforms.uPalette.value = v.map(rawColor)
      })
    },
  }
}

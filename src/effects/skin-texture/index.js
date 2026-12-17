// Skin Texture component (reference: the painted chrome hands over the face).
// Re-skins hands and arms (optionally the face) with a liquid marble/chrome texture,
// keeping the real shading so fingers still read as fingers.
//
// 8th Wall camera pipeline + MediaPipe multiclass segmentation (skin classes).
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({segmentation: 'multiclass', hands: true})
//   const skin = createSkinTexture({fx, mp})

import * as THREE from 'three'
import {NOISE, PALETTE} from '../../shaders/common.js'
import {getBrand, hexToRgb} from '../../core/brand.js'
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
${NOISE}
${PALETTE}

float skin(vec2 v) {
  vec4 m = texture2D(tMask, v);
  return max(m.g, m.b * uIncludeFace);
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
  vec3 tex = uHasPattern > 0.5 ? texture2D(tPattern, p * 0.25).rgb : marble(p);

  // Keep the real lighting: modulate the texture by the camera's brightness.
  float lum = dot(cam, vec3(0.299, 0.587, 0.114));
  vec3 skinned = tex * mix(1.0, 0.35 + lum * 1.6, uShade);

  vec3 col = mix(cam, skinned, a);

  // Glow along the silhouette.
  float rim = a * (1.0 - a) * 4.0;
  col += uGlow * rim * uGlowAmount;

  // Optional glowing ring held in the palm.
  if (uRing.w > 0.5) {
    vec2 d = vec2((vUv.x - uRing.x) * aspect, vUv.y - uRing.y);
    float ring = exp(-pow((length(d) - uRing.z) * 90.0, 2.0));
    col += uRingColor * ring * 1.5;
  }

  gl_FragColor = vec4(col, 1.0);
}
`

export const createSkinTexture = ({
  fx,
  mp,                    // MediaPipe bridge with segmentation: 'multiclass' (required)
  includeFace = false,   // also texture the face skin
  pattern = null,        // URL of a tileable texture to use instead of the liquid marble
  scale = 3,
  flowSpeed = 0.12,
  shade = 0.8,           // 0 = flat texture, 1 = fully follows the real lighting
  iridescence = 0.35,
  glow = null,           // hex; defaults to brand accent
  glowAmount = 0.8,
  ring = false,          // true or {radius, color}: a light ring in the palm (needs hands: true)
  palette = null,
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
    uPalette: {value: (palette || getBrand().palette).map(c => new THREE.Color(c))},
  }

  if (pattern) {
    new THREE.TextureLoader().loadAsync(pattern).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      uniforms.tPattern.value = t
      uniforms.uHasPattern.value = 1
    })
  }

  const material = fx.material({fragmentShader: FRAGMENT, uniforms})

  const updateRing = () => {
    if (!ringOpts || !mp.hands.length) {
      uniforms.uRing.value.w = 0
      return
    }
    // Palm centre = middle finger base (9); size from wrist (0) to that point.
    const lm = mp.hands[0].landmarks
    const c = fx.videoToScreen(lm[9])
    const w = fx.videoToScreen(lm[HAND.WRIST])
    const aspect = fx.size.canvasWidth / fx.size.canvasHeight
    const span = Math.hypot((c.x - w.x) * aspect, c.y - w.y)
    uniforms.uRing.value.set(c.x, c.y, (ringOpts.radius || 0.6) * span, 1)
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
      const map = {scale: 'uScale', flowSpeed: 'uFlowSpeed', shade: 'uShade', iridescence: 'uIridescence', glowAmount: 'uGlowAmount'}
      Object.entries(changes).forEach(([k, v]) => {
        if (map[k]) uniforms[map[k]].value = v
        if (k === 'includeFace') uniforms.uIncludeFace.value = v ? 1 : 0
        if (k === 'glow') uniforms.uGlow.value = hexToRgb(v)
      })
    },
  }
}

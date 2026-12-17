// Mirror Ripple component (reference: "Have you touched virtuality yet").
// Half the screen becomes a live mirror of the other half. When a fingertip touches the
// mirror line, liquid rings spread from that point and warp the reflection.
//
// 8th Wall camera pipeline + MediaPipe hand tracking (8th Wall has no hand tracking).
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({hands: true})
//   const ripple = createMirrorRipple({fx, mp})
//   startExperience({mode: 'camera', modules: [fx.pipelineModule(), mp.pipelineModule(), ripple.pipelineModule()]})

import * as THREE from 'three'
import {HAND} from '../../mediapipe/bridge.js'
import {hexToRgb, getBrand} from '../../core/brand.js'
import {track} from '../../core/analytics.js'

const MAX_RIPPLES = 12

const FRAGMENT = /* glsl */`
uniform float uAxis;           // mirror line position, 0..1 across the screen
uniform float uReflectLeft;    // 1.0 = left side shows the reflection
uniform float uVertical;       // 1.0 = vertical mirror line (left/right split)
uniform vec4 uRipples[${MAX_RIPPLES}]; // x, y (screen uv), start time, strength
uniform float uFreq;
uniform float uSpeed;
uniform float uDecay;
uniform float uAmount;
uniform vec3 uTint;
uniform float uTintAmount;
uniform float uSoftEdge;

// Height of the water surface at p (aspect-corrected screen space).
float waves(vec2 p, float aspect) {
  float h = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    if (r.w <= 0.0) continue;
    float age = uTime - r.z;
    if (age < 0.0 || age > 6.0) continue;
    float d = distance(p, vec2(r.x * aspect, r.y));
    float front = age * uSpeed;
    // Rings only exist inside the expanding front, and fade with age and distance.
    float inside = smoothstep(front + 0.02, front - 0.05, d);
    float fade = exp(-age * uDecay) * exp(-d * 4.0);
    h += sin((d - front) * uFreq) * inside * fade * r.w;
  }
  return h;
}

void main() {
  float aspect = uResolution.x / uResolution.y;
  vec2 uv = vUv;

  // Which side is the reflection, and the mirrored coordinate for it.
  float coord = mix(uv.y, uv.x, uVertical);
  float onMirror = mix(step(coord, uAxis), step(uAxis, coord), 1.0 - uReflectLeft);
  float mirrored = 2.0 * uAxis - coord;
  vec2 src = uv;
  if (onMirror > 0.5) {
    if (uVertical > 0.5) src.x = mirrored; else src.y = mirrored;
  }

  // Surface normal from the wave height field -> refraction offset and highlights.
  vec2 p = vec2(uv.x * aspect, uv.y);
  float e = 1.5 / uResolution.y;
  float h = waves(p, aspect);
  float hx = waves(p + vec2(e, 0.0), aspect) - h;
  float hy = waves(p + vec2(0.0, e), aspect) - h;
  vec2 grad = vec2(hx, hy) / e;
  vec2 offset = grad * uAmount;

  // The real side ripples a little too, so the touch feels physical.
  float strength = mix(0.25, 1.0, onMirror);
  vec3 col = sampleCamera(src + offset * strength).rgb;

  // Caustic-style highlight on wave crests and a brand tint inside the rings.
  float crest = clamp(length(grad) * 0.06, 0.0, 1.0);
  col += crest * 0.35 * strength;
  col = mix(col, col * uTint * 1.6, clamp(abs(h) * uTintAmount, 0.0, 0.6) * strength);

  // A faint seam so the mirror line reads as a surface.
  float seam = exp(-abs(coord - uAxis) * uResolution.x * uSoftEdge);
  col += seam * 0.04;

  gl_FragColor = vec4(col, 1.0);
}
`

// A short synthesised "bloop" so the touch has sound without shipping an audio file.
const playBloop = (() => {
  let ctx = null
  return (pitch = 1) => {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)()
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      const t = ctx.currentTime
      o.type = 'sine'
      o.frequency.setValueAtTime(420 * pitch, t)
      o.frequency.exponentialRampToValueAtTime(160 * pitch, t + 0.25)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + 0.4)
    } catch (e) { /* audio is optional */ }
  }
})()

export const createMirrorRipple = ({
  fx,
  mp = null,               // MediaPipe bridge with hands enabled; null = tap-only
  axis = 0.5,
  reflectSide = 'left',    // 'left' | 'right' | 'top' | 'bottom'
  touchDistance = 0.035,   // how close (screen fraction) a fingertip must get to the line
  fingers = [HAND.INDEX_TIP],
  freq = 70,
  speed = 0.35,
  decay = 0.9,
  amount = 0.0025,
  tint = null,             // hex; defaults to brand accent
  tintAmount = 0.6,
  sound = true,
  tapToRipple = true,      // screen taps also make ripples (handy for testing)
} = {}) => {
  let next = 0
  const lastTouch = new Map()   // finger key -> time
  const wasTouching = new Map()

  const vertical = reflectSide === 'left' || reflectSide === 'right'
  const reflectLow = reflectSide === 'left' || reflectSide === 'bottom'

  const uniforms = {
    uAxis: {value: axis},
    uReflectLeft: {value: reflectLow ? 1 : 0},
    uVertical: {value: vertical ? 1 : 0},
    uRipples: {value: Array.from({length: MAX_RIPPLES}, () => new THREE.Vector4(0, 0, -100, 0))},
    uFreq: {value: freq},
    uSpeed: {value: speed},
    uDecay: {value: decay},
    uAmount: {value: amount},
    uTint: {value: hexToRgb(tint || getBrand().colors.accent)},
    uTintAmount: {value: tintAmount},
    uSoftEdge: {value: 0.6},
  }

  const material = fx.material({fragmentShader: FRAGMENT, uniforms})

  const addRipple = (x, y, strength = 1, {silent = false} = {}) => {
    const time = fx.uniforms.uTime.value
    uniforms.uRipples.value[next].set(x, y, time, strength)
    next = (next + 1) % MAX_RIPPLES
    if (sound && !silent) playBloop(0.8 + Math.random() * 0.4)
    track('effect_triggered', {effect: 'mirror_ripple'})
  }

  // Signed distance of a screen point from the mirror line, positive on the real side.
  const sideDistance = (p) => {
    const c = vertical ? p.x : p.y
    return reflectLow ? c - axis : axis - c
  }

  const checkHands = (time) => {
    if (!mp || !mp.hands.length) return
    mp.hands.forEach((hand, hi) => {
      fingers.forEach((fi) => {
        const lm = hand.landmarks[fi]
        if (!lm) return
        const p = fx.videoToScreen(lm)
        const d = sideDistance(p)
        const key = `${hi}:${fi}`
        const touching = d < touchDistance
        const prev = wasTouching.get(key)
        const since = time - (lastTouch.get(key) || -10)
        // Big ripple on contact, small ones while the finger stays on the surface.
        if (touching && (!prev ? since > 0.25 : since > 0.35)) {
          const onLine = vertical ? {x: axis, y: p.y} : {x: p.x, y: axis}
          addRipple(onLine.x, onLine.y, prev ? 0.45 : 1, {silent: prev})
          lastTouch.set(key, time)
        }
        wasTouching.set(key, touching)
      })
    })
  }

  const onTap = (e) => {
    const rect = e.target.getBoundingClientRect()
    addRipple((e.clientX - rect.left) / rect.width, 1 - (e.clientY - rect.top) / rect.height)
  }

  const pipelineModule = () => ({
    name: 'pak-mirror-ripple',
    onStart: ({canvas}) => {
      fx.setOutput(material)
      if (tapToRipple) canvas.addEventListener('pointerdown', onTap)
    },
    onUpdate: () => {
      checkHands(fx.uniforms.uTime.value)
    },
  })

  return {
    pipelineModule,
    addRipple,
    set: (changes) => {
      const map = {axis: 'uAxis', freq: 'uFreq', speed: 'uSpeed', decay: 'uDecay', amount: 'uAmount', tintAmount: 'uTintAmount'}
      Object.entries(changes).forEach(([k, v]) => {
        if (map[k]) uniforms[map[k]].value = v
        if (k === 'tint') uniforms.uTint.value = hexToRgb(v)
        if (k === 'axis') axis = v
      })
    },
  }
}

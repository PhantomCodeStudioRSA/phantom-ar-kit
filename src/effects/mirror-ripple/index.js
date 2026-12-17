// Mirror Ripple component (reference: "Have you touched virtuality yet").
// The camera image is mirrored at a vertical "water" surface that sits at your fingertip:
// your hand meets its own reflection, and every touch sends elliptical ripples through the
// surface that bend and smear the reflection like water seen from the side.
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

const MAX_RIPPLES = 16

const FRAGMENT = /* glsl */`
uniform float uAxis;           // mirror surface position, 0..1 across the screen
uniform float uReflectLeft;    // 1.0 = the side below/left of the axis shows the reflection
uniform float uVertical;       // 1.0 = vertical surface (left/right split)
uniform vec4 uRipples[${MAX_RIPPLES}]; // x, y (screen uv), start time, strength
uniform float uFreq;
uniform float uSpeed;
uniform float uDecay;
uniform float uAmount;
uniform float uSquash;         // < 1 squeezes rings sideways: a surface seen edge-on
uniform float uShade;
uniform float uRealSide;       // how much the real side ripples (0..1)
uniform vec3 uTint;
uniform float uTintAmount;
uniform float uSeam;
uniform float uSquiggle;      // how far the reflection jumps across the rings (seismograph look)
uniform float uReach;         // how far from the surface the squiggle carries

// Height of the water surface at p (aspect-corrected screen space).
float waves(vec2 p, float aspect) {
  float h = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    if (r.w <= 0.0) continue;
    float age = uTime - r.z;
    if (age < 0.0 || age > 5.0) continue;
    vec2 q = p - vec2(r.x * aspect, r.y);
    q.x /= mix(uSquash, 1.0, 1.0 - uVertical);
    q.y /= mix(1.0, uSquash, 1.0 - uVertical);
    float d = length(q);
    float front = age * uSpeed;
    // Rings live inside the expanding front and fade with age and distance.
    float inside = smoothstep(front + 0.015, front - 0.04, d);
    float fade = exp(-age * uDecay) * exp(-d * 3.5);
    // Slightly sharpened sine: soft, thin rings, faint like light on still water.
    float w = sin((d - front) * uFreq);
    h += sign(w) * pow(abs(w), 1.6) * inside * fade * r.w;
  }
  return h;
}

void main() {
  float aspect = uResolution.x / uResolution.y;
  vec2 uv = vUv;

  float coord = mix(uv.y, uv.x, uVertical);
  float onMirror = mix(step(uAxis, coord), step(coord, uAxis), uReflectLeft);

  // Surface normal from the height field.
  vec2 p = vec2(uv.x * aspect, uv.y);
  float e = 1.25 / uResolution.y;
  float h = waves(p, aspect);
  float hx = waves(p + vec2(e, 0.0), aspect) - h;
  float hy = waves(p + vec2(0.0, e), aspect) - h;
  vec2 grad = vec2(hx, hy) / e;

  // Refraction is strongest across the surface (sideways for a vertical mirror).
  vec2 across = mix(vec2(0.35, 1.6), vec2(1.6, 0.35), uVertical);
  vec2 offset = grad * across * uAmount;

  vec2 src = uv;
  if (onMirror > 0.5) {
    float mirrored = 2.0 * uAxis - coord;
    // Fold back into the picture however far past the edge it lands (no stretched edge pixels).
    mirrored = 1.0 - abs(mod(mirrored, 2.0) - 1.0);
    if (uVertical > 0.5) src.x = mirrored; else src.y = mirrored;
  }
  float strength = mix(uRealSide, 1.0, onMirror);
  // The reflection jumps along the surface with the wave height: near the surface the
  // mirrored hand breaks into the tall zig-zag of the reference, calming further away.
  float near = exp(-abs(coord - uAxis) / max(uReach, 1e-3));
  vec2 alongSurface = mix(vec2(1.0, 0.0), vec2(0.0, 1.0), uVertical);
  vec2 jump = alongSurface * clamp(h, -1.5, 1.5) * uSquiggle * near * onMirror;
  vec2 s2 = src + offset * strength + jump;
  s2 = 1.0 - abs(mod(s2, 2.0) - 1.0);
  vec3 col = sampleCamera(s2).rgb;

  // Thin light and dark lines on the rings, like light on a water surface.
  col *= 1.0 + clamp(h, -1.0, 1.0) * uShade;
  col += clamp(length(grad) * 0.0006, 0.0, 0.06);
  col = mix(col, col * uTint * 1.4, clamp(abs(h) * uTintAmount, 0.0, 0.5) * strength);

  float seam = exp(-abs(coord - uAxis) * uResolution.x * 0.6);
  col += seam * uSeam;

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
  follow = true,           // true: the mirror surface sits at your fingertip (like the reference)
                           // false: fixed at `axis`, ripples when a fingertip touches it
  axis = 0.5,              // starting / fixed surface position
  reflectSide = 'left',    // where the reflection appears: 'left' | 'right' | 'top' | 'bottom'
  fingers = [HAND.INDEX_TIP],
  touchDistance = 0.035,   // fixed mode: how close a fingertip must get to the surface
  emitEvery = 0.55,         // follow mode: seconds between ripples while the finger is there
  freq = 75,               // ring density
  speed = 0.25,            // how fast rings spread
  decay = 0.6,             // how fast rings fade
  amount = 0.0016,         // refraction strength (how much the reflection bends)
  squash = 0.55,           // ring ellipse: 1 = circles, smaller = thinner ellipses
  shade = 0.07,            // light/dark ring lines (faint, like the reference)
  realSide = 0.15,         // how much the real side ripples too
  squiggle = 0.06,         // reflection zig-zag across the rings near the surface
  reach = 0.18,            // how far from the surface the zig-zag carries
  tint = null,             // hex; defaults to brand accent (only used if tintAmount > 0)
  tintAmount = 0,
  seam = 0,                // brightness of a visible line at the surface
  smoothing = 0.35,        // follow mode: 0 = snap to finger, closer to 1 = smoother
  sound = true,
  tapToRipple = true,      // screen taps also make ripples (handy for testing)
} = {}) => {
  let next = 0
  const vertical = reflectSide === 'left' || reflectSide === 'right'
  const reflectLow = reflectSide === 'left' || reflectSide === 'bottom'
  const lastTouch = new Map()
  const wasTouching = new Map()
  let lastEmit = -10
  let lastTip = null

  const uniforms = {
    uAxis: {value: axis},
    uReflectLeft: {value: reflectLow ? 1 : 0},
    uVertical: {value: vertical ? 1 : 0},
    uRipples: {value: Array.from({length: MAX_RIPPLES}, () => new THREE.Vector4(0, 0, -100, 0))},
    uFreq: {value: freq},
    uSpeed: {value: speed},
    uDecay: {value: decay},
    uAmount: {value: amount},
    uSquash: {value: squash},
    uShade: {value: shade},
    uRealSide: {value: realSide},
    uTint: {value: hexToRgb(tint || getBrand().colors.accent)},
    uTintAmount: {value: tintAmount},
    uSeam: {value: seam},
    uSquiggle: {value: squiggle},
    uReach: {value: reach},
  }

  const material = fx.material({fragmentShader: FRAGMENT, uniforms})

  const addRipple = (x, y, strength = 1, {silent = false} = {}) => {
    uniforms.uRipples.value[next].set(x, y, fx.uniforms.uTime.value, strength)
    next = (next + 1) % MAX_RIPPLES
    if (sound && !silent) playBloop(0.8 + Math.random() * 0.4)
    if (!silent) track('effect_triggered', {effect: 'mirror_ripple'})
  }

  const along = p => (vertical ? p.y : p.x)
  const across = p => (vertical ? p.x : p.y)
  const atSurface = (a, b) => (vertical ? {x: a, y: b} : {x: b, y: a})

  // Follow mode: the surface tracks the fingertip, rippling on arrival and while it moves.
  const followFinger = (time) => {
    const hand = mp && mp.hands[0]
    const lm = hand && hand.landmarks[fingers[0]]
    if (!lm) {
      lastTip = null
      return
    }
    const tip = fx.videoToScreen(lm)
    const target = across(tip)
    const cur = uniforms.uAxis.value
    uniforms.uAxis.value = THREE.MathUtils.clamp(lastTip ? cur + (target - cur) * (1 - smoothing) : target, 0.02, 0.98)
    const moved = lastTip ? Math.hypot(tip.x - lastTip.x, tip.y - lastTip.y) : 1
    const arrived = !lastTip
    if (arrived || time - lastEmit > emitEvery || (moved > 0.06 && time - lastEmit > 0.25)) {
      const at = atSurface(uniforms.uAxis.value, along(tip))
      addRipple(at.x, at.y, arrived ? 1 : 0.7, {silent: !arrived})
      lastEmit = time
    }
    lastTip = tip
  }

  // Fixed mode: ripple when a fingertip reaches the surface from the real side.
  const touchFixed = (time) => {
    if (!mp || !mp.hands.length) return
    mp.hands.forEach((hand, hi) => {
      fingers.forEach((fi) => {
        const lm = hand.landmarks[fi]
        if (!lm) return
        const p = fx.videoToScreen(lm)
        const c = across(p)
        const d = reflectLow ? c - uniforms.uAxis.value : uniforms.uAxis.value - c
        const key = `${hi}:${fi}`
        const touching = d < touchDistance
        const prev = wasTouching.get(key)
        const since = time - (lastTouch.get(key) || -10)
        if (touching && (!prev ? since > 0.25 : since > emitEvery)) {
          const at = atSurface(uniforms.uAxis.value, along(p))
          addRipple(at.x, at.y, prev ? 0.5 : 1, {silent: prev})
          lastTouch.set(key, time)
        }
        wasTouching.set(key, touching)
      })
    })
  }

  const onTap = (e) => {
    const rect = e.target.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    const y = 1 - (e.clientY - rect.top) / rect.height
    if (follow && !(mp && mp.hands.length)) uniforms.uAxis.value = vertical ? x : y
    addRipple(x, y)
  }

  const pipelineModule = () => ({
    name: 'pak-mirror-ripple',
    onStart: ({canvas}) => {
      fx.setOutput(material)
      if (tapToRipple) canvas.addEventListener('pointerdown', onTap)
    },
    onUpdate: () => {
      const time = fx.uniforms.uTime.value
      if (follow) followFinger(time)
      else touchFixed(time)
    },
  })

  const NAMES = {axis: 'uAxis', freq: 'uFreq', speed: 'uSpeed', decay: 'uDecay', amount: 'uAmount',
    squash: 'uSquash', shade: 'uShade', realSide: 'uRealSide', tintAmount: 'uTintAmount', seam: 'uSeam', squiggle: 'uSquiggle', reach: 'uReach'}

  return {
    pipelineModule,
    addRipple,
    set: (changes) => {
      Object.entries(changes).forEach(([k, v]) => {
        if (NAMES[k]) uniforms[NAMES[k]].value = v
        if (k === 'tint') uniforms.uTint.value = hexToRgb(v)
        if (k === 'follow') follow = v
        if (k === 'emitEvery') emitEvery = v
        if (k === 'smoothing') smoothing = v
      })
    },
  }
}

// Liquid Smear component (reference: the Xbox collab clips).
// Moving parts of the image melt and drag like thick paint, with brand-coloured liquid
// along the edges. When the person holds still, it settles back to a clean image.
//
// 8th Wall camera pipeline + feedback shaders. Optional MediaPipe person segmentation
// limits the melt to the person, so the background stays clean.
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({segmentation: 'selfie'})     // optional
//   const smear = createLiquidSmear({fx, mp})
//   startExperience({mode: 'camera', modules: [fx.pipelineModule(), mp.pipelineModule(), smear.pipelineModule()]})

import * as THREE from 'three'
import {NOISE, PALETTE} from '../../shaders/common.js'
import {getBrand} from '../../core/brand.js'

// Pass 1: optical flow from the brightness change between frames (Lucas-Kanade, 3x3 window).
const FLOW = /* glsl */`
uniform sampler2D tPrev;
uniform vec2 uTexel;
float lumC(vec2 uv) { return dot(sampleCamera(uv).rgb, vec3(0.299, 0.587, 0.114)); }
float lumP(vec2 uv) { return texture2D(tPrev, uv).a; }
void main() {
  vec2 sxy = vec2(0.0);
  float sxx = 0.0, syy = 0.0, sxyc = 0.0, sxt = 0.0, syt = 0.0, motion = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 uv = vUv + vec2(float(i), float(j)) * uTexel * 2.0;
      float ix = (lumC(uv + vec2(uTexel.x, 0.0)) - lumC(uv - vec2(uTexel.x, 0.0))) * 0.5;
      float iy = (lumC(uv + vec2(0.0, uTexel.y)) - lumC(uv - vec2(0.0, uTexel.y))) * 0.5;
      float it = lumC(uv) - lumP(uv);
      sxx += ix * ix; syy += iy * iy; sxyc += ix * iy;
      sxt += ix * it; syt += iy * it;
      motion += abs(it);
    }
  }
  float det = sxx * syy - sxyc * sxyc + 1e-4;
  vec2 flow = vec2(syy * -sxt + sxyc * syt, sxyc * sxt - sxx * syt) / det;   // pixels per frame
  flow = clamp(flow, -6.0, 6.0) * uTexel;                                    // -> uv per frame
  gl_FragColor = vec4(flow, motion / 9.0, 1.0);
}
`

// Pass 2: remember this frame (rgb) and its brightness (a) for the next flow pass.
const COPY = /* glsl */`
void main() {
  vec3 c = sampleCamera(vUv).rgb;
  gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}
`

// Pass 3: the melt. Advects last frame's image along the motion, keeps a "melt" amount in
// alpha that rises with motion and decays over time, and blends back to the clean feed.
const STATE = /* glsl */`
uniform sampler2D tState;
uniform sampler2D tFlow;
uniform sampler2D tMask;
uniform float uHasMask;
uniform float uAdvect;
uniform float uGain;
uniform float uKeep;
uniform float uSwirl;
uniform float uThreshold;
${NOISE}

float personMask(vec2 screenUv) {
  if (uHasMask < 0.5) return 1.0;
  vec2 v = screenToVideo(screenUv);
  float m = texture2D(tMask, v).r;
  // Dilate a little so the melt can leak past the silhouette like the reference.
  m = max(m, texture2D(tMask, v + vec2(0.02, 0.0)).r);
  m = max(m, texture2D(tMask, v - vec2(0.02, 0.0)).r);
  m = max(m, texture2D(tMask, v + vec2(0.0, 0.02)).r);
  m = max(m, texture2D(tMask, v - vec2(0.0, 0.02)).r);
  return smoothstep(0.2, 0.6, m);
}

void main() {
  vec4 f = texture2D(tFlow, vUv);
  vec2 flow = f.xy;
  float motion = smoothstep(uThreshold, uThreshold * 4.0, f.z);
  float prevMelt = texture2D(tState, vUv).a;

  // Curl-ish swirl so trails look liquid rather than smeared.
  float n1 = snoise(vec3(vUv * 4.0, uTime * 0.3));
  float n2 = snoise(vec3(vUv * 4.0 + 7.3, uTime * 0.3));
  vec2 swirl = vec2(n2, -n1) * uSwirl * prevMelt;

  vec2 back = vUv - flow * uAdvect - swirl;
  vec4 prev = texture2D(tState, back);

  float mask = personMask(vUv);
  float melt = max(prev.a * uKeep, motion * uGain * mask);
  melt = clamp(melt, 0.0, 1.0);

  vec3 cam = sampleCamera(vUv).rgb;
  vec3 col = mix(cam, prev.rgb, smoothstep(0.05, 0.6, melt));
  gl_FragColor = vec4(col, melt);
}
`

// Pass 4: display. Adds the liquid-chrome colour bleed and glossy highlights where melted.
const OUTPUT = /* glsl */`
uniform sampler2D tState;
uniform vec2 uTexel;
uniform float uTint;
uniform float uGloss;
${NOISE}
${PALETTE}
void main() {
  vec4 s = texture2D(tState, vUv);
  float m = s.a;
  vec3 col = s.rgb;

  // Melt gradient -> a fake surface normal for highlights along liquid edges.
  float mx = texture2D(tState, vUv + vec2(uTexel.x * 2.0, 0.0)).a - texture2D(tState, vUv - vec2(uTexel.x * 2.0, 0.0)).a;
  float my = texture2D(tState, vUv + vec2(0.0, uTexel.y * 2.0)).a - texture2D(tState, vUv - vec2(0.0, uTexel.y * 2.0)).a;
  float edge = clamp(length(vec2(mx, my)) * 6.0, 0.0, 1.0);

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float band = fract(lum * 1.6 + snoise(vec3(vUv * 3.0, uTime * 0.2)) * 0.35);
  vec3 liquid = paletteAt(band);

  // Colour mostly along the liquid's edges; the inside keeps the real (smeared) image.
  float bleed = clamp(edge * 1.2 + m * 0.15, 0.0, 1.0) * uTint;
  col = mix(col, liquid * (0.5 + lum), bleed);
  col += pow(edge, 2.0) * uGloss;
  gl_FragColor = vec4(col, 1.0);
}
`

export const createLiquidSmear = ({
  fx,
  mp = null,          // MediaPipe bridge with segmentation, or null for whole-frame melt
  resolution = 0.5,   // internal resolution vs screen; lower = faster on budget phones
  advect = 1.8,       // how far pixels get dragged along the motion
  gain = 1.4,         // how quickly motion turns into melt
  recovery = 0.05,    // how fast it settles back to clean (per frame)
  swirl = 0.004,
  threshold = 0.012,  // motion needed before melting starts (raise if the image boils)
  tint = 0.6,         // strength of the palette colour bleed
  gloss = 0.2,
  palette = null,     // 4 hex colours; defaults to the brand palette
} = {}) => {
  const half = THREE.HalfFloatType
  let prev = null
  let flow = null
  let state = null

  const texel = new THREE.Vector2(1, 1)
  const paletteColors = (palette || getBrand().palette).map(c => new THREE.Color(c))

  const flowMat = fx.material({fragmentShader: FLOW, uniforms: {tPrev: {value: null}, uTexel: {value: texel}}})
  const copyMat = fx.material({fragmentShader: COPY})
  const stateUniforms = {
    tState: {value: null},
    tFlow: {value: null},
    tMask: {value: null},
    uHasMask: {value: mp ? 1 : 0},
    uAdvect: {value: advect},
    uGain: {value: gain},
    uKeep: {value: 1 - recovery},
    uSwirl: {value: swirl},
    uThreshold: {value: threshold},
  }
  const stateMat = fx.material({fragmentShader: STATE, uniforms: stateUniforms})
  const outUniforms = {
    tState: {value: null},
    uTexel: {value: texel},
    uTint: {value: tint},
    uGloss: {value: gloss},
    uPalette: {value: paletteColors},
  }
  const outMat = fx.material({fragmentShader: OUTPUT, uniforms: outUniforms})

  const pipelineModule = () => ({
    name: 'pak-liquid-smear',
    onStart: () => {
      prev = fx.createTarget(resolution, {type: half})
      flow = fx.createTarget(resolution, {type: half})
      state = fx.createPingPong(resolution, {type: half})
      fx.setOutput(outMat)

      fx.onFrame(() => {
        texel.set(1 / prev.width, 1 / prev.height)

        flowMat.uniforms.tPrev.value = prev.texture
        fx.renderPass(flowMat, flow)
        fx.renderPass(copyMat, prev)

        stateUniforms.tState.value = state.read.texture
        stateUniforms.tFlow.value = flow.texture
        if (mp) stateUniforms.tMask.value = mp.maskTexture
        fx.renderPass(stateMat, state.write)
        state.swap()

        outUniforms.tState.value = state.read.texture
      })
    },
  })

  return {
    pipelineModule,
    set: (changes) => {
      const map = {advect: 'uAdvect', gain: 'uGain', swirl: 'uSwirl', threshold: 'uThreshold'}
      Object.entries(changes).forEach(([k, v]) => {
        if (map[k]) stateUniforms[map[k]].value = v
        if (k === 'recovery') stateUniforms.uKeep.value = 1 - v
        if (k === 'tint') outUniforms.uTint.value = v
        if (k === 'gloss') outUniforms.uGloss.value = v
        if (k === 'palette') outUniforms.uPalette.value = v.map(c => new THREE.Color(c))
      })
    },
  }
}

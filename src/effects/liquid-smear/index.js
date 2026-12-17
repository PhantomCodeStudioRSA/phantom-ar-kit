// Liquid Smear component (reference: the Xbox collab clips).
//
// What the reference does, and how this recreates it:
//   1. Echo: where the person WAS a moment ago, a soft blob of glossy blue liquid lingers
//      behind them (a delayed, blurred silhouette shaded like liquid chrome).
//   2. Melt: moving parts of the person (hair, face, hands) drag and smear like paint.
//   3. When the person holds still, the echo shrinks back behind them and the image settles.
//
// 8th Wall camera pipeline + feedback shaders. MediaPipe person segmentation drives the echo
// and keeps the background clean; without it (mp = null) motion alone drives both.
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({segmentation: 'selfie'})
//   const smear = createLiquidSmear({fx, mp})
//   startExperience({mode: 'camera', modules: [fx.pipelineModule(), mp.pipelineModule(), smear.pipelineModule()]})

import * as THREE from 'three'
import {NOISE, PALETTE} from '../../shaders/common.js'
import {getBrand, rawColor} from '../../core/brand.js'

// Pass 1: person mask in screen space (or motion when there is no segmentation).
const MASK = /* glsl */`
uniform sampler2D tMask;
uniform sampler2D tPrev;
uniform float uHasMask;
uniform vec2 uTexel;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  float m;
  if (uHasMask > 0.5) {
    vec2 v = screenToVideo(vUv);
    m = texture2D(tMask, v).r;
  } else {
    m = smoothstep(0.03, 0.12, abs(lum(sampleCamera(vUv).rgb) - texture2D(tPrev, vUv).a));
  }
  gl_FragColor = vec4(smoothstep(0.35, 0.65, m), 0.0, 0.0, 1.0);
}
`

// Pass 2: optical flow (Lucas-Kanade, 3x3 window) from the brightness change between frames.
const FLOW = /* glsl */`
uniform sampler2D tPrev;
uniform vec2 uTexel;
float lumC(vec2 uv) { return dot(sampleCamera(uv).rgb, vec3(0.299, 0.587, 0.114)); }
float lumP(vec2 uv) { return texture2D(tPrev, uv).a; }
void main() {
  float sxx = 0.0, syy = 0.0, sxy = 0.0, sxt = 0.0, syt = 0.0, motion = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 uv = vUv + vec2(float(i), float(j)) * uTexel * 2.0;
      float ix = (lumC(uv + vec2(uTexel.x, 0.0)) - lumC(uv - vec2(uTexel.x, 0.0))) * 0.5;
      float iy = (lumC(uv + vec2(0.0, uTexel.y)) - lumC(uv - vec2(0.0, uTexel.y))) * 0.5;
      float it = lumC(uv) - lumP(uv);
      sxx += ix * ix; syy += iy * iy; sxy += ix * iy;
      sxt += ix * it; syt += iy * it;
      motion += abs(it);
    }
  }
  float det = sxx * syy - sxy * sxy + 1e-4;
  vec2 flow = vec2(-syy * sxt + sxy * syt, sxy * sxt - sxx * syt) / det;   // pixels per frame
  flow = clamp(flow, -6.0, 6.0) * uTexel;
  gl_FragColor = vec4(flow, motion / 9.0, 1.0);
}
`

// Pass 3: remember this frame (rgb) and its brightness (a).
const COPY = /* glsl */`
void main() {
  vec3 c = sampleCamera(vUv).rgb;
  gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}
`

// Pass 4: echo. A trailing silhouette that decays and spreads softly, pushed along the motion.
const ECHO = /* glsl */`
uniform sampler2D tEcho;
uniform sampler2D tPerson;
uniform sampler2D tFlow;
uniform vec2 uTexel;
uniform float uKeep;
uniform float uSpread;
void main() {
  vec2 flow = texture2D(tFlow, vUv).xy;
  vec2 uv = vUv - flow * 0.5;
  vec2 s = uTexel * uSpread;
  float e = texture2D(tEcho, uv).r * 0.4
    + (texture2D(tEcho, uv + vec2(s.x, 0.0)).r + texture2D(tEcho, uv - vec2(s.x, 0.0)).r
    +  texture2D(tEcho, uv + vec2(0.0, s.y)).r + texture2D(tEcho, uv - vec2(0.0, s.y)).r) * 0.15;
  float now = texture2D(tPerson, vUv).r;
  gl_FragColor = vec4(max(now, e * uKeep), 0.0, 0.0, 1.0);
}
`

// Pass 5: melt state. Last frame's image advected along the motion, with a melt amount (a)
// that rises with movement inside the person and fades back to the clean feed.
const STATE = /* glsl */`
uniform sampler2D tState;
uniform sampler2D tFlow;
uniform sampler2D tPerson;
uniform float uAdvect;
uniform float uGain;
uniform float uKeep;
uniform float uSwirl;
uniform float uThreshold;
${NOISE}
void main() {
  vec4 f = texture2D(tFlow, vUv);
  float person = texture2D(tPerson, vUv).r;
  float motion = smoothstep(uThreshold, uThreshold * 4.0, f.z);
  float prevMelt = texture2D(tState, vUv).a;

  // Smooth swirl so trails look like thick liquid rather than blur.
  float n1 = snoise(vec3(vUv * 3.0, uTime * 0.25));
  float n2 = snoise(vec3(vUv * 3.0 + 7.3, uTime * 0.25));
  vec2 swirl = vec2(n2, -n1) * uSwirl * prevMelt;

  vec4 prev = texture2D(tState, vUv - f.xy * uAdvect - swirl);
  float melt = clamp(max(prev.a * uKeep, motion * uGain * person), 0.0, 1.0);
  vec3 cam = sampleCamera(vUv).rgb;
  gl_FragColor = vec4(mix(cam, prev.rgb, smoothstep(0.05, 0.5, melt)), melt);
}
`

// Pass 6: display. Blue liquid in the echo behind the person, the melted person on top.
const OUTPUT = /* glsl */`
uniform sampler2D tState;
uniform sampler2D tEcho;
uniform sampler2D tPerson;
uniform vec2 uTexel;
uniform float uEchoAmount;
uniform float uGloss;
uniform float uEdgeTint;
uniform float uHalo;
uniform vec3 uLight;
${NOISE}
${PALETTE}
float echoAt(vec2 uv) { return texture2D(tEcho, uv).r; }
void main() {
  vec3 cam = sampleCamera(vUv).rgb;
  vec4 st = texture2D(tState, vUv);
  float person = texture2D(tPerson, vUv).r;
  float e = echoAt(vUv);

  // Liquid surface from the echo field: height = echo, normal = its gradient.
  vec2 d = uTexel * 3.0;
  float ex = echoAt(vUv + vec2(d.x, 0.0)) - echoAt(vUv - vec2(d.x, 0.0));
  float ey = echoAt(vUv + vec2(0.0, d.y)) - echoAt(vUv - vec2(0.0, d.y));
  float wob = snoise(vec3(vUv * 6.0, uTime * 0.4)) * 0.15;
  vec3 n = normalize(vec3(-ex * 6.0 + wob, -ey * 6.0 - wob, 1.0));
  float diff = clamp(dot(n, normalize(uLight)), 0.0, 1.0);
  float spec = pow(clamp(dot(reflect(-normalize(uLight), n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 24.0);

  // Deep blue in the body, brighter towards the light, white highlight streaks.
  vec3 liquid = paletteAt(0.15 + 0.55 * diff + 0.2 * e);
  liquid += spec * uGloss;

  // Echo shows only where the person is not now; a soft halo glows around it.
  float trail = clamp(e - person, 0.0, 1.0);
  float a = smoothstep(0.08, 0.45, trail) * uEchoAmount;
  float halo = smoothstep(0.0, 0.3, e) * (1.0 - a) * (1.0 - person) * uHalo;
  vec3 col = mix(cam, uPalette[1], halo * 0.45);
  col = mix(col, liquid, a);

  // The person: full-resolution camera, swapped for the melted image only where it melts.
  float melt = st.a;
  vec3 personCol = mix(cam, st.rgb, smoothstep(0.08, 0.5, melt));
  float edge = clamp(length(vec2(ex, ey)) * 3.0, 0.0, 1.0) * melt;
  personCol = mix(personCol, paletteAt(0.5 + 0.4 * diff), edge * uEdgeTint);
  col = mix(col, personCol, person);

  gl_FragColor = vec4(col, 1.0);
}
`

export const createLiquidSmear = ({
  fx,
  mp = null,          // MediaPipe bridge with segmentation: 'selfie' (recommended), or null
  resolution = 0.5,   // internal resolution vs screen; lower = faster on budget phones
  meltResolution = 0.75, // resolution of the melted image (sharper streaks when higher)
  echo = 0.95,        // 0..1 visibility of the blue echo behind the person
  echoLength = 0.975, // persistence of the echo per 1/30 s (higher = longer trails)
  echoSpread = 3,     // how soft and wide the echo edges grow
  halo = 0.8,         // soft blue glow around the echo
  advect = 1.8,       // how far moving pixels get dragged
  gain = 1.2,         // how quickly motion turns into melt
  recovery = 0.07,    // how fast the melt settles back to clean (per 1/30 s)
  swirl = 0.004,
  threshold = 0.018,  // motion needed before melting starts (raise if the image boils)
  gloss = 0.9,        // white highlight streaks on the liquid
  edgeTint = 0.5,     // liquid colour along melting edges of the person
  palette = null,     // 4 hex colours dark -> light; defaults to the brand palette
} = {}) => {
  const settings = {echoLength, recovery}
  const half = THREE.HalfFloatType
  let prev, flow, person, echoPP, state
  const texel = new THREE.Vector2(1, 1)
  const paletteColors = () => (palette || getBrand().palette).map(rawColor)

  const maskMat = fx.material({fragmentShader: MASK, uniforms: {
    tMask: {value: null}, tPrev: {value: null}, uHasMask: {value: mp ? 1 : 0}, uTexel: {value: texel},
  }})
  const flowTexel = new THREE.Vector2(1, 1)
  const flowMat = fx.material({fragmentShader: FLOW, uniforms: {tPrev: {value: null}, uTexel: {value: flowTexel}}})
  const copyMat = fx.material({fragmentShader: COPY})
  const echoUniforms = {
    tEcho: {value: null}, tPerson: {value: null}, tFlow: {value: null}, uTexel: {value: texel},
    uKeep: {value: echoLength}, uSpread: {value: echoSpread},
  }
  const echoMat = fx.material({fragmentShader: ECHO, uniforms: echoUniforms})
  const stateUniforms = {
    tState: {value: null}, tFlow: {value: null}, tPerson: {value: null},
    uAdvect: {value: advect}, uGain: {value: gain}, uKeep: {value: 1 - recovery},
    uSwirl: {value: swirl}, uThreshold: {value: threshold},
  }
  const stateMat = fx.material({fragmentShader: STATE, uniforms: stateUniforms})
  const outUniforms = {
    tState: {value: null}, tEcho: {value: null}, tPerson: {value: null}, uTexel: {value: texel},
    uEchoAmount: {value: echo}, uGloss: {value: gloss}, uEdgeTint: {value: edgeTint}, uHalo: {value: halo},
    uLight: {value: new THREE.Vector3(-0.4, 0.6, 0.7)},
    uPalette: {value: paletteColors()},
  }
  const outMat = fx.material({fragmentShader: OUTPUT, uniforms: outUniforms})

  const pipelineModule = () => ({
    name: 'pak-liquid-smear',
    onStart: () => {
      prev = fx.createTarget(resolution, {type: half})
      // Flow at quarter of the working resolution: a smoother field gives coherent streaks
      // instead of a painterly mush when it drags the image.
      flow = fx.createTarget(resolution * 0.5, {type: half})
      person = fx.createTarget(resolution)
      echoPP = fx.createPingPong(resolution, {type: half})
      state = fx.createPingPong(meltResolution, {type: half})
      fx.setOutput(outMat)

      fx.onFrame(({dt}) => {
        texel.set(1 / prev.width, 1 / prev.height)
        // Persistence is defined per 1/30 s, so trails last as long at 24, 30 or 60 fps.
        const k = Math.max(dt, 1 / 120) * 30
        echoUniforms.uKeep.value = Math.pow(settings.echoLength, k)
        stateUniforms.uKeep.value = Math.pow(1 - settings.recovery, k)

        maskMat.uniforms.tPrev.value = prev.texture
        if (mp) maskMat.uniforms.tMask.value = mp.maskTexture
        fx.renderPass(maskMat, person)

        flowMat.uniforms.tPrev.value = prev.texture
        flowTexel.set(1 / flow.width, 1 / flow.height)
        fx.renderPass(flowMat, flow)
        fx.renderPass(copyMat, prev)

        echoUniforms.tEcho.value = echoPP.read.texture
        echoUniforms.tPerson.value = person.texture
        echoUniforms.tFlow.value = flow.texture
        fx.renderPass(echoMat, echoPP.write)
        echoPP.swap()

        stateUniforms.tState.value = state.read.texture
        stateUniforms.tFlow.value = flow.texture
        stateUniforms.tPerson.value = person.texture
        fx.renderPass(stateMat, state.write)
        state.swap()

        outUniforms.tState.value = state.read.texture
        outUniforms.tEcho.value = echoPP.read.texture
        outUniforms.tPerson.value = person.texture
      })
    },
  })

  const MAP = {
    echo: [outUniforms, 'uEchoAmount'], gloss: [outUniforms, 'uGloss'], edgeTint: [outUniforms, 'uEdgeTint'],
    halo: [outUniforms, 'uHalo'],
    echoSpread: [echoUniforms, 'uSpread'],
    advect: [stateUniforms, 'uAdvect'], gain: [stateUniforms, 'uGain'], swirl: [stateUniforms, 'uSwirl'],
    threshold: [stateUniforms, 'uThreshold'],
  }

  return {
    pipelineModule,
    set: (changes) => {
      Object.entries(changes).forEach(([k, v]) => {
        if (MAP[k]) MAP[k][0][MAP[k][1]].value = v
        if (k === 'recovery' || k === 'echoLength') settings[k] = v
        if (k === 'palette') {
          palette = v
          outUniforms.uPalette.value = paletteColors()
        }
      })
    },
  }
}

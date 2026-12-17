// Liquid Smear component (reference: the Xbox collab clips).
//
// What the reference does, and how this recreates it:
//   1. Time smear: inside the person, strips of the image show the camera from slightly
//      different moments. Holding still it looks clean; moving makes features stretch,
//      duplicate and drag like liquid (a slit-scan / time-displacement effect). The face
//      stays recognisable because every pixel is a real camera pixel, just from a moment ago.
//   2. Echo: where the person WAS a moment ago, a soft blob of glossy blue liquid lingers
//      behind them (a delayed, blurred silhouette shaded like liquid chrome).
//
// 8th Wall camera pipeline + a ring buffer of recent frames. MediaPipe person segmentation
// limits the smear to the person and drives the echo; without it (mp = null) motion is used.
//
//   const fx = createCameraFx()
//   const mp = createMediaPipe({segmentation: 'selfie'})
//   const smear = createLiquidSmear({fx, mp})
//   startExperience({mode: 'camera', modules: [fx.pipelineModule(), mp.pipelineModule(), smear.pipelineModule()]})

import * as THREE from 'three'
import {NOISE, PALETTE} from '../../shaders/common.js'
import {getBrand, rawColor} from '../../core/brand.js'

// Frames kept for the time smear. 8 history + camera + echo + person = 11 texture units
// (WebGL2 guarantees 16).
const HISTORY = 8

// Pass 1: person mask in screen space (or strong motion when there is no segmentation).
const MASK = /* glsl */`
uniform sampler2D tMask;
uniform sampler2D tPrev;
uniform float uHasMask;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  float m;
  if (uHasMask > 0.5) {
    m = texture2D(tMask, screenToVideo(vUv)).r;
  } else {
    m = smoothstep(0.08, 0.25, abs(lum(sampleCamera(vUv).rgb) - texture2D(tPrev, vUv).a));
  }
  gl_FragColor = vec4(smoothstep(0.35, 0.65, m), 0.0, 0.0, 1.0);
}
`

// Pass 2: coarse optical flow (Lucas-Kanade, 3x3), used to push the echo along the motion.
const FLOW = /* glsl */`
uniform sampler2D tPrev;
uniform vec2 uTexel;
float lumC(vec2 uv) { return dot(sampleCamera(uv).rgb, vec3(0.299, 0.587, 0.114)); }
float lumP(vec2 uv) { return texture2D(tPrev, uv).a; }
void main() {
  float sxx = 0.0, syy = 0.0, sxy = 0.0, sxt = 0.0, syt = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 uv = vUv + vec2(float(i), float(j)) * uTexel * 2.0;
      float ix = (lumC(uv + vec2(uTexel.x, 0.0)) - lumC(uv - vec2(uTexel.x, 0.0))) * 0.5;
      float iy = (lumC(uv + vec2(0.0, uTexel.y)) - lumC(uv - vec2(0.0, uTexel.y))) * 0.5;
      float it = lumC(uv) - lumP(uv);
      sxx += ix * ix; syy += iy * iy; sxy += ix * iy; sxt += ix * it; syt += iy * it;
    }
  }
  float det = sxx * syy - sxy * sxy + 1e-4;
  vec2 flow = vec2(-syy * sxt + sxy * syt, sxy * sxt - sxx * syt) / det;
  gl_FragColor = vec4(clamp(flow, -6.0, 6.0) * uTexel, 0.0, 1.0);
}
`

// Pass 3: copy this frame (rgb + brightness) into a target.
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
  vec2 uv = vUv - texture2D(tFlow, vUv).xy * 0.5;
  vec2 s = uTexel * uSpread;
  float e = texture2D(tEcho, uv).r * 0.4
    + (texture2D(tEcho, uv + vec2(s.x, 0.0)).r + texture2D(tEcho, uv - vec2(s.x, 0.0)).r
    +  texture2D(tEcho, uv + vec2(0.0, s.y)).r + texture2D(tEcho, uv - vec2(0.0, s.y)).r) * 0.15;
  gl_FragColor = vec4(max(texture2D(tPerson, vUv).r, e * uKeep), 0.0, 0.0, 1.0);
}
`

// Pass 5: display. Time-smeared person over the blue liquid echo.
const samplers = Array.from({length: HISTORY}, (_, i) => `uniform sampler2D tH${i};`).join('\n')
const pick = Array.from({length: HISTORY}, (_, i) =>
  `  w = max(0.0, 1.0 - abs(uAge[${i}] - age)); col += texture2D(tH${i}, uv).rgb * w; sw += w;`).join('\n')
const OUTPUT = /* glsl */`
${samplers}
uniform float uAge[${HISTORY}];   // how many stored frames old each history slot is
uniform sampler2D tEcho;
uniform sampler2D tPerson;
uniform vec2 uTexel;
uniform float uDelay;        // 0..1 how far back in time the smear reaches
uniform float uStrips;       // number of vertical strips
uniform float uStripMix;     // 0 = smooth waves, 1 = hard strips
uniform float uDrift;
uniform float uWarp;         // liquid curl of the smeared lookup
uniform float uEchoAmount;
uniform float uGloss;
uniform float uHalo;
uniform float uEdgeTint;
uniform vec3 uLight;
${NOISE}
${PALETTE}
float echoAt(vec2 uv) { return texture2D(tEcho, uv).r; }

// Blend the two stored frames nearest to the requested age (in stored frames).
vec3 history(vec2 uv, float age) {
  vec3 col = vec3(0.0);
  float sw = 0.0, w;
${pick}
  return sw > 0.01 ? col / sw : sampleCamera(uv).rgb;
}

void main() {
  vec3 cam = sampleCamera(vUv).rgb;
  float person = texture2D(tPerson, vUv).r;
  // Slightly dilated person so the smear also catches its own trailing edge.
  vec2 dd = uTexel * 4.0;
  float personWide = max(person, max(
    max(texture2D(tPerson, vUv + vec2(dd.x, 0.0)).r, texture2D(tPerson, vUv - vec2(dd.x, 0.0)).r),
    max(texture2D(tPerson, vUv + vec2(0.0, dd.y)).r, texture2D(tPerson, vUv - vec2(0.0, dd.y)).r)));

  // Delay map: slow-moving waves, optionally quantised into vertical strips.
  float t = uTime * uDrift;
  float xs = mix(vUv.x, (floor(vUv.x * uStrips) + 0.5) / uStrips, uStripMix);
  float n = snoise(vec2(xs * 2.2, vUv.y * 1.3 + t)) * 0.65 + snoise(vec2(xs * 5.0 - t, vUv.y * 2.5)) * 0.35;
  float delay = clamp(0.5 + 0.7 * n, 0.0, 1.0) * uDelay * personWide;
  // Curl the lookup a little so the seams between moments flow like liquid, not hard cuts.
  vec2 curl = vec2(snoise(vec3(vUv * 4.0, t + 3.1)), snoise(vec3(vUv * 4.0 + 5.7, t))) * uWarp * delay;
  vec3 smeared = history(vUv + curl, delay * ${(HISTORY - 1).toFixed(1)});
  float moved = clamp(length(smeared - cam) * 3.0, 0.0, 1.0);

  // Liquid surface from the echo field: height = echo, normal = its gradient.
  float e = echoAt(vUv);
  vec2 d = uTexel * 3.0;
  float ex = echoAt(vUv + vec2(d.x, 0.0)) - echoAt(vUv - vec2(d.x, 0.0));
  float ey = echoAt(vUv + vec2(0.0, d.y)) - echoAt(vUv - vec2(0.0, d.y));
  float wob = snoise(vec3(vUv * 6.0, uTime * 0.4)) * 0.15;
  vec3 nrm = normalize(vec3(-ex * 6.0 + wob, -ey * 6.0 - wob, 1.0));
  float diff = clamp(dot(nrm, normalize(uLight)), 0.0, 1.0);
  float spec = pow(clamp(dot(reflect(-normalize(uLight), nrm), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 24.0);
  vec3 liquid = paletteAt(0.15 + 0.55 * diff + 0.2 * e) + spec * uGloss;

  // Echo shows only where the person is not now; a soft halo glows around it.
  float trail = clamp(e - personWide, 0.0, 1.0);
  float a = smoothstep(0.08, 0.45, trail) * uEchoAmount;
  float halo = smoothstep(0.0, 0.3, e) * (1.0 - a) * (1.0 - personWide) * uHalo;
  vec3 col = mix(cam, uPalette[1], halo * 0.45);
  col = mix(col, liquid, a);

  // The person, time-smeared, with a hint of liquid colour where the smear is strongest.
  vec3 personCol = mix(smeared, paletteAt(0.55 + 0.35 * diff), moved * uEdgeTint * 0.35);
  col = mix(col, personCol, personWide);
  gl_FragColor = vec4(col, 1.0);
}
`

export const createLiquidSmear = ({
  fx,
  mp = null,          // MediaPipe bridge with segmentation: 'selfie' (recommended), or null
  resolution = 0.5,   // echo/mask resolution vs screen; lower = faster on budget phones
  historyResolution = 0.75, // resolution of the stored frames (sharper smear when higher)
  every = 2,          // store a frame every N camera frames (longer reach, same memory)
  delay = 0.85,       // 0..1 how far back in time the smear reaches (up to 8 stored frames)
  strips = 28,        // vertical strips in the smear
  stripMix = 0.0,     // 0 = smooth liquid waves, 1 = hard glitch strips
  warp = 0.03,        // liquid curl along the seams of the smear
  drift = 0.15,       // how fast the smear pattern moves
  echo = 0.95,        // 0..1 visibility of the blue echo behind the person
  echoLength = 0.975, // persistence of the echo per 1/30 s (higher = longer trails)
  echoSpread = 3,     // how soft and wide the echo edges grow
  halo = 0.8,         // soft blue glow around the echo
  gloss = 0.9,        // white highlight streaks on the liquid
  edgeTint = 0.5,     // liquid colour where the person smears most
  palette = null,     // 4 hex colours dark -> light; defaults to the brand palette
} = {}) => {
  const settings = {echoLength, every}
  const half = THREE.HalfFloatType
  let prev, flow, person, echoPP
  const hist = []
  const ages = new Array(HISTORY).fill(99)
  let head = 0
  let frame = 0
  const texel = new THREE.Vector2(1, 1)
  const flowTexel = new THREE.Vector2(1, 1)
  const paletteColors = () => (palette || getBrand().palette).map(rawColor)

  const maskMat = fx.material({fragmentShader: MASK, uniforms: {
    tMask: {value: null}, tPrev: {value: null}, uHasMask: {value: mp ? 1 : 0},
  }})
  const flowMat = fx.material({fragmentShader: FLOW, uniforms: {tPrev: {value: null}, uTexel: {value: flowTexel}}})
  const copyMat = fx.material({fragmentShader: COPY})
  const echoUniforms = {
    tEcho: {value: null}, tPerson: {value: null}, tFlow: {value: null}, uTexel: {value: texel},
    uKeep: {value: echoLength}, uSpread: {value: echoSpread},
  }
  const echoMat = fx.material({fragmentShader: ECHO, uniforms: echoUniforms})
  const outUniforms = {
    uAge: {value: ages}, tEcho: {value: null}, tPerson: {value: null}, uTexel: {value: texel},
    uDelay: {value: delay}, uStrips: {value: strips}, uStripMix: {value: stripMix}, uDrift: {value: drift}, uWarp: {value: warp},
    uEchoAmount: {value: echo}, uGloss: {value: gloss}, uHalo: {value: halo}, uEdgeTint: {value: edgeTint},
    uLight: {value: new THREE.Vector3(-0.4, 0.6, 0.7)},
    uPalette: {value: paletteColors()},
  }
  for (let i = 0; i < HISTORY; i++) outUniforms[`tH${i}`] = {value: null}
  const outMat = fx.material({fragmentShader: OUTPUT, uniforms: outUniforms})

  const pipelineModule = () => ({
    name: 'pak-liquid-smear',
    onStart: () => {
      prev = fx.createTarget(resolution, {type: half})
      flow = fx.createTarget(resolution * 0.5, {type: half})
      person = fx.createTarget(resolution)
      echoPP = fx.createPingPong(resolution, {type: half})
      for (let i = 0; i < HISTORY; i++) {
        hist.push(fx.createTarget(historyResolution))
        outUniforms[`tH${i}`].value = hist[i].texture
      }
      fx.setOutput(outMat)

      fx.onFrame(({dt}) => {
        texel.set(1 / prev.width, 1 / prev.height)
        flowTexel.set(1 / flow.width, 1 / flow.height)
        // Persistence is defined per 1/30 s, so trails last as long at 24, 30 or 60 fps.
        echoUniforms.uKeep.value = Math.pow(settings.echoLength, Math.max(dt, 1 / 120) * 30)

        maskMat.uniforms.tPrev.value = prev.texture
        if (mp) maskMat.uniforms.tMask.value = mp.maskTexture
        fx.renderPass(maskMat, person)

        flowMat.uniforms.tPrev.value = prev.texture
        fx.renderPass(flowMat, flow)
        fx.renderPass(copyMat, prev)

        // History ring: store every Nth frame; ages are counted in stored frames.
        if (frame++ % Math.max(1, Math.round(settings.every)) === 0) {
          fx.renderPass(copyMat, hist[head])
          for (let i = 0; i < HISTORY; i++) ages[i] = Math.min(99, ages[i] + 1)
          ages[head] = 0
          head = (head + 1) % HISTORY
        }

        echoUniforms.tEcho.value = echoPP.read.texture
        echoUniforms.tPerson.value = person.texture
        echoUniforms.tFlow.value = flow.texture
        fx.renderPass(echoMat, echoPP.write)
        echoPP.swap()

        outUniforms.tEcho.value = echoPP.read.texture
        outUniforms.tPerson.value = person.texture
      })
    },
  })

  const MAP = {
    delay: 'uDelay', strips: 'uStrips', stripMix: 'uStripMix', drift: 'uDrift', warp: 'uWarp',
    echo: 'uEchoAmount', gloss: 'uGloss', halo: 'uHalo', edgeTint: 'uEdgeTint',
  }

  return {
    pipelineModule,
    set: (changes) => {
      Object.entries(changes).forEach(([k, v]) => {
        if (MAP[k]) outUniforms[MAP[k]].value = v
        if (k === 'echoSpread') echoUniforms.uSpread.value = v
        if (k === 'echoLength' || k === 'every') settings[k] = v
        if (k === 'palette') {
          palette = v
          outUniforms.uPalette.value = paletteColors()
        }
      })
    },
  }
}

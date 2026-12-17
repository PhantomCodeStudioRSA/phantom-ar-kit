// Face Material component: covers 8th Wall's tracked face mesh with an animated
// chrome / liquid / glaze material. Native 8th Wall Face Effects, no add-ons.
//
//   const fx = createCameraFx()                       // optional: live camera reflections
//   const face = createFaceMaterial({preset: 'veneno', fx})
//   startExperience({mode: 'face', modules: [fx.pipelineModule(), face.pipelineModule()]})
//   face.set({roughness: 0.2})                        // live tweaks
//   face.setPreset('wetGlaze')
//
// Shading model (all optional, mixed per preset):
//   reflections    - from the LIVE CAMERA FEED when `fx` is passed (camEnv), so the chrome
//                    mirrors the real surroundings; a studio/brand env map is only the fallback
//   camera chrome  - the live camera, bent by the surface normal and colour-graded
//                    (copper "liquid skin"), with optional RGB fringing
//   mask           - 'cutout' shows the material only inside the mask; 'twoTone' uses
//                    the mask to switch between two chrome colours (VENENO)
//   extras         - iridescent rim, normal wobble, warp, droplets, drips, edge fade

import * as THREE from 'three'
import {PRESETS} from './presets.js'
import {loadMask} from './masks.js'
import {NOISE, CAMERA_HEADER} from '../../shaders/common.js'
import {createFallingDrops, DRIP_POINTS} from './falling-drops.js'
import {createRainSim} from './rain-sim.js'
import {createEnvironment} from '../../core/environment.js'

const vec3 = hex => new THREE.Color(hex)

const buildMaterial = (opts, uniforms, fx = null) => {
  const useCamera = !!fx
  const additive = opts.blend === 'additive'
  const mat = new THREE.MeshPhysicalMaterial({
    color: additive ? new THREE.Color(0, 0, 0) : new THREE.Color(opts.color),
    ior: opts.ior || 1.5,
    metalness: opts.metalness,
    roughness: opts.roughness,
    clearcoat: opts.clearcoat || 0,
    clearcoatRoughness: opts.clearcoatRoughness || 0,
    iridescence: opts.iridescence || 0,
    iridescenceIOR: opts.iridescenceIOR || 1.3,
    iridescenceThicknessMinimum: (opts.iridescenceThickness || [100, 400])[0],
    iridescenceThicknessMaximum: (opts.iridescenceThickness || [100, 400])[1],
    transparent: true,
    opacity: opts.opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, useCamera ? fx.uniforms : {})

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aEdge;
        uniform float uFaceTime; uniform float uWarp; uniform float uWarpScale;
        uniform float uWarpSpeed; uniform float uFaceSize;
        varying vec2 vFaceUv;
        varying float vEdge;
        ${NOISE}`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        vFaceUv = uv;
        vEdge = aEdge;
        vec3 np = position / uFaceSize * uWarpScale;
        float wn = snoise(vec3(np.xy, np.z + uFaceTime * uWarpSpeed));
        transformed += normal * wn * uWarp * uFaceSize * smoothstep(0.0, 1.0, aEdge);`)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${useCamera ? CAMERA_HEADER : ''}
        uniform float uFaceTime; uniform float uWobble; uniform float uWobbleScale;
        uniform float uHasMask; uniform sampler2D uMask; uniform float uMaskMode;
        uniform float uMaskEdge; uniform float uMaskNoise;
        uniform vec3 uColorB; uniform float uRoughnessB; uniform float uCamReflectB;
        uniform float uCamReflect; uniform float uCamWarp; uniform float uCamFringe; uniform float uCamBlur; uniform float uCamGamma; uniform float uDripGloss;
        uniform float uCamEnv; uniform float uEnvLift; uniform float uCamEnvOuter; uniform float uCamEnvSpread; uniform float uCamEnvGain; uniform float uAdditive; uniform float uCamEnvSat;
        uniform float uRain; uniform float uRainSpeed; uniform float uRainSize; uniform float uDropRefract;
        uniform float uDefinition; uniform float uBands; uniform float uCamBase; uniform float uCamFres; uniform float uSheen;
        vec2 dropN = vec2(0.0);
        float dropCover = 0.0;
        float dropRim = 0.0;
        float dropSpec = 0.0;
        uniform vec3 uCamTint; uniform float uCamSat; uniform float uCamContrast; uniform float uCamGain;
        uniform vec3 uRamp0; uniform vec3 uRamp1; uniform vec3 uRamp2; uniform float uRampMix; uniform float uAutoExposure;
        uniform float uSpecBoost; uniform float uRimIri; uniform float uEdgeFade;
        uniform float uDrips; uniform float uDripOffset; uniform float uDroplets; uniform float uDropletSize;
        varying vec2 vFaceUv;
        varying float vEdge;
        float maskV = 0.0;
        ${NOISE}
        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        vec2 hash22(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.xx + p3.yz) * p3.zy);
        }
        ${useCamera ? `
        // Camera environment: reflections come from the live camera feed. The reflected ray is
        // mapped onto the feed (centre = what faces the camera, edges = the surroundings), and
        // rougher surfaces sample a wider area for a blurrier reflection.
        vec3 camEnvAt(vec3 r, float rough) {
          vec2 uv = vec2(0.5) + vec2(-r.x, r.y) * 0.5 * uCamEnvSpread;
          // Outer: reflect the surroundings at the edge of the picture (sky, room) instead
          // of the face itself, like a mirror showing what is around you.
          // Mostly the upper edge of the picture (above and around the head), never its centre
          // where the face is; the upward bias keeps the direction smooth (no seams).
          vec2 rd = vec2(-r.x * 1.2, r.y + 0.75);
          float rl = max(length(rd), 1e-3);
          vec2 outer = vec2(0.5) + rd / rl * (0.4 + 0.08 * min(rl, 1.5));
          uv = mix(uv, outer, uCamEnvOuter);
          vec2 bl = vec2(1.0, uResolution.x / uResolution.y) * (0.004 + rough * 0.06);
          vec3 c = sampleCamera(clamp(uv, 0.0, 1.0)).rgb * 0.4;
          c += sampleCamera(clamp(uv + vec2(bl.x, 0.0), 0.0, 1.0)).rgb * 0.15;
          c += sampleCamera(clamp(uv - vec2(bl.x, 0.0), 0.0, 1.0)).rgb * 0.15;
          c += sampleCamera(clamp(uv + vec2(0.0, bl.y), 0.0, 1.0)).rgb * 0.15;
          c += sampleCamera(clamp(uv - vec2(0.0, bl.y), 0.0, 1.0)).rgb * 0.15;
          return pow(c, vec3(2.2));   // sRGB -> linear
        }` : ''}
        // Drip streaks: thin trails ending in a bead, sliding down (v = 1 is the forehead).
        float dripHeight(vec2 uv) {
          float cols = 38.0;
          float cell = floor(uv.x * cols);
          float h = hash12(vec2(cell, 3.7));
          if (h < 0.45) return 0.0;
          float cx = (cell + 0.3 + 0.4 * hash12(vec2(cell, 9.1))) / cols;
          float dx = abs(uv.x - cx) * cols;
          float len = 0.12 + h * 0.3;
          float head = 1.0 - fract(h * 13.1 + uDripOffset * (0.5 + h));
          float y = uv.y - head;
          float body = step(0.0, y) * step(y, len) * smoothstep(0.22, 0.0, dx);
          float bead = smoothstep(0.45, 0.0, length(vec2(dx, y * cols * 0.6)));
          return max(body * (1.0 - y / len) * 0.8, bead);
        }
        // Water droplets: small round beads, denser on the upper face.
        float droplets(vec2 uv, out vec2 dropNormal) {
          dropNormal = vec2(0.0);
          float total = 0.0;
          for (int layer = 0; layer < 2; layer++) {
            float scale = layer == 0 ? 70.0 : 120.0;
            vec2 g = uv * scale;
            vec2 id = floor(g);
            vec2 f = fract(g) - 0.5;
            vec2 o = hash22(id + float(layer) * 17.0) - 0.5;
            float density = mix(0.35, 1.0, smoothstep(0.35, 0.85, uv.y)) * uDroplets * (layer == 0 ? 1.0 : 0.6);
            if (hash12(id + 3.0 * float(layer)) > density) continue;
            float r = uDropletSize * (0.35 + pow(hash12(id + 7.0), 2.0) * 1.3) * (layer == 0 ? 1.0 : 0.6);
            vec2 d = f - o * 0.6;
            float k = smoothstep(r, r * 0.55, length(d));
            dropNormal += d / max(r, 1e-3) * k;
            // Light catches the upper-left of each bead.
            float spec = smoothstep(r * 0.45, 0.0, length(d - vec2(-0.3, 0.3) * r));
            total = max(total, spec * 0.85 + k * 0.15);
            if (k > dropCover) {
              dropCover = k;
              dropN = d / max(r, 1e-3);
              dropRim = clamp(length(d) / max(r, 1e-3), 0.0, 1.0);
              dropSpec = spec;
            }
          }
          return total;
        }
        // Rain running down the face: each column of a tall grid carries drops that slide down
        // at their own speed, wobble a little, and leave a thin wet trail and beads behind them.
        void rainLayer(vec2 uv, float t, float cols, float seed) {
          vec2 grid = vec2(cols, cols * 0.45);
          float cx = floor(uv.x * grid.x);
          float colR = hash12(vec2(cx, seed));
          float speed = (0.35 + colR * 0.9) * uRainSpeed;
          float gy = uv.y * grid.y + t * speed + colR * 10.0;   // drops move towards the chin
          float cy = floor(gy);
          vec2 id = vec2(cx, cy);
          if (hash12(id + seed * 3.1) > uRain) return;
          vec2 st = vec2(fract(uv.x * grid.x), fract(gy));
          vec2 c = vec2(0.3 + 0.4 * hash12(id + 5.3), 0.3);
          c.x += sin(gy * 2.3 + colR * 6.0) * 0.06;               // gentle wobble as it runs
          float r = uRainSize * (0.6 + 0.6 * hash12(id + 9.7));
          // Teardrop: squash vertically in cell space (cells are tall), a little rounder at the bottom.
          vec2 d = (st - c) * vec2(1.0, grid.y / grid.x * 2.2);
          d.y *= d.y < 0.0 ? 0.85 : 1.25;
          float k = smoothstep(r, r * 0.6, length(d));
          // Trail above the drop: a thin wet streak plus a few small beads.
          float above = st.y - c.y;
          float trail = smoothstep(r * 0.35, 0.0, abs(st.x - c.x)) * step(0.0, above) * (1.0 - smoothstep(0.0, 0.65, above));
          vec2 bp = vec2(st.x - c.x, fract(above * 6.0) - 0.5) * vec2(1.0, 0.35);
          float bead = smoothstep(r * 0.45, r * 0.2, length(bp)) * step(0.0, above) * (1.0 - above) * step(0.5, hash12(vec2(id.x, floor(above * 6.0) + cy)));
          float cover = max(k, max(trail * 0.35, bead));
          if (cover > dropCover) {
            dropCover = cover;
            dropN = k >= bead ? d / max(r, 1e-3) : bp / max(r * 0.45, 1e-3);
            dropRim = clamp(length(d) / max(r, 1e-3), 0.0, 1.0) * step(trail * 0.35, k);
            dropSpec = smoothstep(r * 0.4, 0.0, length(d - vec2(-0.3, 0.35) * r)) * k;
          }
        }`)
      .replace('#include <alphamap_fragment>', `
        if (uHasMask > 0.5) {
          float m = texture2D(uMask, vFaceUv).r;
          m += snoise(vec3(vFaceUv * 7.0, uFaceTime * 0.35)) * uMaskNoise;
          maskV = smoothstep(0.5 - uMaskEdge, 0.5 + uMaskEdge, m);
          if (uMaskMode < 0.5) diffuseColor.a *= maskV;                     // cutout
          else diffuseColor.rgb = mix(diffuseColor.rgb, uColorB, maskV);    // two-tone
        }
        diffuseColor.a *= smoothstep(0.0, uEdgeFade, vEdge);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, uRoughnessB, maskV * step(0.5, uMaskMode));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + uWobble * 0.5 * vec3(
          snoise(vec3(vFaceUv * uWobbleScale, uFaceTime * 0.5)),
          snoise(vec3(vFaceUv * uWobbleScale + 11.0, uFaceTime * 0.5)), 0.0));
        float dropK = 0.0;
        if (uDroplets > 0.0) {
          vec2 dn;
          dropK = droplets(vFaceUv, dn);
          normal = normalize(normal + vec3(dn * 0.9, 0.0));
        }
        if (uRain > 0.0) {
          // Two layers of running rain, plus the sticky beads above.
          rainLayer(vFaceUv, -uFaceTime * 0.12, 26.0, 1.0);
          rainLayer(vFaceUv * 1.37 + 0.21, -uFaceTime * 0.1, 34.0, 7.0);
          normal = normalize(normal + vec3(dropN * dropCover * 0.9, 0.0));
        }
        float dripK = 0.0;
        if (uDrips > 0.5) {
          dripK = dripHeight(vFaceUv);
          normal = normalize(normal + vec3(dFdx(dripK), dFdy(dripK), 0.0) * 4.0);
        }`)
      .replace('#include <opaque_fragment>', `
        float facing = clamp(normal.z, 0.0, 1.0);
        float fres = pow(1.0 - facing, 2.0);
        vec3 camHi = vec3(0.0);
        vec3 camEnvCol = vec3(0.0);
        ${useCamera ? `
        // Reflections from the camera feed replace the studio environment.
        if (uCamEnv > 0.0) {
          vec3 viewDir = normalize(vViewPosition);
          vec3 r = reflect(-viewDir, normal);
          float rough = mix(roughness, uRoughnessB, maskV * step(0.5, uMaskMode));
          vec3 env = camEnvAt(r, rough) * uCamEnvGain;
          camEnvCol = env;
          float lumEnv = dot(env, vec3(0.2126, 0.7152, 0.0722));
          // Desaturating the reflected feed lets a tinted metal (lavender) keep its colour.
          env = mix(vec3(lumEnv), env, mix(uCamEnvSat, 1.0, 1.0 - maskV * step(0.5, uMaskMode)));
          camHi = env * smoothstep(0.35, 1.0, lumEnv);   // bright parts of the feed = highlights
          if (uAdditive > 0.5) {
            // Clear coat: Fresnel-weighted reflection of the feed, added over the skin.
            float F = 0.06 + 0.94 * pow(1.0 - facing, 5.0);
            outgoingLight = mix(outgoingLight, env * F + camHi * 0.35, uCamEnv);
          } else {
            vec3 metal = env * diffuseColor.rgb * (1.0 + fres * 0.4);
            // Coloured metal reflecting the surroundings: map the reflection's brightness
            // through the gradient (rose gold: deep red shadows, peach highlights).
            if (uRampMix > 0.0 && uCamReflect <= 0.0) {
              float ls = pow(clamp(lumEnv / max(uCamEnvGain, 1e-3), 0.0, 1.0), uCamGamma / 2.2);
              ls = clamp((ls - 0.5) * uCamContrast + 0.5 + uEnvLift - fres * 0.25, 0.0, 1.0);
              ls = clamp(ls + uBands * 0.1 * sin(ls * 20.0), 0.0, 1.0);
              vec3 rc = ls < 0.5 ? mix(uRamp0, uRamp1, ls * 2.0) : mix(uRamp1, uRamp2, ls * 2.0 - 1.0);
              metal = mix(metal, pow(rc, vec3(2.2)) * uCamGain + camHi * uSpecBoost * 0.5, uRampMix);
            }
            outgoingLight = mix(outgoingLight, metal, uCamEnv * metalnessFactor);
          }
        }
        // Live camera bent by the surface: liquid "skin chrome".
        float camAmt = uCamReflect * mix(1.0, uCamReflectB, maskV * step(0.5, uMaskMode));
        if (camAmt > 0.0) {
          vec2 suv = gl_FragCoord.xy / uResolution;
          vec2 bend = normal.xy * uCamWarp;
          // Water drops are tiny lenses: they show the scene magnified and upside down.
          bend -= dropN * dropCover * uDropRefract;
          // Soft blur removes skin detail so it reads as molten metal, not a photo.
          vec2 bl = vec2(uCamBlur, uCamBlur * uResolution.x / uResolution.y);
          vec3 camc = vec3(0.0);
          for (int k = 0; k < 4; k++) {
            vec2 o = bl * vec2(k == 0 ? 1.0 : k == 1 ? -1.0 : 0.0, k == 2 ? 1.0 : k == 3 ? -1.0 : 0.0);
            camc += vec3(
              sampleCamera(suv + o + bend * (1.0 + uCamFringe)).r,
              sampleCamera(suv + o + bend).g,
              sampleCamera(suv + o + bend * (1.0 - uCamFringe)).b) * 0.25;
          }
          // Definition: unsharp mask against the soft version, so features stay crisp.
          if (uDefinition > 0.0) {
            vec3 sharp = sampleCamera(suv + bend).rgb;
            camc = clamp(sharp + (sharp - camc) * uDefinition, 0.0, 1.0);
          }
          // Gamma lift first, so the metal reads equally bright on dark and light skin.
          camc = pow(max(camc, 0.0), vec3(uCamGamma));
          float l = dot(camc, vec3(0.299, 0.587, 0.114));
          camc = mix(vec3(l), camc, uCamSat);
          camc = clamp((camc - 0.5) * uCamContrast + 0.5, 0.0, 1.0);
          // Auto exposure: measure the skin around this point and centre the gradient map on
          // it, so the metal has the same depth on light and dark skin and in any lighting.
          if (uAutoExposure > 0.0) {
            float mean = 0.0;
            vec2 r = vec2(0.07, 0.07 * uResolution.x / uResolution.y);
            for (int k = 0; k < 8; k++) {
              float an = float(k) * 0.785398;
              vec3 c8 = pow(max(sampleCamera(suv + bend + r * vec2(cos(an), sin(an))).rgb, 0.0), vec3(uCamGamma));
              mean += dot(c8, vec3(0.299, 0.587, 0.114)) / 8.0;
            }
            l = mix(l, clamp(0.5 + (l - mean) * 1.2, 0.0, 1.0), uAutoExposure);
          }
          // Optional 3-stop gradient map (dark / mid / light) for a uniform metal colour.
          float lg = clamp((l - 0.5) * uCamContrast + 0.5, 0.0, 1.0);
          // Liquid-metal contour bands give the chrome crisp, defined edges.
          lg = clamp(lg + uBands * 0.12 * sin(lg * 22.0), 0.0, 1.0);
          lg = mix(lg, smoothstep(0.0, 1.0, lg), uBands);
          vec3 ramp = lg < 0.5 ? mix(uRamp0, uRamp1, lg * 2.0) : mix(uRamp1, uRamp2, lg * 2.0 - 1.0);
          camc = mix(camc, ramp, uRampMix);
          // Camera pixels are sRGB; the material works in linear light.
          camc = pow(camc, vec3(2.2)) * uCamTint * uCamGain;
          // Only the brightest environment highlights sit on top, so the colour stays the face's.
          vec3 hi = uCamEnv > 0.0 ? camHi : max(totalSpecular - 0.6, 0.0);
          // Sharper highlight edges with more definition.
          hi *= mix(1.0, smoothstep(0.05, 0.25, dot(hi, vec3(0.333))), clamp(uDefinition * 0.5, 0.0, 1.0));
          vec3 liquid = camc * (uCamBase + fres * uCamFres) + hi * uSpecBoost;
          // Wet sheen: a Fresnel-weighted reflection of the feed over the whole surface.
          liquid += camEnvCol * (0.04 + 0.96 * pow(1.0 - facing, 5.0)) * uSheen;
          // Drops: dark refractive rim and a bright highlight.
          liquid *= 1.0 - smoothstep(0.6, 1.0, dropRim) * dropCover * 0.55;
          liquid += vec3(1.0, 0.98, 0.95) * dropSpec * 1.6;
          outgoingLight = mix(outgoingLight, liquid, camAmt);
        }` : ''}
        if (uRimIri > 0.0) {
          float n = snoise(vec3(vFaceUv * 3.0, uFaceTime * 0.3));
          vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (fres * 1.8 + n * 0.6 + vec3(0.0, 0.33, 0.67)));
          outgoingLight += rainbow * smoothstep(0.15, 0.8, fres + n * 0.2) * uRimIri;
        }
        if (uDroplets > 0.0) {
          // Bright speck where each bead catches the light.
          outgoingLight += vec3(1.0, 0.97, 0.92) * dropK * 1.2;
          diffuseColor.a = max(diffuseColor.a, dropK * 0.5);
        }
        if (uDrips > 0.5) {
          outgoingLight += vec3(1.0, 0.96, 0.9) * dripK * uDripGloss;
          diffuseColor.a = max(diffuseColor.a, dripK * 0.35);
        }
        #include <opaque_fragment>`)
  }
  return mat
}

// Rings of vertices from the mesh border (outline, eyes, mouth): 0 on the border, 1 inside.
// Used to fade the material out softly instead of a hard mask edge.
const edgeAttribute = (count, idx, rings = 3) => {
  const edges = new Map()
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  const adj = Array.from({length: count}, () => new Set())
  for (let i = 0; i < idx.length; i += 3) {
    const t = [idx[i], idx[i + 1], idx[i + 2]]
    for (let k = 0; k < 3; k++) {
      const a = t[k]
      const b = t[(k + 1) % 3]
      edges.set(key(a, b), (edges.get(key(a, b)) || 0) + 1)
      adj[a].add(b)
      adj[b].add(a)
    }
  }
  const dist = new Float32Array(count).fill(Infinity)
  let frontier = []
  edges.forEach((n, k) => {
    if (n !== 1) return
    k.split('_').map(Number).forEach((v) => {
      if (dist[v] !== 0) {
        dist[v] = 0
        frontier.push(v)
      }
    })
  })
  for (let r = 1; r <= rings && frontier.length; r++) {
    const next = []
    frontier.forEach(v => adj[v].forEach((w) => {
      if (dist[w] === Infinity) {
        dist[w] = r
        next.push(w)
      }
    }))
    frontier = next
  }
  return dist.map(d => Math.min(1, d / rings))
}

// Eye outlines in the face mesh (MediaPipe topology). Triangles that only join points of one
// eye outline are the eye fill; leaving them out opens the eye holes.
const EYE_L = new Set([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246])
const EYE_R = new Set([263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466])
const isEyeFill = (a, b, c) => (EYE_L.has(a) && EYE_L.has(b) && EYE_L.has(c)) || (EYE_R.has(a) && EYE_R.has(b) && EYE_R.has(c))

const buildGeometry = ({pointsPerDetection, indices, uvs}, {eyeHoles = true} = {}) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pointsPerDetection * 3), 3))
  const uv = new Float32Array(pointsPerDetection * 2)
  uvs.forEach((p, i) => {
    uv[i * 2] = p.u
    uv[i * 2 + 1] = p.v
  })
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const idx = []
  indices.forEach((t) => {
    if (eyeHoles && isEyeFill(t.a, t.b, t.c)) return
    idx.push(t.a, t.b, t.c)
  })
  geometry.setIndex(idx)
  geometry.setAttribute('aEdge', new THREE.BufferAttribute(edgeAttribute(pointsPerDetection, idx), 1))
  return geometry
}

// Pass `fx` (a createCameraFx() instance, added to the pipeline before this module) for the
// camera-chrome looks (liquidChrome, veneno, mirrorMelt). Without it they fall back to env chrome.
export const createFaceMaterial = ({fx = null, ...options} = {}) => {
  let opts = {...PRESETS[options.preset || 'liquidChrome'], ...options}
  const optsRef = () => opts

  const uniforms = {
    uFaceTime: {value: 0},
    uFaceSize: {value: 1},
    uWarp: {value: 0}, uWarpScale: {value: 1}, uWarpSpeed: {value: 0},
    uWobble: {value: 0}, uWobbleScale: {value: 6},
    uHasMask: {value: 0}, uMask: {value: null}, uMaskMode: {value: 0}, uMaskEdge: {value: 0.04}, uMaskNoise: {value: 0.05},
    uColorB: {value: new THREE.Color()}, uRoughnessB: {value: 0}, uCamReflectB: {value: 0},
    uCamReflect: {value: 0}, uCamWarp: {value: 0.1}, uCamFringe: {value: 0}, uCamBlur: {value: 0}, uCamGamma: {value: 1}, uDripGloss: {value: 0.35},
    uCamTint: {value: new THREE.Color(1, 1, 1)}, uCamSat: {value: 1}, uCamContrast: {value: 1}, uCamGain: {value: 1},
    uRamp0: {value: new THREE.Color()}, uRamp1: {value: new THREE.Color()}, uRamp2: {value: new THREE.Color()}, uRampMix: {value: 0}, uAutoExposure: {value: 0},
    uSpecBoost: {value: 0.5},
    uCamEnv: {value: 0}, uEnvLift: {value: 0}, uCamEnvOuter: {value: 0}, uCamEnvSpread: {value: 0.6}, uCamEnvGain: {value: 1}, uAdditive: {value: 0}, uCamEnvSat: {value: 1},
    uRain: {value: 0}, uRainSpeed: {value: 1}, uRainSize: {value: 0.14}, uDropRefract: {value: 0.02},
    uDefinition: {value: 0}, uBands: {value: 0}, uCamBase: {value: 0.9}, uCamFres: {value: 0.5}, uSheen: {value: 0}, uRimIri: {value: 0}, uEdgeFade: {value: 0.6},
    uDrips: {value: 0}, uDripOffset: {value: 0}, uDroplets: {value: 0}, uDropletSize: {value: 0.2},
  }

  let renderer = null
  let scene = null
  let material = null
  let rain = null
  let geometry = null
  const faces = new Map()
  const envCache = {}
  const t0 = performance.now()
  let last = t0

  // Per-layer looks: each delayed layer can have its own material (liquid chrome: a red
  // chrome layer and a clear glass shell). Time and face size stay shared with the front.
  const SHARED = ['uFaceTime', 'uFaceSize', 'uDripOffset', 'uMask', 'uHasMask']
  let layerMats = []
  const layerOpts = i => ({...opts, ...((opts.layerLooks || [])[i - 1] || {})})
  const layerUniforms = () => Object.fromEntries(Object.entries(uniforms).map(([k, v]) =>
    [k, SHARED.includes(k) ? v : {value: v.value && v.value.clone ? v.value.clone() : v.value}]))
  const applyLayerUniforms = () => layerMats.forEach(({u}, k) => applyUniforms(u, layerOpts(k + 1)))

  const applyUniforms = (u = uniforms, opts = optsRef()) => {
    u.uWarp.value = opts.warp || 0
    u.uWarpScale.value = opts.warpScale || 1
    u.uWarpSpeed.value = opts.warpSpeed || 0
    u.uWobble.value = opts.normalWobble || 0
    u.uWobbleScale.value = opts.wobbleScale || 6
    u.uMaskMode.value = opts.maskMode === 'twoTone' ? 1 : 0
    u.uMaskEdge.value = opts.maskEdge ?? 0.04
    u.uMaskNoise.value = opts.maskNoise ?? 0.05
    u.uColorB.value = vec3(opts.colorB || opts.color)
    u.uRoughnessB.value = opts.roughnessB ?? opts.roughness
    u.uCamReflectB.value = opts.camReflectB ?? 1
    u.uCamReflect.value = fx ? (opts.camReflect || 0) : 0
    u.uCamWarp.value = opts.camWarp ?? 0.1
    u.uCamFringe.value = opts.camFringe || 0
    u.uCamBlur.value = opts.camBlur || 0
    u.uCamGamma.value = opts.camGamma ?? 1
    u.uDripGloss.value = opts.dripGloss ?? 0.35
    u.uCamTint.value = vec3(opts.camTint || '#ffffff')
    u.uCamSat.value = opts.camSaturation ?? 1
    u.uCamContrast.value = opts.camContrast ?? 1
    u.uCamGain.value = opts.camGain ?? 1
    u.uSpecBoost.value = opts.specBoost ?? 0.5
    u.uCamEnv.value = fx ? (opts.camEnv ?? 1) : 0
    u.uCamEnvSpread.value = opts.camEnvSpread ?? 0.6
    u.uCamEnvOuter.value = opts.camEnvOuter || 0
    u.uEnvLift.value = opts.envLift || 0
    u.uCamEnvGain.value = opts.camEnvGain ?? 1
    u.uCamEnvSat.value = opts.camEnvSaturation ?? 1
    u.uRain.value = opts.rain || 0
    u.uRainSpeed.value = opts.rainSpeed ?? 1
    u.uRainSize.value = opts.rainSize ?? 0.14
    u.uDropRefract.value = opts.dropRefract ?? 0.02
    u.uDefinition.value = opts.definition || 0
    u.uBands.value = opts.bands || 0
    u.uCamBase.value = opts.camBase ?? 0.9
    u.uCamFres.value = opts.camFresnel ?? 0.5
    u.uSheen.value = opts.sheen || 0
    u.uAdditive.value = opts.blend === 'additive' ? 1 : 0
    const ramp = opts.camRamp || ['#000000', '#808080', '#ffffff']
    // Ramp stops are applied to sRGB camera values, so keep them in sRGB.
    const srgb = hex => new THREE.Color().setStyle(hex, THREE.SRGBColorSpace).convertLinearToSRGB()
    u.uRamp0.value = srgb(ramp[0])
    u.uRamp1.value = srgb(ramp[1])
    u.uRamp2.value = srgb(ramp[2])
    u.uRampMix.value = opts.camRamp ? (opts.camRampMix ?? 1) : 0
    u.uAutoExposure.value = opts.autoExposure || 0
    u.uRimIri.value = opts.rimIridescence || 0
    u.uEdgeFade.value = opts.edgeFade ?? 0.6
    u.uDrips.value = opts.drips ? 1 : 0
    u.uDroplets.value = opts.droplets || 0
    u.uDropletSize.value = opts.dropletSize || 0.2
  }

  const applyOptions = async () => {
    applyUniforms()
    const mask = await loadMask(opts.mask, opts.maskSeed)
    uniforms.uMask.value = mask
    uniforms.uHasMask.value = mask ? 1 : 0

    if (material && (!rain || material !== rain.material)) material.dispose()
    if (opts.rainSim && fx) {
      // Rain: the face only shows the water on it (see rain-sim.js).
      rain = rain || createRainSim({scene, fx})
      material = rain.material
    } else {
      material = buildMaterial(opts, uniforms, fx)
    }
    const envKey = opts.env
    if (!envCache[envKey]) envCache[envKey] = createEnvironment(renderer, envKey)
    material.envMap = await envCache[envKey]
    material.envMapIntensity = opts.envIntensity ?? 1
    // Layer materials.
    layerMats.forEach(({m}) => m.dispose())
    layerMats = []
    const looks = opts.rainSim ? [] : (opts.layerLooks || [])
    for (let i = 1; i < Math.round(opts.layers || 1); i++) {
      if (!looks[i - 1]) {
        layerMats.push({m: material, u: uniforms, shared: true})
        continue
      }
      const lo = layerOpts(i)
      const u = layerUniforms()
      applyUniforms(u, lo)
      const m = buildMaterial(lo, u, fx)
      if (!envCache[lo.env]) envCache[lo.env] = createEnvironment(renderer, lo.env)
      m.envMap = await envCache[lo.env]
      m.envMapIntensity = lo.envIntensity ?? 1
      layerMats.push({m, u})
    }
    faces.forEach((entry) => {
      entry.mesh.material = material
      entry.layers.forEach((L, k) => { L.mesh.material = layerMat(k + 1) })
    })
  }
  const layerMat = i => (layerMats[i - 1] ? layerMats[i - 1].m : material)

  // Delayed layers (liquid chrome): extra copies of the face mesh that chase the real face
  // with exponential smoothing. Each layer eases towards the head's current pose and
  // expression with its own time constant (2nd: layerDelay, 3rd: 2 x layerDelay, ...), so
  // the further back a layer sits, the more it lags. Holding still they settle inside each
  // other; moving makes them trail and catch up smoothly.
  const makeLayer = (renderOrder) => {
    const anchor = new THREE.Group()
    const g = geometry.clone()
    const mesh = new THREE.Mesh(g, material)
    mesh.frustumCulled = false
    mesh.renderOrder = renderOrder
    anchor.add(mesh)
    anchor.visible = false
    scene.add(anchor)
    return {anchor, mesh, geometry: g, primed: false}
  }

  const syncLayers = (entry) => {
    const want = Math.max(0, Math.round((opts.layers || 1) - 1))
    while (entry.layers.length < want) {
      const L = makeLayer(-1 - entry.layers.length)
      L.mesh.material = layerMat(entry.layers.length + 1)
      entry.layers.push(L)
    }
    while (entry.layers.length > want) {
      const L = entry.layers.pop()
      scene.remove(L.anchor)
      L.geometry.dispose()
    }
  }

  const ensureFace = (id) => {
    if (faces.has(id)) return faces.get(id)
    const entry = {...makeLayer(0), layers: [], forward: 1}
    faces.set(id, entry)
    return entry
  }

  // Ease layer L towards the real face by k (0 = stay, 1 = snap).
  const follow = (entry, L, k) => {
    const src = entry.geometry.attributes
    const dst = L.geometry.attributes
    if (!L.primed) {
      k = 1
      L.primed = true
    }
    L.anchor.position.lerp(entry.anchor.position, k)
    L.anchor.quaternion.slerp(entry.anchor.quaternion, k)
    L.anchor.scale.lerp(entry.anchor.scale, k)
    const sp = src.position.array, dp = dst.position.array
    const sn = src.normal.array, dn = dst.normal.array
    for (let i = 0; i < dp.length; i++) {
      dp[i] += (sp[i] - dp[i]) * k
      dn[i] += (sn[i] - dn[i]) * k
    }
    dst.position.needsUpdate = true
    dst.normal.needsUpdate = true
  }

  const updateLayers = (dt) => {
    faces.forEach((entry) => {
      syncLayers(entry)
      const size = uniforms.uFaceSize.value
      entry.layers.forEach((L, idx) => {
        const i = idx + 1
        if (!entry.anchor.visible) {
          L.anchor.visible = false
          L.primed = false
          return
        }
        // Frame-rate independent exponential smoothing: time constant grows with depth.
        const tau = Math.max(1e-3, ((opts.layerLooks || [])[idx] || {}).delay ?? (opts.layerDelay ?? 0.09) * i)
        follow(entry, L, 1 - Math.exp(-dt / tau))
        // Each layer sits a little further back and slightly larger, so its rim shows.
        const look = (opts.layerLooks || [])[idx] || {}
        L.mesh.position.set(0, 0, -entry.forward * (look.depth ?? (opts.layerDepth ?? 0.04) * i) * size)
        L.mesh.scale.setScalar(look.scale ?? 1 + (opts.layerScale ?? 0.015) * i)
        L.anchor.visible = true
      })
    })
  }

  // Rain falling off the face: drops gather at the chin, jaw, nose tip and lips and fall.
  let falling = null
  let fallTimer = 0
  const dripTotal = DRIP_POINTS.reduce((a, [, w]) => a + w, 0)
  const pickDripPoint = () => {
    let r = Math.random() * dripTotal
    for (const [idx, w] of DRIP_POINTS) if ((r -= w) <= 0) return idx
    return 152
  }
  const _v = new THREE.Vector3()
  const _n = new THREE.Vector3()
  const updateFalling = (dt) => {
    const rate = opts.fallingDrops || 0
    if (!falling) {
      if (!rate || !scene) return
      falling = createFallingDrops({scene, fx})
    }
    const entry = [...faces.values()].find(f => f.anchor.visible)
    const width = uniforms.uFaceSize.value * (entry ? entry.anchor.scale.x : 1)
    if (entry && rate > 0) {
      fallTimer += dt * rate
      const pos = entry.geometry.attributes.position.array
      const nor = entry.geometry.attributes.normal.array
      while (fallTimer >= 1) {
        fallTimer -= 1
        const i = pickDripPoint()
        _v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
        _n.set(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]).normalize()
        // Sit just off the skin, a touch below the point, then into world space.
        const size = width * (opts.fallingSize ?? 0.025) * (0.6 + Math.random() * 0.8)
        _v.addScaledVector(_n, size / entry.anchor.scale.x)
        entry.mesh.localToWorld(_v)
        falling.spawn(_v, size)
      }
    }
    falling.update(dt, {
      gravity: width * (opts.fallingGravity ?? 9),   // in face widths per second squared
      down: _n.set(0, -1, 0),
      refract: opts.dropRefract ?? 0.03,
    })
  }

  const show = ({detail}) => {
    if (!geometry || !material) return
    const entry = ensureFace(detail.id)
    const {anchor, geometry: g} = entry
    const {position, rotation, scale, scaledWidth} = detail.transform
    anchor.position.set(position.x, position.y, position.z)
    anchor.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
    anchor.scale.setScalar(scale)
    // Face width in the mesh's own units (cheek to cheek: points 234-454), so warp
    // amounts mean the same thing at any distance.
    const a = detail.vertices[234]
    const b = detail.vertices[454]
    uniforms.uFaceSize.value = a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : (scaledWidth || 1)
    // Which way the face points in its own space (nose tip vs cheeks), for pushing layers back.
    const nose = detail.vertices[1]
    if (nose && a && b) entry.forward = nose.z > (a.z + b.z) / 2 ? 1 : -1

    const pos = g.attributes.position.array
    const nor = g.attributes.normal.array
    detail.vertices.forEach((v, i) => {
      pos[i * 3] = v.x
      pos[i * 3 + 1] = v.y
      pos[i * 3 + 2] = v.z
    })
    detail.normals.forEach((n, i) => {
      nor[i * 3] = n.x
      nor[i * 3 + 1] = n.y
      nor[i * 3 + 2] = n.z
    })
    g.attributes.position.needsUpdate = true
    g.attributes.normal.needsUpdate = true
    anchor.visible = true

  }

  const hide = ({detail}) => {
    const f = faces.get(detail.id)
    if (!f) return
    f.anchor.visible = false
    f.layers.forEach(L => {
      L.anchor.visible = false
      L.primed = false
    })
  }

  const pipelineModule = () => ({
    name: 'pak-face-material',
    onStart: () => {
      const xr = XR8.Threejs.xrScene()
      renderer = xr.renderer
      scene = xr.scene
      scene.add(new THREE.AmbientLight(0xffffff, 0.4))
      const key = new THREE.DirectionalLight(0xffffff, 1.2)
      key.position.set(0.5, 1, 1)
      scene.add(key)
      applyOptions()
    },
    onUpdate: () => {
      const now = performance.now()
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      uniforms.uFaceTime.value = (now - t0) / 1000
      uniforms.uDripOffset.value += dt * (opts.dripSpeed || 0)
      updateLayers(dt)
      updateFalling(dt)
      if (rain) {
        faces.forEach((f) => { if (f.occluder) f.occluder.visible = !!opts.rainSim })
        if (opts.rainSim) {
          const entry = [...faces.values()].find(f => f.anchor.visible)
          rain.update(dt, entry, uniforms.uFaceSize.value, {
            rate: opts.rainRate ?? 45, dropSize: opts.rainDropSize ?? 0.012, fallSpeed: opts.rainFallSpeed ?? 7,
            beadSize: opts.beadSize ?? 0.009, runChance: opts.runChance ?? 0.45, runSpeed: opts.runSpeed ?? 0.12,
            maxBeads: opts.maxBeads ?? 400, maxRunners: opts.maxRunners ?? 30, startBeads: opts.startBeads ?? 120,
            dry: opts.dry ?? 0.15, refract: opts.dropRefract ?? 0.03, gloss: opts.gloss ?? 1,
          })
        }
      }
    },
    listeners: [
      {event: 'facecontroller.faceloading', process: ({detail}) => { geometry = buildGeometry(detail, {eyeHoles: opts.eyeHoles !== false}) }},
      {event: 'facecontroller.facescanning', process: ({detail}) => { if (!geometry) geometry = buildGeometry(detail, {eyeHoles: opts.eyeHoles !== false}) }},
      {event: 'facecontroller.facefound', process: show},
      {event: 'facecontroller.faceupdated', process: show},
      {event: 'facecontroller.facelost', process: hide},
    ],
  })

  // Options that only change uniforms can update live without rebuilding the material.
  const REBUILD = ['preset', 'env', 'envIntensity', 'mask', 'maskSeed', 'blend', 'color', 'metalness', 'ior',
    'roughness', 'clearcoat', 'clearcoatRoughness', 'iridescence', 'iridescenceIOR', 'iridescenceThickness', 'opacity', 'layers', 'layerLooks']

  return {
    pipelineModule,
    set: (changes) => {
      opts = {...opts, ...changes}
      if (!renderer) return null
      if (Object.keys(changes).some(k => REBUILD.includes(k))) return applyOptions()
      applyUniforms()
      applyLayerUniforms()
      return null
    },
    setPreset: (name, overrides = {}) => {
      opts = {...PRESETS[name], ...overrides}
      return renderer ? applyOptions() : null
    },
    get options() { return {...opts} },
    presets: Object.keys(PRESETS).filter(k => k !== 'chromePatches' && k !== 'wetGlaze'),
  }
}

export {PRESETS as FACE_PRESETS}

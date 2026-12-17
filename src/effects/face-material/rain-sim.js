// Rain on the face, simulated.
//
// Raindrops fall through the scene from above the head. The face mesh is an invisible
// occluder, so drops that pass behind the head are hidden. Drops that reach the face land
// on it: some stay as small beads, the rest run down the skin leaving wet trails, merge
// with beads they cross, and drip off the chin and jaw, falling away under gravity.
//
// What is drawn on the face is only the water: a wetness map in face-template space
// (trails + beads) rendered as clear water over the live camera (each bead is a small
// lens, trails darken and gloss the skin). Everywhere else the face mesh is invisible.

import * as THREE from 'three'
import {CAMERA_HEADER} from '../../shaders/common.js'
import {createFallingDrops} from './falling-drops.js'

const SIZE = 256

const WET_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const WET_FRAG = /* glsl */`
${CAMERA_HEADER}
uniform sampler2D uWet;
uniform float uTexel;
uniform float uRefract;
uniform float uBump;
uniform float uGloss;
varying vec2 vUv;
float wet(vec2 uv) { return texture2D(uWet, uv).r; }
void main() {
  float w = wet(vUv);
  if (w < 0.02) discard;
  float dx = wet(vUv + vec2(uTexel, 0.0)) - wet(vUv - vec2(uTexel, 0.0));
  float dy = wet(vUv + vec2(0.0, uTexel)) - wet(vUv - vec2(0.0, uTexel));
  vec3 n = normalize(vec3(-dx * uBump, -dy * uBump, 1.0));
  float bead = smoothstep(0.45, 0.8, w);          // beads and running heads; trails stay below
  vec2 suv = gl_FragCoord.xy / uResolution;
  // Water is a lens: the skin under a bead shows slightly magnified.
  vec3 col = sampleCamera(clamp(suv - n.xy * uRefract * bead, 0.0, 1.0)).rgb;
  float slope = clamp(length(n.xy) * 1.4, 0.0, 1.0);
  col *= 1.0 - 0.3 * slope * bead;                 // soft dark rim on beads
  vec3 L = normalize(vec3(-0.35, 0.75, 0.55));
  float spec = pow(clamp(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 30.0);
  // Wet skin: a soft sheen along trails, bright pin highlights on beads.
  float trailM = smoothstep(0.03, 0.25, w) * (1.0 - bead);
  // Trails: wet streaks catch the light; beads: bright pin highlight and a glint on the rim.
  col = mix(col, col * 1.18 + 0.06, trailM * 0.8);
  col += spec * uGloss * (0.5 + 1.2 * bead);
  col += bead * pow(1.0 - n.z, 2.0) * 0.6 * uGloss;
  float alpha = max(trailM * 0.85, bead);
  gl_FragColor = vec4(col, alpha);
}
`

export const createRainSim = ({scene, fx}) => {
  // Wetness: trails persist and dry slowly; beads and running heads are drawn on top each frame.
  const trail = document.createElement('canvas')
  trail.width = trail.height = SIZE
  const tctx = trail.getContext('2d')
  tctx.fillStyle = '#000'
  tctx.fillRect(0, 0, SIZE, SIZE)
  const wetCanvas = document.createElement('canvas')
  wetCanvas.width = wetCanvas.height = SIZE
  const wctx = wetCanvas.getContext('2d')
  const wetTexture = new THREE.CanvasTexture(wetCanvas)
  wetTexture.minFilter = THREE.LinearFilter
  wetTexture.generateMipmaps = false

  const material = new THREE.ShaderMaterial({
    vertexShader: WET_VERT,
    fragmentShader: WET_FRAG,
    uniforms: {...fx.uniforms, uWet: {value: wetTexture}, uTexel: {value: 2 / SIZE},
      uRefract: {value: 0.03}, uBump: {value: 5}, uGloss: {value: 1}},
    transparent: true,
    depthWrite: false,
  })
  const occluderMaterial = new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: true})
  const falling = createFallingDrops({scene, fx})

  const beads = []
  const runners = []
  let spawnAcc = 0
  let prefilled = false
  const tmp = new THREE.Vector3()
  const down = new THREE.Vector3(0, -1, 0)
  const q = new THREE.Quaternion()

  const dot = (ctx, u, v, r, a) => {
    const x = u * SIZE
    const y = (1 - v) * SIZE
    const rr = Math.max(0.6, r * SIZE)
    const g = ctx.createRadialGradient(x, y, 0, x, y, rr)
    // Dome profile, so the height map gives each bead a round lens.
    g.addColorStop(0, `rgba(255,255,255,${a})`)
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.8})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, rr, 0, Math.PI * 2)
    ctx.fill()
  }

  const ensureOccluder = (entry) => {
    if (entry.occluder) return
    entry.occluder = new THREE.Mesh(entry.geometry, occluderMaterial)
    entry.occluder.renderOrder = -10
    entry.occluder.frustumCulled = false
    entry.mesh.add(entry.occluder)
  }

  // Nearest mesh vertex to a point in the face's own space (xy) or in template space (uv).
  const nearestXY = (pos, x, y) => {
    let best = -1
    let bd = Infinity
    for (let i = 0; i < pos.length / 3; i++) {
      const dx = pos[i * 3] - x
      const dy = pos[i * 3 + 1] - y
      const d = dx * dx + dy * dy
      if (d < bd) {
        bd = d
        best = i
      }
    }
    return [best, bd]
  }
  const nearestUV = (uvs, u, v) => {
    let best = -1
    let bd = Infinity
    for (let i = 0; i < uvs.length / 2; i++) {
      const du = uvs[i * 2] - u
      const dv = uvs[i * 2 + 1] - v
      const d = du * du + dv * dv
      if (d < bd) {
        bd = d
        best = i
      }
    }
    return [best, bd]
  }

  const update = (dt, entry, faceSize, o) => {
    const visible = entry && entry.anchor.visible
    const width = visible ? faceSize * entry.anchor.scale.x : 0

    if (visible) {
      ensureOccluder(entry)
      const geo = entry.geometry
      const pos = geo.attributes.position.array
      const uvs = geo.attributes.uv.array
      const edge = geo.attributes.aEdge.array

      // A light scatter of beads from the start, so the face reads as wet at once.
      if (!prefilled) {
        prefilled = true
        for (let k = 0; k < o.startBeads; k++) {
          const i = Math.floor(Math.random() * (uvs.length / 2))
          if (edge[i] < 0.5) continue
          beads.push({u: uvs[i * 2] + (Math.random() - 0.5) * 0.03, v: uvs[i * 2 + 1] + (Math.random() - 0.5) * 0.03,
            r: o.beadSize * (0.4 + Math.random()), life: 6 + Math.random() * 10})
        }
      }

      // Rain: spawn above the head, spread around it, some in front and some behind.
      spawnAcc += dt * o.rate
      const head = entry.anchor.getWorldPosition(tmp).clone()
      while (spawnAcc >= 1) {
        spawnAcc -= 1
        const p = new THREE.Vector3(
          head.x + (Math.random() - 0.5) * width * 3,
          head.y + width * (1.1 + Math.random() * 0.8),
          head.z + (Math.random() - 0.35) * width * 1.2)
        falling.spawn(p, width * o.dropSize * (0.7 + Math.random() * 0.6),
          {hang: 0, v: new THREE.Vector3(0, -width * o.fallSpeed, 0), life: 2})
      }

      // Gravity in template space follows head roll: down the face, not down the screen.
      q.copy(entry.anchor.quaternion).invert()
      tmp.copy(down).applyQuaternion(q)
      const gl = Math.hypot(tmp.x, tmp.y) || 1
      const gu = tmp.x / gl
      const gv = tmp.y / gl

      // Runners: slide down with small stops, merge with beads, drip off the lower edge.
      tctx.globalCompositeOperation = 'lighten'
      for (let k = runners.length - 1; k >= 0; k--) {
        const r = runners[k]
        r.stop -= dt
        if (r.stop <= 0) {
          const step = r.speed * dt
          r.u += gu * step + Math.sin(r.phase += dt * 7) * 0.02 * step
          r.v += gv * step
          if (Math.random() < dt * 0.8) r.stop = 0.1 + Math.random() * 0.5
        }
        dot(tctx, r.u, r.v, r.r * 0.5, 0.3)
        for (let b = beads.length - 1; b >= 0; b--) {
          const bd = beads[b]
          if (Math.hypot(bd.u - r.u, bd.v - r.v) < r.r + bd.r) {
            r.r = Math.min(o.beadSize * 3.5, Math.hypot(r.r, bd.r))
            r.speed *= 1.08
            beads.splice(b, 1)
          }
        }
        const [i, d2] = nearestUV(uvs, r.u, r.v)
        const below = r.v < uvs[i * 2 + 1] - 0.005
        const offFace = edge[i] === 0 && uvs[i * 2 + 1] < 0.5 && (below || d2 > 0.0009)
        if (offFace || r.v < -0.05 || r.v > 1.05 || r.u < -0.05 || r.u > 1.05) {
          if (offFace) {
            tmp.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
            entry.mesh.localToWorld(tmp)
            falling.spawn(tmp, width * o.dropSize * 1.3, {hang: 0.08 + Math.random() * 0.2})
          }
          runners.splice(k, 1)
        }
      }

      // Beads slowly evaporate.
      for (let b = beads.length - 1; b >= 0; b--) {
        beads[b].life -= dt
        if (beads[b].life <= 0) beads.splice(b, 1)
      }

      // Rain hits: a falling drop that reaches the face lands on it.
      const forward = entry.forward || 1
      const local = new THREE.Vector3()
      falling.update(dt, {
        gravity: width * 2,
        down,
        refract: o.refract,
        collide: (d) => {
          if (d.hang > 0) return false            // drops leaving the chin do not land again
          local.copy(d.p)
          entry.mesh.worldToLocal(local)
          const [i, d2] = nearestXY(pos, local.x, local.y)
          if (d2 > (faceSize * 0.04) ** 2) return false
          const depth = (pos[i * 3 + 2] - local.z) * forward
          if (depth < 0 || depth > faceSize * 0.3) return false   // in front, or passing behind
          const u = uvs[i * 2]
          const v = uvs[i * 2 + 1]
          const size = o.beadSize * (0.5 + Math.random())
          if (Math.random() < o.runChance && beads.length + runners.length > 0) {
            runners.push({u, v, r: size * 1.3, speed: o.runSpeed * (0.6 + Math.random() * 0.8), stop: Math.random() * 0.3, phase: Math.random() * 6})
          } else {
            beads.push({u, v, r: size, life: 6 + Math.random() * 10})
          }
          if (beads.length > o.maxBeads) beads.shift()
          if (runners.length > o.maxRunners) runners.shift()
          return true
        },
      })
    } else {
      falling.update(dt, {gravity: 0, down, refract: o.refract})
    }

    // Trails dry slowly.
    tctx.globalCompositeOperation = 'source-over'
    tctx.fillStyle = `rgba(0,0,0,${Math.min(1, dt * o.dry)})`
    tctx.fillRect(0, 0, SIZE, SIZE)

    // Wetness map = trails + beads + running heads.
    wctx.globalCompositeOperation = 'source-over'
    wctx.drawImage(trail, 0, 0)
    wctx.globalCompositeOperation = 'lighten'
    beads.forEach(b => dot(wctx, b.u, b.v, b.r, Math.min(1, b.life)))
    runners.forEach(r => dot(wctx, r.u, r.v, r.r, 1))
    wetTexture.needsUpdate = true

    material.uniforms.uRefract.value = o.refract
    material.uniforms.uGloss.value = o.gloss
  }

  const clear = () => {
    beads.length = 0
    runners.length = 0
    prefilled = false
    tctx.fillStyle = '#000'
    tctx.fillRect(0, 0, SIZE, SIZE)
    falling.clear()
  }

  return {material, update, clear}
}

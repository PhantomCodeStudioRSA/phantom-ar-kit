// Falling water drops for the rain face look: drops gather at the chin, jaw, nose tip and
// lips, swell, let go and fall with gravity, stretching as they speed up. Each drop is a
// small lens: it shows the live camera behind it bent and flipped, with a dark rim and a
// bright highlight, so it reads as clear water rather than a white dot.

import * as THREE from 'three'
import {CAMERA_HEADER} from '../../shaders/common.js'

const MAX = 160

// Where drops gather (MediaPipe / 8th Wall face mesh indices), with weights.
// Chin and nose tip drip the most, the jaw line and lower lip less.
export const DRIP_POINTS = [
  [152, 6], [148, 3], [377, 3], [176, 2], [400, 2], [1, 3], [17, 2], [14, 1],
  [149, 1], [378, 1], [150, 1], [379, 1], [136, 1], [365, 1], [172, 1], [397, 1],
]

const VERT = /* glsl */`
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = /* glsl */`
${CAMERA_HEADER}
uniform float uRefract;
uniform float uHasCamera;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 n = normalize(vN);
  vec2 suv = gl_FragCoord.xy / uResolution;
  // A water drop is a tiny lens: the scene behind it shows magnified and upside down.
  vec3 col = uHasCamera > 0.5 ? sampleCamera(clamp(suv - n.xy * uRefract, 0.0, 1.0)).rgb : vec3(0.75, 0.8, 0.85);
  float facing = clamp(dot(n, vV), 0.0, 1.0);
  col *= mix(0.75, 1.15, smoothstep(0.0, 0.6, facing));            // soft rim
  vec3 L = normalize(vec3(-0.4, 0.8, 0.6));
  float spec = pow(clamp(dot(reflect(-L, n), vV), 0.0, 1.0), 60.0);
  col += spec * 1.2 + pow(1.0 - facing, 2.0) * 0.35;               // highlight and edge glint
  gl_FragColor = vec4(col, smoothstep(0.0, 0.15, facing) * 0.8 + 0.1);
}
`

export const createFallingDrops = ({scene, fx = null}) => {
  const geo = new THREE.SphereGeometry(1, 14, 10)
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {...(fx ? fx.uniforms : {
      tCamera: {value: null}, uCrop: {value: new THREE.Vector4(0, 0, 1, 1)}, uMirror: {value: 0},
      uFlipY: {value: 1}, uResolution: {value: new THREE.Vector2(1, 1)}, uTime: {value: 0},
    }), uRefract: {value: 0.05}, uHasCamera: {value: fx ? 1 : 0}},
    transparent: true,
    depthWrite: false,
  })
  const mesh = new THREE.InstancedMesh(geo, mat, MAX)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  mesh.count = 0
  scene.add(mesh)

  const drops = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s = new THREE.Vector3()

  return {
    // pos: world position, size: radius in world units, down: unit gravity direction (world)
    // hang: seconds the drop swells in place before it falls; v: starting velocity
    spawn: (pos, size, {hang = 0.25 + Math.random() * 0.35, v = null, life = 1.6} = {}) => {
      if (drops.length >= MAX) drops.shift()
      const d = {p: pos.clone(), v: v ? v.clone() : new THREE.Vector3(), age: 0, size, hang, life}
      drops.push(d)
      return d
    },
    // collide(drop) returns true when the drop hit something and should disappear.
    update: (dt, {gravity, down, refract, collide = null}) => {
      mat.uniforms.uRefract.value = refract
      let n = 0
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i]
        d.age += dt
        if (d.age > d.hang + d.life || (collide && d.age > d.hang && collide(d))) {
          drops.splice(i, 1)
          continue
        }
        if (d.age >= d.hang) {
          d.v.addScaledVector(down, gravity * dt)
          d.p.addScaledVector(d.v, dt)
        }
      }
      drops.forEach((d) => {
        const speed = d.v.length()
        const grow = d.hang > 0 && d.age < d.hang ? 0.35 + 0.65 * (d.age / d.hang) : 1
        const r = d.size * grow
        // Stretch along the fall: a teardrop streak when fast.
        const stretch = 1 + Math.min(2.5, speed / (d.size * 25))
        q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), speed > 1e-6 ? d.v.clone().normalize().negate() : new THREE.Vector3(0, 1, 0))
        s.set(r / Math.sqrt(stretch), r * stretch, r / Math.sqrt(stretch))
        m.compose(d.p, q, s)
        mesh.setMatrixAt(n++, m)
      })
      mesh.count = n
      mesh.visible = n > 0
      mesh.instanceMatrix.needsUpdate = true
    },
    clear: () => {
      drops.length = 0
      mesh.count = 0
    },
  }
}

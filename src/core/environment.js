// Reflection environments for chrome and glossy materials.
//
//   'studio' - neutral softbox room (three.js RoomEnvironment)
//   'brand'  - gradient dome with light panels in the brand palette; gives coloured chrome
//   'sky'    - pale blue sky dome with white panels; an outdoor mirror look
//   url      - your own equirectangular .jpg/.png/.hdr (best for a signature client look)

import * as THREE from 'three'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {HDRLoader} from 'three/examples/jsm/loaders/HDRLoader.js'
import {getBrand} from './brand.js'

const SKY = ['#d9dde3', '#8fbff0', '#ffffff', '#cfe6ff']

const brandScene = (palette) => {
  const scene = new THREE.Scene()
  const [c0, c1, c2, c3] = palette.map(c => new THREE.Color(c))

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {top: {value: c3}, mid: {value: c1}, bottom: {value: c0}},
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
        void main(){
          float h = normalize(vP).y;
          vec3 c = h > 0.0 ? mix(mid, top, h) : mix(mid, bottom, -h);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  )
  scene.add(dome)

  // Bright panels create the sharp highlights that make chrome read as chrome.
  const panel = (color, intensity, pos, size) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size[0], size[1]),
      new THREE.MeshBasicMaterial({color: color.clone().multiplyScalar(intensity), side: THREE.DoubleSide})
    )
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    scene.add(m)
  }
  panel(new THREE.Color('#ffffff'), 6, [0, 6, 3], [6, 2])
  panel(c2, 4, [-6, 1, 2], [2, 6])
  panel(c3, 3, [6, 2, -1], [2, 5])
  panel(c1, 3, [0, -4, 5], [8, 1])
  return scene
}

// `source` may also be an array of 4 colours [bottom, mid, panel, top] for a custom chrome dome.
export const createEnvironment = async (renderer, source = 'studio') => {
  renderer.resetState()   // 8th Wall shares this GL context; resync three's cache first
  const pmrem = new THREE.PMREMGenerator(renderer)
  let env
  if (source === 'studio') {
    env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  } else if (source === 'brand') {
    env = pmrem.fromScene(brandScene(getBrand().palette), 0.02).texture
  } else if (Array.isArray(source)) {
    env = pmrem.fromScene(brandScene(source), 0.02).texture
  } else if (source === 'sky') {
    env = pmrem.fromScene(brandScene(SKY), 0.02).texture
  } else {
    const isHdr = /\.hdr($|\?)/i.test(source)
    const tex = await (isHdr ? new HDRLoader() : new THREE.TextureLoader()).loadAsync(source)
    tex.mapping = THREE.EquirectangularReflectionMapping
    if (!isHdr) tex.colorSpace = THREE.SRGBColorSpace
    renderer.resetState()
    env = pmrem.fromEquirectangular(tex).texture
    tex.dispose()
  }
  pmrem.dispose()
  // Unbind the PMREM shaders we just deleted, so 8th Wall doesn't restore a deleted program.
  renderer.resetState()
  return env
}

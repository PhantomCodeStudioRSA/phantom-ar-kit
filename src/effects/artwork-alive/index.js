// Artwork Comes Alive component (reference: vonmash x xopherwallace framed bust).
// When the camera finds a print, a 3D piece emerges out of it, cut cleanly by the
// frame so it looks like it is coming through the artwork.
//
// Native 8th Wall Image Targets, no add-ons.
//
//   const art = createArtworkAlive({target: 'my-print', model: '/models/bust.glb'})
//   startExperience({mode: 'image', imageTargets: [targetJson], modules: [art.pipelineModule()]})

import * as THREE from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {DRACOLoader} from 'three/examples/jsm/loaders/DRACOLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {createEnvironment} from '../../core/environment.js'
import {attachGestures} from '../../core/gestures.js'
import {track} from '../../core/analytics.js'
import {hideHint, showHint} from '../../core/ui.js'

// Stand-in sculpture modelled on the reference: a glossy black bust wearing a tall red gele
// (headwrap) with a V-notched top, a tilted gold crown band, a gold finial and earrings.
// Height ~1.3 units with the base at y = 0. Swap in the real .glb via `model`.
const fabricTexture = () => {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#9c2810'
  g.fillRect(0, 0, 256, 256)
  // Curved fold lines, like pleated fabric.
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 256
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '60,10,0' : '255,140,90'},${0.15 + Math.random() * 0.25})`
    g.lineWidth = 2 + Math.random() * 6
    g.beginPath()
    g.moveTo(x, 256)
    g.bezierCurveTo(x + 40 - Math.random() * 80, 170, x + 60 - Math.random() * 120, 90, x + 30 - Math.random() * 60, 0)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export const placeholderBust = () => {
  const group = new THREE.Group()
  const skin = new THREE.MeshStandardMaterial({color: '#060607', roughness: 0.42, metalness: 0, envMapIntensity: 0.25})
  const cloth = new THREE.MeshStandardMaterial({color: '#ffffff', map: fabricTexture(), roughness: 0.75, side: THREE.DoubleSide})
  const gold = new THREE.MeshStandardMaterial({color: '#d9a62e', metalness: 1, roughness: 0.28})

  // Chest and shoulders: the top of a wide, shallow ellipsoid, flat at the base.
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.5, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), skin)
  chest.scale.set(1.15, 0.5, 0.45)
  group.add(chest)

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.24, 40), skin)
  neck.position.y = 0.28
  group.add(neck)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 64, 48), skin)
  head.scale.set(0.92, 1.18, 1.05)
  head.position.y = 0.55
  group.add(head)

  // Gele: a flared, V-notched fan silhouette, extruded and bent back over the head.
  const shape = new THREE.Shape()
  shape.moveTo(-0.2, 0)
  shape.lineTo(-0.3, 0.42)
  shape.lineTo(-0.22, 0.66)
  shape.lineTo(-0.02, 0.5)
  shape.lineTo(0.0, 0.47)
  shape.lineTo(0.08, 0.62)
  shape.lineTo(0.27, 0.58)
  shape.lineTo(0.3, 0.3)
  shape.lineTo(0.2, 0)
  shape.closePath()
  const geleGeo = new THREE.ExtrudeGeometry(shape, {depth: 0.22, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 4, curveSegments: 8})
  geleGeo.translate(0, 0, -0.11)
  const gele = new THREE.Mesh(geleGeo, cloth)
  gele.position.set(0, 0.62, -0.05)
  gele.rotation.x = -0.18
  group.add(gele)

  // Gold crown band: a flattened torus wrapping the forehead, tilted like the reference.
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.024, 20, 96), gold)
  band.scale.set(1, 1, 1.12)
  band.position.set(0, 0.64, 0.01)
  band.rotation.set(Math.PI / 2 - 0.55, 0, 0.1)
  group.add(band)
  const band2 = band.clone()
  band2.position.y = 0.68
  band2.scale.multiplyScalar(1.02)
  group.add(band2)

  // Finial in the V of the gele, and an earring cluster.
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 16), gold)
  finial.position.set(0.02, 1.15, 0.02)
  group.add(finial)
  for (let i = 0; i < 5; i++) {
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), gold)
    bead.position.set(-0.18, 0.5 - i * 0.022, 0.02 + (i % 2) * 0.01)
    group.add(bead)
  }

  return group
}

const loadModel = async (url) => {
  const loader = new GLTFLoader()
  loader.setDRACOLoader(new DRACOLoader())   // three ships the decoder; it is bundled locally
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.loadAsync(url)
  return {object: gltf.scene, animations: gltf.animations}
}

const easeOutBack = (t) => {
  const c = 1.4
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}

export const createArtworkAlive = ({
  target,                 // image target name (from tools/make-target.mjs); null = any target
  model = null,           // .glb URL; null uses the placeholder bust
  scale = 1.3,            // model height as a fraction of the print's height (can exceed the frame)
  offset = [0, -0.32, 0.06], // where the model's base sits on the print (x right, y up, z out), in
                          // print heights from the centre; -0.5 = the bottom edge
  entrance = 'emerge',    // 'emerge' (out of the print), 'rise' (up from the bottom edge), 'none'
  entranceSeconds = 1.6,
  clipToFrame = true,     // hide anything behind the print or below its bottom edge
  env = 'studio',         // reflection environment: 'studio', 'brand' or a URL
  gestures = false,       // let people spin and pinch the model
  keepOnLost = false,     // freeze in place instead of hiding when the print is lost
  onFound = null,
  onLost = null,
} = {}) => {
  const anchor = new THREE.Group()
  const holder = new THREE.Group()     // entrance animation moves this
  anchor.add(holder)
  anchor.visible = false

  const clipBack = new THREE.Plane()
  const clipBottom = new THREE.Plane()
  const planes = clipToFrame ? [clipBack, clipBottom] : []
  let content = null
  let mixer = null
  let size = {w: 1, h: 1}
  let foundAt = -1
  let visible = false
  const clock = new THREE.Timer()

  const fit = (object) => {
    const box = new THREE.Box3().setFromObject(object)
    const dims = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const s = (scale * size.h) / (dims.y || 1)
    object.scale.multiplyScalar(s)
    object.position.sub(center.multiplyScalar(s)).add(new THREE.Vector3(0, (dims.y * s) / 2, 0))
  }

  const applyClipping = (object) => {
    object.traverse((o) => {
      if (!o.isMesh) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      mats.forEach((m) => {
        m.clippingPlanes = planes
        m.clipShadows = true
      })
    })
  }

  // Clipping planes live in world space; rebuild them from the print's pose every frame.
  const updateClipPlanes = () => {
    anchor.updateMatrixWorld()
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(anchor.quaternion)
    clipBack.setFromNormalAndCoplanarPoint(n, anchor.position)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(anchor.quaternion)
    const bottom = new THREE.Vector3(0, -size.h / 2, 0).applyMatrix4(anchor.matrixWorld)
    clipBottom.setFromNormalAndCoplanarPoint(up, bottom)
  }

  const placeContent = () => {
    if (!content) return
    content.position.set(0, 0, 0)
    content.scale.setScalar(1)
    content.rotation.set(0, 0, 0)
    fit(content)
    holder.position.set(offset[0] * size.h, offset[1] * size.h, offset[2] * size.h)
  }

  const onImage = ({detail}, found) => {
    if (target && detail.name !== target) return
    anchor.position.copy(detail.position)
    anchor.quaternion.copy(detail.rotation)
    anchor.scale.setScalar(detail.scale)
    const newSize = {w: detail.scaledWidth || 1, h: detail.scaledHeight || 1}
    if (newSize.h !== size.h) {
      size = newSize
      placeContent()
    }
    if (found && !visible) {
      visible = true
      anchor.visible = true
      foundAt = clock.getElapsed()
      hideHint()
      onFound && onFound(detail)
    }
  }

  const onLostImage = ({detail}) => {
    if (target && detail.name !== target) return
    if (!keepOnLost) {
      anchor.visible = false
      visible = false
      showHint()
    }
    onLost && onLost(detail)
  }

  const animateEntrance = (time) => {
    const base = new THREE.Vector3(offset[0] * size.h, offset[1] * size.h, offset[2] * size.h)
    if (entrance === 'none' || foundAt < 0) {
      holder.position.copy(base)
      return
    }
    const t = Math.min(1, (time - foundAt) / entranceSeconds)
    const k = easeOutBack(t)
    if (entrance === 'emerge') holder.position.set(base.x, base.y, base.z - (1 - k) * size.h * 0.8)
    else if (entrance === 'rise') holder.position.set(base.x, base.y - (1 - k) * size.h, base.z)
  }

  const pipelineModule = () => ({
    name: 'pak-artwork-alive',
    onStart: async ({canvas}) => {
      const {scene, renderer} = XR8.Threejs.xrScene()
      renderer.localClippingEnabled = true
      scene.add(anchor)
      scene.add(new THREE.HemisphereLight(0xfff2e0, 0x302820, 0.7))
      const sun = new THREE.DirectionalLight(0xffe6c8, 1.6)
      sun.position.set(1, 2, 2)
      scene.add(sun)
      scene.environment = await createEnvironment(renderer, env)

      if (model) {
        const loaded = await loadModel(model)
        content = loaded.object
        if (loaded.animations.length) {
          mixer = new THREE.AnimationMixer(content)
          loaded.animations.forEach(clip => mixer.clipAction(clip).play())
        }
      } else {
        content = placeholderBust()
      }
      applyClipping(content)
      holder.add(content)
      placeContent()
      if (gestures) attachGestures(canvas, content)
      track('content_loaded', {model: model || 'placeholder'})
    },
    onUpdate: () => {
      clock.update()
      const dt = clock.getDelta()
      const time = clock.getElapsed()
      if (mixer) mixer.update(dt)
      if (anchor.visible) {
        animateEntrance(time)
        updateClipPlanes()
      }
    },
    listeners: [
      {event: 'reality.imagefound', process: e => onImage(e, true)},
      {event: 'reality.imageupdated', process: e => onImage(e, false)},
      {event: 'reality.imagelost', process: onLostImage},
    ],
  })

  return {
    pipelineModule,
    anchor,
    get content() { return content },
  }
}

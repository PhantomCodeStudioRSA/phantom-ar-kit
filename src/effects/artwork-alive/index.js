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

// Stand-in sculpture so the component works before the real model exists:
// a dark glossy bust with a wrapped headpiece and gold crown band.
export const placeholderBust = () => {
  const group = new THREE.Group()
  const skin = new THREE.MeshPhysicalMaterial({color: '#2a1f1c', roughness: 0.25, metalness: 0.1, clearcoat: 1})
  const cloth = new THREE.MeshStandardMaterial({color: '#c4471f', roughness: 0.6})
  const gold = new THREE.MeshStandardMaterial({color: '#d6a531', metalness: 1, roughness: 0.25})

  // Top cap of a squashed sphere = chest and shoulders.
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.42, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), skin)
  shoulders.scale.set(1, 0.45, 0.5)
  group.add(shoulders)

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.22, 32), skin)
  neck.position.y = 0.1
  group.add(neck)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 48, 32), skin)
  head.scale.set(0.9, 1.15, 1)
  head.position.y = 0.33
  group.add(head)

  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.42, 6, 1, true), cloth)
  wrap.position.set(0, 0.6, -0.04)
  wrap.rotation.x = -0.15
  wrap.material.side = THREE.DoubleSide
  group.add(wrap)

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.025, 16, 64), gold)
  band.position.set(0, 0.43, 0)
  band.rotation.x = Math.PI / 2 - 0.25
  group.add(band)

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
  scale = 0.9,            // model height as a fraction of the print's height
  offset = [0, -0.5, 0.04], // where the model's base sits on the print (x right, y up, z out), in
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
      scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.2))
      const sun = new THREE.DirectionalLight(0xffffff, 1.5)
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

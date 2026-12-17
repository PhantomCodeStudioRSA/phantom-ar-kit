// XR8 simulator: a stand-in for the 8th Wall engine so effects can be previewed and tested
// on a desktop browser with a video file or webcam. Load any demo with ?sim=<video url>
// or ?sim=webcam. It is NOT a tracker:
//   - face mode  : a synthetic face (a gently moving half-sphere) is reported every frame
//   - image mode : the image target is reported as found, 2 m in front of the camera
//   - MediaPipe  : replaced by a rough skin-colour mask and a fake fingertip that moves
//                  across the mirror line (see tools/sim/mediapipe-sim.js)
// Use it to check shaders, layout and tuning; test tracking on a real phone.

import * as THREE from 'three'
import faceMesh8w from './face-mesh-8thwall.json'
import {getSimTracking} from './tracking.js'

const coverCrop = (vw, vh, cw, ch) => {
  const va = vw / vh
  const ca = cw / ch
  let sx = 1
  let sy = 1
  if (va > ca) sx = ca / va
  else sy = va / ca
  return [(1 - sx) / 2, (1 - sy) / 2, sx, sy]
}

// Synthetic face: half-sphere in a 0.5-unit-wide face frame, facing the camera.
const faceGeometry = () => {
  const g = new THREE.SphereGeometry(0.5, 48, 32, 0, Math.PI)  // front half (+z, towards the camera)
  const pos = g.attributes.position
  const nor = g.attributes.normal
  const uv = g.attributes.uv
  const idx = g.index.array
  const vertices = []
  const normals = []
  const uvs = []
  for (let i = 0; i < pos.count; i++) {
    vertices.push({x: pos.getX(i) * 0.8, y: pos.getY(i), z: pos.getZ(i) * 0.6})
    normals.push({x: nor.getX(i), y: nor.getY(i), z: nor.getZ(i)})
    // Map to the face-template layout: u across the face, v = 1 at the forehead.
    uvs.push({u: 1 - uv.getX(i), v: uv.getY(i)})
  }
  const indices = []
  for (let i = 0; i < idx.length; i += 3) indices.push({a: idx[i], b: idx[i + 1], c: idx[i + 2]})
  return {vertices, normals, uvs, indices, pointsPerDetection: pos.count}
}

// Real face: MediaPipe's 468 landmarks drive 8th Wall's own face mesh (same topology),
// so UVs, masks and textures land exactly where they will on a phone.
const realFace = () => {
  const count = faceMesh8w.positions.length / 3
  const uvs = []
  for (let i = 0; i < count; i++) uvs.push({u: faceMesh8w.uvs[i * 2], v: faceMesh8w.uvs[i * 2 + 1]})
  // Same parts 8th Wall returns for FaceController meshGeometry: face, plus eyes and mouth fill.
  const parts = (window.XR8 && window.XR8.__simFaceParts) || ['face']
  const tri = [
    ...faceMesh8w.indices,
    ...(parts.includes('eyes') ? faceMesh8w.eyeIndices : []),
    ...(parts.includes('mouth') ? faceMesh8w.mouthIndices : []),
  ]
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(count * 3)
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  let flip = null
  const indicesFor = f => Array.from({length: tri.length / 3}, (_, i) => (f
    ? {a: tri[i * 3], b: tri[i * 3 + 2], c: tri[i * 3 + 1]}
    : {a: tri[i * 3], b: tri[i * 3 + 1], c: tri[i * 3 + 2]}))

  // Landmarks (video uv, z relative to width) -> camera-space vertices that project back
  // onto the same pixels through the sim's perspective camera.
  const build = (lms, {crop, mirror, camera}) => {
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const aspect = camera.aspect
    const videoWorldWidth = (2 * tanY * aspect) / crop[2]
    const base = 2.0
    for (let i = 0; i < count; i++) {
      const lm = lms[Math.min(i, lms.length - 1)]
      let sx = (lm.x - crop[0]) / crop[2]
      if (mirror) sx = 1 - sx
      const sy = 1 - (lm.y - crop[1]) / crop[3]
      const d = base + lm.z * videoWorldWidth * base
      pos[i * 3] = (sx * 2 - 1) * tanY * aspect * d
      pos[i * 3 + 1] = (sy * 2 - 1) * tanY * d
      pos[i * 3 + 2] = -d
    }
    if (flip === null) {
      // Pick the winding that faces the camera (nose triangle normal must point to +z).
      const v = k => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2])
      const [a, b, c] = [tri[0], tri[1], tri[2]]
      const n = new THREE.Vector3().crossVectors(v(b).sub(v(a)), v(c).sub(v(a)))
      const centre = v(a)
      flip = n.dot(centre) > 0
    }
    geo.setIndex(indicesFor(flip).flatMap(t => [t.a, t.b, t.c]))
    geo.attributes.position.needsUpdate = true
    geo.computeVertexNormals()
    const nor = geo.attributes.normal.array
    const vertices = []
    const normals = []
    for (let i = 0; i < count; i++) {
      vertices.push({x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2]})
      normals.push({x: nor[i * 3], y: nor[i * 3 + 1], z: nor[i * 3 + 2]})
    }
    return {vertices, normals}
  }
  return {count, uvs, indicesFor, build, get flip() { return flip }}
}

export const installXr8Sim = async ({source = 'webcam'} = {}) => {
  const modules = []
  const sim = {mode: 'camera', imageTargets: [], faceConfig: {}}
  let xrScene = null
  let canvasEl = null

  const listenersFor = (name) => modules.flatMap(m => (m.listeners || []).filter(l => l.event === name))
  const dispatch = (name, detail) => listenersFor(name).forEach(l => l.process({name, detail}))

  window.XR8 = {
    __sim: true,
    XrConfig: {
      camera: () => ({FRONT: 'front', BACK: 'back'}),
      device: () => ({MOBILE: 'mobile', MOBILE_AND_HEADSETS: 'mobile-and-headsets', ANY: 'any'}),
    },
    GlTextureRenderer: {pipelineModule: () => ({name: 'gltexturerenderer'})},
    Threejs: {
      pipelineModule: () => ({name: 'threejsrenderer'}),
      xrScene: () => xrScene,
    },
    FaceController: {
      MeshGeometry: {FACE: 'face', MOUTH: 'mouth', EYES: 'eyes', IRIS: 'iris'},
      configure: (o) => {
        sim.faceConfig = o
        window.XR8.__simFaceParts = o.meshGeometry || ['face']
      },
      pipelineModule: () => {
        sim.mode = 'face'
        return {name: 'facecontroller'}
      },
    },
    XrController: {
      configure: (o) => { sim.imageTargets = o.imageTargetData || [] },
      pipelineModule: () => {
        sim.mode = 'image'
        return {name: 'reality'}
      },
    },
    CanvasScreenshot: {
      pipelineModule: () => ({name: 'canvasscreenshot'}),
      takeScreenshot: async () => canvasEl.toDataURL('image/jpeg', 0.9).split(',')[1],
    },
    MediaRecorder: {
      RequestMicOptions: {AUTO: 'auto', MANUAL: 'manual'},
      configure: () => {},
      pipelineModule: () => ({name: 'mediarecorder'}),
      recordVideo: ({onError}) => onError && onError(new Error('Recording is not simulated')),
      stopRecording: () => {},
    },
    addCameraPipelineModules: ms => modules.push(...ms.filter(Boolean)),
    addCameraPipelineModule: m => modules.push(m),
    run: ({canvas, cameraConfig}) => start(canvas, cameraConfig),
  }

  const openVideo = async () => {
    const video = document.createElement('video')
    Object.assign(video, {muted: true, loop: true, playsInline: true, crossOrigin: 'anonymous'})
    if (source === 'webcam') {
      video.srcObject = await navigator.mediaDevices.getUserMedia({video: {width: 1280, height: 720}})
    } else {
      video.src = source
    }
    await video.play()
    if (video.readyState < 2) await new Promise(r => video.addEventListener('loadeddata', r, {once: true}))
    return video
  }

  const start = async (canvas, cameraConfig) => {
    canvasEl = canvas
    const call = (hook, arg) => modules.forEach((m) => {
      if (m[hook]) m[hook](arg)
    })
    call('onBeforeRun', {})
    const video = await openVideo()
    call('onCameraStatusChange', {status: 'hasVideo', video})

    const dpr = Math.min(window.devicePixelRatio, 2)
    const cw = Math.round(canvas.clientWidth * dpr) || 720
    const ch = Math.round(canvas.clientHeight * dpr) || 1280
    canvas.width = cw
    canvas.height = ch

    const renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true})
    renderer.setSize(cw, ch, false)
    renderer.autoClear = false
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, cw / ch, 0.01, 1000)
    scene.add(camera)
    xrScene = {renderer, scene, camera, cameraTexture: new THREE.Texture()}

    // Raw GL texture for the camera feed, like 8th Wall hands to onUpdate.
    const gl = renderer.getContext()
    const glTex = gl.createTexture()
    const upload = () => {
      renderer.resetState()
      gl.bindTexture(gl.TEXTURE_2D, glTex)
      // Top row first, the same orientation as 8th Wall's camera texture.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.bindTexture(gl.TEXTURE_2D, null)
      renderer.resetState()
    }

    // Background: the camera feed, like GlTextureRenderer draws under three.js.
    const mirror = cameraConfig && cameraConfig.direction === 'front'
    const bgTex = new THREE.ExternalTexture()
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: {t: {value: bgTex}, crop: {value: new THREE.Vector4(...coverCrop(video.videoWidth, video.videoHeight, cw, ch))}, mirror: {value: mirror ? 1 : 0}},
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D t; uniform vec4 crop; uniform float mirror; varying vec2 vUv;
        void main(){ vec2 p = vec2(mix(vUv.x, 1.0 - vUv.x, mirror), 1.0 - vUv.y);
          vec2 v = crop.xy + p * crop.zw; gl_FragColor = texture2D(t, v); }`,
      depthTest: false,
      depthWrite: false,
    }))
    bg.frustumCulled = false
    const bgScene = new THREE.Scene()
    bgScene.add(bg)

    call('onStart', {
      canvas, canvasWidth: cw, canvasHeight: ch, videoWidth: video.videoWidth, videoHeight: video.videoHeight,
      GLctx: gl, config: {cameraConfig},
    })

    // Simulated tracking content.
    let face = null
    let real = null
    const tracking = getSimTracking(video)
    const cropArr = coverCrop(video.videoWidth, video.videoHeight, cw, ch)
    if (sim.mode === 'face') {
      tracking.enable({face: true})
      real = realFace()
      face = faceGeometry()   // fallback if real tracking can't load
    }
    if (sim.mode === 'image') {
      const t = sim.imageTargets[0]
      if (t) {
        const tex = new THREE.TextureLoader().load(t.imagePath)
        tex.colorSpace = THREE.SRGBColorSpace
        const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1), new THREE.MeshBasicMaterial({map: tex}))
        poster.position.set(0, 0, -2.2)
        poster.rotation.x = -0.15
        scene.add(poster)
        const detail = () => ({
          name: t.name, type: 'FLAT', position: poster.position.clone(), rotation: poster.quaternion.clone(),
          scale: 1, scaledWidth: 0.75, scaledHeight: 1,
        })
        setTimeout(() => dispatch('reality.imagefound', detail()), 500)
        modules.push({name: 'sim-image', onUpdate: () => dispatch('reality.imageupdated', detail())})
      }
    }

    const t0 = performance.now()
    const frame = () => {
      const time = (performance.now() - t0) / 1000
      upload()
      if (real && !tracking.failed) {
        const lms = tracking.results.face
        if (lms && window.__simDebug) window.__simDebug(lms, cropArr, mirror)
        if (lms) {
          const {vertices, normals} = real.build(lms, {crop: cropArr, mirror, camera})
          if (!real.loaded) {
            real.loaded = true
            const ev = {maxDetections: 1, pointsPerDetection: real.count, indices: real.indicesFor(real.flip), uvs: real.uvs}
            dispatch('facecontroller.faceloading', ev)
            dispatch('facecontroller.facescanning', ev)
          }
          dispatch(real.found ? 'facecontroller.faceupdated' : 'facecontroller.facefound', {
            id: 0,
            transform: {position: {x: 0, y: 0, z: 0}, rotation: new THREE.Quaternion(), scale: 1, scaledWidth: 1, scaledHeight: 1, scaledDepth: 1},
            vertices, normals, attachmentPoints: {},
          })
          real.found = true
        } else if (real.found) {
          dispatch('facecontroller.facelost', {id: 0})
          real.found = false
        }
      } else if (face) {
        if (!face.sent) {
          face.sent = true
          const ev = {maxDetections: 1, pointsPerDetection: face.pointsPerDetection, indices: face.indices, uvs: face.uvs}
          dispatch('facecontroller.faceloading', ev)
          dispatch('facecontroller.facescanning', ev)
        }
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(time * 0.7) * 0.15, Math.sin(time * 0.5) * 0.35, 0))
        dispatch('facecontroller.faceupdated', {
          id: 0,
          transform: {position: {x: 0, y: 0, z: -1.6}, rotation: q, scale: 1, scaledWidth: 0.5, scaledHeight: 0.6, scaledDepth: 0.5},
          vertices: face.vertices, normals: face.normals, attachmentPoints: {},
        })
      }
      call('onUpdate', {cameraTexture: glTex, processCpuResult: {}, frameStartResult: {}})
      renderer.resetState()
      renderer.setRenderTarget(null)
      renderer.clear()
      bgTex.sourceTexture = glTex
      renderer.render(bgScene, camera)
      renderer.render(scene, camera)
      call('onRender', {})
      window.__simFrames = (window.__simFrames || 0) + 1
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  window.dispatchEvent(new CustomEvent('xrloaded'))
  return window.XR8
}

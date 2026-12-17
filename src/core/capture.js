// Capture and share: tap the shutter for a photo, hold it for a video.
// Uses 8th Wall's own CanvasScreenshot and MediaRecorder modules, adds a brand watermark,
// and opens the native share sheet (falls back to download).

import {getBrand} from './brand.js'
import {track} from './analytics.js'

const drawWatermark = (ctx, w, h) => {
  const text = getBrand().watermark
  if (!text) return
  const size = Math.max(14, Math.round(w * 0.032))
  ctx.save()
  ctx.font = `600 ${size}px ${getBrand().fontFamily}`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'bottom'
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = size * 0.4
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  ctx.fillText(text, w - size, h - size)
  ctx.restore()
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = reject
  img.src = src
})

export const takePhoto = async () => {
  const base64 = await XR8.CanvasScreenshot.takeScreenshot()
  const img = await loadImage(`data:image/jpeg;base64,${base64}`)
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  drawWatermark(ctx, canvas.width, canvas.height)
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92))
  track('photo_taken')
  return blob
}

export const startVideo = ({onReady, onError} = {}) => {
  XR8.MediaRecorder.recordVideo({
    onProcessFrame: ({ctx}) => drawWatermark(ctx, ctx.canvas.width, ctx.canvas.height),
    onVideoReady: ({videoBlob}) => {
      track('video_recorded')
      onReady && onReady(videoBlob)
    },
    onError: (e) => {
      console.error('[capture]', e)
      onError && onError(e)
    },
  })
}

export const stopVideo = () => XR8.MediaRecorder.stopRecording()

export const shareBlob = async (blob, filename) => {
  const file = new File([blob], filename, {type: blob.type})
  if (navigator.canShare && navigator.canShare({files: [file]})) {
    try {
      await navigator.share({files: [file], title: getBrand().name})
      track('shared', {type: blob.type})
      return
    } catch (e) {
      if (e.name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  track('downloaded', {type: blob.type})
}

const showPreview = (blob) => {
  const isVideo = blob.type.startsWith('video')
  const url = URL.createObjectURL(blob)
  const wrap = document.createElement('div')
  wrap.className = 'pak-preview'
  const media = document.createElement(isVideo ? 'video' : 'img')
  media.src = url
  if (isVideo) Object.assign(media, {autoplay: true, loop: true, muted: true, playsInline: true})
  const actions = document.createElement('div')
  actions.className = 'pak-preview-actions'
  const share = document.createElement('button')
  share.className = 'pak-btn'
  share.textContent = 'Share'
  share.onclick = () => shareBlob(blob, `${getBrand().name.replace(/\s+/g, '-')}.${isVideo ? 'mp4' : 'jpg'}`)
  const close = document.createElement('button')
  close.className = 'pak-btn pak-secondary'
  close.textContent = 'Close'
  close.onclick = () => {
    wrap.remove()
    URL.revokeObjectURL(url)
  }
  actions.append(share, close)
  wrap.append(media, actions)
  document.body.append(wrap)
}

// Adds the shutter button. Tap = photo, hold (> 350 ms) = video until released.
export const mountCaptureButton = () => {
  const bar = document.createElement('div')
  bar.className = 'pak-toolbar'
  const shutter = document.createElement('button')
  shutter.className = 'pak-shutter'
  shutter.setAttribute('aria-label', 'Tap for photo, hold for video')
  bar.append(shutter)
  document.body.append(bar)

  let holdTimer = null
  let recording = false

  const down = (e) => {
    e.preventDefault()
    holdTimer = setTimeout(() => {
      holdTimer = null
      recording = true
      shutter.classList.add('pak-recording')
      startVideo({onReady: showPreview})
    }, 350)
  }
  const up = async (e) => {
    e.preventDefault()
    if (holdTimer) {
      clearTimeout(holdTimer)
      holdTimer = null
      showPreview(await takePhoto())
    } else if (recording) {
      recording = false
      shutter.classList.remove('pak-recording')
      stopVideo()
    }
  }
  shutter.addEventListener('pointerdown', down)
  shutter.addEventListener('pointerup', up)
  shutter.addEventListener('pointercancel', up)
  return bar
}

// The 8th Wall modules capture needs. boot.js adds these when capture is enabled.
export const capturePipelineModules = () => {
  XR8.MediaRecorder.configure({
    maxDurationMs: 15000,
    enableEndCard: false,
    requestMic: XR8.MediaRecorder.RequestMicOptions.MANUAL,
  })
  return [XR8.CanvasScreenshot.pipelineModule(), XR8.MediaRecorder.pipelineModule()]
}

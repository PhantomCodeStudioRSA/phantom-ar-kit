// Touch gestures for a three.js object: one finger spins it, two fingers pinch-scale
// and twist it. Returns a dispose() function.
//
//   const stop = attachGestures(canvas, model, {minScale: 0.5, maxScale: 3})

export const attachGestures = (canvas, object, {
  minScale = 0.3,
  maxScale = 4,
  spinSpeed = 0.01,
  onChange = null,
} = {}) => {
  const baseScale = object.scale.x || 1
  let factor = 1
  let last = null

  const read = (touches) => {
    if (touches.length === 1) return {x: touches[0].clientX, n: 1}
    const [a, b] = touches
    return {
      n: 2,
      dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      angle: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX),
    }
  }

  const start = (e) => {
    last = read(e.touches)
  }

  const move = (e) => {
    e.preventDefault()
    const now = read(e.touches)
    if (!last || now.n !== last.n) {
      last = now
      return
    }
    if (now.n === 1) {
      object.rotation.y += (now.x - last.x) * spinSpeed
    } else {
      factor = Math.min(maxScale, Math.max(minScale, factor * (now.dist / last.dist)))
      object.scale.setScalar(baseScale * factor)
      object.rotation.y -= now.angle - last.angle
    }
    last = now
    onChange && onChange({scale: factor, rotationY: object.rotation.y})
  }

  const end = (e) => {
    last = e.touches.length ? read(e.touches) : null
  }

  canvas.addEventListener('touchstart', start, {passive: true})
  canvas.addEventListener('touchmove', move, {passive: false})
  canvas.addEventListener('touchend', end, {passive: true})

  return () => {
    canvas.removeEventListener('touchstart', start)
    canvas.removeEventListener('touchmove', move)
    canvas.removeEventListener('touchend', end)
  }
}

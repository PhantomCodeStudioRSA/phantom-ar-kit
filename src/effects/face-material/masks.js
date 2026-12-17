// Procedural masks drawn on 8th Wall's face texture layout (public/templates/face-template.png):
// a selfie (mirror) view with the forehead at the top. White = effect, black = skin.
// Coordinates below are fractions of the template (x right, y down), measured from the mesh.

import * as THREE from 'three'

export const FACE = {
  forehead: [0.5, 0.19], browMid: [0.5, 0.27],
  eyeL: [0.343, 0.38], eyeR: [0.657, 0.38],
  noseBridge: [0.5, 0.4], noseMid: [0.5, 0.44], noseTip: [0.5, 0.527], noseBase: [0.5, 0.6],
  nostrilL: [0.423, 0.586], nostrilR: [0.578, 0.586],
  upperLip: [0.5, 0.66], lips: [0.5, 0.692], lowerLip: [0.5, 0.725],
  cheekL: [0.277, 0.532], cheekR: [0.723, 0.532], chin: [0.5, 0.9],
}

const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

// Soft radial blob; overlapping blobs add up and the shader thresholds them into
// smooth metaball shapes.
const blob = (ctx, size, [x, y], rx, ry = rx, strength = 0.6) => {
  ctx.save()
  ctx.translate(x * size, y * size)
  ctx.scale(1, ry / rx)
  const r = rx * size
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
  g.addColorStop(0, `rgba(255,255,255,${strength})`)
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// A chain of blobs along a path, for stripes and bands.
const stroke = (ctx, size, from, to, r0, r1, steps = 8, strength = 0.55) => {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    blob(ctx, size, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], r0 + (r1 - r0) * t, undefined, strength)
  }
}

const SHAPES = {
  // VENENO (matched to the reference): a rounded lavender visor across both eyes from
  // temple to temple, split by a thin copper line down the nose bridge and dropping onto
  // the cheek under one eye; a small patch at one nostril; and the lower lip.
  patches: (ctx, size, rand) => {
    const j = (a, d = 0.01) => [a[0] + (rand() - 0.5) * d, a[1] + (rand() - 0.5) * d]
    // Visor, left half (image left) and right half, slightly different so it looks poured.
    stroke(ctx, size, [0.14, 0.39], [0.86, 0.39], 0.1, 0.1, 20, 0.6)
    blob(ctx, size, j([0.3, 0.38]), 0.16, 0.11, 0.5)
    blob(ctx, size, j([0.7, 0.38]), 0.16, 0.1, 0.5)
    blob(ctx, size, [0.5, 0.42], 0.08, 0.09, 0.5)
    // Drop onto the cheek under the left eye, down beside the nose.
    stroke(ctx, size, [0.33, 0.44], [0.34, 0.56], 0.075, 0.06, 8, 0.55)
    blob(ctx, size, j([0.31, 0.58]), 0.06, 0.045, 0.55)
    // Small ring at the right nostril.
    blob(ctx, size, [0.6, 0.585], 0.035, 0.03, 0.6)
    // Lower lip.
    stroke(ctx, size, [0.39, 0.73], [0.63, 0.727], 0.04, 0.042, 10, 0.75)
  },
  // Thin copper line down the nose bridge that splits the visor (painted as a cut).
  patchesCut: [[0.48, 0.31], [0.475, 0.48], 0.007],
  // Mirror melt: one irregular liquid-mirror hole over the eyes and nose bridge,
  // bigger on one side.
  melt: (ctx, size, rand) => {
    for (let i = 0; i < 18; i++) {
      const x = 0.26 + rand() * 0.48
      const y = 0.27 + rand() * 0.28
      blob(ctx, size, [x, y], 0.06 + rand() * 0.07, 0.05 + rand() * 0.06, 0.55)
    }
    stroke(ctx, size, [0.2, 0.38], [0.45, 0.42], 0.08, 0.07, 8)
    stroke(ctx, size, [0.55, 0.42], [0.8, 0.38], 0.07, 0.06, 8)
    blob(ctx, size, [0.5, 0.52], 0.07, 0.06)
    blob(ctx, size, [0.42, 0.5], 0.06, 0.05)
  },
}

export const proceduralMask = (kind, seed = 1, size = 512) => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'lighter'
  SHAPES[kind](ctx, size, seeded(seed * 9973 + 1))
  const cut = SHAPES[`${kind}Cut`]
  if (cut) {
    const [[x0, y0], [x1, y1], w] = cut
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = '#000'
    ctx.lineWidth = w * size
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x0 * size, y0 * size)
    ctx.lineTo(x1 * size, y1 * size)
    ctx.stroke()
  }
  // Template layout has the forehead at the top, so the default flipY = true is correct.
  return new THREE.CanvasTexture(canvas)
}

export const loadMask = async (mask, seed) => {
  if (!mask) return null
  if (typeof SHAPES[mask] === 'function') return proceduralMask(mask, seed)
  return new THREE.TextureLoader().loadAsync(mask)
}

export const MASK_SHAPES = Object.keys(SHAPES).filter(k => typeof SHAPES[k] === 'function')
